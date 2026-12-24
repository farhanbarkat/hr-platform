import { AttendanceRecord } from '../models/attendance.model.js';
import { payrollCompanyConfig } from './payrollCompanyConfig.service.js';

export async function flagPastOpenPunches(companyId, today) {
  if (!companyId || !today) return;
  await AttendanceRecord.updateMany(
    {
      companyId,
      date: { $lt: today },
      checkInTime: { $ne: null },
      checkOutTime: null,
      status: { $nin: ['ON_LEAVE', 'WEEKLY_OFF', 'MISSING_CHECKOUT'] },
    },
    {
      $set: {
        status: 'MISSING_CHECKOUT',
        requiresReview: true,
        reviewReason: 'Missing check-out at end of day.',
      },
    }
  );
}

export async function holidaySetForRange(company, startDate, endDate) {
  const config = await payrollCompanyConfig(
    company,
    new Date(`${startDate}T00:00:00.000Z`),
    new Date(`${endDate}T23:59:59.999Z`)
  );
  return new Set(config.settings?.holidays || []);
}

export function isOpenPastPunch(record, date, today) {
  return Boolean(record?.checkInTime && !record?.checkOutTime && today && date < today);
}
