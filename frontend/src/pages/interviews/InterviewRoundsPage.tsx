import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRightCircle,
  CalendarRange,
  Edit3,
  Loader2,
  Plus,
  UserPlus,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { candidatesApi } from '@/api/candidates';
import { ApiError } from '@/api/client';
import { drivesApi } from '@/api/drives';
import { interviewsApi } from '@/api/interviews';
import { queuesApi } from '@/api/queues';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/context/ToastContext';
import { useOrganization } from '@/hooks/useOrganization';
import { formatDateTime } from '@/lib/format';
import {
  allowedCandidateRoundDecisions,
  isDriveOrQueueManager,
  isInterviewer,
  type CandidateRoundDecisionAction,
} from '@/lib/permissions';
import type {
  CandidateRoundView,
  InterviewRoundType,
  InterviewRoundView,
} from '@/types/phase3';

const ROUND_TYPES: InterviewRoundType[] = [
  'TECHNICAL',
  'HR',
  'MANAGERIAL',
  'GROUP_DISCUSSION',
  'OTHER',
];

const createRoundSchema = z.object({
  queueConfigurationId: z.coerce.number().int().positive('Select a queue'),
  roundNumber: z.coerce.number().int().positive('Round number must be >= 1'),
  name: z.string().trim().min(1, 'Name is required').max(255),
  description: z.string().trim().max(2000).optional(),
  roundType: z.enum([
    'TECHNICAL',
    'HR',
    'MANAGERIAL',
    'GROUP_DISCUSSION',
    'OTHER',
  ]),
  scheduledStartAt: z.string().min(1, 'Start time is required'),
  scheduledEndAt: z.string().min(1, 'End time is required'),
  qualificationCriteria: z
    .string()
    .trim()
    .min(1, 'Qualification criteria is required')
    .max(4000),
});

const editRoundSchema = createRoundSchema.omit({
  queueConfigurationId: true,
  roundNumber: true,
});

type CreateRoundForm = z.infer<typeof createRoundSchema>;
type EditRoundForm = z.infer<typeof editRoundSchema>;

function toIso(local: string): string {
  return new Date(local).toISOString();
}

