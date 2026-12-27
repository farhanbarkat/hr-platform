import { jest } from '@jest/globals';
import mongoose from 'mongoose';

/**
 * NOTE: In this repo Jest resolves unstable_mockModule paths relative to
 * tests/setup.js, so mock specifiers use ../src/... (not paths relative to this file).
 */

const companyA = new mongoose.Types.ObjectId().toString();
const employeeId = new mongoose.Types.ObjectId().toString();
const userId = new mongoose.Types.ObjectId().toString();
const managerA = new mongoose.Types.ObjectId().toString();
const managerB = new mongoose.Types.ObjectId().toString();
const shiftForeign = new mongoose.Types.ObjectId().toString();
const actorId = new mongoose.Types.ObjectId().toString();

const employeeDoc = {
  _id: employeeId,
  companyId: companyA,
  userId,
  firstName: 'Ali',
  lastName: 'Khan',
  managerId: managerA,
  shiftId: null,
  designation: 'Engineer',
};

jest.unstable_mockModule('../src/models/employee.model.js', () => ({
  Employee: {
    findOne: jest.fn(),
    exists: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn(),
  },
}));
jest.unstable_mockModule('../src/models/user.model.js', () => ({
  User: {
    findOne: jest.fn(),
    updateOne: jest.fn(),
    exists: jest.fn(),
  },
}));
jest.unstable_mockModule('../src/services/invite.service.js', () => ({
  issueInvite: jest.fn(),
}));
jest.unstable_mockModule('../src/models/department.model.js', () => ({
  Department: { exists: jest.fn() },
}));
jest.unstable_mockModule('../src/models/shiftTemplate.model.js', () => ({
  ShiftTemplate: { exists: jest.fn() },
}));
jest.unstable_mockModule('../src/models/shiftAssignment.model.js', () => ({
  ShiftAssignment: {
    findOne: jest.fn(),
    create: jest.fn(),
    updateMany: jest.fn(),
  },
}));
jest.unstable_mockModule('../src/models/salaryStructure.model.js', () => ({
  SalaryStructure: {
    findOne: jest.fn(),
    create: jest.fn(),
  },
}));
jest.unstable_mockModule('../src/models/salaryType.model.js', () => ({
  SalaryType: { exists: jest.fn() },
}));
jest.unstable_mockModule('../src/models/leaveRequest.model.js', () => ({
  LeaveRequest: { find: jest.fn(), updateMany: jest.fn() },
}));
jest.unstable_mockModule('../src/models/auditLog.model.js', () => ({
  AuditLog: { create: jest.fn() },
}));
jest.unstable_mockModule('../src/models/payrollRun.model.js', () => ({
  PayrollRun: { findOne: jest.fn() },
}));
jest.unstable_mockModule('../src/services/rbac.service.js', () => ({
  rbacService: { invalidateUserCache: jest.fn() },
}));
jest.unstable_mockModule('../src/services/salaryStructure.service.js', () => ({
  SalaryStructureService: {
    getActiveSalaryStructure: jest.fn(),
    getSalaryHistory: jest.fn(),
  },
}));
jest.unstable_mockModule('../src/utils/sendEmail.js', () => ({
  sendEmail: jest.fn().mockResolvedValue(undefined),
}));
jest.unstable_mockModule('../src/middlewares/auth.middleware.js', () => ({
  invalidateLiveUserCache: jest.fn(),
  verifyJWT: jest.fn(),
}));

const mongooseSession = {
  withTransaction: jest.fn(async (fn) => fn()),
  endSession: jest.fn(),
};
jest.spyOn(mongoose, 'startSession').mockResolvedValue(mongooseSession);

const { Employee } = await import('../../src/models/employee.model.js');
const { User } = await import('../../src/models/user.model.js');
const { Department } = await import('../../src/models/department.model.js');
const { ShiftTemplate } = await import('../../src/models/shiftTemplate.model.js');
const { SalaryStructure } = await import('../../src/models/salaryStructure.model.js');
const { LeaveRequest } = await import('../../src/models/leaveRequest.model.js');
const { AuditLog } = await import('../../src/models/auditLog.model.js');
const { PayrollRun } = await import('../../src/models/payrollRun.model.js');
const { sendEmail } = await import('../../src/utils/sendEmail.js');
const { issueInvite } = await import('../../src/services/invite.service.js');
const {
  patchEmployeeEmployment,
  assertSalaryEffectiveFromAllowed,
  canEditEmployeePay,
} = await import('../../src/services/employmentPatch.service.js');

const leaveIds = [
  new mongoose.Types.ObjectId().toString(),
  new mongoose.Types.ObjectId().toString(),
];

