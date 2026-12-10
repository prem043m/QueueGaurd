/** Mirrors WorkerEngine.stats() */
export interface WorkerStats {
  workerId: string;
  paused: boolean;
  inFlight: number;
  availablePermits: number;
  processedOk: number;
  processedFail: number;
  uptimeMs: number;
}

/** Mirrors RateLimitDtos.AdaptiveView */
export interface AdaptiveView {
  multiplier: number;
  targetMultiplier: number;
  loadScore: number;
  baseLimitPerSec: number;
  effectiveLimitPerSec: number;
  updatedAt: string;
}

/** Mirrors RateLimitDtos.BanView */
export interface BanView {
  ip: string;
  strikes: number;
  bannedUntil: string;
  reason: string | null;
  updatedAt: string;
}

/** Mirrors RateLimitDtos.BanListResponse */
export interface BanListResponse {
  activeBans: number;
  bans: BanView[];
}

/** Mirrors RateLimitDtos.IpStateView */
export interface IpStateView {
  ip: string;
  strikes: number;
  banned: boolean;
  bannedUntil: string | null;
  tokensRemaining: number;
  multiplier: string;
}

/** Mirrors com.queueguard.gateway.entity.AuditLog */
export interface AuditLogEntry {
  id: number;
  requestId: string | null;
  ip: string;
  method: string;
  path: string;
  status: number;
  decision: string;
  userId: string | null;
  createdAt: string;
}
