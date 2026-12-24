import { useState, useEffect, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { PERMISSIONS } from '../config/permissions.js';
import useModuleAccess from '../hooks/useModuleAccess.js';

const Icons = {
  Overview: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
    </svg>
  ),
  Workforce: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  Departments: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  ),
  Incharge: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
    </svg>
  ),
  Attendance: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="8.5" cy="7" r="4" />
      <polyline points="17 11 19 13 23 9" />
    </svg>
  ),
  Tasks: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 11l3 3L22 4" />
      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
    </svg>
  ),
  Chat: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  ),
  Leaves: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  ),
  Payroll: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <line x1="2" y1="10" x2="22" y2="10" />
    </svg>
  ),
  Team: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  Loan: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" />
      <path d="M12 6V4m0 16v-2" />
    </svg>
  ),
  Finance: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="1" x2="12" y2="23" />
      <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
    </svg>
  ),
  Tax: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="M7 15h0M2 9.5h20M7 7h10" />
    </svg>
  ),
  Ledger: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      <line x1="9" y1="7" x2="15" y2="7" />
      <line x1="9" y1="11" x2="13" y2="11" />
    </svg>
  ),
  Roles: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  ),
  Calendar: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  ),
  Settings: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  ),
  SignOut: () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  ),
};

export default function AppSidebar() {
  const { user, logout, hasPermission, refreshUser } = useAuth();
  const { hasModule } = useModuleAccess();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const previousPathname = useRef(location.pathname);

  // Robust permission resolver jo direct user permissions array/capabilities ko bhi check karega
  const checkAccess = (permissionString) => {
    if (hasPermission && hasPermission(permissionString)) return true;
    
    // Fallback live check against user object arrays
    const userPerms = user?.permissions || user?.capabilities || [];
    if (Array.isArray(userPerms) && userPerms.includes(permissionString)) {
      return true;
    }
    return false;
  };

  const checkAnyAccess = (permissions) => permissions.some(checkAccess);
  const role = String(user?.role || '').toUpperCase();
  const isHelpdesk = role === 'HELPDESK';
  const usesCompanyWorkspace = ['COMPANY_ADMIN', 'ADMIN', 'HR', 'MANAGER', 'SUPER_ADMIN'].includes(role)
    || checkAnyAccess([
      'employee.read',
      'leave.read',
      'attendance.read',
      'payroll.read',
      'company.configure',
      'settings.read',
    ]);
  const myHelpdeskPath = isHelpdesk
    ? '/helpdesk/my-tickets'
    : usesCompanyWorkspace
      ? '/company-admin/my-helpdesk'
      : '/employee/helpdesk';

  const [resolvedCompanyName, setResolvedCompanyName] = useState(() => {
    return user?.companyName || user?.company?.name || 'Company';
  });

  useEffect(() => {
    const timeout = setTimeout(() => {
      if (user?.companyName || user?.company?.name) {
        setResolvedCompanyName(user.companyName || user.company.name);
      }
    }, 0);
    return () => clearTimeout(timeout);
  }, [user]);

  useEffect(() => {
    if (previousPathname.current === location.pathname) return;
    previousPathname.current = location.pathname;
    if (user?.companyId && String(user.role || '').toUpperCase() !== 'SUPER_ADMIN') {
      refreshUser();
    }
  }, [location.pathname, refreshUser, user?.companyId, user?.role]);

  const operationsNav = [
    {
      label: 'Executive Overview',
      path: '/company-admin/overview',
      Icon: Icons.Overview,
      isAccessible: checkAccess(PERMISSIONS.EMPLOYEE.READ),
    },
    {
      label: 'My Dashboard',
      path: '/employee/dashboard',
      Icon: Icons.Overview,
      isAccessible: checkAccess(PERMISSIONS.EMPLOYEE.VIEW_OWN),
    },
    {
      label: 'My Documents',
      path: '/employee/documents',
      Icon: Icons.Workforce,
      isAccessible: checkAccess(PERMISSIONS.DOCUMENT.VIEW_OWN),
    },
    {
      label: 'Attendance Requests',
      path: '/employee/requests',
      Icon: Icons.Attendance,
      isAccessible: checkAccess(PERMISSIONS.ATTENDANCE.CHECK_IN),
    },
    {
      label: 'Delegated Approvals',
      path: '/employee/delegated-approvals',
      Icon: Icons.Roles,
      isAccessible: true,
    },
    {
      label: 'My Helpdesk',
      path: myHelpdeskPath,
      Icon: Icons.Chat,
      moduleKey: 'HELPDESK',
      isAccessible: true,
    },
    {
      label: 'Workforce Directory',
      path: '/company-admin/employees',
      Icon: Icons.Workforce,
      isAccessible: checkAccess(PERMISSIONS.EMPLOYEE.READ),
    },
    {
      label: 'Squads & Teams',
      path: '/company-admin/teams',
      Icon: Icons.Team,
      isAccessible: checkAccess('tasks.read') || checkAccess('employee.read'),
    },
    {
      label: 'Departments & Shifts',
      path: '/company-admin/departments',
      Icon: Icons.Departments,
      moduleKey: 'SHIFTS_ROSTER',
      isAccessible: checkAccess(PERMISSIONS.COMPANY.READ),
    },
    {
      label: 'Shift Incharge Desk',
      path: '/shift-incharge/dashboard',
      Icon: Icons.Incharge,
      isAccessible: checkAccess(PERMISSIONS.ATTENDANCE.VIEW_TEAM),
    },
    {
      label: 'Time & Attendance',
      path: '/company-admin/attendance',
      Icon: Icons.Attendance,
      moduleKey: 'ATTENDANCE',
      isAccessible: checkAccess(PERMISSIONS.ATTENDANCE.READ),
    },
    {
      label: 'Fingerprint Attendance',
      path: usesCompanyWorkspace ? '/company-admin/attendance-kiosk' : '/employee/attendance-kiosk',
      Icon: Icons.Attendance,
      moduleKey: 'ATTENDANCE',
      isAccessible: checkAccess(PERMISSIONS.ATTENDANCE.CHECK_IN)
        || checkAccess(PERMISSIONS.ATTENDANCE.MARK_FOR_OTHERS)
        || checkAccess(PERMISSIONS.ATTENDANCE.UPDATE),
    },
    {
      label: 'Gate Devices',
      path: usesCompanyWorkspace ? '/company-admin/biometric-devices' : '/employee/biometric-devices',
      Icon: Icons.Attendance,
      moduleKey: 'ATTENDANCE',
      isAccessible: checkAccess(PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC),
    },
    {
      label: 'Monthly Reports',
      path: '/company-admin/monthly-reports',
      Icon: Icons.Ledger,
      moduleKey: 'REPORTS',
      isAccessible: checkAnyAccess([
        PERMISSIONS.ATTENDANCE.READ,
        PERMISSIONS.ATTENDANCE.VIEW_TEAM,
        PERMISSIONS.ATTENDANCE.VIEW_OWN,
      ]),
    },
    {
      label: 'Task & Workspace',
      path: usesCompanyWorkspace ? '/company-admin/tasks' : '/employee/tasks',
      Icon: Icons.Tasks,
      moduleKey: 'TASKS',
      isAccessible: checkAnyAccess(['task.read', 'tasks.read']),
    },
    {
      label: 'Direct Chat Desk',
      path: '/company-admin/communication',
      Icon: Icons.Chat,
      isAccessible: checkAccess(PERMISSIONS.EMPLOYEE.READ),
    },
    {
      label: 'Company Calendar',
      path: usesCompanyWorkspace ? '/company-admin/calendar' : '/employee/calendar',
      Icon: Icons.Calendar,
      moduleKey: 'EVENTS',
      isAccessible: checkAccess(PERMISSIONS.CALENDAR.READ),
    },
    {
      label: 'Asset Register',
      path: '/company-admin/assets',
      Icon: Icons.Workforce,
      isAccessible: checkAccess(PERMISSIONS.EMPLOYEE.UPDATE),
    },
    {
      label: 'Exit & Offboarding',
      path: '/company-admin/offboarding',
      Icon: Icons.SignOut,
      isAccessible: checkAccess(PERMISSIONS.EMPLOYEE.UPDATE),
    },
    {
      label: 'Helpdesk Triage',
      path: '/company-admin/helpdesk',
      Icon: Icons.Chat,
      moduleKey: 'HELPDESK',
      isAccessible: checkAccess('helpdesk.read'),
    },
    {
      label: 'Leave Operations',
      path: '/company-admin/leaves',
      Icon: Icons.Leaves,
      moduleKey: 'LEAVES',
      isAccessible: checkAccess(PERMISSIONS.LEAVE.READ),
    },
    {
      label: 'Payroll & Compensation',
      path: '/company-admin/payroll',
      Icon: Icons.Payroll,
      moduleKey: 'PAYROLL',
      isAccessible: checkAccess(PERMISSIONS.PAYROLL.READ),
    },
    {
      label: 'Salary Structures',
      path: '/company-admin/salary-structures',
      Icon: Icons.Payroll,
      isAccessible: checkAccess(PERMISSIONS.PAYROLL.READ),
    },
    {
      label: 'Promotion Workflow',
      path: '/company-admin/promotions',
      Icon: Icons.Workforce,
      isAccessible: checkAccess(PERMISSIONS.EMPLOYEE.READ),
    },
    {
      label: 'Loan & Advances',
      path: usesCompanyWorkspace ? '/company-admin/loans' : '/employee/loans',
      Icon: Icons.Loan,
      moduleKey: 'LOANS_ADVANCES',
      isAccessible: checkAnyAccess([
        PERMISSIONS.FINANCE.VIEW_DASHBOARD,
        PERMISSIONS.FINANCE.VIEW_OWN,
      ]),
    },
  ];

  const platformNav = [
    {
      label: 'Expense Claims',
      path: usesCompanyWorkspace ? '/company-admin/finance' : '/employee/expenses',
      Icon: Icons.Ledger,
      moduleKey: 'EXPENSES',
      isAccessible: checkAnyAccess([
        PERMISSIONS.FINANCE.VIEW_DASHBOARD,
        PERMISSIONS.FINANCE.VIEW_OWN,
        PERMISSIONS.FINANCE.CREATE_EXPENSE,
      ]),
    },
    {
      label: 'Roles & Delegation',
      path: '/company-admin/roles-capabilities',
      Icon: Icons.Roles,
      isAccessible: checkAccess(PERMISSIONS.COMPANY.MANAGE_ROLES),
    },
    {
      label: 'Income Tax & Presets',
      path: '/company-admin/tax',
      Icon: Icons.Tax,
      isAccessible: checkAccess(PERMISSIONS.PAYROLL.READ),
    },
    {
      label: 'Organization Settings',
      path: '/company-admin/settings',
      Icon: Icons.Settings,
      isAccessible: checkAccess(PERMISSIONS.SETTINGS.READ),
    },
    {
      label: 'Subscription & Billing',
      path: '/company-admin/subscription',
      Icon: Icons.Finance,
      isAccessible: ['COMPANY_ADMIN', 'ADMIN'].includes(String(user?.role || '').toUpperCase()),
    },
  ];

  const helpdeskNav = [
    { label: 'Help Desk Queue', path: '/helpdesk', Icon: Icons.Chat, isAccessible: true },
    { label: 'My Helpdesk', path: '/helpdesk/my-tickets', Icon: Icons.Chat, moduleKey: 'HELPDESK', isAccessible: true },
    { label: 'My Attendance & Leaves', path: '/employee/dashboard', Icon: Icons.Attendance, isAccessible: true },
    { label: 'Fingerprint Attendance', path: '/employee/attendance-kiosk', Icon: Icons.Attendance, isAccessible: checkAccess(PERMISSIONS.ATTENDANCE.CHECK_IN) },
    { label: 'My Payslips', path: '/employee/dashboard', Icon: Icons.Payroll, isAccessible: true },
    { label: 'Company Events', path: '/helpdesk/calendar', Icon: Icons.Calendar, isAccessible: true },
  ];

  const visibleOperations = (isHelpdesk ? helpdeskNav : operationsNav).filter((i) => i.isAccessible);
  const visiblePlatform = isHelpdesk ? [] : platformNav.filter((i) => i.isAccessible);

  const renderItem = ({ label, path, Icon, moduleKey }) => (
    <NavLink
      key={path}
      to={path}
      onClick={() => setMobileOpen(false)}
      className={({ isActive }) =>
        `flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors ${
          isActive
            ? 'bg-[#1570EF] font-medium text-white'
            : 'text-[#D0D5DD] hover:bg-white/10 hover:text-white'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <span className={isActive ? 'text-white' : 'text-[#98A2B3]'}>
            <Icon />
          </span>
          <span className="truncate">{label}</span>
          {moduleKey && !hasModule(moduleKey) && (
            <span className="ml-auto rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-[#D0D5DD]">
              Lock
            </span>
          )}
        </>
      )}
    </NavLink>
  );

  const sidebarContent = (
    <aside className="flex h-full w-[260px] shrink-0 flex-col justify-between border-r border-[#1D2939] bg-[#0B1220] text-[#D0D5DD] select-none">
      <div className="min-h-0 overflow-y-auto">
        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1570EF] text-sm font-semibold text-white">
              {resolvedCompanyName.charAt(0).toUpperCase()}
            </div>

            <div className="overflow-hidden">
              <h2 className="truncate text-sm font-semibold leading-tight text-white">
                {resolvedCompanyName}
              </h2>

              <span className="mt-1 inline-block max-w-[170px] truncate rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-[#D0D5DD]">
                {user?.jobTitle ||
                  user?.designation ||
                  (user?.role ? String(user.role).replace('_', ' ') : 'Staff')}
              </span>
            </div>
          </div>
        </div>

        {visibleOperations.length > 0 && (
          <>
            <div className="px-4 pb-1 pt-4">
              <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#98A2B3]">
                Workspace
              </span>
            </div>

            <nav className="space-y-0.5 px-3">
              {visibleOperations.map(renderItem)}
            </nav>
          </>
        )}

        {visiblePlatform.length > 0 && (
          <>
            <div className="px-4 pb-1 pt-4">
              <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#98A2B3]">
                Company
              </span>
            </div>

            <nav className="space-y-0.5 px-3 pb-3">
              {visiblePlatform.map(renderItem)}
            </nav>
          </>
        )}
      </div>

      <div className="space-y-3 border-t border-white/10 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1570EF] text-xs font-semibold text-white">
              {user?.firstName?.charAt(0) ||
                user?.email?.charAt(0).toUpperCase() ||
                'A'}
            </div>

            <div className="min-w-0 overflow-hidden">
              <div className="truncate text-sm font-medium leading-tight text-white">
                {user?.firstName
                  ? `${user.firstName} ${user.lastName || ''}`
                  : user?.email?.split('@')[0] || 'Admin'}
              </div>

              <div className="truncate text-xs leading-tight text-[#98A2B3]">
                {user?.email || 'Signed in'}
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              logout();
              navigate('/login');
            }}
            title="Sign Out"
            className="cursor-pointer rounded-lg p-1.5 text-[#98A2B3] transition-colors hover:bg-white/10 hover:text-white"
          >
            <Icons.SignOut />
          </button>
        </div>

        <button
          onClick={() => navigate('/employee/dashboard')}
          className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-[#D0D5DD] transition-colors hover:bg-white/10 hover:text-white"
        >
          <span>Open employee portal</span>
          <span>&rarr;</span>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      <div className="flex items-center justify-between border-b border-[#1D2939] bg-[#0B1220] p-3 md:hidden">
        <span className="truncate text-sm font-semibold text-white">
          {resolvedCompanyName}
        </span>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation menu"
          className="rounded-lg bg-white/10 p-1.5 text-white"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
      </div>

      <div className="hidden md:block">{sidebarContent}</div>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-black/60"
          />
          <div className="relative z-50 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}