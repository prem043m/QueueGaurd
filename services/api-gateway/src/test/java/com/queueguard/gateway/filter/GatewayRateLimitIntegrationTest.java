package com.queueguard.gateway.filter;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.queueguard.common.security.JwtUtil;
import com.queueguard.gateway.net.AuditBuffer;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.Map;
import java.security.KeyPairGenerator;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class GatewayRateLimitIntegrationTest {

    private JwtUtil jwtUtil;
    private AuditBuffer auditBuffer;
    private Tracer tracer;
    private Propagator propagator;
    private ObjectMapper mapper;

    private JwtAuthFilter jwtAuthFilter;
    private RateLimitFilter rateLimitFilter;

    @BeforeEach
    void setUp() throws Exception {
        jwtUtil = new JwtUtil("queueguard-dev-secret-change-me-in-prod-01", 3600);
        auditBuffer = mock(AuditBuffer.class);
        tracer = mock(Tracer.class, RETURNS_DEEP_STUBS);
        propagator = mock(Propagator.class);
        mapper = new ObjectMapper();

        jwtAuthFilter = new JwtAuthFilter(jwtUtil, auditBuffer);
        // Point to non-existent port to test fallback behavior and header validation
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        rateLimitFilter = new RateLimitFilter(
                "http://localhost:59999", auditBuffer, 5.0, 10.0, tracer, propagator,
                null, Base64.getEncoder().encodeToString(generator.generateKeyPair().getPrivate().getEncoded())
        );
    }

    @Test
    @DisplayName("Unauthenticated request to protected API returns 401 Unauthorized before rate limiting")
    void unauthenticatedRequestReturns401Immediately() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/organizations/1/queues");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain filterChain = new MockFilterChain();

        // When JwtAuthFilter executes first, it denies with 401
        jwtAuthFilter.doFilter(request, response, filterChain);

        assertEquals(401, response.getStatus());
        assertTrue(response.getContentAsString().contains("Missing bearer token"));
    }

    @Test
    @DisplayName("/v1 tenant request is protected and unauthenticated requests return 401")
    void unauthenticatedV1TenantRequestReturns401() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/v1/organizations/mine");
        MockHttpServletResponse response = new MockHttpServletResponse();

        jwtAuthFilter.doFilter(request, response, new MockFilterChain());

        assertEquals(401, response.getStatus());
        assertTrue(response.getContentAsString().contains("Missing bearer token"));
    }

    @Test
    @DisplayName("Authenticated /v1 tenant request passes JWT authentication")
    void authenticatedV1TenantRequestPassesJwtFilter() throws Exception {
        String token = jwtUtil.issue("tenant@queueguard.com", Map.of("uid", "101", "orgId", "org-42"));
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/v1/organizations/mine");
        request.addHeader("Authorization", "Bearer " + token);
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain dummyChain = (req, res) -> {
            assertEquals("101", req.getAttribute(RequestContextFilter.ATTR_USER_ID));
            ((HttpServletResponse) res).setStatus(200);
        };

        jwtAuthFilter.doFilter(request, response, dummyChain);

        assertEquals(200, response.getStatus());
    }

    @Test
    @DisplayName("Authenticated request passes JwtAuthFilter and populates trusted user ID attribute")
    void authenticatedRequestPopulatesTrustedUserId() throws Exception {
        String token = jwtUtil.issue("test@queueguard.com", Map.of("uid", "101", "orgId", "org-42"));

        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/organizations/org-42/queues");
        request.addHeader("Authorization", "Bearer " + token);
        MockHttpServletResponse response = new MockHttpServletResponse();

        FilterChain dummyChain = (req, res) -> {
            assertEquals("101", req.getAttribute(RequestContextFilter.ATTR_USER_ID));
            assertEquals("org-42", req.getAttribute(RequestContextFilter.ATTR_ORG_ID));
            ((HttpServletResponse) res).setStatus(200);
        };

        jwtAuthFilter.doFilter(request, response, dummyChain);
        assertEquals(200, response.getStatus());
    }

    @Test
    @DisplayName("When rate-limit-service is unavailable, fallback bucket sets mode to local-fallback")
    void fallbackLimiterSetsHeaderAndAllowsTraffic() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/public/status");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "127.0.0.1");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain filterChain = new MockFilterChain();

        rateLimitFilter.doFilter(request, response, filterChain);

        assertEquals("local-fallback", response.getHeader("X-RateLimit-Mode"));
        assertEquals("true", response.getHeader("X-RateLimit-Degraded"));
        assertNotNull(response.getHeader("X-RateLimit-Limit"));
        assertNotNull(response.getHeader("X-RateLimit-Remaining"));
    }

    @Test
    @DisplayName("Cross-tenant path attempt protects target organization from quota depletion")
    void crossTenantPathAccessDoesNotChargeTargetOrg() throws Exception {
        java.lang.reflect.Method resolveMethod = RateLimitFilter.class
                .getDeclaredMethod("resolveOrgId", jakarta.servlet.http.HttpServletRequest.class, String.class);
        resolveMethod.setAccessible(true);

        // 1. User from org-1 calls org-2's endpoint: target org-2 must NOT be returned/charged!
        MockHttpServletRequest crossReq = new MockHttpServletRequest("GET", "/api/v1/organizations/org-2/queues");
        crossReq.setAttribute(RequestContextFilter.ATTR_ORG_ID, "org-1");
        String crossResolved = (String) resolveMethod.invoke(rateLimitFilter, crossReq, "user-101");
        assertNull(crossResolved, "Target org-2 must NOT be resolved for a user belonging to org-1");

        // 2. User from org-1 calls org-1's endpoint: verified member correctly charges org-1
        MockHttpServletRequest matchReq = new MockHttpServletRequest("GET", "/api/v1/organizations/org-1/queues");
        matchReq.setAttribute(RequestContextFilter.ATTR_ORG_ID, "org-1");
        String matchResolved = (String) resolveMethod.invoke(rateLimitFilter, matchReq, "user-101");
        assertEquals("org-1", matchResolved, "Verified organization member must resolve trusted org ID");

        // 3. Unauthenticated caller calling org-1's endpoint: must NOT charge org-1
        MockHttpServletRequest unauthReq = new MockHttpServletRequest("GET", "/api/v1/organizations/org-1/queues");
        String unauthResolved = (String) resolveMethod.invoke(rateLimitFilter, unauthReq, null);
        assertNull(unauthResolved, "Unauthenticated request must never resolve or charge org quota");
    }

    @Test
    @DisplayName("Fallback limiter returns 429 with Retry-After when local burst capacity is exhausted")
    void fallbackLimiterEnforcesLocalLimitWhenExhausted() throws Exception {
        String ip = "192.168.10.99";

        // Fallback burst is 10. Send 12 requests.
        MockHttpServletResponse lastResponse = null;
        for (int i = 0; i < 12; i++) {
            MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/public/data");
            request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, ip);
            lastResponse = new MockHttpServletResponse();
            rateLimitFilter.doFilter(request, lastResponse, new MockFilterChain());
        }

        assertNotNull(lastResponse);
        assertEquals(429, lastResponse.getStatus(), "11th and 12th requests must be rejected with 429");
        assertNotNull(lastResponse.getHeader("Retry-After"), "Retry-After header must be set");
        assertTrue(lastResponse.getContentAsString().contains("Rate limit exceeded"));
    }

    @Test
    @DisplayName("Downstream service enforces 403 Forbidden on cross-organization access and halts processing")
    void crossOrgAccessDeniedWith403Downstream() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/organizations/org-2/queues");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "192.168.1.50");
        request.setAttribute(RequestContextFilter.ATTR_USER_ID, "user-101");
        request.setAttribute(RequestContextFilter.ATTR_ORG_ID, "org-1");
        MockHttpServletResponse response = new MockHttpServletResponse();

        // Downstream chain simulating QMS tenant authorization check
        FilterChain downstreamQmsChain = (req, res) -> {
            String pathOrg = "org-2";
            String userOrg = (String) req.getAttribute(RequestContextFilter.ATTR_ORG_ID);
            if (!pathOrg.equals(userOrg)) {
                HttpServletResponse httpRes = (HttpServletResponse) res;
                httpRes.setStatus(403);
                httpRes.setContentType("application/json");
                httpRes.getWriter().write("{\"success\":false,\"message\":\"Active organization membership required\"}");
                return; // halt downstream business processing
            }
            ((HttpServletResponse) res).setStatus(200);
        };

        rateLimitFilter.doFilter(request, response, downstreamQmsChain);

        assertEquals(403, response.getStatus(), "Cross-tenant request must receive HTTP 403 Forbidden");
        assertTrue(response.getContentAsString().contains("Active organization membership required"));
    }
}
