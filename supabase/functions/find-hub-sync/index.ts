/**
 * find-hub-sync: Google Find Hub 等からの位置同期 Webhook & 管理 API (Supabase Edge Function)
 *
 * 1. 管理操作（Supabase ユーザー JWT 認証 + developer/owner/admin 役割）
 *    - status      : Webhook 設定状態（tokenHash 非返却）
 *    - rotateToken : 同期トークン（pmfh_...）の発行 / 再発行
 *    - setEnabled  : Webhook 受信の有効 / 無効切替
 *
 * 2. 外部座標受信 Webhook（X-Find-Token: pmfh_... または Authorization: Bearer pmfh_...）
 *    - 一括 ({ source, devices: [...] }) / 単体 ({ deviceId, deviceName, lat, lng, ... })
 *      / OwnTracks 互換 ({ _type: "location", tid, lat, lon, acc, batt, tst }) を受理
 *    - org_settings (setting_key = 'find_hub_trackers') を更新し、
 *      紐付け済み vehicle / machine の lat, lng もベストエフォートで同期する。
 *    - 静止位置から 5 分以内に 100m 以上動いたタグは notifications-dispatch へ通知依頼する。
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { buildCorsHeaders } from "../_shared/cors.ts";
import { resolveTargetOrgMembership } from "../_shared/org-access.ts";
import { distanceMeters as calcDistanceMeters, knownAccuracy, resolvePosition } from "./position.ts";

const TRACKERS_KEY = "find_hub_trackers";
const WEBHOOK_KEY = "find_hub_webhook_config";
const MAX_DEVICES_PER_REQ = 100;
const MAX_TRACKERS_PER_ORG = 200;
const DEFAULT_HISTORY_INTERVAL_MINUTES = 3;
const DEFAULT_HISTORY_MIN_DISTANCE_M = 15;
const HISTORY_JITTER_TOLERANCE_MS = 15000;
const MAX_FUTURE_SKEW_MS = 10 * 60 * 1000;
const STATIONARY_MAX_M = 25;
const SUDDEN_MOVE_MIN_M = 100;
const SUDDEN_MOVE_WINDOW_MS = 5 * 60 * 1000;
const SUDDEN_MOVE_WINDOW_JITTER_MS = 90 * 1000;
const SUDDEN_MOVE_COOLDOWN_MS = 15 * 60 * 1000;
const SUDDEN_MOVE_MAX_ACCURACY_M = 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface Membership {
  org_id: string;
  role: string;
  display_name: string | null;
}

interface WebhookConfig {
  tokenHash: string;
  tokenPrefix: string;
  webhookEnabled: boolean;
  lastWebhookAt: string;
  lastWebhookSource: string;
  lastWebhookCount: number;
  historyEnabled: boolean;
  historyIntervalMinutes: number;
  historyMinDistanceM: number;
}

interface TrackerItem {
  id: string;
  findDeviceId: string;
  findDeviceName: string;
  assetType: string;
  assetId: string;
  assetName: string;
  icon: string;
  photo: string;
  shareUrl: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  battery: number | null;
  semanticLocation: string;
  lastSeenAt: string;
  lastSyncedAt: string;
  lastHistoryLat: number | null;
  lastHistoryLng: number | null;
  lastHistoryAt: string;
  source: string;
  memo: string;
  enabled: boolean;
  archived: boolean;
  archivedAt: string;
  updatedBy: string;
  stationary: boolean;
  lastMoveDistanceM: number | null;
  lastMoveAlertAt: string;
  /** 表示中の位置を裏付けた測位の時刻（粗い測位で位置を保持した間は進まない） */
  positionAt: string;
  lastSeenEstimated: boolean;
  /** 利用者が登録した補正位置と、登録時の測位位置 */
  anchorLat: number | null;
  anchorLng: number | null;
  anchorAt: string;
  anchorRawLat: number | null;
  anchorRawLng: number | null;
  /** 最新の測位値（補正・保持を適用する前） */
  rawLat: number | null;
  rawLng: number | null;
  rawAccuracy: number | null;
}

interface FindMoveAlertEvent {
  trackerId: string;
  trackerName: string;
  assetType: string;
  assetName: string;
  distanceM: number;
  elapsedSec: number;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  lastSeenAt: string;
}

function withFindCorsHeaders(req: Request): Record<string, string> {
  const base = buildCorsHeaders(req);
  const existing = String(base["Access-Control-Allow-Headers"] || "");
  if (!existing.toLowerCase().includes("x-find-token")) {
    base["Access-Control-Allow-Headers"] = existing
      ? `${existing}, x-find-token`
      : "authorization, x-client-info, apikey, content-type, x-find-token";
  }
  return base;
}

function handlePreflight(req: Request): Response | null {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: withFindCorsHeaders(req) });
  }
  return null;
}

function corsJson(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...withFindCorsHeaders(req),
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function requireEnv(name: string): string {
  const val = Deno.env.get(name)?.trim() || "";
  if (!val) throw new Error(`Missing required environment variable: ${name}`);
  return val;
}

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toHex(new Uint8Array(digest));
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function generateFindToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return "pmfh_" + toHex(bytes);
}

