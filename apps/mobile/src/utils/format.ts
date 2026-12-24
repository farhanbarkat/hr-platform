export const formatMoney = (value: unknown) => {
  let amount = Number(value);
  if (value && typeof value === 'object' && '$numberDecimal' in value) {
    amount = Number(value.$numberDecimal);
  }
  if (!Number.isFinite(amount)) return 'PKR —';
  return `PKR ${amount.toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
};

export const formatDateKey = (value: string | Date, timeZone = 'Asia/Karachi') => {
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }

  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day}`;
};

export const formatDisplayDate = (value: string | Date, timeZone?: string) => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T12:00:00.000Z`);
    return new Intl.DateTimeFormat('en-PK', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat('en-PK', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
};

export const formatTime = (value?: string | null, timeZone?: string) => {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-PK', {
    hour: 'numeric',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
};

export const formatPeriod = (period?: { year?: number; month?: number }, fallbackMonth?: number, fallbackYear?: number) => {
  const month = period?.month ?? fallbackMonth;
  const year = period?.year ?? fallbackYear;
  if (!month || !year || month < 1 || month > 12) return 'Pay period';
  return new Intl.DateTimeFormat('en-PK', { month: 'long', year: 'numeric' })
    .format(new Date(year, month - 1, 1));
};

export const formatApiDate = (value: Date, timeZone?: string) => {
  if (timeZone) return formatDateKey(value, timeZone);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const previousDateKey = (dateKey: string) => {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

export const readableStatus = (value?: string) => {
  if (!value) return 'Pending';
  return value
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
};
