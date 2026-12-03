import { canonicalize, sha256Hex } from "../canonical";
import { computeRecoveryStatus, overlay, type StateSyncDB } from "../store/db";
import type { DocumentState, FieldValue, OpKind, OutboxOp } from "../types";

export async function enqueueEdit(
  db: StateSyncDB,
  sessionId: string,
  baseVersion: number,
  set: Record<string, FieldValue>,
  unset: string[] = []
) {
  const coalescible = await db.outbox
    .where("sessionId")
    .equals(sessionId)
    .filter((o) => o.kind === "EDIT" && o.state === "pending" && o.attempts === 0)
    .first();

  if (coalescible) {
    const payload = coalescible.payload as { set: Record<string, FieldValue>; unset: string[] };
    const nextSet = { ...(payload.set ?? {}), ...set };
    let nextUnset = [...new Set([...(payload.unset ?? []), ...unset])];
    for (const k of Object.keys(set)) {
      nextUnset = nextUnset.filter((u) => u !== k);
    }
    const nextPayload = { set: nextSet, unset: nextUnset };
    coalescible.payload = nextPayload;
    coalescible.payloadHash = await sha256Hex(canonicalize(nextPayload));
    await db.transaction("rw", db.outbox, db.sessions, async () => {
      await db.outbox.put(coalescible);
      const session = await db.sessions.get(sessionId);
      if (session) {
        const allOps = await db.outbox.where("sessionId").equals(sessionId).toArray();
        session.localState = overlay(session.serverState, allOps);
        session.recoveryStatus = computeRecoveryStatus(allOps);
        await db.sessions.put(session);
      }
    });
    return coalescible;
  }

  const payload = { set, unset };
  const payloadHash = await sha256Hex(canonicalize(payload));
  let createdOp!: OutboxOp;

  await db.transaction("rw", db.outbox, db.op_log, db.sessions, async () => {
    const session = await db.sessions.get(sessionId);
    const opBase = session ? session.serverVersion : baseVersion;
    const op: OutboxOp = {
      operationId: crypto.randomUUID(),
      sessionId,
      kind: "EDIT",
      state: "pending",
      attempts: 0,
      nextAttemptAt: Date.now(),
      baseVersion: opBase,
      payload,
      payloadHash,
      createdAt: Date.now(),
    };
    createdOp = op;
    await db.outbox.add(op);
    await db.op_log.add({
      operationId: op.operationId,
      sessionId,
      kind: "EDIT",
      history: [{ status: "pending", at: op.createdAt }],
      createdAt: op.createdAt,
    });
    if (session) {
      const allOps = await db.outbox.where("sessionId").equals(sessionId).toArray();
      session.localState = overlay(session.serverState, allOps);
      session.recoveryStatus = computeRecoveryStatus(allOps);
      await db.sessions.put(session);
    }
  });
  return createdOp;
}

export async function enqueueUi(db: StateSyncDB, sessionId: string, ui: Record<string, unknown>) {
  const existing = await db.outbox
    .where("sessionId")
    .equals(sessionId)
    .filter((o) => o.kind === "UI" && o.state === "pending" && o.attempts === 0)
    .toArray();
  const payloadHash = await sha256Hex(canonicalize({ ui }));
  await db.transaction("rw", db.outbox, db.metrics, async () => {
    for (const old of existing) {
      await db.outbox.delete(old.operationId);
      await db.metrics.add({ ts: Date.now(), type: "ui_coalesce", value: 1 });
    }
    const op: OutboxOp = {
      operationId: crypto.randomUUID(),
      sessionId,
      kind: "UI",
      state: "pending",
      attempts: 0,
      nextAttemptAt: Date.now(),
      baseVersion: 0,
      payload: { ui },
      payloadHash,
      createdAt: Date.now(),
    };
    await db.outbox.add(op);
  });
}

export async function recoverInFlight(db: StateSyncDB) {
  const inflight = await db.outbox.where("state").equals("in_flight").toArray();
  for (const op of inflight) {
    op.state = "pending";
    op.nextAttemptAt = Date.now();
    await db.outbox.put(op);
    const log = await db.op_log.get(op.operationId);
    if (log) {
      log.history.push({ status: "pending", at: Date.now(), detail: "crash recovery" });
      await db.op_log.put(log);
    }
  }
}

