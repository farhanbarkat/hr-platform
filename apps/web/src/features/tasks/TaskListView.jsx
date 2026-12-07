const priorityClasses = {
  LOW: 'bg-[#F5F5F5] text-[#4D4D4D]',
  MEDIUM: 'bg-[#D3E5FF] text-[#0070F3]',
  HIGH: 'bg-[#FFEFCF] text-[#0070F3]',
  URGENT: 'bg-[#F7D4D6] text-[#EE0000]',
};

const isOverdue = (task) => task.status !== 'COMPLETED' && task.deadline && new Date(task.deadline) < new Date();

export default function TaskListView({ tasks, canUpdate, onStatusChange, onSelectTask }) {
  return (
    <div className="bg-white border border-[#EBEBEB] rounded-lg overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="bg-[#FAFAFA] text-[9px] uppercase tracking-wider text-[#4D4D4D] font-mono">
          <tr>{['Task Title & Category', 'Assignee', 'Priority', 'Due Date', 'Status'].map((head) => (
            <th key={head} className="text-left px-4 py-3 whitespace-nowrap">{head}</th>
          ))}</tr>
        </thead>
        <tbody>
          {tasks.map((task) => (
            <tr key={task._id} onClick={() => onSelectTask(task)} className="border-t border-[#F5F5F5] hover:bg-[#FAFAFA] cursor-pointer">
              <td className="px-4 py-3 min-w-[240px]">
                <div className="font-semibold text-[#171717]">{task.title}</div>
                <div className="text-[10px] text-[#4D4D4D]">{task.teamId?.name || 'Unassigned team'}</div>
              </td>
              <td className="px-4 py-3 whitespace-nowrap"><Assignee task={task} /></td>
              <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[9px] font-mono font-bold ${priorityClasses[task.priority] || priorityClasses.MEDIUM}`}>{task.priority}</span></td>
              <td className={`px-4 py-3 whitespace-nowrap font-mono ${isOverdue(task) ? 'text-[#EE0000] font-bold' : 'text-[#4D4D4D]'}`}>
                {isOverdue(task) ? 'OVERDUE · ' : ''}{task.deadline ? new Date(task.deadline).toLocaleDateString() : '-'}
              </td>
              <td className="px-4 py-3" onClick={(event) => event.stopPropagation()}>
                <select disabled={!canUpdate} value={task.status} onChange={(event) => onStatusChange(task._id, event.target.value)} className="border border-[#EBEBEB] rounded px-2 py-1 text-[10px] font-mono bg-white">
                  {['TODO', 'IN_PROGRESS', 'REVIEW', 'COMPLETED'].map((status) => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!tasks.length && <div className="py-12 text-center text-xs text-[#4D4D4D]">No tasks match the active filters.</div>}
    </div>
  );
}

export function Assignee({ task }) {
  const name = `${task.assignedTo?.firstName || ''} ${task.assignedTo?.lastName || ''}`.trim() || 'Unassigned';
  return <span className="flex items-center gap-2"><span className="w-6 h-6 rounded-full bg-[#171717] text-white flex items-center justify-center text-[9px] font-bold">{name.charAt(0).toUpperCase()}</span><span>{name}</span></span>;
}
