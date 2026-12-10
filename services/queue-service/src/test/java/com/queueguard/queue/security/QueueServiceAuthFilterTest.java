package com.queueguard.queue.security;

import com.queueguard.common.security.JwtUtil;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;

class QueueServiceAuthFilterTest {

    private final JwtUtil jwt = new JwtUtil("queueguard-test-secret-key-12345", 3600);
    private final QueueServiceAuthFilter filter = new QueueServiceAuthFilter(jwt);

    @Test
    void rejectsNonPlatformAdminOnInfrastructureQueues() throws Exception {
        String userToken = jwt.issue("orgadmin@example.com", Map.of("uid", "2", "platformRole", "USER"));
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/queues");
        req.setRequestURI("/queues");
        req.addHeader("Authorization", "Bearer " + userToken);
        MockHttpServletResponse res = new MockHttpServletResponse();
        filter.doFilter(req, res, (r, s) -> fail("Should not proceed"));
        assertEquals(403, res.getStatus());
    }

    @Test
    void allowsPlatformAdminOnInfrastructureQueues() throws Exception {
        String adminToken = jwt.issue("admin@example.com", Map.of("uid", "1", "platformRole", "PLATFORM_ADMIN"));
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/queues");
        req.setRequestURI("/queues");
        req.addHeader("Authorization", "Bearer " + adminToken);
        MockHttpServletResponse res = new MockHttpServletResponse();
        AtomicBoolean invoked = new AtomicBoolean();
        filter.doFilter(req, res, (r, s) -> invoked.set(true));
        assertTrue(invoked.get());
        assertEquals(200, res.getStatus());
    }
}
