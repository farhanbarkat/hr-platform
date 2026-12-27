import mongoose from 'mongoose';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { systemConfig } from '../services/systemConfig.service.js';
import { expireCompanyTrialIfNeeded } from '../services/trialExpiry.service.js';

/**
 * Tenant Resolution Middleware with Centralized Maintenance Gate & Redis Caching
 */
export const tenantMiddleware = asyncHandler(async (req, res, next) => {
  // Pass unauthenticated or public routes
  if (!req.user) {
    return next();
  }

  // 1. GLOBAL MAINTENANCE MODE GUARD (Super Admin always bypasses)
  if (req.user.role !== 'SUPER_ADMIN') {
    const maintenance = await systemConfig.isMaintenanceActive();

    if (maintenance.enabled) {
      throw new ApiError(503, maintenance.notice);
    }
  }

  // 2. Only Super Admins may select a tenant explicitly for impersonation.
  const impersonatedCompanyId = req.headers['x-impersonated-company-id'];
  if (impersonatedCompanyId && req.user.role !== 'SUPER_ADMIN') {
    throw new ApiError(403, 'Only a Super Admin can open another company workspace.');
  }

  const resolvedCompanyId = impersonatedCompanyId || req.user.companyId;

  if (!resolvedCompanyId) {
    throw new ApiError(403, 'Your account is not linked to a company workspace. Sign in again or ask the Company Admin.');
  }

  // Validate ObjectId format
  if (!mongoose.Types.ObjectId.isValid(resolvedCompanyId)) {
    throw new ApiError(400, 'This company workspace could not be opened. Sign in again.');
  }

  // Entitlements and activation state must reflect the latest Super Admin update.
  const company = await Company.findById(resolvedCompanyId).lean();

  if (!company || company.isActive === false) {
    throw new ApiError(404, 'This company workspace is closed or could not be found. Ask the Company Admin for help.');
  }

  Company.normalizeSaasEntitlements(company);
  await expireCompanyTrialIfNeeded(company);
  if (req.user.role !== 'SUPER_ADMIN' && company.subscriptionStatus === 'SUSPENDED') {
    throw new ApiError(403, 'This company subscription is suspended. Ask the Company Admin to contact billing, then try again.');
  }

  req.tenant = company;
  req.company = company;
  req.companyId = new mongoose.Types.ObjectId(resolvedCompanyId);

  next();
});