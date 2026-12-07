import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Employee } from '../../src/models/employee.model.js';
import { LeaveRequest } from '../../src/models/leaveRequest.model.js';

/**
 * Real multi-document transactions require a replica set (Atlas `mongodb+srv`
 * already is one). Local standalone `mongodb://localhost:27017` does NOT
 * support them — convert with a single-node RS for local/dev:
 *
 *   mongod --replSet rs0 --port 27017 --dbpath <data>
 *   mongosh --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'localhost:27017'}]})"
 *   # then use mongodb://localhost:27017/hr_platform?replicaSet=rs0
 *
 * This suite boots an in-memory single-node replica set so CI/dev can verify
 * abort → rollback without depending on a live Mongo.
 */
describe('Mongo replica-set transactions (rollback)', () => {
  let replSet;
  const companyId = new mongoose.Types.ObjectId();
  const managerA = new mongoose.Types.ObjectId();
  const managerB = new mongoose.Types.ObjectId();
  const leaveTypeId = new mongoose.Types.ObjectId();
  let employee;

  beforeAll(async () => {
    // First run downloads ~500MB; allow plenty of time for that + RS boot.
    replSet = await MongoMemoryReplSet.create({
      binary: { version: '8.2.6' },
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(replSet.getUri());

    employee = await Employee.create({
      companyId,
      firstName: 'Sara',
      lastName: 'Ahmed',
      email: 'sara.rollback@example.com',
      employeeId: 'EMP-RB-1',
      designation: 'Engineer',
      dateOfJoining: new Date('2024-01-01T00:00:00.000Z'),
      managerId: managerA,
      employmentStatus: 'ACTIVE',
    });

    await LeaveRequest.create([
      {
        companyId,
        employeeId: employee._id,
        leaveTypeId,
        startDate: new Date('2024-05-01T00:00:00.000Z'),
        endDate: new Date('2024-05-02T00:00:00.000Z'),
        totalDays: 2,
        reason: 'Family',
        status: 'PENDING_MANAGER',
        assignedManagerId: managerA,
      },
      {
        companyId,
        employeeId: employee._id,
        leaveTypeId,
        startDate: new Date('2024-05-10T00:00:00.000Z'),
        endDate: new Date('2024-05-10T00:00:00.000Z'),
        totalDays: 1,
        reason: 'Errand',
        status: 'PENDING_MANAGER',
        assignedManagerId: managerA,
      },
    ]);
  }, 900000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (replSet) {
      await replSet.stop();
    }
  });

  test('abortTransaction rolls back manager + leave reassignment', async () => {
    // Retry once — memory RS can throw TransientTransactionError / catalog-change
    // when collections are first touched inside a multi-doc transaction.
    let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const session = await mongoose.startSession();
      try {
        session.startTransaction();

        await Employee.updateOne(
          { _id: employee._id },
          { $set: { managerId: managerB } },
          { session }
        );
        await LeaveRequest.updateMany(
          {
            companyId,
            employeeId: employee._id,
            status: 'PENDING_MANAGER',
          },
          { $set: { assignedManagerId: managerB } },
          { session }
        );

        await session.abortTransaction();
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        if (session.inTransaction()) {
          try {
            await session.abortTransaction();
          } catch {
            // ignore abort after failed ops
          }
        }
      } finally {
        session.endSession();
      }
    }
    if (lastError) throw lastError;

    const refreshed = await Employee.findById(employee._id).lean();
    expect(String(refreshed.managerId)).toBe(String(managerA));

    const leaves = await LeaveRequest.find({
      companyId,
      employeeId: employee._id,
      status: 'PENDING_MANAGER',
    }).lean();
    expect(leaves).toHaveLength(2);
    expect(leaves.every((row) => String(row.assignedManagerId) === String(managerA))).toBe(true);
  });

  test('commitTransaction persists leave reassignment to the new manager', async () => {
    // withTransaction retries TransientTransactionError / catalog-change races
    // that show up on a freshly-booted single-node memory replica set.
    const session = await mongoose.startSession();
    let modifiedCount = 0;
    try {
      await session.withTransaction(async () => {
        await Employee.updateOne(
          { _id: employee._id },
          { $set: { managerId: managerB } },
          { session }
        );
        const updated = await LeaveRequest.updateMany(
          {
            companyId,
            employeeId: employee._id,
            status: 'PENDING_MANAGER',
          },
          { $set: { assignedManagerId: managerB } },
          { session }
        );
        modifiedCount = updated.modifiedCount;
      });
    } finally {
      session.endSession();
    }

    expect(modifiedCount).toBe(2);

    const refreshed = await Employee.findById(employee._id).lean();
    expect(String(refreshed.managerId)).toBe(String(managerB));

    const leaves = await LeaveRequest.find({
      companyId,
      employeeId: employee._id,
      status: 'PENDING_MANAGER',
    }).lean();
    expect(leaves).toHaveLength(2);
    expect(leaves.every((row) => String(row.assignedManagerId) === String(managerB))).toBe(true);
  });
});
