import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { PERMISSIONS } from '../../config/permissions.js';
import { apiClient } from '../../lib/apiClient.js';
import { zonedPlusDaysIso, zonedTodayIso } from '../../lib/localDate.js';
import { useLiveRefresh } from '../../hooks/useLiveRefresh.js';

import AttendanceClockWidget from './widgets/AttendanceClockWidget.jsx';
import TeamAttendanceStatusWidget from './widgets/TeamAttendanceStatusWidget.jsx';
import QuickShiftAssignmentWidget from './widgets/QuickShiftAssignmentWidget.jsx';
import LeaveApprovalQueueWidget from './widgets/LeaveApprovalQueueWidget.jsx';
import PayrollSummaryWidget from './widgets/PayrollSummaryWidget.jsx';
import AttendanceTrendChart from './widgets/AttendanceTrendChart.jsx';
import SetupChecklistBanner from './SetupChecklistBanner.jsx';

const INACTIVE_STATUSES = new Set(['TERMINATED', 'RESIGNED', 'INACTIVE']);

const employeeKey = (record) => String(record?.employeeId?._id || record?.employeeId || record?._id || '');

const attendancePercent = (present, headcount) => {
  if (!headcount) return 0;
  return Math.min(100, Math.round((present / headcount) * 100));
};

