import { Router } from 'express';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requireAnyPermission, requirePermission } from '../middlewares/rbac.middleware.js';
import {
  createSalaryStructure,
  getActiveSalary,
  getSalaryHistory,
} from '../controllers/salaryStructure.controller.js';

const router = Router();

router.use(verifyJWT, tenantMiddleware);

router.route('/').post(requirePermission('payroll.update'), createSalaryStructure);
router.route('/employee/:employeeId/active').get(
  requireAnyPermission(['payroll.read', 'payroll.view_own_payslip']),
  getActiveSalary
);
router.route('/employee/:employeeId/history').get(
  requireAnyPermission(['payroll.read', 'payroll.view_own_payslip']),
  getSalaryHistory
);

export default router;