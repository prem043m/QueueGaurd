package com.queueguard.ratelimit.service;

import com.queueguard.ratelimit.exception.RedisUnavailableException;

import com.queueguard.ratelimit.config.RateLimitProperties;
import com.queueguard.ratelimit.config.RateLimitProperties.EndpointPolicyConfig;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckDecision;
import com.queueguard.ratelimit.dto.RateLimitDtos.CheckRequest;
import com.queueguard.ratelimit.entity.AdaptiveState;
import com.queueguard.ratelimit.entity.IpBan;
import com.queueguard.ratelimit.limiter.EndpointPolicyMatcher;
import com.queueguard.ratelimit.limiter.MultiBucketResult;
import com.queueguard.ratelimit.limiter.SlidingWindowCounter;
import com.queueguard.ratelimit.limiter.TokenBucket;
import com.queueguard.ratelimit.observability.RateLimitMetrics;
import com.queueguard.ratelimit.repo.AdaptiveStateRepository;
import com.queueguard.ratelimit.repo.IpBanRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RateLimitServiceUnitTest {

    private TokenBucket tokenBucket;
    private SlidingWindowCounter slidingWindowCounter;
    private IpBanRepository bans;
    private AdaptiveStateRepository adaptiveRepo;
    private RateLimitProperties properties;
    private EndpointPolicyMatcher endpointMatcher;
    private RateLimitMetrics metrics;

    private RateLimitService service;

    @BeforeEach
    void setUp() {
        tokenBucket = mock(TokenBucket.class);
        slidingWindowCounter = mock(SlidingWindowCounter.class);
        bans = mock(IpBanRepository.class);
        adaptiveRepo = mock(AdaptiveStateRepository.class);
        properties = new RateLimitProperties();
        endpointMatcher = mock(EndpointPolicyMatcher.class);
        metrics = mock(RateLimitMetrics.class);

        when(bans.findByIp(anyString())).thenReturn(Optional.empty());
        when(adaptiveRepo.findById(1L)).thenReturn(Optional.of(new AdaptiveState()));

        service = new RateLimitService(
                tokenBucket, slidingWindowCounter, bans, adaptiveRepo, properties, endpointMatcher, metrics
        );
    }

    @Test
    @DisplayName("Rejects immediately when IP is banned in repository")
    void rejectsImmediatelyWhenIpIsBanned() {
        IpBan ban = new IpBan();
        ban.setIp("192.168.1.100");
        ban.setBannedUntil(Instant.now().plusSeconds(300));
        ban.setReason("Abusive behavior");
        when(bans.findByIp("192.168.1.100")).thenReturn(Optional.of(ban));

        CheckRequest req = new CheckRequest("192.168.1.100", "user-1", "org-1", "/api/test", "GET", 1L);
        CheckDecision decision = service.check(req);

        assertFalse(decision.allowed());
        assertTrue(decision.banned());
        assertEquals("BAN", decision.policyType());
        assertTrue(decision.retryAfterMs() > 0);
        verify(tokenBucket, never()).evaluate(anyList(), anyLong(), anyLong());
        verify(metrics).recordDecision("rejected", "BAN");
    }

    @Test
    @DisplayName("Allows request when all applicable buckets pass")
    void allowsRequestWhenAllBucketsPass() {
        when(tokenBucket.evaluate(anyList(), anyLong(), anyLong()))
                .thenReturn(MultiBucketResult.allowed(10.0, 20.0, 19.0, 1));

        CheckRequest req = new CheckRequest("192.168.1.1", "user-1", "org-1", "/api/v1/organizations/org-1/queues", "POST", 1L);
        CheckDecision decision = service.check(req);

        assertTrue(decision.allowed());
        assertFalse(decision.banned());
        assertEquals(19.0, decision.remaining());
        verify(metrics).recordDecision("allowed", "NONE");
    }

    @Test
    @DisplayName("Rejects request and specifies rejecting policy when user limit is exceeded")
    void rejectsWhenUserLimitIsExceeded() {
        when(tokenBucket.evaluate(anyList(), anyLong(), anyLong()))
                .thenReturn(MultiBucketResult.rejected("USER", 30.0, 60.0, 2000, 2));

        CheckRequest req = new CheckRequest("192.168.1.1", "user-1", "org-1", "/api/test", "GET", 1L);
        CheckDecision decision = service.check(req);

        assertFalse(decision.allowed());
        assertEquals("USER", decision.policyType());
        assertEquals(0.0, decision.remaining());
        assertEquals(2000, decision.retryAfterMs());
        assertTrue(decision.message().contains("Per-user rate limit exceeded"));
        verify(metrics).recordDecision("rejected", "USER");
    }

    @Test
    @DisplayName("Rejects request when organization limit is exceeded")
    void rejectsWhenOrganizationLimitIsExceeded() {
        when(tokenBucket.evaluate(anyList(), anyLong(), anyLong()))
                .thenReturn(MultiBucketResult.rejected("ORGANIZATION", 100.0, 200.0, 1500, 2));

        CheckRequest req = new CheckRequest("192.168.1.1", "user-1", "org-1", "/api/test", "GET", 1L);
        CheckDecision decision = service.check(req);

        assertFalse(decision.allowed());
        assertEquals("ORGANIZATION", decision.policyType());
        assertTrue(decision.message().contains("Organization rate limit exceeded"));
        verify(metrics).recordDecision("rejected", "ORGANIZATION");
    }

    @Test
    @DisplayName("Includes endpoint policy bucket when endpoint rule matches")
    void includesEndpointPolicyWhenMatched() {
        EndpointPolicyConfig ep = new EndpointPolicyConfig(
                "queue-ops", "POST", "/api/v1/organizations/*/queues/**", 5.0, 10.0, "ORGANIZATION"
        );
        when(endpointMatcher.match(eq("POST"), eq("/api/v1/organizations/org-1/queues"), anyList()))
                .thenReturn(Optional.of(ep));
        when(tokenBucket.evaluate(anyList(), anyLong(), anyLong()))
                .thenReturn(MultiBucketResult.allowed(5.0, 10.0, 9.0, 1));

        CheckRequest req = new CheckRequest("192.168.1.1", "user-1", "org-1", "/api/v1/organizations/org-1/queues", "POST", 1L);
        CheckDecision decision = service.check(req);

        assertTrue(decision.allowed());
        verify(tokenBucket).evaluate(argThat(list ->
                list.stream().anyMatch(b -> b.key().contains("qg:rl:ep:queue-ops:org:org-1"))
        ), eq(1L), anyLong());
    }

    @Test
    @DisplayName("Escalates IP strikes on repeated IP violations until banned")
    void escalatesIpStrikesUntilBanned() {
        when(tokenBucket.evaluate(anyList(), anyLong(), anyLong()))
                .thenReturn(MultiBucketResult.rejected("IP", 10.0, 20.0, 500, 1));

        IpBan existing = new IpBan();
        existing.setIp("10.0.0.1");
        existing.setStrikes(4); // 4 strikes already; next is 5th -> threshold
        when(bans.findByIp("10.0.0.1")).thenReturn(Optional.of(existing));

        CheckRequest req = new CheckRequest("10.0.0.1", null, null, "/api/public", "GET", 1L);
        CheckDecision decision = service.check(req);

        assertFalse(decision.allowed());
        assertTrue(decision.banned());
        assertTrue(decision.message().contains("Banned for 1 minutes"));
        verify(bans).save(argThat(b -> b.getStrikes() == 5 && b.getBannedUntil() != null));
    }

    @Test
    @DisplayName("When Redis fails on critical auth or queue mutation, RedisUnavailableException is thrown")
    void redisOutageThrowsOnCriticalEndpoint() {
        when(tokenBucket.evaluate(anyList(), anyLong(), anyLong()))
                .thenThrow(new RuntimeException("Redis connection refused"));

        CheckRequest authReq = new CheckRequest("10.0.0.1", null, null, "/api/auth/login", "POST", 1L);
        assertThrows(RedisUnavailableException.class, () -> service.check(authReq));

        CheckRequest queueReq = new CheckRequest("10.0.0.1", null, null, "/api/queues/default/messages", "POST", 1L);
        assertThrows(RedisUnavailableException.class, () -> service.check(queueReq));

        CheckRequest orgReq = new CheckRequest("10.0.0.1", null, "org-1", "/api/v1/organizations/org-1/queues", "POST", 1L);
        assertThrows(RedisUnavailableException.class, () -> service.check(orgReq));
    }

    @Test
    @DisplayName("When Redis fails on safe read, degraded pass-through decision is returned")
    void redisOutageAllowsDegradedPassThroughOnSafeRead() {
        when(tokenBucket.evaluate(anyList(), anyLong(), anyLong()))
                .thenThrow(new RuntimeException("Redis connection timeout"));

        CheckRequest getReq = new CheckRequest("10.0.0.1", null, null, "/api/v1/queues", "GET", 1L);
        CheckDecision decision = service.check(getReq);

        assertTrue(decision.allowed(), "Safe read must pass through during Redis outage");
        assertEquals("LOCAL_DEGRADED", decision.policyType());
    }

}
