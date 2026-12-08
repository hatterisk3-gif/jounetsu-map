/**
 * sukitoku-sync: すきとく市レポート（https://sukitoku.com/report/detail/?）連携 Edge Function
 *
 * 1. AES-GCM 暗号化でログインID・パスワードを組織設定（org_settings: shipacc.sukitoku.cred）に保存
 * 2. サーバーサイドから Cookie Jar 付き HTTP クライアントでログイン＆レポート取得
 * 3. HTML テーブル / CSV から 作物・販売個数・店舗・金額（＋出荷数・単価）を抽出し
 *    月別キー（shipacc.sukitoku.records.<YYYY-MM>）へ保存
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";

const CRED_KEY = "shipacc.sukitoku.cred";
const RECORDS_PREFIX = "shipacc.sukitoku.records.";
const DEFAULT_REPORT_URL = "https://sukitoku.com/report/detail/?";
const FETCH_TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 8;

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

interface StoredCred {
  loginId: string;
  passwordEnc: string;
  iv: string;
  reportUrl: string;
  lastSyncAt: string;
  lastSyncCount: number;
  lastSyncError: string;
  updatedAt: string;
  updatedBy: string;
}

interface SukitokuRecord {
  id: string;
  saleDate: string;
  storeName: string;
  cropName: string;
  shippedQty: number | null;
  soldQty: number;
  unitPrice: number;
  amount: number;
  source: string;
  updatedAt: string;
}

function requireEnv(name: string): string {
  const val = Deno.env.get(name)?.trim() || "";
  if (!val) throw new Error(`Missing required environment variable: ${name}`);
  return val;
}

function cleanStr(v: unknown, maxLen: number): string {
  return String(v == null ? "" : v).trim().slice(0, maxLen);
}

function validateReportUrl(raw: unknown): string {
  const s = cleanStr(raw, 400) || DEFAULT_REPORT_URL;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new HttpError(400, "レポートURLの形式が不正です");
  }
  if (u.protocol !== "https:") {
    throw new HttpError(400, "レポートURLは https:// のみ指定できます");
  }
  const host = u.hostname.toLowerCase();
  if (host !== "sukitoku.com" && !host.endsWith(".sukitoku.com")) {
    throw new HttpError(400, "レポートURLは sukitoku.com ドメインのみ許可されています");
  }
  return u.toString();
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
    Deno.env.get("SUKITOKU_CRED_KEY")?.trim() ||
    requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("sukitoku-cred-v1:" + secret),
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

async function sha256ShortHex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  );
  const bytes = new Uint8Array(digest);
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

async function resolveCaller(req: Request) {
  const supabaseUrl = requireEnv("SUPABASE_URL");
  const anonKey = requireEnv("SUPABASE_ANON_KEY");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    throw new HttpError(401, "認証トークンが必要です");
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    throw new HttpError(401, "認証セッションが無効です");
  }

  const admin = createClient(supabaseUrl, serviceKey);
  const { data: memberships, error: memErr } = await admin
    .from("org_members")
    .select("org_id, role, display_name")
    .eq("auth_user_id", userData.user.id)
    .eq("is_active", true)
    .limit(1);

  if (memErr) throw new HttpError(500, "組織メンバー情報の取得に失敗しました");
  if (!memberships || memberships.length === 0) {
    throw new HttpError(403, "有効な所属組織が見つかりません");
  }

  const member = memberships[0] as Membership;
  return {
    admin,
    orgId: member.org_id,
    actorName: cleanStr(member.display_name, 60) || "ユーザー",
  };
}

async function readSetting(
  admin: SupabaseClient,
  orgId: string,
  key: string,
): Promise<unknown> {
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
) {
  const { error } = await admin.from("org_settings").upsert(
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

async function deleteSetting(
  admin: SupabaseClient,
  orgId: string,
  key: string,
) {
  const { error } = await admin
    .from("org_settings")
    .delete()
    .eq("org_id", orgId)
    .eq("setting_key", key);
  if (error) throw new Error(error.message);
}

function normalizeCred(raw: unknown): StoredCred | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const loginId = cleanStr(r.loginId, 120);
  const passwordEnc = cleanStr(r.passwordEnc, 2000);
  const iv = cleanStr(r.iv, 100);
  if (!loginId || !passwordEnc || !iv) return null;
  return {
    loginId,
    passwordEnc,
    iv,
    reportUrl: cleanStr(r.reportUrl, 400) || DEFAULT_REPORT_URL,
    lastSyncAt: cleanStr(r.lastSyncAt, 60),
    lastSyncCount: Math.max(0, Number(r.lastSyncCount) || 0),
    lastSyncError: cleanStr(r.lastSyncError, 300),
    updatedAt: cleanStr(r.updatedAt, 60),
    updatedBy: cleanStr(r.updatedBy, 60),
  };
}

function toPublicCredStatus(cred: StoredCred | null) {
  if (!cred) {
    return {
      configured: false,
      loginId: "",
      reportUrl: DEFAULT_REPORT_URL,
      lastSyncAt: "",
      lastSyncCount: 0,
      lastSyncError: "",
      updatedAt: "",
    };
  }
  return {
    configured: true,
    loginId: cred.loginId,
    reportUrl: cred.reportUrl || DEFAULT_REPORT_URL,
    lastSyncAt: cred.lastSyncAt,
    lastSyncCount: cred.lastSyncCount,
    lastSyncError: cred.lastSyncError,
    updatedAt: cred.updatedAt,
  };
}

// ========================================================================
// Cookie Jar 付き HTTP クライアント & 文字コードデコード
// ========================================================================
class CookieJar {
  private cookies = new Map<string, string>();

  capture(headers: Headers) {
    const rawList: string[] = [];
    const anyHeaders = headers as unknown as { getSetCookie?: () => string[] };
    if (typeof anyHeaders.getSetCookie === "function") {
      rawList.push(...anyHeaders.getSetCookie());
    } else {
      const single = headers.get("set-cookie");
      if (single) rawList.push(single);
    }
    for (const raw of rawList) {
      const first = String(raw || "").split(";")[0];
      const eq = first.indexOf("=");
      if (eq > 0) {
        const k = first.slice(0, eq).trim();
        const v = first.slice(eq + 1).trim();
        if (k) this.cookies.set(k, v);
      }
    }
  }

  headerValue(): string {
    const pairs: string[] = [];
    for (const [k, v] of this.cookies.entries()) {
      pairs.push(`${k}=${v}`);
    }
    return pairs.join("; ");
  }
}

function decodeHtmlBytes(bytes: Uint8Array, contentType: string): string {
  const ctLower = String(contentType || "").toLowerCase();
  let charset = "";
  const ctMatch = ctLower.match(/charset=([a-z0-9\-_]+)/i);
  if (ctMatch) charset = ctMatch[1];

  if (!charset) {
    const asciiHead = new TextDecoder("latin1").decode(bytes.slice(0, 4096));
    const metaMatch = asciiHead.match(/charset=["']?\s*([a-z0-9\-_]+)/i);
    if (metaMatch) charset = metaMatch[1].toLowerCase();
  }

  if (charset === "shift_jis" || charset === "sjis" || charset === "x-sjis" || charset === "cp932" || charset === "windows-31j") {
    try {
      return new TextDecoder("shift_jis").decode(bytes);
    } catch { /* fallback */ }
  }
  if (charset === "euc-jp" || charset === "x-euc-jp") {
    try {
      return new TextDecoder("euc-jp").decode(bytes);
    } catch { /* fallback */ }
  }
  return new TextDecoder("utf-8").decode(bytes);
}

