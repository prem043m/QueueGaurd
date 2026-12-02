package com.queueguard.ratelimit.service;

import com.queueguard.ratelimit.exception.RedisUnavailableException;

import com.queueguard.common.exception.NotFoundException;
import com.queueguard.ratelimit.config.RateLimitProperties;
import com.queueguard.ratelimit.config.RateLimitProperties.EndpointPolicyConfig;
import com.queueguard.ratelimit.config.RateLimitProperties.PolicyConfig;
import com.queueguard.ratelimit.dto.RateLimitDtos.*;
import com.queueguard.ratelimit.entity.AdaptiveState;
import com.queueguard.ratelimit.entity.IpBan;
import com.queueguard.ratelimit.limiter.BucketSpec;
import com.queueguard.ratelimit.limiter.EndpointPolicyMatcher;
import com.queueguard.ratelimit.limiter.MultiBucketResult;
import com.queueguard.ratelimit.limiter.RateLimiterAlgorithm;
import com.queueguard.ratelimit.limiter.SlidingWindowCounter;
import com.queueguard.ratelimit.limiter.TokenBucket;
import com.queueguard.ratelimit.observability.RateLimitMetrics;
import com.queueguard.ratelimit.repo.AdaptiveStateRepository;
import com.queueguard.ratelimit.repo.IpBanRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Adaptive, multi-tenant distributed rate-limiting service.
 * Supports Per-IP, Per-User, Per-Organization, and Endpoint-specific policies.
 * Evaluates all applicable policies atomically in Redis via atomic multi-key Lua scripts.
 */
@Service
public class RateLimitService {

    private static final Logger log = LoggerFactory.getLogger(RateLimitService.class);
    private static final double EWMA_ALPHA = 0.3;

    private final TokenBucket tokenBucket;
    private final SlidingWindowCounter slidingWindowCounter;
    private final IpBanRepository bans;
    private final AdaptiveStateRepository adaptiveRepo;
    private final RateLimitProperties properties;
    private final EndpointPolicyMatcher endpointMatcher;
    private final RateLimitMetrics metrics;

    public RateLimitService(TokenBucket tokenBucket,
                            SlidingWindowCounter slidingWindowCounter,
                            IpBanRepository bans,
                            AdaptiveStateRepository adaptiveRepo,
                            RateLimitProperties properties,
                            EndpointPolicyMatcher endpointMatcher,
                            RateLimitMetrics metrics) {
        this.tokenBucket = tokenBucket;
        this.slidingWindowCounter = slidingWindowCounter;
        this.bans = bans;
        this.adaptiveRepo = adaptiveRepo;
        this.properties = properties;
        this.endpointMatcher = endpointMatcher;
        this.metrics = metrics;
    }

    // ------------------------------------------------------------------ enforcement

