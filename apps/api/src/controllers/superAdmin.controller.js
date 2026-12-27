import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Company } from '../models/company.model.js';
import { User } from '../models/user.model.js';
import { Employee } from '../models/employee.model.js';
import { CustomRole } from '../models/customRole.model.js';
import { systemConfig } from '../services/systemConfig.service.js';
import { AccessLog } from '../models/accessLog.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { generateAccessToken, TOKEN_TYPES } from '../utils/token.util.js';
import { MODULE_KEYS } from '../constants/modules.js';
import { getCustomMonthlyPricePkr } from '../utils/subscriptionPricing.js';
import redis from '../db/redis.js';
import { SubscriptionRequest } from '../models/subscriptionRequest.model.js';
import { AuditLog } from '../models/auditLog.model.js';
import { initializeCompanyDefaults } from '../services/companyBootstrap.service.js';
import { autoSeedCompanyTaxPreset } from '../services/taxCalculation.service.js';
import { sendEmail } from '../utils/sendEmail.js';
import {
  companyAdminWelcomeEmail,
  subscriptionDecisionEmail,
  subscriptionUpdatedEmail,
} from '../utils/emailTemplates.js';
import {
  CANONICAL_PLAN_KEYS,
  getSaasPlanCatalog,
  matchesCanonicalPlanEntitlements,
  saveSaasPlan,
} from '../services/saasPlanCatalog.service.js';
import { expireCompanyTrialIfNeeded } from '../services/trialExpiry.service.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { ensureEmployeeLeaveBalances } from '../services/leaveBalance.service.js';
import { displayLogoUrl } from '../services/companyBrand.service.js';

const planLabelFor = (planKey) =>
  planKey === 'BUSINESS_PRO' ? 'Business Pro' : planKey === 'CUSTOM' ? 'Custom' : planKey;

// Email every active Company Admin of a tenant (plus an optional extra user,
// e.g. whoever filed a request). Never throws.
const emailCompanyAdmins = async (companyId, buildEmail, { extraUserId } = {}) => {
  try {
    const filter = extraUserId
      ? { companyId, $or: [{ role: 'COMPANY_ADMIN', status: { $ne: 'disabled' } }, { _id: extraUserId }] }
      : { companyId, role: 'COMPANY_ADMIN', status: { $ne: 'disabled' } };
    const recipients = await User.find(filter).select('email firstName').lean();
    const seen = new Set();
    for (const user of recipients) {
      const email = String(user.email || '').toLowerCase();
      if (!email || seen.has(email)) continue;
      seen.add(email);
      await sendEmail({ to: email, ...buildEmail(user) });
    }
  } catch (error) {
    console.error('[SuperAdmin] Failed to send company admin email:', error.message);
  }
};

export const getSaasPlans = asyncHandler(async (req, res) => {
  const plans = await getSaasPlanCatalog();
  return res.status(200).json(
    new ApiResponse(200, { plans }, 'Canonical SaaS plans retrieved successfully.')
  );
});

