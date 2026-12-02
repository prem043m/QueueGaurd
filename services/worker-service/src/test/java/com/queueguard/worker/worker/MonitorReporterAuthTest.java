package com.queueguard.worker.worker;

import com.queueguard.common.security.ServiceJwtUtil;
import com.sun.net.httpserver.HttpServer;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class MonitorReporterAuthTest {

    private HttpServer server;

    @AfterEach
    void stopServer() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void reportsWorkerMetricsWithMonitorScopedServiceToken() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        KeyPair keys = generator.generateKeyPair();
        AtomicReference<String> authorization = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/monitor/metrics", exchange -> {
            authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            exchange.sendResponseHeaders(204, -1);
            exchange.close();
        });
        server.start();

        WorkerEngine engine = mock(WorkerEngine.class);
        when(engine.stats()).thenReturn(Map.of("processed", 9, "failed", 1, "inFlight", 2));
        MonitorReporter reporter = new MonitorReporter(
                engine,
                "http://127.0.0.1:" + server.getAddress().getPort(),
                Base64.getEncoder().encodeToString(keys.getPrivate().getEncoded()),
                mock(Tracer.class, RETURNS_DEEP_STUBS),
                mock(Propagator.class));

        reporter.report();

        ServiceJwtUtil.VerifiedToken token = ServiceJwtUtil.verify(
                authorization.get().substring("Bearer ".length()),
                keys.getPublic(),
                "queueguard:worker-service",
                "worker-service",
                "queueguard-monitor-service",
                "monitor:metrics:write");
        assertEquals("worker-service", token.text("sub"));
        assertTrue(body.get().contains("\"service\":\"worker-service\""));
        assertTrue(body.get().contains("\"processed\":9"));
    }
}
