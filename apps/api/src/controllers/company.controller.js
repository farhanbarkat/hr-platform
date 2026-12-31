import mongoose from 'mongoose';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { autoSeedCompanyTaxPreset } from '../services/taxCalculation.service.js';
import redis from '../db/redis.js';
import { initializeCompanyDefaults } from '../services/companyBootstrap.service.js';
import { getCompanyReadiness } from '../services/companyReadiness.service.js';
import { Employee } from '../models/employee.model.js';
import { MODULE_KEYS } from '../constants/modules.js';
import { Department } from '../models/department.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { User } from '../models/user.model.js';
import { assertSeatsAvailable, provisionTeamMember } from '../services/teamMember.service.js';
import { SubscriptionRequest } from '../models/subscriptionRequest.model.js';
import { getSaasPlanCatalog } from '../services/saasPlanCatalog.service.js';
import { expireCompanyTrialIfNeeded } from '../services/trialExpiry.service.js';
import { LeaveType } from '../models/leaveType.model.js';
import { applyAllotmentChange } from '../services/leaveBalance.service.js';
import { companyTodayIso } from '../utils/companyCalendar.js';
import { shiftDurationMinutes } from '../services/attendanceScheduleConfig.js';
import { displayLogoUrl } from '../services/companyBrand.service.js';
import { PlatformSupportTicket } from '../models/platformSupportTicket.model.js';

const parseCoordinate = (value, min, max, label) => {
  if (value === '' || value === null || value === undefined) {
    throw new ApiError(400, `${label} is required.`);
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new ApiError(400, `${label} must be between ${min} and ${max}.`);
  }
  return number;
};

async function syncOperatingRules(company, previous, settings) {
  if (!settings || typeof settings !== 'object') return;
  const companyId = company._id;

  // Company weekly offs are the organization default for employees with no shift.
  // Shift templates keep their own weekly offs, including templates that happened
  // to match the previous company weekend.

  // Company standard hours are the organization default and the fallback for
  // employees with no assigned shift. They must not rewrite existing shift templates.

  const quotas = settings.leavePolicyDefaults;
  if (quotas) {
    const year = Number(companyTodayIso(company).slice(0, 4));
    const map = { ANNUAL: quotas.annualQuota, CASUAL: quotas.casualQuota, SICK: quotas.sickQuota };
    for (const [code, quota] of Object.entries(map)) {
      if (quota == null || !Number.isFinite(Number(quota))) continue;
      const leaveType = await LeaveType.findOne({ companyId, code });
      if (!leaveType) continue;
      const previousAllotment = leaveType.defaultAllotment;
      leaveType.defaultAllotment = Number(quota);
      await leaveType.save();
      await applyAllotmentChange(leaveType, previousAllotment, year);
    }
  }
}

export const getCompanySubscription = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const company = await Company.findById(companyId).select(
    'name plan tier subscriptionPlan subscriptionStatus trialEndsAt maxEmployees maxSeats enabledModules monthlyPricePkr renewsAt'
  );
  if (!company) throw new ApiError(404, 'Company not found.');
  Company.normalizeSaasEntitlements(company);
  const { expired: trialExpired } = await expireCompanyTrialIfNeeded(company);
  if (company.isModified()) await company.save();

  const activeEmployees = await Employee.countDocuments({
    companyId,
    employmentStatus: { $nin: ['TERMINATED', 'RESIGNED'] },
  });
  const trialDaysRemaining = company.trialEndsAt
    ? Math.max(0, Math.ceil((new Date(company.trialEndsAt).getTime() - Date.now()) / 86400000))
    : 0;
  const pendingRequest = await SubscriptionRequest.findOne({
    companyId,
    status: 'PENDING',
  }).populate('requestedBy', 'firstName lastName email').sort({ createdAt: -1 });
  const planConfig = await getSaasPlanCatalog();
  const planPresets = Object.fromEntries(
    Object.entries(planConfig).map(([plan, config]) => [plan, config.enabledModules])
  );

  return res.status(200).json(
    new ApiResponse(200, {
      company,
      activeEmployees,
      maxEmployees: company.maxEmployees,
      trialDaysRemaining,
      trialExpired,
      trialExpiredNotice: trialExpired
        ? 'Your free trial has ended. The workspace is paused until Super Admin activates a paid plan.'
        : null,
      planPresets,
      planConfig,
      moduleKeys: MODULE_KEYS,
      pendingRequest,
    }, 'Company subscription retrieved successfully.')
  );
});

