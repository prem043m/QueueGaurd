package com.queueguard.gateway.net;

import com.queueguard.gateway.net.ProxyClient.CircuitOpenException;
import com.queueguard.gateway.net.ProxyClient.ProxyResponse;
import com.queueguard.gateway.net.ProxyClient.Route;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;
import io.github.resilience4j.bulkhead.BulkheadFullException;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.net.InetSocketAddress;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/**
 * Validates Phase 4.1.3 Requirement 3 (Slow Dependency Simulation),
 * Requirement 6 (Recovery Testing), and Requirement 7 (Retry-Storm and Cascading-Failure Testing)
 * using an isolated, controllable downstream HTTP test server.
 */
class DownstreamResilienceIntegrationTest {

    private HttpServer downstreamServer;
    private int downstreamPort;
    private ProxyClient proxyClient;
    private Tracer tracer;
    private Propagator propagator;

    private final AtomicInteger downstreamCallCount = new AtomicInteger(0);
    private final AtomicInteger simulatedResponseCode = new AtomicInteger(200);
    private final AtomicInteger simulatedDelayMs = new AtomicInteger(0);
    private final AtomicBoolean closeConnectionImmediately = new AtomicBoolean(false);

    @BeforeEach
    void setUp() throws IOException {
        downstreamCallCount.set(0);
        simulatedResponseCode.set(200);
        simulatedDelayMs.set(0);
        closeConnectionImmediately.set(false);

        tracer = mock(Tracer.class);
        io.micrometer.tracing.Span mockSpan = mock(io.micrometer.tracing.Span.class);
        io.micrometer.tracing.TraceContext mockContext = mock(io.micrometer.tracing.TraceContext.class);
        when(tracer.nextSpan()).thenReturn(mockSpan);
        when(mockSpan.name(anyString())).thenReturn(mockSpan);
        when(mockSpan.tag(anyString(), anyString())).thenReturn(mockSpan);
        when(mockSpan.start()).thenReturn(mockSpan);
        when(mockSpan.error(any())).thenReturn(mockSpan);
        when(mockSpan.context()).thenReturn(mockContext);
        Tracer.SpanInScope mockInScope = mock(Tracer.SpanInScope.class);
        when(tracer.withSpan(any())).thenReturn(mockInScope);

        propagator = mock(Propagator.class);

        // Bind downstream test server to ephemeral port with concurrent thread pool executor
        downstreamServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        downstreamServer.setExecutor(Executors.newFixedThreadPool(100));
        downstreamPort = downstreamServer.getAddress().getPort();

        downstreamServer.createContext("/", new HttpHandler() {
            @Override
            public void handle(HttpExchange exchange) throws IOException {
                downstreamCallCount.incrementAndGet();

                if (closeConnectionImmediately.get()) {
                    exchange.close();
                    return;
                }

                int delay = simulatedDelayMs.get();
                if (delay > 0) {
                    try {
                        Thread.sleep(delay);
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        return;
                    }
                }

                int code = simulatedResponseCode.get();
                byte[] body = ("{\"status\":" + code + ",\"call\":" + downstreamCallCount.get() + "}").getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(code, body.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(body);
                }
            }
        });
        downstreamServer.start();

        // Point queue-service route to the controllable downstream test server
        String downstreamUrl = "http://127.0.0.1:" + downstreamPort;
        proxyClient = new ProxyClient(
                "http://localhost:8081",
                downstreamUrl, // queue-service -> our downstream test server
                "http://localhost:8083",
                "http://localhost:8084",
                "http://localhost:8085",
                "http://localhost:8086",
                tracer,
                propagator
        );
        proxyClient.init();
    }

    @AfterEach
    void tearDown() {
        if (downstreamServer != null) {
            downstreamServer.stop(0);
        }
    }

    @Test
    @DisplayName("Requirement 3.1 & 3.2: Fast downstream responds within deadline and completes successfully")
    void fastDownstreamCompletesWithinBudget() throws Exception {
        simulatedResponseCode.set(200);
        simulatedDelayMs.set(20);

        Route route = proxyClient.resolve("/api/queues/orders");
        ProxyResponse resp = proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());

