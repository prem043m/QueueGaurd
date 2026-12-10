package com.queueguard.gateway.net;

import com.queueguard.common.observability.TraceContextHttpClient;
import io.github.resilience4j.bulkhead.Bulkhead;
import io.github.resilience4j.bulkhead.BulkheadConfig;
import io.github.resilience4j.bulkhead.BulkheadFullException;
import io.github.resilience4j.bulkhead.BulkheadRegistry;
import io.github.resilience4j.circuitbreaker.CallNotPermittedException;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.github.resilience4j.circuitbreaker.CircuitBreakerConfig;
import io.github.resilience4j.circuitbreaker.CircuitBreakerRegistry;
import io.github.resilience4j.core.functions.CheckedSupplier;
import io.github.resilience4j.micrometer.tagged.TaggedBulkheadMetrics;
import io.github.resilience4j.micrometer.tagged.TaggedCircuitBreakerMetrics;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.DistributionSummary;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.ConnectException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Routes requests to downstream microservices and forwards them over HTTP,
 * with Resilience4j Bulkhead, Circuit Breaker, Dynamic Deadline-Aware Retries,
 * and Transport-Level Timeouts per downstream service.
 */
@Component
public class ProxyClient {

    private static final Logger log = LoggerFactory.getLogger(ProxyClient.class);
    private static final Set<String> HOP_BY_HOP = Set.of(
            "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
            "te", "trailers", "transfer-encoding", "upgrade", "host", "content-length");

    // Dynamic deadline configuration
    private static final long TOTAL_REQUEST_BUDGET_MS = 5000L;
    private static final long SAFETY_MARGIN_MS = 300L;
    private static final long MIN_ATTEMPT_TIMEOUT_MS = 400L;
    private static final long MAX_ATTEMPT_TIMEOUT_MS = 2200L;

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .build();

    private final String authUrl;
    private final String queueUrl;
    private final String workerUrl;
    private final String rateLimitUrl;
    private final String monitorUrl;
    private final String qmsUrl;
    private final Tracer tracer;
    private final Propagator propagator;
    private final MeterRegistry meterRegistry;

    private final CircuitBreakerRegistry circuitBreakerRegistry = CircuitBreakerRegistry.ofDefaults();
    private final BulkheadRegistry bulkheadRegistry = BulkheadRegistry.ofDefaults();
    private final Map<String, CircuitBreaker> circuitBreakers = new ConcurrentHashMap<>();
    private final Map<String, Bulkhead> bulkheads = new ConcurrentHashMap<>();
    private final Random random = new Random();

    public ProxyClient(String authUrl,
                       String queueUrl,
                       String workerUrl,
                       String rateLimitUrl,
                       String monitorUrl,
                       String qmsUrl,
                       Tracer tracer,
                       Propagator propagator) {
        this(authUrl, queueUrl, workerUrl, rateLimitUrl, monitorUrl, qmsUrl, tracer, propagator, new SimpleMeterRegistry());
    }

    @Autowired
    public ProxyClient(@Value("${queueguard.svc.auth}") String authUrl,
                       @Value("${queueguard.svc.queue}") String queueUrl,
                       @Value("${queueguard.svc.worker}") String workerUrl,
                       @Value("${queueguard.svc.ratelimit}") String rateLimitUrl,
                       @Value("${queueguard.svc.monitor}") String monitorUrl,
                       @Value("${queueguard.svc.qms}") String qmsUrl,
                       Tracer tracer,
                       Propagator propagator,
                       MeterRegistry meterRegistry) {
        this.authUrl = trim(authUrl);
        this.queueUrl = trim(queueUrl);
        this.workerUrl = trim(workerUrl);
        this.rateLimitUrl = trim(rateLimitUrl);
        this.monitorUrl = trim(monitorUrl);
        this.qmsUrl = trim(qmsUrl);
        this.tracer = tracer;
        this.propagator = propagator;
        this.meterRegistry = meterRegistry != null ? meterRegistry : new SimpleMeterRegistry();
    }

    @PostConstruct
    void init() {
        for (String svc : new String[]{"auth-service", "queue-service", "worker-service",
                "rate-limit-service", "monitor-service", "queue-management-service"}) {
            circuitBreakers.put(svc, createCircuitBreaker(svc));
            bulkheads.put(svc, createBulkhead(svc));
        }
        TaggedCircuitBreakerMetrics.ofCircuitBreakerRegistry(circuitBreakerRegistry).bindTo(meterRegistry);
        TaggedBulkheadMetrics.ofBulkheadRegistry(bulkheadRegistry).bindTo(meterRegistry);
    }

