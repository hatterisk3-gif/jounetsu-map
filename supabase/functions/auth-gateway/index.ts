import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";
import { hashPassword, verifyPassword } from "../_shared/password.ts";

interface OrgRow {
  id: string;
  slug: string;
  name: string;
  legacy_spreadsheet_id: string | null;
  plan?: string | null;
  max_storage_mb?: number | null;
  settings: Record<string, unknown> | null;
  is_active: boolean;
}

interface OrgInviteRow {
  id: string;
  org_id: string;
  code: string;
  role: DbRole;
  default_location: string;
  default_department: string;
  label: string;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
}

interface MemberRow {
  id: string;
  org_id: string;
  auth_user_id: string | null;
  login_id: string;
  display_name: string;
  role: string;
  department: string;
  location: string;
  email: string | null;
  google_uid: string | null;
  line_uid: string | null;
  is_active: boolean;
}

function getEnvOrThrow(name: string): string {
  const val = Deno.env.get(name)?.trim();
  if (!val) throw new Error(`Missing required environment variable: ${name}`);
  return val;
}

type DbRole = "developer" | "owner" | "admin" | "worker";

function normalizeDbRole(role: string | null | undefined): DbRole {
  const r = String(role || "").trim();
  const low = r.toLowerCase();
  if (low === "developer" || r === "開発者") return "developer";
  if (low === "owner" || r === "経営者" || r === "オーナー") return "owner";
  if (low === "admin" || r === "管理者") return "admin";
  return "worker";
}

function isAdminDbRole(role: string | null | undefined): boolean {
  const r = normalizeDbRole(role);
  return r === "developer" || r === "owner" || r === "admin";
}

function roleRank(role: string | null | undefined): number {
  const r = normalizeDbRole(role);
  if (r === "developer") return 3;
  if (r === "owner") return 2;
  if (r === "admin") return 1;
  return 0;
}

function toUiRole(dbRole: string | null | undefined): "管理者" | "作業員" {
  return isAdminDbRole(dbRole) ? "管理者" : "作業員";
}

function toRoleLabel(dbRole: string | null | undefined): string {
  const r = normalizeDbRole(dbRole);
  if (r === "developer") return "開発者";
  if (r === "owner") return "経営者";
  if (r === "admin") return "管理者";
  return "作業者";
}

function toDbRole(uiRole: string | null | undefined): DbRole {
  return normalizeDbRole(uiRole);
}

function generateRandomSecret(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return `${prefix}${hex}`;
}

interface AppHandoffPayload {
  v: number;
  mid: string;
  oid: string;
  exp: number;
  n: string;
}

const consumedHandoffNonces = new Map<string, number>();

function pruneConsumedHandoffNonces(nowSec: number): void {
  for (const [nonce, exp] of consumedHandoffNonces.entries()) {
    if (exp <= nowSec) consumedHandoffNonces.delete(nonce);
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function getHandoffHmacKey(serviceRoleKey: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    enc.encode(`jmguide-sso-handoff-v1:${serviceRoleKey}`),
  );
  return crypto.subtle.importKey(
    "raw",
    digest,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

async function signAppHandoffToken(
  payloadObj: AppHandoffPayload,
  serviceRoleKey: string,
): Promise<string> {
  const enc = new TextEncoder();
  const payloadB64 = bytesToBase64Url(enc.encode(JSON.stringify(payloadObj)));
  const key = await getHandoffHmacKey(serviceRoleKey);
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(payloadB64),
  );
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return `sso.${payloadB64}.${sigB64}`;
}

async function verifyAppHandoffToken(
  code: string,
  serviceRoleKey: string,
): Promise<AppHandoffPayload | null> {
  if (!code || !code.startsWith("sso.")) return null;
  const parts = code.split(".");
  if (parts.length !== 3) return null;
  const payloadB64 = parts[1];
  const sigB64 = parts[2];
  if (!payloadB64 || !sigB64) return null;
  try {
    const enc = new TextEncoder();
    const key = await getHandoffHmacKey(serviceRoleKey);
    const sigBytes = base64UrlToBytes(sigB64);
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes,
      enc.encode(payloadB64),
    );
    if (!ok) return null;
    const rawJson = new TextDecoder().decode(base64UrlToBytes(payloadB64));
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.mid !== "string" ||
      typeof parsed.oid !== "string" ||
      typeof parsed.n !== "string" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (parsed.exp <= nowSec) return null;
    return {
      v: 1,
      mid: parsed.mid,
      oid: parsed.oid,
      exp: parsed.exp,
      n: parsed.n,
    };
  } catch {
    return null;
  }
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RESERVED_ORG_SLUGS = new Set([
  "default",
  "admin",
  "api",
  "app",
  "new",
  "signup",
  "login",
  "invite",
  "system",
  "public",
  "root",
]);

function generateInviteCodeString(length = 8): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function generateAutoOrgSlug(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let suffix = "";
  for (let i = 0; i < 8; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `farm-${suffix}`;
}

async function resolveOrg(
  supabaseAdmin: SupabaseClient,
  requestedOrgSlug?: string,
  opts: { allowDefaultFallback?: boolean } = {},
): Promise<OrgRow | null> {
  const raw = String(requestedOrgSlug || "").trim();
  const allowFallback = opts.allowDefaultFallback === true;

  if (raw) {
    if (UUID_RE.test(raw)) {
      const { data: byId } = await supabaseAdmin
        .from("organizations")
        .select(
          "id, slug, name, legacy_spreadsheet_id, plan, max_storage_mb, settings, is_active",
        )
        .eq("id", raw)
        .eq("is_active", true)
        .maybeSingle();
      if (byId) return byId as OrgRow;
    }

    const { data: exact } = await supabaseAdmin
      .from("organizations")
      .select(
        "id, slug, name, legacy_spreadsheet_id, plan, max_storage_mb, settings, is_active",
      )
      .eq("slug", raw)
      .eq("is_active", true)
      .maybeSingle();
    if (exact) return exact as OrgRow;

    const lower = raw.toLowerCase();
    if (lower !== raw) {
      const { data: lowerExact } = await supabaseAdmin
        .from("organizations")
        .select(
          "id, slug, name, legacy_spreadsheet_id, plan, max_storage_mb, settings, is_active",
        )
        .eq("slug", lower)
        .eq("is_active", true)
        .maybeSingle();
      if (lowerExact) return lowerExact as OrgRow;
    }

    if (lower !== "default" || !allowFallback) {
      return null;
    }
  } else if (!allowFallback) {
    return null;
  }

  const { data: defOrg } = await supabaseAdmin
    .from("organizations")
    .select(
      "id, slug, name, legacy_spreadsheet_id, plan, max_storage_mb, settings, is_active",
    )
    .eq("slug", "default")
    .eq("is_active", true)
    .maybeSingle();
  if (defOrg) return defOrg as OrgRow;

  const { data: firstOrg } = await supabaseAdmin
    .from("organizations")
    .select(
      "id, slug, name, legacy_spreadsheet_id, plan, max_storage_mb, settings, is_active",
    )
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  return (firstOrg as OrgRow) || null;
}

async function seedNewOrganizationMasters(
  supabaseAdmin: SupabaseClient,
  orgId: string,
  initialLocation: string,
): Promise<void> {
  const locName = String(initialLocation || "").trim() || "メイン農場";
  const rows: Array<{
    org_id: string;
    master_type: string;
    name: string;
    sort_order: number;
    data: Record<string, unknown>;
    is_active: boolean;
  }> = [
    {
      org_id: orgId,
      master_type: "location",
      name: locName,
      sort_order: 0,
      data: { prefecture: "", city: "", climate: "" },
      is_active: true,
    },
  ];

  const departments = ["運営", "生産", "出荷・管理"];
  departments.forEach((name, idx) => {
    rows.push({
      org_id: orgId,
      master_type: "department",
      name,
      sort_order: idx,
      data: {},
      is_active: true,
    });
  });

  const workCategories = ["耕起・定植", "管理・防除", "収穫・出荷", "整備・事務"];
  workCategories.forEach((name, idx) => {
    rows.push({
      org_id: orgId,
      master_type: "work_category",
      name,
      sort_order: idx,
      data: {},
      is_active: true,
    });
  });

  const works: Array<{ name: string; category: string; department: string }> = [
    { name: "耕起・うね立て", category: "耕起・定植", department: "生産" },
    { name: "播種・定植", category: "耕起・定植", department: "生産" },
    { name: "かん水・追肥", category: "管理・防除", department: "生産" },
    { name: "防除・消毒", category: "管理・防除", department: "生産" },
    { name: "草刈り・除草", category: "管理・防除", department: "生産" },
    { name: "収穫", category: "収穫・出荷", department: "生産" },
    { name: "選果・出荷", category: "収穫・出荷", department: "出荷・管理" },
    { name: "機械整備・片付け", category: "整備・事務", department: "運営" },
  ];
  works.forEach((w, idx) => {
    rows.push({
      org_id: orgId,
      master_type: "work",
      name: w.name,
      sort_order: idx,
      data: { category: w.category, department: w.department },
      is_active: true,
    });
  });

  const ideaCategories = ["改善提案", "作業メモ", "設備・機械"];
  ideaCategories.forEach((name, idx) => {
    rows.push({
      org_id: orgId,
      master_type: "idea_category",
      name,
      sort_order: idx,
      data: {},
      is_active: true,
    });
  });

  const { error } = await supabaseAdmin.from("org_masters").insert(rows);
  if (error) {
    throw new Error(`初期マスタの投入に失敗しました: ${error.message}`);
  }
}

async function findValidInvite(
  supabaseAdmin: SupabaseClient,
  rawCode: string,
): Promise<
  | { success: true; invite: OrgInviteRow; org: OrgRow }
  | { success: false; message: string }
> {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) {
    return { success: false, message: "招待コードを入力してください" };
  }

  const { data: inv, error } = await supabaseAdmin
    .from("org_invites")
    .select(
      "id, org_id, code, role, default_location, default_department, label, max_uses, used_count, expires_at, is_active, created_by, created_at",
    )
    .eq("code", code)
    .maybeSingle();

  if (error || !inv) {
    return { success: false, message: "招待コードが見つかりません" };
  }
  const invite = inv as OrgInviteRow;
  if (!invite.is_active) {
    return { success: false, message: "この招待コードは無効化されています" };
  }
  if (invite.expires_at && new Date(invite.expires_at).getTime() <= Date.now()) {
    return { success: false, message: "この招待コードは有効期限が切れています" };
  }
  if (invite.max_uses != null && invite.used_count >= invite.max_uses) {
    return { success: false, message: "この招待コードは使用回数の上限に達しています" };
  }

  const { data: orgRow } = await supabaseAdmin
    .from("organizations")
    .select(
      "id, slug, name, legacy_spreadsheet_id, plan, max_storage_mb, settings, is_active",
    )
    .eq("id", invite.org_id)
    .eq("is_active", true)
    .maybeSingle();

  if (!orgRow) {
    return { success: false, message: "招待元の農園が見つからないか無効です" };
  }

  return { success: true, invite, org: orgRow as OrgRow };
}

async function getLocationNames(
  supabaseAdmin: SupabaseClient,
  orgId: string,
): Promise<string[]> {
  const { data } = await supabaseAdmin
    .from("org_masters")
    .select("name")
    .eq("org_id", orgId)
    .eq("master_type", "location")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  return (data || [])
    .map((r) => String(r.name || "").trim())
    .filter(Boolean);
}

async function getDepartmentNames(
  supabaseAdmin: SupabaseClient,
  orgId: string,
): Promise<string[]> {
  const { data } = await supabaseAdmin
    .from("org_masters")
    .select("name")
    .eq("org_id", orgId)
    .eq("master_type", "department")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  const list = (data || [])
    .map((r) => String(r.name || "").trim())
    .filter(Boolean);
  return list.length ? list : ["運営", "未設定"];
}

async function writeAuditLog(
  supabaseAdmin: SupabaseClient,
  orgId: string,
  memberId: string | null,
  actorName: string,
  action: string,
  target: string,
  detail: string,
) {
  try {
    await supabaseAdmin.from("audit_logs").insert({
      org_id: orgId,
      actor_member_id: memberId,
      actor_name: actorName || "不明",
      action,
      target,
      detail,
    });
  } catch {
    // ログ失敗で認証本体を落とさない
  }
}

async function findAuthUserIdByEmail(
  supabaseAdmin: SupabaseClient,
  email: string,
): Promise<string | null> {
  let page = 1;
  while (page <= 10) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error || !data?.users?.length) break;
    const hit = data.users.find(
      (u) => String(u.email || "").toLowerCase() === email.toLowerCase(),
    );
    if (hit) return hit.id;
    if (data.users.length < 200) break;
    page++;
  }
  return null;
}

