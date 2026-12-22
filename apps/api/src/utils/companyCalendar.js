/** Company-local calendar helpers. Payroll dates are stored as UTC midnights of those calendar days. */

export function companyTimeZone(company) {
  return company?.defaultTimezone || company?.timezone || 'Asia/Karachi';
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
