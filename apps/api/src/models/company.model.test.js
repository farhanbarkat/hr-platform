import { Company } from './company.model.js';
import { CUSTOM_PRICE_PER_EMPLOYEE_PKR, PLAN_CONFIG } from '../constants/modules.js';

describe('Company SaaS entitlement normalization', () => {
  it('migrates a legacy Business Pro label over the default Starter subscription', () => {
    const company = new Company({
      name: 'Acme',
      slug: 'acme',
      plan: 'Business Pro',
      subscriptionPlan: 'STARTER',
    });

    company.normalizeSaasEntitlements();

    expect(company.subscriptionPlan).toBe('BUSINESS_PRO');
    expect(company.plan).toBe('Business Pro');
    expect(company.tier).toBe('Business Pro');
    expect(company.maxEmployees).toBe(PLAN_CONFIG.BUSINESS_PRO.maxEmployees);
    expect(company.maxSeats).toBe(PLAN_CONFIG.BUSINESS_PRO.maxEmployees);
    expect(company.monthlyPricePkr).toBe(PLAN_CONFIG.BUSINESS_PRO.monthlyPricePkr);
    expect(company.enabledModules).toEqual(PLAN_CONFIG.BUSINESS_PRO.enabledModules);
  });

  it('migrates a legacy 150-seat entitlement over the default Starter subscription', () => {
    const company = {
      subscriptionPlan: 'STARTER',
      plan: 'STARTER',
      tier: 'STARTER',
      maxEmployees: 150,
      maxSeats: 150,
      monthlyPricePkr: PLAN_CONFIG.STARTER.monthlyPricePkr,
      enabledModules: [...PLAN_CONFIG.STARTER.enabledModules],
    };

    Company.normalizeSaasEntitlements(company);

    expect(company.subscriptionPlan).toBe('BUSINESS_PRO');
    expect(company.maxEmployees).toBe(PLAN_CONFIG.BUSINESS_PRO.maxEmployees);
    expect(company.enabledModules).toEqual(PLAN_CONFIG.BUSINESS_PRO.enabledModules);
  });

  it.each([
    ['STARTER', 25, 12000],
    ['BUSINESS_PRO', 150, 35000],
    ['ENTERPRISE', 1000, 85000],
  ])('updates legacy default %s seats and price', (plan, oldSeats, oldPrice) => {
    const company = new Company({
      name: 'Acme',
      slug: `acme-${plan.toLowerCase()}`,
      subscriptionPlan: plan,
      maxEmployees: oldSeats,
      maxSeats: oldSeats,
      monthlyPricePkr: oldPrice,
    });

    Company.normalizeSaasEntitlements(company);

    expect(company.maxEmployees).toBe(PLAN_CONFIG[plan].maxEmployees);
    expect(company.maxSeats).toBe(PLAN_CONFIG[plan].maxEmployees);
    expect(company.monthlyPricePkr).toBe(PLAN_CONFIG[plan].monthlyPricePkr);
  });

  it.each([
    ['STARTER', 25, 7000],
    ['BUSINESS_PRO', 50, 15000],
    ['ENTERPRISE', 200, 60000],
    ['STARTER', 25, 6000],
    ['BUSINESS_PRO', 50, 10000],
    ['ENTERPRISE', 200, 50000],
  ])('updates previous public default %s pricing', (plan, oldSeats, oldPrice) => {
    const company = {
      subscriptionPlan: plan,
      maxEmployees: oldSeats,
      maxSeats: oldSeats,
      monthlyPricePkr: oldPrice,
    };

    Company.normalizeSaasEntitlements(company);

    expect(company.maxEmployees).toBe(PLAN_CONFIG[plan].maxEmployees);
    expect(company.maxSeats).toBe(PLAN_CONFIG[plan].maxEmployees);
    expect(company.monthlyPricePkr).toBe(PLAN_CONFIG[plan].monthlyPricePkr);
  });

  it('normalizes the legacy Growth tier to Business Pro', () => {
    const company = new Company({
      name: 'Acme',
      slug: 'acme-growth',
      subscriptionPlan: 'GROWTH',
    });

    company.normalizeSaasEntitlements();

    expect(company.subscriptionPlan).toBe('BUSINESS_PRO');
    expect(company.maxEmployees).toBe(PLAN_CONFIG.BUSINESS_PRO.maxEmployees);
    expect(company.enabledModules).toEqual(PLAN_CONFIG.BUSINESS_PRO.enabledModules);
  });

  it('keeps custom seat limits and module selections while syncing legacy fields', () => {
    const company = new Company({
      name: 'Acme',
      slug: 'acme-custom',
      subscriptionPlan: 'CUSTOM',
      maxEmployees: 42,
      maxSeats: 25,
      enabledModules: ['ATTENDANCE'],
    });

    company.normalizeSaasEntitlements();

    expect(company.plan).toBe('Custom');
    expect(company.tier).toBe('Custom');
    expect(company.maxSeats).toBe(42);
    expect(company.monthlyPricePkr).toBe(42 * CUSTOM_PRICE_PER_EMPLOYEE_PKR);
    expect(company.enabledModules).toEqual(['CORE_HR', 'ATTENDANCE']);
  });

  it('fills the full module set on a canonical plan that was stored short', () => {
    const company = {
      subscriptionPlan: 'STARTER',
      maxEmployees: PLAN_CONFIG.STARTER.maxEmployees,
      maxSeats: PLAN_CONFIG.STARTER.maxEmployees,
      monthlyPricePkr: PLAN_CONFIG.STARTER.monthlyPricePkr,
      enabledModules: ['CORE_HR', 'ATTENDANCE', 'LEAVES', 'EVENTS'],
    };

    Company.normalizeSaasEntitlements(company);

    expect(company.enabledModules).toEqual(PLAN_CONFIG.STARTER.enabledModules);
  });

  it('hydrates a legacy custom seat limit and recalculates its monthly price', () => {
    const company = {
      subscriptionPlan: 'CUSTOM',
      maxSeats: 10,
      monthlyPricePkr: PLAN_CONFIG.STARTER.monthlyPricePkr,
    };

    Company.normalizeSaasEntitlements(company);

    expect(company.maxEmployees).toBe(10);
    expect(company.monthlyPricePkr).toBe(10 * CUSTOM_PRICE_PER_EMPLOYEE_PKR);
  });
});
