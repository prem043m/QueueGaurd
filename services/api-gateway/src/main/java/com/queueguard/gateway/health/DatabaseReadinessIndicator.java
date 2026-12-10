package com.queueguard.gateway.health;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthIndicator;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.Statement;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Health indicator for readiness probes that debounces transient connection pool saturation.
 * Prevents Kubernetes/load-balancers from prematurely dropping service instances during short bursts.
 * Transitions to DOWN only after sustained consecutive failures (threshold >= 3).
 */
@Component("databaseReadiness")
public class DatabaseReadinessIndicator implements HealthIndicator {

    private static final Logger log = LoggerFactory.getLogger(DatabaseReadinessIndicator.class);
    private static final int FAILURE_THRESHOLD = 3;

    private final DataSource dataSource;
    private final AtomicInteger consecutiveFailures = new AtomicInteger(0);

    public DatabaseReadinessIndicator(DataSource dataSource) {
        this.dataSource = dataSource;
    }

    @Override
    public Health health() {
        try (Connection conn = dataSource.getConnection();
             Statement stmt = conn.createStatement()) {
            stmt.setQueryTimeout(2);
            stmt.execute("SELECT 1");

            int previousFailures = consecutiveFailures.getAndSet(0);
            if (previousFailures > 0) {
                log.info("Database connectivity fully recovered after {} failures", previousFailures);
            }
            return Health.up()
                    .withDetail("state", "READY")
                    .withDetail("consecutiveFailures", 0)
                    .build();
        } catch (Exception ex) {
            int failures = consecutiveFailures.incrementAndGet();
            if (failures < FAILURE_THRESHOLD) {
                log.warn("Transient database health check failure ({}/{}): {}", failures, FAILURE_THRESHOLD, ex.getMessage());
                return Health.up()
                        .withDetail("state", "DEGRADED")
                        .withDetail("reason", "TEMPORARY_POOL_SATURATION_OR_DELAY")
                        .withDetail("consecutiveFailures", failures)
                        .withDetail("error", ex.getMessage())
                        .build();
            } else {
                log.error("Sustained database health check failure ({}/{}): marking NOT READY", failures, FAILURE_THRESHOLD, ex);
                return Health.down()
                        .withDetail("state", "OUT_OF_SERVICE")
                        .withDetail("reason", "SUSTAINED_DATABASE_UNAVAILABLE")
                        .withDetail("consecutiveFailures", failures)
                        .withDetail("error", ex.getMessage())
                        .build();
            }
        }
    }
}
