# QueueGuard — Milestone Execution Plan (M1–M7)

This document is the governing execution plan for the QueueGuard frontend, to be used
together with the Master Implementation Prompt. Where this document and the Master Prompt
overlap, the stricter rule applies.

## Governing rules (apply to every milestone)

1. **One milestone at a time.** Implement ONLY the current authorized milestone. Never
   begin the next milestone until I explicitly approve it after reviewing your report.
2. **Source of truth:** `docs/FRONTEND_READINESS_AUDIT.md` describes the backend, but the
   actual controller/DTO code is authoritative. Re-verify every endpoint, request field,
   response field and required role in source before wiring it to a page. Record any
   audit-vs-code discrepancy in `frontend/INTEGRATION_NOTES.md`.
3. **No invention.** Never invent endpoints, fields, roles, metric names or Grafana UIDs.
   Unsupported functionality gets a clear "Not yet supported by backend" empty state.
4. **Repository safety (before EVERY milestone):** run `git status --short`, inspect the
   branch, record the initial status, do not overwrite/repurpose existing changes, do not
   use `git reset`, `git clean` or forced checkout, and compare git status after the
   milestone, explaining every changed or new file.
5. **Verification (every milestone):** install only pinned required dependencies, run the
   production build and relevant unit tests, only claim a test passed if you executed it
   and checked the output, never skip failing tests, never restart services or containers,
   and report tests you could not run and why.
6. **Milestone report (after EVERY milestone), in this exact structure:**
   1. Files created or modified.
   2. Actual backend endpoints verified (with file/class references).
   3. Authentication/authorization flow implemented or affected.
   4. Build and test results (commands executed and outcomes).
   5. Known limitations and unsupported functionality.
   6. Audit-versus-code discrepancies.
   7. Git status comparison against the initial state.
7. **Stop and ask** if blocked or unsure — do not improvise backend behavior.
8. **Standing prohibitions:** no browser-to-microservice calls (Gateway only), no mock/fake
   data in final pages, no secrets in code or commits, never force-push.

---

## M1 — Frontend Foundation, Authentication, Role-Aware Routing

**Goal:** A working authenticated SPA shell connected to the real backend.

**Build:**
- Scaffold `frontend/` per the Master Prompt structure: React 18 + TypeScript + Vite +
  Tailwind + shadcn/ui, Axios client, TanStack Query, React Router.
- Auth flow using ONLY: `POST /api/auth/register`, `POST /api/auth/login`,
  `GET /api/auth/me` (verify in `AuthController.java` / `AuthDtos.java` first).
- Keep the JWT in memory only (no localStorage/sessionStorage). Handle 401 centrally.
  No refresh logic — the backend has no refresh endpoint.
- Fetch organization memberships via `GET /v1/organizations/mine`; organization selector;
  role-aware navigation from actual membership roles (ORG_ADMIN, QUEUE_MANAGER,
  INTERVIEWER, MEMBER).
- Responsive shell: collapsible sidebar, top bar, breadcrumbs, mobile drawer, skeletons,
  empty states, error boundaries, light/dark theme.
- Route guards as UX only — server-side authorization is the authority.

**Forbidden in M1:** any backend file changes; any member-management, queue, drive,
interview, monitoring or admin screens (placeholder nav entries are fine if visibly
marked upcoming); token persistence in browser storage.

**Exit check:** login works against the real backend; nav matches real roles; production
build passes.

---

## M2 — Organization Portal Core

**Goal:** Members, business queues, queue entries and the operator console.

**Build (all under `/api/v1/organizations/{orgId}/...`, tenant-scoped):**
- Member management (ORG_ADMIN only): list members, add by pasted numeric `userId`
  (there is NO user search/invite API), change roles (`PATCH .../roles`) and status
  (`PATCH .../status`); enforce the backend's cannot-modify-self rule in UX; confirmation
  dialogs on role/status changes.
- Business queues: list/create/configure per `QueueDtos.java` (name, queueCode, queueType,
  orderingPolicy, maximumCapacity, priorityEnabled, estimatedServiceDurationSeconds);
  lifecycle actions open/pause/resume/close with confirmations; stats and current state.
- Queue entries: waiting list table (plain list — NO pagination-total fabrication),
  position view, self-registration for MEMBERs, manager registration of others/external
  participants, cancel.
