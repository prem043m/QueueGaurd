package com.queueguard.ratelimit.limiter;

/**
 * Result of an atomic multi-bucket rate limit evaluation.
 */
public record MultiBucketResult(
        boolean allowed,
        String rejectedPolicy,
        double limit,
        double burst,
        double remaining,
        long retryAfterMs,
        long resetSeconds
) {
    public static MultiBucketResult allowed(double limit, double burst, double remaining, long resetSeconds) {
        return new MultiBucketResult(true, null, limit, burst, remaining, 0, resetSeconds);
    }

    public static MultiBucketResult rejected(String rejectedPolicy, double limit, double burst, long retryAfterMs, long resetSeconds) {
        return new MultiBucketResult(false, rejectedPolicy, limit, burst, 0.0, retryAfterMs, resetSeconds);
    }
}
