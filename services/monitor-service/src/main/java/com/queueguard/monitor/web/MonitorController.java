package com.queueguard.monitor.web;

import com.queueguard.common.dto.ApiResponse;
import com.queueguard.common.security.ServiceJwtUtil;
import com.queueguard.monitor.entity.MonitorEntities.LoadSnapshot;
import com.queueguard.monitor.entity.MonitorEntities.MetricSample;
import com.queueguard.monitor.security.MonitorServiceAuthFilter;
import com.queueguard.monitor.service.MonitorService;
import com.queueguard.monitor.service.PrometheusProxyService;
import com.queueguard.monitor.service.PrometheusProxyService.PrometheusQueryResult;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/monitor")
public class MonitorController {

    private final MonitorService monitorService;
    private final PrometheusProxyService prometheusProxyService;

    public MonitorController(MonitorService monitorService) {
        this(monitorService, null);
    }

    @Autowired
    public MonitorController(MonitorService monitorService, PrometheusProxyService prometheusProxyService) {
        this.monitorService = monitorService;
        this.prometheusProxyService = prometheusProxyService;
    }

    @PostMapping("/metrics")
    public ResponseEntity<ApiResponse<MetricSample>> record(
            @RequestBody MetricSample sample, HttpServletRequest request) {
        Object verified = request.getAttribute(MonitorServiceAuthFilter.VERIFIED_TOKEN_ATTRIBUTE);
        if (!(verified instanceof ServiceJwtUtil.VerifiedToken token)
                || !"worker-service".equals(token.text("sub"))
                || !"worker-service".equals(sample.getService())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(ApiResponse.fail("Worker service authorization required"));
        }
        return ResponseEntity.ok(ApiResponse.ok(monitorService.recordMetrics(sample)));
    }

    @GetMapping("/health-overview")
    public ApiResponse<Map<String, Object>> overview() {
        return ApiResponse.ok(monitorService.healthOverview());
    }

    @GetMapping("/load")
    public ApiResponse<LoadSnapshot> load() {
        return ApiResponse.ok(monitorService.latestLoad().orElse(null));
    }

    @GetMapping("/timeline")
    public ApiResponse<List<LoadSnapshot>> timeline(@RequestParam(defaultValue = "30") int limit) {
        return ApiResponse.ok(monitorService.timeline(limit));
    }

    @GetMapping("/metrics")
    public ApiResponse<List<MetricSample>> metrics() {
        return ApiResponse.ok(monitorService.recentMetrics());
    }

    @GetMapping("/prometheus/query")
    public ApiResponse<PrometheusQueryResult> queryPrometheus(
            @RequestParam String queryId,
            @RequestParam(required = false) Long start,
            @RequestParam(required = false) Long end,
            @RequestParam(defaultValue = "60") int step) {
        long now = Instant.now().getEpochSecond();
        long resolvedEnd = end != null ? end : now;
        long resolvedStart = start != null ? start : (resolvedEnd - 3600L);
        return ApiResponse.ok(prometheusProxyService.queryRange(queryId, resolvedStart, resolvedEnd, step));
    }
}
