import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';
import { formatAmount } from '../../lib/money.js';
import { PayslipViewerModal } from '../payroll/index.js';
import { localTodayIso } from '../../lib/localDate.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const STATUS_LABELS = {
  submitted: 'PENDING REVIEW',
  acknowledged: 'ACKNOWLEDGED',
  clearanceInProgress: 'CLEARANCE IN PROGRESS',
  cleared: 'CLEARED',
  settled: 'F&F SETTLED',
  exited: 'EXITED',
  rejected: 'WITHDRAWN / REJECTED',
};

const TYPE_LABELS = {
  'self-resignation': 'Resignation',
  'hr-termination': 'Termination',
};

const todayIso = () => localTodayIso();
const isoDay = (value) => {
  if (!value) return '';
  const raw = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '' : localTodayIso(parsed);
};

const emptyInitiate = () => ({
  employeeId: '',
  exitType: 'RESIGNATION',
  lastWorkingDate: todayIso(),
  reason: '',
});

export default function OffboardingManagementDesk() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [offboardings, setOffboardings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [selectedItem, setSelectedItem] = useState(null);
  const [checklist, setChecklist] = useState([]);
  const [exitAssets, setExitAssets] = useState([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(null);
  const [inspectSlip, setInspectSlip] = useState(null);

  // Start-exit modal
  const [employees, setEmployees] = useState([]);
  const [initiateOpen, setInitiateOpen] = useState(false);
  const [initiateForm, setInitiateForm] = useState(emptyInitiate);
  const [initiateError, setInitiateError] = useState('');

  // F&F options
  const [settleOptions, setSettleOptions] = useState({ encashLeaves: false, otherDeductions: '' });

  const fetchOffboardings = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get('/offboarding');
      setOffboardings(res.data?.data?.offboardings || []);
    } catch {
      setFeedback({ type: 'error', text: 'Offboarding records could not be loaded. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchEmployees = useCallback(async () => {
    try {
      const res = await apiClient.get('/employees?limit=500');
      const payload = res.data?.data || res.data || [];
      const list = Array.isArray(payload) ? payload : payload.employees || [];
      setEmployees(list);
    } catch {
      setEmployees([]);
    }
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => {
      fetchOffboardings();
      fetchEmployees();
    }, 0);
    return () => clearTimeout(timeout);
  }, [fetchOffboardings, fetchEmployees]);

  // Opened from Workforce Directory with ?employeeId=...
  useEffect(() => {
    const preselected = searchParams.get('employeeId');
    if (!preselected) return;
    const timeout = setTimeout(() => {
      setInitiateForm({ ...emptyInitiate(), employeeId: preselected });
      setInitiateError('');
      setInitiateOpen(true);
      setSearchParams({}, { replace: true });
    }, 0);
    return () => clearTimeout(timeout);
  }, [searchParams, setSearchParams]);

  const activeExitEmployeeIds = new Set(
    offboardings
      .filter((o) => !['exited', 'rejected'].includes(o.status))
      .map((o) => String(o.employeeId?._id || o.employeeId))
  );
  const exitableEmployees = employees.filter((e) =>
    !['RESIGNED', 'TERMINATED'].includes(e.employmentStatus) &&
    String(e.userId?.role || '').toUpperCase() !== 'COMPANY_ADMIN' &&
    !activeExitEmployeeIds.has(String(e._id))
  );

  const openInitiate = () => {
    setInitiateForm(emptyInitiate());
    setInitiateError('');
    setInitiateOpen(true);
  };

  const submitInitiate = async (event) => {
    event.preventDefault();
    if (!initiateForm.employeeId) {
      setInitiateError('Choose an employee.');
      return;
    }
    try {
      setActionLoading('initiate');
      setInitiateError('');
      const res = await apiClient.post('/offboarding/initiate', initiateForm);
      setInitiateOpen(false);
      setFeedback({ type: 'success', text: res.data?.message || 'Exit started.' });
      fetchOffboardings();
    } catch (err) {
      setInitiateError(err.response?.data?.message || 'The exit could not be started. Check the last working date and reason.');
    } finally {
      setActionLoading(null);
    }
  };

  const openDetails = async (offboarding) => {
    try {
      setDetailLoading(true);
      setSelectedItem(offboarding);
      setSettleOptions({ encashLeaves: false, otherDeductions: '' });
      const response = await apiClient.get(`/offboarding/${offboarding._id}/checklist`);
      setChecklist(response.data?.data?.checklist || []);
      setExitAssets(response.data?.data?.assets || []);
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Clearance checklist could not be loaded. Refresh the page and try again.' });
    } finally {
      setDetailLoading(false);
    }
  };

  const refreshSelected = async (id) => {
    const res = await apiClient.get('/offboarding');
    const list = res.data?.data?.offboardings || [];
    setOffboardings(list);
    const fresh = list.find((o) => o._id === id);
    if (fresh) setSelectedItem(fresh);
  };

  const handleAcknowledge = async (id, lastWorkingDate) => {
    try {
      setActionLoading(id);
      await apiClient.patch(`/offboarding/${id}/acknowledge`, {
        confirmedLastWorkingDate: lastWorkingDate || selectedItem?.lastWorkingDate,
      });
      setFeedback({ type: 'success', text: 'Resignation acknowledged. Last working day saved, so payroll will count salary only up to that date.' });
      if (selectedItem?._id === id) {
        await refreshSelected(id);
        const response = await apiClient.get(`/offboarding/${id}/checklist`);
        setChecklist(response.data?.data?.checklist || []);
        setExitAssets(response.data?.data?.assets || []);
      } else {
        fetchOffboardings();
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'This exit step could not be completed. Refresh the page and try again.' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleSettle = async (id) => {
    try {
      setActionLoading(id);
      setFeedback({ type: '', text: '' });
      const res = await apiClient.post(`/offboarding/${id}/settle`, {
        encashLeaves: settleOptions.encashLeaves,
        otherDeductions: Number(settleOptions.otherDeductions) || 0,
      });
      setFeedback({ type: 'success', text: res.data?.message || 'Final settlement payslip generated.' });
      await refreshSelected(id);
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Final settlement could not be generated. Check leave encashment and deductions, then try again.' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleCompleteExit = async (id) => {
    try {
      setActionLoading(id);
      const res = await apiClient.post(`/offboarding/${id}/complete-exit`, {});
      setFeedback({ type: 'success', text: res.data?.message || 'Final payroll generated for this employee, exit completed, and letters published.' });
      await refreshSelected(id);
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'The exit could not be completed. Finish clearance and settlement first.' });
    } finally {
      setActionLoading(null);
    }
  };

  const reloadChecklist = async (offboardingId) => {
    const response = await apiClient.get(`/offboarding/${offboardingId}/checklist`);
    setChecklist(response.data?.data?.checklist || []);
    setExitAssets(response.data?.data?.assets || []);
  };

  const handleChecklistUpdate = async (item, status) => {
    try {
      setActionLoading(item._id);
      await apiClient.patch(`/offboarding/checklist/${item._id}`, { status });
      setFeedback({ type: 'success', text: 'Clearance checklist updated.' });
      if (selectedItem) {
        await refreshSelected(selectedItem._id);
        await reloadChecklist(selectedItem._id);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'The clearance item could not be updated. Refresh the page and try again.' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleReturnAsset = async (assetId) => {
    try {
      setActionLoading(assetId);
      await apiClient.patch(`/assets/${assetId}/return`);
      setFeedback({ type: 'success', text: 'Asset marked returned.' });
      if (selectedItem) await reloadChecklist(selectedItem._id);
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'The asset return could not be saved. Try again.' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleReviewSettlement = async () => {
    const payslipId = ffPayslip?._id || ffPayslip;
    if (!payslipId) return;
    const note = window.prompt('Review note for this final settlement', 'Reviewed and accepted.');
    if (!note) return;
    try {
      setActionLoading(payslipId);
      const res = await apiClient.post(`/payslips/${payslipId}/review`, { note });
      setFeedback({ type: 'success', text: res.data?.message || 'Final settlement reviewed.' });
      if (selectedItem) await refreshSelected(selectedItem._id);
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'This review could not be saved. Refresh the page and try again.' });
    } finally {
      setActionLoading(null);
    }
  };

  const getArtifactUrl = (url) => {
    if (!url) return '';
    if (/^https?:\/\//i.test(url)) return url;
    const origin = (apiClient.defaults.baseURL || '').replace(/\/api\/v1\/?$/, '');
    return `${origin}${url.startsWith('/') ? url : `/${url}`}`;
  };

  // Why F&F cannot be generated yet (null = ready)
  const settlementBlocker = (item) => {
    if (!item) return 'Select an exit.';
    if (item.finalSettlementPayslipId) return null;
    if (!['clearanceInProgress', 'cleared', 'settled'].includes(item.status)) return 'Acknowledge the resignation first.';
    if (checklist.some((entry) => entry.status === 'pending')) return 'Complete the clearance checklist first.';
    if (isoDay(item.lastWorkingDate) > todayIso()) return `Available from the last working day (${isoDay(item.lastWorkingDate)}).`;
    return null;
  };

  const settlement = selectedItem?.settlementDetails || {};
  const ffPayslip = selectedItem?.finalSettlementPayslipId;
  const ffIssued = !!ffPayslip;
  const blocker = settlementBlocker(selectedItem);

  const openFinalSlip = async () => {
    const payslipId = ffPayslip?._id || ffPayslip;
    if (!payslipId) return;
    try {
      const res = await apiClient.get(`/payslips/${payslipId}`);
      setInspectSlip(res.data?.data || null);
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'The final payslip could not be opened. Refresh the page and try again.' });
    }
  };

  const inputClass = 'mt-1 w-full rounded border border-[#E4E7EC] bg-white px-2 py-2 text-xs normal-case font-sans text-[#101828]';
  const labelClass = 'text-[10px] font-mono font-bold uppercase text-[#475467]';

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-24">
      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center pb-4 border-b border-[#E4E7EC]">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
            HR GOVERNANCE // OFFBOARDING & SETTLEMENTS
          </span>
          <h1 className="text-2xl font-serif font-bold text-[#101828] mt-0.5">
            Offboarding & Exit Operations
          </h1>
          <p className="text-xs text-[#475467] mt-0.5">
            Resignations and terminations, clearance checklists, Full & Final settlement payslips, and exit letters.
          </p>
        </div>
        <button
          type="button"
          onClick={openInitiate}
          className="self-start sm:self-auto px-4 py-2 bg-[#101828] hover:bg-black text-white text-xs font-mono font-bold rounded cursor-pointer"
        >
          + INITIATE EXIT / OFFBOARDING
        </button>
      </div>

      {feedback.text && (
        <div className={`p-3 rounded text-xs font-mono border ${
          feedback.type === 'success' ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]' : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
        }`}>
          {feedback.text}
        </div>
      )}

      {/* Offboarding Table */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-2xs space-y-4">
        <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#475467]">
          EXIT CYCLES ({offboardings.length})
        </h3>

        {loading ? (
          <div className="py-12 text-center text-xs font-mono text-[#475467]">Loading offboarding records...</div>
        ) : offboardings.length === 0 ? (
          <div className="py-12 text-center text-xs font-mono text-[#475467]">
            No resignations or exits yet. Employees can submit a resignation from their dashboard, or use “Initiate exit” above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E7EC] text-[#475467] font-mono text-[10px] uppercase">
                  <th className="p-3">Employee</th>
                  <th className="p-3">Type</th>
                  <th className="p-3">Reason</th>
                  <th className="p-3">LWD</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F4F7]">
                {offboardings.map((o) => (
                  <tr key={o._id} onClick={() => openDetails(o)} className="cursor-pointer hover:bg-[#F8FAFC]">
                    <td className="p-3 font-bold text-[#101828]">
                      {o.employeeId?.firstName} {o.employeeId?.lastName}
                      <span className="block text-[10px] font-mono text-[#475467] font-normal">
                        {o.employeeId?.employeeId ? `${o.employeeId.employeeId} • ` : ''}{o.employeeId?.email}
                      </span>
                    </td>
                    <td className="p-3 font-mono text-[11px] uppercase">{TYPE_LABELS[o.initiatedType] || o.initiatedType}</td>
                    <td className="p-3 max-w-xs truncate" title={o.reason}>{o.reason}</td>
                    <td className="p-3 font-mono">{isoDay(o.lastWorkingDate)}</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border border-[#E4E7EC] ${
                        o.status === 'submitted' ? 'bg-[#FFF4CC] text-[#8A6100]' : o.status === 'rejected' ? 'bg-[#F2F4F7] text-[#475467]' : 'bg-[#EFF4FF] text-[#1570EF]'
                      }`}>
                        {STATUS_LABELS[o.status] || o.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="p-3 text-right space-x-2 whitespace-nowrap">
                      {o.status === 'submitted' && (
                        <button
                          onClick={(event) => { event.stopPropagation(); handleAcknowledge(o._id, o.lastWorkingDate); }}
                          disabled={actionLoading === o._id}
                          className="px-2.5 py-1 bg-[#101828] text-white font-mono rounded text-[10px] cursor-pointer"
                        >
                          Acknowledge
                        </button>
                      )}
                      {['clearanceInProgress', 'cleared'].includes(o.status) && !o.finalSettlementPayslipId && (
                        <button
                          onClick={(event) => { event.stopPropagation(); openDetails(o); }}
                          className="px-2.5 py-1 bg-[#1570EF] text-white font-mono rounded text-[10px] cursor-pointer"
                        >
                          F&F Settlement
                        </button>
                      )}
                      {['cleared', 'settled'].includes(o.status) && (
                        <button
                          onClick={(event) => { event.stopPropagation(); handleCompleteExit(o._id); }}
                          disabled={actionLoading === o._id}
                          className="px-2.5 py-1 bg-[#1570EF] text-white font-mono rounded text-[10px] cursor-pointer"
                        >
                          Complete Exit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Initiate exit modal */}
      {initiateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={submitInitiate} className="w-full max-w-lg rounded-lg border border-[#E4E7EC] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E4E7EC] bg-[#F8FAFC] px-5 py-4">
              <div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">EXIT GOVERNANCE</span>
                <h2 className="mt-1 text-lg font-serif font-bold">Initiate exit / offboarding</h2>
              </div>
              <button type="button" onClick={() => setInitiateOpen(false)} className="p-1 text-xl text-[#475467]">&times;</button>
            </div>
            <div className="space-y-3 p-5">
              {initiateError && <div className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-2.5 text-xs text-[#EE0000]">{initiateError}</div>}
              <label className={`${labelClass} block`}>
                Employee *
                <SearchableSelect
                  value={initiateForm.employeeId}
                  onChange={(e) => setInitiateForm({ ...initiateForm, employeeId: e.target.value })}
                  className={inputClass}
                >
                  <option value="">Select an active employee…</option>
                  {exitableEmployees.map((e) => (
                    <option key={e._id} value={e._id}>
                      {e.firstName} {e.lastName}{e.employeeId ? ` (${e.employeeId})` : ''}{e.designation ? ` — ${e.designation}` : ''}
                    </option>
                  ))}
                </SearchableSelect>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className={`${labelClass} block`}>
                  Exit type
                  <SearchableSelect
                    value={initiateForm.exitType}
                    onChange={(e) => setInitiateForm({ ...initiateForm, exitType: e.target.value })}
                    className={inputClass}
                  >
                    <option value="RESIGNATION">Resignation (on behalf)</option>
                    <option value="TERMINATION">Termination</option>
                  </SearchableSelect>
                </label>
                <label className={`${labelClass} block`}>
                  Last working date *
                  <input
                    type="date"
                    required
                    value={initiateForm.lastWorkingDate}
                    onChange={(e) => setInitiateForm({ ...initiateForm, lastWorkingDate: e.target.value })}
                    className={inputClass}
                  />
                </label>
              </div>
              <label className={`${labelClass} block`}>
                Reason
                <textarea
                  rows={3}
                  value={initiateForm.reason}
                  onChange={(e) => setInitiateForm({ ...initiateForm, reason: e.target.value })}
                  placeholder={initiateForm.exitType === 'TERMINATION' ? 'e.g. Policy violation, role redundancy…' : 'e.g. Relocation, higher studies…'}
                  className={inputClass}
                />
              </label>
              <p className="text-[11px] text-[#475467]">
                The exit starts straight in clearance. After the checklist is done and the last working day has arrived, generate the Full & Final payslip from the exit record.
              </p>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#E4E7EC] px-5 py-3">
              <button type="button" onClick={() => setInitiateOpen(false)} className="rounded border border-[#E4E7EC] px-3 py-2 text-[10px] font-mono font-bold">CANCEL</button>
              <button type="submit" disabled={actionLoading === 'initiate'} className="rounded bg-[#101828] px-3 py-2 text-[10px] font-mono font-bold text-white disabled:opacity-50">
                {actionLoading === 'initiate' ? 'STARTING…' : 'START EXIT'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Detail modal */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-[#E4E7EC] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E4E7EC] bg-[#F8FAFC] px-5 py-4">
              <div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">EXIT GOVERNANCE // {TYPE_LABELS[selectedItem.initiatedType] || 'EXIT'}</span>
                <h2 className="mt-1 text-lg font-serif font-bold">{selectedItem.employeeId?.firstName} {selectedItem.employeeId?.lastName}</h2>
              </div>
              <button type="button" onClick={() => setSelectedItem(null)} className="p-1 text-xl text-[#475467]">&times;</button>
            </div>
            <div className="space-y-5 p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <label className={labelClass}>Resignation date<input disabled value={isoDay(selectedItem.resignationDate)} className="mt-1 w-full rounded border border-[#E4E7EC] bg-[#F2F4F7] px-2 py-2 text-xs" /></label>
                <label className={labelClass}>Last working date
                  <input
                    type="date"
                    disabled={selectedItem.status !== 'submitted'}
                    value={isoDay(selectedItem.lastWorkingDate)}
                    onChange={(event) => setSelectedItem((current) => ({ ...current, lastWorkingDate: event.target.value }))}
                    className="mt-1 w-full rounded border border-[#E4E7EC] px-2 py-2 text-xs disabled:bg-[#F2F4F7]"
                  />
                </label>
                <div><span className={labelClass}>Status</span><p className="mt-1 rounded bg-[#EFF4FF] px-2 py-2 text-xs font-mono font-bold text-[#1570EF]">{STATUS_LABELS[selectedItem.status] || selectedItem.status}</p></div>
                <div><span className={labelClass}>Reason</span><p className="mt-1 px-1 py-2 text-xs text-[#475467]">{selectedItem.reason}</p></div>
              </div>

              <section className="rounded border border-[#E4E7EC] p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">Clearance checklist</h3>
                  <span className="text-xs font-mono text-[#1570EF]">{checklist.filter((item) => item.status !== 'pending').length}/{checklist.length} complete</span>
                </div>
                {detailLoading ? <p className="text-xs text-[#475467]">Loading checklist...</p> : checklist.length === 0 ? (
                  <p className="text-xs text-[#475467]">{selectedItem.status === 'submitted' ? 'The checklist is created when HR acknowledges the resignation.' : 'No checklist items found.'}</p>
                ) : (
                  <div className="space-y-2">
                    {checklist.map((item) => {
                      const assignedAssets = exitAssets.filter((asset) => asset.status === 'ASSIGNED');
                      const blockAssetComplete = item.itemType === 'assetReturn' && assignedAssets.length > 0 && item.status !== 'completed';
                      return (
                      <div key={item._id} className="rounded border border-[#F2F4F7] p-3 space-y-2">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <p className="text-xs font-bold">{item.title || item.itemType}</p>
                            <p className="text-[11px] text-[#475467]">{item.description}</p>
                          </div>
                          <button
                            type="button"
                            disabled={actionLoading === item._id || item.status === 'completed' || ffIssued || blockAssetComplete}
                            onClick={() => handleChecklistUpdate(item, item.status === 'pending' ? 'completed' : 'pending')}
                            className={`rounded px-3 py-1.5 text-[10px] font-mono font-bold ${item.status === 'completed' ? 'bg-[#EFF4FF] text-[#1570EF]' : 'bg-[#1570EF] text-white disabled:opacity-50'}`}
                          >
                            {item.status === 'completed' ? 'COMPLETED' : 'MARK COMPLETE'}
                          </button>
                        </div>
                        {item.itemType === 'assetReturn' && (
                          <div className="space-y-1.5">
                            {exitAssets.length === 0 ? (
                              <p className="text-[11px] text-[#475467]">This employee has no assets in the asset register.</p>
                            ) : exitAssets.map((asset) => (
                              <div key={asset._id} className="flex flex-col gap-2 rounded border border-[#E4E7EC] bg-[#F8FAFC] px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                  <p className="text-xs font-bold text-[#101828]">{asset.name}</p>
                                  <p className="text-[10px] font-mono text-[#475467]">
                                    {asset.assetType}{asset.serialNumber ? ` · ${asset.serialNumber}` : ''} · {asset.status === 'RETURNED' ? 'RETURNED' : 'ASSIGNED'}
                                  </p>
                                </div>
                                {asset.status === 'ASSIGNED' && selectedItem.status !== 'exited' && (
                                  <button
                                    type="button"
                                    disabled={actionLoading === asset._id}
                                    onClick={() => handleReturnAsset(asset._id)}
                                    className="rounded border border-[#E4E7EC] bg-white px-2.5 py-1 text-[10px] font-mono font-bold text-[#1570EF]"
                                  >
                                    MARK RETURNED
                                  </button>
                                )}
                              </div>
                            ))}
                            {blockAssetComplete && (
                              <p className="text-[11px] font-mono text-[#8A6100]">Return every assigned asset before marking this item complete.</p>
                            )}
                          </div>
                        )}
                      </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Full & Final settlement */}
              {['clearanceInProgress', 'cleared', 'settled', 'exited'].includes(selectedItem.status) && (
                <section className={`rounded border p-4 ${settlement.isNegativeBalance ? 'border-[#F7D4D6] bg-[#FDF2F3]' : 'border-[#EFF4FF] bg-[#F3F8FF]'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#1570EF]">Full & Final (F&F) settlement</h3>
                    {ffIssued && <span className="rounded bg-[#1570EF] px-2 py-0.5 text-[10px] font-mono font-bold text-white">PAYSLIP ISSUED</span>}
                  </div>

                  {ffIssued ? (
                    <>
                      <p className="mt-1 text-[11px] text-[#475467]">
                        Paid {settlement.payableDays ?? ffPayslip?.payableDays} of {settlement.totalBasisDays ?? ffPayslip?.totalBasisDays} days up to the last working day. This employee is skipped by the regular monthly payroll, so they are not paid twice.
                      </p>
                      <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                        <p>Pro-rata gross <b className="block font-mono">{formatAmount(settlement.proratedGrossSalary)}</b></p>
                        <p>Expense claims <b className="block font-mono">{formatAmount(settlement.expenseReimbursement)}</b></p>
                        <p>Leave encashment <b className="block font-mono">{formatAmount(settlement.leaveEncashmentAmount)}</b></p>
                        <p>Unpaid leave / absences <b className="block font-mono">-{formatAmount(settlement.unpaidLeaveDeduction)}</b></p>
                        <p>Late / early fines <b className="block font-mono">-{formatAmount(settlement.attendanceDeduction)}</b></p>
                        <p>Loan recovered <b className="block font-mono">-{formatAmount(settlement.outstandingLoanDeduction)}</b></p>
                        <p>Total deductions <b className="block font-mono">-{formatAmount(settlement.totalDeductions)}</b></p>
                        <p>Net settlement <b className="block font-mono text-[#1570EF]">{formatAmount(settlement.netSettlementAmount)} PKR</b></p>
                      </div>
                      {Number(settlement.loanStillOutstanding) > 0 && (
                        <p className="mt-3 font-bold text-[#EE0000] text-xs">
                          Employee still owes {formatAmount(settlement.loanStillOutstanding)} PKR on loans after settlement. Manual recovery is required.
                        </p>
                      )}
                      {ffPayslip?.status === 'NEEDS_REVIEW' && (
                        <p className="mt-3 text-xs font-bold text-[#8A6100]">
                          This final payslip needs review{ffPayslip.reviewReason ? `: ${ffPayslip.reviewReason}` : '.'} Exit cannot complete until it is reviewed on Payroll & Compensation.
                        </p>
                      )}
                      <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={openFinalSlip}
                        className="rounded border border-[#E4E7EC] px-3 py-2 text-[10px] font-mono font-bold text-[#1570EF]"
                      >
                        VIEW FINAL SALARY SLIP
                      </button>
                      {ffPayslip?.status === 'NEEDS_REVIEW' && (
                        <button
                          type="button"
                          onClick={handleReviewSettlement}
                          className="rounded bg-[#1570EF] px-3 py-2 text-[10px] font-mono font-bold text-white"
                        >
                          MARK REVIEWED
                        </button>
                      )}
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="mt-1 text-[11px] text-[#475467]">
                        Generates one payslip for this employee only: pro-rata basic + allowances from the 1st of the month to the last working day, plus approved expense claims, minus unpaid leave / absences, late fines and outstanding loans. It is emailed to the employee and the monthly payroll will skip them.
                      </p>
                      <div className="mt-3 flex flex-wrap items-end gap-4 text-xs">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={settleOptions.encashLeaves}
                            onChange={(e) => setSettleOptions({ ...settleOptions, encashLeaves: e.target.checked })}
                          />
                          Encash unused paid leave
                        </label>
                        <label className={labelClass}>
                          Other deductions (PKR)
                          <input
                            type="number"
                            min="0"
                            value={settleOptions.otherDeductions}
                            onChange={(e) => setSettleOptions({ ...settleOptions, otherDeductions: e.target.value })}
                            placeholder="0"
                            className={`${inputClass} w-36`}
                          />
                        </label>
                      </div>
                      {blocker && <p className="mt-3 text-[11px] font-mono text-[#8A6100]">⏳ {blocker}</p>}
                    </>
                  )}
                </section>
              )}

              <div className="flex flex-wrap justify-end gap-2 border-t border-[#E4E7EC] pt-4">
                <div className="mr-auto flex flex-wrap gap-2">
                  {selectedItem.resignationAcceptanceUrl && <a href={getArtifactUrl(selectedItem.resignationAcceptanceUrl)} target="_blank" rel="noreferrer" className="rounded border border-[#E4E7EC] px-3 py-2 text-[10px] font-mono font-bold text-[#1570EF]">RESIGNATION LETTER</a>}
                  {selectedItem.relievingLetterUrl && <a href={getArtifactUrl(selectedItem.relievingLetterUrl)} target="_blank" rel="noreferrer" className="rounded border border-[#E4E7EC] px-3 py-2 text-[10px] font-mono font-bold text-[#1570EF]">RELIEVING LETTER</a>}
                  {selectedItem.experienceLetterUrl && <a href={getArtifactUrl(selectedItem.experienceLetterUrl)} target="_blank" rel="noreferrer" className="rounded border border-[#E4E7EC] px-3 py-2 text-[10px] font-mono font-bold text-[#1570EF]">EXPERIENCE LETTER</a>}
                </div>
                {selectedItem.status === 'submitted' && (
                  <button type="button" onClick={() => handleAcknowledge(selectedItem._id, selectedItem.lastWorkingDate)} disabled={actionLoading === selectedItem._id} className="rounded bg-[#101828] px-3 py-2 text-[10px] font-mono font-bold text-white">
                    ACKNOWLEDGE & START CLEARANCE
                  </button>
                )}
                {['clearanceInProgress', 'cleared'].includes(selectedItem.status) && !ffIssued && (
                  <button
                    type="button"
                    onClick={() => handleSettle(selectedItem._id)}
                    disabled={actionLoading === selectedItem._id || !!blocker}
                    title={blocker || ''}
                    className="rounded bg-[#1570EF] px-3 py-2 text-[10px] font-mono font-bold text-white disabled:opacity-50"
                  >
                    {actionLoading === selectedItem._id ? 'GENERATING…' : 'GENERATE FINAL SETTLEMENT (F&F) PAYSLIP'}
                  </button>
                )}
                {['cleared', 'settled'].includes(selectedItem.status) && (
                  <button type="button" onClick={() => handleCompleteExit(selectedItem._id)} disabled={actionLoading === selectedItem._id} className="rounded bg-[#1570EF] px-3 py-2 text-[10px] font-mono font-bold text-white">
                    COMPLETE EXIT & GENERATE FINAL PAYROLL
                  </button>
                )}
                <button type="button" onClick={() => setSelectedItem(null)} className="rounded border border-[#E4E7EC] px-3 py-2 text-[10px] font-mono font-bold">CLOSE</button>
              </div>
            </div>
          </div>
        </div>
      )}
      <PayslipViewerModal slip={inspectSlip} onClose={() => setInspectSlip(null)} />
    </div>
  );
}
