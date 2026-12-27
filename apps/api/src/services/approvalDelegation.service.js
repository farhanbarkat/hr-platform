import { ApprovalDelegation } from '../models/approvalDelegation.model.js';
import { Employee } from '../models/employee.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { companyTodayIso } from '../utils/companyCalendar.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isIsoDate = (value) => DATE_RE.test(String(value || ''));

export const rangesOverlap = (startA, endA, startB, endB) => startA <= endB && startB <= endA;

export async function companyToday(companyId) {
  const company = await Company.findById(companyId).select('defaultTimezone timezone').lean();
  return companyTodayIso(company);
}

export const leaveDateKey = (value) => {
  if (!value) return '';
  const raw = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  // Leave dates are stored as UTC midnight of the company calendar day.
  return date.toISOString().slice(0, 10);
};

export async function isEmployeeOnApprovedLeave(companyId, employeeId, today) {
  if (!employeeId) return false;
  const leaves = await LeaveRequest.find({
    companyId,
    employeeId,
    status: 'APPROVED',
  }).select('startDate endDate').lean();
  return leaves.some((leave) => {
    const start = leaveDateKey(leave.startDate);
    const end = leaveDateKey(leave.endDate);
    return start && end && start <= today && end >= today;
  });
}

export async function findActiveDelegation(companyId, delegatorEmployeeId, today) {
  if (!delegatorEmployeeId) return null;
  return ApprovalDelegation.findOne({
    companyId,
    delegatorEmployeeId,
    status: 'ACTIVE',
    startDate: { $lte: today },
    endDate: { $gte: today },
  }).lean();
}

export async function delegatorIdsForDelegate(companyId, delegateEmployeeId, today) {
  if (!delegateEmployeeId) return [];
  const rows = await ApprovalDelegation.find({
    companyId,
    delegateEmployeeId,
    status: 'ACTIVE',
    startDate: { $lte: today },
    endDate: { $gte: today },
  }).select('delegatorEmployeeId').lean();
  return rows.map((row) => row.delegatorEmployeeId);
}

export async function hasActiveDelegationAsDelegate(companyId, delegateEmployeeId) {
  const today = await companyToday(companyId);
  const ids = await delegatorIdsForDelegate(companyId, delegateEmployeeId, today);
  return ids.length > 0;
}

export async function canActForManager(companyId, actorEmployeeId, managerEmployeeId) {
  if (!actorEmployeeId || !managerEmployeeId) return false;
  if (String(actorEmployeeId) === String(managerEmployeeId)) return true;
  const today = await companyToday(companyId);
  const delegation = await findActiveDelegation(companyId, managerEmployeeId, today);
  return Boolean(delegation && String(delegation.delegateEmployeeId) === String(actorEmployeeId));
}

/**
 * If the manager is on approved leave and nobody available is covering,
 * stage-1 leave moves to HR so the request does not sit untouched.
 */
export async function managerStageDecision(companyId, managerId) {
  if (!managerId) return { status: 'PENDING_HR', escalated: true, assignedManagerId: null };
  const manager = await Employee.findOne({ _id: managerId, companyId }).select('employmentStatus').lean();
  if (!manager || ['TERMINATED', 'RESIGNED'].includes(manager.employmentStatus)) {
    return { status: 'PENDING_HR', escalated: true, assignedManagerId: null };
  }

  const today = await companyToday(companyId);
  const managerAway = await isEmployeeOnApprovedLeave(companyId, managerId, today);
  if (!managerAway) {
    return { status: 'PENDING_MANAGER', escalated: false, assignedManagerId: managerId };
  }

  const delegation = await findActiveDelegation(companyId, managerId, today);
  if (delegation) {
    const delegateAway = await isEmployeeOnApprovedLeave(companyId, delegation.delegateEmployeeId, today);
    if (!delegateAway) {
      return { status: 'PENDING_MANAGER', escalated: false, assignedManagerId: managerId };
    }
  }

  return { status: 'PENDING_HR', escalated: true, assignedManagerId: null };
}

export async function escalateUnavailableManagerLeaves(companyId) {
  const pending = await LeaveRequest.find({ companyId, status: 'PENDING_MANAGER' })
    .select('_id assignedManagerId employeeId')
    .lean();
  if (!pending.length) return 0;

  let escalated = 0;
  for (const request of pending) {
    let managerId = request.assignedManagerId;
    if (!managerId) {
      const applicant = await Employee.findOne({ _id: request.employeeId, companyId })
        .select('managerId reportingManagerId')
        .lean();
      managerId = applicant?.managerId || applicant?.reportingManagerId || null;
    }
    const decision = await managerStageDecision(companyId, managerId);
    if (decision.status === 'PENDING_HR') {
      await LeaveRequest.updateOne(
        { _id: request._id, companyId, status: 'PENDING_MANAGER' },
        { $set: { status: 'PENDING_HR', isEscalatedToHr: true, assignedManagerId: null } }
      );
      escalated += 1;
    }
  }
  return escalated;
}

export async function assertDelegationPayload({ companyId, delegatorEmployeeId, delegateEmployeeId, startDate, endDate, ignoreId = null }) {
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
    throw new ApiError(400, 'Delegation dates must use YYYY-MM-DD.');
  }
  if (endDate < startDate) throw new ApiError(400, 'Delegation end date cannot be before the start date.');
  if (String(delegatorEmployeeId) === String(delegateEmployeeId)) {
    throw new ApiError(400, 'A person cannot delegate approvals to themselves.');
  }

  const [delegator, delegate] = await Promise.all([
    Employee.findOne({ _id: delegatorEmployeeId, companyId }).select('_id employmentStatus'),
    Employee.findOne({ _id: delegateEmployeeId, companyId }).select('_id employmentStatus'),
  ]);
  if (!delegator || !delegate) throw new ApiError(404, 'Both people must belong to this company.');
  if (['TERMINATED', 'RESIGNED'].includes(delegator.employmentStatus)) {
    throw new ApiError(400, 'This manager has left the company, so their approvals cannot be delegated.');
  }
  if (['TERMINATED', 'RESIGNED'].includes(delegate.employmentStatus)) {
    throw new ApiError(400, 'Approvals cannot be delegated to someone who has left the company.');
  }

  const existing = await ApprovalDelegation.find({
    companyId,
    delegatorEmployeeId,
    status: 'ACTIVE',
    ...(ignoreId ? { _id: { $ne: ignoreId } } : {}),
  }).select('startDate endDate').lean();
  if (existing.some((row) => rangesOverlap(startDate, endDate, row.startDate, row.endDate))) {
    throw new ApiError(409, 'This manager already has an active delegation in that date range.');
  }
}
