import { apiClient, unwrapApiResponse } from '@/api/client';
import type { ApiResponse } from '@/types/api';
import type {
  CandidateApplicationView,
  CandidateProfileRequest,
  CandidateProfileView,
  CandidateRoundDecisionRequest,
  CandidateRoundView,
  EligibilityRequest,
  SubmitApplicationRequest,
  WithdrawApplicationRequest,
} from '@/types/phase3';

const base = (orgId: number) => `/api/v1/organizations/${orgId}`;

export const candidatesApi = {
  async createProfile(
    orgId: number,
    req: CandidateProfileRequest,
  ): Promise<CandidateProfileView> {
    const res = await apiClient.post<ApiResponse<CandidateProfileView>>(
      `${base(orgId)}/candidates/profiles`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async getMyProfile(orgId: number): Promise<CandidateProfileView> {
    const res = await apiClient.get<ApiResponse<CandidateProfileView>>(
      `${base(orgId)}/candidates/profiles/me`,
    );
    return unwrapApiResponse(res.data);
  },

  async getProfile(
    orgId: number,
    profileId: number,
  ): Promise<CandidateProfileView> {
    const res = await apiClient.get<ApiResponse<CandidateProfileView>>(
      `${base(orgId)}/candidates/profiles/${profileId}`,
    );
    return unwrapApiResponse(res.data);
  },

  async updateProfile(
    orgId: number,
    profileId: number,
    req: CandidateProfileRequest,
  ): Promise<CandidateProfileView> {
    const res = await apiClient.put<ApiResponse<CandidateProfileView>>(
      `${base(orgId)}/candidates/profiles/${profileId}`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async submitApplication(
    orgId: number,
    driveId: number,
    req: SubmitApplicationRequest,
  ): Promise<CandidateApplicationView> {
    const res = await apiClient.post<ApiResponse<CandidateApplicationView>>(
      `${base(orgId)}/drives/${driveId}/applications`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async listMyApplications(orgId: number): Promise<CandidateApplicationView[]> {
    const res = await apiClient.get<ApiResponse<CandidateApplicationView[]>>(
      `${base(orgId)}/applications/me`,
    );
    return unwrapApiResponse(res.data);
  },

  async listDriveApplications(
    orgId: number,
    driveId: number,
  ): Promise<CandidateApplicationView[]> {
    const res = await apiClient.get<ApiResponse<CandidateApplicationView[]>>(
      `${base(orgId)}/drives/${driveId}/applications`,
    );
    return unwrapApiResponse(res.data);
  },

  async getApplication(
    orgId: number,
    applicationId: number,
  ): Promise<CandidateApplicationView> {
    const res = await apiClient.get<ApiResponse<CandidateApplicationView>>(
      `${base(orgId)}/applications/${applicationId}`,
    );
    return unwrapApiResponse(res.data);
  },

  async updateEligibility(
    orgId: number,
    applicationId: number,
    req: EligibilityRequest,
  ): Promise<CandidateApplicationView> {
    const res = await apiClient.patch<ApiResponse<CandidateApplicationView>>(
      `${base(orgId)}/applications/${applicationId}/eligibility`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async acceptApplication(
    orgId: number,
    applicationId: number,
  ): Promise<CandidateApplicationView> {
    const res = await apiClient.post<ApiResponse<CandidateApplicationView>>(
      `${base(orgId)}/applications/${applicationId}/accept`,
    );
    return unwrapApiResponse(res.data);
  },

  async rejectApplication(
    orgId: number,
    applicationId: number,
  ): Promise<CandidateApplicationView> {
    const res = await apiClient.post<ApiResponse<CandidateApplicationView>>(
      `${base(orgId)}/applications/${applicationId}/reject`,
    );
    return unwrapApiResponse(res.data);
  },

  async withdrawApplication(
    orgId: number,
    applicationId: number,
    req?: WithdrawApplicationRequest,
  ): Promise<CandidateApplicationView> {
    const res = await apiClient.post<ApiResponse<CandidateApplicationView>>(
      `${base(orgId)}/applications/${applicationId}/withdraw`,
      req ?? {},
    );
    return unwrapApiResponse(res.data);
  },

  async registerCandidateRound(
    orgId: number,
    roundId: number,
    applicationId: number,
  ): Promise<CandidateRoundView> {
    const res = await apiClient.post<ApiResponse<CandidateRoundView>>(
      `${base(orgId)}/rounds/${roundId}/applications/${applicationId}/register`,
    );
    return unwrapApiResponse(res.data);
  },

  async listCandidatesForRound(
    orgId: number,
    roundId: number,
  ): Promise<CandidateRoundView[]> {
    const res = await apiClient.get<ApiResponse<CandidateRoundView[]>>(
      `${base(orgId)}/rounds/${roundId}/candidates`,
    );
    return unwrapApiResponse(res.data);
  },

  async listRoundsForApplication(
    orgId: number,
    applicationId: number,
  ): Promise<CandidateRoundView[]> {
    const res = await apiClient.get<ApiResponse<CandidateRoundView[]>>(
      `${base(orgId)}/applications/${applicationId}/rounds`,
    );
    return unwrapApiResponse(res.data);
  },

  async getCandidateRound(
    orgId: number,
    roundId: number,
    applicationId: number,
  ): Promise<CandidateRoundView> {
    const res = await apiClient.get<ApiResponse<CandidateRoundView>>(
      `${base(orgId)}/rounds/${roundId}/applications/${applicationId}`,
    );
    return unwrapApiResponse(res.data);
  },

  async decideCandidateRound(
    orgId: number,
    applicationId: number,
    roundId: number,
    decision: 'qualify' | 'disqualify' | 'select' | 'hold',
    req?: CandidateRoundDecisionRequest,
  ): Promise<CandidateRoundView> {
    const res = await apiClient.post<ApiResponse<CandidateRoundView>>(
      `${base(orgId)}/applications/${applicationId}/rounds/${roundId}/${decision}`,
      req ?? {},
    );
    return unwrapApiResponse(res.data);
  },

  async progressCandidateRound(
    orgId: number,
    applicationId: number,
    roundId: number,
  ): Promise<CandidateRoundView> {
    const res = await apiClient.post<ApiResponse<CandidateRoundView>>(
      `${base(orgId)}/applications/${applicationId}/rounds/${roundId}/progress`,
    );
    return unwrapApiResponse(res.data);
  },
};
