import mongoose from 'mongoose';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { Loan } from '../models/loan.model.js';
import { LoanRepayment } from '../models/loanRepayment.model.js';
import { Company } from '../models/company.model.js';
import { calculateEmployeeMonthlyPay } from '../utils/payrollCalculator.js';
import { guardEmployeeCanRequest } from '../services/employmentGate.service.js';
import { freezeCompanyPastLastWorkingDay } from '../services/exitFreeze.service.js';
import {
  canApproveForEmployee,
  canReviewCompanyLoans,
  isHrOrAdmin,
  managerIdOf,
  resolveActorEmployee,
  visibleEmployeeFilter,
} from '../services/teamScope.service.js';
import { notifyEmployee, notifyHr, notifyManagerAndDelegate } from '../services/approvalNotify.service.js';
import { writeAuditLog } from '../services/auditMeta.service.js';

const OPEN_LOAN_STATUSES = ['PENDING', 'APPLIED', 'PENDING_MANAGER', 'PENDING_HR'];
const FINAL_LOAN_STATUSES = ['PENDING', 'APPLIED', 'PENDING_HR'];
import { Employee } from '../models/employee.model.js';
import { Payslip } from '../models/payslip.model.js';
import { SalaryStructure } from '../models/salaryStructure.model.js';

/**
 * 1. Apply for Loan (Employee Self-Service)
 */
export const applyLoan = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const {
    requestType: rawRequestType = 'LOAN',
    amount,
    principal,
    tenureMonths,
    reason,
    purpose,
  } = req.body;
  const requestType = String(rawRequestType).toUpperCase();

  if (!['LOAN', 'SALARY_ADVANCE'].includes(requestType)) {
    throw new ApiError(400, "Request type must be either 'LOAN' or 'SALARY_ADVANCE'.");
  }

  const parsedPrincipal = parseFloat(amount ?? principal);
  const parsedTenure = parseInt(tenureMonths, 10);

  if (!parsedPrincipal || parsedPrincipal <= 0) {
    throw new ApiError(400, 'Enter an amount greater than zero.');
  }

  if (requestType === 'LOAN' && (!parsedTenure || parsedTenure < 1 || parsedTenure > 36)) {
    throw new ApiError(400, 'Choose a repayment period between 1 and 36 months.');
  }

  if (requestType === 'LOAN' && !Number.isInteger(parsedTenure)) {
    throw new ApiError(400, 'Tenure in months must be a positive integer.');
  }

  // Resolve current Employee
  const employee = await Employee.findOne({
    companyId,
    $or: [{ userId: req.user._id }, { _id: req.user.employeeId || req.user._id }],
  });

  if (!employee) {
    throw new ApiError(404, 'Your employee profile was not found. Ask HR to link your login to an employee record.');
  }
  const companyForGate = await Company.findById(companyId).select('defaultTimezone timezone').lean();
  await guardEmployeeCanRequest(employee, companyForGate);

  let effectiveTenure = parsedTenure;
  if (requestType === 'SALARY_ADVANCE') {
    const activeSalary = await SalaryStructure.findOne({
      companyId,
      employeeId: employee._id,
      effectiveFrom: { $lte: new Date() },
    }).sort({ effectiveFrom: -1 });
    const basicSalary = Number(
      employee.basicSalary ||
      employee.salaryStructure?.basicSalary ||
      activeSalary?.basicPay?.toString() ||
      0
    );
    const maxAdvanceAllowed = parseFloat((basicSalary * 0.5).toFixed(2));
    if (parsedPrincipal > maxAdvanceAllowed) {
      throw new ApiError(
        400,
        `Salary advance cannot exceed 50% of your basic salary (Max: ${maxAdvanceAllowed})`
      );
    }

    const existingAdvance = await Loan.findOne({
      companyId,
      employeeId: employee._id,
      requestType: 'SALARY_ADVANCE',
      status: { $in: [...OPEN_LOAN_STATUSES, 'APPROVED', 'ACTIVE'] },
    });
    if (existingAdvance) {
      throw new ApiError(400, 'You already have an active or pending salary advance.');
    }

    effectiveTenure = 1;
    const nextPayrollDate = new Date();
    nextPayrollDate.setMonth(nextPayrollDate.getMonth() + 1);
    const contractEndDate = employee.contractEndDate
      ? new Date(employee.contractEndDate)
      : null;
    if (contractEndDate && nextPayrollDate > contractEndDate) {
      throw new ApiError(
        400,
        `This salary advance would be recovered after the contract end date (${contractEndDate.toISOString().split('T')[0]}). Choose a smaller amount or ask HR.`
      );
    }
  }

  // Guard: Check if employee already has an active or pending loan
  const existingActiveLoan = requestType === 'LOAN'
    ? await Loan.findOne({
      companyId,
      employeeId: employee._id,
      requestType: 'LOAN',
      status: { $in: [...OPEN_LOAN_STATUSES, 'APPROVED', 'ACTIVE'] },
    })
    : null;

  if (existingActiveLoan) {
    throw new ApiError(
      400,
      `You already have a loan in '${existingActiveLoan.status}' status. Complete or resolve it before applying again.`
    );
  }

  // Calculate standard Monthly EMI
  const monthlyEmiVal = requestType === 'SALARY_ADVANCE'
    ? parsedPrincipal
    : parseFloat((parsedPrincipal / effectiveTenure).toFixed(2));

  const loan = await Loan.create({
    companyId,
    employeeId: employee._id,
    requestType,
    principal: mongoose.Types.Decimal128.fromString(parsedPrincipal.toFixed(2)),
    monthlyEmi: mongoose.Types.Decimal128.fromString(monthlyEmiVal.toFixed(2)),
    remainingBalance: mongoose.Types.Decimal128.fromString(parsedPrincipal.toFixed(2)),
    tenureMonths: effectiveTenure,
    purpose: reason ?? purpose ?? '',
    status: managerIdOf(employee) ? 'PENDING_MANAGER' : 'PENDING_HR',
  });
  const employeeName = `${employee.firstName || ''} ${employee.lastName || ''}`.trim() || 'An employee';
  if (loan.status === 'PENDING_MANAGER') {
    await notifyManagerAndDelegate(companyId, employee, 'Loan request waiting', `${employeeName} submitted a loan or salary advance.`);
  } else {
    await notifyHr(companyId, 'Loan request waiting', `${employeeName} submitted a loan or salary advance.`);
  }

  const populatedLoan = await Loan.findById(loan._id).populate(
    'employeeId',
    'firstName lastName employeeId designation email'
  );

  return res.status(201).json(
    new ApiResponse(201, populatedLoan, 'Loan application submitted successfully.')
  );
});

