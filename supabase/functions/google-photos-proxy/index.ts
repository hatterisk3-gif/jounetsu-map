import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { buildCorsHeaders, handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";

const PICKER_API_BASE = "https://photospicker.googleapis.com/v1";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v3/userinfo";
const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
const DEFAULT_GOOGLE_CLIENT_ID =
  "897816769504-n26f6sodn6bvoupptvn0jnqb3b3513li.apps.googleusercontent.com";
const MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
const SESSION_ID_RE = /^[A-Za-z0-9._:-]{1,256}$/;
const ALLOWED_MEDIA_HOST_RE = /^[a-z0-9-]+\.(googleusercontent\.com|googleapis\.com)$/i;

interface AuthContext {
  userId: string;
  memberId: string;
  orgId: string;
  memberEmail: string;
  supabaseAdmin: SupabaseClient;
}

interface StoredGoogleTokenRow {
  member_id: string;
  org_id: string;
  google_email: string;
  google_sub: string | null;
  scope: string;
  refresh_token_enc: string;
  refresh_token_iv: string;
  access_token_enc: string | null;
  access_token_iv: string | null;
  access_token_expires_at: string | null;
}

type ResolvedGoogleToken =
  | { accessToken: string; fromServer: boolean; googleEmail: string }
  | { needsAuth: true; reason: string };

function getEnvOrThrow(name: string): string {
  const val = Deno.env.get(name)?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

function getGoogleClientId(): string {
  return Deno.env.get("GOOGLE_CLIENT_ID")?.trim() || DEFAULT_GOOGLE_CLIENT_ID;
}

function getGoogleClientSecret(): string {
  return Deno.env.get("GOOGLE_CLIENT_SECRET")?.trim() || "";
}

function isServerOAuthEnabled(): boolean {
  return Boolean(getGoogleClientId() && getGoogleClientSecret());
}

function isMissingTokenTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as Record<string, unknown>;
  const code = String(e.code || "").trim();
  const msg = String(e.message || "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    (msg.includes("org_member_google_tokens") &&
      (msg.includes("does not exist") || msg.includes("schema cache")))
  );
}

function b64Encode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function b64Decode(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(): Promise<CryptoKey> {
  const secret =
    Deno.env.get("GOOGLE_TOKEN_ENC_KEY")?.trim() ||
    getEnvOrThrow("SUPABASE_SERVICE_ROLE_KEY");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("gphotos-token-v1:" + secret),
  );
  return await crypto.subtle.importKey(
    "raw",
    digest,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encryptSecret(plain: string): Promise<{ cipher: string; iv: string }> {
  const key = await deriveAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plain);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded,
  );
  return {
    cipher: b64Encode(new Uint8Array(encrypted)),
    iv: b64Encode(iv),
  };
}

async function decryptSecret(cipher: string, iv: string): Promise<string> {
  const key = await deriveAesKey();
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64Decode(iv) },
    key,
    b64Decode(cipher),
  );
  return new TextDecoder().decode(decrypted);
}

async function authorizeUser(
  req: Request,
): Promise<{ error: string; status: 401 | 403 } | AuthContext> {
  const supabaseUrl = getEnvOrThrow("SUPABASE_URL");
  const supabaseAnonKey = getEnvOrThrow("SUPABASE_ANON_KEY");
  const serviceRoleKey = getEnvOrThrow("SUPABASE_SERVICE_ROLE_KEY");

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return { error: "認証トークンが必要です", status: 401 as const };
  }

  const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: userErr } = await supabaseUser.auth.getUser(token);
  if (userErr || !userData?.user) {
    return { error: "認証セッションが無効です", status: 401 as const };
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
  const { data: memberships, error: memErr } = await supabaseAdmin
    .from("org_members")
    .select("id, org_id, email")
    .eq("auth_user_id", userData.user.id)
    .eq("is_active", true)
    .limit(1);

  if (memErr || !memberships || !memberships.length) {
    return { error: "有効な所属組織が見つかりません", status: 403 as const };
  }

  const member = memberships[0] as { id: string; org_id: string; email: string | null };
  return {
    userId: userData.user.id,
    memberId: member.id,
    orgId: member.org_id,
    memberEmail: String(member.email || "").trim().toLowerCase(),
    supabaseAdmin,
  };
}

