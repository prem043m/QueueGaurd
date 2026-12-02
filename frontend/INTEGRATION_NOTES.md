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
