import { Company } from '../models/company.model.js';
import { CompanyPolicy } from '../models/companyPolicy.model.js';
import { LeaveType } from '../models/leaveType.model.js';
import { applyAllotmentChange } from './leaveBalance.service.js';
import { SalaryType } from '../models/salaryType.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { ApiError } from '../utils/ApiError.js';

export const POLICY_PRESETS = ['IT_AGENCY', 'RETAIL_CHAIN', 'FACTORY_SHIFT', 'CUSTOM'];

const DEFAULT_LEAVE_BUCKETS = [
  { code: 'CASUAL', name: 'Casual Leave', annualQuota: 10, isPaid: true, allowCarryForward: false, maxCarryForward: 0, requiresApproval: true },
  { code: 'SICK', name: 'Sick Leave', annualQuota: 8, isPaid: true, allowCarryForward: false, maxCarryForward: 0, requiresApproval: true },
  { code: 'ANNUAL', name: 'Annual Leave', annualQuota: 14, isPaid: true, allowCarryForward: true, maxCarryForward: 5, requiresApproval: true },
];

export function presetPolicy(preset = 'CUSTOM') {
  const key = POLICY_PRESETS.includes(preset) ? preset : 'CUSTOM';
  const base = {
    preset: key,
    attendance: { graceMinutes: 15, halfDayMinHours: 4, allowRemoteBypass: true },
    latePolicy: {
      warningAfterLates: 3,
      sendWarningOnEachLate: false,
      penaltyMode: 'MINUTE',
      penaltyAfterLates: 3,
      everyNthLate: 3,
      penaltyUnitDays: 1,
      penaltyFixedAmount: 0,
      penaltyLeaveCode: 'CASUAL',
    },
    overtimePolicy: {
      enabled: true,
      requiresApproval: true,
      weekdayMultiplier: 1.5,
      weekendMultiplier: 2,
      holidayMultiplier: 2,
      basis: 'BASIC',
      minThresholdMinutes: 0,
      allowCompOff: false,
    },
    leaveBuckets: DEFAULT_LEAVE_BUCKETS.map((bucket) => ({ ...bucket })),
    leavePolicy: { insufficientBalanceMode: 'REJECT' },
    payrollPolicy: {
      cycleDays: 30,
      prorationBasis: 'CALENDAR',
      newJoinerCutoffDay: 31,
      deferPostCutoffToNextCycle: false,
      loanAutoDeduct: true,
      advanceAutoDeduct: true,
      negativePayMode: 'FLOOR_ZERO_CARRY_FORWARD',
      taxMode: 'SLAB',
      taxFlatPercent: 0,
      eobiEnabled: false,
      eobiAmount: 0,
    },
  };

  if (key === 'IT_AGENCY') {
    base.attendance.graceMinutes = 15;
    base.latePolicy.penaltyMode = 'MINUTE';
  }
  if (key === 'RETAIL_CHAIN') {
    base.attendance.graceMinutes = 10;
    base.overtimePolicy.weekendMultiplier = 1.5;
  }
  if (key === 'FACTORY_SHIFT') {
    base.attendance.graceMinutes = 5;
    base.attendance.halfDayMinHours = 4;
    base.overtimePolicy.requiresApproval = true;
  }
  return base;
}

export function policyFromCompanySettings(company, preset = 'CUSTOM') {
  const settings = company?.settings || {};
  const attendance = settings.attendance || {};
  const seeded = presetPolicy(preset);
  seeded.attendance.graceMinutes = Number(
    attendance.gracePeriodMinutes ?? settings.gracePeriodMinutes ?? seeded.attendance.graceMinutes
  );
  const halfDayMinutes = Number(attendance.halfDayThresholdMinutes);
  if (Number.isFinite(halfDayMinutes) && halfDayMinutes > 0) {
    seeded.attendance.halfDayMinHours = Number((halfDayMinutes / 60).toFixed(2));
  }
  seeded.overtimePolicy.weekdayMultiplier = Number(settings.overtimeMultiplier || seeded.overtimePolicy.weekdayMultiplier);
  seeded.overtimePolicy.minThresholdMinutes = Number(attendance.overtimeMinimumMinutes || 0);
  seeded.payrollPolicy.prorationBasis = settings.salaryCalculationBasis === 'WORKING_DAYS' ? 'WORKING_DAYS' : 'CALENDAR';
  if (settings.leavePolicyDefaults) {
    seeded.leaveBuckets = seeded.leaveBuckets.map((bucket) => {
      if (bucket.code === 'ANNUAL') return { ...bucket, annualQuota: Number(settings.leavePolicyDefaults.annualQuota ?? bucket.annualQuota) };
      if (bucket.code === 'CASUAL') return { ...bucket, annualQuota: Number(settings.leavePolicyDefaults.casualQuota ?? bucket.annualQuota) };
      if (bucket.code === 'SICK') return { ...bucket, annualQuota: Number(settings.leavePolicyDefaults.sickQuota ?? bucket.annualQuota) };
      return bucket;
    });
  }
  return seeded;
}

