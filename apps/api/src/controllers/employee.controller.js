import { Employee } from '../models/employee.model.js';
import { User } from '../models/user.model.js';
import { buildScopedFilter } from '../utils/scopeFilter.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import mongoose from 'mongoose';
import { issueInvite } from '../services/invite.service.js';
import { AuditLog } from '../models/auditLog.model.js';
import { Company } from '../models/company.model.js';
import { Department } from '../models/department.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import {
  INACTIVE_EMPLOYMENT_STATUSES,
  createInitialSalaryStructure,
  syncLoginAccessForEmployee,
} from '../services/teamMember.service.js';
import { SalaryType } from '../models/salaryType.model.js';
import { CustomRole } from '../models/customRole.model.js';
import { rbacService } from '../services/rbac.service.js';
import { ensureEmployeeLeaveBalances, seedDefaultLeaveTypes } from '../services/leaveBalance.service.js';
import { closeShiftDutiesForExit } from '../services/shiftLifecycle.service.js';
import { freezePendingRequestsForExit } from '../services/exitFreeze.service.js';
import { releaseTeamAndDelegationDuties } from '../services/exitDuty.service.js';
import { isHrOrAdmin, resolveActorEmployee, coveredEmployeeIds } from '../services/teamScope.service.js';
import { isExitedEmployment } from '../utils/shiftDates.js';
import { normalizeWorkEmail } from '../utils/workEmail.js';
import {
  applyProfileToEmployee,
  profileFormValues,
  validateEmployeeProfile,
} from '../utils/profileValidation.js';
import {
  patchEmployeeEmployment,
  getEmploymentEditMeta,
  canEditEmployeePay,
} from '../services/employmentPatch.service.js';
import { excludeCompanyOwners } from '../utils/workforceScope.js';
import { companyTodayIso } from '../utils/companyCalendar.js';
import {
  hydrateDefaultShifts,
  loadScheduleContext,
  resolveScheduleFromContext,
} from '../utils/shiftResolver.js';
import {
  applyOrRequestBankDetails,
  reviewBankChangeRequest,
} from '../services/bankDetails.service.js';

const resolveCompanyCustomRoleId = async (companyId, customRoleId) => {
  if (customRoleId === undefined) return undefined;
  if (customRoleId === null || customRoleId === '') return null;
  if (!mongoose.Types.ObjectId.isValid(customRoleId)) {
    throw new ApiError(400, 'Selected custom role is invalid.');
  }
  const role = await CustomRole.findOne({ _id: customRoleId, companyId, isActive: true }).select('_id');
  if (!role) throw new ApiError(400, 'Selected custom role does not exist or is inactive in this company.');
  return role._id;
};

const PK_CNIC_RE = /^(\d{5})-?(\d{7})-?(\d)$/;

const normalizeHireCnic = (raw, country = 'PK') => {
  const cnic = String(raw || '').trim();
  if (String(country).toUpperCase() === 'PK') {
    const match = cnic.replace(/\s/g, '').match(PK_CNIC_RE);
    if (!match) {
      throw new ApiError(400, 'CNIC must be 13 digits in the format 12345-1234567-1.', [
        { field: 'cnic', message: 'CNIC must be 13 digits in the format 12345-1234567-1.' },
      ]);
    }
    return `${match[1]}-${match[2]}-${match[3]}`;
  }
  if (!/^[A-Za-z0-9-]{5,20}$/.test(cnic)) {
    throw new ApiError(400, 'National ID must be 5–20 letters, digits or dashes.', [
      { field: 'cnic', message: 'National ID must be 5–20 letters, digits or dashes.' },
    ]);
  }
  return cnic;
};

const asObjectOrUndefined = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;

// Fields HR/Admin may change through PUT /employees/:id. Anything else
// (companyId, userId, timestamps...) is ignored to prevent cross-tenant moves.
const EMPLOYEE_UPDATABLE_FIELDS = [
  'firstName', 'lastName', 'phone', 'address', 'emergencyContact', 'cnic', 'dateOfBirth',
  'bankDetails', 'employeeId', 'departmentId', 'designation', 'jobTitle', 'managerId',
  'shiftId', 'dateOfJoining', 'joiningDate', 'contractEndDate', 'lastWorkingDate',
  'employmentStatus', 'basicSalary', 'customRoleId', 'excludeFromPayroll',
  'allowRemoteAttendance', 'remoteAccessUntil', 'workMode', 'worksiteId',
];

const WORK_MODES = ['ON_SITE', 'HYBRID', 'REMOTE'];

export const isRemoteAttendanceCurrentlyAllowed = (employee, at = new Date()) => {
  if (!employee) return false;
  if (employee.allowRemoteAttendance === true) return true;
  if (!employee.remoteAccessUntil) return false;
  const until = new Date(employee.remoteAccessUntil);
  if (!Number.isFinite(until.getTime())) return false;
  // Treat a date-only value as valid through the end of that calendar day (UTC).
  const endOfAccess = until.getUTCHours() === 0
    && until.getUTCMinutes() === 0
    && until.getUTCSeconds() === 0
    && until.getUTCMilliseconds() === 0
    ? new Date(Date.UTC(until.getUTCFullYear(), until.getUTCMonth(), until.getUTCDate(), 23, 59, 59, 999))
    : until;
  return at.getTime() <= endOfAccess.getTime();
};


/**
 * @desc    Check email/CNIC availability inside the current company (hire wizard step 1)
 * @route   GET /api/v1/employees/availability
 */
