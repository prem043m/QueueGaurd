import { useQuery } from '@tanstack/react-query';
import { Activity, Building2, Cpu, ShieldAlert, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { adminApi } from '@/api/admin';
import { monitoringApi } from '@/api/monitoring';
import { AnimatedNumber } from '@/components/common/AnimatedNumber';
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
import { ROUTES } from '@/lib/constants';

export function PlatformOverviewPage() {
  const healthQuery = useQuery({
    queryKey: ['admin', 'health-overview'],
    queryFn: () => monitoringApi.healthOverview(),
  });
  const workerQuery = useQuery({
    queryKey: ['admin', 'workers', 'stats'],
    queryFn: () => adminApi.getWorkerStats(),
  });
  const adaptiveQuery = useQuery({
    queryKey: ['admin', 'ratelimit', 'adaptive'],
    queryFn: () => adminApi.getRateLimitAdaptive(),
  });
  const bansQuery = useQuery({
    queryKey: ['admin', 'ratelimit', 'bans'],
    queryFn: () => adminApi.getRateLimitBans(),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Platform Operations Overview
        </h1>
        <p className="text-sm text-muted-foreground">
          Global platform administration console (PLATFORM_ADMIN only).
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Activity className="h-4 w-4 text-primary" />
              Services UP
            </CardDescription>
            <CardTitle className="text-2xl">
              {healthQuery.isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                `${healthQuery.data?.services.filter((s) => s.status === 'UP').length ?? 0} / ${healthQuery.data?.services.length ?? 0}`
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Button asChild variant="link" size="sm" className="h-auto p-0">
              <Link to={ROUTES.MONITORING}>Open Monitoring</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Cpu className="h-4 w-4 text-primary" />
              Worker State
            </CardDescription>
            <CardTitle className="text-2xl">
              {workerQuery.isLoading ? (
                <Skeleton className="h-8 w-20" />
              ) : workerQuery.data ? (
                <Badge
                  variant={workerQuery.data.paused ? 'warning' : 'success'}
                >
                  {workerQuery.data.paused ? 'PAUSED' : 'RUNNING'}
                </Badge>
              ) : (
                'Unavailable'
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Button asChild variant="link" size="sm" className="h-auto p-0">
              <Link to={ROUTES.ADMIN_WORKERS}>Manage Workers</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-primary" />
              Active IP Bans
            </CardDescription>
            <CardTitle className="text-2xl">
              {bansQuery.isLoading ? (
                <Skeleton className="h-8 w-12" />
              ) : bansQuery.data ? (
                <AnimatedNumber value={bansQuery.data.activeBans} />
              ) : (
                '—'
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              Multiplier:{' '}
              {adaptiveQuery.data
                ? `${adaptiveQuery.data.multiplier.toFixed(2)}x`
                : '—'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Users className="h-4 w-4 text-primary" />
              Global Directory
            </CardDescription>
            <CardTitle className="text-base">Orgs &amp; Users</CardTitle>
          </CardHeader>
          <CardContent className="flex gap-3">
            <Button asChild variant="link" size="sm" className="h-auto p-0">
              <Link to={ROUTES.ADMIN_ORGANIZATIONS}>
                <Building2 className="h-3.5 w-3.5" />
                Orgs
              </Link>
            </Button>
            <Button asChild variant="link" size="sm" className="h-auto p-0">
              <Link to={ROUTES.ADMIN_USERS}>
                <Users className="h-3.5 w-3.5" />
                Users
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
