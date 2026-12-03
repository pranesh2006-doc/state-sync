package com.statesync.web;

import com.statesync.domain.User;
import com.statesync.repo.DeviceRepository;
import com.statesync.service.CurrentUser;
import com.statesync.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/devices")
public class DeviceController {
    private final DeviceRepository devices;
    private final CurrentUser currentUser;

    public DeviceController(DeviceRepository devices, CurrentUser currentUser) {
        this.devices = devices;
        this.currentUser = currentUser;
    }

    @GetMapping
    public List<Map<String, Object>> list() {
        User user = currentUser.require();
        return devices.findByUserIdOrderByLastSeenAtDesc(user.getId()).stream()
                .map(d -> Map.<String, Object>of(
                        "id", d.getId(),
                        "deviceUuid", d.getDeviceUuid(),
                        "label", d.getLabel(),
                        "lastSeenAt", d.getLastSeenAt().toString(),
                        "revoked", d.getRevokedAt() != null
                )).toList();
    }

    @DeleteMapping("/{id}")
    public void revoke(@PathVariable Long id) {
        User user = currentUser.require();
        var device = devices.findById(id)
                .filter(d -> d.getUser().getId().equals(user.getId()))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "not found"));
        device.setRevokedAt(Instant.now());
        devices.save(device);
    }
}
