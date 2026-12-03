# StateSync Web: Architecture v2 (SNH'26 WD-01)

This document summarizes the implemented architecture in this repository.

## Core Design Principles

- **Honest scope:** StateSync recovers only explicitly instrumented workflow fields (`sessions.state.fields`). It claims local-first persistence, no silent overwrites, and retry-safe sync — never zero data loss.
- **Separated document state vs UI state:**
  - `sessions.state` (`{schemaVersion, fields}`) is versioned (`state_version`), conflict-checked, and snapshotted.
  - `sessions.ui_state` (`activeStep`, `activeTab`, `filters.status`) is allowlisted, server-arrival ordered via `ui_seq`, and structurally isolated from `fields`.
- **Three auth states for offline boot:**
  - `ONLINE_AUTHED`: refresh succeeds, in-memory JWT active, sync enabled.
  - `OFFLINE_CACHED_IDENTITY`: network error on refresh + local `meta.identity` in per-user IndexedDB (`statesync-{userId}`), editor available offline, sync paused.
  - `REAUTH_REQUIRED`: 401 refresh failure or logged out, local IndexedDB and outbox left untouched.
- **Operation lifecycle & idempotency:**
  - Every mutation (`EDIT`, `RESOLUTION`, `RESTORE`) carries a client UUID `operationId` and canonical `payloadHash`.
  - Transient retries reuse the same `operationId` and payload (`DUPLICATE` returns the original outcome).
  - Resubmitting a `REJECTED` operation mints a new `operationId` with `supersedes` pointing to the rejected operation; the old operation remains permanently `REJECTED` on the server and `superseded` in local `op_log`.
  - No silent deletion: terminal states (`acked`, `resolved`, `superseded`, `discarded`) remain in `op_log`.
- **Single-leader sync per browser profile:** `SyncEngine` uses Web Locks (`navigator.locks`) with a `localStorage` lease fallback and `BroadcastChannel` UI notifications so multi-tab usage does not race same-device writes.
- **Snapshot integrity:** Canonical JSON (sorted keys, UTF-8, no whitespace, no floats) hashed with SHA-256 for accidental-corruption detection, plus optional `STATESYNC_SNAPSHOT_HMAC_KEY` HMAC-SHA256 verification.
