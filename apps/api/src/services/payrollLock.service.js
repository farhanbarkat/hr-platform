import { PayrollRun } from '../models/payrollRun.model.js';
import { ApiError } from '../utils/ApiError.js';
import { calendarDateKey } from '../utils/attendanceReportWindow.js';

export async function findLockedPayrollRun(companyId, dateStr) {
  const [year, month] = String(dateStr || '').split('-').map(Number);
  if (!year || !month) return null;
  return PayrollRun.findOne({
    companyId,
    'period.year': year,
    'period.month': month,
    status: { $in: ['APPROVED', 'PAID'] },
  }).select('_id status period').lean();
}

export async function assertPayrollMonthUnlocked(companyId, dateStr) {
  const run = await findLockedPayrollRun(companyId, dateStr);
  if (run) {
    const month = String(dateStr).slice(0, 7);
    throw new ApiError(400, `Payroll for ${month} is locked. Reverse that payroll run before changing attendance or leave.`);
  }
}

export async function assertPayrollRangeUnlocked(companyId, startDate, endDate) {
  const startKey = calendarDateKey(startDate);
  const endKey = calendarDateKey(endDate) || startKey;
  if (!startKey) return;
  let year = Number(startKey.slice(0, 4));
  let month = Number(startKey.slice(5, 7));
  const endYear = Number(String(endKey).slice(0, 4));
  const endMonth = Number(String(endKey).slice(5, 7));
  while (year < endYear || (year === endYear && month <= endMonth)) {
    await assertPayrollMonthUnlocked(companyId, `${year}-${String(month).padStart(2, '0')}-01`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
}
