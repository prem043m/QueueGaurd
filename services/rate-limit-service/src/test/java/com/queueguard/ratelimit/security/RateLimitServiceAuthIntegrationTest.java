package com.queueguard.ratelimit.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.queueguard.common.security.JwtUtil;
import com.queueguard.common.security.ServiceJwtUtil;
import com.queueguard.ratelimit.entity.AdaptiveState;
import com.queueguard.ratelimit.limiter.MultiBucketResult;
import com.queueguard.ratelimit.limiter.TokenBucket;
import com.queueguard.ratelimit.observability.RateLimitMetrics;
import com.queueguard.ratelimit.repo.AdaptiveStateRepository;
import com.queueguard.ratelimit.repo.IpBanRepository;
import com.queueguard.ratelimit.limiter.EndpointPolicyMatcher;
import com.queueguard.ratelimit.limiter.SlidingWindowCounter;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "management.server.port=0")
class RateLimitServiceAuthIntegrationTest {

    private static final KeyPair GATEWAY_KEYS = createKeyPair();
    private static final KeyPair MONITOR_KEYS = createKeyPair();
    private static final ObjectMapper MAPPER = new ObjectMapper();

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate http;

    @MockBean
    private TokenBucket tokenBucket;

    @MockBean
    private SlidingWindowCounter slidingWindowCounter;

    @MockBean
    private IpBanRepository bans;

    @MockBean
    private AdaptiveStateRepository adaptiveStateRepository;

    @MockBean
    private EndpointPolicyMatcher endpointPolicyMatcher;

    @MockBean
    private RateLimitMetrics metrics;

    @DynamicPropertySource
    static void servicePublicKeys(DynamicPropertyRegistry registry) {
        registry.add("queueguard.ratelimit.service-auth.gateway-public-key",
                () -> encode(GATEWAY_KEYS.getPublic().getEncoded()));
        registry.add("queueguard.ratelimit.service-auth.monitor-public-key",
                () -> encode(MONITOR_KEYS.getPublic().getEncoded()));
    }

    @BeforeEach
    void setUp() {
        when(bans.findByIp(anyString())).thenReturn(Optional.empty());
        when(adaptiveStateRepository.findById(1L)).thenReturn(Optional.of(new AdaptiveState()));
        when(tokenBucket.evaluate(anyList(), anyLong(), anyLong()))
                .thenReturn(MultiBucketResult.allowed(10.0, 20.0, 19.0, 1));
        when(endpointPolicyMatcher.match(anyString(), anyString(), anyList())).thenReturn(Optional.empty());
    }

    @Test
    void directHttpRequestsWithoutGatewayServiceIdentityCannotCheckOrLoad() throws Exception {
        assertEquals(HttpStatus.UNAUTHORIZED, post("/ratelimit/check", checkBody(
                "192.0.2.10", "user-7", null), null).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, post("/ratelimit/load", loadBody(), null).getStatusCode());

        String ordinaryUserJwt = new JwtUtil("ordinary-user-test-secret-123", 3600)
                .issue("person@example.test", Map.of("uid", "user-7"));
        assertEquals(HttpStatus.UNAUTHORIZED, post("/ratelimit/check", checkBody(
                "192.0.2.10", "user-7", null), ordinaryUserJwt).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED,
                post("/ratelimit/load", loadBody(), ordinaryUserJwt).getStatusCode());
        verifyNoRateLimitOperation();
    }

    @Test
    void gatewayAndMonitorCredentialsAreSeparatedByEndpointAndScope() throws Exception {
        assertEquals(HttpStatus.UNAUTHORIZED, post("/ratelimit/check", checkBody(
                "192.0.2.10", "user-7", null), monitorToken("ratelimit:load")).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, post("/ratelimit/load", loadBody(),
                gatewayToken("ratelimit:check", trustedIdentity())).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, post("/ratelimit/check", checkBody(
                "192.0.2.10", "user-7", null), gatewayToken("ratelimit:load", trustedIdentity()))
                .getStatusCode());
        verifyNoRateLimitOperation();
    }

    @Test
    void rejectsExpiredGatewayCredentials() throws Exception {
        String expired = ServiceJwtUtil.issue(
                GATEWAY_KEYS.getPrivate(),
                "queueguard:api-gateway",
                "api-gateway",
                "queueguard-rate-limit-service",
                "ratelimit:check",
                trustedIdentity(),
                Instant.now().minusSeconds(120),
                60);

        assertEquals(HttpStatus.UNAUTHORIZED, post("/ratelimit/check", checkBody(
                "192.0.2.10", "user-7", null), expired).getStatusCode());
        verifyNoRateLimitOperation();
    }

    @Test
    void authenticatedGatewayCheckUsesTrustedContextAndPreservesDecisionResponse() throws Exception {
        ResponseEntity<String> response = post(
                "/ratelimit/check",
                checkBody("192.0.2.10", "user-7", null),
                gatewayToken("ratelimit:check", trustedIdentity()));

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertTrue(response.getBody().contains("\"success\":true"));
        assertTrue(response.getBody().contains("\"allowed\":true"));
        verify(bans).findByIp("192.0.2.10");
        verify(tokenBucket).evaluate(argThat(buckets -> buckets.stream()
                .anyMatch(bucket -> bucket.key().equals("qg:rl:user:user-7"))), eq(1L), anyLong());
    }

