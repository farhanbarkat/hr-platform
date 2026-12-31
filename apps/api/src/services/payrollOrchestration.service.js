import mongoose from 'mongoose';
import { PayrollRun } from '../models/payrollRun.model.js';
import { Payslip } from '../models/payslip.model.js';
import { Employee } from '../models/employee.model.js';
import { AttendanceRecord } from '../models/attendance.model.js';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { SalaryStructure } from '../models/salaryStructure.model.js';
import { VariablePayrollInput } from '../models/variablePayrollInput.model.js';
import { payrollCompanyConfig } from './payrollCompanyConfig.service.js';
import { companyStandardHoursPerDay, payrollMinuteRate } from './attendanceScheduleConfig.js';
import {
  applyVariableSalaryPay,
  requiresVariableInput,
  resolvePayrollSalary,
  structuresForPayroll,
} from '../utils/payrollSalaryType.js';
import { Loan } from '../models/loan.model.js';
import { LoanRepayment } from '../models/loanRepayment.model.js';
import { ExpenseClaim } from '../models/expenseClaim.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { LeaveBalance } from '../models/leaveBalance.model.js';
import { LeaveType } from '../models/leaveType.model.js';
import { DeferredArrears } from '../models/deferredArrears.model.js';
import { ensureCompanyPolicy } from './companyPolicy.service.js';
import {
  applyNegativePayGuard,
  computeLateDeductionForRecords,
  computeMinuteDeductionForRecords,
  computeOvertimePayForRecords,
  computeTaxAmount,
  countChargeableLates,
  ratesForAttendanceDate,
  resolvedLatePenaltyMode,
  shouldDeferNewJoiner,
} from './payrollPolicyEngine.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';
import { getCompanyReadiness } from './companyReadiness.service.js';
import {
  calculatedThroughIso,
  companyTodayDate,
  companyTodayIso,
  isoToUtcDate,
  payrollPeriodStatus,
} from '../utils/companyCalendar.js';
import { calculatePayrollTax } from '../utils/payrollTax.js';
import { roundMoney, toDecimal128, toMoneyNumber } from '../utils/money.js';
import {
  calculateEmployeeMonthlyPayWithSalaryHistory,
  calculatePayrollUnpaidDays,
  payrollEligibility,
  payrollSkipReason,
  PAYROLL_SKIP_LABELS,
} from '../utils/payrollCalculator.js';

/**
 * Undo what calculating these payslips did elsewhere: expense claims go back
 * to QUEUED_FOR_PAYROLL and applied loan EMIs are reversed (balance restored).
 * Used when a run is recalculated and when a draft payslip is replaced by a
 * Full & Final settlement.
 */
export const releasePayslipSideEffects = async (companyId, payslipIds, session = null) => {
  if (!payslipIds?.length) return;
  await ExpenseClaim.updateMany(
    {
      companyId,
      adjustedPayslipId: { $in: payslipIds },
      status: 'APPROVED',
      settlementStatus: 'ADJUSTED_IN_PAYROLL',
    },
    {
      $set: { settlementStatus: 'QUEUED_FOR_PAYROLL' },
      $unset: { adjustedPayslipId: 1, settledAt: 1 },
    },
    { session }
  );

  const previousRepayments = await LoanRepayment.find({
    companyId,
    payslipId: { $in: payslipIds },
    status: 'APPLIED',
  }).session(session);

  for (const repayment of previousRepayments) {
    const loan = await Loan.findOne({ _id: repayment.loanId, companyId }).session(session);
    if (!loan) {
      throw new ApiError(409, 'Cannot release payslip because a linked employee loan is missing.');
    }
    const restoredBalance = roundMoney(
      toMoneyNumber(loan.remainingBalance, 'loan remaining balance') +
        toMoneyNumber(repayment.amount, 'loan repayment')
    );
    loan.remainingBalance = toDecimal128(restoredBalance);
    if (loan.status === 'COMPLETED' && restoredBalance > 0) loan.status = 'APPROVED';
    await loan.save({ session });

    repayment.status = 'REVERSED';
    await repayment.save({ session });
  }

  await DeferredArrears.updateMany(
    {
      companyId,
      settledPayslipId: { $in: payslipIds },
      status: 'SETTLED',
    },
    {
      $set: {
        status: 'PENDING',
        settledPayslipId: null,
        settledPayrollRunId: null,
        settledAt: null,
      },
    },
    { session }
  );

  const leaveDebits = await Payslip.find({
    companyId,
    _id: { $in: payslipIds },
    leaveDeductApplied: true,
    leaveDeductDays: { $gt: 0 },
  }).session(session);
  for (const slip of leaveDebits) {
    const leaveType = await LeaveType.findOne({ companyId, code: slip.leaveDeductCode || 'CASUAL' }).session(session);
    if (leaveType) {
      const year = Number(slip.period?.year) || new Date().getUTCFullYear();
      await LeaveBalance.updateOne(
        { companyId, employeeId: slip.employeeId, leaveTypeId: leaveType._id, year },
        { $inc: { used: -slip.leaveDeductDays, remaining: slip.leaveDeductDays } },
        { session }
      );
    }
    await Payslip.updateOne(
      { _id: slip._id, companyId },
      { $set: { leaveDeductApplied: false } },
      { session, bypassImmutability: true }
    );
  }
};