async function ensureAuthUserForMember(
  supabaseAdmin: SupabaseClient,
  member: MemberRow,
): Promise<string> {
  const internalEmail = `u-${member.id}@auth.jounetsumap.app`;
  if (member.auth_user_id) {
    return member.auth_user_id;
  }

  const { data: created, error: createErr } =
    await supabaseAdmin.auth.admin.createUser({
      email: internalEmail,
      email_confirm: true,
      user_metadata: {
        org_id: member.org_id,
        member_id: member.id,
        login_id: member.login_id,
        display_name: member.display_name,
      },
    });

  let authUserId = created?.user?.id || null;
  if (!authUserId && createErr) {
    authUserId = await findAuthUserIdByEmail(supabaseAdmin, internalEmail);
  }
  if (!authUserId) {
    throw new Error(
      `Authユーザー作成に失敗しました: ${createErr?.message || "unknown"}`,
    );
  }

  await supabaseAdmin
    .from("org_members")
    .update({ auth_user_id: authUserId })
    .eq("id", member.id);

  member.auth_user_id = authUserId;
  return authUserId;
}

async function mintSessionForMember(
  supabaseAdmin: SupabaseClient,
  supabaseAnon: SupabaseClient,
  member: MemberRow,
) {
  await ensureAuthUserForMember(supabaseAdmin, member);
  const internalEmail = `u-${member.id}@auth.jounetsumap.app`;

  const { data: linkData, error: linkErr } =
    await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email: internalEmail,
    });
  const hashedToken = linkData?.properties?.hashed_token;
  if (linkErr || !hashedToken) {
    throw new Error(
      `セッション発行用トークンの生成に失敗しました: ${linkErr?.message || "missing token"}`,
    );
  }

  const { data: otpData, error: otpErr } = await supabaseAnon.auth.verifyOtp({
    token_hash: hashedToken,
    type: "email",
  });
  if (otpErr || !otpData?.session) {
    throw new Error(
      `セッショントークンの検証に失敗しました: ${otpErr?.message || "no session"}`,
    );
  }

  return {
    access_token: otpData.session.access_token,
    refresh_token: otpData.session.refresh_token,
    expires_at: otpData.session.expires_at,
    expires_in: otpData.session.expires_in,
    token_type: otpData.session.token_type,
  };
}

async function verifyMemberPassword(
  supabaseAdmin: SupabaseClient,
  memberId: string,
  plainPassword: string,
): Promise<boolean> {
  const { data: cred } = await supabaseAdmin
    .from("org_member_credentials")
    .select("password_hash")
    .eq("member_id", memberId)
    .maybeSingle();
  if (!cred?.password_hash) return false;
  return await verifyPassword(plainPassword, cred.password_hash);
}

async function createMemberRecord(
  supabaseAdmin: SupabaseClient,
  org: OrgRow,
  opts: {
    loginId: string;
    password: string;
    displayName: string;
    role: DbRole;
    department?: string;
    location?: string;
    email?: string;
    googleUid?: string;
    lineUid?: string;
  },
): Promise<{ success: true; member: MemberRow } | { success: false; message: string }> {
  const loginId = String(opts.loginId || "").trim();
  const password = String(opts.password || "");
  const displayName = String(opts.displayName || loginId).trim();

  if (!loginId || !password || !displayName) {
    return { success: false, message: "ユーザー名・パスワードは必須です" };
  }
  if (password.length < 4) {
    return {
      success: false,
      message: "パスワードは4文字以上で入力してください",
    };
  }

  const { data: dup } = await supabaseAdmin
    .from("org_members")
    .select("id")
    .eq("org_id", org.id)
    .eq("login_id", loginId)
    .maybeSingle();
  if (dup) {
    return { success: false, message: "このユーザー名は既に登録されています" };
  }

  const passwordHash = await hashPassword(password);
  const { data: inserted, error: insErr } = await supabaseAdmin
    .from("org_members")
    .insert({
      org_id: org.id,
      login_id: loginId,
      display_name: displayName,
      role: opts.role,
      department: String(opts.department || "").trim(),
      location: String(opts.location || "").trim(),
      email: opts.email ? String(opts.email).trim().toLowerCase() : null,
      google_uid: opts.googleUid ? String(opts.googleUid).trim() : null,
      line_uid: opts.lineUid ? String(opts.lineUid).trim() : null,
      is_active: true,
    })
    .select(
      "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
    )
    .single();

  if (insErr || !inserted) {
    return {
      success: false,
      message: `アカウント登録に失敗しました: ${insErr?.message || "db error"}`,
    };
  }

  const member = inserted as MemberRow;
  const { error: credErr } = await supabaseAdmin
    .from("org_member_credentials")
    .insert({
      member_id: member.id,
      org_id: org.id,
      password_hash: passwordHash,
    });

  if (credErr) {
    await supabaseAdmin.from("org_members").delete().eq("id", member.id);
    return {
      success: false,
      message: `認証情報の保存に失敗しました: ${credErr.message}`,
    };
  }

  await ensureAuthUserForMember(supabaseAdmin, member);
  return { success: true, member };
}

function getGoogleClientId(org?: OrgRow | null): string {
  const s = (org && org.settings) || {};
  return (
    Deno.env.get("GOOGLE_CLIENT_ID")?.trim() ||
    String(s.googleClientId || "").trim() ||
    "897816769504-n26f6sodn6bvoupptvn0jnqb3b3513li.apps.googleusercontent.com"
  );
}

function getLineConfig(org?: OrgRow | null): {
  channelId: string;
  channelSecret: string;
} {
  const s = (org && org.settings) || {};
  return {
    channelId:
      Deno.env.get("LINE_CHANNEL_ID")?.trim() ||
      String(s.lineChannelId || "").trim() ||
      "2012460474",
    channelSecret:
      Deno.env.get("LINE_CHANNEL_SECRET")?.trim() ||
      String(s.lineChannelSecret || "").trim() ||
      "",
  };
}

async function verifyGoogleToken(
  params: Record<string, unknown>,
  expectedClientId: string,
) {
  const accessToken = String(
    params.accessToken || params.googleAccessToken || "",
  ).trim();
  const idToken = String(params.idToken || params.credential || "").trim();

  if (accessToken) {
    const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new Error(
        "Google認証トークンの検証に失敗しました（再度Googleログインをお試しください）",
      );
    }
    const info = await res.json();
    const email = String(info.email || "").trim().toLowerCase();
    const sub = String(info.sub || "").trim();
    if (!email || !sub) {
      throw new Error("Googleアカウント情報（メールアドレス）を取得できませんでした");
    }
    return {
      sub,
      email,
      name: String(info.name || info.given_name || email.split("@")[0] || "").trim(),
      picture: String(info.picture || "").trim(),
    };
  }

  if (idToken) {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
    );
    if (!res.ok) {
      throw new Error("Google IDトークンの検証に失敗しました");
    }
    const info = await res.json();
    if (expectedClientId && info.aud && String(info.aud).trim() !== expectedClientId) {
      throw new Error("GoogleクライアントIDが一致しません");
    }
    const email = String(info.email || "").trim().toLowerCase();
    const sub = String(info.sub || "").trim();
    if (!email || !sub) {
      throw new Error("Googleアカウント情報（メールアドレス）を取得できませんでした");
    }
    return {
      sub,
      email,
      name: String(info.name || info.given_name || email.split("@")[0] || "").trim(),
      picture: String(info.picture || "").trim(),
    };
  }

  throw new Error("Google認証情報が見つかりません");
}

async function verifyLineAuth(
  params: Record<string, unknown>,
  lineCfg: { channelId: string; channelSecret: string },
) {
  let accessToken = String(
    params.lineAccessToken || params.accessToken || "",
  ).trim();
  const code = String(params.code || "").trim();
  const redirectUri = String(params.redirectUri || "").trim();

  if (code) {
    if (!lineCfg.channelId || !lineCfg.channelSecret) {
      throw new Error(
        "LINEログインのチャネルID・シークレット（LINE_CHANNEL_SECRET）が未設定です",
      );
    }
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: lineCfg.channelId,
      client_secret: lineCfg.channelSecret,
    });
    const tokenRes = await fetch("https://api.line.me/oauth2/v2.1/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const tokenJson = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(
        `LINEアクセストークンの取得に失敗しました: ${tokenJson.error_description || tokenJson.error || tokenRes.status}`,
      );
    }
    accessToken = String(tokenJson.access_token).trim();
  }

  if (!accessToken) {
    throw new Error("LINE認証情報が見つかりません");
  }

  const profRes = await fetch("https://api.line.me/v2/profile", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!profRes.ok) {
    throw new Error("LINEプロフィールの取得に失敗しました（再度LINEログインをお試しください）");
  }
  const prof = await profRes.json();
  const lineUid = String(prof.userId || "").trim();
  if (!lineUid) {
    throw new Error("LINEユーザーIDを取得できませんでした");
  }
  return {
    lineUid,
    name: String(prof.displayName || "LINEユーザー").trim(),
    picture: String(prof.pictureUrl || "").trim(),
    accessToken,
  };
}

async function resolveBearerOrgAndMember(
  req: Request,
  supabaseAdmin: SupabaseClient,
  supabaseAnon: SupabaseClient,
  preferredOrgId?: string,
): Promise<{ org: OrgRow; member: MemberRow; memberships: MemberRow[] } | null> {
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token || token.split(".").length !== 3) return null;

  const { data: userData, error } = await supabaseAnon.auth.getUser(token);
  if (error || !userData?.user) return null;

  const { data: rows } = await supabaseAdmin
    .from("org_members")
    .select(
      "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
    )
    .eq("auth_user_id", userData.user.id)
    .eq("is_active", true)
    .limit(20);

  const list = (rows || []) as MemberRow[];
  if (!list.length) return null;

  const withOrgs = await attachActiveOrgsToMembers(supabaseAdmin, list);
  if (!withOrgs.length) return null;

  let chosen: MemberWithOrg | undefined;
  const pref = String(preferredOrgId || "").trim();
  if (pref) {
    chosen = withOrgs.find((item) => item.org.id === pref || item.org.slug === pref);
  }
  if (!chosen) {
    chosen = withOrgs.find((item) => normalizeDbRole(item.member.role) === "developer");
  }
  if (!chosen) {
    chosen = withOrgs[0];
  }

  return {
    org: chosen.org,
    member: chosen.member,
    memberships: withOrgs.map((item) => item.member),
  };
}

async function resolveCallerFromBearer(
  req: Request,
  supabaseAdmin: SupabaseClient,
  supabaseAnon: SupabaseClient,
  orgId: string,
): Promise<MemberRow | null> {
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token || token.split(".").length !== 3) return null;

  const { data: userData, error } = await supabaseAnon.auth.getUser(token);
  if (error || !userData?.user) return null;

  const { data: member } = await supabaseAdmin
    .from("org_members")
    .select(
      "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
    )
    .eq("org_id", orgId)
    .eq("auth_user_id", userData.user.id)
    .eq("is_active", true)
    .maybeSingle();

  return (member as MemberRow) || null;
}

async function verifyAdminCaller(
  req: Request,
  supabaseAdmin: SupabaseClient,
  supabaseAnon: SupabaseClient,
  org: OrgRow | null,
  params: Record<string, unknown>,
): Promise<
  { success: true; admin: MemberRow; org: OrgRow } | { success: false; message: string }
> {
  const bearerCtx = await resolveBearerOrgAndMember(
    req,
    supabaseAdmin,
    supabaseAnon,
    org?.id || (typeof params.orgId === "string" ? params.orgId.trim() : ""),
  );
  if (bearerCtx) {
    const devMember = bearerCtx.memberships.find(
      (m) => normalizeDbRole(m.role) === "developer",
    );
    if (devMember) {
      return {
        success: true,
        admin: devMember,
        org: org || bearerCtx.org,
      };
    }
    if (org) {
      const targetMember = bearerCtx.memberships.find((m) => m.org_id === org.id);
      if (targetMember && isAdminDbRole(targetMember.role)) {
        return { success: true, admin: targetMember, org };
      }
      return { success: false, message: "指定された農園の管理者の役割がありません" };
    }
    if (isAdminDbRole(bearerCtx.member.role)) {
      return { success: true, admin: bearerCtx.member, org: bearerCtx.org };
    }
  }

  if (!org) {
    return { success: false, message: "指定された農園が見つかりません" };
  }

  const adminId = String(params.adminUserId || params.userId || "").trim();
  const adminPw = String(params.adminPassword || params.password || "");
  if (!adminId || !adminPw) {
    return { success: false, message: "管理者のログイン情報が必要です" };
  }

  const { data: found } = await supabaseAdmin
    .from("org_members")
    .select(
      "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
    )
    .eq("org_id", org.id)
    .eq("login_id", adminId)
    .eq("is_active", true)
    .maybeSingle();

  if (found && (await verifyMemberPassword(supabaseAdmin, found.id, adminPw))) {
    if (!isAdminDbRole(found.role)) {
      return { success: false, message: "管理者の役割がありません" };
    }
    return { success: true, admin: found as MemberRow, org };
  }

  // 開発者ロールの横断パスワード認証フォールバック
  const { data: devRows } = await supabaseAdmin
    .from("org_members")
    .select(
      "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
    )
    .eq("role", "developer")
    .eq("login_id", adminId)
    .eq("is_active", true)
    .limit(20);

  const activeDevs = await attachActiveOrgsToMembers(
    supabaseAdmin,
    (devRows || []) as MemberRow[],
  );
  for (const item of activeDevs) {
    if (await verifyMemberPassword(supabaseAdmin, item.member.id, adminPw)) {
      return { success: true, admin: item.member, org };
    }
  }

  return {
    success: false,
    message: "管理者のIDまたはパスワードが正しくありません",
  };
}

