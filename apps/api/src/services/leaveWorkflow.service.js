import mongoose from 'mongoose';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { LeaveBalance } from '../models/leaveBalance.model.js';
import { Employee } from '../models/employee.model.js';
import { LeaveType } from '../models/leaveType.model.js';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { availableDays, ensureLeaveBalance } from './leaveBalance.service.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';
import { companyTimeZone } from '../utils/companyCalendar.js';
import { mergeHolidayLists } from '../utils/payrollHolidays.js';
import { CalendarEvent } from '../models/calendarEvent.model.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Parse a YYYY-MM-DD (or Date) as a UTC calendar day. */
const toUtcDay = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new ApiError(400, 'Invalid leave date.');
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

/**
 * Leave days between start and end (inclusive). Company weekly off days
 * (0 = Sunday ... 6 = Saturday) are not charged against the quota.
 */
export const calculateLeaveDays = (startDate, endDate, dayType = 'FULL', weeklyOffDays = [], holidayDates = []) => {
  const start = toUtcDay(startDate);
  const end = toUtcDay(endDate);
  const holidays = new Set((holidayDates || []).map((value) => String(value).slice(0, 10)));
  const isOff = (time) => {
    const day = new Date(time);
    const key = day.toISOString().slice(0, 10);
    return weeklyOffDays.includes(day.getUTCDay()) || holidays.has(key);
  };
  if (end < start) {
    throw new ApiError(400, 'End date cannot be earlier than start date.');
  }
  if (dayType === 'HALF_FIRST' || dayType === 'HALF_SECOND') {
    if (end !== start) throw new ApiError(400, 'A half-day leave must start and end on the same day.');
    if (isOff(start)) {
      throw new ApiError(400, 'The selected day is already a weekly off or holiday.');
    }
    return 0.5;
  }
  let days = 0;
  for (let t = start; t <= end; t += DAY_MS) {
    if (!isOff(t)) days += 1;
  }
  if (days === 0) {
    throw new ApiError(400, 'The selected dates fall entirely on weekly offs or holidays.');
  }
  return days;
};

const leaveHolidayDates = async (companyId, startDate, endDate, timeZone) => {
  const company = await Company.findById(companyId).select('settings.holidays defaultTimezone timezone').lean();
  const events = await CalendarEvent.find({
    companyId,
    type: 'HOLIDAY',
    $or: [{ teamId: null }, { teamId: { $exists: false } }],
    startDate: { $lte: new Date(endDate) },
    endDate: { $gte: new Date(startDate) },
  }).select('startDate endDate').lean();
  return mergeHolidayLists([company?.settings?.holidays || [], events], timeZone || companyTimeZone(company));
};

const employeeOffWeekdays = async (companyId, employeeId, startDate, endDate, fallbackOffs) => {
  const start = toUtcDay(startDate);
  const end = toUtcDay(endDate);
  const offKeys = new Set();
  let sawShift = false;
  for (let t = start; t <= end; t += DAY_MS) {
    const key = new Date(t).toISOString().slice(0, 10);
    const schedule = await resolveEmployeeScheduleForDate(employeeId, key, companyId);
    if (schedule && schedule.shiftName !== 'Unassigned') {
      sawShift = true;
      if (schedule.isDayOff) offKeys.add(key);
    } else if (fallbackOffs.includes(new Date(t).getUTCDay())) {
      offKeys.add(key);
    }
  }
  return { sawShift, offKeys };
};

export const getCompanyWeeklyOffDays = async (companyId) => {
  const company = await Company.findById(companyId).select('settings.weeklyOffDays').lean();
  const days = company?.settings?.weeklyOffDays;
  return Array.isArray(days) ? days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
};

