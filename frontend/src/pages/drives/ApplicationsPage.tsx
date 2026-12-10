import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  FileText,
  Send,
  User,
  XCircle,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { candidatesApi } from '@/api/candidates';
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
import type {
  CandidateApplicationView,
  EligibilityStatus,
} from '@/types/phase3';

export function ApplicationsPage() {
  const { selectedOrganizationId, activeRoles } = useOrganization();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const canManage = isDriveOrQueueManager(activeRoles);
  const memberRole = isMember(activeRoles);

  const initialDriveId = Number(searchParams.get('driveId'));
  const [actionError, setActionError] = useState<string | null>(null);
  const [viewProfileId, setViewProfileId] = useState<number | null>(null);
  const [eligibilityTarget, setEligibilityTarget] =
    useState<CandidateApplicationView | null>(null);
  const [eligibilityStatus, setEligibilityStatus] =
    useState<EligibilityStatus>('ELIGIBLE');
  const [eligibilityReason, setEligibilityReason] = useState('');

  const [confirmAppAction, setConfirmAppAction] = useState<{
    app: CandidateApplicationView;
    action: 'accept' | 'reject' | 'withdraw';
  } | null>(null);
  const [withdrawReason, setWithdrawReason] = useState('');

  const drivesQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'drives', 'ALL'],
    queryFn: () => drivesApi.listDrives(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null,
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

  const myProfileQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'profile', 'me'],
    queryFn: () => candidatesApi.getMyProfile(selectedOrganizationId!),
    enabled: selectedOrganizationId !== null && memberRole,
  });

  const myAppsQuery = useQuery({
    queryKey: ['organizations', selectedOrganizationId, 'applications', 'me'],
    queryFn: () => candidatesApi.listMyApplications(selectedOrganizationId!),
    enabled:
      selectedOrganizationId !== null &&
      memberRole &&
      Boolean(myProfileQuery.data),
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

  const profileDetailQuery = useQuery({
    queryKey: [
      'organizations',
      selectedOrganizationId,
      'profile',
      viewProfileId,
    ],
    queryFn: () =>
      candidatesApi.getProfile(selectedOrganizationId!, viewProfileId!),
    enabled: selectedOrganizationId !== null && viewProfileId !== null,
  });

  const invalidateApps = () => {
    void queryClient.invalidateQueries({
      queryKey: ['organizations', selectedOrganizationId, 'applications'],
    });
    void queryClient.invalidateQueries({
      queryKey: ['organizations', selectedOrganizationId, 'drives'],
    });
  };

  const applyMutation = useMutation({
    mutationFn: (driveId: number) => {
      if (!myProfileQuery.data) {
        throw new ApiError(
          'Create your candidate profile before applying to a drive',
          400,
        );
      }
      return candidatesApi.submitApplication(selectedOrganizationId!, driveId, {
        candidateProfileId: myProfileQuery.data.id,
      });
    },
    onSuccess: (created) => {
      setActionError(null);
      invalidateApps();
      addToast({
        title: 'Application submitted',
        description: `Application #${created.applicationNumber} submitted.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to submit application.',
      );
    },
  });

  const eligibilityMutation = useMutation({
    mutationFn: () =>
      candidatesApi.updateEligibility(
        selectedOrganizationId!,
        eligibilityTarget!.id,
        {
          eligibilityStatus,
          reason: eligibilityReason.trim() || null,
        },
      ),
    onSuccess: (updated) => {
      setActionError(null);
      setEligibilityTarget(null);
      setEligibilityReason('');
      invalidateApps();
      addToast({
        title: 'Eligibility updated',
        description: `Application #${updated.applicationNumber} marked ${updated.eligibilityStatus}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setEligibilityTarget(null);
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to update eligibility.',
      );
    },
  });

  const decisionMutation = useMutation({
    mutationFn: ({
      id,
      action,
      reason,
    }: {
      id: number;
      action: 'accept' | 'reject' | 'withdraw';
      reason?: string;
    }) => {
      switch (action) {
        case 'accept':
          return candidatesApi.acceptApplication(selectedOrganizationId!, id);
        case 'reject':
          return candidatesApi.rejectApplication(selectedOrganizationId!, id);
        case 'withdraw':
          return candidatesApi.withdrawApplication(selectedOrganizationId!, id, {
            reason: reason?.trim() || null,
          });
      }
    },
    onSuccess: (updated, vars) => {
      setActionError(null);
      setConfirmAppAction(null);
      setWithdrawReason('');
      invalidateApps();
      addToast({
        title: `Application ${vars.action}ed`,
        description: `Application #${updated.applicationNumber} is now ${updated.applicationStatus}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setConfirmAppAction(null);
      setActionError(
        err instanceof ApiError ? err.message : 'Application action failed.',
      );
    },
  });

  if (selectedOrganizationId === null) {
    return (
      <EmptyState
        title="No organization selected"
        description="Select an organization first to view applications."
      />
    );
  }

  const openDrives = drives.filter((d) => d.status === 'REGISTRATION_OPEN');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Candidate Applications
        </h1>
        <p className="text-sm text-muted-foreground">
          {canManage
            ? 'Review drive applications, verify eligibility, and accept or reject candidates.'
            : 'Apply to open placement drives and track your application status.'}
        </p>
      </div>

      {actionError ? (
        <ErrorAlert title="Action failed" message={actionError} />
      ) : null}

      {/* Member self-service application section */}
      {memberRole ? (
        <div className="space-y-4">
          {!myProfileQuery.isLoading && !myProfileQuery.data ? (
            <EmptyState
              icon={<User className="h-6 w-6" />}
              title="Candidate profile required"
              description="Create your candidate profile before submitting drive applications."
              action={
                <Button asChild>
                  <Link to={ROUTES.PROFILE}>Create Candidate Profile</Link>
                </Button>
              }
            />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Apply to Open Placement Drives
                </CardTitle>
                <CardDescription>
                  Applying with profile #{myProfileQuery.data?.id} (
                  {myProfileQuery.data?.studentName})
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {openDrives.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No placement drives currently have registration open.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {openDrives.map((d) => (
                      <Button
                        key={d.id}
                        type="button"
                        size="sm"
                        disabled={applyMutation.isPending}
                        onClick={() => applyMutation.mutate(d.id)}
                      >
                        <Send className="h-3.5 w-3.5" />
                        Apply to {d.name}
                      </Button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">My Applications</CardTitle>
            </CardHeader>
            <CardContent>
              {myAppsQuery.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : (myAppsQuery.data ?? []).length === 0 ? (
                <EmptyState
                  icon={<FileText className="h-6 w-6" />}
                  title="No applications submitted yet"
                  description="Apply to an open placement drive above to see your applications here."
                />
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5">App #</th>
                        <th className="px-4 py-2.5">Drive ID</th>
                        <th className="px-4 py-2.5">Eligibility</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5">Applied</th>
                        <th className="px-4 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(myAppsQuery.data ?? []).map((app) => (
                        <tr key={app.id}>
                          <td className="px-4 py-2.5 font-mono">
                            #{app.applicationNumber}
                          </td>
                          <td className="px-4 py-2.5">
                            Drive #{app.placementDriveId}
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge variant="outline">
                              {app.eligibilityStatus}
                            </Badge>
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge>{app.applicationStatus}</Badge>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground">
                            {formatDateTime(app.appliedAt)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {app.applicationStatus === 'SUBMITTED' ||
                            app.applicationStatus === 'ACCEPTED' ? (
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                onClick={() =>
                                  setConfirmAppAction({
                                    app,
                                    action: 'withdraw',
                                  })
                                }
                              >
                                Withdraw
                              </Button>
                            ) : null}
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
      ) : null}

      {/* Manager drive applications section */}
      {canManage ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">
                Drive Applications (Manager)
              </CardTitle>
              <CardDescription>
                Review eligibility and accept or reject candidate applications.
              </CardDescription>
            </div>
            <select
              aria-label="Select placement drive"
              value={selectedDriveId ?? ''}
              onChange={(e) => setSearchParams({ driveId: e.target.value })}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              {drives.length === 0 ? (
                <option value="">No drives available</option>
              ) : (
                drives.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.status})
                  </option>
                ))
              )}
            </select>
          </CardHeader>
          <CardContent>
            {driveAppsQuery.isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : driveAppsQuery.error ? (
              <ErrorAlert
                title="Could not load drive applications"
                message={
                  driveAppsQuery.error instanceof ApiError
                    ? driveAppsQuery.error.message
                    : 'Failed to load applications'
                }
              />
            ) : (driveAppsQuery.data ?? []).length === 0 ? (
              <EmptyState
                icon={<FileText className="h-6 w-6" />}
                title="No applications for this drive"
                description="Applications submitted by candidates will appear here."
              />
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5">App #</th>
                      <th className="px-4 py-2.5">User / Profile</th>
                      <th className="px-4 py-2.5">Eligibility</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(driveAppsQuery.data ?? []).map((app) => (
                      <tr key={app.id}>
                        <td className="px-4 py-2.5 font-mono">
                          #{app.applicationNumber}
                        </td>
                        <td className="px-4 py-2.5 text-xs">
                          <Button
                            type="button"
                            variant="link"
                            size="sm"
                            className="h-auto p-0"
                            onClick={() =>
                              setViewProfileId(app.candidateProfileId)
                            }
                          >
                            Profile #{app.candidateProfileId} (User #
                            {app.studentUserId})
                          </Button>
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant="outline">
                            {app.eligibilityStatus}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge>{app.applicationStatus}</Badge>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setEligibilityTarget(app);
                                setEligibilityStatus(app.eligibilityStatus);
                                setEligibilityReason(
                                  app.eligibilityReason ?? '',
                                );
                              }}
                            >
                              Eligibility
                            </Button>
                            {app.applicationStatus === 'SUBMITTED' ? (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() =>
                                    setConfirmAppAction({
                                      app,
                                      action: 'accept',
                                    })
                                  }
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Accept
                                </Button>
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  onClick={() =>
                                    setConfirmAppAction({
                                      app,
                                      action: 'reject',
                                    })
                                  }
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Reject
                                </Button>
                              </>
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

      {/* Profile inspection modal */}
      <Dialog
        open={viewProfileId !== null}
        onOpenChange={(open) => {
          if (!open) setViewProfileId(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Candidate Profile #{viewProfileId}</DialogTitle>
          </DialogHeader>
          {profileDetailQuery.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : profileDetailQuery.data ? (
            <div className="space-y-2 text-sm">
              <p className="font-semibold">
                {profileDetailQuery.data.studentName}
              </p>
              <p className="text-muted-foreground">
                {profileDetailQuery.data.email} ·{' '}
                {profileDetailQuery.data.phone ?? 'No phone'}
              </p>
              <p>
                Dept: {profileDetailQuery.data.department ?? '—'} · Grad:{' '}
                {profileDetailQuery.data.graduationYear ?? '—'} · CGPA:{' '}
                {profileDetailQuery.data.cgpa ?? '—'}
              </p>
              <p className="text-xs text-muted-foreground">
                Skills: {profileDetailQuery.data.skills ?? '—'}
              </p>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Eligibility Dialog */}
      <Dialog
        open={eligibilityTarget !== null}
        onOpenChange={(open) => {
          if (!open) setEligibilityTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Update Eligibility — App #{eligibilityTarget?.applicationNumber}
            </DialogTitle>
            <DialogDescription>
              Set candidate eligibility status and optional reason.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="elig-status">Eligibility Status</Label>
              <select
                id="elig-status"
                value={eligibilityStatus}
                onChange={(e) =>
                  setEligibilityStatus(e.target.value as EligibilityStatus)
                }
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="PENDING">PENDING</option>
                <option value="ELIGIBLE">ELIGIBLE</option>
                <option value="INELIGIBLE">INELIGIBLE</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="elig-reason">Reason (optional)</Label>
              <Input
                id="elig-reason"
                value={eligibilityReason}
                onChange={(e) => setEligibilityReason(e.target.value)}
                placeholder="CGPA criteria met / missing document"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEligibilityTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={eligibilityMutation.isPending}
              onClick={() => eligibilityMutation.mutate()}
            >
              Update Eligibility
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Accept / Reject / Withdraw Confirmation */}
      <ConfirmDialog
        open={confirmAppAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmAppAction(null);
        }}
        title={`Confirm Application ${confirmAppAction?.action.toUpperCase() ?? ''}`}
        description={`Are you sure you want to ${confirmAppAction?.action} Application #${confirmAppAction?.app.applicationNumber}?`}
        confirmLabel={`Confirm ${confirmAppAction?.action ?? ''}`}
        variant={
          confirmAppAction?.action === 'reject' ||
          confirmAppAction?.action === 'withdraw'
            ? 'destructive'
            : 'default'
        }
        isPending={decisionMutation.isPending}
        onConfirm={() => {
          if (!confirmAppAction) return;
          decisionMutation.mutate({
            id: confirmAppAction.app.id,
            action: confirmAppAction.action,
            reason: withdrawReason,
          });
        }}
      />
    </div>
  );
}
