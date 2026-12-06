import { Router } from 'express';
import { getMonthlyTelemetry } from '../controllers/monthlyTelemetry.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requireAnyPermission } from '../middlewares/rbac.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';

const router = Router();
router.use(verifyJWT, tenantMiddleware);
router.use(requireModule('REPORTS'));
router.get(
  '/',
  requireAnyPermission([
    PERMISSIONS.ATTENDANCE.READ,
    PERMISSIONS.ATTENDANCE.VIEW_TEAM,
    PERMISSIONS.ATTENDANCE.VIEW_OWN,
  ]),
  getMonthlyTelemetry
);

export default router;
