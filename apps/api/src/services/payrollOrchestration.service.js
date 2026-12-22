import mongoose from 'mongoose';
import { PayrollRun } from '../models/payrollRun.model.js';
import { Payslip } from '../models/payslip.model.js';
import { Employee } from '../models/employee.model.js';
import { AttendanceRecord } from '../models/attendance.model.js';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { SalaryStructure } from '../models/salaryStructure.model.js';
import { Loan } from '../models/loan.model.js';
import { LoanRepayment } from '../models/loanRepayment.model.js';
import { ExpenseClaim } from '../models/expenseClaim.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';
import { getCompanyReadiness } from './companyReadiness.service.js';
import { calculateProgressiveTax } from './taxCalculation.service.js';
import { roundMoney, toDecimal128, toMoneyNumber } from '../utils/money.js';
import {
  calculateEmployeeMonthlyPayWithSalaryHistory,
  calculatePayrollNetPay,
  calculatePayrollUnpaidDays,
  payrollEligibility,
  payrollSkipReason,
  PAYROLL_SKIP_LABELS,
  resolveEffectiveSalary,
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
  const absenceDeductionEnabled = company?.settings?.absenceDeductionReviewed
    ? company.settings.deductAbsentDays !== false
    : true;
  const payrollCompany = {
    ...company.toObject(),
    settings: {
      ...(company.settings?.toObject?.() || company.settings || {}),
      deductAbsentDays: absenceDeductionEnabled,
    },
  };
  const asOfDate = new Date();
  const { startDate, endDate, year, month } = run.period;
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
    const eligibility = payrollEligibility(emp, year, month);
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
  }).sort({ effectiveFrom: 1 }).lean();
  const structuresByEmployee = new Map();
  for (const structure of salaryStructures) {
    const key = String(structure.employeeId);
    if (!structuresByEmployee.has(key)) structuresByEmployee.set(key, []);
    structuresByEmployee.get(key).push(structure);
  }

  for (const emp of employees) {
    const empName = emp.userId?.name || `${emp.firstName || ''} ${emp.lastName || ''}`.trim() || 'Unknown Employee';
    const structures = structuresByEmployee.get(String(emp._id)) || [];
    const structure = structures.length ? structures[structures.length - 1] : null;
    // Structure -> employee record -> company default (payrollDefaults.defaultBasicPay)
    const salary = resolveEffectiveSalary({ structure, employee: emp, company: payrollCompany });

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

    validEmployeeProfiles.push({
      emp,
      basicSalary: salary.basicSalary,
      allowances: salary.allowances,
      salarySource: salary.source,
      empName,
      structure,
      structures,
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
  const standardShiftHours = company?.settings?.workingHoursPerDay || 8;
  const overtimeMultiplier = company?.settings?.overtimeMultiplier || 1.5;
  const payslipBulkOps = [];
  const repaymentAudits = [];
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
    }

    for (const item of validEmployeeProfiles) {
    const { emp, structure, structures, salarySource } = item;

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

    const windowStartStr = emp.payrollWindow.activeStart.toISOString().slice(0, 10);
    const windowEndStr = emp.payrollWindow.activeEnd.toISOString().slice(0, 10);
    for (const record of attendanceRecords) {
      const recordDay = String(record.date).slice(0, 10);
      if (recordDay < windowStartStr || recordDay > windowEndStr) continue;
      if (record.status === 'PRESENT' || record.status === 'LATE' || record.status === 'HALF_DAY') {
        lateMinutesTotal += record.lateMinutes || 0;
        earlyLeaveMinutesTotal += record.earlyLeaveMinutes || 0;
        overtimeMinutesTotal += record.overtimeMinutes || 0;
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
      const unassignedOff = schedule?.shiftName === 'Unassigned' && companyOff;
      if (schedule?.isDayOff || unassignedOff) dayOffDates.push(dateKey);
    }
    const payrollDeductionDays = calculatePayrollUnpaidDays({
      leaveRequests,
      attendanceRecords,
      periodStart: activeStart,
      periodEnd: activeEnd,
      companyConfig: payrollCompany,
      dayOffDates,
      asOfDate,
    });
    const presentDaysCount = payrollDeductionDays.presentDays;
    const absentDaysCount = payrollDeductionDays.absentDays;

    const activeLoan = await Loan.findOne({
      companyId,
      employeeId: emp._id,
      status: 'APPROVED',
      remainingBalance: { $gt: mongoose.Types.Decimal128.fromString('0.00') },
    }).session(session);
    const loanBalance = activeLoan ? toMoneyNumber(activeLoan.remainingBalance, `${item.empName} loan balance`) : 0;
    const configuredEmi = activeLoan ? toMoneyNumber(activeLoan.monthlyEmi, `${item.empName} loan EMI`) : 0;
    const calculation = calculateEmployeeMonthlyPayWithSalaryHistory({
      employee: emp,
      companyConfig: payrollCompany,
      year,
      month,
      unpaidDays: payrollDeductionDays.totalDeductionDays,
      unpaidDaysByDate: payrollDeductionDays.unpaidDaysByDate || [],
      loanEmi: Math.min(configuredEmi, loanBalance),
      structures: structures || (structure ? [structure] : []),
    });
    const basicSalary = calculation.salarySegments?.length
      ? calculation.salarySegments[calculation.salarySegments.length - 1].basicSalary
      : item.basicSalary;
    const allowances = calculation.salarySegments?.length
      ? calculation.salarySegments[calculation.salarySegments.length - 1].allowances
      : item.allowances;
    const perDayRate = calculation.perDayRate;
    const perMinuteRate = perDayRate / standardShiftHours / 60;

    // TICKET-017 AC-2: Explicit itemized deductions for Late Arrival and Early Departure
    const lateDeduction = roundMoney(lateMinutesTotal * perMinuteRate);
    const earlyLeaveDeduction = roundMoney(earlyLeaveMinutesTotal * perMinuteRate);
    const totalLateAndEarlyDeductions = roundMoney(lateDeduction + earlyLeaveDeduction);

    const reasonByDate = new Map(
      (payrollDeductionDays.unpaidDaysByDate || []).map((entry) => [entry.date, entry.reason])
    );
    let absenceDeduction = 0;
    let unpaidLeaveOnlyDeduction = 0;
    for (const line of calculation.unpaidLeaveLines || []) {
      if (reasonByDate.get(line.date) === 'UNEXCUSED_ABSENCE') absenceDeduction = roundMoney(absenceDeduction + line.amount);
      else unpaidLeaveOnlyDeduction = roundMoney(unpaidLeaveOnlyDeduction + line.amount);
    }
    if (!(calculation.unpaidLeaveLines || []).length) {
      unpaidLeaveOnlyDeduction = calculation.unpaidLeaveDeduction;
    }
    const unpaidLeaveDeduction = roundMoney(absenceDeduction + unpaidLeaveOnlyDeduction);
    const overtimePay = roundMoney(overtimeMinutesTotal * perMinuteRate * overtimeMultiplier);

    const taxableIncome = Math.max(0, roundMoney(
      calculation.earnedGrossPay + overtimePay - totalLateAndEarlyDeductions - unpaidLeaveDeduction
    ));
    const taxResult = await calculateProgressiveTax(companyId, taxableIncome, { seedIfMissing: false });
    const taxAmount = roundMoney(taxResult.monthlyTax || 0);
    const loanEmiPlaceholder = calculation.loanEmiDeduction;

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

    const grossPay = roundMoney(calculation.earnedGrossPay + overtimePay + totalExpenseReimbursement);
    const totalDeductions = roundMoney(
      totalLateAndEarlyDeductions + unpaidLeaveDeduction + taxAmount + loanEmiPlaceholder
    );
    const { netPay, needsReview } = calculatePayrollNetPay(grossPay, totalDeductions);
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
      { step: 'hourlyRate', formula: 'basic/(workingDays*hours)', inputs: { basicSalary, standardWorkingDays, standardShiftHours }, result: roundMoney(perMinuteRate * 60) },
      { step: 'overtime', minutes: overtimeMinutesTotal, multiplier: overtimeMultiplier, result: overtimePay },
      { step: 'latePenalty', minutes: lateMinutesTotal, result: lateDeduction },
      { step: 'earlyPenalty', minutes: earlyLeaveMinutesTotal, result: earlyLeaveDeduction },
      {
        step: 'leaveAndAbsence',
        formula: '(basic + allowances) / totalBasisDays * (unpaidLeaveDays + unexcusedAbsentDays)',
        approvedUnpaidLeaveDays: payrollDeductionDays.approvedUnpaidLeaveDays,
        unexcusedAbsentDays: payrollDeductionDays.unexcusedAbsentDays,
        presentDays: presentDaysCount,
        absentDays: absentDaysCount,
        absenceDeductionEnabled,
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
      { step: 'net', gross: grossPay, deductions: totalDeductions, net: netPay, clamped: needsReview },
    ];

    if (activeLoan && loanEmiPlaceholder > 0) {
      const newBalance = roundMoney(loanBalance - loanEmiPlaceholder);
      activeLoan.remainingBalance = toDecimal128(newBalance);
      if (newBalance <= 0) activeLoan.status = 'COMPLETED';
      await activeLoan.save({ session });
    }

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
            reviewReason: needsReview ? 'Deductions exceed gross pay.' : null,
            trace,
          },
        },
        upsert: true,
      },
    });

    if (activeLoan && loanEmiPlaceholder > 0) {
      const principalBefore = loanBalance;
      const principalAfter = roundMoney(loanBalance - loanEmiPlaceholder);
      repaymentAudits.push({
        companyId,
        loanId: activeLoan._id,
        employeeId: emp._id,
        amount: toDecimal128(loanEmiPlaceholder),
        principalBefore: toDecimal128(principalBefore),
        principalAfter: toDecimal128(principalAfter),
        repaymentDate: new Date(),
      });
    }
  }

  // Execute bulk payslips insertion atomically
    await Payslip.bulkWrite(payslipBulkOps, { session });
    for (const audit of repaymentAudits) {
      const payslip = await Payslip.findOne({
        payrollRunId: run._id,
        employeeId: audit.employeeId,
      }).session(session);
      await LoanRepayment.create([{ ...audit, payslipId: payslip._id }], { session });
    }

    for (const item of validEmployeeProfiles) {
      const payslip = await Payslip.findOne({
        payrollRunId: run._id,
        employeeId: item.emp._id,
      }).session(session);
      if (payslip?.reimbursedClaimIds?.length) {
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
    }

    run.status = 'CALCULATED';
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