/**
 * 2. Get Employee Loans (ESS - Self View)
 */
export const getMyLoans = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { requestType } = req.query;

  const employee = await Employee.findOne({
    companyId,
    $or: [{ userId: req.user._id }, { _id: req.user.employeeId || req.user._id }],
  });

  if (!employee) {
    throw new ApiError(404, 'Employee profile not found.');
  }

  const query = { companyId, employeeId: employee._id };
  if (requestType) {
    const normalizedType = String(requestType).toUpperCase();
    if (!['LOAN', 'SALARY_ADVANCE'].includes(normalizedType)) {
      throw new ApiError(400, 'Choose Loan or Salary advance, then try again.');
    }
    query.requestType = normalizedType;
  }

  const loans = await Loan.find(query)
    .populate('approvedBy', 'email role')
    .sort({ createdAt: -1 });

  return res.status(200).json(
    new ApiResponse(200, loans, 'Employee loans retrieved successfully.')
  );
});

const assertLoanReviewer = async (req, loan) => {
  const employee = await Employee.findOne({
    _id: loan.employeeId?._id || loan.employeeId,
    companyId: req.companyId,
  });
  const actor = await resolveActorEmployee(req);
  const hrReviewer = canReviewCompanyLoans(req.user);
  if (hrReviewer) return { employee, actor, hrReviewer };
  if (loan.status !== 'PENDING_MANAGER') {
    throw new ApiError(403, 'HR approval is required for this loan.');
  }
  const allowed = await canApproveForEmployee(req.companyId, actor, employee);
  if (!allowed) throw new ApiError(403, 'You can review loans only for your team, or while covering that manager.');
  return { employee, actor, hrReviewer };
};