export const checkEmployeeAvailability = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  if (!companyId) throw new ApiError(400, 'Company context is missing.');

  const company = await Company.findById(companyId).select('country').lean();
  const email = String(req.query.email || '').trim().toLowerCase();
  const rawCnic = String(req.query.cnic || '').trim();

  const result = { emailAvailable: true, cnicAvailable: true, email: null, cnic: null };

  if (email) {
    result.email = email;
    const [empHit, userHit] = await Promise.all([
      Employee.exists({ companyId, email }),
      User.exists({ email, companyId }),
    ]);
    result.emailAvailable = !empHit && !userHit;
  }

  if (rawCnic) {
    let normalized = rawCnic;
    try {
      normalized = normalizeHireCnic(rawCnic, company?.country || 'PK');
    } catch (error) {
      return res.status(200).json(new ApiResponse(200, {
        ...result,
        cnic: rawCnic,
        cnicAvailable: false,
        cnicInvalid: true,
        cnicMessage: error.message,
      }, 'Availability checked.'));
    }
    result.cnic = normalized;
    result.cnicAvailable = !(await Employee.exists({ companyId, cnic: normalized }));
  }

  return res.status(200).json(new ApiResponse(200, result, 'Availability checked.'));
});

/**
 * @desc    Create Employee + Auth User Account (HR / Admin only) — transactional hire
 * @route   POST /api/v1/employees
 */
export const createEmployee = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;

  if (!companyId) {
    throw new ApiError(400, 'Company context is missing.');
  }

  const {
    firstName,
    lastName,
    email,
    cnic,
    phone,
    address,
    emergencyContact,
    employeeId,
    department,
    departmentId,
    designation,
    managerId,
    shiftId,
    dateOfJoining,
    employmentStatus,
    role,
    customRoleId,
    basicSalary,
    salaryTypeId,
    allowances,
    excludeFromPayroll,
    allowRemoteAttendance,
    remoteAccessUntil,
    workMode,
    worksiteId,
  } = req.body;

  const company = await Company.findById(companyId);
  if (!company) throw new ApiError(404, 'Company subscription record not found.');
  company.normalizeSaasEntitlements();
  if (company.isModified()) await company.save();

  if (!['TERMINATED', 'RESIGNED'].includes(String(employmentStatus || 'PROBATION').toUpperCase())) {
    const activeEmployeeCount = await Employee.countDocuments({
      companyId,
      employmentStatus: { $nin: ['TERMINATED', 'RESIGNED'] },
    });
    if (activeEmployeeCount >= company.maxEmployees) {
      throw new ApiError(
        403,
        `Employee seat limit reached (${company.maxEmployees}). Upgrade your subscription to add more employees.`
      );
    }
  }

  const resolvedCustomRoleId = await resolveCompanyCustomRoleId(companyId, customRoleId || null);

  const requestedRole = String(role || 'EMPLOYEE').toUpperCase();
  const actorRole = String(req.user?.role || '').toUpperCase();
  const assignableRoles = ['EMPLOYEE', 'HELPDESK', 'MANAGER', 'HR'];
  if (!assignableRoles.includes(requestedRole)) {
    throw new ApiError(400, 'Choose a valid role for this person.');
  }
  if (requestedRole !== 'EMPLOYEE' && !['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN'].includes(actorRole)) {
    throw new ApiError(403, 'Only Company Admin or HR can assign this role.');
  }

  const resolvedDeptId = department || departmentId;
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const joiningDate = dateOfJoining ? new Date(dateOfJoining) : null;
  const payAmount = Number(basicSalary);

  if (
    !firstName ||
    !lastName ||
    !normalizedEmail ||
    !cnic ||
    !employeeId ||
    !resolvedDeptId ||
    !designation ||
    !dateOfJoining
  ) {
    throw new ApiError(400, 'All required fields (including Department) must be provided.');
  }
  if (!joiningDate || Number.isNaN(joiningDate.getTime())) {
    throw new ApiError(400, 'dateOfJoining must be a valid date.');
  }
  if (!Number.isFinite(payAmount) || payAmount <= 0) {
    throw new ApiError(400, 'Basic salary is required and must be greater than zero.', [
      { field: 'basicSalary', message: 'Basic salary is required and must be greater than zero.' },
    ]);
  }

  const normalizedCnic = normalizeHireCnic(cnic, company.country || 'PK');

  if (!mongoose.Types.ObjectId.isValid(resolvedDeptId)
    || !(await Department.exists({ _id: resolvedDeptId, companyId }))) {
    throw new ApiError(400, 'Selected department does not exist in this company.');
  }

  if (managerId) {
    if (!mongoose.Types.ObjectId.isValid(managerId)) {
      throw new ApiError(400, 'Choose a manager from this company.');
    }
    const manager = await Employee.findOne({ _id: managerId, companyId }).select('employmentStatus');
    if (!manager) {
      throw new ApiError(400, 'Assigned manager does not exist in this company.');
    }
    if (isExitedEmployment(manager.employmentStatus)) {
      throw new ApiError(400, 'That manager has left the company. Choose an active manager.');
    }
  }

  let resolvedShiftId = shiftId || null;
  if (resolvedShiftId) {
    if (!mongoose.Types.ObjectId.isValid(resolvedShiftId)
      || !(await ShiftTemplate.exists({ _id: resolvedShiftId, companyId, isActive: true }))) {
      throw new ApiError(400, 'Selected shift does not exist in this company.');
    }
  }

  let resolvedSalaryTypeId = salaryTypeId || company.payrollDefaults?.defaultSalaryTypeId || null;
  if (resolvedSalaryTypeId) {
    if (!mongoose.Types.ObjectId.isValid(resolvedSalaryTypeId)
      || !(await SalaryType.exists({ _id: resolvedSalaryTypeId, companyId }))) {
      throw new ApiError(400, 'Selected salary type does not exist in this company.');
    }
  }

  const existingEmployee = await Employee.findOne({
    companyId,
    $or: [{ email: normalizedEmail }, { employeeId: String(employeeId).trim() }, { cnic: normalizedCnic }],
  });
  if (existingEmployee) {
    const field = existingEmployee.email === normalizedEmail
      ? 'email'
      : existingEmployee.cnic === normalizedCnic
        ? 'cnic'
        : 'employeeId';
    throw new ApiError(409, `An employee with this ${field} already exists in your company.`, [
      { field, message: `This ${field} is already used in your company.` },
    ]);
  }

  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    throw new ApiError(409, 'A user account with this email already exists.', [
      { field: 'email', message: 'A user account with this email already exists.' },
    ]);
  }

  const resolvedWorkMode = WORK_MODES.includes(String(workMode || '').toUpperCase())
    ? String(workMode).toUpperCase()
    : 'ON_SITE';
  let resolvedRemoteUntil = null;
  if (remoteAccessUntil) {
    resolvedRemoteUntil = new Date(remoteAccessUntil);
    if (!Number.isFinite(resolvedRemoteUntil.getTime())) {
      throw new ApiError(400, 'remoteAccessUntil must be a valid date.');
    }
  }

  // Seed leave types outside the hire transaction (company-level, idempotent).
  await seedDefaultLeaveTypes(companyId);

  const joiningYear = joiningDate.getUTCFullYear();
  const currentYear = new Date().getUTCFullYear();
  const leaveYears = joiningYear === currentYear ? [currentYear] : [joiningYear, currentYear];

  const session = await mongoose.startSession();
  let newUser;
  let newEmployee;

  try {
    await session.withTransaction(async () => {
      [newUser] = await User.create([{
        firstName: String(firstName).trim(),
        lastName: String(lastName).trim(),
        email: normalizedEmail,
        status: 'invited',
        role: requestedRole,
        customRoleId: resolvedCustomRoleId,
        companyId,
      }], { session });

      [newEmployee] = await Employee.create([{
        companyId,
        userId: newUser._id,
        firstName: String(firstName).trim(),
        lastName: String(lastName).trim(),
        email: normalizedEmail,
        cnic: normalizedCnic,
        phone: phone || '',
        address: asObjectOrUndefined(address),
        emergencyContact: asObjectOrUndefined(emergencyContact),
        employeeId: String(employeeId).trim(),
        departmentId: resolvedDeptId,
        designation: String(designation).trim(),
        isProfileComplete: false,
        managerId: managerId || null,
        reportingManagerId: managerId || null,
        customRoleId: resolvedCustomRoleId,
        shiftId: resolvedShiftId,
        dateOfJoining: joiningDate,
        joiningDate,
        employmentStatus: employmentStatus || 'PROBATION',
        excludeFromPayroll: Boolean(excludeFromPayroll),
        allowRemoteAttendance: Boolean(allowRemoteAttendance),
        remoteAccessUntil: resolvedRemoteUntil,
        workMode: resolvedWorkMode,
        worksiteId: worksiteId || null,
      }], { session });

      await User.updateOne(
        { _id: newUser._id },
        { $set: { employeeId: newEmployee._id } },
        { session }
      );
      newUser.employeeId = newEmployee._id;

      await createInitialSalaryStructure({
        company,
        employee: newEmployee,
        salaryTypeId: resolvedSalaryTypeId,
        basicPay: payAmount,
        createdBy: req.user._id || req.user.id,
        session,
        allowances: Array.isArray(allowances) ? allowances : null,
      });

      if (resolvedShiftId) {
        await ShiftAssignment.create([{
          companyId,
          employeeId: newEmployee._id,
          shiftTemplateId: resolvedShiftId,
          startDate: joiningDate,
          endDate: null,
          inchargeId: managerId || null,
          status: 'ACTIVE',
          assignedBy: req.user._id || req.user.id,
        }], { session });
      }

      for (const year of leaveYears) {
        await ensureEmployeeLeaveBalances(companyId, newEmployee._id, year, {
          session,
          seedTypes: false,
        });
      }
    });
  } finally {
    session.endSession();
  }

  // Invite email only after a successful commit — never roll back the hire for email failure.
  let invite = { expiresAt: null, emailSent: false };
  try {
    invite = await issueInvite(newUser, { invitedBy: req.user._id || req.user.id });
  } catch (error) {
    console.error('[Employee] Invite dispatch failed after hire commit:', error.message);
  }

  const backdated = joiningDate < new Date(new Date().toDateString());

  return res.status(201).json(
    new ApiResponse(
      201,
      {
        employee: newEmployee,
        authAccount: {
          userId: newUser._id,
          email: newUser.email,
          role: newUser.role,
          status: 'invited',
          inviteExpiresAt: invite.expiresAt,
          inviteEmailSent: Boolean(invite.emailSent),
        },
        hireNotes: {
          backdatedJoining: backdated,
          leaveYears,
          message: backdated
            ? 'Leave balances start from the hire year; payroll will prorate from this joining date in the next run. Past attendance is not backfilled.'
            : 'Leave balances and salary structure are ready for punch, leave, and the next payroll run.',
        },
      },
      invite.emailSent
        ? 'Employee hired successfully. Invite email sent.'
        : 'Employee hired successfully, but the invite email could not be sent. Use "Resend invite" or share the invite link.'
    )
  );
});

