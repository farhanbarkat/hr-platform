import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { TopBar } from '@repo/ui';
import { useAuth, resolveHomeRoute } from './context/AuthContext.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import ImpersonationBanner from './components/ImpersonationBanner.jsx';
import NotificationCenter from './components/NotificationCenter.jsx';
import RouteFallback from './components/RouteFallback.jsx';
import AppRouteSeo from './components/seo/AppRouteSeo.jsx';
import { PERMISSIONS } from './config/permissions.js';

const LoginScreen = lazy(() => import('./features/auth/LoginScreen.jsx'));
const AcceptInvite = lazy(() => import('./features/auth/AcceptInvite.jsx'));
const PasswordRecoveryScreen = lazy(() => import('./features/auth/PasswordRecoveryScreen.jsx'));
const ComponentShowcase = lazy(() => import('./pages/ComponentShowcase.jsx'));
const OpsDeckLandingPage = lazy(() => import('./pages/OpsDeckLandingPage.jsx'));
const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicyPage.jsx'));
const DeleteAccountPage = lazy(() => import('./pages/DeleteAccountPage.jsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.jsx'));
const MarketingLayout = lazy(() => import('./pages/marketing/MarketingLayout.jsx'));
const PricingPage = lazy(() => import('./pages/marketing/PricingPage.jsx'));
const FeaturePayrollPage = lazy(() => import('./pages/marketing/FeaturePayrollPage.jsx'));
const FeatureAttendancePage = lazy(() => import('./pages/marketing/FeatureAttendancePage.jsx'));
const FeatureLeavePage = lazy(() => import('./pages/marketing/FeatureLeavePage.jsx'));
const FeatureMobileAppPage = lazy(() => import('./pages/marketing/FeatureMobileAppPage.jsx'));
const AboutPage = lazy(() => import('./pages/marketing/AboutPage.jsx'));
const ContactPage = lazy(() => import('./pages/marketing/ContactPage.jsx'));
const BlogIndexPage = lazy(() => import('./pages/marketing/BlogIndexPage.jsx'));
const BlogPostPage = lazy(() => import('./pages/marketing/BlogPostPage.jsx'));

const SuperAdminLayout = lazy(() => import('./features/superAdmin/SuperAdminLayout.jsx'));
const PlatformTelemetry = lazy(() => import('./features/superAdmin/PlatformTelemetry.jsx'));
const TenantManagement = lazy(() => import('./features/superAdmin/TenantManagement.jsx'));
const PlansTiers = lazy(() => import('./features/superAdmin/PlansTiers.jsx'));
const BillingInvoices = lazy(() => import('./features/superAdmin/BillingInvoices.jsx'));
const AuditLogs = lazy(() => import('./features/superAdmin/AuditLogs.jsx'));
const SupportDesk = lazy(() => import('./features/superAdmin/SupportDesk.jsx'));
const SystemSettings = lazy(() => import('./features/superAdmin/SystemSettings.jsx'));

