/** Browser-local calendar day. UTC toISOString shifts Pakistan mornings back a day. */
export function localTodayIso(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Company-local calendar day. Attendance dates are stored in this timezone. */
export function zonedTodayIso(timeZone = 'Asia/Karachi', date = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return localTodayIso(date);
  }
}

export function zonedPlusDaysIso(days, timeZone = 'Asia/Karachi') {
  const today = zonedTodayIso(timeZone);
  const [year, month, day] = today.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + Number(days || 0)));
  return utc.toISOString().slice(0, 10);
}

export function localPlusDaysIso(days, date = new Date()) {
  const next = new Date(date);
  next.setDate(next.getDate() + Number(days || 0));
  return localTodayIso(next);
}

/** Keep the calendar day the user picked, including datetime-local values. */
export function calendarDateIso(value) {
  const raw = String(value || '');
  if (raw.includes('T') && raw.length > 10) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  const day = raw.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return `${day}T00:00:00.000Z`;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return `${localTodayIso(parsed)}T00:00:00.000Z`;
}
