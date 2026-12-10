package com.queueguard.ratelimit.observability;

import com.queueguard.ratelimit.config.RateLimitProperties;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckDecision;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckRequest;
import com.queueguard.ratelimit.entity.AdaptiveState;
import com.queueguard.ratelimit.exception.RedisUnavailableException;
import com.queueguard.ratelimit.limiter.EndpointPolicyMatcher;
import com.queueguard.ratelimit.limiter.SlidingWindowCounter;
import com.queueguard.ratelimit.limiter.TokenBucket;
import com.queueguard.ratelimit.repo.AdaptiveStateRepository;
import com.queueguard.ratelimit.repo.IpBanRepository;
import com.queueguard.ratelimit.service.RateLimitService;
import io.micrometer.prometheus.PrometheusConfig;
import io.micrometer.prometheus.PrometheusMeterRegistry;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@Testcontainers
class RateLimitObservabilityIntegrationTest {

    @Container
    private static final GenericContainer<?> REDIS =
            new GenericContainer<>(DockerImageName.parse("redis:7-alpine"))
                    .withExposedPorts(6379);

    private RateLimitService buildService(StringRedisTemplate redisTemplate, RateLimitMetrics metrics) {
        IpBanRepository bans = mock(IpBanRepository.class);
        AdaptiveStateRepository adaptive = mock(AdaptiveStateRepository.class);
        when(bans.findByIp(anyString())).thenReturn(Optional.empty());
        when(adaptive.findById(1L)).thenReturn(Optional.of(new AdaptiveState()));

        RateLimitProperties props = new RateLimitProperties();
        props.getIp().setBurst(10.0);
        props.getIp().setLimitPerSec(5.0);
        props.getUser().setBurst(2.0);
        props.getUser().setLimitPerSec(0.001);

        return new RateLimitService(
                new TokenBucket(redisTemplate, metrics),
                new SlidingWindowCounter(redisTemplate, metrics),
                bans, adaptive, props, new EndpointPolicyMatcher(), metrics);
    }

    @Test
    @DisplayName("Rate-limiting metrics and Prometheus scrape output reflect allowed, rejected, FAIL_OPEN, and FAIL_CLOSED outcomes")
    void verifiesRateLimitMetricsAndPrometheusScrape() {
        PrometheusMeterRegistry registry = new PrometheusMeterRegistry(PrometheusConfig.DEFAULT);
        RateLimitMetrics metrics = new RateLimitMetrics(registry);

        LettuceConnectionFactory liveFactory = new LettuceConnectionFactory(
                new RedisStandaloneConfiguration(REDIS.getHost(), REDIS.getMappedPort(6379)));
        liveFactory.afterPropertiesSet();

        LettuceConnectionFactory deadFactory = new LettuceConnectionFactory(
                new RedisStandaloneConfiguration("127.0.0.1", 59991));
        deadFactory.afterPropertiesSet();

        try {
            RateLimitService liveRls = buildService(new StringRedisTemplate(liveFactory), metrics);
            CheckRequest req = new CheckRequest("10.50.0.1", "obs-user-1", null, "/api/queues/orders", "GET", 1L);

            // 2 allowed + 1 rejected
            assertTrue(liveRls.check(req).allowed());
            assertTrue(liveRls.check(req).allowed());
            assertFalse(liveRls.check(req).allowed());

            // FAIL_OPEN + FAIL_CLOSED against unreachable Redis
            RateLimitService deadRls = buildService(new StringRedisTemplate(deadFactory), metrics);
            CheckDecision failOpen = deadRls.check(new CheckRequest("10.50.0.2", "obs-user-2", null, "/api/queues/orders", "GET", 1L));
            assertTrue(failOpen.allowed());
            assertEquals("LOCAL_DEGRADED", failOpen.policyType());

            assertThrows(RedisUnavailableException.class, () ->
                    deadRls.check(new CheckRequest("10.50.0.3", "obs-user-3", "org-1", "/api/v1/organizations/org-1/queues", "POST", 1L)));

            assertEquals(2.0, registry.get("queueguard.ratelimit.algorithm.evaluations")
                    .tag("algorithm", "TOKEN_BUCKET").tag("outcome", "allowed").counter().count());
            assertEquals(1.0, registry.get("queueguard.ratelimit.algorithm.evaluations")
                    .tag("algorithm", "TOKEN_BUCKET").tag("outcome", "rejected").counter().count());
            assertEquals(1.0, registry.get("queueguard.ratelimit.degraded")
                    .tag("mode", "fail_open").tag("reason", "redis_unavailable").counter().count());
            assertEquals(1.0, registry.get("queueguard.ratelimit.degraded")
                    .tag("mode", "fail_closed").tag("reason", "redis_unavailable").counter().count());
            assertTrue(registry.get("queueguard.ratelimit.redis.errors").counter().count() >= 2.0);
            assertTrue(registry.get("queueguard.ratelimit.redis.duration").timer().count() >= 3L);

            String scrape = registry.scrape();
            assertTrue(scrape.contains("queueguard_ratelimit_requests_total"));
            assertTrue(scrape.contains("queueguard_ratelimit_algorithm_evaluations_total"));
            assertTrue(scrape.contains("queueguard_ratelimit_degraded_total"));
            assertTrue(scrape.contains("queueguard_ratelimit_redis_errors_total"));
            assertTrue(scrape.contains("queueguard_ratelimit_duration_seconds_bucket"));
            assertTrue(scrape.contains("queueguard_ratelimit_redis_duration_seconds_bucket"));
        } finally {
            liveFactory.destroy();
            deadFactory.destroy();
        }
    }
}
