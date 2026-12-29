import { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { localTodayIso } from '../../lib/localDate.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const statusStyles = {
  PRESENT: 'bg-[#EFF4FF] text-[#1570EF]',
  LATE: 'bg-[#FFEFCF] text-[#1570EF]',
  HALF_DAY: 'bg-[#FFEFCF] text-[#1570EF]',
  HALF_DAY_LEAVE: 'bg-[#D8CCF1] text-[#7928CA]',
  ABSENT: 'bg-[#F7D4D6] text-[#EE0000]',
  ON_LEAVE: 'bg-[#D8CCF1] text-[#7928CA]',
  WEEKLY_OFF: 'bg-[#F2F4F7] text-[#475467]',
  HOLIDAY: 'bg-[#F2F4F7] text-[#475467]',
  UPCOMING: 'bg-[#F2F4F7] text-[#475467]',
  NOT_MARKED: 'bg-[#F2F4F7] text-[#475467]',
};

const unwrap = (response) => response?.data?.data || response?.data || {};
const hours = (value) => Number(value || 0).toFixed(2);

function KpiCard({ label, value }) {
  return <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 shadow-2xs">
    <div className="text-[9px] uppercase tracking-widest font-mono text-[#475467]">{label}</div>
    <div className="text-2xl font-bold font-mono text-[#101828] mt-2">{value}</div>
  </div>;
}

function StatusBadge({ status }) {
  return <span className={`inline-flex rounded-full px-2 py-1 text-[9px] font-mono font-bold ${statusStyles[status] || statusStyles.ABSENT}`}>{String(status || '').replace('_', ' ')}</span>;
}

