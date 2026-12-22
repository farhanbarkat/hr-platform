import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { localTodayIso } from '../../lib/localDate.js';

export default function AttendancePunchCard({ onRecordUpdated }) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [todayRecord, setTodayRecord] = useState(null);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [coords, setCoords] = useState(null);
  const [geoError, setGeoError] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [remoteAccess, setRemoteAccess] = useState({ active: false, until: null, workMode: 'ON_SITE' });

  // 1. Live Clock
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // 2. Fetch Geo Location
  useEffect(() => {
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setCoords({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          });
          setGeoError('');
        },
        (err) => {
          setGeoError(
            err.code === 1
              ? 'Location permission denied. GPS check-in may fail geofence check.'
              : 'Unable to retrieve GPS coordinates.'
          );
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    } else {
      const timeout = setTimeout(() => setGeoError('Geolocation is not supported by your browser.'), 0);
      return () => clearTimeout(timeout);
    }
  }, []);

  // 3. Fetch today's record for currently logged-in user
  const fetchTodayStatus = useCallback(async () => {
    try {
      const todayStr = localTodayIso();
      const res = await apiClient.get(`/attendance?date=${todayStr}&mine=1`);
      const payload = res.data?.data || res.data || [];
      const records = Array.isArray(payload) ? payload : payload.records || [];
      if (records.length > 0) {
        setTodayRecord(records[0]);
        return records[0];
      } else {
        setTodayRecord(null);
        return null;
      }
    } catch (err) {
      console.warn('Failed to fetch today attendance record:', err);
    }
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => fetchTodayStatus(), 0);
    return () => clearTimeout(timeout);
  }, [fetchTodayStatus]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiClient.get('/employees/me');
        const employee = res.data?.data?.employee || {};
        if (cancelled) return;
        setRemoteAccess({
          active: Boolean(employee.remoteAttendanceActive),
          until: employee.remoteAccessUntil || null,
          workMode: employee.workMode || 'ON_SITE',
        });
      } catch {
        if (!cancelled) setRemoteAccess({ active: false, until: null, workMode: 'ON_SITE' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

 // Check-in Handler
  const handleCheckIn = async () => {
    try {
      setLoading(true);
      setFeedback({ type: '', text: '' });

      const payload = {
        employeeId: user?.employeeId || user?.employee?._id,
        checkInTime: new Date().toISOString(),
        checkInMethod: coords ? 'GPS' : 'MANUAL',
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
      };

      const res = await apiClient.post('/attendance/check-in', payload);
      setTodayRecord(res.data?.data);
      setFeedback({ type: 'success', text: 'Checked in successfully.' });
      if (onRecordUpdated) onRecordUpdated();
    } catch (err) {
      if (err.response?.status === 409) {
        const existingRecord = await fetchTodayStatus();
        if (existingRecord?.checkInTime && !existingRecord?.checkOutTime) {
          setFeedback({
            type: 'error',
            text: `Existing attendance found: checked in at ${new Date(existingRecord.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. You can check out now.`,
          });
          return;
        }
      }

      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Check-in failed.',
      });
    } finally {
      setLoading(false);
    }
  };

  // Check-out Handler
  const handleCheckOut = async () => {
    try {
      setLoading(true);
      setFeedback({ type: '', text: '' });

      const payload = {
        employeeId: user?.employeeId || user?.employee?._id,
        checkOutTime: new Date().toISOString(),
        checkOutMethod: coords ? 'GPS' : 'MANUAL',
        ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
      };

      const res = await apiClient.post('/attendance/check-out', payload);
      setTodayRecord(res.data?.data);
      setFeedback({ type: 'success', text: 'Checked out successfully.' });
      if (onRecordUpdated) onRecordUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Check-out failed.',
      });
    } finally {
      setLoading(false);
    }
  };

  const isCheckedIn = Boolean(todayRecord?.checkInTime);
  const isCheckedOut = Boolean(todayRecord?.checkOutTime);
  const statusLabel = !isCheckedIn
    ? 'NOT CHECKED IN YET'
    : isCheckedOut
      ? 'CHECKED OUT'
      : 'CHECKED IN';
  const statusClass = !isCheckedIn
    ? 'bg-[#D3E5FF] border-[#D3E5FF] text-[#0070F3]'
    : isCheckedOut
      ? 'bg-[#D3E5FF] border-[#D3E5FF] text-[#0070F3]'
      : 'bg-[#D3E5FF] border-[#D3E5FF] text-[#0070F3]';

  return (
    <div className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-xs font-mono text-xs select-none">
      <div className="flex items-center justify-between pb-3 border-b border-[#F5F5F5]">
        <span className="text-[10px] uppercase font-bold text-[#4D4D4D] tracking-widest">
          LIVE WORKSTATION PUNCH CLOCK
        </span>
        <span className="text-[10px] px-2 py-0.5 rounded bg-[#FAFAFA] border border-[#EBEBEB] text-[#0070F3] font-bold">
          {coords ? '📍 GPS Locked' : '⚠️ Manual / No GPS'}
        </span>
      </div>

      {remoteAccess.active && (
        <div className="mt-3 rounded border border-[#A7F3D0] bg-[#ECFDF5] p-2 text-[10px] text-[#0F766E]">
          <span className="font-bold uppercase tracking-wider">Remote / WFH Authorized</span>
          <span className="mt-0.5 block font-sans normal-case">
            Check-in allowed from any location
            {remoteAccess.until
              ? ` until ${new Date(remoteAccess.until).toLocaleDateString()}.`
              : '.'}{' '}
            GPS is still captured for audit.
          </span>
        </div>
      )}

      {geoError && !remoteAccess.active && (
        <div className="mt-3 p-2 bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000] rounded text-[10px]">
          {geoError}
        </div>
      )}

      {feedback.text && (
        <div
          className={`mt-3 p-2.5 rounded text-[11px] ${
            feedback.type === 'success'
              ? 'bg-[#D3E5FF] border border-[#D3E5FF] text-[#0070F3]'
              : 'bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="my-5 text-center">
        <div className="text-2xl font-bold text-[#171717] tracking-wider">
          {currentTime.toLocaleTimeString()}
        </div>
        <div className="text-[11px] text-[#4D4D4D] mt-0.5">
          {currentTime.toLocaleDateString(undefined, {
            weekday: 'long',
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          })}
        </div>
      </div>

      <div className={`mb-4 rounded border px-3 py-2 text-center text-[11px] font-bold tracking-wider ${statusClass}`}>
        {statusLabel}
        {isCheckedIn && <span className="ml-2 font-normal normal-case">{isCheckedOut ? `at ${new Date(todayRecord.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : `since ${new Date(todayRecord.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}</span>}
      </div>

      {/* Record Metrics if checked in */}
      {isCheckedIn && (
        <div className="grid grid-cols-2 gap-2 my-4 p-3 bg-[#FAFAFA] rounded border border-[#EBEBEB] text-[11px]">
          <div>
            <span className="text-[#4D4D4D] block text-[9.5px] uppercase">Punched In:</span>
            <span className="font-bold text-[#171717]">
              {new Date(todayRecord.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
          <div>
            <span className="text-[#4D4D4D] block text-[9.5px] uppercase">Status:</span>
            <span className={`font-bold ${todayRecord.lateMinutes > 0 ? 'text-[#EE0000]' : 'text-[#0070F3]'}`}>
              {todayRecord.status} {todayRecord.lateMinutes > 0 ? `(${todayRecord.lateMinutes}m Late)` : ''}
            </span>
          </div>
          {isCheckedOut && (
            <>
              <div>
                <span className="text-[#4D4D4D] block text-[9.5px] uppercase">Punched Out:</span>
                <span className="font-bold text-[#171717]">
                  {new Date(todayRecord.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <div>
                <span className="text-[#4D4D4D] block text-[9.5px] uppercase">Working Time:</span>
                <span className="font-bold text-[#0070F3]">
                  {Math.floor(todayRecord.totalWorkingMinutes / 60)}h {todayRecord.totalWorkingMinutes % 60}m
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {/* Action Buttons */}
      <div className="pt-2">
        {!isCheckedIn ? (
          <button
            onClick={handleCheckIn}
            disabled={loading}
            className="w-full py-2.5 bg-[#0070F3] hover:bg-[#0761D1] text-white font-bold rounded shadow-xs cursor-pointer transition-all disabled:opacity-50 tracking-wider"
          >
            {loading ? 'PUNCHING IN...' : 'PUNCH IN (START WORK)'}
          </button>
        ) : !isCheckedOut ? (
          <button
            onClick={handleCheckOut}
            disabled={loading}
            className="w-full py-2.5 bg-[#171717] hover:bg-[#171717] text-white font-bold rounded shadow-xs cursor-pointer transition-all disabled:opacity-50 tracking-wider"
          >
            {loading ? 'PUNCHING OUT...' : 'PUNCH OUT (END WORK)'}
          </button>
        ) : (
          <div className="text-center p-2.5 bg-[#D3E5FF] text-[#0070F3] border border-[#D3E5FF] rounded font-bold">
            ✓ Shifts Concluded for Today
          </div>
        )}
      </div>
    </div>
  );
}