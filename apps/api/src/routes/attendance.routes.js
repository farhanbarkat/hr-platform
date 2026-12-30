import { Router } from 'express';
import {
  checkIn,
  checkOut,
  getMyAttendance,
  getAttendanceRecords,
  flagMissingCheckouts,
} from '../controllers/attendance.controller.js';
import {
  requestAttendanceCorrection,
  listAttendanceCorrections,
  reviewAttendanceCorrection,
  reviewOvertime,
  listPendingOvertime,
} from '../controllers/attendanceCorrection.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requirePermission, requireAnyPermission } from '../middlewares/rbac.middleware.js';
import { enforceReadOnlyImpersonation } from '../middlewares/readOnly.middleware.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';

const router = Router();

// Global verification pipeline
router.use(verifyJWT, tenantMiddleware);
router.use(requireModule('ATTENDANCE'));
router.use(enforceReadOnlyImpersonation);

// 1. Check-in & Check-out:
// Har authenticated employee/user ke liye open (Basic Self-Service Permission)
// Plus Subscription Matrix check: 'mod_attendance_gps'
router.post(
  '/check-in',
  requirePermission(PERMISSIONS.ATTENDANCE.CHECK_IN),
  checkIn
);

router.post(
  '/check-out',
  requirePermission(PERMISSIONS.ATTENDANCE.CHECK_OUT),
  checkOut
);

// 2. Self-service monthly attendance (previous + current months)
router.get(
  '/my',
  requireAnyPermission([
    PERMISSIONS.ATTENDANCE.VIEW_OWN,
    PERMISSIONS.ATTENDANCE.READ,
    PERMISSIONS.ATTENDANCE.VIEW_TEAM,
    PERMISSIONS.ATTENDANCE.CHECK_IN,
  ]),
  getMyAttendance
);

// 3. Query Attendance Records:
// Kisi ko bhi view attendance ki permission de sakti hai company
router.get(
  '/',
  requireAnyPermission([
    PERMISSIONS.ATTENDANCE.READ,
    PERMISSIONS.ATTENDANCE.VIEW_TEAM,
    PERMISSIONS.ATTENDANCE.VIEW_OWN,
  ]),
  getAttendanceRecords
);

// 3. Administrative / Managerial Action:
// Company chahe toh yeh authority HR ko de, Branch Manager ko de, ya kisi specific Supervisor ko de!
router.post(
  '/flag-missing-checkouts',
  requirePermission(PERMISSIONS.ATTENDANCE.UPDATE),
  flagMissingCheckouts
);

router.post('/corrections', requirePermission(PERMISSIONS.ATTENDANCE.CHECK_IN), requestAttendanceCorrection);
router.get('/corrections', listAttendanceCorrections);
router.patch('/corrections/:id', reviewAttendanceCorrection);
router.get('/overtime/pending', listPendingOvertime);
router.patch('/:id/overtime', reviewOvertime);
router.post(
  '/:id/waive-late',
  requirePermission(PERMISSIONS.ATTENDANCE.UPDATE),
  async (req, res, next) => {
    try {
      const { waiveLateAttendance } = await import('../services/latePolicy.service.js');
      const record = await waiveLateAttendance({
        companyId: req.companyId,
        attendanceId: req.params.id,
        reason: req.body?.reason,
        actor: req.user,
      });
      return res.status(200).json({ success: true, statusCode: 200, data: record, message: 'Late arrival waived.' });
    } catch (error) {
      next(error);
    }
  }
);

export default router;