const asObject = (value) => (value?.toObject?.() ? value.toObject() : { ...(value || {}) });

export function settingsPatchFromPolicy(policy) {
  const attendance = policy.attendance || {};
  const payroll = policy.payrollPolicy || {};
  const overtime = policy.overtimePolicy || {};
  const buckets = policy.leaveBuckets || [];
  const quota = (code, fallback) => buckets.find((bucket) => bucket.code === code)?.annualQuota ?? fallback;
  return {
    gracePeriodMinutes: Number(attendance.graceMinutes ?? 15),
    'attendance.gracePeriodMinutes': Number(attendance.graceMinutes ?? 15),
    'attendance.halfDayThresholdMinutes': Math.round(Number(attendance.halfDayMinHours ?? 4) * 60),
    'attendance.overtimeMinimumMinutes': Number(overtime.minThresholdMinutes ?? 0),
    overtimeMultiplier: Number(overtime.weekdayMultiplier ?? 1.5),
    salaryCalculationBasis: payroll.prorationBasis === 'WORKING_DAYS' ? 'WORKING_DAYS' : 'CALENDAR_DAYS',
    lateRule: (policy.latePolicy?.penaltyMode || 'MINUTE') === 'MINUTE' ? 'fullMinutesAfterGrace' : policy.latePolicy.penaltyMode,
    leavePolicyDefaults: {
      annualQuota: quota('ANNUAL', 14),
      casualQuota: quota('CASUAL', 10),
      sickQuota: quota('SICK', 8),
    },
  };
}

export async function syncPolicyToCompanySettings(companyId, policy, session = null) {
  const patch = settingsPatchFromPolicy(policy);
  const update = {};
  for (const [key, value] of Object.entries(patch)) {
    update[`settings.${key}`] = value;
  }
  await Company.updateOne({ _id: companyId }, { $set: update }, { session: session || undefined });
}

export function applyPolicyToCompany(company, policy) {
  const plain = asObject(company);
  if (!policy) {
    return { ...plain, settings: { ...(plain.settings?.toObject?.() || plain.settings || {}) } };
  }
  const settings = { ...(plain.settings?.toObject?.() || plain.settings || {}) };
  const patch = settingsPatchFromPolicy(policy);
  settings.gracePeriodMinutes = patch.gracePeriodMinutes;
  settings.attendance = {
    ...(settings.attendance || {}),
    gracePeriodMinutes: patch['attendance.gracePeriodMinutes'],
    halfDayThresholdMinutes: patch['attendance.halfDayThresholdMinutes'],
    overtimeMinimumMinutes: patch['attendance.overtimeMinimumMinutes'],
  };
  settings.overtimeMultiplier = patch.overtimeMultiplier;
  settings.salaryCalculationBasis = patch.salaryCalculationBasis;
  settings.lateRule = patch.lateRule;
  settings.leavePolicyDefaults = patch.leavePolicyDefaults;
  return { ...plain, settings, activePolicy: asObject(policy) };
}

export async function getActivePolicy(companyId, session = null) {
  return CompanyPolicy.findOne({ companyId, isActive: true }).session(session || null);
}

/** Settings writes must not overwrite CompanyPolicy. Policy remains one-way source of truth. */
export function policyPatchFromSettings() {
  return {};
}

export function stripPolicyOwnedSettings(settings = {}) {
  const next = { ...settings };
  delete next.gracePeriodMinutes;
  delete next.salaryCalculationBasis;
  delete next.leavePolicyDefaults;
  delete next.overtimeMultiplier;
  delete next.lateRule;
  if (next.attendance && typeof next.attendance === 'object') {
    next.attendance = { ...next.attendance };
    delete next.attendance.gracePeriodMinutes;
    delete next.attendance.halfDayThresholdMinutes;
    delete next.attendance.overtimeMinimumMinutes;
  }
  return next;
}

