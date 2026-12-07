import React from 'react';

export default function TeamAttendanceStatusWidget({ metrics, loading }) {
  return (
    <div className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-xs flex flex-col justify-between">
      <div>
        <div className="flex justify-between items-start">
          <div>
            <span className="text-[9.5px] font-mono tracking-widest text-[#4D4D4D] uppercase font-semibold">
              FLOOR SUPERVISION
            </span>
            <h3 className="text-sm font-bold text-[#171717] mt-1">Live Shift Attendance</h3>
          </div>
          <span className="text-[9px] font-mono px-2 py-0.5 bg-[#D3E5FF] text-[#0070F3] border border-[#EBEBEB] rounded">
            Live Stream
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 mt-4 text-center">
          <div className="p-2.5 bg-[#FAFAFA] rounded border border-[#F5F5F5]">
            <div className="text-lg font-bold text-[#0070F3]">
              {loading ? '...' : metrics?.onFloorCount ?? 0}
            </div>
            <div className="text-[10px] font-mono text-[#4D4D4D]">ON FLOOR</div>
          </div>
          <div className="p-2.5 bg-[#FAFAFA] rounded border border-[#F5F5F5]">
            <div className="text-lg font-bold text-[#EE0000]">
              {loading ? '...' : metrics?.absentCount ?? 0}
            </div>
            <div className="text-[10px] font-mono text-[#4D4D4D]">ABSENT</div>
          </div>
          <div className="p-2.5 bg-[#FAFAFA] rounded border border-[#F5F5F5]">
            <div className="text-lg font-bold text-[#0070F3]">
              {loading ? '...' : metrics?.unflaggedMissing ?? 0}
            </div>
            <div className="text-[10px] font-mono text-[#4D4D4D]">UNFLAGGED</div>
          </div>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-[#F5F5F5] text-[11px] text-[#4D4D4D] flex justify-between">
        <span>Turnout Rate:</span>
        <span className="font-mono font-bold text-[#171717]">{metrics?.attendanceRatio ?? 0}%</span>
      </div>
    </div>
  );
}