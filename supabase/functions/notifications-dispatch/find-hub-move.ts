/**
 * Find Hub 急移動通知ルール
 * 静止位置から 5 分以内に 100m 以上動いたタグを通知する。
 */

export const FIND_HUB_MOVE_RULE_KEY = "find_hub_sudden_move";
export const FIND_HUB_MOVE_DISTANCE_M = 100;
export const FIND_HUB_MOVE_WINDOW_MINUTES = 5;
export const FIND_HUB_MOVE_STATIONARY_M = 25;
export const FIND_HUB_MOVE_COOLDOWN_MINUTES = 15;

export interface FindHubSuddenMoveCondition {
  minDistanceM: number;
  windowMinutes: number;
  stationaryMaxM: number;
  cooldownMinutes: number;
}

export interface FindHubSuddenMoveSchedule {
  times: string[];
  daysOfWeek: number[];
}

export interface FindHubSuddenMoveRule {
  key: "find_hub_sudden_move";
  name: string;
  description: string;
  enabled: boolean;
  condition: FindHubSuddenMoveCondition;
  schedule: FindHubSuddenMoveSchedule;
  channels: {
    inApp: boolean;
    email: boolean;
    webPush: boolean;
    line: boolean;
    webhook: boolean;
  };
  recipients: {
    mode: "all" | "admins" | "selected";
    memberIds: string[];
    extraEmails: string[];
  };
}

export interface FindHubMoveEvent {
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

export function buildDefaultFindHubMoveRule(): FindHubSuddenMoveRule {
  return {
    key: "find_hub_sudden_move",
    name: "Find急移動アラート",
    description: "Findタグが静止位置から5分以内に100m以上動いたときに通知します",
    enabled: true,
    condition: {
      minDistanceM: FIND_HUB_MOVE_DISTANCE_M,
      windowMinutes: FIND_HUB_MOVE_WINDOW_MINUTES,
      stationaryMaxM: FIND_HUB_MOVE_STATIONARY_M,
      cooldownMinutes: FIND_HUB_MOVE_COOLDOWN_MINUTES,
    },
    schedule: {
      times: [],
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    },
    channels: { inApp: true, email: false, webPush: true, line: false, webhook: false },
    recipients: { mode: "all", memberIds: [], extraEmails: [] },
  };
}

export function normalizeFindHubMoveRule(
  raw: unknown,
  normalizeCommonFn: (r: Record<string, unknown>, fallback: FindHubSuddenMoveRule) => {
    channels: FindHubSuddenMoveRule["channels"];
    recipients: FindHubSuddenMoveRule["recipients"];
  },
  oneLineFn: (raw: unknown, maxLen?: number) => string,
): FindHubSuddenMoveRule {
  const fallback = buildDefaultFindHubMoveRule();
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const common = normalizeCommonFn(r, fallback);
  return {
    key: "find_hub_sudden_move",
    name: oneLineFn(r.name, 80) || fallback.name,
    description: oneLineFn(r.description, 200) || fallback.description,
    enabled: typeof r.enabled === "boolean" ? r.enabled : fallback.enabled,
    condition: { ...fallback.condition },
    schedule: {
      times: [],
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    },
    channels: {
      ...common.channels,
      email: typeof (r.channels && typeof r.channels === "object"
        ? (r.channels as Record<string, unknown>).email
        : undefined) === "boolean"
        ? Boolean((r.channels as Record<string, unknown>).email)
        : fallback.channels.email,
    },
    recipients: common.recipients,
  };
}

function asFiniteNumber(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function parseFindHubMoveEvents(raw: unknown): FindHubMoveEvent[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: FindHubMoveEvent[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const trackerId = String(r.trackerId || "").trim().slice(0, 60);
    const distanceM = asFiniteNumber(r.distanceM);
    const elapsedSec = asFiniteNumber(r.elapsedSec);
    const fromLat = asFiniteNumber(r.fromLat);
    const fromLng = asFiniteNumber(r.fromLng);
    const toLat = asFiniteNumber(r.toLat);
    const toLng = asFiniteNumber(r.toLng);
    if (!trackerId || distanceM == null || elapsedSec == null) continue;
    if (fromLat == null || fromLng == null || toLat == null || toLng == null) continue;
    out.push({
      trackerId,
      trackerName: String(r.trackerName || r.assetName || trackerId).trim().slice(0, 120) || trackerId,
      assetType: String(r.assetType || "unlinked").trim().slice(0, 20),
      assetName: String(r.assetName || "").trim().slice(0, 120),
      distanceM: Math.round(distanceM),
      elapsedSec: Math.max(0, Math.round(elapsedSec)),
      fromLat,
      fromLng,
      toLat,
      toLng,
      lastSeenAt: String(r.lastSeenAt || "").trim().slice(0, 60),
    });
    if (out.length >= 50) break;
  }
  return out;
}

export function composeFindHubMoveContent(event: FindHubMoveEvent) {
  const name = event.assetName || event.trackerName || "Findタグ";
  const mins = Math.max(1, Math.round(event.elapsedSec / 60));
  const dist = Math.max(0, Math.round(event.distanceM));
  const title = `📡 Find急移動: ${name}`;
  const body = `${name} が静止位置から約${mins}分で ${dist}m 移動しました`;
  return {
    title,
    inAppBody: body,
    pushBody: body,
    emailSubject: title,
    emailText: body,
  };
}
