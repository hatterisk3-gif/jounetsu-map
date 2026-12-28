/**
 * Firebase Cloud Messaging (FCM) HTTP v1 送信ヘルパー
 * 外部 npm 依存なし・Deno 標準 Web Crypto API のみで実装。
 */

export interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKeyPem: string;
}

export interface FcmPushPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  renotify?: boolean;
  data?: Record<string, unknown>;
}

export interface FcmSendResult {
  ok: boolean;
  status: number;
  expired?: boolean;
  error?: string;
}

interface TokenCacheEntry {
  key: string;
  accessToken: string;
  expiresAtMs: number;
}

const textEncoder = new TextEncoder();
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const DEFAULT_CHANNEL_ID = "jounetsumap_alerts";

let cachedToken: TokenCacheEntry | null = null;

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToDerBytes(pem: string): Uint8Array {
  const cleaned = pem
    .replace(/-----BEGIN [A-Z ]+-----/g, "")
    .replace(/-----END [A-Z ]+-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(cleaned);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function normalizePrivateKeyPem(raw: string): string {
  return String(raw || "").replace(/\\n/g, "\n").trim();
}

export function resolveFcmConfig(): FcmConfig | null {
  const rawJson = (Deno.env.get("FCM_SERVICE_ACCOUNT_JSON") || "").trim();
  if (rawJson) {
    try {
      const jsonText = rawJson.startsWith("{") ? rawJson : atob(rawJson);
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const projectId = String(parsed.project_id || "").trim();
      const clientEmail = String(parsed.client_email || "").trim();
      const privateKeyPem = normalizePrivateKeyPem(String(parsed.private_key || ""));
      if (projectId && clientEmail && privateKeyPem) {
        return { projectId, clientEmail, privateKeyPem };
      }
      return null;
    } catch {
      return null;
    }
  }

  const projectId = (Deno.env.get("FCM_PROJECT_ID") || "").trim();
  const clientEmail = (Deno.env.get("FCM_CLIENT_EMAIL") || "").trim();
  const privateKeyPem = normalizePrivateKeyPem(Deno.env.get("FCM_PRIVATE_KEY") || "");
  if (projectId && clientEmail && privateKeyPem) {
    return { projectId, clientEmail, privateKeyPem };
  }
  return null;
}

async function getAccessToken(fcm: FcmConfig): Promise<string> {
  const cacheKey = `${fcm.projectId}:${fcm.clientEmail}`;
  const nowMs = Date.now();
  if (cachedToken && cachedToken.key === cacheKey && cachedToken.expiresAtMs - 5 * 60 * 1000 > nowMs) {
    return cachedToken.accessToken;
  }

  const der = pemToDerBytes(fcm.privateKeyPem);
  const signingKey = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const iat = Math.floor(nowMs / 1000);
  const exp = iat + 3600;
  const headerB64 = base64UrlEncode(textEncoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claimB64 = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        iss: fcm.clientEmail,
        scope: FCM_SCOPE,
        aud: OAUTH_TOKEN_URL,
        iat,
        exp,
      }),
    ),
  );
  const unsigned = `${headerB64}.${claimB64}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "RSASSA-PKCS1-v1_5" },
      signingKey,
      textEncoder.encode(unsigned),
    ),
  );
  const assertion = `${unsigned}.${base64UrlEncode(sig)}`;

  const tokenRes = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => "");
    throw new Error(`FCM OAuth token HTTP ${tokenRes.status}: ${errText.slice(0, 160)}`);
  }

  const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  const accessToken = String(tokenJson.access_token || "").trim();
  if (!accessToken) {
    throw new Error("FCM OAuth response missing access_token");
  }
  const expiresInSec = Math.max(60, Number(tokenJson.expires_in) || 3600);
  cachedToken = {
    key: cacheKey,
    accessToken,
    expiresAtMs: nowMs + expiresInSec * 1000,
  };
  return accessToken;
}

function toFcmDataStrings(payload: FcmPushPayload): Record<string, string> {
  const out: Record<string, string> = {};
  const setSafe = (key: string, value: unknown) => {
    if (value === null || value === undefined) return;
    if (Object.keys(out).length >= 30) return;
    const k = String(key || "").trim();
    if (!k) return;
    let s: string;
    if (typeof value === "string") {
      s = value;
    } else if (typeof value === "number" || typeof value === "boolean") {
      s = String(value);
    } else {
      try {
        s = JSON.stringify(value);
      } catch {
        return;
      }
    }
    out[k] = s.length > 512 ? s.slice(0, 512) : s;
  };

  setSafe("title", payload.title || "情熱MAP お知らせ");
  setSafe("body", payload.body || "");
  if (payload.url) setSafe("url", payload.url);
  if (payload.tag) setSafe("tag", payload.tag);
  if (typeof payload.renotify === "boolean") setSafe("renotify", payload.renotify);

  if (payload.data && typeof payload.data === "object") {
    if (payload.data.ruleKey !== undefined) {
      setSafe("ruleKey", payload.data.ruleKey);
    }
    for (const [k, v] of Object.entries(payload.data)) {
      if (k in out) continue;
      if (k.startsWith("google.") || k.startsWith("gcm.")) continue;
      setSafe(k, v);
    }
  }
  return out;
}

function isExpiredFcmError(status: number, bodyText: string): boolean {
  if (status === 404) return true;
  let parsedError: { status?: string; message?: string; details?: Array<{ errorCode?: string }> } | null = null;
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { status?: string; message?: string; details?: Array<{ errorCode?: string }> };
    };
    parsedError = parsed?.error || null;
  } catch {
    parsedError = null;
  }
  if (parsedError?.details?.some((d) => d?.errorCode === "UNREGISTERED")) {
    return true;
  }
  if (status === 400 && parsedError?.status === "INVALID_ARGUMENT") {
    const msg = String(parsedError.message || "").toLowerCase();
    if (msg.includes("registration token") || msg.includes("not a valid fcm") || msg.includes("invalid token")) {
      return true;
    }
  }
  if (/unregistered/i.test(bodyText)) {
    return true;
  }
  return false;
}

export async function sendFcmPush(
  fcm: FcmConfig,
  token: string,
  payload: FcmPushPayload,
): Promise<FcmSendResult> {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) {
    return { ok: false, status: 400, expired: true, error: "Empty FCM token" };
  }

  let accessToken: string;
  try {
    accessToken = await getAccessToken(fcm);
  } catch (err) {
    return { ok: false, status: 500, error: err instanceof Error ? err.message : String(err) };
  }

  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(fcm.projectId)}/messages:send`;
  const title = String(payload.title || "情熱MAP お知らせ");
  const body = String(payload.body || "");
  const tag = String(payload.tag || "passionmap-notice");
  const requestBody = {
    message: {
      token: cleanToken,
      notification: { title, body },
      data: toFcmDataStrings(payload),
      android: {
        priority: "HIGH",
        ttl: "86400s",
        notification: {
          channel_id: DEFAULT_CHANNEL_ID,
          tag,
          sound: "default",
        },
      },
    },
  };

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (res.ok) {
    return { ok: true, status: res.status };
  }

  const errText = await res.text().catch(() => "");
  if (res.status === 401) {
    cachedToken = null;
    return { ok: false, status: 401, error: `FCM HTTP 401: ${errText.slice(0, 160)}` };
  }
  if (isExpiredFcmError(res.status, errText)) {
    return { ok: false, status: res.status, expired: true, error: `FCM token expired (${res.status})` };
  }
  return { ok: false, status: res.status, error: `FCM HTTP ${res.status}: ${errText.slice(0, 160)}` };
}
