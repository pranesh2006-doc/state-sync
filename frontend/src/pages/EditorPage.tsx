import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import { activeDb, engine } from "../App";
import { AlertTriangleIcon, CheckCircleIcon, HistoryIcon } from "../components/Icons";
import { Badge, ErrorBanner, PageHeader } from "../components/UiKit";
import { computeRecoveryStatus, overlay } from "../store/db";
import { discardRejected, enqueueEdit, enqueueUi, resubmitRejected } from "../sync/outbox";
import type { DocumentState, FieldValue, LocalSession, OutboxOp, UiState } from "../types";

const FIELDS = [
  { step: 0, tab: "details" as const, key: "applicant.fullName", label: "Full name" },
  { step: 0, tab: "details" as const, key: "applicant.email", label: "Email" },
  { step: 1, tab: "statement" as const, key: "statement.body", label: "Statement", long: true },
  { step: 2, tab: "review" as const, key: "review.notes", label: "Internal notes" },
];

export function EditorPage() {
  const { id } = useParams();
  const [session, setSession] = useState<LocalSession | null>(null);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [rejectedOps, setRejectedOps] = useState<OutboxOp[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [remoteUiHint, setRemoteUiHint] = useState<UiState | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [actionErr, setActionErr] = useState<string | null>(null);

  const debounce = useRef<number | null>(null);
  const pendingEdits = useRef<Record<string, FieldValue>>({});

  const load = useCallback(async () => {
    if (!id || !activeDb) return;
    const allOps = await activeDb.outbox.where("sessionId").equals(id).toArray();
    const activeOps = allOps.filter((o) =>
      ["created", "pending", "in_flight", "rejected", "conflict"].includes(o.state)
    );
    const locked = activeOps
      .filter((p) => p.state === "conflict")
      .flatMap((p) => Object.keys((p.payload as { set?: object }).set ?? {}));
    setConflicts(locked);
    setRejectedOps(activeOps.filter((p) => p.state === "rejected"));
    setPendingCount(activeOps.filter((p) => ["created", "pending", "in_flight"].includes(p.state)).length);

    try {
      const remote = await api<{
        id: string;
        name: string;
        status: "ACTIVE" | "ARCHIVED";
        stateVersion: number;
        state: DocumentState;
        uiState: UiState;
      }>(`/api/sessions/${id}`);
      const existing = await activeDb.sessions.get(id);
      const localState = overlay(remote.state, activeOps);
      const keepLocalUi = Boolean(existing && activeOps.length > 0);
      if (existing && remote.uiState && remote.uiState.activeStep !== existing.uiState.activeStep) {
        setRemoteUiHint(remote.uiState);
      } else {
        setRemoteUiHint(null);
      }
      const local: LocalSession = {
        id: remote.id,
        name: remote.name,
        status: remote.status,
        serverVersion: remote.stateVersion,
        serverState: remote.state,
        localState,
        uiState: keepLocalUi ? existing!.uiState : remote.uiState,
        lastCloudSyncAt: new Date().toISOString(),
        recoveryStatus: computeRecoveryStatus(activeOps),
      };
      await activeDb.sessions.put(local);
      setSession(local);
      setNameDraft(local.name);
    } catch {
      const local = await activeDb.sessions.get(id);
      if (local) {
        setSession(local);
        setNameDraft(local.name);
      }
    }
  }, [id]);

  useEffect(() => {
    load();
    const onSync = () => {
      if (Object.keys(pendingEdits.current).length === 0) {
        load();
      }
    };
    window.addEventListener("statesync:updated", onSync);
    return () => window.removeEventListener("statesync:updated", onSync);
  }, [load]);

  const flushPendingEdits = useCallback(async () => {
    const batch = pendingEdits.current;
    const keys = Object.keys(batch);
    if (keys.length === 0 || !activeDb || !id) return;
    if (debounce.current) {
      window.clearTimeout(debounce.current);
      debounce.current = null;
    }
    pendingEdits.current = {};
    const t0 = performance.now();
    const cur = await activeDb.sessions.get(id);
    await enqueueEdit(activeDb, id, cur?.serverVersion ?? 0, batch);
    await activeDb.metrics.add({ ts: Date.now(), type: "local_save_ms", value: performance.now() - t0 });
    setSaving("saved");
    engine?.kick();
  }, [id]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        void flushPendingEdits();
      }
    };
    const onHide = () => {
      void flushPendingEdits();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onHide);
      void flushPendingEdits();
    };
  }, [flushPendingEdits]);

  function setField(key: string, value: FieldValue) {
    if (!session || !activeDb || !id) return;
    if (conflicts.includes(key)) return;
    const next = {
      ...session,
      localState: { ...session.localState, fields: { ...session.localState.fields, [key]: value } },
    };
    setSession(next);
    setSaving("saving");
    pendingEdits.current[key] = value;
    if (debounce.current) window.clearTimeout(debounce.current);
    debounce.current = window.setTimeout(() => {
      void flushPendingEdits();
    }, 300);
  }

  async function setStep(step: number, tab: UiState["activeTab"]) {
    if (!session || !activeDb || !id) return;
    const ui = { ...session.uiState, activeStep: step, activeTab: tab };
    const updated = { ...session, uiState: ui };
    setSession(updated);
    setRemoteUiHint(null);
    await activeDb.sessions.put(updated);
    await enqueueUi(activeDb, id, { activeStep: step, activeTab: tab });
    engine?.kick();
  }

  async function handleResubmit(op: OutboxOp, reopenFirst = false) {
    if (!activeDb || !session || !id) return;
    setActionErr(null);
    try {
      if (reopenFirst && session.status === "ARCHIVED") {
        await api(`/api/sessions/${id}`, { method: "PATCH", body: JSON.stringify({ status: "ACTIVE" }) });
      }
      const payload = op.payload as { set?: Record<string, FieldValue>; unset?: string[] };
      const refreshedSet: Record<string, FieldValue> = {};
      for (const k of Object.keys(payload.set ?? {})) {
        refreshedSet[k] = session.localState.fields[k] ?? payload.set![k];
      }
      await resubmitRejected(activeDb, op, { set: refreshedSet, unset: payload.unset ?? [] }, session.serverVersion);
      engine?.kick();
      await load();
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Resubmit failed");
    }
  }

  async function handleDiscard(op: OutboxOp) {
    if (!activeDb) return;
    setActionErr(null);
    await discardRejected(activeDb, op);
    await load();
  }

  async function saveName() {
    if (!id) return;
    setActionErr(null);
    try {
      await api(`/api/sessions/${id}`, { method: "PATCH", body: JSON.stringify({ name: nameDraft }) });
      setRenaming(false);
      await load();
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Rename failed");
    }
  }

  async function toggleStatus() {
    if (!id || !session) return;
    setActionErr(null);
    try {
      const next = session.status === "ACTIVE" ? "ARCHIVED" : "ACTIVE";
      await api(`/api/sessions/${id}`, { method: "PATCH", body: JSON.stringify({ status: next }) });
      await load();
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Status update failed");
    }
  }

  if (!session) {
    return (
      <div className="card">
        <div className="skeleton" style={{ height: 24, width: "40%", marginBottom: 12 }} />
        <div className="skeleton" style={{ height: 140, width: "100%" }} />
      </div>
    );
  }

  const step = session.uiState.activeStep;
  const visible = FIELDS.filter((f) => f.step === step);

  return (
    <>
      <PageHeader
        eyebrow="Workflow Editor"
        title={session.name}
        subtitle={`Session ${session.id.slice(0, 8)}… · Cloud v${session.serverVersion}`}
        badge={
          <div className="row">
            <Badge tone={session.status === "ACTIVE" ? "ok" : "neutral"} dot>
              {session.status}
            </Badge>
            {pendingCount > 0 && <Badge tone="accent">{pendingCount} pending</Badge>}
            {saving === "saving" && <Badge tone="warn">Saving locally…</Badge>}
            {saving === "saved" && (
              <Badge tone="ok">
                <CheckCircleIcon size={12} /> Saved on device
              </Badge>
            )}
          </div>
        }
        actions={
          <>
            <button type="button" className="ghost sm" onClick={() => setRenaming(!renaming)}>
              Rename
            </button>
            <button type="button" className="ghost sm" onClick={toggleStatus}>
              {session.status === "ACTIVE" ? "Archive" : "Reopen"}
            </button>
            <Link to={`/sessions/${id}/history`} className="btn ghost sm">
              <HistoryIcon size={14} /> History
            </Link>
          </>
        }
      />

      {renaming && (
        <div className="card row">
          <label>
            Rename session
            <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} />
          </label>
          <button type="button" onClick={saveName} style={{ marginTop: "1.25rem" }}>
            Save
          </button>
          <button type="button" className="ghost" onClick={() => setRenaming(false)} style={{ marginTop: "1.25rem" }}>
            Cancel
          </button>
        </div>
      )}

      {actionErr && <ErrorBanner message={actionErr} />}

      {conflicts.length > 0 && (
        <div className="banner" role="alert">
          <div className="banner-content">
            <AlertTriangleIcon size={17} />
            <span>Open conflict on: {conflicts.join(", ")}. Conflicting fields are locked until resolved.</span>
          </div>
          <Link to="/conflicts" className="btn sm">
            Resolve conflicts
          </Link>
        </div>
      )}

      {rejectedOps.length > 0 && (
        <div className="banner bad" role="alert" style={{ display: "block" }}>
          <strong>{rejectedOps.length} operation(s) rejected by server (not saved to cloud):</strong>
          {rejectedOps.map((op) => (
            <div key={op.operationId} className="between" style={{ marginTop: "0.6rem" }}>
              <span>
                <span className="mono">{op.rejectCode}</span>: {op.lastError ?? "Validation failed"}
              </span>
              <div className="row">
                {op.rejectCode === "SESSION_ARCHIVED" && session.status === "ARCHIVED" ? (
                  <button type="button" className="sm" onClick={() => handleResubmit(op, true)}>
                    Reopen & Resubmit (new ID)
                  </button>
                ) : (
                  <button type="button" className="sm" onClick={() => handleResubmit(op, false)}>
                    Fix & Resubmit (new ID)
                  </button>
                )}
                <button type="button" className="ghost sm" onClick={() => handleDiscard(op)}>
                  Discard
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {remoteUiHint && (
        <div className="banner info" role="status">
          <div className="banner-content">
            <span>
              Resume at step {remoteUiHint.activeStep + 1} (last seen on another device; remote UI is never forced mid-edit).
            </span>
          </div>
          <button
            type="button"
            className="ghost sm"
            onClick={() => setStep(remoteUiHint.activeStep, remoteUiHint.activeTab)}
          >
            Jump to step {remoteUiHint.activeStep + 1}
          </button>
        </div>
      )}

      <div className="steps" role="tablist" aria-label="Workflow steps">
        <button type="button" role="tab" aria-selected={step === 0} className={step === 0 ? "on" : ""} onClick={() => setStep(0, "details")}>
          1 · Details
        </button>
        <button type="button" role="tab" aria-selected={step === 1} className={step === 1 ? "on" : ""} onClick={() => setStep(1, "statement")}>
          2 · Statement
        </button>
        <button type="button" role="tab" aria-selected={step === 2} className={step === 2 ? "on" : ""} onClick={() => setStep(2, "review")}>
          3 · Review
        </button>
      </div>

      <div className="card">
        {visible.map((f) => {
          const val = session.localState.fields[f.key] ?? "";
          const locked = conflicts.includes(f.key);
          const rej = rejectedOps.find((op) => {
            const set = (op.payload as { set?: Record<string, unknown> })?.set;
            return set && Object.prototype.hasOwnProperty.call(set, f.key);
          });
          return (
            <label key={f.key} style={{ marginBottom: "1rem" }}>
              <span className="row">
                <span>{f.label}</span>
                {locked && <Badge tone="warn">locked — conflict</Badge>}
                {rej && <Badge tone="bad">not saved to cloud: {rej.rejectCode}</Badge>}
              </span>
              {f.long ? (
                <textarea
                  disabled={locked}
                  rows={8}
                  value={String(val)}
                  onChange={(e) => setField(f.key, e.target.value)}
                />
              ) : (
                <input disabled={locked} value={String(val)} onChange={(e) => setField(f.key, e.target.value)} />
              )}
            </label>
          );
        })}
      </div>
    </>
  );
}
