import { apiClient, unwrapApiResponse } from '@/api/client';
import type { ApiResponse } from '@/types/api';
import type {
  ApplicationFunnel,
  DepartmentAnalytics,
  DriveAnalyticsSummary,
  InterviewerWorkload,
  OrganizationOverview,
  RoundProgression,
} from '@/types/phase3';

const base = (orgId: number) => `/api/v1/organizations/${orgId}/analytics`;

export const analyticsApi = {
  async overview(
    orgId: number,
    params?: { from?: string; to?: string },
  ): Promise<OrganizationOverview> {
    const res = await apiClient.get<ApiResponse<OrganizationOverview>>(
      `${base(orgId)}/overview`,
      { params },
    );
    return unwrapApiResponse(res.data);
  },

  async driveSummary(
    orgId: number,
    driveId: number,
  ): Promise<DriveAnalyticsSummary> {
    const res = await apiClient.get<ApiResponse<DriveAnalyticsSummary>>(
      `${base(orgId)}/drives/${driveId}`,
    );
    return unwrapApiResponse(res.data);
  },

  async applicationFunnel(
    orgId: number,
    driveId: number,
    params?: { from?: string; to?: string },
  ): Promise<ApplicationFunnel> {
    const res = await apiClient.get<ApiResponse<ApplicationFunnel>>(
      `${base(orgId)}/drives/${driveId}/applications/funnel`,
      { params },
    );
    return unwrapApiResponse(res.data);
  },

  async departments(
    orgId: number,
    params?: { from?: string; to?: string },
  ): Promise<DepartmentAnalytics[]> {
    const res = await apiClient.get<ApiResponse<DepartmentAnalytics[]>>(
      `${base(orgId)}/departments`,
      { params },
    );
    return unwrapApiResponse(res.data);
  },

  async interviewerWorkload(
    orgId: number,
    params?: { driveId?: number; roundId?: number; interviewerId?: number },
  ): Promise<InterviewerWorkload> {
    const res = await apiClient.get<ApiResponse<InterviewerWorkload>>(
      `${base(orgId)}/interviewers/workload`,
      { params },
    );
    return unwrapApiResponse(res.data);
  },

  async roundProgression(
    orgId: number,
    driveId: number,
    params?: { from?: string; to?: string },
  ): Promise<RoundProgression> {
    const res = await apiClient.get<ApiResponse<RoundProgression>>(
      `${base(orgId)}/drives/${driveId}/rounds/progression`,
      { params },
    );
    return unwrapApiResponse(res.data);
  },
};
