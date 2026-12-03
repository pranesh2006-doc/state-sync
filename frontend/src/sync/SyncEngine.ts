import { api, ApiError } from "../api/client";
import { computeRecoveryStatus, overlay, type StateSyncDB } from "../store/db";
import type { DocumentState, OutboxOp, UiState } from "../types";

export type SyncResponse = {
  results: {
    operationId: string;
    status: string;
    outcome?: string;
    appliedVersion?: number;
    conflictId?: string;
    rejectCode?: string;
    resubmittable?: boolean;
    message?: string;
    state?: DocumentState;
  }[];
  uiResults: { sessionId: string; uiSeq: number }[];
  sessions: {
    id: string;
    stateVersion: number;
    state: DocumentState;
    uiState: UiState;
    uiSeq: number;
    integrityWarning?: boolean;
  }[];
};

export class SyncEngine {
  private timer: number | null = null;
  private leader = false;
  private stopped = false;
  private releaseLock: (() => void) | null = null;
  private bc: BroadcastChannel | null = null;
  paused = false;
  protocolOutdated = false;
  stallCount = 0;
  lastError: string | null = null;
  onChange: (() => void) | null = null;
  onAuthRequired: (() => Promise<boolean>) | null = null;

  constructor(
    private db: StateSyncDB,
    private deviceId: string,
    private options?: { forceLeader?: boolean }
  ) {
    if (typeof BroadcastChannel !== "undefined") {
      this.bc = new BroadcastChannel("statesync-sync");
      this.bc.onmessage = () => {
        this.onChange?.();
      };
    }
  }

  async start() {
    this.stopped = false;
    await this.elect();
    window.addEventListener("online", this.onOnline);
    this.kick();
  }

  stop() {
    this.stopped = true;
    if (this.timer) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    window.removeEventListener("online", this.onOnline);
    this.releaseLock?.();
    this.releaseLock = null;
    if (!navigator.locks && this.leader) {
      localStorage.removeItem("ss_lease");
    }
    this.leader = false;
    this.bc?.close();
    this.bc = null;
  }

  private onOnline = () => {
    this.kick();
  };

