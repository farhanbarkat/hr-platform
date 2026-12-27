import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { PERMISSIONS } from '../../config/permissions.js';
import CreateTaskModal from './CreateTaskModal.jsx';
import TaskAttachmentDrawer from './TaskAttachmentDrawer.jsx';
import TaskCalendarView from './TaskCalendarView.jsx';
import TaskDetailModal from './TaskDetailModal.jsx';
import TaskKanbanView from './TaskKanbanView.jsx';
import TaskListView from './TaskListView.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const viewOptions = ['list', 'board', 'calendar'];
const monthStart = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
const monthEnd = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()).padStart(2, '0')}`;

export default function TaskWorkspaceDesk() {
  const { hasPermission } = useAuth();
  const canReadTasks = hasPermission(PERMISSIONS.TASK.READ);
  const canCreateTasks = hasPermission(PERMISSIONS.TASK.CREATE);
  const canUpdateTasks = hasPermission(PERMISSIONS.TASK.UPDATE);
  const [view, setView] = useState(() => localStorage.getItem('hr_task_active_view') || 'list');
  const [tasks, setTasks] = useState([]);
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [calendarMonth, setCalendarMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);
  const [selectedTask, setSelectedTask] = useState(null);
  const [inspectTaskForFiles, setInspectTaskForFiles] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [initialDueDate, setInitialDueDate] = useState('');
  const [activeTimer, setActiveTimer] = useState(null);
  const [timerSeconds, setTimerSeconds] = useState(0);

  useEffect(() => {
    localStorage.setItem('hr_task_active_view', view);
  }, [view]);

  const fetchTasks = useCallback(async () => {
    if (!canReadTasks) return;
    try {
      setLoading(true);
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (priority) params.priority = priority;
      if (assignedTo) params.assignedTo = assignedTo;
      if (view === 'calendar') {
        params.startDate = monthStart(calendarMonth);
        params.endDate = monthEnd(calendarMonth);
      }
      const response = await apiClient.get('/tasks', { params });
      setTasks(response.data?.data || []);
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'Tasks could not be loaded. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  }, [assignedTo, calendarMonth, canReadTasks, priority, search, view]);

  const fetchActiveTimer = useCallback(async () => {
    try {
      const response = await apiClient.get('/task-time-logs/active');
      const timer = response.data?.data?.activeTimer || null;
      setActiveTimer(timer);
      if (timer?.startedAt) setTimerSeconds(Math.max(0, Math.floor((Date.now() - new Date(timer.startedAt).getTime()) / 1000)));
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'The active timer could not be checked. Refresh the page and try again.' });
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { fetchTasks(); fetchActiveTimer(); }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchActiveTimer, fetchTasks]);

  useEffect(() => {
    if (!activeTimer) return undefined;
    const interval = window.setInterval(() => setTimerSeconds((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(interval);
  }, [activeTimer]);

  const handleStatusChange = async (taskId, nextStatus) => {
    if (!canUpdateTasks) return;
    const previousTasks = tasks;
    const previousSelected = selectedTask;
    setTasks((current) => current.map((task) => task._id === taskId ? { ...task, status: nextStatus } : task));
    setSelectedTask((task) => task?._id === taskId ? { ...task, status: nextStatus } : task);
    try {
      await apiClient.patch(`/tasks/${taskId}/status`, { status: nextStatus });
      setFeedback({ ok: true, text: 'Task status updated.' });
    } catch (error) {
      setTasks(previousTasks);
      setSelectedTask(previousSelected);
      setFeedback({ ok: false, text: error.response?.data?.message || 'The task status could not be saved. The previous status was restored.' });
    }
  };

  const handleCreate = (date = '') => {
    setInitialDueDate(date);
    setCreateOpen(true);
  };

  const assignees = useMemo(() => {
    const map = new Map();
    tasks.forEach((task) => {
      if (task.assignedTo?._id) map.set(task.assignedTo._id, `${task.assignedTo.firstName || ''} ${task.assignedTo.lastName || ''}`.trim());
    });
    return Array.from(map, ([id, name]) => ({ id, name }));
  }, [tasks]);

  const formatTime = (seconds) => `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const startTimer = async (taskId) => {
    try {
      await apiClient.post('/task-time-logs/start', { taskId });
      await fetchActiveTimer();
      setFeedback({ ok: true, text: 'Timer started.' });
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'The timer could not be started. Refresh the page and try again.' });
    }
  };
  const stopTimer = async () => {
    if (!activeTimer) return;
    try {
      await apiClient.post('/task-time-logs/stop', { timeLogId: activeTimer._id, taskId: activeTimer.taskId?._id || activeTimer.taskId });
      setActiveTimer(null);
      setFeedback({ ok: true, text: 'Time log saved.' });
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'The timer could not be stopped. Refresh the page and try again.' });
    }
  };

  if (!canReadTasks) return <div className="p-6 text-sm text-[#475467] border border-[#E4E7EC] rounded-lg bg-white">Task workspace access is not assigned to this account.</div>;

  return <div className="max-w-[1500px] mx-auto space-y-5 font-sans text-[#101828] pb-20">
    <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#E4E7EC] pb-5">
      <div><div className="text-[10px] uppercase tracking-widest font-mono text-[#475467]">TASK ORCHESTRATION // WORKSPACE DESK</div><h1 className="text-2xl font-serif font-bold mt-1">Task Management</h1><p className="text-xs text-[#475467] mt-1">Switch views without losing your active workload filters.</p></div>
      {canCreateTasks && <button onClick={() => handleCreate()} className="px-4 py-2 bg-[#1570EF] text-white text-xs font-mono font-bold rounded">+ New Task</button>}
    </header>

    {activeTimer && <div className="flex items-center justify-between bg-[#EFF4FF] border border-[#EFF4FF] rounded-lg px-4 py-3"><span className="text-xs font-bold">{activeTimer.taskId?.title || 'Active task'}</span><div className="flex items-center gap-3"><span className="font-mono font-bold">{formatTime(timerSeconds)}</span><button onClick={stopTimer} className="px-3 py-1 bg-[#EE0000] text-white rounded text-xs">Stop</button></div></div>}
    {feedback && <div className={`px-3 py-2 rounded text-xs border ${feedback.ok ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]' : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'}`}>{feedback.text}</div>}

    <div className="bg-white border border-[#E4E7EC] rounded-lg p-3 flex flex-col xl:flex-row gap-3">
      <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search task title or description..." className="flex-1 border border-[#E4E7EC] rounded px-3 py-2 text-xs" />
      <SearchableSelect value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)} className="border border-[#E4E7EC] rounded px-3 py-2 text-xs"><option value="">All Assignees</option>{assignees.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</SearchableSelect>
      <SearchableSelect value={priority} onChange={(event) => setPriority(event.target.value)} className="border border-[#E4E7EC] rounded px-3 py-2 text-xs"><option value="">All Priorities</option>{['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((value) => <option key={value} value={value}>{value.charAt(0) + value.slice(1).toLowerCase()}</option>)}</SearchableSelect>
      <div className="flex rounded border border-[#E4E7EC] overflow-hidden">{viewOptions.map((option) => <button key={option} onClick={() => setView(option)} className={`px-3 py-2 text-xs font-mono capitalize ${view === option ? 'bg-[#101828] text-white' : 'bg-white text-[#475467]'}`}>{option}</button>)}</div>
    </div>

    {loading && <div className="text-center text-xs text-[#475467] py-8">Loading tasks...</div>}
    {!loading && view === 'list' && <TaskListView tasks={tasks} canUpdate={canUpdateTasks} onStatusChange={handleStatusChange} onSelectTask={setSelectedTask} />}
    {!loading && view === 'board' && <TaskKanbanView tasks={tasks} canUpdate={canUpdateTasks} onStatusChange={handleStatusChange} onSelectTask={setSelectedTask} onStartTimer={startTimer} onOpenFiles={setInspectTaskForFiles} activeTimer={activeTimer} onStopTimer={stopTimer} />}
    {!loading && view === 'calendar' && <TaskCalendarView month={calendarMonth} tasks={tasks} onSelectTask={setSelectedTask} onCreateForDate={handleCreate} onMonthChange={(direction) => setCalendarMonth(direction === 0 ? new Date(new Date().getFullYear(), new Date().getMonth(), 1) : new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + direction, 1))} />}

    <CreateTaskModal isOpen={createOpen} initialDueDate={initialDueDate} onClose={() => setCreateOpen(false)} onTaskCreated={fetchTasks} />
    <TaskDetailModal task={selectedTask} canUpdate={canUpdateTasks} onClose={() => setSelectedTask(null)} onStatusChange={handleStatusChange} />
    <TaskAttachmentDrawer task={inspectTaskForFiles} onClose={() => setInspectTaskForFiles(null)} />
  </div>;
}
