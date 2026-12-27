import { AttendanceRecord } from '../models/attendance.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { companyTimeZone, companyTodayIso } from '../utils/companyCalendar.js';
import { calculateAttendanceRecord, calculateCheckIn } from './attendanceCalculations.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';
import { holidaySetForRange } from './attendanceDisplay.service.js';

const DAY_MS = 86400000;

const dateKey = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
};

export function eachLeaveDate(startDate, endDate) {
  const start = new Date(`${dateKey(startDate)}T00:00:00.000Z`);
  const end = new Date(`${dateKey(endDate)}T00:00:00.000Z`);
  const days = [];
  for (let time = start.getTime(); time <= end.getTime(); time += DAY_MS) {
    days.push(new Date(time).toISOString().slice(0, 10));
  }
  return days;
}

async function countableLeaveDates(request) {
  const dates = eachLeaveDate(request.startDate, request.endDate);
  if (!dates.length) return [];
  const company = await Company.findById(request.companyId);
  const holidays = await holidaySetForRange(company, dates[0], dates[dates.length - 1]);
  const working = [];
  for (const date of dates) {
    const schedule = await resolveEmployeeScheduleForDate(request.employeeId, date, request.companyId);
    if (schedule?.isDayOff || holidays.has(date)) continue;
    working.push(date);
  }
  return working;
}

export async function findApprovedLeaveOnDate(companyId, employeeId, dateStr) {
  const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
  const dayEnd = new Date(`${dateStr}T23:59:59.999Z`);
  return LeaveRequest.findOne({
    companyId,
    employeeId,
    status: 'APPROVED',
    startDate: { $lte: dayEnd },
    endDate: { $gte: dayStart },
  }).select('dayType startDate endDate').lean();
}

export async function assertNotOnFullDayLeave(companyId, employeeId, dateStr) {
  const leave = await findApprovedLeaveOnDate(companyId, employeeId, dateStr);
  if (!leave || (leave.dayType && leave.dayType !== 'FULL')) return leave;
  const schedule = await resolveEmployeeScheduleForDate(employeeId, dateStr, companyId);
  const company = await Company.findById(companyId);
  const holidays = await holidaySetForRange(company, dateStr, dateStr);
  if (schedule?.isDayOff || holidays.has(dateStr)) return leave;
  throw new ApiError(400, `You are on approved leave on ${dateStr}. Check-in is closed for that working day.`);
}

export async function markApprovedLeaveAttendance(request) {
  if (!request || request.status !== 'APPROVED') return;
  if (request.dayType && request.dayType !== 'FULL') return;

  const dates = await countableLeaveDates(request);
  for (const date of dates) {
    const existing = await AttendanceRecord.findOne({
      companyId: request.companyId,
      employeeId: request.employeeId,
      date,
    });
    if (existing) {
      existing.status = 'ON_LEAVE';
      existing.lateMinutes = 0;
      existing.earlyLeaveMinutes = 0;
      existing.overtimeMinutes = 0;
      existing.overtimeStatus = 'NONE';
      existing.requiresReview = Boolean(existing.checkInTime);
      existing.reviewReason = existing.checkInTime
        ? 'Punch recorded on an approved leave day.'
        : null;
      existing.notes = existing.notes || 'Marked on leave after approval.';
      await existing.save();
      continue;
    }
    await AttendanceRecord.create({
      companyId: request.companyId,
      employeeId: request.employeeId,
      date,
      checkInTime: null,
      status: 'ON_LEAVE',
      notes: 'Marked on leave after approval.',
    });
  }
}

export async function unmarkApprovedLeaveAttendance(request) {
  if (!request) return;
  const company = await Company.findById(request.companyId);
  const today = companyTodayIso(company);
  const timezone = companyTimeZone(company);
  const dates = eachLeaveDate(request.startDate, request.endDate);
  for (const date of dates) {
    const existing = await AttendanceRecord.findOne({
      companyId: request.companyId,
      employeeId: request.employeeId,
      date,
    });
    if (!existing || existing.status !== 'ON_LEAVE') continue;
    if (!existing.checkInTime) {
      await existing.deleteOne();
      continue;
    }
    const schedule = await resolveEmployeeScheduleForDate(request.employeeId, date, request.companyId);
    const config = {
      timezone,
      ...(company?.settings?.attendance || {}),
      shiftStart: schedule?.startTime,
      shiftEnd: schedule?.endTime,
      gracePeriodMinutes: schedule?.graceMinutes ?? company?.settings?.attendance?.gracePeriodMinutes,
      isFlexibleTiming: Boolean(schedule?.isFlexibleTiming || company?.settings?.attendance?.isFlexibleTiming),
    };
    if (existing.checkOutTime) {
      const metrics = calculateAttendanceRecord({
        checkInTime: existing.checkInTime,
        checkOutTime: existing.checkOutTime,
        config,
      });
      existing.status = metrics.status;
      existing.lateMinutes = metrics.lateMinutes;
      existing.earlyLeaveMinutes = metrics.earlyLeaveMinutes;
      existing.overtimeMinutes = metrics.overtimeMinutes;
      existing.totalWorkingMinutes = metrics.totalWorkingMinutes;
    } else {
      const checkIn = calculateCheckIn({ checkInTime: existing.checkInTime, config });
      existing.status = date < today ? 'MISSING_CHECKOUT' : (checkIn.status || 'PRESENT');
      existing.lateMinutes = checkIn.lateMinutes;
      existing.requiresReview = date < today;
      existing.reviewReason = date < today ? 'Missing check-out at end of day.' : null;
    }
    existing.notes = 'Leave cancelled; attendance restored from punches.';
    await existing.save();
  }
}