- Operator console: current queue state, call-next / start / complete / no-show /
  requeue / skip with required `idempotencyKey` handling and confirmations; visible only
  to roles the backend authorizes (ORG_ADMIN, QUEUE_MANAGER, INTERVIEWER).

**Forbidden in M2:** backend changes; pagination totals that don't exist; logging or
over-exposing participant PII.

**Exit check:** every action verified against the real QMS controllers; role-gated UI
matches `TenantService`/`QueueService` enforcement.

---

## M3 — Recruitment and Interview Workflows

**Goal:** Drives, applications, profiles, rounds, assignments, evaluations, analytics.

**Build (verify in PlacementDriveController, CandidateApplicationController,
CandidateProfileController, CandidateRoundController, InterviewerAssignmentController,
InterviewEvaluationController, AnalyticsController and their DTOs first):**
- Placement drives: create/edit/capacity (ORG_ADMIN/QUEUE_MANAGER) and lifecycle
  publish/open/close/start/complete/cancel with confirmations.
- Applications: member applies with own candidateProfileId; own applications list;
  manager list/eligibility/accept/reject; withdraw.
- Candidate profiles: member self-profile create/edit; owner-or-manager view/update.
- Interview rounds: create/manage (drive manager); open/pause/close; draft-only editing.
- Candidate rounds: registration, progression, qualify/disqualify/select/hold (respect
  that assigned interviewers may decide everything except SELECTED).
- Interviewer assignments: create (target must hold INTERVIEWER), list, status updates;
  `GET /assignments/me` view for interviewers.
- Evaluations: submission requires an active assignment; evaluation lists per role.
- Analytics: overview, drive summary, funnel, departments, workload, progression —
  Recharts visualizations with date-range filters and real empty states.

**Forbidden in M3:** backend changes; interviewer access to data beyond their assignments;
analytics presented as platform-wide metrics (they are QMS-organization data).

**Exit check:** role-scoped access verified against `Phase3Access.java`; charts render
real API data only.


---

## M4 — Monitoring, Metrics Proxy, Service Health, Grafana Links + Fix S1

**Goal:** Observability pages on real metrics, plus the first approved backend fix.

**Backend changes allowed ONLY:**
- **S1:** require authentication on Monitor Service GET endpoints (verify the actual
  authorization filter in `MonitorServiceAuthFilter.java` and gateway `/monitor/**`
  routing first). Nothing else in Monitor changes.
- **Metrics proxy:** ONE authenticated proxy endpoint (Gateway or Monitor Service) per
  Section 6 of the Master Prompt: server-side allowlist of query identifiers, validated
  start/end/step/max-duration, PLATFORM_ADMIN + explicitly authorized monitoring roles
  only, timeouts, response-size limits, no Prometheus URLs/credentials in responses,
  typed documented response, genuine error state when Prometheus is unavailable.

**Frontend:**
- Metrics charts from the verified custom metrics (re-verify names in code before
  charting): queueguard_ratelimit_requests_total, queueguard_gateway_ratelimit_responses_total,
  queueguard_queue_messages_total, queueguard_worker_jobs_total,
  queueguard_worker_jobs_in_flight, queueguard_outbox_pending, queueguard_inbox_pending.
- Service health overview for all seven services using real `/health` and Monitor data.
- Seven microservice pages per Deliverable 5 of the audit (consistent layout: health,
  endpoints, relevant metrics, limitations honestly stated).
- Grafana: read UIDs/titles from the real dashboard JSON files in
  `deploy/observability/grafana/dashboards/`; protected deep links only; no anonymous
  access; labelled unavailable state if secure linking can't be verified.

**Forbidden in M4:** arbitrary PromQL from the browser; exposing Prometheus/Grafana/
Actuator to the browser; any backend change beyond S1 + the proxy.

**Exit check:** unauthenticated request to a Monitor GET returns 401; charts show real
data or an honest "no data" state; backend diff contains only S1 + proxy files.

---

## M5 — S2–S4, Platform-Admin Role, Global APIs, Operations Console

**Goal:** The security backlog and the Platform Operations Console.

**Backend changes allowed ONLY (per Sections 4–5 of the Master Prompt):**
- **S2:** worker pause/resume restricted to authorized admin-level roles.
- **S3:** infrastructure queue authorization as a SEPARATE domain from QMS business
  queues — platform-wide operations require PLATFORM_ADMIN; organization-scoped
  operations verify membership; operations without a reliable tenant context are
  platform-admin only; document the authorization matrix in
  `frontend/INTEGRATION_NOTES.md`.
