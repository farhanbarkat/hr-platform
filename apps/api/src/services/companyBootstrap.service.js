import { Company } from '../models/company.model.js';
import { LeaveType } from '../models/leaveType.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { seedCompanyPolicyBundle } from './companyPolicy.service.js';

const DEFAULT_SETTINGS = {
  workingDaysPerMonth: 26,
  workingHoursPerDay: 8,
  weeklyOff: ['SUN', 'SAT'],
  weeklyOffDays: [0, 6],
  gracePeriodMinutes: 15,
  overtimeMultiplier: 1.5,
  lateRule: 'fullMinutesAfterGrace',
  deductAbsentDays: false,
  prorateNewJoiners: true,
  missingAttendancePolicy: 'warn',
  payrollDayOfMonth: 1,
  deductionDivisor: 26,
};

const DEFAULT_LEAVE_TYPES = [
  { name: 'Casual Leave', code: 'CASUAL', defaultAllotment: 10 },
  { name: 'Sick Leave', code: 'SICK', defaultAllotment: 8 },
  { name: 'Annual Leave', code: 'ANNUAL', defaultAllotment: 14 },
];

const DEFAULT_SHIFT = {
  name: 'General Office Shift',
  startTime: '09:00',
  endTime: '18:00',
};

export async function initializeCompanyDefaults(companyId, options = {}) {
  const { session, country = 'PK', currency = 'PKR', timezone = 'Asia/Karachi' } = options;
  const company = await Company.findById(companyId).session(session || null);
  if (!company) throw new Error('Company not found while initializing defaults.');

  const currentSettings = company.settings?.toObject?.() || company.settings || {};
  const mergedSettings = { ...DEFAULT_SETTINGS, ...currentSettings };
  company.country = company.country || country.toUpperCase();
  company.currency = company.currency || currency.toUpperCase();
  company.defaultTimezone = company.defaultTimezone || timezone;
  company.settings = mergedSettings;
  await company.save({ session });

  for (const leaveType of DEFAULT_LEAVE_TYPES) {
    const query = { companyId: company._id, code: leaveType.code };
    const existing = await LeaveType.findOne(query).session(session || null);
    if (!existing) {
      await LeaveType.create([{ ...leaveType, ...query, isDefault: true }], { session });
    }
  }

  const existingShift = await ShiftTemplate.findOne({ companyId: company._id }).session(session || null);
  if (!existingShift) {
    await ShiftTemplate.create([{
      companyId: company._id,
      ...DEFAULT_SHIFT,
      gracePeriodOverride: mergedSettings.gracePeriodMinutes,
      weeklyOffDays: Array.isArray(mergedSettings.weeklyOffDays) ? mergedSettings.weeklyOffDays : [0, 6],
      requiredWorkMinutes: 480,
      createdBy: options.createdBy || undefined,
    }], { session });
  }

  await seedCompanyPolicyBundle(company._id, {
    session,
    preset: options.preset || 'IT_AGENCY',
    createdBy: options.createdBy || null,
  });

  return company;
}

