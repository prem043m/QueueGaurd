import { Building2, Headset, ListOrdered, Shield, Ticket, User, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { Skeleton } from '@/components/common/Skeleton';
import {
  DraggableDashboardGrid,
  type DashboardWidgetConfig,
} from '@/components/tables/DraggableDashboardGrid';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/hooks/useAuth';
import { useOrganization } from '@/hooks/useOrganization';
import { ROUTES } from '@/lib/constants';
import { formatDateTime, formatRoleBadge } from '@/lib/format';
import { isOperator, isOrgAdmin } from '@/lib/permissions';

export function DashboardPage() {
  const { user } = useAuth();
  const {
    memberships,
    activeOrganization,
    activeMembership,
    activeRoles,
    isLoadingMemberships,
    membershipsError,
    refreshMemberships,
  } = useOrganization();

  if (isLoadingMemberships) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Welcome, {user?.displayName ?? 'User'}
        </h1>
        <p className="text-sm text-muted-foreground">
          QueueGuard Organization Portal — Milestone 1 Foundation
        </p>
      </div>

      {membershipsError ? (
        <ErrorAlert
          title="Unable to load organization memberships"
          message={membershipsError}
          onRetry={() => void refreshMemberships()}
        />
      ) : null}

      <DraggableDashboardGrid
        userId={user?.id ?? 'anon'}
        scope="org-dashboard"
        widgets={
          [
            {
              id: 'identity',
              title: 'Identity',
              render: () => (
                <Card className="h-full">
                  <CardHeader className="pb-2">
                    <CardDescription className="flex items-center gap-1.5">
                      <User className="h-4 w-4" />
                      Signed-in Identity
                    </CardDescription>
                    <CardTitle className="text-base">
                      {user?.displayName}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-1 text-sm text-muted-foreground">
                    <p>{user?.email}</p>
                    <p className="font-mono text-xs">User ID: {user?.id}</p>
                  </CardContent>
                </Card>
              ),
            },
            {
              id: 'active-org',
              title: 'Organization',
              render: () => (
                <Card className="h-full">
                  <CardHeader className="pb-2">
                    <CardDescription className="flex items-center gap-1.5">
                      <Building2 className="h-4 w-4" />
                      Active Organization
                    </CardDescription>
                    <CardTitle className="text-base">
                      {activeOrganization
                        ? activeOrganization.name
                        : 'None selected'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm text-muted-foreground">
                    {activeOrganization ? (
                      <>
                        <div className="flex items-center gap-2">
                          <span>{activeOrganization.organizationType}</span>
                          <Badge variant="success">
                            {activeOrganization.status}
                          </Badge>
                        </div>
                        <p className="text-xs">
                          Created {formatDateTime(activeOrganization.createdAt)}
                        </p>
                      </>
                    ) : (
                      <p>
                        {memberships.length > 0
                          ? 'Select an organization to unlock role-aware navigation.'
                          : 'Create or join an organization to begin.'}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ),
            },
            {
              id: 'org-roles',
              title: 'Roles',
              render: () => (
                <Card className="h-full">
                  <CardHeader className="pb-2">
                    <CardDescription className="flex items-center gap-1.5">
                      <Shield className="h-4 w-4" />
                      Organization Roles
                    </CardDescription>
                    <CardTitle className="text-base">
                      {activeMembership
                        ? activeMembership.status
                        : 'No active membership'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {activeRoles.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {activeRoles.map((role) => (
                          <Badge key={role} variant="outline">
                            {formatRoleBadge(role)}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Roles appear once an organization is selected.
                      </p>
                    )}
                  </CardContent>
                </Card>
              ),
            },
          ] satisfies DashboardWidgetConfig[]
        }
      />

      {!activeOrganization ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title="Select or create an organization"
          description="Organization-scoped workflows (queues, members, drives, interviews, and analytics) require an active organization selection."
          action={
            <Button asChild>
              <Link to={ROUTES.ORGANIZATIONS}>Go to Organizations</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          <h2 className="text-base font-semibold">Organization Portal</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {isOrgAdmin(activeRoles) ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Users className="h-4 w-4 text-primary" />
                    Members
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Add members by user ID and manage roles/status.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button asChild variant="outline" size="sm" className="w-full">
                    <Link to={ROUTES.MEMBERS}>Manage Members</Link>
                  </Button>
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <ListOrdered className="h-4 w-4 text-primary" />
                  Business Queues
                </CardTitle>
                <CardDescription className="text-xs">
                  View queue configurations, lifecycle, and live stats.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild variant="outline" size="sm" className="w-full">
                  <Link to={ROUTES.QUEUES}>Open Queues</Link>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Ticket className="h-4 w-4 text-primary" />
                  Queue Entries
                </CardTitle>
                <CardDescription className="text-xs">
                  Register entries, inspect positions, or cancel tokens.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild variant="outline" size="sm" className="w-full">
                  <Link to={ROUTES.QUEUE_ENTRIES}>View Entries</Link>
                </Button>
              </CardContent>
            </Card>

            {isOperator(activeRoles) ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Headset className="h-4 w-4 text-primary" />
                    Operator Console
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Call next, start/complete service, and manage tokens.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button asChild variant="outline" size="sm" className="w-full">
                    <Link to={ROUTES.OPERATOR_CONSOLE}>Launch Console</Link>
                  </Button>
                </CardContent>
              </Card>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