const AppSidebar = lazy(() => import('./components/AppSidebar.jsx'));
const ExecutiveOverview = lazy(() => import('./features/admin/ExecutiveOverview.jsx'));
const WorkforceDirectory = lazy(() => import('./features/admin/WorkforceDirectory.jsx'));
const DepartmentsShifts = lazy(() => import('./features/admin/DepartmentsShifts.jsx'));
const LeaveOperations = lazy(() => import('./features/admin/LeaveOperations.jsx'));
const AttendanceTracking = lazy(() => import('./features/admin/TimeAttendance.jsx'));
const AttendanceKiosk = lazy(() => import('./features/attendance/AttendanceKiosk.jsx'));
const BiometricDevicesDesk = lazy(() => import('./features/attendance/BiometricDevicesDesk.jsx'));
const PayrollCompensation = lazy(() => import('./features/admin/PayrollCompensation.jsx'));
const SalaryConfigurationDesk = lazy(() => import('./features/admin/SalaryConfigurationDesk.jsx'));
const PromotionWorkflowDesk = lazy(() => import('./features/admin/PromotionWorkflowDesk.jsx'));
const OrganizationSettings = lazy(() => import('./features/admin/OrganizationSettings.jsx'));
const RoleCapabilityManager = lazy(() => import('./features/admin/RoleCapabilityManager.jsx'));
const EmployeeDashboard = lazy(() => import('./features/ess/EmployeeDashboard.jsx'));
const DelegatedApprovals = lazy(() => import('./features/leave/DelegatedApprovals.jsx'));
const ShiftInchargeDashboard = lazy(() => import('./features/shifts/ShiftInchargeDashboard.jsx'));
const DirectChatDesk = lazy(() => import('./features/communication/DirectChatDesk.jsx'));
const CalendarDashboard = lazy(() => import('./features/calendar/CalendarDashboardV2.jsx'));
const OffboardingManagementDesk = lazy(() => import('./features/offboarding/OffboardingManagementDesk.jsx'));
const CompanyHelpdeskDesk = lazy(() => import('./features/helpdesk/CompanyHelpdeskDesk.jsx'));
const MyHelpdeskDesk = lazy(() => import('./features/helpdesk/MyHelpdeskDesk.jsx'));
const FinanceOperationsDesk = lazy(() => import('./features/financeDashboard/index.js').then((m) => ({ default: m.FinanceOperationsDesk })));
const LoanManagementDesk = lazy(() => import('./features/loans/index.js').then((m) => ({ default: m.LoanManagementDesk })));
const TaskWorkspaceDesk = lazy(() => import('./features/tasks/index.js').then((m) => ({ default: m.TaskWorkspaceDesk })));
const MyDocumentsDesk = lazy(() => import('./features/ess/MyDocumentsDesk.jsx'));
const MyAttendanceRequests = lazy(() => import('./features/ess/MyAttendanceRequests.jsx'));
const AssetRegisterDesk = lazy(() => import('./features/admin/AssetRegisterDesk.jsx'));
const TaxWorkspaceDesk = lazy(() => import('./features/tax/index.js').then((m) => ({ default: m.TaxWorkspaceDesk })));
const TeamHubDesk = lazy(() => import('./features/teams/index.js').then((m) => ({ default: m.TeamHubDesk })));
const MonthlyTelemetryReport = lazy(() => import('./features/admin/MonthlyTelemetryReport.jsx'));
const SubscriptionBilling = lazy(() => import('./features/admin/SubscriptionBilling.jsx'));
const FeatureGate = lazy(() => import('./components/FeatureGate.jsx'));
const RegisterCompanyPage = lazy(() => import('./features/auth/RegisterCompanyPage.jsx'));
const OnboardingWizard = lazy(() => import('./features/onboarding/OnboardingWizard.jsx'));
const CompleteProfile = lazy(() => import('./features/onboarding/CompleteProfile.jsx'));
const ChangePassword = lazy(() => import('./features/auth/ChangePassword.jsx'));

function PublicOnlyRoute({ children }) {
  const {
    user,
    isAuthenticated,
    loading,
    resolveHomeRoute: getHome,
  } = useAuth();

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#F4F7FB] text-sm text-[#475467]">
        Checking your session...
      </div>
    );
  }

  if (isAuthenticated && user) {
    return (
      <Navigate to={getHome ? getHome() : resolveHomeRoute(user)} replace />
    );
  }

  return children;
}

function CompanyAdminShell() {
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F4F7FB] md:flex-row">
      <Suspense fallback={<RouteFallback />}>
        <AppSidebar />
      </Suspense>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <ImpersonationBanner />
        <TopBar
          searchPlaceholder="Search workspace records..."
          showNotifications={false}
          actions={<NotificationCenter />}
        />
        <main className="workspace-main min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function EmployeeShell() {
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F4F7FB] md:flex-row">
      <Suspense fallback={<RouteFallback />}>
        <AppSidebar />
      </Suspense>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <ImpersonationBanner />
        <TopBar
          searchPlaceholder="Search workspace records..."
          showNotifications={false}
          actions={<NotificationCenter />}
        />
        <main className="workspace-main min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function HelpdeskShell() {
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F4F7FB] md:flex-row">
      <Suspense fallback={<RouteFallback />}>
        <AppSidebar />
      </Suspense>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <ImpersonationBanner />
        <TopBar
          searchPlaceholder="Search support tickets..."
          showNotifications={false}
          actions={<NotificationCenter />}
        />
        <main className="workspace-main min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

function Lazy({ children }) {
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>;
}

