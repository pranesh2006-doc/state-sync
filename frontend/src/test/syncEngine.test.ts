import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StateSyncDB } from "../store/db";
import { enqueueEdit } from "../sync/outbox";
import { SyncEngine } from "../sync/SyncEngine";

let dbId = 2000;

async function setupDb() {
  const db = new StateSyncDB(dbId++);
  await db.sessions.put({
    id: "s1",
    name: "Grant",
    status: "ACTIVE",
    serverVersion: 1,
    serverState: { schemaVersion: 1, fields: { a: "1" } },
    localState: { schemaVersion: 1, fields: { a: "1" } },
    uiState: { activeStep: 0, activeTab: "details", filters: { status: "open" } },
    lastCloudSyncAt: null,
    recoveryStatus: "OK",
  });
  return db;
}

describe("SyncEngine state transitions & error handling", () => {
  let db: StateSyncDB;
  let engine: SyncEngine;

  beforeEach(async () => {
    db = await setupDb();
    engine = new SyncEngine(db, "dev-1", { forceLeader: true });
  });

  afterEach(() => {
    engine.stop();
    vi.restoreAllMocks();
  });

  it("T-LC-1: handles APPLIED, MERGED (N3 state adoption), CONFLICT, REJECTED, and omitted result", async () => {
    const opApplied = await enqueueEdit(db, "s1", 1, { b: "2" });
    opApplied.state = "pending";
    opApplied.attempts = 1;
    await db.outbox.put(opApplied);

    const opMerged = await enqueueEdit(db, "s1", 1, { c: "3" });
    opMerged.attempts = 1;
    await db.outbox.put(opMerged);

    const opConflict = await enqueueEdit(db, "s1", 1, { d: "4" });
    opConflict.attempts = 1;
    await db.outbox.put(opConflict);

    const opRejected = await enqueueEdit(db, "s1", 1, { password: "bad" });
    opRejected.attempts = 1;
    await db.outbox.put(opRejected);

    const opOmitted = await enqueueEdit(db, "s1", 1, { e: "5" });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            { operationId: opApplied.operationId, status: "APPLIED", appliedVersion: 2 },
            { operationId: opMerged.operationId, status: "MERGED", appliedVersion: 3 },
            { operationId: opConflict.operationId, status: "CONFLICT", conflictId: "cf-99" },
            {
              operationId: opRejected.operationId,
              status: "REJECTED",
              rejectCode: "SENSITIVE_FIELD",
              resubmittable: false,
              message: "sensitive field key",
            },
          ],
          uiResults: [],
          sessions: [
            {
              id: "s1",
              stateVersion: 4,
              state: { schemaVersion: 1, fields: { a: "1", b: "2", c: "3", remote: "r" } },
              uiState: { activeStep: 0, activeTab: "details", filters: { status: "open" } },
              uiSeq: 0,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    await engine.flush();

    expect(await db.outbox.get(opApplied.operationId)).toBeUndefined();
    expect(await db.outbox.get(opMerged.operationId)).toBeUndefined();
    expect((await db.outbox.get(opConflict.operationId))?.state).toBe("conflict");
    expect((await db.outbox.get(opRejected.operationId))?.state).toBe("rejected");
    expect((await db.outbox.get(opOmitted.operationId))?.state).toBe("pending");

    expect((await db.op_log.get(opApplied.operationId))?.history.at(-1)?.status).toBe("acked");
    expect((await db.metrics.where("type").equals("auto_merge").count())).toBe(1);

    // N3: serverVersion jumps to 4 only with actual server state, and pending/conflict/rejected ops stay overlaid
    const session = await db.sessions.get("s1");
    expect(session?.serverVersion).toBe(4);
    expect(session?.localState.fields.remote).toBe("r");
    expect(session?.localState.fields.e).toBe("5");
    expect(session?.recoveryStatus).toBe("NEEDS_ATTENTION");
  });

  it("handles 426 CLIENT_OUTDATED by pausing sync without touching outbox", async () => {
    const op = await enqueueEdit(db, "s1", 1, { b: "2" });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("", { status: 426 }));

    await expect(engine.flush()).rejects.toThrow("Reload to update");
    expect(engine.paused).toBe(true);
    expect(engine.protocolOutdated).toBe(true);
    expect((await db.outbox.get(op.operationId))?.state).toBe("pending");
  });

  it("handles 401 by refreshing once and retrying with same operationId", async () => {
    const op = await enqueueEdit(db, "s1", 1, { b: "2" });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "UNAUTHORIZED", message: "expired" }), { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [{ operationId: op.operationId, status: "APPLIED", appliedVersion: 2 }],
            uiResults: [],
            sessions: [],
          }),
          { status: 200 }
        )
      );
    engine.onAuthRequired = vi.fn().mockResolvedValue(true);

    await engine.flush();
    expect(engine.onAuthRequired).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await db.outbox.get(op.operationId)).toBeUndefined();
  });

  it("honours 429 Retry-After header", async () => {
    const op = await enqueueEdit(db, "s1", 1, { b: "2" });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "RATE_LIMIT", message: "slow down" }), {
        status: 429,
        headers: { "Retry-After": "15" },
      })
    );

    const before = Date.now();
    await expect(engine.flush()).rejects.toThrow("slow down");
    const updated = await db.outbox.get(op.operationId);
    expect(updated?.state).toBe("pending");
    expect((updated?.nextAttemptAt ?? 0) - before).toBeGreaterThanOrEqual(14_000);
  });
});
