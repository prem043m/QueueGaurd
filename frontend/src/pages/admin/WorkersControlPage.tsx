import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pause, Play, RefreshCw } from 'lucide-react';
import { adminApi } from '@/api/admin';
import { ApiError } from '@/api/client';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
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
import { useToast } from '@/context/ToastContext';

export function WorkersControlPage() {
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [confirmAction, setConfirmAction] = useState<'pause' | 'resume' | null>(
    null,
  );
  const [actionError, setActionError] = useState<string | null>(null);

  const statsQuery = useQuery({
    queryKey: ['admin', 'workers', 'stats'],
    queryFn: () => adminApi.getWorkerStats(),
  });

  const controlMutation = useMutation({
    mutationFn: (action: 'pause' | 'resume') =>
      action === 'pause' ? adminApi.pauseWorker() : adminApi.resumeWorker(),
    onSuccess: (_res, action) => {
      setActionError(null);
      setConfirmAction(null);
      void queryClient.invalidateQueries({
        queryKey: ['admin', 'workers', 'stats'],
      });
      addToast({
        title: `Worker ${action}d`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setConfirmAction(null);
      setActionError(
        err instanceof ApiError ? err.message : 'Worker control failed.',
      );
    },
  });

  const stats = statsQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Worker Controls</h1>
          <p className="text-sm text-muted-foreground">
            Inspect background worker runtime stats and pause/resume processing
            (PLATFORM_ADMIN only).
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void statsQuery.refetch()}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {statsQuery.error ? (
        <ErrorAlert
          title="Could not load worker stats"
          message={
            statsQuery.error instanceof ApiError
              ? statsQuery.error.message
              : 'Failed to load worker stats'
          }
          onRetry={() => void statsQuery.refetch()}
        />
      ) : null}

      {actionError ? (
        <ErrorAlert title="Worker control failed" message={actionError} />
      ) : null}

      {statsQuery.isLoading ? (
        <Skeleton className="h-44 w-full" />
      ) : stats ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">
                Worker: <span className="font-mono">{stats.workerId}</span>
              </CardTitle>
              <CardDescription>
                Uptime: {Math.round(stats.uptimeMs / 1000)}s
              </CardDescription>
            </div>
            <Badge variant={stats.paused ? 'warning' : 'success'}>
              {stats.paused ? 'PAUSED' : 'RUNNING'}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">In-Flight</p>
                <p className="text-xl font-bold">{stats.inFlight}</p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">
                  Available Permits
                </p>
                <p className="text-xl font-bold">{stats.availablePermits}</p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Processed OK</p>
                <p className="text-xl font-bold">{stats.processedOk}</p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Processed Fail</p>
                <p className="text-xl font-bold">{stats.processedFail}</p>
              </div>
            </div>

            <div className="flex gap-2">
              {stats.paused ? (
                <Button
                  type="button"
                  onClick={() => setConfirmAction('resume')}
                >
                  <Play className="h-4 w-4" />
                  Resume Worker
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => setConfirmAction('pause')}
                >
                  <Pause className="h-4 w-4" />
                  Pause Worker
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <ConfirmDialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
        title={`Confirm Worker ${confirmAction?.toUpperCase() ?? ''}`}
        description={`Are you sure you want to ${confirmAction} background worker "${stats?.workerId ?? ''}"?`}
        variant={confirmAction === 'pause' ? 'destructive' : 'default'}
        isPending={controlMutation.isPending}
        onConfirm={() => {
          if (!confirmAction) return;
          controlMutation.mutate(confirmAction);
        }}
      />
    </div>
  );
}
