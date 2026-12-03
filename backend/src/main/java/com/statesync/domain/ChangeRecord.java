package com.statesync.domain;

import com.statesync.domain.enums.ChangeKind;
import com.statesync.domain.enums.ChangeStatus;
import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

@Entity
@Table(name = "changes")
public class ChangeRecord {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "operation_id", nullable = false, length = 36, columnDefinition = "CHAR(36)")
    private String operationId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ChangeKind kind;

    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "session_id", nullable = false, length = 36, columnDefinition = "CHAR(36)")
    private String sessionId;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "device_id", nullable = false)
    private Long deviceId;

    @Column(name = "base_version", nullable = false)
    private int baseVersion;

    @Column(name = "applied_version")
    private Integer appliedVersion;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ChangeStatus status;

    @Column(name = "reject_code", length = 40)
    private String rejectCode;

    @Column(name = "reject_message")
    private String rejectMessage;

    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "payload_hash", nullable = false, length = 64, columnDefinition = "CHAR(64)")
    private String payloadHash;

    @Column(columnDefinition = "json", nullable = false)
    private String patch;

    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "supersedes_operation_id", length = 36, columnDefinition = "CHAR(36)")
    private String supersedesOperationId;

    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "resolves_conflict_id", length = 36, columnDefinition = "CHAR(36)")
    private String resolvesConflictId;

    @Column(name = "client_ts", nullable = false)
    private Instant clientTs;

    @Column(name = "received_at", nullable = false)
    private Instant receivedAt = Instant.now();

    public Long getId() { return id; }
    public String getOperationId() { return operationId; }
    public void setOperationId(String operationId) { this.operationId = operationId; }
    public ChangeKind getKind() { return kind; }
    public void setKind(ChangeKind kind) { this.kind = kind; }
    public String getSessionId() { return sessionId; }
    public void setSessionId(String sessionId) { this.sessionId = sessionId; }
    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }
    public Long getDeviceId() { return deviceId; }
    public void setDeviceId(Long deviceId) { this.deviceId = deviceId; }
    public int getBaseVersion() { return baseVersion; }
    public void setBaseVersion(int baseVersion) { this.baseVersion = baseVersion; }
    public Integer getAppliedVersion() { return appliedVersion; }
    public void setAppliedVersion(Integer appliedVersion) { this.appliedVersion = appliedVersion; }
    public ChangeStatus getStatus() { return status; }
    public void setStatus(ChangeStatus status) { this.status = status; }
    public String getRejectCode() { return rejectCode; }
    public void setRejectCode(String rejectCode) { this.rejectCode = rejectCode; }
    public String getRejectMessage() { return rejectMessage; }
    public void setRejectMessage(String rejectMessage) { this.rejectMessage = rejectMessage; }
    public String getPayloadHash() { return payloadHash; }
    public void setPayloadHash(String payloadHash) { this.payloadHash = payloadHash; }
    public String getPatch() { return patch; }
    public void setPatch(String patch) { this.patch = patch; }
    public String getSupersedesOperationId() { return supersedesOperationId; }
    public void setSupersedesOperationId(String supersedesOperationId) { this.supersedesOperationId = supersedesOperationId; }
    public String getResolvesConflictId() { return resolvesConflictId; }
    public void setResolvesConflictId(String resolvesConflictId) { this.resolvesConflictId = resolvesConflictId; }
    public Instant getClientTs() { return clientTs; }
    public void setClientTs(Instant clientTs) { this.clientTs = clientTs; }
}
