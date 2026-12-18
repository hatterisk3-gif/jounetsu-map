/**
 * 情熱MAP 通知・気象アラート UI (notifications.js)
 *   - ① アプリ内通知（バナー + 🔔お知らせ連携）
 *   - ② メール通知・③ Web Push 通知の設定モーダル
 *   - 送信先・チェック時刻・判定条件・判定地点のカスタマイズ
 */
(function (global) {
  'use strict';

  const RAIN_CACHE_TTL_MS = 15 * 60 * 1000;
  const HV_CACHE_TTL_MS = 15 * 60 * 1000;
  const TIME_SLOTS = [
    '06:00', '07:00', '08:00', '09:00', '10:00', '11:00',
    '12:00', '13:00', '14:00', '15:00', '16:00', '17:00',
    '18:00', '19:00', '20:00', '21:00', '22:00'
  ];
  const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'];

  const state = {
    config: null,
    draft: null,
    activeRuleKey: 'rain_tomorrow',
    memberSearch: '',
    loading: false,
    saving: false,
    busyAction: '',
    statusBox: null,
    localPushSubscribed: false,
    localPushEndpoint: '',
    initTriggered: false,
    deepLinkHandled: false,
    hvPollTimer: null
  };

  function buildDefaultRainRule() {
    return {
      key: 'rain_tomorrow',
      name: '明日の雨予報アラート',
      description: '明日の予想降水量が基準値以上の場合に通知します',
      enabled: true,
      condition: { minRainMm: 5, minProbPct: 0, dayOffset: 1 },
      schedule: { times: ['18:00'], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
      channels: { inApp: true, email: true, webPush: true },
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
  }

  function buildDefaultHouseVentRule() {
    return {
      key: 'house_ventilation',
      name: 'ハウス換気（外気温）アラート',
      description: '外気温が設定温度を超過・下回ったとき、または近づいたときにハウスの開閉を通知します',
      enabled: false,
      condition: {
        openTempC: 22,
        closeTempC: 15,
        sustainMinutes: 30,
        forecastEnabled: true,
        forecastLeadMinutes: 60,
        forecastMarginC: 2.0,
        cooldownMinutes: 120
      },
      schedule: {
        activeStartHour: 6,
        activeEndHour: 20,
        checkIntervalMinutes: 15,
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6]
      },
      channels: { inApp: true, email: true, webPush: true },
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
  }

  function ensureDraftRules(settings) {
    if (!settings || typeof settings !== 'object') return;
    if (!Array.isArray(settings.rules)) settings.rules = [];
    if (!settings.rules.some(function (r) { return r && r.key === 'rain_tomorrow'; })) {
      settings.rules.unshift(buildDefaultRainRule());
    }
    if (!settings.rules.some(function (r) { return r && r.key === 'house_ventilation'; })) {
      settings.rules.push(buildDefaultHouseVentRule());
    }
  }

  function getRuleByKey(settings, key) {
    const rules = (settings && Array.isArray(settings.rules)) ? settings.rules : [];
    const hit = rules.find(function (r) { return r && r.key === key; });
    if (hit) return hit;
    return key === 'house_ventilation' ? buildDefaultHouseVentRule() : buildDefaultRainRule();
  }

  function getActiveDraftRule() {
    if (!state.draft) return buildDefaultRainRule();
    ensureDraftRules(state.draft);
    return getRuleByKey(state.draft, state.activeRuleKey);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function cloneJson(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function getJstYmd(offsetDays) {
    const d = new Date(Date.now() + 9 * 3600 * 1000 + (Number(offsetDays) || 0) * 86400000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function formatShortDateJa(ymd) {
    const parts = String(ymd || '').split('-');
    if (parts.length !== 3) return String(ymd || '');
    const m = Number(parts[1]);
    const d = Number(parts[2]);
    const dt = new Date(Date.UTC(Number(parts[0]), m - 1, d, 12, 0, 0));
    return m + '/' + d + ' (' + (WEEKDAY_LABELS[dt.getUTCDay()] || '') + ')';
  }

  function isEmail(s) {
    return /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/.test(String(s || '').trim());
  }

  function isAdminRoleStr(role) {
    const r = String(role || '').toLowerCase();
    return r === 'developer' || r === 'owner' || r === 'admin' || r === '管理者';
  }

  function getRoleBadgeLabel(role) {
    const r = String(role || '').toLowerCase();
    if (r === 'developer') return '開発者';
    if (r === 'owner') return 'オーナー';
    if (r === 'admin') return '管理者';
    return '作業者';
  }

  function currentUserName() {
    try {
      return (typeof currentUser !== 'undefined' && currentUser) ||
        localStorage.getItem('passionMapUserName') ||
        '';
    } catch (e) {
      return '';
    }
  }

  function hasActiveSession() {
    try {
      if (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.getSession === 'function') {
        const s = global.PassionMapSupabaseBridge.getSession();
        if (s && s.accessToken) return true;
      }
      return Boolean(localStorage.getItem('passionMapUserId') && localStorage.getItem('passionMapUserPw'));
    } catch (e) {
      return false;
    }
  }

  function isIosNonStandalone() {
    try {
      const ua = navigator.userAgent || '';
      const isIos = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (!isIos) return false;
      const standalone = window.navigator.standalone === true ||
        (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
      return !standalone;
    } catch (e) {
      return false;
    }
  }

  function detectDeviceLabel() {
    try {
      const ua = navigator.userAgent || '';
      if (/iphone/i.test(ua)) return 'iPhone PWA';
      if (/ipad/i.test(ua)) return 'iPad';
      if (/android/i.test(ua)) return 'Android 端末';
      if (/windows/i.test(ua)) return 'Windows PC';
      if (/macintosh|mac os x/i.test(ua)) return 'Mac';
      return 'ブラウザ';
    } catch (e) {
      return 'ブラウザ';
    }
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  async function callBridgeAction(action, params) {
    if (typeof global.callGAS === 'function') {
      return await global.callGAS(action, params || {}, 1, { timeoutMs: 30000 });
    }
    throw new Error('APIクライアントが準備できていません');
  }

  async function getActiveSwRegistration() {
    if (!('serviceWorker' in navigator)) return null;
    try {
      const direct = await navigator.serviceWorker.getRegistration();
      if (direct) return direct;
    } catch (e) {}
    try {
      return await Promise.race([
        navigator.serviceWorker.ready,
        new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 3500); })
      ]);
    } catch (e) {
      return null;
    }
  }

  async function syncLocalPushState() {
    state.localPushSubscribed = false;
    state.localPushEndpoint = '';
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    try {
      const reg = await getActiveSwRegistration();
      if (!reg || !reg.pushManager) return;
      const sub = await reg.pushManager.getSubscription();
      if (sub && sub.endpoint) {
        state.localPushSubscribed = true;
        state.localPushEndpoint = String(sub.endpoint);
      }
    } catch (e) {}
  }

  function computePolygonsCentroidFromMemory() {
    try {
      if (typeof loadedPolygons === 'undefined' || !loadedPolygons || typeof loadedPolygons !== 'object') return null;
      let sumLat = 0, sumLng = 0, count = 0;
      Object.keys(loadedPolygons).forEach(function (pid) {
        const p = loadedPolygons[pid];
        if (!p || p.isMarker || !Array.isArray(p.coords) || !p.coords.length) return;
        let fLat = 0, fLng = 0, fCnt = 0;
        p.coords.forEach(function (pt) {
          if (!pt) return;
          const lat = Array.isArray(pt) ? Number(pt[0]) : Number(pt.lat);
          const lng = Array.isArray(pt) ? Number(pt[1]) : Number(pt.lng);
          if (isFinite(lat) && isFinite(lng)) {
            fLat += lat;
            fLng += lng;
            fCnt++;
          }
        });
        if (fCnt > 0) {
          sumLat += fLat / fCnt;
          sumLng += fLng / fCnt;
          count++;
        }
      });
      if (!count) return null;
      return {
        lat: Math.round((sumLat / count) * 10000) / 10000,
        lng: Math.round((sumLng / count) * 10000) / 10000,
        label: '登録圃場の中心（' + count + '筆）'
      };
    } catch (e) {
      return null;
    }
  }

  function resolveLocationClientSide(cfg, settings) {
    const loc = (settings && settings.location) || {};
    if (loc.mode === 'custom' && loc.lat != null && loc.lng != null) {
      return { lat: Number(loc.lat), lng: Number(loc.lng), label: loc.label || ('指定地点 (' + loc.lat + ', ' + loc.lng + ')') };
    }
    const fields = (cfg && Array.isArray(cfg.fields)) ? cfg.fields : [];
    if (loc.mode === 'field' && loc.fieldId) {
      const hit = fields.find(function (f) { return f.id === loc.fieldId || f.legacyId === loc.fieldId; });
      if (hit) return { lat: hit.lat, lng: hit.lng, label: hit.name };
    }
    if (cfg && cfg.resolvedLocation && isFinite(Number(cfg.resolvedLocation.lat)) && isFinite(Number(cfg.resolvedLocation.lng))) {
      return cfg.resolvedLocation;
    }
    const mem = computePolygonsCentroidFromMemory();
    if (mem) return mem;
    if (typeof map !== 'undefined' && map && typeof map.getCenter === 'function') {
      const c = map.getCenter();
      if (c) {
        return {
          lat: Math.round(c.lat() * 10000) / 10000,
          lng: Math.round(c.lng() * 10000) / 10000,
          label: '現在の地図中心'
        };
      }
    }
    return null;
  }

  async function fetchOpenMeteoForecastClient(lat, lng, dayOffset) {
    const daysNeeded = Math.max(3, (Number(dayOffset) || 1) + 1);
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) +
      '&longitude=' + encodeURIComponent(lng) +
      '&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max' +
      '&hourly=precipitation,precipitation_probability&forecast_days=' + daysNeeded + '&timezone=Asia%2FTokyo';

    const res = await fetch(url);
    if (!res.ok) throw new Error('Open-Meteo HTTP ' + res.status);
    const data = await res.json();
    const daily = (data && data.daily) || {};
    const hourly = (data && data.hourly) || {};
    const targetDate = getJstYmd(dayOffset);
    const times = Array.isArray(daily.time) ? daily.time : [];
    let idx = times.indexOf(targetDate);
    if (idx < 0 && times.length > dayOffset) idx = dayOffset;
    if (idx < 0) throw new Error('対象日の予報データを取得できませんでした');

    const rainMm = Math.round((Number((daily.precipitation_sum || [])[idx] || 0)) * 10) / 10;
    const probMax = Math.round(Number((daily.precipitation_probability_max || [])[idx] || 0));
    const tMax = Number((daily.temperature_2m_max || [])[idx]);
    const tMin = Number((daily.temperature_2m_min || [])[idx]);

    const hTimes = Array.isArray(hourly.time) ? hourly.time : [];
    const hPrecip = Array.isArray(hourly.precipitation) ? hourly.precipitation : [];
    let peakHour = '';
    let peakMmPerH = 0;
    const rainyHours = [];
    for (let i = 0; i < hTimes.length; i++) {
      const t = String(hTimes[i] || '');
      if (t.indexOf(targetDate + 'T') !== 0) continue;
      const h = Number(t.slice(11, 13));
      const p = Number(hPrecip[i] || 0);
      if (p > peakMmPerH) {
        peakMmPerH = Math.round(p * 10) / 10;
        peakHour = pad2(h) + '時';
      }
      if (p >= 0.5) rainyHours.push(h);
    }
    let rainWindowText = '';
    if (rainyHours.length) {
      const firstH = rainyHours[0];
      const lastH = rainyHours[rainyHours.length - 1];
      rainWindowText = firstH === lastH ? (pad2(firstH) + '時頃') : (pad2(firstH) + '時〜' + pad2(lastH) + '時頃');
    }

    return {
      targetDate: targetDate,
      dateLabel: formatShortDateJa(targetDate),
      rainMm: rainMm,
      probMax: probMax,
      tMax: isFinite(tMax) ? Math.round(tMax * 10) / 10 : null,
      tMin: isFinite(tMin) ? Math.round(tMin * 10) / 10 : null,
      peakHour: peakHour,
      peakMmPerH: peakMmPerH,
      rainWindowText: rainWindowText
    };
  }

  function getJstNowInfo(nowMs) {
    const d = new Date((nowMs || Date.now()) + 9 * 3600 * 1000);
    return {
      ymd: d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      dayOfWeek: d.getUTCDay()
    };
  }

  function isWithinActiveHours(hour, startHour, endHour) {
    if (startHour <= endHour) return hour >= startHour && hour <= endHour;
    return hour >= startHour || hour <= endHour;
  }

  function round1(n) {
    return Math.round((Number(n) || 0) * 10) / 10;
  }

  function parseJstIsoMs(timeStr) {
    const s = String(timeStr || '').trim();
    if (!s) return NaN;
    const hasTz = /(?:Z|[+-]\d{2}:\d{2})$/.test(s);
    return Date.parse(hasTz ? s : (s + '+09:00'));
  }

  function buildInterpolated15MinSamplesFromHourly(hTimes, hTemps) {
    const hourlyPoints = [];
    for (let i = 0; i < hTimes.length; i++) {
      const tStr = String(hTimes[i] || '');
      const ms = parseJstIsoMs(tStr);
      const val = Number(hTemps[i]);
      if (!isFinite(ms) || !isFinite(val)) continue;
      hourlyPoints.push({ timeMs: ms, timeStr: tStr, tempC: round1(val) });
    }
    if (!hourlyPoints.length) return [];
    const out = [];
    for (let i = 0; i < hourlyPoints.length; i++) {
      const cur = hourlyPoints[i];
      out.push(cur);
      const next = hourlyPoints[i + 1];
      if (!next || next.timeMs - cur.timeMs !== 3600000) continue;
      for (let q = 1; q <= 3; q++) {
        const ms = cur.timeMs + q * 15 * 60000;
        const d = new Date(ms + 9 * 3600 * 1000);
        const tStr = d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) +
          'T' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
        out.push({
          timeMs: ms,
          timeStr: tStr,
          tempC: round1(cur.tempC + ((next.tempC - cur.tempC) * q) / 4)
        });
      }
    }
    return out;
  }

  async function fetchHouseVentilationClient(lat, lng) {
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) +
      '&longitude=' + encodeURIComponent(lng) +
      '&current=temperature_2m&minutely_15=temperature_2m&hourly=temperature_2m' +
      '&past_minutely_15=16&forecast_days=2&timezone=Asia%2FTokyo';

    const res = await fetch(url);
    if (!res.ok) throw new Error('Open-Meteo HTTP ' + res.status);
    const data = await res.json();
    const curObj = (data && data.current) || {};
    const m15 = (data && data.minutely_15) || {};
    const hourly = (data && data.hourly) || {};

    const mTimes = Array.isArray(m15.time) ? m15.time : [];
    const mTemps = Array.isArray(m15.temperature_2m) ? m15.temperature_2m : [];
    let samples = [];
    for (let i = 0; i < mTimes.length; i++) {
      const tStr = String(mTimes[i] || '');
      const ms = parseJstIsoMs(tStr);
      const val = Number(mTemps[i]);
      if (!isFinite(ms) || !isFinite(val)) continue;
      samples.push({ timeMs: ms, timeStr: tStr, tempC: round1(val) });
    }
    if (samples.length < 4) {
      const hTimes = Array.isArray(hourly.time) ? hourly.time : [];
      const hTemps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
      samples = buildInterpolated15MinSamplesFromHourly(hTimes, hTemps);
    }
    samples.sort(function (a, b) { return a.timeMs - b.timeMs; });

    let currentTempC = isFinite(Number(curObj.temperature_2m)) ? round1(curObj.temperature_2m) : NaN;
    if (!isFinite(currentTempC) && samples.length) {
      const nowMs = Date.now();
      const past = samples.filter(function (s) { return s.timeMs <= nowMs; });
      currentTempC = past.length ? past[past.length - 1].tempC : samples[0].tempC;
    }
    if (!isFinite(currentTempC)) throw new Error('現在の外気温データを取得できませんでした');
    return { currentTempC: currentTempC, samples: samples };
  }

  function calcSustainedMinutesClient(pastSamples, nowMs, predicate) {
    let earliestMs = null;
    for (let i = pastSamples.length - 1; i >= 0; i--) {
      const s = pastSamples[i];
      if (!predicate(s.tempC)) break;
      earliestMs = s.timeMs;
    }
    if (earliestMs == null) return 0;
    return Math.max(0, Math.round((nowMs - earliestMs) / 60000));
  }

  function evaluateHouseVentilationClient(data, cond, nowMs) {
    nowMs = nowMs || Date.now();
    const targetDate = getJstNowInfo(nowMs).ymd;
    const currentTempC = data.currentTempC;
    const pastSamples = data.samples.filter(function (s) { return s.timeMs <= nowMs; });
    const sustainMs = Math.max(0, Number(cond.sustainMinutes || 0)) * 60000;
    const windowSamples = pastSamples.filter(function (s) { return s.timeMs >= nowMs - sustainMs; });

    const leadMin = Math.max(0, Number(cond.forecastLeadMinutes || 0));
    const futureSamples = data.samples.filter(function (s) { return s.timeMs > nowMs && s.timeMs <= nowMs + leadMin * 60000; });
    let forecastMaxC = null;
    let forecastMinC = null;
    futureSamples.forEach(function (s) {
      if (forecastMaxC == null || s.tempC > forecastMaxC) forecastMaxC = s.tempC;
      if (forecastMinC == null || s.tempC < forecastMinC) forecastMinC = s.tempC;
    });

    const openTemp = Number(cond.openTempC);
    const closeTemp = Number(cond.closeTempC);
    const sustainMin = Number(cond.sustainMinutes || 0);
    const marginC = Number(cond.forecastMarginC || 0);

    const isOpen = function (t) { return t >= openTemp; };
    const isClose = function (t) { return t <= closeTemp; };

    if (isOpen(currentTempC)) {
      const sustainedMinutes = calcSustainedMinutesClient(pastSamples, nowMs, isOpen);
      const ok = sustainMin <= 0 || (windowSamples.length > 0 && windowSamples.every(function (s) { return isOpen(s.tempC); }));
      if (ok) {
        return {
          alertKind: 'open',
          matched: true,
          targetDate: targetDate,
          currentTempC: currentTempC,
          sustainedMinutes: sustainedMinutes,
          forecastTempC: null,
          forecastTimeLabel: '',
          forecastMaxC: forecastMaxC,
          forecastMinC: forecastMinC,
          reasonText: sustainMin > 0
            ? ('外気温 ' + currentTempC + '℃（開ける基準 ' + openTemp + '℃以上を ' + sustainedMinutes + '分継続）')
            : ('外気温 ' + currentTempC + '℃（開ける基準 ' + openTemp + '℃以上に到達）')
        };
      }
    }

    if (isClose(currentTempC)) {
      const sustainedMinutes = calcSustainedMinutesClient(pastSamples, nowMs, isClose);
      const ok = sustainMin <= 0 || (windowSamples.length > 0 && windowSamples.every(function (s) { return isClose(s.tempC); }));
      if (ok) {
        return {
          alertKind: 'close',
          matched: true,
          targetDate: targetDate,
          currentTempC: currentTempC,
          sustainedMinutes: sustainedMinutes,
          forecastTempC: null,
          forecastTimeLabel: '',
          forecastMaxC: forecastMaxC,
          forecastMinC: forecastMinC,
          reasonText: sustainMin > 0
            ? ('外気温 ' + currentTempC + '℃（閉める基準 ' + closeTemp + '℃以下を ' + sustainedMinutes + '分継続）')
            : ('外気温 ' + currentTempC + '℃（閉める基準 ' + closeTemp + '℃以下に到達）')
        };
      }
    }

    if (cond.forecastEnabled && leadMin > 0 && futureSamples.length) {
      if (currentTempC < openTemp) {
        const preOpenHit = futureSamples.find(function (s) {
          return s.tempC >= openTemp - marginC && (s.tempC > currentTempC || s.tempC >= openTemp);
        });
        if (preOpenHit) {
          const timeLabel = preOpenHit.timeStr.slice(11, 16) || '';
          return {
            alertKind: 'pre_open',
            matched: true,
            targetDate: targetDate,
            currentTempC: currentTempC,
            sustainedMinutes: 0,
            forecastTempC: preOpenHit.tempC,
            forecastTimeLabel: timeLabel,
            forecastMaxC: forecastMaxC,
            forecastMinC: forecastMinC,
            reasonText: timeLabel + '頃に ' + preOpenHit.tempC + '℃ 予想（現在 ' + currentTempC + '℃ ／ 開ける基準 ' + openTemp + '℃ に接近）'
          };
        }
      }
      if (currentTempC > closeTemp) {
        const preCloseHit = futureSamples.find(function (s) {
          return s.tempC <= closeTemp + marginC && (s.tempC < currentTempC || s.tempC <= closeTemp);
        });
        if (preCloseHit) {
          const timeLabel = preCloseHit.timeStr.slice(11, 16) || '';
          return {
            alertKind: 'pre_close',
            matched: true,
            targetDate: targetDate,
            currentTempC: currentTempC,
            sustainedMinutes: 0,
            forecastTempC: preCloseHit.tempC,
            forecastTimeLabel: timeLabel,
            forecastMaxC: forecastMaxC,
            forecastMinC: forecastMinC,
            reasonText: timeLabel + '頃に ' + preCloseHit.tempC + '℃ 予想（現在 ' + currentTempC + '℃ ／ 閉める基準 ' + closeTemp + '℃ に接近）'
          };
        }
      }
    }

    let waitReason = '現在 ' + currentTempC + '℃（開ける ' + openTemp + '℃以上 / 閉める ' + closeTemp + '℃以下の範囲外）';
    if (isOpen(currentTempC) && sustainMin > 0) {
      waitReason = '現在 ' + currentTempC + '℃（開ける基準到達中: ' + calcSustainedMinutesClient(pastSamples, nowMs, isOpen) + '分 / 必要継続 ' + sustainMin + '分）';
    } else if (isClose(currentTempC) && sustainMin > 0) {
      waitReason = '現在 ' + currentTempC + '℃（閉める基準到達中: ' + calcSustainedMinutesClient(pastSamples, nowMs, isClose) + '分 / 必要継続 ' + sustainMin + '分）';
    }

    return {
      alertKind: 'none',
      matched: false,
      targetDate: targetDate,
      currentTempC: currentTempC,
      sustainedMinutes: 0,
      forecastTempC: null,
      forecastTimeLabel: '',
      forecastMaxC: forecastMaxC,
      forecastMinC: forecastMinC,
      reasonText: waitReason
    };
  }

  function isCurrentUserInRuleRecipients(cfg, rule) {
    if (!rule || !rule.recipients) return true;
    const mode = rule.recipients.mode || 'all';
    if (mode === 'all') return true;
    if (mode === 'admins') return Boolean(cfg && cfg.isAdmin);
    if (mode === 'selected') {
      const curId = cfg && cfg.currentMember && cfg.currentMember.id;
      if (!curId) return false;
      return Array.isArray(rule.recipients.memberIds) && rule.recipients.memberIds.indexOf(curId) >= 0;
    }
    return true;
  }

  function ensureBannerStack() {
    if (!document.body) return null;
    let stack = document.getElementById('pmWeatherBannerStack');
    if (stack) return stack;
    stack = document.createElement('div');
    stack.id = 'pmWeatherBannerStack';
    stack.className = 'pm-weather-banner-stack';
    document.body.appendChild(stack);
    return stack;
  }

  function cleanupBannerStackIfEmpty() {
    const stack = document.getElementById('pmWeatherBannerStack');
    if (stack && stack.children.length === 0) stack.remove();
  }

  function removeWeatherAlertBanner() {
    const existing = document.getElementById('pmWeatherAlertBanner');
    if (existing) existing.remove();
    cleanupBannerStackIfEmpty();
  }

  function removeHouseVentBanner() {
    const existing = document.getElementById('pmHouseVentBanner');
    if (existing) existing.remove();
    cleanupBannerStackIfEmpty();
  }

  function showWeatherAlertBanner(info) {
    removeWeatherAlertBanner();
    const stack = ensureBannerStack();
    if (!stack) return;

    const banner = document.createElement('div');
    banner.id = 'pmWeatherAlertBanner';
    banner.className = 'pm-weather-banner';
    banner.setAttribute('role', 'status');

    const detailParts = [
      '合計 ' + info.rainMm + 'mm',
      '降水確率 ' + info.probMax + '%'
    ];
    if (info.rainWindowText) {
      detailParts.push(info.rainWindowText + (info.peakHour ? ('（ピーク ' + info.peakHour + ' ' + info.peakMmPerH + 'mm/h）') : ''));
    }
    if (info.locationLabel) detailParts.push('地点: ' + info.locationLabel);

    banner.innerHTML =
      '<div class="pm-weather-banner-row">' +
      '  <div class="pm-weather-banner-icon">☔</div>' +
      '  <div class="pm-weather-banner-body">' +
      '    <div class="pm-weather-banner-title">' + esc(info.title) + '</div>' +
      '    <div class="pm-weather-banner-detail">' + esc(detailParts.join(' ／ ')) + '</div>' +
      '    <div class="pm-weather-banner-actions">' +
      '      <button type="button" class="pm-weather-banner-btn is-primary" data-pm-banner-weather>☁️ 天気を見る</button>' +
      '      <button type="button" class="pm-weather-banner-btn" data-pm-banner-settings>⚙️ 通知設定</button>' +
      '    </div>' +
      '  </div>' +
      '  <button type="button" class="pm-weather-banner-close" aria-label="閉じる" title="今日は閉じる">×</button>' +
      '</div>';

    banner.querySelector('[data-pm-banner-weather]').addEventListener('click', function () {
      if (typeof global.openWeatherModal === 'function') {
        global.openWeatherModal();
      } else if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
        global._activityNoticeCategoryFilter = 'weather';
        global.openWorkerActivityNoticeModal_();
      }
    });
    banner.querySelector('[data-pm-banner-settings]').addEventListener('click', function () {
      openNotificationSettingsModal('rain_tomorrow');
    });
    banner.querySelector('.pm-weather-banner-close').addEventListener('click', function () {
      try {
        localStorage.setItem('pmRainAlertDismissed:' + info.targetDate, '1');
      } catch (e) {}
      removeWeatherAlertBanner();
    });

    stack.appendChild(banner);
  }

  function showHouseVentBanner(info) {
    removeHouseVentBanner();
    const stack = ensureBannerStack();
    if (!stack) return;

    const kind = info.alertKind || 'open';
    const icon = (kind === 'pre_open') ? '🌤️' : ((kind === 'pre_close') ? '🌆' : '🪟');
    const kindCls = 'is-vent-' + kind.replace('_', '-');

    const banner = document.createElement('div');
    banner.id = 'pmHouseVentBanner';
    banner.className = 'pm-weather-banner ' + kindCls;
    banner.setAttribute('role', 'status');

    const detailParts = [
      '現在 ' + info.currentTempC + '℃',
      '開 ' + info.openTempC + '℃以上 / 閉 ' + info.closeTempC + '℃以下'
    ];
    if (info.forecastMaxC != null && info.forecastMinC != null) {
      detailParts.push('予想範囲 ' + info.forecastMinC + '〜' + info.forecastMaxC + '℃');
    }
    if (info.locationLabel) detailParts.push('地点: ' + info.locationLabel);

    banner.innerHTML =
      '<div class="pm-weather-banner-row">' +
      '  <div class="pm-weather-banner-icon">' + icon + '</div>' +
      '  <div class="pm-weather-banner-body">' +
      '    <div class="pm-weather-banner-title">' + esc(info.title) + '</div>' +
      '    <div class="pm-weather-banner-detail">' + esc(detailParts.join(' ／ ')) + '</div>' +
      '    <div class="pm-weather-banner-actions">' +
      '      <button type="button" class="pm-weather-banner-btn is-primary" data-pm-hv-settings>🌡️ 換気設定</button>' +
      '      <button type="button" class="pm-weather-banner-btn" data-pm-hv-weather>☁️ 天気を見る</button>' +
      '    </div>' +
      '  </div>' +
      '  <button type="button" class="pm-weather-banner-close" aria-label="閉じる" title="しばらく閉じる">×</button>' +
      '</div>';

    banner.querySelector('[data-pm-hv-settings]').addEventListener('click', function () {
      openNotificationSettingsModal('house_ventilation');
    });
    banner.querySelector('[data-pm-hv-weather]').addEventListener('click', function () {
      if (typeof global.openWeatherModal === 'function') {
        global.openWeatherModal();
      } else if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
        global._activityNoticeCategoryFilter = 'weather';
        global.openWorkerActivityNoticeModal_();
      }
    });
    banner.querySelector('.pm-weather-banner-close').addEventListener('click', function () {
      try {
        if (info.dismissKey) localStorage.setItem('pmHouseVentDismissed:' + info.dismissKey, '1');
      } catch (e) {}
      removeHouseVentBanner();
    });

    stack.appendChild(banner);
  }

  function pushWeatherNoticeToActivityFeed(info) {
    if (typeof global.pushWeatherAlertActivityNotice_ !== 'function') return;
    global.pushWeatherAlertActivityNotice_({
      id: info.id || ('weather_rain_tomorrow_' + info.targetDate),
      workDate: info.targetDate,
      title: info.title,
      rainMm: info.rainMm,
      probMax: info.probMax,
      peakHour: info.peakHour,
      peakMmPerH: info.peakMmPerH,
      locationLabel: info.locationLabel,
      preview: info.preview
    });
  }

  function syncRecentInAppDeliveries(cfg) {
    const list = (cfg && Array.isArray(cfg.deliveries)) ? cfg.deliveries : [];
    const curId = cfg && cfg.currentMember && cfg.currentMember.id;
    const cutoff = Date.now() - 72 * 3600 * 1000;
    list.forEach(function (d) {
      if (!d || d.channel !== 'in_app' || d.status !== 'sent') return;
      const createdMs = Date.parse(d.created_at || '');
      if (!isFinite(createdMs) || createdMs < cutoff) return;
      if (d.recipient_target && String(d.recipient_target).indexOf('member:') === 0) {
        if (!curId || d.recipient_target !== ('member:' + curId)) return;
      }
      const p = (d.payload && typeof d.payload === 'object') ? d.payload : {};
      if (Array.isArray(p.memberIds) && curId && p.memberIds.indexOf(curId) < 0) return;
      if (typeof global.pushWeatherAlertActivityNotice_ === 'function') {
        const isHv = d.rule_key === 'house_ventilation';
        global.pushWeatherAlertActivityNotice_({
          id: 'srv_inapp_' + String(d.id),
          savedAt: createdMs,
          workDate: String(d.target_date || '').slice(0, 10),
          title: String(d.title || (isHv ? '🪟 ハウス換気アラート' : '☔ 雨予報アラート')),
          rainMm: p.rainMm,
          probMax: p.probMax,
          peakHour: p.peakHour || '',
          peakMmPerH: p.peakMmPerH || 0,
          locationLabel: p.locationLabel || '',
          preview: String(d.body || '').replace(/\n+/g, ' ／ ')
        });
      }
    });
  }

  function handleOpenNoticeDeepLinkOnce() {
    if (state.deepLinkHandled) return;
    try {
      const sp = new URLSearchParams(window.location.search || '');
      const openNotice = sp.get('openNotice');
      if (!openNotice) return;
      state.deepLinkHandled = true;
      sp.delete('openNotice');
      const nextSearch = sp.toString();
      const nextUrl = window.location.pathname + (nextSearch ? ('?' + nextSearch) : '') + (window.location.hash || '');
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', nextUrl);
      }
      setTimeout(function () {
        if (openNotice === 'settings') {
          openNotificationSettingsModal();
        } else if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
          global._activityNoticeCategoryFilter = 'weather';
          global.openWorkerActivityNoticeModal_();
        } else if (typeof global.openWeatherModal === 'function') {
          global.openWeatherModal();
        }
      }, 450);
    } catch (e) {}
  }

  async function checkRainAlertInApp(opts) {
    opts = opts || {};
    if (!hasActiveSession()) return null;
    try {
      const orgId = (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.getCurrentOrgId === 'function')
        ? await global.PassionMapSupabaseBridge.getCurrentOrgId().catch(function () { return 'default'; })
        : 'default';
      const cacheKey = 'pmRainAlertCache:' + orgId;
      let cfg = opts.config || null;

      if (!opts.force && !cfg) {
        try {
          const cachedRaw = sessionStorage.getItem(cacheKey);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            if (cached && cached.at && (Date.now() - cached.at < RAIN_CACHE_TTL_MS)) {
              if (cached.bannerInfo && !localStorage.getItem('pmRainAlertDismissed:' + cached.bannerInfo.targetDate)) {
                showWeatherAlertBanner(cached.bannerInfo);
              }
              if (cached.bannerInfo) pushWeatherNoticeToActivityFeed(cached.bannerInfo);
              handleOpenNoticeDeepLinkOnce();
              return cached;
            }
          }
        } catch (e) {}
      }

      if (!cfg) {
        cfg = await callBridgeAction('notifications_getConfig', {});
        state.config = cfg;
      }

      syncRecentInAppDeliveries(cfg);
      const settings = cfg && cfg.settings;
      const rule = getRuleByKey(settings, 'rain_tomorrow');
      if (!rule || !rule.enabled || !(rule.channels && rule.channels.inApp) || !isCurrentUserInRuleRecipients(cfg, rule)) {
        removeWeatherAlertBanner();
        if (!opts.skipHouseVent) checkHouseVentAlertInApp({ force: opts.force, config: cfg });
        handleOpenNoticeDeepLinkOnce();
        return null;
      }

      const loc = resolveLocationClientSide(cfg, settings);
      if (!loc) {
        if (!opts.skipHouseVent) checkHouseVentAlertInApp({ force: opts.force, config: cfg });
        handleOpenNoticeDeepLinkOnce();
        return null;
      }

      const forecast = await fetchOpenMeteoForecastClient(loc.lat, loc.lng, rule.condition.dayOffset);
      const matched = forecast.rainMm >= Number(rule.condition.minRainMm || 0) &&
        forecast.probMax >= Number(rule.condition.minProbPct || 0);

      let bannerInfo = null;
      if (matched) {
        const dayWord = rule.condition.dayOffset === 1 ? '明日' : (rule.condition.dayOffset === 0 ? '今日' : (rule.condition.dayOffset + '日後'));
        bannerInfo = {
          id: 'weather_rain_tomorrow_' + forecast.targetDate,
          targetDate: forecast.targetDate,
          title: dayWord + '(' + forecast.dateLabel + ') 雨予報：' + forecast.rainMm + 'mm（基準 ' + rule.condition.minRainMm + 'mm以上）',
          rainMm: forecast.rainMm,
          probMax: forecast.probMax,
          peakHour: forecast.peakHour,
          peakMmPerH: forecast.peakMmPerH,
          rainWindowText: forecast.rainWindowText,
          locationLabel: loc.label,
          preview: '合計 ' + forecast.rainMm + 'mm ／ 降水確率 ' + forecast.probMax + '%' +
            (forecast.rainWindowText ? (' ／ ' + forecast.rainWindowText) : '') + ' ／ ' + loc.label
        };

        try {
          if (!localStorage.getItem('pmRainAlertDismissed:' + forecast.targetDate)) {
            showWeatherAlertBanner(bannerInfo);
          } else {
            removeWeatherAlertBanner();
          }
        } catch (e) {
          showWeatherAlertBanner(bannerInfo);
        }
        pushWeatherNoticeToActivityFeed(bannerInfo);
      } else {
        removeWeatherAlertBanner();
      }

      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), matched: matched, bannerInfo: bannerInfo }));
      } catch (e) {}

      if (!opts.skipHouseVent) {
        checkHouseVentAlertInApp({ force: opts.force, config: cfg });
      }
      handleOpenNoticeDeepLinkOnce();
      return { matched: matched, forecast: forecast, bannerInfo: bannerInfo };
    } catch (err) {
      console.warn('checkRainAlertInApp:', err);
      handleOpenNoticeDeepLinkOnce();
      return null;
    }
  }

  function buildHouseVentBannerTitle(rule, ev) {
    const c = rule.condition;
    if (ev.alertKind === 'open') {
      const sTxt = c.sustainMinutes > 0 ? ('・' + ev.sustainedMinutes + '分継続') : '';
      return '🪟【ハウスを開ける】外気温 ' + ev.currentTempC + '℃（基準 ' + c.openTempC + '℃以上' + sTxt + '）';
    }
    if (ev.alertKind === 'close') {
      const sTxt = c.sustainMinutes > 0 ? ('・' + ev.sustainedMinutes + '分継続') : '';
      return '🪟【ハウスを閉める】外気温 ' + ev.currentTempC + '℃（基準 ' + c.closeTempC + '℃以下' + sTxt + '）';
    }
    if (ev.alertKind === 'pre_open') {
      return '🌤️【開ける事前予報】' + ev.forecastTimeLabel + '頃に ' + ev.forecastTempC + '℃ 予想（現在 ' + ev.currentTempC + '℃ / 基準 ' + c.openTempC + '℃）';
    }
    if (ev.alertKind === 'pre_close') {
      return '🌆【閉める事前予報】' + ev.forecastTimeLabel + '頃に ' + ev.forecastTempC + '℃ 予想（現在 ' + ev.currentTempC + '℃ / 基準 ' + c.closeTempC + '℃）';
    }
    return '🌡️ 外気温 ' + ev.currentTempC + '℃';
  }

  async function checkHouseVentAlertInApp(opts) {
    opts = opts || {};
    if (!hasActiveSession()) return null;
    try {
      const orgId = (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.getCurrentOrgId === 'function')
        ? await global.PassionMapSupabaseBridge.getCurrentOrgId().catch(function () { return 'default'; })
        : 'default';
      const cacheKey = 'pmHouseVentCache:' + orgId;
      let cfg = opts.config || null;

      if (!opts.force && !cfg) {
        try {
          const cachedRaw = sessionStorage.getItem(cacheKey);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            if (cached && cached.at && (Date.now() - cached.at < HV_CACHE_TTL_MS)) {
              if (cached.bannerInfo && !localStorage.getItem('pmHouseVentDismissed:' + cached.bannerInfo.dismissKey)) {
                showHouseVentBanner(cached.bannerInfo);
              }
              if (cached.bannerInfo) pushWeatherNoticeToActivityFeed(cached.bannerInfo);
              return cached;
            }
          }
        } catch (e) {}
      }

      if (!cfg) {
        cfg = await callBridgeAction('notifications_getConfig', {});
        state.config = cfg;
      }

      const settings = cfg && cfg.settings;
      const rule = getRuleByKey(settings, 'house_ventilation');
      if (!rule || !rule.enabled || !(rule.channels && rule.channels.inApp) || !isCurrentUserInRuleRecipients(cfg, rule)) {
        removeHouseVentBanner();
        return null;
      }

      const jstNow = getJstNowInfo();
      const dows = Array.isArray(rule.schedule.daysOfWeek) ? rule.schedule.daysOfWeek : [];
      if (dows.indexOf(jstNow.dayOfWeek) < 0 ||
        !isWithinActiveHours(jstNow.hour, Number(rule.schedule.activeStartHour || 0), Number(rule.schedule.activeEndHour != null ? rule.schedule.activeEndHour : 23))) {
        removeHouseVentBanner();
        return null;
      }

      const loc = resolveLocationClientSide(cfg, settings);
      if (!loc) return null;

      const hvData = await fetchHouseVentilationClient(loc.lat, loc.lng);
      const ev = evaluateHouseVentilationClient(hvData, rule.condition);

      let bannerInfo = null;
      if (ev.matched) {
        const cooldownMin = Math.max(30, Number(rule.condition.cooldownMinutes || 120));
        const dismissBucket = Math.floor(Date.now() / (cooldownMin * 60000));
        const dismissKey = ev.targetDate + ':' + ev.alertKind + ':' + dismissBucket;
        const title = buildHouseVentBannerTitle(rule, ev);
        bannerInfo = {
          id: 'weather_house_vent_' + ev.targetDate + '_' + ev.alertKind + '_' + dismissBucket,
          targetDate: ev.targetDate,
          alertKind: ev.alertKind,
          dismissKey: dismissKey,
          title: title,
          currentTempC: ev.currentTempC,
          openTempC: rule.condition.openTempC,
          closeTempC: rule.condition.closeTempC,
          forecastMaxC: ev.forecastMaxC,
          forecastMinC: ev.forecastMinC,
          locationLabel: loc.label,
          preview: ev.reasonText + ' ／ ' + loc.label
        };

        try {
          if (!localStorage.getItem('pmHouseVentDismissed:' + dismissKey)) {
            showHouseVentBanner(bannerInfo);
          } else {
            removeHouseVentBanner();
          }
        } catch (e) {
          showHouseVentBanner(bannerInfo);
        }
        pushWeatherNoticeToActivityFeed(bannerInfo);
      } else {
        removeHouseVentBanner();
      }

      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), matched: ev.matched, bannerInfo: bannerInfo }));
      } catch (e) {}

      return { matched: ev.matched, evaluation: ev, bannerInfo: bannerInfo };
    } catch (err) {
      console.warn('checkHouseVentAlertInApp:', err);
      return null;
    }
  }

  async function checkWeatherAlertsInApp(opts) {
    opts = opts || {};
    if (!hasActiveSession()) return null;
    try {
      let cfg = opts.config || null;
      if (!cfg) {
        cfg = await callBridgeAction('notifications_getConfig', {});
        state.config = cfg;
      }
      const results = await Promise.all([
        checkRainAlertInApp(Object.assign({}, opts, { config: cfg, skipHouseVent: true })),
        checkHouseVentAlertInApp(Object.assign({}, opts, { config: cfg }))
      ]);
      return { rain: results[0], houseVentilation: results[1] };
    } catch (err) {
      console.warn('checkWeatherAlertsInApp:', err);
      return null;
    }
  }

  // ========================================================================
  // 通知設定モーダル UI
  // ========================================================================
  function ensureModalRoot() {
    let el = document.getElementById('pmNotifyModal');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'pmNotifyModal';
    el.className = 'pm-notify-backdrop';
    el.style.display = 'none';
    el.addEventListener('click', function (ev) {
      if (ev.target === el) closeNotificationSettingsModal();
    });
    document.body.appendChild(el);
    return el;
  }

  function closeNotificationSettingsModal() {
    const el = document.getElementById('pmNotifyModal');
    if (el) el.style.display = 'none';
  }

  function renderModal() {
    const root = ensureModalRoot();
    const cfg = state.config;
    const draft = state.draft;
    if (state.loading || !cfg || !draft) {
      root.innerHTML =
        '<div class="pm-notify-dialog">' +
        '  <div class="pm-notify-header">' +
        '    <div><h3 class="pm-notify-title">🔔 通知設定</h3><div class="pm-notify-subtitle">読み込み中...</div></div>' +
        '    <button type="button" class="pm-notify-close" onclick="PassionMapNotifications.closeSettings()">閉じる ×</button>' +
        '  </div>' +
        '  <div class="pm-notify-body"><div class="pm-notify-card" style="text-align:center; padding:32px;">設定を読み込んでいます...</div></div>' +
        '</div>';
      return;
    }

    const isAdmin = Boolean(cfg.isAdmin);
    ensureDraftRules(draft);
    const rainRule = getRuleByKey(draft, 'rain_tomorrow');
    const hvRule = getRuleByKey(draft, 'house_ventilation');
    const isHvTab = state.activeRuleKey === 'house_ventilation';
    const rule = isHvTab ? hvRule : rainRule;

    const ch = cfg.channelsStatus || {};
    const fields = Array.isArray(cfg.fields) ? cfg.fields : [];
    const members = Array.isArray(cfg.members) ? cfg.members : [];
    const deliveries = Array.isArray(cfg.deliveries) ? cfg.deliveries : [];
    const pushSupported = ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
    const notifPerm = ('Notification' in window) ? Notification.permission : 'unsupported';
    const iosNeedHome = isIosNonStandalone();
    const resolvedLoc = resolveLocationClientSide(cfg, draft);
    const disabledAttr = isAdmin ? '' : ' disabled';

    const statusBadgesHtml =
      '<div class="pm-notify-badges">' +
      '  <span class="pm-notify-badge is-ok">① アプリ内通知：有効</span>' +
      (ch.emailConfigured
        ? '  <span class="pm-notify-badge is-ok">② メール送信：準備OK (' + esc(ch.emailProvider || 'SMTP') + ')</span>'
        : '  <span class="pm-notify-badge is-warn">② メール送信：Secrets未設定</span>') +
      (ch.pushConfigured
        ? '  <span class="pm-notify-badge is-ok">③ Web Push：サーバー準備OK</span>'
        : '  <span class="pm-notify-badge is-warn">③ Web Push：VAPID鍵未設定</span>') +
      (!cfg.edgeDeployed
        ? '  <span class="pm-notify-badge is-warn">Edge Function未デプロイ（①のみローカル動作）</span>'
        : '') +
      '</div>';

    // この端末のWeb Pushカード
    let pushCardBody = '';
    if (!pushSupported) {
      pushCardBody = '<div class="pm-notify-note">このブラウザは Web Push 通知に対応していません。</div>';
    } else if (iosNeedHome) {
      pushCardBody =
        '<div class="pm-notify-result-box is-rain" style="margin-top:0;">' +
        '📱 <strong>iPhone / iPad でプッシュ通知を受け取るには</strong><br>' +
        'Safari 下部の「共有（□↑）」ボタンから <strong>「ホーム画面に追加」</strong> を行い、ホーム画面のアイコンから開いた状態で通知をONにしてください。' +
        '</div>';
    } else if (!ch.pushConfigured) {
      pushCardBody =
        '<div class="pm-notify-note">サーバー側の VAPID 鍵（<code>VAPID_PUBLIC_KEY</code> / <code>VAPID_PRIVATE_KEY</code>）と <code>notifications-dispatch</code> を設定すると、この端末のプッシュ通知を有効化できます。</div>';
    } else {
      const permLabel = notifPerm === 'granted' ? '許可済み' : (notifPerm === 'denied' ? 'ブラウザでブロック中' : '未許可');
      pushCardBody =
        '<div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;">' +
        '  <div>' +
        '    <div style="font-size:13px; font-weight:700;">' + (state.localPushSubscribed ? '✅ この端末はプッシュ通知 ON です' : '🔕 この端末はプッシュ通知 OFF です') + '</div>' +
        '    <div class="pm-notify-note">ブラウザ権限: ' + esc(permLabel) + ' ／ あなたの登録端末数: ' + ((cfg.myPushSubscriptions || []).length) + '台</div>' +
        '  </div>' +
        '  <div style="display:flex; gap:8px;">' +
        (state.localPushSubscribed
          ? '<button type="button" class="pm-notify-btn is-danger" data-pm-act="push-off"' + (state.busyAction ? ' disabled' : '') + '>🔕 この端末をOFFにする</button>'
          : '<button type="button" class="pm-notify-btn is-primary" data-pm-act="push-on"' + (state.busyAction || notifPerm === 'denied' ? ' disabled' : '') + '>🔔 この端末でPushを受け取る</button>') +
        '  </div>' +
        '</div>';
      if (notifPerm === 'denied') {
        pushCardBody += '<div class="pm-notify-note" style="color:#c62828; margin-top:6px;">※ ブラウザのサイト設定で通知が「ブロック」になっています。アドレスバー左側の設定アイコンから通知を「許可」に変更してください。</div>';
      }
    }

    // 送信先メンバー一覧
    const query = String(state.memberSearch || '').trim().toLowerCase();
    const filteredMembers = members.filter(function (m) {
      if (!query) return true;
      return (String(m.displayName || '') + ' ' + String(m.department || '') + ' ' + String(m.location || '') + ' ' + String(m.email || '')).toLowerCase().indexOf(query) >= 0;
    });

    const memberChecklistHtml = rule.recipients.mode === 'selected'
      ? (
        '<div style="margin-top:8px;">' +
        '  <input type="text" class="pm-notify-input" data-pm-member-search value="' + esc(state.memberSearch) + '" placeholder="🔍 名前・部署・メールで絞り込み..." style="margin-bottom:6px; font-size:13px;">' +
        '  <div class="pm-notify-member-list">' +
        (filteredMembers.length
          ? filteredMembers.map(function (m) {
            const checked = rule.recipients.memberIds.indexOf(m.id) >= 0;
            const hasEmail = isEmail(m.email);
            const pushCnt = Number(m.pushDeviceCount || 0);
            return (
              '<label class="pm-notify-member-row">' +
              '  <span style="display:flex; align-items:center; gap:8px; min-width:0;">' +
              '    <input type="checkbox" data-pm-member-id="' + esc(m.id) + '"' + (checked ? ' checked' : '') + disabledAttr + '>' +
              '    <span style="font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">' + esc(m.displayName) + '</span>' +
              '    <span class="pm-notify-mini-tag">' + esc(getRoleBadgeLabel(m.role)) + '</span>' +
              '  </span>' +
              '  <span class="pm-notify-member-meta">' +
              (hasEmail ? '<span class="pm-notify-mini-tag is-ok">📧 メール有</span>' : '<span class="pm-notify-mini-tag is-miss">メール未登録</span>') +
              (pushCnt > 0 ? '<span class="pm-notify-mini-tag is-ok">📱 Push ' + pushCnt + '台</span>' : '<span class="pm-notify-mini-tag">Push未登録</span>') +
              '  </span>' +
              '</label>'
            );
          }).join('')
          : '<div class="pm-notify-note" style="padding:10px; text-align:center;">該当するメンバーがいません</div>') +
        '  </div>' +
        '</div>'
      )
      : '';

    const timeChipsHtml = !isHvTab
      ? TIME_SLOTS.map(function (slot) {
        const active = (rule.schedule.times || []).indexOf(slot) >= 0;
        return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-time="' + slot + '"' + disabledAttr + '>' + slot + '</button>';
      }).join('')
      : '';

    const dowChipsHtml = WEEKDAY_LABELS.map(function (lbl, idx) {
      const active = (rule.schedule.daysOfWeek || []).indexOf(idx) >= 0;
      return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-dow="' + idx + '"' + disabledAttr + '>' + lbl + '</button>';
    }).join('');

    function buildIntOptions(list, currentVal, unitSuffix, zeroLabel) {
      return list.map(function (v) {
        const lbl = (v === 0 && zeroLabel) ? zeroLabel : (v + unitSuffix);
        return '<option value="' + v + '"' + (Number(currentVal) === v ? ' selected' : '') + '>' + esc(lbl) + '</option>';
      }).join('');
    }

    function buildHourOptions(currentHour) {
      let html = '';
      for (let h = 0; h < 24; h++) {
        html += '<option value="' + h + '"' + (Number(currentHour) === h ? ' selected' : '') + '>' + pad2(h) + ':00</option>';
      }
      return html;
    }

    const hvCond = hvRule.condition || {};
    const hvSched = hvRule.schedule || {};
    const ruleConditionHtml = isHvTab
      ? (
        '<div class="pm-notify-field-grid" style="margin-bottom:12px;">' +
        '  <div>' +
        '    <label class="pm-notify-label" for="pmHvOpenTemp">🪟 開ける温度（℃以上）</label>' +
        '    <input type="number" id="pmHvOpenTemp" class="pm-notify-input" min="-20" max="50" step="0.5" value="' + esc(hvCond.openTempC) + '"' + disabledAttr + '>' +
        '  </div>' +
        '  <div>' +
        '    <label class="pm-notify-label" for="pmHvCloseTemp">🪟 閉める温度（℃以下）</label>' +
        '    <input type="number" id="pmHvCloseTemp" class="pm-notify-input" min="-20" max="50" step="0.5" value="' + esc(hvCond.closeTempC) + '"' + disabledAttr + '>' +
        '  </div>' +
        '  <div>' +
        '    <label class="pm-notify-label" for="pmHvSustainMin">⏱️ 設定間隔（超過/下回りの継続時間）</label>' +
        '    <select id="pmHvSustainMin" class="pm-notify-select"' + disabledAttr + '>' +
        buildIntOptions([0, 15, 30, 45, 60, 90, 120], hvCond.sustainMinutes, '分以上', '即時（0分）') +
        '    </select>' +
        '  </div>' +
        '  <div>' +
        '    <label class="pm-notify-label" for="pmHvCooldownMin">🔁 再通知クールダウン</label>' +
        '    <select id="pmHvCooldownMin" class="pm-notify-select"' + disabledAttr + '>' +
        buildIntOptions([30, 60, 120, 180, 240, 360], hvCond.cooldownMinutes, '分') +
        '    </select>' +
        '  </div>' +
        '</div>' +
        '<div class="pm-notify-subbox" style="margin-bottom:12px;">' +
        '  <label class="pm-notify-switch" style="margin-bottom:8px;">' +
        '    <input type="checkbox" id="pmHvForecastEnabled"' + (hvCond.forecastEnabled ? ' checked' : '') + disabledAttr + '> 🌤️ 予報アラート（設定温度に近づいてきたら事前通知する）' +
        '  </label>' +
        '  <div class="pm-notify-field-grid">' +
        '    <div>' +
        '      <label class="pm-notify-label" for="pmHvForecastLeadMin">🔭 予報間隔（何分先まで確認）</label>' +
        '      <select id="pmHvForecastLeadMin" class="pm-notify-select"' + (disabledAttr || (!hvCond.forecastEnabled ? ' disabled' : '')) + '>' +
        buildIntOptions([15, 30, 60, 90, 120, 180], hvCond.forecastLeadMinutes, '分先まで') +
        '      </select>' +
        '    </div>' +
        '    <div>' +
        '      <label class="pm-notify-label" for="pmHvForecastMarginC">📏 接近幅（基準の何℃手前で通知）</label>' +
        '      <input type="number" id="pmHvForecastMarginC" class="pm-notify-input" min="0" max="10" step="0.5" value="' + esc(hvCond.forecastMarginC) + '"' + (disabledAttr || (!hvCond.forecastEnabled ? ' disabled' : '')) + '>' +
        '    </div>' +
        '  </div>' +
        '  <div class="pm-notify-note" style="margin-top:6px;">例: 開ける温度22℃・接近幅2℃・予報間隔60分の場合、今後60分以内に20℃以上へ近づく予報が出た時点で事前通知します。</div>' +
        '</div>'
      )
      : (
        '<div class="pm-notify-field-grid" style="margin-bottom:12px;">' +
        '  <div>' +
        '    <label class="pm-notify-label" for="pmRuleMinRain">予想降水量の基準（mm以上）</label>' +
        '    <input type="number" id="pmRuleMinRain" class="pm-notify-input" min="0" max="500" step="0.5" value="' + esc(rainRule.condition.minRainMm) + '"' + disabledAttr + '>' +
        '  </div>' +
        '  <div>' +
        '    <label class="pm-notify-label" for="pmRuleMinProb">最大降水確率の基準（%以上）</label>' +
        '    <input type="number" id="pmRuleMinProb" class="pm-notify-input" min="0" max="100" step="5" value="' + esc(rainRule.condition.minProbPct) + '"' + disabledAttr + '>' +
        '  </div>' +
        '  <div>' +
        '    <label class="pm-notify-label" for="pmRuleDayOffset">対象日</label>' +
        '    <select id="pmRuleDayOffset" class="pm-notify-select"' + disabledAttr + '>' +
        '      <option value="1"' + (Number(rainRule.condition.dayOffset) === 1 ? ' selected' : '') + '>明日</option>' +
        '      <option value="0"' + (Number(rainRule.condition.dayOffset) === 0 ? ' selected' : '') + '>今日</option>' +
        '      <option value="2"' + (Number(rainRule.condition.dayOffset) === 2 ? ' selected' : '') + '>明後日</option>' +
        '    </select>' +
        '  </div>' +
        '</div>'
      );

    const ruleScheduleHtml = isHvTab
      ? (
        '<div class="pm-notify-field-grid" style="margin-bottom:12px;">' +
        '  <div>' +
        '    <label class="pm-notify-label" for="pmHvStartHour">監視開始時刻（日本時間）</label>' +
        '    <select id="pmHvStartHour" class="pm-notify-select"' + disabledAttr + '>' + buildHourOptions(hvSched.activeStartHour) + '</select>' +
        '  </div>' +
        '  <div>' +
        '    <label class="pm-notify-label" for="pmHvEndHour">監視終了時刻（日本時間）</label>' +
        '    <select id="pmHvEndHour" class="pm-notify-select"' + disabledAttr + '>' + buildHourOptions(hvSched.activeEndHour) + '</select>' +
        '  </div>' +
        '  <div>' +
        '    <label class="pm-notify-label" for="pmHvCheckInterval">チェック間隔</label>' +
        '    <select id="pmHvCheckInterval" class="pm-notify-select"' + disabledAttr + '>' +
        buildIntOptions([15, 30, 60], hvSched.checkIntervalMinutes, '分ごと') +
        '    </select>' +
        '  </div>' +
        '</div>'
      )
      : (
        '<div style="margin-bottom:12px;">' +
        '  <div class="pm-notify-label">チェック時刻（日本時間・複数選択可）</div>' +
        '  <div class="pm-notify-chips">' + timeChipsHtml + '</div>' +
        '</div>'
      );

    const tabsHtml =
      '<div class="pm-notify-tabs">' +
      '  <button type="button" class="pm-notify-tab' + (!isHvTab ? ' is-active' : '') + '" data-pm-rule-tab="rain_tomorrow">' +
      '    <span>☔ 雨予報アラート</span>' +
      '    <span class="pm-notify-tab-dot ' + (rainRule.enabled ? 'is-on' : 'is-off') + '">' + (rainRule.enabled ? 'ON' : 'OFF') + '</span>' +
      '  </button>' +
      '  <button type="button" class="pm-notify-tab' + (isHvTab ? ' is-active' : '') + '" data-pm-rule-tab="house_ventilation">' +
      '    <span>🌡️ ハウス換気（外気温）</span>' +
      '    <span class="pm-notify-tab-dot ' + (hvRule.enabled ? 'is-on' : 'is-off') + '">' + (hvRule.enabled ? 'ON' : 'OFF') + '</span>' +
      '  </button>' +
      '</div>';

    const fieldOptionsHtml = fields.map(function (f) {
      const selected = draft.location.fieldId === f.id || draft.location.fieldId === f.legacyId;
      return '<option value="' + esc(f.id) + '"' + (selected ? ' selected' : '') + '>' + esc(f.name) + (f.locationName ? '（' + esc(f.locationName) + '）' : '') + '</option>';
    }).join('');

    let statusBoxHtml = '';
    if (state.statusBox) {
      const boxCls = state.statusBox.kind === 'rain' ? 'is-rain'
        : (state.statusBox.kind === 'warm' ? 'is-warm'
          : (state.statusBox.kind === 'cool' ? 'is-cool'
            : (state.statusBox.kind === 'clear' ? 'is-clear'
              : (state.statusBox.kind === 'error' ? 'is-error' : ''))));
      statusBoxHtml = '<div class="pm-notify-result-box ' + boxCls + '">' + state.statusBox.html + '</div>';
    }

    const historyHtml = deliveries.length
      ? deliveries.slice(0, 10).map(function (d) {
        const dt = d.created_at ? new Date(d.created_at) : null;
        const whenStr = dt && !isNaN(dt.getTime())
          ? (dt.getMonth() + 1) + '/' + dt.getDate() + ' ' + pad2(dt.getHours()) + ':' + pad2(dt.getMinutes())
          : '';
        const chLabel = d.channel === 'email' ? '📧 メール'
          : (d.channel === 'web_push' ? '📱 Web Push' : '🔔 アプリ内');
        const stBadge = d.status === 'sent'
          ? '<span class="pm-notify-mini-tag is-ok">送信済</span>'
          : '<span class="pm-notify-mini-tag is-miss">失敗</span>';
        return (
          '<div class="pm-notify-history-item">' +
          '  <div style="display:flex; justify-content:space-between; gap:6px; align-items:center;">' +
          '    <span><strong>' + esc(chLabel) + '</strong> ' + stBadge + ' <span style="color:#64748b;">' + esc(d.recipient_target || '') + '</span></span>' +
          '    <span style="font-size:11px; color:#64748b;">' + esc(whenStr) + '</span>' +
          '  </div>' +
          '  <div style="font-weight:700; margin-top:3px;">' + esc(d.title || '') + '</div>' +
          (d.error_message ? '<div style="color:#c62828; font-size:11px; margin-top:2px;">' + esc(d.error_message) + '</div>' : '') +
          '</div>'
        );
      }).join('')
      : '<div class="pm-notify-note">まだ配信履歴はありません。</div>';

    root.innerHTML =
      '<div class="pm-notify-dialog" onclick="event.stopPropagation()">' +
      '  <div class="pm-notify-header">' +
      '    <div>' +
      '      <h3 class="pm-notify-title">🔔 通知・気象アラート設定</h3>' +
      '      <div class="pm-notify-subtitle">' + (isAdmin ? '雨予報・ハウス換気（外気温）の判定条件・送信先・地点を管理できます' : 'この端末のプッシュ通知設定とテスト送信が行えます（ルール編集は管理者のみ）') + '</div>' +
      '    </div>' +
      '    <button type="button" class="pm-notify-close" onclick="PassionMapNotifications.closeSettings()">閉じる ×</button>' +
      '  </div>' +

      '  <div class="pm-notify-body">' +
      '    <div class="pm-notify-card">' + statusBadgesHtml + '</div>' +

      '    <div class="pm-notify-card">' +
      '      <div class="pm-notify-card-head"><div class="pm-notify-card-title">📱 この端末のプッシュ通知（Web Push）</div></div>' +
      pushCardBody +
      '    </div>' +

      tabsHtml +

      '    <div class="pm-notify-card">' +
      '      <div class="pm-notify-card-head">' +
      '        <div>' +
      '          <div class="pm-notify-card-title">' + (isHvTab ? '🌡️' : '☔') + ' ルール：' + esc(rule.name) + '</div>' +
      '          <div class="pm-notify-note">' + esc(rule.description) + '</div>' +
      '        </div>' +
      '        <label class="pm-notify-switch">' +
      '          <input type="checkbox" id="pmRuleEnabled"' + (rule.enabled ? ' checked' : '') + disabledAttr + '> 有効' +
      '        </label>' +
      '      </div>' +

      ruleConditionHtml +

      '      <div style="margin-bottom:12px;">' +
      '        <div class="pm-notify-label">通知方法（何で送るか）</div>' +
      '        <div class="pm-notify-chips">' +
      '          <label class="pm-notify-chip' + (rule.channels.inApp ? ' is-active' : '') + '" style="display:inline-flex; align-items:center; gap:5px;">' +
      '            <input type="checkbox" id="pmChInApp"' + (rule.channels.inApp ? ' checked' : '') + disabledAttr + ' style="display:none;"> 🔔 ① アプリ内通知' +
      '          </label>' +
      '          <label class="pm-notify-chip' + (rule.channels.email ? ' is-active' : '') + '" style="display:inline-flex; align-items:center; gap:5px;">' +
      '            <input type="checkbox" id="pmChEmail"' + (rule.channels.email ? ' checked' : '') + disabledAttr + ' style="display:none;"> 📧 ② メール' +
      '          </label>' +
      '          <label class="pm-notify-chip' + (rule.channels.webPush ? ' is-active' : '') + '" style="display:inline-flex; align-items:center; gap:5px;">' +
      '            <input type="checkbox" id="pmChPush"' + (rule.channels.webPush ? ' checked' : '') + disabledAttr + ' style="display:none;"> 📱 ③ Web Push' +
      '          </label>' +
      '          <span class="pm-notify-chip is-future" title="今後対応予定">💬 ④ LINE / Webhook（準備中）</span>' +
      '        </div>' +
      '      </div>' +

      ruleScheduleHtml +

      '      <div style="margin-bottom:12px;">' +
      '        <div class="pm-notify-label">チェック曜日</div>' +
      '        <div class="pm-notify-chips">' + dowChipsHtml + '</div>' +
      '      </div>' +

      '      <div>' +
      '        <div class="pm-notify-label">送信先（だれに送るか）</div>' +
      '        <div class="pm-notify-chips">' +
      '          <button type="button" class="pm-notify-chip' + (rule.recipients.mode === 'all' ? ' is-active' : '') + '" data-pm-rcpt-mode="all"' + disabledAttr + '>👥 全員</button>' +
      '          <button type="button" class="pm-notify-chip' + (rule.recipients.mode === 'admins' ? ' is-active' : '') + '" data-pm-rcpt-mode="admins"' + disabledAttr + '>🛡️ 管理者のみ</button>' +
      '          <button type="button" class="pm-notify-chip' + (rule.recipients.mode === 'selected' ? ' is-active' : '') + '" data-pm-rcpt-mode="selected"' + disabledAttr + '>✅ メンバーを選ぶ (' + rule.recipients.memberIds.length + '人)</button>' +
      '        </div>' +
      memberChecklistHtml +
      '        <div style="margin-top:8px;">' +
      '          <label class="pm-notify-label" for="pmExtraEmails">追加メールアドレス（任意・カンマまたは改行区切り）</label>' +
      '          <textarea id="pmExtraEmails" class="pm-notify-textarea" rows="2" placeholder="example@farm.jp, partner@example.com"' + disabledAttr + '>' + esc((rule.recipients.extraEmails || []).join(', ')) + '</textarea>' +
      '        </div>' +
      '      </div>' +
      '    </div>' +

      '    <div class="pm-notify-card">' +
      '      <div class="pm-notify-card-head"><div class="pm-notify-card-title">📍 判定地点・メール差出人</div></div>' +
      '      <div class="pm-notify-chips" style="margin-bottom:10px;">' +
      '        <button type="button" class="pm-notify-chip' + (draft.location.mode === 'auto_fields' ? ' is-active' : '') + '" data-pm-loc-mode="auto_fields"' + disabledAttr + '>🗺️ 登録圃場の中心（自動）</button>' +
      '        <button type="button" class="pm-notify-chip' + (draft.location.mode === 'field' ? ' is-active' : '') + '" data-pm-loc-mode="field"' + disabledAttr + '>🌱 特定の圃場</button>' +
      '        <button type="button" class="pm-notify-chip' + (draft.location.mode === 'custom' ? ' is-active' : '') + '" data-pm-loc-mode="custom"' + disabledAttr + '>📌 緯度・経度を指定</button>' +
      '      </div>' +
      (draft.location.mode === 'field'
        ? (
          '<div style="margin-bottom:10px;">' +
          '  <label class="pm-notify-label" for="pmLocFieldId">基準にする圃場</label>' +
          '  <select id="pmLocFieldId" class="pm-notify-select"' + disabledAttr + '><option value="">-- 圃場を選択 --</option>' + fieldOptionsHtml + '</select>' +
          '</div>'
        )
        : '') +
      (draft.location.mode === 'custom'
        ? (
          '<div class="pm-notify-field-grid" style="margin-bottom:8px;">' +
          '  <div><label class="pm-notify-label" for="pmLocLabel">地点名</label><input type="text" id="pmLocLabel" class="pm-notify-input" value="' + esc(draft.location.label) + '" placeholder="例: 本社ハウス"' + disabledAttr + '></div>' +
          '  <div><label class="pm-notify-label" for="pmLocLat">緯度 (lat)</label><input type="number" id="pmLocLat" class="pm-notify-input" step="0.0001" value="' + esc(draft.location.lat != null ? draft.location.lat : '') + '" placeholder="35.6812"' + disabledAttr + '></div>' +
          '  <div><label class="pm-notify-label" for="pmLocLng">経度 (lng)</label><input type="number" id="pmLocLng" class="pm-notify-input" step="0.0001" value="' + esc(draft.location.lng != null ? draft.location.lng : '') + '" placeholder="139.7671"' + disabledAttr + '></div>' +
          '</div>' +
          (isAdmin ? '<button type="button" class="pm-notify-btn" data-pm-act="use-map-center" style="margin-bottom:10px;">📍 現在の地図中心を取得</button>' : '')
        )
        : '') +
      '      <div class="pm-notify-note" style="margin-bottom:10px;">現在の判定地点: <strong>' + esc(resolvedLoc ? (resolvedLoc.label + ' (' + resolvedLoc.lat + ', ' + resolvedLoc.lng + ')') : '未設定（圃場を登録するか緯度経度を指定してください）') + '</strong></div>' +
      '      <div>' +
      '        <label class="pm-notify-label" for="pmSenderName">メール差出人名</label>' +
      '        <input type="text" id="pmSenderName" class="pm-notify-input" value="' + esc(draft.emailSenderName || '情熱MAP 通知') + '"' + disabledAttr + '>' +
      '      </div>' +
      '    </div>' +

      '    <div class="pm-notify-card">' +
      '      <div class="pm-notify-card-head"><div class="pm-notify-card-title">🧪 動作確認・テスト送信</div></div>' +
      '      <div style="display:flex; flex-wrap:wrap; gap:8px;">' +
      '        <button type="button" class="pm-notify-btn" data-pm-act="check-now"' + (state.busyAction ? ' disabled' : '') + '>🔍 今の予報を確認（送信なし）</button>' +
      '        <button type="button" class="pm-notify-btn" data-pm-act="send-test"' + (state.busyAction ? ' disabled' : '') + '>📤 自分宛てにテスト通知</button>' +
      (isAdmin ? '        <button type="button" class="pm-notify-btn is-primary" data-pm-act="dispatch-now"' + (state.busyAction ? ' disabled' : '') + '>🚀 条件一致なら今すぐ配信</button>' : '') +
      '      </div>' +
      statusBoxHtml +
      '    </div>' +

      '    <div class="pm-notify-card">' +
      '      <div class="pm-notify-card-head"><div class="pm-notify-card-title">📜 最近の配信履歴（直近10件）</div></div>' +
      '      <div style="display:flex; flex-direction:column; gap:6px;">' + historyHtml + '</div>' +
      '    </div>' +
      '  </div>' +

      '  <div class="pm-notify-footer">' +
      '    <span class="pm-notify-note">※ 設定保存後、自動スケジュール（雨予報は毎時／ハウス換気は設定間隔ごと）で条件を満たすと配信されます</span>' +
      '    <div style="display:flex; gap:8px;">' +
      '      <button type="button" class="pm-notify-btn" onclick="PassionMapNotifications.closeSettings()">閉じる</button>' +
      (isAdmin ? '      <button type="button" class="pm-notify-btn is-success" data-pm-act="save"' + (state.saving || state.busyAction ? ' disabled' : '') + '>' + (state.saving ? '保存中...' : '💾 設定を保存') + '</button>' : '') +
      '    </div>' +
      '  </div>' +
      '</div>';

    bindModalEvents(root);
  }

  function syncDraftFromDom(root) {
    if (!state.draft || !root) return;
    const rule = getActiveDraftRule();
    const elEnabled = root.querySelector('#pmRuleEnabled');
    if (elEnabled) rule.enabled = elEnabled.checked;

    if (state.activeRuleKey === 'house_ventilation') {
      const elOpen = root.querySelector('#pmHvOpenTemp');
      if (elOpen && elOpen.value !== '' && isFinite(Number(elOpen.value))) {
        rule.condition.openTempC = Math.max(-20, Math.min(50, round1(Number(elOpen.value))));
      }
      const elClose = root.querySelector('#pmHvCloseTemp');
      if (elClose && elClose.value !== '' && isFinite(Number(elClose.value))) {
        rule.condition.closeTempC = Math.max(-20, Math.min(50, round1(Number(elClose.value))));
      }
      const elSustain = root.querySelector('#pmHvSustainMin');
      if (elSustain && isFinite(Number(elSustain.value))) {
        rule.condition.sustainMinutes = Math.max(0, Math.min(180, Math.round(Number(elSustain.value))));
      }
      const elCooldown = root.querySelector('#pmHvCooldownMin');
      if (elCooldown && isFinite(Number(elCooldown.value))) {
        rule.condition.cooldownMinutes = Math.max(30, Math.min(720, Math.round(Number(elCooldown.value))));
      }
      const elFcEn = root.querySelector('#pmHvForecastEnabled');
      if (elFcEn) rule.condition.forecastEnabled = elFcEn.checked;
      const elFcLead = root.querySelector('#pmHvForecastLeadMin');
      if (elFcLead && isFinite(Number(elFcLead.value))) {
        rule.condition.forecastLeadMinutes = Math.max(15, Math.min(180, Math.round(Number(elFcLead.value))));
      }
      const elFcMargin = root.querySelector('#pmHvForecastMarginC');
      if (elFcMargin && elFcMargin.value !== '' && isFinite(Number(elFcMargin.value))) {
        rule.condition.forecastMarginC = Math.max(0, Math.min(10, round1(Number(elFcMargin.value))));
      }
      const elStartH = root.querySelector('#pmHvStartHour');
      if (elStartH && isFinite(Number(elStartH.value))) {
        rule.schedule.activeStartHour = Math.max(0, Math.min(23, Math.round(Number(elStartH.value))));
      }
      const elEndH = root.querySelector('#pmHvEndHour');
      if (elEndH && isFinite(Number(elEndH.value))) {
        rule.schedule.activeEndHour = Math.max(0, Math.min(23, Math.round(Number(elEndH.value))));
      }
      const elIntv = root.querySelector('#pmHvCheckInterval');
      if (elIntv && isFinite(Number(elIntv.value))) {
        const iv = Number(elIntv.value);
        rule.schedule.checkIntervalMinutes = (iv === 30 || iv === 60) ? iv : 15;
      }
    } else {
      const elRain = root.querySelector('#pmRuleMinRain');
      if (elRain && isFinite(Number(elRain.value))) rule.condition.minRainMm = Math.max(0, Math.min(500, Number(elRain.value)));
      const elProb = root.querySelector('#pmRuleMinProb');
      if (elProb && isFinite(Number(elProb.value))) rule.condition.minProbPct = Math.max(0, Math.min(100, Math.round(Number(elProb.value))));
      const elDay = root.querySelector('#pmRuleDayOffset');
      if (elDay && isFinite(Number(elDay.value))) rule.condition.dayOffset = Number(elDay.value);
    }

    const elInApp = root.querySelector('#pmChInApp');
    if (elInApp) rule.channels.inApp = elInApp.checked;
    const elEmail = root.querySelector('#pmChEmail');
    if (elEmail) rule.channels.email = elEmail.checked;
    const elPush = root.querySelector('#pmChPush');
    if (elPush) rule.channels.webPush = elPush.checked;

    const elExtra = root.querySelector('#pmExtraEmails');
    if (elExtra) {
      rule.recipients.extraEmails = String(elExtra.value || '')
        .split(/[\s,、;\n]+/)
        .map(function (s) { return s.trim(); })
        .filter(isEmail);
    }

    const elFieldId = root.querySelector('#pmLocFieldId');
    if (elFieldId) state.draft.location.fieldId = String(elFieldId.value || '');
    const elLabel = root.querySelector('#pmLocLabel');
    if (elLabel) state.draft.location.label = String(elLabel.value || '').trim();
    const elLat = root.querySelector('#pmLocLat');
    if (elLat) state.draft.location.lat = elLat.value === '' ? null : Number(elLat.value);
    const elLng = root.querySelector('#pmLocLng');
    if (elLng) state.draft.location.lng = elLng.value === '' ? null : Number(elLng.value);
    const elSender = root.querySelector('#pmSenderName');
    if (elSender) state.draft.emailSenderName = String(elSender.value || '').trim() || '情熱MAP 通知';
  }

  function bindModalEvents(root) {
    const isAdmin = Boolean(state.config && state.config.isAdmin);

    root.querySelectorAll('[data-pm-rule-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const nextKey = btn.getAttribute('data-pm-rule-tab');
        if (!nextKey || nextKey === state.activeRuleKey) return;
        syncDraftFromDom(root);
        state.activeRuleKey = nextKey;
        state.statusBox = null;
        renderModal();
      });
    });

    const fcChk = root.querySelector('#pmHvForecastEnabled');
    if (fcChk) {
      fcChk.addEventListener('change', function () {
        syncDraftFromDom(root);
        renderModal();
      });
    }

    const enChk = root.querySelector('#pmRuleEnabled');
    if (enChk) {
      enChk.addEventListener('change', function () {
        syncDraftFromDom(root);
        renderModal();
      });
    }

    root.querySelectorAll('#pmChInApp, #pmChEmail, #pmChPush').forEach(function (chk) {
      chk.addEventListener('change', function () {
        syncDraftFromDom(root);
        renderModal();
      });
    });

    const searchInput = root.querySelector('[data-pm-member-search]');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        syncDraftFromDom(root);
        state.memberSearch = searchInput.value;
        renderModal();
        const again = root.querySelector('[data-pm-member-search]');
        if (again) {
          again.focus();
          again.setSelectionRange(again.value.length, again.value.length);
        }
      });
    }

    root.querySelectorAll('[data-pm-member-id]').forEach(function (chk) {
      chk.addEventListener('change', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const activeRule = getActiveDraftRule();
        const mid = chk.getAttribute('data-pm-member-id');
        const list = activeRule.recipients.memberIds;
        if (chk.checked && list.indexOf(mid) < 0) list.push(mid);
        if (!chk.checked) activeRule.recipients.memberIds = list.filter(function (x) { return x !== mid; });
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-time]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const activeRule = getActiveDraftRule();
        const slot = btn.getAttribute('data-pm-time');
        const times = activeRule.schedule.times;
        if (times.indexOf(slot) >= 0) {
          if (times.length <= 1) return;
          activeRule.schedule.times = times.filter(function (x) { return x !== slot; });
        } else {
          times.push(slot);
          times.sort();
        }
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-dow]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const activeRule = getActiveDraftRule();
        const dow = Number(btn.getAttribute('data-pm-dow'));
        const dows = activeRule.schedule.daysOfWeek;
        if (dows.indexOf(dow) >= 0) {
          if (dows.length <= 1) return;
          activeRule.schedule.daysOfWeek = dows.filter(function (x) { return x !== dow; });
        } else {
          dows.push(dow);
          dows.sort(function (a, b) { return a - b; });
        }
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-rcpt-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        getActiveDraftRule().recipients.mode = btn.getAttribute('data-pm-rcpt-mode');
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-loc-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        state.draft.location.mode = btn.getAttribute('data-pm-loc-mode');
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-act]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        syncDraftFromDom(root);
        handleModalAction(btn.getAttribute('data-pm-act'));
      });
    });
  }

  async function handleModalAction(act) {
    if (act === 'use-map-center') {
      if (typeof map !== 'undefined' && map && typeof map.getCenter === 'function') {
        const c = map.getCenter();
        state.draft.location.lat = Math.round(c.lat() * 10000) / 10000;
        state.draft.location.lng = Math.round(c.lng() * 10000) / 10000;
        if (!state.draft.location.label) state.draft.location.label = '地図の中心地点';
        renderModal();
      } else {
        state.statusBox = { kind: 'error', html: '地図が初期化されていません。手動で緯度・経度を入力してください。' };
        renderModal();
      }
      return;
    }

    if (act === 'push-on') {
      state.busyAction = 'push-on';
      state.statusBox = { kind: '', html: 'プッシュ通知を登録しています...' };
      renderModal();
      try {
        const vapidKey = state.config && state.config.channelsStatus && state.config.channelsStatus.vapidPublicKey;
        if (!vapidKey) throw new Error('サーバーの VAPID 公開鍵が設定されていません');
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') throw new Error('通知の許可が得られませんでした（状態: ' + perm + '）');
        const reg = await getActiveSwRegistration();
        if (!reg || !reg.pushManager) throw new Error('Service Worker が起動していません。画面を再読み込みしてお試しください');
        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidKey)
          });
        }
        await callBridgeAction('notifications_registerPush', {
          subscription: sub.toJSON(),
          deviceLabel: detectDeviceLabel(),
          userAgent: navigator.userAgent || ''
        });
        await syncLocalPushState();
        state.config = await callBridgeAction('notifications_getConfig', {});
        state.statusBox = { kind: 'clear', html: '✅ この端末で Web Push 通知を有効化しました！' };
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ Push登録に失敗しました: ' + esc(err.message || err) };
      } finally {
        state.busyAction = '';
        renderModal();
      }
      return;
    }

    if (act === 'push-off') {
      state.busyAction = 'push-off';
      renderModal();
      try {
        const reg = await getActiveSwRegistration();
        const sub = reg && reg.pushManager ? await reg.pushManager.getSubscription() : null;
        const endpoint = sub ? sub.endpoint : state.localPushEndpoint;
        if (sub) await sub.unsubscribe().catch(function () {});
        await callBridgeAction('notifications_unregisterPush', { endpoint: endpoint });
        await syncLocalPushState();
        state.config = await callBridgeAction('notifications_getConfig', {});
        state.statusBox = { kind: '', html: '🔕 この端末の Web Push 通知を解除しました。' };
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ Push解除に失敗しました: ' + esc(err.message || err) };
      } finally {
        state.busyAction = '';
        renderModal();
      }
      return;
    }

    if (act === 'check-now') {
      const ruleKey = state.activeRuleKey;
      const activeRule = getActiveDraftRule();
      state.busyAction = 'check-now';
      state.statusBox = { kind: '', html: ruleKey === 'house_ventilation' ? '外気温・予報を確認中...' : '天気予報を確認中...' };
      renderModal();
      try {
        let res;
        if (state.config && state.config.edgeDeployed) {
          res = await callBridgeAction('notifications_checkNow', { dispatch: false, ruleKey: ruleKey, settings: state.draft });
        } else {
          const loc = resolveLocationClientSide(state.config, state.draft);
          if (!loc) throw new Error('判定地点（圃場または緯度・経度）が設定されていません');
          if (ruleKey === 'house_ventilation') {
            const hvData = await fetchHouseVentilationClient(loc.lat, loc.lng);
            const ev = evaluateHouseVentilationClient(hvData, activeRule.condition);
            res = { location: loc, evaluation: ev, matched: ev.matched };
          } else {
            const f = await fetchOpenMeteoForecastClient(loc.lat, loc.lng, activeRule.condition.dayOffset);
            res = {
              location: loc,
              forecast: f,
              matched: f.rainMm >= activeRule.condition.minRainMm && f.probMax >= activeRule.condition.minProbPct
            };
          }
        }

        if (ruleKey === 'house_ventilation') {
          const ev = res.evaluation;
          const c = activeRule.condition;
          const kindBadge = ev.alertKind === 'open' ? '🪟 開ける基準に到達！'
            : (ev.alertKind === 'close' ? '🪟 閉める基準に到達！'
              : (ev.alertKind === 'pre_open' ? '🌤️ 開ける事前予報に一致！'
                : (ev.alertKind === 'pre_close' ? '🌆 閉める事前予報に一致！'
                  : '🌡️ 現在は基準外（待機中）')));
          const boxKind = (ev.alertKind === 'open' || ev.alertKind === 'pre_open') ? 'warm'
            : ((ev.alertKind === 'close' || ev.alertKind === 'pre_close') ? 'cool' : 'clear');
          const rangeText = (ev.forecastMaxC != null && ev.forecastMinC != null)
            ? ('<br>今後' + esc(c.forecastLeadMinutes) + '分の予想範囲: <strong>' + esc(ev.forecastMinC) + '℃ 〜 ' + esc(ev.forecastMaxC) + '℃</strong>')
            : '';
          state.statusBox = {
            kind: boxKind,
            html:
              '<strong>' + kindBadge + '</strong><br>' +
              '地点: ' + esc(res.location.label) + ' ／ 現在外気温: <strong>' + esc(ev.currentTempC) + '℃</strong><br>' +
              '設定: 開ける ' + esc(c.openTempC) + '℃以上 / 閉める ' + esc(c.closeTempC) + '℃以下（継続 ' + esc(c.sustainMinutes) + '分）<br>' +
              esc(ev.reasonText) + rangeText
          };
        } else {
          const f = res.forecast;
          state.statusBox = {
            kind: res.matched ? 'rain' : 'clear',
            html:
              '<strong>' + (res.matched ? '☔ 通知基準に到達しています！' : '🌤️ 通知基準未満です') + '</strong><br>' +
              '対象日: ' + esc(f.dateLabel) + ' ／ 地点: ' + esc(res.location.label) + '<br>' +
              '予想降水量: <strong>' + esc(f.rainMm) + 'mm</strong>（基準: ' + esc(activeRule.condition.minRainMm) + 'mm以上） ／ 最大降水確率: <strong>' + esc(f.probMax) + '%</strong>' +
              (f.rainWindowText ? ('<br>雨の時間帯: ' + esc(f.rainWindowText) + (f.peakHour ? ('（ピーク ' + esc(f.peakHour) + ' ' + esc(f.peakMmPerH) + 'mm/h）') : '')) : '')
          };
        }
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ 予報確認エラー: ' + esc(err.message || err) };
      } finally {
        state.busyAction = '';
        renderModal();
      }
      return;
    }

    if (act === 'send-test') {
      const ruleKey = state.activeRuleKey;
      state.busyAction = 'send-test';
      state.statusBox = { kind: '', html: 'あなた宛てにテスト通知を送信しています...' };
      renderModal();
      try {
        if (state.config && state.config.edgeDeployed) {
          const r = await callBridgeAction('notifications_sendTest', { channel: 'all', ruleKey: ruleKey });
          const lines = ['<strong>📤 テスト送信結果</strong>（' + esc(r.forecastSummary || '') + '）'];
          if (r.inApp) lines.push('・① アプリ内通知: ' + (r.inApp.ok ? '✅ 記録済' : '❌ 失敗'));
          if (r.email) lines.push('・② メール: ' + (r.email.ok ? ('✅ 送信済 (' + esc(r.email.to) + ')') : ('⚠️ ' + esc(r.email.message || '未送信'))));
          if (r.webPush) lines.push('・③ Web Push: ' + (r.webPush.ok ? ('✅ 送信済 (' + r.webPush.sentCount + '台)') : ('⚠️ ' + esc(r.webPush.message || (r.webPush.errors || []).join(', ') || '未送信'))));
          state.statusBox = { kind: 'clear', html: lines.join('<br>') };
          state.config = await callBridgeAction('notifications_getConfig', {});
          syncRecentInAppDeliveries(state.config);
        } else {
          const testDate = getJstNowInfo().ymd;
          if (ruleKey === 'house_ventilation') {
            showHouseVentBanner({
              targetDate: testDate,
              alertKind: 'open',
              dismissKey: '',
              title: '【テスト】🪟 ハウスを開ける（外気温 23.5℃）',
              currentTempC: 23.5,
              openTempC: 22,
              closeTempC: 15,
              forecastMinC: 21.0,
              forecastMaxC: 24.5,
              locationLabel: 'テスト表示'
            });
          } else {
            showWeatherAlertBanner({
              targetDate: getJstYmd(1),
              title: '【テスト】明日の雨予報アラート表示テスト',
              rainMm: 12.5,
              probMax: 80,
              rainWindowText: '13時〜18時頃',
              peakHour: '15時',
              peakMmPerH: 4.0,
              locationLabel: 'テスト表示'
            });
          }
          state.statusBox = {
            kind: 'clear',
            html: '✅ ① アプリ内テストバナーを表示しました。（※ メール・Web Push のテスト送信には Edge Function <code>notifications-dispatch</code> のデプロイが必要です）'
          };
        }
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ テスト送信失敗: ' + esc(err.message || err) };
      } finally {
        state.busyAction = '';
        renderModal();
      }
      return;
    }

    if (act === 'dispatch-now') {
      const ruleKey = state.activeRuleKey;
      if (!confirm('現在選択中のルールの判定条件を満たしている場合、設定された送信先（全員/選択メンバー）へ今すぐ通知を配信します。実行しますか？')) return;
      state.busyAction = 'dispatch-now';
      state.statusBox = { kind: '', html: '判定と配信を実行中...' };
      renderModal();
      try {
        const res = await callBridgeAction('notifications_checkNow', { dispatch: true, ruleKey: ruleKey, settings: state.draft });
        state.config = await callBridgeAction('notifications_getConfig', {});
        if (!res.dispatched) {
          if (ruleKey === 'house_ventilation' && res.evaluation) {
            state.statusBox = {
              kind: 'clear',
              html: '🌡️ ' + esc(res.evaluation.reasonText) + ' のため、配信はスキップされました。'
            };
          } else {
            state.statusBox = {
              kind: 'clear',
              html: '🌤️ 予想降水量 <strong>' + esc(res.forecast.rainMm) + 'mm</strong>（確率 ' + esc(res.forecast.probMax) + '%）のため、基準未満で配信はスキップされました。'
            };
          }
        } else {
          const headSummary = (ruleKey === 'house_ventilation' && res.evaluation)
            ? (esc(res.evaluation.reasonText))
            : (esc(res.forecast.dateLabel) + ' / ' + esc(res.forecast.rainMm) + 'mm');
          state.statusBox = {
            kind: ruleKey === 'house_ventilation' ? 'warm' : 'rain',
            html:
              '<strong>🚀 配信を実行しました</strong>（' + headSummary + '）<br>' +
              '① アプリ内: ' + esc(res.inAppSent) + '件 ／ ② メール: 成功 ' + esc(res.emailSent) + '件（失敗 ' + esc(res.emailFailed) + '件） ／ ③ Web Push: 成功 ' + esc(res.pushSent) + '件（失敗 ' + esc(res.pushFailed) + '件）'
          };
          syncRecentInAppDeliveries(state.config);
        }
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ 配信エラー: ' + esc(err.message || err) };
      } finally {
        state.busyAction = '';
        renderModal();
      }
      return;
    }

    if (act === 'save') {
      ensureDraftRules(state.draft);
      if (state.draft.location.mode === 'custom') {
        const lat = Number(state.draft.location.lat);
        const lng = Number(state.draft.location.lng);
        if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          state.statusBox = { kind: 'error', html: '❌ 緯度（-90〜90）・経度（-180〜180）を正しく入力してください。' };
          renderModal();
          return;
        }
      }

      const hvRule = getRuleByKey(state.draft, 'house_ventilation');
      if (Number(hvRule.condition.openTempC) <= Number(hvRule.condition.closeTempC)) {
        state.activeRuleKey = 'house_ventilation';
        state.statusBox = { kind: 'error', html: '❌ ハウス換気設定：「開ける温度」は「閉める温度」より高い温度を指定してください。' };
        renderModal();
        return;
      }

      for (let i = 0; i < state.draft.rules.length; i++) {
        const r = state.draft.rules[i];
        if (r && r.recipients && r.recipients.mode === 'selected' &&
          (!Array.isArray(r.recipients.memberIds) || r.recipients.memberIds.length === 0) &&
          (!Array.isArray(r.recipients.extraEmails) || r.recipients.extraEmails.length === 0)) {
          state.activeRuleKey = r.key || state.activeRuleKey;
          state.statusBox = { kind: 'error', html: '❌ 「' + esc(r.name || r.key) + '」の送信先メンバーまたは追加メールアドレスを1件以上指定してください。' };
          renderModal();
          return;
        }
      }

      state.saving = true;
      renderModal();
      try {
        await callBridgeAction('notifications_saveConfig', {
          settings: state.draft,
          userName: currentUserName()
        });
        state.config = await callBridgeAction('notifications_getConfig', {});
        state.draft = cloneJson(state.config.settings);
        ensureDraftRules(state.draft);
        state.statusBox = { kind: 'clear', html: '✅ 通知設定を保存しました！' };
        await checkWeatherAlertsInApp({ force: true, config: state.config });
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ 保存に失敗しました: ' + esc(err.message || err) };
      } finally {
        state.saving = false;
        renderModal();
      }
    }
  }

  async function openNotificationSettingsModal(initialRuleKey) {
    if (initialRuleKey === 'house_ventilation' || initialRuleKey === 'rain_tomorrow') {
      state.activeRuleKey = initialRuleKey;
    }
    const root = ensureModalRoot();
    root.style.display = 'flex';
    state.loading = true;
    state.statusBox = null;
    renderModal();
    try {
      await syncLocalPushState();
      const cfg = await callBridgeAction('notifications_getConfig', {});
      state.config = cfg;
      state.draft = cloneJson(cfg.settings);
      ensureDraftRules(state.draft);
    } catch (err) {
      state.config = { isAdmin: false, fields: [], members: [], deliveries: [], channelsStatus: {} };
      state.draft = {
        location: { mode: 'auto_fields', fieldId: '', label: '', lat: null, lng: null },
        emailSenderName: '情熱MAP 通知',
        rules: [buildDefaultRainRule(), buildDefaultHouseVentRule()]
      };
      state.statusBox = { kind: 'error', html: '❌ 設定の読み込みに失敗しました: ' + esc(err.message || err) };
    } finally {
      state.loading = false;
      renderModal();
    }
  }

  function startHouseVentPollTimer() {
    if (state.hvPollTimer) return;
    state.hvPollTimer = setInterval(function () {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!hasActiveSession()) return;
      checkHouseVentAlertInApp({ force: true });
    }, 15 * 60 * 1000);
  }

  function onInitData() {
    if (state.initTriggered) return;
    state.initTriggered = true;
    startHouseVentPollTimer();
    setTimeout(function () {
      checkWeatherAlertsInApp();
    }, 600);
  }

  function init() {
    global.addEventListener('passionmap:bridge-ready', function () {
      if (hasActiveSession() && !state.initTriggered) {
        onInitData();
      }
    });
    if (hasActiveSession()) {
      setTimeout(function () {
        if (!state.initTriggered) onInitData();
      }, 2500);
    }
  }

  global.PassionMapNotifications = {
    onInitData: onInitData,
    openSettings: openNotificationSettingsModal,
    closeSettings: closeNotificationSettingsModal,
    checkRainAlertInApp: checkRainAlertInApp,
    checkHouseVentAlertInApp: checkHouseVentAlertInApp,
    checkWeatherAlertsInApp: checkWeatherAlertsInApp,
    syncPushState: syncLocalPushState
  };
  global.openNotificationSettingsModal = openNotificationSettingsModal;
  global.checkRainAlertInApp = checkRainAlertInApp;
  global.checkWeatherAlertsInApp = checkWeatherAlertsInApp;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
