import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { User } from '../models/user.model.js';
import { Employee } from '../models/employee.model.js';
import mongoose from 'mongoose';
import { Company } from '../models/company.model.js';
import { CustomRole } from '../models/customRole.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { getSaasPlanCatalog } from '../services/saasPlanCatalog.service.js';
import { systemConfig } from '../services/systemConfig.service.js';
import { rbacService } from '../services/rbac.service.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  generateAccessToken,
  generateRefreshToken,
  generate2FAChallengeToken,
  verifyToken,
  hashToken,
  TOKEN_TYPES,
} from '../utils/token.util.js';
import { acceptInvite, getInviteDetails } from '../services/invite.service.js';
import { ensureEmployeeForUser } from '../services/teamMember.service.js';
import { displayLogoUrl } from '../services/companyBrand.service.js';
import { autoSeedCompanyTaxPreset } from '../services/taxCalculation.service.js';
import { seedDefaultLeaveTypes, ensureEmployeeLeaveBalances } from '../services/leaveBalance.service.js';
import { seedCompanyPolicyBundle } from '../services/companyPolicy.service.js';
import { sendEmail } from '../utils/sendEmail.js';
import {
  frontendUrl,
  passwordChangedEmail,
  passwordResetEmail,
  workspaceCreatedEmail,
} from '../utils/emailTemplates.js';
import { v4 as uuidv4 } from 'uuid';
import { deleteUploadedFile, uploadCertificateFile } from '../services/storage.service.js';
import { buildAuthSessionPayload } from '../utils/authSessionResponse.js';
import { getCompanyLogoExtension } from '../utils/companyLogo.js';
import { evaluateTwoFactorRequirement } from '../services/twoFactorPolicy.service.js';
import { expireCompanyTrialIfNeeded } from '../services/trialExpiry.service.js';
import { AuditLog } from '../models/auditLog.model.js';

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

const normalizeTotpCode = (value) => String(value || '').replace(/\D/g, '').slice(0, 6);
const normalizeTotpSecret = (value) => String(value || '').replace(/\s+/g, '').toUpperCase();
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const PASSWORD_RESET_MESSAGE = 'If an active account matches that email, a password reset link has been sent.';

const getChallengeUserId = (req) => req.challengeUser?._id;
const getChallengeCompanyId = (req) => req.challengeUser?.companyId;

const hydrateCompanySession = async (companyId, req) => {
  if (!companyId) return null;
  const company = await Company.findById(companyId?._id || companyId).select(
    'name slug logo country currency timezone defaultTimezone plan tier subscriptionPlan subscriptionStatus trialEndsAt maxEmployees maxSeats enabledModules monthlyPricePkr renewsAt onboardingCompleted onboardingSteps setupStep worksiteLocation allowedRadiusMeters officialAddress updatedAt'
  );
  if (!company) return null;
  Company.normalizeSaasEntitlements(company);
  await expireCompanyTrialIfNeeded(company);
  if (company.isModified()) await company.save();
  const session = company.toObject();
  session.logo = displayLogoUrl(company, req);
  const officeLat = company.worksiteLocation?.latitude;
  const officeLng = company.worksiteLocation?.longitude;
  session.officeConfigured = officeLat !== null && officeLat !== undefined && officeLng !== null && officeLng !== undefined
    && Number.isFinite(Number(officeLat)) && Number.isFinite(Number(officeLng));
  session.isSetupComplete = !!company.onboardingCompleted;
  session.trialExpired = String(session.subscriptionStatus || '').toUpperCase() === 'SUSPENDED'
    && !!session.trialEndsAt
    && new Date(session.trialEndsAt).getTime() <= Date.now();
  return session;
};

/**
 * Whether the signed-in member still has to complete their own employee
 * profile (invited staff, or staff backfilled with a placeholder record).
 */
const resolveProfileStatus = async (user) => {
  if (!user?.companyId) {
    return { profileComplete: true, employeeId: user?.employeeId || null };
  }
  const role = String(user.role || '').toUpperCase();
  if (['COMPANY_ADMIN', 'ADMIN', 'SUPER_ADMIN'].includes(role)) {
    try {
      await ensureEmployeeForUser(user);
    } catch {
      // Login should still succeed if the owner profile cannot be linked.
    }
    return { profileComplete: true, employeeId: user?.employeeId || null };
  }
  if (!['HR', 'MANAGER', 'HELPDESK', 'EMPLOYEE'].includes(role)) {
    return { profileComplete: true, employeeId: user?.employeeId || null };
  }
  const employee = await Employee.findOne({
    companyId: user.companyId?._id || user.companyId,
    $or: [{ userId: user._id }, ...(user.employeeId ? [{ _id: user.employeeId }] : [])],
  }).select('_id isProfileComplete').lean();
  return {
    profileComplete: employee ? employee.isProfileComplete !== false : false,
    employeeId: employee?._id || null,
  };
};

