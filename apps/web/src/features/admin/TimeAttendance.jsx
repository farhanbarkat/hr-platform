import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { PERMISSIONS } from '../../config/permissions.js';
import { zonedTodayIso } from '../../lib/localDate.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useLiveRefresh } from '../../hooks/useLiveRefresh.js';

export default function TimeAttendance() {
  const { user, isSuperAdmin, hasPermission } = useAuth();
  const [searchParams] = useSearchParams();
  const companyToday = zonedTodayIso(user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi');
  const requestedDate = searchParams.get('date');
  
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(
    /^\d{4}-\d{2}-\d{2}$/.test(String(requestedDate || '')) ? requestedDate : companyToday
  );

  useEffect(() => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(requestedDate || ''))) setSelectedDate(requestedDate);
  }, [requestedDate]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [corrections, setCorrections] = useState([]);
  const [overtimeRows, setOvertimeRows] = useState([]);
  const [feedback, setFeedback] = useState('');

  const canManage = isSuperAdmin || ['COMPANY_ADMIN', 'ADMIN', 'HR'].includes(user?.role) || hasPermission(PERMISSIONS.ATTENDANCE.UPDATE);

  const fetchAttendance = async ({ silent = false } = {}) => {
    try {
      if (!silent) setLoading(true);
      setFeedback('');
      if (canManage) {
        await apiClient.post('/attendance/flag-missing-checkouts', {}).catch(() => {});
      }
      const res = await apiClient.get(`/attendance?date=${selectedDate}&includeMissing=1&limit=200`);
      if (!res?.data) throw new Error('Access denied or data unavailable');
      const raw = res.data?.data || res.data || [];
      const list = Array.isArray(raw) ? raw : (raw.records || raw.data || []);
      setRecords(list);
      const [correctionRes, overtimeRes] = await Promise.all([
        apiClient.get('/attendance/corrections?status=PENDING').catch(() => ({ data: { data: [] } })),
        apiClient.get('/attendance/overtime/pending').catch(() => ({ data: { data: [] } })),
      ]);
      setCorrections(correctionRes.data?.data || []);
      setOvertimeRows(overtimeRes.data?.data || []);
    } catch (err) {
      console.error('Attendance ledger could not be loaded. Refresh the page and try again.', err);
      setRecords([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAttendance();
  }, [selectedDate]);

  useLiveRefresh(() => fetchAttendance({ silent: true }));

  // Format HH:MM AM/PM safely
  const formatTime = (dateStr) => {
    if (!dateStr) return '--:--';
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? '--:--' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  // Metrics calculation
  const onFloorCount = records.filter((r) => r.checkInTime && !r.checkOutTime).length;
  const lateCount = records.filter((r) => Number(r.lateMinutes) > 0 || r.status === 'LATE').length;
  const missingCount = records.filter((r) => r.status === 'MISSING_CHECKOUT').length;

  const filteredRecords = records.filter((rec) => {
    const term = search.toLowerCase();
    const empName = `${rec.employeeId?.firstName || ''} ${rec.employeeId?.lastName || ''}`.toLowerCase();
    const empCode = (rec.employeeId?.employeeCode || rec.employeeId?.employeeId || '').toLowerCase();
    const matchesSearch = empName.includes(term) || empCode.includes(term);

    const matchesStatus = statusFilter === 'ALL' || rec.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const waiveLate = async (record) => {
    const reason = window.prompt('Reason for waiving this late arrival');
    if (!reason) return;
    try {
      setFeedback('');
      await apiClient.post(`/attendance/${record._id}/waive-late`, { reason });
      setFeedback('Late arrival waived. Payroll will ignore this late for the open month.');
      await fetchAttendance({ silent: true });
    } catch (err) {
      setFeedback(err.response?.data?.message || 'Late arrival could not be waived.');
    }
  };

  const reviewCorrection = async (id, action, date) => {
    try {
      setFeedback('');
      await apiClient.patch(`/attendance/corrections/${id}`, { action });
      if (action === 'APPROVE' && date && date !== selectedDate) {
        setSelectedDate(date);
        return;
      }
      await fetchAttendance();
    } catch (err) {
      setFeedback(err.response?.data?.message || 'This attendance correction could not be reviewed. Refresh the page and try again.');
    }
  };
  const reviewOvertime = async (id, action) => {
    try {
      setFeedback('');
      await apiClient.patch(`/attendance/${id}/overtime`, { action });
      await fetchAttendance();
    } catch (err) {
      setFeedback(err.response?.data?.message || 'This overtime could not be reviewed. Refresh the page and try again.');
    }
  };

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-12">
      {feedback ? <p className="rounded border border-[#F7D4D6] bg-[#FDF2F3] p-3 text-xs text-[#EE0000]">{feedback}</p> : null}
      {(corrections.length > 0 || overtimeRows.length > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
            <h2 className="text-xs font-mono font-bold uppercase text-[#475467]">Correction requests</h2>
            {corrections.map((row) => (
              <div key={row._id} className="mt-2 flex items-start justify-between gap-3 text-xs">
                <span>
                  <span className="font-bold">{row.employeeId?.firstName} {row.employeeId?.lastName}</span> · {row.date}
                  <span className="mt-1 block text-[#475467]">In {formatTime(row.requestedCheckIn)} · Out {formatTime(row.requestedCheckOut)}</span>
                  <span className="block text-[#475467]">{row.reason}</span>
                </span>
                <span className="flex gap-2">
                  <button type="button" onClick={() => reviewCorrection(row._id, 'APPROVE', row.date)} className="font-bold text-[#1570EF]">Approve</button>
                  <button type="button" onClick={() => reviewCorrection(row._id, 'REJECT', row.date)} className="font-bold text-[#EE0000]">Reject</button>
                </span>
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
            <h2 className="text-xs font-mono font-bold uppercase text-[#475467]">Overtime waiting</h2>
            {overtimeRows.map((row) => (
              <div key={row._id} className="mt-2 flex items-center justify-between text-xs">
                <span>{row.employeeId?.firstName} {row.employeeId?.lastName} · {row.date} · {row.overtimeMinutes} min</span>
                <span className="flex gap-2">
                  <button type="button" onClick={() => reviewOvertime(row._id, 'APPROVE')} className="font-bold text-[#1570EF]">Approve</button>
                  <button type="button" onClick={() => reviewOvertime(row._id, 'REJECT')} className="font-bold text-[#EE0000]">Reject</button>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E4E7EC] gap-4">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
            TELEMETRY ENGINE // TIME & ATTENDANCE
          </span>
          <h1 className="text-2xl font-serif font-bold tracking-tight text-[#101828] mt-0.5">
            Shift Attendance Ledger
          </h1>
          <p className="text-xs text-[#475467] mt-0.5">
            Audit logs for operational shifts, biometric punches, and web clock events.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-3 py-1.5 bg-white border border-[#E4E7EC] rounded text-xs font-mono font-bold text-[#101828] focus:outline-none focus:border-[#1570EF] shadow-2xs cursor-pointer"
          />
          <button
            onClick={fetchAttendance}
            className="px-3 py-1.5 bg-[#F8FAFC] hover:bg-[#EFF4FF] border border-[#E4E7EC] text-[#1570EF] text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
          >
            ↻ REFRESH
          </button>
        </div>
      </div>

      {/* 2. Top Stats Ribbon */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#475467] uppercase tracking-wider block">TOTAL LOGGED</span>
          <div className="text-xl font-bold font-mono text-[#101828] mt-1">{records.filter((record) => !record.synthetic).length}</div>
          <div className="text-[10px] text-[#475467] mt-0.5">Shift punch records</div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#475467] uppercase tracking-wider block">CURRENTLY ON FLOOR</span>
          <div className="text-xl font-bold font-mono text-[#1570EF] mt-1">{onFloorCount}</div>
          <div className="text-[10px] text-[#1570EF] mt-0.5">Active clocked-in staff</div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#475467] uppercase tracking-wider block">LATE ARRIVALS</span>
          <div className="text-xl font-bold font-mono text-[#1570EF] mt-1">{lateCount}</div>
          <div className="text-[10px] text-[#1570EF] mt-0.5">Past grace threshold</div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#475467] uppercase tracking-wider block">MISSING CHECKOUT</span>
          <div className="text-xl font-bold font-mono text-[#EE0000] mt-1">{missingCount}</div>
          <div className="text-[10px] text-[#EE0000] mt-0.5">Unclosed work sessions</div>
        </div>
      </div>

      {/* 3. Filter Bar */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-3 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-2xs">
        <div className="w-full sm:max-w-xs">
          <input
            type="text"
            placeholder="Search employee name or code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full px-3 py-1.5 border border-[#E4E7EC] rounded text-xs focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/40 font-sans"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <span className="text-[10px] font-mono uppercase text-[#475467]">Status:</span>
          <SearchableSelect
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-[#E4E7EC] rounded text-xs font-mono focus:outline-none focus:border-[#1570EF] bg-white"
          >
            <option value="ALL">ALL STATUSES</option>
            <option value="PRESENT">PRESENT</option>
            <option value="LATE">LATE</option>
            <option value="HALF_DAY">HALF DAY</option>
            <option value="ABSENT">ABSENT</option>
            <option value="MISSING_CHECKOUT">MISSING CHECKOUT</option>
            <option value="NOT_MARKED">NOT MARKED</option>
            <option value="ON_LEAVE">ON LEAVE</option>
            <option value="HALF_DAY_LEAVE">HALF DAY LEAVE</option>
            <option value="HOLIDAY">HOLIDAY</option>
            <option value="WEEKLY_OFF">WEEKLY OFF</option>
          </SearchableSelect>
        </div>
      </div>

      {/* 4. Ledger Table */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-x-auto shadow-2xs">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E4E7EC] bg-[#F8FAFC] text-[10px] font-mono uppercase tracking-wider text-[#475467]">
              <th className="py-3 px-4">Employee</th>
              <th className="py-3 px-4">Date</th>
              <th className="py-3 px-4">Shift</th>
              <th className="py-3 px-4">Clock In</th>
              <th className="py-3 px-4">Clock Out</th>
              <th className="py-3 px-4">Late</th>
              <th className="py-3 px-4">Early</th>
              <th className="py-3 px-4">Total Hours</th>
              <th className="py-3 px-4">Source</th>
              <th className="py-3 px-4">Photo</th>
              <th className="py-3 px-4 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2F4F7] text-xs">
            {loading ? (
              <tr>
                <td colSpan={11} className="py-8 text-center font-mono text-xs text-[#475467]">
                  Querying tenant attendance records...
                </td>
              </tr>
            ) : filteredRecords.length === 0 ? (
              <tr>
                <td colSpan={11} className="py-8 text-center font-mono text-xs text-[#475467]">
                  No attendance entries recorded for {selectedDate}.
                </td>
              </tr>
            ) : (
              filteredRecords.map((rec) => {
                const inTime = rec.clockIn || rec.checkIn || rec.checkInTime;
                const outTime = rec.clockOut || rec.checkOut || rec.checkOutTime;
                const storedMinutes = Number(rec.totalWorkingMinutes);
                const totalHours = Number.isFinite(storedMinutes) && storedMinutes > 0
                  ? (storedMinutes / 60).toFixed(1)
                  : (rec.totalWorkHours || rec.workHours || '--');
                const isRemotePunch = ['REMOTE_ALLOWED', 'WORK_FROM_HOME'].includes(String(rec.locationMode || '').toUpperCase());

                return (
                  <tr key={rec._id} className="hover:bg-[#F8FAFC]/60 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[#101828]">
                        {rec.employeeId?.firstName 
                          ? `${rec.employeeId.firstName} ${rec.employeeId.lastName || ''}`
                          : rec.employeeName || 'Staff Member'}
                      </div>
                      <div className="text-[10px] font-mono text-[#475467]">
                        {rec.employeeId?.employeeCode || rec.employeeId?.employeeId || 'ID-N/A'}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[#475467]">
                      {rec.date || new Date(rec.createdAt).toLocaleDateString()}
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[#475467]">
                      {rec.scheduledStart && rec.scheduledEnd ? `${rec.scheduledStart}–${rec.scheduledEnd}` : '--'}
                    </td>

                    <td className="py-3.5 px-4 font-mono font-semibold text-[#101828]">
                      {formatTime(inTime)}
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[#475467]">
                      {formatTime(outTime)}
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[#101828]">
                      {Number(rec.lateMinutes) > 0 ? `${rec.lateMinutes} min` : '0'}
                      {Number(rec.lateMinutes) > 0 && !rec.lateWaived ? (
                        <span className="mt-1 block rounded border border-[#F5E6C8] bg-[#FFF8EB] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#8A6100]">Late warning</span>
                      ) : null}
                      {rec.lateWaived ? (
                        <span className="mt-1 block rounded border border-[#A7F3D0] bg-[#ECFDF5] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#0F766E]">Waived</span>
                      ) : null}
                      {canManage && Number(rec.lateMinutes) > 0 && !rec.lateWaived && rec._id ? (
                        <button type="button" onClick={() => waiveLate(rec)} className="mt-1 block text-[10px] font-bold text-[#1570EF]">Waive late</button>
                      ) : null}
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[#101828]">
                      {Number(rec.earlyLeaveMinutes) > 0 ? `${rec.earlyLeaveMinutes} min` : '0'}
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[#101828]">
                      {totalHours !== '--' ? `${totalHours} hrs` : '--'}
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[10px] text-[#475467]">
                      <div>{rec.source || rec.checkInMethod || 'WEB'}</div>
                      {isRemotePunch ? (
                        <span className="mt-1 inline-block rounded border border-[#A7F3D0] bg-[#ECFDF5] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#0F766E]">
                          {rec.locationMode === 'WORK_FROM_HOME' ? 'WFH' : 'Remote'}
                        </span>
                      ) : null}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="flex gap-2">
                        {[rec.checkInPhotoUrl, rec.checkOutPhotoUrl].filter(Boolean).map((photoUrl) => {
                          const apiOrigin = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1').replace(/\/api\/v1\/?$/, '');
                          const src = photoUrl.startsWith('/uploads/') ? `${apiOrigin}${photoUrl}` : photoUrl;
                          return (
                            <a key={photoUrl} href={src} target="_blank" rel="noreferrer">
                              <img src={src} alt="Attendance punch" className="h-10 w-10 rounded border border-[#E4E7EC] object-cover" />
                            </a>
                          );
                        })}
                        {!rec.checkInPhotoUrl && !rec.checkOutPhotoUrl ? <span className="font-mono text-[10px] text-[#475467]">--</span> : null}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <span className={`inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold uppercase ${
                        rec.status === 'PRESENT' ? 'bg-[#EFF4FF] text-[#1570EF] border border-[#EFF4FF]' :
                        rec.status === 'LATE' ? 'bg-[#EFF4FF] text-[#1570EF] border border-[#E4E7EC]' :
                        rec.status === 'HALF_DAY' ? 'bg-[#EFF4FF] text-[#1570EF] border border-[#E4E7EC]' :
                        rec.status === 'ON_LEAVE' || rec.status === 'HALF_DAY_LEAVE' || rec.status === 'WEEKLY_OFF' || rec.status === 'HOLIDAY' || rec.status === 'NOT_MARKED' ? 'bg-[#F8FAFC] text-[#475467] border border-[#E4E7EC]' :
                        'bg-[#F7D4D6] text-[#EE0000] border border-[#F7D4D6]'
                      }`}>
                        {rec.status === 'NOT_MARKED' ? 'NOT MARKED' : rec.status || 'RECORDED'}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

    </div>
  );
}