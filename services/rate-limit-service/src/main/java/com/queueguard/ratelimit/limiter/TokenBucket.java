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
 * Distributed token-bucket rate limiter backed by an atomic Redis Lua script.
 * Evaluates multiple applicable policies atomically in a single round-trip.
 * Guarantees zero partial quota consumption when any policy rejects.
 */
@Component
public class TokenBucket implements RateLimiterAlgorithm {

    private static final Logger log = LoggerFactory.getLogger(TokenBucket.class);

    private static final String MULTI_BUCKET_LUA = """
            local now = tonumber(ARGV[1])
            local cost = tonumber(ARGV[2])
            local n = tonumber(ARGV[3])

            local allowed = 1
            local rejectingIndex = 0
            local maxRetryMs = 0
            local calculatedTokens = {}
            local capacities = {}
            local refills = {}

            -- Pass 1: Check all buckets
            for i = 1, n do
                local key = KEYS[i]
                local cap = tonumber(ARGV[3 + (i - 1) * 2 + 1])
                local refill = tonumber(ARGV[3 + (i - 1) * 2 + 2])
                capacities[i] = cap
                refills[i] = refill

                local data = redis.call('HMGET', key, 'tokens', 'ts')
                local tokens = tonumber(data[1])
                local ts = tonumber(data[2])
                if tokens == nil or ts == nil then
                    tokens = cap
                    ts = now
                end
                local delta = math.max(0, now - ts) / 1000.0
                tokens = math.min(cap, tokens + delta * refill)
                calculatedTokens[i] = tokens

                if tokens < cost then
                    allowed = 0
                    local retry = math.ceil((cost - tokens) / math.max(refill, 0.001) * 1000.0)
                    if retry > maxRetryMs then
                        maxRetryMs = retry
                        rejectingIndex = i
                    end
                end
            end

            -- Pass 2: Deduct if all allowed
            local minRemaining = 1000000000
            local maxResetSec = 0
            if allowed == 1 then
                for i = 1, n do
                    local key = KEYS[i]
                    local cap = capacities[i]
                    local refill = refills[i]
                    local remaining = calculatedTokens[i] - cost
                    if remaining < minRemaining then
                        minRemaining = remaining
                    end
                    local resetSec = math.ceil((cap - remaining) / math.max(refill, 0.001))
                    if resetSec > maxResetSec then
                        maxResetSec = resetSec
                    end
                    redis.call('HSET', key, 'tokens', remaining, 'ts', now)
                    local ttl = math.ceil(math.max(cap / math.max(refill, 0.001) * 2000.0, 60000.0))
                    redis.call('PEXPIRE', key, ttl)
                end
                return {1, math.floor(minRemaining * 1000), 0, maxResetSec, 0}
            else
                -- Rejection: persist updated state and refresh TTL to prevent premature key expiration under sustained flood
                for i = 1, n do
                    local key = KEYS[i]
                    local cap = capacities[i]
                    local refill = refills[i]
                    local currentTokens = calculatedTokens[i]
                    redis.call('HSET', key, 'tokens', currentTokens, 'ts', now)
                    local ttl = math.ceil(math.max(cap / math.max(refill, 0.001) * 2000.0, 60000.0))
                    redis.call('PEXPIRE', key, ttl)
                end
                local rejIdx = rejectingIndex > 0 and rejectingIndex or 1
                local rejCap = capacities[rejIdx] or 0
                local rejRefill = refills[rejIdx] or 1
                local rejRemaining = calculatedTokens[rejIdx] or 0
                local resetSec = math.ceil((rejCap - rejRemaining) / math.max(rejRefill, 0.001))
                return {0, 0, maxRetryMs, resetSec, rejIdx}
            end
            """;

    private final StringRedisTemplate redis;
    private final RateLimitMetrics metrics;
    private final RedisScript<List> multiScript = new DefaultRedisScript<>(MULTI_BUCKET_LUA, List.class);

    public TokenBucket(StringRedisTemplate redis, RateLimitMetrics metrics) {
        this.redis = redis;
        this.metrics = metrics;
    }

    @Override
    public String name() {
        return "TOKEN_BUCKET";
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

        double minLimit = Double.MAX_VALUE;
        double minBurst = Double.MAX_VALUE;

        for (BucketSpec spec : buckets) {
            keys.add(spec.key());
            args.add(String.valueOf(spec.capacity()));
            args.add(String.valueOf(spec.refillPerSec()));
            if (spec.refillPerSec() < minLimit) minLimit = spec.refillPerSec();
            if (spec.capacity() < minBurst) minBurst = spec.capacity();
        }

        long start = System.nanoTime();
        List<?> res = null;
        try {
            res = redis.execute(multiScript, keys, args.toArray());
        } catch (Exception e) {
            log.error("Redis Lua execution error during rate limit check: {}", e.getMessage());
            metrics.recordRedisError();
            throw new RedisUnavailableException("Redis rate limit evaluation failed", e);
        } finally {
            metrics.recordRedisDuration(Duration.ofNanos(System.nanoTime() - start));
        }

        if (res == null || res.size() < 5) {
            metrics.recordRedisError();
            throw new RedisUnavailableException("Invalid or null response from Redis rate limit script", null);
        }

        boolean allowed = ((Number) res.get(0)).longValue() == 1L;
        double remaining = ((Number) res.get(1)).longValue() / 1000.0;
        long retryMs = ((Number) res.get(2)).longValue();
        long resetSec = ((Number) res.get(3)).longValue();
        int rejIdx = ((Number) res.get(4)).intValue();

        if (allowed) {
            return MultiBucketResult.allowed(minLimit, minBurst, remaining, resetSec);
        } else {
            String rejPolicy = (rejIdx >= 1 && rejIdx <= buckets.size())
                    ? buckets.get(rejIdx - 1).policyType()
                    : "UNKNOWN";
            BucketSpec rejBucket = (rejIdx >= 1 && rejIdx <= buckets.size())
                    ? buckets.get(rejIdx - 1)
                    : buckets.get(0);
            return MultiBucketResult.rejected(rejPolicy, rejBucket.refillPerSec(), rejBucket.capacity(), retryMs, resetSec);
        }
    }

    public record Result(boolean allowed, double remainingTokens, long retryAfterMs) {
    }

    /** Backward compatibility method for single key check. */
    public Result consume(String key, double capacity, double refillPerSec, long cost) {
        MultiBucketResult mbr = evaluate(
                List.of(new BucketSpec(key, "LEGACY", capacity, refillPerSec)),
                cost,
                System.currentTimeMillis()
        );
        return new Result(mbr.allowed(), mbr.remaining(), mbr.retryAfterMs());
    }
}
