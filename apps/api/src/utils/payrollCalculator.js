import { overnightShiftStillOpen } from '../services/attendanceDisplay.service.js';
import { payrollMoney as roundMoney } from './money.js';

export function calculatePayrollNetPay(grossPay, totalDeductions) {
  const calculatedNetPay = roundMoney(Number(grossPay) - Number(totalDeductions));
  return {
    calculatedNetPay,
    netPay: Math.max(0, calculatedNetPay),
    needsReview: calculatedNetPay < 0,
  };
}

const asDate = (value) => (value ? new Date(value) : null);

const dateKey = (date) => date.toISOString().slice(0, 10);

const isWorkingDay = (date, weeklyOffDays, holidays, dayOffDates = null) => {
  const key = dateKey(date);
  if (holidays.has(key)) return false;
  if (dayOffDates) return !dayOffDates.has(key);
  return !weeklyOffDays.includes(date.getUTCDay());
};

const asUtcDay = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
};

const PRESENT_STATUSES = new Set(['PRESENT', 'LATE']);

export function calculatePayrollUnpaidDays({
  leaveRequests = [],
  attendanceRecords = [],
  periodStart,
  periodEnd,
  companyConfig,
  dayOffDates = null,
  asOfDate = new Date(),
}) {
  const settings = companyConfig?.settings || companyConfig || {};
  const calculationBasis = settings.salaryCalculationBasis || 'CALENDAR_DAYS';
  const weeklyOffDays = Array.isArray(settings.weeklyOffDays) ? settings.weeklyOffDays : [0];
  const configuredHolidays = settings.holidays || settings.payrollHolidays || [];
  const holidayDays = configuredHolidays.map((holiday) => {
    const date = asUtcDay(holiday);
    if (!date) throw new Error('A configured payroll holiday has an invalid date.');
    return date;
  });
  const holidays = new Set(holidayDays.map(dateKey));
  const offDates = dayOffDates ? new Set([...dayOffDates].map((value) => String(value).slice(0, 10))) : null;
  const start = asUtcDay(periodStart);
  const end = asUtcDay(periodEnd);
  const today = asUtcDay(asOfDate);

  if (!start || !end || start > end) {
    throw new Error('A valid payroll period is required to calculate leave deductions.');
  }

  const isDayOff = (date) => {
    const key = dateKey(date);
    if (holidays.has(key)) return true;
    if (offDates) return offDates.has(key);
    return weeklyOffDays.includes(date.getUTCDay());
  };
  const isWorkingDayForAbsence = (date) => !isDayOff(date);
  const isPayableDay = (date) =>
    calculationBasis !== 'WORKING_DAYS' || isWorkingDayForAbsence(date);
  const leaveDaysByDate = new Map();

  for (const request of leaveRequests) {
    const requestStart = asUtcDay(request.startDate);
    const requestEnd = asUtcDay(request.endDate);
    if (!requestStart || !requestEnd || requestStart > requestEnd) {
      throw new Error(`Approved leave request ${request._id || ''} has invalid dates.`);
    }
    if (!request.isUnpaidOverride && typeof request.leaveTypeId?.isPaid !== 'boolean') {
      throw new Error(`Approved leave request ${request._id || ''} has no valid leave type.`);
    }

    const splitUnpaidDays = Number(request.unpaidDays || 0);
    const isUnpaid = request.isUnpaidOverride || request.leaveTypeId?.isPaid === false || (splitUnpaidDays > 0 && !(Number(request.paidDays) > 0));
    let remainingPaidUnits = splitUnpaidDays > 0 ? Number(request.paidDays || 0) : null;
    const leaveStart = request.dayType === 'HALF_FIRST' || request.dayType === 'HALF_SECOND'
      ? requestStart
      : new Date(Math.max(requestStart.getTime(), start.getTime()));
    const leaveEnd = request.dayType === 'HALF_FIRST' || request.dayType === 'HALF_SECOND'
      ? requestStart
      : new Date(Math.min(requestEnd.getTime(), end.getTime()));

    if (leaveStart < start || leaveStart > end || leaveEnd < start || leaveEnd > end) continue;

    for (let day = leaveStart; day <= leaveEnd; day = new Date(day.getTime() + 86400000)) {
      // Weekly offs and holidays stay paid. Unpaid leave is charged only on working days.
      if (isDayOff(day)) continue;
      if (!isPayableDay(day)) continue;
      const key = dateKey(day);
      const dayLeave = leaveDaysByDate.get(key) || { paid: 0, unpaid: 0 };
      const units = request.dayType === 'HALF_FIRST' || request.dayType === 'HALF_SECOND' ? 0.5 : 1;
      let chargeUnpaid = isUnpaid;
      if (remainingPaidUnits !== null && !isUnpaid) {
        if (remainingPaidUnits >= units) remainingPaidUnits = Number((remainingPaidUnits - units).toFixed(2));
        else chargeUnpaid = true;
      }
      if (chargeUnpaid) dayLeave.unpaid = Math.max(dayLeave.unpaid, units);
      else dayLeave.paid = Math.max(dayLeave.paid, units);
      leaveDaysByDate.set(key, dayLeave);
    }
  }

  let approvedUnpaidLeaveDays = 0;
  const unpaidDaysByDate = [];
  for (const [key, leaveDay] of leaveDaysByDate) {
    approvedUnpaidLeaveDays += leaveDay.unpaid;
    if (leaveDay.unpaid > 0) unpaidDaysByDate.push({ date: key, units: leaveDay.unpaid, reason: 'UNPAID_LEAVE' });
  }

  const attendanceByDate = new Map();
  for (const record of attendanceRecords) {
    const date = asUtcDay(record.date);
    if (!date) throw new Error(`Attendance record ${record._id || ''} has an invalid date.`);
    attendanceByDate.set(dateKey(date), record);
  }

  let presentDays = 0;
  let absentDays = 0;
  let unexcusedAbsentDays = 0;
  const deductAbsentDays = settings.deductAbsentDays !== false;
  // Tests and older callers omit the policy and keep deducting missing punches.
  // Company payroll passes the stored policy: warn counts the day, deduct reduces pay.
  const deductMissingPunches = settings.missingAttendancePolicy !== 'warn';

  for (let day = new Date(start); day <= end; day = new Date(day.getTime() + 86400000)) {
    const key = dateKey(day);
    if (today && day > today) continue;
    if (!isWorkingDayForAbsence(day)) continue;

    const record = attendanceByDate.get(key);
    const todayKey = today ? dateKey(today) : null;
    const attendanceNow = companyConfig?.attendanceNow || new Date();
    const attendanceTimezone = companyConfig?.timezone || companyConfig?.defaultTimezone || 'Asia/Karachi';
    const overnightOpen = Boolean(record && todayKey && overnightShiftStillOpen(
      record,
      key,
      todayKey,
      attendanceNow,
      attendanceTimezone
    ));
    const openPastPunch = record?.checkInTime && !record.checkOutTime && todayKey && key < todayKey && !overnightOpen;
    const incompleteMissingCheckout = record?.status === 'MISSING_CHECKOUT' && !overnightOpen;
    const rawStatus = incompleteMissingCheckout || openPastPunch
      ? 'ABSENT'
      : (record?.status === 'MISSING_CHECKOUT'
        ? (Number(record.lateMinutes) > 0 ? 'LATE' : 'PRESENT')
        : record?.status);
    const coveringLeave = leaveDaysByDate.get(key);
    const fullDayLeave = coveringLeave && (coveringLeave.paid + coveringLeave.unpaid) >= 1;
    // A punch on an approved full-day leave does not become a paid present day.
    const status = fullDayLeave || rawStatus === 'ON_LEAVE' ? 'ON_LEAVE' : rawStatus;
    if (PRESENT_STATUSES.has(status)) presentDays += 1;
    else if (status === 'HALF_DAY') presentDays += 0.5;
    if (status === 'ON_LEAVE') continue;

    let absentUnits = 0;
    if (!record || status === 'ABSENT') absentUnits = 1;
    else if (status === 'HALF_DAY') absentUnits = 0.5;
    if (absentUnits <= 0) continue;

    const leaveDay = leaveDaysByDate.get(key) || { paid: 0, unpaid: 0 };
    const excusedUnits = Math.min(1, leaveDay.paid + leaveDay.unpaid);
    const unexcused = Math.max(0, absentUnits - excusedUnits);
    absentDays += unexcused;
    const incomplete = Boolean(record && !overnightOpen && (record.status === 'MISSING_CHECKOUT' || openPastPunch));
    const missingPunch = !record || incomplete;
    if (!deductAbsentDays || unexcused <= 0) continue;
    if (missingPunch && !deductMissingPunches) continue;
    unexcusedAbsentDays += unexcused;
    unpaidDaysByDate.push({ date: key, units: unexcused, reason: 'UNEXCUSED_ABSENCE' });
  }

  return {
    approvedUnpaidLeaveDays,
    unexcusedAbsentDays,
    presentDays,
    absentDays,
    totalDeductionDays: approvedUnpaidLeaveDays + unexcusedAbsentDays,
    unpaidDaysByDate,
    absenceDeductionEnabled: deductAbsentDays,
  };
}