    @Transactional
    public CheckDecision check(CheckRequest req) {
        long startTime = System.nanoTime();
        metrics.recordEvaluation("attempt");
        try {
            Instant now = Instant.now();
            long nowMs = now.toEpochMilli();
            double multiplier = currentMultiplier();
            long cost = req.cost() == null || req.cost() < 1 ? 1 : req.cost();

            IpBan record = bans.findByIp(req.ip()).orElse(null);

            // 1) Hard IP ban wins over everything.
            if (record != null && record.isBannedAt(now)) {
                long retryMs = Math.max(1000, record.getBannedUntil().toEpochMilli() - now.toEpochMilli());
                metrics.recordDecision("rejected", "BAN");
                long resetSec = Math.max(1, (retryMs + 999) / 1000);
                return new CheckDecision(false, req.ip(), req.userId(), req.orgId(), "BAN",
                        effLimit(properties.getIp().getLimitPerSec(), multiplier),
                        effBurst(properties.getIp().getBurst(), multiplier),
                        0.0, resetSec, retryMs, multiplier, true,
                        "IP temporarily banned until " + record.getBannedUntil());
            }

            // 2) Collect all applicable bucket specifications
            List<BucketSpec> buckets = new ArrayList<>();

            // A. Per-IP policy
            double ipLimit = effLimit(properties.getIp().getLimitPerSec(), multiplier);
            double ipBurst = effBurst(properties.getIp().getBurst(), multiplier);
            buckets.add(new BucketSpec("qg:rl:ip:" + req.ip(), "IP", ipBurst, ipLimit));

            // B. Per-User policy (if authenticated user is present)
            if (req.userId() != null && !req.userId().isBlank()) {
                double uLimit = effLimit(getUserLimit(req.userId()), multiplier);
                double uBurst = effBurst(getUserBurst(req.userId()), multiplier);
                buckets.add(new BucketSpec("qg:rl:user:" + req.userId(), "USER", uBurst, uLimit));
            }

            // C. Per-Organization policy (if tenant is present)
            if (req.orgId() != null && !req.orgId().isBlank()) {
                double orgLimit = effLimit(getOrgLimit(req.orgId()), multiplier);
                double orgBurst = effBurst(getOrgBurst(req.orgId()), multiplier);
                buckets.add(new BucketSpec("qg:rl:org:" + req.orgId(), "ORGANIZATION", orgBurst, orgLimit));
            }

            // D. Endpoint-specific policy
            Optional<EndpointPolicyConfig> epOpt = endpointMatcher.match(req.method(), req.path(), properties.getEndpoints());
            if (epOpt.isPresent()) {
                EndpointPolicyConfig ep = epOpt.get();
                String subject = resolveEndpointSubject(ep.getDimension(), req);
                String epKey = "qg:rl:ep:" + ep.getId() + ":" + subject;
                double epLimit = effLimit(ep.getLimitPerSec(), multiplier);
                double epBurst = effBurst(ep.getBurst(), multiplier);
                buckets.add(new BucketSpec(epKey, "ENDPOINT:" + ep.getId(), epBurst, epLimit));
            }

            // 3) Atomic evaluation via chosen algorithm with resilient failure policy
            RateLimiterAlgorithm algorithm = getAlgorithm();
            MultiBucketResult result;
            try {
                result = algorithm.evaluate(buckets, cost, nowMs);
            } catch (Exception ex) {
                metrics.recordAlgorithmEvaluation(algorithm.name(), "error");
                boolean critical = isCriticalEndpoint(req.method(), req.path());
                String mode = critical ? "fail_closed" : "fail_open";
                metrics.recordDegradedMode(mode, "redis_unavailable");
                try (var c1 = MDC.putCloseable("component", "rate-limit-service");
                     var c2 = MDC.putCloseable("operation", "rate_limit_check");
                     var c3 = MDC.putCloseable("outcome", mode);
                     var c4 = MDC.putCloseable("reason", "redis_unavailable");
                     var c5 = MDC.putCloseable("algorithm", algorithm.name())) {
                    log.warn("Redis rate limiter evaluation failed for {} {}: {}", req.method(), req.path(), ex.getMessage());
                }
                if (critical) {
                    throw new RedisUnavailableException("Redis rate limit storage unavailable for critical endpoint", ex);
                }
                metrics.recordDecision("allowed", "LOCAL_DEGRADED");
                return new CheckDecision(true, req.ip(), req.userId(), req.orgId(), "LOCAL_DEGRADED",
                        properties.getIp().getLimitPerSec(), properties.getIp().getBurst(), 1.0, 1, 0, 1.0, false,
                        "Degraded rate limit pass-through");
            }

            if (!result.allowed()) {
                metrics.recordAlgorithmEvaluation(algorithm.name(), "rejected");
                String message;
                boolean banned = false;
                if ("IP".equals(result.rejectedPolicy())) {
                    String strikeMsg = registerStrike(req.ip(), record, now);
                    if (strikeMsg != null) {
                        banned = true;
                        message = strikeMsg;
                    } else {
                        message = "Per-IP rate limit exceeded";
                    }
                } else if ("USER".equals(result.rejectedPolicy())) {
                    message = "Per-user rate limit exceeded for user " + req.userId();
                } else if ("ORGANIZATION".equals(result.rejectedPolicy())) {
                    message = "Organization rate limit exceeded for organization " + req.orgId();
                } else {
                    message = "Rate limit exceeded for policy " + result.rejectedPolicy();
                }

                metrics.recordDecision("rejected", result.rejectedPolicy());
                return new CheckDecision(false, req.ip(), req.userId(), req.orgId(), result.rejectedPolicy(),
                        result.limit(), result.burst(), 0.0, result.resetSeconds(),
                        Math.max(50, result.retryAfterMs()), multiplier, banned, message);
            }

            // 4) Allowed: decay strikes for well-behaved IP and report OK
            decayStrikes(record, now);
            metrics.recordAlgorithmEvaluation(algorithm.name(), "allowed");
            metrics.recordDecision("allowed", "NONE");

            return new CheckDecision(true, req.ip(), req.userId(), req.orgId(), "NONE",
                    result.limit(), result.burst(), result.remaining(), result.resetSeconds(), 0,
                    multiplier, false, "OK");
        } finally {
            metrics.recordDuration(Duration.ofNanos(System.nanoTime() - startTime));
        }
    }

