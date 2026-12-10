package com.queueguard.queue.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doNothing;

import com.queueguard.queue.dto.QueueDtos.EnqueueRequest;
import com.queueguard.queue.dto.QueueDtos.EnqueueResponse;
import com.queueguard.queue.entity.QueueDef;
import com.queueguard.queue.queue.RedisReadyQueue;
import com.queueguard.queue.repo.MessageRepository;
import com.queueguard.queue.repo.QueueDefRepository;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataAccessException;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.Statement;
import java.time.Clock;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Validates Phase 4.1.3 Requirement 2 (PostgreSQL Failure Simulation) and
 * Requirement 6 (Recovery Testing - Database Component) using an isolated Testcontainers PostgreSQL instance.
 */
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
@Import({IdempotentMessageInserter.class})
@Testcontainers
class PostgresFailureSimulationIntegrationTest {

    @Container
    private static final PostgreSQLContainer<?> POSTGRES =
            new PostgreSQLContainer<>("postgres:16-alpine");

    @Autowired
    private DataSource dataSource;

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private QueueDefRepository queueDefRepository;

    @Autowired
    private IdempotentMessageInserter messageInserter;

    @MockBean
    private RedisReadyQueue readyQueue;

    private QueueService queueService;
    private SimpleMeterRegistry meterRegistry;

    @DynamicPropertySource
    static void configureDataSource(DynamicPropertyRegistry registry) {
        // Enforce socketTimeout, loginTimeout, and connectTimeout (2 seconds) so paused container socket reads do not hang
        registry.add("spring.datasource.url", () -> POSTGRES.getJdbcUrl() + "&socketTimeout=2&loginTimeout=2&connectTimeout=2");
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        // Short HikariCP timeouts for failure testing
        registry.add("spring.datasource.hikari.connection-timeout", () -> 1500);
        registry.add("spring.datasource.hikari.validation-timeout", () -> 1000);
    }

    @BeforeEach
    void setUp() {
        doNothing().when(readyQueue).push(anyString(), anyString(), anyInt(), any());
        meterRegistry = new SimpleMeterRegistry();
        queueService = new QueueService(
                queueDefRepository,
                messageRepository,
                messageInserter,
                readyQueue,
                60_000,
                meterRegistry,
                Clock.systemUTC()
        );

        QueueDef queue = new QueueDef();
        queue.setName("orders");
        queue.setDescription("Orders queue for failure simulation testing");
        queue.setMaxConcurrency(10);
        queue.setMaxAttempts(3);
        queueDefRepository.saveAndFlush(queue);
    }

    @AfterEach
    void tearDown() {
        try {
            messageRepository.deleteAll();
            queueDefRepository.deleteAll();
        } catch (Exception ignored) {
        }
    }

    @Test
    @DisplayName("Requirement 2 & 6: PostgreSQL normal operation -> outage -> health transition -> recovery")
    void postgresNormalOutageAndRecoveryLifecycle() throws Exception {
        // 1. Normal operation before failure: enqueue a message
        String initialKey = "idem-pre-failure-001";
        EnqueueResponse initialResp = queueService.enqueue("orders",
                new EnqueueRequest("{\"item\":\"widget\",\"qty\":5}", 1, initialKey, 0L));
        assertNotNull(initialResp.messageId());
        assertFalse(initialResp.duplicate());
        assertEquals(1, messageRepository.count());

        // 2. Simulate PostgreSQL outage by pausing the container via Docker API
        POSTGRES.getDockerClient().pauseContainerCmd(POSTGRES.getContainerId()).exec();

        try {
            // 3. Application behavior during outage:
            // Requests requiring database access must fail cleanly without hanging indefinitely
            long outageStart = System.currentTimeMillis();
            try {
                queueService.enqueue("orders",
                        new EnqueueRequest("{\"item\":\"fail\",\"qty\":1}", 1, "idem-during-outage", 0L));
                fail("Expected DataAccessException or CannotCreateTransactionException during database outage");
            } catch (DataAccessException | CannotCreateTransactionException e) {
                // Expected: connection acquisition timed out
            }
            long outageDuration = System.currentTimeMillis() - outageStart;
            // Connection acquisition must timeout within ~4000ms (hikari connection-timeout=1500ms + socketTimeout=2s), NOT hang forever
            assertTrue(outageDuration < 6000,
                    "Connection acquisition must respect timeout budget, took " + outageDuration + "ms");

        } finally {
            // 4. Restore database availability
            POSTGRES.getDockerClient().unpauseContainerCmd(POSTGRES.getContainerId()).exec();
        }

        // Wait a brief moment for PostgreSQL daemon to resume socket processing
        Thread.sleep(1000);

        // 5. Verify successful application recovery:
        // Test connection directly
        try (Connection conn = dataSource.getConnection();
             Statement stmt = conn.createStatement()) {
            stmt.setQueryTimeout(2);
            boolean querySuccess = stmt.execute("SELECT 1");
            assertTrue(querySuccess, "Database connection must succeed after unpause");
        }

        // 6. Re-test idempotency and normal message enqueue after recovery
        // The original pre-failure message must still exist undamaged
        EnqueueResponse postRecoveryDuplicate = queueService.enqueue("orders",
                new EnqueueRequest("{\"item\":\"widget\",\"qty\":5}", 1, initialKey, 0L));
        assertEquals(initialResp.messageId(), postRecoveryDuplicate.messageId(),
                "Idempotency must remain consistent across database outage and recovery");
        assertTrue(postRecoveryDuplicate.duplicate(), "Duplicate must be detected accurately after recovery");

        // Enqueue a fresh message after recovery
        String postRecoveryKey = "idem-post-recovery-002";
        EnqueueResponse freshResp = queueService.enqueue("orders",
                new EnqueueRequest("{\"item\":\"gadget\",\"qty\":10}", 1, postRecoveryKey, 0L));
        assertNotNull(freshResp.messageId());
        assertFalse(freshResp.duplicate());
        assertEquals(2, messageRepository.count(), "Exactly 2 messages must exist in the recovered database");
    }
}