const DAY_MS = 86400000;
const INACTIVE_STATUSES = ['RESIGNED', 'TERMINATED'];

/**
 * The part of the payroll month the employee was employed:
 *   activeStart = max(1st of month, joining date)
 *   activeEnd   = min(last day of month, lastWorkingDate, asOfDate)
 * asOfDate stops an open month from paying days that have not happened yet.
 * Dates are compared as calendar days (time of day ignored). Returns
 * { activeStart, activeEnd, isActiveInPeriod, joinedMidMonth, exitedMidMonth }.
 */
export function resolveEmploymentWindow(employee, year, month, asOfDate = null) {
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 0));
  const joiningDate = asUtcDay(employee?.joiningDate || employee?.dateOfJoining);
  const lastWorkingDate = asUtcDay(employee?.lastWorkingDate || employee?.exitDate);
  const asOf = asUtcDay(asOfDate);
  const activeStart = joiningDate && joiningDate > monthStart ? joiningDate : monthStart;
  let activeEnd = lastWorkingDate && lastWorkingDate < monthEnd ? lastWorkingDate : monthEnd;
  if (asOf && asOf >= monthStart && asOf < activeEnd) activeEnd = asOf;
  return {
    monthStart,
    monthEnd,
    activeStart,
    activeEnd,
    isActiveInPeriod: activeStart <= activeEnd,
    joinedMidMonth: activeStart > monthStart,
    exitedMidMonth: activeEnd < monthEnd,
  };
}

