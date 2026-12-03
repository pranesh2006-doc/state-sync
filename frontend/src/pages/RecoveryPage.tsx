import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { activeDb } from "../App";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  ClockIcon,
  CloudIcon,
  DevicesIcon,
  HistoryIcon,
  RecoveryIcon,
  RefreshIcon,
  SearchIcon,
} from "../components/Icons";
import {
  Badge,
  EmptyState,
  ErrorBanner,
  formatRelativeTime,
  formatTimestamp,
  PageHeader,
  SkeletonCards,
  StatCard,
} from "../components/UiKit";
import type { DocumentState, UiState } from "../types";

type Summary = {
  id: string;
  name: string;
  status?: "ACTIVE" | "ARCHIVED";
  stateVersion: number;
  lastSyncedAt: string | null;
  lastDevice: string | null;
  openConflicts: number;
  integrityWarning?: boolean;
};

type SessionDetail = {
  id: string;
  state: DocumentState;
  uiState: UiState;
  uiSeq: number;
};

type RecoverableSession = Summary & {
  source: "cloud" | "local-cache";
  uiState?: UiState;
  uiSeq?: number;
  filledFields?: number;
  localPendingCount: number;
};

const STEP_LABELS: Record<number, string> = {
  0: "Details",
  1: "Statement",
  2: "Review",
};

const TOTAL_WORKFLOW_STEPS = 3;
const KNOWN_WORKFLOW_FIELDS = ["applicant.fullName", "applicant.email", "statement.body", "review.notes"];

function countFilledFields(state?: DocumentState): number | undefined {
  if (!state?.fields) return undefined;
  return KNOWN_WORKFLOW_FIELDS.filter((k) => {
    const val = state.fields[k];
    return val !== undefined && val !== null && String(val).trim().length > 0;
  }).length;
}

