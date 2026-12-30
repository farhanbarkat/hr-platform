import { Employee } from '../models/employee.model.js';
import { PromotionRecord } from '../models/promotionRecord.model.js';
import { Company } from '../models/company.model.js';
import { companyTodayIso } from '../utils/companyCalendar.js';
import { promotionIsDue } from '../utils/promotionSalaryDate.js';

export async function applyPromotionProfile(record, session = null) {
  if (!record?.employeeId) return record;
  await Employee.updateOne(
    { _id: record.employeeId._id || record.employeeId, companyId: record.companyId },
    {
      $set: {
        designation: record.newDesignation,
        jobTitle: record.newDesignation,
        ...(record.newDepartmentId ? { departmentId: record.newDepartmentId } : {}),
      },
    },
    session ? { session } : undefined
  );
  record.profileApplied = true;
  await record.save(session ? { session } : undefined);
  return record;
}

/** Apply accepted promotions whose Starts from day has arrived. */
export async function applyDuePromotions(companyId, session = null) {
  const company = await Company.findById(companyId).select('timezone defaultTimezone').session(session || null).lean();
  const todayIso = companyTodayIso(company);
  const pending = await PromotionRecord.find({
    companyId,
    status: 'accepted',
    profileApplied: { $ne: true },
  }).session(session || null);
  for (const record of pending) {
    if (!promotionIsDue(record.effectiveDate, todayIso)) continue;
    await applyPromotionProfile(record, session);
  }
}
