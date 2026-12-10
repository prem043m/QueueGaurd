# QueueGuard Frontend — Integration Notes

## 1. Session & Token Storage Behavior (M1)

- **In-memory JWT only:** The frontend stores the bearer JWT returned by `POST /api/auth/login` and `POST /api/auth/register` in module memory (`src/api/client.ts`) and never writes it to `localStorage` or `sessionStorage`.
- **Reload behavior:** Because the backend does not currently provide a cookie-based BFF session or `/api/auth/refresh` endpoint, refreshing the browser tab clears the in-memory token and redirects the user to `/login`.
- **401 handling:** Any `401` response on an authenticated request clears the in-memory token, resets `AuthContext` state, clears the TanStack Query cache, and redirects to `/login`. Credentials failures on `/api/auth/login` and `/api/auth/register` are surfaced inline without triggering a redirect loop.

## 2. Verified Backend Contracts (M1)

- `AuthController.java` & `AuthDtos.java`:
  - `POST /api/auth/register` (`email`, `password` 8–128, `displayName` 2–120) → `ApiResponse<AuthResponse>`
  - `POST /api/auth/login` (`email`, `password`) → `ApiResponse<AuthResponse>`
  - `GET /api/auth/me` → `ApiResponse<UserResponse>` (`id`, `email`, `displayName`, `createdAt`)
- `TenantController.java` & `QmsDtos.java`:
  - `GET /v1/organizations/mine` → `ApiResponse<List<MembershipView>>` (active memberships only, sorted by `createdAt` desc)
  - `GET /v1/organizations/{id}` → `ApiResponse<OrganizationView>`
  - `POST /v1/organizations` (`name` 2–160, `organizationType` max 60) → `ApiResponse<OrganizationView>` (creator becomes `ORG_ADMIN`)
- `OrganizationRole.java`: `ORG_ADMIN`, `QUEUE_MANAGER`, `INTERVIEWER`, `MEMBER`.

## 3. Audit-vs-Code Discrepancies Observed in M1

- **No discrepancies** were found between `docs/FRONTEND_READINESS_AUDIT.md` and the inspected M1 controller/DTO files (`AuthController.java`, `AuthDtos.java`, `AuthService.java`, `TenantController.java`, `QmsDtos.java`, `TenantService.java`, `JwtAuthFilter.java`, `JwtIdentityFilter.java`, `JwtUtil.java`, `OrganizationRole.java`).
- Note: `MembershipView` from `GET /v1/organizations/mine` returns `organizationId` without `organizationName`, so the frontend resolves organization display names via `GET /v1/organizations/{id}` (consistent with the audit).

## 4. Verified Backend Contracts & Authorization (M2)

- **Member Management** (`TenantController.java`, `TenantService.java`, `QmsDtos.java`):
  - `GET /v1/organizations/{id}/members` — `ORG_ADMIN` only
  - `GET /v1/organizations/{org}/members/{id}` — `ORG_ADMIN` only
  - `POST /v1/organizations/{id}/members` — `ORG_ADMIN` only; paste-user-ID flow (`userId`, non-empty `roles`); cannot add self (`403`)
  - `PATCH /v1/organizations/{org}/members/{id}/roles` — `ORG_ADMIN` only; cannot modify self (`403`)
  - `PATCH /v1/organizations/{org}/members/{id}/status` — `ORG_ADMIN` only; cannot modify self (`403`)
  - **Unsupported:** User directory search and email invitations do not exist on the backend.
- **Business Queues, Entries & Operator Console** (`QueueController.java`, `QueueService.java`, `QueueDtos.java`):
  - `GET /api/v1/organizations/{orgId}/queues` & `GET .../queues/{queueId}` — any active organization member
  - `POST .../queues`, `PATCH .../queues/{queueId}`, `POST .../open`, `/pause`, `/resume`, `/close` — `ORG_ADMIN` or `QUEUE_MANAGER`
  - `POST .../queues/{queueId}/entries` — any active member may register self (`participantUserId === actor`); `ORG_ADMIN` or `QUEUE_MANAGER` may register other members or external participants (`participantUserId === null`)
  - `GET .../queues/{queueId}/entries` — any active member; returns plain `List<QueueEntryListView>` with no pagination total metadata
  - `GET .../entries/{entryId}`, `GET .../entries/{entryId}/position`, `GET .../stats`, `GET .../current` — any active member
  - `POST .../entries/{entryId}/cancel` — participant (own entry) or `ORG_ADMIN`/`QUEUE_MANAGER`
  - `POST .../call-next`, `POST .../entries/{entryId}/start`, `/complete`, `/no-show`, `/requeue`, `/skip` — `ORG_ADMIN`, `QUEUE_MANAGER`, or `INTERVIEWER` (`call-next` and `start` require `idempotencyKey` 1–50 chars)
- **M2 Audit-vs-Code Discrepancies:** None found; `QueueController.java`, `QueueDtos.java`, `QueueService.java`, `TenantController.java`, `QmsDtos.java`, and `TenantService.java` match `docs/FRONTEND_READINESS_AUDIT.md`.

