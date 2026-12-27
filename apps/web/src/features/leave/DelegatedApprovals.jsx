import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useLiveRefresh } from '../../hooks/useLiveRefresh.js';

const personName = (person) => `${person?.firstName || ''} ${person?.lastName || ''}`.trim() || 'Employee';

export default function DelegatedApprovals() {
  const { user } = useAuth();
  const [delegations, setDelegations] = useState([]);
  const [requests, setRequests] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [loans, setLoans] = useState([]);
  const [swaps, setSwaps] = useState([]);
  const [corrections, setCorrections] = useState([]);
  const [overtime, setOvertime] = useState([]);
  const [colleagues, setColleagues] = useState([]);
  const [feedback, setFeedback] = useState('');
  const [feedbackTone, setFeedbackTone] = useState('error');
  const [form, setForm] = useState({ delegateEmployeeId: '', startDate: '', endDate: '', note: '' });
  const [saving, setSaving] = useState(false);

  const showError = (err, fallback) => {
    setFeedbackTone('error');
    setFeedback(err.response?.data?.message || fallback);
  };

  const load = async () => {
    const [delegationRes, queueRes, expenseRes, loanRes, swapRes, correctionRes, overtimeRes] = await Promise.all([
      apiClient.get('/approval-delegations'),
      apiClient.get('/leaves/pending-approvals').catch(() => ({ data: { data: [] } })),
      apiClient.get('/expenses/queue?status=PENDING').catch(() => ({ data: { data: [] } })),
      apiClient.get('/loans?status=PENDING_MANAGER').catch(() => ({ data: { data: [] } })),
      apiClient.get('/shift-swaps?status=PENDING_MANAGER_APPROVAL').catch(() => ({ data: { data: [] } })),
      apiClient.get('/attendance/corrections?status=PENDING').catch(() => ({ data: { data: [] } })),
      apiClient.get('/attendance/overtime/pending').catch(() => ({ data: { data: [] } })),
    ]);
    setCorrections(correctionRes.data?.data || []);
    setOvertime(overtimeRes.data?.data || []);
    setExpenses((expenseRes.data?.data || []).filter((row) => ['PENDING', 'PENDING_MANAGER'].includes(row.status)));
    setLoans((loanRes.data?.data || []).filter((row) => row.status === 'PENDING_MANAGER'));
    setSwaps((swapRes.data?.data || []).filter((row) => row.status === 'PENDING_MANAGER_APPROVAL'));
    const delegationRows = delegationRes.data?.data || [];
    setDelegations(Array.isArray(delegationRows) ? delegationRows : []);
    const queue = queueRes.data?.data || [];
    setRequests(Array.isArray(queue) ? queue.filter((row) => row.status === 'PENDING_MANAGER') : []);
  };

  useEffect(() => {
    load().catch((err) => showError(err, 'Delegated approvals could not be loaded. Refresh the page and try again.'));
    apiClient.get('/approval-delegations/colleagues').then((res) => {
      const raw = res.data?.data || [];
      setColleagues(Array.isArray(raw) ? raw : []);
    }).catch(() => setColleagues([]));
  }, []);

  useLiveRefresh(() => load().catch((err) => showError(err, 'Delegated approvals could not be loaded. Refresh the page and try again.')));

  const decide = async (id, approve) => {
    try {
      setFeedback('');
      if (approve) await apiClient.patch(`/leaves/requests/${id}/manager-approve`, { notes: 'Approved while covering the manager.' });
      else await apiClient.patch(`/leaves/requests/${id}/reject`, { reason: 'Rejected while covering the manager.' });
      await load();
    } catch (err) {
      showError(err, 'This leave request could not be updated. Check the details and try again.');
    }
  };

  const saveDelegation = async (event) => {
    event.preventDefault();
    try {
      setSaving(true);
      setFeedback('');
      await apiClient.post('/approval-delegations', form);
      setForm({ delegateEmployeeId: '', startDate: '', endDate: '', note: '' });
      setFeedbackTone('success');
      setFeedback('Approval delegation saved. The substitute can approve that manager’s pending leave, expenses, loans, overtime, shift swaps, and attendance corrections on those dates.');
      await load();
    } catch (err) {
      showError(err, 'The delegation could not be saved. Check the people and dates, then try again.');
    } finally {
      setSaving(false);
    }
  };

  const cancel = async (id) => {
    try {
      await apiClient.patch(`/approval-delegations/${id}/cancel`);
      await load();
    } catch (err) {
      showError(err, 'The delegation could not be cancelled. Refresh the page and try again.');
    }
  };

  const runAction = async (work, fallback) => {
    try {
      setFeedback('');
      await work();
      await load();
    } catch (err) {
      showError(err, fallback);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="font-serif text-2xl font-bold text-[#101828]">Delegated approvals</h1>
        <p className="mt-1 text-xs text-[#475467]">
          When a manager is away, the named substitute can approve that manager&apos;s pending leave, expenses, loans, overtime, shift swaps, and attendance corrections for the chosen dates.
        </p>
      </div>
      {feedback ? (
        <p className={`rounded border p-3 text-xs ${feedbackTone === 'success' ? 'border-[#ABEFC6] bg-[#ECFDF3] text-[#067647]' : 'border-[#F7D4D6] bg-[#FDF2F3] text-[#EE0000]'}`}>
          {feedback}
        </p>
      ) : null}

      <form onSubmit={saveDelegation} className="grid gap-3 rounded-lg border border-[#E4E7EC] bg-white p-4 sm:grid-cols-2">
        <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
          Substitute
          <SearchableSelect
            required
            value={form.delegateEmployeeId}
            onChange={(event) => setForm((current) => ({ ...current, delegateEmployeeId: event.target.value }))}
            className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs"
          >
            <option value="">Choose employee</option>
            {colleagues.filter((employee) => String(employee._id) !== String(user?.employeeId)).map((employee) => (
              <option key={employee._id} value={employee._id}>{personName(employee)}</option>
            ))}
          </SearchableSelect>
        </label>
        <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
          Note
          <input
            value={form.note}
            onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
            className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs"
          />
        </label>
        <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
          From
          <input type="date" required value={form.startDate} onChange={(event) => setForm((current) => ({ ...current, startDate: event.target.value }))} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
        </label>
        <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
          To
          <input type="date" required value={form.endDate} onChange={(event) => setForm((current) => ({ ...current, endDate: event.target.value }))} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
        </label>
        {colleagues.length === 0 ? (
          <p className="text-xs text-[#475467] sm:col-span-2">Colleagues could not be loaded, so a substitute cannot be chosen yet.</p>
        ) : null}
        <button type="submit" disabled={saving || colleagues.length === 0} className="rounded bg-[#1570EF] px-4 py-2 text-xs font-mono font-bold text-white disabled:opacity-50 sm:col-span-2">
          {saving ? 'Saving...' : 'Delegate my approvals'}
        </button>
      </form>

      <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
        <h2 className="text-xs font-mono font-bold uppercase text-[#475467]">Delegations</h2>
        {delegations.length === 0 ? <p className="mt-2 text-xs text-[#475467]">No delegations yet.</p> : null}
        <div className="mt-3 space-y-2">
          {delegations.map((row) => (
            <div key={row._id} className="flex items-center justify-between gap-3 rounded border border-[#E4E7EC] px-3 py-2 text-xs">
              <span>
                {personName(row.delegatorEmployeeId)} → {personName(row.delegateEmployeeId)} · {row.startDate} to {row.endDate}
                {row.activeToday ? ' · active today' : ''} · {row.status}
              </span>
              {row.status === 'ACTIVE' ? (
                <button type="button" onClick={() => cancel(row._id)} className="font-mono text-[10px] font-bold text-[#EE0000]">Cancel</button>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
        <h2 className="text-xs font-mono font-bold uppercase text-[#475467]">Leave waiting for manager approval</h2>
        {requests.length === 0 ? <p className="mt-2 text-xs text-[#475467]">Nothing is waiting for you.</p> : null}
        <div className="mt-3 space-y-2">
          {requests.map((request) => (
            <div key={request._id} className="flex items-center justify-between gap-3 rounded border border-[#E4E7EC] px-3 py-2 text-xs">
              <span>{personName(request.employeeId)} · {request.leaveTypeId?.name || 'Leave'} · {request.totalDays} day(s)</span>
              <span className="flex gap-2">
                <button type="button" onClick={() => decide(request._id, true)} className="rounded bg-[#1570EF] px-2 py-1 font-mono text-[10px] font-bold text-white">Approve</button>
                <button type="button" onClick={() => decide(request._id, false)} className="rounded border border-[#E4E7EC] px-2 py-1 font-mono text-[10px] font-bold">Reject</button>
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
        <h2 className="text-xs font-mono font-bold uppercase text-[#475467]">Expenses waiting for manager approval</h2>
        {expenses.length === 0 ? <p className="mt-2 text-xs text-[#475467]">No expense claims are waiting.</p> : null}
        <div className="mt-3 space-y-2">
          {expenses.map((claim) => (
            <div key={claim._id} className="flex items-center justify-between gap-3 rounded border border-[#E4E7EC] px-3 py-2 text-xs">
              <span>{personName(claim.employeeId)} · {claim.amount}</span>
              <span className="flex gap-2">
                <button type="button" onClick={() => runAction(() => apiClient.patch(`/expenses/${claim._id}/action`, { action: 'APPROVE' }), 'This expense could not be approved. Refresh the page and try again.')} className="rounded bg-[#1570EF] px-2 py-1 font-mono text-[10px] font-bold text-white">Approve</button>
                <button type="button" onClick={() => runAction(() => apiClient.patch(`/expenses/${claim._id}/action`, { action: 'REJECT', rejectionReason: 'Rejected while covering the manager.' }), 'This expense could not be rejected. Add a reason and try again.')} className="rounded border border-[#E4E7EC] px-2 py-1 font-mono text-[10px] font-bold">Reject</button>
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
        <h2 className="text-xs font-mono font-bold uppercase text-[#475467]">Loans waiting for manager approval</h2>
        {loans.length === 0 ? <p className="mt-2 text-xs text-[#475467]">No loan requests are waiting.</p> : null}
        <div className="mt-3 space-y-2">
          {loans.map((loan) => (
            <div key={loan._id} className="flex items-center justify-between gap-3 rounded border border-[#E4E7EC] px-3 py-2 text-xs">
              <span>{personName(loan.employeeId)} · {loan.requestType === 'SALARY_ADVANCE' ? 'Advance' : 'Loan'} · {loan.principal}</span>
              <span className="flex gap-2">
                <button type="button" onClick={() => runAction(() => apiClient.patch(`/loans/${loan._id}/approval`, { decision: 'APPROVED' }), 'This loan could not be approved. Refresh the page and try again.')} className="rounded bg-[#1570EF] px-2 py-1 font-mono text-[10px] font-bold text-white">Approve</button>
                <button type="button" onClick={() => runAction(() => apiClient.patch(`/loans/${loan._id}/approval`, { decision: 'REJECTED', rejectionReason: 'Rejected while covering the manager.' }), 'This loan could not be rejected. Add a reason and try again.')} className="rounded border border-[#E4E7EC] px-2 py-1 font-mono text-[10px] font-bold">Reject</button>
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
        <h2 className="text-xs font-mono font-bold uppercase text-[#475467]">Overtime waiting for approval</h2>
        {overtime.length === 0 ? <p className="mt-2 text-xs text-[#475467]">No overtime is waiting.</p> : null}
        <div className="mt-3 space-y-2">
          {overtime.map((row) => (
            <div key={row._id} className="flex items-center justify-between gap-3 rounded border border-[#E4E7EC] px-3 py-2 text-xs">
              <span>{personName(row.employeeId)} · {row.date} · {row.overtimeMinutes} min</span>
              <span className="flex gap-2">
                <button type="button" onClick={() => runAction(() => apiClient.patch(`/attendance/${row._id}/overtime`, { action: 'APPROVE' }), 'This overtime could not be approved. Refresh the page and try again.')} className="rounded bg-[#1570EF] px-2 py-1 font-mono text-[10px] font-bold text-white">Approve</button>
                <button type="button" onClick={() => runAction(() => apiClient.patch(`/attendance/${row._id}/overtime`, { action: 'REJECT' }), 'This overtime could not be rejected. Refresh the page and try again.')} className="rounded border border-[#E4E7EC] px-2 py-1 font-mono text-[10px] font-bold">Reject</button>
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
        <h2 className="text-xs font-mono font-bold uppercase text-[#475467]">Attendance corrections waiting for approval</h2>
        {corrections.length === 0 ? <p className="mt-2 text-xs text-[#475467]">No attendance corrections are waiting.</p> : null}
        <div className="mt-3 space-y-2">
          {corrections.map((row) => (
            <div key={row._id} className="flex items-center justify-between gap-3 rounded border border-[#E4E7EC] px-3 py-2 text-xs">
              <span>{personName(row.employeeId)} · {row.date} · {row.reason}</span>
              <span className="flex gap-2">
                <button type="button" onClick={() => runAction(() => apiClient.patch(`/attendance/corrections/${row._id}`, { action: 'APPROVE' }), 'This attendance correction could not be approved. Refresh the page and try again.')} className="rounded bg-[#1570EF] px-2 py-1 font-mono text-[10px] font-bold text-white">Approve</button>
                <button type="button" onClick={() => runAction(() => apiClient.patch(`/attendance/corrections/${row._id}`, { action: 'REJECT' }), 'This attendance correction could not be rejected. Refresh the page and try again.')} className="rounded border border-[#E4E7EC] px-2 py-1 font-mono text-[10px] font-bold">Reject</button>
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
        <h2 className="text-xs font-mono font-bold uppercase text-[#475467]">Shift swaps waiting for manager approval</h2>
        {swaps.length === 0 ? <p className="mt-2 text-xs text-[#475467]">No shift swaps are waiting.</p> : null}
        <div className="mt-3 space-y-2">
          {swaps.map((swap) => (
            <div key={swap._id} className="flex items-center justify-between gap-3 rounded border border-[#E4E7EC] px-3 py-2 text-xs">
              <span>{personName(swap.requesterId)} ↔ {personName(swap.targetEmployeeId)}</span>
              <span className="flex gap-2">
                <button type="button" onClick={() => runAction(() => apiClient.put(`/shift-swaps/${swap._id}/manager-approval`, { action: 'APPROVE' }), 'This shift swap could not be approved. Refresh the page and try again.')} className="rounded bg-[#1570EF] px-2 py-1 font-mono text-[10px] font-bold text-white">Approve</button>
                <button type="button" onClick={() => runAction(() => apiClient.put(`/shift-swaps/${swap._id}/manager-approval`, { action: 'REJECT' }), 'This shift swap could not be rejected. Refresh the page and try again.')} className="rounded border border-[#E4E7EC] px-2 py-1 font-mono text-[10px] font-bold">Reject</button>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