function cleanStr(v: unknown, maxLen: number): string {
  return String(v == null ? "" : v).trim().slice(0, maxLen);
}

function parseFiniteNum(v: unknown): number | null {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseBatteryPercent(v: unknown): number | null {
  if (v === "" || v == null) return null;
  let n: number;
  if (typeof v === "number") {
    n = v;
  } else {
    const cleaned = String(v).trim().replace(/%+$/, "").trim();
    if (!cleaned) return null;
    n = Number(cleaned);
  }
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n);
}

function isValidCoords(lat: number | null, lng: number | null): boolean {
  if (lat == null || lng == null) return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

function normalizeAssetType(v: unknown): TrackerItem["assetType"] {
  const s = cleanStr(v, 40).toLowerCase();
  if (s === "vehicle" || s === "machine" || s === "tool" || s === "material") {
    return s;
  }
  if (/^cat_[a-z0-9_-]{1,32}$/i.test(s)) {
    return s;
  }
  return "unlinked";
}

function cleanPhotoUrl(v: unknown): string {
  const s = cleanStr(v, 1200);
  if (!s || !/^https?:\/\//i.test(s)) return "";
  return s;
}

function cleanTrackerItem(raw: unknown): TrackerItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = cleanStr(r.id, 60);
  if (!id) return null;
  const lat = parseFiniteNum(r.lat);
  const lng = parseFiniteNum(r.lng);
  const valid = isValidCoords(lat, lng);
  const acc = parseFiniteNum(r.accuracy);
  const batt = parseBatteryPercent(r.battery);
  const lhLat = parseFiniteNum(r.lastHistoryLat);
  const lhLng = parseFiniteNum(r.lastHistoryLng);
  const lhValid = isValidCoords(lhLat, lhLng);
  const lastMoveDistanceM = parseFiniteNum(r.lastMoveDistanceM);
  const anchorLat = parseFiniteNum(r.anchorLat);
  const anchorLng = parseFiniteNum(r.anchorLng);
  const anchorValid = isValidCoords(anchorLat, anchorLng);
  const anchorRawLat = parseFiniteNum(r.anchorRawLat);
  const anchorRawLng = parseFiniteNum(r.anchorRawLng);
  const anchorRawValid = anchorValid && isValidCoords(anchorRawLat, anchorRawLng);
  const rawLat = parseFiniteNum(r.rawLat);
  const rawLng = parseFiniteNum(r.rawLng);
  const rawValid = isValidCoords(rawLat, rawLng);
  const rawAcc = knownAccuracy(parseFiniteNum(r.rawAccuracy));
  return {
    id,
    findDeviceId: cleanStr(r.findDeviceId, 120),
    findDeviceName: cleanStr(r.findDeviceName, 120),
    assetType: normalizeAssetType(r.assetType),
    assetId: cleanStr(r.assetId, 80),
    assetName: cleanStr(r.assetName, 120),
    icon: cleanStr(r.icon, 16),
    photo: cleanPhotoUrl(r.photo),
    shareUrl: cleanStr(r.shareUrl, 500),
    lat: valid ? lat : null,
    lng: valid ? lng : null,
    accuracy: acc != null && acc >= 0 && acc <= 100000 ? Math.round(acc * 10) / 10 : null,
    battery: batt != null && batt >= 0 && batt <= 100 ? Math.round(batt) : null,
    semanticLocation: cleanStr(r.semanticLocation, 120),
    lastSeenAt: cleanStr(r.lastSeenAt, 60),
    lastSyncedAt: cleanStr(r.lastSyncedAt, 60),
    lastHistoryLat: lhValid ? lhLat : null,
    lastHistoryLng: lhValid ? lhLng : null,
    lastHistoryAt: cleanStr(r.lastHistoryAt, 60),
    source: cleanStr(r.source, 40),
    memo: cleanStr(r.memo, 500),
    enabled: r.enabled !== false,
    archived: r.archived === true,
    archivedAt: cleanStr(r.archivedAt, 60),
    updatedBy: cleanStr(r.updatedBy, 60),
    stationary: r.stationary !== false,
    lastMoveDistanceM: lastMoveDistanceM != null && lastMoveDistanceM >= 0
      ? Math.round(lastMoveDistanceM * 10) / 10
      : null,
    lastMoveAlertAt: cleanStr(r.lastMoveAlertAt, 60),
    positionAt: cleanStr(r.positionAt, 60),
    lastSeenEstimated: r.lastSeenEstimated === true,
    anchorLat: anchorValid ? anchorLat : null,
    anchorLng: anchorValid ? anchorLng : null,
    anchorAt: anchorValid ? cleanStr(r.anchorAt, 60) : "",
    anchorRawLat: anchorRawValid ? anchorRawLat : null,
    anchorRawLng: anchorRawValid ? anchorRawLng : null,
    rawLat: rawValid ? rawLat : null,
    rawLng: rawValid ? rawLng : null,
    rawAccuracy: rawValid && rawAcc != null && rawAcc <= 100000 ? Math.round(rawAcc * 10) / 10 : null,
  };
}

function clampHistoryIntervalMinutes(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_HISTORY_INTERVAL_MINUTES;
  return Math.max(1, Math.min(60, Math.round(n)));
}

function clampHistoryMinDistanceM(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_HISTORY_MIN_DISTANCE_M;
  return Math.max(0, Math.min(500, Math.round(n)));
}

function trackerDisplayName(item: TrackerItem): string {
  return item.assetName || item.findDeviceName || item.findDeviceId || item.id;
}

function wasTrackerStationary(prev: TrackerItem): boolean {
  if (prev.stationary === false) return false;
  if (prev.lastMoveDistanceM != null && prev.lastMoveDistanceM >= STATIONARY_MAX_M) return false;
  return true;
}

function applyTrackerMotionState(
  prev: TrackerItem | null,
  lat: number,
  lng: number,
  seenAtMs: number,
  accuracy: number | null,
  nowMs: number,
  allowAlert: boolean,
): {
  stationary: boolean;
  lastMoveDistanceM: number | null;
  lastMoveAlertAt: string;
  alert: FindMoveAlertEvent | null;
} {
  const prevAlertAt = prev?.lastMoveAlertAt || "";
  if (!prev || !isValidCoords(prev.lat, prev.lng)) {
    return {
      stationary: true,
      lastMoveDistanceM: 0,
      lastMoveAlertAt: prevAlertAt,
      alert: null,
    };
  }

  const distM = calcDistanceMeters(prev.lat as number, prev.lng as number, lat, lng);
  const roundedDist = Math.round(distM * 10) / 10;
  const prevSeenMs = Date.parse(prev.lastSeenAt);
  const hasPrevSeen = Number.isFinite(prevSeenMs);
  if (hasPrevSeen && seenAtMs <= prevSeenMs) {
    return {
      stationary: prev.stationary !== false,
      lastMoveDistanceM: prev.lastMoveDistanceM,
      lastMoveAlertAt: prevAlertAt,
      alert: null,
    };
  }

  const stationary = distM < STATIONARY_MAX_M;
  let alert: FindMoveAlertEvent | null = null;
  const elapsedMs = hasPrevSeen ? (seenAtMs - prevSeenMs) : 0;
  const inWindow = elapsedMs > 0 && elapsedMs <= (SUDDEN_MOVE_WINDOW_MS + SUDDEN_MOVE_WINDOW_JITTER_MS);
  const accuracyTooCoarse = accuracy != null && accuracy >= SUDDEN_MOVE_MAX_ACCURACY_M;
  const withinAccuracyNoise = accuracy != null && distM <= accuracy;
  const lastAlertMs = Date.parse(prevAlertAt);
  const inCooldown = Number.isFinite(lastAlertMs) && (nowMs - lastAlertMs) < SUDDEN_MOVE_COOLDOWN_MS;

  if (
    allowAlert &&
    prev.enabled !== false &&
    wasTrackerStationary(prev) &&
    inWindow &&
    distM >= SUDDEN_MOVE_MIN_M &&
    !accuracyTooCoarse &&
    !withinAccuracyNoise &&
    !inCooldown
  ) {
    alert = {
      trackerId: prev.id,
      trackerName: trackerDisplayName(prev),
      assetType: prev.assetType,
      assetName: prev.assetName,
      distanceM: Math.round(distM),
      elapsedSec: Math.round(elapsedMs / 1000),
      fromLat: prev.lat as number,
      fromLng: prev.lng as number,
      toLat: lat,
      toLng: lng,
      lastSeenAt: new Date(seenAtMs).toISOString(),
    };
  }

  return {
    stationary: alert ? false : stationary,
    lastMoveDistanceM: roundedDist,
    lastMoveAlertAt: alert ? new Date(nowMs).toISOString() : prevAlertAt,
    alert,
  };
}

async function dispatchFindHubMoveAlertsBestEffort(
  orgId: string,
  events: FindMoveAlertEvent[],
): Promise<void> {
  if (!events.length) return;
  try {
    const supabaseUrl = requireEnv("SUPABASE_URL").replace(/\/+$/, "");
    const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
    const res = await fetch(`${supabaseUrl}/functions/v1/notifications-dispatch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        action: "dispatchFindHubMove",
        params: { orgId, events },
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.warn("find hub sudden-move notify failed:", res.status, text.slice(0, 300));
    }
  } catch (err) {
    console.warn(
      "find hub sudden-move notify error:",
      err instanceof Error ? err.message : String(err),
    );
  }
}

function clampRecordedAt(isoStr: string, nowIso: string): { iso: string; ms: number } {
  const nowMs = Date.parse(nowIso);
  const parsedMs = isoStr ? Date.parse(isoStr) : NaN;
  if (!Number.isFinite(parsedMs) || parsedMs > nowMs + MAX_FUTURE_SKEW_MS) {
    return { iso: nowIso, ms: nowMs };
  }
  return { iso: new Date(parsedMs).toISOString(), ms: parsedMs };
}

function shouldRecordHistory(
  prev: TrackerItem | null,
  lat: number,
  lng: number,
  recordedAtMs: number,
  cfg: WebhookConfig,
): boolean {
  if (!cfg.historyEnabled) return false;
  if (!prev || !isValidCoords(prev.lastHistoryLat, prev.lastHistoryLng) || !prev.lastHistoryAt) {
    return true;
  }
  const prevMs = Date.parse(prev.lastHistoryAt);
  if (!Number.isFinite(prevMs)) return true;
  if (recordedAtMs <= prevMs) return false;
  const effectiveIntervalMs = Math.max(
    0,
    cfg.historyIntervalMinutes * 60 * 1000 - HISTORY_JITTER_TOLERANCE_MS,
  );
  if (recordedAtMs - prevMs < effectiveIntervalMs) return false;
  const distM = calcDistanceMeters(prev.lastHistoryLat as number, prev.lastHistoryLng as number, lat, lng);
  return distM >= cfg.historyMinDistanceM;
}

function normalizeWebhookConfig(raw: unknown): WebhookConfig {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    tokenHash: cleanStr(src.tokenHash, 128),
    tokenPrefix: cleanStr(src.tokenPrefix, 24),
    webhookEnabled: src.webhookEnabled === true,
    lastWebhookAt: cleanStr(src.lastWebhookAt, 60),
    lastWebhookSource: cleanStr(src.lastWebhookSource, 60),
    lastWebhookCount: Math.max(0, Math.floor(Number(src.lastWebhookCount) || 0)),
    historyEnabled: src.historyEnabled !== false,
    historyIntervalMinutes: clampHistoryIntervalMinutes(src.historyIntervalMinutes),
    historyMinDistanceM: clampHistoryMinDistanceM(src.historyMinDistanceM),
  };
}

function toPublicWebhookMeta(cfg: WebhookConfig) {
  return {
    hasToken: !!cfg.tokenHash,
    tokenPrefix: cfg.tokenPrefix,
    webhookEnabled: cfg.webhookEnabled,
    lastWebhookAt: cfg.lastWebhookAt,
    lastWebhookSource: cfg.lastWebhookSource,
    lastWebhookCount: cfg.lastWebhookCount,
    historyEnabled: cfg.historyEnabled,
    historyIntervalMinutes: cfg.historyIntervalMinutes,
    historyMinDistanceM: cfg.historyMinDistanceM,
  };
}

async function resolveCaller(req: Request, jwtToken: string) {
  const supabaseUrl = requireEnv("SUPABASE_URL");
  const anonKey = requireEnv("SUPABASE_ANON_KEY");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${jwtToken}` } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser(jwtToken);
  if (userErr || !userData?.user) {
    throw new HttpError(401, "認証セッションが無効です");
  }

  const admin = createClient(supabaseUrl, serviceKey);
  const { data: memberships, error: memErr } = await admin
    .from("org_members")
    .select("org_id, role, display_name")
    .eq("auth_user_id", userData.user.id)
    .eq("is_active", true);
  if (memErr) throw new HttpError(500, "組織メンバー情報の取得に失敗しました");
  if (!memberships || memberships.length === 0) {
    throw new HttpError(403, "有効な所属組織が見つかりません");
  }

  return { admin, memberships: memberships as Membership[] };
}

function pickMembership(memberships: Membership[], requestedOrgId: string): Membership | null {
  if (requestedOrgId) return memberships.find((m) => m.org_id === requestedOrgId) || null;
  return memberships[0] || null;
}

async function readSetting(admin: SupabaseClient, orgId: string, key: string): Promise<unknown> {
  const { data, error } = await admin
    .from("org_settings")
    .select("value")
    .eq("org_id", orgId)
    .eq("setting_key", key)
    .limit(1);
  if (error) throw new Error(error.message);
  return data?.[0]?.value ?? null;
}

async function writeSetting(
  admin: SupabaseClient,
  orgId: string,
  key: string,
  value: unknown,
  updatedBy: string,
): Promise<void> {
  const { error } = await admin
    .from("org_settings")
    .upsert(
      {
        org_id: orgId,
        setting_key: key,
        value,
        updated_by: updatedBy,
      },
      { onConflict: "org_id,setting_key" },
    );
  if (error) throw new Error(error.message);
}

async function handleAdminAction(req: Request, jwtToken: string, body: Record<string, unknown>) {
  const action = cleanStr(body.action, 40);
  const params = (body.params && typeof body.params === "object")
    ? (body.params as Record<string, unknown>)
    : {};
  const requestedOrgId = cleanStr(params.orgId, 60);

  const { admin, memberships } = await resolveCaller(req, jwtToken);
  const membership = await resolveTargetOrgMembership(admin, memberships, requestedOrgId);
  if (!membership) throw new HttpError(403, "指定された組織へのアクセス権がありません");
  if (membership.role !== "developer" && membership.role !== "owner" && membership.role !== "admin") {
    throw new HttpError(403, "開発者・オーナーまたは管理者の役割が必要です");
  }

  const orgId = membership.org_id;
  const actor = cleanStr(membership.display_name, 60) || "admin";
  const current = normalizeWebhookConfig(await readSetting(admin, orgId, WEBHOOK_KEY));

  if (action === "status") {
    return corsJson(req, {
      status: "success",
      ok: true,
      data: toPublicWebhookMeta(current),
    });
  }

  if (action === "rotateToken") {
    const token = generateFindToken();
    const tokenHash = await sha256Hex(token);
    const tokenPrefix = token.slice(0, 12);
    const next: WebhookConfig = {
      ...current,
      tokenHash,
      tokenPrefix,
      webhookEnabled: true,
    };
    await writeSetting(admin, orgId, WEBHOOK_KEY, next, actor);
    return corsJson(req, {
      status: "success",
      ok: true,
      data: {
        token,
        ...toPublicWebhookMeta(next),
      },
    });
  }

  if (action === "setEnabled") {
    const next: WebhookConfig = {
      ...current,
      webhookEnabled: params.enabled === true,
    };
    await writeSetting(admin, orgId, WEBHOOK_KEY, next, actor);
    return corsJson(req, {
      status: "success",
      ok: true,
      data: toPublicWebhookMeta(next),
    });
  }

  if (action === "setHistorySettings") {
    const next: WebhookConfig = {
      ...current,
      historyEnabled: params.historyEnabled !== false,
      historyIntervalMinutes: clampHistoryIntervalMinutes(params.historyIntervalMinutes),
      historyMinDistanceM: clampHistoryMinDistanceM(params.historyMinDistanceM),
    };
    await writeSetting(admin, orgId, WEBHOOK_KEY, next, actor);
    return corsJson(req, {
      status: "success",
      ok: true,
      data: toPublicWebhookMeta(next),
    });
  }

  throw new HttpError(400, "不明なアクションです");
}

function normalizeIsoTimestamp(raw: unknown, fallbackIso: string): string {
  if (raw == null || raw === "") return fallbackIso;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? fallbackIso : d.toISOString();
  }
  const s = cleanStr(raw, 60);
  if (!s) return fallbackIso;
  if (/^\d{10,13}(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    const ms = n < 1e12 ? n * 1000 : n;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? fallbackIso : d.toISOString();
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString();
}

interface IncomingDevice {
  findDeviceId: string;
  findDeviceName: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  battery: number | null;
  lastSeenAt: string;
  lastSeenEstimated: boolean;
  semanticLocation: string;
  shareUrl: string;
  source: string;
}

function parseIncomingPayload(body: Record<string, unknown>, nowIso: string): {
  source: string;
  devices: IncomingDevice[];
  skipped: number;
} {
  const topSource = cleanStr(body.source, 40) || "webhook";
  let rawList: unknown[] = [];
  let defaultSource = topSource;

  if (Array.isArray(body.devices)) {
    rawList = body.devices;
  } else if (body._type === "location") {
    defaultSource = cleanStr(body.source, 40) || "owntracks";
    rawList = [{
      deviceId: body.tid ?? body.topic ?? body.deviceId,
      deviceName: body.name ?? body.deviceName ?? body.tid,
      lat: body.lat,
      lng: body.lon ?? body.lng ?? body.longitude,
      accuracy: body.acc ?? body.accuracy,
      battery: body.batt ?? body.battery,
      lastSeenAt: body.tst != null ? Number(body.tst) : body.lastSeenAt,
      semanticLocation: body.inregions && Array.isArray(body.inregions) ? body.inregions[0] : "",
      source: defaultSource,
    }];
  } else {
    rawList = [body];
  }

  const devices: IncomingDevice[] = [];
  let skipped = 0;
  const limit = Math.min(rawList.length, MAX_DEVICES_PER_REQ);
  if (rawList.length > MAX_DEVICES_PER_REQ) {
    skipped += rawList.length - MAX_DEVICES_PER_REQ;
  }

  for (let i = 0; i < limit; i++) {
    const entry = rawList[i];
    if (!entry || typeof entry !== "object") {
      skipped++;
      continue;
    }
    const r = entry as Record<string, unknown>;
    const lat = parseFiniteNum(r.lat ?? r.latitude);
    const lng = parseFiniteNum(r.lng ?? r.lon ?? r.longitude);
    if (!isValidCoords(lat, lng)) {
      skipped++;
      continue;
    }
    const findDeviceId = cleanStr(r.deviceId ?? r.findDeviceId ?? r.id ?? r.tid, 120);
    const findDeviceName = cleanStr(r.deviceName ?? r.findDeviceName ?? r.name, 120);
    if (!findDeviceId && !findDeviceName) {
      skipped++;
      continue;
    }
    const acc = knownAccuracy(parseFiniteNum(r.accuracy ?? r.acc));
    const batt = parseBatteryPercent(r.battery ?? r.batt ?? r.batteryLevel);
    devices.push({
      findDeviceId,
      findDeviceName,
      lat: lat as number,
      lng: lng as number,
      accuracy: acc != null && acc <= 100000 ? Math.round(acc * 10) / 10 : null,
      battery: batt,
      lastSeenAt: normalizeIsoTimestamp(r.lastSeenAt ?? r.timestamp ?? r.tst, nowIso),
      lastSeenEstimated: r.lastSeenEstimated === true,
      semanticLocation: cleanStr(r.semanticLocation ?? r.locationName, 120),
      shareUrl: cleanStr(r.shareUrl, 500),
      source: cleanStr(r.source, 40) || defaultSource,
    });
  }

  return { source: defaultSource, devices, skipped };
}

async function syncAssetCoordsBestEffort(
  admin: SupabaseClient,
  orgId: string,
  assetType: string,
  assetId: string,
  lat: number,
  lng: number,
): Promise<void> {
  if (!assetId || (assetType !== "vehicle" && assetType !== "machine")) return;
  const table = assetType === "vehicle" ? "vehicles" : "machines";
  try {
    const byLegacy = await admin
      .from(table)
      .update({ lat, lng })
      .eq("org_id", orgId)
      .eq("legacy_id", assetId)
      .select("id");
    if (!byLegacy.error && byLegacy.data && byLegacy.data.length > 0) return;
    if (UUID_RE.test(assetId)) {
      await admin
        .from(table)
        .update({ lat, lng })
        .eq("org_id", orgId)
        .eq("id", assetId);
    }
  } catch {
    // 座標同期はベストエフォート
  }
}

async function handleWebhookIngest(req: Request, findToken: string, body: Record<string, unknown>) {
  const supabaseUrl = requireEnv("SUPABASE_URL");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const admin = createClient(supabaseUrl, serviceKey);

  const tokenHash = await sha256Hex(findToken);
  const { data: cfgRows, error: cfgErr } = await admin
    .from("org_settings")
    .select("org_id, value")
    .eq("setting_key", WEBHOOK_KEY);
  if (cfgErr) throw new HttpError(500, "Webhook設定の照合に失敗しました");

  let matchedOrgId = "";
  let matchedConfig: WebhookConfig | null = null;
  for (const row of cfgRows || []) {
    const cfg = normalizeWebhookConfig(row.value);
    if (cfg.tokenHash && constantTimeEqualHex(cfg.tokenHash, tokenHash)) {
      matchedOrgId = String(row.org_id || "");
      matchedConfig = cfg;
      break;
    }
  }

  if (!matchedOrgId || !matchedConfig) {
    throw new HttpError(401, "同期トークンが無効です");
  }
  if (!matchedConfig.webhookEnabled) {
    throw new HttpError(403, "この組織の自動同期 Webhook は無効になっています");
  }

  const nowIso = new Date().toISOString();
  const parsed = parseIncomingPayload(body, nowIso);

  const trackersRaw = await readSetting(admin, matchedOrgId, TRACKERS_KEY);
  const rawItems = (trackersRaw && typeof trackersRaw === "object" && Array.isArray((trackersRaw as Record<string, unknown>).items))
    ? ((trackersRaw as Record<string, unknown>).items as unknown[])
    : [];

  const items: TrackerItem[] = [];
  for (const r of rawItems) {
    const cleaned = cleanTrackerItem(r);
    if (cleaned) items.push(cleaned);
  }

  let updated = 0;
  let created = 0;
  let skipped = parsed.skipped;
  let historySaved = 0;
  const pendingMoveAlerts: FindMoveAlertEvent[] = [];
  const assetSyncTargets: Array<{ assetType: string; assetId: string; lat: number; lng: number }> = [];
  const pendingHistory: Array<{
    trackerId: string;
    lat: number;
    lng: number;
    recordedAt: string;
    row: Record<string, unknown>;
  }> = [];
  const pendingHistoryKeys = new Set<string>();

  for (const dev of parsed.devices) {
    let idx = -1;
    if (dev.findDeviceId) {
      idx = items.findIndex((it) => it.findDeviceId && it.findDeviceId === dev.findDeviceId);
    }
    if (idx < 0 && dev.findDeviceName) {
      idx = items.findIndex((it) => it.findDeviceName && it.findDeviceName.trim() === dev.findDeviceName);
    }

    const rec = clampRecordedAt(dev.lastSeenAt, nowIso);

    if (idx >= 0) {
      const prev = items[idx];
      const prevSeenMs = Date.parse(prev.lastSeenAt);
      const hasPrevSeen = Number.isFinite(prevSeenMs);
      // 測位時刻が推定値で座標も前回と同じなら、新しい測位ではない
      const isRepeatedReading = dev.lastSeenEstimated && hasPrevSeen &&
        prev.rawLat === dev.lat && prev.rawLng === dev.lng;
      const isOlderReading = (hasPrevSeen && rec.ms < prevSeenMs) || isRepeatedReading;

      if (isOlderReading) {
        items[idx] = {
          ...prev,
          findDeviceId: prev.findDeviceId || dev.findDeviceId,
          findDeviceName: prev.findDeviceName || dev.findDeviceName,
          shareUrl: prev.shareUrl || dev.shareUrl,
          battery: dev.battery != null ? dev.battery : prev.battery,
          lastSyncedAt: nowIso,
          source: dev.source || prev.source || "webhook",
          updatedBy: "webhook",
        };
        updated++;
        continue;
      }

      const pos = resolvePosition(prev, {
        lat: dev.lat,
        lng: dev.lng,
        accuracy: dev.accuracy,
        seenAtMs: rec.ms,
      });
      const measured = {
        lat: pos.lat,
        lng: pos.lng,
        accuracy: pos.accuracy,
        positionAt: pos.positionAt,
        semanticLocation: pos.mode === "held"
          ? prev.semanticLocation
          : (dev.semanticLocation || prev.semanticLocation),
        lastSeenEstimated: dev.lastSeenEstimated,
        rawLat: dev.lat,
        rawLng: dev.lng,
        rawAccuracy: dev.accuracy,
      };

      if (prev.archived === true) {
        items[idx] = {
          ...prev,
          findDeviceId: prev.findDeviceId || dev.findDeviceId,
          findDeviceName: prev.findDeviceName || dev.findDeviceName,
          shareUrl: prev.shareUrl || dev.shareUrl,
          ...measured,
          battery: dev.battery != null ? dev.battery : prev.battery,
          lastSeenAt: rec.iso,
          lastSyncedAt: nowIso,
          source: dev.source || "webhook",
          enabled: false,
          archived: true,
          archivedAt: prev.archivedAt || nowIso,
          updatedBy: "webhook",
        };
        updated++;
        continue;
      }

      const motion = applyTrackerMotionState(
        prev,
        pos.lat,
        pos.lng,
        rec.ms,
        dev.accuracy,
        Date.parse(nowIso),
        true,
      );
      const next: TrackerItem = {
        ...prev,
        findDeviceId: prev.findDeviceId || dev.findDeviceId,
        findDeviceName: prev.findDeviceName || dev.findDeviceName,
        shareUrl: prev.shareUrl || dev.shareUrl,
        ...measured,
        battery: dev.battery != null ? dev.battery : prev.battery,
        lastSeenAt: rec.iso,
        lastSyncedAt: nowIso,
        lastHistoryLat: prev.lastHistoryLat,
        lastHistoryLng: prev.lastHistoryLng,
        lastHistoryAt: prev.lastHistoryAt,
        source: dev.source || "webhook",
        updatedBy: "webhook",
        stationary: motion.stationary,
        lastMoveDistanceM: motion.lastMoveDistanceM,
        lastMoveAlertAt: motion.lastMoveAlertAt,
      };
      items[idx] = next;
      updated++;
      if (motion.alert) pendingMoveAlerts.push(motion.alert);
      if ((next.assetType === "vehicle" || next.assetType === "machine") && next.assetId) {
        assetSyncTargets.push({
          assetType: next.assetType,
          assetId: next.assetId,
          lat: pos.lat,
          lng: pos.lng,
        });
      }
      const dedupKey = `${next.id}::${rec.iso}`;
      if (!pendingHistoryKeys.has(dedupKey) && shouldRecordHistory(prev, pos.lat, pos.lng, rec.ms, matchedConfig)) {
        pendingHistoryKeys.add(dedupKey);
        pendingHistory.push({
          trackerId: next.id,
          lat: pos.lat,
          lng: pos.lng,
          recordedAt: rec.iso,
          row: {
            org_id: matchedOrgId,
            tracker_id: next.id,
            find_device_id: next.findDeviceId,
            tracker_name: next.assetName || next.findDeviceName || next.findDeviceId || next.id,
            asset_type: next.assetType,
            asset_id: next.assetId,
            lat: pos.lat,
            lng: pos.lng,
            accuracy: next.accuracy,
            battery: next.battery,
            semantic_location: next.semanticLocation,
            source: next.source || "webhook",
            recorded_at: rec.iso,
            synced_at: nowIso,
          },
        });
      }
    } else if (items.length < MAX_TRACKERS_PER_ORG) {
      const createdItem: TrackerItem = {
        id: "fh_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12),
        findDeviceId: dev.findDeviceId,
        findDeviceName: dev.findDeviceName || dev.findDeviceId,
        assetType: "unlinked",
        assetId: "",
        assetName: "",
        icon: "",
        photo: "",
        shareUrl: dev.shareUrl,
        lat: dev.lat,
        lng: dev.lng,
        accuracy: dev.accuracy,
        battery: dev.battery,
        semanticLocation: dev.semanticLocation,
        lastSeenAt: rec.iso,
        lastSyncedAt: nowIso,
        lastHistoryLat: null,
        lastHistoryLng: null,
        lastHistoryAt: "",
        source: dev.source || "webhook",
        memo: "",
        enabled: true,
        archived: false,
        archivedAt: "",
        updatedBy: "webhook",
        stationary: true,
        lastMoveDistanceM: 0,
        lastMoveAlertAt: "",
        positionAt: rec.iso,
        lastSeenEstimated: dev.lastSeenEstimated,
        anchorLat: null,
        anchorLng: null,
        anchorAt: "",
        anchorRawLat: null,
        anchorRawLng: null,
        rawLat: dev.lat,
        rawLng: dev.lng,
        rawAccuracy: dev.accuracy,
      };
      items.unshift(createdItem);
      created++;
      const dedupKey = `${createdItem.id}::${rec.iso}`;
      if (!pendingHistoryKeys.has(dedupKey) && shouldRecordHistory(null, dev.lat, dev.lng, rec.ms, matchedConfig)) {
        pendingHistoryKeys.add(dedupKey);
        pendingHistory.push({
          trackerId: createdItem.id,
          lat: dev.lat,
          lng: dev.lng,
          recordedAt: rec.iso,
          row: {
            org_id: matchedOrgId,
            tracker_id: createdItem.id,
            find_device_id: createdItem.findDeviceId,
            tracker_name: createdItem.findDeviceName || createdItem.findDeviceId || createdItem.id,
            asset_type: createdItem.assetType,
            asset_id: createdItem.assetId,
            lat: dev.lat,
            lng: dev.lng,
            accuracy: createdItem.accuracy,
            battery: createdItem.battery,
            semantic_location: createdItem.semanticLocation,
            source: createdItem.source || "webhook",
            recorded_at: rec.iso,
            synced_at: nowIso,
          },
        });
      }
    } else {
      skipped++;
    }
  }

  // 履歴バッチ保存（マイグレーション未適用時でも現在位置更新は壊さない）
  if (pendingHistory.length > 0) {
    try {
      const { error: histErr } = await admin
        .from("find_hub_location_history")
        .upsert(
          pendingHistory.map((h) => h.row),
          { onConflict: "org_id,tracker_id,recorded_at", ignoreDuplicates: true },
        );
      if (histErr) {
        console.warn("find_hub_location_history upsert warning:", histErr.message);
      } else {
        const latestAnchor = new Map<string, { lat: number; lng: number; recordedAt: string }>();
        for (const h of pendingHistory) {
          latestAnchor.set(h.trackerId, { lat: h.lat, lng: h.lng, recordedAt: h.recordedAt });
        }
        for (let i = 0; i < items.length; i++) {
          const anchor = latestAnchor.get(items[i].id);
          if (anchor) {
            items[i] = {
              ...items[i],
              lastHistoryLat: anchor.lat,
              lastHistoryLng: anchor.lng,
              lastHistoryAt: anchor.recordedAt,
            };
          }
        }
        historySaved = pendingHistory.length;
      }
    } catch (histEx) {
      console.warn("find_hub_location_history upsert error:", histEx instanceof Error ? histEx.message : String(histEx));
    }
  }

  if (updated > 0 || created > 0) {
    await writeSetting(admin, matchedOrgId, TRACKERS_KEY, { items }, "webhook");
  }

  for (const t of assetSyncTargets) {
    await syncAssetCoordsBestEffort(admin, matchedOrgId, t.assetType, t.assetId, t.lat, t.lng);
  }

  await dispatchFindHubMoveAlertsBestEffort(matchedOrgId, pendingMoveAlerts);

  const nextWebhookCfg: WebhookConfig = {
    ...matchedConfig,
    lastWebhookAt: nowIso,
    lastWebhookSource: parsed.source,
    lastWebhookCount: updated + created,
  };
  await writeSetting(admin, matchedOrgId, WEBHOOK_KEY, nextWebhookCfg, "webhook");

  return corsJson(req, {
    status: "success",
    ok: true,
    updated,
    created,
    skipped,
    historySaved,
    suddenMoveAlerts: pendingMoveAlerts.length,
    syncedAt: nowIso,
  });
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    const methodMsg = "POST メソッドのみ対応しています";
    return corsJson(req, { status: "error", ok: false, error: methodMsg, message: methodMsg }, 405);
  }

  try {
    const xFindToken = cleanStr(req.headers.get("X-Find-Token"), 200);
    const authHeader = cleanStr(req.headers.get("Authorization"), 4000);
    const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();

    let body: Record<string, unknown> = {};
    try {
      const parsed = await req.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      throw new HttpError(400, "JSON ボディの解析に失敗しました");
    }

    if (xFindToken) {
      return await handleWebhookIngest(req, xFindToken, body);
    }
    if (bearer.startsWith("pmfh_")) {
      return await handleWebhookIngest(req, bearer, body);
    }
    if (bearer) {
      return await handleAdminAction(req, bearer, body);
    }

    throw new HttpError(401, "認証トークン（JWT または X-Find-Token）が必要です");
  } catch (err) {
    if (err instanceof HttpError) {
      return corsJson(req, { status: "error", ok: false, error: err.message, message: err.message }, err.status);
    }
    const msg = (err instanceof Error ? err.message : String(err)) || "内部エラーが発生しました";
    return corsJson(req, { status: "error", ok: false, error: msg, message: msg }, 500);
  }
});
