import { Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/lib/constants';

interface UpcomingPageProps {
  title: string;
  milestone: 'M2' | 'M3';
  description: string;
}

export function UpcomingPage({
  title,
  milestone,
  description,
}: UpcomingPageProps) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">
          Scheduled for Milestone {milestone === 'M2' ? '2' : '3'}
        </p>
      </div>

      <EmptyState
        icon={<Clock className="h-6 w-6" />}
        title={`${title} — Upcoming in ${milestone}`}
        description={description}
        action={
          <Button asChild variant="outline">
            <Link to={ROUTES.DASHBOARD}>Back to Dashboard</Link>
          </Button>
        }
      />
    </div>
  );
}
