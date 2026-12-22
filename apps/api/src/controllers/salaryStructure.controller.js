import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { SalaryStructureService } from '../services/salaryStructure.service.js';
import { canEditEmployeePay } from '../services/employmentPatch.service.js';

export const createSalaryStructure = asyncHandler(async (req, res) => {
  if (!canEditEmployeePay(req.user?.role)) {
    throw new ApiError(403, 'Only HR or Company Admin can change employee pay.');
  }

  const {
    employeeId,
    effectiveFrom,
    basicPay,
    allowances,
    currency,
    notes,
    salaryTypeId, // TICKET-014B: Optional Flexible Salary Type reference
  } = req.body;

  const structure = await SalaryStructureService.createSalaryStructure({
    companyId: req.companyId || req.user.companyId,
    employeeId,
    effectiveFrom,
    basicPay,
    allowances,
    currency,
    notes,
    salaryTypeId: salaryTypeId || null, // Nullable for standard fixed structure
    createdBy: req.user._id,
  });

  return res
    .status(201)
    .json(new ApiResponse(201, structure, 'Salary structure revision created successfully.'));
});

const assertCanReadSalary = (req, employeeId) => {
  const permissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  if (permissions.includes('*') || permissions.includes('payroll.read')) return;
  if (req.user?.employeeId && String(req.user.employeeId) === String(employeeId)) return;
  throw new ApiError(403, 'You can only view your own salary.');
};

export const getActiveSalary = asyncHandler(async (req, res) => {
  const { employeeId } = req.params;
  assertCanReadSalary(req, employeeId);
  const { date } = req.query;

  const targetDate = date ? new Date(date) : new Date();
  const structure = await SalaryStructureService.getActiveSalaryStructure(
    req.companyId,
    employeeId,
    targetDate
  );

  if (!structure) {
    throw new ApiError(
      404,
      'No active salary structure found for this employee on the specified date.'
    );
  }

  return res
    .status(200)
    .json(new ApiResponse(200, structure, 'Active salary structure retrieved successfully.'));
});

export const getSalaryHistory = asyncHandler(async (req, res) => {
  const { employeeId } = req.params;
  assertCanReadSalary(req, employeeId);

  const history = await SalaryStructureService.getSalaryHistory(req.user.companyId, employeeId);

  return res
    .status(200)
    .json(new ApiResponse(200, history, 'Salary history retrieved successfully.'));
});