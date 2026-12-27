const DAY_MS = 86400000;

const dateOnly = (value) => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
  return null;
};

/** Company-local YYYY-MM-DD for a holiday instant. Date-only strings stay on that calendar day. */
export function holidayDateKey(value, timeZone = 'Asia/Karachi') {
  const plain = dateOnly(value);
  if (plain) return plain;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // Stored holidays use UTC midnight of the chosen calendar day.
  if (
    date.getUTCHours() === 0
    && date.getUTCMinutes() === 0
    && date.getUTCSeconds() === 0
    && date.getUTCMilliseconds() === 0
  ) {
    return date.toISOString().slice(0, 10);
  }
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

const utcDayFromKey = (key) => {
  if (!key) return null;
  return new Date(`${key}T00:00:00.000Z`);
};

/** Inclusive YYYY-MM-DD keys for a holiday that lasts one or more days. */
export function expandHolidayRange(start, end = start, timeZone = 'Asia/Karachi') {
  const from = utcDayFromKey(holidayDateKey(start, timeZone));
  const to = utcDayFromKey(holidayDateKey(end, timeZone)) || from;
  if (!from) return [];
  const last = to < from ? from : to;
  const keys = [];
  for (let day = from, guard = 0; day <= last && guard < 400; day = new Date(day.getTime() + DAY_MS), guard += 1) {
    keys.push(day.toISOString().slice(0, 10));
  }
  return keys;
}

/** Unique sorted holiday dates from settings lists and calendar ranges. */
export function mergeHolidayLists(lists, timeZone = 'Asia/Karachi') {
  const source = Array.isArray(lists) ? lists : [lists];
  const dates = new Set();
  for (const list of source) {
    for (const item of list || []) {
      if (item && typeof item === 'object' && (item.startDate || item.endDate)) {
        for (const key of expandHolidayRange(item.startDate, item.endDate || item.startDate, timeZone)) dates.add(key);
        continue;
      }
      const key = holidayDateKey(item, timeZone);
      if (key) dates.add(key);
    }
  }
  return [...dates].sort();
}
