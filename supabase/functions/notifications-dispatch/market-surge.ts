/**
 * market-surge.ts: 天候（主産地の過去・予報気象）× 市場データ（価格推移・入荷量・市況気配・季節変動）
 * を加味して、直近（1〜2週間）で値上がりが見込まれる作物を判定するエンジン。
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export interface MarketPriceSurgeCondition {
  crops: string[];
  marketRegion: string;
  minRisePct: number;
  requireWeatherFactor: boolean;
  cooldownHours: number;
}

export interface MarketPriceSurgeSchedule {
  times: string[];
  daysOfWeek: number[];
}

export interface MarketPriceSurgeRule {
  key: "market_price_surge";
  name: string;
  description: string;
  enabled: boolean;
  condition: MarketPriceSurgeCondition;
  schedule: MarketPriceSurgeSchedule;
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

export interface ResolvedMarket {
  region: string;
  marketName: string;
  label: string;
}

export interface OriginWeatherRisk {
  pref: string;
  impactPct: number;
  notes: string[];
  rainPast14Mm: number;
  rainNext7Mm: number;
  maxDailyRainNext7Mm: number;
  maxWindNext7Ms: number;
  sunPast7H: number;
  minTempC: number | null;
  maxTempC: number | null;
  fetchedOk: boolean;
  summary: string;
}

export interface MarketCropEvaluation {
  cropName: string;
  cropKey: string;
  matchedMarketItem: string;
  hasActualData: boolean;
  latestDate: string;
  latestTrend: string;
  latestMidPerKg: number | null;
  recent7AvgPerKg: number | null;
  prevAvgPerKg: number | null;
  anchorPerKg: number;
  predictedMidPerKg: number;
  unitSize: number;
  unitLabel: string;
  momentumPct: number;
  qtyChangePct: number | null;
  marketComponentPct: number;
  trendComponentPct: number;
  supplyComponentPct: number;
  seasonalComponentPct: number;
  weatherComponentPct: number;
  isOffSeasonSoon: boolean;
  originsUsed: string[];
  weatherSummary: string;
  weatherNotes: string[];
  expectedRisePct: number;
  matched: boolean;
  signalLevel: "high" | "medium" | "low";
  reasons: string[];
}

export interface MarketSurgeEvaluation {
  targetDate: string;
  market: ResolvedMarket;
  latestMarketDate: string;
  minRisePct: number;
  requireWeatherFactor: boolean;
  crops: MarketCropEvaluation[];
  matchedCrops: MarketCropEvaluation[];
  matched: boolean;
  reasonText: string;
}

export interface CropModel {
  basePricePerKg: number;
  stdUnitKg: number;
  monthlyPriceIdx: number[];
  monthlySupplyIdx: number[];
  seasonalOrigins: {
    winter: string[];
    spring: string[];
    summer: string[];
    autumn: string[];
  };
  isWarmSeason?: boolean;
}

export const DEFAULT_MARKET_SURGE_CROPS = [
  "キャベツ",
  "トマト",
  "きゅうり",
  "レタス",
  "ブロッコリー",
];

export const MARKET_REGION_META: Record<string, { marketName: string; label: string }> = {
  tokyo: { marketName: "大田", label: "東京・大田" },
  tokyo_toyosu: { marketName: "豊洲", label: "東京・豊洲" },
  osaka: { marketName: "本場", label: "大阪・本場" },
  osaka_tobu: { marketName: "東部", label: "大阪・東部" },
  hokkaido: { marketName: "札幌", label: "北海道・札幌" },
  miyagi: { marketName: "仙台", label: "宮城・仙台" },
  kanagawa: { marketName: "横浜", label: "神奈川・横浜" },
  ishikawa: { marketName: "金沢", label: "石川・金沢" },
  aichi: { marketName: "名古屋", label: "愛知・名古屋" },
  kyoto: { marketName: "京都", label: "京都" },
  hyogo: { marketName: "神戸", label: "兵庫・神戸" },
  hiroshima: { marketName: "広島", label: "広島" },
  kagawa: { marketName: "高松", label: "香川・高松" },
  fukuoka: { marketName: "福岡", label: "福岡" },
  fukuoka_kitakyushu: { marketName: "北九州", label: "北九州" },
  okinawa: { marketName: "沖縄", label: "沖縄" },
};

// market.js MARKET_CATALOG の dataRegion 準拠（47都道府県プロキシ解決）
const MARKET_PROXY_MAP: Record<string, string> = {
  aomori: "miyagi",
  iwate: "miyagi",
  akita: "miyagi",
  yamagata: "miyagi",
  fukushima: "miyagi",
  ibaraki: "tokyo",
  tochigi: "tokyo",
  gunma: "tokyo",
  saitama: "tokyo",
  chiba: "tokyo",
  niigata: "ishikawa",
  toyama: "ishikawa",
  fukui: "kyoto",
  yamanashi: "tokyo",
  nagano: "aichi",
  gifu: "aichi",
  shizuoka: "kanagawa",
  mie: "aichi",
  shiga: "kyoto",
  nara: "osaka",
  wakayama: "osaka",
  tottori: "hyogo",
  shimane: "hiroshima",
  okayama: "hyogo",
  yamaguchi: "fukuoka_kitakyushu",
  tokushima: "kagawa",
  ehime: "kagawa",
  kochi: "kagawa",
  saga: "fukuoka",
  nagasaki: "fukuoka",
  kumamoto: "fukuoka",
  oita: "fukuoka_kitakyushu",
  miyazaki: "fukuoka",
  kagoshima: "fukuoka",
};

export const CROP_MODELS: Record<string, CropModel> = {
  "キャベツ": {
    basePricePerKg: 135,
    stdUnitKg: 10,
    monthlyPriceIdx: [1.10, 1.12, 1.15, 1.05, 0.85, 0.80, 0.90, 1.08, 1.16, 1.12, 0.90, 0.92],
    monthlySupplyIdx: [0.92, 0.88, 0.86, 0.96, 1.15, 1.18, 1.04, 0.88, 0.82, 0.88, 1.12, 1.10],
    seasonalOrigins: { winter: ["愛知", "千葉"], spring: ["千葉", "神奈川"], summer: ["群馬", "長野"], autumn: ["茨城", "千葉"] },
  },
  "はくさい": {
    basePricePerKg: 110,
    stdUnitKg: 15,
    monthlyPriceIdx: [0.92, 0.98, 1.08, 1.18, 1.15, 1.02, 1.05, 1.16, 1.22, 1.04, 0.78, 0.78],
    monthlySupplyIdx: [1.12, 1.02, 0.90, 0.80, 0.82, 0.92, 0.88, 0.78, 0.76, 0.96, 1.26, 1.28],
    seasonalOrigins: { winter: ["茨城", "愛知"], spring: ["茨城", "長野"], summer: ["長野", "群馬"], autumn: ["茨城", "長野"] },
  },
  "だいこん": {
    basePricePerKg: 125,
    stdUnitKg: 10,
    monthlyPriceIdx: [0.95, 0.95, 1.00, 1.02, 0.98, 0.95, 1.08, 1.24, 1.26, 1.05, 0.82, 0.85],
    monthlySupplyIdx: [1.06, 1.05, 0.98, 0.95, 1.00, 1.04, 0.88, 0.74, 0.74, 0.95, 1.20, 1.18],
    seasonalOrigins: { winter: ["神奈川", "千葉"], spring: ["千葉", "徳島"], summer: ["北海道", "青森"], autumn: ["千葉", "茨城"] },
  },
  "ブロッコリー": {
    basePricePerKg: 340,
    stdUnitKg: 4,
    monthlyPriceIdx: [1.14, 1.18, 1.10, 0.92, 0.84, 0.92, 1.12, 1.22, 1.18, 1.00, 0.82, 0.88],
    monthlySupplyIdx: [0.85, 0.82, 0.90, 1.08, 1.18, 1.05, 0.84, 0.76, 0.80, 1.00, 1.18, 1.12],
    seasonalOrigins: { winter: ["愛知", "香川"], spring: ["埼玉", "香川"], summer: ["北海道", "長野"], autumn: ["埼玉", "愛知"] },
  },
  "レタス": {
    basePricePerKg: 210,
    stdUnitKg: 10,
    monthlyPriceIdx: [1.18, 1.20, 1.12, 0.88, 0.76, 0.82, 0.95, 1.15, 1.22, 1.10, 0.86, 0.96],
    monthlySupplyIdx: [0.82, 0.80, 0.88, 1.12, 1.24, 1.16, 1.02, 0.84, 0.78, 0.90, 1.14, 1.04],
    seasonalOrigins: { winter: ["静岡", "兵庫"], spring: ["茨城", "兵庫"], summer: ["長野", "群馬"], autumn: ["茨城", "長野"] },
  },
  "ほうれん草": {
    basePricePerKg: 480,
    stdUnitKg: 2,
    monthlyPriceIdx: [0.95, 0.92, 0.88, 0.85, 0.92, 1.05, 1.24, 1.38, 1.32, 1.05, 0.78, 0.88],
    monthlySupplyIdx: [1.06, 1.08, 1.12, 1.15, 1.06, 0.92, 0.76, 0.66, 0.72, 0.95, 1.22, 1.12],
    seasonalOrigins: { winter: ["埼玉", "千葉"], spring: ["群馬", "埼玉"], summer: ["群馬", "長野"], autumn: ["埼玉", "茨城"] },
  },
  "こまつな": {
    basePricePerKg: 360,
    stdUnitKg: 2,
    monthlyPriceIdx: [1.06, 1.04, 0.92, 0.82, 0.86, 0.98, 1.14, 1.28, 1.22, 0.96, 0.80, 0.94],
    monthlySupplyIdx: [0.94, 0.95, 1.06, 1.16, 1.12, 1.00, 0.86, 0.74, 0.80, 1.04, 1.18, 1.05],
    seasonalOrigins: { winter: ["埼玉", "茨城"], spring: ["埼玉", "福岡"], summer: ["茨城", "埼玉"], autumn: ["埼玉", "千葉"] },
  },
  "にんじん": {
    basePricePerKg: 165,
    stdUnitKg: 10,
    monthlyPriceIdx: [0.95, 0.96, 1.04, 1.14, 1.20, 1.12, 0.96, 0.98, 1.05, 0.98, 0.88, 0.88],
    monthlySupplyIdx: [1.04, 1.02, 0.94, 0.84, 0.78, 0.88, 1.02, 1.00, 0.94, 1.02, 1.12, 1.12],
    seasonalOrigins: { winter: ["千葉", "愛知"], spring: ["徳島", "千葉"], summer: ["青森", "北海道"], autumn: ["北海道", "千葉"] },
  },
  "ねぎ": {
    basePricePerKg: 390,
    stdUnitKg: 5,
    monthlyPriceIdx: [0.96, 1.00, 1.10, 1.18, 1.16, 1.02, 0.98, 1.06, 1.10, 1.00, 0.85, 0.88],
    monthlySupplyIdx: [1.04, 0.98, 0.88, 0.82, 0.84, 0.96, 1.00, 0.92, 0.88, 1.00, 1.16, 1.14],
    seasonalOrigins: { winter: ["埼玉", "千葉"], spring: ["千葉", "茨城"], summer: ["茨城", "青森"], autumn: ["茨城", "埼玉"] },
  },
  "たまねぎ": {
    basePricePerKg: 155,
    stdUnitKg: 20,
    monthlyPriceIdx: [1.06, 1.12, 1.18, 1.12, 0.90, 0.82, 0.86, 0.94, 1.00, 1.00, 0.98, 1.02],
    monthlySupplyIdx: [0.92, 0.86, 0.80, 0.88, 1.12, 1.22, 1.15, 1.04, 0.98, 0.98, 1.00, 0.96],
    seasonalOrigins: { winter: ["北海道", "佐賀"], spring: ["佐賀", "兵庫"], summer: ["兵庫", "北海道"], autumn: ["北海道", "佐賀"] },
  },
  "じゃがいも": {
    basePricePerKg: 175,
    stdUnitKg: 10,
    monthlyPriceIdx: [1.06, 1.12, 1.16, 1.14, 1.02, 0.86, 0.84, 0.92, 0.98, 0.98, 0.96, 1.00],
    monthlySupplyIdx: [0.94, 0.88, 0.82, 0.84, 0.98, 1.14, 1.18, 1.06, 1.00, 1.02, 1.04, 0.98],
    seasonalOrigins: { winter: ["北海道", "鹿児島"], spring: ["鹿児島", "静岡"], summer: ["茨城", "北海道"], autumn: ["北海道", "茨城"] },
  },
  "トマト": {
    basePricePerKg: 360,
    stdUnitKg: 4,
    monthlyPriceIdx: [1.12, 1.18, 1.16, 1.10, 0.96, 0.86, 0.82, 0.86, 1.04, 1.12, 1.04, 1.04],
    monthlySupplyIdx: [0.88, 0.84, 0.86, 0.92, 1.06, 1.16, 1.20, 1.14, 0.94, 0.88, 0.94, 0.94],
    seasonalOrigins: { winter: ["熊本", "愛知"], spring: ["熊本", "栃木"], summer: ["北海道", "青森"], autumn: ["茨城", "熊本"] },
    isWarmSeason: true,
  },
  "きゅうり": {
    basePricePerKg: 330,
    stdUnitKg: 5,
    monthlyPriceIdx: [1.24, 1.28, 1.18, 1.02, 0.86, 0.78, 0.74, 0.80, 0.96, 1.08, 1.12, 1.18],
    monthlySupplyIdx: [0.76, 0.74, 0.82, 0.98, 1.14, 1.24, 1.28, 1.20, 1.02, 0.90, 0.86, 0.82],
    seasonalOrigins: { winter: ["宮崎", "高知"], spring: ["宮崎", "群馬"], summer: ["福島", "群馬"], autumn: ["宮崎", "埼玉"] },
    isWarmSeason: true,
  },
  "なす": {
    basePricePerKg: 350,
    stdUnitKg: 5,
    monthlyPriceIdx: [1.20, 1.24, 1.18, 1.06, 0.92, 0.82, 0.76, 0.78, 0.90, 1.04, 1.14, 1.18],
    monthlySupplyIdx: [0.80, 0.78, 0.84, 0.94, 1.08, 1.18, 1.26, 1.24, 1.10, 0.96, 0.86, 0.82],
    seasonalOrigins: { winter: ["高知", "福岡"], spring: ["高知", "熊本"], summer: ["群馬", "茨城"], autumn: ["高知", "栃木"] },
    isWarmSeason: true,
  },
  "ピーマン": {
    basePricePerKg: 440,
    stdUnitKg: 4,
    monthlyPriceIdx: [1.22, 1.25, 1.18, 1.08, 0.94, 0.84, 0.76, 0.76, 0.88, 1.02, 1.12, 1.18],
    monthlySupplyIdx: [0.78, 0.76, 0.82, 0.92, 1.06, 1.16, 1.26, 1.26, 1.12, 0.98, 0.88, 0.82],
    seasonalOrigins: { winter: ["宮崎", "高知"], spring: ["宮崎", "茨城"], summer: ["茨城", "岩手"], autumn: ["茨城", "宮崎"] },
    isWarmSeason: true,
  },
  "かぼちゃ": {
    basePricePerKg: 195,
    stdUnitKg: 10,
    monthlyPriceIdx: [1.06, 1.12, 1.18, 1.22, 1.16, 0.96, 0.84, 0.82, 0.88, 0.94, 0.96, 1.02],
    monthlySupplyIdx: [0.92, 0.86, 0.80, 0.76, 0.82, 1.04, 1.18, 1.22, 1.14, 1.06, 1.04, 0.98],
    seasonalOrigins: { winter: ["北海道", "鹿児島"], spring: ["鹿児島", "茨城"], summer: ["茨城", "北海道"], autumn: ["北海道", "茨城"] },
    isWarmSeason: true,
  },
  "スイートコーン": {
    basePricePerKg: 340,
    stdUnitKg: 5,
    monthlyPriceIdx: [1.10, 1.10, 1.15, 1.20, 1.24, 1.08, 0.85, 0.84, 0.96, 1.02, 1.05, 1.05],
    monthlySupplyIdx: [0.85, 0.85, 0.82, 0.78, 0.74, 0.94, 1.22, 1.24, 1.04, 0.96, 0.92, 0.90],
    seasonalOrigins: { winter: ["宮崎", "熊本"], spring: ["熊本", "千葉"], summer: ["千葉", "北海道"], autumn: ["北海道", "群馬"] },
    isWarmSeason: true,
  },
  "えだまめ": {
    basePricePerKg: 620,
    stdUnitKg: 2,
    monthlyPriceIdx: [1.05, 1.05, 1.10, 1.18, 1.22, 1.12, 0.92, 0.84, 0.90, 0.98, 1.02, 1.04],
    monthlySupplyIdx: [0.88, 0.88, 0.84, 0.78, 0.74, 0.88, 1.10, 1.22, 1.12, 1.00, 0.94, 0.90],
    seasonalOrigins: { winter: ["静岡", "埼玉"], spring: ["静岡", "千葉"], summer: ["千葉", "群馬"], autumn: ["群馬", "北海道"] },
    isWarmSeason: true,
  },
};

export const CROP_ALIASES: Record<string, string> = {
  "大根": "だいこん",
  "葉だいこん": "はだいこん",
  "蕪": "かぶ",
  "人参": "にんじん",
  "牛蒡": "ごぼう",
  "筍": "たけのこ",
  "蓮根": "れんこん",
  "白菜": "はくさい",
  "小松菜": "こまつな",
  "ほうれん草": "ほうれんそう",
  "春菊": "しゅんぎく",
  "菊菜": "しゅんぎく",
  "水菜": "みずな",
  "京菜": "きょうな",
  "青梗菜": "ちんげんさい",
  "キャベツ": "きゃべつ",
  "甘藍": "きゃべつ",
  "芽キャベツ": "めきゃべつ",
  "レタス": "れたす",
  "結球レタス": "れたす",
  "サニーレタス": "さにーれたす",
  "リーフレタス": "りーふれたす",
  "サラダ菜": "さらだな",
  "長ねぎ": "ねぎ",
  "白ねぎ": "ねぎ",
  "青ねぎ": "ねぎ",
  "葉ねぎ": "ねぎ",
  "九条ねぎ": "ねぎ",
  "胡瓜": "きゅうり",
  "南瓜": "かぼちゃ",
  "茄子": "なす",
  "トマト": "とまと",
  "ミニトマト": "みにとまと",
  "ピーマン": "ぴーまん",
  "ズッキーニ": "ずっきーに",
  "冬瓜": "とうがん",
  "ゴーヤー": "にがうり",
  "いんげん": "さやいんげん",
  "えんどう": "さやえんどう",
  "枝豆": "えだまめ",
  "とうもろこし": "すいーとこーん",
  "スイートコーン": "すいーとこーん",
  "さつまいも": "かんしょ",
  "甘藷": "かんしょ",
  "じゃがいも": "ばれいしょ",
  "馬鈴薯": "ばれいしょ",
  "里芋": "さといも",
  "山芋": "やまのいも",
  "長いも": "ながいも",
  "玉ねぎ": "たまねぎ",
  "玉葱": "たまねぎ",
  "生姜": "しょうが",
  "生椎茸": "なましいたけ",
  "しいたけ": "なましいたけ",
  "生しいたけ": "なましいたけ",
  "三つ葉": "みつば",
  "茗荷": "みょうが",
  "蕗": "ふき",
  "青しそ": "おおば",
  "大葉": "おおば",
};

// 日本全47都道府県の代表緯度・経度
export const PREF_COORDS: Record<string, { lat: number; lng: number }> = {
  "北海道": { lat: 43.06, lng: 141.35 },
  "青森": { lat: 40.82, lng: 140.74 },
  "岩手": { lat: 39.70, lng: 141.15 },
  "宮城": { lat: 38.27, lng: 140.87 },
  "秋田": { lat: 39.72, lng: 140.10 },
  "山形": { lat: 38.24, lng: 140.36 },
  "福島": { lat: 37.75, lng: 140.47 },
  "茨城": { lat: 36.34, lng: 140.45 },
  "栃木": { lat: 36.57, lng: 139.88 },
  "群馬": { lat: 36.39, lng: 139.06 },
  "埼玉": { lat: 35.86, lng: 139.65 },
  "千葉": { lat: 35.61, lng: 140.12 },
  "東京": { lat: 35.68, lng: 139.77 },
  "神奈川": { lat: 35.45, lng: 139.64 },
  "新潟": { lat: 37.90, lng: 139.02 },
  "富山": { lat: 36.70, lng: 137.21 },
  "石川": { lat: 36.59, lng: 136.63 },
  "福井": { lat: 36.07, lng: 136.22 },
  "山梨": { lat: 35.66, lng: 138.57 },
  "長野": { lat: 36.65, lng: 138.18 },
  "岐阜": { lat: 35.39, lng: 136.72 },
  "静岡": { lat: 34.98, lng: 138.38 },
  "愛知": { lat: 35.18, lng: 136.91 },
  "三重": { lat: 34.73, lng: 136.51 },
  "滋賀": { lat: 35.00, lng: 135.87 },
  "京都": { lat: 35.01, lng: 135.77 },
  "大阪": { lat: 34.69, lng: 135.50 },
  "兵庫": { lat: 34.69, lng: 135.18 },
  "奈良": { lat: 34.69, lng: 135.83 },
  "和歌山": { lat: 34.23, lng: 135.17 },
  "鳥取": { lat: 35.50, lng: 134.24 },
  "島根": { lat: 35.47, lng: 133.05 },
  "岡山": { lat: 34.66, lng: 133.93 },
  "広島": { lat: 34.40, lng: 132.46 },
  "山口": { lat: 34.19, lng: 131.47 },
  "徳島": { lat: 34.07, lng: 134.55 },
  "香川": { lat: 34.34, lng: 134.04 },
  "愛媛": { lat: 33.84, lng: 132.77 },
  "高知": { lat: 33.56, lng: 133.53 },
  "福岡": { lat: 33.61, lng: 130.42 },
  "佐賀": { lat: 33.25, lng: 130.30 },
  "長崎": { lat: 32.74, lng: 129.87 },
  "熊本": { lat: 32.79, lng: 130.74 },
  "大分": { lat: 33.24, lng: 131.61 },
  "宮崎": { lat: 31.91, lng: 131.42 },
  "鹿児島": { lat: 31.56, lng: 130.56 },
  "沖縄": { lat: 26.21, lng: 127.68 },
};

const VALID_COOLDOWN_HOURS = [0, 12, 24, 48, 72];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round1(n: number): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function getJstTodayYmd(nowMs = Date.now()): string {
  const d = new Date(nowMs + 9 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function shiftYmd(baseYmd: string, deltaDays: number): string {
  const parts = String(baseYmd || "").split("-").map(Number);
  if (parts.length !== 3) return baseYmd;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function normalizePrefName(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const first = s.split(/[・、,/／\s]+/)[0] || "";
  return first.replace(/[都道府県]$/, "").trim();
}

export function normalizeCropKey(rawName: string): string {
  const s = String(rawName || "")
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/[［\[][^］\]]*[］\]]/g, "")
    .replace(/[\s　]+/g, "")
    .trim();
  if (!s) return "";
  if (CROP_ALIASES[s]) return CROP_ALIASES[s];
  const hira = s.replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
  if (CROP_ALIASES[hira]) return CROP_ALIASES[hira];
  return hira.toLowerCase();
}

const CROP_MODEL_BY_NORM_KEY: Record<string, { name: string; model: CropModel }> = {};
for (const [name, model] of Object.entries(CROP_MODELS)) {
  CROP_MODEL_BY_NORM_KEY[normalizeCropKey(name)] = { name, model };
}

export function resolveCropModel(cropName: string): { name: string; model: CropModel } | null {
  const nk = normalizeCropKey(cropName);
  if (!nk) return null;
  if (CROP_MODEL_BY_NORM_KEY[nk]) return CROP_MODEL_BY_NORM_KEY[nk];
  return null;
}

export function resolveMarketRegionKey(raw: string): string {
  const key = String(raw || "").trim().toLowerCase();
  if (!key || key === "auto") return "auto";
  if (MARKET_REGION_META[key]) return key;
  const proxied = MARKET_PROXY_MAP[key];
  if (proxied && MARKET_REGION_META[proxied]) return proxied;
  return "auto";
}

export function buildDefaultMarketSurgeRule(): MarketPriceSurgeRule {
  return {
    key: "market_price_surge",
    name: "相場値上がり予測アラート",
    description: "天候（主産地リスク）と市場データ（価格推移・入荷量・季節指数）から、直近で値上がりしそうな作物を通知します",
    enabled: false,
    condition: {
      crops: [...DEFAULT_MARKET_SURGE_CROPS],
      marketRegion: "auto",
      minRisePct: 10,
      requireWeatherFactor: false,
      cooldownHours: 24,
    },
    schedule: {
      times: ["10:00"],
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    },
    channels: { inApp: true, email: true, webPush: true, line: false, webhook: false },
    recipients: { mode: "all", memberIds: [], extraEmails: [] },
  };
}

export function normalizeMarketSurgeRule(
  raw: unknown,
  normalizeCommonFn: (r: Record<string, unknown>, fallback: MarketPriceSurgeRule) => {
    channels: MarketPriceSurgeRule["channels"];
    recipients: MarketPriceSurgeRule["recipients"];
  },
  normalizeTimeSlotFn: (raw: unknown) => string | null,
  normalizeDowsFn: (raw: unknown, fallback: number[]) => number[],
  oneLineFn: (raw: unknown, maxLen?: number) => string,
): MarketPriceSurgeRule {
  const fallback = buildDefaultMarketSurgeRule();
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const condRaw = r.condition && typeof r.condition === "object" ? (r.condition as Record<string, unknown>) : {};
  const schedRaw = r.schedule && typeof r.schedule === "object" ? (r.schedule as Record<string, unknown>) : {};

  let crops: string[];
  if (Array.isArray(condRaw.crops)) {
    const seen = new Set<string>();
    crops = [];
    for (const item of condRaw.crops) {
      const cleaned = oneLineFn(item, 40);
      if (!cleaned || seen.has(cleaned)) continue;
      seen.add(cleaned);
      crops.push(cleaned);
      if (crops.length >= 30) break;
    }
  } else {
    crops = [...fallback.condition.crops];
  }

  const rawRegion = String(condRaw.marketRegion || "auto").trim().toLowerCase();
  const marketRegion = resolveMarketRegionKey(rawRegion);

  const minRiseNum = Number(condRaw.minRisePct);
  const minRisePct = Number.isFinite(minRiseNum)
    ? Math.round(clamp(minRiseNum, 3, 50))
    : fallback.condition.minRisePct;

  const cdNum = Number(condRaw.cooldownHours);
  const cooldownHours = VALID_COOLDOWN_HOURS.includes(cdNum) ? cdNum : fallback.condition.cooldownHours;

  const rawTimes = Array.isArray(schedRaw.times) ? schedRaw.times : fallback.schedule.times;
  const times = Array.from(
    new Set(rawTimes.map(normalizeTimeSlotFn).filter((x): x is string => Boolean(x))),
  ).sort();
  const daysOfWeek = normalizeDowsFn(schedRaw.daysOfWeek, fallback.schedule.daysOfWeek);
  const common = normalizeCommonFn(r, fallback);

  return {
    key: "market_price_surge",
    name: oneLineFn(r.name, 80) || fallback.name,
    description: oneLineFn(r.description, 200) || fallback.description,
    enabled: typeof r.enabled === "boolean" ? r.enabled : fallback.enabled,
    condition: {
      crops,
      marketRegion,
      minRisePct,
      requireWeatherFactor: typeof condRaw.requireWeatherFactor === "boolean"
        ? condRaw.requireWeatherFactor
        : fallback.condition.requireWeatherFactor,
      cooldownHours,
    },
    schedule: {
      times: times.length ? times : ["10:00"],
      daysOfWeek,
    },
    channels: common.channels,
    recipients: common.recipients,
  };
}

export async function resolveMarketForOrg(
  admin: SupabaseClient,
  orgId: string,
  requestedRegion: string,
): Promise<ResolvedMarket> {
  const reqNorm = resolveMarketRegionKey(requestedRegion);
  if (reqNorm !== "auto" && MARKET_REGION_META[reqNorm]) {
    const meta = MARKET_REGION_META[reqNorm];
    return { region: reqNorm, marketName: meta.marketName, label: meta.label };
  }

  try {
    const { data } = await admin
      .from("org_settings")
      .select("value")
      .eq("org_id", orgId)
      .eq("setting_key", "market_display_settings")
      .limit(1);
    const val = data?.[0]?.value as Record<string, unknown> | undefined;
    const defRaw = typeof val?.defaultMarket === "string" ? val.defaultMarket : "";
    const resolved = resolveMarketRegionKey(defRaw);
    if (resolved !== "auto" && MARKET_REGION_META[resolved]) {
      const meta = MARKET_REGION_META[resolved];
      return { region: resolved, marketName: meta.marketName, label: meta.label };
    }
  } catch {
    // フォールバックで東京・大田
  }
  return { region: "tokyo", marketName: "大田", label: "東京・大田" };
}

export async function loadFarmCropNames(admin: SupabaseClient, orgId: string): Promise<string[]> {
  try {
    const [ctRes, cpRes] = await Promise.all([
      admin.from("croptype_db").select("crop_name").eq("org_id", orgId).limit(300),
      admin.from("cultivation_plans").select("crop_name").eq("org_id", orgId).limit(300),
    ]);
    const names = new Set<string>();
    for (const row of (ctRes.data || []) as Array<{ crop_name?: string | null }>) {
      const s = String(row.crop_name || "").trim();
      if (s) names.add(s);
    }
    for (const row of (cpRes.data || []) as Array<{ crop_name?: string | null }>) {
      const s = String(row.crop_name || "").trim();
      if (s) names.add(s);
    }
    return Array.from(names)
      .sort((a, b) => a.localeCompare(b, "ja"))
      .slice(0, 60);
  } catch {
    return [];
  }
}

export function interpMonthlyIdx(arr: number[], ymd: string): number {
  const parts = String(ymd || "").split("-").map(Number);
  const m = parts[1] >= 1 && parts[1] <= 12 ? parts[1] : 1;
  const d = parts[2] >= 1 && parts[2] <= 31 ? parts[2] : 15;
  const cur = arr[m - 1] != null ? arr[m - 1] : 1.0;
  if (d <= 15) {
    const prevM = m === 1 ? 12 : m - 1;
    const prev = arr[prevM - 1] != null ? arr[prevM - 1] : cur;
    const w = (15 - d) / 30;
    return cur * (1 - w) + prev * w;
  }
  const nextM = m === 12 ? 1 : m + 1;
  const next = arr[nextM - 1] != null ? arr[nextM - 1] : cur;
  const w = (d - 15) / 30;
  return cur * (1 - w) + next * w;
}

function seasonKeyForMonth(monthNum: number): "winter" | "spring" | "summer" | "autumn" {
  if (monthNum === 12 || monthNum <= 2) return "winter";
  if (monthNum <= 5) return "spring";
  if (monthNum <= 8) return "summer";
  return "autumn";
}

export function computeWeatherRiskFromDaily(
  pref: string,
  daily: {
    time?: unknown[];
    temperature_2m_max?: unknown[];
    temperature_2m_min?: unknown[];
    precipitation_sum?: unknown[];
    sunshine_duration?: unknown[];
    wind_speed_10m_max?: unknown[];
  },
  isWarmSeason = false,
): OriginWeatherRisk {
  const times = Array.isArray(daily.time) ? daily.time.map(String) : [];
  const tmax = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
  const tmin = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
  const rain = Array.isArray(daily.precipitation_sum) ? daily.precipitation_sum : [];
  const sun = Array.isArray(daily.sunshine_duration) ? daily.sunshine_duration : [];
  const wind = Array.isArray(daily.wind_speed_10m_max) ? daily.wind_speed_10m_max : [];

  let rainPast14 = 0;
  let rainNext7 = 0;
  let maxDailyRainNext7 = 0;
  let maxWindNext7 = 0;
  let sunPast7h = 0;
  let minT = Infinity;
  let maxT = -Infinity;

  for (let i = 0; i < times.length; i++) {
    const r = Number(rain[i] ?? 0) || 0;
    const s = Number(sun[i] ?? 0) || 0;
    const w = Number(wind[i] ?? 0) || 0;
    const mn = tmin[i] != null ? Number(tmin[i]) : NaN;
    const mx = tmax[i] != null ? Number(tmax[i]) : NaN;

    if (i < 14) {
      rainPast14 += r;
      if (i >= 7) sunPast7h += s / 3600;
    } else if (i < 21) {
      rainNext7 += r;
      if (r > maxDailyRainNext7) maxDailyRainNext7 = r;
      if (w > maxWindNext7) maxWindNext7 = w;
    }
    if (Number.isFinite(mn) && mn < minT) minT = mn;
    if (Number.isFinite(mx) && mx > maxT) maxT = mx;
  }

  let impactPct = 0;
  const notes: string[] = [];

  // 1. 大雨・長雨
  if (rainNext7 >= 120 || maxDailyRainNext7 >= 80) {
    impactPct += 10;
    notes.push(`大雨警戒(今後7日${Math.round(rainNext7)}mm/日最大${Math.round(maxDailyRainNext7)}mm)`);
  } else if (rainNext7 >= 80 || maxDailyRainNext7 >= 50 || rainPast14 >= 130) {
    impactPct += 7;
    notes.push(`多雨・長雨(過去14日${Math.round(rainPast14)}mm/今後7日${Math.round(rainNext7)}mm)`);
  }

  // 2. 強風・暴風
  if (maxWindNext7 >= 15) {
    impactPct += 6;
    notes.push(`強風リスク(${Math.round(maxWindNext7)}m/s)`);
  }

  // 3. 低温・霜・寒波
  if (Number.isFinite(minT)) {
    if (minT <= -2) {
      impactPct += 9;
      notes.push(`寒波・凍結リスク(最低${round1(minT)}℃)`);
    } else if (minT <= 0 || (isWarmSeason && minT <= 3)) {
      impactPct += 7;
      notes.push(`低温・霜リスク(最低${round1(minT)}℃)`);
    }
  }

  // 4. 高温乾燥
  if (Number.isFinite(maxT) && maxT >= 33 && rainPast14 < 20) {
    impactPct += 8;
    notes.push(`高温乾燥(最高${round1(maxT)}℃)`);
  }

  // 5. 日照不足
  if (sunPast7h < 15 && rainPast14 >= 50) {
    impactPct += 4;
    notes.push(`日照不足(7日計${Math.round(sunPast7h)}h)`);
  }

  // 6. 天候安定
  if (
    notes.length === 0 &&
    rainPast14 >= 15 &&
    rainPast14 <= 75 &&
    sunPast7h >= 28 &&
    Number.isFinite(minT) &&
    minT > 2 &&
    Number.isFinite(maxT) &&
    maxT < 31
  ) {
    impactPct = -2;
    notes.push("天候安定・出荷順調");
  }

  impactPct = clamp(round1(impactPct), -4, 18);
  const signTxt = impactPct > 0 ? `+${impactPct}%` : `${impactPct}%`;
  const summary = notes.length
    ? `主産地(${pref}) ${notes.join("・")} → 天候影響 ${signTxt}`
    : `主産地(${pref}) 平年並みの気象（0%）`;

  return {
    pref,
    impactPct,
    notes,
    rainPast14Mm: Math.round(rainPast14),
    rainNext7Mm: Math.round(rainNext7),
    maxDailyRainNext7Mm: Math.round(maxDailyRainNext7),
    maxWindNext7Ms: round1(maxWindNext7),
    sunPast7H: Math.round(sunPast7h),
    minTempC: Number.isFinite(minT) ? round1(minT) : null,
    maxTempC: Number.isFinite(maxT) ? round1(maxT) : null,
    fetchedOk: true,
    summary,
  };
}

async function fetchWeatherDailyForCoord(
  lat: number,
  lng: number,
): Promise<Record<string, unknown[]> | null> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    `&past_days=14&forecast_days=10` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,sunshine_duration,wind_speed_10m_max` +
    `&wind_speed_unit=ms&timezone=Asia%2FTokyo`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, unknown>;
    return (json.daily && typeof json.daily === "object" ? json.daily : null) as Record<string, unknown[]> | null;
  } catch {
    return null;
  }
}

export interface RawMarketRow {
  price_date: string;
  item_name: string;
  quantity_kg: number | null;
  origin: string | null;
  unit_qty: number | null;
  unit: string | null;
  price_high: number | null;
  price_mid: number | null;
  price_low: number | null;
  trend: string | null;
}

interface DailyMarketPoint {
  date: string;
  qtyKg: number | null;
  origin: string;
  unitSize: number;
  unit: string;
  midPerKg: number | null;
  trend: string;
}

function toPerKg(price: unknown, unitQty: unknown): number | null {
  if (price == null || price === "") return null;
  const p = Number(price);
  if (!Number.isFinite(p) || p <= 0) return null;
  const u = unitQty != null && Number.isFinite(Number(unitQty)) && Number(unitQty) > 0
    ? Number(unitQty)
    : 1;
  return round1(p / u);
}

function matchMarketRowsForCrop(
  cropName: string,
  byItemName: Map<string, RawMarketRow[]>,
): { matchedName: string; rows: RawMarketRow[] } | null {
  const raw = String(cropName || "").trim();
  if (!raw) return null;
  if (byItemName.has(raw)) return { matchedName: raw, rows: byItemName.get(raw)! };

  const targetKey = normalizeCropKey(raw);
  if (!targetKey) return null;

  for (const [name, rows] of byItemName.entries()) {
    if (normalizeCropKey(name) === targetKey) {
      return { matchedName: name, rows };
    }
  }

  // 部分一致（2文字以上）
  if (raw.length >= 2) {
    let best: { matchedName: string; rows: RawMarketRow[] } | null = null;
    for (const [name, rows] of byItemName.entries()) {
      if (name.includes(raw) || raw.includes(name)) {
        if (!best || rows.length > best.rows.length) {
          best = { matchedName: name, rows };
        }
      }
    }
    if (best) return best;
  }

  return null;
}

function buildDailySeries(rows: RawMarketRow[]): DailyMarketPoint[] {
  const sorted = [...rows].sort((a, b) => (a.price_date > b.price_date ? -1 : a.price_date < b.price_date ? 1 : 0));
  const seen = new Set<string>();
  const out: DailyMarketPoint[] = [];
  for (const r of sorted) {
    const dt = String(r.price_date || "").slice(0, 10);
    if (!dt || seen.has(dt)) continue;
    seen.add(dt);

    const hi = toPerKg(r.price_high, r.unit_qty);
    const lo = toPerKg(r.price_low, r.unit_qty);
    let mid = toPerKg(r.price_mid, r.unit_qty);
    if (mid == null && hi != null && lo != null) {
      mid = round1((hi + lo) / 2);
    } else if (mid == null && hi != null) {
      mid = hi;
    } else if (mid == null && lo != null) {
      mid = lo;
    }

    const uSize = r.unit_qty != null && Number.isFinite(Number(r.unit_qty)) && Number(r.unit_qty) > 0
      ? Number(r.unit_qty)
      : 1;
    out.push({
      date: dt,
      qtyKg: r.quantity_kg != null && Number.isFinite(Number(r.quantity_kg)) ? Number(r.quantity_kg) : null,
      origin: String(r.origin || "").trim(),
      unitSize: uSize,
      unit: String(r.unit || "kg").trim() || "kg",
      midPerKg: mid,
      trend: String(r.trend || "").trim(),
    });
  }
  return out;
}

export function trendToComponentPct(trend: string): number {
  const t = String(trend || "").trim();
  if (t === "▲") return 4;
  if (t === "△") return 2;
  if (t === "▽") return -1.5;
  if (t === "▼") return -3;
  return 0;
}

function trendWord(trend: string): string {
  const t = String(trend || "").trim();
  if (t === "▲") return "大幅高";
  if (t === "△") return "高";
  if (t === "▽") return "安";
  if (t === "▼") return "大幅安";
  return "";
}

export interface ScoreCropInput {
  cropName: string;
  targetDate: string;
  dailySeries: DailyMarketPoint[];
  matchedMarketItem: string;
  originsUsed: string[];
  weatherRisk: OriginWeatherRisk | null;
  minRisePct: number;
  requireWeatherFactor: boolean;
}

export function scoreCropPriceSurge(input: ScoreCropInput): MarketCropEvaluation {
  const {
    cropName,
    targetDate,
    dailySeries,
    matchedMarketItem,
    originsUsed,
    weatherRisk,
    minRisePct,
    requireWeatherFactor,
  } = input;
  const modelEntry = resolveCropModel(cropName);
  const model = modelEntry ? modelEntry.model : null;
  const cropKey = modelEntry ? modelEntry.name : normalizeCropKey(cropName) || cropName;

  const hasActualData = dailySeries.length > 0;
  const latest = hasActualData ? dailySeries[0] : null;
  const latestDate = latest ? latest.date : "";
  const latestTrend = latest ? latest.trend : "";
  const latestMidPerKg = latest ? latest.midPerKg : null;
  const refDate = latestDate || targetDate;
  const cut7 = shiftYmd(refDate, -6);
  const cut28 = shiftYmd(refDate, -27);

  let r7Sum = 0;
  let r7N = 0;
  let pSum = 0;
  let pN = 0;
  let q7Sum = 0;
  let q7N = 0;
  let qpSum = 0;
  let qpN = 0;

  for (const pt of dailySeries) {
    if (pt.midPerKg != null && pt.midPerKg > 0) {
      if (pt.date >= cut7) {
        r7Sum += pt.midPerKg;
        r7N++;
      } else if (pt.date >= cut28) {
        pSum += pt.midPerKg;
        pN++;
      }
    }
    if (pt.qtyKg != null && pt.qtyKg > 0) {
      if (pt.date >= cut7) {
        q7Sum += pt.qtyKg;
        q7N++;
      } else if (pt.date >= cut28) {
        qpSum += pt.qtyKg;
        qpN++;
      }
    }
  }

  const recent7AvgPerKg = r7N > 0 ? round1(r7Sum / r7N) : null;
  const prevAvgPerKg = pN > 0 ? round1(pSum / pN) : null;
  const momentumPct = recent7AvgPerKg != null && prevAvgPerKg != null && prevAvgPerKg > 0
    ? round1(((recent7AvgPerKg - prevAvgPerKg) / prevAvgPerKg) * 100)
    : 0;
  const marketComponentPct = round1(clamp(momentumPct * 0.55, -12, 18));

  const trendComponentPct = trendToComponentPct(latestTrend);

  let qtyChangePct: number | null = null;
  let supplyComponentPct = 0;
  if (q7N > 0 && qpN > 0) {
    const q7Avg = q7Sum / q7N;
    const qpAvg = qpSum / qpN;
    if (qpAvg > 0) {
      qtyChangePct = round1(((q7Avg - qpAvg) / qpAvg) * 100);
      if (qtyChangePct <= -15) {
        supplyComponentPct = round1(clamp((-qtyChangePct - 10) * 0.25, 0, 10));
      } else if (qtyChangePct >= 35) {
        supplyComponentPct = -2;
      }
    }
  }

  let seasonalComponentPct = 0;
  let isOffSeasonSoon = false;
  if (model) {
    const idxNow = interpMonthlyIdx(model.monthlyPriceIdx, targetDate);
    const idx14 = interpMonthlyIdx(model.monthlyPriceIdx, shiftYmd(targetDate, 14));
    const sup14 = interpMonthlyIdx(model.monthlySupplyIdx, shiftYmd(targetDate, 14));
    if (idxNow > 0) {
      const slopePct = ((idx14 - idxNow) / idxNow) * 100;
      seasonalComponentPct = round1(clamp(slopePct * 0.7, -5, 10));
    }
    if (sup14 <= 0.88) {
      isOffSeasonSoon = true;
      seasonalComponentPct = round1(seasonalComponentPct + 2);
    }
  }

  const weatherComponentPct = weatherRisk ? round1(clamp(weatherRisk.impactPct, -4, 18)) : 0;

  const expectedRisePct = round1(
    clamp(
      marketComponentPct + trendComponentPct + supplyComponentPct + seasonalComponentPct + weatherComponentPct,
      -25,
      45,
    ),
  );

  const anchorPerKg = latestMidPerKg ?? recent7AvgPerKg ?? (model ? model.basePricePerKg : 300);
  const predictedMidPerKg = Math.max(10, Math.round(anchorPerKg * (1 + expectedRisePct / 100)));

  const matched = expectedRisePct >= minRisePct && (!requireWeatherFactor || weatherComponentPct > 0);
  const signalLevel: "high" | "medium" | "low" = matched
    ? (expectedRisePct >= minRisePct + 8 ||
        (weatherComponentPct > 0 && marketComponentPct + supplyComponentPct + trendComponentPct > 0)
      ? "high"
      : "medium")
    : "low";

  const reasons: string[] = [];
  if (weatherRisk && weatherRisk.notes.length > 0 && weatherComponentPct > 0) {
    reasons.push(`主産地(${weatherRisk.pref}) ${weatherRisk.notes.join("・")}`);
  }
  if (Math.abs(momentumPct) >= 3) {
    reasons.push(`直近7日価格 ${momentumPct >= 0 ? "+" : ""}${momentumPct}%`);
  }
  if (qtyChangePct != null && qtyChangePct <= -15) {
    reasons.push(`入荷量 ${qtyChangePct}%（品薄傾向）`);
  } else if (qtyChangePct != null && qtyChangePct >= 35) {
    reasons.push(`入荷量 +${qtyChangePct}%（潤沢）`);
  }
  const tw = trendWord(latestTrend);
  if (tw) {
    reasons.push(`市況気配「${tw}」`);
  }
  if (isOffSeasonSoon) {
    reasons.push("端境期接近（供給減）");
  } else if (seasonalComponentPct >= 3) {
    reasons.push("季節的に上昇局面");
  }
  if (reasons.length === 0 && weatherRisk && weatherRisk.notes.length > 0) {
    reasons.push(`主産地(${weatherRisk.pref}) ${weatherRisk.notes.join("・")}`);
  }
  if (reasons.length === 0) {
    reasons.push(hasActualData ? "相場・天候とも平年並み" : "市場実績なし（季節基準）");
  }

  return {
    cropName,
    cropKey,
    matchedMarketItem,
    hasActualData,
    latestDate,
    latestTrend,
    latestMidPerKg,
    recent7AvgPerKg,
    prevAvgPerKg,
    anchorPerKg: Math.round(anchorPerKg),
    predictedMidPerKg,
    unitSize: latest ? latest.unitSize : (model ? model.stdUnitKg : 1),
    unitLabel: latest ? latest.unit : "kg",
    momentumPct,
    qtyChangePct,
    marketComponentPct,
    trendComponentPct,
    supplyComponentPct,
    seasonalComponentPct,
    weatherComponentPct,
    isOffSeasonSoon,
    originsUsed,
    weatherSummary: weatherRisk ? weatherRisk.summary : "主産地気象未取得",
    weatherNotes: weatherRisk ? weatherRisk.notes : [],
    expectedRisePct,
    matched,
    signalLevel,
    reasons: reasons.slice(0, 4),
  };
}

export async function evaluateMarketPriceSurge(opts: {
  admin: SupabaseClient;
  orgId: string;
  rule: MarketPriceSurgeRule;
  fallbackLocation?: { lat: number; lng: number; label: string } | null;
}): Promise<MarketSurgeEvaluation> {
  const { admin, orgId, rule, fallbackLocation } = opts;
  const targetDate = getJstTodayYmd();
  const market = await resolveMarketForOrg(admin, orgId, rule.condition.marketRegion);
  const since45 = shiftYmd(targetDate, -45);

  const cropsList = (rule.condition.crops || []).map((c) => String(c || "").trim()).filter(Boolean);
  if (cropsList.length === 0) {
    return {
      targetDate,
      market,
      latestMarketDate: "",
      minRisePct: rule.condition.minRisePct,
      requireWeatherFactor: rule.condition.requireWeatherFactor,
      crops: [],
      matchedCrops: [],
      matched: false,
      reasonText: "監視対象の作物が設定されていません",
    };
  }

  const { data: rowsData, error: rowsErr } = await admin
    .from("market_prices")
    .select("price_date, item_name, quantity_kg, origin, unit_qty, unit, price_high, price_mid, price_low, trend")
    .eq("market_region", market.region)
    .eq("market_name", market.marketName)
    .gte("price_date", since45)
    .order("price_date", { ascending: false })
    .limit(4000);
  if (rowsErr) throw new Error(rowsErr.message);

  const rows = (rowsData || []) as RawMarketRow[];
  const byItemName = new Map<string, RawMarketRow[]>();
  let latestMarketDate = "";
  for (const r of rows) {
    const dt = String(r.price_date || "").slice(0, 10);
    if (dt && (!latestMarketDate || dt > latestMarketDate)) latestMarketDate = dt;
    const nm = String(r.item_name || "").trim();
    if (!nm) continue;
    let bucket = byItemName.get(nm);
    if (!bucket) {
      bucket = [];
      byItemName.set(nm, bucket);
    }
    bucket.push(r);
  }

  // 各作物の市場データ・主産地リストを解決
  const refDate = latestMarketDate || targetDate;
  const cut28 = shiftYmd(refDate, -27);
  const monthNum = parseInt(targetDate.slice(5, 7), 10) || 1;
  const sk = seasonKeyForMonth(monthNum);

  const cropPreps = cropsList.map((cropName) => {
    const hit = matchMarketRowsForCrop(cropName, byItemName);
    const dailySeries = hit ? buildDailySeries(hit.rows) : [];
    const modelEntry = resolveCropModel(cropName);

    const originFreq = new Map<string, number>();
    for (const pt of dailySeries) {
      if (pt.date < cut28) continue;
      const pref = normalizePrefName(pt.origin);
      if (pref && PREF_COORDS[pref]) {
        originFreq.set(pref, (originFreq.get(pref) || 0) + 1);
      }
    }
    let originsUsed = Array.from(originFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([pref]) => pref)
      .slice(0, 2);

    if (originsUsed.length === 0 && modelEntry) {
      originsUsed = (modelEntry.model.seasonalOrigins[sk] || [])
        .map(normalizePrefName)
        .filter((p) => Boolean(PREF_COORDS[p]))
        .slice(0, 2);
    }

    return {
      cropName,
      matchedMarketItem: hit ? hit.matchedName : "",
      dailySeries,
      isWarmSeason: Boolean(modelEntry?.model.isWarmSeason),
      originsUsed,
    };
  });

  // 必要な都道府県の気象データを重複なく並列取得（最大12県）
  const uniquePrefs: string[] = [];
  for (const cp of cropPreps) {
    for (const pref of cp.originsUsed) {
      if (!uniquePrefs.includes(pref)) uniquePrefs.push(pref);
    }
  }
  const fetchPrefs = uniquePrefs.slice(0, 12);
  const weatherDailyByPref = new Map<string, Record<string, unknown[]> | null>();
  await Promise.all(
    fetchPrefs.map(async (pref) => {
      const coord = PREF_COORDS[pref];
      if (!coord) return;
      const daily = await fetchWeatherDailyForCoord(coord.lat, coord.lng);
      weatherDailyByPref.set(pref, daily);
    }),
  );

  // fallbackLocation 気象（主産地が取れない場合のみ）
  let fallbackDaily: Record<string, unknown[]> | null = null;
  let fallbackFetched = false;

  const evaluations: MarketCropEvaluation[] = [];
  for (const cp of cropPreps) {
    let bestRisk: OriginWeatherRisk | null = null;
    for (const pref of cp.originsUsed) {
      const daily = weatherDailyByPref.get(pref);
      if (!daily) continue;
      const risk = computeWeatherRiskFromDaily(pref, daily, cp.isWarmSeason);
      if (!bestRisk || risk.impactPct > bestRisk.impactPct) {
        bestRisk = risk;
      }
    }
    if (!bestRisk && fallbackLocation && Number.isFinite(fallbackLocation.lat) && Number.isFinite(fallbackLocation.lng)) {
      if (!fallbackFetched) {
        fallbackFetched = true;
        fallbackDaily = await fetchWeatherDailyForCoord(fallbackLocation.lat, fallbackLocation.lng);
      }
      if (fallbackDaily) {
        bestRisk = computeWeatherRiskFromDaily(fallbackLocation.label || "農園付近", fallbackDaily, cp.isWarmSeason);
      }
    }

    evaluations.push(
      scoreCropPriceSurge({
        cropName: cp.cropName,
        targetDate,
        dailySeries: cp.dailySeries,
        matchedMarketItem: cp.matchedMarketItem,
        originsUsed: cp.originsUsed,
        weatherRisk: bestRisk,
        minRisePct: rule.condition.minRisePct,
        requireWeatherFactor: rule.condition.requireWeatherFactor,
      }),
    );
  }

  evaluations.sort((a, b) => {
    if (a.matched !== b.matched) return a.matched ? -1 : 1;
    return b.expectedRisePct - a.expectedRisePct;
  });

  const matchedCrops = evaluations.filter((c) => c.matched);
  const matched = matchedCrops.length > 0;
  let reasonText = "";
  if (matched) {
    const topTxt = matchedCrops
      .slice(0, 3)
      .map((c) => `${c.cropName}(+${c.expectedRisePct}%)`)
      .join("・");
    reasonText = `${matchedCrops.length}品目が値上がり予測基準(+${rule.condition.minRisePct}%以上)に到達: ${topTxt}`;
  } else {
    const top = evaluations[0];
    reasonText = top
      ? `基準(+${rule.condition.minRisePct}%以上)到達品目なし（最高: ${top.cropName} ${top.expectedRisePct >= 0 ? "+" : ""}${top.expectedRisePct}%）`
      : "判定対象データがありません";
  }

  return {
    targetDate,
    market,
    latestMarketDate,
    minRisePct: rule.condition.minRisePct,
    requireWeatherFactor: rule.condition.requireWeatherFactor,
    crops: evaluations,
    matchedCrops,
    matched,
    reasonText,
  };
}

export function composeMarketSurgeContent(
  orgName: string,
  market: ResolvedMarket,
  targetCrops: MarketCropEvaluation[],
  minRisePct: number,
  latestMarketDate: string,
) {
  const topList = targetCrops.slice(0, 5);
  const headNames = topList.slice(0, 2).map((c) => `${c.cropName}+${c.expectedRisePct}%`).join("・");
  const extraCount = targetCrops.length > 2 ? ` 他${targetCrops.length - 2}品目` : "";
  const title = `📈【値上がり予測】${headNames}${extraCount}`;

  const cropLines = topList.map((c) => {
    const reasonStr = c.reasons.length ? `［${c.reasons.join(" / ")}］` : "";
    return `・${c.cropName}: ${c.anchorPerKg}円 → 予想${c.predictedMidPerKg}円/kg（+${c.expectedRisePct}%）${reasonStr}`;
  });
  if (targetCrops.length > 5) {
    cropLines.push(`・ほか ${targetCrops.length - 5}品目`);
  }

  const metaLine = `対象市場: ${market.label}` +
    (latestMarketDate ? `（最新相場日: ${latestMarketDate}）` : "") +
    ` ／ 基準: +${minRisePct}%以上`;

  const inAppBody = [...cropLines, metaLine].join("\n");
  const pushBody = `${topList.map((c) => `${c.cropName}+${c.expectedRisePct}%`).join("、")}｜${market.label}`;
  const emailSubject = `【情熱MAP】${orgName ? `${orgName} ` : ""}${title}`;
  const emailText = [
    `${orgName || "情熱MAP"} 相場値上がり予測アラート`,
    "",
    "天候（主産地リスク）と市場データ（価格推移・入荷量・季節指数）から、直近で値上がりが予想される品目を検知しました。",
    "",
    ...cropLines,
    "",
    metaLine,
    "",
    "出荷計画や価格交渉・収穫タイミングのご判断にお役立てください。",
    "※通知する作物・上昇率基準・時刻は情熱MAPの「🔔 通知設定」から変更できます。",
  ].join("\n");

  return {
    title,
    inAppBody,
    pushBody,
    emailSubject,
    emailText,
  };
}
