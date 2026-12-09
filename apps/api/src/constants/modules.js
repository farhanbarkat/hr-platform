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

/** List / original per-employee rate shown with strikethrough on paid plans. */
export const LIST_PRICE_PER_EMPLOYEE_PKR = 300;

/** Used for custom seat estimates and legacy CUSTOM plan math. */
export const CUSTOM_PRICE_PER_EMPLOYEE_PKR = LIST_PRICE_PER_EMPLOYEE_PKR;

export const PLAN_PRESETS = Object.freeze({
  STARTER: ['CORE_HR', 'ATTENDANCE', 'LEAVES', 'EVENTS'],
  BUSINESS_PRO: ['CORE_HR', 'ATTENDANCE', 'LEAVES', 'EVENTS', 'SHIFTS_ROSTER', 'TASKS', 'HELPDESK', 'EXPENSES'],
  ENTERPRISE: [...MODULE_KEYS],
});

export const PLAN_CONFIG = Object.freeze({
  STARTER: {
    maxEmployees: 25,
    pricePerEmployeePkr: 250,
    monthlyPricePkr: 6250,
    enabledModules: PLAN_PRESETS.STARTER,
  },
  BUSINESS_PRO: {
    maxEmployees: 50,
    pricePerEmployeePkr: 210,
    monthlyPricePkr: 10500,
    enabledModules: PLAN_PRESETS.BUSINESS_PRO,
  },
  ENTERPRISE: {
    maxEmployees: 100,
    pricePerEmployeePkr: 180,
    monthlyPricePkr: 18000,
    enabledModules: PLAN_PRESETS.ENTERPRISE,
  },
});
