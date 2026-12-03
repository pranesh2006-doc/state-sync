import type { MetricRow } from "../types";

export function LatencyChart({
  localSave,
  syncRtt,
}: {
  localSave: MetricRow[];
  syncRtt: MetricRow[];
}) {
  const localRecent = localSave.slice(-30);
  const rttRecent = syncRtt.slice(-30);
  const maxVal = Math.max(
    1,
    ...localRecent.map((r) => r.value),
    ...rttRecent.map((r) => r.value)
  );

  if (localRecent.length === 0 && rttRecent.length === 0) {
    return (
      <div className="muted" style={{ padding: "2rem 0", textAlign: "center" }}>
        No latency samples recorded yet. Edit a session field or complete a sync flush to populate real measurements.
      </div>
    );
  }

  const width = 560;
  const height = 180;
  const padL = 44;
  const padR = 14;
  const padT = 14;
  const padB = 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const toPoints = (rows: MetricRow[]) => {
    if (rows.length === 0) return "";
    if (rows.length === 1) {
      const y = padT + plotH - (rows[0].value / maxVal) * plotH;
      return `${padL},${y.toFixed(1)} ${padL + plotW},${y.toFixed(1)}`;
    }
    return rows
      .map((r, idx) => {
        const x = padL + (idx / (rows.length - 1)) * plotW;
        const y = padT + plotH - (r.value / maxVal) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  };

  const gridLines = [0, 0.5, 1];

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={180} role="img" aria-label="Latency measurements chart">
        {gridLines.map((ratio) => {
          const y = padT + plotH * (1 - ratio);
          const label = (maxVal * ratio).toFixed(maxVal >= 10 ? 0 : 1);
          return (
            <g key={ratio}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#233042" strokeDasharray="3 3" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fill="#8496ab" fontSize="10" fontFamily="var(--font-mono)">
                {label}
              </text>
            </g>
          );
        })}

        {localRecent.length > 0 && (
          <polyline
            fill="none"
            stroke="#10b981"
            strokeWidth="2.2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={toPoints(localRecent)}
          />
        )}
        {rttRecent.length > 0 && (
          <polyline
            fill="none"
            stroke="#3b82f6"
            strokeWidth="2.2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={toPoints(rttRecent)}
          />
        )}

        {localRecent.map((r, idx) => {
          const x = localRecent.length === 1 ? padL + plotW / 2 : padL + (idx / (localRecent.length - 1)) * plotW;
          const y = padT + plotH - (r.value / maxVal) * plotH;
          return <circle key={`l-${idx}`} cx={x} cy={y} r="2.8" fill="#10b981" />;
        })}
        {rttRecent.map((r, idx) => {
          const x = rttRecent.length === 1 ? padL + plotW / 2 : padL + (idx / (rttRecent.length - 1)) * plotW;
          const y = padT + plotH - (r.value / maxVal) * plotH;
          return <circle key={`r-${idx}`} cx={x} cy={y} r="2.8" fill="#3b82f6" />;
        })}

        <text x={padL} y={height - 5} fill="#8496ab" fontSize="10">
          Oldest sample
        </text>
        <text x={width - padR} y={height - 5} textAnchor="end" fill="#8496ab" fontSize="10">
          Latest (ms)
        </text>
      </svg>

      <div className="chart-legend">
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: "#10b981" }} />
          Local save latency ({localRecent.length} shown)
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: "#3b82f6" }} />
          Sync RTT ({rttRecent.length} shown)
        </span>
      </div>
    </div>
  );
}

export function QueueBarChart({ queueRows }: { queueRows: MetricRow[] }) {
  const recent = queueRows.slice(-24);
  if (recent.length === 0) {
    return (
      <div className="muted" style={{ padding: "2rem 0", textAlign: "center" }}>
        No sync queue depth samples yet. Flush operations with the server to record queue size over time.
      </div>
    );
  }

  const maxVal = Math.max(1, ...recent.map((r) => r.value));
  const width = 460;
  const height = 160;
  const padL = 32;
  const padR = 10;
  const padT = 14;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const slotW = plotW / recent.length;
  const barW = Math.max(4, Math.min(20, slotW * 0.65));

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={160} role="img" aria-label="Outbox queue depth chart">
        {[0, 0.5, 1].map((ratio) => {
          const y = padT + plotH * (1 - ratio);
          return (
            <g key={ratio}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#233042" strokeDasharray="3 3" />
              <text x={padL - 6} y={y + 4} textAnchor="end" fill="#8496ab" fontSize="10" fontFamily="var(--font-mono)">
                {Math.round(maxVal * ratio)}
              </text>
            </g>
          );
        })}
        {recent.map((r, i) => {
          const h = Math.max(2, (r.value / maxVal) * plotH);
          const x = padL + i * slotW + (slotW - barW) / 2;
          const y = padT + plotH - h;
          return (
            <rect
              key={r.id ?? i}
              x={x}
              y={y}
              width={barW}
              height={h}
              rx={2}
              fill={r.value > 0 ? "#8b5cf6" : "#32435a"}
            />
          );
        })}
        <text x={padL} y={height - 4} fill="#8496ab" fontSize="10">
          Last {recent.length} sync flush(es) (ops/batch)
        </text>
      </svg>
    </div>
  );
}

export function EventBreakdownBars({
  autoMerges,
  conflicts,
  uiCoalesced,
}: {
  autoMerges: number;
  conflicts: number;
  uiCoalesced: number;
}) {
  const items = [
    { label: "Auto-merges", value: autoMerges, color: "#10b981" },
    { label: "Conflicts detected", value: conflicts, color: "#f59e0b" },
    { label: "UI ops coalesced", value: uiCoalesced, color: "#3b82f6" },
  ];
  const maxVal = Math.max(1, ...items.map((i) => i.value));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem", paddingTop: "0.35rem" }}>
      {items.map((item) => {
        const pct = item.value === 0 ? 0 : Math.max(6, Math.round((item.value / maxVal) * 100));
        return (
          <div key={item.label}>
            <div className="between" style={{ marginBottom: "0.3rem", fontSize: "0.84rem" }}>
              <span>{item.label}</span>
              <strong className="tabular mono">{item.value}</strong>
            </div>
            <div className="progress-track" style={{ height: 8 }}>
              <div className="progress-fill" style={{ width: `${pct}%`, background: item.color }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
