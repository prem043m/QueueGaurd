import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { analyticsApi } from '@/api/analytics';
import { drivesApi } from '@/api/drives';
import { AnalyticsPage } from '@/pages/organization/AnalyticsPage';

vi.mock('@/hooks/useOrganization', () => ({
  useOrganization: () => ({
    selectedOrganizationId: 10,
    activeOrganization: { id: 10, name: 'Acme Org' },
    activeRoles: ['ORG_ADMIN'],
  }),
}));

describe('AnalyticsPage', () => {
  it('renders QMS overview KPIs from AnalyticsController fixture without fabricated metrics', async () => {
    vi.spyOn(drivesApi, 'listDrives').mockResolvedValueOnce([]);
    vi.spyOn(analyticsApi, 'overview').mockResolvedValueOnce({
      from: null,
      to: null,
      totalPlacementDrives: 4,
      placementDrivesByStatus: { REGISTRATION_OPEN: 2, COMPLETED: 2 },
      totalCandidateApplications: 18,
      applicationsByStatus: { SUBMITTED: 10, ACCEPTED: 8 },
      totalCandidateProfiles: 25,
      totalInterviewRounds: 6,
      interviewRoundsByStatus: { OPEN: 2, CLOSED: 4 },
      totalInterviewEvaluations: 12,
      totalQueueEntries: 30,
      queueEntriesByStatus: { WAITING: 5, COMPLETED: 25 },
    });
    vi.spyOn(analyticsApi, 'departments').mockResolvedValueOnce([]);
    vi.spyOn(analyticsApi, 'interviewerWorkload').mockResolvedValueOnce({
      interviewers: [],
    });

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AnalyticsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('18')).toBeInTheDocument();
      expect(screen.getByText('25')).toBeInTheDocument();
    });
    expect(
      screen.getByText(/organization-level QMS data, not platform-wide metrics/i),
    ).toBeInTheDocument();
    expect(screen.getByText('No department analytics')).toBeInTheDocument();
    expect(
      screen.getByText('No interviewer workload data'),
    ).toBeInTheDocument();
  });
});
