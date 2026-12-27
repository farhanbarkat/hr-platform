import { rbacService } from '../services/rbac.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const isHelpdeskBlocked = (user, permission) => {
  if (String(user?.role || '').toUpperCase() !== 'HELPDESK') return false;
  return /^(payroll|finance|loan|salary|expense|compensation)\./i.test(permission)
    && permission !== 'payroll.view_own_payslip';
};

/**
 * Middleware factory: requirePermission(permission, options)
 * 
 * @param {string} permission - Permission string from config/permissions.js
 * @param {Object} options
 *   @param {string} options.resourceType - For logging: 'leave' | 'loan' | 'shift_swap' | 'payroll' | 'expense' | 'advance' | 'other'
 *   @param {Function} options.getTargetEmployeeId - Function(req) => employeeId to check self-approval
 *   @param {boolean} options.skipSelfApprovalCheck - Default false
 * 
 * Usage:
 * router.post('/leave/:id/approve', verifyJWT, requirePermission('leave.approve_manager', {
 *   resourceType: 'leave',
 *   getTargetEmployeeId: (req) => req.params.employeeId || req.body.employeeId
 * }), leaveController.approve);
 */
export const requirePermission = (permission, options = {}) => {
  const {
    resourceType = 'other',
    getTargetEmployeeId = null,
    skipSelfApprovalCheck = false,
  } = options;

  return asyncHandler(async (req, res, next) => {
    const user = req.user;
    // 💡 Fallback check: req.companyId ya user.companyId
    const companyId = req.companyId || user?.companyId;
    const userId = user?._id || user?.id;

    if (!user || !userId) {
      throw new ApiError(401, 'Sign in again. Your session could not be confirmed.');
    }

    if (!companyId && user.role !== 'SUPER_ADMIN') {
      throw new ApiError(401, 'Your account is not linked to a company workspace. Sign in again or ask HR.');
    }

    // Check permission
    const permissions = Array.isArray(user.permissions) ? user.permissions : [];
    const hasPerm = !isHelpdeskBlocked(user, permission)
      && (permissions.includes('*') || permissions.includes(permission));

    // Prepare log data
    const logData = {
      companyId: companyId || null,
      userId,
      permission,
      allowed: hasPerm,
      resourceType,
      // resourceId: req.params.id || req.body?._id || null,
      targetEmployeeId: getTargetEmployeeId ? getTargetEmployeeId(req) : null,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
      metadata: { role: user.role },
    };

    // Log the attempt (fire and forget)
    rbacService.logAccessAttempt(logData);

    if (!hasPerm) {
      throw new ApiError(403, 'You cannot do this with your current access. Ask HR or the Company Admin if you need this duty.');
    }

    // Self-approval check
    if (!skipSelfApprovalCheck && getTargetEmployeeId && user.employeeId) {
      const targetEmployeeId = getTargetEmployeeId(req);
      if (targetEmployeeId) {
        const selfCheck = rbacService.checkSelfApproval(
          user.employeeId,
          targetEmployeeId,
          permission
        );

        if (!selfCheck.allowed) {
          rbacService.logAccessAttempt({
            ...logData,
            allowed: false,
            metadata: { ...logData.metadata, reason: selfCheck.reason },
          });

          throw new ApiError(403, selfCheck.reason);
        }
      }
    }

    next();
  });
};

/**
 * Middleware: requireAnyPermission(permissions, options)
 * Allows if user has ANY of the given permissions
 */