/**
 * 3. Review Loan Approval Flags (Pre-approval Check for HR/Admin)
 */
export const checkLoanPreApproval = asyncHandler(async (req, res) => {
  const { loanId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(loanId)) {
    throw new ApiError(400, 'This loan request could not be opened. Refresh the page and try again.');
  }

  const loan = await Loan.findOne({
    _id: new mongoose.Types.ObjectId(loanId),
    companyId: new mongoose.Types.ObjectId(req.companyId),
  }).populate(
    'employeeId',
    'firstName lastName employeeId contractEndDate joiningDate designation email managerId reportingManagerId'
  );

  if (!loan) {
    throw new ApiError(404, 'This loan request could not be found. Refresh the page and try again.');
  }
  await assertLoanReviewer(req, loan);

  const flags = [];
  const currentDate = new Date();
  const estimatedPayoff = new Date(currentDate);
  estimatedPayoff.setMonth(estimatedPayoff.getMonth() + loan.tenureMonths);

  const contractEndDate = loan.employeeId?.contractEndDate
    ? new Date(loan.employeeId.contractEndDate)
    : null;

  if (contractEndDate && estimatedPayoff > contractEndDate) {
    flags.push({
      code: 'CONTRACT_EXPIRY_OVERRUN',
      severity: 'WARNING',
      message: `Proposed repayment schedule (${loan.tenureMonths} months, payoff by ${estimatedPayoff.toISOString().split('T')[0]}) extends past the employee's contract end date (${contractEndDate.toISOString().split('T')[0]}).`,
    });
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        loan,
        estimatedPayoffDate: estimatedPayoff,
        contractEndDate,
        flags,
      },
      'Pre-approval evaluation generated.'
    )
  );
});

/**
 * 4. Approve or Reject Loan (HR / Company Admin Only)
 */
