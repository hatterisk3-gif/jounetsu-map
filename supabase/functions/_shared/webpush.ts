/**
 * Web Push 送信ヘルパー (RFC 8292 VAPID ES256 + RFC 8291 aes128gcm)
 * 外部 npm 依存なし・Deno 標準 Web Crypto API のみで実装。
 */

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  p256dh: string;
  auth_secret: string;
}

export interface WebPushSendResult {
  ok: boolean;
  status: number;
  expired?: boolean;
  error?: string;
}

const textEncoder = new TextEncoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlDecode(str: string): Uint8Array {
  const clean = String(str || "").trim().replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (clean.length % 4)) % 4;
  const padded = clean + "=".repeat(padLen);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return new Uint8Array(sig);
}

export function resolveVapidConfig(): VapidConfig | null {
  const publicKey = (Deno.env.get("VAPID_PUBLIC_KEY") || "").trim();
  const privateKey = (Deno.env.get("VAPID_PRIVATE_KEY") || "").trim();
  const subject = (Deno.env.get("VAPID_SUBJECT") || "mailto:admin@passionmap.local").trim();
  if (!publicKey || !privateKey) return null;
  try {
    const pubBytes = base64UrlDecode(publicKey);
    const privBytes = base64UrlDecode(privateKey);
    if (pubBytes.length !== 65 || pubBytes[0] !== 0x04 || privBytes.length !== 32) {
      return null;
    }
    return { publicKey, privateKey, subject };
  } catch {
    return null;
  }
}

export async function createVapidJwt(
  vapid: VapidConfig,
  audience: string,
  ttlSeconds = 12 * 3600,
): Promise<string> {
  const pubBytes = base64UrlDecode(vapid.publicKey);
  const privBytes = base64UrlDecode(vapid.privateKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error("Invalid VAPID_PUBLIC_KEY format (expected 65-byte uncompressed P-256 point)");
  }
  if (privBytes.length !== 32) {
    throw new Error("Invalid VAPID_PRIVATE_KEY format (expected 32-byte P-256 private scalar)");
  }

  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: base64UrlEncode(pubBytes.subarray(1, 33)),
    y: base64UrlEncode(pubBytes.subarray(33, 65)),
    d: base64UrlEncode(privBytes),
    ext: true,
  };

  const signingKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const headerB64 = base64UrlEncode(textEncoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, Math.min(24 * 3600, ttlSeconds));
  const claimsB64 = base64UrlEncode(
    textEncoder.encode(JSON.stringify({ aud: audience, exp, sub: vapid.subject })),
  );
  const unsigned = `${headerB64}.${claimsB64}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      signingKey,
      textEncoder.encode(unsigned),
    ),
  );
  return `${unsigned}.${base64UrlEncode(sig)}`;
}

export async function encryptWebPushPayload(
  p256dhB64Url: string,
  authSecretB64Url: string,
  payloadBytes: Uint8Array,
): Promise<Uint8Array> {
  const uaPublic = base64UrlDecode(p256dhB64Url);
  const authSecret = base64UrlDecode(authSecretB64Url);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error("Invalid subscription p256dh key");
  }
  if (authSecret.length !== 16) {
    throw new Error("Invalid subscription auth secret");
  }

  const uaPubKey = await crypto.subtle.importKey(
    "raw",
    uaPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", asKeyPair.publicKey));
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaPubKey },
      asKeyPair.privateKey,
      256,
    ),
  );

  // RFC 8291 Section 3.3 Key Derivation
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const keyInfo = concatBytes(
    textEncoder.encode("WebPush: info\0"),
    uaPublic,
    asPublic,
    new Uint8Array([0x01]),
  );
  const ikm = await hmacSha256(prkKey, keyInfo);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, ikm);
  const cek = (
    await hmacSha256(
      prk,
      concatBytes(textEncoder.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([0x01])),
    )
  ).subarray(0, 16);
  const nonce = (
    await hmacSha256(
      prk,
      concatBytes(textEncoder.encode("Content-Encoding: nonce\0"), new Uint8Array([0x01])),
    )
  ).subarray(0, 12);

  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const paddedPlaintext = concatBytes(payloadBytes, new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, tagLength: 128 },
      aesKey,
      paddedPlaintext,
    ),
  );

  const rsBytes = new Uint8Array(4);
  new DataView(rsBytes.buffer).setUint32(0, 4096, false);
  const header = concatBytes(salt, rsBytes, new Uint8Array([asPublic.length]), asPublic);
  return concatBytes(header, ciphertext);
}

export async function sendWebPush(
  vapid: VapidConfig,
  subscription: PushSubscriptionRecord,
  payloadObj: Record<string, unknown>,
): Promise<WebPushSendResult> {
  const endpointUrl = new URL(subscription.endpoint);
  const audience = `${endpointUrl.protocol}//${endpointUrl.host}`;
  const jwt = await createVapidJwt(vapid, audience);
  const payloadBytes = textEncoder.encode(JSON.stringify(payloadObj));
  const body = await encryptWebPushPayload(
    subscription.p256dh,
    subscription.auth_secret,
    payloadBytes,
  );

  const res = await fetch(subscription.endpoint, {
    method: "POST",
    headers: {
      TTL: "86400",
      Urgency: "high",
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "aes128gcm",
      Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
    },
    body,
  });

  if (res.status === 404 || res.status === 410) {
    return { ok: false, status: res.status, expired: true, error: `Push subscription expired (${res.status})` };
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    return { ok: false, status: res.status, error: `Push HTTP ${res.status}: ${errText.slice(0, 160)}` };
  }
  return { ok: true, status: res.status };
}