## 5. Verified Backend Contracts & Authorization (M3)

- **Placement Drives & Interview Rounds** (`PlacementDriveController.java`, `InterviewRoundController.java`, `Phase3Dtos.java`, `Phase3Access.java`):
  - `GET /drives`, `GET /drives/{driveId}`, `GET /drives/{driveId}/rounds` — `MEMBER`, `ORG_ADMIN`, or `QUEUE_MANAGER` (`INTERVIEWER`-only users cannot list all drives; they use `GET /assignments/me` + `GET /rounds/{roundId}`).
  - `POST/PUT/PATCH /drives...`, drive lifecycle (`/publish`, `/open`, `/close`, `/start`, `/complete`, `/cancel`), `POST/PUT /rounds...`, `GET /rounds?status=`, round lifecycle (`/open`, `/pause`, `/close`) — `ORG_ADMIN` or `QUEUE_MANAGER` only. Draft rounds only are editable via `PUT /rounds/{roundId}`.
- **Candidate Profiles & Applications** (`CandidateProfileController.java`, `CandidateApplicationController.java`):
  - `POST /candidates/profiles`, `GET /candidates/profiles/me`, `POST /drives/{driveId}/applications`, `GET /applications/me` — `MEMBER` (own profile/applications).
  - `GET /candidates/profiles/{id}`, `PUT /candidates/profiles/{id}`, `GET /applications/{id}`, `POST /applications/{id}/withdraw` — owner (`MEMBER`) or `ORG_ADMIN`/`QUEUE_MANAGER`.
  - `GET /drives/{driveId}/applications`, `PATCH /applications/{id}/eligibility`, `POST /applications/{id}/accept`, `/reject` — `ORG_ADMIN` or `QUEUE_MANAGER`.
- **Candidate Rounds, Assignments & Evaluations** (`CandidateRoundController.java`, `CandidateRoundService.java`, `InterviewerAssignmentController.java`, `InterviewEvaluationController.java`):
  - `GET /assignments/me`, `GET /evaluations/me` — `INTERVIEWER` (assignment-scoped).
  - `POST /rounds/{roundId}/assignments`, `GET /rounds/{roundId}/assignments`, `PATCH /assignments/{id}`, `POST /rounds/{roundId}/applications/{appId}/register`, `POST .../progress` — `ORG_ADMIN` or `QUEUE_MANAGER`.
  - `GET /rounds/{roundId}/candidates`, `GET /candidate-rounds/{id}/evaluations` — `ORG_ADMIN`, `QUEUE_MANAGER`, or assigned `INTERVIEWER`.
  - `POST /applications/{appId}/rounds/{roundId}/qualify`, `/disqualify`, `/hold` — `ORG_ADMIN`, `QUEUE_MANAGER`, or assigned `INTERVIEWER` (only after queue entry is `COMPLETED`).
  - `POST /applications/{appId}/rounds/{roundId}/select` (`SELECTED`) — **`ORG_ADMIN` or `QUEUE_MANAGER` ONLY**; `CandidateRoundService.requireDecisionAccess` explicitly rejects `INTERVIEWER` with `403`.
  - `POST /candidate-rounds/{id}/evaluations` — `INTERVIEWER` with active assignment (`technicalScore`, `communicationScore`, `problemSolvingScore`, `overallScore` 0.00–100.00, `recommendation`, `feedback`).
- **Organization Analytics** (`AnalyticsController.java`, `AnalyticsDtos.java`):
  - `GET /analytics/overview`, `/drives/{driveId}`, `/drives/{driveId}/applications/funnel`, `/departments`, `/interviewers/workload`, `/drives/{driveId}/rounds/progression` — `ORG_ADMIN` or `QUEUE_MANAGER` only; all metrics are organization-scoped QMS data.
- **M3 Audit-vs-Code Discrepancies:** None found; all 8 Phase 3 controllers and `Phase3Access.java` match `docs/FRONTEND_READINESS_AUDIT.md`.

## 6. Monitoring, S1 & Prometheus Proxy (M4)

- **S1 Security Fix:**
  - `JwtAuthFilter.java` (`api-gateway`) now enforces user JWT authentication on `/monitor/**` (in addition to `/api/**` and `/v1/**`).
  - `MonitorServiceAuthFilter.java` (`monitor-service`) now enforces user Bearer JWT validation on `GET /monitor/**` while preserving Ed25519/RSA service-JWT validation on `POST /monitor/metrics` from `worker-service`.
- **Authenticated Prometheus Proxy:**
  - `GET /monitor/prometheus/query?queryId=...&start=...&end=...&step=...` in `MonitorController.java` / `PrometheusProxyService.java`.
  - Uses a strict server-side allowlist of the 7 verified custom metrics (`ratelimit_requests_rate`, `gateway_ratelimit_responses_rate`, `queue_messages_rate`, `worker_jobs_rate`, `worker_jobs_in_flight`, `outbox_pending`, `inbox_pending`), validates `start < end`, max 24h window, `step` 15–3600s, 5s timeout, 512KB response cap, and never exposes Prometheus URLs or credentials.
  - Note: In M4, the proxy requires an authenticated user JWT; M5 will tighten this to `PLATFORM_ADMIN` once the `PLATFORM_ADMIN` role is introduced.
