import mongoose from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { Company } from '../models/company.model.js';
import { Department } from '../models/department.model.js';
import { Employee } from '../models/employee.model.js';
import { SalaryType } from '../models/salaryType.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { TaxSlab } from '../models/taxSlab.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getCompanyLogoExtension } from '../utils/companyLogo.js';
import { deleteUploadedFile, uploadCertificateFile } from '../services/storage.service.js';
import { autoSeedCompanyTaxPreset } from '../services/taxCalculation.service.js';
import { assertSeatsAvailable, provisionTeamMember } from '../services/teamMember.service.js';
import { displayLogoUrl } from '../services/companyBrand.service.js';
import { seedDefaultLeaveTypes, applyAllotmentChange } from '../services/leaveBalance.service.js';
import { LeaveType } from '../models/leaveType.model.js';
import redis from '../db/redis.js';

const DAY_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const WIZARD_ROLES = ['HR', 'MANAGER', 'HELPDESK', 'EMPLOYEE'];

const companyIdOf = (req) => req.companyId || req.user?.companyId;
const officeHasCoordinates = (company) => {
  const latitude = company?.worksiteLocation?.latitude;
  const longitude = company?.worksiteLocation?.longitude;
  return latitude !== null && latitude !== undefined && longitude !== null && longitude !== undefined
    && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude));
};
const holidayIso = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};
const parseHolidays = (list) => {
  if (!Array.isArray(list)) return [];
  const unique = [...new Set(list.map((item) => String(item || '').trim()).filter(Boolean))];
  return unique.map((item) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item)) {
      throw new ApiError(400, `Holiday "${item}" must be a date like 2026-12-25.`);
    }
    return new Date(`${item}T00:00:00.000Z`);
  });
};
const quotaValue = (value, fallback) => {
  const amount = value === undefined || value === null || value === '' ? fallback : Number(value);
  if (!Number.isInteger(amount) || amount < 0 || amount > 365) {
    throw new ApiError(400, 'Leave quotas must be whole days between 0 and 365.');
  }
  return amount;
};
const actorId = (req) => req.user?._id || req.user?.id;
const minutesOf = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const departmentCode = (name) =>
  name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20) || 'DEPT';

const invalidateTenantCache = async (companyId) => {
  try {
    await redis.del(`tenant:${companyId}`);
  } catch {
    // cache is best-effort
  }
};

const advanceStep = (company, completedStep) => {
  company.setupStep = Math.min(4, Math.max(company.setupStep || 1, completedStep + 1));
};

