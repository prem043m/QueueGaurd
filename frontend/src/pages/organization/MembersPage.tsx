import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Info, Loader2, Search, Shield, UserPlus, Users } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { organizationsApi } from '@/api/organizations';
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
import { formatDateTime, formatRoleBadge } from '@/lib/format';
import type {
  MembershipStatus,
  MembershipView,
  OrganizationRole,
} from '@/types/organization';

const ALL_ROLES: OrganizationRole[] = [
  'ORG_ADMIN',
  'QUEUE_MANAGER',
  'INTERVIEWER',
  'MEMBER',
];

const ALL_STATUSES: MembershipStatus[] = ['ACTIVE', 'SUSPENDED', 'INACTIVE'];

const addMemberSchema = z.object({
  userId: z.coerce
    .number({ invalid_type_error: 'Enter a valid numeric user ID' })
    .int('User ID must be an integer')
    .positive('User ID must be positive'),
  roles: z
    .array(z.enum(['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER', 'MEMBER']))
    .min(1, 'Select at least one role'),
});

type AddMemberFormValues = z.infer<typeof addMemberSchema>;

export function MembersPage() {
  const { user } = useAuth();
  const { selectedOrganizationId, activeOrganization } = useOrganization();
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [addError, setAddError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Role edit dialog state
  const [editingRolesFor, setEditingRolesFor] =
    useState<MembershipView | null>(null);
  const [pendingRoles, setPendingRoles] = useState<OrganizationRole[]>([]);
  const [confirmRolesOpen, setConfirmRolesOpen] = useState(false);

  // Status change confirmation state
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    member: MembershipView;
    nextStatus: MembershipStatus;
  } | null>(null);

  const membersQueryKey = ['organizations', selectedOrganizationId, 'members'];

  const {
    data: members = [],
    isLoading,
    error: fetchError,
    refetch,
  } = useQuery({
    queryKey: membersQueryKey,
    queryFn: () => organizationsApi.listMembers(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null,
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<AddMemberFormValues>({
    resolver: zodResolver(addMemberSchema),
    defaultValues: {
      userId: undefined as unknown as number,
      roles: ['MEMBER'],
    },
  });

  const selectedAddRoles = watch('roles');

  const toggleAddRole = (role: OrganizationRole) => {
    const exists = selectedAddRoles.includes(role);
    const next = exists
      ? selectedAddRoles.filter((r) => r !== role)
      : [...selectedAddRoles, role];
    setValue('roles', next, { shouldValidate: true });
  };

  const addMutation = useMutation({
    mutationFn: (values: AddMemberFormValues) =>
      organizationsApi.addMember(selectedOrganizationId!, {
        userId: values.userId,
        roles: values.roles,
      }),
    onSuccess: (created) => {
      setAddError(null);
      reset({ userId: undefined as unknown as number, roles: ['MEMBER'] });
      void queryClient.invalidateQueries({ queryKey: membersQueryKey });
      addToast({
        title: 'Member added',
        description: `User #${created.userId} added to ${activeOrganization?.name ?? 'organization'}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setAddError(
        err instanceof ApiError ? err.message : 'Failed to add member.',
      );
    },
  });

  const updateRolesMutation = useMutation({
    mutationFn: ({
      memberId,
      roles,
    }: {
      memberId: number;
      roles: OrganizationRole[];
    }) =>
      organizationsApi.updateMemberRoles(selectedOrganizationId!, memberId, {
        roles,
      }),
    onSuccess: (updated) => {
      setActionError(null);
      setConfirmRolesOpen(false);
      setEditingRolesFor(null);
      void queryClient.invalidateQueries({ queryKey: membersQueryKey });
      addToast({
        title: 'Roles updated',
        description: `Updated roles for User #${updated.userId}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setConfirmRolesOpen(false);
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to update roles.',
      );
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({
      memberId,
      status,
    }: {
      memberId: number;
      status: MembershipStatus;
    }) =>
      organizationsApi.updateMemberStatus(selectedOrganizationId!, memberId, {
        status,
      }),
    onSuccess: (updated) => {
      setActionError(null);
      setPendingStatusChange(null);
      void queryClient.invalidateQueries({ queryKey: membersQueryKey });
      addToast({
        title: 'Membership status updated',
        description: `User #${updated.userId} is now ${updated.status}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setPendingStatusChange(null);
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to update status.',
      );
    },
  });

  const filteredMembers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return members.filter((m) => {
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(m.userId).includes(q) ||
        String(m.id).includes(q) ||
        m.roles.some((r) => r.toLowerCase().includes(q))
      );
    });
  }, [members, searchTerm, statusFilter]);

  const openRoleEditor = (member: MembershipView) => {
    setEditingRolesFor(member);
    setPendingRoles([...member.roles]);
    setActionError(null);
  };

  const togglePendingRole = (role: OrganizationRole) => {
    setPendingRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    );
  };

  if (selectedOrganizationId === null) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization first to manage its members."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Organization Members
        </h1>
        <p className="text-sm text-muted-foreground">
          Manage memberships and roles for{' '}
          <span className="font-medium text-foreground">
            {activeOrganization?.name ?? `Organization #${selectedOrganizationId}`}
          </span>
          .
        </p>
      </div>

      <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div>
          <span className="font-medium text-foreground">
            Paste-User-ID workflow:
          </span>{' '}
          The backend does not currently expose a user directory search or email
          invitation API. Ask the user for their numeric User ID (shown on their
          Dashboard / Organizations page) and paste it below. Administrators
          cannot modify their own roles or membership status.
        </div>
      </div>

      {fetchError ? (
        <ErrorAlert
          title="Could not load members"
          message={
            fetchError instanceof ApiError
              ? fetchError.message
              : 'Failed to load members'
          }
          onRetry={() => void refetch()}
        />
      ) : null}

      {actionError ? (
        <ErrorAlert title="Action failed" message={actionError} />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter by user ID or role…"
                aria-label="Filter members"
                className="pl-9"
              />
            </div>
            <select
              aria-label="Filter by membership status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="ALL">All statuses</option>
              {ALL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : filteredMembers.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="No matching members"
              description="No organization memberships match your current filter."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">User ID</th>
                    <th className="px-4 py-3">Roles</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Joined</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredMembers.map((member) => {
                    const isSelf = member.userId === user?.id;
                    return (
                      <tr key={member.id} className="hover:bg-muted/30">
                        <td className="px-4 py-3 font-mono font-medium">
                          #{member.userId}
                          {isSelf ? (
                            <Badge variant="secondary" className="ml-2">
                              You
                            </Badge>
                          ) : null}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {member.roles.map((role) => (
                              <Badge key={role} variant="outline">
                                {formatRoleBadge(role)}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              member.status === 'ACTIVE'
                                ? 'success'
                                : member.status === 'SUSPENDED'
                                  ? 'warning'
                                  : 'secondary'
                            }
                          >
                            {member.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          {formatDateTime(member.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isSelf}
                              title={
                                isSelf
                                  ? 'Administrators cannot alter their own roles'
                                  : 'Edit roles'
                              }
                              onClick={() => openRoleEditor(member)}
                            >
                              <Shield className="h-3.5 w-3.5" />
                              Roles
                            </Button>
                            <select
                              aria-label={`Change status for user ${member.userId}`}
                              value={member.status}
                              disabled={isSelf}
                              title={
                                isSelf
                                  ? 'Administrators cannot alter their own membership'
                                  : 'Change membership status'
                              }
                              onChange={(e) => {
                                const nextStatus = e.target
                                  .value as MembershipStatus;
                                if (nextStatus !== member.status) {
                                  setPendingStatusChange({ member, nextStatus });
                                }
                              }}
                              className="h-9 rounded-md border border-input bg-background px-2 text-xs disabled:opacity-50"
                            >
                              {ALL_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserPlus className="h-4 w-4" />
                Add Member by User ID
              </CardTitle>
              <CardDescription>
                Assign one or more roles to an existing QueueGuard user ID.
              </CardDescription>
            </CardHeader>
            <form
              onSubmit={handleSubmit((values) => addMutation.mutate(values))}
              noValidate
            >
              <CardContent className="space-y-4">
                {addError ? (
                  <ErrorAlert title="Could not add member" message={addError} />
                ) : null}

                <div className="space-y-1.5">
                  <Label htmlFor="add-member-user-id">Numeric User ID</Label>
                  <Input
                    id="add-member-user-id"
                    type="number"
                    min={1}
                    placeholder="e.g. 42"
                    {...register('userId')}
                  />
                  {errors.userId ? (
                    <p className="text-xs text-destructive">
                      {errors.userId.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <Label>Roles</Label>
                  <div className="space-y-2 rounded-md border p-3">
                    {ALL_ROLES.map((role) => (
                      <label
                        key={role}
                        className="flex items-center gap-2.5 text-sm cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedAddRoles.includes(role)}
                          onChange={() => toggleAddRole(role)}
                          className="h-4 w-4 rounded border-input"
                        />
                        <span>{formatRoleBadge(role)}</span>
                      </label>
                    ))}
                  </div>
                  {errors.roles ? (
                    <p className="text-xs text-destructive">
                      {errors.roles.message}
                    </p>
                  ) : null}
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={addMutation.isPending}
                >
                  {addMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Adding member…
                    </>
                  ) : (
                    'Add Member'
                  )}
                </Button>
              </CardContent>
            </form>
          </Card>
        </div>
      </div>

      {/* Role selection modal */}
      <Dialog
        open={editingRolesFor !== null && !confirmRolesOpen}
        onOpenChange={(open) => {
          if (!open) setEditingRolesFor(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Edit Roles — User #{editingRolesFor?.userId}
            </DialogTitle>
            <DialogDescription>
              Select at least one role for this member. Changes require
              confirmation.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            {ALL_ROLES.map((role) => (
              <label
                key={role}
                className="flex items-center gap-2.5 rounded-md border p-2.5 text-sm cursor-pointer hover:bg-muted/40"
              >
                <input
                  type="checkbox"
                  checked={pendingRoles.includes(role)}
                  onChange={() => togglePendingRole(role)}
                  className="h-4 w-4 rounded border-input"
                />
                <span>{formatRoleBadge(role)}</span>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingRolesFor(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={pendingRoles.length === 0}
              onClick={() => setConfirmRolesOpen(true)}
            >
              Review &amp; Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Role change confirmation */}
      <ConfirmDialog
        open={confirmRolesOpen && editingRolesFor !== null}
        onOpenChange={setConfirmRolesOpen}
        title="Confirm Role Update"
        description={`Update roles for User #${editingRolesFor?.userId} to: ${pendingRoles.map(formatRoleBadge).join(', ')}?`}
        confirmLabel="Update Roles"
        isPending={updateRolesMutation.isPending}
        onConfirm={() => {
          if (!editingRolesFor) return;
          updateRolesMutation.mutate({
            memberId: editingRolesFor.id,
            roles: pendingRoles,
          });
        }}
      />

      {/* Status change confirmation */}
      <ConfirmDialog
        open={pendingStatusChange !== null}
        onOpenChange={(open) => {
          if (!open) setPendingStatusChange(null);
        }}
        title="Confirm Membership Status Change"
        description={`Change membership status for User #${pendingStatusChange?.member.userId} from ${pendingStatusChange?.member.status} to ${pendingStatusChange?.nextStatus}?`}
        confirmLabel="Update Status"
        variant={
          pendingStatusChange?.nextStatus === 'SUSPENDED' ||
          pendingStatusChange?.nextStatus === 'INACTIVE'
            ? 'destructive'
            : 'default'
        }
        isPending={updateStatusMutation.isPending}
        onConfirm={() => {
          if (!pendingStatusChange) return;
          updateStatusMutation.mutate({
            memberId: pendingStatusChange.member.id,
            status: pendingStatusChange.nextStatus,
          });
        }}
      />
    </div>
  );
}