export const requireAnyPermission = (permissions, options = {}) => {
  return asyncHandler(async (req, res, next) => {
    const user = req.user;
    const companyId = req.companyId;

    if (!user || !companyId) {
      throw new ApiError(401, 'Authentication required.');
    }

    const userPermissions = Array.isArray(user.permissions) ? user.permissions : [];
    const hasPerm = permissions.some((permission) => (
      !isHelpdeskBlocked(user, permission)
      && (userPermissions.includes('*') || userPermissions.includes(permission))
    ));

    const logData = {
      companyId,
      userId: user._id,
      permission: permissions.join('|'),
      allowed: hasPerm,
      resourceType: options.resourceType || 'other',
      resourceId: req.params.id || req.body?._id || null,
      targetEmployeeId: options.getTargetEmployeeId ? options.getTargetEmployeeId(req) : null,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
      metadata: { role: user.role, checkedPermissions: permissions },
    };

    rbacService.logAccessAttempt(logData);

    if (!hasPerm) {
      throw new ApiError(403, `Access denied: requires one of [${permissions.join(', ')}]`);
    }

    next();
  });
};

/**
 * Middleware: requireAllPermissions(permissions, options)
 * Allows only if user has ALL of the given permissions
 */
export const requireAllPermissions = (permissions, options = {}) => {
  return asyncHandler(async (req, res, next) => {
    const user = req.user;
    const companyId = req.companyId;

    if (!user || !companyId) {
      throw new ApiError(401, 'Authentication required.');
    }

    const userPermissions = Array.isArray(user.permissions) ? user.permissions : [];
    const hasPerm = permissions.every((permission) => (
      !isHelpdeskBlocked(user, permission)
      && (userPermissions.includes('*') || userPermissions.includes(permission))
    ));

    const logData = {
      companyId,
      userId: user._id,
      permission: permissions.join('&'),
      allowed: hasPerm,
      resourceType: options.resourceType || 'other',
      resourceId: req.params.id || req.body?._id || null,
      targetEmployeeId: options.getTargetEmployeeId ? options.getTargetEmployeeId(req) : null,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
      metadata: { role: user.role, checkedPermissions: permissions },
    };

    rbacService.logAccessAttempt(logData);

    if (!hasPerm) {
      throw new ApiError(403, `Access denied: requires all of [${permissions.join(', ')}]`);
    }

    next();
  });
};

/**
 * Middleware: requireRole(...args)
 * Supports:
 * - requireRole(['ADMIN', 'HR'])
 * - requireRole('ADMIN', 'HR', 'MANAGER')
 * - requireRole(['ADMIN', 'HR'], { resourceType: 'employee' })
 * - requireRole('ADMIN', 'HR', { resourceType: 'employee' })
 */
export const requireRole = (...args) => {
  let options = {};
  let roles = [];

  // Check if the last argument is an options object (not an array, not a string)
  if (
    args.length > 0 &&
    typeof args[args.length - 1] === 'object' &&
    !Array.isArray(args[args.length - 1]) &&
    args[args.length - 1] !== null
  ) {
    options = args.pop();
  }

  // Flatten all remaining role arguments
  roles = args.flat().filter((r) => typeof r === 'string');

  return asyncHandler(async (req, res, next) => {
    const user = req.user;

    if (!user) {
      throw new ApiError(401, 'Authentication required.');
    }

    const impersonatingRead = user.role === 'SUPER_ADMIN'
      && user.isImpersonating
      && ['GET', 'HEAD', 'OPTIONS'].includes(String(req.method || '').toUpperCase());
    const hasRole = roles.includes(user.role) || impersonatingRead;

    if (!hasRole) {
      // Safely log access attempt without throwing if logger fails
      try {
        if (rbacService?.logAccessAttempt) {
          await rbacService.logAccessAttempt({
            companyId: req.companyId || user.companyId,
            userId: user._id,
            permission: `role:${roles.join('|')}`,
            allowed: false,
            resourceType: options.resourceType || 'other',
            ipAddress: req.ip,
            userAgent: req.get('User-Agent'),
            metadata: { role: user.role, requiredRoles: roles },
          });
        }
      } catch (logErr) {
        console.error('Failed to log access attempt:', logErr.message);
      }

      throw new ApiError(
        403,
        `Access denied: requires one of roles [${roles.join(', ')}]`
      );
    }

    next();
  });
};