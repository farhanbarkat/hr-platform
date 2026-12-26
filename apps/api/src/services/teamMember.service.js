import mongoose from 'mongoose';
import { User } from '../models/user.model.js';
import { Employee } from '../models/employee.model.js';
import { Company } from '../models/company.model.js';
import { Department } from '../models/department.model.js';
import { SalaryType } from '../models/salaryType.model.js';
import { SalaryStructure } from '../models/salaryStructure.model.js';
import { ApiError } from '../utils/ApiError.js';
import { issueInvite } from './invite.service.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { ensureEmployeeLeaveBalances, seedDefaultLeaveTypes } from './leaveBalance.service.js';

// Roles that are company staff and therefore must have an Employee record.
export const STAFF_ROLES = ['HR', 'MANAGER', 'HELPDESK', 'EMPLOYEE'];
export const INVITABLE_ROLES = ['HR', 'MANAGER', 'HELPDESK', 'EMPLOYEE'];
export const INACTIVE_EMPLOYMENT_STATUSES = ['TERMINATED', 'RESIGNED'];

const ROLE_DESIGNATIONS = {
  COMPANY_ADMIN: 'Company Administrator',
  HR: 'HR Officer',
  MANAGER: 'Manager',
  HELPDESK: 'Helpdesk Agent',
  EMPLOYEE: 'Employee',
};

export const defaultDesignationForRole = (role) =>
  ROLE_DESIGNATIONS[String(role || '').toUpperCase()] || 'Employee';

const titleCase = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

/** Best-effort first/last name from an email local part ("ali.khan@x" -> Ali Khan). */
export const namesFromEmail = (email) => {
  const parts = String(email || '').split('@')[0].split(/[._-]+/).filter(Boolean);
  return {
    firstName: titleCase(parts.shift() || 'New'),
    lastName: titleCase(parts.join(' ') || 'Member'),
  };
};

/** Next free EMP-#### code for a company. */
export async function generateEmployeeCode(companyId, session = null) {
  const count = await Employee.countDocuments({ companyId }).session(session);
  for (let n = count + 1; n < count + 1000; n += 1) {
    const code = `EMP-${String(n).padStart(4, '0')}`;
    const taken = await Employee.exists({ companyId, employeeId: code }).session(session);
    if (!taken) return code;
  }
  return `EMP-${Date.now().toString().slice(-6)}`;
}

/** Throws 403 when adding `additional` active employees would exceed the plan's seat limit. */
export async function assertSeatsAvailable(companyId, additional = 1) {
  const company = await Company.findById(companyId).select(
    'plan tier subscriptionPlan maxEmployees maxSeats monthlyPricePkr enabledModules'
  );
  if (!company) throw new ApiError(404, 'Company not found.');
  company.normalizeSaasEntitlements();
  const active = await Employee.countDocuments({
    companyId,
    employmentStatus: { $nin: INACTIVE_EMPLOYMENT_STATUSES },
  });
  const limit = company.maxEmployees || 25;
  if (active + additional > limit) {
    throw new ApiError(
      403,
      `Employee seat limit reached (${limit}). Upgrade your subscription to add more team members.`
    );
  }
}

/** Allowance lines for a salary structure, derived from the company's pay defaults. */
export function allowancesFromDefaults(company, basicPay) {
  const allowances = company?.payrollDefaults?.allowances || [];
  return allowances
    .filter((a) => a?.name && Number(a.percentOfBasic) > 0)
    .map((a) => ({
      name: a.name,
      amount: Math.round((Number(basicPay) * Number(a.percentOfBasic)) / 100),
      isTaxable: a.isTaxable !== false,
    }));
}

/** Only the allowances HR actually entered for this person. Empty means none. */
export function resolveHireAllowances(allowances) {
  if (!Array.isArray(allowances)) return [];
  return allowances
    .filter((a) => a?.name && Number(a.amount) > 0)
    .map((a) => ({
      name: String(a.name).trim(),
      amount: Math.round(Number(a.amount)),
      isTaxable: a.isTaxable !== false,
    }));
}

/**
 * Create the first salary structure for an employee from the company's pay
 * defaults so payroll readiness doesn't block on a brand-new hire.
 */
