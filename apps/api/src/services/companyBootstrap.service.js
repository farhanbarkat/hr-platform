import { Company } from '../models/company.model.js';
import { LeaveType } from '../models/leaveType.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';

const DEFAULT_SETTINGS = {
  workingDaysPerMonth: 26,
  workingHoursPerDay: 8,
  weeklyOff: ['SUN'],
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

  const shiftQuery = { companyId: company._id, name: 'Morning' };
  const existingShift = await ShiftTemplate.findOne(shiftQuery).session(session || null);
  if (!existingShift) {
    await ShiftTemplate.create([{
      ...shiftQuery,
      startTime: '09:00',
      endTime: '17:00',
      gracePeriodOverride: mergedSettings.gracePeriodMinutes,
      createdBy: options.createdBy || undefined,
    }], { session });
  }

  return company;
}

