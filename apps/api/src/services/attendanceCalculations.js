import { DateTime } from 'luxon';

/**
 * Default fallback settings if company settings are not configured
 */
export const DEFAULT_ATTENDANCE_SETTINGS = {
  timezone: 'Asia/Karachi',
  shiftStart: '09:00',
  shiftEnd: '17:00',
  gracePeriodMinutes: 15,
  standardShiftMinutes: 480,
  halfDayThresholdMinutes: 240,
  overtimeMinimumMinutes: 0,
};

/**
 * Calculates check-in metrics against company shift and grace period settings.
 *
 * @param {Object} params
 * @param {Date|string} params.checkInTime - Check-in timestamp
 * @param {Object} [params.config] - Company attendance configuration
 * @returns {Object} { dateStr, lateMinutes, isLate, status }
 */
export const calculateCheckIn = ({ checkInTime, config = {} }) => {
  if (!checkInTime) {
    return {
      dateStr: null,
      lateMinutes: 0,
      isLate: false,
      status: 'ABSENT',
    };
  }

  const timezone = config.timezone || DEFAULT_ATTENDANCE_SETTINGS.timezone;
  const shiftStart = config.shiftStart || DEFAULT_ATTENDANCE_SETTINGS.shiftStart;
  const gracePeriodMinutes =
    config.gracePeriodMinutes !== undefined
      ? Number(config.gracePeriodMinutes)
      : DEFAULT_ATTENDANCE_SETTINGS.gracePeriodMinutes;

  const checkInZoned = (
    checkInTime instanceof Date
      ? DateTime.fromJSDate(checkInTime)
      : DateTime.fromISO(checkInTime)
  ).setZone(timezone);

  const dateStr = checkInZoned.toFormat('yyyy-MM-dd');
  const [startHour, startMin] = shiftStart.split(':').map(Number);
  const shiftEndClock = parseClock(config.shiftEnd, DEFAULT_ATTENDANCE_SETTINGS.shiftEnd);

  let shiftStartDateTime = checkInZoned.set({
    hour: startHour,
    minute: startMin,
    second: 0,
    millisecond: 0,
  });
  const overnight = Boolean(shiftEndClock)
    && (shiftEndClock.hour * 60 + shiftEndClock.minute) < (startHour * 60 + startMin)
    && !config.isFlexibleTiming;
  if (overnight) {
    const endAt = checkInZoned.set({
      hour: shiftEndClock.hour,
      minute: shiftEndClock.minute,
      second: 0,
      millisecond: 0,
    });
    // A punch after midnight still belongs to the shift that started the previous evening.
    if (checkInZoned < endAt) shiftStartDateTime = shiftStartDateTime.minus({ days: 1 });
  }

  // Grace Period boundary calculation
  const graceThreshold = shiftStartDateTime.plus({ minutes: gracePeriodMinutes });

  let lateMinutes = 0;
  let isLate = false;
  let status = 'PRESENT';

  // Boundary Rule: checkIn <= graceThreshold is ON TIME. checkIn > graceThreshold is LATE.
  if (checkInZoned > graceThreshold) {
    const diff = checkInZoned.diff(shiftStartDateTime, 'minutes').toObject();
    lateMinutes = Math.max(0, Math.round(diff.minutes));
    isLate = true;
    status = 'LATE';
  }

  return {
    dateStr,
    lateMinutes,
    isLate,
    status,
  };
};

/**
 * Night shifts that end after midnight belong to the evening they started.
 * A 01:00 punch on a 22:00-06:00 shift is stored on the previous company day.
 */
