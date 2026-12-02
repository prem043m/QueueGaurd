package com.queueguard.monitor.service;

import com.queueguard.common.security.ServiceJwtUtil;
import com.queueguard.monitor.repo.HealthCheckRepository;
import com.queueguard.monitor.repo.LoadSnapshotRepository;
import com.queueguard.monitor.repo.MetricSampleRepository;
import com.sun.net.httpserver.HttpServer;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Method;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class MonitorRateLimitServiceAuthTest {

    private HttpServer server;

    @AfterEach
    void stopServer() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void sendsScopedMonitorTokenWhenPushingLoadReport() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        KeyPair keys = generator.generateKeyPair();
        AtomicReference<String> authorization = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/ratelimit/load", exchange -> {
            authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
        });
        server.start();

        MonitorService monitor = new MonitorService(
                mock(HealthCheckRepository.class),
                mock(MetricSampleRepository.class),
                mock(LoadSnapshotRepository.class),
                "rate-limit-service=http://127.0.0.1:" + server.getAddress().getPort(),
                "http://127.0.0.1:" + server.getAddress().getPort(),
                "http://queue-service",
                Base64.getEncoder().encodeToString(keys.getPrivate().getEncoded()),
                mock(Tracer.class, RETURNS_DEEP_STUBS),
                mock(Propagator.class));

        Method push = MonitorService.class.getDeclaredMethod(
                "pushLoadToRateLimiter", double.class, long.class, long.class, double.class, long.class);
        push.setAccessible(true);
        push.invoke(monitor, 0.25, 4L, 2L, 0.1, 150L);

        assertTrue(body.get().contains("\"loadScore\":0.2500"));
        ServiceJwtUtil.VerifiedToken token = ServiceJwtUtil.verify(
                authorization.get().substring("Bearer ".length()),
                keys.getPublic(),
                "queueguard:monitor-service",
                "monitor-service",
                "queueguard-rate-limit-service",
                "ratelimit:load");
        assertNull(token.text("clientIp"));
        assertNull(token.text("userId"));
        assertNull(token.text("orgId"));
    }
}
