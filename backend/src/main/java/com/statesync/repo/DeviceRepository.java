package com.statesync.repo;

import com.statesync.domain.Device;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface DeviceRepository extends JpaRepository<Device, Long> {
    Optional<Device> findByUserIdAndDeviceUuid(Long userId, String deviceUuid);
    List<Device> findByUserIdOrderByLastSeenAtDesc(Long userId);
}