async function fetchWithCookies(
  url: string,
  jar: CookieJar,
  init: { method?: string; body?: string; headers?: Record<string, string> } = {},
) {
  let currentUrl = url;
  let method = init.method || "GET";
  let body = init.body;
  let customHeaders = init.headers || {};

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const parsed = new URL(currentUrl);
    if (parsed.protocol !== "https:" || (parsed.hostname !== "sukitoku.com" && !parsed.hostname.endsWith(".sukitoku.com"))) {
      throw new HttpError(400, "許可されていないリダイレクト先です");
    }

    const headers: Record<string, string> = {
      "User-Agent": "Mozilla/5.0 (compatible; PassionMapSukitokuSync/1.0)",
      Accept: "text/html,application/xhtml+xml,text/csv,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "ja,en;q=0.8",
      ...customHeaders,
    };
    const cookieHeader = jar.headerValue();
    if (cookieHeader) headers["Cookie"] = cookieHeader;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(currentUrl, {
        method,
        headers,
        body: method === "POST" ? body : undefined,
        redirect: "manual",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    jar.capture(res.headers);

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) break;
      currentUrl = new URL(loc, currentUrl).toString();
      if (res.status === 301 || res.status === 302 || res.status === 303) {
        method = "GET";
        body = undefined;
        customHeaders = {};
      }
      continue;
    }

    const bytes = new Uint8Array(await res.arrayBuffer());
    const contentType = res.headers.get("content-type") || "";
    const text = decodeHtmlBytes(bytes, contentType);
    return { status: res.status, finalUrl: currentUrl, contentType, text };
  }
  throw new HttpError(502, "リダイレクト回数の上限を超えました");
}