    private String resolveEndpointSubject(String dimension, CheckRequest req) {
        if ("USER".equalsIgnoreCase(dimension) && req.userId() != null && !req.userId().isBlank()) {
            return "user:" + req.userId();
        } else if ("ORGANIZATION".equalsIgnoreCase(dimension) && req.orgId() != null && !req.orgId().isBlank()) {
            return "org:" + req.orgId();
        } else {
            return "ip:" + req.ip();
        }
    }

    private RateLimiterAlgorithm getAlgorithm() {
        if ("SLIDING_WINDOW".equalsIgnoreCase(properties.getDefaultAlgorithm())) {
            return slidingWindowCounter;
        }
        return tokenBucket;
    }

    private double getUserLimit(String userId) {
        PolicyConfig tier = properties.getUserTiers().get(userId);
        return tier != null ? tier.getLimitPerSec() : properties.getUser().getLimitPerSec();
    }

    private double getUserBurst(String userId) {
        PolicyConfig tier = properties.getUserTiers().get(userId);
        return tier != null ? tier.getBurst() : properties.getUser().getBurst();
    }

    private double getOrgLimit(String orgId) {
        PolicyConfig tier = properties.getOrgTiers().get(orgId);
        return tier != null ? tier.getLimitPerSec() : properties.getOrganization().getLimitPerSec();
    }

    private double getOrgBurst(String orgId) {
        PolicyConfig tier = properties.getOrgTiers().get(orgId);
        return tier != null ? tier.getBurst() : properties.getOrganization().getBurst();
    }

    // ------------------------------------------------------------------ strikes & bans

    private String registerStrike(String ip, IpBan record, Instant now) {
        IpBan ban = record == null ? new IpBan() : record;
        if (ban.getIp() == null) {
            ban.setIp(ip);
        }
        if (ban.getLastStrikeAt() != null && ban.getLastStrikeAt().isBefore(now.minusSeconds(properties.getStrikeDecaySec()))) {
            ban.setStrikes(Math.max(0, ban.getStrikes() - 1));
        }
        ban.setStrikes(ban.getStrikes() + 1);
        ban.setLastStrikeAt(now);
        ban.setUpdatedAt(now);

        if (ban.getStrikes() >= properties.getStrikeBanThreshold()) {
            long over = ban.getStrikes() - properties.getStrikeBanThreshold();
            long minutes = Math.min(properties.getBanMaxMinutes(), properties.getBanBaseMinutes() * (1L << Math.min(over, 10)));
            ban.setBannedUntil(now.plusSeconds(minutes * 60));
            ban.setReason("Exceeded per-IP rate limit " + ban.getStrikes() + " times");
            bans.save(ban);
            log.warn("IP {} banned for {} minutes after {} strikes", ip, minutes, ban.getStrikes());
            return "Banned for " + minutes + " minutes after " + ban.getStrikes() + " violations";
        }
        bans.save(ban);
        return null;
    }

    private void decayStrikes(IpBan record, Instant now) {
        if (record != null && record.getStrikes() > 0
                && record.getLastStrikeAt() != null
                && record.getLastStrikeAt().isBefore(now.minusSeconds(properties.getStrikeDecaySec()))) {
            record.setStrikes(Math.max(0, record.getStrikes() - 1));
            record.setUpdatedAt(now);
            bans.save(record);
        }
    }

    // ------------------------------------------------------------------ adaptivity

    @Transactional
    public AdaptiveView reportLoad(LoadReport report) {
        double load = report.loadScore() == null ? 0.0 : Math.max(0.0, Math.min(1.0, report.loadScore()));
        double target = Math.max(0.2, Math.min(1.5, 1.5 - 1.3 * load));
        AdaptiveState state = loadState();
        double updated = EWMA_ALPHA * target + (1 - EWMA_ALPHA) * state.getMultiplier();
        state.setMultiplier(updated);
        state.setTargetMultiplier(target);
        state.setLoadScore(load);
        state.setUpdatedAt(Instant.now());
        adaptiveRepo.save(state);
        log.info("Adaptive limits: load={} -> target={} multiplier={} (queueDepth={}, inFlight={}, errorRate={})",
                String.format("%.2f", load), String.format("%.2f", target), String.format("%.2f", updated),
                report.queueDepth(), report.inFlight(), report.errorRate());
        return toAdaptiveView(state);
    }

