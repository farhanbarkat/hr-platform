import { useState } from 'react';
import { Assignee } from './TaskListView.jsx';

const columns = [
  { id: 'TODO', label: 'To Do', border: 'border-[#4D4D4D]' },
  { id: 'IN_PROGRESS', label: 'In Progress', border: 'border-[#0070F3]' },
  { id: 'REVIEW', label: 'In Review', border: 'border-[#7928CA]' },
  { id: 'COMPLETED', label: 'Completed', border: 'border-[#0070F3]' },
];

export default function TaskKanbanView({ tasks, canUpdate, onStatusChange, onSelectTask, onStartTimer, onOpenFiles, activeTimer, onStopTimer }) {
  const [dragging, setDragging] = useState(null);
  const [overColumn, setOverColumn] = useState(null);
  return <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
    {columns.map((column) => {
      const columnTasks = tasks.filter((task) => task.status === column.id);
      return <section key={column.id} onDragOver={(event) => { event.preventDefault(); setOverColumn(column.id); }} onDragLeave={() => setOverColumn(null)} onDrop={(event) => { event.preventDefault(); setOverColumn(null); const id = event.dataTransfer.getData('text/task-id'); if (id && canUpdate) onStatusChange(id, column.id); }} className={`min-h-[460px] rounded-lg border p-3 transition-colors ${overColumn === column.id ? 'border-[#0070F3] bg-[#D3E5FF]' : 'border-[#EBEBEB] bg-[#FAFAFA]/70'}`}>
        <header className={`flex items-center justify-between border-l-4 ${column.border} pl-2 pb-3 border-b border-[#EBEBEB]`}>
          <h2 className="text-xs font-mono font-bold uppercase">{column.label}</h2><span className="rounded-full bg-white border border-[#EBEBEB] px-2 py-0.5 text-[10px] font-mono">{columnTasks.length}</span>
        </header>
        <div className="space-y-3 mt-3">
          {columnTasks.map((task) => <article key={task._id} draggable={canUpdate} onDragStart={(event) => { setDragging(task._id); event.dataTransfer.setData('text/task-id', task._id); }} onDragEnd={() => setDragging(null)} onClick={() => onSelectTask(task)} className={`bg-white border border-[#EBEBEB] rounded-lg p-3 shadow-2xs cursor-pointer hover:border-[#0070F3] ${dragging === task._id ? 'opacity-50' : ''}`}>
            <div className="flex justify-between gap-2"><span className="text-[9px] font-mono font-bold rounded px-2 py-1 bg-[#D3E5FF] text-[#0070F3]">{task.priority}</span><span className="text-[10px] font-mono text-[#4D4D4D]">{task.deadline ? new Date(task.deadline).toLocaleDateString() : '-'}</span></div>
            <h3 className="font-bold text-xs mt-3">{task.title}</h3>
            <div className="mt-3 pt-2 border-t border-[#F5F5F5] flex items-center justify-between gap-2"><Assignee task={task} /><div className="flex gap-1"><button onClick={(event) => { event.stopPropagation(); onOpenFiles(task); }} className="text-[9px] border border-[#EBEBEB] rounded px-1.5 py-1 text-[#4D4D4D]">Files</button>{(activeTimer?.taskId?._id || activeTimer?.taskId) === task._id ? <button onClick={(event) => { event.stopPropagation(); onStopTimer(); }} className="text-[9px] bg-[#EE0000] text-white rounded px-1.5 py-1">Stop</button> : <button onClick={(event) => { event.stopPropagation(); onStartTimer(task._id); }} className="text-[9px] bg-[#0070F3] text-white rounded px-1.5 py-1">Log</button>}</div></div>
          </article>)}
          {!columnTasks.length && <div className="border border-dashed border-[#EBEBEB] rounded py-10 text-center text-[10px] text-[#4D4D4D]">Drop tasks here</div>}
        </div>
      </section>;
    })}
  </div>;
}
