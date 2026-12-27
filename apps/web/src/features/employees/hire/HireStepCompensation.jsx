import { forwardRef, useImperativeHandle, useState } from 'react';
import SearchableSelect from '../../../components/SearchableSelect.jsx';

const HireStepCompensation = forwardRef(function HireStepCompensation(
  {
    value,
    onChange,
    disabled = false,
    salaryTypes = [],
    mode = 'hire',
    minEffectiveFrom = null,
    activeSalary = null,
    salaryHistory = [],
  },
  ref
) {
  const [localError, setLocalError] = useState('');
  const isEdit = mode === 'edit';
  const setField = (field, next) => onChange({ ...value, [field]: next });

  useImperativeHandle(ref, () => ({
    async validate() {
      setLocalError('');
      if (isEdit && !value.changePay) return true;

      const amount = Number(value.basicSalary);
      if (!Number.isFinite(amount) || amount <= 0) {
        setLocalError('Basic salary is required and must be greater than zero.');
        return false;
      }
      if (isEdit) {
        if (!value.salaryEffectiveFrom) {
          setLocalError('Salary effective date is required.');
          return false;
        }
        if (minEffectiveFrom && value.salaryEffectiveFrom < minEffectiveFrom) {
          setLocalError(
            `Effective date cannot be before ${minEffectiveFrom} (day after last locked payroll).`
          );
          return false;
        }
      }
      return true;
    },
  }));

  const currentBasic = activeSalary?.basicPayDecimal || activeSalary?.basicPay || null;

  return (
    <div className="space-y-3.5 text-xs font-sans">
      {localError ? (
        <div className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 font-mono text-[#EE0000]">
          {localError}
        </div>
      ) : null}

      {isEdit ? (
        <div className="rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3">
          <p className="text-[10px] font-mono font-bold uppercase text-[#475467]">Current active pay</p>
          <p className="mt-1 font-mono text-sm font-bold text-[#1570EF]">
            {currentBasic != null ? `PKR ${Number(currentBasic).toLocaleString()}` : 'No active structure'}
          </p>
          {minEffectiveFrom ? (
            <p className="mt-1 text-[10px] text-[#475467]">
              Earliest allowed effective date: <span className="font-mono">{minEffectiveFrom}</span>
            </p>
          ) : (
            <p className="mt-1 text-[10px] text-[#475467]">No locked payroll yet — any effective date is allowed.</p>
          )}
          <label className="mt-3 flex items-start gap-2">
            <input
              type="checkbox"
              disabled={disabled}
              checked={Boolean(value.changePay)}
              onChange={(e) => setField('changePay', e.target.checked)}
              className="mt-0.5"
            />
            <span className="font-medium text-[#101828]">Create a new salary revision</span>
          </label>
        </div>
      ) : null}

      {(!isEdit || value.changePay) ? (
        <>
          <label className="block">
            <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Basic salary (PKR) *</span>
            <input
              type="number"
              min="1"
              step="1"
              disabled={disabled}
              required
              placeholder="Enter basic salary"
              value={value.basicSalary}
              onChange={(e) => setField('basicSalary', e.target.value)}
              className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC]/40 px-3 py-1.5 font-mono outline-none focus:border-[#1570EF]"
            />
          </label>

          {isEdit ? (
            <label className="block">
              <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Effective from *</span>
              <input
                type="date"
                disabled={disabled}
                min={minEffectiveFrom || undefined}
                value={value.salaryEffectiveFrom || ''}
                onChange={(e) => setField('salaryEffectiveFrom', e.target.value)}
                className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC]/40 px-3 py-1.5 font-mono outline-none focus:border-[#1570EF]"
              />
              <span className="mt-1 block text-[10px] text-[#475467]">
                Mid-month change: payroll pays the old rate for earlier days and the new rate from this date. Locked months are never rewritten.
              </span>
            </label>
          ) : null}

          <div className="rounded border border-[#E4E7EC] p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold uppercase text-[#475467]">Allowances (optional)</span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setField('allowances', [...(value.allowances || []), { name: '', amount: '', isTaxable: true }])}
                className="text-[10px] font-mono font-bold text-[#1570EF]"
              >
                + Add allowance
              </button>
            </div>
            <p className="mb-2 text-[10px] text-[#475467]">
              Leave this empty if this person gets only basic salary. Nothing is added automatically.
            </p>
            {(value.allowances || []).length === 0 ? (
              <p className="text-[11px] text-[#475467]">No allowances for this employee.</p>
            ) : (
              <div className="space-y-2">
                {(value.allowances || []).map((allowance, index) => (
                  <div key={index} className="grid grid-cols-[1fr_110px_auto] gap-2">
                    <input
                      disabled={disabled}
                      value={allowance.name}
                      placeholder="e.g. Fuel"
                      onChange={(e) => setField('allowances', value.allowances.map((item, i) => (i === index ? { ...item, name: e.target.value } : item)))}
                      className="rounded border border-[#E4E7EC] px-3 py-1.5"
                    />
                    <input
                      disabled={disabled}
                      type="number"
                      min="0"
                      value={allowance.amount}
                      placeholder="Amount"
                      onChange={(e) => setField('allowances', value.allowances.map((item, i) => (i === index ? { ...item, amount: e.target.value } : item)))}
                      className="rounded border border-[#E4E7EC] px-3 py-1.5 font-mono"
                    />
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => setField('allowances', value.allowances.filter((_, i) => i !== index))}
                      className="rounded border border-[#E4E7EC] px-2 text-[#EE0000]"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <label className="block">
            <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Salary type</span>
            <SearchableSelect
              disabled={disabled}
              value={value.salaryTypeId || ''}
              onChange={(e) => setField('salaryTypeId', e.target.value)}
              className="w-full rounded border border-[#E4E7EC] bg-white px-3 py-1.5 outline-none focus:border-[#1570EF]"
            >
              <option value="">Company default</option>
              {salaryTypes.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                  {t.type ? ` (${t.type})` : ''}
                </option>
              ))}
            </SearchableSelect>
          </label>
        </>
      ) : null}

      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          disabled={disabled}
          checked={Boolean(value.excludeFromPayroll)}
          onChange={(e) => setField('excludeFromPayroll', e.target.checked)}
          className="mt-0.5"
        />
        <span>
          <span className="block font-medium text-[#101828]">Exclude from payroll</span>
          <span className="text-[10px] text-[#475467]">Skip this person in the next payroll run.</span>
        </span>
      </label>

      {isEdit && Array.isArray(salaryHistory) && salaryHistory.length > 0 ? (
        <div className="rounded border border-[#E4E7EC] p-3">
          <p className="mb-2 text-[10px] font-mono font-bold uppercase text-[#475467]">Salary history</p>
          <ul className="space-y-1 text-[11px] text-[#101828]">
            {salaryHistory.slice(0, 5).map((row) => (
              <li key={row._id} className="font-mono">
                {String(row.effectiveFrom).slice(0, 10)} — PKR{' '}
                {Number(row.basicPay?.$numberDecimal || row.basicPayDecimal || row.basicPay || 0).toLocaleString()}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
});

export default HireStepCompensation;