const attachProfileStatus = async (userResponse, user) => {
  const status = await resolveProfileStatus(user);
  userResponse.profileComplete = status.profileComplete;
  if (status.employeeId) userResponse.employeeId = status.employeeId;
  const companyId = user.companyId?._id || user.companyId;
  if (companyId) {
    const employee = await Employee.findOne({
      companyId,
      $or: [{ userId: user._id }, ...(status.employeeId ? [{ _id: status.employeeId }] : [])],
    }).select('designation jobTitle').lean();
    if (employee) {
      userResponse.designation = employee.designation || employee.jobTitle || '';
      userResponse.jobTitle = employee.jobTitle || employee.designation || '';
    }
  }
  return userResponse;
};

/**
 * Helper to resolve dynamic effective permissions during login/token generation
 */
const resolveUserPermissionsForToken = async (user) => {
  return rbacService.getEffectivePermissions(user);
};

const normalizeSlug = (value) => String(value || '')
  .toLowerCase()
  .trim()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 80);


export const checkWorkspaceSlug = asyncHandler(async (req, res) => {
  const slug = normalizeSlug(req.query.slug);
  if (!slug) throw new ApiError(400, 'A workspace slug is required.');

  const exact = await Company.findOne({ slug }).select('_id');
  if (!exact) {
    return res.status(200).json(new ApiResponse(200, { available: true }, 'Workspace slug is available.'));
  }

  let suffix = 1;
  let suggestedSlug = `${slug}-${suffix}`;
  while (await Company.exists({ slug: suggestedSlug })) {
    suffix += 1;
    suggestedSlug = `${slug}-${suffix}`;
  }
  return res.status(200).json(
    new ApiResponse(200, { available: false, suggestedSlug }, 'Workspace slug is already taken.')
  );
});

export const getPublicSaasPlans = asyncHandler(async (req, res) => {
  const plans = await getSaasPlanCatalog();
  const systemStates = await systemConfig.getSetting('systemStates', {});
  const defaultTrialDays = Number(systemStates.defaultTrialDays);
  const trialDays = Number.isFinite(defaultTrialDays) && defaultTrialDays > 0 ? defaultTrialDays : 14;
  return res.status(200).json(
    new ApiResponse(200, { plans, trialDays }, 'Subscription plans retrieved successfully.')
  );
});

