import { createClient } from "npm:@supabase/supabase-js@2";
import { handleCorsPreflight, jsonResponse } from "../_shared/cors.ts";
import { resolveTargetOrgMembership, isDeveloperRole } from "../_shared/org-access.ts";

function getEnvOrThrow(name: string): string {
  const val = Deno.env.get(name)?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatJstTimestamp(): string {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return `${d.getUTCFullYear()}/${pad2(d.getUTCMonth() + 1)}/${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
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
    .select("id, org_id, role")
    .eq("auth_user_id", userData.user.id)
    .eq("is_active", true);

  if (memErr || !memberships || !memberships.length) {
    return { error: "有効な所属組織が見つかりません", status: 403 as const };
  }

  const typedMemberships = memberships as Array<{ id: string; org_id: string; role: string }>;
  const orgIds = Array.from(
    new Set(
      typedMemberships
        .map((m) => String(m?.org_id || "").trim())
        .filter(Boolean),
    ),
  );
  const isDeveloper = typedMemberships.some((m) => isDeveloperRole(m.role));

  return {
    userId: userData.user.id,
    orgIds,
    memberships: typedMemberships,
    isDeveloper,
    supabaseAdmin,
  };
}

function stripJsonFence(raw: string): string {
  let text = String(raw || "").trim();
  if (text.startsWith("```json")) {
    text = text.replace(/^```json/, "").replace(/```$/, "").trim();
  } else if (text.startsWith("```")) {
    text = text.replace(/^```/, "").replace(/```$/, "").trim();
  }
  return text;
}

const DEFAULT_GEMINI_MODELS = [
  "gemini-helium",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
] as const;

const GEMINI_REQUEST_TIMEOUT_MS = 45_000;

interface GeminiApiError extends Error {
  status?: number;
  retryable?: boolean;
  model?: string;
}

function createGeminiError(
  message: string,
  opts: { status?: number; retryable?: boolean; model?: string } = {},
): GeminiApiError {
  const err = new Error(message) as GeminiApiError;
  if (opts.status !== undefined) err.status = opts.status;
  if (opts.retryable !== undefined) err.retryable = opts.retryable;
  if (opts.model !== undefined) err.model = opts.model;
  return err;
}

function resolveGeminiModels(): string[] {
  const multiRaw = Deno.env.get("GEMINI_MODELS")?.trim();
  if (multiRaw) {
    const parsed = Array.from(
      new Set(
        multiRaw
          .split(",")
          .map((m) => m.trim())
          .filter(Boolean),
      ),
    );
    if (parsed.length > 0) return parsed;
  }
  const single = Deno.env.get("GEMINI_MODEL")?.trim();
  if (single) {
    return Array.from(new Set([single, ...DEFAULT_GEMINI_MODELS]));
  }
  return [...DEFAULT_GEMINI_MODELS];
}

function adaptPayloadForModel(
  model: string,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const genCfg = payload.generationConfig;
  if (!genCfg || typeof genCfg !== "object") return payload;
  const genCfgObj = genCfg as Record<string, unknown>;
  const thinkingCfg = genCfgObj.thinkingConfig;
  if (!thinkingCfg || typeof thinkingCfg !== "object") return payload;
  const thinkingCfgObj = thinkingCfg as Record<string, unknown>;
  const level = String(thinkingCfgObj.thinkingLevel || "").trim().toLowerCase();
  if (level === "minimal" && /^gemini-(?:4|3\.8)(?:\b|[-.])/i.test(model)) {
    return {
      ...payload,
      generationConfig: {
        ...genCfgObj,
        thinkingConfig: {
          ...thinkingCfgObj,
          thinkingLevel: "low",
        },
      },
    };
  }
  return payload;
}

function isRetryableHttpError(status: number, bodyText: string): boolean {
  if (status === 401 || status === 403) return false;
  if (status === 404 || status === 408 || status === 429 || status >= 500) return true;
  if (status === 400) {
    return /unsupported|not supported|thinking|not enabled|invalid.*model|tool|overload|unavailable|resource_exhausted|capacity/i.test(bodyText);
  }
  return false;
}

function shouldFallbackToNextModel(err: unknown): boolean {
  if (err && typeof err === "object" && "retryable" in err) {
    return Boolean((err as GeminiApiError).retryable);
  }
  return true;
}

async function fetchGeminiGenerateContent(
  apiKey: string,
  model: string,
  payload: Record<string, unknown>,
): Promise<Record<string, any>> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const adaptedPayload = adaptPayloadForModel(model, payload);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GEMINI_REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(adaptedPayload),
      signal: ctrl.signal,
    });
  } catch (err) {
    const isAbort = (err instanceof DOMException && err.name === "AbortError") ||
      (err instanceof Error && err.name === "AbortError");
    if (isAbort) {
      throw createGeminiError(`Gemini API Timeout (${model})`, {
        status: 504,
        retryable: true,
        model,
      });
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw createGeminiError(`Gemini API Network Error (${model}): ${msg}`, {
      retryable: true,
      model,
    });
  } finally {
    clearTimeout(timer);
  }

  const bodyText = await res.text();
  if (!res.ok) {
    throw createGeminiError(
      `Gemini API Error (${model}): ${res.status} - ${bodyText.slice(0, 500)}`,
      {
        status: res.status,
        retryable: isRetryableHttpError(res.status, bodyText),
        model,
      },
    );
  }

  try {
    return JSON.parse(bodyText);
  } catch {
    throw createGeminiError(`Gemini API Invalid JSON (${model})`, {
      status: res.status,
      retryable: true,
      model,
    });
  }
}

async function runWithModelFallback<T>(
  models: string[],
  actionLabel: string,
  fn: (model: string) => Promise<T>,
): Promise<{ result: T; model: string }> {
  const failures: Array<{ model: string; message: string }> = [];
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    try {
      const result = await fn(model);
      if (i > 0) {
        console.info(
          `[gemini-proxy fallback succeeded] action=${actionLabel} model=${model} attempt=${i + 1}/${models.length}`,
        );
      }
      return { result, model };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push({ model, message });
      if (!shouldFallbackToNextModel(err)) {
        throw err;
      }
      if (i < models.length - 1) {
        console.warn(
          `[gemini-proxy fallback] action=${actionLabel} failedModel=${model} nextModel=${models[i + 1]} reason=${message}`,
        );
        continue;
      }
      if (failures.length > 1) {
        throw new Error(
          `すべてのGeminiモデルで処理に失敗しました (${failures.map((f) => `${f.model}: ${f.message}`).join(" / ")})`,
        );
      }
      throw err;
    }
  }
  throw new Error("利用可能なGeminiモデルが設定されていません。");
}

async function callGeminiApi(
  apiKey: string,
  models: string[],
  actionLabel: string,
  payload: Record<string, unknown>,
): Promise<{ data: unknown; model: string }> {
  const { result, model } = await runWithModelFallback(models, actionLabel, async (m) => {
    const json = await fetchGeminiGenerateContent(apiKey, m, payload);
    if (!json?.candidates?.length) {
      throw createGeminiError("Geminiから有効な回答が得られませんでした。", {
        retryable: true,
        model: m,
      });
    }
    const parts: Array<{ text?: string; thought?: boolean }> =
      json.candidates[0]?.content?.parts || [];
    const textPart = parts.find((p) => p.text && !p.thought) || parts.find((p) => p.text);
    if (!textPart?.text) {
      throw createGeminiError("Geminiからテキスト回答が得られませんでした。", {
        retryable: true,
        model: m,
      });
    }

    const cleaned = stripJsonFence(textPart.text);
    try {
      return JSON.parse(cleaned);
    } catch {
      throw createGeminiError(`Geminiの出力がJSON形式ではありませんでした: ${cleaned}`, {
        retryable: true,
        model: m,
      });
    }
  });
  return { data: result, model };
}

async function callGeminiWithGoogleSearch(
  apiKey: string,
  models: string[],
  actionLabel: string,
  basePayload: Record<string, unknown>,
): Promise<{ json: Record<string, any>; imageSearch: boolean; model: string }> {
  const { result, model } = await runWithModelFallback(models, actionLabel, async (m) => {
    let imageSearch = true;
    let json: Record<string, any>;
    try {
      json = await fetchGeminiGenerateContent(apiKey, m, {
        ...basePayload,
        tools: [{ google_search: { searchTypes: { webSearch: {}, imageSearch: {} } } }],
      });
    } catch (err) {
      // 画像検索に対応していないモデルではウェブ検索だけでやり直す
      if (Number((err as GeminiApiError)?.status) !== 400) throw err;
      imageSearch = false;
      json = await fetchGeminiGenerateContent(apiKey, m, {
        ...basePayload,
        tools: [{ google_search: {} }],
      });
    }
    if (!json?.candidates?.length) {
      throw createGeminiError("Geminiから有効な回答が得られませんでした。", {
        retryable: true,
        model: m,
      });
    }
    return { json, imageSearch };
  });
  return { json: result.json, imageSearch: result.imageSearch, model };
}

async function handleParseWithGemini(
  apiKey: string,
  models: string[],
  params: Record<string, unknown>,
) {
  const prompt = `
以下の自由記述テキストから、作業記録に必要な情報を抽出・推測し、必ず提供されたリストの中にある名前に変換してください。

【ユーザーの入力テキスト】
"${String(params.text || "")}"

【マスターデータ（この中から選ぶ）】
- 作業名リスト: ${JSON.stringify(params.workNames || [])}
- 作物名リスト: ${JSON.stringify(params.cropNames || [])}
- 圃場名リスト: ${JSON.stringify(params.fieldNames || [])}

【抽出ルール】
1. workName: 作業名リストの中で最も意味が近いものを1つ選ぶ。該当がなければ null
2. cropName: 作物名リストの中で最も意味が近いものを1つ選ぶ。該当がなければ null
3. polyId: 圃場名リストの中で最も意味が近いものを選び、その id を返す。該当がなければ null
4. startTime / endTime: "10時から2時間"などの表現から開始時間と終了時間（HH:mm形式）を推測する。終了時間が指定されていない「2時間」のような場合は、現在時刻を終了とし、そこから逆算して開始時間を出す。抽出できなければ null

【現在時刻】
${formatJstTimestamp()}

【出力フォーマット】
以下のJSONフォーマットのみを出力してください（マークダウンのコードブロックは不要です）。
{
  "workName": "該当する作業名",
  "cropName": "該当する作物名",
  "polyId": "該当する圃場ID",
  "startTime": "HH:mm",
  "endTime": "HH:mm"
}
`;

  const { data } = await callGeminiApi(apiKey, models, "parseWithGemini", {
    contents: [{ parts: [{ text: prompt }] }],
  });
  return data;
}

async function handleParseCropImageWithGemini(
  apiKey: string,
  models: string[],
  params: Record<string, unknown>,
) {
  const climate = String(params.climate || "一般地");
  const prompt =
    `作型表画像から播種/定植/収穫を抽出。産地=${climate}（画像に産地があれば優先）。
ルール:
- ずらし巻き・複数期間は type を分割。各 type の sowing/planting は最大1期間。
- 月=1-12, period="上"|"中"|"下"。期間は start_*/end_*。
- maker/crop/climate/variety があれば文字列、grainCountは「コート」または「生種」、characteristics は短い配列。無い項目は null。
JSONのみ:
{"maker":null,"crop":null,"climate":null,"variety":null,"grainCount":null,"characteristics":[],"types":[{"sowing":[{"start_month":1,"start_period":"中","end_month":2,"end_period":"上"}],"planting":[{"start_month":3,"start_period":"上","end_month":3,"end_period":"中"}],"harvesting":[{"start_month":5,"start_period":"上","end_month":6,"end_period":"下"}]}]}`;

  const payloadParts: Array<Record<string, unknown>> = [{ text: prompt }];
  const MAX_AI_FILES = 3;
  if (Array.isArray(params.files)) {
    for (const f of params.files.slice(0, MAX_AI_FILES)) {
      if (f && typeof f === "object") {
        const rec = f as Record<string, unknown>;
        payloadParts.push({
          inlineData: {
            mimeType: rec.mimeType,
            data: rec.base64Data,
          },
        });
      }
    }
  } else if (params.base64Data) {
    payloadParts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.base64Data,
      },
    });
  }

  const { data } = await callGeminiApi(apiKey, models, "parseCropImageWithGemini", {
    contents: [{ parts: payloadParts }],
    generationConfig: {
      thinkingConfig: { thinkingLevel: "minimal" },
      mediaResolution: "MEDIA_RESOLUTION_MEDIUM",
      responseMimeType: "application/json",
      maxOutputTokens: 4096,
      temperature: 0,
    },
  });
  return data;
}

function normalizeJaSlipSize(raw: unknown): string {
  const half = String(raw || "")
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[\s　]+/g, "")
    .toUpperCase();
  if (half === "LL") return "2L";
  if (half === "SS") return "2S";
  return half;
}

