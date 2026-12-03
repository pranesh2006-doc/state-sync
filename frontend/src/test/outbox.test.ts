import { beforeEach, describe, expect, it } from "vitest";
import { StateSyncDB } from "../store/db";
import {
  applyResolutionLocally,
  discardRejected,
  enqueueEdit,
  enqueueUi,
  recoverInFlight,
  resubmitRejected,
} from "../sync/outbox";

let dbCounter = 1000;

async function freshDb() {
  const db = new StateSyncDB(dbCounter++);
  await db.sessions.put({
    id: "s1",
    name: "Grant",
    status: "ACTIVE",
    serverVersion: 1,
    serverState: { schemaVersion: 1, fields: { "applicant.fullName": "Initial" } },
    localState: { schemaVersion: 1, fields: { "applicant.fullName": "Initial" } },
    uiState: { activeStep: 0, activeTab: "details", filters: { status: "open" } },
    lastCloudSyncAt: null,
    recoveryStatus: "OK",
  });
  return db;
}

describe("Outbox lifecycle & invariants", () => {
  let db: StateSyncDB;

  beforeEach(async () => {
    db = await freshDb();
  });

  it("T-LC-4: coalesces unattempted pending edits and preserves sent-op immutability once attempted", async () => {
    const op1 = await enqueueEdit(db, "s1", 1, { "applicant.fullName": "Asha" });
    const op2 = await enqueueEdit(db, "s1", 1, { "applicant.email": "asha@example.com" });
    expect(op2.operationId).toBe(op1.operationId);

    const sessionAfterCoalesce = await db.sessions.get("s1");
    expect(sessionAfterCoalesce?.localState.fields["applicant.fullName"]).toBe("Asha");
    expect(sessionAfterCoalesce?.localState.fields["applicant.email"]).toBe("asha@example.com");

    // Simulate op1 having been attempted (in_flight or attempts > 0)
    op2.state = "in_flight";
    op2.attempts = 1;
    await db.outbox.put(op2);

    const op3 = await enqueueEdit(db, "s1", 1, { "applicant.fullName": "Asha Rao" });
    expect(op3.operationId).not.toBe(op1.operationId);
    expect((await db.outbox.toArray()).length).toBe(2);
  });

  it("T-LC-2: crash recovery resets in_flight ops to pending with same operationId", async () => {
    const op = await enqueueEdit(db, "s1", 1, { "applicant.fullName": "CrashTest" });
    op.state = "in_flight";
    op.attempts = 1;
    await db.outbox.put(op);

    await recoverInFlight(db);
    const recovered = await db.outbox.get(op.operationId);
    expect(recovered?.state).toBe("pending");
    expect(recovered?.operationId).toBe(op.operationId);

    const log = await db.op_log.get(op.operationId);
    expect(log?.history.some((h) => h.detail === "crash recovery")).toBe(true);
  });

  it("T-LC-3: no-deletion invariant for EDIT ops and UI coalesce metric counting", async () => {
    const op1 = await enqueueEdit(db, "s1", 1, { "applicant.fullName": "One" });
    op1.state = "rejected";
    op1.rejectCode = "VALIDATION_FAILED";
    await db.outbox.put(op1);

    const op2 = await resubmitRejected(db, op1, { set: { "applicant.fullName": "Two" }, unset: [] });
    expect(op2.operationId).not.toBe(op1.operationId);
    expect(op2.supersedes).toBe(op1.operationId);

    const oldInBox = await db.outbox.get(op1.operationId);
    expect(oldInBox?.state).toBe("superseded");

    await discardRejected(db, op2);
    expect((await db.outbox.get(op2.operationId))?.state).toBe("discarded");
    const sessionAfterDiscard = await db.sessions.get("s1");
    expect(sessionAfterDiscard?.localState.fields["applicant.fullName"]).toBe("Initial");

    // Both op1 and op2 remain in op_log
    expect(await db.op_log.get(op1.operationId)).toBeTruthy();
    expect(await db.op_log.get(op2.operationId)).toBeTruthy();

    // UI ops may coalesce and are counted in metrics
    await enqueueUi(db, "s1", { activeStep: 1 });
    await enqueueUi(db, "s1", { activeStep: 2 });
    const uiMetrics = await db.metrics.where("type").equals("ui_coalesce").count();
    expect(uiMetrics).toBe(1);
  });

  it("applyResolutionLocally clears conflict op and updates session state", async () => {
    const op = await enqueueEdit(db, "s1", 1, { "applicant.fullName": "Mine" });
    op.state = "conflict";
    op.conflictId = "cf-1";
    await db.outbox.put(op);

    await applyResolutionLocally(
      db,
      "s1",
      "cf-1",
      3,
      { schemaVersion: 1, fields: { "applicant.fullName": "Resolved" } },
      "res-op-1"
    );

    expect((await db.outbox.get(op.operationId))?.state).toBe("resolved");
    const session = await db.sessions.get("s1");
    expect(session?.serverVersion).toBe(3);
    expect(session?.localState.fields["applicant.fullName"]).toBe("Resolved");
    expect(session?.recoveryStatus).toBe("OK");
  });
});
