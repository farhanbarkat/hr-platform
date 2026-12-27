import { useState } from 'react';
import { apiClient } from '../../../lib/apiClient.js';
import { useAuth } from '../../../context/AuthContext.jsx';

const readBrowserLocation = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) {
    reject(new Error('This browser cannot read GPS location, which attendance requires.'));
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (position) => resolve({
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
    }),
    (error) => {
      const message = error.code === error.PERMISSION_DENIED
        ? 'Allow location access to clock in or out.'
        : 'Your GPS location could not be read. Move closer to the office and try again.';
      reject(new Error(message));
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 }
  );
});

export default function AttendanceClockWidget() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(null);
  const [isError, setIsError] = useState(false);

  const handleAction = async (type) => {
    try {
      setLoading(true);
      setStatus(null);
      setIsError(false);

      const targetEmpId = user?.employeeId || user?.employee?._id || user?._id;
      const location = await readBrowserLocation();

      const payload = {
        employeeId: targetEmpId,
        source: 'WEB',
        timestamp: new Date().toISOString(),
        latitude: location.latitude,
        longitude: location.longitude,
        lat: location.latitude,
        lng: location.longitude,
      };

      const res = await apiClient.post(`/attendance/${type}`, payload);
      if (!res?.data) throw new Error('Access denied or data unavailable');
      const msg = res.data?.message || `Clocked ${type === 'check-in' ? 'In' : 'Out'} recorded.`;
      setStatus(msg);
    } catch (err) {
      setIsError(true);
      const serverMsg =
        err.response?.data?.message ||
        err.response?.data?.error ||
        err.message ||
        `Attendance could not be saved. Ask HR to link your login to an employee profile.`;
      setStatus(serverMsg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-xs flex flex-col justify-between">
      <div>
        <span className="text-[9.5px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
          SELF-SERVICE DESK
        </span>
        <h3 className="text-sm font-bold text-[#101828] mt-1">Shift Time Tracker</h3>
        <p className="text-xs text-[#475467] mt-0.5">Punch your daily operational shift timestamp.</p>
      </div>

      {status && (
        <div
          className={`my-3 text-[11px] font-mono p-2.5 rounded border ${
            isError
              ? 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
              : 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]'
          }`}
        >
          {isError ? '⚠️ ' : '✓ '}
          {status}
        </div>
      )}

      <div className="flex gap-2.5 mt-4">
        <button
          onClick={() => handleAction('check-in')}
          disabled={loading}
          className="flex-1 py-2 bg-[#1570EF] hover:bg-[#1570EF] text-white text-xs font-mono font-bold rounded cursor-pointer disabled:opacity-50 transition-colors"
        >
          {loading ? 'PUNCHING...' : 'CLOCK IN'}
        </button>
        <button
          onClick={() => handleAction('check-out')}
          disabled={loading}
          className="flex-1 py-2 bg-[#EE0000] hover:bg-[#C50000] text-white text-xs font-mono font-bold rounded cursor-pointer disabled:opacity-50 transition-colors"
        >
          {loading ? 'PUNCHING...' : 'CLOCK OUT'}
        </button>
      </div>
    </div>
  );
}