function validateSessionId(raw: unknown): string | null {
  const sid = String(raw || "").trim();
  return SESSION_ID_RE.test(sid) ? sid : null;
}

function validateAndBuildDownloadUrl(raw: unknown): string | null {
  const s = String(raw || "").trim();
  if (!s || s.length > 4096) return null;
  let parsed: URL;
  try {
    parsed = new URL(s);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (!ALLOWED_MEDIA_HOST_RE.test(parsed.hostname)) return null;

  if (!parsed.search && !/=[a-z0-9-]+$/i.test(parsed.pathname)) {
    return `${s}=w2048-h2048`;
  }
  return s;
}

async function parseUpstreamJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text().catch(() => "");
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : { raw: text };
  } catch {
    return { raw: text.slice(0, 500) };
  }
}

function googleErrorResponse(req: Request, message: string, res: Response, data: Record<string, unknown>) {
  // Google側の401等をそのまま401で返すとフロントがSupabaseセッション切れと誤認するため502で返す
  const googleErrObj = (data?.error && typeof data.error === "object")
    ? (data.error as Record<string, unknown>)
    : null;
  const googleMsg = String(
    googleErrObj?.message || data?.error_description || data?.error || data?.raw || "",
  ).trim();
  return jsonResponse(
    req,
    {
      error: googleMsg ? `${message}: ${googleMsg}` : message,
      googleStatus: res.status,
      googleError: data?.error ?? data,
    },
    502,
  );
}

async function refreshStoredMemberToken(
  auth: AuthContext,
  row: StoredGoogleTokenRow,
): Promise<ResolvedGoogleToken> {
  if (!isServerOAuthEnabled()) {
    return { needsAuth: true, reason: "server_oauth_disabled" };
  }

  let refreshToken = "";
  try {
    refreshToken = await decryptSecret(row.refresh_token_enc, row.refresh_token_iv);
  } catch {
    await auth.supabaseAdmin
      .from("org_member_google_tokens")
      .delete()
      .eq("member_id", auth.memberId);
    return { needsAuth: true, reason: "token_corrupted" };
  }

  if (!refreshToken) {
    return { needsAuth: true, reason: "not_linked" };
  }

  const form = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: getGoogleClientId(),
    client_secret: getGoogleClientSecret(),
    refresh_token: refreshToken,
  });

  const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  const data = await parseUpstreamJson(res);

  if (!res.ok) {
    const errCode = String(data?.error || "").trim().toLowerCase();
    if (errCode === "invalid_grant" || res.status === 400 || res.status === 401) {
      if (errCode === "invalid_grant") {
        await auth.supabaseAdmin
          .from("org_member_google_tokens")
          .delete()
          .eq("member_id", auth.memberId);
      }
      return { needsAuth: true, reason: "token_revoked" };
    }
    throw new Error(
      `Googleトークンの更新に失敗しました (${res.status}): ${String(data?.error_description || data?.error || "")}`,
    );
  }

  const accessToken = String(data.access_token || "").trim();
  if (!accessToken) {
    return { needsAuth: true, reason: "token_missing" };
  }

  const expiresInSec = Math.max(60, Number(data.expires_in) || 3500);
  const expiresAtIso = new Date(Date.now() + expiresInSec * 1000).toISOString();
  const encAccess = await encryptSecret(accessToken);

  const patch: Record<string, unknown> = {
    access_token_enc: encAccess.cipher,
    access_token_iv: encAccess.iv,
    access_token_expires_at: expiresAtIso,
  };
  const rotatedRefresh = String(data.refresh_token || "").trim();
  if (rotatedRefresh) {
    const encRefresh = await encryptSecret(rotatedRefresh);
    patch.refresh_token_enc = encRefresh.cipher;
    patch.refresh_token_iv = encRefresh.iv;
  }

  await auth.supabaseAdmin
    .from("org_member_google_tokens")
    .update(patch)
    .eq("member_id", auth.memberId);

  return {
    accessToken,
    fromServer: true,
    googleEmail: String(row.google_email || "").trim(),
  };
}

