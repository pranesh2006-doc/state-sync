import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { activeDb, engine, notifySyncChange } from "../App";
import { AlertTriangleIcon, CheckCircleIcon, HistoryIcon, RefreshIcon } from "../components/Icons";
import { Badge, EmptyState, ErrorBanner, formatTimestamp, PageHeader } from "../components/UiKit";
import { computeRecoveryStatus, overlay } from "../store/db";
import type { DocumentState } from "../types";

type Snap = { version: number; createdAt: string; reason: string; verified: boolean };

export function HistoryPage() {
  const { id } = useParams();
  const [rows, setRows] = useState<Snap[]>([]);
  const [latest, setLatest] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setErrMsg(null);
    try {
      const [snaps, lat] = await Promise.all([
        api<Snap[]>(`/api/sessions/${id}/snapshots`),
        api<Record<string, unknown>>(`/api/sessions/${id}/snapshots/latest`),
      ]);
      setRows(snaps);
      setLatest(lat);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Failed to load snapshot history");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function restore(version: number) {
    if (!id) return;
    setStatusMsg(null);
    setErrMsg(null);
    const expected = latest && typeof latest.version === "number" ? latest.version : rows[0]?.version ?? version;
    const operationId = crypto.randomUUID();
    try {
      const res = await api<{ appliedVersion: number; state: DocumentState }>(`/api/sessions/${id}/restore`, {
        method: "POST",
        body: JSON.stringify({
          operationId,
          version,
          expectedVersion: expected,
        }),
      });
      if (activeDb) {
        const cur = await activeDb.sessions.get(id);
        const remaining = await activeDb.outbox.where("sessionId").equals(id).toArray();
        if (cur) {
          cur.serverVersion = res.appliedVersion;
          cur.serverState = res.state;
          cur.localState = overlay(res.state, remaining);
          cur.lastCloudSyncAt = new Date().toISOString();
          cur.recoveryStatus = computeRecoveryStatus(remaining);
          await activeDb.sessions.put(cur);
        }
        await activeDb.op_log.put({
          operationId,
          sessionId: id,
          kind: "RESTORE",
          history: [{ status: "acked", at: Date.now(), detail: `restored v${version} -> v${res.appliedVersion}` }],
          createdAt: Date.now(),
        });
      }
      engine?.kick();
      notifySyncChange();
      setStatusMsg(`Restored snapshot v${version} as new version v${res.appliedVersion}.`);
      await load();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setErrMsg("Session version changed since this page loaded. Refreshed snapshots—please try again.");
        await load();
        return;
      }
      setErrMsg(e instanceof Error ? e.message : "Restore failed");
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Audit & Snapshots"
        title="Version History"
        subtitle="Immutable SHA-256 / HMAC verified document snapshots. Restoring creates a new version without rewriting history."
        actions={
          <>
            <Link to={`/sessions/${id}`} className="btn ghost sm">
              Back to editor
            </Link>
            <button type="button" className="ghost sm" onClick={load}>
              <RefreshIcon size={14} /> Refresh
            </button>
          </>
        }
      />

      {statusMsg && (
        <div className="banner ok" role="status">
          <div className="banner-content">
            <CheckCircleIcon size={16} />
            <span>{statusMsg}</span>
          </div>
        </div>
      )}
      {errMsg && <ErrorBanner message={errMsg} onRetry={load} />}
      {latest && (latest as { integrityWarning?: boolean }).integrityWarning && (
        <div className="banner" role="alert">
          <div className="banner-content">
            <AlertTriangleIcon size={16} />
            <span>Snapshot integrity warning: newest snapshot failed verification; serving latest valid snapshot.</span>
          </div>
        </div>
      )}

      {loading ? (
        <div className="card">
          <div className="skeleton" style={{ height: 180, width: "100%" }} />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<HistoryIcon size={20} />}
          title="No snapshots available"
          description="Snapshots are created automatically as session changes are acknowledged."
        />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Version</th>
                <th>Reason</th>
                <th>Recorded At</th>
                <th>Integrity</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.version}>
                  <td className="mono tabular">v{r.version}</td>
                  <td>
                    <Badge tone="accent">{r.reason}</Badge>
                  </td>
                  <td>{formatTimestamp(r.createdAt)}</td>
                  <td>
                    <Badge tone={r.verified ? "ok" : "bad"} dot>
                      {r.verified ? "Verified" : "Failed"}
                    </Badge>
                  </td>
                  <td>
                    <button type="button" className="ghost sm" onClick={() => restore(r.version)}>
                      Restore as new version
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
