import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { activeDb, engine } from "../App";
import { authManager } from "../auth/AuthManager";
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  CloudIcon,
  ConflictsIcon,
  HealthIcon,
  RefreshIcon,
  ShieldIcon,
  WifiOffIcon,
  XCircleIcon,
} from "../components/Icons";
import {
  Badge,
  ErrorBanner,
  formatRelativeTime,
  formatTimestamp,
  PageHeader,
  SkeletonCards,
} from "../components/UiKit";

type HealthDetail = {
  status: string;
  sessions?: number;
  openConflicts?: number;
  latestSnapshotAt?: string;
  latestSnapshotAgeSeconds?: number;
};

export function HealthPage() {
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(0);
  const [conflicts, setConflicts] = useState(0);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [detail, setDetail] = useState<HealthDetail | null>(null);
  const [backendErr, setBackendErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBackendErr(null);
    if (activeDb) {
      const box = await activeDb.outbox.toArray();
      setPending(box.filter((o) => ["pending", "in_flight", "created"].includes(o.state)).length);
      setFailed(box.filter((o) => o.state === "rejected").length);
      setConflicts(box.filter((o) => o.state === "conflict").length);
      const sessions = await activeDb.sessions.toArray();
      const latest = sessions
        .map((s) => s.lastCloudSyncAt)
        .filter((v): v is string => Boolean(v))
        .sort()
        .pop();
      setLastSync(latest ?? null);
    }
    if (navigator.storage?.persisted) {
      navigator.storage.persisted().then(setPersisted).catch(() => {});
    }
    try {
      setDetail(await api<HealthDetail>("/api/health?detail=true"));
    } catch (e) {
      setDetail({ status: navigator.onLine ? "unreachable" : "offline" });
      setBackendErr(e instanceof Error ? e.message : "Backend health probe failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const onSync = () => load();
    window.addEventListener("statesync:updated", onSync);
    return () => window.removeEventListener("statesync:updated", onSync);
  }, [load]);

  async function requestPersistence() {
    if (!navigator.storage?.persist) return;
    const granted = await navigator.storage.persist();
    setPersisted(granted);
  }

  const online = navigator.onLine;
  const authState = authManager.get().state;
  const stalled = Boolean(engine && engine.stallCount >= 4);
  const backendUp = detail?.status === "UP";
  const overallHealthy = online && backendUp && !stalled && failed === 0 && conflicts === 0;

  return (
    <>
      <PageHeader
        eyebrow="Diagnostics"
        title="Recovery Health"
        subtitle="Real-time view of connectivity, IndexedDB durability permissions, outbox queue pressure, and backend health checks."
        actions={
          <>
            {engine && (
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  engine?.kick();
                  void load();
                }}
              >
                <RefreshIcon size={15} /> Trigger sync
              </button>
            )}
            <button type="button" onClick={load}>
              <RefreshIcon size={15} /> Refresh checks
            </button>
          </>
        }
      />

      {backendErr && online && (
        <ErrorBanner message={`Backend health check issue: ${backendErr}`} onRetry={load} />
      )}

      <div
        className={
          overallHealthy ? "banner ok" : !online || stalled || failed > 0 ? "banner bad" : "banner"
        }
        role="status"
      >
        <div className="banner-content">
          {overallHealthy ? <CheckCircleIcon size={17} /> : <AlertTriangleIcon size={17} />}
          <span>
            {overallHealthy
              ? "All systems operational. Local edits are durable and cloud sync is healthy."
              : !online
                ? "Device is offline. Local IndexedDB writes remain durable; sync will resume automatically on reconnect."
                : stalled
                  ? `Sync is stalled (${engine?.stallCount ?? 0} consecutive failures). Pending operations remain safe in the outbox.`
                  : failed > 0 || conflicts > 0
                    ? "Attention needed: rejected operations or open conflicts require user action."
                    : "Degraded connectivity or backend health check unavailable."}
          </span>
        </div>
        <Badge tone={overallHealthy ? "ok" : !online || stalled ? "bad" : "warn"} dot>
          {overallHealthy ? "Healthy" : !online ? "Offline" : "Attention"}
        </Badge>
      </div>

      {loading ? (
        <SkeletonCards count={4} />
      ) : (
        <>
          <div className="health-grid">
            {/* 1. Connectivity status */}
            <div className="stat-card">
              <div className="stat-top">
                <span>Connectivity status</span>
                <span className={`stat-icon ${online ? "ok" : "warn"}`}>
                  {online ? <CloudIcon size={15} /> : <WifiOffIcon size={15} />}
                </span>
              </div>
              <div className="stat-value" style={{ fontSize: "1.2rem" }}>
                <Badge tone={online ? "ok" : "warn"} dot>
                  {online ? "Online" : "Offline"}
                </Badge>
              </div>
              <div className="stat-helper">
                Auth mode: <span className="mono">{authState}</span>
              </div>
            </div>

            {/* 2. Last cloud sync */}
            <div className="stat-card">
              <div className="stat-top">
                <span>Last cloud sync</span>
                <span className="stat-icon accent">
                  <ClockIcon size={15} />
                </span>
              </div>
              <div className="stat-value" style={{ fontSize: "1.25rem" }}>
                {lastSync ? formatRelativeTime(lastSync) : "Never"}
              </div>
              <div className="stat-helper">
                {lastSync ? formatTimestamp(lastSync) : "No cloud sync recorded on this device yet."}
              </div>
            </div>

            {/* 3. Persistent storage permission */}
            <div className="stat-card">
              <div className="stat-top">
                <span>Persistent storage</span>
                <span className={`stat-icon ${persisted ? "ok" : persisted === false ? "warn" : "neutral"}`}>
                  <ShieldIcon size={15} />
                </span>
              </div>
              <div className="between">
                <div className="stat-value" style={{ fontSize: "1.2rem" }}>
                  <Badge tone={persisted ? "ok" : persisted === false ? "warn" : "neutral"} dot>
                    {persisted === null ? "Unknown" : persisted ? "Granted" : "Best-effort"}
                  </Badge>
                </div>
                {persisted === false && (
                  <button type="button" className="ghost sm" onClick={requestPersistence}>
                    Request
                  </button>
                )}
              </div>
              <div className="stat-helper">
                {persisted
                  ? "Browser granted persistent IndexedDB quota."
                  : "Mitigates automatic browser storage eviction."}
              </div>
            </div>

            {/* 4. Pending operations */}
            <div className="stat-card">
              <div className="stat-top">
                <span>Pending operations</span>
                <span className={`stat-icon ${pending > 0 ? "accent" : "ok"}`}>
                  <RefreshIcon size={15} />
                </span>
              </div>
              <div className="stat-value">{pending}</div>
              <div className="stat-helper">
                Queued in local outbox (`created`, `pending`, or `in_flight`).
              </div>
            </div>

            {/* 5. Failed operations */}
            <div className="stat-card">
              <div className="stat-top">
                <span>Failed operations</span>
                <span className={`stat-icon ${failed > 0 ? "bad" : "ok"}`}>
                  <XCircleIcon size={15} />
                </span>
              </div>
              <div className="stat-value">{failed}</div>
              <div className="stat-helper">
                {failed > 0 ? (
                  <Link to="/">Open session editor to fix &amp; resubmit or discard.</Link>
                ) : (
                  "No rejected operations on this device."
                )}
              </div>
            </div>

            {/* 6. Local conflict operations */}
            <div className="stat-card">
              <div className="stat-top">
                <span>Local conflict ops</span>
                <span className={`stat-icon ${conflicts > 0 ? "warn" : "ok"}`}>
                  <ConflictsIcon size={15} />
                </span>
              </div>
              <div className="stat-value">{conflicts}</div>
              <div className="stat-helper">
                {conflicts > 0 ? (
                  <Link to="/conflicts">Resolve open conflicts →</Link>
                ) : (
                  "No local outbox operations waiting on conflict resolution."
                )}
              </div>
            </div>

            {/* 7. Sync stalled status */}
            <div className="stat-card">
              <div className="stat-top">
                <span>Sync stalled status</span>
                <span className={`stat-icon ${stalled ? "bad" : "ok"}`}>
                  <HealthIcon size={15} />
                </span>
              </div>
              <div className="stat-value" style={{ fontSize: "1.2rem" }}>
                <Badge tone={stalled ? "bad" : "ok"} dot>
                  {stalled ? `Stalled (${engine?.stallCount ?? 0}x)` : "Active"}
                </Badge>
              </div>
              <div className="stat-helper">
                {engine?.lastError ? `Last error: ${engine.lastError}` : "Backoff resets automatically after each clean flush."}
              </div>
            </div>

            {/* 8. Backend health */}
            <div className="stat-card">
              <div className="stat-top">
                <span>Backend health</span>
                <span className={`stat-icon ${backendUp ? "ok" : "bad"}`}>
                  <CloudIcon size={15} />
                </span>
              </div>
              <div className="stat-value" style={{ fontSize: "1.2rem" }}>
                <Badge tone={backendUp ? "ok" : "bad"} dot>
                  {detail?.status ?? "Unknown"}
                </Badge>
              </div>
              <div className="stat-helper">
                {backendUp
                  ? `${detail?.sessions ?? 0} server session(s) · ${detail?.openConflicts ?? 0} open conflict(s)`
                  : "Unable to query /api/health?detail=true"}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Server Health Snapshot</h3>
                <p className="muted" style={{ margin: "0.2rem 0 0" }}>
                  Live payload returned by <span className="mono">GET /api/health?detail=true</span>.
                </p>
              </div>
              {typeof detail?.latestSnapshotAgeSeconds === "number" && (
                <Badge tone="accent">
                  Latest server snapshot age: {detail.latestSnapshotAgeSeconds}s
                </Badge>
              )}
            </div>
            <pre className="code-block">{JSON.stringify(detail, null, 2)}</pre>
          </div>
        </>
      )}
    </>
  );
}