export const processLoanApproval = asyncHandler(async (req, res) => {
  const { loanId } = req.params;
  const { decision, rejectionReason } = req.body;

  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    throw new ApiError(400, "Decision must be either 'APPROVED' or 'REJECTED'.");
  }

  await freezeCompanyPastLastWorkingDay(req.companyId);
  const loan = await Loan.findOne({
    _id: new mongoose.Types.ObjectId(loanId),
    companyId: new mongoose.Types.ObjectId(req.companyId),
  }).populate(
    'employeeId',
    'firstName lastName employeeId contractEndDate designation'
  );

  if (!loan) {
    throw new ApiError(404, 'This loan request could not be found. Refresh the page and try again.');
  }

  if (!OPEN_LOAN_STATUSES.includes(loan.status)) {
    throw new ApiError(400, `This loan is already ${String(loan.status).toLowerCase().replaceAll('_', ' ')}. Refresh the page to see the latest status.`);
  }

  const { hrReviewer } = await assertLoanReviewer(req, loan);
  const applicant = await Employee.findOne({
    _id: loan.employeeId?._id || loan.employeeId,
    companyId: req.companyId,
  }).select('userId email');
  const selfByUser = applicant?.userId && String(applicant.userId) === String(req.user._id);
  const selfByEmail = applicant?.email && String(applicant.email).toLowerCase() === String(req.user.email || '').toLowerCase();
  if (selfByUser || selfByEmail) {
    throw new ApiError(403, 'Self-approval is blocked. You cannot approve or reject your own loan.');
  }

  if (decision === 'REJECTED') {
    loan.status = 'REJECTED';
    loan.rejectionReason = rejectionReason || 'Application rejected by management.';
    loan.approvedBy = req.user._id;
    loan.approvedAt = new Date();
    await loan.save();
    await writeAuditLog({
      companyId: req.companyId,
      actor: req.user,
      action: 'LOAN_REJECTED',
      targetResource: 'Loan',
      targetId: loan._id,
      reason: loan.rejectionReason,
      details: { employeeId: loan.employeeId?._id || loan.employeeId, decision },
    });
    await notifyEmployee(req.companyId, loan.employeeId?._id || loan.employeeId, 'Loan request rejected', 'Your loan or salary advance was rejected.');

    return res.status(200).json(
      new ApiResponse(200, loan, 'Loan application has been rejected.')
    );
  }

  if (loan.status === 'PENDING_MANAGER') {
    const applicantEmployee = await Employee.findOne({
      _id: loan.employeeId?._id || loan.employeeId,
      companyId: req.companyId,
    });
    const actor = await resolveActorEmployee(req);
    const allowed = await canApproveForEmployee(req.companyId, actor, applicantEmployee);
    if (!allowed) {
      throw new ApiError(403, 'Manager approval is still required. HR cannot skip the manager stage.');
    }
    loan.status = 'PENDING_HR';
    loan.managerApprovedBy = req.user._id;
    await loan.save();
    await writeAuditLog({
      companyId: req.companyId,
      actor: req.user,
      action: 'LOAN_MANAGER_APPROVED',
      targetResource: 'Loan',
      targetId: loan._id,
      reason: req.body?.reason || 'Manager approved loan or salary advance',
      details: { employeeId: loan.employeeId?._id || loan.employeeId, decision },
    });
    await notifyHr(req.companyId, 'Loan request ready for HR', 'A manager approved a loan or salary advance. Finance review is next.');
    return res.status(200).json(
      new ApiResponse(200, loan, 'Loan approved by manager and sent to HR.')
    );
  }

  if (!FINAL_LOAN_STATUSES.includes(loan.status)) {
    throw new ApiError(400, 'This loan is not waiting for HR approval. Refresh the page to see the latest status.');
  }
  if (!hrReviewer) {
    throw new ApiError(403, 'HR approval is required for this loan.');
  }

  const now = new Date();
  const payoffDate = new Date(now);
  payoffDate.setMonth(payoffDate.getMonth() + loan.tenureMonths);

  const contractEnd = loan.employeeId?.contractEndDate
    ? new Date(loan.employeeId.contractEndDate)
    : null;

  const flags = [];
  if (contractEnd && payoffDate > contractEnd) {
    flags.push({
      code: 'CONTRACT_EXPIRY_OVERRUN',
      severity: 'WARNING',
      message: `Repayment schedule extends past known contract end date (${contractEnd.toISOString().split('T')[0]}). Approver acknowledged flag.`,
    });
  }

  loan.status = 'APPROVED';
  loan.approvedBy = req.user._id;
  loan.approvedAt = now;
  loan.disbursementDate = now;
  loan.expectedPayoffDate = payoffDate;
  loan.approvalFlags = flags;

  await loan.save();
  await writeAuditLog({
    companyId: req.companyId,
    actor: req.user,
    action: 'LOAN_APPROVED',
    targetResource: 'Loan',
    targetId: loan._id,
    reason: req.body?.reason || 'Loan or salary advance approved',
    details: { employeeId: loan.employeeId?._id || loan.employeeId, decision, flags },
  });
  await notifyEmployee(req.companyId, loan.employeeId?._id || loan.employeeId, 'Loan request approved', 'Your loan or salary advance was approved.');

  return res.status(200).json(
    new ApiResponse(
      200,
      loan,
      flags.length > 0
        ? 'Loan approved with contract overrun warning flag.'
        : 'Loan approved successfully.'
    )
  );
});

/**
 * 5. List All Loans (Admin/HR Directory)
 */