/**
 * Should this employee be on the payroll run for year/month?
 * - not yet joined by month end            -> no
 * - left before the month started          -> no
 * - RESIGNED/TERMINATED within the month   -> yes (final, prorated payslip)
 * - RESIGNED/TERMINATED with no exit date  -> 'MISSING_EXIT_DATE'
 */
export function payrollEligibility(employee, year, month, asOfDate = null) {
  const window = resolveEmploymentWindow(employee, year, month, asOfDate);
  const hasExitDate = Boolean(asUtcDay(employee?.lastWorkingDate || employee?.exitDate));
  if (INACTIVE_STATUSES.includes(employee?.employmentStatus) && !hasExitDate) {
    return { eligible: false, reason: 'MISSING_EXIT_DATE', window };
  }
  return { eligible: window.isActiveInPeriod, reason: window.isActiveInPeriod ? null : 'OUTSIDE_PERIOD', window };
}

/**
 * Monthly pay with pro-rata for mid-month joiners/leavers.
 *
 *   totalBasisDays = calendar days in month          (CALENDAR_DAYS)
 *                  | working days in month            (WORKING_DAYS: minus weekly offs & holidays)
 *   payableDays    = basis days between activeStart and activeEnd (inclusive)
 *   earnedGross    = monthlyGross * payableDays / totalBasisDays
 *   deduction      = monthlyGross * min(unpaidDays, payableDays) / totalBasisDays
 *     where unpaidDays = approved unpaid leave (LWP) + unexcused absences.
 * Paid leave and weekly offs inside the active window stay paid.
 */
