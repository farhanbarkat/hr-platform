import {
  applyPolicyToCompany,
  policyFromCompanySettings,
  policyPatchFromSettings,
  presetPolicy,
  settingsPatchFromPolicy,
} from './companyPolicy.service.js';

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

  test('settings stay one-way synced from the active policy, with fallback when no policy exists', () => {
    const policy = presetPolicy('IT_AGENCY');
    policy.attendance.graceMinutes = 7;
    const patch = settingsPatchFromPolicy(policy);
    expect(patch.gracePeriodMinutes).toBe(7);
    expect(patch['attendance.gracePeriodMinutes']).toBe(7);
    expect(patch.lateRule).toBe('fullMinutesAfterGrace');

    const overlaid = applyPolicyToCompany({ settings: { gracePeriodMinutes: 15, keepMe: true } }, policy);
    expect(overlaid.settings.gracePeriodMinutes).toBe(7);
    expect(overlaid.settings.keepMe).toBe(true);

    const fallback = applyPolicyToCompany({ settings: { gracePeriodMinutes: 11 } }, null);
    expect(fallback.settings.gracePeriodMinutes).toBe(11);
  });

  test('settings writes map overlapping fields back into the policy patch', () => {
    const patch = policyPatchFromSettings({
      gracePeriodMinutes: 9,
      overtimeMultiplier: 2,
      salaryCalculationBasis: 'WORKING_DAYS',
    });
    expect(patch.attendance.graceMinutes).toBe(9);
    expect(patch.overtimePolicy.weekdayMultiplier).toBe(2);
    expect(patch.payrollPolicy.prorationBasis).toBe('WORKING_DAYS');
  });
});
