/**
 * OpsDeck 2FA policy (single production build — no separate review APK):
 * - SUPER_ADMIN / COMPANY_ADMIN / HR: always mandatory (unless company.isDemoCompany)
 * - EMPLOYEE / MANAGER / HELPDESK: only when company.settings.requireStaffTwoFactor === true
 * - Demo companies (isDemoCompany): all accounts are 2FA-exempt at login
 * - Users who already enrolled still challenged only when policy requires 2FA
 */

export const ALWAYS_MANDATORY_2FA_ROLES = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR'];
export const STAFF_OPTIONAL_2FA_ROLES = ['EMPLOYEE', 'MANAGER', 'HELPDESK'];

export function isDemoCompany(company) {
  return Boolean(company?.isDemoCompany);
}

export function staffTwoFactorRequiredByCompany(company) {
  return Boolean(company?.settings?.requireStaffTwoFactor);
}

/**
 * @returns {{ requireChallenge: boolean, requireEnrollment: boolean, reason: string }}
 */
export function evaluateTwoFactorRequirement({ user, company }) {
  if (!user) {
    return { requireChallenge: false, requireEnrollment: false, reason: 'NO_USER' };
  }

  if (isDemoCompany(company)) {
    return { requireChallenge: false, requireEnrollment: false, reason: 'DEMO_COMPANY_EXEMPT' };
  }

  const role = String(user.role || '').toUpperCase();
  const enrolled = Boolean(user.isTwoFactorEnabled && user.twoFactorSecret);

  if (ALWAYS_MANDATORY_2FA_ROLES.includes(role)) {
    return {
      requireChallenge: true,
      requireEnrollment: !enrolled,
      reason: 'ROLE_MANDATORY',
    };
  }

  if (STAFF_OPTIONAL_2FA_ROLES.includes(role) || role) {
    if (staffTwoFactorRequiredByCompany(company)) {
      return {
        requireChallenge: true,
        requireEnrollment: !enrolled,
        reason: 'COMPANY_STAFF_POLICY',
      };
    }
    // Optional: if already enrolled, still challenge (user opted in).
    if (enrolled) {
      return {
        requireChallenge: true,
        requireEnrollment: false,
        reason: 'USER_ENROLLED',
      };
    }
    return { requireChallenge: false, requireEnrollment: false, reason: 'STAFF_OPTIONAL_OFF' };
  }

  return { requireChallenge: false, requireEnrollment: false, reason: 'DEFAULT_OFF' };
}