// ========================================================================
// HTML フォーム抽出 & テーブル/CSV パース
// ========================================================================
function decodeHtmlEntities(s: string): string {
  return String(s || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(
    String(html || "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function parseAttrMap(tagStr: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z0-9_\-:]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tagStr)) !== null) {
    const k = m[1].toLowerCase();
    const v = decodeHtmlEntities(m[2] ?? m[3] ?? m[4] ?? "");
    attrs[k] = v;
  }
  return attrs;
}

function extractLoginForm(html: string, baseUrl: string) {
  const formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let m: RegExpExecArray | null;
  while ((m = formRe.exec(html)) !== null) {
    const formAttrs = parseAttrMap(m[1]);
    const inner = m[2];
    const inputs: Array<Record<string, string>> = [];
    const inputRe = /<input\b([^>]*)>/gi;
    let im: RegExpExecArray | null;
    while ((im = inputRe.exec(inner)) !== null) {
      inputs.push(parseAttrMap(im[1]));
    }
    const passInput = inputs.find((inp) => (inp.type || "").toLowerCase() === "password" && inp.name);
    if (!passInput) continue;

    const userInput =
      inputs.find((inp) => {
        const t = (inp.type || "text").toLowerCase();
        return (t === "text" || t === "email" || t === "tel" || t === "") && !!inp.name;
      }) ||
      inputs.find((inp) => (inp.name || "").toLowerCase().match(/id|user|login|mail|code|account/));

    const fields: Record<string, string> = {};
    for (const inp of inputs) {
      const t = (inp.type || "text").toLowerCase();
      if (!inp.name) continue;
      if (t === "hidden" || t === "submit") {
        fields[inp.name] = inp.value ?? "";
      }
    }
    const actionRaw = formAttrs.action || baseUrl;
    const actionUrl = new URL(actionRaw, baseUrl).toString();
    const method = (formAttrs.method || "POST").toUpperCase();
    return {
      actionUrl,
      method,
      userFieldName: userInput?.name || "login_id",
      passFieldName: passInput.name,
      fields,
    };
  }
  return null;
}

function parseHalfNum(raw: string): number | null {
  const s = String(raw || "")
    .replace(/[０-９．－]/g, (c) => {
      if (c === "．") return ".";
      if (c === "－") return "-";
      return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
    })
    .replace(/[,，￥¥円個箱袋パック件点\s]/g, "");
  if (!s || s === "-" || s === "—") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function normalizeDateYmd(raw: string, fallbackYm: string): string {
  const s = String(raw || "")
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .trim();
  let m = s.match(/(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})/);
  if (m) {
    return `${m[1]}-${String(Number(m[2])).padStart(2, "0")}-${String(Number(m[3])).padStart(2, "0")}`;
  }
  m = s.match(/(\d{1,2})[-/月.](\d{1,2})/);
  if (m) {
    const baseYear = /^\d{4}-\d{2}$/.test(fallbackYm)
      ? fallbackYm.slice(0, 4)
      : String(new Date(Date.now() + 9 * 3600000).getUTCFullYear());
    return `${baseYear}-${String(Number(m[1])).padStart(2, "0")}-${String(Number(m[2])).padStart(2, "0")}`;
  }
  return "";
}

function mapColumns(headers: string[]) {
  const idx = {
    date: -1,
    store: -1,
    crop: -1,
    shipped: -1,
    sold: -1,
    price: -1,
    amount: -1,
  };
  headers.forEach((h, i) => {
    const t = String(h || "").replace(/\s+/g, "");
    if (!t) return;
    if (idx.date < 0 && /(日付|売上日|販売日|出荷日|年月日|日時)/.test(t)) idx.date = i;
    else if (idx.store < 0 && /(店舗|店名|売場|納品先|出荷先|拠点)/.test(t)) idx.store = i;
    else if (idx.crop < 0 && /(作物|品目|商品名|商品|品名|名称)/.test(t)) idx.crop = i;
    else if (idx.shipped < 0 && /(出荷数|出荷個数|出荷量|納品数|入荷数)/.test(t)) idx.shipped = i;
    else if (idx.sold < 0 && /(販売数|販売個数|売上数|売上個数|数量|個数|点数|売数)/.test(t)) idx.sold = i;
    else if (idx.price < 0 && /(単価|売価|価格)/.test(t)) idx.price = i;
    else if (idx.amount < 0 && /(売上金額|販売金額|金額|売上|小計|合計)/.test(t)) idx.amount = i;
  });
  return idx;
}

function extractTablesFromHtml(html: string): string[][][] {
  const tables: string[][][] = [];
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tableRe.exec(html)) !== null) {
    const rows: string[][] = [];
    const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = trRe.exec(tm[1])) !== null) {
      const cells: string[] = [];
      const cellRe = /<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi;
      let cm: RegExpExecArray | null;
      while ((cm = cellRe.exec(rm[1])) !== null) {
        cells.push(stripTags(cm[1]));
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length >= 2) tables.push(rows);
  }
  return tables;
}

