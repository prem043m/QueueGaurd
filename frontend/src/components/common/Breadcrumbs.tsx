import { ChevronRight, Home } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { ROUTES } from '@/lib/constants';

const SEGMENT_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  organizations: 'Organizations',
  members: 'Members',
  queues: 'Business Queues',
  entries: 'Queue Entries',
  operator: 'Operator Console',
  drives: 'Placement Drives',
  applications: 'Applications',
  rounds: 'Interview Rounds',
  assignments: 'Assignments',
  evaluations: 'Evaluations',
  analytics: 'Analytics',
  profile: 'My Profile',
  monitoring: 'Monitoring',
  microservices: 'Microservices',
  admin: 'Platform Admin',
  overview: 'System Overview',
  workers: 'Workers',
  'rate-limiting': 'Rate Limiting',
  'audit-logs': 'Audit Logs',
  'api-catalogue': 'API Catalogue',
  unauthorized: 'Access Denied',
};

export function Breadcrumbs() {
  const { pathname } = useLocation();
  const segments = pathname.split('/').filter(Boolean);

  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
      <Link
        to={ROUTES.DASHBOARD}
        className="flex items-center text-muted-foreground hover:text-foreground transition-colors"
        aria-label="Home"
      >
        <Home className="h-4 w-4" />
      </Link>
      {segments.map((segment, index) => {
        const href = '/' + segments.slice(0, index + 1).join('/');
        const isLast = index === segments.length - 1;
        const label = SEGMENT_LABELS[segment] ?? segment;
        return (
          <span key={href} className="flex items-center gap-1.5">
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            {isLast ? (
              <span className="font-medium text-foreground">{label}</span>
            ) : (
              <Link
                to={href}
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                {label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
