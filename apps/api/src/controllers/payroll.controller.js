import mongoose from 'mongoose';
import { PayrollRun } from '../models/payrollRun.model.js';
import { Payslip } from '../models/payslip.model.js';
import { applyPayslipSideEffects, calculatePayrollRunOrchestrator } from '../services/payrollOrchestration.service.js';
import {
  snapshotPayslipsForRun,
  getDisbursementRows,
  exportDisbursementExcel,
  markPayslipsPaid,
  markPayslipReturned,
  updateUnpaidPayoutSnapshot,
  reversePayrollRun,
  setPayslipArrears,
} from '../services/payrollDisbursement.service.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { writeAuditLog } from '../services/auditMeta.service.js';
import { Employee } from '../models/employee.model.js';
import { sendEmail } from '../utils/sendEmail.js';
import { payslipReadyEmail } from '../utils/emailTemplates.js';
import { plainMoney, toMoney, withEmployeeCode } from '../utils/money.js';
import {
  companyTodayIso,
  monthEndIso,
  payrollPeriodStatus,
} from '../utils/companyCalendar.js';

// Payslip/run JSON for the web & mobile apps: plain numeric amounts and the
// real employee code (stored on Employee as `employeeId`).
const EMPLOYEE_FIELDS = 'firstName lastName employeeId email designation departmentId';
const serializePayslips = (payslips) => plainMoney(payslips).map(withEmployeeCode);

// Email each employee in an approved run that their payslip is ready.
// Runs after the HTTP response; sends one at a time to respect SMTP rate
// limits and never throws.
const notifyPayslipsReady = async (companyId, run) => {
  try {
    const [company, payslips] = await Promise.all([
      Company.findById(companyId).select('name currency').lean(),
      Payslip.find({ payrollRunId: run._id, companyId }).select('employeeId netPay period').lean(),
    ]);
    const employees = await Employee.find({
      _id: { $in: payslips.map((p) => p.employeeId) },
      companyId,
    }).select('email firstName name userId').populate('userId', 'email').lean();
    const employeeById = new Map(employees.map((e) => [String(e._id), e]));

    let sent = 0;
    for (const payslip of payslips) {
      const employee = employeeById.get(String(payslip.employeeId));
      const recipient = employee?.email || employee?.userId?.email;
      if (!recipient) continue;
      const result = await sendEmail({
        to: recipient,
        ...payslipReadyEmail({
          firstName: employee.firstName || employee.name,
          companyName: company?.name,
          period: payslip.period || run.period,
          netPay: toMoney(payslip.netPay),
          currency: company?.currency,
        }),
      });
      if (result.success) sent += 1;
    }
    console.log(`[Payroll] Payslip emails for run ${run._id}: ${sent}/${payslips.length} sent.`);
  } catch (error) {
    console.error(`[Payroll] Failed to send payslip emails for run ${run._id}:`, error.message);
  }
};

/**
 * 1. Initialize a new Payroll Run in DRAFT state
 */
export const createPayrollRun = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { year, month } = req.body;

  if (!year || !month) {
    throw new ApiError(400, 'Year and month (1-12) are required.');
  }

  const company = await Company.findById(companyId).select('timezone defaultTimezone').lean();
  const todayIso = companyTodayIso(company);
  if (payrollPeriodStatus(Number(year), Number(month), todayIso) === 'FUTURE') {
    throw new ApiError(400, `Payroll for ${month}/${year} cannot be opened before that month starts.`);
  }

  const existingRun = await PayrollRun.findOne({
    companyId,
    'period.year': Number(year),
    'period.month': Number(month),
  });

  if (existingRun) {
    throw new ApiError(409, `Payroll run already exists for period ${month}/${year}.`);
  }

  const startDate = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  const endDate = new Date(Date.UTC(Number(year), Number(month), 0, 23, 59, 59, 999));

  const run = await PayrollRun.create({
    companyId,
    period: {
      year: Number(year),
      month: Number(month),
      startDate,
      endDate,
    },
    status: 'DRAFT',
    createdBy: req.user._id || req.user.id,
  });

  return res
    .status(201)
    .json(new ApiResponse(201, plainMoney(run), `Payroll run initialized for ${month}/${year} in DRAFT state.`));
});

/**
 * 2. Calculate Payroll Run (Explicit separate action)
 */
export const calculatePayrollRun = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { id } = req.params;

  const result = await calculatePayrollRunOrchestrator(companyId, id);

  return res
    .status(200)
    .json(new ApiResponse(200, { ...result, run: plainMoney(result.run) }, 'Payroll run calculated successfully. Ready for review.'));
});

