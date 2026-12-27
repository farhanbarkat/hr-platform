import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { TOKEN_TYPES, verifyToken } from '../utils/token.util.js';
import { rbacService } from '../services/rbac.service.js';
import { User } from '../models/user.model.js';
import { Employee } from '../models/employee.model.js';

const getBearerToken = (req) => {
  const authorizationHeader = req.header('Authorization');

  if (!authorizationHeader?.startsWith('Bearer ')) {
    return undefined;
  }

  return authorizationHeader.slice(7).trim();
};

const getChallengeTokenFromRequest = (req) => {
  return (
    req.body?.challengeToken ||
    req.query?.challengeToken ||
    getBearerToken(req)
  );
};

// Short TTL cache for live role/status lookups. Edit-person role changes still
// apply within ~60s without a DB round-trip on every authenticated request.
const ROLE_CACHE_TTL_MS = 60_000;
const liveUserCache = new Map();

const getCachedLiveUser = async (userId) => {
  const key = String(userId);
  const hit = liveUserCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  const live = await User.findById(userId).select('role status employeeId').lean();
  let employeeId = live?.employeeId || null;
  let departmentId = null;
  const employee = employeeId
    ? await Employee.findById(employeeId).select('_id departmentId').lean()
    : await Employee.findOne({ userId }).select('_id departmentId').lean();
  if (employee) {
    employeeId = employee._id;
    departmentId = employee.departmentId || null;
  }
  const value = live ? { ...live, employeeId, departmentId } : live;
  liveUserCache.set(key, { value, expiresAt: Date.now() + ROLE_CACHE_TTL_MS });
  return value;
};

/** Drop cached role after Edit-person / admin role changes (best-effort). */
export const invalidateLiveUserCache = (userId) => {
  if (userId) liveUserCache.delete(String(userId));
};

export const verifyJWT = asyncHandler(async (req, res, next) => {
  const token = req.cookies?.accessToken || getBearerToken(req);

  if (!token) {
    throw new ApiError(401, 'Sign in to continue. Your session is missing.');
  }

  try {
    const decoded = verifyToken(
      token,
      process.env.JWT_ACCESS_SECRET,
      TOKEN_TYPES.ACCESS
    );

    // Prefer live DB role so Edit-person role changes apply quickly
    // without waiting for the access token to expire / re-login.
    const userId = decoded._id || decoded.id;
    let liveRole = decoded.role;
    if (userId) {
      const live = await getCachedLiveUser(userId);
      if (live?.role) liveRole = live.role;
      if (live?.status && live.status !== 'active' && live.status !== 'invited') {
        throw new ApiError(401, 'This account is not active. Ask HR to restore access, then sign in again.');
      }
      decoded.employeeId = live?.employeeId || decoded.employeeId || null;
      decoded.departmentId = live?.departmentId || decoded.departmentId || null;
    }

    // Set companyId context (if impersonating, use target company ID)
    req.companyId = decoded.impersonatedCompanyId || decoded.companyId;
    const sessionUser = {
      ...decoded,
      role: liveRole,
      companyId: req.companyId,
    };
    req.user = {
      ...sessionUser,
      permissions: await rbacService.getEffectivePermissions(sessionUser, req.companyId),
    };

    if (
      (req.user.isImpersonating || req.user.isReadOnly)
      && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(req.method || '').toUpperCase())
    ) {
      throw new ApiError(403, 'Read-Only Mode Active: You cannot modify data while impersonating a company.');
    }

    next();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(401, 'Your session expired. Sign in again to continue.');
  }
});

export const verify2FAChallenge = asyncHandler(async (req, res, next) => {
  const challengeToken = getChallengeTokenFromRequest(req);

  if (!challengeToken) {
    throw new ApiError(400, 'Challenge token is required.');
  }

  try {
    const decoded = verifyToken(
      challengeToken,
      process.env.JWT_ACCESS_SECRET,
      TOKEN_TYPES.CHALLENGE_2FA
    );

    req.challengeUser = decoded;
    next();
  } catch (error) {
    throw new ApiError(401, '2FA challenge session expired. Please log in again.');
  }
});

