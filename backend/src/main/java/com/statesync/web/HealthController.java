package com.statesync.web;

import com.statesync.domain.User;
import com.statesync.domain.WorkflowSession;
import com.statesync.domain.enums.ConflictStatus;
import com.statesync.repo.ConflictRepository;
import com.statesync.repo.SessionRepository;
import com.statesync.service.CurrentUser;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/health")
public class HealthController {
    private final CurrentUser currentUser;
    private final SessionRepository sessions;
    private final ConflictRepository conflicts;

    public HealthController(CurrentUser currentUser, SessionRepository sessions, ConflictRepository conflicts) {
        this.currentUser = currentUser;
        this.sessions = sessions;
        this.conflicts = conflicts;
    }

    @GetMapping
    public Map<String, Object> health(
            @RequestParam(defaultValue = "false") boolean detail,
            Authentication authentication
    ) {
        Map<String, Object> body = new HashMap<>();
        body.put("status", "UP");
        if (detail && authentication != null && authentication.getPrincipal() instanceof User) {
            User user = currentUser.require();
            List<WorkflowSession> list = sessions.findByUserIdOrderByUpdatedAtDesc(user.getId());
            body.put("sessions", list.size());
            body.put("openConflicts", conflicts.countByUserIdAndStatus(user.getId(), ConflictStatus.OPEN));
            Instant latestSync = list.stream()
                    .map(WorkflowSession::getLastSyncedAt)
                    .filter(t -> t != null)
                    .max(Instant::compareTo)
                    .orElse(null);
            if (latestSync != null) {
                body.put("latestSnapshotAt", latestSync.toString());
                body.put("latestSnapshotAgeSeconds", Math.max(0, Duration.between(latestSync, Instant.now()).getSeconds()));
            }
        }
        return body;
    }
}
