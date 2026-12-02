# QueueGuard — Master Implementation Prompt (v2): Frontend + Platform-Admin Enablement

This document is the governing specification for the QueueGuard frontend implementation.
Every instruction below is binding. Where this prompt and any other summary disagree,
this prompt wins. Where this prompt and the actual backend code disagree, the code wins.

## Your role and authority

You are implementing the QueueGuard frontend and the minimal backend changes required to
support it safely. You have explicit approval to:

1. Create a new `frontend/` directory at the repository root (new code only).
2. Modify backend source code, but ONLY for the specific changes listed in Section 4
   (Security Fixes) and Section 5 (Platform-Admin Role). No other backend changes.
3. Create NEW Grafana dashboard JSON files and NEW Kubernetes manifests for the frontend.
   Do not edit existing ones unless an integration change is required — and explain and
   get my approval first.

You do NOT have approval to: modify existing microservice business logic, make destructive
database schema changes, edit the existing Prometheus scrape configuration (additive
changes only), restart services or containers, change Redis state, or touch unrelated files.

You will be authorized ONE MILESTONE AT A TIME. Never begin a milestone that has not been
explicitly approved, even if the previous one is finished.

## Source of truth

`docs/FRONTEND_READINESS_AUDIT.md` is the authoritative map of this project's APIs, roles,
DTOs, Prometheus metrics and Grafana dashboards. Read it fully before writing any code.

Rule: before wiring ANY page to an API, re-verify the endpoint, its request/response DTOs
and its required role in the actual controller source. If the audit and the code disagree,
the code wins — and you note the discrepancy in `frontend/INTEGRATION_NOTES.md`.

Never invent endpoints, request fields, response fields, roles, metric names, or Grafana
dashboard UIDs. If something the UI needs is not supported by the backend and is not in the
approved backend-changes list, build the page with a clear "Not yet supported by backend"
empty state instead of faking it.

## Project context

QueueGuard is a microservices platform: API Gateway, Auth Service, Queue Service, Worker
Service, Rate Limit Service, Monitor Service, Queue Management Service (QMS — an
organization-based recruitment/interview management system with organizations, placement
drives, candidate applications, interview rounds, interviewer assignments and evaluations).
Infrastructure: PostgreSQL per service, Redis, Prometheus, Grafana (7 provisioned
dashboards), Docker Compose, Kubernetes/Minikube, JWT auth, multi-tenancy via organization
membership.

Existing roles: ORG_ADMIN, QUEUE_MANAGER, INTERVIEWER, MEMBER. There is currently NO
platform-admin role — you will add one under Section 5.

## 1. Tech stack (fixed — do not substitute)

React 18 + TypeScript + Vite · Tailwind CSS · shadcn/ui · React Router · TanStack Query ·
Axios · Recharts · Framer Motion · dnd-kit · React Hook Form + Zod · Vitest + React Testing
Library. All browser traffic goes through the API Gateway only — never call microservices
directly from the browser.

## 2. Project structure

frontend/
├── src/
│   ├── api/            # client.ts (Axios + JWT interceptor), one module per service
│   ├── components/     # common/, forms/, tables/, charts/, monitoring/
│   ├── layouts/        # AdminLayout, OrganizationLayout, AuthLayout
│   ├── pages/          # auth/, admin/, organization/, drives/, interviews/, monitoring/
│   ├── routes/         # role-based route config + protected route guards
│   ├── hooks/          # useAuth, useOrganization, useMetrics, usePolling
│   ├── context/        # AuthContext, ThemeContext, LayoutContext
│   ├── types/          # TypeScript mirrors of backend DTOs only
│   └── lib/            # permissions, format, constants
├── Dockerfile          # multi-stage: node build → nginx serve
├── nginx.conf          # SPA fallback, /api proxy target from env
└── package.json

Types must match actual backend DTOs — copy field names from controllers/DTOs, never guess.

