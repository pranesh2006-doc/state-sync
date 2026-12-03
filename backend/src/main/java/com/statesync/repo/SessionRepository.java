package com.statesync.repo;

import com.statesync.domain.WorkflowSession;
import com.statesync.domain.enums.SessionStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface SessionRepository extends JpaRepository<WorkflowSession, String> {
    List<WorkflowSession> findByUserIdOrderByUpdatedAtDesc(Long userId);
    List<WorkflowSession> findByUserIdAndStatusOrderByUpdatedAtDesc(Long userId, SessionStatus status);
    Optional<WorkflowSession> findByIdAndUserId(String id, Long userId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from WorkflowSession s where s.id = :id and s.user.id = :userId")
    Optional<WorkflowSession> lockByIdAndUserId(@Param("id") String id, @Param("userId") Long userId);
}
