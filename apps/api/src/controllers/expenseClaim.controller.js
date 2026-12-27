import mongoose from 'mongoose';
import { ExpenseClaim } from '../models/expenseClaim.model.js';
import { Employee } from '../models/employee.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { guardEmployeeCanRequest } from '../services/employmentGate.service.js';
import { freezeCompanyPastLastWorkingDay } from '../services/exitFreeze.service.js';
import {
  canApproveForEmployee,
  canReviewCompanyExpenses,
  isHrOrAdmin,
  resolveActorEmployee,
  visibleEmployeeFilter,
  managerIdOf,
} from '../services/teamScope.service.js';
import { notifyEmployee, notifyHr, notifyManagerAndDelegate } from '../services/approvalNotify.service.js';

/**
 * 1. Submit a new expense claim (Employee Self-Service)
 * POST /api/v1/expenses
 */
export const submitExpenseClaim = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const { category, amount, description, receiptDocumentId } = req.body;

  if (!category || !amount || !description) {
    throw new ApiError(400, 'Choose a category, enter the amount, and describe the expense.');
  }

  const parsedAmount = parseFloat(amount);
  if (isNaN(parsedAmount) || parsedAmount <= 0) {
    throw new ApiError(400, 'Amount must be a positive number.');
  }

  // Resolve employee identity from logged-in user
  const employee = await Employee.findOne({
    $or: [{ userId: req.user._id }, { email: req.user.email }],
    companyId,
  });

  if (!employee) {
    throw new ApiError(404, 'Your employee profile was not found. Ask HR to link your login to an employee record.');
  }

  const company = await Company.findById(companyId).select('defaultTimezone timezone').lean();
  await guardEmployeeCanRequest(employee, company);
  const status = managerIdOf(employee) ? 'PENDING_MANAGER' : 'PENDING_HR';

  const claim = await ExpenseClaim.create({
    companyId,
    employeeId: employee._id,
    category: category.toUpperCase(),
    amount: mongoose.Types.Decimal128.fromString(parsedAmount.toFixed(2)),
    description,
    receiptDocumentId: receiptDocumentId || null,
    status,
  });

  const employeeName = `${employee.firstName || ''} ${employee.lastName || ''}`.trim();
  if (status === 'PENDING_MANAGER') {
    await notifyManagerAndDelegate(companyId, employee, 'Expense claim waiting', `${employeeName} submitted an expense claim.`);
  } else {
    await notifyHr(companyId, 'Expense claim waiting', `${employeeName} submitted an expense claim.`);
  }

  return res.status(201).json(
    new ApiResponse(201, claim, 'Expense claim submitted successfully.')
  );
});

/**
 * 2. Get my submitted claims (ESS History & Status)
 * GET /api/v1/expenses/my-claims
 */
export const getMyExpenseClaims = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;

  const employee = await Employee.findOne({
    $or: [{ userId: req.user._id }, { email: req.user.email }],
    companyId,
  });

  if (!employee) {
    throw new ApiError(404, 'Employee record not found.');
  }

  const claims = await ExpenseClaim.find({
    companyId,
    employeeId: employee._id,
  })
    .populate('receiptDocumentId', 'fileName s3Key mimeType fileSize')
    .populate('approvedBy', 'name email')
    .populate('adjustedPayslipId', 'period')
    .sort({ createdAt: -1 })
    .lean();

  const formattedClaims = claims.map((claim) => ({
    ...claim,
    amount: claim.amount ? parseFloat(claim.amount.toString()) : 0,
  }));

  return res.status(200).json(
    new ApiResponse(200, formattedClaims, 'My expense claims retrieved successfully.')
  );
});

/**
 * 3. Get all pending claims queue (HR / Manager Review Queue)
 * GET /api/v1/expenses/queue
 */
export const getExpenseApprovalQueue = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  await freezeCompanyPastLastWorkingDay(companyId);
  const { status = 'PENDING' } = req.query;

  const query = { companyId };
  const companyReviewer = canReviewCompanyExpenses(req.user);
  if (!companyReviewer) {
    const scope = await visibleEmployeeFilter(req);
    if (scope) Object.assign(query, scope);
  }
  if (['PENDING', 'PENDING_MANAGER', 'PENDING_HR'].includes(String(status).toUpperCase()) && !companyReviewer) {
    query.status = 'PENDING_MANAGER';
  } else if (['QUEUED_FOR_PAYROLL', 'PAID_INSTANTLY', 'ADJUSTED_IN_PAYROLL'].includes(status.toUpperCase())) {
    query.settlementStatus = status.toUpperCase();
  } else if (String(status).toUpperCase() === 'PENDING') {
    query.status = { $in: ['PENDING', 'PENDING_MANAGER', 'PENDING_HR'] };
  } else if (status) {
    query.status = status.toUpperCase();
  }

  const claims = await ExpenseClaim.find(query)
    .populate('employeeId', 'firstName lastName email designation departmentId employeeCode')
    .populate('receiptDocumentId', 'fileName s3Key mimeType fileSize')
    .populate('approvedBy', 'name email')
    .populate('adjustedPayslipId', 'period')
    .sort({ createdAt: -1 })
    .lean();

  const formattedClaims = claims.map((claim) => ({
    ...claim,
    amount: claim.amount ? parseFloat(claim.amount.toString()) : 0,
  }));

  return res.status(200).json(
    new ApiResponse(200, formattedClaims, 'Expense approval queue retrieved successfully.')
  );
});

