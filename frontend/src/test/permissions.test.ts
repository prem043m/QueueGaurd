import { describe, expect, it } from 'vitest';
import {
  hasAnyRole,
  isDriveOrQueueManager,
  isInterviewer,
  isMember,
  isOperator,
  isOrgAdmin,
} from '@/lib/permissions';
import {
  filterNavItemsForRoles,
  ORGANIZATION_NAV_ITEMS,
} from '@/routes/navigation';

describe('permissions helpers', () => {
  it('returns false when roles are empty or undefined', () => {
    expect(hasAnyRole(undefined, ['ORG_ADMIN'])).toBe(false);
    expect(hasAnyRole([], ['MEMBER'])).toBe(false);
  });

  it('matches ORG_ADMIN across admin, manager, and operator helpers', () => {
    expect(isOrgAdmin(['ORG_ADMIN'])).toBe(true);
    expect(isDriveOrQueueManager(['ORG_ADMIN'])).toBe(true);
    expect(isOperator(['ORG_ADMIN'])).toBe(true);
    expect(isMember(['ORG_ADMIN'])).toBe(false);
  });

  it('matches INTERVIEWER for operator but not org admin or drive manager', () => {
    expect(isInterviewer(['INTERVIEWER'])).toBe(true);
    expect(isOperator(['INTERVIEWER'])).toBe(true);
    expect(isDriveOrQueueManager(['INTERVIEWER'])).toBe(false);
    expect(isOrgAdmin(['INTERVIEWER'])).toBe(false);
  });
});

describe('role-aware navigation filtering', () => {
  it('shows only non-org-scoped items when no active organization is selected', () => {
    const items = filterNavItemsForRoles(
      ORGANIZATION_NAV_ITEMS,
      false,
      ['ORG_ADMIN'],
    );
    expect(items.map((i) => i.label)).toEqual([
      'Dashboard',
      'Organizations',
      'Monitoring',
      'Microservices',
    ]);
  });

  it('hides Members, Operator Console, and Analytics from MEMBER-only users', () => {
    const items = filterNavItemsForRoles(
      ORGANIZATION_NAV_ITEMS,
      true,
      ['MEMBER'],
    );
    const labels = items.map((i) => i.label);
    expect(labels).toContain('Business Queues');
    expect(labels).toContain('Placement Drives');
    expect(labels).toContain('My Profile');
    expect(labels).not.toContain('Members');
    expect(labels).not.toContain('Operator Console');
    expect(labels).not.toContain('Analytics');
  });

  it('shows Members and Analytics to ORG_ADMIN', () => {
    const items = filterNavItemsForRoles(
      ORGANIZATION_NAV_ITEMS,
      true,
      ['ORG_ADMIN'],
    );
    const labels = items.map((i) => i.label);
    expect(labels).toContain('Members');
    expect(labels).toContain('Analytics');
    expect(labels).toContain('Operator Console');
    expect(labels).not.toContain('My Profile');
  });
});
