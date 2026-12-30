import { DateTime } from 'luxon';
import { isoToUtcDate } from './companyCalendar.js';

/** Calendar day of the promotion Starts from date, stored as UTC midnight. */
export function promotionStartIso(effectiveDate) {
  if (!effectiveDate) return null;
  const raw = String(effectiveDate);
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const date = effectiveDate instanceof Date ? effectiveDate : new Date(effectiveDate);
  if (Number.isNaN(date.getTime())) return null;
  return DateTime.fromJSDate(date, { zone: 'utc' }).toISODate();
}

export function salaryEffectiveFromPromotion(effectiveDate) {
  const startIso = promotionStartIso(effectiveDate);
  if (!startIso) throw new Error('Promotion start date is invalid.');
  return isoToUtcDate(startIso);
}

export function promotionIsDue(effectiveDate, todayIso) {
  const startIso = promotionStartIso(effectiveDate);
  return Boolean(startIso && todayIso && todayIso >= startIso);
}