export const getAllCompanyLoans = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  await freezeCompanyPastLastWorkingDay(companyId);
  const { status, employeeId, requestType } = req.query;

  const query = { companyId };
  if (!canReviewCompanyLoans(req.user)) {
    const scope = await visibleEmployeeFilter(req);
    if (scope) Object.assign(query, scope);
  }
  if (String(status || '').toUpperCase() === 'PENDING') {
    query.status = { $in: OPEN_LOAN_STATUSES };
  } else if (status) {
    query.status = status;
  }
  if (employeeId) query.employeeId = employeeId;
  if (requestType) {
    if (!['LOAN', 'SALARY_ADVANCE'].includes(String(requestType).toUpperCase())) {
      throw new ApiError(400, 'Choose Loan or Salary advance, then try again.');
    }
    query.requestType = String(requestType).toUpperCase();
  }

  const loans = await Loan.find(query)
    .populate('employeeId', 'firstName lastName employeeId email department designation contractEndDate')
    .populate('approvedBy', 'email role')
    .sort({ createdAt: -1 });

  return res.status(200).json(
    new ApiResponse(200, loans, 'Company loans retrieved successfully.')
  );
});

/**
 * 6. Get Loan Repayment History (Independent Audit Collection - TICKET-030)
 */
export const getLoanRepaymentHistory = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { loanId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(loanId)) {
    throw new ApiError(400, 'This loan request could not be opened. Refresh the page and try again.');
  }

  const loan = await Loan.findOne({ _id: loanId, companyId }).select('employeeId');
  if (!loan) throw new ApiError(404, 'Loan application not found for this company.');
  if (!canReviewCompanyLoans(req.user)) {
    const actor = await resolveActorEmployee(req);
    const target = await Employee.findOne({ _id: loan.employeeId, companyId });
    const self = actor && String(actor._id) === String(loan.employeeId);
    const team = await canApproveForEmployee(companyId, actor, target);
    if (!self && !team) {
      throw new ApiError(403, 'You can open repayment history only for your own loan or a loan from your team.');
    }
  }

  const repayments = await LoanRepayment.find({
    loanId: new mongoose.Types.ObjectId(loanId),
    companyId: new mongoose.Types.ObjectId(companyId),
  })
    .populate('payslipId', 'period netPay status')
    .sort({ repaymentDate: -1 });

  return res.status(200).json(
    new ApiResponse(200, repayments, 'Loan repayment history retrieved successfully.')
  );
});

/**
 * 7. Execute Atomic Monthly Payroll Run with Auto Loan Deduction (TICKET-030)
 */
