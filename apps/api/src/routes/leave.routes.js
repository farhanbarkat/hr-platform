import { Router } from 'express';

// TICKET-012 Controllers
import {
  getLeaveTypes,
  createLeaveType,
  updateLeaveType,
  initializeYearlyBalances,
  getMyLeaveBalances,
  getEmployeeBalancesByAdmin,
} from '../controllers/leaveRequest.controller.js';

// TICKET-013 Controllers (Leave Workflow & Approvals)
import {
  applyLeave,
  getMyLeaveRequests,
  managerApproveRequest,
  hrApproveRequest,
  rejectRequest,
  getPendingApprovals,
  getMyLeaveHistory,
  getLeaveApprovalTurnaroundAnalytics,
  getLeaveRequestTimeline,
  cancelMyLeaveRequest,
} from '../controllers/leaveRequest.controller.js';

import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requireAnyPermission, requirePermission } from '../middlewares/rbac.middleware.js';
import { hasActiveDelegationAsDelegate } from '../services/approvalDelegation.service.js';
import { Employee } from '../models/employee.model.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireEntitlement } from '../middlewares/entitlement.middleware.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';

const router = Router();

// Global auth & tenant context pipeline
router.use(verifyJWT);
router.use(tenantMiddleware);
router.use(requireModule('LEAVES'));

// Leave access is capability-driven; admin bypasses are handled by the RBAC service.
const allowAdminOrPermission = (permissionKey) => requirePermission(permissionKey);

const requireManagerOrDelegate = asyncHandler(async (req, res, next) => {
  const permissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  if (permissions.includes('*') || permissions.includes(PERMISSIONS.LEAVE.APPROVE_MANAGER) || permissions.includes(PERMISSIONS.LEAVE.APPROVE_HR)) {
    return next();
  }
  const companyId = req.companyId || req.user?.companyId;
  const employee = req.user?.employeeId
    ? await Employee.findOne({ _id: req.user.employeeId, companyId }).select('_id')
    : await Employee.findOne({ userId: req.user._id, companyId }).select('_id');
  if (employee && await hasActiveDelegationAsDelegate(companyId, employee._id)) return next();
  throw new ApiError(403, 'Access denied: manager approval or an active delegation is required.');
});

const requirePendingQueueAccess = asyncHandler(async (req, res, next) => {
  const permissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  if (
    permissions.includes('*')
    || permissions.includes(PERMISSIONS.LEAVE.APPROVE_MANAGER)
    || permissions.includes(PERMISSIONS.LEAVE.APPROVE_HR)
    || permissions.includes(PERMISSIONS.LEAVE.READ)
    || permissions.includes(PERMISSIONS.LEAVE.VIEW_TEAM)
  ) {
    return next();
  }
  return requireManagerOrDelegate(req, res, next);
});

// Helper Guard: Admin bypass for Entitlement lock on administrative views
const allowAdminOrEntitlement = (entitlementKey) => {
  return (req, res, next) => {
    const role = req.user?.role;
    if (['COMPANY_ADMIN', 'SUPER_ADMIN', 'ADMIN'].includes(role)) {
      return next();
    }
    return requireEntitlement(entitlementKey)(req, res, next);
  };
};

// ==========================================
// 1. Employee ESS Endpoints (Baseline Access)
// ==========================================
router.get('/my-balances', allowAdminOrPermission(PERMISSIONS.LEAVE.VIEW_OWN), getMyLeaveBalances);
router.get('/my-requests', allowAdminOrPermission(PERMISSIONS.LEAVE.VIEW_OWN), getMyLeaveRequests);
router.post('/apply', allowAdminOrPermission(PERMISSIONS.LEAVE.CREATE), applyLeave);
router.patch('/requests/:id/cancel', allowAdminOrPermission(PERMISSIONS.LEAVE.CREATE), cancelMyLeaveRequest);

// ==========================================
// 2. Leave Types & Setup (Admin / HR)
// ==========================================
// Employees need the type list to apply, so any leave capability can read it.
router.get(
  '/types',
  requireAnyPermission([PERMISSIONS.LEAVE.READ, PERMISSIONS.LEAVE.CREATE, PERMISSIONS.LEAVE.VIEW_OWN]),
  getLeaveTypes
);
router.post('/types', allowAdminOrPermission(PERMISSIONS.LEAVE.MANAGE_BALANCES), createLeaveType);
router.patch('/types/:id', allowAdminOrPermission(PERMISSIONS.LEAVE.MANAGE_BALANCES), updateLeaveType);
router.post(
  '/initialize-balances',
  allowAdminOrPermission(PERMISSIONS.LEAVE.MANAGE_BALANCES),
  initializeYearlyBalances
);
router.get(
  '/employee/:employeeId/balances',
  allowAdminOrPermission(PERMISSIONS.LEAVE.READ),
  getEmployeeBalancesByAdmin
);

// ==========================================
// 3. Multi-Stage Leave Approvals
// ==========================================
// FIX: Admins can view approval queue even if tenant plan is missing 'mod_leave_complex'
router.get(
  '/pending-approvals',
  requirePendingQueueAccess,
  getPendingApprovals
);

// Stage 1: Manager Approval
router.patch(
  '/requests/:id/manager-approve',
  requireManagerOrDelegate,
  allowAdminOrEntitlement('mod_leave_complex'),
  managerApproveRequest
);

// Stage 2: HR Final Approval (Atomic decrement / Unpaid override)
router.patch(
  '/requests/:id/hr-approve',
  allowAdminOrPermission(PERMISSIONS.LEAVE.APPROVE_HR),
  allowAdminOrEntitlement('mod_leave_complex'),
  hrApproveRequest
);

// Rejection (Manager or HR)
router.patch(
  '/requests/:id/reject',
  requireManagerOrDelegate,
  allowAdminOrEntitlement('mod_leave_complex'),
  rejectRequest
);

// ==========================================
// 4. Leave History & Advanced Workflow Analytics
// ==========================================

// ESS Full Leave History (Self-Service)
router.get(
  '/my-history',
  allowAdminOrPermission(PERMISSIONS.LEAVE.VIEW_OWN),
  getMyLeaveHistory
);

// PRD Turnaround Analytics (Company Admin / HR with Matrix Gate)
router.get(
  '/analytics/turnaround-time',
  requirePermission(PERMISSIONS.LEAVE.READ),
  allowAdminOrEntitlement('mod_leave_complex'),
  getLeaveApprovalTurnaroundAnalytics
);

// Detail View History Timeline
router.get(
  '/requests/:id/timeline',
  requireManagerOrDelegate,
  allowAdminOrEntitlement('mod_leave_complex'),
  getLeaveRequestTimeline
);

export default router;