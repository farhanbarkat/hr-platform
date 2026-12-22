import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { Document } from '../models/document.model.js';
import { Employee } from '../models/employee.model.js';
import {
  generatePresignedUploadUrl,
  generatePresignedDownloadUrl,
  checkS3ObjectExists,
  hasS3Credentials,
} from '../utils/s3.js';
import { uploadCertificateFile, deleteUploadedFile } from '../services/storage.service.js';
import { scanUploadedFile } from '../services/scanner.service.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const assertCanUploadForEmployee = async (req, companyId, employeeId) => {
  const employee = await Employee.findOne({ _id: employeeId, companyId });
  if (!employee) {
    throw new ApiError(404, 'Employee not found in your company.');
  }

  if (req.user.role === 'EMPLOYEE') {
    const isSelf = employee.userId?.toString() === req.user._id.toString()
      || employee.email.toLowerCase() === req.user.email.toLowerCase();
    if (!isSelf) {
      throw new ApiError(403, 'Employees can only upload documents for their own profile.');
    }
  }

  return employee;
};

/**
 * @desc    Generate Pre-signed Upload URL
 * @route   POST /api/v1/documents/upload-url
 */
export const getUploadUrl = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { employeeId, fileName, fileType, documentType } = req.body;

  if (!employeeId || !fileName || !fileType || !documentType) {
    throw new ApiError(400, 'employeeId, fileName, fileType, and documentType are required.');
  }

  await assertCanUploadForEmployee(req, companyId, employeeId);

  const sanitizedFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const uniquePrefix = uuidv4();
  const s3Key = `companies/${companyId}/employees/${employeeId}/documents/${uniquePrefix}-${sanitizedFileName}`;

  const uploadUrl = await generatePresignedUploadUrl(s3Key, fileType);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        uploadUrl,
        s3Key,
        expiresIn: 900,
      },
      'Pre-signed upload URL generated successfully.'
    )
  );
});

/**
 * @desc    Upload document via API (multipart) — preferred for browser clients (no R2 CORS).
 * @route   POST /api/v1/documents/upload
 */
export const uploadDocument = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { employeeId, documentType, expiryDate } = req.body || {};

  if (!employeeId || !documentType) {
    throw new ApiError(400, 'employeeId and documentType are required.');
  }
  if (!req.file?.buffer) {
    throw new ApiError(400, 'Choose a document file to upload.');
  }

  await assertCanUploadForEmployee(req, companyId, employeeId);

  const fileName = req.file.originalname || 'document';
  const mimeType = req.file.mimetype || 'application/octet-stream';
  const sanitizedFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const s3Key = `companies/${companyId}/employees/${employeeId}/documents/${uuidv4()}-${sanitizedFileName}`;

  const uploaded = await uploadCertificateFile(req.file.buffer, s3Key, mimeType);
  const scanResult = await scanUploadedFile(uploaded.s3Key, fileName);
  const status = scanResult.isClean ? 'AVAILABLE' : 'QUARANTINED';

  let document;
  try {
    document = await Document.create({
      companyId,
      employeeId,
      documentType,
      fileName,
      fileSize: req.file.size || req.file.buffer.length || 0,
      mimeType,
      s3Key: uploaded.s3Key,
      uploadedBy: req.user._id,
      status,
      scanResult,
      expiryDate: expiryDate || null,
    });
  } catch (error) {
    await deleteUploadedFile(uploaded).catch(() => {});
    throw error;
  }

  if (status === 'QUARANTINED') {
    return res.status(422).json(
      new ApiResponse(
        422,
        document,
        'File failed the security/malware scan and has been quarantined.'
      )
    );
  }

  return res.status(201).json(
    new ApiResponse(201, document, 'Document uploaded and verified.')
  );
});

/**
 * @desc    Confirm Upload, Scan & Save Metadata
 * @route   POST /api/v1/documents
 */
