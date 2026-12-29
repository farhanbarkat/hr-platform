import { DateTime } from 'luxon';
import { AttendanceRecord } from '../models/attendance.model.js';
import { payrollCompanyConfig } from './payrollCompanyConfig.service.js';

const previousIsoDate = (isoDate) => {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

export function overnightShiftStillOpen(record, date, today, now = new Date(), timezone = 'Asia/Karachi') {
  if (!record?.scheduledStart || !record?.scheduledEnd) return false;
  if (!(String(record.scheduledEnd) < String(record.scheduledStart))) return false;
  if (date !== previousIsoDate(today)) return false;
  const [hour, minute] = String(record.scheduledEnd).split(':').map(Number);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return false;
  const localNow = DateTime.fromJSDate(now instanceof Date ? now : new Date(now)).setZone(timezone);
  if (!localNow.isValid) return false;
  const endAt = localNow.set({ hour, minute, second: 0, millisecond: 0 });
  return localNow < endAt;
}

export function openPunchStatus(record) {
  return Number(record?.lateMinutes) > 0 ? 'LATE' : 'PRESENT';
}

export async function flagPastOpenPunches(companyId, today, { now = new Date(), timezone = 'Asia/Karachi' } = {}) {
  if (!companyId || !today) return;
  const openRecords = await AttendanceRecord.find({
    companyId,
    date: { $lt: today },
    checkInTime: { $ne: null },
    checkOutTime: null,
    status: { $nin: ['ON_LEAVE', 'WEEKLY_OFF'] },
  }).select('_id date status lateMinutes scheduledStart scheduledEnd').lean();

  const staleIds = [];
  const restoreIds = [];
  for (const record of openRecords) {
    if (overnightShiftStillOpen(record, record.date, today, now, timezone)) {
      if (record.status === 'MISSING_CHECKOUT') restoreIds.push(record);
      continue;
    }
    if (record.status !== 'MISSING_CHECKOUT') staleIds.push(record._id);
  }

  if (staleIds.length) {
    await AttendanceRecord.updateMany(
      { _id: { $in: staleIds } },
      {
        $set: {
          status: 'MISSING_CHECKOUT',
          requiresReview: true,
          reviewReason: 'Missing check-out at end of day.',
        },
      }
    );
  }

  for (const record of restoreIds) {
    await AttendanceRecord.updateOne(
      { _id: record._id, checkOutTime: null, status: 'MISSING_CHECKOUT' },
      {
        $set: {
          status: openPunchStatus(record),
          requiresReview: false,
          reviewReason: null,
        },
      }
    );
  }
}

export async function holidaySetForRange(company, startDate, endDate) {
  const config = await payrollCompanyConfig(
    company,
    new Date(`${startDate}T00:00:00.000Z`),
    new Date(`${endDate}T23:59:59.999Z`)
  );
  return new Set(config.settings?.holidays || []);
}

export function isOpenPastPunch(record, date, today, options = {}) {
  if (!record?.checkInTime || record?.checkOutTime || !today || !(date < today)) return false;
  return !overnightShiftStillOpen(record, date, today, options.now || new Date(), options.timezone || 'Asia/Karachi');
}
