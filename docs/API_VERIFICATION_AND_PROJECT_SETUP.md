# QueueGuard Developer Setup and API Verification

This guide records the current source-level API surface and the local runtime checks performed during this audit. Controller annotations and Gateway routing are the implementation sources of truth; [API_DESIGN.md](API_DESIGN.md) is a design reference and includes routes that are planned or historical.

## Readiness summary

- **Local configuration now validates:** `.env` has been generated and the verifier reports 0 failures and 2 warnings. The warnings are unset `DB_USER` and `DB_PASSWORD`; Compose will use its local development defaults. `docker compose config --quiet` passes.
- **Running containers have not been synchronized with the generated `.env`.** They do not automatically reload changed environment values. Recreate the signer and verifier services together using the same `.env`; do not recreate just one side of a key pair.
- Gateway health and QMS health returned HTTP 200. An unauthenticated `GET /v1/organizations/mine` returned HTTP 401, as required by the Gateway JWT filter.
- The last synthetic login probe, before the generated `.env` was applied to containers, reached the distributed rate-limit path but the Gateway returned HTTP 504 for the downstream request. An authorized user token was not available, so an authenticated tenant/API workflow was not verified.
- The source now preserves `/api/v1/**` when routing business APIs to QMS. The routing regression test passes, but the Gateway image was not rebuilt or recreated after this source change.
- The full Maven reactor is **not green**: two tests in the existing genuine multi-instance rate-limit integration test fail because they call the service-authenticated rate-limit endpoint without service credentials. See [Test results](#test-results).

## Local setup

Requirements: Docker Compose, Git, and PowerShell 7 or later. Java/Maven are needed to build and test from source.

The service-auth keys are not downloaded from a provider. Generate local RSA pairs directly into the ignored `.env` file; the script never prints the key material:

```powershell
pwsh -File .\scripts\setup-local-secrets.ps1 -GenerateJwtSecret
pwsh -File .\scripts\verify-developer-config.ps1
docker compose config --quiet
```

The setup script creates `.env` if it is absent, generates three independent RSA service-auth key pairs, and generates a random JWT secret because `-GenerateJwtSecret` was supplied. Existing non-empty values are preserved. Private keys are PKCS#8 DER encoded as Base64; public keys are X.509 SubjectPublicKeyInfo DER encoded as Base64. `.env.example` contains comments and placeholders only. Do not commit `.env`, print key values, or paste them into reports.

The generated pairs are assigned as follows:

| `.env` variables | Private-key signer | Public-key verifier | Purpose |
|---|---|---|---|
| `RATE_LIMIT_GATEWAY_PRIVATE_KEY` / `RATE_LIMIT_GATEWAY_PUBLIC_KEY` | `api-gateway` | `rate-limit-service` | Gateway rate-limit checks |
| `RATE_LIMIT_MONITOR_PRIVATE_KEY` / `RATE_LIMIT_MONITOR_PUBLIC_KEY` | `monitor-service` | `rate-limit-service` | Monitor load reports |
| `RATE_LIMIT_WORKER_PRIVATE_KEY` / `RATE_LIMIT_WORKER_PUBLIC_KEY` | `worker-service` | `monitor-service` | Worker metrics reports |

`setup-local-secrets.ps1` does not generate database credentials. For a fresh local stack, Compose's `queueguard` database defaults work; optional `DB_USER` and `DB_PASSWORD` values can be added to `.env`. PostgreSQL initializes credentials when its data volume is created, so changing those variables does not change credentials already stored in an existing volume. Do not delete the database volume to work around a credential mismatch.

**Important for this checkout:** `.env` has now been generated and validated, but the running signer/verifier containers have not been recreated from it. The generated values do not automatically synchronize with already-running containers. Treat applying them as a coordinated key/JWT rotation: use the same `.env` for `api-gateway`, `rate-limit-service`, `monitor-service`, and `worker-service`. Because `-GenerateJwtSecret` also changes the JWT signing secret, recreate `auth-service` and `queue-management-service` with the same value too.

Once the new `.env` has passed verification and a maintenance window is approved, the targeted recreation command is:

```powershell
docker compose up -d --no-deps --force-recreate api-gateway auth-service queue-management-service rate-limit-service monitor-service worker-service
docker compose ps
```

This recreates the services that consume these service keys or shared JWT secret; it does not rebuild images or remove database volumes. Do not run it against an environment where the existing key values must be retained unless you have the matching `.env` or an approved coordinated rotation.

The verifier checks key formats, matching pairs and independent identities, Compose signer/verifier mappings, optional database/JWT override consistency, `.env` ignore status, and duplicate variable assignments. It passed against a temporary generated environment file, including dummy DB/JWT overrides; the temporary file was removed. It also passes against the generated repository `.env` with 0 failures and 2 warnings for the unset optional database overrides.

Compose defaults are for local development only:

| Variable | Compose default / purpose |
|---|---|
| `DB_USER`, `DB_PASSWORD` | `queueguard` / `queueguard`; shared PostgreSQL credentials |
| `JWT_SECRET` | Development-only placeholder shared by Gateway, Auth, and QMS |
| `APP_VERSION` | `1.0.0` |
| `TRACING_SAMPLING_PROBABILITY` | `1.0` |
| `RATE_LIMIT_GATEWAY_PRIVATE_KEY` | Gateway signer for rate-limit requests |
| `RATE_LIMIT_GATEWAY_PUBLIC_KEY` | Rate-limit service verifier for Gateway |
| `RATE_LIMIT_MONITOR_PRIVATE_KEY` | Monitor signer for adaptive load reports |
| `RATE_LIMIT_MONITOR_PUBLIC_KEY` | Rate-limit service verifier for Monitor |
| `RATE_LIMIT_WORKER_PRIVATE_KEY` | Worker signer for monitor metrics |
| `RATE_LIMIT_WORKER_PUBLIC_KEY` | Monitor verifier for Worker |

Other useful defaults include `TRUST_PROXY_HEADERS=false`, Gateway local fallback rate `5` requests/second with burst `10`, and rate-limit service IP base rate/burst `10`/`20`. Only enable proxy-header trust behind a known, trusted reverse proxy. Use unique secrets and non-default database credentials outside local development.

The PostgreSQL health check uses the configured `DB_USER`. If custom DB credentials are used, they must also match the credentials already stored in the persistent database volume; changing Compose environment values alone does not rotate a database password.

The Compose stack has separate databases for Gateway, Auth, Queue, Worker, Rate Limit, Monitor, and QMS; PostgreSQL and Redis are required. The QMS service is published on host port `8086` as well as being reachable by Compose DNS. Other service URLs are internal Compose service URLs; observability components are enabled by the `observability` profile.

## Current API surface

### Gateway path and authentication behavior

| External path | Destination | Forwarded path | Gateway authentication |
|---|---|---|---|
| `/api/auth/**` | Auth | `/auth/**` | Register/login are public; other paths require a bearer JWT |
| `/api/queues/**`, `/api/messages/**` | Queue | Prefix `/api` removed |
| `/api/workers/**` | Worker | Prefix `/api` removed |
| `/api/monitor/**` | Monitor | Prefix `/api` removed |
| `/api/v1/**` | QMS business controllers | Prefix is preserved as `/api/v1/**` |
| `/v1/**` | QMS tenant controllers | Prefix is preserved as `/v1/**` |
| `/monitor/**` | Monitor dashboard/API | Prefix is preserved; Gateway JWT filter does not apply |
| `/`, `/index.html` | Monitor dashboard | Root dashboard |

The Gateway JWT filter protects `/api/**` and `/v1/**`, except the exact public paths `/api/auth/register`, `/api/auth/login`, and `/api/auth/refresh`. The Auth controller currently implements register, login, and `/api/auth/me`; it does not define a refresh endpoint. Gateway and QMS each validate bearer tokens. QMS does not trust forwarded user identity as authentication; its `JwtIdentityFilter` validates the token itself. Organization membership and resource access checks are performed by QMS services.

`/monitor/**` and the dashboard are not covered by the Gateway JWT filter. The monitor `POST /monitor/metrics` endpoint separately requires a verified Worker service token; the monitor GET endpoints have no equivalent user-JWT check in these controllers. Treat their public exposure as intentional only if appropriate for the deployment.

The Gateway deliberately returns no proxy route for `/api/ratelimit/**`; the Rate Limit controller’s administrative/check APIs are not exposed through the public Gateway route table. The QMS Swagger/OpenAPI paths are excluded from QMS JWT filtering but are not included in the Gateway proxy mappings. `/health` is a Gateway-owned endpoint, not a proxy route.

### Auth, infrastructure, and monitor endpoints

| Service | Implemented paths |
|---|---|
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` |
| Queue | `POST/GET /api/queues`; `GET /api/queues/{name}/stats`; `POST /api/queues/{name}/messages`, `/api/queues/{name}/claim`; `POST /api/messages/{id}/ack`, `/api/messages/{id}/nack`; `GET /api/queues/{name}/dead`; `POST /api/queues/{name}/dead/{id}/requeue` |
| Worker | `GET /api/workers/stats`; `POST /api/workers/pause`, `/api/workers/resume` |
| Monitor | `POST/GET /monitor/metrics`; `GET /monitor/health-overview`, `/monitor/load`, `/monitor/timeline` |
| Gateway | `GET /health`; dashboard at `/` and `/index.html` |

The Rate Limit service controller defines `/ratelimit/check`, `/load`, `/adaptive`, `/bans`, `/ips/{ip}`, `/ban/{ip}`, and `/bans/{ip}` under its service-local `/ratelimit` base path. The service-auth filter allows only authenticated `POST /ratelimit/check` (Gateway identity) and `POST /ratelimit/load` (Monitor identity); other operations under that base path are denied. These are service APIs, not Gateway-public paths; the Gateway explicitly blocks `/api/ratelimit/**`.

### QMS tenant onboarding and business APIs

Tenant operations use the distinct `/v1/**` namespace:

- `POST /v1/organizations`
- `GET /v1/organizations/mine`, `/v1/organizations/{id}`
- `GET /v1/organizations/{id}/members`, `/v1/organizations/{org}/members/{id}`
- `POST /v1/organizations/{id}/members`
- `PATCH /v1/organizations/{org}/members/{id}/roles`, `/status`

Implemented business APIs use `/api/v1/organizations/{orgId}/...`:

| Area | Implemented suffixes |
|---|---|
| Queue configuration and entries | `/queues` (create/list); `/queues/{queueId}` (read/update); `/queues/{queueId}/open`, `/pause`, `/resume`, `/close`; `/queues/{queueId}/entries` (register/list); `/queues/{queueId}/entries/{entryId}`, `/position`, `/cancel`; `/queues/{queueId}/call-next`; entry `/start`, `/complete`, `/no-show`, `/requeue`, `/skip`; `/queues/{queueId}/stats`, `/current` |
| Placement drives | `/drives` (create/list); `/drives/{driveId}` (read/update); drive `/capacity`, `/publish`, `/open`, `/close`, `/start`, `/complete`, `/cancel` |
| Candidate profiles | `/candidates/profiles` (create); `/candidates/profiles/me`; `/candidates/profiles/{profileId}` (read/update) |
| Applications | `/drives/{driveId}/applications` (create/list); `/applications/me`; `/applications/{applicationId}` (read); application `/eligibility`, `/accept`, `/reject`, `/withdraw` |
| Interview rounds | `/drives/{driveId}/rounds` (create/list); `/rounds` (list); `/rounds/{roundId}` (read/update); round `/open`, `/pause`, `/close` |
| Candidate round actions | round/application `/register` and candidate listing; application round history; round/application read; application round `/qualify`, `/disqualify`, `/select`, `/hold`, `/progress` |
| Interviewer assignments | round `/assignments` (create/list); `/assignments/me`, `/assignments/{assignmentId}` (read); assignment update |
| Evaluations | candidate-round `/evaluations` (create/list); `/evaluations/me` |
| Analytics | `/analytics/overview`, `/analytics/drives/{driveId}`, drive application funnel, `/analytics/departments`, `/analytics/interviewers/workload`, drive round progression |

HTTP methods and resource-specific authorization are defined by the controller/service implementations; this table groups related suffixes to avoid treating the older design proposal as an executable specification. Health is `GET /health` on the QMS service itself.

### Confirmed route correction

QMS business controllers are annotated under `/api/v1/...`, while tenant controllers are under `/v1/...`. `ProxyClient` already selected QMS for both namespaces, but its `/api/v1` branch stripped `/api` and sent business requests to the wrong QMS path. It now forwards the original `/api/v1/...` path. `ProxyControllerRoutingTest` verifies the QMS destination URL for both namespaces and keeps the existing queue and monitor routes covered. Gateway JWT filters remain in place.

## Runtime and observability checks

Observed during this audit:

- `docker compose config --quiet`: passed.
- All Compose services were running; the Java services, PostgreSQL, Redis, Prometheus, and Grafana reported healthy where health checks were configured. Gateway and QMS health endpoints each returned HTTP 200.
- Internal health/DNS probes from the Gateway container passed for Auth, Queue, Worker, Rate Limit, Monitor, and QMS.
- Unauthenticated `GET /v1/organizations/mine` returned HTTP 401. No authorized user token was available to test a successful tenant operation.
- Before the generated `.env` was applied to containers, the synthetic login probe returned HTTP 504 with `X-RateLimit-Mode: distributed`; the request did not establish a successful Auth login. Because a test token was unavailable, do not interpret this as an end-to-end authenticated API verification.
- Prometheus reported 8/8 scrape targets up; Grafana and its Loki/Prometheus/Tempo datasources were healthy. Loki readiness and a query succeeded, Alloy readiness succeeded, and Tempo readiness/search returned traces. An OTLP HTTP receiver response alone was not treated as proof that an application trace was exported.
- `.env` has now been generated and validated, but no service container was restarted afterward and no authorized user token was created.

## Test results

| Command | Result | Evidence |
|---|---|---|
| `mvn -pl services/api-gateway -am '-Dtest=ProxyControllerRoutingTest' '-Dsurefire.failIfNoSpecifiedTests=false' test` | PASS | 3 routing tests, 0 failures/errors |
| `mvn test` | FAIL | Gateway (41), Queue (19), Worker (3), and Common (11) passed before the reactor reached Rate Limit. Rate Limit ran 52 tests: 1 failure and 1 error. Both failures are in `GenuineMultiInstanceRateLimitIntegrationTest`; its child processes do not configure service signing/verifying keys and `postCheck` sends no Authorization header, so `/ratelimit/check` correctly returns 401 instead of the test’s expected 200. Monitor/QMS were skipped when the reactor stopped. |
| `mvn -pl services/monitor-service,services/queue-management-service -am test` | PASS | Monitor: 4 tests; QMS: 179 tests; Common: 11 tests; 0 failures/errors |
| Temporary setup/verifier test | PASS | Generated matching independent key pairs; JWT and dummy DB overrides mapped consistently; temporary environment file removed |
| `scripts/verify-developer-config.ps1` against repository `.env` | PASS with warnings | 0 failures; 2 warnings because `DB_USER` and `DB_PASSWORD` are unset and use local defaults |
| `docker compose config --quiet` | PASS | Compose config parses with the generated `.env` |

The full reactor is not green because the multi-instance test does not provide the service authentication required by the endpoint. This audit did not weaken or bypass that control. The current source was not rebuilt into a Docker image or deployed, so the `/api/v1` correction has test evidence but no post-change runtime-container evidence.

## Project completion checklist

1. **Establish reproducible credentials — file validation done; runtime application pending.** `.env` now passes verification. Decide whether to retain Compose's local DB defaults or set custom values that match the existing database volume, then apply the file through the coordinated recreation below.
2. **Repair the multi-instance integration test without weakening auth.** The current test starts two Rate Limit JVMs without `queueguard.ratelimit.service-auth.gateway-public-key` and sends no bearer token to `/ratelimit/check`. Generate an ephemeral RSA pair inside the test, pass only its public key to both test JVMs, and use `ServiceJwtUtil.issue` in the test process to send a short-lived Gateway token with the required issuer, service, audience, scope, and matching client identity claims. Do not put test keys in source or use production keys.
3. **Run the full suite.** From the repository root run `mvn test`; require a green reactor. The current baseline is not green because of the test issue above. Monitor and QMS passed separately in the last run.
4. **Build the updated Gateway image.** After the full test suite is green, run `mvn -pl services/api-gateway -am -DskipTests package`, then `docker compose build api-gateway`.
5. **Apply credentials and the updated image.** During an approved local maintenance window, recreate the dependent services with the verified `.env` using the command above. Verify `docker compose ps` and that the running Gateway image ID matches the built tag. Do not remove volumes.
6. **Verify authenticated API behavior.** Register a disposable local-only user through `POST /api/auth/register` using `email`, a password of at least 8 characters, and `displayName`; log in through `POST /api/auth/login` and keep `data.token` in a shell variable rather than printing it. With that bearer token, call `GET /v1/organizations/mine`, create an organization with `POST /v1/organizations` using `{"name":"Local Demo","organizationType":"DEMO"}`, then call `GET /api/v1/organizations/{orgId}/queues`. These checks validate tenant onboarding, the business-route prefix, and JWT/tenant authorization. Do not use a production account or expose the token.
7. **Recheck operations.** Run `scripts/verify-api-connectivity.ps1`, verify rate-limit mode is `distributed`, check the health endpoints and observability targets, and record the actual status codes. The current synthetic login check returned 504, so it must be investigated and pass before claiming full readiness.

The current source change for `/api/v1/**` has a passing routing regression test but is not in the running image. The project is complete only after the full test suite, credential validation, targeted deployment, and authenticated end-to-end checks above pass.

### Disposable local API smoke test

After the services have been recreated with the verified `.env`, this PowerShell 7 snippet creates a disposable local account and organization, keeps the token in memory, and checks both QMS namespaces. It writes no token or generated password to the console, but it does create persistent local user and organization records; run it only against a disposable development database.

```powershell
$base = 'http://localhost:8080'
$email = "qg-local-$([guid]::NewGuid().ToString('N'))@example.invalid"
$password = [Convert]::ToBase64String(
    [Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
$headers = @{ 'Content-Type' = 'application/json' }

$registerBody = @{
    email = $email
    password = $password
    displayName = 'Local Test User'
} | ConvertTo-Json -Compress
$null = Invoke-RestMethod -Method Post -Uri "$base/api/auth/register" `
    -Headers $headers -Body $registerBody

$loginBody = @{ email = $email; password = $password } | ConvertTo-Json -Compress
$login = Invoke-RestMethod -Method Post -Uri "$base/api/auth/login" `
    -Headers $headers -Body $loginBody
$token = $login.data.token
$authHeaders = @{ Authorization = "Bearer $token" }

$mine = Invoke-RestMethod -Method Get -Uri "$base/v1/organizations/mine" `
    -Headers $authHeaders
$orgBody = @{ name = "QueueGuard Local $([guid]::NewGuid().ToString('N'))"; organizationType = 'DEMO' } |
    ConvertTo-Json -Compress
$org = Invoke-RestMethod -Method Post -Uri "$base/v1/organizations" `
    -Headers $authHeaders -ContentType 'application/json' -Body $orgBody
$orgId = $org.data.id
$queues = Invoke-RestMethod -Method Get `
    -Uri "$base/api/v1/organizations/$orgId/queues" -Headers $authHeaders

Write-Output "Auth and QMS smoke test passed for organization $orgId."
```

If registration/login succeeds but a QMS call returns 401, verify the shared `JWT_SECRET` was applied to Gateway, Auth, and QMS. A 403 indicates the request reached QMS but the token's user lacks the required active organization membership/role; use the organization created by this snippet and do not bypass the QMS authorization checks.
