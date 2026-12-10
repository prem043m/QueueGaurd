import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, Search } from 'lucide-react';
import { adminApi } from '@/api/admin';
import { ApiError } from '@/api/client';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { Skeleton } from '@/components/common/Skeleton';
import { DataTable, type DataTableColumn } from '@/components/tables/DataTable';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { formatDateTime } from '@/lib/format';
import type { OrganizationView } from '@/types/organization';

const ORG_COLUMNS: DataTableColumn<OrganizationView>[] = [
  {
    key: 'id',
    header: 'ID',
    sortValue: (o) => o.id,
    render: (o) => <span className="font-mono">#{o.id}</span>,
  },
  {
    key: 'name',
    header: 'Name',
    sortValue: (o) => o.name,
    render: (o) => <span className="font-medium">{o.name}</span>,
  },
  {
    key: 'type',
    header: 'Type',
    sortValue: (o) => o.organizationType,
    render: (o) => (
      <span className="text-muted-foreground">{o.organizationType}</span>
    ),
  },
  {
    key: 'status',
    header: 'Status',
    sortValue: (o) => o.status,
    render: (o) => (
      <Badge variant={o.status === 'ACTIVE' ? 'success' : 'secondary'}>
        {o.status}
      </Badge>
    ),
  },
  {
    key: 'createdAt',
    header: 'Created',
    sortValue: (o) => o.createdAt,
    render: (o) => (
      <span className="text-xs text-muted-foreground">
        {formatDateTime(o.createdAt)}
      </span>
    ),
  },
];

export function GlobalOrganizationsPage() {
  const [query, setQuery] = useState('');

  const {
    data: orgs = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['admin', 'organizations', query],
    queryFn: () => adminApi.listOrganizations(query.trim() || undefined),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Global Organizations
        </h1>
        <p className="text-sm text-muted-foreground">
          Platform-wide organization directory (top 100 matching records).
        </p>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search organizations by name…"
          aria-label="Search global organizations"
          className="pl-9"
        />
      </div>

      {error ? (
        <ErrorAlert
          title="Could not load organizations"
          message={
            error instanceof ApiError
              ? error.message
              : 'Failed to load organizations'
          }
          onRetry={() => void refetch()}
        />
      ) : null}

      {isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <DataTable
          data={orgs}
          columns={ORG_COLUMNS}
          getRowKey={(o) => o.id}
          emptyState={
            <EmptyState
              icon={<Building2 className="h-6 w-6" />}
              title="No organizations found"
              description="No organizations match your search query."
            />
          }
        />
      )}
    </div>
  );
}
