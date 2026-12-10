package com.queueguard.common.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.Signature;
import java.security.interfaces.RSAKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.Set;

public final class ServiceJwtUtil {

    public static final String ALGORITHM = "RS256";
    public static final long TOKEN_TTL_SECONDS = 60;
    private static final long CLOCK_SKEW_SECONDS = 5;
    private static final int MAX_TOKEN_LENGTH = 16_384;
    private static final Set<String> RESERVED_CLAIMS =
            Set.of("iss", "sub", "aud", "scope", "iat", "exp");
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private ServiceJwtUtil() {
    }

    public static String issue(PrivateKey key, String issuer, String service, String audience, String scope,
                               Map<String, ?> additionalClaims) {
        return issue(key, issuer, service, audience, scope, additionalClaims, Instant.now(), TOKEN_TTL_SECONDS);
    }

    public static String issue(PrivateKey key, String issuer, String service, String audience, String scope,
                               Map<String, ?> additionalClaims, Instant issuedAt, long ttlSeconds) {
        requireRsaKey(key);
        if (ttlSeconds < 1 || ttlSeconds > TOKEN_TTL_SECONDS) {
            throw new IllegalArgumentException("Invalid service-token lifetime");
        }

        ObjectNode header = MAPPER.createObjectNode();
        header.put("alg", ALGORITHM);
        header.put("typ", "JWT");

        ObjectNode claims = MAPPER.createObjectNode();
        claims.put("iss", issuer);
        claims.put("sub", service);
        claims.put("aud", audience);
        claims.put("scope", scope);
        claims.put("iat", issuedAt.getEpochSecond());
        claims.put("exp", issuedAt.getEpochSecond() + ttlSeconds);
        if (additionalClaims != null) {
            additionalClaims.forEach((name, value) -> {
                if (RESERVED_CLAIMS.contains(name)) {
                    throw new IllegalArgumentException("Additional service-token claim is reserved");
                }
                claims.set(name, MAPPER.valueToTree(value));
            });
        }

        String encodedHeader = encode(write(header));
        String encodedClaims = encode(write(claims));
        String signingInput = encodedHeader + "." + encodedClaims;
        return signingInput + "." + sign(key, signingInput);
    }

    public static VerifiedToken verify(String token, PublicKey key, String expectedIssuer, String expectedService,
                                       String expectedAudience, String expectedScope) {
        return verify(token, key, expectedIssuer, expectedService, expectedAudience, expectedScope, Instant.now());
    }

    public static VerifiedToken verify(String token, PublicKey key, String expectedIssuer, String expectedService,
                                       String expectedAudience, String expectedScope, Instant now) {
        requireRsaKey(key);
        if (token == null || token.isBlank() || token.length() > MAX_TOKEN_LENGTH) {
            throw new IllegalArgumentException("Invalid service token");
        }

        String[] parts = token.split("\\.", -1);
        if (parts.length != 3) {
            throw new IllegalArgumentException("Invalid service token");
        }

        JsonNode header = read(decode(parts[0]));
        if (!ALGORITHM.equals(header.path("alg").asText())
                || !"JWT".equals(header.path("typ").asText())) {
            throw new IllegalArgumentException("Invalid service token");
        }

        String signingInput = parts[0] + "." + parts[1];
        if (!verifySignature(key, signingInput, decode(parts[2]))) {
            throw new IllegalArgumentException("Invalid service token");
        }

        JsonNode claims = read(decode(parts[1]));
        long issuedAt = integerClaim(claims, "iat");
        long expiresAt = integerClaim(claims, "exp");
        long nowSeconds = now.getEpochSecond();
        if (!expectedIssuer.equals(textClaim(claims, "iss"))
                || !expectedService.equals(textClaim(claims, "sub"))
                || !expectedAudience.equals(textClaim(claims, "aud"))
                || !expectedScope.equals(textClaim(claims, "scope"))
                || issuedAt > nowSeconds + CLOCK_SKEW_SECONDS
                || issuedAt < nowSeconds - TOKEN_TTL_SECONDS
                || expiresAt <= nowSeconds
                || expiresAt <= issuedAt
                || expiresAt - issuedAt > TOKEN_TTL_SECONDS) {
            throw new IllegalArgumentException("Invalid service token");
        }
        return new VerifiedToken(claims);
    }

