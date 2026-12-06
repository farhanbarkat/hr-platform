export const MODULE_KEYS = Object.freeze([
  'CORE_HR',
  'ATTENDANCE',
  'LEAVES',
  'EVENTS',
  'SHIFTS_ROSTER',
  'TASKS',
  'HELPDESK',
  'EXPENSES',
  'LOANS_ADVANCES',
  'PAYROLL',
  'REPORTS',
]);

export const CUSTOM_PRICE_PER_EMPLOYEE_PKR = 300;

export const PLAN_PRESETS = Object.freeze({
  STARTER: ['CORE_HR', 'ATTENDANCE', 'LEAVES', 'EVENTS'],
  BUSINESS_PRO: ['CORE_HR', 'ATTENDANCE', 'LEAVES', 'EVENTS', 'SHIFTS_ROSTER', 'TASKS', 'HELPDESK', 'EXPENSES'],
  ENTERPRISE: [...MODULE_KEYS],
});

export const PLAN_CONFIG = Object.freeze({
  STARTER: { maxEmployees: 25, monthlyPricePkr: 6000, enabledModules: PLAN_PRESETS.STARTER },
  BUSINESS_PRO: { maxEmployees: 50, monthlyPricePkr: 10000, enabledModules: PLAN_PRESETS.BUSINESS_PRO },
  ENTERPRISE: { maxEmployees: 200, monthlyPricePkr: 50000, enabledModules: PLAN_PRESETS.ENTERPRISE },
});

export const getPlanDiscount = ({ maxEmployees, monthlyPricePkr }) => {
  const seatValue = Number(maxEmployees) * CUSTOM_PRICE_PER_EMPLOYEE_PKR;
  const monthlyPrice = Number(monthlyPricePkr);
  if (!Number.isFinite(seatValue) || !Number.isFinite(monthlyPrice) || seatValue <= monthlyPrice) {
    return null;
  }

  return {
    seatValue,
    discountAmount: seatValue - monthlyPrice,
  };
};
