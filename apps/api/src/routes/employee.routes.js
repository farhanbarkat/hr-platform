import { Router } from 'express';
import {
  createEmployee,
  checkEmployeeAvailability,
  getEmployees,
  getEmployeeById,
  updateEmployee,
  patchEmployment,
  getEmploymentMeta,
  reviewEmployeeBankChange,
  getMyProfile,
  updateMyProfile,
  getManagerDirectReports,
  reassignManager,
  getMyProfileForm,
  completeMyProfile,
} from '../controllers/employee.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requirePermission } from '../middlewares/rbac.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { enforceReadOnlyImpersonation } from '../middlewares/readOnly.middleware.js';
import { uploadCsv } from '../middlewares/upload.middleware.js';
import {
  bulkImportEmployees,
  downloadEmployeeTemplate,
  getImportJobStatus,
} from '../controllers/bulkImport.controller.js';
import { inviteRateLimit } from '../middlewares/rateLimit.middleware.js';
import { issueInvite } from '../services/invite.service.js';
import { Employee } from '../models/employee.model.js';
import { User } from '../models/user.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { AuditLog } from '../models/auditLog.model.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';

const router = Router();

// Base Middlewares
router.use(verifyJWT, tenantMiddleware);
router.use(requireModule('CORE_HR'));
router.use(enforceReadOnlyImpersonation);

// Hire wizard step-1 uniqueness (must stay before /:id routes)
router.get(
  '/availability',
  requirePermission(PERMISSIONS.EMPLOYEE.CREATE),
  checkEmployeeAvailability
);

router.post('/:id/invite/resend', inviteRateLimit, requirePermission(PERMISSIONS.EMPLOYEE.CREATE), async (req, res, next) => {
  try {
    const employee = await Employee.findOne({ _id: req.params.id, companyId: req.companyId }).select('userId');
    if (!employee) throw new ApiError(404, 'Employee not found.');
    const user = await User.findOne({ _id: employee.userId, companyId: req.companyId }).select('+inviteTokenHash +inviteExpiresAt');
    if (!user) throw new ApiError(404, 'User account not found.');
    const invite = await issueInvite(user, { invitedBy: req.user._id || req.user.id });
    await AuditLog.create({
      companyId: req.companyId,
      performedBy: req.user._id || req.user.id,
      action: 'EMPLOYEE_INVITE_RESENT',
      targetResource: 'Employee',
      targetId: employee._id,
      ipAddress: req.ip,
    });
    return res.status(200).json(
      new ApiResponse(
        200,
        { expiresAt: invite.expiresAt, emailSent: invite.emailSent },
        invite.emailSent ? 'Invite resent.' : 'Invite renewed, but the email could not be sent. Share the invite link instead.'
      )
    );
  } catch (error) {
    return next(error);
  }
});

router.get('/:id/invite-link', inviteRateLimit, requirePermission(PERMISSIONS.EMPLOYEE.CREATE), async (req, res, next) => {
  try {
    const employee = await Employee.findOne({ _id: req.params.id, companyId: req.companyId }).select('userId');
    if (!employee) throw new ApiError(404, 'Employee not found.');
    const user = await User.findOne({ _id: employee.userId, companyId: req.companyId }).select('+inviteTokenHash +inviteExpiresAt');
    if (!user) throw new ApiError(404, 'User account not found.');
    const invite = await issueInvite(user, { invitedBy: req.user._id || req.user.id, sendEmail: false });
    await AuditLog.create({
      companyId: req.companyId,
      performedBy: req.user._id || req.user.id,
      action: 'EMPLOYEE_INVITE_LINK_GENERATED',
      targetResource: 'Employee',
      targetId: employee._id,
      ipAddress: req.ip,
    });
    return res.status(200).json(new ApiResponse(200, invite, 'One-time invite link generated.'));
  } catch (error) {
    return next(error);
  }
});

// --- Employee Self-Service Routes (Any authenticated employee) ---

/**
 * @openapi
 * /employees/me/profile:
 *   get:
 *     tags:
 *       - Employee Self Service
 *     summary: Get profile of logged-in employee
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Profile retrieved successfully
 *       401:
 *         description: Unauthorized
 */