export const registerCompany = asyncHandler(async (req, res) => {
  const {
    companyName,
    slug: requestedSlug,
    adminName,
    email,
    password,
    selectedPlan = 'STARTER',
  } = req.body;

  const slug = normalizeSlug(requestedSlug);
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const plan = String(selectedPlan).toUpperCase();

  if (!companyName?.trim() || !slug || !adminName?.trim() || !normalizedEmail) {
    throw new ApiError(400, 'Company name, slug, admin name, and email are required.');
  }
  if (!/^[a-z0-9-]+$/.test(slug)) {
    throw new ApiError(400, 'Slug may contain only lowercase letters, numbers, and hyphens.');
  }
  if (!password || password.length < 10) {
    throw new ApiError(400, 'Password must be at least 10 characters.');
  }
  if (!['STARTER', 'GROWTH', 'BUSINESS_PRO', 'ENTERPRISE'].includes(plan)) {
    throw new ApiError(400, 'Selected plan must be STARTER, BUSINESS_PRO, or ENTERPRISE.');
  }
  if (await Company.findOne({ slug }).select('_id')) {
    throw new ApiError(409, 'This workspace slug is already in use.');
  }
  if (await User.findOne({ email: normalizedEmail }).select('_id')) {
    throw new ApiError(409, 'A user account with this email already exists.');
  }

  const systemStates = await systemConfig.getSetting('systemStates', {});
  if (systemStates.selfServiceRegistration === false) {
    throw new ApiError(403, 'Self-service company registration is currently disabled.');
  }
  const defaultTrialDays = Number(systemStates.defaultTrialDays);
  const trialDays = Number.isFinite(defaultTrialDays) && defaultTrialDays > 0 ? defaultTrialDays : 14;

  const canonicalPlan = plan === 'GROWTH' ? 'BUSINESS_PRO' : plan;
  const planCatalog = await getSaasPlanCatalog();
  const selectedPlanConfig = planCatalog[canonicalPlan];
  if (!selectedPlanConfig) throw new ApiError(400, 'The selected subscription plan is unavailable.');

  const session = await mongoose.startSession();
  let company;
  let adminUser;
  let permissions;
  let uploadedLogo;

  try {
    if (req.file) {
      const extension = getCompanyLogoExtension(req.file);
      uploadedLogo = await uploadCertificateFile(
        req.file.buffer,
        `companies/${slug}/branding/${uuidv4()}.${extension}`,
        req.file.mimetype
      );
    }

    await session.withTransaction(async () => {
      const logoUrl = uploadedLogo?.s3Url || '';

      [company] = await Company.create([{
        name: companyName.trim(),
        slug,
        logo: logoUrl,
        currency: 'PKR',
        defaultTimezone: 'Asia/Karachi',
        timezone: 'Asia/Karachi',
        isActive: true,
        status: 'ACTIVE',
        subscriptionPlan: canonicalPlan,
        plan: canonicalPlan === 'BUSINESS_PRO' ? 'Business Pro' : canonicalPlan,
        tier: canonicalPlan === 'BUSINESS_PRO' ? 'Business Pro' : canonicalPlan,
        subscriptionStatus: 'TRIAL',
        trialEndsAt: new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000),
        maxEmployees: selectedPlanConfig.maxEmployees,
        maxSeats: selectedPlanConfig.maxEmployees,
        monthlyPricePkr: selectedPlanConfig.monthlyPricePkr,
        enabledModules: [...selectedPlanConfig.enabledModules],
        onboardingCompleted: false,
        onboardingSteps: {
          profileConfigured: false,
          officeConfigured: false,
          departmentsConfigured: false,
          teamInvited: false,
        },
      }], { session });

      const nameParts = adminName.trim().split(/\s+/);
      [adminUser] = await User.create([{
        firstName: nameParts.shift() || 'Company',
        lastName: nameParts.join(' ') || 'Admin',
        email: normalizedEmail,
        password,
        status: 'active',
        role: 'COMPANY_ADMIN',
        companyId: company._id,
      }], { session });

      const [adminEmployee] = await Employee.create([{
        companyId: company._id,
        userId: adminUser._id,
        firstName: adminUser.firstName,
        lastName: adminUser.lastName,
        email: normalizedEmail,
        cnic: `SIGNUP-${company._id.toString()}`,
        employeeId: `ADMIN-${company._id.toString().slice(-8).toUpperCase()}`,
        designation: 'Company Administrator',
        dateOfJoining: new Date(),
        employmentStatus: 'ACTIVE',
      }], { session });

      adminUser.employeeId = adminEmployee._id;
      await adminUser.save({ session });

      await CustomRole.insertMany([
        { companyId: company._id, name: 'Starter Template: HR Operations', description: 'Manage employee directory, attendance, shifts, and leave approvals.', basedOnSystemRole: 'HR', permissions: ['employee.read','employee.create','attendance.read','leave.read','leave.approve_hr','company.read'], createdBy: adminUser._id, isSystemTemplate: true },
        { companyId: company._id, name: 'Starter Template: Payroll & Finance Officer', description: 'Execute monthly payroll and manage finance operations.', basedOnSystemRole: 'EMPLOYEE', permissions: ['payroll.read','payroll.run','finance.read_expense','finance.approve_expense'], createdBy: adminUser._id, isSystemTemplate: true },
        { companyId: company._id, name: 'Starter Template: Department Team Lead', description: 'Approve direct reports, assign rosters, and manage team tasks.', basedOnSystemRole: 'MANAGER', permissions: ['leave.view_team','leave.approve_manager','attendance.view_team','task.read','task.create'], createdBy: adminUser._id, isSystemTemplate: true },
        { companyId: company._id, name: 'Starter Template: Help Desk Support', description: 'Triage, assign, and resolve employee support tickets.', basedOnSystemRole: 'EMPLOYEE', permissions: ['helpdesk.read','helpdesk.update','helpdesk.comment'], createdBy: adminUser._id, isSystemTemplate: true },
      ], { session });

      await ShiftTemplate.create([{
        companyId: company._id,
        name: 'General Office Shift',
        startTime: '09:00',
        endTime: '18:00',
        gracePeriodOverride: 15,
        weeklyOffDays: [0, 6],
        requiredWorkMinutes: 480,
        createdBy: adminUser._id,
      }], { session });

      await seedCompanyPolicyBundle(company._id, {
        session,
        preset: 'IT_AGENCY',
        createdBy: adminUser._id,
      });

      permissions = await resolveUserPermissionsForToken(adminUser);
    });
  } catch (error) {
    if (uploadedLogo) {
      try {
        await deleteUploadedFile(uploadedLogo);
      } catch (cleanupError) {
        console.error('Failed to clean up company logo after workspace registration failed.', cleanupError);
      }
    }
    throw error;
  } finally {
    await session.endSession();
  }

  if (!company || !adminUser) throw new ApiError(500, 'Workspace provisioning failed.');

  await seedDefaultLeaveTypes(company._id);
  try {
    await autoSeedCompanyTaxPreset(company._id, company.country || 'PK', adminUser._id, false);
  } catch (error) {
    console.error('[Register] Tax preset seeding failed:', error.message);
  }
  const defaultShift = await ShiftTemplate.findOne({ companyId: company._id }).sort({ createdAt: 1 }).select('_id');
  if (defaultShift && adminUser.employeeId) {
    await Employee.updateOne({ _id: adminUser.employeeId }, { $set: { shiftId: defaultShift._id } });
    await ShiftAssignment.create({
      companyId: company._id,
      employeeId: adminUser.employeeId,
      shiftTemplateId: defaultShift._id,
      startDate: new Date(),
      endDate: null,
      status: 'ACTIVE',
      assignedBy: adminUser._id,
    });
  }
  if (adminUser.employeeId) {
    await ensureEmployeeLeaveBalances(company._id, adminUser.employeeId);
  }

  adminUser.permissions = permissions || [];
  const accessToken = generateAccessToken(adminUser);
  const refreshToken = generateRefreshToken(adminUser);
  adminUser.refreshTokens = adminUser.refreshTokens || [];
  adminUser.refreshTokens.push({ tokenHash: hashToken(refreshToken) });
  await adminUser.save();

  const userResponse = adminUser.toObject();
  userResponse.permissions = permissions || [];
  userResponse.company = await hydrateCompanySession(company._id, req);
  delete userResponse.password;
  delete userResponse.refreshTokens;

  await sendEmail({
    to: adminUser.email,
    ...workspaceCreatedEmail({
      firstName: adminUser.firstName,
      companyName: company.name,
      email: adminUser.email,
    }),
  });

  const companyPayload = userResponse.company || company.toObject();
  return res
    .status(201)
    .cookie('refreshToken', refreshToken, cookieOptions)
    .json(new ApiResponse(
      201,
      buildAuthSessionPayload(req, { user: userResponse, company: companyPayload, token: accessToken }, refreshToken),
      'Workspace created successfully.'
    ));
});