function normalizeJaSlipGrade(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s === "〇秀" || s === "◯秀" || s === "○秀" || s === "丸秀" || s === "(秀)" || s === "（秀）" || s === "㊙") {
    return "〇秀";
  }
  if (s.includes("秀") && (s.includes("丸") || s.includes("〇") || s.includes("◯") || s.includes("○") || s.includes("(") || s.includes("（"))) {
    return "〇秀";
  }
  if (s === "秀") return "秀";
  if (s === "優") return "優";
  return "";
}

function toFiniteNonNegNum(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const s = String(raw)
    .replace(/[０-９．]/g, (c) => (c === "．" ? "." : String.fromCharCode(c.charCodeAt(0) - 0xfee0)))
    .replace(/[,，\s]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) / 1000 : null;
}

function sanitizeJaSlipResult(raw: unknown) {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const shipDateRaw = String(src.shipDate || "").trim();
  const shipDate = /^\d{4}-\d{2}-\d{2}$/.test(shipDateRaw) ? shipDateRaw : "";

  const rowsRaw = Array.isArray(src.rows) ? src.rows : [];
  const rows = rowsRaw
    .map((item) => {
      const r = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      const size = normalizeJaSlipSize(r.size);
      const boxes = toFiniteNonNegNum(r.boxes);
      if (!size || boxes === null || boxes <= 0) return null;
      return {
        grade: normalizeJaSlipGrade(r.grade),
        size,
        boxes,
        uncertain: Boolean(r.uncertain),
      };
    })
    .filter((x): x is { grade: string; size: string; boxes: number; uncertain: boolean } => x !== null);

  const subtotalsRaw = Array.isArray(src.subtotals) ? src.subtotals : [];
  const subtotals = subtotalsRaw
    .map((item) => {
      const s = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      const boxes = toFiniteNonNegNum(s.boxes);
      if (boxes === null) return null;
      return {
        grade: normalizeJaSlipGrade(s.grade),
        boxes,
      };
    })
    .filter((x): x is { grade: string; boxes: number } => x !== null);

  const total = toFiniteNonNegNum(src.total);
  const warningsRaw = Array.isArray(src.warnings) ? src.warnings : [];
  const warnings = warningsRaw
    .map((w) => String(w || "").trim())
    .filter(Boolean)
    .slice(0, 10);

  return {
    cropName: String(src.cropName || "").trim().slice(0, 80),
    shipDate,
    slipNo: String(src.slipNo || "").trim().slice(0, 60),
    rows,
    subtotals,
    total,
    warnings,
  };
}

async function handleReadJaShipmentSlip(
  apiKey: string,
  models: string[],
  params: Record<string, unknown>,
) {
  const base64Data = String(params.base64Data || "").trim();
  if (!base64Data) {
    throw createGeminiError("伝票画像データが空です。", { retryable: false });
  }
  const mimeType = String(params.mimeType || "image/jpeg").trim() || "image/jpeg";
  const cropNames = Array.isArray(params.cropNames)
    ? params.cropNames.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 80)
    : [];
  const knownSizes = Array.isArray(params.knownSizes)
    ? params.knownSizes.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 20)
    : ["5L", "4L", "3L", "2L", "L", "M", "S", "2S", "3S"];

  const prompt = `農協（JA）の「販売品荷受票」の写真を読み取り、JSONのみを返してください。

【読み取りルール】
1. 画像が90度・180度回転している場合は、正しい向きに補正して読み取ってください。
2. 等級ブロックは左から順に「秀」「丸で囲んだ秀（〇秀）」「優」「見出し空欄（その他）」の4ブロックあります。
   見出しが空欄のブロックの grade は "" にしてください。丸で囲んだ秀は "〇秀" としてください。
3. 各ブロックには「階級（${knownSizes.join(", ")}）」「量目（＝箱数）」「kg」列があります。
   読み取るのは各階級の「量目」欄の手書き数字（箱数）です。
4. 「✓」「レ」「ノ」などのチェック記号は数字ではありません。無視してください。
5. 二重線・斜線・塗りつぶし等で消された数字は無視し、横に書き直された有効な数字だけを採用してください。
6. 「/」「−」「-」のみ、または空欄の行は 0 箱とみなし rows に出力しないでください。
7. 各ブロック下の「小計」と右下の「合計」も読み取り、各行の箱数の合計と照合してください。
   もし小計・合計と一致しない場合は該当箇所を見直し、それでも確信が持てない場合はその行に "uncertain": true を付け、理由を warnings 配列に入れてください。
8. 「品名」の手書き文字を読み取ってください。候補リスト ${JSON.stringify(cropNames)} に近い作物名があれば、その候補の表記に揃えてください。
9. 「出荷日」の和暦（例: 令和8年11月19日）は西暦（2018 + N年、令和8年=2026年）に変換し "YYYY-MM-DD" 形式で返してください。読めなければ "" にしてください。
10. 伝票番号が記載されていれば slipNo に入れてください（なければ ""）。

【読み取り例】
左端「秀」ブロックで L の量目が「12 ✓」、M の量目が「28 ✓」、小計が「40 ✓」、右下合計が「40 ✓」の場合:
{"cropName":"ブロッコリー","shipDate":"2026-11-19","slipNo":"","rows":[{"grade":"秀","size":"L","boxes":12,"uncertain":false},{"grade":"秀","size":"M","boxes":28,"uncertain":false}],"subtotals":[{"grade":"秀","boxes":40}],"total":40,"warnings":[]}

【出力JSONフォーマット（マークダウン不要・JSONのみ）】
{
  "cropName": "",
  "shipDate": "",
  "slipNo": "",
  "rows": [
    { "grade": "秀", "size": "L", "boxes": 12, "uncertain": false }
  ],
  "subtotals": [
    { "grade": "秀", "boxes": 40 }
  ],
  "total": 40,
  "warnings": []
}`;

  const { data } = await callGeminiApi(apiKey, models, "readJaShipmentSlip", {
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ],
    generationConfig: {
      mediaResolution: "MEDIA_RESOLUTION_HIGH",
      responseMimeType: "application/json",
      maxOutputTokens: 8192,
      temperature: 0,
    },
  });
  return sanitizeJaSlipResult(data);
}

const ANALYSIS_TYPE_DESCRIPTIONS: Record<string, string> = {
  work_instruction: "AI作業判断・作業指示（写真・メモ・圃場情報・直近の作業履歴・登録済み作業名マスターから、今行うべき作業の要否・優先度・実施日・期限・具体的な手順・必要資材を判断し、現場へそのまま出せる作業指示を作成する）",
  general: "総合診断（生育状態・栄養バランス・病害虫・環境要因・今後の管理ポイントをバランスよく診断）",
  pest_disease: "病害虫・生理障害・異常箇所の特定を最優先（葉の変色・斑点・害虫・水ストレス・生理障害の見分け方と原因候補を詳しく整理）",
  growth_compare: "複数枚・時系列での生育比較と変化分析（良化/悪化の傾向、栄養状態の推移、株間のばらつきを比較）",
  action_plan: "現場で今すぐ取れる対策・管理作業・経過観察手順の提案（優先度付きの具体的な作業ステップを中心に提案）",
};

const VALID_SEVERITIES = new Set(["良好", "経過観察", "注意", "要対応"]);
const VALID_LEVELS = new Set(["高", "中", "低"]);
const VALID_WORK_DECISIONS = new Set(["即時対応", "計画対応", "経過観察", "作業不要"]);
const VALID_URGENCIES = new Set(["今日中", "3日以内", "1週間以内", "経過観察後"]);

function sanitizeYmd(v: unknown): string {
  const s = String(v || "").trim().replace(/\//g, "-");
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}

function defaultWorkDecisionFromSeverity(severity: string): string {
  if (severity === "要対応") return "即時対応";
  if (severity === "注意") return "計画対応";
  if (severity === "良好") return "作業不要";
  return "経過観察";
}

function defaultUrgencyFromPriority(priority: string): string {
  if (priority === "高") return "今日中";
  if (priority === "低") return "1週間以内";
  return "3日以内";
}

function sanitizePhotoAnalysisResult(raw: unknown, model: string) {
  const obj = (raw && typeof raw === "object") ? (raw as Record<string, unknown>) : {};
  const sevRaw = String(obj.severity || "").trim();
  const severity = VALID_SEVERITIES.has(sevRaw) ? sevRaw : "経過観察";
  const pickLevel = (v: unknown) => {
    const s = String(v || "").trim();
    return VALID_LEVELS.has(s) ? s : "中";
  };

  const decisionRaw = String(obj.workDecision || "").trim();
  const workDecision = VALID_WORK_DECISIONS.has(decisionRaw)
    ? decisionRaw
    : defaultWorkDecisionFromSeverity(severity);

  const observations = Array.isArray(obj.observations)
    ? obj.observations
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .map((x, idx) => ({
        photoIndex: Math.max(1, Number(x.photoIndex) || idx + 1),
        finding: String(x.finding || "").trim(),
      }))
      .filter((x) => x.finding.length > 0)
    : [];

  const possibleCauses = Array.isArray(obj.possibleCauses)
    ? obj.possibleCauses
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .map((x) => ({
        name: String(x.name || "").trim(),
        likelihood: pickLevel(x.likelihood),
        reason: String(x.reason || "").trim(),
      }))
      .filter((x) => x.name.length > 0 || x.reason.length > 0)
    : [];

  const recommendedActions = Array.isArray(obj.recommendedActions)
    ? obj.recommendedActions
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .map((x) => ({
        priority: pickLevel(x.priority),
        action: String(x.action || "").trim(),
        detail: String(x.detail || "").trim(),
      }))
      .filter((x) => x.action.length > 0 || x.detail.length > 0)
    : [];

  const workInstructions = Array.isArray(obj.workInstructions)
    ? obj.workInstructions
      .slice(0, 6)
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .map((x) => {
        const priority = pickLevel(x.priority);
        const urgencyRaw = String(x.urgency || "").trim();
        const urgency = VALID_URGENCIES.has(urgencyRaw)
          ? urgencyRaw
          : defaultUrgencyFromPriority(priority);
        const workName = String(x.workName || "").trim().slice(0, 60);
        const title = String(x.title || "").trim().slice(0, 80);
        const steps = Array.isArray(x.steps)
          ? x.steps.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 6)
          : [];
        const materials = Array.isArray(x.materials)
          ? x.materials.map((m) => String(m || "").trim()).filter(Boolean).slice(0, 6)
          : [];
        return {
          workName: workName || title,
          title: title || workName,
          priority,
          urgency,
          suggestedDate: sanitizeYmd(x.suggestedDate),
          deadlineDate: sanitizeYmd(x.deadlineDate),
          estimatedHours: String(x.estimatedHours || "").trim().slice(0, 20),
          cropName: String(x.cropName || "").trim().slice(0, 40),
          targetArea: String(x.targetArea || "").trim().slice(0, 80),
          reason: String(x.reason || "").trim().slice(0, 240),
          steps,
          materials,
          caution: String(x.caution || "").trim().slice(0, 200),
        };
      })
      .filter((x) => x.workName.length > 0 || x.title.length > 0)
    : [];

  const checkPoints = Array.isArray(obj.checkPoints)
    ? obj.checkPoints.map((x) => String(x || "").trim()).filter(Boolean)
    : [];

  return {
    title: String(obj.title || "圃場写真AI診断").trim().slice(0, 60),
    summary: String(obj.summary || "").trim(),
    severity,
    workDecision,
    cropGuessed: String(obj.cropGuessed || "").trim(),
    observations,
    possibleCauses,
    recommendedActions,
    workInstructions,
    checkPoints,
    followUpNote: String(obj.followUpNote || "").trim(),
    analyzedAt: formatJstTimestamp(),
    model,
  };
}

