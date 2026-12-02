# QueueGuard Developer Setup & Configuration Guide

## Audit scope and confidence

This guide records the repository state inspected on 2026-12-01, including pre-existing uncommitted changes in the worktree. It is an inspection and documentation deliverable; no service, configuration, database, or container was changed for this audit.

**Verified** means the setting or behavior is supported by checked-in code/configuration and, where noted, a read-only runtime check. **Likely** means source wiring points to the behavior but no runtime feature test was performed. **Unverified** means the repository does not establish it. This guide does not treat an HTTP health response as proof that a business feature works.

## Quick start (Windows PowerShell, Docker Compose)

For the local development/demo stack, Docker Compose supplies the ordinary environment values. The stack starts without service-authentication keys, but authenticated distributed Gateway/Monitor calls and Worker metric reports require the six deployment-specific asymmetric key values described in [F-01 service authentication](#14-f-01-rate-limit-service-authentication). Without them, protected internal operations are denied, and the Gateway fails closed rather than using local fallback. When valid credentials are configured, ordinary rate-limit-service connection outages retain the existing fallback behavior.

```powershell
Set-Location D:\QueueGaurd
docker compose up --build -d
docker compose ps
```

To include Prometheus, Grafana, Loki, Alloy, Tempo, and the OpenTelemetry Collector:

```powershell
$env:MANAGEMENT_OTLP_TRACING_ENDPOINT = 'http://otel-collector:4318/v1/traces'
docker compose --profile observability up --build -d
```

Span exporting is opt-in. Leave `MANAGEMENT_OTLP_TRACING_ENDPOINT` unset in local runs without the collector; setting it explicitly enables OTLP export. Remove the variable from the current PowerShell session to disable it again.

Check service and infrastructure readiness:

```powershell
Invoke-RestMethod http://localhost:8080/health
Invoke-RestMethod http://localhost:8086/health
docker compose exec -T postgres pg_isready -U queueguard
docker compose exec -T redis redis-cli ping
```

The root dashboard is at `http://localhost:8080/`; Grafana is at `http://localhost:3000/`, Prometheus at `http://localhost:9090/`. Compose binds Grafana and Prometheus to loopback, but binds PostgreSQL and Redis on all host interfaces. Keep this stack on a trusted development machine/network.

Do not use `docker compose down -v` to troubleshoot: `pgdata`, `redisdata`, and observability volumes hold persistent data.

## 1. Developer prerequisites

| Tool | Requirement/evidence | Used for | Docker alternative |
|---|---|---|---|
| Docker Engine/Desktop | Compose V2; repository uses `docker compose`. The checked environment had Docker 28.5.1 and Compose 2.40.3. | Recommended path: build and run the complete stack. | N/A |
| Java | Java 17 is the declared project/CI target (`pom.xml`, `.github/workflows/ci.yml`). Use a JDK 17 for local Maven builds. | Running/building Java services outside containers. | Dockerfile builds on Temurin 17; no local JDK is needed for the Compose path. |
| Maven | README says Maven 3.9+; CI invokes `mvn`. No Maven Wrapper is present. | Local builds and tests. | Docker build stage uses Maven 3.9 with Temurin 17. |
| PostgreSQL | PostgreSQL 16 image in Compose/Kubernetes. | Required when running services without Compose. | Compose starts PostgreSQL and creates the seven service databases on a fresh data volume. |
| Redis | Redis 7 image in Compose/Kubernetes. | Required by queue, rate-limit, and QMS stream/outbox paths. | Compose starts Redis. |
| Python | Python 3 for optional repository scripts; the scripts inspected use only the standard library. No `requirements.txt` or `pyproject.toml` is present. | Demo, load, attack, benchmark, and verification scripts. | Not needed for the Java services or Compose startup. |
| Git Bash or WSL | Needed only for the checked-in `.sh` scripts on Windows. | `demo.sh`, image-build and Minikube deployment helpers. | PowerShell can run the Python scripts and Docker Compose commands. |
| Minikube + kubectl | Optional Kubernetes path. | `k8s/` manifests and deployment scripts. | Not needed for local Compose development. |

No Node.js/npm frontend build is present. The dashboard is a static resource shipped by `monitor-service`.

## 2. Master configuration inventory

| Category | Configuration | Service/scope | Required? | Default/source | How to configure and verify |
|---|---|---|---|---|---|
| Database | PostgreSQL host, port, user, password, and per-service database name | All seven Java services | Yes at runtime; no manual entry for Compose | Compose and Minikube use `queueguard` development defaults when local overrides are unset. Kubernetes runtime credentials are generated from the ignored `.env` by the Minikube setup helper. | Compose sets these in `docker-compose.yml`; for local processes set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and each service's `DB_NAME`. Check `pg_isready` and service `/health`. |
| JWT signing | `JWT_SECRET`, `JWT_TTL_SECONDS` | Auth, gateway, QMS | A usable shared key is required; external key is not required for local development | The local setup script can generate a random secret. Compose and Minikube still have development fallbacks when it is unset. **Unsafe for production.** `JwtUtil` rejects keys shorter than 16 characters. | Auth, gateway, and QMS must use the same secret. Generate it with `pwsh -File scripts/setup-local-secrets.ps1 -GenerateJwtSecret`; the Minikube helper injects it as a Kubernetes Secret. |
| Service identities | `RATE_LIMIT_GATEWAY_PRIVATE_KEY`, `RATE_LIMIT_MONITOR_PRIVATE_KEY`, `RATE_LIMIT_WORKER_PRIVATE_KEY`, `RATE_LIMIT_GATEWAY_PUBLIC_KEY`, `RATE_LIMIT_MONITOR_PUBLIC_KEY`, `RATE_LIMIT_WORKER_PUBLIC_KEY` | Gateway, Monitor, Worker | Required for distributed `/check`, `/load`, and worker-metrics reporting; app startup is allowed without keys, but those calls are denied | No key values are checked in. Gateway, Monitor, and Worker use separate RSA private keys; each verifier receives only the corresponding public key. | Supply single-line Base64-encoded PKCS#8 private keys only to their signing service, and X.509 SubjectPublicKeyInfo public keys only to their verifier. Keys must be at least 2048-bit RSA. Keep local key files and `.env` untracked; use managed secrets outside local development. |
| Redis | Host, port; QMS connection timeout | Queue, rate-limit, QMS | Required for Redis-backed features; no password or manual key initialization | Host/port default to `localhost:6379`; timeout defaults to 2 seconds in QMS. Compose uses Redis service DNS. Redis uses database index 0 by default. | `REDIS_HOST`, `REDIS_PORT`, and QMS `REDIS_TIMEOUT`; verify with `redis-cli ping`. No Redis password is configured by the repository. |
| Internal URLs | `AUTH_SERVICE_URL`, `QUEUE_SERVICE_URL`, `WORKER_SERVICE_URL`, `RATE_LIMIT_SERVICE_URL`, `MONITOR_SERVICE_URL`, `QMS_SERVICE_URL` | Gateway, worker, monitor | Needed for cross-service requests; have local defaults | `localhost` URLs in app configuration; Compose overrides to service DNS names. | Set to reachable service URLs for non-Compose deployments. From Compose, use service names, not `localhost`. |
| HTTP/management ports | `SERVER_PORT`, `MANAGEMENT_SERVER_PORT` | Services/common Actuator config | Defaults are sufficient | App ports are 8080–8086; Actuator/Prometheus is 9090. Compose publishes gateway 8080 and QMS 8086; management ports are internal to the Compose network. | Change only when the deployment maps and service URLs are updated consistently. Check `/health`; Prometheus scrapes `/actuator/prometheus` on internal port 9090. |
| Proxy trust | `TRUST_PROXY_HEADERS` | API Gateway | Optional | `false` | Keep false unless a trusted edge proxy overwrites forwarded headers. Compose and the Kubernetes ConfigMap set false. |
| Rate limiting | `RL_BASE_LIMIT_PER_SEC=10`, `RL_BURST=20`, `RL_USER_LIMIT_PER_SEC=30`, `RL_USER_BURST=60`, `RL_STRIKE_BAN_THRESHOLD=5`, `RL_BAN_BASE_MINUTES=1`, `RL_BAN_MAX_MINUTES=60`, `RL_STRIKE_DECAY_SEC=60` | Rate-limit service | Optional tuning; defaults exist | Values shown are app defaults and align with the Kubernetes ConfigMap. | Configure via environment variables. Rate limiting requires Redis for distributed state. |
| Gateway degraded mode | `FALLBACK_LIMIT_PER_SEC=5`, `FALLBACK_BURST=10`, `AUDIT_FLUSH_MS=2000` | API Gateway | Optional tuning | Defaults exist. | Gateway uses a local in-memory limiter when the rate-limit service is unavailable for routes eligible for local fallback. Critical routes fail closed; this is not equivalent to distributed rate limiting. |
| Queue worker/bootstrap | `QUEUE_BOOTSTRAP_DEFAULT_QUEUE=false`, `VISIBILITY_TIMEOUT_MS=60000`, `REAPER_INTERVAL_MS=15000`, `RECONCILE_INTERVAL_MS=60000` | Queue service | Optional tuning; Compose and Kubernetes enable the default queue | The default queue is created by the queue service only when bootstrap is enabled. Compose sets it true; Kubernetes sets it in the Deployment. | For Compose and Kubernetes, no action. For standalone deployments, explicitly enable bootstrap if the `default` infrastructure queue is needed. This is separate from QMS tenant business queues. |
| Worker | `WORKER_ID=worker-1`, `WORKER_QUEUES` (empty by default), `WORKER_MAX_CONCURRENCY=8`, `WORKER_BATCH_SIZE=4`, `WORKER_POLL_INTERVAL_MS=500`, `WORKER_DEFAULT_WORK_MS=100`, `WORKER_REPORT_INTERVAL_MS=10000` | Worker service | Worker queue list is feature-dependent; other settings are optional | Defaults shown are in `application.yml`; Compose sets worker ID, queue `default`, and concurrency 8. | Set `WORKER_QUEUES` to existing infrastructure queue names. Worker also requires the queue service URL. |
| Monitor | `MONITOR_TARGETS`, `MONITOR_PROBE_INTERVAL_MS=10000`, `MONITOR_CLEANUP_INTERVAL_MS=3600000` | Monitor service | Optional tuning; target list has a local default | Compose supplies targets including QMS; the application default list does not include QMS. | For container/local arrangements, set targets to URLs reachable from the monitor process. |
| QMS outbox publisher | `OUTBOX_ENABLED=true`, `OUTBOX_STREAM_KEY=qg:qms:outbox`, `OUTBOX_BATCH_SIZE=50`, `OUTBOX_POLLING_INTERVAL_MS=1000`, `OUTBOX_MAX_ATTEMPTS=10`, `OUTBOX_INITIAL_RETRY_DELAY_MS=1000`, `OUTBOX_MAX_RETRY_DELAY_MS=300000`, `OUTBOX_LEASE_DURATION_MS=300000` | Queue Management Service | Optional feature configuration; defaults exist | Publisher defaults are enabled. | Uses the QMS database and Redis stream. No manual stream creation is needed. |
| QMS stream consumer | `OUTBOX_CONSUMER_ENABLED=false`, `OUTBOX_CONSUMER_GROUP=qg:qms:domain-events-v1`, `OUTBOX_CONSUMER_NAME=qms-domain-events-v1`, `OUTBOX_CONSUMER_ID` (defaults to `HOSTNAME`, then `qms`), `OUTBOX_CONSUMER_BATCH_SIZE=50`, `OUTBOX_CONSUMER_BLOCKING_TIMEOUT_MS=500`, `OUTBOX_CONSUMER_POLLING_INTERVAL_MS=1000`, `OUTBOX_PENDING_RECOVERY_INTERVAL_MS=5000`, `OUTBOX_PENDING_MIN_IDLE_MS=1000`, `OUTBOX_CONSUMER_MAX_ATTEMPTS=5`, `OUTBOX_CONSUMER_INITIAL_RETRY_DELAY_MS=1000`, `OUTBOX_CONSUMER_MAX_RETRY_DELAY_MS=300000`, `OUTBOX_DEAD_LETTER_STREAM_KEY=qg:qms:outbox:dead-letter` | Queue Management Service | Conditional; Compose and Kubernetes enable the consumer | Defaults shown are in QMS `application.yml`; `HOSTNAME` is supplied by the runtime when available. | Enable explicitly in environments that need QMS event consumption. Compose and the Kubernetes Deployment set `OUTBOX_CONSUMER_ENABLED=true`. |
| Observability metadata/export | `APP_VERSION=1.0.0`, `DEPLOYMENT_ENV=local`, `TRACING_SAMPLING_PROBABILITY=1.0`, optional `MANAGEMENT_OTLP_TRACING_ENDPOINT`, `MANAGEMENT_OTLP_METRICS_EXPORT_ENABLED=false` | All services/common config | Optional; span export requires an explicit endpoint; OTLP metrics export is disabled by default | Spring Boot 3.2.5 only creates its OTLP span exporter when `management.otlp.tracing.endpoint` is present. No localhost endpoint fallback is configured. | Compose passes through `MANAGEMENT_OTLP_TRACING_ENDPOINT` only when set in the shell. Kubernetes omits it and sets `MANAGEMENT_OTLP_METRICS_EXPORT_ENABLED=false`. |
| Grafana container settings | `GF_AUTH_DISABLE_LOGIN_FORM=false`, `GF_AUTH_ANONYMOUS_ENABLED=true`, `GF_AUTH_ANONYMOUS_ORG_ROLE=Viewer`, `GF_USERS_ALLOW_SIGN_UP=false` | Grafana | Fixed Compose behavior; no manual setting | Anonymous read-only Viewer access is enabled, sign-up disabled, and the login form remains enabled. No administrator password is configured by the repository. | These are literal Compose environment entries, not `.env` variables. |
| Connection pools | `HIKARI_MAX_POOL_SIZE`, `HIKARI_MIN_IDLE`, `HIKARI_CONN_TIMEOUT`, `HIKARI_IDLE_TIMEOUT`, `HIKARI_MAX_LIFETIME`, `HIKARI_LEAK_DETECTION` | Auth, gateway, queue, rate-limit, QMS | Optional tuning | Auth 15/3/3000/600000/1800000/10000; gateway 10/2/1500/600000/1800000/5000; queue 20/5/3000/600000/1800000/10000; rate-limit 10/2/1500/600000/1800000/5000; QMS 25/5/3000/600000/1800000/10000 (same order as variable list). Worker and monitor use framework defaults. | Set the variables only when pool sizing needs to change; use milliseconds for timeout values. |
| Docker image version | `APP_VERSION` | Compose labels/observability metadata | Optional | Defaults to `1.0.0` | `.env` or shell interpolation works for this Compose variable. It does not configure the checked-in image tags by itself. |

### Fixed container settings (not `.env` variables)

Compose sets PostgreSQL's `POSTGRES_USER`, `POSTGRES_PASSWORD`, and bootstrap `POSTGRES_DB` directly; Kubernetes additionally sets `PGDATA`. The password values are development-only and redacted. Compose runs Redis with append-only persistence and `appendfsync always`; Kubernetes enables append-only mode and mounts a PVC. These settings are container initialization/runtime wiring, not extra developer-provided environment variables.

### Complete environment-variable name list

The application YAML/logback configuration contains **82 distinct `${...}` names**, including the `HOSTNAME` runtime fallback. They are grouped here so that optional tuning variables are not mistaken for mandatory credentials:

```text
APP_VERSION, AUDIT_FLUSH_MS, AUTH_SERVICE_URL, DB_HOST, DB_NAME, DB_PASSWORD,
DB_PORT, DB_USER, DEPLOYMENT_ENV, FALLBACK_BURST, FALLBACK_LIMIT_PER_SEC,
HIKARI_CONN_TIMEOUT, HIKARI_IDLE_TIMEOUT, HIKARI_LEAK_DETECTION,
HIKARI_MAX_LIFETIME, HIKARI_MAX_POOL_SIZE, HIKARI_MIN_IDLE, HOSTNAME,
JWT_SECRET, JWT_TTL_SECONDS, MANAGEMENT_SERVER_PORT,
MONITOR_CLEANUP_INTERVAL_MS, MONITOR_PROBE_INTERVAL_MS, MONITOR_SERVICE_URL,
MONITOR_TARGETS, MANAGEMENT_OTLP_METRICS_EXPORT_ENABLED, OUTBOX_BATCH_SIZE,
OUTBOX_CONSUMER_BATCH_SIZE, OUTBOX_CONSUMER_BLOCKING_TIMEOUT_MS,
OUTBOX_CONSUMER_ENABLED, OUTBOX_CONSUMER_GROUP, OUTBOX_CONSUMER_ID,
OUTBOX_CONSUMER_INITIAL_RETRY_DELAY_MS, OUTBOX_CONSUMER_MAX_ATTEMPTS,
OUTBOX_CONSUMER_MAX_RETRY_DELAY_MS, OUTBOX_CONSUMER_NAME,
OUTBOX_CONSUMER_POLLING_INTERVAL_MS, OUTBOX_DEAD_LETTER_STREAM_KEY,
OUTBOX_ENABLED, OUTBOX_INITIAL_RETRY_DELAY_MS, OUTBOX_LEASE_DURATION_MS,
OUTBOX_MAX_ATTEMPTS, OUTBOX_MAX_RETRY_DELAY_MS,
OUTBOX_PENDING_MIN_IDLE_MS, OUTBOX_PENDING_RECOVERY_INTERVAL_MS,
OUTBOX_POLLING_INTERVAL_MS, OUTBOX_STREAM_KEY, QMS_SERVICE_URL,
QUEUE_BOOTSTRAP_DEFAULT_QUEUE, QUEUE_SERVICE_URL,
RATE_LIMIT_GATEWAY_PRIVATE_KEY, RATE_LIMIT_GATEWAY_PUBLIC_KEY,
RATE_LIMIT_MONITOR_PRIVATE_KEY, RATE_LIMIT_MONITOR_PUBLIC_KEY,
RATE_LIMIT_SERVICE_URL, RATE_LIMIT_WORKER_PRIVATE_KEY,
RATE_LIMIT_WORKER_PUBLIC_KEY,
REAPER_INTERVAL_MS, RECONCILE_INTERVAL_MS, REDIS_HOST, REDIS_PORT,
REDIS_TIMEOUT, RL_BAN_BASE_MINUTES, RL_BAN_MAX_MINUTES,
RL_BASE_LIMIT_PER_SEC, RL_BURST, RL_STRIKE_BAN_THRESHOLD,
RL_STRIKE_DECAY_SEC, RL_USER_BURST, RL_USER_LIMIT_PER_SEC, SERVER_PORT,
TRACING_SAMPLING_PROBABILITY, TRUST_PROXY_HEADERS, VISIBILITY_TIMEOUT_MS,
WORKER_BATCH_SIZE, WORKER_DEFAULT_WORK_MS, WORKER_ID,
WORKER_MAX_CONCURRENCY, WORKER_POLL_INTERVAL_MS, WORKER_QUEUES,
WORKER_REPORT_INTERVAL_MS, WORKER_SERVICE_URL
```

`docker-compose.yml` interpolates the service-authentication key values in addition to `APP_VERSION` and `TRACING_SAMPLING_PROBABILITY`. This is not a general `.env` interface: DB/JWT values in Compose are fixed development settings, not `${DB_PASSWORD}` or `${JWT_SECRET}` substitutions. A local `.env` alone will not replace them.

`MANAGEMENT_OTLP_TRACING_ENDPOINT` is a direct Spring Boot environment property rather than a `${...}` placeholder. It is passed through by Compose only when explicitly set; without it, Spring Boot does not create an OTLP span exporter. `MANAGEMENT_OTLP_METRICS_EXPORT_ENABLED` defaults to false.

## 3. Credentials, authentication, and email

| Item | Status and behavior | Source / setup |
|---|---|---|
| PostgreSQL credentials | Required by each service. Compose and Minikube use development-only `queueguard` defaults unless the local `.env` overrides them. Kubernetes Secrets are generated locally by the deployment helper and are not stored in manifests. | `docker-compose.yml`; `scripts/setup-minikube-secrets.ps1`; service `application.yml` files. |
| JWT signing secret | One shared HMAC signing secret is consumed by auth, gateway, and QMS. App configuration has a development fallback. `JwtUtil` validates a minimum length of 16 characters; that does not make a development value safe. | Auth `application.yml`; gateway `application.yml`; QMS `application.yml`; `common/.../JwtUtil.java`. |
| Other API/OAuth/cloud/webhook credentials | None found in the implementation/configuration audited. | No provider setup is required for local use. |
| Email/SMTP | No mail sender, SMTP properties, or email-provider integration found. Registration does not send verification mail; email is validated as an input and used as the login identity. | Auth routes are register/login/me only: `AuthController.java:15-37`. |
| Password reset / email verification | Not implemented in the inspected auth API. The presence of email fields in QMS candidate records is not email delivery. | No reset/verification route or mail dependency was found. |
| User and organization seed data | No default test user or QMS organization is inserted by database initialization. Registration creates an auth user; creating an organization via QMS gives the creator `ORG_ADMIN` membership. | `AuthService.java:30-43`; `TenantService.java` onboarding implementation. |

For production, generate JWT and database credentials using the organization’s approved secret-generation and secret-storage mechanism. For a local PowerShell-generated value, the following creates a cryptographically random Base64 string in memory without printing it:

```powershell
$bytes = New-Object byte[] 48
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try {
  $rng.GetBytes($bytes)
  $jwtSecret = [Convert]::ToBase64String($bytes)
} finally {
  $rng.Dispose()
}
```

Store it directly in an approved secret manager/deployment secret store; do not paste it into this guide, source control, or command history. The repository does not provide production-safe secret injection for Compose: the checked-in Compose mapping must be replaced/overridden by the deployment owner.

## 4. Database configuration and initialization

PostgreSQL 16 is the only relational database in the shipped stack. It contains seven logical databases, one per service. Compose mounts `deploy/db-init/` into PostgreSQL's one-time initialization directory; on a **fresh** Postgres data directory the script creates the databases automatically. Schema creation is then automatic at service startup.

| Service | Database | Connection configuration | Schema/migrations | Manual setup on fresh Compose data |
|---|---|---|---|---|
| API Gateway | `gateway_db` | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Hibernate `ddl-auto: update` | None |
| Auth | `auth_db` | Same shared DB variables | Hibernate `ddl-auto: update` | None |
| Queue | `queue_db` | Same shared DB variables | Hibernate `ddl-auto: update` | None |
| Worker | `worker_db` | Same shared DB variables | Hibernate `ddl-auto: update` | None |
| Rate Limit | `ratelimit_db` | Same shared DB variables | Hibernate `ddl-auto: update` | None |
| Monitor | `monitor_db` | Same shared DB variables | Hibernate `ddl-auto: update` | None |
| Queue Management (QMS) | `qms_db` | Same shared DB variables | Flyway enabled; Hibernate validates. Migrations V1–V9 are in `services/queue-management-service/src/main/resources/db/migration/`. | None when the database exists; Flyway applies migrations at startup. |

Sources: `deploy/db-init/init-databases.sql:1-10`; service `application.yml` files; QMS `application.yml:19-26`; `docker-compose.yml:25-33, 60-180`.

No manual table-creation SQL or seed records are required for Compose. Other services create/update their schemas via Hibernate; QMS uses Flyway. No user/organization data is seeded. The infrastructure `QueueDef` and the QMS tenant-owned `QueueConfiguration` are different records: Compose enables creation of the global `default` infrastructure queue, but no tenant business queue or organization is bootstrapped.

**Existing-volume caveat:** PostgreSQL entrypoint initialization scripts run only when the data directory is first initialized. If a volume predates a new database/migration, rerunning `docker compose up` does not replay the init SQL. Inspect the database state and apply an intentional, reviewed additive setup; never delete the volume as a shortcut.

### Kubernetes database initialization

`k8s/03-postgres.yaml` now initializes all seven service databases, including `qms_db`. Because PostgreSQL only runs init scripts on a fresh data directory, `scripts/deploy-minikube.sh` also checks and creates any missing service databases on an existing PVC without deleting data. The Minikube deployment itself still requires runtime verification in the target cluster.

## 5. Redis and service communication

- Redis 7 is required by the queue ready-set (`qg:ready:<queue>`), distributed rate limiting (`qg:rl:*`), and QMS outbox/event streams. No Redis password, database index, seed key, or manual initialization is configured; default Redis database index 0 is used.
- Compose enables append-only persistence for Redis and waits for its health check before Redis-dependent services. Kubernetes uses a PVC and append-only mode.
- Gateway fallback is deliberately degraded behavior: requests eligible for fallback use an in-memory limiter, which is not shared across replicas. Critical routes fail closed when the rate-limit subsystem is unavailable. The rate-limit service also has an explicit Redis failure policy; not all operations become available when Redis is down.
- Compose uses DNS names such as `postgres`, `redis`, and `auth-service`. `localhost` defaults are for running services directly on the developer host; inside a container, `localhost` is that container.
- Main application ports: gateway 8080, auth 8081, queue 8082, worker 8083, rate-limit 8084, monitor 8085, QMS 8086. Management/Actuator is on 9090. The Compose file publishes 8080 and 8086 for applications, 5432/6379 for infrastructure, and the optional observability ports listed below.
- Gateway route forwarding includes `/api/auth/**` to auth, `/api/queues/**` and `/api/messages/**` to queue, `/api/v1/**` to QMS, and `/` to the monitor dashboard. QMS tenant resources require an authenticated user and organization membership; registering a user alone does not create an organization or business queue.
- No Kafka, RabbitMQ, cloud storage, service registry, or external identity provider is configured.

## 6. Frontend and integrations

There is no separately built web frontend. `monitor-service` serves the static dashboard at `/`, proxied through the gateway. It has no Node dependencies or frontend `.env` configuration.

The Python scripts use Python's standard library. The attack and load scripts create test accounts and/or traffic; do not run them against production or shared environments. `attack_sim.py` intentionally floods a selected gateway path and may trigger throttling/bans. Windows PowerShell can invoke a script with `python .\scripts\attack_sim.py --gateway http://localhost:8080`; use only on an isolated local stack.

The `docs/API_DESIGN.md` describes a WebSocket endpoint, but no WebSocket handler/configuration was found in the application source. Treat that endpoint as **unverified/not implemented in the inspected code**, not as a setup-ready feature.

## 7. Observability

Observability is an optional Docker Compose profile (`--profile observability`). The stack is provisioned from checked-in files: Prometheus scrapes all seven services on their internal port 9090 every 15 seconds; Grafana datasources and file dashboards are provisioned automatically; Alloy collects container logs to Loki. Trace export to the OpenTelemetry Collector and Tempo is opt-in via `MANAGEMENT_OTLP_TRACING_ENDPOINT`.

| Component | Port/endpoint | Auth/configuration | Retention/storage |
|---|---|---|---|
| Prometheus | Host loopback `9090`; scrape interval 15s | No credentials configured; scrape targets use Compose DNS and `/actuator/prometheus`. | Compose TSDB volume; retention 15 days. |
| Grafana | Host loopback `3000` | Anonymous access enabled with Viewer role; sign-up disabled. Provisioned Prometheus, Loki, and Tempo datasources and dashboards; no manual datasource setup required. No administrator credential is supplied by this repository. | `grafanadata` volume. |
| Loki | Internal `3100` | No credentials configured. | `lokidata` volume; configured retention 168h. |
| Grafana Alloy | Internal HTTP `12345` | Reads Docker logs via the Docker socket mount and forwards to Loki. | `alloydata` volume. |
| Tempo | Internal query port `3200`; OTLP receiver uses collector | Tempo 2.x configuration; Compose pins image `grafana/tempo:2.10.2`. | `tempodata`; configured trace retention 168h. |
| OpenTelemetry Collector | Host loopback `4317` gRPC / `4318` HTTP | Receives OTLP and forwards to Tempo. Apps use `http://otel-collector:4318/v1/traces` only when `MANAGEMENT_OTLP_TRACING_ENDPOINT` is explicitly set. | No separate persistent data requirement declared. |

Sources: `docker-compose.yml:190-268`; `deploy/observability/prometheus/prometheus.yml`; Grafana `provisioning/datasources/datasources.yaml` and `provisioning/dashboards/dashboards.yaml`; `deploy/observability/tempo/tempo.yaml`; `deploy/observability/loki/loki.yaml`; `deploy/observability/alloy/config.alloy`.

The Grafana and Prometheus ports bind to loopback. PostgreSQL and Redis ports bind on all host interfaces in Compose and have no repository-configured network authentication beyond PostgreSQL's development password; do not expose this setup to untrusted networks. Observability manifests are not included in the Kubernetes deployment files. The Kubernetes ConfigMap does not point services at an in-cluster OTLP collector, so trace export in Kubernetes is not configured/verified by the checked-in manifests.

## 8. Fresh developer setup (Windows PowerShell)

1. **Install prerequisites.** Install Docker Desktop with Compose V2. For building/running Java directly, install JDK 17 and Maven 3.9+. Install Python 3 only for scripts. Kubernetes tools are optional.
2. **Clone the repository.**

   ```powershell
   git clone https://github.com/rvambadi69/QueueGaurd.git
   Set-Location .\QueueGaurd
   ```

3. **Choose the runtime.** For the recommended Compose path, no `.env` is required. The repository contains development-only DB/JWT settings; do not use them in production. A `.env` only overrides the two interpolated Compose values (`APP_VERSION`, `TRACING_SAMPLING_PROBABILITY`), not the fixed DB/JWT settings.
4. **Start the application.**

   ```powershell
   docker compose up --build -d
   ```

   To include monitoring, run `docker compose --profile observability up --build -d` instead. Compose starts seven Java services, PostgreSQL, and Redis. `deploy/db-init/init-databases.sql` creates the databases only for a new Postgres volume.
5. **Check infrastructure and service readiness.**

   ```powershell
   docker compose ps
   docker compose exec -T postgres pg_isready -U queueguard
   docker compose exec -T redis redis-cli ping
   Invoke-RestMethod http://localhost:8080/health
   Invoke-RestMethod http://localhost:8086/health
   ```

   A health response does not test authentication, queue processing, tenant authorization, or event consumption.
6. **Create a development user and verify login.** There is no seeded account. Registration writes an account to the local auth database. Choose your own local-only address/password when prompted; these commands were not run as part of the audit.

   ```powershell
   $email = Read-Host "Local development email"
   $securePassword = Read-Host "Local development password" -AsSecureString
   $passwordPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
   try {
     $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPtr)
   } finally {
     [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPtr)
   }
   $displayName = Read-Host "Display name"
   $body = @{ email = $email; password = $password; displayName = $displayName } | ConvertTo-Json
   Invoke-RestMethod -Method Post -Uri http://localhost:8080/api/auth/register `
     -ContentType "application/json" -Body $body

   $loginBody = @{ email = $email; password = $password } | ConvertTo-Json
   $login = Invoke-RestMethod -Method Post -Uri http://localhost:8080/api/auth/login `
     -ContentType "application/json" -Body $loginBody
   $token = $login.data.token
   Invoke-RestMethod -Uri http://localhost:8080/api/auth/me `
     -Headers @{ Authorization = "Bearer $token" }
   ```

   Registration does not send email or require verification. The login token is signed using the shared local JWT setting.
7. **Test the infrastructure queue.** Compose enables and creates the global `default` queue, and configures the worker to consume it. This is not a tenant QMS queue.

   ```powershell
   $message = @{ payload = '{"workMs":100}'; priority = 7 } | ConvertTo-Json
   Invoke-RestMethod -Method Post -Uri http://localhost:8080/api/queues/default/messages `
     -Headers @{ Authorization = "Bearer $token"; "Idempotency-Key" = [guid]::NewGuid().ToString() } `
     -ContentType "application/json" -Body $message
   Invoke-RestMethod -Uri http://localhost:8080/api/queues/default/stats `
     -Headers @{ Authorization = "Bearer $token" }
   ```

8. **Test tenant/QMS features conditionally.** Create an organization through `POST /api/v1/organizations`; the creator receives the organization-admin membership. Use the QMS OpenAPI/Swagger UI at `http://localhost:8086/swagger-ui/index.html` to inspect request schemas and then create a business queue. No organization, membership, or business queue is seeded. All mutations require authorization and may require idempotency/version headers according to the endpoint.
9. **Test distributed rate limiting conditionally.** Redis and all six service-token key values must be provisioned for authenticated Gateway/Monitor calls and Worker metrics reporting; without them, service calls are denied and the Gateway may use its degraded local fallback. On an isolated local stack only, `python .\scripts\attack_sim.py --gateway http://localhost:8080 --threads 40 --duration 15` deliberately creates an account, sends load, and can trigger a ban. It is a disruptive demo, not a routine health check.
10. **Inspect monitoring conditionally.** Start with the observability profile. Open `http://localhost:9090/targets` and confirm all QueueGuard targets are `UP`; open `http://localhost:3000/` for the provisioned dashboards. Anonymous Grafana access is Viewer-only. The Compose collector and Tempo receive trace data only when the app is running with the configured OTLP endpoint.
11. **Run the build/tests if developing Java code.** With JDK 17 and Maven 3.9+ at the repo root:

   ```powershell
   mvn --batch-mode --no-transfer-progress clean verify
   ```

   CI uses Java 17 and the same Maven reactor verification command. Integration tests may require Docker.

### Running without Docker (optional)

Install PostgreSQL 16 and Redis 7 locally, start them, then create the seven databases from the repository root:

```powershell
psql -h localhost -U queueguard -d postgres -f .\deploy\db-init\init-databases.sql
```

Set `DB_*`, `REDIS_*`, service URLs, and the same `JWT_SECRET` in each relevant process environment as needed. Defaults expect local PostgreSQL/Redis. Start Auth, Queue, Rate Limit, Monitor, and QMS after their dependencies are ready; start Worker after Queue; start Gateway after the downstream services. Use separate PowerShell windows or a process manager. QMS applies Flyway migrations at startup. The repository does not provide one orchestrator for manually starting all Java processes.

## Kubernetes/Minikube lab deployment and rubric checks

This local/demo flow uses seven app images and seven databases. It generates Kubernetes Secrets from the ignored `.env`; do not apply `k8s/01-secrets.yaml` directly because it is a names-only template. For non-local use, replace the local secret bootstrap and self-signed certificate with an approved secret manager and CA-issued TLS certificate.

On Windows, run PowerShell commands in PowerShell 7 and Bash commands in Git Bash or WSL. Start a Minikube cluster with enough memory for the seven Java services:

```powershell
minikube start --memory=8192 --cpus=4
pwsh -File .\scripts\setup-local-secrets.ps1 -GenerateJwtSecret
pwsh -File .\scripts\verify-developer-config.ps1
```

Build on the host Docker daemon, load the exact image tags referenced by the manifests, then deploy:

```bash
./scripts/build-images.sh
for image in queueguard/api-gateway:1.0.0 queueguard/auth-service:1.0.0 \
  queueguard/queue-service:1.0.0 queueguard/worker-service:1.0.0 \
  queueguard/rate-limit-service:1.0.0 queueguard/monitor-service:1.0.0 \
  queueguard/queue-management-service:1.0.0; do minikube image load "$image"; done
./scripts/deploy-minikube.sh
```

The deploy helper validates `.env`, enables the NGINX Ingress and metrics-server addons, creates the runtime Secret, six narrowly scoped RSA-key Secrets, and TLS Secret without printing their contents, applies the Ingress and NetworkPolicies, and reconciles the seven DB names even when PostgreSQL already has an initialized PVC. It does not delete or reset persistent data. The Ingress certificate is self-signed for `queueguard.local`. Remove any stale hosts-file entry, then run this in an Administrator PowerShell window:

```powershell
Add-Content -Path "$env:SystemRoot\System32\drivers\etc\hosts" -Value "$(minikube ip) queueguard.local"
```

For terminal checks, use `curl -k` to accept the lab-only self-signed certificate:

```bash
BASE=https://queueguard.local
kubectl get pods -n queueguard -o wide
kubectl get ingress -n queueguard
```

### Demonstration rubric

1. **Minikube deployment and health:** all seven application deployments and Postgres/Redis must show Ready pods; use `kubectl -n queueguard rollout status deploy/<deployment>` for each app and infrastructure deployment. The Monitor `/health` endpoint and all service readiness probes should pass.

2. **Seven separate databases:** list the service DBs from the PostgreSQL pod:

   ```bash
   kubectl -n queueguard exec deploy/postgres -- sh -ec \
     'PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U "$POSTGRES_USER" -d postgres -c "\l"'
   ```

   Expect `auth_db`, `gateway_db`, `monitor_db`, `qms_db`, `queue_db`, `ratelimit_db`, and `worker_db`.

3. **Cross-service HTTP and Redis events:** register/log in, create an organization and QMS queue through the Gateway, open the queue, and create an entry. Then confirm QMS outbox records exist in Redis:

   ```bash
   curl -sk -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
     -d '{"email":"lab-user@example.test","password":"DemoPass!123","displayName":"Lab User"}' >/dev/null
   TOKEN=$(curl -sk -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
     -d '{"email":"lab-user@example.test","password":"DemoPass!123"}' |
     python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["token"])')
   ORG=$(curl -sk -X POST "$BASE/v1/organizations" -H "Authorization: Bearer $TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{"name":"Lab Organization","organizationType":"UNIVERSITY"}' |
     python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["id"])')
   QUEUE=$(curl -sk -X POST "$BASE/api/v1/organizations/$ORG/queues" \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"name":"Lab Queue","description":"Minikube demo","queueCode":"LAB","queueType":"GENERIC","orderingPolicy":"FIFO","priorityEnabled":false}' |
     python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["id"])')
   curl -sk -X POST "$BASE/api/v1/organizations/$ORG/queues/$QUEUE/open" \
     -H "Authorization: Bearer $TOKEN"
   curl -sk -X POST "$BASE/api/v1/organizations/$ORG/queues/$QUEUE/entries" \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"participantName":"Lab Visitor"}'
   kubectl -n queueguard exec deploy/redis -- redis-cli XRANGE qg:qms:outbox - +
   ```

   Use a unique email if repeating the test. An outbox stream entry proves the QMS-to-Redis event path; successful Gateway responses prove the external Gateway-to-QMS HTTP path.

4. **Resilience on pod failure:** delete one Worker pod and confirm its Deployment recreates it:

   ```bash
   POD=$(kubectl -n queueguard get pods -l app=worker-service -o jsonpath='{.items[0].metadata.name}')
   kubectl -n queueguard delete pod "$POD"
   kubectl -n queueguard rollout status deploy/worker-service --timeout=180s
   kubectl -n queueguard get pods -l app=worker-service
   ```

   Confirm the replacement is Ready and repeat the queue/entry check. This demonstrates Kubernetes pod recovery; it is not a substitute for testing application-level message recovery.

5. **Gateway JWT authentication:** the protected tenant endpoint should deny an unauthenticated request and allow the same request with the token:

   ```bash
   curl -sk -o /dev/null -w 'Unauthenticated: %{http_code}\n' "$BASE/v1/organizations/mine"
   curl -sk -i "$BASE/v1/organizations/mine" -H "Authorization: Bearer $TOKEN"
   ```

   Expected: HTTP 401 without a JWT and HTTP 200 with a valid JWT. The `/v1` request also verifies the Gateway-to-QMS route. The TLS certificate warning is expected for this self-signed lab certificate.

## 9. Troubleshooting

| Error/symptom | Likely cause | How to verify | Fix |
|---|---|---|---|
| Login returns invalid email/password | User has not registered in this DB, typed credentials differ, or auth database is not the expected one. No default test account exists. | Check auth service health and confirm a successful registration in this same local stack. | Register a local user; do not invent or rely on undocumented seed credentials. |
| Registration succeeds but no verification email arrives | No SMTP/email integration is implemented. | Search for mail configuration/dependencies; none are used by auth. | No email setup can enable this feature; email verification/password reset are not available in the inspected code. |
| JWT rejected by gateway or QMS | Services use different `JWT_SECRET` values, token expired, or key invalid/too short. | Compare secret injection source without printing secret values; check JWT expiry. `JwtUtil` enforces at least 16 characters. | Use one shared strong secret for auth, gateway, and QMS; restart services consistently after changing it. |
| `Connection refused` to PostgreSQL / datasource failure | Postgres not ready, wrong host/port, DB missing, or credentials mismatch. | `docker compose ps`; `docker compose exec -T postgres pg_isready -U queueguard`; inspect only the specific service's redacted error logs. | Start PostgreSQL, use Compose DNS from containers or `localhost` from host processes, and ensure the required DB exists. Do not delete the data volume. |
| QMS fails on clean Kubernetes | Missing DB, Secret key, or Redis access; existing PVC credentials can also differ from the current `.env`. | Inspect QMS/Postgres pod events and logs without printing credential values; check DB list and Redis policy. | Run the helper to reconcile missing DBs and verify `.env`; do not delete the PVC to bypass credential drift. |
| Missing QMS tables or schema validation failure | QMS could not connect/run Flyway, or an existing database is not migrated. | Inspect QMS startup/migration status and `flyway_schema_history` read-only. | Restore DB connectivity and let the configured Flyway migrations run. Do not manually create tables or reset data. |
| Queue endpoints report missing `default` queue | Queue bootstrap is disabled or the database was already initialized without the queue. | Check `QUEUE_BOOTSTRAP_DEFAULT_QUEUE`; inspect queue definitions through the API. | Compose and Kubernetes enable bootstrap. For an existing queue DB, create the infrastructure queue through its API if absent. |
| Worker runs but does not process messages | `WORKER_QUEUES` is empty/wrong, queue service URL unreachable, no `default` queue, or Redis is unavailable. | Check worker config/health, queue health, Redis `PING`, and queue stats. | Set the queue name and reachable URL; enable queue bootstrap where needed; restore Redis. |
| Rate limit is not shared between instances | Rate-limit service or Redis unavailable; gateway may be in local fallback mode. | Inspect `X-RateLimit-Mode`, rate-limit health, Redis `PING`, and Prometheus metrics. | Restore Redis/rate-limit service. Treat local fallback as degraded and non-distributed. Critical requests can return 503 fail-closed. |
| Compose service-to-service call fails but host URL works | Container config uses `localhost` instead of Compose DNS, or peer startup is incomplete. | Inspect the service's effective URL env and `docker compose ps`. | Use Compose service names (for example `http://auth-service:8081`) inside containers; use localhost only from host processes. |
| `/actuator/prometheus` inaccessible from host | Management port 9090 is not published for each app. | Check `docker-compose.yml` and Prometheus target status. | Use Prometheus at `http://localhost:9090/targets`; service management endpoints are internal. |
| Grafana dashboards/datasources missing | Observability profile not running or provisioning files were not mounted/read. | Check `docker compose --profile observability ps` and Grafana health. | Start the observability profile; provisioning is automatic when the profile and mounts are present. |
| No traces in Tempo | Span exporting is opt-in, collector/profile is not running, or sampling is disabled. | Check the `MANAGEMENT_OTLP_TRACING_ENDPOINT` value and collector health. | Set `MANAGEMENT_OTLP_TRACING_ENDPOINT=http://otel-collector:4318/v1/traces` and start the observability profile. |
| Kubernetes QMS event processing disabled | Redis is unreachable or the QMS Deployment has not received its updated environment. | Inspect QMS environment, Redis policy, and consumer metrics. | The Kubernetes Deployment enables the consumer and allows QMS-to-Redis traffic; reapply the manifests and inspect the specific failure. |
| WebSocket URL from design docs returns 404 | No WebSocket server/handler was found in this checkout. | Search application source for WebSocket configuration; inspect QMS API docs. | Treat it as unimplemented/unverified; use available REST endpoints. |

## 10. Manual setup responsibility matrix

| Owner | Responsibility |
|---|---|
| Developer | Install Docker; start Compose; create a local auth user; create organization/business test data only when testing QMS; use scripts only against isolated local services. |
| Repository maintainer | Keep README/service/database counts current; provide a safe and supported secret-injection path; reconcile Kubernetes DB/bootstrap settings; document feature/API discrepancies. |
| Infrastructure administrator | In non-local environments, provision PostgreSQL/Redis, database users and permissions, durable storage/backups, network policy, secret manager, ingress, and reachable service URLs. |
| Third-party provider/account owner | None for the inspected implementation: no SMTP, OAuth provider, cloud API, webhook, or external telemetry account is required. |
| CI/CD administrator | Current GitHub Actions workflow uses Java 17 and does not require repository secrets. Add protected deployment secrets only if deployment automation is introduced. |

## 11. First-run verification checklist

- [ ] Docker Engine and Compose V2 are available.
- [ ] `docker compose ps` shows PostgreSQL, Redis, and seven Java services running; health checks pass where defined.
- [ ] PostgreSQL reports ready and includes `auth_db`, `gateway_db`, `monitor_db`, `qms_db`, `queue_db`, `ratelimit_db`, and `worker_db`.
- [ ] Redis responds `PONG`.
- [ ] Gateway `/health` and QMS `/health` respond successfully.
- [ ] Register a new local user and authenticate with `/api/auth/login`; verify `/api/auth/me`.
- [ ] Confirm no email verification is expected.
- [ ] Send a message to the Compose-created `default` infrastructure queue and observe queue/worker stats.
- [ ] For QMS testing, create an organization and business queue using the documented API/OpenAPI schemas; do not expect seed data.
- [ ] For distributed rate-limit testing, confirm Redis and rate-limit service are available; only run load/attack tools on an isolated stack.
- [ ] With the observability profile enabled, verify Grafana/Prometheus health and all seven Prometheus scrape targets.
- [ ] Confirm dashboards and datasources load without manual provisioning.
- [ ] Do not treat HTTP health, container health, or Prometheus scrape health as proof of end-to-end feature behavior.

## 12. Documentation and configuration notes

1. The README and this guide describe seven Java services and seven per-service databases, including QMS.
2. Minikube runtime/service-auth/TLS Secrets are generated locally from the ignored `.env`; `k8s/01-secrets.yaml` is a names-only template and must not be applied directly.
3. Kubernetes enables the infrastructure `default` queue and QMS outbox consumer, permits QMS-to-Redis traffic, and reconciles missing databases on existing PostgreSQL volumes.
4. The Kubernetes manifests do not deploy Prometheus, Grafana, Loki, Tempo, or an OTLP Collector. Metrics/tracing export in Minikube therefore needs a separately provisioned observability backend.
5. `docs/API_DESIGN.md` contains design material that may describe endpoints not present in the implementation; confirm routes against source before relying on it.
6. This repository's Kubernetes manifests and setup helper are configuration evidence, not proof of a successful Minikube runtime deployment. Run the rubric checks above on the lab cluster.

## 13. Audit summary and prioritized remediation

The following runtime snapshot is historical evidence from the original Compose audit. It is not evidence that the updated Kubernetes manifests have been deployed or verified; use the Minikube rubric above for that.

Counts below use **distinct environment-placeholder names** as the configuration-item metric; repeated use of the same name across services counts once. `HOSTNAME` is an OS/runtime fallback, not a value a developer must set.

| Measure | Audit result |
|---|---:|
| Distinct environment-placeholder names | 80 |
| Manual environment values required for local Compose startup | 0 |
| Optional/overridable environment values | 79 application settings, plus runtime-provided `HOSTNAME` |
| Asymmetric key values required for authenticated distributed rate-limit calls | 6 |
| External third-party API credentials required | 0 |
| PostgreSQL logical databases | 7 |
| Core infrastructure dependencies | 2 (PostgreSQL, Redis) |
| Kubernetes runtime verification | Not performed in this environment |
| Current Kubernetes caveats | Local-only secret bootstrap and TLS; observability backend not included |
| Confirmed failures in read-only runtime checks | 0 |
| Feature-level operations exercised during this audit | 0 (no users or business records were created) |

Read-only runtime snapshot: all listed Compose containers were running; health checks passed where defined; gateway and QMS `/health`, Grafana health, Prometheus health, Postgres readiness/database listing, and Redis `PING` succeeded. All seven Prometheus targets were `UP`; QMS Flyway versions 1–9 reported success. The gateway health payload showed the auth-service circuit as `HALF_OPEN` at the time, so authentication was not declared feature-verified. Loki, Tempo, and Alloy were running but have no Compose health checks. The Kubernetes deployment and business workflows were not run.

### Top risks for a new developer

1. Production use of fixed demo DB/JWT settings; Compose `.env` does not override them.
2. Existing Kubernetes PVCs can have credential drift; do not delete the PVC to recover.
3. No default user, organization, membership, or QMS business queue exists; login/business API use requires explicit setup.
4. Kubernetes health/readiness and outbox event flows still require verification on the target Minikube cluster.
5. Redis loss removes distributed queue/rate-limit/outbox functionality; gateway local fallback is degraded and critical requests can fail closed.
6. Email verification and password reset are not implemented; mail settings cannot fix them.
7. Design documentation may describe planned endpoints; verify routes against source before relying on them.
8. Internal URLs must use Compose/Kubernetes service DNS, not host `localhost`.
9. Grafana anonymous Viewer access is enabled and PostgreSQL/Redis host ports bind broadly; this stack is for trusted local development only.
10. The documented WebSocket endpoint was not found in the current source, and health checks alone do not prove feature readiness.

### Prioritized remediation

1. **For the lab:** deploy with the documented Minikube helper, verify all seven DBs and service health, and run the cross-service/Redis/JWT rubric checks.
2. **Before non-local deployment:** replace the local secret bootstrap and self-signed TLS certificate with managed secrets and a trusted CA; configure production persistence, backups, and internal TLS.
3. **Observability:** deploy a compatible telemetry backend separately if Prometheus, traces, or dashboards are part of the lab evaluation.
4. **Feature-status accuracy:** confirm API design endpoints against source and distinguish planned features from implemented behavior.

## Source map

- Build/versions: `pom.xml`, `.github/workflows/ci.yml`, `deploy/Dockerfile`
- Compose and DB initialization: `docker-compose.yml`, `deploy/db-init/init-databases.sql`
- Per-service configuration: `services/*/src/main/resources/application.yml`
- Shared observability: `common/src/main/resources/queueguard-observability.yml`
- Auth/JWT behavior: `services/auth-service/src/main/java/com/queueguard/auth/`, `common/src/main/java/com/queueguard/common/security/JwtUtil.java`
- QMS migrations and routes: `services/queue-management-service/src/main/resources/db/migration/`, `services/queue-management-service/src/main/java/com/queueguard/qms/web/`
- Kubernetes: `k8s/01-secrets.yaml`, `k8s/02-configmap.yaml`, `k8s/03-postgres.yaml`, `k8s/11-queue-service.yaml`, `k8s/16-queue-management-service.yaml`
- Observability: `deploy/observability/`
- Existing setup/API docs: `README.md`, `docs/API_DESIGN.md`

## 14. F-01 rate-limit service authentication

The rate-limit service accepts `POST /ratelimit/check` only from the Gateway service identity and `POST /ratelimit/load` only from the Monitor service identity. Requests require a signed RS256 JWT with the expected issuer, subject/service, audience, endpoint scope, valid `iat`, and unexpired `exp` (maximum lifetime 60 seconds). The Gateway token includes only the client IP and user/organization identifiers already established in trusted Gateway request context. No organization identity is added when the Gateway has none. The rate-limit service validates the matching public key and binds `/check` body identity fields to the signed values.

Monitor uses the latest `worker-service` metrics sample to calculate adaptive load. The Worker therefore signs `POST /monitor/metrics` with a separate Worker identity, and Monitor accepts only that identity and only samples whose service is `worker-service`. This protects the trusted load input from ordinary Gateway users as well as direct unauthenticated service requests.

The Gateway's public proxy no longer routes `/api/ratelimit/**`. The rate-limit service denies all administrative paths (`/adaptive`, `/bans`, `/ips/{ip}`, `/ban/{ip}`, and `/bans/{ip}`) with HTTP 403 until a real global `RATE_LIMIT_ADMIN` identity source is implemented and approved. QMS `ORG_ADMIN` is not a global rate-limit administrator. `/health` remains public for health probes.

Configure these values outside source control:

| Environment variable | Used by | Material |
|---|---|---|
| `RATE_LIMIT_GATEWAY_PRIVATE_KEY` | API Gateway only | Base64-encoded PKCS#8 DER RSA private key |
| `RATE_LIMIT_MONITOR_PRIVATE_KEY` | Monitor only | Separate Base64-encoded PKCS#8 DER RSA private key |
| `RATE_LIMIT_WORKER_PRIVATE_KEY` | Worker only | Separate Base64-encoded PKCS#8 DER RSA private key |
| `RATE_LIMIT_GATEWAY_PUBLIC_KEY` | Rate-limit service only | Matching Base64-encoded X.509 SubjectPublicKeyInfo public key |
| `RATE_LIMIT_MONITOR_PUBLIC_KEY` | Rate-limit service only | Matching Base64-encoded X.509 SubjectPublicKeyInfo public key |
| `RATE_LIMIT_WORKER_PUBLIC_KEY` | Monitor only | Matching Base64-encoded X.509 SubjectPublicKeyInfo public key |

Each key pair must be generated independently and be at least 2048-bit RSA. The JWT signing implementation uses Java's built-in `SHA256withRSA`; no third-party JWT dependency is required. Verifiers must never receive private keys. Never reuse the ordinary `JWT_SECRET` as a service signing key. If a key is absent or the Rate Limit service rejects Gateway service authentication, the Gateway returns HTTP 503 without local fallback. When valid credentials are configured, ordinary connection outages retain the existing fallback policy for eligible routes.

For local Compose use, keep private key files ignored (`*.pem` is in `.gitignore`) and set the variables only in the local process environment or an ignored `.env` file. Compose passes each private key only to its signing service, the Gateway and Monitor public keys only to the rate-limit service, and the Worker public key only to Monitor. Do not copy these values into `x-common-env`.

Example PowerShell key generation (requires OpenSSL); this writes material only under the ignored `secrets/` directory:

```powershell
New-Item -ItemType Directory -Force .\secrets | Out-Null
foreach ($service in @("gateway", "monitor", "worker")) {
    openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 `
      -out ".\secrets\rate-limit-$service-private.pem"
    openssl pkcs8 -topk8 -nocrypt -in ".\secrets\rate-limit-$service-private.pem" `
      -outform DER -out ".\secrets\rate-limit-$service-private.der"
    openssl pkey -in ".\secrets\rate-limit-$service-private.pem" -pubout `
      -outform DER -out ".\secrets\rate-limit-$service-public.der"
    Set-Item -Path "Env:RATE_LIMIT_$($service.ToUpper())_PRIVATE_KEY" `
      -Value [Convert]::ToBase64String([IO.File]::ReadAllBytes(".\secrets\rate-limit-$service-private.der"))
    Set-Item -Path "Env:RATE_LIMIT_$($service.ToUpper())_PUBLIC_KEY" `
      -Value [Convert]::ToBase64String([IO.File]::ReadAllBytes(".\secrets\rate-limit-$service-public.der"))
}
```

The local shell holds all six values for convenience, but deployment wiring sends each private key only to its signing process and each public key only to its verifier. Do not print the environment values or add key files to source control.

For Minikube, `scripts/setup-minikube-secrets.ps1` creates six separate key Secrets from `.env`. Each secret contains only one key value and is referenced only by its signer or verifier workload. The manifests deliberately contain only secret references and no key values:

| Secret | Key | Workload |
|---|---|---|
| `queueguard-gateway-signing` | `RATE_LIMIT_GATEWAY_PRIVATE_KEY` | API Gateway |
| `queueguard-gateway-verification` | `RATE_LIMIT_GATEWAY_PUBLIC_KEY` | Rate-limit service |
| `queueguard-monitor-signing` | `RATE_LIMIT_MONITOR_PRIVATE_KEY` | Monitor |
| `queueguard-monitor-verification` | `RATE_LIMIT_MONITOR_PUBLIC_KEY` | Rate-limit service |
| `queueguard-worker-signing` | `RATE_LIMIT_WORKER_PRIVATE_KEY` | Worker |
| `queueguard-worker-verification` | `RATE_LIMIT_WORKER_PUBLIC_KEY` | Monitor |

Current internal service URLs use HTTP. RS256 prevents the verifier from impersonating a signer, but signed bearer tokens can be observed/replayed by a network attacker until expiry. Protect internal service traffic with TLS in production and tightly limit which workloads can read each private-key Secret. Rotate keys through a coordinated deployment; old tokens expire within 60 seconds. Administrative rate-limit actions remain unavailable until a separate, trusted global administrator mechanism is approved.