export function calculateEmployeeMonthlyPay({
  employee,
  companyConfig,
  year,
  month,
  unpaidDays = 0,
  loanEmi = 0,
  asOfDate = null,
  dayOffDates = null,
}) {
  const settings = companyConfig?.settings || companyConfig || {};
  const calculationBasis = settings.salaryCalculationBasis || 'CALENDAR_DAYS';
  const weeklyOffDays = Array.isArray(settings.weeklyOffDays) ? settings.weeklyOffDays : [0];
  const configuredHolidays = settings.holidays || settings.payrollHolidays || [];
  const holidays = new Set(configuredHolidays.map((holiday) => dateKey(asDate(holiday))));
  const offDates = dayOffDates ? new Set([...dayOffDates].map((value) => String(value).slice(0, 10))) : null;
  const monthEnd = new Date(Date.UTC(year, month, 0));
  const totalCalendarDays = monthEnd.getUTCDate();
  const workingDays = [];

  for (let day = 1; day <= totalCalendarDays; day += 1) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (isWorkingDay(date, weeklyOffDays, holidays, offDates)) workingDays.push(date);
  }

  const totalBasisDays = calculationBasis === 'WORKING_DAYS' ? workingDays.length : totalCalendarDays;
  const { activeStart, activeEnd, isActiveInPeriod } = resolveEmploymentWindow(employee, year, month, asOfDate);
  const payableDays = !isActiveInPeriod
    ? 0
    : calculationBasis === 'WORKING_DAYS'
      ? workingDays.filter((date) => date >= activeStart && date <= activeEnd).length
      : Math.round((activeEnd.getTime() - activeStart.getTime()) / DAY_MS) + 1;

  const basicSalary = Number(employee.salaryStructure?.basicSalary ?? employee.basicSalary ?? 0);
  const allowances = Number(employee.salaryStructure?.allowances ?? 0);
  const monthlyGrossSalary = basicSalary + allowances;
  const exactDayRate = totalBasisDays > 0 ? monthlyGrossSalary / totalBasisDays : 0;
  const perDayRate = roundMoney(exactDayRate);
  // Full month pays the exact monthly gross (no per-day rounding drift).
  const earnedGrossPay = payableDays >= totalBasisDays
    ? roundMoney(monthlyGrossSalary)
    : roundMoney(exactDayRate * payableDays);
  // Unpaid days can never exceed the days the employee was actually payable.
  const excessUnpaidDays = Math.min(Math.max(0, Number(unpaidDays) || 0), payableDays);
  const unpaidLeaveDeduction = Math.min(
    earnedGrossPay,
    roundMoney(
      excessUnpaidDays *
        (settings.unpaidLeaveFineType === 'FIXED_AMOUNT'
          ? Number(settings.unpaidLeaveFixedFine) || 0
          : exactDayRate)
    )
  );
  const requestedLoanEmi = Math.max(0, Number(loanEmi) || 0);
  const loanEmiDeduction = roundMoney(Math.min(requestedLoanEmi, Math.max(0, earnedGrossPay - unpaidLeaveDeduction)));
  const netPay = roundMoney(Math.max(0, earnedGrossPay - unpaidLeaveDeduction - loanEmiDeduction));

  return {
    calculationBasis,
    totalBasisDays,
    payableDays,
    unpaidDays: excessUnpaidDays,
    activeStart,
    activeEnd,
    monthlyGrossSalary: roundMoney(monthlyGrossSalary),
    perDayRate,
    earnedGrossPay,
    unpaidLeaveDeduction,
    loanEmiDeduction,
    netPay,
  };
}

