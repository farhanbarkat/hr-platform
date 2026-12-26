export const EXITED_EMPLOYMENT_STATUSES = ['TERMINATED', 'RESIGNED'];
export const ACTIVE_EMPLOYMENT_STATUSES = ['ACTIVE', 'PROBATION', 'ON_LEAVE'];

export function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || '');
}

export function parseIsoDate(value, fieldName = 'date') {
  if (!isIsoDate(value)) {
    const error = new Error(`${fieldName} must use YYYY-MM-DD format.`);
    error.statusCode = 400;
    throw error;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    const error = new Error(`${fieldName} is not a valid calendar date.`);
    error.statusCode = 400;
    throw error;
  }
  return date;
}

export function toIsoDate(value) {
  if (!value) return null;
  if (typeof value === 'string' && isIsoDate(value.slice(0, 10))) return value.slice(0, 10);
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

export function addUtcDays(isoDate, amount) {
  const date = parseIsoDate(isoDate);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function eachIsoDate(startIso, endIso) {
  const dates = [];
  for (let cursor = parseIsoDate(startIso, 'startDate'); cursor <= parseIsoDate(endIso, 'endDate'); cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    dates.push(cursor.toISOString().slice(0, 10));
  }
  return dates;
}

export function assignmentCoversDate(assignment, dateIso) {
  if (!assignment || !dateIso) return false;
  if (assignment.status === 'CANCELLED') return false;
  const start = toIsoDate(assignment.startDate);
  const end = toIsoDate(assignment.endDate);
  if (!start || start > dateIso) return false;
  if (end && end < dateIso) return false;
  return true;
}

export function isExitedEmployment(status) {
  return EXITED_EMPLOYMENT_STATUSES.includes(String(status || '').toUpperCase());
}