function buildLoginResponse(
  org: OrgRow,
  member: MemberRow,
  supabaseSession: unknown,
  extra: Record<string, unknown> = {},
) {
  const rawRole = normalizeDbRole(member.role);
  const base: Record<string, unknown> = {
    success: true,
    userId: member.login_id,
    name: member.display_name,
    role: toUiRole(member.role),
    rawRole,
    dept: member.department || "",
    location: member.location || "",
    email: member.email || "",
    spreadsheetId: org.legacy_spreadsheet_id || org.id,
    orgId: org.id,
    orgSlug: org.slug,
    orgName: org.name,
    memberId: member.id,
    supabaseSession,
  };
  if (rawRole === "developer") {
    base.canSwitchOrg = true;
  }
  return { ...base, ...extra };
}

async function findActiveGlobalDeveloperByLogin(
  supabaseAdmin: SupabaseClient,
  userId: string,
  password: string,
): Promise<MemberWithOrg | null> {
  const { data: byLogin } = await supabaseAdmin
    .from("org_members")
    .select(
      "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
    )
    .eq("role", "developer")
    .eq("login_id", userId)
    .eq("is_active", true)
    .limit(20);

  let candidates: MemberRow[] = (byLogin || []) as MemberRow[];
  if (userId.includes("@")) {
    const { data: byEmail } = await supabaseAdmin
      .from("org_members")
      .select(
        "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
      )
      .eq("role", "developer")
      .ilike("email", userId)
      .eq("is_active", true)
      .limit(20);
    const seen = new Set(candidates.map((m) => m.id));
    for (const r of (byEmail || []) as MemberRow[]) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        candidates.push(r);
      }
    }
  }

  const withOrgs = await attachActiveOrgsToMembers(supabaseAdmin, candidates);
  for (const item of withOrgs) {
    if (await verifyMemberPassword(supabaseAdmin, item.member.id, password)) {
      return item;
    }
  }
  return null;
}

interface MemberWithOrg {
  member: MemberRow;
  org: OrgRow;
}

async function attachActiveOrgsToMembers(
  supabaseAdmin: SupabaseClient,
  members: MemberRow[],
): Promise<MemberWithOrg[]> {
  if (!members.length) return [];
  const orgIds = Array.from(new Set(members.map((m) => m.org_id).filter(Boolean)));
  if (!orgIds.length) return [];
  const { data: orgRows } = await supabaseAdmin
    .from("organizations")
    .select(
      "id, slug, name, legacy_spreadsheet_id, plan, max_storage_mb, settings, is_active",
    )
    .in("id", orgIds)
    .eq("is_active", true);
  const orgMap = new Map<string, OrgRow>();
  for (const r of (orgRows || []) as OrgRow[]) {
    orgMap.set(r.id, r);
  }
  const out: MemberWithOrg[] = [];
  for (const m of members) {
    const o = orgMap.get(m.org_id);
    if (o) out.push({ member: m, org: o });
  }
  return out;
}

function buildOrgChoiceList(matches: MemberWithOrg[]) {
  return matches.map(({ member, org }) => ({
    orgId: org.id,
    orgSlug: org.slug,
    orgName: org.name,
    userId: member.login_id,
    displayName: member.display_name,
    role: toUiRole(member.role),
    rawRole: normalizeDbRole(member.role),
    roleLabel: toRoleLabel(member.role),
  }));
}

