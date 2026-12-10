/** Mirrors com.queueguard.qms.domain.QueueType */
export type QueueType = 'GENERIC' | 'COUNTER' | 'APPOINTMENT' | 'WALK_IN';

/** Mirrors com.queueguard.qms.domain.OrderingPolicy */
export type OrderingPolicy = 'FIFO' | 'PRIORITY_FIFO';

/** Mirrors com.queueguard.qms.domain.QueueStatus */
export type QueueStatus = 'DRAFT' | 'OPEN' | 'PAUSED' | 'CLOSED' | 'ARCHIVED';

/** Mirrors com.queueguard.qms.domain.QueueEntryStatus */
export type QueueEntryStatus =
  | 'WAITING'
  | 'CALLED'
  | 'IN_SERVICE'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW'
  | 'SKIPPED';

/** Mirrors com.queueguard.qms.domain.QueueAssignmentStatus */
export type QueueAssignmentStatus =
  | 'ASSIGNED'
  | 'ACTIVE'
  | 'RELEASED'
  | 'COMPLETED';

/** Mirrors QueueDtos.CreateQueueConfigurationRequest */
export interface CreateQueueConfigurationRequest {
  name: string;
  description?: string | null;
  queueCode: string;
  queueType: QueueType;
  orderingPolicy: OrderingPolicy;
  maximumCapacity?: number | null;
  priorityEnabled: boolean;
  estimatedServiceDurationSeconds?: number | null;
}

/** Mirrors QueueDtos.UpdateQueueConfigurationRequest */
export interface UpdateQueueConfigurationRequest {
  name?: string;
  description?: string | null;
  maximumCapacity?: number | null;
  priorityEnabled?: boolean;
  estimatedServiceDurationSeconds?: number | null;
}

/** Mirrors QueueDtos.QueueConfigurationView */
export interface QueueConfigurationView {
  id: number;
  organizationId: number;
  name: string;
  description: string | null;
  queueCode: string;
  queueType: QueueType;
  orderingPolicy: OrderingPolicy;
  status: QueueStatus;
  maximumCapacity: number | null;
  priorityEnabled: boolean;
  estimatedServiceDurationSeconds: number | null;
  createdBy: number;
  createdAt: string;
  updatedAt: string;
  version: number;
}

/** Mirrors QueueDtos.CreateQueueEntryRequest */
export interface CreateQueueEntryRequest {
  externalReference?: string | null;
  participantUserId?: number | null;
  participantName: string;
  participantEmail?: string | null;
  priority?: number | null;
}

/** Mirrors QueueDtos.QueueEntryView */
export interface QueueEntryView {
  id: number;
  organizationId: number;
  queueConfigurationId: number;
  tokenNumber: string;
  externalReference: string | null;
  participantUserId: number | null;
  participantName: string;
  participantEmail: string | null;
  priority: number | null;
  status: QueueEntryStatus;
  joinedAt: string;
  calledAt: string | null;
  serviceStartedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  estimatedWaitSeconds: number | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

/** Mirrors QueueDtos.QueueEntryPositionView */
export interface QueueEntryPositionView {
  entryId: number;
  tokenNumber: string;
  status: QueueEntryStatus;
  position: number | null;
  entriesAhead: number | null;
  totalWaiting: number | null;
  estimatedWaitSeconds: number | null;
}

/** Mirrors QueueDtos.QueueEntryListView */
export interface QueueEntryListView {
  id: number;
  tokenNumber: string;
  participantName: string;
  status: QueueEntryStatus;
  priority: number | null;
  joinedAt: string;
  calledAt: string | null;
  serviceStartedAt: string | null;
}

/** Mirrors QueueDtos.QueueAssignmentView */
export interface QueueAssignmentView {
  id: number;
  organizationId: number;
  queueEntryId: number;
  operatorUserId: number;
  servicePoint: string | null;
  status: QueueAssignmentStatus;
  assignedAt: string;
  releasedAt: string | null;
  createdAt: string;
  version: number;
}

/** Mirrors QueueDtos.QueueStatisticsView */
export interface QueueStatisticsView {
  queueConfigurationId: number;
  queueName: string;
  queueCode: string;
  status: QueueStatus;
  totalEntries: number;
  waitingCount: number;
  calledCount: number;
  inServiceCount: number;
  completedCount: number;
  cancelledCount: number;
  noShowCount: number;
  skippedCount: number;
  averageServiceDurationSeconds: number;
  currentCapacityUsage: number;
  maximumCapacity: number | null;
}

/** Mirrors QueueDtos.QueueCurrentStateView */
export interface QueueCurrentStateView {
  queueConfigurationId: number;
  queueName: string;
  status: QueueStatus;
  currentlyServing: QueueEntryListView | null;
  nextInQueue: QueueEntryListView | null;
  waitingCount: number;
}

/** Mirrors QueueDtos.CallNextRequest */
export interface CallNextRequest {
  servicePoint?: string | null;
  idempotencyKey: string;
}

/** Mirrors QueueDtos.CallNextResponse */
export interface CallNextResponse {
  entry: QueueEntryView;
  assignment: QueueAssignmentView;
  position: number;
  queueStatus: string;
}

/** Mirrors QueueDtos.StartServiceRequest */
export interface StartServiceRequest {
  servicePoint?: string | null;
  idempotencyKey: string;
}
