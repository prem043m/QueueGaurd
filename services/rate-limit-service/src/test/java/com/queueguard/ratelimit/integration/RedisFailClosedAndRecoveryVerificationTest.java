package com.queueguard.ratelimit.integration;

import com.queueguard.ratelimit.config.RateLimitProperties;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckDecision;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckRequest;
import com.queueguard.ratelimit.entity.AdaptiveState;
import com.queueguard.ratelimit.exception.RedisUnavailableException;
import com.queueguard.ratelimit.limiter.EndpointPolicyMatcher;
import com.queueguard.ratelimit.limiter.SlidingWindowCounter;
import com.queueguard.ratelimit.limiter.TokenBucket;
import com.queueguard.ratelimit.observability.RateLimitMetrics;
import com.queueguard.ratelimit.repo.AdaptiveStateRepository;
import com.queueguard.ratelimit.repo.IpBanRepository;
import com.queueguard.ratelimit.service.RateLimitService;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.utility.DockerImageName;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

/**
 * Verifies all 4 algorithm/policy combinations under Redis unavailability:
 * 1. TOKEN_BUCKET + FAIL_OPEN
 * 2. TOKEN_BUCKET + FAIL_CLOSED
 * 3. SLIDING_WINDOW + FAIL_OPEN
 * 4. SLIDING_WINDOW + FAIL_CLOSED
 * Plus E3: Redis recovery & non-persistent restart semantics.
 */
class RedisFailClosedAndRecoveryVerificationTest {

    private RateLimitService buildService(StringRedisTemplate redisTemplate, RateLimitMetrics metrics, String algorithm) {
        IpBanRepository bans = mock(IpBanRepository.class);
        AdaptiveStateRepository adaptive = mock(AdaptiveStateRepository.class);
        when(bans.findByIp(anyString())).thenReturn(Optional.empty());
        when(adaptive.findById(1L)).thenReturn(Optional.of(new AdaptiveState()));

        RateLimitProperties props = new RateLimitProperties();
        props.setDefaultAlgorithm(algorithm);
        props.getIp().setBurst(10.0);
        props.getIp().setLimitPerSec(5.0);
        props.getUser().setBurst(5.0);
        props.getUser().setLimitPerSec(0.001);

        TokenBucket bucket = new TokenBucket(redisTemplate, metrics);
        SlidingWindowCounter sliding = new SlidingWindowCounter(redisTemplate, metrics);
        return new RateLimitService(bucket, sliding, bans, adaptive, props, new EndpointPolicyMatcher(), metrics);
    }

    @Test
    @DisplayName("1. Token Bucket + FAIL_OPEN: non-critical read degrades to LOCAL_DEGRADED and records error metric")
    void tokenBucketFailOpen() {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        RateLimitMetrics metrics = new RateLimitMetrics(registry);

        RedisStandaloneConfiguration deadCfg = new RedisStandaloneConfiguration("127.0.0.1", 59997);
        LettuceConnectionFactory deadFactory = new LettuceConnectionFactory(deadCfg);
        deadFactory.afterPropertiesSet();
        try {
            RateLimitService rls = buildService(new StringRedisTemplate(deadFactory), metrics, "TOKEN_BUCKET");
            CheckRequest readReq = new CheckRequest("10.1.1.1", "user-tb-fo", null, "/api/queues/orders", "GET", 1L);

            CheckDecision decision = rls.check(readReq);
            double errorCount = registry.get("queueguard.ratelimit.redis.errors").counter().count();

            System.out.printf("[TOKEN_BUCKET + FAIL_OPEN] allowed=%s, policy=%s, remaining=%.1f, redisErrors=%.1f%n",
                    decision.allowed(), decision.policyType(), decision.remaining(), errorCount);

            assertTrue(decision.allowed());
            assertEquals("LOCAL_DEGRADED", decision.policyType());
            assertTrue(errorCount >= 1.0);
        } finally {
            deadFactory.destroy();
        }
    }

    @Test
    @DisplayName("2. Token Bucket + FAIL_CLOSED: critical endpoint rejects with RedisUnavailableException")
    void tokenBucketFailClosed() {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        RateLimitMetrics metrics = new RateLimitMetrics(registry);

        RedisStandaloneConfiguration deadCfg = new RedisStandaloneConfiguration("127.0.0.1", 59996);
        LettuceConnectionFactory deadFactory = new LettuceConnectionFactory(deadCfg);
        deadFactory.afterPropertiesSet();
        try {
            RateLimitService rls = buildService(new StringRedisTemplate(deadFactory), metrics, "TOKEN_BUCKET");
            CheckRequest criticalReq = new CheckRequest("10.1.1.2", "user-tb-fc", "org-tb",
                    "/api/v1/organizations/org-tb/queues", "POST", 1L);

            assertTrue(RateLimitService.isCriticalEndpoint(criticalReq.method(), criticalReq.path()));
            RedisUnavailableException ex = assertThrows(RedisUnavailableException.class, () -> rls.check(criticalReq));
            double errorCount = registry.get("queueguard.ratelimit.redis.errors").counter().count();
            assertTrue(errorCount >= 1.0);
            System.out.printf("[TOKEN_BUCKET + FAIL_CLOSED] rejected with %s, redisErrors=%.1f%n",
                    ex.getClass().getSimpleName(), errorCount);
        } finally {
            deadFactory.destroy();
        }
    }

