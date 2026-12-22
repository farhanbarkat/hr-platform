import { Router } from 'express';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requireAnyPermission, requirePermission } from '../middlewares/rbac.middleware.js';
import { enforceReadOnlyImpersonation } from '../middlewares/readOnly.middleware.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import {
  createDevice,
  deleteDevice,
  deleteEnrollment,
  enrollFingerprint,
  listDevices,
  listEnrollments,
  listKioskEmployees,
  punchWithFingerprint,
  updateDevice,
} from '../controllers/biometricAttendance.controller.js';

const router = Router();

router.use(verifyJWT, tenantMiddleware);
router.use(requireModule('ATTENDANCE'));
router.use(enforceReadOnlyImpersonation);

router.get(
  '/employees',
  requireAnyPermission([
    PERMISSIONS.ATTENDANCE.CHECK_IN,
    PERMISSIONS.ATTENDANCE.CHECK_OUT,
    PERMISSIONS.ATTENDANCE.MARK_FOR_OTHERS,
    PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC,
    PERMISSIONS.ATTENDANCE.UPDATE,
  ]),
  listKioskEmployees
);

router.get(
  '/enrollments/:employeeId',
  requireAnyPermission([
    PERMISSIONS.ATTENDANCE.CHECK_IN,
    PERMISSIONS.ATTENDANCE.CHECK_OUT,
    PERMISSIONS.ATTENDANCE.MARK_FOR_OTHERS,
    PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC,
    PERMISSIONS.ATTENDANCE.UPDATE,
  ]),
  listEnrollments
);

router.post(
  '/enroll',
  requirePermission(PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC),
  enrollFingerprint
);

router.delete(
  '/enrollments/:id',
  requirePermission(PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC),
  deleteEnrollment
);

router.post(
  '/punch',
  requireAnyPermission([
    PERMISSIONS.ATTENDANCE.CHECK_IN,
    PERMISSIONS.ATTENDANCE.CHECK_OUT,
    PERMISSIONS.ATTENDANCE.MARK_FOR_OTHERS,
    PERMISSIONS.ATTENDANCE.UPDATE,
  ]),
  punchWithFingerprint
);

router.get(
  '/devices',
  requirePermission(PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC),
  listDevices
);

router.post(
  '/devices',
  requirePermission(PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC),
  createDevice
);

router.patch(
  '/devices/:id',
  requirePermission(PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC),
  updateDevice
);

router.delete(
  '/devices/:id',
  requirePermission(PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC),
  deleteDevice
);

export default router;
