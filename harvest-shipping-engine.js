/**
 * 収穫・出荷 人員計画＆学習エンジン（harvest-shipping-engine.js）
 * - 売り先別の出荷予定個数と現在の収穫数から、必要な収穫人数・出荷人数を算出
 * - 収穫：収穫人数・収穫個数・畑属性（露地/ハウス・土質・面積・拠点・畝幅）と状態タグから
 *         階層ベイズ縮小＋類似度重み付けで予測精度を向上
 * - 出荷：出荷人数・出荷個数・出荷先（売り先・取引先カテゴリ・作物）から
 *         4段階階層ベイズ縮小で予測出荷可能個数と必要人数の精度を向上
 * - 外部依存なし（ブラウザ / Node.js 両対応 UMD）
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PassionMapHarvestShippingEngine = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  var DEFAULT_CONFIG = {
    defaultWorkHoursPerDay: 7,
    defaultHarvestPerPersonHour: 40,
    defaultShippingPerPersonHour: 50,
    defaultYieldRatePct: 100,
    includeAutoRecords: true,
    halfLifeDays: 60
  };

  var FIELD_CONDITION_TAGS = [
    { key: 'good_yield', label: '成り良し', factor: 1.15 },
    { key: 'low_yield', label: '成り少なめ', factor: 0.85 },
    { key: 'muddy', label: 'ぬかるみ', factor: 0.85 },
    { key: 'weedy', label: '草多め', factor: 0.85 },
    { key: 'hot_house', label: 'ハウス高温', factor: 0.90 },
    { key: 'far_carry', label: '搬出距離あり', factor: 0.90 }
  ];

  var FIELD_TAG_MAP = {};
  FIELD_CONDITION_TAGS.forEach(function (t) {
    FIELD_TAG_MAP[t.key] = t;
  });

  var AREA_BAND_ORDER = {
    small: 0,
    medium: 1,
    large: 2,
    xlarge: 3
  };

  var CONFIDENCE_LABELS = {
    initial: '初期基準',
    low: '低',
    medium: '中',
    high: '高'
  };

  function toFiniteNum(v, fallback) {
    if (v === '' || v == null) return fallback;
    var s = String(v)
      .replace(/[０-９．－]/g, function (c) {
        if (c === '．') return '.';
        if (c === '－') return '-';
        return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
      })
      .replace(/[,，\s]/g, '');
    if (!s) return fallback;
    var n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function round1(n) {
    return Math.round((Number(n) || 0) * 10) / 10;
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function round3(n) {
    return Math.round((Number(n) || 0) * 1000) / 1000;
  }

  function normKey(s) {
    return String(s == null ? '' : s)
      .trim()
      .toLowerCase()
      .replace(/[\u30a1-\u30f6]/g, function (ch) {
        return String.fromCharCode(ch.charCodeAt(0) - 0x60);
      })
      .replace(/[\s　ー－\-_・/()（）]/g, '');
  }

  function normYmd(v) {
    var s = String(v == null ? '' : v).trim().replace(/\//g, '-');
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return '';
    return m[1] + '-' + String(Number(m[2])).padStart(2, '0') + '-' + String(Number(m[3])).padStart(2, '0');
  }

  function parseYmdUtcMs(ymd) {
    var norm = normYmd(ymd);
    if (!norm) return null;
    var p = norm.split('-').map(Number);
    return Date.UTC(p[0], p[1] - 1, p[2]);
  }

  function diffDaysYmd(fromYmd, toYmd) {
    var a = parseYmdUtcMs(fromYmd);
    var b = parseYmdUtcMs(toYmd);
    if (a == null || b == null) return 0;
    return Math.round((b - a) / 86400000);
  }

  function monthOfYmd(ymd) {
    var norm = normYmd(ymd);
    if (!norm) return null;
    var m = Number(norm.slice(5, 7));
    return (m >= 1 && m <= 12) ? m : null;
  }

  function todayJstYmd() {
    var d = new Date(Date.now() + 9 * 3600000);
    return (
      d.getUTCFullYear() + '-' +
      String(d.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(d.getUTCDate()).padStart(2, '0')
    );
  }

  function getAreaBand(areaSqm) {
    var n = toFiniteNum(areaSqm, null);
    if (n == null || n <= 0) return 'unknown';
    if (n < 500) return 'small';
    if (n < 1500) return 'medium';
    if (n < 3000) return 'large';
    return 'xlarge';
  }

  function getRidgeWidthBand(ridgeWidth) {
    var n = toFiniteNum(ridgeWidth, null);
    if (n == null || n <= 0) return 'unknown';
    if (n < 90) return 'narrow';
    if (n < 130) return 'standard';
    return 'wide';
  }

  function normalizeConfig(raw) {
    var src = (raw && typeof raw === 'object') ? raw : {};
    var workHours = toFiniteNum(src.defaultWorkHoursPerDay, DEFAULT_CONFIG.defaultWorkHoursPerDay);
    var harvRate = toFiniteNum(src.defaultHarvestPerPersonHour, DEFAULT_CONFIG.defaultHarvestPerPersonHour);
    var shipRate = toFiniteNum(src.defaultShippingPerPersonHour, DEFAULT_CONFIG.defaultShippingPerPersonHour);
    var yieldPct = toFiniteNum(src.defaultYieldRatePct, DEFAULT_CONFIG.defaultYieldRatePct);
    var halfLife = toFiniteNum(src.halfLifeDays, DEFAULT_CONFIG.halfLifeDays);
    return {
      defaultWorkHoursPerDay: clamp(workHours > 0 ? workHours : DEFAULT_CONFIG.defaultWorkHoursPerDay, 1, 16),
      defaultHarvestPerPersonHour: clamp(harvRate > 0 ? harvRate : DEFAULT_CONFIG.defaultHarvestPerPersonHour, 1, 10000),
      defaultShippingPerPersonHour: clamp(shipRate > 0 ? shipRate : DEFAULT_CONFIG.defaultShippingPerPersonHour, 1, 10000),
      defaultYieldRatePct: clamp(yieldPct > 0 ? yieldPct : DEFAULT_CONFIG.defaultYieldRatePct, 10, 100),
      includeAutoRecords: src.includeAutoRecords !== false,
      halfLifeDays: clamp(halfLife > 0 ? halfLife : DEFAULT_CONFIG.halfLifeDays, 7, 365)
    };
  }

  function normalizeFieldInfo(f) {
    var src = (f && typeof f === 'object') ? f : {};
    var areaSqm = toFiniteNum(src.areaSqm != null ? src.areaSqm : src.area_sqm, null);
    var ridgeWidth = toFiniteNum(src.ridgeWidth != null ? src.ridgeWidth : src.ridge_width, null);
    return {
      id: String(src.id || '').trim(),
      legacyId: String(src.legacyId != null ? src.legacyId : (src.legacy_id || '')).trim(),
      name: String(src.name || src.fieldName || '').trim(),
      location: String(src.location != null ? src.location : (src.location_name || '')).trim(),
      condition: String(src.condition != null ? src.condition : (src.field_condition || '')).trim(),
      soilType: String(src.soilType != null ? src.soilType : (src.soil_type || '')).trim(),
      areaSqm: areaSqm != null && areaSqm > 0 ? areaSqm : null,
      areaBand: src.areaBand && src.areaBand !== 'unknown' ? String(src.areaBand) : getAreaBand(areaSqm),
      ridgeWidth: ridgeWidth != null && ridgeWidth > 0 ? ridgeWidth : null,
      ridgeWidthBand: src.ridgeWidthBand && src.ridgeWidthBand !== 'unknown' ? String(src.ridgeWidthBand) : getRidgeWidthBand(ridgeWidth),
      status: String(src.status || '').trim()
    };
  }

  function buildFieldIndex(fieldsCatalog) {
    var byId = {};
    var byName = {};
    var list = Array.isArray(fieldsCatalog) ? fieldsCatalog : [];
    list.forEach(function (raw) {
      var info = normalizeFieldInfo(raw);
      if (info.id) byId[info.id] = info;
      if (info.legacyId) byId[info.legacyId] = info;
      if (info.name) {
        byName[normKey(info.name)] = info;
      }
    });
    return { byId: byId, byName: byName };
  }

  function lookupField(ref, fieldsCatalog, cachedIndex) {
    var idx = cachedIndex || buildFieldIndex(fieldsCatalog);
    var fieldId = '';
    var fieldName = '';
    var inlineInfo = null;
    if (ref && typeof ref === 'object') {
      fieldId = String(ref.fieldId || ref.id || ref.legacyId || ref.legacy_id || '').trim();
      fieldName = String(ref.fieldName || ref.name || '').trim();
      inlineInfo = ref.fieldSnapshot && typeof ref.fieldSnapshot === 'object' ? ref.fieldSnapshot : ref;
    } else if (ref != null) {
      fieldName = String(ref).trim();
    }
    var found = (fieldId && idx.byId[fieldId]) || (fieldName && idx.byName[normKey(fieldName)]) || null;
    if (found) return found;
    if (inlineInfo && typeof inlineInfo === 'object') {
      return normalizeFieldInfo({
        id: fieldId,
        name: fieldName,
        location: inlineInfo.location || inlineInfo.location_name || '',
        condition: inlineInfo.condition || inlineInfo.field_condition || '',
        soilType: inlineInfo.soilType || inlineInfo.soil_type || '',
        areaSqm: inlineInfo.areaSqm != null ? inlineInfo.areaSqm : inlineInfo.area_sqm,
        areaBand: inlineInfo.areaBand,
        ridgeWidth: inlineInfo.ridgeWidth != null ? inlineInfo.ridgeWidth : inlineInfo.ridge_width,
        ridgeWidthBand: inlineInfo.ridgeWidthBand
      });
    }
    return normalizeFieldInfo({ id: fieldId, name: fieldName });
  }

  function buildPartnerIndex(partnersCatalog) {
    var byId = {};
    var byName = {};
    var list = Array.isArray(partnersCatalog) ? partnersCatalog : [];
    list.forEach(function (raw) {
      if (!raw || typeof raw !== 'object') return;
      var info = {
        id: String(raw.id || '').trim(),
        name: String(raw.name || raw.destination || '').trim(),
        category: String(raw.category || '').trim()
      };
      if (info.id) byId[info.id] = info;
      if (info.name) byName[normKey(info.name)] = info;
    });
    return { byId: byId, byName: byName };
  }

  function lookupPartner(ref, partnersCatalog, cachedIndex) {
    var idx = cachedIndex || buildPartnerIndex(partnersCatalog);
    var partnerId = '';
    var dest = '';
    var cat = '';
    if (ref && typeof ref === 'object') {
      partnerId = String(ref.partnerId || ref.id || '').trim();
      dest = String(ref.destination || ref.name || '').trim();
      cat = String(ref.category || '').trim();
    } else if (ref != null) {
      dest = String(ref).trim();
    }
    var found = (partnerId && idx.byId[partnerId]) || (dest && idx.byName[normKey(dest)]) || null;
    if (found) {
      return {
        id: found.id,
        name: found.name || dest,
        category: cat || found.category || ''
      };
    }
    return { id: partnerId, name: dest, category: cat };
  }

  function computeFieldSimilarity(fieldA, fieldB) {
    var a = normalizeFieldInfo(fieldA);
    var b = normalizeFieldInfo(fieldB);
    var score = 0;

    if (a.condition && b.condition && normKey(a.condition) === normKey(b.condition)) {
      score += 0.35;
    }
    if (a.soilType && b.soilType && normKey(a.soilType) === normKey(b.soilType)) {
      score += 0.20;
    }
    if (a.areaBand !== 'unknown' && b.areaBand !== 'unknown') {
      if (a.areaBand === b.areaBand) {
        score += 0.20;
      } else if (
        AREA_BAND_ORDER[a.areaBand] != null &&
        AREA_BAND_ORDER[b.areaBand] != null &&
        Math.abs(AREA_BAND_ORDER[a.areaBand] - AREA_BAND_ORDER[b.areaBand]) === 1
      ) {
        score += 0.10;
      }
    }
    if (a.location && b.location && normKey(a.location) === normKey(b.location)) {
      score += 0.15;
    }
    if (a.ridgeWidthBand !== 'unknown' && b.ridgeWidthBand !== 'unknown' && a.ridgeWidthBand === b.ridgeWidthBand) {
      score += 0.10;
    }

    return round2(clamp(score, 0.10, 1.00));
  }

  function recencyWeight(recordYmd, asOfYmd, halfLifeDays) {
    var hl = toFiniteNum(halfLifeDays, DEFAULT_CONFIG.halfLifeDays);
    if (hl <= 0) hl = DEFAULT_CONFIG.halfLifeDays;
    var rec = normYmd(recordYmd);
    if (!rec) return 0.5;
    var ref = normYmd(asOfYmd) || todayJstYmd();
    var days = diffDaysYmd(rec, ref);
    var w = Math.max(0.15, Math.pow(0.5, Math.max(0, days) / hl));
    var mRec = monthOfYmd(rec);
    var mRef = monthOfYmd(ref);
    if (mRec != null && mRef != null) {
      var mDiff = Math.abs(mRec - mRef);
      mDiff = Math.min(mDiff, 12 - mDiff);
      if (mDiff <= 1) {
        w *= 1.25;
      }
    }
    return w;
  }

  function medianOf(nums) {
    if (!nums.length) return 0;
    var sorted = nums.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
      ? sorted[mid]
      : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function winsorizeRates(items) {
    if (!Array.isArray(items) || items.length < 5) {
      return Array.isArray(items) ? items.slice() : [];
    }
    var med = medianOf(items.map(function (it) { return it.rate; }));
    if (!(med > 0)) return items.slice();
    var lo = med * 0.3;
    var hi = med * 3.0;
    return items.map(function (it) {
      var clamped = clamp(it.rate, lo, hi);
      if (clamped === it.rate) return it;
      return Object.assign({}, it, { rate: clamped, rawRate: it.rate, winsorized: true });
    });
  }

  function weightedMean(items) {
    var sumW = 0;
    var sumWR = 0;
    for (var i = 0; i < items.length; i++) {
      var w = Number(items[i].weight) || 0;
      var r = Number(items[i].rate) || 0;
      if (w <= 0 || !Number.isFinite(r) || r <= 0) continue;
      sumW += w;
      sumWR += w * r;
    }
    return {
      sumW: sumW,
      mean: sumW > 0 ? (sumWR / sumW) : 0
    };
  }

  function shrinkMean(items, priorMean, priorWeight) {
    var wm = weightedMean(items);
    var k = Math.max(0, Number(priorWeight) || 0);
    if (wm.sumW <= 0) {
      return { value: priorMean, sumW: 0, sampleMean: priorMean };
    }
    return {
      value: (wm.sumW * wm.mean + k * priorMean) / (wm.sumW + k),
      sumW: wm.sumW,
      sampleMean: wm.mean
    };
  }

  function weightedStd(items, mean) {
    var sumW = 0;
    var sumWV = 0;
    for (var i = 0; i < items.length; i++) {
      var w = Number(items[i].weight) || 0;
      var r = Number(items[i].rate) || 0;
      if (w <= 0 || !Number.isFinite(r) || r <= 0) continue;
      var d = r - mean;
      sumW += w;
      sumWV += w * d * d;
    }
    if (sumW <= 0) return 0;
    return Math.sqrt(sumWV / sumW);
  }

  function normalizeTagKeys(rawTags) {
    if (!Array.isArray(rawTags)) return [];
    var seen = {};
    var out = [];
    rawTags.forEach(function (t) {
      var key = typeof t === 'string' ? t.trim() : String((t && t.key) || '').trim();
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(key);
    });
    return out;
  }

  function filterLogsBySource(logs, includeAutoRecords) {
    if (!Array.isArray(logs)) return [];
    if (includeAutoRecords !== false) return logs;
    return logs.filter(function (l) {
      return !l || l.source === 'manual' || !l.source;
    });
  }

  function prepareHarvestSamples(harvestLogs, fieldsCatalog, cfg, asOfDate, fieldIdx) {
    var filtered = filterLogsBySource(harvestLogs, cfg.includeAutoRecords);
    var out = [];
    for (var i = 0; i < filtered.length; i++) {
      var l = filtered[i];
      if (!l || typeof l !== 'object') continue;
      var qty = toFiniteNum(l.quantity, 0);
      var workers = toFiniteNum(l.workers, 0);
      var explicitPh = toFiniteNum(l.personHours, 0);
      var hours = toFiniteNum(l.hours, 0);
      if (hours <= 0) hours = cfg.defaultWorkHoursPerDay;
      var ph = explicitPh > 0 ? explicitPh : (workers * hours);
      if (!(qty > 0) || !(ph > 0)) continue;
      var rate = qty / ph;
      if (!Number.isFinite(rate) || rate <= 0) continue;
      var recDate = normYmd(l.date || l.workDate || '');
      var fieldInfo = lookupField(l, fieldsCatalog, fieldIdx);
      out.push({
        raw: l,
        date: recDate,
        crop: String(l.crop || '').trim(),
        cropKey: normKey(l.crop || ''),
        fieldId: fieldInfo.id || String(l.fieldId || '').trim(),
        fieldLegacyId: fieldInfo.legacyId || '',
        fieldName: fieldInfo.name || String(l.fieldName || '').trim(),
        fieldKey: normKey(fieldInfo.name || l.fieldName || ''),
        fieldInfo: fieldInfo,
        conditionTags: normalizeTagKeys(l.conditionTags),
        quantity: qty,
        workers: workers > 0 ? workers : 1,
        hours: hours,
        personHours: ph,
        rate: rate,
        weight: recencyWeight(recDate, asOfDate, cfg.halfLifeDays),
        source: l.source || 'manual'
      });
    }
    return winsorizeRates(out);
  }

  function prepareShippingSamples(shippingLogs, partnersCatalog, cfg, asOfDate, partnerIdx) {
    var filtered = filterLogsBySource(shippingLogs, cfg.includeAutoRecords);
    var out = [];
    for (var i = 0; i < filtered.length; i++) {
      var l = filtered[i];
      if (!l || typeof l !== 'object') continue;
      var qty = toFiniteNum(l.quantity, 0);
      var workers = toFiniteNum(l.workers, 0);
      var explicitPh = toFiniteNum(l.personHours, 0);
      var hours = toFiniteNum(l.hours, 0);
      if (hours <= 0) hours = cfg.defaultWorkHoursPerDay;
      var ph = explicitPh > 0 ? explicitPh : (workers * hours);
      if (!(qty > 0) || !(ph > 0)) continue;
      var rate = qty / ph;
      if (!Number.isFinite(rate) || rate <= 0) continue;
      var recDate = normYmd(l.date || l.shipDate || '');
      var partner = lookupPartner(l, partnersCatalog, partnerIdx);
      out.push({
        raw: l,
        date: recDate,
        destination: partner.name || String(l.destination || '').trim(),
        destKey: normKey(partner.name || l.destination || ''),
        partnerId: partner.id || String(l.partnerId || '').trim(),
        category: partner.category || String(l.category || '').trim(),
        catKey: normKey(partner.category || l.category || ''),
        crop: String(l.crop || '').trim(),
        cropKey: normKey(l.crop || ''),
        quantity: qty,
        workers: workers > 0 ? workers : 1,
        hours: hours,
        personHours: ph,
        rate: rate,
        weight: recencyWeight(recDate, asOfDate, cfg.halfLifeDays),
        source: l.source || 'manual'
      });
    }
    return winsorizeRates(out);
  }

  function isSameField(targetField, sample) {
    if (targetField.id && (sample.fieldId === targetField.id || sample.fieldLegacyId === targetField.id)) {
      return true;
    }
    if (targetField.legacyId && (sample.fieldId === targetField.legacyId || sample.fieldLegacyId === targetField.legacyId)) {
      return true;
    }
    var tk = normKey(targetField.name);
    if (tk && sample.fieldKey && tk === sample.fieldKey) {
      return true;
    }
    return false;
  }

  function isSamePartner(targetPartner, sample) {
    if (targetPartner.id && sample.partnerId && targetPartner.id === sample.partnerId) {
      return true;
    }
    var tk = normKey(targetPartner.name);
    if (tk && sample.destKey && tk === sample.destKey) {
      return true;
    }
    return false;
  }

  function computeConditionTagFactor(tagKeys, samples, baselineRate) {
    if (!tagKeys.length || !(baselineRate > 0)) {
      return { factor: 1, details: [] };
    }
    var factor = 1;
    var details = [];
    tagKeys.forEach(function (key) {
      var meta = FIELD_TAG_MAP[key];
      var defaultFactor = meta ? meta.factor : 1;
      var tagged = samples.filter(function (s) { return s.conditionTags.indexOf(key) >= 0; });
      var untagged = samples.filter(function (s) { return s.conditionTags.indexOf(key) < 0; });
      var tagFactor = defaultFactor;
      var source = 'default';
      if (tagged.length >= 2 && untagged.length >= 2) {
        var mTagged = weightedMean(tagged).mean;
        var mUntagged = weightedMean(untagged).mean;
        if (mTagged > 0 && mUntagged > 0) {
          var learnedRatio = clamp(mTagged / mUntagged, 0.6, 1.4);
          var w = tagged.length / (tagged.length + 3);
          tagFactor = defaultFactor * (1 - w) + learnedRatio * w;
          source = 'learned';
        }
      }
      factor *= tagFactor;
      details.push({
        key: key,
        label: meta ? meta.label : key,
        factor: round2(tagFactor),
        source: source,
        count: tagged.length
      });
    });
    return {
      factor: clamp(factor, 0.5, 1.5),
      details: details
    };
  }

  function computeConfidenceMeta(totalSamples, primaryWeight, fallbackRatio) {
    if (totalSamples <= 0) {
      return { level: 'initial', label: CONFIDENCE_LABELS.initial, score: 0 };
    }
    var effective = primaryWeight + fallbackRatio;
    var score = Math.round(clamp((effective / 10) * 100, 12, 96));
    var level = 'low';
    if (effective >= 7.0) level = 'high';
    else if (effective >= 2.5) level = 'medium';
    return {
      level: level,
      label: CONFIDENCE_LABELS[level],
      score: score
    };
  }

  function buildInterval(rate, bandSamples, confidenceLevel) {
    var relMargin = 0.25;
    if (confidenceLevel === 'high') relMargin = 0.12;
    else if (confidenceLevel === 'medium') relMargin = 0.18;
    else if (confidenceLevel === 'low') relMargin = 0.24;
    else relMargin = 0.30;

    if (bandSamples.length >= 3) {
      var std = weightedStd(bandSamples, rate);
      var cv = rate > 0 ? (std / rate) : 0;
      relMargin = clamp(cv, 0.08, 0.45);
    }
    var lo = Math.max(0.1, rate * (1 - relMargin));
    var hi = rate * (1 + relMargin);
    return { lo: lo, hi: hi, marginPct: Math.round(relMargin * 100) };
  }

  function predictHarvestRate(query, harvestLogs, fieldsCatalog, config) {
    var q = (query && typeof query === 'object') ? query : {};
    var cfg = normalizeConfig(config);
    var asOfDate = normYmd(q.asOfDate) || todayJstYmd();
    var workHours = clamp(toFiniteNum(q.workHoursPerDay, cfg.defaultWorkHoursPerDay), 1, 16);
    var cropKey = normKey(q.crop || '');
    var tags = normalizeTagKeys(q.conditionTags);
    var fieldIdx = buildFieldIndex(fieldsCatalog);
    var targetField = lookupField(q, fieldsCatalog, fieldIdx);
    var hasTargetField = !!(targetField.id || targetField.legacyId || targetField.name);

    var samples = prepareHarvestSamples(harvestLogs, fieldsCatalog, cfg, asOfDate, fieldIdx);
    var r0 = cfg.defaultHarvestPerPersonHour;
    var sGlobal = shrinkMean(samples, r0, 2.0);
    var rGlobal = sGlobal.value;

    var cropSamples = cropKey
      ? samples.filter(function (s) { return s.cropKey === cropKey; })
      : samples.slice();
    var sCrop = cropKey ? shrinkMean(cropSamples, rGlobal, 2.0) : { value: rGlobal, sumW: sGlobal.sumW };
    var rCrop = sCrop.value;

    var exactSamples = [];
    var otherPool = [];
    if (hasTargetField) {
      for (var i = 0; i < cropSamples.length; i++) {
        var sp = cropSamples[i];
        if (isSameField(targetField, sp)) {
          exactSamples.push(sp);
        } else {
          var sim = computeFieldSimilarity(targetField, sp.fieldInfo);
          otherPool.push(Object.assign({}, sp, { weight: sp.weight * sim, similarity: sim }));
        }
      }
      // 同一作物の他畑が無ければ全作物の類似畑も弱めに参照
      if (!otherPool.length && cropKey && samples.length > exactSamples.length) {
        for (var j = 0; j < samples.length; j++) {
          var spAll = samples[j];
          if (isSameField(targetField, spAll)) continue;
          var simAll = computeFieldSimilarity(targetField, spAll.fieldInfo) * 0.45;
          otherPool.push(Object.assign({}, spAll, { weight: spAll.weight * simAll, similarity: simAll }));
        }
      }
    }

    var sAttr = otherPool.length ? shrinkMean(otherPool, rCrop, 2.0) : { value: rCrop, sumW: 0 };
    var rAttr = sAttr.value;

    var sExact = exactSamples.length ? shrinkMean(exactSamples, rAttr, 2.5) : { value: rAttr, sumW: 0 };
    var baseRate = sExact.value;

    var tagAdj = computeConditionTagFactor(tags, cropSamples.length >= 4 ? cropSamples : samples, baseRate);
    var finalRate = Math.max(0.1, baseRate * tagAdj.factor);

    var similarCount = otherPool.filter(function (sp) { return sp.similarity >= 0.45; }).length;
    var primaryW = sExact.sumW;
    var fallbackW = sAttr.sumW * 0.55 + (cropKey ? sCrop.sumW * 0.25 : sGlobal.sumW * 0.15);
    var confBase = computeConfidenceMeta(samples.length, primaryW, fallbackW);
    var confidence = {
      level: confBase.level,
      label: confBase.label,
      score: confBase.score,
      exactCount: exactSamples.length,
      similarCount: similarCount,
      cropCount: cropSamples.length,
      totalCount: samples.length
    };

    var bandSource = exactSamples.length >= 3
      ? exactSamples
      : (otherPool.length >= 3 ? otherPool : (cropSamples.length >= 3 ? cropSamples : samples));
    var interval = buildInterval(finalRate, bandSource, confidence.level);

    var basisParts = [];
    if (!samples.length) {
      basisParts.push('実績未登録のため初期基準（' + round1(r0) + '個/人・時）を使用');
    } else if (exactSamples.length > 0) {
      basisParts.push('この畑の実績 ' + exactSamples.length + '件を中心に算出');
      if (otherPool.length > 0) basisParts.push('類似畑 ' + similarCount + '件で補正');
    } else if (hasTargetField && similarCount > 0) {
      basisParts.push('この畑は実績0件のため、属性が似た畑 ' + similarCount + '件から推定');
    } else if (cropKey && cropSamples.length > 0) {
      basisParts.push('「' + String(q.crop).trim() + '」の過去実績 ' + cropSamples.length + '件から推定');
    } else {
      basisParts.push('全体の過去実績 ' + samples.length + '件から推定');
    }
    if (tagAdj.details.length) {
      basisParts.push('状態補正 ×' + round2(tagAdj.factor));
    }

    return {
      perPersonHour: round2(finalRate),
      perPersonDay: round1(finalRate * workHours),
      lowRate: round2(interval.lo),
      highRate: round2(interval.hi),
      lowPerPersonDay: round1(interval.lo * workHours),
      highPerPersonDay: round1(interval.hi * workHours),
      tagFactor: round2(tagAdj.factor),
      tagDetails: tagAdj.details,
      stages: {
        initial: round2(r0),
        global: round2(rGlobal),
        crop: round2(rCrop),
        similarFields: round2(rAttr),
        exactField: round2(baseRate)
      },
      fieldInfo: targetField,
      confidence: confidence,
      basis: basisParts.join(' ／ ')
    };
  }

  function predictShippingRate(query, shippingLogs, partnersCatalog, config) {
    var q = (query && typeof query === 'object') ? query : {};
    var cfg = normalizeConfig(config);
    var asOfDate = normYmd(q.asOfDate) || todayJstYmd();
    var workHours = clamp(toFiniteNum(q.workHoursPerDay, cfg.defaultWorkHoursPerDay), 1, 16);
    var cropKey = normKey(q.crop || '');
    var partnerIdx = buildPartnerIndex(partnersCatalog);
    var targetPartner = lookupPartner(q, partnersCatalog, partnerIdx);
    var hasPartner = !!(targetPartner.id || targetPartner.name);
    var catKey = normKey(targetPartner.category || q.category || '');

    var samples = prepareShippingSamples(shippingLogs, partnersCatalog, cfg, asOfDate, partnerIdx);
    var r0 = cfg.defaultShippingPerPersonHour;
    var sGlobal = shrinkMean(samples, r0, 2.0);
    var rGlobal = sGlobal.value;

    var catSamples = catKey
      ? samples.filter(function (s) { return s.catKey && s.catKey === catKey; })
      : [];
    var sCat = catKey ? shrinkMean(catSamples, rGlobal, 2.0) : { value: rGlobal, sumW: 0 };
    var rCat = sCat.value;

    var destSamples = hasPartner
      ? samples.filter(function (s) { return isSamePartner(targetPartner, s); })
      : [];
    var sDest = hasPartner ? shrinkMean(destSamples, rCat, 2.0) : { value: rCat, sumW: 0 };
    var rDest = sDest.value;

    var destCropSamples = (hasPartner && cropKey)
      ? destSamples.filter(function (s) { return s.cropKey && s.cropKey === cropKey; })
      : [];
    var sDestCrop = (hasPartner && cropKey)
      ? shrinkMean(destCropSamples, rDest, 2.5)
      : { value: rDest, sumW: 0 };
    var finalRate = Math.max(0.1, sDestCrop.value);

    var primaryW = sDestCrop.sumW + sDest.sumW * 0.7;
    var fallbackW = sCat.sumW * 0.35 + sGlobal.sumW * 0.15;
    var confBase = computeConfidenceMeta(samples.length, primaryW, fallbackW);
    var confidence = {
      level: confBase.level,
      label: confBase.label,
      score: confBase.score,
      exactCount: destCropSamples.length,
      destCount: destSamples.length,
      categoryCount: catSamples.length,
      totalCount: samples.length
    };

    var bandSource = destCropSamples.length >= 3
      ? destCropSamples
      : (destSamples.length >= 3 ? destSamples : (catSamples.length >= 3 ? catSamples : samples));
    var interval = buildInterval(finalRate, bandSource, confidence.level);

    var basisParts = [];
    if (!samples.length) {
      basisParts.push('実績未登録のため初期基準（' + round1(r0) + '個/人・時）を使用');
    } else if (destCropSamples.length > 0) {
      basisParts.push('「' + targetPartner.name + ' × ' + String(q.crop).trim() + '」実績 ' + destCropSamples.length + '件を中心に算出');
    } else if (destSamples.length > 0) {
      basisParts.push('「' + targetPartner.name + '」実績 ' + destSamples.length + '件から算出');
    } else if (catKey && catSamples.length > 0) {
      basisParts.push('カテゴリ「' + targetPartner.category + '」実績 ' + catSamples.length + '件から推定');
    } else {
      basisParts.push('全出荷先の過去実績 ' + samples.length + '件から推定');
    }

    return {
      perPersonHour: round2(finalRate),
      perPersonDay: round1(finalRate * workHours),
      lowPerPersonHour: round2(interval.lo),
      highPerPersonHour: round2(interval.hi),
      lowPerPersonDay: round1(interval.lo * workHours),
      highPerPersonDay: round1(interval.hi * workHours),
      stages: {
        initial: round2(r0),
        global: round2(rGlobal),
        category: round2(rCat),
        destination: round2(rDest),
        destCrop: round2(finalRate)
      },
      partnerInfo: targetPartner,
      confidence: confidence,
      basis: basisParts.join(' ／ ')
    };
  }

  function calculatePlan(planInput, harvestLogs, shippingLogs, catalogs, config) {
    var inp = (planInput && typeof planInput === 'object') ? planInput : {};
    var cats = (catalogs && typeof catalogs === 'object') ? catalogs : {};
    var fieldsCatalog = Array.isArray(cats.fields) ? cats.fields : [];
    var partnersCatalog = Array.isArray(cats.partners) ? cats.partners : [];
    var cfg = normalizeConfig(config);
    var asOfDate = normYmd(inp.date || inp.asOfDate) || todayJstYmd();
    var workHours = clamp(toFiniteNum(inp.workHoursPerDay, cfg.defaultWorkHoursPerDay), 1, 16);
    var yieldRatePct = clamp(toFiniteNum(inp.yieldRatePct, cfg.defaultYieldRatePct), 10, 100);
    var currentHarvestedQty = Math.max(0, toFiniteNum(inp.currentHarvestedQty, 0));
    var availableWorkers = Math.max(0, toFiniteNum(inp.availableWorkers, 0));
    var globalCrop = String(inp.crop || '').trim();
    var conditionTags = normalizeTagKeys(inp.conditionTags);

    var rawDests = Array.isArray(inp.destinations) ? inp.destinations : [];
    var destRows = [];
    var totalPlannedShippingQty = 0;
    var shippingPersonHoursNeeded = 0;

    rawDests.forEach(function (d, idx) {
      if (!d || typeof d !== 'object') return;
      var plannedQty = Math.max(0, toFiniteNum(d.plannedQty, 0));
      var destName = String(d.destination || '').trim();
      var partnerId = String(d.partnerId || '').trim();
      var rowCrop = String(d.crop || globalCrop || '').trim();
      var pred = predictShippingRate({
        destination: destName,
        partnerId: partnerId,
        category: d.category || '',
        crop: rowCrop,
        asOfDate: asOfDate,
        workHoursPerDay: workHours
      }, shippingLogs, partnersCatalog, cfg);

      var rowPh = plannedQty > 0 ? (plannedQty / pred.perPersonHour) : 0;
      var rowPeopleExact = rowPh / workHours;
      totalPlannedShippingQty += plannedQty;
      shippingPersonHoursNeeded += rowPh;

      destRows.push({
        id: String(d.id || ('dest-' + (idx + 1))),
        destination: destName || pred.partnerInfo.name || ('売り先' + (idx + 1)),
        partnerId: partnerId || pred.partnerInfo.id || '',
        category: pred.partnerInfo.category || String(d.category || '').trim(),
        crop: rowCrop,
        plannedQty: round1(plannedQty),
        perPersonHour: pred.perPersonHour,
        capacityPerPerson: pred.perPersonDay,
        lowCapacityPerPerson: pred.lowPerPersonDay,
        highCapacityPerPerson: pred.highPerPersonDay,
        personHoursNeeded: round2(rowPh),
        peopleExact: round2(rowPeopleExact),
        confidence: pred.confidence,
        basis: pred.basis
      });
    });

    totalPlannedShippingQty = round1(totalPlannedShippingQty);
    var grossRequiredHarvestQty = totalPlannedShippingQty > 0
      ? Math.ceil(totalPlannedShippingQty / (yieldRatePct / 100))
      : 0;
    var remainingHarvestNeeded = Math.max(0, Math.round((grossRequiredHarvestQty - currentHarvestedQty) * 10) / 10);

    var rawFields = Array.isArray(inp.harvestFields) ? inp.harvestFields : [];
    var activeFields = rawFields.filter(function (f) {
      return f && (String(f.fieldId || '').trim() || String(f.fieldName || '').trim());
    });
    var harvestFieldBreakdown = [];
    var harvestRate = 0;
    var harvestLowRate = 0;
    var harvestHighRate = 0;
    var harvestConfidence = null;
    var harvestBasis = '';

    if (activeFields.length > 0) {
      var shareSum = 0;
      activeFields.forEach(function (f) {
        var sp = toFiniteNum(f.sharePct, 0);
        shareSum += sp > 0 ? sp : 0;
      });
      var totalScore = 0;
      var totalExact = 0;
      var totalSimilar = 0;
      var totalSamples = 0;
      var basisItems = [];
      activeFields.forEach(function (f) {
        var sp = toFiniteNum(f.sharePct, 0);
        var share = shareSum > 0 ? (Math.max(0, sp) / shareSum) : (1 / activeFields.length);
        var fTags = Array.isArray(f.conditionTags) && f.conditionTags.length ? f.conditionTags : conditionTags;
        var pred = predictHarvestRate({
          crop: f.crop || globalCrop,
          fieldId: f.fieldId || f.id || '',
          fieldName: f.fieldName || f.name || '',
          conditionTags: fTags,
          asOfDate: asOfDate,
          workHoursPerDay: workHours
        }, harvestLogs, fieldsCatalog, cfg);
        harvestRate += pred.perPersonHour * share;
        harvestLowRate += pred.lowRate * share;
        harvestHighRate += pred.highRate * share;
        totalScore += pred.confidence.score * share;
        totalExact += pred.confidence.exactCount;
        totalSimilar += pred.confidence.similarCount;
        totalSamples = Math.max(totalSamples, pred.confidence.totalCount);
        basisItems.push((pred.fieldInfo.name || '畑') + ': ' + pred.basis);
        harvestFieldBreakdown.push({
          fieldId: pred.fieldInfo.id || String(f.fieldId || ''),
          fieldName: pred.fieldInfo.name || String(f.fieldName || ''),
          fieldInfo: pred.fieldInfo,
          sharePct: round1(share * 100),
          perPersonHour: pred.perPersonHour,
          perPersonDay: pred.perPersonDay,
          lowRate: pred.lowRate,
          highRate: pred.highRate,
          confidence: pred.confidence,
          basis: pred.basis
        });
      });
      var avgScore = Math.round(totalScore);
      var avgLevel = totalSamples <= 0 ? 'initial' : (avgScore >= 70 ? 'high' : (avgScore >= 30 ? 'medium' : 'low'));
      harvestConfidence = {
        level: avgLevel,
        label: CONFIDENCE_LABELS[avgLevel],
        score: avgScore,
        exactCount: totalExact,
        similarCount: totalSimilar,
        totalCount: totalSamples
      };
      harvestBasis = basisItems.join(' | ');
    } else {
      var fallbackPred = predictHarvestRate({
        crop: globalCrop,
        conditionTags: conditionTags,
        asOfDate: asOfDate,
        workHoursPerDay: workHours
      }, harvestLogs, fieldsCatalog, cfg);
      harvestRate = fallbackPred.perPersonHour;
      harvestLowRate = fallbackPred.lowRate;
      harvestHighRate = fallbackPred.highRate;
      harvestConfidence = fallbackPred.confidence;
      harvestBasis = fallbackPred.basis;
    }

    harvestRate = Math.max(0.1, harvestRate);
    var harvestPersonHoursNeeded = remainingHarvestNeeded > 0 ? (remainingHarvestNeeded / harvestRate) : 0;
    var harvestPeopleExact = harvestPersonHoursNeeded / workHours;
    var harvestPeopleCeil = remainingHarvestNeeded > 0 ? Math.ceil(harvestPeopleExact) : 0;
    var harvestPeopleLow = remainingHarvestNeeded > 0 ? round2((remainingHarvestNeeded / Math.max(0.1, harvestHighRate)) / workHours) : 0;
    var harvestPeopleHigh = remainingHarvestNeeded > 0 ? round2((remainingHarvestNeeded / Math.max(0.1, harvestLowRate)) / workHours) : 0;

    var shippingPeopleExact = shippingPersonHoursNeeded / workHours;
    var shippingPeopleCeil = totalPlannedShippingQty > 0 ? Math.ceil(shippingPeopleExact) : 0;
    var avgShipRate = shippingPersonHoursNeeded > 0 ? (totalPlannedShippingQty / shippingPersonHoursNeeded) : cfg.defaultShippingPerPersonHour;
    var totalPeopleExact = harvestPeopleExact + shippingPeopleExact;
    var totalPeopleSeparateCeil = harvestPeopleCeil + shippingPeopleCeil;
    var totalPeopleCombinedCeil = totalPeopleExact > 0 ? Math.ceil(totalPeopleExact) : 0;

    var headcountGap = null;
    var recommendedSplit = null;
    if (availableWorkers > 0) {
      headcountGap = round2(availableWorkers - totalPeopleExact);
      if (totalPeopleExact > 0) {
        var recHarv = Math.round((harvestPeopleExact / totalPeopleExact) * availableWorkers);
        if (harvestPeopleExact > 0 && recHarv === 0 && availableWorkers >= 2) recHarv = 1;
        if (shippingPeopleExact > 0 && recHarv >= availableWorkers && availableWorkers >= 2) recHarv = availableWorkers - 1;
        recHarv = clamp(recHarv, 0, availableWorkers);
        var recShip = availableWorkers - recHarv;
        recommendedSplit = {
          harvest: recHarv,
          shipping: recShip
        };
      } else {
        recommendedSplit = { harvest: 0, shipping: 0 };
      }
    }

    var shipTotalScore = 0;
    var shipWeightedQty = 0;
    var shipTotalSamples = 0;
    destRows.forEach(function (r) {
      var w = r.plannedQty > 0 ? r.plannedQty : 1;
      shipTotalScore += r.confidence.score * w;
      shipWeightedQty += w;
      shipTotalSamples = Math.max(shipTotalSamples, r.confidence.totalCount);
    });
    var shipAvgScore = shipWeightedQty > 0 ? Math.round(shipTotalScore / shipWeightedQty) : 0;
    var shipLevel = shipTotalSamples <= 0 ? 'initial' : (shipAvgScore >= 70 ? 'high' : (shipAvgScore >= 30 ? 'medium' : 'low'));

    return {
      date: asOfDate,
      workHoursPerDay: workHours,
      yieldRatePct: yieldRatePct,
      currentHarvestedQty: round1(currentHarvestedQty),
      totalPlannedShippingQty: totalPlannedShippingQty,
      grossRequiredHarvestQty: grossRequiredHarvestQty,
      remainingHarvestNeeded: remainingHarvestNeeded,
      harvest: {
        perPersonHour: round2(harvestRate),
        perPersonDay: round1(harvestRate * workHours),
        lowPerPersonHour: round2(harvestLowRate),
        highPerPersonHour: round2(harvestHighRate),
        lowPerPersonDay: round1(harvestLowRate * workHours),
        highPerPersonDay: round1(harvestHighRate * workHours),
        personHoursNeeded: round2(harvestPersonHoursNeeded),
        peopleExact: round2(harvestPeopleExact),
        peopleCeil: harvestPeopleCeil,
        peopleLow: harvestPeopleLow,
        peopleHigh: harvestPeopleHigh,
        confidence: harvestConfidence,
        basis: harvestBasis,
        fields: harvestFieldBreakdown
      },
      shipping: {
        avgPerPersonHour: round2(avgShipRate),
        avgPerPersonDay: round1(avgShipRate * workHours),
        personHoursNeeded: round2(shippingPersonHoursNeeded),
        peopleExact: round2(shippingPeopleExact),
        peopleCeil: shippingPeopleCeil,
        confidence: {
          level: shipLevel,
          label: CONFIDENCE_LABELS[shipLevel],
          score: shipAvgScore,
          totalCount: shipTotalSamples
        },
        destinations: destRows
      },
      total: {
        peopleExact: round2(totalPeopleExact),
        peopleSeparateCeil: totalPeopleSeparateCeil,
        peopleCombinedCeil: totalPeopleCombinedCeil,
        availableWorkers: availableWorkers,
        headcountGap: headcountGap,
        recommendedSplit: recommendedSplit
      }
    };
  }

  function simulateShippingCapacity(assignments, shippingLogs, partnersCatalog, config, workHoursPerPerson, asOfDate) {
    var list = Array.isArray(assignments) ? assignments : [];
    var cfg = normalizeConfig(config);
    var hours = clamp(toFiniteNum(workHoursPerPerson, cfg.defaultWorkHoursPerDay), 1, 16);
    var refDate = normYmd(asOfDate) || todayJstYmd();

    var totalWorkers = 0;
    var totalPlanned = 0;
    var totalExpected = 0;
    var totalLow = 0;
    var totalHigh = 0;

    var rows = list.map(function (a, idx) {
      var workers = Math.max(0, toFiniteNum(a && a.workers, 0));
      var planned = Math.max(0, toFiniteNum(a && a.plannedQty, 0));
      var pred = predictShippingRate({
        destination: (a && a.destination) || '',
        partnerId: (a && a.partnerId) || '',
        category: (a && a.category) || '',
        crop: (a && a.crop) || '',
        asOfDate: refDate,
        workHoursPerDay: hours
      }, shippingLogs, partnersCatalog, cfg);

      var expectedQty = Math.round(workers * pred.perPersonDay);
      var lowQty = Math.round(workers * pred.lowPerPersonDay);
      var highQty = Math.round(workers * pred.highPerPersonDay);
      var achievementPct = planned > 0 ? round1((expectedQty / planned) * 100) : null;
      var diffQty = Math.round(expectedQty - planned);

      totalWorkers += workers;
      totalPlanned += planned;
      totalExpected += expectedQty;
      totalLow += lowQty;
      totalHigh += highQty;

      return {
        id: String((a && a.id) || ('sim-' + (idx + 1))),
        destination: (a && a.destination) || pred.partnerInfo.name || '',
        partnerId: (a && a.partnerId) || pred.partnerInfo.id || '',
        crop: (a && a.crop) || '',
        workers: round2(workers),
        plannedQty: round1(planned),
        perPersonDay: pred.perPersonDay,
        expectedQty: expectedQty,
        lowQty: lowQty,
        highQty: highQty,
        achievementPct: achievementPct,
        diffQty: diffQty,
        confidence: pred.confidence,
        basis: pred.basis
      };
    });

    return {
      workHoursPerPerson: hours,
      rows: rows,
      totals: {
        workers: round2(totalWorkers),
        plannedQty: round1(totalPlanned),
        expectedQty: totalExpected,
        lowQty: totalLow,
        highQty: totalHigh,
        achievementPct: totalPlanned > 0 ? round1((totalExpected / totalPlanned) * 100) : null,
        diffQty: Math.round(totalExpected - totalPlanned)
      }
    };
  }

  function evaluateWalkForward(rawLogs, predictorFn, cfg) {
    var filtered = filterLogsBySource(rawLogs, cfg.includeAutoRecords)
      .filter(function (l) {
        if (!l || typeof l !== 'object') return false;
        var qty = toFiniteNum(l.quantity, 0);
        var workers = toFiniteNum(l.workers, 0);
        var ph = toFiniteNum(l.personHours, 0);
        var hours = toFiniteNum(l.hours, cfg.defaultWorkHoursPerDay);
        var effPh = ph > 0 ? ph : (workers * (hours > 0 ? hours : cfg.defaultWorkHoursPerDay));
        return qty > 0 && effPh > 0;
      })
      .slice()
      .sort(function (a, b) {
        var da = normYmd(a.date || '');
        var db = normYmd(b.date || '');
        if (da !== db) return da < db ? -1 : 1;
        return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      });

    var points = [];
    for (var i = 1; i < filtered.length; i++) {
      var cur = filtered[i];
      var history = filtered.slice(0, i);
      var qty = toFiniteNum(cur.quantity, 0);
      var workers = toFiniteNum(cur.workers, 0);
      var hours = toFiniteNum(cur.hours, cfg.defaultWorkHoursPerDay);
      if (hours <= 0) hours = cfg.defaultWorkHoursPerDay;
      var ph = toFiniteNum(cur.personHours, 0) > 0 ? toFiniteNum(cur.personHours, 0) : (workers * hours);
      var actualRate = qty / ph;
      var pred = predictorFn(cur, history);
      var predRate = pred && pred.perPersonHour > 0 ? pred.perPersonHour : 0;
      if (!(actualRate > 0) || !(predRate > 0)) continue;
      var errPct = (Math.abs(predRate - actualRate) / actualRate) * 100;
      var accPct = Math.max(0, 100 - errPct);
      points.push({
        date: normYmd(cur.date || ''),
        label: String(cur.fieldName || cur.destination || cur.crop || ''),
        actualRate: round2(actualRate),
        predictedRate: round2(predRate),
        errorPct: round1(errPct),
        accuracyPct: round1(accPct)
      });
    }

    if (!points.length) {
      return {
        totalRecords: filtered.length,
        evaluatedCount: 0,
        mapePct: null,
        accuracyPct: null,
        earlyAccuracyPct: null,
        recentAccuracyPct: null,
        trend: []
      };
    }

    var avg = function (arr, key) {
      if (!arr.length) return null;
      var s = arr.reduce(function (acc, p) { return acc + p[key]; }, 0);
      return round1(s / arr.length);
    };

    var halfIdx = Math.max(1, Math.floor(points.length / 2));
    var early = points.slice(0, halfIdx);
    var recent = points.slice(Math.max(0, points.length - 10));

    return {
      totalRecords: filtered.length,
      evaluatedCount: points.length,
      mapePct: avg(points, 'errorPct'),
      accuracyPct: avg(points, 'accuracyPct'),
      earlyAccuracyPct: avg(early, 'accuracyPct'),
      recentAccuracyPct: avg(recent, 'accuracyPct'),
      trend: points.slice(Math.max(0, points.length - 20))
    };
  }

  function evaluateAccuracy(harvestLogs, shippingLogs, catalogs, config) {
    var cats = (catalogs && typeof catalogs === 'object') ? catalogs : {};
    var fieldsCatalog = Array.isArray(cats.fields) ? cats.fields : [];
    var partnersCatalog = Array.isArray(cats.partners) ? cats.partners : [];
    var cfg = normalizeConfig(config);

    var harvest = evaluateWalkForward(harvestLogs, function (cur, history) {
      return predictHarvestRate({
        crop: cur.crop || '',
        fieldId: cur.fieldId || '',
        fieldName: cur.fieldName || '',
        conditionTags: cur.conditionTags || [],
        asOfDate: cur.date || todayJstYmd()
      }, history, fieldsCatalog, cfg);
    }, cfg);

    var shipping = evaluateWalkForward(shippingLogs, function (cur, history) {
      return predictShippingRate({
        destination: cur.destination || '',
        partnerId: cur.partnerId || '',
        category: cur.category || '',
        crop: cur.crop || '',
        asOfDate: cur.date || todayJstYmd()
      }, history, partnersCatalog, cfg);
    }, cfg);

    return {
      harvest: harvest,
      shipping: shipping
    };
  }

  return {
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    FIELD_CONDITION_TAGS: FIELD_CONDITION_TAGS,
    CONFIDENCE_LABELS: CONFIDENCE_LABELS,
    normalizeConfig: normalizeConfig,
    normalizeFieldInfo: normalizeFieldInfo,
    getAreaBand: getAreaBand,
    getRidgeWidthBand: getRidgeWidthBand,
    computeFieldSimilarity: computeFieldSimilarity,
    recencyWeight: recencyWeight,
    winsorizeRates: winsorizeRates,
    predictHarvestRate: predictHarvestRate,
    predictShippingRate: predictShippingRate,
    calculatePlan: calculatePlan,
    simulateShippingCapacity: simulateShippingCapacity,
    evaluateAccuracy: evaluateAccuracy,
    todayJstYmd: todayJstYmd,
    round1: round1,
    round2: round2,
    round3: round3,
    normKey: normKey
  };
});