/** Everything the wizard needs to prefill and resume at the right step. */
async function loadSetupState(companyId, req) {
  await seedDefaultLeaveTypes(companyId);
  const [company, departments, salaryTypes, shift, team, taxSlabs, leaveTypes] = await Promise.all([
    Company.findById(companyId).lean(),
    Department.find({ companyId, isActive: { $ne: false } }).select('name code').sort({ name: 1 }).lean(),
    SalaryType.find({ companyId, isActive: { $ne: false } }).select('name type perUnitConfig').sort({ createdAt: 1 }).lean(),
    ShiftTemplate.findOne({ companyId, isActive: { $ne: false } }).sort({ createdAt: 1 }).lean(),
    Employee.find({ companyId, userId: { $ne: null } })
      .select('firstName lastName email designation departmentId isProfileComplete userId')
      .populate('userId', 'role status')
      .populate('departmentId', 'name')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
    TaxSlab.countDocuments({ companyId, isActive: true }),
    LeaveType.find({ companyId, code: { $in: ['ANNUAL', 'CASUAL', 'SICK'] } }).select('code defaultAllotment').lean(),
  ]);
  if (!company) throw new ApiError(404, 'Company not found.');
  const { getActivePolicy } = await import('../services/companyPolicy.service.js');
  const activePolicy = await getActivePolicy(companyId);

  const offDays = company.settings?.weeklyOffDays?.length ? company.settings.weeklyOffDays : [0, 6];
  const steps = company.onboardingSteps || {};
  const quotaByCode = Object.fromEntries(leaveTypes.map((item) => [item.code, item.defaultAllotment]));
  const officeReady = officeHasCoordinates(company);
  return {
    isSetupComplete: !!company.onboardingCompleted,
    setupStep: company.setupStep || 1,
    completed: {
      identity: !!steps.profileConfigured && officeReady,
      structure: !!steps.departmentsConfigured,
      payroll: !!steps.payrollConfigured,
      team: !!steps.teamInvited,
    },
    identity: {
      name: company.name,
      logo: displayLogoUrl(company, req),
      officialAddress: company.officialAddress || company.worksiteLocation?.address || '',
      phone: company.phone || '',
      currency: company.currency || 'PKR',
      timezone: company.defaultTimezone || company.timezone || 'Asia/Karachi',
      payCycleDay: company.payCycleDay || 1,
      workingDays: [0, 1, 2, 3, 4, 5, 6].filter((d) => !offDays.includes(d)),
      shiftStart: shift?.startTime || company.settings?.workingHours?.start || '09:00',
      shiftEnd: shift?.endTime || company.settings?.workingHours?.end || '18:00',
      office: {
        name: company.worksiteLocation?.name || 'Main Office',
        latitude: officeReady ? company.worksiteLocation.latitude : '',
        longitude: officeReady ? company.worksiteLocation.longitude : '',
        radius: company.allowedRadiusMeters || 150,
      },
      holidays: (company.settings?.holidays || []).map(holidayIso).filter(Boolean),
      leaveQuotas: {
        annual: quotaByCode.ANNUAL ?? company.settings?.leavePolicyDefaults?.annualQuota ?? 14,
        casual: quotaByCode.CASUAL ?? company.settings?.leavePolicyDefaults?.casualQuota ?? 10,
        sick: quotaByCode.SICK ?? company.settings?.leavePolicyDefaults?.sickQuota ?? 8,
      },
      policyPreset: activePolicy?.preset || 'IT_AGENCY',
    },
    structure: {
      departments: departments.map((d) => ({ _id: d._id, name: d.name })),
      designations: company.designations || [],
    },
    payroll: {
      salaryTypes: salaryTypes.map((t) => ({
        _id: t._id,
        name: t.name,
        type: t.type,
        unitLabel: t.perUnitConfig?.unitLabel || '',
        ratePerUnit: t.perUnitConfig?.ratePerUnit || 0,
      })),
      allowances: company.payrollDefaults?.allowances || [],
      defaultSalaryTypeId: company.payrollDefaults?.defaultSalaryTypeId || null,
      defaultBasicPay: Number(company.payrollDefaults?.defaultBasicPay || 0),
      deductAbsentDays: company.settings?.absenceDeductionReviewed
        ? !!company.settings?.deductAbsentDays
        : true,
      taxSlabsLoaded: taxSlabs > 0,
    },
    team: team
      .filter((e) => e.userId && e.userId.role !== 'COMPANY_ADMIN')
      .map((e) => ({
        _id: e._id,
        name: `${e.firstName} ${e.lastName}`.trim(),
        email: e.email,
        role: e.userId?.role,
        status: e.userId?.status,
        designation: e.designation,
        department: e.departmentId?.name || '',
        profileComplete: e.isProfileComplete !== false,
      })),
    country: company.country || 'PK',
    maxEmployees: company.maxEmployees || 25,
  };
}

/**
 * @route GET /api/v1/company/setup
 */
export const getSetupState = asyncHandler(async (req, res) => {
  const state = await loadSetupState(companyIdOf(req), req);
  return res.status(200).json(new ApiResponse(200, state, 'Setup state loaded.'));
});

/**
 * @route POST /api/v1/company/setup/logo  (multipart field: logo)
 */