const moneyOf = (value) => {
  const n = Number(value?.toString?.() ?? value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Which salary payroll should use for an employee, in priority order:
 *   1. their latest effective SalaryStructure
 *   2. basic salary stored on the Employee record
 *   3. the company default basic pay, with no automatic allowances
 * Returns null when none is configured (payroll readiness then blocks).
 */
export function resolveEffectiveSalary({ structure, employee, company }) {
  const structureBasic = moneyOf(structure?.basicPay);
  if (structure && structureBasic > 0) {
    const allowances = (structure.allowances || []).reduce((sum, a) => sum + moneyOf(a?.amount), 0);
    return { source: 'SALARY_STRUCTURE', basicSalary: structureBasic, allowances: roundMoney(allowances) };
  }

  const employeeBasic = moneyOf(employee?.salaryStructure?.basicSalary || employee?.basicSalary);
  if (employeeBasic > 0) {
    return {
      source: 'EMPLOYEE_RECORD',
      basicSalary: employeeBasic,
      allowances: roundMoney(moneyOf(employee?.salaryStructure?.allowances)),
    };
  }

  const defaults = company?.payrollDefaults || {};
  const defaultBasic = moneyOf(defaults.defaultBasicPay);
  if (defaultBasic > 0) {
    return { source: 'COMPANY_DEFAULT', basicSalary: defaultBasic, allowances: 0 };
  }

  return null;
}

/**
 * Mid-month salary changes: split the employment window into day segments at each
 * SalaryStructure.effectiveFrom boundary and pay old/new rates by day share.
 *
 * earnedGross = sum_i (monthlyGross_i * segmentDays_i / totalBasisDays)
 *
 * `structures` should be all SalaryStructure docs for the employee with
 * effectiveFrom <= period end (any order). Falls back to resolveEffectiveSalary
 * when no structure list is provided.
 */
export function buildSalarySegments({
  structures = [],
  employee,
  company,
  activeStart,
  activeEnd,
  year,
  month,
  calculationBasis = 'CALENDAR_DAYS',
  weeklyOffDays = [0],
  holidays = new Set(),
  dayOffDates = null,
}) {
  const monthEnd = new Date(Date.UTC(year, month, 0));
  const totalCalendarDays = monthEnd.getUTCDate();
  const workingDays = [];
  for (let day = 1; day <= totalCalendarDays; day += 1) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (isWorkingDay(date, weeklyOffDays, holidays, dayOffDates)) workingDays.push(date);
  }
  const totalBasisDays = calculationBasis === 'WORKING_DAYS' ? workingDays.length : totalCalendarDays;

  const sorted = [...structures]
    .map((s) => ({ ...s, _from: asUtcDay(s.effectiveFrom) }))
    .filter((s) => s._from && moneyOf(s.basicPay) > 0)
    .sort((a, b) => a._from - b._from);

  const windowStart = asUtcDay(activeStart);
  const windowEnd = asUtcDay(activeEnd);
  if (!windowStart || !windowEnd || windowStart > windowEnd || totalBasisDays <= 0) {
    return { totalBasisDays, segments: [], earnedGrossPay: 0, blendedBasic: 0, blendedAllowances: 0 };
  }

  const pickStructureForDay = (day) => {
    let chosen = null;
    for (const structure of sorted) {
      if (structure._from <= day) chosen = structure;
      else break;
    }
    return chosen;
  };

  const dayList = calculationBasis === 'WORKING_DAYS'
    ? workingDays.filter((d) => d >= windowStart && d <= windowEnd)
    : (() => {
        const days = [];
        for (let d = windowStart; d <= windowEnd; d = new Date(d.getTime() + DAY_MS)) days.push(d);
        return days;
      })();

  const buckets = new Map();
  const rateByDate = new Map();
  for (const day of dayList) {
    const structure = pickStructureForDay(day);
    const resolved = resolveEffectiveSalary({ structure, employee, company });
    if (!resolved) continue;
    const monthlyGross = resolved.basicSalary + resolved.allowances;
    const dayRate = totalBasisDays > 0 ? monthlyGross / totalBasisDays : 0;
    rateByDate.set(dateKey(day), {
      basicSalary: resolved.basicSalary,
      allowances: resolved.allowances,
      monthlyGross,
      dayRate,
      source: resolved.source,
      effectiveFrom: structure?._from || null,
    });
    const key = structure?._id
      ? String(structure._id)
      : `${resolved.source}:${resolved.basicSalary}:${resolved.allowances}`;
    const bucket = buckets.get(key) || {
      source: resolved.source,
      basicSalary: resolved.basicSalary,
      allowances: resolved.allowances,
      effectiveFrom: structure?._from || null,
      days: 0,
    };
    bucket.days += 1;
    buckets.set(key, bucket);
  }

  const segments = [...buckets.values()].map((bucket) => {
    const monthlyGross = bucket.basicSalary + bucket.allowances;
    const earned = roundMoney((monthlyGross * bucket.days) / totalBasisDays);
    return { ...bucket, monthlyGross: roundMoney(monthlyGross), earnedGrossPay: earned };
  });

  const earnedGrossPay = roundMoney(segments.reduce((sum, s) => sum + s.earnedGrossPay, 0));
  const totalSegDays = segments.reduce((sum, s) => sum + s.days, 0) || 1;
  const blendedBasic = roundMoney(
    segments.reduce((sum, s) => sum + s.basicSalary * s.days, 0) / totalSegDays
  );
  const blendedAllowances = roundMoney(
    segments.reduce((sum, s) => sum + s.allowances * s.days, 0) / totalSegDays
  );

  return {
    totalBasisDays,
    payableDays: dayList.length,
    segments,
    earnedGrossPay,
    blendedBasic,
    blendedAllowances,
    rateByDate,
    pickStructureForDay,
  };
}

/**
 * Deduct unpaid leave / absence using the salary rate active on each unpaid day
 * (not a month-blended average).
 */
export function calculateSegmentUnpaidLeaveDeduction({
  rateByDate,
  unpaidDaysByDate = [],
  totalBasisDays,
  blendedDayRate = 0,
  fixedFine = null,
}) {
  let unpaidLeaveDeduction = 0;
  let unpaidDays = 0;
  const lines = [];

  for (const entry of unpaidDaysByDate) {
    const units = Math.max(0, Number(entry.units) || 0);
    if (units <= 0) continue;
    unpaidDays += units;
    const key = typeof entry.date === 'string' ? entry.date : dateKey(asUtcDay(entry.date));
    const rateInfo = rateByDate?.get?.(key);
    const useFixedFine = fixedFine != null && entry.reason === 'UNPAID_LEAVE';
    const dayRate = useFixedFine
      ? Number(fixedFine) || 0
      : (rateInfo?.dayRate
        ?? (rateInfo && totalBasisDays > 0
          ? (rateInfo.basicSalary + rateInfo.allowances) / totalBasisDays
          : blendedDayRate));
    const amount = roundMoney(dayRate * units);
    unpaidLeaveDeduction = roundMoney(unpaidLeaveDeduction + amount);
    lines.push({
      date: key,
      units,
      dayRate: roundMoney(dayRate),
      amount,
      basicSalary: rateInfo?.basicSalary ?? null,
    });
  }

  return { unpaidLeaveDeduction, unpaidDays, lines };
}

/**
 * Like calculateEmployeeMonthlyPay but applies mid-month salary revision segments
 * when `structures` contains more than one effective rate in the window.
 */
export function calculateEmployeeMonthlyPayWithSalaryHistory({
  employee,
  companyConfig,
  year,
  month,
  unpaidDays = 0,
  unpaidDaysByDate = null,
  loanEmi = 0,
  structures = [],
  asOfDate = null,
  dayOffDates = null,
}) {
  const settings = companyConfig?.settings || companyConfig || {};
  const calculationBasis = settings.salaryCalculationBasis || 'CALENDAR_DAYS';
  const weeklyOffDays = Array.isArray(settings.weeklyOffDays) ? settings.weeklyOffDays : [0];
  const configuredHolidays = settings.holidays || settings.payrollHolidays || [];
  const holidays = new Set(configuredHolidays.map((holiday) => dateKey(asDate(holiday))));
  const offDates = dayOffDates ? new Set([...dayOffDates].map((value) => String(value).slice(0, 10))) : null;
  const { activeStart, activeEnd, isActiveInPeriod } = resolveEmploymentWindow(employee, year, month, asOfDate);

  const normalizedUnpaidByDate = Array.isArray(unpaidDaysByDate)
    ? unpaidDaysByDate
    : null;

  if (!isActiveInPeriod) {
    return {
      ...calculateEmployeeMonthlyPay({
        employee,
        companyConfig,
        year,
        month,
        unpaidDays: normalizedUnpaidByDate
          ? normalizedUnpaidByDate.reduce((sum, d) => sum + (Number(d.units) || 0), 0)
          : unpaidDays,
        loanEmi,
        asOfDate,
        dayOffDates,
      }),
      salarySegments: [],
      unpaidLeaveLines: [],
      rateByDate: new Map(),
    };
  }

  const segmented = buildSalarySegments({
    structures,
    employee,
    company: companyConfig,
    activeStart,
    activeEnd,
    year,
    month,
    calculationBasis,
    weeklyOffDays,
    holidays,
    dayOffDates: offDates,
  });

  const blendedDayRate = segmented.totalBasisDays > 0
    ? (segmented.blendedBasic + segmented.blendedAllowances) / segmented.totalBasisDays
    : 0;
  const fixedFine = settings.unpaidLeaveFineType === 'FIXED_AMOUNT'
    ? Number(settings.unpaidLeaveFixedFine) || 0
    : null;

  // Prefer day-level unpaid map so each day uses that day's active salary rate.
  let unpaidLeaveDeduction;
  let excessUnpaidDays;
  let unpaidLeaveLines = [];
  if (normalizedUnpaidByDate) {
    const deducted = calculateSegmentUnpaidLeaveDeduction({
      rateByDate: segmented.rateByDate,
      unpaidDaysByDate: normalizedUnpaidByDate,
      totalBasisDays: segmented.totalBasisDays,
      blendedDayRate,
      fixedFine,
    });
    excessUnpaidDays = Math.min(deducted.unpaidDays, segmented.payableDays);
    unpaidLeaveDeduction = Math.min(segmented.earnedGrossPay || 0, deducted.unpaidLeaveDeduction);
    unpaidLeaveLines = deducted.lines;
  } else {
    excessUnpaidDays = Math.min(Math.max(0, Number(unpaidDays) || 0), segmented.payableDays);
    unpaidLeaveDeduction = Math.min(
      segmented.earnedGrossPay || 0,
      roundMoney(excessUnpaidDays * (fixedFine != null ? fixedFine : blendedDayRate))
    );
  }

  // Single rate (or none) — keep classic calculator for identical rounding when no day map.
  if (segmented.segments.length <= 1 && !normalizedUnpaidByDate) {
    const only = segmented.segments[0];
    const emp = only
      ? {
          ...employee,
          basicSalary: only.basicSalary,
          salaryStructure: { basicSalary: only.basicSalary, allowances: only.allowances },
        }
      : employee;
    return {
      ...calculateEmployeeMonthlyPay({
        employee: emp,
        companyConfig,
        year,
        month,
        unpaidDays,
        loanEmi,
        asOfDate,
        dayOffDates,
      }),
      salarySegments: segmented.segments,
      unpaidLeaveLines: [],
      rateByDate: segmented.rateByDate,
    };
  }

  if (segmented.segments.length <= 1 && normalizedUnpaidByDate) {
    const only = segmented.segments[0];
    const emp = only
      ? {
          ...employee,
          basicSalary: only.basicSalary,
          salaryStructure: { basicSalary: only.basicSalary, allowances: only.allowances },
        }
      : employee;
    const classic = calculateEmployeeMonthlyPay({
      employee: emp,
      companyConfig,
      year,
      month,
      unpaidDays: excessUnpaidDays,
      loanEmi,
      asOfDate,
      dayOffDates,
    });
    // Override unpaid with segment-day math so half-days / dated maps stay consistent.
    const requestedLoanEmi = Math.max(0, Number(loanEmi) || 0);
    const loanEmiDeduction = roundMoney(
      Math.min(requestedLoanEmi, Math.max(0, classic.earnedGrossPay - unpaidLeaveDeduction))
    );
    return {
      ...classic,
      unpaidDays: excessUnpaidDays,
      unpaidLeaveDeduction,
      loanEmiDeduction,
      netPay: roundMoney(Math.max(0, classic.earnedGrossPay - unpaidLeaveDeduction - loanEmiDeduction)),
      salarySegments: segmented.segments,
      unpaidLeaveLines,
      rateByDate: segmented.rateByDate,
    };
  }

  const earnedGrossPay = segmented.earnedGrossPay;
  const perDayRate = roundMoney(blendedDayRate);
  const requestedLoanEmi = Math.max(0, Number(loanEmi) || 0);
  const loanEmiDeduction = roundMoney(Math.min(requestedLoanEmi, Math.max(0, earnedGrossPay - unpaidLeaveDeduction)));
  const netPay = roundMoney(Math.max(0, earnedGrossPay - unpaidLeaveDeduction - loanEmiDeduction));

  return {
    calculationBasis,
    totalBasisDays: segmented.totalBasisDays,
    payableDays: segmented.payableDays,
    unpaidDays: excessUnpaidDays,
    activeStart,
    activeEnd,
    monthlyGrossSalary: roundMoney(segmented.blendedBasic + segmented.blendedAllowances),
    perDayRate,
    earnedGrossPay,
    unpaidLeaveDeduction,
    loanEmiDeduction,
    netPay,
    salarySegments: segmented.segments,
    unpaidLeaveLines,
    rateByDate: segmented.rateByDate,
  };
}

/**
 * Why an otherwise eligible employee is left out of a payroll run (or null):
 *   EXCLUDED_FROM_PAYROLL - HR switched on "Exclude from payroll" on the profile
 *   OWNER_WITHOUT_SALARY  - the Company Admin has no salary configured; owners
 *                           are paid only when a salary is set, never blocking
 * `employee.userId` may be populated with the linked User (for its role).
 */
export function payrollSkipReason({ employee, salary, year, month }) {
  // Full & Final already paid this employee up to their last working date.
  const fs = employee?.finalSettlementPeriod;
  if (employee?.finalSettlementPayslipId) {
    if (!fs?.year || !year || year * 12 + month >= fs.year * 12 + fs.month) return 'FINAL_SETTLEMENT_ISSUED';
  }
  if (employee?.excludeFromPayroll) return 'EXCLUDED_FROM_PAYROLL';
  const role = String(employee?.userId?.role || employee?.role || '').toUpperCase();
  if (!salary && role === 'COMPANY_ADMIN') return 'OWNER_WITHOUT_SALARY';
  return null;
}

export const PAYROLL_SKIP_LABELS = Object.freeze({
  EXCLUDED_FROM_PAYROLL: 'Excluded from payroll on their profile',
  OWNER_WITHOUT_SALARY: 'Company Admin with no salary configured',
  FINAL_SETTLEMENT_ISSUED: 'Already paid through a Full & Final settlement payslip',
});
