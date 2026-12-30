import mongoose from 'mongoose';

export function toMoneyNumber(value, fieldName = 'amount') {
  const raw = value instanceof mongoose.Types.Decimal128 ? value.toString() : value;
  const amount = Number(raw);
  if (!Number.isFinite(amount)) {
    throw new Error(`${fieldName} must be a finite monetary value.`);
  }
  return amount;
}

export function roundMoney(value) {
  return Math.round((toMoneyNumber(value) + Number.EPSILON) * 100) / 100;
}

export function toDecimal128(value, fieldName = 'amount') {
  return mongoose.Types.Decimal128.fromString(roundMoney(value).toFixed(2));
}

/** Same 2-decimal amount after the Decimal128 conversion used on payslips. */
export function payrollMoney(value = 0) {
  const amount = value === null || value === undefined || value === '' ? 0 : value;
  return toMoneyNumber(toDecimal128(amount));
}


/**
 * Plain number from a Decimal128, a serialized { $numberDecimal }, a numeric
 * string or a number. Never NaN: unparseable values become 0.
 */
export function toMoney(value) {
  if (value === null || value === undefined) return 0;
  const raw = value?.$numberDecimal ?? (typeof value === 'object' ? value?.toString?.() : value);
  const amount = Number(raw);
  return Number.isFinite(amount) ? amount : 0;
}

const isDecimal = (value) =>
  value instanceof mongoose.Types.Decimal128 ||
  value?._bsontype === 'Decimal128' ||
  (value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === 1 && '$numberDecimal' in value);

/**
 * Deep-convert every Decimal128 in a document/plain object to a JS number so
 * API responses carry `1234.5` instead of `{ "$numberDecimal": "1234.50" }`.
 * ObjectIds, Dates and other values are left untouched.
 */
export function plainMoney(input) {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) return input.map(plainMoney);
  if (isDecimal(input)) return toMoney(input);
  if (typeof input?.toObject === 'function' && !(input instanceof mongoose.Types.ObjectId)) {
    return plainMoney(input.toObject({ virtuals: false }));
  }
  if (input instanceof Date || input instanceof mongoose.Types.ObjectId || input?._bsontype) return input;
  if (typeof input === 'object' && input.constructor === Object) {
    const out = {};
    for (const [key, value] of Object.entries(input)) out[key] = plainMoney(value);
    return out;
  }
  return input;
}

/** Expose the employee code (stored as Employee.employeeId) as employeeCode. */
export function withEmployeeCode(record) {
  const employee = record?.employeeId;
  if (employee && typeof employee === 'object' && !(employee instanceof mongoose.Types.ObjectId) && !employee._bsontype) {
    employee.employeeCode = employee.employeeCode || employee.employeeId || null;
  }
  return record;
}
