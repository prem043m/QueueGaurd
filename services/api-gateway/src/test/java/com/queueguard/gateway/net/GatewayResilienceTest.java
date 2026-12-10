package com.queueguard.gateway.net;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.queueguard.common.security.JwtUtil;
import com.queueguard.gateway.filter.RateLimitFilter;
import com.queueguard.gateway.filter.RequestContextFilter;
import com.queueguard.gateway.net.ProxyClient.CircuitOpenException;
import com.queueguard.gateway.net.ProxyClient.ProxyResponse;
import com.queueguard.gateway.net.ProxyClient.Route;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.lang.reflect.Field;
import java.security.KeyPairGenerator;
import java.util.Base64;
import java.util.concurrent.TimeUnit;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class GatewayResilienceTest {

    private AuditBuffer auditBuffer;
    private Tracer tracer;
    private Propagator propagator;
    private ObjectMapper mapper;

    private RateLimitFilter rateLimitFilter;
    private ProxyClient proxyClient;

    @BeforeEach
    void setUp() throws Exception {
        auditBuffer = mock(AuditBuffer.class);
        tracer = mock(Tracer.class, RETURNS_DEEP_STUBS);
        propagator = mock(Propagator.class);
        mapper = new ObjectMapper();

        // Point rate-limit-service URL to a dead port to simulate RLS unavailability
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        rateLimitFilter = new RateLimitFilter(
                "http://127.0.0.1:59999",
                auditBuffer,
                5.0,
                10.0,
                tracer,
                propagator,
                null,
                Base64.getEncoder().encodeToString(generator.generateKeyPair().getPrivate().getEncoded())
        );

        proxyClient = new ProxyClient(
                "http://localhost:8081",
                "http://localhost:8082",
                "http://localhost:8083",
                "http://localhost:8084",
                "http://localhost:8085",
                "http://localhost:8086",
                tracer,
                propagator
        );
        proxyClient.init();
    }

    @Test
    @DisplayName("When RLS is down, critical auth endpoint fails closed with HTTP 503")
    void authEndpointFailsClosedWhenRlsDown() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/auth/login");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "10.0.0.1");
        MockHttpServletResponse response = new MockHttpServletResponse();

        rateLimitFilter.doFilter(request, response, new MockFilterChain());

        assertEquals(503, response.getStatus(), "Auth POST must fail closed with 503");
        assertEquals("degraded-fail-closed", response.getHeader("X-RateLimit-Mode"));
        assertEquals("fail-closed", response.getHeader("X-RateLimit-Degraded"));
        assertTrue(response.getContentAsString().contains("Rate limit subsystem unavailable for critical endpoint"));
    }

    @Test
    @DisplayName("When RLS is down, organization queue creation fails closed with HTTP 503")
    void orgQueueCreationFailsClosedWhenRlsDown() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/organizations/org-1/queues");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "10.0.0.2");
        request.setAttribute(RequestContextFilter.ATTR_ORG_ID, "org-1");
        request.setAttribute(RequestContextFilter.ATTR_USER_ID, "user-admin");
        MockHttpServletResponse response = new MockHttpServletResponse();

        rateLimitFilter.doFilter(request, response, new MockFilterChain());

        assertEquals(503, response.getStatus(), "Queue mutation POST must fail closed with 503");
        assertEquals("degraded-fail-closed", response.getHeader("X-RateLimit-Mode"));
        assertEquals("fail-closed", response.getHeader("X-RateLimit-Degraded"));
    }

    @Test
    @DisplayName("When RLS is down, message enqueue fails closed with HTTP 503")
    void messageEnqueueFailsClosedWhenRlsDown() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/queues/orders/messages");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "10.0.0.3");
        MockHttpServletResponse response = new MockHttpServletResponse();

        rateLimitFilter.doFilter(request, response, new MockFilterChain());

        assertEquals(503, response.getStatus(), "Message enqueue POST must fail closed with 503");
        assertEquals("degraded-fail-closed", response.getHeader("X-RateLimit-Mode"));
    }

    @Test
    @DisplayName("When RLS is down, safe GET endpoint uses local fallback and permits traffic")
    void safeReadEndpointUsesLocalFallback() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/queues");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "10.0.0.4");
        MockHttpServletResponse response = new MockHttpServletResponse();

        rateLimitFilter.doFilter(request, response, new MockFilterChain());

        assertEquals(200, response.getStatus());
        assertEquals("local-fallback", response.getHeader("X-RateLimit-Mode"));
        assertEquals("true", response.getHeader("X-RateLimit-Degraded"));
    }

    @Test
    @DisplayName("CircuitBreaker records HTTP 500-504 as failures and ignores 4xx / 429")
    void circuitBreakerClassificationIgnores4xxAndRecords5xx() throws Exception {
        Field cbField = ProxyClient.class.getDeclaredField("circuitBreakers");
        cbField.setAccessible(true);
        @SuppressWarnings("unchecked")
        Map<String, CircuitBreaker> cbMap = (Map<String, CircuitBreaker>) cbField.get(proxyClient);
        CircuitBreaker cb = cbMap.get("queue-service");

        // 1. Record 20 responses of 429 (Too Many Requests) -> Circuit must remain CLOSED
        for (int i = 0; i < 20; i++) {
            cb.onResult(10, TimeUnit.MILLISECONDS, new ProxyResponse(429, "application/json", new byte[0], Map.of()));
        }
        assertEquals(CircuitBreaker.State.CLOSED, cb.getState(),
                "Client 429 responses must NEVER count as failures or open the circuit");

        // 2. Record 20 responses of 400 (Bad Request) -> Circuit must remain CLOSED
        for (int i = 0; i < 20; i++) {
            cb.onResult(10, TimeUnit.MILLISECONDS, new ProxyResponse(400, "application/json", new byte[0], Map.of()));
        }
        assertEquals(CircuitBreaker.State.CLOSED, cb.getState(),
                "Client 400 responses must NEVER count as failures or open the circuit");

        // 3. Record 20 responses of 503 (Service Unavailable) -> Circuit must transition to OPEN
        for (int i = 0; i < 20; i++) {
            cb.onResult(10, TimeUnit.MILLISECONDS, new ProxyResponse(503, "application/json", new byte[0], Map.of()));
        }
        assertEquals(CircuitBreaker.State.OPEN, cb.getState(),
                "Upstream 503 responses must count as failures and open the circuit");

        // 4. Verify ProxyClient reports breaker state correctly
        Map<String, String> states = proxyClient.breakerStates();
        assertEquals("OPEN", states.get("queue-service"));
    }

    @Test
    @DisplayName("Idempotency verification: POST /messages is only retryable when Idempotency-Key header is present")
    void retryEligibilityEnforcesIdempotencyRules() throws Exception {
        java.lang.reflect.Method retryMethod = ProxyClient.class
                .getDeclaredMethod("isRetryAllowed", String.class, String.class, Map.class);
        retryMethod.setAccessible(true);

        String messageUrl = "http://localhost:8082/queues/interviews/messages";

        // GET is always retryable
        boolean getRetry = (boolean) retryMethod.invoke(proxyClient, "GET", messageUrl, Map.of());
        assertTrue(getRetry, "GET must be retryable");

        // POST without Idempotency-Key must NOT be retryable
        boolean postWithoutKey = (boolean) retryMethod.invoke(proxyClient, "POST", messageUrl, Map.of());
        assertFalse(postWithoutKey, "POST without Idempotency-Key must NOT be retryable");

        // POST with empty Idempotency-Key must NOT be retryable
        boolean postWithEmptyKey = (boolean) retryMethod.invoke(proxyClient, "POST", messageUrl, Map.of("idempotency-key", "   "));
        assertFalse(postWithEmptyKey, "POST with empty Idempotency-Key must NOT be retryable");

        // POST with valid Idempotency-Key IS retryable
        boolean postWithKey = (boolean) retryMethod.invoke(proxyClient, "POST", messageUrl, Map.of("Idempotency-Key", "msg-uuid-1234"));
        assertTrue(postWithKey, "POST with valid Idempotency-Key must be retryable");

        // Non-idempotent mutation (QMS or Auth) must NEVER be retryable even with a key
        boolean qmsPost = (boolean) retryMethod.invoke(proxyClient, "POST", "http://localhost:8086/v1/organizations/org-1/queues", Map.of("Idempotency-Key", "key-1"));
        assertFalse(qmsPost, "QMS queue mutations must NEVER be retried");

        boolean authPost = (boolean) retryMethod.invoke(proxyClient, "POST", "http://localhost:8081/auth/login", Map.of("Idempotency-Key", "key-1"));
        assertFalse(authPost, "Auth requests must NEVER be retried");
    }
}
