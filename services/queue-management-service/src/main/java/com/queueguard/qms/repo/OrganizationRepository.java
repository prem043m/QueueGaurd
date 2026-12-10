package com.queueguard.qms.repo;
import com.queueguard.qms.domain.Organization;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
public interface OrganizationRepository extends JpaRepository<Organization, Long> {
 boolean existsByNameIgnoreCase(String name);
 List<Organization> findTop100ByOrderByCreatedAtDesc();
 List<Organization> findTop100ByNameContainingIgnoreCaseOrderByCreatedAtDesc(String name);
}
