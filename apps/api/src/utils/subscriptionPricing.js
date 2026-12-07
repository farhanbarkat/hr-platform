import { CUSTOM_PRICE_PER_EMPLOYEE_PKR } from '../constants/modules.js';

export function getCustomMonthlyPricePkr(employeeCount) {
  if (!Number.isInteger(employeeCount) || employeeCount < 1 || employeeCount > 10000) {
    throw new RangeError('Custom plan employee count must be between 1 and 10,000.');
  }

  return employeeCount * CUSTOM_PRICE_PER_EMPLOYEE_PKR;
}
