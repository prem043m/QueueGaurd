# QueueGuard Phase 4.1.1 — Distributed Rate Limiting Technical Design

## 1. Overview & Objective
QueueGuard Phase 4.1.1 implements a production-grade, multi-tenant aware, distributed rate-limiting capability backed by Redis. It ensures fair request allocation across individual users, organizations, and sensitive API endpoints, protecting the system from traffic spikes, brute-force attacks, and noisy-neighbor starvation while preserving low latency and high availability.

## 2. Component Architecture & Request Flow

```
                      Client Request
                            │
                            ▼
              ┌───────────────────────────┐
              │     RequestContextFilter  │ (Assigns Request ID, extracts Client IP)
              └─────────────┬─────────────┘
                            │
                            ▼
              ┌───────────────────────────┐
              │      JwtAuthFilter        │ (Validates JWT, sets ATTR_USER_ID, claims)
              └─────────────┬─────────────┘
                            │
                            ▼
              ┌───────────────────────────┐
              │      RateLimitFilter      │
              └─────────────┬─────────────┘
                            │
                   POST /ratelimit/check
                            │
                            ▼
              ┌───────────────────────────┐
              │    rate-limit-service     │
              │  ┌─────────────────────┐  │
              │  │ Policy Resolution   │  │ (IP, User, Org, Endpoint matching)
              │  └──────────┬──────────┘  │
              │             ▼             │
              │  ┌─────────────────────┐  │
              │  │ Atomic Multi-Bucket │  │
              │  │    Redis Lua Engine │  │
              │  └──────────┬──────────┘  │
              └─────────────┼─────────────┘
                            │
                            ▼
              ┌───────────────────────────┐
              │      Redis 7 Cluster      │
              │  (qg:rl:ip, qg:rl:user,   │
              │   qg:rl:org, qg:rl:ep)    │
              └───────────────────────────┘
```

### 2.1 Enforcement Point
- **API Gateway**: Front-door filter (`RateLimitFilter`) intercepts all inbound HTTP requests (excluding `/health` and `/actuator/**`).
- **Filter Ordering**:
  1. `RequestContextFilter` (`HIGHEST_PRECEDENCE`): Resolves client IP (honoring proxy headers only when configured) and assigns `X-Request-Id`.
  2. `JwtAuthFilter` (`HIGHEST_PRECEDENCE + 15`): Validates bearer token for secured `/api/**` endpoints. Rejects unauthenticated/invalid requests with HTTP 401, preserving authentication precedence. Populates trusted `ATTR_USER_ID`, `ATTR_USER_EMAIL`, and token claims in request attributes.
  3. `RateLimitFilter` (`HIGHEST_PRECEDENCE + 20`): Obtains client IP, authenticated user ID, organization ID (from validated path/claims), HTTP method, and path. Dispatches evaluation to `rate-limit-service`.

## 3. Algorithm Selection & Justification

| Metric / Dimension | Token Bucket (Selected Default) | Sliding Window Counter | Fixed Window Counter |
|---|---|---|---|
| **Accuracy** | High (millisecond-continuous refill) | Medium-High (linear approximation) | Low (boundary bursting) |
| **Burst Handling** | Natural & Configurable (capacity = burst) | Constrained | Uncontrolled (2x burst at boundaries) |
| **Fairness** | Excellent | Good | Fair |
| **Redis Complexity** | O(1) single Lua script | O(1) Lua script (2 keys) | O(1) INCR/EXPIRE |
| **Memory per Key** | ~64 bytes (Hash with 2 fields: tokens, ts) | ~80 bytes (Hash with 2 windows) | ~32 bytes (String counter) |
| **Multi-Bucket Atomicity** | Native via Multi-Key Lua | Complex multi-key logic | Trivial but inaccurate |
| **Operational Overhead** | Low | Low-Medium | Low |

**Justification:** Token Bucket is the industry standard for distributed API gateways (AWS, Envoy, Stripe, Cloudflare). It provides smooth continuous token replenishment, allows controlled bursts, uses negligible Redis memory, and can evaluate multiple policies atomically in a single Redis Lua script.

## 4. Multi-Tenant Policy Dimensions & Precedence

A single request can be evaluated against up to four distinct policy dimensions:
1. **Per-IP Policy**: Protects against unauthenticated scrapers and volumetric abuse (`qg:rl:ip:{ip}`).
2. **Per-User Policy**: Ensures individual authenticated users cannot exhaust system resources (`qg:rl:user:{userId}`).
3. **Per-Organization Policy**: Enforces tenant fair-share allocation across all users within an organization (`qg:rl:org:{orgId}`).
4. **Endpoint-Specific Policy**: Enforces tighter constraints on sensitive routes (e.g. queue operations, login, batch processing) (`qg:rl:ep:{policyId}:{subject}`).

### 4.1 Combined Multi-Policy Atomic Evaluation
- When multiple policies apply, all corresponding Redis keys and limits are passed to the atomic Redis Lua script.
- **Pass 1 (Validation)**: Computes the available tokens for every policy. If any bucket has insufficient tokens (`tokens < cost`), the request is rejected immediately.
- **Pass 2 (Deduction)**: Only if **all** applicable policies have sufficient tokens are tokens decremented from all buckets.
- **Guaranteed Invariant**: No quota is partially consumed when another applicable policy rejects the request.

## 5. Redis Key Convention & Expiration
- Standard prefix: `qg:rl:`
- Key schemas:
  - IP: `qg:rl:ip:{ip}`
  - User: `qg:rl:user:{userId}`
  - Organization: `qg:rl:org:{orgId}`
  - Endpoint: `qg:rl:ep:{policyId}:{subject}`
- State schema (Redis Hash):
  - `tokens`: double precision token count.
  - `ts`: millisecond timestamp of last token calculation.
- Expiration: `PEXPIRE` set to `ceil(max(capacity / refill * 2000, 60000))` milliseconds. Idle keys expire automatically, preventing memory leaks.

## 6. HTTP API Contract & Error Responses
- **Allowed Requests**: Inbound request continues downstream. Response headers:
  - `X-RateLimit-Limit`: configured capacity of the most restrictive applicable policy.
  - `X-RateLimit-Remaining`: tokens remaining in the most restrictive bucket.
  - `X-RateLimit-Reset`: seconds until bucket refills to full capacity.
  - `X-RateLimit-Mode`: `distributed`
- **Rejected Requests**: Response status `429 Too Many Requests`.
  - Body: Uniform `ApiResponse.fail("Rate limit exceeded: ...")`.
  - Header: `Retry-After: <seconds>` (calculated ceiling of `retryAfterMs / 1000`).
  - Response headers include limit, remaining (0), reset, and rejected policy name.

## 7. Observability & Telemetry
- Micrometer metrics exposed under `/actuator/prometheus`:
  - `queueguard.ratelimit.requests` (tags: `outcome={allowed|rejected}`, `policy_type={ip|user|organization|endpoint|ban}`)
  - `queueguard.ratelimit.evaluations` (tags: `status={success|fallback|error}`)
  - `queueguard.ratelimit.duration` (Timer: evaluation latency)
  - `queueguard.ratelimit.redis.duration` (Timer: Redis command latency)
  - `queueguard.ratelimit.redis.errors` (Counter: Redis connection/execution failures)
- Cardinality strictly bounded: no user IDs, org IDs, or URLs in Prometheus tags.
- Tracing: Tracing context propagated via `TraceContextHttpClient`.