async function handleAnalyzeFieldPhotosWithGemini(
  apiKey: string,
  models: string[],
  params: Record<string, unknown>,
) {
  const MAX_PHOTOS = 6;
  const rawImages = Array.isArray(params.images) ? params.images.slice(0, MAX_PHOTOS) : [];
  const validImages = rawImages.filter(
    (img): img is Record<string, unknown> =>
      !!img && typeof img === "object" && typeof (img as Record<string, unknown>).base64Data === "string" && String((img as Record<string, unknown>).base64Data).trim().length > 0,
  );
  if (validImages.length === 0) {
    throw new Error("分析する写真データがありません。");
  }

  const fieldName = String(params.fieldName || "").trim();
  const fieldInfo = (params.fieldInfo && typeof params.fieldInfo === "object")
    ? (params.fieldInfo as Record<string, unknown>)
    : {};
  const analysisType = String(params.analysisType || "general").trim();
  const analysisFocus = ANALYSIS_TYPE_DESCRIPTIONS[analysisType] || ANALYSIS_TYPE_DESCRIPTIONS.general;
  const userQuestion = String(params.userQuestion || "").trim();
  const includeMemo = params.includeMemo !== false;
  const fallbackTodayYmd = formatJstTimestamp().slice(0, 10).replace(/\//g, "-");
  const todayYmd = sanitizeYmd(params.todayYmd) || fallbackTodayYmd;

  const workMasterItems = (Array.isArray(params.workMaster) ? params.workMaster : [])
    .slice(0, 60)
    .map((w) => {
      if (typeof w === "string") return w.trim();
      if (w && typeof w === "object") {
        const rec = w as Record<string, unknown>;
        const name = String(rec.name || "").trim();
        const cat = String(rec.category || rec.dept || "").trim();
        return name ? (cat ? `${name}（${cat}）` : name) : "";
      }
      return "";
    })
    .filter(Boolean);

  const recentWorkLines = (Array.isArray(params.recentWorks) ? params.recentWorks : [])
    .slice(0, 12)
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => {
      const bits: string[] = [];
      if (r.date) bits.push(String(r.date).trim());
      if (r.type) bits.push(`[${String(r.type).trim()}]`);
      if (r.workName) bits.push(`作業:${String(r.workName).trim()}`);
      if (r.crop) bits.push(`作物:${String(r.crop).trim()}`);
      if (r.progress) bits.push(`進捗:${String(r.progress).trim()}`);
      if (r.memo) bits.push(`メモ:${String(r.memo).trim().slice(0, 80)}`);
      if (r.author) bits.push(`(${String(r.author).trim()})`);
      return bits.length ? `- ${bits.join(" ")}` : "";
    })
    .filter(Boolean);

  const fieldLines: string[] = [];
  if (fieldName) fieldLines.push(`- 圃場名: ${fieldName}`);
  if (fieldInfo.crop) fieldLines.push(`- 登録作物: ${String(fieldInfo.crop).trim()}`);
  if (fieldInfo.condition) fieldLines.push(`- 圃場状態: ${String(fieldInfo.condition).trim()}`);
  if (fieldInfo.soilType) fieldLines.push(`- 土壌タイプ: ${String(fieldInfo.soilType).trim()}`);
  if (fieldInfo.area) fieldLines.push(`- 面積: ${String(fieldInfo.area).trim()}`);

  const photoMetaLines = validImages.map((img, idx) => {
    const bits: string[] = [`写真${idx + 1}`];
    if (img.date) bits.push(`撮影日:${String(img.date).trim()}`);
    if (includeMemo && img.title) bits.push(`タイトル:${String(img.title).trim()}`);
    if (includeMemo && Array.isArray(img.tags) && img.tags.length) {
      bits.push(`タグ:${img.tags.map((t) => String(t || "").trim()).filter(Boolean).join(",")}`);
    }
    if (includeMemo && img.memo) bits.push(`メモ:${String(img.memo).trim()}`);
    return `- ${bits.join(" / ")}`;
  });

  const prompt = `あなたは熟練の日本の営農指導員・植物医師兼農場長です。添付された圃場・作物の写真と圃場情報・作業履歴を総合的に分析し、農業現場で実務に役立つ日本語の診断レポートと「作業予定へそのまま登録できる具体的な作業指示」をJSONのみで出力してください。

【本日の日付】
${todayYmd}

【分析の重点】
${analysisFocus}

【圃場情報】
${fieldLines.length ? fieldLines.join("\n") : "- 特記なし"}

【登録済み作業名マスター（workInstructions の workName は原則この一覧から最も適切なものを選ぶ）】
${workMasterItems.length ? workMasterItems.join(" / ") : "- 指定なし（一般的な農業作業名を使用）"}

【この圃場の直近の作業・生育履歴（直近に同じ作業が実施済みの場合は重複指示を避け、追加対応が必要な場合のみ根拠を明記すること）】
${recentWorkLines.length ? recentWorkLines.join("\n") : "- 直近の履歴なし"}

【添付写真のメタ情報（計${validImages.length}枚）】
${photoMetaLines.join("\n")}

${userQuestion ? `【ユーザーからの気になる点・質問】\n${userQuestion}\n` : ""}
【重要な観察・判断・安全ルール】
1. 写真上に手書きの赤丸・矢印・文字などのマーキングがある場合は、その印が付いた部位を最優先で詳しく観察し、添付メモがあれば内容と照合してください。
2. 映像から断定できない病害虫名・栄養欠乏・障害を1つに決めつけず、根拠を示したうえで可能性のある要因を挙げてください。
3. 未確認の登録農薬名・希釈倍率・適用作物を捏造して断定しないでください。農薬散布に言及する場合は「対象作物に登録のある適用薬剤をラベル・農薬登録情報で確認のうえ使用」と明記し、耕種的防除や施肥・潅水・環境改善も含めて実践的に提案してください。
4. 作業判断（workDecision）と作業指示（workInstructions）の作成ルール：
   - 本日の日付（${todayYmd}）を基準に、suggestedDate（実施予定日）と deadlineDate（期限日）を YYYY-MM-DD 形式で具体的に設定する。
   - 作業が必要な場合は workInstructions に 1〜4件の具体的かつ実行可能な作業指示を作成する。作業不要（良好）の場合は空配列 [] または軽い見回り確認 1件のみにする。
   - 各作業指示の workName は、可能な限り上記の「登録済み作業名マスター」から最も合致する作業名（括弧の部署名は除く）を選ぶこと。マスターに該当がなければ短い作業名（例：追肥、病害虫防除、除草、排水対策、見回り確認）を付ける。
   - steps は作業者が迷わず動ける 2〜4 個の簡潔な手順、materials は必要な資材・道具（未確認薬剤名は断定せず「対象作物適用薬剤（ラベル確認）」のように記載）にする。
5. 出力は下記のJSON形式のみ（コードブロックや前置き文章は不要）。

{
  "title": "短い診断タイトル（30文字以内）",
  "summary": "全体の総合所見と作業判断の要約（2〜4文）",
  "severity": "良好 | 経過観察 | 注意 | 要対応",
  "workDecision": "即時対応 | 計画対応 | 経過観察 | 作業不要",
  "cropGuessed": "推定または記録された作物名（不明なら空文字）",
  "observations": [{ "photoIndex": 1, "finding": "写真ごとの観察内容" }],
  "possibleCauses": [{ "name": "原因・要因名", "likelihood": "高 | 中 | 低", "reason": "根拠・説明" }],
  "recommendedActions": [{ "priority": "高 | 中 | 低", "action": "対策タイトル", "detail": "具体的な手順・注意点" }],
  "workInstructions": [
    {
      "workName": "登録済み作業名マスターから選んだ作業名",
      "title": "作業指示の具体的な見出し（例：東側畝の排水溝切り・停滞水排除）",
      "priority": "高 | 中 | 低",
      "urgency": "今日中 | 3日以内 | 1週間以内 | 経過観察後",
      "suggestedDate": "YYYY-MM-DD",
      "deadlineDate": "YYYY-MM-DD",
      "estimatedHours": "例: 1h や 0.5h（不明なら空文字）",
      "cropName": "対象作物名（不明なら空文字）",
      "targetArea": "圃場内の対象箇所（例：東側畝、外周部、全体）",
      "reason": "この作業が必要な理由・根拠（1〜2文）",
      "steps": ["具体的な作業手順1", "具体的な作業手順2"],
      "materials": ["必要資材・道具1"],
      "caution": "作業時の注意点（例：農薬ラベル確認や天候条件など）"
    }
  ],
  "checkPoints": ["現地で確認したいポイント"],
  "followUpNote": "次回撮影・経過観察のポイント"
}`;

  const payloadParts: Array<Record<string, unknown>> = [{ text: prompt }];
  for (const img of validImages) {
    payloadParts.push({
      inlineData: {
        mimeType: String(img.mimeType || "image/jpeg"),
        data: String(img.base64Data),
      },
    });
  }

  const { data: parsed, model: usedModel } = await callGeminiApi(
    apiKey,
    models,
    "analyzeFieldPhotosWithGemini",
    {
      contents: [{ parts: payloadParts }],
      generationConfig: {
        responseMimeType: "application/json",
        maxOutputTokens: 8192,
        temperature: 0.2,
      },
    },
  );

  return sanitizePhotoAnalysisResult(parsed, usedModel);
}

// ---- 在庫管理: バーコードから商品を調べる（Google 検索グラウンディング） ----
const PRODUCT_IMAGE_TTL_MS = 30 * 60 * 1000;
const MAX_PRODUCT_IMAGE_BYTES = 6 * 1024 * 1024;
const PRODUCT_IMAGE_TIMEOUT_MS = 10000;

function parseLooseJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = stripJsonFence(raw);
  const tryParse = (s: string) => {
    try {
      const v = JSON.parse(s);
      return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(cleaned);
  if (direct) return direct;
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  return start >= 0 && end > start ? tryParse(cleaned.slice(start, end + 1)) : null;
}

// 候補画像は検索結果として返した URL だけを取得できるよう署名する（任意 URL の取得を防ぐ）
async function signProductImage(url: string, exp: number): Promise<string> {
  const secret = getEnvOrThrow("SUPABASE_SERVICE_ROLE_KEY");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`product-image:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${url}|${exp}`));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isBlockedImageHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || h === "localhost" || /\.(localhost|local|internal|lan)$/.test(h)) return true;
  if (h.includes(":") || /^\d+$/.test(h)) return true;
  if (/^(0|10|127)\./.test(h) || /^169\.254\./.test(h) || /^192\.168\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  const m100 = h.match(/^100\.(\d+)\./);
  if (m100 && Number(m100[1]) >= 64 && Number(m100[1]) <= 127) return true;
  return false;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function fetchImageSafely(rawUrl: string): Promise<{ bytes: Uint8Array; mimeType: string }> {
  let current = rawUrl;
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(current);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("対応していない画像URLです");
    if (isBlockedImageHost(u.hostname)) throw new Error("この画像URLは取得できません");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PRODUCT_IMAGE_TIMEOUT_MS);
    try {
      const res = await fetch(u.toString(), {
        redirect: "manual",
        signal: ctrl.signal,
        headers: { Accept: "image/*", "User-Agent": "Mozilla/5.0 (compatible; PassionMap/1.0)" },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        await res.body?.cancel();
        if (!loc) throw new Error("画像のリダイレクト先が不明です");
        current = new URL(loc, u).toString();
        continue;
      }
      if (!res.ok) throw new Error(`画像を取得できませんでした (HTTP ${res.status})`);
      const mimeType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!/^image\/(jpeg|jpg|png|webp|gif)$/.test(mimeType)) {
        await res.body?.cancel();
        throw new Error("画像ではないファイルでした");
      }
      if (Number(res.headers.get("content-length") || 0) > MAX_PRODUCT_IMAGE_BYTES) {
        await res.body?.cancel();
        throw new Error("画像が大きすぎます");
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.byteLength > MAX_PRODUCT_IMAGE_BYTES) throw new Error("画像が大きすぎます");
      return { bytes, mimeType: mimeType === "image/jpg" ? "image/jpeg" : mimeType };
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw new Error("画像の取得がタイムアウトしました");
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("画像のリダイレクトが多すぎます");
}

async function handleLookupProductByBarcode(
  apiKey: string,
  models: string[],
  params: Record<string, unknown>,
) {
  const barcode = String(params.barcode || "").replace(/[^0-9A-Za-z-]/g, "").slice(0, 64);
  if (!barcode) throw new Error("バーコードが空です");
  const hint = String(params.hint || "").replace(/[\r\n]+/g, " ").slice(0, 100);
  const categories = (Array.isArray(params.categories) ? params.categories : [])
    .map((c) => String(c || "").replace(/[\r\n]+/g, " ").trim().slice(0, 30))
    .filter(Boolean)
    .slice(0, 20);

  const prompt = `
あなたは日本の農業資材（農薬・肥料・培土・園芸資材・包装資材など）に詳しいアシスタントです。
Google 検索を使って、次のバーコード（JAN / EAN / UPC など）の商品を調べてください。

バーコード: ${barcode}
${hint ? `利用者からの補足: ${hint}\n` : ""}
回答は次の形式の JSON オブジェクトだけを出力してください（説明文・コードブロックは不要）。
{
  "found": true または false,
  "name": "商品名（例: ダコニール1000。メーカー名は含めない）",
  "maker": "メーカー名（不明なら空文字）",
  "size": "1個あたりの容量の数値（例: 500。不明なら空文字）",
  "volUnit": "容量の単位（例: ml, L, g, kg。不明なら空文字）",
  "category": "${categories.length ? `次の候補から最も近いもの: ${categories.join(" / ")}（どれにも当たらなければ空文字）` : "農薬・肥料・資材など商品の種類"}",
  "note": "農薬登録番号・有効成分・成分保証値など確認できた補足（80文字以内。なければ空文字）",
  "confidence": 0〜1 の数値（検索結果でバーコードと商品の対応を確認できた場合だけ 0.7 以上）
}
バーコードと商品の対応が確認できない場合は found を false にし、推測で商品名を作らないでください。
`;

  const basePayload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 2048 },
  };
  const { json, imageSearch, model: usedModel } = await callGeminiWithGoogleSearch(
    apiKey,
    models,
    "lookupProductByBarcode",
    basePayload,
  );

  const cand = json?.candidates?.[0] || {};
  const parts: Array<{ text?: string; thought?: boolean }> = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
  const text = parts.filter((p) => p?.text && !p.thought).map((p) => String(p.text)).join("\n");
  const parsed = parseLooseJsonObject(text) || {};

  const gm = cand.groundingMetadata || {};
  const chunks: Array<Record<string, any>> = Array.isArray(gm.groundingChunks) ? gm.groundingChunks : [];
  const sources: Array<{ uri: string; title: string }> = [];
  const images: Array<{ url: string; sourceUri: string; title: string; domain: string; exp: number; sig: string }> = [];
  const exp = Date.now() + PRODUCT_IMAGE_TTL_MS;
  for (const c of chunks) {
    if (c?.web?.uri && sources.length < 5) {
      sources.push({ uri: String(c.web.uri), title: String(c.web.title || "").slice(0, 120) });
    }
    const im = c?.image;
    const imageUri = String(im?.imageUri || "");
    if (/^https?:\/\//i.test(imageUri) && images.length < 6 && !images.some((x) => x.url === imageUri)) {
      images.push({
        url: imageUri,
        sourceUri: String(im?.sourceUri || ""),
        title: String(im?.title || "").slice(0, 120),
        domain: String(im?.domain || "").slice(0, 80),
        exp,
        sig: await signProductImage(imageUri, exp),
      });
    }
  }

  const name = String(parsed.name || "").replace(/[\r\n]+/g, " ").trim().slice(0, 120);
  const found = parsed.found !== false && !!name;
  const category = String(parsed.category || "").trim();
  return {
    barcode,
    found,
    name: found ? name : "",
    maker: found ? String(parsed.maker || "").trim().slice(0, 60) : "",
    size: found ? String(parsed.size ?? "").trim().slice(0, 20) : "",
    volUnit: found ? String(parsed.volUnit || "").trim().slice(0, 20) : "",
    category: found && (!categories.length || categories.includes(category)) ? category : "",
    note: found ? String(parsed.note || "").replace(/[\r\n]+/g, " ").trim().slice(0, 120) : "",
    confidence: Math.max(0, Math.min(1, Number(parsed.confidence) || 0)),
    sources,
    images,
    searchQueries: (Array.isArray(gm.webSearchQueries) ? gm.webSearchQueries : []).map(String).slice(0, 3),
    imageSearch,
    model: usedModel,
  };
}

