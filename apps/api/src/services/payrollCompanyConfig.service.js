import { CalendarEvent } from '../models/calendarEvent.model.js';
import { companyTimeZone } from '../utils/companyCalendar.js';
import { mergeHolidayLists } from '../utils/payrollHolidays.js';

/**
 * Monthly payroll and final settlement share these absence rules.
 * Recorded absences follow the HR deduction switch.
 * Missing punches follow missingAttendancePolicy: warn counts them, deduct reduces pay.
 */
export function payrollAbsenceSettings(settings = {}) {
  const deductAbsentDays = settings.absenceDeductionReviewed
    ? settings.deductAbsentDays !== false
    : true;
  return {
    deductAbsentDays,
    missingAttendancePolicy: settings.missingAttendancePolicy || 'warn',
  };
}

export async function loadCompanyHolidayDates(companyId, rangeStart, rangeEnd, timeZone = 'Asia/Karachi') {
  const events = await CalendarEvent.find({
    companyId,
    type: 'HOLIDAY',
    $or: [{ teamId: null }, { teamId: { $exists: false } }],
    startDate: { $lte: rangeEnd },
    endDate: { $gte: rangeStart },
  })
    .select('startDate endDate')
    .lean();
  return mergeHolidayLists([events], timeZone);
}

/** Company config payroll actually calculates with: settings holidays plus calendar holidays. */
export async function payrollCompanyConfig(company, rangeStart, rangeEnd) {
  const { overlayCompanyWithPolicy } = await import('./companyPolicy.service.js');
  const base = await overlayCompanyWithPolicy(company);
  const settings = { ...(base.settings?.toObject?.() || base.settings || {}) };
  const absence = payrollAbsenceSettings(settings);
  const timeZone = companyTimeZone(base);
  const calendarHolidays = await loadCompanyHolidayDates(base._id, rangeStart, rangeEnd, timeZone);
  settings.holidays = mergeHolidayLists([settings.holidays || [], calendarHolidays], timeZone);
  settings.deductAbsentDays = absence.deductAbsentDays;
  settings.missingAttendancePolicy = absence.missingAttendancePolicy;
  return { ...base, settings };
}
