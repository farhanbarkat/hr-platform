import { Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { TopBar } from '@repo/ui';
import { useAuth, resolveHomeRoute } from './context/AuthContext.jsx';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import ImpersonationBanner from './components/ImpersonationBanner.jsx';
import NotificationCenter from './components/NotificationCenter.jsx';
import AppRouteSeo from './components/seo/AppRouteSeo.jsx';
import { PERMISSIONS } from './config/permissions.js';

import LoginScreen from './features/auth/LoginScreen.jsx';
import AcceptInvite from './features/auth/AcceptInvite.jsx';
import PasswordRecoveryScreen from './features/auth/PasswordRecoveryScreen.jsx';
import ComponentShowcase from './pages/ComponentShowcase.jsx';
import OpsDeckLandingPage from './pages/OpsDeckLandingPage.jsx';
import PrivacyPolicyPage from './pages/PrivacyPolicyPage.jsx';
import DeleteAccountPage from './pages/DeleteAccountPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

// Super Admin Layout & Views
import SuperAdminLayout from './features/superAdmin/SuperAdminLayout.jsx';
import PlatformTelemetry from './features/superAdmin/PlatformTelemetry.jsx';
import TenantManagement from './features/superAdmin/TenantManagement.jsx';
import PlansTiers from './features/superAdmin/PlansTiers.jsx';
import BillingInvoices from './features/superAdmin/BillingInvoices.jsx';
import AuditLogs from './features/superAdmin/AuditLogs.jsx';
import SupportDesk from './features/superAdmin/SupportDesk.jsx';
import SystemSettings from './features/superAdmin/SystemSettings.jsx';

// Company Admin Layout & Views
import AppSidebar from './components/AppSidebar.jsx';
import ExecutiveOverview from './features/admin/ExecutiveOverview.jsx';
import WorkforceDirectory from './features/admin/WorkforceDirectory.jsx';
import DepartmentsShifts from './features/admin/DepartmentsShifts.jsx';
import LeaveOperations from './features/admin/LeaveOperations.jsx';
import AttendanceTracking from './features/admin/TimeAttendance.jsx';
import PayrollCompensation from './features/admin/PayrollCompensation.jsx';
import SalaryConfigurationDesk from './features/admin/SalaryConfigurationDesk.jsx';
import PromotionWorkflowDesk from './features/admin/PromotionWorkflowDesk.jsx';
import OrganizationSettings from './features/admin/OrganizationSettings.jsx';
import RoleCapabilityManager from './features/admin/RoleCapabilityManager.jsx';
import EmployeeDashboard from './features/ess/EmployeeDashboard.jsx';
import ShiftInchargeDashboard from './features/shifts/ShiftInchargeDashboard.jsx';
import DirectChatDesk from './features/communication/DirectChatDesk.jsx';
import CalendarDashboard from './features/calendar/CalendarDashboardV2.jsx';
import OffboardingManagementDesk from './features/offboarding/OffboardingManagementDesk.jsx';
import CompanyHelpdeskDesk from './features/helpdesk/CompanyHelpdeskDesk.jsx'; // ✅ Company Helpdesk imported
import { FinanceOperationsDesk } from './features/financeDashboard/index.js';
import { LoanManagementDesk } from './features/loans/index.js';
import { TaskWorkspaceDesk } from './features/tasks/index.js';
import { TaxWorkspaceDesk } from './features/tax/index.js';
import { TeamHubDesk } from './features/teams/index.js';
import MonthlyTelemetryReport from './features/admin/MonthlyTelemetryReport.jsx';
import SubscriptionBilling from './features/admin/SubscriptionBilling.jsx';
import FeatureGate from './components/FeatureGate.jsx';
import RegisterCompanyPage from './features/auth/RegisterCompanyPage.jsx';
import OnboardingWizard from './features/onboarding/OnboardingWizard.jsx';
import CompleteProfile from './features/onboarding/CompleteProfile.jsx';
import ChangePassword from './features/auth/ChangePassword.jsx';

// Public Route Guard
function PublicOnlyRoute({ children }) {
  const {
    user,
    isAuthenticated,
    loading,
    resolveHomeRoute: getHome,
  } = useAuth();

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#FAFAFA] font-mono text-xs text-[#0070F3]">
        Verifying platform session...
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

// Company Admin Shell Layout
function CompanyAdminShell() {
  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] md:flex-row">
      <AppSidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <ImpersonationBanner />
        <TopBar
          searchPlaceholder="Search workspace records..."
          showNotifications={false}
          actions={<NotificationCenter />}
        />
        <main className="flex-1 overflow-y-auto p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function EmployeeShell() {
  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] md:flex-row">
      <AppSidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <ImpersonationBanner />
        <TopBar
          searchPlaceholder="Search workspace records..."
          showNotifications={false}
          actions={<NotificationCenter />}
        />
        <main className="flex-1 overflow-y-auto p-6 lg:p-8">
          <EmployeeDashboard />
        </main>
      </div>
    </div>
  );
}

