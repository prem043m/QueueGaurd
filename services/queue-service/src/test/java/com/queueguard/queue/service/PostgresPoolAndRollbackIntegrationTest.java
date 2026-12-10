package com.queueguard.queue.service;

import com.queueguard.queue.dto.QueueDtos.EnqueueRequest;
import com.queueguard.queue.dto.QueueDtos.EnqueueResponse;
import com.queueguard.queue.entity.QueueDef;
import com.queueguard.queue.queue.RedisReadyQueue;
import com.queueguard.queue.repo.MessageRepository;
import com.queueguard.queue.repo.QueueDefRepository;
import com.zaxxer.hikari.HikariDataSource;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionCallbackWithoutResult;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.Statement;
import java.time.Clock;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doNothing;

/**
 * Remaining Test Case B: PostgreSQL Pool Exhaustion (B1) and Transaction Rollback (B2).
 * Uses an isolated Testcontainers PostgreSQL 16 instance with a test-only HikariCP pool of size 2.
 */
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
@Import({IdempotentMessageInserter.class})
@Testcontainers
class PostgresPoolAndRollbackIntegrationTest {

    @Container
    private static final PostgreSQLContainer<?> POSTGRES =
            new PostgreSQLContainer<>("postgres:16-alpine");

    @Autowired
    private DataSource dataSource;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private QueueDefRepository queueDefRepository;

    @Autowired
    private IdempotentMessageInserter messageInserter;

    @MockBean
    private RedisReadyQueue readyQueue;

    private QueueService queueService;

    @DynamicPropertySource
    static void configureTestPool(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        // Deliberately small test-only HikariCP pool: max 2 connections, 1000ms acquisition timeout
        registry.add("spring.datasource.hikari.maximum-pool-size", () -> 2);
        registry.add("spring.datasource.hikari.minimum-idle", () -> 1);
        registry.add("spring.datasource.hikari.connection-timeout", () -> 1000);
    }

    @BeforeEach
    void setUp() {
        doNothing().when(readyQueue).push(anyString(), anyString(), anyInt(), any());
        queueService = new QueueService(
                queueDefRepository,
                messageRepository,
                messageInserter,
                readyQueue,
                60_000,
                new SimpleMeterRegistry(),
                Clock.systemUTC()
        );

        QueueDef queue = new QueueDef();
        queue.setName("pool-test-orders");
        queue.setDescription("Pool exhaustion & rollback test queue");
        queue.setMaxConcurrency(10);
        queue.setMaxAttempts(3);
        queueDefRepository.saveAndFlush(queue);
    }

    @AfterEach
    void tearDown() {
        messageRepository.deleteAll();
        queueDefRepository.deleteAll();
    }

