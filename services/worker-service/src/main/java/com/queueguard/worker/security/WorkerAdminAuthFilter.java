package com.queueguard.worker.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.queueguard.common.dto.ApiResponse;
import com.queueguard.common.security.JwtUtil;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/** S2: Restricts /workers/** endpoints to PLATFORM_ADMIN JWTs. */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class WorkerAdminAuthFilter extends OncePerRequestFilter {

    private final ObjectMapper mapper = new ObjectMapper();
    private final JwtUtil jwt;

    @Autowired
    public WorkerAdminAuthFilter(
            @Value("${queueguard.jwt.secret:queueguard-dev-secret-change-me-in-prod-01}") String secret,
            @Value("${queueguard.jwt.ttl-seconds:86400}") long ttlSeconds) {
        this(new JwtUtil(secret, ttlSeconds));
    }

    public WorkerAdminAuthFilter(JwtUtil jwt) {
        this.jwt = jwt;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return !path.startsWith("/workers");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String auth = request.getHeader("Authorization");
        if (auth == null || !auth.startsWith("Bearer ")) {
            deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Missing bearer token");
            return;
        }
        try {
            JwtUtil.JwtClaims claims = jwt.validate(auth.substring(7));
            if (!JwtUtil.isPlatformAdmin(claims)) {
                deny(response, HttpServletResponse.SC_FORBIDDEN, "PLATFORM_ADMIN role required");
                return;
            }
            chain.doFilter(request, response);
        } catch (IllegalArgumentException e) {
            deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Invalid token");
        }
    }

    private void deny(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.getWriter().write(mapper.writeValueAsString(ApiResponse.fail(message)));
    }
}
