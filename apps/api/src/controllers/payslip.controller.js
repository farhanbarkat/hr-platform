import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { Payslip } from '../models/payslip.model.js';
import { PayslipAdjustment } from '../models/payslipAdjustment.model.js';
import { Employee } from '../models/employee.model.js';
import { PayslipPdfService } from '../services/payslipPdf.service.js';
import mongoose from 'mongoose';
import { plainMoney, toMoneyNumber, withEmployeeCode } from '../utils/money.js';
import { PayrollRun } from '../models/payrollRun.model.js';
import { emailFinalSettlementPayslip } from '../services/finalSettlement.service.js';

const RELEASED_STATUSES = ['APPROVED', 'RETURNED', 'PAID', 'PUBLISHED'];

export const getPayslip = asyncHandler(async (req, res) => {
  const { payslipId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(payslipId)) {
    throw new ApiError(400, 'This payslip could not be opened. Refresh the page and try again.');
  }

  const payslip = await Payslip.findOne({ _id: payslipId, companyId: req.companyId })
    .populate({
      path: 'employeeId',
      select: 'firstName lastName employeeId email designation departmentId userId',
      populate: { path: 'userId', select: 'name email' },
    });
  if (!payslip) throw new ApiError(404, 'Payslip not found.');

  const role = String(req.user?.role || '').toUpperCase();
  const permissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  const canViewAll = ['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN', 'ADMIN'].includes(role)
    || permissions.includes('*')
    || permissions.includes('payroll.read');

  const employee = payslip.employeeId;
  const ownerEmployee = await Employee.findOne({
    companyId: req.companyId,
    $or: [
      { userId: req.user._id },
      ...(req.user.employeeId ? [{ _id: req.user.employeeId }] : []),
    ],
  }).select('_id').lean();
  const isOwner = ownerEmployee && String(employee?._id || employee) === String(ownerEmployee._id);

  const slipEmployeeId = employee?._id || employee;
  const isTeamManager = !canViewAll
    && permissions.includes('payroll.view_payslips')
    && ownerEmployee
    && slipEmployeeId
    && await Employee.exists({
      _id: slipEmployeeId,
      companyId: req.companyId,
      $or: [{ managerId: ownerEmployee._id }, { reportingManagerId: ownerEmployee._id }],
    });

  if (!canViewAll && !isOwner && !isTeamManager) {
    throw new ApiError(403, 'You can only open your own payslip, or a payslip for someone who reports to you.');
  }
  if (!canViewAll && !RELEASED_STATUSES.includes(payslip.status)) {
    throw new ApiError(403, 'This payslip is not released yet.');
  }

  return res.status(200).json(new ApiResponse(200, withEmployeeCode(plainMoney(payslip)), 'Payslip retrieved successfully.'));
});

export const createAdjustment = asyncHandler(async (req, res) => {
  const { payslipId, type, amount, reason } = req.body;

  if (!payslipId || !type || amount === undefined || !reason) {
    throw new ApiError(400, 'payslipId, type, amount, and reason are mandatory.');
  }
  if (!mongoose.Types.ObjectId.isValid(payslipId)) {
    throw new ApiError(400, 'This payslip could not be opened. Refresh the page and try again.');
  }

  const payslip = await Payslip.findOne({ _id: payslipId, companyId: req.companyId });
  if (!payslip) {
    throw new ApiError(404, 'Payslip not found.');
  }
  if (payslip.status === 'PAID') {
    throw new ApiError(400, 'A paid payslip cannot be adjusted. Reverse the payout first.');
  }
  if (!['APPROVED', 'RETURNED'].includes(payslip.status)) {
    throw new ApiError(400, 'Adjustments can be posted only after the payslip is approved.');
  }

  const delta = Number(amount);
  if (!Number.isFinite(delta) || delta <= 0) {
    throw new ApiError(400, 'Adjustment amount must be greater than zero.');
  }
  const signed = type === 'DEDUCTION' ? -delta : delta;
  const nextNet = Math.max(0, Math.round((toMoneyNumber(payslip.netPay, 'net pay') + signed) * 100) / 100);

  const adjustment = await PayslipAdjustment.create({
    companyId: req.companyId,
    payslipId,
    employeeId: payslip.employeeId,
    payrollRunId: payslip.payrollRunId,
    type,
    amount: mongoose.Types.Decimal128.fromString(delta.toFixed(2)),
    reason,
    createdBy: req.user._id,
  });

  await Payslip.updateOne(
    { _id: payslip._id, companyId: req.companyId },
    { $set: { netPay: mongoose.Types.Decimal128.fromString(nextNet.toFixed(2)) } },
    { bypassImmutability: true }
  );

  if (payslip.payrollRunId) {
    const run = await PayrollRun.findOne({ _id: payslip.payrollRunId, companyId: req.companyId });
    if (run && run.status !== 'PAID') {
      const slips = await Payslip.find({ companyId: req.companyId, payrollRunId: run._id }).select('netPay').lean();
      const totalNet = slips.reduce((sum, slip) => sum + toMoneyNumber(slip.netPay, 'net pay'), 0);
      run.totalNet = mongoose.Types.Decimal128.fromString(totalNet.toFixed(2));
      await run.save();
    }
  }

  return res
    .status(201)
    .json(new ApiResponse(201, { ...plainMoney(adjustment), netPay: nextNet }, 'Payslip adjustment applied to net pay.'));
});

