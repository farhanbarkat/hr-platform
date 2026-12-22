import { salaryEffectiveFromAcceptance } from './promotionSalaryDate.js';

describe('salaryEffectiveFromAcceptance', () => {
  test('acceptance on the 15th keeps that day on the old salary', () => {
    const effectiveFrom = salaryEffectiveFromAcceptance('2026-12-15T18:40:00.000Z');
    expect(effectiveFrom.toISOString()).toBe('2026-12-16T00:00:00.000Z');
  });
});
