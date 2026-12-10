import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileSearch, RefreshCw, Search } from 'lucide-react';
import { adminApi } from '@/api/admin';
import { ApiError } from '@/api/client';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { Skeleton } from '@/components/common/Skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDateTime } from '@/lib/format';

export function AuditLogsPage() {
  const [ipFilter, setIpFilter] = useState('');

  const {
    data: logs = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['admin', 'audit-logs', ipFilter],
    queryFn: () =>
      adminApi.listAuditLogs({
        ip: ipFilter.trim() || undefined,
        limit: 100,
      }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Gateway Audit Logs
          </h1>
          <p className="text-sm text-muted-foreground">
            Read-only security audit trail from API Gateway (PLATFORM_ADMIN
            only).
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void refetch()}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={ipFilter}
          onChange={(e) => setIpFilter(e.target.value)}
          placeholder="Filter by client IP…"
          aria-label="Filter audit logs by IP"
          className="pl-9"
        />
      </div>

      {error ? (
        <ErrorAlert
          title="Could not load audit logs"
          message={
            error instanceof ApiError
              ? error.message
              : 'Failed to load audit logs'
          }
          onRetry={() => void refetch()}
        />
      ) : null}

      {isLoading ? (
        <Skeleton className="h-52 w-full" />
      ) : logs.length === 0 ? (
        <EmptyState
          icon={<FileSearch className="h-6 w-6" />}
          title="No audit records found"
          description="No denied or audited Gateway requests match your filter."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">IP</th>
                <th className="px-4 py-3">Method &amp; Path</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Decision</th>
                <th className="px-4 py-3">User ID</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {logs.map((entry) => (
                <tr key={entry.id}>
                  <td className="px-4 py-2.5 text-xs text-muted-foreground">
                    {formatDateTime(entry.createdAt)}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">{entry.ip}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">
                    {entry.method} {entry.path}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge
                      variant={
                        entry.status >= 400 ? 'destructive' : 'secondary'
                      }
                    >
                      {entry.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 text-xs">{entry.decision}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">
                    {entry.userId ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
