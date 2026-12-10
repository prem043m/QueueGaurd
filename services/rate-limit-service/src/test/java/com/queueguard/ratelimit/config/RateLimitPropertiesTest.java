package com.queueguard.ratelimit.config;

import com.queueguard.ratelimit.config.RateLimitProperties.EndpointPolicyConfig;
import com.queueguard.ratelimit.config.RateLimitProperties.PolicyConfig;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class RateLimitPropertiesTest {

    @Test
    @DisplayName("Default properties pass validation successfully")
    void defaultPropertiesValidateSuccessfully() {
        RateLimitProperties props = new RateLimitProperties();
        assertDoesNotThrow(props::validate);
        assertTrue(props.isEnabled());
        assertEquals("TOKEN_BUCKET", props.getDefaultAlgorithm());
        assertEquals(10.0, props.getIp().getLimitPerSec());
        assertEquals(20.0, props.getIp().getBurst());
        assertEquals(30.0, props.getUser().getLimitPerSec());
        assertEquals(60.0, props.getUser().getBurst());
        assertEquals(100.0, props.getOrganization().getLimitPerSec());
        assertEquals(200.0, props.getOrganization().getBurst());
    }

    @Test
    @DisplayName("Validation fails when IP limit is non-positive")
    void validationFailsOnNegativeIpLimit() {
        RateLimitProperties props = new RateLimitProperties();
        props.setIp(new PolicyConfig(-1.0, 10.0));
        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class, props::validate);
        assertTrue(ex.getMessage().contains("must be > 0"));
    }

    @Test
    @DisplayName("Validation fails when user burst is less than 1")
    void validationFailsOnZeroBurst() {
        RateLimitProperties props = new RateLimitProperties();
        props.setUser(new PolicyConfig(10.0, 0.0));
        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class, props::validate);
        assertTrue(ex.getMessage().contains("must be >= 1"));
    }

    @Test
    @DisplayName("Validation fails when endpoint policy has blank id")
    void validationFailsOnBlankEndpointId() {
        RateLimitProperties props = new RateLimitProperties();
        props.setEndpoints(List.of(new EndpointPolicyConfig("", "GET", "/test", 5.0, 10.0, "IP")));
        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class, props::validate);
        assertTrue(ex.getMessage().contains("must not be blank"));
    }

    @Test
    @DisplayName("Validation fails when endpoint limit is zero or negative")
    void validationFailsOnNegativeEndpointLimit() {
        RateLimitProperties props = new RateLimitProperties();
        props.setEndpoints(List.of(new EndpointPolicyConfig("ep-1", "GET", "/test", 0.0, 10.0, "IP")));
        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class, props::validate);
        assertTrue(ex.getMessage().contains("must be positive"));
    }
}
