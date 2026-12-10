package com.queueguard.monitor.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.queueguard.common.dto.ApiResponse;
import com.queueguard.common.security.JwtUtil;
import com.queueguard.common.security.ServiceJwtUtil;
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
import java.security.PublicKey;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class MonitorServiceAuthFilter extends OncePerRequestFilter {

    public static final String VERIFIED_TOKEN_ATTRIBUTE = "qg.monitorServiceToken";
    public static final String USER_SUBJECT_ATTRIBUTE = "qg.monitorUserSubject";

    private static final String AUDIENCE = "queueguard-monitor-service";
    private static final String WORKER_ISSUER = "queueguard:worker-service";
    private static final String WORKER_SERVICE = "worker-service";

    private final ObjectMapper mapper = new ObjectMapper();
    private final PublicKey workerPublicKey;
    private final JwtUtil userJwt;

    public MonitorServiceAuthFilter(String workerPublicKey) {
        this(workerPublicKey, null);
    }

    @Autowired
    public MonitorServiceAuthFilter(
            @Value("${queueguard.monitor-auth.worker-public-key:}") String workerPublicKey,
            @Value("${queueguard.jwt.secret:queueguard-dev-secret-change-me-in-prod-01}") String jwtSecret,
            @Value("${queueguard.jwt.ttl-seconds:86400}") long jwtTtlSeconds) {
        this(workerPublicKey, new JwtUtil(jwtSecret, jwtTtlSeconds));
    }

    public MonitorServiceAuthFilter(String workerPublicKey, JwtUtil userJwt) {
        this.workerPublicKey = workerPublicKey == null || workerPublicKey.isBlank()
                ? null : ServiceJwtUtil.publicKeyFromBase64(workerPublicKey);
        this.userJwt = userJwt;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return path.equals("/health") || path.startsWith("/actuator")
                || !path.startsWith("/monitor/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String method = request.getMethod();
        String path = request.getRequestURI();

        if ("GET".equals(method)) {
            if (userJwt == null) {
                deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Authentication required");
                return;
            }
            String authorization = request.getHeader("Authorization");
            if (authorization == null || !authorization.startsWith("Bearer ")
                    || authorization.length() <= "Bearer ".length()) {
                deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Missing bearer token");
                return;
            }
            try {
                JwtUtil.JwtClaims claims = userJwt.validate(authorization.substring("Bearer ".length()));
                if ("/monitor/prometheus/query".equals(path) && !JwtUtil.isPlatformAdmin(claims)) {
                    deny(response, HttpServletResponse.SC_FORBIDDEN, "PLATFORM_ADMIN role required");
                    return;
                }
                request.setAttribute(USER_SUBJECT_ATTRIBUTE, claims.subject());
                chain.doFilter(request, response);
            } catch (IllegalArgumentException e) {
                deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Invalid bearer token");
            }
            return;
        }

        if (!"POST".equals(method) || !"/monitor/metrics".equals(path)) {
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
