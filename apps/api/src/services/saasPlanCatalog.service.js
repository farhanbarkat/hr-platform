import { MODULE_KEYS, PLAN_CONFIG } from '../constants/modules.js';
import { PlatformSetting } from '../models/platformSetting.model.js';
import { systemConfig } from './systemConfig.service.js';

const SETTING_KEY = 'saasPlanCatalog';
export const CANONICAL_PLAN_KEYS = Object.freeze(Object.keys(PLAN_CONFIG));
const PREVIOUS_PLAN_DEFAULTS = Object.freeze({
  STARTER: [
    { maxEmployees: 25, monthlyPricePkr: 12000 },
    { maxEmployees: 25, monthlyPricePkr: 7000 },
    { maxEmployees: 25, monthlyPricePkr: 6000 },
  ],
  BUSINESS_PRO: [
    { maxEmployees: 150, monthlyPricePkr: 35000 },
    { maxEmployees: 50, monthlyPricePkr: 15000 },
    { maxEmployees: 50, monthlyPricePkr: 10000 },
  ],
  ENTERPRISE: [
    { maxEmployees: 1000, monthlyPricePkr: 85000 },
    { maxEmployees: 200, monthlyPricePkr: 60000 },
    { maxEmployees: 200, monthlyPricePkr: 50000 },
  ],
});

export const matchesCanonicalPlanEntitlements = (company, plan) => {
  if (!company || !plan) return false;
  const enabledModules = Array.isArray(company.enabledModules) ? company.enabledModules : [];
  return Number(company.maxEmployees) === plan.maxEmployees &&
    Number(company.monthlyPricePkr) === plan.monthlyPricePkr &&
    enabledModules.length === plan.enabledModules.length &&
    plan.enabledModules.every((module) => enabledModules.includes(module));
};

export const getSaasPlanCatalog = async () => {
  const setting = await PlatformSetting.findOne({ key: SETTING_KEY }).lean();
  const savedCatalog = setting?.value;
  if (!savedCatalog) {
    return Object.fromEntries(
      CANONICAL_PLAN_KEYS.map((key) => [key, {
        ...PLAN_CONFIG[key],
        enabledModules: [...PLAN_CONFIG[key].enabledModules],
      }])
    );
  }

  return Object.fromEntries(
    CANONICAL_PLAN_KEYS.map((key) => {
      const savedPlan = savedCatalog[key] || {};
      const isPreviousDefault = PREVIOUS_PLAN_DEFAULTS[key].some((previousDefault) => (
        Number(savedPlan.maxEmployees) === previousDefault.maxEmployees &&
        Number(savedPlan.monthlyPricePkr) === previousDefault.monthlyPricePkr
      ));
      return [key, {
        maxEmployees: isPreviousDefault
          ? PLAN_CONFIG[key].maxEmployees
          : savedPlan.maxEmployees ?? PLAN_CONFIG[key].maxEmployees,
        monthlyPricePkr: isPreviousDefault
          ? PLAN_CONFIG[key].monthlyPricePkr
          : savedPlan.monthlyPricePkr ?? PLAN_CONFIG[key].monthlyPricePkr,
        pricePerEmployeePkr: isPreviousDefault
          ? PLAN_CONFIG[key].pricePerEmployeePkr
          : savedPlan.pricePerEmployeePkr ?? PLAN_CONFIG[key].pricePerEmployeePkr,
        enabledModules: Array.isArray(savedPlan.enabledModules)
          ? [...new Set(savedPlan.enabledModules.filter((module) => MODULE_KEYS.includes(module)))]
          : [...PLAN_CONFIG[key].enabledModules],
      }];
    })
  );
};

export const saveSaasPlan = async (planKey, planConfig) => {
  if (!CANONICAL_PLAN_KEYS.includes(planKey)) {
    throw new Error(`Unknown canonical SaaS plan: ${planKey}`);
  }

  const catalog = await getSaasPlanCatalog();
  const updatedCatalog = {
    ...catalog,
    [planKey]: {
      maxEmployees: planConfig.maxEmployees,
      monthlyPricePkr: planConfig.monthlyPricePkr,
      pricePerEmployeePkr: planConfig.pricePerEmployeePkr ?? PLAN_CONFIG[planKey].pricePerEmployeePkr,
      enabledModules: [...new Set(planConfig.enabledModules.filter((module) => MODULE_KEYS.includes(module)))],
    },
  };

  await systemConfig.setSetting(
    SETTING_KEY,
    updatedCatalog,
    'Editable defaults for the three canonical SaaS subscription plans.',
    false
  );

  return updatedCatalog;
};
