import { forwardRef, useImperativeHandle, useState } from 'react';
import { apiClient } from '../../../lib/apiClient.js';
import { isValidPkCnic, normalizePkCnic } from './cnicUtils.js';

const HireStepIdentity = forwardRef(function HireStepIdentity(
  { value, onChange, disabled = false, mode = 'hire', allowEmailEdit = false },
  ref
) {
  const [localError, setLocalError] = useState('');
  const isEdit = mode === 'edit';
  const emailLocked = isEdit && !allowEmailEdit;

  const setField = (field, next) => onChange({ ...value, [field]: next });

  useImperativeHandle(ref, () => ({
    async validate() {
      setLocalError('');
      if (!value.firstName?.trim() || !value.lastName?.trim()) {
        setLocalError('First and last name are required.');
        return false;
      }
      if (!value.email?.trim()) {
        setLocalError('Work email is required.');
        return false;
      }
      if (!isValidPkCnic(value.cnic)) {
        setLocalError('CNIC must be 13 digits in the format 12345-1234567-1.');
        return false;
      }
      if (!value.dateOfJoining) {
        setLocalError('Joining date is required.');
        return false;
      }

      const normalized = normalizePkCnic(value.cnic);
      onChange({ ...value, cnic: normalized });

      if (isEdit) return true;

      try {
        const res = await apiClient.get('/employees/availability', {
          params: { email: value.email.trim().toLowerCase(), cnic: normalized },
        });
        const data = res.data?.data || {};
        if (data.emailAvailable === false) {
          setLocalError('This email is already used in your company.');
          return false;
        }
        if (data.cnicAvailable === false) {
          setLocalError(data.cnicMessage || 'This CNIC is already used in your company.');
          return false;
        }
        return true;
      } catch (err) {
        setLocalError(err.response?.data?.message || 'Email or CNIC could not be checked. Try again.');
        return false;
      }
    },
  }));

  return (
    <div className="space-y-3.5 text-xs font-sans">
      {localError ? (
        <div className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 font-mono text-[#EE0000]">
          {localError}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">First name *</span>
          <input
            disabled={disabled}
            value={value.firstName}
            onChange={(e) => setField('firstName', e.target.value)}
            className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC]/40 px-3 py-1.5 outline-none focus:border-[#1570EF]"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Last name *</span>
          <input
            disabled={disabled}
            value={value.lastName}
            onChange={(e) => setField('lastName', e.target.value)}
            className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC]/40 px-3 py-1.5 outline-none focus:border-[#1570EF]"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Work email *</span>
          <input
            type="email"
            disabled={disabled || emailLocked}
            value={value.email}
            onChange={(e) => setField('email', e.target.value)}
            className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC]/40 px-3 py-1.5 font-mono outline-none focus:border-[#1570EF] disabled:bg-[#F2F4F7]"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">CNIC *</span>
          <input
            disabled={disabled}
            placeholder="35201-1234567-1"
            value={value.cnic}
            onChange={(e) => setField('cnic', e.target.value)}
            className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC]/40 px-3 py-1.5 font-mono outline-none focus:border-[#1570EF] disabled:bg-[#F2F4F7]"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Phone</span>
          <input
            disabled={disabled}
            value={value.phone}
            onChange={(e) => setField('phone', e.target.value)}
            className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC]/40 px-3 py-1.5 font-mono outline-none focus:border-[#1570EF]"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Joining date *</span>
          <input
            type="date"
            disabled={disabled}
            value={value.dateOfJoining}
            onChange={(e) => setField('dateOfJoining', e.target.value)}
            className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC]/40 px-3 py-1.5 font-mono outline-none focus:border-[#1570EF] disabled:bg-[#F2F4F7]"
          />
        </label>
      </div>

      <label className="block">
        <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Employee code</span>
        <input
          disabled={disabled}
          value={value.employeeId}
          onChange={(e) => setField('employeeId', e.target.value)}
          className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC]/40 px-3 py-1.5 font-mono outline-none focus:border-[#1570EF] disabled:bg-[#F2F4F7]"
        />
      </label>
      {isEdit ? (
        <p className="text-[10px] text-[#475467]">
          {allowEmailEdit
            ? 'Email can be updated while the invite is still pending. Name, CNIC, phone, joining date and employee code can be corrected here.'
            : 'Email stays locked after the invite is accepted. Name, CNIC, phone, joining date and employee code can still be edited.'}
        </p>
      ) : null}
    </div>
  );
});

export default HireStepIdentity;