export const updateSaasPlan = asyncHandler(async (req, res) => {
  const planKey = String(req.params.planKey || '').toUpperCase();
  if (!CANONICAL_PLAN_KEYS.includes(planKey)) {
    throw new ApiError(404, 'Canonical SaaS plan not found.');
  }

  const currentCatalog = await getSaasPlanCatalog();
  const currentPlan = currentCatalog[planKey];
  const { maxEmployees, monthlyPricePkr, pricePerEmployeePkr, enabledModules } = req.body;

  const seatLimit = maxEmployees === undefined ? currentPlan.maxEmployees : Number(maxEmployees);
  if (!Number.isInteger(seatLimit) || seatLimit < 1 || seatLimit > 10000) {
    throw new ApiError(400, 'Max seats must be an integer between 1 and 10,000.');
  }

  const perEmployeeRate = pricePerEmployeePkr === undefined
    ? currentPlan.pricePerEmployeePkr
    : Number(pricePerEmployeePkr);
  if (pricePerEmployeePkr !== undefined && (!Number.isFinite(perEmployeeRate) || perEmployeeRate < 0)) {
    throw new ApiError(400, 'Per-employee price must be a non-negative number.');
  }

  const monthlyRate = monthlyPricePkr === undefined
    ? (Number.isFinite(perEmployeeRate) ? perEmployeeRate * seatLimit : currentPlan.monthlyPricePkr)
    : Number(monthlyPricePkr);
  if (!Number.isFinite(monthlyRate) || monthlyRate < 0) {
    throw new ApiError(400, 'Monthly price must be a non-negative number.');
  }

  let modules = currentPlan.enabledModules;
  if (enabledModules !== undefined) {
    if (!Array.isArray(enabledModules)) {
      throw new ApiError(400, 'enabledModules must be an array.');
    }
    const invalidModules = enabledModules.filter((key) => !MODULE_KEYS.includes(key));
    if (invalidModules.length) {
      throw new ApiError(400, `Invalid module keys: ${invalidModules.join(', ')}`);
    }
    modules = [...new Set(enabledModules)];
  }

  const updatedCatalog = await saveSaasPlan(planKey, {
    maxEmployees: seatLimit,
    monthlyPricePkr: monthlyRate,
    pricePerEmployeePkr: Number.isFinite(perEmployeeRate) ? perEmployeeRate : undefined,
    enabledModules: modules,
  });

  await AuditLog.create({
    performedBy: req.user._id || req.user.id,
    action: 'UPDATE_CANONICAL_SAAS_PLAN',
    targetResource: 'SaaSPlan',
    details: {
      planKey,
      before: currentPlan,
      after: updatedCatalog[planKey],
    },
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });

  return res.status(200).json(
    new ApiResponse(200, { plans: updatedCatalog }, `${planKey} plan updated successfully.`)
  );
});

/**
 * @desc    Onboard a new company with initial Company Admin
 * @route   POST /api/v1/super-admin/companies
 */
