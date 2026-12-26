import { describe, expect, test } from '@jest/globals';
import {
  addUtcDays,
  assignmentCoversDate,
  eachIsoDate,
  isExitedEmployment,
  parseIsoDate,
  toIsoDate,
} from './shiftDates.js';
import { scheduleFromParts } from './shiftResolver.js';

describe('shiftDates', () => {
  test('parses YYYY-MM-DD as a UTC calendar day', () => {
    expect(parseIsoDate('2026-12-27').toISOString()).toBe('2026-12-27T00:00:00.000Z');
  });

  test('rejects invalid calendar dates', () => {
    expect(() => parseIsoDate('2026-02-31')).toThrow(/valid calendar date/);
  });

  test('covers assignment ranges including completed history', () => {
    const assignment = {
      status: 'COMPLETED',
      startDate: '2026-12-01T00:00:00.000Z',
      endDate: '2026-12-15T00:00:00.000Z',
    };
    expect(assignmentCoversDate(assignment, '2026-12-10')).toBe(true);
    expect(assignmentCoversDate(assignment, '2026-12-16')).toBe(false);
    expect(assignmentCoversDate({ ...assignment, status: 'CANCELLED' }, '2026-12-10')).toBe(false);
  });

  test('builds inclusive date ranges and previous-day math', () => {
    expect(eachIsoDate('2026-12-26', '2026-12-28')).toEqual(['2026-12-26', '2026-12-27', '2026-12-28']);
    expect(addUtcDays('2026-12-01', -1)).toBe('2026-11-30');
    expect(toIsoDate('2026-12-27T18:00:00.000Z')).toBe('2026-12-27');
    expect(isExitedEmployment('RESIGNED')).toBe(true);
    expect(isExitedEmployment('ACTIVE')).toBe(false);
  });
});

describe('scheduleFromParts', () => {
  test('prefers roster override, then assignment, then default shift', () => {
    const assignment = {
      inchargeId: 'inc-1',
      shiftTemplateId: { _id: 'asg', name: 'Night', startTime: '22:00', endTime: '06:00', weeklyOffDays: [0] },
    };
    const defaultShift = { _id: 'def', name: 'Morning', startTime: '09:00', endTime: '18:00', weeklyOffDays: [0] };

    const assigned = scheduleFromParts({
      dateString: '2026-12-28',
      roster: null,
      assignment,
      defaultShift,
    });
    expect(assigned.source).toBe('ASSIGNMENT');
    expect(assigned.shiftName).toBe('Night');
    expect(assigned.startTime).toBe('22:00');

    const overridden = scheduleFromParts({
      dateString: '2026-12-28',
      roster: { date: '2026-12-28', isDayOff: true, shiftId: null },
      assignment,
      defaultShift,
    });
    expect(overridden.source).toBe('ROSTER');
    expect(overridden.isDayOff).toBe(true);
  });
});