export const generatePdf = asyncHandler(async (req, res) => {
  const { payslipId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(payslipId)) {
    throw new ApiError(400, 'This payslip could not be opened. Refresh the page and try again.');
  }
  const result = await PayslipPdfService.generateAndUploadPayslip(payslipId, req.companyId);
  return res.status(200).json(new ApiResponse(200, result, 'Payslip PDF generated successfully.'));
});

export const getDownloadUrl = asyncHandler(async (req, res) => {
  const { payslipId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(payslipId)) {
    throw new ApiError(400, 'This payslip could not be opened. Refresh the page and try again.');
  }
  const result = await PayslipPdfService.getDownloadUrl(payslipId, req.user, req.companyId);
  if (result.downloadUrl && result.downloadUrl.startsWith('/')) {
    result.downloadUrl = `${req.protocol}://${req.get('host')}${result.downloadUrl}`;
  }
  return res.status(200).json(new ApiResponse(200, result, 'Download URL generated.'));
});

export const explainPayslip = asyncHandler(async (req, res) => {
  const payslip = await Payslip.findOne({
    _id: req.params.payslipId,
    companyId: req.companyId,
  }).select('trace reviewReason status period employeeId earnings deductions netPay');
  if (!payslip) throw new ApiError(404, 'Payslip not found.');
  return res.status(200).json(new ApiResponse(200, {
    trace: payslip.trace || [],
    status: payslip.status,
    reviewReason: payslip.reviewReason,
    period: payslip.period,
  }, 'Payslip calculation trace retrieved.'));
});

export const reviewPayslip = asyncHandler(async (req, res) => {
  const { payslipId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(payslipId)) {
    throw new ApiError(400, 'This payslip could not be opened. Refresh the page and try again.');
  }

  const note = String(req.body?.note || '').trim();
  if (note.length < 3) {
    throw new ApiError(400, 'Add a short review note before clearing this payslip.');
  }

  const payslip = await Payslip.findOne({ _id: payslipId, companyId: req.companyId });
  if (!payslip) throw new ApiError(404, 'Payslip not found.');
  if (payslip.status !== 'NEEDS_REVIEW') {
    throw new ApiError(400, 'Only a payslip marked NEEDS_REVIEW can be cleared by review.');
  }

  const isFinalSettlement = payslip.payslipType === 'FINAL_SETTLEMENT';
  payslip.status = isFinalSettlement ? 'APPROVED' : 'CALCULATED';
  payslip.reviewReason = `Reviewed by HR: ${note}`;
  await payslip.save();

  let emailSent = false;
  if (isFinalSettlement) {
    emailSent = await emailFinalSettlementPayslip({
      companyId: req.companyId,
      employeeId: payslip.employeeId,
      payslipId: payslip._id,
    });
  }

  return res.status(200).json(new ApiResponse(200, {
    payslip: plainMoney(payslip),
    emailSent,
  }, isFinalSettlement
    ? (emailSent
      ? 'Final settlement reviewed and emailed to the employee.'
      : 'Final settlement reviewed. The employee email could not be sent.')
    : 'Payslip reviewed and returned to calculated status.'));
});

export const updatePayslip = asyncHandler(async (req, res) => {
  const { payslipId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(payslipId)) {
    throw new ApiError(400, 'This payslip could not be opened. Refresh the page and try again.');
  }

  const payslip = await Payslip.findOne({ _id: payslipId, companyId: req.companyId });
  if (!payslip) {
    throw new ApiError(404, 'Payslip not found');
  }

  const allowedFields = ['earnings', 'deductions', 'netPay', 'attendanceSummary', 'status'];
  const updateFields = Object.fromEntries(
    Object.entries(req.body || {}).filter(([field]) => allowedFields.includes(field))
  );
  if (Object.keys(updateFields).length === 0) {
    throw new ApiError(400, 'At least one valid payslip field is required.');
  }

  Object.assign(payslip, updateFields);
  await payslip.save();

  return res
    .status(200)
    .json(new ApiResponse(200, plainMoney(payslip), 'Payslip updated successfully.'));
});