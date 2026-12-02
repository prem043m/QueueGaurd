package com.queueguard.ratelimit.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.queueguard.common.dto.ApiResponse;
import com.queueguard.common.exception.ForbiddenException;
import com.queueguard.common.security.ServiceJwtUtil;
import com.queueguard.ratelimit.dto.RateLimitDtos.*;
import com.queueguard.ratelimit.security.RateLimitServiceAuthFilter;
import com.queueguard.ratelimit.service.RateLimitService;
import jakarta.validation.Valid;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

import java.util.Objects;

@RestController
@RequestMapping("/ratelimit")
public class RateLimitController {

    private final RateLimitService rateLimitService;

    public RateLimitController(RateLimitService rateLimitService) {
        this.rateLimitService = rateLimitService;
    }

    /** Called by the api-gateway for every request. */
    @PostMapping("/check")
    public ApiResponse<CheckDecision> check(@Valid @RequestBody CheckRequest req,
                                            HttpServletRequest request) {
        Object verified = request.getAttribute(RateLimitServiceAuthFilter.VERIFIED_TOKEN_ATTRIBUTE);
        if (!(verified instanceof ServiceJwtUtil.VerifiedToken token)) {
            throw new ForbiddenException("Trusted Gateway identity is required");
        }

        JsonNode claims = token.claims();
        String ip = requiredTextClaim(claims, "clientIp");
        String userId = optionalTextClaim(claims, "userId");
        String orgId = optionalTextClaim(claims, "orgId");
        if (!Objects.equals(req.ip(), ip)
                || !Objects.equals(req.userId(), userId)
                || !Objects.equals(req.orgId(), orgId)) {
            throw new ForbiddenException("Rate-limit identity does not match trusted Gateway context");
        }

        CheckRequest trustedRequest = new CheckRequest(
                ip, userId, orgId, req.path(), req.method(), req.cost());
        return ApiResponse.ok(rateLimitService.check(trustedRequest));
    }

    /** Called by the monitor-service: feeds the adaptive controller. */
    @PostMapping("/load")
    public ApiResponse<AdaptiveView> load(@Valid @RequestBody LoadReport report) {
        return ApiResponse.ok(rateLimitService.reportLoad(report));
    }

    @GetMapping("/adaptive")
    public ApiResponse<AdaptiveView> adaptive() {
        return ApiResponse.ok(rateLimitService.adaptive());
    }

    @GetMapping("/bans")
    public ApiResponse<BanListResponse> bans() {
        return ApiResponse.ok(rateLimitService.activeBans());
    }

    @GetMapping("/ips/{ip}")
    public ApiResponse<IpStateView> ipState(@PathVariable String ip) {
        return ApiResponse.ok(rateLimitService.ipState(ip));
    }

    @PostMapping("/ban/{ip}")
    public ApiResponse<BanView> ban(@PathVariable String ip,
                                    @RequestParam(defaultValue = "10") long minutes,
                                    @RequestParam(required = false) String reason) {
        return ApiResponse.ok("Banned", rateLimitService.ban(ip, minutes, reason));
    }

    @DeleteMapping("/bans/{ip}")
    public ApiResponse<String> unban(@PathVariable String ip) {
        rateLimitService.unban(ip);
        return ApiResponse.ok("Unbanned", ip);
    }

    private String requiredTextClaim(JsonNode claims, String name) {
        String value = optionalTextClaim(claims, name);
        if (value == null || value.isBlank()) {
            throw new ForbiddenException("Trusted Gateway identity is required");
        }
        return value;
    }

    private String optionalTextClaim(JsonNode claims, String name) {
        JsonNode value = claims.get(name);
        if (value == null || value.isNull()) {
            return null;
        }
        if (!value.isTextual() || value.asText().isBlank()) {
            throw new ForbiddenException("Invalid trusted Gateway identity");
        }
        return value.asText();
    }
}
