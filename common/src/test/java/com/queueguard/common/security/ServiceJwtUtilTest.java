package com.queueguard.common.security;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.time.Instant;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class ServiceJwtUtilTest {

    private static KeyPair signingKeys;
    private static KeyPair otherKeys;

    @BeforeAll
    static void generateKeys() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        signingKeys = generator.generateKeyPair();
        otherKeys = generator.generateKeyPair();
    }

    @Test
    void signsAndValidatesServiceContractAndAdditionalIdentityClaims() {
        String token = ServiceJwtUtil.issue(
                signingKeys.getPrivate(),
                "queueguard:api-gateway",
                "api-gateway",
                "queueguard-rate-limit-service",
                "ratelimit:check",
                Map.of("clientIp", "192.0.2.10", "userId", "user-7"));

        ServiceJwtUtil.VerifiedToken verified = ServiceJwtUtil.verify(
                token,
                signingKeys.getPublic(),
                "queueguard:api-gateway",
                "api-gateway",
                "queueguard-rate-limit-service",
                "ratelimit:check");

        assertEquals("192.0.2.10", verified.text("clientIp"));
        assertEquals("user-7", verified.text("userId"));
    }

    @Test
    void rejectsWrongKeyIssuerServiceAudienceAndScope() {
        String token = ServiceJwtUtil.issue(
                signingKeys.getPrivate(), "queueguard:api-gateway", "api-gateway",
                "queueguard-rate-limit-service", "ratelimit:check", Map.of());

        assertThrows(IllegalArgumentException.class, () -> ServiceJwtUtil.verify(
                token, otherKeys.getPublic(), "queueguard:api-gateway", "api-gateway",
                "queueguard-rate-limit-service", "ratelimit:check"));
        assertThrows(IllegalArgumentException.class, () -> ServiceJwtUtil.verify(
                token, signingKeys.getPublic(), "queueguard:monitor-service", "api-gateway",
                "queueguard-rate-limit-service", "ratelimit:check"));
        assertThrows(IllegalArgumentException.class, () -> ServiceJwtUtil.verify(
                token, signingKeys.getPublic(), "queueguard:api-gateway", "monitor-service",
                "queueguard-rate-limit-service", "ratelimit:check"));
        assertThrows(IllegalArgumentException.class, () -> ServiceJwtUtil.verify(
                token, signingKeys.getPublic(), "queueguard:api-gateway", "api-gateway",
                "another-audience", "ratelimit:check"));
        assertThrows(IllegalArgumentException.class, () -> ServiceJwtUtil.verify(
                token, signingKeys.getPublic(), "queueguard:api-gateway", "api-gateway",
                "queueguard-rate-limit-service", "ratelimit:load"));
    }

    @Test
    void rejectsExpiredAndFutureIssuedTokens() {
        Instant now = Instant.now();
        String expired = ServiceJwtUtil.issue(
                signingKeys.getPrivate(), "queueguard:api-gateway", "api-gateway",
                "queueguard-rate-limit-service", "ratelimit:check", Map.of(),
                now.minusSeconds(120), 60);
        String future = ServiceJwtUtil.issue(
                signingKeys.getPrivate(), "queueguard:api-gateway", "api-gateway",
                "queueguard-rate-limit-service", "ratelimit:check", Map.of(),
                now.plusSeconds(10), 60);

        assertThrows(IllegalArgumentException.class, () -> ServiceJwtUtil.verify(
                expired, signingKeys.getPublic(), "queueguard:api-gateway", "api-gateway",
                "queueguard-rate-limit-service", "ratelimit:check", now));
        assertThrows(IllegalArgumentException.class, () -> ServiceJwtUtil.verify(
                future, signingKeys.getPublic(), "queueguard:api-gateway", "api-gateway",
                "queueguard-rate-limit-service", "ratelimit:check", now));
    }

    @Test
    void rejectsReservedClaimOverridesAndLongLivedTokens() {
        assertThrows(IllegalArgumentException.class, () -> ServiceJwtUtil.issue(
                signingKeys.getPrivate(), "queueguard:api-gateway", "api-gateway",
                "queueguard-rate-limit-service", "ratelimit:check", Map.of("scope", "ratelimit:load")));
        assertThrows(IllegalArgumentException.class, () -> ServiceJwtUtil.issue(
                signingKeys.getPrivate(), "queueguard:api-gateway", "api-gateway",
                "queueguard-rate-limit-service", "ratelimit:check", Map.of(), Instant.now(), 61));
    }
}
