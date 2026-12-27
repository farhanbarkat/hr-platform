import mongoose from 'mongoose';
import { Employee } from '../models/employee.model.js';
import { User } from '../models/user.model.js';
import { Department } from '../models/department.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { SalaryStructure } from '../models/salaryStructure.model.js';
import { SalaryType } from '../models/salaryType.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { AuditLog } from '../models/auditLog.model.js';
import { ApiError } from '../utils/ApiError.js';
import { rbacService } from './rbac.service.js';
import { SalaryStructureService } from './salaryStructure.service.js';
import {
  assertSalaryEffectiveFromAllowed,
  getMinSalaryEffectiveFrom,
} from './salaryEffectiveDate.service.js';
import { sendEmail } from '../utils/sendEmail.js';
import { invalidateLiveUserCache } from '../middlewares/auth.middleware.js';
import { normalizeWorkEmail } from '../utils/workEmail.js';
import { issueInvite } from './invite.service.js';

const WORK_MODES = ['ON_SITE', 'HYBRID', 'REMOTE'];
const PAY_ROLES = new Set(['COMPANY_ADMIN', 'ADMIN', 'HR', 'SUPER_ADMIN']);
const ROLE_CHANGE_ROLES = new Set(['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN']);
const ASSIGNABLE_ROLES = new Set(['EMPLOYEE', 'HELPDESK', 'MANAGER', 'HR']);

const asUtcDay = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
};

