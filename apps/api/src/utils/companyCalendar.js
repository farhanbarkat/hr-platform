import { DateTime } from 'luxon';

/** Company-local calendar helpers. Payroll dates are stored as UTC midnights of those calendar days. */

export function companyTimeZone(company) {
  return company?.defaultTimezone || company?.timezone || 'Asia/Karachi';
}

/**
 * Parse a punch or correction time as company-local wall clock.
 * Strings without an offset, such as 2026-12-23T09:00:00, stay 09:00 in the company timezone.
 */
export function parseCompanyLocalDateTime(value, timezone, fallbackDate) {
  if (value == null || value === '') return null;
  const zone = timezone || 'Asia/Karachi';
  const raw = String(value).trim();
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(raw)) {
    const zoned = DateTime.fromISO(raw, { setZone: true });
    return zoned.isValid ? zoned.toJSDate() : null;
  }
  const timeOnly = raw.match(/^(\d{2}:\d{2})(?::(\d{2}))?$/);
  if (timeOnly && fallbackDate) {
    const local = DateTime.fromISO(`${fallbackDate}T${timeOnly[1]}:${timeOnly[2] || '00'}`, { zone });
    return local.isValid ? local.toJSDate() : null;
  }
  const naive = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2}))?/);
  if (naive) {
    const local = DateTime.fromISO(`${naive[1]}T${naive[2]}:${naive[3] || '00'}`, { zone });
    return local.isValid ? local.toJSDate() : null;
  }
  const fallback = DateTime.fromISO(raw, { zone });
  return fallback.isValid ? fallback.toJSDate() : null;
}

export function companyTodayIso(company, now = new Date()) {
  const zone = companyTimeZone(company);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  }
}

export function isoToUtcDate(iso) {
  return new Date(`${iso}T00:00:00.000Z`);
}

export function companyTodayDate(company, now = new Date()) {
  return isoToUtcDate(companyTodayIso(company, now));
}

export function monthStartIso(year, month) {
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

export function monthEndIso(year, month) {
  const day = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** FUTURE: month has not started. OPEN: month is in progress. CLOSED: month has ended. */
export function payrollPeriodStatus(year, month, todayIso) {
  const start = monthStartIso(year, month);
  const end = monthEndIso(year, month);
  if (todayIso < start) return 'FUTURE';
  if (todayIso <= end) return 'OPEN';
  return 'CLOSED';
}

export function calculatedThroughIso(year, month, todayIso) {
  const end = monthEndIso(year, month);
  return todayIso < end ? todayIso : end;
}
