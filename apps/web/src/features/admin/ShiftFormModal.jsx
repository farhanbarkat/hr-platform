import SearchableSelect from '../../components/SearchableSelect.jsx';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function ShiftFormModal({
  isOpen,
  form,
  onChange,
  onClose,
  onSubmit,
  submitting,
  employees = [],
  title = 'Configure Shift Template',
  submitLabel = 'SAVE SHIFT TEMPLATE',
}) {
  if (!isOpen) return null;

  const toggleDay = (day) => {
    const weeklyOffDays = form.weeklyOffDays.includes(day)
      ? form.weeklyOffDays.filter((value) => value !== day)
      : [...form.weeklyOffDays, day].sort();
    onChange({ ...form, weeklyOffDays });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-lg overflow-hidden rounded-lg border border-[#E4E7EC] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E4E7EC] bg-[#F8FAFC] px-5 py-4">
          <h2 className="text-sm font-bold text-[#101828]">{title}</h2>
          <button type="button" onClick={onClose} className="text-lg text-[#475467]">&times;</button>
        </div>
        <form onSubmit={onSubmit} className="space-y-4 p-5 text-xs">
          <label className="block text-[10px] font-mono font-semibold uppercase text-[#475467]">
            Shift Template Name *
            <input required value={form.name} onChange={(event) => onChange({ ...form, name: event.target.value })} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 font-sans normal-case" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-[10px] font-mono font-semibold uppercase text-[#475467]">Start Time *
              <input type="time" required value={form.startTime} onChange={(event) => onChange({ ...form, startTime: event.target.value })} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 font-mono" />
            </label>
            <label className="text-[10px] font-mono font-semibold uppercase text-[#475467]">End Time *
              <input type="time" required value={form.endTime} onChange={(event) => onChange({ ...form, endTime: event.target.value })} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 font-mono" />
            </label>
          </div>
          <label className="block text-[10px] font-mono font-semibold uppercase text-[#475467]">
            Designated Shift Incharge
            <SearchableSelect
              value={form.inchargeId || ''}
              onChange={(event) => onChange({ ...form, inchargeId: event.target.value })}
              className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs"
            >
              <option value="">No incharge assigned</option>
              {employees.map((employee) => (
                <option key={employee._id} value={employee._id}>
                  {employee.firstName} {employee.lastName} ({employee.designation || 'Staff'})
                </option>
              ))}
            </SearchableSelect>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-[10px] font-mono font-semibold uppercase text-[#475467]">Grace Override (Mins)
              <input type="number" min="0" value={form.gracePeriodOverride} onChange={(event) => onChange({ ...form, gracePeriodOverride: event.target.value })} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 font-mono" />
            </label>
            <label className="flex items-center gap-2 pt-5 font-mono text-[11px] font-semibold text-[#101828]">
              <input type="checkbox" checked={form.isNightShift} onChange={(event) => onChange({ ...form, isNightShift: event.target.checked })} />
              Overnight Shift
            </label>
          </div>
          <div className="border-t border-[#E4E7EC] pt-3">
            <p className="mb-2 text-[10px] font-mono font-semibold uppercase text-[#475467]">Weekly Off Days</p>
            <p className="mb-2 text-[11px] text-[#475467]">These days stay Weekly Off for this shift. A weekend shift can work Saturday and Sunday and take other days off.</p>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((label, day) => (
                <button type="button" key={label} onClick={() => toggleDay(day)} className={`rounded-full border px-3 py-1 font-mono text-[10px] font-bold ${form.weeklyOffDays.includes(day) ? 'border-[#1570EF] bg-[#1570EF] text-white' : 'border-[#E4E7EC] bg-white text-[#475467]'}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 font-mono text-[11px] font-semibold text-[#101828]">
            <input type="checkbox" checked={form.isFlexibleTiming} onChange={(event) => onChange({ ...form, isFlexibleTiming: event.target.checked })} />
            Flexible Shift Hours
          </label>
          {form.isFlexibleTiming && (
            <label className="block text-[10px] font-mono font-semibold uppercase text-[#475467]">
              Required Daily Hours (minutes)
              <input type="number" min="1" value={form.requiredWorkMinutes} onChange={(event) => onChange({ ...form, requiredWorkMinutes: event.target.value })} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 font-mono" />
            </label>
          )}
          <div className="flex justify-end gap-2 border-t border-[#E4E7EC] pt-4">
            <button type="button" onClick={onClose} className="rounded border border-[#E4E7EC] px-4 py-2 font-mono">CANCEL</button>
            <button type="submit" disabled={submitting} className="rounded bg-[#1570EF] px-5 py-2 font-mono font-bold text-white disabled:opacity-50">{submitting ? 'SAVING...' : submitLabel}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
