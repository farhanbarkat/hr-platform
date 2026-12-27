import { Employee } from '../models/employee.model.js';
import { canActForManager, companyToday, delegatorIdsForDelegate } from './approvalDelegation.service.js';

const HR_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'ADMIN', 'HR'];

export const isHrOrAdmin = (user) => {
  const role = String(user?.role || '').toUpperCase();
  const permissions = Array.isArray(user?.permissions) ? user.permissions : [];
  return HR_ROLES.includes(role) || permissions.includes('*');
};

const permissionList = (user) => (Array.isArray(user?.permissions) ? user.permissions : []);

export const canReviewCompanyLoans = (user) => {
  const permissions = permissionList(user);
  return isHrOrAdmin(user) || permissions.includes('finance.approve_loan') || permissions.includes('payroll.run');
};

export const canReviewCompanyExpenses = (user) => {
  const permissions = permissionList(user);
  return isHrOrAdmin(user)
    || permissions.includes('finance.approve_loan')
    || permissions.includes('payroll.run')
    || (permissions.includes('finance.view_dashboard') && permissions.includes('finance.approve_expense'));
};

export async function resolveActorEmployee(req) {
  const companyId = req.companyId || req.user?.companyId;
  return Employee.findOne({
    companyId,
    $or: [
      { userId: req.user._id },
      { email: req.user.email ? String(req.user.email).toLowerCase() : '' },
    ],
  });
}

export function managerIdOf(employee) {
  return employee?.managerId || employee?.reportingManagerId || null;
}

export async function teamEmployeeIds(companyId, managerEmployeeId) {
  if (!managerEmployeeId) return [];
  const rows = await Employee.find({
    companyId,
    $or: [{ managerId: managerEmployeeId }, { reportingManagerId: managerEmployeeId }],
  }).select('_id').lean();
  return rows.map((row) => row._id);
}

export async function coveredEmployeeIds(companyId, actorEmployeeId) {
  const today = await companyToday(companyId);
  const delegatorIds = await delegatorIdsForDelegate(companyId, actorEmployeeId, today);
  const ids = new Set();
  for (const managerId of [actorEmployeeId, ...delegatorIds]) {
    const team = await teamEmployeeIds(companyId, managerId);
    team.forEach((id) => ids.add(String(id)));
  }
  return [...ids];
}

export async function canApproveForEmployee(companyId, actorEmployee, targetEmployee) {
  if (!actorEmployee || !targetEmployee) return false;
  if (String(actorEmployee._id) === String(targetEmployee._id)) return false;
  const managerId = managerIdOf(targetEmployee);
  if (!managerId) return false;
  return canActForManager(companyId, actorEmployee._id, managerId);
}

export async function visibleEmployeeFilter(req) {
  if (isHrOrAdmin(req.user)) return null;
  const actor = await resolveActorEmployee(req);
  if (!actor) return { employeeId: { $in: [] } };
  const ids = await coveredEmployeeIds(req.companyId || req.user.companyId, actor._id);
  return { employeeId: { $in: ids } };
}
