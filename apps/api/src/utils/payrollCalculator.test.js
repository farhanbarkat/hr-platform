import {
  buildSalarySegments,
  calculateEmployeeMonthlyPay,
  calculateEmployeeMonthlyPayWithSalaryHistory,
  calculatePayrollNetPay,
  calculatePayrollUnpaidDays,
  payrollEligibility,
  resolveEffectiveSalary,
  payrollSkipReason,
} from './payrollCalculator.js';

const employee = {
  dateOfJoining: '2024-02-10T00:00:00.000Z',
  salaryStructure: { basicSalary: 30000, allowances: 0 },
};

test('prorates calendar days inclusively and handles leap years', () => {
  const result = calculateEmployeeMonthlyPay({
    employee,
    companyConfig: { settings: { salaryCalculationBasis: 'CALENDAR_DAYS' } },
    year: 2024,
    month: 2,
  });

  expect(result.totalBasisDays).toBe(29);
  expect(result.payableDays).toBe(20);
  expect(result.earnedGrossPay).toBe(20689.66); // 30000 * 20 / 29
});

test('counts working days while excluding configured weekly offs and holidays', () => {
  const result = calculateEmployeeMonthlyPay({
    employee: { ...employee, joiningDate: '2024-01-01T00:00:00.000Z' },
    companyConfig: {
      settings: {
        salaryCalculationBasis: 'WORKING_DAYS',
        weeklyOffDays: [0, 6],
        holidays: ['2024-01-01T00:00:00.000Z'],
      },
    },
    year: 2024,
    month: 1,
  });

  expect(result.totalBasisDays).toBe(22);
  expect(result.payableDays).toBe(22);
  expect(result.perDayRate).toBe(1363.64);
});

test('uses fixed unpaid fine and caps loan EMI at available pay', () => {
  const result = calculateEmployeeMonthlyPay({
    employee: { salaryStructure: { basicSalary: 10000, allowances: 0 } },
    companyConfig: {
      settings: {
        salaryCalculationBasis: 'CALENDAR_DAYS',
        unpaidLeaveFineType: 'FIXED_AMOUNT',
        unpaidLeaveFixedFine: 250,
      },
    },
    year: 2024,
    month: 1,
    unpaidDays: 2,
    loanEmi: 20000,
  });

  expect(result.unpaidLeaveDeduction).toBe(500);
  expect(result.loanEmiDeduction).toBe(9500);
  expect(result.netPay).toBe(0);
});

test('deducts approved unpaid leave but exempts approved paid leave from absence deductions', () => {
  const result = calculatePayrollUnpaidDays({
    leaveRequests: [
      {
        _id: 'unpaid-half-day',
        startDate: '2024-01-08T00:00:00.000Z',
        endDate: '2024-01-08T00:00:00.000Z',
        dayType: 'HALF_FIRST',
        leaveTypeId: { isPaid: true },
        isUnpaidOverride: true,
      },
      {
        _id: 'paid-day',
        startDate: '2024-01-09T00:00:00.000Z',
        endDate: '2024-01-09T00:00:00.000Z',
        dayType: 'FULL',
        leaveTypeId: { isPaid: true },
      },
    ],
    attendanceRecords: [
      { date: '2024-01-08', status: 'HALF_DAY' },
      { date: '2024-01-09', status: 'ABSENT' },
      { date: '2024-01-10', status: 'ABSENT' },
    ],
    periodStart: '2024-01-08',
    periodEnd: '2024-01-10',
    asOfDate: '2024-01-31',
    companyConfig: { settings: { deductAbsentDays: true, weeklyOffDays: [0] } },
  });

  expect(result.approvedUnpaidLeaveDays).toBe(0.5);
  expect(result.unexcusedAbsentDays).toBe(1);
  expect(result.presentDays).toBe(0.5);
  expect(result.absentDays).toBe(1);
  expect(result.totalDeductionDays).toBe(1.5);
  expect(result.unpaidDaysByDate).toEqual([
    { date: '2024-01-08', units: 0.5, reason: 'UNPAID_LEAVE' },
    { date: '2024-01-10', units: 1, reason: 'UNEXCUSED_ABSENCE' },
  ]);
});