export const requestSubscriptionUpgrade = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const {
    requestedPlan,
    requestedModules = [],
    requestedSeats,
    note = '',
  } = req.body;
  if (!['STARTER', 'BUSINESS_PRO', 'ENTERPRISE', 'CUSTOM_ADDON'].includes(requestedPlan)) {
    throw new ApiError(400, 'Choose a valid plan.');
  }
  if (!Array.isArray(requestedModules)) {
    throw new ApiError(400, 'requestedModules must be an array.');
  }
  const invalidModules = requestedModules.filter((key) => !MODULE_KEYS.includes(key));
  if (invalidModules.length > 0) {
    throw new ApiError(400, `Invalid requested module keys: ${invalidModules.join(', ')}`);
  }
  const normalizedSeats = requestedSeats === undefined || requestedSeats === null || requestedSeats === ''
    ? null
    : Number(requestedSeats);
  if (normalizedSeats !== null && (!Number.isInteger(normalizedSeats) || normalizedSeats < 1 || normalizedSeats > 10000)) {
    throw new ApiError(400, 'Requested seats must be between 1 and 10,000.');
  }
  if (typeof note !== 'string') {
    throw new ApiError(400, 'Request note must be a string.');
  }

  const company = await Company.findById(companyId);
  if (!company) throw new ApiError(404, 'Company not found.');
  Company.normalizeSaasEntitlements(company);
  if (company.isModified()) await company.save();

  const duplicate = await SubscriptionRequest.findOne({
    companyId,
    status: 'PENDING',
    requestedPlan,
  });
  if (duplicate) {
    throw new ApiError(409, 'A pending request for this plan already exists.');
  }

  let subscriptionRequest;
  try {
    subscriptionRequest = await SubscriptionRequest.create({
      companyId,
      requestedBy: req.user._id || req.user.id,
      currentPlan: company.subscriptionPlan,
      requestedPlan,
      requestedModules: [...new Set(requestedModules)],
      requestedSeats: normalizedSeats,
      note: note.trim(),
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, 'A pending request for this plan already exists.');
    }
    throw error;
  }

  return res.status(202).json(
    new ApiResponse(202, subscriptionRequest, 'Subscription upgrade request submitted for billing review.')
  );
});

