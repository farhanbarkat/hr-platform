import { Router } from 'express';
import {
  createCompany,
  getCurrentCompany,
  updateCompanySettings,
  getCompanyReadinessStatus,
  getCompanySubscription,
  requestSubscriptionUpgrade,
  saveOnboardingStep,
  createPlatformSupportTicket,
} from '../controllers/company.controller.js';
import {
  getSetupState,
  uploadSetupLogo,
  saveIdentityStep,
  saveStructureStep,
  savePayrollStep,
  saveTeamStep,
  completeSetup,
} from '../controllers/companySetup.controller.js';
import { uploadCompanyLogo } from '../middlewares/upload.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { requirePermission } from '../middlewares/rbac.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { requireRole } from '../middlewares/rbac.middleware.js';
import {
  applyCompanyPolicyPreset,
  getCompanyPolicy,
  updateCompanyPolicy,
} from '../controllers/companyPolicy.controller.js';

const router = Router();

// Route to onboard new tenant (Super Admin only or initial setup)
router.route('/').post(verifyJWT, requireRole(['SUPER_ADMIN']), createCompany);

// FIX 1: verifyJWT must run BEFORE tenantMiddleware so req.user is hydrated
router.route('/me').get(verifyJWT, tenantMiddleware, requirePermission(PERMISSIONS.COMPANY.READ), getCurrentCompany);
router
  .route('/readiness')
  .get(verifyJWT, tenantMiddleware, requirePermission(PERMISSIONS.COMPANY.READ), getCompanyReadinessStatus);

router.get('/subscription', verifyJWT, tenantMiddleware, getCompanySubscription);
router.post(
  '/subscription/request-upgrade',
  verifyJWT,
  tenantMiddleware,
  requireRole(['COMPANY_ADMIN', 'ADMIN']),
  requestSubscriptionUpgrade
);
router.post(
  '/support-tickets',
  verifyJWT,
  tenantMiddleware,
  requireRole(['COMPANY_ADMIN', 'ADMIN']),
  createPlatformSupportTicket
);
router.patch(
  '/onboarding/step',
  verifyJWT,
  tenantMiddleware,
  requireRole(['COMPANY_ADMIN', 'ADMIN']),
  saveOnboardingStep
);
// Legacy endpoint now enforces the same required steps as the wizard.
router.patch(
  '/onboarding/complete',
  verifyJWT,
  tenantMiddleware,
  requireRole(['COMPANY_ADMIN', 'ADMIN']),
  completeSetup
);

// Company first-time setup wizard (each step persists immediately and the
// wizard resumes from `setupStep`).
const setupGuard = [verifyJWT, tenantMiddleware, requireRole(['COMPANY_ADMIN', 'ADMIN'])];
router.get('/setup', ...setupGuard, getSetupState);
router.post('/setup/logo', ...setupGuard, uploadCompanyLogo.single('logo'), uploadSetupLogo);
router.put('/setup/identity', ...setupGuard, saveIdentityStep);
router.put('/setup/structure', ...setupGuard, saveStructureStep);
router.put('/setup/payroll', ...setupGuard, savePayrollStep);
router.post('/setup/team', ...setupGuard, saveTeamStep);
router.post('/setup/complete', ...setupGuard, completeSetup);

router.get('/policy', verifyJWT, tenantMiddleware, requirePermission(PERMISSIONS.COMPANY.READ), getCompanyPolicy);
router.put('/policy', verifyJWT, tenantMiddleware, requireRole(['COMPANY_ADMIN', 'ADMIN']), updateCompanyPolicy);
router.patch('/policy', verifyJWT, tenantMiddleware, requireRole(['COMPANY_ADMIN', 'ADMIN']), updateCompanyPolicy);
router.post('/policy/preset', verifyJWT, tenantMiddleware, requireRole(['COMPANY_ADMIN', 'ADMIN']), applyCompanyPolicyPreset);

// Admin-only configurable settings
router
  .route('/settings')
  .put(verifyJWT, tenantMiddleware, requirePermission(PERMISSIONS.COMPANY.UPDATE), updateCompanySettings)
  .patch(verifyJWT, tenantMiddleware, requirePermission(PERMISSIONS.COMPANY.UPDATE), updateCompanySettings);

export default router;