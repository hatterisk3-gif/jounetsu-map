/**
 * notifications-dispatch: 気象アラート等の通知設定・判定・配信 (Supabase Edge Function)
 *
 * actions (JWT認証):
 *   status / getConfig  … 通知設定、メンバー、圃場重心、チャネル状態、自分のPush登録状態、配信履歴を取得
 *   saveConfig          … 通知設定を org_settings (notification_settings) へ保存（管理者のみ）
 *   registerPush        … ログイン中メンバーの Web Push 購読情報を保存
 *   unregisterPush      … ログイン中メンバーの Web Push 購読情報を無効化
 *   checkNow            … 指定設定で明日の予報を判定（params.dispatch=true かつ管理者なら手動配信）
 *   sendTest            … 実行者本人へ選択チャネルのテスト通知を送信
 *
 * action (x-cron-secret 認証):
 *   cronDispatch        … 毎時実行用。現在JST時刻・曜日に一致する有効ルールを全組織で判定し配信
 *
 * action (service role 認証):
 *   dispatchFindHubMove … Find Hub 位置受信時の急移動通知
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";
import { resolveTargetOrgMembership } from "../_shared/org-access.ts";
import { oneLine, resolveMailProvider, sendMail } from "../_shared/mailer.ts";
import { resolveVapidConfig, sendWebPush, type VapidConfig } from "../_shared/webpush.ts";
import { type FcmConfig, resolveFcmConfig, sendFcmPush } from "../_shared/fcm.ts";
import {
  buildDefaultMarketSurgeRule,
  composeMarketSurgeContent,
  evaluateMarketPriceSurge,
  loadFarmCropNames,
  type MarketPriceSurgeRule,
  normalizeMarketSurgeRule,
  resolveMarketForOrg,
} from "./market-surge.ts";
import {
  buildDefaultFindHubMoveRule,
  composeFindHubMoveContent,
  FIND_HUB_MOVE_RULE_KEY,
  type FindHubMoveEvent,
  type FindHubSuddenMoveRule,
  normalizeFindHubMoveRule,
  parseFindHubMoveEvents,
} from "./find-hub-move.ts";
import {
  buildDefaultDailyEveningRule,
  buildDefaultDailyMorningRule,
  buildDefaultGrowthAlertRule,
  composeGrowthAlertContent,
  computeDailyTimeMatchesInWindow,
  DAILY_EVENING_SUMMARY_RULE_KEY,
  DAILY_MORNING_BRIEF_RULE_KEY,
  type DailyEveningSummaryRule,
  type DailyMorningBriefRule,
  evaluateDailyEveningSummary,
  evaluateDailyMorningBrief,
  GROWTH_ALERT_RULE_KEY,
  GROWTH_CHECK_KEY_SET,
  GROWTH_CHECK_MAP,
  type GrowthAlertRule,
  type GrowthCheckKey,
  normalizeDailyEveningRule,
  normalizeDailyMorningRule,
  normalizeGrowthAlertRule,
  resolveVarietyForFieldCrop,
} from "./daily-summary.ts";
import {
  buildDefaultPhotoAnomalyRule,
  composePhotoAnomalyContent,
  evaluatePhotoAnomalyWithDecision,
  normalizePhotoAnomalyRule,
  PHOTO_ANOMALY_CATEGORY_LABELS,
  PHOTO_ANOMALY_RULE_KEY,
  type PhotoAnomalyAlertRule,
} from "./photo-anomaly.ts";
import {
  ATTENDANCE_MISSING_RULE_KEY,
  type AttendanceMissingRule,
  buildDefaultAttendanceMissingRule,
  buildDefaultClockOutMissingRule,
  CLOCK_OUT_MISSING_RULE_KEY,
  type ClockOutMissingRule,
  composeAttendanceMissingManagerContent,
  composeAttendanceMissingSelfContent,
  composeClockOutMissingManagerContent,
  composeClockOutMissingSelfContent,
  evaluateAttendanceMissing,
  evaluateClockOutMissing,
  normalizeAttendanceMissingRule,
  normalizeClockOutMissingRule,
  type OpenClockInMember,
} from "./attendance-missing.ts";

const SETTINGS_KEY = "notification_settings";
const PERSONAL_SETTINGS_PREFIX = "notification_personal:";
const SHIPPING_DEADLINES_KEY = "shipping_deadlines";
const DEFAULT_SENDER_NAME = "情熱MAP 通知";
const APP_URL_FALLBACK = "/worker.html?openNotice=weather";
const APP_URL_REMINDER = "/worker.html?openNotice=reminder";
const APP_URL_SHIPPING_DEADLINE = "/schedule.html";
const APP_URL_MARKET = "/worker.html?openNotice=market";
const APP_URL_FIND_MOVE = "/worker.html";
const APP_URL_GROWTH = "/worker.html?openNotice=growth";
const APP_URL_DAILY_MORNING = "/schedule.html";
const APP_URL_DAILY_EVENING = "/worker.html?openNotice=daily_report";
const APP_URL_PHOTO_ANOMALY = "/worker.html?openNotice=photo_anomaly";
const APP_URL_ATTENDANCE_MISSING = "/worker.html?openNotice=attendance_missing";
const APP_URL_CLOCK_OUT_MISSING = "/worker.html?openNotice=clock_out_missing";
const FCM_ENDPOINT_PREFIX = "fcm:";
const EMAIL_RE = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/;

function rewritePushUrlForApp(rawUrl: string, appId: string, ruleKey?: string): string {
  const url = String(rawUrl || "").trim() || APP_URL_FALLBACK;
  if (appId !== "com.jounetsumap.guide") {
    return url;
  }
  if (url.startsWith("/worker.html")) {
    return "/jmguide.html" + url.slice("/worker.html".length);
  }
  if (url.startsWith("/schedule.html")) {
    return ruleKey === DAILY_MORNING_BRIEF_RULE_KEY
      ? "/jmguide.html?openNotice=daily_report"
      : (ruleKey === ATTENDANCE_MISSING_RULE_KEY
        ? "/jmguide.html?openNotice=attendance_missing"
        : (ruleKey === CLOCK_OUT_MISSING_RULE_KEY
          ? "/jmguide.html?openNotice=clock_out_missing"
          : "/jmguide.html?openNotice=reminder"));
  }
  return url;
}

async function sendPushToSubscription(
  vapid: VapidConfig | null,
  fcm: FcmConfig | null,
  sub: { endpoint: string; p256dh: string; auth_secret: string },
  payload: {
    title: string;
    body: string;
    icon?: string;
    badge?: string;
    tag?: string;
    url?: string;
    renotify?: boolean;
    data?: Record<string, unknown>;
  },
): Promise<{ ok: boolean; status: number; expired?: boolean; skipped?: boolean; error?: string }> {
  const endpoint = String(sub.endpoint || "");
  if (endpoint.startsWith(FCM_ENDPOINT_PREFIX)) {
    if (!fcm) {
      return { ok: false, status: 0, skipped: true, error: "FCM_SERVICE_ACCOUNT_JSON が未設定です" };
    }
    const token = endpoint.slice(FCM_ENDPOINT_PREFIX.length);
    const appId = String(sub.auth_secret || "com.jounetsumap.worker");
    const ruleKey = payload.data && typeof payload.data.ruleKey === "string" ? payload.data.ruleKey : undefined;
    const adjustedUrl = rewritePushUrlForApp(payload.url || APP_URL_FALLBACK, appId, ruleKey);
    return await sendFcmPush(fcm, token, {
      title: payload.title,
      body: payload.body,
      tag: payload.tag,
      url: adjustedUrl,
      renotify: payload.renotify,
      data: payload.data,
    });
  }
  if (!vapid) {
    return { ok: false, status: 0, skipped: true, error: "VAPID鍵が未設定です" };
  }
  return await sendWebPush(vapid, sub, payload);
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface Membership {
  id: string;
  org_id: string;
  role: string;
  display_name: string | null;
  email: string | null;
  department: string | null;
  location: string | null;
}

interface RainCondition {
  minRainMm: number;
  minProbPct: number;
  dayOffset: number;
}

interface HouseVentilationCondition {
  openTempC: number;
  closeTempC: number;
  sustainMinutes: number;
  forecastEnabled: boolean;
  forecastLeadMinutes: number;
  forecastMarginC: number;
  cooldownMinutes: number;
  houseFieldIds: string[];
}

interface RainSchedule {
  times: string[];
  daysOfWeek: number[];
}

interface HouseVentilationSchedule {
  activeStartHour: number;
  activeEndHour: number;
  checkIntervalMinutes: number;
  daysOfWeek: number[];
}

interface BaseNotificationRule {
  key: string;
  name: string;
  description: string;
  enabled: boolean;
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

interface RainNotificationRule extends BaseNotificationRule {
  condition: RainCondition;
  schedule: RainSchedule;
}

interface HouseVentilationRule extends BaseNotificationRule {
  key: "house_ventilation";
  condition: HouseVentilationCondition;
  schedule: HouseVentilationSchedule;
}

type NotificationRule =
  | RainNotificationRule
  | HouseVentilationRule
  | MarketPriceSurgeRule
  | FindHubSuddenMoveRule
  | GrowthAlertRule
  | DailyMorningBriefRule
  | DailyEveningSummaryRule
  | PhotoAnomalyAlertRule
  | AttendanceMissingRule
  | ClockOutMissingRule;

function isHouseVentilationRule(rule: NotificationRule): rule is HouseVentilationRule {
  return rule.key === "house_ventilation";
}

function isMarketPriceSurgeRule(rule: NotificationRule): rule is MarketPriceSurgeRule {
  return rule.key === "market_price_surge";
}

function isFindHubSuddenMoveRule(rule: NotificationRule): rule is FindHubSuddenMoveRule {
  return rule.key === FIND_HUB_MOVE_RULE_KEY;
}

function isGrowthAlertRule(rule: NotificationRule): rule is GrowthAlertRule {
  return rule.key === GROWTH_ALERT_RULE_KEY;
}

function isDailyMorningBriefRule(rule: NotificationRule): rule is DailyMorningBriefRule {
  return rule.key === DAILY_MORNING_BRIEF_RULE_KEY;
}

function isDailyEveningSummaryRule(rule: NotificationRule): rule is DailyEveningSummaryRule {
  return rule.key === DAILY_EVENING_SUMMARY_RULE_KEY;
}

function isPhotoAnomalyAlertRule(rule: NotificationRule): rule is PhotoAnomalyAlertRule {
  return rule.key === PHOTO_ANOMALY_RULE_KEY;
}

function isAttendanceMissingRule(rule: NotificationRule): rule is AttendanceMissingRule {
  return rule.key === ATTENDANCE_MISSING_RULE_KEY;
}

function isClockOutMissingRule(rule: NotificationRule): rule is ClockOutMissingRule {
  return rule.key === CLOCK_OUT_MISSING_RULE_KEY;
}

function isRainRule(rule: NotificationRule): rule is RainNotificationRule {
  return rule.key !== "house_ventilation" && rule.key !== "market_price_surge" &&
    rule.key !== FIND_HUB_MOVE_RULE_KEY &&
    rule.key !== GROWTH_ALERT_RULE_KEY &&
    rule.key !== DAILY_MORNING_BRIEF_RULE_KEY &&
    rule.key !== DAILY_EVENING_SUMMARY_RULE_KEY &&
    rule.key !== PHOTO_ANOMALY_RULE_KEY &&
    rule.key !== ATTENDANCE_MISSING_RULE_KEY &&
    rule.key !== CLOCK_OUT_MISSING_RULE_KEY;
}

type ReminderCategory = "shipping" | "work" | "meeting" | "other";

interface TimeReminder {
  id: string;
  title: string;
  message: string;
  category: ReminderCategory;
  enabled: boolean;
  targetTime: string;
  offsetsMinutes: number[];
  daysOfWeek: number[];
  channels: {
    inApp: boolean;
    email: boolean;
    webPush: boolean;
  };
  sound: boolean;
  recipients?: {
    mode: "all" | "admins" | "selected";
    memberIds: string[];
    extraEmails: string[];
  };
}

type NotificationSoundPreset = "soft" | "wood" | "bell" | "drop" | "clear";

interface PersonalNotificationSettings {
  soundEnabled: boolean;
  soundPreset: NotificationSoundPreset;
  browserNotifEnabled: boolean;
  muteOrgReminders: boolean;
  reminders: TimeReminder[];
}

interface ShippingDeadline {
  id: string;
  enabled: boolean;
  cropName: string;
  destination: string;
  deadlineTime: string;
  prepMinutes: number;
  daysOfWeek: number[];
  color: string;
  note: string;
  notifyEnabled: boolean;
  offsetsMinutes: number[];
  channels: {
    inApp: boolean;
    email: boolean;
    webPush: boolean;
  };
  sound: boolean;
  recipients: {
    mode: "all" | "admins" | "selected";
    memberIds: string[];
    extraEmails: string[];
  };
}

interface NotificationSettings {
  location: {
    mode: "auto_fields" | "field" | "custom";
    fieldId: string;
    label: string;
    lat: number | null;
    lng: number | null;
  };
  emailSenderName: string;
  rules: NotificationRule[];
  reminders: TimeReminder[];
  futureChannels: {
    lineEnabled: boolean;
    webhookUrl: string;
  };
}

interface RainForecastResult {
  targetDate: string;
  dateLabel: string;
  rainMm: number;
  probMax: number;
  tMax: number | null;
  tMin: number | null;
  weatherCode: number | null;
  peakHour: string;
  peakMmPerH: number;
  rainWindowText: string;
}

type HouseVentAlertKind = "open" | "close" | "pre_open" | "pre_close" | "none";

interface TempSample {
  timeMs: number;
  timeStr: string;
  tempC: number;
}

interface HouseVentilationData {
  currentTempC: number;
  samples: TempSample[];
  source: "minutely_15" | "hourly_interpolated";
}

interface HouseVentilationEvaluation {
  alertKind: HouseVentAlertKind;
  matched: boolean;
  targetDate: string;
  currentTempC: number;
  sustainedMinutes: number;
  forecastTempC: number | null;
  forecastTimeLabel: string;
  forecastMaxC: number | null;
  forecastMinC: number | null;
  reasonText: string;
}

function requireEnv(name: string): string {
  const v = Deno.env.get(name)?.trim() || "";
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isAdminRole(role: string): boolean {
  return role === "developer" || role === "owner" || role === "admin";
}

function isEmail(s: unknown): boolean {
  return EMAIL_RE.test(String(s ?? "").trim());
}

function round1(n: number): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function round4(n: number): number {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function getJstNowParts(nowMs = Date.now()) {
  const d = new Date(nowMs + 9 * 3600 * 1000);
  const yyyy = d.getUTCFullYear();
  const mm = d.getUTCMonth() + 1;
  const dd = d.getUTCDate();
  const hh = d.getUTCHours();
  const min = d.getUTCMinutes();
  return {
    ymd: `${yyyy}-${pad2(mm)}-${pad2(dd)}`,
    hourSlot: `${pad2(hh)}:00`,
    dayOfWeek: d.getUTCDay(),
    hour: hh,
    minute: min,
    hhmm: `${pad2(hh)}${pad2(min)}`,
  };
}

function addDaysYmd(baseYmd: string, deltaDays: number): string {
  const [y, m, d] = baseYmd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function formatShortDateJa(ymd: string): string {
  const parts = String(ymd || "").split("-");
  if (parts.length !== 3) return ymd;
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  const dt = new Date(Date.UTC(Number(parts[0]), m - 1, d, 12, 0, 0));
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
  return `${m}/${d} (${weekdays[dt.getUTCDay()] || ""})`;
}

function buildDefaultRainRule(): RainNotificationRule {
  return {
    key: "rain_tomorrow",
    name: "明日の雨予報アラート",
    description: "明日の予想降水量が基準値以上の場合に通知します",
    enabled: true,
    condition: { minRainMm: 5, minProbPct: 0, dayOffset: 1 },
    schedule: { times: ["18:00"], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
    channels: { inApp: true, email: true, webPush: true, line: false, webhook: false },
    recipients: { mode: "all", memberIds: [], extraEmails: [] },
  };
}

function buildDefaultHouseVentilationRule(): HouseVentilationRule {
  return {
    key: "house_ventilation",
    name: "ハウス換気（外気温）アラート",
    description: "外気温が設定温度を超過・下回ったとき、または近づいたときにハウスの開閉を通知します",
    enabled: false,
    condition: {
      openTempC: 22,
      closeTempC: 15,
      sustainMinutes: 30,
      forecastEnabled: true,
      forecastLeadMinutes: 60,
      forecastMarginC: 2.0,
      cooldownMinutes: 120,
      houseFieldIds: [],
    },
    schedule: {
      activeStartHour: 6,
      activeEndHour: 20,
      checkIntervalMinutes: 15,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    },
    channels: { inApp: true, email: true, webPush: true, line: false, webhook: false },
    recipients: { mode: "all", memberIds: [], extraEmails: [] },
  };
}

function normalizeTimeSlot(raw: unknown): string | null {
  const m = String(raw || "").trim().match(/^(\d{1,2}):00$/);
  if (!m) return null;
  const h = Number(m[1]);
  if (!Number.isInteger(h) || h < 0 || h > 23) return null;
  return `${pad2(h)}:00`;
}

function normalizeRecipientsAndChannels(
  r: Record<string, unknown>,
  fallback: BaseNotificationRule,
) {
  const chanRaw = r.channels && typeof r.channels === "object" ? (r.channels as Record<string, unknown>) : {};
  const rcptRaw = r.recipients && typeof r.recipients === "object" ? (r.recipients as Record<string, unknown>) : {};
  const modeRaw = String(rcptRaw.mode || fallback.recipients.mode).trim();
  const mode: "all" | "admins" | "selected" =
    modeRaw === "admins" || modeRaw === "selected" ? modeRaw : "all";
  const memberIds = Array.isArray(rcptRaw.memberIds)
    ? Array.from(new Set(rcptRaw.memberIds.map((x) => String(x || "").trim()).filter(Boolean)))
    : [];
  const extraEmails = Array.isArray(rcptRaw.extraEmails)
    ? Array.from(
      new Set(
        rcptRaw.extraEmails
          .map((x) => String(x || "").trim())
          .filter((x) => isEmail(x)),
      ),
    )
    : [];
  return {
    channels: {
      inApp: typeof chanRaw.inApp === "boolean" ? chanRaw.inApp : fallback.channels.inApp,
      email: typeof chanRaw.email === "boolean" ? chanRaw.email : fallback.channels.email,
      webPush: typeof chanRaw.webPush === "boolean" ? chanRaw.webPush : fallback.channels.webPush,
      line: typeof chanRaw.line === "boolean" ? chanRaw.line : false,
      webhook: typeof chanRaw.webhook === "boolean" ? chanRaw.webhook : false,
    },
    recipients: { mode, memberIds, extraEmails },
  };
}

function normalizeDaysOfWeek(rawDows: unknown, fallback: number[]): number[] {
  const src = Array.isArray(rawDows) ? rawDows : fallback;
  const daysOfWeek = Array.from(
    new Set(
      src
        .map((x) => Number(x))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6),
    ),
  ).sort((a, b) => a - b);
  return daysOfWeek.length ? daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
}

function normalizeHHMM(raw: unknown, fallback = "11:00"): string {
  const m = String(raw ?? "").trim().match(/^(\d{1,2}):(\d{1,2})$/);
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || h < 0 || h > 23) return fallback;
  if (!Number.isInteger(min) || min < 0 || min > 59) return fallback;
  return `${pad2(h)}:${pad2(min)}`;
}

function sanitizeReminderId(raw: unknown): string {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 48);
  return cleaned || `rem_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function normalizeReminderCategory(raw: unknown): ReminderCategory {
  const s = String(raw ?? "").trim();
  if (s === "shipping" || s === "work" || s === "meeting" || s === "other") return s;
  return "shipping";
}

function normalizeRecipientsObject(raw: unknown) {
  const rcptRaw = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const modeRaw = String(rcptRaw.mode || "all").trim();
  const mode: "all" | "admins" | "selected" =
    modeRaw === "admins" || modeRaw === "selected" ? modeRaw : "all";
  const memberIds = Array.isArray(rcptRaw.memberIds)
    ? Array.from(new Set(rcptRaw.memberIds.map((x) => String(x || "").trim()).filter(Boolean)))
    : [];
  const extraEmails = Array.isArray(rcptRaw.extraEmails)
    ? Array.from(
      new Set(
        rcptRaw.extraEmails
          .map((x) => String(x || "").trim())
          .filter((x) => isEmail(x)),
      ),
    )
    : [];
  return { mode, memberIds, extraEmails };
}

function normalizeTimeReminder(raw: unknown, includeRecipients: boolean): TimeReminder | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const chanRaw = r.channels && typeof r.channels === "object" ? (r.channels as Record<string, unknown>) : {};
  const rawOffsets = Array.isArray(r.offsetsMinutes) ? r.offsetsMinutes : [30];
  const offsetsMinutes = Array.from(
    new Set(
      rawOffsets
        .map((x) => Math.round(Number(x)))
        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 180),
    ),
  )
    .sort((a, b) => b - a)
    .slice(0, 6);

  const rem: TimeReminder = {
    id: sanitizeReminderId(r.id),
    title: oneLine(r.title, 60) || "リマインダー",
    message: String(r.message ?? "").replace(/\r\n/g, "\n").trim().slice(0, 240),
    category: normalizeReminderCategory(r.category),
    enabled: typeof r.enabled === "boolean" ? r.enabled : true,
    targetTime: normalizeHHMM(r.targetTime, "11:00"),
    offsetsMinutes: offsetsMinutes.length ? offsetsMinutes : [30],
    daysOfWeek: normalizeDaysOfWeek(r.daysOfWeek, [0, 1, 2, 3, 4, 5, 6]),
    channels: {
      inApp: typeof chanRaw.inApp === "boolean" ? chanRaw.inApp : true,
      email: typeof chanRaw.email === "boolean" ? chanRaw.email : false,
      webPush: typeof chanRaw.webPush === "boolean" ? chanRaw.webPush : true,
    },
    sound: typeof r.sound === "boolean" ? r.sound : true,
  };
  if (includeRecipients) {
    rem.recipients = normalizeRecipientsObject(r.recipients);
  }
  return rem;
}

function normalizeSoundPreset(raw: unknown): NotificationSoundPreset {
  const key = String(raw == null ? "" : raw).trim();
  if (key === "soft" || key === "wood" || key === "bell" || key === "drop" || key === "clear") return key;
  return "soft";
}

function normalizePersonalSettings(raw: unknown): PersonalNotificationSettings {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawList = Array.isArray(obj.reminders) ? obj.reminders : [];
  const reminders: TimeReminder[] = [];
  const seenIds = new Set<string>();
  for (const item of rawList) {
    if (reminders.length >= 20) break;
    const norm = normalizeTimeReminder(item, false);
    if (!norm || seenIds.has(norm.id)) continue;
    seenIds.add(norm.id);
    reminders.push(norm);
  }
  return {
    soundEnabled: typeof obj.soundEnabled === "boolean" ? obj.soundEnabled : true,
    soundPreset: normalizeSoundPreset(obj.soundPreset),
    browserNotifEnabled: typeof obj.browserNotifEnabled === "boolean" ? obj.browserNotifEnabled : true,
    muteOrgReminders: Boolean(obj.muteOrgReminders),
    reminders,
  };
}

function reminderCategoryIcon(category: ReminderCategory): string {
  if (category === "shipping") return "🚚";
  if (category === "work") return "🚜";
  if (category === "meeting") return "📢";
  return "⏰";
}

function computeReminderMatchesInWindow(
  reminder: TimeReminder,
  nowMs = Date.now(),
  windowMinutes = 10,
): Array<{ targetDate: string; fireHHMM: string; offsetMin: number; slotKey: string }> {
  if (!reminder || !reminder.enabled) return [];
  const jst = getJstNowParts(nowMs);
  const currentDow = jst.dayOfWeek;
  const nowTotalMin = jst.hour * 60 + jst.minute;
  const todayYmd = jst.ymd;
  const yesterdayYmd = addDaysYmd(todayYmd, -1);
  const prevDow = (currentDow + 6) % 7;
  const nextDow = (currentDow + 1) % 7;

  const targetNorm = normalizeHHMM(reminder.targetTime, "11:00");
  const [tH, tM] = targetNorm.split(":").map(Number);
  const targetTotalMin = tH * 60 + tM;
  const dows = Array.isArray(reminder.daysOfWeek) ? reminder.daysOfWeek : [];

  const matches: Array<{ targetDate: string; fireHHMM: string; offsetMin: number; slotKey: string }> = [];
  const seenSlot = new Set<string>();

  for (const rawOff of reminder.offsetsMinutes || []) {
    const offsetMin = Math.round(Number(rawOff));
    if (!Number.isFinite(offsetMin) || offsetMin < 0 || offsetMin > 240) continue;
    const fireRaw = targetTotalMin - offsetMin;
    let fireTotalMin: number;
    let fireDow: number;

    if (fireRaw >= 0) {
      fireTotalMin = fireRaw;
      fireDow = currentDow;
      if (dows.includes(fireDow)) {
        const diff = nowTotalMin - fireTotalMin;
        if (diff >= 0 && diff < windowMinutes) {
          const fH = Math.floor(fireTotalMin / 60);
          const fM = fireTotalMin % 60;
          const fireHHMM = `${pad2(fH)}:${pad2(fM)}`;
          const slotKey = `rem_${pad2(fH)}${pad2(fM)}_b${offsetMin}`;
          if (!seenSlot.has(`${todayYmd}:${slotKey}`)) {
            seenSlot.add(`${todayYmd}:${slotKey}`);
            matches.push({ targetDate: todayYmd, fireHHMM, offsetMin, slotKey });
          }
        }
      }
      if (nowTotalMin < windowMinutes && dows.includes(prevDow)) {
        const diffPrev = nowTotalMin + 1440 - fireTotalMin;
        if (diffPrev >= 0 && diffPrev < windowMinutes) {
          const fH = Math.floor(fireTotalMin / 60);
          const fM = fireTotalMin % 60;
          const fireHHMM = `${pad2(fH)}:${pad2(fM)}`;
          const slotKey = `rem_${pad2(fH)}${pad2(fM)}_b${offsetMin}`;
          if (!seenSlot.has(`${yesterdayYmd}:${slotKey}`)) {
            seenSlot.add(`${yesterdayYmd}:${slotKey}`);
            matches.push({ targetDate: yesterdayYmd, fireHHMM, offsetMin, slotKey });
          }
        }
      }
    } else {
      // 0時をまたぐ前日通知（例: 00:10 の 30分前 -> 前日 23:40）
      const wrappedMin = 1440 + fireRaw;
      if (dows.includes(nextDow)) {
        const diff = nowTotalMin - wrappedMin;
        if (diff >= 0 && diff < windowMinutes) {
          const fH = Math.floor(wrappedMin / 60);
          const fM = wrappedMin % 60;
          const fireHHMM = `${pad2(fH)}:${pad2(fM)}`;
          const slotKey = `rem_${pad2(fH)}${pad2(fM)}_b${offsetMin}`;
          if (!seenSlot.has(`${todayYmd}:${slotKey}`)) {
            seenSlot.add(`${todayYmd}:${slotKey}`);
            matches.push({ targetDate: todayYmd, fireHHMM, offsetMin, slotKey });
          }
        }
      }
      if (nowTotalMin < windowMinutes && dows.includes(currentDow)) {
        const diffPrev = nowTotalMin + 1440 - wrappedMin;
        if (diffPrev >= 0 && diffPrev < windowMinutes) {
          const fH = Math.floor(wrappedMin / 60);
          const fM = wrappedMin % 60;
          const fireHHMM = `${pad2(fH)}:${pad2(fM)}`;
          const slotKey = `rem_${pad2(fH)}${pad2(fM)}_b${offsetMin}`;
          if (!seenSlot.has(`${yesterdayYmd}:${slotKey}`)) {
            seenSlot.add(`${yesterdayYmd}:${slotKey}`);
            matches.push({ targetDate: yesterdayYmd, fireHHMM, offsetMin, slotKey });
          }
        }
      }
    }
  }
  return matches;
}

function composeReminderContent(
  orgName: string,
  reminder: TimeReminder,
  offsetMin: number,
  fireHHMM: string,
  isPersonal: boolean,
) {
  const icon = reminderCategoryIcon(reminder.category);
  const timingLabel = offsetMin === 0 ? "時間になりました" : `${offsetMin}分前`;
  const title = `${icon} ${reminder.title}（${timingLabel}・${reminder.targetTime}）`;
  const lines = [
    reminder.message || `${reminder.targetTime} の予定時刻まで${offsetMin === 0 ? "到達しました" : `あと ${offsetMin}分`}です。`,
    `・基準時刻: ${reminder.targetTime}（通知時刻 ${fireHHMM}）`,
    isPersonal ? "・種別: 個人リマインダー" : "・種別: 組織一斉リマインダー",
  ];
  const pushBody = reminder.message
    ? `${reminder.message}（${reminder.targetTime}）`
    : `${reminder.targetTime} の予定${offsetMin === 0 ? "時刻です" : `まであと ${offsetMin}分です`}`;
  const prefix = isPersonal ? "[個人] " : "";
  const emailSubject = `【情熱MAP】${prefix}${orgName ? `${orgName} ` : ""}${title}`;
  const emailText = [
    `${orgName || "情熱MAP"} ${isPersonal ? "個人リマインダー" : "一斉リマインダー"}通知`,
    "",
    ...lines,
    "",
    "※設定は情熱MAPの「🔔 通知設定」から変更できます。",
  ].join("\n");
  return {
    title,
    inAppBody: lines.join("\n"),
    pushBody,
    emailSubject,
    emailText,
  };
}

const SD_DEFAULT_COLORS = ["#e65100", "#d32f2f", "#1565c0", "#2e7d32", "#6a1b9a", "#00838f", "#ad1457", "#f57f17"];

function normalizeShippingDeadlines(raw: unknown): ShippingDeadline[] {
  const arr = Array.isArray(raw)
    ? raw
    : (raw && typeof raw === "object" && Array.isArray((raw as Record<string, unknown>).items)
      ? ((raw as Record<string, unknown>).items as unknown[])
      : []);
  const out: ShippingDeadline[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < arr.length && out.length < 60; i++) {
    const item = arr[i];
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const idRaw = String(r.id ?? "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
    const id = idRaw || `sd_${Date.now().toString(36)}_${i}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const chanRaw = r.channels && typeof r.channels === "object" ? (r.channels as Record<string, unknown>) : {};
    const rawOffsets = Array.isArray(r.offsetsMinutes) ? r.offsetsMinutes : [60, 30, 15];
    const offsetsMinutes = Array.from(
      new Set(
        rawOffsets
          .map((x) => Math.round(Number(x)))
          .filter((n) => Number.isFinite(n) && n >= 0 && n <= 240),
      ),
    )
      .sort((a, b) => b - a)
      .slice(0, 6);

    const prepRaw = Number(r.prepMinutes);
    const prepMinutes = Number.isFinite(prepRaw) ? clamp(Math.round(prepRaw), 0, 360) : 60;
    const colorRaw = String(r.color ?? "").trim().toLowerCase();
    const color = /^#[0-9a-f]{6}$/.test(colorRaw) ? colorRaw : SD_DEFAULT_COLORS[i % SD_DEFAULT_COLORS.length];

    out.push({
      id,
      enabled: typeof r.enabled === "boolean" ? r.enabled : true,
      cropName: oneLine(r.cropName, 60),
      destination: oneLine(r.destination, 80),
      deadlineTime: normalizeHHMM(r.deadlineTime, "14:00"),
      prepMinutes,
      daysOfWeek: normalizeDaysOfWeek(r.daysOfWeek, [1, 2, 3, 4, 5, 6]),
      color,
      note: String(r.note ?? "").replace(/\r\n/g, "\n").trim().slice(0, 200),
      notifyEnabled: typeof r.notifyEnabled === "boolean" ? r.notifyEnabled : true,
      offsetsMinutes: offsetsMinutes.length ? offsetsMinutes : [30],
      channels: {
        inApp: typeof chanRaw.inApp === "boolean" ? chanRaw.inApp : true,
        email: typeof chanRaw.email === "boolean" ? chanRaw.email : false,
        webPush: typeof chanRaw.webPush === "boolean" ? chanRaw.webPush : true,
      },
      sound: typeof r.sound === "boolean" ? r.sound : true,
      recipients: normalizeRecipientsObject(r.recipients),
    });
  }
  return out;
}

function formatMinsToHHMM(totalMin: number): string {
  const wrapped = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(wrapped / 60))}:${pad2(wrapped % 60)}`;
}

function composeShippingDeadlineContent(
  orgName: string,
  item: ShippingDeadline,
  offsetMin: number,
  fireHHMM: string,
) {
  const cropLabel = item.cropName || "全作物";
  const destLabel = item.destination || "全出荷先";
  const hasScope = Boolean(item.cropName || item.destination);
  const timingLabel = offsetMin === 0 ? "締切時刻" : `あと${offsetMin}分`;
  const title = hasScope
    ? `🚚【出荷締切 ${timingLabel}】${cropLabel} → ${destLabel}（${item.deadlineTime}締切）`
    : `🚚【出荷締切 ${timingLabel}】出荷締切（${item.deadlineTime}）`;

  const [dh, dm] = item.deadlineTime.split(":").map(Number);
  const deadlineMins = dh * 60 + dm;
  const lines = [
    offsetMin === 0
      ? `出荷締切時刻（${item.deadlineTime}）になりました。`
      : `出荷締切時刻（${item.deadlineTime}）まであと ${offsetMin}分 です。`,
    `・対象作物: ${cropLabel}`,
    `・出荷先: ${destLabel}`,
    `・締切時刻: ${item.deadlineTime}（通知時刻 ${fireHHMM}）`,
  ];
  if (item.prepMinutes > 0) {
    lines.push(`・準備目安: ${formatMinsToHHMM(deadlineMins - item.prepMinutes)}〜${item.deadlineTime}（${item.prepMinutes}分）`);
  }
  if (item.note) {
    lines.push(`・メモ: ${item.note}`);
  }

  const pushBody = hasScope
    ? `${cropLabel} → ${destLabel} / ${item.deadlineTime}締切${item.note ? `（${item.note}）` : ""}`
    : `${item.deadlineTime} 出荷締切${item.note ? `（${item.note}）` : ""}`;
  const emailSubject = `【情熱MAP】${orgName ? `${orgName} ` : ""}${title}`;
  const emailText = [
    `${orgName || "情熱MAP"} 出荷締切通知`,
    "",
    ...lines,
    "",
    "※設定は情熱MAPの「🔔 通知設定 ＞ 🚚 出荷締切」から変更できます。",
  ].join("\n");

  return {
    title,
    inAppBody: lines.join("\n"),
    pushBody,
    emailSubject,
    emailText,
  };
}

function normalizeRainRule(raw: unknown, fallback: RainNotificationRule): RainNotificationRule {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const condRaw = r.condition && typeof r.condition === "object" ? (r.condition as Record<string, unknown>) : {};
  const schedRaw = r.schedule && typeof r.schedule === "object" ? (r.schedule as Record<string, unknown>) : {};

  const minRainNum = Number(condRaw.minRainMm);
  const minProbNum = Number(condRaw.minProbPct);
  const dayOffNum = Number(condRaw.dayOffset);

  const rawTimes = Array.isArray(schedRaw.times) ? schedRaw.times : fallback.schedule.times;
  const times = Array.from(
    new Set(rawTimes.map(normalizeTimeSlot).filter((x): x is string => Boolean(x))),
  ).sort();
  const daysOfWeek = normalizeDaysOfWeek(schedRaw.daysOfWeek, fallback.schedule.daysOfWeek);
  const common = normalizeRecipientsAndChannels(r, fallback);

  return {
    key: oneLine(r.key, 64) || fallback.key,
    name: oneLine(r.name, 80) || fallback.name,
    description: oneLine(r.description, 200) || fallback.description,
    enabled: typeof r.enabled === "boolean" ? r.enabled : fallback.enabled,
    condition: {
      minRainMm: Number.isFinite(minRainNum) ? round1(clamp(minRainNum, 0, 500)) : fallback.condition.minRainMm,
      minProbPct: Number.isFinite(minProbNum) ? Math.round(clamp(minProbNum, 0, 100)) : fallback.condition.minProbPct,
      dayOffset: Number.isFinite(dayOffNum) ? Math.round(clamp(dayOffNum, 0, 7)) : fallback.condition.dayOffset,
    },
    schedule: {
      times: times.length ? times : ["18:00"],
      daysOfWeek,
    },
    channels: common.channels,
    recipients: common.recipients,
  };
}

function normalizeHouseVentilationRule(raw: unknown, fallback: HouseVentilationRule): HouseVentilationRule {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const condRaw = r.condition && typeof r.condition === "object" ? (r.condition as Record<string, unknown>) : {};
  const schedRaw = r.schedule && typeof r.schedule === "object" ? (r.schedule as Record<string, unknown>) : {};

  const openNum = Number(condRaw.openTempC);
  const closeNum = Number(condRaw.closeTempC);
  let openTempC = Number.isFinite(openNum) ? round1(clamp(openNum, -20, 50)) : fallback.condition.openTempC;
  let closeTempC = Number.isFinite(closeNum) ? round1(clamp(closeNum, -20, 50)) : fallback.condition.closeTempC;
  if (closeTempC >= openTempC) {
    if (openTempC <= -20) {
      openTempC = -19;
      closeTempC = -20;
    } else {
      closeTempC = round1(Math.max(-20, openTempC - 1));
    }
  }

  const sustainNum = Number(condRaw.sustainMinutes);
  const leadNum = Number(condRaw.forecastLeadMinutes);
  const marginNum = Number(condRaw.forecastMarginC);
  const cooldownNum = Number(condRaw.cooldownMinutes);

  const startNum = Number(schedRaw.activeStartHour);
  const endNum = Number(schedRaw.activeEndHour);
  const intervalNum = Number(schedRaw.checkIntervalMinutes);
  const checkIntervalMinutes = intervalNum === 30 || intervalNum === 60 ? intervalNum : 15;

  const daysOfWeek = normalizeDaysOfWeek(schedRaw.daysOfWeek, fallback.schedule.daysOfWeek);
  const common = normalizeRecipientsAndChannels(r, fallback);

  const houseFieldIds: string[] = [];
  if (Array.isArray(condRaw.houseFieldIds)) {
    const seenIds = new Set<string>();
    for (const rawId of condRaw.houseFieldIds) {
      const s = String(rawId || "").trim().slice(0, 80);
      if (!s || seenIds.has(s)) continue;
      seenIds.add(s);
      houseFieldIds.push(s);
      if (houseFieldIds.length >= 40) break;
    }
  }

  return {
    key: "house_ventilation",
    name: oneLine(r.name, 80) || fallback.name,
    description: oneLine(r.description, 200) || fallback.description,
    enabled: typeof r.enabled === "boolean" ? r.enabled : fallback.enabled,
    condition: {
      openTempC,
      closeTempC,
      sustainMinutes: Number.isFinite(sustainNum) ? Math.round(clamp(sustainNum, 0, 180)) : fallback.condition.sustainMinutes,
      forecastEnabled: typeof condRaw.forecastEnabled === "boolean" ? condRaw.forecastEnabled : fallback.condition.forecastEnabled,
      forecastLeadMinutes: Number.isFinite(leadNum) ? Math.round(clamp(leadNum, 15, 180)) : fallback.condition.forecastLeadMinutes,
      forecastMarginC: Number.isFinite(marginNum) ? round1(clamp(marginNum, 0, 10)) : fallback.condition.forecastMarginC,
      cooldownMinutes: Number.isFinite(cooldownNum) ? Math.round(clamp(cooldownNum, 30, 720)) : fallback.condition.cooldownMinutes,
      houseFieldIds,
    },
    schedule: {
      activeStartHour: Number.isFinite(startNum) ? Math.round(clamp(startNum, 0, 23)) : fallback.schedule.activeStartHour,
      activeEndHour: Number.isFinite(endNum) ? Math.round(clamp(endNum, 0, 23)) : fallback.schedule.activeEndHour,
      checkIntervalMinutes,
      daysOfWeek,
    },
    channels: common.channels,
    recipients: common.recipients,
  };
}

function normalizeNotificationSettings(raw: unknown): NotificationSettings {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const locRaw = obj.location && typeof obj.location === "object" ? (obj.location as Record<string, unknown>) : {};
  const futRaw = obj.futureChannels && typeof obj.futureChannels === "object"
    ? (obj.futureChannels as Record<string, unknown>)
    : {};

  const locModeRaw = String(locRaw.mode || "auto_fields").trim();
  const locMode: "auto_fields" | "field" | "custom" =
    locModeRaw === "field" || locModeRaw === "custom" ? locModeRaw : "auto_fields";

  const latNum = locRaw.lat === "" || locRaw.lat == null ? null : Number(locRaw.lat);
  const lngNum = locRaw.lng === "" || locRaw.lng == null ? null : Number(locRaw.lng);

  const defaultRain = buildDefaultRainRule();
  const defaultHv = buildDefaultHouseVentilationRule();
  const rawRules = Array.isArray(obj.rules) ? obj.rules : [];
  const rainRaw = rawRules.find((x) => x && typeof x === "object" && (x as Record<string, unknown>).key === "rain_tomorrow");
  const hvRaw = rawRules.find((x) => x && typeof x === "object" && (x as Record<string, unknown>).key === "house_ventilation");
  const msRaw = rawRules.find((x) => x && typeof x === "object" && (x as Record<string, unknown>).key === "market_price_surge");
  const fhRaw = rawRules.find((x) => x && typeof x === "object" && (x as Record<string, unknown>).key === FIND_HUB_MOVE_RULE_KEY);
  const gaRaw = rawRules.find((x) => x && typeof x === "object" && (x as Record<string, unknown>).key === GROWTH_ALERT_RULE_KEY);
  const dmRaw = rawRules.find((x) => x && typeof x === "object" && (x as Record<string, unknown>).key === DAILY_MORNING_BRIEF_RULE_KEY);
  const deRaw = rawRules.find((x) => x && typeof x === "object" && (x as Record<string, unknown>).key === DAILY_EVENING_SUMMARY_RULE_KEY);
  const paRaw = rawRules.find((x) => x && typeof x === "object" && (x as Record<string, unknown>).key === PHOTO_ANOMALY_RULE_KEY);
  const amRaw = rawRules.find((x) => x && typeof x === "object" && (x as Record<string, unknown>).key === ATTENDANCE_MISSING_RULE_KEY);
  const coRaw = rawRules.find((x) => x && typeof x === "object" && (x as Record<string, unknown>).key === CLOCK_OUT_MISSING_RULE_KEY);
  const normalizedRain = normalizeRainRule(rainRaw, defaultRain);
  const normalizedHv = normalizeHouseVentilationRule(hvRaw, defaultHv);
  const normalizedMs = normalizeMarketSurgeRule(
    msRaw,
    normalizeRecipientsAndChannels,
    normalizeTimeSlot,
    normalizeDaysOfWeek,
    oneLine,
  );
  const normalizedFh = normalizeFindHubMoveRule(fhRaw, normalizeRecipientsAndChannels, oneLine);
  const normalizedGa = normalizeGrowthAlertRule(gaRaw, normalizeRecipientsAndChannels, normalizeDaysOfWeek, oneLine);
  const normalizedDm = normalizeDailyMorningRule(
    dmRaw,
    normalizeRecipientsAndChannels,
    normalizeHHMM,
    normalizeDaysOfWeek,
    oneLine,
  );
  const normalizedDe = normalizeDailyEveningRule(
    deRaw,
    normalizeRecipientsAndChannels,
    normalizeHHMM,
    normalizeDaysOfWeek,
    oneLine,
  );
  const normalizedPa = normalizePhotoAnomalyRule(paRaw, normalizeRecipientsAndChannels, oneLine);
  const normalizedAm = normalizeAttendanceMissingRule(
    amRaw,
    normalizeRecipientsAndChannels,
    normalizeHHMM,
    normalizeDaysOfWeek,
    oneLine,
  );
  const normalizedCo = normalizeClockOutMissingRule(
    coRaw,
    normalizeRecipientsAndChannels,
    normalizeHHMM,
    normalizeDaysOfWeek,
    oneLine,
  );

  const extraRules = rawRules
    .filter((x) => {
      if (!x || typeof x !== "object") return false;
      const k = (x as Record<string, unknown>).key;
      return Boolean(k) && k !== "rain_tomorrow" && k !== "house_ventilation" &&
        k !== "market_price_surge" && k !== FIND_HUB_MOVE_RULE_KEY &&
        k !== GROWTH_ALERT_RULE_KEY &&
        k !== DAILY_MORNING_BRIEF_RULE_KEY &&
        k !== DAILY_EVENING_SUMMARY_RULE_KEY &&
        k !== PHOTO_ANOMALY_RULE_KEY &&
        k !== ATTENDANCE_MISSING_RULE_KEY &&
        k !== CLOCK_OUT_MISSING_RULE_KEY;
    })
    .slice(0, 10)
    .map((x) => normalizeRainRule(x, defaultRain));

  const rawReminders = Array.isArray(obj.reminders) ? obj.reminders : [];
  const reminders: TimeReminder[] = [];
  const seenRemIds = new Set<string>();
  for (const item of rawReminders) {
    if (reminders.length >= 30) break;
    const norm = normalizeTimeReminder(item, true);
    if (!norm || seenRemIds.has(norm.id)) continue;
    seenRemIds.add(norm.id);
    reminders.push(norm);
  }

  return {
    location: {
      mode: locMode,
      fieldId: oneLine(locRaw.fieldId, 80),
      label: oneLine(locRaw.label, 80),
      lat: latNum != null && Number.isFinite(latNum) && latNum >= -90 && latNum <= 90 ? round4(latNum) : null,
      lng: lngNum != null && Number.isFinite(lngNum) && lngNum >= -180 && lngNum <= 180 ? round4(lngNum) : null,
    },
    emailSenderName: oneLine(obj.emailSenderName, 80) || DEFAULT_SENDER_NAME,
    rules: [normalizedRain, normalizedHv, normalizedMs, normalizedFh, normalizedGa, normalizedDm, normalizedDe, normalizedPa, normalizedAm, normalizedCo, ...extraRules],
    reminders,
    futureChannels: {
      lineEnabled: Boolean(futRaw.lineEnabled),
      webhookUrl: oneLine(futRaw.webhookUrl, 300),
    },
  };
}

function parsePoint(pt: unknown): { lat: number; lng: number } | null {
  if (!pt) return null;
  if (Array.isArray(pt) && pt.length >= 2) {
    const lat = Number(pt[0]);
    const lng = Number(pt[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  } else if (typeof pt === "object") {
    const o = pt as Record<string, unknown>;
    const lat = Number(o.lat ?? o.latitude);
    const lng = Number(o.lng ?? o.lon ?? o.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  return null;
}

function computePolygonCentroid(coords: unknown): { lat: number; lng: number } | null {
  if (!Array.isArray(coords) || coords.length === 0) return null;
  let sumLat = 0;
  let sumLng = 0;
  let count = 0;
  for (const item of coords) {
    const p = parsePoint(item);
    if (!p) continue;
    sumLat += p.lat;
    sumLng += p.lng;
    count++;
  }
  if (!count) return null;
  return { lat: round4(sumLat / count), lng: round4(sumLng / count) };
}

interface FieldRow {
  id: string;
  legacy_id: string | null;
  name: string;
  location_name: string;
  field_condition?: string | null;
  status?: string | null;
  entity_type: string;
  coords: unknown;
  ridge_data?: unknown;
  meta?: Record<string, unknown> | null;
}

interface EnrichedFieldOption {
  id: string;
  legacyId: string;
  name: string;
  locationName: string;
  fieldCondition: string;
  status: string;
  isHouse: boolean;
  plantedCrops: string[];
  currentCrop: string;
  lat: number;
  lng: number;
}

function isHouseFieldCandidate(row: { name?: string | null; field_condition?: string | null; fieldCondition?: string | null; status?: string | null }): boolean {
  const st = String(row.status || "").trim();
  if (st.indexOf("未使用") >= 0) return false;
  const cond = String(row.field_condition ?? row.fieldCondition ?? "").trim();
  const nm = String(row.name || "").trim();
  if (/ハウス|施設|温室|雨よけ|トンネル/.test(cond)) return true;
  if (/施設|ハウス|温室/.test(st)) return true;
  if (
    cond.indexOf("露地") < 0 &&
    /ハウス|温室|ビニ[ーｰ]ル/.test(nm) &&
    !/ハウス(?:の)?(?:向かい|向い|前|後|裏|横|脇|隣|上|下|東|西|南|北|外|周辺)/.test(nm)
  ) {
    return true;
  }
  return false;
}

function normalizeCropCandidateName(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s || s === "共通" || s === "不明な作物") return "";
  return s;
}

function parseRecordDateMs(workDate: unknown, recordedAt: unknown): number {
  const wd = String(workDate || "").trim();
  if (wd) {
    const ms = Date.parse(wd.replace(/\//g, "-"));
    if (Number.isFinite(ms)) return ms;
  }
  const ra = String(recordedAt || "").trim();
  if (ra) {
    const ms = Date.parse(ra);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

function extractCropsFromRidgeData(ridgeData: unknown, meta: Record<string, unknown> | null | undefined): string[] {
  const crops: string[] = [];
  const seen = new Set<string>();
  const add = (val: unknown) => {
    const c = normalizeCropCandidateName(val);
    if (!c || seen.has(c) || crops.length >= 4) return;
    seen.add(c);
    crops.push(c);
  };
  const scan = (node: unknown, depth: number) => {
    if (!node || depth > 5 || crops.length >= 4) return;
    if (typeof node === "string") {
      const trimmed = node.trim();
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          scan(JSON.parse(trimmed), depth + 1);
        } catch {
          // ignore invalid JSON string
        }
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) scan(item, depth + 1);
      return;
    }
    if (typeof node === "object") {
      const obj = node as Record<string, unknown>;
      if (obj.crop != null) add(obj.crop);
      if (obj.cropName != null) add(obj.cropName);
      if (obj.crop_name != null) add(obj.crop_name);
      if (obj.planting && typeof obj.planting === "object") scan(obj.planting, depth + 1);
      if (obj.ridges && Array.isArray(obj.ridges)) scan(obj.ridges, depth + 1);
      if (obj.sections && Array.isArray(obj.sections)) scan(obj.sections, depth + 1);
      if (obj.items && Array.isArray(obj.items)) scan(obj.items, depth + 1);
    }
  };
  scan(ridgeData, 0);
  if (crops.length === 0 && meta && meta.uneSimDataRaw) scan(meta.uneSimDataRaw, 0);
  return crops;
}

async function loadFieldOptions(admin: SupabaseClient, orgId: string): Promise<EnrichedFieldOption[]> {
  const cutoffIso = addDaysYmd(getJstNowParts().ymd, -365);
  const [fieldsRes, recsRes, plansRes] = await Promise.all([
    admin
      .from("fields")
      .select("id, legacy_id, name, location_name, field_condition, status, entity_type, coords, ridge_data, meta")
      .eq("org_id", orgId)
      .eq("entity_type", "field")
      .order("name", { ascending: true })
      .limit(500),
    admin
      .from("field_records")
      .select("field_id, field_legacy_id, field_name, record_type, work_date, recorded_at, work_name, crop_name")
      .eq("org_id", orgId)
      .in("record_type", ["work", "growth"])
      .gte("work_date", cutoffIso)
      .order("work_date", { ascending: false })
      .order("recorded_at", { ascending: false })
      .limit(1500),
    admin
      .from("cultivation_plans")
      .select("fiscal_year, crop_name, plan_data")
      .eq("org_id", orgId)
      .order("recorded_at", { ascending: false })
      .limit(300),
  ]);

  if (fieldsRes.error) throw new Error(fieldsRes.error.message);

  const recsByKey = new Map<string, Array<{ workDate: string; recordedAt: string; ms: number; workName: string; cropName: string }>>();
  if (!recsRes.error && Array.isArray(recsRes.data)) {
    for (const r of recsRes.data as Array<Record<string, unknown>>) {
      const entry = {
        workDate: String(r.work_date || ""),
        recordedAt: String(r.recorded_at || ""),
        ms: parseRecordDateMs(r.work_date, r.recorded_at),
        workName: String(r.work_name || ""),
        cropName: normalizeCropCandidateName(r.crop_name),
      };
      const keys = new Set<string>();
      const fid = String(r.field_id || "").trim();
      const flid = String(r.field_legacy_id || "").trim();
      const fnm = String(r.field_name || "").trim();
      if (fid) keys.add(`id:${fid}`);
      if (flid) keys.add(`leg:${flid}`);
      if (fnm) keys.add(`name:${fnm}`);
      for (const k of keys) {
        let list = recsByKey.get(k);
        if (!list) {
          list = [];
          recsByKey.set(k, list);
        }
        list.push(entry);
      }
    }
  }

  const curYear = Number(getJstNowParts().ymd.slice(0, 4)) || new Date().getUTCFullYear();
  const planCropsByKey = new Map<string, string[]>();
  const addPlanCrop = (key: string, crop: string) => {
    if (!key || !crop) return;
    let list = planCropsByKey.get(key);
    if (!list) {
      list = [];
      planCropsByKey.set(key, list);
    }
    if (list.indexOf(crop) < 0 && list.length < 4) list.push(crop);
  };
  if (!plansRes.error && Array.isArray(plansRes.data)) {
    for (const pl of plansRes.data as Array<Record<string, unknown>>) {
      const fy = Number(String(pl.fiscal_year || "").trim());
      if (Number.isFinite(fy) && fy > 0 && Math.abs(fy - curYear) > 1) continue;
      const pd = pl.plan_data && typeof pl.plan_data === "object" ? (pl.plan_data as Record<string, unknown>) : {};
      const crop = normalizeCropCandidateName(pd.crop || pl.crop_name);
      if (!crop) continue;
      const pfid = String(pd.fieldId || pd.field_id || "").trim();
      const pfname = String(pd.fieldName || pd.field_name || pd.field || "").trim();
      if (pfid) {
        addPlanCrop(`id:${pfid}`, crop);
        addPlanCrop(`leg:${pfid}`, crop);
      }
      if (pfname) addPlanCrop(`name:${pfname}`, crop);
      if (Array.isArray(pd.fieldIds)) {
        for (const idItem of pd.fieldIds) {
          const s = String(idItem || "").trim();
          if (s) {
            addPlanCrop(`id:${s}`, crop);
            addPlanCrop(`leg:${s}`, crop);
          }
        }
      }
      if (Array.isArray(pd.fieldNames)) {
        for (const nmItem of pd.fieldNames) {
          const s = String(nmItem || "").trim();
          if (s) addPlanCrop(`name:${s}`, crop);
        }
      }
    }
  }

  const nowMs = Date.now();
  const DAY_MS = 86400000;

  const items: EnrichedFieldOption[] = [];
  for (const row of (fieldsRes.data || []) as FieldRow[]) {
    const c = computePolygonCentroid(row.coords);
    if (!c) continue;
    const legacyId = row.legacy_id || "";
    const name = row.name || "名称未設定";

    const mergedRecs: Array<{ workDate: string; recordedAt: string; ms: number; workName: string; cropName: string }> = [];
    const seenRec = new Set<string>();
    const gatherKeys = [`id:${row.id}`];
    if (legacyId) gatherKeys.push(`leg:${legacyId}`);
    if (name) gatherKeys.push(`name:${name}`);
    for (const k of gatherKeys) {
      const list = recsByKey.get(k);
      if (!list) continue;
      for (const rec of list) {
        const sig = `${rec.workDate}|${rec.recordedAt}|${rec.workName}|${rec.cropName}`;
        if (seenRec.has(sig)) continue;
        seenRec.add(sig);
        mergedRecs.push(rec);
      }
    }
    mergedRecs.sort((a, b) => b.ms - a.ms);

    let cleared = false;
    const planted: string[] = [];
    let newestPlantMs = 0;
    for (const rec of mergedRecs) {
      if (rec.workName.indexOf("チッパー") >= 0 || rec.workName.indexOf("畝つぶし") >= 0) {
        if (planted.length === 0) cleared = true;
        break;
      }
      if ((rec.workName.indexOf("定植") >= 0 || rec.workName.indexOf("播種") >= 0) && rec.cropName) {
        if (newestPlantMs === 0) newestPlantMs = rec.ms;
        else if (newestPlantMs - rec.ms > 210 * DAY_MS) break;
        if (planted.indexOf(rec.cropName) < 0 && planted.length < 4) {
          planted.push(rec.cropName);
        }
      }
    }

    if (planted.length === 0 && !cleared) {
      for (const rec of mergedRecs) {
        if (!rec.cropName) continue;
        if (nowMs - rec.ms <= 180 * DAY_MS) {
          planted.push(rec.cropName);
          break;
        }
      }
    }

    if (planted.length === 0) {
      for (const k of gatherKeys) {
        const pc = planCropsByKey.get(k);
        if (pc && pc.length > 0) {
          for (const cn of pc) {
            if (planted.indexOf(cn) < 0 && planted.length < 4) planted.push(cn);
          }
          break;
        }
      }
    }

    if (planted.length === 0) {
      const ridgeCrops = extractCropsFromRidgeData(row.ridge_data, row.meta);
      for (const cn of ridgeCrops) {
        if (planted.indexOf(cn) < 0 && planted.length < 4) planted.push(cn);
      }
    }

    items.push({
      id: row.id,
      legacyId,
      name,
      locationName: row.location_name || "",
      fieldCondition: String(row.field_condition || ""),
      status: String(row.status || ""),
      isHouse: isHouseFieldCandidate(row),
      plantedCrops: planted,
      currentCrop: planted[0] || "",
      lat: c.lat,
      lng: c.lng,
    });
  }
  return items;
}

function resolveTargetHouseFields(
  fieldOptions: EnrichedFieldOption[],
  rule: HouseVentilationRule,
): EnrichedFieldOption[] {
  const ids = Array.isArray(rule.condition?.houseFieldIds) ? rule.condition.houseFieldIds : [];
  if (ids.length > 0) {
    const out: EnrichedFieldOption[] = [];
    const seen = new Set<string>();
    for (const rawId of ids) {
      const hit = fieldOptions.find((f) => f.id === rawId || (f.legacyId && f.legacyId === rawId));
      if (hit && !seen.has(hit.id)) {
        seen.add(hit.id);
        out.push(hit);
      }
    }
    return out;
  }
  return fieldOptions.filter((f) => f.isHouse);
}

function resolveHouseVentLocation(
  locCfg: NotificationSettings["location"],
  fieldOptions: EnrichedFieldOption[],
  targetHouses: EnrichedFieldOption[],
): { lat: number; lng: number; label: string } | null {
  if (locCfg.mode === "auto_fields" && targetHouses.length > 0) {
    let sumLat = 0;
    let sumLng = 0;
    for (const h of targetHouses) {
      sumLat += h.lat;
      sumLng += h.lng;
    }
    return {
      lat: round4(sumLat / targetHouses.length),
      lng: round4(sumLng / targetHouses.length),
      label: targetHouses.length === 1 ? targetHouses[0].name : `対象ハウス（${targetHouses.length}棟）`,
    };
  }
  return resolveLocationFromFields(locCfg, fieldOptions);
}

function formatHouseLabel(h: { name: string; plantedCrops?: string[] }): string {
  const crops = Array.isArray(h.plantedCrops) ? h.plantedCrops.filter(Boolean) : [];
  return crops.length > 0 ? `${h.name}（${crops.slice(0, 2).join("・")}）` : h.name;
}

function formatHouseTitlePrefix(houses: Array<{ name: string; plantedCrops?: string[] }>): string {
  if (!houses || houses.length === 0) return "";
  if (houses.length === 1) return `${formatHouseLabel(houses[0])}｜`;
  if (houses.length === 2) return `${houses[0].name}・${houses[1].name}｜`;
  return `${houses[0].name}・${houses[1].name} ほか${houses.length - 2}棟｜`;
}

function resolveLocationFromFields(
  locCfg: NotificationSettings["location"],
  fieldOptions: Array<{ id: string; legacyId: string; name: string; locationName: string; lat: number; lng: number }>,
): { lat: number; lng: number; label: string } | null {
  if (locCfg.mode === "custom" && locCfg.lat != null && locCfg.lng != null) {
    return {
      lat: locCfg.lat,
      lng: locCfg.lng,
      label: locCfg.label || `指定地点 (${locCfg.lat}, ${locCfg.lng})`,
    };
  }
  if (locCfg.mode === "field" && locCfg.fieldId) {
    const hit = fieldOptions.find((f) => f.id === locCfg.fieldId || f.legacyId === locCfg.fieldId);
    if (hit) {
      return { lat: hit.lat, lng: hit.lng, label: hit.name };
    }
  }
  if (fieldOptions.length > 0) {
    let sumLat = 0;
    let sumLng = 0;
    for (const f of fieldOptions) {
      sumLat += f.lat;
      sumLng += f.lng;
    }
    return {
      lat: round4(sumLat / fieldOptions.length),
      lng: round4(sumLng / fieldOptions.length),
      label: `登録圃場の中心（${fieldOptions.length}筆）`,
    };
  }
  if (locCfg.lat != null && locCfg.lng != null) {
    return {
      lat: locCfg.lat,
      lng: locCfg.lng,
      label: locCfg.label || `指定地点 (${locCfg.lat}, ${locCfg.lng})`,
    };
  }
  return null;
}

function rainPeriodLabel(hour: number): string {
  if (hour === 0 || (hour >= 1 && hour <= 3)) return "夜中";
  if (hour >= 4 && hour <= 5) return "明け方";
  if (hour >= 6 && hour <= 9) return "朝";
  if (hour >= 10 && hour <= 11) return "午前";
  if (hour === 12) return "昼";
  if (hour >= 13 && hour <= 15) return "午後";
  if (hour >= 16 && hour <= 18) return "夕方";
  if (hour >= 19 && hour <= 23) return "夜";
  if (hour === 24) return "夜";
  return "";
}

function rainHour12(hour: number): number {
  if (hour === 0) return 0;
  if (hour === 12 || hour === 24) return 12;
  return hour > 12 ? hour - 12 : hour;
}

function formatRainClock(hour: number, omitPeriod = false): string {
  const period = rainPeriodLabel(hour);
  const n = rainHour12(hour);
  return `${omitPeriod ? "" : period}${n}時`;
}

function collectRainyHours(
  hourlyTimes: string[],
  hourlyPrecip: unknown[],
  targetDate: string,
  minMm: number,
): number[] {
  const hours: number[] = [];
  for (let i = 0; i < hourlyTimes.length; i++) {
    const t = hourlyTimes[i];
    if (!t.startsWith(targetDate + "T")) continue;
    const h = Number(t.slice(11, 13));
    const p = Number(hourlyPrecip[i] ?? 0) || 0;
    if (Number.isFinite(h) && p >= minMm) hours.push(h);
  }
  return hours;
}

function groupRainWindows(hours: number[]): Array<{ start: number; end: number }> {
  const windows: Array<{ start: number; end: number }> = [];
  if (hours.length === 0) return windows;
  let start = hours[0];
  let prev = hours[0];
  for (let i = 1; i < hours.length; i++) {
    if (hours[i] === prev + 1) {
      prev = hours[i];
    } else {
      windows.push({ start, end: prev });
      start = hours[i];
      prev = hours[i];
    }
  }
  windows.push({ start, end: prev });
  return windows;
}

function formatRainWindowPhrase(win: { start: number; end: number }, shortForm: boolean): string {
  const startH = win.start;
  const endExclusive = win.end + 1;
  if (win.start === win.end) {
    return `${formatRainClock(startH)}ごろ`;
  }
  const startText = formatRainClock(startH);
  const samePeriod = rainPeriodLabel(startH) === rainPeriodLabel(endExclusive);
  const endText = formatRainClock(endExclusive, samePeriod);
  if (shortForm) return `${startText}〜${endText}ごろ`;
  return `${startText}ごろから${endText}ごろまで`;
}

function formatRainWindowText(windows: Array<{ start: number; end: number }>): string {
  if (windows.length === 0) return "";
  if (windows.length === 1) {
    const spanHours = windows[0].end - windows[0].start + 1;
    if (spanHours >= 16) return "ほぼ一日中";
    return formatRainWindowPhrase(windows[0], false);
  }
  return windows.map((w) => formatRainWindowPhrase(w, true)).join("、");
}

function isSingleHourRainWindow(rainWindowText: string): boolean {
  const text = String(rainWindowText || "");
  return Boolean(text) && text !== "ほぼ一日中" && !text.includes("から") && !text.includes("〜") && !text.includes("、");
}

function formatRainWhenDetail(
  rainWindowText: string,
  peakHour: string,
  peakMmPerH: number,
  includeMm: boolean,
): string {
  const windowText = String(rainWindowText || "");
  if (!windowText) return "";
  let text = windowText;
  const peak = String(peakHour || "");
  if (peak && !isSingleHourRainWindow(windowText)) {
    text += `。ピークは${peak}ごろ`;
    if (includeMm && peakMmPerH) text += `（${peakMmPerH}mm/h）`;
  } else if (includeMm && peakMmPerH && isSingleHourRainWindow(windowText)) {
    text += `（${peakMmPerH}mm/h）`;
  }
  return text;
}

async function fetchRainForecast(lat: number, lng: number, dayOffset = 1): Promise<RainForecastResult> {
  const daysNeeded = Math.max(3, dayOffset + 1);
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    `&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max` +
    `&hourly=precipitation,precipitation_probability&forecast_days=${daysNeeded}&timezone=Asia%2FTokyo`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`天気予報APIエラー (Open-Meteo HTTP ${res.status})`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  const daily = (data.daily && typeof data.daily === "object" ? data.daily : {}) as Record<string, unknown[]>;
  const hourly = (data.hourly && typeof data.hourly === "object" ? data.hourly : {}) as Record<string, unknown[]>;

  const jstToday = getJstNowParts().ymd;
  const targetDate = addDaysYmd(jstToday, dayOffset);

  const times = Array.isArray(daily.time) ? daily.time.map(String) : [];
  let idx = times.indexOf(targetDate);
  if (idx < 0 && times.length > dayOffset) idx = dayOffset;
  if (idx < 0) throw new Error(`対象日 (${targetDate}) の天気予報データが取得できませんでした`);

  const rainMm = round1(Number((daily.precipitation_sum || [])[idx] ?? 0) || 0);
  const probMax = Math.round(Number((daily.precipitation_probability_max || [])[idx] ?? 0) || 0);
  const tMaxRaw = Number((daily.temperature_2m_max || [])[idx]);
  const tMinRaw = Number((daily.temperature_2m_min || [])[idx]);
  const codeRaw = Number((daily.weathercode || [])[idx]);

  const hourlyTimes = Array.isArray(hourly.time) ? hourly.time.map(String) : [];
  const hourlyPrecip = Array.isArray(hourly.precipitation) ? hourly.precipitation : [];
  let peakHour = "";
  let peakMmPerH = 0;

  for (let i = 0; i < hourlyTimes.length; i++) {
    const t = hourlyTimes[i];
    if (!t.startsWith(targetDate + "T")) continue;
    const h = Number(t.slice(11, 13));
    const p = Number(hourlyPrecip[i] ?? 0) || 0;
    if (p > peakMmPerH) {
      peakMmPerH = round1(p);
      peakHour = formatRainClock(h);
    }
  }

  let rainyHours = collectRainyHours(hourlyTimes, hourlyPrecip, targetDate, 0.5);
  if (rainyHours.length === 0 && rainMm > 0) {
    rainyHours = collectRainyHours(hourlyTimes, hourlyPrecip, targetDate, 0.01);
  }
  const rainWindowText = formatRainWindowText(groupRainWindows(rainyHours));

  return {
    targetDate,
    dateLabel: formatShortDateJa(targetDate),
    rainMm,
    probMax,
    tMax: Number.isFinite(tMaxRaw) ? round1(tMaxRaw) : null,
    tMin: Number.isFinite(tMinRaw) ? round1(tMinRaw) : null,
    weatherCode: Number.isFinite(codeRaw) ? codeRaw : null,
    peakHour,
    peakMmPerH,
    rainWindowText,
  };
}

function parseJstIsoMs(timeStr: string): number {
  const s = String(timeStr || "").trim();
  if (!s) return NaN;
  const hasTz = /(?:Z|[+-]\d{2}:\d{2})$/.test(s);
  return Date.parse(hasTz ? s : `${s}+09:00`);
}

function buildInterpolated15MinSamplesFromHourly(
  hTimes: string[],
  hTemps: unknown[],
): TempSample[] {
  const hourlyPoints: TempSample[] = [];
  for (let i = 0; i < hTimes.length; i++) {
    const tStr = String(hTimes[i] || "");
    const ms = parseJstIsoMs(tStr);
    const val = Number(hTemps[i]);
    if (!Number.isFinite(ms) || !Number.isFinite(val)) continue;
    hourlyPoints.push({ timeMs: ms, timeStr: tStr, tempC: round1(val) });
  }
  if (hourlyPoints.length === 0) return [];
  const out: TempSample[] = [];
  for (let i = 0; i < hourlyPoints.length; i++) {
    const cur = hourlyPoints[i];
    out.push(cur);
    const next = hourlyPoints[i + 1];
    if (!next || next.timeMs - cur.timeMs !== 3600000) continue;
    for (let q = 1; q <= 3; q++) {
      const ms = cur.timeMs + q * 15 * 60000;
      const d = new Date(ms + 9 * 3600 * 1000);
      const tStr = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
      const tempC = round1(cur.tempC + ((next.tempC - cur.tempC) * q) / 4);
      out.push({ timeMs: ms, timeStr: tStr, tempC });
    }
  }
  return out;
}

async function fetchHouseVentilationData(lat: number, lng: number): Promise<HouseVentilationData> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    `&current=temperature_2m&minutely_15=temperature_2m&hourly=temperature_2m` +
    `&past_minutely_15=16&forecast_days=2&timezone=Asia%2FTokyo`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`気温データ取得エラー (Open-Meteo HTTP ${res.status})`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  const currentObj = (data.current && typeof data.current === "object" ? data.current : {}) as Record<string, unknown>;
  const m15 = (data.minutely_15 && typeof data.minutely_15 === "object" ? data.minutely_15 : {}) as Record<string, unknown[]>;
  const hourly = (data.hourly && typeof data.hourly === "object" ? data.hourly : {}) as Record<string, unknown[]>;

  const mTimes = Array.isArray(m15.time) ? m15.time.map(String) : [];
  const mTemps = Array.isArray(m15.temperature_2m) ? m15.temperature_2m : [];
  let samples: TempSample[] = [];
  for (let i = 0; i < mTimes.length; i++) {
    const ms = parseJstIsoMs(mTimes[i]);
    const val = Number(mTemps[i]);
    if (!Number.isFinite(ms) || !Number.isFinite(val)) continue;
    samples.push({ timeMs: ms, timeStr: mTimes[i], tempC: round1(val) });
  }

  let source: "minutely_15" | "hourly_interpolated" = "minutely_15";
  if (samples.length < 4) {
    const hTimes = Array.isArray(hourly.time) ? hourly.time.map(String) : [];
    const hTemps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
    samples = buildInterpolated15MinSamplesFromHourly(hTimes, hTemps);
    source = "hourly_interpolated";
  }
  samples.sort((a, b) => a.timeMs - b.timeMs);

  const curRaw = Number(currentObj.temperature_2m);
  let currentTempC = Number.isFinite(curRaw) ? round1(curRaw) : NaN;
  if (!Number.isFinite(currentTempC) && samples.length > 0) {
    const nowMs = Date.now();
    const past = samples.filter((s) => s.timeMs <= nowMs);
    currentTempC = past.length ? past[past.length - 1].tempC : samples[0].tempC;
  }
  if (!Number.isFinite(currentTempC)) {
    throw new Error("現在の外気温データを取得できませんでした");
  }

  return { currentTempC, samples, source };
}

function calcSustainedMinutes(
  pastSamples: TempSample[],
  nowMs: number,
  predicate: (tempC: number) => boolean,
): number {
  let earliestMs: number | null = null;
  for (let i = pastSamples.length - 1; i >= 0; i--) {
    const s = pastSamples[i];
    if (!predicate(s.tempC)) break;
    earliestMs = s.timeMs;
  }
  if (earliestMs == null) return 0;
  return Math.max(0, Math.round((nowMs - earliestMs) / 60000));
}

function evaluateHouseVentilation(
  data: HouseVentilationData,
  cond: HouseVentilationCondition,
  nowMs = Date.now(),
): HouseVentilationEvaluation {
  const targetDate = getJstNowParts(nowMs).ymd;
  const currentTempC = data.currentTempC;
  const pastSamples = data.samples.filter((s) => s.timeMs <= nowMs);
  const sustainMs = Math.max(0, cond.sustainMinutes) * 60000;
  const sustainWindowStart = nowMs - sustainMs;
  const windowSamples = pastSamples.filter((s) => s.timeMs >= sustainWindowStart);

  const futureEndMs = nowMs + Math.max(0, cond.forecastLeadMinutes) * 60000;
  const futureSamples = data.samples.filter((s) => s.timeMs > nowMs && s.timeMs <= futureEndMs);
  let forecastMaxC: number | null = null;
  let forecastMinC: number | null = null;
  for (const s of futureSamples) {
    if (forecastMaxC == null || s.tempC > forecastMaxC) forecastMaxC = s.tempC;
    if (forecastMinC == null || s.tempC < forecastMinC) forecastMinC = s.tempC;
  }

  const isOpenTemp = (t: number) => t >= cond.openTempC;
  const isCloseTemp = (t: number) => t <= cond.closeTempC;

  // 1. 開ける温度判定
  if (isOpenTemp(currentTempC)) {
    const sustainedMinutes = calcSustainedMinutes(pastSamples, nowMs, isOpenTemp);
    const windowAllOk = cond.sustainMinutes <= 0 ||
      (windowSamples.length > 0 && windowSamples.every((s) => isOpenTemp(s.tempC)));
    if (windowAllOk) {
      return {
        alertKind: "open",
        matched: true,
        targetDate,
        currentTempC,
        sustainedMinutes,
        forecastTempC: null,
        forecastTimeLabel: "",
        forecastMaxC,
        forecastMinC,
        reasonText: cond.sustainMinutes > 0
          ? `外気温 ${currentTempC}℃（開ける基準 ${cond.openTempC}℃以上を ${sustainedMinutes}分継続）`
          : `外気温 ${currentTempC}℃（開ける基準 ${cond.openTempC}℃以上に到達）`,
      };
    }
  }

  // 2. 閉める温度判定
  if (isCloseTemp(currentTempC)) {
    const sustainedMinutes = calcSustainedMinutes(pastSamples, nowMs, isCloseTemp);
    const windowAllOk = cond.sustainMinutes <= 0 ||
      (windowSamples.length > 0 && windowSamples.every((s) => isCloseTemp(s.tempC)));
    if (windowAllOk) {
      return {
        alertKind: "close",
        matched: true,
        targetDate,
        currentTempC,
        sustainedMinutes,
        forecastTempC: null,
        forecastTimeLabel: "",
        forecastMaxC,
        forecastMinC,
        reasonText: cond.sustainMinutes > 0
          ? `外気温 ${currentTempC}℃（閉める基準 ${cond.closeTempC}℃以下を ${sustainedMinutes}分継続）`
          : `外気温 ${currentTempC}℃（閉める基準 ${cond.closeTempC}℃以下に到達）`,
      };
    }
  }

  // 3. 事前予報判定（設定温度に近づいてきたら）
  if (cond.forecastEnabled && cond.forecastLeadMinutes > 0 && futureSamples.length > 0) {
    if (currentTempC < cond.openTempC) {
      const preOpenHit = futureSamples.find(
        (s) => s.tempC >= cond.openTempC - cond.forecastMarginC && (s.tempC > currentTempC || s.tempC >= cond.openTempC),
      );
      if (preOpenHit) {
        const timeLabel = preOpenHit.timeStr.slice(11, 16) || "";
        return {
          alertKind: "pre_open",
          matched: true,
          targetDate,
          currentTempC,
          sustainedMinutes: 0,
          forecastTempC: preOpenHit.tempC,
          forecastTimeLabel: timeLabel,
          forecastMaxC,
          forecastMinC,
          reasonText: `${timeLabel}頃に ${preOpenHit.tempC}℃ 予想（現在 ${currentTempC}℃ ／ 開ける基準 ${cond.openTempC}℃ に接近）`,
        };
      }
    }

    if (currentTempC > cond.closeTempC) {
      const preCloseHit = futureSamples.find(
        (s) => s.tempC <= cond.closeTempC + cond.forecastMarginC && (s.tempC < currentTempC || s.tempC <= cond.closeTempC),
      );
      if (preCloseHit) {
        const timeLabel = preCloseHit.timeStr.slice(11, 16) || "";
        return {
          alertKind: "pre_close",
          matched: true,
          targetDate,
          currentTempC,
          sustainedMinutes: 0,
          forecastTempC: preCloseHit.tempC,
          forecastTimeLabel: timeLabel,
          forecastMaxC,
          forecastMinC,
          reasonText: `${timeLabel}頃に ${preCloseHit.tempC}℃ 予想（現在 ${currentTempC}℃ ／ 閉める基準 ${cond.closeTempC}℃ に接近）`,
        };
      }
    }
  }

  let waitReason = `現在 ${currentTempC}℃（開ける ${cond.openTempC}℃以上 / 閉める ${cond.closeTempC}℃以下の範囲外）`;
  if (isOpenTemp(currentTempC) && cond.sustainMinutes > 0) {
    const mins = calcSustainedMinutes(pastSamples, nowMs, isOpenTemp);
    waitReason = `現在 ${currentTempC}℃（開ける基準到達中: ${mins}分 / 必要継続 ${cond.sustainMinutes}分）`;
  } else if (isCloseTemp(currentTempC) && cond.sustainMinutes > 0) {
    const mins = calcSustainedMinutes(pastSamples, nowMs, isCloseTemp);
    waitReason = `現在 ${currentTempC}℃（閉める基準到達中: ${mins}分 / 必要継続 ${cond.sustainMinutes}分）`;
  }

  return {
    alertKind: "none",
    matched: false,
    targetDate,
    currentTempC,
    sustainedMinutes: 0,
    forecastTempC: null,
    forecastTimeLabel: "",
    forecastMaxC,
    forecastMinC,
    reasonText: waitReason,
  };
}

function composeHouseVentilationContent(
  orgName: string,
  locLabel: string,
  rule: HouseVentilationRule,
  ev: HouseVentilationEvaluation,
  targetHouses: EnrichedFieldOption[] = [],
) {
  const c = rule.condition;
  const housePrefix = formatHouseTitlePrefix(targetHouses);
  let title = "";
  let leadLine = "";
  let actionHint = "";

  if (ev.alertKind === "open") {
    const sustainTxt = c.sustainMinutes > 0 ? `・${ev.sustainedMinutes}分継続` : "";
    title = `🪟【ハウスを開ける】${housePrefix}外気温 ${ev.currentTempC}℃（基準 ${c.openTempC}℃以上${sustainTxt}）`;
    leadLine = `外気温が ${ev.currentTempC}℃ になりました（開ける基準 ${c.openTempC}℃以上${sustainTxt}）。ハウスの窓を開けて換気してください。`;
    actionHint = "ハウスの側窓・天窓の開放をご確認のうえ、過昇温を防いでください。";
  } else if (ev.alertKind === "close") {
    const sustainTxt = c.sustainMinutes > 0 ? `・${ev.sustainedMinutes}分継続` : "";
    title = `🪟【ハウスを閉める】${housePrefix}外気温 ${ev.currentTempC}℃（基準 ${c.closeTempC}℃以下${sustainTxt}）`;
    leadLine = `外気温が ${ev.currentTempC}℃ に下がりました（閉める基準 ${c.closeTempC}℃以下${sustainTxt}）。ハウスの窓を閉めて保温してください。`;
    actionHint = "ハウスの窓・扉の閉め忘れがないかご確認ください。";
  } else if (ev.alertKind === "pre_open") {
    title = `🌤️【開ける事前予報】${housePrefix}${ev.forecastTimeLabel}頃に ${ev.forecastTempC}℃ 予想（現在 ${ev.currentTempC}℃ / 基準 ${c.openTempC}℃）`;
    leadLine = `${ev.forecastTimeLabel}頃に外気温が ${ev.forecastTempC}℃ まで上昇し、開ける基準（${c.openTempC}℃）に近づく予報です。`;
    actionHint = "まもなく換気タイミングになります。開窓の準備をご検討ください。";
  } else if (ev.alertKind === "pre_close") {
    title = `🌆【閉める事前予報】${housePrefix}${ev.forecastTimeLabel}頃に ${ev.forecastTempC}℃ 予想（現在 ${ev.currentTempC}℃ / 基準 ${c.closeTempC}℃）`;
    leadLine = `${ev.forecastTimeLabel}頃に外気温が ${ev.forecastTempC}℃ まで低下し、閉める基準（${c.closeTempC}℃）に近づく予報です。`;
    actionHint = "まもなく保温タイミングになります。閉窓の準備をご検討ください。";
  } else {
    title = `🌡️ 外気温 ${ev.currentTempC}℃（基準内）`;
    leadLine = ev.reasonText;
    actionHint = "";
  }

  const parts = [leadLine];
  if (targetHouses.length > 0) {
    parts.push("・対象ハウス:");
    for (const h of targetHouses.slice(0, 15)) {
      parts.push(`  - ${h.name}（作物: ${h.plantedCrops.length > 0 ? h.plantedCrops.join("・") : "未定植"}）`);
    }
    if (targetHouses.length > 15) {
      parts.push(`  - ほか ${targetHouses.length - 15}棟`);
    }
  }
  parts.push(`・現在外気温: ${ev.currentTempC}℃`);
  parts.push(`・基準設定: 開ける ${c.openTempC}℃以上 / 閉める ${c.closeTempC}℃以下（継続 ${c.sustainMinutes}分）`);
  if (ev.forecastMaxC != null && ev.forecastMinC != null) {
    parts.push(`・今後${c.forecastLeadMinutes}分の予想範囲: ${ev.forecastMinC}℃ 〜 ${ev.forecastMaxC}℃`);
  }
  parts.push(`・判定地点: ${locLabel}`);

  const pushHouseSummary = targetHouses.length > 0
    ? `対象: ${targetHouses.slice(0, 3).map((h) => h.plantedCrops.length > 0 ? `${h.name}(${h.plantedCrops.slice(0, 2).join("・")})` : h.name).join("、")}${targetHouses.length > 3 ? ` ほか${targetHouses.length - 3}棟` : ""}｜`
    : "";
  const pushBody = `${pushHouseSummary}現在 ${ev.currentTempC}℃（開 ${c.openTempC}℃ / 閉 ${c.closeTempC}℃）${pushHouseSummary ? "" : `｜${locLabel}`}`;
  const emailSubject = `【情熱MAP】${orgName ? `${orgName} ` : ""}${title}`;
  const emailText = [
    `${orgName || "情熱MAP"} ハウス換気（外気温）アラート`,
    "",
    ...parts,
    "",
    actionHint,
    "※送信条件・通知先・温度基準は情熱MAPの「🔔 通知設定」から変更できます。",
  ].filter(Boolean).join("\n");

  return {
    title,
    inAppBody: parts.join("\n"),
    pushBody,
    emailSubject,
    emailText,
  };
}
interface MemberRow {
  id: string;
  display_name: string;
  role: string;
  email: string | null;
  department: string | null;
  location: string | null;
}

function resolveTargetMembersByRecipients(
  members: MemberRow[],
  recipients: { mode: "all" | "admins" | "selected"; memberIds: string[]; extraEmails: string[] },
): MemberRow[] {
  const mode = recipients.mode;
  if (mode === "admins") {
    return members.filter((m) => isAdminRole(m.role));
  }
  if (mode === "selected") {
    const idSet = new Set(recipients.memberIds);
    return members.filter((m) => idSet.has(m.id));
  }
  return members;
}

function resolveTargetMembers(members: MemberRow[], rule: NotificationRule): MemberRow[] {
  return resolveTargetMembersByRecipients(members, rule.recipients);
}

function composeRainAlertContent(
  orgName: string,
  locLabel: string,
  rule: RainNotificationRule,
  forecast: RainForecastResult,
) {
  const dayWord = rule.condition.dayOffset === 1 ? "明日" : (rule.condition.dayOffset === 0 ? "今日" : `${rule.condition.dayOffset}日後`);
  const title = `☔ ${dayWord}(${forecast.dateLabel}) 雨予報 ${forecast.rainMm}mm`;
  const parts: string[] = [
    `${dayWord} ${forecast.dateLabel} は合計 ${forecast.rainMm}mm の雨が予想されています（通知基準: ${rule.condition.minRainMm}mm以上）。`,
    `・最大降水確率: ${forecast.probMax}%`,
  ];
  if (forecast.rainWindowText) {
    parts.push(`・降りそうな時間: ${formatRainWhenDetail(forecast.rainWindowText, forecast.peakHour, forecast.peakMmPerH, true)}`);
  }
  if (forecast.tMax != null && forecast.tMin != null) {
    parts.push(`・予想気温: 最高 ${forecast.tMax}℃ / 最低 ${forecast.tMin}℃`);
  }
  parts.push(`・判定地点: ${locLabel}`);

  const pushBody = forecast.rainWindowText
    ? `${forecast.rainWindowText}｜合計 ${forecast.rainMm}mm`
    : `合計 ${forecast.rainMm}mm / 確率 ${forecast.probMax}%｜${locLabel}`;

  const emailSubject = `【情熱MAP】${orgName ? `${orgName} ` : ""}${title}`;
  const emailText = [
    `${orgName || "情熱MAP"} 気象アラート通知`,
    "",
    ...parts,
    "",
    "作業予定や防除・排水対策の確認にお役立てください。",
    "※送信条件・通知先・時刻は情熱MAPの「🔔 通知設定」から変更できます。",
  ].join("\n");

  return {
    title,
    inAppBody: parts.join("\n"),
    pushBody,
    emailSubject,
    emailText,
  };
}

async function resolveCaller(req: Request) {
  const supabaseUrl = requireEnv("SUPABASE_URL");
  const anonKey = requireEnv("SUPABASE_ANON_KEY");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new HttpError(401, "認証トークンが必要です");

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser(token);
  if (userErr || !userData?.user) throw new HttpError(401, "認証セッションが無効です");

  const admin = createClient(supabaseUrl, serviceKey);
  const { data: memberships, error: memErr } = await admin
    .from("org_members")
    .select("id, org_id, role, display_name, email, department, location")
    .eq("auth_user_id", userData.user.id)
    .eq("is_active", true);
  if (memErr) throw new HttpError(500, "組織メンバー情報の取得に失敗しました");
  if (!memberships || memberships.length === 0) throw new HttpError(403, "有効な所属組織が見つかりません");

  return { admin, authUserId: userData.user.id, memberships: memberships as Membership[] };
}

function pickMembership(memberships: Membership[], requestedOrgId: string): Membership | null {
  if (requestedOrgId) return memberships.find((m) => m.org_id === requestedOrgId) || null;
  return memberships[0] || null;
}

async function loadOrgAndSettings(admin: SupabaseClient, orgId: string) {
  const [orgRes, setRes] = await Promise.all([
    admin.from("organizations").select("id, name, slug").eq("id", orgId).limit(1),
    admin.from("org_settings").select("value").eq("org_id", orgId).eq("setting_key", SETTINGS_KEY).limit(1),
  ]);
  if (orgRes.error) throw new Error(orgRes.error.message);
  if (setRes.error) throw new Error(setRes.error.message);
  const org = orgRes.data?.[0] as { id: string; name: string; slug: string } | undefined;
  const raw = setRes.data?.[0]?.value;
  return {
    org: org || { id: orgId, name: "", slug: "" },
    hasSavedSettings: Boolean(raw),
    settings: normalizeNotificationSettings(raw),
  };
}

async function loadActiveMembers(admin: SupabaseClient, orgId: string): Promise<MemberRow[]> {
  const { data, error } = await admin
    .from("org_members")
    .select("id, display_name, role, email, department, location")
    .eq("org_id", orgId)
    .eq("is_active", true)
    .order("display_name", { ascending: true });
  if (error) throw new Error(error.message);
  return (data || []) as MemberRow[];
}

async function wasAlreadyDelivered(
  admin: SupabaseClient,
  orgId: string,
  ruleKey: string,
  targetDate: string,
  slotKey: string,
  channel: string,
  recipientTarget: string,
): Promise<boolean> {
  if (!slotKey || slotKey.startsWith("manual_")) return false;
  const { data, error } = await admin
    .from("notification_deliveries")
    .select("id")
    .eq("org_id", orgId)
    .eq("rule_key", ruleKey)
    .eq("target_date", targetDate)
    .eq("slot_key", slotKey)
    .eq("channel", channel)
    .eq("recipient_target", recipientTarget)
    .eq("status", "sent")
    .limit(1);
  if (error) return false;
  return Boolean(data && data.length > 0);
}

async function wasDeliveredWithinCooldown(
  admin: SupabaseClient,
  orgId: string,
  ruleKey: string,
  alertKind: HouseVentAlertKind,
  cooldownMinutes: number,
): Promise<boolean> {
  if (alertKind === "none" || cooldownMinutes <= 0) return false;
  const cutoffIso = new Date(Date.now() - cooldownMinutes * 60000).toISOString();
  const { data, error } = await admin
    .from("notification_deliveries")
    .select("slot_key")
    .eq("org_id", orgId)
    .eq("rule_key", ruleKey)
    .eq("status", "sent")
    .gte("created_at", cutoffIso)
    .limit(100);
  if (error || !data) return false;

  const prefixes = [`${alertKind}_`];
  if (alertKind === "pre_open") prefixes.push("open_");
  if (alertKind === "pre_close") prefixes.push("close_");

  return (data as Array<{ slot_key: string }>).some((row) => {
    const sk = String(row.slot_key || "");
    if (!sk || sk.startsWith("manual_")) return false;
    return prefixes.some((p) => sk.startsWith(p));
  });
}

async function wasMarketCropsRecentlyNotified(
  admin: SupabaseClient,
  orgId: string,
  cooldownHours: number,
): Promise<Set<string>> {
  const notified = new Set<string>();
  if (!cooldownHours || cooldownHours <= 0) return notified;
  const cutoffIso = new Date(Date.now() - cooldownHours * 3600 * 1000).toISOString();
  const { data, error } = await admin
    .from("notification_deliveries")
    .select("slot_key, payload")
    .eq("org_id", orgId)
    .eq("rule_key", "market_price_surge")
    .eq("status", "sent")
    .gte("created_at", cutoffIso)
    .limit(100);
  if (error || !data) return notified;
  for (const row of data as Array<{ slot_key?: string; payload?: Record<string, unknown> }>) {
    const sk = String(row.slot_key || "");
    if (!sk || sk.startsWith("manual_")) continue;
    const names = row.payload?.matchedCropNames;
    if (Array.isArray(names)) {
      for (const n of names) {
        const s = String(n || "").trim();
        if (s) notified.add(s);
      }
    }
  }
  return notified;
}

async function recordDelivery(
  admin: SupabaseClient,
  row: {
    org_id: string;
    rule_key: string;
    target_date: string;
    slot_key: string;
    channel: "in_app" | "email" | "web_push" | "line" | "webhook";
    recipient_member_id?: string | null;
    recipient_target: string;
    title: string;
    body: string;
    payload?: Record<string, unknown>;
    status: "sent" | "failed" | "skipped";
    error_message?: string;
  },
) {
  const { error } = await admin.from("notification_deliveries").insert({
    org_id: row.org_id,
    rule_key: row.rule_key,
    target_date: row.target_date,
    slot_key: row.slot_key,
    channel: row.channel,
    recipient_member_id: row.recipient_member_id || null,
    recipient_target: row.recipient_target,
    title: row.title,
    body: row.body,
    payload: row.payload || {},
    status: row.status,
    error_message: (row.error_message || "").slice(0, 300),
  });
  if (error) {
    // 競合時（同一スロット既送）は無視してよい
    if (!String(error.message || "").includes("duplicate")) {
      console.warn("[notification_deliveries insert]", error.message);
    }
  }
}

async function deliverRuleNotificationChannels(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  rule: NotificationRule;
  targetDate: string;
  slotKey: string;
  content: {
    title: string;
    inAppBody: string;
    pushBody: string;
    emailSubject: string;
    emailText: string;
  };
  commonPayload: Record<string, unknown>;
  pushTag: string;
  pushData: Record<string, unknown>;
  targetMembers: MemberRow[];
}) {
  const {
    admin,
    org,
    settings,
    rule,
    targetDate,
    slotKey,
    content,
    commonPayload,
    pushTag,
    pushData,
    targetMembers,
  } = opts;

  let inAppSent = 0;
  let emailSent = 0;
  let emailFailed = 0;
  let pushSent = 0;
  let pushFailed = 0;

  // 1. アプリ内通知
  if (rule.channels.inApp) {
    const dup = await wasAlreadyDelivered(
      admin,
      org.id,
      rule.key,
      targetDate,
      slotKey,
      "in_app",
      "org",
    );
    if (!dup) {
      await recordDelivery(admin, {
        org_id: org.id,
        rule_key: rule.key,
        target_date: targetDate,
        slot_key: slotKey,
        channel: "in_app",
        recipient_target: "org",
        title: content.title,
        body: content.inAppBody,
        payload: commonPayload,
        status: "sent",
      });
      inAppSent = 1;
    }
  }

  // 2. メール通知
  if (rule.channels.email) {
    const mailProvider = resolveMailProvider();
    const emailTargets = new Map<string, string | null>();
    for (const m of targetMembers) {
      const em = String(m.email || "").trim();
      if (isEmail(em)) {
        const key = em.toLowerCase();
        if (!emailTargets.has(key)) emailTargets.set(key, m.id);
      }
    }
    for (const extra of rule.recipients.extraEmails) {
      if (isEmail(extra)) {
        const key = extra.toLowerCase();
        if (!emailTargets.has(key)) emailTargets.set(key, null);
      }
    }

    if (mailProvider && emailTargets.size > 0) {
      for (const [emailLower, memberId] of emailTargets.entries()) {
        const dup = await wasAlreadyDelivered(
          admin,
          org.id,
          rule.key,
          targetDate,
          slotKey,
          "email",
          emailLower,
        );
        if (dup) continue;
        try {
          await sendMail(mailProvider, {
            fromName: settings.emailSenderName || DEFAULT_SENDER_NAME,
            to: [emailLower],
            subject: content.emailSubject,
            text: content.emailText,
          });
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "email",
            recipient_member_id: memberId,
            recipient_target: emailLower,
            title: content.emailSubject,
            body: content.pushBody,
            payload: commonPayload,
            status: "sent",
          });
          emailSent++;
        } catch (err) {
          emailFailed++;
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "email",
            recipient_member_id: memberId,
            recipient_target: emailLower,
            title: content.emailSubject,
            body: content.pushBody,
            payload: commonPayload,
            status: "failed",
            error_message: errorMessage(err),
          });
        }
      }
    }
  }

  // 3. Web Push / Android FCM 通知
  if (rule.channels.webPush) {
    const vapid = resolveVapidConfig();
    const fcm = resolveFcmConfig();
    const targetMemberIds = targetMembers.map((m) => m.id);
    if ((vapid || fcm) && targetMemberIds.length > 0) {
      const { data: subs, error: subErr } = await admin
        .from("push_subscriptions")
        .select("id, member_id, endpoint, p256dh, auth_secret")
        .eq("org_id", org.id)
        .eq("is_active", true)
        .in("member_id", targetMemberIds);
      if (subErr) throw new Error(subErr.message);

      for (const sub of (subs || []) as Array<{
        id: string;
        member_id: string;
        endpoint: string;
        p256dh: string;
        auth_secret: string;
      }>) {
        const dup = await wasAlreadyDelivered(
          admin,
          org.id,
          rule.key,
          targetDate,
          slotKey,
          "web_push",
          sub.id,
        );
        if (dup) continue;

        const pushRes = await sendPushToSubscription(vapid, fcm, sub, {
          title: content.title,
          body: content.pushBody,
          icon: "/icon.png",
          badge: "/icon.png",
          tag: pushTag,
          url: pushData && typeof pushData.url === "string" ? pushData.url : APP_URL_FALLBACK,
          renotify: typeof pushData.renotify === "boolean" ? pushData.renotify : true,
          data: pushData,
        });

        if (pushRes.skipped) continue;
        if (pushRes.ok) {
          pushSent++;
          await admin
            .from("push_subscriptions")
            .update({ last_used_at: new Date().toISOString() })
            .eq("id", sub.id);
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: content.title,
            body: content.pushBody,
            payload: commonPayload,
            status: "sent",
          });
        } else {
          pushFailed++;
          if (pushRes.expired) {
            await admin
              .from("push_subscriptions")
              .update({ is_active: false })
              .eq("id", sub.id);
          }
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: content.title,
            body: content.pushBody,
            payload: commonPayload,
            status: "failed",
            error_message: pushRes.error || `HTTP ${pushRes.status}`,
          });
        }
      }
    }
  }

  return { inAppSent, emailSent, emailFailed, pushSent, pushFailed };
}

async function dispatchHouseVentilationForOrg(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  rule: HouseVentilationRule;
  slotKeyPrefix: string;
  dispatch: boolean;
  forceIgnoreThreshold?: boolean;
}) {
  const { admin, org, settings, rule, slotKeyPrefix, dispatch, forceIgnoreThreshold } = opts;
  const fieldOptions = await loadFieldOptions(admin, org.id);
  const targetHouses = resolveTargetHouseFields(fieldOptions, rule);
  const loc = resolveHouseVentLocation(settings.location, fieldOptions, targetHouses);
  if (!loc) {
    throw new HttpError(400, "判定地点（登録圃場の座標または緯度・経度）が設定されていません");
  }

  const data = await fetchHouseVentilationData(loc.lat, loc.lng);
  const evaluation = evaluateHouseVentilation(data, rule.condition);
  const houseSummaries = targetHouses.map((h) => ({
    id: h.id,
    legacyId: h.legacyId,
    name: h.name,
    locationName: h.locationName,
    plantedCrops: h.plantedCrops,
    currentCrop: h.currentCrop,
  }));

  const summary = {
    ruleKey: rule.key,
    location: loc,
    houses: houseSummaries,
    evaluation,
    matched: evaluation.matched,
    dispatched: false,
    inAppSent: 0,
    emailSent: 0,
    emailFailed: 0,
    pushSent: 0,
    pushFailed: 0,
    skippedReason: "",
  };

  if (!dispatch) return summary;
  if (!evaluation.matched && !forceIgnoreThreshold) {
    summary.skippedReason = "below_threshold";
    return summary;
  }

  const isCronMode = slotKeyPrefix !== "" && !slotKeyPrefix.startsWith("manual_");
  if (isCronMode && evaluation.matched) {
    const inCooldown = await wasDeliveredWithinCooldown(
      admin,
      org.id,
      rule.key,
      evaluation.alertKind,
      rule.condition.cooldownMinutes,
    );
    if (inCooldown) {
      summary.skippedReason = "cooldown";
      return summary;
    }
  }

  const slotKey = isCronMode
    ? `${evaluation.alertKind}_${getJstNowParts().hhmm}`
    : (slotKeyPrefix || `manual_${crypto.randomUUID()}`);

  const members = await loadActiveMembers(admin, org.id);
  const targetMembers = resolveTargetMembers(members, rule);
  const content = composeHouseVentilationContent(org.name, loc.label, rule, evaluation, targetHouses);
  const commonPayload = {
    locationLabel: loc.label,
    lat: loc.lat,
    lng: loc.lng,
    alertKind: evaluation.alertKind,
    currentTempC: evaluation.currentTempC,
    openTempC: rule.condition.openTempC,
    closeTempC: rule.condition.closeTempC,
    sustainMinutes: rule.condition.sustainMinutes,
    sustainedMinutes: evaluation.sustainedMinutes,
    forecastTempC: evaluation.forecastTempC,
    forecastTimeLabel: evaluation.forecastTimeLabel,
    forecastMaxC: evaluation.forecastMaxC,
    forecastMinC: evaluation.forecastMinC,
    houses: houseSummaries,
    recipientMode: rule.recipients.mode,
    memberIds: targetMembers.map((m) => m.id),
  };

  const counts = await deliverRuleNotificationChannels({
    admin,
    org,
    settings,
    rule,
    targetDate: evaluation.targetDate,
    slotKey,
    content,
    commonPayload,
    pushTag: `house-vent-${evaluation.alertKind}-${evaluation.targetDate}`,
    pushData: {
      ruleKey: rule.key,
      alertKind: evaluation.alertKind,
      targetDate: evaluation.targetDate,
      currentTempC: evaluation.currentTempC,
    },
    targetMembers,
  });

  summary.dispatched = true;
  summary.inAppSent = counts.inAppSent;
  summary.emailSent = counts.emailSent;
  summary.emailFailed = counts.emailFailed;
  summary.pushSent = counts.pushSent;
  summary.pushFailed = counts.pushFailed;
  return summary;
}

async function dispatchMarketPriceSurgeForOrg(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  rule: MarketPriceSurgeRule;
  slotKey: string;
  dispatch: boolean;
  forceIgnoreThreshold?: boolean;
}) {
  const { admin, org, settings, rule, slotKey, dispatch, forceIgnoreThreshold } = opts;
  const fieldOptions = await loadFieldOptions(admin, org.id).catch(() => []);
  const fallbackLoc = resolveLocationFromFields(settings.location, fieldOptions);
  const evaluation = await evaluateMarketPriceSurge({
    admin,
    orgId: org.id,
    rule,
    fallbackLocation: fallbackLoc,
  });

  const summary = {
    ruleKey: rule.key,
    market: evaluation.market,
    evaluation,
    matched: evaluation.matched,
    dispatched: false,
    inAppSent: 0,
    emailSent: 0,
    emailFailed: 0,
    pushSent: 0,
    pushFailed: 0,
    skippedReason: "",
  };

  if (!dispatch) return summary;
  let targetCrops = evaluation.matchedCrops;
  if (!targetCrops.length && forceIgnoreThreshold) {
    targetCrops = evaluation.crops.slice(0, 3);
  }
  if (!targetCrops.length) {
    summary.skippedReason = "below_threshold";
    return summary;
  }

  const isCronMode = slotKey !== "" && !slotKey.startsWith("manual_");
  if (isCronMode && rule.condition.cooldownHours > 0) {
    const recentSet = await wasMarketCropsRecentlyNotified(admin, org.id, rule.condition.cooldownHours);
    if (recentSet.size > 0) {
      targetCrops = targetCrops.filter((c) => !recentSet.has(c.cropName));
      if (!targetCrops.length) {
        summary.skippedReason = "cooldown";
        return summary;
      }
    }
  }

  const members = await loadActiveMembers(admin, org.id);
  const targetMembers = resolveTargetMembers(members, rule);
  const content = composeMarketSurgeContent(
    org.name,
    evaluation.market,
    targetCrops,
    rule.condition.minRisePct,
    evaluation.latestMarketDate,
  );
  const matchedCropNames = targetCrops.map((c) => c.cropName);
  const commonPayload = {
    kind: "market_alert",
    marketRegion: evaluation.market.region,
    marketLabel: evaluation.market.label,
    latestMarketDate: evaluation.latestMarketDate,
    minRisePct: rule.condition.minRisePct,
    matchedCropNames,
    matchedCrops: targetCrops.slice(0, 5).map((c) => ({
      cropName: c.cropName,
      anchorPerKg: c.anchorPerKg,
      predictedMidPerKg: c.predictedMidPerKg,
      expectedRisePct: c.expectedRisePct,
      weatherComponentPct: c.weatherComponentPct,
      reasons: c.reasons,
    })),
    recipientMode: rule.recipients.mode,
    memberIds: targetMembers.map((m) => m.id),
  };

  const counts = await deliverRuleNotificationChannels({
    admin,
    org,
    settings,
    rule,
    targetDate: evaluation.targetDate,
    slotKey: slotKey || `manual_${crypto.randomUUID()}`,
    content,
    commonPayload,
    pushTag: `market-surge-${evaluation.targetDate}`,
    pushData: {
      ruleKey: rule.key,
      url: APP_URL_MARKET,
      targetDate: evaluation.targetDate,
      marketRegion: evaluation.market.region,
      matchedCropNames,
    },
    targetMembers,
  });

  summary.dispatched = true;
  summary.inAppSent = counts.inAppSent;
  summary.emailSent = counts.emailSent;
  summary.emailFailed = counts.emailFailed;
  summary.pushSent = counts.pushSent;
  summary.pushFailed = counts.pushFailed;
  return summary;
}

async function dispatchFindHubMoveForOrg(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  rule: FindHubSuddenMoveRule;
  events: FindHubMoveEvent[];
}) {
  const { admin, org, settings, rule, events } = opts;
  const summary = {
    ruleKey: rule.key,
    matched: events.length > 0,
    dispatched: false,
    eventCount: events.length,
    inAppSent: 0,
    emailSent: 0,
    emailFailed: 0,
    pushSent: 0,
    pushFailed: 0,
    skippedReason: "",
  };

  if (!rule.enabled) {
    summary.skippedReason = "disabled";
    return summary;
  }
  if (!events.length) {
    summary.skippedReason = "no_events";
    return summary;
  }

  const members = await loadActiveMembers(admin, org.id);
  const targetMembers = resolveTargetMembers(members, rule);

  for (const event of events) {
    const content = composeFindHubMoveContent(event);
    const seenMs = Date.parse(event.lastSeenAt);
    const targetDate = getJstNowParts(Number.isFinite(seenMs) ? seenMs : Date.now()).ymd;
    const slotKey = `${event.trackerId}:${event.lastSeenAt || targetDate}`.slice(0, 180);
    const commonPayload = {
      trackerId: event.trackerId,
      trackerName: event.trackerName,
      assetType: event.assetType,
      assetName: event.assetName,
      distanceM: event.distanceM,
      elapsedSec: event.elapsedSec,
      fromLat: event.fromLat,
      fromLng: event.fromLng,
      toLat: event.toLat,
      toLng: event.toLng,
      lastSeenAt: event.lastSeenAt,
      recipientMode: rule.recipients.mode,
      memberIds: targetMembers.map((m) => m.id),
    };

    const counts = await deliverRuleNotificationChannels({
      admin,
      org,
      settings,
      rule,
      targetDate,
      slotKey,
      content,
      commonPayload,
      pushTag: `find-move-${event.trackerId}`,
      pushData: {
        ruleKey: rule.key,
        trackerId: event.trackerId,
        url: APP_URL_FIND_MOVE,
      },
      targetMembers,
    });
    summary.inAppSent += counts.inAppSent;
    summary.emailSent += counts.emailSent;
    summary.emailFailed += counts.emailFailed;
    summary.pushSent += counts.pushSent;
    summary.pushFailed += counts.pushFailed;
  }

  summary.dispatched = true;
  return summary;
}

async function handleDispatchFindHubMove(
  admin: SupabaseClient,
  params: Record<string, unknown>,
) {
  const orgId = oneLine(params.orgId, 60);
  if (!orgId) throw new HttpError(400, "orgId が必要です");
  const events = parseFindHubMoveEvents(params.events);
  const loaded = await loadOrgAndSettings(admin, orgId);
  const rule = loaded.settings.rules.find(isFindHubSuddenMoveRule) || buildDefaultFindHubMoveRule();
  return await dispatchFindHubMoveForOrg({
    admin,
    org: loaded.org,
    settings: loaded.settings,
    rule,
    events,
  });
}

async function handleInspectPhotoAnomaly(
  admin: SupabaseClient,
  params: Record<string, unknown>,
) {
  const orgId = oneLine(params.orgId, 60);
  const assetId = oneLine(params.assetId, 80);
  const r2Key = oneLine(params.r2Key, 300);
  const photoUrl = String(params.photoUrl || "").trim();
  const category = oneLine(params.category, 60) || "other";
  const mimeType = oneLine(params.mimeType, 80).toLowerCase() || "image/jpeg";
  const linkedTable = oneLine(params.linkedTable, 80);
  const linkedRecordId = oneLine(params.linkedRecordId, 120);
  const uploadedBy = oneLine(params.uploadedBy, 80);

  if (!orgId || !photoUrl) {
    throw new HttpError(400, "orgId と photoUrl が必要です");
  }
  if (!mimeType.startsWith("image/")) {
    return { inspected: false, skippedReason: "not_image" };
  }
  if (linkedTable === "crop_decision_history") {
    return { inspected: false, skippedReason: "self_decision_photo" };
  }
  if (category === "quotation_files" || category === "croptype_files") {
    return { inspected: false, skippedReason: "excluded_category" };
  }

  const loaded = await loadOrgAndSettings(admin, orgId);
  const rule = loaded.settings.rules.find(isPhotoAnomalyAlertRule) || buildDefaultPhotoAnomalyRule();
  if (!rule.enabled) {
    return { inspected: false, skippedReason: "rule_disabled" };
  }
  if (!rule.condition.categories.includes(category as PhotoAnomalyAlertRule["condition"]["categories"][number])) {
    return { inspected: false, skippedReason: "category_disabled" };
  }

  const apiKey = Deno.env.get("GEMINI_API_KEY")?.trim();
  if (!apiKey) {
    return { inspected: false, skippedReason: "missing_gemini_api_key" };
  }

  // 投稿者名・圃場/作物コンテキストをベストエフォートで取得
  let uploaderName = "";
  let fieldName = "";
  let cropName = "";
  let workName = "";
  let fieldId = "";
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  try {
    if (uploadedBy && UUID_RE.test(uploadedBy)) {
      const { data: mem } = await admin
        .from("org_members")
        .select("display_name")
        .eq("org_id", orgId)
        .eq("id", uploadedBy)
        .maybeSingle();
      if (mem?.display_name) uploaderName = String(mem.display_name).trim();
    }
    if (linkedTable === "field_records" && linkedRecordId) {
      const q = admin
        .from("field_records")
        .select("field_id, field_name, crop_name, work_name")
        .eq("org_id", orgId);
      const { data: rec } = UUID_RE.test(linkedRecordId)
        ? await q.eq("id", linkedRecordId).maybeSingle()
        : await q.eq("legacy_id", linkedRecordId).maybeSingle();
      if (rec) {
        fieldId = String(rec.field_id || "");
        fieldName = String(rec.field_name || "").trim();
        cropName = String(rec.crop_name || "").trim();
        workName = String(rec.work_name || "").trim();
      }
    } else if (linkedTable === "fields" && linkedRecordId) {
      const q = admin
        .from("fields")
        .select("id, name")
        .eq("org_id", orgId);
      const { data: f } = UUID_RE.test(linkedRecordId)
        ? await q.eq("id", linkedRecordId).maybeSingle()
        : await q.eq("legacy_id", linkedRecordId).maybeSingle();
      if (f) {
        fieldId = String(f.id || "");
        fieldName = String(f.name || "").trim();
      }
    }
  } catch (ctxErr) {
    console.warn("[photo-anomaly context lookup warning]", errorMessage(ctxErr));
  }

  const contextHint = [
    fieldName ? `圃場/場所: ${fieldName}` : "",
    cropName ? `作物: ${cropName}` : "",
    workName ? `作業: ${workName}` : "",
  ].filter(Boolean).join(" / ");

  const evaluation = await evaluatePhotoAnomalyWithDecision({
    apiKey,
    photoUrl,
    mimeType,
    category,
    condition: rule.condition,
    contextHint,
  });

  if (!evaluation.isAnomaly) {
    return {
      inspected: true,
      isAnomaly: false,
      model: evaluation.model,
      fallbackFrom: evaluation.fallbackFrom,
      severityScore: evaluation.severityScore,
      primaryIssue: evaluation.primaryIssue,
      overallConfidence: evaluation.overallConfidence,
    };
  }

  const categoryLabel = PHOTO_ANOMALY_CATEGORY_LABELS[category] || category || "写真";
  const content = composePhotoAnomalyContent({
    orgName: loaded.org.name,
    categoryLabel,
    fieldName,
    cropName,
    workName,
    uploaderName,
    evaluation,
  });

  const members = await loadActiveMembers(admin, loaded.org.id);
  const targetMembers = resolveTargetMembers(members, rule);
  const targetDate = getJstNowParts().ymd;
  const slotKey = `photo_anomaly:${assetId || r2Key || crypto.randomUUID()}`.slice(0, 180);
  const commonPayload = {
    kind: "photo_anomaly_alert",
    assetId,
    r2Key,
    photoUrl,
    category,
    categoryLabel,
    linkedTable,
    linkedRecordId,
    fieldId,
    fieldName,
    cropName,
    workName,
    uploaderName,
    primaryIssue: evaluation.primaryIssue,
    primaryConfidence: evaluation.primaryConfidence,
    matchedIssues: evaluation.matchedIssues,
    severityScore: evaluation.severityScore,
    severityBestLevel: evaluation.severityBestLevel,
    overallConfidence: evaluation.overallConfidence,
    model: evaluation.model,
    fallbackFrom: evaluation.fallbackFrom,
    answers: evaluation.answers,
    recipientMode: rule.recipients.mode,
    memberIds: targetMembers.map((m) => m.id),
  };

  const counts = await deliverRuleNotificationChannels({
    admin,
    org: loaded.org,
    settings: loaded.settings,
    rule,
    targetDate,
    slotKey,
    content,
    commonPayload,
    pushTag: `photo-anomaly-${assetId || Date.now()}`,
    pushData: {
      ruleKey: rule.key,
      assetId,
      photoUrl,
      url: APP_URL_PHOTO_ANOMALY,
    },
    targetMembers,
  });

  return {
    inspected: true,
    isAnomaly: true,
    model: evaluation.model,
    fallbackFrom: evaluation.fallbackFrom,
    severityScore: evaluation.severityScore,
    primaryIssue: evaluation.primaryIssue,
    matchedIssues: evaluation.matchedIssues,
    overallConfidence: evaluation.overallConfidence,
    ...counts,
  };
}

function secretsEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function dispatchDailyMorningForOrg(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  rule: DailyMorningBriefRule;
  slotKey: string;
  dispatch: boolean;
  forceIgnoreThreshold?: boolean;
}) {
  const { admin, org, settings, rule, slotKey, dispatch, forceIgnoreThreshold } = opts;
  const evaluation = await evaluateDailyMorningBrief({
    admin,
    orgId: org.id,
    orgName: org.name,
    rule,
  });
  const summary = {
    ruleKey: rule.key,
    evaluation,
    matched: evaluation.hasContent || !rule.condition.skipIfEmpty,
    dispatched: false,
    inAppSent: 0,
    emailSent: 0,
    emailFailed: 0,
    pushSent: 0,
    pushFailed: 0,
    skippedReason: "",
  };
  if (!dispatch) return summary;
  if (!evaluation.hasContent && rule.condition.skipIfEmpty && !forceIgnoreThreshold) {
    summary.skippedReason = "empty";
    return summary;
  }
  const members = await loadActiveMembers(admin, org.id);
  const targetMembers = resolveTargetMembers(members, rule);
  const commonPayload = {
    kind: "daily_report",
    reportKind: "morning",
    totalCount: evaluation.totalCount,
    todayCount: evaluation.todayDailyItems.length + evaluation.todayWorkItems.length,
    overdueCount: evaluation.overdueItems.length,
    midWorkCount: evaluation.midWorkItems.length,
    outsourceCount: evaluation.outsourceItems.length,
    recipientMode: rule.recipients.mode,
    memberIds: targetMembers.map((m) => m.id),
  };
  const counts = await deliverRuleNotificationChannels({
    admin,
    org,
    settings,
    rule,
    targetDate: evaluation.targetDate,
    slotKey: slotKey || `manual_${crypto.randomUUID()}`,
    content: evaluation.content,
    commonPayload,
    pushTag: `daily-morning-${evaluation.targetDate}`,
    pushData: {
      ruleKey: rule.key,
      reportKind: "morning",
      url: APP_URL_DAILY_MORNING,
      targetDate: evaluation.targetDate,
    },
    targetMembers,
  });
  summary.dispatched = true;
  summary.inAppSent = counts.inAppSent;
  summary.emailSent = counts.emailSent;
  summary.emailFailed = counts.emailFailed;
  summary.pushSent = counts.pushSent;
  summary.pushFailed = counts.pushFailed;
  return summary;
}

async function dispatchDailyEveningForOrg(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  rule: DailyEveningSummaryRule;
  slotKey: string;
  dispatch: boolean;
  forceIgnoreThreshold?: boolean;
}) {
  const { admin, org, settings, rule, slotKey, dispatch, forceIgnoreThreshold } = opts;
  const evaluation = await evaluateDailyEveningSummary({
    admin,
    orgId: org.id,
    orgName: org.name,
    rule,
  });
  const summary = {
    ruleKey: rule.key,
    evaluation,
    matched: evaluation.hasContent || !rule.condition.skipIfEmpty,
    dispatched: false,
    inAppSent: 0,
    emailSent: 0,
    emailFailed: 0,
    pushSent: 0,
    pushFailed: 0,
    skippedReason: "",
  };
  if (!dispatch) return summary;
  if (!evaluation.hasContent && rule.condition.skipIfEmpty && !forceIgnoreThreshold) {
    summary.skippedReason = "empty";
    return summary;
  }
  const members = await loadActiveMembers(admin, org.id);
  const targetMembers = resolveTargetMembers(members, rule);
  const commonPayload = {
    kind: "daily_report",
    reportKind: "evening",
    workRecordCount: evaluation.workRecordCount,
    totalMinutes: evaluation.totalMinutes,
    workerCount: evaluation.workerNames.length,
    ongoingCount: evaluation.ongoingMidWorks.length,
    growthAlertCount: evaluation.growthAlerts.length,
    tomorrowCount: evaluation.tomorrowSchedules.length,
    recipientMode: rule.recipients.mode,
    memberIds: targetMembers.map((m) => m.id),
  };
  const counts = await deliverRuleNotificationChannels({
    admin,
    org,
    settings,
    rule,
    targetDate: evaluation.targetDate,
    slotKey: slotKey || `manual_${crypto.randomUUID()}`,
    content: evaluation.content,
    commonPayload,
    pushTag: `daily-evening-${evaluation.targetDate}`,
    pushData: {
      ruleKey: rule.key,
      reportKind: "evening",
      url: APP_URL_DAILY_EVENING,
      targetDate: evaluation.targetDate,
    },
    targetMembers,
  });
  summary.dispatched = true;
  summary.inAppSent = counts.inAppSent;
  summary.emailSent = counts.emailSent;
  summary.emailFailed = counts.emailFailed;
  summary.pushSent = counts.pushSent;
  summary.pushFailed = counts.pushFailed;
  return summary;
}

async function dispatchAttendanceMissingForOrg(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  rule: AttendanceMissingRule;
  slotKey: string;
  dispatch: boolean;
  forceIgnoreThreshold?: boolean;
}) {
  const { admin, org, settings, rule, slotKey, dispatch } = opts;
  const evaluation = await evaluateAttendanceMissing({
    admin,
    orgId: org.id,
    orgName: org.name,
    rule,
  });
  const summary = {
    ruleKey: rule.key,
    evaluation,
    matched: evaluation.matched,
    dispatched: false,
    inAppSent: 0,
    emailSent: 0,
    emailFailed: 0,
    pushSent: 0,
    pushFailed: 0,
    skippedReason: "",
  };
  if (!dispatch) return summary;
  if (!evaluation.matched) {
    summary.skippedReason = evaluation.scheduledCount === 0 ? "no_scheduled_staff" : "all_clocked_in";
    return summary;
  }

  const baseSlot = slotKey || `manual_${crypto.randomUUID()}`;
  const isManual = baseSlot.startsWith("manual_");
  const selfSlot = isManual ? baseSlot : `${baseSlot}_self`;
  const mgrSlot = isManual ? baseSlot : `${baseSlot}_mgr`;
  const vapid = resolveVapidConfig();
  const fcm = resolveFcmConfig();
  const mailProvider = resolveMailProvider();

  let inAppSent = 0;
  let emailSent = 0;
  let emailFailed = 0;
  let pushSent = 0;
  let pushFailed = 0;

  // 1. 未出勤の本人への通知
  if (rule.condition.notifySelf) {
    const missingIds = evaluation.missingMembers.map((m) => m.id);
    const selfSubsByMember = new Map<string, Array<{ id: string; member_id: string; endpoint: string; p256dh: string; auth_secret: string }>>();
    if (rule.channels.webPush && (vapid || fcm) && missingIds.length > 0) {
      const { data: subs } = await admin
        .from("push_subscriptions")
        .select("id, member_id, endpoint, p256dh, auth_secret")
        .eq("org_id", org.id)
        .eq("is_active", true)
        .in("member_id", missingIds);
      for (const s of (subs || []) as Array<{ id: string; member_id: string; endpoint: string; p256dh: string; auth_secret: string }>) {
        if (!selfSubsByMember.has(s.member_id)) selfSubsByMember.set(s.member_id, []);
        selfSubsByMember.get(s.member_id)!.push(s);
      }
    }

    for (const mm of evaluation.missingMembers) {
      const selfContent = composeAttendanceMissingSelfContent(org.name, mm, evaluation.dateLabel);
      const selfPayload = {
        kind: "attendance_missing",
        scope: "self",
        targetDate: evaluation.targetDate,
        memberId: mm.id,
        memberName: mm.displayName,
        shiftLabel: mm.shiftLabel,
      };
      if (rule.channels.inApp) {
        const target = `member:${mm.id}`;
        const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, selfSlot, "in_app", target);
        if (!dup) {
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: selfSlot,
            channel: "in_app",
            recipient_member_id: mm.id,
            recipient_target: target,
            title: selfContent.title,
            body: selfContent.inAppBody,
            payload: selfPayload,
            status: "sent",
          });
          inAppSent++;
        }
      }
      if (rule.channels.email && mailProvider && mm.email && isEmail(mm.email)) {
        const toEmail = mm.email.trim();
        const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, selfSlot, "email", toEmail);
        if (!dup) {
          try {
            await sendMail(mailProvider, {
              fromName: settings.emailSenderName || DEFAULT_SENDER_NAME,
              to: [toEmail],
              subject: selfContent.emailSubject,
              text: selfContent.emailText,
            });
            emailSent++;
            await recordDelivery(admin, {
              org_id: org.id,
              rule_key: rule.key,
              target_date: evaluation.targetDate,
              slot_key: selfSlot,
              channel: "email",
              recipient_member_id: mm.id,
              recipient_target: toEmail,
              title: selfContent.title,
              body: selfContent.emailText,
              payload: selfPayload,
              status: "sent",
            });
          } catch (err) {
            emailFailed++;
            await recordDelivery(admin, {
              org_id: org.id,
              rule_key: rule.key,
              target_date: evaluation.targetDate,
              slot_key: selfSlot,
              channel: "email",
              recipient_member_id: mm.id,
              recipient_target: toEmail,
              title: selfContent.title,
              body: selfContent.emailText,
              payload: selfPayload,
              status: "failed",
              error_message: errorMessage(err),
            });
          }
        }
      }
      if (rule.channels.webPush && (vapid || fcm)) {
        const mSubs = selfSubsByMember.get(mm.id) || [];
        for (const sub of mSubs) {
          const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, selfSlot, "web_push", sub.id);
          if (dup) continue;
          const pushRes = await sendPushToSubscription(vapid, fcm, sub, {
            title: selfContent.title,
            body: selfContent.pushBody,
            icon: "/icon.png",
            badge: "/icon.png",
            tag: `att-missing-self-${evaluation.targetDate}-${mm.id}`,
            url: APP_URL_ATTENDANCE_MISSING,
            renotify: true,
            data: { ruleKey: rule.key, scope: "self", targetDate: evaluation.targetDate },
          });
          if (pushRes.skipped) continue;
          if (pushRes.ok) {
            pushSent++;
            await admin.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", sub.id);
            await recordDelivery(admin, {
              org_id: org.id,
              rule_key: rule.key,
              target_date: evaluation.targetDate,
              slot_key: selfSlot,
              channel: "web_push",
              recipient_member_id: sub.member_id,
              recipient_target: sub.id,
              title: selfContent.title,
              body: selfContent.pushBody,
              payload: selfPayload,
              status: "sent",
            });
          } else {
            pushFailed++;
            if (pushRes.expired) {
              await admin.from("push_subscriptions").update({ is_active: false }).eq("id", sub.id);
            }
            await recordDelivery(admin, {
              org_id: org.id,
              rule_key: rule.key,
              target_date: evaluation.targetDate,
              slot_key: selfSlot,
              channel: "web_push",
              recipient_member_id: sub.member_id,
              recipient_target: sub.id,
              title: selfContent.title,
              body: selfContent.pushBody,
              payload: selfPayload,
              status: "failed",
              error_message: pushRes.error || `HTTP ${pushRes.status}`,
            });
          }
        }
      }
    }
  }

  // 2. 管理者・指定メンバーへの未出勤一覧まとめ通知
  if (rule.condition.notifyManagers) {
    const activeMembers = await loadActiveMembers(admin, org.id);
    const rawTargets = resolveTargetMembers(activeMembers, rule);
    const singleMissingId = (rule.condition.notifySelf && evaluation.missingMembers.length === 1)
      ? evaluation.missingMembers[0].id
      : "";
    // 本人通知がONで未出勤者がその1名だけの場合は、本人への二重Push/inAppを避ける
    const mgrTargets = singleMissingId
      ? rawTargets.filter((m) => m.id !== singleMissingId)
      : rawTargets;

    const mgrContent = composeAttendanceMissingManagerContent(org.name, evaluation);
    const mgrPayload = {
      kind: "attendance_missing",
      scope: "manager",
      targetDate: evaluation.targetDate,
      scheduledCount: evaluation.scheduledCount,
      clockedInCount: evaluation.clockedInCount,
      missingCount: evaluation.missingMembers.length,
      missingNames: evaluation.missingMembers.map((m) => m.displayName),
      recipientMode: rule.recipients.mode,
      memberIds: mgrTargets.map((m) => m.id),
    };

    if (rule.channels.inApp && (mgrTargets.length > 0 || rule.recipients.mode === "all")) {
      if (rule.recipients.mode === "all") {
        const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, mgrSlot, "in_app", "all");
        if (!dup) {
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "in_app",
            recipient_target: "all",
            title: mgrContent.title,
            body: mgrContent.inAppBody,
            payload: mgrPayload,
            status: "sent",
          });
          inAppSent++;
        }
      } else {
        for (const tm of mgrTargets) {
          const target = `member:${tm.id}`;
          const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, mgrSlot, "in_app", target);
          if (dup) continue;
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "in_app",
            recipient_member_id: tm.id,
            recipient_target: target,
            title: mgrContent.title,
            body: mgrContent.inAppBody,
            payload: mgrPayload,
            status: "sent",
          });
          inAppSent++;
        }
      }
    }

    if (rule.channels.email && mailProvider) {
      const emailTargets = new Set<string>();
      for (const tm of mgrTargets) {
        if (tm.email && isEmail(tm.email)) emailTargets.add(tm.email.trim());
      }
      for (const extra of rule.recipients.extraEmails || []) {
        if (isEmail(extra)) emailTargets.add(extra.trim());
      }
      for (const toEmail of emailTargets) {
        const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, mgrSlot, "email", toEmail);
        if (dup) continue;
        try {
          await sendMail(mailProvider, {
            fromName: settings.emailSenderName || DEFAULT_SENDER_NAME,
            to: [toEmail],
            subject: mgrContent.emailSubject,
            text: mgrContent.emailText,
          });
          emailSent++;
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "email",
            recipient_target: toEmail,
            title: mgrContent.title,
            body: mgrContent.emailText,
            payload: mgrPayload,
            status: "sent",
          });
        } catch (err) {
          emailFailed++;
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "email",
            recipient_target: toEmail,
            title: mgrContent.title,
            body: mgrContent.emailText,
            payload: mgrPayload,
            status: "failed",
            error_message: errorMessage(err),
          });
        }
      }
    }

    if (rule.channels.webPush && (vapid || fcm) && mgrTargets.length > 0) {
      const targetIds = mgrTargets.map((m) => m.id);
      const { data: subs, error: subErr } = await admin
        .from("push_subscriptions")
        .select("id, member_id, endpoint, p256dh, auth_secret")
        .eq("org_id", org.id)
        .eq("is_active", true)
        .in("member_id", targetIds);
      if (subErr) throw new Error(subErr.message);
      for (const sub of (subs || []) as Array<{ id: string; member_id: string; endpoint: string; p256dh: string; auth_secret: string }>) {
        const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, mgrSlot, "web_push", sub.id);
        if (dup) continue;
        const pushRes = await sendPushToSubscription(vapid, fcm, sub, {
          title: mgrContent.title,
          body: mgrContent.pushBody,
          icon: "/icon.png",
          badge: "/icon.png",
          tag: `att-missing-mgr-${evaluation.targetDate}`,
          url: APP_URL_ATTENDANCE_MISSING,
          renotify: true,
          data: { ruleKey: rule.key, scope: "manager", targetDate: evaluation.targetDate },
        });
        if (pushRes.skipped) continue;
        if (pushRes.ok) {
          pushSent++;
          await admin.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", sub.id);
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: mgrContent.title,
            body: mgrContent.pushBody,
            payload: mgrPayload,
            status: "sent",
          });
        } else {
          pushFailed++;
          if (pushRes.expired) {
            await admin.from("push_subscriptions").update({ is_active: false }).eq("id", sub.id);
          }
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: mgrContent.title,
            body: mgrContent.pushBody,
            payload: mgrPayload,
            status: "failed",
            error_message: pushRes.error || `HTTP ${pushRes.status}`,
          });
        }
      }
    }
  }

  summary.dispatched = true;
  summary.inAppSent = inAppSent;
  summary.emailSent = emailSent;
  summary.emailFailed = emailFailed;
  summary.pushSent = pushSent;
  summary.pushFailed = pushFailed;
  return summary;
}

async function deliverClockOutMissingBatch(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  rule: ClockOutMissingRule;
  evaluation: Awaited<ReturnType<typeof evaluateClockOutMissing>>;
  targetMembersMissing: OpenClockInMember[];
  baseSlot: string;
}) {
  const { admin, org, settings, rule, evaluation, targetMembersMissing, baseSlot } = opts;
  const isManual = baseSlot.startsWith("manual_");
  const selfSlot = isManual ? baseSlot : `${baseSlot}_self`;
  const mgrSlot = isManual ? baseSlot : `${baseSlot}_mgr`;
  const vapid = resolveVapidConfig();
  const fcm = resolveFcmConfig();
  const mailProvider = resolveMailProvider();

  let inAppSent = 0;
  let emailSent = 0;
  let emailFailed = 0;
  let pushSent = 0;
  let pushFailed = 0;

  if (targetMembersMissing.length === 0) {
    return { inAppSent, emailSent, emailFailed, pushSent, pushFailed };
  }

  // 1. 未退勤の本人への通知
  if (rule.condition.notifySelf) {
    const missingIds = targetMembersMissing.map((m) => m.id);
    const selfSubsByMember = new Map<string, Array<{ id: string; member_id: string; endpoint: string; p256dh: string; auth_secret: string }>>();
    if (rule.channels.webPush && (vapid || fcm) && missingIds.length > 0) {
      const { data: subs } = await admin
        .from("push_subscriptions")
        .select("id, member_id, endpoint, p256dh, auth_secret")
        .eq("org_id", org.id)
        .eq("is_active", true)
        .in("member_id", missingIds);
      for (const s of (subs || []) as Array<{ id: string; member_id: string; endpoint: string; p256dh: string; auth_secret: string }>) {
        if (!selfSubsByMember.has(s.member_id)) selfSubsByMember.set(s.member_id, []);
        selfSubsByMember.get(s.member_id)!.push(s);
      }
    }

    for (const mm of targetMembersMissing) {
      const selfContent = composeClockOutMissingSelfContent(org.name, mm, evaluation.dateLabel);
      const selfPayload = {
        kind: "clock_out_missing",
        scope: "self",
        targetDate: evaluation.targetDate,
        memberId: mm.id,
        memberName: mm.displayName,
        clockInTime: mm.clockInTime,
        workEnd: mm.workEnd,
      };
      if (rule.channels.inApp) {
        const target = `member:${mm.id}`;
        const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, selfSlot, "in_app", target);
        if (!dup) {
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: selfSlot,
            channel: "in_app",
            recipient_member_id: mm.id,
            recipient_target: target,
            title: selfContent.title,
            body: selfContent.inAppBody,
            payload: selfPayload,
            status: "sent",
          });
          inAppSent++;
        }
      }
      if (rule.channels.email && mailProvider && mm.email && isEmail(mm.email)) {
        const toEmail = mm.email.trim();
        const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, selfSlot, "email", toEmail);
        if (!dup) {
          try {
            await sendMail(mailProvider, {
              fromName: settings.emailSenderName || DEFAULT_SENDER_NAME,
              to: [toEmail],
              subject: selfContent.emailSubject,
              text: selfContent.emailText,
            });
            emailSent++;
            await recordDelivery(admin, {
              org_id: org.id,
              rule_key: rule.key,
              target_date: evaluation.targetDate,
              slot_key: selfSlot,
              channel: "email",
              recipient_member_id: mm.id,
              recipient_target: toEmail,
              title: selfContent.title,
              body: selfContent.emailText,
              payload: selfPayload,
              status: "sent",
            });
          } catch (err) {
            emailFailed++;
            await recordDelivery(admin, {
              org_id: org.id,
              rule_key: rule.key,
              target_date: evaluation.targetDate,
              slot_key: selfSlot,
              channel: "email",
              recipient_member_id: mm.id,
              recipient_target: toEmail,
              title: selfContent.title,
              body: selfContent.emailText,
              payload: selfPayload,
              status: "failed",
              error_message: errorMessage(err),
            });
          }
        }
      }
      if (rule.channels.webPush && (vapid || fcm)) {
        const mSubs = selfSubsByMember.get(mm.id) || [];
        for (const sub of mSubs) {
          const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, selfSlot, "web_push", sub.id);
          if (dup) continue;
          const pushRes = await sendPushToSubscription(vapid, fcm, sub, {
            title: selfContent.title,
            body: selfContent.pushBody,
            icon: "/icon.png",
            badge: "/icon.png",
            tag: `co-missing-self-${evaluation.targetDate}-${mm.id}`,
            url: APP_URL_CLOCK_OUT_MISSING,
            renotify: true,
            data: { ruleKey: rule.key, scope: "self", targetDate: evaluation.targetDate },
          });
          if (pushRes.skipped) continue;
          if (pushRes.ok) {
            pushSent++;
            await admin.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", sub.id);
            await recordDelivery(admin, {
              org_id: org.id,
              rule_key: rule.key,
              target_date: evaluation.targetDate,
              slot_key: selfSlot,
              channel: "web_push",
              recipient_member_id: sub.member_id,
              recipient_target: sub.id,
              title: selfContent.title,
              body: selfContent.pushBody,
              payload: selfPayload,
              status: "sent",
            });
          } else {
            pushFailed++;
            if (pushRes.expired) {
              await admin.from("push_subscriptions").update({ is_active: false }).eq("id", sub.id);
            }
            await recordDelivery(admin, {
              org_id: org.id,
              rule_key: rule.key,
              target_date: evaluation.targetDate,
              slot_key: selfSlot,
              channel: "web_push",
              recipient_member_id: sub.member_id,
              recipient_target: sub.id,
              title: selfContent.title,
              body: selfContent.pushBody,
              payload: selfPayload,
              status: "failed",
              error_message: pushRes.error || `HTTP ${pushRes.status}`,
            });
          }
        }
      }
    }
  }

  // 2. 管理者・指定メンバーへの未退勤一覧まとめ通知
  if (rule.condition.notifyManagers) {
    const activeMembers = await loadActiveMembers(admin, org.id);
    const rawTargets = resolveTargetMembers(activeMembers, rule);
    const singleMissingId = (rule.condition.notifySelf && targetMembersMissing.length === 1)
      ? targetMembersMissing[0].id
      : "";
    const mgrTargets = singleMissingId
      ? rawTargets.filter((m) => m.id !== singleMissingId)
      : rawTargets;

    const mgrContent = composeClockOutMissingManagerContent(org.name, evaluation, targetMembersMissing);
    const mgrPayload = {
      kind: "clock_out_missing",
      scope: "manager",
      targetDate: evaluation.targetDate,
      clockedInCount: evaluation.clockedInCount,
      clockedOutCount: evaluation.clockedOutCount,
      missingCount: targetMembersMissing.length,
      missingNames: targetMembersMissing.map((m) => m.displayName),
      recipientMode: rule.recipients.mode,
      memberIds: mgrTargets.map((m) => m.id),
    };

    if (rule.channels.inApp && (mgrTargets.length > 0 || rule.recipients.mode === "all")) {
      if (rule.recipients.mode === "all") {
        const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, mgrSlot, "in_app", "all");
        if (!dup) {
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "in_app",
            recipient_target: "all",
            title: mgrContent.title,
            body: mgrContent.inAppBody,
            payload: mgrPayload,
            status: "sent",
          });
          inAppSent++;
        }
      } else {
        for (const tm of mgrTargets) {
          const target = `member:${tm.id}`;
          const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, mgrSlot, "in_app", target);
          if (dup) continue;
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "in_app",
            recipient_member_id: tm.id,
            recipient_target: target,
            title: mgrContent.title,
            body: mgrContent.inAppBody,
            payload: mgrPayload,
            status: "sent",
          });
          inAppSent++;
        }
      }
    }

    if (rule.channels.email && mailProvider) {
      const emailTargets = new Set<string>();
      for (const tm of mgrTargets) {
        if (tm.email && isEmail(tm.email)) emailTargets.add(tm.email.trim());
      }
      for (const extra of rule.recipients.extraEmails || []) {
        if (isEmail(extra)) emailTargets.add(extra.trim());
      }
      for (const toEmail of emailTargets) {
        const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, mgrSlot, "email", toEmail);
        if (dup) continue;
        try {
          await sendMail(mailProvider, {
            fromName: settings.emailSenderName || DEFAULT_SENDER_NAME,
            to: [toEmail],
            subject: mgrContent.emailSubject,
            text: mgrContent.emailText,
          });
          emailSent++;
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "email",
            recipient_target: toEmail,
            title: mgrContent.title,
            body: mgrContent.emailText,
            payload: mgrPayload,
            status: "sent",
          });
        } catch (err) {
          emailFailed++;
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "email",
            recipient_target: toEmail,
            title: mgrContent.title,
            body: mgrContent.emailText,
            payload: mgrPayload,
            status: "failed",
            error_message: errorMessage(err),
          });
        }
      }
    }

    if (rule.channels.webPush && (vapid || fcm) && mgrTargets.length > 0) {
      const targetIds = mgrTargets.map((m) => m.id);
      const { data: subs, error: subErr } = await admin
        .from("push_subscriptions")
        .select("id, member_id, endpoint, p256dh, auth_secret")
        .eq("org_id", org.id)
        .eq("is_active", true)
        .in("member_id", targetIds);
      if (subErr) throw new Error(subErr.message);
      for (const sub of (subs || []) as Array<{ id: string; member_id: string; endpoint: string; p256dh: string; auth_secret: string }>) {
        const dup = await wasAlreadyDelivered(admin, org.id, rule.key, evaluation.targetDate, mgrSlot, "web_push", sub.id);
        if (dup) continue;
        const pushRes = await sendPushToSubscription(vapid, fcm, sub, {
          title: mgrContent.title,
          body: mgrContent.pushBody,
          icon: "/icon.png",
          badge: "/icon.png",
          tag: `co-missing-mgr-${evaluation.targetDate}`,
          url: APP_URL_CLOCK_OUT_MISSING,
          renotify: true,
          data: { ruleKey: rule.key, scope: "manager", targetDate: evaluation.targetDate },
        });
        if (pushRes.skipped) continue;
        if (pushRes.ok) {
          pushSent++;
          await admin.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", sub.id);
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: mgrContent.title,
            body: mgrContent.pushBody,
            payload: mgrPayload,
            status: "sent",
          });
        } else {
          pushFailed++;
          if (pushRes.expired) {
            await admin.from("push_subscriptions").update({ is_active: false }).eq("id", sub.id);
          }
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: rule.key,
            target_date: evaluation.targetDate,
            slot_key: mgrSlot,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: mgrContent.title,
            body: mgrContent.pushBody,
            payload: mgrPayload,
            status: "failed",
            error_message: pushRes.error || `HTTP ${pushRes.status}`,
          });
        }
      }
    }
  }

  return { inAppSent, emailSent, emailFailed, pushSent, pushFailed };
}

async function dispatchClockOutMissingForOrg(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  rule: ClockOutMissingRule;
  slotKey: string;
  dispatch: boolean;
  forceIgnoreThreshold?: boolean;
  nowMs?: number;
}) {
  const { admin, org, settings, rule, slotKey, dispatch, forceIgnoreThreshold, nowMs = Date.now() } = opts;
  const evaluation = await evaluateClockOutMissing({
    admin,
    orgId: org.id,
    orgName: org.name,
    rule,
    nowMs,
  });
  const summary = {
    ruleKey: rule.key,
    evaluation,
    matched: evaluation.matched,
    dispatched: false,
    inAppSent: 0,
    emailSent: 0,
    emailFailed: 0,
    pushSent: 0,
    pushFailed: 0,
    skippedReason: "",
  };
  if (!dispatch) return summary;
  if (!evaluation.matched) {
    summary.skippedReason = evaluation.clockedInCount === 0 ? "no_clock_in" : "all_clocked_out";
    return summary;
  }

  const isManual = !slotKey || slotKey.startsWith("manual_") || forceIgnoreThreshold === true;
  if (isManual) {
    const res = await deliverClockOutMissingBatch({
      admin,
      org,
      settings,
      rule,
      evaluation,
      targetMembersMissing: evaluation.openMembers,
      baseSlot: slotKey || `manual_${crypto.randomUUID()}`,
    });
    summary.dispatched = true;
    summary.inAppSent = res.inAppSent;
    summary.emailSent = res.emailSent;
    summary.emailFailed = res.emailFailed;
    summary.pushSent = res.pushSent;
    summary.pushFailed = res.pushFailed;
    return summary;
  }

  // Cron 実行: シフト退勤時刻一致分 + 固定追加時刻一致分
  let dispatchedAny = false;
  if (rule.condition.useShiftWorkEnd) {
    const byFire = new Map<string, OpenClockInMember[]>();
    for (const m of evaluation.openMembers) {
      const diff = evaluation.nowTotalMin - m.fireTotalMin;
      if (diff >= 0 && diff < 10) {
        if (!byFire.has(m.fireHHMM)) byFire.set(m.fireHHMM, []);
        byFire.get(m.fireHHMM)!.push(m);
      }
    }
    for (const [fireHHMM, group] of byFire.entries()) {
      const res = await deliverClockOutMissingBatch({
        admin,
        org,
        settings,
        rule,
        evaluation,
        targetMembersMissing: group,
        baseSlot: `co_shift_${fireHHMM.replace(":", "")}`,
      });
      dispatchedAny = true;
      summary.inAppSent += res.inAppSent;
      summary.emailSent += res.emailSent;
      summary.emailFailed += res.emailFailed;
      summary.pushSent += res.pushSent;
      summary.pushFailed += res.pushFailed;
    }
  }

  if (Array.isArray(rule.schedule.times) && rule.schedule.times.length > 0) {
    const hits = computeDailyTimeMatchesInWindow(rule.schedule.times, rule.schedule.daysOfWeek, nowMs, 10);
    if (hits.length > 0) {
      const targets = rule.condition.useShiftWorkEnd ? evaluation.pastEndMembers : evaluation.openMembers;
      if (targets.length > 0) {
        const res = await deliverClockOutMissingBatch({
          admin,
          org,
          settings,
          rule,
          evaluation,
          targetMembersMissing: targets,
          baseSlot: `co_fixed_${hits[0].slotKey}`,
        });
        dispatchedAny = true;
        summary.inAppSent += res.inAppSent;
        summary.emailSent += res.emailSent;
        summary.emailFailed += res.emailFailed;
        summary.pushSent += res.pushSent;
        summary.pushFailed += res.pushFailed;
      }
    }
  }

  summary.dispatched = dispatchedAny;
  if (!dispatchedAny) {
    summary.skippedReason = "outside_time_window";
  }
  return summary;
}

async function handleSendGrowthAlert(
  admin: SupabaseClient,
  membership: Membership,
  params: Record<string, unknown>,
) {
  const loaded = await loadOrgAndSettings(admin, membership.org_id);
  const rule = loaded.settings.rules.find(isGrowthAlertRule) || buildDefaultGrowthAlertRule();
  if (!rule.enabled) {
    return { dispatched: false, skippedReason: "disabled", inAppSent: 0, emailSent: 0, pushSent: 0 };
  }
  const isEdit = params.isEdit === true;
  if (isEdit && !rule.condition.notifyOnEdit) {
    const newly = Array.isArray(params.newlyChecked)
      ? params.newlyChecked.map((x) => String(x || "").trim()).filter((x) => GROWTH_CHECK_KEY_SET.has(x))
      : [];
    if (!newly.length) {
      return { dispatched: false, skippedReason: "edit_no_new_check", inAppSent: 0, emailSent: 0, pushSent: 0 };
    }
  }

  const rawChecks = (isEdit && !rule.condition.notifyOnEdit && Array.isArray(params.newlyChecked) && params.newlyChecked.length)
    ? params.newlyChecked
    : (Array.isArray(params.checks) ? params.checks : []);
  const requestedChecks = Array.from(
    new Set(
      rawChecks
        .map((x) => String(x || "").trim())
        .filter((x): x is GrowthCheckKey => GROWTH_CHECK_KEY_SET.has(x)),
    ),
  );
  const matchedChecks = requestedChecks.filter((k) => rule.condition.triggerKeys.includes(k));
  if (!matchedChecks.length) {
    return { dispatched: false, skippedReason: "no_matched_checks", inAppSent: 0, emailSent: 0, pushSent: 0 };
  }

  const fieldId = oneLine(params.fieldId, 120);
  const fieldName = oneLine(params.fieldName, 120) || "圃場未指定";
  const cropName = oneLine(params.cropName, 80);
  let variety = oneLine(params.variety, 80);
  if (!variety && cropName) {
    variety = await resolveVarietyForFieldCrop(admin, membership.org_id, fieldId, fieldName, cropName);
  }
  const notes = String(params.notes ?? "").replace(/\r\n/g, "\n").trim().slice(0, 300);
  const authorName = oneLine(params.authorName, 60) || oneLine(membership.display_name, 60) || "作業者";
  const recordId = oneLine(params.recordId, 120);
  const rawDate = String(params.workDate || "").trim().replace(/\//g, "-").slice(0, 10);
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : getJstNowParts().ymd;

  const content = composeGrowthAlertContent({
    orgName: loaded.org.name,
    fieldName,
    cropName,
    variety,
    checks: matchedChecks,
    authorName,
    notes,
    isEdit,
  });

  const members = await loadActiveMembers(admin, membership.org_id);
  const targetMembers = resolveTargetMembers(members, rule);
  const checkDefs = matchedChecks.map((k) => GROWTH_CHECK_MAP.get(k)).filter(Boolean);
  const hasUrgent = checkDefs.some((d) => d && d.urgent);
  const targetUrl = fieldId && fieldId !== "__global__"
    ? `${APP_URL_GROWTH}&polyId=${encodeURIComponent(fieldId)}`
    : APP_URL_GROWTH;
  const slotKey = recordId
    ? `manual_growth_${recordId}_${matchedChecks.slice().sort().join("_")}`
    : `manual_growth_${crypto.randomUUID()}`;

  const commonPayload = {
    kind: "growth_alert",
    recordId,
    polyId: fieldId,
    polyName: fieldName,
    crop: cropName,
    variety,
    checks: matchedChecks,
    checkLabels: checkDefs.map((d) => (d ? `${d.icon} ${d.label}` : "")).filter(Boolean),
    hasUrgent,
    authorName,
    notes,
    isEdit,
    recipientMode: rule.recipients.mode,
    memberIds: targetMembers.map((m) => m.id),
  };

  const counts = await deliverRuleNotificationChannels({
    admin,
    org: loaded.org,
    settings: loaded.settings,
    rule,
    targetDate,
    slotKey,
    content,
    commonPayload,
    pushTag: `growth-${fieldId || "org"}-${targetDate}`,
    pushData: {
      ruleKey: rule.key,
      polyId: fieldId,
      recordId,
      checks: matchedChecks,
      url: targetUrl,
    },
    targetMembers,
  });

  return {
    dispatched: true,
    variety,
    checks: matchedChecks,
    inAppSent: counts.inAppSent,
    emailSent: counts.emailSent,
    emailFailed: counts.emailFailed,
    pushSent: counts.pushSent,
    pushFailed: counts.pushFailed,
  };
}

async function dispatchRuleForOrg(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  rule: NotificationRule;
  slotKey: string;
  dispatch: boolean;
  forceIgnoreThreshold?: boolean;
}) {
  const { admin, org, settings, rule, slotKey, dispatch, forceIgnoreThreshold } = opts;
  if (isGrowthAlertRule(rule)) {
    return {
      ruleKey: rule.key,
      matched: false,
      dispatched: false,
      inAppSent: 0,
      emailSent: 0,
      emailFailed: 0,
      pushSent: 0,
      pushFailed: 0,
      skippedReason: "event_driven",
      message: "生育記録のチェック保存時に即時判定して配信します",
    };
  }
  if (isDailyMorningBriefRule(rule)) {
    return await dispatchDailyMorningForOrg({
      admin,
      org,
      settings,
      rule,
      slotKey,
      dispatch,
      forceIgnoreThreshold,
    });
  }
  if (isDailyEveningSummaryRule(rule)) {
    return await dispatchDailyEveningForOrg({
      admin,
      org,
      settings,
      rule,
      slotKey,
      dispatch,
      forceIgnoreThreshold,
    });
  }
  if (isAttendanceMissingRule(rule)) {
    return await dispatchAttendanceMissingForOrg({
      admin,
      org,
      settings,
      rule,
      slotKey,
      dispatch,
      forceIgnoreThreshold,
    });
  }
  if (isClockOutMissingRule(rule)) {
    return await dispatchClockOutMissingForOrg({
      admin,
      org,
      settings,
      rule,
      slotKey,
      dispatch,
      forceIgnoreThreshold,
    });
  }
  if (isFindHubSuddenMoveRule(rule)) {
    return {
      ruleKey: rule.key,
      matched: false,
      dispatched: false,
      inAppSent: 0,
      emailSent: 0,
      emailFailed: 0,
      pushSent: 0,
      pushFailed: 0,
      skippedReason: "event_driven",
      message: "Find急移動は位置の自動同期時に判定します",
    };
  }
  if (isHouseVentilationRule(rule)) {
    return await dispatchHouseVentilationForOrg({
      admin,
      org,
      settings,
      rule,
      slotKeyPrefix: slotKey,
      dispatch,
      forceIgnoreThreshold,
    });
  }
  if (isMarketPriceSurgeRule(rule)) {
    return await dispatchMarketPriceSurgeForOrg({
      admin,
      org,
      settings,
      rule,
      slotKey,
      dispatch,
      forceIgnoreThreshold,
    });
  }

  const fieldOptions = await loadFieldOptions(admin, org.id);
  const loc = resolveLocationFromFields(settings.location, fieldOptions);
  if (!loc) {
    throw new HttpError(400, "判定地点（登録圃場の座標または緯度・経度）が設定されていません");
  }

  const forecast = await fetchRainForecast(loc.lat, loc.lng, rule.condition.dayOffset);
  const matched =
    forecast.rainMm >= rule.condition.minRainMm &&
    forecast.probMax >= rule.condition.minProbPct;

  const summary = {
    ruleKey: rule.key,
    location: loc,
    forecast,
    matched,
    dispatched: false,
    inAppSent: 0,
    emailSent: 0,
    emailFailed: 0,
    pushSent: 0,
    pushFailed: 0,
    skippedReason: "",
  };

  if (!dispatch) return summary;
  if (!matched && !forceIgnoreThreshold) {
    summary.skippedReason = "below_threshold";
    return summary;
  }

  const members = await loadActiveMembers(admin, org.id);
  const targetMembers = resolveTargetMembers(members, rule);
  const content = composeRainAlertContent(org.name, loc.label, rule, forecast);
  const commonPayload = {
    locationLabel: loc.label,
    lat: loc.lat,
    lng: loc.lng,
    rainMm: forecast.rainMm,
    probMax: forecast.probMax,
    peakHour: forecast.peakHour,
    peakMmPerH: forecast.peakMmPerH,
    rainWindowText: forecast.rainWindowText,
    minRainMm: rule.condition.minRainMm,
    recipientMode: rule.recipients.mode,
    memberIds: targetMembers.map((m) => m.id),
  };

  const counts = await deliverRuleNotificationChannels({
    admin,
    org,
    settings,
    rule,
    targetDate: forecast.targetDate,
    slotKey,
    content,
    commonPayload,
    pushTag: `rain-alert-${forecast.targetDate}`,
    pushData: {
      ruleKey: rule.key,
      targetDate: forecast.targetDate,
      rainMm: forecast.rainMm,
    },
    targetMembers,
  });

  summary.dispatched = true;
  summary.inAppSent = counts.inAppSent;
  summary.emailSent = counts.emailSent;
  summary.emailFailed = counts.emailFailed;
  summary.pushSent = counts.pushSent;
  summary.pushFailed = counts.pushFailed;
  return summary;
}

async function deliverOrgReminder(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  reminder: TimeReminder;
  members: MemberRow[];
  mutedMemberIds: Set<string>;
  targetDate: string;
  fireHHMM: string;
  offsetMin: number;
  slotKey: string;
}) {
  const { admin, org, settings, reminder, members, mutedMemberIds, targetDate, fireHHMM, offsetMin, slotKey } = opts;
  const recipients = reminder.recipients || { mode: "all" as const, memberIds: [], extraEmails: [] };
  const targetMembers = resolveTargetMembersByRecipients(members, recipients)
    .filter((m) => !mutedMemberIds.has(m.id));
  const content = composeReminderContent(org.name, reminder, offsetMin, fireHHMM, false);
  const ruleKey = `reminder:${reminder.id}`;
  const commonPayload = {
    kind: "org_reminder",
    reminderId: reminder.id,
    category: reminder.category,
    targetTime: reminder.targetTime,
    offsetMin,
    fireHHMM,
    sound: reminder.sound,
    recipientMode: recipients.mode,
    memberIds: targetMembers.map((m) => m.id),
  };

  let inAppSent = 0;
  let emailSent = 0;
  let emailFailed = 0;
  let pushSent = 0;
  let pushFailed = 0;

  if (reminder.channels.inApp && (targetMembers.length > 0 || recipients.extraEmails.length > 0)) {
    const dup = await wasAlreadyDelivered(admin, org.id, ruleKey, targetDate, slotKey, "in_app", "org");
    if (!dup) {
      await recordDelivery(admin, {
        org_id: org.id,
        rule_key: ruleKey,
        target_date: targetDate,
        slot_key: slotKey,
        channel: "in_app",
        recipient_target: "org",
        title: content.title,
        body: content.inAppBody,
        payload: commonPayload,
        status: "sent",
      });
      inAppSent = 1;
    }
  }

  if (reminder.channels.email) {
    const mailProvider = resolveMailProvider();
    const emailTargets = new Map<string, string | null>();
    for (const m of targetMembers) {
      const em = String(m.email || "").trim();
      if (isEmail(em)) {
        const key = em.toLowerCase();
        if (!emailTargets.has(key)) emailTargets.set(key, m.id);
      }
    }
    for (const extra of recipients.extraEmails) {
      if (isEmail(extra)) {
        const key = extra.toLowerCase();
        if (!emailTargets.has(key)) emailTargets.set(key, null);
      }
    }
    if (mailProvider && emailTargets.size > 0) {
      for (const [emailLower, memberId] of emailTargets.entries()) {
        const dup = await wasAlreadyDelivered(admin, org.id, ruleKey, targetDate, slotKey, "email", emailLower);
        if (dup) continue;
        try {
          await sendMail(mailProvider, {
            fromName: settings.emailSenderName || DEFAULT_SENDER_NAME,
            to: [emailLower],
            subject: content.emailSubject,
            text: content.emailText,
          });
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "email",
            recipient_member_id: memberId,
            recipient_target: emailLower,
            title: content.emailSubject,
            body: content.pushBody,
            payload: commonPayload,
            status: "sent",
          });
          emailSent++;
        } catch (err) {
          emailFailed++;
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "email",
            recipient_member_id: memberId,
            recipient_target: emailLower,
            title: content.emailSubject,
            body: content.pushBody,
            payload: commonPayload,
            status: "failed",
            error_message: errorMessage(err),
          });
        }
      }
    }
  }

  if (reminder.channels.webPush && targetMembers.length > 0) {
    const vapid = resolveVapidConfig();
    const fcm = resolveFcmConfig();
    if (vapid || fcm) {
      const targetMemberIds = targetMembers.map((m) => m.id);
      const { data: subs, error: subErr } = await admin
        .from("push_subscriptions")
        .select("id, member_id, endpoint, p256dh, auth_secret")
        .eq("org_id", org.id)
        .eq("is_active", true)
        .in("member_id", targetMemberIds);
      if (subErr) throw new Error(subErr.message);

      const pushTag = `rem-${reminder.id}-${targetDate}-${fireHHMM.replace(":", "")}`;
      for (const sub of (subs || []) as Array<{
        id: string;
        member_id: string;
        endpoint: string;
        p256dh: string;
        auth_secret: string;
      }>) {
        const dup = await wasAlreadyDelivered(admin, org.id, ruleKey, targetDate, slotKey, "web_push", sub.id);
        if (dup) continue;
        const pushRes = await sendPushToSubscription(vapid, fcm, sub, {
          title: content.title,
          body: content.pushBody,
          icon: "/icon.png",
          badge: "/icon.png",
          tag: pushTag,
          url: APP_URL_REMINDER,
          renotify: false,
          data: { ruleKey, reminderId: reminder.id, category: reminder.category, targetTime: reminder.targetTime, offsetMin, fireHHMM },
        });
        if (pushRes.skipped) continue;
        if (pushRes.ok) {
          pushSent++;
          await admin.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", sub.id);
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: content.title,
            body: content.pushBody,
            payload: commonPayload,
            status: "sent",
          });
        } else {
          pushFailed++;
          if (pushRes.expired) {
            await admin.from("push_subscriptions").update({ is_active: false }).eq("id", sub.id);
          }
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: content.title,
            body: content.pushBody,
            payload: commonPayload,
            status: "failed",
            error_message: pushRes.error || `HTTP ${pushRes.status}`,
          });
        }
      }
    }
  }

  return { ruleKey, reminderId: reminder.id, targetDate, fireHHMM, offsetMin, inAppSent, emailSent, emailFailed, pushSent, pushFailed };
}

async function deliverPersonalReminder(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  emailSenderName: string;
  member: MemberRow;
  reminder: TimeReminder;
  targetDate: string;
  fireHHMM: string;
  offsetMin: number;
  slotKey: string;
}) {
  const { admin, org, emailSenderName, member, reminder, targetDate, fireHHMM, offsetMin, slotKey } = opts;
  const content = composeReminderContent(org.name, reminder, offsetMin, fireHHMM, true);
  const ruleKey = `personal_reminder:${reminder.id}`;
  const commonPayload = {
    kind: "personal_reminder",
    reminderId: reminder.id,
    category: reminder.category,
    targetTime: reminder.targetTime,
    offsetMin,
    fireHHMM,
    sound: reminder.sound,
    memberIds: [member.id],
  };

  let inAppSent = 0;
  let emailSent = 0;
  let emailFailed = 0;
  let pushSent = 0;
  let pushFailed = 0;

  if (reminder.channels.inApp) {
    const target = `member:${member.id}`;
    const dup = await wasAlreadyDelivered(admin, org.id, ruleKey, targetDate, slotKey, "in_app", target);
    if (!dup) {
      await recordDelivery(admin, {
        org_id: org.id,
        rule_key: ruleKey,
        target_date: targetDate,
        slot_key: slotKey,
        channel: "in_app",
        recipient_member_id: member.id,
        recipient_target: target,
        title: content.title,
        body: content.inAppBody,
        payload: commonPayload,
        status: "sent",
      });
      inAppSent = 1;
    }
  }

  if (reminder.channels.email && isEmail(member.email)) {
    const mailProvider = resolveMailProvider();
    if (mailProvider) {
      const emailLower = String(member.email).trim().toLowerCase();
      const dup = await wasAlreadyDelivered(admin, org.id, ruleKey, targetDate, slotKey, "email", emailLower);
      if (!dup) {
        try {
          await sendMail(mailProvider, {
            fromName: emailSenderName || DEFAULT_SENDER_NAME,
            to: [emailLower],
            subject: content.emailSubject,
            text: content.emailText,
          });
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "email",
            recipient_member_id: member.id,
            recipient_target: emailLower,
            title: content.emailSubject,
            body: content.pushBody,
            payload: commonPayload,
            status: "sent",
          });
          emailSent++;
        } catch (err) {
          emailFailed++;
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "email",
            recipient_member_id: member.id,
            recipient_target: emailLower,
            title: content.emailSubject,
            body: content.pushBody,
            payload: commonPayload,
            status: "failed",
            error_message: errorMessage(err),
          });
        }
      }
    }
  }

  if (reminder.channels.webPush) {
    const vapid = resolveVapidConfig();
    const fcm = resolveFcmConfig();
    if (vapid || fcm) {
      const { data: subs, error: subErr } = await admin
        .from("push_subscriptions")
        .select("id, member_id, endpoint, p256dh, auth_secret")
        .eq("org_id", org.id)
        .eq("member_id", member.id)
        .eq("is_active", true);
      if (subErr) throw new Error(subErr.message);

      const pushTag = `rem-${reminder.id}-${targetDate}-${fireHHMM.replace(":", "")}`;
      for (const sub of (subs || []) as Array<{
        id: string;
        member_id: string;
        endpoint: string;
        p256dh: string;
        auth_secret: string;
      }>) {
        const dup = await wasAlreadyDelivered(admin, org.id, ruleKey, targetDate, slotKey, "web_push", sub.id);
        if (dup) continue;
        const pushRes = await sendPushToSubscription(vapid, fcm, sub, {
          title: content.title,
          body: content.pushBody,
          icon: "/icon.png",
          badge: "/icon.png",
          tag: pushTag,
          url: APP_URL_REMINDER,
          renotify: false,
          data: { ruleKey, reminderId: reminder.id, category: reminder.category, targetTime: reminder.targetTime, offsetMin, fireHHMM, isPersonal: true },
        });
        if (pushRes.skipped) continue;
        if (pushRes.ok) {
          pushSent++;
          await admin.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", sub.id);
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: content.title,
            body: content.pushBody,
            payload: commonPayload,
            status: "sent",
          });
        } else {
          pushFailed++;
          if (pushRes.expired) {
            await admin.from("push_subscriptions").update({ is_active: false }).eq("id", sub.id);
          }
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: content.title,
            body: content.pushBody,
            payload: commonPayload,
            status: "failed",
            error_message: pushRes.error || `HTTP ${pushRes.status}`,
          });
        }
      }
    }
  }

  return { ruleKey, reminderId: reminder.id, memberId: member.id, targetDate, fireHHMM, offsetMin, inAppSent, emailSent, emailFailed, pushSent, pushFailed };
}

async function deliverShippingDeadline(opts: {
  admin: SupabaseClient;
  org: { id: string; name: string };
  settings: NotificationSettings;
  item: ShippingDeadline;
  members: MemberRow[];
  targetDate: string;
  fireHHMM: string;
  offsetMin: number;
  slotKey: string;
}) {
  const { admin, org, settings, item, members, targetDate, fireHHMM, offsetMin, slotKey } = opts;
  const content = composeShippingDeadlineContent(org.name, item, offsetMin, fireHHMM);
  const ruleKey = `shipping_deadline:${item.id}`;
  const recipients = item.recipients || { mode: "all" as const, memberIds: [], extraEmails: [] };
  const targetMembers = resolveTargetMembersByRecipients(members, recipients);

  const commonPayload = {
    kind: "shipping_deadline",
    deadlineId: item.id,
    category: "shipping",
    cropName: item.cropName,
    destination: item.destination,
    deadlineTime: item.deadlineTime,
    prepMinutes: item.prepMinutes,
    targetTime: item.deadlineTime,
    offsetMin,
    fireHHMM,
    sound: item.sound,
    recipientMode: recipients.mode,
    memberIds: targetMembers.map((m) => m.id),
  };

  let inAppSent = 0;
  let emailSent = 0;
  let emailFailed = 0;
  let pushSent = 0;
  let pushFailed = 0;

  if (item.channels.inApp && (targetMembers.length > 0 || recipients.extraEmails.length > 0)) {
    const dup = await wasAlreadyDelivered(admin, org.id, ruleKey, targetDate, slotKey, "in_app", "org");
    if (!dup) {
      await recordDelivery(admin, {
        org_id: org.id,
        rule_key: ruleKey,
        target_date: targetDate,
        slot_key: slotKey,
        channel: "in_app",
        recipient_target: "org",
        title: content.title,
        body: content.inAppBody,
        payload: commonPayload,
        status: "sent",
      });
      inAppSent = 1;
    }
  }

  if (item.channels.email) {
    const mailProvider = resolveMailProvider();
    const emailTargets = new Map<string, string | null>();
    for (const m of targetMembers) {
      const em = String(m.email || "").trim();
      if (isEmail(em)) {
        const k = em.toLowerCase();
        if (!emailTargets.has(k)) emailTargets.set(k, m.id);
      }
    }
    for (const extra of recipients.extraEmails) {
      if (isEmail(extra)) {
        const k = extra.toLowerCase();
        if (!emailTargets.has(k)) emailTargets.set(k, null);
      }
    }
    if (mailProvider && emailTargets.size > 0) {
      for (const [emailLower, memberId] of emailTargets.entries()) {
        const dup = await wasAlreadyDelivered(admin, org.id, ruleKey, targetDate, slotKey, "email", emailLower);
        if (dup) continue;
        try {
          await sendMail(mailProvider, {
            fromName: settings.emailSenderName || DEFAULT_SENDER_NAME,
            to: [emailLower],
            subject: content.emailSubject,
            text: content.emailText,
          });
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "email",
            recipient_member_id: memberId,
            recipient_target: emailLower,
            title: content.emailSubject,
            body: content.pushBody,
            payload: commonPayload,
            status: "sent",
          });
          emailSent++;
        } catch (err) {
          emailFailed++;
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "email",
            recipient_member_id: memberId,
            recipient_target: emailLower,
            title: content.emailSubject,
            body: content.pushBody,
            payload: commonPayload,
            status: "failed",
            error_message: errorMessage(err),
          });
        }
      }
    }
  }

  if (item.channels.webPush && targetMembers.length > 0) {
    const vapid = resolveVapidConfig();
    const fcm = resolveFcmConfig();
    if (vapid || fcm) {
      const targetMemberIds = targetMembers.map((m) => m.id);
      const { data: subs, error: subErr } = await admin
        .from("push_subscriptions")
        .select("id, member_id, endpoint, p256dh, auth_secret")
        .eq("org_id", org.id)
        .eq("is_active", true)
        .in("member_id", targetMemberIds);
      if (subErr) throw new Error(subErr.message);

      const pushTag = `sd-${item.id}-${targetDate}-${fireHHMM.replace(":", "")}`;
      for (const sub of (subs || []) as Array<{
        id: string;
        member_id: string;
        endpoint: string;
        p256dh: string;
        auth_secret: string;
      }>) {
        const dup = await wasAlreadyDelivered(admin, org.id, ruleKey, targetDate, slotKey, "web_push", sub.id);
        if (dup) continue;
        const pushRes = await sendPushToSubscription(vapid, fcm, sub, {
          title: content.title,
          body: content.pushBody,
          icon: "/icon.png",
          badge: "/icon.png",
          tag: pushTag,
          url: APP_URL_SHIPPING_DEADLINE,
          renotify: false,
          data: { ruleKey, deadlineId: item.id, category: "shipping", targetTime: item.deadlineTime, offsetMin, fireHHMM },
        });
        if (pushRes.skipped) continue;
        if (pushRes.ok) {
          pushSent++;
          await admin.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", sub.id);
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: content.title,
            body: content.pushBody,
            payload: commonPayload,
            status: "sent",
          });
        } else {
          pushFailed++;
          if (pushRes.expired) {
            await admin.from("push_subscriptions").update({ is_active: false }).eq("id", sub.id);
          }
          await recordDelivery(admin, {
            org_id: org.id,
            rule_key: ruleKey,
            target_date: targetDate,
            slot_key: slotKey,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: content.title,
            body: content.pushBody,
            payload: commonPayload,
            status: "failed",
            error_message: pushRes.error || `HTTP ${pushRes.status}`,
          });
        }
      }
    }
  }

  return { ruleKey, deadlineId: item.id, targetDate, fireHHMM, offsetMin, inAppSent, emailSent, emailFailed, pushSent, pushFailed };
}

async function handleGetConfig(admin: SupabaseClient, membership: Membership, authUserId: string) {
  const personalKey = `${PERSONAL_SETTINGS_PREFIX}${membership.id}`;
  const [{ org, settings, hasSavedSettings }, personalRes, members, fieldOptions, subsRes, mySubsRes, deliveriesRes, farmCrops, orgDefaultMarket] =
    await Promise.all([
      loadOrgAndSettings(admin, membership.org_id),
      admin
        .from("org_settings")
        .select("value")
        .eq("org_id", membership.org_id)
        .eq("setting_key", personalKey)
        .limit(1),
      loadActiveMembers(admin, membership.org_id),
      loadFieldOptions(admin, membership.org_id),
      admin
        .from("push_subscriptions")
        .select("id, member_id")
        .eq("org_id", membership.org_id)
        .eq("is_active", true),
      admin
        .from("push_subscriptions")
        .select("id, endpoint, device_label, updated_at")
        .eq("org_id", membership.org_id)
        .eq("auth_user_id", authUserId)
        .eq("is_active", true),
      admin
        .from("notification_deliveries")
        .select("id, rule_key, target_date, slot_key, channel, recipient_target, title, body, payload, status, error_message, created_at")
        .eq("org_id", membership.org_id)
        .order("created_at", { ascending: false })
        .limit(40),
      loadFarmCropNames(admin, membership.org_id),
      resolveMarketForOrg(admin, membership.org_id, "auto"),
    ]);

  const pushCountsByMember: Record<string, number> = {};
  for (const row of (subsRes.data || []) as Array<{ member_id: string }>) {
    pushCountsByMember[row.member_id] = (pushCountsByMember[row.member_id] || 0) + 1;
  }

  const mailProvider = resolveMailProvider();
  const vapid = resolveVapidConfig();
  const fcm = resolveFcmConfig();
  const resolvedLocation = resolveLocationFromFields(settings.location, fieldOptions);
  const myMemberTarget = `member:${membership.id}`;
  const filteredDeliveries = ((deliveriesRes.data || []) as Array<{ recipient_target?: string }>)
    .filter((d) => {
      const t = String(d.recipient_target || "");
      if (t.startsWith("member:") && t !== myMemberTarget) return false;
      return true;
    })
    .slice(0, 20);
  const personalRaw = personalRes.data?.[0]?.value;
  const personalSettings = normalizePersonalSettings(personalRaw);

  return {
    edgeDeployed: true,
    org,
    isAdmin: isAdminRole(membership.role),
    currentMember: {
      id: membership.id,
      displayName: membership.display_name || "",
      role: membership.role,
      email: membership.email || "",
    },
    hasSavedSettings,
    settings,
    personalSettings,
    resolvedLocation,
    fields: fieldOptions,
    farmCrops,
    orgDefaultMarket,
    members: members.map((m) => ({
      id: m.id,
      displayName: m.display_name,
      role: m.role,
      email: m.email || "",
      department: m.department || "",
      location: m.location || "",
      pushDeviceCount: pushCountsByMember[m.id] || 0,
    })),
    myPushSubscriptions: mySubsRes.data || [],
    channelsStatus: {
      inAppConfigured: true,
      emailConfigured: Boolean(mailProvider),
      emailProvider: mailProvider ? mailProvider.kind : null,
      pushConfigured: Boolean(vapid),
      fcmConfigured: Boolean(fcm),
      vapidPublicKey: vapid ? vapid.publicKey : "",
    },
    deliveries: filteredDeliveries,
  };
}

async function handleSaveConfig(admin: SupabaseClient, membership: Membership, params: Record<string, unknown>) {
  if (!isAdminRole(membership.role)) {
    throw new HttpError(403, "通知設定の変更は管理者のみ実行できます");
  }
  const normalized = normalizeNotificationSettings(params.settings ?? params);
  const { error } = await admin.from("org_settings").upsert(
    {
      org_id: membership.org_id,
      setting_key: SETTINGS_KEY,
      value: normalized,
      updated_by: oneLine(params.userName, 60) || oneLine(membership.display_name, 60),
    },
    { onConflict: "org_id,setting_key" },
  );
  if (error) throw new Error(error.message);

  try {
    const rainRule = normalized.rules.find((r) => r.key === "rain_tomorrow") as RainNotificationRule | undefined;
    const hvRule = normalized.rules.find(isHouseVentilationRule);
    const msRule = normalized.rules.find(isMarketPriceSurgeRule);
    const details: string[] = [];
    if (rainRule) {
      details.push(`雨予報:${rainRule.enabled ? "有効" : "無効"}(${rainRule.condition.minRainMm}mm以上/${rainRule.schedule.times.join(",")})`);
    }
    if (hvRule) {
      details.push(`換気:${hvRule.enabled ? "有効" : "無効"}(開${hvRule.condition.openTempC}℃/閉${hvRule.condition.closeTempC}℃/間隔${hvRule.condition.sustainMinutes}分)`);
    }
    if (msRule) {
      details.push(`相場高騰:${msRule.enabled ? "有効" : "無効"}(+${msRule.condition.minRisePct}%以上/${msRule.condition.crops.length}品目)`);
    }
    const fhRule = normalized.rules.find(isFindHubSuddenMoveRule);
    if (fhRule) {
      details.push(`Find急移動:${fhRule.enabled ? "有効" : "無効"}`);
    }
    details.push(`一斉リマインダー:${normalized.reminders.length}件(有効${normalized.reminders.filter((r) => r.enabled).length}件)`);
    await admin.from("audit_logs").insert({
      org_id: membership.org_id,
      actor_member_id: membership.id,
      actor_name: oneLine(params.userName, 60) || oneLine(membership.display_name, 60) || "管理者",
      action: "通知設定更新",
      target: "通知設定",
      detail: details.join(" ／ ") || "更新",
    });
  } catch {
    // 監査ログ失敗は無視
  }

  return { settings: normalized };
}

async function handleSavePersonalConfig(
  admin: SupabaseClient,
  membership: Membership,
  params: Record<string, unknown>,
) {
  const normalized = normalizePersonalSettings(params.personalSettings ?? params);
  const personalKey = `${PERSONAL_SETTINGS_PREFIX}${membership.id}`;
  const { error } = await admin.from("org_settings").upsert(
    {
      org_id: membership.org_id,
      setting_key: personalKey,
      value: normalized,
      updated_by: oneLine(params.userName, 60) || oneLine(membership.display_name, 60),
    },
    { onConflict: "org_id,setting_key" },
  );
  if (error) throw new Error(error.message);
  return { personalSettings: normalized };
}

async function handleSendBroadcast(
  admin: SupabaseClient,
  membership: Membership,
  params: Record<string, unknown>,
) {
  if (!isAdminRole(membership.role)) {
    throw new HttpError(403, "一斉通知の送信は管理者のみ実行できます");
  }
  const title = oneLine(params.title, 80);
  if (!title) throw new HttpError(400, "通知タイトルを入力してください");
  const rawBody = String(params.body ?? "").replace(/\r\n/g, "\n").trim().slice(0, 600);
  const category = normalizeReminderCategory(params.category);
  const icon = reminderCategoryIcon(category);
  const chanRaw = params.channels && typeof params.channels === "object"
    ? (params.channels as Record<string, unknown>)
    : {};
  const channels = {
    inApp: typeof chanRaw.inApp === "boolean" ? chanRaw.inApp : true,
    email: typeof chanRaw.email === "boolean" ? chanRaw.email : false,
    webPush: typeof chanRaw.webPush === "boolean" ? chanRaw.webPush : true,
  };
  const recipients = normalizeRecipientsObject(params.recipients);
  const [{ org, settings }, members] = await Promise.all([
    loadOrgAndSettings(admin, membership.org_id),
    loadActiveMembers(admin, membership.org_id),
  ]);
  const targetMembers = resolveTargetMembersByRecipients(members, recipients);
  const targetDate = getJstNowParts().ymd;
  const slotKey = `manual_${crypto.randomUUID()}`;
  const senderName = oneLine(params.userName, 60) || oneLine(membership.display_name, 60) || "管理者";
  const displayTitle = title.startsWith(icon) ? title : `${icon} ${title}`;
  const inAppBody = rawBody || "管理者からの一斉お知らせです。";
  const pushBody = rawBody || `${senderName} からの一斉お知らせです`;
  const emailSubject = `【情熱MAP】${org.name ? `${org.name} ` : ""}${displayTitle}`;
  const emailText = [
    `${org.name || "情熱MAP"} 一斉お知らせ`,
    `送信者: ${senderName}`,
    "",
    inAppBody,
    "",
    "※情熱MAPから送信されました。",
  ].join("\n");

  const commonPayload = {
    kind: "broadcast",
    category,
    senderName,
    recipientMode: recipients.mode,
    memberIds: targetMembers.map((m) => m.id),
  };

  let inAppSent = 0;
  let emailSent = 0;
  let emailFailed = 0;
  let pushSent = 0;
  let pushFailed = 0;

  if (channels.inApp && (targetMembers.length > 0 || recipients.extraEmails.length > 0)) {
    await recordDelivery(admin, {
      org_id: membership.org_id,
      rule_key: "broadcast",
      target_date: targetDate,
      slot_key: slotKey,
      channel: "in_app",
      recipient_target: "org",
      title: displayTitle,
      body: inAppBody,
      payload: commonPayload,
      status: "sent",
    });
    inAppSent = 1;
  }

  if (channels.email) {
    const mailProvider = resolveMailProvider();
    const emailTargets = new Map<string, string | null>();
    for (const m of targetMembers) {
      const em = String(m.email || "").trim();
      if (isEmail(em)) {
        const key = em.toLowerCase();
        if (!emailTargets.has(key)) emailTargets.set(key, m.id);
      }
    }
    for (const extra of recipients.extraEmails) {
      if (isEmail(extra)) {
        const key = extra.toLowerCase();
        if (!emailTargets.has(key)) emailTargets.set(key, null);
      }
    }
    if (mailProvider && emailTargets.size > 0) {
      for (const [emailLower, memberId] of emailTargets.entries()) {
        try {
          await sendMail(mailProvider, {
            fromName: settings.emailSenderName || DEFAULT_SENDER_NAME,
            to: [emailLower],
            subject: emailSubject,
            text: emailText,
          });
          await recordDelivery(admin, {
            org_id: membership.org_id,
            rule_key: "broadcast",
            target_date: targetDate,
            slot_key: slotKey,
            channel: "email",
            recipient_member_id: memberId,
            recipient_target: emailLower,
            title: emailSubject,
            body: pushBody,
            payload: commonPayload,
            status: "sent",
          });
          emailSent++;
        } catch (err) {
          emailFailed++;
          await recordDelivery(admin, {
            org_id: membership.org_id,
            rule_key: "broadcast",
            target_date: targetDate,
            slot_key: slotKey,
            channel: "email",
            recipient_member_id: memberId,
            recipient_target: emailLower,
            title: emailSubject,
            body: pushBody,
            payload: commonPayload,
            status: "failed",
            error_message: errorMessage(err),
          });
        }
      }
    }
  }

  if (channels.webPush && targetMembers.length > 0) {
    const vapid = resolveVapidConfig();
    const fcm = resolveFcmConfig();
    if (vapid || fcm) {
      const targetMemberIds = targetMembers.map((m) => m.id);
      const { data: subs, error: subErr } = await admin
        .from("push_subscriptions")
        .select("id, member_id, endpoint, p256dh, auth_secret")
        .eq("org_id", membership.org_id)
        .eq("is_active", true)
        .in("member_id", targetMemberIds);
      if (subErr) throw new Error(subErr.message);

      for (const sub of (subs || []) as Array<{
        id: string;
        member_id: string;
        endpoint: string;
        p256dh: string;
        auth_secret: string;
      }>) {
        const pushRes = await sendPushToSubscription(vapid, fcm, sub, {
          title: displayTitle,
          body: pushBody,
          icon: "/icon.png",
          badge: "/icon.png",
          tag: `broadcast-${slotKey}`,
          url: APP_URL_REMINDER,
          renotify: true,
          data: { ruleKey: "broadcast", category, senderName },
        });
        if (pushRes.skipped) continue;
        if (pushRes.ok) {
          pushSent++;
          await admin.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", sub.id);
          await recordDelivery(admin, {
            org_id: membership.org_id,
            rule_key: "broadcast",
            target_date: targetDate,
            slot_key: slotKey,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: displayTitle,
            body: pushBody,
            payload: commonPayload,
            status: "sent",
          });
        } else {
          pushFailed++;
          if (pushRes.expired) {
            await admin.from("push_subscriptions").update({ is_active: false }).eq("id", sub.id);
          }
          await recordDelivery(admin, {
            org_id: membership.org_id,
            rule_key: "broadcast",
            target_date: targetDate,
            slot_key: slotKey,
            channel: "web_push",
            recipient_member_id: sub.member_id,
            recipient_target: sub.id,
            title: displayTitle,
            body: pushBody,
            payload: commonPayload,
            status: "failed",
            error_message: pushRes.error || `HTTP ${pushRes.status}`,
          });
        }
      }
    }
  }

  try {
    await admin.from("audit_logs").insert({
      org_id: membership.org_id,
      actor_member_id: membership.id,
      actor_name: senderName,
      action: "一斉通知送信",
      target: "一斉通知",
      detail: `${displayTitle}（対象:${targetMembers.length}人 / アプリ:${inAppSent} / メール:${emailSent} / Push:${pushSent}）`,
    });
  } catch {
    // 監査ログ失敗は無視
  }

  return {
    targetCount: targetMembers.length,
    inAppSent,
    emailSent,
    emailFailed,
    pushSent,
    pushFailed,
  };
}

async function handleRegisterPush(
  admin: SupabaseClient,
  membership: Membership,
  authUserId: string,
  params: Record<string, unknown>,
) {
  const rawFcmToken = typeof params.fcmToken === "string" ? params.fcmToken.trim() : "";
  const isAndroidFcm = params.platform === "android_fcm" || Boolean(rawFcmToken);

  let endpoint = "";
  let p256dh = "";
  let authSecret = "";
  let defaultLabel = "ブラウザ";

  if (isAndroidFcm) {
    if (!rawFcmToken || rawFcmToken.length < 20 || rawFcmToken.length > 512 || /\s/.test(rawFcmToken)) {
      throw new HttpError(400, "FCMトークンが不正です");
    }
    const appId = oneLine(params.appId, 80) || "com.jounetsumap.worker";
    endpoint = `${FCM_ENDPOINT_PREFIX}${rawFcmToken}`;
    p256dh = "fcm";
    authSecret = appId;
    defaultLabel = appId === "com.jounetsumap.guide" ? "JMGuide Android" : "情熱MAP Android";
  } else {
    const sub = (params.subscription && typeof params.subscription === "object"
      ? params.subscription
      : params) as Record<string, unknown>;
    const keys = (sub.keys && typeof sub.keys === "object" ? sub.keys : {}) as Record<string, unknown>;

    endpoint = String(sub.endpoint || "").trim();
    p256dh = String(keys.p256dh || sub.p256dh || "").trim();
    authSecret = String(keys.auth || sub.auth_secret || sub.authSecret || "").trim();
    if (!endpoint || !endpoint.startsWith("https://") || !p256dh || !authSecret) {
      throw new HttpError(400, "Push購読データ (endpoint / p256dh / auth) が不正です");
    }
  }

  const deviceLabel = oneLine(params.deviceLabel, 80) || defaultLabel;
  const userAgent = oneLine(params.userAgent, 250);

  const { data, error } = await admin
    .from("push_subscriptions")
    .upsert(
      {
        org_id: membership.org_id,
        member_id: membership.id,
        auth_user_id: authUserId,
        endpoint,
        p256dh,
        auth_secret: authSecret,
        device_label: deviceLabel,
        user_agent: userAgent,
        is_active: true,
        last_used_at: new Date().toISOString(),
      },
      { onConflict: "org_id,endpoint" },
    )
    .select("id, endpoint, device_label, updated_at")
    .limit(1);
  if (error) throw new Error(error.message);

  return { subscription: data?.[0] || null };
}

async function handleUnregisterPush(
  admin: SupabaseClient,
  membership: Membership,
  authUserId: string,
  params: Record<string, unknown>,
) {
  let endpoint = String(params.endpoint || "").trim();
  const rawFcmToken = typeof params.fcmToken === "string" ? params.fcmToken.trim() : "";
  if (!endpoint && rawFcmToken) {
    endpoint = `${FCM_ENDPOINT_PREFIX}${rawFcmToken}`;
  }
  let query = admin
    .from("push_subscriptions")
    .update({ is_active: false })
    .eq("org_id", membership.org_id)
    .eq("auth_user_id", authUserId);
  if (endpoint) {
    query = query.eq("endpoint", endpoint);
  }
  const { error } = await query;
  if (error) throw new Error(error.message);
  return { unregistered: true };
}

async function handleCheckNow(
  admin: SupabaseClient,
  membership: Membership,
  params: Record<string, unknown>,
) {
  const dispatch = params.dispatch === true;
  if (dispatch && !isAdminRole(membership.role)) {
    throw new HttpError(403, "一斉配信は管理者のみ実行できます");
  }
  const loaded = await loadOrgAndSettings(admin, membership.org_id);
  const settings = params.settings ? normalizeNotificationSettings(params.settings) : loaded.settings;
  const ruleKey = oneLine(params.ruleKey, 64) || "rain_tomorrow";
  const rule = settings.rules.find((r) => r.key === ruleKey) || settings.rules[0];
  if (!rule) throw new HttpError(400, "対象の通知ルールが見つかりません");

  const slotKey = dispatch ? `manual_${crypto.randomUUID()}` : "";
  return await dispatchRuleForOrg({
    admin,
    org: loaded.org,
    settings,
    rule,
    slotKey,
    dispatch,
    forceIgnoreThreshold: params.force === true,
  });
}

async function handleSendTest(
  admin: SupabaseClient,
  membership: Membership,
  authUserId: string,
  params: Record<string, unknown>,
) {
  const { org, settings } = await loadOrgAndSettings(admin, membership.org_id);
  const channelReq = String(params.channel || "all").trim();
  const ruleKey = oneLine(params.ruleKey, 64) || "rain_tomorrow";
  const isHvTest = ruleKey === "house_ventilation";
  const isMsTest = ruleKey === "market_price_surge";
  const isFhTest = ruleKey === FIND_HUB_MOVE_RULE_KEY;
  const isGaTest = ruleKey === GROWTH_ALERT_RULE_KEY;
  const isDmTest = ruleKey === DAILY_MORNING_BRIEF_RULE_KEY;
  const isDeTest = ruleKey === DAILY_EVENING_SUMMARY_RULE_KEY;
  const isPaTest = ruleKey === PHOTO_ANOMALY_RULE_KEY;
  const isAmTest = ruleKey === ATTENDANCE_MISSING_RULE_KEY;
  const isCoTest = ruleKey === CLOCK_OUT_MISSING_RULE_KEY;
  const wantInApp = channelReq === "all" || channelReq === "inApp" || channelReq === "in_app";
  const wantEmail = channelReq === "all" || channelReq === "email";
  const wantPush = channelReq === "all" || channelReq === "webPush" || channelReq === "web_push";

  const fieldOptions = await loadFieldOptions(admin, membership.org_id);
  const loc = resolveLocationFromFields(settings.location, fieldOptions);
  let forecastSummary = isHvTest
    ? "サンプル: 外気温 23.5℃（開ける基準 22℃以上・30分継続）"
    : (isMsTest
      ? "サンプル: キャベツ +14.5%（主産地多雨・入荷減）"
      : (isFhTest
        ? "サンプル: 軽トラ1号 が静止位置から約4分で 180m 移動しました"
        : (isGaTest
          ? "サンプル: 第1圃場／トマト（桃太郎）… 🧺収穫可能・🐛虫発生"
          : (isDmTest
            ? "本日の作業予定を集計中..."
            : (isDeTest
              ? "本日の作業まとめを集計中..."
              : "サンプル: 明日 12.5mm の雨予報")))));
  let targetDate = (isHvTest || isMsTest || isFhTest || isGaTest || isDmTest || isDeTest || isPaTest || isAmTest || isCoTest)
    ? getJstNowParts().ymd
    : addDaysYmd(getJstNowParts().ymd, 1);
  let testCustomTitle = "";
  let testCustomBody = "";
  let testCustomPushBody = "";
  let testCustomPayload: Record<string, unknown> = { isTest: true, ruleKey };

  if (isPaTest) {
    testCustomTitle = "【テスト】⚠️【AI写真異常検知】サンプル圃場：病害虫・病斑";
    testCustomBody = "異常度: 3.8 / 5.0（信頼度 89%）\n検出内容: 🐛 病害虫・病斑 (88%)\n種別: 圃場・作業\n解析モデル: gemini-decision-2";
    testCustomPushBody = "🐛 病害虫・病斑 (88%) ／ 異常度 3.8/5";
    forecastSummary = testCustomPushBody;
    testCustomPayload = {
      isTest: true,
      ruleKey,
      kind: "photo_anomaly_alert",
      category: "field_photos",
      categoryLabel: "圃場・作業",
      fieldName: fieldOptions[0]?.name || "サンプル圃場",
      primaryIssue: "病害虫・病斑",
      matchedIssues: [{ key: "pest_disease", label: "病害虫・病斑", icon: "🐛", probability: 0.88, confidence: 0.88 }],
      severityScore: 3.8,
      overallConfidence: 0.89,
      model: "gemini-decision-2",
    };
  } else if (isGaTest) {
    const sampleContent = composeGrowthAlertContent({
      orgName: org.name,
      fieldName: fieldOptions[0]?.name || "サンプル圃場",
      cropName: "トマト",
      variety: "桃太郎",
      checks: ["harvestReady", "bug"],
      authorName: membership.display_name || "テストユーザー",
      notes: "テスト送信です（生育チェック通知の動作確認）",
    });
    testCustomTitle = `【テスト】${sampleContent.title}`;
    testCustomBody = sampleContent.inAppBody;
    testCustomPushBody = sampleContent.pushBody;
    forecastSummary = sampleContent.pushBody;
    testCustomPayload = {
      isTest: true,
      ruleKey,
      kind: "growth_alert",
      polyId: fieldOptions[0]?.legacy_id || fieldOptions[0]?.id || "",
      polyName: fieldOptions[0]?.name || "サンプル圃場",
      crop: "トマト",
      variety: "桃太郎",
      checks: ["harvestReady", "bug"],
      checkLabels: ["🧺 収穫可能", "🐛 虫発生"],
      hasUrgent: true,
      authorName: membership.display_name || "テストユーザー",
      notes: "テスト送信です（生育チェック通知の動作確認）",
    };
  } else if (isDmTest) {
    try {
      const dmRule = settings.rules.find(isDailyMorningBriefRule) || buildDefaultDailyMorningRule();
      const ev = await evaluateDailyMorningBrief({ admin, orgId: membership.org_id, orgName: org.name, rule: dmRule });
      testCustomTitle = `【テスト】${ev.content.title}`;
      testCustomBody = ev.content.inAppBody;
      testCustomPushBody = ev.content.pushBody;
      forecastSummary = ev.reasonText;
      targetDate = ev.targetDate;
      testCustomPayload = { isTest: true, ruleKey, kind: "daily_report", reportKind: "morning" };
    } catch {
      forecastSummary = "サンプル: 本日の作業予定 3件";
    }
  } else if (isDeTest) {
    try {
      const deRule = settings.rules.find(isDailyEveningSummaryRule) || buildDefaultDailyEveningRule();
      const ev = await evaluateDailyEveningSummary({ admin, orgId: membership.org_id, orgName: org.name, rule: deRule });
      testCustomTitle = `【テスト】${ev.content.title}`;
      testCustomBody = ev.content.inAppBody;
      testCustomPushBody = ev.content.pushBody;
      forecastSummary = ev.reasonText;
      targetDate = ev.targetDate;
      testCustomPayload = { isTest: true, ruleKey, kind: "daily_report", reportKind: "evening" };
    } catch {
      forecastSummary = "サンプル: 本日の作業実績 5件（6時間30分）";
    }
  } else if (isCoTest) {
    try {
      const coRule = settings.rules.find(isClockOutMissingRule) || buildDefaultClockOutMissingRule();
      const ev = await evaluateClockOutMissing({
        admin,
        orgId: membership.org_id,
        orgName: org.name,
        rule: coRule,
      });
      targetDate = ev.targetDate;
      if (ev.matched) {
        const c = composeClockOutMissingManagerContent(org.name, ev, ev.openMembers);
        testCustomTitle = `【テスト】${c.title}`;
        testCustomBody = c.inAppBody;
        testCustomPushBody = c.pushBody;
        forecastSummary = c.pushBody;
      } else {
        const sampleMember: OpenClockInMember = {
          id: membership.id,
          loginId: "",
          displayName: membership.display_name || "テストユーザー",
          role: membership.role,
          email: membership.email,
          department: membership.department || "",
          clockInTime: "08:00",
          workEnd: ev.defaultWorkEnd,
          fireHHMM: ev.defaultWorkEnd,
          fireTotalMin: 0,
          isPastWorkEnd: true,
        };
        const c = composeClockOutMissingSelfContent(org.name, sampleMember, ev.dateLabel);
        testCustomTitle = `【テスト】${c.title}`;
        testCustomBody = `${ev.reasonText}\n\n（未退勤時の通知サンプル）\n${c.inAppBody}`;
        testCustomPushBody = `${ev.reasonText}｜サンプル: まだ退勤打刻されていません`;
        forecastSummary = ev.reasonText;
      }
      testCustomPayload = { isTest: true, ruleKey, kind: "clock_out_missing", scope: "manager" };
    } catch {
      forecastSummary = "サンプル: 未退勤のスタッフがいます";
    }
  } else if (isAmTest) {
    try {
      const amRule = settings.rules.find(isAttendanceMissingRule) || buildDefaultAttendanceMissingRule();
      const ev = await evaluateAttendanceMissing({
        admin,
        orgId: membership.org_id,
        orgName: org.name,
        rule: amRule,
      });
      targetDate = ev.targetDate;
      if (ev.matched) {
        const c = composeAttendanceMissingManagerContent(org.name, ev);
        testCustomTitle = `【テスト】${c.title}`;
        testCustomBody = c.inAppBody;
        testCustomPushBody = c.pushBody;
        forecastSummary = c.pushBody;
      } else {
        const sampleMember = {
          id: membership.id,
          loginId: "",
          displayName: membership.display_name || "テストユーザー",
          role: membership.role,
          email: membership.email,
          department: membership.department || "",
          shiftLabel: "出勤予定",
          source: "calendar" as const,
        };
        const c = composeAttendanceMissingSelfContent(org.name, sampleMember, ev.dateLabel);
        testCustomTitle = `【テスト】${c.title}`;
        testCustomBody = `${ev.reasonText}\n\n（未出勤時の通知サンプル）\n${c.inAppBody}`;
        testCustomPushBody = `${ev.reasonText}｜サンプル: まだ出勤打刻されていません`;
        forecastSummary = ev.reasonText;
      }
      testCustomPayload = { isTest: true, ruleKey, kind: "attendance_missing", scope: "manager" };
    } catch {
      forecastSummary = "サンプル: 本日未出勤のスタッフがいます";
    }
  } else if (isMsTest) {
    try {
      const msRule = settings.rules.find(isMarketPriceSurgeRule) || buildDefaultMarketSurgeRule();
      const ev = await evaluateMarketPriceSurge({
        admin,
        orgId: membership.org_id,
        rule: msRule,
        fallbackLocation: loc,
      });
      targetDate = ev.targetDate;
      forecastSummary = `${ev.market.label}: ${ev.reasonText}`;
    } catch {
      // 取得失敗時はサンプル文言のまま継続
    }
  } else if (isFhTest) {
    forecastSummary = "サンプル: 軽トラ1号 が静止位置から約4分で 180m 移動しました";
  } else if (loc) {
    try {
      if (isHvTest) {
        const hvRule = settings.rules.find(isHouseVentilationRule) || buildDefaultHouseVentilationRule();
        const targetHouses = resolveTargetHouseFields(fieldOptions, hvRule);
        const hvLoc = resolveHouseVentLocation(settings.location, fieldOptions, targetHouses) || loc;
        const hvData = await fetchHouseVentilationData(hvLoc.lat, hvLoc.lng);
        const ev = evaluateHouseVentilation(hvData, hvRule.condition);
        targetDate = ev.targetDate;
        const sampleEv: HouseVentilationEvaluation = ev.matched
          ? ev
          : { ...ev, alertKind: "open", matched: true };
        const content = composeHouseVentilationContent(org.name, hvLoc.label, hvRule, sampleEv, targetHouses);
        const houseSummaries = targetHouses.map((h) => ({
          id: h.id,
          legacyId: h.legacyId,
          name: h.name,
          locationName: h.locationName,
          plantedCrops: h.plantedCrops,
          currentCrop: h.currentCrop,
        }));
        testCustomTitle = `【テスト】${content.title}`;
        testCustomBody = content.inAppBody;
        testCustomPushBody = content.pushBody;
        forecastSummary = content.pushBody;
        testCustomPayload = {
          isTest: true,
          ruleKey,
          alertKind: sampleEv.alertKind,
          currentTempC: sampleEv.currentTempC,
          openTempC: hvRule.condition.openTempC,
          closeTempC: hvRule.condition.closeTempC,
          forecastMinC: sampleEv.forecastMinC,
          forecastMaxC: sampleEv.forecastMaxC,
          locationLabel: hvLoc.label,
          houses: houseSummaries,
        };
      } else {
        const f = await fetchRainForecast(loc.lat, loc.lng, 1);
        targetDate = f.targetDate;
        forecastSummary = `明日の予報: ${f.rainMm}mm（降水確率 ${f.probMax}%）` +
          (f.rainWindowText ? ` / ${f.rainWindowText}` : "") +
          ` / ${loc.label}`;
      }
    } catch {
      // Open-Meteo 取得失敗時はサンプル文言のままテスト継続
    }
  }

  const slotKey = `manual_${crypto.randomUUID()}`;
  const title = testCustomTitle || (isHvTest
    ? "【テスト】情熱MAP ハウス換気アラート"
    : (isMsTest
      ? "【テスト】情熱MAP 相場値上がり予測アラート"
      : (isFhTest ? "【テスト】情熱MAP Find急移動アラート" : "【テスト】情熱MAP 雨予報アラート")));
  const testUrl = isMsTest
    ? APP_URL_MARKET
    : (isFhTest
      ? APP_URL_FIND_MOVE
      : (isGaTest
        ? APP_URL_GROWTH
        : (isPaTest
          ? APP_URL_PHOTO_ANOMALY
          : (isDmTest ? APP_URL_DAILY_MORNING : (isDeTest ? APP_URL_DAILY_EVENING : (isAmTest ? APP_URL_ATTENDANCE_MISSING : (isCoTest ? APP_URL_CLOCK_OUT_MISSING : APP_URL_FALLBACK)))))));
  const results: Record<string, unknown> = { forecastSummary, ruleKey };

  if (wantInApp) {
    await recordDelivery(admin, {
      org_id: membership.org_id,
      rule_key: ruleKey,
      target_date: targetDate,
      slot_key: slotKey,
      channel: "in_app",
      recipient_member_id: membership.id,
      recipient_target: `member:${membership.id}`,
      title,
      body: testCustomBody || `これは通知のテストです（${forecastSummary}）。`,
      payload: testCustomPayload,
      status: "sent",
    });
    results.inApp = { ok: true };
  }

  if (wantEmail) {
    const provider = resolveMailProvider();
    const toEmail = String(params.email || membership.email || "").trim();
    if (!provider) {
      results.email = { ok: false, reason: "not_configured", message: "メール送信Secrets (SMTP_USER/SMTP_PASS または RESEND_API_KEY) が未設定です" };
    } else if (!isEmail(toEmail)) {
      results.email = { ok: false, reason: "no_email", message: "メンバー名簿にあなたのメールアドレスが登録されていません" };
    } else {
      try {
        await sendMail(provider, {
          fromName: settings.emailSenderName || DEFAULT_SENDER_NAME,
          to: [toEmail],
          subject: `${title}${org.name ? `（${org.name}）` : ""}`,
          text: [
            "これは情熱MAPからのテスト通知メールです。",
            testCustomBody || forecastSummary,
            "",
            "本通知はあなた宛てにのみ送信されています。",
          ].join("\n"),
        });
        results.email = { ok: true, to: toEmail, provider: provider.kind };
      } catch (err) {
        results.email = { ok: false, reason: "send_failed", message: errorMessage(err) };
      }
    }
  }

  if (wantPush) {
    const vapid = resolveVapidConfig();
    const fcm = resolveFcmConfig();
    if (!vapid && !fcm) {
      results.webPush = { ok: false, reason: "not_configured", message: "VAPID鍵 / FCM_SERVICE_ACCOUNT_JSON が未設定です" };
    } else {
      const { data: subs, error } = await admin
        .from("push_subscriptions")
        .select("id, endpoint, p256dh, auth_secret")
        .eq("org_id", membership.org_id)
        .eq("auth_user_id", authUserId)
        .eq("is_active", true);
      if (error) throw new Error(error.message);
      const list = (subs || []) as Array<{ id: string; endpoint: string; p256dh: string; auth_secret: string }>;
      if (list.length === 0) {
        results.webPush = { ok: false, reason: "no_subscription", message: "この端末でプッシュ通知がONになっていません" };
      } else {
        let sentCount = 0;
        const errors: string[] = [];
        for (const sub of list) {
          const r = await sendPushToSubscription(vapid, fcm, sub, {
            title,
            body: testCustomPushBody || forecastSummary,
            icon: "/icon.png",
            badge: "/icon.png",
            tag: `test-${Date.now()}`,
            url: testUrl,
            data: testCustomPayload,
          });
          if (r.ok) {
            sentCount++;
          } else {
            errors.push(r.error || `HTTP ${r.status}`);
            if (r.expired) {
              await admin.from("push_subscriptions").update({ is_active: false }).eq("id", sub.id);
            }
          }
        }
        results.webPush = { ok: sentCount > 0, sentCount, total: list.length, errors };
      }
    }
  }

  return results;
}

function isWithinActiveHours(hour: number, startHour: number, endHour: number): boolean {
  if (startHour <= endHour) {
    return hour >= startHour && hour <= endHour;
  }
  return hour >= startHour || hour <= endHour;
}

async function handleCronDispatch(admin: SupabaseClient, params: Record<string, unknown>) {
  const jst = getJstNowParts();
  const slotOverride = normalizeTimeSlot(params.forceSlot);
  const forceRuleKey = oneLine(params.forceRuleKey, 64);
  const currentSlot = slotOverride || jst.hourSlot;
  const currentDow = jst.dayOfWeek;

  const [settingRes, personalRes, sdRes] = await Promise.all([
    admin.from("org_settings").select("org_id, value").eq("setting_key", SETTINGS_KEY),
    admin.from("org_settings").select("org_id, setting_key, value").like("setting_key", `${PERSONAL_SETTINGS_PREFIX}%`),
    admin.from("org_settings").select("org_id, value").eq("setting_key", SHIPPING_DEADLINES_KEY),
  ]);
  if (settingRes.error) throw new Error(settingRes.error.message);
  if (personalRes.error) throw new Error(personalRes.error.message);
  if (sdRes.error) throw new Error(sdRes.error.message);

  const settingByOrg = new Map<string, unknown>();
  for (const row of settingRes.data || []) {
    settingByOrg.set(String(row.org_id), row.value);
  }

  const sdByOrg = new Map<string, ShippingDeadline[]>();
  for (const row of sdRes.data || []) {
    const list = normalizeShippingDeadlines(row.value);
    if (list.length > 0) sdByOrg.set(String(row.org_id), list);
  }

  const personalByOrg = new Map<string, Array<{ memberId: string; settings: PersonalNotificationSettings }>>();
  const mutedByOrg = new Map<string, Set<string>>();
  for (const row of personalRes.data || []) {
    const orgId = String(row.org_id);
    const key = String(row.setting_key || "");
    const memberId = key.slice(PERSONAL_SETTINGS_PREFIX.length).trim();
    if (!memberId) continue;
    const pSettings = normalizePersonalSettings(row.value);
    if (!personalByOrg.has(orgId)) personalByOrg.set(orgId, []);
    personalByOrg.get(orgId)!.push({ memberId, settings: pSettings });
    if (pSettings.muteOrgReminders) {
      if (!mutedByOrg.has(orgId)) mutedByOrg.set(orgId, new Set<string>());
      mutedByOrg.get(orgId)!.add(memberId);
    }
  }

  const orgIds = Array.from(new Set([...settingByOrg.keys(), ...personalByOrg.keys(), ...sdByOrg.keys()]));
  const orgMap = new Map<string, { id: string; name: string; is_active: boolean }>();
  if (orgIds.length > 0) {
    const { data: orgs, error: orgErr } = await admin
      .from("organizations")
      .select("id, name, is_active")
      .in("id", orgIds);
    if (orgErr) throw new Error(orgErr.message);
    for (const o of (orgs || []) as Array<{ id: string; name: string; is_active: boolean }>) {
      orgMap.set(o.id, o);
    }
  }

  const nowMs = Date.now();
  const processed: Array<Record<string, unknown>> = [];
  for (const orgId of orgIds) {
    const org = orgMap.get(orgId);
    if (!org || !org.is_active) continue;
    const settings = normalizeNotificationSettings(settingByOrg.get(orgId));
    const mutedMemberIds = mutedByOrg.get(orgId) || new Set<string>();
    const orgPersonalRows = personalByOrg.get(orgId) || [];

    // 1. 気象・換気・朝夕レポートルール
    if (settingByOrg.has(orgId)) {
      for (const rule of settings.rules) {
        if (!rule.enabled) continue;
        if (isFindHubSuddenMoveRule(rule) || isGrowthAlertRule(rule) || isPhotoAnomalyAlertRule(rule)) continue;
        if (!rule.schedule.daysOfWeek.includes(currentDow)) continue;

        let slotKeyForDispatch = isHouseVentilationRule(rule) ? jst.hhmm : currentSlot;
        if (isHouseVentilationRule(rule)) {
          const forced = forceRuleKey === "house_ventilation";
          if (!forced) {
            if (!isWithinActiveHours(jst.hour, rule.schedule.activeStartHour, rule.schedule.activeEndHour)) continue;
            if ((jst.minute % rule.schedule.checkIntervalMinutes) >= 5) continue;
          }
        } else if (isClockOutMissingRule(rule)) {
          const forced = forceRuleKey === rule.key;
          if (forced) {
            slotKeyForDispatch = `manual_forced_${jst.hhmm}`;
          } else {
            const hasFixedHit = Array.isArray(rule.schedule.times) && rule.schedule.times.length > 0 &&
              computeDailyTimeMatchesInWindow(rule.schedule.times, rule.schedule.daysOfWeek, nowMs, 10).length > 0;
            if (!rule.condition.useShiftWorkEnd && !hasFixedHit) continue;
            slotKeyForDispatch = `co_cron_${jst.hhmm}`;
          }
          try {
            const res = await dispatchClockOutMissingForOrg({
              admin,
              org,
              settings,
              rule,
              slotKey: slotKeyForDispatch,
              dispatch: true,
              forceIgnoreThreshold: forced,
              nowMs,
            });
            if (res.dispatched || forced) {
              processed.push({ orgId: org.id, orgName: org.name, ...res });
            }
          } catch (err) {
            processed.push({ orgId: org.id, orgName: org.name, ruleKey: rule.key, error: errorMessage(err) });
          }
          continue;
        } else if (isDailyMorningBriefRule(rule) || isDailyEveningSummaryRule(rule) || isAttendanceMissingRule(rule)) {
          const forced = forceRuleKey === rule.key;
          if (forced) {
            slotKeyForDispatch = `daily_forced_${jst.hhmm}`;
          } else {
            const hits = computeDailyTimeMatchesInWindow(rule.schedule.times, rule.schedule.daysOfWeek, nowMs, 10);
            if (!hits.length) continue;
            slotKeyForDispatch = hits[0].slotKey;
          }
        } else {
          const forced = forceRuleKey === rule.key || Boolean(slotOverride);
          if (!forced && jst.minute >= 5) continue;
          if (!rule.schedule.times.includes(currentSlot)) continue;
        }

        try {
          const res = await dispatchRuleForOrg({
            admin,
            org,
            settings,
            rule,
            slotKey: slotKeyForDispatch,
            dispatch: true,
          });
          processed.push({ orgId: org.id, orgName: org.name, ...res });
        } catch (err) {
          processed.push({
            orgId: org.id,
            orgName: org.name,
            ruleKey: rule.key,
            error: errorMessage(err),
          });
        }
      }
    }

    // 2. 組織一斉リマインダー / 3. 個人リマインダー / 4. 出荷締切通知
    const enabledOrgReminders = settings.reminders.filter((r) => r.enabled);
    const hasEnabledPersonal = orgPersonalRows.some((p) => p.settings.reminders.some((r) => r.enabled));
    const enabledShippingDeadlines = (sdByOrg.get(orgId) || []).filter((sd) => sd.enabled && sd.notifyEnabled);
    if (enabledOrgReminders.length > 0 || hasEnabledPersonal || enabledShippingDeadlines.length > 0) {
      let members: MemberRow[] = [];
      try {
        members = await loadActiveMembers(admin, org.id);
      } catch (err) {
        processed.push({ orgId: org.id, orgName: org.name, ruleKey: "reminders", error: errorMessage(err) });
        continue;
      }
      const memberById = new Map<string, MemberRow>();
      for (const m of members) memberById.set(m.id, m);

      for (const reminder of enabledOrgReminders) {
        const hits = computeReminderMatchesInWindow(reminder, nowMs, 10);
        for (const hit of hits) {
          try {
            const res = await deliverOrgReminder({
              admin,
              org,
              settings,
              reminder,
              members,
              mutedMemberIds,
              targetDate: hit.targetDate,
              fireHHMM: hit.fireHHMM,
              offsetMin: hit.offsetMin,
              slotKey: hit.slotKey,
            });
            processed.push({ orgId: org.id, orgName: org.name, ...res });
          } catch (err) {
            processed.push({ orgId: org.id, orgName: org.name, ruleKey: `reminder:${reminder.id}`, error: errorMessage(err) });
          }
        }
      }

      for (const pRow of orgPersonalRows) {
        const member = memberById.get(pRow.memberId);
        if (!member) continue;
        for (const reminder of pRow.settings.reminders) {
          if (!reminder.enabled) continue;
          const hits = computeReminderMatchesInWindow(reminder, nowMs, 10);
          for (const hit of hits) {
            try {
              const res = await deliverPersonalReminder({
                admin,
                org,
                emailSenderName: settings.emailSenderName || DEFAULT_SENDER_NAME,
                member,
                reminder,
                targetDate: hit.targetDate,
                fireHHMM: hit.fireHHMM,
                offsetMin: hit.offsetMin,
                slotKey: hit.slotKey,
              });
              processed.push({ orgId: org.id, orgName: org.name, ...res });
            } catch (err) {
              processed.push({ orgId: org.id, orgName: org.name, ruleKey: `personal_reminder:${reminder.id}`, error: errorMessage(err) });
            }
          }
        }
      }
      for (const sd of enabledShippingDeadlines) {
        const pseudoReminder: TimeReminder = {
          id: sd.id,
          title: sd.cropName || sd.destination || "出荷締切",
          message: sd.note,
          category: "shipping",
          enabled: true,
          targetTime: sd.deadlineTime,
          offsetsMinutes: sd.offsetsMinutes,
          daysOfWeek: sd.daysOfWeek,
          channels: sd.channels,
          sound: sd.sound,
          recipients: sd.recipients,
        };
        const hits = computeReminderMatchesInWindow(pseudoReminder, nowMs, 10);
        for (const hit of hits) {
          const sdSlotKey = `sd_${hit.fireHHMM.replace(":", "")}_b${hit.offsetMin}`;
          try {
            const res = await deliverShippingDeadline({
              admin,
              org,
              settings,
              item: sd,
              members,
              targetDate: hit.targetDate,
              fireHHMM: hit.fireHHMM,
              offsetMin: hit.offsetMin,
              slotKey: sdSlotKey,
            });
            processed.push({ orgId: org.id, orgName: org.name, ...res });
          } catch (err) {
            processed.push({ orgId: org.id, orgName: org.name, ruleKey: `shipping_deadline:${sd.id}`, error: errorMessage(err) });
          }
        }
      }
    }
  }

  return {
    jstDate: jst.ymd,
    slot: currentSlot,
    hhmm: jst.hhmm,
    dayOfWeek: currentDow,
    evaluatedOrgs: orgIds.length,
    processed,
  };
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return jsonResponse(req, { status: "error", message: "Method not allowed" }, 405);
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") throw new HttpError(400, "不正なJSONリクエストです");
    const action = String((body as Record<string, unknown>).action || "").trim();
    const rawParams = (body as Record<string, unknown>).params;
    const params: Record<string, unknown> =
      rawParams && typeof rawParams === "object" ? (rawParams as Record<string, unknown>) : {};

    const expectedCron =
      Deno.env.get("NOTIFICATION_CRON_SECRET")?.trim() ||
      Deno.env.get("MARKET_SYNC_SECRET")?.trim() ||
      "";
    const reqCron = req.headers.get("x-cron-secret")?.trim() || "";
    const authHeader = req.headers.get("Authorization") || "";
    const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
    const isServiceRole = Boolean(serviceKey && secretsEqual(bearer, serviceKey));
    const isCron = Boolean(expectedCron && reqCron && secretsEqual(reqCron, expectedCron));

    if (action === "dispatchFindHubMove") {
      if (!isServiceRole && !isCron) {
        throw new HttpError(401, "Find急移動通知の内部呼び出し認証に失敗しました");
      }
      const admin = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"));
      const data = await handleDispatchFindHubMove(admin, params);
      return jsonResponse(req, { status: "success", data });
    }

    if (action === "inspectPhotoAnomaly") {
      if (!isServiceRole && !isCron) {
        throw new HttpError(401, "AI写真異常検知の内部呼び出し認証に失敗しました");
      }
      const admin = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"));
      const data = await handleInspectPhotoAnomaly(admin, params);
      return jsonResponse(req, { status: "success", data });
    }

    if (isCron) {
      if (action !== "cronDispatch") {
        throw new HttpError(400, `cronモードで未対応のactionです: ${action}`);
      }
      const admin = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"));
      const data = await handleCronDispatch(admin, params);
      return jsonResponse(req, { status: "success", data });
    }

    const caller = await resolveCaller(req);
    const membership = await resolveTargetOrgMembership(
      caller.admin,
      caller.memberships,
      typeof params.orgId === "string" ? params.orgId.trim() : "",
    );
    if (!membership) throw new HttpError(403, "指定された組織へのアクセス権がありません");

    let data: unknown;
    switch (action) {
      case "status":
      case "getConfig":
        data = await handleGetConfig(caller.admin, membership, caller.authUserId);
        break;
      case "saveConfig":
        data = await handleSaveConfig(caller.admin, membership, params);
        break;
      case "savePersonalConfig":
        data = await handleSavePersonalConfig(caller.admin, membership, params);
        break;
      case "sendBroadcast":
        data = await handleSendBroadcast(caller.admin, membership, params);
        break;
      case "sendGrowthAlert":
        data = await handleSendGrowthAlert(caller.admin, membership, params);
        break;
      case "registerPush":
        data = await handleRegisterPush(caller.admin, membership, caller.authUserId, params);
        break;
      case "unregisterPush":
        data = await handleUnregisterPush(caller.admin, membership, caller.authUserId, params);
        break;
      case "checkNow":
        data = await handleCheckNow(caller.admin, membership, params);
        break;
      case "sendTest":
        data = await handleSendTest(caller.admin, membership, caller.authUserId, params);
        break;
      default:
        throw new HttpError(400, `未対応のactionです: ${action}`);
    }
    return jsonResponse(req, { status: "success", data });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status >= 500) console.error("[notifications-dispatch error]", err);
    return jsonResponse(req, { status: "error", message: errorMessage(err) }, status);
  }
});
