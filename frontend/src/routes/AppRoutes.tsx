import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthLayout } from '@/layouts/AuthLayout';
import { OrganizationLayout } from '@/layouts/OrganizationLayout';
import { ROUTES } from '@/lib/constants';
import { LoginPage } from '@/pages/auth/LoginPage';
import { RegisterPage } from '@/pages/auth/RegisterPage';
import { DashboardPage } from '@/pages/organization/DashboardPage';
import { MembersPage } from '@/pages/organization/MembersPage';
import { OperatorConsolePage } from '@/pages/organization/OperatorConsolePage';
import { OrganizationsPage } from '@/pages/organization/OrganizationsPage';
import { QueueEntriesPage } from '@/pages/organization/QueueEntriesPage';
import { QueuesPage } from '@/pages/organization/QueuesPage';
import { UpcomingPage } from '@/pages/organization/UpcomingPage';
import { UnauthorizedPage } from '@/pages/UnauthorizedPage';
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

          {/* M3 Upcoming Routes (role-guarded UX) */}
          <Route
            element={
              <RoleRoute
                allowedRoles={['ORG_ADMIN', 'QUEUE_MANAGER', 'MEMBER']}
              />
            }
          >
            <Route
              path={ROUTES.DRIVES}
              element={
                <UpcomingPage
                  title="Placement Drives"
                  milestone="M3"
                  description="Placement drive creation, capacity management, and lifecycle transitions will be implemented in Milestone 3."
                />
              }
            />
            <Route
              path={ROUTES.APPLICATIONS}
              element={
                <UpcomingPage
                  title="Applications"
                  milestone="M3"
                  description="Candidate drive applications, eligibility checks, and acceptance/withdrawal workflows will be implemented in Milestone 3."
                />
              }
            />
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
            <Route
              path={ROUTES.ROUNDS}
              element={
                <UpcomingPage
                  title="Interview Rounds"
                  milestone="M3"
                  description="Interview round scheduling, status transitions, and candidate round progression will be implemented in Milestone 3."
                />
              }
            />
          </Route>

          <Route
            element={
              <RoleRoute
                allowedRoles={['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER']}
              />
            }
          >
            <Route
              path={ROUTES.ASSIGNMENTS}
              element={
                <UpcomingPage
                  title="Interviewer Assignments"
                  milestone="M3"
                  description="Panel assignments and personal interviewer assignment views will be implemented in Milestone 3."
                />
              }
            />
            <Route
              path={ROUTES.EVALUATIONS}
              element={
                <UpcomingPage
                  title="Evaluations"
                  milestone="M3"
                  description="Candidate round evaluations and scoring rubrics will be implemented in Milestone 3."
                />
              }
            />
          </Route>

          <Route
            element={<RoleRoute allowedRoles={['ORG_ADMIN', 'QUEUE_MANAGER']} />}
          >
            <Route
              path={ROUTES.ANALYTICS}
              element={
                <UpcomingPage
                  title="Organization Analytics"
                  milestone="M3"
                  description="QMS organization overview, funnel, department, workload, and round progression charts will be implemented in Milestone 3."
                />
              }
            />
          </Route>

          <Route element={<RoleRoute allowedRoles={['MEMBER']} />}>
            <Route
              path={ROUTES.PROFILE}
              element={
                <UpcomingPage
                  title="My Candidate Profile"
                  milestone="M3"
                  description="Candidate profile creation and management will be implemented in Milestone 3."
                />
              }
            />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<Navigate to={ROUTES.DASHBOARD} replace />} />
    </Routes>
  );
}
