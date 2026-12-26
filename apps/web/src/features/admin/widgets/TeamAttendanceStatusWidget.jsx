export default function TeamAttendanceStatusWidget({ metrics, loading, onOpen }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full text-left bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-xs flex flex-col justify-between hover:border-[#1570EF] transition-all cursor-pointer"
    >
      <div>
        <div className="flex justify-between items-start">
          <div>
            <span className="text-[11px] font-medium text-[#475467] uppercase">
              Today
            </span>
            <h3 className="text-sm font-bold text-[#101828] mt-1">Who is in today</h3>
          </div>
          <span className="text-[10px] px-2 py-0.5 bg-[#EFF4FF] text-[#1570EF] border border-[#E4E7EC] rounded">
            Open attendance
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 mt-4 text-center">
          <div className="p-2.5 bg-[#F8FAFC] rounded border border-[#F2F4F7]">
            <div className="text-lg font-bold text-[#1570EF]">
              {loading ? '...' : metrics?.onFloorCount ?? 0}
            </div>
            <div className="text-[11px] text-[#475467]">Still at work</div>
          </div>
          <div className="p-2.5 bg-[#F8FAFC] rounded border border-[#F2F4F7]">
            <div className="text-lg font-bold text-[#EE0000]">
              {loading ? '...' : metrics?.notCheckedInCount ?? 0}
            </div>
            <div className="text-[11px] text-[#475467]">Not checked in</div>
          </div>
          <div className="p-2.5 bg-[#F8FAFC] rounded border border-[#F2F4F7]">
            <div className="text-lg font-bold text-[#1570EF]">
              {loading ? '...' : metrics?.missingCheckoutCount ?? 0}
            </div>
            <div className="text-[11px] text-[#475467]">Missing check-out</div>
          </div>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-[#F2F4F7] text-[12px] text-[#475467] flex justify-between">
        <span>
          {loading ? '...' : `${metrics?.presentCount ?? 0} of ${metrics?.headcount ?? 0} checked in`}
        </span>
        <span className="font-bold text-[#101828]">{Math.min(100, Number(metrics?.attendanceRatio) || 0)}%</span>
      </div>
    </button>
  );
}
