export const ROLE_LABELS = {
  ORG_ADMIN: 'Organization Admin',
  QUEUE_MANAGER: 'Queue Manager',
  INTERVIEWER: 'Interviewer / Operator',
  MEMBER: 'Member',
} as const;

export const ORGANIZATION_TYPE_SUGGESTIONS = [
  'UNIVERSITY',
  'CORPORATE',
  'HEALTHCARE',
  'PUBLIC_SERVICE',
  'OTHER',
] as const;

export const ROUTES = {
  LOGIN: '/login',
  REGISTER: '/register',
  ORGANIZATIONS: '/organizations',
  DASHBOARD: '/dashboard',
  MEMBERS: '/members',
  QUEUES: '/queues',
  QUEUE_ENTRIES: '/queues/entries',
  OPERATOR_CONSOLE: '/operator',
  DRIVES: '/drives',
  APPLICATIONS: '/applications',
  ROUNDS: '/rounds',
  ASSIGNMENTS: '/assignments',
  EVALUATIONS: '/evaluations',
  ANALYTICS: '/analytics',
  PROFILE: '/profile',
  MONITORING: '/monitoring',
  MICROSERVICES: '/microservices',
  ADMIN_OVERVIEW: '/admin/overview',
  ADMIN_ORGANIZATIONS: '/admin/organizations',
  ADMIN_USERS: '/admin/users',
  ADMIN_WORKERS: '/admin/workers',
  ADMIN_RATE_LIMITING: '/admin/rate-limiting',
  ADMIN_AUDIT_LOGS: '/admin/audit-logs',
  ADMIN_API_CATALOGUE: '/admin/api-catalogue',
  UNAUTHORIZED: '/unauthorized',
} as const;
