package com.statesync.repo;

import com.statesync.domain.ConflictRecord;
import com.statesync.domain.enums.ConflictStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ConflictRepository extends JpaRepository<ConflictRecord, String> {
    List<ConflictRecord> findByUserIdAndStatusOrderByCreatedAtDesc(Long userId, ConflictStatus status);
    long countByUserIdAndStatus(Long userId, ConflictStatus status);
    long countBySessionIdAndStatus(String sessionId, ConflictStatus status);
    Optional<ConflictRecord> findByChangeId(Long changeId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from ConflictRecord c where c.id = :id and c.userId = :userId")
    Optional<ConflictRecord> lockByIdAndUserId(@Param("id") String id, @Param("userId") Long userId);
}