export default function ExecutiveOverview() {
  const { user, isSuperAdmin, hasPermission, hasAnyPermission } = useAuth();
  const navigate = useNavigate();
  const timeZone = user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi';
  const today = zonedTodayIso(timeZone);

  const canReadEmployees = hasPermission(PERMISSIONS.EMPLOYEE.READ);
  const canReadAttendance = hasPermission(PERMISSIONS.ATTENDANCE.READ);
  const canReadPayroll = hasPermission(PERMISSIONS.PAYROLL.READ);
  const canReadPendingLeaves = hasAnyPermission([
    PERMISSIONS.LEAVE.VIEW_TEAM,
    PERMISSIONS.LEAVE.READ,
  ]);
  const can = (perm) => hasPermission(perm);
  const canAny = (perms) => hasAnyPermission(perms);

  const [totalEmployees, setTotalEmployees] = useState(0);
  const [attendanceStats, setAttendanceStats] = useState({
    present: 0,
    onFloor: 0,
    notCheckedIn: 0,
    missingCheckout: 0,
    ratio: 0,
  });
  const [pendingLeaves, setPendingLeaves] = useState(0);
  const [trendData, setTrendData] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [liveTick, setLiveTick] = useState(0);

  useLiveRefresh(() => setLiveTick((tick) => tick + 1));

  useEffect(() => {
    let isMounted = true;

    const loadRealData = async () => {
      try {
        if (!liveTick) setLoading(true);
        setError('');

        const trendDays = [6, 5, 4, 3, 2, 1, 0].map((offset) => zonedPlusDaysIso(-offset, timeZone));
        const months = [...new Set(trendDays.map((day) => day.slice(0, 7)))];

        const [empRes, leaveRes, ...attResults] = await Promise.allSettled([
          canReadEmployees ? apiClient.get('/employees', { params: { limit: 200 } }) : Promise.resolve(null),
          canReadPendingLeaves ? apiClient.get('/leaves/pending-approvals') : Promise.resolve(null),
          ...(canReadAttendance
            ? [
              ...months.map((month) => apiClient.get('/attendance', { params: { month } })),
              apiClient.get('/attendance', { params: { date: today, includeMissing: 1 } }),
            ]
            : []),
        ]);

        if (!isMounted) return;

        const rejected = [empRes, leaveRes, ...attResults].some((result) => result.status === 'rejected');
        if (rejected) setError('This screen could not be loaded. Refresh the page and try again.');

        let empCount = 0;
        if (empRes.status === 'fulfilled' && empRes.value?.data) {
          const payload = empRes.value.data?.data || empRes.value.data || {};
          const employees = Array.isArray(payload) ? payload : (payload.employees || []);
          const activeEmployees = employees.filter((employee) => !INACTIVE_STATUSES.has(String(employee.employmentStatus || '').toUpperCase()));
          empCount = employees.length && Number(payload.total) === employees.length
            ? activeEmployees.length
            : Number(payload.total || activeEmployees.length || 0);
          setTotalEmployees(empCount);
        }

        if (canReadAttendance) {
          const records = attResults.flatMap((result) => {
            if (result.status !== 'fulfilled' || !result.value?.data) return [];
            const raw = result.value.data?.data || result.value.data || [];
            return Array.isArray(raw) ? raw : [];
          });

          const todayRecords = records.filter((record) => String(record.date || '').slice(0, 10) === today);
          const presentIds = new Set(
            todayRecords.filter((record) => record.checkInTime).map(employeeKey).filter(Boolean)
          );
          const onFloorIds = new Set(
            todayRecords
              .filter((record) => record.checkInTime && !record.checkOutTime && record.status !== 'MISSING_CHECKOUT')
              .map(employeeKey)
              .filter(Boolean)
          );
          const missingIds = new Set(
            todayRecords
              .filter((record) => record.status === 'MISSING_CHECKOUT' || (record.checkInTime && !record.checkOutTime && String(record.date) < today))
              .map(employeeKey)
              .filter(Boolean)
          );
          const present = presentIds.size;
          const excusedIds = new Set(
            todayRecords
              .filter((record) => ['WEEKLY_OFF', 'HOLIDAY', 'ON_LEAVE', 'LEAVE'].includes(String(record.status || '').toUpperCase()))
              .map(employeeKey)
              .filter(Boolean)
          );
          const notCheckedIn = Math.max(0, empCount - present - [...excusedIds].filter((id) => !presentIds.has(id)).length);

          setAttendanceStats({
            present,
            onFloor: onFloorIds.size,
            notCheckedIn,
            missingCheckout: missingIds.size,
            ratio: attendancePercent(present, empCount),
          });

          setTrendData(trendDays.map((day) => {
            const presentCount = new Set(
              records
                .filter((record) => String(record.date || '').slice(0, 10) === day && record.checkInTime)
                .map(employeeKey)
                .filter(Boolean)
            ).size;
            const weekday = new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' });
            return {
              day: weekday,
              present: presentCount,
              absent: Math.max(0, empCount - presentCount),
            };
          }));
        }

        if (leaveRes.status === 'fulfilled' && leaveRes.value?.data) {
          const rawLeaves = leaveRes.value.data?.data || leaveRes.value.data || [];
          setPendingLeaves(Array.isArray(rawLeaves) ? rawLeaves.length : 0);
        }
      } catch (err) {
        console.error('Error fetching dashboard live data:', err);
        if (isMounted) setError('This screen could not be loaded. Refresh the page and try again.');
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadRealData();
    return () => {
      isMounted = false;
    };
  }, [canReadAttendance, canReadEmployees, canReadPendingLeaves, timeZone, today, liveTick]);

  const designation = user?.jobTitle || user?.designation || 'Company administrator';
  const openAttendance = () => navigate(`/company-admin/attendance?date=${today}`);

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto select-none font-sans text-[#101828] pb-12">
      {error && <div className="border border-[#EE0000] bg-[#F7D4D6] px-4 py-3 text-sm text-[#C50000]">{error}</div>}
      <SetupChecklistBanner canManage={canReadEmployees && hasPermission(PERMISSIONS.COMPANY.READ)} />

      <div className="flex flex-col md:flex-row md:items-center justify-between pb-4 border-b border-[#E4E7EC] gap-4">
        <div>
          <span className="text-xs font-medium text-[#667085]">
            {user?.company?.name || user?.companyName || 'Company workspace'}
          </span>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-[#101828]">
            Welcome back, {user?.firstName || user?.email?.split('@')[0] || 'Administrator'}
          </h1>
          <p className="mt-1 text-sm text-[#475467]">
            {designation}. Open any card to go to that screen.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <div className="rounded-full border border-[#E4E7EC] bg-white px-3 py-1.5 text-[#475467]">
            Role <span className="font-semibold text-[#101828]">{String(user?.role || 'Employee').replaceAll('_', ' ')}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {canReadEmployees && (
          <button
            type="button"
            onClick={() => navigate('/company-admin/employees')}
            className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs cursor-pointer hover:border-[#1570EF] transition-all text-left"
          >
            <span className="text-[11px] font-medium text-[#475467] block">People</span>
            <div className="text-xl font-bold text-[#101828] mt-1">
              {loading ? '...' : totalEmployees}
            </div>
            <div className="text-[11px] text-[#475467] mt-0.5">Active employees. Opens Workforce Directory.</div>
          </button>
        )}

        {canReadAttendance && (
          <button
            type="button"
            onClick={openAttendance}
            className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs cursor-pointer hover:border-[#1570EF] transition-all text-left"
          >
            <span className="text-[11px] font-medium text-[#475467] block">Today&apos;s attendance</span>
            <div className="text-xl font-bold text-[#1570EF] mt-1">
              {loading ? '...' : `${attendanceStats.ratio}%`}
            </div>
            <div className="text-[11px] text-[#475467] mt-0.5">
              {loading ? '...' : `${attendanceStats.present} of ${totalEmployees} checked in`}
            </div>
          </button>
        )}

        {canReadPendingLeaves && (
          <button
            type="button"
            onClick={() => navigate('/company-admin/leaves')}
            className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs cursor-pointer hover:border-[#1570EF] transition-all text-left"
          >
            <span className="text-[11px] font-medium text-[#475467] block">Leave requests</span>
            <div className="text-xl font-bold text-[#1570EF] mt-1">
              {loading ? '...' : pendingLeaves}
            </div>
            <div className="text-[11px] mt-0.5 text-[#475467]">
              {pendingLeaves > 0 ? 'Waiting for approval. Opens Leave Operations.' : 'No leave waiting. Opens Leave Operations.'}
            </div>
          </button>
        )}

        {canReadPayroll && (
          <button
            type="button"
            onClick={() => navigate('/company-admin/payroll')}
            className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs cursor-pointer hover:border-[#1570EF] transition-all text-left"
          >
            <span className="text-[11px] font-medium text-[#475467] block">Payroll</span>
            <div className="text-xl font-bold text-[#101828] mt-1">
              {new Date().toLocaleString('en-US', { month: 'short', year: 'numeric' })}
            </div>
            <div className="text-[11px] text-[#1570EF] mt-0.5">Opens Payroll & Compensation.</div>
          </button>
        )}
      </div>

      {can(PERMISSIONS.ATTENDANCE.READ) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2">
            <AttendanceTrendChart data={trendData} loading={loading} onOpen={openAttendance} />
          </div>
          <div className="lg:col-span-1">
            <TeamAttendanceStatusWidget
              metrics={{
                presentCount: attendanceStats.present,
                onFloorCount: attendanceStats.onFloor,
                notCheckedInCount: attendanceStats.notCheckedIn,
                missingCheckoutCount: attendanceStats.missingCheckout,
                attendanceRatio: attendanceStats.ratio,
                headcount: totalEmployees,
              }}
              loading={loading}
              onOpen={openAttendance}
            />
          </div>
        </div>
      )}

      <div>
        <div className="pb-2 border-b border-[#F2F4F7] mb-4">
          <span className="text-[11px] font-medium tracking-wide text-[#475467] uppercase">
            Quick actions
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {can(PERMISSIONS.ATTENDANCE.CHECK_IN) && <AttendanceClockWidget />}

          {can(PERMISSIONS.COMPANY.READ) && <QuickShiftAssignmentWidget />}

          {canAny([PERMISSIONS.LEAVE.APPROVE_MANAGER, PERMISSIONS.LEAVE.APPROVE_HR, PERMISSIONS.LEAVE.VIEW_TEAM]) && (
            <LeaveApprovalQueueWidget count={pendingLeaves} />
          )}

          {can(PERMISSIONS.PAYROLL.READ) && <PayrollSummaryWidget />}

          {(isSuperAdmin || user?.role === 'COMPANY_ADMIN' || user?.role === 'ADMIN' || can(PERMISSIONS.COMPANY.CONFIGURE)) && (
            <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[11px] font-medium text-[#475467] uppercase">
                  Access
                </span>
                <h3 className="text-sm font-bold text-[#101828] mt-1">Roles and approvals</h3>
                <p className="text-xs text-[#475467] mt-0.5">Give HR, managers, or a custom role the duties they need.</p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/company-admin/roles-capabilities')}
                className="mt-4 w-full py-2 bg-[#F8FAFC] hover:bg-[#EFF4FF] border border-[#E4E7EC] text-[#101828] hover:text-[#1570EF] text-xs font-semibold rounded cursor-pointer transition-colors"
              >
                Open roles and delegation
              </button>
            </div>
          )}

          {(isSuperAdmin || user?.role === 'COMPANY_ADMIN' || user?.role === 'ADMIN' || can(PERMISSIONS.SETTINGS.READ)) && (
            <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[11px] font-medium text-[#475467] uppercase">
                  Company
                </span>
                <h3 className="text-sm font-bold text-[#101828] mt-1">Organization settings</h3>
                <p className="text-xs text-[#475467] mt-0.5">Update office location, logo, holidays, and company details.</p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/company-admin/settings')}
                className="mt-4 w-full py-2 bg-[#F8FAFC] hover:bg-[#EFF4FF] border border-[#E4E7EC] text-[#101828] hover:text-[#1570EF] text-xs font-semibold rounded cursor-pointer transition-colors"
              >
                Open company settings
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