export default function MonthlyTelemetryReport() {
  const [todayYear, todayMonth] = localTodayIso().split('-').map(Number);
  const [month, setMonth] = useState(todayMonth);
  const [year, setYear] = useState(todayYear);
  const [departmentId, setDepartmentId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [report, setReport] = useState(null);
  const [overview, setOverview] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const detailCache = useMemo(() => new Map(), [month, year, departmentId]);

  const loadReport = async (id = employeeId) => {
    try {
      setError('');
      if (id) {
        const cached = detailCache.get(id);
        if (cached) {
          setReport(cached);
          return;
        }
        setDetailLoading(true);
      } else {
        setLoading(true);
      }
      const params = { month, year };
      if (departmentId && !id) params.departmentId = departmentId;
      if (id) params.employeeId = id;
      const response = await apiClient.get('/reports/monthly-telemetry', { params });
      const data = unwrap(response);
      setReport(data);
      if (data.mode === 'ALL') {
        setOverview(data);
        setEmployees(data.employees || data.summaryList || []);
      } else if (id) {
        detailCache.set(id, data);
      }
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'The monthly report could not be loaded. Refresh the page and try again.');
    } finally {
      setLoading(false);
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => loadReport(), 0);
    return () => clearTimeout(timer);
  }, [month, year, departmentId]); // eslint-disable-line react-hooks/exhaustive-deps

  const departments = useMemo(() => {
    const map = new Map();
    employees.forEach((item) => item.departmentId && map.set(item.departmentId, item.department));
    return Array.from(map, ([id, name]) => ({ id, name }));
  }, [employees]);
  const employeeOptions = employees.filter((item) => `${item.name} ${item.employeeId}`.toLowerCase().includes(employeeSearch.toLowerCase()));
  const allMetrics = (report?.summaryList || []).filter((item) => `${item.name} ${item.employeeId} ${item.department}`.toLowerCase().includes(employeeSearch.toLowerCase()));
  const totalPages = Math.max(1, Math.ceil(allMetrics.length / pageSize));
  const pagedMetrics = allMetrics.slice((page - 1) * pageSize, page * pageSize);
  const averageAttendance = allMetrics.length
    ? Math.round(allMetrics.reduce((total, item) => total + ((item.presentDays + item.halfDays * 0.5) / Math.max(item.scheduledWorkingDays, 1)) * 100, 0) / allMetrics.length)
    : 0;
  const totals = allMetrics.reduce((result, item) => ({
    hours: result.hours + Number(item.totalWorkedHours || 0),
    late: result.late + Number(item.lateCount || 0),
    tasks: result.tasks + Number(item.tasksCompleted || 0),
  }), { hours: 0, late: 0, tasks: 0 });

  const exportCsv = () => {
    const headers = ['Employee', 'Department', 'Working Days', 'Present', 'Absent', 'Late Count', 'Late Minutes', 'Leaves', 'Worked Hours', 'Tasks Done'];
    const rows = allMetrics.map((item) => [item.name, item.department, item.scheduledWorkingDays, item.presentDays, item.absentDays, item.lateCount, item.totalLateMinutes, item.approvedLeaveDays, item.totalWorkedHours, item.tasksCompleted]);
    const csv = [headers, ...rows].map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `monthly-telemetry-${year}-${String(month).padStart(2, '0')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const showSpecific = report?.mode === 'SPECIFIC';
  return <div className="max-w-[1500px] mx-auto space-y-6 font-sans text-[#101828] pb-12">
    <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#E4E7EC] pb-5">
      <div>
        <div className="text-[10px] uppercase tracking-widest font-mono text-[#475467]">REPORTING DESK // WORKFORCE TELEMETRY</div>
        <h1 className="text-2xl font-serif font-bold mt-1">Monthly Reports</h1>
        <p className="text-xs text-[#475467] mt-1">Attendance starts from each person's joining date. Days before joining, and days that have not happened yet, are left out.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <SearchableSelect value={month} onChange={(event) => { setMonth(Number(event.target.value)); setPage(1); }} className="border border-[#E4E7EC] bg-white rounded px-3 py-2 text-xs">
          {monthNames.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
        </SearchableSelect>
        <input type="number" value={year} min="2000" max="2100" onChange={(event) => { setYear(Number(event.target.value)); setPage(1); }} className="w-24 border border-[#E4E7EC] bg-white rounded px-3 py-2 text-xs" />
        {report?.mode === 'ALL' && <button onClick={exportCsv} className="bg-[#101828] text-white rounded px-3 py-2 text-xs font-bold">Export CSV</button>}
      </div>
    </div>

    <div className="flex flex-col md:flex-row gap-3">
      <SearchableSelect value={showSpecific ? employeeId : ''} onChange={(event) => { const id = event.target.value; setEmployeeId(id); if (id) loadReport(id); }} className="border border-[#E4E7EC] bg-white rounded px-3 py-2 text-xs min-w-[250px]">
        <option value="">All Employees (Company Overview)</option>
        {employeeOptions.map((item) => <option key={item._id} value={item._id}>{item.name} ({item.employeeId})</option>)}
      </SearchableSelect>
      {!showSpecific && <SearchableSelect value={departmentId} onChange={(event) => { setDepartmentId(event.target.value); setPage(1); }} className="border border-[#E4E7EC] bg-white rounded px-3 py-2 text-xs">
        <option value="">All Departments</option>
        {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
      </SearchableSelect>}
      <input value={employeeSearch} onChange={(event) => { setEmployeeSearch(event.target.value); setPage(1); }} placeholder="Search employees..." className="border border-[#E4E7EC] bg-white rounded px-3 py-2 text-xs" />
    </div>

    {error && <div className="border border-[#EE0000] bg-[#F7D4D6] text-[#C50000] px-4 py-3 text-xs">{error}</div>}
    {loading && <div className="bg-white border border-[#E4E7EC] rounded-lg p-8 text-center text-xs text-[#475467]">Loading monthly telemetry...</div>}
    {detailLoading && <div className="bg-white border border-[#E4E7EC] rounded-lg p-8 text-center text-xs text-[#475467]">Loading employee detail...</div>}

    {!loading && !detailLoading && showSpecific && <SpecificView report={report} onBack={() => { setEmployeeId(''); if (overview) setReport(overview); else loadReport(''); }} />}
    {!loading && !showSpecific && report && <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Average Attendance" value={`${averageAttendance}%`} />
        <KpiCard label="Total Worked Hours" value={hours(totals.hours)} />
        <KpiCard label="Late Arrivals" value={totals.late} />
        <KpiCard label="Tasks Completed" value={totals.tasks} />
      </div>
      <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-[#F8FAFC] text-[9px] uppercase tracking-wider text-[#475467] font-mono"><tr>{['Employee', 'Department', 'Working Days', 'Present', 'Absent', 'Late (Count / Mins)', 'Leaves', 'Worked Hrs', 'Tasks Done'].map((head) => <th key={head} className="text-left px-4 py-3 whitespace-nowrap">{head}</th>)}</tr></thead>
          <tbody>{pagedMetrics.map((item) => <tr key={item._id} onClick={() => { setEmployeeId(item._id); loadReport(item._id); }} className="border-t border-[#F2F4F7] hover:bg-[#F8FAFC] cursor-pointer">
            <td className="px-4 py-3 font-semibold whitespace-nowrap">{item.name}<div className="text-[10px] text-[#475467] font-normal">{item.employeeId}</div></td><td className="px-4 py-3">{item.department}</td><td className="px-4 py-3">{item.scheduledWorkingDays}</td><td className="px-4 py-3 text-[#1570EF]">{item.presentDays}</td><td className="px-4 py-3">{item.absentDays}</td><td className="px-4 py-3">{item.lateCount} / {item.totalLateMinutes}m</td><td className="px-4 py-3">{item.approvedLeaveDays}</td><td className="px-4 py-3">{hours(item.totalWorkedHours)}</td><td className="px-4 py-3">{item.tasksCompleted} / {item.tasksAssigned}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-xs text-[#475467]">
        <span>{allMetrics.length} employees · page {page} of {totalPages}</span>
        <div className="flex gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} className="rounded border border-[#E4E7EC] px-3 py-1 disabled:opacity-40">Previous</button>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))} className="rounded border border-[#E4E7EC] px-3 py-1 disabled:opacity-40">Next</button>
        </div>
      </div>
    </div>}
  </div>;
}

function SpecificView({ report, onBack }) {
  const { kpis, employee, dailyTimeline = [], leaves = [], tasks = [], financials = {} } = report;
  return <div className="space-y-5">
    <button onClick={onBack} className="text-xs font-bold text-[#1570EF] hover:underline">← Back to All Employees</button>
    <div><h2 className="text-xl font-serif font-bold">{employee.name}</h2><p className="text-xs text-[#475467]">{employee.employeeId} · {employee.department} · {employee.designation}{employee.dateOfJoining ? ` · Joined ${String(employee.dateOfJoining).slice(0, 10)}` : ''}</p></div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <KpiCard label="Attendance Rate" value={`${Math.round(((kpis.presentDays + kpis.halfDays * 0.5) / Math.max(kpis.scheduledWorkingDays, 1)) * 100)}%`} /><KpiCard label="Total Worked Hours" value={hours(kpis.totalWorkedHours)} /><KpiCard label="Late Arrivals (Mins)" value={kpis.totalLateMinutes} /><KpiCard label="Tasks Completed" value={kpis.tasksCompleted} />
    </div>
    <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-x-auto"><table className="w-full text-xs"><thead className="bg-[#F8FAFC] text-[9px] uppercase tracking-wider text-[#475467] font-mono"><tr>{['Date', 'Day', 'Scheduled Shift', 'Punch In', 'Punch Out', 'Worked Hrs', 'Late', 'Early', 'Status'].map((head) => <th key={head} className="text-left px-4 py-3 whitespace-nowrap">{head}</th>)}</tr></thead><tbody>{dailyTimeline.map((day) => <tr key={day.date} className="border-t border-[#F2F4F7]"><td className="px-4 py-3 font-mono">{day.date}</td><td className="px-4 py-3">{day.day}</td><td className="px-4 py-3">{day.scheduledShift}</td><td className="px-4 py-3">{day.punchIn ? new Date(day.punchIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-'}</td><td className="px-4 py-3">{day.punchOut ? new Date(day.punchOut).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-'}</td><td className="px-4 py-3">{hours(day.workedMinutes / 60)}</td><td className="px-4 py-3">{day.lateMinutes ? `${day.lateMinutes}m` : '-'}</td><td className="px-4 py-3">{day.earlyLeaveMinutes ? `${day.earlyLeaveMinutes}m` : '-'}</td><td className="px-4 py-3"><StatusBadge status={day.status} /></td></tr>)}</tbody></table></div>
    <div className="grid lg:grid-cols-3 gap-4"><ActivityCard title={`Leave Requests (${leaves.length})`} items={leaves.map((item) => `${item.status}: ${new Date(item.startDate).toLocaleDateString()} - ${new Date(item.endDate).toLocaleDateString()}`)} /><ActivityCard title={`Tasks (${tasks.length})`} items={tasks.map((item) => `${item.title} · ${item.status}`)} /><ActivityCard title="Financial Activity" items={[...(financials.loanRepayments || []).map((item) => `Loan deduction: ${item.amount}`), ...(financials.expenseClaims || []).map((item) => `Expense ${item.status}: ${item.amount}`)]} /></div>
  </div>;
}

function ActivityCard({ title, items }) {
  return <div className="bg-white border border-[#E4E7EC] rounded-lg p-4"><h3 className="text-xs font-bold mb-3">{title}</h3>{items.length ? <ul className="space-y-2 text-[11px] text-[#475467]">{items.map((item, index) => <li key={`${item}-${index}`} className="border-b border-[#F2F4F7] pb-2">{item}</li>)}</ul> : <p className="text-[11px] text-[#667085]">No activity recorded.</p>}</div>;
}