export const createCompany = asyncHandler(async (req, res) => {
  const {
    name,
    slug,
    currency = 'PKR',
    timezone = 'Asia/Karachi',
    adminEmail,
    adminFirstName,
    adminLastName,
    subscriptionPlan = 'STARTER',
    subscriptionStatus = 'TRIAL',
    maxEmployees,
    enabledModules,
  } = req.body;

  if (!name || !slug || !adminEmail || !adminFirstName || !adminLastName) {
    throw new ApiError(400, 'Company details and admin contact info are required.');
  }

  const existingSlug = await Company.findOne({ slug: slug.toLowerCase() });
  if (existingSlug) {
    throw new ApiError(400, 'A company with this slug already exists.');
  }

  const existingUser = await User.findOne({ email: adminEmail.toLowerCase() });
  if (existingUser) {
    throw new ApiError(400, 'An account with this admin email already exists.');
  }

  const planCatalog = await getSaasPlanCatalog();
  const canonicalPlan = subscriptionPlan === 'GROWTH' ? 'BUSINESS_PRO' : subscriptionPlan;
  const resolvedPlan = ['STARTER', 'BUSINESS_PRO', 'ENTERPRISE', 'CUSTOM'].includes(canonicalPlan)
    ? canonicalPlan
    : 'STARTER';
  const planDefaults = planCatalog[resolvedPlan] || planCatalog.STARTER;
  const requestedSeatLimit = maxEmployees === undefined
    ? undefined
    : Number(maxEmployees);
  if (
    resolvedPlan === 'CUSTOM' &&
    (!Number.isInteger(requestedSeatLimit) || requestedSeatLimit < 1 || requestedSeatLimit > 10000)
  ) {
    throw new ApiError(400, 'Custom plans require between 1 and 10,000 employee seats.');
  }
  const seatLimit = resolvedPlan === 'CUSTOM'
    ? requestedSeatLimit
    : Number(maxEmployees) || planDefaults.maxEmployees;
  const companyPlanLabel = resolvedPlan === 'BUSINESS_PRO'
    ? 'Business Pro'
    : resolvedPlan === 'CUSTOM'
      ? 'Custom'
      : resolvedPlan;

  const systemStates = await systemConfig.getSetting('systemStates', {});
  const defaultTrialDays = Number(systemStates.defaultTrialDays);
  const trialDays = Number.isFinite(defaultTrialDays) && defaultTrialDays > 0 ? defaultTrialDays : 14;
  const resolvedStatus = ['TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED'].includes(subscriptionStatus)
    ? subscriptionStatus
    : 'TRIAL';

  const company = await Company.create({
    name,
    slug: slug.toLowerCase(),
    currency,
    timezone,
    defaultTimezone: timezone,
    country: 'PK',
    isActive: true,
    subscriptionPlan: resolvedPlan,
    subscriptionStatus: resolvedStatus,
    trialEndsAt: resolvedStatus === 'TRIAL' ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000) : null,
    maxEmployees: seatLimit,
    enabledModules: Array.isArray(enabledModules)
      ? ['CORE_HR', ...enabledModules.filter((key) => key !== 'CORE_HR')]
      : [...planDefaults.enabledModules],
    plan: companyPlanLabel,
    tier: companyPlanLabel,
    maxSeats: seatLimit,
    monthlyPricePkr: resolvedPlan === 'CUSTOM'
      ? getCustomMonthlyPricePkr(seatLimit)
      : planDefaults.monthlyPricePkr,
    onboardingCompleted: false,
    onboardingSteps: {
      profileConfigured: false,
      officeConfigured: false,
      departmentsConfigured: false,
      payrollConfigured: false,
      teamInvited: false,
    },
  });

  try {
    await initializeCompanyDefaults(company._id, {
      country: company.country || 'PK',
      currency: company.currency || currency,
      timezone: company.defaultTimezone || timezone,
      createdBy: req.user?._id || req.user?.id,
    });
    await autoSeedCompanyTaxPreset(company._id, company.country || 'PK', req.user?._id || req.user?.id, false);
  } catch (error) {
    await Company.deleteOne({ _id: company._id });
    throw new ApiError(500, `Company defaults could not be created: ${error.message}`);
  }

  const tempPassword = crypto.randomBytes(6).toString('hex') + 'A1!';

  const adminUser = await User.create({
    firstName: adminFirstName,
    lastName: adminLastName,
    email: adminEmail.toLowerCase(),
    password: tempPassword,
    role: 'COMPANY_ADMIN',
    companyId: company._id,
    isEmailVerified: true,
    mustChangePassword: true,
    status: 'active',
  });

  const adminEmployee = await Employee.create({
    companyId: company._id,
    userId: adminUser._id,
    firstName: adminUser.firstName,
    lastName: adminUser.lastName,
    email: adminUser.email,
    cnic: `SIGNUP-${company._id.toString()}`,
    employeeId: `ADMIN-${company._id.toString().slice(-8).toUpperCase()}`,
    designation: 'Company Administrator',
    dateOfJoining: new Date(),
    joiningDate: new Date(),
    employmentStatus: 'ACTIVE',
  });
  adminUser.employeeId = adminEmployee._id;
  await adminUser.save();
  const { ShiftTemplate } = await import('../models/shiftTemplate.model.js');
  const defaultShift = await ShiftTemplate.findOne({ companyId: company._id }).sort({ createdAt: 1 }).select('_id');
  if (defaultShift) {
    await Employee.updateOne({ _id: adminEmployee._id }, { $set: { shiftId: defaultShift._id } });
    await ShiftAssignment.create({
      companyId: company._id,
      employeeId: adminEmployee._id,
      shiftTemplateId: defaultShift._id,
      startDate: new Date(),
      endDate: null,
      status: 'ACTIVE',
      assignedBy: adminUser._id,
    });
  }
  await ensureEmployeeLeaveBalances(company._id, adminEmployee._id);

  await CustomRole.insertMany([
    { companyId: company._id, name: 'Starter Template: HR Operations', description: 'Manage employee directory, attendance, shifts, and leave approvals.', basedOnSystemRole: 'HR', permissions: ['employee.read', 'employee.create', 'attendance.read', 'leave.read', 'leave.approve_hr', 'company.read'], createdBy: adminUser._id, isSystemTemplate: true },
    { companyId: company._id, name: 'Starter Template: Payroll & Finance Officer', description: 'Execute monthly payroll and manage finance operations.', basedOnSystemRole: 'EMPLOYEE', permissions: ['payroll.read', 'payroll.run', 'finance.read_expense', 'finance.approve_expense'], createdBy: adminUser._id, isSystemTemplate: true },
    { companyId: company._id, name: 'Starter Template: Department Team Lead', description: 'Approve direct reports, assign rosters, and manage team tasks.', basedOnSystemRole: 'MANAGER', permissions: ['leave.view_team', 'leave.approve_manager', 'attendance.view_team', 'task.read', 'task.create'], createdBy: adminUser._id, isSystemTemplate: true },
    { companyId: company._id, name: 'Starter Template: Help Desk Support', description: 'Triage, assign, and resolve employee support tickets.', basedOnSystemRole: 'EMPLOYEE', permissions: ['helpdesk.read', 'helpdesk.update', 'helpdesk.comment'], createdBy: adminUser._id, isSystemTemplate: true },
  ]);

  const welcomeEmail = await sendEmail({
    to: adminUser.email,
    ...companyAdminWelcomeEmail({
      firstName: adminUser.firstName,
      companyName: company.name,
      email: adminUser.email,
      tempPassword,
    }),
  });

  await AuditLog.create({
    companyId: company._id,
    performedBy: req.user._id || req.user.id,
    action: 'TENANT_PROVISIONED',
    targetResource: 'Company',
    targetId: company._id,
    details: {
      adminEmail: adminUser.email,
      welcomeEmailSent: !!welcomeEmail?.success,
      subscriptionPlan: resolvedPlan,
    },
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });

  return res.status(201).json(
    new ApiResponse(
      201,
      {
        company,
        adminUser: {
          _id: adminUser._id,
          email: adminUser.email,
          role: adminUser.role,
          tempPassword,
          welcomeEmailSent: !!welcomeEmail?.success,
        },
      },
      welcomeEmail?.success
        ? 'Company and Company Admin created successfully.'
        : 'Company created, but the welcome email was not sent. Copy the temporary password now.'
    )
  );
});

