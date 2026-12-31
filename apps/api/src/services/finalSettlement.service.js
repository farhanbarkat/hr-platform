import mongoose from 'mongoose';
import { Offboarding } from '../models/offboarding.model.js';
import { ClearanceChecklistItem } from '../models/clearanceChecklist.model.js';
import { Employee } from '../models/employee.model.js';
import { Company } from '../models/company.model.js';
import { Payslip } from '../models/payslip.model.js';
import { PayrollRun } from '../models/payrollRun.model.js';
import { SalaryStructure } from '../models/salaryStructure.model.js';
import { VariablePayrollInput } from '../models/variablePayrollInput.model.js';
import { payrollCompanyConfig } from './payrollCompanyConfig.service.js';
import {
  applyVariableSalaryPay,
  requiresVariableInput,
  resolvePayrollSalary,
  structuresForPayroll,
} from '../utils/payrollSalaryType.js';
import { AttendanceRecord } from '../models/attendance.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { LeaveBalance } from '../models/leaveBalance.model.js';
import { Loan } from '../models/loan.model.js';
import { LoanRepayment } from '../models/loanRepayment.model.js';
import { ExpenseClaim } from '../models/expenseClaim.model.js';
import { ApiError } from '../utils/ApiError.js';
import { roundMoney, toDecimal128, toMoney } from '../utils/money.js';
import {
  calculateEmployeeMonthlyPayWithSalaryHistory,
  calculatePayrollNetPay,
  calculatePayrollUnpaidDays,
} from '../utils/payrollCalculator.js';
import { calculatePayrollTax } from '../utils/payrollTax.js';
import { companyTodayIso, isoToUtcDate } from '../utils/companyCalendar.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';
import { payrollMinuteRate } from './attendanceScheduleConfig.js';
import {
  computeLateDeductionForRecords,
  computeMinuteDeductionForRecords,
  computeOvertimePayForRecords,
  ratesForAttendanceDate,
} from './payrollPolicyEngine.js';
import { releasePayslipSideEffects } from './payrollOrchestration.service.js';
import { sendEmail } from '../utils/sendEmail.js';
import { finalSettlementEmail } from '../utils/emailTemplates.js';