/**
 * 3. Approve Payroll Run (Explicit separate action by HR/Admin)
 */
export const approvePayrollRun = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { id } = req.params;

  const run = await PayrollRun.findOne({ _id: id, companyId });
  if (!run) {
    throw new ApiError(404, 'Payroll run not found.');
  }

  if (run.status !== 'CALCULATED') {
    throw new ApiError(400, `Cannot approve a run in '${run.status}' state. Run must be in 'CALCULATED' state.`);
  }

  const company = await Company.findById(companyId).select('timezone defaultTimezone').lean();
  const todayIso = companyTodayIso(company);
  const monthEnd = monthEndIso(run.period.year, run.period.month);
  if (payrollPeriodStatus(run.period.year, run.period.month, todayIso) !== 'CLOSED') {
    throw new ApiError(
      400,
      `${run.period.month}/${run.period.year} is still open. Calculate now to preview pay through today. Approve and lock from the day after the month ends, after you recalculate.`
    );
  }
  const calculatedThrough = run.calculatedThrough ? new Date(run.calculatedThrough).toISOString().slice(0, 10) : '';
  if (calculatedThrough < monthEnd) {
    throw new ApiError(
      400,
      `Recalculate ${run.period.month}/${run.period.year} after the month ends, then approve. The last calculation only covers pay through ${calculatedThrough || 'an earlier day'}.`
    );
  }
  const calculatedAtDay = run.calculatedAt ? companyTodayIso(company, new Date(run.calculatedAt)) : '';
  if (!calculatedAtDay || calculatedAtDay <= monthEnd) {
    throw new ApiError(
      400,
      `Recalculate ${run.period.month}/${run.period.year} after the month ends, then approve. A calculation made on the last day does not include punches after that snapshot.`
    );
  }

  // Block approve while any slip still needs review.
  const needsReview = await Payslip.countDocuments({
    companyId,
    payrollRunId: run._id,
    status: 'NEEDS_REVIEW',
  });
  if (needsReview > 0) {
    throw new ApiError(400, `${needsReview} payslip(s) still need review before Approve & Lock.`);
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const lockedRun = await PayrollRun.findOne({ _id: run._id, companyId }).session(session);
    if (!lockedRun || lockedRun.status !== 'CALCULATED') {
      throw new ApiError(409, 'This payroll run is no longer waiting for Approve & Lock.');
    }
    await applyPayslipSideEffects(companyId, lockedRun._id, session);
    lockedRun.status = 'APPROVED';
    lockedRun.approvedBy = req.user._id || req.user.id;
    lockedRun.lockedAt = new Date();
    await lockedRun.save({ session });
    await Payslip.updateMany(
      { payrollRunId: lockedRun._id, companyId, status: { $in: ['CALCULATED', 'DRAFT'] } },
      { $set: { status: 'APPROVED', 'policySnapshot.lockedAt': new Date() } },
      { session, bypassImmutability: true }
    );
    await session.commitTransaction();
    run.status = 'APPROVED';
    run.approvedBy = lockedRun.approvedBy;
    run.lockedAt = lockedRun.lockedAt;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  await snapshotPayslipsForRun(companyId, run, req.user._id || req.user.id);
  await writeAuditLog({
    companyId,
    actor: req.user,
    action: 'PAYROLL_RUN_LOCKED',
    targetResource: 'PayrollRun',
    targetId: run._id,
    reason: req.body?.reason || 'Approve and lock',
    details: { period: run.period, status: run.status },
  });

  // Payslip ready only — Salary credited is sent later on Mark as Paid.
  void notifyPayslipsReady(companyId, run);

  return res
    .status(200)
    .json(new ApiResponse(200, plainMoney(run), 'Payroll run approved and locked. Disbursement is ready.'));
});

export const getPayrollDisbursement = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const data = await getDisbursementRows(companyId, req.params.id);
  return res.status(200).json(new ApiResponse(200, data, 'Disbursement rows retrieved.'));
});

export const exportPayrollDisbursement = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const role = String(req.user?.role || '').toUpperCase();
  if (!['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN', 'ADMIN'].includes(role)) {
    throw new ApiError(403, 'Only Company Admin or HR can download disbursement Excel.');
  }
  const { buffer, fileName, contentType } = await exportDisbursementExcel(
    companyId,
    req.params.id,
    req.user,
    { method: req.query.method }
  );
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  return res.status(200).send(buffer);
});