function HelpdeskShell() {
  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] md:flex-row">
      <AppSidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <ImpersonationBanner />
        <TopBar
          searchPlaceholder="Search support tickets..."
          showNotifications={false}
          actions={<NotificationCenter />}
        />
        <main className="flex-1 overflow-y-auto p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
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
      <div className="flex h-screen w-screen items-center justify-center bg-[#FAFAFA] font-mono text-xs text-[#0070F3]">
        Loading application enclave...
      </div>
    );
  }

  return (
    <>
      <AppRouteSeo />
      <Routes>
      {/* 1. Public Authentication Route */}
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <LoginScreen />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/signup"
        element={
          <PublicOnlyRoute>
            <RegisterCompanyPage />
          </PublicOnlyRoute>
        }
      />
      <Route
        path="/onboarding"
        element={
          <ProtectedRoute allowedRoles={['COMPANY_ADMIN', 'ADMIN']}>
            <OnboardingWizard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/complete-profile"
        element={
          <ProtectedRoute>
            <CompleteProfile />
          </ProtectedRoute>
        }
      />
      <Route
        path="/change-password"
        element={
          <ProtectedRoute>
            <ChangePassword />
          </ProtectedRoute>
        }
      />
      <Route path="/accept-invite" element={<AcceptInvite />} />
      <Route path="/forgot-password" element={<PasswordRecoveryScreen mode="request" />} />
      <Route path="/reset-password" element={<PasswordRecoveryScreen mode="reset" />} />
      <Route path="/privacy" element={<PrivacyPolicyPage />} />
      <Route path="/delete-account" element={<DeleteAccountPage />} />

      <Route path="/dev/components" element={<ComponentShowcase />} />

      {/* ESS Dashboard */}
      <Route
        path="/employee/dashboard"
        element={
          <ProtectedRoute>
            <EmployeeShell />
          </ProtectedRoute>
        }
      />

      <Route
        path="/helpdesk"
        element={
          <ProtectedRoute allowedRoles={['HELPDESK', 'COMPANY_ADMIN', 'HR']}>
            <HelpdeskShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<CompanyHelpdeskDesk />} />
        <Route path="calendar" element={<CalendarDashboard />} />
      </Route>

      {/* 2. Super Admin Protected Routes */}
      <Route
        path="/super-admin"
        element={
          <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
            <SuperAdminLayout />
          </ProtectedRoute>
        }
      >
        <Route
          index
          element={<Navigate to="/super-admin/telemetry" replace />}
        />
        <Route path="telemetry" element={<PlatformTelemetry />} />
        <Route path="tenants" element={<TenantManagement />} />
        <Route path="plans" element={<PlansTiers />} />
        <Route path="billing" element={<BillingInvoices />} />
        <Route path="audit" element={<AuditLogs />} />
        <Route path="support" element={<SupportDesk />} />
        <Route path="settings" element={<SystemSettings />} />
      </Route>

      {/* 3. Company Admin Protected Routes (Dynamic SaaS Capability Gates) */}
      <Route
        path="/company-admin"
        element={
          <ProtectedRoute
            checkAccess={(authUser, hasAnyPerm) => {
              const role = String(authUser.role || '').toUpperCase();
              if (role === 'HELPDESK') return false;
              if (
                [
                  'COMPANY_ADMIN',
                  'ADMIN',
                  'SUPER_ADMIN',
                  'HR',
                  'MANAGER',
                ].includes(role) ||
                authUser.isCompanyOwner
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
                'payroll.read',
                'payroll.run',
                'company.configure',
                'finance.view_dashboard',
                'settings.read',
                'task.read',
                'tasks.read',
                'tasks.create',
                'tasks.update_status',
                'loan.read',
              ]);
            }}
          >
            <CompanyAdminShell />
          </ProtectedRoute>
        }
      >
        {/* Default Overview Landing */}
        <Route
          index
          element={<Navigate to="/company-admin/overview" replace />}
        />
        <Route
          path="overview"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.EMPLOYEE.READ}>
              <ExecutiveOverview />
            </ProtectedRoute>
          }
        />

        {/* Workforce Directory */}
        <Route
          path="employees"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.EMPLOYEE.READ}>
              <WorkforceDirectory />
            </ProtectedRoute>
          }
        />

        {/* Team & Squad Operations */}
        <Route
          path="teams"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.EMPLOYEE.READ}>
              <TeamHubDesk />
            </ProtectedRoute>
          }
        />

        {/* Roles & Delegation */}
        <Route
          path="roles-capabilities"
          element={
            <ProtectedRoute
              allowedRoles={['COMPANY_ADMIN', 'SUPER_ADMIN']}
              requiredPermissions={[PERMISSIONS.COMPANY.CONFIGURE]}
            >
              <RoleCapabilityManager />
            </ProtectedRoute>
          }
        />

        {/* Departments & Shifts */}
        <Route
          path="departments"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.DEPARTMENT.READ}>
              <FeatureGate moduleKey="SHIFTS_ROSTER" title="Shift & Roster Management"><DepartmentsShifts /></FeatureGate>
            </ProtectedRoute>
          }
        />

        {/* Shift Incharge Live Floor Monitoring */}
        <Route
          path="shift-incharge"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.ATTENDANCE.VIEW_TEAM}>
              <ShiftInchargeDashboard />
            </ProtectedRoute>
          }
        />

        {/* Attendance Tracking */}
        <Route
          path="attendance"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.ATTENDANCE.READ}>
              <FeatureGate moduleKey="ATTENDANCE" title="Daily Attendance & Geofencing"><AttendanceTracking /></FeatureGate>
            </ProtectedRoute>
          }
        />
        <Route
          path="monthly-reports"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.ATTENDANCE.READ}>
              <FeatureGate moduleKey="REPORTS" title="Reports & Employee Analytics"><MonthlyTelemetryReport /></FeatureGate>
            </ProtectedRoute>
          }
        />

        {/* Task & Operations Workspace */}
        <Route
          path="tasks"
          element={
            <ProtectedRoute>
              <FeatureGate moduleKey="TASKS" title="Task & Workspace"><TaskWorkspaceDesk /></FeatureGate>
            </ProtectedRoute>
          }
        />

        {/* Direct Chat Desk Integration */}
        <Route
          path="communication"
          element={
            <ProtectedRoute>
              <DirectChatDesk />
            </ProtectedRoute>
          }
        />

        {/* Calendar & Events Dashboard Route */}
        <Route
          path="calendar"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.CALENDAR.READ}>
              <FeatureGate moduleKey="EVENTS" title="Company Events & Calendar"><CalendarDashboard /></FeatureGate>
            </ProtectedRoute>
          }
        />

        {/* Offboarding & Exit Operations Route */}
        <Route
          path="offboarding"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.EMPLOYEE.UPDATE}>
              <OffboardingManagementDesk />
            </ProtectedRoute>
          }
        />

        {/* ✅ Company Helpdesk & Triage Route */}
        <Route
          path="helpdesk"
          element={
            <ProtectedRoute requiredPermission="helpdesk.read">
              <FeatureGate moduleKey="HELPDESK" title="Employee Helpdesk"><CompanyHelpdeskDesk /></FeatureGate>
            </ProtectedRoute>
          }
        />

        {/* Leave Operations */}
        <Route
          path="leaves"
          element={
            <ProtectedRoute
              requiredPermissions={[
                PERMISSIONS.LEAVE.VIEW_TEAM,
                PERMISSIONS.LEAVE.READ,
              ]}
            >
              <FeatureGate moduleKey="LEAVES" title="Leave Management & Approvals"><LeaveOperations /></FeatureGate>
            </ProtectedRoute>
          }
        />

        {/* Payroll & Compensation */}
        <Route
          path="payroll"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.PAYROLL.READ}>
              <FeatureGate moduleKey="PAYROLL" title="Automated Payroll & Salary Holds"><PayrollCompensation /></FeatureGate>
            </ProtectedRoute>
          }
        />

        <Route
          path="salary-structures"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.PAYROLL.READ}>
              <SalaryConfigurationDesk />
            </ProtectedRoute>
          }
        />

        <Route
          path="promotions"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.EMPLOYEE.READ}>
              <PromotionWorkflowDesk />
            </ProtectedRoute>
          }
        />

        <Route
          path="finance-overview"
          element={<Navigate to="/company-admin/finance" replace />}
        />

        {/* Employee expense claims and reimbursements */}
        <Route
          path="finance"
          element={
            <ProtectedRoute
              requiredPermission={PERMISSIONS.FINANCE.VIEW_DASHBOARD}
            >
              <FeatureGate moduleKey="EXPENSES" title="Expense Claims & Settlements"><FinanceOperationsDesk /></FeatureGate>
            </ProtectedRoute>
          }
        />

        {/* Statutory Income Tax & Presets */}
        <Route
          path="tax"
          element={
            <ProtectedRoute requiredPermission={PERMISSIONS.PAYROLL.READ}>
              <TaxWorkspaceDesk />
            </ProtectedRoute>
          }
        />

        {/* Loan & Advances Management Desk */}
        <Route
          path="loans"
          element={
            <ProtectedRoute
              requiredPermissions={[
                PERMISSIONS.FINANCE.VIEW_DASHBOARD,
                PERMISSIONS.FINANCE.VIEW_OWN,
              ]}
            >
              <FeatureGate moduleKey="LOANS_ADVANCES" title="Loans & Salary Advances"><LoanManagementDesk /></FeatureGate>
            </ProtectedRoute>
          }
        />

        {/* Organization Settings */}
        <Route
          path="subscription"
          element={
            <ProtectedRoute allowedRoles={['COMPANY_ADMIN', 'ADMIN']}>
              <SubscriptionBilling />
            </ProtectedRoute>
          }
        />
        <Route
          path="settings"
          element={
            <ProtectedRoute
              allowedRoles={['COMPANY_ADMIN', 'ADMIN']}
              requiredPermission={PERMISSIONS.COMPANY.UPDATE}
            >
              <OrganizationSettings />
            </ProtectedRoute>
          }
        />
      </Route>

      {/* 4. Global Alias for Shift Incharge Dashboard */}
      <Route
        path="/shift-incharge/dashboard"
        element={
          <ProtectedRoute>
            <CompanyAdminShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<ShiftInchargeDashboard />} />
      </Route>

      {/* 5. Backward Compatibility Aliases for '/admin/*' */}
      <Route
        path="/admin/*"
        element={
          <Navigate
            to={
              user ? (getHome ? getHome() : resolveHomeRoute(user)) : '/login'
            }
            replace
          />
        }
      />

      {/* 6. Root Entry Point */}
      <Route
        path="/"
        element={
          isAuthenticated && user ? (
            <Navigate
              to={getHome ? getHome() : resolveHomeRoute(user)}
              replace
            />
          ) : (
            <OpsDeckLandingPage />
          )
        }
      />

      {/* 7. Catch-All — unknown client routes (nginx also returns HTTP 404 for cold loads) */}
      <Route
        path="*"
        element={
          user
            ? <Navigate to={getHome ? getHome() : resolveHomeRoute(user)} replace />
            : <NotFoundPage />
        }
      />
      </Routes>
    </>
  );
}