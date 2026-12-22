import mongoose from 'mongoose';
import { LeaveType } from '../models/leaveType.model.js';
import { LeaveBalance } from '../models/leaveBalance.model.js';
import { Employee } from '../models/employee.model.js';
import { carryForwardDays } from '../utils/leaveCarryForward.js';

/**
 * Ensures default leave types exist for a company
 */
export const seedDefaultLeaveTypes = async (companyId) => {
  const compId = new mongoose.Types.ObjectId(companyId);

  const defaults = [
    { name: 'Casual Leave', code: 'CASUAL', defaultAllotment: 10, isPaid: true, isDefault: true },
    { name: 'Sick Leave', code: 'SICK', defaultAllotment: 10, isPaid: true, isDefault: true },
    { name: 'Annual Leave', code: 'ANNUAL', defaultAllotment: 14, isPaid: true, isDefault: true },
  ];

  const operations = defaults.map((item) => ({
    updateOne: {
      filter: { companyId: compId, code: item.code },
      update: { $setOnInsert: { ...item, companyId: compId } },
      upsert: true,
    },
  }));

  if (operations.length > 0) {
    await LeaveType.bulkWrite(operations);
  }
};

/**
 * Initializes leave balances for all employees of a company for a target year
 */
export const initializeCompanyLeaveBalances = async (companyId, targetYear = new Date().getFullYear()) => {
  const compId = new mongoose.Types.ObjectId(companyId);
  await seedDefaultLeaveTypes(compId);

  // Flexible employee query: matches active status or all employees of this company
  const [employees, activeLeaveTypes] = await Promise.all([
    Employee.find({
      companyId: compId,
      $or: [
        { status: { $in: ['ACTIVE', 'active'] } },
        { employmentStatus: { $in: ['ACTIVE', 'active', 'PERMANENT', 'PROBATION'] } },
        { status: { $exists: false } }
      ]
    }).select('_id'),
    LeaveType.find({ companyId: compId, isActive: { $ne: false } }),
  ]);

  if (employees.length === 0 || activeLeaveTypes.length === 0) {
    return {
      employeesFound: employees.length,
      leaveTypesFound: activeLeaveTypes.length,
      initializedCount: 0
    };
  }

  const bulkOps = [];
  for (const emp of employees) {
    for (const lt of activeLeaveTypes) {
      bulkOps.push({
        updateOne: {
          filter: {
            companyId: compId,
            employeeId: emp._id,
            leaveTypeId: lt._id,
            year: targetYear,
          },
          update: {
            $setOnInsert: {
              companyId: compId,
              employeeId: emp._id,
              leaveTypeId: lt._id,
              year: targetYear,
              allotted: lt.defaultAllotment,
              used: 0,
              pending: 0,
              remaining: lt.defaultAllotment,
            },
          },
          upsert: true,
        },
      });
    }
  }

  const result = await LeaveBalance.bulkWrite(bulkOps);
  for (const emp of employees) {
    await applyCarryForwardForEmployee(compId, emp._id, targetYear);
  }
  return {
    employeesCount: employees.length,
    leaveTypesCount: activeLeaveTypes.length,
    totalTargeted: bulkOps.length,
    upsertedCount: result.upsertedCount,
    modifiedCount: result.modifiedCount,
  };
};

/**
 * Add last year's unused days once, up to the leave type carry-forward limit.
 * Balances created before this rule are updated the next time they are opened.
 */
async function applyCarryForwardForEmployee(companyId, employeeId, year, session = null) {
  const typesQuery = LeaveType.find({ companyId, isActive: { $ne: false } })
    .select('_id carryForwardMax')
    .lean();
  if (session) typesQuery.session(session);
  const types = await typesQuery;
  for (const leaveType of types) {
    const balanceQuery = LeaveBalance.findOne({
      companyId,
      employeeId,
      leaveTypeId: leaveType._id,
      year,
    });
    if (session) balanceQuery.session(session);
    const balance = await balanceQuery;
    if (!balance || balance.carryApplied) continue;

    const previousQuery = LeaveBalance.findOne({
      companyId,
      employeeId,
      leaveTypeId: leaveType._id,
      year: year - 1,
    }).select('remaining');
    if (session) previousQuery.session(session);
    const previous = await previousQuery;
    const carry = carryForwardDays(previous?.remaining, leaveType.carryForwardMax);

    await LeaveBalance.updateOne(
      { _id: balance._id, carryApplied: { $ne: true } },
      {
        $inc: { allotted: carry, remaining: carry },
        $set: { carriedForward: carry, carryApplied: true },
      },
      { session }
    );
  }
}

/**
 * Atomic Balance Deduction on Leave Approval (Prevents Race Conditions)
 */
