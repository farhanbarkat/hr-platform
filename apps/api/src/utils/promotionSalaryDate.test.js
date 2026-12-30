import { promotionIsDue, promotionStartIso, salaryEffectiveFromPromotion } from './promotionSalaryDate.js';

describe('promotion Starts from date', () => {
  test('pay and title use the Starts from day, including the same calendar day', () => {
    expect(promotionStartIso('2026-12-31')).toBe('2026-12-31');
    expect(salaryEffectiveFromPromotion('2026-12-31').toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect(promotionIsDue('2026-12-31', '2026-12-31')).toBe(true);
  });

  test('a future Starts from date waits until that company day', () => {
    expect(promotionIsDue('2027-01-05', '2026-12-31')).toBe(false);
    expect(salaryEffectiveFromPromotion(new Date('2027-01-05T00:00:00.000Z')).toISOString()).toBe('2027-01-05T00:00:00.000Z');
  });
});
