import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, apiClient } from '@/api/client';
import { monitoringApi } from '@/api/monitoring';
import {
  GRAFANA_DASHBOARDS,
  METRIC_OPTIONS,
  MonitoringPage,
} from '@/pages/monitoring/MonitoringPage';

describe('M4 monitoring API and constants', () => {
  it('calls Gateway-routed monitor endpoints', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: { success: true, message: 'OK', data: {}, timestamp: 1 },
    });

    await monitoringApi.healthOverview();
    expect(getSpy).toHaveBeenCalledWith('/monitor/health-overview');

    await monitoringApi.queryPrometheus({
      queryId: 'outbox_pending',
      start: 1000,
      end: 2000,
      step: 60,
    });
    expect(getSpy).toHaveBeenCalledWith('/monitor/prometheus/query', {
      params: { queryId: 'outbox_pending', start: 1000, end: 2000, step: 60 },
    });

    getSpy.mockRestore();
  });

  it('includes all 7 verified Grafana dashboard UIDs and 7 custom metrics', () => {
    expect(GRAFANA_DASHBOARDS).toHaveLength(7);
    expect(METRIC_OPTIONS).toHaveLength(7);
  });
});

describe('MonitoringPage', () => {
  it('renders service health and honest unavailable state when Prometheus is unreachable', async () => {
    vi.spyOn(monitoringApi, 'healthOverview').mockResolvedValueOnce({
      services: [
        { service: 'api-gateway', status: 'UP', latencyMs: 12 },
        { service: 'queue-management-service', status: 'UP', latencyMs: 18 },
      ],
      load: {
        id: 1,
        loadScore: 0.25,
        queueDepth: 4,
        inFlight: 2,
        errorRate: 0.0,
        p95LatencyMs: 22,
        createdAt: '2026-12-03T00:00:00Z',
      },
    });
    vi.spyOn(monitoringApi, 'timeline').mockResolvedValueOnce([]);
    vi.spyOn(monitoringApi, 'queryPrometheus').mockRejectedValueOnce(
      new ApiError('Prometheus telemetry is currently unavailable', 503),
    );

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <MonitoringPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('api-gateway')).toBeInTheDocument();
      expect(
        screen.getByText('Prometheus telemetry is currently unavailable'),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText('Protected Grafana linking unavailable'),
    ).toBeInTheDocument();
  });
});
