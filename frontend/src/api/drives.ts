import { apiClient, unwrapApiResponse } from '@/api/client';
import type { ApiResponse } from '@/types/api';
import type {
  CapacityRequest,
  InterviewRoundRequest,
  InterviewRoundStatus,
  InterviewRoundView,
  PlacementDriveRequest,
  PlacementDriveStatus,
  PlacementDriveView,
  UpdateInterviewRoundRequest,
  UpdatePlacementDriveRequest,
} from '@/types/phase3';

const base = (orgId: number) => `/api/v1/organizations/${orgId}`;

export const drivesApi = {
  async listDrives(
    orgId: number,
    status?: PlacementDriveStatus,
  ): Promise<PlacementDriveView[]> {
    const res = await apiClient.get<ApiResponse<PlacementDriveView[]>>(
      `${base(orgId)}/drives`,
      { params: status ? { status } : undefined },
    );
    return unwrapApiResponse(res.data);
  },

  async getDrive(orgId: number, driveId: number): Promise<PlacementDriveView> {
    const res = await apiClient.get<ApiResponse<PlacementDriveView>>(
      `${base(orgId)}/drives/${driveId}`,
    );
    return unwrapApiResponse(res.data);
  },

  async createDrive(
    orgId: number,
    req: PlacementDriveRequest,
  ): Promise<PlacementDriveView> {
    const res = await apiClient.post<ApiResponse<PlacementDriveView>>(
      `${base(orgId)}/drives`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async updateDrive(
    orgId: number,
    driveId: number,
    req: UpdatePlacementDriveRequest,
  ): Promise<PlacementDriveView> {
    const res = await apiClient.put<ApiResponse<PlacementDriveView>>(
      `${base(orgId)}/drives/${driveId}`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async updateCapacity(
    orgId: number,
    driveId: number,
    req: CapacityRequest,
  ): Promise<PlacementDriveView> {
    const res = await apiClient.patch<ApiResponse<PlacementDriveView>>(
      `${base(orgId)}/drives/${driveId}/capacity`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async transitionDrive(
    orgId: number,
    driveId: number,
    action: 'publish' | 'open' | 'close' | 'start' | 'complete' | 'cancel',
  ): Promise<PlacementDriveView> {
    const res = await apiClient.post<ApiResponse<PlacementDriveView>>(
      `${base(orgId)}/drives/${driveId}/${action}`,
    );
    return unwrapApiResponse(res.data);
  },

  async listRoundsByDrive(
    orgId: number,
    driveId: number,
  ): Promise<InterviewRoundView[]> {
    const res = await apiClient.get<ApiResponse<InterviewRoundView[]>>(
      `${base(orgId)}/drives/${driveId}/rounds`,
    );
    return unwrapApiResponse(res.data);
  },

  async listRoundsByStatus(
    orgId: number,
    status: InterviewRoundStatus,
  ): Promise<InterviewRoundView[]> {
    const res = await apiClient.get<ApiResponse<InterviewRoundView[]>>(
      `${base(orgId)}/rounds`,
      { params: { status } },
    );
    return unwrapApiResponse(res.data);
  },

  async getRound(orgId: number, roundId: number): Promise<InterviewRoundView> {
    const res = await apiClient.get<ApiResponse<InterviewRoundView>>(
      `${base(orgId)}/rounds/${roundId}`,
    );
    return unwrapApiResponse(res.data);
  },

  async createRound(
    orgId: number,
    driveId: number,
    req: InterviewRoundRequest,
  ): Promise<InterviewRoundView> {
    const res = await apiClient.post<ApiResponse<InterviewRoundView>>(
      `${base(orgId)}/drives/${driveId}/rounds`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async updateRound(
    orgId: number,
    roundId: number,
    req: UpdateInterviewRoundRequest,
  ): Promise<InterviewRoundView> {
    const res = await apiClient.put<ApiResponse<InterviewRoundView>>(
      `${base(orgId)}/rounds/${roundId}`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async transitionRound(
    orgId: number,
    roundId: number,
    action: 'open' | 'pause' | 'close',
  ): Promise<InterviewRoundView> {
    const res = await apiClient.post<ApiResponse<InterviewRoundView>>(
      `${base(orgId)}/rounds/${roundId}/${action}`,
    );
    return unwrapApiResponse(res.data);
  },
};