export function InterviewRoundsPage() {
  const { selectedOrganizationId, activeRoles } = useOrganization();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const canManage = isDriveOrQueueManager(activeRoles);
  const interviewerOnly = !canManage && isInterviewer(activeRoles);
  const allowedDecisions = allowedCandidateRoundDecisions(activeRoles);

  const initialDriveId = Number(searchParams.get('driveId'));
  const [selectedRoundId, setSelectedRoundId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingRound, setEditingRound] = useState<InterviewRoundView | null>(
    null,
  );
  const [registerAppId, setRegisterAppId] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const [roundTransitionConfirm, setRoundTransitionConfirm] = useState<{
    round: InterviewRoundView;
    action: 'open' | 'pause' | 'close';
  } | null>(null);

  const [decisionConfirm, setDecisionConfirm] = useState<{
    candidateRound: CandidateRoundView;
    decision: CandidateRoundDecisionAction;
  } | null>(null);

  // Manager / Member: list drives
  const drivesQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'drives', 'ALL'],
    queryFn: () => drivesApi.listDrives(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null && !interviewerOnly,
  });

  const drives = drivesQuery.data ?? [];
  const selectedDriveId = useMemo(() => {
    if (
      !Number.isNaN(initialDriveId) &&
      drives.some((d) => d.id === initialDriveId)
    ) {
      return initialDriveId;
    }
    return drives[0]?.id ?? null;
  }, [initialDriveId, drives]);

  const driveRoundsQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'drives',
      selectedDriveId,
      'rounds',
    ],
    queryFn: () =>
      drivesApi.listRoundsByDrive(selectedOrganizationId!, selectedDriveId!),
    enabled:
      selectedOrganizationId !== null &&
      !interviewerOnly &&
      selectedDriveId !== null,
  });

  // Interviewer-only: assignment-scoped rounds via GET /assignments/me
  const myAssignmentsQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'assignments', 'me'],
    queryFn: () => interviewsApi.listMyAssignments(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null && interviewerOnly,
  });

  const assignedRoundIds = useMemo(
    () =>
      Array.from(
        new Set((myAssignmentsQuery.data ?? []).map((a) => a.interviewRoundId)),
      ),
    [myAssignmentsQuery.data],
  );

  const activeRoundId = useMemo(() => {
    if (interviewerOnly) {
      if (selectedRoundId && assignedRoundIds.includes(selectedRoundId)) {
        return selectedRoundId;
      }
      return assignedRoundIds[0] ?? null;
    }
    const rounds = driveRoundsQuery.data ?? [];
    if (selectedRoundId && rounds.some((r) => r.id === selectedRoundId)) {
      return selectedRoundId;
    }
    return rounds[0]?.id ?? null;
  }, [
    interviewerOnly,
    selectedRoundId,
    assignedRoundIds,
    driveRoundsQuery.data,
  ]);

  const activeRoundDetailQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'rounds', activeRoundId],
    queryFn: () => drivesApi.getRound(selectedOrganizationId!, activeRoundId!),
    enabled:
      selectedOrganizationId !== null &&
      interviewerOnly &&
      activeRoundId !== null,
  });

  const roundCandidatesQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'rounds',
      activeRoundId,
      'candidates',
    ],
    queryFn: () =>
      candidatesApi.listCandidatesForRound(
        selectedOrganizationId!,
        activeRoundId!,
      ),
    enabled:
      selectedOrganizationId !== null &&
      activeRoundId !== null &&
      (canManage || interviewerOnly),
  });

  const queuesQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'queues'],
    queryFn: () => queuesApi.list(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null && canManage,
  });

  const driveAppsQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'drives',
      selectedDriveId,
      'applications',
    ],
    queryFn: () =>
      candidatesApi.listDriveApplications(
        selectedOrganizationId!,
        selectedDriveId!,
      ),
    enabled:
      selectedOrganizationId !== null && canManage && selectedDriveId !== null,
  });

  const createForm = useForm<CreateRoundForm>({
    resolver: zodResolver(createRoundSchema),
    defaultValues: {
      roundNumber: 1,
      name: '',
      description: '',
      roundType: 'TECHNICAL',
      scheduledStartAt: '',
      scheduledEndAt: '',
      qualificationCriteria: '',
    },
  });

  const editForm = useForm<EditRoundForm>({
    resolver: zodResolver(editRoundSchema),
  });

  const invalidateRounds = () => {
    void queryClient.invalidateQueries({
      queryKey: ['organizations', selectedOrganizationId, 'drives'],
    });
    void queryClient.invalidateQueries({
      queryKey: ['organizations', selectedOrganizationId, 'rounds'],
    });
  };

  const createMutation = useMutation({
    mutationFn: (v: CreateRoundForm) =>
      drivesApi.createRound(selectedOrganizationId!, selectedDriveId!, {
        queueConfigurationId: v.queueConfigurationId,
        roundNumber: v.roundNumber,
        name: v.name,
        description: v.description || null,
        roundType: v.roundType,
        scheduledStartAt: toIso(v.scheduledStartAt),
        scheduledEndAt: toIso(v.scheduledEndAt),
        qualificationCriteria: v.qualificationCriteria,
      }),
    onSuccess: (created) => {
      setActionError(null);
      setCreateOpen(false);
      createForm.reset();
      setSelectedRoundId(created.id);
      invalidateRounds();
      addToast({
        title: 'Interview round created',
        description: `Round ${created.roundNumber}: ${created.name}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to create round.',
      );
    },
  });

  const editMutation = useMutation({
    mutationFn: ({ id, v }: { id: number; v: EditRoundForm }) =>
      drivesApi.updateRound(selectedOrganizationId!, id, {
        name: v.name,
        description: v.description || null,
        roundType: v.roundType,
        scheduledStartAt: toIso(v.scheduledStartAt),
        scheduledEndAt: toIso(v.scheduledEndAt),
        qualificationCriteria: v.qualificationCriteria,
      }),
    onSuccess: (updated) => {
      setActionError(null);
      setEditingRound(null);
      invalidateRounds();
      addToast({
        title: 'Interview round updated',
        description: `${updated.name} saved.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to update round.',
      );
    },
  });

  const transitionMutation = useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: number;
      action: 'open' | 'pause' | 'close';
    }) => drivesApi.transitionRound(selectedOrganizationId!, id, action),
    onSuccess: (updated) => {
      setActionError(null);
      setRoundTransitionConfirm(null);
      invalidateRounds();
      addToast({
        title: 'Round status updated',
        description: `${updated.name} is now ${updated.status}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setRoundTransitionConfirm(null);
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to update round status.',
      );
    },
  });

  const registerCandidateMutation = useMutation({
    mutationFn: (applicationId: number) =>
      candidatesApi.registerCandidateRound(
        selectedOrganizationId!,
        activeRoundId!,
        applicationId,
      ),
    onSuccess: () => {
      setActionError(null);
      setRegisterAppId('');
      void queryClient.invalidateQueries({
        queryKey: [
          'organizations',
          selectedOrganizationId,
          'rounds',
          activeRoundId,
          'candidates',
        ],
      });
      addToast({
        title: 'Candidate registered for round',
        variant: 'success',
      });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Failed to register candidate for round.',
      );
    },
  });

  const decisionMutation = useMutation({
    mutationFn: ({
      candidateRound,
      decision,
      reason,
    }: {
      candidateRound: CandidateRoundView;
      decision: CandidateRoundDecisionAction;
      reason: string;
    }) =>
      candidatesApi.decideCandidateRound(
        selectedOrganizationId!,
        candidateRound.candidateApplicationId,
        candidateRound.interviewRoundId,
        decision,
        { reason: reason.trim() || null },
      ),
    onSuccess: (updated) => {
      setActionError(null);
      setDecisionConfirm(null);
      setDecisionReason('');
      void queryClient.invalidateQueries({
        queryKey: [
          'organizations',
          selectedOrganizationId,
          'rounds',
          activeRoundId,
          'candidates',
        ],
      });
      addToast({
        title: 'Outcome recorded',
        description: `Candidate round #${updated.id} marked ${updated.result}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setDecisionConfirm(null);
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to record outcome.',
      );
    },
  });

  const progressMutation = useMutation({
    mutationFn: (cr: CandidateRoundView) =>
      candidatesApi.progressCandidateRound(
        selectedOrganizationId!,
        cr.candidateApplicationId,
        cr.interviewRoundId,
      ),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({
        queryKey: [
          'organizations',
          selectedOrganizationId,
          'rounds',
          activeRoundId,
          'candidates',
        ],
      });
      addToast({
        title: 'Candidate progressed to next round',
        variant: 'success',
      });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Failed to progress candidate.',
      );
    },
  });

  if (selectedOrganizationId === null) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization first to view interview rounds."
      />
    );
  }

  const rounds = driveRoundsQuery.data ?? [];
  const acceptedApps = (driveAppsQuery.data ?? []).filter(
    (a) => a.applicationStatus === 'ACCEPTED',
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Interview Rounds
          </h1>
          <p className="text-sm text-muted-foreground">
            {interviewerOnly
              ? 'Assignment-scoped view: showing only rounds assigned to you.'
              : 'Configure interview rounds, manage round status, and record candidate outcomes.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!interviewerOnly ? (
            <select
              aria-label="Select placement drive"
              value={selectedDriveId ?? ''}
              onChange={(e) => {
                setSelectedRoundId(null);
                setSearchParams({ driveId: e.target.value });
              }}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              {drives.length === 0 ? (
                <option value="">No drives</option>
              ) : (
                drives.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.status})
                  </option>
                ))
              )}
            </select>
          ) : null}

          {canManage && selectedDriveId !== null ? (
            <Button
              type="button"
              onClick={() => {
                setActionError(null);
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Create Round
            </Button>
          ) : null}
        </div>
      </div>

      {actionError ? (
        <ErrorAlert title="Action failed" message={actionError} />
      ) : null}

      {/* Interviewer-only assignment-scoped selector */}
      {interviewerOnly ? (
        myAssignmentsQuery.isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : assignedRoundIds.length === 0 ? (
          <EmptyState
            icon={<CalendarRange className="h-6 w-6" />}
            title="No interview round assignments"
            description="You are not currently assigned to any interview rounds in this organization."
          />
        ) : (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                Your Assigned Rounds
              </CardTitle>
              <CardDescription>
                Select an assigned round to view candidates and record
                non-selection outcomes (QUALIFIED, DISQUALIFIED, HOLD).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <select
                aria-label="Select assigned round"
                value={activeRoundId ?? ''}
                onChange={(e) => setSelectedRoundId(Number(e.target.value))}
                className="h-10 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm"
              >
                {assignedRoundIds.map((rid) => (
                  <option key={rid} value={rid}>
                    Interview Round #{rid}
                  </option>
                ))}
              </select>
              {activeRoundDetailQuery.data ? (
                <div className="rounded-md border bg-muted/30 p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      Round {activeRoundDetailQuery.data.roundNumber}:{' '}
                      {activeRoundDetailQuery.data.name}
                    </span>
                    <Badge>{activeRoundDetailQuery.data.status}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {activeRoundDetailQuery.data.roundType} ·{' '}
                    {formatDateTime(
                      activeRoundDetailQuery.data.scheduledStartAt,
                    )}{' '}
                    →{' '}
                    {formatDateTime(activeRoundDetailQuery.data.scheduledEndAt)}
                  </p>
                </div>
              ) : null}
            </CardContent>
          </Card>
        )
      ) : driveRoundsQuery.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : rounds.length === 0 ? (
        <EmptyState
          icon={<CalendarRange className="h-6 w-6" />}
          title="No interview rounds for this drive"
          description={
            canManage
              ? 'Create an interview round linked to a business queue.'
              : 'No interview rounds have been scheduled for this drive yet.'
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {rounds.map((r) => (
            <Card
              key={r.id}
              className={
                r.id === activeRoundId ? 'border-primary ring-1 ring-primary' : ''
              }
            >
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRoundId(r.id)}
                    className="text-left"
                  >
                    <CardTitle className="text-base hover:underline">
                      Round {r.roundNumber}: {r.name}
                    </CardTitle>
                    <CardDescription>
                      {r.roundType} · Queue #{r.queueConfigurationId}
                    </CardDescription>
                  </button>
                  <Badge>{r.status}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-muted-foreground">
                <p>
                  {formatDateTime(r.scheduledStartAt)} →{' '}
                  {formatDateTime(r.scheduledEndAt)}
                </p>
                {canManage ? (
                  <div className="flex flex-wrap gap-2 pt-2">
                    {r.status === 'DRAFT' ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setEditingRound(r);
                            editForm.reset({
                              name: r.name,
                              description: r.description ?? '',
                              roundType: r.roundType,
                              scheduledStartAt: r.scheduledStartAt.slice(0, 16),
                              scheduledEndAt: r.scheduledEndAt.slice(0, 16),
                              qualificationCriteria: r.qualificationCriteria,
                            });
                          }}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            setRoundTransitionConfirm({
                              round: r,
                              action: 'open',
                            })
                          }
                        >
                          Open
                        </Button>
                      </>
                    ) : null}
                    {r.status === 'OPEN' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          setRoundTransitionConfirm({
                            round: r,
                            action: 'pause',
                          })
                        }
                      >
                        Pause
                      </Button>
                    ) : null}
                    {r.status === 'PAUSED' ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          setRoundTransitionConfirm({
                            round: r,
                            action: 'open',
                          })
                        }
                      >
                        Re-open
                      </Button>
                    ) : null}
                    {r.status === 'OPEN' || r.status === 'PAUSED' ? (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() =>
                          setRoundTransitionConfirm({
                            round: r,
                            action: 'close',
                          })
                        }
                      >
                        Close
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Candidate Rounds & Decisions Panel (Manager or Assigned Interviewer) */}
      {(canManage || interviewerOnly) && activeRoundId !== null ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">
                Round #{activeRoundId} Candidates
              </CardTitle>
              <CardDescription>
                {interviewerOnly
                  ? 'Assigned interviewers may decide QUALIFIED, DISQUALIFIED, or HOLD (SELECTED is restricted to managers).'
                  : 'Register accepted candidates and record round decisions.'}
              </CardDescription>
            </div>
            {canManage && acceptedApps.length > 0 ? (
              <div className="flex items-center gap-2">
                <select
                  aria-label="Select accepted application to register"
                  value={registerAppId}
                  onChange={(e) => setRegisterAppId(e.target.value)}
                  className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="">Register accepted app…</option>
                  {acceptedApps.map((a) => (
                    <option key={a.id} value={a.id}>
                      App #{a.applicationNumber} (ID {a.id})
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  disabled={!registerAppId || registerCandidateMutation.isPending}
                  onClick={() =>
                    registerCandidateMutation.mutate(Number(registerAppId))
                  }
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Register
                </Button>
              </div>
            ) : null}
          </CardHeader>
          <CardContent>
            {roundCandidatesQuery.isLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : roundCandidatesQuery.error ? (
              <ErrorAlert
                title="Could not load round candidates"
                message={
                  roundCandidatesQuery.error instanceof ApiError
                    ? roundCandidatesQuery.error.message
                    : 'Failed to load candidates'
                }
              />
            ) : (roundCandidatesQuery.data ?? []).length === 0 ? (
              <EmptyState
                title="No candidates registered in this round"
                description="Accepted candidates registered into this round will appear here."
              />
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5">Candidate</th>
                      <th className="px-4 py-2.5">Queue Status</th>
                      <th className="px-4 py-2.5">Result</th>
                      <th className="px-4 py-2.5 text-right">Decisions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(roundCandidatesQuery.data ?? []).map((cr) => (
                      <tr key={cr.id}>
                        <td className="px-4 py-2.5">
                          <p className="font-medium">
                            {cr.queueEntry.participantName}
                          </p>
                          <p className="font-mono text-xs text-muted-foreground">
                            Token {cr.queueEntry.tokenNumber} · App #
                            {cr.candidateApplicationId}
                          </p>
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant="outline">
                            {cr.queueEntry.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5">
                          {cr.result ? (
                            <Badge>{cr.result}</Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              Pending
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {cr.result === null &&
                            cr.queueEntry.status === 'COMPLETED' ? (
                              allowedDecisions.map((dec) => (
                                <Button
                                  key={dec}
                                  type="button"
                                  size="sm"
                                  variant={
                                    dec === 'disqualify'
                                      ? 'destructive'
                                      : dec === 'hold'
                                        ? 'outline'
                                        : 'default'
                                  }
                                  onClick={() => {
                                    setDecisionReason('');
                                    setDecisionConfirm({
                                      candidateRound: cr,
                                      decision: dec,
                                    });
                                  }}
                                >
                                  {dec.charAt(0).toUpperCase() + dec.slice(1)}
                                </Button>
                              ))
                            ) : null}

                            {canManage && cr.result === 'QUALIFIED' ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={progressMutation.isPending}
                                onClick={() => progressMutation.mutate(cr)}
                              >
                                <ArrowRightCircle className="h-3.5 w-3.5" />
                                Progress
                              </Button>
                            ) : null}
                          </div>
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

      {/* Create Round Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Interview Round</DialogTitle>
            <DialogDescription>
              Link this round to an existing business queue.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={createForm.handleSubmit((v) => createMutation.mutate(v))}
            className="space-y-3"
            noValidate
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="rnd-queue">Queue</Label>
                <select
                  id="rnd-queue"
                  {...createForm.register('queueConfigurationId')}
                  className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="">Select queue…</option>
                  {(queuesQuery.data ?? []).map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.name} ({q.queueCode})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="rnd-num">Round #</Label>
                <Input
                  id="rnd-num"
                  type="number"
                  min={1}
                  {...createForm.register('roundNumber')}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="rnd-name">Name</Label>
                <Input id="rnd-name" {...createForm.register('name')} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="rnd-type">Type</Label>
                <select
                  id="rnd-type"
                  {...createForm.register('roundType')}
                  className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                >
                  {ROUND_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="rnd-start">Scheduled Start</Label>
                <Input
                  id="rnd-start"
                  type="datetime-local"
                  {...createForm.register('scheduledStartAt')}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="rnd-end">Scheduled End</Label>
                <Input
                  id="rnd-end"
                  type="datetime-local"
                  {...createForm.register('scheduledEndAt')}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="rnd-criteria">Qualification Criteria</Label>
              <Input
                id="rnd-criteria"
                placeholder="Score >= 70 across DSA & System Design"
                {...createForm.register('qualificationCriteria')}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Creating…
                  </>
                ) : (
                  'Create Round'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Round Dialog (DRAFT only) */}
      <Dialog
        open={editingRound !== null}
        onOpenChange={(open) => {
          if (!open) setEditingRound(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Draft Round</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={editForm.handleSubmit((v) => {
              if (!editingRound) return;
              editMutation.mutate({ id: editingRound.id, v });
            })}
            className="space-y-3"
          >
            <div className="space-y-1">
              <Label htmlFor="er-name">Name</Label>
              <Input id="er-name" {...editForm.register('name')} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="er-criteria">Qualification Criteria</Label>
              <Input
                id="er-criteria"
                {...editForm.register('qualificationCriteria')}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingRound(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={editMutation.isPending}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Round Transition Confirm */}
      <ConfirmDialog
        open={roundTransitionConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setRoundTransitionConfirm(null);
        }}
        title={`Confirm Round ${roundTransitionConfirm?.action.toUpperCase() ?? ''}`}
        description={`Transition "${roundTransitionConfirm?.round.name}" via ${roundTransitionConfirm?.action}?`}
        variant={
          roundTransitionConfirm?.action === 'close' ? 'destructive' : 'default'
        }
        isPending={transitionMutation.isPending}
        onConfirm={() => {
          if (!roundTransitionConfirm) return;
          transitionMutation.mutate({
            id: roundTransitionConfirm.round.id,
            action: roundTransitionConfirm.action,
          });
        }}
      />

      {/* Candidate Round Decision Confirm */}
      <ConfirmDialog
        open={decisionConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setDecisionConfirm(null);
        }}
        title={`Confirm ${decisionConfirm?.decision.toUpperCase() ?? ''}`}
        description={`Record "${decisionConfirm?.decision.toUpperCase()}" for ${decisionConfirm?.candidateRound.queueEntry.participantName}? Candidate-round decisions cannot be revised once recorded.`}
        variant={
          decisionConfirm?.decision === 'disqualify' ? 'destructive' : 'default'
        }
        isPending={decisionMutation.isPending}
        onConfirm={() => {
          if (!decisionConfirm) return;
          decisionMutation.mutate({
            candidateRound: decisionConfirm.candidateRound,
            decision: decisionConfirm.decision,
            reason: decisionReason,
          });
        }}
      />
    </div>
  );
}
