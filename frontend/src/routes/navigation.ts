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
    | 'UserCircle'
    | 'Activity'
    | 'Server'
    | 'Cpu'
    | 'ShieldAlert'
    | 'FileSearch'
    | 'BookOpen';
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
  },
  {
    label: 'Business Queues',
    path: ROUTES.QUEUES,
    icon: 'ListOrdered',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER', 'MEMBER'],
  },
  {
    label: 'Queue Entries',
    path: ROUTES.QUEUE_ENTRIES,
    icon: 'Ticket',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER', 'MEMBER'],
  },
  {
    label: 'Operator Console',
    path: ROUTES.OPERATOR_CONSOLE,
    icon: 'Headset',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER'],
  },
  {
    label: 'Placement Drives',
    path: ROUTES.DRIVES,
    icon: 'Briefcase',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'MEMBER'],
  },
  {
    label: 'Applications',
    path: ROUTES.APPLICATIONS,
    icon: 'FileText',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'MEMBER'],
  },
  {
    label: 'Interview Rounds',
    path: ROUTES.ROUNDS,
    icon: 'CalendarRange',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER', 'MEMBER'],
  },
  {
    label: 'Assignments',
    path: ROUTES.ASSIGNMENTS,
    icon: 'UserCheck',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER'],
  },
  {
    label: 'Evaluations',
    path: ROUTES.EVALUATIONS,
    icon: 'ClipboardCheck',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER', 'INTERVIEWER'],
  },
  {
    label: 'Analytics',
    path: ROUTES.ANALYTICS,
    icon: 'BarChart3',
    requiresOrg: true,
    allowedRoles: ['ORG_ADMIN', 'QUEUE_MANAGER'],
  },
  {
    label: 'My Profile',
    path: ROUTES.PROFILE,
    icon: 'UserCircle',
    requiresOrg: true,
    allowedRoles: ['MEMBER'],
  },
  {
    label: 'Monitoring',
    path: ROUTES.MONITORING,
    icon: 'Activity',
  },
  {
    label: 'Microservices',
    path: ROUTES.MICROSERVICES,
    icon: 'Server',
  },
];

export const PLATFORM_ADMIN_NAV_ITEMS: NavItem[] = [
  {
    label: 'System Overview',
    path: ROUTES.ADMIN_OVERVIEW,
    icon: 'LayoutDashboard',
  },
  {
    label: 'Global Organizations',
    path: ROUTES.ADMIN_ORGANIZATIONS,
    icon: 'Building2',
  },
  {
    label: 'Global Users',
    path: ROUTES.ADMIN_USERS,
    icon: 'Users',
  },
  {
    label: 'Workers',
    path: ROUTES.ADMIN_WORKERS,
    icon: 'Cpu',
  },
  {
    label: 'Rate Limiting',
    path: ROUTES.ADMIN_RATE_LIMITING,
    icon: 'ShieldAlert',
  },
  {
    label: 'Audit Logs',
    path: ROUTES.ADMIN_AUDIT_LOGS,
    icon: 'FileSearch',
  },
  {
    label: 'API Catalogue',
    path: ROUTES.ADMIN_API_CATALOGUE,
    icon: 'BookOpen',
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
