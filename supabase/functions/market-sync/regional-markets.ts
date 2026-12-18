import { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { unzipEntries } from "./fertilizer-trends.ts";

const SEISEN_ENTRY_URL =
  "https://www.seisen.maff.go.jp/seisen/bs04b040md001/BS04B040UC020SC998-Evt001.do";
const SEISEN_BASE_URL =
  "https://www.seisen.maff.go.jp/seisen/bs04b040md001/";
const TOKYO_NIPPO_BASE = "https://www.shijou-nippo.metro.tokyo.lg.jp/SN/";
const FETCH_TIMEOUT_MS = 10000;

export interface MarketItem {
  name: string;
  qtyKg: number | null;
  origin: string;
  unitSize: number | null;
  unit: string;
  high: number | null;
  mid: number | null;
  low: number | null;
  trend: string;
}

export interface ParsedMarket {
  date: string;
  market: string;
  comment?: string;
  totalQtyKg?: number | null;
  items: MarketItem[];
}

export interface RegionalMarketConfig {
  region: string;
  marketName: string;
  seisenCode: string;
  seisenSuffix: string;
  seisenCityLabel: string;
  tokyoCsvId?: string;
  osakaIchiba?: number;
}

export const REGIONAL_MARKET_CONFIGS: Record<string, RegionalMarketConfig> = {
  tokyo: {
    region: "tokyo",
    marketName: "大田",
    seisenCode: "1301",
    seisenSuffix: "ty_1301_tokyo.csv",
    seisenCityLabel: "東京都",
    tokyoCsvId: "Sei_K2",
  },
  tokyo_toyosu: {
    region: "tokyo_toyosu",
    marketName: "豊洲",
    seisenCode: "1301",
    seisenSuffix: "ty_1301_tokyo.csv",
    seisenCityLabel: "東京都",
    tokyoCsvId: "Sei_K1",
  },
  osaka: {
    region: "osaka",
    marketName: "本場",
    seisenCode: "2701",
    seisenSuffix: "ty_2701_oosaka.csv",
    seisenCityLabel: "大阪市",
    osakaIchiba: 1,
  },
  osaka_tobu: {
    region: "osaka_tobu",
    marketName: "東部",
    seisenCode: "2701",
    seisenSuffix: "ty_2701_oosaka.csv",
    seisenCityLabel: "大阪市",
    osakaIchiba: 2,
  },
  hokkaido: {
    region: "hokkaido",
    marketName: "札幌",
    seisenCode: "5101",
    seisenSuffix: "ty_5101_sapporo.csv",
    seisenCityLabel: "札幌市",
  },
  miyagi: {
    region: "miyagi",
    marketName: "仙台",
    seisenCode: "0401",
    seisenSuffix: "ty_0401_sendai.csv",
    seisenCityLabel: "仙台市",
  },
  kanagawa: {
    region: "kanagawa",
    marketName: "横浜",
    seisenCode: "1401",
    seisenSuffix: "ty_1401_yokohama.csv",
    seisenCityLabel: "横浜市",
  },
  ishikawa: {
    region: "ishikawa",
    marketName: "金沢",
    seisenCode: "1701",
    seisenSuffix: "ty_1701_kanazawa.csv",
    seisenCityLabel: "金沢市",
  },
  aichi: {
    region: "aichi",
    marketName: "名古屋",
    seisenCode: "2301",
    seisenSuffix: "ty_2301_nagoya.csv",
    seisenCityLabel: "名古屋市",
  },
  kyoto: {
    region: "kyoto",
    marketName: "京都",
    seisenCode: "2601",
    seisenSuffix: "ty_2601_kyoto.csv",
    seisenCityLabel: "京都市",
  },
  hyogo: {
    region: "hyogo",
    marketName: "神戸",
    seisenCode: "2801",
    seisenSuffix: "ty_2801_kobe.csv",
    seisenCityLabel: "神戸市",
  },
  hiroshima: {
    region: "hiroshima",
    marketName: "広島",
    seisenCode: "3401",
    seisenSuffix: "ty_3401_hirosima.csv",
    seisenCityLabel: "広島市",
  },
  kagawa: {
    region: "kagawa",
    marketName: "高松",
    seisenCode: "3701",
    seisenSuffix: "ty_3701_takamatu.csv",
    seisenCityLabel: "高松市",
  },
  fukuoka: {
    region: "fukuoka",
    marketName: "福岡",
    seisenCode: "4002",
    seisenSuffix: "ty_4002_hukuoka.csv",
    seisenCityLabel: "福岡市",
  },
  fukuoka_kitakyushu: {
    region: "fukuoka_kitakyushu",
    marketName: "北九州",
    seisenCode: "4001",
    seisenSuffix: "ty_4001_kitakyu.csv",
    seisenCityLabel: "北九州市",
  },
  okinawa: {
    region: "okinawa",
    marketName: "沖縄",
    seisenCode: "4701",
    seisenSuffix: "ty_4701_okinawa.csv",
    seisenCityLabel: "沖縄県",
  },
};

export const NEAR_DATE_OFFSETS = [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6, -7, 7];

function pad2(n: number | string): string {
  const num = Number(n);
  return (num < 10 && num >= 0 ? "0" : "") + String(num);
}

export function shiftYmd(baseYmd: string, deltaDays: number): string {
  const m = String(baseYmd || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function getTodayJstYmd(): string {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function decodeShiftJis(bytes: Uint8Array): string {
  try {
    return new TextDecoder("shift_jis", { fatal: false }).decode(bytes);
  } catch {
    try {
      return new TextDecoder("windows-31j", { fatal: false }).decode(bytes);
    } catch {
      return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    }
  }
}

function parseCsvSimple(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const s = String(text || "");

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < s.length && s[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (i + 1 < s.length && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function toNum(raw: unknown): number | null {
  const s = String(raw == null ? "" : raw).replace(/[",\s　]/g, "").trim();
  if (!s || s === "-" || s === "―" || s === "－" || s === "…" || s === "******" || s === "＊＊＊＊＊＊") {
    return null;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function ratioToTrend(pct: number | null): string {
  if (pct == null || !Number.isFinite(pct) || pct <= 0) return "－";
  if (pct >= 115) return "▲";
  if (pct >= 105) return "△";
  if (pct <= 85) return "▼";
  if (pct <= 95) return "▽";
  return "－";
}

function cleanOrigin(raw: string): string {
  return String(raw || "").replace(/[\s　]+/g, "").trim();
}

export function parseSeisenVegCsv(text: string, marketLabel: string): ParsedMarket {
  const rows = parseCsvSimple(text);
  if (!rows.length) {
    return { date: "", market: marketLabel, items: [] };
  }

  const header = (rows[0] || []).map((h) => String(h || "").trim());
  const idxOf = (label: string, fallback: number) => {
    const i = header.findIndex((h) => h.includes(label));
    return i >= 0 ? i : fallback;
  };
  const iYear = idxOf("年", 0);
  const iMonth = idxOf("月", 1);
  const iDay = idxOf("日", 2);
  const iItem = idxOf("品目名", 6);
  const iItemCode = idxOf("品目コード", 7);
  const iOrigin = idxOf("産地名", 8);
  const iQty = idxOf("数量", 10);
  const iPrice = idxOf("価格", 11);
  const iPriceRatio = header.findIndex((h) => h.includes("対前日比") && h.includes("価格"));

  let dateStr = "";
  let totalComment = "";

  interface ItemBucket {
    name: string;
    totalQtyKg: number | null;
    avgPrice: number | null;
    priceRatio: number | null;
    origins: Array<{ origin: string; qtyKg: number | null; price: number | null }>;
  }
  const buckets = new Map<string, ItemBucket>();

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length < 10) continue;

    if (!dateStr) {
      const y = Number(row[iYear]);
      const m = Number(row[iMonth]);
      const d = Number(row[iDay]);
      if (y >= 2000 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        dateStr = `${y}-${pad2(m)}-${pad2(d)}`;
      }
    }

    const itemName = String(row[iItem] || "").trim();
    const itemCode = String(row[iItemCode] || "").trim();
    if (!itemName) continue;

    const originName = cleanOrigin(row[iOrigin] || "");
    const qty = toNum(row[iQty]);
    const price = toNum(row[iPrice]);
    const ratio = iPriceRatio >= 0 ? toNum(row[iPriceRatio]) : null;

    if (itemCode === "30000" || itemName === "野菜総計") {
      if (!originName && qty != null && !totalComment) {
        totalComment = `野菜総入荷 ${Math.round(qty).toLocaleString("ja-JP")}kg` +
          (price != null ? ` / 平均 ${Math.round(price).toLocaleString("ja-JP")}円/kg` : "");
      }
      continue;
    }

    let bucket = buckets.get(itemName);
    if (!bucket) {
      bucket = {
        name: itemName,
        totalQtyKg: null,
        avgPrice: null,
        priceRatio: null,
        origins: [],
      };
      buckets.set(itemName, bucket);
    }

    if (!originName) {
      if (qty != null) bucket.totalQtyKg = qty;
      if (price != null) bucket.avgPrice = price;
      if (ratio != null) bucket.priceRatio = ratio;
    } else {
      bucket.origins.push({ origin: originName, qtyKg: qty, price });
    }
  }

  const items: MarketItem[] = [];
  for (const b of buckets.values()) {
    const originQtySum = b.origins.reduce((acc, o) => acc + (o.qtyKg != null ? o.qtyKg : 0), 0);
    const qtyKg = b.totalQtyKg != null ? b.totalQtyKg : (originQtySum > 0 ? originQtySum : null);

    const originPrices = b.origins
      .map((o) => o.price)
      .filter((p): p is number => p != null && Number.isFinite(p) && p > 0);
    const mid = b.avgPrice;
    const allPrices = mid != null && mid > 0 ? [...originPrices, mid] : originPrices;
    const high = allPrices.length ? Math.max(...allPrices) : null;
    const low = allPrices.length ? Math.min(...allPrices) : null;

    const topOrigins = b.origins
      .map((o) => o.origin)
      .filter((o, idx, arr) => o && arr.indexOf(o) === idx)
      .slice(0, 3)
      .join("・");

    if (qtyKg == null && mid == null && high == null && low == null) continue;

    items.push({
      name: b.name,
      qtyKg,
      origin: topOrigins,
      unitSize: 1,
      unit: "kg",
      high,
      mid,
      low,
      trend: ratioToTrend(b.priceRatio),
    });
  }

  return {
    date: dateStr,
    market: marketLabel,
    comment: totalComment,
    items,
  };
}

interface SeisenSession {
  cookieHeader: string;
  jsessionId: string;
  latestDates: string[];
}

async function openSeisenSession(): Promise<SeisenSession> {
  const res = await fetch(SEISEN_ENTRY_URL, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  if (!res.ok) {
    throw new Error(`農水省青果物卸売市場調査サイトへの接続に失敗しました (${res.status})`);
  }
  const hdrs = res.headers as unknown as { getSetCookie?: () => string[]; get: (k: string) => string | null };
  const rawCookies = typeof hdrs.getSetCookie === "function"
    ? hdrs.getSetCookie()
    : [hdrs.get("set-cookie") || ""].filter(Boolean);
  const cookieHeader = rawCookies.map((c) => c.split(";")[0].trim()).filter(Boolean).join("; ");
  const jsidMatch = cookieHeader.match(/JSESSIONID=([^;]+)/);
  const jsessionId = jsidMatch ? jsidMatch[1] : "";

  const html = await res.text();
  const dates: string[] = [];
  const re = /name="s006\.dataDate"\s+value="(\d{8})"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    dates.push(m[1]);
  }
  return { cookieHeader, jsessionId, latestDates: dates };
}

async function postSeisenBytes(session: SeisenSession, path: string, params: Record<string, string>): Promise<Uint8Array> {
  const body = new URLSearchParams(params).toString();
  const res = await fetch(`${SEISEN_BASE_URL}${path}`, {
    method: "POST",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS + 4000),
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Cookie": session.cookieHeader,
      "User-Agent": "Mozilla/5.0",
      "Referer": SEISEN_ENTRY_URL,
    },
    body,
  });
  if (!res.ok) {
    throw new Error(`農水省データ取得エラー (${res.status})`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

function parseSeisenCityReports(html: string): Map<string, string> {
  const map = new Map<string, string>();
  const scrIdx = html.indexOf('<div class="scr1">');
  if (scrIdx < 0) return map;
  const scrEnd = html.indexOf("</div>", scrIdx);
  const scrHtml = scrEnd > scrIdx ? html.slice(scrIdx, scrEnd) : html.slice(scrIdx);

  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let tr: RegExpExecArray | null;
  while ((tr = trRe.exec(scrHtml)) !== null) {
    const tds = [...tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (tds.length < 3) continue;
    const city = tds[1].replace(/<[^>]+>/g, "").replace(/\s+/g, "").trim();
    const vegMatch = tds[2].match(/chohyoSubmit\('form003','([^']+)'\)/);
    if (city && vegMatch && vegMatch[1]) {
      map.set(city, vegMatch[1]);
    }
  }
  return map;
}

export async function fetchSeisenLatestForCity(
  cityLabel: string,
  marketLabel: string,
): Promise<{ parsed: ParsedMarket; sourceUrl: string } | null> {
  const session = await openSeisenSession();
  if (!session.latestDates.length) return null;

  for (const ymd8 of session.latestDates.slice(0, 3)) {
    const listBytes = await postSeisenBytes(session, "BS04B040UC020SC001-Evt001.do", {
      "s006.dataDate": ymd8,
    });
    const listHtml = new TextDecoder("utf-8", { fatal: false }).decode(listBytes);
    const reports = parseSeisenCityReports(listHtml);
    const chohyoId = reports.get(cityLabel.replace(/\s+/g, ""));
    if (!chohyoId) continue;

    const csvBytes = await postSeisenBytes(session, "BS04B040UC020SC001-Evt005.do", {
      "s004.chohyoKanriNo": chohyoId,
    });
    const csvText = decodeShiftJis(csvBytes);
    const parsed = parseSeisenVegCsv(csvText, marketLabel);
    if (!parsed.date) {
      parsed.date = `${ymd8.slice(0, 4)}-${ymd8.slice(4, 6)}-${ymd8.slice(6, 8)}`;
    }
    if (parsed.items.length) {
      return {
        parsed,
        sourceUrl: `maff:seisen:${cityLabel}:${parsed.date}`,
      };
    }
  }
  return null;
}

export async function fetchSeisenTenDaysZip(
  session: SeisenSession,
  year: number,
  month: number,
  tendays: 1 | 2 | 3,
): Promise<Map<string, Uint8Array>> {
  const zipBytes = await postSeisenBytes(session, "BS04B040UC020SC002-Evt001.do", {
    "s027.sessionId": session.jsessionId,
    "s027.year": String(year),
    "s027.month": pad2(month),
    "s027.tendays": String(tendays),
    "s027.chohyoFileType": "CSV",
  });
  if (zipBytes.length < 100 || zipBytes[0] !== 0x50 || zipBytes[1] !== 0x4b) {
    return new Map();
  }
  return await unzipEntries(zipBytes);
}

function tendaysWindowsForDate(ymd: string, includeAdjacent: boolean): Array<{ year: number; month: number; tendays: 1 | 2 | 3 }> {
  const m = String(ymd).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return [];
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const td: 1 | 2 | 3 = d <= 10 ? 1 : (d <= 20 ? 2 : 3);
  const out: Array<{ year: number; month: number; tendays: 1 | 2 | 3 }> = [{ year: y, month: mo, tendays: td }];
  if (!includeAdjacent) return out;

  const prevYmd = shiftYmd(ymd, -7);
  const nextYmd = shiftYmd(ymd, 7);
  for (const cand of [prevYmd, nextYmd]) {
    const cm = cand.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!cm) continue;
    const cy = Number(cm[1]);
    const cmo = Number(cm[2]);
    const cd = Number(cm[3]);
    const ctd: 1 | 2 | 3 = cd <= 10 ? 1 : (cd <= 20 ? 2 : 3);
    if (!out.some((w) => w.year === cy && w.month === cmo && w.tendays === ctd)) {
      out.push({ year: cy, month: cmo, tendays: ctd });
    }
  }
  return out;
}

export async function writeMarketPricesGeneric(
  supabaseAdmin: SupabaseClient,
  region: string,
  market: string,
  parsed: ParsedMarket,
  sourceUrl: string,
) {
  const dateStr = String(parsed.date || "").trim().slice(0, 10);
  const importedAtIso = new Date().toISOString();
  const rawItems = parsed.items || [];
  if (!dateStr || !rawItems.length) {
    return { date: dateStr, market, count: 0, importedAt: importedAtIso };
  }

  const storeHeaderCommentInTrend = region === "tokyo" || region === "tokyo_toyosu";
  const dedup = new Map<string, Record<string, unknown>>();
  for (const it of rawItems) {
    const itemName = String(it.name || "").trim();
    if (!itemName) continue;
    const origin = String(it.origin || "").trim();
    const unit = String(it.unit || "kg").trim() || "kg";
    const key = `${itemName}\0${origin}\0${unit}`;
    if (dedup.has(key)) continue;
    dedup.set(key, {
      market_region: region,
      price_date: dateStr,
      market_name: market,
      item_name: itemName,
      quantity_kg: it.qtyKg,
      origin,
      unit_qty: it.unitSize,
      unit,
      price_high: it.high,
      price_mid: it.mid,
      price_low: it.low,
      trend: storeHeaderCommentInTrend ? String(parsed.comment || "") : String(it.trend || ""),
      source_url: sourceUrl || "",
      imported_at: importedAtIso,
    });
  }

  const rows = Array.from(dedup.values());
  if (!rows.length) return { date: dateStr, market, count: 0, importedAt: importedAtIso };

  const { error: delErr } = await supabaseAdmin
    .from("market_prices")
    .delete()
    .eq("market_region", region)
    .eq("market_name", market)
    .eq("price_date", dateStr);
  if (delErr) throw new Error(`market_prices 削除エラー: ${delErr.message}`);

  const { error: insErr } = await supabaseAdmin
    .from("market_prices")
    .insert(rows);
  if (insErr) throw new Error(`market_prices 書込エラー: ${insErr.message}`);

  return { date: dateStr, market, count: rows.length, importedAt: importedAtIso };
}

export async function readMarketPricesGeneric(
  supabaseAdmin: SupabaseClient,
  region: string,
  market: string,
  dateStr = "",
) {
  let targetDate = String(dateStr || "").trim().slice(0, 10);
  if (!targetDate) {
    const { data: latestRow, error: latestErr } = await supabaseAdmin
      .from("market_prices")
      .select("price_date")
      .eq("market_region", region)
      .eq("market_name", market)
      .order("price_date", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latestErr) throw new Error(latestErr.message);
    if (!latestRow?.price_date) return null;
    targetDate = String(latestRow.price_date);
  }

  const { data: rows, error } = await supabaseAdmin
    .from("market_prices")
    .select(
      "price_date, market_name, item_name, quantity_kg, origin, unit_qty, unit, price_high, price_mid, price_low, trend, source_url, imported_at",
    )
    .eq("market_region", region)
    .eq("market_name", market)
    .eq("price_date", targetDate)
    .order("id", { ascending: true });

  if (error) throw new Error(error.message);
  if (!rows || !rows.length) return null;

  const head = rows[0];
  const sourceUrl = String(head.source_url || "");
  const isTokyoLayout = region === "tokyo" || region === "tokyo_toyosu";
  const comment = isTokyoLayout ? String(head.trend || "") : "";

  const items: MarketItem[] = rows.map((r) => ({
    name: String(r.item_name || ""),
    qtyKg: r.quantity_kg == null ? null : Number(r.quantity_kg),
    origin: String(r.origin || ""),
    unitSize: r.unit_qty == null ? null : Number(r.unit_qty),
    unit: String(r.unit || "kg"),
    high: r.price_high == null ? null : Number(r.price_high),
    mid: r.price_mid == null ? null : Number(r.price_mid),
    low: r.price_low == null ? null : Number(r.price_low),
    trend: isTokyoLayout ? "" : String(r.trend || ""),
  }));

  return {
    date: targetDate,
    market: String(head.market_name || market),
    comment,
    items,
    importedAtRaw: String(head.imported_at || ""),
    sourceUrl,
  };
}

export async function readMarketPricesNearDate(
  supabaseAdmin: SupabaseClient,
  region: string,
  market: string,
  targetDate: string,
  maxOffsetDays = 7,
) {
  const minD = shiftYmd(targetDate, -maxOffsetDays);
  const maxD = shiftYmd(targetDate, maxOffsetDays);
  if (!minD || !maxD) return null;

  const { data: dateRows, error } = await supabaseAdmin
    .from("market_prices")
    .select("price_date")
    .eq("market_region", region)
    .eq("market_name", market)
    .gte("price_date", minD)
    .lte("price_date", maxD);

  if (error || !dateRows || !dateRows.length) return null;
  const distinctDates = Array.from(new Set(dateRows.map((r) => String(r.price_date || "").slice(0, 10)))).filter(Boolean);
  if (!distinctDates.length) return null;

  const targetMs = Date.parse(`${targetDate}T12:00:00Z`);
  distinctDates.sort((a, b) => {
    const da = Math.abs(Date.parse(`${a}T12:00:00Z`) - targetMs);
    const db = Math.abs(Date.parse(`${b}T12:00:00Z`) - targetMs);
    if (da !== db) return da - db;
    return a < b ? -1 : 1; // 同距離なら前日を優先
  });

  return await readMarketPricesGeneric(supabaseAdmin, region, market, distinctDates[0]);
}

/**
 * 指定日(または近傍±7日)の農水省14都市データを10日旬ZIPから取得し、
 * 該当市のデータを返す（同じZIP内の他MAFF一次都市も同じ日の分を同時キャッシュ可能）。
 */
export async function fetchSeisenNearDateFromZip(
  supabaseAdmin: SupabaseClient,
  targetConfig: RegionalMarketConfig,
  wantDate: string,
  nearDate: boolean,
  alsoCacheSiblingMaffCities = true,
): Promise<{
  parsed: ParsedMarket;
  sourceUrl: string;
  importedAt: string;
} | null> {
  const session = await openSeisenSession();
  const windows = tendaysWindowsForDate(wantDate, nearDate);
  const allEntries = new Map<string, Uint8Array>();

  for (const w of windows) {
    try {
      const zipMap = await fetchSeisenTenDaysZip(session, w.year, w.month, w.tendays);
      for (const [k, v] of zipMap.entries()) {
        allEntries.set(k.split("/").pop() || k, v);
      }
      // 完全一致の日付が最初の窓にあれば追加の窓は取得しない
      const ymd8 = wantDate.replace(/-/g, "");
      if (allEntries.has(`${ymd8}${targetConfig.seisenSuffix}`)) {
        break;
      }
    } catch (e) {
      console.warn("[regional-markets] SEISEN zip fetch failed:", w, e);
    }
  }

  if (!allEntries.size) return null;

  // 対象都市のファイルから日付候補を抽出
  const targetFiles: Array<{ ymd: string; bytes: Uint8Array }> = [];
  for (const [name, bytes] of allEntries.entries()) {
    const cleanName = name.split("/").pop() || name;
    if (!cleanName.endsWith(targetConfig.seisenSuffix)) continue;
    const dm = cleanName.match(/^(\d{8})/);
    if (!dm) continue;
    const ymd = `${dm[1].slice(0, 4)}-${dm[1].slice(4, 6)}-${dm[1].slice(6, 8)}`;
    targetFiles.push({ ymd, bytes });
  }
  if (!targetFiles.length) return null;

  const targetMs = Date.parse(`${wantDate}T12:00:00Z`);
  targetFiles.sort((a, b) => {
    const da = Math.abs(Date.parse(`${a.ymd}T12:00:00Z`) - targetMs);
    const db = Math.abs(Date.parse(`${b.ymd}T12:00:00Z`) - targetMs);
    if (da !== db) return da - db;
    return a.ymd < b.ymd ? -1 : 1;
  });

  const best = targetFiles[0];
  const diffDays = Math.abs(Date.parse(`${best.ymd}T12:00:00Z`) - targetMs) / 86400000;
  if (!nearDate && diffDays > 0) return null;
  if (nearDate && diffDays > 7) return null;

  const parsed = parseSeisenVegCsv(decodeShiftJis(best.bytes), targetConfig.marketName);
  if (!parsed.date) parsed.date = best.ymd;
  if (!parsed.items.length) return null;

  const sourceUrl = `maff:seisen:${targetConfig.seisenCode}:${best.ymd}`;
  const written = await writeMarketPricesGeneric(
    supabaseAdmin,
    targetConfig.region,
    targetConfig.marketName,
    parsed,
    sourceUrl,
  );

  // 同日の他MAFF一次都市（東京・大阪以外）もまとめて保存して切替時の待ち時間をゼロにする
  if (alsoCacheSiblingMaffCities) {
    const ymd8 = best.ymd.replace(/-/g, "");
    const siblingSaves: Promise<unknown>[] = [];
    for (const cfg of Object.values(REGIONAL_MARKET_CONFIGS)) {
      if (cfg.region === targetConfig.region) continue;
      if (cfg.tokyoCsvId || cfg.osakaIchiba) continue; // 東京・大阪の独自CSVを上書きしない
      const entry = allEntries.get(`${ymd8}${cfg.seisenSuffix}`);
      if (!entry) continue;
      const sibParsed = parseSeisenVegCsv(decodeShiftJis(entry), cfg.marketName);
      if (!sibParsed.date) sibParsed.date = best.ymd;
      if (!sibParsed.items.length) continue;
      siblingSaves.push(
        writeMarketPricesGeneric(
          supabaseAdmin,
          cfg.region,
          cfg.marketName,
          sibParsed,
          `maff:seisen:${cfg.seisenCode}:${best.ymd}`,
        ).catch(() => null),
      );
    }
    if (siblingSaves.length) {
      await Promise.all(siblingSaves);
    }
  }

  return { parsed, sourceUrl, importedAt: written.importedAt };
}

// 東京都（大田 Sei_K2 / 豊洲 Sei_K1）汎用取得
function parseTokyoMarketJaDate(line: string): string {
  const s = String(line || "");
  const reiwa = s.match(/令和\s*(\d+)\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (reiwa) {
    const y = 2018 + Number(reiwa[1]);
    return `${y}-${pad2(reiwa[2])}-${pad2(reiwa[3])}`;
  }
  const west = s.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (west) {
    return `${west[1]}-${pad2(west[2])}-${pad2(west[3])}`;
  }
  return "";
}

export function parseTokyoMarketCsvFor(text: string, defaultMarketName = "大田"): ParsedMarket {
  const lines = String(text || "").split(/\r?\n/);
  let section = "";
  let dateLabel = "";
  let comment = "";
  let current: {
    name: string;
    qtyKg: number | null;
    origin: string;
    unitSize: number | null;
    high: number | null;
    mid: number | null;
    low: number | null;
    _score: number;
  } | null = null;
  const items: MarketItem[] = [];

  function flush() {
    if (!current) return;
    items.push({
      name: current.name,
      qtyKg: current.qtyKg,
      origin: current.origin || "",
      unitSize: current.unitSize,
      unit: "kg",
      high: current.high,
      mid: current.mid,
      low: current.low,
      trend: "",
    });
    current = null;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    if (!dateLabel) {
      const d = parseTokyoMarketJaDate(line);
      if (d) dateLabel = d;
    }
    if (line.startsWith("野菜（単位") || line.startsWith("野菜(単位")) {
      section = "veg";
      continue;
    }
    if (line.startsWith("果実（単位") || line.startsWith("果実(単位")) {
      flush();
      break;
    }
    if (line.startsWith("【市況】")) {
      comment = line.replace(/^【市況】\s*,?\s*/, "").replace(/^"|"$/g, "").trim();
      continue;
    }
    if (section !== "veg") continue;
    if (line.startsWith("品名")) continue;

    const row = parseCsvSimple(line)[0] || line.split(",");
    const name = String(row[0] || "").trim();
    if (name) {
      flush();
      current = {
        name,
        qtyKg: toNum(row[1]),
        origin: "",
        unitSize: null,
        high: null,
        mid: null,
        low: null,
        _score: -1,
      };
    }
    if (!current) continue;

    const method = String(row[2] || "").trim();
    const origin = String(row[5] || "").trim();
    const unitSize = toNum(row[6]);
    const high = toNum(row[7]);
    const mid = toNum(row[8]);
    const low = toNum(row[9]);
    if (high == null && mid == null && low == null) continue;

    let score = 0;
    if (mid != null) score += 3;
    if (high != null) score += 1;
    if (low != null) score += 1;
    if (method === "相対") score += 5;
    if (origin === "各地") score += 1;

    if (score > current._score) {
      current._score = score;
      current.high = high;
      current.mid = mid;
      current.low = low;
      current.origin = origin;
      current.unitSize = unitSize;
    }
  }
  flush();

  return {
    date: dateLabel,
    market: defaultMarketName,
    comment,
    items,
  };
}

export async function fetchTokyoCsvAtDate(
  ymd: string,
  csvId: string,
  marketName: string,
): Promise<{ parsed: ParsedMarket; url: string } | null> {
  const m = String(ymd).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const ym = m[1] + m[2];
  const ymd8 = m[1] + m[2] + m[3];
  const url = `${TOKYO_NIPPO_BASE}${ym}/${ymd8}/Sei/${csvId}.csv`;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(7000),
      redirect: "follow",
      headers: { "User-Agent": "Mozilla/5.0", "Referer": TOKYO_NIPPO_BASE },
    });
    if (res.status !== 200) return null;
    const text = decodeShiftJis(new Uint8Array(await res.arrayBuffer()));
    if (!text || !text.includes("販売結果")) return null;
    const parsed = parseTokyoMarketCsvFor(text, marketName);
    if (!parsed.date) parsed.date = ymd;
    if (!parsed.items.length) return null;
    return { parsed, url };
  } catch {
    return null;
  }
}

export async function fetchTokyoNearDate(
  supabaseAdmin: SupabaseClient,
  region: string,
  marketName: string,
  csvId: string,
  baseDate: string,
  nearDate: boolean,
): Promise<{ parsed: ParsedMarket; url: string; importedAt: string } | null> {
  const offsets = nearDate ? NEAR_DATE_OFFSETS : [0];
  for (const off of offsets) {
    const candDate = shiftYmd(baseDate, off);
    if (!candDate) continue;
    const hit = await fetchTokyoCsvAtDate(candDate, csvId, marketName);
    if (hit) {
      const written = await writeMarketPricesGeneric(
        supabaseAdmin,
        region,
        marketName,
        hit.parsed,
        hit.url,
      );
      return { parsed: hit.parsed, url: hit.url, importedAt: written.importedAt };
    }
  }
  return null;
}

export async function handleRegionalMarketDaily(
  supabaseAdmin: SupabaseClient,
  params: Record<string, unknown>,
) {
  const region = String(params.region || "").trim().toLowerCase();
  const cfg = REGIONAL_MARKET_CONFIGS[region];
  if (!cfg) {
    throw new Error(`未対応の市場地域です: ${region}`);
  }
  const market = String(params.market || cfg.marketName).trim() || cfg.marketName;
  const refresh = !!params.refresh;
  const wantDate = String(params.date || "").trim().replace(/\//g, "-").slice(0, 10);
  const nearDate = !!params.nearDate;
  const today = getTodayJstYmd();

  // 1. DB キャッシュ参照（refresh でない場合）
  if (!refresh) {
    if (wantDate) {
      const exact = await readMarketPricesGeneric(supabaseAdmin, region, market, wantDate);
      if (exact && exact.items.length) {
        return {
          success: true,
          source: exact.sourceUrl.startsWith("maff:") ? "maff-seisen" : "supabase",
          region,
          date: exact.date,
          requestedDate: wantDate,
          shiftedFromHoliday: exact.date !== wantDate,
          market: exact.market,
          comment: exact.comment,
          items: exact.items,
          importedAt: exact.importedAtRaw,
          sourceUrl: exact.sourceUrl,
          count: exact.items.length,
        };
      }
    } else {
      const latest = await readMarketPricesGeneric(supabaseAdmin, region, market, "");
      if (latest && latest.items.length) {
        const dbAgeMs = latest.importedAtRaw ? Date.now() - Date.parse(latest.importedAtRaw) : Infinity;
        if (latest.date >= today || dbAgeMs < 15 * 60 * 1000) {
          return {
            success: true,
            source: latest.sourceUrl.startsWith("maff:") ? "maff-seisen" : "supabase",
            region,
            today,
            date: latest.date,
            market: latest.market,
            comment: latest.comment,
            items: latest.items,
            importedAt: latest.importedAtRaw,
            sourceUrl: latest.sourceUrl,
            count: latest.items.length,
          };
        }
      }
    }
  }

  // 2. 東京都（豊洲・大田）の直近または指定日取得
  if (cfg.tokyoCsvId) {
    const baseDate = wantDate || today;
    const hit = await fetchTokyoNearDate(
      supabaseAdmin,
      region,
      market,
      cfg.tokyoCsvId,
      baseDate,
      wantDate ? nearDate : true,
    );
    if (hit) {
      return {
        success: true,
        source: "csv",
        region,
        date: hit.parsed.date,
        requestedDate: wantDate || undefined,
        shiftedFromHoliday: !!(wantDate && hit.parsed.date !== wantDate),
        market: hit.parsed.market,
        comment: hit.parsed.comment || "",
        items: hit.parsed.items,
        importedAt: hit.importedAt,
        sourceUrl: hit.url,
        count: hit.parsed.items.length,
      };
    }
  }

  // 3. 農水省 青果物卸売市場調査（14都市・日別CSV/ZIP）
  if (wantDate) {
    const zipHit = await fetchSeisenNearDateFromZip(
      supabaseAdmin,
      cfg,
      wantDate,
      nearDate,
      true,
    );
    if (zipHit) {
      return {
        success: true,
        source: "maff-seisen",
        region,
        date: zipHit.parsed.date,
        requestedDate: wantDate,
        shiftedFromHoliday: zipHit.parsed.date !== wantDate,
        market: zipHit.parsed.market,
        comment: zipHit.parsed.comment || "",
        items: zipHit.parsed.items,
        importedAt: zipHit.importedAt,
        sourceUrl: zipHit.sourceUrl,
        count: zipHit.parsed.items.length,
      };
    }
    if (nearDate) {
      const dbNear = await readMarketPricesNearDate(supabaseAdmin, region, market, wantDate, 7);
      if (dbNear && dbNear.items.length) {
        return {
          success: true,
          source: "supabase",
          region,
          date: dbNear.date,
          requestedDate: wantDate,
          shiftedFromHoliday: dbNear.date !== wantDate,
          market: dbNear.market,
          comment: dbNear.comment,
          items: dbNear.items,
          importedAt: dbNear.importedAtRaw,
          sourceUrl: dbNear.sourceUrl,
          count: dbNear.items.length,
        };
      }
    }
    throw new Error(`${market}市場の指定日（${wantDate}）データが見つかりませんでした（休場または公開期間外）。`);
  }

  // 最新日の取得
  const live = await fetchSeisenLatestForCity(cfg.seisenCityLabel, market);
  if (live && live.parsed.items.length) {
    const written = await writeMarketPricesGeneric(
      supabaseAdmin,
      region,
      market,
      live.parsed,
      live.sourceUrl,
    );
    return {
      success: true,
      source: "maff-seisen",
      region,
      today,
      date: live.parsed.date,
      market: live.parsed.market,
      comment: live.parsed.comment || "",
      items: live.parsed.items,
      importedAt: written.importedAt,
      sourceUrl: live.sourceUrl,
      count: live.parsed.items.length,
    };
  }

  // 最終フォールバック：DBの保存済み最新
  const fallback = await readMarketPricesGeneric(supabaseAdmin, region, market, "");
  if (fallback && fallback.items.length) {
    return {
      success: true,
      source: "sheet-fallback",
      region,
      date: fallback.date,
      market: fallback.market,
      comment: fallback.comment,
      items: fallback.items,
      importedAt: fallback.importedAtRaw,
      sourceUrl: fallback.sourceUrl,
      count: fallback.items.length,
      warning: `最新データの取得が混み合っているため、保存済みデータ（${fallback.date}）を表示しています。`,
    };
  }

  throw new Error(`${market}市場のデータを取得できませんでした。しばらく経ってから再試行してください。`);
}

export async function handleMarketYearOverview(
  supabaseAdmin: SupabaseClient,
  params: Record<string, unknown>,
) {
  const region = String(params.region || "tokyo").trim().toLowerCase();
  const cfg = REGIONAL_MARKET_CONFIGS[region];
  if (!cfg) {
    throw new Error(`未対応の市場地域です: ${region}`);
  }
  const market = String(params.market || cfg.marketName).trim() || cfg.marketName;
  const today = getTodayJstYmd();
  const curYear = Number(today.slice(0, 4));
  const curMonth = Number(today.slice(5, 7));
  const year = Math.max(2017, Math.min(curYear, Number(params.year) || (curYear - 1)));
  const backfill = params.backfill !== false;
  const itemName = String(params.itemName || "").trim();

  const startDate = `${year}-01-01`;
  const endDate = `${year}-12-31`;

  async function queryYearRows() {
    let q = supabaseAdmin
      .from("market_prices")
      .select(
        "price_date, market_name, item_name, quantity_kg, origin, unit_qty, unit, price_high, price_mid, price_low, trend, source_url",
      )
      .eq("market_region", region)
      .eq("market_name", market)
      .gte("price_date", startDate)
      .lte("price_date", endDate);
    if (itemName) {
      q = q.eq("item_name", itemName);
    }
    const { data, error } = await q.order("price_date", { ascending: true }).limit(4000);
    if (error) throw new Error(error.message);
    return data || [];
  }

  let rows = await queryYearRows();
  const existingMonths = new Set(rows.map((r) => String(r.price_date || "").slice(0, 7)).filter(Boolean));
  const maxTargetMonth = year === curYear ? curMonth : 12;
  const missingMonths: number[] = [];
  for (let m = 1; m <= maxTargetMonth; m++) {
    const ym = `${year}-${pad2(m)}`;
    if (!existingMonths.has(ym)) missingMonths.push(m);
  }

  let backfilledMonths = 0;
  if (backfill && missingMonths.length > 0) {
    const deadlineMs = Date.now() + 20000;
    let session: SeisenSession | null = null;
    if (!cfg.tokyoCsvId) {
      try {
        session = await openSeisenSession();
      } catch (e) {
        console.warn("[year-overview] openSeisenSession failed:", e);
      }
    }

    const CHUNK = 3;
    for (let i = 0; i < missingMonths.length; i += CHUNK) {
      if (Date.now() > deadlineMs) break;
      const batch = missingMonths.slice(i, i + CHUNK);
      await Promise.all(
        batch.map(async (mo) => {
          if (Date.now() > deadlineMs) return;
          const midMonthYmd = `${year}-${pad2(mo)}-15`;
          if (cfg.tokyoCsvId) {
            const offsets = [0, -1, 1, -2, 2, -3, 3, -4, 4];
            for (const off of offsets) {
              const cand = shiftYmd(midMonthYmd, off);
              if (!cand || cand > today) continue;
              const hit = await fetchTokyoCsvAtDate(cand, cfg.tokyoCsvId, market);
              if (hit) {
                await writeMarketPricesGeneric(supabaseAdmin, region, market, hit.parsed, hit.url);
                backfilledMonths++;
                return;
              }
            }
          } else if (session) {
            try {
              const zipMap = await fetchSeisenTenDaysZip(session, year, mo, 2);
              const cands: Array<{ ymd: string; bytes: Uint8Array }> = [];
              for (const [k, bytes] of zipMap.entries()) {
                const clean = k.split("/").pop() || k;
                if (!clean.endsWith(cfg.seisenSuffix)) continue;
                const dm = clean.match(/^(\d{8})/);
                if (!dm) continue;
                const ymd = `${dm[1].slice(0, 4)}-${dm[1].slice(4, 6)}-${dm[1].slice(6, 8)}`;
                if (ymd <= today) cands.push({ ymd, bytes });
              }
              if (cands.length) {
                const midMs = Date.parse(`${midMonthYmd}T12:00:00Z`);
                cands.sort((a, b) =>
                  Math.abs(Date.parse(`${a.ymd}T12:00:00Z`) - midMs) -
                  Math.abs(Date.parse(`${b.ymd}T12:00:00Z`) - midMs)
                );
                const pick = cands[0];
                const parsed = parseSeisenVegCsv(decodeShiftJis(pick.bytes), market);
                if (!parsed.date) parsed.date = pick.ymd;
                if (parsed.items.length) {
                  await writeMarketPricesGeneric(
                    supabaseAdmin,
                    region,
                    market,
                    parsed,
                    `maff:seisen:${cfg.seisenCode}:${pick.ymd}`,
                  );
                  backfilledMonths++;
                }
              }
            } catch (e) {
              console.warn(`[year-overview] zip ${year}-${mo} failed:`, e);
            }
          }
        }),
      );
    }

    if (backfilledMonths > 0) {
      rows = await queryYearRows();
    }
  }

  const finalMonths = new Set(rows.map((r) => String(r.price_date || "").slice(0, 7)).filter(Boolean));
  return {
    success: true,
    year,
    region,
    market,
    monthsCovered: finalMonths.size,
    backfilledMonths,
    rows: rows.map((r) => ({
      date: String(r.price_date || ""),
      market: String(r.market_name || ""),
      name: String(r.item_name || ""),
      qtyKg: r.quantity_kg == null ? null : Number(r.quantity_kg),
      origin: String(r.origin || ""),
      unitSize: r.unit_qty == null ? null : Number(r.unit_qty),
      unit: String(r.unit || "kg"),
      high: r.price_high == null ? null : Number(r.price_high),
      mid: r.price_mid == null ? null : Number(r.price_mid),
      low: r.price_low == null ? null : Number(r.price_low),
      trend: region === "tokyo" || region === "tokyo_toyosu" ? "" : String(r.trend || ""),
      sourceUrl: String(r.source_url || ""),
    })),
  };
}