/** Release the days a request was holding in LeaveBalance.pending. */
const releaseReservedQuota = async (request, session = null) => {
  if (!request.quotaReserved) return;
  await LeaveBalance.updateOne(
    {
      companyId: request.companyId,
      employeeId: request.employeeId,
      leaveTypeId: request.leaveTypeId,
      year: new Date(request.startDate).getUTCFullYear(),
    },
    [{ $set: { pending: { $max: [0, { $subtract: ['$pending', request.totalDays] }] } } }],
    { session }
  );
  request.quotaReserved = false;
};

/**
 * Apply for a new leave request with safe auto-escalation check
 */
export const submitLeaveRequest = async ({
  companyId,
  employeeId,
  leaveTypeId,
  startDate,
  endDate,
  dayType = 'FULL',
  reason,
}) => {
  if (!reason || !String(reason).trim()) {
    throw new ApiError(400, 'Please give a reason for the leave.');
  }

  const leaveType = await LeaveType.findOne({ _id: leaveTypeId, companyId });
  if (!leaveType || leaveType.isActive === false) {
    throw new ApiError(400, 'This leave type is not available. Please choose another one.');
  }

  const employee = await Employee.findOne({ _id: employeeId, companyId });
  if (employee?.finalSettlementPayslipId) {
    throw new ApiError(400, 'Leave cannot be requested after the final settlement has been issued.');
  }

  const company = await Company.findById(companyId).select('settings defaultTimezone timezone').lean();
  const weeklyOffDays = await getCompanyWeeklyOffDays(companyId);
  const holidays = await leaveHolidayDates(companyId, startDate, endDate, companyTimeZone(company));
  const shiftOffs = await employeeOffWeekdays(companyId, employeeId, startDate, endDate, weeklyOffDays);
  const start = toUtcDay(startDate);
  const end = toUtcDay(endDate);
  let totalDays = 0;
  if (dayType === 'HALF_FIRST' || dayType === 'HALF_SECOND') {
    totalDays = calculateLeaveDays(startDate, endDate, dayType, [], [...holidays, ...shiftOffs.offKeys]);
  } else {
    for (let t = start; t <= end; t += DAY_MS) {
      const key = new Date(t).toISOString().slice(0, 10);
      if (holidays.includes(key) || shiftOffs.offKeys.has(key)) continue;
      if (!shiftOffs.sawShift && weeklyOffDays.includes(new Date(t).getUTCDay())) continue;
      totalDays += 1;
    }
    if (totalDays === 0) throw new ApiError(400, 'The selected dates fall entirely on weekly offs or holidays.');
  }
  const leaveYear = Number(String(startDate).slice(0, 4)) || new Date(startDate).getUTCFullYear();
  if (new Date(endDate).getUTCFullYear() !== leaveYear) {
    throw new ApiError(400, 'A leave request cannot span two calendar years. Please split it at 31 December.');
  }

  // 1. No overlapping open or approved requests
  const overlap = await LeaveRequest.findOne({
    companyId,
    employeeId,
    status: { $in: ['PENDING_MANAGER', 'PENDING_HR', 'APPROVED'] },
    startDate: { $lte: new Date(endDate) },
    endDate: { $gte: new Date(startDate) },
  }).select('_id');
  if (overlap) {
    throw new ApiError(409, 'You already have a leave request covering some of these dates.');
  }

  // 2. Check the quota and reserve the days atomically (balance is created on demand)
  const balance = await ensureLeaveBalance({ companyId, employeeId, leaveType, year: leaveYear });
  const allowNegative = leaveType.isPaid === false && company?.settings?.allowUnpaidNegativeBalance === true;
  let reserved = null;
  if (!allowNegative) {
    reserved = await LeaveBalance.findOneAndUpdate(
      {
        _id: balance._id,
        $expr: { $gte: [{ $subtract: ['$remaining', '$pending'] }, totalDays] },
      },
      { $inc: { pending: totalDays } },
      { new: true }
    );
    if (!reserved) {
      const free = availableDays(balance);
      throw new ApiError(
        400,
        `Not enough ${leaveType.name} left. You requested ${totalDays} day(s) but only ${free} day(s) are available` +
          (balance.pending ? ` (${balance.pending} day(s) are waiting for approval).` : '.')
      );
    }
  } else {
    await LeaveBalance.updateOne({ _id: balance._id }, { $inc: { pending: totalDays } });
  }

  // 3. Determine initial status based on Manager availability (Auto-escalation)
  
  let initialStatus = 'PENDING_MANAGER';
  let isEscalated = false;

  const managerId = employee?.reportsTo || employee?.managerId;

  if (!managerId) {
    initialStatus = 'PENDING_HR';
    isEscalated = true;
  } else {
    const manager = await Employee.findOne({ _id: managerId, companyId });
    // Employee has no `status` field; use employmentStatus (checking `status`
    // escalated every request straight to HR).
    if (!manager || ['TERMINATED', 'RESIGNED'].includes(manager.employmentStatus)) {
      initialStatus = 'PENDING_HR';
      isEscalated = true;
    }
  }

  try {
    return await LeaveRequest.create({
      companyId,
      employeeId,
      leaveTypeId,
      startDate,
      endDate,
      totalDays,
      dayType,
      reason: String(reason).trim(),
      status: initialStatus,
      isEscalatedToHr: isEscalated,
      assignedManagerId: initialStatus === 'PENDING_MANAGER' ? (managerId || null) : null,
      quotaReserved: true,
    });
  } catch (error) {
    await LeaveBalance.updateOne({ _id: balance._id }, { $inc: { pending: -totalDays } });
    throw error;
  }
};

