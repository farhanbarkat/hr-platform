import { companyTimeZone } from '../utils/companyCalendar.js';
import { attendanceDateForPunch, calculateCheckIn, DEFAULT_ATTENDANCE_SETTINGS } from './attendanceCalculations.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';

const clockMinutes = (value) => {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
};

export function shiftDurationMinutes(start, end) {
  const startMinutes = clockMinutes(start);
  const endMinutes = clockMinutes(end);
  if (startMinutes == null || endMinutes == null) return null;
  const duration = endMinutes - startMinutes;
  return duration > 0 ? duration : duration + 24 * 60;
}

export function companyAttendanceFallback(company) {
  const settings = company?.settings || {};
  const attendance = settings.attendance || {};
  const shiftStart = settings.workingHours?.start || attendance.shiftStart || DEFAULT_ATTENDANCE_SETTINGS.shiftStart;
  const shiftEnd = settings.workingHours?.end || attendance.shiftEnd || DEFAULT_ATTENDANCE_SETTINGS.shiftEnd;
  const duration = shiftDurationMinutes(shiftStart, shiftEnd);
  const grace = attendance.gracePeriodMinutes ?? settings.gracePeriodMinutes ?? DEFAULT_ATTENDANCE_SETTINGS.gracePeriodMinutes;
  return {
    timezone: companyTimeZone(company),
    shiftStart,
    shiftEnd,
    gracePeriodMinutes: Number(grace),
    // Company standard duration comes from the configured working hours, not a stale 8-hour default.
    standardShiftMinutes: Number(duration || attendance.standardShiftMinutes || DEFAULT_ATTENDANCE_SETTINGS.standardShiftMinutes),
    halfDayThresholdMinutes: Number(
      attendance.halfDayThresholdMinutes ?? Math.floor((duration || DEFAULT_ATTENDANCE_SETTINGS.standardShiftMinutes) / 2)
    ),
    overtimeMinimumMinutes: Number(
      attendance.overtimeMinimumMinutes ?? DEFAULT_ATTENDANCE_SETTINGS.overtimeMinimumMinutes
    ),
    isFlexibleTiming: Boolean(attendance.isFlexibleTiming),
  };
}

export function configForSchedule(company, schedule) {
  const base = companyAttendanceFallback(company);
  if (!schedule?.startTime || !schedule?.endTime) {
    return { ...base, usedCompanyFallback: true };
  }
  const duration = schedule.isFlexibleTiming
    ? Number(schedule.requiredWorkMinutes || shiftDurationMinutes(schedule.startTime, schedule.endTime) || base.standardShiftMinutes)
    : Number(shiftDurationMinutes(schedule.startTime, schedule.endTime) || base.standardShiftMinutes);
  return {
    ...base,
    shiftStart: schedule.startTime,
    shiftEnd: schedule.endTime,
    gracePeriodMinutes: schedule.graceMinutes ?? base.gracePeriodMinutes,
    standardShiftMinutes: duration,
    halfDayThresholdMinutes: schedule.isFlexibleTiming
      ? Math.floor(duration / 2)
      : Math.min(base.halfDayThresholdMinutes, duration || base.halfDayThresholdMinutes),
    isFlexibleTiming: Boolean(schedule.isFlexibleTiming),
    usedCompanyFallback: schedule.source === 'COMPANY_FALLBACK' || !schedule.shiftId,
  };
}

export async function resolvePunchSchedule(company, employeeId, punchTime) {
  const { overlayCompanyWithPolicy } = await import('./companyPolicy.service.js');
  company = await overlayCompanyWithPolicy(company);
  const fallback = companyAttendanceFallback(company);
  const initial = calculateCheckIn({ checkInTime: punchTime, config: fallback });
  let schedule = await resolveEmployeeScheduleForDate(employeeId, initial.dateStr, company._id);
  let config = configForSchedule(company, schedule);
  const dateStr = attendanceDateForPunch({ punchTime, config }) || initial.dateStr;
  if (dateStr !== initial.dateStr) {
    schedule = await resolveEmployeeScheduleForDate(employeeId, dateStr, company._id);
    config = configForSchedule(company, schedule);
  }
  return { schedule, config, dateStr, snapshot: shiftSnapshot(schedule, config) };
}

export async function resolveRecordConfig(company, employeeId, record) {
  const stored = configFromStoredShift(company, record);
  if (stored) return { config: stored, schedule: null, snapshot: null };
  const { overlayCompanyWithPolicy } = await import('./companyPolicy.service.js');
  company = await overlayCompanyWithPolicy(company);
  const schedule = await resolveEmployeeScheduleForDate(employeeId, record.date, company._id);
  const config = configForSchedule(company, schedule);
  return { config, schedule, snapshot: shiftSnapshot(schedule, config) };
}

export function payrollMinuteRate({ perDayRate, company }) {
  const attendance = company?.settings?.attendance || {};
  if (attendance.deductionCalculationMode === 'FIXED_RATE') {
    const hourly = Number(attendance.fixedDeductionRatePerHour?.toString?.() || attendance.fixedDeductionRatePerHour || 0);
    return Number.isFinite(hourly) && hourly > 0 ? hourly / 60 : 0;
  }
  const hours = companyStandardHoursPerDay(company) || 8;
  return Number(perDayRate || 0) / hours / 60;
}

export function configFromStoredShift(company, record) {
  if (!record?.scheduledStart || !record?.scheduledEnd) return null;
  return configForSchedule(company, {
    startTime: record.scheduledStart,
    endTime: record.scheduledEnd,
    graceMinutes: record.scheduledGraceMinutes,
    isFlexibleTiming: Boolean(record.scheduledFlexible),
    requiredWorkMinutes: record.scheduledRequiredMinutes,
    source: record.scheduledSource || 'ASSIGNMENT',
  });
}

export function shiftSnapshot(schedule, config) {
  return {
    scheduledStart: config.shiftStart,
    scheduledEnd: config.shiftEnd,
    scheduledGraceMinutes: config.gracePeriodMinutes,
    scheduledFlexible: Boolean(config.isFlexibleTiming),
    scheduledRequiredMinutes: config.standardShiftMinutes,
    scheduledSource: schedule?.source || (config.usedCompanyFallback ? 'COMPANY_FALLBACK' : 'ASSIGNMENT'),
    shiftTemplateId: schedule?.shiftId || null,
  };
}

export function companyStandardHoursPerDay(company) {
  const fallback = companyAttendanceFallback(company);
  const duration = shiftDurationMinutes(fallback.shiftStart, fallback.shiftEnd);
  if (duration) return Number((duration / 60).toFixed(2));
  return Number(company?.settings?.workingHoursPerDay || 8);
}
