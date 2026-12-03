package com.statesync.service;

import com.statesync.domain.Snapshot;
import com.statesync.domain.WorkflowSession;
import com.statesync.domain.enums.SnapshotReason;
import com.statesync.repo.SnapshotRepository;
import com.statesync.sync.SnapshotIntegrity;
import com.statesync.util.CanonicalJson;
import org.springframework.stereotype.Service;

@Service
public class SnapshotService {
    private final SnapshotRepository snapshots;
    private final SnapshotIntegrity integrity;

    public SnapshotService(SnapshotRepository snapshots, SnapshotIntegrity integrity) {
        this.snapshots = snapshots;
        this.integrity = integrity;
    }

    public Snapshot record(WorkflowSession session, SnapshotReason reason) {
        Snapshot snap = new Snapshot();
        snap.setSessionId(session.getId());
        snap.setUserId(session.getUser().getId());
        snap.setVersion(session.getStateVersion());
        String canonicalState = CanonicalJson.canonicalize(session.getState());
        snap.setState(canonicalState);
        snap.setStateHash(integrity.hash(canonicalState));
        if (integrity.hmacEnabled()) {
            snap.setStateHmac(integrity.hmac(canonicalState, session.getId(), session.getStateVersion()));
            snap.setHmacKeyId(integrity.keyId());
        }
        if (session.getLastDevice() != null) {
            snap.setDeviceId(session.getLastDevice().getId());
        }
        snap.setReason(reason);
        return snapshots.save(snap);
    }

    public Snapshot latestValid(String sessionId, Long userId) {
        var all = snapshots.findBySessionIdAndUserIdOrderByVersionDesc(sessionId, userId);
        for (Snapshot s : all) {
            if (integrity.verify(s)) {
                return s;
            }
        }
        return null;
    }

    public boolean newestIsCorrupt(String sessionId, Long userId) {
        var all = snapshots.findBySessionIdAndUserIdOrderByVersionDesc(sessionId, userId);
        if (all.isEmpty()) {
            return false;
        }
        return !integrity.verify(all.getFirst());
    }

    public boolean sessionStateMatchesSnapshot(WorkflowSession session) {
        return snapshots.findBySessionIdAndVersion(session.getId(), session.getStateVersion())
                .map(s -> integrity.hash(session.getState()).equalsIgnoreCase(s.getStateHash()) && integrity.verify(s))
                .orElse(true);
    }
}
