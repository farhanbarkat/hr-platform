import { PayrollRun } from '../models/payrollRun.model.js';
import { ApiError } from '../utils/ApiError.js';

const asUtcDay = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
};

/**
 * Earliest allowed salary effectiveFrom = day after last APPROVED/PAID payroll period end.
 * Returns null when no locked run exists (any date allowed).
 */
export async function getMinSalaryEffectiveFrom(companyId, session = null) {
  let query = PayrollRun.findOne({
    companyId,
    status: { $in: ['APPROVED', 'PAID'] },
  }).sort({ 'period.year': -1, 'period.month': -1 }).select('period');
  if (session) query = query.session(session);
  const last = await query.lean();
  if (!last?.period?.endDate && !(last?.period?.year && last?.period?.month)) return null;

  const end = last.period.endDate
    ? asUtcDay(last.period.endDate)
    : new Date(Date.UTC(last.period.year, last.period.month, 0));
  if (!end) return null;
  return new Date(end.getTime() + 86400000);
}

export async function assertSalaryEffectiveFromAllowed(companyId, effectiveFrom, session = null) {
  const effective = asUtcDay(effectiveFrom);
  if (!effective) throw new ApiError(400, 'effectiveFrom must be a valid date.');
  const min = await getMinSalaryEffectiveFrom(companyId, session);
  if (min && effective < min) {
    throw new ApiError(
      400,
      `Salary effective date cannot be before ${min.toISOString().slice(0, 10)} (day after the last locked/approved payroll period). Use Payroll arrears later for earlier corrections.`,
      [{ field: 'effectiveFrom', message: `Must be on or after ${min.toISOString().slice(0, 10)}.` }]
    );
  }
  return { effective, minEffectiveFrom: min };
}
