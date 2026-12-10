import { useMemo } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Cpu,
  FileSearch,
  FileText,
  Headset,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  Server,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  UserCheck,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Breadcrumbs } from '@/components/common/Breadcrumbs';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useLayoutContext } from '@/context/LayoutContext';
import { useAuth } from '@/hooks/useAuth';
import { useOrganization } from '@/hooks/useOrganization';
import { ROUTES } from '@/lib/constants';
import { formatRoleBadge } from '@/lib/format';
import { isPlatformAdmin } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import {
  filterNavItemsForRoles,
  ORGANIZATION_NAV_ITEMS,
  PLATFORM_ADMIN_NAV_ITEMS,
  type NavItem,
} from '@/routes/navigation';

const ICONS: Record<NavItem['icon'], typeof LayoutDashboard> = {
  LayoutDashboard,
  Building2,
  Users,
  ListOrdered,
  Ticket,
  Headset,
  Briefcase,
  FileText,
  CalendarRange,
  UserCheck,
  ClipboardCheck,
  BarChart3,
  UserCircle,
  Activity,
  Server,
  Cpu,
  ShieldAlert,
  FileSearch,
  BookOpen,
};

export function OrganizationLayout() {
  const { user, logout } = useAuth();
  const {
    memberships,
    organizationsById,
    selectedOrganizationId,
    activeOrganization,
    activeRoles,
    selectOrganization,
  } = useOrganization();
  const {
    sidebarCollapsed,
    mobileNavOpen,
    toggleSidebar,
    setMobileNavOpen,
    closeMobileNav,
  } = useLayoutContext();
  const navigate = useNavigate();
  const location = useLocation();
  const prefersReducedMotion = useReducedMotion();

  const visibleNavItems = useMemo(
    () =>
      filterNavItemsForRoles(
        ORGANIZATION_NAV_ITEMS,
        selectedOrganizationId !== null,
        activeRoles,
      ),
    [selectedOrganizationId, activeRoles],
  );

  const handleLogout = () => {
    logout();
    navigate(ROUTES.LOGIN, { replace: true });
  };

  const renderNavLinks = (collapsed: boolean, onNavigate?: () => void) => (
    <nav aria-label="Organization navigation" className="flex-1 space-y-1 p-2 overflow-y-auto">
      {visibleNavItems.map((item) => {
        const Icon = ICONS[item.icon];
        return (
          <NavLink
            key={item.path}
            to={item.path}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                collapsed && 'justify-center px-2',
              )
            }
            title={collapsed ? item.label : undefined}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {!collapsed ? (
              <>
                <span className="flex-1 truncate">{item.label}</span>
                {item.milestoneTag ? (
                  <Badge
                    variant="secondary"
                    className="ml-auto px-1.5 py-0 text-[10px]"
                  >
                    {item.milestoneTag}
                  </Badge>
                ) : null}
              </>
            ) : null}
          </NavLink>
        );
      })}

      {isPlatformAdmin(user) ? (
        <div className="pt-4">
          {!collapsed ? (
            <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Platform Operations
            </p>
          ) : (
            <div className="my-2 border-t" />
          )}
          {PLATFORM_ADMIN_NAV_ITEMS.map((item) => {
            const Icon = ICONS[item.icon];
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                    collapsed && 'justify-center px-2',
                  )
                }
                title={collapsed ? item.label : undefined}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed ? (
                  <span className="flex-1 truncate">{item.label}</span>
                ) : null}
              </NavLink>
            );
          })}
        </div>
      ) : null}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to main content
      </a>
      {/* Desktop collapsible sidebar */}
      <aside
        className={cn(
          'hidden md:flex md:flex-col border-r bg-card transition-all duration-200',
          sidebarCollapsed ? 'w-16' : 'w-64',
        )}
      >
        <div className="flex h-14 items-center justify-between border-b px-3">
          {!sidebarCollapsed ? (
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <span className="font-bold tracking-tight">QueueGuard</span>
            </div>
          ) : (
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <ShieldCheck className="h-4 w-4" />
            </div>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={cn('h-8 w-8', sidebarCollapsed && 'hidden')}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
        </div>

        {sidebarCollapsed ? (
          <div className="flex justify-center border-b py-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleSidebar}
              aria-label="Expand sidebar"
              className="h-8 w-8"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        ) : null}

        {renderNavLinks(sidebarCollapsed)}

        {!sidebarCollapsed && activeRoles.length > 0 ? (
          <div className="border-t p-3">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Active Roles
            </p>
            <div className="flex flex-wrap gap-1">
              {activeRoles.map((role) => (
                <Badge key={role} variant="outline" className="text-[11px]">
                  {formatRoleBadge(role)}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}
      </aside>

      {/* Mobile drawer navigation */}
      <AnimatePresence>
        {mobileNavOpen ? (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.15 }}
              className="fixed inset-0 bg-black/50"
              onClick={closeMobileNav}
            />
            <motion.aside
              initial={{ x: prefersReducedMotion ? 0 : -280 }}
              animate={{ x: 0 }}
              exit={{ x: prefersReducedMotion ? 0 : -280 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
              className="relative z-10 flex w-72 flex-col bg-card shadow-xl"
            >
              <div className="flex h-14 items-center justify-between border-b px-4">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
                    <ShieldCheck className="h-4 w-4" />
                  </div>
                  <span className="font-bold">QueueGuard</span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={closeMobileNav}
                  aria-label="Close navigation menu"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              {renderNavLinks(false, closeMobileNav)}
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Main content area */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="flex h-14 items-center justify-between gap-4 border-b bg-card px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <Breadcrumbs />
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {memberships.length > 0 ? (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="hidden sm:inline">Org:</span>
                <select
                  aria-label="Select active organization"
                  value={selectedOrganizationId ?? ''}
                  onChange={(e) => {
                    const nextId = Number(e.target.value);
                    if (!Number.isNaN(nextId) && nextId > 0) {
                      selectOrganization(nextId);
                    }
                  }}
                  className="h-9 max-w-[180px] rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="" disabled>
                    Select organization…
                  </option>
                  {memberships.map((m) => {
                    const org = organizationsById[m.organizationId];
                    return (
                      <option key={m.organizationId} value={m.organizationId}>
                        {org ? org.name : `Organization #${m.organizationId}`}
                      </option>
                    );
                  })}
                </select>
              </label>
            ) : null}

            <ThemeToggle />

            <div className="hidden sm:flex flex-col items-end text-right leading-tight">
              <span className="text-sm font-medium">
                {user?.displayName ?? 'User'}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {activeOrganization ? activeOrganization.name : user?.email}
              </span>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 p-4 sm:p-6 focus:outline-none">
          <motion.div
            key={location.pathname}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>
    </div>
  );
}