export const saveOnboardingStep = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const company = await Company.findById(companyId);
  if (!company) throw new ApiError(404, 'Company not found.');

  const { step } = req.body;
  if (!['profile', 'office', 'departments', 'invites'].includes(step)) {
    throw new ApiError(400, 'This setup step is not valid. Refresh and continue from the current step.');
  }

  if (step === 'profile') {
    if (req.body.logo !== undefined) company.logo = String(req.body.logo).trim();
    if (req.body.currency) company.currency = String(req.body.currency).toUpperCase();
    if (req.body.timezone) {
      company.timezone = String(req.body.timezone).trim();
      company.defaultTimezone = company.timezone;
    }
    if (req.body.payCycleDay !== undefined) {
      const payCycleDay = Number(req.body.payCycleDay);
      if (!Number.isInteger(payCycleDay) || payCycleDay < 1 || payCycleDay > 31) {
        throw new ApiError(400, 'Pay cycle day must be between 1 and 31.');
      }
      company.payCycleDay = payCycleDay;
    }
    company.onboardingSteps.profileConfigured = true;
  }

  if (step === 'office') {
    const { name, address, latitude, longitude, geofenceRadiusMeters } = req.body;
    if (!name?.trim() || !address?.trim()) {
      throw new ApiError(400, 'Office name, address, latitude, and longitude are required.');
    }
    const lat = parseCoordinate(latitude, -90, 90, 'Office latitude');
    const lng = parseCoordinate(longitude, -180, 180, 'Office longitude');
    company.worksiteLocation = {
      name: name.trim(),
      address: address.trim(),
      latitude: lat,
      longitude: lng,
    };
    if (geofenceRadiusMeters !== undefined) {
      const radius = Number(geofenceRadiusMeters);
      if (!Number.isInteger(radius) || radius < 50 || radius > 500) {
        throw new ApiError(400, 'Geofence radius must be between 50m and 500m.');
      }
      company.allowedRadiusMeters = radius;
    }
    company.onboardingSteps.officeConfigured = true;
  }

  if (step === 'departments') {
    const departments = Array.isArray(req.body.departments) ? req.body.departments : [];
    const cleanDepartments = [...new Set(departments.map((item) => String(item).trim()).filter(Boolean))];
    if (cleanDepartments.length > 0) {
      const docs = cleanDepartments.map((departmentName) => ({
        companyId,
        name: departmentName,
        code: departmentName.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20),
      }));
      for (const doc of docs) {
        await Department.updateOne(
          { companyId, code: doc.code },
          { $set: doc },
          { upsert: true }
        );
      }
    }
    if (req.body.shiftStart && req.body.shiftEnd) {
      await ShiftTemplate.updateOne(
        { companyId, name: 'General Office Shift' },
        { $set: { startTime: req.body.shiftStart, endTime: req.body.shiftEnd } },
        { upsert: false }
      );
    }
    company.onboardingSteps.departmentsConfigured = true;
  }

  if (step === 'invites') {
    // Every invite creates a linked User + Employee so the member shows up in
    // the directory, attendance and payroll (previously only a User was made).
    const invites = (Array.isArray(req.body.invites) ? req.body.invites : [])
      .filter((invite) => String(invite?.email || '').trim());
    if (invites.length) await assertSeatsAvailable(companyId, invites.length);
    for (const invite of invites) {
      const normalizedEmail = String(invite.email || '').trim().toLowerCase();
      if (await User.exists({ email: normalizedEmail })) continue;
      await provisionTeamMember({
        companyId,
        invitedBy: req.user._id,
        email: normalizedEmail,
        role: invite.role,
        departmentId: invite.departmentId || null,
        designation: invite.designation,
        skipSeatCheck: true,
      });
    }
    company.onboardingSteps.teamInvited = true;
  }

  await company.save();
  return res.status(200).json(
    new ApiResponse(200, { company }, `Onboarding step '${step}' saved successfully.`)
  );
});

/**
 * @desc    Create a new Company (Tenant)
 * @route   POST /api/v1/companies
 * @access  Super-Admin / Admin
 */
export const createCompany = asyncHandler(async (req, res) => {
  if (String(req.user?.role || '').toUpperCase() !== 'SUPER_ADMIN') {
    throw new ApiError(403, 'Only Super Admin can create a company from this endpoint.');
  }
  const { name, slug, country, currency, defaultTimezone, settings } = req.body;

  if (!name || !slug) {
    throw new ApiError(400, 'Company name and unique slug are required.');
  }

  const existingCompany = await Company.findOne({ slug: slug.toLowerCase() });
  if (existingCompany) {
    throw new ApiError(409, 'Company slug already exists.');
  }

  const companyCountry = country ? country.toUpperCase() : 'PK';

  const company = await Company.create({
    name,
    slug: slug.toLowerCase(),
    country: companyCountry,
    currency: currency || 'PKR',
    defaultTimezone: defaultTimezone || 'Asia/Karachi',
    settings: settings || {},
  });

  await initializeCompanyDefaults(company._id, {
    country: companyCountry,
    currency: currency || 'PKR',
    timezone: defaultTimezone || 'Asia/Karachi',
    createdBy: req.user?._id || req.user?.id,
  });

  if (company.country) {
    try {
      await autoSeedCompanyTaxPreset(company._id, company.country, req.user?._id, false);
    } catch (taxErr) {
      console.error('[Tax AutoSeed Warning]:', taxErr.message);
    }
  }

  return res
    .status(201)
    .json(new ApiResponse(201, company, 'Company registered successfully.'));
});

