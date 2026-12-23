import { AttendanceCorrection } from '../models/attendanceCorrection.model.js';
import { AttendanceRecord } from '../models/attendance.model.js';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { calculateAttendanceRecord } from '../services/attendanceCalculations.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';
import { companyTimeZone, parseCompanyLocalDateTime } from '../utils/companyCalendar.js';
import { DateTime } from 'luxon';
import { guardEmployeeCanRequest } from '../services/employmentGate.service.js';
import { freezeCompanyPastLastWorkingDay } from '../services/exitFreeze.service.js';
import {
  canApproveForEmployee,
  isHrOrAdmin,
  resolveActorEmployee,
  visibleEmployeeFilter,
} from '../services/teamScope.service.js';
import { notifyEmployee, notifyManagerAndDelegate } from '../services/approvalNotify.service.js';

export const requestAttendanceCorrection = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const employee = await resolveActorEmployee(req);
  const company = await Company.findById(companyId);
  await guardEmployeeCanRequest(employee, company);

  const { date, requestedCheckIn, requestedCheckOut, reason } = req.body;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) {
    throw new ApiError(400, 'Correction date must use YYYY-MM-DD.');
  }
  if (!String(reason || '').trim()) throw new ApiError(400, 'Please give a reason for the correction.');
  if (!requestedCheckIn && !requestedCheckOut) {
    throw new ApiError(400, 'Provide the check-in time, the check-out time, or both.');
  }

  const existing = await AttendanceCorrection.findOne({ companyId, employeeId: employee._id, date, status: 'PENDING' });
  if (existing) throw new ApiError(409, 'A correction for this date is already waiting for approval.');

  const timezone = companyTimeZone(company);
  const checkInAt = requestedCheckIn ? parseCompanyLocalDateTime(requestedCheckIn, timezone, date) : null;
  let checkOutAt = requestedCheckOut ? parseCompanyLocalDateTime(requestedCheckOut, timezone, date) : null;
  if (requestedCheckIn && !checkInAt) throw new ApiError(400, 'Check-in time is not valid.');
  if (requestedCheckOut && !checkOutAt) throw new ApiError(400, 'Check-out time is not valid.');
  if (checkInAt && checkOutAt && checkOutAt <= checkInAt) {
    checkOutAt = DateTime.fromJSDate(checkOutAt).plus({ days: 1 }).toJSDate();
  }

  const correction = await AttendanceCorrection.create({
    companyId,
    employeeId: employee._id,
    date,
    requestedCheckIn: checkInAt,
    requestedCheckOut: checkOutAt,
    reason: String(reason).trim(),
  });

  await notifyManagerAndDelegate(
    companyId,
    employee,
    'Attendance correction waiting',
    `${employee.firstName || 'An employee'} asked to correct attendance for ${date}.`,
    'ATTENDANCE'
  );

  return res.status(201).json(new ApiResponse(201, correction, 'Attendance correction submitted.'));
});

export const listAttendanceCorrections = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  await freezeCompanyPastLastWorkingDay(companyId);
  const query = { companyId };
  if (req.query.mine === '1') {
    const employee = await resolveActorEmployee(req);
    query.employeeId = employee?._id;
  } else if (!isHrOrAdmin(req.user)) {
    const scope = await visibleEmployeeFilter(req);
    if (scope) Object.assign(query, scope);
  }
  if (req.query.status) query.status = String(req.query.status).toUpperCase();

  const rows = await AttendanceCorrection.find(query)
    .populate('employeeId', 'firstName lastName employeeId designation')
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  return res.status(200).json(new ApiResponse(200, rows, 'Attendance corrections retrieved.'));
});