    @Test
    @DisplayName("3. Sliding Window + FAIL_OPEN: non-critical read degrades to LOCAL_DEGRADED and records error metric")
    void slidingWindowFailOpen() {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        RateLimitMetrics metrics = new RateLimitMetrics(registry);

        RedisStandaloneConfiguration deadCfg = new RedisStandaloneConfiguration("127.0.0.1", 59995);
        LettuceConnectionFactory deadFactory = new LettuceConnectionFactory(deadCfg);
        deadFactory.afterPropertiesSet();
        try {
            RateLimitService rls = buildService(new StringRedisTemplate(deadFactory), metrics, "SLIDING_WINDOW");
            CheckRequest readReq = new CheckRequest("10.1.1.3", "user-sw-fo", null, "/api/queues/orders", "GET", 1L);

            CheckDecision decision = rls.check(readReq);
            double errorCount = registry.get("queueguard.ratelimit.redis.errors").counter().count();

            System.out.printf("[SLIDING_WINDOW + FAIL_OPEN] allowed=%s, policy=%s, remaining=%.1f, redisErrors=%.1f%n",
                    decision.allowed(), decision.policyType(), decision.remaining(), errorCount);

            assertTrue(decision.allowed());
            assertEquals("LOCAL_DEGRADED", decision.policyType());
            assertTrue(errorCount >= 1.0);
        } finally {
            deadFactory.destroy();
        }
    }

    @Test
    @DisplayName("4. Sliding Window + FAIL_CLOSED: critical endpoint rejects with RedisUnavailableException")
    void slidingWindowFailClosed() {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        RateLimitMetrics metrics = new RateLimitMetrics(registry);

        RedisStandaloneConfiguration deadCfg = new RedisStandaloneConfiguration("127.0.0.1", 59994);
        LettuceConnectionFactory deadFactory = new LettuceConnectionFactory(deadCfg);
        deadFactory.afterPropertiesSet();
        try {
            RateLimitService rls = buildService(new StringRedisTemplate(deadFactory), metrics, "SLIDING_WINDOW");
            CheckRequest criticalReq = new CheckRequest("10.1.1.4", "user-sw-fc", "org-sw",
                    "/api/queues/orders/messages", "POST", 1L);

            assertTrue(RateLimitService.isCriticalEndpoint(criticalReq.method(), criticalReq.path()));
            RedisUnavailableException ex = assertThrows(RedisUnavailableException.class, () -> rls.check(criticalReq));
            double errorCount = registry.get("queueguard.ratelimit.redis.errors").counter().count();
            assertTrue(errorCount >= 1.0);
            System.out.printf("[SLIDING_WINDOW + FAIL_CLOSED] rejected with %s, redisErrors=%.1f%n",
                    ex.getClass().getSimpleName(), errorCount);
        } finally {
            deadFactory.destroy();
        }
    }

    @Test
    @DisplayName("E3: Reconnection after non-persistent Redis restart succeeds, but prior bucket state does NOT survive restart")
    void redisRestartWithoutPersistenceResetsState() {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        RateLimitMetrics metrics = new RateLimitMetrics(registry);

        String userId = "user-e3-persistence";
        CheckRequest req = new CheckRequest("10.1.1.5", userId, null, "/api/queues/orders", "GET", 1L);

        // Phase 1: Start isolated non-persistent Redis container and consume 3 of 5 user tokens
        try (GenericContainer<?> redis1 = new GenericContainer<>(DockerImageName.parse("redis:7-alpine")).withExposedPorts(6379)) {
            redis1.start();
            LettuceConnectionFactory f1 = new LettuceConnectionFactory(
                    new RedisStandaloneConfiguration(redis1.getHost(), redis1.getMappedPort(6379)));
            f1.afterPropertiesSet();
            try {
                RateLimitService rls1 = buildService(new StringRedisTemplate(f1), metrics, "TOKEN_BUCKET");
                assertTrue(rls1.check(req).allowed());
                assertTrue(rls1.check(req).allowed());
                CheckDecision third = rls1.check(req);
                assertTrue(third.allowed());
                assertEquals(2.0, third.remaining(), 0.1, "2 tokens should remain after 3 requests out of 5");
                System.out.printf("E3 Pre-restart -> remaining=%.1f%n", third.remaining());
            } finally {
                f1.destroy();
            }
        }

        // Phase 2: Fresh Redis container (simulating restart without persistence)
        try (GenericContainer<?> redis2 = new GenericContainer<>(DockerImageName.parse("redis:7-alpine")).withExposedPorts(6379)) {
            redis2.start();
            LettuceConnectionFactory f2 = new LettuceConnectionFactory(
                    new RedisStandaloneConfiguration(redis2.getHost(), redis2.getMappedPort(6379)));
            f2.afterPropertiesSet();
            try {
                RateLimitService rls2 = buildService(new StringRedisTemplate(f2), metrics, "TOKEN_BUCKET");
                CheckDecision postRestart = rls2.check(req);
                assertTrue(postRestart.allowed());
                assertEquals(4.0, postRestart.remaining(), 0.1,
                        "Without Redis persistence, restarted instance starts with fresh bucket state (remaining=4)");
                System.out.printf("E3 Post-restart (non-persistent) -> reconnected=true, remaining=%.1f (state reset as expected)%n",
                        postRestart.remaining());
            } finally {
                f2.destroy();
            }
        }
    }
}
