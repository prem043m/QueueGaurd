import { Navigate, Outlet } from 'react-router-dom';
import { useOrganization } from '@/hooks/useOrganization';
import { ROUTES } from '@/lib/constants';
import { hasAnyRole } from '@/lib/permissions';
import type { OrganizationRole } from '@/types/organization';

interface RoleRouteProps {
  allowedRoles: OrganizationRole[];
}

/**
 * UX-only route guard based on the active organization's membership roles.
 * Server-side authorization in QMS remains the sole security authority.
 */
export function RoleRoute({ allowedRoles }: RoleRouteProps) {
  const { selectedOrganizationId, activeRoles, isLoadingMemberships } =
    useOrganization();

  if (isLoadingMemberships) {
    return null;
  }

  if (selectedOrganizationId === null) {
    return <Navigate to={ROUTES.ORGANIZATIONS} replace />;
  }

  if (!hasAnyRole(activeRoles, allowedRoles)) {
    return <Navigate to={ROUTES.UNAUTHORIZED} replace />;
  }

  return <Outlet />;
}