test('prorates a half-month of approved unpaid leave from monthly salary', () => {
  const result = calculateEmployeeMonthlyPay({
    employee: { salaryStructure: { basicSalary: 31000, allowances: 0 } },
    companyConfig: { settings: { salaryCalculationBasis: 'CALENDAR_DAYS' } },
    year: 2024,
    month: 1,
    unpaidDays: 15,
  });

  expect(result.unpaidLeaveDeduction).toBe(15000);
  expect(result.netPay).toBe(16000);
});

test('deducts approved unpaid leave even when general absence deductions are disabled', () => {
  const result = calculatePayrollUnpaidDays({
    leaveRequests: [{
      startDate: '2024-01-08T00:00:00.000Z',
      endDate: '2024-01-08T00:00:00.000Z',
      dayType: 'HALF_SECOND',
      leaveTypeId: { isPaid: false },
    }],
    periodStart: '2024-01-01',
    periodEnd: '2024-01-31',
    companyConfig: { settings: { deductAbsentDays: false } },
  });

  expect(result.approvedUnpaidLeaveDays).toBe(0.5);
  expect(result.unexcusedAbsentDays).toBe(0);
  expect(result.totalDeductionDays).toBe(0.5);
  expect(result.unpaidDaysByDate).toEqual([
    { date: '2024-01-08', units: 0.5, reason: 'UNPAID_LEAVE' },
  ]);
});

test('counts unpaid leave using the configured working-day basis and month overlap', () => {
  const result = calculatePayrollUnpaidDays({
    leaveRequests: [{
      startDate: '2024-01-27T00:00:00.000Z',
      endDate: '2024-02-02T00:00:00.000Z',
      dayType: 'FULL',
      leaveTypeId: { isPaid: false },
    }],
    periodStart: '2024-02-01',
    periodEnd: '2024-02-29',
    companyConfig: {
      settings: {
        salaryCalculationBasis: 'WORKING_DAYS',
        weeklyOffDays: [0, 6],
        holidays: ['2024-02-01T00:00:00.000Z'],
        deductAbsentDays: false,
      },
    },
  });

  expect(result.approvedUnpaidLeaveDays).toBe(1);
  expect(result.totalDeductionDays).toBe(1);
});

test('calendar-day unpaid leave does not deduct weekly offs or holidays', () => {
  const result = calculatePayrollUnpaidDays({
    leaveRequests: [{
      startDate: '2026-12-19T00:00:00.000Z',
      endDate: '2026-12-21T00:00:00.000Z',
      dayType: 'FULL',
      leaveTypeId: { isPaid: false },
    }],
    periodStart: '2026-12-19',
    periodEnd: '2026-12-21',
    asOfDate: '2026-12-21',
    companyConfig: {
      settings: {
        salaryCalculationBasis: 'CALENDAR_DAYS',
        weeklyOffDays: [0],
        holidays: ['2026-12-21'],
        deductAbsentDays: false,
      },
    },
  });

  // 19 Saturday charged, 20 Sunday and 21 holiday stay paid.
  expect(result.approvedUnpaidLeaveDays).toBe(1);
  expect(result.unpaidDaysByDate).toEqual([
    { date: '2026-12-19', units: 1, reason: 'UNPAID_LEAVE' },
  ]);
});

