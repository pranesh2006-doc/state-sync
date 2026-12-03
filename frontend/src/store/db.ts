import Dexie, { type Table } from "dexie";
import type { DocumentState, Identity, LocalSession, MetricRow, OpLogEntry, OutboxOp } from "../types";

export class StateSyncDB extends Dexie {
  sessions!: Table<LocalSession, string>;
  outbox!: Table<OutboxOp, string>;
  op_log!: Table<OpLogEntry, string>;
  meta!: Table<{ key: string; value: unknown }, string>;
  metrics!: Table<MetricRow, number>;

  constructor(userId: number) {
    super(`statesync-${userId}`);
    this.version(1).stores({
      sessions: "id, recoveryStatus, lastCloudSyncAt",
      outbox: "operationId, sessionId, state, nextAttemptAt, kind",
      op_log: "operationId, sessionId, createdAt",
      meta: "key",
      metrics: "++id, ts, type",
    });
  }
}

const dbs = new Map<number, StateSyncDB>();

export function dbFor(userId: number): StateSyncDB {
  let db = dbs.get(userId);
  if (!db) {
    db = new StateSyncDB(userId);
    dbs.set(userId, db);
  }
  return db;
}

export async function getIdentity(db: StateSyncDB): Promise<Identity | undefined> {
  const row = await db.meta.get("identity");
  return row?.value as Identity | undefined;
}

export async function setIdentity(db: StateSyncDB, identity: Identity) {
  await db.meta.put({ key: "identity", value: identity });
}

export async function getDeviceId(db: StateSyncDB): Promise<string> {
  const row = await db.meta.get("deviceId");
  if (row?.value) return row.value as string;
  const id = crypto.randomUUID();
  await db.meta.put({ key: "deviceId", value: id });
  return id;
}

export function overlay(server: Record<string, unknown>, ops: OutboxOp[]): DocumentState {
  const fields = { ...(server as { fields?: Record<string, unknown> }).fields } as DocumentState["fields"];
  const pending = ops
    .filter(
      (o) =>
        o.kind === "EDIT" &&
        ["created", "pending", "in_flight", "rejected", "conflict"].includes(o.state)
    )
    .sort((a, b) => a.createdAt - b.createdAt);
  for (const op of pending) {
    const payload = op.payload as { set?: DocumentState["fields"]; unset?: string[] };
    Object.assign(fields, payload.set ?? {});
    for (const k of payload.unset ?? []) delete fields[k];
  }
  return { schemaVersion: 1, fields };
}

export function computeRecoveryStatus(ops: OutboxOp[]): LocalSession["recoveryStatus"] {
  if (ops.some((o) => o.state === "conflict" || o.state === "rejected")) {
    return "NEEDS_ATTENTION";
  }
  if (ops.some((o) => ["created", "pending", "in_flight"].includes(o.state))) {
    return "PENDING";
  }
  return "OK";
}

export async function activeOutboxCount(db: StateSyncDB): Promise<number> {
  return db.outbox
    .filter((o) => ["created", "pending", "in_flight", "conflict", "rejected"].includes(o.state))
    .count();
}
