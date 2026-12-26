import React from 'react';
import { useNavigate } from 'react-router-dom';

export default function QuickShiftAssignmentWidget() {
  const navigate = useNavigate();

  return (
    <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-xs flex flex-col justify-between">
      <div>
        <span className="text-[9.5px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
          ROSTER & LINE CONTROL
        </span>
        <h3 className="text-sm font-bold text-[#101828] mt-1">Departments and shifts</h3>
        <p className="text-xs text-[#475467] mt-0.5">Set who works which shift, and who leads each department.</p>
      </div>

      <button
        onClick={() => navigate('/company-admin/departments')}
        className="mt-4 w-full py-2 bg-[#F8FAFC] hover:bg-[#EFF4FF] border border-[#E4E7EC] text-[#101828] hover:text-[#1570EF] text-xs font-semibold rounded cursor-pointer transition-colors"
      >
        Open departments and shifts
      </button>
    </div>
  );
}