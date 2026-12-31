import {
  applyNegativePayGuard,
  computeLateDeduction,
  computeLateDeductionForRecords,
  computeOvertimePayForRecords,
  computeTaxAmount,
  countChargeableLates,
  dayRateForDate,
  latePenaltyHits,
  ratesForAttendanceDate,
  resolvedLatePenaltyMode,
  shouldDeferNewJoiner,
} from './payrollPolicyEngine.js';
import { calculateEmployeeMonthlyPay, calculatePayrollUnpaidDays } from '../utils/payrollCalculator.js';
import { availableDays } from './leaveBalance.service.js';
import { DeferredArrears } from '../models/deferredArrears.model.js';
import { payrollMoney, roundMoney, toDecimal128, toMoneyNumber } from '../utils/money.js';

describe('policy engine payroll rules', () => {
  test('(a) zero worked days never produce negative net pay or over-deduct loans', () => {
    const guard = applyNegativePayGuard({
      earningsAfterStatutory: 0,
      loanAndAdvanceDue: 15000,
      negativePayMode: 'FLOOR_ZERO_CARRY_FORWARD',
    });
    expect(guard.netPay).toBe(0);
    expect(guard.recoveredLoanAndAdvance).toBe(0);
    expect(guard.unrecoveredDeductions).toBe(15000);
    expect(guard.netPay).toBeGreaterThanOrEqual(0);
  });

  test('(b) pre-joining absences stay outside the active unpaid window', () => {
    const result = calculatePayrollUnpaidDays({
      attendanceRecords: [
        { date: '2026-12-02', status: 'ABSENT' },
        { date: '2026-12-15', status: 'PRESENT' },
        { date: '2026-12-16', status: 'PRESENT' },
        { date: '2026-12-17', status: 'PRESENT' },
        { date: '2026-12-18', status: 'PRESENT' },
        { date: '2026-12-19', status: 'PRESENT' },
        { date: '2026-12-21', status: 'ABSENT' },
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
    expect(result.unexcusedAbsentDays).toBe(1);
  });

  test('(c) 20th-of-month joiner is prorated unless deferred arrears is enabled', () => {
    const prorata = calculateEmployeeMonthlyPay({
      employee: { dateOfJoining: '2026-12-20', salaryStructure: { basicSalary: 31000, allowances: 0 } },
      companyConfig: { settings: { salaryCalculationBasis: 'CALENDAR_DAYS' } },
      year: 2026,
      month: 12,
    });
    expect(prorata.payableDays).toBe(12);
    expect(prorata.earnedGrossPay).toBe(12000);

    expect(shouldDeferNewJoiner({
      employee: { dateOfJoining: '2026-12-20' },
      year: 2026,
      month: 12,
      payrollPolicy: { deferPostCutoffToNextCycle: false, newJoinerCutoffDay: 15 },
    })).toBe(false);

    expect(shouldDeferNewJoiner({
      employee: { dateOfJoining: '2026-12-20' },
      year: 2026,
      month: 12,
      payrollPolicy: { deferPostCutoffToNextCycle: true, newJoinerCutoffDay: 15 },
    })).toBe(true);
  });

  test('(d) three lates warn, fourth late cuts, waived late is excluded', () => {
    expect(resolvedLatePenaltyMode({})).toBe('MINUTE');
    expect(resolvedLatePenaltyMode({ penaltyMode: 'MINUTE' })).toBe('MINUTE');
    expect(latePenaltyHits(3, { penaltyAfterLates: 3, everyNthLate: 1 })).toBe(0);
    expect(latePenaltyHits(4, { penaltyAfterLates: 3, everyNthLate: 1 })).toBe(1);

    const records = [
      { lateMinutes: 12 },
      { lateMinutes: 8 },
      { lateMinutes: 20 },
      { lateMinutes: 15, lateWaived: true },
    ];
    expect(countChargeableLates(records)).toBe(3);

    const minuteDefault = computeLateDeduction({
      latePolicy: { penaltyMode: 'MINUTE' },
      lateMinutesTotal: 40,
      lateCount: 3,
      perMinuteRate: 2,
      perDayRate: 1000,
    });
    expect(minuteDefault.amount).toBe(80);

    const fourthCut = computeLateDeduction({
      latePolicy: { penaltyMode: 'DAY_CUT', penaltyAfterLates: 3, everyNthLate: 1, penaltyUnitDays: 1 },
      lateMinutesTotal: 40,
      lateCount: 4,
      perMinuteRate: 2,
      perDayRate: 1000,
    });
    expect(fourthCut.amount).toBe(1000);
  });

  test('(d2) mid-month promotion uses the salary rate on each late and overtime date', () => {
    const rateByDate = new Map([
      ['2026-12-10', { dayRate: 1000 }],
      ['2026-12-20', { dayRate: 2000 }],
    ]);
    const rateForDate = (dateKey) => ratesForAttendanceDate({
      rateByDate,
      dateKey,
      fallbackPerDayRate: 3000,
      minuteRateForDay: (dayRate) => dayRate / 8 / 60,
    });

    expect(dayRateForDate({ rateByDate, dateKey: '2026-12-10', fallbackPerDayRate: 3000 })).toBe(1000);
    expect(dayRateForDate({ rateByDate, dateKey: '2026-12-20', fallbackPerDayRate: 3000 })).toBe(2000);

    const late = computeLateDeductionForRecords({
      records: [
        { date: '2026-12-10', lateMinutes: 8 },
        { date: '2026-12-20', lateMinutes: 8 },
      ],
      latePolicy: { penaltyMode: 'MINUTE' },
      rateForDate,
    });
    expect(late.amount).toBe(roundMoney(8 * (1000 / 8 / 60) + 8 * (2000 / 8 / 60)));
    expect(late.amount).not.toBe(roundMoney(16 * (3000 / 8 / 60)));

    const overtime = computeOvertimePayForRecords({
      records: [
        { date: '2026-12-10', overtimeMinutes: 60, overtimeStatus: 'APPROVED' },
        { date: '2026-12-20', overtimeMinutes: 60, overtimeStatus: 'APPROVED' },
      ],
      overtimePolicy: { weekdayMultiplier: 1, requiresApproval: true },
      fallbackMultiplier: 1,
      weeklyOffDays: [],
      holidays: [],
      rateForDate,
    });
    expect(overtime.overtimePay).toBe(roundMoney(60 * (1000 / 8 / 60) + 60 * (2000 / 8 / 60)));
    expect(overtime.overtimePay).not.toBe(roundMoney(120 * (3000 / 8 / 60)));

    const dayCut = computeLateDeductionForRecords({
      records: [
        { date: '2026-12-10', lateMinutes: 5 },
        { date: '2026-12-11', lateMinutes: 5 },
        { date: '2026-12-12', lateMinutes: 5 },
        { date: '2026-12-20', lateMinutes: 5 },
      ],
      latePolicy: { penaltyMode: 'DAY_CUT', penaltyAfterLates: 3, everyNthLate: 1, penaltyUnitDays: 1 },
      rateForDate,
    });
    expect(dayCut.amount).toBe(2000);
    expect(dayCut.amount).not.toBe(3000);
  });

  test('(e) leave bucket debit uses remaining minus pending', () => {
    expect(availableDays({ remaining: 10, pending: 2 })).toBe(8);
    const split = calculatePayrollUnpaidDays({
      leaveRequests: [{
        _id: 'leave-1',
        startDate: '2026-12-21',
        endDate: '2026-12-23',
        totalDays: 3,
        paidDays: 1,
        unpaidDays: 2,
        leaveTypeId: { isPaid: true },
      }],
      attendanceRecords: [],
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      asOfDate: '2026-12-31',
      companyConfig: { settings: { deductAbsentDays: false, weeklyOffDays: [0, 6] } },
    });
    expect(split.approvedUnpaidLeaveDays).toBe(2);
  });

  test('(f) tax is computed on taxable gross before loan or advance recovery', () => {
    const taxableGross = 50000;
    const tax = computeTaxAmount({ taxMode: 'FLAT_PERCENT', taxFlatPercent: 10, taxableGross, slabTax: 0 });
    const afterTax = taxableGross - tax;
    const guard = applyNegativePayGuard({
      earningsAfterStatutory: afterTax,
      loanAndAdvanceDue: 8000,
      negativePayMode: 'FLOOR_ZERO_CARRY_FORWARD',
    });
    expect(tax).toBe(5000);
    expect(guard.recoveredLoanAndAdvance).toBe(8000);
    expect(guard.netPay).toBe(37000);
  });

  test('(g) lock recovers only affordable loan amounts and never emits negative net', () => {
    const partial = applyNegativePayGuard({
      earningsAfterStatutory: 3000,
      loanAndAdvanceDue: 8000,
      negativePayMode: 'FLOOR_ZERO_CARRY_FORWARD',
    });
    expect(partial.recoveredLoanAndAdvance).toBe(3000);
    expect(partial.unrecoveredDeductions).toBe(5000);
    expect(partial.netPay).toBe(0);

    const skip = applyNegativePayGuard({
      earningsAfterStatutory: 3000,
      loanAndAdvanceDue: 8000,
      negativePayMode: 'SKIP_LOAN_DEDUCTION',
    });
    expect(skip.recoveredLoanAndAdvance).toBe(0);
    expect(skip.netPay).toBe(3000);

    const hold = applyNegativePayGuard({
      earningsAfterStatutory: 3000,
      loanAndAdvanceDue: 8000,
      negativePayMode: 'HOLD_PAYSLIP',
    });
    expect(hold.hold).toBe(true);
    expect(hold.netPay).toBeGreaterThanOrEqual(0);
  });
});

describe('payslip and disbursement money conversion', () => {
  test('calculator and policy engine share Decimal128 rounding', () => {
    const samples = [1.005, 1.015, 2580.645, 30000 * 20 / 29, 32000 * 4 / 31];
    for (const sample of samples) {
      expect(payrollMoney(sample)).toBe(roundMoney(sample));
      expect(toDecimal128(payrollMoney(sample)).toString()).toBe(roundMoney(sample).toFixed(2));
    }
    const calculatorAmount = calculateEmployeeMonthlyPay({
      employee: {
        dateOfJoining: '2024-02-10T00:00:00.000Z',
        salaryStructure: { basicSalary: 30000, allowances: 0 },
      },
      companyConfig: { settings: { salaryCalculationBasis: 'CALENDAR_DAYS' } },
      year: 2024,
      month: 2,
    }).earnedGrossPay;
    expect(toMoneyNumber(toDecimal128(calculatorAmount))).toBe(payrollMoney(calculatorAmount));
    const late = computeLateDeduction({
      latePolicy: { penaltyMode: 'MINUTE' },
      lateMinutesTotal: 3,
      perMinuteRate: 0.335,
    });
    expect(late.amount).toBe(payrollMoney(3 * 0.335));
    expect(toDecimal128(late.amount).toString()).toBe(payrollMoney(late.amount).toFixed(2));
  });

  test('deferred arrears keep one row per employee source month', () => {
    const unique = DeferredArrears.schema.indexes().find(([fields, options]) => (
      fields.companyId === 1
      && fields.employeeId === 1
      && fields.sourceYear === 1
      && fields.sourceMonth === 1
      && options?.unique
    ));
    expect(unique).toBeTruthy();
  });
});
