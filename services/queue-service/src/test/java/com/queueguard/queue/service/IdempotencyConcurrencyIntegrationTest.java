package com.queueguard.queue.service;

import static org.assertj.core.api.Assertions.assertThat;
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
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
@Import({IdempotentMessageInserter.class})
@Testcontainers
class IdempotencyConcurrencyIntegrationTest {

    @Container
    private static final PostgreSQLContainer<?> POSTGRES =
            new PostgreSQLContainer<>("postgres:16-alpine");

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
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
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
        queue.setDescription("Orders queue for idempotency testing");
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
    void concurrentDuplicateEnqueuesProduceExactlyOneDatabaseRecordAndConsistentResponse() throws Exception {
        int threadCount = 4;
        String sharedIdemKey = "order-tx-999";
        ExecutorService executor = Executors.newFixedThreadPool(threadCount);
        CountDownLatch readyGate = new CountDownLatch(threadCount);
        CountDownLatch startGate = new CountDownLatch(1);

        List<Future<EnqueueResponse>> futures = new ArrayList<>();
        for (int i = 0; i < threadCount; i++) {
            final int idx = i;
            futures.add(executor.submit(() -> {
                readyGate.countDown();
                startGate.await();
                return queueService.enqueue("orders",
                        new EnqueueRequest("{\"orderId\":999,\"attempt\":" + idx + "}", 5, sharedIdemKey, 0L));
            }));
        }

        readyGate.await(5, TimeUnit.SECONDS);
        startGate.countDown(); // Release all threads simultaneously to race on DB insert

        List<EnqueueResponse> responses = new ArrayList<>();
        for (Future<EnqueueResponse> future : futures) {
            responses.add(future.get(10, TimeUnit.SECONDS));
        }
        executor.shutdown();

        // 1. All threads must receive the EXACT same message ID
        String primaryMessageId = responses.get(0).messageId();
        assertThat(primaryMessageId).isNotNull().isNotBlank();
        for (EnqueueResponse resp : responses) {
            assertThat(resp.messageId()).isEqualTo(primaryMessageId);
            assertThat(resp.queue()).isEqualTo("orders");
        }

        // 2. Exactly one thread must get duplicate=false; all other racers must get duplicate=true
        long initialInserts = responses.stream().filter(r -> !r.duplicate()).count();
        long duplicateResponses = responses.stream().filter(EnqueueResponse::duplicate).count();
        assertThat(initialInserts).isEqualTo(1L);
        assertThat(duplicateResponses).isEqualTo((long) (threadCount - 1));

        // 3. Exactly ONE message must exist in the database with this idempotency key
        long dbRecordCount = messageRepository.findAll().stream()
                .filter(m -> "orders".equals(m.getQueueName()) && sharedIdemKey.equals(m.getIdempotencyKey()))
                .count();
        assertThat(dbRecordCount).isEqualTo(1L);

        // 4. A subsequent retry with the same key returns the existing record
        EnqueueResponse subsequentRetry = queueService.enqueue("orders",
                new EnqueueRequest("{\"orderId\":999,\"retry\":true}", 5, sharedIdemKey, 0L));
        assertThat(subsequentRetry.messageId()).isEqualTo(primaryMessageId);
        assertThat(subsequentRetry.duplicate()).isTrue();
    }
}
