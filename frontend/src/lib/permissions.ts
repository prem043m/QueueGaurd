import type { UserResponse } from '@/types/auth';
import type { OrganizationRole } from '@/types/organization';

export function isPlatformAdmin(user: UserResponse | null | undefined): boolean {
  return user?.platformRole === 'PLATFORM_ADMIN';
}

/**
 * UX-only role helpers derived from verified QMS backend rules
 * (TenantService, QueueService, Phase3Access).
 * Backend remains the sole authorization authority.
 */
export function hasAnyRole(
  userRoles: OrganizationRole[] | undefined,
  allowedRoles: OrganizationRole[],
): boolean {
  if (!userRoles || userRoles.length === 0) return false;
  return allowedRoles.some((role) => userRoles.includes(role));
}

export function isOrgAdmin(roles?: OrganizationRole[]): boolean {
  return hasAnyRole(roles, ['ORG_ADMIN']);
}

export function isDriveOrQueueManager(roles?: OrganizationRole[]): boolean {
  return hasAnyRole(roles, ['ORG_ADMIN', 'QUEUE_MANAGER']);
}

export function isOperator(roles?: OrganizationRole[]): boolean {
  return hasAnyRole(roles, ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER']);
}

export function isInterviewer(roles?: OrganizationRole[]): boolean {
  return hasAnyRole(roles, ['INTERVIEWER']);
}

export function isMember(roles?: OrganizationRole[]): boolean {
  return hasAnyRole(roles, ['MEMBER']);
}

export type CandidateRoundDecisionAction =
  | 'qualify'
  | 'disqualify'
  | 'select'
  | 'hold';

/**
 * Matches CandidateRoundService.requireDecisionAccess:
 * - ORG_ADMIN / QUEUE_MANAGER may record any decision including 'select' (SELECTED).
 * - INTERVIEWER (with active assignment) may record 'qualify', 'disqualify', or 'hold',
 *   but NEVER 'select' (SELECTED).
 */
export function allowedCandidateRoundDecisions(
  roles?: OrganizationRole[],
): CandidateRoundDecisionAction[] {
  if (isDriveOrQueueManager(roles)) {
    return ['qualify', 'disqualify', 'select', 'hold'];
  }
  if (isInterviewer(roles)) {
    return ['qualify', 'disqualify', 'hold'];
  }
  return [];
}