    @Transactional(readOnly = true)
    public AdaptiveView adaptive() {
        return toAdaptiveView(loadState());
    }

    private AdaptiveState loadState() {
        return adaptiveRepo.findById(1L).orElseGet(() -> {
            AdaptiveState s = new AdaptiveState();
            return adaptiveRepo.save(s);
        });
    }

    private double currentMultiplier() {
        return adaptiveRepo.findById(1L).map(AdaptiveState::getMultiplier).orElse(1.0);
    }

    private double effLimit(double limit, double multiplier) {
        return Math.max(0.5, limit * multiplier);
    }

    private double effBurst(double burst, double multiplier) {
        return Math.max(1.0, Math.round(burst * multiplier));
    }

    // ------------------------------------------------------------------ admin

    @Transactional
    public BanView ban(String ip, long minutes, String reason) {
        IpBan record = bans.findByIp(ip).orElseGet(IpBan::new);
        record.setIp(ip);
        record.setBannedUntil(Instant.now().plusSeconds(Math.max(1, minutes) * 60));
        record.setReason(reason == null ? "manual ban" : reason);
        record.setStrikes(Math.max(record.getStrikes(), properties.getStrikeBanThreshold()));
        record.setUpdatedAt(Instant.now());
        bans.save(record);
        log.warn("IP {} manually banned for {} minutes: {}", ip, minutes, record.getReason());
        return toBanView(record);
    }

    @Transactional
    public void unban(String ip) {
        IpBan record = bans.findByIp(ip).orElseThrow(() -> new NotFoundException("No ban record for " + ip));
        record.setBannedUntil(null);
        record.setStrikes(0);
        record.setReason(null);
        record.setUpdatedAt(Instant.now());
        bans.save(record);
    }

    @Transactional(readOnly = true)
    public BanListResponse activeBans() {
        List<BanView> list = bans.findByBannedUntilAfter(Instant.now()).stream().map(this::toBanView).toList();
        return new BanListResponse(list.size(), list);
    }

    @Transactional(readOnly = true)
    public IpStateView ipState(String ip) {
        IpBan record = bans.findByIp(ip).orElse(null);
        double multiplier = currentMultiplier();
        TokenBucket.Result probe = tokenBucket.consume("qg:rl:ip:" + ip,
                effBurst(properties.getIp().getBurst(), multiplier),
                effLimit(properties.getIp().getLimitPerSec(), multiplier), 0);
        return new IpStateView(ip,
                record == null ? 0 : record.getStrikes(),
                record != null && record.isBannedAt(Instant.now()),
                record == null || record.getBannedUntil() == null ? null : record.getBannedUntil().toString(),
                probe.remainingTokens(),
                String.format("%.2f", multiplier));
    }

    private BanView toBanView(IpBan b) {
        return new BanView(b.getIp(), b.getStrikes(),
                b.getBannedUntil() == null ? null : b.getBannedUntil().toString(),
                b.getReason(), b.getUpdatedAt().toString());
    }

    private AdaptiveView toAdaptiveView(AdaptiveState s) {
        return new AdaptiveView(s.getMultiplier(), s.getTargetMultiplier(), s.getLoadScore(),
                properties.getIp().getLimitPerSec(), properties.getIp().getLimitPerSec() * s.getMultiplier(),
                s.getUpdatedAt().toString());
    }

    public static boolean isCriticalEndpoint(String method, String path) {
        if (method == null || path == null) return true;
        String m = method.toUpperCase();
        if (m.equals("POST") && (path.startsWith("/api/auth") || path.startsWith("/auth"))) {
            return true;
        }
        if ((m.equals("POST") || m.equals("PUT") || m.equals("DELETE"))
                && (path.contains("/organizations/") || path.contains("/queues/"))) {
            return true;
        }
        if (m.equals("POST") && path.endsWith("/messages")) {
            return true;
        }
        return false;
    }

}
