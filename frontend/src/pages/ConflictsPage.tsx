import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { activeDb, engine, notifySyncChange } from "../App";
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  ConflictsIcon,
  RefreshIcon,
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
import { applyResolutionLocally } from "../sync/outbox";
import type { DocumentState } from "../types";

type FieldTriple = {
  base: unknown;
  local: unknown;
  server: unknown;
  serverDeviceId?: number;
  serverAt?: string;
};

type Conflict = {
  id: string;
  sessionId: string;
  baseVersion?: number;
  serverVersion: number;
  status?: string;
  createdAt?: string;
  fields: Record<string, FieldTriple>;
};

type SessionSummary = { id: string; name: string };
type DeviceRow = { id: number; label: string };

export function ConflictsPage() {
  const [rows, setRows] = useState<Conflict[]>([]);
  const [sessionNames, setSessionNames] = useState<Record<string, string>>({});
  const [deviceLabels, setDeviceLabels] = useState<Record<number, string>>({});
  const [choices, setChoices] = useState<Record<string, Record<string, { choice: string; value?: string }>>>({});
  const [loading, setLoading] = useState(true);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: "ok" | "warn" | "bad"; text: string } | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const [conflictList, sessionsRes, devicesRes] = await Promise.allSettled([
        api<Conflict[]>("/api/conflicts?status=OPEN"),
        api<SessionSummary[]>("/api/sessions"),
        api<DeviceRow[]>("/api/devices"),
      ]);
      if (conflictList.status === "rejected") {
        throw conflictList.reason;
      }
      setRows(conflictList.value);
      if (sessionsRes.status === "fulfilled") {
        const map: Record<string, string> = {};
        for (const s of sessionsRes.value) map[s.id] = s.name;
        setSessionNames(map);
      }
      if (devicesRes.status === "fulfilled") {
        const dmap: Record<number, string> = {};
        for (const d of devicesRes.value) dmap[d.id] = d.label;
        setDeviceLabels(dmap);
      }
    } catch (e) {
      setRows([]);
      setErr(e instanceof Error ? e.message : "Failed to load open conflicts");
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

  async function resolve(c: Conflict) {
    setBanner(null);
    setSubmittingId(c.id);
    const resolutions: Record<string, { choice: string; value?: string }> = {};
    for (const [path, triple] of Object.entries(c.fields)) {
      const picked = choices[c.id]?.[path] ?? { choice: "LOCAL" };
      if (picked.choice === "CUSTOM") {
        resolutions[path] = { choice: "CUSTOM", value: picked.value ?? String(triple.local ?? "") };
      } else {
        resolutions[path] = picked;
      }
    }
    const operationId = crypto.randomUUID();
    try {
      const res = await api<{ appliedVersion: number; state: DocumentState }>(`/api/conflicts/${c.id}/resolve`, {
        method: "POST",
        body: JSON.stringify({
          operationId,
          expectedServerVersion: c.serverVersion,
          resolutions,
        }),
      });
      if (activeDb) {
        await applyResolutionLocally(activeDb, c.sessionId, c.id, res.appliedVersion, res.state, operationId);
      }
      setBanner({ kind: "ok", text: `Conflict resolved cleanly at cloud v${res.appliedVersion}.` });
      engine?.kick();
      notifySyncChange();
      await load();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const body = (e.body ?? {}) as {
          code?: string;
          conflict?: Conflict;
          appliedVersion?: number;
          state?: DocumentState;
          resolutionOperationId?: string;
        };
        if (body.code === "STALE_RESOLUTION" && body.conflict) {
          setRows((prev) => prev.map((r) => (r.id === c.id ? body.conflict! : r)));
          setBanner({
            kind: "warn",
            text: "Another device updated conflicting fields since this conflict opened. Refreshed with latest server values—please review and resubmit.",
          });
          return;
        }
        if (body.code === "CONFLICT_ALREADY_RESOLVED") {
          if (activeDb && body.appliedVersion && body.state) {
            await applyResolutionLocally(
              activeDb,
              c.sessionId,
              c.id,
              body.appliedVersion,
              body.state,
              body.resolutionOperationId ?? operationId
            );
          }
          setBanner({
            kind: "warn",
            text: `Already resolved on another device at v${body.appliedVersion ?? "?"}. Adopted winner outcome.`,
          });
          notifySyncChange();
          await load();
          return;
        }
      }
      setBanner({ kind: "bad", text: e instanceof Error ? e.message : "Resolution failed" });
    } finally {
      setSubmittingId(null);
    }
  }

  const totalFields = rows.reduce((sum, c) => sum + Object.keys(c.fields ?? {}).length, 0);
  const affectedSessions = new Set(rows.map((r) => r.sessionId)).size;

  return (
    <>
      <PageHeader
        eyebrow="Merge & Safety"
        title="Conflict Resolution"
        subtitle="Explicitly review overlapping field writes across devices. Both versions remain preserved until a RESOLUTION operation is acknowledged—never silent overwrites or OT/CRDT guessing."
        actions={
          <button type="button" className="ghost" onClick={load}>
            <RefreshIcon size={15} /> Refresh
          </button>
        }
      />

      {err && <ErrorBanner message={err} onRetry={load} />}

      {banner && (
        <div
          className={banner.kind === "bad" ? "banner bad" : banner.kind === "ok" ? "banner ok" : "banner"}
          role={banner.kind === "bad" ? "alert" : "status"}
        >
          <div className="banner-content">
            {banner.kind === "ok" ? <CheckCircleIcon size={16} /> : <AlertTriangleIcon size={16} />}
            <span>{banner.text}</span>
          </div>
        </div>
      )}

      <div className="stats-grid">
        <StatCard
          label="Open conflicts"
          value={rows.length}
          helper={rows.length > 0 ? "Awaiting explicit decision" : "All sessions merged cleanly"}
          icon={<ConflictsIcon size={15} />}
          tone={rows.length > 0 ? "warn" : "ok"}
        />
        <StatCard
          label="Conflicting fields"
          value={totalFields}
          helper="Locked in local editor"
          icon={<AlertTriangleIcon size={15} />}
          tone={totalFields > 0 ? "warn" : "neutral"}
        />
        <StatCard
          label="Affected sessions"
          value={affectedSessions}
          helper="Sessions with open conflicts"
          icon={<SessionsIcon size={15} />}
          tone="accent"
        />
      </div>

      {loading ? (
        <SkeletonCards count={2} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<CheckCircleIcon size={22} />}
          title="No open conflicts"
          description="All concurrent edits across your devices merged cleanly without field overlap. When two devices modify the same field offline, conflicts appear here for manual resolution."
          action={
            <Link to="/recovery" className="btn ghost">
              View Recovery status
            </Link>
          }
        />
      ) : (
        rows.map((c) => {
          const fieldEntries = Object.entries(c.fields ?? {});
          const sessLabel = sessionNames[c.sessionId] ?? `Session ${c.sessionId.slice(0, 8)}…`;
          return (
            <section className="card" key={c.id} aria-label={`Conflict for ${sessLabel}`}>
              <div className="card-header">
                <div>
                  <div className="row">
                    <h3 className="card-title">
                      <Link to={`/sessions/${c.sessionId}`}>{sessLabel}</Link>
                    </h3>
                    <Badge tone="warn" dot>
                      {c.status ?? "OPEN"}
                    </Badge>
                    <Badge tone="neutral">
                      <span className="mono">
                        {typeof c.baseVersion === "number" ? `base v${c.baseVersion} → ` : ""}server v{c.serverVersion}
                      </span>
                    </Badge>
                  </div>
                  <div className="muted row" style={{ marginTop: "0.3rem", fontSize: "0.78rem" }}>
                    <span className="mono">Conflict {c.id.slice(0, 8)}…</span>
                    {c.createdAt && (
                      <span className="row" style={{ gap: "0.25rem" }} title={formatTimestamp(c.createdAt)}>
                        <ClockIcon size={12} /> Detected {formatRelativeTime(c.createdAt)} ({formatTimestamp(c.createdAt)})
                      </span>
                    )}
                  </div>
                </div>
                <Link to={`/sessions/${c.sessionId}`} className="btn ghost sm">
                  Open session
                </Link>
              </div>

              {fieldEntries.map(([path, t]) => {
                const selected = choices[c.id]?.[path]?.choice ?? "LOCAL";
                const customVal = choices[c.id]?.[path]?.value ?? String(t.local ?? "");
                const otherDeviceLabel =
                  t.serverDeviceId && deviceLabels[t.serverDeviceId]
                    ? deviceLabels[t.serverDeviceId]
                    : t.serverDeviceId
                      ? `Device #${t.serverDeviceId}`
                      : "Other device";

                return (
                  <div
                    key={path}
                    className="card"
                    style={{ background: "var(--panel-subtle)", borderColor: "var(--line)", marginBottom: "0.9rem" }}
                  >
                    <div className="between" style={{ marginBottom: "0.75rem" }}>
                      <div>
                        <span className="mono" style={{ fontWeight: 650, fontSize: "0.92rem" }}>
                          {path}
                        </span>
                      </div>
                      <div className="row" role="group" aria-label={`Resolution choice for ${path}`}>
                        {(
                          [
                            ["LOCAL", "Mine"],
                            ["SERVER", "Theirs"],
                            ["CUSTOM", "Edit manually"],
                          ] as const
                        ).map(([ch, label]) => (
                          <button
                            key={ch}
                            type="button"
                            aria-pressed={selected === ch}
                            className={selected === ch ? "sm" : "ghost sm"}
                            onClick={() =>
                              setChoices((s) => ({
                                ...s,
                                [c.id]: {
                                  ...s[c.id],
                                  [path]: {
                                    choice: ch,
                                    value: ch === "CUSTOM" ? (s[c.id]?.[path]?.value ?? String(t.local ?? "")) : undefined,
                                  },
                                },
                              }))
                            }
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid3">
                      <div className="diff-box">
                        <div className="diff-label">
                          <span>Base (common ancestor)</span>
                          <span className="mono">{typeof c.baseVersion === "number" ? `v${c.baseVersion}` : ""}</span>
                        </div>
                        <pre className="diff-value">{t.base === null || t.base === undefined ? "—" : String(t.base)}</pre>
                      </div>

                      <div className="diff-box local">
                        <div className="diff-label">
                          <span>This device (Local)</span>
                          {selected === "LOCAL" && <Badge tone="accent">Selected</Badge>}
                        </div>
                        <pre className="diff-value">{t.local === null || t.local === undefined ? "—" : String(t.local)}</pre>
                      </div>

                      <div className="diff-box server">
                        <div className="diff-label">
                          <span>{otherDeviceLabel} (Server)</span>
                          {selected === "SERVER" && <Badge tone="warn">Selected</Badge>}
                        </div>
                        <pre className="diff-value">{t.server === null || t.server === undefined ? "—" : String(t.server)}</pre>
                        {t.serverAt && (
                          <div className="muted" style={{ fontSize: "0.72rem", marginTop: "0.4rem" }}>
                            Updated {formatTimestamp(t.serverAt)}
                          </div>
                        )}
                      </div>
                    </div>

                    {selected === "CUSTOM" && (
                      <div style={{ marginTop: "0.8rem" }}>
                        <label>
                          Manual merged value for <span className="mono">{path}</span>
                          <textarea
                            rows={4}
                            value={customVal}
                            onChange={(e) =>
                              setChoices((s) => ({
                                ...s,
                                [c.id]: { ...s[c.id], [path]: { choice: "CUSTOM", value: e.target.value } },
                              }))
                            }
                          />
                        </label>
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="between" style={{ paddingTop: "0.35rem" }}>
                <span className="muted">
                  Submitting sends an idempotent <span className="mono">RESOLUTION</span> operation for all {fieldEntries.length} field(s).
                </span>
                <button type="button" disabled={submittingId === c.id} onClick={() => resolve(c)}>
                  <CheckCircleIcon size={15} />
                  {submittingId === c.id ? "Resolving…" : "Resolve conflict"}
                </button>
              </div>
            </section>
          );
        })
      )}
    </>
  );
}
