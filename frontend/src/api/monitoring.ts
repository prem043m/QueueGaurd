import { apiClient, unwrapApiResponse } from '@/api/client';
import type { ApiResponse } from '@/types/api';
import type {
  HealthOverviewResponse,
  LoadSnapshot,
  MetricSample,
  PrometheusQueryId,
  PrometheusQueryResult,
} from '@/types/monitoring';

export const monitoringApi = {
  async healthOverview(): Promise<HealthOverviewResponse> {
    const res = await apiClient.get<ApiResponse<HealthOverviewResponse>>(
      '/monitor/health-overview',
    );
    return unwrapApiResponse(res.data);
  },

  async latestLoad(): Promise<LoadSnapshot | null> {
    const res = await apiClient.get<ApiResponse<LoadSnapshot | null>>(
      '/monitor/load',
    );
    return unwrapApiResponse(res.data);
  },

  async timeline(limit = 30): Promise<LoadSnapshot[]> {
    const res = await apiClient.get<ApiResponse<LoadSnapshot[]>>(
      '/monitor/timeline',
      { params: { limit } },
    );
    return unwrapApiResponse(res.data);
  },

  async recentMetrics(): Promise<MetricSample[]> {
    const res = await apiClient.get<ApiResponse<MetricSample[]>>(
      '/monitor/metrics',
    );
    return unwrapApiResponse(res.data);
  },

  async queryPrometheus(params: {
    queryId: PrometheusQueryId;
    start?: number;
    end?: number;
    step?: number;
  }): Promise<PrometheusQueryResult> {
    const res = await apiClient.get<ApiResponse<PrometheusQueryResult>>(
      '/monitor/prometheus/query',
      { params },
    );
    return unwrapApiResponse(res.data);
  },
};