/**
 * @desc    List all companies with employee counts
 * @route   GET /api/v1/super-admin/companies
 */
export const listCompanies = asyncHandler(async (req, res) => {
  const search = String(req.query.search || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const limitRaw = Number(req.query.limit);
  const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 0;
  const match = { slug: { $ne: 'system-root' } };
  if (search) {
    match.$or = [
      { name: new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
      { slug: new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
    ];
  }

  const expiredTrials = await Company.find({
    slug: { $ne: 'system-root' },
    subscriptionStatus: 'TRIAL',
    trialEndsAt: { $lte: new Date() },
  });
  for (const company of expiredTrials) {
    await expireCompanyTrialIfNeeded(company);
    if (company.isModified()) await company.save();
  }

  const pipeline = [
    { $match: match },
    {
      $lookup: {
        from: 'employees',
        let: { companyId: '$_id' },
        pipeline: [
          { $match: { $expr: { $eq: ['$companyId', '$$companyId'] } } },
          { $match: { employmentStatus: { $nin: ['TERMINATED', 'RESIGNED'] } } },
          { $count: 'count' },
        ],
        as: 'activeEmployeeCounts',
      },
    },
    {
      $lookup: {
        from: 'users',
        let: { companyId: '$_id' },
        pipeline: [
          { $match: { $expr: { $eq: ['$companyId', '$$companyId'] }, role: 'COMPANY_ADMIN' } },
          { $project: { email: 1, firstName: 1, lastName: 1 } },
          { $limit: 1 },
        ],
        as: 'admins',
      },
    },
    {
      $project: {
        name: 1,
        slug: 1,
        currency: 1,
        timezone: 1,
        defaultTimezone: 1,
        isActive: 1,
        createdAt: 1,
        subscriptionPlan: 1,
        subscriptionStatus: 1,
        trialEndsAt: 1,
        maxEmployees: 1,
        maxSeats: 1,
        enabledModules: 1,
        monthlyPricePkr: 1,
        renewsAt: 1,
        plan: 1,
        tier: 1,
        logo: 1,
        onboardingCompleted: 1,
        worksiteLocation: 1,
        adminEmail: { $ifNull: [{ $arrayElemAt: ['$admins.email', 0] }, ''] },
        employeeCount: {
          $ifNull: [{ $arrayElemAt: ['$activeEmployeeCounts.count', 0] }, 0],
        },
      },
    },
    { $sort: { createdAt: -1 } },
  ];

  const total = await Company.countDocuments(match);
  if (limit) {
    pipeline.push({ $skip: (page - 1) * limit }, { $limit: limit });
  }
  const companies = await Company.aggregate(pipeline);

  for (const company of companies) {
    Company.normalizeSaasEntitlements(company);
    const officeLat = company.worksiteLocation?.latitude;
    const officeLng = company.worksiteLocation?.longitude;
    company.officeConfigured = officeLat != null && officeLng != null
      && Number.isFinite(Number(officeLat)) && Number.isFinite(Number(officeLng));
    company.logoConfigured = !!company.logo;
    company.logo = displayLogoUrl(company, req);
    company.displayStatus = company.isActive === false
      ? 'SUSPENDED'
      : company.subscriptionStatus || 'ACTIVE';
  }

  return res.status(200).json(new ApiResponse(200, {
    companies,
    pagination: { total, page, limit: limit || total, pages: limit ? Math.ceil(total / limit) : 1 },
  }, 'Companies retrieved successfully.'));
});

/**
 * Update tenant subscription and module entitlements.
 * PATCH /api/v1/super-admin/companies/:companyId/entitlements
 */
export const updateCompanyEntitlements = asyncHandler(async (req, res) => {
  const { companyId } = req.params;
  const {
    subscriptionPlan,
    subscriptionStatus,
    maxEmployees,
    enabledModules,
    monthlyPricePkr,
    renewsAt,
  } = req.body;
  const planCatalog = await getSaasPlanCatalog();

  if (subscriptionPlan !== undefined) {
    if (!['STARTER', 'BUSINESS_PRO', 'ENTERPRISE', 'CUSTOM'].includes(subscriptionPlan)) {
      throw new ApiError(400, 'Choose a valid subscription plan.');
    }
  }

  if (subscriptionStatus !== undefined) {
    if (!['TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED'].includes(subscriptionStatus)) {
      throw new ApiError(400, 'Choose a valid subscription status.');
    }
  }

  let seatLimit;
  if (maxEmployees !== undefined) {
    seatLimit = Number(maxEmployees);
    if (!Number.isInteger(seatLimit) || seatLimit < 1 || seatLimit > 10000) {
      throw new ApiError(400, 'Max seats must be between 1 and 10,000.');
    }
  }

  let normalizedModules;
  if (enabledModules !== undefined) {
    if (!Array.isArray(enabledModules)) {
      throw new ApiError(400, 'enabledModules must be an array.');
    }
    const invalidModules = enabledModules.filter((key) => !MODULE_KEYS.includes(key));
    if (invalidModules.length > 0) {
      throw new ApiError(400, `Invalid module keys: ${invalidModules.join(', ')}`);
    }
    normalizedModules = [...new Set(enabledModules)];
  }

  let monthlyRate;
  if (monthlyPricePkr !== undefined) {
    monthlyRate = Number(monthlyPricePkr);
    if (!Number.isFinite(monthlyRate) || monthlyRate < 0) {
      throw new ApiError(400, 'Monthly price must be a non-negative number.');
    }
  }

  let renewalDate;
  if (renewsAt !== undefined) {
    renewalDate = renewsAt ? new Date(renewsAt) : null;
    if (renewalDate && Number.isNaN(renewalDate.getTime())) {
      throw new ApiError(400, 'Renewal date must be a valid date.');
    }
  }

  const session = await mongoose.startSession();
  let company;
  try {
    await session.withTransaction(async () => {
      company = await Company.findById(companyId).session(session);
      if (!company) throw new ApiError(404, 'Company not found.');

      if (subscriptionPlan !== undefined) {
        company.subscriptionPlan = subscriptionPlan;
        const preset = planCatalog[subscriptionPlan];
        if (preset) {
          company.maxEmployees = preset.maxEmployees;
          company.enabledModules = [...preset.enabledModules];
          company.monthlyPricePkr = preset.monthlyPricePkr;
        }
      }

      if (subscriptionStatus !== undefined) company.subscriptionStatus = subscriptionStatus;
      if (seatLimit !== undefined) {
        const activeEmployees = await Employee.countDocuments({
          companyId: company._id,
          employmentStatus: { $nin: ['TERMINATED', 'RESIGNED'] },
        }).session(session);
        if (seatLimit < activeEmployees) {
          throw new ApiError(400, `Seat limit cannot be lower than the current headcount (${activeEmployees}).`);
        }
        company.maxEmployees = seatLimit;
      }
      if (normalizedModules !== undefined) {
        company.enabledModules = normalizedModules;
      }
      if (monthlyRate !== undefined) company.monthlyPricePkr = monthlyRate;
      if (renewsAt !== undefined) company.renewsAt = renewalDate;

      const currentPreset = planCatalog[company.subscriptionPlan];
      const changedEntitlements = subscriptionPlan !== undefined ||
        seatLimit !== undefined ||
        normalizedModules !== undefined ||
        monthlyRate !== undefined;
      if (
        changedEntitlements &&
        currentPreset &&
        !matchesCanonicalPlanEntitlements(company, currentPreset)
      ) {
        company.subscriptionPlan = 'CUSTOM';
      }
      if (company.subscriptionPlan === 'CUSTOM') {
        company.monthlyPricePkr = getCustomMonthlyPricePkr(company.maxEmployees);
      }

      const companyPlanLabel = company.subscriptionPlan === 'BUSINESS_PRO'
        ? 'Business Pro'
        : company.subscriptionPlan === 'CUSTOM'
          ? 'Custom'
          : company.subscriptionPlan;
      company.plan = companyPlanLabel;
      company.tier = companyPlanLabel;
      company.maxSeats = company.maxEmployees;
      Company.normalizeSaasEntitlements(company);
      await company.save({ session });
      await AuditLog.create([{
        companyId: company._id,
        performedBy: req.user._id || req.user.id,
        action: 'UPDATE_TENANT_ENTITLEMENTS',
        targetResource: 'Company',
        targetId: company._id,
        details: {
          subscriptionPlan: company.subscriptionPlan,
          subscriptionStatus: company.subscriptionStatus,
          maxEmployees: company.maxEmployees,
          enabledModules: company.enabledModules,
          monthlyPricePkr: company.monthlyPricePkr,
          renewsAt: company.renewsAt,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      }], { session });
    });
  } finally {
    await session.endSession();
  }

  try {
    await redis.del(`tenant:${company._id}`);
  } catch (error) {
    console.error('[SuperAdmin] Failed to invalidate tenant cache:', error.message);
  }

  await emailCompanyAdmins(company._id, (user) => subscriptionUpdatedEmail({
    firstName: user.firstName,
    companyName: company.name,
    planLabel: planLabelFor(company.subscriptionPlan),
    subscriptionStatus: company.subscriptionStatus,
    maxEmployees: company.maxEmployees,
    renewsAt: company.renewsAt,
  }));

  return res.status(200).json(
    new ApiResponse(200, { company }, 'Tenant subscription entitlements updated successfully.')
  );
});

export const listSubscriptionRequests = asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'PENDING').toUpperCase();
  if (!['PENDING', 'APPROVED', 'REJECTED'].includes(status)) {
    throw new ApiError(400, 'Choose a valid request status.');
  }
  const requests = await SubscriptionRequest.find({ status })
    .populate('companyId', 'name slug subscriptionPlan subscriptionStatus maxEmployees enabledModules')
    .populate('requestedBy', 'firstName lastName email role')
    .populate('reviewedBy', 'firstName lastName email')
    .sort({ createdAt: -1 });
  return res.status(200).json(
    new ApiResponse(200, { requests }, 'Subscription requests retrieved successfully.')
  );
});

export const resolveSubscriptionRequest = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { action, customSeats, customModules = [], adminNote = '' } = req.body;
  if (!['APPROVE', 'REJECT'].includes(action)) {
    throw new ApiError(400, 'Action must be APPROVE or REJECT.');
  }
  if (!Array.isArray(customModules)) {
    throw new ApiError(400, 'customModules must be an array.');
  }
  const invalidModules = customModules.filter((key) => !MODULE_KEYS.includes(key));
  if (invalidModules.length > 0) {
    throw new ApiError(400, `Invalid module keys: ${invalidModules.join(', ')}`);
  }
  if (typeof adminNote !== 'string') {
    throw new ApiError(400, 'Admin note must be a string.');
  }
  const adminSeatLimit = customSeats === undefined || customSeats === null || customSeats === ''
    ? null
    : Number(customSeats);
  if (adminSeatLimit !== null && (!Number.isInteger(adminSeatLimit) || adminSeatLimit < 1 || adminSeatLimit > 10000)) {
    throw new ApiError(400, 'Custom seats must be between 1 and 10,000.');
  }
  const planCatalog = await getSaasPlanCatalog();

  const session = await mongoose.startSession();
  let resolvedRequest;
  let resolvedCompany;
  try {
    await session.withTransaction(async () => {
      resolvedRequest = await SubscriptionRequest.findOne({ _id: id, status: 'PENDING' }).session(session);
      if (!resolvedRequest) throw new ApiError(404, 'Pending subscription request not found.');

      const company = await Company.findById(resolvedRequest.companyId).session(session);
      if (!company) throw new ApiError(404, 'Target company not found.');
      resolvedCompany = company;

      if (action === 'APPROVE') {
        if (resolvedRequest.requestedPlan === 'CUSTOM_ADDON') {
          company.enabledModules = [
            ...new Set([
              ...(company.enabledModules || []),
              ...resolvedRequest.requestedModules,
              ...customModules,
            ]),
          ];
        } else {
          const config = planCatalog[resolvedRequest.requestedPlan];
          if (!config) throw new ApiError(400, 'Requested canonical plan is invalid.');
          company.subscriptionPlan = resolvedRequest.requestedPlan;
          company.maxEmployees = config.maxEmployees;
          company.enabledModules = [...config.enabledModules];
          company.monthlyPricePkr = config.monthlyPricePkr;
        }

        const approvedSeatLimit = adminSeatLimit ?? resolvedRequest.requestedSeats;
        if (approvedSeatLimit !== null && approvedSeatLimit !== undefined) {
          company.maxEmployees = approvedSeatLimit;
        }
        const selectedPreset = planCatalog[company.subscriptionPlan];
        if (
          resolvedRequest.requestedPlan !== 'CUSTOM_ADDON' &&
          selectedPreset &&
          !matchesCanonicalPlanEntitlements(company, selectedPreset)
        ) {
          company.subscriptionPlan = 'CUSTOM';
        }
        if (company.subscriptionPlan === 'CUSTOM') {
          company.monthlyPricePkr = getCustomMonthlyPricePkr(company.maxEmployees);
        }
        company.subscriptionStatus = 'ACTIVE';
        const companyPlanLabel = company.subscriptionPlan === 'BUSINESS_PRO'
          ? 'Business Pro'
          : company.subscriptionPlan === 'CUSTOM'
            ? 'Custom'
            : company.subscriptionPlan;
        company.plan = companyPlanLabel;
        company.tier = companyPlanLabel;
        company.maxSeats = company.maxEmployees;
        Company.normalizeSaasEntitlements(company);
        await company.save({ session });
      }

      resolvedRequest.status = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      resolvedRequest.reviewedBy = req.user._id || req.user.id;
      resolvedRequest.reviewedAt = new Date();
      resolvedRequest.adminNote = adminNote.trim();
      await resolvedRequest.save({ session });

      await AuditLog.create([{
        companyId: company._id,
        performedBy: req.user._id || req.user.id,
        action: 'RESOLVE_SUBSCRIPTION_REQUEST',
        targetResource: 'SubscriptionRequest',
        targetId: resolvedRequest._id,
        details: {
          action,
          subscriptionPlan: company.subscriptionPlan,
          maxEmployees: company.maxEmployees,
          enabledModules: company.enabledModules,
          adminNote: resolvedRequest.adminNote,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      }], { session });
    });
  } finally {
    await session.endSession();
  }

  try {
    await redis.del(`tenant:${resolvedRequest.companyId}`);
  } catch (error) {
    console.error('[SuperAdmin] Failed to invalidate tenant cache:', error.message);
  }

  await emailCompanyAdmins(
    resolvedRequest.companyId,
    (user) => subscriptionDecisionEmail({
      firstName: user.firstName,
      companyName: resolvedCompany.name,
      approved: action === 'APPROVE',
      requestedPlan: planLabelFor(resolvedRequest.requestedPlan),
      planLabel: planLabelFor(resolvedCompany.subscriptionPlan),
      maxEmployees: resolvedCompany.maxEmployees,
      adminNote: resolvedRequest.adminNote,
    }),
    { extraUserId: resolvedRequest.requestedBy }
  );

  return res.status(200).json(
    new ApiResponse(200, resolvedRequest, `Subscription request ${action === 'APPROVE' ? 'approved' : 'rejected'} successfully.`)
  );
});

