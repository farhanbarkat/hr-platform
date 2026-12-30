import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { zonedTodayIso } from '../../lib/localDate.js';
import { useLiveRefresh } from '../../hooks/useLiveRefresh.js';

const previousIsoDate = (isoDate) => {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

const recordsFrom = (payload) => {
  const data = payload?.data || payload || [];
  return Array.isArray(data) ? data : data.records || [];
};

export default function AttendancePunchCard({ onRecordUpdated }) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [todayRecord, setTodayRecord] = useState(null);
  const [todaySchedule, setTodaySchedule] = useState(null);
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
              : 'Your GPS location could not be read. Allow location access and try again.'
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
      const timeZone = user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi';
      const todayStr = zonedTodayIso(timeZone);
      const res = await apiClient.get(`/attendance?date=${todayStr}&mine=1`);
      const records = recordsFrom(res.data);
      if (records.length > 0) {
        setTodayRecord(records[0]);
        return records[0];
      }
      // An overnight shift stays on the evening work date after midnight.
      const previousRes = await apiClient.get(`/attendance?date=${previousIsoDate(todayStr)}&mine=1`);
      const openPrevious = recordsFrom(previousRes.data).find((record) => (
        record.checkInTime
        && !record.checkOutTime
        && record.scheduledStart
        && record.scheduledEnd
        && String(record.scheduledEnd) < String(record.scheduledStart)
      ));
      if (openPrevious) {
        setTodayRecord(openPrevious);
        return openPrevious;
      }
      setTodayRecord(null);
      return null;
    } catch (err) {
      console.warn('Today attendance record could not be loaded. Refresh the page and try again.', err);
    }
  }, [user?.company?.defaultTimezone, user?.company?.timezone]);

  const fetchTodaySchedule = useCallback(async () => {
    try {
      const timeZone = user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi';
      const todayStr = zonedTodayIso(timeZone);
      const res = await apiClient.get(`/shifts/roster?startDate=${todayStr}&endDate=${todayStr}`);
      const entry = (res.data?.data?.employees || [])[0];
      setTodaySchedule(entry?.schedule?.[todayStr] || null);
    } catch (err) {
      console.warn('Today shift could not be loaded. Refresh the page and try again.', err);
    }
  }, [user?.company?.defaultTimezone, user?.company?.timezone]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      fetchTodayStatus();
      fetchTodaySchedule();
    }, 0);
    return () => clearTimeout(timeout);
  }, [fetchTodayStatus, fetchTodaySchedule]);

  useLiveRefresh(() => {
    fetchTodayStatus();
    fetchTodaySchedule();
  }, { events: ['approvals:changed', 'notification:new', 'shift:schedule_changed'] });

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
      setFeedback({ type: 'success', text: 'Check-in saved. Your attendance for today is now marked.' });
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
        text: err.response?.data?.message || err.message || 'Check-in could not be saved. Confirm you are at the office, then try again.',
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
      setFeedback({ type: 'success', text: 'Check-out saved. Today\'s attendance is complete.' });
      if (onRecordUpdated) onRecordUpdated();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || err.message || 'Check-out could not be saved. Confirm you already checked in, then try again.',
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
    ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]'
    : isCheckedOut
      ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]'
      : 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]';

  return (
    <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-xs font-mono text-xs select-none">
      <div className="flex items-center justify-between pb-3 border-b border-[#F2F4F7]">
        <span className="text-[10px] uppercase font-bold text-[#475467] tracking-widest">
          LIVE WORKSTATION PUNCH CLOCK
        </span>
        <span className="text-[10px] px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E4E7EC] text-[#1570EF] font-bold">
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
              ? 'bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF]'
              : 'bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="my-5 text-center">
        <div className="text-2xl font-bold text-[#101828] tracking-wider">
          {currentTime.toLocaleTimeString()}
        </div>
        <div className="text-[11px] text-[#475467] mt-0.5">
          {currentTime.toLocaleDateString(undefined, {
            weekday: 'long',
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          })}
        </div>
      </div>

      {todaySchedule && (
        <div className="mt-3 rounded border border-[#E4E7EC] bg-[#F8FAFC] px-3 py-2 text-[11px]">
          <span className="block text-[9.5px] uppercase text-[#475467]">Today shift</span>
          <span className="font-bold text-[#101828]">
            {todaySchedule.isDayOff ? 'Day Off' : (todaySchedule.shiftName || 'Company standard hours')}
          </span>
          {!todaySchedule.isDayOff && (
            <span className="mt-0.5 block font-mono text-[#1570EF]">
              {todaySchedule.startTime || '--:--'} → {todaySchedule.endTime || '--:--'}
            </span>
          )}
        </div>
      )}

      <div className={`mb-4 rounded border px-3 py-2 text-center text-[11px] font-bold tracking-wider ${statusClass}`}>
        {statusLabel}
        {isCheckedIn && <span className="ml-2 font-normal normal-case">{isCheckedOut ? `at ${new Date(todayRecord.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : `since ${new Date(todayRecord.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}</span>}
      </div>

      {/* Record Metrics if checked in */}
      {isCheckedIn && (
        <div className="grid grid-cols-2 gap-2 my-4 p-3 bg-[#F8FAFC] rounded border border-[#E4E7EC] text-[11px]">
          <div>
            <span className="text-[#475467] block text-[9.5px] uppercase">Punched In:</span>
            <span className="font-bold text-[#101828]">
              {new Date(todayRecord.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
          <div>
            <span className="text-[#475467] block text-[9.5px] uppercase">Status:</span>
            <span className={`font-bold ${todayRecord.lateMinutes > 0 ? 'text-[#EE0000]' : 'text-[#1570EF]'}`}>
              {todayRecord.status} {todayRecord.lateMinutes > 0 ? (todayRecord.lateWaived ? `(${todayRecord.lateMinutes}m Late, waived)` : `(${todayRecord.lateMinutes}m Late)`) : ''}
            </span>
          </div>
          {isCheckedOut && (
            <>
              <div>
                <span className="text-[#475467] block text-[9.5px] uppercase">Punched Out:</span>
                <span className="font-bold text-[#101828]">
                  {new Date(todayRecord.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <div>
                <span className="text-[#475467] block text-[9.5px] uppercase">Working Time:</span>
                <span className="font-bold text-[#1570EF]">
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
            className="w-full py-2.5 bg-[#1570EF] hover:bg-[#175CD3] text-white font-bold rounded shadow-xs cursor-pointer transition-all disabled:opacity-50 tracking-wider"
          >
            {loading ? 'PUNCHING IN...' : 'PUNCH IN (START WORK)'}
          </button>
        ) : !isCheckedOut ? (
          <button
            onClick={handleCheckOut}
            disabled={loading}
            className="w-full py-2.5 bg-[#101828] hover:bg-[#101828] text-white font-bold rounded shadow-xs cursor-pointer transition-all disabled:opacity-50 tracking-wider"
          >
            {loading ? 'PUNCHING OUT...' : 'PUNCH OUT (END WORK)'}
          </button>
        ) : (
          <div className="text-center p-2.5 bg-[#EFF4FF] text-[#1570EF] border border-[#EFF4FF] rounded font-bold">
            ✓ Shifts Concluded for Today
          </div>
        )}
      </div>
    </div>
  );
}