## 3. Application shape

One unified SPA, two experiences, role-adaptive navigation:

**Organization Portal** (ORG_ADMIN, QUEUE_MANAGER, INTERVIEWER, MEMBER — navigation adapts
to role): Dashboard, My Organization, Members, Business Queues, Queue Entries/Operator
console, Placement Drives, Candidate Applications, Interview Rounds, Interviewer
Assignments, Evaluations, Organization Analytics, My Profile.

**Platform Operations Console** (PLATFORM_ADMIN only): System Overview, Organizations
(global), Users (global), Microservices (7 service pages), API Catalogue, Workers, Rate
Limiting, Monitoring (Prometheus-backed charts + Grafana links), Infrastructure health,
Audit Logs (only after the audit-log read API from Section 5 exists).

Navigation/permissions are enforced server-side; the frontend guards are UX only.
Never accept a role supplied by the frontend as proof of authorization — the backend
re-verifies authority on every protected request.

## 4. Backend security fixes (required BEFORE their UI is exposed)

Implement these exactly; do not expand their scope:

- S1. Monitor Service GET endpoints: require authentication (verify the actual
  authorization filter/paths first).
- S2. Worker pause/resume: restrict to authorized roles (admin-level); not any
  authenticated user.
- S3. Infrastructure queue authorization — with this mandatory distinction:
  - Infrastructure Queue Service operations and QMS business queue operations are
    SEPARATE authorization domains.
  - Do not apply QMS organization membership rules blindly to infrastructure queues.
  - Determine the actual ownership and tenant model for every infrastructure operation
    before writing the authorization check.
  - Platform-wide infrastructure operations require PLATFORM_ADMIN.
  - Organization-scoped operations must verify organization membership and the
    appropriate organization permission.
  - If an operation has no reliable tenant or ownership context, do NOT expose it as an
    organization-level operation — mark it platform-admin only.
  - Document the authorization matrix for each affected endpoint in
    `frontend/INTEGRATION_NOTES.md`.
- S4. Rate-limit management: fix the service authentication filter / Gateway routing so
  rate-limit admin endpoints are reachable through the Gateway with proper authorization.

## 5. Platform-admin role + global APIs (new backend capability, additive only)

Platform-admin security requirements (binding):

- PLATFORM_ADMIN is a platform-level authority, NOT an organization membership role.
- Do not grant PLATFORM_ADMIN through public registration, organization creation,
  invitation, or ordinary profile-update APIs.
- Bootstrap the initial platform administrator through a controlled, one-time,
  server-side mechanism (seed/config env var is acceptable).
- Never accept a role supplied by the frontend as proof of authorization.
- Verify platform-admin authority on every protected backend request.
- Prevent ordinary organization administrators from escalating themselves.
- Do not silently convert existing ORG_ADMIN users into PLATFORM_ADMIN users.
- Document how to bootstrap, rotate, and revoke platform-admin access in
  `frontend/INTEGRATION_NOTES.md`.

Before implementing P1, inspect how roles are currently represented and persisted
(enum, database column, JWT claims, membership table). Do not assume that adding an enum
value is sufficient.

Deliverables:

- P1. Add a PLATFORM_ADMIN role with a secure bootstrap mechanism as specified above.
- P2. Global administration endpoints behind PLATFORM_ADMIN: list/search organizations,
  list/search users, read-only audit-log endpoint, worker controls, rate-limit policy
  management (this consumes S4).
- P3. All new endpoints must be JWT-protected, PLATFORM_ADMIN-gated, and routed through
  the API Gateway.

## 6. Monitoring integration

Metrics proxy requirements (binding):

- The browser never talks to Prometheus directly. Add ONE small authenticated backend
  proxy endpoint (in the Gateway or Monitor Service).
- Use a server-side allowlist of metric/query identifiers. The browser sends a predefined
  query identifier plus a validated time range — never arbitrary PromQL.
