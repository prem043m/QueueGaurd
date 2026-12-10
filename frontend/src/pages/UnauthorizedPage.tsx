import { ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/lib/constants';

export function UnauthorizedPage() {
  return (
    <div className="mx-auto max-w-lg py-10">
      <EmptyState
        icon={<ShieldAlert className="h-6 w-6 text-destructive" />}
        title="Access denied for current role"
        description="Your active organization membership does not include the role required for this section. Switch organizations or contact an organization administrator."
        action={
          <Button asChild variant="outline">
            <Link to={ROUTES.DASHBOARD}>Return to Dashboard</Link>
          </Button>
        }
      />
    </div>
  );
}
