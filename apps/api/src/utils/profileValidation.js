import { ApiError } from './ApiError.js';

const PHONE_RE = /^\+?[0-9][0-9\s-]{6,17}$/;
const PK_CNIC_RE = /^(\d{5})-?(\d{7})-?(\d)$/;
const GENERIC_ID_RE = /^[A-Za-z0-9-]{5,20}$/;
const ACCOUNT_NUMBER_RE = /^[0-9A-Za-z-]{6,34}$/;
const PK_IBAN_RE = /^PK\d{2}[A-Z]{4}[0-9A-Z]{16}$/;
const IBAN_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/;

const text = (value, max = 120) => String(value ?? '').trim().slice(0, max);

/**
 * Validate and normalise the details an invited member must provide before
 * their account is activated. Throws ApiError(400) with per-field `errors`
 * ([{ field, message }]) so the form can highlight each problem.
 *
 * @param {object} input  Raw profile from the request body.
 * @param {object} opts   { country } – company country code; 'PK' enforces CNIC format.
 */
export function validateEmployeeProfile(input = {}, { country = 'PK' } = {}) {
  const errors = [];
  const fail = (field, message) => errors.push({ field, message });

  const firstName = text(input.firstName, 50);
  const lastName = text(input.lastName, 50);
  if (!firstName) fail('firstName', 'First name is required.');
  if (!lastName) fail('lastName', 'Last name is required.');

  const phone = text(input.phone, 20);
  if (!PHONE_RE.test(phone)) fail('phone', 'Enter a valid phone number, e.g. +92 300 1234567.');

  let cnic = text(input.cnic, 20);
  if (String(country).toUpperCase() === 'PK') {
    const match = cnic.replace(/\s/g, '').match(PK_CNIC_RE);
    if (match) cnic = `${match[1]}-${match[2]}-${match[3]}`;
    else fail('cnic', 'CNIC must be 13 digits in the format 12345-1234567-1.');
  } else if (!GENERIC_ID_RE.test(cnic)) {
    fail('cnic', 'National ID must be 5–20 letters, digits or dashes.');
  }

  const dob = input.dateOfBirth ? new Date(input.dateOfBirth) : null;
  if (!dob || Number.isNaN(dob.getTime())) {
    fail('dateOfBirth', 'Date of birth is required.');
  } else {
    const ageYears = (Date.now() - dob.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
    if (ageYears < 16 || ageYears > 100) fail('dateOfBirth', 'Date of birth must be for an age between 16 and 100.');
  }

  const address = {
    street: text(input.address?.street, 200),
    city: text(input.address?.city, 80),
    state: text(input.address?.state, 80),
    country: text(input.address?.country, 80),
    postalCode: text(input.address?.postalCode, 12),
  };
  if (!address.street) fail('address.street', 'Street address is required.');
  if (!address.city) fail('address.city', 'City is required.');
  if (!address.country) fail('address.country', 'Country is required.');

  const emergencyContact = {
    name: text(input.emergencyContact?.name, 80),
    relationship: text(input.emergencyContact?.relationship, 40),
    phone: text(input.emergencyContact?.phone, 20),
  };
  if (!emergencyContact.name) fail('emergencyContact.name', 'Emergency contact name is required.');
  if (!emergencyContact.relationship) fail('emergencyContact.relationship', 'Relationship is required.');
  if (!PHONE_RE.test(emergencyContact.phone)) fail('emergencyContact.phone', 'Enter a valid emergency contact phone number.');

  const bankDetails = {
    bankName: text(input.bankDetails?.bankName, 80),
    accountTitle: text(input.bankDetails?.accountTitle, 80),
    accountNumber: text(input.bankDetails?.accountNumber, 34).replace(/\s/g, ''),
    iban: text(input.bankDetails?.iban, 40).replace(/\s/g, '').toUpperCase(),
  };
  if (!bankDetails.bankName) fail('bankDetails.bankName', 'Bank name is required.');
  if (!bankDetails.accountTitle) fail('bankDetails.accountTitle', 'Account title is required.');
  if (!ACCOUNT_NUMBER_RE.test(bankDetails.accountNumber)) {
    fail('bankDetails.accountNumber', 'Account number must be 6–34 letters or digits.');
  }
  if (bankDetails.iban) {
    const ibanRe = String(country).toUpperCase() === 'PK' ? PK_IBAN_RE : IBAN_RE;
    if (!ibanRe.test(bankDetails.iban)) fail('bankDetails.iban', 'Enter a valid IBAN (e.g. PK36SCBL0000001123456702).');
  }

  if (errors.length) {
    throw new ApiError(400, 'Please fix the highlighted fields.', errors);
  }

  return {
    firstName,
    lastName,
    phone,
    cnic,
    dateOfBirth: dob,
    address,
    emergencyContact,
    bankDetails: { ...bankDetails, iban: bankDetails.iban || undefined },
  };
}

/** Apply a validated profile to an Employee document (does not save). */
export function applyProfileToEmployee(employee, profile) {
  employee.firstName = profile.firstName;
  employee.lastName = profile.lastName;
  employee.phone = profile.phone;
  employee.cnic = profile.cnic;
  employee.dateOfBirth = profile.dateOfBirth;
  employee.address = profile.address;
  employee.emergencyContact = profile.emergencyContact;
  employee.bankDetails = profile.bankDetails;
  employee.isProfileComplete = true;
  employee.profileCompletedAt = new Date();
  return employee;
}

/** Shape used to prefill the profile form. */
export function profileFormValues(employee, user) {
  return {
    firstName: employee?.firstName || user?.firstName || '',
    lastName: employee?.lastName || user?.lastName || '',
    phone: employee?.phone || '',
    cnic: employee?.cnic || '',
    dateOfBirth: employee?.dateOfBirth ? new Date(employee.dateOfBirth).toISOString().slice(0, 10) : '',
    address: {
      street: employee?.address?.street || '',
      city: employee?.address?.city || '',
      state: employee?.address?.state || '',
      country: employee?.address?.country || '',
      postalCode: employee?.address?.postalCode || '',
    },
    emergencyContact: {
      name: employee?.emergencyContact?.name || '',
      relationship: employee?.emergencyContact?.relationship || '',
      phone: employee?.emergencyContact?.phone || '',
    },
    bankDetails: {
      bankName: employee?.bankDetails?.bankName || '',
      accountTitle: employee?.bankDetails?.accountTitle || '',
      accountNumber: employee?.bankDetails?.accountNumber || '',
      iban: employee?.bankDetails?.iban || '',
    },
  };
}
