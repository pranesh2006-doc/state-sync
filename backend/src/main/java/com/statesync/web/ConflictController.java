package com.statesync.web;

import com.statesync.domain.User;
import com.statesync.domain.enums.ConflictStatus;
import com.statesync.dto.sync.SyncDtos;
import com.statesync.repo.ConflictRepository;
import com.statesync.service.CurrentUser;
import com.statesync.service.SyncService;
import com.statesync.util.CanonicalJson;
import com.statesync.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/conflicts")
public class ConflictController {
    private final ConflictRepository conflicts;
    private final CurrentUser currentUser;
    private final SyncService syncService;

    public ConflictController(ConflictRepository conflicts, CurrentUser currentUser, SyncService syncService) {
        this.conflicts = conflicts;
        this.currentUser = currentUser;
        this.syncService = syncService;
    }

    @GetMapping
    public List<Map<String, Object>> list(@RequestParam(defaultValue = "OPEN") ConflictStatus status) throws Exception {
        User user = currentUser.require();
        return conflicts.findByUserIdAndStatusOrderByCreatedAtDesc(user.getId(), status).stream()
                .map(c -> {
                    try {
                        return Map.<String, Object>of(
                                "id", c.getId(),
                                "sessionId", c.getSessionId(),
                                "baseVersion", c.getBaseVersion(),
                                "serverVersion", c.getServerVersion(),
                                "status", c.getStatus().name(),
                                "fields", CanonicalJson.mapper().readTree(c.getFields()),
                                "createdAt", c.getCreatedAt().toString()
                        );
                    } catch (Exception e) {
                        return Map.<String, Object>of("id", c.getId());
                    }
                }).toList();
    }

    @PostMapping("/{id}/resolve")
    public Map<String, Object> resolve(
            @PathVariable String id,
            @RequestBody SyncDtos.ResolveRequest req,
            @RequestHeader(value = "X-Device-Id", required = false) String deviceId
    ) {
        if (req == null || req.operationId() == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "MALFORMED", "operationId required");
        }
        return syncService.resolve(currentUser.require(), id, req, deviceId);
    }
}
