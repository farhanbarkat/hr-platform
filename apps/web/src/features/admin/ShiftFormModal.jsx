const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function ShiftFormModal({ isOpen, form, onChange, onClose, onSubmit, submitting }) {
  if (!isOpen) return null;

  const toggleDay = (day) => {
    const weeklyOffDays = form.weeklyOffDays.includes(day)
      ? form.weeklyOffDays.filter((value) => value !== day)
      : [...form.weeklyOffDays, day].sort();
    onChange({ ...form, weeklyOffDays });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-lg overflow-hidden rounded-lg border border-[#EBEBEB] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#EBEBEB] bg-[#FAFAFA] px-5 py-4">
          <h2 className="text-sm font-bold text-[#171717]">Configure Shift Template</h2>
          <button type="button" onClick={onClose} className="text-lg text-[#4D4D4D]">&times;</button>
        </div>
        <form onSubmit={onSubmit} className="space-y-4 p-5 text-xs">
          <label className="block text-[10px] font-mono font-semibold uppercase text-[#4D4D4D]">
            Shift Template Name *
            <input required value={form.name} onChange={(event) => onChange({ ...form, name: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 font-sans normal-case" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-[10px] font-mono font-semibold uppercase text-[#4D4D4D]">Start Time *
              <input type="time" required value={form.startTime} onChange={(event) => onChange({ ...form, startTime: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 font-mono" />
            </label>
            <label className="text-[10px] font-mono font-semibold uppercase text-[#4D4D4D]">End Time *
              <input type="time" required value={form.endTime} onChange={(event) => onChange({ ...form, endTime: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 font-mono" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-[10px] font-mono font-semibold uppercase text-[#4D4D4D]">Grace Override (Mins)
              <input type="number" min="0" value={form.gracePeriodOverride} onChange={(event) => onChange({ ...form, gracePeriodOverride: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 font-mono" />
            </label>
            <label className="flex items-center gap-2 pt-5 font-mono text-[11px] font-semibold text-[#171717]">
              <input type="checkbox" checked={form.isNightShift} onChange={(event) => onChange({ ...form, isNightShift: event.target.checked })} />
              Overnight Shift
            </label>
          </div>
          <div className="border-t border-[#EBEBEB] pt-3">
            <p className="mb-2 text-[10px] font-mono font-semibold uppercase text-[#4D4D4D]">Weekly Off Days</p>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((label, day) => (
                <button type="button" key={label} onClick={() => toggleDay(day)} className={`rounded-full border px-3 py-1 font-mono text-[10px] font-bold ${form.weeklyOffDays.includes(day) ? 'border-[#0070F3] bg-[#0070F3] text-white' : 'border-[#EBEBEB] bg-white text-[#4D4D4D]'}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 font-mono text-[11px] font-semibold text-[#171717]">
            <input type="checkbox" checked={form.isFlexibleTiming} onChange={(event) => onChange({ ...form, isFlexibleTiming: event.target.checked })} />
            Flexible Shift Hours
          </label>
          {form.isFlexibleTiming && (
            <label className="block text-[10px] font-mono font-semibold uppercase text-[#4D4D4D]">
              Required Daily Hours (minutes)
              <input type="number" min="1" value={form.requiredWorkMinutes} onChange={(event) => onChange({ ...form, requiredWorkMinutes: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 font-mono" />
            </label>
          )}
          <div className="flex justify-end gap-2 border-t border-[#EBEBEB] pt-4">
            <button type="button" onClick={onClose} className="rounded border border-[#EBEBEB] px-4 py-2 font-mono">CANCEL</button>
            <button type="submit" disabled={submitting} className="rounded bg-[#0070F3] px-5 py-2 font-mono font-bold text-white disabled:opacity-50">{submitting ? 'SAVING...' : 'SAVE SHIFT TEMPLATE'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
