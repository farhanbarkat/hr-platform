import mongoose from 'mongoose';
import redis from '../db/redis.js';
import { systemConfig } from '../services/systemConfig.service.js';
import { Plan } from '../models/plan.model.js';
import { BillingRecord } from '../models/billingRecord.model.js';
import { PlatformSupportTicket } from '../models/platformSupportTicket.model.js';
import { PlatformSetting } from '../models/platformSetting.model.js';
import { Company } from '../models/company.model.js';
import { Employee } from '../models/employee.model.js';
import { AuditLog } from '../models/auditLog.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { CANONICAL_PLAN_KEYS, getSaasPlanCatalog } from '../services/saasPlanCatalog.service.js';

// ==========================================
// 1. PLANS & SUBSCRIPTIONS
// ==========================================
const CANONICAL_PLAN_NAMES = { STARTER: 'Starter', BUSINESS_PRO: 'Business Pro', ENTERPRISE: 'Enterprise' };

/**
 * The real subscription plans live in the SaaS plan catalog, but billing
 * records reference Plan documents. Keep one Plan document per canonical plan
 * (same code, current price and seat limit) so the billing form can list them.
 */
export const syncCanonicalPlanDocuments = async () => {
  const catalog = await getSaasPlanCatalog();
  const ops = CANONICAL_PLAN_KEYS.map((code) => ({
    updateOne: {
      filter: { code },
      update: {
        $set: {
          price: Number(catalog[code]?.monthlyPricePkr ?? 0),
          employeeLimit: Math.max(1, Number(catalog[code]?.maxEmployees) || 1),
          currency: 'PKR',
          billingCycle: 'MONTHLY',
          features: catalog[code]?.enabledModules || [],
          isActive: true,
        },
        $setOnInsert: { name: CANONICAL_PLAN_NAMES[code] || code },
      },
      upsert: true,
    },
  }));
  try {
    await Plan.bulkWrite(ops, { ordered: false });
  } catch (error) {
    // e.g. an older custom plan already uses the name "Starter": keep the rest.
    console.error('[Plans] Could not sync every canonical plan:', error.message);
  }
};

export const getAllPlans = asyncHandler(async (req, res) => {
  await syncCanonicalPlanDocuments();
  const plans = await Plan.find({ isActive: { $ne: false } }).sort({ price: 1 });
  return res.status(200).json(new ApiResponse(200, plans, 'Plans retrieved successfully.'));
});

export const createPlan = asyncHandler(async (req, res) => {
  const { name, code, employeeLimit, price, currency, billingCycle, features } = req.body;
  if (!name || !code || !employeeLimit || price === undefined) {
    throw new ApiError(400, 'name, code, employeeLimit, and price are required.');
  }

  const existingPlan = await Plan.findOne({ $or: [{ name }, { code: code.toUpperCase() }] });
  if (existingPlan) {
    throw new ApiError(409, 'A plan with this name or code already exists.');
  }

  const plan = await Plan.create({
    name,
    code: code.toUpperCase(),
    employeeLimit,
    price,
    currency: currency || 'PKR',
    billingCycle: billingCycle || 'MONTHLY',
    features: features || [],
  });

  return res.status(201).json(new ApiResponse(201, plan, 'Plan created successfully.'));
});

export const updatePlan = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const plan = await Plan.findByIdAndUpdate(id, req.body, { new: true, runValidators: true });
  if (!plan) throw new ApiError(404, 'Plan not found.');
  return res.status(200).json(new ApiResponse(200, plan, 'Plan updated successfully.'));
});

export const assignPlanToCompany = asyncHandler(async (req, res) => {
  const { companyId } = req.params;
  const { planId } = req.body;

  const [company, plan] = await Promise.all([
    Company.findById(companyId),
    Plan.findById(planId),
  ]);

  if (!company) throw new ApiError(404, 'Company not found.');
  if (!plan) throw new ApiError(404, 'Plan not found.');

  const planKey = String(plan.code || '').toUpperCase();
  if (!CANONICAL_PLAN_KEYS.includes(planKey)) {
    throw new ApiError(400, 'Only Starter, Business Pro, or Enterprise can be assigned as a standard plan.');
  }
  const catalog = await getSaasPlanCatalog();
  const selectedPlan = catalog[planKey];
  company.subscriptionPlan = planKey;
  company.maxEmployees = selectedPlan.maxEmployees;
  company.maxSeats = selectedPlan.maxEmployees;
  company.monthlyPricePkr = selectedPlan.monthlyPricePkr;
  company.enabledModules = [...selectedPlan.enabledModules];
  company.subscriptionStatus = 'ACTIVE';
  company.plan = planKey === 'BUSINESS_PRO' ? 'Business Pro' : planKey;
  company.tier = company.plan;
  await company.save();

  return res.status(200).json(
    new ApiResponse(200, { company, plan }, `Plan ${plan.name} assigned to company ${company.name}.`)
  );
});

