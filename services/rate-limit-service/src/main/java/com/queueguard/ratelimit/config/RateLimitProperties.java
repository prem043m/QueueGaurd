package com.queueguard.ratelimit.config;

import jakarta.annotation.PostConstruct;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Strongly typed, validated rate limit configuration properties.
 */
@Component
@ConfigurationProperties(prefix = "queueguard.ratelimit")
public class RateLimitProperties {

    private boolean enabled = true;
    private String defaultAlgorithm = "TOKEN_BUCKET";

    private PolicyConfig ip = new PolicyConfig(10.0, 20.0);
    private PolicyConfig user = new PolicyConfig(30.0, 60.0);
    private PolicyConfig organization = new PolicyConfig(100.0, 200.0);

    private List<EndpointPolicyConfig> endpoints = new ArrayList<>();
    private Map<String, PolicyConfig> userTiers = new HashMap<>();
    private Map<String, PolicyConfig> orgTiers = new HashMap<>();

    private int strikeBanThreshold = 5;
    private long banBaseMinutes = 1;
    private long banMaxMinutes = 60;
    private long strikeDecaySec = 60;
    private boolean failOpenOnRedisError = true;

    public RateLimitProperties() {
        // Sensible default endpoint policies
        // Queue operations endpoint policy: protect sensitive queue management operations
        endpoints.add(new EndpointPolicyConfig(
                "qms-queues",
                "*",
                "/api/v1/organizations/*/queues/**",
                50.0,
                100.0,
                "ORGANIZATION"
        ));
        // Auth endpoints (login / register): tighter per-IP protection against credential attacks
        endpoints.add(new EndpointPolicyConfig(
                "auth-endpoints",
                "POST",
                "/api/auth/**",
                5.0,
                10.0,
                "IP"
        ));
    }

    @PostConstruct
    public void validate() {
        validatePolicy("ip", ip);
        validatePolicy("user", user);
        validatePolicy("organization", organization);
        if (endpoints != null) {
            for (EndpointPolicyConfig ep : endpoints) {
                if (ep.getId() == null || ep.getId().isBlank()) {
                    throw new IllegalArgumentException("Endpoint policy id must not be blank");
                }
                if (ep.getPathPattern() == null || ep.getPathPattern().isBlank()) {
                    throw new IllegalArgumentException("Endpoint policy pathPattern must not be blank for " + ep.getId());
                }
                if (ep.getLimitPerSec() <= 0) {
                    throw new IllegalArgumentException("Endpoint limitPerSec must be positive for " + ep.getId());
                }
                if (ep.getBurst() < 1) {
                    throw new IllegalArgumentException("Endpoint burst must be >= 1 for " + ep.getId());
                }
            }
        }
    }

    private void validatePolicy(String name, PolicyConfig p) {
        if (p == null) {
            throw new IllegalArgumentException("Rate limit policy config for " + name + " cannot be null");
        }
        if (p.getLimitPerSec() <= 0) {
            throw new IllegalArgumentException("Rate limit limitPerSec for " + name + " must be > 0, got " + p.getLimitPerSec());
        }
        if (p.getBurst() < 1) {
            throw new IllegalArgumentException("Rate limit burst for " + name + " must be >= 1, got " + p.getBurst());
        }
    }

    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }

    public String getDefaultAlgorithm() { return defaultAlgorithm; }
    public void setDefaultAlgorithm(String defaultAlgorithm) { this.defaultAlgorithm = defaultAlgorithm; }

    public PolicyConfig getIp() { return ip; }
    public void setIp(PolicyConfig ip) { this.ip = ip; }

    public PolicyConfig getUser() { return user; }
    public void setUser(PolicyConfig user) { this.user = user; }

    public PolicyConfig getOrganization() { return organization; }
    public void setOrganization(PolicyConfig organization) { this.organization = organization; }

    public List<EndpointPolicyConfig> getEndpoints() { return endpoints; }
    public void setEndpoints(List<EndpointPolicyConfig> endpoints) { this.endpoints = endpoints; }

    public Map<String, PolicyConfig> getUserTiers() { return userTiers; }
    public void setUserTiers(Map<String, PolicyConfig> userTiers) { this.userTiers = userTiers; }

    public Map<String, PolicyConfig> getOrgTiers() { return orgTiers; }
    public void setOrgTiers(Map<String, PolicyConfig> orgTiers) { this.orgTiers = orgTiers; }

    public int getStrikeBanThreshold() { return strikeBanThreshold; }
    public void setStrikeBanThreshold(int strikeBanThreshold) { this.strikeBanThreshold = strikeBanThreshold; }

    public long getBanBaseMinutes() { return banBaseMinutes; }
    public void setBanBaseMinutes(long banBaseMinutes) { this.banBaseMinutes = banBaseMinutes; }

    public long getBanMaxMinutes() { return banMaxMinutes; }
    public void setBanMaxMinutes(long banMaxMinutes) { this.banMaxMinutes = banMaxMinutes; }

    public long getStrikeDecaySec() { return strikeDecaySec; }
    public void setStrikeDecaySec(long strikeDecaySec) { this.strikeDecaySec = strikeDecaySec; }

    public boolean isFailOpenOnRedisError() { return failOpenOnRedisError; }
    public void setFailOpenOnRedisError(boolean failOpenOnRedisError) { this.failOpenOnRedisError = failOpenOnRedisError; }

    public static class PolicyConfig {
        private double limitPerSec;
        private double burst;

        public PolicyConfig() {}
        public PolicyConfig(double limitPerSec, double burst) {
            this.limitPerSec = limitPerSec;
            this.burst = burst;
        }

        public double getLimitPerSec() { return limitPerSec; }
        public void setLimitPerSec(double limitPerSec) { this.limitPerSec = limitPerSec; }
        public double getBurst() { return burst; }
        public void setBurst(double burst) { this.burst = burst; }
    }

    public static class EndpointPolicyConfig {
        private String id;
        private String method = "*";
        private String pathPattern;
        private double limitPerSec;
        private double burst;
        private String dimension = "ORGANIZATION"; // USER, ORGANIZATION, or IP

        public EndpointPolicyConfig() {}
        public EndpointPolicyConfig(String id, String method, String pathPattern, double limitPerSec, double burst, String dimension) {
            this.id = id;
            this.method = method;
            this.pathPattern = pathPattern;
            this.limitPerSec = limitPerSec;
            this.burst = burst;
            this.dimension = dimension;
        }

        public String getId() { return id; }
        public void setId(String id) { this.id = id; }
        public String getMethod() { return method; }
        public void setMethod(String method) { this.method = method; }
        public String getPathPattern() { return pathPattern; }
        public void setPathPattern(String pathPattern) { this.pathPattern = pathPattern; }
        public double getLimitPerSec() { return limitPerSec; }
        public void setLimitPerSec(double limitPerSec) { this.limitPerSec = limitPerSec; }
        public double getBurst() { return burst; }
        public void setBurst(double burst) { this.burst = burst; }
        public String getDimension() { return dimension; }
        public void setDimension(String dimension) { this.dimension = dimension; }
    }
}
