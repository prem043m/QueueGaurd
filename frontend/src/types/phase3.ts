import type { QueueEntryView } from '@/types/queue';

/** Phase 3 Domain Enums */
export type PlacementDriveStatus =
  | 'DRAFT'
  | 'PUBLISHED'
  | 'REGISTRATION_OPEN'
  | 'REGISTRATION_CLOSED'
  | 'STARTED'
  | 'COMPLETED'
  | 'CANCELLED';

export type ApplicationStatus =
  | 'SUBMITTED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'WITHDRAWN';

export type EligibilityStatus = 'PENDING' | 'ELIGIBLE' | 'INELIGIBLE';

export type InterviewRoundStatus = 'DRAFT' | 'OPEN' | 'PAUSED' | 'CLOSED';

export type InterviewRoundType =
  | 'TECHNICAL'
  | 'HR'
  | 'MANAGERIAL'
  | 'GROUP_DISCUSSION'
  | 'OTHER';

export type InterviewerAssignmentStatus = 'ASSIGNED' | 'ACTIVE' | 'RELEASED';

export type CandidateRoundResult =
  | 'QUALIFIED'
  | 'DISQUALIFIED'
  | 'SELECTED'
  | 'HOLD';

export type EvaluationRecommendation =
  | 'RECOMMEND'
  | 'DO_NOT_RECOMMEND'
  | 'HOLD';

/** Placement Drive DTOs (Phase3Dtos) */
export interface PlacementDriveRequest {
  name: string;
  description?: string | null;
  registrationCapacity: number;
  registrationOpensAt?: string | null;
  registrationClosesAt?: string | null;
}

export interface UpdatePlacementDriveRequest {
  name: string;
  description?: string | null;
  registrationOpensAt?: string | null;
  registrationClosesAt?: string | null;
}

export interface CapacityRequest {
  capacity: number;
}

export interface PlacementDriveView {
  id: number;
  organizationId: number;
  name: string;
  description: string | null;
  registrationCapacity: number;
  status: PlacementDriveStatus;
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  createdBy: number;
  createdAt: string;
  updatedAt: string;
}

/** Candidate Profile DTOs (Phase3Dtos) */
export interface CandidateProfileRequest {
  studentName: string;
  email: string;
  registrationNumber?: string | null;
  phone?: string | null;
  department?: string | null;
  graduationYear?: number | null;
  cgpa?: number | null;
  resumeReference?: string | null;
  skills?: string | null;
}

