import { ApprovalDelegation } from '../models/approvalDelegation.model.js';
import { Employee } from '../models/employee.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  assertDelegationPayload,
  companyToday,
  escalateUnavailableManagerLeaves,
} from '../services/approvalDelegation.service.js';

const actorEmployee = async (req) => {
  const companyId = req.companyId || req.user.companyId;
  if (req.user.employeeId) {
    const linked = await Employee.findOne({ _id: req.user.employeeId, companyId });
    if (linked) return linked;
  }
  return Employee.findOne({ userId: req.user._id, companyId });
};

const canManageDelegations = (req) => {
  const role = String(req.user?.role || '').toUpperCase();
  const permissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  return ['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN', 'ADMIN'].includes(role)
    || permissions.includes('*')
    || permissions.includes('company.manage_roles');
};

const populateDelegation = (query) => query
  .populate('delegatorEmployeeId', 'firstName lastName employeeId designation')
  .populate('delegateEmployeeId', 'firstName lastName employeeId designation');

export const listDelegationColleagues = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const me = await actorEmployee(req);
  const colleagues = await Employee.find({
    companyId,
    employmentStatus: { $nin: ['TERMINATED', 'RESIGNED'] },
    ...(me ? { _id: { $ne: me._id } } : {}),
  }).select('firstName lastName employeeId designation').sort({ firstName: 1, lastName: 1 }).lean();
  return res.status(200).json(new ApiResponse(200, colleagues, 'Colleagues retrieved.'));
});

export const listDelegations = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const me = await actorEmployee(req);
  const filter = { companyId };
  if (!canManageDelegations(req)) {
    if (!me) throw new ApiError(404, 'Employee record not found.');
    filter.$or = [{ delegatorEmployeeId: me._id }, { delegateEmployeeId: me._id }];
  }
  const rows = await populateDelegation(ApprovalDelegation.find(filter).sort({ createdAt: -1 })).lean();
  const today = await companyToday(companyId);
  return res.status(200).json(new ApiResponse(200, rows.map((row) => ({
    ...row,
    activeToday: row.status === 'ACTIVE' && row.startDate <= today && row.endDate >= today,
  })), 'Approval delegations retrieved.'));
});

export const createDelegation = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const me = await actorEmployee(req);
  const delegatorEmployeeId = req.body.delegatorEmployeeId || me?._id;
  const { delegateEmployeeId, startDate, endDate, note } = req.body;

  if (!canManageDelegations(req) && String(delegatorEmployeeId) !== String(me?._id)) {
    throw new ApiError(403, 'You can delegate only your own approvals.');
  }

  await assertDelegationPayload({ companyId, delegatorEmployeeId, delegateEmployeeId, startDate, endDate });
  const created = await ApprovalDelegation.create({
    companyId,
    delegatorEmployeeId,
    delegateEmployeeId,
    startDate,
    endDate,
    note: String(note || '').trim(),
    createdBy: req.user._id,
  });
  await escalateUnavailableManagerLeaves(companyId);
  const populated = await populateDelegation(ApprovalDelegation.findById(created._id)).lean();
  return res.status(201).json(new ApiResponse(201, populated, 'Approval delegation saved.'));
});

export const cancelDelegation = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const me = await actorEmployee(req);
  const row = await ApprovalDelegation.findOne({ _id: req.params.id, companyId });
  if (!row) throw new ApiError(404, 'Delegation not found.');
  if (!canManageDelegations(req) && String(row.delegatorEmployeeId) !== String(me?._id)) {
    throw new ApiError(403, 'You can cancel only your own delegation.');
  }
  row.status = 'CANCELLED';
  await row.save();
  await escalateUnavailableManagerLeaves(companyId);
  return res.status(200).json(new ApiResponse(200, row, 'Delegation cancelled.'));
});
