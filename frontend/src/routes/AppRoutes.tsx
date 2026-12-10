import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthLayout } from '@/layouts/AuthLayout';
import { OrganizationLayout } from '@/layouts/OrganizationLayout';
import { ROUTES } from '@/lib/constants';
import { LoginPage } from '@/pages/auth/LoginPage';
import { RegisterPage } from '@/pages/auth/RegisterPage';
import { ApiCataloguePage } from '@/pages/admin/ApiCataloguePage';
import { AuditLogsPage } from '@/pages/admin/AuditLogsPage';
import { GlobalOrganizationsPage } from '@/pages/admin/GlobalOrganizationsPage';
import { GlobalUsersPage } from '@/pages/admin/GlobalUsersPage';
import { PlatformOverviewPage } from '@/pages/admin/PlatformOverviewPage';
import { RateLimitingPage } from '@/pages/admin/RateLimitingPage';
import { WorkersControlPage } from '@/pages/admin/WorkersControlPage';
import { ApplicationsPage } from '@/pages/drives/ApplicationsPage';
import { DrivesPage } from '@/pages/drives/DrivesPage';
import { AssignmentsPage } from '@/pages/interviews/AssignmentsPage';
import { EvaluationsPage } from '@/pages/interviews/EvaluationsPage';
import { InterviewRoundsPage } from '@/pages/interviews/InterviewRoundsPage';
import { MicroservicesPage } from '@/pages/monitoring/MicroservicesPage';
import { MonitoringPage } from '@/pages/monitoring/MonitoringPage';
import { AnalyticsPage } from '@/pages/organization/AnalyticsPage';
import { DashboardPage } from '@/pages/organization/DashboardPage';
import { MembersPage } from '@/pages/organization/MembersPage';
import { OperatorConsolePage } from '@/pages/organization/OperatorConsolePage';
import { OrganizationsPage } from '@/pages/organization/OrganizationsPage';
import { ProfilePage } from '@/pages/organization/ProfilePage';
import { QueueEntriesPage } from '@/pages/organization/QueueEntriesPage';
import { QueuesPage } from '@/pages/organization/QueuesPage';
import { UnauthorizedPage } from '@/pages/UnauthorizedPage';
import { PlatformAdminRoute } from '@/routes/PlatformAdminRoute';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { RoleRoute } from '@/routes/RoleRoute';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AuthLayout />}>
        <Route path={ROUTES.LOGIN} element={<LoginPage />} />
        <Route path={ROUTES.REGISTER} element={<RegisterPage />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route element={<OrganizationLayout />}>
          <Route path={ROUTES.DASHBOARD} element={<DashboardPage />} />
          <Route path={ROUTES.ORGANIZATIONS} element={<OrganizationsPage />} />
          <Route path={ROUTES.MONITORING} element={<MonitoringPage />} />
          <Route path={ROUTES.MICROSERVICES} element={<MicroservicesPage />} />
          <Route path={ROUTES.UNAUTHORIZED} element={<UnauthorizedPage />} />

          {/* M2 Organization Portal Core Routes (role-guarded UX) */}
          <Route element={<RoleRoute allowedRoles={['ORG_ADMIN']} />}>
            <Route path={ROUTES.MEMBERS} element={<MembersPage />} />
          </Route>

          <Route
            element={
              <RoleRoute
                allowedRoles={[
                  'ORG_ADMIN',
                  'QUEUE_MANAGER',
                  'INTERVIEWER',
                  'MEMBER',
                ]}
              />
            }
          >
            <Route path={ROUTES.QUEUES} element={<QueuesPage />} />
            <Route path={ROUTES.QUEUE_ENTRIES} element={<QueueEntriesPage />} />
          </Route>

          <Route
            element={
              <RoleRoute
                allowedRoles={['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER']}
              />
            }
          >
            <Route
              path={ROUTES.OPERATOR_CONSOLE}
              element={<OperatorConsolePage />}
            />
          </Route>

          {/* M3 Recruitment & Interview Workflows (role-guarded UX) */}
          <Route
            element={
              <RoleRoute
                allowedRoles={['ORG_ADMIN', 'QUEUE_MANAGER', 'MEMBER']}
              />
            }
          >
            <Route path={ROUTES.DRIVES} element={<DrivesPage />} />
            <Route path={ROUTES.APPLICATIONS} element={<ApplicationsPage />} />
          </Route>

          <Route
            element={
              <RoleRoute
                allowedRoles={[
                  'ORG_ADMIN',
                  'QUEUE_MANAGER',
                  'INTERVIEWER',
                  'MEMBER',
                ]}
              />
            }
          >
            <Route path={ROUTES.ROUNDS} element={<InterviewRoundsPage />} />
          </Route>

          <Route
            element={
              <RoleRoute
                allowedRoles={['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER']}
              />
            }
          >
            <Route path={ROUTES.ASSIGNMENTS} element={<AssignmentsPage />} />
            <Route path={ROUTES.EVALUATIONS} element={<EvaluationsPage />} />
          </Route>

          <Route
            element={<RoleRoute allowedRoles={['ORG_ADMIN', 'QUEUE_MANAGER']} />}
          >
            <Route path={ROUTES.ANALYTICS} element={<AnalyticsPage />} />
          </Route>

          <Route element={<RoleRoute allowedRoles={['MEMBER']} />}>
            <Route path={ROUTES.PROFILE} element={<ProfilePage />} />
          </Route>

          {/* M5 Platform Operations Console (PLATFORM_ADMIN only) */}
          <Route element={<PlatformAdminRoute />}>
            <Route
              path={ROUTES.ADMIN_OVERVIEW}
              element={<PlatformOverviewPage />}
            />
            <Route
              path={ROUTES.ADMIN_ORGANIZATIONS}
              element={<GlobalOrganizationsPage />}
            />
            <Route path={ROUTES.ADMIN_USERS} element={<GlobalUsersPage />} />
            <Route
              path={ROUTES.ADMIN_WORKERS}
              element={<WorkersControlPage />}
            />
            <Route
              path={ROUTES.ADMIN_RATE_LIMITING}
              element={<RateLimitingPage />}
            />
            <Route
              path={ROUTES.ADMIN_AUDIT_LOGS}
              element={<AuditLogsPage />}
            />
            <Route
              path={ROUTES.ADMIN_API_CATALOGUE}
              element={<ApiCataloguePage />}
            />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<Navigate to={ROUTES.DASHBOARD} replace />} />
    </Routes>
  );
}