const DAY = (date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
const dayStr = (date) => date.toISOString().slice(0, 10);

/** Recompute a run's totals after one of its payslips was removed. */
async function refreshRunTotals(run, session) {
  const remaining = await Payslip.find({ payrollRunId: run._id, companyId: run.companyId })
    .select('earnings.grossPay deductions.totalDeductions netPay')
    .session(session)
    .lean();
  run.employeeCount = remaining.length;
  run.totalGross = toDecimal128(remaining.reduce((sum, p) => sum + toMoney(p.earnings?.grossPay), 0));
  run.totalDeductions = toDecimal128(remaining.reduce((sum, p) => sum + toMoney(p.deductions?.totalDeductions), 0));
  run.totalNet = toDecimal128(remaining.reduce((sum, p) => sum + toMoney(p.netPay), 0));
  await run.save({ session });
}

/**
 * Full & Final settlement for ONE leaving employee, before month-end.
 *
 * Pays the 1st of the last working month up to lastWorkingDate with exactly the
 * same rules as the monthly run (pro-rata gross, unpaid leave / unexcused
 * absences, late/early fines, overtime, queued expense claims), optionally
 * encashes unused paid leave, then recovers outstanding loans from what is
 * left. Creates a FINAL_SETTLEMENT payslip and stores finalSettlementPayslipId
 * so the monthly run skips them. Login stays open until exit letters are
 * issued, then the employee is emailed the final payslip.
 */
export async function generateFinalSettlement({
  companyId,
  offboardingId,
  actorUserId,
  encashLeaves = false,
  otherDeductions = 0,
  remarks = '',
}) {
  const offboarding = await Offboarding.findOne({ _id: offboardingId, companyId });
  if (!offboarding) throw new ApiError(404, 'Offboarding record not found.');
  if (!['clearanceInProgress', 'cleared', 'settled'].includes(offboarding.status)) {
    throw new ApiError(400, `A final settlement cannot be generated while the exit is '${offboarding.status}'. Acknowledge the resignation first.`);
  }
  if (offboarding.finalSettlementPayslipId) {
    throw new ApiError(409, 'A final settlement payslip has already been generated for this exit.');
  }

  const employee = await Employee.findOne({ _id: offboarding.employeeId, companyId })
    .populate('userId', 'role email')
    .lean();
  if (!employee) throw new ApiError(404, 'Employee record not found.');
  if (employee.finalSettlementPayslipId) {
    throw new ApiError(409, 'This employee has already received a final settlement payslip.');
  }

  const pendingItems = await ClearanceChecklistItem.countDocuments({
    companyId,
    offboardingId: offboarding._id,
    status: 'pending',
  });
  if (pendingItems > 0) {
    throw new ApiError(400, `Complete the clearance checklist first (${pendingItems} item(s) pending).`);
  }

  if (!offboarding.lastWorkingDate) throw new ApiError(400, 'Confirm the last working date first.');
  const storedForToday = await Company.findById(companyId).select('timezone defaultTimezone').lean();
  const lwd = DAY(new Date(offboarding.lastWorkingDate));
  const today = isoToUtcDate(companyTodayIso(storedForToday));
  if (lwd > today) {
    throw new ApiError(
      400,
      `The final settlement can be generated on or after the last working day (${dayStr(lwd)}); attendance up to that day is needed.`
    );
  }

  const year = lwd.getUTCFullYear();
  const month = lwd.getUTCMonth() + 1;
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const joining = employee.joiningDate || employee.dateOfJoining;
  const windowStart = joining && DAY(new Date(joining)) > monthStart ? DAY(new Date(joining)) : monthStart;
  if (windowStart > lwd) throw new ApiError(400, 'The last working date is before the joining date.');

  const storedCompany = await Company.findById(companyId).lean();
  const company = await payrollCompanyConfig(storedCompany, monthStart, lwd);
  const structures = await SalaryStructure.find({ companyId, employeeId: employee._id, effectiveFrom: { $lte: lwd } })
    .populate('salaryTypeId')
    .sort({ effectiveFrom: 1 })
    .lean();
  const structure = structures.length ? structures[structures.length - 1] : null;
  const salary = resolvePayrollSalary({ structure, employee, company });
  if (!salary) {
    throw new ApiError(400, 'This employee has no salary configured (no salary structure, no basic salary and no company default).');
  }
  const variableInput = requiresVariableInput(salary.payMode)
    ? await VariablePayrollInput.findOne({ companyId, employeeId: employee._id, month, year }).lean()
    : null;
  if (requiresVariableInput(salary.payMode) && !variableInput) {
    throw new ApiError(
      400,
      salary.payMode === 'PER_UNIT'
        ? `Record ${salary.unitLabel || 'units'} worked for ${month}/${year} before the final settlement.`
        : `Record the ${salary.metricSource || 'performance'} figure for ${month}/${year} before the final settlement.`
    );
  }
  const payrollStructures = structuresForPayroll(structures);

  const session = await mongoose.startSession();
  session.startTransaction();
  let payslip;
  let calculationSummary;
  try {
    // 1. A regular payslip for the same month must not also pay them.
    const regular = await Payslip.findOne({
      companyId,
      employeeId: employee._id,
      payslipType: { $ne: 'FINAL_SETTLEMENT' },
      'period.year': year,
      'period.month': month,
    }).session(session);
    if (regular) {
      const run = regular.payrollRunId ? await PayrollRun.findById(regular.payrollRunId).session(session) : null;
      if (['APPROVED', 'PAID'].includes(regular.status) || ['APPROVED', 'PAID'].includes(run?.status)) {
        throw new ApiError(
          409,
          `${month}/${year} payroll has already been approved with a payslip for this employee, so a final settlement would pay them twice. Record any difference as a payslip adjustment instead.`
        );
      }
      // Draft/calculated run: take this employee out of it before paying F&F.
      await releasePayslipSideEffects(companyId, [regular._id], session);
      await Payslip.deleteOne({ _id: regular._id }, { session });
      if (run) await refreshRunTotals(run, session);
    }

    // 2. Attendance & leave inside [windowStart, lastWorkingDate]
    const attendanceRecords = await AttendanceRecord.find({
      companyId,
      employeeId: employee._id,
      date: { $gte: dayStr(windowStart), $lte: dayStr(lwd) },
    }).session(session);
    const leaveRequests = await LeaveRequest.find({
      companyId,
      employeeId: employee._id,
      status: 'APPROVED',
      startDate: { $lte: new Date(lwd.getTime() + 86399999) },
      endDate: { $gte: windowStart },
    })
      .populate('leaveTypeId', 'isPaid')
      .session(session);

    const dayOffDates = [];
    for (let day = new Date(windowStart); day <= lwd; day = new Date(day.getTime() + 86400000)) {
      const dateKey = day.toISOString().slice(0, 10);
      const schedule = await resolveEmployeeScheduleForDate(employee._id, dateKey, companyId);
      const companyOff = (company.settings?.weeklyOffDays || [0]).includes(day.getUTCDay());
      const unassignedOff = (schedule?.source === 'COMPANY_FALLBACK' || schedule?.shiftName === 'Unassigned') && companyOff;
      if (schedule?.isDayOff || unassignedOff) dayOffDates.push(dateKey);
    }
    const deductionDays = calculatePayrollUnpaidDays({
      leaveRequests,
      attendanceRecords,
      periodStart: windowStart,
      periodEnd: lwd,
      companyConfig: { ...(company?.toObject?.() ? company.toObject() : company), attendanceNow: new Date(), timezone: company?.defaultTimezone || company?.timezone },
      dayOffDates,
      asOfDate: lwd,
    });

    let calculation = calculateEmployeeMonthlyPayWithSalaryHistory({
      employee: {
        ...employee,
        lastWorkingDate: lwd,
        salaryStructure: { basicSalary: salary.basicSalary, allowances: salary.allowances },
      },
      companyConfig: company,
      year,
      month,
      unpaidDays: deductionDays.totalDeductionDays,
      unpaidDaysByDate: deductionDays.unpaidDaysByDate || [],
      loanEmi: 0,
      structures: payrollStructures,
      asOfDate: lwd,
      dayOffDates,
    });
    const variablePay = applyVariableSalaryPay({
      calculation,
      salary,
      variableInput,
      loanEmi: 0,
    });
    calculation = variablePay.calculation;
    const slipBasic = variablePay.earnedBasic != null ? variablePay.earnedBasic : salary.basicSalary;
    const slipAllowances = variablePay.earnedAllowances != null ? variablePay.earnedAllowances : salary.allowances;

    let lateMinutes = 0;
    let earlyMinutes = 0;
    let overtimeMinutes = 0;
    const presentDays = deductionDays.presentDays;
    const absentDays = deductionDays.absentDays;
    const payableAttendance = [];
    for (const record of attendanceRecords) {
      if (!record.checkOutTime) continue;
      if (['PRESENT', 'LATE', 'HALF_DAY'].includes(record.status)) {
        payableAttendance.push(record);
        if (!record.lateWaived) lateMinutes += record.lateMinutes || 0;
        earlyMinutes += record.earlyLeaveMinutes || 0;
        const overtimePayable = !record.overtimeStatus || record.overtimeStatus === 'APPROVED';
        if (overtimePayable) overtimeMinutes += record.overtimeMinutes || 0;
      }
    }
    const companyPolicy = company?.activePolicy || {};
    const latePolicy = companyPolicy.latePolicy || { penaltyMode: 'MINUTE' };
    const overtimePolicy = companyPolicy.overtimePolicy || {};
    const rateForDate = (dateKey) => ratesForAttendanceDate({
      rateByDate: calculation.rateByDate,
      dateKey,
      fallbackPerDayRate: calculation.perDayRate,
      minuteRateForDay: (dayRate) => payrollMinuteRate({ perDayRate: dayRate, company }),
    });
    const latePenalty = computeLateDeductionForRecords({
      records: payableAttendance,
      latePolicy,
      rateForDate,
    });
    const lateDeduction = latePenalty.amount;
    const earlyLeaveDeduction = computeMinuteDeductionForRecords({
      records: payableAttendance,
      minutesField: 'earlyLeaveMinutes',
      rateForDate,
    });
    const attendanceDeduction = roundMoney(lateDeduction + earlyLeaveDeduction);
    const overtimeResult = computeOvertimePayForRecords({
      records: payableAttendance,
      overtimePolicy,
      fallbackMultiplier: company?.settings?.overtimeMultiplier || 1.5,
      weeklyOffDays: company?.settings?.weeklyOffDays || [],
      holidays: (company?.settings?.holidays || []).map((day) => String(day).slice(0, 10)),
      rateForDate,
    });
    overtimeMinutes = overtimeResult.overtimeMinutesTotal;
    const overtimePay = overtimeResult.overtimePay;

    // 3. Approved expense claims waiting for payroll
    const queuedClaims = await ExpenseClaim.find({
      companyId,
      employeeId: employee._id,
      status: 'APPROVED',
      settlementStatus: 'QUEUED_FOR_PAYROLL',
    }).session(session);
    const expenseReimbursement = roundMoney(queuedClaims.reduce((sum, claim) => sum + toMoney(claim.amount), 0));

    // 4. Optional encashment of unused PAID leave (per-day rate of gross)
    let leaveEncashmentDays = 0;
    if (encashLeaves) {
      const balances = await LeaveBalance.find({ companyId, employeeId: employee._id, year })
        .populate('leaveTypeId', 'isPaid')
        .session(session)
        .lean();
      leaveEncashmentDays = balances
        .filter((b) => b.leaveTypeId?.isPaid !== false)
        .reduce((sum, b) => sum + Math.max(0, Number(b.remaining || 0) - Number(b.pending || 0)), 0);
    }
    const leaveEncashmentAmount = roundMoney(leaveEncashmentDays * calculation.perDayRate);

    const earnedTaxableIncome = Math.max(0, roundMoney(
      calculation.earnedGrossPay + overtimePay + leaveEncashmentAmount - attendanceDeduction - calculation.unpaidLeaveDeduction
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
    const taxAmount = taxCalc.taxAmount;
    const grossPay = roundMoney(calculation.earnedGrossPay + overtimePay + expenseReimbursement + leaveEncashmentAmount);
    const manualDeduction = Math.max(0, roundMoney(Number(otherDeductions) || 0));
    const preLoanDeductions = roundMoney(attendanceDeduction + calculation.unpaidLeaveDeduction + taxAmount + manualDeduction);

    // 5. Recover outstanding loans from whatever is left (never below zero)
    const loans = await Loan.find({
      companyId,
      employeeId: employee._id,
      status: { $in: ['APPROVED', 'ACTIVE'] },
      remainingBalance: { $gt: mongoose.Types.Decimal128.fromString('0.00') },
    })
      .sort({ createdAt: 1 })
      .session(session);
    const outstanding = roundMoney(loans.reduce((sum, loan) => sum + toMoney(loan.remainingBalance), 0));
    let recoverable = roundMoney(Math.min(outstanding, Math.max(0, grossPay - preLoanDeductions)));
    const loanRecovered = recoverable;
    const repayments = [];
    for (const loan of loans) {
      if (recoverable <= 0) break;
      const before = toMoney(loan.remainingBalance);
      const amount = roundMoney(Math.min(before, recoverable));
      const after = roundMoney(before - amount);
      loan.remainingBalance = toDecimal128(after);
      if (after <= 0) loan.status = 'COMPLETED';
      await loan.save({ session });
      repayments.push({ loanId: loan._id, amount, before, after });
      recoverable = roundMoney(recoverable - amount);
    }
    const loanStillOutstanding = roundMoney(outstanding - loanRecovered);

    const totalDeductions = roundMoney(preLoanDeductions + loanRecovered);
    const { netPay, needsReview } = calculatePayrollNetPay(grossPay, totalDeductions);

    [payslip] = await Payslip.create([{
      companyId,
      payslipType: 'FINAL_SETTLEMENT',
      payrollRunId: null,
      offboardingId: offboarding._id,
      employeeId: employee._id,
      period: { year, month },
      calculationBasis: calculation.calculationBasis,
      totalBasisDays: calculation.totalBasisDays,
      payableDays: calculation.payableDays,
      perDayRate: toDecimal128(calculation.perDayRate),
      earnings: {
        basicSalary: toDecimal128(slipBasic),
        allowances: toDecimal128(slipAllowances),
        overtimePay: toDecimal128(overtimePay),
        grossPay: toDecimal128(grossPay),
      },
      expenseReimbursement,
      reimbursedClaimIds: queuedClaims.map((claim) => claim._id),
      deductions: {
        lateDeductions: toDecimal128(attendanceDeduction),
        unpaidLeaveDeductions: toDecimal128(calculation.unpaidLeaveDeduction),
        taxPlaceholder: toDecimal128(taxAmount),
        loanEmiPlaceholder: toDecimal128(loanRecovered),
        totalDeductions: toDecimal128(totalDeductions),
      },
      netPay: toDecimal128(netPay),
      settlement: {
        leaveEncashmentDays,
        leaveEncashmentAmount,
        loanRecovered,
        loanStillOutstanding,
        otherDeductions: manualDeduction,
      },
      attendanceSummary: {
        presentDays,
        absentDays,
        lateMinutes,
        overtimeMinutes,
        unpaidLeaveDays: deductionDays.approvedUnpaidLeaveDays,
      },
      status: needsReview ? 'NEEDS_REVIEW' : 'APPROVED',
      reviewReason: needsReview ? 'Deductions exceed final earnings.' : null,
      trace: [
        { step: 'finalSettlement', offboardingId: offboarding._id, lastWorkingDate: lwd, generatedBy: actorUserId },
        { step: 'salaryStructure', source: salary.source, basic: slipBasic, allowances: slipAllowances },
        ...(variablePay.salaryTrace ? [variablePay.salaryTrace] : []),
        {
          step: 'proration',
          formula: 'earnedGross = (basic + allowances) * payableDays / totalBasisDays',
          activeFrom: windowStart,
          activeTo: lwd,
          payableDays: calculation.payableDays,
          totalBasisDays: calculation.totalBasisDays,
          result: calculation.earnedGrossPay,
        },
        {
          step: 'leaveAndAbsence',
          approvedUnpaidLeaveDays: deductionDays.approvedUnpaidLeaveDays,
          unexcusedAbsentDays: deductionDays.unexcusedAbsentDays,
          result: calculation.unpaidLeaveDeduction,
        },
        { step: 'attendanceFines', lateMinutes, earlyMinutes, result: attendanceDeduction },
        { step: 'overtime', minutes: overtimeMinutes, result: overtimePay },
        { step: 'expenseReimbursement', claims: queuedClaims.map((c) => c._id), result: expenseReimbursement },
        { step: 'leaveEncashment', days: leaveEncashmentDays, result: leaveEncashmentAmount },
        { step: 'tax', taxableIncome, monthlyTax: taxAmount, slabConfigured: taxResult.requiresManualConfig !== true },
        { step: 'loanRecovery', outstanding, recovered: loanRecovered, stillOutstanding: loanStillOutstanding },
        { step: 'net', gross: grossPay, deductions: totalDeductions, net: netPay, clamped: needsReview },
      ],
    }], { session });

    for (const repayment of repayments) {
      await LoanRepayment.create([{
        companyId,
        loanId: repayment.loanId,
        employeeId: employee._id,
        payslipId: payslip._id,
        amount: toDecimal128(repayment.amount),
        principalBefore: toDecimal128(repayment.before),
        principalAfter: toDecimal128(repayment.after),
        repaymentDate: new Date(),
      }], { session });
    }

    if (queuedClaims.length) {
      await ExpenseClaim.updateMany(
        { _id: { $in: queuedClaims.map((c) => c._id) }, companyId },
        { $set: { settlementStatus: 'ADJUSTED_IN_PAYROLL', adjustedPayslipId: payslip._id, settledAt: new Date() } },
        { session }
      );
    }

    if (encashLeaves) {
      const paidTypeIds = (await LeaveBalance.find({ companyId, employeeId: employee._id, year })
        .populate('leaveTypeId', 'isPaid')
        .session(session))
        .filter((balance) => balance.leaveTypeId?.isPaid !== false)
        .map((balance) => balance._id);
      if (paidTypeIds.length) {
        await LeaveBalance.updateMany(
          { _id: { $in: paidTypeIds } },
          { $set: { remaining: 0, pending: 0 } },
          { session }
        );
      }
    }

    // Keep the employee active until exit letters are issued, so the final
    // payslip can still be opened in the app. Monthly payroll skips them via
    // finalSettlementPayslipId.
    await Employee.updateOne(
      { _id: employee._id, companyId },
      {
        $set: {
          lastWorkingDate: lwd,
          finalSettlementPayslipId: payslip._id,
          finalSettlementPeriod: { year, month },
        },
      },
      { session }
    );

    offboarding.finalSettlementPayslipId = payslip._id;
    offboarding.status = 'settled';
    offboarding.settlementDetails = {
      proratedBasicPay: roundMoney((salary.basicSalary * calculation.payableDays) / (calculation.totalBasisDays || 1)),
      proratedGrossSalary: calculation.earnedGrossPay,
      payableDays: calculation.payableDays,
      totalBasisDays: calculation.totalBasisDays,
      expenseReimbursement,
      encashedLeavesCount: leaveEncashmentDays,
      leaveEncashmentAmount,
      unpaidLeaveDeduction: calculation.unpaidLeaveDeduction,
      attendanceDeduction,
      outstandingLoanDeduction: loanRecovered,
      loanStillOutstanding,
      totalDeductions,
      netSettlementAmount: netPay,
      isNegativeBalance: needsReview || loanStillOutstanding > 0,
      settledAt: new Date(),
      settledBy: actorUserId,
      remarks: remarks || (loanStillOutstanding > 0
        ? `Employee still owes ${loanStillOutstanding} on loans after settlement.`
        : 'Final settlement issued.'),
    };
    await offboarding.save({ session });

    await session.commitTransaction();
    calculationSummary = { year, month, grossPay, totalDeductions, netPay, needsReview, loanStillOutstanding, calculation };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  const emailSent = calculationSummary.needsReview
    ? false
    : await emailFinalSettlementPayslip({
      companyId,
      employeeId: employee._id,
      payslipId: payslip._id,
      lastWorkingDate: lwd,
    });

  return {
    offboarding: await Offboarding.findById(offboarding._id),
    payslip,
    emailSent,
    needsReview: calculationSummary.needsReview,
  };
}

/** Email the final payslip. Never throws: a mail failure must not undo settlement. */
export async function emailFinalSettlementPayslip({ companyId, employeeId, payslipId, lastWorkingDate }) {
  try {
    const [company, employee, payslip] = await Promise.all([
      Company.findById(companyId).select('name currency').lean(),
      Employee.findOne({ _id: employeeId, companyId }).populate('userId', 'email').lean(),
      Payslip.findOne({ _id: payslipId, companyId }).lean(),
    ]);
    if (!employee || !payslip || payslip.status === 'NEEDS_REVIEW') return false;
    const recipient = employee.email || employee.userId?.email;
    if (!recipient) return false;

    const result = await sendEmail({
      to: recipient,
      ...finalSettlementEmail({
        firstName: employee.firstName,
        companyName: company?.name,
        currency: company?.currency || 'PKR',
        lastWorkingDate: lastWorkingDate || employee.lastWorkingDate,
        payableDays: payslip.payableDays,
        totalBasisDays: payslip.totalBasisDays,
        grossPay: toMoney(payslip.earnings?.grossPay),
        totalDeductions: toMoney(payslip.deductions?.totalDeductions),
        netPay: toMoney(payslip.netPay),
        loanStillOutstanding: payslip.settlement?.loanStillOutstanding || 0,
      }),
    });
    return !!result?.success;
  } catch {
    return false;
  }
}