  kick() {
    if (this.stopped) return;
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.tick(), 50);
  }

  private async elect() {
    if (this.options?.forceLeader) {
      this.leader = true;
      return;
    }
    if (typeof navigator !== "undefined" && navigator.locks) {
      navigator.locks.request("statesync-sync-leader", async () => {
        if (this.stopped) return;
        this.leader = true;
        this.kick();
        await new Promise<void>((resolve) => {
          this.releaseLock = resolve;
        });
      });
    } else {
      const key = "ss_lease";
      const now = Date.now();
      const lease = Number(localStorage.getItem(key) || "0");
      if (now - lease > 4000) {
        localStorage.setItem(key, String(now));
        this.leader = true;
      }
    }
  }

  async tick() {
    if (this.stopped || this.paused || !this.leader) return;
    if (!this.options?.forceLeader && typeof navigator !== "undefined" && !navigator.locks) {
      localStorage.setItem("ss_lease", String(Date.now()));
    }
    if (!navigator.onLine) {
      this.schedule(4000);
      return;
    }
    try {
      await this.flush();
      this.stallCount = 0;
      this.lastError = null;
      this.bc?.postMessage({ type: "sync_updated" });
    } catch (e) {
      this.stallCount += 1;
      this.lastError = e instanceof Error ? e.message : "sync failed";
      if (this.paused) {
        this.onChange?.();
        return;
      }
      let delay = Math.min(30_000, 500 * 2 ** Math.min(8, this.stallCount));
      if (e instanceof ApiError && e.status === 429 && e.retryAfterSeconds) {
        delay = Math.max(1000, e.retryAfterSeconds * 1000);
      }
      this.schedule(delay);
      this.onChange?.();
      return;
    }
    this.schedule(2500);
    this.onChange?.();
  }

  private schedule(ms: number) {
    if (this.stopped) return;
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.tick(), ms);
  }

  async flush() {
    const due = await this.db.outbox
      .filter((o) => ["pending", "created"].includes(o.state) && o.nextAttemptAt <= Date.now())
      .toArray();
    due.sort((a, b) => a.createdAt - b.createdAt);
    const sessions = await this.db.sessions.toArray();
    const known: Record<string, number> = {};
    for (const s of sessions) known[s.id] = s.serverVersion;
    const operations = due.map(toWire);
    const body = { deviceId: this.deviceId, operations, known };
    if (due.length) {
      for (const op of due) {
        op.state = "in_flight";
        op.attempts += 1;
        await this.db.outbox.put(op);
      }
    }
    let resp: SyncResponse;
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      resp = await api<SyncResponse>("/api/sync", { method: "POST", body: JSON.stringify(body) }, this.deviceId);
    } catch (e) {
      for (const op of due) {
        op.state = "pending";
        op.nextAttemptAt =
          e instanceof ApiError && e.status === 429 && e.retryAfterSeconds
            ? Date.now() + e.retryAfterSeconds * 1000
            : Date.now() + 1000;
        await this.db.outbox.put(op);
      }
      if (e instanceof ApiError && e.status === 401) {
        const refreshed = this.onAuthRequired ? await this.onAuthRequired() : false;
        if (refreshed) {
          for (const op of due) {
            op.nextAttemptAt = Date.now();
            await this.db.outbox.put(op);
          }
          resp = await api<SyncResponse>("/api/sync", { method: "POST", body: JSON.stringify(body) }, this.deviceId);
        } else {
          this.paused = true;
          throw e;
        }
      } else if (e instanceof ApiError && e.status === 426) {
        this.paused = true;
        this.protocolOutdated = true;
        throw e;
      } else {
        throw e;
      }
    }
    const rtt = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
    await this.db.metrics.add({ ts: Date.now(), type: "sync_rtt_ms", value: rtt });
    await this.db.metrics.add({ ts: Date.now(), type: "queue_size", value: due.length });

    const byId = new Map((resp.results ?? []).map((r) => [r.operationId, r]));
    for (const op of due) {
      if (op.kind === "UI") {
        op.state = "acked";
        await this.db.outbox.delete(op.operationId);
        continue;
      }
      const result = byId.get(op.operationId);
      if (!result) {
        op.state = "pending";
        await this.db.outbox.put(op);
        continue;
      }
      await this.applyResult(op, result);
    }
    for (const s of resp.sessions ?? []) {
      await this.adoptSession(s);
    }
  }

  private async applyResult(op: OutboxOp, result: SyncResponse["results"][0]) {
    const status = result.status === "DUPLICATE" ? result.outcome ?? result.status : result.status;
    const log = await this.db.op_log.get(op.operationId);
    const push = async (st: string, detail?: string) => {
      if (log) {
        log.history.push({ status: st, at: Date.now(), detail });
        await this.db.op_log.put(log);
      }
    };
    switch (status) {
      case "APPLIED":
      case "MERGED":
        op.state = "acked";
        await this.db.outbox.delete(op.operationId);
        await this.db.op_log.put({
          operationId: op.operationId,
          sessionId: op.sessionId,
          kind: op.kind,
          history: [...(log?.history ?? []), { status: "acked", at: Date.now(), detail: result.status }],
          createdAt: log?.createdAt ?? op.createdAt,
        });
        if (status === "MERGED") {
          await this.db.metrics.add({ ts: Date.now(), type: "auto_merge", value: 1 });
        }
        break;
      case "CONFLICT":
        op.state = "conflict";
        op.conflictId = result.conflictId;
        await this.db.outbox.put(op);
        await push("conflict", result.conflictId);
        await this.db.metrics.add({ ts: Date.now(), type: "conflict", value: 1 });
        break;
      case "REJECTED":
        op.state = "rejected";
        op.rejectCode = result.rejectCode;
        op.lastError = result.message;
        await this.db.outbox.put(op);
        await push("rejected", result.rejectCode);
        break;
      default:
        op.state = "pending";
        await this.db.outbox.put(op);
    }
  }

  private async adoptSession(s: SyncResponse["sessions"][0]) {
    const pending = await this.db.outbox.where("sessionId").equals(s.id).toArray();
    const active = pending.filter((o) =>
      ["pending", "created", "in_flight", "rejected", "conflict"].includes(o.state)
    );
    const existing = await this.db.sessions.get(s.id);
    const localState = overlay(s.state, active);
    const row = {
      id: s.id,
      name: existing?.name ?? "Session",
      status: existing?.status ?? ("ACTIVE" as const),
      serverVersion: s.stateVersion,
      serverState: s.state,
      localState,
      uiState: existing && active.length ? existing.uiState : s.uiState ?? existing?.uiState ?? { activeStep: 0, activeTab: "details" as const, filters: { status: "open" } },
      lastCloudSyncAt: new Date().toISOString(),
      recoveryStatus: computeRecoveryStatus(active),
    };
    await this.db.sessions.put(row);
  }
}

function toWire(op: OutboxOp) {
  if (op.kind === "UI") {
    const payload = op.payload as { ui: Record<string, unknown> };
    return { kind: "UI", sessionId: op.sessionId, ui: payload.ui };
  }
  return {
    operationId: op.operationId,
    kind: op.kind,
    sessionId: op.sessionId,
    baseVersion: op.baseVersion,
    clientTimestamp: new Date(op.createdAt).toISOString(),
    payload: op.payload,
    supersedes: op.supersedes ?? null,
  };
}