export function assertPolicyUnits(policy = {}, company = null) {
  const grace = Number(policy.attendance?.graceMinutes);
  if (!Number.isInteger(grace) || grace < 0 || grace > 180) {
    throw new ApiError(400, 'Grace period must be a whole number of minutes between 0 and 180.');
  }
  const halfDayHours = Number(policy.attendance?.halfDayMinHours);
  if (!Number.isFinite(halfDayHours) || halfDayHours <= 0 || halfDayHours > 12) {
    throw new ApiError(400, 'Half-day minimum must be in hours, greater than 0 and at most 12. Use 4 for four hours, not 240.');
  }
  const workingHours = Number(company?.settings?.workingHoursPerDay);
  if (Number.isFinite(workingHours) && workingHours > 0 && halfDayHours > workingHours) {
    throw new ApiError(400, `Half-day minimum cannot exceed the company standard working day of ${workingHours} hours.`);
  }
  const cycleDays = Number(policy.payrollPolicy?.cycleDays ?? 30);
  if (!Number.isInteger(cycleDays) || cycleDays < 1 || cycleDays > 31) {
    throw new ApiError(400, 'Payroll cycle days must be a whole number between 1 and 31.');
  }
  const basis = String(policy.payrollPolicy?.prorationBasis || 'CALENDAR').toUpperCase();
  if (!['CALENDAR', 'WORKING_DAYS'].includes(basis)) {
    throw new ApiError(400, 'Proration basis must be CALENDAR or WORKING_DAYS.');
  }
}

export async function overlayCompanyWithPolicy(company, options = {}) {
  if (!company) return company;
  const companyId = company._id || company.id;
  const createIfMissing = options.createIfMissing !== false;
  const policy = createIfMissing
    ? await ensureCompanyPolicy(companyId, options)
    : await getActivePolicy(companyId, options.session || null);
  return applyPolicyToCompany(company, policy);
}

export async function syncLeaveBucketsFromPolicy(companyId, policy, session = null) {
  const year = new Date().getUTCFullYear();
  for (const bucket of policy?.leaveBuckets || []) {
    const leaveType = await LeaveType.findOne({ companyId, code: bucket.code }).session(session || null);
    if (!leaveType) {
      await LeaveType.create([{
        companyId,
        code: bucket.code,
        name: bucket.name,
        defaultAllotment: bucket.annualQuota,
        isPaid: bucket.isPaid !== false,
        carryForwardMax: bucket.allowCarryForward ? bucket.maxCarryForward : 0,
        isDefault: true,
        isActive: true,
      }], { session: session || undefined });
      continue;
    }
    const previousAllotment = leaveType.defaultAllotment;
    leaveType.name = bucket.name || leaveType.name;
    leaveType.defaultAllotment = Number(bucket.annualQuota ?? leaveType.defaultAllotment);
    leaveType.isPaid = bucket.isPaid !== false;
    leaveType.carryForwardMax = bucket.allowCarryForward ? Number(bucket.maxCarryForward || 0) : 0;
    leaveType.isActive = true;
    await leaveType.save({ session: session || undefined });
    await applyAllotmentChange(leaveType, previousAllotment, year);
  }
  return year;
}

export async function ensureCompanyPolicy(companyId, options = {}) {
  const { session = null, preset = 'CUSTOM', createdBy = null } = options;
  const existing = await getActivePolicy(companyId, session);
  if (existing) return existing;

  const company = await Company.findById(companyId).session(session || null);
  if (!company) throw new Error('Company not found while seeding policy.');

  const payload = policyFromCompanySettings(company, preset);
  try {
    const [created] = await CompanyPolicy.create(
      [{
        companyId,
        version: 1,
        effectiveFrom: new Date(),
        isActive: true,
        updatedBy: createdBy,
        ...payload,
      }],
      { session: session || undefined }
    );
    await syncPolicyToCompanySettings(companyId, created, session);
    return created;
  } catch (error) {
    if (error?.code === 11000) {
      const raced = await getActivePolicy(companyId, session);
      if (raced) return raced;
    }
    throw error;
  }
}

