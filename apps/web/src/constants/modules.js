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
  { key: 'CORE_HR', name: 'People records', blurb: 'Employee profiles, documents, departments, promotions, assets, letters, and exit.' },
  { key: 'ATTENDANCE', name: 'Attendance', blurb: 'Web and mobile punch, GPS geofence, fingerprint kiosk, gate devices, corrections, and overtime.' },
  { key: 'LEAVES', name: 'Leave management', blurb: 'Leave balances, requests, manager and HR approvals, and on-leave attendance blocking.' },
  { key: 'EVENTS', name: 'Events', blurb: 'Company calendar, holidays, and workplace announcements.' },
  { key: 'SHIFTS_ROSTER', name: 'Shifts & roster', blurb: 'Departments, shifts, roster planning, shift swaps, and the incharge desk.' },
  { key: 'TASKS', name: 'Tasks', blurb: 'Assign and track everyday work across people, squads, and teams.' },
  { key: 'HELPDESK', name: 'Helpdesk', blurb: 'Internal tickets so HR and ops requests stay organized.' },
  { key: 'EXPENSES', name: 'Expenses', blurb: 'Submit, review, and track workplace expense claims through manager then HR.' },
  { key: 'LOANS_ADVANCES', name: 'Loans & advances', blurb: 'Salary advances and loan requests with manager then HR approval.' },
  { key: 'PAYROLL', name: 'Payroll', blurb: 'Salary structures, tax slabs, payslips, lock-after-month-end, and final settlement.' },
  { key: 'REPORTS', name: 'Reports', blurb: 'Monthly attendance and operations summaries for HR and managers.' },
]);

/** Product capabilities that sit inside the modules above and should appear on marketing and billing screens. */
export const PRODUCT_FEATURES = Object.freeze([
  { group: 'People', name: 'Workforce directory', blurb: 'Employee records, departments, and squads in one workspace.' },
  { group: 'People', name: 'Documents and HR letters', blurb: 'Employee documents plus company letter templates on branded letterhead.' },
  { group: 'People', name: 'Promotions', blurb: 'Run promotions with a clear salary change and an approval trail.' },
  { group: 'People', name: 'Asset register', blurb: 'Track company assets assigned to people.' },
  { group: 'People', name: 'Exit and offboarding', blurb: 'Resignation, last working day, and final settlement through that day.' },
  { group: 'Time', name: 'GPS geofence attendance', blurb: 'Office pin, extra sites, and a radius so punch stays at the workplace.' },
  { group: 'Time', name: 'Fingerprint kiosk', blurb: 'Shared fingerprint punch for staff who check in at a desk or gate.' },
  { group: 'Time', name: 'Gate biometric devices', blurb: 'Connect gate devices so door punches land in the same attendance record.' },
  { group: 'Time', name: 'Corrections and overtime', blurb: 'Forgotten punch corrections and overtime stay pending until a manager or HR approves them.' },
  { group: 'Time', name: 'Leave and shifts', blurb: 'Balances, approvals, on-leave blocking, roster, and shift-incharge desk.' },
  { group: 'Pay', name: 'Payroll and payslips', blurb: 'Calculate payroll during the month, review payslips, and lock the month when it ends.' },
  { group: 'Pay', name: 'Salary structures and tax slabs', blurb: 'Company salary templates and income-tax slabs for clearer month-end pay.' },
  { group: 'Pay', name: 'Expenses and loans', blurb: 'Claims and advances go manager or delegate, then HR.' },
  { group: 'Workplace', name: 'Calendar, tasks, and helpdesk', blurb: 'Company events, team tasks, and internal tickets.' },
  { group: 'Workplace', name: 'Direct chat', blurb: 'Workplace messaging next to the rest of people operations.' },
  { group: 'Workplace', name: 'Monthly reports', blurb: 'Attendance and operations summaries for the month.' },
  { group: 'Access', name: 'Roles and delegation', blurb: 'Give people the right access, add extra duties, and cover approvals while a manager is away.' },
  { group: 'Access', name: 'OpsDeck mobile app', blurb: 'Punch, leave, and everyday HR from the Android app on the same company workspace.' },
  { group: 'Access', name: 'Company setup', blurb: 'Onboarding, company logo, office location, and a clear view of the subscribed plan.' },
]);

export const PLAN_LABELS = Object.freeze({
  STARTER: 'Starter',
  BUSINESS_PRO: 'Business Pro',
  ENTERPRISE: 'Enterprise',
  CUSTOM: 'Custom',
  CUSTOM_QUOTE: 'Custom Quote',
});

export const getPlanLabel = (plan) => PLAN_LABELS[plan] || plan || PLAN_LABELS.STARTER;

export const getModuleMeta = (key) => (
  MODULE_CATALOG.find((module) => module.key === key) || { key, name: key, blurb: '' }
);

export const formatModuleList = (keys = []) => (
  keys.map((key) => getModuleMeta(key).name).filter(Boolean)
);

/** Every paid tier includes the full module set — plans differ by seats + PKR price only. */
export const PLAN_PRESETS = Object.freeze({
  STARTER: [...MODULE_KEYS],
  BUSINESS_PRO: [...MODULE_KEYS],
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
