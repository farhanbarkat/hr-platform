import { User } from '../models/user.model.js';
import { Employee } from '../models/employee.model.js';
import { Company } from '../models/company.model.js';
import { Offboarding } from '../models/offboarding.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { Payslip } from '../models/payslip.model.js';
import { initializeCompanyDefaults } from './companyBootstrap.service.js';
import { ensureEmployeeForUser, STAFF_ROLES } from './teamMember.service.js';
import {
  backfillMissingCompanyPolicies,
  cleanNullPayMethods,
  dedupeDeferredArrears,
  ensureDeferredArrearsUniqueIndex,
} from './preproductionBackfill.service.js';

const log = (msg) => console.log(`[Data Integrity] ${msg}`);

/**
 * The CNIC unique index used to require every employee to have a CNIC.
 * Invited members fill it in themselves, so the index must only apply to
 * documents that actually have one.
 */
async function migrateCnicIndex() {
  const indexes = await Employee.collection.indexes();
  const cnicIndex = indexes.find((idx) => idx.key?.companyId === 1 && idx.key?.cnic === 1);
  if (cnicIndex && !cnicIndex.partialFilterExpression) {
    await Employee.collection.dropIndex(cnicIndex.name);
    log('Dropped legacy CNIC unique index (required CNIC for every employee).');
  }
  if (!cnicIndex || !cnicIndex.partialFilterExpression) {
    await Employee.collection.createIndex(
      { companyId: 1, cnic: 1 },
      { unique: true, partialFilterExpression: { cnic: { $type: 'string' } } }
    );
    log('Created partial CNIC unique index.');
  }
}

/**
 * Final settlement (F&F) payslips have no payroll run, so the
 * (payrollRunId, employeeId) unique index must only cover regular payslips.
 */
async function migratePayslipRunIndex() {
  const indexes = await Payslip.collection.indexes();
  const runIndex = indexes.find((idx) => idx.key?.payrollRunId === 1 && idx.key?.employeeId === 1 && idx.unique);
  if (runIndex && !runIndex.partialFilterExpression) {
    await Payslip.collection.dropIndex(runIndex.name);
    log('Dropped legacy payslip (run, employee) unique index.');
  }
  await Payslip.createIndexes();
}

/** Recalculation and unlock must reuse the same source-month arrears row. */
export async function migrateDeferredArrearsIndex() {
  await dedupeDeferredArrears();
  await ensureDeferredArrearsUniqueIndex();
}

/**
 * Offboarding used to write values outside the schema enums
 * (User.status 'inactive', Employee.employmentStatus 'exited'), which login
 * did not treat as disabled. Normalise them.
 */
async function repairInvalidStatuses() {
  const users = await User.updateMany(
    { status: { $nin: ['invited', 'active', 'disabled'] } },
    { $set: { status: 'disabled', refreshTokens: [] } }
  );
  if (users.modifiedCount) log(`Disabled ${users.modifiedCount} login(s) with an invalid status (e.g. exited employees).`);

  const invalidEmployees = await Employee.find({
    employmentStatus: { $nin: ['ACTIVE', 'PROBATION', 'ON_LEAVE', 'TERMINATED', 'RESIGNED'] },
  }).select('_id companyId').lean();
  for (const employee of invalidEmployees) {
    const exit = await Offboarding.findOne({ employeeId: employee._id, companyId: employee.companyId })
      .select('initiatedType').lean();
    await Employee.updateOne(
      { _id: employee._id },
      { $set: { employmentStatus: exit?.initiatedType === 'self-resignation' ? 'RESIGNED' : 'TERMINATED' } }
    );
  }
  if (invalidEmployees.length) log(`Normalised ${invalidEmployees.length} employee record(s) with an invalid employment status.`);
}

/** Every staff login must have a linked Employee record in its company. */
async function backfillStaffEmployees() {
  let linked = 0;
  let failed = 0;
  const cursor = User.find({
    role: { $in: STAFF_ROLES },
    companyId: { $ne: null },
    status: { $in: ['invited', 'active'] },
  }).cursor();

  for await (const user of cursor) {
    const before = user.employeeId ? String(user.employeeId) : null;
    try {
      const employee = await ensureEmployeeForUser(user);
      if (employee && String(employee._id) !== before) linked += 1;
    } catch (error) {
      failed += 1;
      console.error(`[Data Integrity] Could not create/link employee for user ${user._id}: ${error.message}`);
    }
  }
  if (linked) log(`Linked or created Employee records for ${linked} staff login(s).`);
  if (failed) log(`${failed} staff login(s) could not be linked; see errors above.`);
}

/** Companies created without defaults have no shift, which blocks payroll. */
async function seedMissingCompanyDefaults() {
  const companies = await Company.find({}).select('_id country currency defaultTimezone').lean();
  let seeded = 0;
  for (const company of companies) {
    const { ensureCompanyPolicy } = await import('./companyPolicy.service.js');
    await ensureCompanyPolicy(company._id);
    if (await ShiftTemplate.exists({ companyId: company._id })) continue;
    try {
      await initializeCompanyDefaults(company._id, {
        country: company.country || 'PK',
        currency: company.currency || 'PKR',
        timezone: company.defaultTimezone || 'Asia/Karachi',
      });
      seeded += 1;
    } catch (error) {
      console.error(`[Data Integrity] Could not seed defaults for company ${company._id}: ${error.message}`);
    }
  }
  if (seeded) log(`Seeded default shift and leave types for ${seeded} compan${seeded === 1 ? 'y' : 'ies'}.`);
}

/**
 * Safe, idempotent startup checks. Each step is isolated so one failure
 * never blocks the others or the server boot. Set SKIP_DATA_INTEGRITY=true
 * to disable.
 */
export async function runDataIntegrityChecks() {
  if (process.env.SKIP_DATA_INTEGRITY === 'true') return;
  for (const [name, step] of [
    ['CNIC index', migrateCnicIndex],
    ['payslip run index', migratePayslipRunIndex],
    ['deferred arrears index', migrateDeferredArrearsIndex],
    ['company policy backfill', backfillMissingCompanyPolicies],
    ['null pay method cleanup', cleanNullPayMethods],
    ['status repair', repairInvalidStatuses],
    ['staff employee backfill', backfillStaffEmployees],
    ['company defaults', seedMissingCompanyDefaults],
  ]) {
    try {
      await step();
    } catch (error) {
      console.error(`[Data Integrity] ${name} failed: ${error.message}`);
    }
  }
}
