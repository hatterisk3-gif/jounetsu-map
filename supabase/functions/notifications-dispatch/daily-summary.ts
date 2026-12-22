/**
 * daily-summary.ts:
 *   - 生育記録チェック通知 (growth_alert)
 *   - 朝の作業予定連絡 (daily_morning_brief)
 *   - 夕方の作業まとめ・進捗報告 (daily_evening_summary)
 *
 * の型定義・正規化・集計・通知文面生成エンジン
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export const GROWTH_ALERT_RULE_KEY = "growth_alert";
export const DAILY_MORNING_BRIEF_RULE_KEY = "daily_morning_brief";
export const DAILY_EVENING_SUMMARY_RULE_KEY = "daily_evening_summary";

export type GrowthCheckKey =
  | "harvestReady"
  | "mowing"
  | "bug"
  | "disease"
  | "discoloration";

export interface GrowthCheckDef {
  key: GrowthCheckKey;
  label: string;
  icon: string;
  urgent: boolean;
}

export const GROWTH_CHECK_DEFS: GrowthCheckDef[] = [
  { key: "harvestReady", label: "収穫可能", icon: "🧺", urgent: false },
  { key: "mowing", label: "草刈り必要", icon: "🌿", urgent: false },
  { key: "bug", label: "虫発生", icon: "🐛", urgent: true },
  { key: "disease", label: "病気発生", icon: "🦠", urgent: true },
  { key: "discoloration", label: "変色・変形発生", icon: "⚠️", urgent: true },
];

export const GROWTH_CHECK_KEY_SET = new Set<string>(
  GROWTH_CHECK_DEFS.map((d) => d.key),
);

export const GROWTH_CHECK_MAP = new Map<GrowthCheckKey, GrowthCheckDef>(
  GROWTH_CHECK_DEFS.map((d) => [d.key, d]),
);

export const ALL_GROWTH_CHECK_KEYS: GrowthCheckKey[] = GROWTH_CHECK_DEFS.map(
  (d) => d.key,
);

export interface CommonChannels {
  inApp: boolean;
  email: boolean;
  webPush: boolean;
  line: boolean;
  webhook: boolean;
}

export interface CommonRecipients {
  mode: "all" | "admins" | "selected";
  memberIds: string[];
  extraEmails: string[];
}

export interface GrowthAlertCondition {
  triggerKeys: GrowthCheckKey[];
  notifyOnEdit: boolean;
}

export interface GrowthAlertRule {
  key: "growth_alert";
  name: string;
  description: string;
  enabled: boolean;
  condition: GrowthAlertCondition;
  schedule: {
    times: string[];
    daysOfWeek: number[];
  };
  channels: CommonChannels;
  recipients: CommonRecipients;
}

export interface DailyMorningBriefCondition {
  includeOverdue: boolean;
  includeMidWork: boolean;
  includeOutsource: boolean;
  skipIfEmpty: boolean;
}

export interface DailyMorningBriefRule {
  key: "daily_morning_brief";
  name: string;
  description: string;
  enabled: boolean;
  condition: DailyMorningBriefCondition;
  schedule: {
    times: string[];
    daysOfWeek: number[];
  };
  channels: CommonChannels;
  recipients: CommonRecipients;
}

export interface DailyEveningSummaryCondition {
  includeGrowthAlerts: boolean;
  includeInProgress: boolean;
  includeTomorrowPreview: boolean;
  skipIfEmpty: boolean;
}

export interface DailyEveningSummaryRule {
  key: "daily_evening_summary";
  name: string;
  description: string;
  enabled: boolean;
  condition: DailyEveningSummaryCondition;
  schedule: {
    times: string[];
    daysOfWeek: number[];
  };
  channels: CommonChannels;
  recipients: CommonRecipients;
}

export interface DailyReportContent {
  title: string;
  inAppBody: string;
  pushBody: string;
  emailSubject: string;
  emailText: string;
}

export interface ScheduleSummaryItem {
  id: string;
  workName: string;
  fieldName: string;
  cropName: string;
  variety: string;
  ownerName: string;
  plannedDate: string;
  dueDate: string;
  startTime: string;
  kind: "daily" | "work" | "outsource";
}

export interface MidWorkItem {
  key: string;
  workName: string;
  fieldName: string;
  cropName: string;
  authorName: string;
  workDate: string;
  progress: string;
  workedRidges: string;
  nextRidge: string;
}

export interface DailyMorningEvaluation {
  targetDate: string;
  dateLabel: string;
  todayDailyItems: ScheduleSummaryItem[];
  todayWorkItems: ScheduleSummaryItem[];
  overdueItems: ScheduleSummaryItem[];
  outsourceItems: ScheduleSummaryItem[];
  midWorkItems: MidWorkItem[];
  totalCount: number;
  hasContent: boolean;
  reasonText: string;
  content: DailyReportContent;
}

export interface TodayGrowthAlertItem {
  fieldName: string;
  cropName: string;
  variety: string;
  checks: GrowthCheckKey[];
  checkLabels: string[];
  authorName: string;
  notes: string;
  hasUrgent: boolean;
}

export interface DailyEveningEvaluation {
  targetDate: string;
  tomorrowDate: string;
  dateLabel: string;
  tomorrowLabel: string;
  workRecordCount: number;
  totalMinutes: number;
  workerNames: string[];
  completedWorkSummary: Array<{ workName: string; fieldName: string; cropName: string; count: number; minutes: number }>;
  inProgressToday: MidWorkItem[];
  ongoingMidWorks: MidWorkItem[];
  completedSchedulesCount: number;
  remainingTodaySchedules: ScheduleSummaryItem[];
  tomorrowSchedules: ScheduleSummaryItem[];
  growthAlerts: TodayGrowthAlertItem[];
  hasContent: boolean;
  reasonText: string;
  content: DailyReportContent;
}

type NormalizeRecipientsFn = (
  r: Record<string, unknown>,
  fallback: { channels: CommonChannels; recipients: CommonRecipients },
) => { channels: CommonChannels; recipients: CommonRecipients };

type NormalizeDowsFn = (raw: unknown, fallback: number[]) => number[];
type NormalizeHHMMFn = (raw: unknown, fallback?: string) => string;
type OneLineFn = (raw: unknown, maxLen: number) => string;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function getJstParts(nowMs = Date.now()) {
  const d = new Date(nowMs + 9 * 3600 * 1000);
  return {
    ymd: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    dayOfWeek: d.getUTCDay(),
  };
}

function addDaysYmd(baseYmd: string, deltaDays: number): string {
  const [y, m, d] = baseYmd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function formatDateJa(ymd: string): string {
  const parts = String(ymd || "").split("-");
  if (parts.length !== 3) return ymd;
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  const dt = new Date(Date.UTC(Number(parts[0]), m - 1, d, 12, 0, 0));
  const w = ["日", "月", "火", "水", "木", "金", "土"];
  return `${m}/${d}(${w[dt.getUTCDay()] || ""})`;
}

function formatMinutesJa(mins: number): string {
  const total = Math.max(0, Math.round(Number(mins) || 0));
  if (total === 0) return "0分";
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h > 0 && m > 0) return `${h}時間${m}分`;
  if (h > 0) return `${h}時間`;
  return `${m}分`;
}

function normalizeYmd(raw: unknown): string {
  const s = String(raw ?? "").trim().replace(/\//g, "-").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}

function normalizeDailyTimes(
  rawTimes: unknown,
  fallback: string[],
  normalizeHHMM: NormalizeHHMMFn,
): string[] {
  const src = Array.isArray(rawTimes) ? rawTimes : fallback;
  const out = new Set<string>();
  for (const item of src) {
    const s = String(item ?? "").trim();
    if (!/^\d{1,2}:\d{1,2}$/.test(s)) continue;
    out.add(normalizeHHMM(s, fallback[0] || "07:00"));
  }
  const sorted = Array.from(out).sort();
  return sorted.length ? sorted.slice(0, 6) : fallback.slice();
}

export function buildDefaultGrowthAlertRule(): GrowthAlertRule {
  return {
    key: GROWTH_ALERT_RULE_KEY,
    name: "生育記録チェック通知",
    description: "生育記録で「収穫可能・草刈り必要・虫発生・病気発生・変色・変形発生」にチェックが入ったとき、アプリ内とスマホへ即時通知します",
    enabled: true,
    condition: {
      triggerKeys: ALL_GROWTH_CHECK_KEYS.slice(),
      notifyOnEdit: false,
    },
    schedule: {
      times: [],
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    },
    channels: { inApp: true, email: false, webPush: true, line: false, webhook: false },
    recipients: { mode: "all", memberIds: [], extraEmails: [] },
  };
}

export function buildDefaultDailyMorningRule(): DailyMorningBriefRule {
  return {
    key: DAILY_MORNING_BRIEF_RULE_KEY,
    name: "朝の作業予定連絡",
    description: "毎朝、今日やる作業予定・期限超過・進行中の継続作業をまとめてアプリ内とスマホへ連絡します",
    enabled: true,
    condition: {
      includeOverdue: true,
      includeMidWork: true,
      includeOutsource: true,
      skipIfEmpty: false,
    },
    schedule: {
      times: ["07:00"],
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    },
    channels: { inApp: true, email: false, webPush: true, line: false, webhook: false },
    recipients: { mode: "all", memberIds: [], extraEmails: [] },
  };
}

export function buildDefaultDailyEveningRule(): DailyEveningSummaryRule {
  return {
    key: DAILY_EVENING_SUMMARY_RULE_KEY,
    name: "夕方の作業まとめ・進捗報告",
    description: "毎夕方、今日の作業実績・進行中の状況・生育チェック・明日の予定をまとめて報告します",
    enabled: true,
    condition: {
      includeGrowthAlerts: true,
      includeInProgress: true,
      includeTomorrowPreview: true,
      skipIfEmpty: false,
    },
    schedule: {
      times: ["17:00"],
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    },
    channels: { inApp: true, email: false, webPush: true, line: false, webhook: false },
    recipients: { mode: "all", memberIds: [], extraEmails: [] },
  };
}

export function normalizeGrowthAlertRule(
  raw: unknown,
  normalizeRecipientsAndChannels: NormalizeRecipientsFn,
  normalizeDaysOfWeek: NormalizeDowsFn,
  oneLine: OneLineFn,
): GrowthAlertRule {
  const fb = buildDefaultGrowthAlertRule();
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const condRaw = r.condition && typeof r.condition === "object"
    ? (r.condition as Record<string, unknown>)
    : {};
  const schedRaw = r.schedule && typeof r.schedule === "object"
    ? (r.schedule as Record<string, unknown>)
    : {};
  const common = normalizeRecipientsAndChannels(r, fb);
  const triggerKeys: GrowthCheckKey[] = Array.isArray(condRaw.triggerKeys)
    ? Array.from(
      new Set(
        condRaw.triggerKeys
          .map((x) => String(x || "").trim())
          .filter((x): x is GrowthCheckKey => GROWTH_CHECK_KEY_SET.has(x)),
      ),
    )
    : fb.condition.triggerKeys.slice();
  return {
    key: GROWTH_ALERT_RULE_KEY,
    name: oneLine(r.name, 80) || fb.name,
    description: oneLine(r.description, 220) || fb.description,
    enabled: typeof r.enabled === "boolean" ? r.enabled : fb.enabled,
    condition: {
      triggerKeys: triggerKeys.length ? triggerKeys : fb.condition.triggerKeys.slice(),
      notifyOnEdit: typeof condRaw.notifyOnEdit === "boolean"
        ? condRaw.notifyOnEdit
        : fb.condition.notifyOnEdit,
    },
    schedule: {
      times: [],
      daysOfWeek: normalizeDaysOfWeek(schedRaw.daysOfWeek, fb.schedule.daysOfWeek),
    },
    channels: common.channels,
    recipients: common.recipients,
  };
}

export function normalizeDailyMorningRule(
  raw: unknown,
  normalizeRecipientsAndChannels: NormalizeRecipientsFn,
  normalizeHHMM: NormalizeHHMMFn,
  normalizeDaysOfWeek: NormalizeDowsFn,
  oneLine: OneLineFn,
): DailyMorningBriefRule {
  const fb = buildDefaultDailyMorningRule();
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const condRaw = r.condition && typeof r.condition === "object"
    ? (r.condition as Record<string, unknown>)
    : {};
  const schedRaw = r.schedule && typeof r.schedule === "object"
    ? (r.schedule as Record<string, unknown>)
    : {};
  const common = normalizeRecipientsAndChannels(r, fb);
  return {
    key: DAILY_MORNING_BRIEF_RULE_KEY,
    name: oneLine(r.name, 80) || fb.name,
    description: oneLine(r.description, 220) || fb.description,
    enabled: typeof r.enabled === "boolean" ? r.enabled : fb.enabled,
    condition: {
      includeOverdue: typeof condRaw.includeOverdue === "boolean" ? condRaw.includeOverdue : fb.condition.includeOverdue,
      includeMidWork: typeof condRaw.includeMidWork === "boolean" ? condRaw.includeMidWork : fb.condition.includeMidWork,
      includeOutsource: typeof condRaw.includeOutsource === "boolean" ? condRaw.includeOutsource : fb.condition.includeOutsource,
      skipIfEmpty: typeof condRaw.skipIfEmpty === "boolean" ? condRaw.skipIfEmpty : fb.condition.skipIfEmpty,
    },
    schedule: {
      times: normalizeDailyTimes(schedRaw.times, fb.schedule.times, normalizeHHMM),
      daysOfWeek: normalizeDaysOfWeek(schedRaw.daysOfWeek, fb.schedule.daysOfWeek),
    },
    channels: common.channels,
    recipients: common.recipients,
  };
}

export function normalizeDailyEveningRule(
  raw: unknown,
  normalizeRecipientsAndChannels: NormalizeRecipientsFn,
  normalizeHHMM: NormalizeHHMMFn,
  normalizeDaysOfWeek: NormalizeDowsFn,
  oneLine: OneLineFn,
): DailyEveningSummaryRule {
  const fb = buildDefaultDailyEveningRule();
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const condRaw = r.condition && typeof r.condition === "object"
    ? (r.condition as Record<string, unknown>)
    : {};
  const schedRaw = r.schedule && typeof r.schedule === "object"
    ? (r.schedule as Record<string, unknown>)
    : {};
  const common = normalizeRecipientsAndChannels(r, fb);
  return {
    key: DAILY_EVENING_SUMMARY_RULE_KEY,
    name: oneLine(r.name, 80) || fb.name,
    description: oneLine(r.description, 220) || fb.description,
    enabled: typeof r.enabled === "boolean" ? r.enabled : fb.enabled,
    condition: {
      includeGrowthAlerts: typeof condRaw.includeGrowthAlerts === "boolean"
        ? condRaw.includeGrowthAlerts
        : fb.condition.includeGrowthAlerts,
      includeInProgress: typeof condRaw.includeInProgress === "boolean"
        ? condRaw.includeInProgress
        : fb.condition.includeInProgress,
      includeTomorrowPreview: typeof condRaw.includeTomorrowPreview === "boolean"
        ? condRaw.includeTomorrowPreview
        : fb.condition.includeTomorrowPreview,
      skipIfEmpty: typeof condRaw.skipIfEmpty === "boolean" ? condRaw.skipIfEmpty : fb.condition.skipIfEmpty,
    },
    schedule: {
      times: normalizeDailyTimes(schedRaw.times, fb.schedule.times, normalizeHHMM),
      daysOfWeek: normalizeDaysOfWeek(schedRaw.daysOfWeek, fb.schedule.daysOfWeek),
    },
    channels: common.channels,
    recipients: common.recipients,
  };
}

export function computeDailyTimeMatchesInWindow(
  times: string[],
  daysOfWeek: number[],
  nowMs = Date.now(),
  windowMinutes = 10,
): Array<{ targetDate: string; fireHHMM: string; slotKey: string }> {
  const jst = getJstParts(nowMs);
  if (!daysOfWeek.includes(jst.dayOfWeek)) return [];
  const nowMin = jst.hour * 60 + jst.minute;
  const out: Array<{ targetDate: string; fireHHMM: string; slotKey: string }> = [];
  const seen = new Set<string>();
  for (const raw of times || []) {
    const m = String(raw || "").trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) continue;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (!Number.isInteger(h) || h < 0 || h > 23 || !Number.isInteger(min) || min < 0 || min > 59) continue;
    const targetMin = h * 60 + min;
    const diff = nowMin - targetMin;
    if (diff >= 0 && diff < windowMinutes) {
      const fireHHMM = `${pad2(h)}:${pad2(min)}`;
      const slotKey = `daily_${pad2(h)}${pad2(min)}`;
      if (!seen.has(slotKey)) {
        seen.add(slotKey);
        out.push({ targetDate: jst.ymd, fireHHMM, slotKey });
      }
    }
  }
  return out;
}

export function extractGrowthCheckKeysFromData(d: Record<string, unknown> | null | undefined): GrowthCheckKey[] {
  if (!d || typeof d !== "object") return [];
  const keys: GrowthCheckKey[] = [];
  if (d.harvestReady === true || d.harvest_ready === true) keys.push("harvestReady");
  if (d.mowing === true) keys.push("mowing");
  if (d.bug === true) keys.push("bug");
  if (d.disease === true) keys.push("disease");
  if (d.discoloration === true) keys.push("discoloration");
  return keys;
}

export async function resolveVarietyForFieldCrop(
  admin: SupabaseClient,
  orgId: string,
  fieldId: string,
  fieldName: string,
  cropName: string,
): Promise<string> {
  const crop = String(cropName || "").trim();
  const fName = String(fieldName || "").trim();
  const fId = String(fieldId || "").trim();
  if (!crop) return "";

  try {
    // 1. 直近の播種・定植記録を含む field_records から検索
    let recQuery = admin
      .from("field_records")
      .select("field_legacy_id, field_name, crop_name, payload")
      .eq("org_id", orgId)
      .in("record_type", ["work", "growth"])
      .order("work_date", { ascending: false })
      .limit(80);
    if (fName) recQuery = recQuery.ilike("field_name", `%${fName.split(",")[0].trim()}%`);

    const [schedRes, planRes, recRes] = await Promise.all([
      admin
        .from("work_schedules")
        .select("field_name, crop_name, payload")
        .eq("org_id", orgId)
        .eq("schedule_kind", "work")
        .eq("crop_name", crop)
        .order("updated_at", { ascending: false })
        .limit(40),
      admin
        .from("cultivation_plans")
        .select("crop_name, variety_name, plan_data")
        .eq("org_id", orgId)
        .eq("crop_name", crop)
        .order("updated_at", { ascending: false })
        .limit(30),
      recQuery,
    ]);

    const shortField = fName.split(",")[0].trim();

    if (Array.isArray(recRes.data)) {
      for (const row of recRes.data as Array<{
        field_legacy_id?: string;
        field_name?: string;
        crop_name?: string;
        payload?: Record<string, unknown>;
      }>) {
        const p = row.payload && typeof row.payload === "object" ? row.payload : {};
        const d = p.data && typeof p.data === "object" ? (p.data as Record<string, unknown>) : {};
        const rowFieldMatch =
          (fId && row.field_legacy_id === fId) ||
          (shortField && String(row.field_name || "").includes(shortField));
        if (!rowFieldMatch) continue;
        const pr = d.plantingRecord && typeof d.plantingRecord === "object"
          ? (d.plantingRecord as Record<string, unknown>)
          : null;
        if (pr && String(pr.cropName || "").trim() === crop && String(pr.variety || "").trim()) {
          return String(pr.variety).trim();
        }
        const sr = d.sowingRecord && typeof d.sowingRecord === "object"
          ? (d.sowingRecord as Record<string, unknown>)
          : null;
        if (sr && String(sr.cropName || "").trim() === crop && String(sr.variety || "").trim()) {
          return String(sr.variety).trim();
        }
        if (String(d.crop || row.crop_name || "").trim() === crop && String(d.variety || "").trim()) {
          return String(d.variety).trim();
        }
      }
    }

    if (Array.isArray(schedRes.data)) {
      for (const row of schedRes.data as Array<{
        field_name?: string;
        crop_name?: string;
        payload?: Record<string, unknown>;
      }>) {
        const p = row.payload && typeof row.payload === "object" ? row.payload : {};
        const v = String(p.chVariety || p.variety || "").trim();
        if (!v) continue;
        if (!shortField || String(row.field_name || "").includes(shortField)) {
          return v;
        }
      }
    }

    if (Array.isArray(planRes.data)) {
      const candidates = (planRes.data as Array<{ variety_name?: string }>)
        .map((r) => String(r.variety_name || "").trim())
        .filter(Boolean);
      const unique = Array.from(new Set(candidates));
      if (unique.length === 1) return unique[0];
    }
  } catch {
    // ベストエフォート補完のため失敗時は空文字
  }
  return "";
}

export function composeGrowthAlertContent(opts: {
  orgName: string;
  fieldName: string;
  cropName: string;
  variety: string;
  checks: GrowthCheckKey[];
  authorName: string;
  notes: string;
  isEdit?: boolean;
}): DailyReportContent {
  const fieldLabel = opts.fieldName || "圃場未指定";
  const cropBase = opts.cropName || "作物未指定";
  const cropWithVariety = opts.variety ? `${cropBase}（${opts.variety}）` : cropBase;
  const defs = opts.checks
    .map((k) => GROWTH_CHECK_MAP.get(k))
    .filter((d): d is GrowthCheckDef => Boolean(d));
  const hasUrgent = defs.some((d) => d.urgent);
  const onlyHarvest = defs.length > 0 && defs.every((d) => d.key === "harvestReady");
  const checkLabels = defs.map((d) => `${d.icon} ${d.label}`);
  const checkText = checkLabels.join("・");

  const prefix = hasUrgent
    ? "⚠️【生育アラート】"
    : (onlyHarvest ? "🧺【収穫可能】" : "🌱【生育チェック】");
  const editMark = opts.isEdit ? "（更新）" : "";
  const title = `${prefix}${fieldLabel}：${cropWithVariety}${editMark}`.slice(0, 80);

  const lines = [
    `・畑: ${fieldLabel}`,
    `・作物: ${cropWithVariety}`,
    `・チェック: ${checkText}`,
  ];
  if (opts.authorName) lines.push(`・記録者: ${opts.authorName}`);
  if (opts.notes) lines.push(`・メモ: ${opts.notes.slice(0, 200)}`);

  const memoShort = opts.notes ? ` ／ ${opts.notes.replace(/\s+/g, " ").slice(0, 48)}` : "";
  const pushBody = `${checkText}${opts.authorName ? `（${opts.authorName}）` : ""}${memoShort}`.slice(0, 140);

  const emailSubject = `【情熱MAP】${opts.orgName ? `${opts.orgName} ` : ""}${title}`;
  const emailText = [
    `${opts.orgName || "情熱MAP"} 生育記録チェック通知`,
    "",
    ...lines,
    "",
    "※通知設定は情熱MAPの「🔔 通知設定 ＞ 🌱 生育チェック」から変更できます。",
  ].join("\n");

  return {
    title,
    inAppBody: lines.join("\n"),
    pushBody,
    emailSubject,
    emailText,
  };
}

function extractMidWorks(
  rows: Array<{
    field_name?: string;
    work_name?: string;
    crop_name?: string;
    author_name?: string;
    work_date?: string;
    progress?: string;
    payload?: Record<string, unknown>;
  }>,
): MidWorkItem[] {
  const completedLatest = new Map<string, string>();
  const candidates: MidWorkItem[] = [];

  for (const r of rows) {
    const primaryField = String(r.field_name || "").split(",")[0].trim();
    const wName = String(r.work_name || "").trim();
    const cName = String(r.crop_name || "").trim();
    const wDate = normalizeYmd(r.work_date);
    if (!wName) continue;
    const key = `${primaryField}__${wName}__${cName}`;
    const prog = String(r.progress || "").trim();
    if (prog === "完了" && wDate) {
      const prev = completedLatest.get(key) || "";
      if (wDate > prev) completedLatest.set(key, wDate);
    } else if (prog === "途中" || prog === "作業中") {
      const p = r.payload && typeof r.payload === "object" ? r.payload : {};
      const d = p.data && typeof p.data === "object" ? (p.data as Record<string, unknown>) : {};
      candidates.push({
        key,
        workName: wName,
        fieldName: primaryField,
        cropName: cName,
        authorName: String(r.author_name || "").trim(),
        workDate: wDate,
        progress: prog,
        workedRidges: String(d.workedRidges || "").trim(),
        nextRidge: String(d.nextRidge || "").trim(),
      });
    }
  }

  const seen = new Set<string>();
  const out: MidWorkItem[] = [];
  for (const item of candidates) {
    const doneDate = completedLatest.get(item.key) || "";
    if (doneDate && (!item.workDate || doneDate >= item.workDate)) continue;
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    out.push(item);
  }
  return out;
}

function fmtSchedLine(item: ScheduleSummaryItem, showOwner = true): string {
  const parts: string[] = [];
  if (item.startTime) parts.push(item.startTime);
  const place = item.fieldName ? `${item.fieldName}：` : "";
  const crop = item.cropName
    ? ` (${item.cropName}${item.variety ? `/${item.variety}` : ""})`
    : "";
  parts.push(`${place}${item.workName}${crop}`);
  if (showOwner && item.ownerName) parts.push(`[${item.ownerName}]`);
  return `  - ${parts.join(" ")}`;
}

export async function evaluateDailyMorningBrief(opts: {
  admin: SupabaseClient;
  orgId: string;
  orgName: string;
  rule: DailyMorningBriefRule;
  todayYmd?: string;
}): Promise<DailyMorningEvaluation> {
  const { admin, orgId, orgName, rule } = opts;
  const todayYmd = opts.todayYmd || getJstParts().ymd;
  const dateLabel = formatDateJa(todayYmd);
  const since14Ymd = addDaysYmd(todayYmd, -14);
  const plus3Ymd = addDaysYmd(todayYmd, 3);

  const [dailyRes, workRes, outsourceRes, midRes] = await Promise.all([
    admin
      .from("work_schedules")
      .select("id, schedule_kind, field_name, crop_name, work_name, planned_date, due_date, start_time, owner_name, assigned_users, is_completed, payload")
      .eq("org_id", orgId)
      .eq("schedule_kind", "daily")
      .eq("planned_date", todayYmd)
      .order("start_time", { ascending: true })
      .limit(60),
    admin
      .from("work_schedules")
      .select("id, schedule_kind, field_name, crop_name, work_name, planned_date, due_date, start_time, owner_name, assigned_users, is_completed, payload")
      .eq("org_id", orgId)
      .eq("schedule_kind", "work")
      .eq("is_completed", false)
      .order("planned_date", { ascending: true })
      .limit(120),
    rule.condition.includeOutsource
      ? admin
        .from("work_schedules")
        .select("id, schedule_kind, field_name, crop_name, work_name, planned_date, due_date, start_time, owner_name, assigned_users, is_completed, payload")
        .eq("org_id", orgId)
        .eq("schedule_kind", "outsource")
        .eq("is_completed", false)
        .order("due_date", { ascending: true })
        .limit(40)
      : Promise.resolve({ data: [], error: null }),
    rule.condition.includeMidWork
      ? admin
        .from("field_records")
        .select("field_name, work_name, crop_name, author_name, work_date, progress, payload")
        .eq("org_id", orgId)
        .eq("record_type", "work")
        .gte("work_date", since14Ymd)
        .order("work_date", { ascending: false })
        .limit(200)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const mapSched = (
    r: Record<string, unknown>,
    kind: "daily" | "work" | "outsource",
  ): ScheduleSummaryItem => {
    const p = r.payload && typeof r.payload === "object" ? (r.payload as Record<string, unknown>) : {};
    const assigned = Array.isArray(r.assigned_users) ? r.assigned_users.map(String).filter(Boolean) : [];
    const owner = String(r.owner_name || p.person || p.userName || assigned.join("・") || "").trim();
    return {
      id: String(r.id || ""),
      workName: String(r.work_name || "作業").trim(),
      fieldName: String(r.field_name || "").trim(),
      cropName: String(r.crop_name || "").trim(),
      variety: String(p.chVariety || p.variety || "").trim(),
      ownerName: owner,
      plannedDate: normalizeYmd(r.planned_date),
      dueDate: normalizeYmd(r.due_date),
      startTime: String(r.start_time || "").trim(),
      kind,
    };
  };

  const todayDailyItems = ((dailyRes.data || []) as Array<Record<string, unknown>>)
    .filter((r) => !r.is_completed)
    .map((r) => mapSched(r, "daily"));

  const todayWorkItems: ScheduleSummaryItem[] = [];
  const overdueItems: ScheduleSummaryItem[] = [];
  for (const r of (workRes.data || []) as Array<Record<string, unknown>>) {
    const item = mapSched(r, "work");
    const isToday =
      item.plannedDate === todayYmd ||
      (item.plannedDate && item.plannedDate <= todayYmd && (!item.dueDate || item.dueDate >= todayYmd));
    const isOverdue = Boolean(item.dueDate && item.dueDate < todayYmd);
    if (isToday) {
      todayWorkItems.push(item);
    } else if (rule.condition.includeOverdue && isOverdue) {
      overdueItems.push(item);
    }
  }

  const outsourceItems = rule.condition.includeOutsource
    ? ((outsourceRes.data || []) as Array<Record<string, unknown>>)
      .map((r) => mapSched(r, "outsource"))
      .filter((item) => {
        if (item.plannedDate && item.plannedDate <= todayYmd) return true;
        if (item.dueDate && item.dueDate <= plus3Ymd) return true;
        return !item.plannedDate && !item.dueDate;
      })
    : [];

  const midWorkItems = rule.condition.includeMidWork
    ? extractMidWorks((midRes.data || []) as Array<Record<string, unknown>>)
    : [];

  const totalCount =
    todayDailyItems.length +
    todayWorkItems.length +
    overdueItems.length +
    outsourceItems.length +
    midWorkItems.length;
  const hasContent = totalCount > 0;

  const title = hasContent
    ? `🌅 ${dateLabel} の作業予定（今日 ${todayDailyItems.length + todayWorkItems.length}件${overdueItems.length ? `・期限超過 ${overdueItems.length}件` : ""}${midWorkItems.length ? `・継続 ${midWorkItems.length}件` : ""}）`
    : `🌅 ${dateLabel} の作業予定`;

  const lines: string[] = [];
  if (todayDailyItems.length > 0) {
    lines.push(`■ 本日の個人・日次予定 (${todayDailyItems.length}件)`);
    todayDailyItems.slice(0, 8).forEach((i) => lines.push(fmtSchedLine(i)));
    if (todayDailyItems.length > 8) lines.push(`  …ほか ${todayDailyItems.length - 8}件`);
  }
  if (todayWorkItems.length > 0) {
    if (lines.length) lines.push("");
    lines.push(`■ 本日の作業予定 (${todayWorkItems.length}件)`);
    todayWorkItems.slice(0, 8).forEach((i) => lines.push(fmtSchedLine(i)));
    if (todayWorkItems.length > 8) lines.push(`  …ほか ${todayWorkItems.length - 8}件`);
  }
  if (overdueItems.length > 0) {
    if (lines.length) lines.push("");
    lines.push(`■ 期限超過の未完了予定 (${overdueItems.length}件)`);
    overdueItems.slice(0, 6).forEach((i) => lines.push(fmtSchedLine(i)));
    if (overdueItems.length > 6) lines.push(`  …ほか ${overdueItems.length - 6}件`);
  }
  if (midWorkItems.length > 0) {
    if (lines.length) lines.push("");
    lines.push(`■ 進行中（途中）の作業 (${midWorkItems.length}件)`);
    midWorkItems.slice(0, 6).forEach((m) => {
      const next = m.nextRidge ? ` / 次:${m.nextRidge}` : "";
      lines.push(`  - ${m.fieldName ? `${m.fieldName}：` : ""}${m.workName}${m.cropName ? ` (${m.cropName})` : ""}${next}`);
    });
    if (midWorkItems.length > 6) lines.push(`  …ほか ${midWorkItems.length - 6}件`);
  }
  if (outsourceItems.length > 0) {
    if (lines.length) lines.push("");
    lines.push(`■ 依頼・期限間近の作業 (${outsourceItems.length}件)`);
    outsourceItems.slice(0, 5).forEach((i) => lines.push(fmtSchedLine(i)));
  }
  if (!lines.length) {
    lines.push("本日登録されている作業予定はありません。");
  }

  const pushParts: string[] = [];
  const headItems = [...todayDailyItems, ...todayWorkItems].slice(0, 3);
  if (headItems.length) {
    pushParts.push(
      headItems
        .map((i) => `${i.fieldName ? `${i.fieldName}:` : ""}${i.workName}`)
        .join("、"),
    );
  }
  if (overdueItems.length) pushParts.push(`期限超過${overdueItems.length}件`);
  if (midWorkItems.length) pushParts.push(`継続作業${midWorkItems.length}件`);
  const pushBody = pushParts.length
    ? pushParts.join(" ／ ").slice(0, 140)
    : "本日の作業予定はありません。";

  const emailSubject = `【情熱MAP】${orgName ? `${orgName} ` : ""}${title}`;
  const emailText = [
    `${orgName || "情熱MAP"} 朝の作業予定連絡（${dateLabel}）`,
    "",
    ...lines,
    "",
    "※設定は情熱MAPの「🔔 通知設定 ＞ 🌅 朝の予定連絡」から変更できます。",
  ].join("\n");

  const reasonText = hasContent
    ? `今日 ${todayDailyItems.length + todayWorkItems.length}件 / 期限超過 ${overdueItems.length}件 / 進行中 ${midWorkItems.length}件 / 依頼 ${outsourceItems.length}件`
    : "対象の作業予定は0件です";

  return {
    targetDate: todayYmd,
    dateLabel,
    todayDailyItems,
    todayWorkItems,
    overdueItems,
    outsourceItems,
    midWorkItems,
    totalCount,
    hasContent,
    reasonText,
    content: {
      title,
      inAppBody: lines.join("\n"),
      pushBody,
      emailSubject,
      emailText,
    },
  };
}

export async function evaluateDailyEveningSummary(opts: {
  admin: SupabaseClient;
  orgId: string;
  orgName: string;
  rule: DailyEveningSummaryRule;
  todayYmd?: string;
}): Promise<DailyEveningEvaluation> {
  const { admin, orgId, orgName, rule } = opts;
  const todayYmd = opts.todayYmd || getJstParts().ymd;
  const tomorrowYmd = addDaysYmd(todayYmd, 1);
  const since14Ymd = addDaysYmd(todayYmd, -14);
  const dateLabel = formatDateJa(todayYmd);
  const tomorrowLabel = formatDateJa(tomorrowYmd);

  const [todayRecRes, recentWorkRes, schedRes, todayGrowthRes] = await Promise.all([
    admin
      .from("field_records")
      .select("field_name, work_name, crop_name, author_name, work_date, progress, net_minutes, total_minutes, payload")
      .eq("org_id", orgId)
      .eq("record_type", "work")
      .eq("work_date", todayYmd)
      .order("recorded_at", { ascending: true })
      .limit(300),
    rule.condition.includeInProgress
      ? admin
        .from("field_records")
        .select("field_name, work_name, crop_name, author_name, work_date, progress, payload")
        .eq("org_id", orgId)
        .eq("record_type", "work")
        .gte("work_date", since14Ymd)
        .order("work_date", { ascending: false })
        .limit(250)
      : Promise.resolve({ data: [], error: null }),
    admin
      .from("work_schedules")
      .select("id, schedule_kind, field_name, crop_name, work_name, planned_date, due_date, completed_date, start_time, owner_name, assigned_users, is_completed, payload")
      .eq("org_id", orgId)
      .in("schedule_kind", ["work", "daily"])
      .limit(250),
    rule.condition.includeGrowthAlerts
      ? admin
        .from("field_records")
        .select("field_name, crop_name, author_name, work_date, payload")
        .eq("org_id", orgId)
        .eq("record_type", "growth")
        .eq("work_date", todayYmd)
        .order("recorded_at", { ascending: false })
        .limit(100)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const todayRecs = (todayRecRes.data || []) as Array<{
    field_name?: string;
    work_name?: string;
    crop_name?: string;
    author_name?: string;
    work_date?: string;
    progress?: string;
    net_minutes?: number | null;
    total_minutes?: number | null;
    payload?: Record<string, unknown>;
  }>;

  let totalMinutes = 0;
  const workerSet = new Set<string>();
  const workGroupMap = new Map<
    string,
    { workName: string; fieldName: string; cropName: string; count: number; minutes: number }
  >();
  const inProgressToday: MidWorkItem[] = [];

  for (const r of todayRecs) {
    const mins = Number(r.net_minutes ?? r.total_minutes ?? 0);
    if (Number.isFinite(mins) && mins > 0) totalMinutes += mins;
    const author = String(r.author_name || "").trim();
    if (author) workerSet.add(author);
    const wName = String(r.work_name || "作業").trim();
    const fName = String(r.field_name || "").split(",")[0].trim();
    const cName = String(r.crop_name || "").trim();
    const gKey = `${wName}__${fName}__${cName}`;
    const prev = workGroupMap.get(gKey) || { workName: wName, fieldName: fName, cropName: cName, count: 0, minutes: 0 };
    prev.count += 1;
    if (Number.isFinite(mins) && mins > 0) prev.minutes += mins;
    workGroupMap.set(gKey, prev);

    const prog = String(r.progress || "").trim();
    if (prog === "途中" || prog === "作業中") {
      const p = r.payload && typeof r.payload === "object" ? r.payload : {};
      const d = p.data && typeof p.data === "object" ? (p.data as Record<string, unknown>) : {};
      inProgressToday.push({
        key: `${fName}__${wName}__${cName}`,
        workName: wName,
        fieldName: fName,
        cropName: cName,
        authorName: author,
        workDate: todayYmd,
        progress: prog,
        workedRidges: String(d.workedRidges || "").trim(),
        nextRidge: String(d.nextRidge || "").trim(),
      });
    }
  }

  const completedWorkSummary = Array.from(workGroupMap.values())
    .sort((a, b) => b.minutes - a.minutes || b.count - a.count);

  const ongoingMidWorks = rule.condition.includeInProgress
    ? extractMidWorks((recentWorkRes.data || []) as Array<Record<string, unknown>>)
    : [];

  let completedSchedulesCount = 0;
  const remainingTodaySchedules: ScheduleSummaryItem[] = [];
  const tomorrowSchedules: ScheduleSummaryItem[] = [];
  for (const r of (schedRes.data || []) as Array<Record<string, unknown>>) {
    const isDone = Boolean(r.is_completed);
    const cDate = normalizeYmd(r.completed_date);
    const pDate = normalizeYmd(r.planned_date);
    const dDate = normalizeYmd(r.due_date);
    const p = r.payload && typeof r.payload === "object" ? (r.payload as Record<string, unknown>) : {};
    const assigned = Array.isArray(r.assigned_users) ? r.assigned_users.map(String).filter(Boolean) : [];
    const item: ScheduleSummaryItem = {
      id: String(r.id || ""),
      workName: String(r.work_name || "作業").trim(),
      fieldName: String(r.field_name || "").trim(),
      cropName: String(r.crop_name || "").trim(),
      variety: String(p.chVariety || p.variety || "").trim(),
      ownerName: String(r.owner_name || p.person || p.userName || assigned.join("・") || "").trim(),
      plannedDate: pDate,
      dueDate: dDate,
      startTime: String(r.start_time || "").trim(),
      kind: String(r.schedule_kind) === "daily" ? "daily" : "work",
    };
    if (isDone && cDate === todayYmd) {
      completedSchedulesCount++;
    } else if (!isDone) {
      if (pDate === todayYmd || (pDate && pDate <= todayYmd && dDate && dDate >= todayYmd)) {
        remainingTodaySchedules.push(item);
      }
      if (
        rule.condition.includeTomorrowPreview &&
        (pDate === tomorrowYmd || (pDate && pDate <= tomorrowYmd && dDate && dDate >= tomorrowYmd))
      ) {
        tomorrowSchedules.push(item);
      }
    }
  }

  const growthAlerts: TodayGrowthAlertItem[] = [];
  if (rule.condition.includeGrowthAlerts) {
    for (const r of (todayGrowthRes.data || []) as Array<{
      field_name?: string;
      crop_name?: string;
      author_name?: string;
      payload?: Record<string, unknown>;
    }>) {
      const p = r.payload && typeof r.payload === "object" ? r.payload : {};
      const d = p.data && typeof p.data === "object" ? (p.data as Record<string, unknown>) : p;
      const checks = extractGrowthCheckKeysFromData(d);
      if (!checks.length) continue;
      const defs = checks.map((k) => GROWTH_CHECK_MAP.get(k)).filter((x): x is GrowthCheckDef => Boolean(x));
      growthAlerts.push({
        fieldName: String(r.field_name || d.placeLabel || "圃場未指定").trim(),
        cropName: String(r.crop_name || d.crop || "").trim(),
        variety: String(d.variety || "").trim(),
        checks,
        checkLabels: defs.map((x) => `${x.icon}${x.label}`),
        authorName: String(r.author_name || "").trim(),
        notes: String(d.notes || "").trim(),
        hasUrgent: defs.some((x) => x.urgent),
      });
    }
  }

  const hasContent =
    todayRecs.length > 0 ||
    ongoingMidWorks.length > 0 ||
    growthAlerts.length > 0 ||
    remainingTodaySchedules.length > 0 ||
    tomorrowSchedules.length > 0;

  const title = `🌇 ${dateLabel} の作業まとめ（${todayRecs.length}件・${formatMinutesJa(totalMinutes)}${growthAlerts.length ? `・生育チェック${growthAlerts.length}件` : ""}）`;

  const lines: string[] = [];
  lines.push(
    `■ 本日の実績：作業 ${todayRecs.length}件 ／ 延べ ${formatMinutesJa(totalMinutes)} ／ 稼働 ${workerSet.size}名${completedSchedulesCount ? ` ／ 予定完了 ${completedSchedulesCount}件` : ""}`,
  );
  if (completedWorkSummary.length > 0) {
    completedWorkSummary.slice(0, 8).forEach((g) => {
      const place = g.fieldName ? `${g.fieldName}：` : "";
      const crop = g.cropName ? ` (${g.cropName})` : "";
      const timeStr = g.minutes > 0 ? ` ${formatMinutesJa(g.minutes)}` : "";
      const cntStr = g.count > 1 ? ` ×${g.count}` : "";
      lines.push(`  - ${place}${g.workName}${crop}${cntStr}${timeStr}`);
    });
    if (completedWorkSummary.length > 8) {
      lines.push(`  …ほか ${completedWorkSummary.length - 8}項目`);
    }
  } else {
    lines.push("  - 本日の作業記録はまだありません。");
  }

  if (remainingTodaySchedules.length > 0) {
    lines.push("");
    lines.push(`■ 本日未完了の予定 (${remainingTodaySchedules.length}件)`);
    remainingTodaySchedules.slice(0, 5).forEach((i) => lines.push(fmtSchedLine(i)));
    if (remainingTodaySchedules.length > 5) {
      lines.push(`  …ほか ${remainingTodaySchedules.length - 5}件`);
    }
  }

  if (rule.condition.includeInProgress && ongoingMidWorks.length > 0) {
    lines.push("");
    lines.push(`■ 進行中（途中）の作業 (${ongoingMidWorks.length}件)`);
    ongoingMidWorks.slice(0, 6).forEach((m) => {
      const next = m.nextRidge ? ` / 次:${m.nextRidge}` : "";
      lines.push(`  - ${m.fieldName ? `${m.fieldName}：` : ""}${m.workName}${m.cropName ? ` (${m.cropName})` : ""}${next}`);
    });
    if (ongoingMidWorks.length > 6) lines.push(`  …ほか ${ongoingMidWorks.length - 6}件`);
  }

  if (rule.condition.includeGrowthAlerts && growthAlerts.length > 0) {
    lines.push("");
    lines.push(`■ 本日の生育チェック報告 (${growthAlerts.length}件)`);
    growthAlerts.slice(0, 6).forEach((g) => {
      const crop = g.cropName ? `${g.cropName}${g.variety ? `（${g.variety}）` : ""}` : "";
      lines.push(`  - ${g.fieldName}${crop ? `／${crop}` : ""}：${g.checkLabels.join("・")}`);
    });
    if (growthAlerts.length > 6) lines.push(`  …ほか ${growthAlerts.length - 6}件`);
  }

  if (rule.condition.includeTomorrowPreview && tomorrowSchedules.length > 0) {
    lines.push("");
    lines.push(`■ 明日 ${tomorrowLabel} の予定 (${tomorrowSchedules.length}件)`);
    tomorrowSchedules.slice(0, 5).forEach((i) => lines.push(fmtSchedLine(i)));
    if (tomorrowSchedules.length > 5) lines.push(`  …ほか ${tomorrowSchedules.length - 5}件`);
  }

  const pushParts = [`作業${todayRecs.length}件（${formatMinutesJa(totalMinutes)}）`];
  if (ongoingMidWorks.length) pushParts.push(`進行中${ongoingMidWorks.length}件`);
  if (growthAlerts.length) pushParts.push(`生育チェック${growthAlerts.length}件`);
  if (tomorrowSchedules.length) pushParts.push(`明日予定${tomorrowSchedules.length}件`);
  const pushBody = pushParts.join(" ／ ").slice(0, 140);

  const emailSubject = `【情熱MAP】${orgName ? `${orgName} ` : ""}${title}`;
  const emailText = [
    `${orgName || "情熱MAP"} 夕方の作業まとめ・進捗報告（${dateLabel}）`,
    "",
    ...lines,
    "",
    "※設定は情熱MAPの「🔔 通知設定 ＞ 🌇 夕方のまとめ」から変更できます。",
  ].join("\n");

  const reasonText = `作業 ${todayRecs.length}件（${formatMinutesJa(totalMinutes)}）/ 進行中 ${ongoingMidWorks.length}件 / 生育チェック ${growthAlerts.length}件 / 明日予定 ${tomorrowSchedules.length}件`;

  return {
    targetDate: todayYmd,
    tomorrowDate: tomorrowYmd,
    dateLabel,
    tomorrowLabel,
    workRecordCount: todayRecs.length,
    totalMinutes,
    workerNames: Array.from(workerSet),
    completedWorkSummary,
    inProgressToday,
    ongoingMidWorks,
    completedSchedulesCount,
    remainingTodaySchedules,
    tomorrowSchedules,
    growthAlerts,
    hasContent,
    reasonText,
    content: {
      title,
      inAppBody: lines.join("\n"),
      pushBody,
      emailSubject,
      emailText,
    },
  };
}