export async function createInitialSalaryStructure({
  company,
  employee,
  salaryTypeId,
  basicPay,
  createdBy,
  session = null,
  allowances = null,
}) {
  const amount = Number(basicPay);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const resolvedAllowances = resolveHireAllowances(allowances);
  const [structure] = await SalaryStructure.create([{
    companyId: company._id,
    employeeId: employee._id,
    salaryTypeId: salaryTypeId || company.payrollDefaults?.defaultSalaryTypeId || null,
    effectiveFrom: employee.dateOfJoining || new Date(),
    currency: company.currency || 'PKR',
    basicPay: String(amount),
    allowances: resolvedAllowances,
    createdBy,
    notes: 'Created when this employee was hired.',
  }], { session });

  await Employee.updateOne(
    { _id: employee._id },
    {
      $set: {
        basicSalary: amount,
        'salaryStructure.basicSalary': amount,
        'salaryStructure.allowances': resolvedAllowances.reduce((sum, a) => sum + a.amount, 0),
        'salaryStructure.currency': company.currency || 'PKR',
      },
    },
    { session }
  );
  return structure;
}

/**
 * Make sure a user has a linked Employee record in their company (links an
 * existing record by userId/email, or creates a placeholder the member will
 * complete themselves). Idempotent. Returns the Employee.
 */
export async function ensureEmployeeForUser(user, { session = null } = {}) {
  if (!user?.companyId) return null;
  const companyId = user.companyId._id || user.companyId;
  const email = String(user.email || '').toLowerCase();

  let employee = await Employee.findOne({
    companyId,
    $or: [{ userId: user._id }, ...(user.employeeId ? [{ _id: user.employeeId }] : []), { email }],
  }).session(session);

  if (!employee) {
    const fallbackNames = namesFromEmail(email);
    [employee] = await Employee.create([{
      companyId,
      userId: user._id,
      firstName: user.firstName || fallbackNames.firstName,
      lastName: user.lastName || fallbackNames.lastName,
      email,
      employeeId: await generateEmployeeCode(companyId, session),
      designation: defaultDesignationForRole(user.role),
      dateOfJoining: user.createdAt || new Date(),
      employmentStatus: user.status === 'disabled' ? 'TERMINATED' : 'ACTIVE',
      isProfileComplete: ['COMPANY_ADMIN', 'ADMIN'].includes(String(user.role || '').toUpperCase()),
    }], { session });
  } else if (!employee.userId || String(employee.userId) !== String(user._id)) {
    employee.userId = user._id;
    await employee.save({ session });
  }

  if (
    ['COMPANY_ADMIN', 'ADMIN'].includes(String(user.role || '').toUpperCase())
    && employee.isProfileComplete === false
  ) {
    employee.isProfileComplete = true;
    employee.profileCompletedAt = employee.profileCompletedAt || new Date();
    await employee.save({ session });
  }

  if (!user.employeeId || String(user.employeeId) !== String(employee._id)) {
    await User.updateOne({ _id: user._id }, { $set: { employeeId: employee._id } }, { session });
    user.employeeId = employee._id;
  }
  return employee;
}

/**
 * Invite a new team member: creates a linked User (status invited) and
 * Employee (profile incomplete), an optional first salary structure, and
 * sends the invite email. Rolls back the records if creation fails.
 */