/**
 * 4. Approve or Reject an expense claim
 * PATCH /api/v1/expenses/:id/action
 */
export const reviewExpenseClaim = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const { id } = req.params;
  const {
    action,
    rejectionReason,
    reimbursementMode = 'INSTANT_PAYOUT',
    payoutReference = '',
    adminNote = '',
  } = req.body; // action: "APPROVE" | "REJECT"

  if (!['APPROVE', 'REJECT'].includes(action)) {
    throw new ApiError(400, 'Action must be either APPROVE or REJECT.');
  }
  await freezeCompanyPastLastWorkingDay(companyId);
  const claim = await ExpenseClaim.findOne({ _id: id, companyId }).populate('employeeId');
  if (!claim) {
    throw new ApiError(404, 'Expense claim not found.');
  }

  if (!['PENDING', 'PENDING_MANAGER', 'PENDING_HR'].includes(claim.status)) {
    throw new ApiError(400, `Cannot update claim. Current status is already ${claim.status}.`);
  }

  const actor = await resolveActorEmployee(req);
  const hrReviewer = canReviewCompanyExpenses(req.user);
  const waitingOnManager = claim.status === 'PENDING_MANAGER';
  if (waitingOnManager) {
    const allowed = await canApproveForEmployee(companyId, actor, claim.employeeId);
    if (!allowed && !(action === 'REJECT' && hrReviewer)) {
      throw new ApiError(403, 'Manager approval is still required. HR cannot skip the manager stage.');
    }
  }
  if (!waitingOnManager && !hrReviewer && claim.status !== 'PENDING') {
    throw new ApiError(403, 'HR approval is required for this expense claim.');
  }
  if (claim.status === 'PENDING' && !hrReviewer) {
    const allowed = await canApproveForEmployee(companyId, actor, claim.employeeId);
    if (!allowed) throw new ApiError(403, 'You can approve expenses only for your team, or while covering that manager.');
  }

  // SELF-APPROVAL GUARD: Block approver if the claim belongs to them
  const claimantUserId = claim.employeeId?.userId?.toString();
  const claimantEmail = claim.employeeId?.email;

  if (
    (claimantUserId && claimantUserId === req.user._id.toString()) ||
    (claimantEmail && claimantEmail.toLowerCase() === req.user.email?.toLowerCase())
  ) {
    throw new ApiError(403, 'Self-approval is blocked. You cannot approve or reject your own expense claim.');
  }

  if (
    action === 'APPROVE' &&
    !waitingOnManager &&
    !['INSTANT_PAYOUT', 'PAYROLL_ADJUSTMENT'].includes(reimbursementMode)
  ) {
    throw new ApiError(400, 'A valid reimbursement mode is required when approving a claim.');
  }

  if (action === 'APPROVE' && waitingOnManager) {
    claim.status = 'PENDING_HR';
    claim.managerApprovedBy = req.user._id;
    claim.actionDate = new Date();
    await claim.save();
    await notifyHr(companyId, 'Expense claim ready for HR', 'A manager approved an expense claim. Finance review is next.');
    return res.status(200).json(new ApiResponse(200, claim, 'Expense claim approved by manager and sent to HR.'));
  }

  if (action === 'APPROVE') {
    claim.status = 'APPROVED';
    claim.reimbursementMode = reimbursementMode;
    claim.settlementStatus =
      reimbursementMode === 'PAYROLL_ADJUSTMENT' ? 'QUEUED_FOR_PAYROLL' : 'PAID_INSTANTLY';
    claim.settledAt = reimbursementMode === 'PAYROLL_ADJUSTMENT' ? null : new Date();
    claim.payoutReference = String(payoutReference || '').trim();
    claim.adminNote = String(adminNote || '').trim();
    claim.approvedBy = req.user._id;
    claim.actionDate = new Date();
    claim.rejectionReason = null;
  } else {
    if (!rejectionReason || !rejectionReason.trim()) {
      throw new ApiError(400, 'Rejection reason is required when rejecting a claim.');
    }
    claim.status = 'REJECTED';
    claim.approvedBy = req.user._id;
    claim.actionDate = new Date();
    claim.rejectionReason = rejectionReason.trim();
    claim.adminNote = String(adminNote || '').trim();
  }

  await claim.save();
  await notifyEmployee(
    companyId,
    claim.employeeId?._id || claim.employeeId,
    `Expense claim ${claim.status.toLowerCase()}`,
    `Your expense claim was ${claim.status.toLowerCase()}.`
  );

  return res.status(200).json(
    new ApiResponse(200, claim, `Expense claim ${claim.status.toLowerCase()} successfully.`)
  );
});