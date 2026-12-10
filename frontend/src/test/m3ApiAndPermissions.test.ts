import { describe, expect, it, vi } from 'vitest';
import { analyticsApi } from '@/api/analytics';
import { candidatesApi } from '@/api/candidates';
import { apiClient } from '@/api/client';
import { drivesApi } from '@/api/drives';
import { interviewsApi } from '@/api/interviews';
import { allowedCandidateRoundDecisions } from '@/lib/permissions';

describe('M3 candidate-round decision permissions', () => {
  it('allows ORG_ADMIN and QUEUE_MANAGER to select candidates', () => {
    expect(allowedCandidateRoundDecisions(['ORG_ADMIN'])).toContain('select');
    expect(allowedCandidateRoundDecisions(['QUEUE_MANAGER'])).toContain(
      'select',
    );
  });

  it('prohibits INTERVIEWER from SELECTED decision while allowing qualify, disqualify, hold', () => {
    const interviewerDecisions = allowedCandidateRoundDecisions([
      'INTERVIEWER',
    ]);
    expect(interviewerDecisions).toEqual(['qualify', 'disqualify', 'hold']);
    expect(interviewerDecisions).not.toContain('select');
  });

  it('returns no decisions for MEMBER-only users', () => {
    expect(allowedCandidateRoundDecisions(['MEMBER'])).toEqual([]);
  });
});

describe('M3 API modules route through Gateway paths', () => {
  it('drivesApi calls verified drive and round endpoints', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: { success: true, message: 'OK', data: [], timestamp: 1 },
    });
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        message: 'Placement drive published',
        data: { id: 3, status: 'PUBLISHED' },
        timestamp: 1,
      },
    });

    await drivesApi.listDrives(10, 'REGISTRATION_OPEN');
    expect(getSpy).toHaveBeenCalledWith('/api/v1/organizations/10/drives', {
      params: { status: 'REGISTRATION_OPEN' },
    });

    await drivesApi.transitionDrive(10, 3, 'publish');
    expect(postSpy).toHaveBeenCalledWith(
      '/api/v1/organizations/10/drives/3/publish',
    );

    getSpy.mockRestore();
    postSpy.mockRestore();
  });

  it('candidatesApi calls verified profile, application, and candidate-round endpoints', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      data: { success: true, message: 'OK', data: { id: 1 }, timestamp: 1 },
    });

    await candidatesApi.submitApplication(10, 5, { candidateProfileId: 77 });
    expect(postSpy).toHaveBeenCalledWith(
      '/api/v1/organizations/10/drives/5/applications',
      { candidateProfileId: 77 },
    );

    await candidatesApi.decideCandidateRound(10, 12, 4, 'qualify', {
      reason: 'Strong algorithms',
    });
    expect(postSpy).toHaveBeenCalledWith(
      '/api/v1/organizations/10/applications/12/rounds/4/qualify',
      { reason: 'Strong algorithms' },
    );

    postSpy.mockRestore();
  });

  it('interviewsApi and analyticsApi call verified endpoints', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: { success: true, message: 'OK', data: {}, timestamp: 1 },
    });

    await interviewsApi.listMyAssignments(10);
    expect(getSpy).toHaveBeenCalledWith(
      '/api/v1/organizations/10/assignments/me',
    );

    await analyticsApi.overview(10, { from: '2026-01-01T00:00:00Z' });
    expect(getSpy).toHaveBeenCalledWith(
      '/api/v1/organizations/10/analytics/overview',
      { params: { from: '2026-01-01T00:00:00Z' } },
    );

    getSpy.mockRestore();
  });
});
