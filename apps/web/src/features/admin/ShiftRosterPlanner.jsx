import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { zonedTodayIso } from '../../lib/localDate.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const pad = (value) => String(value).padStart(2, '0');
const addUtcDaysIso = (isoDate, amount) => {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
};
const employeeName = (employee) => `${employee.firstName || ''} ${employee.lastName || ''}`.trim();
const formatRangeLabel = (start, end, viewMode) => {
  const startDate = new Date(`${start}T00:00:00`);
  const endDate = new Date(`${end}T00:00:00`);
  if (viewMode === 'MONTH') {
    return startDate.toLocaleDateString([], { month: 'long', year: 'numeric' });
  }
  const startLabel = startDate.toLocaleDateString([], { day: 'numeric', month: 'short' });
  const endLabel = endDate.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  return `Week ${startLabel} – ${endLabel}`;
};
const shiftById = (shifts, shiftId) => shifts.find((shift) => String(shift._id) === String(shiftId)) || null;
const clocksMatchTemplate = (shift, startTime, endTime) => (
  Boolean(shift)
  && String(startTime || '') === String(shift.startTime || '')
  && String(endTime || '') === String(shift.endTime || '')
);

export default function ShiftRosterPlanner({ onRosterSaved }) {
  const { user } = useAuth();
  const companyTimeZone = user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi';
  const companyToday = zonedTodayIso(companyTimeZone);
  const [viewMode, setViewMode] = useState('WEEK');
  const [anchorIso, setAnchorIso] = useState(companyToday);
  const [departmentId, setDepartmentId] = useState('');
  const [departments, setDepartments] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [roster, setRoster] = useState({ dates: [], employees: [] });
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);
  const [cell, setCell] = useState(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkShiftId, setBulkShiftId] = useState('');
  const [bulkDayOff, setBulkDayOff] = useState(false);
  const [bulkStart, setBulkStart] = useState('');
  const [bulkEnd, setBulkEnd] = useState('');
  const [includePast, setIncludePast] = useState(false);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState([]);
  const [saving, setSaving] = useState(false);

  const range = useMemo(() => {
    if (viewMode === 'MONTH') {
      const [year, month] = anchorIso.split('-').map(Number);
      const start = `${year}-${pad(month)}-01`;
      const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
      return { start, end };
    }
    const weekday = new Date(`${anchorIso}T00:00:00.000Z`).getUTCDay();
    const start = addUtcDaysIso(anchorIso, -((weekday + 6) % 7));
    return { start, end: addUtcDaysIso(start, 6) };
  }, [anchorIso, viewMode]);

  const rangeStart = range.start;
  const rangeEnd = range.end;

  const fetchRoster = useCallback(async () => {
    try {
      setLoading(true);
      const [rosterResponse, shiftResponse, departmentResponse] = await Promise.all([
        apiClient.get(`/shifts/roster?startDate=${rangeStart}&endDate=${rangeEnd}${departmentId ? `&departmentId=${departmentId}` : ''}`),
        apiClient.get('/shifts/templates'),
        apiClient.get('/departments').catch(() => ({ data: { data: [] } })),
      ]);
      const payload = rosterResponse.data?.data || {};
      setRoster(payload);
      setShifts(shiftResponse.data?.data?.templates || shiftResponse.data?.data || []);
      const departmentsPayload = departmentResponse.data?.data || departmentResponse.data || [];
      setDepartments(Array.isArray(departmentsPayload) ? departmentsPayload : departmentsPayload.departments || []);
      setSelectedEmployeeIds((payload.employees || []).map((entry) => entry.employee._id));
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'Roster could not be loaded. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  }, [departmentId, rangeEnd, rangeStart]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      fetchRoster();
    }, 0);
    return () => clearTimeout(timeout);
  }, [fetchRoster]);

  const moveRange = (amount) => {
    if (viewMode === 'MONTH') {
      const [year, month] = anchorIso.split('-').map(Number);
      const next = new Date(Date.UTC(year, month - 1 + amount, 1));
      setAnchorIso(next.toISOString().slice(0, 10));
      return;
    }
    setAnchorIso(addUtcDaysIso(anchorIso, amount * 7));
  };

  const applyShiftTemplate = (shiftId) => {
    const template = shiftById(shifts, shiftId);
    setCell((current) => ({
      ...current,
      shiftId,
      customStartTime: template?.startTime || current.customStartTime || '',
      customEndTime: template?.endTime || current.customEndTime || '',
    }));
  };

  const saveCell = async (event) => {
    event.preventDefault();
    try {
      setSaving(true);
      const template = shiftById(shifts, cell.shiftId);
      const useTemplateClocks = clocksMatchTemplate(template, cell.customStartTime, cell.customEndTime);
      await apiClient.patch('/shifts/roster/day-override', {
        employeeId: cell.employeeId,
        date: cell.date,
        shiftId: cell.shiftId || null,
        isDayOff: cell.isDayOff,
        customStartTime: cell.isDayOff || useTemplateClocks ? null : (cell.customStartTime || null),
        customEndTime: cell.isDayOff || useTemplateClocks ? null : (cell.customEndTime || null),
        notes: cell.notes || '',
      });
      setCell(null);
      setFeedback({ ok: true, text: 'Roster day override saved.' });
      fetchRoster();
      onRosterSaved?.();
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'Day override could not be saved. Check the details and try again.' });
    } finally {
      setSaving(false);
    }
  };

  const openBulkAssign = () => {
    setIncludePast(false);
    const assignFrom = rangeStart < companyToday && rangeEnd >= companyToday ? companyToday : rangeStart;
    setBulkStart(assignFrom);
    setBulkEnd(rangeEnd);
    setBulkOpen(true);
  };

  const bulkAssign = async (event) => {
    event.preventDefault();
    try {
      setSaving(true);
      const response = await apiClient.post('/shifts/roster/bulk-assign', {
        employeeIds: selectedEmployeeIds,
        startDate: bulkStart,
        endDate: bulkEnd,
        shiftId: bulkDayOff ? null : bulkShiftId,
        isDayOff: bulkDayOff,
        includePast,
      });
      setBulkOpen(false);
      setFeedback({ ok: true, text: response.data?.message || 'The roster was saved for the selected dates.' });
      fetchRoster();
      onRosterSaved?.();
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'The roster could not be assigned. Check the employees and dates, then try again.' });
    } finally {
      setSaving(false);
    }
  };

  const copyPreviousWeek = async () => {
    try {
      setSaving(true);
      await apiClient.post('/shifts/roster/copy-previous-week', {
        targetStartDate: rangeStart,
        employeeIds: selectedEmployeeIds,
        period: viewMode,
      });
      setFeedback({ ok: true, text: viewMode === 'MONTH' ? 'Previous month roster copied.' : 'Previous week roster copied.' });
      fetchRoster();
      onRosterSaved?.();
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'Last week roster could not be copied. Try again.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-lg border border-[#E4E7EC] bg-white p-4 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-[#475467]">ATTENDANCE & SHIFTS // RESOLVED ROSTER</span>
          <h2 className="mt-1 text-xl font-serif font-bold text-[#101828]">Shift Roster Planner</h2>
          <p className="mt-1 text-xs font-mono text-[#475467]">{formatRangeLabel(rangeStart, rangeEnd, viewMode)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded border border-[#E4E7EC] bg-[#F8FAFC] p-1">
            {['WEEK', 'MONTH'].map((mode) => (
              <button key={mode} type="button" onClick={() => { setViewMode(mode); setAnchorIso(companyToday); }} className={`px-3 py-1.5 text-[10px] font-mono font-bold ${viewMode === mode ? 'bg-[#101828] text-white' : 'text-[#475467]'}`}>
                {mode === 'WEEK' ? 'WEEKLY VIEW (7 DAYS)' : 'MONTHLY VIEW (FULL MONTH)'}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setAnchorIso(companyToday)} className="rounded border border-[#E4E7EC] px-3 py-1.5 text-[10px] font-mono font-bold text-[#1570EF]">TODAY</button>
          <button type="button" onClick={() => moveRange(-1)} className="rounded border border-[#E4E7EC] px-3 py-1.5 text-[10px] font-mono font-bold">&lt; PREV</button>
          <button type="button" onClick={() => moveRange(1)} className="rounded border border-[#E4E7EC] px-3 py-1.5 text-[10px] font-mono font-bold">NEXT &gt;</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3">
        <SearchableSelect value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className="rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs">
          <option value="">All departments</option>
          {departments.map((department) => <option key={department._id} value={department._id}>{department.name}</option>)}
        </SearchableSelect>
        <div className="flex gap-2">
          <button type="button" onClick={openBulkAssign} className="rounded bg-[#1570EF] px-3 py-2 text-[10px] font-mono font-bold text-white">BULK ASSIGN ROSTER</button>
          <button type="button" onClick={copyPreviousWeek} disabled={saving} className="rounded border border-[#E4E7EC] bg-white px-3 py-2 text-[10px] font-mono font-bold text-[#1570EF] disabled:opacity-50">{viewMode === 'MONTH' ? 'COPY PREVIOUS MONTH' : 'COPY PREVIOUS WEEK'}</button>
        </div>
      </div>

      {feedback && <div className={`rounded border p-3 text-xs font-mono ${feedback.ok ? 'border-[#EFF4FF] bg-[#EFF4FF] text-[#1570EF]' : 'border-[#F7D4D6] bg-[#F7D4D6] text-[#EE0000]'}`}>{feedback.text}</div>}

      <div className="overflow-x-auto rounded-lg border border-[#E4E7EC] bg-white shadow-2xs">
        <table className="min-w-full text-left text-xs">
          <thead className="bg-[#F8FAFC] text-[10px] font-mono uppercase text-[#475467]">
            <tr><th className="sticky left-0 z-10 min-w-48 border-r border-[#E4E7EC] bg-[#F8FAFC] px-3 py-3">Employee</th>{(roster.dates || []).map((date) => <th key={date} className="min-w-32 border-r border-[#E4E7EC] px-2 py-3 text-center">{new Date(`${date}T00:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric' })}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-[#F2F4F7]">
            {loading ? <tr><td colSpan={(roster.dates || []).length + 1} className="p-8 text-center font-mono text-[#475467]">Loading resolved schedules...</td></tr> : (roster.employees || []).map(({ employee, schedule }) => (
              <tr key={employee._id}>
                <td className="sticky left-0 z-10 border-r border-[#E4E7EC] bg-white px-3 py-3"><strong>{employeeName(employee)}</strong><span className="block text-[10px] text-[#475467]">{employee.designation || employee.employeeId}</span></td>
                {(roster.dates || []).map((date) => {
                  const value = schedule[date] || {};
                  return <td key={date} className="border-r border-[#F2F4F7] p-1.5"><button type="button" onClick={() => setCell({ employeeId: employee._id, date, shiftId: value.shiftId || '', isDayOff: value.isDayOff || false, customStartTime: value.startTime || '', customEndTime: value.endTime || '', notes: value.notes || '' })} className={`min-h-16 w-full rounded border p-2 text-left ${value.isDayOff ? 'border-[#E4E7EC] bg-[#F8FAFC] text-[#475467]' : value.source === 'ROSTER' ? 'border-[#EFF4FF] bg-[#EFF4FF] text-[#1570EF]' : 'border-[#EFF4FF] bg-[#EFF4FF] text-[#175CD3]'}`}><span className="block text-[9px] font-mono font-bold">{value.isDayOff ? 'OFF' : value.shiftName || 'UNASSIGNED'}</span><span className="block text-[9px] font-mono">{value.isDayOff ? 'Chutti' : `${value.startTime || '--:--'}-${value.endTime || '--:--'}`}</span>{value.source === 'ROSTER' && <span className="mt-1 block text-[8px] uppercase">Override</span>}
                      {value.source === 'ASSIGNMENT' && <span className="mt-1 block text-[8px] uppercase">Assigned</span>}</button></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {cell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={saveCell} className="w-full max-w-md space-y-4 rounded-lg border border-[#E4E7EC] bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between"><h3 className="font-serif font-bold text-[#101828]">Override {cell.date}</h3><button type="button" onClick={() => setCell(null)} className="text-xl text-[#475467]">&times;</button></div>
            <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={cell.isDayOff} onChange={(event) => setCell({ ...cell, isDayOff: event.target.checked })} /> Day Off (Chutti)</label>
            {!cell.isDayOff && <><SearchableSelect value={cell.shiftId} onChange={(event) => applyShiftTemplate(event.target.value)} className="w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs"><option value="">Use custom/default timing</option>{shifts.map((shift) => <option key={shift._id} value={shift._id}>{shift.name} ({shift.startTime}-{shift.endTime})</option>)}</SearchableSelect><div className="grid grid-cols-2 gap-3"><input type="time" value={cell.customStartTime} onChange={(event) => setCell({ ...cell, customStartTime: event.target.value })} className="rounded border border-[#E4E7EC] px-3 py-2 font-mono text-xs" /><input type="time" value={cell.customEndTime} onChange={(event) => setCell({ ...cell, customEndTime: event.target.value })} className="rounded border border-[#E4E7EC] px-3 py-2 font-mono text-xs" /></div></>}
            <input value={cell.notes} onChange={(event) => setCell({ ...cell, notes: event.target.value })} placeholder="Notes (optional)" className="w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
            <button type="submit" disabled={saving} className="w-full rounded bg-[#1570EF] px-4 py-2 font-mono text-xs font-bold text-white disabled:opacity-50">SAVE OVERRIDE</button>
          </form>
        </div>
      )}

      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={bulkAssign} className="w-full max-w-md space-y-4 rounded-lg border border-[#E4E7EC] bg-white p-5 shadow-2xl">
            <h3 className="font-serif font-bold text-[#101828]">Bulk Assign</h3>
            <p className="text-xs text-[#475467]">Showing {formatRangeLabel(rangeStart, rangeEnd, viewMode)}. Assignment starts from today unless you include past days.</p>
            {!includePast && rangeEnd < companyToday ? (
              <p className="text-xs text-[#EE0000]">This view is already past. Open the current week or month, or turn on past-day updates.</p>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">From
                <input type="date" value={bulkStart} min={includePast || rangeEnd < companyToday ? rangeStart : (companyToday > rangeStart ? companyToday : rangeStart)} max={rangeEnd} onChange={(event) => setBulkStart(event.target.value)} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
              </label>
              <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">To
                <input type="date" value={bulkEnd} min={bulkStart || rangeStart} max={rangeEnd} onChange={(event) => setBulkEnd(event.target.value)} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={includePast} onChange={(event) => {
              const next = event.target.checked;
              setIncludePast(next);
              if (!next && bulkStart < companyToday) setBulkStart(companyToday > rangeEnd ? rangeStart : companyToday);
              if (next && bulkStart !== rangeStart) setBulkStart(rangeStart);
            }} /> Also update past days in this view</label>
            <SearchableSelect value={bulkShiftId} disabled={bulkDayOff} onChange={(event) => setBulkShiftId(event.target.value)} className="w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs"><option value="">Select shift...</option>{shifts.map((shift) => <option key={shift._id} value={shift._id}>{shift.name}</option>)}</SearchableSelect>
            <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={bulkDayOff} onChange={(event) => setBulkDayOff(event.target.checked)} /> Mark selected employees OFF</label>
            <div className="max-h-40 overflow-y-auto rounded border border-[#E4E7EC]">{(roster.employees || []).map(({ employee }) => <label key={employee._id} className="flex gap-2 border-b border-[#F2F4F7] px-3 py-2 text-xs"><input type="checkbox" checked={selectedEmployeeIds.includes(employee._id)} onChange={() => setSelectedEmployeeIds((current) => current.includes(employee._id) ? current.filter((id) => id !== employee._id) : [...current, employee._id])} />{employeeName(employee)}</label>)}</div>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setBulkOpen(false)} className="rounded border border-[#E4E7EC] px-4 py-2 text-xs">CANCEL</button><button type="submit" disabled={saving || selectedEmployeeIds.length === 0 || (!bulkShiftId && !bulkDayOff) || !bulkStart || !bulkEnd || bulkEnd < bulkStart || (!includePast && bulkEnd < companyToday)} className="rounded bg-[#1570EF] px-4 py-2 font-mono text-xs font-bold text-white disabled:opacity-50">ASSIGN ROSTER</button></div>
          </form>
        </div>
      )}
    </div>
  );
}