- **S4:** fix the rate-limit service auth filter / Gateway routing so rate-limit admin
  endpoints are Gateway-reachable with proper authorization.
- **P1:** PLATFORM_ADMIN role — inspect how roles are represented and persisted FIRST;
  platform-level authority, not an org membership role; never grantable via registration,
  org creation, invitation or profile update; one-time server-side bootstrap (seed/config);
  never trust a frontend-supplied role; verify authority on every protected request;
  prevent ORG_ADMIN self-escalation; never auto-convert ORG_ADMINs; document
  bootstrap/rotate/revoke in `frontend/INTEGRATION_NOTES.md`.
- **P2:** global PLATFORM_ADMIN-gated APIs: org list/search, user list/search, read-only
  audit-log query, worker controls, rate-limit policy management (consumes S4).
- **P3:** all new endpoints JWT-protected, PLATFORM_ADMIN-gated, Gateway-routed.

**Frontend:** Platform Operations Console — System Overview, global Organizations, global
Users, Workers, Rate Limiting, Audit Logs, API Catalogue (from verified endpoints; mark
unverified ones).

**Forbidden in M5:** expanding S2–S4/P1–P3 beyond their definitions; exposing internal
service endpoints directly; granting platform-admin to existing users.

**Exit check:** an ORG_ADMIN token receives 403 on every global API; worker
pause/resume requires the new role; rate-limit admin works through the Gateway; bootstrap
is server-side and documented.

---

## M6 — UX Polish, Animations, Drag-and-Drop, Themes, Accessibility

**Goal:** Non-functional quality across everything built in M1–M5.

**Build:**
- Framer Motion page transitions, sidebar animation, hover/focus effects, modal
  transitions, count-up metric animations.
- dnd-kit drag-and-drop + resizable cards on the personal dashboard ONLY, persisted per
  user. Never for queues, entries, permissions, deletions or rate-limit policies.
- Interactive tables: sort, filter, search, pagination where the backend supports it.
- Full loading/empty/permission-denied/offline/validation/retry state coverage.
- Accessibility: semantic structure, keyboard-operable tables/dialogs, visible focus,
  contrast, screen-reader announcements, keyboard alternatives for charts and drag.
- prefers-reduced-motion respected everywhere.

**Forbidden in M6:** backend changes; regressions — rerun M2/M3 smoke flows and report.

**Exit check:** no functional regressions; DnD confined to dashboard widgets; reduced
motion honored.

---

## M7 — Docker, Kubernetes, Tests, Deployment

**Goal:** Production packaging and deployment of the frontend.

**Build:**
- Multi-stage frontend Dockerfile (node build → nginx) + nginx.conf with SPA fallback and
  same-origin `/api` proxy to the Gateway (no CORS dependency).
- NEW Kubernetes manifests only: frontend Deployment, Service, Ingress route/path,
  ConfigMap for the API base URL; readiness/liveness probe; resource requests/limits
  following existing service manifest conventions. Do not edit existing manifests.
- Disable Grafana anonymous Viewer access for production exposure and require
  authenticated Grafana access (this is the one approved edit to existing observability
  config — explain the change in the report).
- Tests: Vitest unit tests for guards/API modules; Playwright smoke: login, org queue
  workflow, platform-admin console access, MEMBER denied admin routes.
- Deployment runbook in `frontend/INTEGRATION_NOTES.md`: build, image versioning, rollout,
  smoke test through Ingress, rollback by prior image.

**Forbidden in M7:** editing existing service/K8s manifests (beyond the one Grafana
change); exposing Prometheus, Grafana admin, Actuator, DB, Redis or service credentials.

**Exit check:** frontend served through Ingress, APIs work same-origin, all smoke tests
pass, production config exposes nothing that should stay private.

---

## Final deliverables across M1–M7

1. `frontend/` — the complete application per the Master Prompt.
2. `frontend/INTEGRATION_NOTES.md` — discrepancies, authorization matrices, platform-admin
   bootstrap/rotation/revocation, deployment runbook.
3. Backend diffs limited exactly to: S1 (M4), proxy (M4), S2–S4 + P1–P3 (M5), Grafana
   anonymous-access fix (M7).
4. New K8s/Docker artifacts for the frontend (M7).
5. A milestone report after each phase, and a final summary of everything delivered.