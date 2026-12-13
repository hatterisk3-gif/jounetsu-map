/**
 * 栽培計画：拠点の平年気温表示および高温上限による「栽培不可・非推奨範囲」判定・警告モジュール。
 * - メインの18ヶ月半旬カレンダー（#cpTable / #cpTempGuideBar）に気温行・不可帯・収穫重複警告を表示
 * - クイックモードの72半旬ガントチャート（buildCpSimpleCropGanttHtml）向けデータも提供
 */
(function (global) {
  'use strict';

  var CACHE_PREFIX = 'pmTempNorm_v1_';
  var PREFS_KEY = 'pmCultTempPrefs_v1';
  var CACHE_TTL_MS = 60 * 86400000;
  var MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var PERIOD_LABELS = ['上前', '上後', '中前', '中後', '下前', '下後'];

  // 東京（1991-2020）月別平年値（緯度・産地で補正するフォールバック）
  var JP_TEMP_NORMALS = {
    tmax: [9.8, 10.9, 14.2, 19.4, 23.6, 26.1, 29.9, 31.3, 27.5, 22.0, 16.7, 12.0],
    tmin: [1.2, 2.1, 5.0, 9.8, 14.6, 18.5, 22.4, 23.5, 20.3, 14.8, 8.8, 3.8]
  };

  var CLIMATE_TEMP_OFFSETS = {
    '暖地': 2.0,
    '温暖地': 0.5,
    '一般地': 0,
    '中間地': 0,
    '高冷地': -4.5,
    '寒冷地': -5.0
  };

  // 作物別の高温上限デフォルト（最高気温 / 日平均気温 ℃）
  var CROP_TEMP_DEFAULTS = {
    'ブロッコリー': { maxTmax: 25, maxTmean: 21, reason: '高温で花蕾が傷みやすく、病害・黄化で歩留まりが低下' },
    'カリフラワー': { maxTmax: 25, maxTmean: 21, reason: '高温で花蕾の品質低下・ボトニングが起きやすい' },
    'レタス': { maxTmax: 25, maxTmean: 21, reason: '高温で抽苔・チップバーン・軟腐病が増え歩留まり低下' },
    'ほうれん草': { maxTmax: 25, maxTmean: 21, reason: '高温で抽苔・立枯病・萎凋病が発生しやすい' },
    'はくさい': { maxTmax: 26, maxTmean: 22, reason: '高温で軟腐病・結球不良が起きやすく歩留まり低下' },
    'いちご': { maxTmax: 26, maxTmean: 22, reason: '高温で果実軟化・着果不良が発生しやすい' },
    'だいこん': { maxTmax: 27, maxTmean: 23, reason: '高温です入り・軟腐病・品質低下が発生しやすい' },
    'じゃがいも': { maxTmax: 27, maxTmean: 23, reason: '高温で塊茎肥大が停滞し軟腐病が出やすい' },
    'キャベツ': { maxTmax: 28, maxTmean: 24, reason: '高温で黒腐病・軟腐病・結球緩みが増え歩留まり低下' },
    'にんじん': { maxTmax: 28, maxTmean: 24, reason: '高温で肥大停滞・病害・品質低下が起きやすい' },
    'たまねぎ': { maxTmax: 28, maxTmean: 24, reason: '高温で肥大停止・腐敗が発生しやすい' },
    'こまつな': { maxTmax: 30, maxTmean: 26, reason: '高温で徒長・軟弱化・品質低下しやすい' },
    'ねぎ': { maxTmax: 30, maxTmean: 26, reason: '高温多湿で軟腐病・葉枯病が増え歩留まり低下' },
    'トマト': { maxTmax: 33, maxTmean: 28, reason: '猛暑で着果不良・裂果・着色不良が発生しやすい' },
    'きゅうり': { maxTmax: 33, maxTmean: 28, reason: '猛暑で雌花減少・なり疲れ・品質低下が起きやすい' },
    'えだまめ': { maxTmax: 33, maxTmean: 28, reason: '猛暑で落莢・登熟不良が発生しやすい' },
    'かぼちゃ': { maxTmax: 34, maxTmean: 29, reason: '猛暑で着果不良・日焼け果が増えやすい' },
    'スイートコーン': { maxTmax: 34, maxTmean: 29, reason: '猛暑で受粉不良・先端不稔が発生しやすい' },
    'なす': { maxTmax: 35, maxTmean: 30, reason: '猛暑で石ナス・着色不良が発生しやすい' },
    'ピーマン': { maxTmax: 35, maxTmean: 30, reason: '猛暑で落花・尻腐れが発生しやすい' }
  };

  var FALLBACK_TEMP_PROFILE = {
    maxTmax: 28,
    maxTmean: 24,
    reason: '高温による傷み・病害で歩留まり低下の恐れ'
  };

  var CROP_TEMP_ALIASES = {
    'ぶろっこりー': 'ブロッコリー',
    'かりふらわー': 'カリフラワー',
    'きゃべつ': 'キャベツ',
    'れたす': 'レタス',
    '白菜': 'はくさい', 'ハクサイ': 'はくさい',
    '大根': 'だいこん', 'ダイコン': 'だいこん',
    'ほうれんそう': 'ほうれん草', 'ホウレンソウ': 'ほうれん草', 'ホウレン草': 'ほうれん草', '法蓮草': 'ほうれん草',
    '小松菜': 'こまつな', 'コマツナ': 'こまつな',
    '人参': 'にんじん', 'ニンジン': 'にんじん',
    '葱': 'ねぎ', 'ネギ': 'ねぎ', '白ねぎ': 'ねぎ', '長ねぎ': 'ねぎ', '青ねぎ': 'ねぎ', '葉ねぎ': 'ねぎ', '白ネギ': 'ねぎ', '長ネギ': 'ねぎ',
    '玉ねぎ': 'たまねぎ', '玉葱': 'たまねぎ', 'タマネギ': 'たまねぎ',
    'ばれいしょ': 'じゃがいも', 'バレイショ': 'じゃがいも', '馬鈴薯': 'じゃがいも', 'ジャガイモ': 'じゃがいも',
    'とまと': 'トマト', 'ミニトマト': 'トマト',
    '胡瓜': 'きゅうり', 'キュウリ': 'きゅうり',
    '茄子': 'なす', 'ナス': 'なす',
    'ぴーまん': 'ピーマン',
    '南瓜': 'かぼちゃ', 'カボチャ': 'かぼちゃ',
    'とうもろこし': 'スイートコーン', 'トウモロコシ': 'スイートコーン', 'コーン': 'スイートコーン',
    '枝豆': 'えだまめ', 'エダマメ': 'えだまめ',
    '苺': 'いちご', 'イチゴ': 'いちご'
  };

  var memNormals = {};
  var inFlightNormals = {};
  var failedFetchKeys = {};
  var prefsCache = null;
  var warnFocusCursor = -1;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function round1(v) {
    return Math.round(Number(v) * 10) / 10;
  }

  function clamp(n, lo, hi) {
    return Math.min(hi, Math.max(lo, n));
  }

  function lsGet(key, maxAgeMs) {
    try {
      if (!global.localStorage) return null;
      var raw = global.localStorage.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || (maxAgeMs && Date.now() - (parsed.t || 0) > maxAgeMs)) return null;
      return parsed.v != null ? parsed.v : null;
    } catch (e) {
      return null;
    }
  }

  function lsSet(key, val) {
    try {
      if (!global.localStorage) return;
      global.localStorage.setItem(key, JSON.stringify({ t: Date.now(), v: val }));
    } catch (e) { }
  }

  function loadPrefs() {
    if (prefsCache) return prefsCache;
    var saved = lsGet(PREFS_KEY, 0);
    prefsCache = {
      enabled: saved && typeof saved.enabled === 'boolean' ? saved.enabled : true,
      metric: saved && saved.metric === 'tmean' ? 'tmean' : 'tmax',
      scope: saved && saved.scope === 'all' ? 'all' : 'harvest',
      customThresholds: (saved && saved.customThresholds && typeof saved.customThresholds === 'object')
        ? Object.assign({}, saved.customThresholds)
        : {}
    };
    return prefsCache;
  }

  function savePrefs() {
    if (!prefsCache) return;
    lsSet(PREFS_KEY, prefsCache);
  }

  function readUiVal(id) {
    if (typeof global.getCpVal === 'function') return String(global.getCpVal(id) || '').trim();
    var el = global.document && global.document.getElementById(id);
    if (!el) return '';
    var v = el.value;
    if (v === 'custom') {
      var cEl = global.document.getElementById(id + '_custom');
      v = cEl ? cEl.value : '';
    }
    return String(v || '').trim();
  }

  function resolveCropTempProfile(cropName) {
    var raw = String(cropName || '').trim();
    var normalized = raw.replace(/\s+/g, '');
    if (normalized) {
      if (CROP_TEMP_DEFAULTS[normalized]) {
        return Object.assign({ cropKey: normalized, displayName: raw, isFallback: false }, CROP_TEMP_DEFAULTS[normalized]);
      }
      if (CROP_TEMP_ALIASES[normalized]) {
        var aliasKey = CROP_TEMP_ALIASES[normalized];
        return Object.assign({ cropKey: aliasKey, displayName: raw, isFallback: false }, CROP_TEMP_DEFAULTS[aliasKey]);
      }
      var keys = Object.keys(CROP_TEMP_DEFAULTS);
      for (var i = 0; i < keys.length; i++) {
        if (normalized.indexOf(keys[i]) >= 0) {
          return Object.assign({ cropKey: keys[i], displayName: raw, isFallback: false }, CROP_TEMP_DEFAULTS[keys[i]]);
        }
      }
      var aliasKeys = Object.keys(CROP_TEMP_ALIASES);
      for (var j = 0; j < aliasKeys.length; j++) {
        if (normalized.indexOf(aliasKeys[j]) >= 0) {
          var target = CROP_TEMP_ALIASES[aliasKeys[j]];
          return Object.assign({ cropKey: target, displayName: raw, isFallback: false }, CROP_TEMP_DEFAULTS[target]);
        }
      }
    }
    return Object.assign({
      cropKey: raw || '__default__',
      displayName: raw || '標準作物',
      isFallback: true
    }, FALLBACK_TEMP_PROFILE);
  }

  function getThresholdPrefKey(cropKey, metric) {
    return String(cropKey || '__default__') + ':' + (metric === 'tmean' ? 'tmean' : 'tmax');
  }

  function getDefaultThresholdForProfile(profile, metric) {
    return metric === 'tmean' ? profile.maxTmean : profile.maxTmax;
  }

  function getEffectiveThreshold(cropName, metricOverride) {
    var prefs = loadPrefs();
    var metric = metricOverride === 'tmean' ? 'tmean' : (metricOverride === 'tmax' ? 'tmax' : prefs.metric);
    var profile = resolveCropTempProfile(cropName);
    var prefKey = getThresholdPrefKey(profile.cropKey, metric);
    var customVal = prefs.customThresholds[prefKey];
    var defaultVal = getDefaultThresholdForProfile(profile, metric);
    var hasCustom = customVal != null && isFinite(Number(customVal));
    return {
      value: hasCustom ? Number(customVal) : defaultVal,
      defaultValue: defaultVal,
      isCustom: hasCustom,
      profile: profile,
      metric: metric
    };
  }

  function doyIndex(ymdStr) {
    var m = String(ymdStr || '').match(/^\d{4}-(\d{2})-(\d{2})$/);
    if (!m) return 0;
    var mon = Number(m[1]) - 1;
    var day = Math.min(Number(m[2]), MONTH_DAYS[mon]);
    var idx = 0;
    for (var i = 0; i < mon; i++) idx += MONTH_DAYS[i];
    return idx + day - 1;
  }

  function buildMonthlyFromHalfDekads(halfDekads72) {
    var tmax = new Array(12);
    var tmin = new Array(12);
    var tmean = new Array(12);
    for (var m = 0; m < 12; m++) {
      var sx = 0, sn = 0, sm = 0;
      for (var p = 0; p < 6; p++) {
        var hd = halfDekads72[m * 6 + p];
        sx += hd.tmax;
        sn += hd.tmin;
        sm += hd.tmean;
      }
      tmax[m] = round1(sx / 6);
      tmin[m] = round1(sn / 6);
      tmean[m] = round1(sm / 6);
    }
    return { tmax: tmax, tmin: tmin, tmean: tmean };
  }

  /**
   * 365日分の日別気温配列から 72半旬（各月6半旬）の配列を生成する。
   */
  function buildHalfDekadsFromDaily365(dailyTmax, dailyTmin, dailyTmean) {
    var out = [];
    var dayBounds = [
      [0, 5],
      [5, 10],
      [10, 15],
      [15, 20],
      [20, 25]
    ];
    var monthStart = 0;
    for (var m = 0; m < 12; m++) {
      var daysInMonth = MONTH_DAYS[m];
      for (var p = 0; p < 6; p++) {
        var dFrom = p < 5 ? dayBounds[p][0] : 25;
        var dTo = p < 5 ? dayBounds[p][1] : daysInMonth;
        var sx = 0, sn = 0, sm = 0, cx = 0, cn = 0, cm = 0;
        for (var d = dFrom; d < dTo; d++) {
          var idx = monthStart + d;
          var vx = Array.isArray(dailyTmax) ? dailyTmax[idx] : null;
          var vn = Array.isArray(dailyTmin) ? dailyTmin[idx] : null;
          var vm = Array.isArray(dailyTmean) ? dailyTmean[idx] : null;
          if (vx != null && isFinite(Number(vx))) { sx += Number(vx); cx++; }
          if (vn != null && isFinite(Number(vn))) { sn += Number(vn); cn++; }
          if (vm != null && isFinite(Number(vm))) { sm += Number(vm); cm++; }
        }
        var avgX = cx ? sx / cx : JP_TEMP_NORMALS.tmax[m];
        var avgN = cn ? sn / cn : JP_TEMP_NORMALS.tmin[m];
        var avgM = cm ? sm / cm : (avgX + avgN) / 2;
        out.push({
          index: m * 6 + p,
          month: m + 1,
          periodIndex: p,
          periodLabel: PERIOD_LABELS[p],
          tmax: round1(avgX),
          tmin: round1(avgN),
          tmean: round1(avgM)
        });
      }
      monthStart += daysInMonth;
    }
    return out;
  }

  /**
   * 緯度・産地に基づくフォールバック平年気温（72半旬）を生成する。
   */
  function buildFallbackTempNormals(lat, climate) {
    var latVal = (lat != null && lat !== '' && isFinite(Number(lat))) ? Number(lat) : 35.689;
    var latAdj = (35.689 - latVal) * 0.7;
    var climateKey = String(climate || '').trim();
    var climateAdj = CLIMATE_TEMP_OFFSETS[climateKey] != null ? CLIMATE_TEMP_OFFSETS[climateKey] : 0;
    var totalAdj = latAdj + climateAdj;

    var dailyTmax = new Array(365);
    var dailyTmin = new Array(365);
    var dailyTmean = new Array(365);
    var cursor = 0;
    for (var m = 0; m < 12; m++) {
      var days = MONTH_DAYS[m];
      for (var d = 1; d <= days; d++) {
        var frac = (d - 15) / days;
        var other = frac >= 0 ? (m + 1) % 12 : (m + 11) % 12;
        var w = Math.abs(frac);
        var tmax = JP_TEMP_NORMALS.tmax[m] * (1 - w) + JP_TEMP_NORMALS.tmax[other] * w + totalAdj;
        var tmin = JP_TEMP_NORMALS.tmin[m] * (1 - w) + JP_TEMP_NORMALS.tmin[other] * w + totalAdj;
        dailyTmax[cursor] = round1(tmax);
        dailyTmin[cursor] = round1(tmin);
        dailyTmean[cursor] = round1((tmax + tmin) / 2);
        cursor++;
      }
    }
    var halfDekads = buildHalfDekadsFromDaily365(dailyTmax, dailyTmin, dailyTmean);
    return {
      halfDekads: halfDekads,
      monthly: buildMonthlyFromHalfDekads(halfDekads),
      years: climateKey ? ('標準推定・' + climateKey) : '標準推定',
      source: 'fallback'
    };
  }

  function resolveCoordsForLocation(locName) {
    if (global.PassionMapSolarSpacing && typeof global.PassionMapSolarSpacing.resolveLocationCoords === 'function') {
      return global.PassionMapSolarSpacing.resolveLocationCoords(locName);
    }
    return null;
  }

  function tryReuseCultivationSettingCache(lat, lng) {
    try {
      var lat1 = (Math.round(Number(lat) * 10) / 10).toFixed(1);
      var lng1 = (Math.round(Number(lng) * 10) / 10).toFixed(1);
      var cached = lsGet('pmCultWx_v1_norm_' + lat1 + '_' + lng1, CACHE_TTL_MS);
      if (cached && Array.isArray(cached.x) && cached.x.length === 365 && cached.x.some(function (v) { return v != null; })) {
        var dailyX = cached.x.map(function (v, idx) {
          return (v != null && isFinite(Number(v))) ? Number(v) : null;
        });
        var dailyN = Array.isArray(cached.n) ? cached.n : [];
        var dailyM = Array.isArray(cached.m) ? cached.m : [];
        var halfDekads = buildHalfDekadsFromDaily365(dailyX, dailyN, dailyM);
        return {
          lat: Number(lat),
          lng: Number(lng),
          halfDekads: halfDekads,
          monthly: buildMonthlyFromHalfDekads(halfDekads),
          years: cached.years || '平年値キャッシュ',
          source: 'open-meteo-cache'
        };
      }
    } catch (e) { }
    return null;
  }

  function getCachedNormalsSync(locName, climate) {
    var coord = resolveCoordsForLocation(locName);
    if (!coord || !isFinite(Number(coord.lat)) || !isFinite(Number(coord.lng))) {
      return {
        normals: buildFallbackTempNormals(null, climate),
        coord: null,
        needsFetch: false,
        cacheKey: ''
      };
    }
    var lat2 = Math.round(Number(coord.lat) * 100) / 100;
    var lng2 = Math.round(Number(coord.lng) * 100) / 100;
    var key = CACHE_PREFIX + lat2.toFixed(2) + '_' + lng2.toFixed(2);

    if (memNormals[key]) {
      return { normals: memNormals[key], coord: coord, needsFetch: false, cacheKey: key };
    }
    var lsHit = lsGet(key, CACHE_TTL_MS);
    if (lsHit && Array.isArray(lsHit.halfDekads) && lsHit.halfDekads.length === 72) {
      memNormals[key] = lsHit;
      return { normals: lsHit, coord: coord, needsFetch: false, cacheKey: key };
    }
    var reused = tryReuseCultivationSettingCache(coord.lat, coord.lng);
    if (reused) {
      memNormals[key] = reused;
      lsSet(key, reused);
      return { normals: reused, coord: coord, needsFetch: false, cacheKey: key };
    }
    var climateForCoord = coord.source === 'prefecture' ? climate : '';
    return {
      normals: buildFallbackTempNormals(coord.lat, climateForCoord),
      coord: coord,
      needsFetch: !failedFetchKeys[key],
      cacheKey: key,
      lat2: lat2,
      lng2: lng2
    };
  }

  async function fetchLocationTempNormals(lat, lng, options) {
    var opts = options || {};
    var nLat = Number(lat);
    var nLng = Number(lng);
    if (!isFinite(nLat) || !isFinite(nLng)) {
      return buildFallbackTempNormals(null, opts.climate);
    }
    var lat2 = Math.round(nLat * 100) / 100;
    var lng2 = Math.round(nLng * 100) / 100;
    var key = CACHE_PREFIX + lat2.toFixed(2) + '_' + lng2.toFixed(2);

    if (!opts.force) {
      if (memNormals[key]) return memNormals[key];
      var lsHit = lsGet(key, CACHE_TTL_MS);
      if (lsHit && Array.isArray(lsHit.halfDekads) && lsHit.halfDekads.length === 72) {
        memNormals[key] = lsHit;
        return lsHit;
      }
      var reused = tryReuseCultivationSettingCache(lat2, lng2);
      if (reused) {
        memNormals[key] = reused;
        lsSet(key, reused);
        return reused;
      }
    }

    if (inFlightNormals[key] && !opts.force) {
      return inFlightNormals[key];
    }

    var job = (async function () {
      try {
        var y = new Date().getFullYear();
        var startDate = (y - 5) + '-01-01';
        var endDate = (y - 1) + '-12-31';
        var url = 'https://archive-api.open-meteo.com/v1/archive?latitude=' + lat2 +
          '&longitude=' + lng2 +
          '&start_date=' + startDate +
          '&end_date=' + endDate +
          '&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean&timezone=Asia%2FTokyo';

        var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 25000) : null;
        var json;
        try {
          var res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          json = await res.json();
        } finally {
          if (timer) clearTimeout(timer);
        }

        var d = json && json.daily;
        if (!d || !Array.isArray(d.time) || !Array.isArray(d.temperature_2m_max)) {
          throw new Error('気温データが空です');
        }

        var sumX = new Array(365).fill(0), cntX = new Array(365).fill(0);
        var sumN = new Array(365).fill(0), cntN = new Array(365).fill(0);
        var sumM = new Array(365).fill(0), cntM = new Array(365).fill(0);
        for (var i = 0; i < d.time.length; i++) {
          var idx = doyIndex(String(d.time[i]).slice(0, 10));
          var vx = d.temperature_2m_max[i];
          var vn = Array.isArray(d.temperature_2m_min) ? d.temperature_2m_min[i] : null;
          var vm = Array.isArray(d.temperature_2m_mean) ? d.temperature_2m_mean[i] : null;
          if (vx != null && isFinite(Number(vx))) { sumX[idx] += Number(vx); cntX[idx]++; }
          if (vn != null && isFinite(Number(vn))) { sumN[idx] += Number(vn); cntN[idx]++; }
          if (vm != null && isFinite(Number(vm))) { sumM[idx] += Number(vm); cntM[idx]++; }
        }

        var smooth365 = function (sumArr, cntArr) {
          var arr = new Array(365);
          var valid = 0;
          for (var j = 0; j < 365; j++) {
            var s = 0, c = 0;
            for (var off = -5; off <= 5; off++) {
              var t = (j + off + 365) % 365;
              s += sumArr[t];
              c += cntArr[t];
            }
            if (c > 0) {
              arr[j] = round1(s / c);
              valid++;
            } else {
              arr[j] = null;
            }
          }
          return { arr: arr, valid: valid };
        };

        var sx = smooth365(sumX, cntX);
        var sn = smooth365(sumN, cntN);
        var sm = smooth365(sumM, cntM);
        if (sx.valid < 180) throw new Error('有効日数が不足しています');

        var halfDekads = buildHalfDekadsFromDaily365(sx.arr, sn.arr, sm.arr);
        var result = {
          lat: lat2,
          lng: lng2,
          halfDekads: halfDekads,
          monthly: buildMonthlyFromHalfDekads(halfDekads),
          years: (y - 5) + '〜' + (y - 1) + '年',
          source: 'open-meteo'
        };
        memNormals[key] = result;
        lsSet(key, result);
        return result;
      } catch (err) {
        failedFetchKeys[key] = true;
        return buildFallbackTempNormals(lat2, opts.climate);
      } finally {
        delete inFlightNormals[key];
      }
    })();

    inFlightNormals[key] = job;
    return job;
  }

  function formatHalfDekadPoint(idx72) {
    var i = clamp(Math.floor(idx72), 0, 71);
    var m = Math.floor(i / 6) + 1;
    var p = PERIOD_LABELS[i % 6];
    return m + '月' + p;
  }

  function formatHalfDekadRangeLabel(startIdx72, endIdx72) {
    var a = formatHalfDekadPoint(startIdx72);
    if (startIdx72 === endIdx72) return a;
    return a + '〜' + formatHalfDekadPoint(endIdx72);
  }

  function summarizeMonthsFromCols(cols) {
    if (!Array.isArray(cols) || !cols.length) return '';
    var seen = {};
    var months = [];
    cols.forEach(function (c) {
      var m = (Math.floor(c / 6) % 12) + 1;
      if (!seen[m]) {
        seen[m] = true;
        months.push(m);
      }
    });
    if (!months.length) return '';
    if (months.length === 1) return months[0] + '月';
    // 連続した月なら "6月〜9月" のようにまとめる
    var isContiguous = true;
    for (var i = 1; i < months.length; i++) {
      if (months[i] !== months[i - 1] + 1) {
        isContiguous = false;
        break;
      }
    }
    if (isContiguous) return months[0] + '月〜' + months[months.length - 1] + '月';
    return months.map(function (m) { return m + '月'; }).join('・');
  }

  /**
   * 72半旬の平年値配列から、上限気温以上（>= thresholdC）の栽培不可範囲を判定する。
   */
  function evaluateUncultivableZones(halfDekads72, thresholdC, metric) {
    var mKey = metric === 'tmean' ? 'tmean' : 'tmax';
    var th = Number(thresholdC);
    var over72 = new Array(72).fill(false);
    var overMonths = new Array(12).fill(false);
    var ranges = [];

    if (Array.isArray(halfDekads72) && halfDekads72.length === 72 && isFinite(th)) {
      var curStart = -1;
      for (var i = 0; i < 72; i++) {
        var hd = halfDekads72[i];
        var val = hd ? Number(hd[mKey]) : NaN;
        var isOver = isFinite(val) && val >= th;
        over72[i] = isOver;
        if (isOver) {
          overMonths[Math.floor(i / 6)] = true;
          if (curStart < 0) curStart = i;
        } else if (curStart >= 0) {
          ranges.push({
            startIdx: curStart,
            endIdx: i - 1,
            label: formatHalfDekadRangeLabel(curStart, i - 1)
          });
          curStart = -1;
        }
      }
      if (curStart >= 0) {
        ranges.push({
          startIdx: curStart,
          endIdx: 71,
          label: formatHalfDekadRangeLabel(curStart, 71)
        });
      }
    }

    var overCols = new Array(108).fill(false);
    for (var c = 0; c < 108; c++) {
      overCols[c] = !!over72[c % 72];
    }
    var isStart = new Array(108).fill(false);
    var isEnd = new Array(108).fill(false);
    for (var c2 = 0; c2 < 108; c2++) {
      if (!overCols[c2]) continue;
      isStart[c2] = (c2 === 0 || !overCols[c2 - 1]);
      isEnd[c2] = (c2 === 107 || !overCols[c2 + 1]);
    }

    var overMonthIndices = [];
    for (var m = 0; m < 12; m++) {
      if (overMonths[m]) overMonthIndices.push(m);
    }

    return {
      over72: over72,
      overCols: overCols,
      isStart: isStart,
      isEnd: isEnd,
      overMonths: overMonths,
      ranges: ranges,
      rangeSummary: ranges.map(function (r) { return r.label; }).join('、'),
      monthSummary: summarizeMonthsFromCols(overMonthIndices.map(function (m) { return m * 6; }))
    };
  }

  function getPlansList() {
    if (typeof global.getCpPlans_ === 'function') return global.getCpPlans_() || [];
    return Array.isArray(global.cpPlans) ? global.cpPlans : [];
  }

  function getCurrentContext() {
    var location = readUiVal('cpLocation');
    var climate = readUiVal('cpClimate');
    var fieldCondition = readUiVal('cpFieldCondition');
    var crop = readUiVal('cpCrop');
    if (!crop) {
      var plans = getPlansList();
      for (var i = 0; i < plans.length; i++) {
        if (plans[i] && plans[i].crop) {
          crop = String(plans[i].crop).trim();
          break;
        }
      }
    }
    return {
      location: location,
      climate: climate,
      fieldCondition: fieldCondition,
      crop: crop
    };
  }

  function ensureNormalsAndMaybeRefresh(locName, climate, onLoaded) {
    var hit = getCachedNormalsSync(locName, climate);
    if (hit.needsFetch && hit.coord) {
      fetchLocationTempNormals(hit.coord.lat, hit.coord.lng, { climate: climate }).then(function () {
        if (typeof onLoaded === 'function') onLoaded();
      }).catch(function () { });
    }
    return hit;
  }

  function getTempCellStyle(val, threshold) {
    if (val >= threshold) {
      return {
        cls: 'cp-temp-th-over',
        bg: '#ffcdd2',
        color: '#b71c1c',
        borderBottom: '2px solid #e53935'
      };
    }
    if (val >= threshold - 2) {
      return {
        cls: 'cp-temp-th-near',
        bg: '#ffe0b2',
        color: '#e65100',
        borderBottom: '1px solid #ffb74d'
      };
    }
    if (val < 10) {
      return {
        cls: 'cp-temp-th-cool',
        bg: '#e3f2fd',
        color: '#1565c0',
        borderBottom: '1px solid #bbdefb'
      };
    }
    return {
      cls: 'cp-temp-th-ok',
      bg: '#f1f8e9',
      color: '#33691e',
      borderBottom: '1px solid #dcedc8'
    };
  }

  function renderToggleBtnState(enabled) {
    var btn = global.document && global.document.getElementById('cpTempGuideToggleBtn');
    if (!btn) return;
    btn.classList.toggle('is-active', !!enabled);
    btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    btn.style.background = enabled ? '#FFEBEE' : '#ECEFF1';
    btn.style.borderColor = enabled ? '#E57373' : '#90A4AE';
    btn.style.color = enabled ? '#C62828' : '#37474F';
    btn.title = enabled
      ? '気温帯と高温栽培不可範囲を非表示にする'
      : '拠点の平年気温と高温による栽培不可範囲を表示する';
  }

  function getCurrentZoneEvaluation() {
    var prefs = loadPrefs();
    var ctx = getCurrentContext();
    var hit = ensureNormalsAndMaybeRefresh(ctx.location, ctx.climate, function () {
      refreshAll();
    });
    var thInfo = getEffectiveThreshold(ctx.crop, prefs.metric);
    var evalRes = evaluateUncultivableZones(hit.normals.halfDekads, thInfo.value, prefs.metric);
    return {
      prefs: prefs,
      ctx: ctx,
      normals: hit.normals,
      coord: hit.coord,
      thInfo: thInfo,
      evalRes: evalRes
    };
  }

  function renderTableHeaderRow(state) {
    var doc = global.document;
    if (!doc) return;
    var table = doc.getElementById('cpTable');
    if (!table) return;
    var thead = table.querySelector('thead');
    if (!thead) return;

    var st = state || getCurrentZoneEvaluation();
    var existing = doc.getElementById('cpTempHeaderRow');

    if (!st.prefs.enabled) {
      if (existing) existing.style.display = 'none';
      if (typeof global.syncLeftHeaderHeight === 'function') global.syncLeftHeaderHeight();
      return;
    }

    if (!existing) {
      existing = doc.createElement('tr');
      existing.id = 'cpTempHeaderRow';
      existing.className = 'cp-temp-header-row';
      thead.appendChild(existing);
    }
    existing.style.display = '';

    var metricLabel = st.prefs.metric === 'tmean' ? '日平均' : '最高';
    var cropTitle = st.thInfo.profile.displayName || '作物';
    var halfDekads = st.normals.halfDekads;
    var html = '';

    for (var col = 0; col < 108; col++) {
      var hd = halfDekads[col % 72];
      var val = st.prefs.metric === 'tmean' ? hd.tmean : hd.tmax;
      var style = getTempCellStyle(val, st.thInfo.value);
      var isOver = st.evalRes.overCols[col];
      var yearLabel = col < 72 ? '今年' : '来年';
      var tipLines = [
        yearLabel + ' ' + hd.month + '月' + hd.periodLabel + '（平年値）',
        '最高 ' + hd.tmax.toFixed(1) + '℃ / 平均 ' + hd.tmean.toFixed(1) + '℃ / 最低 ' + hd.tmin.toFixed(1) + '℃'
      ];
      if (isOver) {
        tipLines.push('🚫 ' + cropTitle + ' 上限(' + st.thInfo.value + '℃・' + metricLabel + ')以上：' + st.thInfo.profile.reason);
      } else {
        tipLines.push('✅ 上限(' + st.thInfo.value + '℃)未満');
      }
      html += '<th data-temp-col="' + col + '" class="' + style.cls + '"' +
        ' onclick="if(typeof toggleCpColumnHighlight===\'function\') toggleCpColumnHighlight(' + col + ')"' +
        ' title="' + esc(tipLines.join('\n')) + '"' +
        ' style="background:' + style.bg + '; color:' + style.color + '; border-bottom:' + style.borderBottom + ';">' +
        Math.round(val) + '°</th>';
    }
    existing.innerHTML = html;

    if (typeof global.syncLeftHeaderHeight === 'function') {
      global.syncLeftHeaderHeight();
    } else if (typeof global.applyCpTableStickyHeader === 'function') {
      global.applyCpTableStickyHeader();
    }
  }

  function evaluatePlanRowWarning(plan, st) {
    var prefs = st.prefs;
    var tr = global.document && global.document.querySelector('#cpTableBody tr[data-plan-id="' + plan.id + '"]');
    if (!tr) return { warnCols: [], zone: st.evalRes, thInfo: st.thInfo };

    var planCrop = String(plan.crop || st.ctx.crop || '').trim();
    var activeCropKey = st.thInfo.profile.cropKey;
    var planProfile = resolveCropTempProfile(planCrop);
    var useRowSpecific = planCrop && planProfile.cropKey !== activeCropKey;
    var thInfo = useRowSpecific ? getEffectiveThreshold(planCrop, prefs.metric) : st.thInfo;
    var zone = useRowSpecific
      ? evaluateUncultivableZones(st.normals.halfDekads, thInfo.value, prefs.metric)
      : st.evalRes;

    var warnCols = [];
    var tds = tr.querySelectorAll('td[data-col-idx]');
    for (var i = 0; i < tds.length; i++) {
      var td = tds[i];
      var col = parseInt(td.dataset.colIdx, 10);
      if (!isFinite(col) || col < 0 || col >= 108) continue;
      var over = prefs.enabled && zone.overCols[col];
      var start = over && zone.isStart[col];
      var end = over && zone.isEnd[col];
      var task = td.dataset.task || '';
      var isTargetTask = prefs.scope === 'all' ? !!task : task === 'harvesting';
      var warn = !!(over && isTargetTask);

      td.classList.toggle('cp-temp-over-cell', !!over);
      td.classList.toggle('cp-temp-over-start', !!start);
      td.classList.toggle('cp-temp-over-end', !!end);
      td.classList.toggle('cp-temp-cell-warn', warn);
      if (warn) warnCols.push(col);
    }

    return { warnCols: warnCols, zone: zone, thInfo: thInfo };
  }

  function applyBodyZonesAndWarnings(state) {
    var doc = global.document;
    if (!doc) return [];
    var st = state || getCurrentZoneEvaluation();
    var plans = getPlansList();
    var warnedPlans = [];
    var heightChanged = false;

    plans.forEach(function (plan) {
      if (!plan) return;
      var res = evaluatePlanRowWarning(plan, st);
      var warnEl = doc.getElementById('cpTempCardWarn_' + plan.id);
      if (warnEl) {
        var prevText = warnEl.textContent || '';
        var prevVisible = warnEl.style.display !== 'none';
        if (st.prefs.enabled && res.warnCols.length > 0) {
          var monthsLabel = summarizeMonthsFromCols(res.warnCols);
          var prefix = st.prefs.scope === 'all' ? '🔥 高温期重複: ' : '🔥 高温収穫: ';
          var nextText = prefix + monthsLabel;
          warnEl.textContent = nextText;
          warnEl.title = (res.thInfo.profile.displayName || 'この作物') + 'は' +
            res.thInfo.value + '℃以上で' + res.thInfo.profile.reason + '（歩留まり低下の恐れ）';
          warnEl.style.display = 'block';
          if (!prevVisible || prevText !== nextText) heightChanged = true;
          warnedPlans.push({ planId: plan.id, variety: plan.variety || '', months: monthsLabel });
        } else {
          warnEl.textContent = '';
          warnEl.title = '';
          warnEl.style.display = 'none';
          if (prevVisible) heightChanged = true;
        }
      } else if (st.prefs.enabled && res.warnCols.length > 0) {
        warnedPlans.push({ planId: plan.id, variety: plan.variety || '', months: summarizeMonthsFromCols(res.warnCols) });
      }
    });

    if (heightChanged && typeof global.scheduleSyncAllRowHeights === 'function' && !global.cpBulkPlanLoadInProgress) {
      global.scheduleSyncAllRowHeights(40);
    }
    return warnedPlans;
  }

  function renderControlBar(state, warnedPlans) {
    var doc = global.document;
    if (!doc) return;
    var bar = doc.getElementById('cpTempGuideBar');
    var st = state || getCurrentZoneEvaluation();
    renderToggleBtnState(st.prefs.enabled);
    if (!bar) return;

    if (!st.prefs.enabled) {
      bar.style.display = 'none';
      return;
    }
    bar.style.display = 'flex';

    var locLabel = st.ctx.location || '標準地点';
    var srcLabel = st.normals.source === 'fallback'
      ? st.normals.years
      : ('過去5年平年値 ' + st.normals.years);
    var isHouse = String(st.ctx.fieldCondition || '').indexOf('ハウス') >= 0;
    var cropLabel = st.thInfo.profile.displayName || '標準';
    var isTmean = st.prefs.metric === 'tmean';
    var isAllScope = st.prefs.scope === 'all';
    var warned = Array.isArray(warnedPlans) ? warnedPlans : [];

    var zoneBadgeHtml = '';
    if (st.evalRes.ranges.length > 0) {
      zoneBadgeHtml = '<span class="cp-temp-zone-badge is-over" title="' + esc(cropLabel + '：' + st.thInfo.profile.reason) + '">' +
        '🚫 栽培不可範囲: <b>' + esc(st.evalRes.rangeSummary) + '</b>' +
        '</span>';
    } else {
      zoneBadgeHtml = '<span class="cp-temp-zone-badge is-ok" title="' + esc(cropLabel + 'の上限(' + st.thInfo.value + '℃)を超える期間はありません') + '">' +
        '✅ 年間通して上限未満' +
        '</span>';
    }

    var resetBtnHtml = st.thInfo.isCustom
      ? '<button type="button" class="cp-temp-reset-btn" onclick="if(window.PassionMapTempGuide) window.PassionMapTempGuide.resetThreshold()" title="作物デフォルト値（' + st.thInfo.defaultValue + '℃）に戻す">推奨 ' + st.thInfo.defaultValue + '℃に戻す</button>'
      : '<span class="cp-temp-rec-hint">(' + esc(cropLabel) + '推奨)</span>';

    var warnSummaryHtml = '';
    if (warned.length > 0) {
      var scopeWord = isAllScope ? '高温重複' : '高温収穫';
      warnSummaryHtml = '<button type="button" class="cp-temp-warn-jump-btn" onclick="if(window.PassionMapTempGuide) window.PassionMapTempGuide.focusNextWarnedPlan()" title="クリックで該当行へスクロール">' +
        '⚠️ ' + scopeWord + ' <b>' + warned.length + '件</b>（歩留まり低下注意）' +
        '</button>';
    }

    bar.innerHTML =
      '<div class="cp-temp-loc-pill" title="Open-Meteoの過去5年実績または標準推定から算出した平年気温">' +
      '  <span>🌡️ <b>' + esc(locLabel) + '</b></span>' +
      '  <span class="cp-temp-loc-sub">' + esc(srcLabel) + (isHouse ? ' ※外気' : '') + '</span>' +
      '</div>' +
      '<div class="cp-temp-seg" role="group" aria-label="気温指標">' +
      '  <button type="button" class="cp-temp-seg-btn' + (!isTmean ? ' is-active' : '') + '" onclick="if(window.PassionMapTempGuide) window.PassionMapTempGuide.setMetric(\'tmax\')">最高気温</button>' +
      '  <button type="button" class="cp-temp-seg-btn' + (isTmean ? ' is-active' : '') + '" onclick="if(window.PassionMapTempGuide) window.PassionMapTempGuide.setMetric(\'tmean\')">平均気温</button>' +
      '</div>' +
      '<div class="cp-temp-stepper" title="この気温以上になると栽培不可（傷み・歩留まり低下）範囲として赤帯表示します">' +
      '  <span class="cp-temp-stepper-lbl">上限</span>' +
      '  <button type="button" class="cp-temp-step-btn" onclick="if(window.PassionMapTempGuide) window.PassionMapTempGuide.stepThreshold(-1)" aria-label="上限気温を1℃下げる">－</button>' +
      '  <input type="number" id="cpTempThresholdInput" class="cp-temp-th-input" min="0" max="50" step="1" value="' + esc(st.thInfo.value) + '"' +
      '    onchange="if(window.PassionMapTempGuide) window.PassionMapTempGuide.setThreshold(this.value)">' +
      '  <span class="cp-temp-stepper-unit">℃以上を不可</span>' +
      '  <button type="button" class="cp-temp-step-btn" onclick="if(window.PassionMapTempGuide) window.PassionMapTempGuide.stepThreshold(1)" aria-label="上限気温を1℃上げる">＋</button>' +
      '  ' + resetBtnHtml +
      '</div>' +
      zoneBadgeHtml +
      '<div class="cp-temp-seg" role="group" aria-label="警告対象工程" title="カレンダー上のどの作業工程が不可範囲と重なったときに警告を出すか">' +
      '  <button type="button" class="cp-temp-seg-btn' + (!isAllScope ? ' is-active' : '') + '" onclick="if(window.PassionMapTempGuide) window.PassionMapTempGuide.setScope(\'harvest\')">収穫期</button>' +
      '  <button type="button" class="cp-temp-seg-btn' + (isAllScope ? ' is-active' : '') + '" onclick="if(window.PassionMapTempGuide) window.PassionMapTempGuide.setScope(\'all\')">全工程</button>' +
      '</div>' +
      warnSummaryHtml;
  }

  function refreshAll() {
    var doc = global.document;
    if (!doc || !doc.getElementById('cpTable')) return;
    var st = getCurrentZoneEvaluation();
    renderTableHeaderRow(st);
    var warnedPlans = applyBodyZonesAndWarnings(st);
    renderControlBar(st, warnedPlans);
  }

  function refreshWarnings() {
    var doc = global.document;
    if (!doc || !doc.getElementById('cpTable')) return;
    var st = getCurrentZoneEvaluation();
    var warnedPlans = applyBodyZonesAndWarnings(st);
    renderControlBar(st, warnedPlans);
  }

  function toggleEnabled() {
    var prefs = loadPrefs();
    prefs.enabled = !prefs.enabled;
    savePrefs();
    refreshAll();
  }

  function setMetric(metric) {
    var prefs = loadPrefs();
    var next = metric === 'tmean' ? 'tmean' : 'tmax';
    if (prefs.metric === next) return;
    prefs.metric = next;
    savePrefs();
    refreshAll();
  }

  function setScope(scope) {
    var prefs = loadPrefs();
    var next = scope === 'all' ? 'all' : 'harvest';
    if (prefs.scope === next) return;
    prefs.scope = next;
    savePrefs();
    refreshWarnings();
  }

  function setThreshold(val) {
    var n = Number(val);
    if (!isFinite(n)) return;
    var clamped = clamp(Math.round(n * 10) / 10, 0, 50);
    var prefs = loadPrefs();
    var ctx = getCurrentContext();
    var profile = resolveCropTempProfile(ctx.crop);
    var key = getThresholdPrefKey(profile.cropKey, prefs.metric);
    var defVal = getDefaultThresholdForProfile(profile, prefs.metric);
    if (clamped === defVal) {
      delete prefs.customThresholds[key];
    } else {
      prefs.customThresholds[key] = clamped;
    }
    savePrefs();
    refreshAll();
  }

  function stepThreshold(delta) {
    var prefs = loadPrefs();
    var ctx = getCurrentContext();
    var current = getEffectiveThreshold(ctx.crop, prefs.metric).value;
    setThreshold(current + Number(delta || 0));
  }

  function resetThreshold() {
    var prefs = loadPrefs();
    var ctx = getCurrentContext();
    var profile = resolveCropTempProfile(ctx.crop);
    var key = getThresholdPrefKey(profile.cropKey, prefs.metric);
    delete prefs.customThresholds[key];
    savePrefs();
    refreshAll();
  }

  function focusNextWarnedPlan() {
    var st = getCurrentZoneEvaluation();
    var warned = applyBodyZonesAndWarnings(st);
    if (!warned.length) return;
    warnFocusCursor = (warnFocusCursor + 1) % warned.length;
    var target = warned[warnFocusCursor];
    if (typeof global.scrollCpPanelsToPlan_ === 'function') {
      global.scrollCpPanelsToPlan_(target.planId, { margin: 12 });
    } else {
      var el = global.document && global.document.getElementById('cpLeftCard_' + target.planId);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  /**
   * クイックモード年間ガントチャート用の気温・高温不可帯データを同期取得する。
   * 未取得のOpen-Meteo地点がある場合は1回だけ非同期取得し、完了後に結果ビューを再描画する。
   */
  function getSimpleGanttTempData(cropName) {
    var loc = readUiVal('cpSimpleLocation') || readUiVal('cpLocation');
    var climate = (typeof global.getCpSimpleClimate === 'function' ? String(global.getCpSimpleClimate() || '').trim() : '') || readUiVal('cpClimate');
    var hit = ensureNormalsAndMaybeRefresh(loc, climate, function () {
      if (typeof global.refreshCpSimpleResultsView === 'function' && global._cpSimpleCropResults && Object.keys(global._cpSimpleCropResults).length) {
        global.refreshCpSimpleResultsView();
      }
    });
    var prefs = loadPrefs();
    var thInfo = getEffectiveThreshold(cropName, prefs.metric);
    var zone = evaluateUncultivableZones(hit.normals.halfDekads, thInfo.value, prefs.metric);
    return {
      location: loc || '標準地点',
      source: hit.normals.source,
      years: hit.normals.years,
      metric: prefs.metric,
      threshold: thInfo.value,
      profile: thInfo.profile,
      monthly: hit.normals.monthly,
      halfDekads: hit.normals.halfDekads,
      over72: zone.over72,
      overMonths: zone.overMonths,
      ranges: zone.ranges,
      rangeSummary: zone.rangeSummary,
      monthSummary: zone.monthSummary
    };
  }

  function onContextChanged() {
    refreshAll();
  }

  function onTableRendered() {
    refreshAll();
  }

  function onCalendarShown() {
    refreshAll();
  }

  var api = {
    CROP_TEMP_DEFAULTS: CROP_TEMP_DEFAULTS,
    CROP_TEMP_ALIASES: CROP_TEMP_ALIASES,
    resolveCropTempProfile: resolveCropTempProfile,
    getEffectiveThreshold: getEffectiveThreshold,
    buildHalfDekadsFromDaily365: buildHalfDekadsFromDaily365,
    buildFallbackTempNormals: buildFallbackTempNormals,
    fetchLocationTempNormals: fetchLocationTempNormals,
    evaluateUncultivableZones: evaluateUncultivableZones,
    formatHalfDekadRangeLabel: formatHalfDekadRangeLabel,
    summarizeMonthsFromCols: summarizeMonthsFromCols,
    getSimpleGanttTempData: getSimpleGanttTempData,
    renderControlBar: renderControlBar,
    renderTableHeaderRow: renderTableHeaderRow,
    applyBodyZonesAndWarnings: applyBodyZonesAndWarnings,
    refreshAll: refreshAll,
    refreshWarnings: refreshWarnings,
    toggleEnabled: toggleEnabled,
    setMetric: setMetric,
    setScope: setScope,
    setThreshold: setThreshold,
    stepThreshold: stepThreshold,
    resetThreshold: resetThreshold,
    focusNextWarnedPlan: focusNextWarnedPlan,
    onContextChanged: onContextChanged,
    onTableRendered: onTableRendered,
    onCalendarShown: onCalendarShown
  };

  global.PassionMapTempGuide = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
