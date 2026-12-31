import { AuditLog } from '../models/auditLog.model.js';

export function actorIdOf(actor) {
  return actor?._id || actor?.id || actor || null;
}

export function auditDetails({ actor, reason = '', extra = {} } = {}) {
  const byUserId = actorIdOf(actor);
  return {
    ...extra,
    byUserId,
    at: new Date(),
    reason: String(reason || extra.reason || '').trim(),
  };
}

export async function writeAuditLog({
  companyId,
  actor,
  action,
  targetResource,
  targetId,
  reason = '',
  details = {},
  session = null,
} = {}) {
  const byUserId = actorIdOf(actor);
  if (!byUserId) return null;
  const payload = {
    companyId,
    performedBy: byUserId,
    action,
    targetResource,
    targetId,
    details: auditDetails({ actor, reason, extra: details }),
  };
  if (session) {
    const [created] = await AuditLog.create([payload], { session });
    return created;
  }
  return AuditLog.create(payload);
}
