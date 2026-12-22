import { salaryEffectiveFromAcceptance } from './promotionSalaryDate.js';

describe('salaryEffectiveFromAcceptance', () => {
  test('acceptance on the 15th keeps that day on the old salary', () => {
    const effectiveFrom = salaryEffectiveFromAcceptance('2026-12-15T18:40:00.000Z', 'Asia/Karachi');
    expect(effectiveFrom.toISOString()).toBe('2026-12-16T00:00:00.000Z');
  });

  test('a Karachi acceptance after midnight uses the local day, not the UTC day', () => {
    // 16 Dec 2026 01:00 in Karachi is still 15 Dec in UTC.
    const effectiveFrom = salaryEffectiveFromAcceptance('2026-12-15T20:00:00.000Z', 'Asia/Karachi');
    expect(effectiveFrom.toISOString()).toBe('2026-12-17T00:00:00.000Z');
  });
});
