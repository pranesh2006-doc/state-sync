const PROTOCOL = "1";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public body?: unknown,
    public retryAfterSeconds?: number
  ) {
    super(message);
  }
}

let accessToken: string | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

export async function api<T>(
  path: string,
  init: RequestInit = {},
  deviceId?: string
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("X-Client-Protocol", PROTOCOL);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (deviceId) headers.set("X-Device-Id", deviceId);
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers, credentials: "include" });
  } catch {
    throw new ApiError(0, "NETWORK", "Network error");
  }
  if (res.status === 426) {
    throw new ApiError(426, "CLIENT_OUTDATED", "Reload to update");
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const retryAfterHeader = res.headers?.get("Retry-After");
    const retryAfter = retryAfterHeader && /^\d+$/.test(retryAfterHeader) ? Number(retryAfterHeader) : undefined;
    throw new ApiError(
      res.status,
      (json?.code as string) ?? "HTTP",
      (json?.message as string) ?? res.statusText,
      json ?? undefined,
      retryAfter
    );
  }
  return json as T;
}
