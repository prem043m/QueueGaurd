import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, Loader2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { candidatesApi } from '@/api/candidates';
import { ApiError } from '@/api/client';
import { drivesApi } from '@/api/drives';
import { interviewsApi } from '@/api/interviews';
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
import type { EvaluationRecommendation } from '@/types/phase3';

const scoreSchema = z.coerce
  .number({ invalid_type_error: 'Enter a number 0–100' })
  .min(0, 'Min 0')
  .max(100, 'Max 100');

const evaluationSchema = z.object({
  candidateRoundId: z.coerce
    .number({ invalid_type_error: 'Select a candidate round' })
    .int()
    .positive('Select a candidate round'),
  technicalScore: scoreSchema,
  communicationScore: scoreSchema,
  problemSolvingScore: scoreSchema,
  overallScore: scoreSchema,
  recommendation: z.enum(['RECOMMEND', 'DO_NOT_RECOMMEND', 'HOLD']),
  feedback: z.string().trim().min(1, 'Feedback is required').max(4000),
});

type EvaluationForm = z.infer<typeof evaluationSchema>;

const RECOMMENDATIONS: EvaluationRecommendation[] = [
  'RECOMMEND',
  'HOLD',
  'DO_NOT_RECOMMEND',
];

export function EvaluationsPage() {
  const { selectedOrganizationId, activeRoles } = useOrganization();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const canManage = isDriveOrQueueManager(activeRoles);
  const interviewer = isInterviewer(activeRoles);

  const [selectedRoundId, setSelectedRoundId] = useState<number | null>(null);
  const [selectedDriveId, setSelectedDriveId] = useState<number | null>(null);
  const [inspectCandidateRoundId, setInspectCandidateRoundId] = useState<
    number | null
  >(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const myEvalsQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'evaluations', 'me'],
    queryFn: () => interviewsApi.listMyEvaluations(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null && interviewer,
  });

  const myAssignmentsQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'assignments', 'me'],
    queryFn: () => interviewsApi.listMyAssignments(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null && interviewer,
  });

  const drivesQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'drives', 'ALL'],
    queryFn: () => drivesApi.listDrives(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null && canManage,
  });

  const activeDriveId =
    selectedDriveId ?? (drivesQuery.data?.[0]?.id ?? null);

  const managerRoundsQuery = useQuery({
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

  const availableRoundIds = useMemo(() => {
    if (canManage) {
      return (managerRoundsQuery.data ?? []).map((r) => r.id);
    }
    return Array.from(
      new Set(
        (myAssignmentsQuery.data ?? [])
          .filter((a) => a.status !== 'RELEASED')
          .map((a) => a.interviewRoundId),
      ),
    );
  }, [canManage, managerRoundsQuery.data, myAssignmentsQuery.data]);

  const activeRoundId =
    selectedRoundId && availableRoundIds.includes(selectedRoundId)
      ? selectedRoundId
      : (availableRoundIds[0] ?? null);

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
    enabled: selectedOrganizationId !== null && activeRoundId !== null,
  });

  const candidateRoundEvalsQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'candidate-rounds',
      inspectCandidateRoundId,
      'evaluations',
    ],
    queryFn: () =>
      interviewsApi.listEvaluationsForCandidateRound(
        selectedOrganizationId!,
        inspectCandidateRoundId!,
      ),
    enabled:
      selectedOrganizationId !== null && inspectCandidateRoundId !== null,
  });

  const form = useForm<EvaluationForm>({
    resolver: zodResolver(evaluationSchema),
    defaultValues: {
      technicalScore: 80,
      communicationScore: 80,
      problemSolvingScore: 80,
      overallScore: 80,
      recommendation: 'RECOMMEND',
      feedback: '',
    },
  });

  const submitMutation = useMutation({
    mutationFn: (v: EvaluationForm) =>
      interviewsApi.submitEvaluation(
        selectedOrganizationId!,
        v.candidateRoundId,
        {
          technicalScore: v.technicalScore,
          communicationScore: v.communicationScore,
          problemSolvingScore: v.problemSolvingScore,
          overallScore: v.overallScore,
          recommendation: v.recommendation,
          feedback: v.feedback,
        },
      ),
    onSuccess: (created) => {
      setSubmitError(null);
      form.reset({
        candidateRoundId: created.candidateRoundId,
        technicalScore: 80,
        communicationScore: 80,
        problemSolvingScore: 80,
        overallScore: 80,
        recommendation: 'RECOMMEND',
        feedback: '',
      });
      void queryClient.invalidateQueries({
        queryKey: ['organizations', selectedOrganizationId, 'evaluations'],
      });
      void queryClient.invalidateQueries({
        queryKey: [
          'organizations',
          selectedOrganizationId,
          'candidate-rounds',
          created.candidateRoundId,
          'evaluations',
        ],
      });
      addToast({
        title: 'Evaluation submitted',
        description: `Evaluation #${created.id} recorded (${created.recommendation}).`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setSubmitError(
        err instanceof ApiError ? err.message : 'Failed to submit evaluation.',
      );
    },
  });

  if (selectedOrganizationId === null) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization first to view or submit evaluations."
      />
    );
  }

  const candidates = roundCandidatesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Interview Evaluations
        </h1>
        <p className="text-sm text-muted-foreground">
          {interviewer
            ? 'Submit structured interview evaluations for your active round assignments.'
            : 'Review submitted evaluations for candidate rounds.'}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Submit evaluation (Interviewer with active assignment) */}
        {interviewer ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ClipboardCheck className="h-4 w-4 text-primary" />
                Submit Evaluation
              </CardTitle>
              <CardDescription>
                Requires an active assignment on the selected interview round.
                Scores range from 0.00 to 100.00.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {availableRoundIds.length === 0 ? (
                <EmptyState
                  title="No active assignments"
                  description="You need an active interviewer assignment to submit evaluations."
                />
              ) : (
                <form
                  onSubmit={form.handleSubmit((v) => submitMutation.mutate(v))}
                  className="space-y-3"
                  noValidate
                >
                  {submitError ? (
                    <ErrorAlert
                      title="Submission failed"
                      message={submitError}
                    />
                  ) : null}

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="ev-round">Assigned Round</Label>
                      <select
                        id="ev-round"
                        value={activeRoundId ?? ''}
                        onChange={(e) =>
                          setSelectedRoundId(Number(e.target.value))
                        }
                        className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                      >
                        {availableRoundIds.map((rid) => (
                          <option key={rid} value={rid}>
                            Round #{rid}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="ev-cr">Candidate Round</Label>
                      <select
                        id="ev-cr"
                        {...form.register('candidateRoundId')}
                        className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                      >
                        <option value="">Select candidate…</option>
                        {candidates.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.queueEntry.participantName} (CR #{c.id})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="ev-tech">Technical (0–100)</Label>
                      <Input
                        id="ev-tech"
                        type="number"
                        step="0.01"
                        {...form.register('technicalScore')}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="ev-comm">Communication (0–100)</Label>
                      <Input
                        id="ev-comm"
                        type="number"
                        step="0.01"
                        {...form.register('communicationScore')}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="ev-ps">Problem Solving (0–100)</Label>
                      <Input
                        id="ev-ps"
                        type="number"
                        step="0.01"
                        {...form.register('problemSolvingScore')}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="ev-ov">Overall (0–100)</Label>
                      <Input
                        id="ev-ov"
                        type="number"
                        step="0.01"
                        {...form.register('overallScore')}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ev-rec">Recommendation</Label>
                    <select
                      id="ev-rec"
                      {...form.register('recommendation')}
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      {RECOMMENDATIONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="ev-fb">Feedback</Label>
                    <Input
                      id="ev-fb"
                      placeholder="Strengths, areas of improvement…"
                      {...form.register('feedback')}
                    />
                    {form.formState.errors.feedback ? (
                      <p className="text-xs text-destructive">
                        {form.formState.errors.feedback.message}
                      </p>
                    ) : null}
                  </div>

                  <Button
                    type="submit"
                    className="w-full"
                    disabled={submitMutation.isPending}
                  >
                    {submitMutation.isPending ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Submitting…
                      </>
                    ) : (
                      'Submit Evaluation'
                    )}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        ) : null}

        {/* Candidate-Round Evaluations Inspector */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Candidate Round Evaluations
            </CardTitle>
            <CardDescription>
              Inspect evaluations recorded for a specific candidate round.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {canManage ? (
                <select
                  aria-label="Select drive for evaluations"
                  value={activeDriveId ?? ''}
                  onChange={(e) => {
                    setSelectedDriveId(Number(e.target.value));
                    setSelectedRoundId(null);
                  }}
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                >
                  {(drivesQuery.data ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              ) : null}

              <select
                aria-label="Select round to inspect"
                value={activeRoundId ?? ''}
                onChange={(e) => {
                  setSelectedRoundId(Number(e.target.value));
                  setInspectCandidateRoundId(null);
                }}
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              >
                {availableRoundIds.map((rid) => (
                  <option key={rid} value={rid}>
                    Round #{rid}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select candidate round"
                value={inspectCandidateRoundId ?? ''}
                onChange={(e) =>
                  setInspectCandidateRoundId(
                    e.target.value ? Number(e.target.value) : null,
                  )
                }
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="">Select candidate round…</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.queueEntry.participantName} (CR #{c.id})
                  </option>
                ))}
              </select>
            </div>

            {inspectCandidateRoundId === null ? (
              <p className="text-sm text-muted-foreground">
                Select a candidate round to view evaluations.
              </p>
            ) : candidateRoundEvalsQuery.isLoading ? (
              <Skeleton className="h-28 w-full" />
            ) : (candidateRoundEvalsQuery.data ?? []).length === 0 ? (
              <EmptyState
                title="No evaluations yet"
                description="No evaluations have been submitted for this candidate round."
              />
            ) : (
              <div className="space-y-3">
                {(candidateRoundEvalsQuery.data ?? []).map((ev) => (
                  <div key={ev.id} className="rounded-md border p-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">
                        Interviewer #{ev.interviewerUserId}
                      </span>
                      <Badge>{ev.recommendation}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Tech: {ev.technicalScore} · Comm: {ev.communicationScore}{' '}
                      · PS: {ev.problemSolvingScore} · Overall:{' '}
                      {ev.overallScore}
                    </p>
                    <p className="mt-2 text-xs">{ev.feedback}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Submitted {formatDateTime(ev.submittedAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* My Submitted Evaluations */}
      {interviewer ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              My Submitted Evaluations
            </CardTitle>
          </CardHeader>
          <CardContent>
            {myEvalsQuery.isLoading ? (
              <Skeleton className="h-28 w-full" />
            ) : (myEvalsQuery.data ?? []).length === 0 ? (
              <EmptyState
                title="No evaluations submitted"
                description="Evaluations you submit will appear here."
              />
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5">CR #</th>
                      <th className="px-4 py-2.5">Overall</th>
                      <th className="px-4 py-2.5">Recommendation</th>
                      <th className="px-4 py-2.5">Feedback</th>
                      <th className="px-4 py-2.5">Submitted</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(myEvalsQuery.data ?? []).map((ev) => (
                      <tr key={ev.id}>
                        <td className="px-4 py-2.5 font-mono">
                          #{ev.candidateRoundId}
                        </td>
                        <td className="px-4 py-2.5 font-semibold">
                          {ev.overallScore}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge>{ev.recommendation}</Badge>
                        </td>
                        <td className="px-4 py-2.5 max-w-xs truncate text-xs">
                          {ev.feedback}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-muted-foreground">
                          {formatDateTime(ev.submittedAt)}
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
    </div>
  );
}