    private CircuitBreaker createCircuitBreaker(String name) {
        CircuitBreakerConfig config = CircuitBreakerConfig.custom()
                .slidingWindowType(CircuitBreakerConfig.SlidingWindowType.COUNT_BASED)
                .slidingWindowSize(20)
                .minimumNumberOfCalls(5)
                .failureRateThreshold(50.0f)
                .waitDurationInOpenState(Duration.ofSeconds(5))
                .permittedNumberOfCallsInHalfOpenState(5)
                .automaticTransitionFromOpenToHalfOpenEnabled(true)
                .recordResult(result -> {
                    if (result instanceof ProxyResponse resp) {
                        return resp.status() >= 500 && resp.status() <= 504;
                    }
                    return false;
                })
                .recordException(throwable -> {
                    return throwable instanceof IOException || throwable instanceof HttpTimeoutException;
                })
                .ignoreExceptions(BulkheadFullException.class, CircuitOpenException.class, CallNotPermittedException.class)
                .build();
        CircuitBreaker cb = circuitBreakerRegistry.circuitBreaker(name, config);
        cb.getEventPublisher().onStateTransition(event -> {
            String from = event.getStateTransition().getFromState().name();
            String to = event.getStateTransition().getToState().name();
            Counter.builder("queueguard.resilience.circuitbreaker.transitions")
                    .description("Circuit breaker state transitions")
                    .tag("service", name)
                    .tag("from_state", from)
                    .tag("to_state", to)
                    .register(meterRegistry)
                    .increment();
            try (var c1 = MDC.putCloseable("component", "api-gateway");
                 var c2 = MDC.putCloseable("operation", "circuit_breaker");
                 var c3 = MDC.putCloseable("outcome", "state_transition");
                 var c4 = MDC.putCloseable("service", name);
                 var c5 = MDC.putCloseable("from_state", from);
                 var c6 = MDC.putCloseable("to_state", to)) {
                log.warn("Circuit breaker state transition for {}: {} -> {}", name, from, to);
            }
        });
        return cb;
    }

    private Bulkhead createBulkhead(String name) {
        BulkheadConfig config = BulkheadConfig.custom()
                .maxConcurrentCalls(50)
                .maxWaitDuration(Duration.ofMillis(200))
                .build();
        Bulkhead bh = bulkheadRegistry.bulkhead(name, config);
        bh.getEventPublisher().onCallRejected(event -> {
            Counter.builder("queueguard.resilience.bulkhead.rejections")
                    .description("Bulkhead call rejections due to capacity saturation")
                    .tag("service", name)
                    .register(meterRegistry)
                    .increment();
            try (var c1 = MDC.putCloseable("component", "api-gateway");
                 var c2 = MDC.putCloseable("operation", "bulkhead");
                 var c3 = MDC.putCloseable("outcome", "rejected");
                 var c4 = MDC.putCloseable("reason", "bulkhead_full");
                 var c5 = MDC.putCloseable("service", name)) {
                log.warn("Bulkhead saturated; rejected downstream call to {}", name);
            }
        });
        return bh;
    }

    public record ProxyResponse(int status, String contentType, byte[] body, Map<String, String> headers) {
    }

    /** Maps a gateway path to the owning downstream service + rewritten path. */
    public record Route(String service, String targetUrl) {
    }

    /**
     * Routing table:
     *   /api/auth/**      -> auth-service       /auth/**
     *   /api/queues/**    -> queue-service      /queues/**
     *   /api/messages/**  -> queue-service      /messages/**
     *   /api/workers/**   -> worker-service     /workers/**
     *   /api/ratelimit/** -> rate-limit-service /ratelimit/**
     *   /api/monitor/**   -> monitor-service    /monitor/**
     *   /api/v1/**        -> queue-management-service /api/v1/** (QMS keeps /api prefix)
     *   /monitor/**       -> monitor-service    /monitor/**   (dashboard)
     *   /                 -> monitor-service    /
     */
    public Route resolve(String rawPath) {
        String path = rawPath == null || rawPath.isEmpty() ? "/" : rawPath;
        if (path.equals("/") || path.equals("/index.html")) {
            return new Route("monitor-service", monitorUrl + "/");
        }
        if (path.startsWith("/monitor")) {
            return new Route("monitor-service", monitorUrl + path);
        }
        if (path.startsWith("/api")) {
            String rest = path.substring(4); // drop "/api"
            if (rest.equals("/ratelimit/check") || rest.equals("/ratelimit/load")) return null;
            if (rest.equals("/ratelimit") || rest.startsWith("/ratelimit/")) return new Route("rate-limit-service", rateLimitUrl + rest);
            if (rest.startsWith("/auth")) return new Route("auth-service", authUrl + rest);
            if (rest.startsWith("/queues") || rest.startsWith("/messages")) return new Route("queue-service", queueUrl + rest);
            if (rest.startsWith("/workers")) return new Route("worker-service", workerUrl + rest);
            if (rest.startsWith("/monitor")) return new Route("monitor-service", monitorUrl + rest);
            if (rest.startsWith("/v1")) return new Route("queue-management-service", qmsUrl + path);
            return null; // unknown -> 404 handled by caller
        }
        if (path.startsWith("/v1")) {
            return new Route("queue-management-service", qmsUrl + path);
        }
        return null;
    }