// ==========================================
// 2. MANUAL BILLING
// ==========================================
export const getAllBillingRecords = asyncHandler(async (req, res) => {
  const { companyId, status } = req.query;
  const filter = {};
  if (companyId) filter.companyId = companyId;
  if (status) filter.status = status;

  const records = await BillingRecord.find(filter)
    .populate('companyId', 'name slug')
    .populate('planId', 'name price currency')
    .sort({ createdAt: -1 });

  return res.status(200).json(new ApiResponse(200, records, 'Billing records retrieved.'));
});

export const createBillingRecord = asyncHandler(async (req, res) => {
  const { companyId, planId, startDate, endDate, amount, currency, status, notes } = req.body;
  if (!companyId || !planId || !startDate || !endDate || amount === undefined) {
    throw new ApiError(400, 'companyId, planId, startDate, endDate, and amount are required.');
  }

  const [company, plan] = await Promise.all([
    Company.findById(companyId).select('_id'),
    mongoose.isValidObjectId(planId) ? Plan.findById(planId).select('_id') : null,
  ]);
  if (!company) throw new ApiError(404, 'Company not found.');
  if (!plan) throw new ApiError(400, 'Please choose a subscription plan from the list.');

  const invoiceNumber = `INV-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

  const record = await BillingRecord.create({
    companyId,
    planId,
    billingPeriod: { startDate: new Date(startDate), endDate: new Date(endDate) },
    amount,
    currency: currency || 'PKR',
    status: status || 'PENDING',
    invoiceNumber,
    notes,
    recordedBy: req.user._id,
  });

  return res.status(201).json(new ApiResponse(201, record, 'Billing record created.'));
});

export const updateBillingRecordStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status, notes } = req.body;

  const nextStatus = String(status || '').toUpperCase() === 'VOID' ? 'CANCELLED' : status;
  const record = await BillingRecord.findByIdAndUpdate(
    id,
    { status: nextStatus, ...(notes && { notes }) },
    { new: true, runValidators: true }
  );
  if (!record) throw new ApiError(404, 'Billing record not found.');

  if (String(record.status).toUpperCase() === 'PAID') {
    await Company.updateOne(
      { _id: record.companyId, subscriptionStatus: { $in: ['TRIAL', 'PAST_DUE', 'SUSPENDED'] } },
      { $set: { subscriptionStatus: 'ACTIVE' } }
    );
  }

  return res.status(200).json(new ApiResponse(200, record, 'Billing record updated.'));
});

// ==========================================
// 3. PLATFORM ANALYTICS (AGGREGATION)
// ==========================================
export const getPlatformAnalytics = asyncHandler(async (req, res) => {
  const [
    totalCompanies,
    activeCompanies,
    inactiveCompanies,
    totalEmployees,
    companiesByPlan,
    recentRegistrations,
  ] = await Promise.all([
    Company.countDocuments({ slug: { $ne: 'system-root' } }),
    Company.countDocuments({ slug: { $ne: 'system-root' }, isActive: true }),
    Company.countDocuments({ slug: { $ne: 'system-root' }, isActive: false }),
    Employee.countDocuments({
      companyId: { $in: await Company.find({ slug: { $ne: 'system-root' } }).distinct('_id') },
    }),
    Company.aggregate([
      { $match: { slug: { $ne: 'system-root' } } },
      { $group: { _id: '$subscriptionPlan', count: { $sum: 1 } } },
      { $project: { plan: { $ifNull: ['$_id', 'Unassigned'] }, count: 1, _id: 0 } },
    ]),
    Company.aggregate([
      { $match: { slug: { $ne: 'system-root' } } },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
      { $limit: 12 },
    ]),
  ]);

  const runRateRows = await Company.aggregate([
    { $match: { slug: { $ne: 'system-root' }, isActive: { $ne: false }, subscriptionStatus: { $in: ['ACTIVE', 'TRIAL', 'PAST_DUE'] } } },
    { $group: { _id: null, monthlyPricePkr: { $sum: { $ifNull: ['$monthlyPricePkr', 0] } } } },
  ]);
  const openTickets = await PlatformSupportTicket.countDocuments({ status: { $in: ['OPEN', 'IN_PROGRESS'] } });

  const analyticsData = {
    overview: {
      totalCompanies,
      activeCompanies,
      inactiveCompanies,
      totalEmployees,
      monthlyRunRatePkr: runRateRows[0]?.monthlyPricePkr || 0,
      openSupportTickets: openTickets,
    },
    companiesByPlan,
    growthOverTime: recentRegistrations.map((r) => ({
      period: `${r._id.year}-${String(r._id.month).padStart(2, '0')}`,
      companies: r.count,
    })),
  };

  return res.status(200).json(new ApiResponse(200, analyticsData, 'Platform analytics retrieved.'));
});

// ==========================================
// 4. AUDIT LOG VIEWER (READ-ONLY)
// ==========================================
export const getAuditLogs = asyncHandler(async (req, res) => {
  const { companyId, actorId, action, startDate, endDate, page = 1, limit = 50 } = req.query;
  const filter = {};

  if (companyId) filter.companyId = companyId;
  if (actorId) filter.performedBy = actorId;
  if (action) filter.action = new RegExp(action, 'i');
  if (startDate || endDate) {
    filter.createdAt = {};
    if (startDate) filter.createdAt.$gte = new Date(startDate);
    if (endDate) filter.createdAt.$lte = new Date(endDate);
  }

  const skip = (Number(page) - 1) * Number(limit);

  const [logs, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('companyId', 'name')
      .populate('performedBy', 'firstName lastName email role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    AuditLog.countDocuments(filter),
  ]);

  return res.status(200).json(
    new ApiResponse(
      200,
      { logs, pagination: { total, page: Number(page), pages: Math.ceil(total / Number(limit)) } },
      'Audit logs retrieved.'
    )
  );
});

// ==========================================
// 5. PLATFORM SUPPORT QUEUE
// ==========================================
export const getSupportTickets = asyncHandler(async (req, res) => {
  const { status, priority, companyId } = req.query;
  const filter = {};
  if (status) filter.status = status;
  if (priority) filter.priority = priority;
  if (companyId) {
    if (!mongoose.Types.ObjectId.isValid(companyId)) {
      throw new ApiError(400, 'This company could not be opened. Refresh the page and try again.');
    }
    filter.companyId = new mongoose.Types.ObjectId(companyId);
  }

  const tickets = await PlatformSupportTicket.find(filter)
    .populate('companyId', 'name email')
    .populate('createdBy', 'firstName lastName email role')
    .sort({ createdAt: -1 });

  return res.status(200).json(new ApiResponse(200, tickets, 'Support tickets retrieved.'));
});

export const updateSupportTicket = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status, priority, adminNotes } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, 'This support ticket could not be opened. Refresh the page and try again.');
  }

  const updateData = {};
  if (status) {
    if (!['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].includes(status)) {
      throw new ApiError(400, 'Choose a valid support ticket status.');
    }
    updateData.status = status;
    if (status === 'RESOLVED' || status === 'CLOSED') {
      updateData.resolvedAt = new Date();
    }
  }
  if (priority) updateData.priority = priority;
  if (adminNotes !== undefined) {
    const incoming = String(adminNotes || '').trim();
    const existing = await PlatformSupportTicket.findById(id).select('adminNotes').lean();
    if (!existing) throw new ApiError(404, 'Support ticket not found.');
    updateData.adminNotes = existing.adminNotes
      ? `${existing.adminNotes}\n\n[${new Date().toISOString()}] ${incoming}`
      : incoming;
  }

  if (Object.keys(updateData).length === 0) {
    throw new ApiError(400, 'At least one support ticket field is required.');
  }

  const ticket = await PlatformSupportTicket.findOneAndUpdate({ _id: id }, updateData, {
  returnDocument: 'after',
  runValidators: true,
});
  if (!ticket) throw new ApiError(404, 'Support ticket not found.');

  return res.status(200).json(new ApiResponse(200, ticket, 'Support ticket updated.'));
});

// ==========================================
// 6. SYSTEM SETTINGS & FEATURE FLAGS
// ==========================================
export const getPlatformSettings = asyncHandler(async (req, res) => {
  const settings = await PlatformSetting.find().sort({ key: 1 });
  return res.status(200).json(new ApiResponse(200, settings, 'Platform settings retrieved.'));
});

const applyRegionalPresetsToAllCompanies = async () => {
  // Regional presets are defaults for new companies only.
  // Existing tenants keep the currency and timezone they already operate in.
  return { matched: 0, modified: 0, skipped: true };
};

export const updatePlatformSetting = asyncHandler(async (req, res) => {
  // Case 1: Bulk Settings update (from "DEPLOY UPDATES" button)
  if (Array.isArray(req.body.settings)) {
    await systemConfig.setBulkSettings(req.body.settings);
    const regional = req.body.settings.find((item) => item?.key === 'regionalPresets');
    let regionalApply = null;
    if (regional?.value) {
      regionalApply = await applyRegionalPresetsToAllCompanies(regional.value);
    }
    return res
      .status(200)
      .json(new ApiResponse(200, { regionalApply }, 'Platform configuration deployed across cluster.'));
  }

  // Case 2: Single Setting update
  const { key, value, description, isPublic } = req.body;
  if (!key || value === undefined) {
    throw new ApiError(400, 'Setting key and value are required.');
  }

  const doc = await systemConfig.setSetting(key, value, description, isPublic);
  let regionalApply = null;
  if (key === 'regionalPresets') {
    regionalApply = await applyRegionalPresetsToAllCompanies(value);
  }
  return res.status(200).json(new ApiResponse(200, { setting: doc, regionalApply }, 'Setting synced successfully.'));
});