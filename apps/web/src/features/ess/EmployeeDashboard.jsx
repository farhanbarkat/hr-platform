import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';
import { zonedTodayIso } from '../../lib/localDate.js';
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
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useLiveRefresh } from '../../hooks/useLiveRefresh.js';
import useModuleAccess from '../../hooks/useModuleAccess.js';
import { PERMISSIONS } from '../../config/permissions.js';

export default function EmployeeDashboard() {
  const { user, hasPermission } = useAuth();
  const canOpenAdminView = ['COMPANY_ADMIN', 'ADMIN', 'HR', 'MANAGER', 'SUPER_ADMIN'].includes(String(user?.role || '').toUpperCase())
    || Boolean(user?.isCompanyOwner)
    || Boolean(hasPermission?.(PERMISSIONS.EMPLOYEE.READ));
  const { hasModule } = useModuleAccess();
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
  const fetchDashboard = useCallback(async ({ silent = false } = {}) => {
    try {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      const res = await apiClient.get('/ess/dashboard');
      if (res.data?.data) {
        const timezone = res.data.data.timezone || res.data.data.companyTimezone || 'Asia/Karachi';
        const [year, month] = zonedTodayIso(timezone).split('-').map(Number);
        let attendance = res.data.data.attendance;
        try {
          const monthRes = await apiClient.get(`/attendance/my?month=${month}&year=${year}`);
          const summary = monthRes.data?.data?.summary;
          if (summary) {
            attendance = {
              ...attendance,
              presentDays: (summary.presentOnTimeDays || 0) + (summary.lateDays || 0),
              absentDays: summary.absentDays || 0,
              leaveDays: summary.leaveDays || 0,
              lateDays: summary.lateDays || 0,
              waivedLateDays: summary.waivedLateDays || attendance?.waivedLateDays || 0,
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
      if (!silent) {
        setError(
          err.response?.data?.message ||
          'Employee record not found. Please ensure your user account is linked to an active Employee profile.'
        );
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  // 2. Fetch Employee Personal Loans (TICKET-029)
  const fetchMyLoans = useCallback(async () => {
    try {
      const res = await apiClient.get('/loans/my-loans');
      setMyLoans(res.data?.data || []);
    } catch (err) {
      console.warn('Employee loans could not be loaded. Refresh the page and try again.', err);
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
      console.warn('Compensation data could not be loaded. Refresh the page and try again.', err);
    } finally {
      setSalaryLoading(false);
    }
  }, []);

  const fetchUpcomingSchedule = useCallback(async (employeeId) => {
    if (!employeeId) return;
    const timeZone = user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi';
    const start = zonedTodayIso(timeZone);
    const endDate = new Date(`${start}T00:00:00.000Z`);
    endDate.setUTCDate(endDate.getUTCDate() + 6);
    const end = endDate.toISOString().slice(0, 10);
    try {
      const response = await apiClient.get(
        `/shifts/roster?startDate=${start}&endDate=${end}`
      );
      const employees = response.data?.data?.employees || [];
      setUpcomingSchedule(employees.find((entry) => (
        String(entry.employee?._id) === String(employeeId)
        || String(entry.employee?.employeeId) === String(employeeId)
      )) || null);
    } catch (err) {
      console.warn('Upcoming schedule could not be loaded. Refresh the page and try again.', err);
    }
  }, [user?.company?.defaultTimezone, user?.company?.timezone]);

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
      console.warn('Upcoming events could not be loaded. Refresh the page and try again.', err);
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

  useLiveRefresh(() => {
    fetchDashboard({ silent: true });
    fetchMyLoans();
    const employeeId = dashboardData?.profile?._id || user?.employeeId || user?._id;
    if (employeeId) fetchUpcomingSchedule(employeeId);
  }, { events: ['approvals:changed', 'notification:new', 'shift:schedule_changed'] });

  const dashboardEmployeeId = dashboardData?.profile?._id || user?.employeeId || user?._id;

  // Once dashboard telemetry is loaded and we have employee profile ID, fetch their salary
  useEffect(() => {
    if (dashboardEmployeeId) {
      const timeout = setTimeout(() => {
        fetchMyCompensation(dashboardEmployeeId);
        fetchUpcomingSchedule(dashboardEmployeeId);
      }, 0);
      return () => clearTimeout(timeout);
    }
    return undefined;
  }, [dashboardEmployeeId, fetchMyCompensation, fetchUpcomingSchedule]);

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
        text: 'Your request was submitted. Your manager will review it first.',
      });
      setLoanForm({ requestType: 'SALARY_ADVANCE', principal: '', tenureMonths: 12, purpose: '' });
      setIsLoanModalOpen(false);
      fetchMyLoans();
    } catch (err) {
      setLoanFeedback({
        ok: false,
        text: err.response?.data?.message || 'Loan petition could not be submitted. Check the details and try again.',
      });
    } finally {
      setLoanSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 max-w-[1300px] mx-auto text-center font-mono text-xs text-[#475467]">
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
          <p className="text-xs text-[#475467] font-mono">{error}</p>
          <button
            onClick={() => navigate(canOpenAdminView ? '/company-admin/overview' : '/employee/dashboard')}
            className="px-4 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors"
          >
            &larr; Return to dashboard
          </button>
        </div>
      </div>
    );
  }

  const { profile, attendance, leaves, payslips, tasks, latePolicy, lateWarnings, loanPolicy } = dashboardData || {};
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
    <div className="mx-auto max-w-[1300px] space-y-6 pb-10 font-sans text-[#101828]">
      
      {/* 1. Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between pb-4 border-b border-[#E4E7EC] gap-3">
        <div>
          <span className="text-xs font-medium text-[#667085]">
            Employee workspace
          </span>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-[#101828]">
            Welcome, {profile?.name || user?.firstName}
          </h1>
          <p className="mt-1 text-sm text-[#475467]">
            {profile?.designation || 'Staff'}
            <span className="text-[#98A2B3]"> · </span>
            {profile?.department || 'Unassigned'}
            <span className="text-[#98A2B3]"> · </span>
            Role {String(user?.role || 'EMPLOYEE').replaceAll('_', ' ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs self-start md:self-auto">
          <div className="rounded-full border border-[#E4E7EC] bg-white px-3 py-1.5 text-[#475467]">
            Employee ID <span className="font-semibold text-[#101828]">{profile?.employeeCode || profile?.employeeId}</span>
          </div>
          <button
            onClick={() => navigate('/employee/helpdesk')}
            className="rounded-xl bg-[#1570EF] px-3 py-2 font-semibold text-white cursor-pointer"
          >
            Raise a ticket
          </button>
          {canOpenAdminView && (
          <button
            onClick={() => navigate('/company-admin/overview')}
            className="rounded-xl border border-[#E4E7EC] bg-white px-3 py-2 font-semibold text-[#1570EF] cursor-pointer transition-colors hover:bg-[#F8FAFC]"
          >
            Admin View &rarr;
          </button>
          )}
        </div>
      </div>

      <PromotionOffersPanel />

      <AnnouncementFeed />

      <section className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-2xs">
        <div className="flex items-center justify-between mb-3"><h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#475467]">Upcoming Company Events</h2><button onClick={() => navigate('/employee/calendar')} className="text-[10px] font-mono text-[#1570EF] hover:underline">View calendar →</button></div>
        {upcomingEvents.length ? <div className="grid gap-3 md:grid-cols-2">{upcomingEvents.map((event) => <div key={event._id} className="rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3"><div className="flex items-start justify-between gap-2"><div><h3 className="text-xs font-bold">{event.title}</h3><p className="mt-1 text-[10px] text-[#475467]">{new Date(event.startDate).toLocaleString()}</p></div><EventModeBadge event={event} /></div>{event.location && <p className="mt-2 text-[10px] text-[#475467]">Location: {event.location}</p>}<EventLinkControls event={event} compact /></div>)}</div> : <p className="text-xs text-[#475467]">No upcoming events scheduled.</p>}
      </section>

      {/* Global Feedback Banner for Loans */}
      {loanFeedback && (
        <div className={`p-3 rounded text-xs font-mono border ${
          loanFeedback.ok
            ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]'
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
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-2xs lg:col-span-8 flex flex-col justify-between min-h-[290px]">
          <div>
            <div className="flex justify-between items-center">
              <span className="text-[9px] font-mono uppercase tracking-wider text-[#475467] font-bold">
                ATTENDANCE VELOCITY & ACTIVE SHIFT
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsSwapModalOpen(true)}
                  className="text-[10px] font-mono font-bold text-[#1570EF] hover:text-[#175CD3] bg-[#EFF4FF] hover:bg-[#FFEFCF] px-2.5 py-1 border border-[#E4E7EC] rounded hover:border-[#1570EF] transition-all cursor-pointer shadow-2xs flex items-center gap-1"
                >
                  ⇄ SELECT & SWAP SHIFT
                </button>
                <span className="text-[10px] font-mono text-[#1570EF] bg-[#EFF4FF] px-2 py-1 border border-[#E4E7EC] rounded">
                  Current Month
                </span>
              </div>
            </div>

            {/* Assigned Shift Strip */}
            <div className="mt-3 p-3 bg-[#F8FAFC] border border-[#E4E7EC] rounded-md flex justify-between items-center">
              <div>
                <span className="text-[9.5px] font-mono text-[#475467] uppercase block">
                  YOUR CURRENT SCHEDULED ROSTER
                </span>
                <span className="text-xs font-bold text-[#101828] mt-0.5 block">
                  {dashboardData?.profile?.currentShift?.name || 'Company standard hours'}
                </span>
              </div>
              <div className="text-right font-mono">
                <span className="text-xs font-bold text-[#1570EF]">
                  {dashboardData?.profile?.currentShift?.startTime || '--:--'} &rarr; {dashboardData?.profile?.currentShift?.endTime || '--:--'}
                </span>
                <span className="block text-[9.5px] text-[#475467]">
                  Grace Window: {dashboardData?.profile?.currentShift?.gracePeriod ?? '--'} mins
                </span>
              </div>
            </div>
          </div>

          {/* Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center my-3">
            <div className="p-2.5 bg-[#F8FAFC] border border-[#F2F4F7] rounded">
              <div className="text-xl font-bold font-mono text-[#1570EF]">{attendance?.presentDays ?? 0}</div>
              <div className="text-[9px] font-mono text-[#475467] mt-0.5">PRESENT</div>
            </div>
            <div className="p-2.5 bg-[#F8FAFC] border border-[#F2F4F7] rounded">
              <div className="text-xl font-bold font-mono text-[#EE0000]">{attendance?.absentDays ?? 0}</div>
              <div className="text-[9px] font-mono text-[#475467] mt-0.5">ABSENT</div>
            </div>
            <div className="p-2.5 bg-[#F8FAFC] border border-[#F2F4F7] rounded">
              <div className="text-xl font-bold font-mono text-[#1570EF]">{attendance?.lateDays ?? 0}</div>
              <div className="text-[9px] font-mono text-[#475467] mt-0.5">LATE DAYS</div>
            </div>
            <div className="p-2.5 bg-[#F8FAFC] border border-[#F2F4F7] rounded">
              <div className="text-xl font-bold font-mono text-[#101828]">{attendance?.leaveDays ?? 0}</div>
              <div className="text-[9px] font-mono text-[#475467] mt-0.5">LEAVE DAYS</div>
            </div>
          </div>

          <div className="text-[11px] text-[#475467] flex justify-between pt-2.5 border-t border-[#F2F4F7]">
            <span>Half Days: <b className="font-mono text-[#101828]">{attendance?.halfDays ?? 0}</b></span>
            <span className="font-mono text-[10px] text-[#1570EF]">Telemetry Live Synced ✓</span>
          </div>
          <div className="mt-3 rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3 text-[11px] text-[#475467] space-y-1">
            <p>
              Late policy: warning after <b className="text-[#101828]">{latePolicy?.warningAfterLates ?? 3}</b> lates,
              {' '}penalty <b className="text-[#101828]">{String(latePolicy?.penaltyMode || 'MINUTE').replaceAll('_', ' ')}</b>
              {' '}after <b className="text-[#101828]">{latePolicy?.penaltyAfterLates ?? 3}</b>.
              {' '}Grace {latePolicy?.graceMinutes ?? 15} mins.
            </p>
            <p>
              Chargeable late days: <b className="text-[#101828]">{attendance?.lateDays ?? 0}</b>
              {' · '}
              Waived late days: <b className="text-[#101828]">{attendance?.waivedLateDays ?? 0}</b>
            </p>
            {(lateWarnings || []).length > 0 && (
              <p>Latest warning: {lateWarnings[0].message || `Late count ${lateWarnings[0].lateCount}`}</p>
            )}
          </div>
        </div>

      </div>

      {upcomingSchedule && (
        <div className="rounded-lg border border-[#E4E7EC] bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[9px] font-mono uppercase tracking-wider text-[#475467] font-bold">
                MY SCHEDULE // NEXT 7 DAYS
              </span>
              <h2 className="mt-1 text-sm font-bold text-[#101828]">Resolved Upcoming Roster</h2>
            </div>
            <span className="rounded border border-[#E4E7EC] bg-[#EFF4FF] px-2 py-1 text-[9px] font-mono text-[#1570EF]">
              DATE OVERRIDES INCLUDED
            </span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {Object.entries(upcomingSchedule.schedule || {}).map(([date, schedule]) => (
              <div key={date} className={`rounded border p-2.5 ${schedule.isDayOff ? 'border-[#E4E7EC] bg-[#F8FAFC]' : schedule.source === 'ROSTER' ? 'border-[#EFF4FF] bg-[#EFF4FF]' : 'border-[#EFF4FF] bg-[#EFF4FF]'}`}>
                <span className="block text-[9px] font-mono text-[#475467]">
                  {new Date(`${date}T00:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric' })}
                </span>
                <strong className={`mt-1 block text-[10px] ${schedule.isDayOff ? 'text-[#475467]' : 'text-[#101828]'}`}>
                  {schedule.isDayOff ? 'OFF / CHUTTI' : schedule.shiftName || 'UNASSIGNED'}
                </strong>
                {!schedule.isDayOff && (
                  <span className="mt-1 block text-[9px] font-mono text-[#1570EF]">
                    {schedule.startTime || '--:--'} - {schedule.endTime || '--:--'}
                  </span>
                )}
                {schedule.source === 'ROSTER' && <span className="mt-1 block text-[8px] uppercase text-[#1570EF]">Override</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. Leave Balances (Annual Quota) & Operational Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        
        {/* Leave Balances Quota & Apply Leave */}
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center">
              <span className="text-[9px] font-mono uppercase tracking-wider text-[#475467] font-bold">
                ANNUAL QUOTA // LEAVE OPERATIONS
              </span>
              <button
                onClick={() => setIsLeaveModalOpen(true)}
                className="text-[10px] font-mono font-bold text-white bg-[#1570EF] hover:bg-[#175CD3] px-3 py-1 rounded transition-all cursor-pointer shadow-xs flex items-center gap-1"
              >
                + APPLY FOR LEAVE
              </button>
            </div>
            <h3 className="text-sm font-bold text-[#101828] mt-1">Available Leave Entitlements</h3>

            {/* Leave Cards Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mt-3">
              {leaveBalances.length === 0 ? (
                <p className="col-span-full text-[11px] font-mono text-[#475467] py-1">
                  No leave types have been set up yet. Ask HR to add leave types and quotas.
                </p>
              ) : (
                leaveBalances
                  .filter((b) => b.leaveTypeId?.isActive !== false)
                  .map((b) => {
                    const available = Math.max(0, (b.remaining ?? 0) - (b.pending ?? 0));
                    return (
                      <div key={b._id} className="p-2.5 bg-[#F8FAFC] border border-[#F2F4F7] rounded">
                        <div className="text-[10px] font-mono uppercase text-[#475467] truncate">
                          {b.leaveTypeId?.name || 'Leave'}
                        </div>
                        <div className="text-lg font-bold font-mono text-[#1570EF] mt-0.5">
                          {available} <span className="text-[9px] text-[#475467] font-normal">days left</span>
                        </div>
                        <div className="text-[9px] text-[#667085] font-mono mt-0.5">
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
          <div className="mt-4 pt-3 border-t border-[#F2F4F7]">
            <span className="text-[9px] font-mono uppercase text-[#475467] font-bold block mb-1.5">
              Recent Leave Applications
            </span>
            {recentLeaveRequests.length === 0 ? (
              <p className="text-[11px] font-mono text-[#475467] py-1">
                No leave requests filed recently.
              </p>
            ) : (
              <div className="space-y-1.5">
                {recentLeaveRequests.map((req) => (
                  <div key={req._id} className="text-xs p-2 bg-[#F8FAFC] border border-[#F2F4F7] rounded flex justify-between items-center gap-2">
                    <div>
                      <span className="font-bold text-[#101828]">{req.leaveTypeId?.name || req.leaveType || 'Leave'}</span>
                      <span className="text-[#475467] ml-2 font-mono text-[10px]">
                        {new Date(req.startDate).toLocaleDateString()} ({req.totalDays}d)
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {['PENDING_MANAGER', 'PENDING_HR', 'APPROVED'].includes(req.status) ? (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiClient.patch(`/leaves/requests/${req._id}/cancel`);
                              await fetchDashboard();
                            } catch (cancelError) {
                              setError(cancelError.response?.data?.message || 'Leave could not be cancelled.');
                            }
                          }}
                          className="text-[9px] font-mono font-bold text-[#EE0000]"
                        >
                          CANCEL
                        </button>
                      ) : null}
                      <span className={`text-[9px] font-mono px-2 py-0.5 rounded font-bold uppercase ${
                        req.status === 'APPROVED' ? 'bg-[#EFF4FF] text-[#1570EF]' :
                        req.status === 'REJECTED' ? 'bg-[#F7D4D6] text-[#EE0000]' :
                        'bg-[#EFF4FF] text-[#1570EF]'
                      }`}>
                        {req.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Assigned Active Tasks */}
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center">
              <span className="text-[9px] font-mono uppercase tracking-wider text-[#475467] font-bold">
                OPERATIONAL ASSIGNMENTS
              </span>
              {tasks?.overdueCount > 0 && (
                <span className="text-[9px] font-mono bg-[#F7D4D6] text-[#EE0000] px-2 py-0.5 rounded border border-[#F7D4D6] font-bold">
                  {tasks.overdueCount} Overdue
                </span>
              )}
            </div>
            <h3 className="text-sm font-bold text-[#101828] mt-1">Pending Tasks & Deliverables</h3>

            <div className="space-y-2 mt-3">
              {!tasks?.items || tasks.items.length === 0 ? (
                <div className="py-8 text-center font-mono text-xs text-[#475467]">
                  All assigned operational tasks completed.
                </div>
              ) : (
                tasks.items.map((task) => (
                  <div key={task._id} className="p-2.5 bg-[#F8FAFC] border border-[#F2F4F7] rounded flex justify-between items-start">
                    <div className="pr-2">
                      <div className="font-bold text-xs text-[#101828]">{task.title}</div>
                      {task.description && (
                        <div className="text-[11px] text-[#475467] line-clamp-1 mt-0.5">{task.description}</div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded uppercase font-semibold ${
                        task.priority === 'HIGH' ? 'bg-[#F7D4D6] text-[#EE0000]' : 'bg-white border border-[#E4E7EC] text-[#475467]'
                      }`}>
                        {task.priority || 'NORMAL'}
                      </span>
                      {task.deadline && (
                        <div className={`text-[9px] font-mono mt-1 ${task.isOverdue ? 'text-[#EE0000] font-bold' : 'text-[#475467]'}`}>
                          Due: {new Date(task.deadline).toLocaleDateString()}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="text-[11px] font-mono text-[#475467] pt-3 border-t border-[#F2F4F7]">
            Active Tasks: <b className="text-[#101828]">{tasks?.activeCount ?? 0}</b>
          </div>
        </div>

      </div>

      {/* 4. Shift Exchange & Peer Roster Desk (Live Colleague Requests) */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-2xs">
        <ShiftSwapDesk key={swapRefreshKey} isManagerView={false} />
      </div>

      {/* 5. My Compensation Profile & Salary Structure (Added Panel) */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-2xs space-y-4">
        <div className="flex justify-between items-center pb-3 border-b border-[#F2F4F7]">
          <div>
            <span className="text-[9px] font-mono uppercase tracking-wider text-[#475467] font-bold">
              ESS COMPENSATION // SALARY STRUCTURE
            </span>
            <h3 className="text-sm font-bold text-[#101828] mt-0.5">My Active Compensation & Allowances</h3>
          </div>
          <span className="text-[10px] font-mono text-[#1570EF] bg-[#EFF4FF] px-2.5 py-1 border border-[#EFF4FF] rounded">
            Read-Only Profile
          </span>
        </div>

        {salaryLoading ? (
          <div className="py-6 text-center font-mono text-xs text-[#475467]">Loading compensation details...</div>
        ) : activeSalary ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 bg-[#EFF4FF] border border-[#EFF4FF] rounded-lg">
              <span className="text-[10px] font-mono text-[#1570EF] uppercase font-bold block">Current Basic Pay</span>
              <span className="text-xl font-mono font-bold text-[#101828] mt-1 block">
                {activeSalary.currency || 'PKR'} {activeSalary.basicPay?.$numberDecimal || activeSalary.basicPay || '0'}
              </span>
              <span className="text-[10px] text-[#475467] font-mono mt-1 block">
                Effective From: {new Date(activeSalary.effectiveFrom).toLocaleDateString()}
              </span>
            </div>
            <div className="p-4 bg-[#F8FAFC] border border-[#E4E7EC] rounded-lg md:col-span-2">
              <span className="text-[10px] font-mono text-[#475467] uppercase font-bold block">Allowances Breakdown</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {(activeSalary.allowances || []).length > 0 ? (
                  activeSalary.allowances.map((a, i) => (
                    <span key={i} className="bg-white border border-[#E4E7EC] rounded px-3 py-1 text-xs font-mono">
                      {a.name}: <b className="text-[#1570EF]">{a.amount?.$numberDecimal || a.amount}</b>
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[#475467]">No additional allowances assigned.</span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="py-6 text-center font-mono text-xs text-[#475467]">
            No active salary structure assigned to your employee account yet.
          </div>
        )}

        {/* Revision History Snippet */}
        {salaryHistory.length > 0 && (
          <div className="mt-4 pt-3 border-t border-[#F2F4F7]">
            <span className="text-[9px] font-mono uppercase text-[#475467] font-bold block mb-2">
              Salary Revision History ({salaryHistory.length} revisions)
            </span>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-[10px] font-mono uppercase text-[#475467]">
                  <tr>
                    <th className="px-3 py-2">Effective Date</th>
                    <th className="px-3 py-2 text-right">Basic Pay</th>
                    <th className="px-3 py-2">Allowances</th>
                    <th className="px-3 py-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F4F7]">
                  {salaryHistory.map((rev) => (
                    <tr key={rev._id}>
                      <td className="px-3 py-2 font-mono">{new Date(rev.effectiveFrom).toLocaleDateString()}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold">{rev.basicPay?.$numberDecimal || rev.basicPay}</td>
                      <td className="px-3 py-2 text-[#475467]">
                        {(rev.allowances || []).map(a => `${a.name}: ${a.amount?.$numberDecimal || a.amount}`).join(', ') || 'None'}
                      </td>
                      <td className="px-3 py-2 text-[#475467]">{rev.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* 6. Financial Advances & Loans Strip */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#F2F4F7] gap-3">
          <div>
            <span className="text-[9px] font-mono uppercase tracking-wider text-[#475467] font-bold">
              FINANCIAL ADVANCE & DISBURSEMENTS
            </span>
            <h3 className="text-sm font-bold text-[#101828] mt-0.5">
              Salary Advances & Company Loans
            </h3>
          </div>

          <div className="flex items-center gap-2 font-mono text-xs">
            <button
              onClick={() => navigate('/employee/loans')}
              className="px-3 py-1.5 bg-[#F8FAFC] hover:bg-[#EFF4FF] border border-[#E4E7EC] text-[#101828] font-bold rounded cursor-pointer transition-colors"
            >
              Audit Ledger &rarr;
            </button>
            <p className="w-full text-[11px] text-[#475467]">
              Payroll auto-deduct:
              {' '}
              loans {loanPolicy?.loanAutoDeduct === false ? 'off' : 'on'}
              {' · '}
              advances {loanPolicy?.advanceAutoDeduct === false ? 'off' : 'on'}
            </p>
            {hasModule('LOANS_ADVANCES') && (
            <button
              onClick={() => setIsLoanModalOpen(true)}
              className="px-3.5 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white font-bold rounded cursor-pointer transition-colors shadow-2xs"
            >
              + APPLY ADVANCE
            </button>
            )}
          </div>
        </div>

        {activeLoan ? (
          <div className="mt-4 p-4 bg-[#F8FAFC] border border-[#F2F4F7] rounded-lg space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-bold font-mono text-[#101828]">
                    {activePrincipal.toLocaleString()} PKR
                  </span>
                  <span className={`text-[9.5px] font-mono px-2 py-0.5 rounded font-bold uppercase ${
                    activeLoan.status === 'APPROVED' ? 'bg-[#EFF4FF] text-[#1570EF] border border-[#EFF4FF]' :
                    'bg-[#EFF4FF] text-[#1570EF] border border-[#EFF4FF]'
                  }`}>
                    {activeLoan.status}
                  </span>
                  <span className="text-[9.5px] font-mono px-2 py-0.5 rounded font-bold bg-[#EFF4FF] text-[#101828] border border-[#EFF4FF]">
                    {activeLoan.requestType === 'SALARY_ADVANCE' ? 'Salary Advance' : 'Installment Loan'}
                  </span>
                </div>
                <div className="text-xs text-[#475467] mt-0.5 font-sans">
                  Purpose: <b className="text-[#101828]">{activeLoan.purpose || 'Personal Support'}</b>
                </div>
              </div>

              <div className="font-mono text-xs sm:text-right">
                <span className="text-[#475467] block text-[9.5px]">PAYROLL RECOVERY EMI:</span>
                <span className="font-bold text-[#1570EF] text-sm">
                  {activeEmi.toLocaleString()} PKR / mo
                </span>
              </div>
            </div>

            {activeLoan.status === 'APPROVED' && (
              <div className="pt-2 border-t border-[#E4E7EC]/60">
                <div className="flex justify-between text-[10.5px] font-mono text-[#475467] mb-1">
                  <span>Paid Off: <b>{activePaid.toLocaleString()} PKR</b> ({repaymentPercent}%)</span>
                  <span>Balance Due: <b className="text-[#101828]">{activeBalance.toLocaleString()} PKR</b></span>
                </div>
                <div className="w-full h-2.5 bg-[#E4E7EC] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1570EF] rounded-full transition-all duration-500"
                    style={{ width: `${repaymentPercent}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="py-6 text-center font-mono text-xs text-[#475467]">
            No active loan balance or pending application. You are eligible to apply for an advance.
          </div>
        )}
      </div>

      {/* 7. Latest Payslips Drawer */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-2xs">
        <span className="text-[9px] font-mono uppercase tracking-wider text-[#475467] font-bold">
          COMPENSATION ARCHIVE
        </span>
        <h3 className="text-sm font-bold text-[#101828] mt-1">Recent Payslips & Disbursements</h3>
        <p className="mt-1 text-[11px] font-mono text-[#475467]">{user?.company?.name || user?.companyName || 'Company'}</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 mt-3">
          {!payslips || payslips.length === 0 ? (
            <div className="col-span-full py-4 text-center font-mono text-xs text-[#475467]">
              No finalized payslips available for the recent pay cycles.
            </div>
          ) : (
            payslips.map((slip) => (
              <div key={slip._id} className="p-3 bg-[#F8FAFC] border border-[#F2F4F7] rounded flex justify-between items-center gap-3">
                <div>
                  <div className="text-xs font-bold text-[#101828]">
                    {new Date(0, (slip.payPeriodMonth || slip.period?.month || 1) - 1).toLocaleString('en-US', { month: 'short' })} {slip.payPeriodYear || slip.period?.year}
                    {slip.payslipType === 'FINAL_SETTLEMENT' && (
                      <span className="block text-[10px] font-mono text-[#1570EF]">Final settlement</span>
                    )}
                  </div>
                  <div className="text-[10px] font-mono text-[#475467] mt-0.5">
                    Net: <b className="text-[#101828]">{formatAmount(slip.netPay)} PKR</b>
                    {slip.settlementKind === 'DEFERRED_ARREARS' && (
                      <span className="block text-[#175CD3]">Deferred arrears: {formatAmount(slip.deferredAmount)} PKR</span>
                    )}
                    {Number(slip.arrearsPay || 0) > 0 && (
                      <span className="block text-[#175CD3]">Arrears paid: {formatAmount(slip.arrearsPay)} PKR</span>
                    )}
                    {Number(slip.unrecoveredDeductions || 0) > 0 && (
                      <span className="block">Unrecovered: {formatAmount(slip.unrecoveredDeductions)} PKR</span>
                    )}
                    {Number(slip.carriedForwardBalance || 0) > 0 && (
                      <span className="block">Carried forward: {formatAmount(slip.carriedForwardBalance)} PKR</span>
                    )}
                    {slip.status === 'NEEDS_REVIEW' && (
                      <span className="block text-[#B54708]">Held for review</span>
                    )}
                    {Number(slip.expenseReimbursement || 0) > 0 && (
                      <span className="block text-[#175CD3]">
                        Expense Reimbursement: {Number(slip.expenseReimbursement).toLocaleString()} PKR
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className="text-[9px] font-mono px-2 py-0.5 rounded font-bold bg-[#EFF4FF] text-[#1570EF] border border-[#EFF4FF]">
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
          <div className="bg-white rounded-lg border border-[#E4E7EC] p-6 max-w-md w-full shadow-lg font-sans">
            <h3 className="text-sm font-bold text-[#101828]">Apply for Salary Advance / Loan</h3>
            <p className="text-xs text-[#475467] mt-1 font-mono">
              {loanPolicy?.advanceAutoDeduct === false && loanPolicy?.loanAutoDeduct === false
                ? 'Company policy currently keeps loan and advance recovery outside payroll.'
                : 'Payroll recovery follows the company loan and advance auto-deduct policy.'}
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
                        ? 'border-[#1570EF] bg-[#EFF4FF]'
                        : 'border-[#E4E7EC] bg-[#F8FAFC]'
                    }`}
                  >
                    <span className="block font-bold text-[#101828]">{option.title}</span>
                    <span className="block mt-1 text-[9px] text-[#475467]">{option.subtitle}</span>
                  </button>
                ))}
              </div>

              {loanForm.requestType === 'SALARY_ADVANCE' && (
                <div className="p-3 bg-[#EFF4FF] border border-[#EFF4FF] rounded text-[10px] font-mono text-[#1570EF]">
                  Max eligible advance: <b>{maxAdvanceAllowed.toLocaleString()} PKR</b> (50% of basic salary)
                </div>
              )}

              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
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
                  className="w-full p-2.5 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF] font-mono"
                />
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
                  Tenure (Months)
                </label>
                {loanForm.requestType === 'SALARY_ADVANCE' ? (
                  <input
                    value="1 Month (Next Payroll Cycle)"
                    readOnly
                    className="w-full p-2.5 border border-[#E4E7EC] rounded bg-[#F8FAFC] text-[#475467] font-mono"
                  />
                ) : (
                  <SearchableSelect
                    value={loanForm.tenureMonths}
                    onChange={(e) => setLoanForm({ ...loanForm, tenureMonths: e.target.value })}
                    className="w-full p-2.5 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF] font-mono"
                  >
                    {[1, 3, 6, 12, 24, 36].map((months) => (
                      <option key={months} value={months}>{months} Months</option>
                    ))}
                  </SearchableSelect>
                )}
              </div>

              {loanForm.principal && (
                <div className="p-3 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono">
                  <span className="text-[#475467] block text-[9.5px]">
                    {loanForm.requestType === 'SALARY_ADVANCE' ? 'NEXT PAYROLL RECOVERY:' : 'ESTIMATED MONTHLY DEDUCTION:'}
                  </span>
                  <span className="text-base font-bold text-[#1570EF]">
                    {(parseFloat(loanForm.principal) / parseInt(loanForm.tenureMonths, 10)).toFixed(2)}{' '}
                    PKR / Month
                  </span>
                    {loanForm.requestType === 'SALARY_ADVANCE' && (
                    <span className="block mt-1 text-[10px] text-[#475467]">
                      {loanPolicy?.advanceAutoDeduct === false
                        ? 'Company policy currently keeps advance recovery outside payroll.'
                        : 'Full amount will be deducted from your next salary.'}
                    </span>
                  )}
                </div>
              )}

              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
                  Purpose / Need
                </label>
                <textarea
                  rows="2"
                  required
                  value={loanForm.purpose}
                  onChange={(e) => setLoanForm({ ...loanForm, purpose: e.target.value })}
                  placeholder="State the reason for financial assistance..."
                  className="w-full p-2.5 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 font-mono">
                <button
                  type="button"
                  onClick={() => setIsLoanModalOpen(false)}
                  className="px-3 py-2 border border-[#E4E7EC] rounded text-[#475467] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loanSubmitting}
                  className="px-4 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white font-bold rounded cursor-pointer disabled:opacity-50"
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