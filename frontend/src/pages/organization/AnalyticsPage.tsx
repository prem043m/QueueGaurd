import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { analyticsApi } from '@/api/analytics';
import { ApiError } from '@/api/client';
import { drivesApi } from '@/api/drives';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { Skeleton } from '@/components/common/Skeleton';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useOrganization } from '@/hooks/useOrganization';

function toIsoOrUndefined(localDate: string): string | undefined {
  if (!localDate) return undefined;
  const d = new Date(localDate);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export function AnalyticsPage() {
  const { selectedOrganizationId, activeOrganization } = useOrganization();
  const [fromLocal, setFromLocal] = useState('');
  const [toLocal, setToLocal] = useState('');
  const [selectedDriveId, setSelectedDriveId] = useState<number | null>(null);

  const fromIso = toIsoOrUndefined(fromLocal);
  const toIso = toIsoOrUndefined(toLocal);

  const drivesQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'drives', 'ALL'],
    queryFn: () => drivesApi.listDrives(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null,
  });

  const drives = drivesQuery.data ?? [];
  const activeDriveId = useMemo(() => {
    if (selectedDriveId && drives.some((d) => d.id === selectedDriveId)) {
      return selectedDriveId;
    }
    return drives[0]?.id ?? null;
  }, [selectedDriveId, drives]);

  const overviewQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'analytics',
      'overview',
      fromIso,
      toIso,
    ],
    queryFn: () =>
      analyticsApi.overview(selectedOrganizationId!, {
        from: fromIso,
        to: toIso,
      }),
    enabled: selectedOrganizationId !== null,
  });

  const departmentsQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'analytics',
      'departments',
      fromIso,
      toIso,
    ],
    queryFn: () =>
      analyticsApi.departments(selectedOrganizationId!, {
        from: fromIso,
        to: toIso,
      }),
    enabled: selectedOrganizationId !== null,
  });

  const workloadQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'analytics',
      'workload',
      activeDriveId,
    ],
    queryFn: () =>
      analyticsApi.interviewerWorkload(selectedOrganizationId!, {
        driveId: activeDriveId ?? undefined,
      }),
    enabled: selectedOrganizationId !== null,
  });

  const driveSummaryQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'analytics',
      'drive-summary',
      activeDriveId,
    ],
    queryFn: () =>
      analyticsApi.driveSummary(selectedOrganizationId!, activeDriveId!),
    enabled: selectedOrganizationId !== null && activeDriveId !== null,
  });

  const funnelQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'analytics',
      'funnel',
      activeDriveId,
      fromIso,
      toIso,
    ],
    queryFn: () =>
      analyticsApi.applicationFunnel(selectedOrganizationId!, activeDriveId!, {
        from: fromIso,
        to: toIso,
      }),
    enabled: selectedOrganizationId !== null && activeDriveId !== null,
  });

  const progressionQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'analytics',
      'progression',
      activeDriveId,
      fromIso,
      toIso,
    ],
    queryFn: () =>
      analyticsApi.roundProgression(selectedOrganizationId!, activeDriveId!, {
        from: fromIso,
        to: toIso,
      }),
    enabled: selectedOrganizationId !== null && activeDriveId !== null,
  });

  if (selectedOrganizationId === null) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization first to view QMS organization analytics."
      />
    );
  }

  const overview = overviewQuery.data;
  const departments = departmentsQuery.data ?? [];
  const workload = workloadQuery.data?.interviewers ?? [];
  const funnelStages = funnelQuery.data?.stages ?? [];
  const progressionRounds = progressionQuery.data?.rounds ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Organization Analytics
        </h1>
        <p className="text-sm text-muted-foreground">
          QMS recruitment &amp; queue analytics scoped to{' '}
          <span className="font-medium text-foreground">
            {activeOrganization?.name ??
              `Organization #${selectedOrganizationId}`}
          </span>{' '}
          (organization-level QMS data, not platform-wide metrics).
        </p>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-4 items-end">
          <div className="space-y-1">
            <Label htmlFor="an-from">From (optional)</Label>
            <Input
              id="an-from"
              type="datetime-local"
              value={fromLocal}
              onChange={(e) => setFromLocal(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="an-to">To (optional)</Label>
            <Input
              id="an-to"
              type="datetime-local"
              value={toLocal}
              onChange={(e) => setToLocal(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="an-drive">Placement Drive</Label>
            <select
              id="an-drive"
              value={activeDriveId ?? ''}
              onChange={(e) => setSelectedDriveId(Number(e.target.value))}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {drives.length === 0 ? (
                <option value="">No drives</option>
              ) : (
                drives.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))
              )}
            </select>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setFromLocal('');
              setToLocal('');
            }}
          >
            Clear Dates
          </Button>
        </CardContent>
      </Card>

      {overviewQuery.error ? (
        <ErrorAlert
          title="Could not load organization analytics"
          message={
            overviewQuery.error instanceof ApiError
              ? overviewQuery.error.message
              : 'Failed to load analytics'
          }
          onRetry={() => void overviewQuery.refetch()}
        />
      ) : null}

      {/* Overview KPIs */}
      {overviewQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : overview ? (
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Drives', value: overview.totalPlacementDrives },
            { label: 'Applications', value: overview.totalCandidateApplications },
            { label: 'Profiles', value: overview.totalCandidateProfiles },
            { label: 'Rounds', value: overview.totalInterviewRounds },
            { label: 'Evaluations', value: overview.totalInterviewEvaluations },
            { label: 'Queue Entries', value: overview.totalQueueEntries },
          ].map((kpi) => (
            <Card key={kpi.label}>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">
                  {kpi.label}
                </CardDescription>
                <CardTitle className="text-2xl">{kpi.value}</CardTitle>
              </CardHeader>
            </Card>
          ))}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Application Funnel */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Application Funnel</CardTitle>
            <CardDescription>
              {driveSummaryQuery.data
                ? `${driveSummaryQuery.data.driveName} — Capacity ${driveSummaryQuery.data.capacity.reservedAcceptedApplications}/${driveSummaryQuery.data.capacity.registrationCapacity} (${Math.round(driveSummaryQuery.data.capacity.utilization * 100)}%)`
                : 'Select a drive to view funnel conversion'}
            </CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {funnelQuery.isLoading ? (
              <Skeleton className="h-full w-full" />
            ) : funnelStages.length === 0 ? (
              <EmptyState
                icon={<BarChart3 className="h-5 w-5" />}
                title="No funnel data"
                description="No application funnel stages recorded for this drive and window."
              />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={funnelStages}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="stageName" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" name="Candidates" fill="#2563eb" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Round Progression */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Round Progression</CardTitle>
            <CardDescription>
              Candidate outcomes per interview round for the selected drive.
            </CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {progressionQuery.isLoading ? (
              <Skeleton className="h-full w-full" />
            ) : progressionRounds.length === 0 ? (
              <EmptyState
                icon={<BarChart3 className="h-5 w-5" />}
                title="No round progression data"
                description="No interview rounds recorded for this drive and window."
              />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={progressionRounds}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="roundName" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Legend />
                  <Bar
                    dataKey="registeredCandidates"
                    name="Registered"
                    fill="#64748b"
                  />
                  <Bar
                    dataKey="qualifiedCandidates"
                    name="Qualified"
                    fill="#10b981"
                  />
                  <Bar
                    dataKey="selectedCandidates"
                    name="Selected"
                    fill="#2563eb"
                  />
                  <Bar
                    dataKey="disqualifiedCandidates"
                    name="Disqualified"
                    fill="#ef4444"
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Department Analytics */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Department Breakdown</CardTitle>
          <CardDescription>
            Candidate and application outcomes grouped by department.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {departmentsQuery.isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : departments.length === 0 ? (
            <EmptyState
              title="No department analytics"
              description="No candidate department records found for the selected window."
            />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={departments}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="department" tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Legend />
                  <Bar
                    dataKey="totalCandidates"
                    name="Candidates"
                    fill="#64748b"
                  />
                  <Bar
                    dataKey="totalApplications"
                    name="Applications"
                    fill="#2563eb"
                  />
                  <Bar dataKey="qualified" name="Qualified" fill="#10b981" />
                  <Bar dataKey="selected" name="Selected" fill="#8b5cf6" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Interviewer Workload */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Interviewer Workload</CardTitle>
          <CardDescription>
            Active assignments, candidate counts, and evaluation completion
            rates.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {workloadQuery.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : workload.length === 0 ? (
            <EmptyState
              title="No interviewer workload data"
              description="No interviewer assignments found for the selected filter."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Interviewer ID</th>
                    <th className="px-4 py-2.5">Active Assignments</th>
                    <th className="px-4 py-2.5">Assigned Candidates</th>
                    <th className="px-4 py-2.5">Completed Evals</th>
                    <th className="px-4 py-2.5">Pending Evals</th>
                    <th className="px-4 py-2.5">Completion Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {workload.map((row) => (
                    <tr key={row.interviewerUserId}>
                      <td className="px-4 py-2.5 font-mono">
                        #{row.interviewerUserId}
                      </td>
                      <td className="px-4 py-2.5">
                        {row.activeAssignmentCount}
                      </td>
                      <td className="px-4 py-2.5">
                        {row.assignedCandidateCount}
                      </td>
                      <td className="px-4 py-2.5">
                        {row.completedEvaluationCount}
                      </td>
                      <td className="px-4 py-2.5">
                        {row.pendingEvaluationCount}
                      </td>
                      <td className="px-4 py-2.5 font-medium">
                        {Math.round(row.completionRate * 100)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