test('counts a working day with no punch as absent and ignores weekly offs and future days', () => {
  const result = calculatePayrollUnpaidDays({
    attendanceRecords: [{ date: '2026-12-14', status: 'PRESENT' }],
    periodStart: '2026-12-14',
    periodEnd: '2026-12-20',
    asOfDate: '2026-12-18',
    companyConfig: { settings: { deductAbsentDays: true, weeklyOffDays: [0] } },
  });

  // 14 present, 15-18 absent, 19-20 are after as-of, 20 is also Sunday.
  expect(result.presentDays).toBe(1);
  expect(result.unexcusedAbsentDays).toBe(4);
  expect(result.unpaidDaysByDate.map((day) => day.date)).toEqual([
    '2026-12-15',
    '2026-12-16',
    '2026-12-17',
    '2026-12-18',
  ]);
});

test('a full month with no punches does not pay the full monthly salary', () => {
  const unpaid = calculatePayrollUnpaidDays({
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    asOfDate: '2026-12-31',
    companyConfig: { settings: { deductAbsentDays: true, weeklyOffDays: [0], salaryCalculationBasis: 'CALENDAR_DAYS' } },
  });
  const pay = calculateEmployeeMonthlyPay({
    employee: { dateOfJoining: '2026-12-01', salaryStructure: { basicSalary: 20000, allowances: 12000 } },
    companyConfig: { settings: { salaryCalculationBasis: 'CALENDAR_DAYS', weeklyOffDays: [0] } },
    year: 2026,
    month: 12,
    unpaidDays: unpaid.totalDeductionDays,
  });

  expect(unpaid.presentDays).toBe(0);
  expect(unpaid.unexcusedAbsentDays).toBe(27); // 31 days minus 4 Sundays
  expect(pay.earnedGrossPay).toBe(32000);
  expect(pay.netPay).toBeLessThan(32000);
  expect(pay.netPay).toBe(4129.03); // 4 paid Sundays * (32000 / 31)
});

test('does not deduct absences when the company turned absence deduction off', () => {
  const result = calculatePayrollUnpaidDays({
    periodStart: '2026-12-14',
    periodEnd: '2026-12-15',
    asOfDate: '2026-12-21',
    companyConfig: { settings: { deductAbsentDays: false, weeklyOffDays: [0] } },
  });
  expect(result.absentDays).toBe(2);
  expect(result.unexcusedAbsentDays).toBe(0);
  expect(result.absenceDeductionEnabled).toBe(false);
});

test('marks negative take-home pay for review before clamping it to zero', () => {
  expect(calculatePayrollNetPay(1000, 1200)).toEqual({
    calculatedNetPay: -200,
    netPay: 0,
    needsReview: true,
  });
});


