package com.queueguard.ratelimit.limiter;

import com.queueguard.ratelimit.config.RateLimitProperties.EndpointPolicyConfig;
import org.springframework.stereotype.Component;
import org.springframework.util.AntPathMatcher;

import java.util.List;
import java.util.Optional;

/**
 * Matches HTTP requests (method + normalized path) against configured endpoint policies.
 */
@Component
public class EndpointPolicyMatcher {

    private final AntPathMatcher pathMatcher = new AntPathMatcher();

    public Optional<EndpointPolicyConfig> match(String method, String path, List<EndpointPolicyConfig> policies) {
        if (policies == null || policies.isEmpty() || path == null) {
            return Optional.empty();
        }
        String reqMethod = method != null ? method.toUpperCase().trim() : "GET";
        for (EndpointPolicyConfig ep : policies) {
            String pMethod = ep.getMethod() != null ? ep.getMethod().toUpperCase().trim() : "*";
            if (!pMethod.equals("*") && !pMethod.equals(reqMethod)) {
                continue;
            }
            if (pathMatcher.match(ep.getPathPattern(), path)) {
                return Optional.of(ep);
            }
        }
        return Optional.empty();
    }
}
