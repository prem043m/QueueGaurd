import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { ROUTES } from '@/lib/constants';
import { isPlatformAdmin } from '@/lib/permissions';

/**
 * UX-only route guard for PLATFORM_ADMIN operations console.
 * Backend filters and controllers enforce PLATFORM_ADMIN on every request.
 */
export function PlatformAdminRoute() {
  const { user } = useAuth();

  if (!isPlatformAdmin(user)) {
    return <Navigate to={ROUTES.UNAUTHORIZED} replace />;
  }

  return <Outlet />;
}
