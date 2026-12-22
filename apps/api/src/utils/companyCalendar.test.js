import {
  calculatedThroughIso,
  companyTodayIso,
  payrollPeriodStatus,
} from './companyCalendar.js';

test('Pakistan evening is still the same company calendar day', () => {
  expect(companyTodayIso({ timezone: 'Asia/Karachi' }, new Date('2026-12-22T18:30:00.000Z'))).toBe('2026-12-22');
});

test('December is open on the 22nd and closed on 1 January', () => {
  expect(payrollPeriodStatus(2026, 12, '2026-12-22')).toBe('OPEN');
  expect(payrollPeriodStatus(2026, 12, '2026-12-31')).toBe('OPEN');
  expect(payrollPeriodStatus(2026, 12, '2027-01-01')).toBe('CLOSED');
  expect(payrollPeriodStatus(2027, 1, '2026-12-22')).toBe('FUTURE');
});

test('an open month is calculated only through today', () => {
  expect(calculatedThroughIso(2026, 12, '2026-12-22')).toBe('2026-12-22');
  expect(calculatedThroughIso(2026, 12, '2027-01-01')).toBe('2026-12-31');
});
