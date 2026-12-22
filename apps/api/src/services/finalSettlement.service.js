import mongoose from 'mongoose';
import { Offboarding } from '../models/offboarding.model.js';
import { ClearanceChecklistItem } from '../models/clearanceChecklist.model.js';
import { Employee } from '../models/employee.model.js';
import { Company } from '../models/company.model.js';
import { Payslip } from '../models/payslip.model.js';
import { PayrollRun } from '../models/payrollRun.model.js';
import { SalaryStructure } from '../models/salaryStructure.model.js';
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
  resolveEffectiveSalary,
} from '../utils/payrollCalculator.js';
import { calculateProgressiveTax } from './taxCalculation.service.js';
import { releasePayslipSideEffects } from './payrollOrchestration.service.js';
import { syncLoginAccessForEmployee } from './teamMember.service.js';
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
 * left. Creates a FINAL_SETTLEMENT payslip, marks the employee RESIGNED /
 * TERMINATED with finalSettlementPayslipId (so the monthly run skips them)
 * and emails the employee.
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
  const lwd = DAY(new Date(offboarding.lastWorkingDate));
  const today = DAY(new Date());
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

  const company = await Company.findById(companyId).lean();
  const structures = await SalaryStructure.find({ companyId, employeeId: employee._id, effectiveFrom: { $lte: lwd } })
    .sort({ effectiveFrom: 1 })
    .lean();
  const structure = structures.length ? structures[structures.length - 1] : null;
  const salary = resolveEffectiveSalary({ structure, employee, company });
  if (!salary) {
    throw new ApiError(400, 'This employee has no salary configured (no salary structure, no basic salary and no company default).');
  }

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

    const deductionDays = calculatePayrollUnpaidDays({
      leaveRequests,
      attendanceRecords,
      periodStart: windowStart,
      periodEnd: lwd,
      companyConfig: company,
    });

    const calculation = calculateEmployeeMonthlyPayWithSalaryHistory({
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
      structures,
    });

    let lateMinutes = 0;
    let earlyMinutes = 0;
    let overtimeMinutes = 0;
    let presentDays = 0;
    let absentDays = 0;
    for (const record of attendanceRecords) {
      if (['PRESENT', 'LATE'].includes(record.status)) {
        presentDays += 1;
        lateMinutes += record.lateMinutes || 0;
        earlyMinutes += record.earlyLeaveMinutes || 0;
        overtimeMinutes += record.overtimeMinutes || 0;
      } else if (record.status === 'HALF_DAY') {
        presentDays += 0.5;
        absentDays += 0.5;
        lateMinutes += record.lateMinutes || 0;
        earlyMinutes += record.earlyLeaveMinutes || 0;
      } else if (record.status === 'ABSENT') {
        absentDays += 1;
      }
    }
    const shiftHours = company?.settings?.workingHoursPerDay || 8;
    const overtimeMultiplier = company?.settings?.overtimeMultiplier || 1.5;
    const perMinuteRate = calculation.perDayRate / shiftHours / 60;
    const attendanceDeduction = roundMoney((lateMinutes + earlyMinutes) * perMinuteRate);
    const overtimePay = roundMoney(overtimeMinutes * perMinuteRate * overtimeMultiplier);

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

    const taxableIncome = Math.max(0, roundMoney(
      calculation.earnedGrossPay + overtimePay + leaveEncashmentAmount - attendanceDeduction - calculation.unpaidLeaveDeduction
    ));
    const taxResult = await calculateProgressiveTax(companyId, taxableIncome, { seedIfMissing: false });
    const taxAmount = roundMoney(taxResult.monthlyTax || 0);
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
        basicSalary: toDecimal128(salary.basicSalary),
        allowances: toDecimal128(salary.allowances),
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
        unpaidLeaveDays: deductionDays.totalDeductionDays,
      },
      status: needsReview ? 'NEEDS_REVIEW' : 'APPROVED',
      reviewReason: needsReview ? 'Deductions exceed final earnings.' : null,
      trace: [
        { step: 'finalSettlement', offboardingId: offboarding._id, lastWorkingDate: lwd, generatedBy: actorUserId },
        { step: 'salaryStructure', source: salary.source, basic: salary.basicSalary, allowances: salary.allowances },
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

    // 6. Mark the exit so the monthly run never pays this employee again.
    const exitStatus = offboarding.initiatedType === 'self-resignation' ? 'RESIGNED' : 'TERMINATED';
    await Employee.updateOne(
      { _id: employee._id, companyId },
      {
        $set: {
          employmentStatus: exitStatus,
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

  // Exited employees lose login access (Company Admin accounts are untouched).
  await syncLoginAccessForEmployee({
    ...employee,
    userId: employee.userId?._id || employee.userId,
    employmentStatus: offboarding.initiatedType === 'self-resignation' ? 'RESIGNED' : 'TERMINATED',
  });

  // Email the final payslip summary (never fails the request).
  let emailSent = false;
  if (employee.email && !calculationSummary.needsReview) {
    const result = await sendEmail({
      to: employee.email,
      ...finalSettlementEmail({
        firstName: employee.firstName,
        companyName: company?.name,
        currency: company?.currency || 'PKR',
        lastWorkingDate: lwd,
        payableDays: calculationSummary.calculation.payableDays,
        totalBasisDays: calculationSummary.calculation.totalBasisDays,
        grossPay: calculationSummary.grossPay,
        totalDeductions: calculationSummary.totalDeductions,
        netPay: calculationSummary.netPay,
        loanStillOutstanding: calculationSummary.loanStillOutstanding,
      }),
    });
    emailSent = !!result?.success;
  }

  return {
    offboarding: await Offboarding.findById(offboarding._id),
    payslip,
    emailSent,
    needsReview: calculationSummary.needsReview,
  };
}
