import { describe, expect, test } from '@jest/globals';
import { hasLeftWorkforce, includeOnDailyAttendance } from './workforceVisibility.js';

const today = '2026-12-27';

describe('workforce visibility after exit', () => {
  test('exited employee stays on a past working day and leaves today', () => {
    const employee = {
      employmentStatus: 'TERMINATED',
      dateOfJoining: '2026-01-01',
      lastWorkingDate: '2026-12-26',
      userId: { status: 'disabled' },
    };

    expect(hasLeftWorkforce(employee)).toBe(true);
    expect(includeOnDailyAttendance(employee, '2026-12-26', today)).toBe(true);
    expect(includeOnDailyAttendance(employee, today, today)).toBe(false);
  });

  test('exit completed on the last working day hides them from today', () => {
    const employee = {
      employmentStatus: 'RESIGNED',
      dateOfJoining: '2026-01-01',
      lastWorkingDate: today,
      userId: { status: 'disabled' },
    };

    expect(includeOnDailyAttendance(employee, today, today)).toBe(false);
  });

  test('notice period keeps an active employee on today', () => {
    const employee = {
      employmentStatus: 'ACTIVE',
      dateOfJoining: '2026-01-01',
      lastWorkingDate: '2026-12-31',
      userId: { status: 'active' },
    };

    expect(includeOnDailyAttendance(employee, today, today)).toBe(true);
    expect(includeOnDailyAttendance(employee, '2027-01-01', today)).toBe(false);
  });

  test('login off hides the person even if employment status was not updated', () => {
    const employee = {
      employmentStatus: 'ACTIVE',
      dateOfJoining: '2026-01-01',
      userId: { status: 'disabled' },
    };

    expect(includeOnDailyAttendance(employee, today, today)).toBe(false);
    expect(includeOnDailyAttendance(employee, '2026-12-20', today)).toBe(true);
  });
});
