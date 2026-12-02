/** Mirrors com.queueguard.qms.domain.OrganizationRole */
export type OrganizationRole =
  | 'ORG_ADMIN'
  | 'QUEUE_MANAGER'
  | 'INTERVIEWER'
  | 'MEMBER';

/** Mirrors com.queueguard.qms.domain.OrganizationStatus */
export type OrganizationStatus = 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';

/** Mirrors com.queueguard.qms.domain.MembershipStatus */
export type MembershipStatus = 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';

/** Mirrors com.queueguard.qms.dto.QmsDtos.CreateOrganizationRequest */
export interface CreateOrganizationRequest {
  name: string;
  organizationType: string;
}

/** Mirrors com.queueguard.qms.dto.QmsDtos.AddMembershipRequest */
export interface AddMembershipRequest {
  userId: number;
  roles: OrganizationRole[];
}

/** Mirrors com.queueguard.qms.dto.QmsDtos.UpdateRolesRequest */
export interface UpdateRolesRequest {
  roles: OrganizationRole[];
}

/** Mirrors com.queueguard.qms.dto.QmsDtos.UpdateMembershipStatusRequest */
export interface UpdateMembershipStatusRequest {
  status: MembershipStatus;
}

/** Mirrors com.queueguard.qms.dto.QmsDtos.OrganizationView */
export interface OrganizationView {
  id: number;
  name: string;
  organizationType: string;
  status: OrganizationStatus;
  createdAt: string;
  updatedAt: string;
}

/** Mirrors com.queueguard.qms.dto.QmsDtos.MembershipView */
export interface MembershipView {
  id: number;
  organizationId: number;
  userId: number;
  status: MembershipStatus;
  roles: OrganizationRole[];
  createdAt: string;
}
