package com.statesync.service;

import com.statesync.domain.ChangeRecord;
import com.statesync.domain.enums.ChangeKind;
import com.statesync.domain.enums.ChangeStatus;
import com.statesync.domain.enums.RejectCode;
import com.statesync.repo.ChangeRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

@Service
public class RejectionWriter {
    private final ChangeRepository changes;

    public RejectionWriter(ChangeRepository changes) {
        this.changes = changes;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public ChangeRecord storeRejected(
            String operationId,
            ChangeKind kind,
            String sessionId,
            Long userId,
            Long deviceId,
            int baseVersion,
            String payloadHash,
            String patchJson,
            String supersedes,
            RejectCode code,
            String message,
            Instant clientTs
    ) {
        ChangeRecord rec = new ChangeRecord();
        rec.setOperationId(operationId);
        rec.setKind(kind);
        rec.setSessionId(sessionId == null ? "00000000-0000-0000-0000-000000000000" : sessionId);
        rec.setUserId(userId);
        rec.setDeviceId(deviceId == null ? 0L : deviceId);
        rec.setBaseVersion(baseVersion);
        rec.setStatus(ChangeStatus.REJECTED);
        rec.setRejectCode(code.name());
        rec.setRejectMessage(message);
        rec.setPayloadHash(payloadHash);
        rec.setPatch(patchJson == null ? "{}" : patchJson);
        rec.setSupersedesOperationId(supersedes);
        rec.setClientTs(clientTs == null ? Instant.now() : clientTs);
        return changes.save(rec);
    }
}
