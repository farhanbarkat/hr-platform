import { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { PERMISSIONS } from '../../config/permissions.js';
import { bestFingerprintMatch, captureFingerprint, probeFingerprintReader } from '../../lib/secugenClient.js';

export default function AttendanceKiosk() {
  const { hasPermission, isSuperAdmin, user } = useAuth();
  const canMarkOthers = isSuperAdmin
    || hasPermission(PERMISSIONS.ATTENDANCE.MARK_FOR_OTHERS)
    || hasPermission(PERMISSIONS.ATTENDANCE.UPDATE)
    || ['HR', 'COMPANY_ADMIN', 'ADMIN'].includes(String(user?.role || '').toUpperCase());
  const canEnroll = isSuperAdmin || hasPermission(PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC);

  const [query, setQuery] = useState('');
  const [employees, setEmployees] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [readerReady, setReaderReady] = useState(false);
  const [readerMessage, setReaderMessage] = useState('Checking the laptop fingerprint reader.');

  const selected = useMemo(
    () => employees.find((employee) => String(employee._id) === String(selectedId)) || null,
    [employees, selectedId]
  );

  const loadEmployees = async (search = query) => {
    const res = await apiClient.get('/attendance/biometric/employees', { params: { q: search } });
    const rows = res.data?.data || [];
    setEmployees(rows);
    if (!selectedId && rows[0]) setSelectedId(rows[0]._id);
  };

  const checkReader = async () => {
    const result = await probeFingerprintReader();
    setReaderReady(result.ready);
    setReaderMessage(result.ready
      ? `SecuGen reader service is ready at ${result.service}.`
      : result.message);
    return result.ready;
  };

  useEffect(() => {
    loadEmployees('').catch((err) => setError(err.response?.data?.message || err.message));
    checkReader();
  }, []);

  const runCapture = async () => {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (!selected) throw new Error('Select an employee first.');
      const reader = await probeFingerprintReader();
      setReaderReady(reader.ready);
      setReaderMessage(reader.ready ? `SecuGen reader service is ready at ${reader.service}.` : reader.message);
      if (!reader.ready) throw new Error(reader.message);
      setStatus('Place the finger on the SecuGen reader.');
      const capture = await captureFingerprint();
      setPreview(capture.imageBase64 ? `data:image/bmp;base64,${capture.imageBase64}` : '');
      return capture;
    } catch (err) {
      setStatus('');
      throw err;
    } finally {
      setBusy(false);
    }
  };

  const enroll = async () => {
    try {
      const capture = await runCapture();
      setBusy(true);
      await apiClient.post('/attendance/biometric/enroll', {
        employeeId: selected._id,
        fingerIndex: 1,
        templateFormat: 'ISO',
        template: capture.template,
      });
      setStatus(`Fingerprint enrolled for ${selected.firstName} ${selected.lastName || ''}.`);
      await loadEmployees();
    } catch (err) {
      setStatus('');
      setError(err.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const punch = async (direction) => {
    try {
      const capture = await runCapture();
      setBusy(true);
      const enrolled = await apiClient.get(`/attendance/biometric/enrollments/${selected._id}`);
      const templates = enrolled.data?.data?.templates || [];
      const threshold = enrolled.data?.data?.matchThreshold || 100;
      if (!templates.length) {
        throw new Error('This employee has no enrolled fingerprint.');
      }
      const score = await bestFingerprintMatch(capture.template, templates);
      if (score < threshold) {
        throw new Error(`Fingerprint did not match. Score ${score}, required ${threshold}.`);
      }
      const result = await apiClient.post('/attendance/biometric/punch', {
        employeeId: selected._id,
        direction,
        matchScore: score,
        photoBase64: capture.imageBase64,
        photoMime: capture.imageMime,
      });
      setStatus(result.data?.message || 'Attendance recorded.');
    } catch (err) {
      setError(err.response?.data?.message || err.message);
      setStatus('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-[#171717]">Fingerprint Attendance</h1>
        <p className="mt-1 text-sm text-[#4D4D4D]">
          Laptop attendance uses a SecuGen USB reader and stores the captured finger image with the punch.
        </p>
      </div>

      <div className={`rounded-lg border p-4 text-sm ${readerReady ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#0F766E]' : 'border-[#F7D4D6] bg-[#FFF5F5] text-[#171717]'}`}>
        <div className="font-semibold">{readerReady ? 'Reader ready' : 'Reader setup required'}</div>
        <p className="mt-1">{readerMessage}</p>
        <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold">
          <a href="https://webapi.secugen.com/" target="_blank" rel="noreferrer">Download SecuGen WebAPI</a>
          <a href="https://localhost:8000" target="_blank" rel="noreferrer">Open local reader service</a>
          <button type="button" onClick={() => checkReader()} className="font-semibold">Check again</button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <div className="rounded-lg border border-[#EBEBEB] bg-white p-4">
          {canMarkOthers ? (
            <div className="mb-3 flex gap-2">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search name or code"
                className="w-full rounded border border-[#EBEBEB] px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => loadEmployees().catch((err) => setError(err.message))}
                className="rounded bg-[#171717] px-3 py-2 text-xs font-semibold text-white"
              >
                Find
              </button>
            </div>
          ) : null}
          <div className="max-h-[420px] space-y-1 overflow-y-auto">
            {employees.map((employee) => (
              <button
                key={employee._id}
                type="button"
                onClick={() => setSelectedId(employee._id)}
                className={`w-full rounded px-3 py-2 text-left text-sm ${
                  String(selectedId) === String(employee._id) ? 'bg-[#F2F2F2] font-semibold' : 'hover:bg-[#FAFAFA]'
                }`}
              >
                <div>{employee.firstName} {employee.lastName}</div>
                <div className="font-mono text-[11px] text-[#4D4D4D]">
                  {employee.employeeId} · {employee.enrolledFingers ? 'Finger enrolled' : 'No finger enrolled'}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-[#EBEBEB] bg-white p-5">
          <div className="text-sm font-semibold text-[#171717]">
            {selected ? `${selected.firstName} ${selected.lastName || ''}` : 'Select an employee'}
          </div>
          <div className="mt-1 font-mono text-xs text-[#4D4D4D]">
            {selected?.employeeId || 'Employee code is the gate-device PIN'}
          </div>

          {preview ? (
            <img src={preview} alt="Captured fingerprint" className="mt-4 h-40 rounded border border-[#EBEBEB] bg-black object-contain" />
          ) : (
            <div className="mt-4 flex h-40 items-center justify-center rounded border border-dashed border-[#EBEBEB] text-xs text-[#4D4D4D]">
              Finger image appears here after a scan
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={busy || !selected} onClick={() => punch('IN')} className="rounded bg-[#171717] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
              Check in
            </button>
            <button type="button" disabled={busy || !selected} onClick={() => punch('OUT')} className="rounded border border-[#171717] px-4 py-2 text-xs font-semibold text-[#171717] disabled:opacity-50">
              Check out
            </button>
            <button type="button" disabled={busy || !selected} onClick={() => punch('AUTO')} className="rounded border border-[#EBEBEB] px-4 py-2 text-xs font-semibold text-[#171717] disabled:opacity-50">
              Auto punch
            </button>
            {canEnroll ? (
              <button type="button" disabled={busy || !selected} onClick={enroll} className="rounded border border-[#EBEBEB] px-4 py-2 text-xs font-semibold text-[#171717] disabled:opacity-50">
                Enroll finger
              </button>
            ) : null}
          </div>

          {status ? <p className="mt-3 text-sm text-[#0F766E]">{status}</p> : null}
          {error ? <p className="mt-3 text-sm text-[#EE0000]">{error}</p> : null}
        </div>
      </div>
    </div>
  );
}
