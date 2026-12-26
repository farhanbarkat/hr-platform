import { jest } from '@jest/globals';
import { MODULE_KEYS, PLAN_CONFIG } from '../constants/modules.js';

const systemConfig = {
  setSetting: jest.fn(),
};

const PlatformSetting = {
  findOne: jest.fn(),
};

PlatformSetting.findOne.mockReturnValue({
  lean: jest.fn().mockResolvedValue(null),
});

jest.unstable_mockModule('../src/services/systemConfig.service.js', () => ({ systemConfig }));
jest.unstable_mockModule('../src/models/platformSetting.model.js', () => ({ PlatformSetting }));

const {
  getSaasPlanCatalog,
  matchesCanonicalPlanEntitlements,
  saveSaasPlan,
} = await import('./saasPlanCatalog.service.js');

describe('SaaS plan catalog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    PlatformSetting.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(null),
    });
  });

  it('returns the three canonical defaults as detached configuration', async () => {
    const catalog = await getSaasPlanCatalog();
    catalog.STARTER.enabledModules.push('NOT_A_MODULE');

    expect(Object.keys(catalog)).toEqual(['STARTER', 'BUSINESS_PRO', 'ENTERPRISE']);
    expect(PLAN_CONFIG.STARTER.enabledModules).not.toContain('NOT_A_MODULE');
    expect(catalog.STARTER.enabledModules).toEqual(expect.arrayContaining([...MODULE_KEYS]));
    expect(catalog.STARTER.pricePerEmployeePkr).toBe(250);
    expect(catalog.ENTERPRISE.maxEmployees).toBe(100);
  });

  it('reads the persisted catalog so updated defaults are returned immediately', async () => {
    PlatformSetting.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        value: {
          ...PLAN_CONFIG,
          BUSINESS_PRO: {
            maxEmployees: 210,
            monthlyPricePkr: 42000,
            pricePerEmployeePkr: 200,
            enabledModules: ['CORE_HR', 'PAYROLL'],
          },
        },
      }),
    });

    const catalog = await getSaasPlanCatalog();

    expect(catalog.BUSINESS_PRO).toEqual({
      maxEmployees: 210,
      monthlyPricePkr: 42000,
      pricePerEmployeePkr: 200,
      enabledModules: [...MODULE_KEYS],
    });
  });

  it('migrates persisted legacy default tiers to the current seat and price values', async () => {
    PlatformSetting.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        value: {
          STARTER: { maxEmployees: 25, monthlyPricePkr: 12000, enabledModules: [...PLAN_CONFIG.STARTER.enabledModules] },
          BUSINESS_PRO: { maxEmployees: 150, monthlyPricePkr: 35000, enabledModules: [...PLAN_CONFIG.BUSINESS_PRO.enabledModules] },
          ENTERPRISE: { maxEmployees: 1000, monthlyPricePkr: 85000, enabledModules: [...PLAN_CONFIG.ENTERPRISE.enabledModules] },
        },
      }),
    });

    const catalog = await getSaasPlanCatalog();

    expect(catalog.STARTER.maxEmployees).toBe(25);
    expect(catalog.STARTER.monthlyPricePkr).toBe(6250);
    expect(catalog.STARTER.pricePerEmployeePkr).toBe(250);
    expect(catalog.BUSINESS_PRO.maxEmployees).toBe(50);
    expect(catalog.BUSINESS_PRO.monthlyPricePkr).toBe(10500);
    expect(catalog.ENTERPRISE.maxEmployees).toBe(100);
    expect(catalog.ENTERPRISE.monthlyPricePkr).toBe(18000);
  });

  it('migrates the previous public catalog prices but keeps custom edits', async () => {
    PlatformSetting.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        value: {
          STARTER: { maxEmployees: 25, monthlyPricePkr: 7000, enabledModules: [...PLAN_CONFIG.STARTER.enabledModules] },
          BUSINESS_PRO: { maxEmployees: 50, monthlyPricePkr: 15000, enabledModules: [...PLAN_CONFIG.BUSINESS_PRO.enabledModules] },
          ENTERPRISE: { maxEmployees: 200, monthlyPricePkr: 60000, enabledModules: [...PLAN_CONFIG.ENTERPRISE.enabledModules] },
        },
      }),
    });

    const catalog = await getSaasPlanCatalog();

    expect(catalog.STARTER.monthlyPricePkr).toBe(6250);
    expect(catalog.BUSINESS_PRO.monthlyPricePkr).toBe(10500);
    expect(catalog.ENTERPRISE.monthlyPricePkr).toBe(18000);
    expect(catalog.ENTERPRISE.maxEmployees).toBe(100);
  });

  it('distinguishes a tenant-specific seat override from the canonical plan', () => {
    const starter = {
      maxEmployees: 25,
      monthlyPricePkr: 6250,
      enabledModules: [...PLAN_CONFIG.STARTER.enabledModules],
    };

    expect(matchesCanonicalPlanEntitlements(starter, starter)).toBe(true);
    expect(matchesCanonicalPlanEntitlements({
      ...starter,
      enabledModules: ['CORE_HR', 'ATTENDANCE', 'LEAVES', 'EVENTS'],
    }, PLAN_CONFIG.STARTER)).toBe(false);
    expect(matchesCanonicalPlanEntitlements({
      ...starter,
      maxEmployees: 10,
    }, starter)).toBe(false);
  });

  it('persists edited tier limits, prices, and module sets in the shared catalog', async () => {
    const catalog = await saveSaasPlan('BUSINESS_PRO', {
      maxEmployees: 210,
      monthlyPricePkr: 42000,
      enabledModules: ['CORE_HR', 'PAYROLL', 'PAYROLL'],
    });

    expect(catalog.BUSINESS_PRO).toEqual({
      maxEmployees: 210,
      monthlyPricePkr: 42000,
      pricePerEmployeePkr: PLAN_CONFIG.BUSINESS_PRO.pricePerEmployeePkr,
      enabledModules: [...MODULE_KEYS],
    });
    expect(systemConfig.setSetting).toHaveBeenCalledWith(
      'saasPlanCatalog',
      catalog,
      'Editable defaults for the three canonical SaaS subscription plans.',
      false
    );
  });
});
