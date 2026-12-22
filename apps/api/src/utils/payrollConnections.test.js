import { calculatePayrollUnpaidDays } from './payrollCalculator.js';
import { mergeHolidayLists, expandHolidayRange } from './payrollHolidays.js';
import { carryForwardDays } from './leaveCarryForward.js';
import { applyVariableSalaryPay, resolvePayrollSalary } from './payrollSalaryType.js';

test('calendar holiday ranges merge with the settings holiday list', () => {
  expect(expandHolidayRange('2026-12-24', '2026-12-26')).toEqual([
    '2026-12-24',
    '2026-12-25',
    '2026-12-26',
  ]);
  expect(mergeHolidayLists([
    ['2026-12-25'],
    [{ startDate: '2026-12-31T00:00:00.000Z', endDate: '2027-01-01T00:00:00.000Z' }],
  ])).toEqual(['2026-12-25', '2026-12-31', '2027-01-01']);
});

test('a Pakistan midnight holiday stays on the company calendar day', () => {
  expect(mergeHolidayLists(
    [[{ startDate: '2026-12-24T19:00:00.000Z', endDate: '2026-12-24T19:00:00.000Z' }]],
    'Asia/Karachi',
  )).toEqual(['2026-12-25']);
});

test('a merged holiday is not an unpaid absence', () => {
  const holidays = mergeHolidayLists([[{ startDate: '2026-12-25', endDate: '2026-12-25' }]]);
  const result = calculatePayrollUnpaidDays({
    attendanceRecords: [],
    periodStart: '2026-12-25',
    periodEnd: '2026-12-25',
    asOfDate: '2026-12-25',
    companyConfig: { settings: { deductAbsentDays: true, weeklyOffDays: [], holidays } },
  });
  expect(result.absentDays).toBe(0);
  expect(result.unexcusedAbsentDays).toBe(0);
});

test('missing attendance policy warn counts the day and does not deduct it', () => {
  const result = calculatePayrollUnpaidDays({
    attendanceRecords: [{ date: '2026-12-22', status: 'ABSENT' }],
    periodStart: '2026-12-21',
    periodEnd: '2026-12-22',
    asOfDate: '2026-12-22',
    companyConfig: {
      settings: {
        deductAbsentDays: true,
        missingAttendancePolicy: 'warn',
        weeklyOffDays: [],
      },
    },
  });
  expect(result.absentDays).toBe(2);
  expect(result.unexcusedAbsentDays).toBe(1);
  expect(result.unpaidDaysByDate).toEqual([
    { date: '2026-12-22', units: 1, reason: 'UNEXCUSED_ABSENCE' },
  ]);
});

test('missing attendance policy deduct reduces pay for a day with no punch', () => {
  const result = calculatePayrollUnpaidDays({
    attendanceRecords: [],
    periodStart: '2026-12-21',
    periodEnd: '2026-12-21',
    asOfDate: '2026-12-21',
    companyConfig: {
      settings: {
        deductAbsentDays: true,
        missingAttendancePolicy: 'deduct',
        weeklyOffDays: [],
      },
    },
  });
  expect(result.unexcusedAbsentDays).toBe(1);
});

test('carry forward keeps unused days up to the leave type limit', () => {
  expect(carryForwardDays(8, 5)).toBe(5);
  expect(carryForwardDays(3, 5)).toBe(3);
  expect(carryForwardDays(-2, 5)).toBe(0);
  expect(carryForwardDays(8, 0)).toBe(0);
});

test('per-unit payroll pays recorded units and does not deduct absences again', () => {
  const salary = resolvePayrollSalary({
    structure: {
      basicPay: 0,
      allowances: [{ amount: 2000 }],
      salaryTypeId: {
        type: 'PER_UNIT',
        name: 'Hourly',
        perUnitConfig: { unitLabel: 'hour', ratePerUnit: 500 },
      },
    },
    employee: {},
    company: {},
  });
  expect(salary.payMode).toBe('PER_UNIT');

  const applied = applyVariableSalaryPay({
    calculation: {
      payableDays: 10,
      totalBasisDays: 31,
      earnedGrossPay: 10000,
      unpaidLeaveDeduction: 1000,
      unpaidLeaveLines: [{ date: '2026-12-02', units: 1, amount: 1000 }],
    },
    salary,
    variableInput: { unitsWorked: 40 },
    loanEmi: 0,
  });
  expect(applied.calculation.earnedGrossPay).toBe(20645.16);
  expect(applied.calculation.unpaidLeaveDeduction).toBe(0);
  expect(applied.earnedBasic).toBe(20000);
});

test('performance payroll adds the month incentive to the prorated base', () => {
  const salary = resolvePayrollSalary({
    structure: {
      basicPay: 40000,
      allowances: [],
      salaryTypeId: {
        type: 'PERFORMANCE_BASED',
        name: 'Sales',
        performanceConfig: { basePay: 30000, bonusPercent: 10, metricSource: 'sales' },
      },
    },
    employee: {},
    company: {},
  });
  const applied = applyVariableSalaryPay({
    calculation: { earnedGrossPay: 30000, monthlyGrossSalary: 30000, unpaidLeaveDeduction: 0 },
    salary,
    variableInput: { metricValue: 20000 },
  });
  expect(applied.calculation.earnedGrossPay).toBe(32000);
  expect(applied.salaryTrace.incentive).toBe(2000);
});

test('variable salary types block payroll until the month figure is recorded', () => {
  expect(() => applyVariableSalaryPay({
    calculation: { earnedGrossPay: 0 },
    salary: { payMode: 'PER_UNIT', ratePerUnit: 100, allowances: 0, unitLabel: 'hour' },
    variableInput: null,
  })).toThrow(/units worked/);
});
