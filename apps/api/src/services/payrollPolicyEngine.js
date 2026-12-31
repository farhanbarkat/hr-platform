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

const dateKeyOf = (value) => String(value || '').slice(0, 10);

/** Day rate active on an attendance/OT date. Falls back only when that date has no segment. */
export function dayRateForDate({ rateByDate, dateKey, fallbackPerDayRate = 0 } = {}) {
  const key = dateKeyOf(dateKey);
  const info = key && rateByDate?.get?.(key);
  if (info && info.dayRate != null && Number.isFinite(Number(info.dayRate))) {
    return Number(info.dayRate);
  }
  return Number(fallbackPerDayRate || 0);
}

export function ratesForAttendanceDate({
  rateByDate,
  dateKey,
  fallbackPerDayRate = 0,
  minuteRateForDay,
} = {}) {
  const perDayRate = dayRateForDate({ rateByDate, dateKey, fallbackPerDayRate });
  const perMinuteRate = typeof minuteRateForDay === 'function'
    ? Number(minuteRateForDay(perDayRate) || 0)
    : 0;
  return { perDayRate, perMinuteRate };
}

/**
 * Late penalties use the salary rate effective on each late date.
 * MINUTE: each late day's minutes × that day's minute rate.
 * DAY_CUT / LEAVE_DEDUCT: each penalty hit uses the day rate of the late that triggered it.
 */
export function computeLateDeductionForRecords({
  records = [],
  latePolicy = {},
  rateForDate,
} = {}) {
  const chargeable = records
    .filter((record) => Number(record.lateMinutes) > 0 && !record.lateWaived)
    .sort((a, b) => dateKeyOf(a.date).localeCompare(dateKeyOf(b.date)));
  const lateCount = chargeable.length;
  const lateMinutesTotal = chargeable.reduce((sum, record) => sum + Number(record.lateMinutes || 0), 0);
  const mode = resolvedLatePenaltyMode(latePolicy);
  const ratesOn = (record) => {
    if (typeof rateForDate !== 'function') return { perDayRate: 0, perMinuteRate: 0 };
    return rateForDate(dateKeyOf(record?.date), record) || { perDayRate: 0, perMinuteRate: 0 };
  };

  if (mode === 'NONE') return { mode, amount: 0, hits: 0, leaveDays: 0, leaveCode: '', lateCount, lateMinutesTotal };

  if (mode === 'MINUTE') {
    const amount = chargeable.reduce((sum, record) => {
      const { perMinuteRate } = ratesOn(record);
      return sum + Number(record.lateMinutes || 0) * Number(perMinuteRate || 0);
    }, 0);
    return { mode, amount: roundMoney(amount), hits: 0, leaveDays: 0, leaveCode: '', lateCount, lateMinutesTotal };
  }

  const hits = latePenaltyHits(lateCount, latePolicy);
  const after = Number(latePolicy.penaltyAfterLates ?? latePolicy.warningAfterLates ?? 0);
  const nth = Math.max(1, Number(latePolicy.everyNthLate || 1));
  const unitDays = Number(latePolicy.penaltyUnitDays || 1);
  let amount = 0;
  let leaveDays = 0;
  for (let hit = 1; hit <= hits; hit += 1) {
    const record = chargeable[after + hit * nth - 1];
    if (mode === 'FIXED_AMOUNT') {
      amount += Number(latePolicy.penaltyFixedAmount || 0);
      continue;
    }
    const { perDayRate } = ratesOn(record);
    leaveDays += unitDays;
    amount += unitDays * Number(perDayRate || 0);
  }

  return {
    mode,
    amount: roundMoney(amount),
    hits,
    leaveDays: mode === 'LEAVE_DEDUCT' ? leaveDays : 0,
    leaveCode: mode === 'LEAVE_DEDUCT' ? String(latePolicy.penaltyLeaveCode || 'CASUAL').toUpperCase() : '',
    lateCount,
    lateMinutesTotal,
  };
}

export function computeMinuteDeductionForRecords({
  records = [],
  minutesField = 'earlyLeaveMinutes',
  rateForDate,
} = {}) {
  return roundMoney(records.reduce((sum, record) => {
    const minutes = Number(record?.[minutesField] || 0);
    if (minutes <= 0) return sum;
    const rates = typeof rateForDate === 'function' ? rateForDate(dateKeyOf(record.date), record) : { perMinuteRate: 0 };
    return sum + minutes * Number(rates?.perMinuteRate || 0);
  }, 0));
}

export function computeOvertimePayForRecords({
  records = [],
  overtimePolicy = {},
  fallbackMultiplier = 1.5,
  weeklyOffDays = [],
  holidays = [],
  rateForDate,
} = {}) {
  let overtimeMinutesTotal = 0;
  let overtimePayRaw = 0;
  for (const record of records) {
    const overtimePayable = overtimePolicy.requiresApproval === false
      ? record.overtimeStatus !== 'REJECTED'
      : (!record.overtimeStatus || record.overtimeStatus === 'APPROVED');
    const overtimeMinutes = Number(record.overtimeMinutes || 0);
    if (!overtimePayable || overtimeMinutes < Number(overtimePolicy.minThresholdMinutes || 0)) continue;
    const dateKey = dateKeyOf(record.date);
    const multiplier = overtimeMultiplierForDay({
      dateKey,
      weeklyOffDays,
      holidays,
      overtimePolicy,
      fallback: fallbackMultiplier,
    });
    const rates = typeof rateForDate === 'function' ? rateForDate(dateKey, record) : { perMinuteRate: 0 };
    overtimeMinutesTotal += overtimeMinutes;
    overtimePayRaw += overtimeMinutes * Number(rates?.perMinuteRate || 0) * multiplier;
  }
  return {
    overtimeMinutesTotal,
    overtimePay: roundMoney(overtimePayRaw),
  };
}
