/** Mirrors MonitorEntities.HealthCheck / MonitorService.healthOverview */
export interface ServiceHealthItem {
  service: string;
  status: string;
  latencyMs?: number;
  checkedAt?: string;
}

/** Mirrors MonitorEntities.LoadSnapshot */
export interface LoadSnapshot {
  id: number;
  loadScore: number;
  queueDepth: number;
  inFlight: number;
  errorRate: number;
  p95LatencyMs: number;
  createdAt: string;
}

/** Mirrors MonitorEntities.MetricSample */
export interface MetricSample {
  id: number;
  service: string;
  processed: number | null;
  failed: number | null;
  inFlight: number | null;
  queueDepth: number | null;
  receivedAt: string;
}

export interface HealthOverviewResponse {
  services: ServiceHealthItem[];
  load: LoadSnapshot | null;
}

/** Allowlisted query identifiers in PrometheusProxyService.java */
export type PrometheusQueryId =
  | 'ratelimit_requests_rate'
  | 'gateway_ratelimit_responses_rate'
  | 'queue_messages_rate'
  | 'worker_jobs_rate'
  | 'worker_jobs_in_flight'
  | 'outbox_pending'
  | 'inbox_pending';

export interface PrometheusPoint {
  timestampSeconds: number;
  value: number;
}

export interface PrometheusSeries {
  labels: Record<string, string>;
  points: PrometheusPoint[];
}

export interface PrometheusQueryResult {
  queryId: PrometheusQueryId;
  unit: string;
  startEpochSeconds: number;
  endEpochSeconds: number;
  stepSeconds: number;
  series: PrometheusSeries[];
}
