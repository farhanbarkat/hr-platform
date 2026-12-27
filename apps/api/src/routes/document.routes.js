import { Router } from 'express';
import {
  getUploadUrl,
  uploadDocument,
  confirmUpload,
  getDownloadUrl,
  getEmployeeDocuments,
  getExpiringDocuments,
} from '../controllers/document.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requireAnyPermission, requirePermission } from '../middlewares/rbac.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { enforceReadOnlyImpersonation } from '../middlewares/readOnly.middleware.js';
import { uploadEmployeeDocument } from '../middlewares/upload.middleware.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';

const router = Router();

router.use(verifyJWT, tenantMiddleware);
router.use(requireModule('CORE_HR'));
router.use(enforceReadOnlyImpersonation);

// Preferred browser path: multipart via API (no R2 CORS)
router.post(
  '/upload',
  requirePermission(PERMISSIONS.DOCUMENT.UPLOAD),
  uploadEmployeeDocument.single('file'),
  uploadDocument
);

// Legacy: Pre-signed Upload URL (Admin/HR or self-employee)
router.post('/upload-url', requirePermission(PERMISSIONS.DOCUMENT.UPLOAD), getUploadUrl);

// Confirm Upload & Trigger Scan (legacy direct-to-storage flow)
router.post('/', requirePermission(PERMISSIONS.DOCUMENT.UPLOAD), confirmUpload);

// Pre-signed Download URL (Admin/HR or self-employee)
router.get(
  '/:id/download-url',
  requireAnyPermission([PERMISSIONS.DOCUMENT.VIEW_OWN, PERMISSIONS.DOCUMENT.READ]),
  getDownloadUrl
);

// List Employee Documents
router.get(
  '/employee/:employeeId',
  requireAnyPermission([PERMISSIONS.DOCUMENT.VIEW_OWN, PERMISSIONS.DOCUMENT.READ]),
  getEmployeeDocuments
);

// Admin-only: Query Expiring Documents for reminders
router.get('/expiring', requirePermission(PERMISSIONS.DOCUMENT.READ), getExpiringDocuments);

export default router;