async function resolveMemberGoogleAccessToken(
  auth: AuthContext,
  body: Record<string, unknown>,
  forceRefresh = false,
): Promise<ResolvedGoogleToken> {
  const clientToken = String(body.googleAccessToken || "").trim();
  if (!forceRefresh && clientToken) {
    if (clientToken.length > 4096) {
      throw new Error("Googleアクセストークンの形式が不正です");
    }
    return { accessToken: clientToken, fromServer: false, googleEmail: "" };
  }

  const { data: row, error } = await auth.supabaseAdmin
    .from("org_member_google_tokens")
    .select(
      "member_id, org_id, google_email, google_sub, scope, refresh_token_enc, refresh_token_iv, access_token_enc, access_token_iv, access_token_expires_at",
    )
    .eq("member_id", auth.memberId)
    .maybeSingle();

  if (error) {
    if (isMissingTokenTableError(error)) {
      return { needsAuth: true, reason: "migration_required" };
    }
    throw new Error(`Google連携情報の取得に失敗しました: ${error.message}`);
  }
  if (!row) {
    return { needsAuth: true, reason: "not_linked" };
  }

  const typedRow = row as StoredGoogleTokenRow;
  if (
    !forceRefresh &&
    typedRow.access_token_enc &&
    typedRow.access_token_iv &&
    typedRow.access_token_expires_at
  ) {
    const expMs = Date.parse(typedRow.access_token_expires_at);
    if (Number.isFinite(expMs) && expMs > Date.now() + 120_000) {
      try {
        const cachedAccess = await decryptSecret(
          typedRow.access_token_enc,
          typedRow.access_token_iv,
        );
        if (cachedAccess) {
          return {
            accessToken: cachedAccess,
            fromServer: true,
            googleEmail: String(typedRow.google_email || "").trim(),
          };
        }
      } catch {
        // 復号失敗時は refresh_token での再取得へフォールバック
      }
    }
  }

  return await refreshStoredMemberToken(auth, typedRow);
}

function needsAuthResponse(req: Request, reason: string) {
  return jsonResponse(
    req,
    {
      error: "Googleフォトのアカウント連携が必要です",
      needsAuth: true,
      reason,
      serverOAuthEnabled: isServerOAuthEnabled(),
    },
    409,
  );
}