/**
 * @desc    Login Step 1 (Password verification & 2FA evaluation)
 * @route   POST /api/v1/auth/login
 */
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    throw new ApiError(400, 'Email and password are required.');
  }

  const normalizedEmail = String(email).trim().toLowerCase();

  const user = await User.findOne({ email: normalizedEmail }).select(
    '+password +twoFactorSecret +twoFactorRecoveryCodes'
  );

  const GENERIC_ERROR = 'Email or password is incorrect.';

  if (!user) {
    console.warn('[POST /api/v1/auth/login] Authentication rejected: account_not_found.');
    throw new ApiError(401, GENERIC_ERROR);
  }

  if (user.status !== 'active') {
    console.warn(`[POST /api/v1/auth/login] Authentication rejected: account_${user.status}.`);
    throw new ApiError(401, GENERIC_ERROR);
  }

  if (user.isLocked && typeof user.isLocked === 'function' && user.isLocked()) {
    throw new ApiError(423, 'Account is temporarily locked due to repeated failed attempts. Please try again later.');
  }

  const assertCompanyCanSignIn = async (account) => {
    if (!account?.companyId || account.role === 'SUPER_ADMIN') return;
    const tenant = await Company.findById(account.companyId).select('isActive').lean();
    if (!tenant || tenant.isActive === false) {
      throw new ApiError(403, 'This company workspace is deactivated. Contact OpsDeck support.');
    }
  };

  const isPasswordValid = await user.isPasswordCorrect(password);

  if (!isPasswordValid) {
    user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
    if (user.failedLoginAttempts >= 5) {
      user.lockUntil = new Date(Date.now() + 15 * 60 * 1000);
    }
    await user.save();
    console.warn('[POST /api/v1/auth/login] Authentication rejected: password_mismatch.');
    throw new ApiError(401, GENERIC_ERROR);
  }

  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  await assertCompanyCanSignIn(user);

  const company = user.companyId
    ? await Company.findById(user.companyId).select('isDemoCompany settings.requireStaffTwoFactor').lean()
    : null;
  const twoFactorPolicy = evaluateTwoFactorRequirement({ user, company });

  if (twoFactorPolicy.requireEnrollment) {
    const challengeToken = generate2FAChallengeToken(user);
    return res.status(200).json(
      new ApiResponse(
        200,
        {
          requires2FA: true,
          isEnrolled: false,
          challengeToken,
          policyReason: twoFactorPolicy.reason,
        },
        'Mandatory 2FA setup required for your role.'
      )
    );
  }

  if (twoFactorPolicy.requireChallenge) {
    const challengeToken = generate2FAChallengeToken(user);
    return res.status(200).json(
      new ApiResponse(
        200,
        {
          requires2FA: true,
          isEnrolled: true,
          challengeToken,
          policyReason: twoFactorPolicy.reason,
        },
        '2FA verification required.'
      )
    );
  }

  const permissions = await resolveUserPermissionsForToken(user);
  user.permissions = permissions;

  const accessToken = generateAccessToken(user);
  const refreshToken = generateRefreshToken(user);

  user.refreshTokens = user.refreshTokens || [];
  user.refreshTokens.push({ tokenHash: hashToken(refreshToken) });
  await user.save();

  const userResponse = user.toObject();
  userResponse.permissions = permissions;
  userResponse.company = await hydrateCompanySession(user.companyId, req);
  await attachProfileStatus(userResponse, user);
  delete userResponse.password;
  delete userResponse.twoFactorSecret;
  delete userResponse.twoFactorRecoveryCodes;
  delete userResponse.refreshTokens;

  return res
    .status(200)
    .cookie('refreshToken', refreshToken, cookieOptions)
    .json(
      new ApiResponse(
        200,
        buildAuthSessionPayload(req, { user: userResponse, accessToken }, refreshToken),
        'User logged in successfully.'
      )
    );
});

