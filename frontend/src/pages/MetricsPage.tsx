import { useCallback, useEffect, useState } from "react";
import { activeDb } from "../App";
import {
  CheckCircleIcon,
  ClockIcon,
  ConflictsIcon,
  DownloadIcon,
  HealthIcon,
  MetricsIcon,
  RefreshIcon,
} from "../components/Icons";
import { EventBreakdownBars, LatencyChart, QueueBarChart } from "../components/MetricsCharts";
import {
  Badge,
  EmptyState,
  ErrorBanner,
  formatTimestamp,
  PageHeader,
  SkeletonCards,
  StatCard,
  type Tone,
} from "../components/UiKit";
import type { MetricRow } from "../types";

function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

const METRIC_META: Record<
  string,
  { label: string; category: string; unit: string; tone: Tone }
> = {
  local_save_ms: { label: "Local Save Latency", category: "Durability", unit: "ms", tone: "ok" },
  sync_rtt_ms: { label: "Sync Round-Trip Time", category: "Network", unit: "ms", tone: "accent" },
  queue_size: { label: "Sync Batch Queue Size", category: "Throughput", unit: "ops", tone: "info" },
  auto_merge: { label: "Automatic Merge", category: "Merge", unit: "event", tone: "ok" },
  conflict: { label: "Field Conflict Detected", category: "Merge", unit: "event", tone: "warn" },
  ui_coalesce: { label: "UI Op Coalesced", category: "Optimization", unit: "event", tone: "neutral" },
};

