import { describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/api/client';
import { organizationsApi } from '@/api/organizations';
import { queuesApi } from '@/api/queues';

describe('M2 API modules route through Gateway paths', () => {
  it('organizationsApi calls tenant-scoped member endpoints', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: { success: true, message: 'OK', data: [], timestamp: 1 },
    });
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        message: 'Membership created',
        data: {
          id: 1,
          organizationId: 10,
          userId: 42,
          status: 'ACTIVE',
          roles: ['MEMBER'],
          createdAt: '2026-01-01T00:00:00Z',
        },
        timestamp: 1,
      },
    });

    await organizationsApi.listMembers(10);
    expect(getSpy).toHaveBeenCalledWith('/v1/organizations/10/members');

    await organizationsApi.addMember(10, { userId: 42, roles: ['MEMBER'] });
    expect(postSpy).toHaveBeenCalledWith('/v1/organizations/10/members', {
      userId: 42,
      roles: ['MEMBER'],
    });

    getSpy.mockRestore();
    postSpy.mockRestore();
  });

  it('queuesApi calls tenant-scoped queue and operator endpoints', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: { success: true, message: 'OK', data: [], timestamp: 1 },
    });
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        message: 'Next entry called',
        data: {
          entry: { id: 9, tokenNumber: 'A-001', status: 'CALLED' },
          assignment: { id: 3, status: 'ASSIGNED' },
          position: 1,
          queueStatus: 'OPEN',
        },
        timestamp: 1,
      },
    });

    await queuesApi.listEntries(10, 5, { status: 'WAITING', page: 0, size: 20 });
    expect(getSpy).toHaveBeenCalledWith(
      '/api/v1/organizations/10/queues/5/entries',
      { params: { status: 'WAITING', page: 0, size: 20 } },
    );

    await queuesApi.callNext(10, 5, {
      servicePoint: 'Counter-1',
      idempotencyKey: 'key-123',
    });
    expect(postSpy).toHaveBeenCalledWith(
      '/api/v1/organizations/10/queues/5/call-next',
      { servicePoint: 'Counter-1', idempotencyKey: 'key-123' },
    );

    getSpy.mockRestore();
    postSpy.mockRestore();
  });
});
