import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { formatAmount } from '../../lib/money.js';

const STATUS_TEXT = {
  submitted: 'Pending HR review',
  acknowledged: 'Acknowledged by HR',
  clearanceInProgress: 'Clearance in progress',
  cleared: 'Clearance complete',
  settled: 'Final settlement processed',
  exited: 'Exit completed',
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const isoDay = (value) => (value ? new Date(value).toISOString().slice(0, 10) : '');
const plusDays = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

/**
 * Employee self-service: submit a resignation (proposed last working day +
 * reason), see its progress, or withdraw it while HR has not acknowledged it.
 */
export default function MyResignationCard() {
  const { user } = useAuth();
  const [exit, setExit] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({ lastWorkingDate: plusDays(30), reason: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiClient.get('/offboarding/me');
      setExit(res.data?.data?.offboarding || null);
    } catch {
      setExit(null);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    const timeout = setTimeout(load, 0);
    return () => clearTimeout(timeout);
  }, [load]);

  if (String(user?.role || '').toUpperCase() === 'COMPANY_ADMIN' || !loaded) return null;

  const active = exit && !['rejected'].includes(exit.status) ? exit : null;

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (!form.reason.trim()) {
      setError('Please give a reason for your resignation.');
      return;
    }
    if (form.lastWorkingDate < todayIso()) {
      setError('Your last working date cannot be in the past.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiClient.post('/offboarding/initiate', {
        lastWorkingDate: form.lastWorkingDate,
        reason: form.reason.trim(),
      });
      setNotice(res.data?.message || 'Resignation submitted.');
      setFormOpen(false);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not submit your resignation.');
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    if (!active) return;
    setBusy(true);
    setError('');
    try {
      await apiClient.patch(`/offboarding/me/${active._id}/withdraw`);
      setNotice('Your resignation has been withdrawn.');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not withdraw your resignation.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-2xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="text-[9px] font-mono uppercase tracking-wider text-[#4D4D4D] font-bold">Employment</span>
          <h3 className="text-sm font-bold text-[#171717] mt-1">{active ? 'Your resignation' : 'Resignation'}</h3>
        </div>
        {!active && !formOpen && (
          <button
            type="button"
            onClick={() => { setFormOpen(true); setError(''); setNotice(''); }}
            className="px-3 py-1.5 border border-[#EBEBEB] text-[#171717] hover:border-[#EE0000] hover:text-[#EE0000] text-[11px] font-mono font-bold rounded cursor-pointer"
          >
            SUBMIT RESIGNATION
          </button>
        )}
      </div>

      {notice && <p className="mt-3 rounded bg-[#D3E5FF] p-2.5 text-xs text-[#0070F3]">{notice}</p>}
      {error && <p className="mt-3 rounded bg-[#F7D4D6] p-2.5 text-xs text-[#EE0000]">{error}</p>}

      {active ? (
        <div className="mt-3 space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div><span className="block text-[10px] font-mono uppercase text-[#4D4D4D]">Status</span><b>{STATUS_TEXT[active.status] || active.status}</b></div>
            <div><span className="block text-[10px] font-mono uppercase text-[#4D4D4D]">Last working day</span><b>{isoDay(active.lastWorkingDate)}</b></div>
            <div><span className="block text-[10px] font-mono uppercase text-[#4D4D4D]">Submitted</span><b>{isoDay(active.resignationDate)}</b></div>
          </div>
          {active.settlementDetails?.settledAt && (
            <p className="text-[#4D4D4D]">
              Final settlement: <b className="text-[#171717]">{formatAmount(active.settlementDetails.netSettlementAmount)} PKR</b> (details were emailed to you).
            </p>
          )}
          {active.status === 'submitted' && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[#4D4D4D]">HR will review your resignation and confirm your last working day.</p>
              <button type="button" disabled={busy} onClick={withdraw} className="px-3 py-1.5 border border-[#EBEBEB] text-[11px] font-mono font-bold rounded disabled:opacity-50">
                WITHDRAW
              </button>
            </div>
          )}
        </div>
      ) : formOpen ? (
        <form onSubmit={submit} className="mt-3 space-y-3 text-xs">
          <label className="block text-[10px] font-mono uppercase text-[#4D4D4D] font-semibold">
            Proposed last working day *
            <input
              type="date"
              required
              min={todayIso()}
              value={form.lastWorkingDate}
              onChange={(e) => setForm({ ...form, lastWorkingDate: e.target.value })}
              className="mt-1 w-full px-3 py-2 border border-[#EBEBEB] rounded text-xs font-sans normal-case"
            />
          </label>
          <label className="block text-[10px] font-mono uppercase text-[#4D4D4D] font-semibold">
            Reason *
            <textarea
              rows={3}
              required
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder="e.g. Relocating to another city"
              className="mt-1 w-full px-3 py-2 border border-[#EBEBEB] rounded text-xs font-sans normal-case"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setFormOpen(false)} className="px-3 py-1.5 border border-[#EBEBEB] text-[11px] font-mono font-bold rounded">CANCEL</button>
            <button type="submit" disabled={busy} className="px-3 py-1.5 bg-[#EE0000] text-white text-[11px] font-mono font-bold rounded disabled:opacity-50">
              {busy ? 'SUBMITTING…' : 'SUBMIT RESIGNATION'}
            </button>
          </div>
        </form>
      ) : (
        <p className="mt-2 text-[11px] text-[#4D4D4D]">
          Planning to leave? Submit your resignation here. HR will confirm your last working day and process your final settlement.
        </p>
      )}
    </section>
  );
}
