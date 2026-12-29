import { AttendanceCorrection } from '../models/attendanceCorrection.model.js';
import { AttendanceRecord } from '../models/attendance.model.js';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { companyTimeZone, companyTodayIso, parseCompanyLocalDateTime } from '../utils/companyCalendar.js';
import { configForSchedule, resolveRecordConfig, shiftSnapshot } from '../services/attendanceScheduleConfig.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';
import { calendarDateKey } from '../utils/attendanceReportWindow.js';
import { DateTime } from 'luxon';
import { guardEmployeeCanRequest } from '../services/employmentGate.service.js';
import { freezeCompanyPastLastWorkingDay } from '../services/exitFreeze.service.js';
import { assertNotOnFullDayLeave } from '../services/leaveAttendance.service.js';
import { assertPayrollMonthUnlocked } from '../services/payrollLock.service.js';
import { buildCorrectedAttendance } from '../services/attendanceCorrectionApply.service.js';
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

  const today = companyTodayIso(company);
  if (date > today) throw new ApiError(400, 'You cannot correct a future attendance date.');
  const joinKey = calendarDateKey(employee.dateOfJoining || employee.joiningDate);
  const exitKey = calendarDateKey(employee.lastWorkingDate);
  if (joinKey && date < joinKey) throw new ApiError(400, 'This date is before the joining date.');
  if (exitKey && date > exitKey) throw new ApiError(400, 'This date is after the last working day.');
  await assertNotOnFullDayLeave(companyId, employee._id, date);
  await assertPayrollMonthUnlocked(companyId, date);

  const existingRecord = await AttendanceRecord.findOne({ companyId, employeeId: employee._id, date });
  const timezone = companyTimeZone(company);
  const checkInAt = requestedCheckIn ? parseCompanyLocalDateTime(requestedCheckIn, timezone, date) : null;
  let checkOutAt = requestedCheckOut ? parseCompanyLocalDateTime(requestedCheckOut, timezone, date) : null;
  if (requestedCheckIn && !checkInAt) throw new ApiError(400, 'Check-in time is not valid.');
  if (requestedCheckOut && !checkOutAt) throw new ApiError(400, 'Check-out time is not valid.');
  const effectiveCheckIn = checkInAt || existingRecord?.checkInTime;
  if (effectiveCheckIn && checkOutAt && checkOutAt <= effectiveCheckIn) {
    checkOutAt = DateTime.fromJSDate(checkOutAt).plus({ days: 1 }).toJSDate();
  }
  if (!checkInAt && !existingRecord?.checkInTime) {
    throw new ApiError(400, 'Enter the check-in time. A forgotten day needs both check-in and check-out.');
  }
  if (date < today && !checkOutAt && !existingRecord?.checkOutTime) {
    throw new ApiError(400, 'Enter the check-out time. A past day is marked present only after both times are approved.');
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

  await freezeCompanyPastLastWorkingDay(companyId);
  const correction = await AttendanceCorrection.findOne({ _id: req.params.id, companyId }).populate('employeeId');
  if (!correction) throw new ApiError(404, 'Attendance correction not found.');
  if (correction.status !== 'PENDING') throw new ApiError(400, 'This correction is no longer waiting for approval.');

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
  await assertPayrollMonthUnlocked(companyId, correction.date);
  await assertNotOnFullDayLeave(companyId, correction.employeeId._id, correction.date);
  const record = await AttendanceRecord.findOne({
    companyId,
    employeeId: correction.employeeId._id,
    date: correction.date,
  });
  const checkInTime = correction.requestedCheckIn || record?.checkInTime;
  const checkOutTime = correction.requestedCheckOut || record?.checkOutTime || null;
  if (!checkInTime) throw new ApiError(400, 'A check-in time is required to approve this correction.');
  const today = companyTodayIso(company);
  if (!checkOutTime && correction.date < today) {
    throw new ApiError(400, 'Check-out time is required before a past day can be marked present.');
  }

  const resolved = record
    ? await resolveRecordConfig(company, correction.employeeId._id, record)
    : await (async () => {
      const schedule = await resolveEmployeeScheduleForDate(correction.employeeId._id, correction.date, companyId);
      const config = configForSchedule(company, schedule);
      return { config, schedule, snapshot: shiftSnapshot(schedule, config) };
    })();
  const config = resolved.config;
  let corrected;
  try {
    corrected = buildCorrectedAttendance({
      checkInTime,
      checkOutTime,
      date: correction.date,
      today,
      config,
    });
  } catch (error) {
    throw new ApiError(400, error.message);
  }

  const payload = {
    ...corrected,
    notes: `Corrected: ${correction.reason}`,
    checkInMethod: record?.checkInMethod || 'MANUAL',
    checkOutMethod: checkOutTime ? (record?.checkOutMethod || 'MANUAL') : null,
    ...(resolved.snapshot || {}),
  };

  if (record) {
    Object.assign(record, payload);
    await record.save();
  } else {
    await AttendanceRecord.create({
      companyId,
      employeeId: correction.employeeId._id,
      date: correction.date,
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

  await freezeCompanyPastLastWorkingDay(companyId);
  const record = await AttendanceRecord.findOne({ _id: req.params.id, companyId }).populate('employeeId');
  if (!record) throw new ApiError(404, 'Attendance record not found.');
  if (record.overtimeStatus !== 'PENDING' || !(record.overtimeMinutes > 0)) {
    throw new ApiError(400, 'This record has no overtime waiting for approval.');
  }
  await assertPayrollMonthUnlocked(companyId, record.date);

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