    /**
     * Forwards one request downstream within Resilience4j Bulkhead and CircuitBreaker boundaries,
     * applying dynamic remaining-deadline-aware attempts.
     */
    public ProxyResponse forward(Route route, String method, String query,
                                 byte[] body, Map<String, String> inboundHeaders,
                                 Map<String, String> injectedHeaders) throws Exception {
        String service = route.service();
        Bulkhead bulkhead = bulkheads.computeIfAbsent(service, this::createBulkhead);
        CircuitBreaker breaker = circuitBreakers.computeIfAbsent(service, this::createCircuitBreaker);

        CheckedSupplier<ProxyResponse> cbSupplier = CircuitBreaker.decorateCheckedSupplier(breaker, () ->
                executeWithDeadlineAndRetry(route, method, query, body, inboundHeaders, injectedHeaders));
        CheckedSupplier<ProxyResponse> bulkheadSupplier = Bulkhead.decorateCheckedSupplier(bulkhead, cbSupplier);

        try {
            return bulkheadSupplier.get();
        } catch (CallNotPermittedException e) {
            recordDegradedResponse(service, "circuit_open");
            throw new CircuitOpenException(service);
        } catch (BulkheadFullException e) {
            recordDegradedResponse(service, "bulkhead_full");
            throw e;
        } catch (HttpTimeoutException e) {
            recordDegradedResponse(service, "timeout");
            throw e;
        } catch (Throwable t) {
            if (t instanceof Exception e) throw e;
            throw new RuntimeException(t);
        }
    }

    private ProxyResponse executeWithDeadlineAndRetry(Route route, String method, String query,
                                                     byte[] body, Map<String, String> inboundHeaders,
                                                     Map<String, String> injectedHeaders) throws Exception {
        long startTime = System.currentTimeMillis();
        boolean retryAllowed = isRetryAllowed(method, route.targetUrl(), inboundHeaders);
        int maxAttempts = retryAllowed ? 2 : 1; // Exactly 2 total attempts if retryable

        String url = route.targetUrl() + (query == null || query.isEmpty() ? "" : "?" + query);
        ProxyResponse lastResponse = null;
        Exception lastException = null;

        String service = route.service();
        String methodTag = method != null ? method.toUpperCase() : "UNKNOWN";

        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            long elapsed = System.currentTimeMillis() - startTime;
            long remaining = TOTAL_REQUEST_BUDGET_MS - elapsed;

            if (remaining - SAFETY_MARGIN_MS < MIN_ATTEMPT_TIMEOUT_MS) {
                recordTimeout(service, "deadline_exhausted");
                if (maxAttempts > 1 && attempt > 1) {
                    recordRetryOutcome(service, "exhausted");
                }
                if (lastException != null) throw lastException;
                if (lastResponse != null) return lastResponse;
                throw new HttpTimeoutException("Insufficient remaining request deadline (" + remaining + "ms)");
            }

            if (attempt > 1) {
                Counter.builder("queueguard.resilience.retry.attempts")
                        .description("Downstream retry attempts (excluding initial attempt)")
                        .tag("service", service)
                        .tag("method", methodTag)
                        .register(meterRegistry)
                        .increment();
            }

            long attemptTimeoutMs = Math.min(MAX_ATTEMPT_TIMEOUT_MS, remaining - SAFETY_MARGIN_MS);

            HttpRequest.Builder builder = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofMillis(attemptTimeoutMs));

            for (Map.Entry<String, String> h : inboundHeaders.entrySet()) {
                if (!HOP_BY_HOP.contains(h.getKey().toLowerCase())
                        && !h.getKey().equalsIgnoreCase("traceparent")) {
                    builder.header(h.getKey(), h.getValue());
                }
            }
            injectedHeaders.forEach(builder::header);
            builder.header("X-Request-Deadline-Ms", String.valueOf(remaining));

