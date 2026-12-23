import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';

export default function MyAttendanceRequests() {
  const [corrections, setCorrections] = useState([]);
  const [feedback, setFeedback] = useState('');
  const [form, setForm] = useState({ date: '', requestedCheckIn: '', requestedCheckOut: '', reason: '' });

  const load = async () => {
    const res = await apiClient.get('/attendance/corrections?mine=1');
    setCorrections(res.data?.data || []);
  };

  useEffect(() => {
    load().catch((err) => setFeedback(err.response?.data?.message || 'Could not load corrections.'));
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    try {
      setFeedback('');
      await apiClient.post('/attendance/corrections', {
        date: form.date,
        requestedCheckIn: form.requestedCheckIn ? `${form.date}T${form.requestedCheckIn}:00` : null,
        requestedCheckOut: form.requestedCheckOut ? `${form.date}T${form.requestedCheckOut}:00` : null,
        reason: form.reason,
      });
      setForm({ date: '', requestedCheckIn: '', requestedCheckOut: '', reason: '' });
      await load();
    } catch (err) {
      setFeedback(err.response?.data?.message || 'Could not submit the correction.');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-serif text-2xl font-bold text-[#171717]">Attendance correction</h1>
        <p className="mt-1 text-xs text-[#4D4D4D]">Ask your manager to fix a missed or wrong punch. Times are saved in the company timezone, and the day changes only after approval.</p>
      </div>
      {feedback ? <p className="text-xs text-[#EE0000]">{feedback}</p> : null}
      <form onSubmit={submit} className="grid gap-3 rounded-lg border border-[#EBEBEB] bg-white p-4 md:grid-cols-2">
        <input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="rounded border border-[#EBEBEB] px-3 py-2 text-xs" />
        <input value={form.reason} required onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Reason" className="rounded border border-[#EBEBEB] px-3 py-2 text-xs" />
        <input type="time" value={form.requestedCheckIn} onChange={(e) => setForm({ ...form, requestedCheckIn: e.target.value })} className="rounded border border-[#EBEBEB] px-3 py-2 text-xs" />
        <input type="time" value={form.requestedCheckOut} onChange={(e) => setForm({ ...form, requestedCheckOut: e.target.value })} className="rounded border border-[#EBEBEB] px-3 py-2 text-xs" />
        <button type="submit" className="rounded bg-[#0070F3] px-3 py-2 text-xs font-bold text-white md:col-span-2">Submit correction</button>
      </form>
      <div className="rounded-lg border border-[#EBEBEB] bg-white">
        {corrections.map((row) => (
          <div key={row._id} className="border-b border-[#F5F5F5] px-4 py-3 text-xs">
            <p className="font-bold">{row.date} · {row.status}</p>
            <p className="text-[#4D4D4D]">{row.reason}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
