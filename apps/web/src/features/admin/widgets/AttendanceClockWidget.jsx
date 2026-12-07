import React, { useState } from 'react';
import { apiClient } from '../../../lib/apiClient.js';
import { useAuth } from '../../../context/AuthContext.jsx';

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

      // Resolve own employee ID from AuthContext session
      const targetEmpId = user?.employeeId || user?.employee?._id || user?._id;

      const payload = {
        employeeId: targetEmpId, // Satisfies "employeeId is required for HR/Admin"
        source: 'WEB',
        timestamp: new Date().toISOString(),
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
        `Failed to ${type}. Please verify staff profile link.`;
      setStatus(serverMsg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-xs flex flex-col justify-between">
      <div>
        <span className="text-[9.5px] font-mono tracking-widest text-[#4D4D4D] uppercase font-semibold">
          SELF-SERVICE DESK
        </span>
        <h3 className="text-sm font-bold text-[#171717] mt-1">Shift Time Tracker</h3>
        <p className="text-xs text-[#4D4D4D] mt-0.5">Punch your daily operational shift timestamp.</p>
      </div>

      {status && (
        <div
          className={`my-3 text-[11px] font-mono p-2.5 rounded border ${
            isError
              ? 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
              : 'bg-[#D3E5FF] border-[#D3E5FF] text-[#0070F3]'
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
          className="flex-1 py-2 bg-[#0070F3] hover:bg-[#0070F3] text-white text-xs font-mono font-bold rounded cursor-pointer disabled:opacity-50 transition-colors"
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