import { CustomRole } from '../models/customRole.model.js';
import { User } from '../models/user.model.js';
import { Employee } from '../models/employee.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  ALL_PERMISSIONS,
  isValidPermission,
} from '../config/permissions.js';
import { rbacService } from '../services/rbac.service.js';

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const STARTER_TEMPLATES = [
  {
    id: 'starter-hr-operations',
    name: 'Starter Template: HR Operations',
    description: 'Manage employee directory, attendance, shifts, and leave approvals (no payroll disbursement).',
    basedOnSystemRole: 'HR',
    permissions: [
      'employee.read', 'employee.create', 'employee.update',
      'attendance.read', 'attendance.update', 'attendance.view_team',
      'leave.read', 'leave.approve_hr', 'leave.manage_balances', 'leave.manage_holidays', 'leave.view_team',
      'company.read', 'company.configure',
    ],
  },
  {
    id: 'starter-payroll-finance',
    name: 'Starter Template: Payroll & Finance Officer',
    description: 'Execute monthly payroll, manage salary holds, loans, advances, and expense settlements.',
    basedOnSystemRole: 'EMPLOYEE',
    permissions: [
      ...Object.values(PERMISSIONS.PAYROLL),
      ...Object.values(PERMISSIONS.FINANCE),
      'finance.approve_loan',
      'finance.approve_advance',
    ].filter((permission) => isValidPermission(permission)),
  },
  {
    id: 'starter-team-lead',
    name: 'Starter Template: Department Team Lead',
    description: "Approve direct reports' leaves, assign rosters, and manage team tasks.",
    basedOnSystemRole: 'MANAGER',
    permissions: [
      'leave.view_team', 'leave.approve_manager',
      'attendance.view_team',
      'employee.read',
      'department.read',
      'task.read', 'task.create', 'task.update', 'task.assign',
    ].filter((permission) => isValidPermission(permission)),
  },
  {
    id: 'starter-helpdesk',
    name: 'Starter Template: Help Desk Support',
    description: 'Triage, assign, and resolve employee support tickets only.',
    basedOnSystemRole: 'EMPLOYEE',
    permissions: [...Object.values(PERMISSIONS.HELPDESK)],
  },
];

/**
 * 1. UI Matrix & Defaults Data
 * GET /api/v1/custom-roles/permissions-catalog
 */
export const getPermissionsCatalog = asyncHandler(async (req, res) => {
  return res.status(200).json(
    new ApiResponse(
      200,
      {
        modules: PERMISSIONS,
        allPermissions: ALL_PERMISSIONS,
        defaultTemplates: DEFAULT_ROLE_PERMISSIONS,
      },
      'Permissions catalog and templates retrieved successfully.'
    )
  );
});

/**
 * 2. Create Custom Role (e.g. HOD)
 * POST /api/v1/custom-roles
 */
export const createCustomRole = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const { name, description, basedOnSystemRole = 'EMPLOYEE', permissions } = req.body;

  if (!name || !name.trim()) {
    throw new ApiError(400, 'Custom role name is required.');
  }

  if (!Array.isArray(permissions) || permissions.length === 0) {
    throw new ApiError(400, 'At least one valid permission must be selected.');
  }

  // Validate har permission string master list me exist karti ho
  const invalidPerms = permissions.filter((p) => !isValidPermission(p));
  if (invalidPerms.length > 0) {
    throw new ApiError(400, `Invalid permissions provided: ${invalidPerms.join(', ')}`);
  }

  const existingRole = await CustomRole.findOne({
    companyId,
    isSystemTemplate: false,
    name: { $regex: new RegExp(`^${escapeRegex(name.trim())}$`, 'i') },
  });

  if (existingRole) {
    throw new ApiError(409, `A custom role with name '${name.trim()}' already exists in your company.`);
  }

  const role = await CustomRole.create({
    companyId,
    name: name.trim(),
    description: description?.trim() || '',
    basedOnSystemRole,
    permissions: [...new Set(permissions.map((p) => p.trim()))],
    createdBy: req.user._id,
    isSystemTemplate: false,
  });

  return res.status(201).json(
    new ApiResponse(201, role, `Custom role '${role.name}' created successfully.`)
  );
});

/**
 * 3. List All Custom Roles of this Company
 * GET /api/v1/custom-roles
 */
export const getCompanyCustomRoles = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const scope = String(req.query.scope || 'custom').toLowerCase();

  if (scope === 'templates') {
    const templates = STARTER_TEMPLATES.map((template) => ({
      _id: template.id,
      ...template,
      companyId,
      isSystemTemplate: true,
      isActive: true,
    }));
    return res.status(200).json(
      new ApiResponse(200, templates, 'System starter templates retrieved successfully.')
    );
  }

  const roles = await CustomRole.find({ companyId, isSystemTemplate: false })
    .populate('createdBy', 'name email')
    .sort({ createdAt: -1 })
    .lean();

  const roleIds = roles.map((role) => role._id);
  const assignedCounts = await Employee.aggregate([
    { $match: { companyId, customRoleId: { $in: roleIds } } },
    { $group: { _id: '$customRoleId', count: { $sum: 1 } } },
  ]);
  const countsByRole = Object.fromEntries(
    assignedCounts.map((entry) => [String(entry._id), entry.count])
  );
  const rolesWithCounts = roles.map((role) => ({
    ...role,
    assignedUserCount: countsByRole[String(role._id)] || 0,
  }));

  return res.status(200).json(
    new ApiResponse(200, rolesWithCounts, 'Custom roles retrieved successfully.')
  );
});