async function searchGroundedImages(
  apiKey: string,
  models: string[],
  actionLabel: string,
  prompt: string,
  limit: number,
) {
  const basePayload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 512 },
  };
  const { json, imageSearch, model: usedModel } = await callGeminiWithGoogleSearch(
    apiKey,
    models,
    actionLabel,
    basePayload,
  );
  const cand = json?.candidates?.[0] || {};
  const gm = cand.groundingMetadata || {};
  const chunks: Array<Record<string, any>> = Array.isArray(gm.groundingChunks) ? gm.groundingChunks : [];
  const images: Array<{ url: string; sourceUri: string; title: string; domain: string; exp: number; sig: string }> = [];
  const exp = Date.now() + PRODUCT_IMAGE_TTL_MS;
  for (const c of chunks) {
    const im = c?.image;
    const imageUri = String(im?.imageUri || "");
    if (!/^https?:\/\//i.test(imageUri) || images.length >= limit || images.some((x) => x.url === imageUri)) continue;
    images.push({
      url: imageUri,
      sourceUri: String(im?.sourceUri || ""),
      title: String(im?.title || "").slice(0, 120),
      domain: String(im?.domain || "").slice(0, 80),
      exp,
      sig: await signProductImage(imageUri, exp),
    });
  }
  return { images, imageSearch, model: usedModel };
}

function decodeHtmlEntities(str: string): string {
  return String(str || "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function safeHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

interface RawWebImageCandidate {
  url: string;
  thumbUrl: string;
  sourceUri: string;
  title: string;
  domain: string;
}

async function searchBingWebImages(query: string, limit: number): Promise<RawWebImageCandidate[]> {
  const endpoint =
    `https://www.bing.com/images/async?q=${encodeURIComponent(query)}&first=0&count=${Math.min(Math.max(limit * 2, 16), 35)}&mmasync=1&mkt=ja-JP&setlang=ja-JP`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await fetch(endpoint, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
      },
    });
    if (!res.ok) return [];
    const html = await res.text();
    const results: RawWebImageCandidate[] = [];
    const seen = new Set<string>();
    const attrRegex = /\bm="(\{[^"]*?murl[^"]*?\})"/g;
    let match: RegExpExecArray | null;
    while ((match = attrRegex.exec(html)) !== null && results.length < limit) {
      try {
        const decoded = decodeHtmlEntities(match[1]);
        const meta = JSON.parse(decoded) as Record<string, unknown>;
        const murl = String(meta.murl || "").trim();
        const turl = String(meta.turl || "").trim();
        const purl = String(meta.purl || "").trim();
        const title = String(meta.t || meta.desc || "").trim();
        if (!/^https?:\/\//i.test(murl) || seen.has(murl)) continue;
        const host = safeHostname(murl);
        if (!host || isBlockedImageHost(host)) continue;
        seen.add(murl);
        results.push({
          url: murl,
          thumbUrl: /^https?:\/\//i.test(turl) ? turl : murl,
          sourceUri: /^https?:\/\//i.test(purl) ? purl : "",
          title: title.slice(0, 120),
          domain: (safeHostname(purl) || host).slice(0, 80),
        });
      } catch {
        // ignore malformed item
      }
    }
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function searchDuckDuckGoWebImages(query: string, limit: number): Promise<RawWebImageCandidate[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  const headers = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
  };
  try {
    const tokenRes = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`, {
      signal: ctrl.signal,
      headers,
    });
    if (!tokenRes.ok) return [];
    const html = await tokenRes.text();
    const vqdMatch = html.match(/vqd=["']?([0-9a-zA-Z_-]+)["']?/);
    if (!vqdMatch || !vqdMatch[1]) return [];
    const vqd = vqdMatch[1];

    const apiUrl = `https://duckduckgo.com/i.js?l=jp-jp&o=json&q=${encodeURIComponent(query)}&vqd=${encodeURIComponent(vqd)}&f=,,,&p=1`;
    const apiRes = await fetch(apiUrl, {
      signal: ctrl.signal,
      headers: { ...headers, "Accept": "application/json", "Referer": "https://duckduckgo.com/" },
    });
    if (!apiRes.ok) return [];
    const json = await apiRes.json().catch(() => null) as { results?: Array<Record<string, unknown>> } | null;
    const rawList = Array.isArray(json?.results) ? json.results : [];
    const results: RawWebImageCandidate[] = [];
    const seen = new Set<string>();
    for (const item of rawList) {
      if (results.length >= limit) break;
      const imgUrl = String(item?.image || "").trim();
      const thumbUrl = String(item?.thumbnail || "").trim();
      const sourceUri = String(item?.url || "").trim();
      const title = String(item?.title || "").trim();
      if (!/^https?:\/\//i.test(imgUrl) || seen.has(imgUrl)) continue;
      const host = safeHostname(imgUrl);
      if (!host || isBlockedImageHost(host)) continue;
      seen.add(imgUrl);
      results.push({
        url: imgUrl,
        thumbUrl: /^https?:\/\//i.test(thumbUrl) ? thumbUrl : imgUrl,
        sourceUri: /^https?:\/\//i.test(sourceUri) ? sourceUri : "",
        title: title.slice(0, 120),
        domain: (safeHostname(sourceUri) || host).slice(0, 80),
      });
    }
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function handleSearchEquipmentImages(params: Record<string, unknown>) {
  const query = String(params.query || "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  if (query.length < 2) throw new Error("型式または機種名を2文字以上入力してください");
  const limit = 16;

  let provider = "bing";
  let rawImages = await searchBingWebImages(query, limit);
  if (!rawImages.length) {
    provider = "duckduckgo";
    rawImages = await searchDuckDuckGoWebImages(query, limit);
  }

  const exp = Date.now() + PRODUCT_IMAGE_TTL_MS;
  const images = await Promise.all(
    rawImages.map(async (im) => ({
      url: im.url,
      thumbUrl: im.thumbUrl,
      sourceUri: im.sourceUri,
      title: im.title,
      domain: im.domain,
      exp,
      sig: await signProductImage(im.url, exp),
      thumbSig: im.thumbUrl && im.thumbUrl !== im.url ? await signProductImage(im.thumbUrl, exp) : "",
    })),
  );

  return { query, images, imageSearch: true, provider };
}

async function handleFetchProductImage(params: Record<string, unknown>) {
  const url = String(params.url || "");
  const exp = Number(params.exp || 0);
  const sig = String(params.sig || "");
  if (!url || !exp || !sig) throw new Error("候補画像の指定が不正です");
  if (Date.now() > exp) throw new Error("候補画像の有効期限が切れました。もう一度検索してください。");
  if (!timingSafeEqualStr(await signProductImage(url, exp), sig)) throw new Error("候補画像の署名が一致しません");
  const { bytes, mimeType } = await fetchImageSafely(url);
  return { dataUrl: `data:${mimeType};base64,${bytesToBase64(bytes)}`, mimeType, size: bytes.byteLength };
}

const TRANSLATE_TARGET_LANG_LABELS: Record<string, string> = {
  en: "English",
  vi: "Vietnamese (Tiếng Việt)",
  id: "Indonesian (Bahasa Indonesia)",
  zh: "Simplified Chinese (简体中文)",
  ne: "Nepali (नेपाली)",
  my: "Burmese / Myanmar (မြန်မာဘာသာ)",
  tl: "Tagalog / Filipino",
};

async function sha256HexShort(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest).slice(0, 16))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function handleTranslateBatch(
  apiKey: string,
  models: string[],
  params: Record<string, unknown>,
  auth: {
    userId: string;
    orgIds: string[];
    memberships: Array<{ id: string; org_id: string; role: string }>;
    isDeveloper: boolean;
    supabaseAdmin: ReturnType<typeof createClient>;
  },
) {
  const targetLang = String(params.targetLang || "").trim().toLowerCase();
  const targetLangLabel = TRANSLATE_TARGET_LANG_LABELS[targetLang];
  if (!targetLangLabel) {
    throw new Error(`未対応の翻訳先言語です: ${targetLang}`);
  }

  const requestedOrgId = String(params.orgId || "").trim();
  const resolvedMembership = await resolveTargetOrgMembership(
    auth.supabaseAdmin,
    auth.memberships,
    requestedOrgId || undefined,
  );
  const orgId = resolvedMembership?.org_id || (!requestedOrgId ? (auth.orgIds[0] || "") : "");
  if (!orgId) {
    throw new Error("翻訳対象の組織を解決できませんでした");
  }

  const rawTexts = Array.isArray(params.texts) ? params.texts : [];
  const uniqueTexts: string[] = [];
  const seen = new Set<string>();
  let totalChars = 0;

  for (const item of rawTexts) {
    const cleaned = String(item ?? "").trim();
    if (!cleaned || seen.has(cleaned)) continue;
    const clipped = cleaned.slice(0, 1200);
    if (uniqueTexts.length >= 50 || totalChars + clipped.length > 12000) break;
    seen.add(clipped);
    uniqueTexts.push(clipped);
    totalChars += clipped.length;
  }

  if (!uniqueTexts.length) {
    return {
      targetLang,
      translations: {} as Record<string, string>,
      cacheHits: 0,
      translatedCount: 0,
      model: "",
    };
  }

  const hashedItems = await Promise.all(
    uniqueTexts.map(async (text) => ({
      text,
      hash: await sha256HexShort(text),
    })),
  );

  const translations: Record<string, string> = {};
  let cacheHits = 0;
  let supabaseAdmin: ReturnType<typeof createClient> | null = null;

  try {
    const supabaseUrl = getEnvOrThrow("SUPABASE_URL");
    const serviceRoleKey = getEnvOrThrow("SUPABASE_SERVICE_ROLE_KEY");
    supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const hashes = hashedItems.map((x) => x.hash);
    const { data: cachedRows, error: cacheErr } = await supabaseAdmin
      .from("translation_cache")
      .select("source_hash, translated_text")
      .eq("org_id", orgId)
      .eq("target_lang", targetLang)
      .in("source_hash", hashes);

    if (!cacheErr && Array.isArray(cachedRows)) {
      const byHash = new Map<string, string>();
      for (const row of cachedRows) {
        const h = String((row as Record<string, unknown>).source_hash || "");
        const t = String((row as Record<string, unknown>).translated_text || "");
        if (h && t) byHash.set(h, t);
      }
      for (const item of hashedItems) {
        const hit = byHash.get(item.hash);
        if (hit) {
          translations[item.text] = hit;
          cacheHits += 1;
        }
      }
    } else if (cacheErr) {
      console.warn("[gemini-proxy translateBatch cache read fallback]", cacheErr.message);
    }
  } catch (err) {
    console.warn("[gemini-proxy translateBatch cache init fallback]", err);
  }

  const misses = hashedItems.filter((item) => !translations[item.text]);
  let usedModel = "";
  let translatedCount = 0;

  if (misses.length > 0) {
    const inputList = misses.map((m, idx) => ({ i: idx, t: m.text }));
    const prompt = [
      `You are translating UI text, announcements, field memos, work instructions, and farming manuals from Japanese into ${targetLangLabel} for the Japanese agricultural operations web app "情熱MAP" (Passion MAP).`,
      "",
      "Rules:",
      "- Use natural, practical terminology for farm workers in the target language (e.g. 圃場=field/plot, 畝=ridge/bed, 定植=transplanting, 播種=seeding/sowing, 収穫=harvesting, 防除=pest/disease control, 灌水=irrigation, 追肥=top dressing, 鶏糞=poultry manure, 出勤/退勤/休憩=clock in/clock out/break, 農薬=pesticide, 資材=materials/supplies, 出荷=shipping).",
      "- Keep numbers, dates, units (a, m², L, kg, ℃, %, v2.85), emojis, URLs, and punctuation intact.",
      "- Keep short UI labels and buttons concise so they fit mobile screens.",
      "- Proper nouns like person names or field codes (e.g., A-1, 第2ハウス) should be preserved or transliterated naturally.",
      `- Return STRICT JSON only in the format: {"translations": {"0": "...", "1": "..."}} covering every index 0..${misses.length - 1}.`,
      "",
      "Items:",
      JSON.stringify(inputList),
    ].join("\n");

    const payload = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "minimal" },
      },
    };

    const { data, model } = await callGeminiApi(apiKey, models, "translateBatch", payload);
    usedModel = model;

    const rawMap = (data && typeof data === "object" && "translations" in (data as Record<string, unknown>))
      ? ((data as Record<string, unknown>).translations as Record<string, unknown>)
      : (data as Record<string, unknown>);

    const rowsToUpsert: Array<Record<string, unknown>> = [];
    for (let idx = 0; idx < misses.length; idx++) {
      const miss = misses[idx];
      const val = rawMap ? rawMap[String(idx)] : undefined;
      const translated = typeof val === "string" ? val.trim() : "";
      if (!translated) continue;
      translations[miss.text] = translated;
      translatedCount += 1;
      rowsToUpsert.push({
        org_id: orgId,
        target_lang: targetLang,
        source_hash: miss.hash,
        source_text: miss.text,
        translated_text: translated,
        model: usedModel,
      });
    }

    if (supabaseAdmin && rowsToUpsert.length > 0) {
      try {
        const { error: upsertErr } = await supabaseAdmin
          .from("translation_cache")
          .upsert(rowsToUpsert, { onConflict: "org_id,target_lang,source_hash" });
        if (upsertErr) {
          console.warn("[gemini-proxy translateBatch cache write fallback]", upsertErr.message);
        }
      } catch (err) {
        console.warn("[gemini-proxy translateBatch cache write error]", err);
      }
    }
  }

  return {
    targetLang,
    translations,
    cacheHits,
    translatedCount,
    model: usedModel,
  };
}

// ---- Gemini Decisions API（gemini-decision-2）: 農作物・品質自動判定 ----
const DEFAULT_DECISION_MODELS = [
  "gemini-decision-2",
  "gemini-decision-1",
] as const;

const DECISION_ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/gif",
]);

