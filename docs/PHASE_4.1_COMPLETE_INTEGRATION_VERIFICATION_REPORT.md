# Phase 4.1 Complete Integration Verification Report

**Audit date:** 2026-12-01
**Branch / baseline:** `feature/phase4.1.1` / `7d3ae68c4aa28aaaee3c390d9324a1ef251b7b21`
**Verdict:** **FAIL — not ready for production sign-off**

## 1. Scope and handling

This was a verification-only audit of the existing Phase 4.1 worktree and running local Docker Compose stack. No application source, tests, application configuration, database schema, Docker configuration, secrets, branches, commits, or shared Docker resources were changed by the audit. The only audit-created repository file is this report.

The report distinguishes static code/configuration evidence, fresh test output, and live local-stack observations. Security findings were assessed from the checked-in routing and authorization code; no administrative or cross-tenant actions were sent to the running stack.

## 2. Baseline and shared resources

### Git baseline

At the start of report creation, the worktree was on the branch and commit above, with no staged files. The following modified files and untracked files were already present. They were not altered by this audit.

**Modified:**

```text
deploy/observability/tempo/tempo.yaml
docs/CHANGES.md
pom.xml
services/api-gateway/pom.xml
services/api-gateway/src/main/java/com/queueguard/gateway/filter/JwtAuthFilter.java
services/api-gateway/src/main/java/com/queueguard/gateway/filter/RateLimitFilter.java
services/api-gateway/src/main/java/com/queueguard/gateway/filter/RequestContextFilter.java
services/api-gateway/src/main/java/com/queueguard/gateway/net/ProxyClient.java
services/api-gateway/src/main/java/com/queueguard/gateway/web/ProxyController.java
services/api-gateway/src/main/resources/application.yml
services/auth-service/src/main/resources/application.yml
services/queue-management-service/src/main/resources/application.yml
services/queue-service/src/main/java/com/queueguard/queue/service/QueueService.java
services/queue-service/src/main/resources/application.yml
services/queue-service/src/test/java/com/queueguard/queue/service/QueueServiceTest.java
services/rate-limit-service/pom.xml
services/rate-limit-service/src/main/java/com/queueguard/ratelimit/dto/RateLimitDtos.java
services/rate-limit-service/src/main/java/com/queueguard/ratelimit/limiter/TokenBucket.java
services/rate-limit-service/src/main/java/com/queueguard/ratelimit/service/RateLimitService.java
services/rate-limit-service/src/main/resources/application.yml
```

**Untracked:**

```text
deploy/observability/grafana/dashboards/rate-limiting.json
deploy/observability/grafana/dashboards/resilience.json
docs/DEVELOPER_SETUP_AND_CONFIGURATION_GUIDE.md
docs/Microservices Lab Project Guide and Evaluation Rubrics.pdf
docs/PHASE_4.1.1_DISTRIBUTED_RATE_LIMITING.md
docs/PHASE_4.1.1_DISTRIBUTED_RATE_LIMITING_DESIGN.md
docs/PHASE_4.1.3_TESTING_AND_VALIDATION_REPORT.md
docs/PHASE_4.1.4_OBSERVABILITY_AND_INTEGRATION_REPORT.md
scripts/benchmark_rate_limiter.py
scripts/verify_docker_multi_instance.py
scripts/verify_grafana_metrics.py
services/api-gateway/src/main/java/com/queueguard/gateway/health/DatabaseReadinessIndicator.java
services/api-gateway/src/test/java/com/queueguard/gateway/filter/GatewayFailClosedVerificationTest.java
services/api-gateway/src/test/java/com/queueguard/gateway/filter/GatewayRateLimitIntegrationTest.java
services/api-gateway/src/test/java/com/queueguard/gateway/health/DatabaseReadinessIndicatorTest.java
services/api-gateway/src/test/java/com/queueguard/gateway/net/DownstreamResilienceIntegrationTest.java
services/api-gateway/src/test/java/com/queueguard/gateway/net/GatewayResilienceTest.java
services/api-gateway/src/test/java/com/queueguard/gateway/net/RemainingResilienceVerificationTest.java
services/api-gateway/src/test/java/com/queueguard/gateway/observability/GatewayObservabilityIntegrationTest.java
services/api-gateway/src/test/resources/application.yml
services/queue-service/src/main/java/com/queueguard/queue/service/IdempotentMessageInserter.java
services/queue-service/src/test/java/com/queueguard/queue/service/IdempotencyConcurrencyIntegrationTest.java
services/queue-service/src/test/java/com/queueguard/queue/service/PostgresFailureSimulationIntegrationTest.java
services/queue-service/src/test/java/com/queueguard/queue/service/PostgresPoolAndRollbackIntegrationTest.java
services/rate-limit-service/src/main/java/com/queueguard/ratelimit/config/RateLimitProperties.java
services/rate-limit-service/src/main/java/com/queueguard/ratelimit/exception/RedisUnavailableException.java
services/rate-limit-service/src/main/java/com/queueguard/ratelimit/limiter/BucketSpec.java
services/rate-limit-service/src/main/java/com/queueguard/ratelimit/limiter/EndpointPolicyMatcher.java
services/rate-limit-service/src/main/java/com/queueguard/ratelimit/limiter/MultiBucketResult.java
services/rate-limit-service/src/main/java/com/queueguard/ratelimit/limiter/RateLimiterAlgorithm.java
services/rate-limit-service/src/main/java/com/queueguard/ratelimit/limiter/SlidingWindowCounter.java
services/rate-limit-service/src/main/java/com/queueguard/ratelimit/observability/RateLimitMetrics.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/config/RateLimitPropertiesTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/integration/GenuineMultiInstanceRateLimitIntegrationTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/integration/HighConcurrencyTrafficIntegrationTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/integration/IsolatedHighConcurrencyBenchmarkTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/integration/MultiInstanceRateLimitIntegrationTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/integration/RateLimitConcurrencyIntegrationTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/integration/RedisFailClosedAndRecoveryVerificationTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/integration/RedisFailureSimulationIntegrationTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/integration/RedisRateLimitIntegrationTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/limiter/EndpointPolicyMatcherTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/observability/RateLimitMetricsTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/observability/RateLimitObservabilityIntegrationTest.java
services/rate-limit-service/src/test/java/com/queueguard/ratelimit/service/RateLimitServiceUnitTest.java
services/rate-limit-service/src/test/resources/application.yml
```