export const uploadSetupLogo = asyncHandler(async (req, res) => {
  const companyId = companyIdOf(req);
  if (!req.file) throw new ApiError(400, 'Choose a PNG, JPEG or WebP logo to upload.');
  const extension = getCompanyLogoExtension(req.file);
  const company = await Company.findById(companyId);
  if (!company) throw new ApiError(404, 'Company not found.');

  const uploaded = await uploadCertificateFile(
    req.file.buffer,
    `companies/${company.slug}/branding/${uuidv4()}.${extension}`,
    req.file.mimetype
  );
  try {
    company.logo = uploaded.s3Url;
    await company.save();
  } catch (error) {
    await deleteUploadedFile(uploaded).catch(() => {});
    throw error;
  }
  await invalidateTenantCache(companyId);
  return res.status(200).json(new ApiResponse(200, { logo: displayLogoUrl(company, req) }, 'Logo uploaded.'));
});

/**
 * Step 1 — identity, contact details, working days and default shift.
 * @route PUT /api/v1/company/setup/identity
 */
export const saveIdentityStep = asyncHandler(async (req, res) => {
  const companyId = companyIdOf(req);
  const company = await Company.findById(companyId);
  if (!company) throw new ApiError(404, 'Company not found.');

  const {
    officialAddress, phone, currency, timezone, payCycleDay,
    workingDays, shiftStart, shiftEnd, office, holidays, leaveQuotas, policyPreset,
  } = req.body || {};
  const errors = [];

  if (!String(officialAddress || '').trim()) errors.push({ field: 'officialAddress', message: 'Official address is required.' });
  if (!/^\+?[0-9][0-9\s-]{6,17}$/.test(String(phone || '').trim())) errors.push({ field: 'phone', message: 'Enter a valid company phone number.' });
  if (!/^[A-Z]{3}$/.test(String(currency || '').toUpperCase())) errors.push({ field: 'currency', message: 'Choose a currency.' });
  let validTimezone = true;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: String(timezone || '') });
  } catch {
    validTimezone = false;
  }
  if (!timezone || !validTimezone) errors.push({ field: 'timezone', message: 'Choose a valid timezone, e.g. Asia/Karachi.' });

  const days = Array.isArray(workingDays)
    ? [...new Set(workingDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))]
    : [];
  if (days.length === 0) errors.push({ field: 'workingDays', message: 'Select at least one working day.' });

  if (!TIME_RE.test(String(shiftStart || ''))) errors.push({ field: 'shiftStart', message: 'Shift start must be a time like 09:00.' });
  if (!TIME_RE.test(String(shiftEnd || ''))) errors.push({ field: 'shiftEnd', message: 'Shift end must be a time like 18:00.' });
  if (TIME_RE.test(String(shiftStart || '')) && shiftStart === shiftEnd) {
    errors.push({ field: 'shiftEnd', message: 'Shift end must differ from shift start.' });
  }

  const payDay = payCycleDay === undefined ? company.payCycleDay : Number(payCycleDay);
  if (!Number.isInteger(payDay) || payDay < 1 || payDay > 28) {
    errors.push({ field: 'payCycleDay', message: 'Payday must be between 1 and 28.' });
  }

  const lat = office?.latitude === '' || office?.latitude === null || office?.latitude === undefined ? NaN : Number(office.latitude);
  const lng = office?.longitude === '' || office?.longitude === null || office?.longitude === undefined ? NaN : Number(office.longitude);
  const radius = Number(office?.radius || 150);
  let worksite = null;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    errors.push({ field: 'office', message: 'Pin the main office on the map. Latitude and longitude are required for attendance.' });
  } else if (!Number.isInteger(radius) || radius < 50 || radius > 500) {
    errors.push({ field: 'office', message: 'Attendance radius must be between 50m and 500m.' });
  } else {
    worksite = {
      name: String(office?.name || 'Main Office').trim() || 'Main Office',
      latitude: lat,
      longitude: lng,
      radius,
    };
  }

  let parsedHolidays = [];
  try {
    parsedHolidays = parseHolidays(holidays);
  } catch (error) {
    errors.push({ field: 'holidays', message: error.message });
  }

  if (errors.length) throw new ApiError(400, 'Please fix the highlighted fields.', errors);
  if (!worksite) throw new ApiError(400, 'Pin the main office on the map before continuing.');

  const annualQuota = quotaValue(leaveQuotas?.annual, company.settings?.leavePolicyDefaults?.annualQuota ?? 14);
  const casualQuota = quotaValue(leaveQuotas?.casual, company.settings?.leavePolicyDefaults?.casualQuota ?? 10);
  const sickQuota = quotaValue(leaveQuotas?.sick, company.settings?.leavePolicyDefaults?.sickQuota ?? 8);

  const previousOffDays = Array.isArray(company.settings?.weeklyOffDays)
    ? company.settings.weeklyOffDays.map(Number)
    : [0];
  const offDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => !days.includes(d));
  const startMinutes = minutesOf(shiftStart);
  let endMinutes = minutesOf(shiftEnd);
  const isNightShift = endMinutes <= startMinutes;
  if (isNightShift) endMinutes += 24 * 60;
  const shiftMinutes = endMinutes - startMinutes;

  company.officialAddress = String(officialAddress).trim();
  company.phone = String(phone).trim();
  company.currency = String(currency).toUpperCase();
  company.timezone = timezone;
  company.defaultTimezone = timezone;
  company.payCycleDay = payDay;
  company.settings.weeklyOffDays = offDays;
  company.settings.weeklyOff = offDays.map((d) => DAY_CODES[d]);
  company.settings.workingDaysPerMonth = Math.max(1, Math.round(days.length * 4.33));
  company.settings.deductionDivisor = company.settings.workingDaysPerMonth;
  company.settings.workingHoursPerDay = Math.max(1, Math.round(shiftMinutes / 60));
  company.settings.workingHours = { start: shiftStart, end: shiftEnd };
  if (company.settings.attendance) {
    company.settings.attendance.shiftStart = shiftStart;
    company.settings.attendance.shiftEnd = shiftEnd;
    company.settings.attendance.standardShiftMinutes = shiftMinutes;
  }
  company.worksiteLocation = {
    name: worksite.name,
    address: company.officialAddress,
    latitude: worksite.latitude,
    longitude: worksite.longitude,
  };
  company.allowedRadiusMeters = worksite.radius;
  company.settings.holidays = parsedHolidays;
  company.settings.leavePolicyDefaults = {
    annualQuota,
    casualQuota,
    sickQuota,
  };
  company.onboardingSteps.officeConfigured = true;
  company.onboardingSteps.profileConfigured = true;
  advanceStep(company, 1);
  await company.save();

  // Keep the company's default shift in step with the wizard.
  const defaultShift = await ShiftTemplate.findOne({ companyId }).sort({ createdAt: 1 });
  if (defaultShift) {
    defaultShift.startTime = shiftStart;
    defaultShift.endTime = shiftEnd;
    defaultShift.weeklyOffDays = offDays;
    defaultShift.isNightShift = isNightShift;
    await defaultShift.save();
  } else {
    await ShiftTemplate.create({
      companyId,
      name: 'General Office Shift',
      startTime: shiftStart,
      endTime: shiftEnd,
      weeklyOffDays: offDays,
      isNightShift,
      createdBy: actorId(req),
    });
  }

  const sameDays = (left, right) => JSON.stringify([...(left || [])].map(Number).sort((a, b) => a - b))
    === JSON.stringify([...(right || [])].map(Number).sort((a, b) => a - b));
  const laterShifts = await ShiftTemplate.find({
    companyId,
    isActive: true,
    ...(defaultShift?._id ? { _id: { $ne: defaultShift._id } } : {}),
  }).select('weeklyOffDays');
  for (const shift of laterShifts) {
    if (sameDays(shift.weeklyOffDays, previousOffDays)) {
      shift.weeklyOffDays = offDays;
      await shift.save();
    }
  }

  const preset = String(policyPreset || '').toUpperCase();
  if (['IT_AGENCY', 'RETAIL_CHAIN', 'FACTORY_SHIFT', 'CUSTOM'].includes(preset)) {
    const { applyPresetToCompany } = await import('../services/companyPolicy.service.js');
    await applyPresetToCompany(companyId, preset, req.user?._id || req.user?.id);
  }

  await seedDefaultLeaveTypes(companyId);
  const quotaMap = { ANNUAL: annualQuota, CASUAL: casualQuota, SICK: sickQuota };
  for (const [code, allotment] of Object.entries(quotaMap)) {
    const leaveType = await LeaveType.findOne({ companyId, code });
    if (!leaveType) continue;
    const previousAllotment = leaveType.defaultAllotment;
    leaveType.defaultAllotment = allotment;
    await leaveType.save();
    await applyAllotmentChange(leaveType, previousAllotment);
  }
  const { ensureCompanyPolicy, updateActivePolicy } = await import('../services/companyPolicy.service.js');
  const { writeAuditLog } = await import('../services/auditMeta.service.js');
  const activePolicy = await ensureCompanyPolicy(companyId);
  const updatedPolicy = await updateActivePolicy(companyId, {
    leaveBuckets: (activePolicy.leaveBuckets || []).map((bucket) => {
      const code = String(bucket.code || '').toUpperCase();
      const next = bucket.toObject?.() || bucket;
      if (code === 'ANNUAL') return { ...next, annualQuota };
      if (code === 'CASUAL') return { ...next, annualQuota: casualQuota };
      if (code === 'SICK') return { ...next, annualQuota: sickQuota };
      return next;
    }),
  }, req.user?._id || req.user?.id);
  await writeAuditLog({
    companyId,
    actor: req.user,
    action: 'COMPANY_POLICY_UPDATED',
    targetResource: 'CompanyPolicy',
    targetId: updatedPolicy?._id,
    reason: req.body?.reason || 'Company setup saved leave quotas and policy',
    details: { version: updatedPolicy?.version, source: 'company.setup', preset: preset || null },
  });

  await invalidateTenantCache(companyId);
  const state = await loadSetupState(companyId, req);
  return res.status(200).json(new ApiResponse(200, state, 'Company identity, office, and schedule saved.'));
});

