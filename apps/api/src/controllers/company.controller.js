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

async function syncOperatingRules(company, previous, settings) {
  if (!settings || typeof settings !== 'object') return;
  const companyId = company._id;
  const prevSettings = previous?.settings || {};
  const nextSettings = company.settings || {};

  if (Array.isArray(settings.weeklyOffDays)) {
    await ShiftTemplate.updateMany(
      { companyId, isActive: true },
      { $set: { weeklyOffDays: settings.weeklyOffDays } }
    );
  }

  const prevStart = prevSettings.attendance?.shiftStart || prevSettings.workingHours?.start;
  const prevEnd = prevSettings.attendance?.shiftEnd || prevSettings.workingHours?.end;
  const nextStart = nextSettings.attendance?.shiftStart || nextSettings.workingHours?.start;
  const nextEnd = nextSettings.attendance?.shiftEnd || nextSettings.workingHours?.end;
  const grace = nextSettings.gracePeriodMinutes ?? nextSettings.attendance?.gracePeriodMinutes;
  if (nextStart && nextEnd && prevStart && prevEnd) {
    await ShiftTemplate.updateMany(
      { companyId, isActive: true, startTime: prevStart, endTime: prevEnd },
      { $set: { startTime: nextStart, endTime: nextEnd, ...(grace != null ? { gracePeriodOverride: Number(grace) } : {}) } }
    );
  }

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
    throw new ApiError(400, 'Invalid requested plan.');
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
    throw new ApiError(400, 'Invalid onboarding step.');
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
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!name?.trim() || !address?.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new ApiError(400, 'Office name, address, latitude, and longitude are required.');
    }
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

  return res
    .status(200)
    .json(new ApiResponse(200, company.toObject(), 'Company details fetched from DB.'));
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
    const latitudeNumber = Number(latitude);
    const longitudeNumber = Number(longitude);

    if (!Number.isFinite(latitudeNumber) || latitudeNumber < -90 || latitudeNumber > 90) {
      throw new ApiError(400, 'Worksite latitude must be between -90 and 90.');
    }

    if (!Number.isFinite(longitudeNumber) || longitudeNumber < -180 || longitudeNumber > 180) {
      throw new ApiError(400, 'Worksite longitude must be between -180 and 180.');
    }

    if (typeof address !== 'string' || !address.trim()) {
      throw new ApiError(400, 'Worksite address is required.');
    }

    updateFields['worksiteLocation.latitude'] = latitudeNumber;
    updateFields['worksiteLocation.longitude'] = longitudeNumber;
    updateFields['worksiteLocation.address'] = address.trim();
  }

  if (worksites !== undefined) {
    if (!Array.isArray(worksites)) throw new ApiError(400, 'Worksites must be a list.');
    updateFields.worksites = worksites.map((site) => {
      const latitude = Number(site.latitude);
      const longitude = Number(site.longitude);
      if (!site?.name || !String(site.name).trim()) throw new ApiError(400, 'Each worksite needs a name.');
      if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) throw new ApiError(400, 'Worksite latitude must be between -90 and 90.');
      if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) throw new ApiError(400, 'Worksite longitude must be between -180 and 180.');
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
    if (settings.unpaidLeaveFixedFine !== undefined &&
      (!Number.isFinite(Number(settings.unpaidLeaveFixedFine)) || Number(settings.unpaidLeaveFixedFine) < 0)) {
      throw new ApiError(400, 'Fixed unpaid leave fine must be a non-negative number.');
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

  // FIX 2: Invalidate stale Redis cache on mutation
  try {
    await redis.del(`tenant:${companyId}`);
  } catch (cacheDelErr) {
    console.warn('[Redis Del Error]:', cacheDelErr.message);
  }

  return res.status(200).json(
    new ApiResponse(200, company, 'Company settings updated successfully.')
  );
});
