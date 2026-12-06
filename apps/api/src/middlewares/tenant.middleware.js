import mongoose from 'mongoose';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { systemConfig } from '../services/systemConfig.service.js';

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
    throw new ApiError(403, 'Access Denied: Tenant impersonation is restricted.');
  }

  const resolvedCompanyId = impersonatedCompanyId || req.user.companyId;

  if (!resolvedCompanyId) {
    throw new ApiError(403, 'Access Denied: Missing tenant context.');
  }

  // Validate ObjectId format
  if (!mongoose.Types.ObjectId.isValid(resolvedCompanyId)) {
    throw new ApiError(400, 'Invalid company context ID format.');
  }

  // Entitlements and activation state must reflect the latest Super Admin update.
  const company = await Company.findById(resolvedCompanyId).lean();

  if (!company || company.isActive === false) {
    throw new ApiError(404, 'Invalid or deactivated company context.');
  }

  Company.normalizeSaasEntitlements(company);

  req.tenant = company;
  req.company = company;
  req.companyId = new mongoose.Types.ObjectId(resolvedCompanyId);

  next();
});