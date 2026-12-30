import mongoose from 'mongoose';
import { SalaryStructure } from '../models/salaryStructure.model.js';
import { SalaryType } from '../models/salaryType.model.js';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { assertSalaryEffectiveFromAllowed } from './salaryEffectiveDate.service.js';

const moneyOf = (value) => Number(value?.toString?.() ?? value ?? 0);

export async function resolveSalaryTypeId({
  companyId,
  employeeId,
  salaryTypeId,
  keepCurrent = false,
} = {}) {
  if (salaryTypeId) return salaryTypeId;
  if (keepCurrent && employeeId) {
    const previous = await SalaryStructure.findOne({ companyId, employeeId })
      .sort({ effectiveFrom: -1 })
      .select('salaryTypeId')
      .lean();
    if (previous?.salaryTypeId) return previous.salaryTypeId;
  }
  const company = await Company.findById(companyId).select('payrollDefaults').lean();
  const defaultId = company?.payrollDefaults?.defaultSalaryTypeId || null;
  if (defaultId) {
    const defaultType = await SalaryType.findOne({ _id: defaultId, companyId }).select('_id type').lean();
    if (defaultType && (keepCurrent || defaultType.type === 'FIXED')) return defaultType._id;
  }
  const fixedType = await SalaryType.findOne({ companyId, type: 'FIXED' }).select('_id').lean();
  return fixedType?._id || defaultId || null;
}

export class SalaryStructureService {
  /**
   * Create a new immutable salary structure revision.
   * Never overwrites existing structures.
   */
  static async createSalaryStructure({
    companyId,
    employeeId,
    salaryTypeId = null, // Fixed: Added to parameters
    effectiveFrom,
    basicPay,
    allowances = [],
    currency = 'PKR',
    notes = '',
    createdBy,
    keepCurrentPayMethod = true,
  }) {
    if (!companyId || !employeeId || !effectiveFrom || basicPay === undefined) {
      throw new ApiError(
        400,
        'companyId, employeeId, effectiveFrom, and basicPay are required.'
      );
    }

    const { effective: effectiveDate } = await assertSalaryEffectiveFromAllowed(
      companyId,
      effectiveFrom
    );

    const previous = await SalaryStructure.findOne({ companyId, employeeId })
      .sort({ effectiveFrom: -1 })
      .lean();
    const incomingAllowances = Array.isArray(allowances) ? allowances.filter((item) => String(item?.name || '').trim()) : [];
    const resolvedAllowances = incomingAllowances.length
      ? incomingAllowances
      : (previous?.allowances || []).map((item) => ({
        name: item.name,
        amount: moneyOf(item.amount),
        isTaxable: item.isTaxable !== false,
      }));
    const resolvedSalaryTypeId = await resolveSalaryTypeId({
      companyId,
      employeeId,
      salaryTypeId,
      keepCurrent: keepCurrentPayMethod,
    });

    // Convert basicPay to Decimal128
    const decimalBasicPay = mongoose.Types.Decimal128.fromString(
      basicPay.toString()
    );

    // Convert all allowance amounts to Decimal128
    const formattedAllowances = resolvedAllowances.map((item) => {
      if (!item.name || item.amount === undefined) {
        throw new ApiError(400, 'Each allowance must have a name and amount.');
      }
      return {
        name: item.name.trim(),
        amount: mongoose.Types.Decimal128.fromString(item.amount.toString()),
        isTaxable: item.isTaxable !== undefined ? item.isTaxable : true,
      };
    });

    // Check if an exact same effectiveFrom already exists for this employee
    const existing = await SalaryStructure.findOne({
      companyId,
      employeeId,
      effectiveFrom: effectiveDate,
    });

    if (existing) {
      throw new ApiError(
        409,
        `A salary structure effective from ${
          effectiveDate.toISOString().split('T')[0]
        } already exists. Create with a new effective date.`
      );
    }

    const newStructure = await SalaryStructure.create({
      companyId,
      employeeId,
      salaryTypeId: resolvedSalaryTypeId,
      effectiveFrom: effectiveDate,
      basicPay: decimalBasicPay,
      allowances: formattedAllowances,
      currency,
      notes,
      createdBy,
    });

    return newStructure;
  }

  /**
   * Resolves the exact salary structure active on a given historical or current date.
   * Query pattern: effectiveFrom <= queryDate ORDER BY effectiveFrom DESC LIMIT 1
   */
  static async getActiveSalaryStructure(companyId, employeeId, queryDate = new Date()) {
    if (!companyId) {
      throw new ApiError(400, 'Company context is required for salary lookup.');
    }

    const targetDate = new Date(queryDate);
    if (isNaN(targetDate.getTime())) {
      throw new ApiError(
        400,
        'Invalid date provided for salary structure resolution.'
      );
    }

    const structure = await SalaryStructure.findOne({
      companyId,
      employeeId,
      effectiveFrom: { $lte: targetDate },
    })
      .sort({ effectiveFrom: -1 })
      .populate('salaryTypeId')
      .lean();

    if (!structure) {
      return null;
    }

    return {
      ...structure,
      basicPayDecimal: structure.basicPay ? structure.basicPay.toString() : '0',
      allowances: (structure.allowances || []).map((a) => ({
        name: a.name,
        amountDecimal: a.amount ? a.amount.toString() : '0',
        isTaxable: a.isTaxable,
      })),
    };
  }

  /**
   * Retrieve complete revision history for an employee
   */
  static async getSalaryHistory(companyId, employeeId) {
    return await SalaryStructure.find({ companyId, employeeId })
      .sort({ effectiveFrom: -1 })
      .populate('salaryTypeId')
      .populate('createdBy', 'name email');
  }
}