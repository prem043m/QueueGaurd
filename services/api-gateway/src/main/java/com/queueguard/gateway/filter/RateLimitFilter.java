package com.queueguard.gateway.filter;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.queueguard.common.dto.ApiResponse;
import com.queueguard.common.observability.TraceContextHttpClient;
import com.queueguard.common.security.ServiceJwtUtil;
import com.queueguard.gateway.entity.AuditLog;
import com.queueguard.gateway.net.AuditBuffer;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.PrivateKey;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Distributed multi-tenant rate-limiting filter.
 * Intercepts inbound API requests and validates them against rate-limit-service across
 * IP, user, organization, and endpoint policies.
 *
 * If rate-limit-service is unreachable, falls back to a conservative local in-memory
 * token bucket.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 20)
public class RateLimitFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(RateLimitFilter.class);
    private static final Pattern ORG_PATH_PATTERN =
            Pattern.compile("/(?:api/)?v[0-9]+/organizations/([^/]+)(?:/.*)?");

    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private final String rateLimitUrl;
    private final AuditBuffer audit;
    private final Tracer tracer;
    private final Propagator propagator;
    private final MeterRegistry meterRegistry;
    private final PrivateKey serviceSigningKey;

    private static final class Bucket {
        double tokens;
        long tsMs;
    }

    private static final class ServiceAuthenticationException extends Exception {
    }

    private final Map<String, Bucket> fallbackBuckets = new ConcurrentHashMap<>();
    private final double fallbackLimitPerSec;
    private final double fallbackBurst;

    public RateLimitFilter(String rateLimitUrl,
                           AuditBuffer audit,
                           double fallbackLimitPerSec,
                           double fallbackBurst,
                           Tracer tracer,
                           Propagator propagator) {
        this(rateLimitUrl, audit, fallbackLimitPerSec, fallbackBurst, tracer, propagator,
                new SimpleMeterRegistry(), null);
    }

    public RateLimitFilter(String rateLimitUrl,
                           AuditBuffer audit,
                           double fallbackLimitPerSec,
                           double fallbackBurst,
                           Tracer tracer,
                           Propagator propagator,
                           MeterRegistry meterRegistry) {
        this(rateLimitUrl, audit, fallbackLimitPerSec, fallbackBurst, tracer, propagator,
                meterRegistry, null);
    }

    @Autowired
    public RateLimitFilter(@Value("${queueguard.svc.ratelimit}") String rateLimitUrl,
                           AuditBuffer audit,
                           @Value("${queueguard.fallback-limit-per-sec:5}") double fallbackLimitPerSec,
                           @Value("${queueguard.fallback-burst:10}") double fallbackBurst,
                           Tracer tracer,
                           Propagator propagator,
                           MeterRegistry meterRegistry,
                           @Value("${queueguard.ratelimit.service-auth.private-key:}") String encodedPrivateKey) {
        this.rateLimitUrl = rateLimitUrl.endsWith("/") ? rateLimitUrl.substring(0, rateLimitUrl.length() - 1) : rateLimitUrl;
        this.audit = audit;
        this.fallbackLimitPerSec = fallbackLimitPerSec;
        this.fallbackBurst = fallbackBurst;
        this.tracer = tracer;
        this.propagator = propagator;
        this.meterRegistry = meterRegistry != null ? meterRegistry : new SimpleMeterRegistry();
        this.serviceSigningKey = encodedPrivateKey == null || encodedPrivateKey.isBlank()
                ? null : ServiceJwtUtil.privateKeyFromBase64(encodedPrivateKey);
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return path.equals("/health") || path.startsWith("/actuator");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String ip = (String) request.getAttribute(RequestContextFilter.ATTR_CLIENT_IP);
        String userId = (String) request.getAttribute(RequestContextFilter.ATTR_USER_ID);
        String orgId = resolveOrgId(request, userId);
        String path = request.getRequestURI();
        String method = request.getMethod();

        if (serviceSigningKey == null) {
            failClosedForServiceAuthentication(request, response, ip, path);
            return;
        }

        JsonNode decision = null;
        try {
            decision = remoteCheck(ip, userId, orgId, path, method);
        } catch (ServiceAuthenticationException e) {
            failClosedForServiceAuthentication(request, response, ip, path);
            return;
        } catch (Exception e) {
            log.debug("rate-limit-service unreachable, using local fallback: {}", e.getMessage());
        }

        if (decision != null) {
            boolean allowed = decision.path("allowed").asBoolean(true);
            double limit = decision.path("limitPerSec").asDouble(fallbackLimitPerSec);
            double remaining = decision.path("remaining").asDouble(0);
            long resetSec = decision.path("resetSeconds").asLong(1);
            long retryMs = decision.path("retryAfterMs").asLong(1000);
            double multiplier = decision.path("multiplier").asDouble(1.0);
            String policy = decision.path("policyType").asText("IP");

            response.setHeader("X-RateLimit-Limit", String.valueOf((long) limit));
            response.setHeader("X-RateLimit-Remaining", String.valueOf((long) remaining));
            response.setHeader("X-RateLimit-Reset", String.valueOf(resetSec));
            response.setHeader("X-RateLimit-Policy", policy);
            response.setHeader("X-RateLimit-Multiplier", String.format("%.2f", multiplier));
            response.setHeader("X-RateLimit-Mode", "distributed");

            if (!allowed) {
                boolean banned = decision.path("banned").asBoolean(false);
                String message = banned
                        ? decision.path("message").asText("IP temporarily banned")
                        : decision.path("message").asText("Rate limit exceeded for " + policy);
                deny(request, response, ip, path, retryMs, message, banned ? "DENIED_BANNED" : "DENIED_RATE_LIMIT");
                return;
            }
        } else {
            DegradationPolicy policy = resolveDegradationPolicy(method, path);
            if (policy == DegradationPolicy.FAIL_CLOSED) {
                Counter.builder("queueguard.gateway.ratelimit.degraded")
                        .description("API Gateway rate-limit degraded-mode activations")
                        .tag("mode", "fail_closed")
                        .register(meterRegistry)
                        .increment();
                try (var c1 = MDC.putCloseable("component", "api-gateway");
                     var c2 = MDC.putCloseable("operation", "rate_limit_filter");
                     var c3 = MDC.putCloseable("outcome", "fail_closed");
                     var c4 = MDC.putCloseable("reason", "rate_limit_service_unavailable")) {
                    log.warn("Rate limit service unavailable, FAIL_CLOSED active for critical endpoint {} {}", method, path);
                }
                response.setHeader("X-RateLimit-Mode", "degraded-fail-closed");
                response.setHeader("X-RateLimit-Degraded", "fail-closed");
                deny(request, response, 503, ip, path, 1000, "Rate limit subsystem unavailable for critical endpoint", "DENIED_RATE_LIMIT_FAIL_CLOSED");
                return;
            }

            Counter.builder("queueguard.gateway.ratelimit.degraded")
                    .description("API Gateway rate-limit degraded-mode activations")
                    .tag("mode", "local_fallback")
                    .register(meterRegistry)
                    .increment();
            try (var c1 = MDC.putCloseable("component", "api-gateway");
                 var c2 = MDC.putCloseable("operation", "rate_limit_filter");
                 var c3 = MDC.putCloseable("outcome", "local_fallback");
                 var c4 = MDC.putCloseable("reason", "rate_limit_service_unavailable")) {
                log.warn("Rate limit service unavailable, degraded local in-memory fallback active on {} {}", method, path);
            }
            boolean allowed = localFallback(ip);
            response.setHeader("X-RateLimit-Mode", "local-fallback");
            response.setHeader("X-RateLimit-Degraded", "true");
            response.setHeader("X-RateLimit-Limit", String.valueOf((long) fallbackLimitPerSec));
            response.setHeader("X-RateLimit-Remaining", allowed ? "1" : "0");
            response.setHeader("X-RateLimit-Reset", "1");
            if (!allowed) {
                deny(request, response, 429, ip, path, 1000, "Rate limit exceeded (fallback limiter)", "DENIED_RATE_LIMIT_DEGRADED");
                return;
            }
        }

        chain.doFilter(request, response);
    }

    private String resolveOrgId(HttpServletRequest request, String userId) {
        // Strict tenant isolation: NEVER charge an organization based solely on path or untrusted header.
        // Organization quota requires trusted cryptographic identity from JWT (ATTR_ORG_ID).
        if (userId == null) {
            return null;
        }

        String trustedOrgId = (String) request.getAttribute(RequestContextFilter.ATTR_ORG_ID);
        if (trustedOrgId == null || trustedOrgId.isBlank()) {
            // User is authenticated but does not possess a verified tenant claim; do not charge org quota
            return null;
        }

        String path = request.getRequestURI();
        Matcher m = ORG_PATH_PATTERN.matcher(path);
        if (m.find()) {
            String pathOrgId = m.group(1);
            // Verify membership: user can ONLY charge their own authenticated organization
            if (trustedOrgId.equals(pathOrgId)) {
                return trustedOrgId;
            } else {
                log.warn("Cross-tenant access attempt: User {} (org={}) attempted path for org={}. Target org quota protected.",
                        userId, trustedOrgId, pathOrgId);
                // Do not charge target organization's quota
                return null;
            }
        }

        return trustedOrgId;
    }

    private JsonNode remoteCheck(String ip, String userId, String orgId, String path, String method) throws Exception {
        if (serviceSigningKey == null) {
            throw new IllegalStateException("Gateway rate-limit service identity is not configured");
        }
        if (ip == null || ip.isBlank()) {
            throw new IllegalStateException("Trusted client IP is unavailable");
        }

        ObjectNode body = mapper.createObjectNode();
        body.put("ip", ip);
        if (userId != null) body.put("userId", userId);
        if (orgId != null) body.put("orgId", orgId);
        body.put("path", path);
        body.put("method", method != null ? method : "GET");
        body.put("cost", 1);

        Map<String, Object> identityClaims = new LinkedHashMap<>();
        identityClaims.put("clientIp", ip);
        if (userId != null && !userId.isBlank()) identityClaims.put("userId", userId);
        if (orgId != null && !orgId.isBlank()) identityClaims.put("orgId", orgId);
        String serviceToken = ServiceJwtUtil.issue(
                serviceSigningKey,
                "queueguard:api-gateway",
                "api-gateway",
                "queueguard-rate-limit-service",
                "ratelimit:check",
                identityClaims);

        HttpRequest.Builder request = HttpRequest.newBuilder()
                .uri(URI.create(rateLimitUrl + "/ratelimit/check"))
                .timeout(Duration.ofMillis(1500))
                .header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + serviceToken)
                .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)));

        HttpResponse<String> res = TraceContextHttpClient.send(
                http, request, HttpResponse.BodyHandlers.ofString(),
                tracer, propagator, "rate-limit-service");
        if (res.statusCode() == 401 || res.statusCode() == 403) {
            throw new ServiceAuthenticationException();
        }
        if (res.statusCode() != 200) {
            return null;
        }
        return mapper.readTree(res.body()).path("data");
    }

    private void failClosedForServiceAuthentication(HttpServletRequest request, HttpServletResponse response,
                                                    String ip, String path) throws IOException {
        response.setHeader("X-RateLimit-Mode", "degraded-fail-closed");
        response.setHeader("X-RateLimit-Degraded", "fail-closed");
        deny(request, response, 503, ip, path, 1000,
                "Rate limit service authentication unavailable", "DENIED_RATE_LIMIT_SERVICE_AUTH");
    }

    /** Conservative token bucket kept in gateway memory (fallback mode only). */
    private boolean localFallback(String ip) {
        long now = System.currentTimeMillis();
        Bucket b = fallbackBuckets.computeIfAbsent(ip, k -> {
            Bucket nb = new Bucket();
            nb.tokens = fallbackBurst;
            nb.tsMs = now;
            return nb;
        });
        synchronized (b) {
            double deltaSec = Math.max(0, now - b.tsMs) / 1000.0;
            b.tokens = Math.min(fallbackBurst, b.tokens + deltaSec * fallbackLimitPerSec);
            b.tsMs = now;
            if (b.tokens >= 1.0) {
                b.tokens -= 1.0;
                return true;
            }
            return false;
        }
    }

    public enum DegradationPolicy {
        FAIL_CLOSED,
        LOCAL_FALLBACK
    }

    public static DegradationPolicy resolveDegradationPolicy(String method, String path) {
        if (method == null || path == null) {
            return DegradationPolicy.FAIL_CLOSED;
        }
        String m = method.toUpperCase();

        // Tier 1: Security & Critical Mutations -> FAIL_CLOSED (503 Service Unavailable)
        if (m.equals("POST") && path.startsWith("/api/auth")) {
            return DegradationPolicy.FAIL_CLOSED;
        }
        if ((m.equals("POST") || m.equals("PUT") || m.equals("DELETE"))
                && (path.startsWith("/api/v1/organizations") || path.startsWith("/v1/organizations"))) {
            return DegradationPolicy.FAIL_CLOSED;
        }
        if (m.equals("POST") && path.startsWith("/api/queues") && path.endsWith("/messages")) {
            return DegradationPolicy.FAIL_CLOSED;
        }

        // Tier 2: Safe Reads & Telemetry -> LOCAL_FALLBACK
        if (m.equals("GET")) {
            if (path.startsWith("/api/v1") || path.startsWith("/v1")
                    || path.startsWith("/api/queues") || path.startsWith("/api/messages")
                    || path.startsWith("/api/public") || path.startsWith("/public")
                    || path.startsWith("/api/monitor") || path.startsWith("/monitor")) {
                return DegradationPolicy.LOCAL_FALLBACK;
            }
        }

        // Tier 3: Zero-trust default for unclassified endpoints -> FAIL_CLOSED
        return DegradationPolicy.FAIL_CLOSED;
    }

    private void deny(HttpServletRequest request, HttpServletResponse response,
                      int status, String ip, String path, long retryMs, String message, String decision)
            throws IOException {
        Counter.builder("queueguard.gateway.ratelimit.responses")
                .description("API Gateway rate-limit rejection responses (429 / 503)")
                .tag("status", String.valueOf(status))
                .tag("decision", decision != null ? decision : "unknown")
                .register(meterRegistry)
                .increment();
        long retryAfterSec = Math.max(1, (retryMs + 999) / 1000);
        response.setStatus(status);
        response.setHeader("Retry-After", String.valueOf(retryAfterSec));
        response.setContentType("application/json");
        response.getWriter().write(mapper.writeValueAsString(ApiResponse.fail(message)));

        AuditLog entry = new AuditLog();
        entry.setRequestId((String) request.getAttribute(RequestContextFilter.ATTR_REQUEST_ID));
        entry.setIp(ip);
        entry.setMethod(request.getMethod());
        entry.setPath(path);
        entry.setStatus(status);
        entry.setDecision(decision);
        audit.record(entry);
        if (status == 429) {
            try (var c1 = MDC.putCloseable("component", "api-gateway");
                 var c2 = MDC.putCloseable("operation", "rate_limit_filter");
                 var c3 = MDC.putCloseable("outcome", "rejected");
                 var c4 = MDC.putCloseable("reason", decision != null ? decision : "unknown")) {
                log.warn("{} to {} on {} {} ({})", status, ip, request.getMethod(), path, message);
            }
        } else {
            log.warn("{} to {} on {} {} ({})", status, ip, request.getMethod(), path, message);
        }
    }

    private void deny(HttpServletRequest request, HttpServletResponse response,
                      String ip, String path, long retryMs, String message, String decision)
            throws IOException {
        deny(request, response, 429, ip, path, retryMs, message, decision);
    }
}