/**
 * Manager Approval (Stage 1)
 */
export const approveByManager = async ({
  requestId,
  approverEmployeeId,
  managerNotes = '',
  companyId,
}) => {
  const request = await LeaveRequest.findOne({ _id: requestId, companyId });

  if (!request) {
    throw new ApiError(404, 'Leave request not found.');
  }

  if (request.status !== 'PENDING_MANAGER') {
    throw new ApiError(400, `Cannot perform manager approval. Current status is ${request.status}.`);
  }

  // Self-approval block
  if (request.employeeId.toString() === approverEmployeeId.toString()) {
    throw new ApiError(403, 'Self-approval is blocked: You cannot approve your own leave request.');
  }

  const applicant = await Employee.findOne({ _id: request.employeeId, companyId }).select('managerId reportingManagerId reportsTo');
  const managerId = request.assignedManagerId || applicant?.managerId || applicant?.reportingManagerId || applicant?.reportsTo;
  if (managerId && String(managerId) !== String(approverEmployeeId)) {
    throw new ApiError(403, 'You can approve leave only for employees who report to you.');
  }

  request.status = 'PENDING_HR';
  request.managerApprovedBy = approverEmployeeId;
  request.managerApprovedAt = new Date();
  request.managerNotes = managerNotes;

  await request.save();
  return request;
};

/**
 * HR Approval (Stage 2 - Final Approval with Transactional Atomic Balance Decrement)
 */
