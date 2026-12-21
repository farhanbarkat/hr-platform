import { resolveHireAllowances } from './teamMember.service.js';

describe('resolveHireAllowances', () => {
  test('does not invent allowances when none were given', () => {
    expect(resolveHireAllowances([])).toEqual([]);
    expect(resolveHireAllowances(null)).toEqual([]);
    expect(resolveHireAllowances(undefined)).toEqual([]);
  });

  test('keeps only the allowances entered for that employee', () => {
    expect(resolveHireAllowances([
      { name: 'Fuel', amount: 3000, isTaxable: true },
      { name: '', amount: 1000 },
      { name: 'Medical', amount: 0 },
    ])).toEqual([{ name: 'Fuel', amount: 3000, isTaxable: true }]);
  });
});