export const attendanceDateForPunch = ({ punchTime, config = {} }) => {
  const checkIn = calculateCheckIn({ punchTime, checkInTime: punchTime, config });
  if (!punchTime || !checkIn.dateStr) return checkIn.dateStr;

  const timezone = config.timezone || DEFAULT_ATTENDANCE_SETTINGS.timezone;
  const shiftStart = parseClock(config.shiftStart, DEFAULT_ATTENDANCE_SETTINGS.shiftStart);
  const shiftEnd = parseClock(config.shiftEnd, DEFAULT_ATTENDANCE_SETTINGS.shiftEnd);
  if (!shiftStart || !shiftEnd) return checkIn.dateStr;

  const overnight = (shiftEnd.hour * 60 + shiftEnd.minute) < (shiftStart.hour * 60 + shiftStart.minute);
  if (!overnight || config.isFlexibleTiming) return checkIn.dateStr;

  const zoned = (
    punchTime instanceof Date ? DateTime.fromJSDate(punchTime) : DateTime.fromISO(String(punchTime))
  ).setZone(timezone);
  const endAt = zoned.set({
    hour: shiftEnd.hour,
    minute: shiftEnd.minute,
    second: 0,
    millisecond: 0,
  });
  if (zoned < endAt) return zoned.minus({ days: 1 }).toFormat('yyyy-MM-dd');
  return checkIn.dateStr;
};

