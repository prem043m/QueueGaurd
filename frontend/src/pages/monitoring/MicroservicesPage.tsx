import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Info, Server } from 'lucide-react';
import { monitoringApi } from '@/api/monitoring';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatDateTime } from '@/lib/format';

interface MicroserviceSpec {
  id: string;
  name: string;
  gatewayRoutes: string[];
  metrics: string[];
  limitations: string;
}

const MICROSERVICES: MicroserviceSpec[] = [
  {
    id: 'api-gateway',
    name: 'API Gateway',
    gatewayRoutes: ['/health', '/api/**', '/v1/**', '/monitor/**'],
    metrics: [
      'queueguard_gateway_ratelimit_responses_total',
      'queueguard_resilience_circuitbreaker_transitions_total',
    ],
    limitations:
      'Gateway audit logs are stored in PostgreSQL but have no read API until M5 (P2).',
  },
  {
    id: 'auth-service',
    name: 'Auth Service',
    gatewayRoutes: [
      'POST /api/auth/register',
      'POST /api/auth/login',
      'GET /api/auth/me',
    ],
    metrics: ['http_server_requests_seconds_count'],
    limitations:
      'No refresh token, server-side logout revocation, password reset, MFA, or user directory search endpoint.',
  },
  {
    id: 'queue-service',
    name: 'Queue Service (Infrastructure)',
    gatewayRoutes: ['/api/queues/**', '/api/messages/**'],
    metrics: [
      'queueguard_queue_messages_total',
      'queueguard_queue_operations_total',
      'queueguard_queue_pending',
    ],
    limitations:
      'Infrastructure queue endpoints currently lack role/tenant enforcement (scheduled for M5 S3).',
  },
  {
    id: 'worker-service',
    name: 'Worker Service',
    gatewayRoutes: [
      'GET /api/workers/stats',
      'POST /api/workers/pause',
      'POST /api/workers/resume',
    ],
    metrics: [
      'queueguard_worker_jobs_total',
      'queueguard_worker_jobs_in_flight',
    ],
    limitations:
      'Worker pause/resume endpoints lack admin role checks until M5 (S2) and are not exposed in the UI yet.',
  },
  {
    id: 'rate-limit-service',
    name: 'Rate Limit Service',
    gatewayRoutes: ['(Blocked by Gateway until M5 S4)'],
    metrics: [
      'queueguard_ratelimit_requests_total',
      'queueguard_ratelimit_duration_seconds_bucket',
    ],
    limitations:
      'Rate-limit adaptive and ban management endpoints are blocked by RateLimitServiceAuthFilter and Gateway routing until M5 (S4).',
  },
  {
    id: 'monitor-service',
    name: 'Monitor Service',
    gatewayRoutes: [
      'GET /monitor/health-overview',
      'GET /monitor/load',
      'GET /monitor/timeline',
      'GET /monitor/metrics',
      'GET /monitor/prometheus/query',
    ],
    metrics: ['http_server_requests_seconds_count'],
    limitations:
      'S1 authentication is now enforced on all GET /monitor/** endpoints. Prometheus proxy is allowlist-only.',
  },
  {
    id: 'queue-management-service',
    name: 'Queue Management Service (QMS)',
    gatewayRoutes: [
      '/v1/organizations/**',
      '/api/v1/organizations/{orgId}/queues/**',
      '/api/v1/organizations/{orgId}/drives/**',
      '/api/v1/organizations/{orgId}/analytics/**',
    ],
    metrics: [
      'queueguard_outbox_pending',
      'queueguard_inbox_pending',
      'queueguard_outbox_events_total',
    ],
    limitations:
      'QMS entry listing returns a plain list without pagination total metadata; outbox/inbox event browsing is not exposed.',
  },
];

export function MicroservicesPage() {
  const [selectedId, setSelectedId] = useState(MICROSERVICES[0].id);

  const overviewQuery = useQuery({
    queryKey: ['monitoring', 'health-overview'],
    queryFn: () => monitoringApi.healthOverview(),
  });

  const spec =
    MICROSERVICES.find((s) => s.id === selectedId) ?? MICROSERVICES[0];
  const health = overviewQuery.data?.services.find(
    (s) => s.service === spec.id,
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Microservices Catalogue
        </h1>
        <p className="text-sm text-muted-foreground">
          Inspect health status, verified Gateway routes, custom metrics, and
          current authorization boundaries for all seven QueueGuard services.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {MICROSERVICES.map((svc) => (
          <Button
            key={svc.id}
            type="button"
            size="sm"
            variant={svc.id === spec.id ? 'default' : 'outline'}
            onClick={() => setSelectedId(svc.id)}
          >
            {svc.name}
          </Button>
        ))}
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Server className="h-5 w-5 text-primary" />
                {spec.name}
              </CardTitle>
              <CardDescription className="font-mono text-xs">
                {spec.id}
              </CardDescription>
            </div>
            <Badge
              variant={
                health?.status === 'UP'
                  ? 'success'
                  : health?.status === 'DOWN'
                    ? 'destructive'
                    : 'secondary'
              }
            >
              {health?.status ?? 'UNKNOWN'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5 text-sm">
          <div className="text-xs text-muted-foreground">
            {health?.latencyMs !== undefined
              ? `Last probe latency: ${health.latencyMs} ms · Checked ${formatDateTime(health.checkedAt)}`
              : 'No recent probe snapshot recorded by Monitor Service.'}
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Verified Gateway Routes
            </h3>
            <ul className="space-y-1 font-mono text-xs">
              {spec.gatewayRoutes.map((r) => (
                <li key={r} className="rounded bg-muted/50 px-2.5 py-1.5">
                  {r}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Associated Metrics
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {spec.metrics.map((m) => (
                <Badge key={m} variant="outline" className="font-mono text-xs">
                  {m}
                </Badge>
              ))}
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p>{spec.limitations}</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