export const confirmUpload = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const {
    employeeId,
    documentType,
    fileName,
    mimeType,
    s3Key,
    expiryDate,
  } = req.body;

  if (!employeeId || !documentType || !fileName || !mimeType || !s3Key) {
    throw new ApiError(400, 'Missing mandatory document metadata.');
  }

  // Enforce path scoping integrity
  const expectedPrefix = `companies/${companyId}/employees/${employeeId}/documents/`;
  if (!s3Key.startsWith(expectedPrefix)) {
    throw new ApiError(403, 'Invalid S3 key scoping. File path violates tenant boundary.');
  }

  // 1. Run Malware Scan
  const scanResult = await scanUploadedFile(s3Key, fileName);
  const status = scanResult.isClean ? 'AVAILABLE' : 'QUARANTINED';

  // 2. Check S3 object metadata
  const objectMeta = await checkS3ObjectExists(s3Key);

  // 3. Create Document Record
  const document = await Document.create({
    companyId,
    employeeId,
    documentType,
    fileName,
    fileSize: objectMeta.size || 0,
    mimeType,
    s3Key,
    uploadedBy: req.user._id,
    status,
    scanResult,
    expiryDate: expiryDate || null,
  });

  if (status === 'QUARANTINED') {
    return res.status(422).json(
      new ApiResponse(
        422,
        document,
        'File failed the security/malware scan and has been quarantined.'
      )
    );
  }

  return res.status(201).json(
    new ApiResponse(201, document, 'Document upload confirmed and verified.')
  );
});

/**
 * @desc    Get Pre-signed Download URL (Authorized HR/Admin or Owning Employee)
 * @route   GET /api/v1/documents/:id/download-url
 */
export const getDownloadUrl = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { id } = req.params;

  const document = await Document.findOne({ _id: id, companyId });
  if (!document) {
    throw new ApiError(404, 'Document not found.');
  }

  if (document.status === 'QUARANTINED') {
    throw new ApiError(403, 'Access denied: This file has been quarantined due to failed security checks.');
  }

  if (document.status !== 'AVAILABLE') {
    throw new ApiError(400, 'This file is still processing scan verification.');
  }

  // Access Control: Allow Admin/HR or Owning Employee
  const permissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  const canReadAll = permissions.includes('*') || permissions.includes('document.read')
    || ['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN', 'ADMIN'].includes(String(req.user.role || '').toUpperCase());
  if (!canReadAll) {
    const employee = await Employee.findOne({ _id: document.employeeId, companyId });
    const isSelf = employee && (
      employee.userId?.toString() === req.user._id.toString() ||
      employee.email.toLowerCase() === req.user.email.toLowerCase()
    );

    if (!isSelf) {
      throw new ApiError(403, 'Access denied: You do not have permission to download this document.');
    }
  }

  // Prefer a private R2/S3 object URL. Local disk is only the development fallback.
  const localFilePath = path.resolve(process.cwd(), 'public/uploads', document.s3Key);
  if (!hasS3Credentials && fs.existsSync(localFilePath)) {
    const downloadUrl = new URL(
      `/uploads/${document.s3Key.replace(/\\/g, '/')}`,
      `${req.protocol}://${req.get('host')}`
    ).toString();
    return res.status(200).json(
      new ApiResponse(
        200,
        { downloadUrl, expiresIn: null, fileName: document.fileName, storage: 'local' },
        'Local download URL generated successfully.'
      )
    );
  }

  const downloadUrl = await generatePresignedDownloadUrl(document.s3Key, 300, document.fileName);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        downloadUrl,
        expiresIn: 300,
        fileName: document.fileName,
        storage: 'object',
      },
      'Pre-signed download URL generated successfully.'
    )
  );
});

/**
 * @desc    List Documents for an Employee
 * @route   GET /api/v1/documents/employee/:employeeId
 */
export const getEmployeeDocuments = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { employeeId } = req.params;

  // Authorization check for employees
  if (req.user.role === 'EMPLOYEE') {
    const employee = await Employee.findOne({ _id: employeeId, companyId });
    const isSelf = employee && (
      employee.userId?.toString() === req.user._id.toString() ||
      employee.email.toLowerCase() === req.user.email.toLowerCase()
    );

    if (!isSelf) {
      throw new ApiError(403, 'Access denied: You can only view your own documents.');
    }
  }

  const documents = await Document.find({ companyId, employeeId })
    .populate('uploadedBy', 'firstName lastName email')
    .sort({ createdAt: -1 });

  return res.status(200).json(
    new ApiResponse(200, documents, 'Documents retrieved successfully.')
  );
});

/**
 * @desc    Get Expiring Documents (HR/Admin feature for notifications)
 * @route   GET /api/v1/documents/expiring
 */
export const getExpiringDocuments = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { days = 30 } = req.query;

  const targetDate = new Date();
  targetDate.setDate(targetDate.getDate() + Number(days));

  const expiringDocuments = await Document.find({
    companyId,
    status: 'AVAILABLE',
    expiryDate: { $gte: new Date(), $lte: targetDate },
  })
    .populate('employeeId', 'firstName lastName employeeId email department')
    .sort({ expiryDate: 1 });

  return res.status(200).json(
    new ApiResponse(200, expiringDocuments, `Documents expiring within ${days} days retrieved.`)
  );
});