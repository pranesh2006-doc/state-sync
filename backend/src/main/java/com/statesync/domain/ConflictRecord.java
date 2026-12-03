package com.statesync.domain;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import com.statesync.domain.enums.ConflictStatus;
import jakarta.persistence.*;

import java.time.Instant;

@Entity
@Table(name = "conflicts")
public class ConflictRecord {
@Id
@JdbcTypeCode(SqlTypes.CHAR)
@Column(length = 36, columnDefinition = "CHAR(36)")
private String id;

@JdbcTypeCode(SqlTypes.CHAR)
@Column(name = "session_id", nullable = false, length = 36, columnDefinition = "CHAR(36)")
private String sessionId;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "change_id", nullable = false)
    private Long changeId;

    @Column(name = "base_version", nullable = false)
    private int baseVersion;

    @Column(name = "server_version", nullable = false)
    private int serverVersion;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ConflictStatus status = ConflictStatus.OPEN;

    @Column(columnDefinition = "json", nullable = false)
    private String fields;

    @Column(columnDefinition = "json")
    private String resolution;
    
@JdbcTypeCode(SqlTypes.CHAR)
@Column(name = "resolution_operation_id", length = 36, columnDefinition = "CHAR(36)")
private String resolutionOperationId;

    @Column(name = "resolved_version")
    private Integer resolvedVersion;

    @Column(name = "resolved_at")
    private Instant resolvedAt;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getSessionId() { return sessionId; }
    public void setSessionId(String sessionId) { this.sessionId = sessionId; }
    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }
    public Long getChangeId() { return changeId; }
    public void setChangeId(Long changeId) { this.changeId = changeId; }
    public int getBaseVersion() { return baseVersion; }
    public void setBaseVersion(int baseVersion) { this.baseVersion = baseVersion; }
    public int getServerVersion() { return serverVersion; }
    public void setServerVersion(int serverVersion) { this.serverVersion = serverVersion; }
    public ConflictStatus getStatus() { return status; }
    public void setStatus(ConflictStatus status) { this.status = status; }
    public String getFields() { return fields; }
    public void setFields(String fields) { this.fields = fields; }
    public String getResolution() { return resolution; }
    public void setResolution(String resolution) { this.resolution = resolution; }
    public String getResolutionOperationId() { return resolutionOperationId; }
    public void setResolutionOperationId(String resolutionOperationId) { this.resolutionOperationId = resolutionOperationId; }
    public Integer getResolvedVersion() { return resolvedVersion; }
    public void setResolvedVersion(Integer resolvedVersion) { this.resolvedVersion = resolvedVersion; }
    public Instant getResolvedAt() { return resolvedAt; }
    public void setResolvedAt(Instant resolvedAt) { this.resolvedAt = resolvedAt; }
    public Instant getCreatedAt() { return createdAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