export const getCompanyReadinessStatus = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  if (!companyId) throw new ApiError(400, 'Company ID not found in session context.');

  const year = Number(req.query.year);
  const month = Number(req.query.month);
  const periodEnd =
    year && month
      ? new Date(Date.UTC(year, month, 0, 23, 59, 59, 999))
      : new Date();
  const readiness = await getCompanyReadiness(companyId, periodEnd);
  return res.status(200).json(new ApiResponse(200, readiness, 'Company readiness checked.'));
});

/**
 * @desc    Get Current Tenant Information
 * @route   GET /api/v1/companies/me
 * @access  Authenticated Users
 */
export const getCurrentCompany = asyncHandler(async (req, res) => {
  // Safe Company ID fallback extraction
  const rawId = req.companyId || req.user?.companyId || req.user?.company?._id || req.user?.company;

  if (!rawId) {
    throw new ApiError(403, 'Tenant context missing in current session.');
  }

  const companyId = String(rawId);
  const company = await Company.findById(companyId);
  if (!company) {
    throw new ApiError(404, 'Company record not found.');
  }
  company.normalizeSaasEntitlements();
  if (company.isModified()) await company.save();

  const { overlayCompanyWithPolicy } = await import('../services/companyPolicy.service.js');
  const payload = await overlayCompanyWithPolicy(company, { createIfMissing: true });
  payload.logo = displayLogoUrl(company, req);
  const officeLat = company.worksiteLocation?.latitude;
  const officeLng = company.worksiteLocation?.longitude;
  payload.officeConfigured = officeLat !== null && officeLat !== undefined && officeLng !== null && officeLng !== undefined
    && Number.isFinite(Number(officeLat)) && Number.isFinite(Number(officeLng));
  return res
    .status(200)
    .json(new ApiResponse(200, payload, 'Company details fetched from DB.'));
});

/**
 * @desc    Update Company Settings
 * @route   PUT /api/v1/companies/settings
 * @access  Admin
 */
