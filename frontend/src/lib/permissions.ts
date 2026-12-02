import type { OrganizationRole } from '@/types/organization';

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