function parseCsvLines(text: string): string[][] {
  const lines = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter((l) => l.trim());
  if (!lines.length) return [];
  const delim = lines[0].includes("\t") ? "\t" : ",";
  return lines.map((line) => {
    if (delim === "\t") return line.split("\t").map((c) => c.trim());
    const cells: string[] = [];
    let cur = "";
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === "," && !inQ) {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  });
}

async function parseRowsToRecords(
  rows: string[][],
  fallbackYm: string,
  fallbackDate: string,
): Promise<{ records: SukitokuRecord[]; detectedHeaders: string[] }> {
  if (rows.length < 2) return { records: [], detectedHeaders: [] };
  let headerIdx = -1;
  let cols = mapColumns(rows[0]);
  for (let r = 0; r < Math.min(5, rows.length); r++) {
    const c = mapColumns(rows[r]);
    if (c.crop >= 0 && (c.sold >= 0 || c.amount >= 0)) {
      headerIdx = r;
      cols = c;
      break;
    }
  }
  if (headerIdx < 0) return { records: [], detectedHeaders: rows[0] || [] };

  const headers = rows[headerIdx];
  const nowIso = new Date().toISOString();
  const out: SukitokuRecord[] = [];
  let lastDate = fallbackDate;

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || !row.length) continue;
    const joined = row.join(" ");
    if (/^(合計|小計|総計|計)$/.test((row[0] || "").trim()) || /\b(小計|総計)\b/.test(joined)) {
      continue;
    }

    const cropName = cols.crop >= 0 ? cleanStr(row[cols.crop], 80) : "";
    if (!cropName || /^(合計|小計|総計|計)$/.test(cropName)) continue;

    let saleDate = cols.date >= 0 ? normalizeDateYmd(row[cols.date] || "", fallbackYm) : "";
    if (saleDate) lastDate = saleDate;
    else saleDate = lastDate;
    if (!saleDate) continue;

    const storeName = cols.store >= 0 ? cleanStr(row[cols.store], 80) : "";
    const shippedQty = cols.shipped >= 0 ? parseHalfNum(row[cols.shipped] || "") : null;
    const soldQty = (cols.sold >= 0 ? parseHalfNum(row[cols.sold] || "") : null) ?? 0;
    let amount = (cols.amount >= 0 ? parseHalfNum(row[cols.amount] || "") : null) ?? 0;
    let unitPrice = (cols.price >= 0 ? parseHalfNum(row[cols.price] || "") : null) ?? 0;

    if (amount === 0 && unitPrice > 0 && soldQty > 0) {
      amount = Math.round(unitPrice * soldQty);
    } else if (unitPrice === 0 && amount > 0 && soldQty > 0) {
      unitPrice = Math.round((amount / soldQty) * 100) / 100;
    }
    if (soldQty <= 0 && amount <= 0 && (shippedQty == null || shippedQty <= 0)) continue;

    const hash = await sha256ShortHex(`${saleDate}|${storeName}|${cropName}|${soldQty}|${amount}`);
    out.push({
      id: "sk-" + hash,
      saleDate,
      storeName: storeName || "未指定",
      cropName,
      shippedQty: shippedQty != null && shippedQty >= 0 ? Math.round(shippedQty * 1000) / 1000 : null,
      soldQty: Math.round(soldQty * 1000) / 1000,
      unitPrice,
      amount: Math.round(amount),
      source: "sukitoku_auto",
      updatedAt: nowIso,
    });
  }

  return { records: out, detectedHeaders: headers };
}

