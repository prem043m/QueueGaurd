package com.queueguard.monitor.security;

import com.queueguard.common.security.ServiceJwtUtil;
import com.queueguard.monitor.entity.MonitorEntities.MetricSample;
import com.queueguard.monitor.service.MonitorService;
import com.queueguard.monitor.web.MonitorController;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class MonitorServiceAuthFilterTest {

    @Test
    void rejectsUnauthenticatedAndGatewayTokensOnWorkerMetricsWrite() throws Exception {
        KeyPair workerKeys = generateKeys();
        KeyPair gatewayKeys = generateKeys();
        MonitorServiceAuthFilter filter = new MonitorServiceAuthFilter(
                Base64.getEncoder().encodeToString(workerKeys.getPublic().getEncoded()));
        String gatewayToken = ServiceJwtUtil.issue(
                gatewayKeys.getPrivate(),
                "queueguard:api-gateway",
                "api-gateway",
                "queueguard-rate-limit-service",
                "ratelimit:check",
                Map.of());

        assertRejected(filter, null);
        assertRejected(filter, "Bearer " + gatewayToken);
    }

    @Test
    void acceptsOnlySignedWorkerMetricsRequests() throws Exception {
        KeyPair workerKeys = generateKeys();
        MonitorServiceAuthFilter filter = new MonitorServiceAuthFilter(
                Base64.getEncoder().encodeToString(workerKeys.getPublic().getEncoded()));
        String token = ServiceJwtUtil.issue(
                workerKeys.getPrivate(),
                "queueguard:worker-service",
                "worker-service",
                "queueguard-monitor-service",
                "monitor:metrics:write",
                Map.of());
        MockHttpServletRequest request = metricsRequest("Bearer " + token);
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicBoolean chainInvoked = new AtomicBoolean();

        filter.doFilter(request, response, (req, res) -> {
            chainInvoked.set(true);
            assertNotNull(req.getAttribute(MonitorServiceAuthFilter.VERIFIED_TOKEN_ATTRIBUTE));
        });

        assertTrue(chainInvoked.get());
        assertEquals(200, response.getStatus());
    }

    @Test
    void controllerRejectsUnauthenticatedAndForgedWorkerMetricSamples() throws Exception {
        KeyPair workerKeys = generateKeys();
        MonitorController controller = new MonitorController(mock(MonitorService.class));
        MockHttpServletRequest request = metricsRequest(null);
        MetricSample sample = new MetricSample();
        sample.setService("worker-service");

        assertEquals(403, controller.record(sample, request).getStatusCode().value());

        ServiceJwtUtil.VerifiedToken token = ServiceJwtUtil.verify(
                ServiceJwtUtil.issue(
                        workerKeys.getPrivate(),
                        "queueguard:worker-service",
                        "worker-service",
                        "queueguard-monitor-service",
                        "monitor:metrics:write",
                        Map.of()),
                workerKeys.getPublic(),
                "queueguard:worker-service",
                "worker-service",
                "queueguard-monitor-service",
                "monitor:metrics:write");
        request.setAttribute(MonitorServiceAuthFilter.VERIFIED_TOKEN_ATTRIBUTE, token);
        sample.setService("rate-limit-service");

        assertEquals(403, controller.record(sample, request).getStatusCode().value());
    }

    private static void assertRejected(MonitorServiceAuthFilter filter, String authorization) throws Exception {
        MockHttpServletRequest request = metricsRequest(authorization);
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicBoolean chainInvoked = new AtomicBoolean();

        filter.doFilter(request, response, (req, res) -> chainInvoked.set(true));

        assertFalse(chainInvoked.get());
        assertEquals(401, response.getStatus());
    }

    private static MockHttpServletRequest metricsRequest(String authorization) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/monitor/metrics");
        request.setRequestURI("/monitor/metrics");
        if (authorization != null) {
            request.addHeader("Authorization", authorization);
        }
        return request;
    }

    private static KeyPair generateKeys() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        return generator.generateKeyPair();
    }
}
