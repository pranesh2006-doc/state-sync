package com.statesync.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.statesync.domain.*;
import com.statesync.domain.enums.*;
import com.statesync.dto.sync.SyncDtos;
import com.statesync.repo.*;
import com.statesync.sync.*;
import com.statesync.util.CanonicalJson;
import com.statesync.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.*;

@Service
public class SyncService {
    private static final List<ChangeStatus> APPLIED_LIKE = List.of(ChangeStatus.APPLIED, ChangeStatus.MERGED);

    private final SessionRepository sessions;
    private final DeviceRepository devices;
    private final ChangeRepository changes;
    private final ConflictRepository conflicts;
    private final SnapshotRepository snapshots;
    private final MergeEngine mergeEngine = new MergeEngine();
    private final PatchValidator validator;
    private final SnapshotService snapshotService;
    private final TransactionTemplate tx;

    public SyncService(
            SessionRepository sessions,
            DeviceRepository devices,
            ChangeRepository changes,
            ConflictRepository conflicts,
            SnapshotRepository snapshots,
            PatchValidator validator,
            SnapshotService snapshotService,
            PlatformTransactionManager txManager
    ) {
        this.sessions = sessions;
        this.devices = devices;
        this.changes = changes;
        this.conflicts = conflicts;
        this.snapshots = snapshots;
        this.validator = validator;
        this.snapshotService = snapshotService;
        this.tx = new TransactionTemplate(txManager);
        this.tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }

    public SyncDtos.SyncResponse sync(User user, SyncDtos.SyncRequest request) {
        if (request == null || request.deviceId() == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "MALFORMED", "deviceId required");
        }
        Device device = tx.execute(status -> {
            Device d = devices.findByUserIdAndDeviceUuid(user.getId(), request.deviceId())
                    .orElseGet(() -> {
                        Device created = new Device();
                        created.setUser(user);
                        created.setDeviceUuid(request.deviceId());
                        created.setLabel("browser");
                        return devices.save(created);
                    });
            if (d.getRevokedAt() != null) {
                throw new ApiException(HttpStatus.UNAUTHORIZED, "DEVICE_REVOKED", "Device revoked");
            }
            d.setLastSeenAt(Instant.now());
            return devices.save(d);
        });

        List<SyncDtos.OpResult> results = new ArrayList<>();
        List<SyncDtos.UiResult> uiResults = new ArrayList<>();
        Set<String> dirtySessions = new LinkedHashSet<>();
        Map<String, Integer> known = request.known() == null ? Map.of() : request.known();

        List<SyncDtos.OperationDto> ops = request.operations() == null ? List.of() : request.operations();
        for (SyncDtos.OperationDto op : ops) {
            if ("UI".equalsIgnoreCase(op.kind())) {
                UiApplyOutcome uiOutcome = tx.execute(s -> applyUi(user, device, op));
                if (uiOutcome != null && uiOutcome.result() != null) {
                    uiResults.add(uiOutcome.result());
                    dirtySessions.add(uiOutcome.result().sessionId());
                } else if (uiOutcome != null) {
                    results.add(uiOutcome.rejection());
                }
                continue;
            }
            SyncDtos.OpResult result = tx.execute(s -> applyEditLike(user, device, op));
            results.add(result);
            if (op.sessionId() != null) {
                dirtySessions.add(op.sessionId());
            }
        }