async function mergeAndSaveRecords(
  admin: SupabaseClient,
  orgId: string,
  records: SukitokuRecord[],
  actorName: string,
) {
  const byYm: Record<string, SukitokuRecord[]> = {};
  for (const rec of records) {
    const ym = rec.saleDate.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    if (!byYm[ym]) byYm[ym] = [];
    byYm[ym].push(rec);
  }

  const ymCounts: Record<string, number> = {};
  for (const ym of Object.keys(byYm)) {
    const key = RECORDS_PREFIX + ym;
    const existingRaw = await readSetting(admin, orgId, key);
    const existingList: SukitokuRecord[] = Array.isArray((existingRaw as Record<string, unknown>)?.records)
      ? ((existingRaw as Record<string, unknown>).records as SukitokuRecord[])
      : [];
    const map = new Map<string, SukitokuRecord>();
    for (const r of existingList) {
      if (r && r.id) map.set(r.id, r);
    }
    for (const r of byYm[ym]) {
      map.set(r.id, r);
    }
    const merged = Array.from(map.values()).sort((a, b) =>
      a.saleDate !== b.saleDate ? (a.saleDate < b.saleDate ? 1 : -1) : a.cropName.localeCompare(b.cropName, "ja"),
    );
    await writeSetting(
      admin,
      orgId,
      key,
      { ym, records: merged, updatedAt: new Date().toISOString() },
      actorName,
    );
    ymCounts[ym] = byYm[ym].length;
  }
  return ymCounts;
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  try {
    if (req.method !== "POST") {
      throw new HttpError(405, "Method Not Allowed");
    }

    const { admin, orgId, actorName } = await resolveCaller(req);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = cleanStr(body.action, 40) || "getStatus";

    if (action === "getStatus") {
      const cred = normalizeCred(await readSetting(admin, orgId, CRED_KEY));
      return jsonResponse(req, { status: "success", data: toPublicCredStatus(cred) });
    }

    if (action === "saveCredentials") {
      const loginId = cleanStr(body.loginId, 120);
      if (!loginId) throw new HttpError(400, "ログインIDを入力してください");
      const reportUrl = validateReportUrl(body.reportUrl);
      const rawPassword = String(body.password ?? "");
      const existing = normalizeCred(await readSetting(admin, orgId, CRED_KEY));

      let passwordEnc = existing?.passwordEnc || "";
      let iv = existing?.iv || "";
      if (rawPassword) {
        const enc = await encryptSecret(rawPassword);
        passwordEnc = enc.cipher;
        iv = enc.iv;
      } else if (!existing) {
        throw new HttpError(400, "パスワードを入力してください");
      }

      const nextCred: StoredCred = {
        loginId,
        passwordEnc,
        iv,
        reportUrl,
        lastSyncAt: existing?.lastSyncAt || "",
        lastSyncCount: existing?.lastSyncCount || 0,
        lastSyncError: "",
        updatedAt: new Date().toISOString(),
        updatedBy: actorName,
      };
      await writeSetting(admin, orgId, CRED_KEY, nextCred, actorName);
      return jsonResponse(req, { status: "success", data: toPublicCredStatus(nextCred) });
    }

    if (action === "clearCredentials") {
      await deleteSetting(admin, orgId, CRED_KEY);
      return jsonResponse(req, { status: "success", data: toPublicCredStatus(null) });
    }

    if (action === "sync") {
      const cred = normalizeCred(await readSetting(admin, orgId, CRED_KEY));
      if (!cred) {
        throw new HttpError(400, "先にすきとくのIDとパスワードを設定してください");
      }

      const password = await decryptSecret(cred.passwordEnc, cred.iv);
      const reportUrl = validateReportUrl(cred.reportUrl);
      const ymParam = cleanStr(body.ym, 10);
      const dateFrom = cleanStr(body.dateFrom, 10);
      const dateTo = cleanStr(body.dateTo, 10);
      const dryRun = body.dryRun === true;

      const jstNow = new Date(Date.now() + 9 * 3600 * 1000);
      const todayYmd = `${jstNow.getUTCFullYear()}-${String(jstNow.getUTCMonth() + 1).padStart(2, "0")}-${String(jstNow.getUTCDate()).padStart(2, "0")}`;
      const fallbackYm = /^\d{4}-\d{2}$/.test(ymParam) ? ymParam : todayYmd.slice(0, 7);
      const fallbackDate = dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom) ? dateFrom : todayYmd;

      const jar = new CookieJar();
      let page = await fetchWithCookies(reportUrl, jar);
      let loginAttempted = false;

      const form = extractLoginForm(page.text, page.finalUrl);
      if (form) {
        loginAttempted = true;
        const formParams = new URLSearchParams();
        for (const [k, v] of Object.entries(form.fields)) {
          formParams.set(k, v);
        }
        formParams.set(form.userFieldName, cred.loginId);
        formParams.set(form.passFieldName, password);

        if (form.method === "GET") {
          const target = new URL(form.actionUrl);
          for (const [k, v] of formParams.entries()) target.searchParams.set(k, v);
          page = await fetchWithCookies(target.toString(), jar);
        } else {
          page = await fetchWithCookies(form.actionUrl, jar, {
            method: "POST",
            body: formParams.toString(),
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              Referer: page.finalUrl,
            },
          });
        }

        const stillLogin = extractLoginForm(page.text, page.finalUrl);
        if (stillLogin) {
          const errCred: StoredCred = {
            ...cred,
            lastSyncAt: new Date().toISOString(),
            lastSyncError: "ログインに失敗しました（ID・パスワードまたはログイン画面をご確認ください）",
          };
          await writeSetting(admin, orgId, CRED_KEY, errCred, actorName);
          throw new HttpError(401, errCred.lastSyncError);
        }

        // ログイン後の遷移先がレポートURLでない場合は改めて取得
        const targetUrlObj = new URL(reportUrl);
        if (dateFrom) targetUrlObj.searchParams.set("from", dateFrom);
        if (dateTo) targetUrlObj.searchParams.set("to", dateTo);
        if (!page.finalUrl.includes("/report/")) {
          page = await fetchWithCookies(targetUrlObj.toString(), jar);
        }
      }

      const titleMatch = page.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const pageTitle = titleMatch ? stripTags(titleMatch[1]) : "";
      let records: SukitokuRecord[] = [];
      let detectedHeaders: string[] = [];
      let tableCount = 0;

      if (page.contentType.toLowerCase().includes("text/csv") || !page.text.includes("<table")) {
        const csvRows = parseCsvLines(page.text);
        const parsed = await parseRowsToRecords(csvRows, fallbackYm, fallbackDate);
        records = parsed.records;
        detectedHeaders = parsed.detectedHeaders;
      } else {
        const tables = extractTablesFromHtml(page.text);
        tableCount = tables.length;
        for (const tbl of tables) {
          const parsed = await parseRowsToRecords(tbl, fallbackYm, fallbackDate);
          if (parsed.records.length > 0) {
            records.push(...parsed.records);
            if (!detectedHeaders.length) detectedHeaders = parsed.detectedHeaders;
          } else if (!detectedHeaders.length && parsed.detectedHeaders.length) {
            detectedHeaders = parsed.detectedHeaders;
          }
        }
      }

      let ymMap: Record<string, number> = {};
      if (!dryRun && records.length > 0) {
        ymMap = await mergeAndSaveRecords(admin, orgId, records, actorName);
      }

      const updatedCred: StoredCred = {
        ...cred,
        lastSyncAt: new Date().toISOString(),
        lastSyncCount: records.length,
        lastSyncError: records.length === 0 ? "明細行が見つかりませんでした（期間やページ構造をご確認ください）" : "",
      };
      await writeSetting(admin, orgId, CRED_KEY, updatedCred, actorName);

      return jsonResponse(req, {
        status: "success",
        data: {
          syncedCount: records.length,
          ymMap,
          records,
          status: toPublicCredStatus(updatedCred),
          diagnostics: {
            finalUrl: page.finalUrl,
            pageTitle,
            hasPasswordForm: loginAttempted,
            tableCount,
            detectedHeaders,
          },
        },
      });
    }

    throw new HttpError(400, `未対応のアクションです: ${action}`);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse(req, { status: "error", message }, status);
  }
});
