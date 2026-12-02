import { apiClient, unwrapApiResponse } from '@/api/client';
import type { ApiResponse } from '@/types/api';
import type {
  CreateOrganizationRequest,
  MembershipView,
  OrganizationView,
} from '@/types/organization';

export const organizationsApi = {
  async mine(): Promise<MembershipView[]> {
    const res = await apiClient.get<ApiResponse<MembershipView[]>>(
      '/v1/organizations/mine',
    );
    return unwrapApiResponse(res.data);
  },

  async getById(id: number): Promise<OrganizationView> {
    const res = await apiClient.get<ApiResponse<OrganizationView>>(
      `/v1/organizations/${id}`,
    );
    return unwrapApiResponse(res.data);
  },

  async create(req: CreateOrganizationRequest): Promise<OrganizationView> {
    const res = await apiClient.post<ApiResponse<OrganizationView>>(
      '/v1/organizations',
      req,
    );
    return unwrapApiResponse(res.data);
  },
};
