import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ExternalLink,
  Lock,
  RefreshCw,
  Server,
} from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ApiError } from '@/api/client';
import { monitoringApi } from '@/api/monitoring';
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
import { formatDateTime } from '@/lib/format';
import type {
  PrometheusQueryId,
  PrometheusQueryResult,
} from '@/types/monitoring';

/** Verified from deploy/observability/grafana/dashboards/*.json */
export const GRAFANA_DASHBOARDS = [
  {
    uid: 'queueguard-service-overview',
    title: 'QueueGuard Service Overview',
  },
  {
    uid: 'queueguard-application-performance',
    title: 'QueueGuard Application Performance',
  },
  {
    uid: 'queueguard-rate-limiting',
    title: 'QueueGuard Distributed Rate Limiting',
  },
  {
    uid: 'queueguard-queue-event-processing',
    title: 'QueueGuard Queue and Event Processing',
  },
  {
    uid: 'queueguard-resilience',
    title: 'QueueGuard Resilience & Fault Tolerance',
  },
  {
    uid: 'queueguard-background-processing',
    title: 'QueueGuard Background Processing',
  },
  {
    uid: 'queueguard-database-redis',
    title: 'QueueGuard Database and Redis',
  },
] as const;

export const METRIC_OPTIONS: {
  id: PrometheusQueryId;
  label: string;
  metricName: string;
}[] = [
  {
    id: 'ratelimit_requests_rate',
    label: 'Rate Limit Requests Rate',
    metricName: 'queueguard_ratelimit_requests_total',
  },
  {
    id: 'gateway_ratelimit_responses_rate',
    label: 'Gateway 429/503 Rate-Limit Responses',
    metricName: 'queueguard_gateway_ratelimit_responses_total',
  },
  {
    id: 'queue_messages_rate',
    label: 'Queue Message Outcomes Rate',
    metricName: 'queueguard_queue_messages_total',
  },
  {
    id: 'worker_jobs_rate',
    label: 'Worker Jobs Throughput',
    metricName: 'queueguard_worker_jobs_total',
  },
  {
    id: 'worker_jobs_in_flight',
    label: 'Worker Jobs In-Flight',
    metricName: 'queueguard_worker_jobs_in_flight',
  },
  {
    id: 'outbox_pending',
    label: 'QMS Outbox Pending',
    metricName: 'queueguard_outbox_pending',
  },
  {
    id: 'inbox_pending',
    label: 'QMS Inbox Pending',
    metricName: 'queueguard_inbox_pending',
  },
];

const WINDOWS = [
  { label: '15m', seconds: 900, step: 30 },
  { label: '1h', seconds: 3600, step: 60 },
  { label: '6h', seconds: 21600, step: 300 },
  { label: '24h', seconds: 86400, step: 900 },
] as const;

const SERIES_COLORS = ['#2563eb', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];

function seriesLabel(labels: Record<string, string>, idx: number): string {
  const entries = Object.entries(labels);
  if (entries.length === 0) return `series_${idx + 1}`;
  return entries.map(([k, v]) => `${k}=${v}`).join(', ');
}

function buildChartRows(result: PrometheusQueryResult | undefined) {
  if (!result || result.series.length === 0) return { rows: [], keys: [] as string[] };
  const keys = result.series.map((s, idx) => seriesLabel(s.labels, idx));
  const byTs = new Map<number, Record<string, number | string>>();
  result.series.forEach((s, idx) => {
    const key = keys[idx];
    for (const pt of s.points) {
      let row = byTs.get(pt.timestampSeconds);
      if (!row) {
        row = {
          ts: pt.timestampSeconds,
          timeLabel: new Date(pt.timestampSeconds * 1000).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
        };
        byTs.set(pt.timestampSeconds, row);
      }
      row[key] = Number(pt.value.toFixed(4));
    }
  });
  const rows = Array.from(byTs.values()).sort(
    (a, b) => Number(a.ts) - Number(b.ts),
  );
  return { rows, keys };
}