const parseClock = (value, fallback) => {
  const raw = String(value || fallback || '').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute, label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` };
};

/**
 * Check-in is closed before the assigned shift starts.
 * Day shifts (09:00-17:00) reject any punch before 09:00 in the company timezone.
 * Overnight shifts stay open from start through end, including after midnight.
 * Flexible shifts do not enforce a start clock.
 */
export const evaluateCheckInWindow = ({ checkInTime, config = {} }) => {
  const timezone = config.timezone || DEFAULT_ATTENDANCE_SETTINGS.timezone;
  const shiftStart = parseClock(config.shiftStart, DEFAULT_ATTENDANCE_SETTINGS.shiftStart);
  const shiftEnd = parseClock(config.shiftEnd, DEFAULT_ATTENDANCE_SETTINGS.shiftEnd);
  const checkInZoned = (
    checkInTime instanceof Date
      ? DateTime.fromJSDate(checkInTime)
      : DateTime.fromISO(String(checkInTime))
  ).setZone(timezone);

  if (!checkInZoned.isValid || !shiftStart) {
    return {
      allowed: false,
      timezone,
      shiftStart: shiftStart?.label || DEFAULT_ATTENDANCE_SETTINGS.shiftStart,
      localTime: null,
      message: 'Check-in time could not be read.',
    };
  }

  const localTime = checkInZoned.toFormat('HH:mm');
  if (config.isFlexibleTiming) {
    return { allowed: true, timezone, shiftStart: shiftStart.label, localTime, message: null };
  }

  const startAt = checkInZoned.set({
    hour: shiftStart.hour,
    minute: shiftStart.minute,
    second: 0,
    millisecond: 0,
  });
  const overnight = Boolean(shiftEnd) && (shiftEnd.hour * 60 + shiftEnd.minute) < (shiftStart.hour * 60 + shiftStart.minute);

  let allowed = checkInZoned >= startAt;
  if (overnight && shiftEnd) {
    const endAt = checkInZoned.set({
      hour: shiftEnd.hour,
      minute: shiftEnd.minute,
      second: 0,
      millisecond: 0,
    });
    // After midnight and still before shift end belongs to the shift that started yesterday.
    allowed = checkInZoned >= startAt || checkInZoned < endAt;
  }

  return {
    allowed,
    timezone,
    shiftStart: shiftStart.label,
    localTime,
    message: allowed
      ? null
      : `Check-in opens at ${shiftStart.label}. It is ${localTime} in ${timezone}.`,
  };
};

/**
 * Calculates complete attendance metrics including worked duration, early departure, and overtime.
 *
 * @param {Object} params
 * @param {Date|string|null} params.checkInTime
 * @param {Date|string|null} params.checkOutTime
 * @param {Object} [params.config] - Company attendance configuration
 * @returns {Object} Complete calculated metrics
 */
export const calculateAttendanceRecord = ({ checkInTime, checkOutTime, config = {} }) => {
  const timezone = config.timezone || DEFAULT_ATTENDANCE_SETTINGS.timezone;
  const shiftStart = config.shiftStart || DEFAULT_ATTENDANCE_SETTINGS.shiftStart;
  const shiftEnd = config.shiftEnd || DEFAULT_ATTENDANCE_SETTINGS.shiftEnd;
  const gracePeriodMinutes =
    config.gracePeriodMinutes !== undefined
      ? Number(config.gracePeriodMinutes)
      : DEFAULT_ATTENDANCE_SETTINGS.gracePeriodMinutes;
  const standardShiftMinutes =
    config.standardShiftMinutes !== undefined
      ? Number(config.standardShiftMinutes)
      : DEFAULT_ATTENDANCE_SETTINGS.standardShiftMinutes;
  const halfDayThresholdMinutes =
    config.halfDayThresholdMinutes !== undefined
      ? Number(config.halfDayThresholdMinutes)
      : DEFAULT_ATTENDANCE_SETTINGS.halfDayThresholdMinutes;
  const overtimeMinimumMinutes =
    config.overtimeMinimumMinutes !== undefined
      ? Number(config.overtimeMinimumMinutes)
      : DEFAULT_ATTENDANCE_SETTINGS.overtimeMinimumMinutes;
  const isFlexibleTiming = Boolean(config.isFlexibleTiming);

  // Case 1: Absence (No check-in at all)
  if (!checkInTime) {
    return {
      status: 'ABSENT',
      totalWorkingMinutes: 0,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      payableHoursRatio: 0,
      isAbsent: true,
      requiresReview: false,
    };
  }

  const checkInRes = calculateCheckIn({ checkInTime, config });

  // Case 2: Open record (Check-in exists, but not checked out yet)
  if (!checkOutTime) {
    return {
      dateStr: checkInRes.dateStr,
      status: checkInRes.status,
      totalWorkingMinutes: 0,
      lateMinutes: checkInRes.lateMinutes,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      payableHoursRatio: 0,
      isAbsent: false,
      requiresReview: false,
    };
  }

  const checkInZoned = (
    checkInTime instanceof Date
      ? DateTime.fromJSDate(checkInTime)
      : DateTime.fromISO(checkInTime)
  ).setZone(timezone);

  const checkOutZoned = (
    checkOutTime instanceof Date
      ? DateTime.fromJSDate(checkOutTime)
      : DateTime.fromISO(checkOutTime)
  ).setZone(timezone);

  const [startHour, startMin] = shiftStart.split(':').map(Number);
  const [endHour, endMin] = shiftEnd.split(':').map(Number);
  const overnight = (endHour * 60 + endMin) <= (startHour * 60 + startMin);
  let shiftEndDateTime = checkInZoned.set({
    hour: endHour,
    minute: endMin,
    second: 0,
    millisecond: 0,
  });
  if (overnight) {
    const checkInMinutes = checkInZoned.hour * 60 + checkInZoned.minute;
    const endMinutes = endHour * 60 + endMin;
    // Evening check-in ends the next morning. After-midnight check-in ends later that same morning.
    if (checkInMinutes >= endMinutes) shiftEndDateTime = shiftEndDateTime.plus({ days: 1 });
  }

  // Calculate total duration worked
  const totalWorkingMinutes = Math.max(
    0,
    Math.round(checkOutZoned.diff(checkInZoned, 'minutes').minutes)
  );

  // Early leave calculation
  let earlyLeaveMinutes = 0;
  if (!isFlexibleTiming && checkOutZoned < shiftEndDateTime) {
    const earlyDiff = shiftEndDateTime.diff(checkOutZoned, 'minutes').toObject();
    earlyLeaveMinutes = Math.max(0, Math.round(earlyDiff.minutes));
  }

  // Overtime calculation
  let overtimeMinutes = 0;
  if (totalWorkingMinutes > standardShiftMinutes) {
    const rawOvertime = totalWorkingMinutes - standardShiftMinutes;
    if (rawOvertime >= overtimeMinimumMinutes) {
      overtimeMinutes = rawOvertime;
    }
  }

  // Final Status evaluation (Half Day / Late / Present)
  let status = checkInRes.status;
  if (totalWorkingMinutes < halfDayThresholdMinutes) {
    status = 'HALF_DAY';
  }

  const payableHoursRatio = Number(
    Math.min(1, totalWorkingMinutes / standardShiftMinutes).toFixed(2)
  );

  return {
    dateStr: checkInRes.dateStr,
    status,
    totalWorkingMinutes,
    lateMinutes: checkInRes.lateMinutes,
    earlyLeaveMinutes,
    overtimeMinutes,
    payableHoursRatio,
    isAbsent: false,
    requiresReview: false,
  };
};