describe('mid-month proration', () => {
  const calendar = { settings: { salaryCalculationBasis: 'CALENDAR_DAYS', weeklyOffDays: [0] } };
  const salary = { salaryStructure: { basicSalary: 25000, allowances: 6000 } }; // gross 31000

  test('full month pays exactly the monthly gross', () => {
    const r = calculateEmployeeMonthlyPay({
      employee: { ...salary, dateOfJoining: '2023-05-01T00:00:00.000Z' },
      companyConfig: calendar, year: 2026, month: 12,
    });
    expect(r.payableDays).toBe(31);
    expect(r.earnedGrossPay).toBe(31000);
  });

  test('joiner: pays from joining date to month end (time of day ignored)', () => {
    const r = calculateEmployeeMonthlyPay({
      employee: { ...salary, dateOfJoining: '2026-12-10T14:30:00.000Z' },
      companyConfig: calendar, year: 2026, month: 12,
    });
    expect(r.payableDays).toBe(22); // 10..31
    expect(r.earnedGrossPay).toBe(22000);
  });

  test('leaver: pays from the 1st up to and including the last working date', () => {
    const r = calculateEmployeeMonthlyPay({
      employee: { ...salary, dateOfJoining: '2022-01-01', lastWorkingDate: '2026-12-15T18:00:00.000Z', employmentStatus: 'RESIGNED' },
      companyConfig: calendar, year: 2026, month: 12,
    });
    expect(r.payableDays).toBe(15);
    expect(r.earnedGrossPay).toBe(15000);
  });

  test('joiner hired on the 21st is paid only through the 22nd when payroll runs that day', () => {
    const r = calculateEmployeeMonthlyPay({
      employee: { ...salary, dateOfJoining: '2026-12-21' },
      companyConfig: calendar, year: 2026, month: 12,
      asOfDate: '2026-12-22',
    });
    expect(r.payableDays).toBe(2);
    expect(r.earnedGrossPay).toBe(2000);
  });

  test('a closed month is not cut off by a later calculation day', () => {
    const r = calculateEmployeeMonthlyPay({
      employee: { ...salary, dateOfJoining: '2023-05-01' },
      companyConfig: calendar, year: 2026, month: 11,
      asOfDate: '2026-12-22',
    });
    expect(r.payableDays).toBe(30);
    expect(r.earnedGrossPay).toBe(31000);
  });

  test('a joiner hired after the calculation day is not on this payroll yet', () => {
    const result = payrollEligibility({ dateOfJoining: '2026-12-23' }, 2026, 12, '2026-12-22');
    expect(result.eligible).toBe(false);
  });

  test('joined and left in the same month', () => {
    const r = calculateEmployeeMonthlyPay({
      employee: { ...salary, dateOfJoining: '2026-12-05', lastWorkingDate: '2026-12-09' },
      companyConfig: calendar, year: 2026, month: 12,
    });
    expect(r.payableDays).toBe(5);
    expect(r.earnedGrossPay).toBe(5000);
  });

  test('working-day basis counts the joining day itself', () => {
    const r = calculateEmployeeMonthlyPay({
      employee: { ...salary, dateOfJoining: '2026-12-14T09:00:00.000Z' }, // Monday
      companyConfig: { settings: { salaryCalculationBasis: 'WORKING_DAYS', weeklyOffDays: [0, 6] } },
      year: 2026, month: 12,
    });
    expect(r.totalBasisDays).toBe(23);
    expect(r.payableDays).toBe(14); // 14..31 weekdays
  });

  test('unpaid days are charged at gross / month days and capped at payable days', () => {
    const r = calculateEmployeeMonthlyPay({
      employee: { ...salary, dateOfJoining: '2026-12-29' },
      companyConfig: calendar, year: 2026, month: 12, unpaidDays: 10,
    });
    expect(r.payableDays).toBe(3);
    expect(r.unpaidLeaveDeduction).toBe(3000);
    expect(r.netPay).toBe(0);
  });

  test('absences before joining are not deducted when the window is the active period', () => {
    const r = calculatePayrollUnpaidDays({
      attendanceRecords: [
        { date: '2026-12-02', status: 'ABSENT' }, // before joining
        { date: '2026-12-15', status: 'PRESENT' },
        { date: '2026-12-16', status: 'PRESENT' },
        { date: '2026-12-17', status: 'PRESENT' },
        { date: '2026-12-18', status: 'PRESENT' },
        { date: '2026-12-19', status: 'PRESENT' },
        { date: '2026-12-21', status: 'ABSENT' }, // after joining
        { date: '2026-12-22', status: 'PRESENT' },
        { date: '2026-12-23', status: 'PRESENT' },
        { date: '2026-12-24', status: 'PRESENT' },
        { date: '2026-12-25', status: 'PRESENT' },
        { date: '2026-12-26', status: 'PRESENT' },
        { date: '2026-12-28', status: 'PRESENT' },
        { date: '2026-12-29', status: 'PRESENT' },
        { date: '2026-12-30', status: 'PRESENT' },
        { date: '2026-12-31', status: 'PRESENT' },
      ],
      periodStart: '2026-12-15',
      periodEnd: '2026-12-31',
      asOfDate: '2026-12-31',
      companyConfig: { settings: { deductAbsentDays: true, weeklyOffDays: [0] } },
    });
    expect(r.unexcusedAbsentDays).toBe(1);
  });

  test('eligibility: future joiner, past leaver, final month, missing exit date', () => {
    expect(payrollEligibility({ dateOfJoining: '2027-01-03' }, 2026, 12).eligible).toBe(false);
    expect(payrollEligibility({ dateOfJoining: '2020-01-01', lastWorkingDate: '2026-11-30', employmentStatus: 'RESIGNED' }, 2026, 12).eligible).toBe(false);
    expect(payrollEligibility({ dateOfJoining: '2020-01-01', lastWorkingDate: '2026-12-01', employmentStatus: 'TERMINATED' }, 2026, 12).eligible).toBe(true);
    expect(payrollEligibility({ dateOfJoining: '2020-01-01', employmentStatus: 'RESIGNED' }, 2026, 12).reason).toBe('MISSING_EXIT_DATE');
  });
});

