import React from 'react';

export default function TeamAttendanceStatusWidget({ metrics, loading }) {
  return (
    <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-xs flex flex-col justify-between">
      <div>
        <div className="flex justify-between items-start">
          <div>
            <span className="text-[9.5px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
              FLOOR SUPERVISION
            </span>
            <h3 className="text-sm font-bold text-[#101828] mt-1">Live Shift Attendance</h3>
          </div>
          <span className="text-[9px] font-mono px-2 py-0.5 bg-[#EFF4FF] text-[#1570EF] border border-[#E4E7EC] rounded">
            Live Stream
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 mt-4 text-center">
          <div className="p-2.5 bg-[#F8FAFC] rounded border border-[#F2F4F7]">
            <div className="text-lg font-bold text-[#1570EF]">
              {loading ? '...' : metrics?.onFloorCount ?? 0}
            </div>
            <div className="text-[10px] font-mono text-[#475467]">ON FLOOR</div>
          </div>
          <div className="p-2.5 bg-[#F8FAFC] rounded border border-[#F2F4F7]">
            <div className="text-lg font-bold text-[#EE0000]">
              {loading ? '...' : metrics?.absentCount ?? 0}
            </div>
            <div className="text-[10px] font-mono text-[#475467]">ABSENT</div>
          </div>
          <div className="p-2.5 bg-[#F8FAFC] rounded border border-[#F2F4F7]">
            <div className="text-lg font-bold text-[#1570EF]">
              {loading ? '...' : metrics?.unflaggedMissing ?? 0}
            </div>
            <div className="text-[10px] font-mono text-[#475467]">UNFLAGGED</div>
          </div>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-[#F2F4F7] text-[11px] text-[#475467] flex justify-between">
        <span>Turnout Rate:</span>
        <span className="font-mono font-bold text-[#101828]">{metrics?.attendanceRatio ?? 0}%</span>
      </div>
    </div>
  );
}