import { parseCsvBuffer, parseXlsxBuffer, processEmployeeRows } from '../services/employeeImport.service.js';
import ExcelJS from 'exceljs';
import { employeeImportQueue, jobResultsStore } from '../queues/employeeImport.queue.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const ASYNC_THRESHOLD = 100;


/**
 * @desc    Download CSV Template for Bulk Employee Import
 * @route   GET /api/v1/employees/bulk-import/template
 */
export const downloadEmployeeTemplate = asyncHandler(async (req, res) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Employees');
  sheet.columns = [
    { header: 'firstName', key: 'firstName' }, { header: 'lastName', key: 'lastName' },
    { header: 'email', key: 'email' }, { header: 'cnic', key: 'cnic' },
    { header: 'employeeId', key: 'employeeId' }, { header: 'department', key: 'department' },
    { header: 'designation', key: 'designation' }, { header: 'dateOfJoining', key: 'dateOfJoining' },
    { header: 'employmentStatus', key: 'employmentStatus' }, { header: 'phone', key: 'phone' },
    { header: 'basic', key: 'basic' },
  ];
  sheet.addRow({
    firstName: 'Ali', lastName: 'Khan', email: 'ali@example.com', cnic: '35201-1234567-1',
    employeeId: 'EMP-001', department: 'Marketing', designation: 'Associate',
    dateOfJoining: '2026-02-01', employmentStatus: 'ACTIVE', phone: '+923001234567', basic: 52000,
  });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="employees-template.xlsx"');
  return res.send(await workbook.xlsx.writeBuffer());
});

/**
 * @desc    Bulk Import Employees via CSV
 * @route   POST /api/v1/employees/bulk-import
 */
export const bulkImportEmployees = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;

  if (!companyId) {
    throw new ApiError(400, 'Company context is missing.');
  }

  if (!req.file || !req.file.buffer) {
    throw new ApiError(400, 'Please upload a valid CSV or XLSX file.');
  }

  // 1. Parse CSV stream
  let rows = [];
  try {
    const isXlsx = req.file.originalname.toLowerCase().endsWith('.xlsx');
    if (isXlsx && (req.file.buffer[0] !== 0x50 || req.file.buffer[1] !== 0x4b)) {
      throw new Error('Invalid XLSX file signature.');
    }
    rows = isXlsx ? await parseXlsxBuffer(req.file.buffer) : await parseCsvBuffer(req.file.buffer);
  } catch (err) {
    throw new ApiError(400, `CSV Parsing Error: ${err.message}`);
  }

  if (!rows || rows.length === 0) {
    throw new ApiError(400, 'The uploaded CSV file is empty.');
  }
  if (rows.length > 1000) throw new ApiError(400, 'A single import may contain at most 1000 rows.');

  // 2. Threshold Router: Async (BullMQ) if > 100 rows, else Synchronous
  if (rows.length > ASYNC_THRESHOLD) {
    let job;
    try {
      job = await employeeImportQueue.add('bulk-csv-job', {
        rows,
        companyId,
        uploadedBy: req.user._id,
      });

      jobResultsStore.set(job.id, { status: 'PROCESSING', totalRows: rows.length });

      return res.status(202).json(
        new ApiResponse(
          202,
          {
            jobId: job.id,
            isBackgroundJob: true,
            totalRows: rows.length,
            message: `Dataset exceeds ${ASYNC_THRESHOLD} rows. Processing queued in background.`,
          },
          'Import job scheduled successfully.'
        )
      );
    } catch (queueErr) {
      console.warn('Queue dispatch failed, falling back to synchronous execution:', queueErr.message);
    }
  }

  // 3. Synchronous Per-Row Execution (<= 100 rows)
  const report = await processEmployeeRows(rows, companyId, req.user._id);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        isBackgroundJob: false,
        summary: {
          totalRows: report.totalRows,
          successfulCount: report.successfulCount,
          failedCount: report.failedCount,
        },
        successful: report.successful,
        failed: report.failed,
      },
      `Bulk import completed. ${report.successfulCount} succeeded, ${report.failedCount} failed.`
    )
  );
});

/**
 * @desc    Poll Status of a Background Import Job
 * @route   GET /api/v1/employees/bulk-import/jobs/:jobId
 */
export const getImportJobStatus = asyncHandler(async (req, res) => {
  const { jobId } = req.params;

  const inMemoryResult = jobResultsStore.get(jobId);
  if (inMemoryResult) {
    return res.status(200).json(
      new ApiResponse(200, inMemoryResult, 'Job status retrieved.')
    );
  }

  const job = await employeeImportQueue.getJob(jobId);
  if (!job) {
    throw new ApiError(404, 'Import job not found.');
  }

  const state = await job.getState();
  const progress = job.progress;

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        jobId: job.id,
        status: state.toUpperCase(),
        progress,
        result: job.returnvalue || null,
        failedReason: job.failedReason || null,
      },
      'Job status retrieved.'
    )
  );
});