/**
 * Step 2 — departments and designations.
 * @route PUT /api/v1/company/setup/structure
 */
export const saveStructureStep = asyncHandler(async (req, res) => {
  const companyId = companyIdOf(req);
  const company = await Company.findById(companyId);
  if (!company) throw new ApiError(404, 'Company not found.');

  const clean = (list, max) => [...new Map(
    (Array.isArray(list) ? list : [])
      .map((item) => String(typeof item === 'object' ? item?.name : item || '').trim().slice(0, max))
      .filter(Boolean)
      .map((name) => [name.toLowerCase(), name])
  ).values()];
  const departments = clean(req.body?.departments, 60);
  const designations = clean(req.body?.designations, 60);

  if (departments.length === 0) {
    throw new ApiError(400, 'Add at least one department.', [{ field: 'departments', message: 'Add at least one department.' }]);
  }
  if (designations.length === 0) {
    throw new ApiError(400, 'Add at least one designation.', [{ field: 'designations', message: 'Add at least one designation.' }]);
  }

  for (const name of departments) {
    const existing = await Department.findOne({
      companyId,
      $or: [{ code: departmentCode(name) }, { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }],
    });
    if (existing) {
      if (existing.isActive === false || existing.name !== name) {
        existing.isActive = true;
        existing.name = name;
        await existing.save();
      }
    } else {
      let code = departmentCode(name);
      if (await Department.exists({ companyId, code })) code = `${code.slice(0, 16)}_${Date.now().toString().slice(-3)}`;
      await Department.create({ companyId, name, code });
    }
  }

  company.designations = designations;
  company.onboardingSteps.departmentsConfigured = true;
  advanceStep(company, 2);
  await company.save();

  const state = await loadSetupState(companyId, req);
  return res.status(200).json(new ApiResponse(200, state, 'Departments and designations saved.'));
});

