import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";

const MAX_BYTES = 15 * 1024 * 1024; // 15 MB
const SHEET_URL_RE = /\/spreadsheets\/d\/([A-Za-z0-9_-]{10,128})/;
const DIRECT_ID_RE = /^[A-Za-z0-9_-]{20,128}$/;

interface AuthContext {
  userId: string;
  memberId: string;
  orgId: string;
}

function getEnvOrThrow(name: string): string {
  const val = Deno.env.get(name)?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

function extractSpreadsheetId(raw: unknown): string | null {
  const s = String(raw || "").trim();
  if (!s || s.length > 2048) return null;
  const m = s.match(SHEET_URL_RE);
  if (m && m[1]) return m[1];
  if (DIRECT_ID_RE.test(s)) return s;
  return null;
}

function encodeBase64Chunked(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000; // 32KB
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(""));
}

function parseContentDispositionFileName(headerVal: string | null, fallbackId: string): string {
  const h = String(headerVal || "").trim();
  if (h) {
    const utf8Match = h.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
    if (utf8Match && utf8Match[1]) {
      try {
        const decoded = decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ""));
        if (decoded) return decoded;
      } catch {
        // ignore decode error
      }
    }
    const plainMatch = h.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\s]+)/i);
    const rawName = (plainMatch && (plainMatch[1] || plainMatch[2])) ? (plainMatch[1] || plainMatch[2]).trim() : "";
    if (rawName) return rawName;
  }
  return `spreadsheet_${fallbackId.slice(0, 8)}.xlsx`;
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

  const supabaseAdmin: SupabaseClient = createClient(supabaseUrl, serviceRoleKey);
  const { data: memberships, error: memErr } = await supabaseAdmin
    .from("org_members")
    .select("id, org_id")
    .eq("auth_user_id", userData.user.id)
    .eq("is_active", true)
    .limit(1);

  if (memErr || !memberships || !memberships.length) {
    return { error: "有効な所属組織が見つかりません", status: 403 as const };
  }

  const member = memberships[0] as { id: string; org_id: string };
  return {
    userId: userData.user.id,
    memberId: member.id,
    orgId: member.org_id,
  };
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== "POST") {
    return jsonResponse(req, { status: "error", message: "Method not allowed" }, 405);
  }

  try {
    const auth = await authorizeUser(req);
    if ("error" in auth) {
      return jsonResponse(req, { status: "error", message: auth.error }, auth.status);
    }

    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const rawUrl = body?.spreadsheetUrl ?? body?.url ?? body?.spreadsheetId;
    const spreadsheetId = extractSpreadsheetId(rawUrl);
    if (!spreadsheetId) {
      return jsonResponse(
        req,
        {
          status: "error",
          message: "有効な Google スプレッドシートの URL または ID を入力してください。",
        },
        400,
      );
    }

    const exportUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=xlsx`;
    const upstream = await fetch(exportUrl, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "PassionMap-SheetImporter/1.0",
      },
    });

    const contentType = String(upstream.headers.get("Content-Type") || "").toLowerCase();

    if (upstream.status === 401 || upstream.status === 403 || contentType.includes("text/html")) {
      return jsonResponse(
        req,
        {
          status: "error",
          message:
            "このスプレッドシートは非公開です。Google スプレッドシートの共有設定を『リンクを知っている全員（閲覧者）』にするか、『ファイル → ダウンロード → Microsoft Excel (.xlsx)』で保存してファイル選択から読み込んでください。",
        },
        403,
      );
    }

    if (upstream.status === 404) {
      return jsonResponse(
        req,
        {
          status: "error",
          message: "スプレッドシートが見つかりません。URL を確認してください。",
        },
        404,
      );
    }

    if (!upstream.ok) {
      return jsonResponse(
        req,
        {
          status: "error",
          message: `スプレッドシートの取得に失敗しました (HTTP ${upstream.status})`,
        },
        502,
      );
    }

    const contentLengthHeader = Number(upstream.headers.get("Content-Length") || 0);
    if (contentLengthHeader > MAX_BYTES) {
      return jsonResponse(
        req,
        {
          status: "error",
          message: "スプレッドシートのサイズが上限（15MB）を超えています。",
        },
        413,
      );
    }

    const arrayBuf = await upstream.arrayBuffer();
    if (arrayBuf.byteLength > MAX_BYTES) {
      return jsonResponse(
        req,
        {
          status: "error",
          message: "スプレッドシートのサイズが上限（15MB）を超えています。",
        },
        413,
      );
    }

    const bytes = new Uint8Array(arrayBuf);
    // .xlsx (ZIP) magic bytes: 0x50 0x4B ("PK")
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      return jsonResponse(
        req,
        {
          status: "error",
          message:
            "スプレッドシートの形式を確認できませんでした。非公開シートの可能性があります。『リンクを知っている全員（閲覧者）』に設定するか、.xlsx ファイルをダウンロードして読み込んでください。",
        },
        403,
      );
    }

    const fileName = parseContentDispositionFileName(
      upstream.headers.get("Content-Disposition"),
      spreadsheetId,
    );
    const contentBase64 = encodeBase64Chunked(bytes);

    return jsonResponse(req, {
      status: "success",
      data: {
        spreadsheetId,
        fileName,
        contentBase64,
        byteLength: bytes.length,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse(req, { status: "error", message }, 500);
  }
});
