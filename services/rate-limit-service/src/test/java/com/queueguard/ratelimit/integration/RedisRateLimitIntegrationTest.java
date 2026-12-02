package com.queueguard.ratelimit.integration;

import com.queueguard.ratelimit.limiter.BucketSpec;
import com.queueguard.ratelimit.limiter.MultiBucketResult;
import com.queueguard.ratelimit.limiter.TokenBucket;
import com.queueguard.ratelimit.observability.RateLimitMetrics;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class RedisRateLimitIntegrationTest {

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private RateLimitMetrics metrics;

    private TokenBucket tokenBucket;

    @BeforeEach
    void setUp() {
        tokenBucket = new TokenBucket(redis, metrics);
        cleanupKeys();
    }

    @AfterEach
    void tearDown() {
        cleanupKeys();
    }

    private void cleanupKeys() {
        Set<String> keys = redis.keys("qg:test:*");
        if (keys != null && !keys.isEmpty()) {
            redis.delete(keys);
        }
    }

    @Test
    @DisplayName("Creates Redis hash counter with tokens and timestamp on initial request")
    void createsCounterOnFirstRequest() {
        String key = "qg:test:rl:user:101";
        BucketSpec bucket = new BucketSpec(key, "USER", 10.0, 5.0);

        MultiBucketResult result = tokenBucket.evaluate(List.of(bucket), 1L, System.currentTimeMillis());

        assertTrue(result.allowed());
        assertEquals(9.0, result.remaining(), 0.1);

        Boolean hasTokens = redis.opsForHash().hasKey(key, "tokens");
        Boolean hasTs = redis.opsForHash().hasKey(key, "ts");
        assertTrue(Boolean.TRUE.equals(hasTokens));
        assertTrue(Boolean.TRUE.equals(hasTs));

        Long expireMs = redis.getExpire(key);
        assertNotNull(expireMs);
        assertTrue(expireMs > 0, "TTL must be positive and managed");
    }

    @Test
    @DisplayName("Correctly rejects requests once capacity is fully exhausted")
    void rejectsWhenCapacityExhausted() {
        String key = "qg:test:rl:exhaust:user:102";
        BucketSpec bucket = new BucketSpec(key, "USER", 3.0, 0.001); // 3 tokens, virtually no refill

        long now = System.currentTimeMillis();
        // Consume all 3 tokens
        assertTrue(tokenBucket.evaluate(List.of(bucket), 1L, now).allowed());
        assertTrue(tokenBucket.evaluate(List.of(bucket), 1L, now).allowed());
        assertTrue(tokenBucket.evaluate(List.of(bucket), 1L, now).allowed());

        // 4th request must be rejected
        MultiBucketResult rejected = tokenBucket.evaluate(List.of(bucket), 1L, now);
        assertFalse(rejected.allowed());
        assertEquals("USER", rejected.rejectedPolicy());
        assertTrue(rejected.retryAfterMs() > 0);
    }

    @Test
    @DisplayName("Enforces state separation between distinct users")
    void maintainsStateSeparationBetweenUsers() {
        String userAKey = "qg:test:rl:user:A";
        String userBKey = "qg:test:rl:user:B";
        BucketSpec bucketA = new BucketSpec(userAKey, "USER", 2.0, 0.001);
        BucketSpec bucketB = new BucketSpec(userBKey, "USER", 2.0, 0.001);

        long now = System.currentTimeMillis();
        // Exhaust User A
        assertTrue(tokenBucket.evaluate(List.of(bucketA), 1L, now).allowed());
        assertTrue(tokenBucket.evaluate(List.of(bucketA), 1L, now).allowed());
        assertFalse(tokenBucket.evaluate(List.of(bucketA), 1L, now).allowed());

        // User B must still have full quota
        assertTrue(tokenBucket.evaluate(List.of(bucketB), 1L, now).allowed());
        assertTrue(tokenBucket.evaluate(List.of(bucketB), 1L, now).allowed());
    }

    @Test
    @DisplayName("Atomic multi-bucket evaluation prevents partial quota deduction if any policy rejects")
    void multiBucketAtomicEvaluationPreventsPartialDeduction() {
        String userKey = "qg:test:rl:atomic:user:1";
        String orgKey = "qg:test:rl:atomic:org:99";

        // User has plenty of capacity (10 tokens), but Org is empty (0 tokens)
        BucketSpec userBucket = new BucketSpec(userKey, "USER", 10.0, 0.001);
        BucketSpec orgBucket = new BucketSpec(orgKey, "ORGANIZATION", 1.0, 0.001);

        long now = System.currentTimeMillis();
        // Exhaust Org bucket first
        assertTrue(tokenBucket.evaluate(List.of(orgBucket), 1L, now).allowed());

        // Now evaluate BOTH user and org combined
        MultiBucketResult combined = tokenBucket.evaluate(List.of(userBucket, orgBucket), 1L, now);

        assertFalse(combined.allowed(), "Request must be rejected because Org quota is exhausted");
        assertEquals("ORGANIZATION", combined.rejectedPolicy());

        // Verify User bucket was NOT decremented: user bucket must still have full initial capacity
        Object userTokens = redis.opsForHash().get(userKey, "tokens");
        // User key was never touched or decremented because evaluation was rejected atomically!
        if (userTokens != null) {
            double remainingUser = Double.parseDouble(userTokens.toString());
            assertEquals(10.0, remainingUser, 0.1, "User quota must not be partially consumed!");
        }
    }

    @Test
    @DisplayName("Sustained rejection refreshes TTL and preserves exhausted bucket state without premature reset")
    void sustainedRejectionPreservesKeyAndRefreshesTTL() {
        String key = "qg:test:rl:sustained:user:555";
        BucketSpec bucket = new BucketSpec(key, "USER", 2.0, 0.001); // 2 tokens, virtually 0 refill

        long now = System.currentTimeMillis();
        // Consume all tokens
        assertTrue(tokenBucket.evaluate(List.of(bucket), 1L, now).allowed());
        assertTrue(tokenBucket.evaluate(List.of(bucket), 1L, now).allowed());

        // Repeated rejected requests during continuous denial
        for (int i = 0; i < 5; i++) {
            MultiBucketResult rejected = tokenBucket.evaluate(List.of(bucket), 1L, now + (i * 1000));
            assertFalse(rejected.allowed(), "Must remain rejected during sustained flood");
            // Redis key MUST exist and have refreshed TTL
            Boolean exists = redis.hasKey(key);
            assertTrue(Boolean.TRUE.equals(exists), "Key must not expire during continuous denial");
            Long ttl = redis.getExpire(key);
            assertNotNull(ttl);
            assertTrue(ttl > 0, "TTL must be refreshed on rejection to keep bucket alive");
        }

        // Verify tokens count in Redis did not reset to full capacity
        Object tokensObj = redis.opsForHash().get(key, "tokens");
        assertNotNull(tokensObj);
        double storedTokens = Double.parseDouble(tokensObj.toString());
        assertTrue(storedTokens < 1.0, "Bucket must remain exhausted, not prematurely replenished!");
    }

    @Test
    @DisplayName("Exhausted bucket naturally refills according to elapsed time and refill rate in correct units")
    void naturalRefillReplenishesTokensAccordingToElapsedTime() {
        String key = "qg:test:rl:refill:user:777";
        // 2 tokens capacity, refilling at 4 tokens/second (0.004 tokens/ms)
        BucketSpec bucket = new BucketSpec(key, "USER", 2.0, 4.0);

        long t0 = System.currentTimeMillis();
        // Step 1: Consume both tokens
        assertTrue(tokenBucket.evaluate(List.of(bucket), 1L, t0).allowed());
        assertTrue(tokenBucket.evaluate(List.of(bucket), 1L, t0).allowed());

        // Step 2: Immediate request at t0 must be rejected
        MultiBucketResult immediate = tokenBucket.evaluate(List.of(bucket), 1L, t0);
        assertFalse(immediate.allowed());
        assertEquals("USER", immediate.rejectedPolicy());

        // Step 3: Advance time by 250 ms -> 0.25s * 4 tokens/s = exactly 1.0 token refilled
        long t1 = t0 + 250;
        MultiBucketResult after250ms = tokenBucket.evaluate(List.of(bucket), 1L, t1);
        assertTrue(after250ms.allowed(), "1.0 token should have refilled after 250ms");

        // Step 4: Immediate second request at t1 without waiting must fail (remaining was 0)
        MultiBucketResult immediateAfter = tokenBucket.evaluate(List.of(bucket), 1L, t1);
        assertFalse(immediateAfter.allowed());

        // Step 5: Advance time by 600 ms -> 0.6s * 4 tokens/s = 2.4 tokens (capped at max capacity 2.0)
        long t2 = t1 + 600;
        MultiBucketResult after600ms = tokenBucket.evaluate(List.of(bucket), 1L, t2);
        assertTrue(after600ms.allowed());
        assertEquals(1.0, after600ms.remaining(), 0.1, "1 token remaining out of 2 refilled tokens");
    }

    @Test
    @DisplayName("SlidingWindowCounter atomic multi-bucket evaluation prevents partial increment")
    void slidingWindowMultiBucketAtomicEvaluationPreventsPartialIncrement() {
        com.queueguard.ratelimit.limiter.SlidingWindowCounter sw =
                new com.queueguard.ratelimit.limiter.SlidingWindowCounter(redis, metrics);

        String ipKey = "qg:test:rl:sw:ip:10.0.0.1";
        String userKey = "qg:test:rl:sw:user:999";

        BucketSpec ipSpec = new BucketSpec(ipKey, "IP", 10.0, 10.0);
        BucketSpec userSpec = new BucketSpec(userKey, "USER", 1.0, 1.0);

        long now = System.currentTimeMillis();
        // Exhaust user bucket
        assertTrue(sw.evaluate(List.of(userSpec), 1L, now).allowed());

        // Now evaluate BOTH IP and User combined: User will fail
        MultiBucketResult result = sw.evaluate(List.of(ipSpec, userSpec), 1L, now);
        assertFalse(result.allowed());
        assertEquals("USER", result.rejectedPolicy());

        // Verify that IP counter was NOT incremented in Redis!
        Boolean ipExists = redis.hasKey(ipKey);
        // Either key was not created or no fields incremented
        if (Boolean.TRUE.equals(ipExists)) {
            assertEquals(0, redis.opsForHash().size(ipKey), "IP bucket should have 0 entries due to atomic rollback");
        }
    }
}
