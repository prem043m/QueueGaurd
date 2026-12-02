package com.queueguard.ratelimit.security;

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

    public RateLimitServiceAuthFilter(
            @Value("${queueguard.ratelimit.service-auth.gateway-public-key:}") String gatewayPublicKey,
            @Value("${queueguard.ratelimit.service-auth.monitor-public-key:}") String monitorPublicKey) {
        this.gatewayPublicKey = parseKey(gatewayPublicKey);
        this.monitorPublicKey = parseKey(monitorPublicKey);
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

        deny(response, HttpServletResponse.SC_FORBIDDEN, "Operation is not enabled");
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
