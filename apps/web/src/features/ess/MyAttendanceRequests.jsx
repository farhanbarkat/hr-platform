import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { localTodayIso } from '../../lib/localDate.js';
import { useLiveRefresh } from '../../hooks/useLiveRefresh.js';

const showTime = (value) => {
  if (!value) return '--';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '--' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

export default function MyAttendanceRequests() {
  const today = localTodayIso();
  const [corrections, setCorrections] = useState([]);
  const [feedback, setFeedback] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ date: '', requestedCheckIn: '', requestedCheckOut: '', reason: '' });
  const pastDay = Boolean(form.date && form.date < today);

  const load = async () => {
    const res = await apiClient.get('/attendance/corrections?mine=1');
    setCorrections(res.data?.data || []);
  };

  useEffect(() => {
    load().catch((err) => setFeedback(err.response?.data?.message || 'Corrections could not be loaded. Refresh the page and try again.'));
  }, []);

  useLiveRefresh(() => load().catch((err) => setFeedback(err.response?.data?.message || 'Corrections could not be loaded. Refresh the page and try again.')));

  const submit = async (event) => {
    event.preventDefault();
    try {
      setFeedback('');
      setNotice('');
      await apiClient.post('/attendance/corrections', {
        date: form.date,
        requestedCheckIn: form.requestedCheckIn ? `${form.date}T${form.requestedCheckIn}:00` : null,
        requestedCheckOut: form.requestedCheckOut ? `${form.date}T${form.requestedCheckOut}:00` : null,
        reason: form.reason,
      });
      setForm({ date: '', requestedCheckIn: '', requestedCheckOut: '', reason: '' });
      setNotice('Correction sent. The day stays absent until your manager or HR approves it.');
      await load();
    } catch (err) {
      setFeedback(err.response?.data?.message || 'The attendance correction could not be submitted. Check the times and reason.');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-serif text-2xl font-bold text-[#101828]">Attendance correction</h1>
        <p className="mt-1 text-xs text-[#475467]">
          If you forgot to mark attendance, the day stays absent. Enter the check-in and check-out times. After approval, that day is marked present, late, or half day from those times.
        </p>
      </div>
      {feedback ? <p className="text-xs text-[#EE0000]">{feedback}</p> : null}
      {notice ? <p className="text-xs text-[#0F766E]">{notice}</p> : null}
      <form onSubmit={submit} className="grid gap-3 rounded-lg border border-[#E4E7EC] bg-white p-4 md:grid-cols-2">
        <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
          Date
          <input type="date" required max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs font-normal normal-case" />
        </label>
        <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
          Reason
          <input value={form.reason} required onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Forgot to mark attendance" className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs font-normal normal-case" />
        </label>
        <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
          Check-in
          <input type="time" required value={form.requestedCheckIn} onChange={(e) => setForm({ ...form, requestedCheckIn: e.target.value })} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs font-normal" />
        </label>
        <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
          Check-out{pastDay ? '' : ' (optional today)'}
          <input type="time" required={pastDay} value={form.requestedCheckOut} onChange={(e) => setForm({ ...form, requestedCheckOut: e.target.value })} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs font-normal" />
        </label>
        <button type="submit" className="rounded bg-[#1570EF] px-3 py-2 text-xs font-bold text-white md:col-span-2">Submit correction</button>
      </form>
      <div className="rounded-lg border border-[#E4E7EC] bg-white">
        {corrections.length === 0 ? <p className="px-4 py-3 text-xs text-[#475467]">No correction requests yet.</p> : null}
        {corrections.map((row) => (
          <div key={row._id} className="border-b border-[#F2F4F7] px-4 py-3 text-xs">
            <p className="font-bold">{row.date} · {row.status}</p>
            <p className="text-[#475467]">In {showTime(row.requestedCheckIn)} · Out {showTime(row.requestedCheckOut)}</p>
            <p className="text-[#475467]">{row.reason}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
