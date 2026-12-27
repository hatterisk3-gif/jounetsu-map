/**
 * AI写真異常検知アラート（Gemini Decision 2 → 1 フォールバック）
 * 情熱MAP（R2）へアップロードされた全画像をバックグラウンド解析し、
 * 病害虫・生育不良・品質/梱包不備・農機/設備異常など問題がありそうな写真のみ通知する。
 */

export const PHOTO_ANOMALY_RULE_KEY = "photo_anomaly_alert";

export const PHOTO_ANOMALY_ISSUE_KEYS = [
  "pest_disease",
  "growth_env",
  "quality_pack",
  "equipment_safety",
] as const;

export type PhotoAnomalyIssueKey = (typeof PHOTO_ANOMALY_ISSUE_KEYS)[number];

export const PHOTO_ANOMALY_ISSUE_META: Record<
  PhotoAnomalyIssueKey,
  { label: string; icon: string; choiceLabel: string }
> = {
  pest_disease: {
    label: "病害虫・病斑",
    icon: "🐛",
    choiceLabel: "病害虫・病斑",
  },
  growth_env: {
    label: "生育不良・圃場トラブル",
    icon: "🌿",
    choiceLabel: "生育不良・圃場トラブル",
  },
  quality_pack: {
    label: "品質不良・梱包不備",
    icon: "📦",
    choiceLabel: "品質不良・梱包不備",
  },
  equipment_safety: {
    label: "農機・設備・安全異常",
    icon: "🔧",
    choiceLabel: "農機・設備・安全異常",
  },
};

export const PHOTO_ANOMALY_CATEGORIES = [
  "field_photos",
  "sign_photos",
  "machine_photos",
  "vehicle_photos",
  "tool_photos",
  "material_photos",
  "manual_photos",
  "other",
] as const;

export type PhotoAnomalyCategory = (typeof PHOTO_ANOMALY_CATEGORIES)[number];

export const PHOTO_ANOMALY_CATEGORY_LABELS: Record<string, string> = {
  field_photos: "圃場・作業",
  sign_photos: "看板",
  machine_photos: "農機",
  vehicle_photos: "車両",
  tool_photos: "道具",
  material_photos: "資材",
  manual_photos: "マニュアル",
  other: "受信箱・その他",
};

const DEFAULT_DECISION_MODELS = [
  "gemini-decision-2",
  "gemini-decision-1",
] as const;

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/gif",
]);

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_FETCH_TIMEOUT_MS = 15_000;
const DECISION_TIMEOUT_MS = 35_000;

export interface PhotoAnomalyCondition {
  triggerKeys: PhotoAnomalyIssueKey[];
  categories: PhotoAnomalyCategory[];
  minProbability: number;
  minSeverity: number;
}

export interface PhotoAnomalySchedule {
  times: string[];
  daysOfWeek: number[];
}