export function RecoveryPage() {
  const [rows, setRows] = useState<RecoverableSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"ALL" | "ACTIVE" | "ATTENTION" | "ARCHIVED">("ALL");

  const load = useCallback(async () => {
    setErr(null);
    const localPendingBySession = new Map<string, number>();
    if (activeDb) {
      try {
        const box = await activeDb.outbox.toArray();
        for (const op of box) {
          if (["created", "pending", "in_flight", "rejected", "conflict"].includes(op.state)) {
            localPendingBySession.set(op.sessionId, (localPendingBySession.get(op.sessionId) ?? 0) + 1);
          }
        }
      } catch {
        /* ignore outbox count failure */
      }
    }

    try {
      const list = await api<Summary[]>("/api/sessions");
      const detailResults = await Promise.allSettled(
        list.map((s) => api<SessionDetail>(`/api/sessions/${s.id}`))
      );
      const enriched: RecoverableSession[] = list.map((s, idx) => {
        const res = detailResults[idx];
        const detail = res?.status === "fulfilled" ? res.value : undefined;
        return {
          ...s,
          source: "cloud",
          uiState: detail?.uiState,
          uiSeq: detail?.uiSeq,
          filledFields: countFilledFields(detail?.state),
          localPendingCount: localPendingBySession.get(s.id) ?? 0,
        };
      });
      setRows(enriched);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to load recoverable sessions from server";
      setErr(message);
      if (activeDb) {
        try {
          const cached = await activeDb.sessions.toArray();
          setRows(
            cached.map((c) => ({
              id: c.id,
              name: c.name,
              status: c.status,
              stateVersion: c.serverVersion,
              lastSyncedAt: c.lastCloudSyncAt,
              lastDevice: "This device (cached)",
              openConflicts: c.recoveryStatus === "NEEDS_ATTENTION" ? 1 : 0,
              source: "local-cache",
              uiState: c.uiState,
              filledFields: countFilledFields(c.localState),
              localPendingCount: localPendingBySession.get(c.id) ?? 0,
            }))
          );
        } catch {
          setRows([]);
        }
      } else {
        setRows([]);
      }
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

  const filtered = rows.filter((r) => {
    if (filter === "ACTIVE" && r.status === "ARCHIVED") return false;
    if (filter === "ARCHIVED" && r.status !== "ARCHIVED") return false;
    if (filter === "ATTENTION" && r.openConflicts === 0 && !r.integrityWarning && r.localPendingCount === 0) return false;
    if (search.trim() && !r.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  const totalConflicts = rows.reduce((acc, r) => acc + (r.openConflicts ?? 0), 0);
  const cloudCount = rows.filter((r) => r.source === "cloud").length;
  const latestSyncIso = rows
    .map((r) => r.lastSyncedAt)
    .filter((v): v is string => Boolean(v))
    .sort()
    .pop();

  return (
    <>
      <PageHeader
        eyebrow="Cross-Device Continuity"
        title="Cross-Device Recovery"
        subtitle="Inspect cloud-confirmed session checkpoints, last active device, workflow progress, and open conflicts before resuming work."
        actions={
          <>
            <Link to="/conflicts" className="btn ghost">
              Review conflicts
            </Link>
            <button type="button" onClick={load}>
              <RefreshIcon size={15} /> Refresh recovery state
            </button>
          </>
        }
      />

      {err && (
        <ErrorBanner
          message={`Cloud recovery lookup failed: ${err}. Unsynced edits on other devices are never visible until synced.`}
          onRetry={load}
        />
      )}

      <div className="banner info" role="note">
        <div className="banner-content">
          <CloudIcon size={16} />
          <span>
            Displays last cloud-confirmed state. Another device&apos;s unsynced offline edits appear here only after that device reconnects and flushes its outbox.
          </span>
        </div>
      </div>

      <div className="stats-grid">
        <StatCard
          label="Recoverable sessions"
          value={rows.length}
          helper={rows.some((r) => r.source === "local-cache") ? "From local device cache" : "Synced workspace documents"}
          icon={<RecoveryIcon size={15} />}
          tone="accent"
        />
        <StatCard
          label="Cloud-confirmed"
          value={cloudCount}
          helper="Verified on API server"
          icon={<CloudIcon size={15} />}
          tone={cloudCount > 0 ? "ok" : "neutral"}
        />
        <StatCard
          label="Open conflicts"
          value={totalConflicts}
          helper={totalConflicts > 0 ? "Resolution required" : "No blocking conflicts"}
          icon={<AlertTriangleIcon size={15} />}
          tone={totalConflicts > 0 ? "warn" : "ok"}
        />
        <StatCard
          label="Latest cloud sync"
          value={latestSyncIso ? formatRelativeTime(latestSyncIso) : "Never"}
          helper={latestSyncIso ? formatTimestamp(latestSyncIso) : "No cloud sync recorded"}
          icon={<ClockIcon size={15} />}
          tone="neutral"
        />
      </div>

      <div className="toolbar">
        <div className="search-box">
          <SearchIcon size={15} />
          <input
            aria-label="Search recoverable sessions"
            placeholder="Search recoverable sessions…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="segmented" role="group" aria-label="Recovery filter">
          {(
            [
              ["ALL", "All"],
              ["ACTIVE", "Active"],
              ["ATTENTION", "Needs attention"],
              ["ARCHIVED", "Archived"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={filter === key ? "active" : ""}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <SkeletonCards count={3} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<RecoveryIcon size={20} />}
          title={rows.length === 0 ? "No recoverable sessions found" : "No sessions match this filter"}
          description={
            rows.length === 0
              ? err
                ? "The server could not be reached and no local cached sessions exist on this device."
                : "Create a workflow session on the Sessions page to start tracking recoverable checkpoints."
              : "Adjust your search term or recovery filter to view available sessions."
          }
          action={
            rows.length === 0 ? (
              <Link to="/" className="btn">
                Go to Sessions
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="cards-grid">
          {filtered.map((r) => {
            const stepIndex = typeof r.uiState?.activeStep === "number" ? r.uiState.activeStep : null;
            const stepPct =
              stepIndex !== null ? Math.min(100, Math.max(15, Math.round(((stepIndex + 1) / TOTAL_WORKFLOW_STEPS) * 100))) : 0;
            const stepTitle = stepIndex !== null ? STEP_LABELS[stepIndex] ?? `Step ${stepIndex + 1}` : null;
            return (
              <article className="card card-interactive" key={r.id} style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
                <div className="card-header" style={{ marginBottom: 0 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h3 className="card-title">{r.name}</h3>
                    <div className="muted mono" style={{ fontSize: "0.74rem", marginTop: "0.2rem" }}>
                      {r.id.slice(0, 8)}… · Cloud v{r.stateVersion}
                      {typeof r.uiSeq === "number" ? ` · UI seq #${r.uiSeq}` : ""}
                    </div>
                  </div>
                  <div className="row">
                    {r.source === "local-cache" && <Badge tone="warn">Offline cache</Badge>}
                    <Badge tone={r.status === "ARCHIVED" ? "neutral" : "ok"} dot>
                      {r.status ?? "ACTIVE"}
                    </Badge>
                  </div>
                </div>

                <div className="row">
                  {r.openConflicts > 0 ? (
                    <Badge tone="warn">
                      <AlertTriangleIcon size={12} /> {r.openConflicts} open conflict{r.openConflicts > 1 ? "s" : ""}
                    </Badge>
                  ) : (
                    <Badge tone="ok">
                      <CheckCircleIcon size={12} /> Ready to resume
                    </Badge>
                  )}
                  {r.localPendingCount > 0 && (
                    <Badge tone="accent">{r.localPendingCount} local pending op(s)</Badge>
                  )}
                  {r.integrityWarning && <Badge tone="bad">Snapshot integrity warning</Badge>}
                </div>

                <div className="kv-list" style={{ marginTop: 0 }}>
                  <div className="kv-item">
                    <div className="kv-label">Last cloud sync</div>
                    <div className="kv-val" title={formatTimestamp(r.lastSyncedAt)}>
                      {r.lastSyncedAt ? formatRelativeTime(r.lastSyncedAt) : "Never synced"}
                    </div>
                  </div>
                  <div className="kv-item">
                    <div className="kv-label">Last device</div>
                    <div className="kv-val" style={{ display: "flex", alignItems: "center", gap: "0.35rem", overflow: "hidden" }}>
                      <DevicesIcon size={13} />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {r.lastDevice ?? "Unavailable"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="diff-box" style={{ padding: "0.7rem 0.85rem" }}>
                  <div className="between" style={{ marginBottom: "0.4rem", fontSize: "0.78rem" }}>
                    <span className="muted">Workflow progress</span>
                    <span className="tabular" style={{ fontWeight: 600 }}>
                      {stepIndex !== null
                        ? `Step ${stepIndex + 1} of ${TOTAL_WORKFLOW_STEPS} (${stepTitle})`
                        : "Step unavailable"}
                      {typeof r.filledFields === "number" ? ` · ${r.filledFields}/${KNOWN_WORKFLOW_FIELDS.length} fields` : ""}
                    </span>
                  </div>
                  <div className="progress-track" aria-label="Workflow progress">
                    <div className="progress-fill" style={{ width: `${stepPct}%` }} />
                  </div>
                </div>

                <div className="between" style={{ marginTop: "auto", paddingTop: "0.2rem" }}>
                  <div className="row">
                    <Link to={`/sessions/${r.id}/history`} className="btn ghost sm">
                      <HistoryIcon size={14} /> Snapshots
                    </Link>
                    {r.openConflicts > 0 && (
                      <Link to="/conflicts" className="btn ghost sm">
                        Conflicts ({r.openConflicts})
                      </Link>
                    )}
                  </div>
                  <Link to={`/sessions/${r.id}`} className="btn sm">
                    Resume work <ArrowRightIcon size={14} />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