const chainLean = (value) => ({
  sort: jest.fn().mockReturnValue({
    select: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(value),
      session: jest.fn().mockReturnThis(),
    }),
    lean: jest.fn().mockResolvedValue(value),
    session: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(value),
    }),
  }),
  select: jest.fn().mockReturnValue({
    lean: jest.fn().mockResolvedValue(value),
  }),
  lean: jest.fn().mockResolvedValue(value),
  session: jest.fn().mockReturnValue({
    lean: jest.fn().mockResolvedValue(value),
    select: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(value),
    }),
  }),
});

describe('employmentPatch / salary floor / tenancy', () => {
  const employeeFindOneResult = (doc) => {
    const result = Promise.resolve(doc);
    result.session = jest.fn().mockResolvedValue(doc);
    result.select = jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(doc),
    });
    result.lean = jest.fn().mockResolvedValue(doc);
    return result;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mongooseSession.withTransaction.mockImplementation(async (fn) => fn());
    Employee.findOne.mockImplementation(() => employeeFindOneResult({ ...employeeDoc }));
    User.findOne.mockResolvedValue({ _id: userId, companyId: companyA, role: 'EMPLOYEE', status: 'active', email: 'ali@co.com' });
    User.exists.mockResolvedValue(null);
    User.updateOne.mockResolvedValue({ acknowledged: true });
    Department.exists.mockResolvedValue(true);
    SalaryStructure.findOne.mockReturnValue({
      sort: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(null) }),
      session: jest.fn().mockResolvedValue(null),
    });
    LeaveRequest.find.mockReturnValue({
      session: jest.fn().mockReturnValue({
        select: jest.fn().mockResolvedValue([
          { _id: leaveIds[0], assignedManagerId: managerA },
          { _id: leaveIds[1], assignedManagerId: managerA },
        ]),
      }),
    });
    LeaveRequest.updateMany.mockResolvedValue({ modifiedCount: 2 });
    AuditLog.create.mockResolvedValue([{}]);
    Employee.findOneAndUpdate.mockResolvedValue({ ...employeeDoc, managerId: managerB });
    Employee.updateOne.mockResolvedValue({ acknowledged: true });
  });

  test('effectiveFrom before locked payroll period is rejected', async () => {
    PayrollRun.findOne.mockReturnValue(chainLean({
      period: { year: 2024, month: 6, endDate: new Date(Date.UTC(2024, 5, 30)) },
    }));

    await expect(
      assertSalaryEffectiveFromAllowed(companyA, '2024-06-15')
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      assertSalaryEffectiveFromAllowed(companyA, '2024-07-01')
    ).resolves.toBeTruthy();
  });

  test('Manager role cannot change salary (403)', async () => {
    await expect(
      patchEmployeeEmployment({
        companyId: companyA,
        employeeId,
        actor: { _id: actorId, role: 'MANAGER' },
        body: {
          salaryChange: {
            basicPay: 50000,
            effectiveFrom: '2024-07-01',
          },
        },
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    expect(canEditEmployeePay('MANAGER')).toBe(false);
    expect(canEditEmployeePay('HR')).toBe(true);
    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  test('cross-company managerId is rejected', async () => {
    Employee.exists.mockResolvedValue(false);

    await expect(
      patchEmployeeEmployment({
        companyId: companyA,
        employeeId,
        actor: { _id: actorId, role: 'HR' },
        body: { managerId: managerB },
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/manager does not exist in this company/i),
    });

    expect(Employee.exists).toHaveBeenCalledWith({
      _id: managerB,
      companyId: companyA,
      employmentStatus: { $nin: ['TERMINATED', 'RESIGNED'] },
    });
    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  test('cross-company shiftId is rejected', async () => {
    ShiftTemplate.exists.mockResolvedValue(false);

    await expect(
      patchEmployeeEmployment({
        companyId: companyA,
        employeeId,
        actor: { _id: actorId, role: 'HR' },
        body: { shiftId: shiftForeign },
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/shift does not exist in this company/i),
    });

    expect(ShiftTemplate.exists).toHaveBeenCalledWith({
      _id: shiftForeign,
      companyId: companyA,
      isActive: true,
    });
    expect(mongoose.startSession).not.toHaveBeenCalled();
  });

  test('manager change reassigns PENDING_MANAGER leaves to the new manager (assignedManagerId)', async () => {
    Employee.exists.mockResolvedValue(true);
    Employee.findOne
      .mockImplementationOnce(() => employeeFindOneResult({ ...employeeDoc }))
      .mockImplementationOnce(() => employeeFindOneResult({ ...employeeDoc, managerId: managerB }))
      .mockImplementationOnce(() => employeeFindOneResult({ email: 'boss@co.com', firstName: 'Boss' }));

    const result = await patchEmployeeEmployment({
      companyId: companyA,
      employeeId,
      actor: { _id: actorId, role: 'HR' },
      body: { managerId: managerB },
    });

    expect(result.pendingLeavesTransferred).toBe(2);
    expect(LeaveRequest.find).toHaveBeenCalledWith({
      companyId: companyA,
      employeeId,
      status: 'PENDING_MANAGER',
    });
    // Leaves are actually reassigned — not only counted for the audit payload.
    expect(LeaveRequest.updateMany).toHaveBeenCalledTimes(1);
    expect(LeaveRequest.updateMany).toHaveBeenCalledWith(
      {
        companyId: companyA,
        employeeId,
        status: 'PENDING_MANAGER',
      },
      {
        $set: { assignedManagerId: managerB },
      },
      expect.anything()
    );
    const updateArg = LeaveRequest.updateMany.mock.calls[0][1];
    expect(String(updateArg.$set.assignedManagerId)).toBe(String(managerB));
    expect(String(updateArg.$set.assignedManagerId)).not.toBe(String(managerA));
    expect(AuditLog.create).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'EMPLOYEE_MANAGER_CHANGED',
          details: expect.objectContaining({
            from: managerA,
            to: managerB,
            pendingLeaveRequestsTransferred: 2,
            leaveRequestIds: leaveIds,
          }),
        }),
      ]),
      expect.anything()
    );
    expect(sendEmail).toHaveBeenCalled();
  });

  test('mid-transaction failure rolls back (no committed audit after abort)', async () => {
    PayrollRun.findOne.mockReturnValue(chainLean(null));
    Employee.exists.mockResolvedValue(true);
    SalaryStructure.findOne
      .mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(null) }),
      })
      .mockReturnValueOnce({
        session: jest.fn().mockResolvedValue(null),
      });

    let transactionRan = false;
    let salaryCreateAttempted = false;
    mongooseSession.withTransaction.mockImplementation(async (fn) => {
      transactionRan = true;
      await fn();
    });

    SalaryStructure.create.mockImplementation(async () => {
      salaryCreateAttempted = true;
      throw new Error('simulated disk failure');
    });

    Employee.findOneAndUpdate.mockResolvedValue({ ...employeeDoc, designation: 'Lead' });

    await expect(
      patchEmployeeEmployment({
        companyId: companyA,
        employeeId,
        actor: { _id: actorId, role: 'HR' },
        body: {
          designation: 'Lead',
          salaryChange: {
            basicPay: 75000,
            effectiveFrom: '2024-08-01',
          },
        },
      })
    ).rejects.toThrow(/simulated disk failure/i);

    expect(transactionRan).toBe(true);
    expect(salaryCreateAttempted).toBe(true);
    expect(mongooseSession.endSession).toHaveBeenCalled();
    expect(AuditLog.create).not.toHaveBeenCalled();
  });

  test('HR can correct a work email after the invite is accepted', async () => {
    Employee.exists.mockResolvedValue(null);
    Employee.findOneAndUpdate.mockResolvedValue({ ...employeeDoc, email: 'correct@co.com' });

    const result = await patchEmployeeEmployment({
      companyId: companyA,
      employeeId,
      actor: { _id: actorId, role: 'HR' },
      body: { email: 'correct@co.com' },
    });

    expect(result.emailChanged).toBe(true);
    expect(result.inviteResent).toBe(false);
    expect(User.updateOne).toHaveBeenCalledWith(
      { _id: userId, companyId: companyA },
      { $set: { email: 'correct@co.com' } },
      expect.anything()
    );
    expect(issueInvite).not.toHaveBeenCalled();
  });

  test('correcting a pending invite email sends a fresh invite', async () => {
    User.findOne.mockResolvedValue({
      _id: userId,
      companyId: companyA,
      role: 'EMPLOYEE',
      status: 'invited',
      email: 'wrong@co.com',
    });
    Employee.exists.mockResolvedValue(null);
    Employee.findOneAndUpdate.mockResolvedValue({ ...employeeDoc, email: 'correct@co.com' });
    issueInvite.mockResolvedValue({ link: 'https://opsdeck.example/accept', emailSent: true });

    const result = await patchEmployeeEmployment({
      companyId: companyA,
      employeeId,
      actor: { _id: actorId, role: 'HR' },
      body: { email: 'correct@co.com' },
    });

    expect(result.inviteResent).toBe(true);
    expect(result.emailSent).toBe(true);
    expect(issueInvite).toHaveBeenCalled();
  });
});
