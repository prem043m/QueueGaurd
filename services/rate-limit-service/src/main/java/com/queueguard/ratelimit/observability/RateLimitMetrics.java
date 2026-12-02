package com.queueguard.ratelimit.observability;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * Micrometer metrics instrumentation for distributed rate limiting.
 * Strictly avoids high-cardinality labels (no user IDs, tenant IDs, or arbitrary URLs).
 */
@Component
public class RateLimitMetrics {

    private final MeterRegistry registry;

    public RateLimitMetrics(MeterRegistry registry) {
        this.registry = registry;
    }

    public void recordDecision(String outcome, String policyType) {
        Counter.builder("queueguard.ratelimit.requests")
                .description("Rate limit evaluation outcomes")
                .tag("outcome", outcome != null ? outcome : "unknown")
                .tag("policy_type", policyType != null ? policyType : "none")
                .register(registry)
                .increment();
    }

    public void recordEvaluation(String status) {
        Counter.builder("queueguard.ratelimit.evaluations")
                .description("Total rate limit evaluation attempts")
                .tag("status", status)
                .register(registry)
                .increment();
    }

    public void recordDuration(Duration duration) {
        Timer.builder("queueguard.ratelimit.duration")
                .description("Total time spent evaluating rate limits")
                .publishPercentileHistogram(true)
                .register(registry)
                .record(duration);
    }

    public void recordRedisDuration(Duration duration) {
        Timer.builder("queueguard.ratelimit.redis.duration")
                .description("Time spent executing Redis rate limit Lua scripts")
                .publishPercentileHistogram(true)
                .register(registry)
                .record(duration);
    }

    public void recordRedisError() {
        Counter.builder("queueguard.ratelimit.redis.errors")
                .description("Count of Redis communication or execution errors during rate limit checks")
                .register(registry)
                .increment();
    }

    public void recordAlgorithmEvaluation(String algorithm, String outcome) {
        Counter.builder("queueguard.ratelimit.algorithm.evaluations")
                .description("Rate limit evaluations broken down by algorithm and outcome")
                .tag("algorithm", algorithm != null ? algorithm : "unknown")
                .tag("outcome", outcome != null ? outcome : "unknown")
                .register(registry)
                .increment();
    }

    public void recordDegradedMode(String mode, String reason) {
        Counter.builder("queueguard.ratelimit.degraded")
                .description("Rate limit degraded-mode activations (fail_open / fail_closed)")
                .tag("mode", mode != null ? mode : "unknown")
                .tag("reason", reason != null ? reason : "unknown")
                .register(registry)
                .increment();
    }
}
