import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, Users } from 'lucide-react';
import { adminApi } from '@/api/admin';
import { ApiError } from '@/api/client';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { Skeleton } from '@/components/common/Skeleton';
import { DataTable, type DataTableColumn } from '@/components/tables/DataTable';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { formatDateTime } from '@/lib/format';
import type { UserResponse } from '@/types/auth';

const USER_COLUMNS: DataTableColumn<UserResponse>[] = [
  {
    key: 'id',
    header: 'ID',
    sortValue: (u) => u.id,
    render: (u) => <span className="font-mono">#{u.id}</span>,
  },
  {
    key: 'displayName',
    header: 'Display Name',
    sortValue: (u) => u.displayName,
    render: (u) => <span className="font-medium">{u.displayName}</span>,
  },
  {
    key: 'email',
    header: 'Email',
    sortValue: (u) => u.email,
    render: (u) => <span className="text-muted-foreground">{u.email}</span>,
  },
  {
    key: 'platformRole',
    header: 'Platform Role',
    sortValue: (u) => u.platformRole ?? 'USER',
    render: (u) => (
      <Badge
        variant={u.platformRole === 'PLATFORM_ADMIN' ? 'default' : 'outline'}
      >
        {u.platformRole ?? 'USER'}
      </Badge>
    ),
  },
  {
    key: 'createdAt',
    header: 'Created',
    sortValue: (u) => u.createdAt,
    render: (u) => (
      <span className="text-xs text-muted-foreground">
        {formatDateTime(u.createdAt)}
      </span>
    ),
  },
];

export function GlobalUsersPage() {
  const [query, setQuery] = useState('');

  const {
    data: users = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['admin', 'users', query],
    queryFn: () => adminApi.listUsers(query.trim() || undefined),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Global Users</h1>
        <p className="text-sm text-muted-foreground">
          Platform-wide user accounts (top 100 matching records).
        </p>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search users by email or name…"
          aria-label="Search global users"
          className="pl-9"
        />
      </div>

      {error ? (
        <ErrorAlert
          title="Could not load users"
          message={
            error instanceof ApiError ? error.message : 'Failed to load users'
          }
          onRetry={() => void refetch()}
        />
      ) : null}

      {isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <DataTable
          data={users}
          columns={USER_COLUMNS}
          getRowKey={(u) => u.id}
          emptyState={
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="No users found"
              description="No user accounts match your search query."
            />
          }
        />
      )}
    </div>
  );
}
