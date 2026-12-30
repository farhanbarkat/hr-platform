import { useState, useEffect } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { localTodayIso } from '../../lib/localDate.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const todayIso = () => localTodayIso();

const listFrom = (res) => {
  const list = res?.data?.data || res?.data || [];
  return Array.isArray(list) ? list : [];
};

/** Calendar days between two YYYY-MM-DD dates, inclusive (server also skips weekly off days). */
const calendarDays = (start, end) => {
  if (!start || !end) return 0;
  const diff = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  return diff < 0 ? 0 : Math.round(diff / 86400000) + 1;
};

export default function ApplyLeaveModal({ isOpen, onClose, onSuccess }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [balances, setBalances] = useState({});
  const [bucketSummary, setBucketSummary] = useState([]);

  const [formData, setFormData] = useState({
    leaveTypeId: '',
    startDate: todayIso(),
    endDate: todayIso(),
    dayType: 'FULL',
    reason: '',
  });

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    const load = async () => {
      setError(null);
      const [typesRes, balancesRes] = await Promise.allSettled([
        apiClient.get('/leaves/types'),
        apiClient.get('/leaves/my-balances'),
      ]);
      if (!active) return;

      const types = typesRes.status === 'fulfilled'
        ? listFrom(typesRes.value).filter((t) => t.isActive !== false)
        : [];
      if (typesRes.status === 'rejected') setError('Leave types could not be loaded. Refresh the page and try again.');

      const byType = {};
      if (balancesRes.status === 'fulfilled') {
        for (const b of listFrom(balancesRes.value)) {
          const id = b.leaveTypeId?._id || b.leaveTypeId;
          if (id) byType[String(id)] = b;
        }
      }

      setLeaveTypes(types);
      setBalances(byType);
      setBucketSummary(types.map((type) => {
        const row = byType[String(type._id)];
        const left = row ? Math.max(0, (row.remaining ?? 0) - (row.pending ?? 0)) : (type.defaultAllotment ?? 0);
        return `${type.code || type.name}: ${left} left`;
      }));
      setFormData((prev) => ({
        ...prev,
        leaveTypeId: types.some((t) => t._id === prev.leaveTypeId) ? prev.leaveTypeId : types[0]?._id || '',
      }));
    };

    load();
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const isHalfDay = formData.dayType !== 'FULL';
  const requestedDays = isHalfDay ? 0.5 : calendarDays(formData.startDate, formData.endDate);
  const selectedType = leaveTypes.find((t) => t._id === formData.leaveTypeId);
  const balance = balances[formData.leaveTypeId];
  const available = balance
    ? Math.max(0, (balance.remaining ?? 0) - (balance.pending ?? 0))
    : selectedType?.defaultAllotment ?? 0;
  const overQuota = !!selectedType && requestedDays > available;
  // Calendar count may include weekly offs the server will not charge, so only
  // single/half days are blocked here; longer ranges are checked by the server.
  const blockedByQuota = overQuota && requestedDays <= 1;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => {
      const next = { ...prev, [name]: value };
      if (name === 'dayType' && value !== 'FULL') next.endDate = next.startDate;
      if (name === 'startDate' && (prev.dayType !== 'FULL' || next.endDate < value)) next.endDate = value;
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!formData.leaveTypeId) {
      setError('Please choose a leave type.');
      return;
    }
    if (!formData.reason.trim()) {
      setError('Please give a reason for the leave.');
      return;
    }
    if (blockedByQuota) {
      setError(`You only have ${available} day(s) of ${selectedType.name} left.`);
      return;
    }

    setLoading(true);
    try {
      await apiClient.post('/leaves/apply', {
        leaveTypeId: formData.leaveTypeId,
        startDate: formData.startDate,
        endDate: isHalfDay ? formData.startDate : formData.endDate,
        dayType: formData.dayType,
        reason: formData.reason.trim(),
      });
      onSuccess?.();
      onClose();
    } catch (err) {
      setError(
        err.response?.data?.message ||
        err.response?.data?.error ||
        'The leave request could not be submitted. Check the leave type, dates, and remaining balance, then try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'w-full px-3 py-2 border border-[#E4E7EC] rounded focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/30 font-sans text-xs';
  const labelClass = 'block text-[10px] font-mono uppercase text-[#475467] font-semibold mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 select-none font-sans">
      <div className="bg-white border border-[#E4E7EC] rounded-lg shadow-xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">

        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E4E7EC] flex items-center justify-between bg-[#F8FAFC]">
          <div>
            <span className="text-[9px] font-mono tracking-widest text-[#475467] uppercase font-bold">
              ABSENCE MANAGEMENT
            </span>
            <h2 className="text-base font-bold text-[#101828] mt-0.5">
              Submit Leave Application
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-[#475467] hover:text-[#101828] text-xl font-mono leading-none cursor-pointer"
          >
            &times;
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          {error && (
            <div className="p-3 bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000] rounded font-mono text-[11px]">
              ⚠️ {error}
            </div>
          )}

          {bucketSummary.length > 0 && (
            <p className="text-[11px] text-[#475467]">Leave buckets: {bucketSummary.join(' · ')}</p>
          )}

          {/* Quota overview */}
          {leaveTypes.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {leaveTypes.map((type) => {
                const b = balances[type._id];
                const free = b ? Math.max(0, (b.remaining ?? 0) - (b.pending ?? 0)) : type.defaultAllotment;
                const selected = type._id === formData.leaveTypeId;
                return (
                  <button
                    type="button"
                    key={type._id}
                    onClick={() => setFormData((prev) => ({ ...prev, leaveTypeId: type._id }))}
                    className={`text-left p-2 rounded border cursor-pointer transition-colors ${
                      selected ? 'border-[#1570EF] bg-[#EFF4FF]/40' : 'border-[#E4E7EC] bg-[#F8FAFC] hover:border-[#1570EF]/50'
                    }`}
                  >
                    <div className="text-[10px] font-mono uppercase text-[#475467] truncate">{type.name}</div>
                    <div className="text-sm font-bold font-mono text-[#1570EF]">
                      {free} <span className="text-[9px] font-normal text-[#475467]">of {b?.allotted ?? type.defaultAllotment} left</span>
                    </div>
                    {b?.pending > 0 && (
                      <div className="text-[9px] font-mono text-[#667085]">{b.pending} pending approval</div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {leaveTypes.length === 0 && !error && (
            <div className="p-3 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-[11px] text-[#475467]">
              No leave types are available yet. Ask HR to set up leave types and quotas.
            </div>
          )}

          {/* Day type */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Leave Category *</label>
              <SearchableSelect name="leaveTypeId" required value={formData.leaveTypeId} onChange={handleChange} className={inputClass}>
                <option value="">Select Category...</option>
                {leaveTypes.map((type) => (
                  <option key={type._id} value={type._id}>
                    {type.name}{type.isPaid === false ? ' (unpaid)' : ''}
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <div>
              <label className={labelClass}>Duration</label>
              <SearchableSelect name="dayType" value={formData.dayType} onChange={handleChange} className={inputClass}>
                <option value="FULL">Full day(s)</option>
                <option value="HALF_FIRST">Half day (morning)</option>
                <option value="HALF_SECOND">Half day (afternoon)</option>
              </SearchableSelect>
            </div>
          </div>

          {/* Dates */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>{isHalfDay ? 'Date *' : 'Start Date *'}</label>
              <input type="date" name="startDate" required value={formData.startDate} onChange={handleChange} className={inputClass} />
            </div>
            {!isHalfDay && (
              <div>
                <label className={labelClass}>End Date *</label>
                <input
                  type="date"
                  name="endDate"
                  required
                  min={formData.startDate}
                  value={formData.endDate}
                  onChange={handleChange}
                  className={inputClass}
                />
              </div>
            )}
          </div>

          <div className={`px-3 py-2 border rounded font-mono text-[11px] space-y-0.5 ${
            overQuota ? 'bg-[#F7D4D6] border-[#F7D4D6]' : 'bg-[#F8FAFC] border-[#F2F4F7]'
          }`}>
            <div className="flex justify-between items-center">
              <span className="text-[#475467]">Days requested:</span>
              <span className={`font-bold ${overQuota ? 'text-[#EE0000]' : 'text-[#1570EF]'}`}>{requestedDays} day(s)</span>
            </div>
            {selectedType && (
              <div className="flex justify-between items-center">
                <span className="text-[#475467]">Available {selectedType.name}:</span>
                <span className="font-bold text-[#101828]">{available} day(s)</span>
              </div>
            )}
            {!isHalfDay && requestedDays > 1 && (
              <div className={`text-[10px] ${overQuota ? 'text-[#EE0000]' : 'text-[#667085]'}`}>
                {overQuota
                  ? 'This looks like more than your quota. Weekly off days are not deducted, so the final count is checked when you submit.'
                  : 'Weekly off days are not deducted from your quota.'}
              </div>
            )}
          </div>

          {/* Reason */}
          <div>
            <label className={labelClass}>Reason / Justification *</label>
            <textarea
              name="reason"
              required
              rows={3}
              value={formData.reason}
              onChange={handleChange}
              placeholder="Provide justification for this leave request..."
              className={inputClass}
            />
          </div>

          {/* Footer */}
          <div className="pt-4 border-t border-[#E4E7EC] flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-white border border-[#E4E7EC] hover:bg-[#F8FAFC] text-[#101828] text-xs font-mono font-semibold rounded cursor-pointer transition-colors"
            >
              CANCEL
            </button>
            <button
              type="submit"
              disabled={loading || !formData.leaveTypeId || blockedByQuota}
              className="px-5 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded cursor-pointer disabled:opacity-50 transition-colors"
            >
              {loading ? 'SUBMITTING...' : 'APPLY FOR LEAVE'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
