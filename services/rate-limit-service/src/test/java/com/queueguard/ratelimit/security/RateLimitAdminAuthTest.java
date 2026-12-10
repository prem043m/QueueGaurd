package com.queueguard.ratelimit.security;

import com.queueguard.common.security.JwtUtil;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;

class RateLimitAdminAuthTest {

    private final JwtUtil jwt = new JwtUtil("queueguard-test-secret-key-12345", 3600);
    private final RateLimitServiceAuthFilter filter = new RateLimitServiceAuthFilter("", "", jwt);

    @Test
    void rejectsNonPlatformAdminAndAllowsPlatformAdminOnBansEndpoint() throws Exception {
        String userToken = jwt.issue("user@example.com", Map.of("uid", "2", "platformRole", "USER"));
        MockHttpServletRequest forbidden = new MockHttpServletRequest("GET", "/ratelimit/bans");
        forbidden.setRequestURI("/ratelimit/bans");
        forbidden.addHeader("Authorization", "Bearer " + userToken);
        MockHttpServletResponse forbiddenRes = new MockHttpServletResponse();
        filter.doFilter(forbidden, forbiddenRes, (r, s) -> fail("Should not proceed"));
        assertEquals(403, forbiddenRes.getStatus());

        String adminToken = jwt.issue("admin@example.com", Map.of("uid", "1", "platformRole", "PLATFORM_ADMIN"));
        MockHttpServletRequest allowed = new MockHttpServletRequest("GET", "/ratelimit/bans");
        allowed.setRequestURI("/ratelimit/bans");
        allowed.addHeader("Authorization", "Bearer " + adminToken);
        MockHttpServletResponse allowedRes = new MockHttpServletResponse();
        AtomicBoolean invoked = new AtomicBoolean();
        filter.doFilter(allowed, allowedRes, (r, s) -> invoked.set(true));
        assertTrue(invoked.get());
        assertEquals(200, allowedRes.getStatus());
    }
}