- **Grafana Deep Links:**
  - Uses the 7 verified UIDs from `deploy/observability/grafana/dashboards/*.json`. Links are only rendered when `VITE_GRAFANA_BASE_URL` is explicitly configured; otherwise an unavailable state is shown.

## 7. Security Backlog (S2–S4) & PLATFORM_ADMIN Authority (M5)

### Infrastructure vs. Business Queue Authorization Matrix (S3)

| Service / Domain | Endpoints | Ownership / Tenant Model | Required Authority |
|---|---|---|---|
| **QMS Business Queues** (`queue-management-service`) | `/api/v1/organizations/{orgId}/queues/**` | Tenant-scoped (`organizationId` + `Membership`) | Active org member (`ORG_ADMIN` / `QUEUE_MANAGER` / `INTERVIEWER` / `MEMBER` per operation) |
| **Infrastructure Queue Service** (`queue-service`) | `/api/queues/**`, `/api/messages/**` | Global queue names (`QueueDef.name`), no tenant/org context | `PLATFORM_ADMIN` only (`QueueServiceAuthFilter`) |
| **Worker Service** (`worker-service`) — **S2** | `/api/workers/stats`, `/pause`, `/resume` | Platform-wide worker engine | `PLATFORM_ADMIN` only (`WorkerAdminAuthFilter`) |
| **Rate Limit Service** (`rate-limit-service`) — **S4** | `/api/ratelimit/adaptive`, `/bans`, `/ips/{ip}`, `/ban/{ip}`, `DELETE /bans/{ip}` | Platform-wide Gateway/Redis rate limiter | `PLATFORM_ADMIN` only (`RateLimitServiceAuthFilter` + `ProxyClient`); `/ratelimit/check` and `/ratelimit/load` remain internal service-JWT only |
| **Monitor Service** (`monitor-service`) — **S1/M4** | `/monitor/prometheus/query` | Platform-wide Prometheus telemetry | `PLATFORM_ADMIN` only (`MonitorServiceAuthFilter`) |
| **Global Admin APIs (P2/P3)** | `GET /api/auth/admin/users`, `GET /v1/admin/organizations`, `GET /api/admin/audit-logs` | Platform-wide | `PLATFORM_ADMIN` only |

### PLATFORM_ADMIN Bootstrap, Rotation & Revocation (P1)

- **Bootstrap:** Set `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD` environment variables on `auth-service`. On startup, `PlatformAdminBootstrap` creates (or assigns) `platform_role = 'PLATFORM_ADMIN'` exclusively for that configured email. Public `/api/auth/register`, organization creation, and `ORG_ADMIN` membership APIs never grant `PLATFORM_ADMIN`, and existing `ORG_ADMIN` accounts are never auto-converted.
- **Rotation:** Update `PLATFORM_ADMIN_EMAIL` / `PLATFORM_ADMIN_PASSWORD` to provision a new `PLATFORM_ADMIN` account, verify login, then revoke the previous account.
- **Revocation:** Update the `users.platform_role` column in `auth_db` from `'PLATFORM_ADMIN'` to `'USER'` for the target user (or rotate `JWT_SECRET` to immediately invalidate all issued HS256 tokens).

## 8. Production Packaging & Deployment Runbook (M7)

### Build & Image Versioning

```bash
# Build versioned production image (never use :latest in production)
docker build -t queueguard/frontend:1.0.0 frontend/
```

The multi-stage `frontend/Dockerfile` builds static assets with `node:20-alpine` and serves them via `nginxinc/nginx-unprivileged:1.27-alpine` on port `8080` with `GATEWAY_UPSTREAM` injected at runtime into `/etc/nginx/templates/default.conf.template` (same-origin `/api/`, `/v1/`, `/monitor/` proxy; no CORS required).

### Kubernetes Rollout

```bash
kubectl apply -f k8s/17-frontend.yaml
kubectl apply -f k8s/23-frontend-ingress.yaml
kubectl rollout status deployment/frontend -n queueguard
```

### Smoke Test Through Ingress

```bash
# Verify lightweight nginx health check
curl -sk https://queueguard.local/healthz

# Run Playwright smoke tests against the Ingress origin
PLAYWRIGHT_BASE_URL=https://queueguard.local npm --prefix frontend run test:e2e
```

### Rollback by Prior Image

```bash
# Roll back to previous ReplicaSet or pin prior immutable tag
kubectl rollout undo deployment/frontend -n queueguard
# or:
kubectl set image deployment/frontend frontend=queueguard/frontend:<prior-version> -n queueguard
kubectl rollout status deployment/frontend -n queueguard
```

### Observability Security Note

- `GF_AUTH_ANONYMOUS_ENABLED` in `docker-compose.yml` is set to `"false"` so Grafana requires authenticated login. Prometheus, Grafana admin, Actuator, PostgreSQL, Redis, and service signing keys remain private and are never exposed through the frontend or Ingress.
