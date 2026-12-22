import mongoose from 'mongoose';
import { AttendanceDevice } from '../models/attendanceDevice.model.js';
import { FingerprintEnrollment } from '../models/fingerprintEnrollment.model.js';
import { Employee } from '../models/employee.model.js';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { PERMISSIONS } from '../config/permissions.js';
import { encryptTemplate, decryptTemplate } from '../utils/fingerprintCrypto.js';
import { decodeImagePayload } from '../utils/attendanceDeviceProtocol.js';
import { recordBiometricPunch } from '../services/biometricAttendance.service.js';

const MATCH_THRESHOLD = Number(process.env.BIOMETRIC_MATCH_THRESHOLD || 100);

const permissionsOf = (user) => (Array.isArray(user?.permissions) ? user.permissions : []);

const hasPermission = (user, permission) => {
  const permissions = permissionsOf(user);
  return permissions.includes('*') || permissions.includes(permission);
};

const canPunchOthers = (user) => {
  const role = String(user?.role || '').toUpperCase();
  return hasPermission(user, '*')
    || hasPermission(user, PERMISSIONS.ATTENDANCE.UPDATE)
    || hasPermission(user, PERMISSIONS.ATTENDANCE.MARK_FOR_OTHERS)
    || ['HR', 'COMPANY_ADMIN', 'SUPER_ADMIN', 'ADMIN'].includes(role);
};

const findSelfEmployee = (companyId, user) => Employee.findOne({
  companyId,
  $or: [
    { userId: user._id },
    ...(user.employeeId ? [{ _id: user.employeeId }] : []),
    ...(user.email ? [{ email: String(user.email).toLowerCase() }] : []),
  ],
});

async function resolvePunchEmployee(req, companyId) {
  const requestedId = req.body.employeeId;
  if (requestedId) {
    const employee = await Employee.findOne({ _id: requestedId, companyId });
    if (!employee) throw new ApiError(404, 'Employee not found in your company.');
    const self = await findSelfEmployee(companyId, req.user);
    const isSelf = self && String(self._id) === String(employee._id);
    if (!isSelf && !canPunchOthers(req.user)) {
      throw new ApiError(403, 'You can only punch attendance for yourself.');
    }
    return employee;
  }
  const self = await findSelfEmployee(companyId, req.user);
  if (!self) {
    throw new ApiError(404, 'Your account is not linked to an employee profile.');
  }
  return self;
}

export const listKioskEmployees = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const query = String(req.query.q || '').trim();
  const selfOnly = !canPunchOthers(req.user);
  const filter = {
    companyId,
    employmentStatus: { $in: ['ACTIVE', 'PROBATION', 'ON_LEAVE'] },
  };

  if (selfOnly) {
    const self = await findSelfEmployee(companyId, req.user);
    if (!self) throw new ApiError(404, 'Your account is not linked to an employee profile.');
    filter._id = self._id;
  } else if (query) {
    filter.$or = [
      { firstName: { $regex: query, $options: 'i' } },
      { lastName: { $regex: query, $options: 'i' } },
      { employeeId: { $regex: query, $options: 'i' } },
    ];
  }

  const employees = await Employee.find(filter)
    .select('_id firstName lastName employeeId employmentStatus')
    .sort({ firstName: 1 })
    .limit(30)
    .lean();

  const companyObjectId = mongoose.Types.ObjectId.isValid(companyId)
    ? new mongoose.Types.ObjectId(companyId)
    : companyId;
  const counts = employees.length
    ? await FingerprintEnrollment.aggregate([
      { $match: { companyId: companyObjectId, employeeId: { $in: employees.map((row) => row._id) } } },
      { $group: { _id: '$employeeId', count: { $sum: 1 } } },
    ])
    : [];
  const countMap = new Map(counts.map((row) => [String(row._id), row.count]));

  return res.status(200).json(new ApiResponse(200, employees.map((employee) => ({
    ...employee,
    enrolledFingers: countMap.get(String(employee._id)) || 0,
  })), 'Kiosk employees loaded.'));
});

export const listEnrollments = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const employee = await Employee.findOne({ _id: req.params.employeeId, companyId });
  if (!employee) throw new ApiError(404, 'Employee not found.');

  const self = await findSelfEmployee(companyId, req.user);
  const isSelf = self && String(self._id) === String(employee._id);
  if (!isSelf && !canPunchOthers(req.user) && !hasPermission(req.user, PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC)) {
    throw new ApiError(403, 'You cannot load fingerprint templates for this employee.');
  }

  const rows = await FingerprintEnrollment.find({ companyId, employeeId: employee._id }).lean();
  const templates = rows.map((row) => ({
    _id: row._id,
    fingerIndex: row.fingerIndex,
    templateFormat: row.templateFormat,
    template: decryptTemplate(row),
  }));

  return res.status(200).json(new ApiResponse(200, {
    employee: {
      _id: employee._id,
      firstName: employee.firstName,
      lastName: employee.lastName,
      employeeId: employee.employeeId,
    },
    templates,
    matchThreshold: MATCH_THRESHOLD,
  }, 'Fingerprint templates loaded.'));
});

