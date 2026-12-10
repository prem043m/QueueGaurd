package com.queueguard.gateway.web;

import com.queueguard.common.dto.ApiResponse;
import com.queueguard.common.exception.ForbiddenException;
import com.queueguard.gateway.entity.AuditLog;
import com.queueguard.gateway.repo.AuditLogRepository;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** P2/P3: Read-only Gateway audit-log query endpoint gated to PLATFORM_ADMIN. */
@RestController
@RequestMapping("/api/admin")
public class GatewayAdminController {

    private final AuditLogRepository auditLogs;

    public GatewayAdminController(AuditLogRepository auditLogs) {
        this.auditLogs = auditLogs;
    }

    @GetMapping("/audit-logs")
    public ApiResponse<List<AuditLog>> auditLogs(
            HttpServletRequest request,
            @RequestParam(required = false) String ip,
            @RequestParam(defaultValue = "100") int limit) {
        if (!"PLATFORM_ADMIN".equals(request.getAttribute("qg.platformRole"))) {
            throw new ForbiddenException("PLATFORM_ADMIN role required");
        }
        int capped = Math.max(1, Math.min(limit, 100));
        List<AuditLog> rows = (ip != null && !ip.isBlank())
                ? auditLogs.findTop100ByIpOrderByCreatedAtDesc(ip.trim())
                : auditLogs.findTop100ByOrderByCreatedAtDesc();
        return ApiResponse.ok(rows.stream().limit(capped).toList());
    }
}
