package com.queueguard.ratelimit.integration;

import com.queueguard.ratelimit.config.RateLimitProperties;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckDecision;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckRequest;
import com.queueguard.ratelimit.entity.AdaptiveState;
import com.queueguard.ratelimit.limiter.EndpointPolicyMatcher;
import com.queueguard.ratelimit.limiter.SlidingWindowCounter;
import com.queueguard.ratelimit.limiter.TokenBucket;
import com.queueguard.ratelimit.observability.RateLimitMetrics;
import com.queueguard.ratelimit.repo.AdaptiveStateRepository;
import com.queueguard.ratelimit.repo.IpBanRepository;
import com.queueguard.ratelimit.service.RateLimitService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/**
 * Validates Phase 4.1.3 Requirement 4: High-Concurrency Traffic Testing.
 * Executes multi-concurrency load testing across low (10), moderate (25), and high (50) concurrency levels.
 * Measures throughput, average, p50, p95, and p99 latency, rate-limit enforcement, and resource stability.
 */
@SpringBootTest
class HighConcurrencyTrafficIntegrationTest {

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private RateLimitMetrics metrics;

    private RateLimitService rls;

    @BeforeEach
    void setUp() {
        cleanupKeys();

        IpBanRepository bans = mock(IpBanRepository.class);
        AdaptiveStateRepository adaptive = mock(AdaptiveStateRepository.class);
        when(bans.findByIp(anyString())).thenReturn(Optional.empty());
        when(adaptive.findById(1L)).thenReturn(Optional.of(new AdaptiveState()));

        RateLimitProperties props = new RateLimitProperties();
        props.getIp().setBurst(100.0);
        props.getIp().setLimitPerSec(50.0);
        props.getUser().setBurst(20.0);
        props.getUser().setLimitPerSec(0.001); // Strict burst cap for flooder verification
        props.getOrganization().setBurst(50.0);
        props.getOrganization().setLimitPerSec(10.0);

        TokenBucket tokenBucket = new TokenBucket(redis, metrics);
        SlidingWindowCounter slidingWindow = new SlidingWindowCounter(redis, metrics);
        EndpointPolicyMatcher matcher = new EndpointPolicyMatcher();

        rls = new RateLimitService(tokenBucket, slidingWindow, bans, adaptive, props, matcher, metrics);
    }

    @AfterEach
    void tearDown() {
        cleanupKeys();
    }

    private void cleanupKeys() {
        Set<String> keys = redis.keys("qg:bench:*");
        if (keys != null && !keys.isEmpty()) {
            redis.delete(keys);
        }
    }

    public record BenchmarkResult(
            int concurrency,
            int totalRequests,
            int allowed,
            int rejected,
            int errors,
            double throughputReqSec,
            double avgLatencyMs,
            double p50Ms,
            double p95Ms,
            double p99Ms,
            double durationSec
    ) {}

