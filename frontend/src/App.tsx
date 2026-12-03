import { useCallback, useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { useRegisterSW } from "virtual:pwa-register/react";
import { api } from "./api/client";
import { authManager, type AuthSnapshot } from "./auth/AuthManager";
import { activeOutboxCount, dbFor, getDeviceId, type StateSyncDB } from "./store/db";
import { recoverInFlight } from "./sync/outbox";
import { SyncEngine } from "./sync/SyncEngine";
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  CloudIcon,
  ConflictsIcon,
  DevicesIcon,
  HealthIcon,
  LogOutIcon,
  MetricsIcon,
  RecoveryIcon,
  SessionsIcon,
  WifiOffIcon,
} from "./components/Icons";
import { Badge } from "./components/UiKit";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EditorPage } from "./pages/EditorPage";
import { ConflictsPage } from "./pages/ConflictsPage";
import { RecoveryPage } from "./pages/RecoveryPage";
import { HealthPage } from "./pages/HealthPage";
import { HistoryPage } from "./pages/HistoryPage";
import { DevicesPage } from "./pages/DevicesPage";
import { MetricsPage } from "./pages/MetricsPage";

export let engine: SyncEngine | null = null;
export let activeDb: StateSyncDB | null = null;

export function notifySyncChange() {
  window.dispatchEvent(new Event("statesync:updated"));
}

