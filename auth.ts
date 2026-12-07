// Shared authentication helpers for middleware and API routes.

export const COOKIE = "work_auth";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const SESSION_TABLE = "work_auth_sessions";
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SessionStore = {
  baseUrl: string;
  serviceKey: string;
};

export type SessionClaims = {
  id: string;
  expiresAt: number;
};

async function hmacHex(key: string, msg: string) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function passwordProof(password: string) {
  return hmacHex(password, "work-log-password-check-v1");
}

export function sessionStoreConfig(): SessionStore | null {
  const baseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl && !serviceKey) return null;
  if (!baseUrl || !serviceKey) {
    if (process.env.NODE_ENV !== "production") return null;
    throw new Error("Both Supabase session store environment variables are required");
  }
  return { baseUrl: baseUrl.replace(/\/+$/, ""), serviceKey };
}

async function sessionStoreRequest(
  store: SessionStore,
  query: string,
  init: { method: string; body?: unknown }
) {
  const headers: Record<string, string> = {
    apikey: store.serviceKey,
    Accept: "application/json",
    Prefer: "return=minimal",
  };
  if (store.serviceKey.startsWith("eyJ")) {
    headers.Authorization = `Bearer ${store.serviceKey}`;
  }
  if (init.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(
    `${store.baseUrl}/rest/v1/${SESSION_TABLE}${query}`,
    {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    }
  );
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(
      `Supabase session request failed (${res.status}): ${detail.slice(0, 300)}`
    );
  }
  return res;
}

export async function createSessionToken(
  password: string,
  signingKey: string,
  claims: SessionClaims
) {
  const payload = `work-log-session-v2:${password}:${claims.id}:${claims.expiresAt}`;
  const signature = await hmacHex(signingKey, payload);
  return `${claims.id}.${claims.expiresAt}.${signature}`;
}

export async function parseSessionToken(
  token: string,
  password: string,
  signingKey: string
): Promise<SessionClaims | null> {
  const [id, expiresText, signature, extra] = token.split(".");
  if (
    extra !== undefined ||
    !UUID.test(id ?? "") ||
    !/^\d{10}$/.test(expiresText ?? "")
  ) {
    return null;
  }

  const expiresAt = Number(expiresText);
  const payload = `work-log-session-v2:${password}:${id}:${expiresAt}`;
  const expected = await hmacHex(signingKey, payload);
  return safeEqual(signature ?? "", expected) ? { id, expiresAt } : null;
}

export async function createStoredSession(
  store: SessionStore,
  claims: SessionClaims
) {
  const cleanup = new URLSearchParams({
    expires_at: `lt.${new Date().toISOString()}`,
  });
  await sessionStoreRequest(store, `?${cleanup}`, { method: "DELETE" });
  await sessionStoreRequest(store, "", {
    method: "POST",
    body: {
      id: claims.id,
      expires_at: new Date(claims.expiresAt * 1000).toISOString(),
    },
  });
}

export async function hasStoredSession(store: SessionStore, id: string) {
  const query = new URLSearchParams({
    id: `eq.${id}`,
    expires_at: `gt.${new Date().toISOString()}`,
    select: "id",
    limit: "1",
  });
  const res = await sessionStoreRequest(store, `?${query}`, { method: "GET" });
  const rows: unknown = await res.json();
  if (!Array.isArray(rows)) {
    throw new Error("Supabase returned an invalid session response");
  }
  return rows.some(
    (row: unknown) =>
      typeof row === "object" &&
      row !== null &&
      "id" in row &&
      row.id === id
  );
}

export async function revokeStoredSession(store: SessionStore, id: string) {
  const query = new URLSearchParams({ id: `eq.${id}` });
  await sessionStoreRequest(store, `?${query}`, { method: "DELETE" });
}

/** Constant-time comparison to reduce timing leakage for secrets and signatures. */
export function safeEqual(a: string, b: string) {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** Use HTTPS-only cookies when the request arrived over HTTPS. */
export function cookieOptions(req: Request) {
  const proto =
    req.headers.get("x-forwarded-proto") ??
    new URL(req.url).protocol.replace(":", "");
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: proto === "https",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}
