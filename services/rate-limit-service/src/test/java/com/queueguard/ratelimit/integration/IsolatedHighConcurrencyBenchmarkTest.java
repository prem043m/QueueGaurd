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
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

/**
 * Remaining Test Case F: High-Concurrency Benchmark against a DEDICATED ISOLATED Redis container.
 * Explicitly scopes measurements to RateLimitService + Redis Lua/TokenBucket evaluation layer.
 */
@Testcontainers
class IsolatedHighConcurrencyBenchmarkTest {

    @Container
    private static final GenericContainer<?> ISOLATED_REDIS =
            new GenericContainer<>(DockerImageName.parse("redis:7-alpine"))
                    .withExposedPorts(6379);

    private static LettuceConnectionFactory connectionFactory;
    private static StringRedisTemplate redisTemplate;
    private static RateLimitService rls;
    private static SimpleMeterRegistry meterRegistry;

    @BeforeAll
    static void setUp() {
        RedisStandaloneConfiguration cfg = new RedisStandaloneConfiguration(
                ISOLATED_REDIS.getHost(), ISOLATED_REDIS.getMappedPort(6379));
        connectionFactory = new LettuceConnectionFactory(cfg);
        connectionFactory.afterPropertiesSet();
        redisTemplate = new StringRedisTemplate(connectionFactory);

        IpBanRepository bans = mock(IpBanRepository.class);
        AdaptiveStateRepository adaptive = mock(AdaptiveStateRepository.class);
        when(bans.findByIp(anyString())).thenReturn(Optional.empty());
        when(adaptive.findById(1L)).thenReturn(Optional.of(new AdaptiveState()));

        RateLimitProperties props = new RateLimitProperties();
        props.getIp().setBurst(100.0);
        props.getIp().setLimitPerSec(50.0);
        props.getUser().setBurst(20.0);
        props.getUser().setLimitPerSec(0.001);
        props.getOrganization().setBurst(50.0);
        props.getOrganization().setLimitPerSec(10.0);

        meterRegistry = new SimpleMeterRegistry();
        RateLimitMetrics metrics = new RateLimitMetrics(meterRegistry);
        rls = new RateLimitService(
                new TokenBucket(redisTemplate, metrics),
                new SlidingWindowCounter(redisTemplate, metrics),
                bans, adaptive, props, new EndpointPolicyMatcher(), metrics);
    }

    @AfterAll
    static void tearDown() {
        if (connectionFactory != null) {
            connectionFactory.destroy();
        }
    }

    private void runLevel(int concurrency, int totalRequests, String tag) throws Exception {
        redisTemplate.getConnectionFactory().getConnection().serverCommands().flushAll();

        ExecutorService executor = Executors.newFixedThreadPool(concurrency);
        CountDownLatch gate = new CountDownLatch(1);
        List<Future<Long>> futures = new ArrayList<>(totalRequests);
        List<Long> latenciesNs = new CopyOnWriteArrayList<>();

        AtomicInteger allowed = new AtomicInteger();
        AtomicInteger rejected = new AtomicInteger();
        AtomicInteger errors = new AtomicInteger();

        for (int i = 0; i < totalRequests; i++) {
            final int idx = i;
            futures.add(executor.submit(() -> {
                gate.await();
                boolean isFlooder = (idx % 2 == 1);
                String userId = isFlooder ? "iso-flooder" : "iso-fresh-" + idx;
                String orgId = isFlooder ? "iso-org-flooder" : "iso-org-" + (idx % 10);
                String ip = isFlooder ? "192.168.1.100" : "10.0." + (idx % 200) + "." + (idx % 250);
                CheckRequest req = new CheckRequest(ip, userId, orgId, "/api/queues/active", "POST", 1L);

                long t0 = System.nanoTime();
                try {
                    CheckDecision d = rls.check(req);
                    long dt = System.nanoTime() - t0;
                    latenciesNs.add(dt);
                    if (d.allowed()) allowed.incrementAndGet();
                    else rejected.incrementAndGet();
                    return dt;
                } catch (Exception e) {
                    errors.incrementAndGet();
                    return System.nanoTime() - t0;
                }
            }));
        }

        long wallStart = System.nanoTime();
        gate.countDown();
        for (Future<Long> f : futures) {
            f.get(30, TimeUnit.SECONDS);
        }
        long wallEnd = System.nanoTime();
        executor.shutdown();

        double wallSec = (wallEnd - wallStart) / 1_000_000_000.0;
        double throughput = totalRequests / wallSec;

        List<Long> sorted = new ArrayList<>(latenciesNs);
        Collections.sort(sorted);
        double avgMs = sorted.stream().mapToDouble(n -> n / 1_000_000.0).average().orElse(0.0);
        double p50Ms = sorted.get((int) (sorted.size() * 0.50)) / 1_000_000.0;
        double p95Ms = sorted.get((int) (sorted.size() * 0.95)) / 1_000_000.0;
        double p99Ms = sorted.get((int) (sorted.size() * 0.99)) / 1_000_000.0;
        double redisErrors = meterRegistry.find("queueguard.ratelimit.redis.errors").counter() != null
                ? meterRegistry.find("queueguard.ratelimit.redis.errors").counter().count() : 0.0;

        System.out.printf("[%s] Concurrency=%2d | Reqs=%d | Wall=%.3fs | Throughput=%.2f req/s | Avg=%.2fms | p50=%.2fms | p95=%.2fms | p99=%.2fms | Allowed=%d | Rejected=%d | Errors=%d | RedisErrors=%.0f%n",
                tag, concurrency, totalRequests, wallSec, throughput, avgMs, p50Ms, p95Ms, p99Ms,
                allowed.get(), rejected.get(), errors.get(), redisErrors);

        assertEquals(0, errors.get());
        assertEquals(0.0, redisErrors);
        assertEquals(totalRequests, allowed.get() + rejected.get());
        assertTrue(allowed.get() > 0 && rejected.get() > 0);
    }

    @Test
    @DisplayName("F: Isolated Redis RateLimitService benchmark across 10, 25, 50 concurrency + repeatability check")
    void isolatedRedisBenchmarkAndRepeatability() throws Exception {
        System.out.println("=== ISOLATED REDIS BENCHMARK (Layer: RateLimitService + Redis Lua/TokenBucket, Redis="
                + ISOLATED_REDIS.getHost() + ":" + ISOLATED_REDIS.getMappedPort(6379) + ") ===");
        runLevel(10, 600, "Run1");
        runLevel(25, 600, "Run1");
        runLevel(50, 600, "Run1");
        runLevel(25, 600, "Run2-Repeatability");
    }
}
