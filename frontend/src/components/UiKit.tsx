import type { ReactNode } from "react";
import { AlertTriangleIcon, RefreshIcon } from "./Icons";

export type Tone = "ok" | "warn" | "bad" | "accent" | "info" | "neutral";

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  badge,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  actions?: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <div className="page-eyebrow">{eyebrow}</div>
        <h2 className="page-title">
          <span>{title}</span>
          {badge}
        </h2>
        <p className="page-subtitle">{subtitle}</p>
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Badge({
  tone = "neutral",
  dot = false,
  children,
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
}) {
  const cls = tone === "neutral" ? "badge" : `badge ${tone}`;
  return (
    <span className={cls}>
      {dot && <span className="dot" />}
      {children}
    </span>
  );
}

export function StatCard({
  label,
  value,
  helper,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: ReactNode;
  helper?: ReactNode;
  icon: ReactNode;
  tone?: Tone;
}) {
  const iconCls = tone === "neutral" ? "stat-icon" : `stat-icon ${tone}`;
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span>{label}</span>
        <span className={iconCls}>{icon}</span>
      </div>
      <div className="stat-value">{value}</div>
      {helper && <div className="stat-helper">{helper}</div>}
    </div>
  );
}

export function SkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <div className="cards-grid" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div className="card" key={i}>
          <div className="skeleton" style={{ height: 20, width: "55%", marginBottom: 12 }} />
          <div className="skeleton" style={{ height: 14, width: "85%", marginBottom: 10 }} />
          <div className="skeleton" style={{ height: 14, width: "40%", marginBottom: 16 }} />
          <div className="skeleton" style={{ height: 34, width: "100%" }} />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="banner bad" role="alert">
      <div className="banner-content">
        <AlertTriangleIcon size={17} />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button type="button" className="ghost sm" onClick={onRetry}>
          <RefreshIcon size={14} /> Retry
        </button>
      )}
    </div>
  );
}

export function formatRelativeTime(isoOrMs: string | number | null | undefined): string {
  if (!isoOrMs) return "Never";
  const ms = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  if (Number.isNaN(ms)) return "Unknown";
  const diffSec = Math.round((Date.now() - ms) / 1000);
  if (diffSec < 10) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatTimestamp(isoOrMs: string | number | null | undefined): string {
  if (!isoOrMs) return "—";
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString();
}
