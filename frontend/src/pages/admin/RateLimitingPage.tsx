import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, RefreshCw, ShieldCheck } from 'lucide-react';
import { adminApi } from '@/api/admin';
import { ApiError } from '@/api/client';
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
import { formatDateTime } from '@/lib/format';

export function RateLimitingPage() {
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  const [banIpInput, setBanIpInput] = useState('');
  const [banMinutes, setBanMinutes] = useState('10');
  const [banReason, setBanReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmBan, setConfirmBan] = useState(false);
  const [confirmUnbanIp, setConfirmUnbanIp] = useState<string | null>(null);

  const adaptiveQuery = useQuery({
    queryKey: ['admin', 'ratelimit', 'adaptive'],
    queryFn: () => adminApi.getRateLimitAdaptive(),
  });

  const bansQuery = useQuery({
    queryKey: ['admin', 'ratelimit', 'bans'],
    queryFn: () => adminApi.getRateLimitBans(),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'ratelimit'] });
  };

  const banMutation = useMutation({
    mutationFn: () =>
      adminApi.banIp(
        banIpInput.trim(),
        Math.max(1, Number(banMinutes) || 10),
        banReason.trim() || undefined,
      ),
    onSuccess: (ban) => {
      setActionError(null);
      setConfirmBan(false);
      setBanIpInput('');
      setBanReason('');
      invalidate();
      addToast({
        title: 'IP banned',
        description: `${ban.ip} banned until ${formatDateTime(ban.bannedUntil)}.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setConfirmBan(false);
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to ban IP.',
      );
    },
  });

  const unbanMutation = useMutation({
    mutationFn: (ip: string) => adminApi.unbanIp(ip),
    onSuccess: (ip) => {
      setActionError(null);
      setConfirmUnbanIp(null);
      invalidate();
      addToast({
        title: 'IP unbanned',
        description: `Removed ban for ${ip}.`,
        variant: 'info',
      });
    },
    onError: (err) => {
      setConfirmUnbanIp(null);
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to unban IP.',
      );
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Rate Limiting &amp; IP Bans
          </h1>
          <p className="text-sm text-muted-foreground">
            Adaptive EWMA rate-limit state and IP ban controls (Gateway-routed
            via S4, PLATFORM_ADMIN only).
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={invalidate}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {adaptiveQuery.error || bansQuery.error ? (
        <ErrorAlert
          title="Rate Limit Service error"
          message={
            (adaptiveQuery.error ?? bansQuery.error) instanceof ApiError
              ? ((adaptiveQuery.error ?? bansQuery.error) as ApiError).message
              : 'Failed to load rate-limit state'
          }
          onRetry={invalidate}
        />
      ) : null}

      {actionError ? (
        <ErrorAlert title="Action failed" message={actionError} />
      ) : null}

      {/* Adaptive State */}
      {adaptiveQuery.isLoading ? (
        <Skeleton className="h-28 w-full" />
      ) : adaptiveQuery.data ? (
        <div className="grid gap-4 sm:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Load Score</CardDescription>
              <CardTitle className="text-2xl">
                {adaptiveQuery.data.loadScore.toFixed(2)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Multiplier</CardDescription>
              <CardTitle className="text-2xl">
                {adaptiveQuery.data.multiplier.toFixed(2)}x
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Base Limit</CardDescription>
              <CardTitle className="text-2xl">
                {adaptiveQuery.data.baseLimitPerSec}/s
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Effective Limit</CardDescription>
              <CardTitle className="text-2xl">
                {adaptiveQuery.data.effectiveLimitPerSec.toFixed(1)}/s
              </CardTitle>
            </CardHeader>
          </Card>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Active IP Bans ({bansQuery.data?.activeBans ?? 0})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {bansQuery.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : (bansQuery.data?.bans ?? []).length === 0 ? (
                <EmptyState
                  icon={<ShieldCheck className="h-6 w-6" />}
                  title="No active IP bans"
                  description="No client IPs are currently banned by Rate Limit Service."
                />
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5">IP</th>
                        <th className="px-4 py-2.5">Strikes</th>
                        <th className="px-4 py-2.5">Reason</th>
                        <th className="px-4 py-2.5">Banned Until</th>
                        <th className="px-4 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(bansQuery.data?.bans ?? []).map((b) => (
                        <tr key={b.ip}>
                          <td className="px-4 py-2.5 font-mono font-medium">
                            {b.ip}
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge variant="outline">{b.strikes}</Badge>
                          </td>
                          <td className="px-4 py-2.5 text-xs">
                            {b.reason ?? '—'}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground">
                            {formatDateTime(b.bannedUntil)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setConfirmUnbanIp(b.ip)}
                            >
                              Unban
                            </Button>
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

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Ban className="h-4 w-4 text-destructive" />
              Ban IP Address
            </CardTitle>
            <CardDescription>
              Temporarily block traffic from an IP address.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="ban-ip">IP Address</Label>
              <Input
                id="ban-ip"
                placeholder="203.0.113.10"
                value={banIpInput}
                onChange={(e) => setBanIpInput(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ban-min">Duration (minutes)</Label>
              <Input
                id="ban-min"
                type="number"
                min={1}
                value={banMinutes}
                onChange={(e) => setBanMinutes(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ban-reason">Reason (optional)</Label>
              <Input
                id="ban-reason"
                placeholder="Abusive request burst"
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="destructive"
              className="w-full"
              disabled={!banIpInput.trim()}
              onClick={() => setConfirmBan(true)}
            >
              Ban IP
            </Button>
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmBan}
        onOpenChange={setConfirmBan}
        title="Confirm IP Ban"
        description={`Ban IP ${banIpInput.trim()} for ${banMinutes} minutes?`}
        variant="destructive"
        isPending={banMutation.isPending}
        onConfirm={() => banMutation.mutate()}
      />

      <ConfirmDialog
        open={confirmUnbanIp !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmUnbanIp(null);
        }}
        title="Confirm Unban IP"
        description={`Remove active rate-limit ban for ${confirmUnbanIp ?? ''}?`}
        isPending={unbanMutation.isPending}
        onConfirm={() => {
          if (!confirmUnbanIp) return;
          unbanMutation.mutate(confirmUnbanIp);
        }}
      />
    </div>
  );
}
