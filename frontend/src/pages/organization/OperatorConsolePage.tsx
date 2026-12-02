import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Headset,
  Megaphone,
  Play,
  RefreshCw,
  RotateCcw,
  SkipForward,
  UserX,
} from 'lucide-react';
import { ApiError } from '@/api/client';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/context/ToastContext';
import { useOrganization } from '@/hooks/useOrganization';
import { formatDateTime } from '@/lib/format';
import type { QueueEntryListView } from '@/types/queue';

type OperatorAction =
  | { type: 'call-next' }
  | { type: 'start'; entry: QueueEntryListView }
  | { type: 'complete'; entry: QueueEntryListView }
  | { type: 'no-show'; entry: QueueEntryListView }
  | { type: 'skip'; entry: QueueEntryListView }
  | { type: 'requeue'; entry: QueueEntryListView };

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 36);
  }
  return `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function OperatorConsolePage() {
  const { selectedOrganizationId } = useOrganization();
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  const [selectedQueueId, setSelectedQueueId] = useState<number | null>(null);
  const [servicePoint, setServicePoint] = useState('Counter-1');
  const [idempotencyKey, setIdempotencyKey] = useState(makeIdempotencyKey);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<OperatorAction | null>(
    null,
  );

  const queuesQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'queues'],
    queryFn: () => queuesApi.list(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null,
  });

  const queues = queuesQuery.data ?? [];
  const activeQueueId =
    selectedQueueId && queues.some((q) => q.id === selectedQueueId)
      ? selectedQueueId
      : (queues[0]?.id ?? null);

  const currentQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'queues',
      activeQueueId,
      'current',
    ],
    queryFn: () =>
      queuesApi.getCurrentState(selectedOrganizationId!, activeQueueId!),
    enabled: selectedOrganizationId !== null && activeQueueId !== null,
  });

  const entriesQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'queues',
      activeQueueId,
      'operator-entries',
    ],
    queryFn: () =>
      queuesApi.listEntries(selectedOrganizationId!, activeQueueId!, {
        page: 0,
        size: 50,
      }),
    enabled: selectedOrganizationId !== null && activeQueueId !== null,
  });

  const invalidateQueueData = () => {
    void queryClient.invalidateQueries({
      queryKey: ['organizations', selectedOrganizationId, 'queues', activeQueueId],
    });
  };

  const operatorMutation = useMutation({
    mutationFn: async (action: OperatorAction) => {
      if (selectedOrganizationId === null || activeQueueId === null) {
        throw new ApiError('Select an organization and queue first', 400);
      }
      const trimmedKey = idempotencyKey.trim();
      if (
        (action.type === 'call-next' || action.type === 'start') &&
        (!trimmedKey || trimmedKey.length > 50)
      ) {
        throw new ApiError(
          'Idempotency key is required and must be 1–50 characters',
          400,
        );
      }
      const trimmedSp = servicePoint.trim() || null;

      switch (action.type) {
        case 'call-next':
          return queuesApi.callNext(selectedOrganizationId, activeQueueId, {
            servicePoint: trimmedSp,
            idempotencyKey: trimmedKey,
          });
        case 'start':
          return queuesApi.startService(
            selectedOrganizationId,
            activeQueueId,
            action.entry.id,
            {
              servicePoint: trimmedSp,
              idempotencyKey: trimmedKey,
            },
          );
        case 'complete':
          return queuesApi.completeService(
            selectedOrganizationId,
            activeQueueId,
            action.entry.id,
          );
        case 'no-show':
          return queuesApi.markNoShow(
            selectedOrganizationId,
            activeQueueId,
            action.entry.id,
          );
        case 'skip':
          return queuesApi.skipEntry(
            selectedOrganizationId,
            activeQueueId,
            action.entry.id,
          );
        case 'requeue':
          return queuesApi.requeueEntry(
            selectedOrganizationId,
            activeQueueId,
            action.entry.id,
          );
      }
    },
    onSuccess: (_res, action) => {
      setActionError(null);
      setPendingAction(null);
      if (action.type === 'call-next' || action.type === 'start') {
        setIdempotencyKey(makeIdempotencyKey());
      }
      invalidateQueueData();
      addToast({
        title: 'Operator action completed',
        description: `Executed ${action.type} successfully.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setPendingAction(null);
      setActionError(
        err instanceof ApiError ? err.message : 'Operator action failed.',
      );
    },
  });

  const actionableEntries = useMemo(
    () =>
      (entriesQuery.data ?? []).filter(
        (e) => e.status !== 'COMPLETED' && e.status !== 'CANCELLED',
      ),
    [entriesQuery.data],
  );

  if (selectedOrganizationId === null) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization first to open the Operator Console."
      />
    );
  }

  const confirmCopy = (() => {
    if (!pendingAction) return { title: '', description: '' };
    switch (pendingAction.type) {
      case 'call-next':
        return {
          title: 'Call Next Participant',
          description: `Call the next waiting participant to "${servicePoint || 'default service point'}" using idempotency key ${idempotencyKey}?`,
        };
      case 'start':
        return {
          title: 'Start Service',
          description: `Start serving ${pendingAction.entry.tokenNumber} (${pendingAction.entry.participantName}) at "${servicePoint || 'default service point'}"?`,
        };
      case 'complete':
        return {
          title: 'Complete Service',
          description: `Mark ${pendingAction.entry.tokenNumber} (${pendingAction.entry.participantName}) as COMPLETED?`,
        };
      case 'no-show':
        return {
          title: 'Mark No-Show',
          description: `Mark ${pendingAction.entry.tokenNumber} (${pendingAction.entry.participantName}) as NO_SHOW?`,
        };
      case 'skip':
        return {
          title: 'Skip Entry',
          description: `Skip ${pendingAction.entry.tokenNumber} (${pendingAction.entry.participantName})?`,
        };
      case 'requeue':
        return {
          title: 'Requeue Entry',
          description: `Return ${pendingAction.entry.tokenNumber} (${pendingAction.entry.participantName}) back to WAITING status?`,
        };
    }
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Operator Console
          </h1>
          <p className="text-sm text-muted-foreground">
            Call next participants, start/complete service, and handle
            no-shows, skips, or requeues.
          </p>
        </div>
        {activeQueueId !== null ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={invalidateQueueData}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        ) : null}
      </div>

      {actionError ? (
        <ErrorAlert title="Operator action failed" message={actionError} />
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Station Controls</CardTitle>
          <CardDescription>
            Select a queue, configure your service point, and manage idempotency
            keys for call-next and start-service requests.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-4 items-end">
          <div className="space-y-1.5">
            <Label htmlFor="op-queue">Queue</Label>
            <select
              id="op-queue"
              value={activeQueueId ?? ''}
              onChange={(e) => setSelectedQueueId(Number(e.target.value))}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {queues.length === 0 ? (
                <option value="">No queues available</option>
              ) : (
                queues.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name} ({q.queueCode}) — {q.status}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="op-sp">Service Point</Label>
            <Input
              id="op-sp"
              maxLength={100}
              value={servicePoint}
              onChange={(e) => setServicePoint(e.target.value)}
              placeholder="Counter-1"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="op-idem">Idempotency Key</Label>
            <div className="flex gap-1.5">
              <Input
                id="op-idem"
                maxLength={50}
                value={idempotencyKey}
                onChange={(e) => setIdempotencyKey(e.target.value)}
                className="font-mono text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                title="Generate new idempotency key"
                aria-label="Generate new idempotency key"
                onClick={() => setIdempotencyKey(makeIdempotencyKey())}
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <Button
            type="button"
            disabled={activeQueueId === null}
            onClick={() => setPendingAction({ type: 'call-next' })}
          >
            <Megaphone className="h-4 w-4" />
            Call Next
          </Button>
        </CardContent>
      </Card>

      {activeQueueId === null ? (
        <EmptyState
          icon={<Headset className="h-6 w-6" />}
          title="No queues available"
          description="Create and open a business queue first to operate on entries."
        />
      ) : currentQuery.isLoading || entriesQuery.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <>
          {currentQuery.data ? (
            <div className="grid gap-4 md:grid-cols-3">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Currently Serving</CardDescription>
                  <CardTitle className="text-lg">
                    {currentQuery.data.currentlyServing
                      ? currentQuery.data.currentlyServing.tokenNumber
                      : 'None'}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  {currentQuery.data.currentlyServing
                    ? currentQuery.data.currentlyServing.participantName
                    : 'No participant currently in service'}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Next in Queue</CardDescription>
                  <CardTitle className="text-lg">
                    {currentQuery.data.nextInQueue
                      ? currentQuery.data.nextInQueue.tokenNumber
                      : 'None'}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  {currentQuery.data.nextInQueue
                    ? currentQuery.data.nextInQueue.participantName
                    : 'Queue has no waiting entries'}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Waiting Count</CardDescription>
                  <CardTitle className="text-lg">
                    {currentQuery.data.waitingCount}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  Queue status: <Badge variant="outline">{currentQuery.data.status}</Badge>
                </CardContent>
              </Card>
            </div>
          ) : null}

          {actionableEntries.length === 0 ? (
            <EmptyState
              icon={<Headset className="h-6 w-6" />}
              title="No active or pending entries"
              description="There are no WAITING, CALLED, IN_SERVICE, NO_SHOW, or SKIPPED entries in this queue."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Token</th>
                    <th className="px-4 py-3">Participant</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Joined</th>
                    <th className="px-4 py-3 text-right">Operator Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {actionableEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-mono font-semibold">
                        {entry.tokenNumber}
                      </td>
                      <td className="px-4 py-3">{entry.participantName}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline">{entry.status}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {formatDateTime(entry.joinedAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {entry.status === 'CALLED' ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() =>
                                  setPendingAction({ type: 'start', entry })
                                }
                              >
                                <Play className="h-3.5 w-3.5" />
                                Start
                              </Button>
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                onClick={() =>
                                  setPendingAction({ type: 'no-show', entry })
                                }
                              >
                                <UserX className="h-3.5 w-3.5" />
                                No-Show
                              </Button>
                            </>
                          ) : null}

                          {entry.status === 'IN_SERVICE' ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() =>
                                setPendingAction({ type: 'complete', entry })
                              }
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Complete
                            </Button>
                          ) : null}

                          {entry.status === 'WAITING' ||
                          entry.status === 'CALLED' ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setPendingAction({ type: 'skip', entry })
                              }
                            >
                              <SkipForward className="h-3.5 w-3.5" />
                              Skip
                            </Button>
                          ) : null}

                          {entry.status === 'NO_SHOW' ||
                          entry.status === 'SKIPPED' ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setPendingAction({ type: 'requeue', entry })
                              }
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Requeue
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
        </>
      )}

      <ConfirmDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
        title={confirmCopy.title}
        description={confirmCopy.description}
        confirmLabel="Confirm"
        variant={
          pendingAction?.type === 'no-show' ? 'destructive' : 'default'
        }
        isPending={operatorMutation.isPending}
        onConfirm={() => {
          if (!pendingAction) return;
          operatorMutation.mutate(pendingAction);
        }}
      />
    </div>
  );
}