export async function resubmitRejected(db: StateSyncDB, old: OutboxOp, payload: unknown, newBaseVersion?: number) {
  const payloadHash = await sha256Hex(canonicalize(payload));
  let created!: OutboxOp;
  await db.transaction("rw", db.outbox, db.op_log, db.sessions, async () => {
    const session = await db.sessions.get(old.sessionId);
    const op: OutboxOp = {
      operationId: crypto.randomUUID(),
      sessionId: old.sessionId,
      kind: old.kind,
      state: "pending",
      attempts: 0,
      nextAttemptAt: Date.now(),
      baseVersion: newBaseVersion ?? session?.serverVersion ?? old.baseVersion,
      payload,
      payloadHash,
      supersedes: old.operationId,
      createdAt: Date.now(),
    };
    created = op;
    old.state = "superseded";
    await db.outbox.put(old);
    const oldLog = await db.op_log.get(old.operationId);
    if (oldLog) {
      oldLog.history.push({ status: "superseded", at: Date.now(), detail: `replaced by ${op.operationId}` });
      await db.op_log.put(oldLog);
    }
    await db.outbox.add(op);
    await db.op_log.add({
      operationId: op.operationId,
      sessionId: op.sessionId,
      kind: op.kind as OpKind,
      history: [{ status: "pending", at: Date.now(), detail: `supersedes ${old.operationId}` }],
      createdAt: Date.now(),
    });
    if (session) {
      const allOps = await db.outbox.where("sessionId").equals(old.sessionId).toArray();
      session.localState = overlay(session.serverState, allOps);
      session.recoveryStatus = computeRecoveryStatus(allOps);
      await db.sessions.put(session);
    }
  });
  return created;
}

export async function discardRejected(db: StateSyncDB, old: OutboxOp) {
  await db.transaction("rw", db.outbox, db.op_log, db.sessions, async () => {
    old.state = "discarded";
    await db.outbox.put(old);
    const log = await db.op_log.get(old.operationId);
    if (log) {
      log.history.push({ status: "discarded", at: Date.now(), detail: "user discarded" });
      await db.op_log.put(log);
    }
    const session = await db.sessions.get(old.sessionId);
    if (session) {
      const allOps = await db.outbox.where("sessionId").equals(old.sessionId).toArray();
      session.localState = overlay(session.serverState, allOps);
      session.recoveryStatus = computeRecoveryStatus(allOps);
      await db.sessions.put(session);
    }
  });
}

export async function applyResolutionLocally(
  db: StateSyncDB,
  sessionId: string,
  conflictId: string,
  appliedVersion: number,
  state: DocumentState,
  resolutionOpId: string
) {
  await db.transaction("rw", db.outbox, db.op_log, db.sessions, async () => {
    const sessionOps = await db.outbox.where("sessionId").equals(sessionId).toArray();
    for (const op of sessionOps) {
      if (op.state === "conflict" && (op.conflictId === conflictId || !op.conflictId)) {
        op.state = "resolved";
        await db.outbox.put(op);
        const log = await db.op_log.get(op.operationId);
        if (log) {
          log.history.push({ status: "resolved", at: Date.now(), detail: `via ${resolutionOpId}` });
          await db.op_log.put(log);
        }
      }
    }
    await db.op_log.put({
      operationId: resolutionOpId,
      sessionId,
      kind: "RESOLUTION",
      history: [{ status: "acked", at: Date.now(), detail: `resolved conflict ${conflictId} at v${appliedVersion}` }],
      createdAt: Date.now(),
    });
    const session = await db.sessions.get(sessionId);
    const remaining = await db.outbox.where("sessionId").equals(sessionId).toArray();
    if (session) {
      session.serverVersion = appliedVersion;
      session.serverState = state;
      session.localState = overlay(state, remaining);
      session.lastCloudSyncAt = new Date().toISOString();
      session.recoveryStatus = computeRecoveryStatus(remaining);
      await db.sessions.put(session);
    }
  });
}
