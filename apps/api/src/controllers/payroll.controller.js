import { PayrollRun } from '../models/payrollRun.model.js';
import { Payslip } from '../models/payslip.model.js';
import { calculatePayrollRunOrchestrator } from '../services/payrollOrchestration.service.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { Employee } from '../models/employee.model.js';
import { sendEmail } from '../utils/sendEmail.js';
import { payslipReadyEmail } from '../utils/emailTemplates.js';
import { plainMoney, toMoney, withEmployeeCode } from '../utils/money.js';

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
    }).select('email firstName name').lean();
    const employeeById = new Map(employees.map((e) => [String(e._id), e]));

    let sent = 0;
    for (const payslip of payslips) {
      const employee = employeeById.get(String(payslip.employeeId));
      if (!employee?.email) continue;
      const result = await sendEmail({
        to: employee.email,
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

  run.status = 'APPROVED';
  run.approvedBy = req.user._id || req.user.id;
  run.lockedAt = new Date();
  await run.save();

  await Payslip.updateMany(
    { payrollRunId: run._id, companyId },
    { $set: { status: 'APPROVED' } }
  );

  void notifyPayslipsReady(companyId, run);

  return res
    .status(200)
    .json(new ApiResponse(200, plainMoney(run), 'Payroll run approved and locked successfully.'));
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

  return res.status(200).json(new ApiResponse(200, serializePayslips(payslips), 'Payslips retrieved successfully.'));
});

/**
 * 6. ESS: Employee View Own Payslip
 */
export const getMyPayslips = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const userId = req.user._id || req.user.id;

  const payslips = await Payslip.find({
    companyId,
    status: { $in: ['APPROVED', 'PAID'] },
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