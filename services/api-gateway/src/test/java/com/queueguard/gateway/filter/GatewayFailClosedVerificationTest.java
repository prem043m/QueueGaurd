package com.queueguard.gateway.filter;

import com.queueguard.gateway.net.AuditBuffer;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.security.KeyPairGenerator;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/**
 * Remaining Test Case E (Gateway Layer): Verifies RateLimitFilter FAIL_CLOSED vs LOCAL_FALLBACK
 * when rate-limit-service is unreachable on critical vs non-critical paths.
 */
class GatewayFailClosedVerificationTest {

    private RateLimitFilter rateLimitFilter;

    @BeforeEach
    void setUp() throws Exception {
        AuditBuffer auditBuffer = mock(AuditBuffer.class);
        Tracer tracer = mock(Tracer.class, RETURNS_DEEP_STUBS);
        Propagator propagator = mock(Propagator.class);
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        rateLimitFilter = new RateLimitFilter(
                "http://127.0.0.1:59995", auditBuffer, 5.0, 10.0, tracer, propagator,
                null, Base64.getEncoder().encodeToString(generator.generateKeyPair().getPrivate().getEncoded())
        );
    }

    @Test
    @DisplayName("E2 (Gateway): Critical organization mutation fails closed with HTTP 503 and degraded headers")
    void criticalOrgMutationFailsClosedAtGateway() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/organizations/org-1/queues");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "10.0.0.5");
        request.setAttribute(RequestContextFilter.ATTR_USER_ID, "user-1");
        request.setAttribute(RequestContextFilter.ATTR_ORG_ID, "org-1");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        rateLimitFilter.doFilter(request, response, chain);

        assertEquals(503, response.getStatus(), "Critical endpoint must return 503 when rate-limit-service is unavailable");
        assertEquals("degraded-fail-closed", response.getHeader("X-RateLimit-Mode"));
        assertEquals("fail-closed", response.getHeader("X-RateLimit-Degraded"));
        assertNull(chain.getRequest(), "Filter chain must NOT proceed when FAIL_CLOSED triggers");
    }

    @Test
    @DisplayName("E2 (Gateway): Critical message enqueue fails closed with HTTP 503")
    void criticalMessageEnqueueFailsClosedAtGateway() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/queues/orders/messages");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "10.0.0.6");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        rateLimitFilter.doFilter(request, response, chain);

        assertEquals(503, response.getStatus());
        assertEquals("degraded-fail-closed", response.getHeader("X-RateLimit-Mode"));
        assertEquals("fail-closed", response.getHeader("X-RateLimit-Degraded"));
        assertNull(chain.getRequest());
    }

    @Test
    @DisplayName("E1 (Gateway): Non-critical GET falls back to local-fallback and allows request")
    void nonCriticalReadUsesLocalFallbackAtGateway() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/queues/orders");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "10.0.0.7");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        rateLimitFilter.doFilter(request, response, chain);

        assertEquals(200, response.getStatus());
        assertEquals("local-fallback", response.getHeader("X-RateLimit-Mode"));
        assertEquals("true", response.getHeader("X-RateLimit-Degraded"));
        assertNotNull(chain.getRequest(), "Filter chain must proceed under LOCAL_FALLBACK");
    }
}
