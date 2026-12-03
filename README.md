# StateSync Web

Local-first workflow editor with retry-safe sync, no silent overwrites, and explicit conflict resolution.

**Claims:** local-first, no silent overwrites, retry-safe sync. **Not claimed:** zero data loss.

Stack: React + TypeScript + Vite, Dexie, Java 21, Spring Boot 3, MySQL 8, Flyway, Docker, Nginx.

## Quick start

```bash
docker compose up --build
```

- App: http://localhost:8088
- API: http://localhost:8080/api
- OpenAPI: http://localhost:8080/swagger-ui.html

Default local credentials after you register. First visit must be online so the service worker can install.

### Frontend only (dev)

```bash
cd frontend
npm install
npm run dev
```

Vite proxies `/api` to `http://localhost:8080`.

### Backend only

```bash
cd backend
mvn spring-boot:run
```

Requires MySQL on `localhost:3306` (see `docker-compose.yml`).

## Demo script (golden path)

1. Open Device A (browser profile 1), register, create a session, fill applicant fields.
2. Wait for **Ready for offline**. Toggle offline (DevTools) and keep editing. Refresh — shell and local data remain (`OFFLINE_CACHED_IDENTITY`).
3. Go online. Health panel pending count drops after sync.
4. Open Device B (second profile or incognito), log in as the same user, open **Recovery**, load the session — cloud state appears.
5. Edit the same field on both devices while one is briefly delayed — second arrival is **CONFLICT**. Resolve Mine / Theirs / Manual.

## Limitations (honest)

- First visit must be online (service worker installs on first load).
- Service workers need HTTPS or `localhost`. Dev server does not register the SW; offline-refresh uses production build (`vite preview` or Nginx).
- Access JWT is memory-only. Offline reload uses cached identity, not credentials.
- Debounce (~300 ms) plus in-flight IndexedDB writes can be lost if the tab is killed mid-write.
- Browser storage eviction (Safari, “clear site data”) can drop unsynced work.
- SHA-256 snapshot hashes detect accidental corruption only, not a malicious DB writer. Optional HMAC: set `STATESYNC_SNAPSHOT_HMAC_KEY`.
- Same-browser multi-tab: one sync leader (Web Locks); last local write wins for the same field.
- Client clocks are display-only. Ordering uses server `state_version` / `ui_seq`.

See `docs/DEMO.md` and architecture notes in `docs/STATESYNC_ARCHITECTURE_v2.md`.
