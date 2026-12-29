/**
 * attendance-missing.ts:
 *   - 出勤日の未出勤アラート (attendance_missing)
 *
 * 既存の出勤カレンダー・確定シフト (shift_plan_YYYY-MM)・農園定休/特別休業 (shift_config)・
 * 個人定休/休出例外 (org_members.weekly_off_days / work_day_exceptions)・
 * 休暇記録 (attendance_records.record_kind='leave')・
 * 出勤打刻 (attendance_records.record_kind='clock') を統合判定する。
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { CommonChannels, CommonRecipients } from "./daily-summary.ts";

export const ATTENDANCE_MISSING_RULE_KEY = "attendance_missing";

export interface AttendanceMissingCondition {
  notifySelf: boolean;
  notifyManagers: boolean;
  respectShiftExclude: boolean;
  excludeMemberIds: string[];
}

export interface AttendanceMissingRule {
  key: "attendance_missing";
  name: string;
  description: string;
  enabled: boolean;
  condition: AttendanceMissingCondition;
  schedule: {
    times: string[];
    daysOfWeek: number[];
  };
  channels: CommonChannels;
  recipients: CommonRecipients;
}

export interface MissingAttendanceMember {
  id: string;
  loginId: string;
  displayName: string;
  role: string;
  email: string | null;
  department: string;
  shiftLabel: string;
  source: "shift" | "exception" | "calendar";
}

export interface AttendanceMissingEvaluation {
  targetDate: string;
  dateLabel: string;
  scheduledCount: number;
  clockedInCount: number;
  missingMembers: MissingAttendanceMember[];
  offCount: number;
  usedPublishedShift: boolean;
  matched: boolean;
  reasonText: string;
}

export interface AttendanceMissingContent {
  title: string;
  inAppBody: string;
  pushBody: string;
  emailSubject: string;
  emailText: string;
}

interface RawMemberRow {
  id: string;
  login_id: string;
  display_name: string;
  role: string;
  email: string | null;
  department: string | null;
  location: string | null;
  weekly_off_days: unknown;
  work_day_exceptions: unknown;
}

interface RawAttendanceRow {
  record_kind: string;
  member_id: string | null;
  user_name: string;
  work_date: string;
  event_type: string;
  start_time: string | null;
  payload: Record<string, unknown> | null;
  created_at: string;
}

interface SpecialHolidayItem {
  startDate?: string;
  endDate?: string;
  repeatYearly?: boolean;
  mode?: string;
}

interface ShiftConfigData {
  farmWeeklyOffDays?: unknown;
  specialHolidays?: unknown;
  defaultWorkStart?: string;
  defaultWorkEnd?: string;
  staffRules?: Record<string, {
    includeInShift?: boolean;
    excludeFromShift?: boolean;
    workStart?: string | null;
    workEnd?: string | null;
  }>;
}

interface ShiftPlanCell {
  code?: string;
}

interface ShiftPlanData {
  status?: string;
  assignments?: Record<string, Record<string, ShiftPlanCell>>;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function getJstParts(nowMs = Date.now()) {
  const d = new Date(nowMs + 9 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
  const dow = d.getUTCDay();
  return {
    ymd: `${y}-${pad2(m)}-${pad2(day)}`,
    ym: `${y}-${pad2(m)}`,
    dow,
    dateLabel: `${m}/${day} (${weekdays[dow] || ""})`,
  };
}

function normUserName(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\s　]+/g, "")
    .toLowerCase();
}

function normalizeYmd(raw: unknown): string {
  const m = String(raw ?? "").trim().replace(/\//g, "-").match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return "";
  return `${m[1]}-${pad2(Number(m[2]))}-${pad2(Number(m[3]))}`;
}

function toWeekdaySet(raw: unknown): Set<number> {
  const out = new Set<number>();
  if (!Array.isArray(raw)) return out;
  for (const x of raw) {
    const n = Number(x);
    if (Number.isInteger(n) && n >= 0 && n <= 6) out.add(n);
  }
  return out;
}

function isSpecialHolidayAllOff(dateYmd: string, rawHolidays: unknown): boolean {
  if (!Array.isArray(rawHolidays) || !dateYmd) return false;
  const targetMd = dateYmd.slice(5, 10);
  for (const item of rawHolidays as SpecialHolidayItem[]) {
    if (!item || typeof item !== "object") continue;
    const mode = item.mode === "duty_only" ? "duty_only" : "all_off";
    if (mode !== "all_off") continue;
    const startDate = normalizeYmd(item.startDate);
    const endDate = normalizeYmd(item.endDate || item.startDate);
    if (!startDate || !endDate) continue;
    if (item.repeatYearly) {
      const startMd = startDate.slice(5, 10);
      const endMd = endDate.slice(5, 10);
      if (startMd <= endMd) {
        if (targetMd >= startMd && targetMd <= endMd) return true;
      } else {
        // 年跨ぎ（例: 12-30 〜 01-03）
        if (targetMd >= startMd || targetMd <= endMd) return true;
      }
    } else {
      const s = startDate <= endDate ? startDate : endDate;
      const e = startDate <= endDate ? endDate : startDate;
      if (dateYmd >= s && dateYmd <= e) return true;
    }
  }
  return false;
}

function matchesMemberRecord(row: RawAttendanceRow, m: RawMemberRow): boolean {
  if (row.member_id && row.member_id === m.id) return true;
  const p = row.payload && typeof row.payload === "object" ? row.payload : null;
  if (p && typeof p.userId === "string" && p.userId.trim() && p.userId.trim() === m.login_id) {
    return true;
  }
  const rName = normUserName(row.user_name);
  const mName = normUserName(m.display_name);
  return Boolean(rName && mName && rName === mName);
}

function isClockInEvent(eventType: string): boolean {
  const t = String(eventType || "").trim();
  return t === "出勤" || t === "アプリ起動";
}

function isClockOutEvent(eventType: string): boolean {
  const t = String(eventType || "").trim();
  return t === "退勤" || t.startsWith("退勤(") || t.startsWith("退勤（");
}

export function buildDefaultAttendanceMissingRule(): AttendanceMissingRule {
  return {
    key: ATTENDANCE_MISSING_RULE_KEY,
    name: "出勤日の未出勤アラート",
    description: "今日が出勤日なのに出勤打刻されていないスタッフがいるとき、本人と管理者へ通知します",
    enabled: true,
    condition: {
      notifySelf: true,
      notifyManagers: true,
      respectShiftExclude: true,
      excludeMemberIds: [],
    },
    schedule: {
      times: ["08:30"],
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    },
    channels: {
      inApp: true,
      email: false,
      webPush: true,
      line: false,
      webhook: false,
    },
    recipients: {
      mode: "admins",
      memberIds: [],
      extraEmails: [],
    },
  };
}

export function normalizeAttendanceMissingRule(
  raw: unknown,
  normalizeRecipientsAndChannels: (
    r: Record<string, unknown>,
    fallback: { channels: CommonChannels; recipients: CommonRecipients },
  ) => { channels: CommonChannels; recipients: CommonRecipients },
  normalizeHHMM: (raw: unknown, fallback?: string) => string,
  normalizeDaysOfWeek: (raw: unknown, fallback: number[]) => number[],
  oneLine: (raw: unknown, maxLen: number) => string,
): AttendanceMissingRule {
  const fb = buildDefaultAttendanceMissingRule();
  if (!raw || typeof raw !== "object") return fb;
  const r = raw as Record<string, unknown>;
  const condRaw = r.condition && typeof r.condition === "object" ? (r.condition as Record<string, unknown>) : {};
  const schedRaw = r.schedule && typeof r.schedule === "object" ? (r.schedule as Record<string, unknown>) : {};

  const excludeMemberIds = Array.isArray(condRaw.excludeMemberIds)
    ? Array.from(
      new Set(
        condRaw.excludeMemberIds
          .map((x) => String(x || "").trim())
          .filter(Boolean),
      ),
    ).slice(0, 100)
    : [];

  const rawTimes = Array.isArray(schedRaw.times) ? schedRaw.times : fb.schedule.times;
  const times = Array.from(
    new Set(
      rawTimes
        .map((t) => normalizeHHMM(t, ""))
        .filter((t): t is string => Boolean(t)),
    ),
  )
    .sort()
    .slice(0, 6);

  const common = normalizeRecipientsAndChannels(r, fb);

  return {
    key: ATTENDANCE_MISSING_RULE_KEY,
    name: oneLine(r.name, 60) || fb.name,
    description: oneLine(r.description, 160) || fb.description,
    enabled: typeof r.enabled === "boolean" ? r.enabled : fb.enabled,
    condition: {
      notifySelf: typeof condRaw.notifySelf === "boolean" ? condRaw.notifySelf : fb.condition.notifySelf,
      notifyManagers: typeof condRaw.notifyManagers === "boolean" ? condRaw.notifyManagers : fb.condition.notifyManagers,
      respectShiftExclude: typeof condRaw.respectShiftExclude === "boolean"
        ? condRaw.respectShiftExclude
        : fb.condition.respectShiftExclude,
      excludeMemberIds,
    },
    schedule: {
      times: times.length > 0 ? times : fb.schedule.times.slice(),
      daysOfWeek: normalizeDaysOfWeek(schedRaw.daysOfWeek, fb.schedule.daysOfWeek),
    },
    channels: common.channels,
    recipients: common.recipients,
  };
}

export async function evaluateAttendanceMissing(opts: {
  admin: SupabaseClient;
  orgId: string;
  orgName: string;
  rule: AttendanceMissingRule;
  nowMs?: number;
}): Promise<AttendanceMissingEvaluation> {
  const { admin, orgId, rule, nowMs = Date.now() } = opts;
  const jst = getJstParts(nowMs);
  const shiftPlanKey = `shift_plan_${jst.ym}`;

  const [membersRes, settingsRes, attRes] = await Promise.all([
    admin
      .from("org_members")
      .select("id, login_id, display_name, role, email, department, location, weekly_off_days, work_day_exceptions")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("display_name", { ascending: true }),
    admin
      .from("org_settings")
      .select("setting_key, value")
      .eq("org_id", orgId)
      .in("setting_key", ["shift_config", shiftPlanKey]),
    admin
      .from("attendance_records")
      .select("record_kind, member_id, user_name, work_date, event_type, start_time, payload, created_at")
      .eq("org_id", orgId)
      .eq("work_date", jst.ymd)
      .in("record_kind", ["clock", "leave"])
      .order("created_at", { ascending: true }),
  ]);

  if (membersRes.error) throw new Error(membersRes.error.message);
  if (settingsRes.error) throw new Error(settingsRes.error.message);
  if (attRes.error) throw new Error(attRes.error.message);

  const members = (membersRes.data || []) as RawMemberRow[];
  const attRows = (attRes.data || []) as RawAttendanceRow[];
  const clockRows = attRows.filter((r) => r.record_kind === "clock");
  const leaveRows = attRows.filter((r) => r.record_kind === "leave");

  let shiftConfig: ShiftConfigData | null = null;
  let shiftPlan: ShiftPlanData | null = null;
  for (const row of (settingsRes.data || []) as Array<{ setting_key: string; value: unknown }>) {
    if (row.setting_key === "shift_config" && row.value && typeof row.value === "object") {
      shiftConfig = row.value as ShiftConfigData;
    } else if (row.setting_key === shiftPlanKey && row.value && typeof row.value === "object") {
      shiftPlan = row.value as ShiftPlanData;
    }
  }

  const publishedShift = shiftPlan && shiftPlan.status === "published" && shiftPlan.assignments
    ? shiftPlan
    : null;
  const farmWeeklyOff = toWeekdaySet(shiftConfig?.farmWeeklyOffDays);
  const excludeSet = new Set<string>(rule.condition.excludeMemberIds || []);
  const staffRules = shiftConfig?.staffRules && typeof shiftConfig.staffRules === "object"
    ? shiftConfig.staffRules
    : {};

  let scheduledCount = 0;
  let clockedInCount = 0;
  let offCount = 0;
  let usedPublishedShift = false;
  const missingMembers: MissingAttendanceMember[] = [];

  for (const m of members) {
    // 開発者アカウントは監視対象外
    if (String(m.role || "").toLowerCase() === "developer") continue;
    if (excludeSet.has(m.id)) continue;
    if (
      rule.condition.respectShiftExclude &&
      (staffRules[m.login_id]?.includeInShift === false || staffRules[m.login_id]?.excludeFromShift === true)
    ) {
      continue;
    }

    // 1. 確定シフト → 2. 休暇記録 → 3. 休出例外 → 4. 特別休業(全員休み) → 5. 農園定休 → 6. 個人定休 → 7. 出勤予定
    let isWorkDay = false;
    let shiftLabel = "出勤予定";
    let source: "shift" | "exception" | "calendar" = "calendar";

    const shiftCell = publishedShift?.assignments?.[m.login_id]?.[jst.ymd];
    if (shiftCell && typeof shiftCell.code === "string" && shiftCell.code.trim()) {
      usedPublishedShift = true;
      const code = shiftCell.code.trim();
      if (code === "work" || code === "duty") {
        isWorkDay = true;
        shiftLabel = code === "duty" ? "当番" : "出勤";
        source = "shift";
      } else {
        offCount++;
        continue;
      }
    } else if (leaveRows.some((lr) => matchesMemberRecord(lr, m))) {
      offCount++;
      continue;
    } else if (
      Array.isArray(m.work_day_exceptions) &&
      m.work_day_exceptions.some((d) => normalizeYmd(d) === jst.ymd)
    ) {
      isWorkDay = true;
      shiftLabel = "休日出勤";
      source = "exception";
    } else if (isSpecialHolidayAllOff(jst.ymd, shiftConfig?.specialHolidays)) {
      offCount++;
      continue;
    } else if (farmWeeklyOff.has(jst.dow)) {
      offCount++;
      continue;
    } else if (toWeekdaySet(m.weekly_off_days).has(jst.dow)) {
      offCount++;
      continue;
    } else {
      isWorkDay = true;
      shiftLabel = "出勤予定";
      source = "calendar";
    }

    if (!isWorkDay) {
      offCount++;
      continue;
    }
    scheduledCount++;

    // 出勤打刻状態の確認（start_time -> created_at 昇順）
    const myClocks = clockRows
      .filter((cr) => matchesMemberRecord(cr, m))
      .sort((a, b) => {
        const ta = String(a.start_time || "");
        const tb = String(b.start_time || "");
        if (ta !== tb) return ta < tb ? -1 : 1;
        return String(a.created_at || "").localeCompare(String(b.created_at || ""));
      });

    let activeClockIns = 0;
    let hasClockOut = false;
    for (const ev of myClocks) {
      const et = String(ev.event_type || "").trim();
      if (isClockInEvent(et)) {
        activeClockIns++;
      } else if (et === "出勤取消") {
        activeClockIns = Math.max(0, activeClockIns - 1);
      } else if (isClockOutEvent(et)) {
        hasClockOut = true;
      }
    }

    if (activeClockIns > 0 || hasClockOut) {
      clockedInCount++;
    } else {
      missingMembers.push({
        id: m.id,
        loginId: m.login_id,
        displayName: m.display_name,
        role: m.role,
        email: m.email || null,
        department: m.department || "",
        shiftLabel,
        source,
      });
    }
  }

  const matched = missingMembers.length > 0;
  const previewNames = missingMembers.slice(0, 5).map((m) => m.displayName).join("・");
  const suffix = missingMembers.length > 5 ? ` ほか${missingMembers.length - 5}名` : "";
  const reasonText = scheduledCount === 0
    ? `本日（${jst.dateLabel}）は出勤予定のスタッフがいません（休み ${offCount}名）`
    : (matched
      ? `出勤予定 ${scheduledCount}名中 ${missingMembers.length}名が未出勤（${previewNames}${suffix}）`
      : `出勤予定 ${scheduledCount}名全員が出勤済みです`);

  return {
    targetDate: jst.ymd,
    dateLabel: jst.dateLabel,
    scheduledCount,
    clockedInCount,
    missingMembers,
    offCount,
    usedPublishedShift,
    matched,
    reasonText,
  };
}

export function composeAttendanceMissingSelfContent(
  orgName: string,
  member: MissingAttendanceMember,
  dateLabel: string,
): AttendanceMissingContent {
  const title = `⏰【未出勤確認】${member.displayName}さん、まだ出勤されていません`;
  const pushBody = `本日（${dateLabel}・${member.shiftLabel}）の出勤打刻が確認できていません。出勤忘れの場合はアプリから出勤を押してください。`;
  const inAppBody = [
    pushBody,
    `・対象日: ${dateLabel}（${member.shiftLabel}）`,
    "・お休みやシフト変更の場合は、出勤カレンダー／管理者へご確認ください。",
  ].join("\n");
  const emailSubject = `【情熱MAP】${orgName ? `${orgName} ` : ""}${title}`;
  const emailText = [
    `${orgName || "情熱MAP"} 未出勤確認`,
    "",
    `${member.displayName} さん`,
    inAppBody,
    "",
    "※設定は情熱MAPの「🔔 通知設定」から変更できます。",
  ].join("\n");
  return { title, inAppBody, pushBody, emailSubject, emailText };
}


export function composeAttendanceMissingManagerContent(
  orgName: string,
  evaluation: AttendanceMissingEvaluation,
): AttendanceMissingContent {
  const count = evaluation.missingMembers.length;
  const title = `⏰【未出勤アラート】本日未出勤 ${count}名（${evaluation.dateLabel}）`;
  const namesShort = evaluation.missingMembers.slice(0, 6).map((m) => m.displayName).join("・");
  const namesMore = count > 6 ? ` ほか${count - 6}名` : "";
  const pushBody = `未出勤: ${namesShort}${namesMore}（出勤予定 ${evaluation.scheduledCount}名中 ${evaluation.clockedInCount}名出勤済）`;

  const lines = [
    `本日（${evaluation.dateLabel}）の出勤予定 ${evaluation.scheduledCount}名のうち、${count}名の出勤打刻が確認できていません。`,
    `（出勤済: ${evaluation.clockedInCount}名 ／ 休み: ${evaluation.offCount}名${evaluation.usedPublishedShift ? " ／ 確定シフト参照" : " ／ 出勤カレンダー参照"}）`,
    "",
    "・未出勤スタッフ:",
  ];
  for (const m of evaluation.missingMembers.slice(0, 30)) {
    const meta = [m.shiftLabel, m.department].filter(Boolean).join("・");
    lines.push(`  - ${m.displayName}${meta ? `（${meta}）` : ""}`);
  }
  if (count > 30) {
    lines.push(`  - ほか ${count - 30}名`);
  }
  const inAppBody = lines.join("\n");
  const emailSubject = `【情熱MAP】${orgName ? `${orgName} ` : ""}${title}`;
  const emailText = [
    `${orgName || "情熱MAP"} 未出勤アラート`,
    "",
    inAppBody,
    "",
    "※送信条件・通知先・時刻は情熱MAPの「🔔 通知設定」から変更できます。",
  ].join("\n");

  return { title, inAppBody, pushBody, emailSubject, emailText };
}

// ============================================================================
// 退勤時刻の未退勤アラート (clock_out_missing)
// ============================================================================
export const CLOCK_OUT_MISSING_RULE_KEY = "clock_out_missing";

export interface ClockOutMissingCondition {
  useShiftWorkEnd: boolean;
  graceMinutes: number;
  notifySelf: boolean;
  notifyManagers: boolean;
  respectShiftExclude: boolean;
  excludeMemberIds: string[];
}

export interface ClockOutMissingRule {
  key: "clock_out_missing";
  name: string;
  description: string;
  enabled: boolean;
  condition: ClockOutMissingCondition;
  schedule: {
    times: string[];
    daysOfWeek: number[];
  };
  channels: CommonChannels;
  recipients: CommonRecipients;
}

export interface OpenClockInMember {
  id: string;
  loginId: string;
  displayName: string;
  role: string;
  email: string | null;
  department: string;
  clockInTime: string;
  workEnd: string;
  fireHHMM: string;
  fireTotalMin: number;
  isPastWorkEnd: boolean;
}

export interface ClockOutMissingEvaluation {
  targetDate: string;
  dateLabel: string;
  nowTotalMin: number;
  defaultWorkEnd: string;
  clockedInCount: number;
  clockedOutCount: number;
  openMembers: OpenClockInMember[];
  pastEndMembers: OpenClockInMember[];
  matched: boolean;
  reasonText: string;
}

function normalizeHmOrFallback(raw: unknown, fallback: string): string {
  const m = String(raw ?? "").trim().match(/^(\d{1,2}):(\d{1,2})$/);
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || h < 0 || h > 23 || !Number.isInteger(min) || min < 0 || min > 59) {
    return fallback;
  }
  return `${pad2(h)}:${pad2(min)}`;
}

function hhmmToMinutes(hhmm: string): number {
  const parts = normalizeHmOrFallback(hhmm, "17:00").split(":");
  return Number(parts[0]) * 60 + Number(parts[1]);
}

function minutesToHHMM(totalMin: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(totalMin)));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

export function buildDefaultClockOutMissingRule(): ClockOutMissingRule {
  return {
    key: CLOCK_OUT_MISSING_RULE_KEY,
    name: "退勤時刻の未退勤アラート",
    description: "出勤打刻済みで退勤時刻になっても退勤されていないスタッフがいるとき、本人と管理者へ通知します",
    enabled: true,
    condition: {
      useShiftWorkEnd: true,
      graceMinutes: 0,
      notifySelf: true,
      notifyManagers: true,
      respectShiftExclude: true,
      excludeMemberIds: [],
    },
    schedule: {
      times: [],
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    },
    channels: {
      inApp: true,
      email: false,
      webPush: true,
      line: false,
      webhook: false,
    },
    recipients: {
      mode: "admins",
      memberIds: [],
      extraEmails: [],
    },
  };
}

export function normalizeClockOutMissingRule(
  raw: unknown,
  normalizeRecipientsAndChannels: (
    r: Record<string, unknown>,
    fallback: { channels: CommonChannels; recipients: CommonRecipients },
  ) => { channels: CommonChannels; recipients: CommonRecipients },
  normalizeHHMM: (raw: unknown, fallback?: string) => string,
  normalizeDaysOfWeek: (raw: unknown, fallback: number[]) => number[],
  oneLine: (raw: unknown, maxLen: number) => string,
): ClockOutMissingRule {
  const fb = buildDefaultClockOutMissingRule();
  if (!raw || typeof raw !== "object") return fb;
  const r = raw as Record<string, unknown>;
  const condRaw = r.condition && typeof r.condition === "object" ? (r.condition as Record<string, unknown>) : {};
  const schedRaw = r.schedule && typeof r.schedule === "object" ? (r.schedule as Record<string, unknown>) : {};

  const useShiftWorkEnd = typeof condRaw.useShiftWorkEnd === "boolean"
    ? condRaw.useShiftWorkEnd
    : fb.condition.useShiftWorkEnd;
  const rawGrace = Number(condRaw.graceMinutes);
  const graceMinutes = Number.isFinite(rawGrace)
    ? Math.max(0, Math.min(180, Math.round(rawGrace)))
    : fb.condition.graceMinutes;

  const excludeMemberIds = Array.isArray(condRaw.excludeMemberIds)
    ? Array.from(
      new Set(
        condRaw.excludeMemberIds
          .map((x) => String(x || "").trim())
          .filter(Boolean),
      ),
    ).slice(0, 100)
    : [];

  const rawTimes = Array.isArray(schedRaw.times) ? schedRaw.times : fb.schedule.times;
  const times = Array.from(
    new Set(
      rawTimes
        .map((t) => normalizeHHMM(t, ""))
        .filter((t): t is string => Boolean(t)),
    ),
  )
    .sort()
    .slice(0, 6);

  const common = normalizeRecipientsAndChannels(r, fb);

  return {
    key: CLOCK_OUT_MISSING_RULE_KEY,
    name: oneLine(r.name, 60) || fb.name,
    description: oneLine(r.description, 160) || fb.description,
    enabled: typeof r.enabled === "boolean" ? r.enabled : fb.enabled,
    condition: {
      useShiftWorkEnd,
      graceMinutes,
      notifySelf: typeof condRaw.notifySelf === "boolean" ? condRaw.notifySelf : fb.condition.notifySelf,
      notifyManagers: typeof condRaw.notifyManagers === "boolean" ? condRaw.notifyManagers : fb.condition.notifyManagers,
      respectShiftExclude: typeof condRaw.respectShiftExclude === "boolean"
        ? condRaw.respectShiftExclude
        : fb.condition.respectShiftExclude,
      excludeMemberIds,
    },
    schedule: {
      times: (!useShiftWorkEnd && times.length === 0) ? ["17:30"] : times,
      daysOfWeek: normalizeDaysOfWeek(schedRaw.daysOfWeek, fb.schedule.daysOfWeek),
    },
    channels: common.channels,
    recipients: common.recipients,
  };
}

export async function evaluateClockOutMissing(opts: {
  admin: SupabaseClient;
  orgId: string;
  orgName: string;
  rule: ClockOutMissingRule;
  nowMs?: number;
}): Promise<ClockOutMissingEvaluation> {
  const { admin, orgId, rule, nowMs = Date.now() } = opts;
  const jstDate = new Date(nowMs + 9 * 3600 * 1000);
  const jst = getJstParts(nowMs);
  const nowTotalMin = jstDate.getUTCHours() * 60 + jstDate.getUTCMinutes();

  const [membersRes, settingsRes, attRes] = await Promise.all([
    admin
      .from("org_members")
      .select("id, login_id, display_name, role, email, department, location, weekly_off_days, work_day_exceptions")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("display_name", { ascending: true }),
    admin
      .from("org_settings")
      .select("setting_key, value")
      .eq("org_id", orgId)
      .eq("setting_key", "shift_config")
      .limit(1),
    admin
      .from("attendance_records")
      .select("record_kind, member_id, user_name, work_date, event_type, start_time, payload, created_at")
      .eq("org_id", orgId)
      .eq("work_date", jst.ymd)
      .eq("record_kind", "clock")
      .order("created_at", { ascending: true }),
  ]);

  if (membersRes.error) throw new Error(membersRes.error.message);
  if (settingsRes.error) throw new Error(settingsRes.error.message);
  if (attRes.error) throw new Error(attRes.error.message);

  const members = (membersRes.data || []) as RawMemberRow[];
  const clockRows = (attRes.data || []) as RawAttendanceRow[];
  const shiftConfigRaw = settingsRes.data?.[0]?.value;
  const shiftConfig: ShiftConfigData | null = shiftConfigRaw && typeof shiftConfigRaw === "object"
    ? (shiftConfigRaw as ShiftConfigData)
    : null;
  const defaultWorkEnd = normalizeHmOrFallback(shiftConfig?.defaultWorkEnd, "17:00");
  const staffRules = shiftConfig?.staffRules && typeof shiftConfig.staffRules === "object"
    ? shiftConfig.staffRules
    : {};
  const excludeSet = new Set<string>(rule.condition.excludeMemberIds || []);

  let clockedInCount = 0;
  let clockedOutCount = 0;
  const openMembers: OpenClockInMember[] = [];

  for (const m of members) {
    if (String(m.role || "").toLowerCase() === "developer") continue;
    if (excludeSet.has(m.id)) continue;
    if (
      rule.condition.respectShiftExclude &&
      (staffRules[m.login_id]?.includeInShift === false || staffRules[m.login_id]?.excludeFromShift === true)
    ) {
      continue;
    }

    const myClocks = clockRows
      .filter((cr) => matchesMemberRecord(cr, m))
      .sort((a, b) => {
        const ta = String(a.start_time || "");
        const tb = String(b.start_time || "");
        if (ta !== tb) return ta < tb ? -1 : 1;
        return String(a.created_at || "").localeCompare(String(b.created_at || ""));
      });

    let openIn: RawAttendanceRow | null = null;
    let lastClosed: { openIn: RawAttendanceRow | null; out: RawAttendanceRow } | null = null;
    let everClockedIn = false;

    for (const ev of myClocks) {
      const et = String(ev.event_type || "").trim();
      if (isClockInEvent(et)) {
        openIn = ev;
        lastClosed = null;
        everClockedIn = true;
      } else if (isClockOutEvent(et)) {
        lastClosed = { openIn, out: ev };
        openIn = null;
      } else if (et === "退勤取消") {
        if (lastClosed && lastClosed.openIn) {
          openIn = lastClosed.openIn;
          lastClosed = null;
        }
      } else if (et === "出勤取消") {
        openIn = null;
        lastClosed = null;
      }
    }

    if (everClockedIn || lastClosed !== null) {
      clockedInCount++;
    }

    if (openIn !== null) {
      const workEnd = normalizeHmOrFallback(staffRules[m.login_id]?.workEnd, defaultWorkEnd);
      const fireTotalMin = Math.min(1439, hhmmToMinutes(workEnd) + rule.condition.graceMinutes);
      const fireHHMM = minutesToHHMM(fireTotalMin);
      openMembers.push({
        id: m.id,
        loginId: m.login_id,
        displayName: m.display_name,
        role: m.role,
        email: m.email || null,
        department: m.department || "",
        clockInTime: normalizeHmOrFallback(openIn.start_time, ""),
        workEnd,
        fireHHMM,
        fireTotalMin,
        isPastWorkEnd: nowTotalMin >= fireTotalMin,
      });
    } else if (lastClosed !== null) {
      clockedOutCount++;
    }
  }

  const pastEndMembers = openMembers.filter((m) => m.isPastWorkEnd);
  const matched = openMembers.length > 0;
  const previewNames = openMembers.slice(0, 5).map((m) => m.displayName).join("・");
  const suffix = openMembers.length > 5 ? ` ほか${openMembers.length - 5}名` : "";
  const reasonText = clockedInCount === 0
    ? `本日（${jst.dateLabel}）は出勤打刻されたスタッフがいません`
    : (matched
      ? `出勤 ${clockedInCount}名中 ${openMembers.length}名が未退勤（うち退勤時刻経過 ${pastEndMembers.length}名：${previewNames}${suffix}）`
      : `本日の出勤者 ${clockedInCount}名全員が退勤済みです`);

  return {
    targetDate: jst.ymd,
    dateLabel: jst.dateLabel,
    nowTotalMin,
    defaultWorkEnd,
    clockedInCount,
    clockedOutCount,
    openMembers,
    pastEndMembers,
    matched,
    reasonText,
  };
}

export function composeClockOutMissingSelfContent(
  orgName: string,
  member: OpenClockInMember,
  dateLabel: string,
): AttendanceMissingContent {
  const title = `🏠【退勤確認】${member.displayName}さん、まだ退勤されていません`;
  const pushBody = `退勤予定時刻（${member.workEnd}）ですが退勤打刻が確認できていません（出勤 ${member.clockInTime || "--:--"}）。退勤忘れの場合はアプリから退勤を押してください。`;
  const inAppBody = [
    pushBody,
    `・対象日: ${dateLabel}`,
    `・出勤時刻: ${member.clockInTime || "未記録"} ／ 退勤予定時刻: ${member.workEnd}`,
    "・残業中などの場合はそのまま作業終了後に退勤を押してください。",
  ].join("\n");
  const emailSubject = `【情熱MAP】${orgName ? `${orgName} ` : ""}${title}`;
  const emailText = [
    `${orgName || "情熱MAP"} 退勤確認`,
    "",
    `${member.displayName} さん`,
    inAppBody,
    "",
    "※設定は情熱MAPの「🔔 通知設定」から変更できます。",
  ].join("\n");
  return { title, inAppBody, pushBody, emailSubject, emailText };
}

export function composeClockOutMissingManagerContent(
  orgName: string,
  evaluation: ClockOutMissingEvaluation,
  targetMissingMembers: OpenClockInMember[],
): AttendanceMissingContent {
  const count = targetMissingMembers.length;
  const title = `🏠【未退勤アラート】未退勤 ${count}名（${evaluation.dateLabel}）`;
  const namesShort = targetMissingMembers.slice(0, 6).map((m) => m.displayName).join("・");
  const namesMore = count > 6 ? ` ほか${count - 6}名` : "";
  const pushBody = `未退勤: ${namesShort}${namesMore}（出勤 ${evaluation.clockedInCount}名中 退勤済 ${evaluation.clockedOutCount}名）`;

  const lines = [
    `本日（${evaluation.dateLabel}）の出勤者 ${evaluation.clockedInCount}名のうち、${count}名の退勤打刻が確認できていません。`,
    `（退勤済: ${evaluation.clockedOutCount}名 ／ 既定退勤時刻: ${evaluation.defaultWorkEnd}）`,
    "",
    "・未退勤スタッフ:",
  ];
  for (const m of targetMissingMembers.slice(0, 30)) {
    const meta = [
      `出勤 ${m.clockInTime || "--:--"}`,
      `予定 ${m.workEnd}`,
      m.department,
    ].filter(Boolean).join("・");
    lines.push(`  - ${m.displayName}（${meta}）`);
  }
  if (count > 30) {
    lines.push(`  - ほか ${count - 30}名`);
  }
  const inAppBody = lines.join("\n");
  const emailSubject = `【情熱MAP】${orgName ? `${orgName} ` : ""}${title}`;
  const emailText = [
    `${orgName || "情熱MAP"} 未退勤アラート`,
    "",
    inAppBody,
    "",
    "※送信条件・通知先・時刻は情熱MAPの「🔔 通知設定」から変更できます。",
  ].join("\n");
  return { title, inAppBody, pushBody, emailSubject, emailText };
}