/**
 * Step 3 — salary types and company pay components.
 * @route PUT /api/v1/company/setup/payroll
 */
export const savePayrollStep = asyncHandler(async (req, res) => {
  const companyId = companyIdOf(req);
  const company = await Company.findById(companyId);
  if (!company) throw new ApiError(404, 'Company not found.');

  const { salaryTypes, allowances, deductAbsentDays, loadTaxSlabs, defaultSalaryTypeName, defaultBasicPay } = req.body || {};
  const errors = [];
  const fallbackBasic = defaultBasicPay === undefined || defaultBasicPay === '' || defaultBasicPay === null
    ? 0
    : Number(defaultBasicPay);
  if (!Number.isFinite(fallbackBasic) || fallbackBasic < 0 || fallbackBasic > 100000000) {
    errors.push({ field: 'defaultBasicPay', message: 'Default basic salary must be 0 or a positive amount.' });
  }

  const types = (Array.isArray(salaryTypes) ? salaryTypes : [])
    .map((t) => ({
      name: String(t?.name || '').trim().slice(0, 60),
      type: String(t?.type || 'FIXED').toUpperCase(),
      unitLabel: String(t?.unitLabel || '').trim().slice(0, 20),
      ratePerUnit: Number(t?.ratePerUnit || 0),
    }))
    .filter((t) => t.name);
  if (types.length === 0) errors.push({ field: 'salaryTypes', message: 'Add at least one salary type.' });
  for (const t of types) {
    if (!['FIXED', 'PER_UNIT'].includes(t.type)) errors.push({ field: 'salaryTypes', message: `"${t.name}" has an unsupported pay type.` });
    if (t.type === 'PER_UNIT' && (!t.unitLabel || !(t.ratePerUnit > 0))) {
      errors.push({ field: 'salaryTypes', message: `"${t.name}" needs a unit (e.g. hour) and a rate above 0.` });
    }
  }

  const components = (Array.isArray(allowances) ? allowances : [])
    .map((a) => ({
      name: String(a?.name || '').trim().slice(0, 60),
      percentOfBasic: Number(a?.percentOfBasic),
      isTaxable: a?.isTaxable !== false,
    }))
    .filter((a) => a.name);
  for (const a of components) {
    if (!Number.isFinite(a.percentOfBasic) || a.percentOfBasic < 0 || a.percentOfBasic > 200) {
      errors.push({ field: 'allowances', message: `"${a.name}" must be between 0% and 200% of basic pay.` });
    }
  }
  const totalPercent = components.reduce((sum, a) => sum + (Number.isFinite(a.percentOfBasic) ? a.percentOfBasic : 0), 0);
  if (totalPercent > 300) errors.push({ field: 'allowances', message: 'Allowances add up to more than 300% of basic pay.' });

  if (errors.length) throw new ApiError(400, 'Please fix the highlighted fields.', errors);

  let defaultTypeId = null;
  for (const t of types) {
    const doc = await SalaryType.findOneAndUpdate(
      { companyId, name: t.name },
      {
        $set: {
          type: t.type,
          isActive: true,
          perUnitConfig: t.type === 'PER_UNIT'
            ? { unitLabel: t.unitLabel, ratePerUnit: t.ratePerUnit }
            : { unitLabel: 'unit', ratePerUnit: 0 },
        },
        $setOnInsert: { companyId, name: t.name },
      },
      { upsert: true, new: true, runValidators: true }
    );
    if (!defaultTypeId || t.name === defaultSalaryTypeName) defaultTypeId = doc._id;
  }

  company.payrollDefaults = {
    allowances: components,
    defaultSalaryTypeId: defaultTypeId,
    defaultBasicPay: Number.isFinite(fallbackBasic) ? Math.round(fallbackBasic) : 0,
  };
  company.settings.deductAbsentDays = !!deductAbsentDays;
  company.settings.absenceDeductionReviewed = true;
  company.onboardingSteps.payrollConfigured = true;
  advanceStep(company, 3);
  await company.save();

  if (loadTaxSlabs) {
    try {
      await autoSeedCompanyTaxPreset(companyId, company.country || 'PK', actorId(req), false);
    } catch (error) {
      throw new ApiError(500, `Income-tax slabs could not be loaded: ${error.message}`);
    }
    const seeded = await TaxSlab.countDocuments({ companyId, isActive: true });
    if (!seeded) {
      throw new ApiError(500, 'Income-tax slabs could not be loaded. Try again, or add slabs later in Tax settings.');
    }
  }

  const state = await loadSetupState(companyId, req);
  return res.status(200).json(new ApiResponse(200, state, 'Salary types and pay components saved.'));
});