export interface CandidateProfileView {
  id: number;
  organizationId: number;
  userId: number;
  studentName: string;
  registrationNumber: string | null;
  email: string;
  phone: string | null;
  department: string | null;
  graduationYear: number | null;
  cgpa: number | null;
  resumeReference: string | null;
  skills: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Candidate Application DTOs (Phase3Dtos) */
export interface SubmitApplicationRequest {
  candidateProfileId: number;
}

export interface EligibilityRequest {
  eligibilityStatus: EligibilityStatus;
  reason?: string | null;
}

export interface WithdrawApplicationRequest {
  reason?: string | null;
}

export interface CandidateApplicationView {
  id: number;
  organizationId: number;
  placementDriveId: number;
  applicationNumber: number;
  eligibilityStatus: EligibilityStatus;
  eligibilityReason: string | null;
  applicationStatus: ApplicationStatus;
  appliedAt: string;
  withdrawalReason: string | null;
  candidateProfileId: number;
  studentUserId: number;
  capacityReservedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Interview Round DTOs (Phase3Dtos) */
export interface InterviewRoundRequest {
  queueConfigurationId: number;
  roundNumber: number;
  name: string;
  description?: string | null;
  roundType: InterviewRoundType;
  scheduledStartAt: string;
  scheduledEndAt: string;
  qualificationCriteria: string;
}

export interface UpdateInterviewRoundRequest {
  name: string;
  description?: string | null;
  roundType: InterviewRoundType;
  scheduledStartAt: string;
  scheduledEndAt: string;
  qualificationCriteria: string;
}

export interface InterviewRoundView {
  id: number;
  organizationId: number;
  placementDriveId: number;
  queueConfigurationId: number;
  roundNumber: number;
  name: string;
  description: string | null;
  roundType: InterviewRoundType;
  scheduledStartAt: string;
  scheduledEndAt: string;
  status: InterviewRoundStatus;
  qualificationCriteria: string;
  createdBy: number;
  createdAt: string;
  updatedAt: string;
}

/** Interviewer Assignment DTOs (Phase3Dtos) */
export interface CreateInterviewerAssignmentRequest {
  interviewerUserId: number;
  panelName?: string | null;
  servicePoint?: string | null;
}

export interface ChangeInterviewerAssignmentStatusRequest {
  status: InterviewerAssignmentStatus;
}

export interface InterviewerAssignmentView {
  id: number;
  organizationId: number;
  interviewRoundId: number;
  interviewerUserId: number;
  panelName: string | null;
  servicePoint: string | null;
  assignedAt: string;
  status: InterviewerAssignmentStatus;
  createdAt: string;
  updatedAt: string;
}

/** Candidate Round DTOs (Phase3Dtos) */
export interface CandidateRoundDecisionRequest {
  reason?: string | null;
}

export interface CandidateRoundView {
  id: number;
  organizationId: number;
  candidateApplicationId: number;
  interviewRoundId: number;
  placementDriveId: number;
  queueConfigurationId: number;
  queueEntryId: number;
  result: CandidateRoundResult | null;
  decisionReason: string | null;
  decidedBy: number | null;
  decidedAt: string | null;
  queueEntry: QueueEntryView;
  createdAt: string;
  updatedAt: string;
}

/** Interview Evaluation DTOs (Phase3Dtos) */
export interface SubmitInterviewEvaluationRequest {
  technicalScore: number;
  communicationScore: number;
  problemSolvingScore: number;
  overallScore: number;
  recommendation: EvaluationRecommendation;
  feedback: string;
}

export interface InterviewEvaluationView {
  id: number;
  organizationId: number;
  candidateRoundId: number;
  interviewerUserId: number;
  technicalScore: number;
  communicationScore: number;
  problemSolvingScore: number;
  overallScore: number;
  recommendation: EvaluationRecommendation;
  feedback: string;
  submittedAt: string;
  createdAt: string;
}

/** Analytics DTOs (AnalyticsDtos) */
export interface OrganizationOverview {
  from: string | null;
  to: string | null;
  totalPlacementDrives: number;
  placementDrivesByStatus: Record<string, number>;
  totalCandidateApplications: number;
  applicationsByStatus: Record<string, number>;
  totalCandidateProfiles: number;
  totalInterviewRounds: number;
  interviewRoundsByStatus: Record<string, number>;
  totalInterviewEvaluations: number;
  totalQueueEntries: number;
  queueEntriesByStatus: Record<string, number>;
}

export interface DriveCapacitySummary {
  reservedAcceptedApplications: number;
  registrationCapacity: number;
  utilization: number;
}

export interface DriveAnalyticsSummary {
  driveId: number;
  driveName: string;
  driveStatus: string;
  registrationCapacity: number;
  totalApplications: number;
  applicationsByStatus: Record<string, number>;
  applicationsByEligibility: Record<string, number>;
  candidateRoundsByResult: Record<string, number>;
  capacity: DriveCapacitySummary;
}

export interface ApplicationFunnelStage {
  stageName: string;
  count: number;
  denominator: number;
  conversionRate: number;
}

export interface ApplicationFunnel {
  from: string | null;
  to: string | null;
  stages: ApplicationFunnelStage[];
}

export interface DepartmentAnalytics {
  department: string;
  totalCandidates: number;
  totalApplications: number;
  applicationsByStatus: Record<string, number>;
  interviewRegistered: number;
  qualified: number;
  selected: number;
  acceptanceRate: number;
  selectionRate: number;
}

export interface InterviewerWorkloadRow {
  interviewerUserId: number;
  activeAssignmentCount: number;
  assignedCandidateCount: number;
  completedEvaluationCount: number;
  pendingEvaluationCount: number;
  completionRate: number;
}

export interface InterviewerWorkload {
  interviewers: InterviewerWorkloadRow[];
}

export interface RoundProgressionRow {
  roundId: number;
  roundNumber: number;
  roundName: string;
  roundType: string;
  roundStatus: string;
  registeredCandidates: number;
  qualifiedCandidates: number;
  disqualifiedCandidates: number;
  selectedCandidates: number;
  holdCandidates: number;
  undecidedCandidates: number;
  evaluationCount: number;
  qualifiedRate: number;
  selectedRate: number;
}

export interface RoundProgression {
  from: string | null;
  to: string | null;
  driveId: number;
  rounds: RoundProgressionRow[];
}