        assertEquals(200, resp.status());
        assertEquals(1, downstreamCallCount.get());
    }

    @Test
    @DisplayName("Requirement 3.3: Slow downstream exceeding attempt timeout triggers timeout and bounded retry")
    void slowDownstreamTimesOutAndIsBoundedByDeadline() throws Exception {
        // Downstream takes 3500ms > 2200ms MAX_ATTEMPT_TIMEOUT_MS.
        // For GET, ProxyClient retries. With a 5000ms overall deadline, attempt 1 times out,
        // attempt 2 remaining deadline is bounded, timing out before runaway execution.
        simulatedResponseCode.set(200);
        simulatedDelayMs.set(3500);

        long start = System.currentTimeMillis();
        Route route = proxyClient.resolve("/api/queues/orders");
        try {
            proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
            fail("Expected IOException or HttpTimeoutException");
        } catch (IOException e) {
            // Expected transport-level timeout (HttpTimeoutException extends IOException)
        }

        long elapsed = System.currentTimeMillis() - start;

        // Must respect overall deadline (~5000ms) within reasonable tolerance
        assertTrue(elapsed >= 2000, "Must have waited at least 1 attempt timeout of 2200ms");
        assertTrue(elapsed <= 6500, "Must not exceed overall deadline by more than 1500ms (elapsed: " + elapsed + "ms)");
        // Downstream attempts must be strictly bounded (at most 2 attempts within 5s deadline)
        assertTrue(downstreamCallCount.get() <= 2, "Downstream calls must be bounded by remaining deadline");
    }

    @Test
    @DisplayName("Requirement 3.4 & 3.5: Non-idempotent POST is never retried even when downstream fails")
    void nonIdempotentPostNeverRetriesOnDownstreamFailure() throws Exception {
        simulatedResponseCode.set(503);

        Route route = proxyClient.resolve("/api/queues/orders/messages");
        ProxyResponse resp = proxyClient.forward(route, "POST", null, "{}".getBytes(), Map.of(), Map.of());

        assertEquals(503, resp.status());
        // Crucial invariant: exactly 1 downstream attempt, zero retries!
        assertEquals(1, downstreamCallCount.get(), "Non-idempotent POST without Idempotency-Key must NEVER be retried");
    }

    @Test
    @DisplayName("Requirement 3.5: POST with Idempotency-Key is eligible for retry on 503")
    void idempotentPostIsRetriedOn503() throws Exception {
        simulatedResponseCode.set(503);

        Route route = proxyClient.resolve("/api/queues/orders/messages");
        Map<String, String> headers = Map.of("Idempotency-Key", "idem-uuid-999");
        ProxyResponse resp = proxyClient.forward(route, "POST", null, "{}".getBytes(), headers, Map.of());

        assertEquals(503, resp.status());
        // Should retry up to maxAttempts (3)
        assertTrue(downstreamCallCount.get() >= 2, "Idempotent POST must be retried on 503");
        assertTrue(downstreamCallCount.get() <= 3, "Total attempts must never exceed maxAttempts=3");
    }

    @Test
    @DisplayName("Requirement 7.1 & 7.2: Circuit Breaker opens on sustained failures, bounding downstream calls and preventing retry storm")
    void circuitBreakerPreventsCascadingFailureAndRetryStorm() throws Exception {
        simulatedResponseCode.set(503);

        // Get circuit breaker instance for queue-service
        Field cbField = ProxyClient.class.getDeclaredField("circuitBreakers");
        cbField.setAccessible(true);
        @SuppressWarnings("unchecked")
        Map<String, CircuitBreaker> cbMap = (Map<String, CircuitBreaker>) cbField.get(proxyClient);
        CircuitBreaker cb = cbMap.get("queue-service");

        Route route = proxyClient.resolve("/api/queues/orders/status");
        int burstSize = 25;
        int successfulRejectionsAtGateway = 0;

        for (int i = 0; i < burstSize; i++) {
            try {
                ProxyResponse resp = proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
                assertEquals(503, resp.status());
            } catch (CircuitOpenException e) {
                successfulRejectionsAtGateway++;
            }
        }

        // Verify Circuit Breaker transitioned to OPEN
        assertEquals(CircuitBreaker.State.OPEN, cb.getState(), "Circuit Breaker must be OPEN after sustained 503s");

        // Verify that downstream calls were stopped from runaway multiplication:
        // Without circuit breaker, 25 requests * 3 retries = 75 downstream calls!
        // With circuit breaker, the circuit opens after sliding window threshold, cutting off downstream calls!
        assertTrue(downstreamCallCount.get() < 75,
                "Downstream calls (" + downstreamCallCount.get() + ") must be significantly less than naive 75 attempts");
        assertTrue(successfulRejectionsAtGateway > 0,
                "Gateway must have rejected requests directly via CircuitOpenException without touching downstream");

        int callsBeforeProbe = downstreamCallCount.get();

        // Any further incoming requests while OPEN must generate ZERO downstream calls
        for (int i = 0; i < 10; i++) {
            try {
                proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
                fail("Expected CircuitOpenException");
            } catch (CircuitOpenException e) {
                // Expected immediate local rejection!
            }
        }
        assertEquals(callsBeforeProbe, downstreamCallCount.get(),
                "While OPEN, exactly 0 additional calls must reach the downstream service!");
    }

    @Test
    @DisplayName("Requirement 6.1: Recovery testing - Circuit Breaker recovers from OPEN to HALF_OPEN to CLOSED when downstream heals")
    void circuitBreakerRecoversWhenDownstreamHeals() throws Exception {
        simulatedResponseCode.set(503);

        Field cbField = ProxyClient.class.getDeclaredField("circuitBreakers");
        cbField.setAccessible(true);
        @SuppressWarnings("unchecked")
        Map<String, CircuitBreaker> cbMap = (Map<String, CircuitBreaker>) cbField.get(proxyClient);
        CircuitBreaker cb = cbMap.get("queue-service");

        Route route = proxyClient.resolve("/api/queues/orders/status");

        // Force circuit to OPEN with failures
        for (int i = 0; i < 20; i++) {
            try {
                proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
            } catch (CircuitOpenException ignored) {
            }
        }
        assertEquals(CircuitBreaker.State.OPEN, cb.getState());

        // Heal downstream dependency
        simulatedResponseCode.set(200);

        // Transition from OPEN to HALF_OPEN (simulating waitDurationInOpenState elapsed)
        cb.transitionToHalfOpenState();
        assertEquals(CircuitBreaker.State.HALF_OPEN, cb.getState());

        // Send successful probe requests in HALF_OPEN state (permittedNumberOfCallsInHalfOpenState = 5)
        for (int i = 0; i < 5; i++) {
            ProxyResponse resp = proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
            assertEquals(200, resp.status());
        }

        // Circuit Breaker must have cleanly recovered to CLOSED
        assertEquals(CircuitBreaker.State.CLOSED, cb.getState(),
                "Circuit Breaker must fully recover to CLOSED once downstream is healthy");

        // Normal traffic succeeds
        ProxyResponse normalResp = proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
        assertEquals(200, normalResp.status());
    }

    @Test
    @DisplayName("Requirement 7.3: Bulkhead rejects requests when concurrent capacity is saturated")
    void bulkheadCapsConcurrentDownstreamInvocations() throws Exception {
        // Bulkhead is configured for maxConcurrentCalls=50, maxWaitDuration=200ms
        // Simulate slow downstream (800ms) so requests hold bulkhead permits while queued calls timeout after 200ms
        simulatedResponseCode.set(200);
        simulatedDelayMs.set(800);

        Route route = proxyClient.resolve("/api/queues/orders");

        int totalConcurrentRequests = 80;
        ExecutorService executor = Executors.newFixedThreadPool(totalConcurrentRequests);
        CountDownLatch startLatch = new CountDownLatch(1);
        AtomicInteger bulkheadRejections = new AtomicInteger(0);
        AtomicInteger successfulResponses = new AtomicInteger(0);

        Future<?>[] futures = new Future<?>[totalConcurrentRequests];
        for (int i = 0; i < totalConcurrentRequests; i++) {
            futures[i] = executor.submit(() -> {
                try {
                    startLatch.await();
                    ProxyResponse resp = proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
                    if (resp.status() == 200) {
                        successfulResponses.incrementAndGet();
                    }
                } catch (BulkheadFullException e) {
                    bulkheadRejections.incrementAndGet();
                } catch (Exception e) {
                    // other failure
                }
            });
        }

        startLatch.countDown();
        for (Future<?> f : futures) {
            f.get(15, TimeUnit.SECONDS);
        }
        executor.shutdown();

        assertTrue(successfulResponses.get() > 0, "Bulkhead must allow requests within concurrent limit");
        assertTrue(bulkheadRejections.get() > 0,
                "Requests exceeding bulkhead concurrency (50) and wait timeout must be rejected with BulkheadFullException. Got: " + bulkheadRejections.get());
        assertTrue(downstreamCallCount.get() <= totalConcurrentRequests,
                "Downstream call count must not exceed total requests");
    }
}
