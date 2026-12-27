import SearchableSelect from '../../components/SearchableSelect.jsx';
export default function TaskDetailModal({ task, canUpdate, onClose, onStatusChange }) {
  if (!task) return null;
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
    <div className="bg-white rounded-lg border border-[#E4E7EC] shadow-xl w-full max-w-lg p-5">
      <div className="flex justify-between gap-4 border-b border-[#E4E7EC] pb-3"><div><div className="text-[9px] font-mono uppercase tracking-widest text-[#475467]">Task details</div><h2 className="text-lg font-serif font-bold mt-1">{task.title}</h2></div><button onClick={onClose} className="text-xl text-[#475467]">&times;</button></div>
      <div className="grid grid-cols-2 gap-4 text-xs mt-5"><div><span className="text-[9px] uppercase font-mono text-[#475467]">Assignee</span><p className="mt-1 font-semibold">{task.assignedTo?.firstName} {task.assignedTo?.lastName}</p></div><div><span className="text-[9px] uppercase font-mono text-[#475467]">Due date</span><p className="mt-1 font-semibold">{task.deadline ? new Date(task.deadline).toLocaleDateString() : '-'}</p></div><div><span className="text-[9px] uppercase font-mono text-[#475467]">Priority</span><p className="mt-1 font-semibold">{task.priority}</p></div><div><span className="text-[9px] uppercase font-mono text-[#475467]">Status</span><SearchableSelect disabled={!canUpdate} value={task.status} onChange={(event) => onStatusChange(task._id, event.target.value)} className="block mt-1 border border-[#E4E7EC] rounded px-2 py-1 text-xs"><option value="TODO">To Do</option><option value="IN_PROGRESS">In Progress</option><option value="REVIEW">In Review</option><option value="COMPLETED">Completed</option></SearchableSelect></div></div>
      {task.description && <div className="mt-5 bg-[#F8FAFC] rounded p-3 text-xs text-[#475467]">{task.description}</div>}
      <div className="flex justify-end mt-5"><button onClick={onClose} className="px-3 py-1.5 border border-[#E4E7EC] rounded text-xs">Close</button></div>
    </div>
  </div>;
}
