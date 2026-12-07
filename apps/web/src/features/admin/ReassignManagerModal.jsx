import { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';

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
        if (!cancelled) setError(requestError.response?.data?.message || 'Unable to load direct reports.');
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
      await onComplete(response.data?.data?.message || 'Direct reports reassigned successfully.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to reassign direct reports.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[#EBEBEB] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#EBEBEB] bg-[#FAFAFA] px-6 py-4">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#4D4D4D]">ORG CONTROL // HIERARCHY TRANSFER</span>
            <h2 className="mt-1 text-lg font-serif font-bold text-[#171717]">Reassign Manager</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-xl text-[#4D4D4D] hover:text-[#171717]">&times;</button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6 text-xs">
          {error && <div className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 font-mono text-[#EE0000]">{error}</div>}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="font-mono text-[10px] font-bold uppercase text-[#4D4D4D]">
              Source (old manager)
              <select
                value={oldManagerId}
                onChange={(event) => {
                  setOldManagerId(event.target.value);
                  setNewManagerId('');
                  setReports([]);
                  setSelectedIds([]);
                }}
                className="mt-1 w-full rounded border border-[#EBEBEB] bg-white px-3 py-2 text-xs font-sans normal-case text-[#171717]"
              >
                <option value="">Select current manager...</option>
                {managers.map((manager) => <option key={manager._id} value={manager._id}>{employeeName(manager)}</option>)}
              </select>
            </label>
            <label className="font-mono text-[10px] font-bold uppercase text-[#4D4D4D]">
              Target (new manager)
              <select
                value={newManagerId}
                onChange={(event) => setNewManagerId(event.target.value)}
                className="mt-1 w-full rounded border border-[#EBEBEB] bg-white px-3 py-2 text-xs font-sans normal-case text-[#171717]"
              >
                <option value="">Select replacement manager...</option>
                {managers.filter((manager) => manager._id !== oldManagerId).map((manager) => (
                  <option key={manager._id} value={manager._id}>{employeeName(manager)}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="rounded-lg border border-[#D3E5FF] bg-[#D3E5FF] p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-bold text-[#171717]">
                  {transferCount} Direct Reports will be transferred
                </p>
                <p className="mt-1 text-[11px] text-[#4D4D4D]">
                  Select individual employees below or transfer the complete preview.
                </p>
              </div>
              <span className="rounded-full bg-[#0070F3] px-2.5 py-1 font-mono text-[10px] font-bold text-white">{reports.length}</span>
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto rounded border border-[#EBEBEB]">
            {loadingReports ? (
              <p className="p-5 text-center font-mono text-[#4D4D4D]">Loading direct reports...</p>
            ) : reports.length === 0 ? (
              <p className="p-5 text-center font-mono text-[#4D4D4D]">No active direct reports found.</p>
            ) : reports.map((employee) => (
              <label key={employee._id} className="flex cursor-pointer items-center gap-3 border-b border-[#F5F5F5] px-4 py-2.5 last:border-0 hover:bg-[#FAFAFA]">
                <input type="checkbox" checked={selectedIds.includes(employee._id)} onChange={() => toggleEmployee(employee._id)} />
                <span className="flex-1">
                  <span className="block font-bold text-[#171717]">{employeeName(employee)}</span>
                  <span className="text-[10px] text-[#4D4D4D]">{employee.designation || 'Employee'} · {employee.employeeCode || 'No code'}</span>
                </span>
              </label>
            ))}
          </div>

          <div className="rounded border border-[#EBEBEB] bg-[#FAFAFA] p-3 font-mono text-xs text-[#171717]">
            Transferring <strong>{transferCount} employees</strong> from <strong>{oldManager ? employeeName(oldManager) : '—'}</strong> to <strong>{newManager ? employeeName(newManager) : '—'}</strong>.
          </div>

          <div className="flex justify-end gap-2 border-t border-[#EBEBEB] pt-4">
            <button type="button" onClick={onClose} className="rounded border border-[#EBEBEB] bg-white px-4 py-2 font-mono text-xs font-bold text-[#171717]">CANCEL</button>
            <button type="submit" disabled={submitting || loadingReports || reports.length === 0} className="rounded bg-[#0070F3] px-4 py-2 font-mono text-xs font-bold text-white disabled:opacity-50">
              {submitting ? 'TRANSFERRING...' : 'CONFIRM TRANSFER'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