export default function App() {
  const {
    user,
    isAuthenticated,
    loading,
    resolveHomeRoute: getHome,
  } = useAuth();

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#F4F7FB] text-sm text-[#475467]">
        Loading OpsDeck...
      </div>
    );
  }

  return (
    <>
      <AppRouteSeo />
      <Routes>
        <Route
          path="/login"
          element={(
            <PublicOnlyRoute>
              <Lazy><LoginScreen /></Lazy>
            </PublicOnlyRoute>
          )}
        />
        <Route
          path="/signup"
          element={(
            <PublicOnlyRoute>
              <Lazy><RegisterCompanyPage /></Lazy>
            </PublicOnlyRoute>
          )}
        />
        <Route
          path="/onboarding"
          element={(
            <ProtectedRoute allowedRoles={['COMPANY_ADMIN', 'ADMIN']}>
              <Lazy><OnboardingWizard /></Lazy>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/complete-profile"
          element={(
            <ProtectedRoute>
              <Lazy><CompleteProfile /></Lazy>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/change-password"
          element={(
            <ProtectedRoute>
              <Lazy><ChangePassword /></Lazy>
            </ProtectedRoute>
          )}
        />
        <Route path="/accept-invite" element={<Lazy><AcceptInvite /></Lazy>} />
        <Route path="/forgot-password" element={<Lazy><PasswordRecoveryScreen mode="request" /></Lazy>} />
        <Route path="/reset-password" element={<Lazy><PasswordRecoveryScreen mode="reset" /></Lazy>} />

        <Route element={<Lazy><MarketingLayout /></Lazy>}>
          <Route path="/privacy" element={<PrivacyPolicyPage />} />
          <Route path="/delete-account" element={<DeleteAccountPage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/features/payroll" element={<FeaturePayrollPage />} />
          <Route path="/features/attendance" element={<FeatureAttendancePage />} />
          <Route path="/features/leave" element={<FeatureLeavePage />} />
          <Route path="/features/mobile-app" element={<FeatureMobileAppPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/blog" element={<BlogIndexPage />} />
          <Route path="/blog/:slug" element={<BlogPostPage />} />
        </Route>

        <Route
          path="/dev/components"
          element={(
            <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
              <Lazy><ComponentShowcase /></Lazy>
            </ProtectedRoute>
          )}
        />

        <Route
          path="/employee"
          element={(
            <ProtectedRoute>
              <EmployeeShell />
            </ProtectedRoute>
          )}
        >
          <Route path="dashboard" element={<EmployeeDashboard />} />
          <Route path="delegated-approvals" element={<DelegatedApprovals />} />
          <Route path="expenses" element={<FeatureGate moduleKey="EXPENSES" title="Expense Claims"><FinanceOperationsDesk /></FeatureGate>} />
          <Route path="loans" element={<FeatureGate moduleKey="LOANS_ADVANCES" title="Loans & Salary Advances"><LoanManagementDesk /></FeatureGate>} />
          <Route path="calendar" element={<FeatureGate moduleKey="EVENTS" title="Company Events & Calendar"><CalendarDashboard /></FeatureGate>} />
          <Route path="documents" element={<MyDocumentsDesk />} />
          <Route path="tasks" element={<FeatureGate moduleKey="TASKS" title="Task & Workspace"><TaskWorkspaceDesk /></FeatureGate>} />
          <Route path="chat" element={<DirectChatDesk />} />
          <Route path="requests" element={<MyAttendanceRequests />} />
          <Route
            path="attendance-kiosk"
            element={(
              <ProtectedRoute requiredPermissions={[PERMISSIONS.ATTENDANCE.CHECK_IN, PERMISSIONS.ATTENDANCE.CHECK_OUT, PERMISSIONS.ATTENDANCE.MARK_FOR_OTHERS]}>
                <FeatureGate moduleKey="ATTENDANCE" title="Fingerprint Attendance">
                  <AttendanceKiosk />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="biometric-devices"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC}>
                <FeatureGate moduleKey="ATTENDANCE" title="Gate Attendance Devices">
                  <BiometricDevicesDesk />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="helpdesk"
            element={(
              <FeatureGate moduleKey="HELPDESK" title="My Helpdesk">
                <MyHelpdeskDesk />
              </FeatureGate>
            )}
          />
        </Route>

        <Route
          path="/helpdesk"
          element={(
            <ProtectedRoute
              checkAccess={(authUser, hasAnyPerm) => {
                const role = String(authUser.role || '').toUpperCase();
                return ['HELPDESK', 'COMPANY_ADMIN', 'HR', 'SUPER_ADMIN'].includes(role)
                  || hasAnyPerm(['helpdesk.read']);
              }}
            >
              <HelpdeskShell />
            </ProtectedRoute>
          )}
        >
          <Route index element={<CompanyHelpdeskDesk />} />
          <Route
            path="my-tickets"
            element={(
              <FeatureGate moduleKey="HELPDESK" title="My Helpdesk">
                <MyHelpdeskDesk />
              </FeatureGate>
            )}
          />
          <Route path="calendar" element={<FeatureGate moduleKey="EVENTS" title="Company Events & Calendar"><CalendarDashboard /></FeatureGate>} />
        </Route>

        <Route
          path="/super-admin"
          element={(
            <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
              <Lazy><SuperAdminLayout /></Lazy>
            </ProtectedRoute>
          )}
        >
          <Route index element={<Navigate to="/super-admin/telemetry" replace />} />
          <Route path="telemetry" element={<PlatformTelemetry />} />
          <Route path="tenants" element={<TenantManagement />} />
          <Route path="plans" element={<PlansTiers />} />
          <Route path="billing" element={<BillingInvoices />} />
          <Route path="audit" element={<AuditLogs />} />
          <Route path="support" element={<SupportDesk />} />
          <Route path="settings" element={<SystemSettings />} />
        </Route>

        <Route
          path="/company-admin"
          element={(
            <ProtectedRoute
              checkAccess={(authUser, hasAnyPerm) => {
                const role = String(authUser.role || '').toUpperCase();
                if (role === 'HELPDESK') return false;
                if (
                  ['COMPANY_ADMIN', 'ADMIN', 'SUPER_ADMIN', 'HR', 'MANAGER'].includes(role)
                  || authUser.isCompanyOwner
                ) {
                  return true;
                }
                return hasAnyPerm([
                  'employee.read',
                  'employee.create',
                  'employee.update',
                  'leave.read',
                  'leave.view_team',
                  'leave.approve_hr',
                  'leave.approve_manager',
                  'attendance.read',
                  'attendance.view_team',
                  'attendance.mark_for_others',
                  'attendance.manage_biometric',
                  'payroll.read',
                  'payroll.run',
                  'company.configure',
                  'finance.view_dashboard',
                  'finance.read_expense',
                  'finance.approve_expense',
                  'settings.read',
                  'loan.read',
                  'helpdesk.read',
                ]);
              }}
            >
              <CompanyAdminShell />
            </ProtectedRoute>
          )}
        >
          <Route index element={<Navigate to="/company-admin/overview" replace />} />
          <Route
            path="overview"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.EMPLOYEE.READ}>
                <ExecutiveOverview />
              </ProtectedRoute>
            )}
          />
          <Route
            path="employees"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.EMPLOYEE.READ}>
                <WorkforceDirectory />
              </ProtectedRoute>
            )}
          />
          <Route
            path="teams"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.EMPLOYEE.READ}>
                <TeamHubDesk />
              </ProtectedRoute>
            )}
          />
          <Route
            path="roles-capabilities"
            element={(
              <ProtectedRoute
                requiredPermissions={[PERMISSIONS.COMPANY.MANAGE_ROLES]}
              >
                <RoleCapabilityManager />
              </ProtectedRoute>
            )}
          />
          <Route
            path="departments"
            element={(
              <ProtectedRoute requiredPermissions={[PERMISSIONS.DEPARTMENT.READ, PERMISSIONS.CALENDAR.MANAGE]}>
                <FeatureGate moduleKey="SHIFTS_ROSTER" title="Shift & Roster Management">
                  <DepartmentsShifts />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="shift-incharge"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.ATTENDANCE.VIEW_TEAM}>
                <FeatureGate moduleKey="SHIFTS_ROSTER" title="Shift Incharge Desk">
                  <ShiftInchargeDashboard />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="attendance"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.ATTENDANCE.READ}>
                <FeatureGate moduleKey="ATTENDANCE" title="Daily Attendance & Geofencing">
                  <AttendanceTracking />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="attendance-kiosk"
            element={(
              <ProtectedRoute requiredPermissions={[PERMISSIONS.ATTENDANCE.CHECK_IN, PERMISSIONS.ATTENDANCE.CHECK_OUT, PERMISSIONS.ATTENDANCE.MARK_FOR_OTHERS]}>
                <FeatureGate moduleKey="ATTENDANCE" title="Fingerprint Attendance">
                  <AttendanceKiosk />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="biometric-devices"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.ATTENDANCE.MANAGE_BIOMETRIC}>
                <FeatureGate moduleKey="ATTENDANCE" title="Gate Attendance Devices">
                  <BiometricDevicesDesk />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="monthly-reports"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.ATTENDANCE.READ}>
                <FeatureGate moduleKey="REPORTS" title="Reports & Employee Analytics">
                  <MonthlyTelemetryReport />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="tasks"
            element={(
              <ProtectedRoute>
                <FeatureGate moduleKey="TASKS" title="Task & Workspace">
                  <TaskWorkspaceDesk />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route path="communication" element={<ProtectedRoute><DirectChatDesk /></ProtectedRoute>} />
          <Route
            path="calendar"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.CALENDAR.READ}>
                <FeatureGate moduleKey="EVENTS" title="Company Events & Calendar">
                  <CalendarDashboard />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="assets"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.EMPLOYEE.UPDATE}>
                <AssetRegisterDesk />
              </ProtectedRoute>
            )}
          />
          <Route
            path="offboarding"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.EMPLOYEE.UPDATE}>
                <OffboardingManagementDesk />
              </ProtectedRoute>
            )}
          />
          <Route
            path="helpdesk"
            element={(
              <ProtectedRoute requiredPermission="helpdesk.read">
                <FeatureGate moduleKey="HELPDESK" title="Employee Helpdesk">
                  <CompanyHelpdeskDesk />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="my-helpdesk"
            element={(
              <ProtectedRoute>
                <FeatureGate moduleKey="HELPDESK" title="My Helpdesk">
                  <MyHelpdeskDesk />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="leaves"
            element={(
              <ProtectedRoute requiredPermissions={[PERMISSIONS.LEAVE.VIEW_TEAM, PERMISSIONS.LEAVE.READ]}>
                <FeatureGate moduleKey="LEAVES" title="Leave Management & Approvals">
                  <LeaveOperations />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="payroll"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.PAYROLL.READ}>
                <FeatureGate moduleKey="PAYROLL" title="Automated Payroll & Salary Holds">
                  <PayrollCompensation />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="salary-structures"
            element={(
              <ProtectedRoute checkAccess={(_user, _hasAny, hasPermission) => hasPermission(PERMISSIONS.PAYROLL.READ) && hasPermission(PERMISSIONS.EMPLOYEE.UPDATE)}>
                <SalaryConfigurationDesk />
              </ProtectedRoute>
            )}
          />
          <Route
            path="promotions"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.EMPLOYEE.UPDATE}>
                <PromotionWorkflowDesk />
              </ProtectedRoute>
            )}
          />
          <Route path="finance-overview" element={<Navigate to="/company-admin/finance" replace />} />
          <Route
            path="finance"
            element={(
              <ProtectedRoute requiredPermissions={[PERMISSIONS.FINANCE.VIEW_DASHBOARD, PERMISSIONS.FINANCE.VIEW_OWN, PERMISSIONS.FINANCE.CREATE_EXPENSE]}>
                <FeatureGate moduleKey="EXPENSES" title="Expense Claims & Settlements">
                  <FinanceOperationsDesk />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="tax"
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.PAYROLL.READ}>
                <FeatureGate moduleKey="PAYROLL" title="Income Tax & Presets">
                  <TaxWorkspaceDesk />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="loans"
            element={(
              <ProtectedRoute
                requiredPermissions={[PERMISSIONS.FINANCE.VIEW_DASHBOARD, PERMISSIONS.FINANCE.VIEW_OWN]}
              >
                <FeatureGate moduleKey="LOANS_ADVANCES" title="Loans & Salary Advances">
                  <LoanManagementDesk />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
          <Route
            path="subscription"
            element={(
              <ProtectedRoute allowedRoles={['COMPANY_ADMIN', 'ADMIN']}>
                <SubscriptionBilling />
              </ProtectedRoute>
            )}
          />
          <Route
            path="settings"
            element={(
              <ProtectedRoute
                allowedRoles={['COMPANY_ADMIN', 'ADMIN']}
                requiredPermission={PERMISSIONS.COMPANY.UPDATE}
              >
                <OrganizationSettings />
              </ProtectedRoute>
            )}
          />
        </Route>

        <Route
          path="/shift-incharge/dashboard"
          element={(
            <ProtectedRoute>
              <CompanyAdminShell />
            </ProtectedRoute>
          )}
        >
          <Route
            index
            element={(
              <ProtectedRoute requiredPermission={PERMISSIONS.ATTENDANCE.VIEW_TEAM}>
                <FeatureGate moduleKey="SHIFTS_ROSTER" title="Shift Incharge Desk">
                  <ShiftInchargeDashboard />
                </FeatureGate>
              </ProtectedRoute>
            )}
          />
        </Route>

        <Route
          path="/admin/*"
          element={(
            <Navigate
              to={user ? (getHome ? getHome() : resolveHomeRoute(user)) : '/login'}
              replace
            />
          )}
        />

        <Route
          path="/"
          element={
            isAuthenticated && user ? (
              <Navigate to={getHome ? getHome() : resolveHomeRoute(user)} replace />
            ) : (
              <Lazy><OpsDeckLandingPage /></Lazy>
            )
          }
        />

        <Route
          path="*"
          element={
            user
              ? <Navigate to={getHome ? getHome() : resolveHomeRoute(user)} replace />
              : <Lazy><NotFoundPage /></Lazy>
          }
        />
      </Routes>
    </>
  );
}