async function consumeInviteOrRollbackMember(
  supabaseAdmin: SupabaseClient,
  inviteCode: string,
  memberId: string,
): Promise<{ success: true; invite: OrgInviteRow } | { success: false; message: string }> {
  const { data: consumed, error } = await supabaseAdmin.rpc(
    "consume_org_invite",
    { p_code: inviteCode },
  );
  const row = Array.isArray(consumed) ? consumed[0] : consumed;
  if (error || !row) {
    await supabaseAdmin.from("org_members").delete().eq("id", memberId);
    return {
      success: false,
      message: "招待コードの有効期限切れ、または使用回数の上限に達しました",
    };
  }
  return { success: true, invite: row as OrgInviteRow };
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return jsonResponse(req, { status: "error", message: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = getEnvOrThrow("SUPABASE_URL");
    const supabaseAnonKey = getEnvOrThrow("SUPABASE_ANON_KEY");
    const serviceRoleKey = getEnvOrThrow("SUPABASE_SERVICE_ROLE_KEY");

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const supabaseAnon = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse(
        req,
        { status: "error", message: "不正なJSONリクエストです" },
        400,
      );
    }

    const action = String(body.action || "").trim();
    const params: Record<string, unknown> =
      body.params && typeof body.params === "object"
        ? (body.params as Record<string, unknown>)
        : (body as Record<string, unknown>);

    if (!action) {
      return jsonResponse(
        req,
        { status: "error", message: "action が指定されていません" },
        400,
      );
    }

    if (action === "refreshSession") {
      const refreshToken = String(params.refreshToken || "").trim();
      if (!refreshToken) {
        return jsonResponse(req, {
          status: "success",
          data: { success: false, message: "refreshToken が必要です" },
        });
      }
      const { data, error } = await supabaseAnon.auth.refreshSession({
        refresh_token: refreshToken,
      });
      if (error || !data?.session) {
        return jsonResponse(req, {
          status: "success",
          data: {
            success: false,
            message: error?.message || "セッション更新に失敗しました",
          },
        });
      }
      return jsonResponse(req, {
        status: "success",
        data: {
          success: true,
          supabaseSession: {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            expires_at: data.session.expires_at,
            expires_in: data.session.expires_in,
            token_type: data.session.token_type,
          },
        },
      });
    }

    const requestedOrgSlug =
      typeof params.orgId === "string" ? params.orgId.trim() : "";

    let data: Record<string, unknown>;

    switch (action) {
      case "createOrganization": {
        const orgName = String(params.orgName || "").trim();
        if (!orgName || orgName.length < 2 || orgName.length > 60) {
          data = {
            success: false,
            message: "農園名は2〜60文字で入力してください",
          };
          break;
        }

        const requestedSlug = String(params.orgSlug || "")
          .trim()
          .toLowerCase();
        let orgSlug = "";
        if (requestedSlug) {
          if (!/^[a-z0-9][a-z0-9-]{2,30}[a-z0-9]$/.test(requestedSlug)) {
            data = {
              success: false,
              message:
                "農園コードは4〜32文字の半角英小文字・数字・ハイフン（先頭末尾は英数字）で入力してください",
            };
            break;
          }
          if (RESERVED_ORG_SLUGS.has(requestedSlug)) {
            data = {
              success: false,
              message: `農園コード「${requestedSlug}」は予約語のため使用できません`,
            };
            break;
          }
          const { data: slugDup } = await supabaseAdmin
            .from("organizations")
            .select("id")
            .eq("slug", requestedSlug)
            .maybeSingle();
          if (slugDup) {
            data = {
              success: false,
              message: `農園コード「${requestedSlug}」は既に使用されています`,
            };
            break;
          }
          orgSlug = requestedSlug;
        } else {
          for (let i = 0; i < 8; i++) {
            const candidate = generateAutoOrgSlug();
            const { data: dup } = await supabaseAdmin
              .from("organizations")
              .select("id")
              .eq("slug", candidate)
              .maybeSingle();
            if (!dup) {
              orgSlug = candidate;
              break;
            }
          }
          if (!orgSlug) {
            data = {
              success: false,
              message: "農園コードの自動生成に失敗しました。もう一度お試しください",
            };
            break;
          }
        }

        let googleProfile: Awaited<ReturnType<typeof verifyGoogleToken>> | null =
          null;
        if (params.googleAccessToken || params.googleIdToken) {
          try {
            googleProfile = await verifyGoogleToken(
              {
                accessToken: params.googleAccessToken,
                idToken: params.googleIdToken,
              },
              getGoogleClientId(null),
            );
          } catch (e) {
            data = {
              success: false,
              message: e instanceof Error ? e.message : String(e),
            };
            break;
          }
        }

        let lineProfile: Awaited<ReturnType<typeof verifyLineAuth>> | null =
          null;
        if (params.lineAccessToken) {
          try {
            lineProfile = await verifyLineAuth(
              { lineAccessToken: params.lineAccessToken },
              getLineConfig(null),
            );
          } catch (e) {
            data = {
              success: false,
              message: e instanceof Error ? e.message : String(e),
            };
            break;
          }
        }

        const userNameRaw = String(
          params.userName ||
            params.userId ||
            googleProfile?.name ||
            lineProfile?.name ||
            "",
        ).trim();
        const userId = String(
          params.userId || params.userName || userNameRaw || "",
        ).trim();
        let password = String(params.password || "");
        if (!password && (googleProfile || lineProfile)) {
          password = generateRandomSecret(lineProfile ? "l_" : "g_");
        }
        const initialLocation =
          String(params.location || "").trim() || "メイン農場";
        const email = String(googleProfile?.email || params.email || "").trim();

        if (!userId || !password) {
          data = {
            success: false,
            message: "オーナーのユーザー名とパスワードを入力してください",
          };
          break;
        }
        if (password.length < 4) {
          data = {
            success: false,
            message: "パスワードは4文字以上で入力してください",
          };
          break;
        }
        if (!lineProfile && !email) {
          data = {
            success: false,
            message: "メールアドレスを入力してください",
          };
          break;
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          data = {
            success: false,
            message: "メールアドレスの形式が正しくありません",
          };
          break;
        }

        const { data: newOrgRow, error: orgInsErr } = await supabaseAdmin
          .from("organizations")
          .insert({
            slug: orgSlug,
            name: orgName,
            plan: "free",
            max_storage_mb: 2048,
            settings: {},
            is_active: true,
          })
          .select(
            "id, slug, name, legacy_spreadsheet_id, plan, max_storage_mb, settings, is_active",
          )
          .single();

        if (orgInsErr || !newOrgRow) {
          data = {
            success: false,
            message: `農園の作成に失敗しました: ${orgInsErr?.message || "db error"}`,
          };
          break;
        }

        const createdOrg = newOrgRow as OrgRow;
        const created = await createMemberRecord(supabaseAdmin, createdOrg, {
          loginId: userId,
          password,
          displayName: userNameRaw || userId,
          role: "owner",
          department: "運営",
          location: initialLocation,
          email,
          googleUid: googleProfile?.sub || "",
          lineUid: lineProfile?.lineUid || "",
        });

        if (!created.success) {
          await supabaseAdmin
            .from("organizations")
            .delete()
            .eq("id", createdOrg.id);
          data = created;
          break;
        }

        try {
          await seedNewOrganizationMasters(
            supabaseAdmin,
            createdOrg.id,
            initialLocation,
          );
        } catch (seedErr) {
          await supabaseAdmin
            .from("organizations")
            .delete()
            .eq("id", createdOrg.id);
          data = {
            success: false,
            message:
              seedErr instanceof Error ? seedErr.message : String(seedErr),
          };
          break;
        }

        const session = await mintSessionForMember(
          supabaseAdmin,
          supabaseAnon,
          created.member,
        );
        await writeAuditLog(
          supabaseAdmin,
          createdOrg.id,
          created.member.id,
          created.member.display_name,
          "農園開設",
          createdOrg.slug,
          `農園名: ${createdOrg.name} / 拠点: ${initialLocation}`,
        );
        data = buildLoginResponse(createdOrg, created.member, session, {
          status: "org_created",
          message: `新しい農園「${createdOrg.name}」を開設しました`,
        });
        break;
      }

      case "validateInvite": {
        const invRes = await findValidInvite(
          supabaseAdmin,
          String(params.inviteCode || params.code || ""),
        );
        if (!invRes.success) {
          data = invRes;
          break;
        }
        const locations = await getLocationNames(supabaseAdmin, invRes.org.id);
        data = {
          success: true,
          inviteCode: invRes.invite.code,
          orgId: invRes.org.id,
          orgSlug: invRes.org.slug,
          orgName: invRes.org.name,
          role: toUiRole(invRes.invite.role),
          rawRole: invRes.invite.role,
          roleLabel: toRoleLabel(invRes.invite.role),
          defaultLocation: invRes.invite.default_location || "",
          defaultDepartment: invRes.invite.default_department || "",
          label: invRes.invite.label || "",
          locations,
        };
        break;
      }

      case "listOrgInvites": {
        const fallbackOrg = requestedOrgSlug
          ? await resolveOrg(supabaseAdmin, requestedOrgSlug, {
              allowDefaultFallback: true,
            })
          : null;
        const authRes = await verifyAdminCaller(
          req,
          supabaseAdmin,
          supabaseAnon,
          fallbackOrg,
          params,
        );
        if (!authRes.success) {
          data = authRes;
          break;
        }
        const targetOrg = authRes.org;
        const callerRole = normalizeDbRole(authRes.admin.role);
        const callerRank = roleRank(callerRole);
        const { data: inviteRows, error: invErr } = await supabaseAdmin
          .from("org_invites")
          .select(
            "id, code, role, default_location, default_department, label, max_uses, used_count, expires_at, is_active, created_at",
          )
          .eq("org_id", targetOrg.id)
          .order("created_at", { ascending: false })
          .limit(50);

        if (invErr) {
          data = {
            success: false,
            message: `招待一覧の取得に失敗しました: ${invErr.message}`,
          };
          break;
        }

        const visibleInviteRows = (inviteRows || []).filter(
          (r) => roleRank(normalizeDbRole(r.role)) <= callerRank,
        );
        const locations = await getLocationNames(supabaseAdmin, targetOrg.id);
        const departments = await getDepartmentNames(
          supabaseAdmin,
          targetOrg.id,
        );
        data = {
          success: true,
          callerRole,
          callerRoleRank: callerRank,
          org: {
            id: targetOrg.id,
            slug: targetOrg.slug,
            name: targetOrg.name,
            plan: targetOrg.plan || "free",
            maxStorageMb: targetOrg.max_storage_mb ?? 2048,
          },
          invites: visibleInviteRows.map((r) => ({
            id: r.id,
            code: r.code,
            role: toUiRole(r.role),
            rawRole: normalizeDbRole(r.role),
            roleLabel: toRoleLabel(r.role),
            defaultLocation: r.default_location || "",
            defaultDepartment: r.default_department || "",
            label: r.label || "",
            maxUses: r.max_uses,
            usedCount: r.used_count || 0,
            expiresAt: r.expires_at,
            isActive: !!r.is_active,
            createdAt: r.created_at,
          })),
          locations,
          departments,
        };
        break;
      }

      case "createOrgInvite": {
        const fallbackOrg = requestedOrgSlug
          ? await resolveOrg(supabaseAdmin, requestedOrgSlug, {
              allowDefaultFallback: true,
            })
          : null;
        const authRes = await verifyAdminCaller(
          req,
          supabaseAdmin,
          supabaseAnon,
          fallbackOrg,
          params,
        );
        if (!authRes.success) {
          data = authRes;
          break;
        }
        const targetOrg = authRes.org;
        const callerRole = normalizeDbRole(authRes.admin.role);
        const requestedDbRole = toDbRole(
          String(params.rawRole || params.role || "worker"),
        );
        if (
          (requestedDbRole === "developer" && callerRole !== "developer") ||
          roleRank(requestedDbRole) > roleRank(callerRole)
        ) {
          data = {
            success: false,
            message: "自分の役割より上位の役割は招待できません",
          };
          break;
        }

        const maxUsesRaw = params.maxUses;
        let maxUses: number | null = null;
        if (maxUsesRaw != null && String(maxUsesRaw).trim() !== "") {
          const parsed = Number(maxUsesRaw);
          if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 10000) {
            data = {
              success: false,
              message: "使用回数上限は1以上の整数で指定してください",
            };
            break;
          }
          maxUses = parsed;
        }

        const expDaysRaw = params.expiresInDays;
        let expiresAt: string | null = null;
        if (expDaysRaw != null && String(expDaysRaw).trim() !== "") {
          const days = Number(expDaysRaw);
          if (!Number.isFinite(days) || days < 1 || days > 365) {
            data = {
              success: false,
              message: "有効期限は1〜365日の範囲で指定してください",
            };
            break;
          }
          expiresAt = new Date(Date.now() + days * 86400000).toISOString();
        }

        let inviteCode = "";
        for (let i = 0; i < 8; i++) {
          const cand = generateInviteCodeString(8);
          const { data: dup } = await supabaseAdmin
            .from("org_invites")
            .select("id")
            .eq("code", cand)
            .maybeSingle();
          if (!dup) {
            inviteCode = cand;
            break;
          }
        }
        if (!inviteCode) {
          data = {
            success: false,
            message: "招待コードの生成に失敗しました",
          };
          break;
        }

        const { data: insertedInv, error: insInvErr } = await supabaseAdmin
          .from("org_invites")
          .insert({
            org_id: targetOrg.id,
            code: inviteCode,
            role: requestedDbRole,
            default_location: String(params.defaultLocation || "").trim(),
            default_department: String(params.defaultDepartment || "").trim(),
            label: String(params.label || "").trim().slice(0, 60),
            max_uses: maxUses,
            expires_at: expiresAt,
            is_active: true,
            created_by: authRes.admin.id,
          })
          .select(
            "id, code, role, default_location, default_department, label, max_uses, used_count, expires_at, is_active, created_at",
          )
          .single();

        if (insInvErr || !insertedInv) {
          data = {
            success: false,
            message: `招待リンクの作成に失敗しました: ${insInvErr?.message || "db error"}`,
          };
          break;
        }

        await writeAuditLog(
          supabaseAdmin,
          targetOrg.id,
          authRes.admin.id,
          authRes.admin.display_name,
          "招待発行",
          insertedInv.code,
          `役割:${toRoleLabel(requestedDbRole)} / 拠点:${insertedInv.default_location || "未指定"}`,
        );

        data = {
          success: true,
          message: "招待コードを発行しました",
          invite: {
            id: insertedInv.id,
            code: insertedInv.code,
            role: toUiRole(insertedInv.role),
            rawRole: normalizeDbRole(insertedInv.role),
            roleLabel: toRoleLabel(insertedInv.role),
            defaultLocation: insertedInv.default_location || "",
            defaultDepartment: insertedInv.default_department || "",
            label: insertedInv.label || "",
            maxUses: insertedInv.max_uses,
            usedCount: insertedInv.used_count || 0,
            expiresAt: insertedInv.expires_at,
            isActive: !!insertedInv.is_active,
            createdAt: insertedInv.created_at,
          },
        };
        break;
      }

      case "revokeOrgInvite": {
        const fallbackOrg = requestedOrgSlug
          ? await resolveOrg(supabaseAdmin, requestedOrgSlug, {
              allowDefaultFallback: true,
            })
          : null;
        const authRes = await verifyAdminCaller(
          req,
          supabaseAdmin,
          supabaseAnon,
          fallbackOrg,
          params,
        );
        if (!authRes.success) {
          data = authRes;
          break;
        }
        const targetOrg = authRes.org;
        const inviteId = String(params.inviteId || "").trim();
        if (!inviteId) {
          data = { success: false, message: "招待IDが指定されていません" };
          break;
        }
        const { data: targetInv, error: targetInvErr } = await supabaseAdmin
          .from("org_invites")
          .select("id, role")
          .eq("id", inviteId)
          .eq("org_id", targetOrg.id)
          .maybeSingle();
        if (targetInvErr || !targetInv) {
          data = { success: false, message: "指定された招待コードが見つかりません" };
          break;
        }
        if (roleRank(normalizeDbRole(targetInv.role)) > roleRank(authRes.admin.role)) {
          data = {
            success: false,
            message: "自分の役割より上位の招待コードは操作できません",
          };
          break;
        }
        const { error: revErr } = await supabaseAdmin
          .from("org_invites")
          .update({ is_active: false })
          .eq("id", inviteId)
          .eq("org_id", targetOrg.id);
        if (revErr) {
          data = {
            success: false,
            message: `招待の無効化に失敗しました: ${revErr.message}`,
          };
          break;
        }
        await writeAuditLog(
          supabaseAdmin,
          targetOrg.id,
          authRes.admin.id,
          authRes.admin.display_name,
          "招待無効化",
          inviteId,
          "招待コードを無効化しました",
        );
        data = { success: true, message: "招待コードを無効化しました" };
        break;
      }

      case "getSignupOptions": {
        const inviteCode = String(params.inviteCode || "").trim();
        if (inviteCode) {
          const invRes = await findValidInvite(supabaseAdmin, inviteCode);
          if (!invRes.success) {
            data = invRes;
            break;
          }
          const locations = await getLocationNames(supabaseAdmin, invRes.org.id);
          const lineCfg = getLineConfig(invRes.org);
          data = {
            success: true,
            locations,
            googleClientId: getGoogleClientId(invRes.org),
            lineChannelId: lineCfg.channelId,
            orgId: invRes.org.id,
            orgSlug: invRes.org.slug,
            orgName: invRes.org.name,
            inviteCode: invRes.invite.code,
            inviteRole: invRes.invite.role,
            inviteRoleLabel: toRoleLabel(invRes.invite.role),
            defaultLocation: invRes.invite.default_location || "",
            defaultDepartment: invRes.invite.default_department || "",
          };
          break;
        }

        const lineCfg = getLineConfig(null);
        data = {
          success: true,
          locations: [],
          googleClientId: getGoogleClientId(null),
          lineChannelId: lineCfg.channelId,
        };
        break;
      }

      case "login": {
        const userId = String(params.userId || "").trim();
        const password = String(params.password || "");
        if (!userId || !password) {
          data = {
            success: false,
            message: "IDまたはパスワードを入力してください",
          };
          break;
        }

        if (requestedOrgSlug) {
          const org = await resolveOrg(supabaseAdmin, requestedOrgSlug, {
            allowDefaultFallback: requestedOrgSlug.toLowerCase() === "default",
          });
          if (!org) {
            data = {
              success: false,
              message: `農園コード「${requestedOrgSlug}」が見つかりません`,
            };
            break;
          }
          const { data: member } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("org_id", org.id)
            .eq("login_id", userId)
            .eq("is_active", true)
            .maybeSingle();

          const ok = member
            ? await verifyMemberPassword(supabaseAdmin, member.id, password)
            : false;
          if (!member || !ok) {
            // 開発者ロールの横断ログイン（各画面の自動ログイン維持にも使用）
            const devHit = await findActiveGlobalDeveloperByLogin(
              supabaseAdmin,
              userId,
              password,
            );
            if (devHit) {
              const session = await mintSessionForMember(
                supabaseAdmin,
                supabaseAnon,
                devHit.member,
              );
              await writeAuditLog(
                supabaseAdmin,
                org.id,
                devHit.member.id,
                devHit.member.display_name,
                "開発者横断ログイン",
                org.slug,
                `ホーム: ${devHit.org.slug} → 対象: ${org.slug}`,
              );
              data = buildLoginResponse(org, devHit.member, session, {
                homeOrgId: devHit.org.id,
                homeOrgSlug: devHit.org.slug,
                homeOrgName: devHit.org.name,
                isCrossOrg: devHit.org.id !== org.id,
                canSwitchOrg: true,
              });
              break;
            }
            data = {
              success: false,
              message: "IDまたはパスワードが正しくありません",
            };
            break;
          }
          const session = await mintSessionForMember(
            supabaseAdmin,
            supabaseAnon,
            member as MemberRow,
          );
          await writeAuditLog(
            supabaseAdmin,
            org.id,
            member.id,
            member.display_name,
            "ログイン",
            "システム",
            "Supabase認証ログイン成功",
          );
          const isDevSelf = normalizeDbRole(member.role) === "developer";
          data = buildLoginResponse(
            org,
            member as MemberRow,
            session,
            isDevSelf
              ? {
                  homeOrgId: org.id,
                  homeOrgSlug: org.slug,
                  homeOrgName: org.name,
                  isCrossOrg: false,
                  canSwitchOrg: true,
                }
              : {},
          );
          break;
        }

        // orgId未指定かつメールアドレス形式の場合：全有効農園から横断検索
        if (userId.includes("@")) {
          const { data: emailMembers } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .ilike("email", userId)
            .eq("is_active", true);

          const withOrgs = await attachActiveOrgsToMembers(
            supabaseAdmin,
            (emailMembers || []) as MemberRow[],
          );
          const verified: MemberWithOrg[] = [];
          for (const item of withOrgs) {
            if (
              await verifyMemberPassword(
                supabaseAdmin,
                item.member.id,
                password,
              )
            ) {
              verified.push(item);
            }
          }
          if (verified.length === 1) {
            const hit = verified[0];
            const session = await mintSessionForMember(
              supabaseAdmin,
              supabaseAnon,
              hit.member,
            );
            await writeAuditLog(
              supabaseAdmin,
              hit.org.id,
              hit.member.id,
              hit.member.display_name,
              "ログイン",
              "システム",
              "メール横断認証ログイン成功",
            );
            const isDevEmail = normalizeDbRole(hit.member.role) === "developer";
            data = buildLoginResponse(
              hit.org,
              hit.member,
              session,
              isDevEmail
                ? {
                    homeOrgId: hit.org.id,
                    homeOrgSlug: hit.org.slug,
                    homeOrgName: hit.org.name,
                    isCrossOrg: false,
                    canSwitchOrg: true,
                  }
                : {},
            );
            break;
          }
          if (verified.length > 1) {
            data = {
              success: true,
              status: "select_org",
              message: "複数の農園に所属しています。ログインする農園を選択してください。",
              orgs: buildOrgChoiceList(verified),
            };
            break;
          }
          data = {
            success: false,
            message: "メールアドレスまたはパスワードが正しくありません",
          };
          break;
        }

        // orgId未指定かつ非メールID：既存互換として default 組織で照合
        const defOrg = await resolveOrg(supabaseAdmin, "default", {
          allowDefaultFallback: true,
        });
        if (!defOrg) {
          data = {
            success: false,
            message: "農園コードを入力してログインしてください",
          };
          break;
        }
        const { data: member } = await supabaseAdmin
          .from("org_members")
          .select(
            "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
          )
          .eq("org_id", defOrg.id)
          .eq("login_id", userId)
          .eq("is_active", true)
          .maybeSingle();

        if (!member || !(await verifyMemberPassword(supabaseAdmin, member.id, password))) {
          data = {
            success: false,
            message: "IDまたはパスワードが正しくありません（他農園の場合は農園コードも入力してください）",
          };
          break;
        }
        const session = await mintSessionForMember(
          supabaseAdmin,
          supabaseAnon,
          member as MemberRow,
        );
        await writeAuditLog(
          supabaseAdmin,
          defOrg.id,
          member.id,
          member.display_name,
          "ログイン",
          "システム",
          "Supabase認証ログイン成功",
        );
        const isDevDef = normalizeDbRole(member.role) === "developer";
        data = buildLoginResponse(
          defOrg,
          member as MemberRow,
          session,
          isDevDef
            ? {
                homeOrgId: defOrg.id,
                homeOrgSlug: defOrg.slug,
                homeOrgName: defOrg.name,
                isCrossOrg: false,
                canSwitchOrg: true,
              }
            : {},
        );
        break;
      }

      case "signup": {
        const inviteCode = String(params.inviteCode || "").trim();
        if (!inviteCode) {
          data = {
            success: false,
            message:
              "招待コードが必要です。新しく農園を開設する場合は『新しい農園を開設』から登録してください。",
          };
          break;
        }

        const invRes = await findValidInvite(supabaseAdmin, inviteCode);
        if (!invRes.success) {
          data = invRes;
          break;
        }
        const org = invRes.org;
        const invite = invRes.invite;

        let googleProfile: Awaited<ReturnType<typeof verifyGoogleToken>> | null =
          null;
        if (params.googleAccessToken || params.googleIdToken) {
          try {
            googleProfile = await verifyGoogleToken(
              {
                accessToken: params.googleAccessToken,
                idToken: params.googleIdToken,
              },
              getGoogleClientId(org),
            );
          } catch (e) {
            data = {
              success: false,
              message: e instanceof Error ? e.message : String(e),
            };
            break;
          }
        }

        let lineProfile: Awaited<ReturnType<typeof verifyLineAuth>> | null =
          null;
        if (params.lineAccessToken) {
          try {
            lineProfile = await verifyLineAuth(
              { lineAccessToken: params.lineAccessToken },
              getLineConfig(org),
            );
          } catch (e) {
            data = {
              success: false,
              message: e instanceof Error ? e.message : String(e),
            };
            break;
          }
        }

        const userNameRaw = String(
          params.userName ||
            params.userId ||
            googleProfile?.name ||
            lineProfile?.name ||
            "",
        ).trim();
        const userId = String(
          params.userId || params.userName || userNameRaw || "",
        ).trim();
        let password = String(params.password || "");
        if (!password && (googleProfile || lineProfile)) {
          password = generateRandomSecret(lineProfile ? "l_" : "g_");
        }
        const location = String(
          params.location || invite.default_location || "",
        ).trim();
        const email = String(googleProfile?.email || params.email || "").trim();

        if (!userId || !password) {
          data = {
            success: false,
            message: "ユーザー名とパスワードを入力してください",
          };
          break;
        }
        if (!location) {
          data = { success: false, message: "拠点名を選択してください" };
          break;
        }
        if (!lineProfile && !email) {
          data = {
            success: false,
            message: "メールアドレスを入力してください",
          };
          break;
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          data = {
            success: false,
            message: "メールアドレスの形式が正しくありません",
          };
          break;
        }

        const memberRole: DbRole = normalizeDbRole(invite.role);

        const created = await createMemberRecord(supabaseAdmin, org, {
          loginId: userId,
          password,
          displayName: userNameRaw || userId,
          role: memberRole,
          department: invite.default_department || "",
          location,
          email,
          googleUid: googleProfile?.sub || "",
          lineUid: lineProfile?.lineUid || "",
        });
        if (!created.success) {
          data = created;
          break;
        }

        const consumed = await consumeInviteOrRollbackMember(
          supabaseAdmin,
          invite.code,
          created.member.id,
        );
        if (!consumed.success) {
          data = consumed;
          break;
        }

        const session = await mintSessionForMember(
          supabaseAdmin,
          supabaseAnon,
          created.member,
        );
        await writeAuditLog(
          supabaseAdmin,
          org.id,
          created.member.id,
          created.member.display_name,
          "サインアップ",
          "システム",
          `招待登録(${invite.code}): ${created.member.login_id} / 拠点:${location}`,
        );
        data = buildLoginResponse(org, created.member, session, {
          message: `${org.name} にアカウントを登録しました`,
        });
        break;
      }

      case "googleAuth": {
        const googleLinkUserId = String(params.linkUserId || "").trim();
        const googleLinkPassword = String(params.linkPassword || "");
        const inviteCode = String(params.inviteCode || "").trim();
        const explicitOrgSlug =
          requestedOrgSlug &&
          (requestedOrgSlug.toLowerCase() !== "default" ||
            params.strictOrg === true)
            ? requestedOrgSlug
            : "";

        let scopedOrg: OrgRow | null = null;
        if (explicitOrgSlug) {
          scopedOrg = await resolveOrg(supabaseAdmin, explicitOrgSlug, {
            allowDefaultFallback: false,
          });
          if (!scopedOrg) {
            data = {
              success: false,
              message: `農園コード「${explicitOrgSlug}」が見つかりません`,
            };
            break;
          }
        }

        let profile: Awaited<ReturnType<typeof verifyGoogleToken>>;
        try {
          profile = await verifyGoogleToken(
            params,
            getGoogleClientId(scopedOrg),
          );
        } catch (e) {
          data = {
            success: false,
            message: e instanceof Error ? e.message : String(e),
          };
          break;
        }

        // ログイン済みアカウントへのGoogle連携
        if (googleLinkUserId) {
          const bearerCtx = await resolveBearerOrgAndMember(
            req,
            supabaseAdmin,
            supabaseAnon,
          );
          let linkOrg = bearerCtx?.org || scopedOrg;
          if (!linkOrg) {
            linkOrg = await resolveOrg(supabaseAdmin, requestedOrgSlug || "default", {
              allowDefaultFallback: true,
            });
          }
          if (!linkOrg) {
            data = {
              success: false,
              message: "連携先の農園を確認できませんでした",
            };
            break;
          }

          const { data: members } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("org_id", linkOrg.id)
            .eq("is_active", true);

          let targetMember: MemberRow | null =
            bearerCtx && bearerCtx.member.login_id === googleLinkUserId
              ? bearerCtx.member
              : null;

          if (!targetMember && googleLinkPassword) {
            const found = ((members || []) as MemberRow[]).find(
              (m) => m.login_id === googleLinkUserId,
            );
            if (
              found &&
              (await verifyMemberPassword(supabaseAdmin, found.id, googleLinkPassword))
            ) {
              targetMember = found;
            }
          }

          if (!targetMember) {
            data = {
              success: false,
              message:
                "ログイン情報を確認できませんでした。いったんサインアウトして再ログインしてから、もう一度お試しください",
            };
            break;
          }

          const usedByOther = ((members || []) as MemberRow[]).find(
            (m) =>
              m.id !== targetMember!.id &&
              ((profile.sub && m.google_uid === profile.sub) ||
                (profile.email &&
                  String(m.email || "").toLowerCase() === profile.email)),
          );
          if (usedByOther) {
            data = {
              success: false,
              message:
                "このGoogleアカウントは、すでに別のアカウントに連携されています",
            };
            break;
          }

          const linkPatch: Record<string, string> = { google_uid: profile.sub };
          if (!targetMember.email && profile.email) {
            linkPatch.email = profile.email;
          }
          const { error: linkErr } = await supabaseAdmin
            .from("org_members")
            .update(linkPatch)
            .eq("id", targetMember.id);
          if (linkErr) {
            data = {
              success: false,
              message: `Google連携の保存に失敗しました: ${linkErr.message}`,
            };
            break;
          }
          const linkedMember: MemberRow = {
            ...targetMember,
            google_uid: profile.sub,
            email: targetMember.email || profile.email,
          };
          const session = await mintSessionForMember(
            supabaseAdmin,
            supabaseAnon,
            linkedMember,
          );
          await writeAuditLog(
            supabaseAdmin,
            linkOrg.id,
            linkedMember.id,
            linkedMember.display_name,
            "Google連携",
            "システム",
            `既存アカウントへGoogle連携 (${profile.email})`,
          );
          data = buildLoginResponse(linkOrg, linkedMember, session, {
            status: "linked",
            message: `Googleアカウント（${profile.email}）を連携しました`,
          });
          break;
        }

        // 招待コード指定がある場合：招待先農園で既存チェックまたは新規登録
        if (inviteCode) {
          const invRes = await findValidInvite(supabaseAdmin, inviteCode);
          if (!invRes.success) {
            data = invRes;
            break;
          }
          const invOrg = invRes.org;
          const invite = invRes.invite;

          const { data: orgMembers } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("org_id", invOrg.id)
            .eq("is_active", true);

          const memberList = (orgMembers || []) as MemberRow[];
          const already = memberList.find(
            (m) =>
              (profile.sub && m.google_uid === profile.sub) ||
              (profile.email &&
                String(m.email || "").toLowerCase() === profile.email),
          );
          if (already) {
            const patch: Record<string, string> = {};
            if (!already.google_uid && profile.sub) patch.google_uid = profile.sub;
            if (!already.email && profile.email) patch.email = profile.email;
            if (Object.keys(patch).length > 0) {
              await supabaseAdmin
                .from("org_members")
                .update(patch)
                .eq("id", already.id);
            }
            const session = await mintSessionForMember(
              supabaseAdmin,
              supabaseAnon,
              already,
            );
            data = buildLoginResponse(invOrg, already, session, {
              status: "logged_in",
            });
            break;
          }

          const location = String(
            params.location || invite.default_location || "",
          ).trim();
          const locations = await getLocationNames(supabaseAdmin, invOrg.id);
          if (location) {
            const existingIds = new Set(memberList.map((m) => m.login_id));
            const baseName = String(
              params.userName ||
                profile.name ||
                profile.email.split("@")[0] ||
                "user",
            ).trim();
            let candidateId = baseName;
            if (existingIds.has(candidateId) && !params.userName) {
              let seq = 2;
              while (existingIds.has(`${baseName}${seq}`)) seq++;
              candidateId = `${baseName}${seq}`;
            }
            const password =
              String(params.password || "") || generateRandomSecret("g_");
            const memberRole: DbRole = normalizeDbRole(invite.role);
            const created = await createMemberRecord(supabaseAdmin, invOrg, {
              loginId: candidateId,
              password,
              displayName: baseName,
              role: memberRole,
              department: invite.default_department || "",
              location,
              email: profile.email,
              googleUid: profile.sub,
            });
            if (!created.success) {
              data = {
                success: false,
                status: "needs_invite_signup",
                message: created.message,
                googleProfile: {
                  sub: profile.sub,
                  email: profile.email,
                  name: profile.name,
                  picture: profile.picture,
                },
                locations,
                orgSlug: invOrg.slug,
                orgName: invOrg.name,
                inviteCode: invite.code,
              };
              break;
            }
            const consumed = await consumeInviteOrRollbackMember(
              supabaseAdmin,
              invite.code,
              created.member.id,
            );
            if (!consumed.success) {
              data = consumed;
              break;
            }
            const session = await mintSessionForMember(
              supabaseAdmin,
              supabaseAnon,
              created.member,
            );
            await writeAuditLog(
              supabaseAdmin,
              invOrg.id,
              created.member.id,
              created.member.display_name,
              "サインアップ",
              "システム",
              `招待Google登録(${invite.code}): ${created.member.login_id}`,
            );
            data = buildLoginResponse(invOrg, created.member, session, {
              status: "registered",
              message: `${invOrg.name} にGoogleアカウントで参加登録しました`,
            });
            break;
          }

          data = {
            success: true,
            status: "needs_invite_signup",
            message:
              `Googleアカウントを確認しました。「${invOrg.name}」への参加のため拠点名を選択して登録を完了してください。`,
            googleProfile: {
              sub: profile.sub,
              email: profile.email,
              name: profile.name,
              picture: profile.picture,
            },
            locations,
            orgSlug: invOrg.slug,
            orgName: invOrg.name,
            inviteCode: invite.code,
          };
          break;
        }

        // 通常Googleログイン：scopedOrg指定があればその組織、なければ全有効農園を横断検索
        let candidateRows: MemberRow[] = [];
        if (scopedOrg) {
          const { data: rows } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("org_id", scopedOrg.id)
            .eq("is_active", true);
          candidateRows = (rows || []) as MemberRow[];
        } else {
          const { data: rowsByUid } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("google_uid", profile.sub)
            .eq("is_active", true);
          const { data: rowsByEmail } = profile.email
            ? await supabaseAdmin
                .from("org_members")
                .select(
                  "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
                )
                .ilike("email", profile.email)
                .eq("is_active", true)
            : { data: [] };
          const seen = new Set<string>();
          for (const r of [
            ...((rowsByUid || []) as MemberRow[]),
            ...((rowsByEmail || []) as MemberRow[]),
          ]) {
            if (!seen.has(r.id)) {
              seen.add(r.id);
              candidateRows.push(r);
            }
          }
        }

        const matchedMembers = candidateRows.filter(
          (m) =>
            (profile.sub && m.google_uid === profile.sub) ||
            (profile.email &&
              String(m.email || "").toLowerCase() === profile.email),
        );
        const withOrgs = scopedOrg
          ? matchedMembers.map((m) => ({ member: m, org: scopedOrg! }))
          : await attachActiveOrgsToMembers(supabaseAdmin, matchedMembers);

        if (withOrgs.length === 1) {
          const hit = withOrgs[0];
          const patch: Record<string, string> = {};
          if (!hit.member.google_uid && profile.sub) {
            patch.google_uid = profile.sub;
          }
          if (!hit.member.email && profile.email) {
            patch.email = profile.email;
          }
          if (Object.keys(patch).length > 0) {
            await supabaseAdmin
              .from("org_members")
              .update(patch)
              .eq("id", hit.member.id);
          }
          const session = await mintSessionForMember(
            supabaseAdmin,
            supabaseAnon,
            hit.member,
          );
          await writeAuditLog(
            supabaseAdmin,
            hit.org.id,
            hit.member.id,
            hit.member.display_name,
            "Googleログイン",
            "システム",
            `Google連携ログイン成功 (${profile.email})`,
          );
          const isDevG = normalizeDbRole(hit.member.role) === "developer";
          data = buildLoginResponse(
            hit.org,
            hit.member,
            session,
            {
              status: "logged_in",
              ...(isDevG
                ? {
                    homeOrgId: hit.org.id,
                    homeOrgSlug: hit.org.slug,
                    homeOrgName: hit.org.name,
                    isCrossOrg: false,
                    canSwitchOrg: true,
                  }
                : {}),
            },
          );
          break;
        }

        if (withOrgs.length > 1) {
          data = {
            success: true,
            status: "select_org",
            message:
              "複数の農園に所属しています。ログインする農園を選択してください。",
            orgs: buildOrgChoiceList(withOrgs),
            googleProfile: {
              sub: profile.sub,
              email: profile.email,
              name: profile.name,
              picture: profile.picture,
            },
          };
          break;
        }

        // scopedOrg 指定時に未一致ならグローバル開発者を横断検索
        if (scopedOrg) {
          const { data: devByUid } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("role", "developer")
            .eq("google_uid", profile.sub)
            .eq("is_active", true);
          const { data: devByEmail } = profile.email
            ? await supabaseAdmin
                .from("org_members")
                .select(
                  "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
                )
                .eq("role", "developer")
                .ilike("email", profile.email)
                .eq("is_active", true)
            : { data: [] };
          const seenDev = new Set<string>();
          const devCandidates: MemberRow[] = [];
          for (const r of [
            ...((devByUid || []) as MemberRow[]),
            ...((devByEmail || []) as MemberRow[]),
          ]) {
            if (!seenDev.has(r.id)) {
              seenDev.add(r.id);
              devCandidates.push(r);
            }
          }
          const devWithOrgs = await attachActiveOrgsToMembers(
            supabaseAdmin,
            devCandidates,
          );
          if (devWithOrgs.length === 1) {
            const hit = devWithOrgs[0];
            const session = await mintSessionForMember(
              supabaseAdmin,
              supabaseAnon,
              hit.member,
            );
            await writeAuditLog(
              supabaseAdmin,
              scopedOrg.id,
              hit.member.id,
              hit.member.display_name,
              "開発者横断Googleログイン",
              scopedOrg.slug,
              `ホーム: ${hit.org.slug} → 対象: ${scopedOrg.slug} (${profile.email})`,
            );
            data = buildLoginResponse(scopedOrg, hit.member, session, {
              status: "logged_in",
              homeOrgId: hit.org.id,
              homeOrgSlug: hit.org.slug,
              homeOrgName: hit.org.name,
              isCrossOrg: hit.org.id !== scopedOrg.id,
              canSwitchOrg: true,
            });
            break;
          }
        }

        data = {
          success: true,
          status: "needs_signup",
          message: scopedOrg
            ? `「${scopedOrg.name}」にはこのGoogleアカウントが登録されていません。招待コードで参加するか、新しい農園を開設してください。`
            : "登録済みのアカウントが見つかりません。「新しい農園を開設」または「招待コードで参加」から登録してください。",
          googleProfile: {
            sub: profile.sub,
            email: profile.email,
            name: profile.name,
            picture: profile.picture,
          },
          locations: [],
        };
        break;
      }

      case "lineAuth": {
        const linkUserId = String(params.linkUserId || "").trim();
        const linkPassword = String(params.linkPassword || "");
        const inviteCode = String(params.inviteCode || "").trim();
        const explicitOrgSlug =
          requestedOrgSlug &&
          (requestedOrgSlug.toLowerCase() !== "default" ||
            params.strictOrg === true)
            ? requestedOrgSlug
            : "";

        let scopedOrg: OrgRow | null = null;
        if (explicitOrgSlug) {
          scopedOrg = await resolveOrg(supabaseAdmin, explicitOrgSlug, {
            allowDefaultFallback: false,
          });
          if (!scopedOrg) {
            data = {
              success: false,
              message: `農園コード「${explicitOrgSlug}」が見つかりません`,
            };
            break;
          }
        }

        let profile: Awaited<ReturnType<typeof verifyLineAuth>>;
        try {
          profile = await verifyLineAuth(params, getLineConfig(scopedOrg));
        } catch (e) {
          data = {
            success: false,
            message: e instanceof Error ? e.message : String(e),
          };
          break;
        }

        if (linkUserId) {
          const bearerCtx = await resolveBearerOrgAndMember(
            req,
            supabaseAdmin,
            supabaseAnon,
          );
          let linkOrg = bearerCtx?.org || scopedOrg;
          if (!linkOrg) {
            linkOrg = await resolveOrg(supabaseAdmin, requestedOrgSlug || "default", {
              allowDefaultFallback: true,
            });
          }
          if (linkOrg) {
            let targetMember: MemberRow | null =
              bearerCtx && bearerCtx.member.login_id === linkUserId
                ? bearerCtx.member
                : null;

            if (!targetMember && linkPassword) {
              const { data: m } = await supabaseAdmin
                .from("org_members")
                .select(
                  "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
                )
                .eq("org_id", linkOrg.id)
                .eq("login_id", linkUserId)
                .eq("is_active", true)
                .maybeSingle();
              if (
                m &&
                (await verifyMemberPassword(supabaseAdmin, m.id, linkPassword))
              ) {
                targetMember = m as MemberRow;
              }
            }

            if (targetMember) {
              await supabaseAdmin
                .from("org_members")
                .update({ line_uid: profile.lineUid })
                .eq("id", targetMember.id);
              const session = await mintSessionForMember(
                supabaseAdmin,
                supabaseAnon,
                targetMember,
              );
              await writeAuditLog(
                supabaseAdmin,
                linkOrg.id,
                targetMember.id,
                targetMember.display_name,
                "LINE連携",
                "システム",
                `既存アカウントへLINE連携 (${profile.name})`,
              );
              data = buildLoginResponse(linkOrg, targetMember, session, {
                status: "linked",
                message: `LINEアカウント（${profile.name}）を連携しました`,
              });
              break;
            }
          }
        }

        // 招待コード指定がある場合：招待先農園で既存チェックまたは新規登録
        if (inviteCode) {
          const invRes = await findValidInvite(supabaseAdmin, inviteCode);
          if (!invRes.success) {
            data = invRes;
            break;
          }
          const invOrg = invRes.org;
          const invite = invRes.invite;

          const { data: matched } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("org_id", invOrg.id)
            .eq("line_uid", profile.lineUid)
            .eq("is_active", true)
            .maybeSingle();

          if (matched) {
            const session = await mintSessionForMember(
              supabaseAdmin,
              supabaseAnon,
              matched as MemberRow,
            );
            data = buildLoginResponse(invOrg, matched as MemberRow, session, {
              status: "logged_in",
            });
            break;
          }

          const location = String(
            params.location || invite.default_location || "",
          ).trim();
          const locations = await getLocationNames(supabaseAdmin, invOrg.id);
          if (location) {
            const { data: allM } = await supabaseAdmin
              .from("org_members")
              .select("login_id")
              .eq("org_id", invOrg.id);
            const existingIds = new Set(
              (allM || []).map((r) => String(r.login_id || "")),
            );
            const baseName = String(
              params.userName || profile.name || "user",
            ).trim();
            let candidateId = baseName;
            if (existingIds.has(candidateId) && !params.userName) {
              let seq = 2;
              while (existingIds.has(`${baseName}${seq}`)) seq++;
              candidateId = `${baseName}${seq}`;
            }
            const password =
              String(params.password || "") || generateRandomSecret("l_");
            const memberRole: DbRole = normalizeDbRole(invite.role);
            const created = await createMemberRecord(supabaseAdmin, invOrg, {
              loginId: candidateId,
              password,
              displayName: baseName,
              role: memberRole,
              department: invite.default_department || "",
              location,
              email: String(params.email || "").trim(),
              lineUid: profile.lineUid,
            });
            if (!created.success) {
              data = {
                success: false,
                status: "needs_invite_signup",
                message: created.message,
                lineProfile: {
                  lineUid: profile.lineUid,
                  name: profile.name,
                  picture: profile.picture,
                },
                lineAccessToken: profile.accessToken,
                locations,
                orgSlug: invOrg.slug,
                orgName: invOrg.name,
                inviteCode: invite.code,
              };
              break;
            }
            const consumed = await consumeInviteOrRollbackMember(
              supabaseAdmin,
              invite.code,
              created.member.id,
            );
            if (!consumed.success) {
              data = consumed;
              break;
            }
            const session = await mintSessionForMember(
              supabaseAdmin,
              supabaseAnon,
              created.member,
            );
            await writeAuditLog(
              supabaseAdmin,
              invOrg.id,
              created.member.id,
              created.member.display_name,
              "サインアップ",
              "システム",
              `招待LINE登録(${invite.code}): ${created.member.login_id}`,
            );
            data = buildLoginResponse(invOrg, created.member, session, {
              status: "registered",
              message: `${invOrg.name} にLINEアカウントで参加登録しました`,
            });
            break;
          }

          data = {
            success: true,
            status: "needs_invite_signup",
            message:
              `LINEアカウントを確認しました。「${invOrg.name}」への参加のため拠点名を選択して登録を完了してください。`,
            lineProfile: {
              lineUid: profile.lineUid,
              name: profile.name,
              picture: profile.picture,
            },
            lineAccessToken: profile.accessToken,
            locations,
            orgSlug: invOrg.slug,
            orgName: invOrg.name,
            inviteCode: invite.code,
          };
          break;
        }

        // 通常LINEログイン：scopedOrg指定があればその組織、なければ全有効農園を横断検索
        let matchedRows: MemberRow[] = [];
        if (scopedOrg) {
          const { data: m } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("org_id", scopedOrg.id)
            .eq("line_uid", profile.lineUid)
            .eq("is_active", true);
          matchedRows = (m || []) as MemberRow[];
        } else {
          const { data: m } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("line_uid", profile.lineUid)
            .eq("is_active", true);
          matchedRows = (m || []) as MemberRow[];
        }

        const withOrgs = scopedOrg
          ? matchedRows.map((m) => ({ member: m, org: scopedOrg! }))
          : await attachActiveOrgsToMembers(supabaseAdmin, matchedRows);

        if (withOrgs.length === 1) {
          const hit = withOrgs[0];
          const session = await mintSessionForMember(
            supabaseAdmin,
            supabaseAnon,
            hit.member,
          );
          await writeAuditLog(
            supabaseAdmin,
            hit.org.id,
            hit.member.id,
            hit.member.display_name,
            "LINEログイン",
            "システム",
            `LINE連携ログイン成功 (${profile.name})`,
          );
          const isDevL = normalizeDbRole(hit.member.role) === "developer";
          data = buildLoginResponse(
            hit.org,
            hit.member,
            session,
            {
              status: "logged_in",
              ...(isDevL
                ? {
                    homeOrgId: hit.org.id,
                    homeOrgSlug: hit.org.slug,
                    homeOrgName: hit.org.name,
                    isCrossOrg: false,
                    canSwitchOrg: true,
                  }
                : {}),
            },
          );
          break;
        }

        if (withOrgs.length > 1) {
          data = {
            success: true,
            status: "select_org",
            message:
              "複数の農園に所属しています。ログインする農園を選択してください。",
            orgs: buildOrgChoiceList(withOrgs),
            lineProfile: {
              lineUid: profile.lineUid,
              name: profile.name,
              picture: profile.picture,
            },
            lineAccessToken: profile.accessToken,
          };
          break;
        }

        // scopedOrg 指定時に未一致ならグローバル開発者を横断検索
        if (scopedOrg) {
          const { data: devLineRows } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("role", "developer")
            .eq("line_uid", profile.lineUid)
            .eq("is_active", true);
          const devWithOrgs = await attachActiveOrgsToMembers(
            supabaseAdmin,
            (devLineRows || []) as MemberRow[],
          );
          if (devWithOrgs.length === 1) {
            const hit = devWithOrgs[0];
            const session = await mintSessionForMember(
              supabaseAdmin,
              supabaseAnon,
              hit.member,
            );
            await writeAuditLog(
              supabaseAdmin,
              scopedOrg.id,
              hit.member.id,
              hit.member.display_name,
              "開発者横断LINEログイン",
              scopedOrg.slug,
              `ホーム: ${hit.org.slug} → 対象: ${scopedOrg.slug} (${profile.name})`,
            );
            data = buildLoginResponse(scopedOrg, hit.member, session, {
              status: "logged_in",
              homeOrgId: hit.org.id,
              homeOrgSlug: hit.org.slug,
              homeOrgName: hit.org.name,
              isCrossOrg: hit.org.id !== scopedOrg.id,
              canSwitchOrg: true,
            });
            break;
          }
        }

        data = {
          success: true,
          status: "needs_signup",
          message: scopedOrg
            ? `「${scopedOrg.name}」にはこのLINEアカウントが登録されていません。招待コードで参加するか、新しい農園を開設してください。`
            : "登録済みのアカウントが見つかりません。「新しい農園を開設」または「招待コードで参加」から登録してください。",
          lineProfile: {
            lineUid: profile.lineUid,
            name: profile.name,
            picture: profile.picture,
          },
          lineAccessToken: profile.accessToken,
          locations: [],
        };
        break;
      }

      case "changePassword": {
        const userId = String(params.userId || "").trim();
        const currentPassword = String(params.currentPassword || "");
        const newPassword = String(params.newPassword || "");
        if (!newPassword || newPassword.length < 4) {
          data = {
            success: false,
            message: "新しいパスワードは4文字以上で入力してください",
          };
          break;
        }

        const bearerCtx = await resolveBearerOrgAndMember(
          req,
          supabaseAdmin,
          supabaseAnon,
        );
        let targetOrg: OrgRow | null = bearerCtx?.org || null;
        if (!targetOrg) {
          targetOrg = await resolveOrg(
            supabaseAdmin,
            requestedOrgSlug || "default",
            { allowDefaultFallback: !requestedOrgSlug || requestedOrgSlug.toLowerCase() === "default" },
          );
        }
        if (!targetOrg) {
          data = { success: false, message: "指定された農園が見つかりません" };
          break;
        }

        let target: MemberRow | null = null;
        if (bearerCtx && (!userId || bearerCtx.member.login_id === userId)) {
          if (
            !currentPassword ||
            (await verifyMemberPassword(
              supabaseAdmin,
              bearerCtx.member.id,
              currentPassword,
            ))
          ) {
            target = bearerCtx.member;
          }
        } else if (userId && currentPassword) {
          const { data: m } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("org_id", targetOrg.id)
            .eq("login_id", userId)
            .eq("is_active", true)
            .maybeSingle();
          if (
            m &&
            (await verifyMemberPassword(supabaseAdmin, m.id, currentPassword))
          ) {
            target = m as MemberRow;
          }
        }

        if (!target) {
          data = {
            success: false,
            message: "現在のパスワードが正しくありません",
          };
          break;
        }

        const newHash = await hashPassword(newPassword);
        await supabaseAdmin.from("org_member_credentials").upsert({
          member_id: target.id,
          org_id: targetOrg.id,
          password_hash: newHash,
        });
        await writeAuditLog(
          supabaseAdmin,
          targetOrg.id,
          target.id,
          target.display_name,
          "パスワード変更",
          "システム",
          "パスワードを変更しました",
        );
        data = { success: true, message: "パスワードを変更しました" };
        break;
      }

      case "changeId": {
        const userId = String(params.userId || "").trim();
        const password = String(params.password || "");
        const newId = String(params.newId || "").trim();
        if (!newId) {
          data = { success: false, message: "新しいIDを入力してください" };
          break;
        }

        const bearerCtx = await resolveBearerOrgAndMember(
          req,
          supabaseAdmin,
          supabaseAnon,
        );
        let targetOrg: OrgRow | null = bearerCtx?.org || null;
        if (!targetOrg) {
          targetOrg = await resolveOrg(
            supabaseAdmin,
            requestedOrgSlug || "default",
            { allowDefaultFallback: !requestedOrgSlug || requestedOrgSlug.toLowerCase() === "default" },
          );
        }
        if (!targetOrg) {
          data = { success: false, message: "指定された農園が見つかりません" };
          break;
        }

        let target: MemberRow | null = null;
        if (bearerCtx && (!userId || bearerCtx.member.login_id === userId)) {
          if (
            !password ||
            (await verifyMemberPassword(
              supabaseAdmin,
              bearerCtx.member.id,
              password,
            ))
          ) {
            target = bearerCtx.member;
          }
        } else if (userId && password) {
          const { data: m } = await supabaseAdmin
            .from("org_members")
            .select(
              "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
            )
            .eq("org_id", targetOrg.id)
            .eq("login_id", userId)
            .eq("is_active", true)
            .maybeSingle();
          if (m && (await verifyMemberPassword(supabaseAdmin, m.id, password))) {
            target = m as MemberRow;
          }
        }

        if (!target) {
          data = {
            success: false,
            message: "現在のパスワードが正しくありません",
          };
          break;
        }

        const { data: dup } = await supabaseAdmin
          .from("org_members")
          .select("id")
          .eq("org_id", targetOrg.id)
          .eq("login_id", newId)
          .maybeSingle();
        if (dup) {
          data = {
            success: false,
            message: "指定された新しいIDは既に使用されています",
          };
          break;
        }

        await supabaseAdmin
          .from("org_members")
          .update({ login_id: newId })
          .eq("id", target.id);
        await writeAuditLog(
          supabaseAdmin,
          targetOrg.id,
          target.id,
          target.display_name,
          "ID変更",
          "システム",
          `ID変更: ${target.login_id} → ${newId}`,
        );
        data = { success: true, message: "IDを変更しました", userId: newId };
        break;
      }

      case "listUsersForAdmin": {
        const fallbackOrg = await resolveOrg(
          supabaseAdmin,
          requestedOrgSlug || "default",
          { allowDefaultFallback: !requestedOrgSlug || requestedOrgSlug.toLowerCase() === "default" },
        );
        const authRes = await verifyAdminCaller(
          req,
          supabaseAdmin,
          supabaseAnon,
          fallbackOrg,
          params,
        );
        if (!authRes.success) {
          data = authRes;
          break;
        }
        const targetOrg = authRes.org;
        const { data: rows } = await supabaseAdmin
          .from("org_members")
          .select("login_id, display_name, role, department, location")
          .eq("org_id", targetOrg.id)
          .eq("is_active", true);

        const users = (rows || []).map((r) => {
          const rawRole = normalizeDbRole(r.role);
          return {
            userId: r.login_id,
            userName: r.display_name,
            role: toUiRole(rawRole),
            rawRole,
            roleLabel: toRoleLabel(rawRole),
            dept: String(r.department || "").trim() || "未設定",
            location: String(r.location || "").trim(),
          };
        });
        users.sort((a, b) => {
          const diff = roleRank(b.rawRole) - roleRank(a.rawRole);
          if (diff !== 0) return diff;
          return String(a.userName || a.userId).localeCompare(
            String(b.userName || b.userId),
            "ja",
          );
        });
        const departments = await getDepartmentNames(
          supabaseAdmin,
          targetOrg.id,
        );
        const locations = await getLocationNames(supabaseAdmin, targetOrg.id);
        data = { success: true, users, departments, locations };
        break;
      }

      case "adminAddUser": {
        const fallbackOrg = await resolveOrg(
          supabaseAdmin,
          requestedOrgSlug || "default",
          { allowDefaultFallback: !requestedOrgSlug || requestedOrgSlug.toLowerCase() === "default" },
        );
        const authRes = await verifyAdminCaller(
          req,
          supabaseAdmin,
          supabaseAnon,
          fallbackOrg,
          params,
        );
        if (!authRes.success) {
          data = authRes;
          break;
        }
        const targetOrg = authRes.org;
        const requestedDbRole = toDbRole(
          String(params.rawRole || params.role || "worker"),
        );
        if (roleRank(requestedDbRole) > roleRank(authRes.admin.role)) {
          data = {
            success: false,
            message: "自分の役割より上位の役割は付与できません",
          };
          break;
        }
        const created = await createMemberRecord(supabaseAdmin, targetOrg, {
          loginId: String(params.userId || "").trim(),
          password: String(params.password || ""),
          displayName: String(params.userName || params.userId || "").trim(),
          role: requestedDbRole,
          department: String(params.dept || params.department || "").trim(),
          location: String(params.location || "").trim(),
        });
        if (!created.success) {
          data = created;
          break;
        }
        await writeAuditLog(
          supabaseAdmin,
          targetOrg.id,
          authRes.admin.id,
          authRes.admin.display_name,
          "ユーザー追加",
          created.member.login_id,
          `役割:${toRoleLabel(created.member.role)} / 名前:${created.member.display_name}`,
        );
        data = {
          success: true,
          message: "ユーザーを追加しました",
          name: created.member.display_name,
          role: toUiRole(created.member.role),
          rawRole: normalizeDbRole(created.member.role),
          userId: created.member.login_id,
          spreadsheetId: targetOrg.legacy_spreadsheet_id || targetOrg.id,
          orgId: targetOrg.id,
          orgSlug: targetOrg.slug,
          orgName: targetOrg.name,
        };
        break;
      }

      case "updateUserRole": {
        const fallbackOrg = await resolveOrg(
          supabaseAdmin,
          requestedOrgSlug || "default",
          { allowDefaultFallback: !requestedOrgSlug || requestedOrgSlug.toLowerCase() === "default" },
        );
        const authRes = await verifyAdminCaller(
          req,
          supabaseAdmin,
          supabaseAnon,
          fallbackOrg,
          params,
        );
        if (!authRes.success) {
          data = authRes;
          break;
        }
        const targetOrg = authRes.org;
        const targetUserId = String(params.targetUserId || "").trim();
        const rawInput = String(params.rawRole || params.newRole || "").trim();
        const rawLow = rawInput.toLowerCase();
        const validRoleInputs = [
          "developer", "開発者",
          "owner", "経営者", "オーナー",
          "admin", "管理者",
          "worker", "作業者", "作業員",
        ];
        if (!targetUserId) {
          data = { success: false, message: "対象ユーザーが指定されていません" };
          break;
        }
        if (!validRoleInputs.includes(rawInput) && !validRoleInputs.includes(rawLow)) {
          data = {
            success: false,
            message: "役割は「作業者」「管理者」「経営者」「開発者」のいずれかを指定してください",
          };
          break;
        }

        const { data: allMembers } = await supabaseAdmin
          .from("org_members")
          .select("id, login_id, display_name, role")
          .eq("org_id", targetOrg.id)
          .eq("is_active", true);

        const list = allMembers || [];
        const target = list.find((m) => m.login_id === targetUserId);
        if (!target) {
          data = { success: false, message: "対象ユーザーが見つかりません" };
          break;
        }
        const currentDbRole = normalizeDbRole(target.role);
        const nextDbRole = normalizeDbRole(rawInput);
        const actorRank = roleRank(authRes.admin.role);
        if (roleRank(currentDbRole) > actorRank) {
          data = {
            success: false,
            message: "上位の役割は変更できません",
          };
          break;
        }
        if (roleRank(nextDbRole) > actorRank) {
          data = {
            success: false,
            message: "自分の役割より上位の役割には変更できません",
          };
          break;
        }
        if (currentDbRole === nextDbRole) {
          data = {
            success: true,
            message: "役割は変更されていません",
            userId: targetUserId,
            userName: target.display_name,
            role: toUiRole(nextDbRole),
            rawRole: nextDbRole,
            roleLabel: toRoleLabel(nextDbRole),
          };
          break;
        }
        const adminCount = list.filter((m) => isAdminDbRole(m.role)).length;
        if (isAdminDbRole(currentDbRole) && !isAdminDbRole(nextDbRole) && adminCount <= 1) {
          data = {
            success: false,
            message: "最後の管理者は作業員に変更できません",
          };
          break;
        }

        await supabaseAdmin
          .from("org_members")
          .update({ role: nextDbRole })
          .eq("id", target.id);
        await writeAuditLog(
          supabaseAdmin,
          targetOrg.id,
          authRes.admin.id,
          authRes.admin.display_name,
          "役割変更",
          targetUserId,
          `${target.display_name}: ${toRoleLabel(currentDbRole)} → ${toRoleLabel(nextDbRole)}`,
        );
        data = {
          success: true,
          message: "役割を変更しました",
          userId: targetUserId,
          userName: target.display_name,
          role: toUiRole(nextDbRole),
          rawRole: nextDbRole,
          roleLabel: toRoleLabel(nextDbRole),
          previousRole: toUiRole(currentDbRole),
          previousRawRole: currentDbRole,
        };
        break;
      }

      case "listAccessibleOrganizations": {
        const bearerCtx = await resolveBearerOrgAndMember(
          req,
          supabaseAdmin,
          supabaseAnon,
          requestedOrgSlug || undefined,
        );
        if (!bearerCtx) {
          data = { success: false, message: "ログインが必要です" };
          break;
        }
        const devMember = bearerCtx.memberships.find(
          (m) => normalizeDbRole(m.role) === "developer",
        );
        if (devMember) {
          const homeWithOrg = (
            await attachActiveOrgsToMembers(supabaseAdmin, [devMember])
          )[0];
          const homeOrg = homeWithOrg?.org || bearerCtx.org;
          const [{ data: allOrgs, error: orgErr }, { data: allMemberOrgs }] =
            await Promise.all([
              supabaseAdmin
                .from("organizations")
                .select("id, slug, name, plan, created_at")
                .eq("is_active", true)
                .order("created_at", { ascending: true }),
              supabaseAdmin
                .from("org_members")
                .select("org_id")
                .eq("is_active", true),
            ]);
          if (orgErr) {
            data = {
              success: false,
              message: `カンパニー一覧の取得に失敗しました: ${orgErr.message}`,
            };
            break;
          }
          const countMap = new Map<string, number>();
          for (const row of allMemberOrgs || []) {
            const oid = String((row as Record<string, unknown>).org_id || "");
            if (!oid) continue;
            countMap.set(oid, (countMap.get(oid) || 0) + 1);
          }
          data = {
            success: true,
            canSwitchOrg: true,
            homeOrgId: homeOrg.id,
            homeOrgSlug: homeOrg.slug,
            homeOrgName: homeOrg.name,
            organizations: (allOrgs || []).map((o) => ({
              id: o.id,
              slug: o.slug,
              name: o.name,
              plan: o.plan || "free",
              memberCount: countMap.get(o.id) || 0,
              isHome: o.id === homeOrg.id,
              createdAt: o.created_at,
            })),
          };
          break;
        }

        const withOrgs = await attachActiveOrgsToMembers(
          supabaseAdmin,
          bearerCtx.memberships,
        );
        const organizations = withOrgs.map((item) => ({
          id: item.org.id,
          slug: item.org.slug,
          name: item.org.name,
          plan: item.org.plan || "free",
          memberCount: null,
          isHome: item.org.id === bearerCtx.org.id,
          createdAt: null,
        }));
        data = {
          success: true,
          canSwitchOrg: organizations.length > 1,
          homeOrgId: bearerCtx.org.id,
          homeOrgSlug: bearerCtx.org.slug,
          homeOrgName: bearerCtx.org.name,
          organizations,
        };
        break;
      }

      case "switchOrganization": {
        const bearerCtx = await resolveBearerOrgAndMember(
          req,
          supabaseAdmin,
          supabaseAnon,
        );
        if (!bearerCtx) {
          data = { success: false, message: "ログインが必要です" };
          break;
        }
        const targetKey = String(
          params.targetOrgId || params.orgId || params.orgSlug || "",
        ).trim();
        if (!targetKey) {
          data = {
            success: false,
            message: "切替先のカンパニーが指定されていません",
          };
          break;
        }
        const targetOrg = await resolveOrg(supabaseAdmin, targetKey, {
          allowDefaultFallback: false,
        });
        if (!targetOrg) {
          data = {
            success: false,
            message: "指定されたカンパニーが見つからないか無効です",
          };
          break;
        }
        const devMember = bearerCtx.memberships.find(
          (m) => normalizeDbRole(m.role) === "developer",
        );
        const directMember = bearerCtx.memberships.find(
          (m) => m.org_id === targetOrg.id,
        );
        if (!devMember && !directMember) {
          data = {
            success: false,
            message: "このカンパニーへ切り替えられる役割がありません",
          };
          break;
        }
        const activeMember = directMember || devMember!;
        const homeMember = devMember || bearerCtx.member;
        const homeWithOrg = (
          await attachActiveOrgsToMembers(supabaseAdmin, [homeMember])
        )[0];
        const homeOrg = homeWithOrg?.org || bearerCtx.org;
        const isDev = !!devMember;

        await writeAuditLog(
          supabaseAdmin,
          targetOrg.id,
          activeMember.id,
          activeMember.display_name,
          isDev && targetOrg.id !== homeOrg.id ? "開発者横断切替" : "カンパニー切替",
          targetOrg.slug,
          `${homeOrg.slug} → ${targetOrg.slug}`,
        );

        data = {
          success: true,
          orgId: targetOrg.id,
          orgSlug: targetOrg.slug,
          orgName: targetOrg.name,
          spreadsheetId: targetOrg.legacy_spreadsheet_id || targetOrg.id,
          homeOrgId: homeOrg.id,
          homeOrgSlug: homeOrg.slug,
          homeOrgName: homeOrg.name,
          isCrossOrg: targetOrg.id !== homeOrg.id,
          canSwitchOrg: isDev || bearerCtx.memberships.length > 1,
          userId: activeMember.login_id,
          name: activeMember.display_name,
          role: toUiRole(activeMember.role),
          rawRole: normalizeDbRole(activeMember.role),
          memberId: activeMember.id,
        };
        break;
      }

      case "developerCreateOrganization": {
        const bearerCtx = await resolveBearerOrgAndMember(
          req,
          supabaseAdmin,
          supabaseAnon,
        );
        if (!bearerCtx) {
          data = { success: false, message: "ログインが必要です" };
          break;
        }
        const devMember = bearerCtx.memberships.find(
          (m) => normalizeDbRole(m.role) === "developer",
        );
        if (!devMember) {
          data = { success: false, message: "開発者の役割が必要です" };
          break;
        }

        const orgName = String(params.orgName || "").trim();
        if (!orgName || orgName.length < 2 || orgName.length > 60) {
          data = {
            success: false,
            message: "カンパニー名は2〜60文字で入力してください",
          };
          break;
        }

        const requestedSlug = String(params.orgSlug || "")
          .trim()
          .toLowerCase();
        let orgSlug = "";
        if (requestedSlug) {
          if (!/^[a-z0-9][a-z0-9-]{2,30}[a-z0-9]$/.test(requestedSlug)) {
            data = {
              success: false,
              message:
                "カンパニーコードは4〜32文字の半角英小文字・数字・ハイフン（先頭末尾は英数字）で入力してください",
            };
            break;
          }
          if (RESERVED_ORG_SLUGS.has(requestedSlug)) {
            data = {
              success: false,
              message: `カンパニーコード「${requestedSlug}」は予約語のため使用できません`,
            };
            break;
          }
          const { data: slugDup } = await supabaseAdmin
            .from("organizations")
            .select("id")
            .eq("slug", requestedSlug)
            .maybeSingle();
          if (slugDup) {
            data = {
              success: false,
              message: `カンパニーコード「${requestedSlug}」は既に使用されています`,
            };
            break;
          }
          orgSlug = requestedSlug;
        } else {
          for (let i = 0; i < 8; i++) {
            const candidate = generateAutoOrgSlug();
            const { data: dup } = await supabaseAdmin
              .from("organizations")
              .select("id")
              .eq("slug", candidate)
              .maybeSingle();
            if (!dup) {
              orgSlug = candidate;
              break;
            }
          }
          if (!orgSlug) {
            data = {
              success: false,
              message:
                "カンパニーコードの自動生成に失敗しました。もう一度お試しください",
            };
            break;
          }
        }

        const initialLocationRaw =
          String(params.location || "").trim() || "メイン農場";
        const initialLocation = initialLocationRaw.slice(0, 60);
        const planRaw = String(params.plan || "free").trim().toLowerCase();
        const plan =
          planRaw === "standard" || planRaw === "pro" ? planRaw : "free";

        const { data: newOrgRow, error: orgInsErr } = await supabaseAdmin
          .from("organizations")
          .insert({
            slug: orgSlug,
            name: orgName,
            plan,
            max_storage_mb: 2048,
            settings: {},
            is_active: true,
          })
          .select(
            "id, slug, name, legacy_spreadsheet_id, plan, max_storage_mb, settings, is_active",
          )
          .single();

        if (orgInsErr || !newOrgRow) {
          data = {
            success: false,
            message: `カンパニーの作成に失敗しました: ${orgInsErr?.message || "db error"}`,
          };
          break;
        }

        const createdOrg = newOrgRow as OrgRow;
        try {
          await seedNewOrganizationMasters(
            supabaseAdmin,
            createdOrg.id,
            initialLocation,
          );
        } catch (seedErr) {
          await supabaseAdmin
            .from("organizations")
            .delete()
            .eq("id", createdOrg.id);
          data = {
            success: false,
            message:
              seedErr instanceof Error ? seedErr.message : String(seedErr),
          };
          break;
        }

        const homeWithOrg = (
          await attachActiveOrgsToMembers(supabaseAdmin, [devMember])
        )[0];
        const homeOrg = homeWithOrg?.org || bearerCtx.org;

        await writeAuditLog(
          supabaseAdmin,
          createdOrg.id,
          devMember.id,
          devMember.display_name,
          "開発者カンパニー新規作成",
          createdOrg.slug,
          `カンパニー名: ${createdOrg.name} / 初期拠点: ${initialLocation} / 作成元: ${homeOrg.slug}`,
        );

        data = {
          success: true,
          orgId: createdOrg.id,
          orgSlug: createdOrg.slug,
          orgName: createdOrg.name,
          plan: createdOrg.plan || "free",
          location: initialLocation,
          homeOrgId: homeOrg.id,
          homeOrgSlug: homeOrg.slug,
          homeOrgName: homeOrg.name,
          message: `新しいカンパニー「${createdOrg.name}」を作成しました`,
        };
        break;
      }

      case "createAppHandoff": {
        const bearerCtx = await resolveBearerOrgAndMember(
          req,
          supabaseAdmin,
          supabaseAnon,
          requestedOrgSlug,
        );
        if (!bearerCtx) {
          data = { success: false, message: "ログインが必要です" };
          break;
        }
        let targetOrg = bearerCtx.org;
        let activeMember = bearerCtx.member;
        const targetKey = String(
          params.targetOrgId || params.orgId || params.orgSlug || "",
        ).trim();
        if (targetKey) {
          const resolved = await resolveOrg(supabaseAdmin, targetKey, {
            allowDefaultFallback: false,
          });
          if (resolved) {
            const devMember = bearerCtx.memberships.find(
              (m) => normalizeDbRole(m.role) === "developer",
            );
            const directMember = bearerCtx.memberships.find(
              (m) => m.org_id === resolved.id,
            );
            if (!devMember && !directMember) {
              data = {
                success: false,
                message: "この農園へログイン引き継ぎできる役割がありません",
              };
              break;
            }
            targetOrg = resolved;
            activeMember = directMember || devMember!;
          }
        }
        const nowSec = Math.floor(Date.now() / 1000);
        const expiresIn = 90;
        const payload: AppHandoffPayload = {
          v: 1,
          mid: activeMember.id,
          oid: targetOrg.id,
          exp: nowSec + expiresIn,
          n: generateRandomSecret(""),
        };
        const code = await signAppHandoffToken(payload, serviceRoleKey);
        data = {
          success: true,
          code,
          expiresIn,
          orgSlug: targetOrg.slug,
          orgName: targetOrg.name,
          userName: activeMember.display_name,
        };
        break;
      }

      case "exchangeAppHandoff": {
        const code = String(params.code || "").trim();
        const nowSec = Math.floor(Date.now() / 1000);
        pruneConsumedHandoffNonces(nowSec);
        const payload = await verifyAppHandoffToken(code, serviceRoleKey);
        if (!payload || consumedHandoffNonces.has(payload.n)) {
          data = {
            success: false,
            message:
              "ログイン引き継ぎの有効期限が切れました。総合案内所からもう一度開いてください",
          };
          break;
        }
        const { data: memberRow } = await supabaseAdmin
          .from("org_members")
          .select(
            "id, org_id, auth_user_id, login_id, display_name, role, department, location, email, google_uid, line_uid, is_active",
          )
          .eq("id", payload.mid)
          .eq("is_active", true)
          .maybeSingle();
        const { data: targetOrgRow } = await supabaseAdmin
          .from("organizations")
          .select(
            "id, slug, name, legacy_spreadsheet_id, plan, max_storage_mb, settings, is_active",
          )
          .eq("id", payload.oid)
          .eq("is_active", true)
          .maybeSingle();
        if (!memberRow || !targetOrgRow) {
          data = {
            success: false,
            message: "アカウント情報が見つかりません",
          };
          break;
        }
        const member = memberRow as MemberRow;
        const targetOrg = targetOrgRow as OrgRow;
        const isDev = normalizeDbRole(member.role) === "developer";
        if (member.org_id !== targetOrg.id && !isDev) {
          data = {
            success: false,
            message: "この農園へアクセスできる役割がありません",
          };
          break;
        }
        consumedHandoffNonces.set(payload.n, payload.exp);
        const session = await mintSessionForMember(
          supabaseAdmin,
          supabaseAnon,
          member,
        );
        const extra: Record<string, unknown> = {};
        if (isDev) {
          let homeOrg = targetOrg;
          if (member.org_id !== targetOrg.id) {
            const { data: homeRow } = await supabaseAdmin
              .from("organizations")
              .select(
                "id, slug, name, legacy_spreadsheet_id, plan, max_storage_mb, settings, is_active",
              )
              .eq("id", member.org_id)
              .eq("is_active", true)
              .maybeSingle();
            if (homeRow) homeOrg = homeRow as OrgRow;
          }
          extra.homeOrgId = homeOrg.id;
          extra.homeOrgSlug = homeOrg.slug;
          extra.homeOrgName = homeOrg.name;
          extra.isCrossOrg = targetOrg.id !== homeOrg.id;
          extra.canSwitchOrg = true;
        }
        await writeAuditLog(
          supabaseAdmin,
          targetOrg.id,
          member.id,
          member.display_name,
          "アプリ間SSOログイン",
          "JMGuide",
          targetOrg.slug,
        );
        data = buildLoginResponse(targetOrg, member, session, extra);
        break;
      }

      default:
        return jsonResponse(
          req,
          { status: "error", message: `未知の操作です: ${action}` },
          400,
        );
    }

    return jsonResponse(req, { status: "success", data });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse(req, { status: "error", message }, 500);
  }
});
