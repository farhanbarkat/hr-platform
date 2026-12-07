import React from 'react';
import { useNavigate } from 'react-router-dom';

export default function QuickShiftAssignmentWidget() {
  const navigate = useNavigate();

  return (
    <div className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-xs flex flex-col justify-between">
      <div>
        <span className="text-[9.5px] font-mono tracking-widest text-[#4D4D4D] uppercase font-semibold">
          ROSTER & LINE CONTROL
        </span>
        <h3 className="text-sm font-bold text-[#171717] mt-1">Departments & Line Shifts</h3>
        <p className="text-xs text-[#4D4D4D] mt-0.5">Assign shifts, rotation bands, and departmental leads.</p>
      </div>

      <button
        onClick={() => navigate('/company-admin/departments')}
        className="mt-4 w-full py-2 bg-[#FAFAFA] hover:bg-[#D3E5FF] border border-[#EBEBEB] text-[#171717] hover:text-[#0070F3] text-xs font-mono font-bold rounded cursor-pointer transition-colors"
      >
        MANAGE ROSTER &rarr;
      </button>
    </div>
  );
}