package com.statesync.web;

import com.statesync.domain.User;
import com.statesync.domain.enums.SessionStatus;
import com.statesync.dto.session.SessionDtos;
import com.statesync.dto.sync.SyncDtos;
import com.statesync.repo.SnapshotRepository;
import com.statesync.service.CurrentUser;
import com.statesync.service.SessionService;
import com.statesync.service.SnapshotService;
import com.statesync.service.SyncService;
import com.statesync.sync.DocumentState;
import com.statesync.sync.SnapshotIntegrity;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/sessions")
public class SessionController {
    private final SessionService sessionService;
    private final SyncService syncService;
    private final CurrentUser currentUser;
    private final SnapshotRepository snapshots;
    private final SnapshotService snapshotService;
    private final SnapshotIntegrity integrity;

    public SessionController(
            SessionService sessionService,
            SyncService syncService,
            CurrentUser currentUser,
            SnapshotRepository snapshots,
            SnapshotService snapshotService,
            SnapshotIntegrity integrity
    ) {
        this.sessionService = sessionService;
        this.syncService = syncService;
        this.currentUser = currentUser;
        this.snapshots = snapshots;
        this.snapshotService = snapshotService;
        this.integrity = integrity;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public SessionDtos.SessionDetail create(@RequestBody SessionDtos.CreateRequest req) {
        return sessionService.create(currentUser.require(), req == null ? null : req.name());
    }

    @GetMapping
    public List<SessionDtos.SessionSummary> list(@RequestParam(required = false) SessionStatus status) {
        return sessionService.list(currentUser.require(), status);
    }

    @GetMapping("/{id}")
    public SessionDtos.SessionDetail get(@PathVariable String id) {
        return sessionService.get(currentUser.require(), id);
    }

    @PatchMapping("/{id}")
    public SessionDtos.SessionDetail patch(@PathVariable String id, @RequestBody SessionDtos.PatchRequest req) {
        return sessionService.patch(currentUser.require(), id, req);
    }

    @PostMapping("/{id}/changes")
    public SyncDtos.OpResult change(
            @PathVariable String id,
            @RequestBody SyncDtos.OperationDto op,
            @RequestHeader(value = "X-Device-Id", required = false) String deviceId
    ) {
        return syncService.applySingleEdit(currentUser.require(), id, op, deviceId);
    }

    @GetMapping("/{id}/snapshots")
    public List<SessionDtos.SnapshotView> snapshots(
            @PathVariable String id,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "50") int size
    ) {
        User user = currentUser.require();
        sessionService.get(user, id);
        return snapshots.findBySessionIdAndUserIdOrderByVersionDesc(id, user.getId(), PageRequest.of(page, size))
                .map(s -> new SessionDtos.SnapshotView(s.getVersion(), s.getCreatedAt(), s.getDeviceId(),
                        s.getReason().name(), integrity.verify(s)))
                .getContent();
    }

    @GetMapping("/{id}/snapshots/latest")
    public Map<String, Object> latest(@PathVariable String id) {
        User user = currentUser.require();
        sessionService.get(user, id);
        var snap = snapshotService.latestValid(id, user.getId());
        boolean warn = snapshotService.newestIsCorrupt(id, user.getId());
        if (snap == null) {
            return Map.of("integrityWarning", warn);
        }
        return Map.of(
                "version", snap.getVersion(),
                "state", DocumentState.parse(snap.getState()),
                "reason", snap.getReason().name(),
                "createdAt", snap.getCreatedAt(),
                "verified", true,
                "integrityWarning", warn
        );
    }

    @PostMapping("/{id}/restore")
    public Map<String, Object> restore(
            @PathVariable String id,
            @RequestBody SyncDtos.RestoreRequest req,
            @RequestHeader(value = "X-Device-Id", required = false) String deviceId
    ) {
        return syncService.restore(currentUser.require(), id, req, deviceId);
    }
}
