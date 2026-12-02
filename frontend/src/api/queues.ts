import { apiClient, unwrapApiResponse } from '@/api/client';
import type { ApiResponse } from '@/types/api';
import type {
  CallNextRequest,
  CallNextResponse,
  CreateQueueConfigurationRequest,
  CreateQueueEntryRequest,
  QueueConfigurationView,
  QueueCurrentStateView,
  QueueEntryListView,
  QueueEntryPositionView,
  QueueEntryStatus,
  QueueEntryView,
  QueueStatisticsView,
  StartServiceRequest,
  UpdateQueueConfigurationRequest,
} from '@/types/queue';

const base = (orgId: number) => `/api/v1/organizations/${orgId}/queues`;

export const queuesApi = {
  async list(orgId: number): Promise<QueueConfigurationView[]> {
    const res = await apiClient.get<ApiResponse<QueueConfigurationView[]>>(
      base(orgId),
    );
    return unwrapApiResponse(res.data);
  },

  async get(orgId: number, queueId: number): Promise<QueueConfigurationView> {
    const res = await apiClient.get<ApiResponse<QueueConfigurationView>>(
      `${base(orgId)}/${queueId}`,
    );
    return unwrapApiResponse(res.data);
  },

  async create(
    orgId: number,
    req: CreateQueueConfigurationRequest,
  ): Promise<QueueConfigurationView> {
    const res = await apiClient.post<ApiResponse<QueueConfigurationView>>(
      base(orgId),
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async update(
    orgId: number,
    queueId: number,
    req: UpdateQueueConfigurationRequest,
  ): Promise<QueueConfigurationView> {
    const res = await apiClient.patch<ApiResponse<QueueConfigurationView>>(
      `${base(orgId)}/${queueId}`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async open(orgId: number, queueId: number): Promise<QueueConfigurationView> {
    const res = await apiClient.post<ApiResponse<QueueConfigurationView>>(
      `${base(orgId)}/${queueId}/open`,
    );
    return unwrapApiResponse(res.data);
  },

  async pause(orgId: number, queueId: number): Promise<QueueConfigurationView> {
    const res = await apiClient.post<ApiResponse<QueueConfigurationView>>(
      `${base(orgId)}/${queueId}/pause`,
    );
    return unwrapApiResponse(res.data);
  },

  async resume(
    orgId: number,
    queueId: number,
  ): Promise<QueueConfigurationView> {
    const res = await apiClient.post<ApiResponse<QueueConfigurationView>>(
      `${base(orgId)}/${queueId}/resume`,
    );
    return unwrapApiResponse(res.data);
  },

  async close(orgId: number, queueId: number): Promise<QueueConfigurationView> {
    const res = await apiClient.post<ApiResponse<QueueConfigurationView>>(
      `${base(orgId)}/${queueId}/close`,
    );
    return unwrapApiResponse(res.data);
  },

  /**
   * Returns a plain List<QueueEntryListView> (no total-page metadata from backend).
   */
  async listEntries(
    orgId: number,
    queueId: number,
    params?: { status?: QueueEntryStatus; page?: number; size?: number },
  ): Promise<QueueEntryListView[]> {
    const res = await apiClient.get<ApiResponse<QueueEntryListView[]>>(
      `${base(orgId)}/${queueId}/entries`,
      { params },
    );
    return unwrapApiResponse(res.data);
  },

  async createEntry(
    orgId: number,
    queueId: number,
    req: CreateQueueEntryRequest,
  ): Promise<QueueEntryView> {
    const res = await apiClient.post<ApiResponse<QueueEntryView>>(
      `${base(orgId)}/${queueId}/entries`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async getEntry(
    orgId: number,
    queueId: number,
    entryId: number,
  ): Promise<QueueEntryView> {
    const res = await apiClient.get<ApiResponse<QueueEntryView>>(
      `${base(orgId)}/${queueId}/entries/${entryId}`,
    );
    return unwrapApiResponse(res.data);
  },

  async getEntryPosition(
    orgId: number,
    queueId: number,
    entryId: number,
  ): Promise<QueueEntryPositionView> {
    const res = await apiClient.get<ApiResponse<QueueEntryPositionView>>(
      `${base(orgId)}/${queueId}/entries/${entryId}/position`,
    );
    return unwrapApiResponse(res.data);
  },

  async cancelEntry(
    orgId: number,
    queueId: number,
    entryId: number,
  ): Promise<QueueEntryView> {
    const res = await apiClient.post<ApiResponse<QueueEntryView>>(
      `${base(orgId)}/${queueId}/entries/${entryId}/cancel`,
    );
    return unwrapApiResponse(res.data);
  },

  async callNext(
    orgId: number,
    queueId: number,
    req: CallNextRequest,
  ): Promise<CallNextResponse> {
    const res = await apiClient.post<ApiResponse<CallNextResponse>>(
      `${base(orgId)}/${queueId}/call-next`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async startService(
    orgId: number,
    queueId: number,
    entryId: number,
    req: StartServiceRequest,
  ): Promise<QueueEntryView> {
    const res = await apiClient.post<ApiResponse<QueueEntryView>>(
      `${base(orgId)}/${queueId}/entries/${entryId}/start`,
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async completeService(
    orgId: number,
    queueId: number,
    entryId: number,
  ): Promise<QueueEntryView> {
    const res = await apiClient.post<ApiResponse<QueueEntryView>>(
      `${base(orgId)}/${queueId}/entries/${entryId}/complete`,
    );
    return unwrapApiResponse(res.data);
  },

  async markNoShow(
    orgId: number,
    queueId: number,
    entryId: number,
  ): Promise<QueueEntryView> {
    const res = await apiClient.post<ApiResponse<QueueEntryView>>(
      `${base(orgId)}/${queueId}/entries/${entryId}/no-show`,
    );
    return unwrapApiResponse(res.data);
  },

  async requeueEntry(
    orgId: number,
    queueId: number,
    entryId: number,
  ): Promise<QueueEntryView> {
    const res = await apiClient.post<ApiResponse<QueueEntryView>>(
      `${base(orgId)}/${queueId}/entries/${entryId}/requeue`,
    );
    return unwrapApiResponse(res.data);
  },

  async skipEntry(
    orgId: number,
    queueId: number,
    entryId: number,
  ): Promise<QueueEntryView> {
    const res = await apiClient.post<ApiResponse<QueueEntryView>>(
      `${base(orgId)}/${queueId}/entries/${entryId}/skip`,
    );
    return unwrapApiResponse(res.data);
  },

  async getStats(
    orgId: number,
    queueId: number,
  ): Promise<QueueStatisticsView> {
    const res = await apiClient.get<ApiResponse<QueueStatisticsView>>(
      `${base(orgId)}/${queueId}/stats`,
    );
    return unwrapApiResponse(res.data);
  },

  async getCurrentState(
    orgId: number,
    queueId: number,
  ): Promise<QueueCurrentStateView> {
    const res = await apiClient.get<ApiResponse<QueueCurrentStateView>>(
      `${base(orgId)}/${queueId}/current`,
    );
    return unwrapApiResponse(res.data);
  },
};
