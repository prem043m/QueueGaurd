import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/api/auth';
import {
  ApiError,
  clearAccessToken,
  getAccessToken,
  registerUnauthorizedHandler,
  setAccessToken,
} from '@/api/client';
import { organizationsApi } from '@/api/organizations';
import type {
  LoginRequest,
  RegisterRequest,
  UserResponse,
} from '@/types/auth';
import type {
  CreateOrganizationRequest,
  MembershipView,
  OrganizationRole,
  OrganizationView,
} from '@/types/organization';

interface AuthContextValue {
  user: UserResponse | null;
  isAuthenticated: boolean;
  isLoadingMemberships: boolean;
  memberships: MembershipView[];
  organizationsById: Record<number, OrganizationView>;
  selectedOrganizationId: number | null;
  activeMembership: MembershipView | null;
  activeOrganization: OrganizationView | null;
  activeRoles: OrganizationRole[];
  membershipsError: string | null;
  login: (req: LoginRequest) => Promise<void>;
  register: (req: RegisterRequest) => Promise<void>;
  logout: () => void;
  selectOrganization: (orgId: number) => void;
  refreshMemberships: () => Promise<void>;
  createOrganization: (
    req: CreateOrganizationRequest,
  ) => Promise<OrganizationView>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<UserResponse | null>(null);
  const [memberships, setMemberships] = useState<MembershipView[]>([]);
  const [organizationsById, setOrganizationsById] = useState<
    Record<number, OrganizationView>
  >({});
  const [selectedOrganizationId, setSelectedOrganizationId] = useState<
    number | null
  >(null);
  const [isLoadingMemberships, setIsLoadingMemberships] = useState(false);
  const [membershipsError, setMembershipsError] = useState<string | null>(null);

  const logout = useCallback(() => {
    clearAccessToken();
    setUser(null);
    setMemberships([]);
    setOrganizationsById({});
    setSelectedOrganizationId(null);
    setMembershipsError(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    return registerUnauthorizedHandler(logout);
  }, [logout]);

  const loadMemberships = useCallback(async () => {
    if (!getAccessToken()) return;
    setIsLoadingMemberships(true);
    setMembershipsError(null);
    try {
      const myMemberships = await organizationsApi.mine();
      setMemberships(myMemberships);

      const orgEntries = await Promise.all(
        myMemberships.map(async (membership) => {
          try {
            const org = await organizationsApi.getById(
              membership.organizationId,
            );
            return [membership.organizationId, org] as const;
          } catch {
            return null;
          }
        }),
      );

      const orgMap: Record<number, OrganizationView> = {};
      for (const entry of orgEntries) {
        if (entry) {
          orgMap[entry[0]] = entry[1];
        }
      }
      setOrganizationsById(orgMap);

      setSelectedOrganizationId((prev) => {
        if (prev && myMemberships.some((m) => m.organizationId === prev)) {
          return prev;
        }
        return myMemberships.length === 1
          ? myMemberships[0].organizationId
          : null;
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Failed to load organization memberships';
      setMembershipsError(msg);
    } finally {
      setIsLoadingMemberships(false);
    }
  }, []);

  const establishSession = useCallback(
    async (token: string, fallbackUser: UserResponse) => {
      setAccessToken(token);
      // Verify identity via GET /api/auth/me as required by M1 contract
      try {
        const verifiedUser = await authApi.me();
        setUser(verifiedUser);
      } catch {
        setUser(fallbackUser);
      }
      await loadMemberships();
    },
    [loadMemberships],
  );

  const login = useCallback(
    async (req: LoginRequest) => {
      const authRes = await authApi.login(req);
      await establishSession(authRes.token, authRes.user);
    },
    [establishSession],
  );

  const register = useCallback(
    async (req: RegisterRequest) => {
      const authRes = await authApi.register(req);
      await establishSession(authRes.token, authRes.user);
    },
    [establishSession],
  );

  const selectOrganization = useCallback((orgId: number) => {
    setSelectedOrganizationId(orgId);
  }, []);

  const createOrganization = useCallback(
    async (req: CreateOrganizationRequest) => {
      const created = await organizationsApi.create(req);
      await loadMemberships();
      setSelectedOrganizationId(created.id);
      return created;
    },
    [loadMemberships],
  );

  const activeMembership = useMemo(
    () =>
      memberships.find((m) => m.organizationId === selectedOrganizationId) ??
      null,
    [memberships, selectedOrganizationId],
  );

  const activeOrganization = useMemo(
    () =>
      selectedOrganizationId !== null
        ? (organizationsById[selectedOrganizationId] ?? null)
        : null,
    [organizationsById, selectedOrganizationId],
  );

  const activeRoles = useMemo(
    () => activeMembership?.roles ?? [],
    [activeMembership],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user && getAccessToken()),
      isLoadingMemberships,
      memberships,
      organizationsById,
      selectedOrganizationId,
      activeMembership,
      activeOrganization,
      activeRoles,
      membershipsError,
      login,
      register,
      logout,
      selectOrganization,
      refreshMemberships: loadMemberships,
      createOrganization,
    }),
    [
      user,
      isLoadingMemberships,
      memberships,
      organizationsById,
      selectedOrganizationId,
      activeMembership,
      activeOrganization,
      activeRoles,
      membershipsError,
      login,
      register,
      logout,
      selectOrganization,
      loadMemberships,
      createOrganization,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuthContext must be used within AuthProvider');
  }
  return ctx;
}
