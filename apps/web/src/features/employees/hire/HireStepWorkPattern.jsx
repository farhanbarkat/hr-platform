import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import { apiClient } from '../../../lib/apiClient.js';
import SearchableSelect from '../../../components/SearchableSelect.jsx';

const HireStepWorkPattern = forwardRef(function HireStepWorkPattern(
  { value, onChange, disabled = false, shifts = [], onShiftsChange, mode = 'hire' },
  ref
) {
  const isEdit = mode === 'edit';
  const [localError, setLocalError] = useState('');
  const [worksites, setWorksites] = useState([]);
  const [showNewShift, setShowNewShift] = useState(false);
  const [creatingShift, setCreatingShift] = useState(false);
  const [shiftForm, setShiftForm] = useState({
    name: '',
    startTime: '09:00',
    endTime: '18:00',
    gracePeriodOverride: 15,
  });

  const setField = (field, next) => onChange({ ...value, [field]: next });

  useEffect(() => {
    apiClient.get('/companies/me').then((res) => {
      setWorksites(res.data?.data?.worksites || []);
    }).catch(() => setWorksites([]));
  }, []);

  useImperativeHandle(ref, () => ({
    async validate() {
      setLocalError('');
      if (!value.workMode) {
        setLocalError('Work mode is required.');
        return false;
      }
      return true;
    },
  }));

  const createShift = async () => {
    setLocalError('');
    if (!shiftForm.name.trim()) {
      setLocalError('Shift name is required.');
      return;
    }
    try {
      setCreatingShift(true);
      const res = await apiClient.post('/shifts/templates', {
        name: shiftForm.name.trim(),
        startTime: shiftForm.startTime,
        endTime: shiftForm.endTime,
        gracePeriodOverride: Number(shiftForm.gracePeriodOverride) || 0,
        isNightShift: false,
        isFlexibleTiming: false,
        requiredWorkMinutes: 480,
      });
      const created = res.data?.data || res.data;
      const id = created?._id || created?.id;
      onShiftsChange?.([...(shifts || []), created]);
      onChange({ ...value, shiftId: id });
      setShowNewShift(false);
      setShiftForm({ name: '', startTime: '09:00', endTime: '18:00', gracePeriodOverride: 15 });
    } catch (err) {
      setLocalError(err.response?.data?.message || 'Shift could not be created. Check the details and try again.');
    } finally {
      setCreatingShift(false);
    }
  };

  return (
    <div className="space-y-3.5 text-xs font-sans">
      {localError ? (
        <div className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 font-mono text-[#EE0000]">
          {localError}
        </div>
      ) : null}

      <label className="block">
        <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Shift</span>
        <SearchableSelect
          disabled={disabled}
          value={value.shiftId || ''}
          onChange={(e) => {
            if (e.target.value === '__new__') {
              setShowNewShift(true);
              return;
            }
            setField('shiftId', e.target.value);
          }}
          className="w-full rounded border border-[#E4E7EC] bg-white px-3 py-1.5 outline-none focus:border-[#1570EF]"
        >
          <option value="">Assign later</option>
          {shifts.map((s) => (
            <option key={s._id || s.id} value={s._id || s.id}>
              {s.name}
              {s.startTime && s.endTime ? ` (${s.startTime}–${s.endTime})` : ''}
            </option>
          ))}
          <option value="__new__">+ New shift</option>
        </SearchableSelect>
      </label>

      {showNewShift ? (
        <div className="space-y-2 rounded border border-[#EFF4FF] bg-[#F5F9FF] p-3">
          <p className="text-[10px] font-mono font-bold uppercase text-[#1570EF]">Create shift template</p>
          <input
            disabled={creatingShift || disabled}
            placeholder="Name *"
            value={shiftForm.name}
            onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })}
            className="w-full rounded border border-[#E4E7EC] bg-white px-3 py-1.5 outline-none focus:border-[#1570EF]"
          />
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="mb-1 block text-[9px] font-mono uppercase text-[#475467]">Start</span>
              <input
                type="time"
                disabled={creatingShift || disabled}
                value={shiftForm.startTime}
                onChange={(e) => setShiftForm({ ...shiftForm, startTime: e.target.value })}
                className="w-full rounded border border-[#E4E7EC] bg-white px-2 py-1.5 font-mono outline-none focus:border-[#1570EF]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[9px] font-mono uppercase text-[#475467]">End</span>
              <input
                type="time"
                disabled={creatingShift || disabled}
                value={shiftForm.endTime}
                onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })}
                className="w-full rounded border border-[#E4E7EC] bg-white px-2 py-1.5 font-mono outline-none focus:border-[#1570EF]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[9px] font-mono uppercase text-[#475467]">Grace (min)</span>
              <input
                type="number"
                disabled={creatingShift || disabled}
                value={shiftForm.gracePeriodOverride}
                onChange={(e) => setShiftForm({ ...shiftForm, gracePeriodOverride: e.target.value })}
                className="w-full rounded border border-[#E4E7EC] bg-white px-2 py-1.5 font-mono outline-none focus:border-[#1570EF]"
              />
            </label>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={creatingShift || disabled}
              onClick={createShift}
              className="rounded bg-[#1570EF] px-3 py-1.5 text-[10px] font-mono font-bold text-white disabled:opacity-50"
            >
              {creatingShift ? 'SAVING…' : 'SAVE SHIFT'}
            </button>
            <button
              type="button"
              disabled={creatingShift}
              onClick={() => setShowNewShift(false)}
              className="rounded border border-[#E4E7EC] bg-white px-3 py-1.5 text-[10px] font-mono font-bold"
            >
              CANCEL
            </button>
          </div>
        </div>
      ) : null}

      {isEdit ? (
        <label className="block">
          <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Shift effective from</span>
          <input
            type="date"
            disabled={disabled}
            value={value.shiftEffectiveFrom || ''}
            onChange={(e) => setField('shiftEffectiveFrom', e.target.value)}
            className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC]/40 px-3 py-1.5 font-mono outline-none focus:border-[#1570EF]"
          />
          <span className="mt-1 block text-[10px] text-[#475467]">
            Creates a dated shift assignment. Attendance before this date stays on the previous shift.
          </span>
        </label>
      ) : null}

      <label className="block">
        <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Work mode *</span>
        <SearchableSelect
          disabled={disabled}
          value={value.workMode || 'ON_SITE'}
          onChange={(e) => setField('workMode', e.target.value)}
          className="w-full rounded border border-[#E4E7EC] bg-white px-3 py-1.5 outline-none focus:border-[#1570EF]"
        >
          <option value="ON_SITE">On-site</option>
          <option value="HYBRID">Hybrid</option>
          <option value="REMOTE">Remote</option>
        </SearchableSelect>
      </label>

      <label className="block">
        <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Office location</span>
        <SearchableSelect
          disabled={disabled}
          value={value.worksiteId || ''}
          onChange={(e) => setField('worksiteId', e.target.value)}
          className="w-full rounded border border-[#E4E7EC] bg-white px-3 py-1.5 outline-none focus:border-[#1570EF]"
        >
          <option value="">Primary office</option>
          {worksites.map((site) => (
            <option key={site._id} value={site._id}>{site.name}</option>
          ))}
        </SearchableSelect>
      </label>

      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          disabled={disabled}
          checked={Boolean(value.allowRemoteAttendance)}
          onChange={(e) => setField('allowRemoteAttendance', e.target.checked)}
          className="mt-0.5"
        />
        <span>
          <span className="block font-medium text-[#101828]">Allow remote / WFH punch</span>
          <span className="text-[10px] text-[#475467]">Bypasses office geofence when punching from outside.</span>
        </span>
      </label>

      {value.allowRemoteAttendance || value.workMode === 'REMOTE' || value.workMode === 'HYBRID' ? (
        <label className="block">
          <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Remote access until</span>
          <input
            type="date"
            disabled={disabled}
            value={value.remoteAccessUntil || ''}
            onChange={(e) => setField('remoteAccessUntil', e.target.value)}
            className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC]/40 px-3 py-1.5 font-mono outline-none focus:border-[#1570EF]"
          />
        </label>
      ) : null}
    </div>
  );
});

export default HireStepWorkPattern;
