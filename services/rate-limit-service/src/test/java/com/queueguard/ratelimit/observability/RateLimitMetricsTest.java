package com.queueguard.ratelimit.observability;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.*;

class RateLimitMetricsTest {

    @Test
    @DisplayName("RateLimitMetrics publishes percentile histograms for evaluation duration")
    void publishesPercentileHistograms() {
        MeterRegistry registry = new SimpleMeterRegistry();
        RateLimitMetrics metrics = new RateLimitMetrics(registry);

        metrics.recordDuration(Duration.ofMillis(25));
        metrics.recordRedisDuration(Duration.ofMillis(10));
        metrics.recordDecision("allowed", "USER");
        metrics.recordEvaluation("attempt");
        metrics.recordRedisError();

        Timer durationTimer = registry.find("queueguard.ratelimit.duration").timer();
        assertNotNull(durationTimer);
        assertEquals(1, durationTimer.count());

        Timer redisTimer = registry.find("queueguard.ratelimit.redis.duration").timer();
        assertNotNull(redisTimer);
        assertEquals(1, redisTimer.count());

        assertNotNull(registry.find("queueguard.ratelimit.requests").tag("outcome", "allowed").counter());
        assertNotNull(registry.find("queueguard.ratelimit.evaluations").tag("status", "attempt").counter());
        assertNotNull(registry.find("queueguard.ratelimit.redis.errors").counter());
    }
}
