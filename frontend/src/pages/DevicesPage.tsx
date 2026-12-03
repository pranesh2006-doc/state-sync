import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import { CheckCircleIcon, DevicesIcon, RefreshIcon, ShieldIcon, XCircleIcon } from "../components/Icons";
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

type Device = {
  id: number;
  deviceUuid: string;
  label: string;
  lastSeenAt: string;
  revoked: boolean;
};

export function DevicesPage() {
  const [rows, setRows] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);
  const [revokingId, setRevokingId] = useState<number | null>(null);

  const currentDeviceUuid = localStorage.getItem("ss_device");

  const load = useCallback(async () => {
    setErr(null);
    try {
      setRows(await api<Device[]>("/api/devices"));
    } catch (e) {
      setRows([]);
      setErr(e instanceof Error ? e.message : "Failed to load registered devices");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function revokeDevice(id: number) {
    setErr(null);
    setRevokingId(id);
    try {
      await api(`/api/devices/${id}`, { method: "DELETE" });
      setConfirmRevokeId(null);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to revoke device");
    } finally {
      setRevokingId(null);
    }
  }

  const activeCount = rows.filter((d) => !d.revoked).length;
  const revokedCount = rows.filter((d) => d.revoked).length;

  return (
    <>
      <PageHeader
        eyebrow="Access & Trust"
        title="Registered Devices"
        subtitle="Manage browsers and devices registered to your account. Each device carries an independent UUID used for conflict attribution and sync tracking."
        actions={
          <button type="button" className="ghost" onClick={load}>
            <RefreshIcon size={15} /> Refresh
          </button>
        }
      />

      {err && <ErrorBanner message={err} onRetry={load} />}

      <div className="stats-grid">
        <StatCard
          label="Registered devices"
          value={rows.length}
          helper="Known to your account"
          icon={<DevicesIcon size={15} />}
          tone="accent"
        />
        <StatCard
          label="Active devices"
          value={activeCount}
          helper="Permitted to sync & refresh"
          icon={<CheckCircleIcon size={15} />}
          tone="ok"
        />
        <StatCard
          label="Revoked devices"
          value={revokedCount}
          helper="Blocked on next refresh/sync"
          icon={<XCircleIcon size={15} />}
          tone={revokedCount > 0 ? "warn" : "neutral"}
        />
      </div>

      {loading ? (
        <SkeletonCards count={2} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<DevicesIcon size={20} />}
          title="No registered devices"
          description={
            err
              ? "Unable to fetch devices from the server."
              : "Devices are registered automatically when you sign in or synchronize."
          }
        />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Device</th>
                <th>Device ID</th>
                <th>Last Activity</th>
                <th>Status</th>
                <th>Management</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const isCurrent = Boolean(currentDeviceUuid && d.deviceUuid === currentDeviceUuid);
                return (
                  <tr key={d.id}>
                    <td>
                      <div className="row" style={{ gap: "0.5rem" }}>
                        <DevicesIcon size={15} />
                        <strong style={{ color: "var(--text)" }}>{d.label || "Browser device"}</strong>
                        {isCurrent && <Badge tone="accent">Current device</Badge>}
                      </div>
                    </td>
                    <td className="mono">{d.deviceUuid}</td>
                    <td>
                      <div>{formatRelativeTime(d.lastSeenAt)}</div>
                      <div className="muted" style={{ fontSize: "0.75rem" }}>
                        {formatTimestamp(d.lastSeenAt)}
                      </div>
                    </td>
                    <td>
                      <Badge tone={d.revoked ? "bad" : "ok"} dot>
                        {d.revoked ? "Revoked" : "Active"}
                      </Badge>
                    </td>
                    <td>
                      {d.revoked ? (
                        <span className="muted">Access revoked</span>
                      ) : confirmRevokeId === d.id ? (
                        <div className="row">
                          <button
                            type="button"
                            className="danger sm"
                            disabled={revokingId === d.id}
                            onClick={() => revokeDevice(d.id)}
                          >
                            {revokingId === d.id ? "Revoking…" : "Confirm revoke"}
                          </button>
                          <button type="button" className="ghost sm" onClick={() => setConfirmRevokeId(null)}>
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="danger-ghost sm"
                          onClick={() => setConfirmRevokeId(d.id)}
                        >
                          <ShieldIcon size={13} /> Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
