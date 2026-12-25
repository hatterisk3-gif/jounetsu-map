/**
 * 情熱MAP 多品目栽培計画（圃場別ガント）モード (cultivation-multi.js)
 * - 圃場・畝ごとの多品目栽培計画表（畝縦結合・科目・連作年数・適正pH・光・株間・数量・月別ガント）
 * - 直接ドラッグ描画／詳細ダイアログ／連作・pH診断／地図から圃場選択＆畝CAD連携／印刷・CSV／クラウド保存
 */
(function (global) {
  'use strict';

  var DRAFT_STORAGE_KEY = 'pm_multi_crop_draft_v1';

  var FAMILY_COLORS = {
    'アブラナ': { bg: '#FFF59D', fg: '#333300' },
    'ナス': { bg: '#D1C4E9', fg: '#2E1A47' },
    'ウリ': { bg: '#FFAB91', fg: '#4E1C0A' },
    'マメ': { bg: '#A5D6A7', fg: '#1B3E1D' },
    'ユリ': { bg: '#80DEEA', fg: '#003D47' },
    'キク': { bg: '#FFCC80', fg: '#4A2B00' },
    'アカザ': { bg: '#DCE775', fg: '#333A00' },
    'ヒユ': { bg: '#DCE775', fg: '#333A00' },
    'セリ': { bg: '#CFD8DC', fg: '#263238' },
    'イネ': { bg: '#E0E0E0', fg: '#212121' },
    'サトイモ': { bg: '#E6EE9C', fg: '#333A00' },
    'ヒルガオ': { bg: '#F5F5F5', fg: '#333333' },
    'ヤマノイモ': { bg: '#EFEBE9', fg: '#3E2723' },
    'アオイ': { bg: '#C8E6C9', fg: '#1B5E20' },
    'シソ': { bg: '#DCEDC8', fg: '#33691E' },
    'ウコギ': { bg: '#B2DFDB', fg: '#004D40' },
    'バラ': { bg: '#F8BBD0', fg: '#880E4F' },
    'ショウガ': { bg: '#FFE0B2', fg: '#E65100' },
    'ハス': { bg: '#B3E5FC', fg: '#01579B' },
    'ツルナ': { bg: '#C5E1A5', fg: '#33691E' },
    'その他': { bg: '#F1F5F9', fg: '#334155' }
  };

  var CROP_PRESETS = [
    { name: 'キャベツ', family: 'アブラナ', rotation: '2〜3', ph: '5.5~7.0', light: '', spacing: 0.6, defaultTimeline: { growStart: 3.0, growEnd: 3.7, growDot: 'blue', harvestStart: 3.0, harvestEnd: 3.9 } },
    { name: 'ハクサイ', family: 'アブラナ', rotation: '2〜3', ph: '5.0~7.0', light: '○', spacing: 0.6, defaultTimeline: { growStart: 8.6, growEnd: 11.1, growDot: 'blue', harvestStart: 11.1, harvestEnd: 11.95 } },
    { name: 'ブロッコリー', family: 'アブラナ', rotation: '2〜3', ph: '5.5~7.0', light: '○', spacing: 0.45, defaultTimeline: { growStart: 3.7, growEnd: 5.7, growDot: 'blue', harvestStart: 5.7, harvestEnd: 7.1 } },
    { name: 'プチベール', family: 'アブラナ', rotation: '2〜3', ph: '6.0~6.5', light: '', spacing: 0.45, defaultTimeline: { growStart: 8.0, growEnd: 11.1, growDot: 'blue', harvestStart: 11.1, harvestEnd: 12.99 } },
    { name: 'カブ', family: 'アブラナ', rotation: '1', ph: '5.5~7.0', light: '○', spacing: 0.15, defaultTimeline: { sowStart: 8.85, sowEnd: 9.0, sowDot: 'blue', growStart: 9.0, growEnd: 10.6, growDot: 'none', harvestStart: 10.6, harvestEnd: 12.99 } },
    { name: 'コマツナ', family: 'アブラナ', rotation: '1', ph: '5.2~6.5', light: '○', spacing: 0.15, defaultTimeline: { sowStart: 10.75, sowEnd: 11.15, sowDot: 'red', growStart: 11.15, growEnd: 12.99, growDot: 'none' } },
    { name: 'アスパラナ', family: 'アブラナ', rotation: '1', ph: '6.0~6.5', light: '', spacing: 0.15, defaultTimeline: { growStart: 4.55, growEnd: 5.5, growDot: 'blue', harvestStart: 5.5, harvestEnd: 6.5 } },
    { name: 'ダイコン', family: 'アブラナ', rotation: '1〜2', ph: '5.5~6.8', light: '', spacing: 0.25, defaultTimeline: { sowStart: 9.0, sowEnd: 9.2, sowDot: 'red', growStart: 9.2, growEnd: 11.0, growDot: 'none', harvestStart: 11.0, harvestEnd: 12.5 } },
    { name: 'カリフラワー', family: 'アブラナ', rotation: '2〜3', ph: '5.5~7.0', light: '○', spacing: 0.45, defaultTimeline: { growStart: 8.5, growEnd: 10.8, growDot: 'blue', harvestStart: 10.8, harvestEnd: 12.2 } },
    { name: 'ミズナ', family: 'アブラナ', rotation: '1', ph: '5.5~6.8', light: '', spacing: 0.15, defaultTimeline: { sowStart: 9.3, sowEnd: 9.5, sowDot: 'red', growStart: 9.5, growEnd: 10.8, growDot: 'none', harvestStart: 10.8, harvestEnd: 12.2 } },
    { name: 'チンゲンサイ', family: 'アブラナ', rotation: '1', ph: '6.0~6.8', light: '', spacing: 0.15, defaultTimeline: { sowStart: 9.0, sowEnd: 9.2, sowDot: 'red', growStart: 9.2, growEnd: 10.3, growDot: 'none', harvestStart: 10.3, harvestEnd: 11.5 } },
    { name: 'ケール', family: 'アブラナ', rotation: '2〜3', ph: '6.0~6.8', light: '', spacing: 0.45, defaultTimeline: { growStart: 4.0, growEnd: 5.8, growDot: 'blue', harvestStart: 5.8, harvestEnd: 10.5 } },
    { name: 'ナバナ', family: 'アブラナ', rotation: '1', ph: '6.0~6.5', light: '', spacing: 0.3, defaultTimeline: { growStart: 9.5, growEnd: 12.5, growDot: 'blue', harvestStart: 3.0, harvestEnd: 4.5 } },

    { name: 'ナス', family: 'ナス', rotation: '5', ph: '6.0~7.3', light: '×', spacing: 0.6, defaultTimeline: { growStart: 5.65, growEnd: 6.4, growDot: 'blue', harvestStart: 6.4, harvestEnd: 10.95 } },
    { name: 'ミニトマト', family: 'ナス', rotation: '5', ph: '6.0~7.0', light: '×', spacing: 0.5, defaultTimeline: { growStart: 5.5, growEnd: 6.95, growDot: 'blue', harvestStart: 6.95, harvestEnd: 8.95 } },
    { name: 'トマト', family: 'ナス', rotation: '5', ph: '6.0~7.0', light: '×', spacing: 0.5, defaultTimeline: { growStart: 5.5, growEnd: 6.95, growDot: 'blue', harvestStart: 6.95, harvestEnd: 8.95 } },
    { name: 'トウガラシ', family: 'ナス', rotation: '5', ph: '5.5~6.7', light: '×', spacing: 0.5, defaultTimeline: { growStart: 5.5, growEnd: 6.55, growDot: 'blue', harvestStart: 6.55, harvestEnd: 10.95 } },
    { name: 'ピーマン', family: 'ナス', rotation: '4〜5', ph: '6.0~6.8', light: '×', spacing: 0.5, defaultTimeline: { growStart: 5.3, growEnd: 6.4, growDot: 'blue', harvestStart: 6.4, harvestEnd: 10.5 } },
    { name: 'ジャガイモ', family: 'ナス', rotation: '2〜3', ph: '5.0~6.0', light: '', spacing: 0.3, defaultTimeline: { sowStart: 8.2, sowEnd: 8.9, sowDot: 'red', growStart: 8.9, growEnd: 12.1, growDot: 'blue', harvestStart: 12.1, harvestEnd: 12.99 } },

    { name: 'ズッキーニ', family: 'ウリ', rotation: '0', ph: '6.0~6.5', light: '', spacing: 0.6, defaultTimeline: { sowStart: 4.0, sowEnd: 4.85, sowDot: 'red', growStart: 4.85, growEnd: 6.45, growDot: 'blue', harvestStart: 6.45, harvestEnd: 8.45 } },
    { name: 'スイカ', family: 'ウリ', rotation: '5', ph: '5.0~6.8', light: '×', spacing: 1, defaultTimeline: { growStart: 5.45, growEnd: 7.65, growDot: 'blue', harvestStart: 7.65, harvestEnd: 8.6 } },
    { name: 'キュウリ', family: 'ウリ', rotation: '5', ph: '5.5~7.2', light: '×', spacing: 0.5, defaultTimeline: { growStart: 5.55, growEnd: 6.0, growDot: 'blue', harvestStart: 6.0, harvestEnd: 8.45 } },
    { name: 'ニガウリ', family: 'ウリ', rotation: '1', ph: '6.0~7.5', light: '', spacing: 0.5, defaultTimeline: { sowStart: 5.0, sowEnd: 5.85, sowDot: 'red', growStart: 5.85, growEnd: 7.5, growDot: 'blue', harvestStart: 7.5, harvestEnd: 9.9 } },
    { name: 'ゴーヤ', family: 'ウリ', rotation: '1', ph: '6.0~7.0', light: '', spacing: 0.5, defaultTimeline: { sowStart: 5.0, sowEnd: 5.85, sowDot: 'red', growStart: 5.85, growEnd: 7.5, growDot: 'blue', harvestStart: 7.5, harvestEnd: 9.9 } },
    { name: 'シロウリ', family: 'ウリ', rotation: '5', ph: '6.0~6.5', light: '×', spacing: 0.5, defaultTimeline: { sowStart: 7.05, sowEnd: 7.5, sowDot: 'red', growStart: 7.5, growEnd: 8.4, growDot: 'none', harvestStart: 8.4, harvestEnd: 8.95 } },
    { name: 'カボチャ', family: 'ウリ', rotation: '2〜3', ph: '5.5~6.8', light: '×', spacing: 0.8, defaultTimeline: { sowStart: 4.3, growStart: 5.0, growEnd: 7.5, growDot: 'blue', harvestStart: 7.5, harvestEnd: 8.8 } },

    { name: 'エンドウマメ', family: 'マメ', rotation: '5', ph: '6.0~7.0', light: '', spacing: 0.3, defaultTimeline: { growStart: 3.0, growEnd: 5.0, growDot: 'none', harvestStart: 5.0, harvestEnd: 6.5 } },
    { name: 'インゲンマメ', family: 'マメ', rotation: '2〜3', ph: '5.5~6.8', light: '○', spacing: 0.3, defaultTimeline: { sowStart: 4.0, sowEnd: 4.65, sowDot: 'red', growStart: 4.65, growEnd: 5.5, growDot: 'blue', harvestStart: 5.5, harvestEnd: 7.5 } },
    { name: 'ラッカセイ', family: 'マメ', rotation: '2〜3', ph: '5.0~6.6', light: '', spacing: 0.3, defaultTimeline: { sowStart: 5.0, sowEnd: 5.75, sowDot: 'red', growStart: 5.75, growEnd: 10.45, growDot: 'blue', harvestStart: 10.45, harvestEnd: 10.65 } },
    { name: 'エダマメ', family: 'マメ', rotation: '2〜3', ph: '6.0~6.5', light: '', spacing: 0.25, defaultTimeline: { sowStart: 5.0, sowEnd: 5.4, sowDot: 'red', growStart: 5.4, growEnd: 7.7, growDot: 'blue', harvestStart: 7.7, harvestEnd: 8.5 } },
    { name: 'ソラマメ', family: 'マメ', rotation: '4〜5', ph: '6.0~6.8', light: '', spacing: 0.4, defaultTimeline: { sowStart: 10.5, sowEnd: 11.2, sowDot: 'red', growStart: 11.2, growEnd: 12.99, growDot: 'blue' } },

    { name: 'ニンニク', family: 'ユリ', rotation: '0', ph: '6.0~6.5', light: '', spacing: 0.15, defaultTimeline: { growStart: 11.3, growEnd: 12.99, growDot: 'none', extraMarks: [{ pos: 10.65, color: 'blue' }] } },
    { name: 'タマネギ', family: 'ユリ', rotation: '0', ph: '6.0~7.8', light: '×', spacing: 0.15, defaultTimeline: { growStart: 3.0, growEnd: 4.5, growDot: 'none', harvestStart: 4.5, harvestEnd: 6.1 } },
    { name: 'ネギ', family: 'ユリ', rotation: '0', ph: '5.7~7.4', light: '×', spacing: 0.15, defaultTimeline: { growStart: 4.0, growEnd: 10.0, growDot: 'blue', harvestStart: 10.0, harvestEnd: 12.99 } },
    { name: 'アスパラガス', family: 'ユリ', rotation: '0', ph: '5.8~7.0', light: '', spacing: 0.5, defaultTimeline: { growStart: 3.7, growEnd: 9.85, growDot: 'none' } },
    { name: 'ラッキョウ', family: 'ユリ', rotation: '0', ph: '5.5~6.5', light: '', spacing: 0.15, defaultTimeline: { growStart: 8.8, growEnd: 12.99, growDot: 'blue' } },

    { name: 'レタス', family: 'キク', rotation: '1', ph: '6.0~7.0', light: '○', spacing: 0.6, defaultTimeline: { growStart: 3.7, growEnd: 5.0, growDot: 'blue', harvestStart: 5.0, harvestEnd: 6.0 } },
    { name: 'シュンギク', family: 'キク', rotation: '1', ph: '5.5~6.8', light: '○', spacing: 0.15, defaultTimeline: { sowStart: 9.3, sowEnd: 9.6, sowDot: 'red', growStart: 9.6, growEnd: 11.0, growDot: 'none', harvestStart: 11.0, harvestEnd: 12.5 } },
    { name: 'ゴボウ', family: 'キク', rotation: '2〜3', ph: '6.0~6.8', light: '○', spacing: 0.15, defaultTimeline: { sowStart: 4.2, sowEnd: 4.6, sowDot: 'red', growStart: 4.6, growEnd: 9.0, growDot: 'none', harvestStart: 9.0, harvestEnd: 11.5 } },

    { name: 'ホウレンソウ', family: 'アカザ', rotation: '0', ph: '6.0~8.2', light: '×', spacing: 0.15, defaultTimeline: { growStart: 3.0, growEnd: 4.3, growDot: 'none', harvestStart: 3.0, harvestEnd: 4.3 } },

    { name: 'ニンジン', family: 'セリ', rotation: '0', ph: '5.5~7.0', light: '○', spacing: 0.15, defaultTimeline: { sowStart: 8.2, sowEnd: 8.65, sowDot: 'red', growStart: 8.65, growEnd: 11.0, growDot: 'none', harvestStart: 11.0, harvestEnd: 12.99 } },
    { name: 'パセリ', family: 'セリ', rotation: '2〜3', ph: '6.0~6.8', light: '○', spacing: 0.3, defaultTimeline: { growStart: 4.5, growEnd: 6.0, growDot: 'blue', harvestStart: 6.0, harvestEnd: 11.5 } },

    { name: 'トウモロコシ', family: 'イネ', rotation: '0', ph: '5.0~7.5', light: '', spacing: 0.3, defaultTimeline: { sowStart: 5.0, sowEnd: 5.65, sowDot: 'red', growStart: 5.65, growEnd: 7.45, growDot: 'none', harvestStart: 7.45, harvestEnd: 7.9 } },
    { name: 'サトイモ', family: 'サトイモ', rotation: '2〜3', ph: '6.0~6.5', light: '', spacing: 0.4, defaultTimeline: { sowStart: 4.95, sowEnd: 6.0, sowDot: 'blue', growStart: 6.0, growEnd: 10.35, growDot: 'none', harvestStart: 10.35, harvestEnd: 10.65 } },
    { name: 'サツマイモ', family: 'ヒルガオ', rotation: '0', ph: '5.5~6.0', light: '', spacing: 0.3, defaultTimeline: { growStart: 6.1, growEnd: 9.45, growDot: 'blue', harvestStart: 9.45, harvestEnd: 10.6 } },
    { name: 'ムカゴ', family: 'ヤマノイモ', rotation: '2〜3', ph: '6.0~6.5', light: '', spacing: 1, defaultTimeline: { growStart: 5.0, growEnd: 10.0, growDot: 'none', harvestStart: 10.0, harvestEnd: 10.95 } },
    { name: 'オクラ', family: 'アオイ', rotation: '0', ph: '6.0~6.5', light: '', spacing: 0.3, defaultTimeline: { sowStart: 5.75, sowEnd: 6.15, sowDot: 'red', growStart: 6.15, growEnd: 8.0, growDot: 'none', harvestStart: 8.0, harvestEnd: 10.95 } },
    { name: 'シソ', family: 'シソ', rotation: '0', ph: '5.5~7.0', light: '○', spacing: 0.15, defaultTimeline: { sowStart: 3.7, sowEnd: 4.45, sowDot: 'red', growStart: 4.45, growEnd: 6.5, growDot: 'blue', harvestStart: 6.5, harvestEnd: 8.95 } },
    { name: 'ウド', family: 'ウコギ', rotation: '2〜3', ph: '6.0~6.5', light: '', spacing: 0.6, defaultTimeline: { harvestStart: 5.0, harvestEnd: 5.55 } },
    { name: 'イチゴ', family: 'バラ', rotation: '3〜4', ph: '5.5~6.5', light: '', spacing: 0.3, defaultTimeline: { growStart: 10.0, growEnd: 12.99, growDot: 'blue' } },
    { name: 'ショウガ', family: 'ショウガ', rotation: '3〜4', ph: '5.8~6.5', light: '', spacing: 0.3, defaultTimeline: { growStart: 5.0, growEnd: 9.8, growDot: 'blue', harvestStart: 9.8, harvestEnd: 11.2 } },
    { name: 'モロヘイヤ', family: 'アオイ', rotation: '0', ph: '6.0~6.8', light: '○', spacing: 0.4, defaultTimeline: { sowStart: 4.8, sowEnd: 5.5, sowDot: 'red', growStart: 5.5, growEnd: 7.0, growDot: 'blue', harvestStart: 7.0, harvestEnd: 10.0 } }
  ];

  var QUICK_ANNOTATIONS = ['寒冷紗', '不織布', '棚', 'P', 'P棚', '苗', '時間差', 'トンネル', 'マルチ', '茎', '赤シソ', 'ナリブシ', 'サトイモ'];

  var QUICK_CROP_NAMES = [
    'キャベツ', 'ブロッコリー', 'ネギ', 'レタス', 'トマト', 'ミニトマト',
    'ナス', 'キュウリ', 'ピーマン', 'ダイコン', 'ニンジン', 'ジャガイモ',
    'ホウレンソウ', 'コマツナ', 'エダマメ', 'トウモロコシ', 'タマネギ', 'ズッキーニ'
  ];

  var TOOL_HINTS = {
    select: '行をクリックすると詳細編集ダイアログを開きます（畝列のクリックで畝番号・畝長を編集できます）',
    sow: 'タイムライン上を左右にドラッグして「🔴 播種・育苗（点線）」を描画します',
    grow: 'タイムライン上を左右にドラッグして「🔵 定植・生育（茶色実線）」を描画します',
    harvest: 'タイムライン上を左右にドラッグして「🟢 収穫期間（緑太バー）」を描画します',
    dot_red: 'クリックした位置に「🔴 時間差・播種マーカー」を追加します',
    dot_blue: 'クリックした位置に「🔵 時間差・定植マーカー」を追加します',
    note: 'クリックした位置に「🏷️ 注釈ラベル（寒冷紗・不織布・棚・Pなど）」を配置します',
    erase: 'クリックした位置付近の注釈・マーカー・区間バーを消去します'
  };

  var state = {
    plan: null,
    viewMode: 'gantt',
    mobileView: 'cards',
    mobileDrawerOpen: false,
    lastIsMobile: false,
    activeTool: 'select',
    dirty: false,
    comparePlan: null,
    comparePlansCache: [],
    cachedDekadTemps: null,
    cachedTempLoc: '',
    editingRowIndex: -1,
    editingRidgeNo: '',
    editingWorkCellKey: '',
    pendingNoteRowIndex: -1,
    pendingNotePos: null,
    drag: null,
    domReady: false
  };

  function isMobileViewport() {
    return (typeof global.innerWidth === 'number' ? global.innerWidth : 1024) <= 768;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function genId(prefix) {
    return (prefix || 'mc') + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  }

  function findCropPresetExact(cropName) {
    var s = String(cropName || '').trim();
    if (!s) return null;
    for (var i = 0; i < CROP_PRESETS.length; i++) {
      if (CROP_PRESETS[i].name === s) return CROP_PRESETS[i];
    }
    return null;
  }

  function findCropPreset(cropName) {
    var exact = findCropPresetExact(cropName);
    if (exact) return exact;
    var s = String(cropName || '').trim();
    if (!s) return null;
    for (var j = 0; j < CROP_PRESETS.length; j++) {
      if (s.indexOf(CROP_PRESETS[j].name) === 0 || CROP_PRESETS[j].name.indexOf(s) === 0) {
        return CROP_PRESETS[j];
      }
    }
    return null;
  }

  function getFamilyStyle(family) {
    var f = String(family || '').trim();
    if (!f) return { bg: '#ffffff', fg: '#111111' };
    var keys = Object.keys(FAMILY_COLORS);
    for (var i = 0; i < keys.length; i++) {
      if (f === keys[i] || f.indexOf(keys[i]) === 0) {
        return FAMILY_COLORS[keys[i]];
      }
    }
    return FAMILY_COLORS['その他'];
  }

  function parseRotationYears(rotationStr) {
    var s = String(rotationStr == null ? '' : rotationStr).trim();
    if (!s || s === '0') return 0;
    var nums = s.match(/\d+/g);
    if (!nums || !nums.length) return 0;
    var maxN = 0;
    nums.forEach(function (n) {
      var v = parseInt(n, 10);
      if (isFinite(v) && v > maxN) maxN = v;
    });
    return maxN;
  }

  function getRotationStyle(rotationStr) {
    var yrs = parseRotationYears(rotationStr);
    if (yrs >= 4) return { bg: '#FF1744', fg: '#111111' };
    if (yrs >= 2) return { bg: '#FF8A8A', fg: '#111111' };
    if (yrs >= 1) return { bg: '#FFF9C4', fg: '#111111' };
    return { bg: '#ffffff', fg: '#111111' };
  }

  function parsePhRange(phStr) {
    var s = String(phStr || '').trim();
    if (!s) return null;
    var m = s.match(/(\d+(?:\.\d+)?)\s*[~〜\-]\s*(\d+(?:\.\d+)?)/);
    if (m) {
      var lo = parseFloat(m[1]);
      var hi = parseFloat(m[2]);
      if (isFinite(lo) && isFinite(hi)) return { min: Math.min(lo, hi), max: Math.max(lo, hi) };
    }
    var single = s.match(/(\d+(?:\.\d+)?)/);
    if (single) {
      var v = parseFloat(single[1]);
      if (isFinite(v)) return { min: v, max: v };
    }
    return null;
  }

  function compareRidgeKeys(a, b) {
    var sa = String(a == null ? '' : a).trim();
    var sb = String(b == null ? '' : b).trim();
    var na = parseFloat(sa);
    var nb = parseFloat(sb);
    var aNum = /^-?\d+(\.\d+)?$/.test(sa) && isFinite(na);
    var bNum = /^-?\d+(\.\d+)?$/.test(sb) && isFinite(nb);
    if (aNum && bNum) return na - nb;
    if (aNum) return -1;
    if (bNum) return 1;
    return sa.localeCompare(sb, 'ja');
  }

  function createDefaultWorkPlan() {
    return {
      title: '',
      showPrep: true,
      showCare: true,
      showHarvestStart: true,
      showRidgeNums: false,
      showTemps: true,
      customItems: {},
      hiddenAutoKeys: [],
      weatherNotes: {},
      tempOverrides: {}
    };
  }

  function ensureWorkPlanStruct(plan) {
    if (!plan) return createDefaultWorkPlan();
    var src = (plan.workPlan && typeof plan.workPlan === 'object') ? plan.workPlan : {};
    var wp = {
      title: String(src.title || ''),
      showPrep: src.showPrep !== false,
      showCare: src.showCare !== false,
      showHarvestStart: src.showHarvestStart !== false,
      showRidgeNums: src.showRidgeNums === true,
      showTemps: src.showTemps !== false,
      customItems: (src.customItems && typeof src.customItems === 'object') ? src.customItems : {},
      hiddenAutoKeys: Array.isArray(src.hiddenAutoKeys) ? src.hiddenAutoKeys : [],
      weatherNotes: (src.weatherNotes && typeof src.weatherNotes === 'object') ? src.weatherNotes : {},
      tempOverrides: (src.tempOverrides && typeof src.tempOverrides === 'object') ? src.tempOverrides : {}
    };
    plan.workPlan = wp;
    return wp;
  }

  function createEmptyPlan(opts) {
    opts = opts || {};
    var curYear = String(opts.fiscalYear || new Date().getFullYear());
    return {
      id: '',
      settingKey: '',
      title: opts.title || (curYear + '年 多品目栽培計画'),
      fiscalYear: curYear,
      location: opts.location || '',
      fieldId: opts.fieldId || '',
      fieldName: opts.fieldName || '',
      startMonth: 1,
      endMonth: 12,
      monthSpan: 12,
      ridgeMeta: opts.ridgeMeta ? Object.assign({}, opts.ridgeMeta) : {},
      rows: Array.isArray(opts.rows) ? opts.rows : [],
      workPlan: createDefaultWorkPlan(),
      memo: '',
      createdAt: '',
      updatedAt: '',
      updatedBy: ''
    };
  }

  function clonePlan(p) {
    return JSON.parse(JSON.stringify(p || createEmptyPlan()));
  }

  function normalizeRow(r, idx) {
    r = (r && typeof r === 'object') ? r : {};
    return {
      id: String(r.id || genId('mcr')),
      ridgeNo: String(r.ridgeNo == null ? '1' : r.ridgeNo).trim() || '1',
      crop: String(r.crop || '').trim(),
      variety: String(r.variety || '').trim(),
      family: String(r.family || '').trim(),
      rotation: String(r.rotation == null ? '' : r.rotation).trim(),
      ph: String(r.ph || '').trim(),
      light: (r.light === '○' || r.light === '×') ? r.light : '',
      spacing: r.spacing === '' || r.spacing == null ? '' : r.spacing,
      rowLines: r.rowLines === '' || r.rowLines == null ? '' : r.rowLines,
      quantity: r.quantity === '' || r.quantity == null ? '' : r.quantity,
      sowStart: r.sowStart != null && r.sowStart !== '' ? Number(r.sowStart) : null,
      sowEnd: r.sowEnd != null && r.sowEnd !== '' ? Number(r.sowEnd) : null,
      sowDot: r.sowDot || 'red',
      growStart: r.growStart != null && r.growStart !== '' ? Number(r.growStart) : null,
      growEnd: r.growEnd != null && r.growEnd !== '' ? Number(r.growEnd) : null,
      growDot: r.growDot || 'blue',
      harvestStart: r.harvestStart != null && r.harvestStart !== '' ? Number(r.harvestStart) : null,
      harvestEnd: r.harvestEnd != null && r.harvestEnd !== '' ? Number(r.harvestEnd) : null,
      extraMarks: Array.isArray(r.extraMarks) ? r.extraMarks.map(function (m) {
        return { pos: Number(m.pos), color: m.color === 'red' ? 'red' : 'blue' };
      }).filter(function (m) { return isFinite(m.pos); }) : [],
      annotations: Array.isArray(r.annotations) ? r.annotations.map(function (a) {
        return { pos: Number(a.pos), text: String(a.text || '').trim() };
      }).filter(function (a) { return isFinite(a.pos) && !!a.text; }) : [],
      memo: String(r.memo || '').trim(),
      sortOrder: isFinite(Number(r.sortOrder)) ? Number(r.sortOrder) : (idx || 0)
    };
  }

  function buildSampleMultiCropPlan() {
    var year = String(new Date().getFullYear());
    var rows = [
      { ridgeNo: '0', crop: 'ムカゴ', family: 'ヤマノイモ', rotation: '2〜3', ph: '6.0~6.5', light: '', spacing: 1, quantity: 3, growStart: 5.0, growEnd: 10.0, growDot: 'none', harvestStart: 10.0, harvestEnd: 10.95 },

      { ridgeNo: '1', crop: 'キャベツ', family: 'アブラナ', rotation: '2〜3', ph: '5.5~7.0', light: '', spacing: 0.6, quantity: 9, harvestStart: 1.0, harvestEnd: 3.95 },
      { ridgeNo: '1', crop: 'サトイモ', family: 'サトイモ', rotation: '2〜3', ph: '6.0~6.5', light: '', spacing: 0.4, quantity: 7, sowStart: 4.95, sowEnd: 6.0, sowDot: 'blue', growStart: 6.0, growEnd: 10.35, growDot: 'none', harvestStart: 10.35, harvestEnd: 10.65 },
      { ridgeNo: '1', crop: 'ニンニク', family: 'ユリ', rotation: '0', ph: '6.0~6.5', light: '', spacing: 0.15, quantity: 85, sowStart: 10.65, sowEnd: 11.3, sowDot: 'blue', growStart: 11.3, growEnd: 12.99, growDot: 'none' },
      { ridgeNo: '1', crop: 'トウモロコシ', family: 'イネ', rotation: '0', ph: '5.0~7.5', light: '', spacing: 0.3, quantity: 18, sowStart: 5.1, sowEnd: 5.6, sowDot: 'red', growStart: 5.6, growEnd: 7.45, growDot: 'none', harvestStart: 7.45, harvestEnd: 7.9 },
      { ridgeNo: '1', crop: 'プチベール', family: 'アブラナ', rotation: '2〜3', ph: '6.0~6.5', light: '', spacing: 0.45, quantity: 9, growStart: 8.0, growEnd: 11.1, growDot: 'blue', harvestStart: 11.1, harvestEnd: 12.99 },

      { ridgeNo: '2', crop: 'ナス', family: 'ナス', rotation: '5', ph: '6.0~7.3', light: '×', spacing: 0.6, quantity: 4, growStart: 5.65, growEnd: 6.4, growDot: 'blue', harvestStart: 6.4, harvestEnd: 10.95 },
      { ridgeNo: '2', crop: 'エンドウマメ', family: 'マメ', rotation: '5', ph: '6.0~7.0', light: '', spacing: 0.3, quantity: 18, growStart: 1.0, growEnd: 5.05, growDot: 'none', harvestStart: 5.05, harvestEnd: 6.35 },
      { ridgeNo: '2', crop: 'キャベツ', family: 'アブラナ', rotation: '2〜3', ph: '5.5~7.0', light: '', spacing: 0.6, quantity: 9, growStart: 9.0, growEnd: 11.1, growDot: 'blue', harvestStart: 11.1, harvestEnd: 12.99, annotations: [{ pos: 8.15, text: '寒冷紗' }] },
      { ridgeNo: '2', crop: 'レタス', family: 'キク', rotation: '1', ph: '6.0~7.0', light: '○', spacing: 0.6, quantity: 9, growStart: 9.1, growEnd: 10.0, growDot: 'blue', harvestStart: 10.0, harvestEnd: 11.45, annotations: [{ pos: 8.15, text: '寒冷紗' }] },

      { ridgeNo: '3', crop: 'オクラ', family: 'アオイ', rotation: '0', ph: '6.0~6.5', light: '', spacing: 0.3, quantity: 21, sowStart: 5.75, sowEnd: 6.15, sowDot: 'red', growStart: 6.15, growEnd: 8.05, growDot: 'none', harvestStart: 8.05, harvestEnd: 10.95 },
      { ridgeNo: '3', crop: 'エンドウマメ', family: 'マメ', rotation: '5', ph: '6.0~7.0', light: '', spacing: 0.3, quantity: 21, sowStart: 10.95, sowEnd: 12.0, sowDot: 'red', growStart: 12.0, growEnd: 12.99, growDot: 'blue', annotations: [{ pos: 10.45, text: 'P' }] },
      { ridgeNo: '3', crop: 'ブロッコリー', family: 'アブラナ', rotation: '2〜3', ph: '5.5~7.0', light: '○', spacing: 0.45, quantity: 7, growStart: 3.7, growEnd: 5.95, growDot: 'blue', harvestStart: 5.95, harvestEnd: 7.4, annotations: [{ pos: 3.05, text: '茎' }] },
      { ridgeNo: '3', crop: 'タマネギ', family: 'ユリ', rotation: '0', ph: '6.0~7.8', light: '×', spacing: 0.01, quantity: 1260, sowStart: 9.15, sowEnd: 11.15, sowDot: 'red', annotations: [{ pos: 8.8, text: '苗' }] },

      { ridgeNo: '4', crop: 'ネギ', family: 'ユリ', rotation: '0', ph: '5.7~7.4', light: '×', spacing: 0.15, quantity: 42, sowStart: 1.0, sowEnd: 4.0, sowDot: 'none' },
      { ridgeNo: '4', crop: 'ズッキーニ', family: 'ウリ', rotation: '0', ph: '6.0~6.5', light: '', spacing: 0.6, quantity: 7, sowStart: 4.0, sowEnd: 5.15, sowDot: 'red', growStart: 5.15, growEnd: 6.45, growDot: 'blue', harvestStart: 6.45, harvestEnd: 8.45, extraMarks: [{ pos: 4.85, color: 'blue' }, { pos: 4.98, color: 'red' }], annotations: [{ pos: 3.45, text: 'P' }, { pos: 5.15, text: '時間差' }] },
      { ridgeNo: '4', crop: 'ハクサイ', family: 'アブラナ', rotation: '2〜3', ph: '5.0~7.0', light: '○', spacing: 0.6, quantity: 26, growStart: 8.65, growEnd: 11.1, growDot: 'blue', harvestStart: 11.1, harvestEnd: 11.95 },
      { ridgeNo: '4', crop: 'シソ', family: 'シソ', rotation: '0', ph: '5.5~7.0', light: '○', spacing: 0.15, quantity: 104, sowStart: 3.7, sowEnd: 4.45, sowDot: 'red', growStart: 4.45, growEnd: 6.5, growDot: 'blue', harvestStart: 6.5, harvestEnd: 8.95, annotations: [{ pos: 3.1, text: '赤シソ' }] },

      { ridgeNo: '5', crop: 'ミニトマト', family: 'ナス', rotation: '5', ph: '6.0~7.0', light: '×', spacing: 0.5, quantity: 8, growStart: 5.5, growEnd: 6.95, growDot: 'blue', harvestStart: 6.95, harvestEnd: 8.95 },
      { ridgeNo: '5', crop: 'トマト', family: 'ナス', rotation: '5', ph: '6.0~7.0', light: '×', spacing: 0.5, quantity: 8, growStart: 5.5, growEnd: 6.95, growDot: 'blue', harvestStart: 6.95, harvestEnd: 8.95 },
      { ridgeNo: '5', crop: 'ネギ', family: 'ユリ', rotation: '0', ph: '5.7~7.4', light: '×', spacing: 0.01, quantity: 312, sowStart: 9.75, sowEnd: 12.99, sowDot: 'red', annotations: [{ pos: 9.25, text: '苗' }] },

      { ridgeNo: '6', crop: 'サツマイモ', family: 'ヒルガオ', rotation: '0', ph: '5.5~6.0', light: '', spacing: 0.3, quantity: 13, growStart: 6.1, growEnd: 9.45, growDot: 'blue', harvestStart: 9.45, harvestEnd: 10.6, annotations: [{ pos: 11.0, text: 'サトイモ' }] },
      { ridgeNo: '6', crop: 'スイカ', family: 'ウリ', rotation: '5', ph: '5.0~6.8', light: '×', spacing: 1, quantity: 4, growStart: 5.45, growEnd: 7.65, growDot: 'blue', harvestStart: 7.65, harvestEnd: 8.6, annotations: [{ pos: 5.1, text: '棚' }] },
      { ridgeNo: '6', crop: 'キャベツ', family: 'アブラナ', rotation: '2〜3', ph: '5.5~7.0', light: '', spacing: 0.6, quantity: 7, growStart: 9.0, growEnd: 11.0, growDot: 'blue', harvestStart: 11.0, harvestEnd: 12.99, annotations: [{ pos: 8.15, text: '寒冷紗' }] },
      { ridgeNo: '6', crop: 'カブ', family: 'アブラナ', rotation: '1', ph: '5.5~7.0', light: '○', spacing: 0.15, quantity: 52, sowStart: 9.0, sowEnd: 9.35, sowDot: 'blue', growStart: 9.35, growEnd: 10.5, growDot: 'none', harvestStart: 10.5, harvestEnd: 12.99, annotations: [{ pos: 8.15, text: '寒冷紗' }] },

      { ridgeNo: '7', crop: 'ブロッコリー', family: 'アブラナ', rotation: '2〜3', ph: '5.5~7.0', light: '○', spacing: 0.45, quantity: 9, growStart: 3.7, growEnd: 5.95, growDot: 'blue', harvestStart: 5.95, harvestEnd: 7.45 },
      { ridgeNo: '7', crop: 'ホウレンソウ', family: 'アカザ', rotation: '0', ph: '6.0~8.2', light: '×', spacing: 0.15, quantity: 104, sowStart: 9.55, sowEnd: 10.1, sowDot: 'red', growStart: 10.1, growEnd: 10.7, growDot: 'none', harvestStart: 10.7, harvestEnd: 11.95 },
      { ridgeNo: '7', crop: 'ネギ', family: 'ユリ', rotation: '0', ph: '5.7~7.4', light: '×', spacing: 0.15, quantity: 104, growStart: 4.0, growEnd: 10.0, growDot: 'blue', harvestStart: 10.0, harvestEnd: 12.99 },

      { ridgeNo: '8', crop: 'コマツナ', family: 'アブラナ', rotation: '1', ph: '5.2~6.5', light: '○', spacing: 0.15, quantity: 208, harvestStart: 1.0, harvestEnd: 4.5 },
      { ridgeNo: '8', crop: 'トウガラシ', family: 'ナス', rotation: '5', ph: '5.5~6.7', light: '×', spacing: 0.5, quantity: 8, growStart: 5.5, growEnd: 6.55, growDot: 'blue', harvestStart: 6.55, harvestEnd: 10.95 },
      { ridgeNo: '8', crop: 'トウモロコシ', family: 'イネ', rotation: '0', ph: '5.0~7.5', light: '', spacing: 0.3, quantity: 26, sowStart: 4.65, sowEnd: 5.15, sowDot: 'red', growStart: 5.15, growEnd: 7.45, growDot: 'none', harvestStart: 7.45, harvestEnd: 7.9 },
      { ridgeNo: '8', crop: 'ブロッコリー', family: 'アブラナ', rotation: '2〜3', ph: '5.5~7.0', light: '○', spacing: 0.45, quantity: 9, growStart: 8.0, growEnd: 10.5, growDot: 'blue', harvestStart: 10.5, harvestEnd: 12.99 },

      { ridgeNo: '9', crop: 'ホウレンソウ', family: 'アカザ', rotation: '0', ph: '6.0~8.2', light: '×', spacing: 0.15, quantity: 104, harvestStart: 1.0, harvestEnd: 4.45 },
      { ridgeNo: '9', crop: 'キュウリ', family: 'ウリ', rotation: '5', ph: '5.5~7.2', light: '×', spacing: 0.5, quantity: 5, growStart: 5.55, growEnd: 6.0, growDot: 'blue', harvestStart: 6.0, harvestEnd: 8.45, annotations: [{ pos: 5.05, text: '棚' }, { pos: 11.0, text: '不織布' }] },
      { ridgeNo: '9', crop: 'インゲンマメ', family: 'マメ', rotation: '2〜3', ph: '5.5~6.8', light: '○', spacing: 0.3, quantity: 7, sowStart: 4.0, sowEnd: 4.65, sowDot: 'red', growStart: 4.65, growEnd: 5.45, growDot: 'blue', harvestStart: 5.45, harvestEnd: 7.5, annotations: [{ pos: 3.1, text: 'P棚' }] },
      { ridgeNo: '9', crop: 'ニガウリ', family: 'ウリ', rotation: '1', ph: '6.0~7.5', light: '', spacing: 0.5, quantity: 2, sowStart: 5.0, sowEnd: 5.95, sowDot: 'red', growStart: 5.95, growEnd: 7.5, growDot: 'blue', harvestStart: 7.5, harvestEnd: 9.9, annotations: [{ pos: 4.5, text: 'P棚' }] },
      { ridgeNo: '9', crop: 'コマツナ', family: 'アブラナ', rotation: '1', ph: '5.2~6.5', light: '○', spacing: 0.15, quantity: 208, sowStart: 10.7, sowEnd: 11.15, sowDot: 'red', growStart: 11.15, growEnd: 12.99, growDot: 'none' },

      { ridgeNo: '10', crop: 'タマネギ', family: 'ユリ', rotation: '0', ph: '6.0~7.8', light: '×', spacing: 0.15, quantity: 208, growStart: 1.0, growEnd: 4.5, growDot: 'none', harvestStart: 4.5, harvestEnd: 6.1 },
      { ridgeNo: '10', crop: 'キュウリ', family: 'ウリ', rotation: '5', ph: '5.5~7.2', light: '×', spacing: 0.5, quantity: 4, growStart: 6.45, growEnd: 7.0, growDot: 'blue', harvestStart: 7.0, harvestEnd: 9.45 },
      { ridgeNo: '10', crop: 'インゲンマメ', family: 'マメ', rotation: '2〜3', ph: '5.5~6.8', light: '○', spacing: 0.3, quantity: 7, sowStart: 5.95, sowEnd: 6.65, sowDot: 'red', growStart: 6.65, growEnd: 8.0, growDot: 'none', harvestStart: 8.0, harvestEnd: 9.95, annotations: [{ pos: 3.1, text: 'ナリブシ' }, { pos: 5.05, text: '棚' }] },
      { ridgeNo: '10', crop: 'ニガウリ', family: 'ウリ', rotation: '1', ph: '6.0~7.5', light: '', spacing: 0.5, quantity: 2, sowStart: 5.5, sowEnd: 6.45, sowDot: 'red', growStart: 6.45, growEnd: 8.5, growDot: 'blue', harvestStart: 8.5, harvestEnd: 10.45, annotations: [{ pos: 5.1, text: 'P棚' }] },
      { ridgeNo: '10', crop: 'ホウレンソウ', family: 'アカザ', rotation: '0', ph: '6.0~8.2', light: '×', spacing: 0.15, quantity: 208, sowStart: 10.75, sowEnd: 11.4, sowDot: 'red', growStart: 11.4, growEnd: 12.99, growDot: 'none' },

      { ridgeNo: '11', crop: 'タマネギ', family: 'ユリ', rotation: '0', ph: '6.0~7.8', light: '×', spacing: 0.15, quantity: 208, growStart: 1.0, growEnd: 6.0, growDot: 'none', harvestStart: 6.0, harvestEnd: 6.2 },
      { ridgeNo: '11', crop: 'シロウリ', family: 'ウリ', rotation: '5', ph: '6.0~6.5', light: '×', spacing: 0.5, quantity: 16, sowStart: 7.05, sowEnd: 7.5, sowDot: 'red', growStart: 7.5, growEnd: 8.4, growDot: 'none', harvestStart: 8.4, harvestEnd: 8.95 },
      { ridgeNo: '11', crop: 'タマネギ', family: 'ユリ', rotation: '0', ph: '6.0~7.8', light: '×', spacing: 0.15, quantity: 208, growStart: 11.05, growEnd: 12.99, growDot: 'blue' },

      { ridgeNo: '12', crop: 'ニンジン', family: 'セリ', rotation: '0', ph: '5.5~7.0', light: '○', spacing: 0.15, quantity: 208, harvestStart: 1.0, harvestEnd: 4.0 },
      { ridgeNo: '12', crop: 'ラッカセイ', family: 'マメ', rotation: '2〜3', ph: '5.0~6.6', light: '', spacing: 0.3, quantity: 52, sowStart: 5.0, sowEnd: 5.75, sowDot: 'red', growStart: 5.75, growEnd: 10.4, growDot: 'blue', harvestStart: 10.4, harvestEnd: 10.65 },
      { ridgeNo: '12', crop: 'タマネギ', family: 'ユリ', rotation: '0', ph: '6.0~7.8', light: '×', spacing: 0.15, quantity: 208, growStart: 11.05, growEnd: 12.99, growDot: 'blue' },

      { ridgeNo: '13', crop: 'キャベツ', family: 'アブラナ', rotation: '2〜3', ph: '5.5~7.0', light: '', spacing: 0.6, quantity: 13, growStart: 3.7, growEnd: 6.0, growDot: 'blue', harvestStart: 6.0, harvestEnd: 6.95 },
      { ridgeNo: '13', crop: 'レタス', family: 'キク', rotation: '1', ph: '6.0~7.0', light: '○', spacing: 0.6, quantity: 13, growStart: 3.7, growEnd: 5.0, growDot: 'blue', harvestStart: 5.0, harvestEnd: 6.0 },
      { ridgeNo: '13', crop: 'アスパラナ', family: 'アブラナ', rotation: '1', ph: '6.0~6.5', light: '', spacing: 0.15, quantity: 104, growStart: 4.55, growEnd: 5.5, growDot: 'blue', harvestStart: 5.5, harvestEnd: 6.5 },
      { ridgeNo: '13', crop: 'ニンジン', family: 'セリ', rotation: '0', ph: '5.5~7.0', light: '○', spacing: 0.15, quantity: 208, sowStart: 8.2, sowEnd: 8.65, sowDot: 'red', growStart: 8.65, growEnd: 11.0, growDot: 'none', harvestStart: 11.0, harvestEnd: 12.99 },

      { ridgeNo: '14', crop: 'ニンニク', family: 'ユリ', rotation: '0', ph: '6.0~6.5', light: '', spacing: 0.15, quantity: 125, growStart: 1.0, growEnd: 5.85, growDot: 'none', harvestStart: 5.85, harvestEnd: 6.15 },
      { ridgeNo: '14', crop: 'プチベール', family: 'アブラナ', rotation: '2〜3', ph: '6.0~6.5', light: '', spacing: 0.45, quantity: 7, harvestStart: 1.0, harvestEnd: 4.95 },
      { ridgeNo: '14', crop: 'ホウレンソウ', family: 'アカザ', rotation: '0', ph: '6.0~8.2', light: '×', spacing: 0.15, quantity: 83, sowStart: 5.0, sowEnd: 5.45, sowDot: 'red', growStart: 5.45, growEnd: 6.1, growDot: 'none', harvestStart: 6.1, harvestEnd: 6.5 },
      { ridgeNo: '14', crop: 'ジャガイモ', family: 'ナス', rotation: '2〜3', ph: '5.0~6.0', light: '', spacing: 0.3, quantity: 26, sowStart: 8.15, sowEnd: 8.95, sowDot: 'red', growStart: 9.2, growEnd: 12.1, growDot: 'blue', harvestStart: 12.1, harvestEnd: 12.99, extraMarks: [{ pos: 8.7, color: 'blue' }] },

      { ridgeNo: '15', crop: 'ウド', family: 'ウコギ', rotation: '2〜3', ph: '6.0~6.5', light: '', spacing: 0.6, quantity: 1, harvestStart: 5.0, harvestEnd: 5.55 },
      { ridgeNo: '15', crop: 'アスパラガス', family: 'ユリ', rotation: '0', ph: '5.8~7.0', light: '', spacing: 0.5, quantity: 14, growStart: 3.7, growEnd: 9.85, growDot: 'none' }
    ];
    return {
      id: '',
      settingKey: '',
      title: year + '年 多品目栽培計画（サンプル）',
      fiscalYear: year,
      location: '',
      fieldId: '',
      fieldName: '',
      startMonth: 1,
      endMonth: 12,
      monthSpan: 12,
      ridgeMeta: {},
      rows: rows.map(function (r, i) { return normalizeRow(r, i); }),
      workPlan: createDefaultWorkPlan(),
      memo: 'サンプル計画（0〜15畝モデル）',
      createdAt: '',
      updatedAt: '',
      updatedBy: ''
    };
  }

  function getTimelineMonths(plan) {
    var p = plan || state.plan || createEmptyPlan();
    var start = parseInt(p.startMonth, 10) || 1;
    var span = parseInt(p.monthSpan, 10) || 12;
    var arr = [];
    for (var i = 0; i < span; i++) {
      var valBase = start + i;
      var calMonth = ((valBase - 1) % 12) + 1;
      var isSpringSummer = calMonth >= 3 && calMonth <= 8;
      var isDec = calMonth === 12;
      arr.push({
        idx: i,
        posStart: valBase,
        posEnd: valBase + 1,
        calMonth: calMonth,
        label: calMonth + '月',
        thClass: isDec ? 'cm-th-month-dec' : (isSpringSummer ? 'cm-th-month-spring' : 'cm-th-month-autumn'),
        isDec: isDec
      });
    }
    return arr;
  }

  function posToPercent(pos, startMonth, monthSpan) {
    if (pos == null || !isFinite(pos)) return null;
    var pct = ((pos - startMonth) / monthSpan) * 100;
    return Math.max(0, Math.min(100, pct));
  }

  function formatPosLabel(pos) {
    if (pos == null || !isFinite(pos)) return '';
    var mBase = Math.floor(pos);
    var frac = pos - mBase;
    if (frac > 0.96) {
      var calEnd = ((mBase - 1) % 12) + 1;
      return calEnd + '月末';
    }
    var cal = ((mBase - 1) % 12) + 1;
    var labels = ['上旬前', '上旬後', '中旬前', '中旬後', '下旬前', '下旬後'];
    var slot = Math.min(5, Math.max(0, Math.round(frac * 6)));
    return cal + '月' + labels[slot];
  }

  function groupRowsByRidge(rows) {
    var groupsMap = {};
    (rows || []).forEach(function (r, idx) {
      var rk = String(r.ridgeNo == null ? '1' : r.ridgeNo).trim() || '1';
      if (!groupsMap[rk]) groupsMap[rk] = [];
      groupsMap[rk].push({ row: r, idx: idx });
    });
    var keys = Object.keys(groupsMap).sort(compareRidgeKeys);
    return keys.map(function (k) {
      return { ridgeNo: k, items: groupsMap[k] };
    });
  }

  function sortPlanRowsInPlace(plan) {
    if (!plan || !Array.isArray(plan.rows)) return;
    plan.rows.forEach(function (r, i) {
      if (!isFinite(Number(r.sortOrder))) r.sortOrder = i;
    });
    plan.rows.sort(function (a, b) {
      var cmp = compareRidgeKeys(a.ridgeNo, b.ridgeNo);
      if (cmp !== 0) return cmp;
      return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    });
    plan.rows.forEach(function (r, i) { r.sortOrder = i; });
  }

  function analyzeMultiCropPlan(plan, comparePlan) {
    plan = plan || state.plan;
    var issues = [];
    var rowWarns = {};
    if (!plan || !Array.isArray(plan.rows)) return { issues: issues, rowWarns: rowWarns };

    var groups = groupRowsByRidge(plan.rows);
    var curYear = parseInt(plan.fiscalYear, 10);
    var pastByRidge = {};
    var pastYear = comparePlan ? parseInt(comparePlan.fiscalYear, 10) : NaN;
    if (comparePlan && Array.isArray(comparePlan.rows)) {
      comparePlan.rows.forEach(function (pr) {
        var rk = String(pr.ridgeNo || '').trim();
        if (!rk || !pr.family) return;
        if (!pastByRidge[rk]) pastByRidge[rk] = [];
        pastByRidge[rk].push(pr);
      });
    }

    groups.forEach(function (g) {
      var rk = g.ridgeNo;
      var famCount = {};
      var phList = [];

      g.items.forEach(function (entry) {
        var r = entry.row;
        var fam = String(r.family || '').trim();
        if (fam) {
          if (!famCount[fam]) famCount[fam] = [];
          famCount[fam].push(entry);
        }
        var ph = parsePhRange(r.ph);
        if (ph) phList.push({ crop: r.crop, ph: ph, idx: entry.idx });
      });

      // 同一畝内の同科目重複チェック
      Object.keys(famCount).forEach(function (fam) {
        var list = famCount[fam];
        if (list.length < 2) return;
        var maxRot = 0;
        list.forEach(function (it) {
          var y = parseRotationYears(it.row.rotation);
          if (y > maxRot) maxRot = y;
        });
        if (maxRot >= 1) {
          var names = list.map(function (it) { return it.row.crop || '(未入力)'; }).join('・');
          var sev = maxRot >= 4 ? 'error' : 'warn';
          issues.push({
            severity: sev,
            ridgeNo: rk,
            title: '畝' + rk + ' 同一畝内で「' + fam + '科」が重複（休栽目安 ' + maxRot + '年）',
            detail: '対象: ' + names + '。同年度内の連続作付けは連作障害・病害リスクがあります。'
          });
          list.forEach(function (it) {
            rowWarns[it.idx] = (rowWarns[it.idx] ? rowWarns[it.idx] + ' / ' : '') + '同畝内 ' + fam + '科重複';
          });
        }
      });

      // 過去計画との連作チェック
      if (comparePlan && pastByRidge[rk] && isFinite(curYear) && isFinite(pastYear) && curYear > pastYear) {
        var yearGap = curYear - pastYear;
        g.items.forEach(function (entry) {
          var r = entry.row;
          var fam = String(r.family || '').trim();
          var reqYears = parseRotationYears(r.rotation);
          if (!fam || reqYears < 1) return;
          var hits = pastByRidge[rk].filter(function (pr) { return String(pr.family || '').trim() === fam; });
          if (hits.length && yearGap <= reqYears) {
            var hitNames = hits.map(function (h) { return h.crop || fam; }).join('・');
            issues.push({
              severity: 'error',
              ridgeNo: rk,
              title: '畝' + rk + ' ' + pastYear + '年計画と連作（' + fam + '科 / 経過' + yearGap + '年 ≤ 目安' + reqYears + '年）',
              detail: '今回「' + (r.crop || '') + '」vs ' + pastYear + '年「' + hitNames + '」。畝の変更をおすすめします。'
            });
            rowWarns[entry.idx] = (rowWarns[entry.idx] ? rowWarns[entry.idx] + ' / ' : '') + pastYear + '年と連作(' + fam + ')';
          }
        });
      }

      // 同一畝内の適正pH差チェック
      if (phList.length >= 2) {
        var maxLow = -99, minHigh = 99;
        var lowCrop = '', highCrop = '';
        phList.forEach(function (p) {
          if (p.ph.min > maxLow) { maxLow = p.ph.min; lowCrop = p.crop; }
          if (p.ph.max < minHigh) { minHigh = p.ph.max; highCrop = p.crop; }
        });
        if (maxLow - minHigh > 0.2) {
          issues.push({
            severity: 'warn',
            ridgeNo: rk,
            title: '畝' + rk + ' 適正pHの推奨域が離れています',
            detail: '「' + highCrop + '」(上限pH' + minHigh + ') と「' + lowCrop + '」(下限pH' + maxLow + ') の適正帯が重なりません。石灰・施肥調整に注意してください。'
          });
        }
      }
    });

    return { issues: issues, rowWarns: rowWarns };
  }

  function saveDraftLocal() {
    try {
      if (!state.plan || !global.localStorage) return;
      global.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({
        savedAt: Date.now(),
        plan: state.plan
      }));
    } catch (e) {}
  }

  function loadDraftLocal() {
    try {
      if (!global.localStorage) return null;
      var raw = global.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && parsed.plan ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function clearDraftLocal() {
    try {
      if (global.localStorage) global.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch (e) {}
  }

  function markDirty(isDirty) {
    state.dirty = isDirty !== false;
    if (state.dirty) saveDraftLocal();
    updateDraftBadge();
  }

  function updateDraftBadge() {
    var badge = document.getElementById('cmDraftBadge');
    if (!badge) return;
    if (state.dirty) {
      badge.textContent = '未保存の変更あり';
      badge.className = 'cm-draft-badge is-dirty';
    } else if (state.plan && state.plan.id) {
      badge.textContent = '保存済み';
      badge.className = 'cm-draft-badge is-saved';
    } else {
      badge.textContent = '新規作成';
      badge.className = 'cm-draft-badge';
    }
  }

  function getKnownLocations() {
    var locs = [];
    try {
      var sel = document.getElementById('cpLocation');
      if (sel && sel.options) {
        for (var i = 0; i < sel.options.length; i++) {
          var v = String(sel.options[i].value || '').trim();
          if (v && v !== 'custom' && locs.indexOf(v) < 0) locs.push(v);
        }
      }
      if (!locs.length && typeof global.getCpMasterData_ === 'function') {
        var md = global.getCpMasterData_();
        if (md && Array.isArray(md.locations)) {
          md.locations.forEach(function (l) {
            var name = typeof l === 'string' ? l : (l && l.name);
            if (name && locs.indexOf(name) < 0) locs.push(name);
          });
        }
      }
    } catch (e) {}
    return locs;
  }

  function ensureModalDom() {
    if (state.domReady && document.getElementById('cmPlanModal')) return;
    var root = document.createElement('div');
    root.id = 'cmPlanModal';
    root.innerHTML = [
      '<div class="cm-surface">',
      '  <div class="cm-header">',
      '    <div class="cm-header-top">',
      '      <h3 class="cm-brand-title">🥗 多品目栽培計画（圃場別）</h3>',
      '      <span id="cmDraftBadge" class="cm-draft-badge">新規作成</span>',
      '      <div class="cm-header-primary-actions">',
      '        <button type="button" class="cm-btn cm-btn--save" id="cmBtnSave">💾 保存</button>',
      '        <button type="button" class="cm-btn cm-mobile-only" id="cmBtnMobileSettings" aria-expanded="false">⚙️ 設定</button>',
      '        <button type="button" class="cm-close-btn" id="cmBtnClose" title="閉じる">×</button>',
      '      </div>',
      '    </div>',
      '    <div class="cm-header-nav">',
      '      <div class="cm-view-tabs" role="tablist">',
      '        <button type="button" class="cm-view-tab is-active" data-cm-view="gantt">📊 圃場別ガント表</button>',
      '        <button type="button" class="cm-view-tab" data-cm-view="workplan">📅 年度作業計画書</button>',
      '      </div>',
      '      <div class="cm-mobile-mode-tabs" id="cmMobileModeTabs" role="tablist">',
      '        <button type="button" class="cm-mobile-mode-tab is-active" data-cm-mobile-view="cards">📋 カード</button>',
      '        <button type="button" class="cm-mobile-mode-tab" data-cm-mobile-view="table">📊 表</button>',
      '      </div>',
      '      <button type="button" class="cm-btn cm-btn--warn" id="cmBtnCheck">⚠️ 連作チェック</button>',
      '    </div>',
      '    <button type="button" class="cm-mobile-plan-summary" id="cmMobilePlanSummary" aria-expanded="false">',
      '      <span class="cm-mobile-plan-summary-text" id="cmMobilePlanSummaryText">計画設定</span>',
      '      <span id="cmMobilePlanSummaryArrow">▾</span>',
      '    </button>',
      '    <div class="cm-header-drawer" id="cmHeaderDrawer">',
      '      <div class="cm-header-drawer-fields">',
      '        <input type="text" id="cmTitleInput" class="cm-title-input" placeholder="計画名（例: 2026年 本圃 多品目）">',
      '        <select id="cmYearSelect" class="cm-header-select" title="年度"></select>',
      '        <select id="cmLocationSelect" class="cm-header-select" title="拠点"></select>',
      '        <select id="cmSpanPresetSelect" class="cm-header-select" title="表示期間">',
      '          <option value="1:12">1月〜12月（12ヶ月）</option>',
      '          <option value="3:10">3月〜12月（10ヶ月）</option>',
      '          <option value="3:12">3月〜翌2月（12ヶ月）</option>',
      '        </select>',
      '      </div>',
      '      <div class="cm-header-drawer-actions">',
      '        <button type="button" class="cm-btn" id="cmBtnList">📂 計画一覧</button>',
      '        <button type="button" class="cm-btn" id="cmBtnCadImport">🗺️ 地図から圃場を選択</button>',
      '        <button type="button" class="cm-btn" id="cmBtnPrint">🖨️ 印刷</button>',
      '        <button type="button" class="cm-btn" id="cmBtnCsv">📥 CSV</button>',
      '      </div>',
      '      <div class="cm-mobile-drawer-extra-actions">',
      '        <button type="button" class="cm-btn" id="cmBtnCloneYearMobile">📅 翌年度へ複製</button>',
      '        <button type="button" class="cm-btn" id="cmBtnLoadSampleMobile">📋 サンプル読込</button>',
      '      </div>',
      '    </div>',
      '  </div>',
      '  <div class="cm-toolbar">',
      '    <div class="cm-tool-group">',
      '      <span class="cm-tool-label">操作モード:</span>',
      '      <button type="button" class="cm-tool-btn is-active" data-tool="select">👆 選択・詳細</button>',
      '      <button type="button" class="cm-tool-btn" data-tool="sow">🔴 播種点線</button>',
      '      <button type="button" class="cm-tool-btn" data-tool="grow">🔵 定植・生育</button>',
      '      <button type="button" class="cm-tool-btn" data-tool="harvest">🟢 収穫バー</button>',
      '      <button type="button" class="cm-tool-btn" data-tool="dot_red">● 赤点追加</button>',
      '      <button type="button" class="cm-tool-btn" data-tool="dot_blue">● 青点追加</button>',
      '      <button type="button" class="cm-tool-btn" data-tool="note">🏷️ 注釈</button>',
      '      <button type="button" class="cm-tool-btn" data-tool="erase">🧹 消去</button>',
      '    </div>',
      '    <div class="cm-tool-group">',
      '      <button type="button" class="cm-btn cm-btn--sm cm-btn--primary" id="cmBtnAddRidge">＋ 畝を追加</button>',
      '      <button type="button" class="cm-btn cm-btn--sm" id="cmBtnAddRow">＋ 作物行を追加</button>',
      '      <button type="button" class="cm-btn cm-btn--sm" id="cmBtnCloneYear">📅 翌年度へ複製</button>',
      '      <button type="button" class="cm-btn cm-btn--sm" id="cmBtnLoadSample">📋 サンプル読込</button>',
      '    </div>',
      '    <div class="cm-summary-chips" id="cmSummaryChips"></div>',
      '  </div>',
      '  <div class="cm-hint-bar">',
      '    <span id="cmToolHintText"></span>',
      '    <span id="cmFieldOriginText" style="color:#00695c;"></span>',
      '  </div>',
      '  <div class="cm-table-wrap" id="cmTableWrap"></div>',
      '</div>',
      '<datalist id="cmCropPresetDatalist"></datalist>',

      /* 行詳細編集サブモーダル */
      '<div class="cm-submodal" id="cmRowEditModal">',
      '  <div class="cm-submodal-card">',
      '    <div class="cm-submodal-head">',
      '      <h4 id="cmRowEditTitle">作物の編集</h4>',
      '      <button type="button" class="cm-close-btn" id="cmRowEditClose">×</button>',
      '    </div>',
      '    <div class="cm-submodal-body">',
      '      <div class="cm-form-grid">',
      '        <div class="cm-field">',
      '          <label>畝番号</label>',
      '          <input type="text" id="cmEditRidgeNo" class="cm-input" placeholder="例: 1">',
      '        </div>',
      '        <div class="cm-field cm-field--full">',
      '          <label>種類（作物名）</label>',
      '          <div style="display:flex; gap:4px;">',
      '            <input type="text" id="cmEditCrop" class="cm-input" list="cmCropPresetDatalist" placeholder="例: キャベツ">',
      '            <button type="button" class="cm-btn cm-btn--sm" id="cmBtnApplyPresetTimeline" title="標準作型バーを適用">作型</button>',
      '          </div>',
      '          <div id="cmEditCropQuickChips" class="cm-crop-quick-chips"></div>',
      '        </div>',
      '        <div class="cm-field">',
      '          <label>品種名（任意）</label>',
      '          <input type="text" id="cmEditVariety" class="cm-input" placeholder="例: 金系201号">',
      '          <div id="cmEditVarietyAlert" style="display:none; margin-top:4px;"></div>',
      '        </div>',
      '        <div class="cm-field">',
      '          <label>科目</label>',
      '          <input type="text" id="cmEditFamily" class="cm-input" placeholder="例: アブラナ">',
      '        </div>',
      '        <div class="cm-field">',
      '          <label>連作（休栽年数）</label>',
      '          <input type="text" id="cmEditRotation" class="cm-input" placeholder="例: 0 / 1 / 2〜3 / 5">',
      '        </div>',
      '        <div class="cm-field">',
      '          <label>適正pH</label>',
      '          <input type="text" id="cmEditPh" class="cm-input" placeholder="例: 5.5~7.0">',
      '        </div>',
      '        <div class="cm-field">',
      '          <label>好光 / 嫌光</label>',
      '          <select id="cmEditLight" class="cm-select">',
      '            <option value="">（指定なし）</option>',
      '            <option value="○">○（好光性）</option>',
      '            <option value="×">×（嫌光性）</option>',
      '          </select>',
      '        </div>',
      '        <div class="cm-field">',
      '          <label>株間 (m)</label>',
      '          <input type="number" id="cmEditSpacing" class="cm-input" step="0.01" min="0" placeholder="例: 0.45">',
      '        </div>',
      '        <div class="cm-field cm-field--full">',
      '          <label>条数 / 数量</label>',
      '          <div style="display:flex; gap:4px;">',
      '            <input type="number" id="cmEditRowLines" class="cm-input" style="width:58px;" min="1" max="20" placeholder="条" title="条数">',
      '            <input type="number" id="cmEditQuantity" class="cm-input" min="0" step="1" placeholder="株数">',
      '            <button type="button" class="cm-btn cm-btn--sm" id="cmBtnCalcQty" title="畝長÷株間×条数から計算">計算</button>',
      '          </div>',
      '        </div>',
      '      </div>',
      '      <div class="cm-section-box">',
      '        <div class="cm-section-title"><span>🔴 播種・育苗（点線）</span><button type="button" class="cm-btn cm-btn--sm" id="cmBtnClearSow">クリア</button></div>',
      '        <div class="cm-form-grid">',
      '          <div class="cm-field"><label>開始</label><select id="cmEditSowStart" class="cm-select"></select></div>',
      '          <div class="cm-field"><label>終了</label><select id="cmEditSowEnd" class="cm-select"></select></div>',
      '          <div class="cm-field"><label>開始点の丸</label><select id="cmEditSowDot" class="cm-select"><option value="red">🔴 赤●</option><option value="blue">🔵 青●</option><option value="none">なし</option></select></div>',
      '        </div>',
      '      </div>',
      '      <div class="cm-section-box">',
      '        <div class="cm-section-title"><span>🔵 定植・生育（茶色実線）</span><button type="button" class="cm-btn cm-btn--sm" id="cmBtnClearGrow">クリア</button></div>',
      '        <div class="cm-form-grid">',
      '          <div class="cm-field"><label>開始</label><select id="cmEditGrowStart" class="cm-select"></select></div>',
      '          <div class="cm-field"><label>終了</label><select id="cmEditGrowEnd" class="cm-select"></select></div>',
      '          <div class="cm-field"><label>開始点の丸</label><select id="cmEditGrowDot" class="cm-select"><option value="blue">🔵 青●</option><option value="red">🔴 赤●</option><option value="none">なし</option></select></div>',
      '        </div>',
      '      </div>',
      '      <div class="cm-section-box">',
      '        <div class="cm-section-title"><span>🟢 収穫期間（緑太バー）</span><button type="button" class="cm-btn cm-btn--sm" id="cmBtnClearHarvest">クリア</button></div>',
      '        <div class="cm-form-grid cm-form-grid--2">',
      '          <div class="cm-field"><label>開始</label><select id="cmEditHarvestStart" class="cm-select"></select></div>',
      '          <div class="cm-field"><label>終了</label><select id="cmEditHarvestEnd" class="cm-select"></select></div>',
      '        </div>',
      '      </div>',
      '      <div class="cm-section-box">',
      '        <div class="cm-section-title"><span>🏷️ 資材・作業注釈ラベル</span><button type="button" class="cm-btn cm-btn--sm" id="cmBtnAddAnnRow">＋ 注釈追加</button></div>',
      '        <div id="cmEditAnnList" class="cm-ann-list"></div>',
      '      </div>',
      '      <div class="cm-field" style="margin-top:10px;">',
      '        <label>メモ</label>',
      '        <input type="text" id="cmEditMemo" class="cm-input" placeholder="栽培メモ・肥料や資材の補足">',
      '      </div>',
      '    </div>',
      '    <div class="cm-submodal-foot">',
      '      <div style="display:flex; gap:6px;">',
      '        <button type="button" class="cm-btn cm-btn--danger" id="cmRowEditDelete">🗑 行削除</button>',
      '        <button type="button" class="cm-btn" id="cmRowEditDuplicate">📋 複製</button>',
      '      </div>',
      '      <div style="display:flex; gap:6px;">',
      '        <button type="button" class="cm-btn" id="cmRowEditCancel">キャンセル</button>',
      '        <button type="button" class="cm-btn cm-btn--primary" id="cmRowEditSave">反映する</button>',
      '      </div>',
      '    </div>',
      '  </div>',
      '</div>',

      /* 畝メタ編集サブモーダル */
      '<div class="cm-submodal" id="cmRidgeEditModal">',
      '  <div class="cm-submodal-card" style="width:min(94vw,440px);">',
      '    <div class="cm-submodal-head">',
      '      <h4 id="cmRidgeEditTitle">畝の設定</h4>',
      '      <button type="button" class="cm-close-btn" id="cmRidgeEditClose">×</button>',
      '    </div>',
      '    <div class="cm-submodal-body">',
      '      <div class="cm-form-grid cm-form-grid--2">',
      '        <div class="cm-field"><label>畝番号（変更でグループ移動）</label><input type="text" id="cmRidgeNoInput" class="cm-input"></div>',
      '        <div class="cm-field"><label>畝長 (m)</label><input type="number" id="cmRidgeLengthInput" class="cm-input" step="0.1" min="0" placeholder="例: 12"></div>',
      '        <div class="cm-field"><label>畝幅 (m)</label><input type="number" id="cmRidgeWidthInput" class="cm-input" step="0.05" min="0" placeholder="例: 0.9"></div>',
      '        <div class="cm-field"><label>メモ</label><input type="text" id="cmRidgeNoteInput" class="cm-input" placeholder="東側・日当たり良 等"></div>',
      '      </div>',
      '    </div>',
      '    <div class="cm-submodal-foot">',
      '      <div style="display:flex; gap:6px; flex-wrap:wrap;">',
      '        <button type="button" class="cm-btn cm-btn--primary" id="cmRidgeAddCropBtn">＋ この畝に作物を追加</button>',
      '        <button type="button" class="cm-btn" id="cmRidgeOpen3dBtn" style="border-color:#7dd3fc; background:#e0f2fe; color:#0369a1;">🧊 3D編集</button>',
      '      </div>',
      '      <div style="display:flex; gap:6px;">',
      '        <button type="button" class="cm-btn" id="cmRidgeEditCancel">キャンセル</button>',
      '        <button type="button" class="cm-btn cm-btn--save" id="cmRidgeEditSave">保存</button>',
      '      </div>',
      '    </div>',
      '  </div>',
      '</div>',

      /* 注釈入力クイックポップモーダル */
      '<div class="cm-submodal" id="cmNoteModal">',
      '  <div class="cm-submodal-card" style="width:min(94vw,420px);">',
      '    <div class="cm-submodal-head">',
      '      <h4>🏷️ 注釈ラベルを配置</h4>',
      '      <button type="button" class="cm-close-btn" id="cmNoteClose">×</button>',
      '    </div>',
      '    <div class="cm-submodal-body">',
      '      <div id="cmNotePosInfo" style="font-size:12px; color:#475569; margin-bottom:8px;"></div>',
      '      <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;" id="cmNoteQuickChips"></div>',
      '      <div class="cm-field">',
      '        <label>注釈テキスト</label>',
      '        <input type="text" id="cmNoteTextInput" class="cm-input" maxlength="30" placeholder="例: 寒冷紗 / 不織布 / 棚 / P棚">',
      '      </div>',
      '    </div>',
      '    <div class="cm-submodal-foot">',
      '      <span></span>',
      '      <div style="display:flex; gap:6px;">',
      '        <button type="button" class="cm-btn" id="cmNoteCancel">キャンセル</button>',
      '        <button type="button" class="cm-btn cm-btn--primary" id="cmNoteSave">配置する</button>',
      '      </div>',
      '    </div>',
      '  </div>',
      '</div>',

      /* 保存済み一覧サブモーダル */
      '<div class="cm-submodal" id="cmPlanListModal">',
      '  <div class="cm-submodal-card cm-submodal-card--wide">',
      '    <div class="cm-submodal-head">',
      '      <h4>📂 保存済みの多品目栽培計画</h4>',
      '      <button type="button" class="cm-close-btn" id="cmPlanListClose">×</button>',
      '    </div>',
      '    <div class="cm-submodal-body" id="cmPlanListBody">読み込み中...</div>',
      '    <div class="cm-submodal-foot">',
      '      <button type="button" class="cm-btn cm-btn--primary" id="cmPlanListNewBtn">✨ 新規計画を作成</button>',
      '      <button type="button" class="cm-btn" id="cmPlanListDoneBtn">閉じる</button>',
      '    </div>',
      '  </div>',
      '</div>',

      /* 連作・pH診断サブモーダル */
      '<div class="cm-submodal" id="cmCheckModal">',
      '  <div class="cm-submodal-card cm-submodal-card--wide">',
      '    <div class="cm-submodal-head">',
      '      <h4>⚠️ 連作障害・pH相性チェック</h4>',
      '      <button type="button" class="cm-close-btn" id="cmCheckClose">×</button>',
      '    </div>',
      '    <div class="cm-submodal-body">',
      '      <div class="cm-field" style="margin-bottom:12px;">',
      '        <label>過去年度の計画と比較する（任意）</label>',
      '        <select id="cmCheckCompareSelect" class="cm-select"><option value="">（同一計画内の重複のみチェック）</option></select>',
      '      </div>',
      '      <div id="cmCheckResultsBody"></div>',
      '    </div>',
      '    <div class="cm-submodal-foot">',
      '      <span style="font-size:11px; color:#64748b;">同じ畝番号に同じ科目（休栽目安あり）が並ぶと警告表示されます。</span>',
      '      <button type="button" class="cm-btn" id="cmCheckDoneBtn">閉じる</button>',
      '    </div>',
      '  </div>',
      '</div>',

      /* 年度作業計画書セル編集サブモーダル */
      '<div class="cm-submodal" id="cmWorkCellModal">',
      '  <div class="cm-submodal-card">',
      '    <div class="cm-submodal-head">',
      '      <h4 id="cmWorkCellTitle">作業計画セルの編集</h4>',
      '      <button type="button" class="cm-close-btn" id="cmWorkCellClose">×</button>',
      '    </div>',
      '    <div class="cm-submodal-body">',
      '      <div class="cm-section-box" style="margin-top:0;">',
      '        <div class="cm-section-title"><span>🌱 自動生成された作業（圃場別ガント連動）</span></div>',
      '        <div id="cmWorkCellAutoList"></div>',
      '      </div>',
      '      <div class="cm-section-box">',
      '        <div class="cm-section-title"><span>✏️ 追加・手入力の作業項目</span><button type="button" class="cm-btn cm-btn--sm cm-btn--primary" id="cmWorkCellAddCustom">＋ 作業を追加</button></div>',
      '        <div id="cmWorkCellCustomList"></div>',
      '      </div>',
      '      <div class="cm-form-grid cm-form-grid--2" style="margin-top:12px;">',
      '        <div class="cm-field"><label>気象・霜メモ（下部赤字）</label><input type="text" id="cmWorkCellWeatherNote" class="cm-input" maxlength="60" placeholder="例: 晩霜の恐れなくなる / 初霜観測"></div>',
      '        <div class="cm-field"><label>表示気温 ℃（空欄なら拠点平年値）</label><input type="number" id="cmWorkCellTempOverride" class="cm-input" step="0.5" min="-40" max="50" placeholder="自動算出"></div>',
      '      </div>',
      '    </div>',
      '    <div class="cm-submodal-foot">',
      '      <span style="font-size:11px; color:#64748b;">🔴 赤字ONにすると「芽出し」等の重要作業として赤色表示されます</span>',
      '      <div style="display:flex; gap:6px;">',
      '        <button type="button" class="cm-btn" id="cmWorkCellCancel">キャンセル</button>',
      '        <button type="button" class="cm-btn cm-btn--primary" id="cmWorkCellSave">反映する</button>',
      '      </div>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('\n');
    document.body.appendChild(root);

    if (!document.getElementById('cmMapPickBanner')) {
      var pickBanner = document.createElement('div');
      pickBanner.id = 'cmMapPickBanner';
      pickBanner.className = 'cm-map-pick-banner';
      pickBanner.innerHTML = [
        '<div id="cmMapPickMsg">🗺️ 対象の圃場を地図からタップしてください</div>',
        '<button type="button" id="cmMapPickCancelBtn" class="cm-map-pick-cancel">キャンセル（計画画面へ戻る）</button>'
      ].join('');
      document.body.appendChild(pickBanner);
      document.getElementById('cmMapPickCancelBtn').onclick = cancelMapFieldPickForMultiCrop;
    }

    var datalist = document.getElementById('cmCropPresetDatalist');
    if (datalist) {
      datalist.innerHTML = CROP_PRESETS.map(function (c) {
        return '<option value="' + esc(c.name) + '">' + esc(c.family + '科 / 連作' + c.rotation + ' / pH ' + c.ph) + '</option>';
      }).join('');
    }

    var chipWrap = document.getElementById('cmNoteQuickChips');
    if (chipWrap) {
      chipWrap.innerHTML = QUICK_ANNOTATIONS.map(function (txt) {
        return '<button type="button" class="cm-btn cm-btn--sm cm-quick-note-chip" data-text="' + esc(txt) + '">' + esc(txt) + '</button>';
      }).join('');
      chipWrap.addEventListener('click', function (ev) {
        var b = ev.target.closest('.cm-quick-note-chip');
        if (!b) return;
        var inp = document.getElementById('cmNoteTextInput');
        if (inp) {
          inp.value = b.getAttribute('data-text') || '';
          inp.focus();
        }
      });
    }

    var editChipWrap = document.getElementById('cmEditCropQuickChips');
    if (editChipWrap) {
      editChipWrap.innerHTML = QUICK_CROP_NAMES.map(function (name) {
        return '<button type="button" class="cm-crop-quick-chip" data-quick-crop="' + esc(name) + '">' + esc(name) + '</button>';
      }).join('');
    }

    bindModalEvents();
    state.lastIsMobile = isMobileViewport();
    state.domReady = true;
  }

  function syncMobileHeaderUi() {
    var drawer = document.getElementById('cmHeaderDrawer');
    var toggleBtn = document.getElementById('cmBtnMobileSettings');
    var sumBtn = document.getElementById('cmMobilePlanSummary');
    var sumTxt = document.getElementById('cmMobilePlanSummaryText');
    var sumArrow = document.getElementById('cmMobilePlanSummaryArrow');
    var modeTabs = document.getElementById('cmMobileModeTabs');

    if (drawer) drawer.classList.toggle('is-open', !!state.mobileDrawerOpen);
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', state.mobileDrawerOpen ? 'true' : 'false');
    if (sumBtn) sumBtn.setAttribute('aria-expanded', state.mobileDrawerOpen ? 'true' : 'false');
    if (sumArrow) sumArrow.textContent = state.mobileDrawerOpen ? '▴' : '▾';
    if (sumTxt && state.plan) {
      var parts = [
        state.plan.title || '無題の計画',
        state.plan.fiscalYear ? (state.plan.fiscalYear + '年度') : '',
        state.plan.location || '',
        state.plan.fieldName ? ('圃場:' + state.plan.fieldName) : ''
      ].filter(Boolean);
      sumTxt.textContent = parts.join(' ／ ');
    }
    if (modeTabs) {
      modeTabs.classList.toggle('is-hidden', state.viewMode === 'workplan');
      modeTabs.querySelectorAll('.cm-mobile-mode-tab[data-cm-mobile-view]').forEach(function (b) {
        b.classList.toggle('is-active', b.getAttribute('data-cm-mobile-view') === state.mobileView);
      });
    }
    var toolbar = document.querySelector('#cmPlanModal .cm-toolbar');
    var hintBar = document.querySelector('#cmPlanModal .cm-hint-bar');
    var hideBar = state.viewMode === 'workplan' || (isMobileViewport() && state.mobileView === 'cards');
    if (toolbar) toolbar.style.display = hideBar ? 'none' : 'flex';
    if (hintBar) hintBar.style.display = hideBar ? 'none' : 'flex';
  }

  function setMobileDrawerOpen(open) {
    state.mobileDrawerOpen = !!open;
    syncMobileHeaderUi();
  }

  function setMobileViewMode(mode) {
    state.mobileView = mode === 'table' ? 'table' : 'cards';
    syncMobileHeaderUi();
    renderPlan();
  }

  function populateHeaderSelects() {
    var yearSel = document.getElementById('cmYearSelect');
    if (yearSel) {
      var curY = new Date().getFullYear();
      var planY = parseInt(state.plan && state.plan.fiscalYear, 10) || curY;
      var minY = Math.min(curY - 2, planY);
      var maxY = Math.max(curY + 3, planY);
      var yHtml = '';
      for (var y = minY; y <= maxY; y++) {
        yHtml += '<option value="' + y + '">' + y + '年度</option>';
      }
      yearSel.innerHTML = yHtml;
      yearSel.value = String(planY);
    }

    var locSel = document.getElementById('cmLocationSelect');
    if (locSel) {
      var locs = getKnownLocations();
      var curLoc = (state.plan && state.plan.location) || '';
      if (curLoc && locs.indexOf(curLoc) < 0) locs.unshift(curLoc);
      locSel.innerHTML = '<option value="">拠点未設定</option>' + locs.map(function (l) {
        return '<option value="' + esc(l) + '">' + esc(l) + '</option>';
      }).join('');
      locSel.value = curLoc;
    }

    var spanSel = document.getElementById('cmSpanPresetSelect');
    if (spanSel && state.plan) {
      var key = (state.plan.startMonth || 1) + ':' + (state.plan.monthSpan || 12);
      if (!spanSel.querySelector('option[value="' + key + '"]')) {
        key = '1:12';
      }
      spanSel.value = key;
    }

    var titleInp = document.getElementById('cmTitleInput');
    if (titleInp && state.plan) {
      titleInp.value = state.plan.title || '';
    }
    syncMobileHeaderUi();
  }

  function setTool(tool) {
    state.activeTool = tool || 'select';
    var btns = document.querySelectorAll('#cmPlanModal .cm-tool-btn[data-tool]');
    btns.forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-tool') === state.activeTool);
    });
    var hintEl = document.getElementById('cmToolHintText');
    if (hintEl) {
      hintEl.textContent = TOOL_HINTS[state.activeTool] || TOOL_HINTS.select;
    }
    var cells = document.querySelectorAll('#cmPlanModal .cm-timeline-cell');
    cells.forEach(function (c) {
      c.classList.toggle('is-mode-select', state.activeTool === 'select');
    });
  }

  function setViewMode(mode) {
    state.viewMode = (mode === 'workplan') ? 'workplan' : 'gantt';
    document.querySelectorAll('#cmPlanModal .cm-view-tab[data-cm-view]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-cm-view') === state.viewMode);
    });
    var spanSel = document.getElementById('cmSpanPresetSelect');
    if (spanSel) spanSel.style.display = state.viewMode === 'workplan' ? 'none' : '';
    syncMobileHeaderUi();
    renderPlan();
  }

  function buildGanttItemsHtml(r, startM, span) {
    var ganttItems = [];
    if (r.sowStart != null && r.sowEnd != null && r.sowEnd > r.sowStart) {
      var sL = posToPercent(r.sowStart, startM, span);
      var sR = posToPercent(r.sowEnd, startM, span);
      if (sR > sL) {
        ganttItems.push('<div class="cm-bar-sow" style="left:' + sL + '%; width:' + (sR - sL) + '%;"></div>');
      }
    }
    if (r.growStart != null && r.growEnd != null && r.growEnd > r.growStart) {
      var gL = posToPercent(r.growStart, startM, span);
      var gR = posToPercent(r.growEnd, startM, span);
      if (gR > gL) {
        ganttItems.push('<div class="cm-bar-grow" style="left:' + gL + '%; width:' + (gR - gL) + '%;"></div>');
      }
    }
    if (r.harvestStart != null && r.harvestEnd != null && r.harvestEnd > r.harvestStart) {
      var hL = posToPercent(r.harvestStart, startM, span);
      var hR = posToPercent(r.harvestEnd, startM, span);
      if (hR > hL) {
        ganttItems.push('<div class="cm-bar-harvest" style="left:' + hL + '%; width:' + (hR - hL) + '%;"></div>');
      }
    }
    if (r.sowStart != null && r.sowDot && r.sowDot !== 'none') {
      var sdPct = posToPercent(r.sowStart, startM, span);
      ganttItems.push('<div class="cm-dot cm-dot--' + esc(r.sowDot) + '" style="left:' + sdPct + '%;"></div>');
    }
    if (r.growStart != null && r.growDot && r.growDot !== 'none') {
      var gdPct = posToPercent(r.growStart, startM, span);
      ganttItems.push('<div class="cm-dot cm-dot--' + esc(r.growDot) + '" style="left:' + gdPct + '%;"></div>');
    }
    (r.extraMarks || []).forEach(function (mk) {
      var mp = posToPercent(mk.pos, startM, span);
      if (mp != null) {
        ganttItems.push('<div class="cm-dot cm-dot--' + (mk.color === 'red' ? 'red' : 'blue') + '" style="left:' + mp + '%;"></div>');
      }
    });
    (r.annotations || []).forEach(function (ann) {
      var ap = posToPercent(ann.pos, startM, span);
      if (ap != null) {
        ganttItems.push('<span class="cm-ann-label" style="left:' + ap + '%;">' + esc(ann.text) + '</span>');
      }
    });
    return ganttItems.join('');
  }

  function renderMobileCardsView(wrap, groups, analysis, summaryStats) {
    var months = getTimelineMonths(state.plan);
    var startM = parseInt(state.plan.startMonth, 10) || 1;
    var span = months.length;

    var monthLabelsHtml = months.map(function (m) {
      return '<span>' + m.label.replace('月', '') + '</span>';
    }).join('');
    var bgColsHtml = months.map(function (m) {
      return '<div class="' + (m.isDec ? 'is-dec' : '') + '"></div>';
    }).join('');

    var cardsHtml = groups.map(function (g) {
      var rk = g.ridgeNo;
      var meta = (state.plan.ridgeMeta && state.plan.ridgeMeta[rk]) || {};
      var metaTxt = [];
      if (meta.lengthM) metaTxt.push(meta.lengthM + 'm');
      if (meta.widthM) metaTxt.push('幅' + meta.widthM + 'm');
      var has3d = !!(meta && meta.une3dPlan && Array.isArray(meta.une3dPlan.items) && meta.une3dPlan.items.length);

      var rowsHtml = g.items.map(function (entry) {
        var r = entry.row;
        var rowIdx = entry.idx;
        var famSt = getFamilyStyle(r.family);
        var rotSt = getRotationStyle(r.rotation);
        var warnMsg = analysis.rowWarns[rowIdx] || '';
        var varAlertBadge = (global.PassionMapAlerts && r.variety && typeof global.PassionMapAlerts.buildVarietyBadgeHtml === 'function')
          ? global.PassionMapAlerts.buildVarietyBadgeHtml(r.crop, r.variety, { compact: true })
          : '';

        var metaChips = [];
        if (r.ph) metaChips.push('<span class="cm-m-meta-chip">pH ' + esc(r.ph) + '</span>');
        if (r.light) metaChips.push('<span class="cm-m-meta-chip">光 ' + esc(r.light) + '</span>');
        if (r.spacing !== '' && r.spacing != null) metaChips.push('<span class="cm-m-meta-chip">株間 ' + esc(r.spacing) + 'm</span>');
        if (r.quantity !== '' && r.quantity != null) metaChips.push('<span class="cm-m-meta-chip">' + esc(r.quantity) + '株</span>');

        return '<div class="cm-m-crop-card' + (warnMsg ? ' has-warn' : '') + '" data-edit-row="' + rowIdx + '">' +
          '  <div class="cm-m-crop-top">' +
          '    <div class="cm-m-crop-name-wrap">' +
          (warnMsg ? '<span class="cm-warn-dot">⚠️</span>' : '') +
          '      <span class="cm-m-crop-name">' + esc(r.crop || '(作物未設定)') + '</span>' +
          (r.variety ? ('<span class="cm-m-crop-variety">(' + esc(r.variety) + ')</span>') : '') +
          varAlertBadge +
          '    </div>' +
          '    <div class="cm-m-badges">' +
          (r.family ? ('<span class="cm-m-badge" style="background:' + famSt.bg + '; color:' + famSt.fg + ';">' + esc(r.family) + '</span>') : '') +
          '<span class="cm-m-badge" style="background:' + rotSt.bg + '; color:' + rotSt.fg + ';">連作' + esc(r.rotation || '0') + '</span>' +
          '    </div>' +
          '  </div>' +
          (metaChips.length ? ('<div class="cm-m-meta-row">' + metaChips.join('') + '</div>') : '') +
          (warnMsg ? ('<div class="cm-m-warn-box">⚠️ ' + esc(warnMsg) + '</div>') : '') +
          '  <div class="cm-m-timeline-wrap">' +
          '    <div class="cm-m-timeline-months" style="--cm-months:' + span + ';">' + monthLabelsHtml + '</div>' +
          '    <div class="cm-m-timeline">' +
          '      <div class="cm-m-timeline-grid" style="--cm-months:' + span + ';">' + bgColsHtml + '</div>' +
          buildGanttItemsHtml(r, startM, span) +
          '    </div>' +
          '  </div>' +
          '  <div class="cm-m-crop-actions">' +
          '    <button type="button" class="cm-btn cm-btn--primary" data-edit-row="' + rowIdx + '">✏️ 編集</button>' +
          '    <button type="button" class="cm-btn" data-dup-row="' + rowIdx + '">📋 複製</button>' +
          '    <button type="button" class="cm-btn cm-btn--danger" data-del-row="' + rowIdx + '">🗑 削除</button>' +
          '  </div>' +
          '</div>';
      }).join('');

      return '<section class="cm-m-ridge-card">' +
        '  <div class="cm-m-ridge-head">' +
        '    <div class="cm-m-ridge-title" data-ridge="' + esc(rk) + '">' +
        '      <strong>畝 ' + esc(rk) + '</strong>' +
        (metaTxt.length ? ('<span>' + esc(metaTxt.join(' / ')) + '</span>') : '') +
        '    </div>' +
        '    <div class="cm-m-ridge-actions">' +
        '      <button type="button" class="cm-ridge-3d-btn' + (has3d ? ' has-3d' : '') + '" style="margin-top:0; height:30px; padding:0 8px; font-size:11px;" data-ridge-3d="' + esc(rk) + '">🧊 3D</button>' +
        '      <button type="button" class="cm-btn cm-btn--sm" data-ridge="' + esc(rk) + '">⚙ 設定</button>' +
        '      <button type="button" class="cm-btn cm-btn--sm cm-btn--primary" data-add-ridge="' + esc(rk) + '">＋ 作物</button>' +
        '    </div>' +
        '  </div>' +
        '  <div class="cm-m-ridge-body">' + rowsHtml + '</div>' +
        '</section>';
    }).join('');

    wrap.innerHTML = [
      '<div class="cm-m-quickbar">',
      '  <div class="cm-m-quickbar-chips">' +
      '    <span class="cm-chip">畝: ' + groups.length + '</span>' +
      '    <span class="cm-chip">作付け: ' + (state.plan.rows || []).length + '</span>' +
      '    <span class="cm-chip">品目: ' + summaryStats.cropCount + '</span>' +
      '    <span class="cm-chip">株数: ' + summaryStats.totalQty.toLocaleString('ja-JP') + '</span>' +
      '  </div>',
      '  <div class="cm-m-quickbar-actions">',
      '    <button type="button" class="cm-btn cm-btn--primary" id="cmMobileAddRidge">＋ 畝追加</button>',
      '    <button type="button" class="cm-btn" id="cmMobileAddRow">＋ 作物追加</button>',
      '    <button type="button" class="cm-btn" id="cmMobileCadPick">🗺️ 圃場選択</button>',
      '  </div>',
      '</div>',
      '<div class="cm-m-ridge-list">' + cardsHtml + '</div>',
      '<button type="button" class="cm-btn cm-btn--primary cm-m-add-ridge-bottom" id="cmMobileAddRidgeBottom">＋ 新しい畝を追加</button>'
    ].join('\n');

    var bAddRidge = document.getElementById('cmMobileAddRidge');
    if (bAddRidge) bAddRidge.onclick = addNewRidge;
    var bAddRidgeBottom = document.getElementById('cmMobileAddRidgeBottom');
    if (bAddRidgeBottom) bAddRidgeBottom.onclick = addNewRidge;
    var bAddRow = document.getElementById('cmMobileAddRow');
    if (bAddRow) bAddRow.onclick = function () { addRowToRidge(''); };
    var bCad = document.getElementById('cmMobileCadPick');
    if (bCad) bCad.onclick = startMapFieldPickForMultiCrop;
  }

  function renderPlan() {
    if (!state.plan) state.plan = createEmptyPlan();
    ensureWorkPlanStruct(state.plan);
    populateHeaderSelects();
    updateDraftBadge();

    var wrap = document.getElementById('cmTableWrap');
    if (!wrap) return;

    var analysis = analyzeMultiCropPlan(state.plan, state.comparePlan);
    var checkBtn = document.getElementById('cmBtnCheck');
    if (checkBtn) {
      var errCount = analysis.issues.length;
      checkBtn.classList.toggle('has-issues', errCount > 0);
      checkBtn.textContent = errCount > 0 ? ('⚠️ 連作・pH (' + errCount + ')') : '⚠️ 連作チェック';
    }

    if (state.viewMode === 'workplan') {
      renderWorkPlanView(wrap);
      return;
    }

    var hintEl = document.getElementById('cmToolHintText');
    if (hintEl) hintEl.textContent = TOOL_HINTS[state.activeTool] || TOOL_HINTS.select;

    var fieldInfo = document.getElementById('cmFieldOriginText');
    if (fieldInfo) {
      if (state.plan.fieldName) {
        var fBadge = (global.PassionMapAlerts && typeof global.PassionMapAlerts.buildFieldBadgeHtml === 'function')
          ? global.PassionMapAlerts.buildFieldBadgeHtml(state.plan.fieldId, state.plan.fieldName)
          : '';
        fieldInfo.innerHTML = '連携圃場: ' + esc(state.plan.fieldName) + fBadge;
      } else {
        fieldInfo.textContent = '';
      }
    }

    var groups = groupRowsByRidge(state.plan.rows);
    var uniqCrops = {};
    var totalQty = 0;
    (state.plan.rows || []).forEach(function (r) {
      if (r.crop) uniqCrops[r.crop] = true;
      if (isFinite(Number(r.quantity))) totalQty += Number(r.quantity);
    });
    var summaryStats = { cropCount: Object.keys(uniqCrops).length, totalQty: totalQty };
    var summaryEl = document.getElementById('cmSummaryChips');
    if (summaryEl) {
      summaryEl.innerHTML = [
        '<span class="cm-chip">畝数: ' + groups.length + '</span>',
        '<span class="cm-chip">作付け行: ' + (state.plan.rows || []).length + '</span>',
        '<span class="cm-chip">品目数: ' + summaryStats.cropCount + '</span>',
        '<span class="cm-chip">合計株数: ' + summaryStats.totalQty.toLocaleString('ja-JP') + '</span>'
      ].join('');
    }

    if (!state.plan.rows || !state.plan.rows.length) {
      wrap.innerHTML = [
        '<div class="cm-empty-state">',
        '  <h4>🥗 多品目栽培計画（圃場別）を始めましょう</h4>',
        '  <p>地図から圃場を選んで畝CADを取り込み、科目・連作年数・適正pH・株間・数量と月別スケジュールを一画面で管理できます。</p>',
        '  <div class="cm-empty-actions">',
        '    <button type="button" class="cm-btn cm-btn--primary" id="cmEmptyCadImport">🗺️ 地図から圃場を選択</button>',
        '    <button type="button" class="cm-btn" id="cmEmptyAddRidge">＋ 手動で畝を追加</button>',
        '    <button type="button" class="cm-btn" id="cmEmptyLoadSample">📋 サンプル計画で試す</button>',
        '  </div>',
        '</div>'
      ].join('');
      var b1 = document.getElementById('cmEmptyAddRidge');
      if (b1) b1.onclick = addNewRidge;
      var b2 = document.getElementById('cmEmptyCadImport');
      if (b2) b2.onclick = startMapFieldPickForMultiCrop;
      var b3 = document.getElementById('cmEmptyLoadSample');
      if (b3) b3.onclick = loadSampleWithConfirm;
      return;
    }

    if (isMobileViewport() && state.mobileView === 'cards') {
      renderMobileCardsView(wrap, groups, analysis, summaryStats);
      return;
    }

    var months = getTimelineMonths(state.plan);
    var startM = parseInt(state.plan.startMonth, 10) || 1;
    var span = months.length;

    var headMonthsHtml = months.map(function (m) {
      return '<th class="' + esc(m.thClass) + '">' + esc(m.label) + '</th>';
    }).join('');

    var bgCellsHtml = months.map(function (m) {
      return '<div class="cm-timeline-month-bg' + (m.isDec ? ' is-dec' : '') + '"></div>';
    }).join('');

    var bodyHtml = '';
    groups.forEach(function (g) {
      var rk = g.ridgeNo;
      var meta = (state.plan.ridgeMeta && state.plan.ridgeMeta[rk]) || {};
      var lenTxt = meta.lengthM ? (meta.lengthM + 'm') : '';
      var spanLen = g.items.length;

      g.items.forEach(function (entry, itemPos) {
        var r = entry.row;
        var rowIdx = entry.idx;
        var famSt = getFamilyStyle(r.family);
        var rotSt = getRotationStyle(r.rotation);
        var warnMsg = analysis.rowWarns[rowIdx] || '';

        var trCls = [];
        if (itemPos === 0) trCls.push('cm-row-group-start');
        if (itemPos === spanLen - 1) trCls.push('cm-row-group-end');
        if (warnMsg) trCls.push('cm-row-has-warn');

        var ridgeCell = '';
        if (itemPos === 0) {
          var has3d = !!(meta && meta.une3dPlan && Array.isArray(meta.une3dPlan.items) && meta.une3dPlan.items.length);
          ridgeCell = '<td class="cm-col-ridge" rowspan="' + spanLen + '" data-ridge="' + esc(rk) + '" title="クリックで畝設定・作物の追加">' +
            '<span class="cm-ridge-num">' + esc(rk) + '</span>' +
            (lenTxt ? '<span class="cm-ridge-sub">' + esc(lenTxt) + '</span>' : '') +
            '<button type="button" class="cm-ridge-add-btn" data-add-ridge="' + esc(rk) + '">＋</button>' +
            '<button type="button" class="cm-ridge-3d-btn' + (has3d ? ' has-3d' : '') + '" data-ridge-3d="' + esc(rk) + '" title="' + (has3d ? '保存済み3D混植計画を再編集' : 'この畝を3D混植シミュレーターで開く') + '">🧊3D</button>' +
            '</td>';
        }

        var ganttHtml = buildGanttItemsHtml(r, startM, span);

        var cropTitle = (r.variety ? (r.crop + '（' + r.variety + '）') : r.crop) + (warnMsg ? ('\n⚠️ ' + warnMsg) : '');
        var varAlertBadge = (global.PassionMapAlerts && r.variety && typeof global.PassionMapAlerts.buildVarietyBadgeHtml === 'function')
          ? global.PassionMapAlerts.buildVarietyBadgeHtml(r.crop, r.variety, { compact: true })
          : '';

        bodyHtml += '<tr class="' + trCls.join(' ') + '" data-row-idx="' + rowIdx + '">' +
          ridgeCell +
          '<td class="cm-col-crop" data-edit-row="' + rowIdx + '" title="' + esc(cropTitle) + '">' +
          '  <span class="cm-crop-label">' +
          (warnMsg ? '<span class="cm-warn-dot" title="' + esc(warnMsg) + '">⚠️</span>' : '') +
          '<span class="cm-crop-name">' + esc(r.crop || '(未設定)') + '</span>' +
          varAlertBadge +
          '  </span>' +
          '</td>' +
          '<td class="cm-col-family" data-edit-row="' + rowIdx + '" style="background:' + famSt.bg + '; color:' + famSt.fg + ';">' + esc(r.family || '') + '</td>' +
          '<td class="cm-col-rotation" data-edit-row="' + rowIdx + '" style="background:' + rotSt.bg + '; color:' + rotSt.fg + ';">' + esc(r.rotation || '0') + '</td>' +
          '<td class="cm-col-ph" data-edit-row="' + rowIdx + '">' + esc(r.ph || '') + '</td>' +
          '<td class="cm-col-light" data-edit-row="' + rowIdx + '">' + esc(r.light || '') + '</td>' +
          '<td class="cm-col-spacing" data-edit-row="' + rowIdx + '">' + esc(r.spacing !== '' && r.spacing != null ? r.spacing : '') + '</td>' +
          '<td class="cm-col-qty" data-edit-row="' + rowIdx + '">' + esc(r.quantity !== '' && r.quantity != null ? r.quantity : '') + '</td>' +
          '<td class="cm-timeline-cell' + (state.activeTool === 'select' ? ' is-mode-select' : '') + '" colspan="' + span + '" data-timeline-row="' + rowIdx + '" style="--cm-months:' + span + ';">' +
          '  <div class="cm-timeline-grid">' + bgCellsHtml + '</div>' +
          ganttHtml +
          '</td>' +
          '<td class="cm-col-actions">' +
          '  <button type="button" class="cm-row-icon-btn" data-edit-row="' + rowIdx + '" title="詳細編集">✏️</button>' +
          '  <button type="button" class="cm-row-icon-btn" data-del-row="' + rowIdx + '" title="行を削除">🗑</button>' +
          '</td>' +
          '</tr>';
      });
    });

    wrap.innerHTML = [
      '<div class="cm-sheet-card">',
      '  <table class="cm-table">',
      '    <thead>',
      '      <tr>',
      '        <th class="cm-col-ridge">畝</th>',
      '        <th class="cm-col-crop">種類</th>',
      '        <th class="cm-col-family">科目</th>',
      '        <th class="cm-col-rotation">連作</th>',
      '        <th class="cm-col-ph">PH</th>',
      '        <th class="cm-col-light">光</th>',
      '        <th class="cm-col-spacing">株間</th>',
      '        <th class="cm-col-qty">数量</th>',
      headMonthsHtml,
      '        <th class="cm-col-actions">操作</th>',
      '      </tr>',
      '    </thead>',
      '    <tbody>',
      bodyHtml,
      '    </tbody>',
      '  </table>',
      '  <div class="cm-legend">',
      '    <span class="cm-legend-item"><span class="cm-legend-dot" style="background:#ef4444;"></span> 播種・育苗開始</span>',
      '    <span class="cm-legend-item"><span class="cm-legend-sow"></span> 育苗・発芽待ち期間</span>',
      '    <span class="cm-legend-item"><span class="cm-legend-dot" style="background:#2563eb;"></span> 定植・植付</span>',
      '    <span class="cm-legend-item"><span class="cm-legend-grow"></span> 生育期間</span>',
      '    <span class="cm-legend-item"><span class="cm-legend-harvest"></span> 収穫期間</span>',
      '    <span class="cm-legend-item">光: <b>○</b>=好光性 / <b>×</b>=嫌光性</span>',
      '    <span class="cm-legend-item">連作: <span style="background:#FF1744;padding:0 5px;border:1px solid #444;">5</span> 強注意 / <span style="background:#FF8A8A;padding:0 5px;border:1px solid #444;">2〜3</span> 注意 / <span style="background:#FFF9C4;padding:0 5px;border:1px solid #444;">1</span> 軽度 / <span style="background:#fff;padding:0 5px;border:1px solid #444;">0</span> 連作可</span>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function calcPosFromPointerEvent(cellEl, clientX) {
    var rect = cellEl.getBoundingClientRect();
    var startM = parseInt(state.plan && state.plan.startMonth, 10) || 1;
    var span = parseInt(state.plan && state.plan.monthSpan, 10) || 12;
    var ratio = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
    ratio = Math.max(0, Math.min(1, ratio));
    var raw = startM + ratio * span;
    var snapped = Math.round(raw * 6) / 6;
    return Math.round(Math.max(startM, Math.min(startM + span - 0.01, snapped)) * 100) / 100;
  }

  function handleTimelinePointerDown(ev) {
    var cell = ev.target.closest('.cm-timeline-cell');
    if (!cell || !state.plan) return;
    var rowIdx = parseInt(cell.getAttribute('data-timeline-row'), 10);
    if (!isFinite(rowIdx) || !state.plan.rows[rowIdx]) return;

    var tool = state.activeTool;
    var pos = calcPosFromPointerEvent(cell, ev.clientX);

    if (tool === 'select') {
      openRowEditModal(rowIdx);
      return;
    }
    if (tool === 'dot_red' || tool === 'dot_blue') {
      var r = state.plan.rows[rowIdx];
      r.extraMarks = r.extraMarks || [];
      r.extraMarks.push({ pos: pos, color: tool === 'dot_red' ? 'red' : 'blue' });
      markDirty(true);
      renderPlan();
      return;
    }
    if (tool === 'note') {
      openNoteModal(rowIdx, pos);
      return;
    }
    if (tool === 'erase') {
      eraseNearPos(rowIdx, pos);
      return;
    }

    if (tool === 'sow' || tool === 'grow' || tool === 'harvest') {
      ev.preventDefault();
      var preview = document.createElement('div');
      preview.className = 'cm-drag-preview';
      cell.appendChild(preview);
      state.drag = {
        cell: cell,
        rowIdx: rowIdx,
        tool: tool,
        startPos: pos,
        endPos: pos,
        preview: preview
      };
      updateDragPreview();
    }
  }

  function updateDragPreview() {
    if (!state.drag || !state.drag.preview || !state.plan) return;
    var startM = parseInt(state.plan.startMonth, 10) || 1;
    var span = parseInt(state.plan.monthSpan, 10) || 12;
    var lo = Math.min(state.drag.startPos, state.drag.endPos);
    var hi = Math.max(state.drag.startPos, state.drag.endPos);
    if (hi - lo < 0.16) hi = Math.min(startM + span - 0.01, lo + 0.33);
    var lPct = posToPercent(lo, startM, span);
    var rPct = posToPercent(hi, startM, span);
    state.drag.preview.style.left = lPct + '%';
    state.drag.preview.style.width = Math.max(1.2, rPct - lPct) + '%';
  }

  function handleTimelinePointerMove(ev) {
    if (!state.drag) return;
    state.drag.endPos = calcPosFromPointerEvent(state.drag.cell, ev.clientX);
    updateDragPreview();
  }

  function handleTimelinePointerUp() {
    if (!state.drag) return;
    var d = state.drag;
    state.drag = null;
    if (d.preview && d.preview.parentNode) d.preview.parentNode.removeChild(d.preview);

    var r = state.plan && state.plan.rows[d.rowIdx];
    if (!r) return;
    var startM = parseInt(state.plan.startMonth, 10) || 1;
    var span = parseInt(state.plan.monthSpan, 10) || 12;
    var lo = Math.min(d.startPos, d.endPos);
    var hi = Math.max(d.startPos, d.endPos);
    if (hi - lo < 0.16) {
      hi = Math.min(startM + span - 0.01, Math.round((lo + 0.5) * 100) / 100);
    }

    if (d.tool === 'sow') {
      r.sowStart = lo;
      r.sowEnd = hi;
      if (!r.sowDot || r.sowDot === 'none') r.sowDot = 'red';
    } else if (d.tool === 'grow') {
      r.growStart = lo;
      r.growEnd = hi;
      if (!r.growDot || r.growDot === 'none') r.growDot = 'blue';
    } else if (d.tool === 'harvest') {
      r.harvestStart = lo;
      r.harvestEnd = hi;
    }
    markDirty(true);
    renderPlan();
  }

  function eraseNearPos(rowIdx, pos) {
    var r = state.plan && state.plan.rows[rowIdx];
    if (!r) return;
    var tol = 0.4;
    if (Array.isArray(r.annotations) && r.annotations.length) {
      var annIdx = r.annotations.findIndex(function (a) { return Math.abs(a.pos - pos) <= tol; });
      if (annIdx >= 0) {
        r.annotations.splice(annIdx, 1);
        markDirty(true);
        renderPlan();
        return;
      }
    }
    if (Array.isArray(r.extraMarks) && r.extraMarks.length) {
      var mkIdx = r.extraMarks.findIndex(function (m) { return Math.abs(m.pos - pos) <= tol; });
      if (mkIdx >= 0) {
        r.extraMarks.splice(mkIdx, 1);
        markDirty(true);
        renderPlan();
        return;
      }
    }
    if (r.harvestStart != null && r.harvestEnd != null && pos >= r.harvestStart - 0.2 && pos <= r.harvestEnd + 0.2) {
      r.harvestStart = null;
      r.harvestEnd = null;
    } else if (r.growStart != null && r.growEnd != null && pos >= r.growStart - 0.2 && pos <= r.growEnd + 0.2) {
      r.growStart = null;
      r.growEnd = null;
    } else if (r.sowStart != null && r.sowEnd != null && pos >= r.sowStart - 0.2 && pos <= r.sowEnd + 0.2) {
      r.sowStart = null;
      r.sowEnd = null;
    }
    markDirty(true);
    renderPlan();
  }

  function buildPeriodSelectOptions(includeEmpty) {
    var months = getTimelineMonths(state.plan);
    var html = includeEmpty ? '<option value="">（なし）</option>' : '';
    var slotNames = ['上旬(前)', '上旬(後)', '中旬(前)', '中旬(後)', '下旬(前)', '下旬(後)'];
    months.forEach(function (m) {
      for (var s = 0; s < 6; s++) {
        var v = Math.round((m.posStart + s / 6) * 100) / 100;
        html += '<option value="' + v + '">' + m.label + ' ' + slotNames[s] + '</option>';
      }
    });
    var lastM = months[months.length - 1];
    if (lastM) {
      var endV = Math.round((lastM.posEnd - 0.01) * 100) / 100;
      html += '<option value="' + endV + '">' + lastM.label + ' 末</option>';
    }
    return html;
  }

  function setNearestPeriodSelect(selId, val) {
    var sel = document.getElementById(selId);
    if (!sel) return;
    if (val == null || val === '' || !isFinite(Number(val))) {
      sel.value = '';
      return;
    }
    var target = Number(val);
    var bestVal = '';
    var bestDiff = 999;
    for (var i = 0; i < sel.options.length; i++) {
      var ov = sel.options[i].value;
      if (!ov) continue;
      var diff = Math.abs(Number(ov) - target);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestVal = ov;
      }
    }
    sel.value = bestVal;
  }

  function renderEditAnnotationsList(anns) {
    var wrap = document.getElementById('cmEditAnnList');
    if (!wrap) return;
    var optsHtml = buildPeriodSelectOptions(false);
    if (!anns || !anns.length) {
      wrap.innerHTML = '<div style="font-size:12px; color:#64748b;">注釈はありません（「＋ 注釈追加」またはタイムラインの「🏷️ 注釈」ツールで追加できます）</div>';
      return;
    }
    wrap.innerHTML = anns.map(function (a, i) {
      return '<div class="cm-ann-row" data-ann-idx="' + i + '">' +
        '<select class="cm-select cm-ann-pos-sel" style="width:150px;">' + optsHtml + '</select>' +
        '<input type="text" class="cm-input cm-ann-text-inp" value="' + esc(a.text) + '" maxlength="30" placeholder="寒冷紗 / P棚 など">' +
        '<button type="button" class="cm-btn cm-btn--sm cm-btn--danger cm-ann-del-btn">×</button>' +
        '</div>';
    }).join('');
    var rowEls = wrap.querySelectorAll('.cm-ann-row');
    rowEls.forEach(function (el, i) {
      var sel = el.querySelector('.cm-ann-pos-sel');
      if (sel && anns[i]) {
        var bestVal = sel.options[0] ? sel.options[0].value : '';
        var bestDiff = 999;
        for (var j = 0; j < sel.options.length; j++) {
          var d = Math.abs(Number(sel.options[j].value) - Number(anns[i].pos));
          if (d < bestDiff) { bestDiff = d; bestVal = sel.options[j].value; }
        }
        sel.value = bestVal;
      }
    });
  }

  function collectEditAnnotationsFromDom() {
    var out = [];
    var rowEls = document.querySelectorAll('#cmEditAnnList .cm-ann-row');
    rowEls.forEach(function (el) {
      var sel = el.querySelector('.cm-ann-pos-sel');
      var inp = el.querySelector('.cm-ann-text-inp');
      var txt = inp ? String(inp.value || '').trim() : '';
      var pos = sel ? Number(sel.value) : NaN;
      if (txt && isFinite(pos)) out.push({ pos: pos, text: txt });
    });
    return out;
  }

  function openRowEditModal(rowIdx) {
    if (!state.plan || !state.plan.rows[rowIdx]) return;
    state.editingRowIndex = rowIdx;
    var r = state.plan.rows[rowIdx];

    var title = document.getElementById('cmRowEditTitle');
    if (title) title.textContent = '畝 ' + r.ridgeNo + ' — 作物の詳細編集';

    var optsHtml = buildPeriodSelectOptions(true);
    ['cmEditSowStart', 'cmEditSowEnd', 'cmEditGrowStart', 'cmEditGrowEnd', 'cmEditHarvestStart', 'cmEditHarvestEnd'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.innerHTML = optsHtml;
    });

    document.getElementById('cmEditRidgeNo').value = r.ridgeNo || '1';
    var cropInput = document.getElementById('cmEditCrop');
    cropInput.value = r.crop || '';
    cropInput.dataset.lastPresetCrop = String(r.crop || '').trim();
    document.getElementById('cmEditVariety').value = r.variety || '';
    document.getElementById('cmEditFamily').value = r.family || '';
    document.getElementById('cmEditRotation').value = r.rotation || '';
    document.getElementById('cmEditPh').value = r.ph || '';
    document.getElementById('cmEditLight').value = r.light || '';
    document.getElementById('cmEditSpacing').value = r.spacing !== '' && r.spacing != null ? r.spacing : '';
    document.getElementById('cmEditRowLines').value = r.rowLines !== '' && r.rowLines != null ? r.rowLines : '';
    document.getElementById('cmEditQuantity').value = r.quantity !== '' && r.quantity != null ? r.quantity : '';
    document.getElementById('cmEditSowDot').value = r.sowDot || 'red';
    document.getElementById('cmEditGrowDot').value = r.growDot || 'blue';
    document.getElementById('cmEditMemo').value = r.memo || '';

    setNearestPeriodSelect('cmEditSowStart', r.sowStart);
    setNearestPeriodSelect('cmEditSowEnd', r.sowEnd);
    setNearestPeriodSelect('cmEditGrowStart', r.growStart);
    setNearestPeriodSelect('cmEditGrowEnd', r.growEnd);
    setNearestPeriodSelect('cmEditHarvestStart', r.harvestStart);
    setNearestPeriodSelect('cmEditHarvestEnd', r.harvestEnd);

    renderEditAnnotationsList(r.annotations || []);
    document.querySelectorAll('#cmEditCropQuickChips .cm-crop-quick-chip').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-quick-crop') === String(r.crop || '').trim());
    });
    updateCmEditVarietyAlert_();
    var cmVarInp = document.getElementById('cmEditVariety');
    if (cmVarInp && !cmVarInp.dataset.alertBound) {
      cmVarInp.dataset.alertBound = '1';
      cmVarInp.addEventListener('input', updateCmEditVarietyAlert_);
    }
    var cmCropInp = document.getElementById('cmEditCrop');
    if (cmCropInp && !cmCropInp.dataset.alertBound) {
      cmCropInp.dataset.alertBound = '1';
      cmCropInp.addEventListener('input', updateCmEditVarietyAlert_);
    }
    document.getElementById('cmRowEditModal').style.display = 'flex';
  }

  function updateCmEditVarietyAlert_() {
    var box = document.getElementById('cmEditVarietyAlert');
    if (!box) return;
    if (!global.PassionMapAlerts) { box.style.display = 'none'; box.innerHTML = ''; return; }
    var crop = String((document.getElementById('cmEditCrop') || {}).value || '').trim();
    var variety = String((document.getElementById('cmEditVariety') || {}).value || '').trim();
    var alerts = variety ? global.PassionMapAlerts.getVarietyAlerts(crop, variety) : [];
    if (!alerts.length) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }
    var sev = global.PassionMapAlerts.getMaxSeverity(alerts);
    var isHigh = sev === 'high';
    var bg = isHigh ? '#FFEBEE' : '#FFF3E0';
    var bd = isHigh ? '#EF5350' : '#FFB74D';
    var fg = isHigh ? '#C62828' : '#E65100';
    var ic = isHigh ? '🚨' : '⚠️';
    box.style.display = 'block';
    box.innerHTML = '<div style="padding:5px 8px;border-radius:6px;background:' + bg + ';border:1px solid ' + bd + ';color:' + fg + ';font-size:11px;font-weight:bold;display:flex;justify-content:space-between;align-items:center;gap:6px;">' +
      '<span>' + ic + ' 品種問題 ' + alerts.length + '件: ' + esc(alerts[0].category || alerts[0].text || '') + '</span>' +
      '<button type="button" id="cmEditVarietyAlertBtn" style="padding:2px 7px;background:' + fg + ';color:#fff;border:none;border-radius:4px;font-size:10px;font-weight:bold;cursor:pointer;">詳細</button>' +
      '</div>';
    var btn = document.getElementById('cmEditVarietyAlertBtn');
    if (btn) btn.onclick = function () { global.PassionMapAlerts.openVarietyModal(crop, variety); };
  }

  function closeRowEditModal() {
    var m = document.getElementById('cmRowEditModal');
    if (m) m.style.display = 'none';
    state.editingRowIndex = -1;
  }

  function saveRowEditModal() {
    var idx = state.editingRowIndex;
    if (!state.plan || idx < 0 || !state.plan.rows[idx]) {
      closeRowEditModal();
      return;
    }
    var r = state.plan.rows[idx];
    r.ridgeNo = String(document.getElementById('cmEditRidgeNo').value || '1').trim() || '1';
    r.crop = String(document.getElementById('cmEditCrop').value || '').trim();
    r.variety = String(document.getElementById('cmEditVariety').value || '').trim();
    r.family = String(document.getElementById('cmEditFamily').value || '').trim();
    r.rotation = String(document.getElementById('cmEditRotation').value || '').trim();
    r.ph = String(document.getElementById('cmEditPh').value || '').trim();
    r.light = String(document.getElementById('cmEditLight').value || '').trim();
    var sp = document.getElementById('cmEditSpacing').value;
    r.spacing = sp === '' ? '' : Number(sp);
    var rl = document.getElementById('cmEditRowLines').value;
    r.rowLines = rl === '' ? '' : Number(rl);
    var qt = document.getElementById('cmEditQuantity').value;
    r.quantity = qt === '' ? '' : Number(qt);

    var ss = document.getElementById('cmEditSowStart').value;
    var se = document.getElementById('cmEditSowEnd').value;
    r.sowStart = ss === '' ? null : Number(ss);
    r.sowEnd = se === '' ? null : Number(se);
    if (r.sowStart != null && r.sowEnd != null && r.sowEnd < r.sowStart) {
      var tmpS = r.sowStart; r.sowStart = r.sowEnd; r.sowEnd = tmpS;
    }
    r.sowDot = document.getElementById('cmEditSowDot').value || 'red';

    var gs = document.getElementById('cmEditGrowStart').value;
    var ge = document.getElementById('cmEditGrowEnd').value;
    r.growStart = gs === '' ? null : Number(gs);
    r.growEnd = ge === '' ? null : Number(ge);
    if (r.growStart != null && r.growEnd != null && r.growEnd < r.growStart) {
      var tmpG = r.growStart; r.growStart = r.growEnd; r.growEnd = tmpG;
    }
    r.growDot = document.getElementById('cmEditGrowDot').value || 'blue';

    var hs = document.getElementById('cmEditHarvestStart').value;
    var he = document.getElementById('cmEditHarvestEnd').value;
    r.harvestStart = hs === '' ? null : Number(hs);
    r.harvestEnd = he === '' ? null : Number(he);
    if (r.harvestStart != null && r.harvestEnd != null && r.harvestEnd < r.harvestStart) {
      var tmpH = r.harvestStart; r.harvestStart = r.harvestEnd; r.harvestEnd = tmpH;
    }

    r.annotations = collectEditAnnotationsFromDom();
    r.memo = String(document.getElementById('cmEditMemo').value || '').trim();

    sortPlanRowsInPlace(state.plan);
    closeRowEditModal();
    markDirty(true);
    renderPlan();
  }

  function openRidgeEditModal(ridgeNo) {
    if (!state.plan) return;
    state.editingRidgeNo = String(ridgeNo);
    var meta = (state.plan.ridgeMeta && state.plan.ridgeMeta[ridgeNo]) || {};
    document.getElementById('cmRidgeEditTitle').textContent = '畝 ' + ridgeNo + ' の設定';
    document.getElementById('cmRidgeNoInput').value = ridgeNo;
    document.getElementById('cmRidgeLengthInput').value = meta.lengthM !== '' && meta.lengthM != null ? meta.lengthM : '';
    document.getElementById('cmRidgeWidthInput').value = meta.widthM !== '' && meta.widthM != null ? meta.widthM : '';
    document.getElementById('cmRidgeNoteInput').value = meta.note || '';
    document.getElementById('cmRidgeEditModal').style.display = 'flex';
  }

  function closeRidgeEditModal() {
    var m = document.getElementById('cmRidgeEditModal');
    if (m) m.style.display = 'none';
    state.editingRidgeNo = '';
  }

  function saveRidgeEditModal() {
    if (!state.plan) return;
    var oldNo = state.editingRidgeNo;
    var newNo = String(document.getElementById('cmRidgeNoInput').value || oldNo).trim() || oldNo;
    var lm = document.getElementById('cmRidgeLengthInput').value;
    var wm = document.getElementById('cmRidgeWidthInput').value;
    var nt = String(document.getElementById('cmRidgeNoteInput').value || '').trim();

    var prevMeta = (state.plan.ridgeMeta && state.plan.ridgeMeta[oldNo]) || {};
    state.plan.ridgeMeta = state.plan.ridgeMeta || {};
    if (newNo !== oldNo) {
      (state.plan.rows || []).forEach(function (r) {
        if (String(r.ridgeNo) === oldNo) r.ridgeNo = newNo;
      });
      delete state.plan.ridgeMeta[oldNo];
    }
    state.plan.ridgeMeta[newNo] = Object.assign({}, prevMeta, {
      lengthM: lm === '' ? '' : Number(lm),
      widthM: wm === '' ? '' : Number(wm),
      note: nt
    });
    sortPlanRowsInPlace(state.plan);
    closeRidgeEditModal();
    markDirty(true);
    renderPlan();
  }

  function openNoteModal(rowIdx, pos) {
    state.pendingNoteRowIndex = rowIdx;
    state.pendingNotePos = pos;
    var r = state.plan && state.plan.rows[rowIdx];
    var info = document.getElementById('cmNotePosInfo');
    if (info) {
      info.textContent = '畝 ' + (r ? r.ridgeNo : '') + ' / ' + (r && r.crop ? r.crop : '作物') + ' / 位置: ' + formatPosLabel(pos);
    }
    var inp = document.getElementById('cmNoteTextInput');
    if (inp) inp.value = '';
    document.getElementById('cmNoteModal').style.display = 'flex';
    if (inp) setTimeout(function () { inp.focus(); }, 30);
  }

  function closeNoteModal() {
    var m = document.getElementById('cmNoteModal');
    if (m) m.style.display = 'none';
    state.pendingNoteRowIndex = -1;
    state.pendingNotePos = null;
  }

  function confirmNoteModal() {
    var txt = String(document.getElementById('cmNoteTextInput').value || '').trim();
    var r = state.plan && state.plan.rows[state.pendingNoteRowIndex];
    if (r && txt && state.pendingNotePos != null) {
      r.annotations = r.annotations || [];
      r.annotations.push({ pos: state.pendingNotePos, text: txt });
      markDirty(true);
      renderPlan();
    }
    closeNoteModal();
  }

  function addNewRidge() {
    if (!state.plan) state.plan = createEmptyPlan();
    var groups = groupRowsByRidge(state.plan.rows);
    var nextNo = 1;
    if (groups.length) {
      var maxNum = -1;
      groups.forEach(function (g) {
        var n = parseInt(g.ridgeNo, 10);
        if (/^\d+$/.test(g.ridgeNo) && isFinite(n) && n > maxNum) maxNum = n;
      });
      nextNo = maxNum >= 0 ? (maxNum + 1) : (groups.length + 1);
    }
    var newRow = normalizeRow({ ridgeNo: String(nextNo), crop: '', rotation: '0' }, state.plan.rows.length);
    state.plan.rows.push(newRow);
    sortPlanRowsInPlace(state.plan);
    markDirty(true);
    renderPlan();
    var idx = state.plan.rows.findIndex(function (r) { return r.id === newRow.id; });
    if (idx >= 0) openRowEditModal(idx);
  }

  function addRowToRidge(ridgeNo) {
    if (!state.plan) state.plan = createEmptyPlan();
    var targetRidge = ridgeNo;
    if (targetRidge == null || targetRidge === '') {
      var groups = groupRowsByRidge(state.plan.rows);
      targetRidge = groups.length ? groups[groups.length - 1].ridgeNo : '1';
    }
    var newRow = normalizeRow({ ridgeNo: String(targetRidge), crop: '', rotation: '0' }, state.plan.rows.length);
    state.plan.rows.push(newRow);
    sortPlanRowsInPlace(state.plan);
    markDirty(true);
    renderPlan();
    var idx = state.plan.rows.findIndex(function (r) { return r.id === newRow.id; });
    if (idx >= 0) openRowEditModal(idx);
  }

  function duplicateRowAt(rowIdx) {
    if (!state.plan || !state.plan.rows[rowIdx]) return;
    var copy = clonePlan(state.plan.rows[rowIdx]);
    copy.id = genId('mcr');
    copy.sortOrder = (Number(copy.sortOrder) || 0) + 0.5;
    state.plan.rows.push(copy);
    sortPlanRowsInPlace(state.plan);
    markDirty(true);
    renderPlan();
  }

  function deleteRowAt(rowIdx) {
    if (!state.plan || !state.plan.rows[rowIdx]) return;
    var r = state.plan.rows[rowIdx];
    var label = '畝' + r.ridgeNo + '「' + (r.crop || '未設定') + '」';
    if (!confirm(label + ' の行を削除しますか？')) return;
    state.plan.rows.splice(rowIdx, 1);
    markDirty(true);
    renderPlan();
  }

  function loadSampleWithConfirm() {
    if (state.plan && state.plan.rows && state.plan.rows.length && state.dirty) {
      if (!confirm('編集中の内容をサンプル計画（0〜15畝モデル）で置き換えますか？')) return;
    }
    state.plan = buildSampleMultiCropPlan();
    markDirty(true);
    renderPlan();
  }

  function cloneToNextYear() {
    if (!state.plan) return;
    var nextY = String((parseInt(state.plan.fiscalYear, 10) || new Date().getFullYear()) + 1);
    if (!confirm('現在の計画を ' + nextY + '年度 の新規計画として複製しますか？')) return;
    var prevCompare = clonePlan(state.plan);
    var cloned = clonePlan(state.plan);
    cloned.id = '';
    cloned.settingKey = '';
    cloned.fiscalYear = nextY;
    cloned.title = nextY + '年 ' + (state.plan.fieldName || '多品目栽培計画');
    cloned.createdAt = '';
    cloned.updatedAt = '';
    cloned.rows = (cloned.rows || []).map(function (r, idx) {
      r.id = genId('mcr');
      r.sortOrder = idx;
      return r;
    });
    state.comparePlan = prevCompare;
    state.plan = cloned;
    markDirty(true);
    renderPlan();
  }

  async function saveCurrentPlan() {
    if (!state.plan) return;
    var titleInp = document.getElementById('cmTitleInput');
    if (titleInp) state.plan.title = String(titleInp.value || '').trim();
    if (!state.plan.title) {
      state.plan.title = (state.plan.fiscalYear || new Date().getFullYear()) + '年 多品目栽培計画';
    }
    var btn = document.getElementById('cmBtnSave');
    if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
    try {
      var userName = '';
      try {
        userName = (global.currentLoginUser && global.currentLoginUser.name) || global.currentUserName || '';
      } catch (e) {}
      var res = await global.callGAS('multiCropPlan_save', {
        item: state.plan,
        userName: userName
      });
      if (res && res.item) {
        state.plan = res.item;
        clearDraftLocal();
        markDirty(false);
        renderPlan();
        if (typeof global.customAlert === 'function') {
          global.customAlert('多品目栽培計画「' + state.plan.title + '」を保存しました。');
        } else {
          alert('多品目栽培計画「' + state.plan.title + '」を保存しました。');
        }
      }
    } catch (err) {
      console.error('multiCropPlan_save error:', err);
      alert('保存に失敗しました: ' + (err && err.message ? err.message : err));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '💾 保存'; }
    }
  }

  async function fetchPlanList() {
    if (typeof global.callGAS !== 'function') return [];
    var res = await global.callGAS('multiCropPlan_list');
    var items = (res && Array.isArray(res.items)) ? res.items : (Array.isArray(res) ? res : []);
    state.comparePlansCache = items;
    return items;
  }

  async function openPlanListModal() {
    var modal = document.getElementById('cmPlanListModal');
    var body = document.getElementById('cmPlanListBody');
    if (!modal || !body) return;
    modal.style.display = 'flex';
    body.innerHTML = '<div style="text-align:center; padding:24px; color:#64748b;">保存済みの計画を読み込み中...</div>';
    try {
      var items = await fetchPlanList();
      if (!items.length) {
        body.innerHTML = '<div style="text-align:center; padding:24px; color:#64748b;">保存済みの多品目栽培計画はまだありません。</div>';
        return;
      }
      body.innerHTML = items.map(function (it) {
        var upd = it.updatedAt ? new Date(it.updatedAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
        var ridges = groupRowsByRidge(it.rows || []).length;
        return '<div class="cm-plan-list-item">' +
          '<div style="flex:1; min-width:180px;">' +
          '  <div style="font-size:14px; font-weight:800; color:#0f172a;">' + esc(it.title || '無題の計画') + '</div>' +
          '  <div style="font-size:11.5px; color:#475569; margin-top:2px;">' +
          esc(it.fiscalYear || '') + '年度 ／ ' + esc(it.location || '拠点未設定') +
          (it.fieldName ? (' ／ ' + esc(it.fieldName)) : '') +
          ' ／ ' + ridges + '畝・' + (it.rows ? it.rows.length : 0) + '作付け' +
          (upd ? (' ／ 更新 ' + esc(upd)) : '') +
          '  </div>' +
          '</div>' +
          '<div style="display:flex; gap:6px;">' +
          '  <button type="button" class="cm-btn cm-btn--sm cm-btn--primary" data-load-plan="' + esc(it.id) + '">📂 開く</button>' +
          '  <button type="button" class="cm-btn cm-btn--sm cm-btn--danger" data-del-plan="' + esc(it.id) + '">🗑 削除</button>' +
          '</div>' +
          '</div>';
      }).join('');
    } catch (err) {
      body.innerHTML = '<div style="color:#dc2626; padding:16px;">一覧の取得に失敗しました: ' + esc(err && err.message ? err.message : err) + '</div>';
    }
  }

  function closePlanListModal() {
    var m = document.getElementById('cmPlanListModal');
    if (m) m.style.display = 'none';
  }

  async function loadPlanById(planId) {
    var items = state.comparePlansCache && state.comparePlansCache.length ? state.comparePlansCache : await fetchPlanList();
    var target = items.find(function (p) { return p.id === planId; });
    if (!target) {
      items = await fetchPlanList();
      target = items.find(function (p) { return p.id === planId; });
    }
    if (!target) {
      alert('計画が見つかりませんでした。');
      return;
    }
    state.plan = clonePlan(target);
    ensureWorkPlanStruct(state.plan);
    sortPlanRowsInPlace(state.plan);
    markDirty(false);
    closePlanListModal();
    renderPlan();
  }

  async function deletePlanById(planId) {
    if (!confirm('この多品目栽培計画を削除しますか？')) return;
    try {
      await global.callGAS('multiCropPlan_delete', { id: planId });
      if (state.plan && state.plan.id === planId) {
        state.plan.id = '';
        state.plan.settingKey = '';
      }
      await openPlanListModal();
    } catch (err) {
      alert('削除に失敗しました: ' + (err && err.message ? err.message : err));
    }
  }

  function computePolyLineLengthM(coords) {
    if (!Array.isArray(coords) || coords.length < 2) return 0;
    var toRad = Math.PI / 180;
    var total = 0;
    // ポリゴンの長辺を推定（連続辺の最大長、または周囲長の半分に近い値）
    var maxEdge = 0;
    for (var i = 0; i < coords.length; i++) {
      var a = coords[i];
      var b = coords[(i + 1) % coords.length];
      var lat1 = Number(a.lat), lng1 = Number(a.lng);
      var lat2 = Number(b.lat), lng2 = Number(b.lng);
      if (!isFinite(lat1) || !isFinite(lng1) || !isFinite(lat2) || !isFinite(lng2)) continue;
      var dLat = (lat2 - lat1) * toRad;
      var dLng = (lng2 - lng1) * toRad;
      var mLat = ((lat1 + lat2) / 2) * toRad;
      var x = dLng * Math.cos(mLat) * 6371000;
      var y = dLat * 6371000;
      var dist = Math.sqrt(x * x + y * y);
      total += dist;
      if (dist > maxEdge) maxEdge = dist;
    }
    var len = maxEdge > 0 ? maxEdge : (total / 2);
    return Math.round(len * 10) / 10;
  }

  function extractCadRidgesFromPolygon_(p) {
    var shapes = (typeof global.getCadRidgeShapes === 'function') ? global.getCadRidgeShapes(p) : [];
    if (!shapes || !shapes.length) return [];
    return shapes.map(function (entry, i) {
      var lbl = (typeof global.getCadRidgeLabel === 'function')
        ? global.getCadRidgeLabel(entry.une, entry.index)
        : String((entry.index != null ? entry.index : i) + 1);
      var mNum = String(lbl).match(/\d+/);
      var ridgeNo = mNum ? mNum[0] : String(i + 1);
      var lenM = computePolyLineLengthM(entry.coords);
      return { ridgeNo: ridgeNo, label: lbl, lengthM: lenM };
    });
  }

  function replacePlanWithCadRidges_(p, items, opts) {
    opts = opts || {};
    if (!p || !items || !items.length) return false;
    if (!state.plan) state.plan = createEmptyPlan();
    if (!opts.skipConfirm && state.plan.rows && state.plan.rows.length) {
      if (!confirm('現在の表を圃場「' + (p.name || '') + '」の畝CAD（' + items.length + '本）で置き換えますか？\n（二重計画を防ぐため置き換えで取り込みます）')) {
        return false;
      }
    }
    state.plan.rows = [];
    state.plan.ridgeMeta = {};
    state.plan.fieldId = p.id || '';
    state.plan.fieldName = p.name || '';
    if (p.location) {
      state.plan.location = p.location;
      state.cachedDekadTemps = null;
    }
    var curTitle = String(state.plan.title || '').trim();
    if (!curTitle || /^\d+年\s*多品目栽培計画/.test(curTitle)) {
      state.plan.title = (state.plan.fiscalYear || new Date().getFullYear()) + '年 ' + (p.name || '') + ' 多品目栽培計画';
    }

    var seen = {};
    items.forEach(function (it, idx) {
      state.plan.ridgeMeta[it.ridgeNo] = { lengthM: it.lengthM || '' };
      if (!seen[it.ridgeNo]) {
        state.plan.rows.push(normalizeRow({ ridgeNo: it.ridgeNo, crop: '', rotation: '0' }, idx));
        seen[it.ridgeNo] = true;
      }
    });
    sortPlanRowsInPlace(state.plan);
    markDirty(true);
    renderPlan();
    return true;
  }

  function startMapFieldPickForMultiCrop() {
    if (typeof global.jmguidePickFieldForMultiCrop_ === 'function') {
      global.jmguidePickFieldForMultiCrop_(function (p) {
        handleMultiCropMapFieldClick(p);
      });
      return;
    }
    ensureModalDom();
    var modal = document.getElementById('cmPlanModal');
    if (modal) modal.style.display = 'none';
    global.isMultiCropMapPicking = true;
    var banner = document.getElementById('cmMapPickBanner');
    if (banner) banner.style.display = 'flex';
    var msg = document.getElementById('cmMapPickMsg');
    if (msg) msg.textContent = '🗺️ 対象の圃場を地図からタップしてください';
    try {
      if (typeof global.infoWindow !== 'undefined' && global.infoWindow) global.infoWindow.close();
    } catch (e) {}
    if (global.PassionMapAlerts && typeof global.PassionMapAlerts.applyFieldAlertOverlaysOnMap === 'function') {
      global.PassionMapAlerts.applyFieldAlertOverlaysOnMap();
    }
  }

  function cancelMapFieldPickForMultiCrop() {
    global.isMultiCropMapPicking = false;
    var banner = document.getElementById('cmMapPickBanner');
    if (banner) banner.style.display = 'none';
    var modal = document.getElementById('cmPlanModal');
    if (modal) modal.style.display = 'flex';
    if (typeof global.updateMapVisuals === 'function') {
      global.updateMapVisuals();
    }
  }

  async function handleMultiCropMapFieldClick(p) {
    if (!p || p.isMarker) {
      if (typeof global.customAlert === 'function') global.customAlert('圃場（エリア）をタップしてください。');
      else alert('圃場（エリア）をタップしてください。');
      return;
    }
    global.isMultiCropMapPicking = false;
    var banner = document.getElementById('cmMapPickBanner');
    if (banner) banner.style.display = 'none';

    if (typeof global.ensureFullCadUneSimData_ === 'function') {
      try { await global.ensureFullCadUneSimData_(p); } catch (e) {}
    }
    var items = extractCadRidgesFromPolygon_(p);
    if (items.length > 0) {
      var modal = document.getElementById('cmPlanModal');
      if (modal) modal.style.display = 'flex';
      replacePlanWithCadRidges_(p, items);
      if (typeof global.updateMapVisuals === 'function') global.updateMapVisuals();
      return;
    }

    var goCad = confirm(
      '圃場「' + (p.name || '') + '」には畝CADデータがありません。\n' +
      'このまま畝CAD生成モードを開いて畝を作成しますか？\n' +
      '（CADで保存すると自動的にこの計画へ取り込まれます）'
    );
    if (!goCad || typeof global.openCADMode !== 'function') {
      var mBack = document.getElementById('cmPlanModal');
      if (mBack) mBack.style.display = 'flex';
      if (goCad && typeof global.openCADMode !== 'function') {
        alert('畝CAD機能（openCADMode）が読み込まれていません。');
      }
      return;
    }

    global._onCadClosedForMultiCrop = async function (info) {
      var fid = (info && info.fieldId) || p.id;
      var latestP = (global.loadedPolygons && fid && global.loadedPolygons[fid]) ? global.loadedPolygons[fid] : p;
      if (typeof global.ensureFullCadUneSimData_ === 'function') {
        try { await global.ensureFullCadUneSimData_(latestP); } catch (e) {}
      }
      var newItems = extractCadRidgesFromPolygon_(latestP);
      var mReturn = document.getElementById('cmPlanModal');
      if (mReturn) mReturn.style.display = 'flex';
      if (newItems.length > 0) {
        replacePlanWithCadRidges_(latestP, newItems);
      } else {
        renderPlan();
      }
    };
    global.openCADMode(p.id, { blank: true });
  }
  global.handleMultiCropMapFieldClick = handleMultiCropMapFieldClick;

  async function openCheckModal() {
    var modal = document.getElementById('cmCheckModal');
    var sel = document.getElementById('cmCheckCompareSelect');
    if (!modal || !sel) return;
    modal.style.display = 'flex';

    try {
      var list = await fetchPlanList();
      var curId = state.plan && state.plan.id;
      var others = list.filter(function (it) { return it.id !== curId; });
      sel.innerHTML = '<option value="">（同一計画内の重複のみチェック）</option>' +
        others.map(function (it) {
          return '<option value="' + esc(it.id) + '">' + esc((it.fiscalYear || '') + '年 ' + (it.title || '無題')) + '</option>';
        }).join('');
      if (state.comparePlan && state.comparePlan.id) {
        sel.value = state.comparePlan.id;
      }
    } catch (e) {}
    renderCheckModalBody();
  }

  function closeCheckModal() {
    var m = document.getElementById('cmCheckModal');
    if (m) m.style.display = 'none';
  }

  function renderCheckModalBody() {
    var body = document.getElementById('cmCheckResultsBody');
    if (!body) return;
    var analysis = analyzeMultiCropPlan(state.plan, state.comparePlan);
    if (!analysis.issues.length) {
      body.innerHTML = '<div class="cm-check-card cm-check-card--ok"><b>✅ 問題は見つかりませんでした</b><br>同一畝内での連作科目重複やpH乖離は検出されませんでした。</div>';
      return;
    }
    body.innerHTML = analysis.issues.map(function (iss) {
      var cls = iss.severity === 'error' ? 'cm-check-card--error' : 'cm-check-card--warn';
      var icon = iss.severity === 'error' ? '🚨' : '⚠️';
      return '<div class="cm-check-card ' + cls + '">' +
        '<div><b>' + icon + ' ' + esc(iss.title) + '</b></div>' +
        '<div style="margin-top:3px;">' + esc(iss.detail) + '</div>' +
        '</div>';
    }).join('');
  }

  // ============================================================================
  // 📅 年度作業計画書（1〜12月・上中下旬カレンダー）自動生成・編集・印刷
  // ============================================================================
  var JP_FALLBACK_TMEAN_12 = [5.5, 6.5, 9.6, 14.6, 19.1, 22.3, 26.2, 27.4, 23.9, 18.4, 12.8, 7.9];

  var CROP_CARE_RULES = [
    { match: 'ジャガイモ', actions: [{ base: 'start', delta: -2, text: 'ジャガイモの芽出し', color: 'red' }, { base: 'start', delta: 2, text: 'ジャガイモの土寄せ', color: '' }] },
    { match: 'サトイモ', actions: [{ base: 'start', delta: -2, text: 'サトイモの芽出し', color: 'red' }, { base: 'start', delta: 4, text: 'サトイモの土寄せ・敷き藁', color: '' }] },
    { match: 'サツマイモ', actions: [{ base: 'start', delta: -2, text: 'サツマイモの芽出し・苗準備', color: 'red' }] },
    { match: 'ムカゴ', actions: [{ fixedKey: '3-0', text: '長芋・ムカゴの芽出し', color: 'red' }] },
    { match: 'ミニトマト', actions: [{ base: 'grow', delta: 2, text: 'トマトの脇芽かき・誘引', color: '' }, { base: 'grow', delta: 3, text: 'トマトの花をゆすり授粉させる', color: '' }] },
    { match: 'トマト', actions: [{ base: 'grow', delta: 2, text: 'トマトの脇芽かき・誘引', color: '' }, { base: 'grow', delta: 3, text: 'トマトの花をゆすり授粉させる', color: '' }] },
    { match: 'ナス', actions: [{ base: 'grow', delta: 2, text: 'ナスの整枝', color: '' }, { base: 'grow', delta: 4, text: 'ナスに追肥・敷き藁', color: '' }] },
    { match: 'キュウリ', actions: [{ base: 'grow', delta: 2, text: 'キュウリの整枝・誘引', color: '' }] },
    { match: 'スイカ', actions: [{ base: 'grow', delta: 2, text: 'スイカの摘芯・整枝', color: '' }] },
    { match: 'ズッキーニ', actions: [{ base: 'start', delta: 3, text: 'ズッキーニの人工授粉', color: '' }] },
    { match: 'ピーマン', actions: [{ base: 'grow', delta: 2, text: 'ピーマンの整枝', color: '' }] },
    { match: 'トウガラシ', actions: [{ base: 'grow', delta: 2, text: 'トウガラシの整枝', color: '' }] },
    { match: 'エンドウマメ', actions: [{ base: 'start', delta: 1, text: 'エンドウマメのつる誘引・支柱立て', color: '' }] },
    { match: 'インゲンマメ', actions: [{ base: 'start', delta: 1, text: 'インゲンマメのつる誘引・支柱立て', color: '' }] },
    { match: 'ニガウリ', actions: [{ base: 'start', delta: 1, text: 'ニガウリのつる誘引・支柱立て', color: '' }] },
    { match: 'ゴーヤ', actions: [{ base: 'start', delta: 1, text: 'ゴーヤのつる誘引・支柱立て', color: '' }] },
    { match: 'アスパラガス', actions: [{ fixedKey: '2-2', text: 'アスパラガスに元肥・株元手入れ', color: '' }] },
    { match: 'ウド', actions: [{ fixedKey: '2-2', text: 'ウドに元肥・株元手入れ', color: '' }] }
  ];

  var SEASONAL_ROUTINE_PRESET = {
    items: {
      '1-0': ['年度計画の作成', '下草・竹刈', '落葉浚い'],
      '1-1': ['下草・竹刈', '落葉浚い'],
      '1-2': ['下草・竹刈', '落葉浚い'],
      '2-0': ['下草・竹刈', '落葉浚い'],
      '2-1': ['下草・竹刈', '落葉浚い'],
      '2-2': ['下草・竹刈', '落葉浚い'],
      '3-0': ['下草・竹刈', '落葉浚い'],
      '3-1': ['下草・竹刈', '落葉浚い'],
      '3-2': ['下草・竹刈', '落葉浚い'],
      '4-0': ['下草・竹刈', '落葉浚い'],
      '4-1': ['下草・竹刈', '落葉浚い'],
      '8-0': ['夏野菜の片づけ'],
      '9-0': ['台風の準備'],
      '12-0': ['下草・竹刈', '落葉浚い'],
      '12-1': ['下草・竹刈', '落葉浚い'],
      '12-2': ['下草・竹刈', '落葉浚い']
    },
    weatherNotes: {
      '4-2': '晩霜の恐れなくなる',
      '12-0': '初霜観測',
      '12-1': '初氷観測'
    }
  };

  function posToCalendarDekad(pos) {
    if (pos == null || !isFinite(Number(pos))) return null;
    var p = Number(pos);
    var mBase = Math.floor(p);
    var calMonth = ((mBase - 1) % 12) + 1;
    var frac = p - mBase;
    var dekad = Math.min(2, Math.max(0, Math.floor(frac * 3)));
    return { month: calMonth, dekad: dekad, linearIdx: (calMonth - 1) * 3 + dekad };
  }

  function shiftCalendarDekad(calMonth, dekad, delta) {
    var idx = ((calMonth - 1) * 3 + dekad + (delta || 0)) % 36;
    if (idx < 0) idx += 36;
    var m = Math.floor(idx / 3) + 1;
    var d = idx % 3;
    return { month: m, dekad: d, key: m + '-' + d };
  }

  function extractDekadTempsFromHalfDekads(halfDekads) {
    if (!Array.isArray(halfDekads) || halfDekads.length < 72) return null;
    var out = {};
    for (var m = 1; m <= 12; m++) {
      for (var d = 0; d < 3; d++) {
        var idx1 = (m - 1) * 6 + d * 2;
        var idx2 = idx1 + 1;
        var a = halfDekads[idx1] && halfDekads[idx1].tmean;
        var b = halfDekads[idx2] && halfDekads[idx2].tmean;
        var vals = [];
        if (a != null && isFinite(Number(a))) vals.push(Number(a));
        if (b != null && isFinite(Number(b))) vals.push(Number(b));
        if (vals.length) {
          var avg = vals.reduce(function (s, v) { return s + v; }, 0) / vals.length;
          out[m + '-' + d] = Math.round(avg);
        }
      }
    }
    return out;
  }

  function resolveDekadTemps(plan) {
    var loc = String((plan && plan.location) || '').trim();
    if (state.cachedDekadTemps && state.cachedTempLoc === loc) {
      return state.cachedDekadTemps;
    }

    var tg = global.PassionMapTempGuide;
    var ss = global.PassionMapSolarSpacing;
    if (tg && typeof tg.buildFallbackTempNormals === 'function') {
      var lat = null;
      if (loc && ss && typeof ss.resolveLocationCoords === 'function') {
        var coord = ss.resolveLocationCoords(loc);
        if (coord && isFinite(Number(coord.lat))) lat = Number(coord.lat);
      }
      var fb = tg.buildFallbackTempNormals(lat, '');
      var fbMap = extractDekadTempsFromHalfDekads(fb && fb.halfDekads);
      if (fbMap) {
        state.cachedDekadTemps = fbMap;
        state.cachedTempLoc = loc;
      }
      if (loc && typeof tg.fetchLocationTempNormals === 'function') {
        tg.fetchLocationTempNormals(loc, '').then(function (norm) {
          var fetchedMap = extractDekadTempsFromHalfDekads(norm && norm.halfDekads);
          if (fetchedMap && state.plan && String(state.plan.location || '').trim() === loc) {
            state.cachedDekadTemps = fetchedMap;
            state.cachedTempLoc = loc;
            if (state.viewMode === 'workplan') renderPlan();
          }
        }).catch(function () {});
      }
      if (fbMap) return fbMap;
    }

    var map = {};
    for (var m = 1; m <= 12; m++) {
      var cur = JP_FALLBACK_TMEAN_12[m - 1];
      var prev = JP_FALLBACK_TMEAN_12[(m + 10) % 12];
      var next = JP_FALLBACK_TMEAN_12[m % 12];
      map[m + '-0'] = Math.round(prev * 0.25 + cur * 0.75);
      map[m + '-1'] = Math.round(cur);
      map[m + '-2'] = Math.round(cur * 0.75 + next * 0.25);
    }
    state.cachedDekadTemps = map;
    state.cachedTempLoc = loc;
    return map;
  }

  function formatAnnotationWorkText(crop, annText) {
    var t = String(annText || '').trim();
    if (!t) return '';
    if (t === '寒冷紗') return crop + 'の寒冷紗設置';
    if (t === '不織布') return crop + 'の不織布掛け';
    if (t === '棚' || t === 'P棚') return crop + 'の棚・支柱立て';
    if (t === 'トンネル') return crop + 'のトンネル設置';
    if (t === 'マルチ') return crop + 'のマルチ張り';
    if (t === '苗') return crop + 'の苗準備';
    if (t === 'P') return crop + '（マルチ/P資材）';
    return crop + '（' + t + '）';
  }

  function buildWorkPlanData(plan) {
    plan = plan || state.plan || createEmptyPlan();
    var wp = ensureWorkPlanStruct(plan);
    var hiddenMap = {};
    (wp.hiddenAutoKeys || []).forEach(function (k) { hiddenMap[k] = true; });
    var dekadTemps = resolveDekadTemps(plan);

    var cells = {};
    for (var m = 1; m <= 12; m++) {
      for (var d = 0; d < 3; d++) {
        var key = m + '-' + d;
        var overrideT = wp.tempOverrides && wp.tempOverrides[key];
        var autoT = dekadTemps[key] != null ? dekadTemps[key] : JP_FALLBACK_TMEAN_12[m - 1];
        cells[key] = {
          key: key,
          month: m,
          dekad: d,
          autoMap: {},
          autoItems: [],
          customItems: (wp.customItems && Array.isArray(wp.customItems[key])) ? wp.customItems[key].slice() : [],
          weatherNote: (wp.weatherNotes && wp.weatherNotes[key]) || '',
          temp: (overrideT !== '' && overrideT != null && isFinite(Number(overrideT))) ? Number(overrideT) : autoT,
          hasTempOverride: (overrideT !== '' && overrideT != null && isFinite(Number(overrideT)))
        };
      }
    }

    function pushAuto(cellKey, text, color, ridgeNo) {
      if (!cellKey || !text || !cells[cellKey]) return;
      var bucket = cells[cellKey].autoMap;
      if (!bucket[text]) {
        bucket[text] = {
          autoKey: cellKey + '|' + text,
          text: text,
          color: color === 'red' ? 'red' : '',
          ridges: [],
          hidden: !!hiddenMap[cellKey + '|' + text]
        };
      } else if (color === 'red') {
        bucket[text].color = 'red';
      }
      if (ridgeNo && bucket[text].ridges.indexOf(String(ridgeNo)) < 0) {
        bucket[text].ridges.push(String(ridgeNo));
      }
    }

    (plan.rows || []).forEach(function (r) {
      var crop = String(r.crop || '').trim();
      if (!crop) return;
      var ridgeNo = String(r.ridgeNo || '').trim();
      var sowPos = posToCalendarDekad(r.sowStart);
      var growPos = posToCalendarDekad(r.growStart);
      var harvPos = posToCalendarDekad(r.harvestStart);

      if (sowPos) {
        if (r.sowDot === 'blue') {
          var sbKey = shiftCalendarDekad(sowPos.month, sowPos.dekad, 0).key;
          if (wp.showPrep) pushAuto(sbKey, crop + 'の植付・芽出し準備', '', ridgeNo);
        } else {
          var sKey = shiftCalendarDekad(sowPos.month, sowPos.dekad, 0).key;
          pushAuto(sKey, crop + 'の種蒔', '', ridgeNo);
          if (wp.showPrep) {
            var spKey = shiftCalendarDekad(sowPos.month, sowPos.dekad, -1).key;
            pushAuto(spKey, crop + 'の種蒔準備', '', ridgeNo);
          }
        }
      }

      if (growPos && r.growDot === 'blue') {
        var gKey = shiftCalendarDekad(growPos.month, growPos.dekad, 0).key;
        pushAuto(gKey, crop + 'の植付', '', ridgeNo);
        if (wp.showPrep && !sowPos) {
          var gpKey = shiftCalendarDekad(growPos.month, growPos.dekad, -1).key;
          pushAuto(gpKey, crop + 'の植付準備', '', ridgeNo);
        }
      }

      if (wp.showHarvestStart && harvPos) {
        var hKey = shiftCalendarDekad(harvPos.month, harvPos.dekad, 0).key;
        pushAuto(hKey, crop + 'の収穫開始', '', ridgeNo);
      }

      if (wp.showCare) {
        var startRef = growPos || sowPos;
        CROP_CARE_RULES.forEach(function (rule) {
          if (crop.indexOf(rule.match) < 0) return;
          rule.actions.forEach(function (act) {
            if (act.fixedKey) {
              pushAuto(act.fixedKey, act.text, act.color, ridgeNo);
              return;
            }
            var ref = act.base === 'grow' ? growPos : startRef;
            if (!ref) return;
            var shifted = shiftCalendarDekad(ref.month, ref.dekad, act.delta || 0);
            pushAuto(shifted.key, act.text, act.color, ridgeNo);
          });
        });

        if ((crop.indexOf('タマネギ') >= 0 || crop.indexOf('ニンニク') >= 0) && r.growStart != null && (r.growStart < 3.5 || r.growStart >= 10.5)) {
          pushAuto('2-0', crop + 'の追肥', '', ridgeNo);
          pushAuto('3-2', crop + 'の追肥', '', ridgeNo);
        }

        (r.annotations || []).forEach(function (ann) {
          var ap = posToCalendarDekad(ann.pos);
          if (!ap) return;
          var txt = formatAnnotationWorkText(crop, ann.text);
          if (txt) pushAuto(shiftCalendarDekad(ap.month, ap.dekad, 0).key, txt, '', ridgeNo);
        });
      }
    });

    Object.keys(cells).forEach(function (ck) {
      var cell = cells[ck];
      cell.autoItems = Object.keys(cell.autoMap).map(function (t) {
        var entry = cell.autoMap[t];
        var ridgeSuffix = (wp.showRidgeNums && entry.ridges.length)
          ? ('（畝' + entry.ridges.sort(compareRidgeKeys).join('・') + '）')
          : '';
        return {
          autoKey: entry.autoKey,
          text: entry.text,
          displayText: entry.text + ridgeSuffix,
          color: entry.color,
          ridges: entry.ridges,
          hidden: entry.hidden
        };
      });
    });

    return {
      title: wp.title || ((plan.fiscalYear || new Date().getFullYear()) + '年度作業計画書'),
      workPlan: wp,
      cells: cells
    };
  }

  function applySeasonalRoutinesToWorkPlan() {
    if (!state.plan) return;
    var wp = ensureWorkPlanStruct(state.plan);
    var added = 0;
    Object.keys(SEASONAL_ROUTINE_PRESET.items).forEach(function (ck) {
      wp.customItems[ck] = wp.customItems[ck] || [];
      SEASONAL_ROUTINE_PRESET.items[ck].forEach(function (txt) {
        var exists = wp.customItems[ck].some(function (it) { return it.text === txt; });
        if (!exists) {
          wp.customItems[ck].push({ id: genId('wpi'), text: txt, color: '' });
          added++;
        }
      });
    });
    Object.keys(SEASONAL_ROUTINE_PRESET.weatherNotes).forEach(function (ck) {
      if (!wp.weatherNotes[ck]) {
        wp.weatherNotes[ck] = SEASONAL_ROUTINE_PRESET.weatherNotes[ck];
        added++;
      }
    });
    markDirty(true);
    renderPlan();
    if (added === 0 && typeof global.customAlert === 'function') {
      global.customAlert('季節の定例作業はすでに入力されています。');
    }
  }

  function buildWorkPlanSheetHtml(data, opts) {
    opts = opts || {};
    var wp = data.workPlan;
    var subMeta = [
      state.plan && state.plan.location ? ('拠点: ' + state.plan.location) : '',
      state.plan && state.plan.fieldName ? ('圃場: ' + state.plan.fieldName) : ''
    ].filter(Boolean).join(' ／ ');

    var rowsHtml = '';
    var pairs = [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12]];
    var dekadNames = ['上旬', '中旬', '下旬'];

    pairs.forEach(function (pair) {
      var mL = pair[0];
      var mR = pair[1];
      rowsHtml += '<tr>' +
        '<th colspan="3" class="cm-wp-month-th cm-wp-m' + mL + '">' + mL + '月</th>' +
        '<th colspan="3" class="cm-wp-month-th cm-wp-m' + mR + '">' + mR + '月</th>' +
        '</tr>';
      rowsHtml += '<tr>' +
        dekadNames.map(function (dn) { return '<th class="cm-wp-dekad-th">' + dn + '</th>'; }).join('') +
        dekadNames.map(function (dn) { return '<th class="cm-wp-dekad-th">' + dn + '</th>'; }).join('') +
        '</tr>';
      rowsHtml += '<tr>';
      [mL, mR].forEach(function (m) {
        for (var d = 0; d < 3; d++) {
          var ck = m + '-' + d;
          var cell = data.cells[ck];
          var visibleAuto = cell.autoItems.filter(function (it) { return !it.hidden; });
          var itemsHtml = visibleAuto.map(function (it) {
            return '<li class="cm-wp-item' + (it.color === 'red' ? ' is-red' : '') + '">' + esc(it.displayText) + '</li>';
          }).join('') + (cell.customItems || []).map(function (it) {
            return '<li class="cm-wp-item' + (it.color === 'red' ? ' is-red' : '') + '">' + esc(it.text) + '</li>';
          }).join('');

          var footHtml = '';
          if (cell.weatherNote || wp.showTemps) {
            footHtml += '<div class="cm-wp-cell-foot">';
            if (cell.weatherNote) {
              footHtml += '<div class="cm-wp-weather-note">' + esc(cell.weatherNote) + '</div>';
            }
            if (wp.showTemps) {
              var tCls = cell.temp >= 16 ? 'is-warm' : 'is-cool';
              footHtml += '<div class="cm-wp-temp ' + tCls + '">' + esc(cell.temp) + '℃</div>';
            }
            footHtml += '</div>';
          }

          rowsHtml += '<td class="cm-wp-cell" data-wp-cell="' + ck + '" title="クリックして' + m + '月' + dekadNames[d] + 'の作業を編集">' +
            '<div class="cm-wp-cell-inner">' +
            '<ul class="cm-wp-items">' + itemsHtml + '</ul>' +
            footHtml +
            '</div>' +
            '</td>';
        }
      });
      rowsHtml += '</tr>';
    });

    return [
      '<div class="cm-wp-sheet">',
      '  <div class="cm-wp-head">',
      '    <h2 class="cm-wp-title">' + esc(data.title) + '</h2>',
      (subMeta ? ('    <span class="cm-wp-submeta">' + esc(subMeta) + '</span>') : ''),
      '  </div>',
      '  <table class="cm-wp-table">',
      '    <tbody>' + rowsHtml + '</tbody>',
      '  </table>',
      '</div>'
    ].join('\n');
  }

  function buildWorkPlanMobileHtml(data) {
    var wp = data.workPlan;
    var dekadNames = ['上旬', '中旬', '下旬'];
    var subMeta = [
      state.plan && state.plan.location ? ('拠点: ' + state.plan.location) : '',
      state.plan && state.plan.fieldName ? ('圃場: ' + state.plan.fieldName) : ''
    ].filter(Boolean).join(' ／ ');

    var cards = [];
    for (var m = 1; m <= 12; m++) {
      var rowsHtml = '';
      for (var d = 0; d < 3; d++) {
        var ck = m + '-' + d;
        var cell = data.cells[ck];
        var visibleAuto = cell.autoItems.filter(function (it) { return !it.hidden; });
        var itemsHtml = visibleAuto.map(function (it) {
          return '<li class="cm-wp-item' + (it.color === 'red' ? ' is-red' : '') + '">' + esc(it.displayText) + '</li>';
        }).join('') + (cell.customItems || []).map(function (it) {
          return '<li class="cm-wp-item' + (it.color === 'red' ? ' is-red' : '') + '">' + esc(it.text) + '</li>';
        }).join('');
        var tCls = cell.temp >= 16 ? 'is-warm' : 'is-cool';
        rowsHtml += '<div class="cm-wp-m-dekad" data-wp-cell="' + ck + '">' +
          '  <div class="cm-wp-m-dekad-label">' +
          '    <span class="cm-wp-m-dekad-name">' + dekadNames[d] + '</span>' +
          (wp.showTemps ? ('<span class="cm-wp-temp ' + tCls + '">' + esc(cell.temp) + '℃</span>') : '') +
          '  </div>' +
          '  <div class="cm-wp-m-dekad-body">' +
          (itemsHtml ? ('<ul class="cm-wp-items">' + itemsHtml + '</ul>') : '<span class="cm-wp-m-empty">予定なし（タップで追加）</span>') +
          (cell.weatherNote ? ('<div class="cm-wp-weather-note">' + esc(cell.weatherNote) + '</div>') : '') +
          '  </div>' +
          '  <span class="cm-wp-m-edit-hint">✎</span>' +
          '</div>';
      }
      cards.push(
        '<div class="cm-wp-m-card">' +
        '  <div class="cm-wp-m-head cm-wp-m' + m + '"><span>' + m + '月</span></div>' +
        rowsHtml +
        '</div>'
      );
    }

    return [
      '<div class="cm-wp-mobile-list">',
      '  <div class="cm-wp-head" style="margin-bottom:2px;">',
      '    <h2 class="cm-wp-title" style="font-size:18px;">' + esc(data.title) + '</h2>',
      (subMeta ? ('    <span class="cm-wp-submeta" style="position:static;">' + esc(subMeta) + '</span>') : ''),
      '  </div>',
      cards.join('\n'),
      '</div>'
    ].join('\n');
  }

  function renderWorkPlanView(wrap) {
    var data = buildWorkPlanData(state.plan);
    var wp = data.workPlan;
    var bodyContent = isMobileViewport() ? buildWorkPlanMobileHtml(data) : buildWorkPlanSheetHtml(data);

    wrap.innerHTML = [
      '<div class="cm-wp-toolbar">',
      '  <div class="cm-wp-opts">',
      '    <label class="cm-wp-opt-label"><input type="checkbox" id="cmWpOptPrep"' + (wp.showPrep ? ' checked' : '') + '> 播種・植付準備</label>',
      '    <label class="cm-wp-opt-label"><input type="checkbox" id="cmWpOptCare"' + (wp.showCare ? ' checked' : '') + '> 芽出し・整枝・管理</label>',
      '    <label class="cm-wp-opt-label"><input type="checkbox" id="cmWpOptHarv"' + (wp.showHarvestStart ? ' checked' : '') + '> 収穫開始</label>',
      '    <label class="cm-wp-opt-label"><input type="checkbox" id="cmWpOptRidge"' + (wp.showRidgeNums ? ' checked' : '') + '> 畝番号表示</label>',
      '    <label class="cm-wp-opt-label"><input type="checkbox" id="cmWpOptTemp"' + (wp.showTemps ? ' checked' : '') + '> 平年気温</label>',
      '  </div>',
      '  <div class="cm-wp-toolbar-actions" style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">',
      '    <input type="text" id="cmWpTitleOverride" class="cm-input" style="height:28px; width:190px; font-size:12px;" value="' + esc(wp.title) + '" placeholder="表題（空なら年度作業計画書）">',
      '    <button type="button" class="cm-btn cm-btn--sm" id="cmWpBtnRoutine">🗓️ 季節定例を追加</button>',
      '    <button type="button" class="cm-btn cm-btn--sm cm-btn--primary" id="cmWpBtnPrint">🖨️ A4縦1枚で印刷</button>',
      '  </div>',
      '</div>',
      bodyContent
    ].join('\n');

    var bindChk = function (id, prop) {
      var el = document.getElementById(id);
      if (!el) return;
      el.onchange = function () {
        ensureWorkPlanStruct(state.plan)[prop] = !!el.checked;
        markDirty(true);
        renderPlan();
      };
    };
    bindChk('cmWpOptPrep', 'showPrep');
    bindChk('cmWpOptCare', 'showCare');
    bindChk('cmWpOptHarv', 'showHarvestStart');
    bindChk('cmWpOptRidge', 'showRidgeNums');
    bindChk('cmWpOptTemp', 'showTemps');

    var titleOv = document.getElementById('cmWpTitleOverride');
    if (titleOv) {
      titleOv.onchange = function () {
        ensureWorkPlanStruct(state.plan).title = String(titleOv.value || '').trim();
        markDirty(true);
        renderPlan();
      };
    }
    var routineBtn = document.getElementById('cmWpBtnRoutine');
    if (routineBtn) routineBtn.onclick = applySeasonalRoutinesToWorkPlan;
    var wpPrintBtn = document.getElementById('cmWpBtnPrint');
    if (wpPrintBtn) wpPrintBtn.onclick = printWorkPlan;
  }

  function openWorkCellModal(cellKey) {
    if (!state.plan || !cellKey) return;
    state.editingWorkCellKey = cellKey;
    var data = buildWorkPlanData(state.plan);
    var cell = data.cells[cellKey];
    if (!cell) return;
    var dekadNames = ['上旬', '中旬', '下旬'];
    document.getElementById('cmWorkCellTitle').textContent = cell.month + '月' + dekadNames[cell.dekad] + ' の作業編集';

    var autoEl = document.getElementById('cmWorkCellAutoList');
    if (!cell.autoItems.length) {
      autoEl.innerHTML = '<div style="font-size:12px; color:#64748b;">この旬に自動生成された作業はありません。</div>';
    } else {
      autoEl.innerHTML = cell.autoItems.map(function (it) {
        return '<div class="cm-wp-edit-row' + (it.hidden ? ' is-hidden' : '') + '">' +
          '<label style="display:flex; align-items:center; gap:6px; flex:1; cursor:pointer; font-size:12.5px;">' +
          '  <input type="checkbox" class="cm-wp-auto-chk" data-auto-key="' + esc(it.autoKey) + '"' + (it.hidden ? '' : ' checked') + '>' +
          '  <span style="' + (it.color === 'red' ? 'color:#DC2626; font-weight:700;' : '') + '">' + esc(it.displayText) + '</span>' +
          '</label>' +
          '</div>';
      }).join('');
    }

    renderWorkCellCustomList(cell.customItems || []);
    document.getElementById('cmWorkCellWeatherNote').value = cell.weatherNote || '';
    var wp = ensureWorkPlanStruct(state.plan);
    var ov = wp.tempOverrides && wp.tempOverrides[cellKey];
    document.getElementById('cmWorkCellTempOverride').value = (ov !== '' && ov != null) ? ov : '';
    document.getElementById('cmWorkCellModal').style.display = 'flex';
  }

  function renderWorkCellCustomList(items) {
    var listEl = document.getElementById('cmWorkCellCustomList');
    if (!listEl) return;
    if (!items || !items.length) {
      listEl.innerHTML = '<div style="font-size:12px; color:#64748b;">手入力の作業はまだありません（「＋ 作業を追加」から追加できます）</div>';
      return;
    }
    listEl.innerHTML = items.map(function (it, i) {
      return '<div class="cm-wp-edit-row" data-custom-idx="' + i + '">' +
        '<input type="text" class="cm-input cm-wp-custom-text" style="height:30px; flex:1;" value="' + esc(it.text) + '" maxlength="80" placeholder="作業内容（例: 下草・竹刈）">' +
        '<label style="display:inline-flex; align-items:center; gap:3px; font-size:11.5px; color:#DC2626; font-weight:700; white-space:nowrap; cursor:pointer;">' +
        '  <input type="checkbox" class="cm-wp-custom-red"' + (it.color === 'red' ? ' checked' : '') + '>赤字' +
        '</label>' +
        '<button type="button" class="cm-btn cm-btn--sm cm-btn--danger cm-wp-custom-del">×</button>' +
        '</div>';
    }).join('');
  }

  function collectWorkCellCustomFromDom() {
    var rows = document.querySelectorAll('#cmWorkCellCustomList .cm-wp-edit-row[data-custom-idx]');
    var out = [];
    rows.forEach(function (el) {
      var inp = el.querySelector('.cm-wp-custom-text');
      var redChk = el.querySelector('.cm-wp-custom-red');
      var txt = inp ? String(inp.value || '').trim() : '';
      if (txt) {
        out.push({ id: genId('wpi'), text: txt, color: (redChk && redChk.checked) ? 'red' : '' });
      }
    });
    return out;
  }

  function closeWorkCellModal() {
    var m = document.getElementById('cmWorkCellModal');
    if (m) m.style.display = 'none';
    state.editingWorkCellKey = '';
  }

  function saveWorkCellModal() {
    var ck = state.editingWorkCellKey;
    if (!state.plan || !ck) { closeWorkCellModal(); return; }
    var wp = ensureWorkPlanStruct(state.plan);

    var hiddenSet = {};
    (wp.hiddenAutoKeys || []).forEach(function (k) { hiddenSet[k] = true; });
    document.querySelectorAll('#cmWorkCellAutoList .cm-wp-auto-chk').forEach(function (chk) {
      var ak = chk.getAttribute('data-auto-key');
      if (!ak) return;
      if (chk.checked) delete hiddenSet[ak];
      else hiddenSet[ak] = true;
    });
    wp.hiddenAutoKeys = Object.keys(hiddenSet);

    var customList = collectWorkCellCustomFromDom();
    if (customList.length) wp.customItems[ck] = customList;
    else delete wp.customItems[ck];

    var note = String(document.getElementById('cmWorkCellWeatherNote').value || '').trim();
    if (note) wp.weatherNotes[ck] = note;
    else delete wp.weatherNotes[ck];

    var tVal = document.getElementById('cmWorkCellTempOverride').value;
    if (tVal !== '' && isFinite(Number(tVal))) {
      wp.tempOverrides[ck] = Math.round(Number(tVal) * 10) / 10;
    } else {
      delete wp.tempOverrides[ck];
    }

    closeWorkCellModal();
    markDirty(true);
    renderPlan();
  }

  function exportWorkPlanCsv() {
    if (!state.plan) return;
    var data = buildWorkPlanData(state.plan);
    var csvEsc = function (v) {
      var s = String(v == null ? '' : v);
      if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    };
    var dekadNames = ['上旬', '中旬', '下旬'];
    var lines = [['月', '旬', '平年気温(℃)', '気象メモ', '作業内容'].map(csvEsc).join(',')];
    for (var m = 1; m <= 12; m++) {
      for (var d = 0; d < 3; d++) {
        var cell = data.cells[m + '-' + d];
        var texts = cell.autoItems.filter(function (it) { return !it.hidden; }).map(function (it) { return it.displayText; })
          .concat((cell.customItems || []).map(function (it) { return it.text; }));
        lines.push([m + '月', dekadNames[d], cell.temp, cell.weatherNote || '', texts.join(' / ')].map(csvEsc).join(','));
      }
    }
    var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = (data.title || 'work_plan') + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function printWorkPlan() {
    if (!state.plan) return;
    var data = buildWorkPlanData(state.plan);
    var sheetHtml = buildWorkPlanSheetHtml(data);
    var win = window.open('', '_blank');
    if (!win) {
      alert('ポップアップがブロックされました。ブラウザの許可設定をご確認ください。');
      return;
    }
    win.document.open();
    win.document.write([
      '<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8">',
      '<title>' + esc(data.title) + '</title>',
      '<link rel="stylesheet" href="cultivation-multi.css">',
      '<style>',
      '@page { size: A4 portrait; margin: 6mm; }',
      'body { margin: 0; padding: 0; background: #fff; font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic UI", Meiryo, sans-serif; }',
      '.cm-wp-sheet { width: 100% !important; max-width: none !important; padding: 0 !important; border: none !important; box-shadow: none !important; }',
      '.cm-wp-head { margin-bottom: 5px !important; }',
      '.cm-wp-title { font-size: 18px !important; }',
      '.cm-wp-table { min-width: 0 !important; width: 100% !important; }',
      '.cm-wp-month-th { font-size: 11px !important; padding: 2px !important; }',
      '.cm-wp-dekad-th { font-size: 9.5px !important; padding: 1.5px !important; }',
      '.cm-wp-cell-inner { min-height: 29mm !important; padding: 2px 3px !important; }',
      '.cm-wp-items { font-size: 8.5px !important; line-height: 1.24 !important; }',
      '.cm-wp-weather-note { font-size: 8px !important; }',
      '.cm-wp-temp { font-size: 9px !important; }',
      '* { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }',
      '</style></head><body>',
      sheetHtml,
      '<script>window.onload=function(){setTimeout(function(){window.print();},300);};<\/script>',
      '</body></html>'
    ].join('\n'));
    win.document.close();
  }

  function exportMultiCropCsv() {
    if (state.viewMode === 'workplan') {
      exportWorkPlanCsv();
      return;
    }
    if (!state.plan || !state.plan.rows || !state.plan.rows.length) {
      alert('エクスポートする行がありません。');
      return;
    }
    var csvEsc = function (v) {
      var s = String(v == null ? '' : v);
      if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    };
    var header = ['畝', '種類', '品種', '科目', '連作', 'PH', '光', '株間', '条数', '数量', '播種開始', '播種終了', '定植生育開始', '定植生育終了', '収穫開始', '収穫終了', '注釈', 'メモ'];
    var lines = [header.map(csvEsc).join(',')];
    state.plan.rows.forEach(function (r) {
      var anns = (r.annotations || []).map(function (a) { return formatPosLabel(a.pos) + ':' + a.text; }).join(' / ');
      lines.push([
        r.ridgeNo, r.crop, r.variety, r.family, r.rotation, r.ph, r.light, r.spacing, r.rowLines, r.quantity,
        formatPosLabel(r.sowStart), formatPosLabel(r.sowEnd),
        formatPosLabel(r.growStart), formatPosLabel(r.growEnd),
        formatPosLabel(r.harvestStart), formatPosLabel(r.harvestEnd),
        anns, r.memo
      ].map(csvEsc).join(','));
    });
    var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = (state.plan.title || 'multi_crop_plan') + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function printMultiCropPlan() {
    var sheet = document.querySelector('#cmTableWrap .cm-sheet-card');
    if (!sheet) {
      alert('印刷する表がありません。');
      return;
    }
    var win = window.open('', '_blank');
    if (!win) {
      alert('ポップアップがブロックされました。ブラウザの許可設定をご確認ください。');
      return;
    }
    var title = (state.plan && state.plan.title) || '多品目栽培計画';
    var sub = [
      state.plan && state.plan.fiscalYear ? (state.plan.fiscalYear + '年度') : '',
      state.plan && state.plan.location ? state.plan.location : '',
      state.plan && state.plan.fieldName ? state.plan.fieldName : ''
    ].filter(Boolean).join(' ／ ');

    win.document.open();
    win.document.write([
      '<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8">',
      '<title>' + esc(title) + '</title>',
      '<link rel="stylesheet" href="cultivation-multi.css">',
      '<style>',
      '@page { size: A4 landscape; margin: 7mm; }',
      'body { margin: 0; padding: 0; font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic UI", Meiryo, sans-serif; background: #fff; }',
      '.cm-print-head { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:4px; }',
      '.cm-print-head h2 { margin:0; font-size:14px; }',
      '.cm-print-head span { font-size:11px; color:#333; }',
      '.cm-sheet-card { box-shadow:none !important; width:100% !important; }',
      '.cm-table { min-width:0 !important; width:100% !important; font-size:9.5px !important; }',
      '.cm-table td, .cm-timeline-cell { height: 19px !important; }',
      '.cm-col-actions, .cm-ridge-add-btn { display: none !important; }',
      '* { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }',
      '</style></head><body>',
      '<div class="cm-print-head"><h2>' + esc(title) + '</h2><span>' + esc(sub) + '</span></div>',
      sheet.outerHTML,
      '<script>window.onload=function(){setTimeout(function(){window.print();},300);};<\/script>',
      '</body></html>'
    ].join('\n'));
    win.document.close();
  }

  function bindModalEvents() {
    document.getElementById('cmBtnClose').onclick = closeMultiCropPlanModal;
    document.getElementById('cmBtnSave').onclick = saveCurrentPlan;
    document.getElementById('cmBtnList').onclick = openPlanListModal;
    document.getElementById('cmBtnCadImport').onclick = startMapFieldPickForMultiCrop;
    document.getElementById('cmBtnCheck').onclick = openCheckModal;
    document.getElementById('cmBtnPrint').onclick = function () {
      if (state.viewMode === 'workplan') printWorkPlan();
      else printMultiCropPlan();
    };
    document.getElementById('cmBtnCsv').onclick = exportMultiCropCsv;

    document.querySelectorAll('#cmPlanModal .cm-view-tab[data-cm-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setViewMode(btn.getAttribute('data-cm-view'));
      });
    });

    document.querySelectorAll('#cmPlanModal .cm-mobile-mode-tab[data-cm-mobile-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setMobileViewMode(btn.getAttribute('data-cm-mobile-view'));
      });
    });

    var mobSetBtn = document.getElementById('cmBtnMobileSettings');
    if (mobSetBtn) {
      mobSetBtn.onclick = function () { setMobileDrawerOpen(!state.mobileDrawerOpen); };
    }
    var mobSumBtn = document.getElementById('cmMobilePlanSummary');
    if (mobSumBtn) {
      mobSumBtn.onclick = function () { setMobileDrawerOpen(!state.mobileDrawerOpen); };
    }
    var cloneMobBtn = document.getElementById('cmBtnCloneYearMobile');
    if (cloneMobBtn) cloneMobBtn.onclick = function () { setMobileDrawerOpen(false); cloneToNextYear(); };
    var sampleMobBtn = document.getElementById('cmBtnLoadSampleMobile');
    if (sampleMobBtn) sampleMobBtn.onclick = function () { setMobileDrawerOpen(false); loadSampleWithConfirm(); };

    var resizeTimer = null;
    global.addEventListener('resize', function () {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        var nowMob = isMobileViewport();
        if (nowMob !== state.lastIsMobile) {
          state.lastIsMobile = nowMob;
          var modal = document.getElementById('cmPlanModal');
          if (modal && modal.style.display !== 'none') {
            syncMobileHeaderUi();
            renderPlan();
          }
        }
      }, 150);
    });

    var ridgeOpen3dBtn = document.getElementById('cmRidgeOpen3dBtn');
    if (ridgeOpen3dBtn) {
      ridgeOpen3dBtn.onclick = function () {
        var rNo = state.editingRidgeNo || '1';
        closeRidgeEditModal();
        openRidgeInUne3d(rNo);
      };
    }
    document.getElementById('cmBtnAddRidge').onclick = addNewRidge;
    document.getElementById('cmBtnAddRow').onclick = function () { addRowToRidge(''); };
    document.getElementById('cmBtnCloneYear').onclick = cloneToNextYear;
    document.getElementById('cmBtnLoadSample').onclick = loadSampleWithConfirm;

    document.getElementById('cmTitleInput').addEventListener('input', function (e) {
      if (!state.plan) return;
      state.plan.title = e.target.value;
      markDirty(true);
      syncMobileHeaderUi();
    });
    document.getElementById('cmYearSelect').addEventListener('change', function (e) {
      if (!state.plan) return;
      state.plan.fiscalYear = e.target.value;
      markDirty(true);
      renderPlan();
    });
    document.getElementById('cmLocationSelect').addEventListener('change', function (e) {
      if (!state.plan) return;
      state.plan.location = e.target.value;
      state.cachedDekadTemps = null;
      markDirty(true);
      syncMobileHeaderUi();
      if (state.viewMode === 'workplan') renderPlan();
    });
    document.getElementById('cmSpanPresetSelect').addEventListener('change', function (e) {
      if (!state.plan) return;
      var parts = String(e.target.value || '1:12').split(':');
      var sm = parseInt(parts[0], 10) || 1;
      var sp = parseInt(parts[1], 10) || 12;
      state.plan.startMonth = sm;
      state.plan.monthSpan = sp;
      state.plan.endMonth = ((sm - 1 + sp - 1) % 12) + 1;
      markDirty(true);
      renderPlan();
    });

    document.querySelectorAll('#cmPlanModal .cm-tool-btn[data-tool]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setTool(btn.getAttribute('data-tool'));
      });
    });

    var wrap = document.getElementById('cmTableWrap');
    wrap.addEventListener('pointerdown', handleTimelinePointerDown);
    document.addEventListener('pointermove', handleTimelinePointerMove);
    document.addEventListener('pointerup', handleTimelinePointerUp);
    document.addEventListener('pointercancel', handleTimelinePointerUp);

    wrap.addEventListener('click', function (ev) {
      var wpCell = ev.target.closest('[data-wp-cell]');
      if (wpCell) {
        openWorkCellModal(wpCell.getAttribute('data-wp-cell'));
        return;
      }
      var une3dRidgeBtn = ev.target.closest('[data-ridge-3d]');
      if (une3dRidgeBtn) {
        ev.stopPropagation();
        openRidgeInUne3d(une3dRidgeBtn.getAttribute('data-ridge-3d'));
        return;
      }
      var addBtn = ev.target.closest('[data-add-ridge]');
      if (addBtn) {
        ev.stopPropagation();
        addRowToRidge(addBtn.getAttribute('data-add-ridge'));
        return;
      }
      var ridgeTd = ev.target.closest('[data-ridge]');
      if (ridgeTd) {
        ev.stopPropagation();
        openRidgeEditModal(ridgeTd.getAttribute('data-ridge'));
        return;
      }
      var dupBtn = ev.target.closest('[data-dup-row]');
      if (dupBtn) {
        ev.stopPropagation();
        duplicateRowAt(parseInt(dupBtn.getAttribute('data-dup-row'), 10));
        return;
      }
      var delBtn = ev.target.closest('[data-del-row]');
      if (delBtn) {
        ev.stopPropagation();
        deleteRowAt(parseInt(delBtn.getAttribute('data-del-row'), 10));
        return;
      }
      var editEl = ev.target.closest('[data-edit-row]');
      if (editEl) {
        openRowEditModal(parseInt(editEl.getAttribute('data-edit-row'), 10));
      }
    });

    // 行編集モーダルイベント
    document.getElementById('cmRowEditClose').onclick = closeRowEditModal;
    document.getElementById('cmRowEditCancel').onclick = closeRowEditModal;
    document.getElementById('cmRowEditSave').onclick = saveRowEditModal;
    document.getElementById('cmRowEditDelete').onclick = function () {
      var idx = state.editingRowIndex;
      closeRowEditModal();
      deleteRowAt(idx);
    };
    document.getElementById('cmRowEditDuplicate').onclick = function () {
      var idx = state.editingRowIndex;
      if (!state.plan || !state.plan.rows[idx]) return;
      var copy = clonePlan(state.plan.rows[idx]);
      copy.id = genId('mcr');
      copy.sortOrder = (Number(copy.sortOrder) || 0) + 0.5;
      state.plan.rows.push(copy);
      sortPlanRowsInPlace(state.plan);
      closeRowEditModal();
      markDirty(true);
      renderPlan();
    };
    function applyCropPresetMetaToEditFields(cropName, exactOnly) {
      var trimmed = String(cropName || '').trim();
      var cropInp = document.getElementById('cmEditCrop');
      if (!trimmed || (cropInp && cropInp.dataset.lastPresetCrop === trimmed)) return;
      var preset = exactOnly ? findCropPresetExact(trimmed) : findCropPreset(trimmed);
      if (!preset) return;
      document.getElementById('cmEditFamily').value = preset.family || '';
      document.getElementById('cmEditRotation').value = preset.rotation != null ? String(preset.rotation) : '';
      document.getElementById('cmEditPh').value = preset.ph || '';
      document.getElementById('cmEditLight').value = preset.light || '';
      document.getElementById('cmEditSpacing').value = preset.spacing != null ? preset.spacing : '';
      if (cropInp) cropInp.dataset.lastPresetCrop = trimmed;
    }

    document.getElementById('cmEditCrop').addEventListener('input', function (e) {
      applyCropPresetMetaToEditFields(e.target.value, true);
    });
    document.getElementById('cmEditCrop').addEventListener('change', function (e) {
      applyCropPresetMetaToEditFields(e.target.value, false);
    });
    var editQuickChips = document.getElementById('cmEditCropQuickChips');
    if (editQuickChips) {
      editQuickChips.addEventListener('click', function (ev) {
        var chip = ev.target.closest('[data-quick-crop]');
        if (!chip) return;
        var cropName = chip.getAttribute('data-quick-crop') || '';
        var cropInp = document.getElementById('cmEditCrop');
        if (cropInp) {
          cropInp.value = cropName;
          cropInp.dataset.lastPresetCrop = '';
        }
        var btnPreset = document.getElementById('cmBtnApplyPresetTimeline');
        if (btnPreset && typeof btnPreset.onclick === 'function') {
          btnPreset.onclick();
        }
        editQuickChips.querySelectorAll('.cm-crop-quick-chip').forEach(function (b) {
          b.classList.toggle('is-active', b === chip);
        });
        updateCmEditVarietyAlert_();
      });
    }
    document.getElementById('cmBtnApplyPresetTimeline').onclick = function () {
      var preset = findCropPreset(document.getElementById('cmEditCrop').value);
      if (!preset) {
        alert('プリセットに一致する作物が見つかりません。');
        return;
      }
      document.getElementById('cmEditFamily').value = preset.family || '';
      document.getElementById('cmEditRotation').value = preset.rotation != null ? String(preset.rotation) : '';
      document.getElementById('cmEditPh').value = preset.ph || '';
      document.getElementById('cmEditLight').value = preset.light || '';
      document.getElementById('cmEditSpacing').value = preset.spacing != null ? preset.spacing : '';
      document.getElementById('cmEditCrop').dataset.lastPresetCrop = String(document.getElementById('cmEditCrop').value || '').trim();
      var tl = preset.defaultTimeline || {};
      setNearestPeriodSelect('cmEditSowStart', tl.sowStart);
      setNearestPeriodSelect('cmEditSowEnd', tl.sowEnd);
      document.getElementById('cmEditSowDot').value = tl.sowDot || 'red';
      setNearestPeriodSelect('cmEditGrowStart', tl.growStart);
      setNearestPeriodSelect('cmEditGrowEnd', tl.growEnd);
      document.getElementById('cmEditGrowDot').value = tl.growDot || 'blue';
      setNearestPeriodSelect('cmEditHarvestStart', tl.harvestStart);
      setNearestPeriodSelect('cmEditHarvestEnd', tl.harvestEnd);
    };
    document.getElementById('cmBtnCalcQty').onclick = function () {
      var rNo = String(document.getElementById('cmEditRidgeNo').value || '').trim();
      var meta = (state.plan && state.plan.ridgeMeta && state.plan.ridgeMeta[rNo]) || {};
      var lenM = Number(meta.lengthM);
      if (!isFinite(lenM) || lenM <= 0) {
        var inputLen = prompt('畝' + rNo + ' の長さ(m)を入力してください:', '10');
        if (inputLen == null) return;
        lenM = Number(inputLen);
        if (!isFinite(lenM) || lenM <= 0) return;
        state.plan.ridgeMeta = state.plan.ridgeMeta || {};
        state.plan.ridgeMeta[rNo] = Object.assign({}, meta, { lengthM: lenM });
      }
      var sp = Number(document.getElementById('cmEditSpacing').value);
      if (!isFinite(sp) || sp <= 0) {
        alert('株間(m)を入力してください。');
        return;
      }
      var lines = parseInt(document.getElementById('cmEditRowLines').value, 10);
      if (!isFinite(lines) || lines <= 0) lines = 1;
      document.getElementById('cmEditQuantity').value = Math.max(1, Math.floor(lenM / sp) * lines);
    };
    document.getElementById('cmBtnClearSow').onclick = function () {
      document.getElementById('cmEditSowStart').value = '';
      document.getElementById('cmEditSowEnd').value = '';
    };
    document.getElementById('cmBtnClearGrow').onclick = function () {
      document.getElementById('cmEditGrowStart').value = '';
      document.getElementById('cmEditGrowEnd').value = '';
    };
    document.getElementById('cmBtnClearHarvest').onclick = function () {
      document.getElementById('cmEditHarvestStart').value = '';
      document.getElementById('cmEditHarvestEnd').value = '';
    };
    document.getElementById('cmBtnAddAnnRow').onclick = function () {
      var cur = collectEditAnnotationsFromDom();
      var startM = parseInt(state.plan && state.plan.startMonth, 10) || 1;
      cur.push({ pos: startM, text: '' });
      renderEditAnnotationsList(cur);
    };
    document.getElementById('cmEditAnnList').addEventListener('click', function (ev) {
      var btn = ev.target.closest('.cm-ann-del-btn');
      if (!btn) return;
      var rowEl = btn.closest('.cm-ann-row');
      if (rowEl && rowEl.parentNode) rowEl.parentNode.removeChild(rowEl);
    });

    // 畝設定モーダル
    document.getElementById('cmRidgeEditClose').onclick = closeRidgeEditModal;
    document.getElementById('cmRidgeEditCancel').onclick = closeRidgeEditModal;
    document.getElementById('cmRidgeEditSave').onclick = saveRidgeEditModal;
    document.getElementById('cmRidgeAddCropBtn').onclick = function () {
      var rk = state.editingRidgeNo;
      closeRidgeEditModal();
      addRowToRidge(rk);
    };

    // 注釈モーダル
    document.getElementById('cmNoteClose').onclick = closeNoteModal;
    document.getElementById('cmNoteCancel').onclick = closeNoteModal;
    document.getElementById('cmNoteSave').onclick = confirmNoteModal;

    // 一覧モーダル
    document.getElementById('cmPlanListClose').onclick = closePlanListModal;
    document.getElementById('cmPlanListDoneBtn').onclick = closePlanListModal;
    document.getElementById('cmPlanListNewBtn').onclick = function () {
      closePlanListModal();
      state.plan = createEmptyPlan();
      markDirty(false);
      renderPlan();
    };
    document.getElementById('cmPlanListBody').addEventListener('click', function (ev) {
      var loadBtn = ev.target.closest('[data-load-plan]');
      if (loadBtn) {
        loadPlanById(loadBtn.getAttribute('data-load-plan'));
        return;
      }
      var delBtn = ev.target.closest('[data-del-plan]');
      if (delBtn) {
        deletePlanById(delBtn.getAttribute('data-del-plan'));
      }
    });

    // 連作チェックモーダル
    document.getElementById('cmCheckClose').onclick = closeCheckModal;
    document.getElementById('cmCheckDoneBtn').onclick = closeCheckModal;
    document.getElementById('cmCheckCompareSelect').addEventListener('change', function (e) {
      var id = e.target.value;
      state.comparePlan = id ? (state.comparePlansCache.find(function (p) { return p.id === id; }) || null) : null;
      renderCheckModalBody();
      renderPlan();
    });

    // 年度作業計画書セル編集モーダル
    document.getElementById('cmWorkCellClose').onclick = closeWorkCellModal;
    document.getElementById('cmWorkCellCancel').onclick = closeWorkCellModal;
    document.getElementById('cmWorkCellSave').onclick = saveWorkCellModal;
    document.getElementById('cmWorkCellAddCustom').onclick = function () {
      var cur = collectWorkCellCustomFromDom();
      cur.push({ id: genId('wpi'), text: '', color: '' });
      renderWorkCellCustomList(cur);
      var inputs = document.querySelectorAll('#cmWorkCellCustomList .cm-wp-custom-text');
      if (inputs.length) inputs[inputs.length - 1].focus();
    };
    document.getElementById('cmWorkCellCustomList').addEventListener('click', function (ev) {
      var delBtn = ev.target.closest('.cm-wp-custom-del');
      if (!delBtn) return;
      var rowEl = delBtn.closest('.cm-wp-edit-row');
      if (rowEl && rowEl.parentNode) rowEl.parentNode.removeChild(rowEl);
    });
  }

  function openMultiCropPlanModal(options) {
    var opts = options || {};
    ensureModalDom();
    var modal = document.getElementById('cmPlanModal');
    if (modal) modal.style.display = 'flex';

    if (opts.planId) {
      state.plan = state.plan || createEmptyPlan();
      renderPlan();
      loadPlanById(opts.planId);
      return;
    }

    if (!state.plan) {
      var draft = loadDraftLocal();
      if (draft && draft.plan && Array.isArray(draft.plan.rows) && draft.plan.rows.length) {
        state.plan = draft.plan;
        state.dirty = true;
      } else {
        state.plan = createEmptyPlan({
          fieldId: opts.fieldAttach && opts.fieldAttach.fieldIds && opts.fieldAttach.fieldIds[0],
          fieldName: opts.fieldAttach && opts.fieldAttach.label
        });
        state.dirty = false;
      }
    }

    setTool('select');
    renderPlan();

    if (opts.openList) {
      openPlanListModal();
    }
  }

  function closeMultiCropPlanModal() {
    var modal = document.getElementById('cmPlanModal');
    if (modal) modal.style.display = 'none';
  }

  var UNE3D_INBOUND_KEY = 'pm_une3d_inbound_v1';
  var UNE3D_OUTBOUND_KEY = 'pm_une3d_outbound_v1';
  var UNE3D_PROCESSED_KEY = 'pm_une3d_processed_ids_v1';
  var processedApprovalIdsMem = {};

  function collectAvailableFields_() {
    var out = [];
    try {
      var polys = global.loadedPolygons;
      if (polys && typeof polys === 'object') {
        Object.keys(polys).forEach(function (id) {
          var p = polys[id];
          if (p && p.name) out.push({ id: String(id), name: String(p.name) });
        });
      }
    } catch (e) {}
    return out;
  }

  function openRidgeInUne3d(ridgeNo) {
    var rNo = String(ridgeNo || '1').trim() || '1';
    var meta = (state.plan && state.plan.ridgeMeta && state.plan.ridgeMeta[rNo]) || {};
    var rows = (state.plan && Array.isArray(state.plan.rows))
      ? state.plan.rows.filter(function (r) { return String(r.ridgeNo) === rNo; })
      : [];
    var bridgeId = 'br_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    var ctx = {
      bridgeId: bridgeId,
      sentAt: Date.now(),
      source: 'multi_crop',
      ridgeNo: rNo,
      planTitle: (state.plan && state.plan.title) || '',
      fieldId: (state.plan && state.plan.fieldId) || '',
      fieldName: (state.plan && state.plan.fieldName) || '',
      fiscalYear: (state.plan && state.plan.fiscalYear) || String(new Date().getFullYear()),
      ridgeMeta: meta,
      rows: rows,
      fields: collectAvailableFields_()
    };
    try {
      if (global.localStorage) {
        global.localStorage.setItem(UNE3D_INBOUND_KEY, JSON.stringify(ctx));
      }
    } catch (e) {}
    var opts = { bridgeId: bridgeId, ridgeName: (ctx.fieldName || ctx.planTitle || '') + ' 畝' + rNo };
    if (meta.lengthM && isFinite(Number(meta.lengthM)) && Number(meta.lengthM) > 0) {
      opts.lengthCm = Math.round(Number(meta.lengthM) * 100);
    }
    if (meta.widthM && isFinite(Number(meta.widthM)) && Number(meta.widthM) > 0) {
      opts.widthCm = Math.round(Number(meta.widthM) * 100);
    }
    if (typeof global.openUnePlan3dFromSchedule_ === 'function') {
      global.openUnePlan3dFromSchedule_(Object.assign({}, opts, { skipInboundOverwrite: true }));
    } else {
      var qs = new URLSearchParams({ from: 'schedule', bridgeId: bridgeId });
      global.open('une-plan-3d/index.html?' + qs.toString(), '_blank', 'noopener');
    }
  }

  function hasProcessedApproval_(approvalId) {
    if (!approvalId) return false;
    if (processedApprovalIdsMem[approvalId]) return true;
    try {
      var raw = global.localStorage && global.localStorage.getItem(UNE3D_PROCESSED_KEY);
      if (!raw) return false;
      var list = JSON.parse(raw);
      return Array.isArray(list) && list.indexOf(approvalId) >= 0;
    } catch (e) {
      return false;
    }
  }

  function markProcessedApproval_(approvalId) {
    if (!approvalId) return;
    processedApprovalIdsMem[approvalId] = true;
    try {
      if (!global.localStorage) return;
      var raw = global.localStorage.getItem(UNE3D_PROCESSED_KEY);
      var list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) list = [];
      if (list.indexOf(approvalId) < 0) list.unshift(approvalId);
      global.localStorage.setItem(UNE3D_PROCESSED_KEY, JSON.stringify(list.slice(0, 30)));
      global.localStorage.removeItem(UNE3D_OUTBOUND_KEY);
    } catch (e) {}
  }

  async function applyUne3dApprovedPayload(payload) {
    if (!payload || typeof payload !== 'object') return false;
    var approvalId = String(payload.approvalId || '');
    if (approvalId && hasProcessedApproval_(approvalId)) return false;
    markProcessedApproval_(approvalId);

    var targetRidgeNo = String(payload.targetRidgeNo || '1').trim() || '1';
    var fieldName = String(payload.fieldName || '').trim();
    var polyId = String(payload.fieldId || '').trim();
    var multiUpdated = false;
    var multiSavedCloud = false;
    var schedAdded = 0;
    var schedFailed = 0;

    if (payload.applyToMultiCrop) {
      ensureModalDom();
      if (!state.plan) {
        var draft = loadDraftLocal();
        state.plan = (draft && draft.plan) ? draft.plan : createEmptyPlan({ fieldId: polyId, fieldName: fieldName });
      }
      if (!state.plan.fieldId && polyId) state.plan.fieldId = polyId;
      if (!state.plan.fieldName && fieldName) state.plan.fieldName = fieldName;

      var incomingRows = (Array.isArray(payload.multiCropRows) ? payload.multiCropRows : []).map(function (r, idx) {
        var preset = findCropPreset(r.crop);
        return normalizeRow(Object.assign({}, r, {
          id: genId('mcr'),
          ridgeNo: targetRidgeNo,
          family: r.family || (preset ? preset.family : ''),
          rotation: r.rotation != null && r.rotation !== '' ? r.rotation : (preset ? preset.rotation : ''),
          ph: r.ph || (preset ? preset.ph : ''),
          light: r.light || (preset ? preset.light : ''),
          sortOrder: idx
        }), idx);
      });

      var keptRows = (state.plan.rows || []).filter(function (r) {
        return String(r.ridgeNo) !== targetRidgeNo;
      });
      state.plan.rows = keptRows.concat(incomingRows);
      sortPlanRowsInPlace(state.plan);

      state.plan.ridgeMeta = state.plan.ridgeMeta || {};
      var patch = payload.ridgeMetaPatch || {};
      state.plan.ridgeMeta[targetRidgeNo] = {
        lengthM: patch.lengthM != null ? patch.lengthM : '',
        widthM: patch.widthM != null ? patch.widthM : '',
        note: patch.note || '',
        une3dPlan: patch.une3dPlan || payload.une3dPlan || null
      };

      markDirty(true);
      var modal = document.getElementById('cmPlanModal');
      if (modal) modal.style.display = 'flex';
      renderPlan();
      multiUpdated = true;

      if (payload.saveMultiCropToCloud && typeof global.callGAS === 'function') {
        try {
          var saveUser = '';
          try { saveUser = (global.currentLoginUser && global.currentLoginUser.name) || global.currentUserName || ''; } catch (e) {}
          var saveRes = await global.callGAS('multiCropPlan_save', { item: state.plan, userName: saveUser });
          if (saveRes && saveRes.item) {
            state.plan = saveRes.item;
            clearDraftLocal();
            markDirty(false);
            renderPlan();
            multiSavedCloud = true;
          }
        } catch (err) {
          console.warn('multiCropPlan_save after 3D approval failed:', err);
        }
      }
    }

    if (payload.applyToWorkSchedule && Array.isArray(payload.workSchedules) && payload.workSchedules.length > 0) {
      if (typeof global.callGAS === 'function') {
        var userName = '';
        try {
          userName = (global.localStorage && (global.localStorage.getItem('passionMapUserName') || global.localStorage.getItem('passionMapUserId'))) || '';
        } catch (e) {}
        for (var i = 0; i < payload.workSchedules.length; i++) {
          var ws = payload.workSchedules[i];
          try {
            await global.callGAS('addWorkSchedule', {
              workName: ws.workName,
              fieldName: ws.fieldName || fieldName,
              cropName: ws.cropName,
              category: ws.category || '栽培計画',
              person: userName,
              schedDate: ws.schedDate,
              deadline: ws.deadline || ws.schedDate,
              polyId: ws.polyId || polyId,
              userName: userName,
              notes: ws.notes || ''
            });
            schedAdded += 1;
          } catch (err) {
            schedFailed += 1;
            console.error('addWorkSchedule from 3D approval failed:', err);
          }
        }
        if (schedAdded > 0) {
          try {
            var schedData = await global.callGAS('getScheduleData');
            if (schedData) {
              try { global.localStorage.setItem('passionMapScheduleData', JSON.stringify(schedData)); } catch (e) {}
              if (typeof global.globalSchedules !== 'undefined') {
                global.globalSchedules = schedData.activeSchedules || [];
              }
              if (typeof global.updateMapVisuals === 'function') global.updateMapVisuals();
            }
          } catch (e) {}
        }
      }
    }

    var lines = ['✅ 畝' + targetRidgeNo + ' の3D混植計画を承認・反映しました！'];
    if (multiUpdated) {
      lines.push('・多品目栽培計画: 反映済み' + (multiSavedCloud ? '（クラウド保存完了）' : '（未保存・右上の💾保存で確定）'));
    }
    if (payload.applyToWorkSchedule) {
      lines.push('・作業予定: ' + schedAdded + '件を追加' + (schedFailed > 0 ? '（' + schedFailed + '件失敗）' : ''));
    }
    var summary = lines.join('\n');
    if (typeof global.customAlert === 'function') {
      global.customAlert(summary);
    } else {
      alert(summary);
    }
    return true;
  }

  global.openMultiCropPlanModal = openMultiCropPlanModal;
  global.closeMultiCropPlanModal = closeMultiCropPlanModal;
  global.applyUne3dApprovedPayload_ = applyUne3dApprovedPayload;
  global.MultiCropPlanUI = {
    open: openMultiCropPlanModal,
    close: closeMultiCropPlanModal,
    openRidgeIn3D: openRidgeInUne3d,
    applyUne3dApprovedPayload: applyUne3dApprovedPayload,
    listPlans: fetchPlanList,
    deletePlan: function (id) { return global.callGAS('multiCropPlan_delete', { id: id }); },
    findCropPreset: findCropPreset,
    analyzePlan: analyzeMultiCropPlan,
    buildSamplePlan: buildSampleMultiCropPlan,
    buildWorkPlanData: buildWorkPlanData
  };
})(window);
