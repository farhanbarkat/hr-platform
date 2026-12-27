import { Router } from 'express';
import {
  submitExpenseClaim,
  getMyExpenseClaims,
  getExpenseApprovalQueue,
  reviewExpenseClaim,
} from '../controllers/expenseClaim.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requireAnyPermission, requirePermission } from '../middlewares/rbac.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';

const router = Router();

router.use(verifyJWT);
router.use(tenantMiddleware);
router.use(requireModule('EXPENSES'));

// ESS Routes (Accessible by any authenticated employee)
router.post('/', requirePermission(PERMISSIONS.FINANCE.CREATE_EXPENSE), submitExpenseClaim);
router.get('/my-claims', requirePermission(PERMISSIONS.FINANCE.VIEW_OWN), getMyExpenseClaims);

// HR / Manager Approval Queue Routes
router.get('/queue', requireAnyPermission([PERMISSIONS.FINANCE.READ_EXPENSE, PERMISSIONS.FINANCE.APPROVE_EXPENSE]), getExpenseApprovalQueue);

router.patch('/:id/action', requirePermission(PERMISSIONS.FINANCE.APPROVE_EXPENSE), reviewExpenseClaim);

export default router;