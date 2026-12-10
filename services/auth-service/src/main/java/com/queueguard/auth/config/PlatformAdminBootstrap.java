package com.queueguard.auth.config;

import com.queueguard.auth.entity.UserAccount;
import com.queueguard.auth.repo.UserRepository;
import com.queueguard.common.security.PasswordHasher;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Controlled one-time server-side bootstrap for the initial PLATFORM_ADMIN account.
 * Reads PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD; never auto-promotes ORG_ADMINs.
 */
@Component
public class PlatformAdminBootstrap implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(PlatformAdminBootstrap.class);

    private final UserRepository users;
    private final String bootstrapEmail;
    private final String bootstrapPassword;

    public PlatformAdminBootstrap(
            UserRepository users,
            @Value("${queueguard.platform-admin.bootstrap-email:}") String bootstrapEmail,
            @Value("${queueguard.platform-admin.bootstrap-password:}") String bootstrapPassword) {
        this.users = users;
        this.bootstrapEmail = bootstrapEmail == null ? "" : bootstrapEmail.trim().toLowerCase();
        this.bootstrapPassword = bootstrapPassword == null ? "" : bootstrapPassword;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (bootstrapEmail.isEmpty() || bootstrapPassword.isBlank()) {
            return;
        }
        UserAccount existing = users.findByEmail(bootstrapEmail).orElse(null);
        if (existing == null) {
            UserAccount admin = new UserAccount();
            admin.setEmail(bootstrapEmail);
            admin.setPasswordHash(PasswordHasher.hash(bootstrapPassword));
            admin.setDisplayName("Platform Administrator");
            admin.setPlatformRole("PLATFORM_ADMIN");
            users.save(admin);
            log.info("Bootstrapped initial PLATFORM_ADMIN account for {}", bootstrapEmail);
        } else if (!"PLATFORM_ADMIN".equals(existing.getPlatformRole())) {
            existing.setPlatformRole("PLATFORM_ADMIN");
            users.save(existing);
            log.info("Assigned PLATFORM_ADMIN authority to configured bootstrap account {}", bootstrapEmail);
        }
    }
}
