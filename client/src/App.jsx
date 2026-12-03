import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import ProtectedRoute from './components/ProtectedRoute';
import InactivityGuard from './components/InactivityGuard';
import RouteFallback from './components/RouteFallback';
import AppShell from './layouts/AppShell';
import SignIn from './pages/SignIn';
import DashboardHome from './pages/DashboardHome';
import SuccessPopup from './components/SuccessPopup';
import PwaUpdateBanner from './components/PwaUpdateBanner';
import { LEAVE_FEATURE_ENABLED } from './utils/permissions';
import './App.css';

const SignUp = lazy(() => import('./pages/SignUp'));
const ForgotUsername = lazy(() => import('./pages/ForgotUsername'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const AccountProfile = lazy(() => import('./pages/account/AccountProfile'));
const AccountDocuments = lazy(() => import('./pages/account/AccountDocuments'));
const AccountSecurity = lazy(() => import('./pages/account/AccountSecurity'));
const EmployeesPage = lazy(() => import('./pages/admin/EmployeesPage'));
const EmployeeExportPage = lazy(() => import('./pages/admin/EmployeeExportPage'));
const AttendanceExportPage = lazy(() => import('./pages/admin/AttendanceExportPage'));
const LockedAccountsPage = lazy(() => import('./pages/admin/LockedAccountsPage'));
const DeactivatedEmployeesPage = lazy(() => import('./pages/admin/DeactivatedEmployeesPage'));
const RolesPage = lazy(() => import('./pages/admin/RolesPage'));
const TeamsPage = lazy(() => import('./pages/admin/TeamsPage'));
const BranchesPage = lazy(() => import('./pages/admin/BranchesPage'));
const DesignationsPage = lazy(() => import('./pages/admin/DesignationsPage'));
const ShiftsPage = lazy(() => import('./pages/admin/ShiftsPage'));
const NotificationSettingsPage = lazy(() => import('./pages/admin/NotificationSettingsPage'));
const LoginLogs = lazy(() => import('./pages/LoginLogs'));
const EmployeeExportLogsPage = lazy(() => import('./pages/admin/EmployeeExportLogsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const TeamLeaderDashboard = lazy(() => import('./pages/team-leader/TeamLeaderDashboard'));
const MessagesInbox = lazy(() => import('./pages/account/MessagesInbox'));
const ComposeMessagePage = lazy(() => import('./pages/admin/ComposeMessagePage'));
const AttendancePage = lazy(() => import('./pages/attendance/AttendancePage'));
const AttendanceAdminPage = lazy(() => import('./pages/admin/AttendanceAdminPage'));
const AttendanceAdminRedirect = lazy(() => import('./pages/admin/AttendanceAdminRedirect'));
const LeaveRequestsPage = lazy(() => import('./pages/admin/LeaveRequestsPage'));
const SalesTargetsDashboard = lazy(() => import('./pages/sales/SalesTargetsDashboard'));
const SalesAgentDashboard = lazy(() => import('./pages/sales/SalesAgentDashboard'));
const SalesDailyTargetsPage = lazy(() => import('./pages/sales/SalesDailyTargetsPage'));
const PettyCashPage = lazy(() => import('./pages/petty-cash/PettyCashPage'));
const PettyCashOverviewPage = lazy(() => import('./pages/petty-cash/PettyCashOverviewPage'));
const HardwareLedgerPage = lazy(() => import('./pages/hardware-ledger/HardwareLedgerPage'));
const HardwareVendorPage = lazy(() => import('./pages/hardware-ledger/HardwareVendorPage'));
const OfficeMaintenancePage = lazy(() =>
  import('./pages/office-maintenance/OfficeMaintenancePage')
);

function App() {
  return (
    <BrowserRouter>
      <SuccessPopup />
      <PwaUpdateBanner />
      <InactivityGuard>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<SignIn />} />
            <Route path="/signup" element={<SignUp />} />
            <Route path="/forgot-username" element={<ForgotUsername />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />

            <Route
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route path="/dashboard" element={<DashboardHome />} />
              <Route path="/attendance" element={<AttendancePage />} />
              <Route path="/team-leader" element={<TeamLeaderDashboard />} />
              <Route path="/sales-targets" element={<SalesTargetsDashboard />} />
              <Route path="/sales-targets/:agentId" element={<SalesDailyTargetsPage />} />
              <Route path="/petty-cash" element={<PettyCashPage />} />
              <Route path="/hardware-ledger" element={<HardwareLedgerPage />} />
              <Route path="/hardware-ledger/:vendorId" element={<HardwareVendorPage />} />
              <Route path="/office-maintenance" element={<OfficeMaintenancePage />} />
              <Route
                path="/office-maintenance/item/:placeRef"
                element={<OfficeMaintenancePage />}
              />
              <Route
                path="/office-maintenance/person/:personRef"
                element={<OfficeMaintenancePage />}
              />
              <Route
                path="/office-maintenance/:legacyId"
                element={<OfficeMaintenancePage />}
              />
              <Route path="/my-target" element={<Navigate to="/account/my-target" replace />} />
              <Route path="/account" element={<AccountProfile />} />
              <Route path="/account/my-target" element={<SalesAgentDashboard />} />
              <Route path="/account/my-target/days" element={<SalesDailyTargetsPage agentView />} />
              <Route path="/account/documents" element={<AccountDocuments />} />
              <Route path="/account/messages" element={<MessagesInbox />} />
              <Route path="/account/security" element={<AccountSecurity />} />
              <Route path="/admin" element={<Navigate to="/admin/employees" replace />} />
              <Route path="/admin/employees" element={<EmployeesPage />} />
              <Route path="/admin/employees/export" element={<EmployeeExportPage />} />
              <Route path="/admin/attendance" element={<AttendanceAdminRedirect />} />
              <Route path="/admin/attendance/onsite" element={<AttendanceAdminPage mode="onsite" />} />
              <Route path="/admin/attendance/remote" element={<AttendanceAdminPage mode="remote" />} />
              <Route
                path="/admin/attendance/face-checks"
                element={<Navigate to="/dashboard" replace />}
              />
              <Route path="/admin/attendance/export" element={<AttendanceExportPage />} />
              <Route
                path="/admin/leave-requests"
                element={
                  LEAVE_FEATURE_ENABLED ? (
                    <LeaveRequestsPage />
                  ) : (
                    <Navigate to="/dashboard" replace />
                  )
                }
              />
              <Route path="/admin/attendance/biometric" element={<Navigate to="/admin/attendance/onsite" replace />} />
              <Route path="/admin/messages" element={<ComposeMessagePage />} />
              <Route path="/admin/locked" element={<LockedAccountsPage />} />
              <Route path="/admin/deactivated" element={<DeactivatedEmployeesPage />} />
              <Route path="/admin/roles" element={<RolesPage />} />
              <Route path="/admin/petty-cash" element={<PettyCashOverviewPage />} />
              <Route
                path="/admin/petty-cash/person/:holderRef"
                element={<PettyCashOverviewPage />}
              />
              <Route
                path="/admin/petty-cash/:legacyId"
                element={<PettyCashOverviewPage />}
              />
              <Route path="/admin/office-maintenance" element={<OfficeMaintenancePage />} />
              <Route
                path="/admin/office-maintenance/item/:placeRef"
                element={<OfficeMaintenancePage />}
              />
              <Route
                path="/admin/office-maintenance/person/:personRef"
                element={<OfficeMaintenancePage />}
              />
              <Route
                path="/admin/office-maintenance/:legacyId"
                element={<OfficeMaintenancePage />}
              />
              <Route path="/admin/teams" element={<TeamsPage />} />
              <Route path="/admin/designations" element={<DesignationsPage />} />
              <Route path="/admin/branches" element={<BranchesPage />} />
              <Route path="/admin/shifts" element={<ShiftsPage />} />
              <Route path="/admin/notifications" element={<NotificationSettingsPage />} />
              <Route path="/admin/login-logs" element={<LoginLogs />} />
              <Route path="/admin/export-logs" element={<EmployeeExportLogsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </InactivityGuard>
    </BrowserRouter>
  );
}

export default App;
