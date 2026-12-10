import { apiClient, unwrapApiResponse } from '@/api/client';
import type { ApiResponse } from '@/types/api';
import type {
  AddMembershipRequest,
  CreateOrganizationRequest,
  MembershipView,
  OrganizationView,
  UpdateMembershipStatusRequest,
  UpdateRolesRequest,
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

  async listMembers(orgId: number): Promise<MembershipView[]> {
    const res = await apiClient.get<ApiResponse<MembershipView[]>>(
      `/v1/organizations/${orgId}/members`,
    );
    return unwrapApiResponse(res.data);
  },

  async getMember(orgId: number, memberId: number): Promise<MembershipView> {
    const res = await apiClient.get<ApiResponse<MembershipView>>(
      `/v1/organizations/${orgId}/members/${memberId}`,
    );
    return unwrapApiResponse(res.data);
  },

  async addMember(
    orgId: number,
    req: AddMembershipRequest,
  ): Promise<MembershipView> {
    const res = await apiClient.post<ApiResponse<MembershipView>>(
      `/v1/organizations/${orgId}/members`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async updateMemberRoles(
    orgId: number,
    memberId: number,
    req: UpdateRolesRequest,
  ): Promise<MembershipView> {
    const res = await apiClient.patch<ApiResponse<MembershipView>>(
      `/v1/organizations/${orgId}/members/${memberId}/roles`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async updateMemberStatus(
    orgId: number,
    memberId: number,
    req: UpdateMembershipStatusRequest,
  ): Promise<MembershipView> {
    const res = await apiClient.patch<ApiResponse<MembershipView>>(
      `/v1/organizations/${orgId}/members/${memberId}/status`,
      req,
    );
    return unwrapApiResponse(res.data);
  },
};
