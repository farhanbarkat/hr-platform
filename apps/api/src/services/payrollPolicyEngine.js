import { payrollMoney as roundMoney } from '../utils/money.js';

const EXPLICIT_LATE_MODES = new Set(['NONE', 'DAY_CUT', 'FIXED_AMOUNT', 'LEAVE_DEDUCT']);

export function resolvedLatePenaltyMode(latePolicy = {}) {
  const mode = String(latePolicy.penaltyMode || 'MINUTE').toUpperCase();
  return EXPLICIT_LATE_MODES.has(mode) ? mode : 'MINUTE';
}

export function countChargeableLates(records = []) {
  return records.filter((record) => Number(record.lateMinutes) > 0 && !record.lateWaived).length;
}

export function latePenaltyUnits(lateCount, latePolicy = {}) {
  const after = Number(latePolicy.penaltyAfterLates ?? 0);
  const nth = Math.max(1, Number(latePolicy.everyNthLate || 1));
  if (lateCount <= after) return 0;
  return Math.floor((lateCount - after) / nth) + ((lateCount - after) % nth === 0 ? 0 : 0);
}

/** Number of penalty applications after the free/warning lates. */
export function latePenaltyHits(lateCount, latePolicy = {}) {
  const after = Number(latePolicy.penaltyAfterLates ?? latePolicy.warningAfterLates ?? 0);
  const nth = Math.max(1, Number(latePolicy.everyNthLate || 1));
  if (lateCount <= after) return 0;
  return Math.floor((lateCount - after) / nth);
}

export function computeLateDeduction({
  latePolicy = {},
  lateMinutesTotal = 0,
  lateCount = 0,
  perMinuteRate = 0,
  perDayRate = 0,
}) {
  const mode = resolvedLatePenaltyMode(latePolicy);
  if (mode === 'NONE') return { mode, amount: 0, hits: 0, leaveDays: 0, leaveCode: '' };
  if (mode === 'MINUTE') {
    return { mode, amount: roundMoney(lateMinutesTotal * perMinuteRate), hits: 0, leaveDays: 0, leaveCode: '' };
  }
  const hits = latePenaltyHits(lateCount, latePolicy);
  if (mode === 'DAY_CUT') {
    const days = hits * Number(latePolicy.penaltyUnitDays || 1);
    return { mode, amount: roundMoney(days * perDayRate), hits, leaveDays: 0, leaveCode: '' };
  }
  if (mode === 'FIXED_AMOUNT') {
    return { mode, amount: roundMoney(hits * Number(latePolicy.penaltyFixedAmount || 0)), hits, leaveDays: 0, leaveCode: '' };
  }
  const leaveDays = hits * Number(latePolicy.penaltyUnitDays || 1);
  return {
    mode,
    amount: roundMoney(leaveDays * perDayRate),
    hits,
    leaveDays,
    leaveCode: String(latePolicy.penaltyLeaveCode || 'CASUAL').toUpperCase(),
  };
}

export function overtimeMultiplierForDay({ dateKey, weeklyOffDays = [], holidays = [], overtimePolicy = {}, fallback = 1.5 }) {
  if (overtimePolicy.enabled === false) return 0;
  if ((holidays || []).includes(dateKey)) return Number(overtimePolicy.holidayMultiplier ?? fallback);
  const weekday = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
  if ((weeklyOffDays || []).includes(weekday)) return Number(overtimePolicy.weekendMultiplier ?? fallback);
  return Number(overtimePolicy.weekdayMultiplier ?? fallback);
}

export function joiningDayOfMonth(employee) {
  const raw = employee?.dateOfJoining || employee?.joiningDate;
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return date.getUTCDate();
}

export function shouldDeferNewJoiner({ employee, year, month, payrollPolicy = {} }) {
  if (!payrollPolicy.deferPostCutoffToNextCycle) return false;
  const join = employee?.dateOfJoining || employee?.joiningDate;
  if (!join) return false;
  const date = new Date(join);
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() + 1 !== Number(month)) return false;
  return date.getUTCDate() > Number(payrollPolicy.newJoinerCutoffDay ?? 31);
}

export function applyNegativePayGuard({
  earningsAfterStatutory = 0,
  loanAndAdvanceDue = 0,
  negativePayMode = 'FLOOR_ZERO_CARRY_FORWARD',
}) {
  const available = roundMoney(Math.max(0, earningsAfterStatutory));
  const due = roundMoney(Math.max(0, loanAndAdvanceDue));
  if (available >= due) {
    return {
      recoveredLoanAndAdvance: due,
      unrecoveredDeductions: 0,
      carriedForwardBalance: 0,
      netPay: roundMoney(available - due),
      hold: false,
    };
  }
  if (negativePayMode === 'HOLD_PAYSLIP') {
    return {
      recoveredLoanAndAdvance: 0,
      unrecoveredDeductions: due,
      carriedForwardBalance: due,
      netPay: available,
      hold: true,
    };
  }
  if (negativePayMode === 'SKIP_LOAN_DEDUCTION') {
    return {
      recoveredLoanAndAdvance: 0,
      unrecoveredDeductions: due,
      carriedForwardBalance: due,
      netPay: available,
      hold: false,
    };
  }
  return {
    recoveredLoanAndAdvance: available,
    unrecoveredDeductions: roundMoney(due - available),
    carriedForwardBalance: roundMoney(due - available),
    netPay: 0,
    hold: false,
  };
}

export function computeTaxAmount({ taxMode = 'SLAB', taxFlatPercent = 0, taxableGross = 0, slabTax = 0 }) {
  if (taxMode === 'NONE') return 0;
  if (taxMode === 'FLAT_PERCENT') return roundMoney(Math.max(0, taxableGross) * Number(taxFlatPercent || 0) / 100);
  return roundMoney(Math.max(0, slabTax));
}
