import { User } from '../models/user.model.js';

export const COMPANY_OWNER_ROLES = ['COMPANY_ADMIN', 'ADMIN'];

export async function companyOwnerUserIds(companyId) {
  if (!companyId) return [];
  return User.find({
    companyId,
    role: { $in: COMPANY_OWNER_ROLES },
  }).distinct('_id');
}

/** Keep company owners out of employee lists, reports, and people pickers. */
export async function excludeCompanyOwners(query, companyId) {
  const ownerIds = await companyOwnerUserIds(companyId);
  if (!ownerIds.length) return query;
  if (!query.$and) query.$and = [];
  query.$and.push({
    $or: [
      { userId: { $exists: false } },
      { userId: null },
      { userId: { $nin: ownerIds } },
    ],
  });
  return query;
}

export function isCompanyOwnerRole(role) {
  return COMPANY_OWNER_ROLES.includes(String(role || '').toUpperCase());
}
