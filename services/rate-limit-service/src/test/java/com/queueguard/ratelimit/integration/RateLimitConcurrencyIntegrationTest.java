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

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;

@SpringBootTest
class RateLimitConcurrencyIntegrationTest {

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
    @DisplayName("Under 50 concurrent requests for capacity N=10, exactly 10 succeed and 40 are rejected")
    void concurrentRequestsForSameUserStrictlyEnforceCapacity() throws InterruptedException, ExecutionException {
        int capacity = 10;
        int totalRequests = 50;
        String key = "qg:test:rl:concurrent:user:user-alpha";
        BucketSpec bucket = new BucketSpec(key, "USER", capacity, 0.001); // no refill during burst

        ExecutorService executor = Executors.newFixedThreadPool(25);
        CountDownLatch startLatch = new CountDownLatch(1);
        long fixedTimestamp = System.currentTimeMillis();

        AtomicInteger allowedCount = new AtomicInteger(0);
        AtomicInteger rejectedCount = new AtomicInteger(0);

        List<Future<?>> futures = new ArrayList<>();
        for (int i = 0; i < totalRequests; i++) {
            futures.add(executor.submit(() -> {
                try {
                    startLatch.await(); // ensure all threads start simultaneously
                    MultiBucketResult res = tokenBucket.evaluate(List.of(bucket), 1L, fixedTimestamp);
                    if (res.allowed()) {
                        allowedCount.incrementAndGet();
                    } else {
                        rejectedCount.incrementAndGet();
                    }
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            }));
        }

        startLatch.countDown(); // FIRE ALL THREADS CONCURRENTLY
        for (Future<?> f : futures) {
            f.get();
        }
        executor.shutdown();

        assertEquals(capacity, allowedCount.get(), "Exactly N requests must be allowed under concurrent bursts");
        assertEquals(totalRequests - capacity, rejectedCount.get(), "Remaining requests must be rejected");
    }

    @Test
    @DisplayName("Concurrent requests from multiple distinct users in the same organization correctly share org quota")
    void concurrentUsersShareOrganizationQuota() throws InterruptedException, ExecutionException {
        int orgCapacity = 15;
        int totalRequests = 60;
        String orgKey = "qg:test:rl:concurrent:org:acme";
        BucketSpec orgBucket = new BucketSpec(orgKey, "ORGANIZATION", orgCapacity, 0.001);

        ExecutorService executor = Executors.newFixedThreadPool(30);
        CountDownLatch startLatch = new CountDownLatch(1);
        long fixedTimestamp = System.currentTimeMillis();

        AtomicInteger allowedCount = new AtomicInteger(0);
        AtomicInteger rejectedCount = new AtomicInteger(0);

        List<Future<?>> futures = new ArrayList<>();
        // 3 different users (A, B, C) all sending requests simultaneously under the same org
        for (int i = 0; i < totalRequests; i++) {
            final String userId = "user-" + (i % 3);
            String userKey = "qg:test:rl:concurrent:user:" + userId;
            BucketSpec userBucket = new BucketSpec(userKey, "USER", 50.0, 0.001); // users have plenty capacity

            futures.add(executor.submit(() -> {
                try {
                    startLatch.await();
                    MultiBucketResult res = tokenBucket.evaluate(List.of(userBucket, orgBucket), 1L, fixedTimestamp);
                    if (res.allowed()) {
                        allowedCount.incrementAndGet();
                    } else {
                        rejectedCount.incrementAndGet();
                    }
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            }));
        }

        startLatch.countDown();
        for (Future<?> f : futures) {
            f.get();
        }
        executor.shutdown();

        assertEquals(orgCapacity, allowedCount.get(), "Total allowed requests across all users must equal organization capacity");
        assertEquals(totalRequests - orgCapacity, rejectedCount.get(), "Excess requests must be rejected");
    }

    @Test
    @DisplayName("Two different organizations operating concurrently have independent quotas")
    void independentOrganizationsMaintainQuotaIsolation() throws InterruptedException, ExecutionException {
        int orgCapacity = 8;
        String org1Key = "qg:test:rl:concurrent:org:org1";
        String org2Key = "qg:test:rl:concurrent:org:org2";
        BucketSpec org1Bucket = new BucketSpec(org1Key, "ORGANIZATION", orgCapacity, 0.001);
        BucketSpec org2Bucket = new BucketSpec(org2Key, "ORGANIZATION", orgCapacity, 0.001);

        ExecutorService executor = Executors.newFixedThreadPool(20);
        CountDownLatch startLatch = new CountDownLatch(1);
        long fixedTimestamp = System.currentTimeMillis();

        AtomicInteger org1Allowed = new AtomicInteger(0);
        AtomicInteger org2Allowed = new AtomicInteger(0);

        List<Future<?>> futures = new ArrayList<>();
        // 20 requests for Org 1 and 20 requests for Org 2
        for (int i = 0; i < 20; i++) {
            futures.add(executor.submit(() -> {
                try {
                    startLatch.await();
                    if (tokenBucket.evaluate(List.of(org1Bucket), 1L, fixedTimestamp).allowed()) {
                        org1Allowed.incrementAndGet();
                    }
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            }));
            futures.add(executor.submit(() -> {
                try {
                    startLatch.await();
                    if (tokenBucket.evaluate(List.of(org2Bucket), 1L, fixedTimestamp).allowed()) {
                        org2Allowed.incrementAndGet();
                    }
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            }));
        }

        startLatch.countDown();
        for (Future<?> f : futures) {
            f.get();
        }
        executor.shutdown();

        assertEquals(orgCapacity, org1Allowed.get(), "Org 1 must allow exactly its configured capacity");
        assertEquals(orgCapacity, org2Allowed.get(), "Org 2 must allow exactly its configured capacity");
    }
}
