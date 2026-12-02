import type { OrganizationRole } from '@/types/organization';
import { ROUTES } from '@/lib/constants';

export interface NavItem {
  label: string;
  path: string;
  icon:
    | 'LayoutDashboard'
    | 'Building2'
    | 'Users'
    | 'ListOrdered'
    | 'Ticket'
    | 'Headset'
    | 'Briefcase'
    | 'FileText'
    | 'CalendarRange'
    | 'UserCheck'
    | 'ClipboardCheck'
    | 'BarChart3'
    | 'UserCircle';
  allowedRoles?: OrganizationRole[];
  requiresOrg?: boolean;
  milestoneTag?: 'M2' | 'M3';
}

export const ORGANIZATION_NAV_ITEMS: NavItem[] = [
  {
    label: 'Dashboard',
    path: ROUTES.DASHBOARD,
    icon: 'LayoutDashboard',
  },
  {
    label: 'Organizations',
    path: ROUTES.ORGANIZATIONS,
    icon: 'Building2',
  },
  {
    label: 'Members',
    path: ROUTES.MEMBERS,
    icon: 'Users',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN'],
    milestoneTag: 'M2',
  },
  {
    label: 'Business Queues',
    path: ROUTES.QUEUES,
    icon: 'ListOrdered',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER', 'MEMBER'],
    milestoneTag: 'M2',
  },
  {
    label: 'Queue Entries',
    path: ROUTES.QUEUE_ENTRIES,
    icon: 'Ticket',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER', 'MEMBER'],
    milestoneTag: 'M2',
  },
  {
    label: 'Operator Console',
    path: ROUTES.OPERATOR_CONSOLE,
    icon: 'Headset',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER'],
    milestoneTag: 'M2',
  },
  {
    label: 'Placement Drives',
    path: ROUTES.DRIVES,
    icon: 'Briefcase',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'MEMBER'],
    milestoneTag: 'M3',
  },
  {
    label: 'Applications',
    path: ROUTES.APPLICATIONS,
    icon: 'FileText',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'MEMBER'],
    milestoneTag: 'M3',
  },
  {
    label: 'Interview Rounds',
    path: ROUTES.ROUNDS,
    icon: 'CalendarRange',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER', 'MEMBER'],
    milestoneTag: 'M3',
  },
  {
    label: 'Assignments',
    path: ROUTES.ASSIGNMENTS,
    icon: 'UserCheck',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER'],
    milestoneTag: 'M3',
  },
  {
    label: 'Evaluations',
    path: ROUTES.EVALUATIONS,
    icon: 'ClipboardCheck',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER'],
    milestoneTag: 'M3',
  },
  {
    label: 'Analytics',
    path: ROUTES.ANALYTICS,
    icon: 'BarChart3',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER'],
    milestoneTag: 'M3',
  },
  {
    label: 'My Profile',
    path: ROUTES.PROFILE,
    icon: 'UserCircle',
    requiresOrg: true,
    allowedRoles: ['MEMBER'],
    milestoneTag: 'M3',
  },
];

export function filterNavItemsForRoles(
  items: NavItem[],
  hasActiveOrg: boolean,
  roles: OrganizationRole[],
): NavItem[] {
  return items.filter((item) => {
    if (item.requiresOrg && !hasActiveOrg) return false;
    if (!item.allowedRoles) return true;
    return item.allowedRoles.some((r) => roles.includes(r));
  });
}
