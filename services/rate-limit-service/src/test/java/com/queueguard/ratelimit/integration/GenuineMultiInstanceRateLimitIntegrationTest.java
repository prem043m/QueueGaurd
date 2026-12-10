package com.queueguard.ratelimit.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.queueguard.common.security.ServiceJwtUtil;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.ServerSocket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

@Testcontainers
class GenuineMultiInstanceRateLimitIntegrationTest {

    private static final KeyPair GATEWAY_KEYS = createKeyPair();
    private static final KeyPair MONITOR_KEYS = createKeyPair();

    @Container
    private static final GenericContainer<?> REDIS =
            new GenericContainer<>(DockerImageName.parse("redis:7-alpine"))
                    .withExposedPorts(6379);

    @Container
    private static final PostgreSQLContainer<?> POSTGRES =
            new PostgreSQLContainer<>("postgres:16-alpine");

    private static Process processA;
    private static Process processB;
    private static int portA;
    private static int portB;
    private static String redisEndpoint;

    private static final HttpClient HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .build();

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private static KeyPair createKeyPair() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            return generator.generateKeyPair();
        } catch (Exception e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    private static String encodePublicKey(KeyPair pair) {
        return Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
    }

    private static String gatewayCheckToken(String ip, String userId, String orgId) {
        Map<String, Object> claims = new LinkedHashMap<>();
        claims.put("clientIp", ip);
        if (userId != null) claims.put("userId", userId);
        if (orgId != null) claims.put("orgId", orgId);

        return ServiceJwtUtil.issue(
                GATEWAY_KEYS.getPrivate(),
                "queueguard:api-gateway",
                "api-gateway",
                "queueguard-rate-limit-service",
                "ratelimit:check",
                claims);
    }

    @BeforeAll
    static void startInstances() throws Exception {
        portA = findFreePort();
        portB = findFreePort();

        if (portA == portB) {
            throw new IllegalStateException("Could not allocate distinct ports");
        }

        redisEndpoint = REDIS.getHost() + ":" + REDIS.getMappedPort(6379);

        processA = startRateLimitProcess("instance-A", portA);
        processB = startRateLimitProcess("instance-B", portB);

        waitForHealthy(portA, "instance-A");
        waitForHealthy(portB, "instance-B");

        System.out.printf(
                "Genuine Multi-Instance Setup: Instance A PID=%d port=%d | Instance B PID=%d port=%d | Shared Redis=%s%n",
                processA.pid(), portA, processB.pid(), portB, redisEndpoint);
    }

    @AfterAll
    static void stopInstances() {
        if (processA != null) {
            processA.destroyForcibly();
        }
        if (processB != null) {
            processB.destroyForcibly();
        }
    }

    private static int findFreePort() throws IOException {
        try (ServerSocket socket = new ServerSocket(0)) {
            return socket.getLocalPort();
        }
    }

    private static Process startRateLimitProcess(String name, int port) throws IOException {
        String javaBin = ProcessHandle.current().info().command().orElse("java");
        String classpath = System.getProperty("java.class.path");

        List<String> cmd = List.of(
                javaBin,
                "-Xmx384m",
                "-cp", classpath,
                "com.queueguard.ratelimit.RateLimitApplication",
                "--server.port=" + port,
                "--spring.data.redis.host=" + REDIS.getHost(),
                "--spring.data.redis.port=" + REDIS.getMappedPort(6379),
                "--spring.datasource.url=" + POSTGRES.getJdbcUrl(),
                "--spring.datasource.username=" + POSTGRES.getUsername(),
                "--spring.datasource.password=" + POSTGRES.getPassword(),
                "--spring.datasource.driver-class-name=org.postgresql.Driver",
                "--spring.jpa.database-platform=org.hibernate.dialect.PostgreSQLDialect",
                "--spring.jpa.hibernate.ddl-auto=update",
                "--queueguard.ratelimit.service-auth.gateway-public-key=" + encodePublicKey(GATEWAY_KEYS),
                "--queueguard.ratelimit.service-auth.monitor-public-key=" + encodePublicKey(MONITOR_KEYS),
                "--queueguard.ratelimit.ip.burst=100",
                "--queueguard.ratelimit.ip.limit-per-sec=50",
                "--queueguard.ratelimit.user.burst=10",
                "--queueguard.ratelimit.user.limit-per-sec=0.001",
                "--queueguard.ratelimit.organization.burst=12",
                "--queueguard.ratelimit.organization.limit-per-sec=0.001",
                "--management.endpoints.web.exposure.include=health",
                "--otel.sdk.disabled=true"
        );

        ProcessBuilder processBuilder = new ProcessBuilder(cmd);
        processBuilder.redirectErrorStream(true);

        Process process = processBuilder.start();

        Thread logDrainer = new Thread(() -> {
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(process.getInputStream()))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    if (line.contains("Started RateLimitApplication")
                            || line.contains("ERROR")) {
                        System.out.println(
                                "[" + name + " pid=" + process.pid() + "] " + line);
                    }
                }
            } catch (IOException ignored) {
                // Process output stream closed during shutdown.
            }
        });

        logDrainer.setDaemon(true);
        logDrainer.start();

        return process;
    }

    private static void waitForHealthy(int port, String name) throws Exception {
        long deadline = System.currentTimeMillis() + 60_000;

        while (System.currentTimeMillis() < deadline) {
            if (name.equals("instance-A") && processA != null && !processA.isAlive()) {
                fail("Instance A process exited before becoming healthy");
            }
            if (name.equals("instance-B") && processB != null && !processB.isAlive()) {
                fail("Instance B process exited before becoming healthy");
            }

            try {
                HttpRequest request = HttpRequest.newBuilder()
                        .uri(URI.create("http://127.0.0.1:" + port + "/actuator/health"))
                        .timeout(Duration.ofSeconds(2))
                        .GET()
                        .build();

                HttpResponse<String> response =
                        HTTP.send(request, HttpResponse.BodyHandlers.ofString());

                if (response.statusCode() == 200 && response.body().contains("\"UP\"")) {
                    System.out.println(
                            "[" + name + "] Health check UP on port + " + port
                                    + ": " + response.body());
                    return;
                }
            } catch (Exception ignored) {
                // Application may still be starting.
            }

            Thread.sleep(500);
        }

        fail(name + " on port " + port + " failed to become healthy within 60s");
    }

    private JsonNode postCheck(
            int port,
            String ip,
            String userId,
            String orgId,
            String path,
            String method) throws Exception {

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("ip", ip);
        if (userId != null) body.put("userId", userId);
        if (orgId != null) body.put("orgId", orgId);
        body.put("path", path);
        body.put("method", method);
        body.put("cost", 1);

        String requestBody = MAPPER.writeValueAsString(body);
        String token = gatewayCheckToken(ip, userId, orgId);

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create("http://127.0.0.1:" + port + "/ratelimit/check"))
                .timeout(Duration.ofSeconds(5))
                .header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + token)
                .POST(HttpRequest.BodyPublishers.ofString(requestBody))
                .build();

        HttpResponse<String> response =
                HTTP.send(request, HttpResponse.BodyHandlers.ofString());

        assertEquals(
                200,
                response.statusCode(),
                "Expected HTTP 200 from /ratelimit/check, got "
                        + response.statusCode() + ": " + response.body());

        return MAPPER.readTree(response.body()).path("data");
    }

    @Test
    @DisplayName("User quota is enforced across two independent OS processes")
    void alternatingUserRequestsAcrossTwoProcesses() throws Exception {
        assertNotEquals(processA.pid(), processB.pid(),
                "Must be two distinct OS processes");
        assertNotEquals(portA, portB,
                "Must bind two distinct ports");

        String userId = "genuine-multi-user-" + System.nanoTime();

        int allowedA = 0;
        int allowedB = 0;
        int rejectedA = 0;
        int rejectedB = 0;

        for (int i = 0; i < 20; i++) {
            boolean useA = (i % 2 == 0);
            int targetPort = useA ? portA : portB;

            JsonNode data = postCheck(
                    targetPort,
                    "10.20.0." + i,
                    userId,
                    null,
                    "/api/test",
                    "GET");

            boolean allowed = data.path("allowed").asBoolean();

            if (allowed) {
                if (useA) allowedA++;
                else allowedB++;
            } else {
                if (useA) rejectedA++;
                else rejectedB++;

                assertEquals("USER", data.path("policyType").asText());
            }
        }

        System.out.printf(
                "User Quota Test -> Instance A (PID=%d): allowed=%d, rejected=%d | "
                        + "Instance B (PID=%d): allowed=%d, rejected=%d | Combined allowed=%d%n",
                processA.pid(), allowedA, rejectedA,
                processB.pid(), allowedB, rejectedB,
                allowedA + allowedB);

        assertEquals(5, allowedA, "Instance A must allow 5 requests");
        assertEquals(5, allowedB, "Instance B must allow 5 requests");
        assertEquals(10, allowedA + allowedB,
                "Combined allowed requests must equal user quota of 10");
        assertEquals(10, rejectedA + rejectedB,
                "Combined rejected requests must equal 10");
    }

    @Test
    @DisplayName("Organization quota is enforced under concurrent requests across two processes")
    void concurrentOrgRequestsAcrossTwoProcesses() throws Exception {
        String orgId = "genuine-multi-org-" + System.nanoTime();

        int totalRequests = 40;
        ExecutorService pool = Executors.newFixedThreadPool(20);
        CountDownLatch gate = new CountDownLatch(1);

        AtomicInteger allowedA = new AtomicInteger();
        AtomicInteger allowedB = new AtomicInteger();
        AtomicInteger rejectedA = new AtomicInteger();
        AtomicInteger rejectedB = new AtomicInteger();

        List<Future<?>> futures = new ArrayList<>();

        try {
            for (int i = 0; i < totalRequests; i++) {
                final int idx = i;

                futures.add(pool.submit(() -> {
                    gate.await();

                    boolean useA = (idx % 2 == 0);
                    int targetPort = useA ? portA : portB;

                    JsonNode data = postCheck(
                            targetPort,
                            "10.30.0." + (idx % 20),
                            "concurrent-user-" + idx,
                            orgId,
                            "/api/v1/organizations/" + orgId + "/queues",
                            "POST");

                    if (data.path("allowed").asBoolean()) {
                        if (useA) allowedA.incrementAndGet();
                        else allowedB.incrementAndGet();
                    } else {
                        if (useA) rejectedA.incrementAndGet();
                        else rejectedB.incrementAndGet();
                    }

                    return null;
                }));
            }

            gate.countDown();

            for (Future<?> future : futures) {
                future.get();
            }
        } finally {
            pool.shutdownNow();
        }

        int totalAllowed = allowedA.get() + allowedB.get();
        int totalRejected = rejectedA.get() + rejectedB.get();

        System.out.printf(
                "Org Concurrent Test -> Instance A (PID=%d): allowed=%d, rejected=%d | "
                        + "Instance B (PID=%d): allowed=%d, rejected=%d | "
                        + "Combined allowed=%d, rejected=%d%n",
                processA.pid(), allowedA.get(), rejectedA.get(),
                processB.pid(), allowedB.get(), rejectedB.get(),
                totalAllowed, totalRejected);

        assertEquals(12, totalAllowed,
                "Combined allowed across both OS processes must equal org quota of 12");
        assertEquals(28, totalRejected,
                "Combined rejected across both OS processes must equal 28");
    }
}