export interface PhotoAnomalyAlertRule {
  key: "photo_anomaly_alert";
  name: string;
  description: string;
  enabled: boolean;
  condition: PhotoAnomalyCondition;
  schedule: PhotoAnomalySchedule;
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

export interface PhotoAnomalyMatchedIssue {
  key: PhotoAnomalyIssueKey;
  label: string;
  icon: string;
  probability: number;
  confidence: number;
}

export interface PhotoAnomalyEvaluation {
  isAnomaly: boolean;
  primaryIssue: string;
  primaryConfidence: number;
  matchedIssues: PhotoAnomalyMatchedIssue[];
  severityScore: number;
  severityBestLevel: number;
  severityConfidence: number;
  overallConfidence: number;
  model: string;
  fallbackFrom: string;
  fallbackReason: string;
  answers: Record<string, unknown>;
  usage: Record<string, unknown>;
}

export function buildDefaultPhotoAnomalyRule(): PhotoAnomalyAlertRule {
  return {
    key: "photo_anomaly_alert",
    name: "AI写真異常検知アラート",
    description:
      "情熱MAPへ登録された写真をGemini Decisionで自動解析し、病害虫・生育不良・梱包不備・破損など問題がありそうな写真だけ通知します",
    enabled: true,
    condition: {
      triggerKeys: [...PHOTO_ANOMALY_ISSUE_KEYS],
      categories: [...PHOTO_ANOMALY_CATEGORIES],
      minProbability: 0.70,
      minSeverity: 3,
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
      mode: "all",
      memberIds: [],
      extraEmails: [],
    },
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function roundTo(n: number, digits: number): number {
  const f = Math.pow(10, digits);
  return Math.round(n * f) / f;
}

export function normalizePhotoAnomalyRule(
  raw: unknown,
  normalizeCommonFn: (r: Record<string, unknown>, fallback: PhotoAnomalyAlertRule) => {
    channels: PhotoAnomalyAlertRule["channels"];
    recipients: PhotoAnomalyAlertRule["recipients"];
  },
  oneLineFn: (raw: unknown, maxLen?: number) => string,
): PhotoAnomalyAlertRule {
  const fallback = buildDefaultPhotoAnomalyRule();
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const cond = r.condition && typeof r.condition === "object"
    ? (r.condition as Record<string, unknown>)
    : {};
  const common = normalizeCommonFn(r, fallback);

  const issueSet = new Set<string>(PHOTO_ANOMALY_ISSUE_KEYS);
  const triggerKeys = Array.isArray(cond.triggerKeys)
    ? Array.from(
      new Set(
        cond.triggerKeys
          .map((x) => String(x || "").trim())
          .filter((x): x is PhotoAnomalyIssueKey => issueSet.has(x)),
      ),
    )
    : [...PHOTO_ANOMALY_ISSUE_KEYS];

  const catSet = new Set<string>(PHOTO_ANOMALY_CATEGORIES);
  const categories = Array.isArray(cond.categories)
    ? Array.from(
      new Set(
        cond.categories
          .map((x) => String(x || "").trim())
          .filter((x): x is PhotoAnomalyCategory => catSet.has(x)),
      ),
    )
    : [...PHOTO_ANOMALY_CATEGORIES];

  const rawProb = Number(cond.minProbability);
  const minProbability = Number.isFinite(rawProb)
    ? roundTo(clamp(rawProb, 0.50, 0.95), 2)
    : fallback.condition.minProbability;

  const rawSev = Number(cond.minSeverity);
  const minSeverity = Number.isFinite(rawSev)
    ? Math.round(clamp(rawSev, 2, 5))
    : fallback.condition.minSeverity;

  return {
    key: "photo_anomaly_alert",
    name: oneLineFn(r.name, 80) || fallback.name,
    description: oneLineFn(r.description, 220) || fallback.description,
    enabled: typeof r.enabled === "boolean" ? r.enabled : fallback.enabled,
    condition: {
      triggerKeys: triggerKeys.length ? triggerKeys : [...PHOTO_ANOMALY_ISSUE_KEYS],
      categories: categories.length ? categories : [...PHOTO_ANOMALY_CATEGORIES],
      minProbability,
      minSeverity,
    },
    schedule: {
      times: [],
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    },
    channels: common.channels,
    recipients: common.recipients,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchImageAsBase64(
  photoUrl: string,
  hintMimeType: string,
): Promise<{ base64Data: string; mimeType: string }> {
  const url = new URL(photoUrl);
  if (url.protocol !== "https:") {
    throw new Error("HTTPS の画像URLのみ解析できます");
  }
  const r2Base = Deno.env.get("R2_PUBLIC_BASE_URL")?.trim().replace(/\/+$/, "");
  if (r2Base && !photoUrl.startsWith(r2Base)) {
    throw new Error("許可されたR2ドメイン外の画像は解析できません");
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), IMAGE_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(photoUrl, { signal: ctrl.signal });
    if (!res.ok) {
      throw new Error(`画像取得に失敗しました (HTTP ${res.status})`);
    }
    const contentLen = Number(res.headers.get("content-length") || 0);
    if (contentLen > MAX_IMAGE_BYTES) {
      await res.body?.cancel();
      throw new Error("画像サイズが大きすぎます (10MB超)");
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    if (!buf.byteLength) {
      throw new Error("画像データが空です");
    }
    if (buf.byteLength > MAX_IMAGE_BYTES) {
      throw new Error("画像サイズが大きすぎます (10MB超)");
    }

    const headerMime = (res.headers.get("content-type") || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    let mimeType = headerMime || hintMimeType.toLowerCase();
    if (mimeType === "image/jpg") mimeType = "image/jpeg";
    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
      mimeType = ALLOWED_IMAGE_MIMES.has(hintMimeType.toLowerCase())
        ? hintMimeType.toLowerCase()
        : "image/jpeg";
    }
    return {
      base64Data: bytesToBase64(buf),
      mimeType,
    };
  } finally {
    clearTimeout(timer);
  }
}

function resolveDecisionModels(): string[] {
  const custom = Deno.env.get("GEMINI_DECISION_MODEL")?.trim();
  if (custom) {
    return Array.from(new Set([custom, ...DEFAULT_DECISION_MODELS]));
  }
  return [...DEFAULT_DECISION_MODELS];
}

function isDecisionFallbackError(status: number, bodyText: string): boolean {
  if (status === 401) return false;
  if (status === 403 && /API_KEY_INVALID|API key not valid/i.test(bodyText)) return false;
  return true;
}

function adaptDecisionPayloadForModel(
  model: string,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const input = Array.isArray(payload.input) ? payload.input : null;
  if (!input || model !== "gemini-decision-1") {
    return { ...payload, model };
  }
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

interface DecisionFetchError extends Error {
  retryable?: boolean;
}

function createDecisionError(msg: string, retryable: boolean): DecisionFetchError {
  const err = new Error(msg) as DecisionFetchError;
  err.retryable = retryable;
  return err;
}

async function fetchDecision(
  apiKey: string,
  model: string,
  payload: Record<string, unknown>,
): Promise<Record<string, any>> {
  const url = "https://generativelanguage.googleapis.com/v1beta/decisions";
  const bodyObj = adaptDecisionPayloadForModel(model, payload);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), DECISION_TIMEOUT_MS);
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
    const msg = err instanceof Error ? err.message : String(err);
    throw createDecisionError(`Decision API Network/Timeout (${model}): ${msg}`, true);
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  if (!res.ok) {
    throw createDecisionError(
      `Decision API Error (${model}): ${res.status} - ${text.slice(0, 400)}`,
      isDecisionFallbackError(res.status, text),
    );
  }
  let parsed: Record<string, any>;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw createDecisionError(`Decision API Invalid JSON (${model})`, true);
  }
  if (!parsed?.answers || typeof parsed.answers !== "object" || !Object.keys(parsed.answers).length) {
    throw createDecisionError(`Decision API Empty Answers (${model})`, true);
  }
  return parsed;
}

async function callDecisionWithFallback(
  apiKey: string,
  payload: Record<string, unknown>,
): Promise<{ result: Record<string, any>; model: string; fallbackFrom: string; fallbackReason: string }> {
  const models = resolveDecisionModels();
  const primary = models[0] || "gemini-decision-2";
  const fallback = models.find((m) => m !== primary) || "gemini-decision-1";
  try {
    const result = await fetchDecision(apiKey, primary, payload);
    return { result, model: primary, fallbackFrom: "", fallbackReason: "" };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const retryable = !(err && typeof err === "object" && "retryable" in err) ||
      Boolean((err as DecisionFetchError).retryable);
    if (!retryable || fallback === primary) throw err;
    console.warn(`[photo-anomaly fallback] from=${primary} to=${fallback} reason=${reason}`);
    const result = await fetchDecision(apiKey, fallback, payload);
    return {
      result,
      model: fallback,
      fallbackFrom: primary,
      fallbackReason: reason.slice(0, 300),
    };
  }
}

function normUnit(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, 0, 1);
}

export async function evaluatePhotoAnomalyWithDecision(opts: {
  apiKey: string;
  photoUrl: string;
  mimeType: string;
  category: string;
  condition: PhotoAnomalyCondition;
  contextHint?: string;
}): Promise<PhotoAnomalyEvaluation> {
  const { apiKey, photoUrl, mimeType, category, condition, contextHint } = opts;
  const img = await fetchImageAsBase64(photoUrl, mimeType);
  const catLabel = PHOTO_ANOMALY_CATEGORY_LABELS[category] || category || "写真";

  const contextLines = [
    `日本の農業管理アプリ「情熱MAP」に登録された「${catLabel}」カテゴリの写真です。`,
    "通常の作業・生育・保管・正常な農機/資材であれば異常なしと判定し、明確な問題・被害・不備・故障・安全上の危険が視覚的に確認できる場合のみ異常ありと判定してください。",
  ];
  if (contextHint) contextLines.push(`補足コンテキスト: ${contextHint}`);

  const payload = {
    input: [
      { type: "text", text: contextLines.join("\n") + "\n" },
      {
        type: "image",
        data: img.base64Data,
        mime_type: img.mimeType,
        resolution: "high",
      },
    ],
    questions: {
      pest_disease: {
        type: "noul",
        instructions:
          "この写真の作物・果実・葉に、虫食い、害虫の付着、病斑、カビ、腐敗などの明確な病害虫被害が見られますか？",
        criteria: {
          true_description: "食害痕、穴あき、害虫、黒点・白粉・モザイク・変色などの明確な病斑、カビ、腐敗が確認できる。",
          false_description: "明確な病害虫被害はなく健全、または農作物以外の写真・通常の泥汚れ・撮影影のみ。",
        },
      },
      growth_env: {
        type: "noul",
        instructions:
          "この写真に、強いしおれ・枯れ・冠水・倒伏・著しい雑草繁茂・ハウス/マルチ/資材の破損など、圃場や生育のトラブルが見られますか？",
        criteria: {
          true_description: "作物の枯れ・萎れ・倒伏・冠水・深刻な生理障害、またはビニールハウス・マルチ・支柱等の破損が明確に写っている。",
          false_description: "正常な生育・作業風景・問題のない圃場状態、または農地以外の写真である。",
        },
      },
      quality_pack: {
        type: "noul",
        instructions:
          "この写真に、収穫物の割れ・潰れ・腐敗・著しい傷み、または出荷用梱包の破損・水漏れ・荷崩れ・異物混入などの品質/梱包不備が見られますか？",
        criteria: {
          true_description: "裂果・打撲・腐敗・規格外の重大な傷、または箱・袋・パックの破れ・潰れ・濡れ・荷崩れが明確にある。",
          false_description: "品質・梱包ともに問題ない、または収穫物・梱包が写っていない写真である。",
        },
      },
      equipment_safety: {
        type: "noul",
        instructions:
          "この写真に、農機・車両・道具・施設・看板の明確な破損・オイル/水漏れ・異常なサビ・故障兆候・安全上の危険が写っていますか？",
        criteria: {
          true_description: "部品の破損・曲がり・欠落、油漏れ・水漏れ、警告灯点灯、煙・焦げ、転倒や安全上の危険が明確に確認できる。",
          false_description: "正常な農機・車両・道具・設備・看板の状態、または通常の汚れ・使用感のみ、あるいは対象外の写真。",
        },
      },
      severity: {
        type: "score",
        instructions: "この写真で確認できる問題の異常度・緊急度を1〜5で評価してください。問題がなければ1を選んでください。",
        criteria: [
          "1（正常）: 異常・問題・不備は見当たらず正常な状態。",
          "2（軽微）: ごく軽微な汚れ・擦れ・気になる程度だが緊急対応は不要。",
          "3（要確認）: 病害虫・傷み・不備・故障の兆候があり、担当者の確認が望ましい。",
          "4（注意・要対応）: 明確な被害・破損・品質不良・トラブルがあり、早急な対応が必要。",
          "5（緊急）: 深刻な病害蔓延・大規模破損・腐敗・事故/安全上の重大リスクがある。",
        ],
      },
      primary_issue: {
        type: "choice",
        instructions: "この写真の最も大きな異常・問題の分類を1つ選んでください。問題なければ「異常なし」を選んでください。",
        criteria: {
          "異常なし": "明確な問題・被害・不備・故障はなく正常な写真。",
          "病害虫・病斑": "虫食い、害虫付着、病斑、カビ、腐敗などの病害虫被害。",
          "生育不良・圃場トラブル": "しおれ、枯れ、冠水、倒伏、ハウス・マルチ・設備の破損など。",
          "品質不良・梱包不備": "収穫物の割れ・潰れ・傷み、梱包の破れ・水漏れ・荷崩れなど。",
          "農機・設備・安全異常": "農機・車両・道具・看板の破損、漏れ、故障兆候、安全上の危険。",
          "その他異常": "上記以外の明確なトラブルや異常。",
        },
      },
    },
  };

  const { result, model, fallbackFrom, fallbackReason } = await callDecisionWithFallback(
    apiKey,
    payload,
  );
  const ans = (result.answers || {}) as Record<string, any>;

  const normalizedAnswers: Record<string, unknown> = {};
  const confidences: number[] = [];
  const matchedIssues: PhotoAnomalyMatchedIssue[] = [];
  const enabledIssueSet = new Set<string>(condition.triggerKeys);

  for (const key of PHOTO_ANOMALY_ISSUE_KEYS) {
    const a = ans[key] || {};
    const noul = roundTo(normUnit(a.noul, 0), 4);
    const conf = roundTo(normUnit(a.confidence, Math.max(noul, 1 - noul)), 4);
    normalizedAnswers[key] = { type: "noul", noul, yes: noul >= 0.5, confidence: conf };
    confidences.push(conf);
    if (enabledIssueSet.has(key) && noul >= condition.minProbability) {
      const meta = PHOTO_ANOMALY_ISSUE_META[key];
      matchedIssues.push({
        key,
        label: meta.label,
        icon: meta.icon,
        probability: noul,
        confidence: conf,
      });
    }
  }
  matchedIssues.sort((a, b) => b.probability - a.probability);

  const sevRawObj = ans.severity || {};
  const rawScore = Number.isFinite(Number(sevRawObj.score))
    ? clamp(Number(sevRawObj.score), 0, 4)
    : 0;
  const severityScore = roundTo(rawScore + 1, 2);
  const sevProbs: Record<string, number> = {};
  let bestIdx0 = 0;
  let topLevelProb = -1;
  if (sevRawObj.probabilities && typeof sevRawObj.probabilities === "object") {
    for (const [k, v] of Object.entries(sevRawObj.probabilities)) {
      const idx = Number(k);
      const p = roundTo(normUnit(v, 0), 4);
      if (Number.isInteger(idx) && idx >= 0 && idx <= 4) {
        sevProbs[String(idx + 1)] = p;
        if (p > topLevelProb) {
          topLevelProb = p;
          bestIdx0 = idx;
        }
      }
    }
  }
  if (topLevelProb < 0) topLevelProb = 0;
  const severityConfidence = roundTo(normUnit(sevRawObj.confidence, topLevelProb), 4);
  confidences.push(severityConfidence);
  normalizedAnswers.severity = {
    type: "score",
    rawScore: roundTo(rawScore, 4),
    score1to5: severityScore,
    bestLevel1to5: bestIdx0 + 1,
    topLevelProbability: roundTo(topLevelProb, 4),
    confidence: severityConfidence,
    probabilities1to5: sevProbs,
  };

  const primObj = ans.primary_issue || {};
  const primProbs: Record<string, number> = {};
  if (primObj.probabilities && typeof primObj.probabilities === "object") {
    for (const [k, v] of Object.entries(primObj.probabilities)) {
      primProbs[k] = roundTo(normUnit(v, 0), 4);
    }
  }
  const primaryIssue = String(primObj.choice || "異常なし").trim() || "異常なし";
  const primaryConfidence = roundTo(
    normUnit(primObj.confidence, primProbs[primaryIssue] ?? 0),
    4,
  );
  confidences.push(primaryConfidence);
  normalizedAnswers.primary_issue = {
    type: "choice",
    choice: primaryIssue,
    confidence: primaryConfidence,
    probabilities: primProbs,
  };

  const overallConfidence = roundTo(
    confidences.reduce((s, v) => s + v, 0) / Math.max(1, confidences.length),
    4,
  );

  // ノイズを抑えて「本当に問題がありそうな写真」だけ通知する判定
  const isAnomaly =
    (matchedIssues.length > 0 && severityScore >= condition.minSeverity - 0.3) ||
    (primaryIssue !== "異常なし" &&
      primaryConfidence >= condition.minProbability &&
      severityScore >= condition.minSeverity) ||
    (severityScore >= Math.max(4.0, condition.minSeverity + 0.8) &&
      severityConfidence >= 0.70);

  return {
    isAnomaly,
    primaryIssue,
    primaryConfidence,
    matchedIssues,
    severityScore,
    severityBestLevel: bestIdx0 + 1,
    severityConfidence,
    overallConfidence,
    model,
    fallbackFrom,
    fallbackReason,
    answers: normalizedAnswers,
    usage: result?.usage && typeof result.usage === "object" ? result.usage : {},
  };
}

export function composePhotoAnomalyContent(opts: {
  orgName: string;
  categoryLabel: string;
  fieldName?: string;
  cropName?: string;
  workName?: string;
  uploaderName?: string;
  evaluation: PhotoAnomalyEvaluation;
}) {
  const { orgName, categoryLabel, fieldName, cropName, workName, uploaderName, evaluation } = opts;
  const issueText = evaluation.matchedIssues.length
    ? evaluation.matchedIssues.map((m) => `${m.icon} ${m.label} (${Math.round(m.probability * 100)}%)`).join("・")
    : evaluation.primaryIssue;
  const placeLabel = [fieldName, cropName ? `(${cropName})` : ""].filter(Boolean).join(" ") || categoryLabel;
  const isUrgent = evaluation.severityScore >= 4.0;
  const badge = isUrgent ? "🚨【緊急・要確認】" : "⚠️【AI写真異常検知】";
  const title = `${badge}${placeLabel}：${evaluation.matchedIssues[0]?.label || evaluation.primaryIssue}`;

  const lines: string[] = [
    `異常度: ${evaluation.severityScore.toFixed(1)} / 5.0（信頼度 ${Math.round(evaluation.overallConfidence * 100)}%）`,
    `検出内容: ${issueText}`,
    `種別: ${categoryLabel}`,
  ];
  if (fieldName) lines.push(`対象: ${fieldName}${cropName ? ` ／ ${cropName}` : ""}${workName ? `（${workName}）` : ""}`);
  if (uploaderName) lines.push(`投稿者: ${uploaderName}`);
  lines.push(`解析モデル: ${evaluation.model}${evaluation.fallbackFrom ? `（${evaluation.fallbackFrom}から自動切替）` : ""}`);

  const pushBody = [
    `${issueText}`,
    `異常度 ${evaluation.severityScore.toFixed(1)}/5`,
    uploaderName ? `投稿: ${uploaderName}` : "",
  ].filter(Boolean).join(" ／ ");

  return {
    title,
    inAppBody: lines.join("\n"),
    pushBody,
    emailSubject: `【情熱MAP】${orgName ? `${orgName} ` : ""}${title}`,
    emailText: [
      `${orgName || "情熱MAP"} AI写真異常検知通知`,
      "",
      ...lines,
      "",
      "※通知条件は情熱MAPの「🔔 通知設定 → AI写真異常」から調整できます。",
    ].join("\n"),
  };
}
