package com.queueguard.ratelimit.integration;

import com.queueguard.ratelimit.config.RateLimitProperties;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckDecision;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckRequest;
import com.queueguard.ratelimit.entity.AdaptiveState;
import com.queueguard.ratelimit.limiter.EndpointPolicyMatcher;
import com.queueguard.ratelimit.limiter.SlidingWindowCounter;
import com.queueguard.ratelimit.limiter.TokenBucket;
import com.queueguard.ratelimit.observability.RateLimitMetrics;
import com.queueguard.ratelimit.repo.AdaptiveStateRepository;
import com.queueguard.ratelimit.repo.IpBanRepository;
import com.queueguard.ratelimit.service.RateLimitService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/**
 * Validates distributed rate-limiting behavior across two independent application instances
 * connected to the exact same Redis backend.
 */
@SpringBootTest
class MultiInstanceRateLimitIntegrationTest {

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private RateLimitMetrics metrics;

    private RateLimitService instanceA;
    private RateLimitService instanceB;

    @BeforeEach
    void setUp() {
        cleanupKeys();

        IpBanRepository bansA = mock(IpBanRepository.class);
        AdaptiveStateRepository adaptiveA = mock(AdaptiveStateRepository.class);
        when(bansA.findByIp(anyString())).thenReturn(Optional.empty());
        when(adaptiveA.findById(1L)).thenReturn(Optional.of(new AdaptiveState()));

        IpBanRepository bansB = mock(IpBanRepository.class);
        AdaptiveStateRepository adaptiveB = mock(AdaptiveStateRepository.class);
        when(bansB.findByIp(anyString())).thenReturn(Optional.empty());
        when(adaptiveB.findById(1L)).thenReturn(Optional.of(new AdaptiveState()));

        RateLimitProperties propsA = new RateLimitProperties();
        propsA.getIp().setBurst(50.0);
        propsA.getIp().setLimitPerSec(10.0);
        propsA.getUser().setBurst(10.0);
        propsA.getUser().setLimitPerSec(0.001);
        propsA.getOrganization().setBurst(12.0);
        propsA.getOrganization().setLimitPerSec(0.001);

        RateLimitProperties propsB = new RateLimitProperties();
        propsB.getIp().setBurst(50.0);
        propsB.getIp().setLimitPerSec(10.0);
        propsB.getUser().setBurst(10.0);
        propsB.getUser().setLimitPerSec(0.001);
        propsB.getOrganization().setBurst(12.0);
        propsB.getOrganization().setLimitPerSec(0.001);

        TokenBucket bucketA = new TokenBucket(redis, metrics);
        TokenBucket bucketB = new TokenBucket(redis, metrics);
        SlidingWindowCounter slidingA = new SlidingWindowCounter(redis, metrics);
        SlidingWindowCounter slidingB = new SlidingWindowCounter(redis, metrics);
        EndpointPolicyMatcher matcher = new EndpointPolicyMatcher();

        // Two completely distinct RateLimitService instances with independent memory
        instanceA = new RateLimitService(bucketA, slidingA, bansA, adaptiveA, propsA, matcher, metrics);
        instanceB = new RateLimitService(bucketB, slidingB, bansB, adaptiveB, propsB, matcher, metrics);
    }

    @AfterEach
    void tearDown() {
        cleanupKeys();
    }

    private void cleanupKeys() {
        Set<String> keys = redis.keys("qg:rl:*");
        if (keys != null && !keys.isEmpty()) {
            redis.delete(keys);
        }
    }

    @Test
    @DisplayName("User cannot bypass limit by alternating requests between Instance A and Instance B")
    void userCannotBypassLimitBySwitchingInstances() {
        String userId = "multi-inst-user-42";
        CheckRequest req = new CheckRequest("10.10.10.1", userId, null, "/api/test", "GET", 1L);

        int allowedA = 0;
        int allowedB = 0;
        int rejectedCount = 0;

        // Total user burst allowed is 10. We send 20 requests alternating between Instance A and Instance B.
        for (int i = 0; i < 20; i++) {
            RateLimitService targetInstance = (i % 2 == 0) ? instanceA : instanceB;
            CheckDecision decision = targetInstance.check(req);
            if (decision.allowed()) {
                if (i % 2 == 0) allowedA++;
                else allowedB++;
            } else {
                rejectedCount++;
                assertEquals("USER", decision.policyType());
            }
        }

        assertEquals(10, allowedA + allowedB, "Both instances combined must strictly enforce the shared quota of 10");
        assertEquals(5, allowedA, "Instance A admitted 5 requests");
        assertEquals(5, allowedB, "Instance B admitted 5 requests");
        assertEquals(10, rejectedCount, "Remaining 10 requests must be rejected across both instances");
    }

    @Test
    @DisplayName("Organization quota is strictly shared when concurrent requests are routed across both instances")
    void organizationQuotaSharedAcrossBothInstancesUnderConcurrentLoad() throws InterruptedException, ExecutionException {
        String orgId = "org-distributed-99";
        int totalRequests = 40;
        int expectedOrgBurst = 12;

        ExecutorService executor = Executors.newFixedThreadPool(20);
        CountDownLatch startLatch = new CountDownLatch(1);

        AtomicInteger totalAllowed = new AtomicInteger(0);
        AtomicInteger totalRejected = new AtomicInteger(0);

        List<Future<?>> futures = new ArrayList<>();
        for (int i = 0; i < totalRequests; i++) {
            final int index = i;
            futures.add(executor.submit(() -> {
                try {
                    startLatch.await();
                    // Even requests go to Instance A, odd requests go to Instance B
                    RateLimitService targetInstance = (index % 2 == 0) ? instanceA : instanceB;
                    CheckRequest req = new CheckRequest(
                            "10.0.0." + (index % 10), "user-" + (index % 5), orgId, "/api/v1/organizations/" + orgId + "/queues", "POST", 1L
                    );
                    CheckDecision d = targetInstance.check(req);
                    if (d.allowed()) {
                        totalAllowed.incrementAndGet();
                    } else {
                        totalRejected.incrementAndGet();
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

        assertEquals(expectedOrgBurst, totalAllowed.get(), "Total allowed requests across both instances must equal Org quota");
        assertEquals(totalRequests - expectedOrgBurst, totalRejected.get(), "Excess requests must be rejected regardless of instance");
    }
}
