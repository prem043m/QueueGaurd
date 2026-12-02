package com.queueguard.ratelimit.limiter;

import com.queueguard.ratelimit.config.RateLimitProperties.EndpointPolicyConfig;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;

class EndpointPolicyMatcherTest {

    private final EndpointPolicyMatcher matcher = new EndpointPolicyMatcher();

    @Test
    @DisplayName("Matches exact method and Ant wildcard path pattern")
    void matchesExactMethodAndAntPattern() {
        EndpointPolicyConfig config = new EndpointPolicyConfig(
                "queue-ops", "POST", "/api/v1/organizations/*/queues/**", 10.0, 20.0, "ORGANIZATION"
        );

        Optional<EndpointPolicyConfig> match = matcher.match(
                "POST", "/api/v1/organizations/42/queues/active/entries", List.of(config)
        );

        assertTrue(match.isPresent());
        assertEquals("queue-ops", match.get().getId());
    }

    @Test
    @DisplayName("Rejects request when HTTP method does not match")
    void rejectsWhenMethodDoesNotMatch() {
        EndpointPolicyConfig config = new EndpointPolicyConfig(
                "auth-login", "POST", "/api/auth/login", 5.0, 10.0, "IP"
        );

        Optional<EndpointPolicyConfig> match = matcher.match(
                "GET", "/api/auth/login", List.of(config)
        );

        assertFalse(match.isPresent());
    }

    @Test
    @DisplayName("Matches wildcard HTTP method for any verb")
    void matchesWildcardHttpMethod() {
        EndpointPolicyConfig config = new EndpointPolicyConfig(
                "admin-any", "*", "/api/admin/**", 2.0, 5.0, "USER"
        );

        assertTrue(matcher.match("DELETE", "/api/admin/users/1", List.of(config)).isPresent());
        assertTrue(matcher.match("GET", "/api/admin/metrics", List.of(config)).isPresent());
        assertTrue(matcher.match("POST", "/api/admin/reload", List.of(config)).isPresent());
    }

    @Test
    @DisplayName("Returns empty when no policy matches the request path")
    void returnsEmptyWhenNoPolicyMatches() {
        EndpointPolicyConfig config = new EndpointPolicyConfig(
                "auth-login", "POST", "/api/auth/login", 5.0, 10.0, "IP"
        );

        Optional<EndpointPolicyConfig> match = matcher.match(
                "POST", "/api/other/endpoint", List.of(config)
        );

        assertFalse(match.isPresent());
    }

    @Test
    @DisplayName("Returns empty when policy list is null or empty")
    void returnsEmptyWhenPolicyListNullOrEmpty() {
        assertFalse(matcher.match("GET", "/api/test", null).isPresent());
        assertFalse(matcher.match("GET", "/api/test", List.of()).isPresent());
    }
}
