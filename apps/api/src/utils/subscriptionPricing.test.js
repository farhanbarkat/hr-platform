import { getCustomMonthlyPricePkr } from './subscriptionPricing.js';

describe('custom subscription pricing', () => {
  it('calculates the monthly total from custom employee seats', () => {
    expect(getCustomMonthlyPricePkr(1)).toBe(300);
    expect(getCustomMonthlyPricePkr(10)).toBe(3000);
    expect(getCustomMonthlyPricePkr(10000)).toBe(3000000);
  });

  it.each([0, -1, 1.5, 10001, NaN])('rejects invalid employee counts: %s', (employeeCount) => {
    expect(() => getCustomMonthlyPricePkr(employeeCount)).toThrow(RangeError);
  });
});
