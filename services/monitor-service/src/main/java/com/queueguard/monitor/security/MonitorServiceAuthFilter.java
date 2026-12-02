package com.queueguard.monitor.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.queueguard.common.dto.ApiResponse;
import com.queueguard.common.security.ServiceJwtUtil;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.security.PublicKey;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class MonitorServiceAuthFilter extends OncePerRequestFilter {

    public static final String VERIFIED_TOKEN_ATTRIBUTE = "qg.monitorServiceToken";

    private static final String AUDIENCE = "queueguard-monitor-service";
    private static final String WORKER_ISSUER = "queueguard:worker-service";
    private static final String WORKER_SERVICE = "worker-service";

    private final ObjectMapper mapper = new ObjectMapper();
    private final PublicKey workerPublicKey;

    public MonitorServiceAuthFilter(
            @Value("${queueguard.monitor-auth.worker-public-key:}") String workerPublicKey) {
        this.workerPublicKey = workerPublicKey == null || workerPublicKey.isBlank()
                ? null : ServiceJwtUtil.publicKeyFromBase64(workerPublicKey);
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return path.equals("/health") || path.startsWith("/actuator")
                || !("POST".equals(request.getMethod()) && path.startsWith("/monitor/"));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!"/monitor/metrics".equals(request.getRequestURI())) {
            deny(response, HttpServletResponse.SC_FORBIDDEN, "Operation is not enabled");
            return;
        }
        if (workerPublicKey == null) {
            deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Service authentication required");
            return;
        }

        String authorization = request.getHeader("Authorization");
        if (authorization == null || !authorization.startsWith("Bearer ")
                || authorization.length() <= "Bearer ".length()) {
            deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Service authentication required");
            return;
        }

        ServiceJwtUtil.VerifiedToken token;
        try {
            token = ServiceJwtUtil.verify(
                    authorization.substring("Bearer ".length()),
                    workerPublicKey,
                    WORKER_ISSUER,
                    WORKER_SERVICE,
                    AUDIENCE,
                    "monitor:metrics:write");
        } catch (IllegalArgumentException e) {
            deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Invalid service authentication");
            return;
        }
        request.setAttribute(VERIFIED_TOKEN_ATTRIBUTE, token);
        chain.doFilter(request, response);
    }

    private void deny(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.getWriter().write(mapper.writeValueAsString(ApiResponse.fail(message)));
    }
}