    public static PrivateKey privateKeyFromBase64(String encodedKey) {
        try {
            byte[] keyBytes = decodeKey(encodedKey);
            PrivateKey key = KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(keyBytes));
            requireRsaKey(key);
            return key;
        } catch (Exception e) {
            throw new IllegalArgumentException("Invalid RSA private key", e);
        }
    }

    public static PublicKey publicKeyFromBase64(String encodedKey) {
        try {
            byte[] keyBytes = decodeKey(encodedKey);
            PublicKey key = KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(keyBytes));
            requireRsaKey(key);
            return key;
        } catch (Exception e) {
            throw new IllegalArgumentException("Invalid RSA public key", e);
        }
    }

    private static String textClaim(JsonNode claims, String name) {
        JsonNode value = claims.get(name);
        if (value == null || !value.isTextual() || value.asText().isBlank()) {
            throw new IllegalArgumentException("Invalid service token");
        }
        return value.asText();
    }

    private static long integerClaim(JsonNode claims, String name) {
        JsonNode value = claims.get(name);
        if (value == null || !value.isIntegralNumber()) {
            throw new IllegalArgumentException("Invalid service token");
        }
        return value.longValue();
    }

    private static byte[] decodeKey(String encodedKey) {
        if (encodedKey == null || encodedKey.isBlank()) {
            throw new IllegalArgumentException("Missing RSA key");
        }
        String normalized = encodedKey
                .replaceAll("-----BEGIN [^-]+-----", "")
                .replaceAll("-----END [^-]+-----", "")
                .replaceAll("\\s", "");
        return Base64.getDecoder().decode(normalized);
    }

    private static void requireRsaKey(Key key) {
        if (!(key instanceof RSAKey rsaKey) || rsaKey.getModulus().bitLength() < 2048) {
            throw new IllegalArgumentException("RSA key must be at least 2048 bits");
        }
    }

    private static String sign(PrivateKey key, String signingInput) {
        try {
            Signature signature = Signature.getInstance("SHA256withRSA");
            signature.initSign(key);
            signature.update(signingInput.getBytes(StandardCharsets.US_ASCII));
            return encode(signature.sign());
        } catch (Exception e) {
            throw new IllegalStateException("Could not sign service token", e);
        }
    }

    private static boolean verifySignature(PublicKey key, String signingInput, byte[] signed) {
        try {
            Signature signature = Signature.getInstance("SHA256withRSA");
            signature.initVerify(key);
            signature.update(signingInput.getBytes(StandardCharsets.US_ASCII));
            return signature.verify(signed);
        } catch (Exception e) {
            throw new IllegalArgumentException("Invalid service token");
        }
    }

    private static byte[] decode(String value) {
        try {
            return Base64.getUrlDecoder().decode(value);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Invalid service token");
        }
    }

    private static JsonNode read(byte[] json) {
        try {
            return MAPPER.readTree(json);
        } catch (Exception e) {
            throw new IllegalArgumentException("Invalid service token");
        }
    }

    private static byte[] write(JsonNode json) {
        try {
            return MAPPER.writeValueAsBytes(json);
        } catch (Exception e) {
            throw new IllegalStateException("Could not serialize service token", e);
        }
    }

    private static String encode(byte[] value) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(value);
    }

    public record VerifiedToken(JsonNode claims) {
        public String text(String name) {
            JsonNode value = claims.get(name);
            return value != null && value.isTextual() ? value.asText() : null;
        }
    }
}