### Docker snapshot

The final snapshot contained 15 running QueueGuard containers: API Gateway, rate-limit, queue-management, queue, worker, auth, monitor, Postgres, Redis, Prometheus, Grafana, Loki, Tempo, Alloy, and the OTel Collector. The seven application services and Prometheus were healthy; the remaining observability containers were running. Host-published ports included Gateway `8080`, QMS `8086`, Postgres `5432`, Redis `6379`, Prometheus `9090` (loopback), Grafana `3000` (loopback), and OTLP `4317–4318` (loopback).

Other existing containers were exited and left untouched: `videomind-db`; `rag-chatbot-postgres-1`, `rag-chatbot-redis-1`, `rag-chatbot-qdrant-1`, `rag-chatbot-minio-1`; `cloud-forensic-env-test`; `competent_yalow`; `blissful_chaplygin`; `chainride-postgres-55432`; `blissful_archimedes`; `musing_lamarr`; `order-service`; and `payment-service`.

Networks present: `bridge`, `host`, `none`, `queueguard_default`, `rag-chatbot_default`, `videomind_default`.

Volumes present:

```text
6c5ece3796a4bb07e48aaa270f052fa91b97ebe64f72228c875232418acc3c07
8a45e38b35b2efb7b231cf1be3139f32dfcb015861209faaedf0d8f86d776e42
8fed7bc1303644332b0bab4d4e09204d95e91d9d1b20e8deeed48b7e3b91b111
81ef6ec3ecedc52ea9c622cbd6afc3faaa6d86cc1cf4c4ae62085b9f33476892
agro-watch-smart_db_data
nvrttl-mysql-python_mysql_data
prem-agro-watch-smart_db_data
ptlab_guac_db_data
queueguard_alloydata
queueguard_grafanadata
queueguard_lokidata
queueguard_pgdata
queueguard_prometheusdata
queueguard_redisdata
queueguard_tempodata
rag-chatbot_minio_data
rag-chatbot_postgres_data
rag-chatbot_qdrant_data
react-starter-kit_mongo_data
scexam-1ms23cs211_guac_db
scexam-1ms23cs211_s2_mysql
sclab_guac_db_data
sclab_s2_mysql_data
videomind_postgres_data
```

An earlier audit snapshot had also shown a temporary PostgreSQL/Testcontainers container and Ryuk; neither appeared in the final snapshot. This audit did not stop or remove them. Testcontainers resources created by the fresh selected tests were cleaned up, and the final container/volume listing showed no additional running test containers.

## 3. Verification results