export const updateCompanySettings = asyncHandler(async (req, res) => {
  const rawId = req.companyId || req.user?.companyId || req.user?.company?._id || req.user?.company;

  if (!rawId) {
    throw new ApiError(400, 'Company ID not found in session context.');
  }

  const companyId = String(rawId);
  const {
    settings,
    name,
    currency,
    defaultTimezone,
    worksiteLocation,
    allowedRadiusMeters,
    worksites,
  } = req.body;

  const updateFields = {};

  if (name) updateFields.name = name;
  if (currency) updateFields.currency = currency;
  if (defaultTimezone) {
    updateFields.defaultTimezone = defaultTimezone;
    updateFields.timezone = defaultTimezone;
  }

  if (worksiteLocation !== undefined) {
    if (!worksiteLocation || typeof worksiteLocation !== 'object') {
      throw new ApiError(400, 'Worksite location must be an object.');
    }

    const { latitude, longitude, address } = worksiteLocation;
    const latitudeNumber = parseCoordinate(latitude, -90, 90, 'Worksite latitude');
    const longitudeNumber = parseCoordinate(longitude, -180, 180, 'Worksite longitude');

    if (typeof address !== 'string' || !address.trim()) {
      throw new ApiError(400, 'Worksite address is required.');
    }

    updateFields['worksiteLocation.latitude'] = latitudeNumber;
    updateFields['worksiteLocation.longitude'] = longitudeNumber;
    updateFields['worksiteLocation.address'] = address.trim();
    updateFields['worksiteLocation.name'] = String(worksiteLocation.name || 'Main Office').trim() || 'Main Office';
    updateFields['onboardingSteps.officeConfigured'] = true;
  }

  if (worksites !== undefined) {
    if (!Array.isArray(worksites)) throw new ApiError(400, 'Worksites must be a list.');
    updateFields.worksites = worksites.map((site) => {
      if (!site?.name || !String(site.name).trim()) throw new ApiError(400, 'Each worksite needs a name.');
      const latitude = parseCoordinate(site.latitude, -90, 90, 'Worksite latitude');
      const longitude = parseCoordinate(site.longitude, -180, 180, 'Worksite longitude');
      return {
        ...(site._id ? { _id: site._id } : {}),
        name: String(site.name).trim(),
        address: String(site.address || '').trim(),
        latitude,
        longitude,
        allowedRadiusMeters: (() => {
          if (site.allowedRadiusMeters === undefined || site.allowedRadiusMeters === null || site.allowedRadiusMeters === '') return 150;
          const radius = Number(site.allowedRadiusMeters);
          if (!Number.isFinite(radius) || radius < 1 || radius > 100000) {
            throw new ApiError(400, 'Each worksite radius must be between 1 and 100000 meters.');
          }
          return radius;
        })(),
      };
    });
  }

  if (allowedRadiusMeters !== undefined) {
    const radius = Number(allowedRadiusMeters);
    if (!Number.isFinite(radius) || radius < 1 || radius > 100000) {
      throw new ApiError(400, 'Allowed geofence radius must be between 1 and 100000 meters.');
    }
    updateFields.allowedRadiusMeters = radius;
  }

  // Support comprehensive settings payload without wiping existing keys
  if (settings && typeof settings === 'object') {
    if (settings.weeklyOffDays !== undefined &&
      (!Array.isArray(settings.weeklyOffDays) ||
        settings.weeklyOffDays.some((day) => !Number.isInteger(Number(day)) || Number(day) < 0 || Number(day) > 6))) {
      throw new ApiError(400, 'Weekly off days must be weekday numbers from 0 (Sunday) to 6 (Saturday).');
    }
    if (Array.isArray(settings.weeklyOffDays)) {
      const dayCodes = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
      const offDays = [...new Set(settings.weeklyOffDays.map(Number))].sort((left, right) => left - right);
      const workingDays = Math.max(1, 7 - offDays.length);
      settings.weeklyOffDays = offDays;
      settings.weeklyOff = offDays.map((day) => dayCodes[day]);
      settings.workingDaysPerMonth = Math.max(1, Math.round(workingDays * 4.33));
      settings.deductionDivisor = settings.workingDaysPerMonth;
    }
    if (settings.unpaidLeaveFixedFine !== undefined &&
      (!Number.isFinite(Number(settings.unpaidLeaveFixedFine)) || Number(settings.unpaidLeaveFixedFine) < 0)) {
      throw new ApiError(400, 'Fixed unpaid leave fine must be a non-negative number.');
    }
    const nextStart = settings.workingHours?.start || settings.attendance?.shiftStart;
    const nextEnd = settings.workingHours?.end || settings.attendance?.shiftEnd;
    const duration = shiftDurationMinutes(nextStart, nextEnd);
    if (duration) {
      settings.workingHoursPerDay = Number((duration / 60).toFixed(2));
      if (settings.attendance && typeof settings.attendance === 'object') {
        settings.attendance.standardShiftMinutes = duration;
      }
    }
    for (const [sectionKey, sectionVal] of Object.entries(settings)) {
      if (typeof sectionVal === 'object' && sectionVal !== null) {
        for (const [subKey, subVal] of Object.entries(sectionVal)) {
          updateFields[`settings.${sectionKey}.${subKey}`] = subVal;
        }
      } else {
        updateFields[`settings.${sectionKey}`] = sectionVal;
      }
    }
  }

  const redisQueuePrefix = settings?.attendance?.redisQueuePrefix;
  if (redisQueuePrefix !== undefined) {
    if (typeof redisQueuePrefix !== 'string' || !/^[a-zA-Z0-9:_-]{1,100}$/.test(redisQueuePrefix)) {
      throw new ApiError(400, 'Attendance Redis queue prefix may contain only letters, numbers, :, _, and -.');
    }
    updateFields['settings.attendance.redisQueuePrefix'] = redisQueuePrefix;
  }

  const previous = await Company.findById(companyId).lean();
  const company = await Company.findByIdAndUpdate(
    companyId,
    { $set: updateFields },
    { new: true, runValidators: true }
  );

  if (!company) {
    throw new ApiError(404, 'Company not found.');
  }

  await syncOperatingRules(company, previous, settings);

  if (worksites !== undefined) {
    const remainingIds = (company.worksites || []).map((site) => site._id).filter(Boolean);
    await Employee.updateMany(
      { companyId, worksiteId: { $nin: remainingIds } },
      { $set: { worksiteId: null } }
    );
  }

  const {
    ensureCompanyPolicy,
    policyPatchFromSettings,
    updateActivePolicy,
    syncPolicyToCompanySettings,
    overlayCompanyWithPolicy,
  } = await import('../services/companyPolicy.service.js');
  const policy = await ensureCompanyPolicy(companyId);
  const policyPatch = policyPatchFromSettings(settings || {});
  if (policyPatch.leavePolicyDefaults) {
    policyPatch.leaveBuckets = (policy.leaveBuckets || []).map((bucket) => {
      const code = String(bucket.code || '').toUpperCase();
      if (code === 'ANNUAL') return { ...bucket.toObject?.() || bucket, annualQuota: Number(policyPatch.leavePolicyDefaults.annualQuota ?? bucket.annualQuota) };
      if (code === 'CASUAL') return { ...bucket.toObject?.() || bucket, annualQuota: Number(policyPatch.leavePolicyDefaults.casualQuota ?? bucket.annualQuota) };
      if (code === 'SICK') return { ...bucket.toObject?.() || bucket, annualQuota: Number(policyPatch.leavePolicyDefaults.sickQuota ?? bucket.annualQuota) };
      return bucket.toObject?.() || bucket;
    });
    delete policyPatch.leavePolicyDefaults;
  }
  if (Object.keys(policyPatch).length) {
    const updatedPolicy = await updateActivePolicy(companyId, policyPatch, req.user?._id || req.user?.id);
    const { writeAuditLog } = await import('../services/auditMeta.service.js');
    await writeAuditLog({
      companyId,
      actor: req.user,
      action: 'COMPANY_POLICY_UPDATED',
      targetResource: 'CompanyPolicy',
      targetId: updatedPolicy?._id,
      reason: req.body?.reason || 'Company settings synced to policy',
      details: { version: updatedPolicy?.version, source: 'company.settings' },
    });
  } else {
    await syncPolicyToCompanySettings(companyId, policy);
  }

  const refreshed = await Company.findById(companyId);
  const payload = await overlayCompanyWithPolicy(refreshed || company);
  payload.logo = displayLogoUrl(refreshed || company, req);
  try {
    await redis.del(`tenant:${companyId}`);
  } catch (cacheDelErr) {
    console.warn('[Redis Del Error]:', cacheDelErr.message);
  }
  return res.status(200).json(
    new ApiResponse(200, payload, 'Company settings updated successfully.')
  );
});

