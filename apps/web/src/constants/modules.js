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

export const MODULE_CATALOG = Object.freeze([
  { key: 'CORE_HR', name: 'People records', blurb: 'Employee profiles, documents, and org structure in one place.' },
  { key: 'ATTENDANCE', name: 'Attendance', blurb: 'Daily punch, presence overview, and attendance exceptions.' },
  { key: 'LEAVES', name: 'Leave management', blurb: 'Leave balances, requests, and approvals for your team.' },
  { key: 'EVENTS', name: 'Events', blurb: 'Company calendars, holidays, and workplace announcements.' },
  { key: 'SHIFTS_ROSTER', name: 'Shifts & roster', blurb: 'Shift patterns and roster planning for field or rotating teams.' },
  { key: 'TASKS', name: 'Tasks', blurb: 'Assign and track everyday work across people and teams.' },
  { key: 'HELPDESK', name: 'Helpdesk', blurb: 'Internal tickets so HR and ops requests stay organized.' },
  { key: 'EXPENSES', name: 'Expenses', blurb: 'Submit, review, and track workplace expense claims.' },
  { key: 'LOANS_ADVANCES', name: 'Loans & advances', blurb: 'Salary advances and loan requests with clear status.' },
  { key: 'PAYROLL', name: 'Payroll', blurb: 'Compensation records and payroll workflows tied to people data.' },
  { key: 'REPORTS', name: 'Reports', blurb: 'Operational summaries across attendance, people, and pay.' },
]);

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

export const getPlanPricePerEmployee = ({ maxEmployees, monthlyPricePkr, pricePerEmployeePkr } = {}) => {
  if (Number.isFinite(Number(pricePerEmployeePkr)) && Number(pricePerEmployeePkr) > 0) {
    return Number(pricePerEmployeePkr);
  }
  const seats = Number(maxEmployees);
  const monthly = Number(monthlyPricePkr);
  if (Number.isFinite(seats) && seats > 0 && Number.isFinite(monthly) && monthly > 0) {
    return Math.round(monthly / seats);
  }
  return null;
};

export const getPlanDiscount = (plan = {}) => {
  const pricePerEmployee = getPlanPricePerEmployee(plan);
  if (!Number.isFinite(pricePerEmployee) || pricePerEmployee >= LIST_PRICE_PER_EMPLOYEE_PKR) {
    return null;
  }

  const seats = Number(plan.maxEmployees) || 0;
  const seatValue = seats * LIST_PRICE_PER_EMPLOYEE_PKR;
  const monthlyPrice = Number(plan.monthlyPricePkr);
  const discountAmount = Number.isFinite(monthlyPrice) && seatValue > monthlyPrice
    ? seatValue - monthlyPrice
    : (LIST_PRICE_PER_EMPLOYEE_PKR - pricePerEmployee) * seats;

  const perEmployeeSave = LIST_PRICE_PER_EMPLOYEE_PKR - pricePerEmployee;
  const percentOff = Math.round((perEmployeeSave / LIST_PRICE_PER_EMPLOYEE_PKR) * 100);

  return {
    listPricePerEmployee: LIST_PRICE_PER_EMPLOYEE_PKR,
    pricePerEmployee,
    perEmployeeSave,
    percentOff,
    seatValue,
    discountAmount,
  };
};