export function MetricsPage() {
  const [rows, setRows] = useState<MetricRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<string>("ALL");

  const load = useCallback(async () => {
    setErr(null);
    if (!activeDb) {
      setRows([]);
      setLoading(false);
      return;
    }
    try {
      const all = await activeDb.metrics.toArray();
      setRows(all);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to read local metrics from IndexedDB");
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

  const localSaveRows = rows.filter((r) => r.type === "local_save_ms");
  const syncRttRows = rows.filter((r) => r.type === "sync_rtt_ms");
  const queueRows = rows.filter((r) => r.type === "queue_size");

  const localSave = localSaveRows.map((r) => r.value);
  const syncRtt = syncRttRows.map((r) => r.value);
  const autoMerges = rows.filter((r) => r.type === "auto_merge").length;
  const conflicts = rows.filter((r) => r.type === "conflict").length;
  const uiCoalesced = rows.filter((r) => r.type === "ui_coalesce").length;

  const latestQueue = queueRows.length ? queueRows[queueRows.length - 1].value : null;
  const peakQueue = queueRows.length ? Math.max(...queueRows.map((r) => r.value)) : null;

  function exportEvidence() {
    const payload = {
      exportedAt: new Date().toISOString(),
      userAgent: navigator.userAgent,
      sampleCount: rows.length,
      summary: {
        localSaveMs: { count: localSave.length, p50: percentile(localSave, 50), p95: percentile(localSave, 95) },
        syncRttMs: { count: syncRtt.length, p50: percentile(syncRtt, 50), p95: percentile(syncRtt, 95) },
        autoMerges,
        conflicts,
        uiCoalesced,
        queueSize: { count: queueRows.length, latest: latestQueue, peak: peakQueue },
      },
      events: rows,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "evidence.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  const filtered = (typeFilter === "ALL" ? rows : rows.filter((r) => r.type === typeFilter))
    .slice(-200)
    .reverse();

  return (
    <>
      <PageHeader
        eyebrow="Telemetry & Evidence"
        title="Measured Metrics"
        subtitle={`Real telemetry persisted in local IndexedDB on this device (sample size: ${rows.length}). Reported measurements reflect actual observed runs—no synthetic data or guarantees.`}
        actions={
          <>
            <button type="button" className="ghost" onClick={load}>
              <RefreshIcon size={15} /> Refresh
            </button>
            <button type="button" onClick={exportEvidence}>
              <DownloadIcon size={15} /> Export evidence.json
            </button>
          </>
        }
      />

      {err && <ErrorBanner message={err} onRetry={load} />}

      {loading ? (
        <SkeletonCards count={3} />
      ) : (
        <>
          <div className="stats-grid">
            <StatCard
              label="Local save latency"
              value={localSave.length ? `${percentile(localSave, 50)?.toFixed(1)} ms` : "—"}
              helper={`n=${localSave.length} · p95=${percentile(localSave, 95)?.toFixed(1) ?? "—"} ms`}
              icon={<ClockIcon size={15} />}
              tone="ok"
            />
            <StatCard
              label="Sync round-trip time"
              value={syncRtt.length ? `${percentile(syncRtt, 50)?.toFixed(1)} ms` : "—"}
              helper={`n=${syncRtt.length} · p95=${percentile(syncRtt, 95)?.toFixed(1) ?? "—"} ms`}
              icon={<MetricsIcon size={15} />}
              tone="accent"
            />
            <StatCard
              label="Auto-merges"
              value={autoMerges}
              helper="Disjoint edits merged on server"
              icon={<CheckCircleIcon size={15} />}
              tone="ok"
            />
            <StatCard
              label="Conflict count"
              value={conflicts}
              helper="Overlapping field collisions"
              icon={<ConflictsIcon size={15} />}
              tone={conflicts > 0 ? "warn" : "neutral"}
            />
            <StatCard
              label="UI ops coalesced"
              value={uiCoalesced}
              helper="Superseded pending UI updates"
              icon={<HealthIcon size={15} />}
              tone="neutral"
            />
            <StatCard
              label="Queue size"
              value={latestQueue !== null ? `${latestQueue} ops` : "—"}
              helper={peakQueue !== null ? `Peak batch: ${peakQueue} ops (n=${queueRows.length})` : "No flush samples yet"}
              icon={<MetricsIcon size={15} />}
              tone="info"
            />
          </div>

          <div className="grid2" style={{ marginBottom: "1rem" }}>
            <div className="card" style={{ marginBottom: 0 }}>
              <div className="card-header">
                <div>
                  <h3 className="card-title">Latency Trend (ms)</h3>
                  <p className="muted" style={{ margin: "0.2rem 0 0" }}>
                    Recent IndexedDB write and `/api/sync` round-trip timings.
                  </p>
                </div>
              </div>
              <LatencyChart localSave={localSaveRows} syncRtt={syncRttRows} />
            </div>

            <div className="card" style={{ marginBottom: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div>
                <h3 className="card-title">Queue Depth &amp; Operation Outcomes</h3>
                <p className="muted" style={{ margin: "0.2rem 0 0" }}>
                  Batch sizes sent per flush and accumulated merge/coalesce events.
                </p>
              </div>
              <QueueBarChart queueRows={queueRows} />
              <EventBreakdownBars
                autoMerges={autoMerges}
                conflicts={conflicts}
                uiCoalesced={uiCoalesced}
              />
            </div>
          </div>

          <div className="toolbar">
            <div className="muted">
              Showing {filtered.length} most recent recorded event(s)
            </div>
            <div className="row">
              <label style={{ flexDirection: "row", alignItems: "center", gap: "0.5rem" }}>
                <span>Filter metric</span>
                <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                  <option value="ALL">All metric types</option>
                  {Object.entries(METRIC_META).map(([key, meta]) => (
                    <option key={key} value={key}>
                      {meta.label} ({key})
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<MetricsIcon size={20} />}
              title="No metric events recorded yet"
              description="Interact with sessions, go offline/online, or trigger sync flushes to capture real device telemetry."
            />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Metric</th>
                    <th>Category</th>
                    <th>Measured Value</th>
                    <th>Unit</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r, i) => {
                    const meta = METRIC_META[r.type] ?? {
                      label: r.type,
                      category: "Telemetry",
                      unit: "",
                      tone: "neutral" as Tone,
                    };
                    const formatted =
                      meta.unit === "ms" ? r.value.toFixed(2) : String(Math.round(r.value));
                    return (
                      <tr key={r.id ?? `${r.ts}-${i}`}>
                        <td className="tabular">{formatTimestamp(r.ts)}</td>
                        <td>
                          <strong style={{ color: "var(--text)" }}>{meta.label}</strong>
                          <div className="muted mono" style={{ fontSize: "0.73rem" }}>
                            {r.type}
                          </div>
                        </td>
                        <td>
                          <Badge tone={meta.tone}>{meta.category}</Badge>
                        </td>
                        <td className="mono tabular" style={{ fontWeight: 600, color: "var(--text)" }}>
                          {formatted}
                        </td>
                        <td className="muted">{meta.unit}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
