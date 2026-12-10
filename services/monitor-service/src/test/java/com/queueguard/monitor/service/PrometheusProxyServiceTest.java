package com.queueguard.monitor.service;

import com.queueguard.common.exception.BusinessException;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.*;

class PrometheusProxyServiceTest {

    private final PrometheusProxyService service = new PrometheusProxyService("http://localhost:9090");

    @Test
    void rejectsUnknownQueryIdentifiers() {
        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.queryRange("up", 1000, 2000, 60));
        assertEquals(400, ex.getStatus());
        assertEquals("INVALID_QUERY_ID", ex.getCode());
    }

    @Test
    void rejectsInvalidTimeRangesAndSteps() {
        assertThrows(BusinessException.class,
                () -> service.queryRange("outbox_pending", 2000, 1000, 60));
        assertThrows(BusinessException.class,
                () -> service.queryRange("outbox_pending", 1000, 1000 + 90_000, 60));
        assertThrows(BusinessException.class,
                () -> service.queryRange("outbox_pending", 1000, 2000, 5));
    }

    @Test
    void parsesValidPrometheusMatrixPayload() throws Exception {
        String json = """
                {"status":"success","data":{"resultType":"matrix","result":[
                  {"metric":{"outcome":"ALLOWED"},"values":[[1700000000,"1.5"],[1700000060,"2.0"]]}
                ]}}""";
        var result = service.parsePrometheusResponse(
                "ratelimit_requests_rate", "req/s", 1700000000L, 1700000060L, 60,
                json.getBytes(StandardCharsets.UTF_8));
        assertEquals("ratelimit_requests_rate", result.queryId());
        assertEquals("req/s", result.unit());
        assertEquals(1, result.series().size());
        assertEquals(2, result.series().get(0).points().size());
        assertEquals(1.5, result.series().get(0).points().get(0).value());
    }
}
