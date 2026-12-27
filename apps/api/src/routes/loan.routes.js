import { Router } from 'express';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';
import { requireAnyPermission, requirePermission } from '../middlewares/rbac.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { ApiError } from '../utils/ApiError.js';
import {
  applyLoan,
  getMyLoans,
  checkLoanPreApproval,
  processLoanApproval,
  getAllCompanyLoans,
  getLoanRepaymentHistory,
} from '../controllers/loan.controller.js';

const router = Router();

// 1. Authentication & Tenant Identification Pipeline
router.use(verifyJWT);
router.use(tenantMiddleware);
router.use(requireModule('LOANS_ADVANCES'));

// ==========================================
// Employee Self-Service (TICKET-029)
// ==========================================
router.post('/apply', requirePermission(PERMISSIONS.FINANCE.CREATE_LOAN), applyLoan);
router.get('/my-loans', requirePermission(PERMISSIONS.FINANCE.VIEW_OWN), getMyLoans);

// ==========================================
// Batch Payroll Run with Atomic EMI Deduction (TICKET-030)
// ==========================================
router.post(
  '/run-payroll',
  requirePermission('payroll.run'),
  (_req, _res, next) => next(new ApiError(410, 'This payroll path is closed. Run payroll from Payroll & Compensation.'))
);

// ==========================================
// Independent Repayment History Audit Query (TICKET-030)
// ==========================================
router.get(
  '/:loanId/repayments',
  requirePermission('finance.read_expense'),
  getLoanRepaymentHistory
);

// ==========================================
// Pre-approval Flag Check & Approvals (Admin/HR Only) (TICKET-029)
// ==========================================
router.get(
  '/pre-approval-check/:loanId',
  requireAnyPermission(['finance.approve_expense', 'finance.approve_loan', 'payroll.run', 'finance.read_expense']),
  checkLoanPreApproval
);

router.patch(
  '/:loanId/approval',
  requireAnyPermission(['finance.approve_expense', 'finance.approve_loan', 'payroll.run']),
  processLoanApproval
);

// ==========================================
// Admin Listing
// ==========================================
router.get(
  '/',
  requireAnyPermission(['finance.read_expense', 'finance.approve_loan', 'payroll.read', 'payroll.run']),
  getAllCompanyLoans
);

export default router;