import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Briefcase,
  Edit3,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { drivesApi } from '@/api/drives';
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
import { formatDateTime } from '@/lib/format';
import { isDriveOrQueueManager, isMember } from '@/lib/permissions';
import type { PlacementDriveStatus, PlacementDriveView } from '@/types/phase3';

const DRIVE_STATUSES: PlacementDriveStatus[] = [
  'DRAFT',
  'PUBLISHED',
  'REGISTRATION_OPEN',
  'REGISTRATION_CLOSED',
  'STARTED',
  'COMPLETED',
  'CANCELLED',
];

type DriveTransitionAction =
  | 'publish'
  | 'open'
  | 'close'
  | 'start'
  | 'complete'
  | 'cancel';

const createDriveSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  description: z.string().trim().max(2000).optional(),
  registrationCapacity: z.coerce
    .number({ invalid_type_error: 'Enter a valid capacity' })
    .int()
    .positive('Capacity must be positive'),
  registrationOpensAt: z.string().optional(),
  registrationClosesAt: z.string().optional(),
});

const editDriveSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(255),
  description: z.string().trim().max(2000).optional(),
  registrationOpensAt: z.string().optional(),
  registrationClosesAt: z.string().optional(),
});

const capacitySchema = z.object({
  capacity: z.coerce
    .number({ invalid_type_error: 'Enter a valid capacity' })
    .int()
    .positive('Capacity must be positive'),
});

type CreateDriveForm = z.infer<typeof createDriveSchema>;
type EditDriveForm = z.infer<typeof editDriveSchema>;
type CapacityForm = z.infer<typeof capacitySchema>;

function toIsoOrNull(localDateTime: string | undefined): string | null {
  if (!localDateTime || localDateTime.trim() === '') return null;
  const d = new Date(localDateTime);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 16);
}

function driveStatusVariant(status: PlacementDriveStatus) {
  switch (status) {
    case 'REGISTRATION_OPEN':
    case 'STARTED':
      return 'success' as const;
    case 'PUBLISHED':
    case 'REGISTRATION_CLOSED':
      return 'warning' as const;
    case 'CANCELLED':
      return 'destructive' as const;
    default:
      return 'secondary' as const;
  }
}

function availableTransitions(
  status: PlacementDriveStatus,
): { action: DriveTransitionAction; label: string; destructive?: boolean }[] {
  switch (status) {
    case 'DRAFT':
      return [
        { action: 'publish', label: 'Publish' },
        { action: 'cancel', label: 'Cancel', destructive: true },
      ];
    case 'PUBLISHED':
      return [
        { action: 'open', label: 'Open Registration' },
        { action: 'cancel', label: 'Cancel', destructive: true },
      ];
    case 'REGISTRATION_OPEN':
      return [
        { action: 'close', label: 'Close Registration' },
        { action: 'cancel', label: 'Cancel', destructive: true },
      ];
    case 'REGISTRATION_CLOSED':
      return [
        { action: 'start', label: 'Start Drive' },
        { action: 'cancel', label: 'Cancel', destructive: true },
      ];
    case 'STARTED':
      return [
        { action: 'complete', label: 'Complete Drive' },
        { action: 'cancel', label: 'Cancel', destructive: true },
      ];
    default:
      return [];
  }
}

