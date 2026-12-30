import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  POLICY_PRESETS,
  applyPresetToCompany,
  ensureCompanyPolicy,
  updateActivePolicy,
} from '../services/companyPolicy.service.js';

const companyIdOf = (req) => req.companyId || req.user?.companyId;
const actorId = (req) => req.user?._id || req.user?.id;
const roleOf = (req) => String(req.user?.role || '').toUpperCase();
const canEditPolicy = (req) => ['COMPANY_ADMIN', 'ADMIN', 'SUPER_ADMIN'].includes(roleOf(req));

export const getCompanyPolicy = asyncHandler(async (req, res) => {
  const companyId = companyIdOf(req);
  if (!companyId) throw new ApiError(403, 'Tenant context missing.');
  const policy = await ensureCompanyPolicy(companyId, { createdBy: actorId(req) });
  return res.status(200).json(new ApiResponse(200, {
    policy,
    canEdit: canEditPolicy(req),
    presets: POLICY_PRESETS,
  }, 'Company policy retrieved.'));
});

export const updateCompanyPolicy = asyncHandler(async (req, res) => {
  if (!canEditPolicy(req)) throw new ApiError(403, 'Only a Company Admin can change payroll and attendance policy.');
  const companyId = companyIdOf(req);
  const policy = await updateActivePolicy(companyId, req.body || {}, actorId(req));
  return res.status(200).json(new ApiResponse(200, { policy, canEdit: true }, 'Company policy saved. Changes apply to future payroll runs.'));
});

export const applyCompanyPolicyPreset = asyncHandler(async (req, res) => {
  if (!canEditPolicy(req)) throw new ApiError(403, 'Only a Company Admin can apply a policy preset.');
  const preset = String(req.body?.preset || '').toUpperCase();
  if (!POLICY_PRESETS.includes(preset)) throw new ApiError(400, 'Choose IT_AGENCY, RETAIL_CHAIN, FACTORY_SHIFT, or CUSTOM.');
  const policy = await applyPresetToCompany(companyIdOf(req), preset, actorId(req));
  return res.status(200).json(new ApiResponse(200, { policy, canEdit: true }, 'Policy preset applied. You can still edit every field.'));
});
