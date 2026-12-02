package com.queueguard.queue.service;

import com.queueguard.queue.entity.Message;
import com.queueguard.queue.repo.MessageRepository;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.Optional;

/**
 * Isolated transactional helper for message insertion and idempotency resolution.
 * Executes in an independent transaction boundary (REQUIRES_NEW) to ensure that
 * database uniqueness constraint violations (idx_msg_idem) do not corrupt or
 * mark the calling transaction rollback-only, enabling safe race-condition resolution.
 */
@Component
public class IdempotentMessageInserter {

    private final MessageRepository messages;

    public IdempotentMessageInserter(MessageRepository messages) {
        this.messages = messages;
    }

    /**
     * Saves and flushes the message in an isolated transaction.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Message insert(Message msg) {
        Message saved = messages.save(msg);
        messages.flush();
        return saved;
    }

    /**
     * Reads the committed message in an isolated clean read-only transaction.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW, readOnly = true)
    public Optional<Message> findExisting(String queueName, String idempotencyKey) {
        return messages.findByQueueNameAndIdempotencyKey(queueName, idempotencyKey);
    }
}