export function MonitoringPage() {
  const [selectedMetric, setSelectedMetric] =
    useState<PrometheusQueryId>('ratelimit_requests_rate');
  const [windowIdx, setWindowIdx] = useState(1);

  const grafanaBaseUrl = (
    import.meta.env.VITE_GRAFANA_BASE_URL as string | undefined
  )?.replace(/\/$/, '');

  const activeWindow = WINDOWS[windowIdx];

  const overviewQuery = useQuery({
    queryKey: ['monitoring', 'health-overview'],
    queryFn: () => monitoringApi.healthOverview(),
  });

  const timelineQuery = useQuery({
    queryKey: ['monitoring', 'timeline'],
    queryFn: () => monitoringApi.timeline(30),
  });

  const metricsQuery = useQuery({
    queryKey: ['monitoring', 'prometheus', selectedMetric, activeWindow.label],
    queryFn: () => {
      const end = Math.floor(Date.now() / 1000);
      const start = end - activeWindow.seconds;
      return monitoringApi.queryPrometheus({
        queryId: selectedMetric,
        start,
        end,
        step: activeWindow.step,
      });
    },
  });

  const chartData = useMemo(
    () => buildChartRows(metricsQuery.data),
    [metricsQuery.data],
  );

  const selectedMetricMeta = METRIC_OPTIONS.find(
    (m) => m.id === selectedMetric,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            System Monitoring &amp; Telemetry
          </h1>
          <p className="text-sm text-muted-foreground">
            Authenticated Monitor Service overview, allowlisted Prometheus
            metrics proxy, and protected Grafana dashboard links.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            void overviewQuery.refetch();
            void timelineQuery.refetch();
            void metricsQuery.refetch();
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {/* Service Health Overview */}
      {overviewQuery.error ? (
        <ErrorAlert
          title="Monitor Service unavailable"
          message={
            overviewQuery.error instanceof ApiError
              ? overviewQuery.error.message
              : 'Unable to load service health overview'
          }
          onRetry={() => void overviewQuery.refetch()}
        />
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>System Load Score</CardDescription>
            <CardTitle className="text-2xl">
              {overviewQuery.data?.load
                ? overviewQuery.data.load.loadScore.toFixed(2)
                : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overviewQuery.data?.load
              ? `Queue depth: ${overviewQuery.data.load.queueDepth} · In-flight: ${overviewQuery.data.load.inFlight}`
              : 'No load snapshot recorded yet'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Probe P95 Latency</CardDescription>
            <CardTitle className="text-2xl">
              {overviewQuery.data?.load
                ? `${overviewQuery.data.load.p95LatencyMs} ms`
                : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overviewQuery.data?.load
              ? `Error rate: ${(overviewQuery.data.load.errorRate * 100).toFixed(1)}%`
              : 'Waiting for Monitor probes'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Monitored Services</CardDescription>
            <CardTitle className="text-2xl">
              {overviewQuery.data?.services.length ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overviewQuery.data?.services.filter((s) => s.status === 'UP')
              .length ?? 0}{' '}
            UP
          </CardContent>
        </Card>
      </div>

      {/* Service Status Cards */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Server className="h-4 w-4 text-primary" />
            Service Health Matrix
          </CardTitle>
          <CardDescription>
            Latest health probe status reported by Monitor Service.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overviewQuery.isLoading ? (
            <Skeleton className="h-28 w-full" />
          ) : (overviewQuery.data?.services ?? []).length === 0 ? (
            <EmptyState
              title="No service probe data"
              description="Monitor Service has not recorded health checks yet."
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {overviewQuery.data!.services.map((svc) => (
                <div
                  key={svc.service}
                  className="flex items-center justify-between rounded-md border p-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">{svc.service}</p>
                    <p className="text-xs text-muted-foreground">
                      {svc.latencyMs !== undefined
                        ? `${svc.latencyMs} ms`
                        : 'No latency'}{' '}
                      {svc.checkedAt
                        ? `· ${formatDateTime(svc.checkedAt)}`
                        : ''}
                    </p>
                  </div>
                  <Badge
                    variant={
                      svc.status === 'UP'
                        ? 'success'
                        : svc.status === 'DOWN'
                          ? 'destructive'
                          : 'secondary'
                    }
                  >
                    {svc.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Allowlisted Prometheus Proxy Chart */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="h-4 w-4 text-primary" />
              Prometheus Metrics Proxy
            </CardTitle>
            <CardDescription>
              Metric:{' '}
              <span className="font-mono">{selectedMetricMeta?.metricName}</span>{' '}
              · Window: {activeWindow.label} (step {activeWindow.step}s)
              {metricsQuery.data ? ` · Unit: ${metricsQuery.data.unit}` : ''}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Select metric query"
              value={selectedMetric}
              onChange={(e) =>
                setSelectedMetric(e.target.value as PrometheusQueryId)
              }
              className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
            >
              {METRIC_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-md border p-0.5">
              {WINDOWS.map((w, idx) => (
                <Button
                  key={w.label}
                  type="button"
                  size="sm"
                  variant={idx === windowIdx ? 'default' : 'ghost'}
                  className="h-8 px-2.5 text-xs"
                  onClick={() => setWindowIdx(idx)}
                >
                  {w.label}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="h-72">
          {metricsQuery.isLoading ? (
            <Skeleton className="h-full w-full" />
          ) : metricsQuery.error ? (
            <ErrorAlert
              title="Prometheus telemetry unavailable"
              message={
                metricsQuery.error instanceof ApiError
                  ? metricsQuery.error.message
                  : 'Unable to query metrics proxy'
              }
              onRetry={() => void metricsQuery.refetch()}
            />
          ) : chartData.rows.length === 0 ? (
            <EmptyState
              title="No metric data in window"
              description="Prometheus returned zero series for this metric and time window."
            />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData.rows}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="timeLabel" tick={{ fontSize: 12 }} />
                <YAxis />
                <Tooltip />
                <Legend />
                {chartData.keys.map((key, idx) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                    dot={false}
                    strokeWidth={2}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Grafana Dashboards */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Provisioned Grafana Dashboards
          </CardTitle>
          <CardDescription>
            Verified dashboard UIDs from{' '}
            <code className="text-xs">deploy/observability/grafana/dashboards/</code>.
            Anonymous embedding is disabled; links require authenticated
            Grafana access.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!grafanaBaseUrl ? (
            <EmptyState
              icon={<Lock className="h-5 w-5" />}
              title="Protected Grafana linking unavailable"
              description="VITE_GRAFANA_BASE_URL is not configured for this environment. Configure an authenticated Grafana origin to enable deep links."
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {GRAFANA_DASHBOARDS.map((dash) => (
                <a
                  key={dash.uid}
                  href={`${grafanaBaseUrl}/d/${dash.uid}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-md border p-3 text-sm hover:bg-accent transition-colors"
                >
                  <div>
                    <p className="font-medium">{dash.title}</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {dash.uid}
                    </p>
                  </div>
                  <ExternalLink className="h-4 w-4 text-muted-foreground" />
                </a>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
