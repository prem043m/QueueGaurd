package com.queueguard.gateway.filter;

import com.queueguard.common.security.ServiceJwtUtil;
import com.queueguard.gateway.net.AuditBuffer;
import com.queueguard.gateway.net.ProxyClient;
import com.sun.net.httpserver.HttpServer;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class GatewayRateLimitServiceAuthTest {

    private HttpServer server;

    @AfterEach
    void stopServer() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void sendsShortLivedGatewayTokenWithOnlyTrustedIdentityContext() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        KeyPair keys = generator.generateKeyPair();
        AtomicReference<String> authorization = new AtomicReference<>();
        AtomicReference<String> requestBody = new AtomicReference<>();

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/ratelimit/check", exchange -> {
            authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            requestBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] response = """
                    {"data":{"allowed":true,"limitPerSec":10,"remaining":9,"resetSeconds":1,
                    "retryAfterMs":0,"multiplier":1.0,"policyType":"IP"}}
                    """.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();

        RateLimitFilter filter = new RateLimitFilter(
                "http://127.0.0.1:" + server.getAddress().getPort(),
                mock(AuditBuffer.class),
                5.0,
                10.0,
                mock(Tracer.class, RETURNS_DEEP_STUBS),
                mock(Propagator.class),
                null,
                java.util.Base64.getEncoder().encodeToString(keys.getPrivate().getEncoded()));
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/queues/orders");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "192.0.2.10");
        request.setAttribute(RequestContextFilter.ATTR_USER_ID, "user-7");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, new MockFilterChain());

        assertEquals("distributed", response.getHeader("X-RateLimit-Mode"));
        assertTrue(requestBody.get().contains("\"userId\":\"user-7\""));
        assertFalse(requestBody.get().contains("orgId"));
        String bearerToken = authorization.get().substring("Bearer ".length());
        ServiceJwtUtil.VerifiedToken token = ServiceJwtUtil.verify(
                bearerToken, keys.getPublic(), "queueguard:api-gateway", "api-gateway",
                "queueguard-rate-limit-service", "ratelimit:check");
        assertEquals("192.0.2.10", token.text("clientIp"));
        assertEquals("user-7", token.text("userId"));
        assertNull(token.text("orgId"));
    }

    @Test
    void missingGatewaySigningKeyFailsClosed() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(
                "http://127.0.0.1:1",
                mock(AuditBuffer.class),
                5.0,
                10.0,
                mock(Tracer.class, RETURNS_DEEP_STUBS),
                mock(Propagator.class),
                null,
                "");
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/queues/orders");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "192.0.2.10");
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicBoolean chainInvoked = new AtomicBoolean();

        filter.doFilter(request, response, (req, res) -> chainInvoked.set(true));

        assertEquals(503, response.getStatus());
        assertFalse(chainInvoked.get());
    }

    @Test
    void rejectedGatewayServiceCredentialsDoNotUseLocalFallback() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        KeyPair keys = generator.generateKeyPair();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/ratelimit/check", exchange -> {
            exchange.sendResponseHeaders(401, -1);
            exchange.close();
        });
        server.start();

        RateLimitFilter filter = new RateLimitFilter(
                "http://127.0.0.1:" + server.getAddress().getPort(),
                mock(AuditBuffer.class),
                5.0,
                10.0,
                mock(Tracer.class, RETURNS_DEEP_STUBS),
                mock(Propagator.class),
                null,
                Base64.getEncoder().encodeToString(keys.getPrivate().getEncoded()));
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/queues/orders");
        request.setAttribute(RequestContextFilter.ATTR_CLIENT_IP, "192.0.2.10");
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicBoolean chainInvoked = new AtomicBoolean();

        filter.doFilter(request, response, (req, res) -> chainInvoked.set(true));

        assertEquals(503, response.getStatus());
        assertFalse(chainInvoked.get());
    }

    @Test
    void doesNotExposeRateLimitControlApiThroughUserProxyRouting() {
        ProxyClient proxy = new ProxyClient(
                "http://auth", "http://queue", "http://worker", "http://ratelimit",
                "http://monitor", "http://qms",
                mock(Tracer.class), mock(Propagator.class));

        assertNull(proxy.resolve("/api/ratelimit/check"));
        assertNull(proxy.resolve("/api/ratelimit/load"));
        assertEquals("rate-limit-service", proxy.resolve("/api/ratelimit/ban/192.0.2.10").service());
        assertEquals("queue-service", proxy.resolve("/api/queues/orders").service());
    }
}
