package com.queueguard.monitor.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.queueguard.common.exception.BusinessException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Authenticated, allowlist-only Prometheus query_range proxy.
 * Never accepts arbitrary PromQL and never exposes Prometheus URLs or credentials.
 */
@Service
public class PrometheusProxyService {

    private static final Logger log = LoggerFactory.getLogger(PrometheusProxyService.class);
    private static final long MAX_RANGE_SECONDS = 86_400L;
    private static final int MIN_STEP_SECONDS = 15;
    private static final int MAX_STEP_SECONDS = 3_600;
    private static final int MAX_RESPONSE_BYTES = 512 * 1024;

    private record AllowedMetric(String promQl, String unit) {}

    private static final Map<String, AllowedMetric> ALLOWLIST = Map.of(
            "ratelimit_requests_rate",
            new AllowedMetric("sum by (outcome) (rate(queueguard_ratelimit_requests_total[1m]))", "req/s"),
            "gateway_ratelimit_responses_rate",
            new AllowedMetric("sum by (status, decision) (rate(queueguard_gateway_ratelimit_responses_total[1m]))", "req/s"),
            "queue_messages_rate",
            new AllowedMetric("sum by (result) (rate(queueguard_queue_messages_total[1m]))", "msg/s"),
            "worker_jobs_rate",
            new AllowedMetric("sum by (outcome) (rate(queueguard_worker_jobs_total[1m]))", "jobs/s"),
            "worker_jobs_in_flight",
            new AllowedMetric("sum(queueguard_worker_jobs_in_flight)", "jobs"),
            "outbox_pending",
            new AllowedMetric("sum(queueguard_outbox_pending)", "events"),
            "inbox_pending",
            new AllowedMetric("sum(queueguard_inbox_pending)", "events")
    );

    private final String prometheusBaseUrl;
    private final HttpClient http;
    private final ObjectMapper mapper = new ObjectMapper();

    public PrometheusProxyService(
            @Value("${queueguard.prometheus.url:http://localhost:9090}") String prometheusBaseUrl) {
        this.prometheusBaseUrl = prometheusBaseUrl != null && prometheusBaseUrl.endsWith("/")
                ? prometheusBaseUrl.substring(0, prometheusBaseUrl.length() - 1)
                : prometheusBaseUrl;
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
    }

    public PrometheusQueryResult queryRange(String queryId, long startEpochSeconds, long endEpochSeconds, int stepSeconds) {
        AllowedMetric metric = ALLOWLIST.get(queryId);
        if (metric == null) {
            throw new BusinessException(400, "INVALID_QUERY_ID", "Unknown metric query identifier");
        }
        if (startEpochSeconds <= 0 || endEpochSeconds <= startEpochSeconds) {
            throw new BusinessException(400, "INVALID_TIME_RANGE", "end must be greater than start");
        }
        if ((endEpochSeconds - startEpochSeconds) > MAX_RANGE_SECONDS) {
            throw new BusinessException(400, "RANGE_TOO_LARGE", "Maximum query window is 24 hours");
        }
        if (stepSeconds < MIN_STEP_SECONDS || stepSeconds > MAX_STEP_SECONDS) {
            throw new BusinessException(400, "INVALID_STEP", "Step must be between 15 and 3600 seconds");
        }

        String encodedQuery = URLEncoder.encode(metric.promQl(), StandardCharsets.UTF_8);
        String url = prometheusBaseUrl + "/api/v1/query_range?query=" + encodedQuery
                + "&start=" + startEpochSeconds
                + "&end=" + endEpochSeconds
                + "&step=" + stepSeconds;

        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(5))
                .GET()
                .build();

        try {
            HttpResponse<byte[]> response = http.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                log.warn("Metrics backend returned non-2xx status: {}", response.statusCode());
                throw new BusinessException(503, "METRICS_UNAVAILABLE", "Prometheus telemetry is currently unavailable");
            }
            byte[] body = response.body();
            if (body == null || body.length > MAX_RESPONSE_BYTES) {
                throw new BusinessException(502, "METRICS_RESPONSE_TOO_LARGE", "Metrics response exceeded size limit");
            }
            return parsePrometheusResponse(queryId, metric.unit(), startEpochSeconds, endEpochSeconds, stepSeconds, body);
        } catch (BusinessException e) {
            throw e;
        } catch (IOException | InterruptedException e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            log.warn("Metrics backend query failed for queryId={}", queryId);
            throw new BusinessException(503, "METRICS_UNAVAILABLE", "Prometheus telemetry is currently unavailable");
        }
    }

    PrometheusQueryResult parsePrometheusResponse(
            String queryId, String unit, long start, long end, int step, byte[] body) throws IOException {
        JsonNode root = mapper.readTree(body);
        if (!"success".equals(root.path("status").asText())) {
            throw new BusinessException(503, "METRICS_UNAVAILABLE", "Prometheus telemetry query did not succeed");
        }
        List<PrometheusSeries> seriesList = new ArrayList<>();
        JsonNode results = root.path("data").path("result");
        if (results.isArray()) {
            for (JsonNode item : results) {
                Map<String, String> labels = new LinkedHashMap<>();
                JsonNode metricNode = item.path("metric");
                metricNode.fields().forEachRemaining(e -> labels.put(e.getKey(), e.getValue().asText()));

                List<PrometheusPoint> points = new ArrayList<>();
                JsonNode values = item.path("values");
                if (values.isArray()) {
                    for (JsonNode pair : values) {
                        if (pair.isArray() && pair.size() >= 2) {
                            long ts = pair.get(0).asLong();
                            double val = Double.parseDouble(pair.get(1).asText("0"));
                            points.add(new PrometheusPoint(ts, val));
                        }
                    }
                }
                seriesList.add(new PrometheusSeries(labels, points));
            }
        }
        return new PrometheusQueryResult(queryId, unit, start, end, step, seriesList);
    }

    public record PrometheusPoint(long timestampSeconds, double value) {}

    public record PrometheusSeries(Map<String, String> labels, List<PrometheusPoint> points) {}

    public record PrometheusQueryResult(
            String queryId,
            String unit,
            long startEpochSeconds,
            long endEpochSeconds,
            int stepSeconds,
            List<PrometheusSeries> series) {}
}
