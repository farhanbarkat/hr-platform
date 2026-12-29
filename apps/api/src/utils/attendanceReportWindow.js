export function calendarDateKey(value) {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function todayDateKey(now = new Date(), timeZone = 'Asia/Karachi') {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return calendarDateKey(now);
  }
}

/**
 * Decide whether a calendar day belongs on an attendance report, and what
 * status to show. Days before joining, after exit, and still in the future
 * are omitted so a new hire is not marked absent for the whole month.
 */
export function resolveReportDay({
  date,
  joiningDate,
  lastWorkingDate,
  todayKey,
  recordStatus,
  isWeeklyOff,
  hasLeave,
  hasHoliday,
  openPastPunch,
  overnightStillOpen = false,
  lateMinutes = 0,
}) {
  const joinKey = calendarDateKey(joiningDate);
  const exitKey = calendarDateKey(lastWorkingDate);
  if (joinKey && date < joinKey) return { include: false, status: 'NOT_JOINED' };
  if (exitKey && date > exitKey) return { include: false, status: 'LEFT' };
  if (todayKey && date > todayKey) return { include: false, status: 'UPCOMING' };

  if (isWeeklyOff && (!recordStatus || recordStatus === 'ON_LEAVE' || recordStatus === 'LEAVE')) {
    return { include: true, status: 'WEEKLY_OFF' };
  }
  if (hasHoliday && (!recordStatus || recordStatus === 'ON_LEAVE' || recordStatus === 'LEAVE')) {
    return { include: true, status: 'HOLIDAY' };
  }
  if (recordStatus) {
    const status = overnightStillOpen && recordStatus === 'MISSING_CHECKOUT'
      ? (Number(lateMinutes) > 0 ? 'LATE' : 'PRESENT')
      : (recordStatus === 'MISSING_CHECKOUT' || openPastPunch ? 'ABSENT' : recordStatus);
    return { include: true, status };
  }
  if (isWeeklyOff) return { include: true, status: 'WEEKLY_OFF' };
  if (hasHoliday) return { include: true, status: 'HOLIDAY' };
  if (hasLeave) return { include: true, status: 'ON_LEAVE' };
  if (todayKey && date === todayKey) return { include: true, status: 'NOT_MARKED' };
  return { include: true, status: 'ABSENT' };
}
