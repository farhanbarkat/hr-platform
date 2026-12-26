import React from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';

export default function AttendanceTrendChart({ data = [], loading = false, onOpen }) {
  // Ensure we always have an array of 7 points even if loading
  const chartData = data && data.length > 0 ? data : [
    { day: 'Mon', present: 0, absent: 0 },
    { day: 'Tue', present: 0, absent: 0 },
    { day: 'Wed', present: 0, absent: 0 },
    { day: 'Thu', present: 0, absent: 0 },
    { day: 'Fri', present: 0, absent: 0 },
    { day: 'Sat', present: 0, absent: 0 },
    { day: 'Sun', present: 0, absent: 0 },
  ];

  return (
    <div
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (!onOpen) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      className={`bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-xs flex flex-col justify-between ${onOpen ? 'cursor-pointer hover:border-[#1570EF] transition-all' : ''}`}
    >
      <div className="flex items-center justify-between pb-3 border-b border-[#F2F4F7]">
        <div>
          <span className="text-[11px] font-medium text-[#475467] uppercase">
            Last 7 days
          </span>
          <h3 className="text-sm font-bold text-[#101828] mt-0.5">Daily check-ins</h3>
        </div>
        <span className="text-[11px] px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E4E7EC] text-[#1570EF]">
          {loading ? 'Loading...' : 'Open attendance'}
        </span>
      </div>

      <div className="h-[220px] w-full pt-4 min-h-[220px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData} margin={{ top: 5, right: 10, left: -25, bottom: 0 }}>
            <defs>
              <linearGradient id="presentGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#F5A623" stopOpacity={0.35} />
                <stop offset="95%" stopColor="#F5A623" stopOpacity={0.0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#F2F4F7" vertical={false} />
            <XAxis
              dataKey="day"
              stroke="#667085"
              fontSize={10}
              tickLine={false}
              axisLine={false}
              fontFamily="monospace"
            />
            <YAxis
              stroke="#667085"
              fontSize={10}
              tickLine={false}
              axisLine={false}
              fontFamily="monospace"
              allowDecimals={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#101828',
                borderColor: '#101828',
                borderRadius: '4px',
                color: '#FFFFFF',
                fontSize: '11px',
                fontFamily: 'monospace',
              }}
            />
            <Area
              type="monotone"
              dataKey="present"
              name="Present Staff"
              stroke="#F5A623"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#presentGradient)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}