            HttpRequest.BodyPublisher publisher = (body == null || body.length == 0)
                    ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofByteArray(body);
            builder.method(method, publisher);

            long attemptStartNs = System.nanoTime();
            try {
                HttpResponse<byte[]> res = TraceContextHttpClient.send(
                        http, builder, HttpResponse.BodyHandlers.ofByteArray(),
                        tracer, propagator, service);

                String outcomeTag = res.statusCode() >= 500 ? "http_5xx" : (res.statusCode() >= 400 ? "http_4xx" : "success");
                recordDependencyDuration(service, outcomeTag, System.nanoTime() - attemptStartNs);

                Map<String, String> outHeaders = new HashMap<>();
                res.headers().firstValue("content-type").ifPresent(ct -> outHeaders.put("content-type", ct));
                res.headers().firstValue("retry-after").ifPresent(ra -> outHeaders.put("retry-after", ra));
                ProxyResponse proxyResponse = new ProxyResponse(res.statusCode(),
                        outHeaders.getOrDefault("content-type", "application/json"),
                        res.body(), outHeaders);

                if (res.statusCode() >= 500 && res.statusCode() <= 599) {
                    recordDependencyFailure(service, "http_5xx", retryAllowed);
                }

                // If transient 502/503/504 and retry is allowed on subsequent attempt
                if ((res.statusCode() == 502 || res.statusCode() == 503 || res.statusCode() == 504)
                        && attempt < maxAttempts) {
                    lastResponse = proxyResponse;
                    long backoffMs = calculateBackoff(attempt);
                    long remainingAfterBackoff = TOTAL_REQUEST_BUDGET_MS - (System.currentTimeMillis() - startTime) - backoffMs;
                    if (remainingAfterBackoff - SAFETY_MARGIN_MS >= MIN_ATTEMPT_TIMEOUT_MS) {
                        recordRetryDelay(service, backoffMs);
                        logRetryEvent(service, methodTag, attempt, backoffMs, "http_" + res.statusCode());
                        try {
                            Thread.sleep(backoffMs);
                        } catch (InterruptedException ie) {
                            Thread.currentThread().interrupt();
                            return proxyResponse;
                        }
                        continue;
                    }
                }
                if (attempt > 1 && res.statusCode() < 500) {
                    recordRetryOutcome(service, "success_after_retry");
                } else if (attempt == maxAttempts && maxAttempts > 1 && (res.statusCode() == 502 || res.statusCode() == 503 || res.statusCode() == 504)) {
                    recordRetryOutcome(service, "exhausted");
                    logRetryExhausted(service, methodTag, attempt, "http_" + res.statusCode());
                }
                return proxyResponse;

            } catch (HttpTimeoutException | ConnectException e) {
                boolean isTimeout = e instanceof HttpTimeoutException;
                recordDependencyDuration(service, isTimeout ? "timeout" : "connect_error", System.nanoTime() - attemptStartNs);
                if (isTimeout) {
                    recordTimeout(service, "attempt_timeout");
                    recordDependencyFailure(service, "timeout", retryAllowed);
                    try (var c1 = MDC.putCloseable("component", "api-gateway");
                         var c2 = MDC.putCloseable("operation", "downstream_call");
                         var c3 = MDC.putCloseable("outcome", "timeout");
                         var c4 = MDC.putCloseable("service", service)) {
                        log.warn("Downstream timeout calling {} on attempt {}", service, attempt);
                    }
                } else {
                    recordDependencyFailure(service, "connect_error", retryAllowed);
                }
                lastException = e;
                if (attempt < maxAttempts) {
                    long backoffMs = calculateBackoff(attempt);
                    long remainingAfterBackoff = TOTAL_REQUEST_BUDGET_MS - (System.currentTimeMillis() - startTime) - backoffMs;
                    if (remainingAfterBackoff - SAFETY_MARGIN_MS >= MIN_ATTEMPT_TIMEOUT_MS) {
                        recordRetryDelay(service, backoffMs);
                        logRetryEvent(service, methodTag, attempt, backoffMs, isTimeout ? "timeout" : "connect_error");
                        try {
                            Thread.sleep(backoffMs);
                        } catch (InterruptedException ie) {
                            Thread.currentThread().interrupt();
                            throw e;
                        }
                        continue;
                    }
                }
                if (maxAttempts > 1) {
                    recordRetryOutcome(service, "exhausted");
                    logRetryExhausted(service, methodTag, attempt, isTimeout ? "timeout" : "connect_error");
                }
                throw e;
            } catch (Exception e) {
                recordDependencyDuration(service, "error", System.nanoTime() - attemptStartNs);
                recordDependencyFailure(service, "error", retryAllowed);
                throw e;
            }
        }

        if (lastException != null) throw lastException;
        return lastResponse;
    }

    private boolean isRetryAllowed(String method, String targetUrl, Map<String, String> inboundHeaders) {
        if (method == null) return false;
        String m = method.toUpperCase();
        // Safe read methods are naturally idempotent
        if (m.equals("GET") || m.equals("HEAD") || m.equals("OPTIONS")) {
            return true;
        }
        // Specific mutation: POST to message enqueue ONLY when Idempotency-Key is provided
        if (m.equals("POST") && targetUrl != null && targetUrl.contains("/queues/") && targetUrl.endsWith("/messages")) {
            for (String key : inboundHeaders.keySet()) {
                if ("idempotency-key".equalsIgnoreCase(key)) {
                    String val = inboundHeaders.get(key);
                    return val != null && !val.isBlank();
                }
            }
        }
        // All other POST/PUT/DELETE/PATCH mutations are strictly non-retryable
        return false;
    }

    private long calculateBackoff(int attempt) {
        long baseBackoff = 100L * (1L << (attempt - 1)); // 100ms for attempt 1
        long jitter = random.nextInt(50);
        return baseBackoff + jitter;
    }

    public Map<String, String> breakerStates() {
        Map<String, String> out = new HashMap<>();
        circuitBreakers.forEach((k, v) -> out.put(k, v.getState().name()));
        return out;
    }

    public static class CircuitOpenException extends RuntimeException {
        public CircuitOpenException(String service) {
            super("Circuit open for " + service);
        }
    }

    private void recordDependencyDuration(String service, String outcome, long durationNs) {
        Timer.builder("queueguard.resilience.dependency.duration")
                .description("Downstream dependency call duration")
                .tag("service", service)
                .tag("outcome", outcome)
                .publishPercentileHistogram(true)
                .register(meterRegistry)
                .record(Duration.ofNanos(durationNs));
    }

    private void recordTimeout(String service, String kind) {
        Counter.builder("queueguard.resilience.dependency.timeouts")
                .description("Downstream dependency timeouts")
                .tag("service", service)
                .tag("kind", kind)
                .register(meterRegistry)
                .increment();
    }

    private void recordDependencyFailure(String service, String kind, boolean retryable) {
        Counter.builder("queueguard.resilience.dependency.failures")
                .description("Downstream dependency failures")
                .tag("service", service)
                .tag("kind", kind)
                .tag("retryable", String.valueOf(retryable))
                .register(meterRegistry)
                .increment();
    }

    private void recordRetryOutcome(String service, String outcome) {
        Counter.builder("queueguard.resilience.retry.outcomes")
                .description("Downstream retry outcomes (success_after_retry / exhausted)")
                .tag("service", service)
                .tag("outcome", outcome)
                .register(meterRegistry)
                .increment();
    }

    private void recordRetryDelay(String service, long delayMs) {
        DistributionSummary.builder("queueguard.resilience.retry.delay.ms")
                .description("Scheduled retry backoff delay in milliseconds")
                .tag("service", service)
                .register(meterRegistry)
                .record(delayMs);
    }

    private void recordDegradedResponse(String service, String reason) {
        Counter.builder("queueguard.resilience.degraded.responses")
                .description("Gateway degraded/fallback responses returned to callers")
                .tag("service", service)
                .tag("reason", reason)
                .register(meterRegistry)
                .increment();
    }

    private void logRetryEvent(String service, String method, int attempt, long delayMs, String reason) {
        try (var c1 = MDC.putCloseable("component", "api-gateway");
             var c2 = MDC.putCloseable("operation", "downstream_retry");
             var c3 = MDC.putCloseable("outcome", "retrying");
             var c4 = MDC.putCloseable("service", service);
             var c5 = MDC.putCloseable("reason", reason)) {
            log.info("Retrying {} to {} after attempt {} (backoff={}ms, reason={})", method, service, attempt, delayMs, reason);
        }
    }

    private void logRetryExhausted(String service, String method, int attempts, String reason) {
        try (var c1 = MDC.putCloseable("component", "api-gateway");
             var c2 = MDC.putCloseable("operation", "downstream_retry");
             var c3 = MDC.putCloseable("outcome", "exhausted");
             var c4 = MDC.putCloseable("service", service);
             var c5 = MDC.putCloseable("reason", reason)) {
            log.warn("Retry budget exhausted for {} to {} after {} attempts (reason={})", method, service, attempts, reason);
        }
    }

    private static String trim(String url) {
        return url != null && url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
    }
}