const moneyOf = (value) => {
  const n = Number(value?.toString?.() ?? value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export const canEditEmployeePay = (actorRole) => PAY_ROLES.has(String(actorRole || '').toUpperCase());
export { getMinSalaryEffectiveFrom, assertSalaryEffectiveFromAllowed };

/**
 * Transactional employment edit: profile + optional shift assignment + optional salary revision.
 */
export async function patchEmployeeEmployment({
  companyId,
  employeeId,
  actor,
  body = {},
  ipAddress,
  userAgent,
}) {
  if (!companyId) throw new ApiError(400, 'Company context is missing.');
  if (!mongoose.Types.ObjectId.isValid(employeeId)) throw new ApiError(400, 'This employee could not be opened. Refresh the page and try again.');

  const actorRole = String(actor?.role || '').toUpperCase();
  const actorId = actor?._id || actor?.id;

  const employee = await Employee.findOne({ _id: employeeId, companyId });
  if (!employee) throw new ApiError(404, 'Employee not found.');

  const account = await User.findOne({ _id: employee.userId, companyId });
  if (!account) throw new ApiError(404, 'User account not found.');

  const hasPayPayload = Object.prototype.hasOwnProperty.call(body, 'salaryChange')
    || Object.prototype.hasOwnProperty.call(body, 'basicSalary')
    || Object.prototype.hasOwnProperty.call(body, 'basicPay');
  const salaryChange = body.salaryChange || (hasPayPayload ? {
    basicPay: body.basicPay ?? body.basicSalary,
    effectiveFrom: body.effectiveFrom || body.salaryEffectiveFrom,
    salaryTypeId: body.salaryTypeId,
    allowances: body.allowances,
    notes: body.salaryNotes,
  } : null);

  if (salaryChange && !canEditEmployeePay(actorRole)) {
    throw new ApiError(403, 'Only HR or Company Admin can change employee pay.');
  }

  const updates = {};
  const copyFields = [
    'firstName', 'lastName', 'phone', 'designation', 'departmentId', 'managerId',
    'shiftId', 'workMode', 'allowRemoteAttendance', 'remoteAccessUntil', 'excludeFromPayroll',
    'cnic', 'dateOfJoining', 'employeeId', 'worksiteId',
  ];
  for (const field of copyFields) {
    if (Object.prototype.hasOwnProperty.call(body, field)) updates[field] = body[field];
  }
  if (Object.prototype.hasOwnProperty.call(body, 'department') && updates.departmentId === undefined) {
    updates.departmentId = body.department || null;
  }

  const isBlank = (value) => value === '' || value === undefined || value === 'null';
  for (const field of ['managerId', 'departmentId', 'shiftId', 'remoteAccessUntil', 'worksiteId']) {
    if (field in updates && isBlank(updates[field])) updates[field] = null;
  }
  if ('allowRemoteAttendance' in updates) updates.allowRemoteAttendance = Boolean(updates.allowRemoteAttendance);
  if ('excludeFromPayroll' in updates) {
    updates.excludeFromPayroll = updates.excludeFromPayroll === true || updates.excludeFromPayroll === 'true';
  }
  if ('workMode' in updates) {
    const mode = String(updates.workMode || '').toUpperCase();
    if (!WORK_MODES.includes(mode)) throw new ApiError(400, 'workMode must be ON_SITE, HYBRID, or REMOTE.');
    updates.workMode = mode;
  }
  if (updates.remoteAccessUntil) {
    const until = new Date(updates.remoteAccessUntil);
    if (!Number.isFinite(until.getTime())) throw new ApiError(400, 'remoteAccessUntil must be a valid date.');
    updates.remoteAccessUntil = until;
  }

  if (Object.prototype.hasOwnProperty.call(updates, 'cnic')) {
    const raw = String(updates.cnic || '').trim().replace(/\s/g, '');
    const match = raw.match(/^(\d{5})-?(\d{7})-?(\d)$/);
    if (!match) throw new ApiError(400, 'CNIC must be 13 digits in the format 12345-1234567-1.');
    const cnic = `${match[1]}-${match[2]}-${match[3]}`;
    const taken = await Employee.exists({ companyId, cnic, _id: { $ne: employeeId } });
    if (taken) throw new ApiError(409, 'This CNIC is already registered in your company. Check the number or open the existing employee.');
    updates.cnic = cnic;
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'employeeId')) {
    const nextCode = String(updates.employeeId || '').trim();
    if (!nextCode) throw new ApiError(400, 'Employee ID is required.');
    const taken = await Employee.exists({ companyId, employeeId: nextCode, _id: { $ne: employeeId } });
    if (taken) throw new ApiError(409, 'Another employee already uses this employee ID.');
    updates.employeeId = nextCode;
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'dateOfJoining')) {
    const joined = new Date(updates.dateOfJoining);
    if (!Number.isFinite(joined.getTime())) throw new ApiError(400, 'Joining date must be a valid date.');
    updates.dateOfJoining = joined;
    updates.joiningDate = joined;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'email')) {
    const normalizedEmail = normalizeWorkEmail(body.email);
    const currentEmail = String(account.email || employee.email || '').toLowerCase();
    if (normalizedEmail !== currentEmail) {
      const [emailTakenUser, emailTakenEmployee] = await Promise.all([
        User.exists({ email: normalizedEmail, _id: { $ne: account._id } }),
        Employee.exists({ companyId, email: normalizedEmail, _id: { $ne: employeeId } }),
      ]);
      if (emailTakenUser || emailTakenEmployee) {
        throw new ApiError(409, 'Another account already uses this email.');
      }
      updates.email = normalizedEmail;
    }
  }

  if (updates.managerId && String(updates.managerId) === String(employeeId)) {
    throw new ApiError(400, 'An employee cannot be their own manager.');
  }
  if (updates.departmentId) {
    if (!mongoose.Types.ObjectId.isValid(updates.departmentId)
      || !(await Department.exists({ _id: updates.departmentId, companyId }))) {
      throw new ApiError(400, 'Selected department does not exist in this company.');
    }
  }
  if (updates.managerId) {
    if (!mongoose.Types.ObjectId.isValid(updates.managerId)
      || !(await Employee.exists({ _id: updates.managerId, companyId, employmentStatus: { $nin: ['TERMINATED', 'RESIGNED'] } }))) {
      throw new ApiError(400, 'Selected manager does not exist in this company.');
    }
  }

  const shiftEffectiveFrom = body.shiftEffectiveFrom || body.shiftStartDate || null;
  let nextShiftId = Object.prototype.hasOwnProperty.call(updates, 'shiftId')
    ? updates.shiftId
    : undefined;
  if (nextShiftId) {
    if (!mongoose.Types.ObjectId.isValid(nextShiftId)
      || !(await ShiftTemplate.exists({ _id: nextShiftId, companyId, isActive: true }))) {
      throw new ApiError(400, 'Selected shift does not exist in this company.');
    }
  }

  let requestedRole = null;
  if (Object.prototype.hasOwnProperty.call(body, 'role')) {
    requestedRole = String(body.role || '').toUpperCase();
    if (!ASSIGNABLE_ROLES.has(requestedRole)) throw new ApiError(400, 'Choose a valid role for this person.');
    if (!ROLE_CHANGE_ROLES.has(actorRole)) {
      throw new ApiError(403, 'Only Company Admin or HR can update roles.');
    }
    if (account.role === 'COMPANY_ADMIN') {
      throw new ApiError(400, 'The Company Admin role cannot be changed here.');
    }
  }

  let salaryPayload = null;
  if (salaryChange) {
    const payAmount = Number(salaryChange.basicPay);
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      throw new ApiError(400, 'Basic salary is required and must be greater than zero.');
    }
    const { effective } = await assertSalaryEffectiveFromAllowed(
      companyId,
      salaryChange.effectiveFrom
    );
    let salaryTypeId = salaryChange.salaryTypeId || null;
    if (salaryTypeId) {
      if (!mongoose.Types.ObjectId.isValid(salaryTypeId)
        || !(await SalaryType.exists({ _id: salaryTypeId, companyId }))) {
        throw new ApiError(400, 'Selected salary type does not exist in this company.');
      }
    }
    salaryPayload = {
      basicPay: payAmount,
      effectiveFrom: effective,
      salaryTypeId,
      allowances: Array.isArray(salaryChange.allowances) ? salaryChange.allowances : [],
      notes: salaryChange.notes || 'Updated via Edit person.',
    };
  }

  const oldManagerId = employee.managerId ? String(employee.managerId) : null;
  const oldRole = account.role;
  const oldShiftId = employee.shiftId ? String(employee.shiftId) : null;
  const previousSalary = await SalaryStructure.findOne({
    companyId,
    employeeId,
    effectiveFrom: { $lte: new Date() },
  }).sort({ effectiveFrom: -1 }).lean();

  const session = await mongoose.startSession();
  let updatedEmployee;
  let newStructure = null;
  let shiftAssignment = null;
  let pendingLeavesTransferred = 0;
  const audits = [];

  try {
    await session.withTransaction(async () => {
      if ('managerId' in updates) updates.reportingManagerId = updates.managerId;

      if (Object.keys(updates).length) {
        updatedEmployee = await Employee.findOneAndUpdate(
          { _id: employeeId, companyId },
          { $set: updates },
          { new: true, runValidators: true, session }
        );
      } else {
        updatedEmployee = employee;
      }

      const accountUpdate = {};
      if (updates.firstName) accountUpdate.firstName = String(updates.firstName).trim();
      if (updates.lastName) accountUpdate.lastName = String(updates.lastName).trim();
      if (updates.email) accountUpdate.email = updates.email;
      if (requestedRole && requestedRole !== oldRole) accountUpdate.role = requestedRole;
      if (Object.keys(accountUpdate).length) {
        await User.updateOne(
          { _id: account._id, companyId },
          { $set: accountUpdate },
          { session }
        );
      }
      if (requestedRole && requestedRole !== oldRole) {
        audits.push({
          action: 'EMPLOYEE_ROLE_CHANGED',
          details: { from: oldRole, to: requestedRole },
        });
      }

      const shiftChanged = nextShiftId !== undefined && String(nextShiftId || '') !== String(oldShiftId || '');
      if (shiftChanged && nextShiftId) {
        const start = asUtcDay(shiftEffectiveFrom) || asUtcDay(new Date());
        const overlapping = await ShiftAssignment.findOne({
          companyId,
          employeeId,
          status: 'ACTIVE',
          $or: [
            { endDate: null, startDate: { $lte: start } },
            { startDate: { $lte: start }, endDate: { $gte: start } },
          ],
        }).session(session);

        if (overlapping) {
          const closedEnd = new Date(start.getTime() - 86400000);
          overlapping.endDate = closedEnd < overlapping.startDate ? overlapping.startDate : closedEnd;
          overlapping.status = overlapping.endDate < asUtcDay(new Date()) ? 'COMPLETED' : 'ACTIVE';
          await overlapping.save({ session });
        }

        [shiftAssignment] = await ShiftAssignment.create([{
          companyId,
          employeeId,
          shiftTemplateId: nextShiftId,
          startDate: start,
          endDate: null,
          inchargeId: overlapping?.inchargeId || null,
          status: 'ACTIVE',
          assignedBy: actorId,
        }], { session });

        audits.push({
          action: 'EMPLOYEE_SHIFT_CHANGED',
          details: {
            from: oldShiftId,
            to: String(nextShiftId),
            effectiveFrom: start.toISOString().slice(0, 10),
          },
        });
      } else if (shiftChanged && !nextShiftId) {
        // Cleared default shift — end active assignment on effective date
        const start = asUtcDay(shiftEffectiveFrom) || asUtcDay(new Date());
        await ShiftAssignment.updateMany(
          { companyId, employeeId, status: 'ACTIVE', endDate: null },
          { $set: { endDate: new Date(start.getTime() - 86400000), status: 'COMPLETED' } },
          { session }
        );
        audits.push({
          action: 'EMPLOYEE_SHIFT_CHANGED',
          details: { from: oldShiftId, to: null, effectiveFrom: start.toISOString().slice(0, 10) },
        });
      }

      if (salaryPayload) {
        await assertSalaryEffectiveFromAllowed(companyId, salaryPayload.effectiveFrom, session);
        const duplicate = await SalaryStructure.findOne({
          companyId,
          employeeId,
          effectiveFrom: salaryPayload.effectiveFrom,
        }).session(session);
        if (duplicate) {
          throw new ApiError(
            409,
            `A salary structure effective from ${salaryPayload.effectiveFrom.toISOString().slice(0, 10)} already exists.`
          );
        }

        const allowances = (salaryPayload.allowances || [])
          .filter((a) => a?.name && Number(a.amount) > 0)
          .map((a) => ({
            name: String(a.name).trim(),
            amount: mongoose.Types.Decimal128.fromString(String(Math.round(Number(a.amount)))),
            isTaxable: a.isTaxable !== false,
          }));

        [newStructure] = await SalaryStructure.create([{
          companyId,
          employeeId,
          salaryTypeId: salaryPayload.salaryTypeId,
          effectiveFrom: salaryPayload.effectiveFrom,
          currency: 'PKR',
          basicPay: mongoose.Types.Decimal128.fromString(String(salaryPayload.basicPay)),
          allowances,
          createdBy: actorId,
          notes: salaryPayload.notes,
        }], { session });

        const allowanceTotal = allowances.reduce((sum, a) => sum + moneyOf(a.amount), 0);
        await Employee.updateOne(
          { _id: employeeId, companyId },
          {
            $set: {
              basicSalary: salaryPayload.basicPay,
              'salaryStructure.basicSalary': salaryPayload.basicPay,
              'salaryStructure.allowances': allowanceTotal,
              'salaryStructure.currency': 'PKR',
            },
          },
          { session }
        );

        audits.push({
          action: 'EMPLOYEE_SALARY_CHANGED',
          details: {
            from: {
              basicPay: moneyOf(previousSalary?.basicPay),
              effectiveFrom: previousSalary?.effectiveFrom,
            },
            to: {
              basicPay: salaryPayload.basicPay,
              effectiveFrom: salaryPayload.effectiveFrom.toISOString().slice(0, 10),
            },
          },
        });
      }

      if ('managerId' in updates) {
        const newManagerId = updates.managerId ? String(updates.managerId) : null;
        if (newManagerId !== oldManagerId) {
          const pendingFilter = {
            companyId,
            employeeId,
            status: 'PENDING_MANAGER',
          };
          const pending = await LeaveRequest.find(pendingFilter).session(session).select('_id assignedManagerId');
          pendingLeavesTransferred = pending.length;

          if (pendingLeavesTransferred > 0) {
            await LeaveRequest.updateMany(
              pendingFilter,
              {
                $set: {
                  assignedManagerId: updates.managerId || null,
                },
              },
              { session }
            );
          }

          audits.push({
            action: 'EMPLOYEE_MANAGER_CHANGED',
            details: {
              from: oldManagerId,
              to: newManagerId,
              pendingLeaveRequestsTransferred: pendingLeavesTransferred,
              leaveRequestIds: pending.map((row) => String(row._id)),
            },
          });
        }
      }

      for (const entry of audits) {
        await AuditLog.create([{
          companyId,
          performedBy: actorId,
          action: entry.action,
          targetResource: 'Employee',
          targetId: employeeId,
          details: entry.details,
          ipAddress: ipAddress || '127.0.0.1',
          userAgent: userAgent || '',
        }], { session });
      }

      updatedEmployee = await Employee.findOne({ _id: employeeId, companyId }).session(session);
    });
  } finally {
    session.endSession();
  }

  if (requestedRole && requestedRole !== oldRole) {
    rbacService.invalidateUserCache(companyId, String(account._id));
    invalidateLiveUserCache(account._id);
  }

  let inviteResult = null;
  if (updates.email) {
    rbacService.invalidateUserCache(companyId, String(account._id));
    invalidateLiveUserCache(account._id);
    if (account.status === 'invited') {
      const invitedUser = await User.findOne({ _id: account._id, companyId });
      if (invitedUser) inviteResult = await issueInvite(invitedUser, { invitedBy: actorId });
    }
  }

  // Notify new manager about pending leave queue (best-effort, after commit).
  if (pendingLeavesTransferred > 0 && updates.managerId) {
    try {
      const newManager = await Employee.findOne({ _id: updates.managerId, companyId }).select('email firstName').lean();
      if (newManager?.email) {
        await sendEmail({
          to: newManager.email,
          subject: 'Pending leave approvals transferred to you',
          text: `${pendingLeavesTransferred} pending leave request(s) for ${updatedEmployee.firstName} ${updatedEmployee.lastName} now route to you as their manager.`,
        });
      }
    } catch {
      // ignore notify failures
    }
  }

  return {
    employee: updatedEmployee,
    salaryStructure: newStructure,
    shiftAssignment,
    pendingLeavesTransferred,
    roleChanged: Boolean(requestedRole && requestedRole !== oldRole),
    previousRole: oldRole,
    currentRole: requestedRole || oldRole,
    audits: audits.map((a) => a.action),
    emailChanged: Boolean(updates.email),
    inviteResent: Boolean(inviteResult),
    emailSent: inviteResult ? inviteResult.emailSent : undefined,
    inviteLink: inviteResult?.link,
  };
}

export async function getEmploymentEditMeta(companyId, employeeId) {
  const minSalaryEffectiveFrom = await getMinSalaryEffectiveFrom(companyId);
  const activeSalary = await SalaryStructureService.getActiveSalaryStructure(
    companyId,
    employeeId,
    new Date()
  );
  const history = await SalaryStructureService.getSalaryHistory(companyId, employeeId);
  return {
    minSalaryEffectiveFrom: minSalaryEffectiveFrom
      ? minSalaryEffectiveFrom.toISOString().slice(0, 10)
      : null,
    activeSalary,
    salaryHistory: history,
  };
}