export const getUserInvite = asyncHandler(async (req, res) => {
  const details = await getInviteDetails(String(req.body?.token || req.query?.token || ''));
  return res.status(200).json(new ApiResponse(200, details, 'Invite is valid.'));
});

export const acceptUserInvite = asyncHandler(async (req, res) => {
  const user = await acceptInvite(req.body?.token, req.body?.password, req.body?.profile);
  return res.status(200).json(
    new ApiResponse(200, { userId: user._id, email: user.email, role: user.role }, 'Account activated. Signing you in...')
  );
});

export const requestPasswordReset = asyncHandler(async (req, res) => {
  const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
  if (!normalizedEmail) throw new ApiError(400, 'Email is required.');

  const user = await User.findOne({ email: normalizedEmail, status: 'active' })
    .select('+passwordResetTokenHash +passwordResetExpiresAt');

  if (!user) {
    return res.status(200).json(new ApiResponse(200, {}, PASSWORD_RESET_MESSAGE));
  }

  const resetToken = crypto.randomBytes(32).toString('hex');
  user.passwordResetTokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
  user.passwordResetExpiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);
  await user.save();

  const resetLink = frontendUrl(`/reset-password?token=${resetToken}`);
  // Not awaited: waiting on SMTP only for real accounts would let response
  // timing reveal which emails are registered. sendEmail never rejects.
  void sendEmail({
    to: user.email,
    ...passwordResetEmail({ firstName: user.firstName, resetLink }),
  });

  return res.status(200).json(new ApiResponse(200, {}, PASSWORD_RESET_MESSAGE));
});

export const resetPassword = asyncHandler(async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const password = String(req.body?.password || '');
  if (!token || password.length < 10) {
    throw new ApiError(400, 'A valid reset link and password of at least 10 characters are required.');
  }

  const passwordResetTokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const user = await User.findOne({
    passwordResetTokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
    status: 'active',
  }).select('+passwordResetTokenHash +passwordResetExpiresAt +password');

  if (!user) throw new ApiError(400, 'This password reset link is invalid or expired.');

  user.password = password;
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  user.refreshTokens = [];
  await user.save();

  await sendEmail({
    to: user.email,
    ...passwordChangedEmail({ firstName: user.firstName, email: user.email }),
  });

  return res.status(200).json(new ApiResponse(200, {}, 'Password reset successfully. You can now sign in.'));
});

/**
 * @desc    Change password for the signed-in user
 * @route   POST /api/v1/auth/change-password
 */
export const changePassword = asyncHandler(async (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  const confirmPassword = req.body?.confirmPassword !== undefined
    ? String(req.body.confirmPassword)
    : null;

  if (!currentPassword || !newPassword) {
    throw new ApiError(400, 'Current password and new password are required.');
  }
  if (newPassword.length < 10) {
    throw new ApiError(400, 'New password must be at least 10 characters.');
  }
  if (confirmPassword !== null && confirmPassword !== newPassword) {
    throw new ApiError(400, 'New password and confirmation do not match.');
  }
  if (currentPassword === newPassword) {
    throw new ApiError(400, 'New password must be different from your current password.');
  }

  const user = await User.findById(req.user?._id).select('+password firstName email');
  if (!user) {
    throw new ApiError(404, 'Active user session not found.');
  }
  if (!user.password) {
    throw new ApiError(400, 'Your account has no password set. Use the invite or password-reset flow first.');
  }

  const matches = await user.isPasswordCorrect(currentPassword);
  if (!matches) {
    throw new ApiError(401, 'Current password is incorrect.');
  }

  user.password = newPassword;
  user.mustChangePassword = false;
  user.refreshTokens = [];
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  void sendEmail({
    to: user.email,
    ...passwordChangedEmail({ firstName: user.firstName, email: user.email }),
  });

  return res.status(200).json(
    new ApiResponse(200, { mustChangePassword: false }, 'Password changed successfully. Please sign in again on other devices.')
  );
});

/**
 * @desc    Setup 2FA - Generates Secret & QR Code
 * @route   POST /api/v1/auth/2fa/setup
 */