export const deductLeaveBalanceAtomic = async ({
  companyId,
  employeeId,
  leaveTypeId,
  days,
  year = new Date().getFullYear(),
  session = null,
}) => {
  const compId = new mongoose.Types.ObjectId(companyId);
  const empId = new mongoose.Types.ObjectId(employeeId);
  const ltId = new mongoose.Types.ObjectId(leaveTypeId);

  const query = {
    companyId: compId,
    employeeId: empId,
    leaveTypeId: ltId,
    year,
    remaining: { $gte: days },
  };

  const update = {
    $inc: {
      used: days,
      remaining: -days,
    },
  };

  const options = { new: true, session };
  const updatedBalance = await LeaveBalance.findOneAndUpdate(query, update, options);

  if (!updatedBalance) {
    throw new Error('Insufficient leave balance or balance document does not exist.');
  }

  return updatedBalance;
};

// ---------------------------------------------------------------------------
// Quota provisioning: every active employee gets one balance per active leave
// type per year, created lazily so new types and new hires never need a manual
// "initialize balances" step.
// ---------------------------------------------------------------------------

const toObjectId = (id) => (id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id)));

const balanceUpsertOp = (companyId, employeeId, leaveType, year) => ({
  updateOne: {
    filter: { companyId, employeeId, leaveTypeId: leaveType._id, year },
    update: {
      $setOnInsert: {
        companyId,
        employeeId,
        leaveTypeId: leaveType._id,
        year,
        allotted: leaveType.defaultAllotment,
        used: 0,
        pending: 0,
        remaining: leaveType.defaultAllotment,
      },
    },
    upsert: true,
  },
});

/** Make sure one employee has a balance for every active leave type in `year`. */
export const ensureEmployeeLeaveBalances = async (
  companyId,
  employeeId,
  year = new Date().getFullYear(),
  { session = null, seedTypes = true } = {}
) => {
  const compId = toObjectId(companyId);
  const empId = toObjectId(employeeId);
  if (seedTypes) await seedDefaultLeaveTypes(compId);
  const typesQuery = LeaveType.find({ companyId: compId, isActive: { $ne: false } })
    .select('_id defaultAllotment')
    .lean();
  if (session) typesQuery.session(session);
  const types = await typesQuery;
  if (types.length === 0) return;
  await LeaveBalance.bulkWrite(
    types.map((lt) => balanceUpsertOp(compId, empId, lt, year)),
    { ordered: false, session }
  );
  await applyCarryForwardForEmployee(compId, empId, year, session);
};

/** Get (creating if needed) the balance row for one employee, type and year. */
export const ensureLeaveBalance = async ({ companyId, employeeId, leaveType, year, session = null }) => {
  const compId = toObjectId(companyId);
  const empId = toObjectId(employeeId);
  await LeaveBalance.bulkWrite([balanceUpsertOp(compId, empId, leaveType, year)], { session });
  await applyCarryForwardForEmployee(compId, empId, year, session);
  return LeaveBalance.findOne({ companyId: compId, employeeId: empId, leaveTypeId: leaveType._id, year }).session(session);
};

const ACTIVE_EMPLOYEE_FILTER = { employmentStatus: { $nin: ['TERMINATED', 'RESIGNED'] } };

/** Give every current employee a balance for one (new) leave type. */
export const provisionLeaveTypeForCompany = async (leaveType, year = new Date().getFullYear()) => {
  const compId = toObjectId(leaveType.companyId);
  const employeeIds = await Employee.find({ companyId: compId, ...ACTIVE_EMPLOYEE_FILTER }).distinct('_id');
  if (employeeIds.length === 0) return 0;
  const result = await LeaveBalance.bulkWrite(
    employeeIds.map((empId) => balanceUpsertOp(compId, empId, leaveType, year)),
    { ordered: false }
  );
  for (const empId of employeeIds) {
    await applyCarryForwardForEmployee(compId, empId, year);
  }
  return result.upsertedCount;
};

/**
 * When HR changes a type's quota, shift this year's balances by the same
 * difference (allotted and remaining), never below what is already used/pending.
 */
export const applyAllotmentChange = async (leaveType, previousAllotment, year = new Date().getFullYear()) => {
  const delta = Number(leaveType.defaultAllotment) - Number(previousAllotment);
  if (!delta) return 0;
  const compId = toObjectId(leaveType.companyId);
  const balances = await LeaveBalance.find({ companyId: compId, leaveTypeId: leaveType._id, year });
  const ops = balances.map((b) => {
    const allotted = Math.max(0, b.allotted + delta, b.used + b.pending);
    return {
      updateOne: {
        filter: { _id: b._id },
        update: { $set: { allotted, remaining: allotted - b.used } },
      },
    };
  });
  if (ops.length) await LeaveBalance.bulkWrite(ops);
  return ops.length;
};

/** Days of the quota still free to request: remaining minus requests awaiting approval. */
export const availableDays = (balance) =>
  Math.max(0, Number(balance?.remaining || 0) - Number(balance?.pending || 0));
