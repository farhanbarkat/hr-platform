import React, { useState, useEffect } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { PERMISSIONS } from '../../config/permissions.js';
import { localTodayIso } from '../../lib/localDate.js';

export default function TimeAttendance() {
  const { user, isSuperAdmin, hasPermission } = useAuth();
  
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(localTodayIso());
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [corrections, setCorrections] = useState([]);
  const [overtimeRows, setOvertimeRows] = useState([]);

  const canManage = isSuperAdmin || ['COMPANY_ADMIN', 'ADMIN', 'HR'].includes(user?.role) || hasPermission(PERMISSIONS.ATTENDANCE.UPDATE);

  const fetchAttendance = async () => {
    try {
      setLoading(true);
      if (canManage) {
        await apiClient.post('/attendance/flag-missing-checkouts', {}).catch(() => {});
      }
      const res = await apiClient.get(`/attendance?date=${selectedDate}&limit=200`);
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
      console.error('Failed to load attendance ledger:', err);
      setRecords([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAttendance();
  }, [selectedDate]);

  // Format HH:MM AM/PM safely
  const formatTime = (dateStr) => {
    if (!dateStr) return '--:--';
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? '--:--' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  // Metrics calculation
  const onFloorCount = records.filter((r) => r.checkInTime && !r.checkOutTime).length;
  const lateCount = records.filter((r) => Number(r.lateMinutes) > 0 || r.status === 'LATE').length;
  const missingCount = records.filter((r) => r.status === 'MISSING_CHECKOUT' || (r.checkInTime && !r.checkOutTime && r.date < localTodayIso())).length;

  const filteredRecords = records.filter((rec) => {
    const term = search.toLowerCase();
    const empName = `${rec.employeeId?.firstName || ''} ${rec.employeeId?.lastName || ''}`.toLowerCase();
    const empCode = (rec.employeeId?.employeeCode || rec.employeeId?.employeeId || '').toLowerCase();
    const matchesSearch = empName.includes(term) || empCode.includes(term);

    const matchesStatus = statusFilter === 'ALL' || rec.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const reviewCorrection = async (id, action) => {
    await apiClient.patch(`/attendance/corrections/${id}`, { action });
    await fetchAttendance();
  };
  const reviewOvertime = async (id, action) => {
    await apiClient.patch(`/attendance/${id}/overtime`, { action });
    await fetchAttendance();
  };

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#171717] pb-12">
      {(corrections.length > 0 || overtimeRows.length > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-[#EBEBEB] bg-white p-4">
            <h2 className="text-xs font-mono font-bold uppercase text-[#4D4D4D]">Correction requests</h2>
            {corrections.map((row) => (
              <div key={row._id} className="mt-2 flex items-center justify-between text-xs">
                <span>{row.employeeId?.firstName} {row.employeeId?.lastName} · {row.date}</span>
                <span className="flex gap-2">
                  <button type="button" onClick={() => reviewCorrection(row._id, 'APPROVE')} className="font-bold text-[#0070F3]">Approve</button>
                  <button type="button" onClick={() => reviewCorrection(row._id, 'REJECT')} className="font-bold text-[#EE0000]">Reject</button>
                </span>
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-[#EBEBEB] bg-white p-4">
            <h2 className="text-xs font-mono font-bold uppercase text-[#4D4D4D]">Overtime waiting</h2>
            {overtimeRows.map((row) => (
              <div key={row._id} className="mt-2 flex items-center justify-between text-xs">
                <span>{row.employeeId?.firstName} {row.employeeId?.lastName} · {row.date} · {row.overtimeMinutes} min</span>
                <span className="flex gap-2">
                  <button type="button" onClick={() => reviewOvertime(row._id, 'APPROVE')} className="font-bold text-[#0070F3]">Approve</button>
                  <button type="button" onClick={() => reviewOvertime(row._id, 'REJECT')} className="font-bold text-[#EE0000]">Reject</button>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#EBEBEB] gap-4">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#4D4D4D] uppercase font-semibold">
            TELEMETRY ENGINE // TIME & ATTENDANCE
          </span>
          <h1 className="text-2xl font-serif font-bold tracking-tight text-[#171717] mt-0.5">
            Shift Attendance Ledger
          </h1>
          <p className="text-xs text-[#4D4D4D] mt-0.5">
            Audit logs for operational shifts, biometric punches, and web clock events.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-3 py-1.5 bg-white border border-[#EBEBEB] rounded text-xs font-mono font-bold text-[#171717] focus:outline-none focus:border-[#0070F3] shadow-2xs cursor-pointer"
          />
          <button
            onClick={fetchAttendance}
            className="px-3 py-1.5 bg-[#FAFAFA] hover:bg-[#D3E5FF] border border-[#EBEBEB] text-[#0070F3] text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
          >
            ↻ REFRESH
          </button>
        </div>
      </div>

      {/* 2. Top Stats Ribbon */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-[#EBEBEB] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#4D4D4D] uppercase tracking-wider block">TOTAL LOGGED</span>
          <div className="text-xl font-bold font-mono text-[#171717] mt-1">{records.length}</div>
          <div className="text-[10px] text-[#4D4D4D] mt-0.5">Shift punch records</div>
        </div>

        <div className="bg-white border border-[#EBEBEB] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#4D4D4D] uppercase tracking-wider block">CURRENTLY ON FLOOR</span>
          <div className="text-xl font-bold font-mono text-[#0070F3] mt-1">{onFloorCount}</div>
          <div className="text-[10px] text-[#0070F3] mt-0.5">Active clocked-in staff</div>
        </div>

        <div className="bg-white border border-[#EBEBEB] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#4D4D4D] uppercase tracking-wider block">LATE ARRIVALS</span>
          <div className="text-xl font-bold font-mono text-[#0070F3] mt-1">{lateCount}</div>
          <div className="text-[10px] text-[#0070F3] mt-0.5">Past grace threshold</div>
        </div>

        <div className="bg-white border border-[#EBEBEB] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#4D4D4D] uppercase tracking-wider block">MISSING CHECKOUT</span>
          <div className="text-xl font-bold font-mono text-[#EE0000] mt-1">{missingCount}</div>
          <div className="text-[10px] text-[#EE0000] mt-0.5">Unclosed work sessions</div>
        </div>
      </div>

      {/* 3. Filter Bar */}
      <div className="bg-white border border-[#EBEBEB] rounded-lg p-3 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-2xs">
        <div className="w-full sm:max-w-xs">
          <input
            type="text"
            placeholder="Search employee name or code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full px-3 py-1.5 border border-[#EBEBEB] rounded text-xs focus:outline-none focus:border-[#0070F3] bg-[#FAFAFA]/40 font-sans"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <span className="text-[10px] font-mono uppercase text-[#4D4D4D]">Status:</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-[#EBEBEB] rounded text-xs font-mono focus:outline-none focus:border-[#0070F3] bg-white"
          >
            <option value="ALL">ALL STATUSES</option>
            <option value="PRESENT">PRESENT</option>
            <option value="LATE">LATE</option>
            <option value="HALF_DAY">HALF DAY</option>
            <option value="ABSENT">ABSENT</option>
          </select>
        </div>
      </div>

      {/* 4. Ledger Table */}
      <div className="bg-white border border-[#EBEBEB] rounded-lg overflow-hidden shadow-2xs">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#EBEBEB] bg-[#FAFAFA] text-[10px] font-mono uppercase tracking-wider text-[#4D4D4D]">
              <th className="py-3 px-4">Employee</th>
              <th className="py-3 px-4">Date</th>
              <th className="py-3 px-4">Clock In</th>
              <th className="py-3 px-4">Clock Out</th>
              <th className="py-3 px-4">Total Hours</th>
              <th className="py-3 px-4">Source</th>
              <th className="py-3 px-4">Photo</th>
              <th className="py-3 px-4 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F5F5F5] text-xs">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-8 text-center font-mono text-xs text-[#4D4D4D]">
                  Querying tenant attendance records...
                </td>
              </tr>
            ) : filteredRecords.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center font-mono text-xs text-[#4D4D4D]">
                  No attendance entries recorded for {selectedDate}.
                </td>
              </tr>
            ) : (
              filteredRecords.map((rec) => {
                const inTime = rec.clockIn || rec.checkIn || rec.checkInTime;
                const outTime = rec.clockOut || rec.checkOut || rec.checkOutTime;
                const totalHours = rec.totalWorkHours || rec.workHours || (outTime && inTime ? ((new Date(outTime) - new Date(inTime)) / 36e5).toFixed(1) : '--');
                const isRemotePunch = ['REMOTE_ALLOWED', 'WORK_FROM_HOME'].includes(String(rec.locationMode || '').toUpperCase());

                return (
                  <tr key={rec._id} className="hover:bg-[#FAFAFA]/60 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[#171717]">
                        {rec.employeeId?.firstName 
                          ? `${rec.employeeId.firstName} ${rec.employeeId.lastName || ''}`
                          : rec.employeeName || 'Staff Member'}
                      </div>
                      <div className="text-[10px] font-mono text-[#4D4D4D]">
                        {rec.employeeId?.employeeCode || rec.employeeId?.employeeId || 'ID-N/A'}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[#4D4D4D]">
                      {new Date(rec.date || rec.createdAt).toLocaleDateString()}
                    </td>

                    <td className="py-3.5 px-4 font-mono font-semibold text-[#171717]">
                      {formatTime(inTime)}
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[#4D4D4D]">
                      {formatTime(outTime)}
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[#171717]">
                      {totalHours !== '--' ? `${totalHours} hrs` : '--'}
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[10px] text-[#4D4D4D]">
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
                              <img src={src} alt="Attendance punch" className="h-10 w-10 rounded border border-[#EBEBEB] object-cover" />
                            </a>
                          );
                        })}
                        {!rec.checkInPhotoUrl && !rec.checkOutPhotoUrl ? <span className="font-mono text-[10px] text-[#4D4D4D]">--</span> : null}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <span className={`inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold uppercase ${
                        rec.status === 'PRESENT' ? 'bg-[#D3E5FF] text-[#0070F3] border border-[#D3E5FF]' :
                        rec.status === 'LATE' ? 'bg-[#D3E5FF] text-[#0070F3] border border-[#EBEBEB]' :
                        rec.status === 'HALF_DAY' ? 'bg-[#D3E5FF] text-[#0070F3] border border-[#EBEBEB]' :
                        'bg-[#F7D4D6] text-[#EE0000] border border-[#F7D4D6]'
                      }`}>
                        {rec.status || 'RECORDED'}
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