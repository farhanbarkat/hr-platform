import SearchableSelect from '../../components/SearchableSelect.jsx';
const priorityClasses = {
  LOW: 'bg-[#F2F4F7] text-[#475467]',
  MEDIUM: 'bg-[#EFF4FF] text-[#1570EF]',
  HIGH: 'bg-[#FFEFCF] text-[#1570EF]',
  URGENT: 'bg-[#F7D4D6] text-[#EE0000]',
};

const isOverdue = (task) => {
  if (task.status === 'COMPLETED' || !task.deadline) return false;
  const due = String(task.deadline).slice(0, 10);
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return due < todayKey;
};

export default function TaskListView({ tasks, canUpdate, onStatusChange, onSelectTask }) {
  return (
    <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="bg-[#F8FAFC] text-[9px] uppercase tracking-wider text-[#475467] font-mono">
          <tr>{['Task Title & Category', 'Assignee', 'Priority', 'Due Date', 'Status'].map((head) => (
            <th key={head} className="text-left px-4 py-3 whitespace-nowrap">{head}</th>
          ))}</tr>
        </thead>
        <tbody>
          {tasks.map((task) => (
            <tr key={task._id} onClick={() => onSelectTask(task)} className="border-t border-[#F2F4F7] hover:bg-[#F8FAFC] cursor-pointer">
              <td className="px-4 py-3 min-w-[240px]">
                <div className="font-semibold text-[#101828]">{task.title}</div>
                <div className="text-[10px] text-[#475467]">{task.teamId?.name || 'Unassigned team'}</div>
              </td>
              <td className="px-4 py-3 whitespace-nowrap"><Assignee task={task} /></td>
              <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[9px] font-mono font-bold ${priorityClasses[task.priority] || priorityClasses.MEDIUM}`}>{task.priority}</span></td>
              <td className={`px-4 py-3 whitespace-nowrap font-mono ${isOverdue(task) ? 'text-[#EE0000] font-bold' : 'text-[#475467]'}`}>
                {isOverdue(task) ? 'OVERDUE · ' : ''}{task.deadline ? new Date(task.deadline).toLocaleDateString() : '-'}
              </td>
              <td className="px-4 py-3" onClick={(event) => event.stopPropagation()}>
                <SearchableSelect disabled={!canUpdate} value={task.status} onChange={(event) => onStatusChange(task._id, event.target.value)} className="border border-[#E4E7EC] rounded px-2 py-1 text-[10px] font-mono bg-white">
                  {['TODO', 'IN_PROGRESS', 'REVIEW', 'COMPLETED'].map((status) => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}
                </SearchableSelect>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!tasks.length && <div className="py-12 text-center text-xs text-[#475467]">No tasks match the active filters.</div>}
    </div>
  );
}

export function Assignee({ task }) {
  const name = `${task.assignedTo?.firstName || ''} ${task.assignedTo?.lastName || ''}`.trim() || 'Unassigned';
  return <span className="flex items-center gap-2"><span className="w-6 h-6 rounded-full bg-[#101828] text-white flex items-center justify-center text-[9px] font-bold">{name.charAt(0).toUpperCase()}</span><span>{name}</span></span>;
}