export async function seedCompanyPolicyBundle(companyId, options = {}) {
  const { session = null, preset = 'IT_AGENCY', createdBy = null } = options;
  const policy = await ensureCompanyPolicy(companyId, { session, preset, createdBy });

  for (const bucket of policy.leaveBuckets || []) {
    await LeaveType.updateOne(
      { companyId, code: bucket.code },
      {
        $setOnInsert: {
          companyId,
          code: bucket.code,
          name: bucket.name,
          defaultAllotment: bucket.annualQuota,
          isPaid: bucket.isPaid,
          carryForwardMax: bucket.allowCarryForward ? bucket.maxCarryForward : 0,
          isDefault: true,
          isActive: true,
        },
      },
      { upsert: true, session: session || undefined }
    );
  }

  const existingShift = await ShiftTemplate.findOne({ companyId }).session(session || null);
  if (!existingShift) {
    await ShiftTemplate.create([{
      companyId,
      name: 'General Office Shift',
      startTime: '09:00',
      endTime: '18:00',
      gracePeriodOverride: policy.attendance?.graceMinutes ?? 15,
      weeklyOffDays: [0, 6],
      requiredWorkMinutes: 480,
      createdBy: createdBy || undefined,
    }], { session: session || undefined });
  }

  const existingSalaryType = await SalaryType.findOne({ companyId }).session(session || null);
  if (!existingSalaryType) {
    await SalaryType.create([{
      companyId,
      name: 'Monthly Fixed',
      type: 'FIXED',
    }], { session: session || undefined });
  }

  const company = await Company.findById(companyId).session(session || null);
  if (company && !(company.payrollDefaults?.allowances || []).length) {
    company.payrollDefaults = {
      ...(company.payrollDefaults?.toObject?.() || company.payrollDefaults || {}),
      allowances: [
        { name: 'House Rent', percentOfBasic: 40, isTaxable: true },
        { name: 'Medical', percentOfBasic: 10, isTaxable: false },
      ],
    };
    await company.save({ session: session || undefined });
  }

  await syncPolicyToCompanySettings(companyId, policy, session);
  return policy;
}

const pick = (source, keys) => {
  const next = {};
  for (const key of keys) {
    if (source?.[key] !== undefined) next[key] = source[key];
  }
  return next;
};

export async function updateActivePolicy(companyId, patch = {}, actorId = null) {
  const current = await ensureCompanyPolicy(companyId);
  const nextPreset = POLICY_PRESETS.includes(patch.preset) ? patch.preset : current.preset;
  const merged = {
    preset: nextPreset,
    attendance: { ...asObject(current.attendance), ...pick(patch.attendance || {}, ['graceMinutes', 'halfDayMinHours', 'allowRemoteBypass']) },
    latePolicy: {
      ...asObject(current.latePolicy),
      ...pick(patch.latePolicy || {}, [
        'warningAfterLates', 'sendWarningOnEachLate', 'penaltyMode', 'penaltyAfterLates',
        'everyNthLate', 'penaltyUnitDays', 'penaltyFixedAmount', 'penaltyLeaveCode',
      ]),
    },
    overtimePolicy: {
      ...asObject(current.overtimePolicy),
      ...pick(patch.overtimePolicy || {}, [
        'enabled', 'requiresApproval', 'weekdayMultiplier', 'weekendMultiplier',
        'holidayMultiplier', 'basis', 'minThresholdMinutes', 'allowCompOff',
      ]),
    },
    leaveBuckets: Array.isArray(patch.leaveBuckets) ? patch.leaveBuckets : current.leaveBuckets,
    leavePolicy: { ...asObject(current.leavePolicy), ...pick(patch.leavePolicy || {}, ['insufficientBalanceMode']) },
    payrollPolicy: {
      ...asObject(current.payrollPolicy),
      ...pick(patch.payrollPolicy || {}, [
        'cycleDays', 'prorationBasis', 'newJoinerCutoffDay', 'deferPostCutoffToNextCycle',
        'loanAutoDeduct', 'advanceAutoDeduct', 'negativePayMode', 'taxMode',
        'taxFlatPercent', 'eobiEnabled', 'eobiAmount',
      ]),
    },
  };
  merged.attendance.graceMinutes = Number(merged.attendance.graceMinutes);
  merged.attendance.halfDayMinHours = Number(merged.attendance.halfDayMinHours);
  merged.payrollPolicy.cycleDays = Number(merged.payrollPolicy.cycleDays);
  const company = await Company.findById(companyId).select('settings.workingHoursPerDay settings.workingHours settings.attendance').lean();
  assertPolicyUnits(merged, company);

  current.isActive = false;
  await current.save();

  const created = await CompanyPolicy.create({
    companyId,
    version: Number(current.version || 1) + 1,
    effectiveFrom: new Date(),
    isActive: true,
    updatedBy: actorId,
    ...merged,
  });
  await syncPolicyToCompanySettings(companyId, created);
  await syncLeaveBucketsFromPolicy(companyId, created);
  return created;
}

export async function applyPresetToCompany(companyId, preset, actorId = null) {
  const current = await getActivePolicy(companyId);
  const seeded = presetPolicy(preset);
  if (!current) {
    return seedCompanyPolicyBundle(companyId, { preset, createdBy: actorId });
  }
  return updateActivePolicy(companyId, seeded, actorId);
}
