import { companyTodayIso, isoToUtcDate } from './companyCalendar.js';

/** New promotion pay starts the company-local calendar day after the employee accepts. */
export function salaryEffectiveFromAcceptance(acceptedAt = new Date(), timeZone = 'Asia/Karachi') {
  const accepted = new Date(acceptedAt);
  if (Number.isNaN(accepted.getTime())) {
    throw new Error('Promotion acceptance date is invalid.');
  }
  const acceptedDay = companyTodayIso({ timezone: timeZone }, accepted);
  const next = isoToUtcDate(acceptedDay);
  next.setUTCDate(next.getUTCDate() + 1);
  return next;
}
