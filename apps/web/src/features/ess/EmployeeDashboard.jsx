import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';
import { formatAmount } from '../../lib/money.js';
import { useAuth } from '../../context/AuthContext.jsx';
import ApplyLeaveModal from '../leave/ApplyLeaveModal.jsx';
import MyResignationCard from './MyResignationCard.jsx';
import AttendancePunchCard from '../attendance/AttendancePunchCard.jsx';
import ProposeShiftSwapModal from './ProposeShiftSwapModal.jsx';
import ShiftSwapDesk from '../shifts/ShiftSwapDesk.jsx';
import PromotionOffersPanel from './PromotionOffersPanel.jsx';
import AnnouncementFeed from '../../components/AnnouncementFeed.jsx';
import PayslipDownloadButton from '../payroll/PayslipDownloadButton.jsx';
import EventLinkControls, { EventModeBadge } from '../calendar/EventLinkControls.jsx';

const rosterDateKey = (date) => {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

export default function EmployeeDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [dashboardData, setDashboardData] = useState(null);
  const [error, setError] = useState(null);
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);

  // 🔄 Shift Swap State Management
  const [isSwapModalOpen, setIsSwapModalOpen] = useState(false);
  const [swapRefreshKey, setSwapRefreshKey] = useState(0);

  // 🏦 Loan Application & Telemetry State
  const [myLoans, setMyLoans] = useState([]);
  const [isLoanModalOpen, setIsLoanModalOpen] = useState(false);
  const [loanSubmitting, setLoanSubmitting] = useState(false);
  const [loanForm, setLoanForm] = useState({
    requestType: 'SALARY_ADVANCE',
    principal: '',
    tenureMonths: 12,
    purpose: '',
  });
  const [loanFeedback, setLoanFeedback] = useState(null);

  // 💰 Employee Active Salary & History State (Added)
  const [activeSalary, setActiveSalary] = useState(null);
  const [salaryHistory, setSalaryHistory] = useState([]);
  const [salaryLoading, setSalaryLoading] = useState(false);
  const [upcomingSchedule, setUpcomingSchedule] = useState(null);
  const [upcomingEvents, setUpcomingEvents] = useState([]);

  // 1. Fetch Core Dashboard Telemetry
  const fetchDashboard = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await apiClient.get('/ess/dashboard');
      if (res.data?.data) {
        const now = new Date();
        let attendance = res.data.data.attendance;
        try {
          const monthRes = await apiClient.get(`/attendance/my?month=${now.getMonth() + 1}&year=${now.getFullYear()}`);
          const summary = monthRes.data?.data?.summary;
          if (summary) {
            attendance = {
              ...attendance,
              presentDays: (summary.presentOnTimeDays || 0) + (summary.lateDays || 0),
              absentDays: summary.absentDays || 0,
              leaveDays: summary.leaveDays || 0,
              lateDays: summary.lateDays || 0,
              halfDays: summary.halfDays || 0,
              totalLoggedDays: summary.totalWorkingDays || 0,
            };
          }
        } catch {
          // Keep the dashboard summary if the month view is unavailable.
        }
        setDashboardData({ ...res.data.data, attendance });
      }
    } catch (err) {
      setError(
        err.response?.data?.message ||
        'Employee record not found. Please ensure your user account is linked to an active Employee profile.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // 2. Fetch Employee Personal Loans (TICKET-029)
  const fetchMyLoans = useCallback(async () => {
    try {
      const res = await apiClient.get('/loans/my-loans');
      setMyLoans(res.data?.data || []);
    } catch (err) {
      console.warn('Failed to load employee loans:', err);
    }
  }, []);

  // 3. Fetch Employee Compensation / Salary Structure (Added)
  const fetchMyCompensation = useCallback(async (employeeId) => {
    if (!employeeId) return;
    try {
      setSalaryLoading(true);
      const [activeRes, historyRes] = await Promise.all([
        apiClient.get(`/salary-structures/employee/${employeeId}/active`).catch(() => ({ data: { data: null } })),
        apiClient.get(`/salary-structures/employee/${employeeId}/history`).catch(() => ({ data: { data: [] } }))
      ]);

      setActiveSalary(activeRes.data?.data || activeRes.data || null);
      const histData = historyRes.data?.data || historyRes.data || [];
      setSalaryHistory(Array.isArray(histData) ? histData : []);
    } catch (err) {
      console.warn('Failed to load compensation data:', err);
    } finally {
      setSalaryLoading(false);
    }
  }, []);

  const fetchUpcomingSchedule = useCallback(async (employeeId) => {
    if (!employeeId) return;
    const start = new Date();
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    try {
      const response = await apiClient.get(
        `/shifts/roster?startDate=${rosterDateKey(start)}&endDate=${rosterDateKey(end)}`
      );
      const employees = response.data?.data?.employees || [];
      setUpcomingSchedule(employees.find((entry) => entry.employee?._id === employeeId) || null);
    } catch (err) {
      console.warn('Failed to load upcoming schedule:', err);
    }
  }, []);

  const fetchUpcomingEvents = useCallback(async () => {
    try {
      const start = new Date();
      const end = new Date(start);
      end.setDate(end.getDate() + 30);
      const response = await apiClient.get('/calendar', {
        params: { start: start.toISOString(), end: end.toISOString() },
      });
      setUpcomingEvents((response.data?.data?.events || []).slice(0, 5));
    } catch (err) {
      console.warn('Failed to load upcoming events:', err);
    }
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => {
      fetchDashboard();
      fetchMyLoans();
      fetchUpcomingEvents();
    }, 0);
    return () => clearTimeout(timeout);
  }, [fetchDashboard, fetchMyLoans, fetchUpcomingEvents]);

  // Once dashboard telemetry is loaded and we have employee profile ID, fetch their salary
  useEffect(() => {
    const empId = dashboardData?.profile?._id || user?.employeeId || user?._id;
    if (empId) {
      const timeout = setTimeout(() => {
        fetchMyCompensation(empId);
        fetchUpcomingSchedule(empId);
      }, 0);
      return () => clearTimeout(timeout);
    }
    return undefined;
  }, [dashboardData, user, fetchMyCompensation, fetchUpcomingSchedule]);

  // 3. Handle Loan Submission directly from ESS
  const handleApplyLoan = async (e) => {
    e.preventDefault();
    try {
      setLoanSubmitting(true);
      setLoanFeedback(null);

      await apiClient.post('/loans/apply', {
        requestType: loanForm.requestType,
        amount: parseFloat(loanForm.principal),
        principal: parseFloat(loanForm.principal),
        tenureMonths: parseInt(loanForm.tenureMonths, 10),
        reason: loanForm.purpose,
        purpose: loanForm.purpose,
      });

      setLoanFeedback({
        ok: true,
        text: 'Loan petition submitted successfully for HR & Admin review.',
      });
      setLoanForm({ requestType: 'SALARY_ADVANCE', principal: '', tenureMonths: 12, purpose: '' });
      setIsLoanModalOpen(false);
      fetchMyLoans();
    } catch (err) {
      setLoanFeedback({
        ok: false,
        text: err.response?.data?.message || 'Failed to submit loan petition.',
      });
    } finally {
      setLoanSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 max-w-[1300px] mx-auto text-center font-mono text-xs text-[#4D4D4D]">
        Synchronizing Employee Portal & Telemetry...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 max-w-[800px] mx-auto select-none font-sans">
        <div className="bg-[#F7D4D6] border border-[#F7D4D6] rounded-lg p-6 text-center space-y-3">
          <span className="text-2xl">⚠️</span>
          <h2 className="text-base font-bold text-[#EE0000]">Portal Access Notice</h2>
          <p className="text-xs text-[#4D4D4D] font-mono">{error}</p>
          <button
            onClick={() => navigate('/company-admin/overview')}
            className="px-4 py-2 bg-[#0070F3] hover:bg-[#0761D1] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors"
          >
            &larr; Return to Admin Overview
          </button>
        </div>
      </div>
    );
  }

  const { profile, attendance, leaves, payslips, tasks } = dashboardData || {};
  const basicSalary = Number(
    profile?.basicSalary ||
    profile?.salaryStructure?.basicSalary ||
    activeSalary?.basicSalary ||
    activeSalary?.basicPay?.$numberDecimal ||
    activeSalary?.basicPay ||
    activeSalary?.salaryStructure?.basicSalary ||
    0
  );
  const maxAdvanceAllowed = Number((basicSalary * 0.5).toFixed(2));

  // Normalize leave balances
  const leaveBalances = Array.isArray(leaves?.balances) ? leaves.balances : [];
  const recentLeaveRequests = Array.isArray(leaves?.recentRequests) ? leaves.recentRequests : [];

  // Loan metrics
  const activeLoan = myLoans.find((l) => ['APPROVED', 'APPLIED'].includes(l.status));
  const activePrincipal = parseFloat(activeLoan?.principal?.toString() || 0);
  const activeBalance = parseFloat(activeLoan?.remainingBalance?.toString() || 0);
  const activeEmi = parseFloat(activeLoan?.monthlyEmi?.toString() || 0);
  const activePaid = activePrincipal - activeBalance;
  const repaymentPercent = activePrincipal > 0 ? Math.min(100, Math.round((activePaid / activePrincipal) * 100)) : 0;

  return (
    <div className="space-y-6 max-w-[1300px] mx-auto select-none font-sans text-[#171717] p-6 pb-20">
      
      {/* 1. Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between pb-4 border-b border-[#EBEBEB] gap-3">
        <div>
          <span className="text-[9.5px] font-mono tracking-widest text-[#4D4D4D] uppercase font-bold">
            SELF-SERVICE DESK // EMPLOYEE HUB
          </span>
          <h1 className="text-2xl font-serif font-bold text-[#171717] mt-0.5">
            Welcome, {profile?.name || user?.firstName}
          </h1>
          <p className="text-xs text-[#4D4D4D] mt-0.5">
            Capacity: <span className="font-mono font-bold text-[#0070F3]">{profile?.designation || 'Staff'}</span> • 
            Department: <span className="font-mono font-bold text-[#171717] ml-1">{profile?.department || 'Unassigned'}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 font-mono text-xs self-start md:self-auto">
          <div className="px-3 py-1.5 bg-white border border-[#EBEBEB] rounded shadow-2xs">
            <span className="text-[#4D4D4D]">EMP ID:</span> <span className="font-bold text-[#171717]">{profile?.employeeCode || profile?.employeeId}</span>
          </div>
          <button
            onClick={() => navigate('/employee/helpdesk')}
            className="px-3 py-1.5 bg-[#0070F3] text-white font-bold rounded cursor-pointer"
          >
            Raise a ticket
          </button>
          <button
            onClick={() => navigate('/company-admin/overview')}
            className="px-3 py-1.5 bg-[#FAFAFA] hover:bg-[#D3E5FF] border border-[#EBEBEB] text-[#0070F3] font-bold rounded cursor-pointer transition-colors"
          >
            Admin View &rarr;
          </button>
        </div>
      </div>

      <PromotionOffersPanel />

      <AnnouncementFeed />

      <section className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-2xs">
        <div className="flex items-center justify-between mb-3"><h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#4D4D4D]">Upcoming Company Events</h2><button onClick={() => navigate('/employee/calendar')} className="text-[10px] font-mono text-[#0070F3] hover:underline">View calendar →</button></div>
        {upcomingEvents.length ? <div className="grid gap-3 md:grid-cols-2">{upcomingEvents.map((event) => <div key={event._id} className="rounded border border-[#EBEBEB] bg-[#FAFAFA] p-3"><div className="flex items-start justify-between gap-2"><div><h3 className="text-xs font-bold">{event.title}</h3><p className="mt-1 text-[10px] text-[#4D4D4D]">{new Date(event.startDate).toLocaleString()}</p></div><EventModeBadge event={event} /></div>{event.location && <p className="mt-2 text-[10px] text-[#4D4D4D]">Location: {event.location}</p>}<EventLinkControls event={event} compact /></div>)}</div> : <p className="text-xs text-[#4D4D4D]">No upcoming events scheduled.</p>}
      </section>

      {/* Global Feedback Banner for Loans */}
      {loanFeedback && (
        <div className={`p-3 rounded text-xs font-mono border ${
          loanFeedback.ok
            ? 'bg-[#D3E5FF] border-[#D3E5FF] text-[#0070F3]'
            : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
        }`}>
          {loanFeedback.text}
        </div>
      )}

      {/* 2. Top Attendance Strip & Clock Punch */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        
        {/* Real-Time Geofenced GPS Punch Station */}
        <div className="lg:col-span-4">
          <AttendancePunchCard onRecordUpdated={fetchDashboard} />
        </div>

        {/* Current Month Attendance Telemetry with Assigned Shift Callout */}
        <div className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-2xs lg:col-span-8 flex flex-col justify-between min-h-[290px]">
          <div>
            <div className="flex justify-between items-center">
              <span className="text-[9px] font-mono uppercase tracking-wider text-[#4D4D4D] font-bold">
                ATTENDANCE VELOCITY & ACTIVE SHIFT
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsSwapModalOpen(true)}
                  className="text-[10px] font-mono font-bold text-[#0070F3] hover:text-[#0761D1] bg-[#D3E5FF] hover:bg-[#FFEFCF] px-2.5 py-1 border border-[#EBEBEB] rounded hover:border-[#0070F3] transition-all cursor-pointer shadow-2xs flex items-center gap-1"
                >
                  ⇄ SELECT & SWAP SHIFT
                </button>
                <span className="text-[10px] font-mono text-[#0070F3] bg-[#D3E5FF] px-2 py-1 border border-[#EBEBEB] rounded">
                  Current Month
                </span>
              </div>
            </div>

            {/* Assigned Shift Strip */}
            <div className="mt-3 p-3 bg-[#FAFAFA] border border-[#EBEBEB] rounded-md flex justify-between items-center">
              <div>
                <span className="text-[9.5px] font-mono text-[#4D4D4D] uppercase block">
                  YOUR CURRENT SCHEDULED ROSTER
                </span>
                <span className="text-xs font-bold text-[#171717] mt-0.5 block">
                  {dashboardData?.profile?.currentShift?.name || 'Standard Production Shift'}
                </span>
              </div>
              <div className="text-right font-mono">
                <span className="text-xs font-bold text-[#0070F3]">
                  {dashboardData?.profile?.currentShift?.startTime || '09:00'} &rarr; {dashboardData?.profile?.currentShift?.endTime || '18:00'}
                </span>
                <span className="block text-[9.5px] text-[#4D4D4D]">
                  Grace Window: {dashboardData?.profile?.currentShift?.gracePeriod || 15} mins
                </span>
              </div>
            </div>
          </div>

          {/* Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center my-3">
            <div className="p-2.5 bg-[#FAFAFA] border border-[#F5F5F5] rounded">
              <div className="text-xl font-bold font-mono text-[#0070F3]">{attendance?.presentDays ?? 0}</div>
              <div className="text-[9px] font-mono text-[#4D4D4D] mt-0.5">PRESENT</div>
            </div>
            <div className="p-2.5 bg-[#FAFAFA] border border-[#F5F5F5] rounded">
              <div className="text-xl font-bold font-mono text-[#EE0000]">{attendance?.absentDays ?? 0}</div>
              <div className="text-[9px] font-mono text-[#4D4D4D] mt-0.5">ABSENT</div>
            </div>
            <div className="p-2.5 bg-[#FAFAFA] border border-[#F5F5F5] rounded">
              <div className="text-xl font-bold font-mono text-[#0070F3]">{attendance?.lateDays ?? 0}</div>
              <div className="text-[9px] font-mono text-[#4D4D4D] mt-0.5">LATE DAYS</div>
            </div>
            <div className="p-2.5 bg-[#FAFAFA] border border-[#F5F5F5] rounded">
              <div className="text-xl font-bold font-mono text-[#171717]">{attendance?.leaveDays ?? 0}</div>
              <div className="text-[9px] font-mono text-[#4D4D4D] mt-0.5">LEAVE DAYS</div>
            </div>
          </div>

          <div className="text-[11px] text-[#4D4D4D] flex justify-between pt-2.5 border-t border-[#F5F5F5]">
            <span>Half Days: <b className="font-mono text-[#171717]">{attendance?.halfDays ?? 0}</b></span>
            <span className="font-mono text-[10px] text-[#0070F3]">Telemetry Live Synced ✓</span>
          </div>
        </div>

      </div>

      {upcomingSchedule && (
        <div className="rounded-lg border border-[#EBEBEB] bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[9px] font-mono uppercase tracking-wider text-[#4D4D4D] font-bold">
                MY SCHEDULE // NEXT 7 DAYS
              </span>
              <h2 className="mt-1 text-sm font-bold text-[#171717]">Resolved Upcoming Roster</h2>
            </div>
            <span className="rounded border border-[#EBEBEB] bg-[#D3E5FF] px-2 py-1 text-[9px] font-mono text-[#0070F3]">
              DATE OVERRIDES INCLUDED
            </span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {Object.entries(upcomingSchedule.schedule || {}).map(([date, schedule]) => (
              <div key={date} className={`rounded border p-2.5 ${schedule.isDayOff ? 'border-[#EBEBEB] bg-[#FAFAFA]' : schedule.source === 'ROSTER' ? 'border-[#D3E5FF] bg-[#D3E5FF]' : 'border-[#D3E5FF] bg-[#D3E5FF]'}`}>
                <span className="block text-[9px] font-mono text-[#4D4D4D]">
                  {new Date(`${date}T00:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric' })}
                </span>
                <strong className={`mt-1 block text-[10px] ${schedule.isDayOff ? 'text-[#4D4D4D]' : 'text-[#171717]'}`}>
                  {schedule.isDayOff ? 'OFF / CHUTTI' : schedule.shiftName || 'UNASSIGNED'}
                </strong>
                {!schedule.isDayOff && (
                  <span className="mt-1 block text-[9px] font-mono text-[#0070F3]">
                    {schedule.startTime || '--:--'} - {schedule.endTime || '--:--'}
                  </span>
                )}
                {schedule.source === 'ROSTER' && <span className="mt-1 block text-[8px] uppercase text-[#0070F3]">Override</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. Leave Balances (Annual Quota) & Operational Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        
        {/* Leave Balances Quota & Apply Leave */}
        <div className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center">
              <span className="text-[9px] font-mono uppercase tracking-wider text-[#4D4D4D] font-bold">
                ANNUAL QUOTA // LEAVE OPERATIONS
              </span>
              <button
                onClick={() => setIsLeaveModalOpen(true)}
                className="text-[10px] font-mono font-bold text-white bg-[#0070F3] hover:bg-[#0761D1] px-3 py-1 rounded transition-all cursor-pointer shadow-xs flex items-center gap-1"
              >
                + APPLY FOR LEAVE
              </button>
            </div>
            <h3 className="text-sm font-bold text-[#171717] mt-1">Available Leave Entitlements</h3>

            {/* Leave Cards Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mt-3">
              {leaveBalances.length === 0 ? (
                <p className="col-span-full text-[11px] font-mono text-[#4D4D4D] py-1">
                  No leave types have been set up yet. Ask HR to add leave types and quotas.
                </p>
              ) : (
                leaveBalances
                  .filter((b) => b.leaveTypeId?.isActive !== false)
                  .map((b) => {
                    const available = Math.max(0, (b.remaining ?? 0) - (b.pending ?? 0));
                    return (
                      <div key={b._id} className="p-2.5 bg-[#FAFAFA] border border-[#F5F5F5] rounded">
                        <div className="text-[10px] font-mono uppercase text-[#4D4D4D] truncate">
                          {b.leaveTypeId?.name || 'Leave'}
                        </div>
                        <div className="text-lg font-bold font-mono text-[#0070F3] mt-0.5">
                          {available} <span className="text-[9px] text-[#4D4D4D] font-normal">days left</span>
                        </div>
                        <div className="text-[9px] text-[#888888] font-mono mt-0.5">
                          Used {b.used ?? 0} of {b.allotted ?? 0}
                          {b.pending ? ` · ${b.pending} pending` : ''}
                        </div>
                      </div>
                    );
                  })
              )}
            </div>
          </div>

          {/* Recent Applications Mini-List */}
          <div className="mt-4 pt-3 border-t border-[#F5F5F5]">
            <span className="text-[9px] font-mono uppercase text-[#4D4D4D] font-bold block mb-1.5">
              Recent Leave Applications
            </span>
            {recentLeaveRequests.length === 0 ? (
              <p className="text-[11px] font-mono text-[#4D4D4D] py-1">
                No leave requests filed recently.
              </p>
            ) : (
              <div className="space-y-1.5">
                {recentLeaveRequests.map((req) => (
                  <div key={req._id} className="text-xs p-2 bg-[#FAFAFA] border border-[#F5F5F5] rounded flex justify-between items-center">
                    <div>
                      <span className="font-bold text-[#171717]">{req.leaveTypeId?.name || req.leaveType || 'Leave'}</span>
                      <span className="text-[#4D4D4D] ml-2 font-mono text-[10px]">
                        {new Date(req.startDate).toLocaleDateString()} ({req.totalDays}d)
                      </span>
                    </div>
                    <span className={`text-[9px] font-mono px-2 py-0.5 rounded font-bold uppercase ${
                      req.status === 'APPROVED' ? 'bg-[#D3E5FF] text-[#0070F3]' :
                      req.status === 'REJECTED' ? 'bg-[#F7D4D6] text-[#EE0000]' :
                      'bg-[#D3E5FF] text-[#0070F3]'
                    }`}>
                      {req.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Assigned Active Tasks */}
        <div className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center">
              <span className="text-[9px] font-mono uppercase tracking-wider text-[#4D4D4D] font-bold">
                OPERATIONAL ASSIGNMENTS
              </span>
              {tasks?.overdueCount > 0 && (
                <span className="text-[9px] font-mono bg-[#F7D4D6] text-[#EE0000] px-2 py-0.5 rounded border border-[#F7D4D6] font-bold">
                  {tasks.overdueCount} Overdue
                </span>
              )}
            </div>
            <h3 className="text-sm font-bold text-[#171717] mt-1">Pending Tasks & Deliverables</h3>

            <div className="space-y-2 mt-3">
              {!tasks?.items || tasks.items.length === 0 ? (
                <div className="py-8 text-center font-mono text-xs text-[#4D4D4D]">
                  All assigned operational tasks completed.
                </div>
              ) : (
                tasks.items.map((task) => (
                  <div key={task._id} className="p-2.5 bg-[#FAFAFA] border border-[#F5F5F5] rounded flex justify-between items-start">
                    <div className="pr-2">
                      <div className="font-bold text-xs text-[#171717]">{task.title}</div>
                      {task.description && (
                        <div className="text-[11px] text-[#4D4D4D] line-clamp-1 mt-0.5">{task.description}</div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded uppercase font-semibold ${
                        task.priority === 'HIGH' ? 'bg-[#F7D4D6] text-[#EE0000]' : 'bg-white border border-[#EBEBEB] text-[#4D4D4D]'
                      }`}>
                        {task.priority || 'NORMAL'}
                      </span>
                      {task.deadline && (
                        <div className={`text-[9px] font-mono mt-1 ${task.isOverdue ? 'text-[#EE0000] font-bold' : 'text-[#4D4D4D]'}`}>
                          Due: {new Date(task.deadline).toLocaleDateString()}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="text-[11px] font-mono text-[#4D4D4D] pt-3 border-t border-[#F5F5F5]">
            Active Tasks: <b className="text-[#171717]">{tasks?.activeCount ?? 0}</b>
          </div>
        </div>

      </div>

      {/* 4. Shift Exchange & Peer Roster Desk (Live Colleague Requests) */}
      <div className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-2xs">
        <ShiftSwapDesk key={swapRefreshKey} isManagerView={false} />
      </div>

      {/* 5. My Compensation Profile & Salary Structure (Added Panel) */}
      <div className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-2xs space-y-4">
        <div className="flex justify-between items-center pb-3 border-b border-[#F5F5F5]">
          <div>
            <span className="text-[9px] font-mono uppercase tracking-wider text-[#4D4D4D] font-bold">
              ESS COMPENSATION // SALARY STRUCTURE
            </span>
            <h3 className="text-sm font-bold text-[#171717] mt-0.5">My Active Compensation & Allowances</h3>
          </div>
          <span className="text-[10px] font-mono text-[#0070F3] bg-[#D3E5FF] px-2.5 py-1 border border-[#D3E5FF] rounded">
            Read-Only Profile
          </span>
        </div>

        {salaryLoading ? (
          <div className="py-6 text-center font-mono text-xs text-[#4D4D4D]">Loading compensation details...</div>
        ) : activeSalary ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 bg-[#D3E5FF] border border-[#D3E5FF] rounded-lg">
              <span className="text-[10px] font-mono text-[#0070F3] uppercase font-bold block">Current Basic Pay</span>
              <span className="text-xl font-mono font-bold text-[#171717] mt-1 block">
                {activeSalary.currency || 'PKR'} {activeSalary.basicPay?.$numberDecimal || activeSalary.basicPay || '0'}
              </span>
              <span className="text-[10px] text-[#4D4D4D] font-mono mt-1 block">
                Effective From: {new Date(activeSalary.effectiveFrom).toLocaleDateString()}
              </span>
            </div>
            <div className="p-4 bg-[#FAFAFA] border border-[#EBEBEB] rounded-lg md:col-span-2">
              <span className="text-[10px] font-mono text-[#4D4D4D] uppercase font-bold block">Allowances Breakdown</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {(activeSalary.allowances || []).length > 0 ? (
                  activeSalary.allowances.map((a, i) => (
                    <span key={i} className="bg-white border border-[#EBEBEB] rounded px-3 py-1 text-xs font-mono">
                      {a.name}: <b className="text-[#0070F3]">{a.amount?.$numberDecimal || a.amount}</b>
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[#4D4D4D]">No additional allowances assigned.</span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="py-6 text-center font-mono text-xs text-[#4D4D4D]">
            No active salary structure assigned to your employee account yet.
          </div>
        )}

        {/* Revision History Snippet */}
        {salaryHistory.length > 0 && (
          <div className="mt-4 pt-3 border-t border-[#F5F5F5]">
            <span className="text-[9px] font-mono uppercase text-[#4D4D4D] font-bold block mb-2">
              Salary Revision History ({salaryHistory.length} revisions)
            </span>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFAFA] text-[10px] font-mono uppercase text-[#4D4D4D]">
                  <tr>
                    <th className="px-3 py-2">Effective Date</th>
                    <th className="px-3 py-2 text-right">Basic Pay</th>
                    <th className="px-3 py-2">Allowances</th>
                    <th className="px-3 py-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F5F5F5]">
                  {salaryHistory.map((rev) => (
                    <tr key={rev._id}>
                      <td className="px-3 py-2 font-mono">{new Date(rev.effectiveFrom).toLocaleDateString()}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold">{rev.basicPay?.$numberDecimal || rev.basicPay}</td>
                      <td className="px-3 py-2 text-[#4D4D4D]">
                        {(rev.allowances || []).map(a => `${a.name}: ${a.amount?.$numberDecimal || a.amount}`).join(', ') || 'None'}
                      </td>
                      <td className="px-3 py-2 text-[#4D4D4D]">{rev.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* 6. Financial Advances & Loans Strip */}
      <div className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#F5F5F5] gap-3">
          <div>
            <span className="text-[9px] font-mono uppercase tracking-wider text-[#4D4D4D] font-bold">
              FINANCIAL ADVANCE & DISBURSEMENTS
            </span>
            <h3 className="text-sm font-bold text-[#171717] mt-0.5">
              Salary Advances & Company Loans
            </h3>
          </div>

          <div className="flex items-center gap-2 font-mono text-xs">
            <button
              onClick={() => navigate('/employee/loans')}
              className="px-3 py-1.5 bg-[#FAFAFA] hover:bg-[#D3E5FF] border border-[#EBEBEB] text-[#171717] font-bold rounded cursor-pointer transition-colors"
            >
              Audit Ledger &rarr;
            </button>
            <button
              onClick={() => setIsLoanModalOpen(true)}
              className="px-3.5 py-1.5 bg-[#0070F3] hover:bg-[#0761D1] text-white font-bold rounded cursor-pointer transition-colors shadow-2xs"
            >
              + APPLY ADVANCE
            </button>
          </div>
        </div>

        {activeLoan ? (
          <div className="mt-4 p-4 bg-[#FAFAFA] border border-[#F5F5F5] rounded-lg space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-bold font-mono text-[#171717]">
                    {activePrincipal.toLocaleString()} PKR
                  </span>
                  <span className={`text-[9.5px] font-mono px-2 py-0.5 rounded font-bold uppercase ${
                    activeLoan.status === 'APPROVED' ? 'bg-[#D3E5FF] text-[#0070F3] border border-[#D3E5FF]' :
                    'bg-[#D3E5FF] text-[#0070F3] border border-[#D3E5FF]'
                  }`}>
                    {activeLoan.status}
                  </span>
                  <span className="text-[9.5px] font-mono px-2 py-0.5 rounded font-bold bg-[#D3E5FF] text-[#171717] border border-[#D3E5FF]">
                    {activeLoan.requestType === 'SALARY_ADVANCE' ? 'Salary Advance' : 'Installment Loan'}
                  </span>
                </div>
                <div className="text-xs text-[#4D4D4D] mt-0.5 font-sans">
                  Purpose: <b className="text-[#171717]">{activeLoan.purpose || 'Personal Support'}</b>
                </div>
              </div>

              <div className="font-mono text-xs sm:text-right">
                <span className="text-[#4D4D4D] block text-[9.5px]">PAYROLL RECOVERY EMI:</span>
                <span className="font-bold text-[#0070F3] text-sm">
                  {activeEmi.toLocaleString()} PKR / mo
                </span>
              </div>
            </div>

            {activeLoan.status === 'APPROVED' && (
              <div className="pt-2 border-t border-[#EBEBEB]/60">
                <div className="flex justify-between text-[10.5px] font-mono text-[#4D4D4D] mb-1">
                  <span>Paid Off: <b>{activePaid.toLocaleString()} PKR</b> ({repaymentPercent}%)</span>
                  <span>Balance Due: <b className="text-[#171717]">{activeBalance.toLocaleString()} PKR</b></span>
                </div>
                <div className="w-full h-2.5 bg-[#EBEBEB] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0070F3] rounded-full transition-all duration-500"
                    style={{ width: `${repaymentPercent}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="py-6 text-center font-mono text-xs text-[#4D4D4D]">
            No active loan balance or pending application. You are eligible to apply for an advance.
          </div>
        )}
      </div>

      {/* 7. Latest Payslips Drawer */}
      <div className="bg-white border border-[#EBEBEB] rounded-lg p-5 shadow-2xs">
        <span className="text-[9px] font-mono uppercase tracking-wider text-[#4D4D4D] font-bold">
          COMPENSATION ARCHIVE
        </span>
        <h3 className="text-sm font-bold text-[#171717] mt-1">Recent Payslips & Disbursements</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 mt-3">
          {!payslips || payslips.length === 0 ? (
            <div className="col-span-full py-4 text-center font-mono text-xs text-[#4D4D4D]">
              No finalized payslips available for the recent pay cycles.
            </div>
          ) : (
            payslips.map((slip) => (
              <div key={slip._id} className="p-3 bg-[#FAFAFA] border border-[#F5F5F5] rounded flex justify-between items-center gap-3">
                <div>
                  <div className="text-xs font-bold text-[#171717]">
                    {new Date(0, (slip.payPeriodMonth || slip.period?.month || 1) - 1).toLocaleString('en-US', { month: 'short' })} {slip.payPeriodYear || slip.period?.year}
                    {slip.payslipType === 'FINAL_SETTLEMENT' && (
                      <span className="block text-[10px] font-mono text-[#0070F3]">Final settlement</span>
                    )}
                  </div>
                  <div className="text-[10px] font-mono text-[#4D4D4D] mt-0.5">
                    Net: <b className="text-[#171717]">{formatAmount(slip.netPay)} PKR</b>
                    {Number(slip.expenseReimbursement || 0) > 0 && (
                      <span className="block text-[#0761D1]">
                        Expense Reimbursement: {Number(slip.expenseReimbursement).toLocaleString()} PKR
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className="text-[9px] font-mono px-2 py-0.5 rounded font-bold bg-[#D3E5FF] text-[#0070F3] border border-[#D3E5FF]">
                    {slip.status}
                  </span>
                  <PayslipDownloadButton payslip={slip} />
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Resignation (self-service exit) */}
      <MyResignationCard />

      {/* 8. Modals Integration */}
      <ApplyLeaveModal
        isOpen={isLeaveModalOpen}
        onClose={() => setIsLeaveModalOpen(false)}
        onSuccess={fetchDashboard}
      />

      {/* Shift Swap Proposal Modal */}
      <ProposeShiftSwapModal
        isOpen={isSwapModalOpen}
        onClose={() => setIsSwapModalOpen(false)}
        onSwapProposed={() => {
          setSwapRefreshKey((prev) => prev + 1);
        }}
      />

      {/* Loan Application Modal */}
      {isLoanModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg border border-[#EBEBEB] p-6 max-w-md w-full shadow-lg font-sans">
            <h3 className="text-sm font-bold text-[#171717]">Apply for Salary Advance / Loan</h3>
            <p className="text-xs text-[#4D4D4D] mt-1 font-mono">
              Auto-repaid via payroll installments across selected tenure months.
            </p>

            <form onSubmit={handleApplyLoan} className="space-y-4 mt-4 text-xs">
              <div className="grid grid-cols-2 gap-2">
                {[
                  {
                    type: 'SALARY_ADVANCE',
                    title: 'Salary Advance',
                    subtitle: 'Up to 50% of basic salary; next payroll recovery.',
                  },
                  {
                    type: 'LOAN',
                    title: 'Installment Loan',
                    subtitle: 'Long-term repayment across monthly installments.',
                  },
                ].map((option) => (
                  <button
                    key={option.type}
                    type="button"
                    onClick={() => setLoanForm({
                      ...loanForm,
                      requestType: option.type,
                      tenureMonths: option.type === 'SALARY_ADVANCE' ? 1 : 12,
                    })}
                    className={`text-left p-3 rounded border ${
                      loanForm.requestType === option.type
                        ? 'border-[#0070F3] bg-[#D3E5FF]'
                        : 'border-[#EBEBEB] bg-[#FAFAFA]'
                    }`}
                  >
                    <span className="block font-bold text-[#171717]">{option.title}</span>
                    <span className="block mt-1 text-[9px] text-[#4D4D4D]">{option.subtitle}</span>
                  </button>
                ))}
              </div>

              {loanForm.requestType === 'SALARY_ADVANCE' && (
                <div className="p-3 bg-[#D3E5FF] border border-[#D3E5FF] rounded text-[10px] font-mono text-[#0070F3]">
                  Max eligible advance: <b>{maxAdvanceAllowed.toLocaleString()} PKR</b> (50% of basic salary)
                </div>
              )}

              <div>
                <label className="text-[10px] font-mono uppercase text-[#4D4D4D] block mb-1">
                  Requested Principal (PKR)
                </label>
                <input
                  type="number"
                  required
                  min="1000"
                  max={loanForm.requestType === 'SALARY_ADVANCE' ? maxAdvanceAllowed : undefined}
                  step="500"
                  value={loanForm.principal}
                  onChange={(e) => setLoanForm({ ...loanForm, principal: e.target.value })}
                  placeholder="e.g. 100000"
                  className="w-full p-2.5 border border-[#EBEBEB] rounded outline-none focus:border-[#0070F3] font-mono"
                />
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-[#4D4D4D] block mb-1">
                  Tenure (Months)
                </label>
                {loanForm.requestType === 'SALARY_ADVANCE' ? (
                  <input
                    value="1 Month (Next Payroll Cycle)"
                    readOnly
                    className="w-full p-2.5 border border-[#EBEBEB] rounded bg-[#FAFAFA] text-[#4D4D4D] font-mono"
                  />
                ) : (
                  <select
                    value={loanForm.tenureMonths}
                    onChange={(e) => setLoanForm({ ...loanForm, tenureMonths: e.target.value })}
                    className="w-full p-2.5 border border-[#EBEBEB] rounded outline-none focus:border-[#0070F3] font-mono"
                  >
                    {[1, 3, 6, 12, 24, 36].map((months) => (
                      <option key={months} value={months}>{months} Months</option>
                    ))}
                  </select>
                )}
              </div>

              {loanForm.principal && (
                <div className="p-3 bg-[#FAFAFA] border border-[#EBEBEB] rounded text-xs font-mono">
                  <span className="text-[#4D4D4D] block text-[9.5px]">
                    {loanForm.requestType === 'SALARY_ADVANCE' ? 'NEXT PAYROLL RECOVERY:' : 'ESTIMATED MONTHLY DEDUCTION:'}
                  </span>
                  <span className="text-base font-bold text-[#0070F3]">
                    {(parseFloat(loanForm.principal) / parseInt(loanForm.tenureMonths, 10)).toFixed(2)}{' '}
                    PKR / Month
                  </span>
                  {loanForm.requestType === 'SALARY_ADVANCE' && (
                    <span className="block mt-1 text-[10px] text-[#4D4D4D]">
                      Full amount will be deducted from your next salary.
                    </span>
                  )}
                </div>
              )}

              <div>
                <label className="text-[10px] font-mono uppercase text-[#4D4D4D] block mb-1">
                  Purpose / Need
                </label>
                <textarea
                  rows="2"
                  required
                  value={loanForm.purpose}
                  onChange={(e) => setLoanForm({ ...loanForm, purpose: e.target.value })}
                  placeholder="State the reason for financial assistance..."
                  className="w-full p-2.5 border border-[#EBEBEB] rounded outline-none focus:border-[#0070F3]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 font-mono">
                <button
                  type="button"
                  onClick={() => setIsLoanModalOpen(false)}
                  className="px-3 py-2 border border-[#EBEBEB] rounded text-[#4D4D4D] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loanSubmitting}
                  className="px-4 py-2 bg-[#0070F3] hover:bg-[#0761D1] text-white font-bold rounded cursor-pointer disabled:opacity-50"
                >
                  {loanSubmitting ? 'Submitting...' : 'Dispatch Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}