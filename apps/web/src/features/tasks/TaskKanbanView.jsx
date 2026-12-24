import { useState } from 'react';
import { Assignee } from './TaskListView.jsx';

const columns = [
  { id: 'TODO', label: 'To Do', border: 'border-[#475467]' },
  { id: 'IN_PROGRESS', label: 'In Progress', border: 'border-[#1570EF]' },
  { id: 'REVIEW', label: 'In Review', border: 'border-[#7928CA]' },
  { id: 'COMPLETED', label: 'Completed', border: 'border-[#1570EF]' },
];

export default function TaskKanbanView({ tasks, canUpdate, onStatusChange, onSelectTask, onStartTimer, onOpenFiles, activeTimer, onStopTimer }) {
  const [dragging, setDragging] = useState(null);
  const [overColumn, setOverColumn] = useState(null);
  return <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
    {columns.map((column) => {
      const columnTasks = tasks.filter((task) => task.status === column.id);
      return <section key={column.id} onDragOver={(event) => { event.preventDefault(); setOverColumn(column.id); }} onDragLeave={() => setOverColumn(null)} onDrop={(event) => { event.preventDefault(); setOverColumn(null); const id = event.dataTransfer.getData('text/task-id'); if (id && canUpdate) onStatusChange(id, column.id); }} className={`min-h-[460px] rounded-lg border p-3 transition-colors ${overColumn === column.id ? 'border-[#1570EF] bg-[#EFF4FF]' : 'border-[#E4E7EC] bg-[#F8FAFC]/70'}`}>
        <header className={`flex items-center justify-between border-l-4 ${column.border} pl-2 pb-3 border-b border-[#E4E7EC]`}>
          <h2 className="text-xs font-mono font-bold uppercase">{column.label}</h2><span className="rounded-full bg-white border border-[#E4E7EC] px-2 py-0.5 text-[10px] font-mono">{columnTasks.length}</span>
        </header>
        <div className="space-y-3 mt-3">
          {columnTasks.map((task) => <article key={task._id} draggable={canUpdate} onDragStart={(event) => { setDragging(task._id); event.dataTransfer.setData('text/task-id', task._id); }} onDragEnd={() => setDragging(null)} onClick={() => onSelectTask(task)} className={`bg-white border border-[#E4E7EC] rounded-lg p-3 shadow-2xs cursor-pointer hover:border-[#1570EF] ${dragging === task._id ? 'opacity-50' : ''}`}>
            <div className="flex justify-between gap-2"><span className="text-[9px] font-mono font-bold rounded px-2 py-1 bg-[#EFF4FF] text-[#1570EF]">{task.priority}</span><span className="text-[10px] font-mono text-[#475467]">{task.deadline ? new Date(task.deadline).toLocaleDateString() : '-'}</span></div>
            <h3 className="font-bold text-xs mt-3">{task.title}</h3>
            <div className="mt-3 pt-2 border-t border-[#F2F4F7] flex items-center justify-between gap-2"><Assignee task={task} /><div className="flex gap-1"><button onClick={(event) => { event.stopPropagation(); onOpenFiles(task); }} className="text-[9px] border border-[#E4E7EC] rounded px-1.5 py-1 text-[#475467]">Files</button>{(activeTimer?.taskId?._id || activeTimer?.taskId) === task._id ? <button onClick={(event) => { event.stopPropagation(); onStopTimer(); }} className="text-[9px] bg-[#EE0000] text-white rounded px-1.5 py-1">Stop</button> : <button onClick={(event) => { event.stopPropagation(); onStartTimer(task._id); }} className="text-[9px] bg-[#1570EF] text-white rounded px-1.5 py-1">Log</button>}</div></div>
          </article>)}
          {!columnTasks.length && <div className="border border-dashed border-[#E4E7EC] rounded py-10 text-center text-[10px] text-[#475467]">Drop tasks here</div>}
        </div>
      </section>;
    })}
  </div>;
}
