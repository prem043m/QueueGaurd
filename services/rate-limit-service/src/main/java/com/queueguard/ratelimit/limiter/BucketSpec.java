package com.queueguard.ratelimit.limiter;

/**
 * Specification for a single bucket evaluated as part of a rate limit check.
 */
public record BucketSpec(
        String key,
        String policyType,
        double capacity,
        double refillPerSec
) {
    public BucketSpec {
        if (key == null || key.isBlank()) throw new IllegalArgumentException("Key cannot be blank");
        if (capacity < 1.0) capacity = 1.0;
        if (refillPerSec <= 0.0) refillPerSec = 0.001;
    }
}
