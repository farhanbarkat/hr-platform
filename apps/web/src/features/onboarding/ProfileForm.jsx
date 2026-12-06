// Shared "complete your employee profile" form used by invite activation and
// by the first-login profile gate. Field names mirror the API's
// validateEmployeeProfile() so server errors map straight onto inputs.
import { useState } from 'react';
import { maxDateOfBirth, mergeProfile } from './profileFormUtils.js';

/** Format digits as 12345-1234567-1 while typing (Pakistan CNIC). */
const formatCnic = (raw) => {
  const digits = String(raw).replace(/\D/g, '').slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
};

const inputClass = (hasError) =>
  `mt-1 w-full rounded border p-2 text-sm text-[#171717] outline-none focus:border-[#0070F3] ${
    hasError ? 'border-red-400 bg-red-50' : 'border-[#EBEBEB] bg-white'
  }`;

function Field({ label, error, required, children, hint }) {
  return (
    <label className="block text-xs font-semibold text-[#171717]">
      {label}
      {required && <span className="text-red-600"> *</span>}
      {children}
      {error ? (
        <span className="mt-1 block text-[11px] font-normal text-red-700">{error}</span>
      ) : hint ? (
        <span className="mt-1 block text-[11px] font-normal text-[#666666]">{hint}</span>
      ) : null}
    </label>
  );
}

function Section({ title, description, children }) {
  return (
    <fieldset className="space-y-3 rounded-lg border border-[#EBEBEB] p-4">
      <legend className="px-1 text-sm font-bold text-[#171717]">{title}</legend>
      {description && <p className="text-xs text-[#4D4D4D]">{description}</p>}
      {children}
    </fieldset>
  );
}

export default function ProfileForm({ value, onChange, errors = {}, country = 'PK' }) {
  const profile = mergeProfile(value);
  const isPk = String(country).toUpperCase() === 'PK';
  const set = (path, fieldValue) => {
    const [group, key] = path.split('.');
    if (key) onChange({ ...profile, [group]: { ...profile[group], [key]: fieldValue } });
    else onChange({ ...profile, [group]: fieldValue });
  };
  const bind = (path) => ({
    value: path.includes('.') ? profile[path.split('.')[0]][path.split('.')[1]] : profile[path],
    onChange: (event) => set(path, event.target.value),
    className: inputClass(!!errors[path]),
    'aria-invalid': !!errors[path],
  });
  const [maxDob] = useState(maxDateOfBirth);

  return (
    <div className="space-y-5">
      <Section title="Personal details">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="First name" required error={errors.firstName}>
            <input {...bind('firstName')} autoComplete="given-name" />
          </Field>
          <Field label="Last name" required error={errors.lastName}>
            <input {...bind('lastName')} autoComplete="family-name" />
          </Field>
          <Field label="Phone number" required error={errors.phone} hint="e.g. +92 300 1234567">
            <input {...bind('phone')} type="tel" autoComplete="tel" />
          </Field>
          <Field label="Date of birth" required error={errors.dateOfBirth}>
            <input {...bind('dateOfBirth')} type="date" max={maxDob} />
          </Field>
          <Field
            label={isPk ? 'CNIC' : 'National ID'}
            required
            error={errors.cnic}
            hint={isPk ? 'Format: 12345-1234567-1' : '5–20 letters, digits or dashes'}
          >
            <input
              {...bind('cnic')}
              inputMode={isPk ? 'numeric' : 'text'}
              onChange={(event) => set('cnic', isPk ? formatCnic(event.target.value) : event.target.value)}
              placeholder={isPk ? '12345-1234567-1' : ''}
            />
          </Field>
        </div>
      </Section>

      <Section title="Home address">
        <Field label="Street address" required error={errors['address.street']}>
          <input {...bind('address.street')} autoComplete="street-address" />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="City" required error={errors['address.city']}>
            <input {...bind('address.city')} autoComplete="address-level2" />
          </Field>
          <Field label="State / Province" error={errors['address.state']}>
            <input {...bind('address.state')} autoComplete="address-level1" />
          </Field>
          <Field label="Country" required error={errors['address.country']}>
            <input {...bind('address.country')} autoComplete="country-name" />
          </Field>
          <Field label="Postal code" error={errors['address.postalCode']}>
            <input {...bind('address.postalCode')} autoComplete="postal-code" />
          </Field>
        </div>
      </Section>

      <Section title="Emergency contact" description="Who should we call if something happens at work?">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name" required error={errors['emergencyContact.name']}>
            <input {...bind('emergencyContact.name')} />
          </Field>
          <Field label="Relationship" required error={errors['emergencyContact.relationship']}>
            <input {...bind('emergencyContact.relationship')} placeholder="e.g. Spouse" />
          </Field>
          <Field label="Phone" required error={errors['emergencyContact.phone']}>
            <input {...bind('emergencyContact.phone')} type="tel" />
          </Field>
        </div>
      </Section>

      <Section title="Salary payment details" description="Used by payroll to pay your salary. Only HR and admins can see this.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Bank name" required error={errors['bankDetails.bankName']}>
            <input {...bind('bankDetails.bankName')} />
          </Field>
          <Field label="Account title" required error={errors['bankDetails.accountTitle']}>
            <input {...bind('bankDetails.accountTitle')} />
          </Field>
          <Field label="Account number" required error={errors['bankDetails.accountNumber']}>
            <input {...bind('bankDetails.accountNumber')} inputMode="numeric" />
          </Field>
          <Field label="IBAN" error={errors['bankDetails.iban']} hint="Optional">
            <input
              {...bind('bankDetails.iban')}
              onChange={(event) => set('bankDetails.iban', event.target.value.toUpperCase())}
              placeholder={isPk ? 'PK36SCBL0000001123456702' : ''}
            />
          </Field>
        </div>
      </Section>
    </div>
  );
}