const DECISION_ALLOWED_RESOLUTIONS = new Set([
  "low",
  "medium",
  "high",
  "ultra_high",
]);

const DEFAULT_CROP_CANDIDATES = [
  "トマト",
  "ミニトマト",
  "キュウリ",
  "ナス",
  "ピーマン",
  "パプリカ",
  "キャベツ",
  "ブロッコリー",
  "レタス",
  "ハクサイ",
  "ホウレンソウ",
  "コマツナ",
  "ネギ",
  "タマネギ",
  "ダイコン",
  "ニンジン",
  "ジャガイモ",
  "サツマイモ",
  "カボチャ",
  "トウモロコシ",
  "エダマメ",
  "イチゴ",
  "メロン",
  "スイカ",
  "ブドウ",
  "リンゴ",
  "ミカン",
  "モモ",
  "ナシ",
  "カキ",
  "アスパラガス",
  "ズッキーニ",
  "オクラ",
  "ニンニク",
  "ショウガ",
  "ゴボウ",
  "レンコン",
  "サトイモ",
] as const;

const DECISION_OTHER_CROP_KEY = "その他・判別不能";
const DECISION_OTHER_CROP_DESC = "上記一覧に該当しない作物、または作物が写っていない・判別できない写真";

function resolveDecisionModels(): string[] {
  const custom = Deno.env.get("GEMINI_DECISION_MODEL")?.trim();
  if (custom) {
    return Array.from(new Set([custom, ...DEFAULT_DECISION_MODELS]));
  }
  return [...DEFAULT_DECISION_MODELS];
}

function sanitizeOptionId(raw: unknown): string {
  return String(raw || "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

function roundTo(val: number, digits: number): number {
  const factor = Math.pow(10, digits);
  return Math.round(val * factor) / factor;
}

function adaptDecisionPayloadForModel(
  model: string,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const input = Array.isArray(payload.input) ? payload.input : null;
  if (!input || model !== "gemini-decision-1") {
    return { ...payload, model };
  }
  // ultra_high is supported on gemini-decision-2 (images only)
  const adaptedInput = input.map((block) => {
    if (
      block &&
      typeof block === "object" &&
      (block as Record<string, unknown>).type === "image" &&
      (block as Record<string, unknown>).resolution === "ultra_high"
    ) {
      return { ...(block as Record<string, unknown>), resolution: "high" };
    }
    return block;
  });
  return { ...payload, model, input: adaptedInput };
}

function isDecisionFallbackError(status: number, bodyText: string): boolean {
  if (status === 401) return false;
  if (status === 403 && /API_KEY_INVALID|API key not valid/i.test(bodyText)) return false;
  return true;
}

async function callDecisionWithFallback<T>(
  primaryModel: string,
  fallbackModel: string,
  callFn: (model: string) => Promise<T>,
  onFallback?: (failedModel: string, nextModel: string, reason: string) => void,
): Promise<{ result: T; model: string; fallbackFrom: string; fallbackReason: string }> {
  try {
    const result = await callFn(primaryModel);
    return { result, model: primaryModel, fallbackFrom: "", fallbackReason: "" };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const canFallback = fallbackModel && fallbackModel !== primaryModel && shouldFallbackToNextModel(err);
    if (!canFallback) {
      throw err;
    }
    console.warn(
      `[gemini-proxy decision fallback] failedModel=${primaryModel} nextModel=${fallbackModel} reason=${reason}`,
    );
    if (onFallback) {
      onFallback(primaryModel, fallbackModel, reason);
    }
    try {
      const result = await callFn(fallbackModel);
      console.info(
        `[gemini-proxy decision fallback succeeded] from=${primaryModel} to=${fallbackModel}`,
      );
      return {
        result,
        model: fallbackModel,
        fallbackFrom: primaryModel,
        fallbackReason: reason.slice(0, 300),
      };
    } catch (fbErr) {
      const fbReason = fbErr instanceof Error ? fbErr.message : String(fbErr);
      throw new Error(
        `Gemini Decisionモデルの呼び出しに失敗しました (${primaryModel}: ${reason} / ${fallbackModel}: ${fbReason})`,
      );
    }
  }
}

async function fetchGeminiDecision(
  apiKey: string,
  model: string,
  payload: Record<string, unknown>,
): Promise<Record<string, any>> {
  const url = "https://generativelanguage.googleapis.com/v1beta/decisions";
  const bodyObj = adaptDecisionPayloadForModel(model, payload);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GEMINI_REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(bodyObj),
      signal: ctrl.signal,
    });
  } catch (err) {
    const isAbort = (err instanceof DOMException && err.name === "AbortError") ||
      (err instanceof Error && err.name === "AbortError");
    if (isAbort) {
      throw createGeminiError(`Gemini Decision API Timeout (${model})`, {
        status: 504,
        retryable: true,
        model,
      });
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw createGeminiError(`Gemini Decision API Network Error (${model}): ${msg}`, {
      retryable: true,
      model,
    });
  } finally {
    clearTimeout(timer);
  }

  const bodyText = await res.text();
  if (!res.ok) {
    throw createGeminiError(
      `Gemini Decision API Error (${model}): ${res.status} - ${bodyText.slice(0, 500)}`,
      {
        status: res.status,
        retryable: isDecisionFallbackError(res.status, bodyText),
        model,
      },
    );
  }

  let parsed: Record<string, any>;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    throw createGeminiError(`Gemini Decision API Invalid JSON (${model})`, {
      status: res.status,
      retryable: true,
      model,
    });
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    !parsed.answers ||
    typeof parsed.answers !== "object" ||
    Object.keys(parsed.answers).length === 0
  ) {
    throw createGeminiError(`Gemini Decision API Empty Answers (${model})`, {
      status: res.status,
      retryable: true,
      model,
    });
  }

  return parsed;
}

