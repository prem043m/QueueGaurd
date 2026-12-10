package com.queueguard.gateway.observability;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.OutputStreamAppender;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import net.logstash.logback.composite.JsonProviders;
import net.logstash.logback.composite.loggingevent.*;
import net.logstash.logback.encoder.LoggingEventCompositeJsonEncoder;
import org.slf4j.MDC;
import com.queueguard.gateway.filter.RateLimitFilter;
import com.queueguard.gateway.filter.RequestContextFilter;
import com.queueguard.gateway.net.AuditBuffer;
import com.queueguard.gateway.net.ProxyClient;
import com.queueguard.gateway.net.ProxyClient.CircuitOpenException;
import com.queueguard.gateway.net.ProxyClient.Route;
import com.sun.net.httpserver.HttpServer;
import io.github.resilience4j.bulkhead.BulkheadFullException;
import io.micrometer.prometheus.PrometheusConfig;
import io.micrometer.prometheus.PrometheusMeterRegistry;
import io.micrometer.tracing.Span;
import io.micrometer.tracing.TraceContext;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class GatewayObservabilityIntegrationTest {

    private HttpServer server;
    private ExecutorService serverPool;
    private int port;
    private PrometheusMeterRegistry registry;
    private ProxyClient proxyClient;
    private RateLimitFilter rateLimitFilter;
    private Tracer tracer;
    private Propagator propagator;
    private String rateLimitSigningKey;
    private volatile CountDownLatch bulkheadRequestsStarted;

    private final AtomicInteger statusToReturn = new AtomicInteger(200);
    private final AtomicInteger delayMs = new AtomicInteger(0);

    @BeforeEach
    void setUp() throws Exception {
        KeyPairGenerator keyGenerator = KeyPairGenerator.getInstance("RSA");
        keyGenerator.initialize(2048);
        rateLimitSigningKey = Base64.getEncoder().encodeToString(
                keyGenerator.generateKeyPair().getPrivate().getEncoded());
        registry = new PrometheusMeterRegistry(PrometheusConfig.DEFAULT);

        tracer = mock(Tracer.class);
        Span span = mock(Span.class);
        TraceContext ctx = mock(TraceContext.class);
        when(tracer.nextSpan()).thenReturn(span);
        when(span.name(anyString())).thenReturn(span);
        when(span.tag(anyString(), anyString())).thenReturn(span);
        when(span.start()).thenReturn(span);
        when(span.error(any())).thenReturn(span);
        when(span.context()).thenReturn(ctx);
        when(tracer.withSpan(any())).thenReturn(mock(Tracer.SpanInScope.class));
        propagator = mock(Propagator.class);

        serverPool = Executors.newFixedThreadPool(80);
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(serverPool);
        port = server.getAddress().getPort();
        server.createContext("/", exchange -> {
            CountDownLatch requestsStarted = bulkheadRequestsStarted;
            if (requestsStarted != null) {
                requestsStarted.countDown();
            }
            int d = delayMs.get();
            if (d > 0) {
                try {
                    Thread.sleep(d);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return;
                }
            }
            int code = statusToReturn.get();
            byte[] body = ("{\"ok\":" + (code < 400) + "}").getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(code, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        server.start();

        proxyClient = new ProxyClient(
                "http://localhost:8081",
                "http://127.0.0.1:" + port,
                "http://localhost:8083",
                "http://localhost:8084",
                "http://localhost:8085",
                "http://localhost:8086",
                tracer,
                propagator,
                registry
        );
        invokeInit(proxyClient);

        rateLimitFilter = new RateLimitFilter(
                "http://127.0.0.1:59992", mock(AuditBuffer.class), 5.0, 10.0,
                tracer, propagator, registry, rateLimitSigningKey);
    }

    @AfterEach
    void tearDown() {
        if (server != null) server.stop(0);
        if (serverPool != null) serverPool.shutdownNow();
    }

    @Test
    @DisplayName("Resilience metrics, structured MDC logs, and Prometheus scrape output cover retries, CB, bulkhead, timeouts, and degraded mode")
    void verifiesResilienceAndGatewayObservability() throws Exception {
        Logger proxyLogger = (Logger) LoggerFactory.getLogger(ProxyClient.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        proxyLogger.addAppender(appender);

        try {
            // 1. Retries + CircuitBreaker OPEN + fast-fail
            statusToReturn.set(503);
            Route getRoute = proxyClient.resolve("/api/queues/orders");
            for (int i = 0; i < 5; i++) {
                proxyClient.forward(getRoute, "GET", null, null, Map.of(), Map.of());
            }
            assertThrows(CircuitOpenException.class, () ->
                    proxyClient.forward(getRoute, "GET", null, null, Map.of(), Map.of()));

            assertTrue(registry.get("queueguard.resilience.retry.attempts").tag("service", "queue-service").counter().count() >= 5.0);
            assertTrue(registry.get("queueguard.resilience.retry.outcomes").tag("service", "queue-service").tag("outcome", "exhausted").counter().count() >= 5.0);
            assertEquals(1.0, registry.get("queueguard.resilience.circuitbreaker.transitions")
                    .tag("service", "queue-service").tag("from_state", "CLOSED").tag("to_state", "OPEN").counter().count());
            assertEquals(1.0, registry.get("queueguard.resilience.degraded.responses")
                    .tag("service", "queue-service").tag("reason", "circuit_open").counter().count());

            // 2. Timeout metric on auth-service route
            proxyClient = new ProxyClient(
                    "http://127.0.0.1:" + port,
                    "http://127.0.0.1:" + port,
                    "http://localhost:8083",
                    "http://localhost:8084",
                    "http://localhost:8085",
                    "http://localhost:8086",
                    tracer,
                    propagator,
                    registry
            );
            invokeInit(proxyClient);

            statusToReturn.set(200);
            delayMs.set(3000);
            Route authPost = proxyClient.resolve("/api/auth/login");
            assertThrows(HttpTimeoutException.class, () ->
                    proxyClient.forward(authPost, "POST", null, "{}".getBytes(), Map.of(), Map.of()));
            assertTrue(registry.get("queueguard.resilience.dependency.timeouts").tag("service", "auth-service").counter().count() >= 1.0);
            assertTrue(registry.get("queueguard.resilience.degraded.responses").tag("service", "auth-service").tag("reason", "timeout").counter().count() >= 1.0);

            // 3. Bulkhead rejections on queue-service
            delayMs.set(1_800);
            CountDownLatch admittedRequestsStarted = new CountDownLatch(50);
            bulkheadRequestsStarted = admittedRequestsStarted;
            ExecutorService callers = Executors.newFixedThreadPool(80);
            CountDownLatch callersReady = new CountDownLatch(50);
            CountDownLatch startCallers = new CountDownLatch(1);
            List<Future<?>> admittedRequests = new java.util.ArrayList<>();
            List<Future<?>> excessRequests = new java.util.ArrayList<>();
            AtomicInteger bulkheadRejections = new AtomicInteger();
            try {
                for (int i = 0; i < 50; i++) {
                    admittedRequests.add(callers.submit(() -> {
                        callersReady.countDown();
                        startCallers.await();
                        proxyClient.forward(getRoute, "GET", null, null, Map.of(), Map.of());
                        return null;
                    }));
                }
                assertTrue(callersReady.await(5, TimeUnit.SECONDS),
                        "All 50 callers must be ready before starting the contention test");
                startCallers.countDown();
                assertTrue(admittedRequestsStarted.await(10, TimeUnit.SECONDS),
                        "All 50 admitted calls must be executing downstream before testing rejection");

                for (int i = 0; i < 30; i++) {
                    excessRequests.add(callers.submit(() -> {
                        try {
                            proxyClient.forward(getRoute, "GET", null, null, Map.of(), Map.of());
                        } catch (BulkheadFullException expected) {
                            bulkheadRejections.incrementAndGet();
                        } catch (Exception unexpected) {
                            throw new CompletionException(unexpected);
                        }
                        return null;
                    }));
                }
                for (Future<?> request : excessRequests) {
                    request.get(5, TimeUnit.SECONDS);
                }
            } finally {
                startCallers.countDown();
                bulkheadRequestsStarted = null;
                callers.shutdown();
            }
            for (Future<?> request : admittedRequests) {
                request.get(15, TimeUnit.SECONDS);
            }

            assertEquals(30, bulkheadRejections.get(),
                    "All 30 excess calls must be rejected while the 50 admitted calls are held open");
            assertTrue(registry.get("queueguard.resilience.bulkhead.rejections").tag("service", "queue-service").counter().count() >= 30.0);
            assertTrue(registry.get("queueguard.resilience.degraded.responses").tag("service", "queue-service").tag("reason", "bulkhead_full").counter().count() >= 30.0);

            // 4. RateLimitFilter degraded & response metrics
            MockHttpServletRequest failClosedReq = new MockHttpServletRequest("POST", "/api/v1/organizations/org-1/queues");
            failClosedReq.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "10.0.0.1");
            rateLimitFilter.doFilter(failClosedReq, new MockHttpServletResponse(), new MockFilterChain());

            assertEquals(1.0, registry.get("queueguard.gateway.ratelimit.degraded").tag("mode", "fail_closed").counter().count());
            assertEquals(1.0, registry.get("queueguard.gateway.ratelimit.responses").tag("status", "503").tag("decision", "DENIED_RATE_LIMIT_FAIL_CLOSED").counter().count());

            // 5. Verify structured MDC fields were emitted on ProxyClient logs
            boolean hasStructuredRetryOrCbLog = appender.list.stream().anyMatch(ev ->
                    "api-gateway".equals(ev.getMDCPropertyMap().get("component"))
                            && ("circuit_breaker".equals(ev.getMDCPropertyMap().get("operation"))
                                || "downstream_retry".equals(ev.getMDCPropertyMap().get("operation"))));
            assertTrue(hasStructuredRetryOrCbLog, "Structured MDC fields must be emitted on resilience events");

            // 6. Verify Prometheus scrape contains Resilience4j & QueueGuard resilience metrics
            String scrape = registry.scrape();
            assertTrue(scrape.contains("resilience4j_circuitbreaker_state"));
            assertTrue(scrape.contains("resilience4j_circuitbreaker_not_permitted_calls_total"));
            assertTrue(scrape.contains("resilience4j_bulkhead_available_concurrent_calls"));
            assertTrue(scrape.contains("queueguard_resilience_retry_attempts_total"));
            assertTrue(scrape.contains("queueguard_resilience_dependency_duration_seconds_bucket"));
            assertTrue(scrape.contains("queueguard_gateway_ratelimit_degraded_total"));
        } finally {
            proxyLogger.detachAppender(appender);
        }
    }

    @Test
    @DisplayName("HTTP 429 rejection in RateLimitFilter.deny() serializes structured JSON fields via LoggingEventCompositeJsonEncoder without MDC leak")
    void rateLimit429SerializesStructuredJsonAndClearsMdc() throws Exception {
        Logger filterLogger = (Logger) LoggerFactory.getLogger(RateLimitFilter.class);
        LoggerContext loggerContext = filterLogger.getLoggerContext();

        LoggingEventCompositeJsonEncoder encoder = new LoggingEventCompositeJsonEncoder();
        encoder.setContext(loggerContext);
        JsonProviders<ILoggingEvent> providers = new LoggingEventJsonProviders();
        providers.setContext(loggerContext);
        providers.addProvider(new LoggingEventFormattedTimestampJsonProvider());
        providers.addProvider(new LogLevelJsonProvider());
        providers.addProvider(new LoggerNameJsonProvider());
        providers.addProvider(new ThreadNameJsonProvider());
        providers.addProvider(new MessageJsonProvider());
        providers.addProvider(new MdcJsonProvider());
        LoggingEventPatternJsonProvider patternProvider = new LoggingEventPatternJsonProvider();
        patternProvider.setContext(loggerContext);
        patternProvider.setPattern("{\"service.name\":\"api-gateway\"}");
        providers.addProvider(patternProvider);
        encoder.setProviders(providers);
        encoder.start();

        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        OutputStreamAppender<ILoggingEvent> jsonAppender = new OutputStreamAppender<>();
        jsonAppender.setContext(loggerContext);
        jsonAppender.setEncoder(encoder);
        jsonAppender.setOutputStream(baos);
        jsonAppender.start();
        filterLogger.addAppender(jsonAppender);

        RateLimitFilter burst1Filter = new RateLimitFilter(
                "http://127.0.0.1:59992", mock(AuditBuffer.class), 0.001, 1.0,
                mock(Tracer.class, RETURNS_DEEP_STUBS), mock(Propagator.class), registry, rateLimitSigningKey);

        try (var t1 = MDC.putCloseable("traceId", "abc123trace");
             var t2 = MDC.putCloseable("spanId", "def456span");
             var t3 = MDC.putCloseable("correlationId", "corr-789")) {

            // 1st request consumes burst=1 -> allowed
            MockHttpServletRequest req1 = new MockHttpServletRequest("GET", "/api/public/data");
            req1.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "10.99.0.1");
            MockHttpServletResponse res1 = new MockHttpServletResponse();
            burst1Filter.doFilter(req1, res1, new MockFilterChain());
            assertEquals(200, res1.getStatus());

            // 2nd request triggers HTTP 429 via RateLimitFilter.deny()
            MockHttpServletRequest req2 = new MockHttpServletRequest("GET", "/api/public/data");
            req2.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "10.99.0.1");
            MockHttpServletResponse res2 = new MockHttpServletResponse();
            burst1Filter.doFilter(req2, res2, new MockFilterChain());
            assertEquals(429, res2.getStatus());
            assertNotNull(res2.getHeader("Retry-After"));

            // Subsequent unrelated log must NOT inherit scoped 429 MDC fields
            filterLogger.info("Unrelated post-rejection log");
        } finally {
            filterLogger.detachAppender(jsonAppender);
            jsonAppender.stop();
            encoder.stop();
        }

        ObjectMapper mapper = new ObjectMapper();
        String[] lines = baos.toString(StandardCharsets.UTF_8).trim().split("\\R");
        JsonNode json429 = null;
        JsonNode jsonUnrelated = null;
        for (String line : lines) {
            JsonNode node = mapper.readTree(line);
            String msg = node.path("message").asText();
            if (msg.startsWith("429 to ")) {
                json429 = node;
                System.out.println("REPRESENTATIVE_429_JSON: " + line);
            } else if (msg.equals("Unrelated post-rejection log")) {
                jsonUnrelated = node;
            }
        }

        assertNotNull(json429, "Serialized JSON log for HTTP 429 must be present");
        assertEquals("api-gateway", json429.path("component").asText());
        assertEquals("rate_limit_filter", json429.path("operation").asText());
        assertEquals("rejected", json429.path("outcome").asText());
        assertEquals("DENIED_RATE_LIMIT_DEGRADED", json429.path("reason").asText());
        assertEquals("abc123trace", json429.path("traceId").asText());
        assertEquals("def456span", json429.path("spanId").asText());
        assertEquals("corr-789", json429.path("correlationId").asText());

        assertNotNull(jsonUnrelated, "Subsequent unrelated log must be present");
        assertTrue(jsonUnrelated.path("component").isMissingNode(), "component must not leak into subsequent logs");
        assertTrue(jsonUnrelated.path("operation").isMissingNode(), "operation must not leak into subsequent logs");
        assertTrue(jsonUnrelated.path("outcome").isMissingNode(), "outcome must not leak into subsequent logs");
        assertTrue(jsonUnrelated.path("reason").isMissingNode(), "reason must not leak into subsequent logs");
        assertEquals("abc123trace", jsonUnrelated.path("traceId").asText());
    }

    private static void invokeInit(ProxyClient client) throws Exception {
        var m = ProxyClient.class.getDeclaredMethod("init");
        m.setAccessible(true);
        m.invoke(client);
    }
}
