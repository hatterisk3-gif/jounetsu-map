import { createClient } from "npm:@supabase/supabase-js@2";
import { handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";
import { resolveTargetOrgMembership } from "../_shared/org-access.ts";

const TOKEN_VERSION = 1;
const TOKEN_TTL_MS = 18 * 60 * 60 * 1000; // 18時間
const TOKEN_SALT = "passionmap-tracking-ingest-v1";
const MAX_BATCH_POINTS = 200;
const MAX_ACCURACY_METERS = 150;
const MAX_FUTURE_SKEW_MS = 10 * 60 * 1000; // 10分
const MAX_PAST_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7日

interface OrgMembership {
  id: string;
  org_id: string;
  role: string;
  display_name: string | null;
}

interface TrackingTokenPayload {
  v: number;
  orgId: string;
  memberId: string;
  userName: string;
  exp: number;
}

interface RawPoint {
  id?: unknown;
  clientPointId?: unknown;
  lat?: unknown;
  lng?: unknown;
  recordedAt?: unknown;
  time?: unknown;
  accuracy?: unknown;
  mode?: unknown;
  source?: unknown;
}

function getEnvOrThrow(name: string): string {
  const val = Deno.env.get(name)?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(input: string): Uint8Array | null {
  try {
    let b64 = String(input || "").replace(/-/g, "+").replace(/_/g, "/");
    if (!b64) return null;
    while (b64.length % 4 !== 0) {
      b64 += "=";
    }
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

let cachedHmacKey: { secret: string; key: CryptoKey } | null = null;

async function getHmacKey(serviceRoleKey: string): Promise<CryptoKey> {
  if (cachedHmacKey && cachedHmacKey.secret === serviceRoleKey) {
    return cachedHmacKey.key;
  }
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`${serviceRoleKey}:${TOKEN_SALT}`),
  );
  const key = await crypto.subtle.importKey(
    "raw",
    keyMaterial,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  cachedHmacKey = { secret: serviceRoleKey, key };
  return key;
}

async function signTrackingToken(
  payload: TrackingTokenPayload,
  serviceRoleKey: string,
): Promise<string> {
  const encoder = new TextEncoder();
  const payloadBytes = encoder.encode(JSON.stringify(payload));
  const payloadB64 = base64UrlEncode(payloadBytes);
  const key = await getHmacKey(serviceRoleKey);
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64));
  const sigB64 = base64UrlEncode(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

async function verifyTrackingToken(
  token: string,
  serviceRoleKey: string,
): Promise<TrackingTokenPayload | null> {
  const raw = String(token || "").trim();
  const dotIdx = raw.indexOf(".");
  if (dotIdx <= 0 || dotIdx !== raw.lastIndexOf(".")) {
    return null;
  }
  const payloadB64 = raw.slice(0, dotIdx);
  const sigB64 = raw.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) {
    return null;
  }

  const providedSig = base64UrlDecode(sigB64);
  if (!providedSig) return null;

  const encoder = new TextEncoder();
  const key = await getHmacKey(serviceRoleKey);
  const expectedSigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64));
  const expectedSig = new Uint8Array(expectedSigBuf);
  if (!constantTimeEqual(providedSig, expectedSig)) {
    return null;
  }

  const payloadBytes = base64UrlDecode(payloadB64);
  if (!payloadBytes) return null;

  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as Partial<TrackingTokenPayload>;
    if (
      parsed.v !== TOKEN_VERSION ||
      typeof parsed.orgId !== "string" ||
      !parsed.orgId ||
      typeof parsed.memberId !== "string" ||
      !parsed.memberId ||
      typeof parsed.userName !== "string" ||
      !parsed.userName ||
      typeof parsed.exp !== "number" ||
      !Number.isFinite(parsed.exp)
    ) {
      return null;
    }
    if (parsed.exp <= Date.now()) {
      return null;
    }
    return parsed as TrackingTokenPayload;
  } catch {
    return null;
  }
}

