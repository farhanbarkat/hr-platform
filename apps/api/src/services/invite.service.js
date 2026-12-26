import crypto from 'node:crypto';
import { User } from '../models/user.model.js';
import { Company } from '../models/company.model.js';
import { Employee } from '../models/employee.model.js';
import { ApiError } from '../utils/ApiError.js';
import {
  applyProfileToEmployee,
  profileFormValues,
  validateEmployeeProfile,
} from '../utils/profileValidation.js';
import { ensureEmployeeForUser, STAFF_ROLES } from './teamMember.service.js';
import { displayLogoUrl } from './companyBrand.service.js';
import { sendEmail as dispatchEmail } from '../utils/sendEmail.js';
import { employeeInviteEmail, frontendUrl } from '../utils/emailTemplates.js';

const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

const createToken = () => crypto.randomBytes(32).toString('hex');
const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');

export async function issueInvite(user, { invitedBy, sendEmail = true } = {}) {
  const token = createToken();
  user.password = null;
  user.status = 'invited';
  user.inviteTokenHash = hash(token);
  user.inviteExpiresAt = new Date(Date.now() + INVITE_TTL_MS);
  user.invitedBy = invitedBy || user.invitedBy;
  user.invitedAt = new Date();
  await user.save();

  const link = frontendUrl(`/accept-invite?token=${token}`);
  let emailSent = false;
  if (sendEmail) {
    const company = user.companyId
      ? await Company.findById(user.companyId).select('name').lean()
      : null;
    const result = await dispatchEmail({
      to: user.email,
      ...employeeInviteEmail({
        firstName: user.firstName,
        companyName: company?.name,
        email: user.email,
        inviteLink: link,
        expiresAt: user.inviteExpiresAt,
      }),
    });
    emailSent = result.success;
  }
  return { link, expiresAt: user.inviteExpiresAt, emailSent };
}

const findInvitedUser = (token) => {
  if (!token || typeof token !== 'string') return null;
  return User.findOne({
    inviteTokenHash: hash(token),
    inviteExpiresAt: { $gt: new Date() },
    status: 'invited',
  }).select('+inviteTokenHash +inviteExpiresAt +password');
};

/**
 * Details shown on the activation screen for a valid invite token, including
 * whatever HR already filled in so the member only completes the rest.
 */
export async function getInviteDetails(token) {
  const user = await findInvitedUser(token);
  if (!user) throw new ApiError(400, 'This invite link is invalid or has expired. Ask your company admin to resend it.');

  const [company, employee] = await Promise.all([
    Company.findById(user.companyId).select('name country logo updatedAt').lean(),
    Employee.findOne({ companyId: user.companyId, $or: [{ userId: user._id }, { email: user.email }] })
      .populate('departmentId', 'name')
      .lean(),
  ]);

  return {
    email: user.email,
    role: user.role,
    expiresAt: user.inviteExpiresAt,
    company: {
      _id: company?._id || null,
      name: company?.name || '',
      country: company?.country || 'PK',
      logo: company ? displayLogoUrl(company) : '',
    },
    job: {
      designation: employee?.designation || '',
      department: employee?.departmentId?.name || '',
      employeeCode: employee?.employeeId || '',
    },
    profile: profileFormValues(employee, user),
  };
}

/**
 * Activate an invited account: validates the member's required profile,
 * saves it to their linked Employee record, sets the password and marks the
 * account active. Nothing is changed if validation fails.
 */
export async function acceptInvite(token, password, profileInput) {
  if (!token || typeof password !== 'string' || password.length < 10) {
    throw new ApiError(400, 'A valid invite token and password of at least 10 characters are required.', [
      { field: 'password', message: 'Password must be at least 10 characters.' },
    ]);
  }
  const user = await findInvitedUser(token);
  if (!user) throw new ApiError(400, 'This invite link is invalid or has expired. Ask your company admin to resend it.');

  const company = await Company.findById(user.companyId).select('country').lean();
  const needsEmployee = STAFF_ROLES.includes(user.role);
  let profile = null;
  if (needsEmployee) {
    profile = validateEmployeeProfile(profileInput || {}, { country: company?.country || 'PK' });
  }

  if (needsEmployee) {
    const employee = await ensureEmployeeForUser(user);
    applyProfileToEmployee(employee, profile);
    try {
      await employee.save();
    } catch (error) {
      if (error?.code === 11000 && error?.keyPattern?.cnic) {
        throw new ApiError(409, 'This CNIC is already registered to another employee in your company.', [
          { field: 'cnic', message: 'This CNIC is already registered in your company.' },
        ]);
      }
      throw error;
    }
    user.firstName = profile.firstName;
    user.lastName = profile.lastName;
  }

  user.password = password;
  user.status = 'active';
  user.inviteTokenHash = null;
  user.inviteExpiresAt = null;
  await user.save();
  return user;
}
