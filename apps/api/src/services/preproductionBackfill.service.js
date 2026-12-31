import { Company } from '../models/company.model.js';
import { DeferredArrears } from '../models/deferredArrears.model.js';
import { Employee } from '../models/employee.model.js';
import { PromotionRecord } from '../models/promotionRecord.model.js';
import { SalaryStructure } from '../models/salaryStructure.model.js';
import { SalaryType } from '../models/salaryType.model.js';
import { CompanyPolicy } from '../models/companyPolicy.model.js';
import { ensureCompanyPolicy } from './companyPolicy.service.js';
import { toDecimal128 } from '../utils/money.js';

const log = (msg) => console.log(`[Preproduction Backfill] ${msg}`);

const moneyOf = (value) => {
  const amount = Number(value?.toString?.() ?? value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
};

/** Keep one arrears row per company+employee+source month before the unique index is built. */
export async function dedupeDeferredArrears() {
  const groups = await DeferredArrears.aggregate([
    {
      $group: {
        _id: {
          companyId: '$companyId',
          employeeId: '$employeeId',
          sourceYear: '$sourceYear',
          sourceMonth: '$sourceMonth',
        },
        ids: { $push: '$_id' },
        count: { $sum: 1 },
      },
    },
    { $match: { count: { $gt: 1 } } },
  ]);

  let removed = 0;
  for (const group of groups) {
    const rows = await DeferredArrears.find({ _id: { $in: group.ids } }).lean();
    const ranked = [...rows].sort((a, b) => {
      if (a.status === 'SETTLED' && b.status !== 'SETTLED') return -1;
      if (b.status === 'SETTLED' && a.status !== 'SETTLED') return 1;
      return new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0);
    });
    const keep = ranked[0];
    const dropIds = ranked.slice(1).map((row) => row._id);
    if (!keep || !dropIds.length) continue;

    if (keep.status !== 'SETTLED') {
      const pending = ranked.filter((row) => row.status !== 'SETTLED');
      await DeferredArrears.updateOne(
        { _id: keep._id },
        {
          $set: {
            deferredAmount: toDecimal128(pending.reduce((sum, row) => sum + moneyOf(row.deferredAmount), 0)),
            deferredDays: pending.reduce((sum, row) => sum + (Number(row.deferredDays) || 0), 0),
          },
        }
      );
    }

    const result = await DeferredArrears.deleteMany({ _id: { $in: dropIds } });
    removed += result.deletedCount || 0;
  }

  if (removed) log(`Removed ${removed} duplicate deferred arrears row(s).`);
  return { duplicateGroups: groups.length, removed };
}

export async function ensureDeferredArrearsUniqueIndex() {
  await dedupeDeferredArrears();
  await DeferredArrears.createIndexes();
  const indexes = await DeferredArrears.collection.indexes();
  const unique = indexes.find((idx) => (
    idx.key?.companyId === 1
    && idx.key?.employeeId === 1
    && idx.key?.sourceYear === 1
    && idx.key?.sourceMonth === 1
    && idx.unique
  ));
  if (!unique) {
    await DeferredArrears.collection.createIndex(
      { companyId: 1, employeeId: 1, sourceYear: 1, sourceMonth: 1 },
      { unique: true }
    );
    log('Created deferred arrears unique index.');
  }
}

export async function backfillMissingCompanyPolicies() {
  const companies = await Company.find({}).select('_id').lean();
  let created = 0;
  for (const company of companies) {
    const existing = await CompanyPolicy.exists({ companyId: company._id, isActive: true });
    await ensureCompanyPolicy(company._id);
    if (!existing) created += 1;
  }
  if (created) log(`Backfilled CompanyPolicy for ${created} compan${created === 1 ? 'y' : 'ies'}.`);
  return { companies: companies.length, created };
}

async function fixedSalaryTypeId(companyId) {
  const existing = await SalaryType.findOne({ companyId, type: 'FIXED' }).select('_id').lean();
  return existing?._id || null;
}

export async function cleanNullPayMethods() {
  const employees = await Employee.updateMany(
    {
      $or: [
        { paymentMethod: null },
        { paymentMethod: { $exists: false } },
        { paymentMethod: '' },
      ],
    },
    { $set: { paymentMethod: 'BANK' } }
  );

  const companies = await Company.find({}).select('_id').lean();
  let structures = 0;
  let promotions = 0;
  for (const company of companies) {
    const salaryTypeId = await fixedSalaryTypeId(company._id);
    if (!salaryTypeId) continue;
    const structureResult = await SalaryStructure.updateMany(
      {
        companyId: company._id,
        $or: [{ salaryTypeId: null }, { salaryTypeId: { $exists: false } }],
      },
      { $set: { salaryTypeId } }
    );
    structures += structureResult.modifiedCount || 0;

    const promotionResult = await PromotionRecord.updateMany(
      {
        companyId: company._id,
        $or: [
          { 'proposedSalary.salaryTypeId': null },
          { 'proposedSalary.salaryTypeId': { $exists: false } },
        ],
      },
      { $set: { 'proposedSalary.salaryTypeId': salaryTypeId } }
    );
    promotions += promotionResult.modifiedCount || 0;
  }

  if (employees.modifiedCount || structures || promotions) {
    log(`Cleaned null pay methods: employees=${employees.modifiedCount || 0}, salary=${structures}, promotions=${promotions}.`);
  }
  return {
    employees: employees.modifiedCount || 0,
    structures,
    promotions,
  };
}

export async function runPreproductionBackfill() {
  const arrears = await dedupeDeferredArrears();
  await ensureDeferredArrearsUniqueIndex();
  const policies = await backfillMissingCompanyPolicies();
  const payMethods = await cleanNullPayMethods();
  return { arrears, policies, payMethods };
}
