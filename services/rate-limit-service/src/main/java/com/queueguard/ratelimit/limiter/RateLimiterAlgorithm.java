package com.queueguard.ratelimit.limiter;

import java.util.List;

/**
 * Strategy interface for rate limiting algorithms.
 */
public interface RateLimiterAlgorithm {

    /**
     * Evaluates multiple applicable buckets atomically against the provided cost and timestamp.
     *
     * @param buckets list of buckets that all must have capacity for the request to be allowed
     * @param cost tokens/requests requested
     * @param nowMs current epoch timestamp in milliseconds
     * @return MultiBucketResult indicating allowed/rejected, remaining tokens, retryAfterMs, and resetSeconds
     */
    MultiBucketResult evaluate(List<BucketSpec> buckets, long cost, long nowMs);

    /**
     * Name of the algorithm strategy.
     */
    String name();
}