export const approveByHr = async ({
  requestId,
  approverEmployeeId,
  hrNotes = '',
  companyId,
  approveAsUnpaid = false,
}) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const request = await LeaveRequest.findOne({ _id: requestId, companyId }).session(session);

    if (!request) {
      throw new ApiError(404, 'Leave request not found.');
    }

    if (request.status !== 'PENDING_HR') {
      throw new ApiError(400, `Cannot perform final HR approval. Current status is ${request.status}. Must be PENDING_HR.`);
    }

    // Self-approval block for HR
    if (request.employeeId.toString() === approverEmployeeId.toString()) {
      throw new ApiError(403, 'Self-approval is blocked: HR cannot approve their own leave request.');
    }

    const leaveYear = new Date(request.startDate).getUTCFullYear();
    const leaveType = await LeaveType.findOne({ _id: request.leaveTypeId, companyId }).session(session);
    if (!leaveType) {
      throw new ApiError(400, 'The leave type for this request no longer exists.');
    }

    const balance = await ensureLeaveBalance({
      companyId,
      employeeId: request.employeeId,
      leaveType,
      year: leaveYear,
      session,
    });

    // Days this request already holds in `pending` do not count against it.
    const heldByThisRequest = request.quotaReserved ? request.totalDays : 0;

    if (balance.remaining < request.totalDays) {
      if (!approveAsUnpaid) {
        throw new ApiError(
          400,
          `Insufficient leave balance (Remaining: ${balance.remaining}, Requested: ${request.totalDays}). To proceed, approver must explicitly set 'approveAsUnpaid: true'.`
        );
      }
      request.isUnpaidOverride = true;
      await releaseReservedQuota(request, session);
    } else {
      // Quota is consumed: used +days, remaining -days, release the reservation.
      const updatedBalance = await LeaveBalance.findOneAndUpdate(
        {
          _id: balance._id,
          remaining: { $gte: request.totalDays },
        },
        {
          $inc: {
            used: request.totalDays,
            remaining: -request.totalDays,
            pending: -heldByThisRequest,
          },
        },
        { new: true, session }
      );

      if (!updatedBalance) {
        throw new ApiError(409, 'Concurrent balance update detected. Please retry approval.');
      }
      if (updatedBalance.pending < 0) {
        await LeaveBalance.updateOne({ _id: updatedBalance._id }, { $set: { pending: 0 } }, { session });
      }
      request.quotaReserved = false;
    }

    request.status = 'APPROVED';
    request.hrApprovedBy = approverEmployeeId;
    request.hrApprovedAt = new Date();
    request.hrNotes = hrNotes;

    await request.save({ session });

    await session.commitTransaction();
    session.endSession();

    return request;
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    throw error;
  }
};

/**
 * Reject Leave Request (Manager or HR)
 */
export const rejectLeaveRequest = async ({
  requestId,
  approverEmployeeId,
  rejectionReason,
  companyId,
  asHr = false,
}) => {
  const request = await LeaveRequest.findOne({ _id: requestId, companyId });

  if (!request) {
    throw new ApiError(404, 'Leave request not found.');
  }

  if (!['PENDING_MANAGER', 'PENDING_HR'].includes(request.status)) {
    throw new ApiError(400, `Cannot reject leave in status '${request.status}'.`);
  }

  if (request.employeeId.toString() === approverEmployeeId.toString()) {
    throw new ApiError(403, 'Self-action blocked: You cannot reject your own leave request.');
  }

  if (request.status === 'PENDING_MANAGER' && !asHr) {
    const applicant = await Employee.findOne({ _id: request.employeeId, companyId }).select('managerId reportingManagerId reportsTo');
    const managerId = request.assignedManagerId || applicant?.managerId || applicant?.reportingManagerId || applicant?.reportsTo;
    if (managerId && String(managerId) !== String(approverEmployeeId)) {
      throw new ApiError(403, 'You can reject leave only for employees who report to you.');
    }
  }

  await releaseReservedQuota(request);
  request.status = 'REJECTED';
  request.rejectedBy = approverEmployeeId;
  request.rejectionReason = rejectionReason || 'Leave request rejected by approver.';

  await request.save();
  return request;
};

/**
 * Employee withdraws their own request while it is still awaiting approval;
 * the reserved days go back to their quota.
 */
export const cancelLeaveRequest = async ({ requestId, employeeId, companyId }) => {
  const request = await LeaveRequest.findOne({ _id: requestId, companyId, employeeId });
  if (!request) {
    throw new ApiError(404, 'Leave request not found.');
  }
  if (!['PENDING_MANAGER', 'PENDING_HR'].includes(request.status)) {
    throw new ApiError(400, `Only pending requests can be cancelled. This one is ${request.status}.`);
  }
  await releaseReservedQuota(request);
  request.status = 'CANCELLED';
  await request.save();
  return request;
};