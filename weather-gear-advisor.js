/**
 * 情熱MAP 天候・翌日作業連動 服装・装備 & スケジュール運用通知 (weather-gear-advisor.js)
 * - ワーカー向け: 10℃以下防寒着/防寒手袋、雨の前日・当日雨具、〇℃以上空調服、翌日作業マスタ装備
 * - スケジュール向け: 〇℃以上サマータイム検討、野菜の保存判断（凍結・低温障害・高温予冷・多湿腐敗・乾燥萎れ）
 * - 作業マスタ向け: 服装・装備プリセット選択・自由入力・一覧バッジの共通 UI 部品
 */
(function (global) {
  'use strict';

  var SETTINGS_STORAGE_KEY = 'passionMapWeatherAdvisorSettings_v1';
  var SCHEDULE_CROPS_CACHE_PREFIX = 'pmWgaScheduleCrops_v1:';
  var CHECKLIST_STORAGE_PREFIX = 'pmWgaChecklist:';
  var DISMISS_STORAGE_PREFIX = 'pmWgaDismiss:';
  var SESSION_HIDE_PREFIX = 'pmWgaSessionHide:';
  var WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'];

  var GEAR_PRESETS = [
    '防寒着', '防寒手袋', '雨具（カッパ）', '長靴', '空調服', '帽子',
    '作業手袋', 'ゴム手袋', '防護マスク', '保護メガネ・ゴーグル', '防護服',
    '前掛け・エプロン', '安全靴', '耳栓・イヤーマフ', '膝当て', 'ヘルメット', 'タオル・水分'
  ];

  var GEAR_ICONS = {
    '防寒着': '🧥',
    '防寒手袋': '🧤',
    '雨具（カッパ）': '☔',
    '長靴': '🥾',
    '空調服': '🌀',
    '帽子': '🧢',
    '作業手袋': '🧤',
    'ゴム手袋': '🧤',
    '防護マスク': '😷',
    '保護メガネ・ゴーグル': '🥽',
    '防護服': '🥼',
    '前掛け・エプロン': '🦺',
    '安全靴': '👢',
    '耳栓・イヤーマフ': '🎧',
    '膝当て': '🦵',
    'ヘルメット': '⛑️',
    'タオル・水分': '💧'
  };

  var DEFAULT_SETTINGS = {
    enabled: true,
    // ワーカー向け
    coldAlertEnabled: true,
    coldTempMaxC: 10,
    coldGearItems: ['防寒着', '防寒手袋'],
    rainAlertEnabled: true,
    rainMinMm: 1.0,
    rainMinProbPct: 50,
    rainGearItems: ['雨具（カッパ）', '長靴'],
    coolingVestEnabled: true,
    coolingVestTempMinC: 28,
    coolingVestGearItems: ['空調服', '帽子', 'タオル・水分'],
    // スケジュール側向け
    summerTimeEnabled: true,
    summerTimeTempMinC: 30,
    summerTimeLookaheadDays: 3,
    storageAlertEnabled: true,
    storageFrostTempC: 2,
    storageChillTempC: 10,
    storageHeatTempC: 25,
    storageHighHumidityPct: 80,
    storageDryHumidityPct: 45
  };

  // 主要野菜の保存特性データベース
  var CROP_STORAGE_DB = [
    { name: 'トマト', aliases: ['ミニトマト', '大玉トマト', '中玉トマト'], group: '果菜', optTemp: '10〜13℃（完熟は5〜8℃）', optHum: '85〜90%', chillSensitive: true, moistureSensitive: true, heatSensitive: true, drySensitive: false, note: '冷やしすぎで低温障害・風味低下。ヘタを下にし圧迫を避ける' },
    { name: 'キュウリ', aliases: ['きゅうり', '胡瓜'], group: '果菜', optTemp: '10〜13℃', optHum: '90〜95%', chillSensitive: true, moistureSensitive: false, heatSensitive: true, drySensitive: true, note: '7℃以下でピッティング（低温障害）。乾燥に弱いため保湿包装' },
    { name: 'ナス', aliases: ['なす', '茄子', '水なす'], group: '果菜', optTemp: '10〜12℃', optHum: '90〜95%', chillSensitive: true, moistureSensitive: false, heatSensitive: true, drySensitive: true, note: '7℃以下で褐変・種黒変。予冷は適温まで、乾燥防止必須' },
    { name: 'ピーマン', aliases: ['ししとう', 'パプリカ', '万願寺'], group: '果菜', optTemp: '8〜10℃', optHum: '90〜95%', chillSensitive: true, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '低温障害と水滴による腐敗に注意。表面の水気を切って袋詰め' },
    { name: 'ズッキーニ', aliases: [], group: '果菜', optTemp: '7〜10℃', optHum: '90〜95%', chillSensitive: true, moistureSensitive: false, heatSensitive: true, drySensitive: true, note: '低温障害と傷からの軟腐に注意' },
    { name: 'オクラ', aliases: [], group: '果菜', optTemp: '8〜10℃', optHum: '90〜95%', chillSensitive: true, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '7℃以下で黒変しやすい。高温時は即予冷して鮮度維持' },
    { name: 'トウモロコシ', aliases: ['スイートコーン', 'とうもろこし'], group: '果菜', optTemp: '0〜2℃', optHum: '95〜98%', chillSensitive: false, moistureSensitive: false, heatSensitive: true, drySensitive: true, note: '収穫直後から糖度急落。早朝収穫＋即予冷（立てて保管）' },
    { name: 'カボチャ', aliases: ['かぼちゃ', '南瓜'], group: '果菜', optTemp: '10〜15℃', optHum: '60〜75%', chillSensitive: true, moistureSensitive: true, heatSensitive: false, drySensitive: false, note: '風通しの良い冷暗所で追熟・キュアリング。多湿は腐敗原因' },
    { name: 'エダマメ', aliases: ['枝豆', 'えだまめ'], group: '豆類', optTemp: '0〜2℃', optHum: '95%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '呼吸量が高く品温上昇しやすい。早朝収穫と即予冷が最優先' },
    { name: 'インゲン', aliases: ['いんげん', 'さやいんげん', 'スナップエンドウ', 'エンドウ'], group: '豆類', optTemp: '4〜7℃', optHum: '90〜95%', chillSensitive: true, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '乾燥・蒸れ双方に注意。通気性のある袋で冷蔵' },
    { name: 'キャベツ', aliases: ['きゃべつ'], group: '葉菜', optTemp: '0〜2℃', optHum: '95〜98%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '雨天収穫は切り口・外葉から腐敗しやすい。風乾後に冷蔵' },
    { name: 'ハクサイ', aliases: ['白菜', 'はくさい'], group: '葉菜', optTemp: '0〜2℃', optHum: '95〜98%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '立てて保管。外葉の水分過多は軟腐病に注意' },
    { name: 'レタス', aliases: ['サニーレタス', 'リーフレタス', 'グリーンリーフ'], group: '葉菜', optTemp: '0〜2℃', optHum: '95〜98%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '品温上昇で萎れ・褐変急進。早朝収穫・真空/氷冷予冷を推奨' },
    { name: 'ホウレンソウ', aliases: ['ほうれん草', 'ほうれんそう'], group: '葉菜', optTemp: '0〜2℃', optHum: '95〜98%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '乾燥で即萎れ。保湿＋低温管理、雨天収穫は水切り徹底' },
    { name: 'コマツナ', aliases: ['小松菜', 'こまつな', 'ミズナ', '水菜', 'チンゲンサイ'], group: '葉菜', optTemp: '0〜2℃', optHum: '95〜98%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '蒸散が速く高温・乾燥に極弱。早朝収穫＆即予冷' },
    { name: 'ネギ', aliases: ['長ネギ', '白ネギ', '青ネギ', '九条ネギ', 'ねぎ'], group: '葉菜', optTemp: '0〜2℃', optHum: '95〜98%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '高温時は蒸れ・ぬめりが出やすい。通気と低温を確保' },
    { name: 'ブロッコリー', aliases: ['カリフラワー'], group: '花菜', optTemp: '0〜2℃', optHum: '95〜98%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '黄化が極めて速い。即予冷・氷詰め・早期出荷判断' },
    { name: 'ダイコン', aliases: ['大根', 'だいこん', 'カブ', 'かぶ'], group: '根菜', optTemp: '0〜2℃', optHum: '95〜98%', chillSensitive: false, moistureSensitive: false, heatSensitive: true, drySensitive: true, note: '葉付きは蒸散大のため葉切り検討。乾燥防止＋低温保管' },
    { name: 'ニンジン', aliases: ['人参', 'にんじん'], group: '根菜', optTemp: '0〜2℃', optHum: '95〜98%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '水洗後は表面を乾かし保湿冷蔵。高温・乾燥でひび割れ・萎れ' },
    { name: 'ゴボウ', aliases: ['ごぼう', '牛蒡'], group: '根菜', optTemp: '0〜2℃', optHum: '90〜95%', chillSensitive: false, moistureSensitive: false, heatSensitive: false, drySensitive: true, note: '泥付きは乾燥しにくい。洗い後は保湿保管' },
    { name: 'タマネギ', aliases: ['玉ねぎ', 'たまねぎ', '玉葱', 'ニンニク', 'にんにく'], group: '鱗茎', optTemp: '0〜5℃（常温は冷暗風通）', optHum: '65〜70%', chillSensitive: false, moistureSensitive: true, heatSensitive: false, drySensitive: false, note: '多湿・雨濡れは腐敗直結。必ず風乾・乾燥保管を優先' },
    { name: 'ジャガイモ', aliases: ['じゃがいも', '馬鈴薯', 'ばれいしょ'], group: 'イモ', optTemp: '4〜8℃（加工用は8〜10℃）', optHum: '85〜90%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: false, note: '光遮断（緑化防止）＋多湿時の腐敗防止。濡れ芋は風乾必須' },
    { name: 'サツマイモ', aliases: ['さつまいも', '甘藷', '紅はるか', '鳴門金時'], group: 'イモ', optTemp: '13〜15℃', optHum: '85〜90%', chillSensitive: true, moistureSensitive: true, heatSensitive: false, drySensitive: false, note: '10℃以下で低温障害・腐敗。冬場・冷え込み時は保温保管必須' },
    { name: 'サトイモ', aliases: ['里芋', 'さといも'], group: 'イモ', optTemp: '10〜12℃', optHum: '85〜90%', chillSensitive: true, moistureSensitive: true, heatSensitive: false, drySensitive: true, note: '5℃以下で腐敗しやすい。寒波前は屋内保温＋適度な保湿' },
    { name: 'ショウガ', aliases: ['生姜', 'しょうが'], group: '根菜', optTemp: '12〜15℃', optHum: '85〜90%', chillSensitive: true, moistureSensitive: true, heatSensitive: false, drySensitive: true, note: '低温障害に注意。冷え込み日は保温を徹底' },
    { name: 'イチゴ', aliases: ['いちご', '苺'], group: '果菜', optTemp: '0〜2℃', optHum: '90〜95%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '傷み・カビが極めて早い。無洗・一段並べて即冷蔵予冷' },
    { name: 'スイカ', aliases: ['すいか', '西瓜'], group: '果菜', optTemp: '10〜15℃', optHum: '80〜85%', chillSensitive: true, moistureSensitive: false, heatSensitive: true, drySensitive: false, note: '冷やしすぎで低温障害・肉質劣化。高温時は直射日光を避け風通し良く保管' },
    { name: 'メロン', aliases: ['めろん'], group: '果菜', optTemp: '10〜15℃（追熟18〜22℃）', optHum: '80〜90%', chillSensitive: true, moistureSensitive: true, heatSensitive: false, drySensitive: false, note: '未熟果は低温障害に注意。追熟後は冷蔵で鮮度維持' },
    { name: 'アスパラガス', aliases: ['アスパラ', 'あすぱらがす'], group: '茎菜', optTemp: '0〜2℃', optHum: '95%', chillSensitive: false, moistureSensitive: false, heatSensitive: true, drySensitive: true, note: '呼吸量が高く高温で穂先開き・硬化。早朝収穫し立てて保湿冷蔵' },
    { name: 'ニラ', aliases: ['にら', '韮'], group: '葉菜', optTemp: '0〜2℃', optHum: '95%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '高温・蒸れで黄化や腐敗が速い。即予冷・通気保湿で管理' },
    { name: 'シュンギク', aliases: ['春菊', 'しゅんぎく', '菊菜'], group: '葉菜', optTemp: '0〜2℃', optHum: '95%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '乾燥で萎れやすく多湿で腐敗しやすい。水切り後に保湿冷蔵' },
    { name: 'ゴーヤ', aliases: ['ごーや', 'ニガウリ', 'にがうり', '苦瓜'], group: '果菜', optTemp: '10〜13℃', optHum: '90〜95%', chillSensitive: true, moistureSensitive: false, heatSensitive: true, drySensitive: true, note: '低温障害と黄化に注意。保湿袋で冷やしすぎずに保管' },
    { name: 'ソラマメ', aliases: ['そらまめ', 'そら豆', '蚕豆', '空豆'], group: '豆類', optTemp: '0〜2℃', optHum: '95%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '収穫後の鮮度・糖度低下が非常に速い。即予冷・早期出荷を優先' },
    { name: 'レンコン', aliases: ['れんこん', '蓮根'], group: '根菜', optTemp: '2〜5℃', optHum: '90〜95%', chillSensitive: false, moistureSensitive: false, heatSensitive: true, drySensitive: true, note: '乾燥すると黒変・硬化。濡れ新聞や泥付き保湿で冷蔵' },
    { name: 'ナガイモ', aliases: ['長芋', 'ながいも', 'ヤマイモ', '山芋', 'やまいも'], group: 'イモ', optTemp: '0〜5℃（常温は冷暗所）', optHum: '85〜90%', chillSensitive: false, moistureSensitive: true, heatSensitive: false, drySensitive: false, note: '切り口や傷からカビ・変色しやすい。おがくず・新聞で乾燥と過湿を防止' },
    { name: 'モロヘイヤ', aliases: ['もろへいや'], group: '葉菜', optTemp: '8〜12℃', optHum: '90〜95%', chillSensitive: true, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '5℃以下で黒変する低温障害に注意。乾燥・蒸れ双方を防ぐ' },
    { name: 'シソ', aliases: ['しそ', '大葉', 'おおば', '紫蘇'], group: '葉菜', optTemp: '5〜10℃', optHum: '90〜95%', chillSensitive: true, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '低温と乾燥で葉先が黒変・萎れやすい。適度に保湿し冷やしすぎない' },
    { name: 'ベビーリーフ', aliases: ['べびーりーふ', 'ルッコラ', 'るっこら'], group: '葉菜', optTemp: '0〜2℃', optHum: '95〜98%', chillSensitive: false, moistureSensitive: true, heatSensitive: true, drySensitive: true, note: '極端に萎れ・蒸れに弱い。表面水分を切り即予冷・冷蔵管理' }
  ];

  var state = {
    settings: cloneObj(DEFAULT_SETTINGS),
    settingsLoaded: false,
    prepData: null,
    prepLoading: false,
    lastPrepAt: 0,
    isAdmin: false,
    activeWorkerTab: 'tomorrow',
    activeScheduleTab: 'storage',
    cropSearch: '',
    scheduleActiveCrops: [],
    scheduleContextLoaded: false,
    scheduleContextLoading: false,
    lastScheduleContextAt: 0,
    scheduleCropFilterMode: 'active'
  };

  function cloneObj(o) {
    return JSON.parse(JSON.stringify(o));
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function getJstYmd(offsetDays) {
    var d = new Date(Date.now() + 9 * 3600 * 1000 + (Number(offsetDays) || 0) * 86400000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function getJstHour() {
    var d = new Date(Date.now() + 9 * 3600 * 1000);
    return d.getUTCHours();
  }

  function formatMdW(ymd) {
    var p = String(ymd || '').split('-').map(Number);
    if (p.length < 3 || !p[0]) return String(ymd || '');
    var dt = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12, 0, 0));
    return p[1] + '/' + p[2] + '(' + (WEEKDAY_JA[dt.getUTCDay()] || '') + ')';
  }

  function dayOffsetLabel(offset) {
    if (offset === 0) return '今日';
    if (offset === 1) return '明日';
    if (offset === 2) return '明後日';
    return offset + '日後';
  }

  function numOrNull(v) {
    if (v === '' || v === null || v === undefined) return null;
    var n = Number(v);
    return isFinite(n) ? Math.round(n * 10) / 10 : null;
  }

  function weatherEmoji(code) {
    var c = Number(code);
    if (c === 0) return '☀️';
    if (c === 1 || c === 2 || c === 3) return '🌤️';
    if (c === 45 || c === 48) return '🌫️';
    if (c >= 51 && c <= 57) return '🌧️';
    if (c >= 61 && c <= 67) return '☔';
    if (c >= 71 && c <= 77) return '❄️';
    if (c >= 80 && c <= 82) return '🌧️';
    if (c >= 85 && c <= 86) return '⛄';
    if (c >= 95) return '⚡';
    return '☁️';
  }

  function gearIcon(name) {
    var s = String(name || '').trim();
    if (GEAR_ICONS[s]) return GEAR_ICONS[s];
    if (/防寒|上着|ジャンパー|ダウン|カイロ/.test(s)) return '🧥';
    if (/手袋|軍手|グローブ/.test(s)) return '🧤';
    if (/雨|カッパ|レイン/.test(s)) return '☔';
    if (/長靴|ブーツ/.test(s)) return '🥾';
    if (/空調|ファン|冷却|ベスト/.test(s)) return '🌀';
    if (/帽|キャップ|ハット/.test(s)) return '🧢';
    if (/マスク/.test(s)) return '😷';
    if (/メガネ|ゴーグル|保護/.test(s)) return '🥽';
    if (/ヘルメット/.test(s)) return '⛑️';
    if (/安全靴/.test(s)) return '👢';
    if (/水|塩|タオル|ドリンク/.test(s)) return '💧';
    if (/耳|イヤー/.test(s)) return '🎧';
    return '🎒';
  }

  function normalizeGearList(raw) {
    var arr = [];
    if (Array.isArray(raw)) arr = raw;
    else if (raw != null && raw !== '') arr = String(raw).split(/[,、\n／\/]+/);
    var seen = {};
    var out = [];
    arr.forEach(function (item) {
      var s = String(item == null ? '' : item).trim();
      if (!s || seen[s]) return;
      seen[s] = true;
      out.push(s);
    });
    return out;
  }

  function normalizeSettings(raw) {
    var src = (raw && typeof raw === 'object') ? raw : {};
    var toNum = function (v, fb) {
      var n = Number(v);
      return (v !== '' && v !== null && v !== undefined && isFinite(n)) ? n : fb;
    };
    var toBool = function (v, fb) {
      return typeof v === 'boolean' ? v : fb;
    };
    var toGear = function (v, fbArr) {
      var norm = normalizeGearList(v);
      return norm.length ? norm : fbArr.slice();
    };
    return {
      enabled: toBool(src.enabled, DEFAULT_SETTINGS.enabled),
      coldAlertEnabled: toBool(src.coldAlertEnabled, DEFAULT_SETTINGS.coldAlertEnabled),
      coldTempMaxC: toNum(src.coldTempMaxC, DEFAULT_SETTINGS.coldTempMaxC),
      coldGearItems: toGear(src.coldGearItems, DEFAULT_SETTINGS.coldGearItems),
      rainAlertEnabled: toBool(src.rainAlertEnabled, DEFAULT_SETTINGS.rainAlertEnabled),
      rainMinMm: Math.max(0, toNum(src.rainMinMm, DEFAULT_SETTINGS.rainMinMm)),
      rainMinProbPct: Math.max(0, Math.min(100, toNum(src.rainMinProbPct, DEFAULT_SETTINGS.rainMinProbPct))),
      rainGearItems: toGear(src.rainGearItems, DEFAULT_SETTINGS.rainGearItems),
      coolingVestEnabled: toBool(src.coolingVestEnabled, DEFAULT_SETTINGS.coolingVestEnabled),
      coolingVestTempMinC: toNum(src.coolingVestTempMinC, DEFAULT_SETTINGS.coolingVestTempMinC),
      coolingVestGearItems: toGear(src.coolingVestGearItems, DEFAULT_SETTINGS.coolingVestGearItems),
      summerTimeEnabled: toBool(src.summerTimeEnabled, DEFAULT_SETTINGS.summerTimeEnabled),
      summerTimeTempMinC: toNum(src.summerTimeTempMinC, DEFAULT_SETTINGS.summerTimeTempMinC),
      summerTimeLookaheadDays: Math.max(1, Math.min(7, Math.round(toNum(src.summerTimeLookaheadDays, DEFAULT_SETTINGS.summerTimeLookaheadDays)))),
      storageAlertEnabled: toBool(src.storageAlertEnabled, DEFAULT_SETTINGS.storageAlertEnabled),
      storageFrostTempC: toNum(src.storageFrostTempC, DEFAULT_SETTINGS.storageFrostTempC),
      storageChillTempC: toNum(src.storageChillTempC, DEFAULT_SETTINGS.storageChillTempC),
      storageHeatTempC: toNum(src.storageHeatTempC, DEFAULT_SETTINGS.storageHeatTempC),
      storageHighHumidityPct: Math.max(30, Math.min(100, toNum(src.storageHighHumidityPct, DEFAULT_SETTINGS.storageHighHumidityPct))),
      storageDryHumidityPct: Math.max(10, Math.min(80, toNum(src.storageDryHumidityPct, DEFAULT_SETTINGS.storageDryHumidityPct)))
    };
  }

  function loadLocalSettings() {
    try {
      var raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) return normalizeSettings(JSON.parse(raw));
    } catch (e) {}
    return cloneObj(DEFAULT_SETTINGS);
  }

  function saveLocalSettings(s) {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(s));
    } catch (e) {}
  }

  state.settings = loadLocalSettings();

  function getScheduleCropsCacheKey() {
    var org = 'default';
    try {
      org = String(localStorage.getItem('passionMapOrgId') || localStorage.getItem('pMapAdminOrgId') || 'default').trim() || 'default';
    } catch (e) {}
    return SCHEDULE_CROPS_CACHE_PREFIX + org;
  }

  function loadLocalScheduleCrops() {
    try {
      var raw = localStorage.getItem(getScheduleCropsCacheKey());
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
        if (parsed && Array.isArray(parsed.activeCropDetails)) return parsed.activeCropDetails;
      }
    } catch (e) {}
    return [];
  }

  function saveLocalScheduleCrops(details) {
    try {
      localStorage.setItem(getScheduleCropsCacheKey(), JSON.stringify({
        savedAt: Date.now(),
        activeCropDetails: Array.isArray(details) ? details : []
      }));
    } catch (e) {}
  }

  state.scheduleActiveCrops = loadLocalScheduleCrops();

  function isCurrentUserAdmin() {
    try {
      if (state.isAdmin) return true;
      if (state.prepData && state.prepData.isAdmin) return true;
      if (typeof global.isWorkerAdmin === 'function' && global.isWorkerAdmin()) return true;
      var role = String(localStorage.getItem('passionMapUserRole') || '');
      var rawRole = String(localStorage.getItem('passionMapUserRawRole') || '').toLowerCase();
      return role.indexOf('管理') >= 0 || rawRole === 'owner' || rawRole === 'admin' || rawRole === 'developer';
    } catch (e) {
      return false;
    }
  }

  function currentUserInfo() {
    var userId = '';
    var userName = '';
    try {
      userId = String(localStorage.getItem('passionMapUserId') || '').trim();
      userName = String((typeof global.currentUser !== 'undefined' && global.currentUser) || localStorage.getItem('passionMapUserName') || '').trim();
    } catch (e) {}
    return { userId: userId, userName: userName };
  }

  function hasActiveSession() {
    try {
      if (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.getSession === 'function') {
        var s = global.PassionMapSupabaseBridge.getSession();
        if (s && (s.access_token || s.accessToken || s.refresh_token)) return true;
      }
      return Boolean(localStorage.getItem('passionMapUserId') && (localStorage.getItem('passionMapUserPw') || localStorage.getItem('passionMapSupabaseSession')));
    } catch (e) {
      return false;
    }
  }

  function isSchedulePage() {
    try {
      return Boolean(document.getElementById('scheduleTable') || document.getElementById('btnScheduleWeatherOps') || /schedule\.html/i.test(String(global.location && global.location.pathname || '')));
    } catch (e) {
      return false;
    }
  }

  function isWorkerPage() {
    try {
      return Boolean(document.getElementById('workerTopBar') || document.getElementById('btnWeatherGearPrep') || /worker\.html/i.test(String(global.location && global.location.pathname || '')));
    } catch (e) {
      return false;
    }
  }

  function isDismissed(key) {
    try {
      return localStorage.getItem(DISMISS_STORAGE_PREFIX + key) === '1';
    } catch (e) {
      return false;
    }
  }

  function setDismissed(key) {
    try {
      localStorage.setItem(DISMISS_STORAGE_PREFIX + key, '1');
    } catch (e) {}
  }

  function isSessionHidden(key) {
    try {
      return sessionStorage.getItem(SESSION_HIDE_PREFIX + key) === '1';
    } catch (e) {
      return false;
    }
  }

  function setSessionHidden(key) {
    try {
      sessionStorage.setItem(SESSION_HIDE_PREFIX + key, '1');
    } catch (e) {}
  }

  function clearWorkerBannerHideState() {
    var todayKey = 'worker:' + getJstYmd(0);
    try {
      localStorage.removeItem(DISMISS_STORAGE_PREFIX + todayKey);
    } catch (e) {}
    try {
      sessionStorage.removeItem(SESSION_HIDE_PREFIX + todayKey);
    } catch (e) {}
  }

  function loadChecklistMap(ymd) {
    try {
      var raw = localStorage.getItem(CHECKLIST_STORAGE_PREFIX + ymd);
      if (raw) return JSON.parse(raw) || {};
    } catch (e) {}
    return {};
  }

  function saveChecklistMap(ymd, mapObj) {
    try {
      localStorage.setItem(CHECKLIST_STORAGE_PREFIX + ymd, JSON.stringify(mapObj || {}));
    } catch (e) {}
  }

  // ========================================================================
  // Open-Meteo 天気データ解析（日別 7日間）
  // ========================================================================
  function extractDaysForecast(weatherData, todayYmd, settings) {
    var st = normalizeSettings(settings || state.settings);
    if (!weatherData || !weatherData.daily || !Array.isArray(weatherData.daily.time)) return [];
    var d = weatherData.daily;
    var h = weatherData.hourly || {};
    var hTimes = Array.isArray(h.time) ? h.time : [];
    var hHum = Array.isArray(h.relative_humidity_2m) ? h.relative_humidity_2m : [];
    var todayStr = todayYmd || getJstYmd(0);
    var startIdx = d.time.indexOf(todayStr);
    if (startIdx < 0) startIdx = 0;

    // 過去からの連続無降水日数（当日基準）
    var dryStreak = 0;
    for (var p = startIdx; p >= 0; p--) {
      var pr = numOrNull((d.precipitation_sum || [])[p]);
      if (pr !== null && pr < 0.5) dryStreak++;
      else if (pr !== null) break;
    }

    var humByDate = {};
    for (var hi = 0; hi < hTimes.length; hi++) {
      var datePart = String(hTimes[hi] || '').slice(0, 10);
      var hv = numOrNull(hHum[hi]);
      if (!datePart || hv === null) continue;
      if (!humByDate[datePart]) humByDate[datePart] = [];
      humByDate[datePart].push(hv);
    }

    var days = [];
    var endIdx = Math.min(d.time.length, startIdx + 7);
    for (var i = startIdx; i < endIdx; i++) {
      var date = String(d.time[i] || '').slice(0, 10);
      if (!date) continue;
      var code = numOrNull((d.weathercode || [])[i]);
      var tMax = numOrNull((d.temperature_2m_max || [])[i]);
      var tMin = numOrNull((d.temperature_2m_min || [])[i]);
      var rainMm = numOrNull((d.precipitation_sum || [])[i]);
      var probMax = numOrNull((d.precipitation_probability_max || [])[i]);
      var windMax = numOrNull((d.wind_speed_10m_max || [])[i]);
      var hArr = humByDate[date] || [];
      var humAvg = null, humMax = null, humMin = null;
      if (hArr.length) {
        var sum = 0;
        humMax = -999;
        humMin = 999;
        hArr.forEach(function (v) {
          sum += v;
          if (v > humMax) humMax = v;
          if (v < humMin) humMin = v;
        });
        humAvg = Math.round(sum / hArr.length);
        humMax = Math.round(humMax);
        humMin = Math.round(humMin);
      }
      var isRainCode = code !== null && code >= 51;
      var isRainy = (rainMm !== null && rainMm >= st.rainMinMm) ||
        (probMax !== null && probMax >= st.rainMinProbPct) ||
        isRainCode;

      days.push({
        dayOffset: i - startIdx,
        date: date,
        dateLabel: formatMdW(date),
        offsetLabel: dayOffsetLabel(i - startIdx),
        weatherCode: code,
        emoji: weatherEmoji(code),
        tMax: tMax,
        tMin: tMin,
        rainMm: rainMm !== null ? rainMm : 0,
        probMax: probMax,
        windMax: windMax,
        humidityAvg: humAvg,
        humidityMax: humMax,
        humidityMin: humMin,
        isRainy: isRainy,
        dryStreak: i === startIdx ? dryStreak : 0
      });
    }
    return days;
  }

  function formatRainMmLabel(mm) {
    var n = Number(mm);
    if (!isFinite(n) || n <= 0) return '0mm';
    var r = Math.round(n * 10) / 10;
    return (Math.abs(r - Math.round(r)) < 0.05 ? String(Math.round(r)) : r.toFixed(1)) + 'mm';
  }

  function extractHourlyPrecipTodayTomorrow(weatherData) {
    if (!weatherData || !weatherData.hourly || !Array.isArray(weatherData.hourly.time)) return null;
    var times = weatherData.hourly.time;
    var precip = Array.isArray(weatherData.hourly.precipitation) ? weatherData.hourly.precipitation : [];
    var today = getJstYmd(0);
    var tomorrow = getJstYmd(1);
    var nowHour = getJstHour();
    var points = [];
    for (var i = 0; i < times.length; i++) {
      var stamp = String(times[i] || '');
      var datePart = stamp.slice(0, 10);
      var hour = parseInt(stamp.slice(11, 13), 10);
      if (!datePart || !isFinite(hour)) continue;
      if (datePart === today && hour < nowHour) continue;
      if (datePart !== today && datePart !== tomorrow) continue;
      var mm = numOrNull(precip[i]);
      points.push({
        date: datePart,
        hour: hour,
        mm: mm !== null ? Math.max(0, mm) : 0,
        isToday: datePart === today,
        isTomorrow: datePart === tomorrow,
        isNow: datePart === today && hour === nowHour
      });
    }
    return points;
  }

  function buildBannerRainGraphHtml(weatherData) {
    var points = extractHourlyPrecipTodayTomorrow(weatherData);
    if (points === null) {
      return '<div class="wga-rain-graph is-loading">降水量を読み込み中</div>';
    }
    if (!points.length) {
      return '<div class="wga-rain-graph is-empty">時間別降水量はありません</div>';
    }
    var maxMm = 0;
    points.forEach(function (p) {
      if (p.mm > maxMm) maxMm = p.mm;
    });
    var scaleMax = Math.max(maxMm, 0.1);
    var bars = '';
    var lastDay = '';
    var firstOfDay = true;
    points.forEach(function (p) {
      if (p.date !== lastDay) {
        bars += '<div class="wga-rain-graph-day">' + (p.isToday ? '今日' : '明日') + '</div>';
        lastDay = p.date;
        firstOfDay = true;
      }
      var barH = p.mm > 0 ? Math.max(4, Math.round((p.mm / scaleMax) * 44)) : 2;
      var showLabel = firstOfDay || p.isNow || (p.hour % 3 === 0);
      firstOfDay = false;
      var cls = 'wga-rain-graph-col' + (p.isNow ? ' is-now' : '') + (p.mm > 0 ? ' has-rain' : '');
      var dayLabel = p.isToday ? '今日' : '明日';
      bars +=
        '<div class="' + cls + '" title="' + esc(dayLabel + ' ' + p.hour + '時 ' + formatRainMmLabel(p.mm)) + '">' +
        '  <div class="wga-rain-graph-bar-wrap"><div class="wga-rain-graph-bar" style="height:' + barH + 'px"></div></div>' +
        '  <div class="wga-rain-graph-hour">' + (showLabel ? String(p.hour) : '') + '</div>' +
        '</div>';
    });
    return (
      '<div class="wga-rain-graph">' +
      '  <div class="wga-rain-graph-head"><span>降水量（時間別）</span><span>最大 ' + esc(formatRainMmLabel(maxMm)) + '</span></div>' +
      '  <div class="wga-rain-graph-scroll">' + bars + '</div>' +
      '</div>'
    );
  }

  function formatTempCLabel(temp) {
    if (temp === '' || temp === null || temp === undefined) return '-';
    var n = Number(temp);
    if (!isFinite(n)) return '-';
    var r = Math.round(n * 10) / 10;
    if (Math.abs(r) < 0.05) r = 0;
    return (Math.abs(r - Math.round(r)) < 0.05 ? String(Math.round(r)) : r.toFixed(1)) + '℃';
  }

  function extractHourlyTempTodayTomorrow(weatherData) {
    if (!weatherData || !weatherData.hourly || !Array.isArray(weatherData.hourly.time)) return null;
    var times = weatherData.hourly.time;
    var temps = Array.isArray(weatherData.hourly.temperature_2m) ? weatherData.hourly.temperature_2m : [];
    var today = getJstYmd(0);
    var tomorrow = getJstYmd(1);
    var nowHour = getJstHour();
    var points = [];
    for (var i = 0; i < times.length; i++) {
      var stamp = String(times[i] || '');
      var datePart = stamp.slice(0, 10);
      var hour = parseInt(stamp.slice(11, 13), 10);
      if (!datePart || !isFinite(hour)) continue;
      if (datePart === today && hour < nowHour) continue;
      if (datePart !== today && datePart !== tomorrow) continue;
      points.push({
        date: datePart,
        hour: hour,
        temp: numOrNull(temps[i]),
        isToday: datePart === today,
        isTomorrow: datePart === tomorrow,
        isNow: datePart === today && hour === nowHour
      });
    }
    return points;
  }

  function buildBannerTempGraphHtml(weatherData, settings) {
    var points = extractHourlyTempTodayTomorrow(weatherData);
    if (points === null) {
      return '<div class="wga-temp-graph is-loading">気温を読み込み中</div>';
    }
    var validPoints = points.filter(function (p) { return p.temp !== null; });
    if (!validPoints.length) {
      return '<div class="wga-temp-graph is-empty">時間別気温はありません</div>';
    }
    var minTemp = Infinity;
    var maxTemp = -Infinity;
    validPoints.forEach(function (p) {
      if (p.temp < minTemp) minTemp = p.temp;
      if (p.temp > maxTemp) maxTemp = p.temp;
    });

    var st = normalizeSettings(settings || state.settings);
    var COL_W = 20;
    var PAD_LEFT = 16;
    var PAD_RIGHT = 16;
    var DAY_GAP = 14;
    var yTop = 28;
    var yBottom = 58;
    var plotH = yBottom - yTop;
    var areaBaseY = 63;
    var svgH = 82;

    var curX = PAD_LEFT;
    var todayStartX = null;
    var tomorrowStartX = null;
    var dividerX = null;
    var lastDate = '';
    var laidOut = points.map(function (p, idx) {
      var isFirstOfDay = p.date !== lastDate;
      if (idx > 0) {
        if (isFirstOfDay) {
          dividerX = Math.round((curX + (COL_W + DAY_GAP) / 2) * 10) / 10;
          curX += DAY_GAP;
        }
        curX += COL_W;
      }
      if (isFirstOfDay) {
        if (p.isToday && todayStartX === null) todayStartX = curX;
        if (p.isTomorrow && tomorrowStartX === null) tomorrowStartX = curX;
      }
      lastDate = p.date;
      return {
        date: p.date,
        hour: p.hour,
        temp: p.temp,
        isToday: p.isToday,
        isTomorrow: p.isTomorrow,
        isNow: p.isNow,
        x: curX,
        y: null,
        isFirstOfDay: isFirstOfDay,
        isGlobalMin: false,
        isGlobalMax: false
      };
    });

    var minMarked = false;
    var maxMarked = false;
    laidOut.forEach(function (p) {
      if (p.temp === null) return;
      if (!minMarked && p.temp === minTemp) {
        p.isGlobalMin = true;
        minMarked = true;
      }
      if (!maxMarked && p.temp === maxTemp) {
        p.isGlobalMax = true;
        maxMarked = true;
      }
    });

    var lastX = laidOut.length ? laidOut[laidOut.length - 1].x : PAD_LEFT;
    var svgW = Math.max(220, lastX + PAD_RIGHT);
    var tempToY = function (t) {
      if (maxTemp === minTemp) return Math.round(((yTop + yBottom) / 2) * 10) / 10;
      return Math.round((yBottom - ((t - minTemp) / (maxTemp - minTemp)) * plotH) * 10) / 10;
    };
    var tempColor = function (t) {
      if (t <= st.coldTempMaxC) return '#1d4ed8';
      if (t >= st.coolingVestTempMinC) return '#dc2626';
      return '#ea580c';
    };

    var segments = [];
    var curSeg = [];
    laidOut.forEach(function (p) {
      if (p.temp === null) {
        if (curSeg.length) {
          segments.push(curSeg);
          curSeg = [];
        }
        return;
      }
      p.y = tempToY(p.temp);
      curSeg.push(p);
    });
    if (curSeg.length) segments.push(curSeg);

    var svgParts = [];
    svgParts.push(
      '<defs><linearGradient id="wgaTempAreaGrad" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#fb923c" stop-opacity="0.26"/>' +
      '<stop offset="100%" stop-color="#fb923c" stop-opacity="0.02"/>' +
      '</linearGradient></defs>'
    );

    if (todayStartX !== null) {
      svgParts.push('<text x="' + todayStartX + '" y="11" font-size="9.5" font-weight="800" fill="#c2410c" text-anchor="start">今日</text>');
    }
    if (tomorrowStartX !== null) {
      svgParts.push('<text x="' + tomorrowStartX + '" y="11" font-size="9.5" font-weight="800" fill="#c2410c" text-anchor="start">明日</text>');
    }
    if (dividerX !== null) {
      svgParts.push('<line x1="' + dividerX + '" y1="3" x2="' + dividerX + '" y2="68" stroke="#fed7aa" stroke-width="1" stroke-dasharray="2,2"/>');
    }

    if (minTemp <= 0 && maxTemp >= 0 && maxTemp > minTemp) {
      var y0 = tempToY(0);
      svgParts.push('<line x1="0" y1="' + y0 + '" x2="' + svgW + '" y2="' + y0 + '" stroke="#60a5fa" stroke-width="1" stroke-dasharray="3,2" opacity="0.7"/>');
      svgParts.push('<text x="2" y="' + Math.max(19, Math.round((y0 - 2) * 10) / 10) + '" font-size="8" font-weight="700" fill="#2563eb">0℃</text>');
    }

    segments.forEach(function (seg) {
      if (seg.length >= 2) {
        var areaPath = 'M' + seg[0].x + ',' + areaBaseY + ' ' +
          seg.map(function (p) { return 'L' + p.x + ',' + p.y; }).join(' ') +
          ' L' + seg[seg.length - 1].x + ',' + areaBaseY + ' Z';
        svgParts.push('<path d="' + areaPath + '" fill="url(#wgaTempAreaGrad)"/>');
        var linePts = seg.map(function (p) { return p.x + ',' + p.y; }).join(' ');
        svgParts.push('<polyline points="' + linePts + '" fill="none" stroke="#ea580c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>');
      }
    });

    var lastValLabelX = -999;
    var lastHourLabelX = -999;
    laidOut.forEach(function (p) {
      var showHour = (p.isNow || p.isFirstOfDay || (p.hour % 3 === 0)) && (p.x - lastHourLabelX >= 18);
      if (showHour) {
        svgParts.push(
          '<text x="' + p.x + '" y="76" font-size="9" font-weight="' + (p.isNow ? '800' : '700') +
          '" fill="' + (p.isNow ? '#0f172a' : '#64748b') + '" text-anchor="middle">' + esc(String(p.hour)) + '</text>'
        );
        lastHourLabelX = p.x;
      }

      if (p.temp === null || p.y === null) return;

      var wantVal = p.isNow || p.isFirstOfDay || (p.hour % 3 === 0) || p.isGlobalMin || p.isGlobalMax;
      var showVal = wantVal && (p.x - lastValLabelX >= 26);
      var dayLabel = p.isToday ? '今日' : '明日';
      var dotColor = tempColor(p.temp);
      var r = p.isNow ? 3.2 : ((showVal || p.isGlobalMin || p.isGlobalMax) ? 2.4 : 1.6);
      var stroke = p.isNow ? '#0f172a' : '#ffffff';
      var strokeW = p.isNow ? 1.4 : 0.9;

      if (showVal) {
        var roundedVal = Math.round(p.temp);
        if (roundedVal === 0) roundedVal = 0;
        var valY = Math.max(20, Math.round((p.y - 6) * 10) / 10);
        svgParts.push(
          '<text x="' + p.x + '" y="' + valY + '" font-size="9" font-weight="' + (p.isNow ? '800' : '700') +
          '" fill="' + dotColor + '" text-anchor="middle">' + esc(roundedVal + '°') + '</text>'
        );
        lastValLabelX = p.x;
      }

      svgParts.push(
        '<g><title>' + esc(dayLabel + ' ' + p.hour + '時 ' + formatTempCLabel(p.temp)) + '</title>' +
        '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + r + '" fill="' + dotColor + '" stroke="' + stroke + '" stroke-width="' + strokeW + '"/>' +
        '</g>'
      );
    });

    return (
      '<div class="wga-temp-graph">' +
      '  <div class="wga-temp-graph-head">' +
      '    <span>気温（時間別）</span>' +
      '    <span class="wga-temp-graph-range"><span class="is-min">最低 ' + esc(formatTempCLabel(minTemp)) + '</span> / <span class="is-max">最高 ' + esc(formatTempCLabel(maxTemp)) + '</span></span>' +
      '  </div>' +
      '  <div class="wga-temp-graph-scroll">' +
      '    <svg class="wga-temp-graph-svg" width="' + svgW + '" height="' + svgH + '" viewBox="0 0 ' + svgW + ' ' + svgH + '" role="img" aria-label="時間別気温グラフ">' +
      svgParts.join('') +
      '    </svg>' +
      '  </div>' +
      '</div>'
    );
  }

  // ========================================================================
  // 判定エンジン（純粋関数・単体テスト可能）
  // ========================================================================
  function evaluateWorkerDayAlerts(day, dayOffset, settings) {
    var st = normalizeSettings(settings || state.settings);
    if (!st.enabled || !day) return [];
    var alerts = [];
    var when = dayOffset === 1 ? '明日' : (dayOffset === 0 ? '本日' : day.offsetLabel);

    if (st.coldAlertEnabled && day.tMin !== null && day.tMin <= st.coldTempMaxC) {
      alerts.push({
        key: 'cold',
        severity: 'cold',
        icon: '🥶',
        title: when + 'は冷え込み注意（最低 ' + day.tMin + '℃）— 防寒着・防寒手袋が必要',
        message: '基準（' + st.coldTempMaxC + '℃以下）を下回ります。' + st.coldGearItems.join('・') + 'を準備・着用してください。',
        gear: st.coldGearItems.slice(),
        reasonLabel: '🥶 ' + when + ' 最低' + day.tMin + '℃',
        dayOffset: dayOffset,
        date: day.date
      });
    }

    if (st.rainAlertEnabled && day.isRainy && (dayOffset === 0 || dayOffset === 1)) {
      var detailParts = [];
      if (day.rainMm > 0) detailParts.push('降水 ' + day.rainMm + 'mm');
      if (day.probMax !== null) detailParts.push('確率 ' + day.probMax + '%');
      var detailTxt = detailParts.length ? ('（' + detailParts.join(' / ') + '）') : '';
      alerts.push({
        key: 'rain',
        severity: 'rain',
        icon: '☔',
        title: dayOffset === 1
          ? ('明日は雨予報' + detailTxt + ' — 雨具を準備してください')
          : ('本日は雨予報' + detailTxt + ' — 雨具を携行・着用してください'),
        message: dayOffset === 1
          ? '前日周知：明日に備えて ' + st.rainGearItems.join('・') + ' の準備をお願いします。'
          : '当日周知：作業中は ' + st.rainGearItems.join('・') + ' を活用し、滑落・冷えに注意してください。',
        gear: st.rainGearItems.slice(),
        reasonLabel: dayOffset === 1 ? '☔ 明日雨予報' : '☔ 本日雨予報',
        dayOffset: dayOffset,
        date: day.date
      });
    }

    if (st.coolingVestEnabled && day.tMax !== null && day.tMax >= st.coolingVestTempMinC) {
      alerts.push({
        key: 'cooling',
        severity: 'heat',
        icon: '🌀',
        title: when + 'は高温予想（最高 ' + day.tMax + '℃）— 空調服が必要',
        message: '基準（' + st.coolingVestTempMinC + '℃以上）を超えます。' + st.coolingVestGearItems.join('・') + 'と水分・塩分補給を準備してください。',
        gear: st.coolingVestGearItems.slice(),
        reasonLabel: '🌀 ' + when + ' 最高' + day.tMax + '℃',
        dayOffset: dayOffset,
        date: day.date
      });
    }

    return alerts;
  }

  function findMatchingWorkMaster(workName, workMasterList) {
    var target = String(workName || '').trim();
    if (!target || !Array.isArray(workMasterList)) return null;
    var norm = function (s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); };
    var tNorm = norm(target);

    for (var i = 0; i < workMasterList.length; i++) {
      var w = workMasterList[i];
      if (!w) continue;
      if (String(w.name || '').trim() === target) return w;
      var aliases = Array.isArray(w.aliases) ? w.aliases : (w.aliasNames ? String(w.aliasNames).split(/[,、\n]/) : []);
      for (var a = 0; a < aliases.length; a++) {
        if (String(aliases[a] || '').trim() === target) return w;
      }
    }
    for (var j = 0; j < workMasterList.length; j++) {
      var w2 = workMasterList[j];
      if (!w2) continue;
      if (norm(w2.name) === tNorm) return w2;
      var aliases2 = Array.isArray(w2.aliases) ? w2.aliases : (w2.aliasNames ? String(w2.aliasNames).split(/[,、\n]/) : []);
      for (var a2 = 0; a2 < aliases2.length; a2++) {
        if (norm(aliases2[a2]) === tNorm) return w2;
      }
    }
    return null;
  }

  function resolveTasksGear(tasks, workMasterList) {
    return (Array.isArray(tasks) ? tasks : []).map(function (t) {
      var wm = findMatchingWorkMaster(t.workName, workMasterList);
      var gear = wm ? normalizeGearList(wm.requiredGear) : [];
      var gearNote = wm ? String(wm.gearNote || '').trim() : '';
      return Object.assign({}, t, {
        requiredGear: gear,
        gearNote: gearNote,
        masterMatched: Boolean(wm)
      });
    });
  }

  function mergeGearChecklist(weatherAlerts, resolvedTasks) {
    var order = [];
    var map = {};
    var addItem = function (gearName, reason, kind) {
      var key = String(gearName || '').trim();
      if (!key) return;
      if (!map[key]) {
        map[key] = { name: key, icon: gearIcon(key), reasons: [], kinds: {} };
        order.push(key);
      }
      if (!map[key].reasons.some(function (r) { return r.text === reason; })) {
        map[key].reasons.push({ text: reason, kind: kind });
      }
      map[key].kinds[kind] = true;
    };

    (weatherAlerts || []).forEach(function (al) {
      (al.gear || []).forEach(function (g) {
        addItem(g, al.reasonLabel || al.title, al.severity || 'rain');
      });
    });

    (resolvedTasks || []).forEach(function (t) {
      if (!t.isMine) return;
      (t.requiredGear || []).forEach(function (g) {
        addItem(g, '🚜 ' + t.workName, 'work');
      });
    });

    return order.map(function (k) { return map[k]; });
  }

  function normalizeCropNameKey(name) {
    return String(name || '').replace(/[\s・\/（）()]/g, '').toLowerCase();
  }

  var GENERIC_CROP_WORDS = { '菜': true, '豆': true, '芋': true, 'いも': true, '野菜': true, '作物': true, 'その他': true };

  function matchCropStorageEntry(cropName) {
    var key = normalizeCropNameKey(cropName);
    if (!key) return null;

    var i, j, entry, names, nk;

    // Pass 1: exact match
    for (i = 0; i < CROP_STORAGE_DB.length; i++) {
      entry = CROP_STORAGE_DB[i];
      names = [entry.name].concat(entry.aliases || []);
      for (j = 0; j < names.length; j++) {
        nk = normalizeCropNameKey(names[j]);
        if (nk && key === nk) return entry;
      }
    }

    // Pass 2: longest DB name/alias contained in cropName (e.g. タマネギ matches タマネギ, not ネギ)
    var bestSub = null;
    var bestSubLen = 0;
    for (i = 0; i < CROP_STORAGE_DB.length; i++) {
      entry = CROP_STORAGE_DB[i];
      names = [entry.name].concat(entry.aliases || []);
      for (j = 0; j < names.length; j++) {
        nk = normalizeCropNameKey(names[j]);
        if (nk && key.indexOf(nk) >= 0 && nk.length > bestSubLen) {
          bestSub = entry;
          bestSubLen = nk.length;
        }
      }
    }
    if (bestSub) return bestSub;

    // Pass 3: shortest DB name/alias containing cropName (skip too-short or generic words)
    if (key.length >= 2 && !GENERIC_CROP_WORDS[key]) {
      var bestRev = null;
      var bestRevLen = Infinity;
      for (i = 0; i < CROP_STORAGE_DB.length; i++) {
        entry = CROP_STORAGE_DB[i];
        names = [entry.name].concat(entry.aliases || []);
        for (j = 0; j < names.length; j++) {
          nk = normalizeCropNameKey(names[j]);
          if (nk && nk.indexOf(key) >= 0 && nk.length < bestRevLen) {
            bestRev = entry;
            bestRevLen = nk.length;
          }
        }
      }
      if (bestRev) return bestRev;
    }

    return null;
  }

  function addDaysYmdLocal(ymd, offsetDays) {
    var p = String(ymd || '').split('-').map(Number);
    if (p.length < 3 || !p[0]) return getJstYmd(offsetDays);
    var dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + (Number(offsetDays) || 0)));
    return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }

  function normalizeActiveCropDetailsInput(input) {
    var map = {};
    var order = [];
    var SKIP_CROP_TOKENS = { '-': true, 'ー': true, '不明な作物': true, 'その他': true };
    var pushOne = function (rawName, srcLabels, latestDate, isHarvesting) {
      var s = String(rawName == null ? '' : rawName).trim();
      if (!s) return;
      s.split(/[,、\/／・]+/).forEach(function (part) {
        var tok = part.trim();
        if (!tok || SKIP_CROP_TOKENS[tok]) return;
        var k = tok.replace(/[\s　]+/g, '').toLowerCase();
        if (!k) return;
        if (!map[k]) {
          map[k] = {
            name: tok,
            sources: [],
            sourceLabels: [],
            latestDate: String(latestDate || ''),
            isHarvesting: Boolean(isHarvesting)
          };
          order.push(k);
        }
        var d = map[k];
        if (Array.isArray(srcLabels)) {
          srcLabels.forEach(function (lbl) {
            var ls = String(lbl || '').trim();
            if (ls && d.sourceLabels.indexOf(ls) < 0) d.sourceLabels.push(ls);
          });
        }
        if (latestDate && (!d.latestDate || String(latestDate) > d.latestDate)) {
          d.latestDate = String(latestDate);
        }
        if (isHarvesting) d.isHarvesting = true;
      });
    };

    (Array.isArray(input) ? input : []).forEach(function (item) {
      if (typeof item === 'string') {
        pushOne(item, [], '', false);
      } else if (item && typeof item === 'object' && item.name) {
        pushOne(item.name, item.sourceLabels || item.sources || [], item.latestDate || '', Boolean(item.isHarvesting));
        var k = String(item.name).trim().replace(/[\s　]+/g, '').toLowerCase();
        if (k && map[k] && Array.isArray(item.sources)) {
          item.sources.forEach(function (sk) {
            if (sk && map[k].sources.indexOf(sk) < 0) map[k].sources.push(sk);
          });
        }
      }
    });

    return order.map(function (k) { return map[k]; });
  }

  function formatCropListLabel(names, limit) {
    var list = Array.isArray(names) ? names.filter(Boolean) : [];
    var maxN = limit || 6;
    if (list.length <= maxN) return list.join('・');
    return list.slice(0, maxN).join('・') + ' ほか' + (list.length - maxN) + '品目';
  }

  function getActiveRowDisplayName(row) {
    if (!row) return '';
    if (row.matchedCrops && row.matchedCrops.length) {
      return row.matchedCrops.join('・');
    }
    return row.entry ? row.entry.name : '';
  }

  function evaluateScheduleOpsAlerts(days7, activeCropInput, settings, options) {
    var st = normalizeSettings(settings || state.settings);
    var filterToActive = !(options && options.filterToActive === false);
    var days = Array.isArray(days7) ? days7 : [];
    var nearDays = days.slice(0, 3);
    var summerLookahead = days.slice(0, st.summerTimeLookaheadDays);

    // ① サマータイム検討判定
    var summerDaysNear = [];
    var summerDaysWeek = [];
    var peakSummerTemp = null;
    if (st.enabled && st.summerTimeEnabled) {
      days.forEach(function (d) {
        if (d.tMax !== null && d.tMax >= st.summerTimeTempMinC) {
          summerDaysWeek.push(d);
          if (d.dayOffset < st.summerTimeLookaheadDays) {
            summerDaysNear.push(d);
          }
          if (peakSummerTemp === null || d.tMax > peakSummerTemp) {
            peakSummerTemp = d.tMax;
          }
        }
      });
    }

    var summerTimeAlert = null;
    if (summerDaysNear.length > 0) {
      summerTimeAlert = {
        key: 'summer_time',
        severity: 'heat',
        icon: '☀️',
        title: 'サマータイム検討通知（最高気温 ' + st.summerTimeTempMinC + '℃以上の予報）',
        days: summerDaysNear,
        weekDays: summerDaysWeek,
        peakTemp: peakSummerTemp,
        summary: summerDaysNear.map(function (d) { return d.offsetLabel + ' ' + d.dateLabel + '(' + d.tMax + '℃)'; }).join('、'),
        recommendations: [
          '始業を1〜2時間早める（例: 6:00〜7:00開始）シフトを検討',
          '高温時間帯（12:00〜15:00）の休憩延長・屋内選別作業への切替',
          '収穫物は早朝に収穫を集中させ、品温上昇前に予冷庫へ搬入',
          'ワーカーへ空調服・冷却グッズ・水分/塩分補給を周知'
        ]
      };
    }

    // ② 取扱中作物のマッチング（DB登録済は同一entryに集約、未登録もカスタム行として保持）
    var activeCropDetails = normalizeActiveCropDetailsInput(activeCropInput);
    var matchedActiveEntries = {};
    var activeEntryRowMap = {};
    var customKeyMap = {};
    var activeCropRows = [];

    activeCropDetails.forEach(function (detail) {
      var clean = String(detail.name || '').trim();
      if (!clean) return;
      var entry = matchCropStorageEntry(clean);
      var row;
      if (entry) {
        if (!activeEntryRowMap[entry.name]) {
          matchedActiveEntries[entry.name] = true;
          row = {
            entry: entry,
            sourceCrop: clean,
            matchedCrops: [],
            sourceLabels: [],
            latestDate: '',
            isHarvesting: false,
            isActive: true,
            isCustomFallback: false,
            flags: []
          };
          activeEntryRowMap[entry.name] = row;
          activeCropRows.push(row);
        } else {
          row = activeEntryRowMap[entry.name];
        }
      } else {
        var ck = clean.replace(/[\s　]+/g, '').toLowerCase();
        if (!customKeyMap[ck]) {
          row = {
            entry: {
              name: clean,
              aliases: [],
              group: 'その他（取扱中）',
              optTemp: '品目基準を確認',
              optHum: '-',
              chillSensitive: false,
              moistureSensitive: false,
              heatSensitive: false,
              drySensitive: false,
              note: '保存特性DB未登録の作物です。凍結・高温・多湿時の保管環境を確認してください'
            },
            sourceCrop: clean,
            matchedCrops: [],
            sourceLabels: [],
            latestDate: '',
            isHarvesting: false,
            isActive: true,
            isCustomFallback: true,
            flags: []
          };
          customKeyMap[ck] = row;
          activeCropRows.push(row);
        } else {
          row = customKeyMap[ck];
        }
      }
      if (row.matchedCrops.indexOf(clean) < 0) row.matchedCrops.push(clean);
      (detail.sourceLabels || []).forEach(function (lbl) {
        if (lbl && row.sourceLabels.indexOf(lbl) < 0) row.sourceLabels.push(lbl);
      });
      if (detail.latestDate && (!row.latestDate || detail.latestDate > row.latestDate)) {
        row.latestDate = detail.latestDate;
      }
      if (detail.isHarvesting) row.isHarvesting = true;
    });

    // ③ 向こう3日間の気象リスクフラグ判定
    var minLow = null, minLowDay = null;
    var maxHigh = null, maxHighDay = null;
    var maxHum = null, maxHumDay = null;
    var minHum = null, minHumDay = null;
    var rainyDays = [];
    var dryStreak = (days[0] && days[0].dryStreak) || 0;

    nearDays.forEach(function (d) {
      if (d.tMin !== null && (minLow === null || d.tMin < minLow)) { minLow = d.tMin; minLowDay = d; }
      if (d.tMax !== null && (maxHigh === null || d.tMax > maxHigh)) { maxHigh = d.tMax; maxHighDay = d; }
      if (d.humidityAvg !== null && (maxHum === null || d.humidityAvg > maxHum)) { maxHum = d.humidityAvg; maxHumDay = d; }
      if (d.humidityMin !== null && (minHum === null || d.humidityMin < minHum)) { minHum = d.humidityMin; minHumDay = d; }
      if (d.isRainy) rainyDays.push(d);
    });

    var hasFrost = Boolean(st.enabled && st.storageAlertEnabled && nearDays.length > 0 && minLow !== null && minLow <= st.storageFrostTempC);
    var hasChill = Boolean(!hasFrost && st.enabled && st.storageAlertEnabled && nearDays.length > 0 && minLow !== null && minLow <= st.storageChillTempC);
    var hasHeat = Boolean(st.enabled && st.storageAlertEnabled && nearDays.length > 0 && maxHigh !== null && maxHigh >= st.storageHeatTempC);
    var hasHumidity = Boolean(st.enabled && st.storageAlertEnabled && nearDays.length > 0 && (rainyDays.length > 0 || (maxHum !== null && maxHum >= st.storageHighHumidityPct)));
    var hasDry = Boolean(st.enabled && st.storageAlertEnabled && nearDays.length > 0 && ((minHum !== null && minHum <= st.storageDryHumidityPct) || dryStreak >= 4));

    // ④ 野菜保存判断アラート（filterToActive時は取扱中作物のみに限定）
    var storageAlerts = [];
    if (st.enabled && st.storageAlertEnabled && nearDays.length > 0 && !(filterToActive && activeCropRows.length === 0)) {
      if (hasFrost) {
        var frostNames = [];
        activeCropRows.forEach(function (r) {
          (r.matchedCrops || []).forEach(function (cn) { if (frostNames.indexOf(cn) < 0) frostNames.push(cn); });
        });
        var frostMsgPrefix = frostNames.length ? (formatCropListLabel(frostNames, 8) + '等の') : '';
        storageAlerts.push({
          key: 'storage_frost',
          severity: 'frost',
          icon: '❄️',
          title: '凍結・霜害リスク（最低 ' + minLow + '℃ / ' + minLowDay.offsetLabel + '）',
          message: frostMsgPrefix + '作業場・常温倉庫での夜間凍結に注意。収穫物は屋内保温エリアへ退避し、断熱カバー・加温設備を確認してください。',
          affectedTags: frostNames.length ? frostNames : ['全作物', '根菜・葉菜']
        });
      } else if (hasChill) {
        var chillRows = activeCropRows.filter(function (r) { return r.entry.chillSensitive; });
        var chillNames = chillRows.map(getActiveRowDisplayName).filter(Boolean);
        if (!filterToActive || chillRows.length > 0) {
          var chillTarget = chillNames.length ? formatCropListLabel(chillNames, 6) : 'トマト・キュウリ・ナス・ピーマン・サツマイモ等';
          storageAlerts.push({
            key: 'storage_chill',
            severity: 'cold',
            icon: '🌡️',
            title: '低温障害リスク（最低 ' + minLow + '℃ / ' + minLowDay.offsetLabel + '）',
            message: chillTarget + 'は冷やしすぎによる変色・風味低下・腐敗リスクがあります。保管温度（10〜13℃目安）と夜間保温を確認してください。',
            affectedTags: chillNames.length ? chillNames : ['果菜類', 'サツマイモ']
          });
        }
      }

      if (hasHeat) {
        var heatRows = activeCropRows.filter(function (r) { return r.entry.heatSensitive; });
        var heatNames = heatRows.map(getActiveRowDisplayName).filter(Boolean);
        if (!filterToActive || heatRows.length > 0) {
          var heatTarget = heatNames.length ? formatCropListLabel(heatNames, 6) : '葉菜類・トウモロコシ・エダマメ・ブロッコリー等';
          storageAlerts.push({
            key: 'storage_heat',
            severity: 'heat',
            icon: '🔥',
            title: '高温・品温上昇リスク（最高 ' + maxHigh + '℃ / ' + maxHighDay.offsetLabel + '）',
            message: heatTarget + 'の鮮度劣化が急進します。早朝収穫・遮光・即予冷（予冷庫/氷冷）を優先し、常温放置時間を最小化してください。',
            affectedTags: heatNames.length ? heatNames : ['葉菜類', '果菜類']
          });
        }
      }

      if (hasHumidity) {
        var moistRows = activeCropRows.filter(function (r) { return r.entry.moistureSensitive; });
        var moistNames = moistRows.map(getActiveRowDisplayName).filter(Boolean);
        if (!filterToActive || moistRows.length > 0) {
          var reasonTxt = rainyDays.length > 0
            ? ('雨予報 ' + rainyDays.map(function (d) { return d.offsetLabel; }).join('・'))
            : ('平均湿度 ' + maxHum + '% / ' + maxHumDay.offsetLabel);
          var moistTarget = moistNames.length ? formatCropListLabel(moistNames, 6) : 'タマネギ・ジャガイモ・カボチャ・葉物類';
          storageAlerts.push({
            key: 'storage_humidity',
            severity: 'rain',
            icon: '💧',
            title: '多湿・腐敗リスク（' + reasonTxt + '）',
            message: moistTarget + 'は表面水分・蒸れから腐敗しやすくなります。収穫後の風乾・除湿・通風場所の確保を行い、長期保管を避け早期出荷を検討してください。',
            affectedTags: moistNames.length ? moistNames : ['鱗茎・イモ類', '葉菜類']
          });
        }
      }

      if (hasDry) {
        var dryRows = activeCropRows.filter(function (r) { return r.entry.drySensitive; });
        var dryNames = dryRows.map(getActiveRowDisplayName).filter(Boolean);
        if (!filterToActive || dryRows.length > 0) {
          var dryReason = (minHum !== null && minHum <= st.storageDryHumidityPct)
            ? ('最低湿度 ' + minHum + '% / ' + minHumDay.offsetLabel)
            : ('連続無降水 ' + dryStreak + '日');
          var dryTarget = dryNames.length ? formatCropListLabel(dryNames, 6) : '葉菜類・根菜類';
          storageAlerts.push({
            key: 'storage_dry',
            severity: 'dry',
            icon: '🏜️',
            title: '乾燥・萎れリスク（' + dryReason + '）',
            message: dryTarget + 'は蒸散・萎れが進みやすい条件です。新聞紙・ポリ袋・保湿庫を活用し、直風を避けて保管してください。',
            affectedTags: dryNames.length ? dryNames : ['葉菜類', '根菜類']
          });
        }
      }
    }

    // 保管判断テーブル用行リスト（全品目リスト + 取扱中絞り込みリスト）
    var allCropRows = activeCropRows.slice();
    CROP_STORAGE_DB.forEach(function (entry) {
      if (!matchedActiveEntries[entry.name]) {
        allCropRows.push({
          entry: entry,
          sourceCrop: '',
          matchedCrops: [],
          sourceLabels: [],
          latestDate: '',
          isHarvesting: false,
          isActive: false,
          isCustomFallback: false,
          flags: []
        });
      }
    });

    allCropRows.forEach(function (row) {
      var flags = [];
      if (hasFrost) {
        flags.push({ label: '凍結注意', kind: 'frost' });
      } else if (hasChill && row.entry.chillSensitive) {
        flags.push({ label: '低温注意', kind: 'cold' });
      }
      if (hasHeat && row.entry.heatSensitive) {
        flags.push({ label: '即予冷', kind: 'heat' });
      }
      if (hasHumidity && row.entry.moistureSensitive) {
        flags.push({ label: '風乾・通風', kind: 'rain' });
      }
      if (hasDry && row.entry.drySensitive) {
        flags.push({ label: '保湿', kind: 'dry' });
      }
      row.flags = flags;
    });

    return {
      summerTimeAlert: summerTimeAlert,
      summerDaysWeek: summerDaysWeek,
      storageAlerts: storageAlerts,
      cropRows: filterToActive ? activeCropRows : allCropRows,
      activeCropRows: activeCropRows,
      allCropRows: allCropRows,
      activeCropCount: activeCropRows.length,
      activeCropDetails: activeCropDetails,
      filterToActive: filterToActive,
      lookaheadDays: summerLookahead
    };
  }

  // ========================================================================
  // 天気データ・翌日作業予定・稼働中作物の取得
  // ========================================================================
  function collectActiveCropDetailsFromPage() {
    var todayYmd = getJstYmd(0);
    var future30 = addDaysYmdLocal(todayYmd, 30);
    var merged = [];

    if (Array.isArray(state.scheduleActiveCrops)) {
      state.scheduleActiveCrops.forEach(function (it) {
        if (it) merged.push(it);
      });
    }

    // a) getActiveScheduleList()（直近30日以内または実行中・日付未設定）
    try {
      if (typeof global.getActiveScheduleList === 'function') {
        (global.getActiveScheduleList() || []).forEach(function (s) {
          if (!s || !s.cropName) return;
          var sYmd = String(s.schedDateYmd || '').slice(0, 10);
          var dYmd = String(s.deadlineYmd || '').slice(0, 10);
          var isNear = Boolean(s.isMidWork) ||
            (sYmd && sYmd <= future30) ||
            (dYmd && dYmd <= future30) ||
            (!sYmd && !dYmd);
          if (!isNear) return;
          var isHarvest = String(s.workName || '').indexOf('収穫') >= 0;
          var labels = [];
          if (s.isCultivationHistory) labels.push('栽培歴');
          else labels.push('作業予定');
          if (isHarvest) labels.push('収穫中・直近収穫');
          merged.push({
            name: s.cropName,
            sourceLabels: labels,
            latestDate: sYmd || dYmd || '',
            isHarvesting: isHarvest
          });
        });
      }
    } catch (e) {}

    // b) キャッシュ済みの _schedInitPolygonsById の写真から定植・片付け履歴を判定
    try {
      var initMap = global._schedInitPolygonsById;
      if (initMap && typeof initMap === 'object') {
        var CLEAR_RE = /チッパー|畝つぶし|片付け|残渣処理/;
        Object.keys(initMap).forEach(function (pid) {
          var p = initMap[pid];
          var photos = (p && Array.isArray(p.photos)) ? p.photos : [];
          if (!photos.length) return;
          var sorted = photos.slice().sort(function (a, b) {
            var dA = String(((a && a.data && a.data.workDate) || (a && a.date) || '')).replace(/\//g, '-');
            var dB = String(((b && b.data && b.data.workDate) || (b && b.date) || '')).replace(/\//g, '-');
            return dB.localeCompare(dA);
          });
          for (var i = 0; i < sorted.length; i++) {
            var ph = sorted[i];
            var wn = String((ph && ph.data && ph.data.workName) || '');
            if (!wn) continue;
            if (CLEAR_RE.test(wn)) break;
            if (wn.indexOf('定植') >= 0) {
              var crop = String((ph.data && (ph.data.crop || ph.data.cropName)) || '').trim();
              var wDate = String((ph.data && ph.data.workDate) || ph.date || '').replace(/\//g, '-').slice(0, 10);
              if (crop) {
                merged.push({
                  name: crop,
                  sourceLabels: ['生育中（作業記録）'],
                  latestDate: wDate,
                  isHarvesting: false
                });
              }
              break;
            }
          }
        });
      }
    } catch (e) {}

    // c) loadedPolygons の明示的作物フィールド
    try {
      if (typeof global.loadedPolygons === 'object' && global.loadedPolygons) {
        Object.keys(global.loadedPolygons).forEach(function (pid) {
          var p = global.loadedPolygons[pid];
          if (!p || p.isMarker) return;
          var cn = p.cropName || p.crop || p.currentCrop;
          if (cn) {
            merged.push({
              name: cn,
              sourceLabels: ['圃場'],
              latestDate: '',
              isHarvesting: false
            });
          }
        });
      }
    } catch (e) {}

    return normalizeActiveCropDetailsInput(merged);
  }

  function collectActiveCropNamesFromPage() {
    return collectActiveCropDetailsFromPage().map(function (d) { return d.name; });
  }

  async function fetchScheduleOpsContext(force) {
    if (!hasActiveSession() || typeof global.callGAS !== 'function') return null;
    if (!force && state.scheduleContextLoaded && (Date.now() - state.lastScheduleContextAt < 3 * 60 * 1000)) {
      return state.scheduleActiveCrops;
    }
    if (state.scheduleContextLoading) return state.scheduleActiveCrops;
    state.scheduleContextLoading = true;
    try {
      var res = await global.callGAS('getScheduleWeatherOpsContext', {
        todayYmd: getJstYmd(0)
      }, 1, { timeoutMs: 25000 });
      if (res && res.success) {
        var details = Array.isArray(res.activeCropDetails)
          ? res.activeCropDetails
          : (Array.isArray(res.activeCrops) ? res.activeCrops.map(function (n) { return { name: n }; }) : []);
        state.scheduleActiveCrops = normalizeActiveCropDetailsInput(details);
        state.scheduleContextLoaded = true;
        state.lastScheduleContextAt = Date.now();
        saveLocalScheduleCrops(state.scheduleActiveCrops);
        if (res.settings) {
          state.settings = normalizeSettings(res.settings);
          state.settingsLoaded = true;
          saveLocalSettings(state.settings);
        }
        return state.scheduleActiveCrops;
      }
    } catch (e) {
      console.warn('getScheduleWeatherOpsContext failed:', e);
      if (!state.settingsLoaded) {
        await fetchSettingsOnly();
      }
    } finally {
      state.scheduleContextLoading = false;
    }
    return state.scheduleActiveCrops;
  }

  async function ensureWeatherDataLoaded() {
    var ws = global.weatherSunshineState;
    if (ws && ws.data && ws.data.daily && Array.isArray(ws.data.daily.time)) {
      return ws.data;
    }
    var lat = null, lng = null;
    if (ws && isFinite(Number(ws.lat)) && isFinite(Number(ws.lng))) {
      lat = Number(ws.lat);
      lng = Number(ws.lng);
    } else if (global.map && typeof global.map.getCenter === 'function') {
      try {
        var c = global.map.getCenter();
        lat = c.lat();
        lng = c.lng();
      } catch (e) {}
    } else if (global.lastWeatherFetchPos && isFinite(Number(global.lastWeatherFetchPos.lat))) {
      lat = Number(global.lastWeatherFetchPos.lat);
      lng = Number(global.lastWeatherFetchPos.lng);
    }
    if (lat === null || lng === null) return null;
    try {
      var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) +
        '&longitude=' + encodeURIComponent(lng) +
        '&current_weather=true&past_days=7&forecast_days=8' +
        '&hourly=temperature_2m,relative_humidity_2m,precipitation,precipitation_probability,weathercode' +
        '&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max' +
        '&wind_speed_unit=ms&timezone=Asia%2FTokyo';
      var res = await fetch(url);
      if (!res.ok) return null;
      var data = await res.json();
      global.weatherSunshineState = global.weatherSunshineState || {};
      global.weatherSunshineState.data = data;
      global.weatherSunshineState.lat = lat;
      global.weatherSunshineState.lng = lng;
      global.weatherSunshineState.todayStr = getJstYmd(0);
      return data;
    } catch (e) {
      return null;
    }
  }

  async function fetchPrepData(force) {
    if (!hasActiveSession() || typeof global.callGAS !== 'function') return null;
    if (!force && state.prepData && (Date.now() - state.lastPrepAt < 3 * 60 * 1000)) {
      return state.prepData;
    }
    if (state.prepLoading) return state.prepData;
    state.prepLoading = true;
    try {
      var u = currentUserInfo();
      var res = await global.callGAS('getWorkerNextDayPrep', {
        userId: u.userId,
        userName: u.userName,
        todayYmd: getJstYmd(0),
        tomorrowYmd: getJstYmd(1)
      }, 1, { timeoutMs: 25000 });
      if (res && res.success) {
        state.prepData = res;
        state.lastPrepAt = Date.now();
        state.isAdmin = Boolean(res.isAdmin || state.isAdmin);
        if (res.settings) {
          state.settings = normalizeSettings(res.settings);
          state.settingsLoaded = true;
          saveLocalSettings(state.settings);
        }
      }
      return state.prepData;
    } catch (e) {
      console.warn('getWorkerNextDayPrep failed:', e);
      return state.prepData;
    } finally {
      state.prepLoading = false;
    }
  }

  async function fetchSettingsOnly() {
    if (!hasActiveSession() || typeof global.callGAS !== 'function') return state.settings;
    try {
      var res = await global.callGAS('getWeatherAdvisorSettings', {}, 1, { timeoutMs: 15000 });
      if (res && res.settings) {
        state.settings = normalizeSettings(res.settings);
        state.settingsLoaded = true;
        saveLocalSettings(state.settings);
      }
    } catch (e) {}
    return state.settings;
  }

  function getWorkMasterList() {
    if (state.prepData && Array.isArray(state.prepData.workMasterGear) && state.prepData.workMasterGear.length) {
      return state.prepData.workMasterGear;
    }
    if (typeof global.pdlWorkMaster !== 'undefined' && Array.isArray(global.pdlWorkMaster)) {
      return global.pdlWorkMaster;
    }
    return [];
  }

  // ========================================================================
  // お知らせフィード連携
  // ========================================================================
  function pushAlertsToActivityFeed(todayAlerts, tomorrowAlerts) {
    if (typeof global.pushWeatherAlertActivityNotice_ !== 'function') return;
    var all = [].concat(todayAlerts || [], tomorrowAlerts || []);
    all.forEach(function (al) {
      if (!al || !al.key || !al.date) return;
      global.pushWeatherAlertActivityNotice_({
        id: 'wga_' + al.key + '_' + al.date + '_d' + al.dayOffset,
        workDate: al.date,
        icon: al.icon,
        title: al.title,
        preview: al.message
      });
    });
  }

  // ========================================================================
  // バナー描画
  // ========================================================================
  function ensureBannerStack(stackId) {
    if (!document.body) return null;
    var existing = document.getElementById(stackId);
    if (existing) return existing;
    var el = document.createElement('div');
    el.id = stackId;
    el.className = 'wga-banner-stack';
    document.body.appendChild(el);
    return el;
  }

  function removeBanner(bannerId, stackId) {
    var b = document.getElementById(bannerId);
    if (b) b.remove();
    var s = document.getElementById(stackId);
    if (s && s.children.length === 0) s.remove();
  }

  function updateBadge(badgeId, count) {
    var el = document.getElementById(badgeId);
    if (!el) return;
    if (count > 0) {
      el.style.display = 'inline-block';
      el.textContent = count > 99 ? '99+' : String(count);
    } else {
      el.style.display = 'none';
      el.textContent = '';
    }
  }

  function renderWorkerBanner(todayAlerts, tomorrowAlerts, tomorrowTasks, weatherData) {
    var stackId = 'wgaWorkerBannerStack';
    var bannerId = 'wgaWorkerBanner';
    var todayYmd = getJstYmd(0);
    var dismissKey = 'worker:' + todayYmd;

    var myTomorrowTasks = (tomorrowTasks || []).filter(function (t) { return t.isMine; });
    var myTomorrowGearCount = myTomorrowTasks.reduce(function (sum, t) { return sum + ((t.requiredGear && t.requiredGear.length) || 0); }, 0);
    var totalAlerts = (todayAlerts || []).length + (tomorrowAlerts || []).length;

    updateBadge('weatherGearBadge', totalAlerts + (myTomorrowGearCount > 0 ? 1 : 0));

    if (!state.settings.enabled || (totalAlerts === 0 && myTomorrowGearCount === 0)) {
      removeBanner(bannerId, stackId);
      return;
    }
    if (isDismissed(dismissKey) || isSessionHidden(dismissKey)) {
      removeBanner(bannerId, stackId);
      return;
    }

    var primaryAlert = (tomorrowAlerts && tomorrowAlerts[0]) || (todayAlerts && todayAlerts[0]) || null;
    var severityCls = primaryAlert ? ('is-' + primaryAlert.severity) : '';
    var icon = primaryAlert ? primaryAlert.icon : '🎒';
    var titleText = '';
    var detailParts = [];

    if (todayAlerts.length || tomorrowAlerts.length) {
      var titles = [];
      todayAlerts.forEach(function (a) { titles.push(a.icon + ' ' + (a.key === 'cold' ? '本日防寒' : a.key === 'rain' ? '本日雨具' : '本日空調服')); });
      tomorrowAlerts.forEach(function (a) { titles.push(a.icon + ' ' + (a.key === 'cold' ? '明日防寒' : a.key === 'rain' ? '明日雨具(前日周知)' : '明日空調服')); });
      titleText = titles.join(' ／ ');
      if (primaryAlert) detailParts.push(primaryAlert.title);
    } else {
      titleText = '明日の担当作業に必要な装備があります';
    }
    if (myTomorrowTasks.length > 0) {
      detailParts.push('明日の担当予定 ' + myTomorrowTasks.length + '件');
    }

    var checklist = mergeGearChecklist([].concat(todayAlerts || [], tomorrowAlerts || []), myTomorrowTasks);
    var chipLimit = 6;
    var chipsHtml = checklist.slice(0, chipLimit).map(function (it) {
      var cls = it.kinds.cold ? 'is-cold' : (it.kinds.rain ? 'is-rain' : (it.kinds.heat ? 'is-heat' : 'is-work'));
      return '<span class="wga-banner-chip ' + cls + '">' + esc(it.icon) + ' ' + esc(it.name) + '</span>';
    }).join('');
    if (checklist.length > chipLimit) {
      chipsHtml += '<span class="wga-banner-chip">ほか ' + (checklist.length - chipLimit) + '件</span>';
    }

    var stack = ensureBannerStack(stackId);
    if (!stack) return;
    var old = document.getElementById(bannerId);
    if (old) old.remove();

    var wxData = weatherData || ((global.weatherSunshineState && global.weatherSunshineState.data) || null);
    var rainGraphHtml = buildBannerRainGraphHtml(wxData);
    var tempGraphHtml = buildBannerTempGraphHtml(wxData, state.settings);

    var banner = document.createElement('div');
    banner.id = bannerId;
    banner.className = 'wga-banner ' + severityCls;
    banner.setAttribute('role', 'status');
    banner.innerHTML =
      '<div class="wga-banner-row">' +
      '  <div class="wga-banner-icon">' + esc(icon) + '</div>' +
      '  <div class="wga-banner-body">' +
      '    <div class="wga-banner-title">' + esc(titleText) + '</div>' +
      '    <div class="wga-banner-detail">' + esc(detailParts.join(' ／ ')) + '</div>' +
      rainGraphHtml +
      tempGraphHtml +
      (chipsHtml ? ('    <div class="wga-banner-chips">' + chipsHtml + '</div>') : '') +
      '    <div class="wga-banner-actions">' +
      '      <button type="button" class="wga-banner-btn is-primary" data-wga-open-worker>🎒 明日の準備・装備を見る</button>' +
      (isCurrentUserAdmin() ? '      <button type="button" class="wga-banner-btn" data-wga-open-settings>⚙️ 基準設定</button>' : '') +
      '    </div>' +
      '    <label class="wga-banner-hide-today">' +
      '      <input type="checkbox" data-wga-hide-today>' +
      '      <span>今日は今後表示しない</span>' +
      '    </label>' +
      '  </div>' +
      '  <button type="button" class="wga-banner-close" aria-label="閉じる" title="閉じる">×</button>' +
      '</div>';

    banner.querySelector('[data-wga-open-worker]').addEventListener('click', function () {
      openWeatherGearAdvisorModal(tomorrowAlerts.length || myTomorrowTasks.length ? 'tomorrow' : 'today');
    });
    var setBtn = banner.querySelector('[data-wga-open-settings]');
    if (setBtn) setBtn.addEventListener('click', function () { openWeatherAdvisorSettingsModal(); });
    banner.querySelector('.wga-banner-close').addEventListener('click', function () {
      var hideToday = banner.querySelector('[data-wga-hide-today]');
      if (hideToday && hideToday.checked) setDismissed(dismissKey);
      else setSessionHidden(dismissKey);
      removeBanner(bannerId, stackId);
    });
    stack.appendChild(banner);
  }

  function renderScheduleBanner(ops) {
    var stackId = 'wgaScheduleBannerStack';
    var bannerId = 'wgaScheduleBanner';
    var todayYmd = getJstYmd(0);
    var dismissKey = 'schedule:' + todayYmd;

    var hasSummer = Boolean(ops && ops.summerTimeAlert);
    var storageAlerts = (ops && ops.storageAlerts) || [];
    var totalCount = (hasSummer ? 1 : 0) + storageAlerts.length;
    updateBadge('schedWeatherOpsBadge', totalCount);

    if (!state.settings.enabled || totalCount === 0 || isDismissed(dismissKey)) {
      removeBanner(bannerId, stackId);
      return;
    }

    var headline = [];
    if (hasSummer) headline.push('☀️ サマータイム検討（' + ops.summerTimeAlert.peakTemp + '℃予想）');
    storageAlerts.slice(0, 2).forEach(function (a) { headline.push(a.icon + ' ' + a.title.split('（')[0]); });

    var details = [];
    if (hasSummer) details.push('対象: ' + ops.summerTimeAlert.summary);
    if (storageAlerts.length) {
      var tagNames = [];
      storageAlerts.forEach(function (a) {
        (a.affectedTags || []).forEach(function (tn) {
          if (tn && tagNames.indexOf(tn) < 0) tagNames.push(tn);
        });
      });
      var tagSummary = tagNames.length ? ('（対象: ' + formatCropListLabel(tagNames, 4) + '）') : '';
      details.push('野菜保存判断 ' + storageAlerts.length + '件' + tagSummary);
    }

    var stack = ensureBannerStack(stackId);
    if (!stack) return;
    var old = document.getElementById(bannerId);
    if (old) old.remove();

    var banner = document.createElement('div');
    banner.id = bannerId;
    banner.className = 'wga-banner ' + (hasSummer ? 'is-ops-summer' : 'is-ops');
    banner.setAttribute('role', 'status');
    banner.innerHTML =
      '<div class="wga-banner-row">' +
      '  <div class="wga-banner-icon">' + (hasSummer ? '☀️' : '🥬') + '</div>' +
      '  <div class="wga-banner-body">' +
      '    <div class="wga-banner-title">' + esc(headline.join(' ／ ')) + '</div>' +
      '    <div class="wga-banner-detail">' + esc(details.join(' ／ ')) + '</div>' +
      '    <div class="wga-banner-actions">' +
      '      <button type="button" class="wga-banner-btn ' + (hasSummer ? 'is-heat' : 'is-ops') + '" data-wga-open-sched>📋 詳細・保存判断を見る</button>' +
      (hasSummer && typeof global.openWorkAssignPlanner === 'function' ? '      <button type="button" class="wga-banner-btn" data-wga-open-assign>🧑‍🌾 作業割振</button>' : '') +
      (isCurrentUserAdmin() ? '      <button type="button" class="wga-banner-btn" data-wga-open-settings>⚙️ 基準設定</button>' : '') +
      '    </div>' +
      '  </div>' +
      '  <button type="button" class="wga-banner-close" aria-label="閉じる" title="今日は閉じる">×</button>' +
      '</div>';

    banner.querySelector('[data-wga-open-sched]').addEventListener('click', function () {
      openScheduleWeatherAdvisorModal(hasSummer ? 'summertime' : 'storage');
    });
    var assignBtn = banner.querySelector('[data-wga-open-assign]');
    if (assignBtn) assignBtn.addEventListener('click', function () { global.openWorkAssignPlanner(); });
    var setBtn = banner.querySelector('[data-wga-open-settings]');
    if (setBtn) setBtn.addEventListener('click', function () { openWeatherAdvisorSettingsModal(); });
    banner.querySelector('.wga-banner-close').addEventListener('click', function () {
      setDismissed(dismissKey);
      removeBanner(bannerId, stackId);
    });
    stack.appendChild(banner);
  }

  // ========================================================================
  // モーダル ①: ワーカー向け「服装・装備＆明日の作業準備」
  // ========================================================================
  function ensureModal(id) {
    var el = document.getElementById(id);
    if (el) return el;
    el = document.createElement('div');
    el.id = id;
    el.className = 'wga-modal-backdrop';
    el.style.display = 'none';
    el.addEventListener('click', function (ev) {
      if (ev.target === el) el.style.display = 'none';
    });
    document.body.appendChild(el);
    return el;
  }

  function renderWorkerModalContent() {
    var root = ensureModal('wgaWorkerModal');
    var tab = state.activeWorkerTab === 'today' ? 'today' : 'tomorrow';
    var offset = tab === 'today' ? 0 : 1;
    var targetYmd = getJstYmd(offset);
    var wxData = (global.weatherSunshineState && global.weatherSunshineState.data) || null;
    var days = extractDaysForecast(wxData, getJstYmd(0), state.settings);
    var day = days[offset] || null;
    var alerts = day ? evaluateWorkerDayAlerts(day, offset, state.settings) : [];
    var wmList = getWorkMasterList();

    var rawTasks = state.prepData
      ? (tab === 'today' ? (state.prepData.todayTasks || []) : (state.prepData.tomorrowTasks || []))
      : [];
    var resolvedTasks = resolveTasksGear(rawTasks, wmList);
    var myTasks = resolvedTasks.filter(function (t) { return t.isMine; });
    var otherTasks = resolvedTasks.filter(function (t) { return !t.isMine; });
    var checklist = mergeGearChecklist(alerts, myTasks);
    var checkedMap = loadChecklistMap(targetYmd);
    var isAdmin = isCurrentUserAdmin();

    var weatherHtml = day
      ? (
        '<div class="wga-card">' +
        '  <div class="wga-card-title"><span>' + (tab === 'tomorrow' ? '📅 明日の天気予報' : '☀️ 今日の天気予報') + '（' + esc(day.dateLabel) + '）</span></div>' +
        '  <div class="wga-weather-summary">' +
        '    <div class="wga-weather-emoji">' + esc(day.emoji) + '</div>' +
        '    <div class="wga-weather-stats">' +
        (day.tMax !== null ? '<span class="wga-stat-pill is-hot">最高 ' + esc(day.tMax) + '℃</span>' : '') +
        (day.tMin !== null ? '<span class="wga-stat-pill is-cold">最低 ' + esc(day.tMin) + '℃</span>' : '') +
        '<span class="wga-stat-pill is-rain">降水 ' + esc(day.rainMm) + 'mm' + (day.probMax !== null ? (' / ' + esc(day.probMax) + '%') : '') + '</span>' +
        (day.windMax !== null ? '<span class="wga-stat-pill">風 ' + esc(day.windMax) + 'm/s</span>' : '') +
        (day.humidityAvg !== null ? '<span class="wga-stat-pill">湿度 ' + esc(day.humidityAvg) + '%</span>' : '') +
        '    </div>' +
        '  </div>' +
        '</div>'
      )
      : '<div class="wga-card"><div style="font-size:12px;color:#64748b;">天気データを読み込み中です。地図表示後に自動取得されます。</div></div>';

    var alertsHtml = alerts.length
      ? alerts.map(function (a) {
        return (
          '<div class="wga-alert-box is-' + esc(a.severity) + '">' +
          '  <div class="wga-alert-title">' + esc(a.icon) + ' ' + esc(a.title) + '</div>' +
          '  <div class="wga-alert-msg">' + esc(a.message) + '</div>' +
          '</div>'
        );
      }).join('')
      : '<div class="wga-alert-box is-ok"><div class="wga-alert-title">✅ 特別な天候警戒アラートはありません</div><div class="wga-alert-msg">通常の作業着で問題ありません。作業予定の装備を確認してください。</div></div>';

    var renderTaskCard = function (t, idx) {
      var timeStr = t.startTime ? (t.startTime + (t.endTime ? '〜' + t.endTime : '')) : '';
      var srcBadge = t.source === 'assign' ? '作業割振' : (t.source === 'daily' ? '時間予定' : '作業予定');
      var gearChips = (t.requiredGear || []).map(function (g) {
        return '<span class="wga-master-gear-badge">' + esc(gearIcon(g)) + ' ' + esc(g) + '</span>';
      }).join('');
      var editBtn = isAdmin
        ? '<button type="button" class="wga-btn is-sm" data-wga-edit-work="' + esc(t.workName) + '">✏️ 装備編集</button>'
        : '';
      return (
        '<div class="wga-task-card ' + (t.isMine ? '' : 'is-other') + '">' +
        '  <div class="wga-task-head">' +
        '    <div class="wga-task-name">' + (t.isMine ? '🚜 ' : '👥 ') + esc(t.workName) + (t.cropName ? (' <span style="font-weight:600;color:#475569;">(' + esc(t.cropName) + ')</span>') : '') + '</div>' +
        '    <div style="display:flex;gap:4px;align-items:center;">' +
        '      <span class="wga-reason-tag">' + esc(srcBadge) + '</span>' +
        editBtn +
        '    </div>' +
        '  </div>' +
        '  <div class="wga-task-meta">' +
        (timeStr ? '<span>⏰ ' + esc(timeStr) + '</span>' : '') +
        (t.fieldName ? '<span>📍 ' + esc(t.fieldName) + '</span>' : '') +
        (t.dept ? '<span>🏢 ' + esc(t.dept) + '</span>' : '') +
        '  </div>' +
        (gearChips ? ('  <div class="wga-master-gear-badges" style="margin-top:6px;">' + gearChips + '</div>') : '<div style="font-size:11px;color:#94a3b8;margin-top:4px;">作業マスタに必要装備は未設定です</div>') +
        (t.gearNote ? ('  <div style="font-size:11px;color:#2e7d32;margin-top:4px;">💡 ' + esc(t.gearNote) + '</div>') : '') +
        '</div>'
      );
    };

    var tasksSectionHtml = '';
    if (state.prepLoading && !state.prepData) {
      tasksSectionHtml = '<div style="font-size:12px;color:#64748b;padding:8px 0;">作業予定を読み込んでいます...</div>';
    } else if (myTasks.length === 0 && otherTasks.length === 0) {
      tasksSectionHtml = '<div style="font-size:12px;color:#64748b;padding:8px 0;">' + (tab === 'tomorrow' ? '明日' : '今日') + 'の登録済み作業予定はありません。</div>';
    } else {
      if (myTasks.length) {
        tasksSectionHtml += '<div style="font-size:12px;font-weight:800;color:#1b5e20;margin-bottom:6px;">あなたの担当予定（' + myTasks.length + '件）</div>';
        tasksSectionHtml += myTasks.map(renderTaskCard).join('');
      }
      if (otherTasks.length) {
        tasksSectionHtml += '<details style="margin-top:8px;"><summary style="cursor:pointer;font-size:12px;font-weight:700;color:#475569;margin-bottom:6px;">部署・全体の予定を参照（' + otherTasks.length + '件）</summary>' + otherTasks.map(renderTaskCard).join('') + '</details>';
      }
    }

    var checklistHtml = checklist.length
      ? ('<div class="wga-checklist">' + checklist.map(function (it) {
        var checked = Boolean(checkedMap[it.name]);
        var reasons = it.reasons.map(function (r) {
          return '<span class="wga-reason-tag is-' + esc(r.kind) + '">' + esc(r.text) + '</span>';
        }).join('');
        return (
          '<label class="wga-check-row ' + (checked ? 'is-checked' : '') + '">' +
          '  <input type="checkbox" data-wga-check="' + esc(it.name) + '"' + (checked ? ' checked' : '') + ' style="margin-top:2px;">' +
          '  <div style="flex:1;min-width:0;">' +
          '    <div class="wga-check-label">' + esc(it.icon) + ' ' + esc(it.name) + '</div>' +
          '    <div class="wga-check-reasons">' + reasons + '</div>' +
          '  </div>' +
          '</label>'
        );
      }).join('') + '</div>')
      : '<div style="font-size:12px;color:#64748b;">現在、追加で必要な持ち物・装備はありません。</div>';

    root.innerHTML =
      '<div class="wga-modal-dialog">' +
      '  <div class="wga-modal-header">' +
      '    <div>' +
      '      <h3 class="wga-modal-title">🧥 服装・装備 &amp; 作業準備</h3>' +
      '      <div class="wga-modal-subtitle">天気予報＋作業マスタに紐づく必要装備から自動判定します</div>' +
      '    </div>' +
      '    <button type="button" class="wga-modal-close" data-wga-close>閉じる ×</button>' +
      '  </div>' +
      '  <div class="wga-modal-tabs">' +
      '    <button type="button" class="wga-modal-tab ' + (tab === 'tomorrow' ? 'is-active' : '') + '" data-wga-tab="tomorrow">📅 明日（事前準備）</button>' +
      '    <button type="button" class="wga-modal-tab ' + (tab === 'today' ? 'is-active' : '') + '" data-wga-tab="today">☀️ 今日（当日）</button>' +
      '  </div>' +
      '  <div class="wga-modal-body">' +
      weatherHtml +
      '    <div class="wga-card"><div class="wga-card-title">⚠️ 天候による服装・装備通知</div>' + alertsHtml + '</div>' +
      '    <div class="wga-card"><div class="wga-card-title">🎒 必要な持ち物・服装チェックリスト（天候＋担当作業）</div>' + checklistHtml + '</div>' +
      '    <div class="wga-card"><div class="wga-card-title">🚜 ' + (tab === 'tomorrow' ? '明日' : '今日') + 'の作業予定と必要装備</div>' + tasksSectionHtml + '</div>' +
      '  </div>' +
      '  <div class="wga-modal-footer">' +
      '    <div style="display:flex;gap:6px;flex-wrap:wrap;">' +
      '      <button type="button" class="wga-btn" data-wga-refresh>🔄 最新に更新</button>' +
      (isAdmin ? '      <button type="button" class="wga-btn is-blue" data-wga-settings>⚙️ 通知基準を設定</button>' : '') +
      '    </div>' +
      '    <button type="button" class="wga-btn is-primary" data-wga-close>閉じる</button>' +
      '  </div>' +
      '</div>';

    root.querySelectorAll('[data-wga-close]').forEach(function (b) {
      b.addEventListener('click', function () { root.style.display = 'none'; });
    });
    root.querySelectorAll('[data-wga-tab]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.activeWorkerTab = b.getAttribute('data-wga-tab');
        renderWorkerModalContent();
      });
    });
    root.querySelectorAll('[data-wga-check]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var name = cb.getAttribute('data-wga-check');
        var cur = loadChecklistMap(targetYmd);
        if (cb.checked) cur[name] = true;
        else delete cur[name];
        saveChecklistMap(targetYmd, cur);
        var row = cb.closest('.wga-check-row');
        if (row) row.classList.toggle('is-checked', cb.checked);
      });
    });
    root.querySelectorAll('[data-wga-edit-work]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var wName = btn.getAttribute('data-wga-edit-work');
        if (typeof global.openWorkNameEditorModal === 'function') {
          global.openWorkNameEditorModal('edit', wName);
        } else if (typeof global.openEditWorkMaster === 'function') {
          var hit = findMatchingWorkMaster(wName, getWorkMasterList());
          if (hit) global.openEditWorkMaster(encodeURIComponent(JSON.stringify(hit)));
        }
      });
    });
    var refBtn = root.querySelector('[data-wga-refresh]');
    if (refBtn) {
      refBtn.addEventListener('click', async function () {
        refBtn.disabled = true;
        refBtn.textContent = '更新中...';
        await Promise.all([ensureWeatherDataLoaded(), fetchPrepData(true)]);
        renderWorkerModalContent();
        refreshWorker();
      });
    }
    var setBtn = root.querySelector('[data-wga-settings]');
    if (setBtn) setBtn.addEventListener('click', function () { openWeatherAdvisorSettingsModal(); });
  }

  async function openWeatherGearAdvisorModal(initialTab) {
    if (initialTab === 'today' || initialTab === 'tomorrow') state.activeWorkerTab = initialTab;
    var root = ensureModal('wgaWorkerModal');
    root.style.display = 'flex';
    renderWorkerModalContent();
    await Promise.all([ensureWeatherDataLoaded(), fetchPrepData(false)]);
    renderWorkerModalContent();
  }

  // ========================================================================
  // モーダル ②: スケジュール向け「気象・運用＆野菜保存アドバイス」
  // ========================================================================
  function renderScheduleModalContent() {
    var root = ensureModal('wgaScheduleModal');
    var tab = state.activeScheduleTab || 'storage';
    var wxData = (global.weatherSunshineState && global.weatherSunshineState.data) || null;
    var days7 = extractDaysForecast(wxData, getJstYmd(0), state.settings);
    var activeCropDetails = collectActiveCropDetailsFromPage();
    var opsActive = evaluateScheduleOpsAlerts(days7, activeCropDetails, state.settings, { filterToActive: true });
    var isAllMode = state.scheduleCropFilterMode === 'all';
    var ops = isAllMode
      ? evaluateScheduleOpsAlerts(days7, activeCropDetails, state.settings, { filterToActive: false })
      : opsActive;
    var isAdmin = isCurrentUserAdmin();

    var bodyHtml = '';
    if (!days7.length) {
      bodyHtml = '<div class="wga-card"><div style="font-size:13px;color:#64748b;">天気予報データを取得できていません。地図を動かして天気を取得後、再読み込みしてください。</div></div>';
    } else if (tab === 'storage') {
      var nearSummary = days7.slice(0, 3).map(function (d) {
        return '<div class="wga-timeline-day ' + (d.dayOffset === 0 ? 'is-today' : '') + '">' +
          '<div style="font-size:11px;font-weight:800;">' + esc(d.offsetLabel) + '</div>' +
          '<div style="font-size:10px;color:#64748b;">' + esc(d.dateLabel) + '</div>' +
          '<div style="font-size:20px;margin:2px 0;">' + esc(d.emoji) + '</div>' +
          '<div style="font-size:11px;font-weight:700;"><span style="color:#c62828;">' + (d.tMax !== null ? d.tMax : '-') + '</span> / <span style="color:#1565c0;">' + (d.tMin !== null ? d.tMin : '-') + '℃</span></div>' +
          '<div style="font-size:10px;color:#0277bd;">雨' + esc(d.rainMm) + 'mm' + (d.humidityAvg !== null ? (' / 湿' + d.humidityAvg + '%') : '') + '</div>' +
          '</div>';
      }).join('');

      var activeChipsHtml = '';
      if (opsActive.activeCropDetails.length > 0) {
        activeChipsHtml = '<div class="wga-active-crops-wrap">' + opsActive.activeCropDetails.map(function (d) {
          var srcTxt = (d.sourceLabels && d.sourceLabels.length) ? d.sourceLabels.join('・') : '';
          return '<span class="wga-active-crop-chip' + (d.isHarvesting ? ' is-harvest' : '') + '">' +
            (d.isHarvesting ? '🧺 ' : '🌱 ') + esc(d.name) +
            (srcTxt ? '<span class="wga-active-crop-src">' + esc(srcTxt) + '</span>' : '') +
            '</span>';
        }).join('') + '</div>';
      } else if (state.scheduleContextLoading && !state.scheduleContextLoaded) {
        activeChipsHtml = '<div style="font-size:12px;color:#64748b;">作業記録・作業予定・栽培計画から取扱中の作物を取得中です...</div>';
      } else {
        activeChipsHtml = '<div style="font-size:12px;color:#64748b;">直近の作業記録・作業予定・栽培計画・出荷待ちロットに該当する作物が見つかりませんでした。</div>';
      }

      var filterBarHtml =
        '<div class="wga-card">' +
        '  <div class="wga-card-title"><span>🌱 今取り扱っている作物（' + opsActive.activeCropDetails.length + '品目）</span>' +
        (state.scheduleContextLoading ? '<span style="font-size:11px;color:#64748b;font-weight:600;">同期中...</span>' : '') +
        '  </div>' +
        activeChipsHtml +
        '  <div class="wga-filter-bar">' +
        '    <div class="wga-filter-toggle">' +
        '      <button type="button" class="wga-filter-btn' + (!isAllMode ? ' is-active' : '') + '" data-wga-crop-mode="active">🌱 取扱中のみ (' + opsActive.activeCropCount + '品目)</button>' +
        '      <button type="button" class="wga-filter-btn' + (isAllMode ? ' is-active' : '') + '" data-wga-crop-mode="all">📚 全品目を表示 (' + ops.allCropRows.length + '品目)</button>' +
        '    </div>' +
        '  </div>' +
        '</div>';

      var stAlertsHtml = '';
      if (ops.storageAlerts.length > 0) {
        stAlertsHtml = ops.storageAlerts.map(function (a) {
          var tagsHtml = (a.affectedTags && a.affectedTags.length)
            ? ('<div class="wga-alert-crops">' + a.affectedTags.map(function (tn) {
              return '<span class="wga-reason-tag is-' + esc(a.severity) + '">' + esc(tn) + '</span>';
            }).join('') + '</div>')
            : '';
          return '<div class="wga-alert-box is-' + esc(a.severity) + '">' +
            '<div class="wga-alert-title">' + esc(a.icon) + ' ' + esc(a.title) + '</div>' +
            '<div class="wga-alert-msg">' + esc(a.message) + '</div>' +
            tagsHtml +
            '</div>';
        }).join('');
      } else if (!isAllMode && opsActive.activeCropCount === 0) {
        stAlertsHtml =
          '<div class="wga-alert-box is-ok">' +
          '  <div class="wga-alert-title">ℹ️ 現在取り扱っている作物が検出されませんでした</div>' +
          '  <div class="wga-alert-msg">作業記録・作業予定・栽培計画・栽培歴・播種記録・出荷待ちロットに該当データがありません。一般的な保存基準を確認したい場合は「📚 全品目を表示」に切り替えてください。</div>' +
          '  <div style="margin-top:8px;"><button type="button" class="wga-btn is-sm" data-wga-crop-mode="all">📚 全品目を表示する</button></div>' +
          '</div>';
      } else if (!isAllMode) {
        stAlertsHtml = '<div class="wga-alert-box is-ok"><div class="wga-alert-title">✅ 現在取り扱っている作物（' + opsActive.activeCropCount + '品目）に対する極端な保存リスクは検出されていません</div><div class="wga-alert-msg">各品目の標準的な保存適温・適湿に従って保管してください。</div></div>';
      } else {
        stAlertsHtml = '<div class="wga-alert-box is-ok"><div class="wga-alert-title">✅ 極端な保存リスクは検出されていません</div><div class="wga-alert-msg">各野菜の標準的な保存適温・適湿に従って保管してください。</div></div>';
      }

      var q = String(state.cropSearch || '').trim().toLowerCase();
      var rows = ops.cropRows.filter(function (r) {
        if (!q) return true;
        var matchedText = (r.matchedCrops || []).join(' ');
        var srcText = (r.sourceLabels || []).join(' ');
        return (r.entry.name + ' ' + r.entry.group + ' ' + (r.entry.aliases || []).join(' ') + ' ' + r.sourceCrop + ' ' + matchedText + ' ' + srcText).toLowerCase().indexOf(q) >= 0;
      });
      var tableTitle = isAllMode
        ? ('全品目の保存適温・適湿（取扱中 ' + opsActive.activeCropCount + '品目を先頭表示）')
        : ('取扱中の品目別 保存適温・適湿（' + opsActive.activeCropCount + '品目）');
      var tableRowsHtml = rows.length > 0
        ? rows.map(function (r) {
          var dispName = r.isActive ? getActiveRowDisplayName(r) : r.entry.name;
          var showBaseName = r.isActive && !r.isCustomFallback && dispName !== r.entry.name;
          var flagHtml = (r.flags || []).map(function (f) {
            return '<span class="wga-reason-tag is-' + esc(f.kind) + '" style="margin-right:3px;">' + esc(f.label) + '</span>';
          }).join('');
          var srcBadges = '';
          if (r.isActive) {
            srcBadges += ' <span class="wga-reason-tag is-work">' + (r.isHarvesting ? '収穫・出荷' : '取扱中') + '</span>';
            if (r.sourceLabels && r.sourceLabels.length) {
              srcBadges += '<div style="font-size:10px;color:#2e7d32;margin-top:2px;">' + esc(r.sourceLabels.join('・')) + '</div>';
            }
          }
          return '<tr class="' + (r.isActive ? 'is-active-crop' : '') + '">' +
            '<td><strong>' + esc(dispName) + '</strong>' + srcBadges +
            (showBaseName ? ('<div style="font-size:10px;color:#475569;">保存基準: ' + esc(r.entry.name) + '</div>') : '') +
            '<div style="font-size:10px;color:#64748b;">' + esc(r.entry.group) + '</div></td>' +
            '<td><div>' + esc(r.entry.optTemp) + '</div><div style="font-size:10px;color:#64748b;">湿度 ' + esc(r.entry.optHum) + '</div></td>' +
            '<td>' + (flagHtml ? ('<div style="margin-bottom:3px;">' + flagHtml + '</div>') : '') + '<div style="font-size:11px;color:#334155;">' + esc(r.entry.note) + '</div></td>' +
            '</tr>';
        }).join('')
        : '<tr><td colspan="3" style="text-align:center;color:#64748b;padding:16px 8px;">' + (q ? '検索条件に一致する品目がありません。' : '取扱中の作物がありません。「📚 全品目を表示」で全保存基準を確認できます。') + '</td></tr>';

      bodyHtml =
        filterBarHtml +
        '<div class="wga-card"><div class="wga-card-title"><span>🌤️ 今日〜3日先の保存判断用 気象条件</span></div><div class="wga-timeline-grid">' + nearSummary + '</div></div>' +
        '<div class="wga-card"><div class="wga-card-title"><span>🥬 現在の野菜保存判断アドバイス</span></div>' + stAlertsHtml + '</div>' +
        '<div class="wga-card">' +
        '  <div class="wga-card-title"><span>' + esc(tableTitle) + '</span></div>' +
        '  <input type="text" id="wgaCropSearchInput" class="wga-gear-input" value="' + esc(state.cropSearch) + '" placeholder="🔍 野菜名・分類・根拠で絞り込み..." style="margin-bottom:8px;">' +
        '  <div class="wga-storage-table-wrap"><table class="wga-storage-table"><thead><tr><th>品目</th><th>保存適温・適湿</th><th>今回の天気での判断・注意</th></tr></thead><tbody>' + tableRowsHtml + '</tbody></table></div>' +
        '</div>';
    } else if (tab === 'summertime') {
      var stTimeline = days7.map(function (d) {
        var isS = d.tMax !== null && d.tMax >= state.settings.summerTimeTempMinC;
        return '<div class="wga-timeline-day ' + (isS ? 'is-summer' : '') + ' ' + (d.dayOffset === 0 ? 'is-today' : '') + '">' +
          '<div style="font-size:11px;font-weight:800;">' + esc(d.offsetLabel) + '</div>' +
          '<div style="font-size:10px;color:#64748b;">' + esc(d.dateLabel) + '</div>' +
          '<div style="font-size:20px;margin:2px 0;">' + esc(d.emoji) + '</div>' +
          '<div style="font-size:13px;font-weight:800;color:' + (isS ? '#c62828' : '#334155') + ';">' + (d.tMax !== null ? d.tMax + '℃' : '-') + '</div>' +
          (isS ? '<div style="font-size:10px;font-weight:800;color:#e65100;">検討対象</div>' : '<div style="font-size:10px;color:#94a3b8;">通常</div>') +
          '</div>';
      }).join('');

      var stStatusHtml = opsActive.summerTimeAlert
        ? (
          '<div class="wga-alert-box is-heat">' +
          '  <div class="wga-alert-title">' + esc(opsActive.summerTimeAlert.icon) + ' ' + esc(opsActive.summerTimeAlert.title) + '</div>' +
          '  <div class="wga-alert-msg">対象日: <strong>' + esc(opsActive.summerTimeAlert.summary) + '</strong></div>' +
          '  <ul style="margin:6px 0 0 18px;padding:0;font-size:12px;color:#334155;line-height:1.55;">' +
          opsActive.summerTimeAlert.recommendations.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') +
          '  </ul>' +
          '  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">' +
          (typeof global.openWorkAssignPlanner === 'function' ? '<button type="button" class="wga-btn is-orange" data-wga-go-assign>🧑‍🌾 作業割振を開く</button>' : '') +
          (typeof global.openAttendanceCalendar === 'function' ? '<button type="button" class="wga-btn" data-wga-go-att>🗓️ 出勤暦を開く</button>' : '') +
          '  </div>' +
          '</div>'
        )
        : '<div class="wga-alert-box is-ok"><div class="wga-alert-title">✅ 直近' + esc(state.settings.summerTimeLookaheadDays) + '日以内にサマータイム基準（最高 ' + esc(state.settings.summerTimeTempMinC) + '℃以上）の日はありません</div><div class="wga-alert-msg">通常勤務時間帯での運用で問題ありません。</div></div>';

      bodyHtml =
        '<div class="wga-card"><div class="wga-card-title"><span>☀️ サマータイム検討判定（基準: 最高気温 ' + esc(state.settings.summerTimeTempMinC) + '℃以上）</span></div>' + stStatusHtml + '</div>' +
        '<div class="wga-card"><div class="wga-card-title"><span>向こう7日間の最高気温タイムライン</span></div><div class="wga-timeline-grid">' + stTimeline + '</div></div>';
    } else {
      var t0Alerts = days7[0] ? evaluateWorkerDayAlerts(days7[0], 0, state.settings) : [];
      var t1Alerts = days7[1] ? evaluateWorkerDayAlerts(days7[1], 1, state.settings) : [];
      var renderPreviewList = function (label, arr) {
        if (!arr.length) return '<div style="font-size:12px;color:#64748b;margin-bottom:10px;">' + esc(label) + ': 通知なし</div>';
        return '<div style="font-size:12px;font-weight:800;margin-bottom:4px;">' + esc(label) + '</div>' +
          arr.map(function (a) {
            return '<div class="wga-alert-box is-' + esc(a.severity) + '"><div class="wga-alert-title">' + esc(a.icon) + ' ' + esc(a.title) + '</div><div class="wga-alert-msg">' + esc(a.message) + '</div></div>';
          }).join('');
      };
      bodyHtml = '<div class="wga-card"><div class="wga-card-title"><span>👷 ワーカー画面（worker.html）へ周知中の内容</span></div>' +
        renderPreviewList('今日（当日周知）', t0Alerts) +
        '<div style="height:10px;"></div>' +
        renderPreviewList('明日（前日周知）', t1Alerts) +
        '</div>';
    }

    root.innerHTML =
      '<div class="wga-modal-dialog">' +
      '  <div class="wga-modal-header">' +
      '    <div>' +
      '      <h3 class="wga-modal-title">🌡️ スケジュール運用通知（野菜保存・サマータイム）</h3>' +
      '      <div class="wga-modal-subtitle">作業記録・作業予定・栽培計画から今取り扱っている作物に絞り込んで表示します</div>' +
      '    </div>' +
      '    <button type="button" class="wga-modal-close" data-wga-close>閉じる ×</button>' +
      '  </div>' +
      '  <div class="wga-modal-tabs">' +
      '    <button type="button" class="wga-modal-tab ' + (tab === 'storage' ? 'is-active' : '') + '" data-wga-stab="storage">🥬 野菜の保存判断 (' + opsActive.storageAlerts.length + ')</button>' +
      '    <button type="button" class="wga-modal-tab ' + (tab === 'summertime' ? 'is-active' : '') + '" data-wga-stab="summertime">☀️ サマータイム検討' + (opsActive.summerTimeAlert ? ' ⚠️' : '') + '</button>' +
      '    <button type="button" class="wga-modal-tab ' + (tab === 'worker' ? 'is-active' : '') + '" data-wga-stab="worker">👷 ワーカー装備周知</button>' +
      '  </div>' +
      '  <div class="wga-modal-body">' + bodyHtml + '</div>' +
      '  <div class="wga-modal-footer">' +
      '    <div style="display:flex;gap:6px;flex-wrap:wrap;">' +
      '      <button type="button" class="wga-btn" data-wga-refresh>🔄 最新に更新</button>' +
      (isAdmin ? '      <button type="button" class="wga-btn is-blue" data-wga-settings>⚙️ 通知基準を設定</button>' : '') +
      '    </div>' +
      '    <button type="button" class="wga-btn is-primary" data-wga-close>閉じる</button>' +
      '  </div>' +
      '</div>';

    root.querySelectorAll('[data-wga-close]').forEach(function (b) {
      b.addEventListener('click', function () { root.style.display = 'none'; });
    });
    root.querySelectorAll('[data-wga-stab]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.activeScheduleTab = b.getAttribute('data-wga-stab');
        renderScheduleModalContent();
      });
    });
    root.querySelectorAll('[data-wga-crop-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        var mode = b.getAttribute('data-wga-crop-mode');
        state.scheduleCropFilterMode = mode === 'all' ? 'all' : 'active';
        renderScheduleModalContent();
      });
    });
    var searchInput = root.querySelector('#wgaCropSearchInput');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.cropSearch = searchInput.value;
        var pos = searchInput.selectionStart;
        renderScheduleModalContent();
        var nextInput = root.querySelector('#wgaCropSearchInput');
        if (nextInput) {
          nextInput.focus();
          try { nextInput.setSelectionRange(pos, pos); } catch (e) {}
        }
      });
    }
    var goAssign = root.querySelector('[data-wga-go-assign]');
    if (goAssign) goAssign.addEventListener('click', function () { root.style.display = 'none'; global.openWorkAssignPlanner(); });
    var goAtt = root.querySelector('[data-wga-go-att]');
    if (goAtt) goAtt.addEventListener('click', function () { root.style.display = 'none'; global.openAttendanceCalendar(); });
    var refBtn = root.querySelector('[data-wga-refresh]');
    if (refBtn) {
      refBtn.addEventListener('click', async function () {
        refBtn.disabled = true;
        refBtn.textContent = '更新中...';
        await Promise.all([ensureWeatherDataLoaded(), fetchScheduleOpsContext(true)]);
        renderScheduleModalContent();
        refreshSchedule();
      });
    }
    var setBtn = root.querySelector('[data-wga-settings]');
    if (setBtn) setBtn.addEventListener('click', function () { openWeatherAdvisorSettingsModal(); });
  }

  async function openScheduleWeatherAdvisorModal(initialTab) {
    if (initialTab === 'storage' || initialTab === 'summertime' || initialTab === 'worker') {
      state.activeScheduleTab = initialTab;
    }
    var root = ensureModal('wgaScheduleModal');
    root.style.display = 'flex';
    renderScheduleModalContent();
    await Promise.all([ensureWeatherDataLoaded(), fetchScheduleOpsContext(false)]);
    renderScheduleModalContent();
  }

  // ========================================================================
  // モーダル ③: 通知基準設定（組織単位）
  // ========================================================================
  function openWeatherAdvisorSettingsModal() {
    var root = ensureModal('wgaSettingsModal');
    var s = state.settings;
    var isAdmin = isCurrentUserAdmin();
    var dis = isAdmin ? '' : ' disabled';

    root.innerHTML =
      '<div class="wga-modal-dialog is-narrow">' +
      '  <div class="wga-modal-header">' +
      '    <div>' +
      '      <h3 class="wga-modal-title">⚙️ 気象・服装・運用通知の基準設定</h3>' +
      '      <div class="wga-modal-subtitle">' + (isAdmin ? '保存すると組織全員の作業画面・スケジュール画面に反映されます' : '閲覧専用（管理者のみ変更できます）') + '</div>' +
      '    </div>' +
      '    <button type="button" class="wga-modal-close" data-wga-close>閉じる ×</button>' +
      '  </div>' +
      '  <div class="wga-modal-body">' +
      '    <div class="wga-card">' +
      '      <label class="wga-switch-row"><input type="checkbox" id="wga_set_enabled"' + (s.enabled ? ' checked' : '') + dis + '> 天候連動通知を有効にする</label>' +
      '    </div>' +
      '    <div class="wga-card">' +
      '      <label class="wga-switch-row"><input type="checkbox" id="wga_set_cold_on"' + (s.coldAlertEnabled ? ' checked' : '') + dis + '> 🥶 防寒通知（ワーカー向け）</label>' +
      '      <div class="wga-setting-grid">' +
      '        <label class="wga-setting-field">最低気温が以下で通知（℃）<input type="number" step="0.5" id="wga_set_cold_temp" value="' + esc(s.coldTempMaxC) + '"' + dis + '></label>' +
      '        <label class="wga-setting-field">必要装備（カンマ区切り）<input type="text" id="wga_set_cold_gear" value="' + esc(s.coldGearItems.join(', ')) + '"' + dis + '></label>' +
      '      </div>' +
      '    </div>' +
      '    <div class="wga-card">' +
      '      <label class="wga-switch-row"><input type="checkbox" id="wga_set_rain_on"' + (s.rainAlertEnabled ? ' checked' : '') + dis + '> ☔ 雨具周知（前日・当日 / ワーカー向け）</label>' +
      '      <div class="wga-setting-grid">' +
      '        <label class="wga-setting-field">降水量しきい値（mm以上）<input type="number" step="0.5" min="0" id="wga_set_rain_mm" value="' + esc(s.rainMinMm) + '"' + dis + '></label>' +
      '        <label class="wga-setting-field">降水確率しきい値（%以上）<input type="number" step="5" min="0" max="100" id="wga_set_rain_prob" value="' + esc(s.rainMinProbPct) + '"' + dis + '></label>' +
      '        <label class="wga-setting-field">必要装備（カンマ区切り）<input type="text" id="wga_set_rain_gear" value="' + esc(s.rainGearItems.join(', ')) + '"' + dis + '></label>' +
      '      </div>' +
      '    </div>' +
      '    <div class="wga-card">' +
      '      <label class="wga-switch-row"><input type="checkbox" id="wga_set_cool_on"' + (s.coolingVestEnabled ? ' checked' : '') + dis + '> 🌀 空調服通知（ワーカー向け）</label>' +
      '      <div class="wga-setting-grid">' +
      '        <label class="wga-setting-field">最高気温が以上で通知（℃）<input type="number" step="0.5" id="wga_set_cool_temp" value="' + esc(s.coolingVestTempMinC) + '"' + dis + '></label>' +
      '        <label class="wga-setting-field">必要装備（カンマ区切り）<input type="text" id="wga_set_cool_gear" value="' + esc(s.coolingVestGearItems.join(', ')) + '"' + dis + '></label>' +
      '      </div>' +
      '    </div>' +
      '    <div class="wga-card">' +
      '      <label class="wga-switch-row"><input type="checkbox" id="wga_set_summer_on"' + (s.summerTimeEnabled ? ' checked' : '') + dis + '> ☀️ サマータイム検討通知（スケジュール向け）</label>' +
      '      <div class="wga-setting-grid">' +
      '        <label class="wga-setting-field">最高気温が以上で通知（℃）<input type="number" step="0.5" id="wga_set_summer_temp" value="' + esc(s.summerTimeTempMinC) + '"' + dis + '></label>' +
      '        <label class="wga-setting-field">先読み日数（1〜7日）<input type="number" step="1" min="1" max="7" id="wga_set_summer_days" value="' + esc(s.summerTimeLookaheadDays) + '"' + dis + '></label>' +
      '      </div>' +
      '    </div>' +
      '    <div class="wga-card">' +
      '      <label class="wga-switch-row"><input type="checkbox" id="wga_set_stor_on"' + (s.storageAlertEnabled ? ' checked' : '') + dis + '> 🥬 野菜保存判断通知（スケジュール向け）</label>' +
      '      <div class="wga-setting-grid">' +
      '        <label class="wga-setting-field">凍結・霜害（最低℃以下）<input type="number" step="0.5" id="wga_set_stor_frost" value="' + esc(s.storageFrostTempC) + '"' + dis + '></label>' +
      '        <label class="wga-setting-field">低温障害（最低℃以下）<input type="number" step="0.5" id="wga_set_stor_chill" value="' + esc(s.storageChillTempC) + '"' + dis + '></label>' +
      '        <label class="wga-setting-field">高温・即予冷（最高℃以上）<input type="number" step="0.5" id="wga_set_stor_heat" value="' + esc(s.storageHeatTempC) + '"' + dis + '></label>' +
      '        <label class="wga-setting-field">多湿・腐敗（平均湿度%以上）<input type="number" step="5" min="30" max="100" id="wga_set_stor_hhum" value="' + esc(s.storageHighHumidityPct) + '"' + dis + '></label>' +
      '        <label class="wga-setting-field">乾燥・萎れ（最低湿度%以下）<input type="number" step="5" min="10" max="80" id="wga_set_stor_lhum" value="' + esc(s.storageDryHumidityPct) + '"' + dis + '></label>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '  <div class="wga-modal-footer">' +
      '    <button type="button" class="wga-btn" data-wga-reset' + dis + '>↩️ 初期値に戻す</button>' +
      '    <div style="display:flex;gap:8px;">' +
      '      <button type="button" class="wga-btn" data-wga-close>閉じる</button>' +
      (isAdmin ? '      <button type="button" class="wga-btn is-primary" id="wgaSaveSettingsBtn">✔ 保存する</button>' : '') +
      '    </div>' +
      '  </div>' +
      '</div>';

    root.style.display = 'flex';
    root.querySelectorAll('[data-wga-close]').forEach(function (b) {
      b.addEventListener('click', function () { root.style.display = 'none'; });
    });
    var resetBtn = root.querySelector('[data-wga-reset]');
    if (resetBtn && isAdmin) {
      resetBtn.addEventListener('click', function () {
        state.settings = cloneObj(DEFAULT_SETTINGS);
        openWeatherAdvisorSettingsModal();
      });
    }
    var saveBtn = root.querySelector('#wgaSaveSettingsBtn');
    if (saveBtn && isAdmin) {
      saveBtn.addEventListener('click', async function () {
        var next = normalizeSettings({
          enabled: document.getElementById('wga_set_enabled').checked,
          coldAlertEnabled: document.getElementById('wga_set_cold_on').checked,
          coldTempMaxC: document.getElementById('wga_set_cold_temp').value,
          coldGearItems: document.getElementById('wga_set_cold_gear').value,
          rainAlertEnabled: document.getElementById('wga_set_rain_on').checked,
          rainMinMm: document.getElementById('wga_set_rain_mm').value,
          rainMinProbPct: document.getElementById('wga_set_rain_prob').value,
          rainGearItems: document.getElementById('wga_set_rain_gear').value,
          coolingVestEnabled: document.getElementById('wga_set_cool_on').checked,
          coolingVestTempMinC: document.getElementById('wga_set_cool_temp').value,
          coolingVestGearItems: document.getElementById('wga_set_cool_gear').value,
          summerTimeEnabled: document.getElementById('wga_set_summer_on').checked,
          summerTimeTempMinC: document.getElementById('wga_set_summer_temp').value,
          summerTimeLookaheadDays: document.getElementById('wga_set_summer_days').value,
          storageAlertEnabled: document.getElementById('wga_set_stor_on').checked,
          storageFrostTempC: document.getElementById('wga_set_stor_frost').value,
          storageChillTempC: document.getElementById('wga_set_stor_chill').value,
          storageHeatTempC: document.getElementById('wga_set_stor_heat').value,
          storageHighHumidityPct: document.getElementById('wga_set_stor_hhum').value,
          storageDryHumidityPct: document.getElementById('wga_set_stor_lhum').value
        });
        saveBtn.disabled = true;
        saveBtn.textContent = '保存中...';
        try {
          if (typeof global.callGAS === 'function') {
            var u = currentUserInfo();
            await global.callGAS('saveWeatherAdvisorSettings', { settings: next, userName: u.userName || u.userId });
          }
          state.settings = next;
          saveLocalSettings(next);
          // バナー非表示状態をリセットして新しい基準で再表示
          try {
            clearWorkerBannerHideState();
            localStorage.removeItem(DISMISS_STORAGE_PREFIX + 'schedule:' + getJstYmd(0));
          } catch (e) {}
          root.style.display = 'none';
          if (typeof global.customAlert === 'function') global.customAlert('気象・服装通知の基準を保存しました');
          if (isWorkerPage()) {
            refreshWorker();
            if (document.getElementById('wgaWorkerModal') && document.getElementById('wgaWorkerModal').style.display === 'flex') renderWorkerModalContent();
          }
          if (isSchedulePage()) {
            refreshSchedule();
            if (document.getElementById('wgaScheduleModal') && document.getElementById('wgaScheduleModal').style.display === 'flex') renderScheduleModalContent();
          }
        } catch (err) {
          if (typeof global.customAlert === 'function') global.customAlert('保存に失敗しました: ' + (err.message || err));
          else alert('保存に失敗しました: ' + (err.message || err));
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = '✔ 保存する';
        }
      });
    }
  }

  // ========================================================================
  // 作業マスタ 服装・装備エディタ共通部品（admin.js / worker.js から使用）
  // ========================================================================
  function buildWorkMasterGearEditorHtml(prefix, selectedGear, gearNote) {
    var selected = normalizeGearList(selectedGear);
    var selectedSet = {};
    selected.forEach(function (g) { selectedSet[g] = true; });
    var presetSet = {};
    GEAR_PRESETS.forEach(function (g) { presetSet[g] = true; });
    var customs = selected.filter(function (g) { return !presetSet[g]; });

    var chipsHtml = GEAR_PRESETS.map(function (g) {
      var on = Boolean(selectedSet[g]);
      return '<button type="button" class="wga-gear-chip' + (on ? ' is-selected' : '') + '" data-wga-prefix="' + esc(prefix) + '" data-gear="' + esc(g) + '" onclick="window.PassionMapWeatherGear && window.PassionMapWeatherGear.toggleWorkMasterGearChip(this)">' + esc(gearIcon(g)) + ' ' + esc(g) + '</button>';
    }).join('');

    return (
      '<div class="wga-gear-editor" id="' + esc(prefix) + '_gear_editor">' +
      '  <div class="wga-gear-editor-title">🧥 必要な服装・装備（天候・翌日準備でワーカーに自動表示）</div>' +
      '  <div class="wga-gear-chip-grid">' + chipsHtml + '</div>' +
      '  <input type="text" id="' + esc(prefix) + '_gear_custom" class="wga-gear-input" value="' + esc(customs.join(', ')) + '" placeholder="その他・自由追加（カンマ区切り 例: 脚絆, 保冷剤）" style="margin-bottom:6px;">' +
      '  <input type="text" id="' + esc(prefix) + '_gear_note" class="wga-gear-input" value="' + esc(gearNote || '') + '" placeholder="装備メモ（任意 例: 農薬散布時はマスク必ず着用）">' +
      '</div>'
    );
  }

  function toggleWorkMasterGearChip(btnEl) {
    if (!btnEl) return;
    btnEl.classList.toggle('is-selected');
  }

  function collectWorkMasterGearFromForm(prefix) {
    var root = document.getElementById(prefix + '_gear_editor');
    if (!root) return {};
    var selected = [];
    root.querySelectorAll('.wga-gear-chip.is-selected').forEach(function (btn) {
      var g = btn.getAttribute('data-gear');
      if (g) selected.push(g);
    });
    var customEl = document.getElementById(prefix + '_gear_custom');
    var noteEl = document.getElementById(prefix + '_gear_note');
    var customs = customEl ? normalizeGearList(customEl.value) : [];
    return {
      requiredGear: normalizeGearList(selected.concat(customs)),
      gearNote: noteEl ? String(noteEl.value || '').trim() : ''
    };
  }

  function renderWorkMasterGearBadgesHtml(workItem) {
    if (!workItem) return '';
    var gear = normalizeGearList(workItem.requiredGear);
    if (!gear.length && !workItem.gearNote) return '';
    var chips = gear.map(function (g) {
      return '<span class="wga-master-gear-badge">' + esc(gearIcon(g)) + ' ' + esc(g) + '</span>';
    }).join('');
    var note = workItem.gearNote ? ('<span style="font-size:10px;color:#558b2f;margin-left:2px;">※' + esc(workItem.gearNote) + '</span>') : '';
    return '<div class="wga-master-gear-badges">' + chips + note + '</div>';
  }

  // 出勤時モーダル（tracking.js）埋め込み用 HTML
  function buildClockInExtraAdviceHtml() {
    var wxData = (global.weatherSunshineState && global.weatherSunshineState.data) || null;
    var days = extractDaysForecast(wxData, getJstYmd(0), state.settings);
    if (!days.length) return '';
    var todayAlerts = evaluateWorkerDayAlerts(days[0], 0, state.settings);
    var tomorrowAlerts = days[1] ? evaluateWorkerDayAlerts(days[1], 1, state.settings) : [];
    var wmList = getWorkMasterList();
    var t0Tasks = state.prepData ? resolveTasksGear(state.prepData.todayTasks || [], wmList).filter(function (t) { return t.isMine; }) : [];
    var t1Tasks = state.prepData ? resolveTasksGear(state.prepData.tomorrowTasks || [], wmList).filter(function (t) { return t.isMine; }) : [];
    var checklist = mergeGearChecklist([].concat(todayAlerts, tomorrowAlerts), [].concat(t0Tasks, t1Tasks));

    if (!todayAlerts.length && !tomorrowAlerts.length && !checklist.length) return '';

    var alertRows = [].concat(todayAlerts, tomorrowAlerts).map(function (a) {
      var bg = a.severity === 'cold' ? '#e3f2fd' : (a.severity === 'rain' ? '#e1f5fe' : '#fff3e0');
      var fg = a.severity === 'cold' ? '#0d47a1' : (a.severity === 'rain' ? '#01579b' : '#bf360c');
      return '<div style="margin-top:6px;font-size:12px;color:' + fg + ';background:' + bg + ';padding:6px 10px;border-radius:6px;font-weight:bold;">' + esc(a.icon) + ' ' + esc(a.title) + '</div>';
    }).join('');

    var chips = checklist.slice(0, 8).map(function (it) {
      return '<span style="display:inline-flex;align-items:center;gap:2px;font-size:11px;font-weight:bold;background:#f1f8e9;color:#1b5e20;border:1px solid #a5d6a7;border-radius:999px;padding:2px 7px;">' + esc(it.icon) + ' ' + esc(it.name) + '</span>';
    }).join('');

    return (
      alertRows +
      (chips ? ('<div style="margin-top:8px;"><div style="font-size:11px;font-weight:bold;color:#334155;margin-bottom:4px;">🎒 本日・明日の必要装備チェック</div><div style="display:flex;flex-wrap:wrap;gap:4px;">' + chips + '</div></div>') : '') +
      '<div style="margin-top:8px;text-align:right;"><button type="button" onclick="var m=document.getElementById(\'clothingAdviceModal\');if(m)m.remove();window.openWeatherGearAdvisorModal&&window.openWeatherGearAdvisorModal(\'tomorrow\');" style="background:#e8f5e9;color:#1b5e20;border:1px solid #81c784;border-radius:999px;padding:5px 12px;font-size:11px;font-weight:bold;cursor:pointer;">📅 明日の準備・装備を詳しく見る</button></div>'
    );
  }

  // ========================================================================
  // 画面リフレッシュ
  // ========================================================================
  async function refreshWorker() {
    if (!isWorkerPage() || !hasActiveSession()) return;
    try {
      await fetchPrepData(false);
      var wxData = await ensureWeatherDataLoaded();
      var days = extractDaysForecast(wxData, getJstYmd(0), state.settings);
      var todayAlerts = days[0] ? evaluateWorkerDayAlerts(days[0], 0, state.settings) : [];
      var tomorrowAlerts = days[1] ? evaluateWorkerDayAlerts(days[1], 1, state.settings) : [];
      var wmList = getWorkMasterList();
      var tomorrowTasks = state.prepData ? resolveTasksGear(state.prepData.tomorrowTasks || [], wmList) : [];
      renderWorkerBanner(todayAlerts, tomorrowAlerts, tomorrowTasks, wxData);
      pushAlertsToActivityFeed(todayAlerts, tomorrowAlerts);
      if (document.getElementById('wgaWorkerModal') && document.getElementById('wgaWorkerModal').style.display === 'flex') {
        renderWorkerModalContent();
      }
    } catch (e) {
      console.warn('PassionMapWeatherGear.refreshWorker:', e);
    }
  }

  async function refreshSchedule() {
    if (!isSchedulePage() || !hasActiveSession()) return;
    try {
      await fetchScheduleOpsContext(false);
      var wxData = await ensureWeatherDataLoaded();
      var days7 = extractDaysForecast(wxData, getJstYmd(0), state.settings);
      var activeCropDetails = collectActiveCropDetailsFromPage();
      var ops = evaluateScheduleOpsAlerts(days7, activeCropDetails, state.settings, { filterToActive: true });
      renderScheduleBanner(ops);
      if (document.getElementById('wgaScheduleModal') && document.getElementById('wgaScheduleModal').style.display === 'flex') {
        renderScheduleModalContent();
      }
    } catch (e) {
      console.warn('PassionMapWeatherGear.refreshSchedule:', e);
    }
  }

  function autoInit() {
    if (!hasActiveSession()) return;
    setTimeout(function () {
      if (isWorkerPage()) refreshWorker();
      if (isSchedulePage()) refreshSchedule();
    }, 1800);
  }

  if (typeof global.addEventListener === 'function') {
    global.addEventListener('passionmap:bridge-ready', function () {
      autoInit();
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', autoInit);
    } else {
      autoInit();
    }
  }

  // 公開 API
  var api = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    GEAR_PRESETS: GEAR_PRESETS,
    CROP_STORAGE_DB: CROP_STORAGE_DB,
    normalizeGearList: normalizeGearList,
    normalizeSettings: normalizeSettings,
    extractDaysForecast: extractDaysForecast,
    extractHourlyPrecipTodayTomorrow: extractHourlyPrecipTodayTomorrow,
    extractHourlyTempTodayTomorrow: extractHourlyTempTodayTomorrow,
    buildBannerRainGraphHtml: buildBannerRainGraphHtml,
    buildBannerTempGraphHtml: buildBannerTempGraphHtml,
    evaluateWorkerDayAlerts: evaluateWorkerDayAlerts,
    findMatchingWorkMaster: findMatchingWorkMaster,
    resolveTasksGear: resolveTasksGear,
    mergeGearChecklist: mergeGearChecklist,
    matchCropStorageEntry: matchCropStorageEntry,
    evaluateScheduleOpsAlerts: evaluateScheduleOpsAlerts,
    buildWorkMasterGearEditorHtml: buildWorkMasterGearEditorHtml,
    toggleWorkMasterGearChip: toggleWorkMasterGearChip,
    collectWorkMasterGearFromForm: collectWorkMasterGearFromForm,
    renderWorkMasterGearBadgesHtml: renderWorkMasterGearBadgesHtml,
    buildClockInExtraAdviceHtml: buildClockInExtraAdviceHtml,
    openWorkerModal: openWeatherGearAdvisorModal,
    openScheduleModal: openScheduleWeatherAdvisorModal,
    openSettingsModal: openWeatherAdvisorSettingsModal,
    refreshWorker: refreshWorker,
    refreshSchedule: refreshSchedule,
    getSettings: function () { return cloneObj(state.settings); }
  };

  global.PassionMapWeatherGear = api;
  global.openWeatherGearAdvisorModal = openWeatherGearAdvisorModal;
  global.openScheduleWeatherAdvisorModal = openScheduleWeatherAdvisorModal;
  global.openWeatherAdvisorSettingsModal = openWeatherAdvisorSettingsModal;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
