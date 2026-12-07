import { describe, expect, test } from '@jest/globals';
import {
  evaluateTwoFactorRequirement,
  isDemoCompany,
} from './twoFactorPolicy.service.js';

describe('twoFactorPolicy', () => {
  test('demo company exempts even COMPANY_ADMIN', () => {
    const result = evaluateTwoFactorRequirement({
      user: { role: 'COMPANY_ADMIN', isTwoFactorEnabled: false },
      company: { isDemoCompany: true },
    });
    expect(isDemoCompany({ isDemoCompany: true })).toBe(true);
    expect(result.requireChallenge).toBe(false);
    expect(result.requireEnrollment).toBe(false);
    expect(result.reason).toBe('DEMO_COMPANY_EXEMPT');
  });

  test('HR and COMPANY_ADMIN require enrollment when not enrolled', () => {
    for (const role of ['HR', 'COMPANY_ADMIN', 'SUPER_ADMIN']) {
      const result = evaluateTwoFactorRequirement({
        user: { role, isTwoFactorEnabled: false },
        company: { isDemoCompany: false, settings: {} },
      });
      expect(result.requireChallenge).toBe(true);
      expect(result.requireEnrollment).toBe(true);
      expect(result.reason).toBe('ROLE_MANDATORY');
    }
  });

  test('EMPLOYEE defaults to no 2FA when company setting off', () => {
    const result = evaluateTwoFactorRequirement({
      user: { role: 'EMPLOYEE', isTwoFactorEnabled: false },
      company: { settings: { requireStaffTwoFactor: false } },
    });
    expect(result.requireChallenge).toBe(false);
    expect(result.reason).toBe('STAFF_OPTIONAL_OFF');
  });

  test('EMPLOYEE requires 2FA when company setting on', () => {
    const result = evaluateTwoFactorRequirement({
      user: { role: 'MANAGER', isTwoFactorEnabled: false, twoFactorSecret: null },
      company: { settings: { requireStaffTwoFactor: true } },
    });
    expect(result.requireChallenge).toBe(true);
    expect(result.requireEnrollment).toBe(true);
    expect(result.reason).toBe('COMPANY_STAFF_POLICY');
  });

  test('opted-in employee still challenged when company setting off', () => {
    const result = evaluateTwoFactorRequirement({
      user: { role: 'EMPLOYEE', isTwoFactorEnabled: true, twoFactorSecret: 'SECRET' },
      company: { settings: { requireStaffTwoFactor: false } },
    });
    expect(result.requireChallenge).toBe(true);
    expect(result.requireEnrollment).toBe(false);
    expect(result.reason).toBe('USER_ENROLLED');
  });
});
