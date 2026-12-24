/** Browser-local calendar day. UTC toISOString shifts Pakistan mornings back a day. */
export function localTodayIso(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function localPlusDaysIso(days, date = new Date()) {
  const next = new Date(date);
  next.setDate(next.getDate() + Number(days || 0));
  return localTodayIso(next);
}

/** Keep the calendar day the user picked, including datetime-local values. */
export function calendarDateIso(value) {
  const day = String(value || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return `${day}T00:00:00.000Z`;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return `${localTodayIso(parsed)}T00:00:00.000Z`;
}
