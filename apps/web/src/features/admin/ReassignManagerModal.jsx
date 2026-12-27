import { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const employeeName = (employee) =>
  `${employee.firstName || ''} ${employee.lastName || ''}`.trim() || 'Unnamed employee';

export default function ReassignManagerModal({ employees, initialOldManagerId = '', onClose, onComplete }) {
  const [oldManagerId, setOldManagerId] = useState(initialOldManagerId);
  const [newManagerId, setNewManagerId] = useState('');
  const [reports, setReports] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const managers = useMemo(
    () => employees.filter((employee) => !['TERMINATED', 'RESIGNED', 'INACTIVE'].includes(employee.employmentStatus)),
    [employees]
  );
  const oldManager = managers.find((employee) => employee._id === oldManagerId);
  const newManager = managers.find((employee) => employee._id === newManagerId);
  const transferCount = selectedIds.length || reports.length;

  useEffect(() => {
    let cancelled = false;
    if (!oldManagerId) {
      return undefined;
    }

    const loadReports = async () => {
      try {
        setLoadingReports(true);
        setError('');
        const response = await apiClient.get(`/employees/manager/${oldManagerId}/direct-reports`);
        const list = response.data?.data?.employees || [];
        if (!cancelled) {
          setReports(list);
          setSelectedIds(list.map((employee) => employee._id));
        }
      } catch (requestError) {
        if (!cancelled) setError(requestError.response?.data?.message || 'Direct reports could not be loaded. Refresh the page and try again.');
      } finally {
        if (!cancelled) setLoadingReports(false);
      }
    };

    loadReports();
    return () => {
      cancelled = true;
    };
  }, [oldManagerId]);

  const toggleEmployee = (employeeId) => {
    setSelectedIds((current) =>
      current.includes(employeeId)
        ? current.filter((id) => id !== employeeId)
        : [...current, employeeId]
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!oldManagerId || !newManagerId || reports.length === 0) {
      setError('Select an old manager, a new manager, and a manager with active direct reports.');
      return;
    }

    try {
      setSubmitting(true);
      setError('');
      const response = await apiClient.patch('/employees/reassign-manager', {
        oldManagerId,
        newManagerId,
        employeeIds: selectedIds,
      });
      await onComplete(response.data?.data?.message || 'Direct reports now report to the new manager.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Direct reports could not be reassigned. Choose a new manager and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[#E4E7EC] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E4E7EC] bg-[#F8FAFC] px-6 py-4">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#475467]">ORG CONTROL // HIERARCHY TRANSFER</span>
            <h2 className="mt-1 text-lg font-serif font-bold text-[#101828]">Reassign Manager</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-xl text-[#475467] hover:text-[#101828]">&times;</button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6 text-xs">
          {error && <div className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 font-mono text-[#EE0000]">{error}</div>}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="font-mono text-[10px] font-bold uppercase text-[#475467]">
              Source (old manager)
              <SearchableSelect
                value={oldManagerId}
                onChange={(event) => {
                  setOldManagerId(event.target.value);
                  setNewManagerId('');
                  setReports([]);
                  setSelectedIds([]);
                }}
                className="mt-1 w-full rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-sans normal-case text-[#101828]"
              >
                <option value="">Select current manager...</option>
                {managers.map((manager) => <option key={manager._id} value={manager._id}>{employeeName(manager)}</option>)}
              </SearchableSelect>
            </label>
            <label className="font-mono text-[10px] font-bold uppercase text-[#475467]">
              Target (new manager)
              <SearchableSelect
                value={newManagerId}
                onChange={(event) => setNewManagerId(event.target.value)}
                className="mt-1 w-full rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-sans normal-case text-[#101828]"
              >
                <option value="">Select replacement manager...</option>
                {managers.filter((manager) => manager._id !== oldManagerId).map((manager) => (
                  <option key={manager._id} value={manager._id}>{employeeName(manager)}</option>
                ))}
              </SearchableSelect>
            </label>
          </div>

          <div className="rounded-lg border border-[#EFF4FF] bg-[#EFF4FF] p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-bold text-[#101828]">
                  {transferCount} Direct Reports will be transferred
                </p>
                <p className="mt-1 text-[11px] text-[#475467]">
                  Select individual employees below or transfer the complete preview.
                </p>
              </div>
              <span className="rounded-full bg-[#1570EF] px-2.5 py-1 font-mono text-[10px] font-bold text-white">{reports.length}</span>
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto rounded border border-[#E4E7EC]">
            {loadingReports ? (
              <p className="p-5 text-center font-mono text-[#475467]">Loading direct reports...</p>
            ) : reports.length === 0 ? (
              <p className="p-5 text-center font-mono text-[#475467]">No active direct reports found.</p>
            ) : reports.map((employee) => (
              <label key={employee._id} className="flex cursor-pointer items-center gap-3 border-b border-[#F2F4F7] px-4 py-2.5 last:border-0 hover:bg-[#F8FAFC]">
                <input type="checkbox" checked={selectedIds.includes(employee._id)} onChange={() => toggleEmployee(employee._id)} />
                <span className="flex-1">
                  <span className="block font-bold text-[#101828]">{employeeName(employee)}</span>
                  <span className="text-[10px] text-[#475467]">{employee.designation || 'Employee'} · {employee.employeeCode || 'No code'}</span>
                </span>
              </label>
            ))}
          </div>

          <div className="rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3 font-mono text-xs text-[#101828]">
            Transferring <strong>{transferCount} employees</strong> from <strong>{oldManager ? employeeName(oldManager) : '—'}</strong> to <strong>{newManager ? employeeName(newManager) : '—'}</strong>.
          </div>

          <div className="flex justify-end gap-2 border-t border-[#E4E7EC] pt-4">
            <button type="button" onClick={onClose} className="rounded border border-[#E4E7EC] bg-white px-4 py-2 font-mono text-xs font-bold text-[#101828]">CANCEL</button>
            <button type="submit" disabled={submitting || loadingReports || reports.length === 0} className="rounded bg-[#1570EF] px-4 py-2 font-mono text-xs font-bold text-white disabled:opacity-50">
              {submitting ? 'TRANSFERRING...' : 'CONFIRM TRANSFER'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
