package com.statesync.service;

import com.statesync.domain.User;
import com.statesync.domain.WorkflowSession;
import com.statesync.domain.enums.ConflictStatus;
import com.statesync.domain.enums.SessionStatus;
import com.statesync.domain.enums.SnapshotReason;
import com.statesync.dto.session.SessionDtos;
import com.statesync.repo.ConflictRepository;
import com.statesync.repo.SessionRepository;
import com.statesync.sync.DocumentState;
import com.statesync.sync.UiStateAllowlist;
import com.statesync.util.CanonicalJson;
import com.statesync.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
public class SessionService {
    private final SessionRepository sessions;
    private final ConflictRepository conflicts;
    private final SnapshotService snapshotService;

    public SessionService(SessionRepository sessions, ConflictRepository conflicts, SnapshotService snapshotService) {
        this.sessions = sessions;
        this.conflicts = conflicts;
        this.snapshotService = snapshotService;
    }

    @Transactional
    public SessionDtos.SessionDetail create(User user, String name) {
        WorkflowSession s = new WorkflowSession();
        s.setId(UUID.randomUUID().toString());
        s.setUser(user);
        s.setName(name == null || name.isBlank() ? "Untitled workflow" : name);
        s.setStatus(SessionStatus.ACTIVE);
        s.setState(CanonicalJson.canonicalize(DocumentState.empty()));
        s.setStateVersion(0);
        s.setUiState(CanonicalJson.canonicalize(DocumentState.emptyUi()));
        s.setUiSeq(0);
        s.setLastSyncedAt(Instant.now());
        sessions.save(s);
        snapshotService.record(s, SnapshotReason.INITIAL);
        return toDetail(s, false);
    }

    @Transactional(readOnly = true)
    public List<SessionDtos.SessionSummary> list(User user, SessionStatus status) {
        List<WorkflowSession> list = status == null
                ? sessions.findByUserIdOrderByUpdatedAtDesc(user.getId())
                : sessions.findByUserIdAndStatusOrderByUpdatedAtDesc(user.getId(), status);
        return list.stream().map(s -> {
            boolean warn = snapshotService.newestIsCorrupt(s.getId(), user.getId());
            return new SessionDtos.SessionSummary(
                    s.getId(), s.getName(), s.getStatus(), s.getStateVersion(), s.getLastSyncedAt(),
                    s.getLastDevice() == null ? null : s.getLastDevice().getLabel(),
                    conflicts.countBySessionIdAndStatus(s.getId(), ConflictStatus.OPEN),
                    warn ? true : null
            );
        }).toList();
    }

    @Transactional(readOnly = true)
    public SessionDtos.SessionDetail get(User user, String id) {
        WorkflowSession s = sessions.findByIdAndUserId(id, user.getId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "not found"));
        boolean warn = snapshotService.newestIsCorrupt(s.getId(), user.getId())
                || !snapshotService.sessionStateMatchesSnapshot(s);
        return toDetail(s, warn);
    }

    @Transactional
    public SessionDtos.SessionDetail patch(User user, String id, SessionDtos.PatchRequest req) {
        WorkflowSession s = sessions.lockByIdAndUserId(id, user.getId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "not found"));
        if (req.name() != null && !req.name().isBlank()) {
            s.setName(req.name());
        }
        if (req.status() != null) {
            s.setStatus(req.status());
        }
        s.setUpdatedAt(Instant.now());
        sessions.save(s);
        boolean warn = snapshotService.newestIsCorrupt(s.getId(), user.getId())
                || !snapshotService.sessionStateMatchesSnapshot(s);
        return toDetail(s, warn);
    }

    private SessionDtos.SessionDetail toDetail(WorkflowSession s, boolean warn) {
        return new SessionDtos.SessionDetail(
                s.getId(), s.getName(), s.getStatus(), s.getStateVersion(),
                DocumentState.parse(s.getState()),
                UiStateAllowlist.parse(s.getUiState()),
                s.getUiSeq(),
                s.getLastSyncedAt(),
                s.getLastDevice() == null ? null : s.getLastDevice().getLabel(),
                warn ? true : null
        );
    }
}