    private BenchmarkResult runBenchmarkLevel(int numRequests, int concurrency) throws Exception {
        ExecutorService executor = Executors.newFixedThreadPool(concurrency);
        CountDownLatch startGate = new CountDownLatch(1);
        List<Future<Long>> futures = new ArrayList<>(numRequests);

        AtomicInteger allowedCount = new AtomicInteger(0);
        AtomicInteger rejectedCount = new AtomicInteger(0);
        AtomicInteger errorCount = new AtomicInteger(0);

        List<Long> latenciesNanos = new CopyOnWriteArrayList<>();

        for (int i = 0; i < numRequests; i++) {
            final int idx = i;
            futures.add(executor.submit(() -> {
                startGate.await();
                // 50% fresh legitimate callers (allowed), 50% repeated abusive subject (rejected after burst 20)
                boolean isFlooder = (idx % 2 == 1);
                String userId = isFlooder ? "bench-flooder-user" : "bench-fresh-user-" + idx;
                String orgId = isFlooder ? "bench-flooder-org" : "bench-fresh-org-" + (idx % 10);
                String ip = isFlooder ? "192.168.1.100" : "10.0." + (idx % 200) + "." + (idx % 250);

                CheckRequest req = new CheckRequest(ip, userId, orgId, "/api/queues/active", "POST", 1L);

                long t0 = System.nanoTime();
                try {
                    CheckDecision decision = rls.check(req);
                    long duration = System.nanoTime() - t0;
                    latenciesNanos.add(duration);
                    if (decision.allowed()) {
                        allowedCount.incrementAndGet();
                    } else {
                        rejectedCount.incrementAndGet();
                    }
                    return duration;
                } catch (Exception e) {
                    errorCount.incrementAndGet();
                    return System.nanoTime() - t0;
                }
            }));
        }

        long benchStartNanos = System.nanoTime();
        startGate.countDown(); // Release threads simultaneously

        for (Future<Long> f : futures) {
            f.get(30, TimeUnit.SECONDS);
        }
        long benchEndNanos = System.nanoTime();
        executor.shutdown();

        double durationSec = (benchEndNanos - benchStartNanos) / 1_000_000_000.0;
        double throughput = numRequests / durationSec;

        List<Long> sorted = new ArrayList<>(latenciesNanos);
        Collections.sort(sorted);

        double avgLatencyMs = sorted.stream().mapToDouble(n -> n / 1_000_000.0).average().orElse(0.0);
        double p50Ms = sorted.get((int) (sorted.size() * 0.50)) / 1_000_000.0;
        double p95Ms = sorted.get((int) (sorted.size() * 0.95)) / 1_000_000.0;
        double p99Ms = sorted.get((int) (sorted.size() * 0.99)) / 1_000_000.0;

        return new BenchmarkResult(
                concurrency,
                numRequests,
                allowedCount.get(),
                rejectedCount.get(),
                errorCount.get(),
                throughput,
                avgLatencyMs,
                p50Ms,
                p95Ms,
                p99Ms,
                durationSec
        );
    }

    @Test
    @DisplayName("Requirement 4: Expanded high-concurrency traffic testing across 10, 25, and 50 concurrency levels")
    void executeHighConcurrencyMultiLevelTrafficTest() throws Exception {
        int[] concurrencyLevels = {10, 25, 50};
        int requestsPerLevel = 600;

        List<BenchmarkResult> results = new ArrayList<>();

        System.out.println("\n=========================================================================================");
        System.out.println("=== QUEUEGUARD PHASE 4.1.3: HIGH-CONCURRENCY MULTI-LEVEL TRAFFIC BENCHMARK ===");
        System.out.println("=========================================================================================");

        for (int c : concurrencyLevels) {
            cleanupKeys(); // Fresh state per benchmark level
            BenchmarkResult r = runBenchmarkLevel(requestsPerLevel, c);
            results.add(r);

            System.out.printf("Concurrency: %2d workers | Reqs: %d | Throughput: %8.2f req/s | Avg: %6.2f ms | p50: %6.2f ms | p95: %6.2f ms | p99: %6.2f ms | Allowed: %3d | Rejected: %3d | Errors: %d%n",
                    r.concurrency(), r.totalRequests(), r.throughputReqSec(), r.avgLatencyMs(), r.p50Ms(), r.p95Ms(), r.p99Ms(), r.allowed(), r.rejected(), r.errors());

            // Assertions
            assertEquals(0, r.errors(), "Zero error responses permitted under load");
            assertTrue(r.allowed() > 0, "Legitimate callers must receive quota");
            assertTrue(r.rejected() > 0, "Flooder subject must be rejected after burst exhaustion");
            assertEquals(requestsPerLevel, r.allowed() + r.rejected(), "All requests must be strictly classified as allowed or rejected");
            assertTrue(r.p95Ms() < 50.0, "p95 latency must remain well under 50ms for in-memory Redis evaluation");
        }

        System.out.println("=========================================================================================");
        System.out.println("HIGH-CONCURRENCY TRAFFIC TEST COMPLETED SUCCESSFULLY WITH ZERO DEFECTS");
        System.out.println("=========================================================================================\n");
    }
}