// Own profile is always readable for any authenticated company member.
router.get('/me', getMyProfile);
router.get('/me/profile', getMyProfile);

/**
 * @openapi
 * /employees/me/profile:
 *   patch:
 *     tags:
 *       - Employee Self Service
 *     summary: Update profile of logged-in employee
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Profile updated successfully
 *       400:
 *         description: Validation error
 */
router.patch('/me', updateMyProfile);
router.patch('/me/profile', updateMyProfile);

// Mandatory first-time profile (any signed-in member; always scoped to self).
router.get('/me/complete-profile', getMyProfileForm);
router.put('/me/complete-profile', completeMyProfile);

// --- Bulk import routes (Restricted to COMPANY_ADMIN, HR, SUPER_ADMIN) ---

/**
 * @openapi
 * /employees/bulk-import:
 *   post:
 *     tags:
 *       - Employee Administration
 *     summary: Bulk import employees via CSV file
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - file
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *     responses:
 *       202:
 *         description: Bulk import background job created
 *       403:
 *         description: Forbidden
 */
router.get(
  '/bulk-import/template',
  requirePermission(PERMISSIONS.EMPLOYEE.CREATE),
  downloadEmployeeTemplate
);

router.post(
  '/bulk-import',
  requirePermission(PERMISSIONS.EMPLOYEE.CREATE),
  uploadCsv.single('file'),
  bulkImportEmployees
);

/**
 * @openapi
 * /employees/bulk-import/jobs/{jobId}:
 *   get:
 *     tags:
 *       - Employee Administration
 *     summary: Get bulk import job status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Job status details returned
 *       404:
 *         description: Job not found
 */
router.get(
  '/bulk-import/jobs/:jobId',
  requirePermission(PERMISSIONS.EMPLOYEE.CREATE),
  getImportJobStatus
);

router.get(
  '/manager/:managerId/direct-reports',
  requirePermission(PERMISSIONS.EMPLOYEE.READ),
  getManagerDirectReports
);

router.patch('/reassign-manager', reassignManager);

// --- Employees List & Create Routes (TICKET-005C: MANAGER added to GET) ---

/**
 * @openapi
 * /employees:
 *   get:
 *     tags:
 *       - Employee Administration
 *     summary: List organization employees
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: department
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Employees list returned successfully
 *       403:
 *         description: Forbidden
 *   post:
 *     tags:
 *       - Employee Administration
 *     summary: Create new employee
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - firstName
 *               - lastName
 *               - email
 *               - employeeCode
 *             properties:
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               email:
 *                 type: string
 *               employeeCode:
 *                 type: string
 *     responses:
 *       201:
 *         description: Employee created successfully
 *       409:
 *         description: Duplicate email or employee code
 */
router.route('/')
  .get(requirePermission(PERMISSIONS.EMPLOYEE.READ), getEmployees)
  .post(requirePermission(PERMISSIONS.EMPLOYEE.CREATE), createEmployee);

// --- Dynamic Parameterized Routes (MUST BE AT THE END) ---

/**
 * @openapi
 * /employees/{id}:
 *   get:
 *     tags:
 *       - Employee Administration
 *     summary: Get employee by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Employee details retrieved
 *       404:
 *         description: Employee not found
 *   put:
 *     tags:
 *       - Employee Administration
 *     summary: Update employee record
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Employee record updated successfully
 *       404:
 *         description: Employee not found
 */
router.patch(
  '/:id/employment',
  requirePermission(PERMISSIONS.EMPLOYEE.UPDATE),
  patchEmployment
);
router.get(
  '/:id/employment-meta',
  requirePermission(PERMISSIONS.EMPLOYEE.READ),
  getEmploymentMeta
);
router.post(
  '/:id/bank-change/review',
  requirePermission(PERMISSIONS.EMPLOYEE.UPDATE),
  reviewEmployeeBankChange
);

router.route('/:id')
  .get(requirePermission(PERMISSIONS.EMPLOYEE.READ), getEmployeeById)
  .put(requirePermission(PERMISSIONS.EMPLOYEE.UPDATE), updateEmployee);

export default router;