import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { activeDb } from "../App";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  CloudIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SessionsIcon,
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

type Summary = {
  id: string;
  name: string;
  status: "ACTIVE" | "ARCHIVED";
  stateVersion: number;
  lastSyncedAt: string | null;
  lastDevice: string | null;
  openConflicts: number;
  integrityWarning?: boolean;
};

export function DashboardPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<Summary[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("Grant application");
  const [creating, setCreating] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "ARCHIVED">("ALL");
  const [err, setErr] = useState<string | null>(null);
  const [offlineFallback, setOfflineFallback] = useState(false);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const list = await api<Summary[]>("/api/sessions");
      setRows(list);
      setOfflineFallback(false);
      if (activeDb) {
        for (const s of list) {
          const existing = await activeDb.sessions.get(s.id);
          if (!existing) {
            await activeDb.sessions.put({
              id: s.id,
              name: s.name,
              status: s.status,
              serverVersion: s.stateVersion,
              serverState: { schemaVersion: 1, fields: {} },
              localState: { schemaVersion: 1, fields: {} },
              uiState: { activeStep: 0, activeTab: "details", filters: { status: "open" } },
              lastCloudSyncAt: s.lastSyncedAt,
              recoveryStatus: s.openConflicts ? "NEEDS_ATTENTION" : "OK",
            });
          } else {
            await activeDb.sessions.put({ ...existing, name: s.name, status: s.status });
          }
        }
      }
    } catch (e) {
      if (activeDb) {
        const local = await activeDb.sessions.toArray();
        if (local.length > 0) {
          setOfflineFallback(true);
          setRows(
            local.map((s) => ({
              id: s.id,
              name: s.name,
              status: s.status,
              stateVersion: s.serverVersion,
              lastSyncedAt: s.lastCloudSyncAt,
              lastDevice: "Local cache",
              openConflicts: s.recoveryStatus === "NEEDS_ATTENTION" ? 1 : 0,
            }))
          );
        } else {
          setErr(e instanceof Error ? e.message : "Failed to load sessions");
        }
      } else {
        setErr(e instanceof Error ? e.message : "Failed to load sessions");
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

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setCreating(true);
    try {
      const s = await api<Summary>("/api/sessions", { method: "POST", body: JSON.stringify({ name }) });
      navigate(`/sessions/${s.id}`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Create failed");
    } finally {
      setCreating(false);
    }
  }

  async function toggleArchive(s: Summary) {
    setErr(null);
    try {
      const next = s.status === "ACTIVE" ? "ARCHIVED" : "ACTIVE";
      await api(`/api/sessions/${s.id}`, { method: "PATCH", body: JSON.stringify({ status: next }) });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Update failed");
    }
  }

  async function saveRename(id: string) {
    setErr(null);
    try {
      await api(`/api/sessions/${id}`, { method: "PATCH", body: JSON.stringify({ name: renameText }) });
      setRenamingId(null);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Rename failed");
    }
  }

  const filtered = rows.filter((r) => {
    if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
    if (search.trim() && !r.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  const activeCount = rows.filter((r) => r.status === "ACTIVE").length;
  const attentionCount = rows.filter((r) => r.openConflicts > 0 || r.integrityWarning).length;
  const syncedCount = rows.filter((r) => Boolean(r.lastSyncedAt)).length;

  return (
    <>
      <PageHeader
        eyebrow="Workspace"
        title="Workflow Sessions"
        subtitle="Create, edit, and synchronize local-first workflow documents across devices with retry-safe operation logs."
        actions={
          <>
            <Link to="/recovery" className="btn ghost">
              Recovery view
            </Link>
            <button type="button" className="ghost" onClick={load}>
              <RefreshIcon size={15} /> Refresh
            </button>
          </>
        }
      />

      {err && <ErrorBanner message={err} onRetry={load} />}

      {offlineFallback && (
        <div className="banner info" role="status">
          <div className="banner-content">
            <CloudIcon size={16} />
            <span>Showing sessions cached locally in IndexedDB while the server is unreachable.</span>
          </div>
        </div>
      )}

      <div className="stats-grid">
        <StatCard
          label="Total sessions"
          value={rows.length}
          helper={`${activeCount} active · ${rows.length - activeCount} archived`}
          icon={<SessionsIcon size={15} />}
          tone="accent"
        />
        <StatCard
          label="Cloud synced"
          value={syncedCount}
          helper="Confirmed on server"
          icon={<CloudIcon size={15} />}
          tone="ok"
        />
        <StatCard
          label="Needs attention"
          value={attentionCount}
          helper="Open conflicts or warnings"
          icon={<AlertTriangleIcon size={15} />}
          tone={attentionCount > 0 ? "warn" : "neutral"}
        />
      </div>

      <form className="card row" onSubmit={create}>
        <label>
          Create new workflow session
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Grant application Q4"
            required
          />
        </label>
        <button type="submit" disabled={creating} style={{ marginTop: "1.25rem" }}>
          <PlusIcon size={15} /> {creating ? "Creating…" : "Create session"}
        </button>
      </form>

      <div className="toolbar">
        <div className="search-box">
          <SearchIcon size={15} />
          <input
            aria-label="Filter sessions by name"
            placeholder="Search sessions…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="segmented" role="group" aria-label="Session status filter">
          {(["ALL", "ACTIVE", "ARCHIVED"] as const).map((st) => (
            <button
              key={st}
              type="button"
              className={statusFilter === st ? "active" : ""}
              onClick={() => setStatusFilter(st)}
            >
              {st === "ALL" ? "All" : st === "ACTIVE" ? "Active" : "Archived"}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <SkeletonCards count={3} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<SessionsIcon size={20} />}
          title={rows.length === 0 ? "No workflow sessions yet" : "No sessions match your filter"}
          description={
            rows.length === 0
              ? "Create your first workflow session above to start capturing local-first edits."
              : "Try clearing the search query or switching the status filter."
          }
        />
      ) : (
        <div className="cards-grid">
          {filtered.map((r) => (
            <div className="card card-interactive" key={r.id} style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  {renamingId === r.id ? (
                    <div className="row">
                      <input
                        aria-label="Session name"
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                      />
                      <button type="button" className="sm" onClick={() => saveRename(r.id)}>
                        Save
                      </button>
                      <button type="button" className="ghost sm" onClick={() => setRenamingId(null)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <h3 className="card-title">
                      <Link to={`/sessions/${r.id}`}>{r.name}</Link>
                    </h3>
                  )}
                  <div className="muted mono" style={{ fontSize: "0.74rem", marginTop: "0.2rem" }}>
                    {r.id.slice(0, 8)}… · v{r.stateVersion}
                  </div>
                </div>
                <div className="row">
                  <Badge tone={r.status === "ACTIVE" ? "ok" : "neutral"} dot>
                    {r.status}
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
                    <CheckCircleIcon size={12} /> Clean
                  </Badge>
                )}
                {r.integrityWarning && <Badge tone="bad">Integrity warning</Badge>}
              </div>

              <div className="kv-list" style={{ marginTop: 0 }}>
                <div className="kv-item">
                  <div className="kv-label">Last cloud sync</div>
                  <div className="kv-val" title={formatTimestamp(r.lastSyncedAt)}>
                    {formatRelativeTime(r.lastSyncedAt)}
                  </div>
                </div>
                <div className="kv-item">
                  <div className="kv-label">Last device</div>
                  <div className="kv-val" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {r.lastDevice ?? "—"}
                  </div>
                </div>
              </div>

              <div className="between" style={{ marginTop: "auto", paddingTop: "0.25rem" }}>
                <div className="row">
                  <button
                    type="button"
                    className="ghost sm"
                    onClick={() => {
                      setRenamingId(r.id);
                      setRenameText(r.name);
                    }}
                  >
                    Rename
                  </button>
                  <button type="button" className="ghost sm" onClick={() => toggleArchive(r)}>
                    {r.status === "ACTIVE" ? "Archive" : "Reopen"}
                  </button>
                </div>
                <Link to={`/sessions/${r.id}`} className="btn sm">
                  Open editor <ArrowRightIcon size={14} />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
