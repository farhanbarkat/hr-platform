import { Router } from 'express';
import {
  requestTaxCertificate,
  getTaxCertificates,
  downloadTaxCertificate,
} from '../controllers/taxCertificate.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requirePermission } from '../middlewares/rbac.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';

const router = Router();

router.use(verifyJWT);
router.use(tenantMiddleware);
router.use(requireModule('PAYROLL'));

router.post('/generate', requirePermission(PERMISSIONS.PAYROLL.VIEW_OWN_PAYSLIP), requestTaxCertificate);
router.get('/', requirePermission(PERMISSIONS.PAYROLL.VIEW_OWN_PAYSLIP), getTaxCertificates);
router.get('/:id/download', requirePermission(PERMISSIONS.PAYROLL.VIEW_OWN_PAYSLIP), downloadTaxCertificate);

export default router;