### Fresh Maven runs

| Command/scope | Tests | Failures | Errors | Skipped | Result |
|---|---:|---:|---:|---:|---|
| `mvn -pl services/api-gateway -am test` (common + API Gateway) | 39 | 0 | 0 | 0 | PASS |
| Selected rate-limit unit and isolated integration classes | 27 | 1 | 0 | 0 | FAIL |
| Selected QMS unit tests and isolated PostgreSQL controller test | 119 | 0 | 0 | 0 | PASS |
| `QueueServiceTest` | 9 | 0 | 0 | 0 | PASS |
| **Total executed** | **194** | **1** | **0** | **0** | **FAIL** |

The selected rate-limit run included `GenuineMultiInstanceRateLimitIntegrationTest` (two tests, both passed using its own Testcontainers Redis and PostgreSQL) and `RateLimitObservabilityIntegrationTest` (passed). The two-instance startup emitted Hibernate `ddl-auto` duplicate-object warnings while both processes initialized the shared test database schema; the assertions still passed.

The one failure was `RedisFailClosedAndRecoveryVerificationTest.redisRestartWithoutPersistenceResetsState`: its pre-restart assertion expects exactly about `2.0` remaining tokens after three requests, but the live token bucket refilled during the test and returned `2.132`. The assertion is timing-sensitive because it permits a `0.1` tolerance while the configured refill is nonzero. No test or application code was changed to mask it.

The full Maven reactor was **not** run. The rate-limit test profile defaults Redis to `localhost:6379`; `RedisRateLimitIntegrationTest` and `RateLimitConcurrencyIntegrationTest` delete `qg:test:*`, while `RedisFailureSimulationIntegrationTest` deletes `qg:sim:*`. The live Compose Redis publishes port `6379`, so running the full suite could remove keys from the shared development service. These classes were excluded rather than risking shared Redis data. The earlier full-reactor result from the prior task was not counted as a fresh audit run.

### Live local-stack checks

- All seven application `/health` endpoints returned `UP`.
- Prometheus reported **8/8 active targets up** (Prometheus plus the seven application services).
- Grafana returned `OK` for Prometheus, Loki, and Tempo datasource health. The two requested dashboards, `queueguard-rate-limiting` and `queueguard-resilience`, were loaded; the API listed seven QueueGuard dashboards and one folder.
- Both dashboard JSON files parsed, and all **23 PromQL expressions** returned Prometheus `status=success`. Several expressions had empty vectors because no corresponding live rejection, retry, or Redis-error event was present in the selected window; this is not a query parse failure.
- Read-only Loki queries over the last 24 hours returned logs for `api-gateway`, `rate-limit-service`, and `queue-management-service` (query limit capped each result at ten entries); log contents were not copied into this report.
- Tempo returned traces for `api-gateway`. In a sample of 100 recent matching traces, 13 included both `monitor-service` and `rate-limit-service` in their span service statistics, demonstrating cross-service trace propagation. A single live `GET /monitor/health-overview` through the Gateway returned HTTP 200; it was a read-only application request but performed one rate-limit evaluation and updated the caller's Redis token bucket. The sampled trace query did not identify that exact request by route name.
- Live Redis reported AOF enabled, `appendfsync=always`, and `cluster_enabled=0`. Compose mounts the named `queueguard_redisdata` volume. Kubernetes configures AOF plus a PVC, but only one Redis replica.

## 4. Metric contract and observability

The production bulkhead instrumentation is present and has the expected contract:

