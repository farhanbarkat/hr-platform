import { ApiError } from '../utils/ApiError.js';
import { systemConfig } from '../services/systemConfig.service.js';
import { Company } from '../models/company.model.js';
import { expireCompanyTrialIfNeeded } from '../services/trialExpiry.service.js';

export const requireModule = (moduleKey) => {
  return async (req, res, next) => {
    try {
      if (req.user?.role === 'SUPER_ADMIN') return next();

      const company = req.company?.subscriptionStatus
        ? req.company
        : await Company.findById(req.user.companyId).select(
            'subscriptionStatus enabledModules subscriptionPlan trialEndsAt'
          );

      if (!company) throw new ApiError(404, 'Company subscription record not found.');
      await expireCompanyTrialIfNeeded(company);
      if (company.subscriptionStatus === 'SUSPENDED') {
        throw new ApiError(403, 'This company subscription is suspended. Ask the Company Admin to contact billing, then try again.');
      }
      if (!Array.isArray(company.enabledModules) || !company.enabledModules.includes(moduleKey)) {
        const labels = {
          CORE_HR: 'People',
          ATTENDANCE: 'Attendance',
          LEAVES: 'Leave',
          PAYROLL: 'Payroll',
          LOANS_ADVANCES: 'Loans and advances',
          EXPENSES: 'Expenses',
          EVENTS: 'Calendar',
          HELPDESK: 'Helpdesk',
          TASKS: 'Tasks',
          SHIFTS_ROSTER: 'Shifts',
          REPORTS: 'Reports',
        };
        const label = labels[moduleKey] || moduleKey;
        throw new ApiError(
          403,
          `${label} is not included in your current ${company.subscriptionPlan || 'STARTER'} plan. Ask the Company Admin to upgrade if you need it.`
        );
      }
      next();
    } catch (error) {
      next(error);
    }
  };
};

/**
 * Enterprise Entitlement Gate Middleware
 * Verifies if the current tenant's subscription tier allows access to the requested module.
 * 
 * @param {string} featureKey - The unique module key from matrix (e.g. 'mod_sched_swap', 'mod_payroll_loans')
 */
export const requireEntitlement = (featureKey) => {
  return async (req, res, next) => {
    try {
      // 1. Super Admin hamesha bypass karega (Root Access)
      if (req.user?.role === 'SUPER_ADMIN') {
        return next();
      }

      // 2. Tenant Subscription Plan get karein
      // (yeh value tenantMiddleware se req.tenant ya req.company mein aati hai)
      const tenantTier =
        req.tenant?.subscriptionPlan ||
        req.tenant?.plan ||
        req.tenant?.tier ||
        'Starter';

      // 3. Centralized SystemConfig Service se live check evaluate karein
      const isAllowed = await systemConfig.canTenantAccessFeature(tenantTier, featureKey);

      // 4. Access Denied if tier matrix locks this feature
      if (!isAllowed) {
        throw new ApiError(
          403,
          `Upgrade Required: The feature [${featureKey}] is not enabled for your [${tenantTier}] subscription tier.`
        );
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};