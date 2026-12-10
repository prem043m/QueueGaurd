package com.queueguard.ratelimit.limiter;

import com.queueguard.ratelimit.exception.RedisUnavailableException;
import com.queueguard.ratelimit.observability.RateLimitMetrics;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

/**
 * Distributed sliding-window counter rate limiter backed by an atomic Redis Lua script.
 * Evaluates multiple applicable policies atomically in a single round-trip.
 * Guarantees zero partial quota consumption when any policy rejects.
 */
@Component
public class SlidingWindowCounter implements RateLimiterAlgorithm {

    private static final Logger log = LoggerFactory.getLogger(SlidingWindowCounter.class);

    private static final String MULTI_SLIDING_WINDOW_LUA = """
            local now = tonumber(ARGV[1])
            local cost = tonumber(ARGV[2])
            local n = tonumber(ARGV[3])

            local allowed = 1
            local rejectingIndex = 0
            local maxRetryMs = 0
            local currWindows = {}
            local currFields = {}
            local estimatedCounts = {}
            local limits = {}
            local windowMsList = {}

            -- Pass 1: Check all buckets
            for i = 1, n do
                local key = KEYS[i]
                local limit = tonumber(ARGV[3 + (i - 1) * 2 + 1])
                local windowSec = tonumber(ARGV[3 + (i - 1) * 2 + 2])
                limits[i] = limit
                local windowMs = windowSec * 1000
                windowMsList[i] = windowMs

                local currentWindow = math.floor(now / windowMs) * windowMs
                local prevWindow = currentWindow - windowMs
                local elapsedInWindow = now - currentWindow
                local weight = elapsedInWindow / windowMs

                local currField = tostring(currentWindow)
                local prevField = tostring(prevWindow)
                currWindows[i] = currentWindow
                currFields[i] = currField

                local data = redis.call('HMGET', key, currField, prevField)
                local currCount = tonumber(data[1]) or 0
                local prevCount = tonumber(data[2]) or 0

                local estimated = math.floor(prevCount * (1 - weight) + currCount)
                estimatedCounts[i] = estimated

                if estimated + cost > limit then
                    allowed = 0
                    local retry = math.ceil(windowMs - elapsedInWindow)
                    if retry > maxRetryMs then
                        maxRetryMs = retry
                        rejectingIndex = i
                    end
                end
            end

            -- Pass 2: If all allowed, increment all buckets atomically
            if allowed == 1 then
                local minRemaining = 1000000000
                local maxResetSec = 0
                for i = 1, n do
                    local key = KEYS[i]
                    local limit = limits[i]
                    local windowMs = windowMsList[i]
                    local currField = currFields[i]
                    local remaining = math.max(0, limit - (estimatedCounts[i] + cost))
                    if remaining < minRemaining then
                        minRemaining = remaining
                    end
                    local elapsed = now - currWindows[i]
                    local resetSec = math.ceil((windowMs - elapsed) / 1000)
                    if resetSec > maxResetSec then
                        maxResetSec = resetSec
                    end
                    redis.call('HINCRBY', key, currField, cost)
                    redis.call('PEXPIRE', key, windowMs * 3)
                end
                return {1, minRemaining, 0, maxResetSec, 0}
            else
                local rejIdx = rejectingIndex > 0 and rejectingIndex or 1
                local resetSec = math.ceil(maxRetryMs / 1000)
                return {0, 0, maxRetryMs, resetSec, rejIdx}
            end
            """;

    private final StringRedisTemplate redis;
    private final RateLimitMetrics metrics;
    private final RedisScript<List> multiScript = new DefaultRedisScript<>(MULTI_SLIDING_WINDOW_LUA, List.class);

    public SlidingWindowCounter(StringRedisTemplate redis, RateLimitMetrics metrics) {
        this.redis = redis;
        this.metrics = metrics;
    }

    @Override
    public String name() {
        return "SLIDING_WINDOW";
    }

    @Override
    public MultiBucketResult evaluate(List<BucketSpec> buckets, long cost, long nowMs) {
        if (buckets == null || buckets.isEmpty()) {
            return MultiBucketResult.allowed(10.0, 20.0, 20.0, 0);
        }

        List<String> keys = new ArrayList<>(buckets.size());
        List<String> args = new ArrayList<>(3 + buckets.size() * 2);
        args.add(String.valueOf(nowMs));
        args.add(String.valueOf(Math.max(1, cost)));
        args.add(String.valueOf(buckets.size()));

        for (BucketSpec spec : buckets) {
            keys.add(spec.key());
            long limit = Math.max(1, Math.round(spec.capacity()));
            long windowSec = 1; // 1-second sliding window
            args.add(String.valueOf(limit));
            args.add(String.valueOf(windowSec));
        }

        long start = System.nanoTime();
        List<?> res = null;
        try {
            res = redis.execute(multiScript, keys, args.toArray());
        } catch (Exception e) {
            log.error("Redis Lua execution error during sliding window check: {}", e.getMessage());
            metrics.recordRedisError();
            throw new RedisUnavailableException("Redis sliding window evaluation failed", e);
        } finally {
            metrics.recordRedisDuration(Duration.ofNanos(System.nanoTime() - start));
        }

        if (res == null || res.size() < 5) {
            metrics.recordRedisError();
            throw new RedisUnavailableException("Invalid or null response from Redis sliding window script", null);
        }

        boolean allowed = ((Number) res.get(0)).longValue() == 1L;
        if (allowed) {
            double remaining = ((Number) res.get(1)).doubleValue();
            long resetSec = ((Number) res.get(3)).longValue();
            BucketSpec first = buckets.get(0);
            return MultiBucketResult.allowed(first.refillPerSec(), first.capacity(), remaining, resetSec);
        } else {
            long retryMs = ((Number) res.get(2)).longValue();
            long resetSec = ((Number) res.get(3)).longValue();
            int rejIdx = ((Number) res.get(4)).intValue();
            BucketSpec rejSpec = (rejIdx > 0 && rejIdx <= buckets.size()) ? buckets.get(rejIdx - 1) : buckets.get(0);
            return MultiBucketResult.rejected(rejSpec.policyType(), rejSpec.refillPerSec(), rejSpec.capacity(), retryMs, resetSec);
        }
    }
}