/**
 * 4. Update Custom Role
 * PUT /api/v1/custom-roles/:id
 */
export const updateCustomRole = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const { id } = req.params;
  const { name, description, permissions, isActive } = req.body;

  const role = await CustomRole.findOne({ _id: id, companyId });
  if (!role) {
    throw new ApiError(404, 'Custom role not found.');
  }
  if (role.isSystemTemplate) {
    throw new ApiError(403, 'System starter templates cannot be edited.');
  }

  if (name && name.trim()) {
    const duplicate = await CustomRole.findOne({
      companyId,
      _id: { $ne: id },
      isSystemTemplate: false,
      name: { $regex: new RegExp(`^${escapeRegex(name.trim())}$`, 'i') },
    });
    if (duplicate) {
      throw new ApiError(409, `Another custom role with name '${name.trim()}' already exists.`);
    }
    role.name = name.trim();
  }

  if (description !== undefined) role.description = description.trim();
  if (isActive !== undefined) role.isActive = Boolean(isActive);

  if (Array.isArray(permissions)) {
    const invalidPerms = permissions.filter((p) => !isValidPermission(p));
    if (invalidPerms.length > 0) {
      throw new ApiError(400, `Invalid permissions: ${invalidPerms.join(', ')}`);
    }
    role.permissions = [...new Set(permissions.map((p) => p.trim()))];
  }

  await role.save();

  // 🔄 Role ke permissions update hone par poori company ki cache refresh
  rbacService.invalidateCompanyCache(companyId);

  return res.status(200).json(
    new ApiResponse(200, role, 'Custom role updated successfully.')
  );
});

/**
 * 5. Delete a Custom Role
 * DELETE /api/v1/custom-roles/:id
 */
export const deleteCustomRole = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const role = await CustomRole.findOne({
    _id: req.params.id,
    companyId,
    isSystemTemplate: false,
  });
  if (!role) {
    throw new ApiError(404, 'Custom role not found.');
  }

  const assignedCount = await Employee.countDocuments({
    companyId,
    customRoleId: role._id,
  });
  if (assignedCount > 0) {
    throw new ApiError(
      409,
      `Cannot delete '${role.name}' because it is assigned to ${assignedCount} employee(s).`
    );
  }

  await role.deleteOne();
  rbacService.invalidateCompanyCache(companyId);

  return res.status(200).json(
    new ApiResponse(200, null, `Custom role '${role.name}' deleted successfully.`)
  );
});

/**
 * 5. Assign or Unassign Custom Role to an Employee
 * POST /api/v1/custom-roles/assign
 */
export const assignCustomRole = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const { employeeId, customRoleId } = req.body;

  if (!employeeId) {
    throw new ApiError(400, 'Employee ID is required.');
  }

  const employee = await Employee.findOne({ _id: employeeId, companyId });
  if (!employee) {
    throw new ApiError(404, 'Employee not found in your company.');
  }

  let customRoleName = null;
  if (customRoleId) {
    const customRole = await CustomRole.findOne({ _id: customRoleId, companyId });
    if (!customRole) {
      throw new ApiError(404, 'Custom role not found in your company.');
    }
    if (!customRole.isActive) {
      throw new ApiError(400, 'Inactive custom roles cannot be assigned.');
    }
    customRoleName = customRole.name;
  }

  employee.customRoleId = customRoleId || null;
  await employee.save();

  if (employee.userId) {
    await User.updateOne(
      { _id: employee.userId, companyId },
      { $set: { customRoleId: customRoleId || null } }
    );

    // 🔄 Instant Cache Invalidation: Employee ki permissions cache turant reset karein
    rbacService.invalidateUserCache(companyId, employee.userId);
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      { employeeId: employee._id, customRoleId: employee.customRoleId },
      customRoleId
        ? `Custom role '${customRoleName}' assigned successfully.`
        : 'Custom role removed. Employee restored to standard system role.'
    )
  );
});

/**
 * 6. Audit List: Who has which custom role
 * GET /api/v1/custom-roles/audit-assignments
 */
export const getCustomRoleAssignmentsAudit = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;

  const roleHolders = await Employee.find({
    companyId,
    customRoleId: { $ne: null },
  })
    .populate('customRoleId', 'name permissions basedOnSystemRole')
    .populate('departmentId', 'name')
    .select('firstName lastName email designation jobTitle customRoleId departmentId employeeCode')
    .sort({ firstName: 1 })
    .lean();

  return res.status(200).json(
    new ApiResponse(200, roleHolders, 'Custom role assignments audit retrieved successfully.')
  );
});