function clampUnitInterval(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

function sanitizeNoulAnswer(raw: unknown) {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  // gemini-decision-2 spans full [0, 1]; do NOT clamp to [0.01, 0.99]
  const noul = roundTo(clampUnitInterval(obj.noul, 0.5), 4);
  const rawConf = obj.confidence != null
    ? clampUnitInterval(obj.confidence, Math.max(noul, 1 - noul))
    : Math.max(noul, 1 - noul);
  return {
    type: "noul" as const,
    noul,
    yes: noul >= 0.5,
    confidence: roundTo(rawConf, 4),
  };
}

function sanitizeChoiceAnswer(raw: unknown) {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const probsRaw = obj.probabilities && typeof obj.probabilities === "object"
    ? (obj.probabilities as Record<string, unknown>)
    : {};
  const probabilities: Record<string, number> = {};
  const entries: Array<{ option: string; probability: number }> = [];
  for (const [k, v] of Object.entries(probsRaw)) {
    const p = roundTo(clampUnitInterval(v, 0), 4);
    probabilities[k] = p;
    entries.push({ option: k, probability: p });
  }
  entries.sort((a, b) => b.probability - a.probability);
  const choice = String(obj.choice || (entries[0] ? entries[0].option : "")).trim();
  const rawConf = obj.confidence != null
    ? clampUnitInterval(obj.confidence, entries[0]?.probability ?? 0)
    : (probabilities[choice] ?? entries[0]?.probability ?? 0);
  return {
    type: "choice" as const,
    choice,
    confidence: roundTo(rawConf, 4),
    probabilities,
    topChoices: entries.slice(0, 5),
  };
}

function sanitizeScoreAnswer(raw: unknown) {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawScore = Number.isFinite(Number(obj.score)) ? Number(obj.score) : 2;
  const probsRaw = obj.probabilities && typeof obj.probabilities === "object"
    ? (obj.probabilities as Record<string, unknown>)
    : {};
  const legendRaw = obj.legend && typeof obj.legend === "object"
    ? (obj.legend as Record<string, unknown>)
    : {};

  const probabilities1to5: Record<string, number> = {};
  const legend1to5: Record<string, string> = {};
  let bestIdx0 = 0;
  let topLevelProbability = -1;

  for (const [k, v] of Object.entries(probsRaw)) {
    const idx = Number(k);
    const p = roundTo(clampUnitInterval(v, 0), 4);
    if (Number.isInteger(idx) && idx >= 0 && idx <= 4) {
      probabilities1to5[String(idx + 1)] = p;
      if (p > topLevelProbability) {
        topLevelProbability = p;
        bestIdx0 = idx;
      }
    }
  }
  for (const [k, v] of Object.entries(legendRaw)) {
    const idx = Number(k);
    if (Number.isInteger(idx) && idx >= 0 && idx <= 4) {
      legend1to5[String(idx + 1)] = String(v || "").trim();
    }
  }
  if (topLevelProbability < 0) topLevelProbability = 0;

  const clampedRaw = Math.max(0, Math.min(4, rawScore));
  const rawConf = obj.confidence != null
    ? clampUnitInterval(obj.confidence, topLevelProbability)
    : topLevelProbability;

  return {
    type: "score" as const,
    rawScore: roundTo(clampedRaw, 4),
    score1to5: roundTo(clampedRaw + 1, 2),
    bestLevel1to5: bestIdx0 + 1,
    topLevelProbability: roundTo(topLevelProbability, 4),
    confidence: roundTo(rawConf, 4),
    probabilities1to5,
    legend1to5,
  };
}

function sanitizeCropDecisionResult(
  raw: Record<string, any>,
  usedModel: string,
  fallbackMeta: { fallbackFrom?: string; fallbackReason?: string } = {},
) {
  const ans = raw?.answers && typeof raw.answers === "object"
    ? (raw.answers as Record<string, unknown>)
    : {};

  const has_pest_or_disease = sanitizeNoulAnswer(ans.has_pest_or_disease);
  const is_harvest_ready = sanitizeNoulAnswer(ans.is_harvest_ready);
  const is_packaging_ok = sanitizeNoulAnswer(ans.is_packaging_ok);
  const is_packaged = sanitizeNoulAnswer(ans.is_packaged);
  const grade = sanitizeChoiceAnswer(ans.grade);
  const crop_type = sanitizeChoiceAnswer(ans.crop_type);
  const growth_score = sanitizeScoreAnswer(ans.growth_score);

  const primaryConfidences = [
    has_pest_or_disease.confidence,
    is_harvest_ready.confidence,
    is_packaging_ok.confidence,
    grade.confidence,
    crop_type.confidence,
    growth_score.confidence,
  ];
  const overallConfidence = roundTo(
    primaryConfidences.reduce((sum, v) => sum + v, 0) / primaryConfidences.length,
    4,
  );

  const nowIso = new Date().toISOString();
  const judgedDate = formatJstTimestamp().slice(0, 10).replace(/\//g, "-");

  return {
    answers: {
      has_pest_or_disease,
      is_harvest_ready,
      is_packaging_ok,
      is_packaged,
      grade,
      crop_type,
      growth_score,
    },
    overallConfidence,
    model: usedModel,
    fallbackFrom: String(fallbackMeta.fallbackFrom || ""),
    fallbackReason: String(fallbackMeta.fallbackReason || ""),
    judgedAt: nowIso,
    judgedDate,
    usage: raw?.usage && typeof raw.usage === "object" ? raw.usage : {},
  };
}

async function handleEvaluateCropDecision(
  apiKey: string,
  params: Record<string, unknown>,
) {
  let base64Data = String(params.base64Data || "").trim();
  let mimeType = String(params.mimeType || "").trim().toLowerCase();

  const dataUrlMatch = base64Data.match(/^data:([^;]+);base64,([\s\S]+)$/i);
  if (dataUrlMatch) {
    if (!mimeType) mimeType = dataUrlMatch[1].trim().toLowerCase();
    base64Data = dataUrlMatch[2];
  }
  base64Data = base64Data.replace(/\s+/g, "");
  if (!base64Data) {
    throw createGeminiError("判定する写真データが空です。", { retryable: false });
  }
  if (base64Data.length > 10_000_000) {
    throw createGeminiError("画像サイズが大きすぎます（約7.5MB以下にしてください）。", { retryable: false });
  }
  if (mimeType === "image/jpg") mimeType = "image/jpeg";
  if (!DECISION_ALLOWED_IMAGE_MIMES.has(mimeType)) {
    mimeType = "image/jpeg";
  }

  const reqRes = String(params.resolution || "high").trim().toLowerCase();
  const resolution = DECISION_ALLOWED_RESOLUTIONS.has(reqRes) ? reqRes : "high";

  // 農園登録作物 + 標準作物候補をマージ（重複排除・最大80品目）
  const cropCriteria: Record<string, string> = {};
  const addedCount = () => Object.keys(cropCriteria).length;
  const userCandidates = Array.isArray(params.cropCandidates) ? params.cropCandidates : [];
  for (const raw of [...userCandidates, ...DEFAULT_CROP_CANDIDATES]) {
    if (addedCount() >= 80) break;
    const cleaned = sanitizeOptionId(raw);
    if (!cleaned || cleaned === DECISION_OTHER_CROP_KEY) continue;
    if (!(cleaned in cropCriteria)) {
      cropCriteria[cleaned] = "";
    }
  }
  cropCriteria[DECISION_OTHER_CROP_KEY] = DECISION_OTHER_CROP_DESC;

  const fieldName = String(params.fieldName || "").replace(/[\r\n]+/g, " ").trim().slice(0, 80);
  const memo = String(params.memo || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200);
  const contextLines = [
    "日本の農業現場・出荷選果場で撮影された作物または農産物の写真です。視覚的特徴のみに基づいて各項目を客観的に判定してください。",
  ];
  if (fieldName) contextLines.push(`撮影圃場: ${fieldName}`);
  if (memo) contextLines.push(`撮影メモ: ${memo}`);

  const payload = {
    input: [
      { type: "text", text: contextLines.join("\n") + "\n" },
      {
        type: "image",
        data: base64Data,
        mime_type: mimeType,
        resolution,
      },
    ],
    questions: {
      has_pest_or_disease: {
        type: "noul",
        instructions: "この写真の作物・果実・葉に、虫食い、害虫の付着、病斑、カビ、腐敗などの明確な病害虫被害が見られますか？",
        criteria: {
          true_description: "食害痕、穴あき、害虫、黒点・白粉・モザイク・変色などの病斑、カビや腐敗が確認できる。",
          false_description: "明確な虫食い・病斑・カビは見られず、外観は健全である（または泥汚れ・自然な擦れ・撮影影のみ）。",
        },
      },
      is_harvest_ready: {
        type: "noul",
        instructions: "この写真の作物は、色づき・大きさ・形状・張りなどの外観から収穫適期に達していますか？",
        criteria: {
          true_description: "品種に応じた十分な着色・肥大・充実が見られ、収穫・出荷して問題ない状態である。",
          false_description: "未熟（着色不足・小ぶり・生育途中）、過熟・劣化、または生育初期の段階である。",
        },
      },
      is_packaging_ok: {
        type: "noul",
        instructions: "この写真に写っている出荷用の梱包・袋詰め・箱詰め状態に不備（破れ、漏れ、潰れ、ズレ、封の甘さ、汚れ等）はありませんか？梱包されていない場合は、荷姿上の不備がなければはいとみなさず、保護・整列の状態も含めて慎重に判定してください。",
        criteria: {
          true_description: "袋・箱・トレイ・テープ・ラベルが破損なく清潔で、内容物が適切に収まり不備がない。",
          false_description: "破れ・潰れ・水漏れ・汚れ・封の開き・配置の乱れなどの不備がある、または未梱包のまま裸で置かれている。",
        },
      },
      is_packaged: {
        type: "noul",
        instructions: "この写真の作物は、袋・箱・パック・トレイ・ダンボールなどの梱包資材に収められていますか？",
        criteria: {
          true_description: "袋詰め、パック詰め、トレイ、箱、ダンボール、コンテナ等の梱包・包装資材に入った状態である。",
          false_description: "圃場の株に付いたまま、または梱包資材に入っていない裸の状態で写っている。",
        },
      },
      grade: {
        type: "choice",
        instructions: "この写真の農産物の外観品質（着色、形状の整い、傷・病害虫の有無、大きさの揃い）から、日本の青果物等級に当てはめるならどれが最も適切ですか？",
        criteria: {
          "秀": "最高等級。色づき・形状・ツヤが非常に整い、傷・汚れ・病害虫被害がほとんど見られない極上品。",
          "優": "上級品。外観・着色・形状ともに良好で、ごく軽微な擦れやわずかな形状のばらつきはあるが市場価値が高い。",
          "良": "標準品。食味・品質に問題はないが、やや色むら・軽微な傷・形の不揃いなどが見られる一般出荷品。",
          "規格外": "明確な虫食い・病斑・割れ・腐敗・強い変形・著しい着色不良などがあり、通常等級の出荷に適さない状態。",
        },
      },
      crop_type: {
        type: "choice",
        instructions: "この写真に主に写っている農作物（野菜・果物）はどれですか？",
        criteria: cropCriteria,
      },
      growth_score: {
        type: "score",
        instructions: "この写真の作物の色づき・ツヤ・張り・生育状態を1〜5の5段階で評価してください。",
        criteria: [
          "1（非常に悪い）: 枯れ・腐敗・深刻な病害虫被害・著しい生育不良がある。",
          "2（やや悪い）: 色づきや肥大が不十分、萎れ・変色・目立つ傷やばらつきがある。",
          "3（普通）: 標準的な生育状態だが、着色・張り・形状の揃いにもう一息の余地がある。",
          "4（良好）: 色づき・ツヤ・張りが良く、健全で品質の高い生育状態。",
          "5（非常に良好）: 発色・形状・ツヤ・張りすべてが最高水準で、理想的かつ均一な状態。",
        ],
      },
    },
  };

  const decisionModels = resolveDecisionModels();
  const primaryModel = decisionModels[0] || "gemini-decision-2";
  const fallbackModel = decisionModels.find((m) => m !== primaryModel) || "gemini-decision-1";
  const { result, model: usedModel, fallbackFrom, fallbackReason } = await callDecisionWithFallback(
    primaryModel,
    fallbackModel,
    (m) => fetchGeminiDecision(apiKey, m, payload),
  );
  return sanitizeCropDecisionResult(result, usedModel, { fallbackFrom, fallbackReason });
}

const CROP_ICON_DECISION_OPTIONS: Array<{ id: string; icon: string; desc: string }> = [
  { id: "seedling", icon: "🌱", desc: "汎用・苗・分類しにくい作物" },
  { id: "leafy", icon: "🥬", desc: "キャベツ・レタス・白菜・ほうれん草などの葉物野菜向け" },
  { id: "broccoli", icon: "🥦", desc: "ブロッコリー・カリフラワー向け" },
  { id: "cucumber", icon: "🥒", desc: "きゅうり・かぼちゃ・ズッキーニ・ゴーヤなどのウリ科向け" },
  { id: "tomato", icon: "🍅", desc: "トマト・ミニトマト向け" },
  { id: "pepper", icon: "🌶️", desc: "ピーマン・パプリカ・ししとう・唐辛子向け" },
  { id: "carrot", icon: "🥕", desc: "にんじん向け" },
  { id: "onion", icon: "🧅", desc: "玉ねぎ・ねぎ向け" },
  { id: "garlic", icon: "🧄", desc: "にんにく向け" },
  { id: "potato", icon: "🥔", desc: "じゃがいも・さつまいも・大根・かぶ・ごぼう・れんこんなどの根菜・芋向け" },
  { id: "eggplant", icon: "🍆", desc: "なす向け" },
  { id: "corn", icon: "🌽", desc: "とうもろこし向け" },
  { id: "bean", icon: "🫘", desc: "大豆・枝豆・いんげんなど豆類向け" },
  { id: "pea", icon: "🫛", desc: "えんどう・オクラなどさやもの向け" },
  { id: "mushroom", icon: "🍄", desc: "きのこ・しいたけ向け" },
  { id: "strawberry", icon: "🍓", desc: "いちご・さくらんぼ向け" },
  { id: "grape", icon: "🍇", desc: "ぶどう向け" },
  { id: "watermelon", icon: "🍉", desc: "すいか向け" },
  { id: "peach", icon: "🍑", desc: "もも向け" },
  { id: "apple", icon: "🍎", desc: "りんご・梨向け" },
  { id: "citrus", icon: "🍊", desc: "みかん・柑橘・柿向け" },
  { id: "lemon", icon: "🍋", desc: "レモン・ゆず向け" },
  { id: "kiwi", icon: "🥝", desc: "キウイ向け" },
  { id: "pineapple", icon: "🍍", desc: "パイナップル向け" },
  { id: "avocado", icon: "🥑", desc: "アボカド向け" },
  { id: "herb", icon: "🌿", desc: "ハーブ・共通作業向け" },
  { id: "leaf", icon: "🍃", desc: "茶・葉もの全般向け" },
  { id: "rice", icon: "🌾", desc: "米・稲向け" },
  { id: "sunflower", icon: "🌻", desc: "ひまわり向け" },
  { id: "tulip", icon: "🌷", desc: "チューリップ向け" },
  { id: "flower", icon: "🌸", desc: "花き・ケイトウ・トルコギキョウ・ストック向け" },
  { id: "potted", icon: "🪴", desc: "鉢物・観葉向け" },
  { id: "tree", icon: "🌳", desc: "果樹・樹木向け" },
  { id: "clover", icon: "☘️", desc: "クローバー・牧草向け" },
  { id: "lucky_clover", icon: "🍀", desc: "四つ葉・緑肥向け" },
  { id: "bamboo", icon: "🎋", desc: "たけのこ・竹向け" },
  { id: "blossom", icon: "💮", desc: "花の印・観賞向け" },
  { id: "blueberry", icon: "🫐", desc: "ブルーベリー向け" },
  { id: "melon", icon: "🍈", desc: "メロン向け" },
  { id: "nut", icon: "🥜", desc: "落花生・栗など実・ナッツ向け" },
];

const CROP_ICON_DECISION_CACHE_TTL_MS = 10 * 60 * 1000;
const cropIconDecisionCache = new Map<string, { at: number; data: Record<string, unknown> }>();

function resolveCropIconFromDecisionChoice(choice: string): string {
  const raw = String(choice || "").trim();
  if (!raw) return "";
  const byId = CROP_ICON_DECISION_OPTIONS.find((opt) => opt.id === raw);
  if (byId) return byId.icon;
  const byIcon = CROP_ICON_DECISION_OPTIONS.find((opt) => opt.icon === raw);
  if (byIcon) return byIcon.icon;
  return "";
}

async function handleDecideCropIcon(
  apiKey: string,
  params: Record<string, unknown>,
) {
  const cropName = String(params.cropName || "").replace(/[\r\n]+/g, " ").trim().slice(0, 40);
  if (!cropName) {
    throw createGeminiError("判定する作物名が空です。", { retryable: false });
  }

  const cacheKey = cropName.toLowerCase();
  const cached = cropIconDecisionCache.get(cacheKey);
  if (cached && (Date.now() - cached.at) < CROP_ICON_DECISION_CACHE_TTL_MS) {
    return { ...cached.data, cached: true };
  }

  const criteria: Record<string, string> = {};
  for (const opt of CROP_ICON_DECISION_OPTIONS) {
    criteria[opt.id] = `${opt.icon} ${opt.desc}`;
  }

  const payload = {
    input: [
      {
        type: "text",
        text: [
          "日本の農場アプリで、作物名に合う表示アイコンを1つ選んでください。",
          "作物名の意味・見た目・分類だけを根拠にし、一覧の中から最も近いアイコンを選んでください。",
          `作物名: ${cropName}`,
        ].join("\n"),
      },
    ],
    questions: {
      icon: {
        type: "choice",
        instructions: "この作物名に最も合うアイコンはどれですか？候補の説明を見て、作物の種類に最も近いものを1つ選んでください。",
        criteria,
      },
    },
  };

  const decisionModels = resolveDecisionModels();
  const primaryModel = decisionModels[0] || "gemini-decision-2";
  const fallbackModel = decisionModels.find((m) => m !== primaryModel) || "gemini-decision-1";
  const { result, model: usedModel, fallbackFrom, fallbackReason } = await callDecisionWithFallback(
    primaryModel,
    fallbackModel,
    (m) => fetchGeminiDecision(apiKey, m, payload),
  );

  const ans = result?.answers && typeof result.answers === "object"
    ? (result.answers as Record<string, unknown>)
    : {};
  const iconAnswer = sanitizeChoiceAnswer(ans.icon);
  const icon = resolveCropIconFromDecisionChoice(iconAnswer.choice);
  if (!icon) {
    throw createGeminiError("作物アイコンの判定結果が不正です。", { retryable: true });
  }

  const data = {
    icon,
    choice: iconAnswer.choice,
    confidence: iconAnswer.confidence,
    probabilities: iconAnswer.probabilities,
    model: usedModel,
    fallbackFrom: String(fallbackFrom || ""),
    fallbackReason: String(fallbackReason || ""),
    judgedAt: new Date().toISOString(),
    cached: false,
  };
  cropIconDecisionCache.set(cacheKey, { at: Date.now(), data });
  return data;
}

// ---- 法定帳簿 簡単入力（Gemini Decisions API: gemini-decision-2）----
interface StatutoryLedgerCategoryDef {
  key: string;
  label: string;
  entryType: "income" | "expense";
  criteria: string;
}

const STATUTORY_LEDGER_CATEGORIES: StatutoryLedgerCategoryDef[] = [
  {
    key: "sales",
    label: "販売金額",
    entryType: "income",
    criteria: "農産物・野菜・果物・花・米などの販売収入（JA出荷売上、市場売上、産直市・直売所売上、飲食店・個人直販、売掛回収など）。",
  },
  {
    key: "misc_income",
    label: "雑収入",
    entryType: "income",
    criteria: "販売金額以外の農業関連収入（補助金、助成金、給付金、交付金、共済金、保険金、作業受託料、機械賃貸収入、還付金、スクラップ売却など）。",
  },
  {
    key: "rent",
    label: "小作・賃借料",
    entryType: "expense",
    criteria: "農地・畑・田んぼの小作料、賃借料、倉庫・ハウス・作業場・駐車場の家賃・地代、農機具・車両・リースのレンタル料や賃借料。",
  },
  {
    key: "seeds",
    label: "種苗費",
    entryType: "expense",
    criteria: "種・種子・苗・接ぎ木苗・種いも・球根・プラグ苗・育苗購入費などの購入代金。",
  },
  {
    key: "fertilizer",
    label: "肥料費",
    entryType: "expense",
    criteria: "化成肥料、有機肥料、堆肥、牛糞・鶏糞、石灰、苦土石灰、液肥、追肥、土壌改良用肥料・ミネラル資材などの購入費。",
  },
  {
    key: "tools",
    label: "農具費",
    entryType: "expense",
    criteria: "10万円未満（消耗品扱い）の農機具・工具・クワ・スコップ・剪定ばさみ・鎌・一輪車・コンテナ・じょうろ・刈払機の刃などの購入費。",
  },
  {
    key: "pesticide",
    label: "農薬費",
    entryType: "expense",
    criteria: "殺虫剤、殺菌剤、除草剤、展着剤、農薬、防除剤、フェロモン剤、土壌消毒剤などの購入費。",
  },
  {
    key: "packing_freight",
    label: "荷造運賃手数料",
    entryType: "expense",
    criteria: "段ボール箱、出荷袋、パック、トレイ、ラベル、テープ、荷造り資材、送料、運賃、宅配便、JA・市場・産直市の販売手数料・選果料・出荷手数料。",
  },
  {
    key: "materials",
    label: "諸材料費",
    entryType: "expense",
    criteria: "マルチフィルム、ビニール、不織布、防虫ネット、寒冷紗、支柱、紐、トンネル資材、育苗トレイ、培土、ポット、かん水チューブなどの農業資材費。",
  },
  {
    key: "repair",
    label: "修繕費",
    entryType: "expense",
    criteria: "トラクター・軽トラ・管理機・農機具・パイプハウス・倉庫・ポンプの修理、点検整備、オイル交換、タイヤ交換、部品代などの維持修繕費。",
  },
  {
    key: "workwear",
    label: "作業用衣料費",
    entryType: "expense",
    criteria: "作業服、つなぎ、長靴、地下足袋、安全靴、手袋、軍手、ゴム手袋、合羽・レインウェア、帽子、防除服、マスク、ゴーグルなどの作業用衣料。",
  },
  {
    key: "misc_expense",
    label: "雑費",
    entryType: "expense",
    criteria: "上記・他の経費科目に当てはまらない少額経費（事務用品、文房具、振込手数料、通信費、新聞・書籍、会議費、保険料、租税公課、清掃費など）。",
  },
  {
    key: "utilities",
    label: "動力光熱費",
    entryType: "expense",
    criteria: "ガソリン、軽油、灯油、重油、LPガス、プロパンガス、電気代、水道代、農業用水電力、暖房燃料など動力・光熱・燃料に関する費用。",
  },
  {
    key: "land_improvement",
    label: "土地改良費",
    entryType: "expense",
    criteria: "農地の客土、整地、暗渠排水工事、用水路・排水路の補修、土地改良区賦課金、水利組合費、石垣・法面補修などの土地改良費用。",
  },
  {
    key: "labor",
    label: "雇人費",
    entryType: "expense",
    criteria: "パート・アルバイト・臨時雇用・季節労働者・従業員への給料、賃金、日当、時給、賞与、まかない代、通勤手当、労災関連などの人件費。",
  },
  {
    key: "depreciation",
    label: "減価償却費",
    entryType: "expense",
    criteria: "10万円以上の固定資産（トラクター、コンバイン、トラック、ハウス設備、冷蔵庫、選果機、乾燥機、倉庫など）の減価償却計上額。",
  },
];

const STATUTORY_LEDGER_CAT_MAP = new Map<string, StatutoryLedgerCategoryDef>(
  STATUTORY_LEDGER_CATEGORIES.map((c) => [c.key, c]),
);

function normalizeLedgerHalfWidth(str: string): string {
  return String(str || "")
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[／]/g, "/")
    .replace(/[－—–]/g, "-")
    .replace(/[，、]/g, ",")
    .replace(/[．]/g, ".")
    .replace(/[￥]/g, "¥")
    .replace(/\u3000/g, " ");
}

function padLedger2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function makeValidLedgerYmd(y: number, m: number, d: number): string {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return "";
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return "";
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    return "";
  }
  return `${y}-${padLedger2(m)}-${padLedger2(d)}`;
}

