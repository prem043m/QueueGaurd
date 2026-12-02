package com.queueguard.gateway.health;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.Status;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class DatabaseReadinessIndicatorTest {

    private DataSource dataSource;
    private Connection connection;
    private Statement statement;
    private DatabaseReadinessIndicator indicator;

    @BeforeEach
    void setUp() throws SQLException {
        dataSource = mock(DataSource.class);
        connection = mock(Connection.class);
        statement = mock(Statement.class);

        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.createStatement()).thenReturn(statement);
        when(statement.execute("SELECT 1")).thenReturn(true);

        indicator = new DatabaseReadinessIndicator(dataSource);
    }

    @Test
    @DisplayName("Healthy database connection returns UP with state READY")
    void healthyDatabaseReturnsUp() {
        Health health = indicator.health();
        assertEquals(Status.UP, health.getStatus());
        assertEquals("READY", health.getDetails().get("state"));
        assertEquals(0, health.getDetails().get("consecutiveFailures"));
    }

    @Test
    @DisplayName("Transient pool saturation (1-2 failures) debounces and remains UP with state DEGRADED")
    void transientFailuresDebounceAsDegradedUp() throws SQLException {
        when(dataSource.getConnection()).thenThrow(new SQLException("Connection pool saturated (timeout 1500ms)"));

        // Probe 1: Transient saturation
        Health probe1 = indicator.health();
        assertEquals(Status.UP, probe1.getStatus(), "Probe 1 failure must debounce to UP");
        assertEquals("DEGRADED", probe1.getDetails().get("state"));
        assertEquals(1, probe1.getDetails().get("consecutiveFailures"));

        // Probe 2: Transient saturation continues
        Health probe2 = indicator.health();
        assertEquals(Status.UP, probe2.getStatus(), "Probe 2 failure must debounce to UP");
        assertEquals("DEGRADED", probe2.getDetails().get("state"));
        assertEquals(2, probe2.getDetails().get("consecutiveFailures"));
    }

    @Test
    @DisplayName("Sustained database outage (>= 3 failures) transitions readiness to DOWN")
    void sustainedFailureTransitionsToDown() throws SQLException {
        when(dataSource.getConnection()).thenThrow(new SQLException("Database connection refused"));

        indicator.health(); // 1
        indicator.health(); // 2
        Health probe3 = indicator.health(); // 3

        assertEquals(Status.DOWN, probe3.getStatus(), "Probe 3 failure must transition readiness to DOWN");
        assertEquals("OUT_OF_SERVICE", probe3.getDetails().get("state"));
        assertEquals("SUSTAINED_DATABASE_UNAVAILABLE", probe3.getDetails().get("reason"));
        assertEquals(3, probe3.getDetails().get("consecutiveFailures"));
    }

    @Test
    @DisplayName("Immediate recovery after sustained outage resets failures and returns UP")
    void immediateRecoveryResetsFailures() throws SQLException {
        when(dataSource.getConnection()).thenThrow(new SQLException("Network unreachable"));

        // Fail 3 times -> goes DOWN
        indicator.health();
        indicator.health();
        Health downHealth = indicator.health();
        assertEquals(Status.DOWN, downHealth.getStatus());

        // Now database recovers
        doReturn(connection).when(dataSource).getConnection();
        Health recoveredHealth = indicator.health();

        assertEquals(Status.UP, recoveredHealth.getStatus(), "Recovered probe must return UP immediately");
        assertEquals("READY", recoveredHealth.getDetails().get("state"));
        assertEquals(0, recoveredHealth.getDetails().get("consecutiveFailures"));
    }
}
