package com.queueguard.auth.web;

import com.queueguard.auth.dto.AuthDtos.AuthResponse;
import com.queueguard.auth.dto.AuthDtos.LoginRequest;
import com.queueguard.auth.dto.AuthDtos.RegisterRequest;
import com.queueguard.auth.dto.AuthDtos.UserResponse;
import com.queueguard.auth.service.AuthService;
import com.queueguard.common.dto.ApiResponse;
import com.queueguard.common.exception.ForbiddenException;
import com.queueguard.common.exception.UnauthorizedException;
import com.queueguard.common.security.JwtUtil;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/auth")
public class AuthController {

    private final AuthService authService;
    private final JwtUtil jwt;

    public AuthController(AuthService authService, JwtUtil jwt) {
        this.authService = authService;
        this.jwt = jwt;
    }

    @PostMapping("/register")
    public ApiResponse<AuthResponse> register(@Valid @RequestBody RegisterRequest req) {
        return ApiResponse.ok("Registered", authService.register(req));
    }

    @PostMapping("/login")
    public ApiResponse<AuthResponse> login(@Valid @RequestBody LoginRequest req) {
        return ApiResponse.ok("Logged in", authService.login(req));
    }

    @GetMapping("/me")
    public ApiResponse<UserResponse> me(@RequestHeader(value = "Authorization", required = false) String auth) {
        return ApiResponse.ok(authService.me(claimsOf(auth).subject()));
    }

    @GetMapping("/admin/users")
    public ApiResponse<List<UserResponse>> listUsers(
            @RequestHeader(value = "Authorization", required = false) String auth,
            @RequestParam(required = false) String q) {
        JwtUtil.JwtClaims claims = claimsOf(auth);
        if (!JwtUtil.isPlatformAdmin(claims)) {
            throw new ForbiddenException("PLATFORM_ADMIN role required");
        }
        return ApiResponse.ok(authService.listUsers(q));
    }

    private JwtUtil.JwtClaims claimsOf(String auth) {
        if (auth == null || !auth.startsWith("Bearer ")) {
            throw new UnauthorizedException("Missing bearer token");
        }
        try {
            return jwt.validate(auth.substring(7));
        } catch (IllegalArgumentException e) {
            throw new UnauthorizedException("Invalid token: " + e.getMessage());
        }
    }
}
