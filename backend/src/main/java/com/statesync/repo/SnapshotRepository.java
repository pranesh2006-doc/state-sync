package com.statesync.repo;

import com.statesync.domain.Snapshot;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface SnapshotRepository extends JpaRepository<Snapshot, Long> {
    Page<Snapshot> findBySessionIdAndUserIdOrderByVersionDesc(String sessionId, Long userId, Pageable pageable);
    List<Snapshot> findBySessionIdAndUserIdOrderByVersionDesc(String sessionId, Long userId);
    Optional<Snapshot> findBySessionIdAndVersion(String sessionId, int version);
}
