import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, setAccessToken } from "../api/client";
import { authManager } from "../auth/AuthManager";
import { dbFor, setIdentity } from "../store/db";
import { enqueueEdit } from "../sync/outbox";

describe("AuthManager 3-state offline boot", () => {
  beforeEach(() => {
    localStorage.clear();
    setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("boots into ONLINE_AUTHED when refresh succeeds and caches identity", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          accessToken: "jwt-123",
          user: { id: 77, email: "asha@example.com", displayName: "Asha" },
          deviceId: "dev-a",
        }),
        { status: 200 }
      )
    );

    await authManager.boot();
    expect(authManager.get().state).toBe("ONLINE_AUTHED");
    expect(authManager.get().userId).toBe(77);
    expect(getAccessToken()).toBe("jwt-123");
    expect(localStorage.getItem("ss_last_user")).toBe("77");
  });

  it("boots into OFFLINE_CACHED_IDENTITY when refresh fails due to network error", async () => {
    localStorage.setItem("ss_last_user", "78");
    const db = dbFor(78);
    await setIdentity(db, {
      userId: 78,
      email: "asha@example.com",
      displayName: "Asha",
      lastAuthAt: new Date().toISOString(),
    });
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await authManager.boot();
    expect(authManager.get().state).toBe("OFFLINE_CACHED_IDENTITY");
    expect(authManager.get().userId).toBe(78);
  });

  it("T-OFF-2: expired refresh cookie (401) enters REAUTH_REQUIRED and leaves outbox untouched", async () => {
    localStorage.setItem("ss_last_user", "79");
    const db = dbFor(79);
    await setIdentity(db, {
      userId: 79,
      email: "asha@example.com",
      displayName: "Asha",
      lastAuthAt: new Date().toISOString(),
    });
    const op = await enqueueEdit(db, "s1", 1, { "applicant.fullName": "KeepMe" });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "INVALID_REFRESH", message: "expired" }), { status: 401 })
    );

    await authManager.boot();
    expect(authManager.get().state).toBe("REAUTH_REQUIRED");
    const stillThere = await db.outbox.get(op.operationId);
    expect(stillThere?.state).toBe("pending");
  });
});
