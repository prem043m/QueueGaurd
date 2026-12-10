import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Loader2, Plus, Search, Ticket, XCircle } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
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
import { useAuth } from '@/hooks/useAuth';
import { useOrganization } from '@/hooks/useOrganization';
import { formatDateTime } from '@/lib/format';
import { isDriveOrQueueManager } from '@/lib/permissions';
import type { QueueEntryListView, QueueEntryStatus } from '@/types/queue';

const ENTRY_STATUSES: QueueEntryStatus[] = [
  'WAITING',
  'CALLED',
  'IN_SERVICE',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
  'SKIPPED',
];

const createEntrySchema = z.object({
  mode: z.enum(['SELF', 'MEMBER_ID', 'EXTERNAL']),
  participantUserId: z.string().optional(),
  participantName: z
    .string()
    .trim()
    .min(2, 'Participant name must be at least 2 characters')
    .max(255, 'Participant name must be at most 255 characters'),
  participantEmail: z
    .string()
    .trim()
    .email('Enter a valid email')
    .max(255)
    .optional()
    .or(z.literal('')),
  externalReference: z.string().trim().max(255).optional(),
  priority: z.string().optional(),
});

type CreateEntryForm = z.infer<typeof createEntrySchema>;

export function QueueEntriesPage() {
  const { user } = useAuth();
  const { selectedOrganizationId, activeRoles } = useOrganization();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const canManage = isDriveOrQueueManager(activeRoles);

  const initialQueueParam = Number(searchParams.get('queueId'));
  const [statusFilter, setStatusFilter] = useState<QueueEntryStatus | 'ALL'>(
    'ALL',
  );
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const pageSize = 20;

  const [registerOpen, setRegisterOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [inspectEntryId, setInspectEntryId] = useState<number | null>(null);
  const [cancelTarget, setCancelTarget] = useState<QueueEntryListView | null>(
    null,
  );

  const queuesQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'queues'],
    queryFn: () => queuesApi.list(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null,
  });

  const queues = queuesQuery.data ?? [];
  const selectedQueueId = useMemo(() => {
    if (
      !Number.isNaN(initialQueueParam) &&
      queues.some((q) => q.id === initialQueueParam)
    ) {
      return initialQueueParam;
    }
    return queues[0]?.id ?? null;
  }, [initialQueueParam, queues]);

  const entriesKey = [
    'organizations',
    selectedOrganizationId,
    'queues',
    selectedQueueId,
    'entries',
    statusFilter,
    page,
  ];

  const entriesQuery = useQuery({
    queryKey: entriesKey,
    queryFn: () =>
      queuesApi.listEntries(selectedOrganizationId!, selectedQueueId!, {
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        page,
        size: pageSize,
      }),
    enabled: selectedOrganizationId !== null && selectedQueueId !== null,
  });

  const detailQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'queues',
      selectedQueueId,
      'entry-detail',
      inspectEntryId,
    ],
    queryFn: () =>
      queuesApi.getEntry(
        selectedOrganizationId!,
        selectedQueueId!,
        inspectEntryId!,
      ),
    enabled:
      selectedOrganizationId !== null &&
      selectedQueueId !== null &&
      inspectEntryId !== null,
  });

  const positionQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'queues',
      selectedQueueId,
      'entry-position',
      inspectEntryId,
    ],
    queryFn: () =>
      queuesApi.getEntryPosition(
        selectedOrganizationId!,
        selectedQueueId!,
        inspectEntryId!,
      ),
    enabled:
      selectedOrganizationId !== null &&
      selectedQueueId !== null &&
      inspectEntryId !== null,
  });

  const form = useForm<CreateEntryForm>({
    resolver: zodResolver(createEntrySchema),
    defaultValues: {
      mode: 'SELF',
      participantUserId: '',
      participantName: user?.displayName ?? '',
      participantEmail: user?.email ?? '',
      externalReference: '',
      priority: '',
    },
  });

  const mode = form.watch('mode');

  const createMutation = useMutation({
    mutationFn: (values: CreateEntryForm) => {
      let participantUserId: number | null = null;
      if (values.mode === 'SELF') {
        participantUserId = user?.id ?? null;
      } else if (values.mode === 'MEMBER_ID') {
        const parsed = Number(values.participantUserId);
        if (!Number.isInteger(parsed) || parsed <= 0) {
          throw new ApiError('Enter a valid positive participant user ID', 400);
        }
        participantUserId = parsed;
      }
      const priorityNum =
        values.priority && values.priority.trim() !== ''
          ? Number(values.priority)
          : null;
      return queuesApi.createEntry(selectedOrganizationId!, selectedQueueId!, {
        participantUserId,
        participantName: values.participantName,
        participantEmail: values.participantEmail || null,
        externalReference: values.externalReference || null,
        priority: Number.isNaN(priorityNum) ? null : priorityNum,
      });
    },
    onSuccess: (created) => {
      setFormError(null);
      setRegisterOpen(false);
      void queryClient.invalidateQueries({
        queryKey: [
          'organizations',
          selectedOrganizationId,
          'queues',
          selectedQueueId,
          'entries',
        ],
      });
      addToast({
        title: 'Entry registered',
        description: `Token ${created.tokenNumber} issued for ${created.participantName}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError ? err.message : 'Failed to register entry.',
      );
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (entryId: number) =>
      queuesApi.cancelEntry(selectedOrganizationId!, selectedQueueId!, entryId),
    onSuccess: (updated) => {
      setCancelTarget(null);
      void queryClient.invalidateQueries({
        queryKey: [
          'organizations',
          selectedOrganizationId,
          'queues',
          selectedQueueId,
          'entries',
        ],
      });
      addToast({
        title: 'Entry cancelled',
        description: `Token ${updated.tokenNumber} has been cancelled.`,
        variant: 'info',
      });
    },
    onError: (err) => {
      setCancelTarget(null);
      setFormError(
        err instanceof ApiError ? err.message : 'Failed to cancel entry.',
      );
    },
  });

  const entries = entriesQuery.data ?? [];
  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.tokenNumber.toLowerCase().includes(q) ||
        e.participantName.toLowerCase().includes(q),
    );
  }, [entries, search]);

  if (selectedOrganizationId === null) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization first to view queue entries."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Queue Entries</h1>
          <p className="text-sm text-muted-foreground">
            View waiting-list entries, check live position, and register
            participants.
          </p>
        </div>
        {selectedQueueId !== null ? (
          <Button
            type="button"
            onClick={() => {
              setFormError(null);
              form.reset({
                mode: 'SELF',
                participantUserId: '',
                participantName: user?.displayName ?? '',
                participantEmail: user?.email ?? '',
                externalReference: '',
                priority: '',
              });
              setRegisterOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Register Entry
          </Button>
        ) : null}
      </div>

      {formError ? (
        <ErrorAlert title="Action failed" message={formError} />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <select
          aria-label="Select queue"
          value={selectedQueueId ?? ''}
          onChange={(e) => {
            setPage(0);
            setSearchParams({ queueId: e.target.value });
          }}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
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

        <select
          aria-label="Filter entries by status"
          value={statusFilter}
          onChange={(e) => {
            setPage(0);
            setStatusFilter(e.target.value as QueueEntryStatus | 'ALL');
          }}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="ALL">All statuses</option>
          {ENTRY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter token or name…"
            aria-label="Filter queue entries"
            className="pl-9"
          />
        </div>
      </div>

      {entriesQuery.error ? (
        <ErrorAlert
          title="Could not load queue entries"
          message={
            entriesQuery.error instanceof ApiError
              ? entriesQuery.error.message
              : 'Failed to load entries'
          }
          onRetry={() => void entriesQuery.refetch()}
        />
      ) : null}

      {entriesQuery.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : selectedQueueId === null ? (
        <EmptyState
          icon={<Ticket className="h-6 w-6" />}
          title="No queues in this organization"
          description="Create and open a business queue before registering entries."
        />
      ) : filteredEntries.length === 0 ? (
        <EmptyState
          icon={<Ticket className="h-6 w-6" />}
          title="No queue entries found"
          description="No entries match the selected queue, status, or search filter."
        />
      ) : (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Entries List</CardTitle>
            <CardDescription>
              Showing {filteredEntries.length} entries on page {page + 1} (the
              backend returns a plain list without total page counts).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Token</th>
                    <th className="px-4 py-3">Participant</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Priority</th>
                    <th className="px-4 py-3">Joined</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3 font-mono font-semibold">
                        {entry.tokenNumber}
                      </td>
                      <td className="px-4 py-3">{entry.participantName}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline">{entry.status}</Badge>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {entry.priority ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {formatDateTime(entry.joinedAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setInspectEntryId(entry.id)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Details
                          </Button>
                          {entry.status === 'WAITING' ||
                          entry.status === 'CALLED' ? (
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              onClick={() => setCancelTarget(entry)}
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Cancel
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex items-center justify-between">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Previous page
              </Button>
              <span className="text-xs text-muted-foreground">
                Page {page + 1}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={entries.length < pageSize}
                onClick={() => setPage((p) => p + 1)}
              >
                Next page
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Register Entry Dialog */}
      <Dialog open={registerOpen} onOpenChange={setRegisterOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Register Queue Entry</DialogTitle>
            <DialogDescription>
              {canManage
                ? 'Register yourself, another organization member by user ID, or an external participant.'
                : 'Members can register their own account into an open queue.'}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={form.handleSubmit((v) => createMutation.mutate(v))}
            className="space-y-4"
            noValidate
          >
            {canManage ? (
              <div className="space-y-1.5">
                <Label htmlFor="entry-mode">Registration Mode</Label>
                <select
                  id="entry-mode"
                  {...form.register('mode')}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="SELF">Self (User #{user?.id})</option>
                  <option value="MEMBER_ID">Another Member (by User ID)</option>
                  <option value="EXTERNAL">External Participant</option>
                </select>
              </div>
            ) : null}

            {mode === 'MEMBER_ID' && canManage ? (
              <div className="space-y-1.5">
                <Label htmlFor="entry-uid">Participant User ID</Label>
                <Input
                  id="entry-uid"
                  type="number"
                  min={1}
                  placeholder="e.g. 42"
                  {...form.register('participantUserId')}
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="entry-name">Participant Name</Label>
              <Input
                id="entry-name"
                placeholder="Jane Doe"
                {...form.register('participantName')}
              />
              {form.formState.errors.participantName ? (
                <p className="text-xs text-destructive">
                  {form.formState.errors.participantName.message}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="entry-email">Email (optional)</Label>
                <Input
                  id="entry-email"
                  type="email"
                  {...form.register('participantEmail')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="entry-priority">Priority (optional)</Label>
                <Input
                  id="entry-priority"
                  type="number"
                  {...form.register('priority')}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="entry-ext">External Reference (optional)</Label>
              <Input
                id="entry-ext"
                placeholder="Ticket / Roll number"
                {...form.register('externalReference')}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRegisterOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Registering…
                  </>
                ) : (
                  'Register'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Entry Detail & Position Dialog */}
      <Dialog
        open={inspectEntryId !== null}
        onOpenChange={(open) => {
          if (!open) setInspectEntryId(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Entry Details &amp; Position</DialogTitle>
            <DialogDescription>
              Live queue position and participant record.
            </DialogDescription>
          </DialogHeader>
          {detailQuery.isLoading || positionQuery.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : detailQuery.error ? (
            <ErrorAlert
              title="Could not load entry"
              message={
                detailQuery.error instanceof ApiError
                  ? detailQuery.error.message
                  : 'Failed to load entry'
              }
            />
          ) : detailQuery.data ? (
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between rounded-md border p-3">
                <div>
                  <p className="font-mono text-lg font-bold">
                    {detailQuery.data.tokenNumber}
                  </p>
                  <p className="text-muted-foreground">
                    {detailQuery.data.participantName}
                  </p>
                </div>
                <Badge>{detailQuery.data.status}</Badge>
              </div>
              {positionQuery.data ? (
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-md border p-2">
                    <p className="text-xs text-muted-foreground">Position</p>
                    <p className="font-semibold">
                      {positionQuery.data.position ?? '—'}
                    </p>
                  </div>
                  <div className="rounded-md border p-2">
                    <p className="text-xs text-muted-foreground">Ahead</p>
                    <p className="font-semibold">
                      {positionQuery.data.entriesAhead ?? '—'}
                    </p>
                  </div>
                  <div className="rounded-md border p-2">
                    <p className="text-xs text-muted-foreground">
                      Total Waiting
                    </p>
                    <p className="font-semibold">
                      {positionQuery.data.totalWaiting ?? '—'}
                    </p>
                  </div>
                </div>
              ) : null}
              <div className="space-y-1 text-xs text-muted-foreground">
                <p>Email: {detailQuery.data.participantEmail ?? '—'}</p>
                <p>
                  External Ref: {detailQuery.data.externalReference ?? '—'}
                </p>
                <p>Joined: {formatDateTime(detailQuery.data.joinedAt)}</p>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Cancel Entry Confirmation */}
      <ConfirmDialog
        open={cancelTarget !== null}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
        title="Confirm Entry Cancellation"
        description={`Cancel token ${cancelTarget?.tokenNumber} (${cancelTarget?.participantName})? Only the participant or an organization/queue manager can cancel this entry.`}
        confirmLabel="Cancel Entry"
        variant="destructive"
        isPending={cancelMutation.isPending}
        onConfirm={() => {
          if (!cancelTarget) return;
          cancelMutation.mutate(cancelTarget.id);
        }}
      />
    </div>
  );
}
