import { describe, expect, test, jest, beforeEach } from '@jest/globals';

/**
 * Jest resolves unstable_mockModule paths relative to tests/setup.js → ../src/...
 */
const companyId = '507f1f77bcf86cd799439011';
const runId = '507f1f77bcf86cd799439012';
const slipA = '507f1f77bcf86cd799439013';
const slipB = '507f1f77bcf86cd799439014';
const actorId = '507f1f77bcf86cd799439015';

const session = {
  startTransaction: jest.fn(),
  commitTransaction: jest.fn(),
  abortTransaction: jest.fn(),
  endSession: jest.fn(),
};

jest.unstable_mockModule('../src/models/payrollRun.model.js', () => ({
  PayrollRun: {
    findOne: jest.fn(),
  },
}));
const chainCount = (value) => {
  const p = Promise.resolve(value);
  p.session = jest.fn().mockResolvedValue(value);
  return p;
};
const chainFind = (value) => {
  const result = {
    session: jest.fn().mockResolvedValue(value),
    select: jest.fn().mockReturnValue({
      session: jest.fn().mockResolvedValue(value),
    }),
  };
  return result;
};

jest.unstable_mockModule('../src/models/payslip.model.js', () => ({
  Payslip: {
    find: jest.fn(),
    countDocuments: jest.fn(),
    updateOne: jest.fn(),
  },
}));
jest.unstable_mockModule('../src/models/employee.model.js', () => ({
  Employee: { find: jest.fn() },
}));
jest.unstable_mockModule('../src/models/company.model.js', () => ({
  Company: { findById: jest.fn() },
}));
jest.unstable_mockModule('../src/models/department.model.js', () => ({
  Department: { find: jest.fn() },
}));
jest.unstable_mockModule('../src/models/auditLog.model.js', () => ({
  AuditLog: { create: jest.fn().mockResolvedValue([{}]) },
}));
jest.unstable_mockModule('../src/utils/sendEmail.js', () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));
jest.unstable_mockModule('../src/services/payrollOrchestration.service.js', () => ({
  releasePayslipSideEffects: jest.fn(),
}));

const mongoose = await import('mongoose');
jest.spyOn(mongoose.default, 'startSession').mockResolvedValue(session);

const { PayrollRun } = await import('../models/payrollRun.model.js');
const { Payslip } = await import('../models/payslip.model.js');
const { markPayslipsPaid, reversePayrollRun } = await import('./payrollDisbursement.service.js');

describe('markPayslipsPaid idempotency + reverse guards', () => {
  beforeEach(() => {
    session.startTransaction.mockClear();
    session.commitTransaction.mockClear();
    session.abortTransaction.mockClear();
    session.endSession.mockClear();
    PayrollRun.findOne.mockReset();
    Payslip.find.mockReset();
    Payslip.countDocuments.mockReset();
    Payslip.updateOne.mockReset();
  });

  test('second mark-paid on already PAID selection is idempotent (0 newly marked)', async () => {
    const run = {
      _id: runId,
      status: 'APPROVED',
      period: { year: 2026, month: 4 },
      save: jest.fn(),
      toObject: () => ({ _id: runId, status: 'APPROVED' }),
    };
    PayrollRun.findOne.mockResolvedValue(run);
    Payslip.countDocuments
      .mockReturnValueOnce(chainCount(2)) // already paid in selection
      .mockReturnValueOnce(chainCount(0)); // remaining unpaid
    Payslip.find.mockReturnValue(chainFind([])); // no unpaid targets
    Payslip.updateOne.mockResolvedValue({ modifiedCount: 0 });

    const result = await markPayslipsPaid(companyId, runId, { _id: actorId }, {
      paidDate: '2026-04-30',
      bankReference: 'FT-1',
      payslipIds: [slipA, slipB],
    });

    expect(result.markedCount).toBe(0);
    expect(result.alreadyPaidSkipped).toBe(2);
    expect(Payslip.updateOne).not.toHaveBeenCalled();
  });

  test('reverse blocked when any slip is already PAID', async () => {
    PayrollRun.findOne.mockResolvedValue({
      _id: runId,
      status: 'APPROVED',
      period: { year: 2026, month: 4 },
    });
    Payslip.countDocuments.mockResolvedValue(1);
    Payslip.find.mockReturnValue(chainFind([]));

    await expect(
      reversePayrollRun(companyId, runId, { _id: actorId }, { reason: 'Wrong gross' })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('reverse blocked on PAID run', async () => {
    PayrollRun.findOne.mockResolvedValue({
      _id: runId,
      status: 'PAID',
      period: { year: 2026, month: 4 },
    });

    await expect(
      reversePayrollRun(companyId, runId, { _id: actorId }, { reason: 'Too late' })
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
