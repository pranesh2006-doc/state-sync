package com.statesync.dto.sync;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.time.Instant;
import java.util.List;
import java.util.Map;

public final class SyncDtos {
    private SyncDtos() {}

    public record SyncRequest(
            String deviceId,
            List<OperationDto> operations,
            Map<String, Integer> known
    ) {}

    public record OperationDto(
            String operationId,
            String kind,
            String sessionId,
            Integer baseVersion,
            Instant clientTimestamp,
            ObjectNode payload,
            String supersedes,
            ObjectNode ui
    ) {}

    public record SyncResponse(
            List<OpResult> results,
            List<UiResult> uiResults,
            List<SessionStateView> sessions,
            Instant serverTime
    ) {}

    public record OpResult(
            String operationId,
            String status,
            String outcome,
            Integer appliedVersion,
            String conflictId,
            String rejectCode,
            Boolean resubmittable,
            String message,
            ObjectNode state
    ) {
        public static OpResult applied(String id, int version, ObjectNode state) {
            return new OpResult(id, "APPLIED", null, version, null, null, null, null, state);
        }

        public static OpResult merged(String id, int version, ObjectNode state) {
            return new OpResult(id, "MERGED", null, version, null, null, null, "merged automatically", state);
        }

        public static OpResult duplicate(String id, String outcome, Integer version, String conflictId) {
            return new OpResult(id, "DUPLICATE", outcome, version, conflictId, null, null, null, null);
        }

        public static OpResult conflict(String id, String conflictId) {
            return new OpResult(id, "CONFLICT", null, null, conflictId, null, null, null, null);
        }

        public static OpResult rejected(String id, String code, boolean resubmittable, String message) {
            return new OpResult(id, "REJECTED", null, null, null, code, resubmittable, message, null);
        }
    }

    public record UiResult(String sessionId, long uiSeq) {}

    public record SessionStateView(
            String id,
            int stateVersion,
            JsonNode state,
            JsonNode uiState,
            long uiSeq,
            Boolean integrityWarning
    ) {}

    public record RestoreRequest(String operationId, int version, int expectedVersion, Instant clientTimestamp) {}

    public record ResolveRequest(
            String operationId,
            int expectedServerVersion,
            Map<String, ResolutionChoice> resolutions,
            Instant clientTimestamp
    ) {}

    public record ResolutionChoice(String choice, JsonNode value) {}
}
