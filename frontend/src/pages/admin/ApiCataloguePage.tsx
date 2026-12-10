import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

interface EndpointGroup {
  service: string;
  auth: string;
  routes: string[];
  note?: string;
}

const CATALOGUE: EndpointGroup[] = [
  {
    service: 'Auth Service',
    auth: 'Public (/login, /register) · Bearer JWT (/me) · PLATFORM_ADMIN (/admin/users)',
    routes: [
      'POST /api/auth/register',
      'POST /api/auth/login',
      'GET /api/auth/me',
      'GET /api/auth/admin/users',
    ],
  },
  {
    service: 'API Gateway',
    auth: 'PLATFORM_ADMIN (/api/admin/audit-logs)',
    routes: ['GET /health', 'GET /api/admin/audit-logs'],
  },
  {
    service: 'Monitor Service',
    auth: 'Bearer JWT (S1) · PLATFORM_ADMIN (/monitor/prometheus/query)',
    routes: [
      'GET /monitor/health-overview',
      'GET /monitor/load',
      'GET /monitor/timeline',
      'GET /monitor/metrics',
      'GET /monitor/prometheus/query',
    ],
  },
  {
    service: 'Worker Service',
    auth: 'PLATFORM_ADMIN (S2)',
    routes: [
      'GET /api/workers/stats',
      'POST /api/workers/pause',
      'POST /api/workers/resume',
    ],
  },
  {
    service: 'Rate Limit Service',
    auth: 'PLATFORM_ADMIN (S4)',
    routes: [
      'GET /api/ratelimit/adaptive',
      'GET /api/ratelimit/bans',
      'GET /api/ratelimit/ips/{ip}',
      'POST /api/ratelimit/ban/{ip}',
      'DELETE /api/ratelimit/bans/{ip}',
    ],
  },
  {
    service: 'Queue Service (Infrastructure)',
    auth: 'PLATFORM_ADMIN (S3 — separate from QMS business queues)',
    routes: [
      'POST/GET /api/queues',
      'GET /api/queues/{name}/stats',
      'POST /api/queues/{name}/messages',
      'POST /api/queues/{name}/claim',
      'POST /api/messages/{id}/ack|/nack',
      'GET /api/queues/{name}/dead',
      'POST /api/queues/{name}/dead/{id}/requeue',
    ],
  },
  {
    service: 'Queue Management Service (QMS)',
    auth: 'Tenant-scoped Org Roles · PLATFORM_ADMIN (/v1/admin/organizations)',
    routes: [
      'GET /v1/admin/organizations',
      'POST/GET /v1/organizations, /v1/organizations/mine',
      '/api/v1/organizations/{orgId}/queues/**',
      '/api/v1/organizations/{orgId}/drives/**',
      '/api/v1/organizations/{orgId}/analytics/**',
    ],
    note: 'Internal Springdoc /v3/api-docs & /actuator endpoints are intentionally not Gateway-proxied.',
  },
];

export function ApiCataloguePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">API Catalogue</h1>
        <p className="text-sm text-muted-foreground">
          Verified Gateway-routed endpoints and their enforced authorization
          policies.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {CATALOGUE.map((group) => (
          <Card key={group.service}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="text-base">{group.service}</CardTitle>
                <Badge variant="outline">Gateway Routed</Badge>
              </div>
              <CardDescription className="text-xs">{group.auth}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <ul className="space-y-1 font-mono text-xs">
                {group.routes.map((r) => (
                  <li key={r} className="rounded bg-muted/50 px-2.5 py-1">
                    {r}
                  </li>
                ))}
              </ul>
              {group.note ? (
                <p className="text-xs text-muted-foreground">{group.note}</p>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
