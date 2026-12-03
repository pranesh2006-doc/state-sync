package com.statesync.domain;

import com.statesync.domain.enums.SnapshotReason;
import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

@Entity
@Table(name = "snapshots")
public class Snapshot {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "session_id", nullable = false, length = 36, columnDefinition = "CHAR(36)")
    private String sessionId;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(nullable = false)
    private int version;

    @Column(columnDefinition = "json", nullable = false)
    private String state;

    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "state_hash", nullable = false, length = 64, columnDefinition = "CHAR(64)")
    private String stateHash;

    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "state_hmac", length = 64, columnDefinition = "CHAR(64)")
    private String stateHmac;

    @Column(name = "hmac_key_id", length = 16)
    private String hmacKeyId;

    @Column(name = "device_id")
    private Long deviceId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private SnapshotReason reason;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    public Long getId() { return id; }
    public String getSessionId() { return sessionId; }
    public void setSessionId(String sessionId) { this.sessionId = sessionId; }
    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }
    public int getVersion() { return version; }
    public void setVersion(int version) { this.version = version; }
    public String getState() { return state; }
    public void setState(String state) { this.state = state; }
    public String getStateHash() { return stateHash; }
    public void setStateHash(String stateHash) { this.stateHash = stateHash; }
    public String getStateHmac() { return stateHmac; }
    public void setStateHmac(String stateHmac) { this.stateHmac = stateHmac; }
    public String getHmacKeyId() { return hmacKeyId; }
    public void setHmacKeyId(String hmacKeyId) { this.hmacKeyId = hmacKeyId; }
    public Long getDeviceId() { return deviceId; }
    public void setDeviceId(Long deviceId) { this.deviceId = deviceId; }
    public SnapshotReason getReason() { return reason; }
    public void setReason(SnapshotReason reason) { this.reason = reason; }
    public Instant getCreatedAt() { return createdAt; }
}
