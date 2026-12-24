/**
 * 拠点の日射量（Open-Meteo 過去5年平年値）から推奨株間を計算し、
 * 栽培計画 STEP 2（基本株間）および作型カレンダー（作型別・一括反映）へ組み込むモジュール。
 */
(function (global) {
  'use strict';

  var CACHE_PREFIX = 'pmSolarNorm_v1_';
  var CACHE_TTL_MS = 60 * 86400000;
  var MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var JP_NORMALS_RAD = [8.6, 10.9, 13.1, 15.5, 17.0, 14.8, 16.2, 16.5, 12.4, 10.0, 8.4, 7.8];
  var DEFAULT_BASE_RAD = 13.5;

  var PREFECTURE_COORDS = {
    '北海道': { lat: 43.064, lng: 141.347 },
    '青森県': { lat: 40.824, lng: 140.740 },
    '岩手県': { lat: 39.704, lng: 141.153 },
    '宮城県': { lat: 38.269, lng: 140.872 },
    '秋田県': { lat: 39.719, lng: 140.102 },
    '山形県': { lat: 38.240, lng: 140.363 },
    '福島県': { lat: 37.750, lng: 140.468 },
    '茨城県': { lat: 36.342, lng: 140.447 },
    '栃木県': { lat: 36.566, lng: 139.884 },
    '群馬県': { lat: 36.391, lng: 139.060 },
    '埼玉県': { lat: 35.857, lng: 139.649 },
    '千葉県': { lat: 35.605, lng: 140.123 },
    '東京都': { lat: 35.689, lng: 139.692 },
    '神奈川県': { lat: 35.448, lng: 139.642 },
    '新潟県': { lat: 37.902, lng: 139.023 },
    '富山県': { lat: 36.695, lng: 137.211 },
    '石川県': { lat: 36.594, lng: 136.626 },
    '福井県': { lat: 36.065, lng: 136.222 },
    '山梨県': { lat: 35.664, lng: 138.568 },
    '長野県': { lat: 36.651, lng: 138.181 },
    '岐阜県': { lat: 35.391, lng: 136.722 },
    '静岡県': { lat: 34.977, lng: 138.383 },
    '愛知県': { lat: 35.180, lng: 136.907 },
    '三重県': { lat: 34.730, lng: 136.509 },
    '滋賀県': { lat: 35.004, lng: 135.869 },
    '京都府': { lat: 35.021, lng: 135.756 },
    '大阪府': { lat: 34.686, lng: 135.520 },
    '兵庫県': { lat: 34.691, lng: 135.183 },
    '奈良県': { lat: 34.685, lng: 135.833 },
    '和歌山県': { lat: 34.226, lng: 135.168 },
    '鳥取県': { lat: 35.504, lng: 134.238 },
    '島根県': { lat: 35.472, lng: 133.051 },
    '岡山県': { lat: 34.662, lng: 133.935 },
    '広島県': { lat: 34.397, lng: 132.460 },
    '山口県': { lat: 34.186, lng: 131.471 },
    '徳島県': { lat: 34.066, lng: 134.559 },
    '香川県': { lat: 34.340, lng: 134.043 },
    '愛媛県': { lat: 33.842, lng: 132.766 },
    '高知県': { lat: 33.560, lng: 133.531 },
    '福岡県': { lat: 33.606, lng: 130.418 },
    '佐賀県': { lat: 33.249, lng: 130.299 },
    '長崎県': { lat: 32.745, lng: 129.874 },
    '熊本県': { lat: 32.790, lng: 130.742 },
    '大分県': { lat: 33.238, lng: 131.613 },
    '宮崎県': { lat: 31.911, lng: 131.424 },
    '鹿児島県': { lat: 31.560, lng: 130.558 },
    '沖縄県': { lat: 26.212, lng: 127.681 }
  };

  var SEASON_PRESETS = [
    { key: 'annual', label: '通年', startMonth: 1, endMonth: 12 },
    { key: 'spring', label: '春作(3-5月)', startMonth: 3, endMonth: 5 },
    { key: 'summer', label: '夏作(6-8月)', startMonth: 6, endMonth: 8 },
    { key: 'autumn', label: '秋作(9-11月)', startMonth: 9, endMonth: 11 },
    { key: 'winter', label: '冬作(12-2月)', startMonth: 12, endMonth: 2 }
  ];

  var memNormals = {};
  var inFlightNormals = {};
  var calRefreshTimer = 0;

  var state = {
    seasonPreset: 'annual',
    startMonth: 1,
    endMonth: 12,
    transmittancePct: 100,
    transmittanceManual: false,
    baseMode: 'standard',
    baseLocation: '',
    baseRadiation: DEFAULT_BASE_RAD,
    baseSpacingCm: 30,
    baseSpacingCrop: '',
    baseSpacingManual: false,
    sensitivity: 0.5,
    minCm: '',
    maxCm: '',
    stepCm: 1,
    lastAppliedFlash: '',
    lastCalFlash: ''
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function num(v, fallback) {
    if (v === '' || v == null) return fallback;
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }

  function clamp(n, lo, hi) {
    return Math.min(hi, Math.max(lo, n));
  }

  function round1(v) {
    return Math.round(Number(v) * 10) / 10;
  }

  function parseCoordsArray(raw) {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string' && raw.trim()) {
      try {
        var p = JSON.parse(raw);
        return Array.isArray(p) ? p : [];
      } catch (e) {
        return [];
      }
    }
    return [];
  }

  function getMasterData() {
    if (typeof global.getCpMasterData_ === 'function') return global.getCpMasterData_() || null;
    return global.cpMasterData || null;
  }

  function getPlansList() {
    if (typeof global.getCpPlans_ === 'function') return global.getCpPlans_() || [];
    return Array.isArray(global.cpPlans) ? global.cpPlans : [];
  }

  function readUiVal(id, asNum) {
    if (typeof global.getCpVal === 'function') return global.getCpVal(id, asNum);
    var el = global.document && global.document.getElementById(id);
    if (!el) return asNum ? null : '';
    var v = el.value;
    if (v === 'custom') {
      var cEl = global.document.getElementById(id + '_custom');
      v = cEl ? cEl.value : '';
    }
    if (asNum) {
      var n = parseFloat(v);
      return isFinite(n) ? n : null;
    }
    return String(v || '').trim();
  }

  function lookupPrefectureCoord(prefName) {
    var p = String(prefName || '').trim();
    if (!p) return null;
    if (PREFECTURE_COORDS[p]) return PREFECTURE_COORDS[p];
    var keys = Object.keys(PREFECTURE_COORDS);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k.replace(/[都道府県]$/, '') === p.replace(/[都道府県]$/, '')) {
        return PREFECTURE_COORDS[k];
      }
    }
    return null;
  }

  function collectPolygonSources() {
    var list = [];
    var seen = {};
    var addMap = function (obj) {
      if (!obj || typeof obj !== 'object') return;
      Object.keys(obj).forEach(function (id) {
        var p = obj[id];
        if (!p || typeof p !== 'object') return;
        var key = String(p.id || id);
        if (seen[key]) return;
        seen[key] = true;
        list.push(p);
      });
    };
    addMap(global.loadedPolygons);
    addMap(global._schedInitPolygonsById);
    return list;
  }

  function coordSourceLabel(source) {
    if (source === 'pin') return '拠点ピン';
    if (source === 'viewpoint') return '視野地点';
    if (source === 'field') return '圃場重心';
    if (source === 'prefecture') return '県庁所在地(暫定)';
    return '未設定';
  }

  /**
   * 拠点名から代表緯度・経度を解決する。
   * 優先順: 拠点登録ピン -> locationDetails (マスタ解決済) -> 視野地点 -> 圃場重心 -> 県庁所在地(暫定)
   */
  function resolveLocationCoords(locName) {
    var target = String(locName || '').trim();
    if (!target) return null;

    var polys = collectPolygonSources();
    // 1. 拠点登録ピン (loadedPolygons / _schedInitPolygonsById)
    for (var i = 0; i < polys.length; i++) {
      var p = polys[i];
      if (String(p.signFunction || '').trim() !== '拠点') continue;
      var pName = String(p.name || '').trim();
      var pLoc = String(p.location || '').trim();
      if (pName !== target && pLoc !== target) continue;
      var coords = parseCoordsArray(p.coords);
      if (coords.length) {
        var lat = Number(coords[0].lat);
        var lng = Number(coords[0].lng);
        if (isFinite(lat) && isFinite(lng) && (lat !== 0 || lng !== 0)) {
          return { lat: lat, lng: lng, source: 'pin', label: coordSourceLabel('pin') };
        }
      }
    }

    // 2. マスタの locationDetails（getCultivationMaster で解決された座標）
    var master = getMasterData();
    var details = (master && Array.isArray(master.locationDetails)) ? master.locationDetails : [];
    var detail = null;
    for (var j = 0; j < details.length; j++) {
      if (details[j] && String(details[j].name || '').trim() === target) {
        detail = details[j];
        break;
      }
    }
    if (detail && detail.lat != null && detail.lng != null) {
      var dLat = Number(detail.lat);
      var dLng = Number(detail.lng);
      if (isFinite(dLat) && isFinite(dLng) && (dLat !== 0 || dLng !== 0)) {
        var src = detail.coordSource || 'pin';
        return { lat: dLat, lng: dLng, source: src, label: coordSourceLabel(src) };
      }
    }

    // 3. 視野地点 (pdlViewpoints)
    var vps = Array.isArray(global.pdlViewpoints) ? global.pdlViewpoints : [];
    for (var k = 0; k < vps.length; k++) {
      var v = vps[k];
      if (!v || String(v.location || '').trim() !== target) continue;
      var vLat = Number(v.lat);
      var vLng = Number(v.lng);
      if (isFinite(vLat) && isFinite(vLng) && (vLat !== 0 || vLng !== 0)) {
        return { lat: vLat, lng: vLng, source: 'viewpoint', label: coordSourceLabel('viewpoint') };
      }
    }

    // 4. 同拠点の圃場ポリゴン重心
    var sumLat = 0, sumLng = 0, fieldCnt = 0;
    for (var fIdx = 0; fIdx < polys.length; fIdx++) {
      var fp = polys[fIdx];
      if (!fp || fp.isMarker) continue;
      if (String(fp.signFunction || '').trim() === '拠点' || String(fp.signFunction || '').trim() === '地点') continue;
      if (String(fp.location || '').trim() !== target) continue;
      var fCoords = parseCoordsArray(fp.coords);
      if (!fCoords.length) continue;
      var cLat = 0, cLng = 0, cCnt = 0;
      for (var ptIdx = 0; ptIdx < fCoords.length; ptIdx++) {
        var pt = fCoords[ptIdx];
        var pLat = pt ? Number(pt.lat) : NaN;
        var pLng = pt ? Number(pt.lng) : NaN;
        if (isFinite(pLat) && isFinite(pLng) && (pLat !== 0 || pLng !== 0)) {
          cLat += pLat;
          cLng += pLng;
          cCnt++;
        }
      }
      if (cCnt > 0) {
        sumLat += cLat / cCnt;
        sumLng += cLng / cCnt;
        fieldCnt++;
      }
    }
    if (fieldCnt > 0) {
      return {
        lat: sumLat / fieldCnt,
        lng: sumLng / fieldCnt,
        source: 'field',
        label: coordSourceLabel('field')
      };
    }

    // 5. 都道府県庁所在地（暫定フォールバック）
    if (detail && detail.prefecture) {
      var pCoord = lookupPrefectureCoord(detail.prefecture);
      if (pCoord) {
        return {
          lat: pCoord.lat,
          lng: pCoord.lng,
          source: 'prefecture',
          label: coordSourceLabel('prefecture')
        };
      }
    }

    return null;
  }

  function lsGet(key, maxAgeMs) {
    try {
      if (!global.localStorage) return null;
      var raw = global.localStorage.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || (maxAgeMs && Date.now() - (parsed.t || 0) > maxAgeMs)) return null;
      return parsed.v || null;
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

  function doyIndex(ymdStr) {
    var m = String(ymdStr || '').match(/^\d{4}-(\d{2})-(\d{2})$/);
    if (!m) return 0;
    var mon = Number(m[1]) - 1;
    var day = Math.min(Number(m[2]), MONTH_DAYS[mon]);
    var idx = 0;
    for (var i = 0; i < mon; i++) idx += MONTH_DAYS[i];
    return idx + day - 1;
  }

  function buildMonthlyFromDaily365(daily365) {
    var monthly = new Array(12);
    var cursor = 0;
    for (var m = 0; m < 12; m++) {
      var days = MONTH_DAYS[m];
      var s = 0, c = 0;
      for (var d = 0; d < days; d++) {
        var v = daily365[cursor + d];
        if (v != null && isFinite(Number(v))) {
          s += Number(v);
          c++;
        }
      }
      monthly[m] = c ? round1(s / c) : JP_NORMALS_RAD[m];
      cursor += days;
    }
    return monthly;
  }

  function buildDaily365FromMonthly(monthly) {
    var daily = new Array(365);
    var cursor = 0;
    for (var m = 0; m < 12; m++) {
      var days = MONTH_DAYS[m];
      var val = monthly[m] != null ? Number(monthly[m]) : JP_NORMALS_RAD[m];
      for (var d = 0; d < days; d++) {
        daily[cursor + d] = round1(val);
      }
      cursor += days;
    }
    return daily;
  }

  function buildFallbackNormals(lat) {
    // 低緯度ほどわずかに日射が高く、高緯度ほどやや低い傾向の簡易補正
    var latVal = isFinite(Number(lat)) ? Number(lat) : 35.68;
    var factor = clamp(1 + (35.68 - latVal) * 0.008, 0.85, 1.15);
    var monthly = JP_NORMALS_RAD.map(function (v) { return round1(v * factor); });
    var daily = buildDaily365FromMonthly(monthly);
    var sum = monthly.reduce(function (a, b) { return a + b; }, 0);
    return {
      daily: daily,
      monthly: monthly,
      annualMean: round1(sum / 12),
      years: '標準推定',
      source: 'fallback'
    };
  }

  function tryReuseCultivationSettingCache(lat, lng) {
    try {
      var lat1 = (Math.round(Number(lat) * 10) / 10).toFixed(1);
      var lng1 = (Math.round(Number(lng) * 10) / 10).toFixed(1);
      var cached = lsGet('pmCultWx_v1_norm_' + lat1 + '_' + lng1, CACHE_TTL_MS);
      if (cached && Array.isArray(cached.r) && cached.r.length === 365 && cached.r.some(function (x) { return x != null; })) {
        var daily = cached.r.map(function (v, idx) {
          if (v != null && isFinite(Number(v))) return round1(v);
          return null;
        });
        var monthly = buildMonthlyFromDaily365(daily);
        var filledDaily = daily.map(function (v, idx) {
          if (v != null) return v;
          var c = 0;
          for (var m = 0; m < 12; m++) {
            if (idx < c + MONTH_DAYS[m]) return monthly[m];
            c += MONTH_DAYS[m];
          }
          return DEFAULT_BASE_RAD;
        });
        var sum = monthly.reduce(function (a, b) { return a + b; }, 0);
        return {
          daily: filledDaily,
          monthly: monthly,
          annualMean: round1(sum / 12),
          years: cached.years || '平年値キャッシュ',
          source: 'open-meteo-cache'
        };
      }
    } catch (e) { }
    return null;
  }

  /**
   * 指定座標の過去5年日射量平年値（MJ/㎡/日）を取得する。
   */
  async function fetchLocationSolarNormals(lat, lng, options) {
    var opts = options || {};
    var nLat = Number(lat);
    var nLng = Number(lng);
    if (!isFinite(nLat) || !isFinite(nLng)) {
      return buildFallbackNormals(35.68);
    }
    var lat2 = Math.round(nLat * 100) / 100;
    var lng2 = Math.round(nLng * 100) / 100;
    var key = CACHE_PREFIX + lat2.toFixed(2) + '_' + lng2.toFixed(2);

    if (!opts.force) {
      if (memNormals[key]) return memNormals[key];
      var lsHit = lsGet(key, CACHE_TTL_MS);
      if (lsHit && Array.isArray(lsHit.monthly) && lsHit.monthly.length === 12) {
        memNormals[key] = lsHit;
        return lsHit;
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
          '&daily=shortwave_radiation_sum&timezone=Asia%2FTokyo';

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
        if (!d || !Array.isArray(d.time) || !Array.isArray(d.shortwave_radiation_sum)) {
          throw new Error('日射量データが空です');
        }

        var sum = new Array(365).fill(0);
        var cnt = new Array(365).fill(0);
        for (var i = 0; i < d.time.length; i++) {
          var val = d.shortwave_radiation_sum[i];
          if (val == null || !isFinite(Number(val))) continue;
          var idx = doyIndex(String(d.time[i]).slice(0, 10));
          sum[idx] += Number(val);
          cnt[idx]++;
        }

        var daily365 = new Array(365);
        var validDays = 0;
        for (var j = 0; j < 365; j++) {
          var s = 0, c = 0;
          for (var offset = -7; offset <= 7; offset++) {
            var t = (j + offset + 365) % 365;
            s += sum[t];
            c += cnt[t];
          }
          if (c > 0) {
            daily365[j] = round1(s / c);
            validDays++;
          } else {
            daily365[j] = null;
          }
        }
        if (validDays < 180) throw new Error('有効日数が不足しています');

        var monthly = buildMonthlyFromDaily365(daily365);
        var filledDaily = daily365.map(function (v, idx) {
          if (v != null) return v;
          var cursor = 0;
          for (var m = 0; m < 12; m++) {
            if (idx < cursor + MONTH_DAYS[m]) return monthly[m];
            cursor += MONTH_DAYS[m];
          }
          return DEFAULT_BASE_RAD;
        });
        var mSum = monthly.reduce(function (a, b) { return a + b; }, 0);
        var result = {
          lat: lat2,
          lng: lng2,
          daily: filledDaily,
          monthly: monthly,
          annualMean: round1(mSum / 12),
          years: (y - 5) + '〜' + (y - 1) + '年',
          source: 'open-meteo'
        };
        memNormals[key] = result;
        lsSet(key, result);
        return result;
      } catch (err) {
        var reused = tryReuseCultivationSettingCache(lat2, lng2);
        if (reused) {
          memNormals[key] = reused;
          return reused;
        }
        var fb = buildFallbackNormals(lat2);
        memNormals[key] = fb;
        return fb;
      } finally {
        delete inFlightNormals[key];
      }
    })();

    inFlightNormals[key] = job;
    return job;
  }

  function getMonthDoyRange(month1To12) {
    var m0 = ((Number(month1To12) - 1) % 12 + 12) % 12;
    var start = 0;
    for (var i = 0; i < m0; i++) start += MONTH_DAYS[i];
    return { start: start, end: start + MONTH_DAYS[m0] - 1 };
  }

  /**
   * 期間（月範囲・半旬列範囲・通年）の平均外気日射量（MJ/㎡/日）を算出する。
   */
  function computePeriodSolarMean(normals, period) {
    if (!normals) return DEFAULT_BASE_RAD;
    var daily = Array.isArray(normals.daily) && normals.daily.length === 365 ? normals.daily : null;
    var monthly = Array.isArray(normals.monthly) && normals.monthly.length === 12 ? normals.monthly : JP_NORMALS_RAD;

    if (!period || period.type === 'annual') {
      if (normals.annualMean != null && isFinite(Number(normals.annualMean))) {
        return round1(normals.annualMean);
      }
      var mAvg = monthly.reduce(function (a, b) { return a + Number(b || 0); }, 0) / 12;
      return round1(mAvg);
    }

    // 半旬列範囲 { startCol, endCol } (0..107)
    if (period.startCol != null && period.endCol != null) {
      var sCol = Math.max(0, Math.floor(Number(period.startCol)));
      var eCol = Math.max(sCol, Math.floor(Number(period.endCol)));
      var sumC = 0, cntC = 0;
      for (var c = sCol; c <= eCol; c++) {
        var m0 = Math.floor(c / 6) % 12;
        var pentad = ((c % 6) + 6) % 6;
        if (daily) {
          var monthStart = getMonthDoyRange(m0 + 1).start;
          var dStart = pentad * 5;
          var dEnd = (pentad === 5) ? (MONTH_DAYS[m0] - 1) : Math.min(MONTH_DAYS[m0] - 1, dStart + 4);
          for (var d = dStart; d <= dEnd; d++) {
            var val = daily[monthStart + d];
            if (val != null && isFinite(Number(val))) {
              sumC += Number(val);
              cntC++;
            }
          }
        } else {
          sumC += Number(monthly[m0] || DEFAULT_BASE_RAD);
          cntC++;
        }
      }
      return cntC ? round1(sumC / cntC) : DEFAULT_BASE_RAD;
    }

    // 月範囲 { startMonth, endMonth } (1..12, 年またぎ対応)
    if (period.startMonth != null && period.endMonth != null) {
      var sm = clamp(Math.round(Number(period.startMonth)) || 1, 1, 12);
      var em = clamp(Math.round(Number(period.endMonth)) || 12, 1, 12);
      var months = [];
      var cur = sm;
      for (var step = 0; step < 12; step++) {
        months.push(cur);
        if (cur === em) break;
        cur = (cur % 12) + 1;
      }
      var sumM = 0, cntM = 0;
      months.forEach(function (m1) {
        if (daily) {
          var rng = getMonthDoyRange(m1);
          for (var di = rng.start; di <= rng.end; di++) {
            var dv = daily[di];
            if (dv != null && isFinite(Number(dv))) {
              sumM += Number(dv);
              cntM++;
            }
          }
        } else {
          sumM += Number(monthly[m1 - 1] || DEFAULT_BASE_RAD);
          cntM++;
        }
      });
      return cntM ? round1(sumM / cntM) : DEFAULT_BASE_RAD;
    }

    return normals.annualMean != null ? round1(normals.annualMean) : DEFAULT_BASE_RAD;
  }

  function formatColLabel(colIdx) {
    var c = Math.max(0, Math.floor(Number(colIdx) || 0));
    var month = (Math.floor(c / 6) % 12) + 1;
    var pLabel = ['上', '上', '中', '中', '下', '下'][c % 6];
    return month + '月' + pLabel;
  }

  function parseTaskCols(plan, taskType, trEl) {
    var cols = [];
    if (trEl) {
      var tds = trEl.querySelectorAll('td[data-task="' + taskType + '"]');
      tds.forEach(function (td) {
        var c = parseInt(td.dataset.colIdx, 10);
        if (isFinite(c)) cols.push(c);
      });
      if (cols.length) return cols;
    }

    var list = (plan && plan.tasks && Array.isArray(plan.tasks[taskType])) ? plan.tasks[taskType] : [];
    if (!list.length && plan && Array.isArray(plan[taskType])) {
      list = plan[taskType];
    }
    list.forEach(function (t) {
      if (t == null) return;
      if (typeof t === 'number' && isFinite(t)) {
        cols.push(Math.floor(t));
        return;
      }
      if (typeof t === 'object') {
        if (t.colIdx != null && isFinite(Number(t.colIdx))) {
          cols.push(Math.floor(Number(t.colIdx)));
          return;
        }
        var mi = parseInt(t.monthIndex, 10);
        if (!isNaN(mi)) {
          if (t.periodIndex != null || t.period != null) {
            var pi = parseInt(t.periodIndex != null ? t.periodIndex : t.period, 10) || 0;
            cols.push(mi <= 17 ? (mi * 6 + pi) : mi);
          } else {
            cols.push(mi);
          }
        }
      }
    });
    return cols;
  }

  /**
   * 計画行（または作型カレンダー塗り状態）から生育期間の半旬列範囲を抽出する。
   */
  function extractPlanGrowthPeriod(plan) {
    if (!plan) return null;
    var trEl = null;
    if (global.document && plan.id) {
      trEl = global.document.querySelector('#cpTableBody tr[data-plan-id="' + plan.id + '"]');
    }
    var planting = parseTaskCols(plan, 'planting', trEl);
    var harvesting = parseTaskCols(plan, 'harvesting', trEl);
    var sowing = parseTaskCols(plan, 'sowing', trEl);

    var startCol = null;
    var endCol = null;
    var source = '';
    if (planting.length && harvesting.length) {
      startCol = Math.min.apply(null, planting);
      endCol = Math.max.apply(null, harvesting);
      if (endCol < startCol) endCol = startCol;
      source = 'planting_harvest';
    } else if (planting.length) {
      startCol = Math.min.apply(null, planting);
      endCol = startCol + 11; // 約60日（12半旬）を推定生育期間とする
      source = 'planting_est';
    } else if (sowing.length && harvesting.length) {
      startCol = Math.min.apply(null, sowing);
      endCol = Math.max.apply(null, harvesting);
      if (endCol < startCol) endCol = startCol;
      source = 'sowing_harvest';
    } else {
      return null;
    }

    return {
      type: 'cols',
      startCol: startCol,
      endCol: endCol,
      source: source,
      label: formatColLabel(startCol) + '〜' + formatColLabel(endCol) + (source === 'planting_est' ? '(推定)' : '')
    };
  }

  function extractCalendarOverallPeriod() {
    var plans = getPlansList();
    var minCol = Infinity;
    var maxCol = -Infinity;
    plans.forEach(function (p) {
      if (!p) return;
      var gp = extractPlanGrowthPeriod(p);
      if (!gp) return;
      if (gp.startCol < minCol) minCol = gp.startCol;
      if (gp.endCol > maxCol) maxCol = gp.endCol;
    });
    if (minCol === Infinity || maxCol === -Infinity) return null;
    return {
      type: 'cols',
      startCol: minCol,
      endCol: maxCol,
      label: formatColLabel(minCol) + '〜' + formatColLabel(maxCol)
    };
  }

  function getDefaultTransmittancePct(fieldCondition) {
    var cond = String(fieldCondition || '').trim();
    var isHouse = /ハウス|施設|温室|ビニ/i.test(cond);
    if (!isHouse) return 100;
    try {
      var cs = global.PassionMapCultivationSetting;
      if (cs && typeof cs.getEnv === 'function') {
        var env = cs.getEnv();
        var rf = env && env.conditions && env.conditions.house_cold && env.conditions.house_cold.radFactor;
        if (rf != null && isFinite(Number(rf)) && Number(rf) > 0) {
          return clamp(Math.round(Number(rf)), 10, 100);
        }
      }
    } catch (e) { }
    return 70;
  }

  function resolveDefaultBaseSpacing(cropName) {
    var crop = String(cropName || '').trim();
    var master = getMasterData();
    if (crop && master && master.cropSpecs && master.cropSpecs[crop] && Number(master.cropSpecs[crop].pSpace) > 0) {
      return Number(master.cropSpecs[crop].pSpace);
    }
    var bm = global.CP_CROP_DEFAULT_BENCHMARKS;
    if (crop && bm && bm[crop] && Number(bm[crop].pSpace) > 0) {
      return Number(bm[crop].pSpace);
    }
    var cur = readUiVal('cpPlantSpacing', true);
    if (cur && cur > 0) return Number(cur);
    return 30;
  }

  /**
   * 基準株間 × 日射量比モデルで推奨株間を算出する純粋関数。
   */
  function calculateRecommendedSpacing(opts) {
    var o = opts || {};
    var baseSpacingCm = Math.max(1, num(o.baseSpacingCm, 30));
    var baseRadiation = Math.max(1.0, num(o.baseRadiation, DEFAULT_BASE_RAD));
    var targetRadiation = Math.max(1.0, num(o.targetRadiation, baseRadiation));
    var transmittancePct = clamp(num(o.transmittancePct, 100), 10, 100);
    var baseTransmittancePct = clamp(num(o.baseTransmittancePct, 100), 10, 100);
    var sensitivity = clamp(num(o.sensitivity, 0.5), 0.1, 1.5);
    var stepCm = Math.max(0.5, num(o.stepCm, 1));

    var effectiveRad = Math.max(1.0, targetRadiation * (transmittancePct / 100));
    var baseEffRad = Math.max(1.0, baseRadiation * (baseTransmittancePct / 100));
    var solarRatio = effectiveRad / baseEffRad;
    var solarDiffPct = round1((solarRatio - 1) * 100);

    var rawSpacingCm = baseSpacingCm * Math.pow(baseEffRad / effectiveRad, sensitivity);
    var autoMin = Math.max(3, Math.round(baseSpacingCm * 0.7));
    var autoMax = Math.max(autoMin + 1, Math.round(baseSpacingCm * 1.5));
    var minCm = (o.minCm !== '' && o.minCm != null && isFinite(Number(o.minCm))) ? Math.max(1, Number(o.minCm)) : autoMin;
    var maxCm = (o.maxCm !== '' && o.maxCm != null && isFinite(Number(o.maxCm))) ? Math.max(minCm + 0.5, Number(o.maxCm)) : autoMax;

    var clampedCm = clamp(rawSpacingCm, minCm, maxCm);
    var clamped = Math.abs(clampedCm - rawSpacingCm) > 1e-6;
    var stepped = Math.round(clampedCm / stepCm) * stepCm;
    if (stepped < minCm) stepped = Math.ceil(minCm / stepCm) * stepCm;
    if (stepped > maxCm) stepped = Math.floor(maxCm / stepCm) * stepCm;
    if (stepped < minCm || stepped > maxCm) stepped = clamp(stepped, minCm, maxCm);
    var recommendedCm = Math.max(1, round1(stepped));

    var deltaCm = round1(recommendedCm - baseSpacingCm);
    var deltaPct = round1(((recommendedCm - baseSpacingCm) / baseSpacingCm) * 100);

    var ridgeCm = num(o.ridgeSpacingCm, 0);
    var rows = num(o.rows, 0);
    var densityPer10a = null;
    var baseDensityPer10a = null;
    if (ridgeCm > 0 && rows > 0) {
      var ridgeM = ridgeCm / 100;
      densityPer10a = Math.floor(1000 / ((ridgeM / rows) * (recommendedCm / 100)));
      baseDensityPer10a = Math.floor(1000 / ((ridgeM / rows) * (baseSpacingCm / 100)));
    }

    var judgment = 'standard';
    var reasonText = '基準並みの標準株間が適正';
    if (deltaCm >= 2) {
      judgment = 'wide';
      reasonText = '有効日射が少なめのため疎植を推奨（受光・徒長対策）';
    } else if (deltaCm <= -2) {
      judgment = 'narrow';
      reasonText = '有効日射が豊富なためやや密植が可能（増収期待）';
    }

    return {
      baseSpacingCm: baseSpacingCm,
      recommendedCm: recommendedCm,
      rawSpacingCm: round1(rawSpacingCm),
      clamped: clamped,
      effectiveRad: round1(effectiveRad),
      baseEffRad: round1(baseEffRad),
      solarRatio: Math.round(solarRatio * 1000) / 1000,
      solarDiffPct: solarDiffPct,
      deltaCm: deltaCm,
      deltaPct: deltaPct,
      densityPer10a: densityPer10a,
      baseDensityPer10a: baseDensityPer10a,
      minCm: minCm,
      maxCm: maxCm,
      judgment: judgment,
      reasonText: reasonText
    };
  }

  function getActivePeriodObj() {
    if (state.seasonPreset === 'calendar') {
      var calP = extractCalendarOverallPeriod();
      if (calP) return calP;
    }
    if (state.seasonPreset === 'annual') {
      return { type: 'annual', label: '通年（1〜12月）' };
    }
    return {
      type: 'months',
      startMonth: state.startMonth,
      endMonth: state.endMonth,
      label: state.startMonth + '〜' + state.endMonth + '月'
    };
  }

  function syncStateFromContext() {
    var crop = readUiVal('cpCrop');
    var cond = readUiVal('cpFieldCondition') || '露地';
    if (!state.transmittanceManual) {
      state.transmittancePct = getDefaultTransmittancePct(cond);
    }
    if (!state.baseSpacingManual || (crop && state.baseSpacingCrop !== crop)) {
      state.baseSpacingCm = resolveDefaultBaseSpacing(crop);
      state.baseSpacingCrop = crop;
      state.baseSpacingManual = false;
    }
    if (state.baseMode === 'location' && !state.baseLocation) {
      var master = getMasterData();
      var locs = (master && Array.isArray(master.locations)) ? master.locations : [];
      var curLoc = readUiVal('cpLocation');
      var other = locs.find(function (l) { return l && l !== curLoc; });
      state.baseLocation = other || locs[0] || '';
    }
  }

  function buildMonthBarsHtml(monthly, period) {
    if (!Array.isArray(monthly) || monthly.length !== 12) return '';
    var activeSet = {};
    if (!period || period.type === 'annual') {
      for (var i = 1; i <= 12; i++) activeSet[i] = true;
    } else if (period.type === 'months') {
      var c = period.startMonth;
      for (var s = 0; s < 12; s++) {
        activeSet[c] = true;
        if (c === period.endMonth) break;
        c = (c % 12) + 1;
      }
    } else if (period.type === 'cols') {
      for (var col = period.startCol; col <= period.endCol; col++) {
        activeSet[(Math.floor(col / 6) % 12) + 1] = true;
      }
    }
    var maxVal = Math.max.apply(null, monthly.concat([18]));
    var html = '<div class="cp-solar-bars" aria-label="月別日射量">';
    for (var m = 0; m < 12; m++) {
      var v = Number(monthly[m] || 0);
      var pct = Math.max(12, Math.round((v / maxVal) * 100));
      var active = !!activeSet[m + 1];
      html += '<div class="cp-solar-bar-col' + (active ? ' is-active' : '') + '" title="' + (m + 1) + '月: ' + v.toFixed(1) + ' MJ/㎡/日">' +
        '<div class="cp-solar-bar-val">' + v.toFixed(1) + '</div>' +
        '<div class="cp-solar-bar-track"><div class="cp-solar-bar-fill" style="height:' + pct + '%"></div></div>' +
        '<div class="cp-solar-bar-lbl">' + (m + 1) + '</div>' +
        '</div>';
    }
    html += '</div>';
    return html;
  }

  function formatSigned(val, unit) {
    var n = Number(val);
    if (!isFinite(n)) return '-';
    var prefix = n > 0 ? '+' : '';
    return prefix + n + (unit || '');
  }

  function applySpacingToStep2(cm) {
    var val = Number(cm);
    if (!isFinite(val) || val <= 0) return;
    if (typeof global.setCpVal === 'function') {
      global.setCpVal('cpPlantSpacing', val);
    }
    if (typeof global.calcCp === 'function') {
      global.calcCp();
    }
    state.lastAppliedFlash = '✓ 基本株間に ' + val + 'cm を反映しました';
    renderStep2Panel();
    setTimeout(function () {
      state.lastAppliedFlash = '';
      var el = global.document && global.document.getElementById('cpSolarAppliedToast');
      if (el) el.style.display = 'none';
    }, 2500);
  }

  async function resolveBaseSolarForPeriod(period, forceRefresh) {
    if (state.baseMode === 'location' && state.baseLocation) {
      var bCoord = resolveLocationCoords(state.baseLocation);
      if (bCoord) {
        var bNorm = await fetchLocationSolarNormals(bCoord.lat, bCoord.lng, { force: !!forceRefresh });
        var bRad = computePeriodSolarMean(bNorm, period);
        return { rad: bRad, label: state.baseLocation + ' (' + bRad.toFixed(1) + ' MJ)', coord: bCoord, normals: bNorm };
      }
    }
    var stdRad = Math.max(1.0, num(state.baseRadiation, DEFAULT_BASE_RAD));
    return { rad: stdRad, label: '標準 (' + stdRad.toFixed(1) + ' MJ)', coord: null, normals: null };
  }

  var step2RenderSeq = 0;

  async function renderStep2Panel(options) {
    var container = global.document && global.document.getElementById('cpSolarSpacingCard');
    if (!container) return;
    var seq = ++step2RenderSeq;
    var opts = options || {};
    syncStateFromContext();

    var locName = readUiVal('cpLocation');
    var cropName = readUiVal('cpCrop');
    var condName = readUiVal('cpFieldCondition') || '露地';
    var ridgeCm = readUiVal('cpRidgeSpacing', true) || 150;
    var rows = readUiVal('cpRows', true) || 1;
    var curSpacing = readUiVal('cpPlantSpacing', true);
    var calOverall = extractCalendarOverallPeriod();

    if (!locName) {
      container.innerHTML =
        '<div class="cp-solar-header">' +
        '<span class="cp-solar-title">☀️ 拠点の日射量から株間を推奨</span>' +
        '</div>' +
        '<div class="cp-solar-empty">STEP 1 で「拠点」を選択すると、その地点の日射量から最適な株間を計算します。</div>';
      return;
    }

    var coord = resolveLocationCoords(locName);
    if (!coord) {
      container.innerHTML =
        '<div class="cp-solar-header">' +
        '<span class="cp-solar-title">☀️ 拠点の日射量から株間を推奨（' + esc(locName) + '）</span>' +
        '</div>' +
        '<div class="cp-solar-warn">' +
        '<div>⚠️ 拠点「' + esc(locName) + '」の位置座標が見つかりません。</div>' +
        '<div style="font-size:11px;margin-top:4px;color:#5d4037;">マップの「＋ 拠点登録」から拠点ピンを登録するか、拠点管理で都道府県を設定すると日射量を取得できます。</div>' +
        '</div>';
      return;
    }

    // まだキャッシュが無い場合は読み込み中プレースホルダを出す
    var lat2 = (Math.round(coord.lat * 100) / 100).toFixed(2);
    var lng2 = (Math.round(coord.lng * 100) / 100).toFixed(2);
    var cacheKey = CACHE_PREFIX + lat2 + '_' + lng2;
    if (!memNormals[cacheKey] && !lsGet(cacheKey, CACHE_TTL_MS)) {
      container.innerHTML =
        '<div class="cp-solar-header">' +
        '<span class="cp-solar-title">☀️ 拠点の日射量から株間を推奨（' + esc(locName) + '）</span>' +
        '<span class="cp-solar-badge cp-solar-badge--' + esc(coord.source) + '">' + esc(coord.label) + '</span>' +
        '</div>' +
        '<div class="cp-solar-loading">☀️ Open-Meteo から過去5年の日射量データを取得中...</div>';
    }

    var period = getActivePeriodObj();
    var targetNormals = await fetchLocationSolarNormals(coord.lat, coord.lng, { force: !!opts.force });
    var baseInfo = await resolveBaseSolarForPeriod(period, !!opts.force);
    if (seq !== step2RenderSeq) return;

    var targetOutRad = computePeriodSolarMean(targetNormals, period);
    var res = calculateRecommendedSpacing({
      baseSpacingCm: state.baseSpacingCm,
      baseRadiation: baseInfo.rad,
      targetRadiation: targetOutRad,
      transmittancePct: state.transmittancePct,
      baseTransmittancePct: state.baseMode === 'location' ? state.transmittancePct : 100,
      sensitivity: state.sensitivity,
      minCm: state.minCm,
      maxCm: state.maxCm,
      stepCm: state.stepCm,
      ridgeSpacingCm: ridgeCm,
      rows: rows
    });

    var master = getMasterData();
    var allLocs = (master && Array.isArray(master.locations)) ? master.locations : [];
    var dataSrcBadge = targetNormals.source === 'fallback'
      ? '<span class="cp-solar-badge cp-solar-badge--warn">標準推定値</span>'
      : '<span class="cp-solar-badge cp-solar-badge--ok">' + esc(targetNormals.years || '5年平年値') + '</span>';

    var presetBtnsHtml = SEASON_PRESETS.map(function (sp) {
      var active = state.seasonPreset === sp.key ? ' is-active' : '';
      return '<button type="button" class="cp-solar-chip' + active + '" onclick="window.PassionMapSolarSpacing.setPreset(\'' + sp.key + '\')">' + esc(sp.label) + '</button>';
    }).join('');
    if (calOverall) {
      presetBtnsHtml += '<button type="button" class="cp-solar-chip' + (state.seasonPreset === 'calendar' ? ' is-active' : '') +
        '" onclick="window.PassionMapSolarSpacing.setPreset(\'calendar\')" title="' + esc(calOverall.label) + '">📅 カレンダー作期</button>';
    }

    var monthOpts = function (selected) {
      var out = '';
      for (var m = 1; m <= 12; m++) {
        out += '<option value="' + m + '"' + (Number(selected) === m ? ' selected' : '') + '>' + m + '月</option>';
      }
      return out;
    };

    var locCompareOpts = allLocs.map(function (l) {
      return '<option value="' + esc(l) + '"' + (state.baseLocation === l ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');

    var diffBadgeCls = res.judgment === 'wide' ? 'is-wide' : (res.judgment === 'narrow' ? 'is-narrow' : 'is-std');
    var densityText = res.densityPer10a != null
      ? '栽植密度: 約 <b>' + res.densityPer10a.toLocaleString() + '</b> 株/10a' +
        (res.baseDensityPer10a != null ? '（基準 ' + res.baseDensityPer10a.toLocaleString() + '株）' : '')
      : '';
    var curMatchText = (curSpacing && Math.abs(curSpacing - res.recommendedCm) < 0.1)
      ? '<span class="cp-solar-match-tag">現在値と一致</span>'
      : (curSpacing ? '<span class="cp-solar-cur-tag">現在 ' + curSpacing + 'cm</span>' : '');

    container.innerHTML =
      '<div class="cp-solar-header">' +
      '  <div class="cp-solar-title-wrap">' +
      '    <span class="cp-solar-title">☀️ 日射量から推奨株間を計算</span>' +
      '    <span class="cp-solar-loc-tag">📍 ' + esc(locName) + '</span>' +
      '    <span class="cp-solar-badge cp-solar-badge--' + esc(coord.source) + '" title="' + coord.lat.toFixed(4) + ', ' + coord.lng.toFixed(4) + '">' + esc(coord.label) + '</span>' +
      '    ' + dataSrcBadge +
      '  </div>' +
      '  <button type="button" class="cp-btn-manage" onclick="window.PassionMapSolarSpacing.renderStep2Panel({force:true})" title="日射量データを再取得">↻ 更新</button>' +
      '</div>' +

      '<div class="cp-solar-controls">' +
      '  <div class="cp-solar-ctrl-row">' +
      '    <span class="cp-solar-ctrl-label">集計期間</span>' +
      '    <div class="cp-solar-chips">' + presetBtnsHtml + '</div>' +
      '  </div>' +
      '  <div class="cp-solar-ctrl-grid">' +
      '    <label class="cp-solar-mini-field"><span>月範囲</span>' +
      '      <div style="display:flex;align-items:center;gap:4px;">' +
      '        <select class="cp-solar-input" onchange="window.PassionMapSolarSpacing.setMonthRange(this.value, null)">' + monthOpts(state.startMonth) + '</select>' +
      '        <span>〜</span>' +
      '        <select class="cp-solar-input" onchange="window.PassionMapSolarSpacing.setMonthRange(null, this.value)">' + monthOpts(state.endMonth) + '</select>' +
      '      </div>' +
      '    </label>' +
      '    <label class="cp-solar-mini-field"><span>透過率 (' + esc(condName) + ')</span>' +
      '      <div style="display:flex;align-items:center;gap:4px;">' +
      '        <input type="number" class="cp-solar-input" min="10" max="100" step="5" value="' + state.transmittancePct + '" onchange="window.PassionMapSolarSpacing.setTransmittance(this.value)">' +
      '        <span style="font-size:11px;color:#666;">%</span>' +
      '      </div>' +
      '    </label>' +
      '    <label class="cp-solar-mini-field"><span>基準株間 (' + esc(cropName || '標準') + ')</span>' +
      '      <div style="display:flex;align-items:center;gap:4px;">' +
      '        <input type="number" class="cp-solar-input" min="1" max="300" step="1" value="' + state.baseSpacingCm + '" onchange="window.PassionMapSolarSpacing.setBaseSpacing(this.value)">' +
      '        <span style="font-size:11px;color:#666;">cm</span>' +
      '      </div>' +
      '    </label>' +
      '    <label class="cp-solar-mini-field"><span>比較基準</span>' +
      '      <select class="cp-solar-input" onchange="window.PassionMapSolarSpacing.setBaseMode(this.value)">' +
      '        <option value="standard"' + (state.baseMode === 'standard' ? ' selected' : '') + '>標準日射 (' + num(state.baseRadiation, DEFAULT_BASE_RAD) + ' MJ)</option>' +
      '        <option value="location"' + (state.baseMode === 'location' ? ' selected' : '') + '>別拠点と比較</option>' +
      '      </select>' +
      '    </label>' +
      (state.baseMode === 'location'
        ? '<label class="cp-solar-mini-field"><span>基準拠点</span>' +
          '  <select class="cp-solar-input" onchange="window.PassionMapSolarSpacing.setBaseLocation(this.value)">' +
          (locCompareOpts || '<option value="">拠点なし</option>') +
          '  </select>' +
          '</label>'
        : '') +
      '  </div>' +
      '</div>' +

      '<div class="cp-solar-result-box">' +
      '  <div class="cp-solar-metrics">' +
      '    <div class="cp-solar-metric">' +
      '      <div class="cp-solar-metric-lbl">対象期間の平均日射 (' + esc(period.label) + ')</div>' +
      '      <div class="cp-solar-metric-val">外気 <b>' + targetOutRad.toFixed(1) + '</b> → 有効 <b>' + res.effectiveRad.toFixed(1) + '</b> <small>MJ/㎡/日</small></div>' +
      '      <div class="cp-solar-metric-sub">比較基準 ' + esc(baseInfo.label) + ' 比: <b>' + formatSigned(res.solarDiffPct, '%') + '</b></div>' +
      '    </div>' +
      '    <div class="cp-solar-rec-panel">' +
      '      <div class="cp-solar-rec-main">' +
      '        <span class="cp-solar-rec-label">推奨株間</span>' +
      '        <span class="cp-solar-rec-num">' + res.recommendedCm + '<small>cm</small></span>' +
      '        <span class="cp-solar-delta ' + diffBadgeCls + '">' + formatSigned(res.deltaCm, 'cm') + ' (' + formatSigned(res.deltaPct, '%') + ')</span>' +
      '        ' + curMatchText +
      '      </div>' +
      '      <div class="cp-solar-rec-reason">' + esc(res.reasonText) + (densityText ? ' ｜ ' + densityText : '') + '</div>' +
      '      <div class="cp-solar-rec-actions">' +
      '        <button type="button" class="cp-solar-apply-btn" onclick="window.PassionMapSolarSpacing.applyRecommendedToStep2(' + res.recommendedCm + ')">✓ 推奨株間 (' + res.recommendedCm + 'cm) を反映</button>' +
      '        <span id="cpSolarAppliedToast" class="cp-solar-toast" style="' + (state.lastAppliedFlash ? '' : 'display:none;') + '">' + esc(state.lastAppliedFlash) + '</span>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      buildMonthBarsHtml(targetNormals.monthly, period) +
      '</div>' +

      '<details class="cp-solar-adv">' +
      '  <summary>⚙️ 計算パラメータ詳細（感度 α=' + state.sensitivity + '・上下限 ' + res.minCm + '〜' + res.maxCm + 'cm・刻み ' + state.stepCm + 'cm）</summary>' +
      '  <div class="cp-solar-adv-grid">' +
      '    <label class="cp-solar-mini-field"><span>感度係数 α</span>' +
      '      <select class="cp-solar-input" onchange="window.PassionMapSolarSpacing.setDetailParam(\'sensitivity\', this.value)">' +
      '        <option value="0.35"' + (state.sensitivity === 0.35 ? ' selected' : '') + '>0.35（控えめ）</option>' +
      '        <option value="0.5"' + (state.sensitivity === 0.5 ? ' selected' : '') + '>0.50（標準）</option>' +
      '        <option value="0.75"' + (state.sensitivity === 0.75 ? ' selected' : '') + '>0.75（強め）</option>' +
      '        <option value="1"' + (state.sensitivity === 1 ? ' selected' : '') + '>1.00（面積比例）</option>' +
      '      </select>' +
      '    </label>' +
      '    <label class="cp-solar-mini-field"><span>下限 (cm)</span>' +
      '      <input type="number" class="cp-solar-input" placeholder="' + res.minCm + '" value="' + esc(state.minCm) + '" onchange="window.PassionMapSolarSpacing.setDetailParam(\'minCm\', this.value)">' +
      '    </label>' +
      '    <label class="cp-solar-mini-field"><span>上限 (cm)</span>' +
      '      <input type="number" class="cp-solar-input" placeholder="' + res.maxCm + '" value="' + esc(state.maxCm) + '" onchange="window.PassionMapSolarSpacing.setDetailParam(\'maxCm\', this.value)">' +
      '    </label>' +
      '    <label class="cp-solar-mini-field"><span>丸め刻み</span>' +
      '      <select class="cp-solar-input" onchange="window.PassionMapSolarSpacing.setDetailParam(\'stepCm\', this.value)">' +
      '        <option value="1"' + (state.stepCm === 1 ? ' selected' : '') + '>1 cm</option>' +
      '        <option value="2.5"' + (state.stepCm === 2.5 ? ' selected' : '') + '>2.5 cm</option>' +
      '        <option value="5"' + (state.stepCm === 5 ? ' selected' : '') + '>5 cm</option>' +
      '      </select>' +
      '    </label>' +
      (state.baseMode === 'standard'
        ? '<label class="cp-solar-mini-field"><span>基準日射 (MJ/㎡)</span>' +
          '  <input type="number" class="cp-solar-input" min="3" max="30" step="0.5" value="' + state.baseRadiation + '" onchange="window.PassionMapSolarSpacing.setDetailParam(\'baseRadiation\', this.value)">' +
          '</label>'
        : '') +
      '  </div>' +
      '  <div class="cp-solar-formula">計算式: 推奨株間 = 基準株間(' + res.baseSpacingCm + 'cm) × (基準有効日射 ' + res.baseEffRad + ' ÷ 対象有効日射 ' + res.effectiveRad + ') ^ ' + state.sensitivity + ' → 生値 ' + res.rawSpacingCm + 'cm' + (res.clamped ? '（上下限補正）' : '') + '</div>' +
      '</details>';
  }

  var calRenderSeq = 0;

  async function refreshCalendarPanel(options) {
    var container = global.document && global.document.getElementById('cpSolarCalPanel');
    if (!container) return;
    var seq = ++calRenderSeq;
    var opts = options || {};
    syncStateFromContext();

    var locName = readUiVal('cpLocation');
    var plans = (getPlansList() || []).filter(function (p) {
      return p && String(p.variety || '').trim() !== '';
    });

    if (!locName) {
      container.innerHTML = '<div class="cp-solar-empty">基本設定で「拠点」を選択すると、拠点の日射量に基づく作型別推奨株間を確認できます。</div>';
      return;
    }

    var coord = resolveLocationCoords(locName);
    if (!coord) {
      container.innerHTML = '<div class="cp-solar-warn">⚠️ 拠点「' + esc(locName) + '」の座標が見つかりません（マップの拠点ピン登録または都道府県設定が必要です）。</div>';
      return;
    }

    var normals = await fetchLocationSolarNormals(coord.lat, coord.lng, { force: !!opts.force });
    if (seq !== calRenderSeq) return;

    if (!plans.length) {
      container.innerHTML =
        '<div class="cp-solar-cal-head">' +
        '  <span>📍 <b>' + esc(locName) + '</b>（' + esc(coord.label) + ' / 年平均 ' + normals.annualMean + ' MJ/㎡/日）</span>' +
        '</div>' +
        '<div class="cp-solar-empty">品種カードを追加して定植・収穫を塗ると、作型ごとの生育期間日射量から推奨株間を算出します。</div>';
      return;
    }

    var activeCrop = readUiVal('cpCrop');
    var baseGlobalSpacing = readUiVal('cpPlantSpacing', true) || state.baseSpacingCm || 30;
    var rowsHtml = '';
    var calRecommendations = [];
    var usedBaseSpacings = {};

    for (var i = 0; i < plans.length; i++) {
      var plan = plans[i];
      var gp = extractPlanGrowthPeriod(plan);
      var periodObj = gp || { type: 'annual', label: '未塗（通年平均）' };
      var outRad = computePeriodSolarMean(normals, periodObj);
      var cond = plan.fieldCondition || readUiVal('cpFieldCondition') || '露地';
      var trans = state.transmittanceManual ? state.transmittancePct : getDefaultTransmittancePct(cond);
      var planCrop = String(plan.crop || activeCrop || '').trim();
      var cropBase = (state.baseSpacingManual && (!planCrop || planCrop === activeCrop))
        ? state.baseSpacingCm
        : resolveDefaultBaseSpacing(planCrop);
      usedBaseSpacings[String(cropBase)] = true;
      var baseRad = DEFAULT_BASE_RAD;
      var baseLabel = '標準';
      if (state.baseMode === 'location' && state.baseLocation) {
        var bc = resolveLocationCoords(state.baseLocation);
        if (bc) {
          var bn = await fetchLocationSolarNormals(bc.lat, bc.lng, { force: !!opts.force });
          baseRad = computePeriodSolarMean(bn, periodObj);
          baseLabel = state.baseLocation;
        }
      } else {
        baseRad = num(state.baseRadiation, DEFAULT_BASE_RAD);
      }
      if (seq !== calRenderSeq) return;

      var calc = calculateRecommendedSpacing({
        baseSpacingCm: cropBase,
        baseRadiation: baseRad,
        targetRadiation: outRad,
        transmittancePct: trans,
        baseTransmittancePct: state.baseMode === 'location' ? trans : 100,
        sensitivity: state.sensitivity,
        minCm: state.minCm,
        maxCm: state.maxCm,
        stepCm: state.stepCm,
        ridgeSpacingCm: plan.rSpace || readUiVal('cpRidgeSpacing', true) || 150,
        rows: plan.rows || readUiVal('cpRows', true) || 1
      });

      calRecommendations.push({ planId: plan.id, recommendedCm: calc.recommendedCm });
      var cropParamPSpace = (typeof global.getCpCropParam_ === 'function' && planCrop)
        ? global.getCpCropParam_(planCrop, 'pSpace')
        : 0;
      var curP = num(plan.pSpace, cropParamPSpace > 0 ? cropParamPSpace : baseGlobalSpacing);
      var curDeltaCm = round1(calc.recommendedCm - curP);
      var diffCls = curDeltaCm >= 2 ? 'is-wide' : (curDeltaCm <= -2 ? 'is-narrow' : 'is-std');
      var customBadge = plan.pSpaceCustom ? '<span class="cp-solar-custom-tag">個別</span>' : '';
      var isSame = Math.abs(curP - calc.recommendedCm) < 0.1;

      rowsHtml +=
        '<tr>' +
        '  <td><b>' + esc(plan.variety) + '</b><div style="font-size:10px;color:#666;">' + esc(plan.crop || '') + ' / ' + esc(cond) + ' (' + trans + '%)</div></td>' +
        '  <td>' + esc(periodObj.label) + '</td>' +
        '  <td><b>' + calc.effectiveRad.toFixed(1) + '</b> <small>MJ</small><div style="font-size:10px;color:#666;">外気' + outRad.toFixed(1) + ' / ' + esc(baseLabel) + '比 ' + formatSigned(calc.solarDiffPct, '%') + '</div></td>' +
        '  <td><b>' + curP + 'cm</b> ' + customBadge + '</td>' +
        '  <td><span class="cp-solar-delta ' + diffCls + '" title="基準株間 ' + cropBase + 'cm に対して ' + formatSigned(calc.deltaCm, 'cm') + '"><b>' + calc.recommendedCm + 'cm</b> (' + formatSigned(curDeltaCm, 'cm') + ')</span>' +
        (calc.densityPer10a != null ? '<div style="font-size:10px;color:#666;">' + calc.densityPer10a.toLocaleString() + ' 株/10a</div>' : '') +
        '  </td>' +
        '  <td style="white-space:nowrap;">' +
        '    <button type="button" class="cp-solar-row-btn" onclick="window.PassionMapSolarSpacing.applyRecommendedSpacingToPlan(\'' + esc(plan.id) + '\', ' + calc.recommendedCm + ')"' + (isSame ? ' disabled' : '') + '>' + (isSame ? '一致済' : '反映') + '</button>' +
        (plan.pSpaceCustom
          ? ' <button type="button" class="cp-solar-row-reset" onclick="window.PassionMapSolarSpacing.resetPlanSpacingToGlobal(\'' + esc(plan.id) + '\')" title="共通株間に戻す">戻す</button>'
          : '') +
        '  </td>' +
        '</tr>';
    }

    var baseSpacingKeys = Object.keys(usedBaseSpacings);
    var headerBaseText = baseSpacingKeys.length === 1 ? (baseSpacingKeys[0] + 'cm') : '作物別基準';

    container.innerHTML =
      '<div class="cp-solar-cal-head">' +
      '  <div class="cp-solar-cal-meta">' +
      '    <span>📍 <b>' + esc(locName) + '</b> <span class="cp-solar-badge cp-solar-badge--' + esc(coord.source) + '">' + esc(coord.label) + '</span></span>' +
      '    <span>基準株間: <b>' + esc(headerBaseText) + '</b> / 感度 α=' + state.sensitivity + '</span>' +
      (state.lastCalFlash ? '<span class="cp-solar-toast">' + esc(state.lastCalFlash) + '</span>' : '') +
      '  </div>' +
      '  <div style="display:flex;gap:6px;flex-wrap:wrap;">' +
      '    <button type="button" class="cp-solar-apply-btn" style="padding:4px 10px;font-size:11px;" onclick="window.PassionMapSolarSpacing.applyRecommendedSpacingToAllPlans()">✨ 全作型へ一括反映</button>' +
      '    <button type="button" class="cp-btn-manage" onclick="window.PassionMapSolarSpacing.refreshCalendarPanel({force:true})">↻ 更新</button>' +
      '  </div>' +
      '</div>' +
      '<div class="cp-solar-table-wrap">' +
      '  <table class="cp-solar-table">' +
      '    <thead><tr><th>品種・条件</th><th>生育期間</th><th>有効日射</th><th>現在株間</th><th>推奨株間</th><th>操作</th></tr></thead>' +
      '    <tbody>' + rowsHtml + '</tbody>' +
      '  </table>' +
      '</div>';

    container._lastRecommendations = calRecommendations;
  }

  function applySpacingUpdateToPlan(plan, nextSpacingCm, isCustom) {
    plan.pSpace = nextSpacingCm;
    plan.pSpaceCustom = !!isCustom;
    if (typeof global.updateRowCalculations === 'function') {
      global.updateRowCalculations(plan.id);
    }
  }

  function finalizeCalendarSpacingMutation(flashText) {
    if (typeof global.updateCpCellsText === 'function') global.updateCpCellsText();
    if (typeof global.refreshCpHarvestChart === 'function') global.refreshCpHarvestChart();
    if (typeof global.refreshCpPlanLeftSummary === 'function') global.refreshCpPlanLeftSummary();
    if (!global.cpBulkPlanLoadInProgress && typeof global.pushCpEditHistoryDebounced === 'function') {
      global.pushCpEditHistoryDebounced(400);
    }
    state.lastCalFlash = flashText || '';
    refreshCalendarPanel();
    if (flashText) {
      setTimeout(function () {
        state.lastCalFlash = '';
      }, 2500);
    }
  }

  function applyRecommendedSpacingToPlan(planId, recommendedCm) {
    var plans = getPlansList();
    var plan = plans.find(function (p) { return p && String(p.id) === String(planId); });
    if (!plan) return false;
    var val = Number(recommendedCm);
    if (!isFinite(val) || val <= 0) return false;
    applySpacingUpdateToPlan(plan, val, true);
    finalizeCalendarSpacingMutation('✓ 「' + (plan.variety || '') + '」の株間を ' + val + 'cm に設定しました');
    return true;
  }

  function resetPlanSpacingToGlobal(planId) {
    var plans = getPlansList();
    var plan = plans.find(function (p) { return p && String(p.id) === String(planId); });
    if (!plan) return false;
    var cropPSpace = typeof global.getCpCropParam_ === 'function'
      ? global.getCpCropParam_(plan.crop, 'pSpace') : readUiVal('cpPlantSpacing', true);
    var globalPSpace = cropPSpace || resolveDefaultBaseSpacing(plan.crop || readUiVal('cpCrop')) || 30;
    applySpacingUpdateToPlan(plan, globalPSpace, false);
    finalizeCalendarSpacingMutation('✓ 「' + (plan.variety || '') + '」を共通株間 (' + globalPSpace + 'cm) に戻しました');
    return true;
  }

  function applyRecommendedSpacingToAllPlans() {
    var container = global.document && global.document.getElementById('cpSolarCalPanel');
    var recs = (container && Array.isArray(container._lastRecommendations)) ? container._lastRecommendations : [];
    if (!recs.length) return false;
    var plans = getPlansList();
    var count = 0;
    recs.forEach(function (item) {
      var plan = plans.find(function (p) { return p && String(p.id) === String(item.planId); });
      if (plan && item.recommendedCm > 0) {
        applySpacingUpdateToPlan(plan, item.recommendedCm, true);
        count++;
      }
    });
    if (count > 0) {
      finalizeCalendarSpacingMutation('✓ ' + count + '件の作型に推奨株間を一括反映しました');
      return true;
    }
    return false;
  }

  function setPreset(key) {
    var hit = SEASON_PRESETS.find(function (p) { return p.key === key; });
    state.seasonPreset = key;
    if (hit) {
      state.startMonth = hit.startMonth;
      state.endMonth = hit.endMonth;
    }
    renderStep2Panel();
  }

  function setMonthRange(startM, endM) {
    if (startM != null && startM !== '') state.startMonth = clamp(Number(startM) || 1, 1, 12);
    if (endM != null && endM !== '') state.endMonth = clamp(Number(endM) || 12, 1, 12);
    state.seasonPreset = 'custom';
    renderStep2Panel();
  }

  function setTransmittance(val) {
    var n = Number(val);
    if (!isFinite(n)) return;
    state.transmittancePct = clamp(Math.round(n), 10, 100);
    state.transmittanceManual = true;
    renderStep2Panel();
    scheduleCalendarRefresh();
  }

  function setBaseSpacing(val) {
    var n = Number(val);
    if (!isFinite(n) || n <= 0) return;
    state.baseSpacingCm = round1(n);
    state.baseSpacingManual = true;
    renderStep2Panel();
    scheduleCalendarRefresh();
  }

  function setBaseMode(mode) {
    state.baseMode = (mode === 'location') ? 'location' : 'standard';
    if (state.baseMode === 'location' && !state.baseLocation) {
      var master = getMasterData();
      var locs = (master && Array.isArray(master.locations)) ? master.locations : [];
      var curLoc = readUiVal('cpLocation');
      state.baseLocation = locs.find(function (l) { return l && l !== curLoc; }) || locs[0] || '';
    }
    renderStep2Panel();
    scheduleCalendarRefresh();
  }

  function setBaseLocation(locName) {
    state.baseLocation = String(locName || '').trim();
    renderStep2Panel();
    scheduleCalendarRefresh();
  }

  function setDetailParam(key, value) {
    if (key === 'sensitivity') {
      state.sensitivity = clamp(Number(value) || 0.5, 0.1, 1.5);
    } else if (key === 'stepCm') {
      state.stepCm = Math.max(0.5, Number(value) || 1);
    } else if (key === 'baseRadiation') {
      state.baseRadiation = clamp(Number(value) || DEFAULT_BASE_RAD, 3, 30);
    } else if (key === 'minCm') {
      state.minCm = String(value || '').trim() === '' ? '' : Math.max(1, Number(value) || 1);
    } else if (key === 'maxCm') {
      state.maxCm = String(value || '').trim() === '' ? '' : Math.max(1, Number(value) || 1);
    }
    renderStep2Panel();
    scheduleCalendarRefresh();
  }

  function isStep2Open() {
    var p2 = global.document && global.document.getElementById('cpStep2');
    return !!(p2 && p2.classList.contains('is-open'));
  }

  function isStep2CardOpen() {
    var card = global.document && global.document.getElementById('cpSolarSpacingCard');
    return !!(card && card.style.display !== 'none');
  }

  function toggleStep2Panel(forceOpen) {
    var card = global.document && global.document.getElementById('cpSolarSpacingCard');
    var btn = global.document && global.document.getElementById('cpSolarSpacingToggleBtn');
    if (!card) return false;
    var nextOpen = (typeof forceOpen === 'boolean') ? forceOpen : (card.style.display === 'none');
    card.style.display = nextOpen ? '' : 'none';
    if (btn) {
      btn.classList.toggle('is-open', nextOpen);
      btn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    }
    if (nextOpen) {
      renderStep2Panel();
    }
    return nextOpen;
  }

  function isSolarTabOpen() {
    var p = global.document && global.document.getElementById('cpBottomPanelSolar');
    return !!(p && p.classList.contains('is-open'));
  }

  function scheduleCalendarRefresh() {
    if (!isSolarTabOpen()) return;
    clearTimeout(calRefreshTimer);
    calRefreshTimer = setTimeout(function () {
      refreshCalendarPanel();
    }, 120);
  }

  function onStep2Open() {
    if (isStep2CardOpen()) renderStep2Panel();
  }

  function onContextChanged() {
    syncStateFromContext();
    if (isStep2Open() && isStep2CardOpen()) renderStep2Panel();
    scheduleCalendarRefresh();
  }

  var api = {
    PREFECTURE_COORDS: PREFECTURE_COORDS,
    SEASON_PRESETS: SEASON_PRESETS,
    resolveLocationCoords: resolveLocationCoords,
    fetchLocationSolarNormals: fetchLocationSolarNormals,
    computePeriodSolarMean: computePeriodSolarMean,
    extractPlanGrowthPeriod: extractPlanGrowthPeriod,
    getDefaultTransmittancePct: getDefaultTransmittancePct,
    resolveDefaultBaseSpacing: resolveDefaultBaseSpacing,
    calculateRecommendedSpacing: calculateRecommendedSpacing,
    renderStep2Panel: renderStep2Panel,
    toggleStep2Panel: toggleStep2Panel,
    isStep2CardOpen: isStep2CardOpen,
    refreshCalendarPanel: refreshCalendarPanel,
    applyRecommendedToStep2: applySpacingToStep2,
    applyRecommendedSpacingToPlan: applyRecommendedSpacingToPlan,
    resetPlanSpacingToGlobal: resetPlanSpacingToGlobal,
    applyRecommendedSpacingToAllPlans: applyRecommendedSpacingToAllPlans,
    setPreset: setPreset,
    setMonthRange: setMonthRange,
    setTransmittance: setTransmittance,
    setBaseSpacing: setBaseSpacing,
    setBaseMode: setBaseMode,
    setBaseLocation: setBaseLocation,
    setDetailParam: setDetailParam,
    onStep2Open: onStep2Open,
    onContextChanged: onContextChanged,
    scheduleCalendarRefresh: scheduleCalendarRefresh
  };

  global.PassionMapSolarSpacing = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