        List<SyncDtos.SessionStateView> sessionViews = tx.execute(st -> {
            List<SyncDtos.SessionStateView> views = new ArrayList<>();
            Set<String> toLoad = new LinkedHashSet<>(dirtySessions);
            toLoad.addAll(known.keySet());
            for (String sid : toLoad) {
                sessions.findByIdAndUserId(sid, user.getId()).ifPresent(s -> {
                    int knownV = known.getOrDefault(sid, -1);
                    boolean dirty = dirtySessions.contains(sid);
                    if (dirty || knownV < s.getStateVersion()) {
                        boolean warn = snapshotService.newestIsCorrupt(s.getId(), user.getId())
                                || !snapshotService.sessionStateMatchesSnapshot(s);
                        views.add(new SyncDtos.SessionStateView(
                                s.getId(),
                                s.getStateVersion(),
                                DocumentState.parse(s.getState()),
                                UiStateAllowlist.parse(s.getUiState()),
                                s.getUiSeq(),
                                warn ? true : null
                        ));
                    }
                });
            }
            return views;
        });
        return new SyncDtos.SyncResponse(results, uiResults, sessionViews, Instant.now());
    }

    public SyncDtos.OpResult applySingleEdit(User user, String sessionId, SyncDtos.OperationDto op, String deviceUuid) {
        SyncDtos.SyncResponse resp = sync(user, new SyncDtos.SyncRequest(
                deviceUuid,
                List.of(new SyncDtos.OperationDto(
                        op.operationId(), "EDIT", sessionId, op.baseVersion(), op.clientTimestamp(),
                        op.payload(), op.supersedes(), null)),
                Map.of(sessionId, op.baseVersion() == null ? 0 : op.baseVersion())
        ));
        return resp.results().getFirst();
    }

    private record UiApplyOutcome(SyncDtos.UiResult result, SyncDtos.OpResult rejection) {}

    private UiApplyOutcome applyUi(User user, Device device, SyncDtos.OperationDto op) {
        String opId = op.operationId() == null ? UUID.randomUUID().toString() : op.operationId();
        if (op.sessionId() == null) {
            return new UiApplyOutcome(null, SyncDtos.OpResult.rejected(opId, RejectCode.SESSION_NOT_FOUND.name(), false, "session not found"));
        }
        Optional<WorkflowSession> locked = sessions.lockByIdAndUserId(op.sessionId(), user.getId());
        if (locked.isEmpty()) {
            return new UiApplyOutcome(null, SyncDtos.OpResult.rejected(opId, RejectCode.SESSION_NOT_FOUND.name(), false, "session not found"));
        }
        WorkflowSession session = locked.get();
        ObjectNode patch = op.ui() != null ? op.ui() : CanonicalJson.mapper().createObjectNode();
        if (op.payload() != null && op.payload().has("ui") && op.payload().get("ui").isObject()) {
            patch = (ObjectNode) op.payload().get("ui");
        }
        PatchValidator.Failure fail = UiStateAllowlist.validate(patch);
        if (fail != null) {
            return new UiApplyOutcome(null, SyncDtos.OpResult.rejected(opId, fail.code().name(), false, fail.message()));
        }
        ObjectNode current = UiStateAllowlist.parse(session.getUiState());
        ObjectNode next = UiStateAllowlist.merge(current, patch);
        session.setUiState(CanonicalJson.canonicalize(next));
        session.setUiSeq(session.getUiSeq() + 1);
        session.setUiDevice(device);
        session.setUiUpdatedAt(Instant.now());
        sessions.save(session);
        return new UiApplyOutcome(new SyncDtos.UiResult(session.getId(), session.getUiSeq()), null);
    }

    private SyncDtos.OpResult applyEditLike(User user, Device device, SyncDtos.OperationDto op) {
        if (op.operationId() == null) {
            return SyncDtos.OpResult.rejected(UUID.randomUUID().toString(), RejectCode.VALIDATION_FAILED.name(), true, "operationId required");
        }
        if (op.kind() != null && !op.kind().isBlank() && !"EDIT".equalsIgnoreCase(op.kind())) {
            return SyncDtos.OpResult.rejected(op.operationId(), RejectCode.VALIDATION_FAILED.name(), true, "unsupported kind in /sync");
        }
        ChangeKind kind = ChangeKind.EDIT;
        String payloadJson = op.payload() == null ? "{}" : CanonicalJson.canonicalize(op.payload());
        String payloadHash = CanonicalJson.sha256Hex(payloadJson);

        if (op.sessionId() == null) {
            return SyncDtos.OpResult.rejected(op.operationId(), RejectCode.SESSION_NOT_FOUND.name(), false, "session not found");
        }
        Optional<WorkflowSession> locked = sessions.lockByIdAndUserId(op.sessionId(), user.getId());
        if (locked.isEmpty()) {
            return SyncDtos.OpResult.rejected(op.operationId(), RejectCode.SESSION_NOT_FOUND.name(), false, "session not found");
        }
        WorkflowSession session = locked.get();

        Optional<ChangeRecord> existing = changes.findByUserIdAndOperationId(user.getId(), op.operationId());
        if (existing.isPresent()) {
            ChangeRecord rec = existing.get();
            if (!rec.getPayloadHash().equalsIgnoreCase(payloadHash)) {
                return SyncDtos.OpResult.rejected(op.operationId(), RejectCode.OPERATION_ID_REUSE.name(), true, "same ID different payload");
            }
            return duplicateResult(rec);
        }

        if (op.supersedes() != null) {
            Optional<ChangeRecord> prior = changes.findByUserIdAndOperationId(user.getId(), op.supersedes());
            if (prior.isEmpty() || prior.get().getStatus() != ChangeStatus.REJECTED
                    || !prior.get().getSessionId().equals(session.getId())) {
                persistRejected(op, kind, session, user, device, payloadHash, payloadJson, RejectCode.INVALID_SUPERSEDES, "invalid supersedes");
                return SyncDtos.OpResult.rejected(op.operationId(), RejectCode.INVALID_SUPERSEDES.name(), true, "invalid supersedes");
            }
        }

        if (session.getStatus() != SessionStatus.ACTIVE) {
            persistRejected(op, kind, session, user, device, payloadHash, payloadJson, RejectCode.SESSION_ARCHIVED, "session archived");
            return SyncDtos.OpResult.rejected(op.operationId(), RejectCode.SESSION_ARCHIVED.name(), true, "session archived");
        }

        Map<String, JsonNode> set = new LinkedHashMap<>();
        Set<String> unset = new LinkedHashSet<>();
        parsePatch(op.payload(), set, unset);
        PatchValidator.Failure fail = validator.validate(set, unset, payloadJson);
        if (fail != null) {
            persistRejected(op, kind, session, user, device, payloadHash, payloadJson, fail.code(), fail.message());
            return SyncDtos.OpResult.rejected(op.operationId(), fail.code().name(), resubmittable(fail.code()), fail.message());
        }

        int current = session.getStateVersion();
        int base = op.baseVersion() == null ? 0 : op.baseVersion();
        if (base > current) {
            persistRejected(op, kind, session, user, device, payloadHash, payloadJson, RejectCode.BASE_VERSION_AHEAD, "baseVersion ahead of server");
            return SyncDtos.OpResult.rejected(op.operationId(), RejectCode.BASE_VERSION_AHEAD.name(), true, "baseVersion ahead of server");
        }

        ObjectNode state = DocumentState.parse(session.getState());
        Map<String, JsonNode> currentFields = DocumentState.fieldsMap(state);
        Set<String> patchKeys = new LinkedHashSet<>();
        patchKeys.addAll(set.keySet());
        patchKeys.addAll(unset);

        if (base == current) {
            ObjectNode next = DocumentState.applyPatch(state, set, unset);
            return persistApplied(session, device, user, op, kind, payloadHash, payloadJson, next, ChangeStatus.APPLIED, SnapshotReason.CHANGE);
        }

        Set<String> serverChanged = serverChangedKeys(session.getId(), base, device.getId());
        Map<String, JsonNode> incoming = new LinkedHashMap<>(set);
        for (String u : unset) {
            incoming.put(u, CanonicalJson.mapper().nullNode());
        }
        MergeEngine.Result merge = mergeEngine.evaluate(patchKeys, incoming, currentFields, serverChanged);
        if (merge.conflict()) {
            return persistConflict(session, device, user, op, kind, payloadHash, payloadJson, merge.overlap(), set, unset, currentFields);
        }
        ObjectNode next = DocumentState.applyPatch(state, set, unset);
        return persistApplied(session, device, user, op, kind, payloadHash, payloadJson, next, ChangeStatus.MERGED, SnapshotReason.MERGE);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED, noRollbackFor = ApiException.class)
    public Map<String, Object> restore(User user, String sessionId, SyncDtos.RestoreRequest req, String deviceUuid) {
        Device device = requireDevice(user, deviceUuid);
        WorkflowSession session = sessions.lockByIdAndUserId(sessionId, user.getId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "not found"));
        Optional<ChangeRecord> existing = changes.findByUserIdAndOperationId(user.getId(), req.operationId());
        if (existing.isPresent()) {
            return Map.of("appliedVersion", existing.get().getAppliedVersion(), "state", DocumentState.parse(session.getState()));
        }
        if (session.getStateVersion() != req.expectedVersion()) {
            throw new ApiException(HttpStatus.CONFLICT, "STALE_VERSION", "expectedVersion stale");
        }
        Snapshot snap = snapshots.findBySessionIdAndVersion(sessionId, req.version())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "snapshot not found"));
        ObjectNode restored = DocumentState.parse(snap.getState());
        int nextVersion = session.getStateVersion() + 1;
        session.setState(CanonicalJson.canonicalize(restored));
        session.setStateVersion(nextVersion);
        session.setLastDevice(device);
        session.setLastSyncedAt(Instant.now());
        sessions.save(session);
        snapshotService.record(session, SnapshotReason.RESTORE);
        ChangeRecord rec = new ChangeRecord();
        rec.setOperationId(req.operationId());
        rec.setKind(ChangeKind.RESTORE);
        rec.setSessionId(sessionId);
        rec.setUserId(user.getId());
        rec.setDeviceId(device.getId());
        rec.setBaseVersion(req.expectedVersion());
        rec.setAppliedVersion(nextVersion);
        rec.setStatus(ChangeStatus.APPLIED);
        rec.setPayloadHash(CanonicalJson.sha256OfJson(snap.getState()));
        rec.setPatch("{\"restoreVersion\":" + req.version() + "}");
        rec.setClientTs(req.clientTimestamp() == null ? Instant.now() : req.clientTimestamp());
        changes.save(rec);
        return Map.of("appliedVersion", nextVersion, "state", restored);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED, noRollbackFor = ApiException.class)
    public Map<String, Object> resolve(User user, String conflictId, SyncDtos.ResolveRequest req, String deviceUuid) {
        Device device = requireDevice(user, deviceUuid);
        ConflictRecord conflict = conflicts.lockByIdAndUserId(conflictId, user.getId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "not found"));
        Optional<ChangeRecord> existing = changes.findByUserIdAndOperationId(user.getId(), req.operationId());
        if (existing.isPresent()) {
            WorkflowSession s = sessions.findById(conflict.getSessionId()).orElseThrow();
            return Map.of("appliedVersion", existing.get().getAppliedVersion(), "state", DocumentState.parse(s.getState()));
        }
        if (conflict.getStatus() == ConflictStatus.RESOLVED) {
            WorkflowSession s = sessions.findById(conflict.getSessionId()).orElseThrow();
            JsonNode resJson = null;
            try {
                if (conflict.getResolution() != null) {
                    resJson = CanonicalJson.mapper().readTree(conflict.getResolution());
                }
            } catch (Exception ignored) {}
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("code", "CONFLICT_ALREADY_RESOLVED");
            body.put("message", "already resolved");
            body.put("appliedVersion", conflict.getResolvedVersion());
            body.put("state", DocumentState.parse(s.getState()));
            body.put("resolutionOperationId", conflict.getResolutionOperationId());
            if (resJson != null) {
                body.put("resolution", resJson);
            }
            throw new ApiException(HttpStatus.CONFLICT, "CONFLICT_ALREADY_RESOLVED", "already resolved", body);
        }
        WorkflowSession session = sessions.lockByIdAndUserId(conflict.getSessionId(), user.getId()).orElseThrow();
        ObjectNode fieldsDoc;
        try {
            fieldsDoc = (ObjectNode) CanonicalJson.mapper().readTree(conflict.getFields());
        } catch (Exception e) {
            throw new ApiException(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL", "corrupt conflict");
        }
        Set<String> paths = new LinkedHashSet<>();
        fieldsDoc.fieldNames().forEachRemaining(paths::add);
        if (req.resolutions() == null || !req.resolutions().keySet().containsAll(paths)) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "INCOMPLETE_RESOLUTION", "missing path");
        }

        if (session.getStateVersion() != conflict.getServerVersion()) {
            Set<String> changed = serverChangedKeys(session.getId(), conflict.getServerVersion(), -1);
            boolean overlapping = paths.stream().anyMatch(changed::contains);
            if (overlapping) {
                refreshConflictServerValues(conflict, session, fieldsDoc);
                conflicts.save(conflict);
                throw new ApiException(HttpStatus.CONFLICT, "STALE_RESOLUTION", "conflict refreshed",
                        Map.of("code", "STALE_RESOLUTION", "message", "conflict refreshed", "conflict", conflictView(conflict)));
            }
        }

        ObjectNode state = DocumentState.parse(session.getState());
        ObjectNode fieldNode = (ObjectNode) state.with("fields");
        ObjectNode resolutionJson = CanonicalJson.mapper().createObjectNode();
        for (String path : paths) {
            SyncDtos.ResolutionChoice choice = req.resolutions().get(path);
            JsonNode value = resolveValue(choice, fieldsDoc.get(path));
            PatchValidator.Failure fail = validator.validateKeyValue(path, value);
            if (fail != null && !value.isNull()) {
                throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, fail.code().name(), fail.message());
            }
            if (value.isNull()) {
                fieldNode.remove(path);
            } else {
                fieldNode.set(path, value);
            }
            resolutionJson.set(path, CanonicalJson.mapper().valueToTree(choice));
        }
        int nextVersion = session.getStateVersion() + 1;
        session.setState(CanonicalJson.canonicalize(state));
        session.setStateVersion(nextVersion);
        session.setLastDevice(device);
        session.setLastSyncedAt(Instant.now());
        sessions.save(session);
        snapshotService.record(session, SnapshotReason.CONFLICT_RESOLUTION);

        ChangeRecord rec = new ChangeRecord();
        rec.setOperationId(req.operationId());
        rec.setKind(ChangeKind.RESOLUTION);
        rec.setSessionId(session.getId());
        rec.setUserId(user.getId());
        rec.setDeviceId(device.getId());
        rec.setBaseVersion(conflict.getServerVersion());
        rec.setAppliedVersion(nextVersion);
        rec.setStatus(ChangeStatus.APPLIED);
        rec.setPayloadHash(CanonicalJson.sha256Hex(CanonicalJson.canonicalize(resolutionJson)));
        rec.setPatch(CanonicalJson.canonicalize(resolutionJson));
        rec.setResolvesConflictId(conflict.getId());
        rec.setClientTs(req.clientTimestamp() == null ? Instant.now() : req.clientTimestamp());
        changes.save(rec);

        conflict.setStatus(ConflictStatus.RESOLVED);
        conflict.setResolution(CanonicalJson.canonicalize(resolutionJson));
        conflict.setResolutionOperationId(req.operationId());
        conflict.setResolvedVersion(nextVersion);
        conflict.setResolvedAt(Instant.now());
        conflicts.save(conflict);
        return Map.of("appliedVersion", nextVersion, "state", DocumentState.parse(session.getState()));
    }

    private void refreshConflictServerValues(ConflictRecord conflict, WorkflowSession session, ObjectNode fieldsDoc) {
        ObjectNode currentFields = (ObjectNode) DocumentState.parse(session.getState()).with("fields");
        long serverDevId = session.getLastDevice() == null ? 0 : session.getLastDevice().getId();
        String serverAt = (session.getLastSyncedAt() != null ? session.getLastSyncedAt() : Instant.now()).toString();
        Iterator<Map.Entry<String, JsonNode>> it = fieldsDoc.fields();
        while (it.hasNext()) {
            Map.Entry<String, JsonNode> e = it.next();
            ObjectNode triple = (ObjectNode) e.getValue();
            JsonNode serverVal = currentFields.get(e.getKey());
            triple.set("server", serverVal == null ? CanonicalJson.mapper().nullNode() : serverVal);
            triple.put("serverDeviceId", serverDevId);
            triple.put("serverAt", serverAt);
        }
        conflict.setFields(CanonicalJson.canonicalize(fieldsDoc));
        conflict.setServerVersion(session.getStateVersion());
        conflict.setUpdatedAt(Instant.now());
    }

    private Map<String, Object> conflictView(ConflictRecord c) {
        try {
            return Map.of(
                    "id", c.getId(),
                    "sessionId", c.getSessionId(),
                    "serverVersion", c.getServerVersion(),
                    "baseVersion", c.getBaseVersion(),
                    "status", c.getStatus().name(),
                    "fields", CanonicalJson.mapper().readTree(c.getFields())
            );
        } catch (Exception e) {
            return Map.of("id", c.getId());
        }
    }

    private JsonNode resolveValue(SyncDtos.ResolutionChoice choice, JsonNode fieldTriple) {
        if (choice == null || choice.choice() == null) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "INCOMPLETE_RESOLUTION", "missing choice");
        }
        return switch (choice.choice()) {
            case "LOCAL" -> fieldTriple.get("local");
            case "SERVER" -> fieldTriple.get("server");
            case "CUSTOM" -> choice.value();
            default -> throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "INCOMPLETE_RESOLUTION", "bad choice");
        };
    }

    private Device requireDevice(User user, String deviceUuid) {
        if (deviceUuid == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "MALFORMED", "X-Device-Id required");
        }
        return devices.findByUserIdAndDeviceUuid(user.getId(), deviceUuid)
                .orElseThrow(() -> new ApiException(HttpStatus.BAD_REQUEST, "UNKNOWN_DEVICE", "unknown device"));
    }

    private Set<String> serverChangedKeys(String sessionId, int baseVersion, long excludeDeviceId) {
        Set<String> keys = new LinkedHashSet<>();
        List<ChangeRecord> recs = changes.findBySessionIdAndAppliedVersionGreaterThanAndStatusIn(
                sessionId, baseVersion, APPLIED_LIKE);
        for (ChangeRecord rec : recs) {
            if (excludeDeviceId > 0 && rec.getDeviceId().equals(excludeDeviceId)) {
                continue;
            }
            if (rec.getKind() == ChangeKind.RESTORE && rec.getAppliedVersion() != null) {
                int v = rec.getAppliedVersion();
                Map<String, JsonNode> prev = snapshots.findBySessionIdAndVersion(sessionId, v - 1)
                        .map(s -> DocumentState.fieldsMap(DocumentState.parse(s.getState())))
                        .orElse(Map.of());
                Map<String, JsonNode> next = snapshots.findBySessionIdAndVersion(sessionId, v)
                        .map(s -> DocumentState.fieldsMap(DocumentState.parse(s.getState())))
                        .orElse(Map.of());
                Set<String> all = new LinkedHashSet<>(prev.keySet());
                all.addAll(next.keySet());
                for (String k : all) {
                    if (!Objects.equals(prev.get(k), next.get(k))) {
                        keys.add(k);
                    }
                }
                continue;
            }
            try {
                JsonNode patch = CanonicalJson.mapper().readTree(rec.getPatch());
                if (patch.has("set") && patch.get("set").isObject()) {
                    patch.get("set").fieldNames().forEachRemaining(keys::add);
                }
                if (patch.has("unset") && patch.get("unset").isArray()) {
                    patch.get("unset").forEach(n -> keys.add(n.asText()));
                }
                if (patch.isObject() && !patch.has("set")) {
                    patch.fieldNames().forEachRemaining(keys::add);
                }
            } catch (Exception ignored) {
            }
        }
        return keys;
    }

    private SyncDtos.OpResult persistApplied(
            WorkflowSession session, Device device, User user, SyncDtos.OperationDto op,
            ChangeKind kind, String payloadHash, String payloadJson, ObjectNode next,
            ChangeStatus status, SnapshotReason reason
    ) {
        int nextVersion = session.getStateVersion() + 1;
        session.setState(CanonicalJson.canonicalize(next));
        session.setStateVersion(nextVersion);
        session.setLastDevice(device);
        session.setLastSyncedAt(Instant.now());
        sessions.save(session);
        snapshotService.record(session, reason);
        ChangeRecord rec = baseChange(op, kind, session, user, device, payloadHash, payloadJson);
        rec.setAppliedVersion(nextVersion);
        rec.setStatus(status);
        changes.save(rec);
        if (status == ChangeStatus.MERGED) {
            return SyncDtos.OpResult.merged(op.operationId(), nextVersion, DocumentState.parse(session.getState()));
        }
        return SyncDtos.OpResult.applied(op.operationId(), nextVersion, DocumentState.parse(session.getState()));
    }

    private SyncDtos.OpResult persistConflict(
            WorkflowSession session, Device device, User user, SyncDtos.OperationDto op,
            ChangeKind kind, String payloadHash, String payloadJson,
            Set<String> overlap, Map<String, JsonNode> set, Set<String> unset,
            Map<String, JsonNode> currentFields
    ) {
        ChangeRecord rec = baseChange(op, kind, session, user, device, payloadHash, payloadJson);
        rec.setStatus(ChangeStatus.CONFLICT);
        changes.save(rec);
        int baseVersion = op.baseVersion() == null ? 0 : op.baseVersion();
        ObjectNode baseFields = snapshots.findBySessionIdAndVersion(session.getId(), baseVersion)
                .map(snap -> (ObjectNode) DocumentState.parse(snap.getState()).with("fields"))
                .orElseGet(() -> CanonicalJson.mapper().createObjectNode());
        String serverAt = (session.getLastSyncedAt() != null ? session.getLastSyncedAt() : Instant.now()).toString();
        ObjectNode fields = CanonicalJson.mapper().createObjectNode();
        for (String path : overlap) {
            ObjectNode triple = CanonicalJson.mapper().createObjectNode();
            JsonNode local = set.containsKey(path) ? set.get(path) : CanonicalJson.mapper().nullNode();
            if (unset.contains(path)) {
                local = CanonicalJson.mapper().nullNode();
            }
            JsonNode server = currentFields.get(path);
            JsonNode baseVal = baseFields.get(path);
            triple.set("base", baseVal == null ? CanonicalJson.mapper().nullNode() : baseVal);
            triple.set("local", local);
            triple.set("server", server == null ? CanonicalJson.mapper().nullNode() : server);
            triple.put("serverDeviceId", session.getLastDevice() == null ? 0 : session.getLastDevice().getId());
            triple.put("serverAt", serverAt);
            fields.set(path, triple);
        }
        ConflictRecord conflict = new ConflictRecord();
        conflict.setId(UUID.randomUUID().toString());
        conflict.setSessionId(session.getId());
        conflict.setUserId(user.getId());
        conflict.setChangeId(rec.getId());
        conflict.setBaseVersion(op.baseVersion() == null ? 0 : op.baseVersion());
        conflict.setServerVersion(session.getStateVersion());
        conflict.setStatus(ConflictStatus.OPEN);
        conflict.setFields(CanonicalJson.canonicalize(fields));
        conflicts.save(conflict);
        return SyncDtos.OpResult.conflict(op.operationId(), conflict.getId());
    }

    private void persistRejected(
            SyncDtos.OperationDto op, ChangeKind kind, WorkflowSession session, User user, Device device,
            String payloadHash, String payloadJson, RejectCode code, String message
    ) {
        ChangeRecord rec = baseChange(op, kind, session, user, device, payloadHash, payloadJson);
        rec.setStatus(ChangeStatus.REJECTED);
        rec.setRejectCode(code.name());
        rec.setRejectMessage(message);
        changes.save(rec);
    }

    private ChangeRecord baseChange(
            SyncDtos.OperationDto op, ChangeKind kind, WorkflowSession session, User user, Device device,
            String payloadHash, String payloadJson
    ) {
        ChangeRecord rec = new ChangeRecord();
        rec.setOperationId(op.operationId());
        rec.setKind(kind);
        rec.setSessionId(session.getId());
        rec.setUserId(user.getId());
        rec.setDeviceId(device.getId());
        rec.setBaseVersion(op.baseVersion() == null ? 0 : op.baseVersion());
        rec.setPayloadHash(payloadHash);
        rec.setPatch(payloadJson);
        rec.setSupersedesOperationId(op.supersedes());
        rec.setClientTs(op.clientTimestamp() == null ? Instant.now() : op.clientTimestamp());
        return rec;
    }

    private SyncDtos.OpResult duplicateResult(ChangeRecord rec) {
        String conflictId = null;
        if (rec.getStatus() == ChangeStatus.CONFLICT) {
            conflictId = conflicts.findByChangeId(rec.getId()).map(ConflictRecord::getId).orElse(null);
        }
        return SyncDtos.OpResult.duplicate(rec.getOperationId(), rec.getStatus().name(), rec.getAppliedVersion(), conflictId);
    }

    private static boolean resubmittable(RejectCode code) {
        return switch (code) {
            case SENSITIVE_FIELD, UNKNOWN_UI_KEY, SESSION_NOT_FOUND -> false;
            default -> true;
        };
    }

    private static void parsePatch(ObjectNode payload, Map<String, JsonNode> set, Set<String> unset) {
        if (payload == null) {
            return;
        }
        if (payload.has("set") && payload.get("set").isObject()) {
            payload.get("set").fields().forEachRemaining(e -> set.put(e.getKey(), e.getValue()));
        }
        if (payload.has("unset") && payload.get("unset").isArray()) {
            payload.get("unset").forEach(n -> unset.add(n.asText()));
        }
    }

}