/**
 * Resolves user's effective permissions:
 * 1. Company role override, otherwise the system role defaults
 * 2. Custom role permissions are added on top of that base role
 * 3. Employee capability grants are added and removals are subtracted
 */
export const getUserEffectivePermissions = async (companyId, userId, userEmail, userRole) => {
  return rbacService.getEffectivePermissions({
    _id: userId,
    email: userEmail,
    role: userRole,
    companyId,
  }, companyId);
};
/**
 * Checks if a specific permission has been revoked/subtracted for this employee
 */
/**
 * Dynamic Permission Authorization Guard (Works for Base Roles AND Custom Roles)
 * Usage: router.get('/path', authorizePermission('attendance.view_team'), handler)
 */
export const authorizePermission = (requiredPermission) => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        throw new ApiError(401, 'Unauthorized request.');
      }

      const userPermissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];
      const isHelpdesk = String(req.user.role || '').toUpperCase() === 'HELPDESK';
      const blockedForHelpdesk = /^(payroll|finance|loan|salary|expense|compensation)\./i.test(requiredPermission)
        && requiredPermission !== 'payroll.view_own_payslip';
      if (isHelpdesk && blockedForHelpdesk) {
        throw new ApiError(403, 'Help Desk users are not permitted to access sensitive financial or compensation data.');
      }
      if (!userPermissions.includes('*') && !userPermissions.includes(requiredPermission)) {
        throw new ApiError(
          403,
          `Access denied: Missing required permission '${requiredPermission}'.`
        );
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

/**
 * Role & Capability Authorization Middleware
 * Supports:
 *   - authorizeRoles('HR', 'ADMIN', 'MANAGER')
 *   - authorizeRoles(['HR', 'MANAGER'], 'payroll.approve')
 */
/**
 * Fully Flexible Role & Capability Authorization Middleware
 * Yeh static roles ke sath-sath user ki dynamic effective permissions ko bhi check karta hai.
 */
export const authorizeRoles = (...args) => {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        throw new ApiError(401, 'Unauthorized request.');
      }

      let allowedRoles = [];
      let requiredPermission = null;
      const requestPath = `${req.baseUrl || ''}${req.path || ''}`.toLowerCase();
      const isHelpdesk = String(req.user.role || '').toUpperCase() === 'HELPDESK';
      if (
        isHelpdesk &&
        /(payroll|finance|loan|salary|expense|compensation|advance)/i.test(requestPath)
      ) {
        throw new ApiError(403, 'Help Desk users are not permitted to access sensitive financial or compensation data.');
      }

      if (args.length === 2 && Array.isArray(args[0]) && typeof args[1] === 'string') {
        allowedRoles = args[0];
        requiredPermission = args[1];
      } else {
        allowedRoles = args.flat();
      }

      const userPermissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];

      // 2. Super Admin or Wildcard permission bypass
      if (req.user.role === 'SUPER_ADMIN' || userPermissions.includes('*')) {
        return next();
      }

      // 3. Check if user's base role is in allowed roles list
      const hasAllowedRole = allowedRoles.length === 0 || allowedRoles.includes(req.user.role);

      // 4. Flexible Check: Agar user ka role allowed hai OR uske paas required permission hai OR koi bhi management capability active hai
      if (hasAllowedRole) {
        return next();
      }

      if (requiredPermission && userPermissions.includes(requiredPermission)) {
        return next();
      }

      // 5. Automatic Route-Based Fallback Permission Check (Agar route path se match karni ho)
      const path = req.baseUrl || req.path || '';
      let inferredPermission = null;
      if (path.includes('employee')) inferredPermission = 'employee.read';
      else if (path.includes('attendance')) inferredPermission = 'attendance.read';
      else if (path.includes('leave')) inferredPermission = 'leave.read';
      else if (path.includes('task')) inferredPermission = 'tasks.read';

      if (inferredPermission && userPermissions.includes(inferredPermission)) {
        return next();
      }

      throw new ApiError(
        403,
        `Access denied: Insufficient permissions or role (${req.user?.role}) for this operation.`
      );
    } catch (error) {
      next(error);
    }
  };
};