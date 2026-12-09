/**
 * When a company trial end date has passed, move subscriptionStatus to SUSPENDED
 * so Super Admin Tenant Management and tenant gates reflect the same state.
 */
export function applyExpiredTrialStatus(company) {
  if (!company) return { expired: false, company };

  const status = String(company.subscriptionStatus || '').toUpperCase();
  if (status !== 'TRIAL' || !company.trialEndsAt) {
    return { expired: false, company };
  }

  const endsAt = new Date(company.trialEndsAt);
  if (Number.isNaN(endsAt.getTime()) || endsAt.getTime() > Date.now()) {
    return { expired: false, company };
  }

  company.subscriptionStatus = 'SUSPENDED';
  if (typeof company.markModified === 'function') {
    company.markModified('subscriptionStatus');
  }

  return { expired: true, company };
}

export async function expireCompanyTrialIfNeeded(companyDoc) {
  const { expired, company } = applyExpiredTrialStatus(companyDoc);
  if (expired && company && typeof company.save === 'function') {
    await company.save();
  }
  return { expired, company };
}