async function fetchPickerWithAutoRefresh(
  auth: AuthContext,
  body: Record<string, unknown>,
  resolved: Extract<ResolvedGoogleToken, { accessToken: string }>,
  url: string,
  init: RequestInit,
): Promise<{ res: Response; token: Extract<ResolvedGoogleToken, { accessToken: string }> } | { needsAuthReason: string }> {
  const headers1 = new Headers(init.headers || {});
  headers1.set("Authorization", `Bearer ${resolved.accessToken}`);
  const res1 = await fetch(url, { ...init, headers: headers1 });

  if (res1.status === 401 && resolved.fromServer) {
    await res1.body?.cancel().catch(() => {});
    const refreshed = await resolveMemberGoogleAccessToken(auth, body, true);
    if ("needsAuth" in refreshed) {
      return { needsAuthReason: refreshed.reason };
    }
    const headers2 = new Headers(init.headers || {});
    headers2.set("Authorization", `Bearer ${refreshed.accessToken}`);
    const res2 = await fetch(url, { ...init, headers: headers2 });
    return { res: res2, token: refreshed };
  }

  return { res: res1, token: resolved };
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return jsonResponse(req, { error: "Method not allowed" }, 405);
  }

  try {
    const auth = await authorizeUser(req);
    if ("error" in auth) {
      return jsonResponse(req, { error: auth.error }, auth.status);
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse(req, { error: "不正なJSONリクエストです" }, 400);
    }
    const bodyObj = body as Record<string, unknown>;
    const op = String(bodyObj.op || "").trim();

    if (op === "status") {
      const { data: row, error } = await auth.supabaseAdmin
        .from("org_member_google_tokens")
        .select("google_email, scope, updated_at")
        .eq("member_id", auth.memberId)
        .maybeSingle();

      if (error) {
        if (isMissingTokenTableError(error)) {
          return jsonResponse(
            req,
            {
              serverOAuthEnabled: false,
              linked: false,
              googleEmail: "",
              memberEmail: auth.memberEmail,
              migrationRequired: true,
            },
            200,
          );
        }
        throw new Error(`Google連携状態の確認に失敗しました: ${error.message}`);
      }

      return jsonResponse(
        req,
        {
          serverOAuthEnabled: isServerOAuthEnabled(),
          linked: Boolean(row),
          googleEmail: row ? String(row.google_email || "").trim() : "",
          memberEmail: auth.memberEmail,
        },
        200,
      );
    }

    if (op === "link_code") {
      if (!isServerOAuthEnabled()) {
        return jsonResponse(
          req,
          {
            error:
              "サーバー側Google自動ログインが未設定です（Supabase Secrets に GOOGLE_CLIENT_SECRET を設定してください）",
            code: "GOOGLE_CLIENT_SECRET_MISSING",
          },
          503,
        );
      }
      const code = String(bodyObj.code || "").trim();
      if (!code || code.length > 4096) {
        return jsonResponse(req, { error: "Google認可コードが必要です" }, 400);
      }

      const form = new URLSearchParams({
        code,
        client_id: getGoogleClientId(),
        client_secret: getGoogleClientSecret(),
        redirect_uri: "postmessage",
        grant_type: "authorization_code",
      });

      const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      });
      const tokenData = await parseUpstreamJson(tokenRes);
      if (!tokenRes.ok) {
        return googleErrorResponse(req, "Googleアカウントの連携に失敗しました", tokenRes, tokenData);
      }

      const accessToken = String(tokenData.access_token || "").trim();
      if (!accessToken) {
        return jsonResponse(req, { error: "Googleアクセストークンを取得できませんでした" }, 502);
      }

      let googleEmail = "";
      let googleSub = "";
      try {
        const uiRes = await fetch(GOOGLE_USERINFO_ENDPOINT, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (uiRes.ok) {
          const ui = await parseUpstreamJson(uiRes);
          googleEmail = String(ui.email || "").trim().toLowerCase();
          googleSub = String(ui.sub || "").trim();
        }
      } catch {
        // userinfo 取得失敗は非致命的
      }

      let refreshEnc: { cipher: string; iv: string } | null = null;
      const newRefreshToken = String(tokenData.refresh_token || "").trim();
      if (newRefreshToken) {
        refreshEnc = await encryptSecret(newRefreshToken);
      } else {
        const { data: existing, error: exErr } = await auth.supabaseAdmin
          .from("org_member_google_tokens")
          .select("refresh_token_enc, refresh_token_iv, google_email")
          .eq("member_id", auth.memberId)
          .maybeSingle();

        if (exErr && isMissingTokenTableError(exErr)) {
          return jsonResponse(
            req,
            { error: "DBマイグレーション（0010_member_google_tokens.sql）の適用が必要です" },
            503,
          );
        }
        const exEmail = String(existing?.google_email || "").trim().toLowerCase();
        if (
          existing?.refresh_token_enc &&
          existing?.refresh_token_iv &&
          (!exEmail || !googleEmail || exEmail === googleEmail)
        ) {
          refreshEnc = {
            cipher: String(existing.refresh_token_enc),
            iv: String(existing.refresh_token_iv),
          };
          if (!googleEmail && exEmail) {
            googleEmail = exEmail;
          }
        } else {
          return jsonResponse(
            req,
            {
              error:
                "自動ログイン用トークンを取得できませんでした。許可画面で「許可」を押して再度お試しください。",
              needsConsent: true,
            },
            400,
          );
        }
      }

      const encAccess = await encryptSecret(accessToken);
      const expiresInSec = Math.max(60, Number(tokenData.expires_in) || 3500);
      const expiresAtIso = new Date(Date.now() + expiresInSec * 1000).toISOString();

      const { error: upsertErr } = await auth.supabaseAdmin
        .from("org_member_google_tokens")
        .upsert(
          {
            member_id: auth.memberId,
            org_id: auth.orgId,
            google_email: googleEmail,
            google_sub: googleSub || null,
            scope: String(tokenData.scope || "").trim(),
            refresh_token_enc: refreshEnc.cipher,
            refresh_token_iv: refreshEnc.iv,
            access_token_enc: encAccess.cipher,
            access_token_iv: encAccess.iv,
            access_token_expires_at: expiresAtIso,
          },
          { onConflict: "member_id" },
        );

      if (upsertErr) {
        if (isMissingTokenTableError(upsertErr)) {
          return jsonResponse(
            req,
            { error: "DBマイグレーション（0010_member_google_tokens.sql）の適用が必要です" },
            503,
          );
        }
        throw new Error(`Google連携の保存に失敗しました: ${upsertErr.message}`);
      }

      return jsonResponse(
        req,
        {
          linked: true,
          googleEmail,
          serverOAuthEnabled: true,
        },
        200,
      );
    }

    if (op === "unlink") {
      const { data: existing, error: selErr } = await auth.supabaseAdmin
        .from("org_member_google_tokens")
        .select("refresh_token_enc, refresh_token_iv")
        .eq("member_id", auth.memberId)
        .maybeSingle();

      if (selErr && !isMissingTokenTableError(selErr)) {
        throw new Error(`Google連携情報の取得に失敗しました: ${selErr.message}`);
      }

      if (existing?.refresh_token_enc && existing?.refresh_token_iv) {
        try {
          const rt = await decryptSecret(
            String(existing.refresh_token_enc),
            String(existing.refresh_token_iv),
          );
          if (rt) {
            await fetch(GOOGLE_REVOKE_ENDPOINT, {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({ token: rt }).toString(),
            }).catch(() => {});
          }
        } catch {
          // 失効呼び出し失敗時も DB 削除は続行
        }
      }

      if (!selErr) {
        await auth.supabaseAdmin
          .from("org_member_google_tokens")
          .delete()
          .eq("member_id", auth.memberId);
      }

      return jsonResponse(req, { ok: true, linked: false }, 200);
    }

    let resolved = await resolveMemberGoogleAccessToken(auth, bodyObj, false);
    if ("needsAuth" in resolved) {
      return needsAuthResponse(req, resolved.reason);
    }

    if (op === "create_session") {
      const rawMax = Number(bodyObj.maxItemCount);
      const reqPayload: Record<string, unknown> = {};
      if (Number.isFinite(rawMax) && rawMax >= 1) {
        const clamped = Math.min(50, Math.floor(rawMax));
        reqPayload.pickingConfig = { maxItemCount: String(clamped) };
      }

      const fetched = await fetchPickerWithAutoRefresh(
        auth,
        bodyObj,
        resolved,
        `${PICKER_API_BASE}/sessions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(reqPayload),
        },
      );
      if ("needsAuthReason" in fetched) {
        return needsAuthResponse(req, fetched.needsAuthReason);
      }
      resolved = fetched.token;
      const data = await parseUpstreamJson(fetched.res);
      if (!fetched.res.ok) {
        return googleErrorResponse(req, "Googleフォト選択画面の作成に失敗しました", fetched.res, data);
      }
      if (resolved.googleEmail && !data.googleEmail) {
        data.googleEmail = resolved.googleEmail;
      }
      return jsonResponse(req, data, 200);
    }

    if (op === "get_session") {
      const sessionId = validateSessionId(bodyObj.sessionId);
      if (!sessionId) {
        return jsonResponse(req, { error: "不正な sessionId です" }, 400);
      }
      const fetched = await fetchPickerWithAutoRefresh(
        auth,
        bodyObj,
        resolved,
        `${PICKER_API_BASE}/sessions/${encodeURIComponent(sessionId)}`,
        { method: "GET" },
      );
      if ("needsAuthReason" in fetched) {
        return needsAuthResponse(req, fetched.needsAuthReason);
      }
      const data = await parseUpstreamJson(fetched.res);
      if (!fetched.res.ok) {
        return googleErrorResponse(req, "Googleフォト選択状態の確認に失敗しました", fetched.res, data);
      }
      return jsonResponse(req, data, 200);
    }

    if (op === "list_items") {
      const sessionId = validateSessionId(bodyObj.sessionId);
      if (!sessionId) {
        return jsonResponse(req, { error: "不正な sessionId です" }, 400);
      }
      const mediaItems: unknown[] = [];
      let pageToken = "";
      for (let page = 0; page < 3; page++) {
        let url = `${PICKER_API_BASE}/mediaItems?sessionId=${encodeURIComponent(sessionId)}&pageSize=50`;
        if (pageToken) {
          url += `&pageToken=${encodeURIComponent(pageToken)}`;
        }
        const fetched = await fetchPickerWithAutoRefresh(
          auth,
          bodyObj,
          resolved,
          url,
          { method: "GET" },
        );
        if ("needsAuthReason" in fetched) {
          return needsAuthResponse(req, fetched.needsAuthReason);
        }
        resolved = fetched.token;
        const data = await parseUpstreamJson(fetched.res);
        if (!fetched.res.ok) {
          return googleErrorResponse(req, "選択した写真一覧の取得に失敗しました", fetched.res, data);
        }
        const items = Array.isArray(data.mediaItems) ? data.mediaItems : [];
        for (const item of items) {
          if (mediaItems.length >= 50) break;
          mediaItems.push(item);
        }
        pageToken = typeof data.nextPageToken === "string" ? data.nextPageToken : "";
        if (!pageToken || mediaItems.length >= 50) break;
      }
      return jsonResponse(req, { mediaItems }, 200);
    }

    if (op === "delete_session") {
      const sessionId = validateSessionId(bodyObj.sessionId);
      if (!sessionId) {
        return jsonResponse(req, { error: "不正な sessionId です" }, 400);
      }
      const fetched = await fetchPickerWithAutoRefresh(
        auth,
        bodyObj,
        resolved,
        `${PICKER_API_BASE}/sessions/${encodeURIComponent(sessionId)}`,
        { method: "DELETE" },
      );
      if ("needsAuthReason" in fetched) {
        return jsonResponse(req, { ok: true }, 200);
      }
      if (!fetched.res.ok && fetched.res.status !== 404) {
        const data = await parseUpstreamJson(fetched.res);
        return googleErrorResponse(req, "Googleフォトセッションの終了に失敗しました", fetched.res, data);
      }
      return jsonResponse(req, { ok: true }, 200);
    }

    if (op === "download") {
      const downloadUrl = validateAndBuildDownloadUrl(bodyObj.baseUrl);
      if (!downloadUrl) {
        return jsonResponse(req, { error: "不正な画像URLです" }, 400);
      }
      const fetched = await fetchPickerWithAutoRefresh(
        auth,
        bodyObj,
        resolved,
        downloadUrl,
        { method: "GET" },
      );
      if ("needsAuthReason" in fetched) {
        return needsAuthResponse(req, fetched.needsAuthReason);
      }
      const res = fetched.res;
      if (!res.ok) {
        const data = await parseUpstreamJson(res);
        return googleErrorResponse(req, "Googleフォトからの画像取得に失敗しました", res, data);
      }

      const contentType = String(res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!contentType.startsWith("image/")) {
        return jsonResponse(req, { error: "画像以外のファイルは取り込めません", contentType }, 400);
      }
      const clHeader = Number(res.headers.get("content-length"));
      if (Number.isFinite(clHeader) && clHeader > MAX_DOWNLOAD_BYTES) {
        return jsonResponse(req, { error: "画像サイズが大きすぎます（上限15MB）" }, 413);
      }

      const buf = await res.arrayBuffer();
      if (buf.byteLength > MAX_DOWNLOAD_BYTES) {
        return jsonResponse(req, { error: "画像サイズが大きすぎます（上限15MB）" }, 413);
      }

      return new Response(buf, {
        status: 200,
        headers: {
          ...buildCorsHeaders(req),
          "Content-Type": contentType,
          "Cache-Control": "no-store",
        },
      });
    }

    return jsonResponse(req, { error: `未対応の操作です: ${op}` }, 400);
  } catch (err) {
    console.error("google-photos-proxy error:", err);
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : "サーバーエラーが発生しました" },
      500,
    );
  }
});
