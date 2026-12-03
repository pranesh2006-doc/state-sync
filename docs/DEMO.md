# StateSync Web — Demo Script (Golden Path + Conflict + Offline Refresh)

## Pre-flight

1. Start the full stack (production Nginx + Workbox Service Worker + Spring Boot + MySQL 8):
   ```bash
   docker compose up --build
   ```
2. Wait until `http://localhost:8080/api/health` returns `{"status":"UP"}`.
3. Open `http://localhost:8088` in Browser Profile 1 (**Device A**). Register a user and wait for the **"Ready for offline"** indicator below the banner area.

> [!NOTE]
> The Service Worker only activates in the production build (`http://localhost:8088` via Docker/Nginx or `npm run preview`), not `vite dev`. First visit must be online.

## Part 1: Offline Edit + Browser Refresh (T-OFF-1)

1. Create a session (`Grant application`).
2. Fill **Full name** (`Asha Rao`) and **Email** (`asha@example.com`), wait for `"Saved on this device"` and `cloud v2`.
3. Open DevTools → Network → set **Offline**.
4. Edit **Full name** to `Asha Rao (Offline)` and navigate to Step 2 (**Statement**) and type a paragraph.
5. Refresh the page (`F5`) while still offline:
   - Service Worker serves the precached app shell.
   - `AuthManager` enters `OFFLINE_CACHED_IDENTITY` using the per-user IndexedDB identity hint.
   - Both offline edits remain intact in the editor.
   - **Health** page shows `Online: no` and pending operations queued in the outbox.

## Part 2: Reconnect & Cross-Device Recovery (Gate G1)

1. Set DevTools Network back to **Online**.
   - `AuthManager` silently refreshes via HttpOnly refresh cookie (`ONLINE_AUTHED`).
   - `SyncEngine` flushes the outbox; **Health** pending count drops to `0`.
2. Open Browser Profile 2 or Incognito (**Device B**), log in with the same credentials, and open **Recovery**.
3. Open the session — the cloud-confirmed state from Device A appears.

## Part 3: Automatic Merge vs Explicit Conflict

1. **Auto-merge (different fields):**
   - Put Device B offline, edit **Internal notes** (Step 3).
   - On Device A (online), edit **Email** (Step 1).
   - Bring Device B online: `/api/sync` returns `MERGED`; Device B adopts the merged state containing both changes.
2. **Conflict (same field):**
   - Put Device B offline, edit **Full name** to `Asha B`.
   - On Device A (online), edit **Full name** to `Asha A`.
   - Bring Device B online: `/api/sync` returns `CONFLICT`.
   - In Device B's editor, `applicant.fullName` is locked (`locked — conflict`).
   - Open **Conflicts**: compare Base / This device / Other device, choose **Mine**, **Theirs**, or **Edit manually**, and submit.
   - A `RESOLUTION` operation creates a new version and unlocks the field.

## Part 4: History, Integrity, and Evidence

1. Open **History** from the session editor to inspect verified SHA-256 (and optional HMAC) snapshots and restore any version as a new `RESTORE` version.
2. Open **Metrics** and click **Export evidence.json** to download measured local-save latencies, sync RTTs, auto-merge counts, and conflict counts from IndexedDB.