export const setup2FA = asyncHandler(async (req, res) => {
  const userId = getChallengeUserId(req) || req.user?._id;
  const user = await User.findOne({
    _id: userId,
    companyId: getChallengeCompanyId(req),
  }).select('+twoFactorSecret');

  if (!user) {
    throw new ApiError(404, 'User not found.');
  }

  if (user.isTwoFactorEnabled && user.twoFactorSecret) {
    throw new ApiError(409, 'Two-factor authentication is already enabled. Enter the OTP from your authenticator app.');
  }

  const secret = user.twoFactorSecret
    ? { base32: normalizeTotpSecret(user.twoFactorSecret) }
    : speakeasy.generateSecret({
      length: 20,
      name: `OpsDeck (${user.email})`,
    });
  const otpAuthUrl = speakeasy.otpauthURL({
    secret: secret.base32,
    encoding: 'base32',
    label: user.email,
    issuer: 'OpsDeck',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  });

  const qrCodeUrl = await QRCode.toDataURL(otpAuthUrl);

  const plainRecoveryCodes = Array.from({ length: 8 }, () =>
    crypto.randomBytes(4).toString('hex')
  );

  const hashedRecoveryCodes = plainRecoveryCodes.map((code) => ({
    codeHash: crypto.createHash('sha256').update(code).digest('hex'),
    used: false,
  }));

  user.twoFactorSecret = secret.base32;
  user.twoFactorRecoveryCodes = hashedRecoveryCodes;
  await user.save();

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        qrCodeUrl,
        secret: secret.base32,
        otpAuthUrl,
        recoveryCodes: plainRecoveryCodes,
        serverTime: new Date().toISOString(),
      },
      '2FA setup initialized.'
    )
  );
});

export const reset2FASetup = asyncHandler(async (req, res) => {
  const userId = getChallengeUserId(req);
  const companyId = getChallengeCompanyId(req);
  const user = await User.findOne({ _id: userId, companyId }).select('+twoFactorSecret');

  if (!user) throw new ApiError(404, 'User not found.');
  if (user.isTwoFactorEnabled) {
    throw new ApiError(409, 'Two-factor authentication is already enabled.');
  }

  user.twoFactorSecret = undefined;
  user.twoFactorRecoveryCodes = [];
  await user.save();
  return res.status(204).send();
});

/**
 * @desc    Confirm 2FA Setup
 * @route   POST /api/v1/auth/2fa/confirm
 */
export const confirm2FASetup = asyncHandler(async (req, res) => {
  const code = normalizeTotpCode(req.body?.code || req.body?.totpToken);
  const userId = getChallengeUserId(req) || req.user?._id;
  const user = await User.findOne({
    _id: userId,
    companyId: getChallengeCompanyId(req),
  }).select('+twoFactorSecret');

  if (!code) {
    throw new ApiError(400, 'Verification code is required.');
  }

  if (!user || !user.twoFactorSecret) {
    throw new ApiError(400, 'Please initialize 2FA setup first.');
  }

  const isValid = speakeasy.totp.verify({
    secret: normalizeTotpSecret(user.twoFactorSecret),
    encoding: 'base32',
    token: code,
    window: 2,
  });

  if (!isValid) {
    throw new ApiError(400, 'The authenticator code is incorrect. Enter the current 6-digit code.');
  }

  user.isTwoFactorEnabled = true;
  await user.save();

  return res.status(200).json(new ApiResponse(200, {}, '2FA successfully enabled.'));
});

/**
 * @desc    Verify TOTP or Recovery Code during Login Step 2
 * @route   POST /api/v1/auth/2fa/verify-login
 */
export const verify2FALogin = asyncHandler(async (req, res) => {
  const code = normalizeTotpCode(req.body?.code || req.body?.totpToken);
  const recoveryCode = req.body?.recoveryCode;

  if (!code && !recoveryCode) {
    throw new ApiError(400, 'Verification code or recovery code is required.');
  }

  const userId = getChallengeUserId(req);
  if (!userId) {
    throw new ApiError(401, 'This verification step expired. Sign in again.');
  }

  const user = await User.findOne({
    _id: userId,
    companyId: getChallengeCompanyId(req),
  }).select('+twoFactorSecret +twoFactorRecoveryCodes');

  if (!user) {
    throw new ApiError(404, 'User not found.');
  }

  let isValid = false;

  if (code && user.twoFactorSecret) {
    isValid = speakeasy.totp.verify({
      secret: normalizeTotpSecret(user.twoFactorSecret),
      encoding: 'base32',
      token: String(code).trim(),
      window: 2,
    });
  }

  if (!isValid && recoveryCode) {
    const hashedCode = crypto
      .createHash('sha256')
      .update(String(recoveryCode).trim())
      .digest('hex');

    const matchedIndex = (user.twoFactorRecoveryCodes || []).findIndex(
      (rc) => rc.codeHash === hashedCode && !rc.used
    );

    if (matchedIndex !== -1) {
      isValid = true;
      user.twoFactorRecoveryCodes[matchedIndex].used = true;
      await user.save();
    }
  }

  if (!isValid) {
    throw new ApiError(401, 'The verification code is incorrect. Try the current authenticator code or a recovery code.');
  }

  if (user.role !== 'SUPER_ADMIN' && user.companyId) {
    const tenant = await Company.findById(user.companyId).select('isActive').lean();
    if (!tenant || tenant.isActive === false) {
      throw new ApiError(403, 'This company workspace is deactivated. Contact OpsDeck support.');
    }
  }

  const permissions = await resolveUserPermissionsForToken(user);
  user.permissions = permissions;

  const accessToken = generateAccessToken(user);
  const refreshToken = generateRefreshToken(user);

  user.refreshTokens = user.refreshTokens || [];
  user.refreshTokens.push({ tokenHash: hashToken(refreshToken) });
  await user.save();

  const userResponse = user.toObject();
  userResponse.permissions = permissions;
  userResponse.company = await hydrateCompanySession(user.companyId, req);
  await attachProfileStatus(userResponse, user);
  delete userResponse.password;
  delete userResponse.twoFactorSecret;
  delete userResponse.twoFactorRecoveryCodes;
  delete userResponse.refreshTokens;

  return res
    .status(200)
    .cookie('refreshToken', refreshToken, cookieOptions)
    .json(
      new ApiResponse(
        200,
        buildAuthSessionPayload(req, { user: userResponse, accessToken }, refreshToken),
        '2FA verified and login complete.'
      )
    );
});

