package com.queueguard.ratelimit.security;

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
public class RateLimitServiceAuthFilter extends OncePerRequestFilter {

    public static final String VERIFIED_TOKEN_ATTRIBUTE = "qg.rateLimitServiceToken";

    private static final String AUDIENCE = "queueguard-rate-limit-service";
    private static final String GATEWAY_ISSUER = "queueguard:api-gateway";
    private static final String MONITOR_ISSUER = "queueguard:monitor-service";
    private static final String GATEWAY_SERVICE = "api-gateway";
    private static final String MONITOR_SERVICE = "monitor-service";

    private final ObjectMapper mapper = new ObjectMapper();
    private final PublicKey gatewayPublicKey;
    private final PublicKey monitorPublicKey;
    private final JwtUtil userJwt;

    public RateLimitServiceAuthFilter(String gatewayPublicKey, String monitorPublicKey) {
        this(gatewayPublicKey, monitorPublicKey, null);
    }

    @Autowired
    public RateLimitServiceAuthFilter(
            @Value("${queueguard.ratelimit.service-auth.gateway-public-key:}") String gatewayPublicKey,
            @Value("${queueguard.ratelimit.service-auth.monitor-public-key:}") String monitorPublicKey,
            @Value("${queueguard.jwt.secret:queueguard-dev-secret-change-me-in-prod-01}") String jwtSecret,
            @Value("${queueguard.jwt.ttl-seconds:86400}") long jwtTtlSeconds) {
        this(gatewayPublicKey, monitorPublicKey, new JwtUtil(jwtSecret, jwtTtlSeconds));
    }

    public RateLimitServiceAuthFilter(String gatewayPublicKey, String monitorPublicKey, JwtUtil userJwt) {
        this.gatewayPublicKey = parseKey(gatewayPublicKey);
        this.monitorPublicKey = parseKey(monitorPublicKey);
        this.userJwt = userJwt;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return path.equals("/health") || path.startsWith("/actuator")
                || !(path.equals("/ratelimit") || path.startsWith("/ratelimit/"));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = request.getRequestURI();
        String method = request.getMethod();

        if ("POST".equals(method) && "/ratelimit/check".equals(path)) {
            authorize(request, response, chain, gatewayPublicKey, GATEWAY_ISSUER, GATEWAY_SERVICE,
                    "ratelimit:check");
            return;
        }
        if ("POST".equals(method) && "/ratelimit/load".equals(path)) {
            authorize(request, response, chain, monitorPublicKey, MONITOR_ISSUER, MONITOR_SERVICE,
                    "ratelimit:load");
            return;
        }

        // S4: Admin management endpoints require PLATFORM_ADMIN user JWT
        if (isAdminManagementRoute(method, path)) {
            if (userJwt == null) {
                deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Authentication required");
                return;
            }
            String authorization = request.getHeader("Authorization");
            if (authorization == null || !authorization.startsWith("Bearer ")) {
                deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Missing bearer token");
                return;
            }
            try {
                JwtUtil.JwtClaims claims = userJwt.validate(authorization.substring("Bearer ".length()));
                if (!JwtUtil.isPlatformAdmin(claims)) {
                    deny(response, HttpServletResponse.SC_FORBIDDEN, "PLATFORM_ADMIN role required");
                    return;
                }
                chain.doFilter(request, response);
            } catch (IllegalArgumentException e) {
                deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Invalid token");
            }
            return;
        }

        deny(response, HttpServletResponse.SC_FORBIDDEN, "Operation is not enabled");
    }

    private static boolean isAdminManagementRoute(String method, String path) {
        if ("GET".equals(method) && ("/ratelimit/adaptive".equals(path)
                || "/ratelimit/bans".equals(path)
                || path.startsWith("/ratelimit/ips/"))) {
            return true;
        }
        if ("POST".equals(method) && path.startsWith("/ratelimit/ban/")) {
            return true;
        }
        return "DELETE".equals(method) && path.startsWith("/ratelimit/bans/");
    }

    private void authorize(HttpServletRequest request, HttpServletResponse response, FilterChain chain,
                           PublicKey publicKey, String issuer, String service, String scope)
            throws IOException, ServletException {
        if (publicKey == null) {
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
                    publicKey,
                    issuer,
                    service,
                    AUDIENCE,
                    scope);
        } catch (IllegalArgumentException e) {
            deny(response, HttpServletResponse.SC_UNAUTHORIZED, "Invalid service authentication");
            return;
        }
        request.setAttribute(VERIFIED_TOKEN_ATTRIBUTE, token);
        chain.doFilter(request, response);
    }

    private PublicKey parseKey(String encodedKey) {
        return encodedKey == null || encodedKey.isBlank()
                ? null : ServiceJwtUtil.publicKeyFromBase64(encodedKey);
    }

    private void deny(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.getWriter().write(mapper.writeValueAsString(ApiResponse.fail(message)));
    }
}
