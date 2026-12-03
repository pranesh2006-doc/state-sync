package com.statesync.web;

import com.statesync.dto.sync.SyncDtos;
import com.statesync.service.CurrentUser;
import com.statesync.service.SyncService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class SyncController {
    private final SyncService syncService;
    private final CurrentUser currentUser;

    public SyncController(SyncService syncService, CurrentUser currentUser) {
        this.syncService = syncService;
        this.currentUser = currentUser;
    }

    @PostMapping("/sync")
    public SyncDtos.SyncResponse sync(@RequestBody SyncDtos.SyncRequest request) {
        return syncService.sync(currentUser.require(), request);
    }
}
