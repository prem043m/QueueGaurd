package com.queueguard.worker.security;

import com.queueguard.common.security.JwtUtil;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;

class WorkerAdminAuthFilterTest {

    private final JwtUtil jwt = new JwtUtil("queueguard-test-secret-key-12345", 3600);
    private final WorkerAdminAuthFilter filter = new WorkerAdminAuthFilter(jwt);

    @Test
    void rejectsUnauthenticatedAndNonPlatformAdminOnWorkerPause() throws Exception {
        MockHttpServletRequest unauth = new MockHttpServletRequest("POST", "/workers/pause");
        unauth.setRequestURI("/workers/pause");
        MockHttpServletResponse unauthRes = new MockHttpServletResponse();
        filter.doFilter(unauth, unauthRes, (req, res) -> fail("Should not proceed"));
        assertEquals(401, unauthRes.getStatus());

        String orgAdminToken = jwt.issue("orgadmin@example.com", Map.of("uid", "2", "platformRole", "USER"));
        MockHttpServletRequest forbidden = new MockHttpServletRequest("POST", "/workers/pause");
        forbidden.setRequestURI("/workers/pause");
        forbidden.addHeader("Authorization", "Bearer " + orgAdminToken);
        MockHttpServletResponse forbiddenRes = new MockHttpServletResponse();
        filter.doFilter(forbidden, forbiddenRes, (req, res) -> fail("Should not proceed"));
        assertEquals(403, forbiddenRes.getStatus());
    }

    @Test
    void allowsPlatformAdminOnWorkerControls() throws Exception {
        String adminToken = jwt.issue("admin@example.com", Map.of("uid", "1", "platformRole", "PLATFORM_ADMIN"));
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/workers/pause");
        req.setRequestURI("/workers/pause");
        req.addHeader("Authorization", "Bearer " + adminToken);
        MockHttpServletResponse res = new MockHttpServletResponse();
        AtomicBoolean invoked = new AtomicBoolean();
        filter.doFilter(req, res, (r, s) -> invoked.set(true));
        assertTrue(invoked.get());
        assertEquals(200, res.getStatus());
    }
}
