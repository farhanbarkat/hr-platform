import { Router } from 'express';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requireAnyPermission, requirePermission } from '../middlewares/rbac.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';
import {
  initiateOffboarding,
  acknowledgeResignation,
  updateChecklistItem,
  processFinalSettlement,
  completeExit,
  getExitedEmployeeLetters,
  getCompanyOffboardings,
  getOffboardingChecklist,
  getMyOffboarding,
  withdrawMyResignation,
} from '../controllers/offboarding.controller.js';

const router = Router();

// Public / Tokenized Secure Access Route (For Exited Employees to download letters)
router.get('/secure-access/:token', getExitedEmployeeLetters);

// Protected routes with Tenant isolation & JWT verification
router.use(verifyJWT, tenantMiddleware);
router.use(requireModule('CORE_HR'));

// Start an exit: self-service resignation for any staff member, or (checked in
// the controller) HR / Company Admin starting resignation/termination for others.
router.post('/initiate', requirePermission(PERMISSIONS.LEAVE.CREATE), initiateOffboarding);
router.get('/me', requireAnyPermission([PERMISSIONS.LEAVE.VIEW_OWN, PERMISSIONS.LEAVE.CREATE]), getMyOffboarding);
router.patch('/me/:id/withdraw', requireAnyPermission([PERMISSIONS.LEAVE.VIEW_OWN, PERMISSIONS.LEAVE.CREATE]), withdrawMyResignation);

// HR / Management Endpoints (Using Granular RBAC Permissions)
router.get('/', requirePermission(PERMISSIONS.EMPLOYEE.READ), getCompanyOffboardings);
router.get('/:id/checklist', requirePermission(PERMISSIONS.EMPLOYEE.READ), getOffboardingChecklist);
router.patch('/checklist/:id', requirePermission(PERMISSIONS.EMPLOYEE.UPDATE), updateChecklistItem);
router.patch('/:id/acknowledge', requirePermission(PERMISSIONS.EMPLOYEE.UPDATE), acknowledgeResignation);
// Full & Final payslip = a one-employee payroll run.
router.post('/:id/settle', requirePermission(PERMISSIONS.PAYROLL.RUN), processFinalSettlement);
router.post('/:id/complete-exit', requireAnyPermission([PERMISSIONS.EMPLOYEE.UPDATE, PERMISSIONS.EMPLOYEE.DELETE]), completeExit);

export default router;