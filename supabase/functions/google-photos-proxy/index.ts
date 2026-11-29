import { createClient } from "npm:@supabase/supabase-js@2";
import { buildCorsHeaders, handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";

const PICKER_API_BASE = "https://photospicker.googleapis.com/v1";
const MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
const SESSION_ID_RE = /^[A-Za-z0-9._:-]{1,256}$/;
const ALLOWED_MEDIA_HOST_RE = /^[a-z0-9-]+\.(googleusercontent\.com|googleapis\.com)$/i;

function getEnvOrThrow(name: string): string {
  const val = Deno.env.get(name)?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

async function authorizeUser(req: Request) {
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
    .select("id")
    .eq("auth_user_id", userData.user.id)
    .eq("is_active", true)
    .limit(1);

  if (memErr || !memberships || !memberships.length) {
    return { error: "有効な所属組織が見つかりません", status: 403 as const };
  }

  return { userId: userData.user.id };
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
  const googleMsg = String(googleErrObj?.message || data?.raw || "").trim();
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

    const op = String((body as Record<string, unknown>).op || "").trim();
    const googleAccessToken = String((body as Record<string, unknown>).googleAccessToken || "").trim();
    if (!googleAccessToken || googleAccessToken.length > 4096) {
      return jsonResponse(req, { error: "Googleアクセストークンが必要です" }, 400);
    }

    if (op === "create_session") {
      const rawMax = Number((body as Record<string, unknown>).maxItemCount);
      const reqPayload: Record<string, unknown> = {};
      if (Number.isFinite(rawMax) && rawMax >= 1) {
        const clamped = Math.min(50, Math.floor(rawMax));
        reqPayload.pickingConfig = { maxItemCount: String(clamped) };
      }

      const res = await fetch(`${PICKER_API_BASE}/sessions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${googleAccessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(reqPayload),
      });
      const data = await parseUpstreamJson(res);
      if (!res.ok) {
        return googleErrorResponse(req, "Googleフォト選択画面の作成に失敗しました", res, data);
      }
      return jsonResponse(req, data, 200);
    }

    if (op === "get_session") {
      const sessionId = validateSessionId((body as Record<string, unknown>).sessionId);
      if (!sessionId) {
        return jsonResponse(req, { error: "不正な sessionId です" }, 400);
      }
      const res = await fetch(`${PICKER_API_BASE}/sessions/${encodeURIComponent(sessionId)}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${googleAccessToken}`,
        },
      });
      const data = await parseUpstreamJson(res);
      if (!res.ok) {
        return googleErrorResponse(req, "Googleフォト選択状態の確認に失敗しました", res, data);
      }
      return jsonResponse(req, data, 200);
    }

    if (op === "list_items") {
      const sessionId = validateSessionId((body as Record<string, unknown>).sessionId);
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
        const res = await fetch(url, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${googleAccessToken}`,
          },
        });
        const data = await parseUpstreamJson(res);
        if (!res.ok) {
          return googleErrorResponse(req, "選択した写真一覧の取得に失敗しました", res, data);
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
      const sessionId = validateSessionId((body as Record<string, unknown>).sessionId);
      if (!sessionId) {
        return jsonResponse(req, { error: "不正な sessionId です" }, 400);
      }
      const res = await fetch(`${PICKER_API_BASE}/sessions/${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${googleAccessToken}`,
        },
      });
      if (!res.ok && res.status !== 404) {
        const data = await parseUpstreamJson(res);
        return googleErrorResponse(req, "Googleフォトセッションの終了に失敗しました", res, data);
      }
      return jsonResponse(req, { ok: true }, 200);
    }

    if (op === "download") {
      const downloadUrl = validateAndBuildDownloadUrl((body as Record<string, unknown>).baseUrl);
      if (!downloadUrl) {
        return jsonResponse(req, { error: "不正な画像URLです" }, 400);
      }
      const res = await fetch(downloadUrl, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${googleAccessToken}`,
        },
      });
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