const todayShiftOf = (schedule) => ({
  name: schedule?.shiftName || 'Company standard hours',
  startTime: schedule?.startTime || null,
  endTime: schedule?.endTime || null,
  isDayOff: Boolean(schedule?.isDayOff),
  source: schedule?.source || 'COMPANY_FALLBACK',
});

const attachTodayShifts = async (companyId, employees = []) => {
  const plain = employees.map((employee) => (
    typeof employee?.toObject === 'function' ? employee.toObject() : employee
  ));
  if (!plain.length) return [];
  const company = await Company.findById(companyId).select('timezone defaultTimezone').lean();
  const todayIso = companyTodayIso(company);
  const context = await loadScheduleContext(
    companyId,
    plain.map((employee) => employee._id),
    todayIso,
    todayIso
  );
  await hydrateDefaultShifts(companyId, plain, context);
  return plain.map((employee) => ({
    ...employee,
    currentShift: todayShiftOf(resolveScheduleFromContext(context, employee, todayIso)),
  }));
};

/**
 * @desc    Get All Employees (Scoped to Tenant, with Org Manager Info)
 * @route   GET /api/v1/employees
 */
export const getEmployees = asyncHandler(async (req, res) => {
  const scopedFilter = await buildScopedFilter(req);
  const companyId = req.companyId || req.user?.companyId;

  const { department, status, search, profileStatus, page = 1, limit = 20 } = req.query;

  const query = {
    ...scopedFilter,
    companyId,
  };
  query.$and = [];

  const viewerRole = String(req.user?.role || '').toUpperCase();
  const squadDirectory = String(req.query.directory || '') === 'squad'
    && (
      isHrOrAdmin(req.user)
      || viewerRole === 'MANAGER'
      || (Array.isArray(req.user?.permissions) && (req.user.permissions.includes('*') || req.user.permissions.includes('team.create')))
    );
  if (viewerRole === 'EMPLOYEE') {
    // buildScopedFilter scopes child collections by `employeeId` (ObjectId);
    // on the Employee collection that field is the string employee code.
    const selfId = query.employeeId;
    delete query.employeeId;
    delete query.userId;
    query.$and.push(selfId ? { _id: selfId } : { userId: req.user._id });
  } else if (viewerRole === 'MANAGER' && !squadDirectory) {
    const self = await Employee.findOne({
      companyId,
      $or: [{ userId: req.user._id }, { email: req.user.email }],
    }).select('_id');
    delete query.departmentId;
    const visible = [];
    if (self) visible.push({ managerId: self._id }, { reportingManagerId: self._id }, { _id: self._id });
    query.$and.push(visible.length ? { $or: visible } : { _id: new mongoose.Types.ObjectId() });
  }

  if (department && department.trim() !== '' && department !== 'ALL') {
    const trimmedDept = department.trim();
    const conditions = [];
    if (/^[a-fA-F0-9]{24}$/.test(trimmedDept)) {
      conditions.push({ departmentId: trimmedDept });
    }
    const namedDepartment = await Department.findOne({
      companyId,
      name: new RegExp(`^${trimmedDept.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    }).select('_id').lean();
    if (namedDepartment?._id) conditions.push({ departmentId: namedDepartment._id });
    query.$and.push(conditions.length ? { $or: conditions } : { _id: null });
  }

  // ✅ Status Filter
  if (status && status !== 'ALL' && status.trim() !== '') {
    query.employmentStatus = status.toUpperCase();
  }

  // ✅ Search Filter
  if (search && search.trim() !== '') {
    const s = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query.$and.push({
      $or: [
        { firstName: { $regex: s, $options: 'i' } },
        { lastName: { $regex: s, $options: 'i' } },
        { email: { $regex: s, $options: 'i' } },
        { employeeId: { $regex: s, $options: 'i' } },
      ],
    });
  }
  if (profileStatus === 'incomplete') query.$and.push({ isProfileComplete: false });
  if (String(req.query.includeOwners || '') !== 'true') {
    await excludeCompanyOwners(query, companyId);
  }
  if (query.$and.length === 0) delete query.$and;

  const employees = await Employee.find(query)
    .populate({
      path: 'departmentId',
      select: 'name code',
      strictPopulate: false,
    })
    .populate({
      path: 'userId',
      select: 'role status',
      strictPopulate: false,
    })
    .populate({
      path: 'managerId',
      select: 'firstName lastName email designation employeeId',
      strictPopulate: false,
    })
    .populate({
      path: 'reportingManagerId',
      select: 'firstName lastName email designation employeeId',
      strictPopulate: false,
    })
    .sort({ createdAt: -1 })
    .skip((Number(page) - 1) * Number(limit))
    .limit(Number(limit));

  const total = await Employee.countDocuments(query);
  const employeesWithShift = await attachTodayShifts(companyId, employees);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        employees: employeesWithShift,
        total,
        page: Number(page),
        limit: Number(limit),
      },
      'Employees retrieved successfully.'
    )
  );
});

const activeEmployeeFilter = {
  employmentStatus: { $nin: ['TERMINATED', 'RESIGNED', 'INACTIVE'] },
};

export const getManagerDirectReports = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { managerId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(managerId)) {
    throw new ApiError(400, 'Choose a manager from the employee list.');
  }

  const manager = await Employee.exists({ _id: managerId, companyId });
  if (!manager) throw new ApiError(404, 'Manager not found in this company.');

  const employees = await Employee.find({
    companyId,
    ...activeEmployeeFilter,
    $or: [{ reportingManagerId: managerId }, { managerId }],
  })
    .select('firstName lastName employeeId employeeCode designation department departmentId')
    .populate('departmentId', 'name code')
    .sort({ firstName: 1, lastName: 1 })
    .lean();

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        count: employees.length,
        employees: employees.map((employee) => ({
          _id: employee._id,
          firstName: employee.firstName,
          lastName: employee.lastName,
          employeeCode: employee.employeeCode || employee.employeeId,
          designation: employee.designation,
          department: employee.departmentId || employee.department || null,
        })),
      },
      'Direct reports retrieved successfully.'
    )
  );
});

const assertNoCircularHierarchy = async ({ companyId, oldManagerId, newManagerId, session }) => {
  const visited = new Set();
  let currentId = newManagerId.toString();

  while (currentId) {
    if (currentId === oldManagerId.toString()) {
      throw new ApiError(400, 'Cannot reassign reports to a manager below the old manager in the hierarchy.');
    }
    if (visited.has(currentId)) {
      throw new ApiError(400, 'Existing employee hierarchy contains a circular reporting relationship.');
    }
    visited.add(currentId);

    const employee = await Employee.findOne({ _id: currentId, companyId })
      .select('reportingManagerId managerId')
      .session(session)
      .lean();
    if (!employee) break;
    currentId = (employee.reportingManagerId || employee.managerId)?.toString() || null;
  }
};

export const reassignManager = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const role = String(req.user?.role || '').toUpperCase();
  if (!['COMPANY_ADMIN', 'HR'].includes(role)) {
    throw new ApiError(403, 'Only Company Admin or HR can reassign managers.');
  }

  const { oldManagerId, newManagerId, employeeIds } = req.body;
  if (
    !mongoose.Types.ObjectId.isValid(oldManagerId) ||
    !mongoose.Types.ObjectId.isValid(newManagerId)
  ) {
    throw new ApiError(400, 'Both manager IDs must be valid ObjectIds.');
  }
  if (oldManagerId.toString() === newManagerId.toString()) {
    throw new ApiError(400, 'Old and new managers must be different.');
  }
  if (employeeIds !== undefined && !Array.isArray(employeeIds)) {
    throw new ApiError(400, 'employeeIds must be an array when provided.');
  }
  const selectedEmployeeIds = (employeeIds || []).map((id) => {
    if (!mongoose.Types.ObjectId.isValid(id)) throw new ApiError(400, 'All employee IDs must be valid ObjectIds.');
    return new mongoose.Types.ObjectId(id);
  });

  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const [oldManager, newManager] = await Promise.all([
      Employee.findOne({ _id: oldManagerId, companyId }).session(session),
      Employee.findOne({
        _id: newManagerId,
        companyId,
        employmentStatus: { $in: ['ACTIVE', 'PROBATION', 'ON_LEAVE'] },
      }).session(session),
    ]);
    if (!oldManager) throw new ApiError(404, 'Old manager not found in this company.');
    if (!newManager) throw new ApiError(404, 'New manager is missing or inactive.');

    await assertNoCircularHierarchy({ companyId, oldManagerId, newManagerId, session });

    const filter = {
      companyId,
      ...activeEmployeeFilter,
      $or: [{ reportingManagerId: oldManagerId }, { managerId: oldManagerId }],
      ...(selectedEmployeeIds.length ? { _id: { $in: selectedEmployeeIds } } : {}),
    };
    const result = await Employee.updateMany(
      filter,
      { $set: { reportingManagerId: newManagerId, managerId: newManagerId } },
      { session }
    );
    const modifiedCount = result.modifiedCount ?? result.nModified ?? 0;

    await AuditLog.create(
      [{
        companyId,
        performedBy: req.user._id || req.user.id,
        action: 'MANAGER_REPORTS_REASSIGNED',
        targetResource: 'Employee',
        targetId: oldManager._id,
        details: { oldManagerId, newManagerId, transferredCount: modifiedCount },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      }],
      { session }
    );

    await session.commitTransaction();
    return res.status(200).json(
      new ApiResponse(
        200,
        { modifiedCount, message: `Successfully transferred ${modifiedCount} direct reports to the new manager.` },
        'Direct reports reassigned successfully.'
      )
    );
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
});

/**
 * @desc    Get Single Employee Profile & Direct Reports Hierarchy
 * @route   GET /api/v1/employees/:id
 */
export const getEmployeeById = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { id } = req.params;

  // 🛡️ Guard: Check valid 24-character ObjectId
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, 'This employee could not be opened. Refresh the page and try again.');
  }

  const employee = await Employee.findOne({ _id: id, companyId })
    .populate('managerId', 'firstName lastName email designation employeeId')
    .populate('userId', 'role status');

  if (!employee) {
    throw new ApiError(404, 'Employee profile not found.');
  }

  if (!isHrOrAdmin(req.user)) {
    const actor = await resolveActorEmployee(req);
    const allowed = new Set(actor ? await coveredEmployeeIds(companyId, actor._id) : []);
    if (actor?._id) allowed.add(String(actor._id));
    if (!allowed.has(String(employee._id))) {
      throw new ApiError(403, 'You can open only your own profile or the profiles of people who report to you.');
    }
  }

  // Get direct reports for this employee
  const directReports = await Employee.find({
    companyId,
    $or: [{ reportingManagerId: id }, { managerId: id }],
    ...activeEmployeeFilter,
  })
    .select('firstName lastName email designation employeeId employmentStatus');

  const [employeeWithShift] = await attachTodayShifts(companyId, [employee]);

  return res.status(200).json(
    new ApiResponse(200, { employee: employeeWithShift, directReports }, 'Employee details and direct reports retrieved.')
  );
});

/**
 * @desc    Update Full Employee Profile (HR / Admin Only)
 * @route   PUT /api/v1/employees/:id
 */
export const updateEmployee = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { id } = req.params;

  const employee = await Employee.findOne({ _id: id, companyId });
  if (!employee) {
    throw new ApiError(404, 'Employee not found.');
  }

  // Prevent self-management recursion
  if (req.body.managerId && req.body.managerId.toString() === id.toString()) {
    throw new ApiError(400, 'An employee cannot be their own manager.');
  }

  const updates = {};
  let emailChanged = false;
  let inviteWasPending = false;
  if (Object.prototype.hasOwnProperty.call(req.body, 'email')) {
    const normalizedEmail = normalizeWorkEmail(req.body.email);
    const account = employee.userId
      ? await User.findOne({ _id: employee.userId, companyId }).select('status email')
      : null;
    const currentEmail = String(account?.email || employee.email || '').toLowerCase();
    // The profile form always posts the current email. A real change is allowed
    // so HR can correct an invite that went to the wrong address.
    if (normalizedEmail !== currentEmail) {
      const [emailTakenUser, emailTakenEmployee] = await Promise.all([
        User.exists({ email: normalizedEmail, ...(account ? { _id: { $ne: account._id } } : {}) }),
        Employee.exists({ companyId, email: normalizedEmail, _id: { $ne: employee._id } }),
      ]);
      if (emailTakenUser || emailTakenEmployee) {
        throw new ApiError(409, 'Another account already uses this email.', [
          { field: 'email', message: 'Another account already uses this email.' },
        ]);
      }
      if (account) {
        account.email = normalizedEmail;
        await account.save();
        inviteWasPending = account.status === 'invited';
      }
      updates.email = normalizedEmail;
      emailChanged = true;
    }
  }
  for (const field of EMPLOYEE_UPDATABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) updates[field] = req.body[field];
  }
  if (Object.prototype.hasOwnProperty.call(req.body, 'department') && !updates.departmentId) {
    updates.departmentId = req.body.department || null;
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'cnic')) {
    const company = await Company.findById(companyId).select('country');
    updates.cnic = normalizeHireCnic(updates.cnic, company?.country || 'PK');
    const cnicTaken = await Employee.exists({
      companyId,
      cnic: updates.cnic,
      _id: { $ne: employee._id },
    });
    if (cnicTaken) {
      throw new ApiError(409, 'This CNIC is already registered in your company.', [
        { field: 'cnic', message: 'This CNIC is already registered in your company.' },
      ]);
    }
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'employeeId')) {
    const nextCode = String(updates.employeeId || '').trim();
    if (!nextCode) {
      throw new ApiError(400, 'Employee ID is required.', [{ field: 'employeeId', message: 'Employee ID is required.' }]);
    }
    const codeTaken = await Employee.exists({
      companyId,
      employeeId: nextCode,
      _id: { $ne: employee._id },
    });
    if (codeTaken) {
      throw new ApiError(409, 'Another employee already uses this employee ID.', [
        { field: 'employeeId', message: 'Another employee already uses this employee ID.' },
      ]);
    }
    updates.employeeId = nextCode;
  }
  if (updates.dateOfJoining) updates.joiningDate = updates.dateOfJoining;

  // Forms send "" for an empty select/date. Optional links and dates become
  // null (e.g. a top-level Company Admin has no reporting manager); casting ""
  // to an ObjectId/Date used to reject the whole save.
  const isBlank = (value) => value === '' || value === undefined || value === 'null';
  for (const field of ['managerId', 'departmentId', 'shiftId', 'customRoleId',
    'joiningDate', 'contractEndDate', 'lastWorkingDate', 'dateOfBirth', 'remoteAccessUntil']) {
    if (field in updates && isBlank(updates[field])) updates[field] = null;
  }
  if ('allowRemoteAttendance' in updates) {
    updates.allowRemoteAttendance = Boolean(updates.allowRemoteAttendance);
  }
  if ('workMode' in updates) {
    const mode = String(updates.workMode || '').toUpperCase();
    if (!WORK_MODES.includes(mode)) {
      throw new ApiError(400, 'workMode must be ON_SITE, HYBRID, or REMOTE.');
    }
    updates.workMode = mode;
  }
  if (updates.remoteAccessUntil) {
    const until = new Date(updates.remoteAccessUntil);
    if (!Number.isFinite(until.getTime())) {
      throw new ApiError(400, 'remoteAccessUntil must be a valid date.');
    }
    updates.remoteAccessUntil = until;
  }
  // Required fields cannot be cleared: say which one instead of a validation error.
  const requiredErrors = [];
  for (const [field, label] of [['firstName', 'First name'], ['lastName', 'Last name'],
    ['designation', 'Designation'], ['dateOfJoining', 'Joining date'], ['employeeId', 'Employee ID']]) {
    if (field in updates && (updates[field] === null || String(updates[field]).trim() === '')) {
      requiredErrors.push({ field, message: `${label} is required.` });
    }
  }
  if (requiredErrors.length) {
    throw new ApiError(400, requiredErrors.map((e) => e.message).join(' '), requiredErrors);
  }
  if (updates.employmentStatus !== undefined) {
    updates.employmentStatus = String(updates.employmentStatus).toUpperCase();
    const selfEmployeeId = req.user?.employeeId ? String(req.user.employeeId) : null;
    if (
      INACTIVE_EMPLOYMENT_STATUSES.includes(updates.employmentStatus) &&
      (String(employee.userId) === String(req.user?._id) || selfEmployeeId === String(employee._id))
    ) {
      throw new ApiError(400, 'You cannot deactivate your own account.');
    }
  }
  if (updates.departmentId) {
    const { Department } = await import('../models/department.model.js');
    if (!mongoose.Types.ObjectId.isValid(updates.departmentId) ||
      !(await Department.exists({ _id: updates.departmentId, companyId }))) {
      throw new ApiError(400, 'Selected department does not exist in this company.');
    }
  }
  if (updates.managerId) {
    if (!mongoose.Types.ObjectId.isValid(updates.managerId)) {
      throw new ApiError(400, 'Choose a manager from this company.');
    }
    const manager = await Employee.findOne({ _id: updates.managerId, companyId }).select('employmentStatus');
    if (!manager) {
      throw new ApiError(400, 'Selected manager does not exist in this company.');
    }
    if (isExitedEmployment(manager.employmentStatus)) {
      throw new ApiError(400, 'That manager has left the company. Choose an active manager.');
    }
  }
  if ('customRoleId' in updates) {
    updates.customRoleId = await resolveCompanyCustomRoleId(companyId, updates.customRoleId);
  }
  for (const nested of ['address', 'emergencyContact', 'bankDetails']) {
    if (nested in updates && !asObjectOrUndefined(updates[nested])) delete updates[nested];
  }

  const actorRole = String(req.user?.role || '').toUpperCase();
  const isHrBankEditor = ['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN', 'ADMIN'].includes(actorRole);
  const bankPayload = updates.bankDetails;
  const paymentMethodPayload = updates.paymentMethod;
  if (bankPayload || paymentMethodPayload !== undefined) {
    delete updates.bankDetails;
    delete updates.paymentMethod;
    await applyOrRequestBankDetails({
      companyId,
      employeeId: id,
      actor: req.user,
      bankDetails: bankPayload || employee.bankDetails,
      paymentMethod: paymentMethodPayload,
      asHr: isHrBankEditor,
    });
  }

  if (Object.prototype.hasOwnProperty.call(req.body, 'role')) {
    const requestedRole = String(req.body.role || '').toUpperCase();
    const actorRole = String(req.user?.role || '').toUpperCase();
    if (!['EMPLOYEE', 'HELPDESK', 'MANAGER', 'HR'].includes(requestedRole)) {
      throw new ApiError(400, 'Choose a valid role for this person.');
    }
    if (!['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN'].includes(actorRole)) {
      throw new ApiError(403, 'Only Company Admin or HR can update roles.');
    }
    const account = await User.findOne({ _id: employee.userId, companyId });
    if (!account) throw new ApiError(404, 'User account not found.');
    if (account.role === 'COMPANY_ADMIN') {
      throw new ApiError(400, 'The Company Admin role cannot be changed here.');
    }
    account.role = requestedRole;
    await account.save();
  }
  // A reporting manager is always optional (Company Admins are top-level);
  // keep both manager fields in sync, including clearing them.
  if ('managerId' in updates) {
    updates.reportingManagerId = updates.managerId;
  }

  // Payroll prorates final pay up to lastWorkingDate, so an exit always needs
  // one (default: today); reinstating clears a stale one.
  if (updates.employmentStatus !== undefined) {
    const exiting = ['RESIGNED', 'TERMINATED'].includes(updates.employmentStatus);
    const lwdGiven = Object.prototype.hasOwnProperty.call(updates, 'lastWorkingDate') && updates.lastWorkingDate;
    if (exiting && !lwdGiven && !employee.lastWorkingDate) {
      const now = new Date();
      updates.lastWorkingDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    }
    if (!exiting && !lwdGiven && employee.lastWorkingDate &&
      ['RESIGNED', 'TERMINATED'].includes(employee.employmentStatus)) {
      updates.lastWorkingDate = null;
    }
  }

  if ('excludeFromPayroll' in updates) {
    updates.excludeFromPayroll = updates.excludeFromPayroll === true || updates.excludeFromPayroll === 'true';
  }

  // Pay revisions must go through PATCH /employment (HR/Admin only) with effectiveFrom.
  if ('basicSalary' in updates && !canEditEmployeePay(req.user?.role)) {
    throw new ApiError(403, 'Only HR or Company Admin can change employee pay.');
  }
  if ('basicSalary' in updates) {
    // Keep denormalized field writable for HR, but prefer salary structure revisions.
    updates.basicSalary = Number(updates.basicSalary);
  }

  let updatedEmployee;
  try {
    updatedEmployee = await Employee.findOneAndUpdate(
      { _id: id, companyId },
      { $set: updates },
      { new: true, runValidators: true }
    ).populate('managerId', 'firstName lastName email designation');
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, 'Another employee in your company already uses this email, employee ID or CNIC.');
    }
    throw error;
  }

  if (employee.userId && Object.prototype.hasOwnProperty.call(updates, 'customRoleId')) {
    await User.updateOne(
      { _id: employee.userId, companyId },
      { $set: { customRoleId: updates.customRoleId || null } }
    );
    rbacService.invalidateUserCache(companyId, employee.userId);
  }

  if (employee.userId && (updates.firstName || updates.lastName)) {
    const nameUpdate = {};
    if (updates.firstName) nameUpdate.firstName = String(updates.firstName).trim();
    if (updates.lastName) nameUpdate.lastName = String(updates.lastName).trim();
    await User.updateOne({ _id: employee.userId, companyId }, { $set: nameUpdate });
  }

  // Deactivating an employee disables their login (and reinstating restores it).
  if (updates.employmentStatus !== undefined) {
    await syncLoginAccessForEmployee(updatedEmployee);
    if (INACTIVE_EMPLOYMENT_STATUSES.includes(String(updatedEmployee.employmentStatus || '').toUpperCase())) {
      await closeShiftDutiesForExit({
        companyId,
        employeeId: updatedEmployee._id,
        lastWorkingDate: updatedEmployee.lastWorkingDate,
      });
      await freezePendingRequestsForExit(companyId, updatedEmployee._id);
      await releaseTeamAndDelegationDuties(companyId, updatedEmployee._id);
    }
  }

  let inviteResult = null;
  if (emailChanged && inviteWasPending && employee.userId) {
    const invitedUser = await User.findOne({ _id: employee.userId, companyId });
    if (invitedUser) {
      inviteResult = await issueInvite(invitedUser, { invitedBy: req.user._id || req.user.id });
    }
  }
  if (emailChanged && employee.userId) {
    rbacService.invalidateUserCache(companyId, employee.userId);
  }

  const profileMessage = emailChanged && inviteResult
    ? (inviteResult.emailSent
      ? 'Email updated and a new invite was sent to the corrected address.'
      : 'Email updated, but the new invite could not be sent. Use Resend invite or copy the invite link.')
    : emailChanged
      ? 'Email updated. The employee signs in with the corrected address.'
      : 'Employee profile updated successfully.';

  return res.status(200).json(
    new ApiResponse(200, {
      ...(updatedEmployee.toObject?.() || updatedEmployee),
      emailChanged,
      inviteResent: Boolean(inviteResult),
      emailSent: inviteResult ? inviteResult.emailSent : undefined,
      inviteLink: inviteResult?.link,
    }, profileMessage)
  );
});

/**
 * @desc    Self Service: Get Logged-in User + Employee Profile
 * @route   GET /api/v1/employees/me
 * @route   GET /api/v1/employees/me/profile
 */
export const getMyProfile = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const userId = req.user?._id;

  const [user, employee] = await Promise.all([
    User.findById(userId).select('firstName lastName email role status').lean(),
    Employee.findOne({
      companyId,
      $or: [{ userId }, { email: req.user?.email }],
    })
      .populate('departmentId', 'name')
      .populate('managerId', 'firstName lastName email designation')
      .populate('reportingManagerId', 'firstName lastName email designation')
      .lean(),
  ]);

  if (!employee) {
    throw new ApiError(404, 'Your employee record was not found.');
  }

  const manager = employee.reportingManagerId || employee.managerId || null;
  const payload = {
    _id: employee._id,
    user: user
      ? {
          _id: user._id,
          name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          role: user.role,
          status: user.status,
          isActive: user.status === 'active',
        }
      : null,
    employee: {
      ...employee,
      employeeCode: employee.employeeId,
      allowRemoteAttendance: Boolean(employee.allowRemoteAttendance),
      remoteAccessUntil: employee.remoteAccessUntil || null,
      workMode: employee.workMode || 'ON_SITE',
      remoteAttendanceActive: isRemoteAttendanceCurrentlyAllowed(employee),
      reportingManagerId: manager
        ? {
            _id: manager._id,
            firstName: manager.firstName,
            lastName: manager.lastName,
            email: manager.email,
            designation: manager.designation || '',
          }
        : null,
    },
  };

  return res.status(200).json(
    new ApiResponse(200, payload, 'My profile retrieved successfully.')
  );
});

/**
 * @desc    Self Service: Update Non-Sensitive Info (Phone, Address, Emergency Contact)
 * @route   PATCH /api/v1/employees/me/profile
 */
export const updateMyProfile = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const userId = req.user?._id;

  const { phone, address, emergencyContact } = req.body;

  const allowedUpdates = {};
  if (phone !== undefined) allowedUpdates.phone = phone;
  if (address !== undefined) allowedUpdates.address = address;
  if (emergencyContact !== undefined) allowedUpdates.emergencyContact = emergencyContact;

  const employee = await Employee.findOneAndUpdate(
    { companyId, $or: [{ userId }, { email: req.user?.email }] },
    { $set: allowedUpdates },
    { new: true, runValidators: true }
  );

  if (!employee) {
    throw new ApiError(404, 'Employee record not found.');
  }

  return res.status(200).json(
    new ApiResponse(200, employee, 'Contact details updated successfully.')
  );
});

/**
 * @desc    Self Service: Prefill values for the mandatory profile form
 * @route   GET /api/v1/employees/me/complete-profile
 */
export const getMyProfileForm = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const [employee, company] = await Promise.all([
    Employee.findOne({ companyId, $or: [{ userId: req.user._id }, { email: req.user?.email }] })
      .populate('departmentId', 'name')
      .lean(),
    Company.findById(companyId).select('name country').lean(),
  ]);
  if (!employee) throw new ApiError(404, 'Your employee record was not found.');
  return res.status(200).json(new ApiResponse(200, {
    company: { name: company?.name || '', country: company?.country || 'PK' },
    job: {
      designation: employee.designation,
      department: employee.departmentId?.name || '',
      employeeCode: employee.employeeId,
    },
    profileComplete: employee.isProfileComplete !== false,
    profile: profileFormValues(employee, req.user),
  }, 'Profile form loaded.'));
});

/**
 * @desc    Self Service: Complete the mandatory employee profile
 * @route   PUT /api/v1/employees/me/complete-profile
 */
export const completeMyProfile = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const [employee, company] = await Promise.all([
    Employee.findOne({ companyId, $or: [{ userId: req.user._id }, { email: req.user?.email }] }),
    Company.findById(companyId).select('country').lean(),
  ]);
  if (!employee) throw new ApiError(404, 'Your employee record was not found.');

  const profile = validateEmployeeProfile(req.body?.profile || req.body, { country: company?.country || 'PK' });
  applyProfileToEmployee(employee, profile);
  if (!employee.userId) employee.userId = req.user._id;
  try {
    await employee.save();
  } catch (error) {
    if (error?.code === 11000 && error?.keyPattern?.cnic) {
      throw new ApiError(409, 'This CNIC is already registered to another employee in your company.', [
        { field: 'cnic', message: 'This CNIC is already registered in your company.' },
      ]);
    }
    throw error;
  }
  await User.updateOne(
    { _id: req.user._id, companyId },
    { $set: { firstName: profile.firstName, lastName: profile.lastName, employeeId: employee._id } }
  );

  return res.status(200).json(new ApiResponse(200, employee, 'Profile completed. Welcome aboard!'));
});

/**
 * @desc    Transactional Edit person (role / work pattern / optional pay revision)
 * @route   PATCH /api/v1/employees/:id/employment
 */
export const patchEmployment = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const result = await patchEmployeeEmployment({
    companyId,
    employeeId: req.params.id,
    actor: req.user,
    body: req.body || {},
    ipAddress: req.ip,
    userAgent: req.get?.('user-agent'),
  });

  const populated = await Employee.findOne({ _id: result.employee._id, companyId })
    .populate('managerId', 'firstName lastName email designation')
    .populate('departmentId', 'name')
    .populate('shiftId', 'name startTime endTime');

  return res.status(200).json(
    new ApiResponse(200, {
      employee: populated || result.employee,
      salaryStructure: result.salaryStructure,
      shiftAssignment: result.shiftAssignment,
      pendingLeavesTransferred: result.pendingLeavesTransferred,
      roleChanged: result.roleChanged,
      currentRole: result.currentRole,
      audits: result.audits,
      canEditPay: canEditEmployeePay(req.user?.role),
      emailChanged: result.emailChanged,
      inviteResent: result.inviteResent,
      emailSent: result.emailSent,
      inviteLink: result.inviteLink,
      notes: {
        salaryProration:
          'Mid-month salary changes are paid day-by-day: days before effectiveFrom use the previous structure; days on/after use the new one. Locked payslips are never rewritten.',
        shiftHistory:
          'Shift changes create a dated assignment. Past attendance stays on the previous shift.',
      },
    }, result.emailChanged && result.inviteResent
      ? (result.emailSent
        ? 'Email updated and a new invite was sent to the corrected address.'
        : 'Email updated, but the new invite could not be sent. Use Resend invite or copy the invite link.')
      : result.emailChanged
        ? 'Email updated. The employee signs in with the corrected address.'
        : 'Employee employment details updated.')
  );
});

/**
 * @desc    Meta for Edit person Pay step (min effectiveFrom, active salary, history)
 * @route   GET /api/v1/employees/:id/employment-meta
 */
export const reviewEmployeeBankChange = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const role = String(req.user?.role || '').toUpperCase();
  if (!['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN', 'ADMIN'].includes(role)) {
    throw new ApiError(403, 'Only Company Admin or HR can review bank changes.');
  }
  const approve = req.body.approve !== false && req.body.approve !== 'false';
  const employee = await reviewBankChangeRequest({
    companyId,
    employeeId: req.params.id,
    actor: req.user,
    approve,
    reviewNote: req.body.reviewNote,
  });
  return res.status(200).json(
    new ApiResponse(
      200,
      employee,
      approve ? 'Bank change approved and applied.' : 'Bank change request rejected.'
    )
  );
});

export const getEmploymentMeta = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const employee = await Employee.findOne({ _id: req.params.id, companyId }).select('_id');
  if (!employee) throw new ApiError(404, 'Employee not found.');

  const meta = await getEmploymentEditMeta(companyId, employee._id);
  return res.status(200).json(
    new ApiResponse(200, {
      ...meta,
      canEditPay: canEditEmployeePay(req.user?.role),
    }, 'Employment edit meta loaded.')
  );
});
