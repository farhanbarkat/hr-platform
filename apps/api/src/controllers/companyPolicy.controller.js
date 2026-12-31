import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  POLICY_PRESETS,
  applyPresetToCompany,
  ensureCompanyPolicy,
  updateActivePolicy,
} from '../services/companyPolicy.service.js';
import { writeAuditLog } from '../services/auditMeta.service.js';

const companyIdOf = (req) => {
  const tenantId = req.companyId || req.user?.companyId;
  const bodyCompanyId = req.body?.companyId;
  if (bodyCompanyId && String(bodyCompanyId) !== String(tenantId) && String(req.user?.role || '').toUpperCase() !== 'SUPER_ADMIN') {
    throw new ApiError(403, 'Policy changes can only be saved for your own company.');
  }
  return tenantId;
};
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
  await writeAuditLog({
    companyId,
    actor: req.user,
    action: 'COMPANY_POLICY_UPDATED',
    targetResource: 'CompanyPolicy',
    targetId: policy._id,
    reason: req.body?.reason || 'Company policy saved',
    details: { version: policy.version, preset: policy.preset },
  });
  return res.status(200).json(new ApiResponse(200, { policy, canEdit: true }, 'Company policy saved. Changes apply to future payroll runs.'));
});

export const applyCompanyPolicyPreset = asyncHandler(async (req, res) => {
  if (!canEditPolicy(req)) throw new ApiError(403, 'Only a Company Admin can apply a policy preset.');
  const preset = String(req.body?.preset || '').toUpperCase();
  if (!POLICY_PRESETS.includes(preset)) throw new ApiError(400, 'Choose IT_AGENCY, RETAIL_CHAIN, FACTORY_SHIFT, or CUSTOM.');
  const companyId = companyIdOf(req);
  const policy = await applyPresetToCompany(companyId, preset, actorId(req));
  await writeAuditLog({
    companyId,
    actor: req.user,
    action: 'COMPANY_POLICY_PRESET_APPLIED',
    targetResource: 'CompanyPolicy',
    targetId: policy._id,
    reason: req.body?.reason || `Applied ${preset} preset`,
    details: { version: policy.version, preset },
  });
  return res.status(200).json(new ApiResponse(200, { policy, canEdit: true }, 'Policy preset applied. You can still edit every field.'));
});