/**
 * @desc    Deactivate or Toggle Company Status
 * @route   PATCH /api/v1/super-admin/companies/:id/status
 */
export const toggleCompanyStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { isActive } = req.body;

  if (typeof isActive !== 'boolean') {
    throw new ApiError(400, 'isActive boolean flag is required.');
  }

  // strict: false lagane se Mongoose field ko discard nahi karega
  const company = await Company.findByIdAndUpdate(
    id,
    {
      $set: {
        isActive: isActive,
        status: isActive ? 'ACTIVE' : 'SUSPENDED',
      },
    },
    { 
      returnDocument: 'after', 
      strict: false // 👈 Crucial: Disables schema stripping
    }
  );

  if (!company) {
    throw new ApiError(404, 'Company not found.');
  }

  await AuditLog.create({
    companyId: company._id,
    performedBy: req.user._id || req.user.id,
    action: isActive ? 'TENANT_ACTIVATED' : 'COMPANY_SUSPENDED',
    targetResource: 'Company',
    targetId: company._id,
    details: { isActive },
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });

  return res.status(200).json(
    new ApiResponse(
      200,
      { company },
      `Company successfully ${isActive ? 'activated' : 'deactivated'}.`
    )
  );
});

/**
 * @desc    Support Impersonation - View Company Data Read-Only
 * @route   POST /api/v1/super-admin/companies/:id/impersonate
 */
