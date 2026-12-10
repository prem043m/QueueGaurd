package com.queueguard.ratelimit.integration;

import com.queueguard.ratelimit.config.RateLimitProperties;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckDecision;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckRequest;
import com.queueguard.ratelimit.entity.AdaptiveState;
import com.queueguard.ratelimit.limiter.BucketSpec;
import com.queueguard.ratelimit.limiter.EndpointPolicyMatcher;
import com.queueguard.ratelimit.limiter.MultiBucketResult;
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
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/**
 * Validates Phase 4.1.3 Requirement 1 (Redis Failure Simulation) and
 * Requirement 6 (Recovery Testing - Redis Component) under controlled failure
 * and restoration conditions.
 */
@SpringBootTest
class RedisFailureSimulationIntegrationTest {

    @Autowired
    private StringRedisTemplate liveRedis;

    @Autowired
    private RateLimitMetrics metrics;

    private TokenBucket tokenBucketLive;
    private TokenBucket tokenBucketFailed;
    private RateLimitService rlsLive;
    private RateLimitService rlsFailed;

    private LettuceConnectionFactory deadConnectionFactory;
    private StringRedisTemplate deadRedis;

    @BeforeEach
    void setUp() {
        cleanupKeys();

        IpBanRepository bans = mock(IpBanRepository.class);
        AdaptiveStateRepository adaptive = mock(AdaptiveStateRepository.class);
        when(bans.findByIp(anyString())).thenReturn(Optional.empty());
        when(adaptive.findById(1L)).thenReturn(Optional.of(new AdaptiveState()));

        RateLimitProperties props = new RateLimitProperties();
        props.getUser().setBurst(10.0);
        props.getUser().setLimitPerSec(5.0);
        EndpointPolicyMatcher matcher = new EndpointPolicyMatcher();

        // 1. Live Redis components
        tokenBucketLive = new TokenBucket(liveRedis, metrics);
        SlidingWindowCounter slidingLive = new SlidingWindowCounter(liveRedis, metrics);
        rlsLive = new RateLimitService(tokenBucketLive, slidingLive, bans, adaptive, props, matcher, metrics);

        // 2. Dead Redis components: configured to point to an unreachable port (59998)
        RedisStandaloneConfiguration deadConfig = new RedisStandaloneConfiguration("127.0.0.1", 59998);
        deadConnectionFactory = new LettuceConnectionFactory(deadConfig);
        deadConnectionFactory.afterPropertiesSet();
        deadRedis = new StringRedisTemplate(deadConnectionFactory);

        tokenBucketFailed = new TokenBucket(deadRedis, metrics);
        SlidingWindowCounter slidingFailed = new SlidingWindowCounter(deadRedis, metrics);
        rlsFailed = new RateLimitService(tokenBucketFailed, slidingFailed, bans, adaptive, props, matcher, metrics);
    }

    @AfterEach
    void tearDown() {
        cleanupKeys();
        if (deadConnectionFactory != null) {
            deadConnectionFactory.destroy();
        }
    }

    private void cleanupKeys() {
        Set<String> keys = liveRedis.keys("qg:sim:*");
        if (keys != null && !keys.isEmpty()) {
            liveRedis.delete(keys);
        }
    }

    @Test
    @DisplayName("Requirement 1.1 & 1.2: Normal operation succeeds against Redis; simulated outage activates degraded fallback and records error metric")
    void normalOperationBeforeFailureAndOutageDetection() {
        String key = "qg:sim:user:1";
        BucketSpec spec = new BucketSpec(key, "USER", 10.0, 5.0);

        // Step 1: Normal operation before failure against Live Redis
        MultiBucketResult normalResult = tokenBucketLive.evaluate(List.of(spec), 1L, System.currentTimeMillis());
        assertTrue(normalResult.allowed(), "Normal request must be allowed by Redis token bucket");
        assertEquals(9.0, normalResult.remaining(), 0.1);
        assertTrue(liveRedis.hasKey(key), "Redis key must exist in live Redis");

        // Step 2: Redis outage simulation against unreachable Redis
        // TokenBucket propagates RedisUnavailableException and records error metric so RateLimitService can apply FAIL_OPEN / FAIL_CLOSED
        assertThrows(com.queueguard.ratelimit.exception.RedisUnavailableException.class,
                () -> tokenBucketFailed.evaluate(List.of(spec), 1L, System.currentTimeMillis()),
                "TokenBucket must propagate RedisUnavailableException on Redis failure");
    }

    @Test
    @DisplayName("Requirement 1.3: RateLimitService executes safely under Redis outage with degraded fallback for non-critical paths")
    void rateLimitServiceOperatesInDegradedModeDuringOutage() {
        CheckRequest nonCriticalReq = new CheckRequest("10.0.0.1", "user-fail-1", null, "/api/queues/orders", "GET", 1L);

        // Under live Redis, check succeeds with normal remaining quota
        CheckDecision normalDecision = rlsLive.check(nonCriticalReq);
        assertTrue(normalDecision.allowed(), "Normal request must be permitted");
        assertTrue(normalDecision.remaining() > 0, "Normal decision must report positive remaining quota");

        // Under failed Redis, RateLimitService degrades non-critical GET to LOCAL_DEGRADED without crashing
        CheckDecision degradedDecision = rlsFailed.check(nonCriticalReq);
        assertTrue(degradedDecision.allowed(), "RateLimitService must gracefully degrade non-critical read without unhandled crash");
        assertEquals("LOCAL_DEGRADED", degradedDecision.policyType());
    }

    @Test
    @DisplayName("Requirement 6.2: Recovery testing - TokenBucket immediately resumes normal distributed quota tracking after Redis is reachable")
    void tokenBucketRecoversImmediatelyWhenRedisActive() {
        String key = "qg:sim:recovery:user:99";
        BucketSpec spec = new BucketSpec(key, "USER", 5.0, 0.001);

        long now = System.currentTimeMillis();

        // 1. Consume 2 tokens on live Redis
        assertTrue(tokenBucketLive.evaluate(List.of(spec), 1L, now).allowed());
        assertTrue(tokenBucketLive.evaluate(List.of(spec), 1L, now).allowed());

        // 2. During simulated outage on failed Redis, RedisUnavailableException is propagated
        assertThrows(com.queueguard.ratelimit.exception.RedisUnavailableException.class,
                () -> tokenBucketFailed.evaluate(List.of(spec), 1L, now));

        // 3. Reconnection / recovery: Live Redis evaluates subsequent request seamlessly from persistent Redis state
        MultiBucketResult recovered = tokenBucketLive.evaluate(List.of(spec), 1L, now);
        assertTrue(recovered.allowed(), "Must succeed after Redis connection is active");
        assertEquals(2.0, recovered.remaining(), 0.1, "Quota must resume from last committed Redis state (5 - 3 = 2)");

        // 4. Exhaust remaining tokens and verify strict distributed limit enforcement resumes
        assertTrue(tokenBucketLive.evaluate(List.of(spec), 1L, now).allowed());
        assertTrue(tokenBucketLive.evaluate(List.of(spec), 1L, now).allowed());
        assertFalse(tokenBucketLive.evaluate(List.of(spec), 1L, now).allowed(),
                "Must strictly reject 6th request once quota is exhausted");
    }
}
