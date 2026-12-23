import { AttendanceRecord } from '../models/attendance.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { ApiError } from '../utils/ApiError.js';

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
  if (leave && (!leave.dayType || leave.dayType === 'FULL')) {
    throw new ApiError(400, `You are on approved leave on ${dateStr}. Check-in is closed for that day.`);
  }
  return leave;
}

export async function markApprovedLeaveAttendance(request) {
  if (!request || request.status !== 'APPROVED') return;
  if (request.dayType && request.dayType !== 'FULL') return;

  const dates = eachLeaveDate(request.startDate, request.endDate);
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
