package com.statesync.repo;

import com.statesync.domain.ChangeRecord;
import com.statesync.domain.enums.ChangeStatus;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ChangeRepository extends JpaRepository<ChangeRecord, Long> {
    Optional<ChangeRecord> findByUserIdAndOperationId(Long userId, String operationId);
    List<ChangeRecord> findBySessionIdAndAppliedVersionGreaterThanAndStatusIn(
            String sessionId, int version, List<ChangeStatus> statuses);
}
