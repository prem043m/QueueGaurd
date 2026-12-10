import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Edit3,
  ListOrdered,
  Loader2,
  Pause,
  Play,
  Plus,
  Search,
  Square,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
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
import { ROUTES } from '@/lib/constants';
import { isDriveOrQueueManager } from '@/lib/permissions';
import type {
  OrderingPolicy,
  QueueConfigurationView,
  QueueStatus,
  QueueType,
} from '@/types/queue';

const QUEUE_TYPES: QueueType[] = [
  'GENERIC',
  'COUNTER',
  'APPOINTMENT',
  'WALK_IN',
];
const ORDERING_POLICIES: OrderingPolicy[] = ['FIFO', 'PRIORITY_FIFO'];

const createQueueSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(255, 'Name must be at most 255 characters'),
  description: z
    .string()
    .trim()
    .max(1000, 'Description must be at most 1000 characters')
    .optional(),
  queueCode: z
    .string()
    .trim()
    .min(2, 'Queue code must be at least 2 characters')
    .max(50, 'Queue code must be at most 50 characters'),
  queueType: z.enum(['GENERIC', 'COUNTER', 'APPOINTMENT', 'WALK_IN']),
  orderingPolicy: z.enum(['FIFO', 'PRIORITY_FIFO']),
  maximumCapacity: z.string().optional(),
  priorityEnabled: z.boolean(),
  estimatedServiceDurationSeconds: z.string().optional(),
});

const editQueueSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(255, 'Name must be at most 255 characters'),
  description: z
    .string()
    .trim()
    .max(1000, 'Description must be at most 1000 characters')
    .optional(),
  maximumCapacity: z.string().optional(),
  priorityEnabled: z.boolean(),
  estimatedServiceDurationSeconds: z.string().optional(),
});

type CreateQueueForm = z.infer<typeof createQueueSchema>;
type EditQueueForm = z.infer<typeof editQueueSchema>;
type LifecycleAction = 'open' | 'pause' | 'resume' | 'close';