/**
 * Step 4 — invite the core team. Each row creates a linked User + Employee
 * (and a first salary structure when basic pay is given) and sends the
 * invite email. Rows are processed independently and reported back.
 * @route POST /api/v1/company/setup/team
 */
export const saveTeamStep = asyncHandler(async (req, res) => {
  const companyId = companyIdOf(req);
  const company = await Company.findById(companyId);
  if (!company) throw new ApiError(404, 'Company not found.');

  const rows = (Array.isArray(req.body?.invites) ? req.body.invites : [])
    .filter((row) => String(row?.email || '').trim());
  if (rows.length > 50) throw new ApiError(400, 'Invite up to 50 people at a time.');
  for (const row of rows) {
    if (!WIZARD_ROLES.includes(String(row.role || '').toUpperCase())) {
      throw new ApiError(400, `Choose a role for ${row.email}.`);
    }
    if (row.departmentId && !mongoose.Types.ObjectId.isValid(row.departmentId)) {
      throw new ApiError(400, `Choose a valid department for ${row.email}.`);
    }
  }
  if (rows.length) await assertSeatsAvailable(companyId, rows.length);

  const results = [];
  for (const row of rows) {
    try {
      const { employee, invite } = await provisionTeamMember({
        companyId,
        invitedBy: actorId(req),
        email: row.email,
        firstName: row.firstName,
        lastName: row.lastName,
        role: row.role,
        departmentId: row.departmentId || null,
        designation: row.designation,
        salaryTypeId: row.salaryTypeId || null,
        basicSalary: row.basicSalary ? Number(row.basicSalary) : null,
        skipSeatCheck: true,
      });
      results.push({ email: row.email, ok: true, employeeId: employee._id, emailSent: invite.emailSent });
    } catch (error) {
      results.push({ email: row.email, ok: false, error: error.message });
    }
  }

  if (results.every((r) => r.ok)) {
    company.onboardingSteps.teamInvited = true;
    advanceStep(company, 4);
    await company.save();
  }

  const state = await loadSetupState(companyId, req);
  const failed = results.filter((r) => !r.ok).length;
  return res.status(failed && failed === results.length ? 400 : 200).json(
    new ApiResponse(
      failed && failed === results.length ? 400 : 200,
      { state, results },
      failed
        ? `${results.length - failed} of ${results.length} invite(s) sent. Fix the rest and try again.`
        : rows.length
          ? `${rows.length} team member(s) invited.`
          : 'Team step saved. You can invite people any time from the Workforce Directory.'
    )
  );
});

/**
 * Finish setup once the required steps are done.
 * @route POST /api/v1/company/setup/complete
 */
export const completeSetup = asyncHandler(async (req, res) => {
  const companyId = companyIdOf(req);
  const company = await Company.findById(companyId);
  if (!company) throw new ApiError(404, 'Company not found.');

  const steps = company.onboardingSteps || {};
  const missing = [
    !steps.profileConfigured && 'Company identity & schedule',
    !officeHasCoordinates(company) && 'Main office map location',
    !steps.departmentsConfigured && 'Departments & designations',
    !steps.payrollConfigured && 'Salary types & pay components',
  ].filter(Boolean);
  if (missing.length) {
    throw new ApiError(400, `Finish these steps first: ${missing.join(', ')}.`);
  }

  company.onboardingSteps.teamInvited = true;
  company.onboardingCompleted = true;
  company.setupStep = 4;
  await company.save();
  await invalidateTenantCache(companyId);

  return res.status(200).json(new ApiResponse(200, { isSetupComplete: true }, 'Workspace setup complete.'));
});