export const reviewAttendanceCorrection = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const { action, note } = req.body;
  if (!['APPROVE', 'REJECT'].includes(action)) throw new ApiError(400, 'Action must be APPROVE or REJECT.');

  const correction = await AttendanceCorrection.findOne({ _id: req.params.id, companyId }).populate('employeeId');
  if (!correction) throw new ApiError(404, 'Attendance correction not found.');
  if (correction.status !== 'PENDING') throw new ApiError(400, 'This correction has already been reviewed.');

  const actor = await resolveActorEmployee(req);
  if (actor && String(actor._id) === String(correction.employeeId._id)) {
    throw new ApiError(403, 'You cannot approve your own attendance correction.');
  }
  if (!isHrOrAdmin(req.user)) {
    const allowed = await canApproveForEmployee(companyId, actor, correction.employeeId);
    if (!allowed) throw new ApiError(403, 'You can review corrections only for your team, or while covering that manager.');
  }

  if (action === 'REJECT') {
    correction.status = 'REJECTED';
    correction.reviewedBy = req.user._id;
    correction.reviewedAt = new Date();
    correction.reviewNote = String(note || '').trim();
    await correction.save();
    await notifyEmployee(companyId, correction.employeeId._id, 'Attendance correction rejected', `Your correction for ${correction.date} was rejected.`, 'ATTENDANCE');
    return res.status(200).json(new ApiResponse(200, correction, 'Attendance correction rejected.'));
  }

  const company = await Company.findById(companyId);
  const record = await AttendanceRecord.findOne({
    companyId,
    employeeId: correction.employeeId._id,
    date: correction.date,
  });
  const checkInTime = correction.requestedCheckIn || record?.checkInTime;
  const checkOutTime = correction.requestedCheckOut || record?.checkOutTime || null;
  if (!checkInTime) throw new ApiError(400, 'A check-in time is required to approve this correction.');

  const schedule = await resolveEmployeeScheduleForDate(correction.employeeId._id, correction.date, companyId);
  const config = {
    timezone: companyTimeZone(company),
    ...(company?.settings?.attendance || {}),
    shiftStart: schedule?.startTime,
    shiftEnd: schedule?.endTime,
    gracePeriodMinutes: schedule?.graceMinutes ?? company?.settings?.attendance?.gracePeriodMinutes,
  };
  const metrics = checkOutTime
    ? calculateAttendanceRecord({ checkInTime, checkOutTime, config })
    : null;

  const payload = {
    checkInTime,
    checkOutTime,
    status: metrics?.status || record?.status || 'PRESENT',
    lateMinutes: metrics?.lateMinutes ?? record?.lateMinutes ?? 0,
    earlyLeaveMinutes: metrics?.earlyLeaveMinutes ?? 0,
    overtimeMinutes: metrics?.overtimeMinutes ?? 0,
    overtimeStatus: Number(metrics?.overtimeMinutes || 0) > 0 ? 'PENDING' : 'NONE',
    totalWorkingMinutes: metrics?.totalWorkingMinutes ?? 0,
    requiresReview: false,
    reviewReason: null,
    notes: `Corrected: ${correction.reason}`,
  };

  if (record) {
    Object.assign(record, payload);
    await record.save();
  } else {
    await AttendanceRecord.create({
      companyId,
      employeeId: correction.employeeId._id,
      date: correction.date,
      checkInMethod: 'MANUAL',
      ...payload,
    });
  }

  correction.status = 'APPROVED';
  correction.reviewedBy = req.user._id;
  correction.reviewedAt = new Date();
  correction.reviewNote = String(note || '').trim();
  await correction.save();
  await notifyEmployee(companyId, correction.employeeId._id, 'Attendance correction approved', `Your correction for ${correction.date} was approved.`, 'ATTENDANCE');
  return res.status(200).json(new ApiResponse(200, correction, 'Attendance correction approved.'));
});

export const reviewOvertime = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const { action } = req.body;
  if (!['APPROVE', 'REJECT'].includes(action)) throw new ApiError(400, 'Action must be APPROVE or REJECT.');

  const record = await AttendanceRecord.findOne({ _id: req.params.id, companyId }).populate('employeeId');
  if (!record) throw new ApiError(404, 'Attendance record not found.');
  if (record.overtimeStatus !== 'PENDING' || !(record.overtimeMinutes > 0)) {
    throw new ApiError(400, 'This record has no overtime waiting for approval.');
  }

  const actor = await resolveActorEmployee(req);
  if (actor && String(actor._id) === String(record.employeeId._id)) {
    throw new ApiError(403, 'You cannot approve your own overtime.');
  }
  if (!isHrOrAdmin(req.user)) {
    const allowed = await canApproveForEmployee(companyId, actor, record.employeeId);
    if (!allowed) throw new ApiError(403, 'You can review overtime only for your team, or while covering that manager.');
  }

  record.overtimeStatus = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  record.overtimeReviewedBy = req.user._id;
  await record.save();
  await notifyEmployee(
    companyId,
    record.employeeId._id,
    `Overtime ${action === 'APPROVE' ? 'approved' : 'rejected'}`,
    `Overtime for ${record.date} was ${action === 'APPROVE' ? 'approved' : 'rejected'}.`,
    'ATTENDANCE'
  );
  return res.status(200).json(new ApiResponse(200, record, 'Overtime review saved.'));
});

export const listPendingOvertime = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const query = { companyId, overtimeStatus: 'PENDING', overtimeMinutes: { $gt: 0 } };
  if (!isHrOrAdmin(req.user)) {
    const scope = await visibleEmployeeFilter(req);
    if (scope) Object.assign(query, scope);
  }
  const rows = await AttendanceRecord.find(query)
    .populate('employeeId', 'firstName lastName employeeId')
    .sort({ date: -1 })
    .limit(200)
    .lean();
  return res.status(200).json(new ApiResponse(200, rows, 'Pending overtime retrieved.'));
});