/**
 * @desc    Refresh Token Handler
 * @route   POST /api/v1/auth/refresh
 */
export const refreshToken = asyncHandler(async (req, res) => {
  const incomingRefreshToken = req.cookies?.refreshToken || req.body?.refreshToken;

  if (!incomingRefreshToken) {
    throw new ApiError(401, 'Refresh token missing.');
  }

  let decoded;
  try {
    // Fixed: Enforce strict TOKEN_TYPES.REFRESH validation via shared verifyToken utility
    decoded = verifyToken(incomingRefreshToken, process.env.JWT_REFRESH_SECRET, TOKEN_TYPES.REFRESH);
  } catch (err) {
    throw new ApiError(401, 'Your session expired. Sign in again to continue.');
  }

  const user = await User.findOne({
    _id: decoded._id,
    companyId: decoded.companyId,
  });
  if (!user) {
    throw new ApiError(404, 'User not found.');
  }

  if (user.status !== 'active') {
    user.refreshTokens = [];
    await user.save();
    throw new ApiError(401, 'This account is no longer active. Please contact your company admin.');
  }

  if (user.role !== 'SUPER_ADMIN' && user.companyId) {
    const tenant = await Company.findById(user.companyId).select('isActive').lean();
    if (!tenant || tenant.isActive === false) {
      user.refreshTokens = [];
      await user.save();
      throw new ApiError(403, 'This company workspace is deactivated. Contact OpsDeck support.');
    }
  }

  const incomingHash = hashToken(incomingRefreshToken);
  const tokenIndex = (user.refreshTokens || []).findIndex((t) => t.tokenHash === incomingHash);

  if (tokenIndex === -1) {
    user.refreshTokens = [];
    await user.save();
    throw new ApiError(403, 'Your session is no longer valid. Sign in again.');
  }

  user.refreshTokens.splice(tokenIndex, 1);

  const permissions = await resolveUserPermissionsForToken(user);
  user.permissions = permissions;

  const newAccessToken = generateAccessToken(user);
  const newRefreshToken = generateRefreshToken(user);

  user.refreshTokens.push({ tokenHash: hashToken(newRefreshToken) });
  await user.save();

  return res
    .status(200)
    .cookie('refreshToken', newRefreshToken, cookieOptions)
    .json(
      new ApiResponse(
        200,
        buildAuthSessionPayload(req, { accessToken: newAccessToken }, newRefreshToken),
        'Tokens refreshed.'
      )
    );
});

/**
 * @desc    Logout Handler
 * @route   POST /api/v1/auth/logout
 */
export const logout = asyncHandler(async (req, res) => {
  const incomingRefreshToken = req.cookies?.refreshToken || req.body?.refreshToken;

  if (incomingRefreshToken) {
    const incomingHash = hashToken(incomingRefreshToken);
    // Fixed: Revoke refresh token directly from DB even if access token is expired
    await User.findOneAndUpdate(
      { 'refreshTokens.tokenHash': incomingHash },
      { $pull: { refreshTokens: { tokenHash: incomingHash } } }
    );
  }

  return res
    .status(200)
    .clearCookie('refreshToken', cookieOptions)
    .json(new ApiResponse(200, {}, 'Logged out successfully.'));
});

/**
 * @desc    Register Device Push Token
 * @route   POST /api/v1/auth/device-token
 */
export const registerDeviceToken = asyncHandler(async (req, res) => {
  const { token, platform, deviceId } = req.body;
  const userId = req.user._id;

  if (!token || !platform) {
    throw new ApiError(400, 'Push token and platform are required.');
  }

  await User.findByIdAndUpdate(userId, {
    $pull: { pushTokens: { deviceId } },
  });

  await User.findByIdAndUpdate(userId, {
    $push: {
      pushTokens: {
        token,
        platform: platform.toLowerCase(),
        deviceId: deviceId || null,
        updatedAt: new Date(),
      },
    },
  });

  return res.status(200).json(
    new ApiResponse(200, { registered: true }, 'Device token registered successfully.')
  );
});

/**
 * @desc    Admin/HR resets another user's 2FA (lost phone). Audited.
 * @route   POST /api/v1/auth/2fa/admin-reset/:userId
 */
