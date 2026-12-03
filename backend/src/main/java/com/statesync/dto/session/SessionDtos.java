package com.statesync.dto.session;

import com.fasterxml.jackson.databind.JsonNode;
import com.statesync.domain.enums.SessionStatus;

import java.time.Instant;

public final class SessionDtos {
    private SessionDtos() {}

    public record CreateRequest(String name) {}

    public record PatchRequest(String name, SessionStatus status) {}

    public record SessionSummary(
            String id,
            String name,
            SessionStatus status,
            int stateVersion,
            Instant lastSyncedAt,
            String lastDevice,
            long openConflicts,
            Boolean integrityWarning
    ) {}

    public record SessionDetail(
            String id,
            String name,
            SessionStatus status,
            int stateVersion,
            JsonNode state,
            JsonNode uiState,
            long uiSeq,
            Instant lastSyncedAt,
            String lastDevice,
            Boolean integrityWarning
    ) {}

    public record SnapshotView(
            int version,
            Instant createdAt,
            Long device,
            String reason,
            boolean verified
    ) {}
}
