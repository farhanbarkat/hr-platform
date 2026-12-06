import { useState } from 'react';

const priorityColors = { LOW: 'bg-[#F5F5F5] text-[#4D4D4D]', MEDIUM: 'bg-[#D3E5FF] text-[#0070F3]', HIGH: 'bg-[#FFEFCF] text-[#0070F3]', URGENT: 'bg-[#F7D4D6] text-[#EE0000]' };
const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export default function TaskCalendarView({ month, tasks, onMonthChange, onSelectTask, onCreateForDate }) {
  const [expandedDate, setExpandedDate] = useState(null);
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((mondayOffset + daysInMonth) / 7) * 7 }, (_, index) => {
    const day = index - mondayOffset + 1;
    return day > 0 && day <= daysInMonth ? new Date(month.getFullYear(), month.getMonth(), day) : null;
  });
  const tasksByDate = tasks.reduce((map, task) => {
    if (!task.deadline) return map;
    const key = dateKey(new Date(task.deadline));
    map[key] = [...(map[key] || []), task];
    return map;
  }, {});
  return <div className="bg-white border border-[#EBEBEB] rounded-lg overflow-hidden">
    <div className="flex items-center justify-between p-4 border-b border-[#EBEBEB]"><button onClick={() => onMonthChange(-1)} className="text-xs font-mono hover:text-[#0070F3]">&lt; Prev Month</button><div className="font-serif font-bold">{month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</div><div className="flex gap-3"><button onClick={() => onMonthChange(0)} className="text-xs font-mono text-[#0070F3]">Today</button><button onClick={() => onMonthChange(1)} className="text-xs font-mono hover:text-[#0070F3]">Next Month &gt;</button></div></div>
    <div className="grid grid-cols-7 border-b border-[#EBEBEB]">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <div key={day} className="p-2 text-[9px] uppercase font-mono text-[#4D4D4D]">{day}</div>)}</div>
    <div className="grid grid-cols-7">{cells.map((date, index) => {
      const key = date && dateKey(date);
      const dayTasks = key ? tasksByDate[key] || [] : [];
      const expanded = expandedDate === key;
      return <div key={`${key || 'empty'}-${index}`} className={`group min-h-[125px] border-r border-b border-[#F5F5F5] p-2 ${date ? 'bg-white' : 'bg-[#FAFAFA]'}`}>
        {date && <><div className="flex justify-between"><span className={`text-[10px] font-mono ${dateKey(new Date()) === key ? 'w-5 h-5 rounded-full bg-[#171717] text-white flex items-center justify-center' : 'text-[#4D4D4D]'}`}>{date.getDate()}</span><button onClick={() => onCreateForDate(key)} className="opacity-0 group-hover:opacity-100 text-[#0070F3] text-lg leading-none">+</button></div><div className="space-y-1 mt-2">{dayTasks.slice(0, expanded ? dayTasks.length : 3).map((task) => <button key={task._id} onClick={() => onSelectTask(task)} className={`block w-full truncate text-left rounded px-1.5 py-1 text-[9px] font-medium ${priorityColors[task.priority] || priorityColors.MEDIUM}`}>{task.title}</button>)}{dayTasks.length > 3 && <button onClick={() => setExpandedDate(expanded ? null : key)} className="text-[9px] text-[#0070F3] font-bold">+{expanded ? 'show less' : `${dayTasks.length - 3} more`}</button>}</div></>}
      </div>;
    })}</div>
  </div>;
}
