import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, UserCheck, UserPlus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { drivesApi } from '@/api/drives';
import { interviewsApi } from '@/api/interviews';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { Skeleton } from '@/components/common/Skeleton';
import { Badge } from '@/components/ui/badge';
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
import { useToast } from '@/context/ToastContext';
import { useOrganization } from '@/hooks/useOrganization';
import { formatDateTime } from '@/lib/format';
import { isDriveOrQueueManager, isInterviewer } from '@/lib/permissions';
import type {
  InterviewerAssignmentStatus,
  InterviewerAssignmentView,
} from '@/types/phase3';

const assignSchema = z.object({
  interviewerUserId: z.coerce
    .number({ invalid_type_error: 'Enter a valid numeric user ID' })
    .int()
    .positive('User ID must be positive'),
  panelName: z.string().trim().max(255).optional(),
  servicePoint: z.string().trim().max(100).optional(),
});

type AssignForm = z.infer<typeof assignSchema>;

const ASSIGNMENT_STATUSES: InterviewerAssignmentStatus[] = [
  'ASSIGNED',
  'ACTIVE',
  'RELEASED',
];

export function AssignmentsPage() {
  const { selectedOrganizationId, activeRoles } = useOrganization();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const canManage = isDriveOrQueueManager(activeRoles);
  const showMyAssignments = isInterviewer(activeRoles);

  const [selectedDriveId, setSelectedDriveId] = useState<number | null>(null);
  const [selectedRoundId, setSelectedRoundId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusConfirm, setStatusConfirm] = useState<{
    assignment: InterviewerAssignmentView;
    status: InterviewerAssignmentStatus;
  } | null>(null);

  const myAssignmentsQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'assignments', 'me'],
    queryFn: () => interviewsApi.listMyAssignments(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null && showMyAssignments,
  });

  const drivesQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'drives', 'ALL'],
    queryFn: () => drivesApi.listDrives(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null && canManage,
  });

  const drives = drivesQuery.data ?? [];
  const activeDriveId =
    selectedDriveId && drives.some((d) => d.id === selectedDriveId)
      ? selectedDriveId
      : (drives[0]?.id ?? null);

  const roundsQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'drives',
      activeDriveId,
      'rounds',
    ],
    queryFn: () =>
      drivesApi.listRoundsByDrive(selectedOrganizationId!, activeDriveId!),
    enabled:
      selectedOrganizationId !== null && canManage && activeDriveId !== null,
  });

  const rounds = roundsQuery.data ?? [];
  const activeRoundId = useMemo(() => {
    if (selectedRoundId && rounds.some((r) => r.id === selectedRoundId)) {
      return selectedRoundId;
    }
    return rounds[0]?.id ?? null;
  }, [selectedRoundId, rounds]);

  const roundAssignmentsQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'rounds',
      activeRoundId,
      'assignments',
    ],
    queryFn: () =>
      interviewsApi.listAssignmentsForRound(
        selectedOrganizationId!,
        activeRoundId!,
      ),
    enabled:
      selectedOrganizationId !== null && canManage && activeRoundId !== null,
  });

  const form = useForm<AssignForm>({
    resolver: zodResolver(assignSchema),
    defaultValues: {
      interviewerUserId: undefined as unknown as number,
      panelName: '',
      servicePoint: '',
    },
  });

  const assignMutation = useMutation({
    mutationFn: (v: AssignForm) =>
      interviewsApi.assignInterviewer(selectedOrganizationId!, activeRoundId!, {
        interviewerUserId: v.interviewerUserId,
        panelName: v.panelName || null,
        servicePoint: v.servicePoint || null,
      }),
    onSuccess: (created) => {
      setActionError(null);
      form.reset();
      void queryClient.invalidateQueries({
        queryKey: ['organizations', selectedOrganizationId, 'rounds'],
      });
      void queryClient.invalidateQueries({
        queryKey: ['organizations', selectedOrganizationId, 'assignments'],
      });
      addToast({
        title: 'Interviewer assigned',
        description: `User #${created.interviewerUserId} assigned to Round #${created.interviewRoundId}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Failed to assign interviewer.',
      );
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({
      id,
      status,
    }: {
      id: number;
      status: InterviewerAssignmentStatus;
    }) =>
      interviewsApi.changeAssignmentStatus(selectedOrganizationId!, id, {
        status,
      }),
    onSuccess: (updated) => {
      setActionError(null);
      setStatusConfirm(null);
      void queryClient.invalidateQueries({
        queryKey: ['organizations', selectedOrganizationId, 'rounds'],
      });
      void queryClient.invalidateQueries({
        queryKey: ['organizations', selectedOrganizationId, 'assignments'],
      });
      addToast({
        title: 'Assignment status updated',
        description: `Assignment #${updated.id} is now ${updated.status}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setStatusConfirm(null);
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Failed to update assignment status.',
      );
    },
  });

  if (selectedOrganizationId === null) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization first to view assignments."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Interviewer Assignments
        </h1>
        <p className="text-sm text-muted-foreground">
          {canManage
            ? 'Assign interviewers (must hold the INTERVIEWER role) to interview rounds and manage assignment status.'
            : 'Assignment-scoped view of your interview panel assignments.'}
        </p>
      </div>

      {actionError ? (
        <ErrorAlert title="Action failed" message={actionError} />
      ) : null}

      {showMyAssignments ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">My Assignments</CardTitle>
            <CardDescription>
              Active and historical assignments for your account in this
              organization.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {myAssignmentsQuery.isLoading ? (
              <Skeleton className="h-28 w-full" />
            ) : (myAssignmentsQuery.data ?? []).length === 0 ? (
              <EmptyState
                icon={<UserCheck className="h-6 w-6" />}
                title="No assignments yet"
                description="You have not been assigned to any interview rounds."
              />
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5">Assignment</th>
                      <th className="px-4 py-2.5">Round</th>
                      <th className="px-4 py-2.5">Panel / Point</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Assigned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(myAssignmentsQuery.data ?? []).map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-2.5 font-mono">#{a.id}</td>
                        <td className="px-4 py-2.5">
                          Round #{a.interviewRoundId}
                        </td>
                        <td className="px-4 py-2.5">
                          {a.panelName ?? '—'} / {a.servicePoint ?? '—'}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge>{a.status}</Badge>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-muted-foreground">
                          {formatDateTime(a.assignedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {canManage ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-4">
            <div className="flex flex-wrap gap-3">
              <select
                aria-label="Select drive"
                value={activeDriveId ?? ''}
                onChange={(e) => {
                  setSelectedDriveId(Number(e.target.value));
                  setSelectedRoundId(null);
                }}
                className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              >
                {drives.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select round"
                value={activeRoundId ?? ''}
                onChange={(e) => setSelectedRoundId(Number(e.target.value))}
                className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              >
                {rounds.length === 0 ? (
                  <option value="">No rounds</option>
                ) : (
                  rounds.map((r) => (
                    <option key={r.id} value={r.id}>
                      Round {r.roundNumber}: {r.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            {roundAssignmentsQuery.isLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : (roundAssignmentsQuery.data ?? []).length === 0 ? (
              <EmptyState
                icon={<UserCheck className="h-6 w-6" />}
                title="No interviewers assigned to this round"
                description="Assign an organization member who holds the INTERVIEWER role."
              />
            ) : (
              <div className="overflow-x-auto rounded-md border bg-card">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5">Interviewer ID</th>
                      <th className="px-4 py-2.5">Panel / Point</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Change Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(roundAssignmentsQuery.data ?? []).map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-2.5 font-mono">
                          User #{a.interviewerUserId}
                        </td>
                        <td className="px-4 py-2.5">
                          {a.panelName ?? '—'} / {a.servicePoint ?? '—'}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant="outline">{a.status}</Badge>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <select
                            aria-label={`Change status for assignment ${a.id}`}
                            value={a.status}
                            onChange={(e) => {
                              const next = e.target
                                .value as InterviewerAssignmentStatus;
                              if (next !== a.status) {
                                setStatusConfirm({
                                  assignment: a,
                                  status: next,
                                });
                              }
                            }}
                            className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                          >
                            {ASSIGNMENT_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserPlus className="h-4 w-4" />
                Assign Interviewer
              </CardTitle>
              <CardDescription>
                Target user must hold the INTERVIEWER role in this organization.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={form.handleSubmit((v) => assignMutation.mutate(v))}
                className="space-y-3"
                noValidate
              >
                <div className="space-y-1">
                  <Label htmlFor="as-uid">Interviewer User ID</Label>
                  <Input
                    id="as-uid"
                    type="number"
                    min={1}
                    placeholder="e.g. 42"
                    {...form.register('interviewerUserId')}
                  />
                  {form.formState.errors.interviewerUserId ? (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.interviewerUserId.message}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="as-panel">Panel Name (optional)</Label>
                  <Input
                    id="as-panel"
                    placeholder="Panel A"
                    {...form.register('panelName')}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="as-sp">Service Point (optional)</Label>
                  <Input
                    id="as-sp"
                    placeholder="Room-101"
                    {...form.register('servicePoint')}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={
                    activeRoundId === null || assignMutation.isPending
                  }
                >
                  {assignMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Assigning…
                    </>
                  ) : (
                    'Assign to Round'
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <ConfirmDialog
        open={statusConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setStatusConfirm(null);
        }}
        title="Confirm Assignment Status Change"
        description={`Change assignment #${statusConfirm?.assignment.id} (User #${statusConfirm?.assignment.interviewerUserId}) to ${statusConfirm?.status}?`}
        variant={statusConfirm?.status === 'RELEASED' ? 'destructive' : 'default'}
        isPending={statusMutation.isPending}
        onConfirm={() => {
          if (!statusConfirm) return;
          statusMutation.mutate({
            id: statusConfirm.assignment.id,
            status: statusConfirm.status,
          });
        }}
      />
    </div>
  );
}