export const adminReset2FA = asyncHandler(async (req, res) => {
  const targetUserId = req.params.userId;
  const reason = String(req.body?.reason || '').trim();
  if (!reason || reason.length < 5) {
    throw new ApiError(400, 'A reset reason of at least 5 characters is required.');
  }
  if (!targetUserId) {
    throw new ApiError(400, 'Target user id is required.');
  }

  const actor = req.user;
  const companyId = actor.companyId?._id || actor.companyId;
  const target = await User.findOne({ _id: targetUserId, companyId }).select(
    '+twoFactorSecret +twoFactorRecoveryCodes'
  );

  if (!target) {
    throw new ApiError(404, 'User not found in your company.');
  }

  if (String(target._id) === String(actor._id)) {
    throw new ApiError(400, 'Use recovery codes or contact another admin to reset your own 2FA.');
  }

  // Prevent HR from resetting COMPANY_ADMIN / SUPER_ADMIN without matching rank.
  const actorRole = String(actor.role || '').toUpperCase();
  const targetRole = String(target.role || '').toUpperCase();
  if (actorRole === 'HR' && ['COMPANY_ADMIN', 'SUPER_ADMIN', 'HR'].includes(targetRole)) {
    throw new ApiError(403, 'HR cannot reset 2FA for admin or peer HR accounts.');
  }

  target.isTwoFactorEnabled = false;
  target.twoFactorSecret = undefined;
  target.twoFactorRecoveryCodes = [];
  target.refreshTokens = [];
  await target.save();

  await AuditLog.create({
    companyId,
    performedBy: actor._id,
    action: 'AUTH_2FA_ADMIN_RESET',
    targetResource: 'User',
    targetId: target._id,
    details: {
      reason,
      targetEmail: target.email,
      targetRole,
      actorRole,
    },
    ipAddress: req.ip || req.headers['x-forwarded-for'] || '127.0.0.1',
    userAgent: req.headers['user-agent'],
  });

  return res.status(200).json(
    new ApiResponse(
      200,
      { userId: target._id, isTwoFactorEnabled: false },
      'Two-factor authentication reset. The user must enroll again on next login if policy requires it.'
    )
  );
});

/**
 * @desc    Authenticated account deletion request (Play Store / GDPR).
 * @route   POST /api/v1/auth/delete-account
 */
export const deleteAccount = asyncHandler(async (req, res) => {
  const confirmation = String(req.body?.confirmation || '').trim().toUpperCase();
  if (confirmation !== 'DELETE') {
    throw new ApiError(400, 'Type DELETE to confirm account deletion.');
  }

  const user = await User.findById(req.user._id).select(
    '+password +twoFactorSecret +twoFactorRecoveryCodes'
  );
  if (!user) {
    throw new ApiError(404, 'User not found.');
  }

  if (String(user.role || '').toUpperCase() === 'SUPER_ADMIN') {
    throw new ApiError(403, 'Super Admin accounts cannot be self-deleted from the app.');
  }

  const companyId = user.companyId;
  user.status = 'disabled';
  user.refreshTokens = [];
  user.pushTokens = [];
  user.isTwoFactorEnabled = false;
  user.twoFactorSecret = undefined;
  user.twoFactorRecoveryCodes = [];
  user.password = null;
  await user.save();

  await AuditLog.create({
    companyId,
    performedBy: user._id,
    action: 'AUTH_ACCOUNT_DELETE_REQUEST',
    targetResource: 'User',
    targetId: user._id,
    details: {
      email: user.email,
      role: user.role,
      source: req.headers['x-opsdeck-client'] || 'unknown',
    },
    ipAddress: req.ip || req.headers['x-forwarded-for'] || '127.0.0.1',
    userAgent: req.headers['user-agent'],
  });

  res.clearCookie('refreshToken', cookieOptions);
  return res.status(200).json(
    new ApiResponse(
      200,
      { deleted: true },
      'Your account has been disabled and scheduled for data removal. Contact support if you need a status update.'
    )
  );
});

/**
 * @desc    Get current authenticated session user & permissions
 * @route   GET /api/v1/auth/me
 * @access  Private (verifyJWT)
 */
export const getCurrentUser = asyncHandler(async (req, res) => {
  let user = await User.findById(req.user?._id)
    .populate('companyId', 'name slug country currency')
    .lean();

  if (!user) {
    throw new ApiError(404, 'Active user session not found.');
  }

  user.permissions = req.user.permissions || [];
  const sessionCompanyId = req.user?.isImpersonating
    ? (req.companyId || req.user.impersonatedCompanyId || req.user.companyId)
    : user.companyId;
  user.company = await hydrateCompanySession(sessionCompanyId, req);
  user.companyId = sessionCompanyId;
  user.isImpersonating = !!req.user?.isImpersonating;
  user.isReadOnly = !!req.user?.isReadOnly;
  await attachProfileStatus(user, user);

  delete user.password;
  delete user.twoFactorSecret;
  delete user.twoFactorRecoveryCodes;
  delete user.refreshTokens;

  return res.status(200).json(
    new ApiResponse(
      200,
      user,
      'Current authenticated user profile retrieved successfully.'
    )
  );
});