const sourceArrearsKey = (companyId, employeeId, year, month) => ({
  companyId,
  employeeId,
  sourceYear: year,
  sourceMonth: month,
});

/** One ledger row per company + employee + source month, including recalculation. */
const persistSourceDeferredArrears = async ({ companyId, employeeId, year, month, slip, session }) => {
  const key = sourceArrearsKey(companyId, employeeId, year, month);
  const existingArrears = await DeferredArrears.findOne(key).session(session);
  if (existingArrears?.status === 'SETTLED') {
    throw new ApiError(409, 'Cannot recalculate deferred arrears that a later payroll run already settled.');
  }
  const update = {
    $set: {
      deferredDays: slip.deferredDays || 0,
      deferredAmount: slip.deferredAmount,
      sourcePayslipId: slip._id,
      status: 'PENDING',
    },
  };
  try {
    await DeferredArrears.findOneAndUpdate(key, update, { upsert: true, session });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    await DeferredArrears.findOneAndUpdate({ ...key, status: { $ne: 'SETTLED' } }, update, { session });
  }
  const count = await DeferredArrears.countDocuments(key).session(session);
  if (count !== 1) {
    throw new ApiError(409, 'Deferred arrears for this employee and month must stay unique.');
  }
};

/**
 * Apply previewed loan EMIs and expense reimbursements when a run is approved.
 * Recalculating a draft only previews these amounts; balances stay unchanged
 * until Approve & Lock. Idempotent if approval is retried.
 */
export const applyPayslipSideEffects = async (companyId, payrollRunId, session = null) => {
  const payslips = await Payslip.find({ companyId, payrollRunId }).session(session);
  for (const payslip of payslips) {
    if (payslip.reimbursedClaimIds?.length) {
      await ExpenseClaim.updateMany(
        {
          _id: { $in: payslip.reimbursedClaimIds },
          companyId,
          status: 'APPROVED',
          settlementStatus: 'QUEUED_FOR_PAYROLL',
        },
        {
          $set: {
            settlementStatus: 'ADJUSTED_IN_PAYROLL',
            adjustedPayslipId: payslip._id,
            settledAt: new Date(),
          },
        },
        { session }
      );
    }

    if (payslip.settledArrearsIds?.length) {
      await DeferredArrears.updateMany(
        {
          _id: { $in: payslip.settledArrearsIds },
          companyId,
          status: 'PENDING',
        },
        {
          $set: {
            status: 'SETTLED',
            settledPayslipId: payslip._id,
            settledPayrollRunId: payrollRunId,
            settledAt: new Date(),
          },
        },
        { session }
      );
    }

    if (payslip.leaveDeductDays > 0 && !payslip.leaveDeductApplied) {
      const leaveType = await LeaveType.findOne({
        companyId,
        code: payslip.leaveDeductCode || 'CASUAL',
      }).session(session);
      if (leaveType) {
        const year = Number(payslip.period?.year) || new Date().getUTCFullYear();
        const updated = await LeaveBalance.findOneAndUpdate(
          {
            companyId,
            employeeId: payslip.employeeId,
            leaveTypeId: leaveType._id,
            year,
            remaining: { $gte: payslip.leaveDeductDays },
          },
          { $inc: { used: payslip.leaveDeductDays, remaining: -payslip.leaveDeductDays } },
          { new: true, session }
        );
        if (!updated) {
          throw new ApiError(409, 'Cannot lock payroll because the late-penalty leave balance is no longer available.');
        }
      }
      await Payslip.updateOne(
        { _id: payslip._id, companyId },
        { $set: { leaveDeductApplied: true } },
        { session, bypassImmutability: true }
      );
    }

    const alreadyApplied = await LoanRepayment.exists({
      companyId,
      payslipId: payslip._id,
      status: 'APPLIED',
    }).session(session);
    if (alreadyApplied) continue;

    const recoveredAmount = toMoneyNumber(payslip.recoveredLoanAndAdvance || 0, 'recovered loan');
    const previewAmount = toMoneyNumber(payslip.deductions?.loanEmiPlaceholder || 0, 'loan EMI');
    let remainingEmi = recoveredAmount > 0 ? recoveredAmount : previewAmount;
    if (!(remainingEmi > 0)) continue;

    const loans = await Loan.find({
      companyId,
      employeeId: payslip.employeeId,
      status: { $in: ['APPROVED', 'ACTIVE'] },
      autoDeductInPayroll: { $ne: false },
      remainingBalance: { $gt: mongoose.Types.Decimal128.fromString('0.00') },
    }).sort({ createdAt: 1 }).session(session);

    for (const loan of loans) {
      if (remainingEmi <= 0) break;
      const balance = toMoneyNumber(loan.remainingBalance, 'loan remaining balance');
      const emi = Math.min(toMoneyNumber(loan.monthlyEmi, 'loan EMI'), balance, remainingEmi);
      if (!(emi > 0)) continue;
      const after = roundMoney(balance - emi);
      loan.remainingBalance = toDecimal128(after);
      if (after <= 0) loan.status = 'COMPLETED';
      await loan.save({ session });
      await LoanRepayment.create([{
        companyId,
        loanId: loan._id,
        employeeId: payslip.employeeId,
        payslipId: payslip._id,
        amount: toDecimal128(emi),
        principalBefore: toDecimal128(balance),
        principalAfter: toDecimal128(after),
        repaymentDate: new Date(),
      }], { session });
      remainingEmi = roundMoney(remainingEmi - emi);
    }
  }
};

