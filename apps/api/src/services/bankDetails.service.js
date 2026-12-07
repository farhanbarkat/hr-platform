import { Employee } from '../models/employee.model.js';
import { AuditLog } from '../models/auditLog.model.js';
import { ApiError } from '../utils/ApiError.js';

const pickBank = (input = {}) => ({
  bankName: String(input.bankName || '').trim(),
  accountTitle: String(input.accountTitle || '').trim(),
  accountNumber: String(input.accountNumber || '').trim(),
  iban: String(input.iban || '').trim().toUpperCase(),
});

const bankSnapshot = (employee) => ({
  bankName: employee.bankDetails?.bankName || '',
  accountTitle: employee.bankDetails?.accountTitle || '',
  accountNumber: employee.bankDetails?.accountNumber || '',
  iban: employee.bankDetails?.iban || '',
  paymentMethod: employee.paymentMethod || 'BANK',
});

/**
 * HR/Admin applies bank details immediately (audited).
 * Employees create a pending request instead.
 */
export async function applyOrRequestBankDetails({
  companyId,
  employeeId,
  actor,
  bankDetails,
  paymentMethod,
  asHr = false,
}) {
  const employee = await Employee.findOne({ _id: employeeId, companyId });
  if (!employee) throw new ApiError(404, 'Employee not found.');

  const proposed = pickBank(bankDetails || {});
  const method = paymentMethod
    ? String(paymentMethod).toUpperCase()
    : employee.paymentMethod || 'BANK';
  if (paymentMethod && !['BANK', 'CASH', 'CHEQUE'].includes(method)) {
    throw new ApiError(400, 'paymentMethod must be BANK, CASH, or CHEQUE.');
  }

  const actorId = actor._id || actor.id;
  const before = bankSnapshot(employee);

  if (!asHr) {
    employee.bankChangeRequest = {
      status: 'PENDING',
      proposed,
      proposedPaymentMethod: paymentMethod ? method : null,
      requestedAt: new Date(),
      requestedBy: actorId,
      reviewNote: '',
    };
    await employee.save();
    await AuditLog.create({
      companyId,
      performedBy: actorId,
      action: 'EMPLOYEE_BANK_CHANGE_REQUESTED',
      targetResource: 'Employee',
      targetId: employee._id,
      details: { before, proposed, paymentMethod: method },
    });
    return { pending: true, employee };
  }

  employee.bankDetails = {
    ...proposed,
    lastChangedAt: new Date(),
  };
  if (paymentMethod) employee.paymentMethod = method;
  employee.bankChangeRequest = {
    status: 'NONE',
    proposed: { bankName: '', accountTitle: '', accountNumber: '', iban: '' },
    requestedAt: null,
    requestedBy: null,
    reviewNote: '',
  };
  await employee.save();

  await AuditLog.create({
    companyId,
    performedBy: actorId,
    action: 'EMPLOYEE_BANK_DETAILS_CHANGED',
    targetResource: 'Employee',
    targetId: employee._id,
    details: { before, after: bankSnapshot(employee), source: 'HR_DIRECT' },
  });

  return { pending: false, employee };
}

export async function reviewBankChangeRequest({
  companyId,
  employeeId,
  actor,
  approve,
  reviewNote = '',
}) {
  const employee = await Employee.findOne({ _id: employeeId, companyId });
  if (!employee) throw new ApiError(404, 'Employee not found.');
  if (employee.bankChangeRequest?.status !== 'PENDING') {
    throw new ApiError(400, 'No pending bank change request for this employee.');
  }

  const actorId = actor._id || actor.id;
  const before = bankSnapshot(employee);
  const proposed = pickBank(employee.bankChangeRequest.proposed || {});
  const proposedMethod = employee.bankChangeRequest.proposedPaymentMethod;

  if (approve) {
    employee.bankDetails = {
      ...proposed,
      lastChangedAt: new Date(),
    };
    if (proposedMethod && ['BANK', 'CASH', 'CHEQUE'].includes(String(proposedMethod).toUpperCase())) {
      employee.paymentMethod = String(proposedMethod).toUpperCase();
    }
  }

  employee.bankChangeRequest = {
    status: 'NONE',
    proposed: { bankName: '', accountTitle: '', accountNumber: '', iban: '' },
    proposedPaymentMethod: null,
    requestedAt: null,
    requestedBy: null,
    reviewNote: String(reviewNote || ''),
  };
  await employee.save();

  await AuditLog.create({
    companyId,
    performedBy: actorId,
    action: approve ? 'EMPLOYEE_BANK_DETAILS_CHANGED' : 'EMPLOYEE_BANK_CHANGE_REJECTED',
    targetResource: 'Employee',
    targetId: employee._id,
    details: {
      before,
      after: approve ? bankSnapshot(employee) : before,
      proposed,
      approved: Boolean(approve),
      reviewNote: String(reviewNote || ''),
    },
  });

  return employee;
}