function shiftLedgerYmd(baseYmd: string, deltaDays: number): string {
  const m = baseYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return baseYmd;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  return `${dt.getUTCFullYear()}-${padLedger2(dt.getUTCMonth() + 1)}-${padLedger2(dt.getUTCDate())}`;
}

function extractStatutoryLedgerFieldsDeterministic(
  rawText: string,
  defaultDate: string,
  defaultYear: number,
): { entryDate: string; dateDetected: boolean; amount: number; amountDetected: boolean; summary: string } {
  const normalized = normalizeLedgerHalfWidth(rawText).replace(/\s+/g, " ").trim();
  const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(defaultDate)
    ? defaultDate
    : formatJstTimestamp().slice(0, 10).replace(/\//g, "-");
  const baseYear = Number.isInteger(defaultYear) && defaultYear >= 1900 && defaultYear <= 2100
    ? defaultYear
    : Number(baseDate.slice(0, 4));

  let work = normalized;
  let entryDate = baseDate;
  let dateDetected = false;

  const consumeDate = (re: RegExp, fn: (m: RegExpMatchArray) => string): boolean => {
    const m = work.match(re);
    if (!m) return false;
    const ymd = fn(m);
    if (!ymd) return false;
    entryDate = ymd;
    dateDetected = true;
    work = work.replace(m[0], " ");
    return true;
  };

  if (!consumeDate(/(?:令和|R)\s*(元|\d{1,2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*日?/i, (m) => {
    const eraYear = m[1] === "元" ? 1 : Number(m[1]);
    return makeValidLedgerYmd(2018 + eraYear, Number(m[2]), Number(m[3]));
  })) {
    if (!consumeDate(/(20\d{2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*日?/, (m) => {
      return makeValidLedgerYmd(Number(m[1]), Number(m[2]), Number(m[3]));
    })) {
      if (!consumeDate(/(?<!\d)(\d{1,2})\s*月\s*(\d{1,2})\s*日/, (m) => {
        return makeValidLedgerYmd(baseYear, Number(m[1]), Number(m[2]));
      })) {
        if (!consumeDate(/(?<!\d)(\d{1,2})\s*\/\s*(\d{1,2})(?!\d)/, (m) => {
          return makeValidLedgerYmd(baseYear, Number(m[1]), Number(m[2]));
        })) {
          if (consumeDate(/(?:一昨日|おととい)/, () => shiftLedgerYmd(baseDate, -2))) {
            // matched
          } else if (consumeDate(/(?:昨日|きのう)/, () => shiftLedgerYmd(baseDate, -1))) {
            // matched
          } else if (consumeDate(/(?:今日|本日|きょう)/, () => baseDate)) {
            // matched
          } else {
            consumeDate(/(?:明日|あした)/, () => shiftLedgerYmd(baseDate, 1));
          }
        }
      }
    }
  }

  let amount = 0;
  let amountDetected = false;

  const consumeAmount = (re: RegExp, fn: (m: RegExpMatchArray) => number): boolean => {
    const m = work.match(re);
    if (!m) return false;
    const val = Math.round(fn(m));
    if (!Number.isFinite(val) || val < 0) return false;
    amount = val;
    amountDetected = true;
    work = work.replace(m[0], " ");
    return true;
  };

  const toNum = (s: string) => Number(String(s || "").replace(/,/g, ""));

  if (!consumeAmount(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*万\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*千?\s*円?/, (m) => {
    const man = toNum(m[1]) * 10000;
    const restRaw = m[2];
    const hasSen = /千/.test(m[0]);
    const rest = hasSen ? toNum(restRaw) * 1000 : (toNum(restRaw) < 100 ? toNum(restRaw) * 1000 : toNum(restRaw));
    return man + rest;
  })) {
    if (!consumeAmount(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*万\s*円?/, (m) => toNum(m[1]) * 10000)) {
      if (!consumeAmount(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*千\s*円?/, (m) => toNum(m[1]) * 1000)) {
        if (!consumeAmount(/[¥\\]\s*(\d+(?:,\d{3})*)\s*円?/, (m) => toNum(m[1]))) {
          if (!consumeAmount(/(\d+(?:,\d{3})*)\s*円/, (m) => toNum(m[1]))) {
            // Standalone number fallback (pick last number token >= 10 or comma-formatted)
            const matches = Array.from(work.matchAll(/(?<!\d)(\d{1,3}(?:,\d{3})+|\d{2,})(?!\d)/g));
            if (matches.length > 0) {
              const last = matches[matches.length - 1];
              const v = toNum(last[1]);
              if (Number.isFinite(v) && v >= 10) {
                amount = Math.round(v);
                amountDetected = true;
                const idx = last.index ?? -1;
                if (idx >= 0) {
                  work = work.slice(0, idx) + " " + work.slice(idx + last[0].length);
                }
              }
            }
          }
        }
      }
    }
  }

  let summary = work
    .replace(/\s+/g, " ")
    .replace(/^[\s,、。・:：/／\-]+|[\s,、。・:：/／\-]+$/g, "")
    .replace(/^(?:に|で|を|は|が)\s+/, "")
    .replace(/\s+(?:に|で|を|は|が)$/, "")
    .replace(/(?:を購入した|を買った|を支払った|を払った|を入金|の売上|が売れた|の請求|を振り込んだ|で支出|で収入)$/g, "")
    .replace(/^[\s,、。・:：]+|[\s,、。・:：]+$/g, "")
    .trim();

  if (!summary) {
    summary = rawText.trim().slice(0, 120);
  }

  return {
    entryDate,
    dateDetected,
    amount,
    amountDetected,
    summary: summary.slice(0, 200),
  };
}

async function handleParseStatutoryLedgerDecision(
  apiKey: string,
  models: string[],
  params: Record<string, unknown>,
) {
  const rawText = String(params.text || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, 500);
  if (!rawText) {
    throw createGeminiError("入力テキストが空です。", { retryable: false });
  }

  const todayJst = formatJstTimestamp().slice(0, 10).replace(/\//g, "-");
  const reqDefaultDate = String(params.defaultDate || "").trim().replace(/\//g, "-");
  const defaultDate = /^\d{4}-\d{2}-\d{2}$/.test(reqDefaultDate) ? reqDefaultDate : todayJst;
  const reqYear = Number(params.defaultYear);
  const defaultYear = Number.isInteger(reqYear) && reqYear >= 1900 && reqYear <= 2100
    ? reqYear
    : Number(defaultDate.slice(0, 4));

  const det = extractStatutoryLedgerFieldsDeterministic(rawText, defaultDate, defaultYear);

  // 1) Gemini Decision 2: 収入/経費 と 16勘定科目 を 1 回の /v1beta/decisions 呼び出しで校正付き分類
  const categoryCriteria: Record<string, string> = {};
  for (const c of STATUTORY_LEDGER_CATEGORIES) {
    categoryCriteria[c.key] = `${c.label}（${c.entryType === "income" ? "収入" : "経費"}）: ${c.criteria}`;
  }

  const decisionPayload = {
    input: [
      {
        type: "text",
        text: [
          "日本の個人農業・農園の法定帳簿（収支内訳書／青色申告）の記帳メモです。",
          "内容から「収入か経費か」と「最も適切な勘定科目（16種類）」を分類してください。",
          `記帳メモ: ${rawText}`,
        ].join("\n"),
      },
    ],
    questions: {
      entry_type: {
        type: "choice",
        instructions: "この記帳メモは「収入（売上・雑収入）」と「経費（支出・支払い）」のどちらですか？",
        criteria: {
          income: "収入（販売金額・農産物売上・JA精算・市場振込・直売所売上・補助金・助成金・共済金・受託収入・雑収入など、お金が入る取引）",
          expense: "経費（購入・支払い・発注・賃借料・種苗・肥料・農具・農薬・荷造運賃・資材・修繕・作業服・光熱費・燃料・雇人費・減価償却・雑費など、お金が出る取引）",
        },
      },
      category: {
        type: "choice",
        instructions: "この記帳メモの法定帳簿上の勘定科目として最も適切なものを1つ選んでください。",
        criteria: categoryCriteria,
      },
    },
  };

  const decisionModels = resolveDecisionModels();
  const primaryModel = decisionModels[0] || "gemini-decision-2";
  const fallbackModel = decisionModels.find((m) => m !== primaryModel) || "gemini-decision-1";

  const decisionPromise = callDecisionWithFallback(
    primaryModel,
    fallbackModel,
    (m) => fetchGeminiDecision(apiKey, m, decisionPayload),
  );

  // 2) 補助: 日付・摘要・金額の自然な整形（失敗時は決定論パーサーへフォールバック）
  const extractPrompt = [
    "以下の日本の農業帳簿メモから、日付・摘要・金額(円整数)を抽出してJSONのみで返してください。",
    `基準日(今日): ${defaultDate} / 年の省略時は ${defaultYear} 年とする。`,
    "ルール:",
    "- entryDate: YYYY-MM-DD 形式。日付表現が全く無い場合は null。",
    "- summary: 帳簿の摘要欄に入れる簡潔で自然な文言（日付・金額・「買った」「支払った」等の口語語尾を除く。例: 'JA 肥料代' や 'ナス出荷売上'）。",
    "- amount: 金額の整数（円、カンマなし）。漢数字（例: 三千五百円→3500）や「3.5万円→35000」も変換。金額が無い場合は null。",
    `メモ: "${rawText.replace(/"/g, '\\"')}"`,
    'JSONのみ: {"entryDate":null,"summary":"","amount":null}',
  ].join("\n");

  const extractPromise = callGeminiApi(apiKey, models, "parseStatutoryLedgerFields", {
    contents: [{ parts: [{ text: extractPrompt }] }],
    generationConfig: {
      responseMimeType: "application/json",
      thinkingConfig: { thinkingLevel: "minimal" },
    },
  }).catch((err) => {
    console.warn("[gemini-proxy ledger extract fallback]", err instanceof Error ? err.message : String(err));
    return null;
  });

  const [decisionRes, extractRes] = await Promise.all([decisionPromise, extractPromise]);

  const ans = decisionRes.result?.answers && typeof decisionRes.result.answers === "object"
    ? (decisionRes.result.answers as Record<string, unknown>)
    : {};
  const typeAns = sanitizeChoiceAnswer(ans.entry_type);
  const catAns = sanitizeChoiceAnswer(ans.category);

  // entry_type と category の整合性を保つ
  const pickedCatDef = STATUTORY_LEDGER_CAT_MAP.get(catAns.choice) || null;
  const resolvedType: "income" | "expense" =
    (typeAns.choice === "income" || typeAns.choice === "expense")
      ? typeAns.choice
      : (pickedCatDef ? pickedCatDef.entryType : "expense");

  const sortedCatEntries = Object.entries(catAns.probabilities || {})
    .filter(([k]) => STATUTORY_LEDGER_CAT_MAP.has(k))
    .map(([k, p]) => {
      const def = STATUTORY_LEDGER_CAT_MAP.get(k)!;
      return { key: k, label: def.label, entryType: def.entryType, probability: roundTo(p, 4) };
    })
    .sort((a, b) => b.probability - a.probability);

  let chosenDef = pickedCatDef;
  if (!chosenDef || (typeAns.confidence >= 0.65 && chosenDef.entryType !== resolvedType)) {
    const sameTypeBest = sortedCatEntries.find((e) => e.entryType === resolvedType);
    if (sameTypeBest) {
      chosenDef = STATUTORY_LEDGER_CAT_MAP.get(sameTypeBest.key) || chosenDef;
    }
  }
  if (!chosenDef) {
    chosenDef = STATUTORY_LEDGER_CAT_MAP.get(resolvedType === "income" ? "sales" : "misc_expense")!;
  }

  const finalEntryType = chosenDef.entryType;
  const chosenProb = catAns.probabilities?.[chosenDef.key] ?? catAns.confidence ?? 0;
  const topChoices = sortedCatEntries.slice(0, 3);
  if (!topChoices.some((c) => c.key === chosenDef!.key)) {
    topChoices.unshift({
      key: chosenDef.key,
      label: chosenDef.label,
      entryType: chosenDef.entryType,
      probability: roundTo(chosenProb, 4),
    });
    topChoices.splice(3);
  }

  // LLM抽出結果と決定論パーサー結果をマージ
  const extractedObj = extractRes?.data && typeof extractRes.data === "object"
    ? (extractRes.data as Record<string, unknown>)
    : null;

  let entryDate = det.entryDate;
  let dateDetected = det.dateDetected;
  if (extractedObj?.entryDate && typeof extractedObj.entryDate === "string") {
    const llmDate = extractedObj.entryDate.trim().replace(/\//g, "-");
    if (/^\d{4}-\d{2}-\d{2}$/.test(llmDate)) {
      const parts = llmDate.split("-").map(Number);
      const valid = makeValidLedgerYmd(parts[0], parts[1], parts[2]);
      if (valid) {
        entryDate = valid;
        dateDetected = true;
      }
    }
  }

  let amount = det.amount;
  let amountDetected = det.amountDetected;
  if (extractedObj && extractedObj.amount != null && extractedObj.amount !== "") {
    const llmAmt = Math.round(Number(String(extractedObj.amount).replace(/,/g, "")));
    if (Number.isFinite(llmAmt) && llmAmt > 0 && (!det.amountDetected || det.amount === 0 || llmAmt === det.amount)) {
      amount = llmAmt;
      amountDetected = true;
    }
  }

  let summary = det.summary;
  if (extractedObj?.summary && typeof extractedObj.summary === "string") {
    const llmSum = extractedObj.summary.replace(/[\r\n]+/g, " ").trim().slice(0, 200);
    if (llmSum) {
      summary = llmSum;
    }
  }

  return {
    entryDate,
    dateDetected,
    summary,
    amount,
    amountDetected,
    entryType: finalEntryType,
    categoryKey: chosenDef.key,
    categoryLabel: chosenDef.label,
    confidence: roundTo(catAns.confidence || chosenProb, 4),
    entryTypeConfidence: roundTo(typeAns.confidence || 0, 4),
    topChoices,
    model: decisionRes.model,
    fallbackFrom: String(decisionRes.fallbackFrom || ""),
    fallbackReason: String(decisionRes.fallbackReason || ""),
    rawText,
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

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse(req, { status: "error", message: "不正なJSONリクエストです" }, 400);
    }

    const action = String((body as Record<string, unknown>).action || "").trim();
    const rawParams = (body as Record<string, unknown>).params;
    const params: Record<string, unknown> =
      rawParams && typeof rawParams === "object"
        ? (rawParams as Record<string, unknown>)
        : {};

    if (action === "searchEquipmentImages") {
      const data = await handleSearchEquipmentImages(params);
      return jsonResponse(req, { status: "success", data });
    }
    if (action === "fetchProductImage") {
      const data = await handleFetchProductImage(params);
      return jsonResponse(req, { status: "success", data });
    }

    const apiKey = Deno.env.get("GEMINI_API_KEY")?.trim();
    if (!apiKey) {
      return jsonResponse(
        req,
        {
          status: "error",
          message: "GEMINI_API_KEY が設定されていません。Supabase Edge Function Secrets に GEMINI_API_KEY を設定してください。",
        },
        503,
      );
    }

    const models = resolveGeminiModels();

    let data: unknown;
    switch (action) {
      case "parseWithGemini":
        data = await handleParseWithGemini(apiKey, models, params);
        break;
      case "parseCropImageWithGemini":
        data = await handleParseCropImageWithGemini(apiKey, models, params);
        break;
      case "readJaShipmentSlip":
        data = await handleReadJaShipmentSlip(apiKey, models, params);
        break;
      case "analyzeFieldPhotosWithGemini":
        data = await handleAnalyzeFieldPhotosWithGemini(apiKey, models, params);
        break;
      case "lookupProductByBarcode":
        data = await handleLookupProductByBarcode(apiKey, models, params);
        break;
      case "translateBatch":
        data = await handleTranslateBatch(apiKey, models, params, auth);
        break;
      case "evaluateCropDecision":
        data = await handleEvaluateCropDecision(apiKey, params);
        break;
      case "decideCropIcon":
        data = await handleDecideCropIcon(apiKey, params);
        break;
      case "parseStatutoryLedgerDecision":
        data = await handleParseStatutoryLedgerDecision(apiKey, models, params);
        break;
      default:
        return jsonResponse(
          req,
          { status: "error", message: `未対応のactionです: ${action}` },
          400,
        );
    }

    return jsonResponse(req, { status: "success", data });
  } catch (err) {
    console.error("[gemini-proxy error]", err);
    return jsonResponse(
      req,
      { status: "error", message: err instanceof Error ? err.message : String(err) },
      500,
    );
  }
});