export const markPayrollPaid = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const result = await markPayslipsPaid(companyId, req.params.id, req.user, {
    paidDate: req.body.paidDate,
    bankReference: req.body.bankReference,
    payslipIds: req.body.payslipIds,
  });
  return res.status(200).json(
    new ApiResponse(200, {
      ...result,
      run: plainMoney(result.run),
    }, result.markedCount
      ? `Marked ${result.markedCount} payslip(s) as paid.`
      : 'No new payslips marked (already paid — idempotent).')
  );
});

export const returnPayrollPayslip = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const result = await markPayslipReturned(companyId, req.params.id, req.user, {
    payslipId: req.body.payslipId,
    reason: req.body.reason,
  });
  return res.status(200).json(new ApiResponse(200, result, 'Payslip marked as RETURNED (unpaid).'));
});

export const updatePayrollPayoutSnapshot = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const result = await updateUnpaidPayoutSnapshot(companyId, req.params.id, req.user, {
    payslipId: req.body.payslipId,
    snapshot: req.body.snapshot,
    reason: req.body.reason,
  });
  return res.status(200).json(new ApiResponse(200, result, 'Payout snapshot updated for unpaid slip.'));
});

export const reversePayrollRunHandler = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const result = await reversePayrollRun(companyId, req.params.id, req.user, {
    reason: req.body.reason,
  });
  return res.status(200).json(new ApiResponse(200, result, 'Payroll run reversed to DRAFT.'));
});

export const setPayrollArrears = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const result = await setPayslipArrears(companyId, req.params.id, req.user, req.body);
  return res.status(200).json(new ApiResponse(200, result, 'Arrears applied to payslip.'));
});

/**
 * 4. Get Payroll Runs List
 */
export const getPayrollRuns = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const runs = await PayrollRun.find({ companyId })
    .populate('createdBy', 'name email')
    .populate('approvedBy', 'name email')
    .sort({ 'period.year': -1, 'period.month': -1 });

  return res.status(200).json(new ApiResponse(200, plainMoney(runs), 'Payroll runs retrieved successfully.'));
});

/**
 * 5. Get Payslips for a Run
 */
export const getPayrollRunPayslips = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const { id } = req.params;

  const payslips = await Payslip.find({ payrollRunId: id, companyId })
    .populate({
      path: 'employeeId',
      select: EMPLOYEE_FIELDS,
      populate: { path: 'userId', select: 'name email' },
    })
    .sort({ createdAt: 1 });

  const role = String(req.user?.role || '').toUpperCase();
  const permissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  const canViewAll = ['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN', 'ADMIN'].includes(role)
    || permissions.includes('*')
    || permissions.includes('payroll.read');
  let visible = payslips;
  if (!canViewAll) {
    const viewerId = req.user?.employeeId;
    const reportIds = viewerId
      ? await Employee.find({
        companyId,
        $or: [{ managerId: viewerId }, { reportingManagerId: viewerId }],
      }).distinct('_id')
      : [];
    const allowed = new Set(reportIds.map((id) => String(id)));
    visible = payslips.filter((slip) => allowed.has(String(slip.employeeId?._id || slip.employeeId)));
  }

  return res.status(200).json(new ApiResponse(200, serializePayslips(visible), 'Payslips retrieved successfully.'));
});

/** Final settlement payslips for a month. These sit outside the monthly run. */
export const getFinalSettlementPayslips = asyncHandler(async (req, res) => {
  const year = Number(req.query.year);
  const month = Number(req.query.month);
  if (!year || !month || month < 1 || month > 12) {
    throw new ApiError(400, 'year and month are required.');
  }

  const payslips = await Payslip.find({
    companyId: req.companyId,
    payslipType: 'FINAL_SETTLEMENT',
    'period.year': year,
    'period.month': month,
  })
    .populate({
      path: 'employeeId',
      select: EMPLOYEE_FIELDS,
      populate: { path: 'userId', select: 'name email' },
    })
    .sort({ createdAt: 1 });

  return res.status(200).json(new ApiResponse(200, serializePayslips(payslips), 'Final settlement payslips retrieved successfully.'));
});

/**
 * 6. ESS: Employee View Own Payslip
 */
export const getMyPayslips = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const userId = req.user._id || req.user.id;

  const payslips = await Payslip.find({
    companyId,
    status: { $in: ['APPROVED', 'RETURNED', 'PAID'] },
  })
    .populate({
      path: 'employeeId',
      match: { $or: [{ userId }, { _id: req.user.employeeId }] },
      select: EMPLOYEE_FIELDS,
    })
    .sort({ 'period.year': -1, 'period.month': -1 });

  const myPayslips = payslips.filter((p) => p.employeeId !== null);

  return res.status(200).json(new ApiResponse(200, serializePayslips(myPayslips), 'My payslips retrieved successfully.'));
});