describe('resolveEffectiveSalary', () => {
  const company = {
    payrollDefaults: {
      defaultBasicPay: 40000,
      allowances: [{ name: 'House Rent', percentOfBasic: 45 }, { name: 'Medical', percentOfBasic: 10 }],
    },
  };

  test('prefers the employee salary structure', () => {
    const r = resolveEffectiveSalary({
      structure: { basicPay: { toString: () => '60000' }, allowances: [{ amount: { toString: () => '5000' } }] },
      employee: { basicSalary: 1 },
      company,
    });
    expect(r).toEqual({ source: 'SALARY_STRUCTURE', basicSalary: 60000, allowances: 5000 });
  });

  test('falls back to basic salary on the employee record', () => {
    expect(resolveEffectiveSalary({ employee: { basicSalary: 30000 }, company }).source).toBe('EMPLOYEE_RECORD');
  });

  test('falls back to the company default basic pay without adding allowances', () => {
    expect(resolveEffectiveSalary({ employee: { basicSalary: 0 }, company }))
      .toEqual({ source: 'COMPANY_DEFAULT', basicSalary: 40000, allowances: 0 });
  });

  test('returns null when nothing is configured', () => {
    expect(resolveEffectiveSalary({ employee: {}, company: { payrollDefaults: {} } })).toBeNull();
  });
});

describe('payrollSkipReason', () => {
  test('Company Admin without a salary is skipped, not blocking', () => {
    expect(payrollSkipReason({ employee: { userId: { role: 'COMPANY_ADMIN' } }, salary: null })).toBe('OWNER_WITHOUT_SALARY');
  });
  test('Company Admin with a salary is paid', () => {
    expect(payrollSkipReason({ employee: { userId: { role: 'COMPANY_ADMIN' } }, salary: { basicSalary: 1 } })).toBeNull();
  });
  test('regular employee without salary is not skipped (readiness blocks instead)', () => {
    expect(payrollSkipReason({ employee: { userId: { role: 'HR' } }, salary: null })).toBeNull();
  });
  test('exclude-from-payroll flag always skips', () => {
    expect(payrollSkipReason({ employee: { excludeFromPayroll: true, userId: { role: 'EMPLOYEE' } }, salary: { basicSalary: 1 } })).toBe('EXCLUDED_FROM_PAYROLL');
  });
});

describe('final settlement prevents double pay', () => {
  const settled = {
    userId: { role: 'EMPLOYEE' },
    finalSettlementPayslipId: 'payslip-1',
    finalSettlementPeriod: { year: 2026, month: 12 },
  };
  test('skipped in the F&F month and later months', () => {
    expect(payrollSkipReason({ employee: settled, salary: { basicSalary: 1 }, year: 2026, month: 12 })).toBe('FINAL_SETTLEMENT_ISSUED');
    expect(payrollSkipReason({ employee: settled, salary: { basicSalary: 1 }, year: 2027, month: 1 })).toBe('FINAL_SETTLEMENT_ISSUED');
  });
  test('still paid in earlier months (e.g. recalculating November)', () => {
    expect(payrollSkipReason({ employee: settled, salary: { basicSalary: 1 }, year: 2026, month: 11 })).toBeNull();
  });
});

