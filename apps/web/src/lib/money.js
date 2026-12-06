// Payroll amounts can arrive as numbers, numeric strings or MongoDB Decimal128
// JSON ({ "$numberDecimal": "18426.00" }). These helpers never return NaN.

/** Plain number from any money value; 0 when missing or unparseable. */
export const parseAmount = (value) => {
  if (value === null || value === undefined || value === '') return 0;
  const raw = typeof value === 'object' ? value.$numberDecimal ?? value.toString?.() : value;
  const amount = Number(raw);
  return Number.isFinite(amount) ? amount : 0;
};

/** First value that parses to a non-zero amount (for legacy field fallbacks). */
export const firstAmount = (...values) => {
  for (const value of values) {
    const amount = parseAmount(value);
    if (amount !== 0) return amount;
  }
  return 0;
};

/** "18,426" / "18,426.5" — up to 2 decimals, grouped like the email & mobile app. */
export const formatAmount = (value) =>
  parseAmount(value).toLocaleString(undefined, { maximumFractionDigits: 2 });