export function DrivesPage() {
  const { selectedOrganizationId, activeRoles, activeOrganization } =
    useOrganization();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const canManage = isDriveOrQueueManager(activeRoles);
  const memberRole = isMember(activeRoles);

  const [statusFilter, setStatusFilter] = useState<
    PlacementDriveStatus | 'ALL'
  >('ALL');
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingDrive, setEditingDrive] = useState<PlacementDriveView | null>(
    null,
  );
  const [capacityDrive, setCapacityDrive] = useState<PlacementDriveView | null>(
    null,
  );
  const [transitionConfirm, setTransitionConfirm] = useState<{
    drive: PlacementDriveView;
    action: DriveTransitionAction;
    label: string;
    destructive?: boolean;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const drivesKey = [
    'organizations',
    selectedOrganizationId,
    'drives',
    statusFilter,
  ];

  const {
    data: drives = [],
    isLoading,
    error: fetchError,
    refetch,
  } = useQuery({
    queryKey: drivesKey,
    queryFn: () =>
      drivesApi.listDrives(
        selectedOrganizationId!,
        statusFilter === 'ALL' ? undefined : statusFilter,
      ),
    enabled: selectedOrganizationId !== null,
  });

  const createForm = useForm<CreateDriveForm>({
    resolver: zodResolver(createDriveSchema),
    defaultValues: {
      name: '',
      description: '',
      registrationCapacity: 50,
      registrationOpensAt: '',
      registrationClosesAt: '',
    },
  });

  const editForm = useForm<EditDriveForm>({
    resolver: zodResolver(editDriveSchema),
  });

  const capForm = useForm<CapacityForm>({
    resolver: zodResolver(capacitySchema),
  });

  const invalidateDrives = () => {
    void queryClient.invalidateQueries({
      queryKey: ['organizations', selectedOrganizationId, 'drives'],
    });
  };

  const createMutation = useMutation({
    mutationFn: (v: CreateDriveForm) =>
      drivesApi.createDrive(selectedOrganizationId!, {
        name: v.name,
        description: v.description || null,
        registrationCapacity: v.registrationCapacity,
        registrationOpensAt: toIsoOrNull(v.registrationOpensAt),
        registrationClosesAt: toIsoOrNull(v.registrationClosesAt),
      }),
    onSuccess: (created) => {
      setFormError(null);
      setCreateOpen(false);
      createForm.reset();
      invalidateDrives();
      addToast({
        title: 'Placement drive created',
        description: `${created.name} created in DRAFT status.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError ? err.message : 'Failed to create drive.',
      );
    },
  });

  const editMutation = useMutation({
    mutationFn: ({ id, v }: { id: number; v: EditDriveForm }) =>
      drivesApi.updateDrive(selectedOrganizationId!, id, {
        name: v.name,
        description: v.description || null,
        registrationOpensAt: toIsoOrNull(v.registrationOpensAt),
        registrationClosesAt: toIsoOrNull(v.registrationClosesAt),
      }),
    onSuccess: (updated) => {
      setFormError(null);
      setEditingDrive(null);
      invalidateDrives();
      addToast({
        title: 'Placement drive updated',
        description: `${updated.name} details saved.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError ? err.message : 'Failed to update drive.',
      );
    },
  });

  const capacityMutation = useMutation({
    mutationFn: ({ id, capacity }: { id: number; capacity: number }) =>
      drivesApi.updateCapacity(selectedOrganizationId!, id, { capacity }),
    onSuccess: (updated) => {
      setFormError(null);
      setCapacityDrive(null);
      invalidateDrives();
      addToast({
        title: 'Capacity updated',
        description: `${updated.name} capacity set to ${updated.registrationCapacity}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setFormError(
        err instanceof ApiError ? err.message : 'Failed to update capacity.',
      );
    },
  });

  const transitionMutation = useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: number;
      action: DriveTransitionAction;
    }) => drivesApi.transitionDrive(selectedOrganizationId!, id, action),
    onSuccess: (updated) => {
      setFormError(null);
      setTransitionConfirm(null);
      invalidateDrives();
      addToast({
        title: 'Drive status updated',
        description: `${updated.name} is now ${updated.status}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setTransitionConfirm(null);
      setFormError(
        err instanceof ApiError ? err.message : 'Failed to transition drive.',
      );
    },
  });

  const filteredDrives = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return drives;
    return drives.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        (d.description ?? '').toLowerCase().includes(q),
    );
  }, [drives, search]);

  if (selectedOrganizationId === null) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization first to view placement drives."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Placement Drives
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage recruitment drives for{' '}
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
            Create Drive
          </Button>
        ) : null}
      </div>

      {fetchError ? (
        <ErrorAlert
          title="Could not load placement drives"
          message={
            fetchError instanceof ApiError
              ? fetchError.message
              : 'Failed to load placement drives'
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
            placeholder="Search placement drives…"
            aria-label="Search placement drives"
            className="pl-9"
          />
        </div>
        <select
          aria-label="Filter drives by status"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as PlacementDriveStatus | 'ALL')
          }
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="ALL">All statuses</option>
          {DRIVE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : filteredDrives.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-6 w-6" />}
          title="No placement drives found"
          description={
            canManage
              ? 'Create a placement drive to begin recruiting candidates.'
              : 'No placement drives match your current filter.'
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredDrives.map((drive) => {
            const transitions = canManage
              ? availableTransitions(drive.status)
              : [];
            return (
              <Card key={drive.id}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{drive.name}</CardTitle>
                      <CardDescription>
                        Capacity: {drive.registrationCapacity} · Drive #
                        {drive.id}
                      </CardDescription>
                    </div>
                    <Badge variant={driveStatusVariant(drive.status)}>
                      {drive.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {drive.description ? (
                    <p className="text-sm text-muted-foreground">
                      {drive.description}
                    </p>
                  ) : null}

                  <div className="text-xs text-muted-foreground space-y-0.5">
                    <p>
                      Opens:{' '}
                      {drive.registrationOpensAt
                        ? formatDateTime(drive.registrationOpensAt)
                        : 'Immediate / Unset'}
                    </p>
                    <p>
                      Closes:{' '}
                      {drive.registrationClosesAt
                        ? formatDateTime(drive.registrationClosesAt)
                        : 'Unset'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {memberRole && drive.status === 'REGISTRATION_OPEN' ? (
                      <Button asChild size="sm">
                        <Link to={`${ROUTES.APPLICATIONS}?driveId=${drive.id}`}>
                          Apply
                        </Link>
                      </Button>
                    ) : null}

                    <Button asChild variant="outline" size="sm">
                      <Link to={`${ROUTES.ROUNDS}?driveId=${drive.id}`}>
                        Interview Rounds
                      </Link>
                    </Button>

                    {canManage ? (
                      <>
                        <Button asChild variant="outline" size="sm">
                          <Link
                            to={`${ROUTES.APPLICATIONS}?driveId=${drive.id}`}
                          >
                            Applications
                          </Link>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setFormError(null);
                            setEditingDrive(drive);
                            editForm.reset({
                              name: drive.name,
                              description: drive.description ?? '',
                              registrationOpensAt: toLocalInput(
                                drive.registrationOpensAt,
                              ),
                              registrationClosesAt: toLocalInput(
                                drive.registrationClosesAt,
                              ),
                            });
                          }}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setFormError(null);
                            setCapacityDrive(drive);
                            capForm.reset({
                              capacity: drive.registrationCapacity,
                            });
                          }}
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          Capacity
                        </Button>
                        {transitions.map((t) => (
                          <Button
                            key={t.action}
                            type="button"
                            size="sm"
                            variant={t.destructive ? 'destructive' : 'default'}
                            onClick={() =>
                              setTransitionConfirm({
                                drive,
                                action: t.action,
                                label: t.label,
                                destructive: t.destructive,
                              })
                            }
                          >
                            {t.label}
                          </Button>
                        ))}
                      </>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Drive Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Placement Drive</DialogTitle>
            <DialogDescription>
              New drives start in DRAFT status.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={createForm.handleSubmit((v) => createMutation.mutate(v))}
            className="space-y-4"
            noValidate
          >
            <div className="space-y-1.5">
              <Label htmlFor="drive-name">Drive Name</Label>
              <Input
                id="drive-name"
                placeholder="2026 Campus Hiring"
                {...createForm.register('name')}
              />
              {createForm.formState.errors.name ? (
                <p className="text-xs text-destructive">
                  {createForm.formState.errors.name.message}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="drive-cap">Registration Capacity</Label>
              <Input
                id="drive-cap"
                type="number"
                min={1}
                {...createForm.register('registrationCapacity')}
              />
              {createForm.formState.errors.registrationCapacity ? (
                <p className="text-xs text-destructive">
                  {createForm.formState.errors.registrationCapacity.message}
                </p>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="drive-opens">Opens At (optional)</Label>
                <Input
                  id="drive-opens"
                  type="datetime-local"
                  {...createForm.register('registrationOpensAt')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drive-closes">Closes At (optional)</Label>
                <Input
                  id="drive-closes"
                  type="datetime-local"
                  {...createForm.register('registrationClosesAt')}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="drive-desc">Description (optional)</Label>
              <Input
                id="drive-desc"
                placeholder="Roles, eligibility notes…"
                {...createForm.register('description')}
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
                  'Create Drive'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Drive Dialog */}
      <Dialog
        open={editingDrive !== null}
        onOpenChange={(open) => {
          if (!open) setEditingDrive(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Placement Drive</DialogTitle>
            <DialogDescription>{editingDrive?.name}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={editForm.handleSubmit((v) => {
              if (!editingDrive) return;
              editMutation.mutate({ id: editingDrive.id, v });
            })}
            className="space-y-4"
            noValidate
          >
            <div className="space-y-1.5">
              <Label htmlFor="ed-name">Drive Name</Label>
              <Input id="ed-name" {...editForm.register('name')} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ed-opens">Opens At</Label>
                <Input
                  id="ed-opens"
                  type="datetime-local"
                  {...editForm.register('registrationOpensAt')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ed-closes">Closes At</Label>
                <Input
                  id="ed-closes"
                  type="datetime-local"
                  {...editForm.register('registrationClosesAt')}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ed-desc">Description</Label>
              <Input id="ed-desc" {...editForm.register('description')} />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingDrive(null)}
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

      {/* Capacity Dialog */}
      <Dialog
        open={capacityDrive !== null}
        onOpenChange={(open) => {
          if (!open) setCapacityDrive(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update Registration Capacity</DialogTitle>
            <DialogDescription>{capacityDrive?.name}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={capForm.handleSubmit((v) => {
              if (!capacityDrive) return;
              capacityMutation.mutate({
                id: capacityDrive.id,
                capacity: v.capacity,
              });
            })}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="cap-input">Capacity</Label>
              <Input
                id="cap-input"
                type="number"
                min={1}
                {...capForm.register('capacity')}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCapacityDrive(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={capacityMutation.isPending}>
                Update Capacity
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Transition Confirmation */}
      <ConfirmDialog
        open={transitionConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setTransitionConfirm(null);
        }}
        title={`Confirm: ${transitionConfirm?.label ?? ''}`}
        description={`Execute "${transitionConfirm?.label}" on placement drive "${transitionConfirm?.drive.name}"?`}
        confirmLabel={transitionConfirm?.label ?? 'Confirm'}
        variant={transitionConfirm?.destructive ? 'destructive' : 'default'}
        isPending={transitionMutation.isPending}
        onConfirm={() => {
          if (!transitionConfirm) return;
          transitionMutation.mutate({
            id: transitionConfirm.drive.id,
            action: transitionConfirm.action,
          });
        }}
      />
    </div>
  );
}