function parseOptionalInt(val: string | undefined): number | null {
  if (!val || val.trim() === '') return null;
  const parsed = Number(val);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function statusBadgeVariant(status: QueueStatus) {
  switch (status) {
    case 'OPEN':
      return 'success' as const;
    case 'PAUSED':
      return 'warning' as const;
    case 'CLOSED':
    case 'ARCHIVED':
      return 'destructive' as const;
    default:
      return 'secondary' as const;
  }
}

export function QueuesPage() {
  const { selectedOrganizationId, activeRoles, activeOrganization } =
    useOrganization();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const canManage = isDriveOrQueueManager(activeRoles);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedQueueId, setSelectedQueueId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingQueue, setEditingQueue] =
    useState<QueueConfigurationView | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [lifecycleConfirm, setLifecycleConfirm] = useState<{
    queue: QueueConfigurationView;
    action: LifecycleAction;
  } | null>(null);

  const queuesKey = ['organizations', selectedOrganizationId, 'queues'];

  const {
    data: queues = [],
    isLoading,
    error: fetchError,
    refetch,
  } = useQuery({
    queryKey: queuesKey,
    queryFn: () => queuesApi.list(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null,
  });

  const activeQueueId =
    selectedQueueId && queues.some((q) => q.id === selectedQueueId)
      ? selectedQueueId
      : (queues[0]?.id ?? null);

  const statsQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'queues', activeQueueId, 'stats'],
    queryFn: () => queuesApi.getStats(selectedOrganizationId!, activeQueueId!),
    enabled: selectedOrganizationId !== null && activeQueueId !== null,
  });

  const currentQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'queues', activeQueueId, 'current'],
    queryFn: () =>
      queuesApi.getCurrentState(selectedOrganizationId!, activeQueueId!),
    enabled: selectedOrganizationId !== null && activeQueueId !== null,
  });

  const createForm = useForm<CreateQueueForm>({
    resolver: zodResolver(createQueueSchema),
    defaultValues: {
      name: '',
      description: '',
      queueCode: '',
      queueType: 'GENERIC',
      orderingPolicy: 'FIFO',
      maximumCapacity: '',
      priorityEnabled: false,
      estimatedServiceDurationSeconds: '',
    },
  });

  const editForm = useForm<EditQueueForm>({
    resolver: zodResolver(editQueueSchema),
  });

  const createMutation = useMutation({
    mutationFn: (values: CreateQueueForm) =>
      queuesApi.create(selectedOrganizationId!, {
        name: values.name,
        description: values.description || null,
        queueCode: values.queueCode,
        queueType: values.queueType,
        orderingPolicy: values.orderingPolicy,
        maximumCapacity: parseOptionalInt(values.maximumCapacity),
        priorityEnabled: values.priorityEnabled,
        estimatedServiceDurationSeconds: parseOptionalInt(
          values.estimatedServiceDurationSeconds,
        ),
      }),
    onSuccess: (created) => {
      setFormError(null);
      setCreateOpen(false);
      createForm.reset();
      setSelectedQueueId(created.id);
      void queryClient.invalidateQueries({ queryKey: queuesKey });
      addToast({
        title: 'Queue created',
        description: `${created.name} (${created.queueCode}) created in DRAFT status.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError ? err.message : 'Failed to create queue.',
      );
    },
  });

  const editMutation = useMutation({
    mutationFn: ({
      queueId,
      values,
    }: {
      queueId: number;
      values: EditQueueForm;
    }) =>
      queuesApi.update(selectedOrganizationId!, queueId, {
        name: values.name,
        description: values.description || null,
        maximumCapacity: parseOptionalInt(values.maximumCapacity),
        priorityEnabled: values.priorityEnabled,
        estimatedServiceDurationSeconds: parseOptionalInt(
          values.estimatedServiceDurationSeconds,
        ),
      }),
    onSuccess: (updated) => {
      setFormError(null);
      setEditingQueue(null);
      void queryClient.invalidateQueries({ queryKey: queuesKey });
      addToast({
        title: 'Queue updated',
        description: `${updated.name} configuration saved.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError ? err.message : 'Failed to update queue.',
      );
    },
  });

  const lifecycleMutation = useMutation({
    mutationFn: ({
      queueId,
      action,
    }: {
      queueId: number;
      action: LifecycleAction;
    }) => {
      switch (action) {
        case 'open':
          return queuesApi.open(selectedOrganizationId!, queueId);
        case 'pause':
          return queuesApi.pause(selectedOrganizationId!, queueId);
        case 'resume':
          return queuesApi.resume(selectedOrganizationId!, queueId);
        case 'close':
          return queuesApi.close(selectedOrganizationId!, queueId);
      }
    },
    onSuccess: (updated, vars) => {
      setLifecycleConfirm(null);
      void queryClient.invalidateQueries({ queryKey: queuesKey });
      void queryClient.invalidateQueries({
        queryKey: ['organizations', selectedOrganizationId, 'queues', updated.id],
      });
      addToast({
        title: `Queue ${vars.action}d`,
        description: `${updated.name} is now ${updated.status}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setLifecycleConfirm(null);
      setFormError(
        err instanceof ApiError
          ? err.message
          : 'Failed to update queue lifecycle.',
      );
    },
  });

  const filteredQueues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queues.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.queueCode.toLowerCase().includes(q)
      );
    });
  }, [queues, search, statusFilter]);

  const openEditModal = (queue: QueueConfigurationView) => {
    setFormError(null);
    setEditingQueue(queue);
    editForm.reset({
      name: queue.name,
      description: queue.description ?? '',
      maximumCapacity:
        queue.maximumCapacity !== null ? String(queue.maximumCapacity) : '',
      priorityEnabled: queue.priorityEnabled,
      estimatedServiceDurationSeconds:
        queue.estimatedServiceDurationSeconds !== null
          ? String(queue.estimatedServiceDurationSeconds)
          : '',
    });
  };

  if (selectedOrganizationId === null) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization first to view or manage business queues."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Business Queues</h1>
          <p className="text-sm text-muted-foreground">
            Tenant-scoped queues for{' '}
            <span className="font-medium text-foreground">
              {activeOrganization?.name ??
                `Organization #${selectedOrganizationId}`}
            </span>
            .
          </p>
        </div>
        {canManage ? (
          <Button
            type="button"
            onClick={() => {
              setFormError(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Create Queue
          </Button>
        ) : null}
      </div>

      {fetchError ? (
        <ErrorAlert
          title="Could not load queues"
          message={
            fetchError instanceof ApiError
              ? fetchError.message
              : 'Failed to load queues'
          }
          onRetry={() => void refetch()}
        />
      ) : null}

      {formError ? (
        <ErrorAlert title="Operation failed" message={formError} />
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by queue name or code…"
            aria-label="Search queues"
            className="pl-9"
          />
        </div>
        <select
          aria-label="Filter queues by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="ALL">All statuses</option>
          <option value="DRAFT">DRAFT</option>
          <option value="OPEN">OPEN</option>
          <option value="PAUSED">PAUSED</option>
          <option value="CLOSED">CLOSED</option>
          <option value="ARCHIVED">ARCHIVED</option>
        </select>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-3">
          {isLoading ? (
            <>
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </>
          ) : filteredQueues.length === 0 ? (
            <EmptyState
              icon={<ListOrdered className="h-6 w-6" />}
              title="No business queues found"
              description={
                canManage
                  ? 'Create a business queue to start accepting entries.'
                  : 'No queues match your current search or filter.'
              }
            />
          ) : (
            filteredQueues.map((q) => {
              const isSelected = q.id === activeQueueId;
              return (
                <Card
                  key={q.id}
                  className={
                    isSelected ? 'border-primary ring-1 ring-primary' : ''
                  }
                >
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedQueueId(q.id)}
                        className="text-left"
                      >
                        <CardTitle className="text-base hover:underline">
                          {q.name}
                        </CardTitle>
                        <CardDescription>
                          <span className="font-mono">{q.queueCode}</span> ·{' '}
                          {q.queueType} · {q.orderingPolicy}
                        </CardDescription>
                      </button>
                      <Badge variant={statusBadgeVariant(q.status)}>
                        {q.status}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {q.description ? (
                      <p className="text-sm text-muted-foreground">
                        {q.description}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>
                        Capacity:{' '}
                        {q.maximumCapacity !== null
                          ? q.maximumCapacity
                          : 'Unlimited'}
                      </span>
                      <span>·</span>
                      <span>
                        Priority: {q.priorityEnabled ? 'Enabled' : 'Disabled'}
                      </span>
                      {q.estimatedServiceDurationSeconds !== null ? (
                        <>
                          <span>·</span>
                          <span>
                            Est. service: {q.estimatedServiceDurationSeconds}s
                          </span>
                        </>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedQueueId(q.id)}
                      >
                        <Activity className="h-3.5 w-3.5" />
                        Inspect Stats
                      </Button>

                      <Button asChild variant="outline" size="sm">
                        <Link to={`${ROUTES.QUEUE_ENTRIES}?queueId=${q.id}`}>
                          Entries
                        </Link>
                      </Button>

                      {canManage ? (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openEditModal(q)}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit
                          </Button>

                          {q.status === 'DRAFT' ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() =>
                                setLifecycleConfirm({
                                  queue: q,
                                  action: 'open',
                                })
                              }
                            >
                              <Play className="h-3.5 w-3.5" />
                              Open
                            </Button>
                          ) : null}

                          {q.status === 'OPEN' ? (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                setLifecycleConfirm({
                                  queue: q,
                                  action: 'pause',
                                })
                              }
                            >
                              <Pause className="h-3.5 w-3.5" />
                              Pause
                            </Button>
                          ) : null}

                          {q.status === 'PAUSED' ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() =>
                                setLifecycleConfirm({
                                  queue: q,
                                  action: 'resume',
                                })
                              }
                            >
                              <Play className="h-3.5 w-3.5" />
                              Resume
                            </Button>
                          ) : null}

                          {q.status === 'OPEN' || q.status === 'PAUSED' ? (
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              onClick={() =>
                                setLifecycleConfirm({
                                  queue: q,
                                  action: 'close',
                                })
                              }
                            >
                              <Square className="h-3.5 w-3.5" />
                              Close
                            </Button>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Queue Live Snapshot</CardTitle>
              <CardDescription>
                {statsQuery.data
                  ? `${statsQuery.data.queueName} (${statsQuery.data.queueCode})`
                  : 'Select a queue to view statistics'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {activeQueueId === null ? (
                <p className="text-sm text-muted-foreground">
                  No queue selected.
                </p>
              ) : statsQuery.isLoading || currentQuery.isLoading ? (
                <Skeleton className="h-40 w-full" />
              ) : statsQuery.error ? (
                <ErrorAlert
                  title="Stats unavailable"
                  message={
                    statsQuery.error instanceof ApiError
                      ? statsQuery.error.message
                      : 'Failed to load queue stats'
                  }
                />
              ) : statsQuery.data ? (
                <div className="space-y-4 text-sm">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-md border p-2.5">
                      <p className="text-xs text-muted-foreground">Waiting</p>
                      <p className="text-lg font-bold">
                        {statsQuery.data.waitingCount}
                      </p>
                    </div>
                    <div className="rounded-md border p-2.5">
                      <p className="text-xs text-muted-foreground">
                        In Service
                      </p>
                      <p className="text-lg font-bold">
                        {statsQuery.data.inServiceCount}
                      </p>
                    </div>
                    <div className="rounded-md border p-2.5">
                      <p className="text-xs text-muted-foreground">Called</p>
                      <p className="text-lg font-bold">
                        {statsQuery.data.calledCount}
                      </p>
                    </div>
                    <div className="rounded-md border p-2.5">
                      <p className="text-xs text-muted-foreground">Completed</p>
                      <p className="text-lg font-bold">
                        {statsQuery.data.completedCount}
                      </p>
                    </div>
                  </div>

                  {currentQuery.data ? (
                    <div className="space-y-2 rounded-md border bg-muted/30 p-3 text-xs">
                      <p className="font-semibold text-foreground">
                        Current State
                      </p>
                      <p>
                        Serving:{' '}
                        {currentQuery.data.currentlyServing
                          ? `${currentQuery.data.currentlyServing.tokenNumber} (${currentQuery.data.currentlyServing.participantName})`
                          : 'None'}
                      </p>
                      <p>
                        Next:{' '}
                        {currentQuery.data.nextInQueue
                          ? `${currentQuery.data.nextInQueue.tokenNumber} (${currentQuery.data.nextInQueue.participantName})`
                          : 'None'}
                      </p>
                    </div>
                  ) : null}

                  <p className="text-xs text-muted-foreground">
                    Total entries: {statsQuery.data.totalEntries} · Cancelled:{' '}
                    {statsQuery.data.cancelledCount} · No-show:{' '}
                    {statsQuery.data.noShowCount} · Skipped:{' '}
                    {statsQuery.data.skippedCount}
                  </p>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Create Queue Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Business Queue</DialogTitle>
            <DialogDescription>
              New queues start in DRAFT status and must be opened before
              accepting entries.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={createForm.handleSubmit((v) => createMutation.mutate(v))}
            className="space-y-4"
            noValidate
          >
            <div className="space-y-1.5">
              <Label htmlFor="q-name">Name</Label>
              <Input
                id="q-name"
                placeholder="Placement Helpdesk"
                {...createForm.register('name')}
              />
              {createForm.formState.errors.name ? (
                <p className="text-xs text-destructive">
                  {createForm.formState.errors.name.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="q-code">Queue Code</Label>
              <Input
                id="q-code"
                placeholder="PLC-01"
                {...createForm.register('queueCode')}
              />
              {createForm.formState.errors.queueCode ? (
                <p className="text-xs text-destructive">
                  {createForm.formState.errors.queueCode.message}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="q-type">Queue Type</Label>
                <select
                  id="q-type"
                  {...createForm.register('queueType')}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {QUEUE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="q-policy">Ordering Policy</Label>
                <select
                  id="q-policy"
                  {...createForm.register('orderingPolicy')}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {ORDERING_POLICIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="q-cap">Max Capacity (optional)</Label>
                <Input
                  id="q-cap"
                  type="number"
                  min={1}
                  placeholder="Unlimited"
                  {...createForm.register('maximumCapacity')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="q-dur">Est. Duration (sec)</Label>
                <Input
                  id="q-dur"
                  type="number"
                  min={1}
                  placeholder="300"
                  {...createForm.register('estimatedServiceDurationSeconds')}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="q-desc">Description (optional)</Label>
              <Input
                id="q-desc"
                placeholder="Brief queue description"
                {...createForm.register('description')}
              />
            </div>

            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                {...createForm.register('priorityEnabled')}
                className="h-4 w-4 rounded border-input"
              />
              <span>Enable priority ordering</span>
            </label>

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
                  'Create Queue'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Queue Dialog */}
      <Dialog
        open={editingQueue !== null}
        onOpenChange={(open) => {
          if (!open) setEditingQueue(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Queue — {editingQueue?.queueCode}</DialogTitle>
            <DialogDescription>
              Update queue configuration fields supported by the backend.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={editForm.handleSubmit((values) => {
              if (!editingQueue) return;
              editMutation.mutate({ queueId: editingQueue.id, values });
            })}
            className="space-y-4"
            noValidate
          >
            <div className="space-y-1.5">
              <Label htmlFor="eq-name">Name</Label>
              <Input id="eq-name" {...editForm.register('name')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="eq-desc">Description</Label>
              <Input id="eq-desc" {...editForm.register('description')} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="eq-cap">Max Capacity</Label>
                <Input
                  id="eq-cap"
                  type="number"
                  min={1}
                  {...editForm.register('maximumCapacity')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="eq-dur">Est. Duration (sec)</Label>
                <Input
                  id="eq-dur"
                  type="number"
                  min={1}
                  {...editForm.register('estimatedServiceDurationSeconds')}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                {...editForm.register('priorityEnabled')}
                className="h-4 w-4 rounded border-input"
              />
              <span>Enable priority ordering</span>
            </label>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingQueue(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={editMutation.isPending}>
                {editMutation.isPending ? 'Saving…' : 'Save Changes'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Lifecycle Confirmation */}
      <ConfirmDialog
        open={lifecycleConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setLifecycleConfirm(null);
        }}
        title={`Confirm Queue ${lifecycleConfirm?.action.toUpperCase()}`}
        description={`Are you sure you want to ${lifecycleConfirm?.action} "${lifecycleConfirm?.queue.name}" (${lifecycleConfirm?.queue.queueCode})?`}
        confirmLabel={`Confirm ${lifecycleConfirm?.action ?? ''}`}
        variant={
          lifecycleConfirm?.action === 'close' ? 'destructive' : 'default'
        }
        isPending={lifecycleMutation.isPending}
        onConfirm={() => {
          if (!lifecycleConfirm) return;
          lifecycleMutation.mutate({
            queueId: lifecycleConfirm.queue.id,
            action: lifecycleConfirm.action,
          });
        }}
      />
    </div>
  );
}