- Validate step, start time, end time, and maximum query duration server-side.
- Restrict proxy access to PLATFORM_ADMIN and any explicitly authorized monitoring roles.
- Apply request timeouts and response-size limits.
- Do not expose Prometheus URLs, credentials, or internal network addresses in any
  response, log, or frontend config.
- Return a documented, typed response to the frontend.
- Never fabricate metrics when Prometheus is unavailable — show a genuine error/unavailable
  state.

Verified custom metrics from the audit (re-verify each name in code before charting):
queueguard_ratelimit_requests_total, queueguard_gateway_ratelimit_responses_total,
queueguard_queue_messages_total, queueguard_worker_jobs_total,
queueguard_worker_jobs_in_flight, queueguard_outbox_pending, queueguard_inbox_pending.

Grafana requirements (binding):

- Inspect the actual dashboard JSON files and provisioning configuration.
- Obtain dashboard UIDs and titles from the real files. Do not invent URLs or UIDs.
- Use authenticated access or the approved protected access mechanism.
- Do not enable anonymous access or expose Grafana publicly.
- If secure linking cannot be verified, show a clearly labelled unavailable state.

## 7. UI/UX requirements (non-negotiable)

- Collapsible animated sidebar, top bar, breadcrumbs, role-aware menus, mobile drawer nav.
- Page transitions (Framer Motion), skeleton loaders, empty states, error boundaries,
  toast notifications, confirmation dialogs for destructive actions.
- Interactive tables: sort, filter, search, paginate.
- Drag-and-drop + resizable dashboard cards (dnd-kit) on the admin dashboard only,
  persisted per user; never for permission changes, deletions, or rate-limit policies.
- Respect prefers-reduced-motion; responsive from mobile to desktop; keyboard accessible.
- Light + dark theme.

## 8. Implementation order (one milestone per authorization)

| Milestone | Work |
|-----------|------|
| M1 | Frontend foundation, authentication, role-aware routing |
| M2 | Organization portal core |
| M3 | Recruitment and interview workflows |
| M4 | Monitoring, metrics proxy, service health, Grafana links, S1 |
| M5 | S2–S4, platform-admin bootstrap, global APIs, operations console |
| M6 | UX polish, animations, drag-and-drop, themes, accessibility |
| M7 | Docker, Kubernetes, tests, deployment documentation |

Stop after each milestone and report. Wait for my approval before starting the next.

## 9. Testing, build and verification rules

For each milestone:

- Install only required dependencies. Use compatible, pinned dependency versions.
- Run the frontend production build.
- Run relevant unit tests.
- Do not claim a test passed unless its command was executed and its output checked.
- Do not skip failing tests to report success.
- Do not restart existing services or containers.
- Report tests that could not be run and why.

## 10. Standing rules

- Work milestone by milestone; after each, report what was built, which endpoints were
  verified, and any audit/code discrepancies.
- If blocked or unsure, stop and ask me — do not improvise backend behavior.
- Never force-push; never commit secrets or .env contents; never print secret values.

## 11. Repository safety check (mandatory before EVERY milestone)

Before starting each milestone:

- Run `git status --short` and inspect the current branch.
- Identify all pre-existing modified, staged, and untracked files.
- Do not overwrite, reformat, delete, or repurpose existing user changes.
- Do not use `git reset`, `git clean`, forced checkout, or destructive cleanup.
- Record the initial Git status in the milestone report.
- After the milestone, compare Git status and explain every changed or newly created file.
- Never assume an existing untracked file is safe to overwrite.

## 12. Milestone report format (required after EVERY milestone)

1. Files created or modified.
2. Actual backend endpoints verified (with file/class references).
3. Authentication and authorization flow implemented or affected.
4. Build and test results (commands executed and their outcomes).
5. Known limitations and unsupported functionality.
6. Any audit-versus-code discrepancies.
7. Git status comparison against the initial state.