/**
 * @desc    Support Impersonation - View Company Data Read-Only
 * @route   POST /api/v1/super-admin/companies/:id/impersonate
 */
export const impersonateCompany = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const reason = req.body?.reason || req.query?.reason;

  if (!reason || typeof reason !== 'string' || reason.trim().length < 10) {
    throw new ApiError(
      400,
      'A mandatory free-text reason (at least 10 characters) is required for impersonation.'
    );
  }

  const targetCompany = await Company.findById(id);
  if (!targetCompany) {
    throw new ApiError(404, 'Target company not found.');
  }

  await AuditLog.create({
    companyId: targetCompany._id,
    performedBy: req.user._id,
    action: 'IMPERSONATION_STARTED',
    targetResource: 'Company',
    targetId: targetCompany._id,
    details: { reason: reason.trim(), targetCompanyName: targetCompany.name },
    ipAddress: req.ip,
    userAgent: req.get('User-Agent'),
  });

  // 1. Audit Log Entry
  await AccessLog.logAttempt({
    companyId: targetCompany._id,
    userId: req.user._id,
    permission: 'superadmin.impersonate',
    allowed: true,
    resourceType: 'other',
    resourceId: targetCompany._id,
    ipAddress: req.ip,
    userAgent: req.get('User-Agent'),
    metadata: {
      action: 'IMPERSONATE_COMPANY',
      reason: reason.trim(),
      superAdminEmail: req.user.email,
      targetCompanyName: targetCompany.name,
    },
  });

  // 2. Generate Read-Only Impersonation Token
  const impersonationToken = jwt.sign(
    {
      _id: req.user._id,
      email: req.user.email,
      role: 'SUPER_ADMIN',
      companyId: targetCompany._id,
      isImpersonating: true,
      isReadOnly: true,
      tokenType: TOKEN_TYPES.ACCESS,
      impersonatedCompanyId: targetCompany._id,
      impersonatedCompanyName: targetCompany.name,
    },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: '2h' }
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        impersonationToken,
        targetCompany: {
          id: targetCompany._id,
          name: targetCompany.name,
          slug: targetCompany.slug,
        },
      },
      `Impersonation session granted for ${targetCompany.name}.`
    )
  );
});