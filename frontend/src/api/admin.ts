import { apiClient, unwrapApiResponse } from '@/api/client';
import type {
  AdaptiveView,
  AuditLogEntry,
  BanListResponse,
  BanView,
  IpStateView,
  WorkerStats,
} from '@/types/admin';
import type { ApiResponse } from '@/types/api';
import type { UserResponse } from '@/types/auth';
import type { OrganizationView } from '@/types/organization';

export const adminApi = {
  async listOrganizations(q?: string): Promise<OrganizationView[]> {
    const res = await apiClient.get<ApiResponse<OrganizationView[]>>(
      '/v1/admin/organizations',
      { params: q ? { q } : undefined },
    );
    return unwrapApiResponse(res.data);
  },

  async listUsers(q?: string): Promise<UserResponse[]> {
    const res = await apiClient.get<ApiResponse<UserResponse[]>>(
      '/api/auth/admin/users',
      { params: q ? { q } : undefined },
    );
    return unwrapApiResponse(res.data);
  },

  async listAuditLogs(params?: {
    ip?: string;
    limit?: number;
  }): Promise<AuditLogEntry[]> {
    const res = await apiClient.get<ApiResponse<AuditLogEntry[]>>(
      '/api/admin/audit-logs',
      { params },
    );
    return unwrapApiResponse(res.data);
  },

  async getWorkerStats(): Promise<WorkerStats> {
    const res = await apiClient.get<ApiResponse<WorkerStats>>(
      '/api/workers/stats',
    );
    return unwrapApiResponse(res.data);
  },

  async pauseWorker(): Promise<string> {
    const res = await apiClient.post<ApiResponse<string>>('/api/workers/pause');
    return unwrapApiResponse(res.data);
  },

  async resumeWorker(): Promise<string> {
    const res = await apiClient.post<ApiResponse<string>>(
      '/api/workers/resume',
    );
    return unwrapApiResponse(res.data);
  },

  async getRateLimitAdaptive(): Promise<AdaptiveView> {
    const res = await apiClient.get<ApiResponse<AdaptiveView>>(
      '/api/ratelimit/adaptive',
    );
    return unwrapApiResponse(res.data);
  },

  async getRateLimitBans(): Promise<BanListResponse> {
    const res = await apiClient.get<ApiResponse<BanListResponse>>(
      '/api/ratelimit/bans',
    );
    return unwrapApiResponse(res.data);
  },

  async getRateLimitIpState(ip: string): Promise<IpStateView> {
    const res = await apiClient.get<ApiResponse<IpStateView>>(
      `/api/ratelimit/ips/${encodeURIComponent(ip)}`,
    );
    return unwrapApiResponse(res.data);
  },

  async banIp(
    ip: string,
    minutes = 10,
    reason?: string,
  ): Promise<BanView> {
    const res = await apiClient.post<ApiResponse<BanView>>(
      `/api/ratelimit/ban/${encodeURIComponent(ip)}`,
      null,
      { params: { minutes, ...(reason ? { reason } : {}) } },
    );
    return unwrapApiResponse(res.data);
  },

  async unbanIp(ip: string): Promise<string> {
    const res = await apiClient.delete<ApiResponse<string>>(
      `/api/ratelimit/bans/${encodeURIComponent(ip)}`,
    );
    return unwrapApiResponse(res.data);
  },
};