describe('mid-month salary change proration', () => {
  const structures = [
    { _id: 'old', basicPay: 30000, allowances: [], effectiveFrom: '2024-01-01T00:00:00.000Z' },
    { _id: 'new', basicPay: 60000, allowances: [], effectiveFrom: '2024-01-16T00:00:00.000Z' },
  ];

  test('splits calendar days between old and new rates', () => {
    const result = buildSalarySegments({
      structures,
      employee: { dateOfJoining: '2024-01-01T00:00:00.000Z' },
      company: {},
      activeStart: new Date(Date.UTC(2024, 0, 1)),
      activeEnd: new Date(Date.UTC(2024, 0, 31)),
      year: 2024,
      month: 1,
      calculationBasis: 'CALENDAR_DAYS',
    });

    expect(result.totalBasisDays).toBe(31);
    expect(result.payableDays).toBe(31);
    expect(result.segments).toHaveLength(2);
    const oldSeg = result.segments.find((s) => s.basicSalary === 30000);
    const newSeg = result.segments.find((s) => s.basicSalary === 60000);
    expect(oldSeg.days).toBe(15);
    expect(newSeg.days).toBe(16);
    // 30000*15/31 + 60000*16/31
    expect(result.earnedGrossPay).toBe(45483.87);
  });

  test('salary history also pays a 21st joiner only through the calculation day', () => {
    const result = calculateEmployeeMonthlyPayWithSalaryHistory({
      employee: { dateOfJoining: '2026-12-21', salaryStructure: { basicSalary: 20000, allowances: 2000 } },
      companyConfig: { settings: { salaryCalculationBasis: 'CALENDAR_DAYS' } },
      year: 2026,
      month: 12,
      asOfDate: '2026-12-22',
    });
    expect(result.payableDays).toBe(2);
    expect(result.earnedGrossPay).toBe(1419.35);
  });

  test('calculateEmployeeMonthlyPayWithSalaryHistory uses segmented gross', () => {
    const result = calculateEmployeeMonthlyPayWithSalaryHistory({
      employee: { dateOfJoining: '2024-01-01T00:00:00.000Z' },
      companyConfig: { settings: { salaryCalculationBasis: 'CALENDAR_DAYS' } },
      year: 2024,
      month: 1,
      structures,
    });
    expect(result.salarySegments.length).toBe(2);
    expect(result.earnedGrossPay).toBe(45483.87);
  });

  test('unpaid leave uses the salary rate active on that day (not blended)', () => {
    // 30-day month: 1–15 @ 30,000 → 1,000/day; 16–30 @ 60,000 → 2,000/day
    const aprilStructures = [
      { _id: 'old', basicPay: 30000, allowances: [], effectiveFrom: '2024-04-01T00:00:00.000Z' },
      { _id: 'new', basicPay: 60000, allowances: [], effectiveFrom: '2024-04-16T00:00:00.000Z' },
    ];
    const early = calculateEmployeeMonthlyPayWithSalaryHistory({
      employee: { dateOfJoining: '2024-04-01T00:00:00.000Z' },
      companyConfig: { settings: { salaryCalculationBasis: 'CALENDAR_DAYS' } },
      year: 2024,
      month: 4,
      unpaidDaysByDate: [
        { date: '2024-04-05', units: 1 },
        { date: '2024-04-06', units: 1 },
      ],
      structures: aprilStructures,
    });
    expect(early.unpaidLeaveDeduction).toBe(2000);

    const late = calculateEmployeeMonthlyPayWithSalaryHistory({
      employee: { dateOfJoining: '2024-04-01T00:00:00.000Z' },
      companyConfig: { settings: { salaryCalculationBasis: 'CALENDAR_DAYS' } },
      year: 2024,
      month: 4,
      unpaidDaysByDate: [
        { date: '2024-04-20', units: 1 },
        { date: '2024-04-21', units: 1 },
      ],
      structures: aprilStructures,
    });
    expect(late.unpaidLeaveDeduction).toBe(4000);
  });
});
