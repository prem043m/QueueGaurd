import { useAuthContext } from '@/context/AuthContext';

export function useOrganization() {
  const {
    memberships,
    organizationsById,
    selectedOrganizationId,
    activeMembership,
    activeOrganization,
    activeRoles,
    isLoadingMemberships,
    membershipsError,
    selectOrganization,
    refreshMemberships,
    createOrganization,
  } = useAuthContext();

  return {
    memberships,
    organizationsById,
    selectedOrganizationId,
    activeMembership,
    activeOrganization,
    activeRoles,
    isLoadingMemberships,
    membershipsError,
    selectOrganization,
    refreshMemberships,
    createOrganization,
  };
}
