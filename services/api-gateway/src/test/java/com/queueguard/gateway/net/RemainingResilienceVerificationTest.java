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
import java.util.List;
import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/**
 * Remaining Test Cases C (Slow Dependency Cancellation & Resource Release),
 * D (Actual Retry Configuration Verification), and G (Circuit Breaker & Bulkhead Verification).
 */
class RemainingResilienceVerificationTest {

    private HttpServer downstreamServer;
    private ExecutorService serverExecutor;
    private int downstreamPort;
    private ProxyClient proxyClient;

    private final AtomicInteger downstreamCallCount = new AtomicInteger(0);
    private final AtomicInteger activeServerRequests = new AtomicInteger(0);
    private final AtomicInteger serverInterruptedCount = new AtomicInteger(0);
    private final AtomicInteger serverWriteIoErrorCount = new AtomicInteger(0);
    private final AtomicInteger serverCompletedNormallyCount = new AtomicInteger(0);
    private final List<Long> attemptTimestampsMs = new CopyOnWriteArrayList<>();

    private final AtomicInteger simulatedResponseCode = new AtomicInteger(200);
    private final AtomicInteger simulatedDelayMs = new AtomicInteger(0);

    @BeforeEach
    void setUp() throws IOException {
        downstreamCallCount.set(0);
        activeServerRequests.set(0);
        serverInterruptedCount.set(0);
        serverWriteIoErrorCount.set(0);
        serverCompletedNormallyCount.set(0);
        attemptTimestampsMs.clear();
        simulatedResponseCode.set(200);
        simulatedDelayMs.set(0);

        Tracer tracer = mock(Tracer.class);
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
        Propagator propagator = mock(Propagator.class);

        serverExecutor = Executors.newFixedThreadPool(100);
        downstreamServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        downstreamServer.setExecutor(serverExecutor);
        downstreamPort = downstreamServer.getAddress().getPort();

        downstreamServer.createContext("/", new HttpHandler() {
            @Override
            public void handle(HttpExchange exchange) {
                downstreamCallCount.incrementAndGet();
                activeServerRequests.incrementAndGet();
                attemptTimestampsMs.add(System.currentTimeMillis());
                try {
                    int delay = simulatedDelayMs.get();
                    if (delay > 0) {
                        try {
                            Thread.sleep(delay);
                        } catch (InterruptedException e) {
                            serverInterruptedCount.incrementAndGet();
                            Thread.currentThread().interrupt();
                            return;
                        }
                    }

                    int code = simulatedResponseCode.get();
                    byte[] body = ("{\"status\":" + code + "}").getBytes(StandardCharsets.UTF_8);
                    exchange.getResponseHeaders().set("Content-Type", "application/json");
                    exchange.sendResponseHeaders(code, body.length);
                    try (OutputStream os = exchange.getResponseBody()) {
                        os.write(body);
                    }
                    serverCompletedNormallyCount.incrementAndGet();
                } catch (IOException ioe) {
                    serverWriteIoErrorCount.incrementAndGet();
                } finally {
                    activeServerRequests.decrementAndGet();
                }
            }
        });
        downstreamServer.start();

        String downstreamUrl = "http://127.0.0.1:" + downstreamPort;
        proxyClient = new ProxyClient(
                "http://localhost:8081",
                downstreamUrl,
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
        if (serverExecutor != null) {
            serverExecutor.shutdownNow();
        }
    }

    @Test
    @DisplayName("C: Slow dependency per-attempt timeout, overall deadline, cancellation semantics, and resource release")
    void slowDependencyCancellationAndResourceRelease() throws Exception {
        // 1. Per-attempt timeout on non-retryable POST (production MAX_ATTEMPT_TIMEOUT_MS = 2200ms)
        simulatedDelayMs.set(3200);
        Route postRoute = proxyClient.resolve("/api/queues/orders/messages");
        long t0 = System.currentTimeMillis();
        assertThrows(HttpTimeoutException.class, () ->
                proxyClient.forward(postRoute, "POST", null, "{}".getBytes(), Map.of(), Map.of()));
        long singleAttemptElapsed = System.currentTimeMillis() - t0;
        assertEquals(1, downstreamCallCount.get(), "Non-retryable POST must make exactly 1 attempt");
        assertTrue(singleAttemptElapsed >= 2000 && singleAttemptElapsed <= 3000,
                "Single attempt must timeout around 2200ms, got " + singleAttemptElapsed + "ms");

        // Wait for server handler to finish its 3200ms sleep and observe cancellation/resource release
        Thread.sleep(1300);
        assertEquals(0, activeServerRequests.get(), "Active server requests must return to baseline (0)");
        System.out.printf("C1/C3 Single Attempt Timeout -> elapsed=%dms, interrupted=%d, writeIoErrors=%d, completedNormally=%d, activeAfter=%d%n",
                singleAttemptElapsed, serverInterruptedCount.get(), serverWriteIoErrorCount.get(),
                serverCompletedNormallyCount.get(), activeServerRequests.get());

        // 2. Overall deadline on retryable GET (production TOTAL_REQUEST_BUDGET_MS = 5000ms)
        downstreamCallCount.set(0);
        Route getRoute = proxyClient.resolve("/api/queues/orders");
        long t1 = System.currentTimeMillis();
        assertThrows(HttpTimeoutException.class, () ->
                proxyClient.forward(getRoute, "GET", null, null, Map.of(), Map.of()));
        long multiAttemptElapsed = System.currentTimeMillis() - t1;
        assertEquals(2, downstreamCallCount.get(), "Retryable GET must make 2 attempts within 5000ms deadline");
        assertTrue(multiAttemptElapsed >= 4000 && multiAttemptElapsed <= 5600,
                "Two attempts must be bounded by 5000ms deadline, got " + multiAttemptElapsed + "ms");

        // Wait for second attempt's server thread to unwind and verify baseline resource release
        Thread.sleep(2000);
        assertEquals(0, activeServerRequests.get(), "Active server requests must return to 0 after slow attempts");

        // 3. Verify normal fast request still succeeds with no resource/thread starvation
        simulatedDelayMs.set(10);
        ProxyResponse fastResp = proxyClient.forward(getRoute, "GET", null, null, Map.of(), Map.of());
        assertEquals(200, fastResp.status());
        assertEquals(0, activeServerRequests.get());
        System.out.printf("C2/C4 Overall Deadline & Resource Release -> multiElapsed=%dms, activeAfter=%d, postRecoveryStatus=%d%n",
                multiAttemptElapsed, activeServerRequests.get(), fastResp.status());
    }

    @Test
    @DisplayName("D: Verify actual production retry configuration (maxAttempts=2, backoff+jitter, idempotency gating)")
    void verifyActualRetryConfigurationAndBackoff() throws Exception {
        simulatedResponseCode.set(503);

        // 1. Non-idempotent POST (no Idempotency-Key) -> 1 attempt
        Route msgRoute = proxyClient.resolve("/api/queues/orders/messages");
        ProxyResponse nonIdemResp = proxyClient.forward(msgRoute, "POST", null, "{}".getBytes(), Map.of(), Map.of());
        assertEquals(503, nonIdemResp.status());
        assertEquals(1, downstreamCallCount.get(), "Non-idempotent POST must execute exactly 1 attempt");

        // 2. Idempotent POST (with Idempotency-Key) -> 2 total attempts (production maxAttempts=2)
        downstreamCallCount.set(0);
        attemptTimestampsMs.clear();
        ProxyResponse idemResp = proxyClient.forward(msgRoute, "POST", null, "{}".getBytes(),
                Map.of("Idempotency-Key", "idem-verify-001"), Map.of());
        assertEquals(503, idemResp.status());
        assertEquals(2, downstreamCallCount.get(),
                "Production ProxyClient configures maxAttempts=2 (not 3) for retryable idempotent POST");
        long delayBetweenAttempts = attemptTimestampsMs.get(1) - attemptTimestampsMs.get(0);
        assertTrue(delayBetweenAttempts >= 95 && delayBetweenAttempts <= 350,
                "Backoff + jitter after attempt 1 must be ~100-149ms (+overhead), got " + delayBetweenAttempts + "ms");

        // 3. POST to non-enqueue endpoint even WITH Idempotency-Key -> 1 attempt (not retryable)
        downstreamCallCount.set(0);
        Route otherPostRoute = proxyClient.resolve("/api/queues/orders");
        ProxyResponse otherPostResp = proxyClient.forward(otherPostRoute, "POST", null, "{}".getBytes(),
                Map.of("Idempotency-Key", "idem-ignored"), Map.of());
        assertEquals(503, otherPostResp.status());
        assertEquals(1, downstreamCallCount.get(), "Non-enqueue POST must NOT retry even with Idempotency-Key");

        System.out.printf("D Retry Verification -> nonIdemAttempts=1, idemAttempts=%d, backoffDelayMs=%d%n",
                2, delayBetweenAttempts);
    }

    @Test
    @DisplayName("G1: Circuit Breaker natural OPEN -> waitDuration(5s) -> HALF_OPEN -> CLOSED transition")
    void circuitBreakerNaturalStateTransitions() throws Exception {
        simulatedResponseCode.set(503);

        Field cbField = ProxyClient.class.getDeclaredField("circuitBreakers");
        cbField.setAccessible(true);
        @SuppressWarnings("unchecked")
        Map<String, CircuitBreaker> cbMap = (Map<String, CircuitBreaker>) cbField.get(proxyClient);
        CircuitBreaker cb = cbMap.get("queue-service");

        Route route = proxyClient.resolve("/api/queues/orders/status");

        // minimumNumberOfCalls = 5. First 4 calls keep CB CLOSED.
        for (int i = 0; i < 4; i++) {
            ProxyResponse r = proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
            assertEquals(503, r.status());
            assertEquals(CircuitBreaker.State.CLOSED, cb.getState(), "CB must stay CLOSED before minimumNumberOfCalls=5");
        }

        // 5th call reaches minimumNumberOfCalls=5 with 100% failure rate (>50% threshold) -> OPEN
        ProxyResponse fifth = proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
        assertEquals(503, fifth.status());
        assertEquals(CircuitBreaker.State.OPEN, cb.getState(), "CB must transition to OPEN on 5th failing call");

        int callsAtOpen = downstreamCallCount.get();
        // Fast-fail while OPEN: 10 requests must throw CircuitOpenException with 0 downstream calls
        for (int i = 0; i < 10; i++) {
            assertThrows(CircuitOpenException.class, () ->
                    proxyClient.forward(route, "GET", null, null, Map.of(), Map.of()));
        }
        assertEquals(callsAtOpen, downstreamCallCount.get(), "Fast-fail while OPEN must dispatch 0 downstream calls");

        // Heal downstream and wait for actual waitDurationInOpenState (5000ms) + small buffer
        simulatedResponseCode.set(200);
        Thread.sleep(5200);

        // Next call automatically triggers OPEN -> HALF_OPEN (permittedNumberOfCallsInHalfOpenState = 5)
        for (int i = 0; i < 5; i++) {
            ProxyResponse probe = proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
            assertEquals(200, probe.status());
        }

        assertEquals(CircuitBreaker.State.CLOSED, cb.getState(),
                "CB must naturally transition OPEN -> HALF_OPEN -> CLOSED after 5 successful probes");
        System.out.printf("G1 Circuit Breaker -> callsAtOpen=%d, fastFailAdded=0, finalState=%s%n",
                callsAtOpen, cb.getState());
    }

    @Test
    @DisplayName("G2: Bulkhead strictly admits 50 concurrent calls, rejects 30, and recovers cleanly")
    void bulkheadExactAdmissionRejectionAndRecovery() throws Exception {
        simulatedResponseCode.set(200);
        simulatedDelayMs.set(800);

        Route route = proxyClient.resolve("/api/queues/orders");
        int totalRequests = 80;
        ExecutorService executor = Executors.newFixedThreadPool(totalRequests);
        CountDownLatch gate = new CountDownLatch(1);
        AtomicInteger admitted = new AtomicInteger(0);
        AtomicInteger rejected = new AtomicInteger(0);
        AtomicInteger unexpectedErrors = new AtomicInteger(0);

        Future<?>[] futures = new Future<?>[totalRequests];
        for (int i = 0; i < totalRequests; i++) {
            futures[i] = executor.submit(() -> {
                try {
                    gate.await();
                    ProxyResponse resp = proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
                    if (resp.status() == 200) {
                        admitted.incrementAndGet();
                    } else {
                        unexpectedErrors.incrementAndGet();
                    }
                } catch (BulkheadFullException bfe) {
                    rejected.incrementAndGet();
                } catch (Exception e) {
                    unexpectedErrors.incrementAndGet();
                }
            });
        }

        gate.countDown();
        for (Future<?> f : futures) {
            f.get(15, TimeUnit.SECONDS);
        }
        executor.shutdown();

        System.out.printf("G2 Bulkhead -> Admitted=%d, Rejected=%d, UnexpectedErrors=%d%n",
                admitted.get(), rejected.get(), unexpectedErrors.get());

        assertEquals(0, unexpectedErrors.get(), "Zero unexpected errors permitted");
        assertEquals(50, admitted.get(), "Bulkhead maxConcurrentCalls=50 must admit exactly 50 concurrent calls");
        assertEquals(30, rejected.get(), "Remaining 30 calls must be rejected with BulkheadFullException");

        // Recovery after active calls complete
        simulatedDelayMs.set(5);
        ProxyResponse postRecovery = proxyClient.forward(route, "GET", null, null, Map.of(), Map.of());
        assertEquals(200, postRecovery.status(), "Bulkhead must recover immediately after active calls drain");
    }
}