export const runMonthlyPayroll = asyncHandler(async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const { month, year } = req.body;

  if (!month || !year) {
    throw new ApiError(400, 'Payroll month and year are required.');
  }

  // Safe Month string/number parser
  const monthNames = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
  ];
  const parsedMonth = typeof month === 'string' && isNaN(month)
    ? monthNames.indexOf(month.toLowerCase()) + 1
    : Number(month);

  const parsedYear = Number(year);

  // MongoDB Transaction to guarantee atomicity
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const company = await Company.findById(companyId).session(session);
    let employees = await Employee.find({
      companyId,
      $or: [
        { isActive: true },
        { isActive: { $exists: false } },
        { status: 'ACTIVE' },
      ],
    }).session(session);

    if (!employees || employees.length === 0) {
      employees = await Employee.find({ companyId }).session(session);
    }

    if (!employees || employees.length === 0) {
      throw new Error('No employee records exist for this company.');
    }

    const generatedPayslips = [];
    const generatedPayrollRunId = new mongoose.Types.ObjectId();

    for (const emp of employees) {
      // 1. Check for Active Approved Loan within Transaction Session
      const activeLoan = await Loan.findOne({
        companyId,
        employeeId: emp._id,
        status: { $in: ['APPROVED', 'ACTIVE'] },
        remainingBalance: { $gt: mongoose.Types.Decimal128.fromString('0') },
      }).session(session);

      let emiDeduction = 0;
      let repaymentAudit = null;

      if (activeLoan) {
        const currentBalance = parseFloat(activeLoan.remainingBalance.toString());
        const configuredEmi = parseFloat(activeLoan.monthlyEmi.toString());

        emiDeduction = Math.min(configuredEmi, currentBalance);
        repaymentAudit = {
          loanId: activeLoan._id,
          principalBefore: currentBalance,
        };
      }

      // 2. Compute the configured prorated financial breakdown
      const basic = parseFloat(emp.salaryStructure?.basicSalary?.toString() || emp.basicSalary?.toString() || 0);
      const allowances = parseFloat(emp.salaryStructure?.allowances?.toString() || 0);
      const calculation = calculateEmployeeMonthlyPay({
        employee: emp,
        companyConfig: company,
        year: parsedYear,
        month: parsedMonth,
        loanEmi: emiDeduction,
      });
      const grossPay = calculation.earnedGrossPay;
      const totalDeductions = calculation.unpaidLeaveDeduction + calculation.loanEmiDeduction;
      const netPay = calculation.netPay;

      if (activeLoan && calculation.loanEmiDeduction > 0) {
        const newBalance = parseFloat((repaymentAudit.principalBefore - calculation.loanEmiDeduction).toFixed(2));
        activeLoan.remainingBalance = mongoose.Types.Decimal128.fromString(newBalance.toFixed(2));
        if (newBalance <= 0) activeLoan.status = 'COMPLETED';
        await activeLoan.save({ session });
        repaymentAudit.amount = calculation.loanEmiDeduction;
        repaymentAudit.principalAfter = newBalance;
      }

      // 3. Create Payslip inside Session matching exact Schema fields
      const payslip = new Payslip({
        companyId,
        employeeId: emp._id,
        payrollRunId: generatedPayrollRunId,
        period: {
          year: parsedYear,
          month: parsedMonth,
        },
        calculationBasis: calculation.calculationBasis,
        totalBasisDays: calculation.totalBasisDays,
        payableDays: calculation.payableDays,
        perDayRate: mongoose.Types.Decimal128.fromString(calculation.perDayRate.toFixed(2)),
        earnings: {
          basicSalary: mongoose.Types.Decimal128.fromString(basic.toFixed(2)),
          allowances: mongoose.Types.Decimal128.fromString(allowances.toFixed(2)),
          overtimePay: mongoose.Types.Decimal128.fromString('0.00'),
          grossPay: mongoose.Types.Decimal128.fromString(grossPay.toFixed(2)),
        },
        deductions: {
          lateDeductions: mongoose.Types.Decimal128.fromString('0.00'),
          unpaidLeaveDeductions: mongoose.Types.Decimal128.fromString(calculation.unpaidLeaveDeduction.toFixed(2)),
          taxPlaceholder: mongoose.Types.Decimal128.fromString('0.00'),
          loanEmiPlaceholder: mongoose.Types.Decimal128.fromString(calculation.loanEmiDeduction.toFixed(2)),
          totalDeductions: mongoose.Types.Decimal128.fromString(totalDeductions.toFixed(2)),
        },
        netPay: mongoose.Types.Decimal128.fromString(netPay.toFixed(2)),
        status: 'DRAFT',
      });

      await payslip.save({ session });

      // 4. Create LoanRepayment audit document inside Session
      if (repaymentAudit && calculation.loanEmiDeduction > 0) {
        const repayment = new LoanRepayment({
          companyId,
          loanId: repaymentAudit.loanId,
          employeeId: emp._id,
          payslipId: payslip._id,
          amount: mongoose.Types.Decimal128.fromString(calculation.loanEmiDeduction.toFixed(2)),
          principalBefore: mongoose.Types.Decimal128.fromString(
            repaymentAudit.principalBefore.toFixed(2)
          ),
          principalAfter: mongoose.Types.Decimal128.fromString(
            repaymentAudit.principalAfter.toFixed(2)
          ),
          repaymentDate: new Date(),
        });

        await repayment.save({ session });
      }

      generatedPayslips.push(payslip);
    }

    // Commit Transaction
    await session.commitTransaction();
    session.endSession();

    return res.status(201).json(
      new ApiResponse(
        201,
        generatedPayslips,
        'Monthly payroll processed and loan EMIs deducted atomically.'
      )
    );
  } catch (error) {
    // Rollback changes on any failure
    await session.abortTransaction();
    session.endSession();
    throw new ApiError(500, 'Payroll could not be completed, so no payslips were saved. Fix the payroll issue and run it again.');
  }
});