export async function provisionTeamMember({
  companyId,
  invitedBy,
  email,
  firstName,
  lastName,
  role = 'EMPLOYEE',
  departmentId = null,
  designation,
  managerId = null,
  salaryTypeId = null,
  basicSalary = null,
  dateOfJoining = null,
  skipSeatCheck = false,
}) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedRole = String(role || 'EMPLOYEE').toUpperCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new ApiError(400, `"${email}" is not a valid email address.`);
  }
  if (!INVITABLE_ROLES.includes(normalizedRole)) {
    throw new ApiError(400, `Invalid role "${role}".`);
  }
  if (await User.exists({ email: normalizedEmail })) {
    throw new ApiError(409, `${normalizedEmail} already has an OpsDeck account.`);
  }
  if (await Employee.exists({ companyId, email: normalizedEmail })) {
    throw new ApiError(409, `${normalizedEmail} is already in your employee directory.`);
  }
  if (departmentId) {
    if (!mongoose.Types.ObjectId.isValid(departmentId) || !(await Department.exists({ _id: departmentId, companyId }))) {
      throw new ApiError(400, 'Selected department does not exist in this company.');
    }
  }
  if (managerId) {
    if (!mongoose.Types.ObjectId.isValid(managerId) || !(await Employee.exists({ _id: managerId, companyId }))) {
      throw new ApiError(400, 'Selected manager does not exist in this company.');
    }
  }
  if (salaryTypeId) {
    if (!mongoose.Types.ObjectId.isValid(salaryTypeId) || !(await SalaryType.exists({ _id: salaryTypeId, companyId }))) {
      throw new ApiError(400, 'Selected salary type does not exist in this company.');
    }
  }
  if (!skipSeatCheck) await assertSeatsAvailable(companyId, 1);

  const company = await Company.findById(companyId);
  const names = namesFromEmail(normalizedEmail);
  const user = await User.create({
    firstName: String(firstName || '').trim() || names.firstName,
    lastName: String(lastName || '').trim() || names.lastName,
    email: normalizedEmail,
    status: 'invited',
    role: normalizedRole,
    companyId,
    invitedBy,
  });

  let employee;
  try {
    const defaultShift = await ShiftTemplate.findOne({ companyId, isActive: { $ne: false } }).sort({ createdAt: 1 }).select('_id');
    const joiningDate = dateOfJoining ? new Date(dateOfJoining) : new Date();
    employee = await Employee.create({
      companyId,
      userId: user._id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: normalizedEmail,
      employeeId: await generateEmployeeCode(companyId),
      departmentId: departmentId || null,
      designation: String(designation || '').trim() || defaultDesignationForRole(normalizedRole),
      managerId: managerId || null,
      reportingManagerId: managerId || null,
      shiftId: defaultShift?._id || null,
      dateOfJoining: joiningDate,
      joiningDate,
      employmentStatus: 'PROBATION',
      isProfileComplete: false,
    });
    user.employeeId = employee._id;
    await user.save();
    if (defaultShift) {
      await ShiftAssignment.create({
        companyId,
        employeeId: employee._id,
        shiftTemplateId: defaultShift._id,
        startDate: joiningDate,
        endDate: null,
        status: 'ACTIVE',
        assignedBy: invitedBy,
      });
    }
    await seedDefaultLeaveTypes(companyId);
    const joiningYear = joiningDate.getUTCFullYear();
    const currentYear = new Date().getUTCFullYear();
    const leaveYears = joiningYear === currentYear ? [currentYear] : [joiningYear, currentYear];
    for (const year of leaveYears) {
      await ensureEmployeeLeaveBalances(companyId, employee._id, year, { seedTypes: false });
    }
    if (basicSalary) {
      await createInitialSalaryStructure({
        company,
        employee,
        salaryTypeId,
        basicPay: basicSalary,
        createdBy: invitedBy,
      });
    }
  } catch (error) {
    if (employee) {
      await SalaryStructure.deleteMany({ employeeId: employee._id });
      await ShiftAssignment.deleteMany({ employeeId: employee._id });
      await Employee.deleteOne({ _id: employee._id });
    }
    await User.deleteOne({ _id: user._id });
    throw error;
  }

  const invite = await issueInvite(user, { invitedBy });
  return { user, employee, invite };
}

/**
 * Keep a member's login in step with their employment: terminated/resigned
 * employees are disabled and signed out; reinstated ones get access back.
 */
export async function syncLoginAccessForEmployee(employee, { session = null } = {}) {
  if (!employee?.userId) return;
  const user = await User.findOne({ _id: employee.userId, companyId: employee.companyId })
    .select('+password status role')
    .session(session);
  if (!user || ['SUPER_ADMIN', 'COMPANY_ADMIN'].includes(user.role)) return;

  let statusChanged = false;
  if (INACTIVE_EMPLOYMENT_STATUSES.includes(String(employee.employmentStatus).toUpperCase())) {
    if (user.status !== 'disabled') {
      await User.updateOne(
        { _id: user._id },
        { $set: { status: 'disabled', refreshTokens: [] } },
        { session }
      );
      statusChanged = true;
    }
  } else if (user.status === 'disabled') {
    await User.updateOne(
      { _id: user._id },
      { $set: { status: user.password ? 'active' : 'invited' } },
      { session }
    );
    statusChanged = true;
  }

  if (statusChanged) {
    try {
      const { invalidateLiveUserCache } = await import('../middlewares/auth.middleware.js');
      invalidateLiveUserCache(user._id);
    } catch {
      // Cache invalidation is best-effort.
    }
  }
}