export const calculatePayrollRunOrchestrator = async (companyId, payrollRunId) => {
  const run = await PayrollRun.findOne({ _id: payrollRunId, companyId });
  if (!run) {
    throw new ApiError(404, 'Payroll run not found.');
  }

  if (run.status === 'APPROVED' || run.status === 'PAID') {
    throw new ApiError(400, 'Cannot re-calculate an approved or paid payroll run.');
  }

  const company = await Company.findById(companyId);
  if (!company) throw new ApiError(404, 'Company not found.');
  const { startDate, endDate, year, month } = run.period;
  const payrollCompany = await payrollCompanyConfig(company, startDate, endDate);
  const { applyDuePromotions } = await import('./promotionApply.service.js');
  await applyDuePromotions(companyId);
  const policyDoc = payrollCompany.activePolicy || await ensureCompanyPolicy(companyId);
  const companyPolicy = policyDoc?.toObject?.() || policyDoc;
  const latePolicy = companyPolicy.latePolicy || { penaltyMode: 'MINUTE' };
  const overtimePolicy = companyPolicy.overtimePolicy || {};
  const payrollPolicy = companyPolicy.payrollPolicy || {};
  const absenceDeductionEnabled = payrollCompany.settings.deductAbsentDays !== false;
  const companyToday = companyTodayIso(company);
  const asOfDate = companyTodayDate(company);
  if (payrollPeriodStatus(year, month, companyToday) === 'FUTURE') {
    throw new ApiError(400, `Payroll for ${month}/${year} cannot be calculated before that month starts.`);
  }
  const readiness = await getCompanyReadiness(companyId, endDate);
  if (!readiness.ready) {
    const blockingItems = readiness.items
      .filter((item) => item.status === 'blocking')
      .map((item) => `${item.label}${item.missing?.length ? ` (${item.missing.map((entry) => entry.employeeName).join(', ')})` : ''}`);
    throw new ApiError(422, `Payroll calculation blocked: ${blockingItems.join('; ')}`, blockingItems);
  }

  // Format dates to YYYY-MM-DD for matching AttendanceRecord.date
  const startStr = new Date(startDate).toISOString().slice(0, 10);
  const endStr = new Date(endDate).toISOString().slice(0, 10);

  // 1. Everyone employed for at least one day of this month: joined on/before
  // the month end and not gone before it started. People who resigned or were
  // terminated during the month are included for their final prorated payslip.
  // (Employee has no `status` field; the old filter matched every employee ever.)
  const candidates = await Employee.find({
    companyId,
    $and: [
      { $or: [{ dateOfJoining: { $lte: endDate } }, { dateOfJoining: null }] },
      { $or: [{ joiningDate: { $lte: endDate } }, { joiningDate: null }] },
      { $or: [{ lastWorkingDate: { $gte: startDate } }, { lastWorkingDate: null }] },
    ],
  }).populate('userId', 'name email role').lean();

  // 2. Pre-flight Validation
  const validationErrors = [];
  const validEmployeeProfiles = [];
  const skippedEmployees = [];
  const employees = [];
  for (const emp of candidates) {
    const eligibility = payrollEligibility(emp, year, month, asOfDate);
    if (eligibility.eligible) {
      employees.push({ ...emp, payrollWindow: eligibility.window });
    } else if (eligibility.reason === 'MISSING_EXIT_DATE' && emp.updatedAt && new Date(emp.updatedAt) >= startDate) {
      // Exited recently but nobody recorded the last working day: we cannot
      // prorate the final salary, so ask HR instead of guessing.
      validationErrors.push({
        employeeId: emp._id,
        employeeName: `${emp.firstName || ''} ${emp.lastName || ''}`.trim() || 'Unknown Employee',
        reason: `Employee is ${emp.employmentStatus} but has no last working date. Set it to prorate the final salary.`,
      });
    }
  }

  if (employees.length === 0 && validationErrors.length === 0) {
    throw new ApiError(400, 'No employees were employed during this payroll period.');
  }
  const salaryStructures = await SalaryStructure.find({
    companyId,
    effectiveFrom: { $lte: endDate },
  }).populate('salaryTypeId').sort({ effectiveFrom: 1 }).lean();
  const structuresByEmployee = new Map();
  for (const structure of salaryStructures) {
    const key = String(structure.employeeId);
    if (!structuresByEmployee.has(key)) structuresByEmployee.set(key, []);
    structuresByEmployee.get(key).push(structure);
  }
  const variableInputs = await VariablePayrollInput.find({ companyId, month, year }).lean();
  const variableByEmployee = new Map(variableInputs.map((row) => [String(row.employeeId), row]));

  for (const emp of employees) {
    const empName = emp.userId?.name || `${emp.firstName || ''} ${emp.lastName || ''}`.trim() || 'Unknown Employee';
    const structures = structuresByEmployee.get(String(emp._id)) || [];
    const structure = structures.length ? structures[structures.length - 1] : null;
    // Structure -> employee record -> company default, including per-unit and performance types.
    const salary = resolvePayrollSalary({ structure, employee: emp, company: payrollCompany });

    const skipReason = payrollSkipReason({ employee: emp, salary, year, month });
    if (skipReason) {
      skippedEmployees.push({ employeeId: emp._id, employeeName: empName, reason: PAYROLL_SKIP_LABELS[skipReason] });
      continue;
    }

    if (!salary) {
      validationErrors.push({
        employeeId: emp._id,
        employeeName: empName,
        reason: 'No effective salary structure, no basic salary on the employee record, and no company default basic salary.',
      });
      continue;
    }

    const variableInput = variableByEmployee.get(String(emp._id)) || null;
    if (requiresVariableInput(salary.payMode) && !variableInput) {
      validationErrors.push({
        employeeId: emp._id,
        employeeName: empName,
        reason: salary.payMode === 'PER_UNIT'
          ? `Record ${salary.unitLabel || 'units'} worked for ${month}/${year} before calculating payroll.`
          : `Record the ${salary.metricSource || 'performance'} figure for ${month}/${year} before calculating payroll.`,
      });
      continue;
    }

    validEmployeeProfiles.push({
      emp,
      basicSalary: salary.basicSalary,
      allowances: salary.allowances,
      salarySource: salary.source,
      salary,
      variableInput,
      empName,
      structure,
      structures: structuresForPayroll(structures),
    });
  }

  if (validationErrors.length > 0) {
    run.status = 'DRAFT';
    run.validationErrors = validationErrors;
    await run.save();

    throw new ApiError(
      422,
      `Payroll calculation blocked: ${validationErrors.length} employee(s) have missing required data.`,
      validationErrors
    );
  }

  if (validEmployeeProfiles.length === 0) {
    throw new ApiError(
      400,
      'Nobody to pay in this period: every employee is excluded from payroll or is a Company Admin without a salary.',
      skippedEmployees
    );
  }

  // 3. Calculation & Atomic Payslip Generation
  const standardWorkingDays = company?.settings?.workingDaysPerMonth || 26;
  const standardShiftHours = companyStandardHoursPerDay(company);
  const overtimeMultiplier = overtimePolicy.weekdayMultiplier || company?.settings?.overtimeMultiplier || 1.5;
  const holidayDates = (payrollCompany.settings?.holidays || []).map((holiday) => String(holiday).slice(0, 10));
  const weeklyOffDays = payrollCompany.settings?.weeklyOffDays || [0, 6];
  const payslipBulkOps = [];
  const session = await mongoose.startSession();
  session.startTransaction();
  let totalGrossSum = 0;
  let totalDeductionsSum = 0;
  let totalNetSum = 0;

  try {
    const previousPayslips = await Payslip.find({ companyId, payrollRunId: run._id })
      .select('_id')
      .session(session);
    const previousPayslipIds = previousPayslips.map((payslip) => payslip._id);

    if (previousPayslipIds.length > 0) {
      await releasePayslipSideEffects(companyId, previousPayslipIds, session);

      // Drop payslips from an earlier calculation for people no longer on this
      // run (e.g. since excluded from payroll); their claims/loans were restored above.
      await Payslip.deleteMany(
        {
          companyId,
          payrollRunId: run._id,
          employeeId: { $nin: validEmployeeProfiles.map((item) => item.emp._id) },
        },
        { session }
      );
      await DeferredArrears.deleteMany({
        companyId,
        sourceYear: year,
        sourceMonth: month,
        status: 'PENDING',
        employeeId: { $nin: validEmployeeProfiles.map((item) => item.emp._id) },
      }).session(session);
    }

    for (const item of validEmployeeProfiles) {
    const { emp, structure, structures, salarySource, salary, variableInput } = item;

    // Query attendance using string date match
    const attendanceRecords = await AttendanceRecord.find({
      companyId,
      employeeId: emp._id,
      date: { $gte: startStr, $lte: endStr },
    }).session(session);
    const leaveRequests = await LeaveRequest.find({
      companyId,
      employeeId: emp._id,
      status: 'APPROVED',
      startDate: { $lte: endDate },
      endDate: { $gte: startDate },
    })
      .populate('leaveTypeId', 'isPaid')
      .session(session);

    let lateMinutesTotal = 0;
    let earlyLeaveMinutesTotal = 0;
    let overtimeMinutesTotal = 0;
    const lateRecords = [];

    const windowStartStr = emp.payrollWindow.activeStart.toISOString().slice(0, 10);
    const windowEndStr = emp.payrollWindow.activeEnd.toISOString().slice(0, 10);
    for (const record of attendanceRecords) {
      const recordDay = String(record.date).slice(0, 10);
      if (recordDay < windowStartStr || recordDay > windowEndStr) continue;
      const onApprovedLeave = leaveRequests.some((leave) => {
        const start = new Date(leave.startDate).toISOString().slice(0, 10);
        const end = new Date(leave.endDate).toISOString().slice(0, 10);
        return (!leave.dayType || leave.dayType === 'FULL') && recordDay >= start && recordDay <= end;
      });
      if (onApprovedLeave || record.status === 'ON_LEAVE') continue;
      // Incomplete punches are not a completed working day, so they do not create late or early-leave pay lines.
      if (!record.checkOutTime) continue;
      if (record.status === 'PRESENT' || record.status === 'LATE' || record.status === 'HALF_DAY') {
        if (!record.lateWaived) {
          lateMinutesTotal += record.lateMinutes || 0;
          if (Number(record.lateMinutes) > 0) lateRecords.push(record);
        }
        earlyLeaveMinutesTotal += record.earlyLeaveMinutes || 0;
        const overtimePayable = overtimePolicy.requiresApproval === false
          ? record.overtimeStatus !== 'REJECTED'
          : (!record.overtimeStatus || record.overtimeStatus === 'APPROVED');
        const overtimeMinutes = Number(record.overtimeMinutes || 0);
        if (overtimePayable && overtimeMinutes >= Number(overtimePolicy.minThresholdMinutes || 0)) {
          overtimeMinutesTotal += overtimeMinutes;
        }
      }
    }

    // Only days inside the employee's own window (joining -> last working day)
    // can be deducted; days outside it are already unpaid by proration.
    const { activeStart, activeEnd } = emp.payrollWindow;
    const dayOffDates = [];
    for (let day = new Date(activeStart); day <= activeEnd; day = new Date(day.getTime() + 86400000)) {
      const dateKey = day.toISOString().slice(0, 10);
      const schedule = await resolveEmployeeScheduleForDate(emp._id, dateKey, companyId);
      const companyOff = (payrollCompany.settings?.weeklyOffDays || [0]).includes(day.getUTCDay());
      const unassignedOff = (schedule?.source === 'COMPANY_FALLBACK' || schedule?.shiftName === 'Unassigned') && companyOff;
      if (schedule?.isDayOff || unassignedOff) dayOffDates.push(dateKey);
    }
    const payrollDeductionDays = calculatePayrollUnpaidDays({
      leaveRequests,
      attendanceRecords,
      periodStart: activeStart,
      periodEnd: activeEnd,
      companyConfig: { ...payrollCompany, attendanceNow: new Date(), timezone: payrollCompany.defaultTimezone || payrollCompany.timezone },
      dayOffDates,
      asOfDate,
    });
    const presentDaysCount = payrollDeductionDays.presentDays;
    const absentDaysCount = payrollDeductionDays.absentDays;

    const activeLoans = await Loan.find({
      companyId,
      employeeId: emp._id,
      status: { $in: ['APPROVED', 'ACTIVE'] },
      autoDeductInPayroll: { $ne: false },
      remainingBalance: { $gt: mongoose.Types.Decimal128.fromString('0.00') },
    }).sort({ createdAt: 1 }).session(session);
    const loanEmi = roundMoney(activeLoans.reduce((sum, loan) => {
      const isAdvance = loan.requestType === 'SALARY_ADVANCE';
      if (isAdvance && payrollPolicy.advanceAutoDeduct === false) return sum;
      if (!isAdvance && payrollPolicy.loanAutoDeduct === false) return sum;
      const balance = toMoneyNumber(loan.remainingBalance, `${item.empName} loan balance`);
      const emi = toMoneyNumber(loan.monthlyEmi, `${item.empName} loan EMI`);
      return sum + Math.min(emi, balance);
    }, 0));
    let calculation = calculateEmployeeMonthlyPayWithSalaryHistory({
      employee: emp,
      companyConfig: payrollCompany,
      year,
      month,
      unpaidDays: payrollDeductionDays.totalDeductionDays,
      unpaidDaysByDate: payrollDeductionDays.unpaidDaysByDate || [],
      loanEmi,
      structures: structures || (structure ? [structure] : []),
      asOfDate,
      dayOffDates,
    });
    const variablePay = applyVariableSalaryPay({
      calculation,
      salary,
      variableInput,
      loanEmi,
    });
    calculation = variablePay.calculation;
    const basicSalary = variablePay.earnedBasic != null
      ? variablePay.earnedBasic
      : calculation.salarySegments?.length
        ? calculation.salarySegments[calculation.salarySegments.length - 1].basicSalary
        : item.basicSalary;
    const allowances = variablePay.earnedAllowances != null
      ? variablePay.earnedAllowances
      : calculation.salarySegments?.length
        ? calculation.salarySegments[calculation.salarySegments.length - 1].allowances
        : item.allowances;
    const perDayRate = calculation.perDayRate;
    const perMinuteRate = payrollMinuteRate({ perDayRate, company: payrollCompany });
    const rateForDate = (dateKey) => ratesForAttendanceDate({
      rateByDate: calculation.rateByDate,
      dateKey,
      fallbackPerDayRate: perDayRate,
      minuteRateForDay: (dayRate) => payrollMinuteRate({ perDayRate: dayRate, company: payrollCompany }),
    });

    const lateCount = countChargeableLates(lateRecords);
    const latePenalty = computeLateDeductionForRecords({
      records: lateRecords,
      latePolicy,
      rateForDate,
    });
    const lateDeduction = latePenalty.amount;
    const payableAttendance = attendanceRecords.filter((record) => {
      const recordDay = String(record.date).slice(0, 10);
      return recordDay >= windowStartStr
        && recordDay <= windowEndStr
        && record.checkOutTime
        && ['PRESENT', 'LATE', 'HALF_DAY'].includes(record.status);
    });
    const earlyLeaveDeduction = computeMinuteDeductionForRecords({
      records: payableAttendance,
      minutesField: 'earlyLeaveMinutes',
      rateForDate,
    });
    const totalLateAndEarlyDeductions = roundMoney(lateDeduction + earlyLeaveDeduction);

    const pendingArrears = await DeferredArrears.find({
      companyId,
      employeeId: emp._id,
      status: 'PENDING',
      $or: [
        { sourceYear: { $lt: year } },
        { sourceYear: year, sourceMonth: { $lt: month } },
      ],
    }).session(session);
    const arrearsPay = roundMoney(
      pendingArrears.reduce((sum, row) => sum + toMoneyNumber(row.deferredAmount, `${item.empName} deferred arrears`), 0)
    );
    const settledArrearsIds = pendingArrears.map((row) => row._id);

    const reasonByDate = new Map(
      (payrollDeductionDays.unpaidDaysByDate || []).map((entry) => [entry.date, entry.reason])
    );
    let absenceDeduction = 0;
    let unpaidLeaveOnlyDeduction = 0;
    if (salary?.payMode === 'PER_UNIT') {
      absenceDeduction = 0;
      unpaidLeaveOnlyDeduction = 0;
    } else {
      for (const line of calculation.unpaidLeaveLines || []) {
        if (reasonByDate.get(line.date) === 'UNEXCUSED_ABSENCE') absenceDeduction = roundMoney(absenceDeduction + line.amount);
        else unpaidLeaveOnlyDeduction = roundMoney(unpaidLeaveOnlyDeduction + line.amount);
      }
      if (!(calculation.unpaidLeaveLines || []).length) {
        unpaidLeaveOnlyDeduction = calculation.unpaidLeaveDeduction;
      }
    }
    const unpaidLeaveDeduction = roundMoney(absenceDeduction + unpaidLeaveOnlyDeduction);
    const overtimeResult = computeOvertimePayForRecords({
      records: payableAttendance,
      overtimePolicy,
      fallbackMultiplier: overtimeMultiplier,
      weeklyOffDays,
      holidays: holidayDates,
      rateForDate,
    });
    overtimeMinutesTotal = overtimeResult.overtimeMinutesTotal;
    const overtimePay = overtimeResult.overtimePay;

    const earnedTaxableIncome = Math.max(0, roundMoney(
      calculation.earnedGrossPay + overtimePay + arrearsPay - totalLateAndEarlyDeductions - unpaidLeaveDeduction
    ));
    const taxCalc = await calculatePayrollTax({
      companyId,
      structure,
      salary,
      calculation,
      earnedTaxableIncome,
    });
    const taxableIncome = taxCalc.taxableIncome;
    const taxResult = taxCalc.taxResult || {};
    const taxAmount = computeTaxAmount({
      taxMode: payrollPolicy.taxMode || 'SLAB',
      taxFlatPercent: payrollPolicy.taxFlatPercent,
      taxableGross: earnedTaxableIncome,
      slabTax: taxCalc.taxAmount,
    });
    const eobiAmount = payrollPolicy.eobiEnabled ? roundMoney(Number(payrollPolicy.eobiAmount || 0)) : 0;

    const queuedClaims = await ExpenseClaim.find({
      companyId,
      employeeId: emp._id,
      status: 'APPROVED',
      settlementStatus: 'QUEUED_FOR_PAYROLL',
    }).session(session);
    const totalExpenseReimbursement = roundMoney(
      queuedClaims.reduce((total, claim) => total + toMoneyNumber(claim.amount, `${item.empName} expense claim`), 0)
    );
    const reimbursedClaimIds = queuedClaims.map((claim) => claim._id);

    const grossPay = roundMoney(calculation.earnedGrossPay + overtimePay + totalExpenseReimbursement + arrearsPay);
    const earningsAfterStatutory = roundMoney(
      grossPay - totalLateAndEarlyDeductions - unpaidLeaveDeduction - taxAmount - eobiAmount
    );
    const deferJoiner = shouldDeferNewJoiner({ employee: emp, year, month, payrollPolicy });
    const loanDue = deferJoiner ? 0 : loanEmi;
    const guard = applyNegativePayGuard({
      earningsAfterStatutory,
      loanAndAdvanceDue: loanDue,
      negativePayMode: payrollPolicy.negativePayMode || 'FLOOR_ZERO_CARRY_FORWARD',
    });
    const loanEmiPlaceholder = guard.recoveredLoanAndAdvance;
    const deferredAmount = deferJoiner ? guard.netPay : 0;
    const netPay = deferJoiner ? 0 : guard.netPay;
    const needsReview = Boolean(guard.hold);
    const totalDeductions = roundMoney(
      totalLateAndEarlyDeductions + unpaidLeaveDeduction + taxAmount + eobiAmount + loanEmiPlaceholder
    );
    const trace = [
      {
        step: 'salaryStructure',
        found: Boolean(structure),
        source: salarySource,
        effectiveFrom: structure?.effectiveFrom || emp.dateOfJoining,
        basic: basicSalary,
        allowances,
        segments: calculation.salarySegments || [],
      },
      ...(variablePay.salaryTrace ? [variablePay.salaryTrace] : []),
      {
        step: 'proration',
        formula: (calculation.salarySegments || []).length > 1
          ? 'earnedGross = sum((basic_i + allowances_i) * segmentDays_i / totalBasisDays) for mid-month salary changes'
          : 'earnedGross = (basic + allowances) * payableDays / totalBasisDays',
        basis: calculation.calculationBasis,
        activeFrom: calculation.activeStart,
        activeTo: calculation.activeEnd,
        payableDays: calculation.payableDays,
        totalBasisDays: calculation.totalBasisDays,
        salarySegments: calculation.salarySegments || [],
        result: calculation.earnedGrossPay,
      },
      { step: 'hourlyRate', formula: 'dateEffectiveDayRate/(hours*60); blended fallback only when a date has no salary segment', inputs: { basicSalary, standardWorkingDays, standardShiftHours, salarySegments: (calculation.salarySegments || []).length }, result: roundMoney(perMinuteRate * 60) },
      { step: 'overtime', minutes: overtimeMinutesTotal, multiplier: overtimeMultiplier, rateBasis: 'attendanceDate', result: overtimePay },
      { step: 'arrearsPay', ids: settledArrearsIds, result: arrearsPay },
      { step: 'latePenalty', mode: resolvedLatePenaltyMode(latePolicy), minutes: lateMinutesTotal, lateCount, hits: latePenalty.hits, waivedExcluded: true, rateBasis: 'attendanceDate', result: lateDeduction },
      { step: 'earlyPenalty', minutes: earlyLeaveMinutesTotal, result: earlyLeaveDeduction },
      {
        step: 'leaveAndAbsence',
        formula: '(basic + allowances) / totalBasisDays * (unpaidLeaveDays + unexcusedAbsentDays)',
        approvedUnpaidLeaveDays: payrollDeductionDays.approvedUnpaidLeaveDays,
        unexcusedAbsentDays: payrollDeductionDays.unexcusedAbsentDays,
        presentDays: presentDaysCount,
        absentDays: absentDaysCount,
        absenceDeductionEnabled,
        missingAttendancePolicy: payrollCompany.settings.missingAttendancePolicy,
        absenceDeduction,
        unpaidLeaveDeduction: unpaidLeaveOnlyDeduction,
        result: unpaidLeaveDeduction,
      },
      { step: 'expenseReimbursement', claims: reimbursedClaimIds, result: totalExpenseReimbursement },
      {
        step: 'tax',
        taxableIncome,
        monthlyTax: taxAmount,
        taxYear: taxResult.taxYear || null,
        slabConfigured: taxResult.requiresManualConfig !== true,
      },
      { step: 'eobi', enabled: Boolean(payrollPolicy.eobiEnabled), result: eobiAmount },
      { step: 'loanAdvance', due: loanDue, recovered: loanEmiPlaceholder, unrecovered: guard.unrecoveredDeductions },
      { step: 'net', gross: grossPay, deductions: totalDeductions, net: netPay, deferred: deferJoiner, hold: guard.hold },
    ];

    totalGrossSum += grossPay;
    totalDeductionsSum += totalDeductions;
    totalNetSum += netPay;

    payslipBulkOps.push({
      updateOne: {
        filter: { payrollRunId: run._id, employeeId: emp._id },
        update: {
          $set: {
            companyId,
            payrollRunId: run._id,
            employeeId: emp._id,
            period: { year, month },
            calculationBasis: calculation.calculationBasis,
            totalBasisDays: calculation.totalBasisDays,
            payableDays: calculation.payableDays,
            perDayRate: toDecimal128(calculation.perDayRate),
            arrearsPay: toDecimal128(arrearsPay),
            deferredDays: deferJoiner ? calculation.payableDays : 0,
            deferredAmount: toDecimal128(deferredAmount),
            settlementKind: deferJoiner ? 'DEFERRED_ARREARS' : 'REGULAR',
            recoveredLoanAndAdvance: toDecimal128(loanEmiPlaceholder),
            unrecoveredDeductions: toDecimal128(guard.unrecoveredDeductions),
            carriedForwardBalance: toDecimal128(guard.carriedForwardBalance),
            settledArrearsIds,
            leaveDeductDays: latePenalty.leaveDays || 0,
            leaveDeductCode: latePenalty.leaveCode || '',
            leaveDeductApplied: false,
            policySnapshot: companyPolicy,
            calculationBreakdown: {
              earnings: { basicSalary, allowances, overtimePay, arrearsPay, expenseReimbursement: totalExpenseReimbursement, grossPay },
              deductions: { late: lateDeduction, early: earlyLeaveDeduction, absence: absenceDeduction, unpaidLeave: unpaidLeaveOnlyDeduction, tax: taxAmount, eobi: eobiAmount, loanAndAdvance: loanEmiPlaceholder, total: totalDeductions },
              recoveredLoanAndAdvance: loanEmiPlaceholder,
              unrecoveredDeductions: guard.unrecoveredDeductions,
              netPay,
              settlementKind: deferJoiner ? 'DEFERRED_ARREARS' : 'REGULAR',
            },
            earnings: {
              basicSalary: toDecimal128(basicSalary),
              allowances: toDecimal128(allowances),
              overtimePay: toDecimal128(overtimePay),
              grossPay: toDecimal128(grossPay),
            },
            expenseReimbursement: totalExpenseReimbursement,
            reimbursedClaimIds,
            deductions: {
              lateDeductions: toDecimal128(totalLateAndEarlyDeductions),
              absenceDeductions: toDecimal128(absenceDeduction),
              unpaidLeaveDeductions: toDecimal128(unpaidLeaveOnlyDeduction),
              taxPlaceholder: toDecimal128(taxAmount),
              loanEmiPlaceholder: toDecimal128(loanEmiPlaceholder),
              totalDeductions: toDecimal128(totalDeductions),
            },
            netPay: toDecimal128(netPay),
            attendanceSummary: {
              presentDays: presentDaysCount,
              absentDays: absentDaysCount,
              lateMinutes: lateMinutesTotal,
              earlyLeaveMinutes: earlyLeaveMinutesTotal,
              overtimeMinutes: overtimeMinutesTotal,
              unpaidLeaveDays: payrollDeductionDays.approvedUnpaidLeaveDays,
              absenceDeductionEnabled,
            },
            status: needsReview ? 'NEEDS_REVIEW' : 'CALCULATED',
            reviewReason: needsReview ? 'Net pay is on hold because deductions exceed recoverable earnings.' : (deferJoiner ? 'Pay deferred to the next cycle as arrears.' : null),
            trace,
          },
        },
        upsert: true,
      },
    });

  }

  // Execute bulk payslips insertion atomically. Loan and expense balances
  // stay unchanged until the run is approved.
    await Payslip.bulkWrite(payslipBulkOps, { session });
    const writtenSlips = await Payslip.find({ companyId, payrollRunId: run._id }).session(session);
    for (const slip of writtenSlips) {
      if (slip.settlementKind === 'DEFERRED_ARREARS') {
        await persistSourceDeferredArrears({
          companyId,
          employeeId: slip.employeeId,
          year,
          month,
          slip,
          session,
        });
      } else {
        await DeferredArrears.deleteOne({
          ...sourceArrearsKey(companyId, slip.employeeId, year, month),
          status: 'PENDING',
        }).session(session);
      }
    }

    run.status = 'CALCULATED';
    run.calculatedThrough = isoToUtcDate(calculatedThroughIso(year, month, companyToday));
    run.calculatedAt = new Date();
    run.validationErrors = [];
    run.employeeCount = validEmployeeProfiles.length;
    run.totalGross = toDecimal128(totalGrossSum);
    run.totalDeductions = toDecimal128(totalDeductionsSum);
    run.totalNet = toDecimal128(totalNetSum);
    await run.save({ session });
    await session.commitTransaction();
    session.endSession();

    return {
      run,
      calculatedPayslipsCount: payslipBulkOps.length,
      skippedEmployees,
    };
  } catch (dbError) {
    await session.abortTransaction();
    session.endSession();
    run.status = 'FAILED';
    await run.save();
    if (dbError instanceof ApiError) throw dbError;
    throw new ApiError(500, `Payroll calculation failed during payslip generation: ${dbError.message}`);
  }
};