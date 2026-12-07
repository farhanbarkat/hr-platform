import { Router } from 'express';
import {
  login,
  refreshToken,
  logout,
  changePassword,
  setup2FA,
  reset2FASetup,
  confirm2FASetup,
  verify2FALogin,
  adminReset2FA,
  deleteAccount,
  registerDeviceToken,
  getCurrentUser, 
  acceptUserInvite,
  getUserInvite,
  requestPasswordReset,
  resetPassword,
  checkWorkspaceSlug,
  registerCompany,
  getPublicSaasPlans,
} from '../controllers/auth.controller.js';
import { authorizeRoles, verify2FAChallenge, verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { loginRateLimit, passwordResetRateLimit, signupRateLimit } from '../middlewares/rateLimit.middleware.js';
import { uploadCompanyLogo } from '../middlewares/upload.middleware.js';

const router = Router();

// ============================================================================
// Active Session Hydration (Resolves Frontend 404)
// ============================================================================
router.get('/me', verifyJWT, tenantMiddleware, getCurrentUser); // <-- FIX 2: /me route added
router.post('/change-password', verifyJWT, tenantMiddleware, changePassword);

router.get('/plan-catalog', getPublicSaasPlans);

/**
 * @openapi
 * /auth/login:
 *   post:
 *     tags:
 *       - Authentication
 *     summary: User login & challenge token issuance
 */
router.post('/login', loginRateLimit, login);
router.get('/check-slug', signupRateLimit, checkWorkspaceSlug);
router.post('/register-company', signupRateLimit, uploadCompanyLogo.single('companyLogo'), registerCompany);
router.post('/invite/details', loginRateLimit, getUserInvite);
router.post('/invite/accept', loginRateLimit, acceptUserInvite);
router.post('/password/forgot', passwordResetRateLimit, requestPasswordReset);
router.post('/password/reset', passwordResetRateLimit, resetPassword);

/**
 * @openapi
 * /auth/refresh:
 *   post:
 *     tags:
 *       - Authentication
 *     summary: Refresh expired access token
 */
router.post('/refresh', refreshToken);

/**
 * @openapi
 * /auth/2fa/setup:
 *   post:
 *     tags:
 *       - Authentication (2FA)
 */
router.post('/2fa/setup', verify2FAChallenge, setup2FA);
router.post('/2fa/reset', verify2FAChallenge, reset2FASetup);

/**
 * @openapi
 * /auth/2fa/confirm:
 *   post:
 *     tags:
 *       - Authentication (2FA)
 */
router.post('/2fa/confirm', verify2FAChallenge, confirm2FASetup);

/**
 * @openapi
 * /auth/2fa/verify-login:
 *   post:
 *     tags:
 *       - Authentication (2FA)
 */
router.post('/2fa/verify-login', verify2FAChallenge, verify2FALogin);
router.post(
  '/2fa/admin-reset/:userId',
  verifyJWT,
  tenantMiddleware,
  authorizeRoles('COMPANY_ADMIN', 'HR', 'SUPER_ADMIN'),
  adminReset2FA
);

/**
 * @openapi
 * /auth/logout:
 *   post:
 *     tags:
 *       - Authentication
 */
router.post('/logout', verifyJWT, tenantMiddleware, logout);
router.post('/delete-account', verifyJWT, tenantMiddleware, deleteAccount);

/**
 * @openapi
 * /auth/device-token:
 *   post:
 *     tags:
 *       - Authentication
 */
router.post('/device-token', verifyJWT, tenantMiddleware, registerDeviceToken);

export default router;