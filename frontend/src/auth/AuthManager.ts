import { api, ApiError, setAccessToken } from "../api/client";
import { dbFor, getIdentity, setIdentity } from "../store/db";
import type { AuthState, Identity } from "../types";

export type AuthSnapshot = {
  state: AuthState;
  identity: Identity | null;
  userId: number | null;
};

type Listener = (s: AuthSnapshot) => void;

type AuthApiUser = { id?: number; userId?: number; email: string; displayName: string };

function toIdentity(user: AuthApiUser): Identity {
  return {
    userId: user.id ?? user.userId ?? 0,
    email: user.email,
    displayName: user.displayName,
    lastAuthAt: new Date().toISOString(),
  };
}

class AuthManager {
  private snapshot: AuthSnapshot = { state: "UNKNOWN", identity: null, userId: null };
  private listeners = new Set<Listener>();

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    fn(this.snapshot);
    return () => {
      this.listeners.delete(fn);
    };
  }

  get() {
    return this.snapshot;
  }

  private emit() {
    this.listeners.forEach((l) => l(this.snapshot));
  }

  async boot() {
    const lastUser = Number(localStorage.getItem("ss_last_user") || "0");
    try {
      const res = await api<{ accessToken: string; user: AuthApiUser; deviceId: string }>("/api/auth/refresh", {
        method: "POST",
      });
      setAccessToken(res.accessToken);
      const identity = toIdentity(res.user);
      const db = dbFor(identity.userId);
      await setIdentity(db, identity);
      localStorage.setItem("ss_last_user", String(identity.userId));
      this.snapshot = { state: "ONLINE_AUTHED", identity, userId: identity.userId };
      this.emit();
      return;
    } catch (e) {
      if (e instanceof ApiError && e.status === 0 && lastUser) {
        const db = dbFor(lastUser);
        const identity = await getIdentity(db);
        if (identity) {
          this.snapshot = { state: "OFFLINE_CACHED_IDENTITY", identity, userId: lastUser };
          this.emit();
          return;
        }
      }
      this.snapshot = { state: "REAUTH_REQUIRED", identity: null, userId: lastUser || null };
      this.emit();
    }
  }

  async login(email: string, password: string, displayName?: string, register = false) {
    const path = register ? "/api/auth/register" : "/api/auth/login";
    const deviceId = localStorage.getItem("ss_device") || crypto.randomUUID();
    localStorage.setItem("ss_device", deviceId);
    const res = await api<{ accessToken: string; user: AuthApiUser; deviceId: string }>(path, {
      method: "POST",
      body: JSON.stringify({
        email,
        password,
        displayName: displayName || email.split("@")[0],
        deviceId,
        deviceLabel: navigator.userAgent.slice(0, 80),
      }),
    });
    setAccessToken(res.accessToken);
    const identity = toIdentity(res.user);
    await setIdentity(dbFor(identity.userId), identity);
    localStorage.setItem("ss_last_user", String(identity.userId));
    this.snapshot = { state: "ONLINE_AUTHED", identity, userId: identity.userId };
    this.emit();
  }

  async logout() {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {
      /* still clear token */
    }
    setAccessToken(null);
    this.snapshot = { state: "REAUTH_REQUIRED", identity: null, userId: this.snapshot.userId };
    this.emit();
  }

  async retryRefresh(): Promise<boolean> {
    if (this.snapshot.state !== "OFFLINE_CACHED_IDENTITY" && this.snapshot.state !== "ONLINE_AUTHED") {
      return false;
    }
    try {
      const res = await api<{ accessToken: string; user: AuthApiUser }>("/api/auth/refresh", { method: "POST" });
      setAccessToken(res.accessToken);
      const identity = toIdentity(res.user);
      await setIdentity(dbFor(identity.userId), identity);
      localStorage.setItem("ss_last_user", String(identity.userId));
      this.snapshot = { state: "ONLINE_AUTHED", identity, userId: identity.userId };
      this.emit();
      return true;
    } catch (e) {
      setAccessToken(null);
      if (e instanceof ApiError && e.status === 401) {
        this.snapshot = { state: "REAUTH_REQUIRED", identity: null, userId: this.snapshot.userId };
        this.emit();
      } else if (e instanceof ApiError && e.status === 0 && this.snapshot.identity) {
        this.snapshot = { ...this.snapshot, state: "OFFLINE_CACHED_IDENTITY" };
        this.emit();
      }
      return false;
    }
  }
}

export const authManager = new AuthManager();