export function App() {
  const [auth, setAuth] = useState<AuthSnapshot>(authManager.get());
  const [ready, setReady] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [swReady, setSwReady] = useState(false);
  const [idbError, setIdbError] = useState(false);
  const [logoutConfirm, setLogoutConfirm] = useState<number | null>(null);
  const [pendingBadge, setPendingBadge] = useState(0);
  const [conflictBadge, setConflictBadge] = useState(0);
  const [, setSyncTick] = useState(0);

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_sw, r) {
      if (r?.active || navigator.serviceWorker?.controller) {
        setSwReady(true);
      } else if (r?.installing) {
        r.installing.addEventListener("statechange", () => {
          if (r.active) setSwReady(true);
        });
      }
    },
  });

  useEffect(() => authManager.subscribe(setAuth), []);
  useEffect(() => {
    authManager.boot().finally(() => setReady(true));
  }, []);

  useEffect(() => {
    const on = () => {
      setOffline(!navigator.onLine);
      if (navigator.onLine) authManager.retryRefresh();
    };
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);

  const refreshSidebarCounts = useCallback(async () => {
    if (activeDb) {
      try {
        setPendingBadge(await activeOutboxCount(activeDb));
      } catch {
        /* ignore */
      }
    }
    if (auth.state === "ONLINE_AUTHED" && navigator.onLine) {
      try {
        const detail = await api<{ openConflicts?: number }>("/api/health?detail=true");
        if (typeof detail.openConflicts === "number") {
          setConflictBadge(detail.openConflicts);
        }
      } catch {
        /* ignore */
      }
    }
  }, [auth.state]);

  useEffect(() => {
    if (!auth.userId || auth.state === "REAUTH_REQUIRED") return;
    let cancelled = false;
    const db = dbFor(auth.userId);
    activeDb = db;
    navigator.storage?.persist?.().catch(() => {});
    recoverInFlight(db)
      .then(async () => {
        if (cancelled) return;
        setIdbError(false);
        const deviceId = localStorage.getItem("ss_device") || (await getDeviceId(db));
        localStorage.setItem("ss_device", deviceId);
        engine?.stop();
        const nextEngine = new SyncEngine(db, deviceId);
        nextEngine.onChange = () => {
          setSyncTick((t) => t + 1);
          notifySyncChange();
        };
        nextEngine.onAuthRequired = () => authManager.retryRefresh();
        engine = nextEngine;
        if (auth.state === "ONLINE_AUTHED") await nextEngine.start();
        else nextEngine.paused = true;
        void refreshSidebarCounts();
      })
      .catch(() => {
        if (!cancelled) setIdbError(true);
      });
    return () => {
      cancelled = true;
      engine?.stop();
    };
  }, [auth.userId, auth.state, refreshSidebarCounts]);

  useEffect(() => {
    const onSync = () => void refreshSidebarCounts();
    window.addEventListener("statesync:updated", onSync);
    return () => window.removeEventListener("statesync:updated", onSync);
  }, [refreshSidebarCounts]);

  async function requestLogout() {
    if (activeDb) {
      try {
        const pending = await activeOutboxCount(activeDb);
        if (pending > 0) {
          setLogoutConfirm(pending);
          return;
        }
      } catch {
        /* ignore */
      }
    }
    setLogoutConfirm(null);
    await authManager.logout();
  }

  if (!ready) {
    return (
      <div className="auth-shell">
        <div className="card" style={{ width: 320, textAlign: "center" }}>
          <p className="muted" style={{ margin: 0 }}>Restoring StateSync workspace…</p>
        </div>
      </div>
    );
  }
  if (auth.state === "REAUTH_REQUIRED" || auth.state === "UNKNOWN") {
    return <LoginPage />;
  }

  const initials = (auth.identity?.displayName || auth.identity?.email || "U").slice(0, 2).toUpperCase();

  return (
    <div className="layout">
      <nav className="side" aria-label="Main navigation">
        <div className="brand">
          <div className="brand-mark">SS</div>
          <div>
            <h1>StateSync</h1>
            <div className="brand-sub">Local-First Sync Engine</div>
          </div>
        </div>

        <div className="nav-section-label">Workspace</div>
        <div className="nav-links">
          <NavLink to="/" end>
            <span className="nav-link-inner">
              <SessionsIcon /> Sessions
            </span>
          </NavLink>
          <NavLink to="/recovery">
            <span className="nav-link-inner">
              <RecoveryIcon /> Recovery
            </span>
          </NavLink>
          <NavLink to="/conflicts">
            <span className="nav-link-inner">
              <ConflictsIcon /> Conflicts
            </span>
            {conflictBadge > 0 && <Badge tone="warn">{conflictBadge}</Badge>}
          </NavLink>
        </div>

        <div className="nav-section-label" style={{ marginTop: "1rem" }}>Observability</div>
        <div className="nav-links">
          <NavLink to="/health">
            <span className="nav-link-inner">
              <HealthIcon /> Health
            </span>
            {pendingBadge > 0 && <Badge tone="accent">{pendingBadge}</Badge>}
          </NavLink>
          <NavLink to="/devices">
            <span className="nav-link-inner">
              <DevicesIcon /> Devices
            </span>
          </NavLink>
          <NavLink to="/metrics">
            <span className="nav-link-inner">
              <MetricsIcon /> Metrics
            </span>
          </NavLink>
        </div>

        <div className="side-footer">
          <div className="user-chip">
            <div className="user-avatar">{initials}</div>
            <div className="user-meta">
              <div className="user-name">{auth.identity?.displayName ?? "User"}</div>
              <div className="user-status">
                <span
                  className="dot"
                  style={{
                    color: offline ? "var(--warn)" : auth.state === "ONLINE_AUTHED" ? "var(--ok)" : "var(--warn)",
                  }}
                />
                <span>
                  {offline ? "Offline mode" : auth.state === "ONLINE_AUTHED" ? "Cloud connected" : "Cached identity"}
                </span>
              </div>
            </div>
          </div>

          <button type="button" className="ghost" style={{ width: "100%" }} onClick={requestLogout}>
            <LogOutIcon size={15} /> Log out
          </button>

          {logoutConfirm !== null && (
            <div className="card" style={{ marginBottom: 0, padding: "0.85rem" }} role="alert">
              <p className="flag" style={{ margin: "0 0 0.6rem" }}>
                {logoutConfirm} unsynced/attention op(s) on this device. Local data is kept by default so you can sync later.
              </p>
              <div className="row">
                <button
                  type="button"
                  className="sm"
                  onClick={async () => {
                    setLogoutConfirm(null);
                    await authManager.logout();
                  }}
                >
                  Keep & Log out
                </button>
                <button type="button" className="ghost sm" onClick={() => setLogoutConfirm(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </nav>

      <main>
        {idbError && (
          <div className="banner bad" role="alert">
            <div className="banner-content">
              <AlertTriangleIcon size={17} />
              <span>Local saving unavailable (IndexedDB error or quota exceeded). Sync is degraded and offline edits are not protected.</span>
            </div>
          </div>
        )}
        {offline && (
          <div className="banner" role="status" aria-live="polite">
            <div className="banner-content">
              <WifiOffIcon size={17} />
              <span>Offline. Editor uses local IndexedDB state ({auth.state}). Sync is paused until connectivity returns.</span>
            </div>
          </div>
        )}
        {auth.state === "OFFLINE_CACHED_IDENTITY" && !offline && (
          <div className="banner" role="status" aria-live="polite">
            <div className="banner-content">
              <CloudIcon size={17} />
              <span>Booted with cached local identity. Re-authenticating session with the server…</span>
            </div>
          </div>
        )}
        {engine?.protocolOutdated && (
          <div className="banner bad" role="alert">
            <div className="banner-content">
              <AlertTriangleIcon size={17} />
              <span>Protocol outdated (426). Reload to update. Your outbox is untouched.</span>
            </div>
            <button type="button" className="sm" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        )}

        <div className="between" style={{ marginBottom: "0.75rem" }}>
          <div className="row">
            {swReady && (
              <Badge tone="ok" dot>
                <CheckCircleIcon size={13} /> Ready for offline
              </Badge>
            )}
          </div>
        </div>

        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/sessions/:id" element={<EditorPage />} />
          <Route path="/sessions/:id/history" element={<HistoryPage />} />
          <Route path="/conflicts" element={<ConflictsPage />} />
          <Route path="/recovery" element={<RecoveryPage />} />
          <Route path="/health" element={<HealthPage />} />
          <Route path="/devices" element={<DevicesPage />} />
          <Route path="/metrics" element={<MetricsPage />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>

      {needRefresh && (
        <div className="sw" role="status">
          <strong>Update available</strong>
          <p className="muted" style={{ margin: "0.25rem 0 0.65rem" }}>
            Reload when ready to switch to the latest build.
          </p>
          <button type="button" className="sm" onClick={() => updateServiceWorker(true)}>
            Reload now
          </button>
        </div>
      )}
    </div>
  );
}
