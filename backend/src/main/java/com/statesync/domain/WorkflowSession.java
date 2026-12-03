package com.statesync.domain;

import com.statesync.domain.enums.SessionStatus;
import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

@Entity
@Table(name = "sessions")
public class WorkflowSession {
    @Id
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(length = 36, columnDefinition = "CHAR(36)")
    private String id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id")
    private User user;

    @Column(nullable = false, length = 150)
    private String name;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private SessionStatus status = SessionStatus.ACTIVE;

    @Column(columnDefinition = "json", nullable = false)
    private String state;

    @Column(name = "state_version", nullable = false)
    private int stateVersion;

    @Version
    @Column(name = "row_version")
    private Long rowVersion;

    @Column(name = "ui_state", columnDefinition = "json", nullable = false)
    private String uiState;

    @Column(name = "ui_seq", nullable = false)
    private long uiSeq;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "ui_device_id")
    private Device uiDevice;

    @Column(name = "ui_updated_at")
    private Instant uiUpdatedAt;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "last_device_id")
    private Device lastDevice;

    @Column(name = "last_synced_at")
    private Instant lastSyncedAt;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public User getUser() { return user; }
    public void setUser(User user) { this.user = user; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public SessionStatus getStatus() { return status; }
    public void setStatus(SessionStatus status) { this.status = status; }
    public String getState() { return state; }
    public void setState(String state) { this.state = state; }
    public int getStateVersion() { return stateVersion; }
    public void setStateVersion(int stateVersion) { this.stateVersion = stateVersion; }
    public String getUiState() { return uiState; }
    public void setUiState(String uiState) { this.uiState = uiState; }
    public long getUiSeq() { return uiSeq; }
    public void setUiSeq(long uiSeq) { this.uiSeq = uiSeq; }
    public Device getUiDevice() { return uiDevice; }
    public void setUiDevice(Device uiDevice) { this.uiDevice = uiDevice; }
    public Instant getUiUpdatedAt() { return uiUpdatedAt; }
    public void setUiUpdatedAt(Instant uiUpdatedAt) { this.uiUpdatedAt = uiUpdatedAt; }
    public Device getLastDevice() { return lastDevice; }
    public void setLastDevice(Device lastDevice) { this.lastDevice = lastDevice; }
    public Instant getLastSyncedAt() { return lastSyncedAt; }
    public void setLastSyncedAt(Instant lastSyncedAt) { this.lastSyncedAt = lastSyncedAt; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
