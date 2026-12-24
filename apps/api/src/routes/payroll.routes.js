import { Router } from 'express';
import {
  createPayrollRun,
  calculatePayrollRun,
  approvePayrollRun,
  getPayrollRuns,
  getPayrollRunPayslips,
  getFinalSettlementPayslips,
  getMyPayslips,
  getPayrollDisbursement,
  exportPayrollDisbursement,
  markPayrollPaid,
  returnPayrollPayslip,
  updatePayrollPayoutSnapshot,
  reversePayrollRunHandler,
  setPayrollArrears,
} from '../controllers/payroll.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requireAnyPermission, requirePermission } from '../middlewares/rbac.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';

const router = Router();

router.use(verifyJWT);
router.use(tenantMiddleware);
router.use(requireModule('PAYROLL'));

// ESS View
router.get(
  '/my-payslips',
  requireAnyPermission([PERMISSIONS.PAYROLL.VIEW_OWN_PAYSLIP, PERMISSIONS.PAYROLL.VIEW_PAYSLIPS]),
  getMyPayslips
);

// Payroll Run Orchestration (HR / Admin)
router.get('/runs', requirePermission(PERMISSIONS.PAYROLL.READ), getPayrollRuns);
router.post('/runs', requirePermission(PERMISSIONS.PAYROLL.CREATE), createPayrollRun);
router.post('/runs/:id/calculate', requirePermission(PERMISSIONS.PAYROLL.RUN), calculatePayrollRun);
router.post('/runs/:id/approve', requirePermission(PERMISSIONS.PAYROLL.APPROVE), approvePayrollRun);
router.post('/runs/:id/reverse', requirePermission(PERMISSIONS.PAYROLL.APPROVE), reversePayrollRunHandler);
router.get('/runs/:id/payslips', requirePermission(PERMISSIONS.PAYROLL.VIEW_PAYSLIPS), getPayrollRunPayslips);
router.get('/final-settlements', requirePermission(PERMISSIONS.PAYROLL.VIEW_PAYSLIPS), getFinalSettlementPayslips);
router.post('/runs/:id/arrears', requirePermission(PERMISSIONS.PAYROLL.UPDATE), setPayrollArrears);

// Disbursement (locked runs)
router.get('/runs/:id/disbursement', requirePermission(PERMISSIONS.PAYROLL.VIEW_PAYSLIPS), getPayrollDisbursement);
router.get('/runs/:id/disbursement/export', requirePermission(PERMISSIONS.PAYROLL.EXPORT), exportPayrollDisbursement);
router.post('/runs/:id/mark-paid', requirePermission(PERMISSIONS.PAYROLL.APPROVE), markPayrollPaid);
router.post('/runs/:id/return-payslip', requirePermission(PERMISSIONS.PAYROLL.APPROVE), returnPayrollPayslip);
router.patch('/runs/:id/payout-snapshot', requirePermission(PERMISSIONS.PAYROLL.UPDATE), updatePayrollPayoutSnapshot);

export default router;
