import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { adminApi } from '@/api/admin';
import { apiClient } from '@/api/client';
import { isPlatformAdmin } from '@/lib/permissions';
import { PlatformAdminRoute } from '@/routes/PlatformAdminRoute';

let mockUser: { platformRole?: string } | null = null;

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: mockUser }),
}));

describe('M5 PLATFORM_ADMIN permissions & route guard', () => {
  it('identifies PLATFORM_ADMIN only when platformRole === PLATFORM_ADMIN', () => {
    expect(isPlatformAdmin(null)).toBe(false);
    expect(isPlatformAdmin({ id: 1, email: 'a@b.com', displayName: 'A', platformRole: 'USER', createdAt: '' })).toBe(false);
    expect(isPlatformAdmin({ id: 1, email: 'a@b.com', displayName: 'A', platformRole: 'PLATFORM_ADMIN', createdAt: '' })).toBe(true);
  });

  it('redirects non-PLATFORM_ADMIN users to /unauthorized', () => {
    mockUser = { platformRole: 'USER' };
    render(
      <MemoryRouter initialEntries={['/admin/overview']}>
        <Routes>
          <Route element={<PlatformAdminRoute />}>
            <Route path="/admin/overview" element={<div>Admin Console</div>} />
          </Route>
          <Route path="/unauthorized" element={<div>Unauthorized</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Unauthorized')).toBeInTheDocument();
  });

  it('allows PLATFORM_ADMIN users into PlatformAdminRoute', () => {
    mockUser = { platformRole: 'PLATFORM_ADMIN' };
    render(
      <MemoryRouter initialEntries={['/admin/overview']}>
        <Routes>
          <Route element={<PlatformAdminRoute />}>
            <Route path="/admin/overview" element={<div>Admin Console</div>} />
          </Route>
          <Route path="/unauthorized" element={<div>Unauthorized</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('Admin Console')).toBeInTheDocument();
  });
});

describe('M5 adminApi Gateway routing', () => {
  it('calls Gateway-routed global admin endpoints', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: { success: true, message: 'OK', data: [], timestamp: 1 },
    });
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      data: { success: true, message: 'OK', data: 'w-1', timestamp: 1 },
    });

    await adminApi.listOrganizations('acme');
    expect(getSpy).toHaveBeenCalledWith('/v1/admin/organizations', {
      params: { q: 'acme' },
    });

    await adminApi.listUsers('jane');
    expect(getSpy).toHaveBeenCalledWith('/api/auth/admin/users', {
      params: { q: 'jane' },
    });

    await adminApi.listAuditLogs({ ip: '10.0.0.1', limit: 50 });
    expect(getSpy).toHaveBeenCalledWith('/api/admin/audit-logs', {
      params: { ip: '10.0.0.1', limit: 50 },
    });

    await adminApi.pauseWorker();
    expect(postSpy).toHaveBeenCalledWith('/api/workers/pause');

    getSpy.mockRestore();
    postSpy.mockRestore();
  });
});