    @Test
    @DisplayName("B1: Connection pool exhaustion (max=2) times out within ~1000ms and recovers when connections release")
    void connectionPoolExhaustionAndRecovery() throws Exception {
        HikariDataSource hikari = (HikariDataSource) dataSource;
        assertEquals(2, hikari.getMaximumPoolSize(), "Test pool max size must be 2");
        assertEquals(1000L, hikari.getConnectionTimeout(), "Test connection timeout must be 1000ms");

        Connection held1 = dataSource.getConnection();
        Connection held2 = dataSource.getConnection();
        try {
            held1.setAutoCommit(false);
            held2.setAutoCommit(false);
            try (Statement s1 = held1.createStatement(); Statement s2 = held2.createStatement()) {
                s1.execute("SELECT 1");
                s2.execute("SELECT 1");
            }

            assertEquals(2, hikari.getHikariPoolMXBean().getActiveConnections(),
                    "Both pool connections must be actively held");

            // Submit an additional operation while pool is 100% exhausted
            long start = System.currentTimeMillis();
            try {
                queueService.enqueue("pool-test-orders",
                        new EnqueueRequest("{\"msg\":\"blocked\"}", 1, "pool-exhausted-1", 0L));
                fail("Expected CannotCreateTransactionException or DataAccessException when pool is exhausted");
            } catch (CannotCreateTransactionException | DataAccessException expected) {
                // Expected pool acquisition timeout
            }
            long elapsed = System.currentTimeMillis() - start;
            System.out.printf("B1 Pool Exhaustion -> PoolMax=%d, ConfiguredTimeout=%dms, Held=%d, ActualTimeout=%dms%n",
                    hikari.getMaximumPoolSize(), hikari.getConnectionTimeout(), 2, elapsed);

            assertTrue(elapsed >= 900 && elapsed <= 3000,
                    "Acquisition must wait ~1000ms and not hang indefinitely; actual=" + elapsed + "ms");
        } finally {
            held1.rollback();
            held1.close();
            held2.rollback();
            held2.close();
        }

        // Verify pool recovered and subsequent operation succeeds
        EnqueueResponse recovered = queueService.enqueue("pool-test-orders",
                new EnqueueRequest("{\"msg\":\"recovered\"}", 1, "pool-recovered-1", 0L));
        assertNotNull(recovered.messageId());
        assertFalse(recovered.duplicate());
        assertEquals(1L, messageRepository.count());
        System.out.println("B1 Recovery -> Post-release enqueue succeeded, messageId=" + recovered.messageId());
    }

    @Test
    @DisplayName("B2: Transaction rollback discards earlier valid write and allows connection reuse")
    void transactionRollbackDiscardsWriteAndReusesConnection() {
        TransactionTemplate txTemplate = new TransactionTemplate(transactionManager);
        String rolledBackQueueName = "rolled-back-queue-" + System.nanoTime();
        String committedQueueName = "committed-queue-" + System.nanoTime();

        // 1. Start transaction, perform valid write, then force failure
        try {
            txTemplate.execute(new TransactionCallbackWithoutResult() {
                @Override
                protected void doInTransactionWithoutResult(TransactionStatus status) {
                    jdbcTemplate.update(
                            "INSERT INTO queue_defs (name, description, max_concurrency, max_attempts, created_at) VALUES (?, ?, ?, ?, NOW())",
                            rolledBackQueueName, "Should be rolled back", 5, 3
                    );

                    // Verify write is visible inside the active transaction before failure
                    Integer inTxCount = jdbcTemplate.queryForObject(
                            "SELECT COUNT(*) FROM queue_defs WHERE name = ?", Integer.class, rolledBackQueueName);
                    assertEquals(1, inTxCount, "Write must be visible inside uncommitted transaction");

                    // Force subsequent operation to fail
                    throw new IllegalStateException("Simulated downstream failure after DB write");
                }
            });
            fail("Expected IllegalStateException to trigger rollback");
        } catch (IllegalStateException expected) {
            // Expected
        }

        // 2. Verify via actual DB query that the earlier write was rolled back
        Integer postRollbackCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM queue_defs WHERE name = ?", Integer.class, rolledBackQueueName);
        assertEquals(0, postRollbackCount, "Rolled-back write MUST NOT exist in the database");

        // 3. Verify connection can be reused and subsequent valid transaction succeeds
        txTemplate.execute(new TransactionCallbackWithoutResult() {
            @Override
            protected void doInTransactionWithoutResult(TransactionStatus status) {
                jdbcTemplate.update(
                        "INSERT INTO queue_defs (name, description, max_concurrency, max_attempts, created_at) VALUES (?, ?, ?, ?, NOW())",
                        committedQueueName, "Should be committed", 5, 3
                );
            }
        });

        Integer committedCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM queue_defs WHERE name = ?", Integer.class, committedQueueName);
        assertEquals(1, committedCount, "Subsequent valid transaction must commit successfully");

        // Clean up extra test row
        jdbcTemplate.update("DELETE FROM queue_defs WHERE name = ?", committedQueueName);
        System.out.println("B2 Rollback -> Verified rolledBackCount=0, postRollbackCommitCount=1");
    }
}