    @Test
    void gatewayCannotForgeUserOrganizationOrClientIpIdentity() throws Exception {
        String token = gatewayToken("ratelimit:check", trustedIdentity());
        List<String> forgedBodies = List.of(
                checkBody("192.0.2.10", "user-other", null),
                checkBody("192.0.2.10", "user-7", "org-other"),
                checkBody("192.0.2.99", "user-7", null));

        for (String body : forgedBodies) {
            assertEquals(HttpStatus.FORBIDDEN,
                    post("/ratelimit/check", body, token).getStatusCode());
        }
        verifyNoRateLimitOperation();
    }

    @Test
    void monitorCredentialCanUpdateLoadUsingRealRateLimitService() throws Exception {
        ResponseEntity<String> response = post(
                "/ratelimit/load", loadBody(), monitorToken("ratelimit:load"));

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertTrue(response.getBody().contains("\"success\":true"));
        verify(adaptiveStateRepository).save(any(AdaptiveState.class));
    }

    @Test
    void administrativeInformationAndMutationRequirePlatformAdminAuth() throws Exception {
        assertEquals(HttpStatus.UNAUTHORIZED, get("/ratelimit/adaptive", null).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, get("/ratelimit/bans", null).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, get("/ratelimit/ips/192.0.2.10", null).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, post("/ratelimit/ban/192.0.2.10", "{}", null).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED,
                exchange("/ratelimit/bans/192.0.2.10", HttpMethod.DELETE, null, null).getStatusCode());

        String ordinaryUserJwt = new JwtUtil("ordinary-user-test-secret-123", 3600)
                .issue("person@example.test", Map.of("uid", "user-7"));
        assertEquals(HttpStatus.UNAUTHORIZED,
                get("/ratelimit/adaptive", ordinaryUserJwt).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, get("/ratelimit/bans", ordinaryUserJwt).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED,
                get("/ratelimit/ips/192.0.2.10", ordinaryUserJwt).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED,
                post("/ratelimit/ban/192.0.2.10", "{}", ordinaryUserJwt).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, exchange(
                "/ratelimit/bans/192.0.2.10", HttpMethod.DELETE, null, ordinaryUserJwt).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED,
                get("/ratelimit/ips/192.0.2.10", gatewayToken("ratelimit:check", trustedIdentity()))
                        .getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED,
                post("/ratelimit/ban/192.0.2.10", "{}", monitorToken("ratelimit:load")).getStatusCode());

        verifyNoRateLimitOperation();
    }

    @Test
    void healthProbeRemainsPublic() {
        assertEquals(HttpStatus.OK, get("/health", null).getStatusCode());
    }

    private void verifyNoRateLimitOperation() {
        verifyNoInteractions(tokenBucket, slidingWindowCounter, bans, adaptiveStateRepository);
    }

    private ResponseEntity<String> get(String path, String bearerToken) {
        return exchange(path, HttpMethod.GET, null, bearerToken);
    }

    private ResponseEntity<String> post(String path, String body, String bearerToken) {
        return exchange(path, HttpMethod.POST, body, bearerToken);
    }

    private ResponseEntity<String> exchange(String path, HttpMethod method, String body, String bearerToken) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (bearerToken != null) {
            headers.setBearerAuth(bearerToken);
        }
        return http.exchange("http://127.0.0.1:" + port + path, method,
                new HttpEntity<>(body, headers), String.class);
    }

    private String gatewayToken(String scope, Map<String, Object> identity) {
        return ServiceJwtUtil.issue(GATEWAY_KEYS.getPrivate(), "queueguard:api-gateway",
                "api-gateway", "queueguard-rate-limit-service", scope, identity);
    }

    private String monitorToken(String scope) {
        return ServiceJwtUtil.issue(MONITOR_KEYS.getPrivate(), "queueguard:monitor-service",
                "monitor-service", "queueguard-rate-limit-service", scope, Map.of());
    }

    private String checkBody(String ip, String userId, String orgId) throws Exception {
        Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("ip", ip);
        if (userId != null) body.put("userId", userId);
        if (orgId != null) body.put("orgId", orgId);
        body.put("path", "/api/queues/orders");
        body.put("method", "GET");
        body.put("cost", 1);
        return MAPPER.writeValueAsString(body);
    }

    private String loadBody() throws Exception {
        return MAPPER.writeValueAsString(Map.of(
                "loadScore", 0.25,
                "queueDepth", 4,
                "inFlight", 2,
                "errorRate", 0.1,
                "p95LatencyMs", 150));
    }

    private Map<String, Object> trustedIdentity() {
        return Map.of("clientIp", "192.0.2.10", "userId", "user-7");
    }

    private static String encode(byte[] bytes) {
        return Base64.getEncoder().encodeToString(bytes);
    }

    private static KeyPair createKeyPair() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            return generator.generateKeyPair();
        } catch (Exception e) {
            throw new ExceptionInInitializerError(e);
        }
    }
}