function normalizeRecordedAtMs(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const asNum = Number(trimmed);
    if (Number.isFinite(asNum) && /^\d+$/.test(trimmed)) {
      return asNum;
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return jsonResponse(req, { ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = getEnvOrThrow("SUPABASE_URL");
    const supabaseAnonKey = getEnvOrThrow("SUPABASE_ANON_KEY");
    const serviceRoleKey = getEnvOrThrow("SUPABASE_SERVICE_ROLE_KEY");

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = String(body?.action || "").trim();

    if (action === "issueToken") {
      const authHeader = req.headers.get("Authorization") || "";
      const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
      if (!jwt) {
        return jsonResponse(req, { ok: false, error: "認証トークンが必要です" }, 401);
      }

      const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: `Bearer ${jwt}` } },
      });
      const { data: userData, error: userErr } = await supabaseUser.auth.getUser(jwt);
      if (userErr || !userData?.user) {
        return jsonResponse(req, { ok: false, error: "認証セッションが無効です" }, 401);
      }

      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
      const { data: memberships, error: memErr } = await supabaseAdmin
        .from("org_members")
        .select("id, org_id, role, display_name")
        .eq("auth_user_id", userData.user.id)
        .eq("is_active", true);

      if (memErr) {
        return jsonResponse(req, { ok: false, error: "組織メンバー情報の取得に失敗しました" }, 500);
      }
      if (!memberships || memberships.length === 0) {
        return jsonResponse(req, { ok: false, error: "有効な所属組織が見つかりません" }, 403);
      }

      const requestedOrgId = String(body?.orgId || "").trim() || null;
      const target = await resolveTargetOrgMembership(
        supabaseAdmin,
        memberships as OrgMembership[],
        requestedOrgId,
      );
      if (!target) {
        return jsonResponse(req, { ok: false, error: "対象組織へアクセスできる役割がありません" }, 403);
      }

      const requestedUserName = String(body?.userName || "").trim();
      const userName = requestedUserName || String(target.display_name || "").trim() || "作業者";
      const expiresAt = Date.now() + TOKEN_TTL_MS;

      const token = await signTrackingToken(
        {
          v: TOKEN_VERSION,
          orgId: target.org_id,
          memberId: target.id,
          userName,
          exp: expiresAt,
        },
        serviceRoleKey,
      );

      return jsonResponse(req, {
        ok: true,
        token,
        orgId: target.org_id,
        memberId: target.id,
        userName,
        expiresAt,
      });
    }

    if (action === "ingestBatch") {
      const tokenStr = String(body?.token || "").trim();
      const payload = await verifyTrackingToken(tokenStr, serviceRoleKey);
      if (!payload) {
        return jsonResponse(req, { ok: false, error: "token_expired" }, 401);
      }

      const rawPoints = Array.isArray(body?.points) ? (body!.points as RawPoint[]) : [];
      if (rawPoints.length === 0) {
        return jsonResponse(req, { ok: true, inserted: 0, skipped: 0 });
      }
      if (rawPoints.length > MAX_BATCH_POINTS) {
        return jsonResponse(
          req,
          { ok: false, error: `一度に送信できる件数は最大${MAX_BATCH_POINTS}件です` },
          400,
        );
      }

      const nowMs = Date.now();
      let skipped = 0;
      const normalized: Array<{
        clientPointId: string;
        lat: number;
        lng: number;
        recordedAtIso: string;
        recordedAtMs: number;
        accuracy: number | null;
        mode: string;
        source: string;
      }> = [];

      const seenBatchIds = new Set<string>();
      const seenBatchTimes = new Set<string>();

      for (const p of rawPoints) {
        if (!p || typeof p !== "object") {
          skipped++;
          continue;
        }
        const lat = Number(p.lat);
        const lng = Number(p.lng);
        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          lat < 20.0 ||
          lat > 46.0 ||
          lng < 122.0 ||
          lng > 154.0
        ) {
          skipped++;
          continue;
        }

        let accuracy: number | null = null;
        if (p.accuracy != null && p.accuracy !== "") {
          const acc = Number(p.accuracy);
          if (Number.isFinite(acc)) {
            if (acc > MAX_ACCURACY_METERS) {
              skipped++;
              continue;
            }
            accuracy = Math.round(acc * 10) / 10;
          }
        }

        const recordedAtMs = normalizeRecordedAtMs(p.recordedAt ?? p.time);
        if (
          recordedAtMs === null ||
          recordedAtMs > nowMs + MAX_FUTURE_SKEW_MS ||
          recordedAtMs < nowMs - MAX_PAST_AGE_MS
        ) {
          skipped++;
          continue;
        }

        const recordedAtIso = new Date(recordedAtMs).toISOString();
        const clientPointId = String(p.id ?? p.clientPointId ?? "").trim();

        if (clientPointId && seenBatchIds.has(clientPointId)) {
          skipped++;
          continue;
        }
        if (seenBatchTimes.has(recordedAtIso)) {
          skipped++;
          continue;
        }
        if (clientPointId) seenBatchIds.add(clientPointId);
        seenBatchTimes.add(recordedAtIso);

        const rawMode = String(p.mode || "moving").trim().toLowerCase();
        const mode = rawMode === "stay" ? "stay" : "moving";
        const source = String(p.source || "android_bg").trim() || "android_bg";

        normalized.push({
          clientPointId,
          lat,
          lng,
          recordedAtIso,
          recordedAtMs,
          accuracy,
          mode,
          source,
        });
      }

      if (normalized.length === 0) {
        return jsonResponse(req, { ok: true, inserted: 0, skipped });
      }

      let minMs = normalized[0].recordedAtMs;
      let maxMs = normalized[0].recordedAtMs;
      for (let i = 1; i < normalized.length; i++) {
        if (normalized[i].recordedAtMs < minMs) minMs = normalized[i].recordedAtMs;
        if (normalized[i].recordedAtMs > maxMs) maxMs = normalized[i].recordedAtMs;
      }

      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
      const { data: existingRows } = await supabaseAdmin
        .from("tracking_logs")
        .select("recorded_at, meta")
        .eq("org_id", payload.orgId)
        .eq("user_name", payload.userName)
        .gte("recorded_at", new Date(minMs - 1000).toISOString())
        .lte("recorded_at", new Date(maxMs + 1000).toISOString());

      const existingIds = new Set<string>();
      const existingTimes = new Set<string>();
      if (Array.isArray(existingRows)) {
        for (const row of existingRows) {
          if (row.recorded_at) {
            const ms = Date.parse(String(row.recorded_at));
            if (Number.isFinite(ms)) {
              existingTimes.add(new Date(ms).toISOString());
            } else {
              existingTimes.add(String(row.recorded_at));
            }
          }
          const meta = row.meta as Record<string, unknown> | null;
          const cid = meta && typeof meta.clientPointId === "string"
            ? meta.clientPointId.trim()
            : "";
          if (cid) existingIds.add(cid);
        }
      }

      const rowsToInsert = [];
      for (const item of normalized) {
        if (item.clientPointId && existingIds.has(item.clientPointId)) {
          skipped++;
          continue;
        }
        if (existingTimes.has(item.recordedAtIso)) {
          skipped++;
          continue;
        }
        rowsToInsert.push({
          org_id: payload.orgId,
          member_id: payload.memberId,
          user_name: payload.userName,
          lat: item.lat,
          lng: item.lng,
          recorded_at: item.recordedAtIso,
          meta: {
            type: "移動",
            mode: item.mode,
            accuracy: item.accuracy,
            source: item.source,
            clientPointId: item.clientPointId,
          },
        });
      }

      if (rowsToInsert.length === 0) {
        return jsonResponse(req, { ok: true, inserted: 0, skipped });
      }

      const { error: insertErr } = await supabaseAdmin
        .from("tracking_logs")
        .insert(rowsToInsert);
      if (insertErr) {
        console.error("tracking-ingest insert error:", insertErr);
        return jsonResponse(req, { ok: false, error: "位置情報の保存に失敗しました" }, 500);
      }

      return jsonResponse(req, { ok: true, inserted: rowsToInsert.length, skipped });
    }

    return jsonResponse(req, { ok: false, error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    console.error("tracking-ingest error:", err);
    return jsonResponse(
      req,
      { ok: false, error: err instanceof Error ? err.message : "Internal error" },
      500,
    );
  }
});
