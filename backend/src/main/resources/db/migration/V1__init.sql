CREATE TABLE users (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  display_name VARCHAR(100) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_users_email (email)
);

CREATE TABLE devices (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  device_uuid CHAR(36) NOT NULL,
  label VARCHAR(100) NOT NULL,
  user_agent VARCHAR(255) NULL,
  first_seen_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_seen_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  revoked_at TIMESTAMP(3) NULL,
  UNIQUE KEY uq_devices_user_uuid (user_id, device_uuid),
  CONSTRAINT fk_devices_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE sessions (
  id CHAR(36) PRIMARY KEY,
  user_id BIGINT NOT NULL,
  name VARCHAR(150) NOT NULL,
  status ENUM('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
  state JSON NOT NULL,
  state_version INT NOT NULL DEFAULT 0,
  row_version BIGINT NOT NULL DEFAULT 0,
  ui_state JSON NOT NULL,
  ui_seq BIGINT NOT NULL DEFAULT 0,
  ui_device_id BIGINT NULL,
  ui_updated_at TIMESTAMP(3) NULL,
  last_device_id BIGINT NULL,
  last_synced_at TIMESTAMP(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT chk_sessions_state CHECK (JSON_VALID(state)),
  CONSTRAINT chk_sessions_ui CHECK (JSON_VALID(ui_state)),
  KEY ix_sessions_user_status (user_id, status, updated_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_sessions_device FOREIGN KEY (last_device_id) REFERENCES devices(id) ON DELETE SET NULL,
  CONSTRAINT fk_sessions_uidevice FOREIGN KEY (ui_device_id) REFERENCES devices(id) ON DELETE SET NULL
);

CREATE TABLE snapshots (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  session_id CHAR(36) NOT NULL,
  user_id BIGINT NOT NULL,
  version INT NOT NULL,
  state JSON NOT NULL,
  state_hash CHAR(64) NOT NULL,
  state_hmac CHAR(64) NULL,
  hmac_key_id VARCHAR(16) NULL,
  device_id BIGINT NULL,
  reason ENUM('INITIAL','CHANGE','MERGE','CONFLICT_RESOLUTION','RESTORE') NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_snapshots_session_version (session_id, version),
  KEY ix_snapshots_user (user_id),
  CONSTRAINT chk_snapshots_state CHECK (JSON_VALID(state)),
  CONSTRAINT fk_snap_session FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_snap_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL
);

CREATE TABLE changes (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  operation_id CHAR(36) NOT NULL,
  kind ENUM('EDIT','RESOLUTION','RESTORE') NOT NULL,
  session_id CHAR(36) NOT NULL,
  user_id BIGINT NOT NULL,
  device_id BIGINT NOT NULL,
  base_version INT NOT NULL,
  applied_version INT NULL,
  status ENUM('APPLIED','MERGED','CONFLICT','REJECTED') NOT NULL,
  reject_code VARCHAR(40) NULL,
  reject_message VARCHAR(255) NULL,
  payload_hash CHAR(64) NOT NULL,
  patch JSON NOT NULL,
  supersedes_operation_id CHAR(36) NULL,
  resolves_conflict_id CHAR(36) NULL,
  client_ts TIMESTAMP(3) NOT NULL,
  received_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_changes_user_op (user_id, operation_id),
  KEY ix_changes_session_version (session_id, applied_version),
  KEY ix_changes_supersedes (user_id, supersedes_operation_id),
  CONSTRAINT chk_changes_patch CHECK (JSON_VALID(patch)),
  CONSTRAINT fk_chg_session FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_chg_device FOREIGN KEY (device_id) REFERENCES devices(id)
);

CREATE TABLE conflicts (
  id CHAR(36) PRIMARY KEY,
  session_id CHAR(36) NOT NULL,
  user_id BIGINT NOT NULL,
  change_id BIGINT NOT NULL,
  base_version INT NOT NULL,
  server_version INT NOT NULL,
  status ENUM('OPEN','RESOLVED') NOT NULL DEFAULT 'OPEN',
  fields JSON NOT NULL,
  resolution JSON NULL,
  resolution_operation_id CHAR(36) NULL,
  resolved_version INT NULL,
  resolved_at TIMESTAMP(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY ix_conflicts_user_status (user_id, status),
  CONSTRAINT chk_conflicts_fields CHECK (JSON_VALID(fields)),
  CONSTRAINT fk_cf_session FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_cf_change FOREIGN KEY (change_id) REFERENCES changes(id)
);

CREATE TABLE refresh_tokens (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  device_id BIGINT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at TIMESTAMP(3) NOT NULL,
  revoked_at TIMESTAMP(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_rt_hash (token_hash),
  CONSTRAINT fk_rt_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