export const enrollFingerprint = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const employee = await Employee.findOne({ _id: req.body.employeeId, companyId });
  if (!employee) throw new ApiError(404, 'Employee not found.');

  const template = String(req.body.template || '').trim();
  if (template.length < 20) {
    throw new ApiError(400, 'A captured fingerprint template is required.');
  }

  const fingerIndex = Number(req.body.fingerIndex ?? 1);
  if (!Number.isInteger(fingerIndex) || fingerIndex < 0 || fingerIndex > 9) {
    throw new ApiError(400, 'fingerIndex must be between 0 and 9.');
  }

  const templateFormat = ['ISO', 'ANSI', 'SG400'].includes(req.body.templateFormat)
    ? req.body.templateFormat
    : 'ISO';
  const encrypted = encryptTemplate(template);

  const enrollment = await FingerprintEnrollment.findOneAndUpdate(
    { companyId, employeeId: employee._id, fingerIndex },
    {
      companyId,
      employeeId: employee._id,
      fingerIndex,
      templateFormat,
      ...encrypted,
      enrolledBy: req.user._id,
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  return res.status(200).json(new ApiResponse(200, {
    _id: enrollment._id,
    employeeId: employee._id,
    fingerIndex: enrollment.fingerIndex,
    templateFormat: enrollment.templateFormat,
  }, 'Fingerprint enrolled.'));
});

export const deleteEnrollment = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const deleted = await FingerprintEnrollment.findOneAndDelete({ _id: req.params.id, companyId });
  if (!deleted) throw new ApiError(404, 'Fingerprint enrollment not found.');
  return res.status(200).json(new ApiResponse(200, { _id: deleted._id }, 'Fingerprint enrollment removed.'));
});

export const punchWithFingerprint = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const company = await Company.findById(companyId);
  if (!company) throw new ApiError(404, 'Company not found.');

  const employee = await resolvePunchEmployee(req, companyId);
  const enrolled = await FingerprintEnrollment.countDocuments({ companyId, employeeId: employee._id });
  if (!enrolled) {
    throw new ApiError(400, 'This employee has no enrolled fingerprint. Enroll a finger before laptop attendance.');
  }

  const matchScore = Number(req.body.matchScore);
  if (!Number.isFinite(matchScore) || matchScore < MATCH_THRESHOLD) {
    throw new ApiError(403, `Fingerprint did not match. Score ${Number.isFinite(matchScore) ? matchScore : 0}, required ${MATCH_THRESHOLD}.`);
  }

  const photoBuffer = decodeImagePayload(req.body.photoBase64);
  const photoContentType = String(req.body.photoMime || 'image/bmp');
  const direction = String(req.body.direction || 'AUTO').toUpperCase();
  if (!['AUTO', 'IN', 'OUT'].includes(direction)) {
    throw new ApiError(400, 'direction must be AUTO, IN, or OUT.');
  }

  const self = await findSelfEmployee(companyId, req.user);
  const isSelf = self && String(self._id) === String(employee._id);
  if (isSelf) {
    const needed = direction === 'OUT'
      ? PERMISSIONS.ATTENDANCE.CHECK_OUT
      : PERMISSIONS.ATTENDANCE.CHECK_IN;
    if (direction !== 'AUTO' && !hasPermission(req.user, needed) && !canPunchOthers(req.user)) {
      throw new ApiError(403, 'You do not have permission to record this punch.');
    }
    if (direction === 'AUTO' && !hasPermission(req.user, PERMISSIONS.ATTENDANCE.CHECK_IN) && !hasPermission(req.user, PERMISSIONS.ATTENDANCE.CHECK_OUT) && !canPunchOthers(req.user)) {
      throw new ApiError(403, 'You do not have permission to record attendance.');
    }
  }

  const result = await recordBiometricPunch({
    company,
    employee,
    punchedAt: new Date(),
    photoBuffer,
    photoContentType: photoContentType.startsWith('image/') ? photoContentType : 'image/bmp',
    source: 'KIOSK',
    operatorUserId: req.user._id,
    matchScore,
    direction,
  });

  return res.status(result.action === 'IN' ? 201 : 200).json(new ApiResponse(
    result.action === 'IN' ? 201 : 200,
    result.record,
    result.action === 'IN' ? 'Fingerprint check-in recorded.' : 'Fingerprint check-out recorded.'
  ));
});

export const listDevices = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const devices = await AttendanceDevice.find({ companyId }).sort({ createdAt: -1 }).lean();
  return res.status(200).json(new ApiResponse(200, devices, 'Attendance devices loaded.'));
});

export const createDevice = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const name = String(req.body.name || '').trim();
  const serialNumber = String(req.body.serialNumber || '').trim().toUpperCase();
  if (!name || !serialNumber) {
    throw new ApiError(400, 'Device name and serial number are required.');
  }

  const existing = await AttendanceDevice.findOne({ serialNumber });
  if (existing) {
    throw new ApiError(409, 'This device serial number is already registered.');
  }

  const device = await AttendanceDevice.create({
    companyId,
    name,
    serialNumber,
    commKey: String(req.body.commKey || '').trim(),
    location: String(req.body.location || '').trim(),
  });

  return res.status(201).json(new ApiResponse(201, device, 'Attendance device registered.'));
});

export const updateDevice = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const device = await AttendanceDevice.findOne({ _id: req.params.id, companyId });
  if (!device) throw new ApiError(404, 'Attendance device not found.');

  if (req.body.name !== undefined) device.name = String(req.body.name).trim();
  if (req.body.location !== undefined) device.location = String(req.body.location).trim();
  if (req.body.commKey !== undefined) device.commKey = String(req.body.commKey).trim();
  if (req.body.isActive !== undefined) device.isActive = Boolean(req.body.isActive);
  await device.save();

  return res.status(200).json(new ApiResponse(200, device, 'Attendance device updated.'));
});

export const deleteDevice = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const deleted = await AttendanceDevice.findOneAndDelete({ _id: req.params.id, companyId });
  if (!deleted) throw new ApiError(404, 'Attendance device not found.');
  return res.status(200).json(new ApiResponse(200, { _id: deleted._id }, 'Attendance device removed.'));
});