| Micrometer name | Prometheus series | Tags | Evidence |
|---|---|---|---|
| `queueguard.resilience.bulkhead.rejections` | `queueguard_resilience_bulkhead_rejections_total` | `service` | Registered and incremented in the Resilience4j bulkhead rejection listener in [ProxyClient.java](../services/api-gateway/src/main/java/com/queueguard/gateway/net/ProxyClient.java#L176). |
| `queueguard.ratelimit.requests` | `queueguard_ratelimit_requests_total` | `outcome`, `policy_type` | [RateLimitMetrics.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/observability/RateLimitMetrics.java#L24). |
| `queueguard.gateway.ratelimit.responses` | `queueguard_gateway_ratelimit_responses_total` | `status`, `decision` | [RateLimitFilter.java](../services/api-gateway/src/main/java/com/queueguard/gateway/filter/RateLimitFilter.java#L307). |

The current Gateway integration test exercises 30 actual `BulkheadFullException` rejections and asserts that the `queueguard.resilience.bulkhead.rejections{service="queue-service"}` counter is at least 30; the fresh API Gateway test run passed. The live Prometheus query had no bulkhead-rejection series at audit time, which is consistent with no live rejection event and does not contradict the test. The runtime did expose `queueguard_ratelimit_requests_total` with `outcome="allowed", policy_type="NONE"` and `queueguard_gateway_ratelimit_responses_total` with `status="503", decision="DENIED_RATE_LIMIT_FAIL_CLOSED"`.

The custom metric naming and `service` tagging are consistent. One cardinality watch item remains: retry attempts tag the raw downstream HTTP method in [ProxyClient.java](../services/api-gateway/src/main/java/com/queueguard/gateway/net/ProxyClient.java#L296); canonicalize or bound that value if arbitrary method tokens are accepted by the HTTP stack.

## 5. Findings

### F-01 — Critical: internal rate-limit control API is exposed to ordinary authenticated users

`ProxyClient` routes `/api/ratelimit/**` to the rate-limit service ([ProxyClient.java](../services/api-gateway/src/main/java/com/queueguard/gateway/net/ProxyClient.java#L224)). Gateway authentication requires a valid JWT for protected `/api` requests, but it does not perform an administrative-role check ([JwtAuthFilter.java](../services/api-gateway/src/main/java/com/queueguard/gateway/filter/JwtAuthFilter.java#L38)). The rate-limit controller exposes `/check`, `/load`, `/bans`, `/ips/{ip}`, `/ban/{ip}`, and `/bans/{ip}` without endpoint authorization ([RateLimitController.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/web/RateLimitController.java#L20)).

Consequences include unauthorized ban/unban and adaptive-load changes, disclosure of active ban details, and caller-supplied identity/IP values reaching the check endpoint. This compromises rate-limit integrity and tenant isolation even though a JWT is required. Do not expose this control API through the public proxy; enforce service identity and appropriate administrative authorization.

### F-02 — High: tenant onboarding `/v1/**` is not reachable through the Gateway

QMS tenant endpoints use `/v1` ([TenantController.java](../services/queue-management-service/src/main/java/com/queueguard/qms/web/TenantController.java#L3)), and `ProxyClient.resolve` contains a `/v1` route ([ProxyClient.java](../services/api-gateway/src/main/java/com/queueguard/gateway/net/ProxyClient.java#L229)). However, the actual controller mapping accepts `/api/**`, `/monitor/**`, `/`, and `/index.html`, not `/v1/**` ([ProxyController.java](../services/api-gateway/src/main/java/com/queueguard/gateway/web/ProxyController.java#L44)). The proxy route is therefore unreachable through this controller. Kubernetes exposes the Gateway as the external entry point and does not expose QMS externally, so organization onboarding and related `/v1` tenant operations cannot be reached through the deployed ingress.

### F-03 — High: Kubernetes blocks QMS Redis outbox traffic

QMS publishes transactional outbox events to Redis Streams ([RedisStreamPublisher.java](../services/queue-management-service/src/main/java/com/queueguard/qms/service/RedisStreamPublisher.java#L13)); outbox publishing is enabled by default in [application.yml](../services/queue-management-service/src/main/resources/application.yml#L39). The Redis ingress NetworkPolicy allows only `queue-service` and `rate-limit-service`, not `queue-management-service` ([22-network-policies.yaml](../k8s/22-network-policies.yaml#L131)). With default-deny ingress, QMS cannot publish to Redis in this Kubernetes configuration; events remain unpublished and are retried.

### F-04 — High: PATCH mutations fail open during a Redis outage

When Redis evaluation throws, `RateLimitService` relies on `isCriticalEndpoint` to choose fail-open or fail-closed ([RateLimitService.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/service/RateLimitService.java#L128)). That classifier covers POST/PUT/DELETE mutations but omits PATCH ([RateLimitService.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/service/RateLimitService.java#L367)). QMS has state-changing PATCH endpoints such as candidate eligibility, drive capacity, assignment, and membership updates ([CandidateApplicationController.java](../services/queue-management-service/src/main/java/com/queueguard/qms/web/CandidateApplicationController.java#L78), [PlacementDriveController.java](../services/queue-management-service/src/main/java/com/queueguard/qms/web/PlacementDriveController.java#L79), [TenantController.java](../services/queue-management-service/src/main/java/com/queueguard/qms/web/TenantController.java#L11)). If the rate-limit service is healthy but its Redis evaluation fails, these PATCH requests are classified as noncritical and receive an allow decision. The Gateway's separate service-unavailable policy defaults unclassified mutations to fail-closed, but it does not apply when the rate-limit service returns a successful degraded allow response.

### F-05 — High: Redis-down “local degraded” mode is actually unlimited pass-through

For noncritical requests, `RateLimitService` returns `allowed=true` with `policyType=LOCAL_DEGRADED` after a Redis error ([RateLimitService.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/service/RateLimitService.java#L147)). The Gateway treats any successful response as a distributed decision and only invokes its local token bucket when the rate-limit service call itself fails ([RateLimitFilter.java](../services/api-gateway/src/main/java/com/queueguard/gateway/filter/RateLimitFilter.java#L122)); it also sets `X-RateLimit-Mode: distributed` ([RateLimitFilter.java](../services/api-gateway/src/main/java/com/queueguard/gateway/filter/RateLimitFilter.java#L135)). Thus a Redis outage while the service remains reachable bypasses both distributed enforcement and the Gateway local fallback, while obscuring the degraded state.

### F-06 — High: standard AuthService tokens do not activate organization quotas

Gateway code only sets the trusted organization attribute when a validated JWT contains `orgId` ([JwtAuthFilter.java](../services/api-gateway/src/main/java/com/queueguard/gateway/filter/JwtAuthFilter.java#L63)). AuthService issues tokens with `uid` and `name`, but no `orgId` ([AuthService.java](../services/auth-service/src/main/java/com/queueguard/auth/service/AuthService.java#L62)). Therefore normal login/registration traffic is not charged to an organization bucket; the endpoint policy falls back to IP when its organization subject is absent ([RateLimitService.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/service/RateLimitService.java#L192)). QMS independently checks membership, so this finding is about quota enforcement, not a demonstrated QMS authorization bypass.

### F-07 — High: rate-limit configuration keys do not bind to the properties model

`RateLimitProperties` exposes nested `ip`, `user`, and `organization` policies ([RateLimitProperties.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/config/RateLimitProperties.java#L22)), while production YAML and the Kubernetes ConfigMap supply flat keys such as `base-limit-per-sec`, `user-limit-per-sec`, and `RL_BASE_LIMIT_PER_SEC` ([application.yml](../services/rate-limit-service/src/main/resources/application.yml#L32), [02-configmap.yaml](../k8s/02-configmap.yaml#L25)). Those keys do not map to the nested model; current default values happen to match, masking the failure. Additionally, `enabled` and `failOpenOnRedisError` are defined but not consulted by the enforcement path; the algorithm selector is global and silently falls back to token bucket for any value other than `SLIDING_WINDOW` ([RateLimitService.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/service/RateLimitService.java#L202)). A policy cannot choose its own algorithm, and no policy CRUD/persistence API is present.

### F-08 — High: the IP “state” read consumes the requested IP's quota

`RateLimitService.ipState` calls `TokenBucket.consume(..., 0)` ([RateLimitService.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/service/RateLimitService.java#L341)), but the Lua argument clamps all costs to at least one ([TokenBucket.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/limiter/TokenBucket.java#L131)). The supposedly observational endpoint therefore spends one token on every call. Combined with the publicly proxied `/ips/{ip}` route in F-01, this can drain a selected IP bucket.

### F-09 — Medium: successful malformed rate-limit responses default to allow

For a 200 response, `RateLimitFilter` uses `decision.path("allowed").asBoolean(true)` ([RateLimitFilter.java](../services/api-gateway/src/main/java/com/queueguard/gateway/filter/RateLimitFilter.java#L122)). A missing or malformed `data.allowed` field is treated as permitted instead of surfacing a contract error or applying a safe fallback. The normal service contract returns a boolean, but malformed success-shaped responses would bypass enforcement.

### F-10 — Medium: Kubernetes client-IP and edge configuration are incomplete

Kubernetes sets `TRUST_PROXY_HEADERS=false` ([02-configmap.yaml](../k8s/02-configmap.yaml#L33)); in that mode the Gateway uses the immediate peer address rather than `X-Forwarded-For` ([RequestContextFilter.java](../services/api-gateway/src/main/java/com/queueguard/gateway/filter/RequestContextFilter.java#L67)). Behind ingress this can make many external clients share the ingress address for per-IP limiting. The Gateway NetworkPolicy has no `from` selector on its ingress rule, so it allows traffic to port 8080 from any source, despite the “gateway is the only entry point” comment ([22-network-policies.yaml](../k8s/22-network-policies.yaml#L20)). The Ingress has no `tls` configuration ([20-ingress.yaml](../k8s/20-ingress.yaml#L1)). These manifests are not a production TLS/edge policy.

The local Compose stack is also development-only: it publishes Postgres, unauthenticated Redis, and QMS directly on host ports ([docker-compose.yml](../docker-compose.yml#L35), [docker-compose.yml](../docker-compose.yml#L48), [docker-compose.yml](../docker-compose.yml#L180)). Direct QMS access bypasses Gateway rate limiting. Do not expose this Compose configuration as a production boundary.

### F-11 — Medium: Kubernetes observability is not wired by the checked-in manifests

The checked-in Kubernetes manifest set contains no Prometheus/Grafana/Loki/Tempo/Alloy/OTel Collector deployment. The common application configuration defaults OTLP to `localhost:4318` ([queueguard-observability.yml](../common/src/main/resources/queueguard-observability.yml#L36)); only Compose supplies the collector service URL ([docker-compose.yml](../docker-compose.yml#L23)). Consequently the repository's Kubernetes manifests do not provide the live scrape, log, or trace integration verified in the local Compose stack.

### F-12 — Medium: sliding-window hashes retain stale fields for active keys

The sliding-window script increments a timestamped hash field and refreshes the whole key TTL on every allowed request ([SlidingWindowCounter.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/limiter/SlidingWindowCounter.java#L90)). It reads only the current and previous fields and does not delete older fields. A continuously active key can therefore accumulate one field per window indefinitely. The default algorithm is token bucket, so this affects deployments that select sliding window.

### F-13 — Medium: persistence verification test is flaky and does not model production Redis persistence

The failing test creates a fresh non-persistent Redis container, consumes tokens, then asserts an exact remaining count before starting a second fresh container ([RedisFailClosedAndRecoveryVerificationTest.java](../services/rate-limit-service/src/test/java/com/queueguard/ratelimit/integration/RedisFailClosedAndRecoveryVerificationTest.java#L172)). The pre-restart assertion failed at `2.132` versus `2.0 ± 0.1` because token refill continues during execution. This is not evidence that the live Compose Redis loses state: Compose currently runs AOF with `appendfsync=always` and a named data volume, and Kubernetes runs AOF with a PVC. However, the test only verifies fresh-container reset, not restart recovery of the configured persistent deployment.

### F-14 — Deployment limitation: standalone Redis only

Compose and Kubernetes deploy standalone Redis; live `cluster_enabled=0`. The multi-key Lua scripts use distinct keys without Redis Cluster hash tags ([TokenBucket.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/limiter/TokenBucket.java#L26), [SlidingWindowCounter.java](../services/rate-limit-service/src/main/java/com/queueguard/ratelimit/limiter/SlidingWindowCounter.java#L26)). Redis Cluster is therefore unsupported without key-slot changes. The current two-instance integration test validates sharing through standalone Redis, not Cluster or Sentinel failover.

## 6. Overall assessment and priorities

The local Compose stack is live and its Prometheus/Grafana/Loki/Tempo pipeline is functioning. The bulkhead metric contract is correct, the selected API Gateway/QMS/queue tests pass, and the isolated two-process rate-limit test passes. Those positive results do not offset the authorization exposure of the internal rate-limit API, broken Kubernetes QMS-to-Redis flow, unreachable `/v1` routes, missing standard organization identity claims, fail-open Redis behavior, and the fresh test failure.

Before Phase 4.1 production sign-off:

1. Remove or authorize internal rate-limit control endpoints and bind `/check` identity to trusted gateway/service identity.
2. Correct gateway routing for tenant `/v1` paths and permit QMS Redis access in Kubernetes.
3. Make Redis-outage policy explicit and bounded, include PATCH mutations, and ensure the Gateway does not label a fail-open pass-through as distributed.
4. Align configuration keys with the property model; implement or remove ignored switches; add explicit per-policy algorithm semantics if required.
5. Make IP-state inspection read-only; verify org quota identity issuance and membership semantics.
6. Correct Kubernetes edge/client-IP/TLS policy and provide a Kubernetes observability deployment/exporter target.
7. Stabilize the Redis refill assertion and add a real persistence/restart recovery test against the configured AOF/PVC model.
8. Bound sliding-window hash growth and decide explicitly whether Redis Cluster support is in scope.

**Final verdict: FAIL.** Findings F-01 through F-08 block production sign-off; F-13 also leaves the selected rate-limit verification run with one failing test. No remediation was applied because this audit was verification-only.
