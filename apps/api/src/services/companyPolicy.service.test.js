import {
  applyPolicyToCompany,
  assertPolicyUnits,
  policyFromCompanySettings,
  policyPatchFromSettings,
  presetPolicy,
  settingsPatchFromPolicy,
  stripPolicyOwnedSettings,
} from './companyPolicy.service.js';
import { lockedPayslipAllowsPath } from '../models/payslip.model.js';

describe('company policy settings sync', () => {
  test('existing company settings seed a MINUTE late policy', () => {
    const seeded = policyFromCompanySettings({
      settings: {
        gracePeriodMinutes: 12,
        overtimeMultiplier: 1.5,
        salaryCalculationBasis: 'CALENDAR_DAYS',
        leavePolicyDefaults: { annualQuota: 14, casualQuota: 10, sickQuota: 8 },
      },
    }, 'CUSTOM');
    expect(seeded.latePolicy.penaltyMode).toBe('MINUTE');
    expect(seeded.attendance.graceMinutes).toBe(12);
  });

  test('presets keep minute-based late deductions unless an explicit cut mode is chosen', () => {
    expect(presetPolicy('IT_AGENCY').latePolicy.penaltyMode).toBe('MINUTE');
    expect(presetPolicy('RETAIL_CHAIN').latePolicy.penaltyMode).toBe('MINUTE');
    expect(presetPolicy('FACTORY_SHIFT').latePolicy.penaltyMode).toBe('MINUTE');
  });

  test('settings stay one-way synced from the active policy and ignore stale grace fallbacks', () => {
    const policy = presetPolicy('IT_AGENCY');
    policy.attendance.graceMinutes = 7;
    policy.attendance.halfDayMinHours = 4;
    policy.payrollPolicy.prorationBasis = 'WORKING_DAYS';
    const patch = settingsPatchFromPolicy(policy);
    expect(patch.gracePeriodMinutes).toBe(7);
    expect(patch['attendance.gracePeriodMinutes']).toBe(7);
    expect(patch['attendance.halfDayThresholdMinutes']).toBe(240);
    expect(patch.salaryCalculationBasis).toBe('WORKING_DAYS');
    expect(patch.lateRule).toBe('fullMinutesAfterGrace');

    const overlaid = applyPolicyToCompany({ settings: { gracePeriodMinutes: 15, keepMe: true } }, policy);
    expect(overlaid.settings.gracePeriodMinutes).toBe(7);
    expect(overlaid.settings.attendance.halfDayThresholdMinutes).toBe(240);
    expect(overlaid.settings.salaryCalculationBasis).toBe('WORKING_DAYS');
    expect(overlaid.settings.keepMe).toBe(true);
  });

  test('settings writes cannot overwrite policy grace, half-day hours, or proration basis', () => {
    expect(policyPatchFromSettings({
      gracePeriodMinutes: 9,
      overtimeMultiplier: 2,
      salaryCalculationBasis: 'WORKING_DAYS',
    })).toEqual({});

    const cleaned = stripPolicyOwnedSettings({
      gracePeriodMinutes: 20,
      salaryCalculationBasis: 'WORKING_DAYS',
      leavePolicyDefaults: { annualQuota: 20 },
      workingHours: { start: '09:00', end: '18:00' },
      attendance: {
        shiftStart: '09:00',
        gracePeriodMinutes: 20,
        halfDayThresholdMinutes: 180,
      },
    });
    expect(cleaned.gracePeriodMinutes).toBeUndefined();
    expect(cleaned.salaryCalculationBasis).toBeUndefined();
    expect(cleaned.leavePolicyDefaults).toBeUndefined();
    expect(cleaned.attendance.gracePeriodMinutes).toBeUndefined();
    expect(cleaned.attendance.halfDayThresholdMinutes).toBeUndefined();
    expect(cleaned.workingHours).toEqual({ start: '09:00', end: '18:00' });
    expect(cleaned.attendance.shiftStart).toBe('09:00');
  });

  test('half-day values entered as minutes and grace outside whole minutes are rejected', () => {
    expect(() => assertPolicyUnits({
      attendance: { graceMinutes: 15, halfDayMinHours: 240 },
      payrollPolicy: { cycleDays: 30, prorationBasis: 'CALENDAR' },
    })).toThrow(/Half-day minimum must be in hours/);

    expect(() => assertPolicyUnits({
      attendance: { graceMinutes: 15.5, halfDayMinHours: 4 },
      payrollPolicy: { cycleDays: 30, prorationBasis: 'CALENDAR' },
    })).toThrow(/Grace period must be a whole number of minutes/);

    expect(() => assertPolicyUnits({
      attendance: { graceMinutes: 10, halfDayMinHours: 4 },
      payrollPolicy: { cycleDays: 30, prorationBasis: 'WORKING_DAYS' },
    }, { settings: { workingHoursPerDay: 8 } })).not.toThrow();

    expect(() => assertPolicyUnits({
      attendance: { graceMinutes: 10, halfDayMinHours: 4 },
      payrollPolicy: { cycleDays: 0, prorationBasis: 'CALENDAR' },
    })).toThrow(/Payroll cycle days must be a whole number between 1 and 31/);
  });

  test('policy half-day hours overlay stale settings minutes instead of keeping the old threshold', () => {
    const policy = presetPolicy('IT_AGENCY');
    policy.attendance.graceMinutes = 12;
    policy.attendance.halfDayMinHours = 4;
    policy.payrollPolicy.cycleDays = 30;
    policy.payrollPolicy.prorationBasis = 'CALENDAR';
    const overlaid = applyPolicyToCompany({
      settings: {
        gracePeriodMinutes: 15,
        workingDaysPerMonth: 26,
        attendance: { gracePeriodMinutes: 15, halfDayThresholdMinutes: 180 },
      },
    }, policy);
    expect(overlaid.settings.gracePeriodMinutes).toBe(12);
    expect(overlaid.settings.attendance.halfDayThresholdMinutes).toBe(240);
    expect(overlaid.settings.workingDaysPerMonth).toBe(26);
    expect(overlaid.activePolicy.payrollPolicy.cycleDays).toBe(30);
  });

  test('locked payslips cannot change policySnapshot', () => {
    expect(lockedPayslipAllowsPath('policySnapshot')).toBe(false);
    expect(lockedPayslipAllowsPath('policySnapshot.lockedAt')).toBe(false);
    expect(lockedPayslipAllowsPath('payoutSnapshot.iban')).toBe(true);
    expect(lockedPayslipAllowsPath('status')).toBe(true);
  });
});