const nextSupportTicketNumber = async () => {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const ticketNumber = `PLT-${stamp}-${Math.floor(1000 + Math.random() * 9000)}`;
    if (!(await PlatformSupportTicket.exists({ ticketNumber }))) return ticketNumber;
  }
  return `PLT-${Date.now()}`;
};

/** Company admin opens a platform support ticket for Super Admin. */
export const createPlatformSupportTicket = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const subject = String(req.body?.subject || '').trim();
  const description = String(req.body?.description || '').trim();
  const category = String(req.body?.category || 'TECHNICAL').toUpperCase();
  const priority = String(req.body?.priority || 'MEDIUM').toUpperCase();
  if (subject.length < 4) throw new ApiError(400, 'Subject must be at least 4 characters.');
  if (description.length < 10) throw new ApiError(400, 'Describe the issue in at least 10 characters.');
  if (!['BILLING', 'TECHNICAL', 'FEATURE_REQUEST', 'ACCOUNT', 'OTHER'].includes(category)) {
    throw new ApiError(400, 'Choose a valid support category.');
  }
  if (!['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(priority)) {
    throw new ApiError(400, 'Choose a valid support priority.');
  }

  const ticket = await PlatformSupportTicket.create({
    ticketNumber: await nextSupportTicketNumber(),
    companyId,
    createdBy: req.user._id || req.user.id,
    subject,
    description,
    category,
    priority,
  });

  return res.status(201).json(new ApiResponse(201, ticket, 'Support ticket sent to OpsDeck.'));
});
