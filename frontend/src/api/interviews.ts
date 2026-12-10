import { apiClient, unwrapApiResponse } from '@/api/client';
import type { ApiResponse } from '@/types/api';
import type {
  ChangeInterviewerAssignmentStatusRequest,
  CreateInterviewerAssignmentRequest,
  InterviewerAssignmentView,
  InterviewEvaluationView,
  SubmitInterviewEvaluationRequest,
} from '@/types/phase3';

const base = (orgId: number) => `/api/v1/organizations/${orgId}`;

export const interviewsApi = {
  async assignInterviewer(
    orgId: number,
    roundId: number,
    req: CreateInterviewerAssignmentRequest,
  ): Promise<InterviewerAssignmentView> {
    const res = await apiClient.post<ApiResponse<InterviewerAssignmentView>>(
      `${base(orgId)}/rounds/${roundId}/assignments`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async listAssignmentsForRound(
    orgId: number,
    roundId: number,
  ): Promise<InterviewerAssignmentView[]> {
    const res = await apiClient.get<ApiResponse<InterviewerAssignmentView[]>>(
      `${base(orgId)}/rounds/${roundId}/assignments`,
    );
    return unwrapApiResponse(res.data);
  },

  async listMyAssignments(
    orgId: number,
  ): Promise<InterviewerAssignmentView[]> {
    const res = await apiClient.get<ApiResponse<InterviewerAssignmentView[]>>(
      `${base(orgId)}/assignments/me`,
    );
    return unwrapApiResponse(res.data);
  },

  async getAssignment(
    orgId: number,
    assignmentId: number,
  ): Promise<InterviewerAssignmentView> {
    const res = await apiClient.get<ApiResponse<InterviewerAssignmentView>>(
      `${base(orgId)}/assignments/${assignmentId}`,
    );
    return unwrapApiResponse(res.data);
  },

  async changeAssignmentStatus(
    orgId: number,
    assignmentId: number,
    req: ChangeInterviewerAssignmentStatusRequest,
  ): Promise<InterviewerAssignmentView> {
    const res = await apiClient.patch<ApiResponse<InterviewerAssignmentView>>(
      `${base(orgId)}/assignments/${assignmentId}`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async submitEvaluation(
    orgId: number,
    candidateRoundId: number,
    req: SubmitInterviewEvaluationRequest,
  ): Promise<InterviewEvaluationView> {
    const res = await apiClient.post<ApiResponse<InterviewEvaluationView>>(
      `${base(orgId)}/candidate-rounds/${candidateRoundId}/evaluations`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async listEvaluationsForCandidateRound(
    orgId: number,
    candidateRoundId: number,
  ): Promise<InterviewEvaluationView[]> {
    const res = await apiClient.get<ApiResponse<InterviewEvaluationView[]>>(
      `${base(orgId)}/candidate-rounds/${candidateRoundId}/evaluations`,
    );
    return unwrapApiResponse(res.data);
  },

  async listMyEvaluations(orgId: number): Promise<InterviewEvaluationView[]> {
    const res = await apiClient.get<ApiResponse<InterviewEvaluationView[]>>(
      `${base(orgId)}/evaluations/me`,
    );
    return unwrapApiResponse(res.data);
  },
};
