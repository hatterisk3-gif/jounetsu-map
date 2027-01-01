
// Check login on script load
window.currentUser = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
function hasScheduleSessionCreds_() {
  const id = String(localStorage.getItem('passionMapUserId') || '').trim();
  const pw = String(localStorage.getItem('passionMapUserPw') || '').trim();
  return !!(id && pw);
}

function hasValidSpreadsheetId_() {
  const sid = String(localStorage.getItem('spreadsheetId') || '').trim();
  return !!(sid && sid !== 'undefined' && sid !== 'null');
}

function hasScheduleCache_() {
  return !!localStorage.getItem('passionMapScheduleData');
}

function renderScheduleLoginHistoryHint_() {
  try {
    if (window.PassionMapLoginHistory && typeof window.PassionMapLoginHistory.applyToLoginUi === 'function') {
      window.PassionMapLoginHistory.applyToLoginUi({
        container: '#scheduleLoginHistoryHint',
        buttons: { password: '#loginScreen .login-btn' },
        theme: 'dark',
        oauthPortalUrl: 'index.html'
      });
    }
  } catch (e) { }
}

function checkLoginStatus() {
  if (hasValidSpreadsheetId_()) return true;
  // キャッシュ＋資格情報があれば楽観的に通す（裏でログイン確認）
  if (hasScheduleCache_() && hasScheduleSessionCreds_()) return true;
  const ls = document.getElementById('loginScreen');
  if (ls) ls.style.display = 'flex';
  renderScheduleLoginHistoryHint_();
  return false;
}

/** キャッシュ起動：ログイン確認を待たず操作可能な状態を維持する */
function continueCachedScheduleSession_(message, toastType) {
  window._scheduleCacheSessionActive = true;
  const ls = document.getElementById('loginScreen');
  if (ls) ls.style.display = 'none';
  const id = String(localStorage.getItem('passionMapUserId') || '').trim();
  const pw = String(localStorage.getItem('passionMapUserPw') || '').trim();
  const idEl = document.getElementById('loginId');
  const pwEl = document.getElementById('loginPw');
  if (idEl && id && !idEl.value) idEl.value = id;
  if (pwEl && pw && !pwEl.value) pwEl.value = pw;
  if (message) {
    if (typeof window.showRecordSyncToast === 'function') {
      window.showRecordSyncToast(message, toastType || 'info');
    } else if (typeof showMapSyncToast === 'function') {
      showMapSyncToast(message, toastType || 'info');
    }
  }
}

function scheduleCachedScheduleLoginRetry_() {
  const retryN = (window._scheduleCacheLoginRetryCount || 0) + 1;
  window._scheduleCacheLoginRetryCount = retryN;
  if (retryN > 2 || window._scheduleCacheLoginRetryTimer) return;
  window._scheduleCacheLoginRetryTimer = setTimeout(() => {
    window._scheduleCacheLoginRetryTimer = null;
    if (window._scheduleLoginBusy) return;
    try {
      window._scheduleLoginBusy = true;
      Promise.resolve(executeLogin({ fromCache: true, isAuto: true }))
        .finally(() => { window._scheduleLoginBusy = false; });
    } catch (e) {
      window._scheduleLoginBusy = false;
    }
  }, retryN === 1 ? 4000 : 10000);
}

// We need to stop loadData if not logged in.
let map, infoWindow, loadedPolygons = {};
let latestUserPos = null;
let latestUserPosAt = 0;
let userLocationMarker = null;
let userLocationWatchId = null;
let globalSchedules = [];
let globalCompletedSchedules = [];
let globalOutsourceWorks = [];
let workDeptCategories = ['運営', '未設定'];
window._workDeptSettingsDraft = null;
window._departmentMasterDraft = null;
window._userDeptLinkDraft = null;
window._workDeptSettingsTab = 'works';
window._schedSelectedKeys = window._schedSelectedKeys || new Set();
window._schedTableRows = [];
let currentDept = 'すべて'; // 現在選択されている部署フィルター
let scheduleListFilter = 'all'; // all | fieldWork
let scheduleWorkNameFilter = ''; // 空＝すべて / 作業名で絞り込み
let scheduleDeptFilter = ''; // 空＝すべて / 部署で絞り込み
let scheduleSortKey = 'status';
let scheduleSortDir = 'asc';
try {
  const savedSort = localStorage.getItem('passionMapScheduleSort');
  if (savedSort) {
    const parts = String(savedSort).split(':');
    if (parts[0]) scheduleSortKey = parts[0];
    if (parts[1] === 'desc' || parts[1] === 'asc') scheduleSortDir = parts[1];
  }
} catch (e) { }
window.getActiveScheduleList = function () {
  return (globalSchedules || []).slice();
};


async function executeLogin(options) {
  options = options || {};
  const fromCache = !!options.fromCache;
  const isAuto = !!options.isAuto;
  const id = document.getElementById('loginId').value;
  const pw = document.getElementById('loginPw').value;
  const btn = document.querySelector('.login-btn');
  const hasCache = hasScheduleCache_();

  if (fromCache) {
    continueCachedScheduleSession_(null, 'info');
  }

  if (!isAuto && btn) {
    btn.innerText = "通信中...";
    btn.disabled = true;
  }

  try {
    const curOrg = (window.PassionMapOrg && window.PassionMapOrg.getCurrentOrgSlug) ? window.PassionMapOrg.getCurrentOrgSlug() : (localStorage.getItem('passionMapOrgId') || localStorage.getItem('pMapAdminOrgId') || 'default');
    const result = await callGAS(
      'login',
      { orgId: curOrg, userId: id, password: pw },
      2,
      { timeoutMs: 60000 }
    );
    if (result && result.success) {
      if (window.__pmLoggingOut) return;
      document.getElementById('loginScreen').style.display = 'none';
      const errEl = document.getElementById('loginError');
      if (errEl) errEl.innerText = '';
      const resolvedUserId = result.userId || id;
      if (!isAuto) {
        try { if (window.PassionMapLoginHistory) window.PassionMapLoginHistory.record('password'); } catch (eHist) { }
      }
      localStorage.setItem('passionMapUserId', resolvedUserId);
      localStorage.setItem('passionMapUserPw', pw);
      localStorage.setItem('passionMapUserName', result.name);
      window.currentUser = result.name || resolvedUserId;
      localStorage.setItem('passionMapUserRole', result.role || '管理者');
      if (result.rawRole) localStorage.setItem('passionMapUserRawRole', result.rawRole);
      if (typeof window.syncDeveloperOnlyUi_ === 'function') window.syncDeveloperOnlyUi_();
      if (result.dept != null) localStorage.setItem('passionMapUserDept', result.dept || '');
      if (result.location != null) localStorage.setItem('passionMapUserLocation', result.location || '');
      localStorage.setItem('spreadsheetId', result.spreadsheetId);
      if (window.PassionMapOrg && typeof window.PassionMapOrg.setCurrentOrg === 'function') {
        window.PassionMapOrg.setCurrentOrg(result.orgSlug || curOrg || 'default', result.orgId || '', result.orgName || '', result.role === '管理者');
      }
      window._scheduleCacheLoginRetryCount = 0;

      if (typeof window.refreshAccountNameButtons === 'function') {
        window.refreshAccountNameButtons();
      }

      if (fromCache) {
        // キャッシュ起動時は規約確認を待たず最新取得を優先
        if (window.PassionMapTerms && typeof PassionMapTerms.ensureAccepted === 'function') {
          Promise.resolve(PassionMapTerms.ensureAccepted({ userId: id })).catch(() => { });
        }
        if (!map) {
          try { initMap(); } catch (e) { }
        } else {
          loadData({ silentRetry: true });
        }
      } else {
        if (window.PassionMapTerms && typeof PassionMapTerms.ensureAccepted === 'function') {
          await PassionMapTerms.ensureAccepted({ userId: id });
        }
        // リロードせずそのまま起動（楽観UI）
        if (!map) {
          try { initMap(); } catch (e) { }
        } else {
          loadData();
        }
      }
      if (btn) { btn.innerText = "ログイン"; btn.disabled = false; }
    } else {
      if (fromCache && hasCache) {
        continueCachedScheduleSession_('📦 キャッシュで続行中（サーバー確認を再試行します）', 'info');
        scheduleCachedScheduleLoginRetry_();
        if (btn) { btn.innerText = "ログイン"; btn.disabled = false; }
        return;
      }
      document.getElementById('loginScreen').style.display = 'flex';
      renderScheduleLoginHistoryHint_();
      document.getElementById('loginError').innerText = result.message || 'ログインに失敗しました';
      if (btn) { btn.innerText = "ログイン"; btn.disabled = false; }
    }
  } catch (e) {
    if (fromCache && hasCache) {
      continueCachedScheduleSession_(null, 'info');
      scheduleCachedScheduleLoginRetry_();
      if (btn) { btn.innerText = "ログイン"; btn.disabled = false; }
      return;
    }
    document.getElementById('loginScreen').style.display = 'flex';
    renderScheduleLoginHistoryHint_();
    document.getElementById('loginError').innerText = "通信エラー: " + e.message;
    if (btn) { btn.innerText = "ログイン"; btn.disabled = false; }
  }
}
window.executeLogin = executeLogin;

function executeLogout() {
  if (typeof window.passionMapPerformLogout === 'function') {
    window.passionMapPerformLogout();
    return;
  }
  try { window.__pmSuppressExitGuard = true; } catch (e) {}
  let savedLoginHistory = null;
  try {
    savedLoginHistory = localStorage.getItem('passionMapLoginHistory');
    if (!savedLoginHistory && localStorage.getItem('passionMapUserPw')) {
      savedLoginHistory = JSON.stringify({
        v: 1,
        lastMethod: 'password',
        lastAt: Date.now(),
        counts: { google: 0, line: 0, password: 1 }
      });
    }
  } catch (e) {}
  try { localStorage.clear(); } catch (e) {}
  try { if (savedLoginHistory) localStorage.setItem('passionMapLoginHistory', savedLoginHistory); } catch (e) {}
  location.reload();
}
window.executeLogout = executeLogout;

if (typeof window.refreshAccountNameButtons === 'function') {
  window.refreshAccountNameButtons();
} else {
  document.addEventListener('DOMContentLoaded', function () {
    if (typeof window.refreshAccountNameButtons === 'function') window.refreshAccountNameButtons();
    renderScheduleLoginHistoryHint_();
  });
}
renderScheduleLoginHistoryHint_();

// ====== 天気予報関連 ======
let lastWeatherFetchPos = null;

function getWeatherEmoji(code) {
  if (code === 0) return '☀️';
  if (code === 1 || code === 2 || code === 3) return '🌤️';
  if (code === 45 || code === 48) return '🌫️';
  if (code >= 51 && code <= 57) return '🌧️';
  if (code >= 61 && code <= 67) return '☔';
  if (code >= 71 && code <= 77) return '❄️';
  if (code >= 80 && code <= 82) return '🌧️';
  if (code >= 85 && code <= 86) return '⛄';
  if (code >= 95) return '⚡';
  return '☁️';
}

function getWeatherDescription(code) {
  if (code === 0) return '快晴';
  if (code === 1) return '晴れ';
  if (code === 2) return '一部曇り';
  if (code === 3) return '曇り';
  if (code === 45 || code === 48) return '霧';
  if (code >= 51 && code <= 57) return '霧雨';
  if (code >= 61 && code <= 67) return '雨';
  if (code >= 71 && code <= 77) return '雪';
  if (code >= 80 && code <= 82) return 'にわか雨';
  if (code >= 85 && code <= 86) return '雪あられ';
  if (code >= 95) return '雷雨';
  return '不明';
}


function renderSunshineDiffBadge(thisYearH, lastYearH) {
  let ty = parseFloat(thisYearH);
  let ly = parseFloat(lastYearH);
  if (isNaN(ty) || isNaN(ly)) {
    return `<span style="font-size:11px; color:#666;">-</span>`;
  }
  let diff = Math.round((ty - ly) * 10) / 10;
  let ratio = (!isNaN(ly) && ly !== 0) ? Math.round((ty / ly) * 100) : '-';
  if (diff > 0) {
    return `<span style="background:#ffebee; color:#c62828; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #ffcdd2; white-space:nowrap;">+${diff.toFixed(1)}h 多い${ratio !== '-' ? ' (' + ratio + '%)' : ''}</span>`;
  } else if (diff < 0) {
    return `<span style="background:#e3f2fd; color:#1565c0; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #bbdefb; white-space:nowrap;">${Math.abs(diff).toFixed(1)}h 少ない${ratio !== '-' ? ' (' + ratio + '%)' : ''}</span>`;
  } else {
    return `<span style="background:#f5f5f5; color:#616161; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #e0e0e0; white-space:nowrap;">±0.0h</span>`;
  }
}

function renderTempDiffBadge(thisYearC, lastYearC) {
  let ty = parseFloat(thisYearC);
  let ly = parseFloat(lastYearC);
  if (isNaN(ty) || isNaN(ly)) {
    return `<span style="font-size:11px; color:#666;">-</span>`;
  }
  let diff = Math.round((ty - ly) * 10) / 10;
  if (diff > 0) {
    return `<span style="background:#ffebee; color:#c62828; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #ffcdd2; white-space:nowrap;">+${diff.toFixed(1)}℃ 高い</span>`;
  } else if (diff < 0) {
    return `<span style="background:#e3f2fd; color:#1565c0; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #bbdefb; white-space:nowrap;">${Math.abs(diff).toFixed(1)}℃ 低い</span>`;
  } else {
    return `<span style="background:#f5f5f5; color:#616161; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #e0e0e0; white-space:nowrap;">±0.0℃</span>`;
  }
}

function avgDailyMeanTemp(daily, startIdx, endIdx) {
  if (!daily || startIdx >= endIdx) return null;
  let sum = 0, n = 0;
  for (let i = startIdx; i < endIdx; i++) {
    let mean = null;
    if (daily.temperature_2m_mean && daily.temperature_2m_mean[i] != null && !isNaN(daily.temperature_2m_mean[i])) {
      mean = Number(daily.temperature_2m_mean[i]);
    } else if (daily.temperature_2m_max && daily.temperature_2m_min && daily.temperature_2m_max[i] != null && daily.temperature_2m_min[i] != null) {
      mean = (Number(daily.temperature_2m_max[i]) + Number(daily.temperature_2m_min[i])) / 2;
    }
    if (mean != null) { sum += mean; n++; }
  }
  return n ? Math.round((sum / n) * 10) / 10 : null;
}

function sumSunshineHours(daily, startIdx, endIdx) {
  if (!daily || !daily.sunshine_duration || startIdx >= endIdx) return null;
  let sec = 0, n = 0;
  for (let i = startIdx; i < endIdx; i++) {
    if (daily.sunshine_duration[i] != null && !isNaN(daily.sunshine_duration[i])) { sec += Number(daily.sunshine_duration[i]); n++; }
  }
  return n ? Math.round((sec / 3600) * 10) / 10 : null;
}

window.switchWeatherTab = function (tabName) {
  const names = ['forecast', 'past', 'history'];
  const active = names.indexOf(tabName) >= 0 ? tabName : 'forecast';
  const tabIds = { forecast: 'tabForecast', past: 'tabPast', history: 'tabHistory' };
  const contentIds = { forecast: 'contentForecast', past: 'contentPast', history: 'contentHistory' };
  const tF = document.getElementById('tabForecast');
  const cF = document.getElementById('contentForecast');
  if (!tF || !cF) return;
  names.forEach(function (name) {
    const t = document.getElementById(tabIds[name]);
    const c = document.getElementById(contentIds[name]);
    if (!t || !c) return;
    const on = name === active;
    t.style.borderBottom = on ? '3px solid #2196F3' : '3px solid transparent';
    t.style.color = on ? '#2196F3' : '#999';
    c.style.display = on ? 'block' : 'none';
  });
};

window.weatherSunshineState = window.weatherSunshineState || {
  data: null,
  historyData: null,
  todayStr: '',
  lastYearTodayStr: '',
  activeDays: 7,
  yearCompareOpen: false
};

window.toggleSunshineYearCompare = function (forceOpen) {
  const st = window.weatherSunshineState = window.weatherSunshineState || {};
  if (typeof forceOpen === 'boolean') st.yearCompareOpen = forceOpen;
  else st.yearCompareOpen = !st.yearCompareOpen;
  const body = document.getElementById('sunshineCompareAccordionBody');
  const chevron = document.getElementById('sunshineCompareChevron');
  const label = document.getElementById('sunshineCompareToggleLabel');
  const btn = document.getElementById('btnSunshineYearCompare');
  const open = !!st.yearCompareOpen;
  if (body) body.style.display = open ? 'block' : 'none';
  if (chevron) chevron.textContent = open ? '▲' : '▼';
  if (label) label.textContent = open ? '閉じる' : '開く';
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
};

window.calculateClimateDiff = (days) => {
  const st = window.weatherSunshineState;
  if (!st || !st.data || !st.data.daily || !st.data.daily.time) return null;
  const todayIndex = st.data.daily.time.indexOf(st.todayStr);
  if (todayIndex === -1) return null;
  const pastStartIdx = Math.max(0, todayIndex - days);
  const pastThisYearH = sumSunshineHours(st.data.daily, pastStartIdx, todayIndex);
  const pastThisYearC = avgDailyMeanTemp(st.data.daily, pastStartIdx, todayIndex);
  let pastLastYearH = null, pastLastYearC = null, nextLastYearH = null, nextLastYearC = null;
  const lyTodayIdx = (st.historyData && st.historyData.daily && st.historyData.daily.time) ? st.historyData.daily.time.indexOf(st.lastYearTodayStr) : -1;
  if (lyTodayIdx !== -1) {
    const lyPastStartIdx = Math.max(0, lyTodayIdx - days);
    pastLastYearH = sumSunshineHours(st.historyData.daily, lyPastStartIdx, lyTodayIdx);
    pastLastYearC = avgDailyMeanTemp(st.historyData.daily, lyPastStartIdx, lyTodayIdx);
  }
  const nextEndIdx = Math.min(st.data.daily.time.length, todayIndex + days);
  const actualNextDays = nextEndIdx - todayIndex;
  const nextThisYearH = sumSunshineHours(st.data.daily, todayIndex, nextEndIdx);
  const nextThisYearC = avgDailyMeanTemp(st.data.daily, todayIndex, nextEndIdx);
  if (lyTodayIdx !== -1) {
    const lyNextEndIdx = Math.min(st.historyData.daily.time.length, lyTodayIdx + actualNextDays);
    nextLastYearH = sumSunshineHours(st.historyData.daily, lyTodayIdx, lyNextEndIdx);
    nextLastYearC = avgDailyMeanTemp(st.historyData.daily, lyTodayIdx, lyNextEndIdx);
  }
  const fmtH = (v) => (v == null ? '-' : v.toFixed(1));
  const fmtC = (v) => (v == null ? '-' : v.toFixed(1));
  return {
    days, actualNextDays,
    pastThisYearH: fmtH(pastThisYearH), pastLastYearH: fmtH(pastLastYearH),
    nextThisYearH: fmtH(nextThisYearH), nextLastYearH: fmtH(nextLastYearH),
    pastThisYearC: fmtC(pastThisYearC), pastLastYearC: fmtC(pastLastYearC),
    nextThisYearC: fmtC(nextThisYearC), nextLastYearC: fmtC(nextLastYearC),
    pastSunBadge: renderSunshineDiffBadge(pastThisYearH, pastLastYearH),
    nextSunBadge: renderSunshineDiffBadge(nextThisYearH, nextLastYearH),
    pastTempBadge: renderTempDiffBadge(pastThisYearC, pastLastYearC),
    nextTempBadge: renderTempDiffBadge(nextThisYearC, nextLastYearC),
    pastBadge: renderSunshineDiffBadge(pastThisYearH, pastLastYearH),
    nextBadge: renderSunshineDiffBadge(nextThisYearH, nextLastYearH)
  };
};
window.calculateSunshineDiff = (days) => window.calculateClimateDiff(days);

/** 先週平均 → 直近の気温変化、および今週予報の傾向 */
window.calculateWeeklyWeatherOutlook = function () {
  const st = window.weatherSunshineState;
  if (!st || !st.data || !st.data.daily || !st.data.daily.time || !st.todayStr) return null;
  const daily = st.data.daily;
  const todayIndex = daily.time.indexOf(st.todayStr);
  if (todayIndex < 0) return null;

  const meanAt = (i) => {
    if (i < 0 || i >= daily.time.length) return null;
    if (daily.temperature_2m_mean && daily.temperature_2m_mean[i] != null && !isNaN(daily.temperature_2m_mean[i])) {
      return Number(daily.temperature_2m_mean[i]);
    }
    const mx = daily.temperature_2m_max && daily.temperature_2m_max[i];
    const mn = daily.temperature_2m_min && daily.temperature_2m_min[i];
    if (mx == null || mn == null || isNaN(mx) || isNaN(mn)) return null;
    return (Number(mx) + Number(mn)) / 2;
  };
  const avgRange = (start, end) => {
    let s = 0, n = 0;
    for (let i = start; i < end; i++) {
      const v = meanAt(i);
      if (v != null) { s += v; n++; }
    }
    return n ? Math.round((s / n) * 10) / 10 : null;
  };

  const lastWeekAvg = avgRange(Math.max(0, todayIndex - 7), todayIndex);
  const recentAvg = avgRange(Math.max(0, todayIndex - 2), todayIndex + 1);
  let weekDiff = null;
  if (lastWeekAvg != null && recentAvg != null) {
    weekDiff = Math.round((recentAvg - lastWeekAvg) * 10) / 10;
  }

  const end = Math.min(daily.time.length, todayIndex + 7);
  const forecastDays = Math.max(0, end - todayIndex);
  if (forecastDays <= 0) {
    return {
      lastWeekAvg, recentAvg, weekDiff,
      forecastDays: 0,
      chips: [],
      summary: '今週の予報データがありません'
    };
  }

  const rainA = daily.precipitation_sum || [];
  const codeA = daily.weathercode || [];
  const windA = daily.wind_speed_10m_max || [];
  const sunA = daily.sunshine_duration || [];

  let rainy = 0, sunny = 0, windy = 0, calmSunny = 0;
  const means = [];
  for (let i = todayIndex; i < end; i++) {
    const rain = Number(rainA[i]) || 0;
    const code = Number(codeA[i]) || 0;
    const wind = Number(windA[i]) || 0;
    const sunH = (Number(sunA[i]) || 0) / 3600;
    const isRainy = rain >= 1.5 || code >= 51;
    const isWindy = wind >= 10;
    const isSunny = !isRainy && (code <= 1 || sunH >= 5);
    if (isRainy) rainy++;
    if (isSunny) sunny++;
    if (isWindy) windy++;
    if (isSunny && wind < 6) calmSunny++;
    const m = meanAt(i);
    if (m != null) means.push(m);
  }

  const firstHalf = means.length >= 4
    ? means.slice(0, Math.ceil(means.length / 2))
    : means.slice(0, Math.min(3, means.length));
  const secondHalf = means.length >= 4
    ? means.slice(Math.ceil(means.length / 2))
    : means.slice(Math.max(0, means.length - 3));
  const avg = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
  const a1 = avg(firstHalf);
  const a2 = avg(secondHalf);
  let tempTrend = '横ばい';
  let tempTrendDiff = null;
  if (a1 != null && a2 != null) {
    tempTrendDiff = Math.round((a2 - a1) * 10) / 10;
    if (tempTrendDiff >= 1.0) tempTrend = '上がる';
    else if (tempTrendDiff <= -1.0) tempTrend = '下がる';
  }

  const chips = [];
  if (tempTrend === '上がる') {
    chips.push({ icon: '🔺', text: `気温は上がる傾向（後半 +${Math.abs(tempTrendDiff)}℃）`, color: '#c62828', bg: '#ffebee' });
  } else if (tempTrend === '下がる') {
    chips.push({ icon: '🔻', text: `気温は下がる傾向（後半 ${tempTrendDiff}℃）`, color: '#1565c0', bg: '#e3f2fd' });
  } else {
    chips.push({ icon: '➡️', text: '気温はほぼ横ばい', color: '#546e7a', bg: '#eceff1' });
  }

  if (rainy >= 4) chips.push({ icon: '🌧️', text: `雨の日が多い（${rainy}/${forecastDays}日）`, color: '#0277bd', bg: '#e1f5fe' });
  else if (rainy >= 2) chips.push({ icon: '🌦️', text: `雨日あり（${rainy}/${forecastDays}日）`, color: '#0277bd', bg: '#e1f5fe' });
  else if (rainy === 0 && sunny >= Math.max(4, forecastDays - 1)) {
    chips.push({ icon: '☀️', text: '晴れだけ続きそう', color: '#e65100', bg: '#fff3e0' });
  } else if (sunny >= 4) {
    chips.push({ icon: '🌤️', text: `晴れ多め（${sunny}/${forecastDays}日）`, color: '#ef6c00', bg: '#fff8e1' });
  }

  if (windy >= 3) chips.push({ icon: '💨', text: `風の強い日が多い（${windy}/${forecastDays}日）`, color: '#6a1b9a', bg: '#f3e5f5' });
  else if (windy >= 1) chips.push({ icon: '🌬️', text: `強風日あり（${windy}/${forecastDays}日）`, color: '#6a1b9a', bg: '#f3e5f5' });

  if (calmSunny >= 3 && rainy <= 1) {
    chips.push({ icon: '🌿', text: '作業向きの穏やかな晴れあり', color: '#2e7d32', bg: '#e8f5e9' });
  }

  const parts = chips.map(c => c.text);
  return {
    lastWeekAvg,
    recentAvg,
    weekDiff,
    forecastDays,
    rainy,
    sunny,
    windy,
    tempTrend,
    tempTrendDiff,
    chips,
    summary: parts.join(' ／ ')
  };
};

window.renderWeeklyWeatherOutlookHtml = function () {
  const o = typeof window.calculateWeeklyWeatherOutlook === 'function'
    ? window.calculateWeeklyWeatherOutlook()
    : null;
  if (!o) {
    return `<div style="background:#f5f5f5;border:1px solid #e0e0e0;border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:12px;color:#888;">週間の気温・予報まとめを計算できませんでした</div>`;
  }

  let weekDiffHtml = '<span style="color:#888;">データ不足</span>';
  if (o.weekDiff != null) {
    if (o.weekDiff > 0) {
      weekDiffHtml = `<span style="color:#d32f2f;font-weight:bold;background:#ffebee;padding:3px 8px;border-radius:999px;">先週比 +${o.weekDiff}℃ 上がった</span>`;
    } else if (o.weekDiff < 0) {
      weekDiffHtml = `<span style="color:#1976d2;font-weight:bold;background:#e3f2fd;padding:3px 8px;border-radius:999px;">先週比 ${o.weekDiff}℃ 下がった</span>`;
    } else {
      weekDiffHtml = `<span style="color:#616161;font-weight:bold;background:#f0f0f0;padding:3px 8px;border-radius:999px;">先週比 ±0℃</span>`;
    }
  }

  const chipsHtml = (o.chips || []).map(c =>
    `<span style="display:inline-flex;align-items:center;gap:4px;background:${c.bg};color:${c.color};border:1px solid ${c.color}33;padding:4px 8px;border-radius:999px;font-size:11px;font-weight:bold;white-space:nowrap;">${c.icon} ${c.text}</span>`
  ).join('');

  return `
    <div style="background:#f3e5f5;border:1px solid #ce93d8;border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:12px;">
      <div style="font-weight:bold;color:#6a1b9a;margin-bottom:8px;font-size:13px;">🧭 先週からの変化 ／ 今週の予想</div>
      <div style="background:#fff;border-radius:6px;border:1px solid #e1bee7;padding:8px 10px;margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <span>🌡 直近の平均 <b>${o.recentAvg != null ? o.recentAvg + '℃' : '-'}</b>
            <span style="color:#888;font-size:11px;">（先週平均 ${o.lastWeekAvg != null ? o.lastWeekAvg + '℃' : '-'}）</span>
          </span>
          <div>${weekDiffHtml}</div>
        </div>
      </div>
      <div style="background:#fff;border-radius:6px;border:1px solid #e1bee7;padding:8px 10px;">
        <div style="font-weight:bold;color:#4a148c;margin-bottom:6px;">今週の予想（${o.forecastDays}日間）</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">${chipsHtml || '<span style="color:#888;">特記事項なし</span>'}</div>
      </div>
      <div style="font-size:10px;color:#888;margin-top:6px;line-height:1.4;">※先週＝今日より前の7日平均、直近＝今日含む最大3日平均。今週予想は今日からの予報です。</div>
    </div>
  `;
};

window.renderSunshineContentHtml = (diff) => {
  if (!diff) return '<div style="color:#888; text-align:center; padding:10px;">比較データなし</div>';
  const pastLabel = diff.days === 7 ? '7日間' : (diff.days === 14 ? '2週間' : '1ヶ月');
  const nextLabel = diff.actualNextDays === 7 ? '7日間' : (diff.actualNextDays === 14 ? '2週間' : `${diff.actualNextDays}日間`);
  return `
    <div style="display:flex; flex-direction:column; gap:8px;">
      <div style="background:#ffffff; padding:8px 10px; border-radius:6px; border:1px solid #ffe0b2;">
        <div style="font-weight:bold; color:#e65100; margin-bottom:6px; font-size:12px;">直近${pastLabel}</div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px; flex-wrap:wrap;">
          <span style="font-size:12px;">🌡 平均気温 <b>${diff.pastThisYearC}℃</b> <span style="color:#888;">/ 昨年 ${diff.pastLastYearC}℃</span></span>
          <div>${diff.pastTempBadge}</div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-size:12px;">☀️ 日照時間 <b>${diff.pastThisYearH}h</b> <span style="color:#888;">/ 昨年 ${diff.pastLastYearH}h</span></span>
          <div>${diff.pastSunBadge || diff.pastBadge}</div>
        </div>
      </div>
      <div style="background:#ffffff; padding:8px 10px; border-radius:6px; border:1px solid #ffe0b2;">
        <div style="font-weight:bold; color:#e65100; margin-bottom:6px; font-size:12px;">今後${nextLabel}（予報 vs 昨年実績）</div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px; flex-wrap:wrap;">
          <span style="font-size:12px;">🌡 平均気温 <b>${diff.nextThisYearC}℃</b> <span style="color:#888;">/ 昨年 ${diff.nextLastYearC}℃</span></span>
          <div>${diff.nextTempBadge}</div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-size:12px;">☀️ 日照時間 <b>${diff.nextThisYearH}h</b> <span style="color:#888;">/ 昨年 ${diff.nextLastYearH}h</span></span>
          <div>${diff.nextSunBadge || diff.nextBadge}</div>
        </div>
      </div>
    </div>
  `;
};

window.switchSunshinePeriod = (days) => {
  window.weatherSunshineState.activeDays = days;
  [{ el: document.getElementById('btnSun7'), d: 7 }, { el: document.getElementById('btnSun14'), d: 14 }, { el: document.getElementById('btnSun30'), d: 30 }].forEach(item => {
    if (!item.el) return;
    if (item.d === days) { item.el.style.background = '#e65100'; item.el.style.color = '#ffffff'; }
    else { item.el.style.background = 'transparent'; item.el.style.color = '#e65100'; }
  });
  const container = document.getElementById('sunshineComparisonContent');
  if (container) container.innerHTML = window.renderSunshineContentHtml(window.calculateClimateDiff(days));
};

window.renderSunshinePanelHtml = () => {
  const st = window.weatherSunshineState || {};
  const activeDays = st.activeDays || 7;
  const open = !!st.yearCompareOpen;
  const diff = window.calculateClimateDiff(activeDays);
  return `
    <div style="background:#fff8e1; border:1px solid #ffe082; border-radius:8px; padding:8px 10px; margin-bottom:12px; font-size:12px;">
      <button type="button" id="btnSunshineYearCompare" onclick="toggleSunshineYearCompare()" aria-expanded="${open ? 'true' : 'false'}"
        style="width:100%; display:flex; justify-content:space-between; align-items:center; gap:8px; border:none; background:transparent; cursor:pointer; padding:4px 2px; text-align:left;">
        <span style="font-weight:bold; color:#e65100; font-size:13px;">📊 昨年との気温・日照比較</span>
        <span style="display:inline-flex; align-items:center; gap:6px; color:#e65100; font-size:11px; font-weight:bold; white-space:nowrap;">
          <span id="sunshineCompareToggleLabel">${open ? '閉じる' : '開く'}</span>
          <span id="sunshineCompareChevron">${open ? '▲' : '▼'}</span>
        </span>
      </button>
      <div id="sunshineCompareAccordionBody" style="display:${open ? 'block' : 'none'}; margin-top:8px;">
        <div style="display:flex; justify-content:flex-end; margin-bottom:8px;">
          <div style="display:flex; gap:3px; background:#ffe0b2; padding:2px; border-radius:6px;">
            <button type="button" onclick="event.stopPropagation(); switchSunshinePeriod(7)" id="btnSun7" style="border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer; background:${activeDays === 7 ? '#e65100' : 'transparent'}; color:${activeDays === 7 ? '#fff' : '#e65100'};">7日間</button>
            <button type="button" onclick="event.stopPropagation(); switchSunshinePeriod(14)" id="btnSun14" style="border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer; background:${activeDays === 14 ? '#e65100' : 'transparent'}; color:${activeDays === 14 ? '#fff' : '#e65100'};">2週間</button>
            <button type="button" onclick="event.stopPropagation(); switchSunshinePeriod(30)" id="btnSun30" style="border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer; background:${activeDays === 30 ? '#e65100' : 'transparent'}; color:${activeDays === 30 ? '#fff' : '#e65100'};">1ヶ月</button>
          </div>
        </div>
        <div id="sunshineComparisonContent">${window.renderSunshineContentHtml(diff)}</div>
        <div style="font-size:10px; color:#888; margin-top:6px; line-height:1.4;">※平均気温は日ごとの（最高+最低）÷2 の平均。今後は予報値と昨年実績の比較です。</div>
      </div>
    </div>
  `;
};

const MAP_WEATHER_HUD_TTL_MS = 5 * 60 * 1000;
const MAP_WEATHER_HUD_MOVE_THRESHOLD = 0.015;
const MAP_WEATHER_HUD_DEBOUNCE_MS = 450;
const MAP_WEATHER_HUD_CACHE_MAX = 50;
const _mapWeatherHudCache = new Map();
let _mapWeatherHudLastPos = null;
let _mapWeatherHudLastAt = 0;
let _mapWeatherHudDebounceTimer = null;
let _mapWeatherHudSeq = 0;
let _mapWeatherHudAbort = null;
let _mapWeatherHudRefreshTimer = null;
let _mapWeatherHudInitialized = false;
let _mapWeatherHudVisibilityBound = false;

function toFiniteWeatherNum_(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function windDirToJp8_(deg) {
  const d = toFiniteWeatherNum_(deg);
  if (d === null) return '';
  const dirs = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
  return dirs[Math.round((((d % 360) + 360) % 360) / 45) % 8];
}

function getTokyoHourlyNowIndex_(hourly) {
  if (!hourly || !Array.isArray(hourly.time) || !hourly.time.length) return -1;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false
    }).formatToParts(new Date());
    const mapParts = {};
    parts.forEach((p) => { mapParts[p.type] = p.value; });
    const hourStr = mapParts.hour === '24' ? '00' : mapParts.hour;
    const prefix = `${mapParts.year}-${mapParts.month}-${mapParts.day}T${hourStr}:00`;
    const exactIdx = hourly.time.indexOf(prefix);
    if (exactIdx >= 0) return exactIdx;
  } catch (e) { }
  return 0;
}

function extractCurrentMapWeather_(data) {
  const cur = (data && data.current) ? data.current : {};
  const cw = (data && data.current_weather) ? data.current_weather : {};
  const hourly = (data && data.hourly) ? data.hourly : null;
  const hIdx = getTokyoHourlyNowIndex_(hourly);
  const hourlyVal = (key) => (hourly && hIdx >= 0 && Array.isArray(hourly[key])) ? hourly[key][hIdx] : null;

  const pickNum = (...candidates) => {
    for (let i = 0; i < candidates.length; i++) {
      const n = toFiniteWeatherNum_(candidates[i]);
      if (n !== null) return n;
    }
    return null;
  };

  return {
    temp: pickNum(cur.temperature_2m, cw.temperature, hourlyVal('temperature_2m')),
    humidity: pickNum(cur.relative_humidity_2m, hourlyVal('relative_humidity_2m')),
    windSpeed: pickNum(cur.wind_speed_10m, cw.windspeed, hourlyVal('wind_speed_10m')),
    windDir: pickNum(cur.wind_direction_10m, cw.winddirection, hourlyVal('wind_direction_10m')),
    rain: pickNum(cur.precipitation, hourlyVal('precipitation')),
    time: cur.time || cw.time || (hourly && hIdx >= 0 ? hourly.time[hIdx] : '') || ''
  };
}

function setMapWeatherHudCache_(key, metrics, nowMs) {
  if (_mapWeatherHudCache.has(key)) _mapWeatherHudCache.delete(key);
  _mapWeatherHudCache.set(key, { metrics, at: nowMs });
  while (_mapWeatherHudCache.size > MAP_WEATHER_HUD_CACHE_MAX) {
    const oldestKey = _mapWeatherHudCache.keys().next().value;
    if (oldestKey === undefined) break;
    _mapWeatherHudCache.delete(oldestKey);
  }
}

function renderScheduleMapWeatherHud_(metrics, meta) {
  const hud = document.getElementById('scheduleMapWeatherHud');
  if (!hud) return;
  hud.classList.remove('is-loading');
  if (!metrics) return;

  const tempEl = document.getElementById('smwTemp');
  const humEl = document.getElementById('smwHum');
  const windEl = document.getElementById('smwWind');
  const rainEl = document.getElementById('smwRain');

  const tempItem = tempEl ? tempEl.closest('.smw-item--temp') : null;
  const windItem = windEl ? windEl.closest('.smw-item--wind') : null;
  const rainItem = rainEl ? rainEl.closest('.smw-item--rain') : null;

  const tempStr = metrics.temp !== null ? `${metrics.temp.toFixed(1)}℃` : '--℃';
  if (tempEl) tempEl.textContent = tempStr;
  if (tempItem) {
    tempItem.classList.toggle('is-hot', metrics.temp !== null && metrics.temp >= 30);
    tempItem.classList.toggle('is-cold', metrics.temp !== null && metrics.temp <= 2);
  }

  const humStr = metrics.humidity !== null ? `${Math.round(metrics.humidity)}%` : '--%';
  if (humEl) humEl.textContent = humStr;

  const windDirStr = windDirToJp8_(metrics.windDir);
  const windSpeedStr = metrics.windSpeed !== null ? `${metrics.windSpeed.toFixed(1)}m/s` : '--m/s';
  if (windEl) {
    windEl.textContent = windSpeedStr;
    if (windDirStr) {
      const dirSpan = document.createElement('span');
      dirSpan.className = 'smw-wind-dir';
      dirSpan.textContent = windDirStr;
      windEl.appendChild(dirSpan);
    }
  }
  if (windItem) {
    const isAlert = metrics.windSpeed !== null && metrics.windSpeed >= 10;
    const isWarn = !isAlert && metrics.windSpeed !== null && metrics.windSpeed >= 5;
    windItem.classList.toggle('is-alert', isAlert);
    windItem.classList.toggle('is-warn', isWarn);
  }

  const rainStr = metrics.rain !== null ? `${metrics.rain.toFixed(1)}mm` : '--mm';
  if (rainEl) rainEl.textContent = rainStr;
  if (rainItem) {
    rainItem.classList.toggle('is-wet', metrics.rain !== null && metrics.rain > 0);
  }

  const timeMatch = String(metrics.time || '').match(/T(\d{2}:\d{2})/);
  const obsTime = timeMatch ? `${timeMatch[1]}現在` : '現在値';
  const coordText = (meta && Number.isFinite(meta.lat) && Number.isFinite(meta.lng))
    ? `${meta.lat.toFixed(3)}, ${meta.lng.toFixed(3)}`
    : '表示中の地点';
  const windFull = windDirStr ? `${windSpeedStr} (${windDirStr})` : windSpeedStr;
  hud.title = `地図表示地点 (${coordText}) ${obsTime}｜気温 ${tempStr} / 湿度 ${humStr} / 風 ${windFull} / 降水量 ${rainStr} ※タップで詳細予報`;
}

function updateScheduleMapWeatherHudFromWeatherData_(data, lat, lng) {
  if (!data || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
  const latNum = Number(lat);
  const lngNum = Number(lng);
  const metrics = extractCurrentMapWeather_(data);
  const now = Date.now();
  const cacheKey = `${latNum.toFixed(2)},${lngNum.toFixed(2)}`;
  setMapWeatherHudCache_(cacheKey, metrics, now);

  const center = (typeof map !== 'undefined' && map && typeof map.getCenter === 'function') ? map.getCenter() : null;
  const isNearCurrentCenter = !center || (Math.abs(center.lat() - latNum) < 0.02 && Math.abs(center.lng() - lngNum) < 0.02);
  if (!_mapWeatherHudLastPos || isNearCurrentCenter) {
    _mapWeatherHudInitialized = true;
    _mapWeatherHudLastPos = { lat: latNum, lng: lngNum };
    _mapWeatherHudLastAt = now;
    renderScheduleMapWeatherHud_(metrics, { lat: latNum, lng: lngNum });
  }
}

async function fetchMapWeatherHudNow_(force) {
  if (typeof map === 'undefined' || !map || typeof map.getCenter !== 'function') return;
  const hud = document.getElementById('scheduleMapWeatherHud');
  if (!hud) return;

  const center = map.getCenter();
  if (!center) return;
  const lat = center.lat();
  const lng = center.lng();
  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const now = Date.now();

  if (!force && _mapWeatherHudLastPos && (now - _mapWeatherHudLastAt) < MAP_WEATHER_HUD_TTL_MS) {
    const diffLat = Math.abs(lat - _mapWeatherHudLastPos.lat);
    const diffLng = Math.abs(lng - _mapWeatherHudLastPos.lng);
    if (diffLat < MAP_WEATHER_HUD_MOVE_THRESHOLD && diffLng < MAP_WEATHER_HUD_MOVE_THRESHOLD) {
      return;
    }
  }

  const cached = _mapWeatherHudCache.get(cacheKey);
  if (!force && cached && (now - cached.at) < MAP_WEATHER_HUD_TTL_MS) {
    _mapWeatherHudInitialized = true;
    _mapWeatherHudLastPos = { lat, lng };
    _mapWeatherHudLastAt = cached.at;
    renderScheduleMapWeatherHud_(cached.metrics, { lat, lng });
    return;
  }

  const seq = ++_mapWeatherHudSeq;
  if (_mapWeatherHudAbort) {
    try { _mapWeatherHudAbort.abort(); } catch (e) { }
  }
  _mapWeatherHudAbort = (typeof AbortController === 'function') ? new AbortController() : null;
  hud.classList.add('is-loading');

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms&timezone=Asia%2FTokyo`;
    const fetchOpts = _mapWeatherHudAbort ? { signal: _mapWeatherHudAbort.signal } : undefined;
    const res = await fetch(url, fetchOpts);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (seq !== _mapWeatherHudSeq) return;

    const metrics = extractCurrentMapWeather_(data);
    const fetchedAt = Date.now();
    setMapWeatherHudCache_(cacheKey, metrics, fetchedAt);
    _mapWeatherHudInitialized = true;
    _mapWeatherHudLastPos = { lat, lng };
    _mapWeatherHudLastAt = fetchedAt;
    renderScheduleMapWeatherHud_(metrics, { lat, lng });
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    if (seq === _mapWeatherHudSeq) {
      hud.classList.remove('is-loading');
    }
    console.warn('地図表示地点の気象HUD取得エラー:', e);
  }
}

function scheduleMapWeatherHudFetch_(opts) {
  opts = opts || {};
  if (!_mapWeatherHudInitialized || opts.immediate) {
    if (_mapWeatherHudDebounceTimer) {
      clearTimeout(_mapWeatherHudDebounceTimer);
      _mapWeatherHudDebounceTimer = null;
    }
    fetchMapWeatherHudNow_(!!opts.force);
    return;
  }
  if (_mapWeatherHudDebounceTimer) clearTimeout(_mapWeatherHudDebounceTimer);
  _mapWeatherHudDebounceTimer = setTimeout(() => {
    _mapWeatherHudDebounceTimer = null;
    fetchMapWeatherHudNow_(!!opts.force);
  }, MAP_WEATHER_HUD_DEBOUNCE_MS);
}

window.refreshScheduleMapWeatherHud = () => scheduleMapWeatherHudFetch_({ immediate: true, force: true });

function startMapWeatherHudAutoRefresh_() {
  if (!_mapWeatherHudRefreshTimer) {
    _mapWeatherHudRefreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && typeof map !== 'undefined' && map) {
        fetchMapWeatherHudNow_(true);
      }
    }, MAP_WEATHER_HUD_TTL_MS);
  }
  if (!_mapWeatherHudVisibilityBound) {
    _mapWeatherHudVisibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && typeof map !== 'undefined' && map) {
        fetchMapWeatherHudNow_(false);
      }
    });
  }
}

async function fetchWeatherAndUpdateUI(options) {
  options = options || {};
  const explicit = isFinite(Number(options.lat)) && isFinite(Number(options.lng));
  const placeId = options.placeId || 'here';
  const force = !!options.force || placeId !== 'here';
  if (!explicit && !map) return;
  let lat;
  let lng;
  if (explicit) {
    lat = Number(options.lat);
    lng = Number(options.lng);
  } else {
    const center = map.getCenter();
    lat = center.lat();
    lng = center.lng();
  }

  if (!force && lastWeatherFetchPos) {
    let diffLat = Math.abs(lat - lastWeatherFetchPos.lat);
    let diffLng = Math.abs(lng - lastWeatherFetchPos.lng);
    if (diffLat < 0.05 && diffLng < 0.05) return;
  }
  if (placeId === 'here') lastWeatherFetchPos = { lat, lng };
  const ctx = (typeof window.beginWeatherFetch === 'function')
    ? window.beginWeatherFetch({ lat: lat, lng: lng, placeId: placeId, refreshModal: !!options.refreshModal })
    : { lat: lat, lng: lng, placeId: placeId, refreshModal: false, isolate: false };

  try {
    let forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current_weather=true&current=temperature_2m,relative_humidity_2m,pressure_msl,weather_code,wind_speed_10m,wind_direction_10m,precipitation&past_days=31&forecast_days=16&hourly=temperature_2m,precipitation,precipitation_probability,relative_humidity_2m,wind_speed_10m,wind_direction_10m,pressure_msl,weathercode&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunshine_duration,wind_speed_10m_max,sunrise,sunset&wind_speed_unit=ms&timezone=Asia%2FTokyo`;

    let today = new Date();
    let formatYMD = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, '0') + "-" + String(d.getDate()).padStart(2, '0');
    let todayStr = formatYMD(today);

    let lastYearToday = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());
    let lastYearTodayStr = formatYMD(lastYearToday);
    let lastYearStart = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() - 31);
    let lastYearEnd = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() + 31);

    let historyUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lng}&start_date=${formatYMD(lastYearStart)}&end_date=${formatYMD(lastYearEnd)}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,sunshine_duration,wind_speed_10m_max&wind_speed_unit=ms&timezone=Asia%2FTokyo`;

    let [resForecast, resHistory] = await Promise.all([
      fetch(forecastUrl),
      fetch(historyUrl).catch(() => null)
    ]);

    let data = await resForecast.json();
    let historyData = resHistory && resHistory.ok ? await resHistory.json() : null;

    let todayIndex = data.daily && data.daily.time ? data.daily.time.indexOf(todayStr) : -1;
    if (todayIndex === -1) todayIndex = 31;

    let currentCode = data.current_weather.weathercode;
    let emoji = getWeatherEmoji(currentCode);
    let tomorrowCode = data.daily.weathercode[todayIndex + 1] || data.daily.weathercode[1];
    let tomorrowEmoji = getWeatherEmoji(tomorrowCode);
    let btnWeather = document.getElementById('btnWeather');
    if (placeId === 'here' && btnWeather) {
      if (typeof window.pmWeatherIconHtml === 'function') {
        const todayIcon = window.pmWeatherIconHtml(currentCode, 18);
        const tomorrowIcon = window.pmWeatherIconHtml(tomorrowCode, 13);
        btnWeather.innerHTML = `<div style="display:flex; flex-direction:column; align-items:center; line-height:1.1; gap:1px;">${todayIcon}<span style="display:inline-flex; align-items:center; gap:2px; font-size:10px; color:#555;">明${tomorrowIcon}</span></div>`;
      } else {
        btnWeather.innerHTML = `<div style="display:flex; flex-direction:column; align-items:center; line-height:1.2; margin-top:2px;"><span style="font-size:18px;">${emoji}</span><span style="font-size:10px; color:#555;">明${tomorrowEmoji}</span></div>`;
      }
    }
    if (placeId === 'here') {
      updateScheduleMapWeatherHudFromWeatherData_(data, lat, lng);
    }

    if (typeof window.holdWeatherFetch === 'function') window.holdWeatherFetch(ctx);
    // --- 気温・日照比較ステート保持 ---
    window.weatherSunshineState = window.weatherSunshineState || {
      data: null, historyData: null, todayStr: '', lastYearTodayStr: '', activeDays: 7, yearCompareOpen: false
    };
    window.weatherSunshineState.data = data;
    window.weatherSunshineState.historyData = historyData;
    window.weatherSunshineState.todayStr = todayStr;
    window.weatherSunshineState.lastYearTodayStr = lastYearTodayStr;
    window.weatherSunshineState.lat = lat;
    window.weatherSunshineState.lng = lng;

    let html = `<div style="padding: 10px;">`;

    if (typeof window.renderNearTermWeatherSectionHtml === 'function') {
      html += window.renderNearTermWeatherSectionHtml(data);
    }

    html += `<div style="font-size: 16px; font-weight: bold; margin-bottom: 10px; border-bottom: 2px solid #2196F3; padding-bottom: 5px;">現在の天気: ${emoji} ${getWeatherDescription(currentCode)} (${data.current_weather.temperature}℃)</div>`;

    // --- 🌡️ 昨日との温度差計算・表示パネル ---
    if (todayIndex > 0 && data.daily && data.daily.temperature_2m_max) {
      let yMax = data.daily.temperature_2m_max[todayIndex - 1];
      let yMin = data.daily.temperature_2m_min[todayIndex - 1];
      let tMax = data.daily.temperature_2m_max[todayIndex];
      let tMin = data.daily.temperature_2m_min[todayIndex];

      let diffMaxStr = '';
      let diffMinStr = '';
      if (yMax !== undefined && tMax !== undefined) {
        let diffMax = Math.round((tMax - yMax) * 10) / 10;
        if (diffMax > 0) diffMaxStr = `<span style="color:#d32f2f; font-weight:bold; background:#ffebee; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 +${diffMax}℃ 🔺</span>`;
        else if (diffMax < 0) diffMaxStr = `<span style="color:#1976d2; font-weight:bold; background:#e3f2fd; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 ${diffMax}℃ 🔻</span>`;
        else diffMaxStr = `<span style="color:#666; font-weight:bold; background:#f0f0f0; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 ±0℃</span>`;
      }
      if (yMin !== undefined && tMin !== undefined) {
        let diffMin = Math.round((tMin - yMin) * 10) / 10;
        if (diffMin > 0) diffMinStr = `<span style="color:#d32f2f; font-weight:bold; background:#ffebee; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 +${diffMin}℃ 🔺</span>`;
        else if (diffMin < 0) diffMinStr = `<span style="color:#1976d2; font-weight:bold; background:#e3f2fd; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 ${diffMin}℃ 🔻</span>`;
        else diffMinStr = `<span style="color:#666; font-weight:bold; background:#f0f0f0; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 ±0℃</span>`;
      }

      html += `<div style="background:#f8f9fa; border:1px solid #e0e0e0; border-radius:8px; padding:8px 12px; margin-bottom:10px; font-size:12px;">
        <div style="font-weight:bold; color:#333; margin-bottom:4px; font-size:13px;">🌡️ 本日の予想気温（昨日との温度差）</div>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
          <div>最高: <span style="color:#F44336; font-weight:bold; font-size:14px;">${tMax}℃</span> ${diffMaxStr}</div>
          <div>最低: <span style="color:#1976D2; font-weight:bold; font-size:14px;">${tMin}℃</span> ${diffMinStr}</div>
        </div>
      </div>`;
    }

    // --- 🧭 先週比・今週予想 ---
    if (typeof window.renderWeeklyWeatherOutlookHtml === 'function') {
      html += window.renderWeeklyWeatherOutlookHtml();
    }

    // --- 📊 気温・日照 昨年比較パネル（アコーディオン） ---
    if (historyData && historyData.daily && typeof window.renderSunshinePanelHtml === 'function') {
      html += window.renderSunshinePanelHtml();
    }
    if (typeof window.renderAgriWeatherPanelHtml === 'function') {
      html += window.renderAgriWeatherPanelHtml();
    }

    html += `<div style="display:flex; margin-bottom:15px; border-bottom:1px solid #ccc;">
      <div id="tabForecast" onclick="switchWeatherTab('forecast')" style="flex:1; text-align:center; padding:10px; font-weight:bold; cursor:pointer; border-bottom:3px solid #2196F3; color:#2196F3;">週間予報</div>
      <div id="tabHistory" onclick="switchWeatherTab('history')" style="flex:1; text-align:center; padding:10px; font-weight:bold; cursor:pointer; border-bottom:3px solid transparent; color:#999;">昨年の同時期 (前後1ヶ月)</div>
    </div>`;

    html += `<div id="contentForecast">`;
    html += `<div style="margin-bottom:15px; text-align:center;">`;
    html += `<button onclick="openRadarModal(${lat}, ${lng})" style="width:100%; max-width:300px; padding:12px; background:#2196F3; color:white; border:none; border-radius:6px; font-weight:bold; font-size:16px; cursor:pointer; box-shadow:0 2px 5px rgba(0,0,0,0.2);">🌧️ 雨雲レーダーを大画面で見る</button>`;
    html += `</div>`;

    html += `<div style="font-weight:bold; color:#333; margin-bottom:5px;">📅 週間予報</div>`;
    html += `<table style="width: 100%; border-collapse: collapse; font-size: 13px;">`;
    html += `<tr style="background: #f0f0f0; border-bottom: 1px solid #ccc;">
               <th style="padding: 6px 4px; text-align: left;">日付</th>
               <th style="padding: 6px 4px; text-align: center;">天気</th>
               <th style="padding: 6px 4px; text-align: right;">最高/最低 (前日差)</th>
               <th style="padding: 6px 4px; text-align: right;">降水</th>
               <th style="padding: 6px 4px; text-align: right;">日照</th>
               <th style="padding: 6px 4px; text-align: right;">風速</th>
             </tr>`;

    for (let i = todayIndex; i < data.daily.time.length; i++) {
      let dateStr = data.daily.time[i];
      let d = new Date(dateStr);
      let shortDate = `${d.getMonth() + 1}/${d.getDate()}`;
      let code = data.daily.weathercode[i];
      let maxT = data.daily.temperature_2m_max[i];
      let minT = data.daily.temperature_2m_min[i];
      let pcp = data.daily.precipitation_sum ? (data.daily.precipitation_sum[i] !== undefined ? data.daily.precipitation_sum[i] + 'mm' : '-') : '-';
      let sunSec = data.daily.sunshine_duration ? data.daily.sunshine_duration[i] : null;
      let sunHours = (sunSec !== null && sunSec !== undefined) ? (sunSec / 3600).toFixed(1) + 'h' : '-';
      let wind = data.daily.wind_speed_10m_max ? (data.daily.wind_speed_10m_max[i] !== undefined ? data.daily.wind_speed_10m_max[i] + 'm/s' : '-') : '-';
      let dEmoji = getWeatherEmoji(code);
      let dDesc = getWeatherDescription(code);

      let prevMax = (i > 0 && data.daily.temperature_2m_max) ? data.daily.temperature_2m_max[i - 1] : undefined;
      let prevMin = (i > 0 && data.daily.temperature_2m_min) ? data.daily.temperature_2m_min[i - 1] : undefined;
      let diffMaxInline = '';
      let diffMinInline = '';
      if (prevMax !== undefined && maxT !== undefined) {
        let dm = Math.round((maxT - prevMax) * 10) / 10;
        if (dm > 0) diffMaxInline = `<span style="font-size:10px; color:#d32f2f;">(+${dm})</span>`;
        else if (dm < 0) diffMaxInline = `<span style="font-size:10px; color:#1976d2;">(${dm})</span>`;
      }
      if (prevMin !== undefined && minT !== undefined) {
        let dn = Math.round((minT - prevMin) * 10) / 10;
        if (dn > 0) diffMinInline = `<span style="font-size:10px; color:#d32f2f;">(+${dn})</span>`;
        else if (dn < 0) diffMinInline = `<span style="font-size:10px; color:#1976d2;">(${dn})</span>`;
      }

      html += `<tr style="border-bottom: 1px solid #eee;">
                 <td style="padding: 6px 4px; text-align: left;">${shortDate}</td>
                 <td style="padding: 6px 4px; text-align: center;" title="${dDesc}">${dEmoji}</td>
                 <td style="padding: 6px 4px; text-align: right;"><span style="color: #F44336;">${maxT}</span>${diffMaxInline} / <span style="color: #1976D2;">${minT}</span>${diffMinInline}℃</td>
                 <td style="padding: 6px 4px; text-align: right; color:#2196F3;">${pcp}</td>
                 <td style="padding: 6px 4px; text-align: right; color:#FF9800;">${sunHours}</td>
                 <td style="padding: 6px 4px; text-align: right; color:#4CAF50;">${wind}</td>
               </tr>`;
    }
    html += `</table>`;
    if (typeof window.renderPastWeatherTableHtml === 'function') {
      html += window.renderPastWeatherTableHtml();
    }
    html += `<div style="font-size: 11px; color: #999; text-align: right; margin-top: 10px;">Data: Open-Meteo</div>`;
    html += `</div>`;

    html += `<div id="contentHistory" style="display:none;">`;
    if (historyData && historyData.daily) {
      let lastYearTodayStr = formatYMD(lastYearToday);
      html += `<div style="font-weight:bold; color:#333; margin-bottom:5px;">📅 昨年の天気 (本日±1ヶ月) ★:本日の同日</div>`;
      html += `<table style="width: 100%; border-collapse: collapse; font-size: 13px;">`;
      html += `<tr style="background: #fff8e1; border-bottom: 1px solid #ccc;">
                  <th style="padding: 6px 4px; text-align: left;">日付</th>
                  <th style="padding: 6px 4px; text-align: center;">天気</th>
                  <th style="padding: 6px 4px; text-align: right;">最高/最低</th>
                  <th style="padding: 6px 4px; text-align: right;">降水</th>
                  <th style="padding: 6px 4px; text-align: right;">日照</th>
                  <th style="padding: 6px 4px; text-align: right;">風速</th>
                </tr>`;
      for (let i = 0; i < historyData.daily.time.length; i++) {
        let dateStr = historyData.daily.time[i];
        let d = new Date(dateStr);
        let shortDate = `${d.getMonth() + 1}/${d.getDate()}`;
        let isTodayLastYear = (dateStr === lastYearTodayStr);
        if (isTodayLastYear) {
          shortDate += '★';
        }
        let code = historyData.daily.weathercode[i];
        let maxT = historyData.daily.temperature_2m_max[i];
        let minT = historyData.daily.temperature_2m_min[i];
        let pcp = historyData.daily.precipitation_sum ? (historyData.daily.precipitation_sum[i] !== undefined ? historyData.daily.precipitation_sum[i] + 'mm' : '-') : '-';
        let sunSec = historyData.daily.sunshine_duration ? historyData.daily.sunshine_duration[i] : null;
        let sunHours = (sunSec !== null && sunSec !== undefined) ? (sunSec / 3600).toFixed(1) + 'h' : '-';
        let wind = historyData.daily.wind_speed_10m_max ? (historyData.daily.wind_speed_10m_max[i] !== undefined ? historyData.daily.wind_speed_10m_max[i] + 'm/s' : '-') : '-';
        let dEmoji = getWeatherEmoji(code);
        let dDesc = getWeatherDescription(code);

        let rowStyle = isTodayLastYear ? 'border-bottom: 1px solid #eee; background: #e3f2fd; font-weight: bold;' : 'border-bottom: 1px solid #eee;';

        html += `<tr style="${rowStyle}">
                     <td style="padding: 6px 4px; text-align: left;">${shortDate}</td>
                     <td style="padding: 6px 4px; text-align: center;" title="${dDesc}">${dEmoji}</td>
                     <td style="padding: 6px 4px; text-align: right;"><span style="color: #F44336;">${maxT}</span> / <span style="color: #1976D2;">${minT}</span>℃</td>
                     <td style="padding: 6px 4px; text-align: right; color:#2196F3;">${pcp}</td>
                     <td style="padding: 6px 4px; text-align: right; color:#FF9800;">${sunHours}</td>
                     <td style="padding: 6px 4px; text-align: right; color:#4CAF50;">${wind}</td>
                   </tr>`;
      }
      html += `</table>`;
      html += `<div style="font-size: 11px; color: #999; text-align: right; margin-top: 10px;">Historical Data: Open-Meteo</div>`;
    } else {
      html += `<div style="text-align:center; padding:20px; color:#666;">昨年のデータが取得できませんでした。</div>`;
    }
    html += `</div>`;

    html += `</div>`;

    if (typeof window.finishWeatherFetch === 'function') window.finishWeatherFetch(ctx, html);
    else window.cachedWeatherHtml = html;
    if (window.PassionMapWeatherGear && typeof window.PassionMapWeatherGear.refreshSchedule === 'function') {
      try { window.PassionMapWeatherGear.refreshSchedule(); } catch (eWga) { }
    }

  } catch (e) {
    console.error("天気取得エラー:", e);
  }
}
window.fetchWeatherAndUpdateUI = fetchWeatherAndUpdateUI;

window.openWeatherModal = function () {
  if (typeof window.presentWeatherModal === 'function') {
    window.presentWeatherModal();
    return;
  }
  let contentDiv = document.getElementById('weatherContent');
  if (window.cachedWeatherHtml) {
    contentDiv.innerHTML = window.cachedWeatherHtml;
  } else {
    contentDiv.innerHTML = '<div style="text-align:center; padding:20px; color:#333;">天気情報を取得できませんでした。</div>';
  }
  document.getElementById('weatherModal').style.display = 'flex';
};

async function fetchTyphoonInfo() {
  try {
    let url = "https://www.jma.go.jp/bosai/typhoon/data/targetTc.json";
    let res = await fetch(url);
    let btnTyphoon = document.getElementById('btnTyphoon');

    if (!res.ok) {
      if (btnTyphoon) btnTyphoon.style.display = 'none';
      return;
    }

    let data = await res.json();
    if (data && data.length > 0) {
      if (btnTyphoon) btnTyphoon.style.display = 'flex';

      let html = `<div style="padding: 10px; text-align: center;">`;
      html += `<h4 style="color:#d32f2f; margin-top:0; margin-bottom:15px; font-size:18px;">⚠️ 現在台風が発生しています</h4>`;
      html += `<p style="font-size:14px; color:#333; line-height:1.6; text-align:left;">現在、気象庁より台風情報が発表されています。最新の進路予想や警報については、気象庁の公式ページをご確認ください。</p>`;

      try {
        let typhoons = data.map(t => {
          let num = t.typhoonNumber ? parseInt(t.typhoonNumber.substring(2)) : 0;
          return num ? `台風${num}号` : null;
        }).filter(Boolean);

        if (typhoons.length > 0) {
          html += `<div style="background:#ffebee; padding:10px; border-radius:5px; margin:15px 0; font-weight:bold; color:#d32f2f;">`;
          html += `発表中: ${typhoons.join('、 ')}`;
          html += `</div>`;
        }
      } catch (e) { }

      html += `<a href="https://www.jma.go.jp/bosai/map.html#contents=typhoon" target="_blank" style="display:inline-block; margin-top:15px; padding:12px 20px; background:#d32f2f; color:white; font-weight:bold; border-radius:8px; text-decoration:none; box-shadow:0 2px 5px rgba(0,0,0,0.2);">👉 気象庁の台風情報を見る</a>`;
      html += `</div>`;

      window.cachedTyphoonHtml = html;
    } else {
      if (btnTyphoon) btnTyphoon.style.display = 'none';
    }
  } catch (e) {
    console.error("台風情報取得エラー:", e);
    let btn = document.getElementById('btnTyphoon');
    if (btn) btn.style.display = 'none';
  }
}

window.openTyphoonModal = function () {
  let contentDiv = document.getElementById('typhoonContent');
  if (window.cachedTyphoonHtml) {
    contentDiv.innerHTML = window.cachedTyphoonHtml;
  }
  document.getElementById('typhoonModal').style.display = 'flex';
};

window.customAlert = (msg, options) => {
  const messageEl = document.getElementById('customAlertMessage');
  const modalEl = document.getElementById('customAlertModal');
  const okBtn = document.getElementById('customAlertOk');
  const shareBtn = document.getElementById('customAlertShareBtn');
  const statusEl = document.getElementById('customAlertShareStatus');
  const onClose = (options && typeof options.onClose === 'function') ? options.onClose : null;
  if (!messageEl || !modalEl) {
    alert(msg);
    if (onClose) onClose();
    return;
  }
  const resetShareUi = () => {
    if (shareBtn) {
      shareBtn.style.display = 'none';
      shareBtn.onclick = null;
    }
    if (statusEl) {
      statusEl.style.display = 'none';
      statusEl.textContent = '';
    }
  };
  resetShareUi();

  const shareText = (options && options.shareText) ? String(options.shareText) : '';
  const shareTitle = (options && options.shareTitle) ? String(options.shareTitle) : '';
  if (shareBtn && shareText) {
    const copyFallbackExec = (txt) => {
      try {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, txt.length);
        const copied = document.execCommand('copy');
        document.body.removeChild(ta);
        return !!copied;
      } catch (e) {
        return false;
      }
    };
    const showDesktopCopied = (ok) => {
      if (ok && statusEl) {
        statusEl.textContent = '✓ コピーしました（貼り付けて送信できます）';
        statusEl.style.display = 'block';
      } else if (!ok) {
        prompt('以下をコピーしてください', shareText);
      }
    };
    const runShareFallback = () => {
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
      if (isMobile) {
        const lineUrl = 'https://line.me/R/share?text=' + encodeURIComponent(shareText);
        let opened = null;
        try {
          opened = window.open(lineUrl, '_blank', 'noopener');
        } catch (e) { }
        if (!opened) {
          window.location.href = lineUrl;
        }
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareText).then(() => {
          showDesktopCopied(true);
        }).catch(() => {
          showDesktopCopied(copyFallbackExec(shareText));
        });
      } else {
        showDesktopCopied(copyFallbackExec(shareText));
      }
    };

    shareBtn.style.display = 'inline-flex';
    shareBtn.onclick = () => {
      if (typeof navigator.share === 'function') {
        // 共有シートに url を別途渡すと台数文面が消える端末があるため text に全文を入れて渡す
        const payload = shareTitle ? { title: shareTitle, text: shareText } : { text: shareText };
        navigator.share(payload).catch((err) => {
          if (err && err.name === 'AbortError') return;
          runShareFallback();
        });
      } else {
        runShareFallback();
      }
    };
  }

  messageEl.innerText = msg;
  modalEl.style.display = 'flex';
  if (okBtn) {
    okBtn.onclick = () => {
      modalEl.style.display = 'none';
      resetShareUi();
      if (onClose) onClose();
    };
  }
};

window.openWeatherModal = function () {
  if (typeof window.presentWeatherModal === 'function') {
    window.presentWeatherModal();
    return;
  }
  let contentDiv = document.getElementById('weatherContent');
  if (window.cachedWeatherHtml) {
    contentDiv.innerHTML = window.cachedWeatherHtml;
  } else {
    contentDiv.innerHTML = '<div style="text-align:center; padding:20px; color:#333;">天気情報を取得できませんでした。</div>';
  }
  document.getElementById('weatherModal').style.display = 'flex';
};

async function fetchTyphoonInfo() {
  try {
    let url = "https://www.jma.go.jp/bosai/typhoon/data/targetTc.json";
    let res = await fetch(url);
    let btnTyphoon = document.getElementById('btnTyphoon');

    if (!res.ok) {
      if (btnTyphoon) btnTyphoon.style.display = 'none';
      return;
    }

    let data = await res.json();
    if (data && data.length > 0) {
      if (btnTyphoon) btnTyphoon.style.display = 'flex';

      let html = `<div style="padding: 10px; text-align: center;">`;
      html += `<h4 style="color:#d32f2f; margin-top:0; margin-bottom:15px; font-size:18px;">⚠️ 現在台風が発生しています</h4>`;
      html += `<p style="font-size:14px; color:#333; line-height:1.6; text-align:left;">現在、気象庁より台風情報が発表されています。最新の進路予想や警報については、気象庁の公式ページをご確認ください。</p>`;

      try {
        let typhoons = data.map(t => {
          let num = t.typhoonNumber ? parseInt(t.typhoonNumber.substring(2)) : 0;
          return num ? `台風${num}号` : null;
        }).filter(Boolean);

        if (typhoons.length > 0) {
          html += `<div style="background:#ffebee; padding:10px; border-radius:5px; margin:15px 0; font-weight:bold; color:#d32f2f;">`;
          html += `発表中: ${typhoons.join('、 ')}`;
          html += `</div>`;
        }
      } catch (e) { }

      html += `<a href="https://www.jma.go.jp/bosai/map.html#contents=typhoon" target="_blank" style="display:inline-block; margin-top:15px; padding:12px 20px; background:#d32f2f; color:white; font-weight:bold; border-radius:8px; text-decoration:none; box-shadow:0 2px 5px rgba(0,0,0,0.2);">👉 気象庁の台風情報を見る</a>`;
      html += `</div>`;

      window.cachedTyphoonHtml = html;
    } else {
      if (btnTyphoon) btnTyphoon.style.display = 'none';
    }
  } catch (e) {
    console.error("台風情報取得エラー:", e);
    let btn = document.getElementById('btnTyphoon');
    if (btn) btn.style.display = 'none';
  }
}

window.openTyphoonModal = function () {
  let contentDiv = document.getElementById('typhoonContent');
  if (window.cachedTyphoonHtml) {
    contentDiv.innerHTML = window.cachedTyphoonHtml;
  }
  document.getElementById('typhoonModal').style.display = 'flex';
};

window.customAlert = (msg, options) => {
  const messageEl = document.getElementById('customAlertMessage');
  const modalEl = document.getElementById('customAlertModal');
  const okBtn = document.getElementById('customAlertOk');
  const shareBtn = document.getElementById('customAlertShareBtn');
  const statusEl = document.getElementById('customAlertShareStatus');
  const onClose = (options && typeof options.onClose === 'function') ? options.onClose : null;
  if (!messageEl || !modalEl) {
    alert(msg);
    if (onClose) onClose();
    return;
  }
  const resetShareUi = () => {
    if (shareBtn) {
      shareBtn.style.display = 'none';
      shareBtn.onclick = null;
    }
    if (statusEl) {
      statusEl.style.display = 'none';
      statusEl.textContent = '';
    }
  };
  resetShareUi();

  const shareText = (options && options.shareText) ? String(options.shareText) : '';
  const shareTitle = (options && options.shareTitle) ? String(options.shareTitle) : '';
  if (shareBtn && shareText) {
    const copyFallbackExec = (txt) => {
      try {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, txt.length);
        const copied = document.execCommand('copy');
        document.body.removeChild(ta);
        return !!copied;
      } catch (e) {
        return false;
      }
    };
    const showDesktopCopied = (ok) => {
      if (ok && statusEl) {
        statusEl.textContent = '✓ コピーしました（貼り付けて送信できます）';
        statusEl.style.display = 'block';
      } else if (!ok) {
        prompt('以下をコピーしてください', shareText);
      }
    };
    const runShareFallback = () => {
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
      if (isMobile) {
        const lineUrl = 'https://line.me/R/share?text=' + encodeURIComponent(shareText);
        let opened = null;
        try {
          opened = window.open(lineUrl, '_blank', 'noopener');
        } catch (e) { }
        if (!opened) {
          window.location.href = lineUrl;
        }
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareText).then(() => {
          showDesktopCopied(true);
        }).catch(() => {
          showDesktopCopied(copyFallbackExec(shareText));
        });
      } else {
        showDesktopCopied(copyFallbackExec(shareText));
      }
    };

    shareBtn.style.display = 'inline-flex';
    shareBtn.onclick = () => {
      if (typeof navigator.share === 'function') {
        // 共有シートに url を別途渡すと台数文面が消える端末があるため text に全文を入れて渡す
        const payload = shareTitle ? { title: shareTitle, text: shareText } : { text: shareText };
        navigator.share(payload).catch((err) => {
          if (err && err.name === 'AbortError') return;
          runShareFallback();
        });
      } else {
        runShareFallback();
      }
    };
  }

  messageEl.innerText = msg;
  modalEl.style.display = 'flex';
  if (okBtn) {
    okBtn.onclick = () => {
      modalEl.style.display = 'none';
      resetShareUi();
      if (onClose) onClose();
    };
  }
};

let trackingOverlay = null;
let animationFrameId = null;
let tripTime = 0;
window._trackingAllUsersCache = window._trackingAllUsersCache || [];

function normalizeTrackingUserName(name) {
  return String(name == null ? '' : name).trim();
}

function escapeTrackingUserHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fillTrackingUserSelects(users) {
  const list = [...new Set((users || [])
    .map(normalizeTrackingUserName)
    .filter(u => u && u !== 'システム' && u !== 'ALL'))]
    .sort((a, b) => a.localeCompare(b, 'ja'));
  if (list.length) {
    window._trackingAllUsersCache = list.slice();
  }
  const uSelectMobile = document.getElementById('trackingUserSelectMobile');
  const uSelect = document.getElementById('trackingUserSelect');
  [uSelectMobile, uSelect].forEach(sel => {
    if (!sel) return;
    const curVal = sel.value || 'ALL';
    sel.innerHTML = '<option value="ALL">👥 全員の軌跡を表示</option>' +
      list.map(u => `<option value="${escapeTrackingUserHtml(u)}">👤 ${escapeTrackingUserHtml(u)}</option>`).join('');
    if (Array.from(sel.options).some(o => o.value === curVal)) sel.value = curVal;
    else sel.value = 'ALL';
  });
}
window.fillTrackingUserSelects = fillTrackingUserSelects;

async function ensureTrackingUserOptions() {
  if (window._trackingAllUsersCache && window._trackingAllUsersCache.length) {
    fillTrackingUserSelects(window._trackingAllUsersCache);
    return window._trackingAllUsersCache;
  }
  try {
    const res = await callGAS('getTrackingData', { usersOnly: true });
    const allUsers = (res && res.allUsers) ? res.allUsers : [];
    fillTrackingUserSelects(allUsers);
    return window._trackingAllUsersCache || [];
  } catch (e) {
    console.warn('対象ユーザー一覧の取得に失敗', e);
    return [];
  }
}
window.ensureTrackingUserOptions = ensureTrackingUserOptions;

window.openMobileTrackingMenu = async function openMobileTrackingMenu() {
  const menu = document.getElementById('mobileTrackingMenu');
  if (menu) menu.style.display = 'flex';
  // 日付の初期値（未設定なら今日）
  const dateMobile = document.getElementById('trackingDateMobile');
  const dateHidden = document.getElementById('trackingDate');
  if (dateMobile && !dateMobile.value) {
    const today = new Date();
    const ymd = today.getFullYear() + '-' +
      String(today.getMonth() + 1).padStart(2, '0') + '-' +
      String(today.getDate()).padStart(2, '0');
    dateMobile.value = ymd;
    if (dateHidden) dateHidden.value = ymd;
  }
  // 名簿のユーザー名を対象選択に反映（表示前に選べるようにする）
  await ensureTrackingUserOptions();
};

window.loadTrackingData = async function loadTrackingData() {
  // 既存のアニメーションをキャンセル
  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }

  try {
    const targetDate = document.getElementById('trackingDate') ? document.getElementById('trackingDate').value : null;
    const res = await callGAS('getTrackingData', { targetDate: targetDate });

    const data = (res && res.trackingData) ? res.trackingData : (Array.isArray(res) ? res : []);
    const allUsers = (res && res.allUsers) ? res.allUsers : [];
    const dataUsers = [...new Set((data || []).map(d => normalizeTrackingUserName(d && d.userName)).filter(Boolean))];
    // 名簿＋当日軌跡のユーザーを対象選択に反映
    fillTrackingUserSelects([...(window._trackingAllUsersCache || []), ...allUsers, ...dataUsers]);

    if (!data || data.length === 0) {
      customAlert(targetDate ? `${targetDate}の移動履歴のデータがありません。` : "移動履歴のデータがありません。");
      return;
    }

    // リストの計算とモーダルの表示
    const clockedInUsers = new Set();
    data.forEach(d => {
      if (d.type === '出勤' || d.type === 'アプリ起動') {
        const uname = normalizeTrackingUserName(d.userName);
        if (uname) clockedInUsers.add(uname);
      }
    });

    const uniqueAllUsers = [...new Set([...(window._trackingAllUsersCache || []), ...allUsers].map(normalizeTrackingUserName).filter(Boolean))];
    const notClockedInUsers = uniqueAllUsers.filter(u => !clockedInUsers.has(u) && u !== 'システム');

    const clockedInListEl = document.getElementById('clockedInList');
    const notClockedInListEl = document.getElementById('notClockedInList');

    if (clockedInListEl && notClockedInListEl) {
      clockedInListEl.innerHTML = Array.from(clockedInUsers).map(u => `<li style="padding: 5px 0;">👨‍🌾 ${escapeTrackingUserHtml(u)}</li>`).join('');
      notClockedInListEl.innerHTML = notClockedInUsers.length > 0 ? notClockedInUsers.map(u => `<li style="padding: 5px 0;">💤 ${escapeTrackingUserHtml(u)}</li>`).join('') : '<li style="padding: 5px 0;">全員が出勤しています🎉</li>';
      const titleEl = document.getElementById('trackingListModalTitle');
      if (titleEl) titleEl.innerText = `📅 ${targetDate ? targetDate : '直近24時間'} の出勤・未出勤リスト`;
      document.getElementById('trackingListModal').style.display = 'flex';
    }

    const uSelectMobile = document.getElementById('trackingUserSelectMobile');
    const uSelect = document.getElementById('trackingUserSelect');
    const selectedUser = (uSelectMobile && uSelectMobile.value) ? uSelectMobile.value : ((uSelect && uSelect.value) ? uSelect.value : 'ALL');

    function isValidJapanCoordinate(lat, lng) {
      if (lat == null || lng == null) return false;
      const numLat = parseFloat(lat);
      const numLng = parseFloat(lng);
      if (isNaN(numLat) || isNaN(numLng)) return false;
      if (numLat === 0 && numLng === 0) return false;
      if (numLat < 20.0 || numLat > 46.0) return false;
      if (numLng < 122.0 || numLng > 154.0) return false;
      return true;
    }

    // 出勤マーカーの表示ロジック
    if (window.clockInMarkers) {
      window.clockInMarkers.forEach(m => m.setMap(null));
    }
    window.clockInMarkers = [];

    data.filter(d => (d.type === '出勤' || d.type === 'アプリ起動') && isValidJapanCoordinate(d.lat, d.lng)).forEach(d => {
      if (selectedUser !== 'ALL' && d.userName !== selectedUser) return;
      const pos = new google.maps.LatLng(parseFloat(d.lat), parseFloat(d.lng));
      const m = new google.maps.Marker({
        position: pos,
        map: map,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 10,
          fillColor: '#FF9800',
          fillOpacity: 1,
          strokeColor: 'white',
          strokeWeight: 2
        },
        zIndex: 10000
      });

      let timeStr = '';
      try {
        const dObj = new Date(d.time);
        timeStr = dObj.getHours().toString().padStart(2, '0') + ':' + dObj.getMinutes().toString().padStart(2, '0');
      } catch (e) { timeStr = d.time; }

      const info = new google.maps.InfoWindow({
        content: `<div style="padding:5px; font-weight:bold; color:#FF9800;">👨‍🌾 ${d.userName} - ${d.type}: ${timeStr}</div>`
      });
      info.open(map, m);
      m.addListener('click', () => info.open(map, m));
      window.clockInMarkers.push(m);
    });

    // 既存の時刻ピンをクリア
    if (Array.isArray(window.trackingTimePinMarkers)) {
      window.trackingTimePinMarkers.forEach(m => { try { m.setMap(null); } catch (e) {} });
    }
    window.trackingTimePinMarkers = [];
    if (window.trackingTimePinInfoWindow) {
      try { window.trackingTimePinInfoWindow.close(); } catch (e) {}
    }

    const mode = document.getElementById('trackingMode').value || 'path';

    // ユーザーごとにデータをグループ化し、タイムスタンプを計算
    const pathsByUser = {};
    const pointsByUser = {};
    let minTime = Infinity;
    let maxTime = -Infinity;

    // ネットワーク遅延等によるデータの順序逆転（ジグザグ描画）を防ぐため、時間順にソートする
    data.sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());

    data.forEach(d => {
      if (selectedUser !== 'ALL' && d.userName !== selectedUser) return;
      if (!isValidJapanCoordinate(d.lat, d.lng)) return; // 🌟 日本国外・海上の衛星ノイズ誤測位座標を除外
      if (!pathsByUser[d.userName]) pathsByUser[d.userName] = { path: [], timestamps: [] };
      if (!pointsByUser[d.userName]) pointsByUser[d.userName] = [];
      const ms = new Date(d.time).getTime();
      if (!Number.isFinite(ms)) return;
      // 時刻をミリ秒から秒に変換
      const t = ms / 1000;
      if (t < minTime) minTime = t;
      if (t > maxTime) maxTime = t;
      const numLat = parseFloat(d.lat);
      const numLng = parseFloat(d.lng);
      pathsByUser[d.userName].path.push([numLng, numLat]);
      pathsByUser[d.userName].timestamps.push(t);
      pointsByUser[d.userName].push({
        lat: numLat,
        lng: numLng,
        ms: ms,
        mode: d.mode || '',
        accuracy: d.accuracy != null ? Number(d.accuracy) : null,
        userName: d.userName || ''
      });
    });

    // 各ユーザーのタイムスタンプを0始まりに正規化
    Object.keys(pathsByUser).forEach(userName => {
      pathsByUser[userName].timestamps = pathsByUser[userName].timestamps.map(t => t - minTime);
    });

    const loopLength = maxTime - minTime || 1; // 0割回避

    // 高コントラスト ＆ 鮮明な高視認性ビビッドカラーパレット
    const VIVID_COLORS = [
      [255, 61, 0],   // 鮮やかネオンオレンジ
      [0, 230, 118],  // ネオングリーン
      [41, 121, 255], // ディープブルー
      [255, 0, 127],  // ビビッドピンク
      [255, 234, 0],  // ネオンイエロー
      [0, 229, 255],  // シアン
      [170, 0, 255],  // パープル
      [255, 145, 0]   // アンバー
    ];

    const getColor = (str, index) => {
      return VIVID_COLORS[index % VIVID_COLORS.length];
    };

    const userNames = Object.keys(pathsByUser);
    if (userNames.length === 0) {
      customAlert(selectedUser !== 'ALL' ? `👤 ${selectedUser} さんの該当期間の移動軌跡はありません。` : "移動履歴のデータがありません。");
      return;
    }

    const rgbToHex_ = (rgb) => '#' + rgb.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
    const renderTimePinsForAllUsers_ = () => {
      if (mode === 'path_only') return 0;
      if (!window.trackingTimePinInfoWindow && typeof google !== 'undefined' && google.maps) {
        window.trackingTimePinInfoWindow = new google.maps.InfoWindow();
      }
      const iw = window.trackingTimePinInfoWindow;
      let totalPins = 0;
      userNames.forEach((userName, uIdx) => {
        const rgb = getColor(userName, uIdx);
        const hexColor = rgbToHex_(rgb);
        const darkText = (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114) > 165;
        const pts = pointsByUser[userName] || [];
        const pins = (typeof window.buildTrackingTimePins_ === 'function')
          ? window.buildTrackingTimePins_(pts, { pinIntervalMs: 5 * 60 * 1000, stayDistanceM: 35, stayMinMs: 3 * 60 * 1000 })
          : pts.map((p, idx) => {
              const dt = new Date(p.ms);
              const hm = String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0');
              return { lat: p.lat, lng: p.lng, isStay: false, stayMinutes: 0, startHm: hm, endHm: hm, shortLabel: hm, accuracy: p.accuracy, userName, isFirst: idx === 0, isLast: idx === pts.length - 1 };
            });

        pins.forEach((pin) => {
          totalPins++;
          const isStay = !!pin.isStay;
          const marker = new google.maps.Marker({
            position: { lat: pin.lat, lng: pin.lng },
            map: map,
            zIndex: isStay ? 9500 : (pin.isFirst || pin.isLast ? 9400 : 9000),
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: isStay ? 14 : (pin.isFirst || pin.isLast ? 11 : 9),
              fillColor: hexColor,
              fillOpacity: 0.96,
              strokeColor: isStay ? '#212121' : '#FFFFFF',
              strokeWeight: isStay ? 2.5 : 2
            },
            label: {
              text: pin.shortLabel || '',
              color: darkText ? '#111111' : '#FFFFFF',
              fontSize: isStay ? '10px' : '9px',
              fontWeight: 'bold'
            }
          });
          const statusLine = isStay
            ? `📍 滞在（約${pin.stayMinutes}分）`
            : (pin.isFirst ? '🟢 記録開始' : (pin.isLast ? '🔴 最終記録' : '🚶 移動中'));
          const timeLine = isStay && pin.endHm && pin.endHm !== pin.startHm
            ? `${pin.startHm}〜${pin.endHm}`
            : pin.startHm;
          const accLine = pin.accuracy != null ? `<div style="font-size:11px; color:#555;">🎯 精度 ±${pin.accuracy}m</div>` : '';
          marker.addListener('click', () => {
            if (!iw) return;
            iw.setContent(
              `<div style="padding:4px 6px; font-size:12px; line-height:1.5; min-width:140px;">` +
              `<div style="font-weight:bold; color:#1b5e20;">👤 ${escapeTrackingUserHtml(userName)}</div>` +
              `<div>${statusLine}</div>` +
              `<div>🕒 ${escapeTrackingUserHtml(timeLine)}</div>` +
              accLine +
              `</div>`
            );
            iw.open(map, marker);
          });
          window.trackingTimePinMarkers.push(marker);
        });
      });
      return totalPins;
    };

    const pathData = userNames
      .filter(userName => pathsByUser[userName].path.length > 1) // deck.gl needs at least 2 points
      .map((userName, uIdx) => {
        return {
          name: userName,
          path: pathsByUser[userName].path,
          timestamps: pathsByUser[userName].timestamps,
          color: getColor(userName, uIdx)
        };
      });

    let layer;

    if (mode === 'path' || mode === 'path_only') {
      if (pathData.length > 0) {
        layer = new deck.PathLayer({
          id: 'tracking-path',
          data: pathData,
          pickable: true,
          widthScale: 3,
          widthMinPixels: 8, // ★ 従来の4pxから8pxへ太線化して視認性を劇的向上
          getPath: d => d.path,
          getColor: d => d.color,
          getWidth: d => 8
        });

        if (!trackingOverlay) {
          trackingOverlay = new deck.GoogleMapsOverlay({ layers: [layer] });
          trackingOverlay.setMap(map);
        } else {
          trackingOverlay.setProps({ layers: [layer] });
        }
      } else if (trackingOverlay) {
        trackingOverlay.setProps({ layers: [] });
      }
      const pinCount = renderTimePinsForAllUsers_();
      if (mode === 'path') {
        customAlert(`移動履歴（太線＋時刻ピン ${pinCount}件）を表示しました！`);
      } else {
        customAlert("移動履歴（太線ハイライト）を表示しました！");
      }
    } else if (mode === 'trip') {
      const pinCount = renderTimePinsForAllUsers_();
      tripTime = 0;
      // 全体の時間を約10秒で1周するように設定
      const animationSpeed = loopLength / 600;

      const renderTrips = () => {
        layer = new deck.TripsLayer({
          id: 'tracking-trip',
          data: pathData,
          getPath: d => d.path,
          getTimestamps: d => d.timestamps,
          getColor: d => d.color,
          opacity: 0.8,
          widthMinPixels: 7, // ★ 視認性UP
          rounded: true,
          trailLength: Math.max(loopLength / 5, 10), // トレイルの長さ
          currentTime: tripTime
        });

        if (!trackingOverlay) {
          trackingOverlay = new deck.GoogleMapsOverlay({ layers: [layer] });
          trackingOverlay.setMap(map);
        } else {
          trackingOverlay.setProps({ layers: [layer] });
        }

        tripTime = (tripTime + animationSpeed) % loopLength;
        animationFrameId = requestAnimationFrame(renderTrips);
      };
      if (pathData.length > 0) renderTrips();
      customAlert(`移動履歴（アニメーション＋時刻ピン ${pinCount}件）を開始しました！`);
    }
  } catch (e) {
    console.error("トラッキングデータ取得失敗", e);
    customAlert("データの取得に失敗しました。");
  }
}

function updateScheduleUserLocationMarker_(pos) {
  if (!pos) return;
  const lat = Number(pos.lat);
  const lng = Number(pos.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  latestUserPos = { lat, lng };
  latestUserPosAt = Date.now();
  window.latestUserPos = latestUserPos;
  if (map && typeof google === 'object' && google.maps) {
    if (!userLocationMarker) {
      userLocationMarker = new google.maps.Marker({
        position: latestUserPos,
        map: map,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 8,
          fillColor: '#4285F4',
          fillOpacity: 1,
          strokeColor: 'white',
          strokeWeight: 2
        },
        zIndex: 999,
        clickable: false
      });
      window.userLocationMarker = userLocationMarker;
    } else {
      userLocationMarker.setPosition(latestUserPos);
      if (!userLocationMarker.getMap()) userLocationMarker.setMap(map);
    }
  }
}

function startScheduleLocationWatch_() {
  if (userLocationWatchId != null || !navigator.geolocation) return;
  userLocationWatchId = navigator.geolocation.watchPosition(
    (p) => {
      updateScheduleUserLocationMarker_({ lat: p.coords.latitude, lng: p.coords.longitude });
      if (map && typeof window.notifyInitialMapGpsPosition_ === 'function') {
        window.notifyInitialMapGpsPosition_(map, latestUserPos);
      }
    },
    () => {},
    { enableHighAccuracy: true, maximumAge: 30000, timeout: 27000 }
  );
}

function maybeAutoStartScheduleLocationWatch_() {
  if (navigator.permissions && typeof navigator.permissions.query === 'function') {
    navigator.permissions.query({ name: 'geolocation' }).then((status) => {
      if (status && status.state === 'granted') startScheduleLocationWatch_();
    }).catch(() => {});
  }
}

window.moveToCurrentLocation_ = function () {
  if (map && typeof window.cancelInitialMapGpsCenter_ === 'function') {
    window.cancelInitialMapGpsCenter_(map);
  }
  const btn = document.getElementById('btnCurrentLocation');
  const notify = (msg) => {
    if (typeof customAlert === 'function') customAlert(msg);
    else alert(msg);
  };
  const setLocating = (active) => {
    if (!btn) return;
    btn.disabled = !!active;
    btn.classList.toggle('is-locating', !!active);
    if (typeof window.pmIconHtml === 'function') {
      btn.innerHTML = window.pmIconHtml(active ? 'hourglass' : 'location', 'fab');
    } else {
      btn.textContent = active ? '⏳' : '📍';
    }
    btn.title = active ? '現在地を取得中...' : '現在地';
  };
  const focusMap = (pos) => {
    updateScheduleUserLocationMarker_(pos);
    if (map && latestUserPos) {
      map.setCenter(latestUserPos);
      map.setZoom(18);
    }
  };

  if (latestUserPos) {
    focusMap(latestUserPos);
    startScheduleLocationWatch_();
    if ((Date.now() - latestUserPosAt) > 30000 && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          updateScheduleUserLocationMarker_({ lat: p.coords.latitude, lng: p.coords.longitude });
          if (map && latestUserPos) map.panTo(latestUserPos);
        },
        () => {},
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
      );
    }
    return;
  }

  if (!navigator.geolocation) {
    notify('この端末は現在地取得に対応していません。');
    return;
  }

  setLocating(true);
  navigator.geolocation.getCurrentPosition(
    (p) => {
      focusMap({ lat: p.coords.latitude, lng: p.coords.longitude });
      startScheduleLocationWatch_();
      setLocating(false);
    },
    (err) => {
      setLocating(false);
      if (err && err.code === 1) {
        notify('位置情報の利用が許可されていません。ブラウザの設定で位置情報を許可してください。');
      } else {
        notify('現在地を取得できませんでした。');
      }
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 }
  );
};

function initMap() {
  if (map) {
    loadData({ silentRetry: !!hasScheduleCache_() });
    return;
  }
  if (!checkLoginStatus()) {
    if (typeof window.markScheduleInitialLoadStep === 'function') {
      window.markScheduleInitialLoadStep('ログイン確認');
      window.markScheduleInitialLoadStep('データ取得省略');
      window.markScheduleInitialLoadStep('画面準備完了');
    }
    return;
  }
  // Google Maps 未読込なら少し待って再試行
  const mapsReady = typeof google === 'object'
    && google.maps
    && typeof google.maps.Map === 'function';
  if (!mapsReady) {
    window._scheduleMapInitAttempts = (window._scheduleMapInitAttempts || 0) + 1;
    if (window._scheduleMapInitAttempts <= 100) {
      setTimeout(initMap, 100);
    }
    return;
  }
  let centerPos = { lat: 33.91, lng: 134.66 };
  let zoomLevel = 15;
  if (typeof window.readSharedMapView_ === 'function') {
    const shared = window.readSharedMapView_({ lat: 33.91, lng: 134.66, zoom: 15 });
    centerPos = { lat: shared.lat, lng: shared.lng };
    zoomLevel = shared.zoom || 15;
  } else {
    let savedLat = localStorage.getItem('lastLat');
    let savedLng = localStorage.getItem('lastLng');
    let savedZoom = localStorage.getItem('lastZoom');
    centerPos = (savedLat && savedLng) ? { lat: parseFloat(savedLat), lng: parseFloat(savedLng) } : centerPos;
    zoomLevel = savedZoom ? parseInt(savedZoom) : zoomLevel;
  }

  map = new google.maps.Map(document.getElementById('map'), {
    center: centerPos,
    zoom: zoomLevel,
    maxZoom: 45,
    mapTypeId: 'hybrid',
    gestureHandling: 'greedy',
    disableDefaultUI: true,
    zoomControl: false,
    streetViewControl: true,
    cameraControl: true,
    keyboardShortcuts: false,
    // 店舗表示は map-filter.js 側で制御（ここでの固定非表示はしない）
    renderingType: (google.maps.RenderingType && google.maps.RenderingType.RASTER) || 'RASTER'
  });
  window.map = map;

  if (typeof window.setupStretchedZoom === 'function') {
    window.setupStretchedZoom(map, { maxZoom: 45 });
  }

  infoWindow = new google.maps.InfoWindow();
  window.infoWindow = infoWindow;
  google.maps.event.addListener(map, 'click', () => {
    infoWindow.close();
    if (window.SignGroup && window.SignGroup.getExpandedParentId()) {
      window.SignGroup.collapse(map, loadedPolygons, () => {
        google.maps.event.trigger(map, 'zoom_changed');
      });
    }
  });

  function updateMarkersVisibility() {
    if (!map) return;
    const z = map.getZoom();
    if (typeof window.syncLocationPinGlowScale_ === 'function') window.syncLocationPinGlowScale_(map);
    const hasSignGroup = !!(window.SignGroup && typeof window.SignGroup.isChildSign === 'function');
    const expandedPid = hasSignGroup ? window.SignGroup.getExpandedParentId() : null;
    for (let id in loadedPolygons) {
      const p = loadedPolygons[id];
      if (p.isMarker && p.marker) {
        if (typeof window.isLocationPinSign_ === 'function' && window.isLocationPinSign_(p.signFunction)) {
          if (typeof window.refreshLocationPinMarker_ === 'function') window.refreshLocationPinMarker_(p.marker, p.name, z);
          else p.marker.setVisible(true);
        } else {
          const isChild = hasSignGroup && window.SignGroup.isChildSign(p);
          const isParent = hasSignGroup && window.SignGroup.isParentSign(p);
          const isExpChild = hasSignGroup && window.SignGroup.isChildOfExpanded(p);

          if (isChild) {
            const showChild = (isExpChild && z >= 15) || (z >= 20);
            p.marker.setVisible(showChild);
            if (showChild) {
              p.marker.setZIndex(850);
              p.marker.setIcon(window.SignGroup.buildSignMarkerIcon(p, { isExpandedChild: true }));
              p.marker.setLabel(window.SignGroup.buildSignLabelConfig(p, { isExpandedChild: true }));
            }
          } else if (isParent) {
            p.marker.setVisible(z >= 15);
            p.marker.setZIndex(900);
            const isExp = String(id) === String(expandedPid);
            p.marker.setIcon(window.SignGroup.buildSignMarkerIcon(p, { isParent: true, isExpandedParent: isExp }));
            if (z < 17 && !isExp) {
              p.marker.setLabel(null);
            } else {
              p.marker.setLabel(window.SignGroup.buildSignLabelConfig(p, { isParent: true, isExpandedParent: isExp }));
            }
          } else {
            p.marker.setVisible(z >= 15);
            if (z < 17) p.marker.setLabel(null);
            else if (p.labelConfig) p.marker.setLabel(p.labelConfig);
          }
        }
      } else if (p.marker) {
        // 土壌水分表示中は % ラベルを常時見せる
        p.marker.setVisible(window._soilMoistureOverlayOn ? true : (z >= 14));
      }
    }
    if (window._soilMoistureOverlayOn && typeof window.applySoilMoistureColors === 'function') {
      window.applySoilMoistureColors();
    }
    if (typeof window.applyMapLayerFilter_ === 'function') window.applyMapLayerFilter_();
  }
  window.updateMarkersVisibility = updateMarkersVisibility;

  map.addListener('zoom_changed', updateMarkersVisibility);

  map.addListener('idle', () => {
    if (typeof window.saveSharedMapView_ === 'function') {
      window.saveSharedMapView_(map);
    } else {
      localStorage.setItem('lastLat', map.getCenter().lat());
      localStorage.setItem('lastLng', map.getCenter().lng());
      localStorage.setItem('lastZoom', map.getZoom());
    }
    fetchWeatherAndUpdateUI();
    scheduleMapWeatherHudFetch_();
  });

  fetchTyphoonInfo(); // 起動時に台風情報を取得
  startMapWeatherHudAutoRefresh_();

  window.loadedPolygons = loadedPolygons;
  if (typeof window.initMapLayerFilter_ === 'function') window.initMapLayerFilter_(map);
  if (typeof window.initMapPrintGuide_ === 'function') window.initMapPrintGuide_(map);

  if (latestUserPos) updateScheduleUserLocationMarker_(latestUserPos);
  maybeAutoStartScheduleLocationWatch_();
  if (typeof window.centerMapOnInitialGps_ === 'function') {
    window.centerMapOnInitialGps_(map, {
      initialPos: latestUserPos,
      onPosition: (pos) => {
        updateScheduleUserLocationMarker_(pos);
        startScheduleLocationWatch_();
      }
    });
  }

  loadData();
}

function loadData(options) {
  options = options || {};
  const silentRetry = !!options.silentRetry;
  if (!checkLoginStatus()) return null;

  // 二重取得を避ける
  if (window._scheduleDataInFlight) return window._scheduleDataInFlight;

  // 起動オーバーレイはスクリプト完了で閉じる。データ取得は裏で進め、起動を塞がない
  const bootstrapStillOpen = !!(window.scheduleBootstrapLoading && !window.__scheduleBootstrapFinished);
  const cachedStr = localStorage.getItem('passionMapScheduleData');
  // キャッシュ表示済みならフォアグラウンドの読み込みUIを出さない
  const useSilentUi = silentRetry || !!cachedStr;
  const initialLoad = (bootstrapStillOpen || useSilentUi)
    ? null
    : (window.AppLoading
      ? AppLoading.start({
        label: 'スケジュールデータを読み込み中...',
        detail: 'キャッシュを確認しています',
        current: 0,
        total: 3,
        delay: 0
      })
      : null);
  if (!bootstrapStillOpen && !useSilentUi && !initialLoad && typeof beginMapDataLoad === 'function') {
    beginMapDataLoad('スケジュールデータを読み込み中...');
  }
  const btn = document.querySelector('.btn-primary') || document.querySelector('.btn-reload');
  if (btn && !useSilentUi) {
    btn.disabled = true;
  }

  const applyScheduleData = (data) => {
    if (!data) return;
    globalSchedules = data.activeSchedules || [];
    globalCompletedSchedules = data.completedSchedules || [];
    if (Array.isArray(data.departments) && data.departments.length) {
      workDeptCategories = data.departments.slice();
      window._workDeptCategories = workDeptCategories;
    } else if (Array.isArray(data.workCategories) && data.workCategories.length) {
      // 互換: 古いGASが departments を返さない場合
      workDeptCategories = data.workCategories.slice();
      window._workDeptCategories = workDeptCategories;
    }
    if (Array.isArray(data.fieldAreas)) {
      window.pdlFieldAreas = data.fieldAreas;
    }
    // 再読込時に旧ポリゴンを地図上に残すと畑がダブるため、必ず消してから差し替える
    for (const id in loadedPolygons) {
      const old = loadedPolygons[id];
      try { if (old && old.polygon) old.polygon.setMap(null); } catch (e) { }
      try { if (old && old.marker) old.marker.setMap(null); } catch (e) { }
    }
    loadedPolygons = {};
    (data.polygons || []).forEach(p => {
      p.isMarker = p.coords && p.coords.length === 1;
      loadedPolygons[p.id] = { ...p };
    });
    window.loadedPolygons = loadedPolygons;
    if (Array.isArray(data.vehicles)) {
      window._scheduleVehicles = data.vehicles;
      if (!Array.isArray(window.pdlMobileVehicles) || !window.pdlMobileVehicles.length) {
        window.pdlMobileVehicles = data.vehicles;
      }
    }
    if (window.VehicleDispatch && Array.isArray(data.vehicleReservations)) {
      window.VehicleDispatch.setReservationsCache(data.vehicleReservations);
    }
    if (Array.isArray(data.problemReports)) {
      window.scheduleProblemReports = data.problemReports;
      if (window.PassionMapAlerts && typeof window.PassionMapAlerts.setReports === 'function') {
        window.PassionMapAlerts.setReports(data.problemReports, { force: true });
      }
    }
    if (window.PassionMapWeatherGear && typeof window.PassionMapWeatherGear.refreshSchedule === 'function') {
      try { setTimeout(function () { window.PassionMapWeatherGear.refreshSchedule(); }, 150); } catch (eWga) { }
    }
    updateMapVisuals();
    if (typeof window.renderScheduleVehicleReserveBanner_ === 'function') {
      window.renderScheduleVehicleReserveBanner_();
    }
  };

  if (cachedStr && !silentRetry) {
    try {
      applyScheduleData(JSON.parse(cachedStr));
      // キャッシュ即起動の案内トーストは出さない
    } catch (e) { console.error("Cache parse error", e); }
  }

  // spreadsheetId がまだ無い（楽観起動中）はキャッシュ表示のみ。ログイン後に再取得
  if (!hasValidSpreadsheetId_()) {
    if (initialLoad) initialLoad.done();
    else if (!useSilentUi && typeof hideMapDataLoading === 'function') hideMapDataLoading();
    return null;
  }

  if (bootstrapStillOpen && typeof window.markScheduleInitialLoadStep === 'function') {
    window.markScheduleInitialLoadStep('スケジュールデータ取得中');
  } else if (initialLoad) {
    initialLoad.update({ detail: '最新データを取得しています', current: 1, total: 3 });
  }

  const p = callGAS('getScheduleData', {}, 2, { timeoutMs: 180000 }).then(data => {
    window._scheduleDataBgFailCount = 0;
    if (initialLoad) {
      initialLoad.update({ detail: '地図表示を更新しています', current: 2, total: 3 });
    }
    try {
      localStorage.setItem('passionMapScheduleData', JSON.stringify(data));
    } catch (eCache) {
      console.warn('schedule cache save failed', eCache);
    }
    applyScheduleData(data);
    if (initialLoad) {
      initialLoad.update({ detail: '読み込み完了', current: 3, total: 3 });
      initialLoad.done();
    }
    if (btn) {
      btn.disabled = false;
    }
    if (!initialLoad && typeof hideMapDataLoading === 'function') hideMapDataLoading();
    if (cachedStr && typeof window.showRecordSyncToast === 'function') {
      window.showRecordSyncToast('☁️ スケジュールを最新に更新しました', 'ok');
    } else if (cachedStr && typeof showMapSyncToast === 'function') {
      showMapSyncToast('☁️ スケジュールを最新に更新しました', 'ok');
    }
    if (typeof window.scheduleSowingNurseryPrefetch_ === 'function') {
      window.scheduleSowingNurseryPrefetch_(1200);
    }
    if (window.InventoryUI && typeof window.InventoryUI.reload === 'function') {
      setTimeout(() => {
        if (window.InventoryUI && typeof window.InventoryUI.reload === 'function') {
          window.InventoryUI.reload().catch(() => { });
        }
      }, 1500);
    }
  }).catch(e => {
    console.error('getScheduleData failed', e);
    if (btn) {
      btn.disabled = false;
    }
    const errMsg = String((e && e.message) || '');
    const isTransient = /Failed to fetch|通信に失敗|タイムアウト|一時的な通信|cancelled|Abort/i.test(errMsg)
      || (e && e.name === 'AbortError');

    // キャッシュ表示済みなら静かに再試行（起動アラートで塞がない）
    if (cachedStr && isTransient) {
      window._scheduleDataBgFailCount = (Number(window._scheduleDataBgFailCount || 0) || 0) + 1;
      const failCount = window._scheduleDataBgFailCount;
      if (!window._scheduleDataBgRetryTimer) {
        const delayMs = Math.min(120000, 8000 * Math.pow(1.6, Math.min(failCount, 6)));
        window._scheduleDataBgRetryTimer = setTimeout(() => {
          window._scheduleDataBgRetryTimer = null;
          try { loadData({ silentRetry: true }); } catch (e2) { }
        }, delayMs);
      }
      if (initialLoad) {
        initialLoad.done();
      } else if (!useSilentUi && typeof hideMapDataLoading === 'function') {
        hideMapDataLoading();
      }
      if (failCount >= 3 && window.__scheduleBootstrapFinished) {
        if (typeof window.showRecordSyncToast === 'function') {
          window.showRecordSyncToast('⚠️ 最新取得に失敗（キャッシュ表示・再試行中）', 'error');
        } else if (typeof showMapSyncToast === 'function') {
          showMapSyncToast('⚠️ 最新取得に失敗（キャッシュ表示・再試行中）', 'error');
        }
      }
      return;
    }

    if (initialLoad) {
      initialLoad.fail('スケジュールの読み込みに失敗しました');
    } else if (typeof hideMapDataLoading === 'function') {
      hideMapDataLoading();
    }
    // キャッシュ無しのときだけアラート
    if (!cachedStr && window.__scheduleBootstrapFinished) {
      if (typeof customAlert === 'function') customAlert("スケジュールの読み込みに失敗しました。");
      else alert("スケジュールの読み込みに失敗しました。");
    }
  }).finally(() => {
    if (window._scheduleDataInFlight === p) window._scheduleDataInFlight = null;
  });
  window._scheduleDataInFlight = p;
  return p;
}

// 部署での絞り込みは撤去。地図と一覧は全部署を表示する
window.applyDeptFilter = () => { };

/** 計画由来の作業予定が、この圃場ポリゴンに紐づくか判定 */
function scheduleMatchesField_(t, p) {
  if (!t || !p) return false;
  const polyId = String(p.id || '');
  const polyName = String(p.name || '');
  const ids = Array.isArray(t.fieldIds) ? t.fieldIds : [];
  if (polyId && ids.length) {
    for (let i = 0; i < ids.length; i++) {
      const fid = String(ids[i] || '');
      if (!fid) continue;
      if (fid === polyId) return true;
      if (fid.indexOf(polyId + '#') === 0) return true;
      if (fid.split('#')[0] === polyId) return true;
    }
  }
  const fn = String(t.fieldName || '').trim();
  if (!fn || !polyName) return false;
  if (fn === polyName) return true;
  // 「北圃場(畝1)」形式
  if (fn.indexOf(polyName + '(') === 0) return true;
  // 「A圃場, B圃場」複数紐づけ
  return fn.split(/[,、]/).map(function (s) { return s.trim(); }).some(function (part) {
    return part === polyName || part.indexOf(polyName + '(') === 0;
  });
}

// ★マップ表示色モード（schedule: 状況 / crop: 作物 / status: 稼働状況 / water: 給水）
window._scheduleFieldColorMode = (() => {
  try {
    const m = localStorage.getItem('scheduleFieldColorMode');
    return (m === 'crop' || m === 'status' || m === 'water') ? m : 'schedule';
  } catch (e) {
    return 'schedule';
  }
})();

window.getScheduleFieldColorMode_ = () => {
  const m = window._scheduleFieldColorMode;
  return (m === 'crop' || m === 'status' || m === 'water') ? m : 'schedule';
};

window._schedCropColors = window._schedCropColors || {};
window._schedCropColorIdx = window._schedCropColorIdx || 0;
const SCHED_CROP_PALETTE = ['#4CAF50', '#2196F3', '#FF9800', '#E91E63', '#00BCD4', '#8BC34A', '#795548', '#3F51B5', '#9C27B0', '#F44336'];

window._schedStatusColors = window._schedStatusColors || {};
window._schedStatusColorIdx = window._schedStatusColorIdx || 0;
const SCHED_STATUS_PALETTE = ['#4CAF50', '#2196F3', '#FF9800', '#E91E63', '#00BCD4', '#8BC34A', '#795548', '#3F51B5', '#9C27B0', '#009688'];

function schedGetStatusColor_(statusStr) {
  const s = String(statusStr || '').trim();
  if (!s || s.includes('未使用')) return '#9E9E9E';
  if (window._schedStatusColors[s]) return window._schedStatusColors[s];
  const color = SCHED_STATUS_PALETTE[window._schedStatusColorIdx % SCHED_STATUS_PALETTE.length];
  window._schedStatusColors[s] = color;
  window._schedStatusColorIdx++;
  return color;
}

function hydrateSchedInitDataFromCache_() {
  if (window._schedInitPolygonsById && window._schedPdlCrops) return;
  try {
    const raw = localStorage.getItem('passionMapInitData');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed) return;
    if (parsed.pdl && Array.isArray(parsed.pdl.crops)) {
      window._schedPdlCrops = parsed.pdl.crops;
    }
    if (parsed.pdl && Array.isArray(parsed.pdl.materials) && window.InventoryUI) {
      window.InventoryUI.onInitData(parsed.pdl.materials);
    }
    if (parsed.pdl && Array.isArray(parsed.pdl.machines) && (!Array.isArray(window.pdlMachines) || !window.pdlMachines.length)) {
      window.pdlMachines = parsed.pdl.machines;
    }
    if (parsed.pdl && Array.isArray(parsed.pdl.fieldAreas)) {
      window.pdlFieldAreas = parsed.pdl.fieldAreas;
    }
    if (Array.isArray(parsed.polygons)) {
      const mapById = {};
      parsed.polygons.forEach(item => {
        if (item && item.id != null) mapById[String(item.id)] = item;
      });
      window._schedInitPolygonsById = mapById;
    }
  } catch (e) { }
}

function ensureScheduleInitDataLoaded_(forceFetch) {
  hydrateSchedInitDataFromCache_();
  const hasPolys = !!(window._schedInitPolygonsById && Object.keys(window._schedInitPolygonsById).length > 0);
  if ((!forceFetch && hasPolys) || window._schedInitDataFetching) return;
  if (window._schedInitDataFetchedOnce && !forceFetch) return;
  if (typeof callGAS !== 'function' || typeof hasValidSpreadsheetId_ !== 'function' || !hasValidSpreadsheetId_()) return;

  window._schedInitDataFetching = true;
  callGAS('getInitData', {}, 1).then(data => {
    window._schedInitDataFetching = false;
    window._schedInitDataFetchedOnce = true;
    if (!data || !Array.isArray(data.polygons) || data.polygons.length === 0) return;
    try { localStorage.setItem('passionMapInitData', JSON.stringify(data)); } catch (e) { }
    if (data.pdl && Array.isArray(data.pdl.crops)) {
      window._schedPdlCrops = data.pdl.crops;
    }
    if (data.pdl && Array.isArray(data.pdl.materials) && window.InventoryUI) {
      window.InventoryUI.onInitData(data.pdl.materials);
    }
    if (data.pdl && Array.isArray(data.pdl.machines)) {
      window.pdlMachines = data.pdl.machines;
    }
    if (data.pdl && Array.isArray(data.pdl.fieldAreas)) {
      window.pdlFieldAreas = data.pdl.fieldAreas;
    }
    const mapById = {};
    data.polygons.forEach(item => {
      if (item && item.id != null) mapById[String(item.id)] = item;
    });
    window._schedInitPolygonsById = mapById;
    window._schedCropColors = {};
    window._schedCropColorIdx = 0;
    if (window.getScheduleFieldColorMode_() !== 'schedule' && typeof updateMapVisuals === 'function') {
      updateMapVisuals();
    }
  }).catch(() => {
    window._schedInitDataFetching = false;
  });
}

function schedGetCropColor_(cropName) {
  if (!cropName) return '#8D6E63';
  if (window._schedCropColors[cropName]) return window._schedCropColors[cropName];
  const crops = Array.isArray(window._schedPdlCrops) ? window._schedPdlCrops : [];
  const master = crops.find(c => c && String(c.name || '').trim() === String(cropName).trim());
  if (master && master.color) {
    const hex = String(master.color).trim();
    if (hex) {
      window._schedCropColors[cropName] = hex;
      return hex;
    }
  }
  const color = SCHED_CROP_PALETTE[window._schedCropColorIdx % SCHED_CROP_PALETTE.length];
  window._schedCropColors[cropName] = color;
  window._schedCropColorIdx++;
  return color;
}

function schedGetCurrentCrop_(photos) {
  if (!photos || photos.length === 0) return null;
  const sorted = [...photos].sort((a, b) => {
    const dA = new Date(((a.data && a.data.workDate) || a.date || '').replace(/\//g, '-'));
    const dB = new Date(((b.data && b.data.workDate) || b.date || '').replace(/\//g, '-'));
    return dB - dA;
  });
  for (let i = 0; i < sorted.length; i++) {
    const ph = sorted[i];
    if (ph && ph.data && ph.data.workName) {
      if (ph.data.workName.includes('定植')) return ph.data.crop || '不明な作物';
      if (ph.data.workName.includes('チッパー') || ph.data.workName.includes('畝つぶし')) return null;
    }
  }
  return null;
}

function getSchedFieldInitMeta_(p) {
  hydrateSchedInitDataFromCache_();
  const byId = window._schedInitPolygonsById || {};
  const initP = p && p.id != null ? byId[String(p.id)] : null;
  return {
    status: (initP && initP.status) || (p && p.status) || '',
    photos: (initP && Array.isArray(initP.photos)) ? initP.photos : ((p && Array.isArray(p.photos)) ? p.photos : []),
    color: (initP && initP.color) || (p && p.color) || '#8BC34A'
  };
}

function schedGetWorkerModeColor_(p) {
  const mode = window.getScheduleFieldColorMode_();
  if (mode === 'water') {
    if (window.FieldWaterPump && typeof window.FieldWaterPump.getWaterFieldColor === 'function') {
      return window.FieldWaterPump.getWaterFieldColor(p);
    }
    return '#BDBDBD';
  }
  const meta = getSchedFieldInitMeta_(p);
  const statusStr = String(meta.status || '').trim();
  const isUnused = (!statusStr || statusStr.includes('未使用'));
  if (isUnused) return '#9E9E9E';
  if (mode === 'status') {
    return schedGetStatusColor_(statusStr);
  }
  return schedGetCropColor_(schedGetCurrentCrop_(meta.photos));
}

window.isScheduleLegendCollapsed_ = () => {
  if (typeof window._scheduleLegendCollapsed === 'boolean') return window._scheduleLegendCollapsed;
  try {
    return localStorage.getItem('scheduleLegendCollapsed') !== '0';
  } catch (e) { }
  return true;
};

window.setScheduleLegendCollapsed_ = (collapsed) => {
  const next = !!collapsed;
  window._scheduleLegendCollapsed = next;
  try { localStorage.setItem('scheduleLegendCollapsed', next ? '1' : '0'); } catch (e) { }
  updateScheduleLegend_();
};

window.toggleScheduleLegendCollapsed_ = (ev) => {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  window.setScheduleLegendCollapsed_(!window.isScheduleLegendCollapsed_());
};

function updateScheduleLegend_() {
  const legendDiv = document.getElementById('scheduleLegendUI');
  const bodyEl = document.getElementById('scheduleLegendBody');
  if (!legendDiv || !bodyEl) return;
  const mode = window.getScheduleFieldColorMode_();
  const collapsed = window.isScheduleLegendCollapsed_();
  legendDiv.classList.toggle('is-collapsed', collapsed);
  const tabs = legendDiv.querySelectorAll('.sched-legend-tab');
  tabs.forEach(btn => {
    btn.classList.toggle('is-active', btn.getAttribute('data-mode') === mode);
  });

  const blinkCnt = (window.PassionMapAlerts && typeof window.PassionMapAlerts.getBlinkingFieldCount === 'function')
    ? window.PassionMapAlerts.getBlinkingFieldCount()
    : 0;

  const pillBtn = document.getElementById('scheduleLegendTogglePill');
  const pillLabel = document.getElementById('scheduleLegendPillLabel');
  const pillBlink = document.getElementById('scheduleLegendPillBlink');
  if (pillBtn) {
    pillBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
  if (pillLabel) {
    pillLabel.textContent = mode === 'crop'
      ? '🌾 作物・色分け'
      : (mode === 'status' ? '🚜 稼働・色分け' : (mode === 'water' ? '💧 給水・色分け' : '📅 状況・色分け'));
  }
  if (pillBlink) {
    if (blinkCnt > 0) {
      pillBlink.style.display = 'inline-flex';
      pillBlink.innerHTML = `<span class="pm-alert-blink-swatch" style="width:9px;height:9px;"></span><span style="color:#C62828;font-size:11px;">${blinkCnt}</span>`;
    } else {
      pillBlink.style.display = 'none';
      pillBlink.innerHTML = '';
    }
  }

  const headerRowHtml_ = (title) =>
    `<div class="sched-legend-header-row"><div class="sched-legend-title">${title}</div><button type="button" class="sched-legend-collapse-btn" onclick="window.toggleScheduleLegendCollapsed_(event)" title="凡例を格納" aria-label="凡例を格納">格納 ▾</button></div>`;

  const appendBlinkLegend_ = (html) => {
    if (blinkCnt > 0) {
      return html + `<div class="leg-item" style="cursor:pointer;font-weight:bold;color:#C62828;margin-top:3px;padding-top:3px;border-top:1px solid #eee;" onclick="window.PassionMapAlerts.openFieldAlertsListModal()"><span class="pm-alert-blink-swatch" style="margin-right:5px;"></span>問題あり（点滅 ${blinkCnt}）</div>`;
    }
    return html;
  };

  if (mode === 'schedule') {
    bodyEl.innerHTML = appendBlinkLegend_(
      headerRowHtml_('📅 状況色分け') +
      '<div class="leg-item"><div class="leg-color" style="background:#4CAF50;"></div>平和</div>' +
      '<div class="leg-item"><div class="leg-color" style="background:#FFEB3B;"></div>予定有</div>' +
      '<div class="leg-item"><div class="leg-color" style="background:#F44336;"></div>問題/遅延</div>' +
      '<div class="leg-item"><div class="leg-color" style="background:#FF9800;"></div>収穫中</div>' +
      '<div class="leg-item"><div class="leg-color" style="background:#777777;"></div>対象外</div>'
    );
    return;
  }

  if (mode === 'water') {
    const curM = (window.FieldWaterPump && typeof window.FieldWaterPump.getCurrentJstMonth === 'function')
      ? window.FieldWaterPump.getCurrentJstMonth()
      : (new Date(Date.now() + 9 * 3600000).getUTCMonth() + 1);
    const itemsHtml = (window.FieldWaterPump && typeof window.FieldWaterPump.buildWaterLegendSummaryHtml === 'function')
      ? window.FieldWaterPump.buildWaterLegendSummaryHtml(loadedPolygons)
      : '';
    bodyEl.innerHTML = appendBlinkLegend_(
      headerRowHtml_(`💧 給水状況（${curM}月）`) + itemsHtml
    );
    return;
  }

  if (mode === 'status') {
    const statusMap = new Map();
    let hasUnused = false;
    for (let id in loadedPolygons) {
      const p = loadedPolygons[id];
      if (!p || p.isMarker) continue;
      const meta = getSchedFieldInitMeta_(p);
      const statusStr = String(meta.status || '').trim();
      if (!statusStr || statusStr.includes('未使用')) {
        hasUnused = true;
        continue;
      }
      if (!statusMap.has(statusStr)) {
        statusMap.set(statusStr, schedGetStatusColor_(statusStr));
      }
    }
    let html = headerRowHtml_('🚜 稼働状況の色分け');
    if (hasUnused || statusMap.size === 0) {
      html += '<div class="leg-item"><div class="leg-color" style="background:#9E9E9E;"></div>未使用</div>';
    }
    statusMap.forEach((col, label) => {
      html += `<div class="leg-item"><div class="leg-color" style="background:${col};"></div>${label}</div>`;
    });
    if (window._schedInitDataFetching && statusMap.size <= 1) {
      html += '<div style="font-size:10px; color:#777;">読込中…</div>';
    }
    bodyEl.innerHTML = appendBlinkLegend_(html);
    return;
  }

  // crop モード
  let html = headerRowHtml_('🌾 作物色分け');
  html += '<div class="leg-item"><div class="leg-color" style="background:#8D6E63;"></div>未定植</div>';
  for (let crop in window._schedCropColors) {
    html += `<div class="leg-item"><div class="leg-color" style="background:${window._schedCropColors[crop]};"></div>${crop}</div>`;
  }
  if (window._schedInitDataFetching && Object.keys(window._schedCropColors).length === 0) {
    html += '<div style="font-size:10px; color:#777;">作物データ読込中…</div>';
  }
  bodyEl.innerHTML = appendBlinkLegend_(html);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      try { updateScheduleLegend_(); } catch (e) { }
    });
  } else {
    setTimeout(() => {
      try { updateScheduleLegend_(); } catch (e) { }
    }, 0);
  }
}

window.setScheduleFieldColorMode_ = (mode, ev) => {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  const next = (mode === 'crop' || mode === 'status' || mode === 'water') ? mode : 'schedule';
  window._scheduleFieldColorMode = next;
  try { localStorage.setItem('scheduleFieldColorMode', next); } catch (e) { }
  if (next === 'crop' || next === 'status') {
    ensureScheduleInitDataLoaded_(false);
  }
  if (typeof updateMapVisuals === 'function') {
    updateMapVisuals();
  } else {
    updateScheduleLegend_();
  }
};

// ★変更：選択された部署に基づいて地図上のオブジェクトを描画＆色付けする
function updateMapVisuals() {
  const colorMode = window.getScheduleFieldColorMode_();
  if (colorMode === 'crop' || colorMode === 'status') {
    ensureScheduleInitDataLoaded_(false);
  }
  const extraProblemSevById = {};
  for (let id in loadedPolygons) {
    const p = loadedPolygons[id];

    // 該当場所のタスクを抽出（圃場名一致＋計画の fieldIds / 畝ラベル付き名も拾う）
    let fieldTasks = globalSchedules.filter(t => scheduleMatchesField_(t, p));
    let filteredTasks = currentDept === 'すべて' ? fieldTasks : fieldTasks.filter(t => t.dept === currentDept);

    const isHarvesting = currentDept === 'すべて' ? p.harvestingDepts.length > 0 : p.harvestingDepts.includes(currentDept);
    const hasProblem = filteredTasks.some(t => String(t.workName).includes('⚠️'));
    const isOverdue = filteredTasks.some(t => t.isOverdue);
    const hasTasks = filteredTasks.length > 0;

    // 状態に基づく色とテキストの決定
    let sColor = '#4CAF50'; // デフォルト緑（平和）
    let sText = '✅ 予定なし';
    let isActiveForDept = true;

    if (isHarvesting) {
      sColor = '#FF9800'; sText = '🍊 収穫中';
    } else if (isOverdue) {
      sColor = '#F44336'; sText = '⚠️ 期限超過';
    } else if (hasTasks) {
      sColor = '#FFEB3B'; sText = '📅 予定あり';
    } else if (currentDept !== 'すべて') {
      // 選択された部署のタスクが全くない場合はグレーアウト
      sColor = '#777777'; sText = 'ー'; isActiveForDept = false;
    }

    let fieldAlertSev = '';
    if (hasProblem) {
      sColor = '#F44336'; sText = '🚨 問題あり';
      extraProblemSevById[String(p.id)] = 'high';
    } else if (!p.isMarker && window.PassionMapAlerts && typeof window.PassionMapAlerts.getFieldAlerts === 'function') {
      const fAlerts = window.PassionMapAlerts.getFieldAlerts(p.id, p.name);
      if (fAlerts.length > 0) {
        fieldAlertSev = window.PassionMapAlerts.getMaxSeverity(fAlerts);
        if (colorMode === 'schedule') {
          sText = fieldAlertSev === 'high' ? '🚨 問題あり' : '⚠️ 圃場問題あり';
        }
      }
    }

    // ラベルテキスト（問題があれば詳細を表示）
    let labelText = p.name;
    if (hasProblem) {
      const probTasks = filteredTasks.filter(t => String(t.workName).includes('⚠️'));
      const desc = probTasks[0].workName.replace('⚠️問題対応: ', '').replace('⚠️問題対応:', '');
      labelText = `⚠️ ${p.name} (${desc.substring(0, 8)}${desc.length > 8 ? '...' : ''})`;
    }

    p.statusText = sText; // ポップアップ用に保持
    p.filteredTasks = filteredTasks; // ポップアップ用に保持

    // --- 描画処理 ---
    if (!p.coords || p.coords.length === 0) continue;
    if (p.isMarker && typeof window.isLocationPinSign_ === 'function' && window.isLocationPinSign_(p.signFunction)) {
      const zNow = map.getZoom();
      const lblConf = (typeof window.locationPinLabelConfig_ === 'function')
        ? window.locationPinLabelConfig_(p.name, zNow)
        : { text: p.name, color: '#3E2723', fontSize: '13px', fontWeight: 'bold', className: 'location-pin-label' };
      const icon = (typeof window.locationPinMarkerIcon_ === 'function') ? window.locationPinMarkerIcon_(zNow) : null;
      if (!p.marker) {
        p.marker = new google.maps.Marker({
          position: new google.maps.LatLng(p.coords[0].lat, p.coords[0].lng),
          map: map,
          visible: true,
          zIndex: 1200,
          label: lblConf,
          icon: icon || undefined
        });
        if (typeof window.attachLocationPinGlow_ === 'function') window.attachLocationPinGlow_(p.marker);
        google.maps.event.addListener(p.marker, 'click', (e) => showPopup(p, e.latLng));
      } else {
        if (typeof window.refreshLocationPinMarker_ === 'function') window.refreshLocationPinMarker_(p.marker, p.name, zNow);
        else { p.marker.setVisible(true); p.marker.setLabel(lblConf); if (icon) p.marker.setIcon(icon); }
        if (!p.marker._locationGlow && typeof window.attachLocationPinGlow_ === 'function') window.attachLocationPinGlow_(p.marker);
      }
      p.labelConfig = lblConf;
      if (typeof window.syncLocationPinGlowScale_ === 'function') window.syncLocationPinGlowScale_(map);
    } else if (p.isMarker && typeof window.isPlacePinSign_ === 'function' && window.isPlacePinSign_(p.signFunction)) {
      const zNow = map.getZoom();
      const meta = (typeof window.placePinKindMeta_ === 'function') ? window.placePinKindMeta_(p.placeKind || p.color) : null;
      const lblConf = (typeof window.placePinLabelConfig_ === 'function')
        ? window.placePinLabelConfig_(p.name, zNow, meta)
        : { text: p.name, color: '#00695C', fontSize: '12px', fontWeight: 'bold', className: 'place-pin-label' };
      const icon = (typeof window.placePinMarkerIcon_ === 'function') ? window.placePinMarkerIcon_(zNow, p.signFunction, p.color, p.placeKind) : null;
      if (!p.marker) {
        p.marker = new google.maps.Marker({
          position: new google.maps.LatLng(p.coords[0].lat, p.coords[0].lng),
          map: map,
          visible: true,
          zIndex: 1100,
          label: lblConf,
          icon: icon || undefined
        });
        google.maps.event.addListener(p.marker, 'click', (e) => showPopup(p, e.latLng));
      } else if (typeof window.refreshPlacePinMarker_ === 'function') {
        window.refreshPlacePinMarker_(p.marker, p.name, zNow, p.signFunction, p.color, p.placeKind);
      } else {
        p.marker.setVisible(true);
        p.marker.setLabel(lblConf);
        if (icon) p.marker.setIcon(icon);
      }
      p.labelConfig = lblConf;
    } else if (p.isMarker) {
      const strokeCol = hasProblem ? '#FFEB3B' : 'white';
      const strokeWid = hasProblem ? '4' : '2';
      const opacity = isActiveForDept ? 1 : 0.4;
      const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="${sColor}" stroke="${strokeCol}" stroke-width="${strokeWid}" opacity="${opacity}"/><text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" font-size="22" opacity="${opacity}">${p.color}</text></svg>`;
      const iconUrl = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svgStr)}`;
      const lblConf = { text: labelText, color: hasProblem ? '#d32f2f' : (isActiveForDept ? '#333' : '#999'), fontSize: '12px', fontWeight: 'bold', className: 'signboard-label' };

      if (!p.marker) {
        p.marker = new google.maps.Marker({
          position: new google.maps.LatLng(p.coords[0].lat, p.coords[0].lng), map: map,
          visible: map.getZoom() >= 15, label: map.getZoom() >= 17 ? lblConf : null,
          icon: { url: iconUrl, scaledSize: new google.maps.Size(40, 40), anchor: new google.maps.Point(20, 20), labelOrigin: new google.maps.Point(20, 45) }
        });
        google.maps.event.addListener(p.marker, 'click', (e) => {
          if (window.SignGroup && !(typeof window.isLocationPinSign_ === 'function' && window.isLocationPinSign_(p.signFunction))) {
            const sid = String(p.id);
            const isParent = window.SignGroup.isParentSign(p);
            const isChild = window.SignGroup.isChildSign(p);
            const expId = window.SignGroup.getExpandedParentId();
            if (isParent) {
              if (expId !== sid) {
                window.SignGroup.expand(sid, map, loadedPolygons, () => {
                  google.maps.event.trigger(map, 'zoom_changed');
                });
                if (infoWindow) infoWindow.close();
                return;
              }
            } else if (!isChild && expId) {
              window.SignGroup.collapse(map, loadedPolygons, () => {
                google.maps.event.trigger(map, 'zoom_changed');
              });
            }
          }
          showPopup(p, e.latLng);
        });
      } else {
        p.marker.setIcon({ url: iconUrl, scaledSize: new google.maps.Size(40, 40), anchor: new google.maps.Point(20, 20), labelOrigin: new google.maps.Point(20, 45) });
        p.marker.setLabel(map.getZoom() >= 17 ? lblConf : null);
      }
      p.labelConfig = lblConf;

    } else {
      const workerModeCol = colorMode !== 'schedule' ? schedGetWorkerModeColor_(p) : null;
      const polyColor = workerModeCol || (hasProblem ? '#F44336' : sColor);
      const polyStroke = workerModeCol || (hasProblem ? '#FFEB3B' : sColor);
      const polyOpacity = workerModeCol ? 0.5 : (isActiveForDept ? 0.6 : 0.2);
      const polyWeight = workerModeCol ? 3 : (hasProblem ? 4 : (isActiveForDept ? 3 : 1));
      const markerColor = workerModeCol ? 'white' : (hasProblem ? '#FFEB3B' : (isActiveForDept ? 'white' : '#aaa'));
      const fieldBaseLabel = (typeof window.formatMapFieldLabelWithArea_ === 'function')
        ? window.formatMapFieldLabelWithArea_(p.name, p.area, p.coords)
        : (p.name || '');
      const fwpLabelPrefix = (window.FieldWaterPump && typeof window.FieldWaterPump.getFieldLabelPrefix === 'function')
        ? window.FieldWaterPump.getFieldLabelPrefix(p)
        : '';
      let fieldLabelText = fwpLabelPrefix + fieldBaseLabel;
      if (hasProblem) {
        const probTasks = filteredTasks.filter(t => String(t.workName).includes('⚠️'));
        const desc = probTasks[0].workName.replace('⚠️問題対応: ', '').replace('⚠️問題対応:', '');
        fieldLabelText = `${fwpLabelPrefix}⚠️ ${fieldBaseLabel} (${desc.substring(0, 8)}${desc.length > 8 ? '...' : ''})`;
      } else if (fieldAlertSev) {
        fieldLabelText = `${fieldAlertSev === 'high' ? '🚨' : '⚠️'} ${fieldBaseLabel}`;
      }

      if (!p.polygon) {
        p.polygon = new google.maps.Polygon({ paths: p.coords, map, fillColor: polyColor, fillOpacity: polyOpacity, strokeColor: polyStroke, strokeOpacity: 1, strokeWeight: polyWeight });
        const bounds = new google.maps.LatLngBounds(); p.coords.forEach(pt => bounds.extend(pt));
        p.marker = new google.maps.Marker({ position: bounds.getCenter(), map, visible: map.getZoom() >= 14, clickable: false, label: { text: fieldLabelText, color: markerColor, fontSize: '13px', fontWeight: 'bold', className: 'polygon-label' }, icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 } });
        google.maps.event.addListener(p.polygon, 'click', (e) => {
          if (window.SignGroup && window.SignGroup.getExpandedParentId()) {
            window.SignGroup.collapse(map, loadedPolygons, () => {
              google.maps.event.trigger(map, 'zoom_changed');
            });
          }
          if (window.isMultiCropMapPicking && typeof window.handleMultiCropMapFieldClick === 'function') {
            window.handleMultiCropMapFieldClick(p);
          } else if (window.isFieldCultivationMode) {
            handleFieldCultivationClick(p);
          } else if (window.isMapSelectingField) {
            handleMapSelectFieldToggle(p);
          } else if (window.isSnrMapPickingPlot) {
            handleSnrPlotMapToggle_(p);
          } else {
            showPopup(p, e.latLng);
          }
        });
      } else {
        // 範囲変更後も同じオブジェクトを再利用する場合は座標も反映する
        try { p.polygon.setPaths(p.coords); } catch (e) { }
        p.polygon.setOptions({ fillColor: polyColor, fillOpacity: polyOpacity, strokeColor: polyStroke, strokeWeight: polyWeight });
        if (p.marker) {
          const bounds = new google.maps.LatLngBounds();
          p.coords.forEach(pt => bounds.extend(pt));
          p.marker.setPosition(bounds.getCenter());
          p.marker.setLabel({ text: fieldLabelText, color: markerColor, fontSize: '13px', fontWeight: 'bold', className: 'polygon-label' });
        }
      }
      p._schedBaseStyle = { fillColor: polyColor, fillOpacity: polyOpacity, strokeColor: polyStroke, strokeOpacity: 1, strokeWeight: polyWeight, zIndex: 1 };
    }
  }
  // 土壌水分オーバーレイ中は色・%ラベルを再適用（予定色で上書きされないように）
  if (window._soilMoistureOverlayOn && typeof window.applySoilMoistureColors === 'function') {
    window.applySoilMoistureColors();
  }
  if (window.PassionMapAlerts && typeof window.PassionMapAlerts.syncFieldBlinkOnMap === 'function') {
    window.PassionMapAlerts.syncFieldBlinkOnMap({
      extraSeverityById: extraProblemSevById,
      keepBaseOnOff: colorMode !== 'schedule',
      getBaseStyle: (p) => p._schedBaseStyle || null,
      shouldPause: () => !!(window._soilMoistureOverlayOn || window.isSnrMapPickingPlot || window.isMultiCropMapPicking)
    });
  }
  updateScheduleLegend_();
  window.loadedPolygons = loadedPolygons;
  if (typeof window.updateMarkersVisibility === 'function') window.updateMarkersVisibility();
  else if (typeof window.applyMapLayerFilter_ === 'function') window.applyMapLayerFilter_();
}

function showPopup(p, latLng) {
  // 土壌水分表示中は、予定ポップアップの代わりに条件・土質の編集を開く
  if (window._soilMoistureOverlayOn && p && !p.isMarker
    && typeof window.openSoilMoistureFieldEditor === 'function') {
    window.openSoilMoistureFieldEditor(p, latLng);
    return;
  }
  const tasks = p.filteredTasks; // フィルター済みのタスクを使用
  const cropWorks = (tasks || []).filter(t => t.cpKind === 'work' || (t.isCultivation && t.cpKind === 'work'));
  const plantWorks = (tasks || []).filter(t => t.cpKind === 'plant' || String(t.workName || '').trim() === '定植');
  let planHint = '';
  if (cropWorks.length || plantWorks.length) {
    const crops = [];
    (cropWorks.length ? cropWorks : plantWorks).forEach(function (t) {
      const label = [t.cropName, t.variety, t.tag].filter(Boolean).join(' / ');
      if (label && crops.indexOf(label) < 0) crops.push(label);
    });
    planHint = `<div style="background:#e8f5e9;border:1px solid #a5d6a7;border-radius:6px;padding:6px 8px;margin-bottom:8px;font-size:11px;color:#2e7d32;line-height:1.4;">
            🌱 栽培計画由来${crops.length ? '：' + crops.map(c => '<b>' + String(c).replace(/</g, '&lt;') + '</b>').join('、') : ''}
            ${cropWorks.length ? '<br>品目作業 ' + cropWorks.length + '件' : (plantWorks.length ? '<br>定植待ち' : '')}
          </div>`;
  }
  let tasksHtml = tasks.length === 0 ? '<div style="color:#aaa; font-size:12px;">現在の予定はありません</div>' : tasks.map(t => {
    let cl = String(t.workName).includes('⚠️') ? 'color:#d32f2f; font-weight:bold; background:#ffebee;' : (t.isOverdue ? 'color:#d32f2f; font-weight:bold;' : 'color:#333;');
    const tagPart = (t.tag || t.person) ? ` / <span style="color:#e91e63;font-weight:bold;">${t.tag || t.person}</span>` : '';
    const traysPart = (t.trays || t.hours) ? ` · ${t.trays || t.hours}` : '';
    const kindBadge = t.isAiInstruction
      ? '<span style="background:#ede7f6;color:#5e35b1;border:1px solid #b39ddb;padding:0 5px;border-radius:4px;font-size:10px;margin-right:4px;font-weight:bold;">AI指示</span>'
      : t.isCultivationHistory
      ? '<span style="background:#f1f8e9;color:#2e7d32;border:1px solid #c5e1a5;padding:0 5px;border-radius:4px;font-size:10px;margin-right:4px;">📒栽培歴</span>'
      : t.cpKind === 'work'
      ? '<span style="background:#c8e6c9;color:#1b5e20;padding:1px 5px;border-radius:4px;font-size:10px;margin-right:4px;">品目作業</span>'
      : (t.cpKind === 'plant' ? '<span style="background:#dcedc8;color:#33691e;padding:1px 5px;border-radius:4px;font-size:10px;margin-right:4px;">定植</span>'
        : (t.cpKind === 'sow' ? '<span style="background:#fff9c4;color:#f57f17;padding:1px 5px;border-radius:4px;font-size:10px;margin-right:4px;">播種</span>'
          : (t.cpKind === 'procure' ? '<span style="background:#ffe0b2;color:#e65100;padding:1px 5px;border-radius:4px;font-size:10px;margin-right:4px;">調達</span>' : '')));
    const chMatLine = (t.isCultivationHistory && t.chMaterialsText)
      ? `<div style="font-size:11px;color:#4e342e;margin-top:2px;line-height:1.35;">${String(t.chMaterialsText).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>`
      : '';
    const aiNoteLine = (t.isAiInstruction && t.notes)
      ? `<div style="font-size:11px;color:#4527a0;margin-top:2px;line-height:1.35;white-space:pre-wrap;">${String(t.notes).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>`
      : '';
    return `<div style="${cl} border-bottom:1px solid #eee; padding:6px;">
                    <div style="margin-bottom:4px;">${formatWorkStatusBadgeHtml(t)}</div>
                    <span style="background:#e3f2fd; color:#1a73e8; padding:2px 4px; border-radius:4px; font-size:10px; margin-right:4px;">${t.dept}</span>
                    ${kindBadge}<b>${t.workName}</b>${chMatLine}${aiNoteLine}<br>
                    <small>${t.cropName ? t.cropName : ''}${tagPart}${traysPart}</small><br>
                    <small>期間: ${t.schedDate}〜${t.deadline}</small>
                    ${formatDayPlansBadgeHtml(t)}
                  </div>`;
  }).join('');

  let funcHtml = '';
  const isLocPin = !!(p.isMarker && typeof window.isLocationPinSign_ === 'function' && window.isLocationPinSign_(p.signFunction));
  if (isLocPin) {
    funcHtml = `<div style="font-size:11px; color:#F57F17; margin-bottom:5px; font-weight:bold;">拠点</div>`;
  } else if (p.isMarker && typeof window.isPlacePinSign_ === 'function' && window.isPlacePinSign_(p.signFunction)) {
    const meta = (typeof window.placePinKindMeta_ === 'function') ? window.placePinKindMeta_(p.placeKind || p.color) : { label: '地点', emoji: '📍' };
    const memo = String(p.placeMemo || '').trim();
    funcHtml = `<div style="font-size:11px; color:#1565C0; margin-bottom:5px; font-weight:bold;">地点・${meta.label}</div>` +
      (memo ? `<div style="font-size:11px; color:#555; margin-bottom:5px; white-space:pre-wrap;">${memo.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>` : '');
  } else if (p.isMarker) {
    funcHtml = `<div style="font-size:11px; color:#555; margin-bottom:5px;">機能: <b>${p.signFunction || '一般看板'}</b></div>`;
  }

  // 圃場の場合のみ畝CAD・衛星写真・給水/ポンプ等のボタンを追加
  let waterPumpHtml = '';
  let cadBtn = '';
  let cpBtn = '';
  let manureBtn = '';
  if (!p.isMarker && p.coords && p.coords.length >= 3) {
    if (typeof window.cadPrefetchRegistry_ === 'function') {
      window.cadPrefetchRegistry_(p.id);
    }
    if (window.FieldWaterPump && typeof window.FieldWaterPump.buildFieldPopupControlsHtml === 'function') {
      waterPumpHtml = window.FieldWaterPump.buildFieldPopupControlsHtml(p, { page: 'schedule' });
    }
    cadBtn = `<div style="margin-top:8px;">
            <button type="button" class="schedule-field-popup-btn" onclick="openCadRegistry('${p.id}')"
              style="background:#FF9800;">🚜 畝CADを開く</button>
          </div>`;
    cpBtn = `<div style="margin-top:6px;">
            <button type="button" class="schedule-field-popup-btn" onclick="startCultivationPlanForField('${p.id}')"
              style="background:#4CAF50;">🌱 この圃場で栽培計画</button>
          </div>`;
    manureBtn = `<div style="margin-top:6px;">
            <button type="button" class="schedule-field-popup-btn" onclick="sharePigManureRequestFromSchedule('${p.id}')"
              style="background:#8D6E63;">🐷 豚糞散布依頼</button>
          </div>`;
  }

  const safePrintId = String(p.id || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
  const printGuideBtn = isLocPin
    ? `<div style="margin-top:6px;">
            <button type="button" class="schedule-field-popup-btn" onclick="window.openLocationInGoogleMaps_('${safePrintId}')"
              style="background:#1A73E8;">🗺️ Googleマップを開く</button>
          </div>`
    : `<div style="margin-top:6px;">
            <button type="button" class="schedule-field-popup-btn" onclick="window.openMapPrintGuide_ && window.openMapPrintGuide_({ targetId: '${safePrintId}' })"
              style="background:#1565C0;">🖨️ 道案内マップを拡大・印刷</button>
          </div>`;

  let fieldAlertCardHtml = '';
  let reportBtn = '';
  if (!p.isMarker && window.PassionMapAlerts) {
    const fAlerts = window.PassionMapAlerts.getFieldAlerts(p.id, p.name);
    if (fAlerts.length > 0) {
      const sev = window.PassionMapAlerts.getMaxSeverity(fAlerts);
      const isHigh = sev === 'high';
      const bg = isHigh ? '#FFEBEE' : '#FFF3E0';
      const bd = isHigh ? '#EF5350' : '#FFB74D';
      const fg = isHigh ? '#C62828' : '#E65100';
      const ic = isHigh ? '🚨' : '⚠️';
      const safeFid = String(p.id || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const safeFname = String(p.name || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const previewLines = fAlerts.slice(0, 2).map(a => {
        const aIc = a.severity === 'high' ? '🚨' : '⚠️';
        const txt = String(a.text || a.category || '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
        const vTag = a.varietyName ? ` [${String(a.varietyName).replace(/&/g, '&amp;').replace(/</g, '&lt;')}]` : '';
        return `<div style="font-size:11px;color:#333;margin-top:2px;line-height:1.35;">${aIc}${vTag} ${txt}</div>`;
      }).join('');
      fieldAlertCardHtml = `<div style="background:${bg};border:1px solid ${bd};border-radius:6px;padding:6px 8px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
          <span style="font-size:11.5px;font-weight:bold;color:${fg};">${ic} 圃場の問題アラート (${fAlerts.length}件)</span>
          <button type="button" onclick="window.PassionMapAlerts.openFieldModal('${safeFid}','${safeFname}')" style="padding:2px 7px;background:${fg};color:#fff;border:none;border-radius:4px;font-size:10px;font-weight:bold;cursor:pointer;">詳細・管理</button>
        </div>
        ${previewLines}
      </div>`;
    }
    const safeRepFid = String(p.id || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const safeRepFname = String(p.name || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    reportBtn = `<div style="margin-top:6px;">
            <button type="button" class="schedule-field-popup-btn" onclick="window.PassionMapAlerts.openQuickReportModal({fieldId:'${safeRepFid}',fieldName:'${safeRepFname}'})"
              style="background:#d32f2f;">⚠️ 圃場・品種の問題を報告</button>
          </div>`;
  }

  let h = `<div class="schedule-field-popup">
                   <h3 style="margin:0 0 6px 0; padding-right:24px; font-size:16px; line-height:1.3; word-break:break-word;">${p.isMarker ? p.color + ' ' : ''}${p.name}</h3>
                   ${funcHtml}
                   <div style="font-size:12px; font-weight:bold; margin-bottom:5px;">${p.statusText}</div>
                   ${fieldAlertCardHtml}
                   ${planHint}
                   <div style="background:#f9f9f9; padding:6px; border-radius:6px; max-height:180px; overflow-y:auto; overflow-x:hidden;">
                     ${tasksHtml}
                   </div>
                   ${waterPumpHtml}
                   ${cadBtn}
                   ${manureBtn}
                   ${cpBtn}
                   ${reportBtn}
                   ${printGuideBtn}
                 </div>`;
  infoWindow.setContent(h);
  infoWindow.setPosition(latLng);
  infoWindow.open(map);
}

window.openLocationInGoogleMaps_ = function (id) {
  const p = (typeof loadedPolygons !== 'undefined' && loadedPolygons) ? loadedPolygons[id] : null;
  if (!p) return;
  const customUrl = String(p.googleMapsUrl || '').trim();
  if (/^https?:\/\//i.test(customUrl)) {
    window.open(customUrl, '_blank', 'noopener,noreferrer');
    return;
  }
  let lat = NaN, lng = NaN;
  if (p.marker && typeof p.marker.getPosition === 'function' && p.marker.getPosition()) {
    const pos = p.marker.getPosition();
    lat = typeof pos.lat === 'function' ? Number(pos.lat()) : Number(pos.lat);
    lng = typeof pos.lng === 'function' ? Number(pos.lng()) : Number(pos.lng);
  } else if (Array.isArray(p.coords) && p.coords.length > 0) {
    const c0 = p.coords[0];
    lat = (typeof c0.lat === 'function') ? Number(c0.lat()) : Number(c0.lat);
    lng = (typeof c0.lng === 'function') ? Number(c0.lng()) : Number(c0.lng);
  } else if (p.polygon && typeof p.polygon.getPath === 'function') {
    const b = new google.maps.LatLngBounds();
    p.polygon.getPath().forEach(pt => b.extend(pt));
    const c = b.getCenter();
    lat = Number(c.lat());
    lng = Number(c.lng());
  }
  if (!isFinite(lat) || !isFinite(lng)) return;
  const query = encodeURIComponent(`${lat.toFixed(6)},${lng.toFixed(6)}`);
  window.open(`https://www.google.com/maps/search/?api=1&query=${query}`, '_blank', 'noopener,noreferrer');
};

/** CAD保存・適用時にschedule.html側のloadedPolygonsおよびローカルキャッシュを即時同期 */
window.onCadDataSaved = function (fieldId, uneSimData) {
  const pid = String(fieldId || '');
  if (!pid) return;
  if (typeof loadedPolygons !== 'undefined' && loadedPolygons && loadedPolygons[pid]) {
    loadedPolygons[pid].uneSimData = uneSimData;
  }
  try {
    const cachedStr = localStorage.getItem('passionMapScheduleData');
    if (cachedStr) {
      const cachedObj = JSON.parse(cachedStr);
      if (cachedObj && Array.isArray(cachedObj.polygons)) {
        const target = cachedObj.polygons.find(item => item && String(item.id) === pid);
        if (target) {
          target.uneSimData = uneSimData;
          localStorage.setItem('passionMapScheduleData', JSON.stringify(cachedObj));
        }
      }
    }
  } catch (e) {
    console.warn('CADキャッシュ同期エラー:', e);
  }
};

window.openAdminCadForField = function (polyId, opts) {
  if (opts && (opts.highlightPin || opts.pinMode || opts.cadViewOnly) && typeof window.openCADMode === 'function') {
    return window.openCADMode(polyId, opts);
  }
  if (typeof window.openCadRegistry === 'function') {
    return window.openCadRegistry(polyId, opts);
  }
};

window.closeAdminCadModal = function () {
  if (typeof window.closeCADMode === 'function') window.closeCADMode({ force: true });
  if (typeof window.cadCloseRegistryModal_ === 'function') window.cadCloseRegistryModal_();
};

function getScheduleFieldCenter_(p) {
  if (!p) return null;
  if (p.marker && typeof p.marker.getPosition === 'function' && p.marker.getPosition()) {
    const pos = p.marker.getPosition();
    return { lat: pos.lat(), lng: pos.lng() };
  }
  if (p.polygon && typeof p.polygon.getPath === 'function' && window.google && google.maps) {
    try {
      const b = new google.maps.LatLngBounds();
      p.polygon.getPath().forEach(pt => b.extend(pt));
      const c = b.getCenter();
      if (c) return { lat: c.lat(), lng: c.lng() };
    } catch (e) { }
  }
  if (Array.isArray(p.coords) && p.coords.length > 0) {
    let latSum = 0, lngSum = 0, n = 0;
    p.coords.forEach(pt => {
      const pla = (typeof pt.lat === 'function') ? pt.lat() : parseFloat(pt.lat);
      const pln = (typeof pt.lng === 'function') ? pt.lng() : parseFloat(pt.lng);
      if (!isNaN(pla) && !isNaN(pln)) { latSum += pla; lngSum += pln; n++; }
    });
    if (n > 0) return { lat: latSum / n, lng: lngSum / n };
  }
  return null;
}

function extractScheduleHttpUrl_(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/https?:\/\/[^\s"'<>]+/i);
  return m ? m[0] : s;
}

window.closeScheduleMapUrlModal_ = function () {
  const modal = document.getElementById('scheduleMapUrlModal');
  if (modal) modal.style.display = 'none';
};

window.saveScheduleMapUrlModal_ = async function (fieldId, overrideRaw) {
  const p = (typeof loadedPolygons !== 'undefined') ? loadedPolygons[fieldId] : null;
  if (!p) return false;
  const inp = document.getElementById('schedMapUrlInp');
  const st = document.getElementById('schedMapUrlStatus');
  const raw = (overrideRaw !== undefined) ? overrideRaw : (inp ? inp.value : '');
  const nextUrl = extractScheduleHttpUrl_(raw);
  if (nextUrl && !/^https?:\/\//i.test(nextUrl)) {
    if (typeof customAlert === 'function') customAlert('http:// または https:// で始まるURLを入力してください。');
    else alert('http:// または https:// で始まるURLを入力してください。');
    return false;
  }
  if (inp) inp.value = nextUrl;
  p.googleMapsUrl = nextUrl;
  if (st) {
    st.textContent = '⏳ 保存中...';
    st.style.color = '#E65100';
  }
  try {
    if (typeof callGAS === 'function') {
      await callGAS('updatePolygon', {
        id: p.id,
        googleMapsUrl: nextUrl,
        userName: (typeof currentUser !== 'undefined' && currentUser) ? currentUser : ''
      });
    }
    try {
      const cachedStr = localStorage.getItem('passionMapScheduleData');
      if (cachedStr) {
        const cachedObj = JSON.parse(cachedStr);
        if (cachedObj && Array.isArray(cachedObj.polygons)) {
          const target = cachedObj.polygons.find(item => item && String(item.id) === String(p.id));
          if (target) {
            target.googleMapsUrl = nextUrl;
            localStorage.setItem('passionMapScheduleData', JSON.stringify(cachedObj));
          }
        }
      }
    } catch (eCache) {
      console.warn('googleMapsUrlキャッシュ同期エラー:', eCache);
    }
    if (st) {
      st.textContent = nextUrl ? '✅ 登録済（保存しました）' : '未登録（クリアしました）';
      st.style.color = nextUrl ? '#2E7D32' : '#777';
    }
    const iwBtn = document.querySelector(`button[onclick*="editFieldGoogleMapsUrlFromSchedule('${p.id}')"]`);
    if (iwBtn) {
      iwBtn.textContent = nextUrl ? '✅ 共有マップURL変更' : '🔗 共有マップURL未設定（登録）';
      iwBtn.style.background = nextUrl ? '#EFEBE9' : '#FFF8E1';
      iwBtn.style.borderColor = nextUrl ? '#BCAAA4' : '#FFD54F';
    }
    return true;
  } catch (e) {
    if (st) {
      st.textContent = '❌ 保存に失敗しました';
      st.style.color = '#C62828';
    }
    if (typeof customAlert === 'function') customAlert('❌ 保存に失敗しました: ' + (e && e.message ? e.message : e));
    else alert('❌ 保存に失敗しました');
    return false;
  }
};

window.saveAndShareFromScheduleMapUrlModal_ = function (fieldId) {
  const p = (typeof loadedPolygons !== 'undefined') ? loadedPolygons[fieldId] : null;
  const inp = document.getElementById('schedMapUrlInp');
  const raw = inp ? inp.value : (p ? p.googleMapsUrl : '');
  const nextUrl = extractScheduleHttpUrl_(raw);
  const curUrl = String((p && p.googleMapsUrl) || '').trim();
  const runShare = () => {
    if (typeof window.closeScheduleMapUrlModal_ === 'function') window.closeScheduleMapUrlModal_();
    if (typeof window.executePigManureShareFromSchedule_ === 'function') {
      window.executePigManureShareFromSchedule_(fieldId);
    }
  };
  if (nextUrl === curUrl) {
    runShare();
    return;
  }
  return Promise.resolve(window.saveScheduleMapUrlModal_(fieldId)).then((ok) => {
    if (ok) runShare();
  });
};

window.pasteAndSaveScheduleMapUrl_ = async function (fieldId) {
  if (!navigator.clipboard || !navigator.clipboard.readText) {
    if (typeof customAlert === 'function') customAlert('このブラウザではワンタップ貼付が使えません。下の入力欄に貼り付けて「保存」を押してください。');
    else alert('このブラウザではワンタップ貼付が使えません。下の入力欄に貼り付けて「保存」を押してください。');
    return;
  }
  try {
    const text = await navigator.clipboard.readText();
    const url = extractScheduleHttpUrl_(text);
    if (!url || !/^https?:\/\//i.test(url)) {
      if (typeof customAlert === 'function') customAlert('クリップボードにURLが見つかりませんでした。\nGoogleマップで「共有 → リンクをコピー」をしてからもう一度お試しください。');
      else alert('クリップボードにURLが見つかりませんでした。');
      return;
    }
    await window.saveScheduleMapUrlModal_(fieldId, url);
  } catch (e) {
    if (typeof customAlert === 'function') customAlert('クリップボードの読み取りが許可されませんでした。下の入力欄に貼り付けて「保存」を押してください。');
    else alert('クリップボードの読み取りが許可されませんでした。');
  }
};

window.openInAppGoogleMap_ = function (lat, lng, label) {
  const latN = Number(lat);
  const lngN = Number(lng);
  if (!isFinite(latN) || !isFinite(lngN)) return;
  let overlay = document.getElementById('passionInAppGoogleMap');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'passionInAppGoogleMap';
    overlay.style.cssText = 'display:none;position:fixed;inset:0;z-index:280000;background:#102027;flex-direction:column;';
    overlay.innerHTML = ''
      + '<div style="display:flex;align-items:center;gap:8px;padding:10px 12px;padding-top:calc(10px + env(safe-area-inset-top,0px));background:#1565C0;color:#fff;flex-shrink:0;">'
      + '<button type="button" id="passionInAppGmapClose" style="background:rgba(255,255,255,0.2);border:none;color:#fff;border-radius:8px;padding:8px 12px;font-weight:bold;cursor:pointer;">← 戻る</button>'
      + '<div style="min-width:0;flex:1;">'
      + '<div style="font-weight:bold;font-size:14px;">Googleマップ</div>'
      + '<div id="passionInAppGmapTitle" style="font-size:12px;opacity:.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>'
      + '</div></div>'
      + '<iframe id="passionInAppGmapFrame" title="Googleマップ" style="flex:1;width:100%;border:0;background:#e0e0e0;" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>';
    document.body.appendChild(overlay);
    document.getElementById('passionInAppGmapClose').onclick = function () {
      if (typeof window.closeInAppGoogleMap_ === 'function') window.closeInAppGoogleMap_();
    };
  }
  const title = document.getElementById('passionInAppGmapTitle');
  if (title) title.textContent = label || '';
  const frame = document.getElementById('passionInAppGmapFrame');
  if (frame) {
    frame.src = 'https://maps.google.com/maps?q=' + encodeURIComponent(latN.toFixed(6) + ',' + lngN.toFixed(6)) + '&z=18&hl=ja&output=embed';
  }
  document.documentElement.classList.add('in-app-gmap-open');
  overlay.style.display = 'flex';
};

window.closeInAppGoogleMap_ = function () {
  const overlay = document.getElementById('passionInAppGoogleMap');
  if (overlay) overlay.style.display = 'none';
  const frame = document.getElementById('passionInAppGmapFrame');
  if (frame) frame.src = 'about:blank';
  document.documentElement.classList.remove('in-app-gmap-open');
};

window.openFieldInGoogleMapsFromSchedule_ = function (fieldId) {
  const p = (typeof loadedPolygons !== 'undefined') ? loadedPolygons[fieldId] : null;
  const c = getScheduleFieldCenter_(p);
  if (!c) {
    if (typeof customAlert === 'function') customAlert('この圃場の座標が見つかりません。');
    else alert('この圃場の座標が見つかりません。');
    return;
  }
  window.openInAppGoogleMap_(c.lat, c.lng, p && p.name);
};

window.editFieldGoogleMapsUrlFromSchedule = function (fieldId) {
  const p = (typeof loadedPolygons !== 'undefined') ? loadedPolygons[fieldId] : null;
  if (!p) return;
  let modal = document.getElementById('scheduleMapUrlModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'scheduleMapUrlModal';
    modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(0,0,0,0.65); z-index:250000; justify-content:center; align-items:center; padding:14px; box-sizing:border-box;';
    modal.onclick = function (ev) { if (ev.target === modal) window.closeScheduleMapUrlModal_(); };
    document.body.appendChild(modal);
  }
  const curUrl = String(p.googleMapsUrl || '').trim();
  const escId = String(p.id).replace(/'/g, "\\'");
  const escUrl = curUrl.replace(/"/g, '&quot;');
  const escName = String(p.name || '圃場')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  modal.innerHTML = `
    <div style="background:#fff; width:100%; max-width:420px; border-radius:14px; overflow:hidden; box-shadow:0 8px 28px rgba(0,0,0,0.35); font-family:sans-serif;" onclick="event.stopPropagation()">
      <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 16px; background:#5D4037; color:#fff;">
        <div style="font-weight:bold; font-size:15px;">🔗 共有GoogleマップURL設定</div>
        <button type="button" onclick="closeScheduleMapUrlModal_()" style="background:rgba(255,255,255,0.2); border:none; color:#fff; border-radius:6px; padding:5px 10px; font-weight:bold; cursor:pointer;">✕</button>
      </div>
      <div style="padding:14px 16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">
          <div style="font-weight:bold; font-size:15px; color:#3E2723;">${escName}</div>
          <span id="schedMapUrlStatus" style="font-size:12px; font-weight:bold; color:${curUrl ? '#2E7D32' : '#777'};">${curUrl ? '✅ 登録済' : '未登録'}</span>
        </div>
        <div style="background:#FFF8E1; border:1px solid #FFE082; border-radius:8px; padding:8px 10px; font-size:12px; color:#5D4037; line-height:1.45; margin-bottom:12px;">
          ① <b>「🗺️ Googleマップで開く」</b>で場所を開く<br>
          ② Googleマップで「共有」→「リンクをコピー」<br>
          ③ 戻って<b>「📋 貼付して保存」</b>を押す
        </div>
        <div style="display:flex; gap:8px; margin-bottom:10px;">
          <button type="button" onclick="openFieldInGoogleMapsFromSchedule_('${escId}')" style="flex:1; padding:10px 8px; border:none; border-radius:8px; background:#1565C0; color:#fff; font-weight:bold; font-size:13px; cursor:pointer;">🗺️ Googleマップで開く</button>
          <button type="button" onclick="pasteAndSaveScheduleMapUrl_('${escId}')" style="flex:1; padding:10px 8px; border:none; border-radius:8px; background:#2E7D32; color:#fff; font-weight:bold; font-size:13px; cursor:pointer;">📋 貼付して保存</button>
        </div>
        <div style="display:flex; gap:6px; align-items:center; margin-bottom:12px;">
          <input type="url" id="schedMapUrlInp" value="${escUrl}" placeholder="https://maps.app.goo.gl/..."
            onpaste="setTimeout(() => saveScheduleMapUrlModal_('${escId}'), 80)"
            style="flex:1; padding:9px 10px; border:1px solid #ccc; border-radius:8px; font-size:13px; min-width:0;">
          <button type="button" onclick="saveScheduleMapUrlModal_('${escId}')" style="padding:9px 14px; border:none; border-radius:8px; background:#5D4037; color:#fff; font-weight:bold; font-size:13px; cursor:pointer; white-space:nowrap;">保存</button>
        </div>
        <div style="display:flex; gap:8px; align-items:center; border-top:1px solid #eee; padding-top:10px;">
          <button type="button" onclick="saveAndShareFromScheduleMapUrlModal_('${escId}')" style="flex:1; padding:10px 12px; border:none; border-radius:8px; background:#4CAF50; color:#fff; font-weight:bold; font-size:13px; cursor:pointer;">🐷 この内容で共有する</button>
          <button type="button" onclick="saveScheduleMapUrlModal_('${escId}', '')" style="padding:10px 12px; border:1px solid #ccc; border-radius:8px; background:#fff; color:#666; font-weight:bold; font-size:12px; cursor:pointer;">クリア</button>
        </div>
      </div>
    </div>
  `;
  modal.style.display = 'flex';
};

function executePigManureShareFallback_(fieldId) {
  const p = loadedPolygons[fieldId];
  if (!p) {
    if (typeof customAlert === 'function') customAlert('圃場が見つかりません。');
    else alert('圃場が見つかりません。');
    return;
  }
  let areaA = parseFloat(p.area) || 0;
  if ((!areaA || areaA <= 0) && p.coords && p.coords.length > 2 && google.maps.geometry && google.maps.geometry.spherical) {
    try {
      const latLngs = p.coords.map(pt => new google.maps.LatLng(
        (typeof pt.lat === 'function') ? pt.lat() : pt.lat,
        (typeof pt.lng === 'function') ? pt.lng() : pt.lng
      ));
      areaA = Math.round(google.maps.geometry.spherical.computeArea(latLngs) / 100 * 10) / 10;
    } catch (e) { }
  }
  // 1反 = 10a = 1台
  const trucks = areaA > 0 ? Math.max(1, Math.ceil(areaA / 10)) : 0;
  const areaLabel = areaA > 0 ? `${Math.round(areaA * 10) / 10}a` : '面積未設定';
  const trucksLabel = trucks > 0 ? `${trucks}台` : '台数未設定';
  const name = p.name || '圃場';

  let lat = null, lng = null;
  if (p.marker && typeof p.marker.getPosition === 'function' && p.marker.getPosition()) {
    const pos = p.marker.getPosition();
    lat = pos.lat();
    lng = pos.lng();
  } else if (p.polygon && typeof p.polygon.getPath === 'function') {
    const b = new google.maps.LatLngBounds();
    p.polygon.getPath().forEach(pt => b.extend(pt));
    const c = b.getCenter();
    lat = c.lat();
    lng = c.lng();
  } else if (p.coords && p.coords.length) {
    let latSum = 0, lngSum = 0, n = 0;
    p.coords.forEach(pt => {
      const pla = (typeof pt.lat === 'function') ? pt.lat() : parseFloat(pt.lat);
      const pln = (typeof pt.lng === 'function') ? pt.lng() : parseFloat(pt.lng);
      if (!isNaN(pla) && !isNaN(pln)) { latSum += pla; lngSum += pln; n++; }
    });
    if (n > 0) { lat = latSum / n; lng = lngSum / n; }
  }

  const customMapUrl = String(p.googleMapsUrl || '').trim();
  const mapsUrl = customMapUrl || ((lat != null && lng != null && !isNaN(lat) && !isNaN(lng))
    ? `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`
    : '');
  const coordLabel = (lat != null && lng != null && !isNaN(lat) && !isNaN(lng))
    ? `座標: ${lat.toFixed(6)},${lng.toFixed(6)}`
    : '';
  // 相手にそのまま伝える用：台数メッセージ＋GoogleマップURLをコピー
  const textLines = [
    name,
    `台数: ${trucksLabel}（1反1台）`,
    `面積: ${areaLabel}`
  ];
  if (coordLabel) textLines.push(coordLabel);
  if (mapsUrl) textLines.push(mapsUrl);
  const text = textLines.join('\n');

  const fallbackPrompt = () => prompt('以下をコピーしてください', text);
  const copyThenAlert = () => {
    const shareOpts = { shareTitle: name, shareText: text };
    const openShareFallback = () => {
      if (typeof customAlert === 'function') {
        customAlert('📤 下の「共有」ボタンから相手に送れます。\n\n' + text, shareOpts);
      } else {
        fallbackPrompt();
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        if (typeof customAlert === 'function') {
          customAlert('📋 コピーしました。そのまま相手に貼り付けて送れます。\n\n' + text, shareOpts);
        } else {
          alert('📋 コピーしました\n\n' + text);
        }
      }).catch(openShareFallback);
    } else {
      openShareFallback();
    }
  };
  // 共有シートに url だけ渡すと台数文面が消える端末があるため、コピー優先
  copyThenAlert();
}

if (typeof window.executePigManureShareFromSchedule_ !== 'function') {
  window.executePigManureShareFromSchedule_ = executePigManureShareFallback_;
}

window.sharePigManureRequestFromSchedule = function (fieldId) {
  if (typeof window.openPigManureChoiceModal_ === 'function') {
    return window.openPigManureChoiceModal_(fieldId);
  }
  const p = (typeof loadedPolygons !== 'undefined') ? loadedPolygons[fieldId] : null;
  if (p) {
    const name = p.name || 'この圃場';
    const conds = Array.isArray(p.directDumpConditions)
      ? p.directDumpConditions.map(v => String(v || '').trim()).filter(Boolean)
      : [];
    const has4tDump = conds.some(v => {
      const norm = v.replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
      return norm === '4トン車まで可能' || /4\s*(?:t|ｔ|トン)車まで可能/i.test(norm);
    });
    if (!has4tDump) {
      const condLine = conds.length ? '\n設定されている条件：' + conds.join('、') : '';
      if (!confirm('「' + name + '」は「４トン車まで可能」にチェックが入っていません。' + condLine + '\n豚糞散布の依頼を続けますか？')) return;
    }
  }
  return executePigManureShareFallback_(fieldId);
};

function formatWorkStatusBadgeHtml(t) {
  const code = (t && t.workStatus) || (t && t.isMidWork ? 'running' : ((t && t.dayPlans && t.dayPlans.length) ? 'planned' : 'pending'));
  const label = (t && t.workStatusLabel) || (code === 'running' ? '実行中' : (code === 'planned' ? '予定中' : '未実行'));
  const styles = {
    pending: 'background:#eceff1;color:#546e7a;border:1px solid #cfd8dc;',
    planned: 'background:#e3f2fd;color:#1565c0;border:1px solid #90caf9;',
    running: 'background:#fff3e0;color:#e65100;border:1px solid #ffb74d;'
  };
  const st = styles[code] || styles.pending;
  return '<span class="sched-status-badge" style="' + st + '">' + label + '</span>';
}

function workStatusSortRank(t) {
  const code = (t && t.workStatus) || (t.isMidWork ? 'running' : ((t.dayPlans && t.dayPlans.length) ? 'planned' : 'pending'));
  if (code === 'running') return 0;
  if (code === 'planned') return 1;
  return 2;
}

function formatDayPlansBadgeHtml(t) {
  const plans = (t && Array.isArray(t.dayPlans)) ? t.dayPlans : [];
  if (!plans.length) return '';
  return '<div style="margin-top:5px;">' + plans.map(function (p) {
    const n = String(p.userName || p.userId || '').replace(/</g, '&lt;');
    const ds = String(p.date || '');
    const m = ds.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    const md = m ? (Number(m[2]) + '/' + Number(m[3])) : ds;
    const tm = p.startTime ? (' ' + String(p.startTime).replace(/</g, '&lt;')) : '';
    return '<span class="sched-chip" style="background:#e8eaf6;color:#3949ab;border:1px solid #9fa8da;">👤' + n + ' ' + md + tm + '</span>';
  }).join('') + '</div>';
}

window.formatWorkStatusBadgeHtml = formatWorkStatusBadgeHtml;
window._scheduleViewMode = 'tasks';
window._cropWorkProgressCache = null;

function escHtml_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escAttr_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function getWorkDeptCategoryOptions_(current) {
  const cur = String(current || '').trim();
  const base = (workDeptCategories && workDeptCategories.length)
    ? workDeptCategories.slice()
    : ['運営', '未設定'];
  const set = {};
  base.forEach(function (c) { set[c] = true; });
  if (cur && !set[cur]) base.unshift(cur);
  return base;
}

function buildWorkDeptSelectOptions_(current, prefix) {
  prefix = prefix || '';
  const cur = String(current || '未設定').trim() || '未設定';
  return getWorkDeptCategoryOptions_(cur).map(function (c) {
    return '<option value="' + escAttr_(c) + '"' + (c === cur ? ' selected' : '') + '>' + escHtml_(c) + '</option>';
  }).join('');
}

function buildInlineDeptSelectHtml_(t) {
  if (t.isMidWork || !t.sheetRow) {
    return escHtml_(t.dept || '-');
  }
  const cur = String(t.dept || '未設定').trim() || '未設定';
  return '<select class="sched-dept-select" onchange="changeScheduleRowDept(' + Number(t.sheetRow) + ', this.value)" title="この行の部署を変更">' +
    buildWorkDeptSelectOptions_(cur) + '</select>';
}

window.changeScheduleRowDept = async function (sheetRow, dept) {
  if (!sheetRow || !dept) return;
  try {
    const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
    await callGAS('updateScheduleRowDept', { sheetRow: sheetRow, dept: dept, userName: userName });
    globalSchedules = (globalSchedules || []).map(function (t) {
      if (Number(t.sheetRow) === Number(sheetRow)) return Object.assign({}, t, { dept: dept });
      return t;
    });
    try {
      const cachedStr = localStorage.getItem('passionMapScheduleData');
      if (cachedStr) {
        const cached = JSON.parse(cachedStr);
        cached.activeSchedules = globalSchedules;
        localStorage.setItem('passionMapScheduleData', JSON.stringify(cached));
      }
    } catch (e) { }
    if (typeof updateMapVisuals === 'function') updateMapVisuals();
  } catch (e) {
    alert('部署の変更に失敗しました: ' + (e.message || e));
    if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
  }
};

window.switchWorkDeptSettingsTab_ = function (tab) {
  window._workDeptSettingsTab = tab || 'works';
  const works = document.getElementById('workDeptTabWorks');
  const depts = document.getElementById('workDeptTabDepts');
  const users = document.getElementById('workDeptTabUsers');
  if (works) works.style.display = tab === 'works' ? '' : 'none';
  if (depts) depts.style.display = tab === 'depts' ? '' : 'none';
  if (users) users.style.display = tab === 'users' ? '' : 'none';
  document.querySelectorAll('.work-dept-tab-btn').forEach(function (btn) {
    const on = btn.getAttribute('data-tab') === tab;
    btn.style.background = on ? '#455a64' : '#eee';
    btn.style.color = on ? '#fff' : '#333';
    btn.style.border = on ? 'none' : '1px solid #ccc';
  });
};

window.openWorkDeptSettingsModal = async function () {
  const modal = document.getElementById('workDeptSettingsModal');
  const tbody = document.getElementById('workDeptSettingsTableBody');
  const filterEl = document.getElementById('workDeptSettingsFilter');
  if (!modal || !tbody) return;
  modal.style.display = 'flex';
  if (filterEl) filterEl.value = '';
  switchWorkDeptSettingsTab_('works');
  tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:20px;color:#888;">読み込み中...</td></tr>';
  const deptListEl = document.getElementById('departmentMasterList');
  const userListEl = document.getElementById('userDeptLinkList');
  if (deptListEl) deptListEl.innerHTML = '<div style="text-align:center;color:#888;padding:16px;">読み込み中...</div>';
  if (userListEl) userListEl.innerHTML = '<div style="text-align:center;color:#888;padding:16px;">読み込み中...</div>';
  try {
    const res = await callGAS('getWorkDeptSettings');
    const depts = Array.isArray(res.departments) && res.departments.length
      ? res.departments.slice()
      : (Array.isArray(res.workCategories) ? res.workCategories.slice() : ['運営', '未設定']);
    workDeptCategories = depts;
    window._workDeptCategories = workDeptCategories;
    window._departmentMasterDraft = depts.filter(function (d) { return d && d !== '未設定'; });
    window._workDeptSettingsDraft = (res.rows || []).map(function (r) {
      return {
        workName: r.workName,
        dept: r.dept || '未設定',
        inMaster: !!r.inMaster,
        originalDept: r.dept || '未設定'
      };
    });
    window._userDeptLinkDraft = (res.users || []).map(function (u) {
      return {
        userId: u.userId,
        userName: u.userName || '',
        role: u.role || '作業員',
        dept: u.dept || '未設定',
        originalDept: u.dept || '未設定'
      };
    });
    renderWorkDeptSettingsRows_();
    renderDepartmentMasterList_();
    renderUserDeptLinkList_();
  } catch (e) {
    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:20px;color:#c62828;">読み込み失敗: ' + escHtml_(e.message || e) + '</td></tr>';
    if (deptListEl) deptListEl.innerHTML = '<div style="color:#c62828;padding:12px;">読み込み失敗</div>';
    if (userListEl) userListEl.innerHTML = '<div style="color:#c62828;padding:12px;">読み込み失敗</div>';
  }
};

window.closeWorkDeptSettingsModal = function () {
  const modal = document.getElementById('workDeptSettingsModal');
  if (modal) modal.style.display = 'none';
};

window.filterWorkDeptSettingsRows_ = function () {
  renderWorkDeptSettingsRows_();
};

function renderWorkDeptSettingsRows_() {
  const tbody = document.getElementById('workDeptSettingsTableBody');
  const filterEl = document.getElementById('workDeptSettingsFilter');
  const rows = window._workDeptSettingsDraft || [];
  if (!tbody) return;
  const q = filterEl ? String(filterEl.value || '').trim().toLowerCase() : '';
  const filtered = q ? rows.filter(function (r) {
    return String(r.workName || '').toLowerCase().indexOf(q) >= 0;
  }) : rows;
  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:20px;color:#888;">該当する作業がありません</td></tr>';
    return;
  }
  tbody.innerHTML = filtered.map(function (r) {
    const note = r.inMaster
      ? '<span style="color:#2e7d32;font-size:11px;">作業マスタ</span>'
      : '<span style="color:#ef6c00;font-size:11px;">予定のみ</span>';
    const safeName = escAttr_(r.workName);
    return '<tr data-dept-idx="' + rows.indexOf(r) + '">' +
      '<td style="font-weight:bold;">' + escHtml_(r.workName) + '</td>' +
      '<td><select class="sched-dept-select" style="max-width:160px;" data-work-name="' + safeName + '" onchange="onWorkDeptSettingChange_(this)">' +
      buildWorkDeptSelectOptions_(r.dept) + '</select></td>' +
      '<td>' + note + '</td></tr>';
  }).join('');
}

function renderDepartmentMasterList_() {
  const el = document.getElementById('departmentMasterList');
  if (!el) return;
  const list = window._departmentMasterDraft || [];
  if (!list.length) {
    el.innerHTML = '<div style="text-align:center;color:#888;padding:16px;font-size:13px;">部署がまだありません。上で追加してください。</div>';
    return;
  }
  el.innerHTML = list.map(function (name, idx) {
    const locked = name === '運営';
    return '<div style="display:flex;align-items:center;gap:8px;padding:8px;border-bottom:1px solid #eee;">' +
      '<div style="flex:1;font-weight:bold;font-size:13px;">' + escHtml_(name) +
      (locked ? ' <span style="font-size:11px;color:#888;font-weight:normal;">（システム）</span>' : '') +
      '</div>' +
      (locked ? '' : '<button type="button" onclick="removeDepartmentFromDraft_(' + idx + ')" style="background:#ffebee;color:#c62828;border:1px solid #ef9a9a;border-radius:4px;padding:4px 10px;font-size:12px;cursor:pointer;">削除</button>') +
      '</div>';
  }).join('');
}

function renderUserDeptLinkList_() {
  const el = document.getElementById('userDeptLinkList');
  if (!el) return;
  const users = window._userDeptLinkDraft || [];
  if (!users.length) {
    el.innerHTML = '<div style="text-align:center;color:#888;padding:16px;font-size:13px;">ユーザーがいません</div>';
    return;
  }
  el.innerHTML = users.map(function (u, idx) {
    return '<div style="display:flex;align-items:center;gap:8px;padding:8px;border-bottom:1px solid #eee;flex-wrap:wrap;">' +
      '<div style="flex:1;min-width:120px;">' +
      '<div style="font-weight:bold;font-size:13px;">' + escHtml_(u.userName || u.userId) + '</div>' +
      '<div style="font-size:11px;color:#888;">ID: ' + escHtml_(u.userId) + ' / ' + escHtml_(u.role || '') + '</div>' +
      '</div>' +
      '<select class="sched-dept-select" data-user-idx="' + idx + '" onchange="onUserDeptLinkChange_(this)" style="min-width:140px;">' +
      buildWorkDeptSelectOptions_(u.dept) + '</select>' +
      '</div>';
  }).join('');
}

window.addDepartmentToDraft_ = function () {
  const input = document.getElementById('newDepartmentNameInput');
  const name = input ? String(input.value || '').trim() : '';
  if (!name) {
    alert('部署名を入力してください');
    return;
  }
  if (name === '未設定') {
    alert('「未設定」は予約名のため追加できません');
    return;
  }
  const list = window._departmentMasterDraft || [];
  if (list.indexOf(name) >= 0) {
    alert('同じ部署名が既にあります');
    return;
  }
  list.push(name);
  window._departmentMasterDraft = list;
  workDeptCategories = list.slice();
  if (workDeptCategories.indexOf('未設定') < 0) workDeptCategories.push('未設定');
  window._workDeptCategories = workDeptCategories;
  if (input) input.value = '';
  renderDepartmentMasterList_();
  renderWorkDeptSettingsRows_();
  renderUserDeptLinkList_();
};

window.removeDepartmentFromDraft_ = function (idx) {
  const list = window._departmentMasterDraft || [];
  if (idx < 0 || idx >= list.length) return;
  if (list[idx] === '運営') return;
  if (!confirm('部署「' + list[idx] + '」を一覧から削除しますか？\n（作業・ユーザーに設定済みの値はそのまま残ります）')) return;
  list.splice(idx, 1);
  window._departmentMasterDraft = list;
  workDeptCategories = list.slice();
  if (workDeptCategories.indexOf('未設定') < 0) workDeptCategories.push('未設定');
  window._workDeptCategories = workDeptCategories;
  renderDepartmentMasterList_();
  renderWorkDeptSettingsRows_();
  renderUserDeptLinkList_();
};

window.onUserDeptLinkChange_ = function (sel) {
  const idx = parseInt(sel.getAttribute('data-user-idx'), 10);
  const users = window._userDeptLinkDraft || [];
  if (!users[idx]) return;
  users[idx].dept = sel.value;
};

window.saveDepartmentMaster_ = async function () {
  const btn = document.getElementById('departmentMasterSaveBtn');
  if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
  try {
    const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
    const res = await callGAS('saveDepartmentMaster', {
      departments: window._departmentMasterDraft || [],
      userName: userName
    });
    const depts = (res && res.departments) || (window._departmentMasterDraft || []);
    workDeptCategories = depts.slice();
    window._workDeptCategories = workDeptCategories;
    window._departmentMasterDraft = depts.filter(function (d) { return d && d !== '未設定'; });
    renderDepartmentMasterList_();
    renderWorkDeptSettingsRows_();
    renderUserDeptLinkList_();
    alert('部署マスタを保存しました');
  } catch (e) {
    alert('保存に失敗しました: ' + (e.message || e));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '部署マスタを保存'; }
  }
};

window.saveUserDeptLinks_ = async function () {
  const btn = document.getElementById('userDeptLinkSaveBtn');
  const users = window._userDeptLinkDraft || [];
  const updates = users.filter(function (u) {
    return String(u.dept || '') !== String(u.originalDept || '');
  }).map(function (u) {
    return { userId: u.userId, dept: u.dept };
  });
  if (!updates.length) {
    alert('変更はありません');
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
  try {
    const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
    await callGAS('updateUserDepts', { updates: updates, userName: userName });
    users.forEach(function (u) { u.originalDept = u.dept; });
    alert('ユーザーの部署を保存しました（' + updates.length + '件）');
  } catch (e) {
    alert('保存に失敗しました: ' + (e.message || e));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'ユーザー部署を保存'; }
  }
};

window.onWorkDeptSettingChange_ = function (sel) {
  const name = sel.getAttribute('data-work-name');
  const val = sel.value;
  const rows = window._workDeptSettingsDraft || [];
  rows.forEach(function (r) {
    if (String(r.workName) === String(name)) r.dept = val;
  });
};

window.saveWorkDeptSettings_ = async function () {
  const btn = document.getElementById('workDeptSettingsSaveBtn');
  const rows = window._workDeptSettingsDraft || [];
  const updates = rows.filter(function (r) {
    return String(r.dept || '') !== String(r.originalDept || '');
  }).map(function (r) {
    return { workName: r.workName, dept: r.dept };
  });
  if (!updates.length) {
    closeWorkDeptSettingsModal();
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
  try {
    const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
    await callGAS('updateWorkDeptSettings', {
      updates: updates,
      syncScheduleRows: true,
      userName: userName
    });
    closeWorkDeptSettingsModal();
    const data = await callGAS('getScheduleData');
    if (data) {
      localStorage.setItem('passionMapScheduleData', JSON.stringify(data));
      globalSchedules = data.activeSchedules || [];
      if (Array.isArray(data.departments) && data.departments.length) {
        workDeptCategories = data.departments.slice();
      }
      if (typeof updateMapVisuals === 'function') updateMapVisuals();
    }
    if (document.getElementById('scheduleModal') && document.getElementById('scheduleModal').style.display === 'flex') {
      if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
    }
  } catch (e) {
    alert('保存に失敗しました: ' + (e.message || e));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '保存する'; }
  }
};

function buildScheduleRowKey_(t) {
  if (!t) return '';
  if (t.isMidWork && t.recordId) return 'mid:' + String(t.recordId);
  if (t.scheduleKey) return 'key:' + String(t.scheduleKey);
  if (t.sheetRow) return 'row:' + String(t.sheetRow);
  return 'wf:' + String(t.workName || '') + '|' + String(t.fieldName || '') + '|' + String(t.cropName || '');
}
window.buildScheduleRowKey_ = buildScheduleRowKey_;

function scheduleItemToCompletePayload_(t) {
  return {
    sheetRow: Number(t.sheetRow) || 0,
    scheduleKey: t.scheduleKey || '',
    workName: t.workName || '',
    fieldName: t.fieldName || '',
    cropName: t.cropName || '',
    isMidWork: !!t.isMidWork,
    polyId: t.polyId || '',
    recordId: t.recordId || ''
  };
}

function updateSchedBulkSelectionUi_() {
  const count = (window._schedSelectedKeys && window._schedSelectedKeys.size) || 0;
  const countEl = document.getElementById('schedSelectedCount');
  const btn = document.getElementById('schedBulkCompleteBtn');
  if (countEl) countEl.textContent = String(count);
  if (btn) {
    btn.disabled = count <= 0;
    btn.style.opacity = count > 0 ? '1' : '0.55';
  }
  const visibleKeys = (window._schedTableRows || []).map(buildScheduleRowKey_);
  const allSelected = visibleKeys.length > 0 && visibleKeys.every(function (k) {
    return window._schedSelectedKeys.has(k);
  });
  const head = document.getElementById('schedSelectAllHead');
  const bar = document.getElementById('schedSelectAll');
  if (head) head.checked = allSelected;
  if (bar) bar.checked = allSelected;
}

window.toggleSchedRowSelect_ = function (key, checked) {
  if (!window._schedSelectedKeys) window._schedSelectedKeys = new Set();
  if (checked) window._schedSelectedKeys.add(key);
  else window._schedSelectedKeys.delete(key);
  updateSchedBulkSelectionUi_();
};

window.toggleSchedSelectAll_ = function (checked) {
  if (!window._schedSelectedKeys) window._schedSelectedKeys = new Set();
  (window._schedTableRows || []).forEach(function (t) {
    const key = buildScheduleRowKey_(t);
    if (checked) window._schedSelectedKeys.add(key);
    else window._schedSelectedKeys.delete(key);
  });
  document.querySelectorAll('.sched-row-check').forEach(function (el) {
    el.checked = !!checked;
  });
  const head = document.getElementById('schedSelectAllHead');
  const bar = document.getElementById('schedSelectAll');
  if (head) head.checked = !!checked;
  if (bar) bar.checked = !!checked;
  updateSchedBulkSelectionUi_();
};

function persistScheduleDataCache_() {
  try {
    const cachedStr = localStorage.getItem('passionMapScheduleData');
    if (!cachedStr) {
      localStorage.setItem('passionMapScheduleData', JSON.stringify({ activeSchedules: globalSchedules || [] }));
      return;
    }
    const cached = JSON.parse(cachedStr);
    cached.activeSchedules = globalSchedules || [];
    localStorage.setItem('passionMapScheduleData', JSON.stringify(cached));
  } catch (e) { }
}

function showSchedSyncStatus_(text, kind, opts) {
  const el = document.getElementById('schedSyncStatus');
  if (!el) return;
  opts = opts || {};
  el.classList.remove('is-error', 'is-ok');
  if (kind === 'error') el.classList.add('is-error');
  if (kind === 'ok') el.classList.add('is-ok');
  el.innerHTML = '';
  if (!text && !opts.undo) {
    el.style.display = 'none';
    return;
  }
  const label = document.createElement('span');
  label.textContent = text || '';
  el.appendChild(label);
  if (opts.undo) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sched-undo-btn';
    btn.textContent = '↩ 元に戻す';
    btn.onclick = function (ev) {
      if (ev) ev.stopPropagation();
      undoLastScheduleComplete_();
    };
    el.appendChild(btn);
  }
  el.style.display = 'inline-flex';
}

function hideSchedSyncStatusSoon_(ms) {
  const token = String(Date.now());
  window._schedSyncHideToken = token;
  setTimeout(function () {
    if (window._schedSyncHideToken !== token) return;
    const el = document.getElementById('schedSyncStatus');
    if (!el) return;
    // 元に戻す付きのバナーは自動では消さない（押しやすく残す）
    if (el.querySelector('.sched-undo-btn')) return;
    el.style.display = 'none';
    el.textContent = '';
    el.classList.remove('is-error', 'is-ok');
  }, ms || 2500);
}

function pushScheduleCompleteUndo_(items, removedRows) {
  if (!window._schedUndoStack) window._schedUndoStack = [];
  window._schedUndoStack.push({
    id: Date.now(),
    items: (items || []).map(function (it) { return Object.assign({}, it); }),
    removedRows: (removedRows || []).map(function (r) { return Object.assign({}, r); }),
    at: Date.now()
  });
  while (window._schedUndoStack.length > 5) window._schedUndoStack.shift();
}

function refreshScheduleListAfterMutation_() {
  if (typeof updateMapVisuals === 'function') updateMapVisuals();
  if (document.getElementById('scheduleModal') && document.getElementById('scheduleModal').style.display === 'flex') {
    if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
    else if (window._scheduleViewMode === 'gantt') renderScheduleGantt_();
    else switchScheduleView(window._scheduleViewMode || 'tasks');
  }
  updateSchedBulkSelectionUi_();
}

window.undoLastScheduleComplete_ = async function () {
  if (window._schedUndoBusy) return;
  const stack = window._schedUndoStack || [];
  if (!stack.length) {
    alert('取り消せる完了操作がありません');
    return;
  }
  const batch = stack.pop();
  const items = batch.items || [];
  if (!items.length) return;
  if (!confirm(items.length + '件の完了を元に戻しますか？')) {
    stack.push(batch);
    return;
  }

  window._schedUndoBusy = true;
  showSchedSyncStatus_('☁ 完了を取り消しています…（' + items.length + '件）');

  // 表示はすぐ戻す
  const restored = (batch.removedRows || []).slice();
  if (restored.length) {
    const existingKeys = new Set((globalSchedules || []).map(buildScheduleRowKey_));
    restored.forEach(function (row) {
      const k = buildScheduleRowKey_(row);
      if (!existingKeys.has(k)) {
        globalSchedules = (globalSchedules || []).concat([row]);
        existingKeys.add(k);
      }
    });
    persistScheduleDataCache_();
    refreshScheduleListAfterMutation_();
  }

  try {
    const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
    let failed = [];
    if (items.length === 1) {
      await callGAS('undoCompleteWorkSchedule', Object.assign({}, items[0], { userName: userName }));
    } else {
      const res = await callGAS('bulkUndoCompleteWorkSchedule', { items: items, userName: userName });
      failed = (res && res.failed) || [];
    }
    const data = await callGAS('getScheduleData');
    if (data) {
      localStorage.setItem('passionMapScheduleData', JSON.stringify(data));
      globalSchedules = data.activeSchedules || [];
      if (Array.isArray(data.departments) && data.departments.length) {
        workDeptCategories = data.departments.slice();
      }
    }
    refreshScheduleListAfterMutation_();
    if (failed.length) {
      showSchedSyncStatus_('⚠ 一部の取消に失敗（' + failed.length + '件）', 'error');
      alert('一部の完了取消に失敗しました（' + failed.length + '件）');
      hideSchedSyncStatusSoon_(4000);
    } else {
      showSchedSyncStatus_('✓ 完了を取り消しました（' + items.length + '件）', 'ok');
      hideSchedSyncStatusSoon_(2200);
    }
  } catch (e) {
    showSchedSyncStatus_('取消に失敗しました', 'error');
    alert('完了の取消に失敗しました: ' + (e.message || e));
    try {
      const data = await callGAS('getScheduleData');
      if (data) {
        localStorage.setItem('passionMapScheduleData', JSON.stringify(data));
        globalSchedules = data.activeSchedules || [];
        refreshScheduleListAfterMutation_();
      }
    } catch (e2) { }
    hideSchedSyncStatusSoon_(4000);
  } finally {
    window._schedUndoBusy = false;
  }
};

function removeSchedulesByKeysOptimistic_(keySet) {
  if (!keySet || !keySet.size) return;
  globalSchedules = (globalSchedules || []).filter(function (t) {
    return !keySet.has(buildScheduleRowKey_(t));
  });
  persistScheduleDataCache_();
}

window.bulkCompleteSelectedSchedules_ = async function () {
  if (window._schedCompleteBusy) return;
  const selected = (window._schedTableRows || []).filter(function (t) {
    return window._schedSelectedKeys && window._schedSelectedKeys.has(buildScheduleRowKey_(t));
  });
  if (!selected.length) return;
  const preview = selected.slice(0, 5).map(function (t) {
    return '・' + String(t.workName || '') + (t.fieldName ? ('（' + t.fieldName + '）') : '');
  }).join('\n');
  const more = selected.length > 5 ? ('\n…他 ' + (selected.length - 5) + ' 件') : '';
  if (!confirm(selected.length + '件の作業をまとめて完了にしますか？\n\n' + preview + more)) return;

  const keySet = new Set(selected.map(buildScheduleRowKey_));
  const snapshot = (globalSchedules || []).slice();
  const removedRows = selected.map(function (t) { return Object.assign({}, t); });
  const items = selected.map(scheduleItemToCompletePayload_);
  const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
  const count = items.length;

  // 表示はすぐ完了扱いにし、同期は裏で進める
  window._schedCompleteBusy = true;
  pushScheduleCompleteUndo_(items, removedRows);
  removeSchedulesByKeysOptimistic_(keySet);
  window._schedSelectedKeys = new Set();
  if (typeof updateMapVisuals === 'function') updateMapVisuals();
  if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
  updateSchedBulkSelectionUi_();
  showSchedSyncStatus_('☁ 完了を同期中…（' + count + '件）', null, { undo: true });

  try {
    const res = await callGAS('bulkCompleteWorkSchedule', { items: items, userName: userName });
    const failed = (res && res.failed) || [];
    const data = await callGAS('getScheduleData');
    if (data) {
      localStorage.setItem('passionMapScheduleData', JSON.stringify(data));
      globalSchedules = data.activeSchedules || [];
      if (Array.isArray(data.departments) && data.departments.length) {
        workDeptCategories = data.departments.slice();
      } else if (Array.isArray(data.workCategories) && data.workCategories.length) {
        workDeptCategories = data.workCategories.slice();
      }
      if (typeof updateMapVisuals === 'function') updateMapVisuals();
    }
    if (document.getElementById('scheduleModal') && document.getElementById('scheduleModal').style.display === 'flex') {
      if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
      else switchScheduleView(window._scheduleViewMode || 'tasks');
    }
    if (failed.length) {
      showSchedSyncStatus_('⚠ 一部失敗（' + failed.length + '/' + count + '件）', 'error', { undo: true });
      const msg = failed.slice(0, 3).map(function (f) {
        return (f.workName || '作業') + ': ' + (f.message || '失敗');
      }).join('\n');
      alert('一部の完了に失敗しました（' + failed.length + '件）\n' + msg + '\n\n失敗分は一覧に戻している場合があります。');
    } else {
      showSchedSyncStatus_('✓ 同期完了（' + count + '件）', 'ok', { undo: true });
    }
  } catch (e) {
    if (window._schedUndoStack && window._schedUndoStack.length) window._schedUndoStack.pop();
    globalSchedules = snapshot;
    persistScheduleDataCache_();
    if (typeof updateMapVisuals === 'function') updateMapVisuals();
    if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
    showSchedSyncStatus_('同期失敗 — 一覧を戻しました', 'error');
    alert('一括完了に失敗しました: ' + (e.message || e));
    hideSchedSyncStatusSoon_(4000);
  } finally {
    window._schedCompleteBusy = false;
    updateSchedBulkSelectionUi_();
  }
};

function formatCropWorkCountCell_(row) {
  const done = Number(row.completedWorks) || 0;
  const total = Number(row.totalWorks) || 0;
  if (!total) return '<span style="color:#888;">—</span>';
  return escHtml_(done + ' / ' + total);
}

function formatProgressStatusCell_(row) {
  const label = escHtml_(row.statusLabel || '');
  const cls = (row.stageCode === 'all_done') ? 'progress-stage-all_done' : 'progress-stage-pending';
  return '<span class="' + cls + '">' + label + '</span>';
}

window.switchScheduleView = function (mode) {
  mode = mode || 'tasks';
  // 依頼作業タブは廃止。誤って指定された場合は作業一覧へ
  if (mode === 'outsource') mode = 'tasks';
  window._scheduleViewMode = mode;
  ['tasks', 'gantt', 'harvest', 'field', 'tag'].forEach(function (m) {
    const tabId = (m === 'tasks') ? 'schedTabTasks'
      : (m === 'gantt') ? 'schedTabGantt'
        : (m === 'harvest') ? 'schedTabHarvest'
          : (m === 'field') ? 'schedTabField'
            : 'schedTabTag';
    const tab = document.getElementById(tabId);
    if (tab) tab.classList.toggle('active', m === mode);
  });
  const tasksEl = document.getElementById('scheduleViewTasks');
  const ganttEl = document.getElementById('scheduleViewGantt');
  const harvestEl = document.getElementById('scheduleViewHarvest');
  const fieldEl = document.getElementById('scheduleViewFieldProgress');
  const tagEl = document.getElementById('scheduleViewTagProgress');
  if (tasksEl) tasksEl.style.display = (mode === 'tasks') ? 'block' : 'none';
  if (ganttEl) ganttEl.style.display = (mode === 'gantt') ? 'block' : 'none';
  if (harvestEl) harvestEl.style.display = (mode === 'harvest') ? 'block' : 'none';
  if (fieldEl) fieldEl.style.display = (mode === 'field') ? 'block' : 'none';
  if (tagEl) tagEl.style.display = (mode === 'tag') ? 'block' : 'none';
  const bulkBar = document.getElementById('scheduleBulkBar');
  if (bulkBar) bulkBar.style.display = (mode === 'tasks') ? 'flex' : 'none';
  const addBtn = document.getElementById('scheduleHeaderAddBtn');
  if (addBtn) {
    addBtn.textContent = mode === 'gantt' ? '＋新規追加' : '＋作業';
    addBtn.style.background = mode === 'gantt' ? '#1565c0' : '#2e7d32';
  }
  const titleEl = document.getElementById('tableDeptName');
  if (titleEl) {
    if (mode === 'harvest') titleEl.textContent = '収穫中の畑';
    else if (mode === 'field') titleEl.textContent = '圃場別進捗';
    else if (mode === 'tag') titleEl.textContent = 'TAG別進捗';
    else if (mode === 'gantt') titleEl.textContent = 'ガント（前後5日）';
    else titleEl.textContent = currentDept;
  }
  if (typeof window.renderScheduleVehicleReserveBanner_ === 'function') {
    window.renderScheduleVehicleReserveBanner_();
  }
  if (mode === 'tasks') {
    renderScheduleTasksTable_();
  } else if (mode === 'gantt') {
    renderScheduleGantt_();
  } else if (mode === 'harvest') {
    loadHarvestingFieldsView_();
  } else {
    loadCropWorkProgressView_(mode);
  }
};

function formatHarvestYmdShort_(ymd) {
  if (!ymd) return '—';
  const m = String(ymd).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return Number(m[2]) + '/' + Number(m[3]);
  return escHtml_(ymd);
}

function formatHarvestStatusCell_(row) {
  if (row.almostDone) {
    return '<span class="harvest-status-almost">そろそろ終わり</span>';
  }
  return '<span class="harvest-status-active">収穫中</span>';
}

function formatHarvestPlanCell_(row) {
  if (!row.harvestLabel && !row.harvestEnd) return '—';
  let html = escHtml_(row.harvestLabel || '');
  if (row.harvestStart || row.harvestEnd) {
    html += '<div style="font-size:11px;color:#666;margin-top:2px;">'
      + formatHarvestYmdShort_(row.harvestStart) + '〜' + formatHarvestYmdShort_(row.harvestEnd)
      + '</div>';
  }
  if (row.tag) {
    html += '<div style="font-size:11px;color:#e91e63;font-weight:bold;margin-top:2px;">TAG: '
      + escHtml_(row.tag) + '</div>';
  }
  return html || '—';
}

function buildHarvestRowHtml_(row, noteText) {
  const cropCell = escHtml_(row.cropName || '—')
    + (row.variety ? '<div style="font-size:11px;color:#1565c0;">' + escHtml_(row.variety) + '</div>' : '');
  return '<tr' + (row.almostDone ? ' style="background:#fff8e1;"' : '') + '>' +
    '<td>' + escHtml_(row.fieldName || '—') + '</td>' +
    '<td>' + cropCell + '</td>' +
    '<td>' + formatHarvestStatusCell_(row) + '</td>' +
    '<td>' + formatHarvestYmdShort_(row.firstHarvestYmd) + '</td>' +
    '<td>' + formatHarvestYmdShort_(row.lastHarvestYmd) + '</td>' +
    '<td>' + formatHarvestPlanCell_(row) + '</td>' +
    '<td style="font-size:12px;color:#555;">' + escHtml_(noteText || '—') + '</td>' +
    '</tr>';
}

async function loadHarvestingFieldsView_() {
  const almostBody = document.getElementById('harvestAlmostTableBody');
  const allBody = document.getElementById('harvestAllTableBody');
  if (!almostBody || !allBody) return;
  almostBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:16px;color:#888;">読み込み中...</td></tr>';
  allBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:16px;color:#888;">読み込み中...</td></tr>';
  try {
    const today = (typeof formatLocalYmd_ === 'function')
      ? formatLocalYmd_(new Date())
      : (function () {
        const d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      })();
    const res = await callGAS('getHarvestingFieldsSummary', { today: today });
    window._harvestingFieldsCache = res || null;
    renderHarvestingFieldsTables_(res);
  } catch (e) {
    const msg = '読み込み失敗: ' + escHtml_(e.message || e);
    almostBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:16px;color:#c62828;">' + msg + '</td></tr>';
    allBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:16px;color:#c62828;">' + msg + '</td></tr>';
  }
}

function renderHarvestingFieldsTables_(res) {
  const almost = (res && res.almostDone) || [];
  const all = (res && res.harvesting) || [];
  const almostBody = document.getElementById('harvestAlmostTableBody');
  const allBody = document.getElementById('harvestAllTableBody');
  const almostCount = document.getElementById('harvestAlmostCount');
  const allCount = document.getElementById('harvestAllCount');
  if (almostCount) almostCount.textContent = String(almost.length);
  if (allCount) allCount.textContent = String(all.length);

  if (almostBody) {
    if (!almost.length) {
      almostBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:14px;color:#888;">該当する畑はありません</td></tr>';
    } else {
      almostBody.innerHTML = almost.map(function (row) {
        const note = (row.almostReasons && row.almostReasons.length)
          ? row.almostReasons.join('／')
          : '終盤';
        return buildHarvestRowHtml_(row, note);
      }).join('');
    }
  }
  if (allBody) {
    if (!all.length) {
      allBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:14px;color:#888;">現在、収穫中の畑はありません</td></tr>';
    } else {
      allBody.innerHTML = all.map(function (row) {
        let note = '';
        if (row.almostDone && row.almostReasons && row.almostReasons.length) {
          note = row.almostReasons.join('／');
        } else if (row.daysSinceFirst != null) {
          note = '開始から' + row.daysSinceFirst + '日';
        } else if (row.lastProgress) {
          note = row.lastProgress;
        }
        return buildHarvestRowHtml_(row, note);
      }).join('');
    }
  }
}

async function loadCropWorkProgressView_(mode) {
  const tbody = document.getElementById(mode === 'field' ? 'fieldProgressTableBody' : 'tagProgressTableBody');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:20px;color:#888;">読み込み中...</td></tr>';
  try {
    const year = String(new Date().getFullYear());
    const res = await callGAS('getCropWorkProgressSummary', { year: year });
    window._cropWorkProgressCache = res || null;
    renderCropWorkProgressTables_(res);
  } catch (e) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:20px;color:#c62828;">読み込み失敗: ' + escHtml_(e.message || e) + '</td></tr>';
  }
}

function renderCropWorkProgressTables_(res) {
  const byField = (res && res.byField) || [];
  const byTag = (res && res.byTag) || [];
  const fieldBody = document.getElementById('fieldProgressTableBody');
  const tagBody = document.getElementById('tagProgressTableBody');
  if (fieldBody) {
    if (!byField.length) {
      fieldBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:20px;color:#888;">実行済み栽培計画がありません</td></tr>';
    } else {
      fieldBody.innerHTML = byField.map(function (row) {
        return '<tr>' +
          '<td>' + escHtml_(row.fieldName) + '</td>' +
          '<td>' + escHtml_(row.crop) + '</td>' +
          '<td>' + escHtml_(row.variety || '—') + '</td>' +
          '<td>' + escHtml_(row.tag || '—') + '</td>' +
          '<td>' + formatProgressStatusCell_(row) + '</td>' +
          '<td>' + escHtml_(row.nextLabel || '—') + '</td>' +
          '<td>' + formatCropWorkCountCell_(row) + '</td>' +
          '</tr>';
      }).join('');
    }
  }
  if (tagBody) {
    if (!byTag.length) {
      tagBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:20px;color:#888;">実行済み栽培計画がありません</td></tr>';
    } else {
      tagBody.innerHTML = byTag.map(function (row) {
        return '<tr>' +
          '<td>' + escHtml_(row.tag || '—') + '</td>' +
          '<td>' + escHtml_(row.crop) + '</td>' +
          '<td>' + escHtml_(row.variety || '—') + '</td>' +
          '<td>' + escHtml_(row.fieldNames || '—') + '</td>' +
          '<td>' + formatProgressStatusCell_(row) + '</td>' +
          '<td>' + escHtml_(row.nextLabel || '—') + '</td>' +
          '<td>' + formatCropWorkCountCell_(row) + '</td>' +
          '</tr>';
      }).join('');
    }
  }
}

window.setScheduleListFilter_ = function (mode) {
  scheduleListFilter = (mode === 'fieldWork' || mode === 'cultHistory') ? mode : 'all';
  const allBtn = document.getElementById('schedFilterAll');
  const fwBtn = document.getElementById('schedFilterFieldWork');
  const chBtn = document.getElementById('schedFilterCultHistory');
  if (allBtn) allBtn.classList.toggle('active', scheduleListFilter === 'all');
  if (fwBtn) fwBtn.classList.toggle('active', scheduleListFilter === 'fieldWork');
  if (chBtn) chBtn.classList.toggle('active', scheduleListFilter === 'cultHistory');
  if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
};

function syncScheduleColumnFilterUi_() {
  const nameChip = document.getElementById('schedWorkNameFilterChip');
  const nameText = document.getElementById('schedWorkNameFilterChipText');
  const nameTh = document.querySelector('#scheduleTable th.sched-workname-filter-th');
  const nameOn = !!scheduleWorkNameFilter;
  if (nameChip) nameChip.style.display = nameOn ? 'inline-flex' : 'none';
  if (nameText) nameText.textContent = scheduleWorkNameFilter || '';
  if (nameTh) nameTh.classList.toggle('is-filtered', nameOn);

  const deptChip = document.getElementById('schedDeptFilterChip');
  const deptText = document.getElementById('schedDeptFilterChipText');
  const deptTh = document.querySelector('#scheduleTable th.sched-dept-filter-th');
  const deptOn = !!scheduleDeptFilter;
  if (deptChip) deptChip.style.display = deptOn ? 'inline-flex' : 'none';
  if (deptText) deptText.textContent = scheduleDeptFilter || '';
  if (deptTh) deptTh.classList.toggle('is-filtered', deptOn);
}

function getScheduleBaseListForColumnFilter_() {
  let list = currentDept === 'すべて' ? (globalSchedules || []).slice() : (globalSchedules || []).filter(function (t) {
    return t.dept === currentDept;
  });
  if (scheduleListFilter === 'fieldWork') {
    list = list.filter(function (t) { return t.cpKind === 'work'; });
  } else if (scheduleListFilter === 'cultHistory') {
    list = list.filter(function (t) { return !!t.isCultivationHistory; });
  }
  return list;
}

function getScheduleWorkNameCandidates_() {
  let list = getScheduleBaseListForColumnFilter_();
  if (scheduleDeptFilter) {
    list = list.filter(function (t) {
      return String(t.dept || '').trim() === scheduleDeptFilter;
    });
  }
  const names = [];
  const seen = {};
  list.forEach(function (t) {
    const n = String(t.workName || '').trim();
    if (!n || seen[n]) return;
    seen[n] = true;
    names.push(n);
  });
  names.sort(function (a, b) { return a.localeCompare(b, 'ja'); });
  return names;
}

function getScheduleDeptCandidates_() {
  let list = getScheduleBaseListForColumnFilter_();
  if (scheduleWorkNameFilter) {
    list = list.filter(function (t) {
      return String(t.workName || '').trim() === scheduleWorkNameFilter;
    });
  }
  const names = [];
  const seen = {};
  list.forEach(function (t) {
    const n = String(t.dept || '').trim() || '未設定';
    if (seen[n]) return;
    seen[n] = true;
    names.push(n);
  });
  names.sort(function (a, b) { return a.localeCompare(b, 'ja'); });
  return names;
}

function ensureScheduleColumnFilterPop_() {
  let pop = document.getElementById('schedColumnFilterPop');
  if (pop) return pop;
  pop = document.createElement('div');
  pop.id = 'schedColumnFilterPop';
  pop.className = 'sched-column-filter-pop';
  document.body.appendChild(pop);
  document.addEventListener('click', function (ev) {
    const p = document.getElementById('schedColumnFilterPop');
    if (!p || p.style.display === 'none') return;
    if (p.contains(ev.target)) return;
    if (ev.target && ev.target.closest && (
      ev.target.closest('.sched-workname-filter-th') ||
      ev.target.closest('.sched-dept-filter-th')
    )) return;
    p.style.display = 'none';
  });
  return pop;
}

function positionScheduleColumnFilterPop_(pop, th) {
  const rect = th ? th.getBoundingClientRect() : { left: 16, bottom: 80 };
  pop.style.display = 'block';
  pop.style.left = Math.min(Math.max(8, rect.left), window.innerWidth - 240) + 'px';
  pop.style.top = (rect.bottom + 4) + 'px';
}

window.openScheduleWorkNameFilter_ = function (ev) {
  if (ev) {
    ev.preventDefault();
    ev.stopPropagation();
  }
  const pop = ensureScheduleColumnFilterPop_();
  const names = getScheduleWorkNameCandidates_();
  let html = '<div class="sched-filter-pop-title">作業名で絞り込み</div>';
  html += '<button type="button" class="wnf-item wnf-clear" onclick="setScheduleWorkNameFilter_(\'\')">すべて表示</button>';
  if (!names.length) {
    html += '<div class="sched-filter-pop-empty">表示できる作業がありません</div>';
  } else {
    html += names.map(function (n) {
      const active = n === scheduleWorkNameFilter ? ' is-active' : '';
      return '<button type="button" class="wnf-item' + active + '" onclick="setScheduleWorkNameFilter_(this.getAttribute(\'data-name\'))" data-name="' +
        escAttr_(n) + '">' + escHtml_(n) + '</button>';
    }).join('');
  }
  pop.innerHTML = html;
  positionScheduleColumnFilterPop_(pop, document.querySelector('#scheduleTable th.sched-workname-filter-th'));
};

window.openScheduleDeptFilter_ = function (ev) {
  if (ev) {
    ev.preventDefault();
    ev.stopPropagation();
  }
  const pop = ensureScheduleColumnFilterPop_();
  const names = getScheduleDeptCandidates_();
  let html = '<div class="sched-filter-pop-title">部署で絞り込み</div>';
  html += '<button type="button" class="wnf-item wnf-clear" onclick="setScheduleDeptFilter_(\'\')">すべて表示</button>';
  if (!names.length) {
    html += '<div class="sched-filter-pop-empty">表示できる部署がありません</div>';
  } else {
    html += names.map(function (n) {
      const active = n === scheduleDeptFilter ? ' is-active' : '';
      return '<button type="button" class="wnf-item' + active + '" onclick="setScheduleDeptFilter_(this.getAttribute(\'data-name\'))" data-name="' +
        escAttr_(n) + '">' + escHtml_(n) + '</button>';
    }).join('');
  }
  pop.innerHTML = html;
  positionScheduleColumnFilterPop_(pop, document.querySelector('#scheduleTable th.sched-dept-filter-th'));
};

window.setScheduleWorkNameFilter_ = function (name) {
  scheduleWorkNameFilter = String(name || '').trim();
  const pop = document.getElementById('schedColumnFilterPop') || document.getElementById('schedWorkNameFilterPop');
  if (pop) pop.style.display = 'none';
  syncScheduleColumnFilterUi_();
  if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
};

window.clearScheduleWorkNameFilter_ = function () {
  setScheduleWorkNameFilter_('');
};

window.setScheduleDeptFilter_ = function (name) {
  scheduleDeptFilter = String(name || '').trim();
  const pop = document.getElementById('schedColumnFilterPop');
  if (pop) pop.style.display = 'none';
  syncScheduleColumnFilterUi_();
  if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
};

window.clearScheduleDeptFilter_ = function () {
  setScheduleDeptFilter_('');
};

function parseSchedDateSortKey_(v) {
  if (v == null || v === '' || v === '-') return null;
  const s = String(v).trim();
  let m = s.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
  if (m) {
    const y = new Date().getFullYear();
    return Date.UTC(y, Number(m[1]) - 1, Number(m[2]));
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.getTime();
}

function scheduleRowDateValue_(t, key) {
  if (!t) return null;
  if (key === 'deadline') return parseSchedDateSortKey_(t.deadline);
  // 予定日: 途中作業は作業日を使う
  if (t.isMidWork) return parseSchedDateSortKey_(t.workDate || t.schedDate || t.workDateYmd);
  return parseSchedDateSortKey_(t.schedDate || t.workDate);
}

function scheduleRowTextValue_(t, key) {
  if (!t) return '';
  if (key === 'workName') return String(t.workName || '');
  if (key === 'fieldName') return String(t.fieldName || '');
  if (key === 'cropName') return String(t.cropName || '');
  if (key === 'dept') return String(t.dept || '');
  return '';
}

function compareScheduleRows_(a, b, key, dir) {
  const mul = dir === 'desc' ? -1 : 1;
  if (key === 'status') {
    const ra = workStatusSortRank(a);
    const rb = workStatusSortRank(b);
    if (ra !== rb) return (ra - rb) * mul;
    // 同ステータス内は期限が近い順を維持
    const da = scheduleRowDateValue_(a, 'deadline');
    const db = scheduleRowDateValue_(b, 'deadline');
    if (da == null && db == null) return 0;
    if (da == null) return 1;
    if (db == null) return -1;
    return da - db;
  }
  if (key === 'deadline' || key === 'schedDate') {
    const da = scheduleRowDateValue_(a, key);
    const db = scheduleRowDateValue_(b, key);
    if (da == null && db == null) return 0;
    if (da == null) return 1;
    if (db == null) return -1;
    if (da !== db) return (da - db) * mul;
    return workStatusSortRank(a) - workStatusSortRank(b);
  }
  const ta = scheduleRowTextValue_(a, key);
  const tb = scheduleRowTextValue_(b, key);
  const cmp = String(ta).localeCompare(String(tb), 'ja');
  if (cmp !== 0) return cmp * mul;
  return workStatusSortRank(a) - workStatusSortRank(b);
}

function persistScheduleSort_() {
  try {
    localStorage.setItem('passionMapScheduleSort', scheduleSortKey + ':' + scheduleSortDir);
  } catch (e) { }
}

function syncScheduleSortUi_() {
  const sel = document.getElementById('schedSortSelect');
  if (sel) {
    const val = scheduleSortKey + ':' + scheduleSortDir;
    const has = Array.from(sel.options).some(function (o) { return o.value === val; });
    if (has) sel.value = val;
    else if (scheduleSortKey === 'status') sel.value = 'status:asc';
    else sel.value = scheduleSortKey + ':asc';
  }
  document.querySelectorAll('#scheduleTable th.sched-sortable').forEach(function (th) {
    const key = th.getAttribute('data-sort-key');
    const active = key === scheduleSortKey;
    th.classList.toggle('is-active', active);
  });
  document.querySelectorAll('#scheduleTable .sched-sort-ind').forEach(function (el) {
    const key = el.getAttribute('data-for');
    if (key === scheduleSortKey) {
      el.textContent = scheduleSortDir === 'desc' ? '▼' : '▲';
    } else {
      el.textContent = '';
    }
  });
}

window.setScheduleSortFromSelect_ = function (value) {
  const parts = String(value || 'status:asc').split(':');
  scheduleSortKey = parts[0] || 'status';
  scheduleSortDir = parts[1] === 'desc' ? 'desc' : 'asc';
  persistScheduleSort_();
  if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
};

window.toggleScheduleSort_ = function (key) {
  key = String(key || '').trim();
  if (!key) return;
  if (scheduleSortKey === key) {
    scheduleSortDir = scheduleSortDir === 'asc' ? 'desc' : 'asc';
  } else {
    scheduleSortKey = key;
    scheduleSortDir = (key === 'status' || key === 'deadline' || key === 'schedDate') ? 'asc' : 'asc';
  }
  persistScheduleSort_();
  if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
};

function renderScheduleTasksTable_() {
  const tbody = document.getElementById('scheduleTableBody');
  if (!tbody) return;
  if (window._scheduleViewMode === 'tasks') {
    document.getElementById('tableDeptName').innerText = currentDept;
  }
  syncScheduleSortUi_();
  syncScheduleColumnFilterUi_();

  let filteredSchedules = currentDept === 'すべて' ? globalSchedules : globalSchedules.filter(t => t.dept === currentDept);
  if (scheduleListFilter === 'fieldWork') {
    // 定植後に品目別作業設定から畑へ載った作業のみ
    filteredSchedules = filteredSchedules.filter(t => t.cpKind === 'work');
  } else if (scheduleListFilter === 'cultHistory') {
    filteredSchedules = filteredSchedules.filter(t => !!t.isCultivationHistory);
  }
  if (scheduleDeptFilter) {
    filteredSchedules = filteredSchedules.filter(function (t) {
      return (String(t.dept || '').trim() || '未設定') === scheduleDeptFilter;
    });
  }
  if (scheduleWorkNameFilter) {
    filteredSchedules = filteredSchedules.filter(function (t) {
      return String(t.workName || '').trim() === scheduleWorkNameFilter;
    });
  }

  if (filteredSchedules.length === 0) {
    window._schedTableRows = [];
    let emptyMsg = '現在必要な作業はありません';
    if (scheduleWorkNameFilter || scheduleDeptFilter) {
      const parts = [];
      if (scheduleDeptFilter) parts.push('部署「' + escHtml_(scheduleDeptFilter) + '」');
      if (scheduleWorkNameFilter) parts.push('作業名「' + escHtml_(scheduleWorkNameFilter) + '」');
      emptyMsg = parts.join(' × ') + 'の作業はありません<br><span style="font-size:11px;color:#888;">ヘッダの絞り込みを解除できます</span>';
    } else if (scheduleListFilter === 'fieldWork') {
      emptyMsg = '定植完了後の畑の品目作業はありません<br><span style="font-size:11px;color:#888;">品目別作業設定があり、定植が完了するとここに出ます</span>';
    } else if (scheduleListFilter === 'cultHistory') {
      emptyMsg = '栽培歴から出ている作業はありません<br><span style="font-size:11px;color:#888;">「📒 栽培歴」で作物・定植日・条件を登録すると、次の作業がここに出ます</span>';
    }
    tbody.innerHTML = '<tr class="sched-empty-row"><td colspan="10" style="text-align:center;">' + emptyMsg + '</td></tr>';
    updateSchedBulkSelectionUi_();
  } else {
    let sorted = [...filteredSchedules].sort(function (a, b) {
      return compareScheduleRows_(a, b, scheduleSortKey, scheduleSortDir);
    });
    window._schedTableRows = sorted;

    tbody.innerHTML = sorted.map((t, idx) => {
      const rowKey = buildScheduleRowKey_(t);
      const isChecked = window._schedSelectedKeys && window._schedSelectedKeys.has(rowKey);
      const isMid = !!t.isMidWork;
      const isWarn = !isMid && String(t.workName).includes('⚠️');
      const rowClassList = ['sched-task-row'];
      if (isMid) rowClassList.push('is-mid');
      else if (isWarn) rowClassList.push('is-warn');
      else if (t.isOverdue) rowClassList.push('overdue-row');
      const isCp = t.isCultivation || t.isCultivationHistory || String(t.workName || '').indexOf('播種') === 0 || String(t.workName || '').trim() === '調達';
      const cropCell = isCp
        ? `${t.cropName || '-'}${t.variety ? '<br><span class="sched-subtext" style="color:#1565c0;">品種: ' + t.variety + '</span>' : ''}${t.tag ? '<br><span class="sched-subtext" style="color:#e91e63;font-weight:bold;">TAG: ' + t.tag + '</span>' : (t.person ? '<br><span class="sched-subtext" style="color:#e91e63;font-weight:bold;">' + t.person + '</span>' : '')}`
        : (t.cropName || '-');
      const traysCell = isMid
        ? (t.totalTime || '-')
        : (isCp
          ? `${t.trays || t.hours || '-'}${t.periodLabel ? '<br><span class="sched-subtext" style="color:#666;">' + t.periodLabel + '</span>' : ''}`
          : (t.trays || t.hours || '-'));
      const workLabel = t.workName;
      const statusHtml = formatWorkStatusBadgeHtml(t);
      const taskUsers = Array.isArray(t.taskUsers) ? t.taskUsers : [];
      const taskUsersHtml = (!isMid && taskUsers.length)
        ? '<div style="margin-top:5px;">' + taskUsers.map(u => {
          const rawName = (typeof u === 'string') ? u : (u && (u.userName || u.userId)) || '';
          const n = String(rawName).replace(/</g, '&lt;');
          if (!n) return '';
          const st = (u && typeof u === 'object' && u.done) ? 'opacity:0.5;text-decoration:line-through;' : '';
          return '<span class="sched-chip" style="background:#e8f5e9;color:#2e7d32;' + st + '">👤' + n + '</span>';
        }).join('') + '</div>'
        : '';
      const midAuthorHtml = isMid
        ? ('<div class="sched-subtext" style="margin-top:5px;">👤' + String(t.author || t.person || '-').replace(/</g, '&lt;') +
          (t.startTime ? (' <span style="color:#666;">' + t.startTime + '〜' + (t.endTime || '') + '</span>') : '') + '</div>')
        : '';
      const dayPlansHtml = formatDayPlansBadgeHtml(t);
      const chCatLabel = { prep: '圃場準備', care: '栽培管理', harvest: '収穫' }[t.chCategory] || '';
      const chBadgeHtml = t.isCultivationHistory
        ? '<div style="margin-top:4px;"><span class="sched-chip" role="button" title="栽培歴を開く" style="background:#f1f8e9;color:#2e7d32;border:1px solid #c5e1a5;cursor:pointer;"' +
          ' onclick="event.stopPropagation(); window.openCultivationHistoryModal && openCultivationHistoryModal({ recordId: \'' + escAttr_(String(t.chRecordId || '').replace(/[\\']/g, '')) + '\' })">📒 栽培歴' +
          (chCatLabel ? '・' + chCatLabel : '') + '</span></div>'
        : '';
      const chMatHtml = (t.isCultivationHistory && t.chMaterialsText)
        ? `<div class="sched-subtext" style="color:#4e342e;margin-top:3px;line-height:1.35;">${escHtml_(t.chMaterialsText)}</div>`
        : '';
      const aiUrgency = t.aiInstruction && t.aiInstruction.urgency ? `（${t.aiInstruction.urgency}）` : '';
      const aiBadgeHtml = t.isAiInstruction
        ? `<div style="margin-top:4px;"><span class="sched-chip" style="background:#ede7f6;color:#5e35b1;border:1px solid #b39ddb;">AI作業指示${escHtml_(aiUrgency)}</span></div>`
        : '';
      const aiNotesHtml = (t.isAiInstruction && t.notes)
        ? `<div class="sched-subtext" style="color:#4527a0;margin-top:3px;line-height:1.4;white-space:pre-wrap;">${escHtml_(t.notes)}</div>`
        : '';
      const safeWork = String(t.workName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const safeField = String(t.fieldName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const safeCrop = String(t.cropName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const safeKey = String(t.scheduleKey || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const safePoly = String(t.polyId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const safeRec = String(t.recordId || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const completeBtn = `<button type="button" class="sched-complete-btn" onclick="completeScheduleFromList(${Number(t.sheetRow) || 0}, '${safeKey}', '${safeWork}', '${safeField}', '${safeCrop}', ${isMid ? 1 : 0}, '${safePoly}', '${safeRec}')">完了</button>`;
      const dispatchBtn = isMid
        ? ''
        : `<button type="button" class="sched-veh-btn" onclick="openScheduleVehicleDispatchModal_(${idx})" title="使用車両・軽トラ配車を設定">🛻 配車</button>`;
      const deleteBtn = isMid
        ? ''
        : `<button type="button" class="sched-delete-btn" onclick="deleteScheduleFromList(${Number(t.sheetRow) || 0}, '${safeKey}', '${safeWork}', '${safeField}', '${safeCrop}')">削除</button>`;
      const actionCell = `<div class="sched-action-btns">${completeBtn}${dispatchBtn}${deleteBtn}</div>`;
      const vehiclesHtml = (typeof window.buildScheduleRowVehiclesHtml_ === 'function')
        ? window.buildScheduleRowVehiclesHtml_(t)
        : '';
      const checkCell = `<input type="checkbox" class="sched-row-check" data-sched-key="${escAttr_(rowKey)}" ${isChecked ? 'checked' : ''} onchange="toggleSchedRowSelect_('${String(rowKey).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}', this.checked)" title="一括完了の対象">`;
      const schedDateVal = isMid ? (t.workDate || t.schedDate) : t.schedDate;
      const deadlineVal = isMid ? '-' : t.deadline;
      return `<tr class="${rowClassList.join(' ')}" data-sched-idx="${idx}">
                      <td class="sched-check-col" data-label="選択">${checkCell}</td>
                      <td class="sched-col-status" data-label="ステータス"><div class="sched-cell-val">${statusHtml}</div></td>
                      <td class="sched-col-work" data-label="作業名"><div class="sched-cell-val">${workLabel}${vehiclesHtml}${aiBadgeHtml}${aiNotesHtml}${chBadgeHtml}${chMatHtml}${taskUsersHtml}${midAuthorHtml}${dayPlansHtml}</div></td>
                      <td class="sched-col-dept" data-label="部署"><div class="sched-cell-val">${buildInlineDeptSelectHtml_(t)}</div></td>
                      <td class="sched-col-crop" data-label="作物・品種・TAG"><div class="sched-cell-val">${cropCell}</div></td>
                      <td class="sched-col-field" data-label="圃場/看板名"><div class="sched-cell-val">${escHtml_(t.fieldName || '-')}</div></td>
                      <td class="sched-col-date" data-label="予定日"><div class="sched-cell-val">${escHtml_(schedDateVal || '-')}</div></td>
                      <td class="sched-col-deadline" data-label="期限日"><div class="sched-cell-val">${escHtml_(deadlineVal || '-')}</div></td>
                      <td class="sched-col-trays" data-label="枚数・期間"><div class="sched-cell-val">${traysCell}</div></td>
                      <td class="sched-col-actions" data-label="操作">${actionCell}</td>
                    </tr>`;
    }).join('');
    updateSchedBulkSelectionUi_();
  }
}

window.refreshScheduleDataCache_ = async function () {
  try {
    const data = await callGAS('getScheduleData');
    if (!data) return null;
    localStorage.setItem('passionMapScheduleData', JSON.stringify(data));
    globalSchedules = data.activeSchedules || [];
    if (typeof updateMapVisuals === 'function') updateMapVisuals();
    const modal = document.getElementById('scheduleModal');
    if (modal && modal.style.display === 'flex') {
      if (typeof window.renderScheduleVehicleReserveBanner_ === 'function') {
        window.renderScheduleVehicleReserveBanner_();
      }
      if (window._scheduleViewMode === 'tasks') {
        renderScheduleTasksTable_();
      } else if (window._scheduleViewMode === 'gantt') {
        renderScheduleGantt_();
      } else if (window._scheduleViewMode === 'harvest') {
        window._harvestingFieldsCache = null;
        loadHarvestingFieldsView_();
      } else {
        window._cropWorkProgressCache = null;
        loadCropWorkProgressView_(window._scheduleViewMode);
      }
    }
    return data;
  } catch (e) {
    return null;
  }
};

window.closeScheduleModal = function () {
  const modal = document.getElementById('scheduleModal');
  if (modal) modal.style.display = 'none';
};

window.openScheduleTable = () => {
  document.getElementById('scheduleModal').style.display = 'flex';
  switchScheduleView(window._scheduleViewMode || 'tasks');
};

/** 予定モーダルをガント表示で開く（トップ右ボタン用） */
window.openScheduleGantt = function () {
  const modal = document.getElementById('scheduleModal');
  if (modal) modal.style.display = 'flex';
  if (typeof window.switchScheduleView === 'function') {
    window.switchScheduleView('gantt');
  }
};

// ==========================================
// 🛻 軽トラ翌日利用希望バナー & 作業予定配車 UI
// ==========================================
window._schedVehBannerRange = window._schedVehBannerRange || 'tomorrow';
window._schedVehBannerCollapsed = false;
window._schedVehBannerAddOpen = false;
window._schedModalSelectedVehicles = window._schedModalSelectedVehicles || {};

window.getScheduleTaskDateForVehicleCheck_ = function (t) {
  if (!t) return '';
  const vd = window.VehicleDispatch;
  const norm = vd ? vd.normYmd : (s => String(s || '').slice(0, 10));
  return norm(t.schedDateYmd || t.deadlineYmd || '');
};

window.buildScheduleRowVehiclesHtml_ = function (t) {
  const list = Array.isArray(t && t.assignedVehicles) ? t.assignedVehicles : [];
  if (!list.length) return '';
  const vd = window.VehicleDispatch;
  const esc = vd ? vd.escHtml : escHtml_;
  const checkDate = window.getScheduleTaskDateForVehicleCheck_(t);
  const excludeId = t.id || t.scheduleKey || t.sheetRow || '';
  const statusMap = (vd && checkDate)
    ? vd.buildDateVehicleStatusMap(checkDate, globalSchedules || [], excludeId)
    : {};
  return '<div class="sched-veh-row-badges">' + list.map(function (v) {
    const vid = vd ? vd.normalizeVehicleId(v.id || v.name) : String(v.id || v.name || '');
    const st = statusMap[vid];
    const hasRes = !!(st && st.reservations && st.reservations.length);
    const hasSched = !!(st && st.schedules && st.schedules.length);
    const warnParts = [];
    if (hasRes) warnParts.push('希望:' + st.reservations.map(r => r.userName || '希望').join('・'));
    if (hasSched) warnParts.push('他作業:' + st.schedules.map(s => s.workName || '予定').join('・'));
    const warnTitle = warnParts.length ? (' title="重複注意: ' + esc(warnParts.join(' / ')) + '"') : '';
    return '<span class="sched-veh-badge' + (warnParts.length ? ' is-conflict' : '') + '"' + warnTitle + '>🛻 ' +
      esc(v.name || v.plateNumber || vid) + (warnParts.length ? ' ⚠️' : '') + '</span>';
  }).join('') + '</div>';
};

window.setScheduleVehBannerRange_ = function (range) {
  window._schedVehBannerRange = range || 'tomorrow';
  window.renderScheduleVehicleReserveBanner_();
};

window.toggleScheduleVehBannerCollapse_ = function () {
  window._schedVehBannerCollapsed = !window._schedVehBannerCollapsed;
  window.renderScheduleVehicleReserveBanner_();
};

window.toggleScheduleVehBannerAddForm_ = function () {
  window._schedVehBannerAddOpen = !window._schedVehBannerAddOpen;
  window.renderScheduleVehicleReserveBanner_();
};

window.refreshScheduleVehicleReservations_ = async function () {
  const vd = window.VehicleDispatch;
  if (!vd) return;
  await Promise.all([
    vd.ensureVehiclesLoaded().catch(function () { }),
    vd.loadReservations({ force: true }).catch(function () { })
  ]);
  window.renderScheduleVehicleReserveBanner_();
  if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
  else if (window._scheduleViewMode === 'gantt') renderScheduleGantt_();
};

window.saveScheduleBannerVehicleReservation_ = async function () {
  const vd = window.VehicleDispatch;
  if (!vd) return;
  const sel = document.getElementById('schedBannerAddVehSelect');
  const dateEl = document.getElementById('schedBannerAddVehDate');
  const noteEl = document.getElementById('schedBannerAddVehNote');
  const vid = vd.normalizeVehicleId(sel ? sel.value : '');
  const dateYmd = vd.normYmd(dateEl ? dateEl.value : '');
  if (!vid || !dateYmd) {
    alert('軽トラと利用日を選択してください');
    return;
  }
  const matched = vd.findVehicleByRef({ id: vid });
  try {
    await vd.saveReservation({
      dateYmd: dateYmd,
      vehicleId: vid,
      vehicleName: matched ? vd.formatVehicleLabel(matched) : vid,
      vehicleType: (matched && (matched.vehicleType || matched.type)) || '軽トラ',
      plateNumber: (matched && matched.plateNumber) || '',
      note: String(noteEl ? noteEl.value : '').trim(),
      source: 'schedule_banner'
    });
    window._schedVehBannerAddOpen = false;
    window.renderScheduleVehicleReserveBanner_();
    if (window._scheduleViewMode === 'gantt') renderScheduleGantt_();
    if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
  } catch (e) {
    alert('登録に失敗しました: ' + (e.message || e));
  }
};

window.deleteScheduleVehicleReservation_ = async function (resId, label) {
  const vd = window.VehicleDispatch;
  if (!vd || !resId) return;
  if (!confirm('「' + (label || 'この軽トラ利用希望') + '」を解除しますか？')) return;
  try {
    await vd.deleteReservation(String(resId));
    window.renderScheduleVehicleReserveBanner_();
    if (window._scheduleViewMode === 'gantt') renderScheduleGantt_();
    if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
  } catch (e) {
    alert('解除に失敗しました: ' + (e.message || e));
  }
};

window.renderScheduleVehicleReserveBanner_ = function () {
  const el = document.getElementById('scheduleVehicleReserveBanner');
  const vd = window.VehicleDispatch;
  if (!el) return;
  const mode = window._scheduleViewMode || 'tasks';
  if (!vd || (mode !== 'tasks' && mode !== 'gantt')) {
    el.style.display = 'none';
    return;
  }

  if (!window._schedVehInitialFetchStarted) {
    window._schedVehInitialFetchStarted = true;
    Promise.all([
      vd.ensureVehiclesLoaded().catch(function () { }),
      vd.loadReservations().catch(function () { })
    ]).then(function () {
      if (document.getElementById('scheduleModal')?.style.display === 'flex') {
        window.renderScheduleVehicleReserveBanner_();
      }
    });
  }

  const esc = vd.escHtml;
  const today = vd.todayYmd();
  const tomorrow = vd.tomorrowYmd();
  const weekEnd = vd.addDaysYmd(today, 6);
  const all = vd.getReservationsCache().filter(function (r) { return r && r.dateYmd >= today; });
  const todayItems = all.filter(function (r) { return r.dateYmd === today; });
  const tomorrowItems = all.filter(function (r) { return r.dateYmd === tomorrow; });
  const weekItems = all.filter(function (r) { return r.dateYmd >= today && r.dateYmd <= weekEnd; });

  const range = window._schedVehBannerRange || 'tomorrow';
  const shown = range === 'today' ? todayItems : (range === 'week' ? weekItems : tomorrowItems);
  const keiTrucks = vd.listVehicles({ keiTruckOnly: true });
  const totalTrucks = keiTrucks.length;
  const uniqueTrucksInRange = new Set(shown.map(function (r) { return vd.normalizeVehicleId(r.vehicleId || r.vehicleName); })).size;

  const statusByDate = {};
  shown.forEach(function (r) {
    if (!statusByDate[r.dateYmd]) {
      statusByDate[r.dateYmd] = vd.buildDateVehicleStatusMap(r.dateYmd, globalSchedules || []);
    }
  });

  const rangeLabel = range === 'today'
    ? ('今日 ' + vd.formatMdJa(today))
    : (range === 'week' ? '直近7日' : ('明日 ' + vd.formatMdJa(tomorrow)));
  const countBadge = totalTrucks > 0
    ? (uniqueTrucksInRange + ' / ' + totalTrucks + '台')
    : (shown.length + '件');

  let chipsHtml = '';
  if (!shown.length) {
    chipsHtml = '<div style="font-size:12px; color:#8D6E63; margin-top:6px;">' + esc(rangeLabel) + ' の軽トラ利用希望はありません' +
      (range !== 'week' && weekItems.length ? '（直近7日には ' + weekItems.length + '件あります）' : '') + '</div>';
  } else {
    chipsHtml = '<div class="sched-veh-list">' + shown.map(function (r) {
      const vid = vd.normalizeVehicleId(r.vehicleId || r.vehicleName);
      const st = statusByDate[r.dateYmd] && statusByDate[r.dateYmd][vid];
      const dupRes = st && st.reservations && st.reservations.length > 1;
      const dupSched = st && st.schedules && st.schedules.length > 0;
      const isConflict = !!(dupRes || dupSched);
      const conflictNote = dupRes
        ? '⚠️ 重複希望'
        : (dupSched ? ('📋 配車有(' + st.schedules[0].workName + ')') : '');
      const labelForDel = vd.formatMdJa(r.dateYmd) + ' ' + (r.vehicleName || vid) + '（' + (r.userName || '') + '）';
      const safeId = esc(r.id || '').replace(/'/g, "\\'");
      const safeDelLabel = esc(labelForDel).replace(/'/g, "\\'");
      return '<div class="sched-veh-chip' + (isConflict ? ' is-conflict' : '') + '">' +
        (range === 'week' ? ('<b>' + esc(vd.relativeDateBadge(r.dateYmd)) + '</b> ') : '') +
        '<span>🛻 <b>' + esc(r.vehicleName || vid) + '</b></span>' +
        '<span>👤 ' + esc(r.userName || '未設定') + '</span>' +
        (r.note ? ('<span style="color:#6D4C41;">（' + esc(r.note) + '）</span>') : '') +
        (conflictNote ? ('<span style="font-size:10px; font-weight:bold; color:#C62828;">' + esc(conflictNote) + '</span>') : '') +
        '<button type="button" class="sched-veh-del-btn" onclick="deleteScheduleVehicleReservation_(\'' + safeId + '\', \'' + safeDelLabel + '\')" title="解除">×</button>' +
        '</div>';
    }).join('') + '</div>';
  }

  let addFormHtml = '';
  if (window._schedVehBannerAddOpen) {
    const vehOpts = (keiTrucks.length ? keiTrucks : vd.listVehicles({ sortKeiTruckFirst: true })).map(function (v) {
      const vid = vd.normalizeVehicleId(v.id);
      return '<option value="' + esc(vid) + '">' + esc(vd.formatVehicleLabel(v)) + '</option>';
    }).join('');
    const defDate = range === 'today' ? today : tomorrow;
    addFormHtml = '<div style="margin-top:8px; padding-top:8px; border-top:1px dashed #FFCC80; display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
      '<select id="schedBannerAddVehSelect" style="padding:6px 8px; border:1px solid #FFB74D; border-radius:6px; font-size:12px; background:#fff;">' +
      (vehOpts || '<option value="">登録車両なし</option>') + '</select>' +
      '<input type="date" id="schedBannerAddVehDate" value="' + esc(defDate) + '" style="padding:5px 8px; border:1px solid #FFB74D; border-radius:6px; font-size:12px; font-weight:bold; background:#fff;">' +
      '<input type="text" id="schedBannerAddVehNote" placeholder="用途メモ（任意）" style="flex:1; min-width:130px; padding:6px 8px; border:1px solid #FFB74D; border-radius:6px; font-size:12px; background:#fff;">' +
      '<button type="button" onclick="saveScheduleBannerVehicleReservation_()" style="background:#E65100; color:#fff; border:none; border-radius:6px; padding:6px 12px; font-size:12px; font-weight:bold; cursor:pointer;">登録</button>' +
      '</div>';
  }

  el.innerHTML =
    '<div class="sched-veh-banner-head">' +
    '  <div class="sched-veh-banner-title">' +
    '    <span>🛻 軽トラ利用希望</span>' +
    '    <span style="background:#FFE0B2; color:#BF360C; padding:2px 8px; border-radius:999px; font-size:11px;">' + esc(rangeLabel) + ': ' + esc(countBadge) + '</span>' +
    '  </div>' +
    '  <div class="sched-veh-banner-controls">' +
    '    <button type="button" class="sched-veh-range-btn' + (range === 'tomorrow' ? ' is-active' : '') + '" onclick="setScheduleVehBannerRange_(\'tomorrow\')">明日 (' + tomorrowItems.length + ')</button>' +
    '    <button type="button" class="sched-veh-range-btn' + (range === 'today' ? ' is-active' : '') + '" onclick="setScheduleVehBannerRange_(\'today\')">今日 (' + todayItems.length + ')</button>' +
    '    <button type="button" class="sched-veh-range-btn' + (range === 'week' ? ' is-active' : '') + '" onclick="setScheduleVehBannerRange_(\'week\')">直近7日 (' + weekItems.length + ')</button>' +
    '    <button type="button" class="sched-veh-range-btn" onclick="toggleScheduleVehBannerAddForm_()" title="軽トラ希望を追加">＋希望</button>' +
    '    <button type="button" class="sched-veh-range-btn" onclick="refreshScheduleVehicleReservations_()" title="最新化">🔄</button>' +
    '    <button type="button" class="sched-veh-range-btn" onclick="toggleScheduleVehBannerCollapse_()">' + (window._schedVehBannerCollapsed ? '開く ▼' : '閉じる ▲') + '</button>' +
    '  </div>' +
    '</div>' +
    (window._schedVehBannerCollapsed ? '' : (chipsHtml + addFormHtml));
  el.style.display = 'block';
};

window.readScheduleModalSelectedVehicles_ = function (pickerId) {
  const root = document.getElementById(pickerId);
  if (!root) return [];
  const out = [];
  root.querySelectorAll('.sched-veh-check:checked').forEach(function (chk) {
    out.push({
      id: String(chk.getAttribute('data-veh-id') || chk.value || '').trim(),
      name: String(chk.getAttribute('data-veh-name') || '').trim(),
      plateNumber: String(chk.getAttribute('data-veh-plate') || '').trim(),
      vehicleType: String(chk.getAttribute('data-veh-type') || '').trim()
    });
  });
  return out;
};

window.onScheduleModalVehicleCheckChange_ = function (pickerId, noticeId, dateYmd, excludeId) {
  const root = document.getElementById(pickerId);
  if (root) {
    root.querySelectorAll('.sched-veh-check').forEach(function (chk) {
      const opt = chk.closest('.sched-veh-opt');
      if (opt) opt.classList.toggle('is-selected', !!chk.checked);
    });
  }
  const selected = window.readScheduleModalSelectedVehicles_(pickerId);
  window._schedModalSelectedVehicles[pickerId] = selected;
  window.updateScheduleModalVehicleWarn_(pickerId, dateYmd, excludeId);
};

window.updateScheduleModalVehicleWarn_ = function (pickerId, dateYmd, excludeId) {
  const vd = window.VehicleDispatch;
  const root = document.getElementById(pickerId);
  const warnEl = root ? root.querySelector('.sched-veh-warn-box') : null;
  if (!vd || !warnEl) return;
  const selected = window.readScheduleModalSelectedVehicles_(pickerId);
  const statusMap = dateYmd ? vd.buildDateVehicleStatusMap(dateYmd, globalSchedules || [], excludeId) : {};
  const msgs = [];
  selected.forEach(function (v) {
    const vid = vd.normalizeVehicleId(v.id);
    const st = statusMap[vid];
    if (!st) return;
    const parts = [];
    if (st.reservations && st.reservations.length) {
      parts.push('利用希望あり（' + st.reservations.map(r => (r.userName || '他') + (r.note ? ':' + r.note : '')).join('、') + '）');
    }
    if (st.schedules && st.schedules.length) {
      parts.push('他作業へ配車済（' + st.schedules.map(s => s.workName || '予定').join('、') + '）');
    }
    if (parts.length) msgs.push('<b>' + vd.escHtml(v.name || vid) + '</b>: ' + vd.escHtml(parts.join(' ／ ')));
  });
  if (msgs.length) {
    warnEl.innerHTML = '⚠️ 重複注意<br>' + msgs.join('<br>');
    warnEl.style.display = 'block';
  } else {
    warnEl.innerHTML = '';
    warnEl.style.display = 'none';
  }
};

window.renderScheduleModalVehiclePicker_ = function (opts) {
  opts = opts || {};
  const vd = window.VehicleDispatch;
  const noticeEl = document.getElementById(opts.noticeId);
  const pickerEl = document.getElementById(opts.pickerId);
  if (!pickerEl || !vd) return;
  const esc = vd.escHtml;
  const dateYmd = vd.normYmd(opts.dateYmd) || vd.todayYmd();
  const excludeId = opts.excludeId || '';

  if (Array.isArray(opts.selectedVehicles)) {
    window._schedModalSelectedVehicles[opts.pickerId] = opts.selectedVehicles.slice();
  }
  const curSelected = window._schedModalSelectedVehicles[opts.pickerId] || [];
  const selectedSet = new Set(curSelected.map(function (v) { return vd.normalizeVehicleId(v.id || v.name); }));

  const dateRes = vd.getReservationsForDate(dateYmd);
  const statusMap = vd.buildDateVehicleStatusMap(dateYmd, globalSchedules || [], excludeId);

  if (noticeEl) {
    if (dateRes.length) {
      noticeEl.innerHTML =
        '<div style="font-weight:bold; color:#E65100; margin-bottom:4px;">🛻 ' + esc(vd.relativeDateBadge(dateYmd)) + ' の軽トラ利用希望（' + dateRes.length + '件）</div>' +
        dateRes.map(function (r) {
          return '<div>・<b>' + esc(r.vehicleName || r.vehicleId) + '</b>：👤 ' + esc(r.userName || '未設定') +
            (r.note ? ('（' + esc(r.note) + '）') : '') + '</div>';
        }).join('');
      noticeEl.style.display = 'block';
    } else {
      noticeEl.innerHTML = '<span style="color:#78909C;">🛻 ' + esc(vd.relativeDateBadge(dateYmd)) + ' の軽トラ利用希望はありません</span>';
      noticeEl.style.display = 'block';
    }
  }

  const vehicles = vd.listVehicles({ sortKeiTruckFirst: true });
  if (!vehicles.length && !window._scheduleVehiclesLoadingOnce) {
    window._scheduleVehiclesLoadingOnce = true;
    vd.ensureVehiclesLoaded().then(function () {
      window.renderScheduleModalVehiclePicker_(opts);
    }).catch(function () { });
  }

  const safePicker = esc(opts.pickerId).replace(/'/g, "\\'");
  const safeNotice = esc(opts.noticeId || '').replace(/'/g, "\\'");
  const safeDate = esc(dateYmd).replace(/'/g, "\\'");
  const safeEx = esc(String(excludeId || '')).replace(/'/g, "\\'");

  const optsHtml = vehicles.length
    ? vehicles.map(function (v) {
      const vid = vd.normalizeVehicleId(v.id);
      const label = vd.formatVehicleLabel(v);
      const plate = String(v.plateNumber || v.vehicleNumber || '').trim();
      const vType = String(v.vehicleType || v.type || '').trim();
      const on = selectedSet.has(vid) || selectedSet.has(label);
      const st = statusMap[vid];
      const tags = [];
      if (st && st.reservations && st.reservations.length) {
        tags.push('希望:' + st.reservations.map(r => r.userName || '有').join('・'));
      }
      if (st && st.schedules && st.schedules.length) {
        tags.push('配車:' + st.schedules.length + '件');
      }
      const warnCls = tags.length ? ' has-warn' : '';
      return '<label class="sched-veh-opt' + (on ? ' is-selected' : '') + warnCls + '">' +
        '<input type="checkbox" class="sched-veh-check" data-veh-id="' + esc(vid) + '" data-veh-name="' + esc(label) + '" data-veh-plate="' + esc(plate) + '" data-veh-type="' + esc(vType) + '" ' + (on ? 'checked' : '') +
        ' onchange="onScheduleModalVehicleCheckChange_(\'' + safePicker + '\',\'' + safeNotice + '\',\'' + safeDate + '\',\'' + safeEx + '\')">' +
        '<span>' + (vd.isKeiTruck(v) ? '🛻 ' : '🚐 ') + esc(label) + '</span>' +
        (tags.length ? ('<span style="font-size:10px; color:#E65100; font-weight:bold;">(' + esc(tags.join('/')) + ')</span>') : '') +
        '</label>';
    }).join('')
    : '<span style="font-size:11px; color:#607D8B;">登録された車両がありません</span>';

  pickerEl.innerHTML =
    '<div style="font-size:11px; font-weight:bold; color:#00695C;">🛻 使用車両・配車（任意）</div>' +
    '<div class="sched-veh-picker-grid">' + optsHtml + '</div>' +
    '<div class="sched-veh-warn-box" style="display:none;"></div>';
  window.updateScheduleModalVehicleWarn_(opts.pickerId, dateYmd, excludeId);
};

window.refreshAddWorkVehiclePicker_ = function (selectedVehicles) {
  const dateYmd = document.getElementById('addWorkSchedDate')?.value || '';
  window.renderScheduleModalVehiclePicker_({
    pickerId: 'addWorkVehiclePicker',
    noticeId: 'addWorkVehicleReserveNotice',
    dateYmd: dateYmd,
    selectedVehicles: selectedVehicles
  });
};

window.refreshGanttAddVehiclePicker_ = function (selectedVehicles) {
  const dateYmd = document.getElementById('ganttAddStart')?.value || '';
  window.renderScheduleModalVehiclePicker_({
    pickerId: 'ganttAddVehiclePicker',
    noticeId: 'ganttAddVehicleReserveNotice',
    dateYmd: dateYmd,
    selectedVehicles: selectedVehicles
  });
};

window.openScheduleVehicleDispatchModal_ = function (rowIndex) {
  const t = (window._schedTableRows || [])[rowIndex];
  const modal = document.getElementById('scheduleVehicleDispatchModal');
  if (!t || !modal) return;
  window._schedDispatchTarget = t;
  const titleEl = document.getElementById('schedVehDispatchTitle');
  const metaEl = document.getElementById('schedVehDispatchMeta');
  if (titleEl) titleEl.textContent = '🛻 配車設定 — ' + (t.workName || '作業');
  const vd = window.VehicleDispatch;
  const dateYmd = window.getScheduleTaskDateForVehicleCheck_(t) || (vd ? vd.todayYmd() : '');
  if (metaEl) {
    metaEl.innerHTML =
      '<b>' + escHtml_(t.workName || '-') + '</b>' +
      (t.cropName ? (' ／ 🌱 ' + escHtml_(t.cropName)) : '') +
      (t.fieldName ? (' ／ 📍 ' + escHtml_(t.fieldName)) : '') +
      '<br>予定日: <b>' + escHtml_(dateYmd ? (vd ? vd.relativeDateBadge(dateYmd) : dateYmd) : '未定') + '</b>' +
      (t.person ? (' ／ 担当: ' + escHtml_(t.person)) : '');
  }
  window.renderScheduleModalVehiclePicker_({
    pickerId: 'schedVehDispatchPicker',
    noticeId: 'schedVehDispatchNotice',
    dateYmd: dateYmd,
    excludeId: t.id || t.scheduleKey || t.sheetRow || '',
    selectedVehicles: Array.isArray(t.assignedVehicles) ? t.assignedVehicles : []
  });
  modal.style.display = 'flex';
};

window.closeScheduleVehicleDispatchModal_ = function () {
  const modal = document.getElementById('scheduleVehicleDispatchModal');
  if (modal) modal.style.display = 'none';
  window._schedDispatchTarget = null;
};

window.saveScheduleVehicleDispatch_ = async function () {
  const t = window._schedDispatchTarget;
  if (!t) return;
  const btn = document.getElementById('schedVehDispatchSaveBtn');
  const selected = window.readScheduleModalSelectedVehicles_('schedVehDispatchPicker');
  const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
  if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
  try {
    const res = await callGAS('updateWorkScheduleVehicles', {
      id: t.id || '',
      sheetRow: t.sheetRow || '',
      scheduleKey: t.scheduleKey || '',
      workName: t.workName || '',
      fieldName: t.fieldName || '',
      cropName: t.cropName || '',
      assignedVehicles: selected,
      userName: userName
    });
    const nextVehicles = (res && Array.isArray(res.assignedVehicles)) ? res.assignedVehicles : selected;
    t.assignedVehicles = nextVehicles;
    (globalSchedules || []).forEach(function (item) {
      if (!item) return;
      if ((t.id && item.id === t.id) || (t.scheduleKey && item.scheduleKey === t.scheduleKey)) {
        item.assignedVehicles = nextVehicles;
      }
    });
    try {
      const cached = JSON.parse(localStorage.getItem('passionMapScheduleData') || 'null');
      if (cached && Array.isArray(cached.activeSchedules)) {
        cached.activeSchedules.forEach(function (item) {
          if ((t.id && item.id === t.id) || (t.scheduleKey && item.scheduleKey === t.scheduleKey)) {
            item.assignedVehicles = nextVehicles;
          }
        });
        localStorage.setItem('passionMapScheduleData', JSON.stringify(cached));
      }
    } catch (eCache) { }
    window.closeScheduleVehicleDispatchModal_();
    if (window._scheduleViewMode === 'tasks') renderScheduleTasksTable_();
    else if (window._scheduleViewMode === 'gantt') renderScheduleGantt_();
    window.renderScheduleVehicleReserveBanner_();
  } catch (e) {
    alert('配車の保存に失敗しました: ' + (e.message || e));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '保存する'; }
  }
};

window.completeScheduleFromList = async function (sheetRow, scheduleKey, workName, fieldName, cropName, isMid, polyId, recordId) {
  if (window._schedCompleteBusy) return;
  const label = String(workName || 'この作業');
  if (!confirm('「' + label + '」を完了にしますか？')) return;

  const matchKey = isMid && recordId
    ? ('mid:' + String(recordId))
    : (scheduleKey ? ('key:' + String(scheduleKey)) : (sheetRow ? ('row:' + String(sheetRow)) : ''));
  const removedRows = (globalSchedules || []).filter(function (t) {
    const k = buildScheduleRowKey_(t);
    if (matchKey && k === matchKey) return true;
    if (isMid) return recordId && String(t.recordId || '') === String(recordId);
    if (scheduleKey && t.scheduleKey === scheduleKey) return true;
    if (sheetRow && Number(t.sheetRow) === Number(sheetRow)) return true;
    return t.workName === workName && t.fieldName === fieldName && t.cropName === cropName;
  });
  const items = removedRows.length
    ? removedRows.map(scheduleItemToCompletePayload_)
    : [{
      sheetRow: Number(sheetRow) || 0,
      scheduleKey: scheduleKey || '',
      workName: workName || '',
      fieldName: fieldName || '',
      cropName: cropName || '',
      isMidWork: !!isMid,
      polyId: polyId || '',
      recordId: recordId || ''
    }];

  window._schedCompleteBusy = true;
  pushScheduleCompleteUndo_(items, removedRows);
  const keySet = new Set(removedRows.map(buildScheduleRowKey_));
  if (keySet.size) removeSchedulesByKeysOptimistic_(keySet);
  else {
    globalSchedules = (globalSchedules || []).filter(function (t) {
      if (isMid) {
        if (recordId && String(t.recordId || '') === String(recordId)) return false;
        return true;
      }
      if (scheduleKey && t.scheduleKey === scheduleKey) return false;
      if (sheetRow && t.sheetRow === sheetRow) return false;
      return !(t.workName === workName && t.fieldName === fieldName && t.cropName === cropName);
    });
    persistScheduleDataCache_();
  }
  if (typeof updateMapVisuals === 'function') updateMapVisuals();
  openScheduleTable();
  showSchedSyncStatus_('☁ 完了を同期中…', null, { undo: true });

  try {
    const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
    await callGAS('completeWorkSchedule', {
      sheetRow: sheetRow,
      scheduleKey: scheduleKey || '',
      workName: workName || '',
      fieldName: fieldName || '',
      cropName: cropName || '',
      userName: userName,
      isMidWork: !!isMid,
      polyId: polyId || '',
      recordId: recordId || ''
    });
    callGAS('getScheduleData').then(function (data) {
      if (!data) return;
      localStorage.setItem('passionMapScheduleData', JSON.stringify(data));
      globalSchedules = data.activeSchedules || [];
      if (typeof updateMapVisuals === 'function') updateMapVisuals();
      if (document.getElementById('scheduleModal') && document.getElementById('scheduleModal').style.display === 'flex') {
        openScheduleTable();
      }
      showSchedSyncStatus_('✓ 同期完了', 'ok', { undo: true });
    }).catch(function () {
      showSchedSyncStatus_('✓ 完了（再読込は後で）', 'ok', { undo: true });
    });
  } catch (e) {
    if (window._schedUndoStack && window._schedUndoStack.length) window._schedUndoStack.pop();
    if (removedRows.length) {
      const existingKeys = new Set((globalSchedules || []).map(buildScheduleRowKey_));
      removedRows.forEach(function (row) {
        const k = buildScheduleRowKey_(row);
        if (!existingKeys.has(k)) globalSchedules = (globalSchedules || []).concat([row]);
      });
      persistScheduleDataCache_();
    }
    alert('完了に失敗しました: ' + (e.message || e));
    if (document.getElementById('scheduleModal') && document.getElementById('scheduleModal').style.display === 'flex') {
      openScheduleTable();
    }
    showSchedSyncStatus_('完了に失敗しました', 'error');
    hideSchedSyncStatusSoon_(3000);
  } finally {
    window._schedCompleteBusy = false;
  }
};

window.deleteScheduleFromList = async function (sheetRow, scheduleKey, workName, fieldName, cropName) {
  const label = String(workName || 'この作業');
  if (!confirm('「' + label + '」を作業一覧から削除しますか？\n（作業予定から消えます）')) return;
  try {
    const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
    await callGAS('deleteWorkSchedule', {
      sheetRow: sheetRow,
      scheduleKey: scheduleKey || '',
      workName: workName || '',
      fieldName: fieldName || '',
      cropName: cropName || '',
      userName: userName
    });
    globalSchedules = (globalSchedules || []).filter(t => {
      if (t.isMidWork) return true;
      if (scheduleKey && t.scheduleKey === scheduleKey) return false;
      if (sheetRow && t.sheetRow === sheetRow) return false;
      return !(t.workName === workName && t.fieldName === fieldName && t.cropName === cropName);
    });
    try {
      const cachedStr = localStorage.getItem('passionMapScheduleData');
      if (cachedStr) {
        const cached = JSON.parse(cachedStr);
        cached.activeSchedules = globalSchedules;
        localStorage.setItem('passionMapScheduleData', JSON.stringify(cached));
      }
    } catch (e) { }
    if (typeof updateMapVisuals === 'function') updateMapVisuals();
    openScheduleTable();
    // 最新を裏で再取得
    callGAS('getScheduleData').then(data => {
      if (!data) return;
      localStorage.setItem('passionMapScheduleData', JSON.stringify(data));
      globalSchedules = data.activeSchedules || [];
      if (typeof updateMapVisuals === 'function') updateMapVisuals();
      if (document.getElementById('scheduleModal') && document.getElementById('scheduleModal').style.display === 'flex') {
        openScheduleTable();
      }
    }).catch(() => { });
  } catch (e) {
    alert('削除に失敗しました: ' + (e.message || e));
  }
};

window.refreshOutsourceWorks_ = async function () {
  try {
    const res = await callGAS('getOutsourceWorkData');
    globalOutsourceWorks = (res && res.items) || [];
  } catch (e) {
    globalOutsourceWorks = [];
  }
  return globalOutsourceWorks;
};

window.renderOutsourceWorkTable_ = async function () {
  const tbody = document.getElementById('outsourceWorkTableBody');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;">読込中...</td></tr>';
  await window.refreshOutsourceWorks_();
  const list = globalOutsourceWorks || [];
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:#666;">依頼中の外注作業はありません<br><span style="font-size:12px;">「＋依頼追加」から登録できます</span></td></tr>';
    return;
  }
  const sorted = [...list].sort((a, b) => {
    if (a.deadline === '-') return 1;
    if (b.deadline === '-') return -1;
    return new Date(a.deadline) - new Date(b.deadline);
  });
  tbody.innerHTML = sorted.map(t => {
    const rowClass = t.isOverdue ? 'class="overdue-row"' : '';
    const safeWork = String(t.workName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const safeField = String(t.fieldName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const safeCrop = String(t.cropName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const safeKey = String(t.scheduleKey || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const completeBtn = `<button type="button" onclick="completeOutsourceFromList(${Number(t.sheetRow) || 0}, '${safeKey}', '${safeWork}', '${safeField}', '${safeCrop}')" style="background:#e3f2fd;color:#1565c0;border:1px solid #90caf9;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:bold;cursor:pointer;">完了</button>`;
    const deleteBtn = `<button type="button" onclick="deleteOutsourceFromList(${Number(t.sheetRow) || 0}, '${safeKey}', '${safeWork}', '${safeField}', '${safeCrop}')" style="background:#ffebee;color:#c62828;border:1px solid #ef9a9a;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:bold;cursor:pointer;">削除</button>`;
    return `<tr ${rowClass}>
            <td>${String(t.workName || '').replace(/</g, '&lt;')}</td>
            <td>${String(t.vendor || '-').replace(/</g, '&lt;')}</td>
            <td>${String(t.cropName || '-').replace(/</g, '&lt;')}</td>
            <td>${String(t.fieldName || '-').replace(/</g, '&lt;')}</td>
            <td>${t.schedDate || '-'}</td>
            <td>${t.deadline || '-'}</td>
            <td>${String(t.hours || '-').replace(/</g, '&lt;')}</td>
            <td>${String(t.requester || '-').replace(/</g, '&lt;')}</td>
            <td style="text-align:center;"><div style="display:flex;flex-direction:column;gap:4px;">${completeBtn}${deleteBtn}</div></td>
          </tr>`;
  }).join('');
};

window.openOutsourceWorkTable = function () {
  // 依頼作業タブ廃止のため作業一覧を開く
  if (typeof window.openScheduleTable === 'function') window.openScheduleTable();
  else {
    const modal = document.getElementById('scheduleModal');
    if (modal) modal.style.display = 'flex';
    switchScheduleView('tasks');
  }
};

window.completeOutsourceFromList = async function (sheetRow, scheduleKey, workName, fieldName, cropName) {
  if (!confirm('「' + workName + '」の依頼を完了にしますか？')) return;
  try {
    const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
    await callGAS('completeOutsourceWork', { sheetRow, scheduleKey, workName, fieldName, cropName, userName });
    await window.refreshOutsourceWorks_();
    renderOutsourceWorkTable_();
  } catch (e) {
    alert('完了に失敗しました: ' + (e.message || e));
  }
};

window.deleteOutsourceFromList = async function (sheetRow, scheduleKey, workName, fieldName, cropName) {
  if (!confirm('「' + workName + '」の依頼を削除しますか？')) return;
  try {
    const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
    await callGAS('deleteOutsourceWork', { sheetRow, scheduleKey, workName, fieldName, cropName, userName });
    await window.refreshOutsourceWorks_();
    renderOutsourceWorkTable_();
  } catch (e) {
    alert('削除に失敗しました: ' + (e.message || e));
  }
};

window.populateAddWorkFieldSelect_ = function () {
  const sel = document.getElementById('addWorkField');
  if (!sel || sel.options.length > 1) return;
  const polys = loadedPolygons || {};
  Object.values(polys).filter(p => p && !p.isMarker && p.name)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ja'))
    .forEach(f => {
      const opt = document.createElement('option');
      opt.value = f.name;
      opt.dataset.polyId = f.id || '';
      opt.textContent = f.name;
      sel.appendChild(opt);
    });
};

window.onAddWorkKindChange = function () {
  const kindEl = document.getElementById('addWorkKind');
  const kind = (kindEl && kindEl.value) || 'internal';
  const vendorWrap = document.getElementById('addWorkVendorWrap');
  const personLabel = document.getElementById('addWorkPersonLabel');
  const btn = document.getElementById('addWorkSubmitBtn');
  const title = document.getElementById('addWorkModalTitle');
  if (vendorWrap) vendorWrap.style.display = 'none';
  if (personLabel) personLabel.textContent = '👤 担当者';
  if (btn) {
    btn.textContent = '作業一覧へ登録';
    btn.style.background = '#2e7d32';
  }
  if (title) title.textContent = '＋ 作業を追加';
  if (kindEl) kindEl.value = 'internal';
};

window.openAddWorkModal = function (defaultKind) {
  const modal = document.getElementById('addWorkModal');
  if (!modal) return;
  populateAddWorkFieldSelect_();
  const kindEl = document.getElementById('addWorkKind');
  if (kindEl) kindEl.value = 'internal';
  onAddWorkKindChange();
  ['addWorkName', 'addWorkVendor', 'addWorkCrop', 'addWorkHours'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const today = new Date().toISOString().slice(0, 10);
  const dateEl = document.getElementById('addWorkSchedDate');
  if (dateEl) dateEl.value = today;
  const dlEl = document.getElementById('addWorkDeadline');
  if (dlEl) dlEl.value = '';
  const personEl = document.getElementById('addWorkPerson');
  if (personEl) {
    personEl.value = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
  }
  const resDiv = document.getElementById('addWorkResult');
  if (resDiv) resDiv.textContent = '';
  if (typeof window.refreshAddWorkVehiclePicker_ === 'function') {
    window.refreshAddWorkVehiclePicker_([]);
  }
  if (typeof window.refreshAddWorkShippingDeadlineHint_ === 'function') {
    window.refreshAddWorkShippingDeadlineHint_();
  }
  modal.style.display = 'flex';
};

window.refreshAddWorkShippingDeadlineHint_ = function () {
  const box = document.getElementById('addWorkShippingDeadlineHint');
  if (!box) return;
  const sdApi = window.PassionMapShippingDeadlines;
  if (!sdApi || typeof sdApi.getForDate !== 'function') {
    box.style.display = 'none';
    return;
  }
  if (typeof sdApi.ensureLoaded === 'function') {
    sdApi.ensureLoaded(false).then(function (items) {
      if (items && items.length && box.dataset.sdLoaded !== '1') {
        box.dataset.sdLoaded = '1';
        window.refreshAddWorkShippingDeadlineHint_();
      }
    }).catch(function () {});
  }
  const dateYmd = (document.getElementById('addWorkSchedDate') && document.getElementById('addWorkSchedDate').value) || '';
  const cropVal = (document.getElementById('addWorkCrop') && document.getElementById('addWorkCrop').value) || '';
  const nameVal = (document.getElementById('addWorkName') && document.getElementById('addWorkName').value) || '';
  const forDate = sdApi.getForDate(dateYmd);
  if (!forDate.length) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  const matched = (cropVal.trim() || nameVal.trim())
    ? sdApi.matchTask({ workName: nameVal, cropName: cropVal }, dateYmd)
    : [];
  const list = matched.length ? matched : forDate;
  const title = matched.length ? '🚚 該当する出荷締切' : '🚚 この日の出荷締切';
  const esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  box.style.display = 'block';
  box.innerHTML = '<div style="font-weight:bold;color:#c2410c;margin-bottom:4px;font-size:11px;">' + title + '</div>' +
    '<div style="display:flex;flex-wrap:wrap;gap:4px;">' +
    list.map(function (d) {
      return '<span style="display:inline-flex;align-items:center;gap:4px;background:#fff;border:1px solid #fdba74;border-left:3px solid ' + esc(d.color) + ';border-radius:5px;padding:2px 6px;font-size:11px;font-weight:bold;color:#1e293b;">' +
        '<span style="color:' + esc(d.color) + ';">' + esc(d.deadlineTime) + '</span> ' + esc(d.shortLabel) +
        (d.prepMinutes > 0 ? ' <span style="color:#64748b;font-weight:normal;">(準備' + esc(d.prepStartTime) + '〜)</span>' : '') +
      '</span>';
    }).join('') +
    '</div>';
};

window.closeAddWorkModal = function () {
  const modal = document.getElementById('addWorkModal');
  if (modal) modal.style.display = 'none';
};

window.submitAddWorkFromModal = async function () {
  const btn = document.getElementById('addWorkSubmitBtn');
  const resDiv = document.getElementById('addWorkResult');
  const workName = (document.getElementById('addWorkName')?.value || '').trim();
  if (!workName) {
    if (resDiv) { resDiv.textContent = '作業名を入力してください'; resDiv.style.color = '#c62828'; }
    return;
  }
  const selEl = document.getElementById('addWorkField');
  const fieldName = (selEl?.value || '').trim();
  const selectedOpt = selEl ? selEl.options[selEl.selectedIndex] : null;
  const polyId = selectedOpt ? (selectedOpt.dataset.polyId || '') : '';
  const cropName = (document.getElementById('addWorkCrop')?.value || '').trim();
  const person = (document.getElementById('addWorkPerson')?.value || '').trim();
  const schedDate = document.getElementById('addWorkSchedDate')?.value || '';
  const deadline = document.getElementById('addWorkDeadline')?.value || '';
  const hours = (document.getElementById('addWorkHours')?.value || '').trim();
  const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
  const assignedVehicles = (typeof window.readScheduleModalSelectedVehicles_ === 'function')
    ? window.readScheduleModalSelectedVehicles_('addWorkVehiclePicker')
    : [];
  if (btn) { btn.disabled = true; btn.textContent = '登録中...'; }
  try {
    await callGAS('addWorkSchedule', {
      workName, fieldName, cropName, person, schedDate, deadline, hours, polyId, userName,
      assignedVehicles
    });
    if (resDiv) { resDiv.textContent = '作業一覧に登録しました'; resDiv.style.color = '#2e7d32'; }
    closeAddWorkModal();
    const data = await callGAS('getScheduleData');
    if (data) {
      localStorage.setItem('passionMapScheduleData', JSON.stringify(data));
      globalSchedules = data.activeSchedules || [];
      if (typeof updateMapVisuals === 'function') updateMapVisuals();
    }
    openScheduleTable();
  } catch (e) {
    if (resDiv) { resDiv.textContent = '登録失敗: ' + (e.message || e); resDiv.style.color = '#c62828'; }
  } finally {
    if (btn) {
      btn.disabled = false;
      onAddWorkKindChange();
    }
  }
};
window._sowingNurseryState = window._sowingNurseryState || {
  tab: 'records',
  year: '',
  data: null,
  showAddForm: false,
  formOptions: null,
  formBusy: false,
  loadToken: 0,
  formStep: 0,
  inFlightPromise: null,
  inFlightYear: '',
  refreshInFlightPromise: null,
  refreshInFlightYear: '',
  fetchedFromServerAt: 0,
  hydratedSid: ''
};
window.SNR_BUNDLE_CACHE_KEY_ = 'passionMapSowingNurseryCache_v1';

window.SNR_WIZARD_STEPS_ = ['作物', 'TAG・品種', '育苗場所', '播種内容', '確認'];

window.syncSnrStepUi_ = () => {
  const st = window._sowingNurseryState;
  const step = Math.max(0, Math.min(window.SNR_WIZARD_STEPS_.length - 1, st.formStep || 0));
  st.formStep = step;
  document.querySelectorAll('#sowingNurseryAddForm .snr-step').forEach(function (el) {
    el.style.display = Number(el.getAttribute('data-step')) === step ? 'block' : 'none';
  });
  const prog = document.getElementById('snr_wizard_progress');
  if (prog) {
    const labels = window.SNR_WIZARD_STEPS_;
    let html = '<div class="snr-progress-bar"><div class="snr-progress-fill" style="width:' + Math.round((step + 1) / labels.length * 100) + '%;"></div></div>';
    html += '<div class="snr-progress-labels">';
    labels.forEach(function (lbl, i) {
      const cls = i < step ? 'done' : (i === step ? 'active' : '');
      html += '<span class="snr-progress-item ' + cls + '"><span class="snr-progress-num">' + (i + 1) + '</span><span class="snr-progress-text">' + lbl + '</span></span>';
    });
    html += '</div>';
    prog.innerHTML = html;
  }
  const prevBtn = document.getElementById('snr_prev_btn');
  const nextBtn = document.getElementById('snr_next_btn');
  const labels = window.SNR_WIZARD_STEPS_;
  if (prevBtn) prevBtn.style.visibility = step === 0 ? 'hidden' : 'visible';
  if (nextBtn) {
    nextBtn.textContent = step === labels.length - 1 ? '登録する' : '次へ';
    nextBtn.classList.toggle('snr-btn-submit', step === labels.length - 1);
  }
  if (step === labels.length - 1 && typeof window.renderSnrConfirmSummary_ === 'function') {
    window.renderSnrConfirmSummary_();
  }
};

window.snrValidateStep_ = (step) => {
  const msg = document.getElementById('snr_form_msg');
  if (msg) { msg.textContent = ''; msg.style.color = '#c62828'; }
  if (step === 0) {
    const crop = (document.getElementById('snr_crop') || {}).value || '';
    if (!crop) {
      if (msg) msg.textContent = '作物名を選択してください';
      return false;
    }
  }
  if (step === 3) {
    const trays = window.getSnrTraysValue_();
    if (!(trays > 0)) {
      if (msg) msg.textContent = '枚数を選択してください';
      return false;
    }
  }
  return true;
};

window.snrNextStep_ = () => {
  const st = window._sowingNurseryState;
  const step = st.formStep || 0;
  const last = window.SNR_WIZARD_STEPS_.length - 1;
  if (step < last) {
    if (!window.snrValidateStep_(step)) return;
    st.formStep = step + 1;
    window.syncSnrStepUi_();
    const body = document.getElementById('sowingNurseryAddModalBody');
    if (body) body.scrollTop = 0;
    return;
  }
  window.submitSowingNurseryRecord_();
};

window.snrPrevStep_ = () => {
  const st = window._sowingNurseryState;
  if ((st.formStep || 0) > 0) {
    st.formStep--;
    const msg = document.getElementById('snr_form_msg');
    if (msg) msg.textContent = '';
    window.syncSnrStepUi_();
    const body = document.getElementById('sowingNurseryAddModalBody');
    if (body) body.scrollTop = 0;
  }
};

window.renderSnrConfirmSummary_ = () => {
  const box = document.getElementById('snr_confirm_summary');
  if (!box) return;
  const esc = window.escSowingNurseryHtml_;
  const crop = (document.getElementById('snr_crop') || {}).value || '-';
  const planId = (document.getElementById('snr_tag') || {}).value || '';
  const plans = window.getSowingNurseryPlansFiltered_(crop === '-' ? '' : crop);
  const plan = plans.find(function (p) { return String(p.planId || '') === String(planId); });
  const tag = plan ? (plan.tag || 'TAGなし') : 'TAGなし';
  const variety = (document.getElementById('snr_variety') || {}).value || '—';
  const locCat = (document.getElementById('snr_loc_cat') || {}).value || '—';
  const plotSel = document.getElementById('snr_plot');
  let plot = '—';
  if (plotSel && plotSel.value && plotSel.selectedIndex >= 0) {
    plot = plotSel.options[plotSel.selectedIndex].getAttribute('data-name')
      || plotSel.options[plotSel.selectedIndex].textContent || '—';
  }
  const dir = (document.getElementById('snr_direction') || {}).value || '—';
  const date = (document.getElementById('snr_date') || {}).value || '—';
  const trays = window.getSnrTraysValue_();
  const holesRaw = window.getSnrHolesValue_();
  const holes = (holesRaw === '' || holesRaw == null) ? '—' : String(holesRaw);
  const rows = [
    ['作物', crop],
    ['TAG', tag],
    ['品種', variety],
    ['場所カテゴリ', locCat],
    ['区画', plot],
    ['方向', dir],
    ['播種日', date],
    ['枚数', trays > 0 ? trays + '枚' : '—'],
    ['穴数', holes]
  ];
  box.innerHTML = '<div class="snr-confirm-card">' + rows.map(function (r) {
    return '<div class="snr-confirm-row"><span class="snr-confirm-key">' + esc(r[0]) + '</span><span class="snr-confirm-val">' + esc(String(r[1])) + '</span></div>';
  }).join('') + '</div>';
};

window.applySowingNurseryFormOptions_ = (res) => {
  const st = window._sowingNurseryState;
  if (!st) return;
  st.formOptions = res || { plans: [], crops: [], locationCategories: [] };
  if (Array.isArray(st.formOptions.nurseryLocations)) {
    st.formOptions.locationCategories = window.rebuildSowingNurseryLocCategories_(st.formOptions.nurseryLocations);
  }
};

window.getSowingNurseryCacheSid_ = () => {
  try {
    const sid = String(localStorage.getItem('spreadsheetId') || '').trim();
    return (sid && sid !== 'undefined' && sid !== 'null') ? sid : '';
  } catch (e) {
    return '';
  }
};

window.saveSowingNurseryCache_ = () => {
  const st = window._sowingNurseryState;
  if (!st || !st.data || !st.year) return;
  const sid = window.getSowingNurseryCacheSid_();
  if (!sid) return;
  try {
    localStorage.setItem(window.SNR_BUNDLE_CACHE_KEY_, JSON.stringify({
      sid: sid,
      year: String(st.year),
      savedAt: Date.now(),
      progress: st.data,
      formOptions: st.formOptions || null
    }));
  } catch (e) {
    console.warn('sowing nursery cache save failed', e);
  }
};

window.hydrateSowingNurseryCache_ = (year) => {
  const st = window._sowingNurseryState;
  if (!st) return false;
  const y = String(year || new Date().getFullYear());
  const sid = window.getSowingNurseryCacheSid_();
  if (sid && st.hydratedSid && st.hydratedSid !== sid) {
    st.data = null;
    st.formOptions = null;
    st.year = '';
    st.fetchedFromServerAt = 0;
  }
  if (st.data && st.year === y && st.formOptions) {
    return true;
  }
  if (!sid) return false;
  try {
    const raw = localStorage.getItem(window.SNR_BUNDLE_CACHE_KEY_);
    if (!raw) return false;
    const cached = JSON.parse(raw);
    if (!cached || cached.sid !== sid || String(cached.year || '') !== y) return false;
    if (!cached.progress) return false;
    st.year = y;
    st.hydratedSid = sid;
    st.data = cached.progress;
    if (cached.formOptions && typeof window.applySowingNurseryFormOptions_ === 'function') {
      window.applySowingNurseryFormOptions_(cached.formOptions);
    }
    return true;
  } catch (e) {
    return false;
  }
};

window.fetchSowingNurseryBundle_ = (year, opts) => {
  const st = window._sowingNurseryState;
  const y = String(year || (st && st.year) || new Date().getFullYear());
  const force = !!(opts && opts.force);
  if (!force && st && st.inFlightPromise && st.inFlightYear === y) {
    return st.inFlightPromise;
  }
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const p = callGAS('getSowingNurseryBundle', {
    year: y,
    today: today,
    includeDone: true,
    includePastPlans: true
  }).finally(() => {
    if (st && st.inFlightPromise === p) {
      st.inFlightPromise = null;
      st.inFlightYear = '';
    }
  });
  if (st) {
    st.inFlightPromise = p;
    st.inFlightYear = y;
  }
  return p;
};

window.refreshSowingNurseryData_ = (year, opts) => {
  const st = window._sowingNurseryState;
  if (!st) return Promise.resolve(null);
  const y = String(year || st.year || new Date().getFullYear());
  const force = !!(opts && opts.force);
  if (!force && st.refreshInFlightPromise && st.refreshInFlightYear === y) {
    return st.refreshInFlightPromise;
  }
  const token = ++st.loadToken;
  const p = (async () => {
    const bundle = await window.fetchSowingNurseryBundle_(y, { force: force });
    if (token !== st.loadToken) return null;
    st.year = y;
    st.hydratedSid = window.getSowingNurseryCacheSid_();
    st.data = (bundle && bundle.progress) || { cropSummary: [], rows: [], records: [] };
    if (bundle && bundle.formOptions) window.applySowingNurseryFormOptions_(bundle.formOptions);
    st.fetchedFromServerAt = Date.now();
    window.saveSowingNurseryCache_();
    return bundle;
  })().finally(() => {
    if (st.refreshInFlightPromise === p) {
      st.refreshInFlightPromise = null;
      st.refreshInFlightYear = '';
    }
  });
  st.refreshInFlightPromise = p;
  st.refreshInFlightYear = y;
  return p;
};

window.escSowingNurseryHtml_ = (v) => String(v == null ? '' : v).replace(/</g, '&lt;').replace(/"/g, '&quot;');

window.syncSowingNurseryTabButtons_ = () => {
  const tab = (window._sowingNurseryState && window._sowingNurseryState.tab) || 'records';
  const progressBtn = document.getElementById('sowingNurseryTabProgress');
  const recordsBtn = document.getElementById('sowingNurseryTabRecords');
  const active = { color: '#6a1b9a', borderBottom: '3px solid #6a1b9a' };
  const idle = { color: '#888', borderBottom: '3px solid transparent' };
  if (progressBtn) {
    progressBtn.style.color = tab === 'progress' ? active.color : idle.color;
    progressBtn.style.borderBottom = tab === 'progress' ? active.borderBottom : idle.borderBottom;
  }
  if (recordsBtn) {
    recordsBtn.style.color = tab === 'records' ? active.color : idle.color;
    recordsBtn.style.borderBottom = tab === 'records' ? active.borderBottom : idle.borderBottom;
  }
};

window.switchSowingNurseryTab_ = (tab) => {
  window._sowingNurseryState.tab = tab === 'records' ? 'records' : 'progress';
  if (tab !== 'records') window.cancelSowingNurseryAddForm_();
  window.syncSowingNurseryTabButtons_();
  window.renderSowingNurseryBody_();
};

window.SNR_DEFAULT_HOLES_ = [72, 128, 200, 288];
window.SNR_HOLES_LS_KEY_ = 'snrHolesOptions';
window.SNR_HOLES_HIDDEN_KEY_ = 'snrHolesHidden';

window.snrChipStyle_ = (active, tone) => {
  const tones = {
    crop: { on: '#6a1b9a', bd: '#4a148c', offBg: '#fff', offBd: '#ce93d8', offFg: '#6a1b9a' },
    in: { on: '#2e7d32', bd: '#1b5e20', offBg: '#e8f5e9', offBd: '#81c784', offFg: '#1b5e20' },
    soon: { on: '#ef6c00', bd: '#e65100', offBg: '#fff3e0', offBd: '#ffb74d', offFg: '#e65100' },
    after: { on: '#546e7a', bd: '#37474f', offBg: '#eceff1', offBd: '#90a4ae', offFg: '#37474f' },
    none: { on: '#7b1fa2', bd: '#4a148c', offBg: '#f3e5f5', offBd: '#ce93d8', offFg: '#6a1b9a' }
  };
  const t = tones[tone] || tones.crop;
  if (active) {
    return 'display:inline-flex;align-items:center;gap:4px;padding:7px 12px;border-radius:999px;border:1.5px solid ' + t.bd + ';background:' + t.on + ';color:#fff;font-size:12px;font-weight:bold;cursor:pointer;line-height:1.2;';
  }
  return 'display:inline-flex;align-items:center;gap:4px;padding:7px 12px;border-radius:999px;border:1.5px solid ' + t.offBd + ';background:' + t.offBg + ';color:' + t.offFg + ';font-size:12px;font-weight:normal;cursor:pointer;line-height:1.2;';
};

window.loadSnrHolesOptions_ = () => {
  const opts = window.getSowingNurseryFormOpts_() || {};
  const fromServer = Array.isArray(opts.holesOptions) ? opts.holesOptions : [];
  let fromLs = [], hidden = [];
  try { fromLs = JSON.parse(localStorage.getItem(window.SNR_HOLES_LS_KEY_) || '[]'); } catch (e) { fromLs = []; }
  try { hidden = JSON.parse(localStorage.getItem(window.SNR_HOLES_HIDDEN_KEY_) || '[]'); } catch (e2) { hidden = []; }
  const hiddenSet = {};
  (hidden || []).forEach(function (v) { hiddenSet[String(Number(v))] = true; });
  const seen = {}, out = [];
  const push = (v) => {
    const n = Number(v);
    if (!isFinite(n) || n < 0) return;
    const key = String(n);
    if (seen[key] || hiddenSet[key]) return;
    seen[key] = true;
    out.push(n);
  };
  (window.SNR_DEFAULT_HOLES_ || []).forEach(push);
  fromServer.forEach(push);
  (fromLs || []).forEach(push);
  out.sort(function (a, b) { return a - b; });
  return out;
};

window.rememberSnrHoleOption_ = (val) => {
  const n = Number(val);
  if (!isFinite(n) || n < 0) return;
  let local = [];
  try { local = JSON.parse(localStorage.getItem(window.SNR_HOLES_LS_KEY_) || '[]'); } catch (e) { local = []; }
  if (!local.some(function (v) { return Number(v) === n; })) {
    local.push(n);
    local.sort(function (a, b) { return Number(a) - Number(b); });
    localStorage.setItem(window.SNR_HOLES_LS_KEY_, JSON.stringify(local));
  }
  let hidden = [];
  try { hidden = JSON.parse(localStorage.getItem(window.SNR_HOLES_HIDDEN_KEY_) || '[]'); } catch (e2) { hidden = []; }
  hidden = (hidden || []).filter(function (v) { return Number(v) !== n; });
  localStorage.setItem(window.SNR_HOLES_HIDDEN_KEY_, JSON.stringify(hidden));
};

window.hideSnrHoleOption_ = (val) => {
  const n = Number(val);
  let hidden = [];
  try { hidden = JSON.parse(localStorage.getItem(window.SNR_HOLES_HIDDEN_KEY_) || '[]'); } catch (e) { hidden = []; }
  if (!hidden.some(function (v) { return Number(v) === n; })) hidden.push(n);
  localStorage.setItem(window.SNR_HOLES_HIDDEN_KEY_, JSON.stringify(hidden));
  let local = [];
  try { local = JSON.parse(localStorage.getItem(window.SNR_HOLES_LS_KEY_) || '[]'); } catch (e2) { local = []; }
  local = (local || []).filter(function (v) { return Number(v) !== n; });
  localStorage.setItem(window.SNR_HOLES_LS_KEY_, JSON.stringify(local));
};

window.refreshSnrTraysSelect_ = (prefer) => {
  const sel = document.getElementById('snr_trays');
  const custom = document.getElementById('snr_trays_custom');
  if (!sel) return;
  const keep = (prefer != null && prefer !== '') ? String(prefer) : String(sel.value || '');
  if (custom) { custom.style.display = 'none'; custom.value = ''; }
  let html = '<option value="">選択してください</option>';
  for (let i = 1; i <= 100; i++) html += '<option value="' + i + '">' + i + '枚</option>';
  html += '<option value="__custom__">手入力…</option>';
  sel.innerHTML = html;
  if (keep && keep !== '__custom__') {
    if (!Array.from(sel.options).some(function (o) { return o.value === keep; })) {
      const opt = document.createElement('option');
      opt.value = keep;
      opt.textContent = keep + '枚';
      const customOpt = Array.from(sel.options).find(function (o) { return o.value === '__custom__'; });
      if (customOpt) sel.insertBefore(opt, customOpt);
      else sel.appendChild(opt);
    }
    sel.value = keep;
  }
};

window.refreshSnrHolesSelect_ = (prefer) => {
  const sel = document.getElementById('snr_holes');
  const custom = document.getElementById('snr_holes_custom');
  if (!sel) return;
  const keep = (prefer != null && prefer !== '') ? String(prefer) : String(sel.value || '');
  if (custom) { custom.style.display = 'none'; custom.value = ''; }
  const list = window.loadSnrHolesOptions_();
  let html = '<option value="">選択してください</option>';
  list.forEach(function (n) { html += '<option value="' + n + '">' + n + '</option>'; });
  html += '<option value="__custom__">手入力…</option>';
  sel.innerHTML = html;
  if (keep && keep !== '__custom__') {
    if (!Array.from(sel.options).some(function (o) { return o.value === keep; })) {
      const opt = document.createElement('option');
      opt.value = keep;
      opt.textContent = keep;
      const customOpt = Array.from(sel.options).find(function (o) { return o.value === '__custom__'; });
      if (customOpt) sel.insertBefore(opt, customOpt);
      else sel.appendChild(opt);
    }
    sel.value = keep;
  }
};

window.onSnrTraysSelectChange_ = () => {
  const sel = document.getElementById('snr_trays');
  const custom = document.getElementById('snr_trays_custom');
  if (!sel || !custom) return;
  if (sel.value === '__custom__') { custom.style.display = 'block'; custom.focus(); }
  else { custom.style.display = 'none'; custom.value = ''; }
};

window.onSnrHolesSelectChange_ = () => {
  const sel = document.getElementById('snr_holes');
  const custom = document.getElementById('snr_holes_custom');
  if (!sel || !custom) return;
  if (sel.value === '__custom__') { custom.style.display = 'block'; custom.focus(); }
  else { custom.style.display = 'none'; custom.value = ''; }
};

window.getSnrTraysValue_ = () => {
  const sel = document.getElementById('snr_trays');
  const custom = document.getElementById('snr_trays_custom');
  if (!sel) return NaN;
  if (sel.value === '__custom__') return Number(custom && custom.value);
  return Number(sel.value);
};

window.getSnrHolesValue_ = () => {
  const sel = document.getElementById('snr_holes');
  const custom = document.getElementById('snr_holes_custom');
  if (!sel) return '';
  if (sel.value === '__custom__') return custom ? String(custom.value || '').trim() : '';
  return sel.value;
};

window.setSnrHolesValue_ = (val) => {
  if (val === '' || val == null) { window.refreshSnrHolesSelect_(''); return; }
  window.rememberSnrHoleOption_(val);
  window.refreshSnrHolesSelect_(val);
};

window.snrAddHoleOption_ = async () => {
  const input = prompt('登録する穴数を入力してください', '');
  if (input == null || String(input).trim() === '') return;
  const n = Number(input);
  if (!isFinite(n) || n < 0 || !Number.isInteger(n)) { alert('0以上の整数を入力してください'); return; }
  window.rememberSnrHoleOption_(n);
  try {
    await callGAS('manageCultivationListOption', {
      field: 'holes', manageAction: 'add', value: n,
      userName: localStorage.getItem('passionMapUserName') || 'ユーザー'
    });
  } catch (e) { console.warn(e); }
  window.setSnrHolesValue_(n);
};

window.snrEditHoleOption_ = async () => {
  const sel = document.getElementById('snr_holes');
  if (!sel || !sel.value || sel.value === '__custom__') { alert('編集する穴数を選択してください'); return; }
  const oldVal = Number(sel.value);
  const input = prompt('穴数を編集', String(oldVal));
  if (input == null || String(input).trim() === '') return;
  const n = Number(input);
  if (!isFinite(n) || n < 0 || !Number.isInteger(n)) { alert('0以上の整数を入力してください'); return; }
  window.hideSnrHoleOption_(oldVal);
  window.rememberSnrHoleOption_(n);
  try {
    await callGAS('manageCultivationListOption', {
      field: 'holes', manageAction: 'edit', oldValue: oldVal, value: n,
      userName: localStorage.getItem('passionMapUserName') || 'ユーザー'
    });
  } catch (e) { console.warn(e); }
  window.setSnrHolesValue_(n);
};

window.snrDeleteHoleOption_ = async () => {
  const sel = document.getElementById('snr_holes');
  if (!sel || !sel.value || sel.value === '__custom__') { alert('削除する穴数を選択してください'); return; }
  const val = Number(sel.value);
  if (!confirm('穴数「' + val + '」を選択肢から削除しますか？')) return;
  window.hideSnrHoleOption_(val);
  try {
    await callGAS('manageCultivationListOption', {
      field: 'holes', manageAction: 'delete', value: val,
      userName: localStorage.getItem('passionMapUserName') || 'ユーザー'
    });
  } catch (e) { console.warn(e); }
  window.refreshSnrHolesSelect_('');
};

window.renderSnrCropChips_ = (preferName) => {
  const box = document.getElementById('snr_crop_chips');
  const hidden = document.getElementById('snr_crop');
  if (!box || !hidden) return;
  const crops = ((window.getSowingNurseryFormOpts_() || {}).crops) || [];
  const esc = window.escSowingNurseryHtml_;
  const current = (preferName != null) ? preferName : (hidden.value || '');
  if (preferName != null) hidden.value = preferName;
  box.innerHTML = crops.map(function (c) {
    const active = String(c) === String(current);
    const safe = String(c).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    return '<button type="button" onclick="selectSnrCropChip_(\'' + safe + '\')" style="' + window.snrChipStyle_(active, 'crop') + '">' + esc(c) + '</button>';
  }).join('') || '<span style="font-size:12px;color:#888;">作物がありません。＋追加で登録できます</span>';
};

window.selectSnrCropChip_ = (crop) => {
  const hidden = document.getElementById('snr_crop');
  if (!hidden) return;
  hidden.value = crop || '';
  window.renderSnrCropChips_(crop);
  if (typeof window.onSowingNurseryCropChange_ === 'function') window.onSowingNurseryCropChange_();
};

window.renderSnrTagChips_ = () => {
  const box = document.getElementById('snr_tag_chips');
  const hidden = document.getElementById('snr_tag');
  if (!box) return;
  const crop = (document.getElementById('snr_crop') || {}).value || '';
  const esc = window.escSowingNurseryHtml_;
  if (!crop) {
    box.innerHTML = '<span style="font-size:12px;color:#888;">先に作物名を選択してください</span>';
    if (hidden) hidden.value = '';
    return;
  }
  const plans = window.getSowingNurseryPlansFiltered_(crop);
  const current = hidden ? hidden.value : '';
  const groups = [
    { key: 'soon', label: '期間前', tone: 'soon' },
    { key: 'in', label: '期間内', tone: 'in' },
    { key: 'after', label: '期間外', tone: 'after' }
  ];
  let html = '<div style="margin-bottom:8px;"><button type="button" onclick="selectSnrTagChip_(\'\')" style="' + window.snrChipStyle_(!current, 'none') + '">TAGなし</button></div>';
  groups.forEach(function (g) {
    const items = plans.filter(function (p) { return String(p.phase || '') === g.key; });
    if (!items.length) return;
    html += '<div style="margin-bottom:8px;">';
    html += '<div style="font-size:10px;font-weight:bold;color:#666;margin-bottom:4px;">' + g.label + '（' + items.length + '）</div>';
    html += '<div style="display:flex;flex-wrap:wrap;gap:6px;">';
    items.forEach(function (p) {
      const pid = String(p.planId || '');
      const active = String(current) === pid;
      const tag = p.tag || '(TAGなし)';
      const variety = p.variety ? ' / ' + p.variety : '';
      const period = String(p.sowingLabel || p.periodLabel || '').trim();
      const remain = (p.remainTrays != null) ? ' 残' + p.remainTrays : '';
      const safePid = pid.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const titleParts = [tag, p.variety || '', period, remain.trim()].filter(Boolean);
      const periodHtml = period
        ? '<span style="display:block;font-size:10px;font-weight:normal;opacity:.85;margin-top:2px;">' + esc(period) + '</span>'
        : '';
      html += '<button type="button" title="' + esc(titleParts.join(' / ')) + '" onclick="selectSnrTagChip_(\'' + safePid + '\')" style="' + window.snrChipStyle_(active, g.tone) + '">' + esc(tag) + (variety ? '<span style="opacity:.85;font-weight:normal;">' + esc(variety) + '</span>' : '') + periodHtml + '</button>';
    });
    html += '</div></div>';
  });
  if (!plans.length) html += '<div style="font-size:12px;color:#888;">この作物の予定TAGはありません（TAGなしで登録可）</div>';
  else html += '<div style="font-size:10px;color:#888;margin-top:4px;">候補 ' + plans.length + ' 件（年度内の実行済み計画）</div>';
  box.innerHTML = html;
};

window.selectSnrTagChip_ = (planId) => {
  const hidden = document.getElementById('snr_tag');
  if (hidden) hidden.value = planId || '';
  window.renderSnrTagChips_();
  if (typeof window.onSowingNurseryTagChange_ === 'function') window.onSowingNurseryTagChange_();
};


window.getSowingNurseryFormOpts_ = () => (window._sowingNurseryState && window._sowingNurseryState.formOptions) || null;

window.getSowingNurseryPlansFiltered_ = (crop) => {
  const opts = window.getSowingNurseryFormOpts_();
  const plans = (opts && opts.plans) || [];
  const c = String(crop || '').trim();
  if (!c) return plans.slice();
  return plans.filter(p => String(p.crop || '').trim() === c);
};

window.formatSowingNurseryPlanOption_ = (it) => {
  const phaseMap = { in: '期間内', soon: '期間前', after: '期間外' };
  const phase = phaseMap[it.phase] || '';
  const tag = it.tag || '(TAGなし)';
  const variety = it.variety ? '／' + it.variety : '';
  const period = String(it.sowingLabel || it.periodLabel || '').trim();
  const periodPart = period ? '／' + period : '';
  const remain = (it.remainTrays != null && it.trays)
    ? '／残' + it.remainTrays + '枚'
    : (it.trays ? '／予定' + it.trays + '枚' : '');
  return (phase ? '[' + phase + '] ' : '') + tag + variety + periodPart + remain;
};
window.buildSowingNurseryAddFormHtml_ = () => {
  const esc = window.escSowingNurseryHtml_;
  const st = window._sowingNurseryState;
  const opts = st.formOptions;
  if (!opts) {
    return `<div id="sowingNurseryAddForm" class="snr-wizard">
            <div style="color:#888; padding:20px 0; text-align:center;">フォーム用データを読み込み中...</div>
          </div>`;
  }
  const today = opts.today || (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  const catItems = window.buildSowingNurseryLocCatOptions_();
  const locNames = window.getSowingNurseryLocationNames_();
  const catOpts = catItems.map(c => `<option value="${esc(c.name)}">${esc(c.label)}</option>`).join('');
  const locMasterOpts = locNames.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
  return `<div id="sowingNurseryAddForm" class="snr-wizard">
          <div id="snr_wizard_progress" class="snr-wizard-progress"></div>
          <div id="snr_form_msg" class="snr-form-msg"></div>

          <div class="snr-step" data-step="0">
            <div class="snr-step-title">① 作物を選ぶ</div>
            <div class="snr-step-hint">登録する作物名をタップしてください</div>
            <div class="snr-field">
              <div class="snr-field-head">
                <label class="snr-label">作物名 *</label>
                <button type="button" class="snr-btn-add" onclick="toggleSowingNurseryAddCropPanel_()">＋追加</button>
              </div>
              <input type="hidden" id="snr_crop" value="">
              <div id="snr_crop_chips" class="snr-chips"></div>
              <div id="snr_add_crop_panel" class="snr-sub-panel" style="display:none;">
                <div class="snr-sub-panel-title">作物名を新規追加</div>
                <input type="text" id="snr_new_crop" class="form-input snr-input" placeholder="例: レタス・ブロッコリー">
                <div class="snr-sub-actions">
                  <button type="button" id="snr_add_crop_btn" class="snr-btn-primary" onclick="submitAddSowingNurseryCrop_()">マスタに登録</button>
                  <button type="button" class="snr-btn-ghost" onclick="toggleSowingNurseryAddCropPanel_(false)">閉じる</button>
                </div>
                <div id="snr_add_crop_msg" class="snr-inline-msg"></div>
              </div>
            </div>
          </div>

          <div class="snr-step" data-step="1">
            <div class="snr-step-title">② TAG・品種</div>
            <div class="snr-step-hint">栽培計画のTAGがあれば選んでください（なくても次へ進めます）</div>
            <div class="snr-field">
              <label class="snr-label">TAG</label>
              <input type="hidden" id="snr_tag" value="">
              <div id="snr_tag_chips" class="snr-chips"></div>
            </div>
            <div class="snr-field">
              <label class="snr-label">品種名</label>
              <input type="text" id="snr_variety" class="form-input snr-input" placeholder="TAG選択で自動、または手入力">
            </div>
            <div id="snr_period_box" class="snr-period-box" style="display:none;">
              <div class="snr-period-title">栽培時期（TAGから自動）</div>
              <div>播種期: <span id="snr_period_sow">-</span></div>
              <div>定植期: <span id="snr_period_plant">-</span></div>
              <div>収穫期: <span id="snr_period_harvest">-</span></div>
              <div id="snr_remain_hint" class="snr-remain-hint"></div>
            </div>
          </div>

          <div class="snr-step" data-step="2">
            <div class="snr-step-title">③ 育苗場所</div>
            <div class="snr-step-hint">場所カテゴリ → 区画 → 方向の順に選びます（任意）</div>
            <div class="snr-field">
              <div class="snr-field-head">
                <label class="snr-label">場所カテゴリ</label>
                <button type="button" class="snr-btn-add" onclick="toggleSowingNurseryAddLocCatPanel_()">＋追加</button>
              </div>
              <select id="snr_loc_cat" class="form-input snr-input" onchange="onSowingNurseryLocCatChange_()">
                <option value="">選択してください</option>${catOpts}
              </select>
              <div id="snr_loc_cat_link_row" class="snr-link-row" style="display:none;">
                <label class="snr-label-sm">紐づけ拠点</label>
                <div class="snr-action-row">
                  <select id="snr_loc_cat_location" class="form-input snr-input">
                    <option value="">未設定</option>${locMasterOpts}
                  </select>
                  <button type="button" class="snr-btn-secondary" onclick="submitLinkSnrLocCategoryLocation_()">紐づける</button>
                </div>
                <div id="snr_loc_cat_link_msg" class="snr-inline-msg"></div>
              </div>
              <div id="snr_add_loc_panel" class="snr-sub-panel" style="display:none;">
                <div class="snr-sub-panel-title">場所カテゴリを新規追加</div>
                <label class="snr-label-sm">場所カテゴリ名 *</label>
                <input type="text" id="snr_new_loc_cat" class="form-input snr-input" placeholder="例: ハウスA・育苗ハウス">
                <div class="snr-field-head" style="margin-top:8px;">
                  <label class="snr-label-sm">紐づけ拠点（任意）</label>
                  <button type="button" class="snr-btn-add" onclick="toggleSowingNurseryAddLocationPanel_()">＋拠点</button>
                </div>
                <select id="snr_new_loc_from_master" class="form-input snr-input">
                  <option value="">未設定</option>${locMasterOpts}
                </select>
                <div id="snr_add_location_panel" class="snr-sub-panel" style="display:none; margin-top:8px;">
                  <input type="text" id="snr_new_location_name" class="form-input snr-input" placeholder="拠点名（例: 本社農場）">
                  <div class="snr-sub-actions">
                    <button type="button" id="snr_add_location_btn" class="snr-btn-primary" onclick="submitAddSowingNurseryLocation_()">拠点マスタに登録</button>
                    <button type="button" class="snr-btn-ghost" onclick="toggleSowingNurseryAddLocationPanel_(false)">閉じる</button>
                  </div>
                  <div id="snr_add_location_msg" class="snr-inline-msg"></div>
                </div>
                <label class="snr-label-sm" style="margin-top:8px;">区画（複数可）*</label>
                <textarea id="snr_new_plot" class="form-input snr-input" rows="3" placeholder="1行1つ、またはカンマ区切り"></textarea>
                <label class="snr-label-sm" style="margin-top:8px;">方向（任意）</label>
                <div id="snr_new_dir_list" class="snr-dir-input-list"></div>
                <button type="button" class="snr-btn-add" style="margin-top:6px;" onclick="addSnrDirInputRow_('snr_new_dir_list')">＋方向を追加</button>
                <div class="snr-sub-actions">
                  <button type="button" id="snr_add_loc_btn" class="snr-btn-primary" onclick="submitAddSowingNurseryLocCategory_()">マスタに登録</button>
                  <button type="button" class="snr-btn-ghost" onclick="toggleSowingNurseryAddLocCatPanel_(false)">閉じる</button>
                </div>
                <div id="snr_add_loc_msg" class="snr-inline-msg"></div>
              </div>
            </div>
            <div class="snr-field">
              <div class="snr-field-head">
                <label class="snr-label">区画</label>
                <button type="button" class="snr-btn-add" onclick="toggleSowingNurseryAddPlotPanel_()">＋区画</button>
              </div>
              <select id="snr_plot" class="form-input snr-input" onchange="onSowingNurseryPlotChange_()">
                <option value="">場所カテゴリを選択</option>
              </select>
              <div class="snr-action-row snr-action-row-wrap">
                <button type="button" class="snr-btn-map" onclick="openSnrPlotMapPick_('select')">🗺️ 地図から選択</button>
                <button type="button" id="snr_delete_plot_btn" class="snr-btn-danger-outline" onclick="toggleSnrBulkDeletePlotPanel_()">区画を削除</button>
              </div>
              <div id="snr_delete_plot_msg" class="snr-inline-msg"></div>
              <div id="snr_bulk_delete_plot_panel" class="snr-sub-panel" style="display:none;">
                <div class="snr-sub-panel-title">区画をまとめて削除</div>
                <div class="snr-field-head" style="margin-bottom:8px;">
                  <label class="snr-label-sm" style="margin:0;">削除する区画にチェック</label>
                  <button type="button" class="snr-btn-ghost" style="min-height:36px;padding:6px 10px;font-size:12px;" onclick="toggleSnrBulkDeletePlotAll_()">全選択/解除</button>
                </div>
                <div id="snr_bulk_delete_plot_list" class="snr-bulk-check-list"></div>
                <div class="snr-sub-actions">
                  <button type="button" id="snr_bulk_delete_plot_btn" class="snr-btn-danger-outline" onclick="submitSnrBulkDeletePlots_()">選択した区画を削除</button>
                  <button type="button" class="snr-btn-ghost" onclick="toggleSnrBulkDeletePlotPanel_(false)">閉じる</button>
                </div>
                <div id="snr_bulk_delete_plot_msg" class="snr-inline-msg"></div>
              </div>
              <div id="snr_add_plot_panel" class="snr-sub-panel" style="display:none;">
                <div class="snr-sub-panel-title">区画・方向を追加</div>
                <div class="snr-step-hint" style="margin-bottom:10px;">区画は地図から追加、方向は下の枠に入力します</div>
                <button type="button" class="snr-btn-map" style="width:100%; margin-bottom:12px;" onclick="openSnrPlotMapPick_('register')">🗺️ 地図から区画を追加（複数可）</button>
                <label class="snr-label-sm">方向（任意）</label>
                <div id="snr_add_plot_dir_list" class="snr-dir-input-list"></div>
                <button type="button" class="snr-btn-add" style="margin-top:6px;" onclick="addSnrDirInputRow_('snr_add_plot_dir_list')">＋方向を追加</button>
                <div class="snr-sub-actions">
                  <button type="button" id="snr_add_plot_btn" class="snr-btn-primary" onclick="submitAddSowingNurseryPlot_()">方向だけ登録</button>
                  <button type="button" class="snr-btn-ghost" onclick="toggleSowingNurseryAddPlotPanel_(false)">閉じる</button>
                </div>
                <div id="snr_add_plot_msg" class="snr-inline-msg"></div>
              </div>
            </div>
            <div class="snr-field">
              <div class="snr-field-head">
                <label class="snr-label">方向</label>
                <button type="button" id="snr_delete_dir_btn" class="snr-btn-danger-outline" onclick="deleteSnrDirection_()">削除</button>
              </div>
              <select id="snr_direction" class="form-input snr-input">
                <option value="">場所カテゴリを選択</option>
              </select>
              <div id="snr_delete_dir_msg" class="snr-inline-msg"></div>
            </div>
          </div>

          <div class="snr-step" data-step="3">
            <div class="snr-step-title">④ 播種内容</div>
            <div class="snr-step-hint">播種日・枚数・穴数を入力してください</div>
            <div class="snr-field">
              <label class="snr-label">播種日</label>
              <input type="date" id="snr_date" class="form-input snr-input" value="${esc(today)}">
            </div>
            <div class="snr-field">
              <label class="snr-label">枚数 *</label>
              <select id="snr_trays" class="form-input snr-input" onchange="onSnrTraysSelectChange_()"></select>
              <input type="number" id="snr_trays_custom" class="form-input snr-input snr-input-custom" style="display:none;" min="1" step="1" placeholder="枚数を手入力">
            </div>
            <div class="snr-field">
              <label class="snr-label">穴数</label>
              <select id="snr_holes" class="form-input snr-input" onchange="onSnrHolesSelectChange_()"></select>
              <input type="number" id="snr_holes_custom" class="form-input snr-input snr-input-custom" style="display:none;" min="0" step="1" placeholder="穴数を手入力">
              <div class="snr-action-row snr-action-row-wrap" style="margin-top:8px;">
                <button type="button" class="snr-btn-add" onclick="snrAddHoleOption_()">＋穴数</button>
                <button type="button" class="snr-btn-ghost" onclick="snrEditHoleOption_()">編集</button>
                <button type="button" class="snr-btn-danger-outline" onclick="snrDeleteHoleOption_()">削除</button>
              </div>
            </div>
          </div>

          <div class="snr-step" data-step="4">
            <div class="snr-step-title">⑤ 確認して登録</div>
            <div class="snr-step-hint">内容を確認し、問題なければ「登録する」を押してください</div>
            <div id="snr_confirm_summary"></div>
          </div>

          <input type="hidden" id="snr_plan_id" value="">
          <button type="button" id="snr_save_btn" style="display:none;" onclick="submitSowingNurseryRecord_()"></button>

          <div class="snr-wizard-footer">
            <button type="button" id="snr_prev_btn" class="snr-btn-ghost snr-footer-btn" onclick="snrPrevStep_()">戻る</button>
            <button type="button" id="snr_next_btn" class="snr-btn-primary snr-footer-btn snr-btn-next" onclick="snrNextStep_()">次へ</button>
          </div>
        </div>`;
};

window.renderSowingNurseryAddFormIntoModal_ = (opts) => {
  opts = opts || {};
  const st = window._sowingNurseryState;
  if (!opts.keepStep) st.formStep = 0;
  const body = document.getElementById('sowingNurseryAddModalBody');
  if (!body) return;
  body.innerHTML = window.buildSowingNurseryAddFormHtml_();
  window.renderSnrCropChips_('');
  window.refreshSnrTraysSelect_('');
  window.refreshSnrHolesSelect_('');
  if (typeof window.refreshSowingNurseryTagOptions_ === 'function') {
    window.refreshSowingNurseryTagOptions_();
  }
  window.syncSnrStepUi_();
};
window.openSowingNurseryAddForm_ = async () => {
  const st = window._sowingNurseryState;
  const modal = document.getElementById('sowingNurseryAddModal');
  if (!modal) return;
  st.showAddForm = true;
  st.formStep = 0;
  st.tab = 'records';
  window.syncSowingNurseryTabButtons_();
  window.renderSowingNurseryBody_();
  modal.style.display = 'flex';
  const year = st.year || String(new Date().getFullYear());
  window.hydrateSowingNurseryCache_(year);
  if (st.formOptions && st.year === year) {
    window.renderSowingNurseryAddFormIntoModal_();
    return;
  }
  window.renderSowingNurseryAddFormIntoModal_();
  try {
    await window.refreshSowingNurseryData_(year);
    if (st.showAddForm) window.renderSowingNurseryAddFormIntoModal_();
  } catch (e) {
    window.cancelSowingNurseryAddForm_();
    if (typeof customAlert === 'function') customAlert('フォームの読込に失敗しました: ' + (e.message || e));
  }
};

window.cancelSowingNurseryAddForm_ = () => {
  window._sowingNurseryState.showAddForm = false;
  const modal = document.getElementById('sowingNurseryAddModal');
  if (modal) modal.style.display = 'none';
  const body = document.getElementById('sowingNurseryAddModalBody');
  if (body) body.innerHTML = '';
};

window.closeSowingProgressModal_ = () => {
  window.cancelSowingNurseryAddForm_();
  const modal = document.getElementById('sowingProgressModal');
  if (modal) modal.style.display = 'none';
};

window.refreshSowingNurseryTagOptions_ = () => {
  window.renderSnrTagChips_();
};
window.applySowingNurseryCropList_ = (names, preferName) => {
  const st = window._sowingNurseryState;
  if (!st || !st.formOptions) return;
  const list = (names || []).map(function (c) {
    return typeof c === 'string' ? c : String((c && c.name) || '').trim();
  }).filter(Boolean);
  const uniq = [];
  const seen = {};
  list.forEach(function (n) {
    if (seen[n]) return;
    seen[n] = true;
    uniq.push(n);
  });
  uniq.sort(function (a, b) { return String(a).localeCompare(String(b), 'ja'); });
  st.formOptions.crops = uniq;
  const keep = preferName || (document.getElementById('snr_crop') || {}).value || '';
  window.renderSnrCropChips_(keep && seen[keep] ? keep : (preferName || ''));
  if (typeof window.onSowingNurseryCropChange_ === 'function') {
    window.onSowingNurseryCropChange_();
  }
};
window.toggleSowingNurseryAddCropPanel_ = (forceShow) => {
  const panel = document.getElementById('snr_add_crop_panel');
  if (!panel) return;
  const show = (forceShow === true) ? true : (forceShow === false ? false : panel.style.display === 'none');
  panel.style.display = show ? 'block' : 'none';
  if (show) {
    const msg = document.getElementById('snr_add_crop_msg');
    if (msg) msg.textContent = '';
    setTimeout(function () {
      const el = document.getElementById('snr_new_crop');
      if (el) el.focus();
    }, 30);
  }
};

window.submitAddSowingNurseryCrop_ = async () => {
  const cropName = String((document.getElementById('snr_new_crop') || {}).value || '').trim();
  const msg = document.getElementById('snr_add_crop_msg');
  const btn = document.getElementById('snr_add_crop_btn');
  if (!cropName) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '作物名を入力してください'; }
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '登録中...'; }
  if (msg) { msg.style.color = '#6a1b9a'; msg.textContent = '作物マスタへ登録しています...'; }
  try {
    const userName = localStorage.getItem('passionMapUserName')
      || localStorage.getItem('passionMapUserId')
      || 'ユーザー';
    const list = await callGAS('manageMaster', {
      masterType: 'crop',
      manageAction: 'add',
      value: { name: cropName, density: 0, tagAbbreviation: '' },
      userName: userName
    });
    const names = Array.isArray(list)
      ? list.map(function (c) { return typeof c === 'string' ? c : String((c && c.name) || '').trim(); }).filter(Boolean)
      : [];
    if (names.indexOf(cropName) < 0) names.push(cropName);
    window.applySowingNurseryCropList_(names, cropName);
    if (msg) { msg.style.color = '#2e7d32'; msg.textContent = '「' + cropName + '」を追加しました'; }
    const input = document.getElementById('snr_new_crop');
    if (input) input.value = '';
    setTimeout(function () { window.toggleSowingNurseryAddCropPanel_(false); }, 600);
  } catch (e) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '追加に失敗: ' + (e.message || e); }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'マスタに登録'; }
  }
};

window.onSowingNurseryCropChange_ = () => {
  const tagHidden = document.getElementById('snr_tag');
  if (tagHidden) tagHidden.value = '';
  window.refreshSowingNurseryTagOptions_();
  const varietyEl = document.getElementById('snr_variety');
  const planIdEl = document.getElementById('snr_plan_id');
  const periodBox = document.getElementById('snr_period_box');
  if (varietyEl) varietyEl.value = '';
  if (planIdEl) planIdEl.value = '';
  const crop = (document.getElementById('snr_crop') || {}).value || '';
  const settings = (window.getSowingNurseryFormOpts_() || {}).cropCultSettings || [];
  const hit = settings.find(x => String(x.cropName || '') === crop);
  const holesVal = hit && hit.sowingHoles != null && hit.sowingHoles !== '' ? hit.sowingHoles : '';
  window.setSnrHolesValue_(holesVal);
  if (periodBox) periodBox.style.display = 'none';
};
window.onSowingNurseryTagChange_ = () => {
  const planId = (document.getElementById('snr_tag') || {}).value || '';
  const plans = window.getSowingNurseryPlansFiltered_((document.getElementById('snr_crop') || {}).value || '');
  const plan = plans.find(p => String(p.planId || '') === String(planId)) || null;
  const varietyEl = document.getElementById('snr_variety');
  const planIdEl = document.getElementById('snr_plan_id');
  const periodBox = document.getElementById('snr_period_box');
  if (planIdEl) planIdEl.value = plan ? (plan.planId || '') : '';
  if (varietyEl && plan) varietyEl.value = plan.variety || '';
  if (plan && plan.holes != null && plan.holes !== '') {
    window.setSnrHolesValue_(plan.holes);
  } else {
    const crop = (document.getElementById('snr_crop') || {}).value || '';
    const settings = (window.getSowingNurseryFormOpts_() || {}).cropCultSettings || [];
    const hit = settings.find(x => String(x.cropName || '') === crop);
    if (hit && hit.sowingHoles != null && hit.sowingHoles !== '') window.setSnrHolesValue_(hit.sowingHoles);
  }
  if (plan && plan.remainTrays > 0) window.refreshSnrTraysSelect_(plan.remainTrays);
  if (periodBox) {
    if (plan) {
      periodBox.style.display = 'block';
      const sowEl = document.getElementById('snr_period_sow');
      const plantEl = document.getElementById('snr_period_plant');
      const harvEl = document.getElementById('snr_period_harvest');
      const remainEl = document.getElementById('snr_remain_hint');
      if (sowEl) sowEl.textContent = plan.sowingLabel || plan.periodLabel || '-';
      if (plantEl) plantEl.textContent = plan.plantingLabel || '-';
      if (harvEl) harvEl.textContent = plan.harvestLabel || '-';
      if (remainEl) {
        remainEl.textContent = (plan.trays != null)
          ? '計画 ' + (plan.trays || 0) + '枚 ／ 実績 ' + (plan.doneTrays || 0) + '枚 ／ 残 ' + (plan.remainTrays || 0) + '枚'
          : '';
      }
    } else {
      periodBox.style.display = 'none';
    }
  }
};
window.getSowingNurseryLocCategory_ = (name) => {
  const cats = (window.getSowingNurseryFormOpts_() || {}).locationCategories || [];
  return cats.find(c => String(c.name) === String(name)) || null;
};

window.formatSnrLocCatLabel_ = (cat) => {
  const name = String((typeof cat === 'string' ? cat : (cat && cat.name)) || '').trim();
  const loc = String((cat && cat.locationName) || '').trim();
  return loc ? name + '（' + loc + '）' : name;
};

window.getSowingNurseryLocationNames_ = () => {
  const opts = window.getSowingNurseryFormOpts_() || {};
  return (opts.locations || []).map(function (l) {
    return typeof l === 'string' ? l : String((l && l.name) || '').trim();
  }).filter(Boolean);
};

window.buildSowingNurseryLocCatOptions_ = () => {
  const categories = (window.getSowingNurseryFormOpts_() || {}).locationCategories || [];
  return categories.map(function (c) {
    const name = String((c && c.name) || '').trim();
    const locationName = String((c && c.locationName) || '').trim();
    return {
      name: name,
      locationName: locationName,
      label: window.formatSnrLocCatLabel_(c)
    };
  }).filter(function (c) { return !!c.name; }).sort(function (a, b) {
    return String(a.name).localeCompare(String(b.name), 'ja');
  });
};

window.refreshSnrLocationSelects_ = (preferLoc) => {
  const esc = window.escSowingNurseryHtml_;
  const locNames = window.getSowingNurseryLocationNames_();
  ['snr_new_loc_from_master', 'snr_loc_cat_location'].forEach(function (id) {
    const sel = document.getElementById(id);
    if (!sel) return;
    const keep = preferLoc || sel.value || '';
    const emptyLabel = id === 'snr_loc_cat_location' ? '未設定' : '未設定';
    sel.innerHTML = '<option value="">' + emptyLabel + '</option>' + locNames.map(function (n) {
      return `<option value="${esc(n)}">${esc(n)}</option>`;
    }).join('');
    if (keep && locNames.some(function (n) { return String(n) === String(keep); })) {
      sel.value = keep;
    }
  });
};

window.refreshSnrLocCatSelects_ = (preferCat, preferLoc) => {
  const esc = window.escSowingNurseryHtml_;
  const catItems = window.buildSowingNurseryLocCatOptions_();
  const catSel = document.getElementById('snr_loc_cat');
  if (catSel) {
    const keep = preferCat || catSel.value || '';
    catSel.innerHTML = '<option value="">選択してください</option>' + catItems.map(function (c) {
      return `<option value="${esc(c.name)}">${esc(c.label)}</option>`;
    }).join('');
    if (keep && catItems.some(function (c) { return String(c.name) === String(keep); })) {
      catSel.value = keep;
    }
  }
  window.refreshSnrLocationSelects_(preferLoc);
};

window.applySowingNurseryLocationList_ = (list, preferName) => {
  const st = window._sowingNurseryState;
  if (!st || !st.formOptions) return;
  st.formOptions.locations = (list || []).map(function (l) {
    return typeof l === 'string' ? { name: l } : { name: String((l && l.name) || '').trim() };
  }).filter(function (l) { return !!l.name; });
  window.refreshSnrLocationSelects_(preferName);
  const masterSel = document.getElementById('snr_new_loc_from_master');
  if (preferName && masterSel) masterSel.value = preferName;
};

window.toggleSowingNurseryAddLocationPanel_ = (forceShow) => {
  const panel = document.getElementById('snr_add_location_panel');
  if (!panel) return;
  const show = (forceShow === true) ? true : (forceShow === false ? false : panel.style.display === 'none');
  panel.style.display = show ? 'block' : 'none';
  if (show) {
    const msg = document.getElementById('snr_add_location_msg');
    if (msg) msg.textContent = '';
    setTimeout(function () {
      const el = document.getElementById('snr_new_location_name');
      if (el) el.focus();
    }, 30);
  }
};

window.submitAddSowingNurseryLocation_ = async () => {
  const locName = String((document.getElementById('snr_new_location_name') || {}).value || '').trim();
  const msg = document.getElementById('snr_add_location_msg');
  const btn = document.getElementById('snr_add_location_btn');
  if (!locName) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '拠点名を入力してください'; }
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '登録中...'; }
  if (msg) { msg.style.color = '#6a1b9a'; msg.textContent = '拠点マスタへ登録しています...'; }
  try {
    const userName = localStorage.getItem('passionMapUserName')
      || localStorage.getItem('passionMapUserId')
      || 'ユーザー';
    const list = await callGAS('manageMaster', {
      masterType: 'location',
      manageAction: 'add',
      value: {
        name: locName,
        tagAbbreviation: '',
        prefecture: '',
        city: '',
        climates: [],
        climate: ''
      },
      userName: userName
    });
    window.applySowingNurseryLocationList_(Array.isArray(list) ? list : [], locName);
    const masterSel = document.getElementById('snr_new_loc_from_master');
    if (masterSel) masterSel.value = locName;
    if (msg) { msg.style.color = '#2e7d32'; msg.textContent = '「' + locName + '」を拠点マスタに追加しました'; }
    const input = document.getElementById('snr_new_location_name');
    if (input) input.value = '';
    setTimeout(function () { window.toggleSowingNurseryAddLocationPanel_(false); }, 600);
  } catch (e) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '追加に失敗: ' + (e.message || e); }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '拠点マスタに登録'; }
  }
};

/** 育苗場所マスタ一覧から場所カテゴリ構造を再構築（区画・方向のみ） */
window.rebuildSowingNurseryLocCategories_ = (list) => {
  const catMap = {};
  (list || []).forEach(function (n) {
    const cat = String(n.polyName || '').trim() || '未分類';
    if (!catMap[cat]) catMap[cat] = [];
    catMap[cat].push(n);
  });
  return Object.keys(catMap).sort(function (a, b) {
    return String(a).localeCompare(String(b), "ja");
  }).map(function (cat) {
    const rows = catMap[cat] || [];
    const plotMap = {};
    const directions = [];
    const dirSeen = {};
    let locationName = '';
    let mapLat = '';
    let mapLng = '';
    let mapZoom = '';
    rows.forEach(function (n) {
      if (!locationName && String(n.locationName || '').trim()) {
        locationName = String(n.locationName || '').trim();
      }
      if (mapLat === '' && n.mapLat !== '' && n.mapLat != null) mapLat = n.mapLat;
      if (mapLng === '' && n.mapLng !== '' && n.mapLng != null) mapLng = n.mapLng;
      if (mapZoom === '' && n.mapZoom !== '' && n.mapZoom != null) mapZoom = n.mapZoom;
      const d = String(n.direction || '').trim();
      if (d && !dirSeen[d]) { dirSeen[d] = true; directions.push(d); }
      const isDirOnly = String(n.note || '') === 'direction-only'
        || (d && String(n.name || '').trim() === d);
      if (isDirOnly) return;
      const pname = String(n.name || '').trim();
      if (!pname) return;
      if (!plotMap[pname]) {
        plotMap[pname] = { id: n.id || "", polyId: String(n.polyId || '').trim(), name: pname, direction: d, polyName: n.polyName || "", note: n.note || "", dirs: [] };
      }
      if (d && plotMap[pname].dirs.indexOf(d) < 0) plotMap[pname].dirs.push(d);
      if (!plotMap[pname].id && n.id) plotMap[pname].id = n.id;
      if (!plotMap[pname].polyId && n.polyId) plotMap[pname].polyId = String(n.polyId || '').trim();
    });
    const plots = Object.keys(plotMap).sort(function (a, b) {
      return String(a).localeCompare(String(b), "ja");
    }).map(function (k) { return plotMap[k]; });
    directions.sort(function (a, b) { return String(a).localeCompare(String(b), "ja"); });
    return { name: cat, plots: plots, directions: directions, locationName: locationName, mapLat: mapLat, mapLng: mapLng, mapZoom: mapZoom };
  });
};

window.isSnrMapPickingPlot = false;
window.snrMapPickCategory = '';
window.snrMapPickMode = 'select'; // select | register
window.snrMapSelectedFieldIds = [];

window.getSnrRegisteredPlotPolyIds_ = function (catName) {
  const cat = window.getSowingNurseryLocCategory_(catName);
  const ids = [];
  const nameById = {};
  (cat && cat.plots || []).forEach(function (pl) {
    const pid = String(pl.polyId || '').trim();
    if (!pid) return;
    if (ids.indexOf(pid) < 0) ids.push(pid);
    nameById[pid] = String(pl.name || '').trim() || pid;
  });
  return { ids: ids, nameById: nameById };
};

window.initSnrDirInputList_ = function (containerId, count) {
  const box = document.getElementById(containerId);
  if (!box) return;
  box.innerHTML = '';
  const n = Math.max(1, Number(count) || 1);
  for (let i = 0; i < n; i++) window.addSnrDirInputRow_(containerId, true);
};

window.addSnrDirInputRow_ = function (containerId, skipFocus) {
  const box = document.getElementById(containerId);
  if (!box) return;
  const row = document.createElement('div');
  row.className = 'snr-dir-input-row';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'form-input snr-input snr-dir-input';
  input.placeholder = '例: 東・西・南';
  const rm = document.createElement('button');
  rm.type = 'button';
  rm.className = 'snr-btn-danger-outline snr-dir-remove';
  rm.textContent = '削除';
  rm.onclick = function () {
    const rows = box.querySelectorAll('.snr-dir-input-row');
    if (rows.length <= 1) {
      input.value = '';
      return;
    }
    row.remove();
  };
  row.appendChild(input);
  row.appendChild(rm);
  box.appendChild(row);
  if (!skipFocus) setTimeout(function () { input.focus(); }, 30);
};

window.collectSnrDirInputValues_ = function (containerId) {
  const box = document.getElementById(containerId);
  if (!box) return [];
  const out = [];
  const seen = {};
  box.querySelectorAll('.snr-dir-input').forEach(function (el) {
    const v = String(el.value || '').trim();
    if (!v || seen[v]) return;
    seen[v] = true;
    out.push(v);
  });
  return out;
};

window.applySnrLocCatMapCenter_ = (catName) => {
  if (!map || !window.google || !google.maps) return;
  const cat = window.getSowingNurseryLocCategory_(catName);
  if (cat && cat.mapLat !== '' && cat.mapLat != null && cat.mapLng !== '' && cat.mapLng != null) {
    map.setCenter({ lat: Number(cat.mapLat), lng: Number(cat.mapLng) });
    if (cat.mapZoom !== '' && cat.mapZoom != null) map.setZoom(Number(cat.mapZoom));
    return;
  }
  const bounds = new google.maps.LatLngBounds();
  let has = false;
  (cat && cat.plots || []).forEach(function (pl) {
    const pid = String(pl.polyId || '').trim();
    if (!pid) return;
    const p = loadedPolygons[pid];
    if (p && p.coords) {
      p.coords.forEach(function (pt) { bounds.extend(pt); });
      has = true;
    }
  });
  if (!has && cat && cat.locationName) {
    Object.keys(loadedPolygons || {}).forEach(function (id) {
      const p = loadedPolygons[id];
      if (!p || p.isMarker || !p.coords) return;
      if (String(p.location || '') === String(cat.locationName)) {
        p.coords.forEach(function (pt) { bounds.extend(pt); });
        has = true;
      }
    });
  }
  if (has && !bounds.isEmpty()) map.fitBounds(bounds);
};

window.highlightSnrMapPickFields_ = function () {
  if (!window.isSnrMapPickingPlot) return;
  const mode = window.snrMapPickMode || 'select';
  const reg = window.getSnrRegisteredPlotPolyIds_(window.snrMapPickCategory);
  const registeredSet = {};
  reg.ids.forEach(function (id) { registeredSet[id] = true; });
  for (let id in loadedPolygons) {
    const p = loadedPolygons[id];
    if (p.isMarker || !p.polygon) continue;
    const val = String(p.id);
    const isSelected = window.snrMapSelectedFieldIds.indexOf(val) >= 0;
    const isRegistered = !!registeredSet[val];
    if (mode === 'select') {
      if (isSelected) {
        p.polygon.setOptions({ strokeColor: '#FFEB3B', strokeWeight: 5, fillOpacity: 0.8, clickable: true });
      } else if (isRegistered) {
        p.polygon.setOptions({ strokeColor: '#CE93D8', strokeWeight: 3, fillOpacity: 0.55, clickable: true });
      } else {
        p.polygon.setOptions({ strokeColor: '#9e9e9e', strokeWeight: 1, fillOpacity: 0.12, clickable: false });
      }
    } else {
      if (isSelected) {
        p.polygon.setOptions({ strokeColor: '#FFEB3B', strokeWeight: 4, fillOpacity: 0.75, clickable: true });
      } else if (isRegistered) {
        p.polygon.setOptions({ strokeColor: '#90CAF9', strokeWeight: 2, fillOpacity: 0.35, clickable: true });
      } else {
        const originalColor = p.color || '#4CAF50';
        p.polygon.setOptions({ strokeColor: originalColor, strokeWeight: 2, fillOpacity: 0.35, clickable: true });
      }
    }
  }
};

window.updateSnrMapPickBanner_ = function () {
  const listEl = document.getElementById('snrMapPickSelectedList');
  if (!listEl) return;
  const mode = window.snrMapPickMode || 'select';
  const names = window.snrMapSelectedFieldIds.map(function (id) {
    const p = loadedPolygons[id];
    return p ? (p.name || id) : id;
  });
  if (mode === 'select') {
    listEl.textContent = names.length ? ('選択中: ' + names[0]) : '選択中: なし（設定済み圃場を1つタップ）';
  } else {
    listEl.textContent = names.length ? ('選択中: ' + names.join(', ')) : '選択中: なし';
  }
};

window.syncSnrMapPickBannerUi_ = function () {
  const mode = window.snrMapPickMode || 'select';
  const title = document.getElementById('snrMapPickTitle');
  const hint = document.getElementById('snrMapPickHint');
  const saveBtn = document.getElementById('snrMapPickSaveCenterBtn');
  const confirmBtn = document.getElementById('snrMapPickConfirmBtn');
  if (mode === 'register') {
    if (title) title.textContent = '🗺️ 地図から区画を追加';
    if (hint) hint.textContent = '圃場をタップして選択/解除（複数可）。すでに登録済みの圃場は青っぽく表示されます';
    if (saveBtn) saveBtn.style.display = 'block';
    if (confirmBtn) confirmBtn.textContent = '区画を登録';
  } else {
    if (title) title.textContent = '🗺️ 区画を地図から選択';
    if (hint) hint.textContent = 'このカテゴリに設定済みの圃場だけ選べます（1つ）';
    if (saveBtn) saveBtn.style.display = 'none';
    if (confirmBtn) confirmBtn.textContent = 'この区画を使う';
  }
};

window.openSnrPlotMapPick_ = function (mode) {
  const catName = String((document.getElementById('snr_loc_cat') || {}).value || '').trim();
  if (!catName) {
    if (typeof customAlert === 'function') customAlert('先に場所カテゴリを選択してください');
    else alert('先に場所カテゴリを選択してください');
    return;
  }
  if (!map || !loadedPolygons || !Object.keys(loadedPolygons).length) {
    if (typeof customAlert === 'function') customAlert('地図または圃場データが読み込まれていません');
    else alert('地図または圃場データが読み込まれていません');
    return;
  }
  const pickMode = (mode === 'register') ? 'register' : 'select';
  window.isSnrMapPickingPlot = true;
  window.snrMapPickMode = pickMode;
  window.snrMapPickCategory = catName;
  window.snrMapSelectedFieldIds = [];

  if (pickMode === 'select') {
    const reg = window.getSnrRegisteredPlotPolyIds_(catName);
    if (!reg.ids.length) {
      window.isSnrMapPickingPlot = false;
      if (typeof customAlert === 'function') {
        customAlert('このカテゴリに地図紐づけ済みの区画がありません。＋区画から地図で追加してください');
      } else {
        alert('このカテゴリに地図紐づけ済みの区画がありません');
      }
      return;
    }
    const plotSel = document.getElementById('snr_plot');
    let currentName = '';
    if (plotSel && plotSel.selectedIndex >= 0) {
      const opt = plotSel.options[plotSel.selectedIndex];
      currentName = opt ? (opt.getAttribute('data-name') || opt.textContent || '') : '';
    }
    const cat = window.getSowingNurseryLocCategory_(catName);
    const currentPlot = (cat && cat.plots || []).find(function (pl) {
      return String(pl.name || '') === String(currentName);
    });
    if (currentPlot && currentPlot.polyId) {
      window.snrMapSelectedFieldIds = [String(currentPlot.polyId)];
    }
  }

  const addModal = document.getElementById('sowingNurseryAddModal');
  const progressModal = document.getElementById('sowingProgressModal');
  if (addModal) addModal.style.display = 'none';
  if (progressModal) progressModal.style.display = 'none';
  const banner = document.getElementById('snrMapPickBanner');
  const catLabel = document.getElementById('snrMapPickCatLabel');
  const msg = document.getElementById('snrMapPickMsg');
  if (catLabel) catLabel.textContent = '場所カテゴリ: ' + catName;
  if (msg) msg.textContent = '';
  if (banner) banner.style.display = 'flex';
  window.syncSnrMapPickBannerUi_();
  window.applySnrLocCatMapCenter_(catName);
  window.highlightSnrMapPickFields_();
  window.updateSnrMapPickBanner_();
};

window.handleSnrPlotMapToggle_ = function (p) {
  if (!window.isSnrMapPickingPlot || !p || p.isMarker) return;
  const val = String(p.id);
  const mode = window.snrMapPickMode || 'select';
  if (mode === 'select') {
    const reg = window.getSnrRegisteredPlotPolyIds_(window.snrMapPickCategory);
    if (reg.ids.indexOf(val) < 0) {
      if (typeof customAlert === 'function') customAlert('設定済みの圃場だけ選択できます');
      return;
    }
    window.snrMapSelectedFieldIds = (window.snrMapSelectedFieldIds[0] === val) ? [] : [val];
  } else {
    const idx = window.snrMapSelectedFieldIds.indexOf(val);
    if (idx >= 0) window.snrMapSelectedFieldIds.splice(idx, 1);
    else window.snrMapSelectedFieldIds.push(val);
  }
  window.highlightSnrMapPickFields_();
  window.updateSnrMapPickBanner_();
};

window.exitSnrPlotMapPick_ = function (reopenModal) {
  window.isSnrMapPickingPlot = false;
  window.snrMapPickCategory = '';
  window.snrMapPickMode = 'select';
  window.snrMapSelectedFieldIds = [];
  const banner = document.getElementById('snrMapPickBanner');
  if (banner) banner.style.display = 'none';
  for (let id in loadedPolygons) {
    const p = loadedPolygons[id];
    if (p && p.polygon) p.polygon.setOptions({ clickable: true });
  }
  if (typeof updateMapVisuals === 'function') updateMapVisuals();
  if (reopenModal) {
    const progressModal = document.getElementById('sowingProgressModal');
    const addModal = document.getElementById('sowingNurseryAddModal');
    const st = window._sowingNurseryState;
    if (progressModal) progressModal.style.display = 'flex';
    if (st && st.showAddForm && addModal) addModal.style.display = 'flex';
  }
};

window.saveSnrLocCatMapCenter_ = async function () {
  const catName = String(window.snrMapPickCategory || (document.getElementById('snr_loc_cat') || {}).value || '').trim();
  const msg = document.getElementById('snrMapPickMsg');
  if (!catName || !map) return;
  const center = map.getCenter();
  const payload = {
    mapLat: center.lat(),
    mapLng: center.lng(),
    mapZoom: map.getZoom()
  };
  if (msg) { msg.style.color = '#fff'; msg.textContent = '初期位置を保存中...'; }
  try {
    const userName = localStorage.getItem('passionMapUserName')
      || localStorage.getItem('passionMapUserId')
      || 'ユーザー';
    const list = await callGAS('manageMaster', {
      masterType: 'nurseryLocation',
      manageAction: 'edit',
      value: { originalName: catName, newData: payload },
      userName: userName
    });
    window.applySowingNurseryLocMasterList_(Array.isArray(list) ? list : [], catName, '');
    if (msg) { msg.style.color = '#c8e6c9'; msg.textContent = 'このカテゴリの地図初期位置を保存しました'; }
  } catch (e) {
    if (msg) { msg.style.color = '#ffcdd2'; msg.textContent = '保存失敗: ' + (e.message || e); }
  }
};

window.confirmSnrPlotMapSelect_ = function () {
  const catName = String(window.snrMapPickCategory || '').trim();
  const id = window.snrMapSelectedFieldIds[0] || '';
  if (!id) {
    if (typeof customAlert === 'function') customAlert('圃場を1つ選択してください');
    else alert('圃場を1つ選択してください');
    return;
  }
  const cat = window.getSowingNurseryLocCategory_(catName);
  const plot = (cat && cat.plots || []).find(function (pl) {
    return String(pl.polyId || '') === String(id);
  });
  const plotName = plot ? String(plot.name || '') : ((loadedPolygons[id] && loadedPolygons[id].name) || id);
  window.exitSnrPlotMapPick_(true);
  const plotSel = document.getElementById('snr_plot');
  if (plotSel && plotName) {
    let found = false;
    for (let i = 0; i < plotSel.options.length; i++) {
      const opt = plotSel.options[i];
      if (String(opt.getAttribute('data-name') || '') === plotName
        || String(opt.value) === plotName
        || String(opt.textContent || '') === plotName) {
        plotSel.selectedIndex = i;
        found = true;
        break;
      }
    }
    if (!found) {
      for (let i = 0; i < plotSel.options.length; i++) {
        if (String(plotSel.options[i].value) === String(id)) {
          plotSel.selectedIndex = i;
          found = true;
          break;
        }
      }
    }
    if (typeof window.onSowingNurseryPlotChange_ === 'function') {
      window.onSowingNurseryPlotChange_();
    }
  }
};

window.confirmSnrPlotMapPick_ = async function () {
  if ((window.snrMapPickMode || 'select') === 'select') {
    window.confirmSnrPlotMapSelect_();
    return;
  }
  const catName = String(window.snrMapPickCategory || '').trim();
  const msg = document.getElementById('snrMapPickMsg');
  if (!catName) return;
  const cat = window.getSowingNurseryLocCategory_(catName);
  const existingPolyIds = {};
  const existingNames = {};
  (cat && cat.plots || []).forEach(function (pl) {
    if (pl.polyId) existingPolyIds[String(pl.polyId)] = true;
    if (pl.name) existingNames[String(pl.name)] = true;
  });
  const dirNames = window.collectSnrDirInputValues_('snr_add_plot_dir_list');
  const selectedPlots = [];
  window.snrMapSelectedFieldIds.forEach(function (id) {
    const p = loadedPolygons[id];
    if (!p || p.isMarker) return;
    if (existingPolyIds[id] || existingNames[p.name]) return;
    selectedPlots.push({ name: p.name || id, polyId: id });
  });
  if (!selectedPlots.length) {
    if (typeof customAlert === 'function') customAlert('新しく登録する圃場がありません（未選択、または既に登録済み）');
    else alert('新しく登録する圃場がありません');
    return;
  }
  const plotItems = [];
  selectedPlots.forEach(function (sp) {
    if (dirNames.length) {
      dirNames.forEach(function (d) {
        plotItems.push({ name: sp.name, polyId: sp.polyId, direction: d, note: '' });
      });
    } else {
      plotItems.push({ name: sp.name, polyId: sp.polyId, direction: '', note: '' });
    }
  });
  if (msg) { msg.style.color = '#fff'; msg.textContent = plotItems.length + '件を登録中...'; }
  try {
    const userName = localStorage.getItem('passionMapUserName')
      || localStorage.getItem('passionMapUserId')
      || 'ユーザー';
    const center = map.getCenter();
    const list = await callGAS('manageMaster', {
      masterType: 'nurseryLocation',
      manageAction: 'add',
      value: {
        polyName: catName,
        locationName: cat ? (cat.locationName || '') : '',
        mapLat: (cat && cat.mapLat !== '' && cat.mapLat != null) ? cat.mapLat : center.lat(),
        mapLng: (cat && cat.mapLng !== '' && cat.mapLng != null) ? cat.mapLng : center.lng(),
        mapZoom: (cat && cat.mapZoom !== '' && cat.mapZoom != null) ? cat.mapZoom : map.getZoom(),
        plots: plotItems
      },
      userName: userName
    });
    window.exitSnrPlotMapPick_(true);
    window.applySowingNurseryLocMasterList_(Array.isArray(list) ? list : [], catName, selectedPlots[0].name);
    if (typeof window.initSnrDirInputList_ === 'function') {
      window.initSnrDirInputList_('snr_add_plot_dir_list', 1);
    }
    if (typeof customAlert === 'function') customAlert('区画を ' + selectedPlots.length + ' 件登録しました');
  } catch (e) {
    if (msg) { msg.style.color = '#ffcdd2'; msg.textContent = '登録失敗: ' + (e.message || e); }
  }
};

window.cancelSnrPlotMapPick_ = function () {
  window.exitSnrPlotMapPick_(true);
};
window.applySowingNurseryLocMasterList_ = (list, preferCat, preferPlotId) => {
  const st = window._sowingNurseryState;
  if (!st || !st.formOptions) return;
  st.formOptions.nurseryLocations = list || [];
  st.formOptions.locationCategories = window.rebuildSowingNurseryLocCategories_(list);
  window.refreshSnrLocCatSelects_(preferCat, '');
  if (typeof window.onSowingNurseryLocCatChange_ === 'function') {
    window.onSowingNurseryLocCatChange_();
  }
  if (preferPlotId) {
    const plotSel = document.getElementById('snr_plot');
    if (plotSel) {
      for (let i = 0; i < plotSel.options.length; i++) {
        if (String(plotSel.options[i].value) === String(preferPlotId)
          || String(plotSel.options[i].getAttribute('data-name') || '') === String(preferPlotId)) {
          plotSel.selectedIndex = i;
          break;
        }
      }
      if (typeof window.onSowingNurseryPlotChange_ === 'function') {
        window.onSowingNurseryPlotChange_();
      }
    }
  }
};

window.toggleSowingNurseryAddLocCatPanel_ = (forceShow) => {
  const panel = document.getElementById('snr_add_loc_panel');
  if (!panel) return;
  const show = (forceShow === true) ? true : (forceShow === false ? false : panel.style.display === 'none');
  panel.style.display = show ? 'block' : 'none';
  if (show) {
    const plotPanel = document.getElementById('snr_add_plot_panel');
    if (plotPanel) plotPanel.style.display = 'none';
    const msg = document.getElementById('snr_add_loc_msg');
    if (msg) msg.textContent = '';
    window.initSnrDirInputList_('snr_new_dir_list', 1);
    setTimeout(function () {
      const el = document.getElementById('snr_new_loc_cat');
      if (el) el.focus();
    }, 30);
  }
};

window.toggleSowingNurseryAddPlotPanel_ = (forceShow) => {
  const panel = document.getElementById('snr_add_plot_panel');
  if (!panel) return;
  const catName = (document.getElementById('snr_loc_cat') || {}).value || '';
  if (!catName && forceShow !== false) {
    if (typeof customAlert === 'function') customAlert('先に場所カテゴリを選択するか、＋追加で新規カテゴリを作ってください');
    else alert('先に場所カテゴリを選択してください');
    return;
  }
  const show = (forceShow === true) ? true : (forceShow === false ? false : panel.style.display === 'none');
  panel.style.display = show ? 'block' : 'none';
  if (show) {
    const locPanel = document.getElementById('snr_add_loc_panel');
    if (locPanel) locPanel.style.display = 'none';
    const bulkPanel = document.getElementById('snr_bulk_delete_plot_panel');
    if (bulkPanel) bulkPanel.style.display = 'none';
    const msg = document.getElementById('snr_add_plot_msg');
    if (msg) msg.textContent = '';
    window.initSnrDirInputList_('snr_add_plot_dir_list', 1);
  }
};

window.parseSowingNurseryPlotNames_ = (raw) => {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return [];
  const parts = text.split(/[\n\r,、，]+/);
  const out = [];
  const seen = {};
  parts.forEach(function (p) {
    const name = String(p || '').trim();
    if (!name || seen[name]) return;
    seen[name] = true;
    out.push(name);
  });
  return out;
};

window.parseSowingNurseryDirNames_ = (raw) => window.parseSowingNurseryPlotNames_(raw);

/** 区画×方向の組み合わせを作る（どちらか一方だけでも可） */
/** 区画×方向の組み合わせを作る */
window.buildSowingNurseryPlotDirItems_ = (plotNames, dirNames) => {
  const plots = Array.isArray(plotNames) ? plotNames.filter(Boolean) : [];
  const dirs = Array.isArray(dirNames) ? dirNames.filter(Boolean) : [];
  const items = [];
  const seen = {};
  const push = (name, direction) => {
    const n = String(name || '').trim();
    if (!n) return;
    const d = String(direction || '').trim();
    const key = n + '\t' + d;
    if (seen[key]) return;
    seen[key] = true;
    items.push({ name: n, direction: d, note: "" });
  };
  if (plots.length && dirs.length) {
    plots.forEach(function (p) { dirs.forEach(function (d) { push(p, d); }); });
  } else if (plots.length) {
    plots.forEach(function (p) { push(p, ""); });
  }
  return items;
};
window.getSowingNurseryExistingPlotNames_ = (catName) => {
  const cat = window.getSowingNurseryLocCategory_(catName);
  if (!cat) return [];
  const names = [];
  const seen = {};
  (cat.plots || []).forEach(function (p) {
    const n = String(p.name || '').trim();
    if (!n || p.note === 'direction-only' || n === p.direction) return;
    if (seen[n]) return;
    seen[n] = true;
    names.push(n);
  });
  return names;
};
window.submitAddSowingNurseryLocCategory_ = async () => {
  const catName = String((document.getElementById('snr_new_loc_cat') || {}).value || '').trim();
  const locationName = String((document.getElementById('snr_new_loc_from_master') || {}).value || '').trim();
  const plotNames = window.parseSowingNurseryPlotNames_((document.getElementById('snr_new_plot') || {}).value || '');
  const dirNames = window.collectSnrDirInputValues_('snr_new_dir_list');
  const msg = document.getElementById('snr_add_loc_msg');
  const btn = document.getElementById('snr_add_loc_btn');
  if (!catName) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '場所カテゴリ名を入力してください'; }
    return;
  }
  if (!plotNames.length && !dirNames.length) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '区画または方向を1つ以上入力してください'; }
    return;
  }
  if (!plotNames.length && dirNames.length) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '新規カテゴリでは区画を1つ以上入力してください（方向は任意・複数可）'; }
    return;
  }
  const plotItems = window.buildSowingNurseryPlotDirItems_(plotNames, dirNames);
  if (!plotItems.length) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '登録できる区画・方向がありません'; }
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '登録中...'; }
  if (msg) { msg.style.color = '#6a1b9a'; msg.textContent = '育苗場所マスタへ' + plotItems.length + '件登録しています...'; }
  try {
    const userName = localStorage.getItem('passionMapUserName')
      || localStorage.getItem('passionMapUserId')
      || 'ユーザー';
    const list = await callGAS('manageMaster', {
      masterType: 'nurseryLocation',
      manageAction: 'add',
      value: {
        polyId: '',
        polyName: catName,
        locationName: locationName,
        note: '',
        plots: plotItems
      },
      userName: userName
    });
    window.applySowingNurseryLocMasterList_(Array.isArray(list) ? list : [], catName, plotNames[0] || plotItems[0].name);
    if (msg) {
      msg.style.color = '#2e7d32';
      msg.textContent = '「' + catName + '」に区画 ' + plotNames.length + ' / 方向 ' + dirNames.length + '（計 ' + plotItems.length + '件）を追加しました';
    }
    const catInput = document.getElementById('snr_new_loc_cat');
    const masterSel = document.getElementById('snr_new_loc_from_master');
    const plotInput = document.getElementById('snr_new_plot');
    if (catInput) catInput.value = '';
    if (masterSel) masterSel.value = '';
    if (plotInput) plotInput.value = '';
    window.initSnrDirInputList_('snr_new_dir_list', 1);
    setTimeout(function () { window.toggleSowingNurseryAddLocCatPanel_(false); }, 600);
  } catch (e) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '追加に失敗: ' + (e.message || e); }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'マスタに登録'; }
  }
};
window.submitAddSowingNurseryPlot_ = async () => {
  const catName = String((document.getElementById('snr_loc_cat') || {}).value || '').trim();
  const dirNames = window.collectSnrDirInputValues_('snr_add_plot_dir_list');
  const msg = document.getElementById('snr_add_plot_msg');
  const btn = document.getElementById('snr_add_plot_btn');
  if (!catName) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '場所カテゴリを選択してください'; }
    return;
  }
  if (!dirNames.length) {
    if (msg) {
      msg.style.color = '#c62828';
      msg.textContent = '方向を入力するか、「地図から区画を追加」で区画を登録してください';
    }
    return;
  }
  const plotNames = window.getSowingNurseryExistingPlotNames_(catName);
  if (!plotNames.length) {
    if (msg) {
      msg.style.color = '#c62828';
      msg.textContent = '既存区画がありません。先に「地図から区画を追加」で区画を登録してください';
    }
    return;
  }
  const plotItems = window.buildSowingNurseryPlotDirItems_(plotNames, dirNames);
  if (!plotItems.length) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '登録できる方向がありません'; }
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '登録中...'; }
  if (msg) { msg.style.color = '#6a1b9a'; msg.textContent = plotItems.length + '件を登録しています...'; }
  try {
    const userName = localStorage.getItem('passionMapUserName')
      || localStorage.getItem('passionMapUserId')
      || 'ユーザー';
    const cat = window.getSowingNurseryLocCategory_(catName);
    const locationName = cat ? String(cat.locationName || '').trim() : '';
    const list = await callGAS('manageMaster', {
      masterType: 'nurseryLocation',
      manageAction: 'add',
      value: {
        polyId: '',
        polyName: catName,
        locationName: locationName,
        note: '',
        plots: plotItems
      },
      userName: userName
    });
    window.applySowingNurseryLocMasterList_(Array.isArray(list) ? list : [], catName, plotNames[0] || "");
    if (msg) {
      msg.style.color = '#2e7d32';
      msg.textContent = '方向を既存区画へ追加しました（' + plotItems.length + '件）';
    }
    window.initSnrDirInputList_('snr_add_plot_dir_list', 1);
    setTimeout(function () { window.toggleSowingNurseryAddPlotPanel_(false); }, 600);
  } catch (e) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '追加に失敗: ' + (e.message || e); }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '方向だけ登録'; }
  }
};
window.onSowingNurseryLocCatChange_ = () => {
  const catName = (document.getElementById('snr_loc_cat') || {}).value || '';
  const cat = window.getSowingNurseryLocCategory_(catName);
  const plotSel = document.getElementById('snr_plot');
  const dirSel = document.getElementById('snr_direction');
  const linkRow = document.getElementById('snr_loc_cat_link_row');
  const linkSel = document.getElementById('snr_loc_cat_location');
  const linkMsg = document.getElementById('snr_loc_cat_link_msg');
  const esc = window.escSowingNurseryHtml_;
  if (linkMsg) linkMsg.textContent = '';
  if (linkRow) linkRow.style.display = catName ? 'block' : 'none';
  if (linkSel && cat) linkSel.value = String(cat.locationName || '');
  if (!plotSel || !dirSel) return;
  if (!cat) {
    plotSel.innerHTML = '<option value="">場所カテゴリを選択</option>';
    dirSel.innerHTML = '<option value="">場所カテゴリを選択</option>';
    if (linkSel) linkSel.value = '';
    return;
  }
  const plots = cat.plots || [];
  plotSel.innerHTML = '<option value="">選択してください</option>' + plots.map(p => {
    return `<option value="${esc(p.name || p.id)}" data-name="${esc(p.name || "")}" data-dirs="${esc((p.dirs || []).join("|"))}">${esc(p.name || p.id)}</option>`;
  }).join("");
  const dirs = cat.directions || [];
  dirSel.innerHTML = '<option value="">選択してください</option>' + dirs.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
  const bulkPanel = document.getElementById('snr_bulk_delete_plot_panel');
  if (bulkPanel && bulkPanel.style.display !== 'none') {
    window.renderSnrBulkDeletePlotList_();
  }
};

window.submitLinkSnrLocCategoryLocation_ = async () => {
  const catName = String((document.getElementById('snr_loc_cat') || {}).value || '').trim();
  const locationName = String((document.getElementById('snr_loc_cat_location') || {}).value || '').trim();
  const msg = document.getElementById('snr_loc_cat_link_msg');
  if (!catName) {
    if (typeof customAlert === 'function') customAlert('場所カテゴリを選択してください');
    else alert('場所カテゴリを選択してください');
    return;
  }
  if (msg) { msg.style.color = '#6a1b9a'; msg.textContent = '拠点を紐づけています...'; }
  try {
    const userName = localStorage.getItem('passionMapUserName')
      || localStorage.getItem('passionMapUserId')
      || 'ユーザー';
    const list = await callGAS('manageMaster', {
      masterType: 'nurseryLocation',
      manageAction: 'edit',
      value: {
        originalName: catName,
        newData: { locationName: locationName }
      },
      userName: userName
    });
    window.applySowingNurseryLocMasterList_(Array.isArray(list) ? list : [], catName, '');
    if (msg) {
      msg.style.color = '#2e7d32';
      msg.textContent = locationName
        ? '「' + catName + '」に拠点「' + locationName + '」を紐づけました'
        : '「' + catName + '」の拠点紐づけを解除しました';
    }
  } catch (e) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '紐づけに失敗: ' + (e.message || e); }
  }
};

window.onSowingNurseryPlotChange_ = () => {
  const plotSel = document.getElementById('snr_plot');
  const dirSel = document.getElementById('snr_direction');
  if (!plotSel || !dirSel) return;
  const opt = plotSel.options[plotSel.selectedIndex];
  const dirsCsv = opt ? (opt.getAttribute('data-dirs') || '') : '';
  const plotDirs = dirsCsv ? dirsCsv.split('|').filter(Boolean) : [];
  // 区画に紐づく方向が1つだけのときだけ自動選択（複数なら手で選ぶ）
  if (plotDirs.length === 1) {
    const dir = plotDirs[0];
    let found = false;
    for (let i = 0; i < dirSel.options.length; i++) {
      if (dirSel.options[i].value === dir) { found = true; break; }
    }
    if (!found) {
      const o = document.createElement("option");
      o.value = dir; o.textContent = dir; dirSel.appendChild(o);
    }
    dirSel.value = dir;
  }
};

window.renderSnrBulkDeletePlotList_ = () => {
  const list = document.getElementById('snr_bulk_delete_plot_list');
  if (!list) return;
  const catName = (document.getElementById('snr_loc_cat') || {}).value || '';
  const cat = window.getSowingNurseryLocCategory_(catName);
  const plots = (cat && cat.plots) || [];
  const esc = window.escSowingNurseryHtml_;
  if (!catName) {
    list.innerHTML = '<div style="font-size:12px;color:#888;">先に場所カテゴリを選択してください</div>';
    return;
  }
  if (!plots.length) {
    list.innerHTML = '<div style="font-size:12px;color:#888;">このカテゴリに区画がありません</div>';
    return;
  }
  list.innerHTML = plots.map(function (p, i) {
    const name = String(p.name || p.id || '').trim();
    if (!name) return '';
    const id = 'snr_bulk_plot_' + i;
    const dirs = (p.dirs || []).filter(Boolean);
    const dirHint = dirs.length ? ' <span style="color:#888;font-weight:normal;">（方向: ' + esc(dirs.join('・')) + '）</span>' : '';
    return '<label class="snr-bulk-check-item" for="' + id + '">'
      + '<input type="checkbox" id="' + id + '" class="snr-bulk-plot-check" value="' + esc(name) + '">'
      + '<span>' + esc(name) + dirHint + '</span></label>';
  }).join('');
};

window.toggleSnrBulkDeletePlotPanel_ = (forceShow) => {
  const panel = document.getElementById('snr_bulk_delete_plot_panel');
  if (!panel) return;
  const catName = (document.getElementById('snr_loc_cat') || {}).value || '';
  if (!catName && forceShow !== false) {
    if (typeof customAlert === 'function') customAlert('場所カテゴリを選択してください');
    else alert('場所カテゴリを選択してください');
    return;
  }
  const show = (forceShow === true) ? true : (forceShow === false ? false : panel.style.display === 'none');
  panel.style.display = show ? 'block' : 'none';
  if (show) {
    const addPanel = document.getElementById('snr_add_plot_panel');
    if (addPanel) addPanel.style.display = 'none';
    const msg = document.getElementById('snr_bulk_delete_plot_msg');
    if (msg) msg.textContent = '';
    window.renderSnrBulkDeletePlotList_();
  }
};

window.toggleSnrBulkDeletePlotAll_ = () => {
  const checks = document.querySelectorAll('#snr_bulk_delete_plot_list .snr-bulk-plot-check');
  if (!checks.length) return;
  let allOn = true;
  checks.forEach(function (c) { if (!c.checked) allOn = false; });
  checks.forEach(function (c) { c.checked = !allOn; });
};

window.submitSnrBulkDeletePlots_ = async () => {
  const catName = (document.getElementById('snr_loc_cat') || {}).value || '';
  const btn = document.getElementById('snr_bulk_delete_plot_btn');
  const msg = document.getElementById('snr_bulk_delete_plot_msg')
    || document.getElementById('snr_delete_plot_msg');
  if (!catName) {
    if (typeof customAlert === 'function') customAlert('場所カテゴリを選択してください');
    else alert('場所カテゴリを選択してください');
    return;
  }
  const plotNames = [];
  document.querySelectorAll('#snr_bulk_delete_plot_list .snr-bulk-plot-check:checked').forEach(function (c) {
    const n = String(c.value || '').trim();
    if (n) plotNames.push(n);
  });
  if (!plotNames.length) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '削除する区画を選択してください'; }
    return;
  }
  const preview = plotNames.length <= 5
    ? plotNames.join('、')
    : plotNames.slice(0, 5).join('、') + ' ほか' + (plotNames.length - 5) + '件';
  if (!confirm('区画を ' + plotNames.length + ' 件削除しますか？\n（' + preview + '）\n紐づく方向もすべて削除されます。')) return;
  if (btn) { btn.disabled = true; btn.textContent = '削除中...'; }
  if (msg) { msg.style.color = '#6a1b9a'; msg.textContent = '削除中...（' + plotNames.length + '件）'; }
  try {
    const userName = localStorage.getItem('passionMapUserName')
      || localStorage.getItem('passionMapUserId')
      || 'ユーザー';
    const list = await callGAS('manageMaster', {
      masterType: 'nurseryLocation',
      manageAction: 'delete',
      value: { polyName: catName, plotNames: plotNames },
      userName: userName
    });
    window.applySowingNurseryLocMasterList_(list, catName, '');
    window.renderSnrBulkDeletePlotList_();
    if (msg) {
      msg.style.color = '#2e7d32';
      msg.textContent = '区画を ' + plotNames.length + ' 件削除しました';
    }
    const remain = ((window.getSowingNurseryLocCategory_(catName) || {}).plots || []).length;
    if (!remain) setTimeout(function () { window.toggleSnrBulkDeletePlotPanel_(false); }, 600);
  } catch (e) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '削除に失敗: ' + (e.message || e); }
    if (typeof customAlert === 'function') customAlert('削除に失敗: ' + (e.message || e));
    else alert('削除に失敗: ' + (e.message || e));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '選択した区画を削除'; }
  }
};

window.deleteSnrPlot_ = async () => {
  window.toggleSnrBulkDeletePlotPanel_(true);
};

window.deleteSnrDirection_ = async () => {
  const catName = (document.getElementById('snr_loc_cat') || {}).value || '';
  const dirSel = document.getElementById('snr_direction');
  const btn = document.getElementById('snr_delete_dir_btn');
  const msg = document.getElementById('snr_delete_dir_msg');
  if (!catName) {
    if (typeof customAlert === 'function') customAlert('場所カテゴリを選択してください');
    else alert('場所カテゴリを選択してください');
    return;
  }
  if (!dirSel || !dirSel.value) {
    if (typeof customAlert === 'function') customAlert('削除する方向を選択してください');
    else alert('削除する方向を選択してください');
    return;
  }
  const direction = dirSel.value;
  const confirmMsg = '方向「' + direction + '」を、この場所カテゴリの全区画から削除しますか？';
  if (!confirm(confirmMsg)) return;
  if (btn) { btn.disabled = true; btn.textContent = '削除中...'; }
  if (msg) { msg.style.color = '#6a1b9a'; msg.textContent = '削除中...'; }
  try {
    const userName = localStorage.getItem('passionMapUserName')
      || localStorage.getItem('passionMapUserId')
      || 'ユーザー';
    const list = await callGAS('manageMaster', {
      masterType: 'nurseryLocation',
      manageAction: 'delete',
      value: { polyName: catName, direction: direction },
      userName: userName
    });
    window.applySowingNurseryLocMasterList_(list, catName, '');
    if (msg) { msg.style.color = '#2e7d32'; msg.textContent = '方向「' + direction + '」を削除しました'; }
  } catch (e) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '削除に失敗: ' + (e.message || e); }
    if (typeof customAlert === 'function') customAlert('削除に失敗: ' + (e.message || e));
    else alert('削除に失敗: ' + (e.message || e));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '削除'; }
  }
};
/** 育苗記録などの待ち画面（追加中／更新中） */
window.showSowingNurseryBusyOverlay_ = (label, opts) => {
  opts = opts || {};
  let el = document.getElementById('sowingNurseryBusyOverlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'sowingNurseryBusyOverlay';
    document.body.appendChild(el);
  }
  const text = String(label || '追加中です…');
  const accent = String(opts.accent || '#6a1b9a');
  const ring = String(opts.ring || '#e1bee7');
  const sub = String(opts.sub || '育苗記録を保存しています');
  el.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.5); z-index:14000; display:flex; justify-content:center; align-items:center; padding:16px; box-sizing:border-box;';
  el.innerHTML = `<div style="background:#fff; color:#333; width:100%; max-width:320px; border-radius:12px; padding:28px 24px; text-align:center; box-shadow:0 10px 28px rgba(0,0,0,0.28);">
      <div style="width:36px; height:36px; margin:0 auto 14px; border:3px solid ${ring}; border-top-color:${accent}; border-radius:50%; animation:snrBusySpin 0.8s linear infinite;"></div>
      <div style="font-size:17px; font-weight:bold; color:${accent}; letter-spacing:0.02em;">${text}</div>
      <div style="font-size:12px; color:#888; margin-top:8px; line-height:1.4;">${sub}</div>
    </div>
    <style>@keyframes snrBusySpin{to{transform:rotate(360deg)}}</style>`;
  return el;
};
window.hideSowingNurseryBusyOverlay_ = () => {
  const el = document.getElementById('sowingNurseryBusyOverlay');
  if (el) el.remove();
};

window.submitSowingNurseryRecord_ = async () => {
  const st = window._sowingNurseryState;
  if (st.formBusy) return;
  const msg = document.getElementById('snr_form_msg');
  const btn = document.getElementById('snr_next_btn') || document.getElementById('snr_save_btn');
  const crop = (document.getElementById('snr_crop') || {}).value || '';
  const planId = (document.getElementById('snr_tag') || {}).value || (document.getElementById('snr_plan_id') || {}).value || '';
  const plansForTag = window.getSowingNurseryPlansFiltered_(crop);
  const planForTag = plansForTag.find(p => String(p.planId || '') === String(planId)) || null;
  const tag = planForTag ? (planForTag.tag || '') : '';
  const variety = (document.getElementById('snr_variety') || {}).value || '';
  const plotSel = document.getElementById('snr_plot');
  const plotOpt = plotSel && plotSel.selectedIndex >= 0 ? plotSel.options[plotSel.selectedIndex] : null;
  const nurseryName = plotOpt ? (plotOpt.getAttribute('data-name') || plotOpt.textContent || '') : '';
  const direction = (document.getElementById('snr_direction') || {}).value || '';
  const sowingDate = (document.getElementById('snr_date') || {}).value || '';
  const trays = window.getSnrTraysValue_();
  const holesRaw = window.getSnrHolesValue_();
  if (!crop) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '作物名を選択してください'; }
    return;
  }
  // TAGは任意（予定にない播種も作物名だけで登録可）
  if (!(trays > 0)) {
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '枚数を選択してください'; }
    return;
  }
  st.formBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = '追加中…'; }
  if (msg) { msg.style.color = '#6a1b9a'; msg.textContent = '追加中です…'; }
  const busyStartedAt = Date.now();
  window.showSowingNurseryBusyOverlay_('追加中です…', {
    accent: '#6a1b9a',
    ring: '#e1bee7',
    sub: '育苗記録を保存しています'
  });
  const endBusy_ = async () => {
    const minMs = 450;
    const elapsed = Date.now() - busyStartedAt;
    if (elapsed < minMs) await new Promise(r => setTimeout(r, minMs - elapsed));
    window.hideSowingNurseryBusyOverlay_();
  };
  try {
    const userName = localStorage.getItem('passionMapUserName') || 'ユーザー';
    const nowD = new Date();
    const todayYmd = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}-${String(nowD.getDate()).padStart(2, '0')}`;
    const effDate = sowingDate || todayYmd;
    const saveRes = await callGAS('saveSowingRecord', {
      userName: userName,
      sowingRecord: {
        tag: tag,
        cropName: crop,
        variety: variety,
        nurseryName: nurseryName,
        direction: direction,
        sowingDate: effDate,
        trays: trays,
        holes: holesRaw === '' || holesRaw == null ? '' : holesRaw,
        planId: planId,
        note: ''
      }
    });
    st.showAddForm = false;
    window.cancelSowingNurseryAddForm_();
    const year = st.year || String(nowD.getFullYear());
    st.year = year;
    if (!st.data) st.data = { cropSummary: [], rows: [], records: [] };
    if (!Array.isArray(st.data.records)) st.data.records = [];
    const recordedAt = `${nowD.getFullYear()}/${String(nowD.getMonth() + 1).padStart(2, '0')}/${String(nowD.getDate()).padStart(2, '0')} ${String(nowD.getHours()).padStart(2, '0')}:${String(nowD.getMinutes()).padStart(2, '0')}:${String(nowD.getSeconds()).padStart(2, '0')}`;
    st.data.records.unshift({
      recordedAt: recordedAt,
      author: userName,
      tag: tag,
      cropName: crop,
      variety: variety,
      nurseryName: nurseryName,
      direction: direction,
      sowingDate: effDate,
      trays: trays,
      holes: holesRaw === '' || holesRaw == null ? '' : holesRaw,
      planId: planId,
      recordId: (saveRes && saveRes.recordId) || '',
      note: ''
    });
    window.saveSowingNurseryCache_();
    window.renderSowingNurseryBody_();
    await endBusy_();
    if (typeof customAlert === 'function') customAlert('追加を完了しました');
    else alert('追加を完了しました');
    window.refreshSowingNurseryData_(year, { force: true }).then((bundle) => {
      if (bundle) window.renderSowingNurseryBody_();
    }).catch(() => { });
  } catch (e) {
    await endBusy_();
    if (msg) { msg.style.color = '#c62828'; msg.textContent = '登録失敗: ' + (e.message || e); }
    if (btn) { btn.disabled = false; btn.textContent = '登録する'; }
  } finally {
    st.formBusy = false;
  }
};

window.renderSowingNurseryProgressHtml_ = (res, year) => {
  const esc = window.escSowingNurseryHtml_;
  const cropSummary = (res && res.cropSummary) || [];
  const rows = (res && res.rows) || [];
  let html = '';
  html += `<div style="margin-bottom:14px; font-size:12px; color:#555;">年度 ${esc(year)} の実行済み栽培計画に対する播種実績です。作業一覧で「播種」を完了した分も反映されます。</div>`;
  html += `<div style="font-weight:bold; color:#6a1b9a; margin-bottom:6px;">作物別サマリー</div>`;
  if (!cropSummary.length) {
    html += `<div style="color:#888; margin-bottom:14px;">データがありません。栽培計画を実行し、作業一覧で播種を完了するか、作業記録で「播種」を記録してください。</div>`;
  } else {
    html += `<div style="display:grid; grid-template-columns:repeat(auto-fill,minmax(180px,1fr)); gap:8px; margin-bottom:16px;">`;
    cropSummary.forEach(c => {
      const pct = c.progressPct || 0;
      html += `<div style="border:1px solid #e1bee7; border-radius:8px; padding:10px; background:#faf5fc;">
                <div style="font-weight:bold; color:#4a148c;">${esc(c.crop || '')}</div>
                <div style="font-size:12px; color:#555; margin:4px 0;">計画 ${c.plannedTrays || 0} / 実績 ${c.doneTrays || 0}</div>
                <div style="background:#eee; border-radius:6px; height:10px; overflow:hidden;"><div style="width:${pct}%; height:100%; background:#8e24aa;"></div></div>
                <div style="font-size:11px; color:#6a1b9a; margin-top:4px;">${pct}%</div>
              </div>`;
    });
    html += `</div>`;
  }
  html += `<div style="font-weight:bold; color:#6a1b9a; margin-bottom:6px;">TAG別進捗</div>`;
  html += `<div style="overflow:auto;"><table style="width:100%; border-collapse:collapse; font-size:12px;">
            <thead><tr style="background:#f3e5f5; text-align:left;">
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">作物</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">品種</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">TAG</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">播種期間</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">計画枚数</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">実績</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">残</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">進捗</th>
            </tr></thead><tbody>`;
  if (!rows.length) {
    html += `<tr><td colspan="8" style="padding:16px; text-align:center; color:#888;">該当なし</td></tr>`;
  } else {
    rows.forEach(r => {
      const pct = r.progressPct || 0;
      html += `<tr>
                <td style="padding:8px; border-bottom:1px solid #eee;">${esc(r.crop || '-')}</td>
                <td style="padding:8px; border-bottom:1px solid #eee;">${esc(r.variety || '-')}</td>
                <td style="padding:8px; border-bottom:1px solid #eee; color:#e91e63; font-weight:bold;">${esc(r.tag || '-')}</td>
                <td style="padding:8px; border-bottom:1px solid #eee;">${esc(r.periodLabel || '-')}</td>
                <td style="padding:8px; border-bottom:1px solid #eee;">${r.plannedTrays || 0}</td>
                <td style="padding:8px; border-bottom:1px solid #eee;">${r.doneTrays || 0}</td>
                <td style="padding:8px; border-bottom:1px solid #eee;">${r.remainTrays || 0}</td>
                <td style="padding:8px; border-bottom:1px solid #eee;">
                  <div style="background:#eee; border-radius:6px; height:8px; overflow:hidden; min-width:60px;"><div style="width:${pct}%; height:100%; background:${pct >= 100 ? '#43a047' : '#8e24aa'};"></div></div>
                  <span style="font-size:11px;">${pct}%</span>
                </td>
              </tr>`;
    });
  }
  html += `</tbody></table></div>`;
  return html;
};

window.renderSowingNurseryRecordsHtml_ = (res, year) => {
  const esc = window.escSowingNurseryHtml_;
  const st = window._sowingNurseryState;
  const yearStr = String(year || '').trim();
  let records = ((res && res.records) || []).slice();
  if (yearStr) {
    records = records.filter(r => {
      const sow = String(r.sowingDate || '');
      const rec = String(r.recordedAt || '');
      return sow.indexOf(yearStr) === 0 || rec.indexOf(yearStr) === 0;
    });
  }
  records.sort((a, b) => {
    return String(b.sowingDate || b.recordedAt || '').localeCompare(String(a.sowingDate || a.recordedAt || ''))
      || String(b.recordedAt || '').localeCompare(String(a.recordedAt || ''));
  });
  let html = '';
  html += `<div style="margin-bottom:12px; font-size:12px; color:#555;">年度 ${esc(yearStr || 'すべて')} の育苗・播種記録です。作業記録や作業一覧の播種完了、または画面上部の「＋ 新規追加」から登録できます。</div>`;
  html += `<div style="font-weight:bold; color:#6a1b9a; margin-bottom:6px;">記録一覧（${records.length}件）</div>`;
  if (!records.length) {
    html += `<div style="color:#888; padding:16px; text-align:center;">まだ育苗・播種の記録がありません。</div>`;
    return html;
  }
  html += `<div style="overflow:auto;"><table style="width:100%; border-collapse:collapse; font-size:12px;">
            <thead><tr style="background:#f3e5f5; text-align:left;">
              <th style="padding:8px; border-bottom:1px solid #ce93d8; white-space:nowrap;">播種日</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">TAG</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">作物</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">品種</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">区画</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">方向</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">枚数</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">穴数</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">記録者</th>
              <th style="padding:8px; border-bottom:1px solid #ce93d8;">備考</th>
            </tr></thead><tbody>`;
  records.forEach(r => {
    html += `<tr>
              <td style="padding:8px; border-bottom:1px solid #eee; white-space:nowrap;">${esc(r.sowingDate || '-')}</td>
              <td style="padding:8px; border-bottom:1px solid #eee; color:#e91e63; font-weight:bold;">${esc(r.tag || '-')}</td>
              <td style="padding:8px; border-bottom:1px solid #eee;">${esc(r.cropName || '-')}</td>
              <td style="padding:8px; border-bottom:1px solid #eee;">${esc(r.variety || '-')}</td>
              <td style="padding:8px; border-bottom:1px solid #eee;">${esc(r.nurseryName || '-')}</td>
              <td style="padding:8px; border-bottom:1px solid #eee;">${esc(r.direction || '-')}</td>
              <td style="padding:8px; border-bottom:1px solid #eee;">${r.trays != null ? r.trays : '-'}</td>
              <td style="padding:8px; border-bottom:1px solid #eee;">${r.holes !== '' && r.holes != null ? esc(r.holes) : '-'}</td>
              <td style="padding:8px; border-bottom:1px solid #eee;">${esc(r.author || '-')}</td>
              <td style="padding:8px; border-bottom:1px solid #eee; color:#666;">${esc(r.note || '')}</td>
            </tr>`;
  });
  html += `</tbody></table></div>`;
  return html;
};

window.renderSowingNurseryBody_ = () => {
  const body = document.getElementById('sowingProgressBody');
  if (!body) return;
  const st = window._sowingNurseryState;
  if (!st.data) {
    body.innerHTML = `<div style="color:#888; padding:12px;">データがありません。</div>`;
    return;
  }
  if (st.tab === 'records') {
    body.innerHTML = window.renderSowingNurseryRecordsHtml_(st.data, st.year);
  } else {
    body.innerHTML = window.renderSowingNurseryProgressHtml_(st.data, st.year);
  }
};

window.openSowingProgressModal = async () => {
  const modal = document.getElementById('sowingProgressModal');
  const body = document.getElementById('sowingProgressBody');
  if (!modal || !body) return;
  window.cancelSowingNurseryAddForm_();
  modal.style.display = 'flex';
  const st = window._sowingNurseryState;
  st.tab = st.tab || 'records';
  window.syncSowingNurseryTabButtons_();
  const year = String(new Date().getFullYear());
  window.hydrateSowingNurseryCache_(year);
  const hasCached = !!(st.data && st.year === year);
  if (hasCached) {
    window.renderSowingNurseryBody_();
  }
  const loading = (!hasCached && window.AppLoading)
    ? AppLoading.inline(body, {
      label: '播種・育苗を読み込み中...',
      detail: '進捗と記録を集計しています',
      delay: 0
    })
    : null;
  try {
    const bundle = await window.refreshSowingNurseryData_(year);
    if (loading) loading.done();
    if (bundle && modal.style.display !== 'none') window.renderSowingNurseryBody_();
  } catch (e) {
    if (loading) loading.done();
    if (!hasCached) {
      body.innerHTML = `<div style="color:#c62828; padding:12px;">読込失敗: ${String(e.message || e).replace(/</g, '&lt;')}</div>`;
    } else if (modal.style.display !== 'none' && typeof customAlert === 'function') {
      customAlert('最新データの取得に失敗しました: ' + (e.message || e));
    }
  }
};

window.scheduleSowingNurseryPrefetch_ = (delayMs) => {
  if (!hasValidSpreadsheetId_()) return;
  const st = window._sowingNurseryState;
  if (!st || st.fetchedFromServerAt || st.refreshInFlightPromise) return;
  const year = String(new Date().getFullYear());
  window.hydrateSowingNurseryCache_(year);
  if (window._sowingNurseryPrefetchTimer) return;
  const wait = Math.max(0, Number(delayMs) || 0);
  window._sowingNurseryPrefetchTimer = setTimeout(() => {
    window._sowingNurseryPrefetchTimer = null;
    if (!hasValidSpreadsheetId_()) return;
    if (st.fetchedFromServerAt || st.refreshInFlightPromise) return;
    window.refreshSowingNurseryData_(year).catch(() => { });
  }, wait);
};

try {
  window.hydrateSowingNurseryCache_(String(new Date().getFullYear()));
} catch (e) { }

// ========== 作業分析（その人の働きを可視化） ==========
window._workAnalysisState = window._workAnalysisState || {
  tab: 'overview',
  fromYmd: '',
  toYmd: '',
  author: '',
  workName: '',
  data: null,
  teamData: null,
  view: 'people' // people | person
};

window.formatAnalysisMinutes_ = (mins) => {
  const m = Math.max(0, Math.round(Number(mins) || 0));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (h <= 0) return mm + '分';
  if (mm === 0) return h + '時間';
  return h + '時間' + mm + '分';
};

window.getAnalysisDefaultRange_ = () => {
  const now = new Date();
  const y = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return { fromYmd: `${y}-${mo}-01`, toYmd: `${y}-${mo}-${d}` };
};

window.setWorkAnalysisPreset_ = (preset) => {
  const st = window._workAnalysisState;
  const now = new Date();
  const ymd = (dt) => {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };
  const to = ymd(now);
  if (preset === '7') {
    const from = new Date(now.getTime() - 6 * 86400000);
    st.fromYmd = ymd(from); st.toYmd = to;
  } else if (preset === '30') {
    const from = new Date(now.getTime() - 29 * 86400000);
    st.fromYmd = ymd(from); st.toYmd = to;
  } else if (preset === 'month') {
    const def = window.getAnalysisDefaultRange_();
    st.fromYmd = def.fromYmd; st.toYmd = def.toYmd;
  } else if (preset === 'lastMonth') {
    const firstThis = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastPrev = new Date(firstThis.getTime() - 86400000);
    const firstPrev = new Date(lastPrev.getFullYear(), lastPrev.getMonth(), 1);
    st.fromYmd = ymd(firstPrev); st.toYmd = ymd(lastPrev);
  }
  window.loadWorkRecordAnalysis();
};

window.openWorkRecordAnalysisModal = () => {
  const modal = document.getElementById('workRecordAnalysisModal');
  if (!modal) return;
  modal.style.display = 'flex';
  const st = window._workAnalysisState;
  if (!st.fromYmd || !st.toYmd) {
    const def = window.getAnalysisDefaultRange_();
    st.fromYmd = def.fromYmd;
    st.toYmd = def.toYmd;
  }
  // ログインユーザーを初期選択候補に
  if (!st.author) {
    const me = localStorage.getItem('passionMapUserName') || '';
    if (me) st.author = me;
  }
  st.view = st.author ? 'person' : 'people';
  window.loadWorkRecordAnalysis();
};

window.selectWorkAnalysisPerson_ = (name) => {
  const st = window._workAnalysisState;
  st.author = String(name || '').trim();
  st.view = st.author ? 'person' : 'people';
  st.tab = 'overview';
  window.loadWorkRecordAnalysis();
};

window.clearWorkAnalysisPerson_ = () => {
  window.selectWorkAnalysisPerson_('');
};

window.switchWorkAnalysisTab_ = (tab) => {
  window._workAnalysisState.tab = tab || 'overview';
  window.renderWorkRecordAnalysis_();
};

window.loadWorkRecordAnalysis = async () => {
  const body = document.getElementById('workRecordAnalysisBody');
  if (!body) return;
  const st = window._workAnalysisState;
  const fromEl = document.getElementById('wa_from');
  const toEl = document.getElementById('wa_to');
  if (fromEl) st.fromYmd = fromEl.value || st.fromYmd;
  if (toEl) st.toYmd = toEl.value || st.toYmd;
  st.shipData = null;
  st.shipError = '';
  const keepShippingView = st.view === 'shipping';

  let completedRequests = 0;
  let totalRequests = st.author ? 2 : 1;
  const loading = window.AppLoading
    ? AppLoading.inline(body, {
      label: '働き方を集計中...',
      detail: '0 / ' + totalRequests + ' データ',
      current: 0,
      total: totalRequests,
      delay: 0
    })
    : null;
  const trackRequest = promise => promise.then(result => {
    completedRequests += 1;
    if (loading) {
      loading.update({
        detail: completedRequests + ' / ' + totalRequests + ' データ',
        current: completedRequests,
        total: totalRequests
      });
    }
    return result;
  });
  try {
    // チーム全体（人一覧用）と、選択中の人を並行取得
    const teamPromise = trackRequest(callGAS('getWorkRecordAnalysis', {
      fromYmd: st.fromYmd,
      toYmd: st.toYmd,
      author: '',
      workName: ''
    }));
    let personPromise = Promise.resolve(null);
    if (st.author) {
      personPromise = trackRequest(callGAS('getWorkRecordAnalysis', {
        fromYmd: st.fromYmd,
        toYmd: st.toYmd,
        author: st.author,
        workName: ''
      }));
    }
    const [teamRes, personRes] = await Promise.all([teamPromise, personPromise]);
    st.teamData = teamRes || null;
    st.data = st.author ? (personRes || null) : (teamRes || null);
    if (teamRes) {
      st.allAuthors = teamRes.authors || [];
      st.allWorkNames = teamRes.workNames || [];
      // ログイン名が候補に無い場合は全員ビューへ
      if (st.author && st.allAuthors.length && !st.allAuthors.some(a => a === st.author || a.replace(/\s+/g, '') === st.author.replace(/\s+/g, ''))) {
        // 部分一致で拾う
        const hit = st.allAuthors.find(a => a.replace(/\s+/g, '').indexOf(st.author.replace(/\s+/g, '')) >= 0
          || st.author.replace(/\s+/g, '').indexOf(a.replace(/\s+/g, '')) >= 0);
        if (hit) {
          st.author = hit;
          totalRequests += 1;
          if (loading) loading.update({ total: totalRequests });
          const again = await trackRequest(callGAS('getWorkRecordAnalysis', {
            fromYmd: st.fromYmd, toYmd: st.toYmd, author: hit, workName: ''
          }));
          st.data = again;
        } else {
          st.author = '';
          st.view = 'people';
          st.data = teamRes;
        }
      }
    }
    st.view = keepShippingView ? 'shipping' : (st.author ? 'person' : 'people');
    if (loading) loading.done();
    window.renderWorkRecordAnalysis_();
  } catch (e) {
    if (loading) loading.done();
    body.innerHTML = `<div style="color:#c62828; padding:12px;">読込失敗: ${String(e.message || e).replace(/</g, '&lt;')}<br><span style="font-size:12px; color:#666;">GASに getWorkRecordAnalysis を再デプロイ済みか確認してください。</span></div>`;
  }
};

window.renderWorkAnalysisHourBars_ = (rows) => {
  const list = (rows || []).filter(r => (r.count || 0) > 0 || (r.minutes || 0) > 0);
  if (!list.length) {
    // 全時間帯を薄く出す
    const all = rows || [];
    if (!all.length) return '<div style="color:#888; text-align:center; padding:12px;">時間帯データなし</div>';
  }
  const src = rows || [];
  const maxM = Math.max(1, ...src.map(r => r.minutes || 0));
  // 作業時間帯らしい 5〜20時を強調、それ以外も出す
  return `<div style="display:flex; align-items:flex-end; gap:2px; height:110px; overflow-x:auto; padding-bottom:4px;">` +
    src.map(r => {
      const h = Math.max(r.minutes ? 4 : 2, Math.round(((r.minutes || 0) / maxM) * 90));
      const active = (r.minutes || 0) > 0;
      return `<div title="${r.name}時: ${window.formatAnalysisMinutes_(r.minutes)} / ${r.count}件" style="flex:1; min-width:10px; max-width:22px; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; height:100%;">
              <div style="width:100%; height:${h}px; background:${active ? '#42A5F5' : '#ECEFF1'}; border-radius:3px 3px 0 0;"></div>
              <div style="font-size:9px; color:#78909C; margin-top:2px;">${String(r.name).replace(/^0/, '')}</div>
            </div>`;
    }).join('') + `</div>`;
};

window.renderWorkAnalysisWeekday_ = (rows) => {
  const src = rows || [];
  if (!src.length) return '<div style="color:#888; text-align:center; padding:12px;">曜日データなし</div>';
  const maxM = Math.max(1, ...src.map(r => r.minutes || 0));
  return `<div style="display:flex; gap:6px; align-items:flex-end; height:100px;">` +
    src.map(r => {
      const h = Math.max(r.minutes ? 6 : 3, Math.round(((r.minutes || 0) / maxM) * 80));
      const isWeekend = r.weekday === 0 || r.weekday === 6;
      return `<div style="flex:1; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; height:100%;" title="${r.name}: ${window.formatAnalysisMinutes_(r.minutes)}">
              <div style="width:100%; max-width:36px; height:${h}px; background:${isWeekend ? '#FF8A65' : '#66BB6A'}; border-radius:4px 4px 0 0;"></div>
              <div style="font-size:11px; font-weight:bold; color:${isWeekend ? '#E64A19' : '#2E7D32'}; margin-top:4px;">${r.name}</div>
              <div style="font-size:10px; color:#666;">${window.formatAnalysisMinutes_(r.minutes)}</div>
            </div>`;
    }).join('') + `</div>`;
};

window.renderWorkAnalysisDayHeat_ = (byDay, fromYmd, toYmd) => {
  const map = {};
  (byDay || []).forEach(d => { map[d.name] = d; });
  const maxM = Math.max(1, ...(byDay || []).map(d => d.minutes || 0));
  // from〜to を埋める（最大62日）
  const days = [];
  try {
    const [fy, fm, fd] = String(fromYmd).split('-').map(Number);
    const [ty, tm, td] = String(toYmd).split('-').map(Number);
    let cur = new Date(fy, fm - 1, fd);
    const end = new Date(ty, tm - 1, td);
    let guard = 0;
    while (cur <= end && guard < 93) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      days.push(`${y}-${m}-${d}`);
      cur.setDate(cur.getDate() + 1);
      guard++;
    }
  } catch (e) {
    return '<div style="color:#888;">カレンダーを表示できません</div>';
  }
  const colorFor = (mins) => {
    if (!mins) return '#F5F5F5';
    const r = mins / maxM;
    if (r < 0.25) return '#BBDEFB';
    if (r < 0.5) return '#64B5F6';
    if (r < 0.75) return '#1E88E5';
    return '#0D47A1';
  };
  return `<div style="display:flex; flex-wrap:wrap; gap:4px;">` +
    days.map(ymd => {
      const hit = map[ymd];
      const mins = hit ? hit.minutes : 0;
      const cnt = hit ? hit.count : 0;
      const label = ymd.slice(5);
      return `<div title="${ymd}: ${window.formatAnalysisMinutes_(mins)} / ${cnt}件" style="width:36px; height:36px; border-radius:6px; background:${colorFor(mins)}; display:flex; flex-direction:column; align-items:center; justify-content:center; border:1px solid #E0E0E0;">
              <span style="font-size:9px; color:${mins ? '#fff' : '#9E9E9E'}; font-weight:bold;">${label}</span>
            </div>`;
    }).join('') + `</div>
          <div style="display:flex; align-items:center; gap:6px; margin-top:8px; font-size:11px; color:#666;">
            <span>少</span>
            <span style="width:14px; height:14px; background:#F5F5F5; border:1px solid #ddd; border-radius:3px;"></span>
            <span style="width:14px; height:14px; background:#BBDEFB; border-radius:3px;"></span>
            <span style="width:14px; height:14px; background:#64B5F6; border-radius:3px;"></span>
            <span style="width:14px; height:14px; background:#1E88E5; border-radius:3px;"></span>
            <span style="width:14px; height:14px; background:#0D47A1; border-radius:3px;"></span>
            <span>多</span>
          </div>`;
};

window.renderWorkAnalysisMixBars_ = (rows, color) => {
  const list = (rows || []).slice(0, 12);
  if (!list.length) return '<div style="color:#888; text-align:center; padding:12px;">データなし</div>';
  const total = Math.max(1, list.reduce((s, r) => s + (r.minutes || 0), 0));
  const maxM = Math.max(1, ...list.map(r => r.minutes || 0));
  return list.map(r => {
    const pct = Math.round(((r.minutes || 0) / total) * 100);
    const bar = Math.round(((r.minutes || 0) / maxM) * 100);
    return `<div style="margin-bottom:8px;">
            <div style="display:flex; justify-content:space-between; font-size:12px; gap:8px;">
              <span style="font-weight:bold; word-break:break-all;">${String(r.name).replace(/</g, '&lt;')}</span>
              <span style="color:#555; white-space:nowrap;">${pct}%　${window.formatAnalysisMinutes_(r.minutes)}</span>
            </div>
            <div style="background:#eee; border-radius:6px; height:8px; overflow:hidden; margin-top:3px;">
              <div style="width:${bar}%; height:100%; background:${color}; border-radius:6px;"></div>
            </div>
          </div>`;
  }).join('');
};

window.openWorkAnalysisShipping_ = () => {
  window._workAnalysisState.view = 'shipping';
  window.renderWorkRecordAnalysis_();
};

window.closeWorkAnalysisShipping_ = () => {
  window._workAnalysisState.view = 'people';
  window.renderWorkRecordAnalysis_();
};

window.loadWorkAnalysisShipData_ = async () => {
  const st = window._workAnalysisState;
  if (st.shipLoading) return;
  st.shipLoading = true;
  st.shipError = '';
  const rangeKey = st.fromYmd + '|' + st.toYmd;
  let res = null;
  let err = '';
  try {
    res = await callGAS('getShipmentProductivity', { fromYmd: st.fromYmd, toYmd: st.toYmd });
  } catch (e) {
    err = String((e && e.message) || e);
  }
  st.shipLoading = false;
  if (rangeKey !== st.fromYmd + '|' + st.toYmd) {
    window.renderWorkRecordAnalysis_();
    return;
  }
  st.shipData = err ? null : (res || { rows: [], totals: [], byPerson: [] });
  st.shipError = err;
  window.renderWorkRecordAnalysis_();
};

window.SHIP_JUDGMENT_LABELS_ = {
  all_is_total: { label: '全員分＝全体', color: '#2E7D32', bg: '#E8F5E9', hint: '全員分の数が伝票と一致。個人分は全員分の内数として扱いました' },
  all_plus_individual: { label: '全員＋個人', color: '#1565C0', bg: '#E3F2FD', hint: '全員分＋個人分の合計が伝票と一致しました' },
  mismatch: { label: '不一致', color: '#C62828', bg: '#FFEBEE', hint: '伝票の数を正としています。差は記録漏れ・入力違いの可能性があります' },
  no_slip: { label: '伝票未登録（仮）', color: '#EF6C00', bg: '#FFF3E0', hint: '伝票がまだ無いため、全員分＋個人分を仮の確定数にしています' }
};

/** 出荷生産性の表示。author を渡すとその人が関わった出荷だけに絞る */
window.renderWorkAnalysisShippingHtml_ = (author) => {
  const st = window._workAnalysisState;
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  if (st.shipError) {
    return `<div style="color:#c62828; padding:12px;">出荷データの読込に失敗しました: ${esc(st.shipError)}</div>
      <button type="button" onclick="loadWorkAnalysisShipData_()" style="background:#33691E; color:#fff; border:none; border-radius:6px; padding:8px 12px; font-weight:bold; cursor:pointer;">再読み込み</button>`;
  }
  if (!st.shipData) {
    if (!st.shipLoading) setTimeout(() => window.loadWorkAnalysisShipData_(), 0);
    return '<div style="color:#666; padding:16px; text-align:center;">出荷データを集計中...</div>';
  }
  const nk = (s) => String(s || '').replace(/\s+/g, '');
  const me = nk(author);
  const data = st.shipData;
  const rows = (data.rows || []).filter(r => !me || (r.workers || []).some(w => nk(w) === me));
  const num = (n) => {
    const v = Number(n) || 0;
    return String(Math.round(v * 10) / 10);
  };
  const hours = (mins) => window.formatAnalysisMinutes_(mins);
  if (!rows.length) {
    return `<div style="color:#888; text-align:center; padding:24px; line-height:1.6;">この期間の出荷数の記録がありません。<br><span style="font-size:12px;">作業マスタで「📦 出荷数を登録する」をオンにした作業で、出荷先と数を記録すると集計されます。</span></div>`;
  }

  let summaryHtml = '';
  if (!me) {
    summaryHtml = (data.totals || []).map(t => `
      <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:8px; margin-bottom:12px;">
        <div style="background:#F1F8E9; border-radius:10px; padding:10px;">
          <div style="font-size:11px; color:#33691E; font-weight:bold;">確定出荷数（${esc(t.unitLabel)}）</div>
          <div style="font-size:22px; font-weight:bold; color:#1B5E20;">${num(t.confirmedQty)}</div>
          <div style="font-size:11px; color:#558B2F;">${t.keys}件の出荷日×出荷先</div>
        </div>
        <div style="background:#E3F2FD; border-radius:10px; padding:10px;">
          <div style="font-size:11px; color:#1565C0; font-weight:bold;">1人当たり（1日）</div>
          <div style="font-size:22px; font-weight:bold; color:#0D47A1;">${num(t.perPersonDay)}<span style="font-size:12px;"> ${esc(t.unitLabel)}</span></div>
          <div style="font-size:11px; color:#5472d2;">延べ ${t.personDays} 人</div>
        </div>
        <div style="background:#FFF3E0; border-radius:10px; padding:10px;">
          <div style="font-size:11px; color:#EF6C00; font-weight:bold;">1人時当たり</div>
          <div style="font-size:22px; font-weight:bold; color:#E65100;">${num(t.perPersonHour)}<span style="font-size:12px;"> ${esc(t.unitLabel)}/時</span></div>
          <div style="font-size:11px; color:#F57C00;">延べ ${hours(t.personMinutes)}</div>
        </div>
      </div>`).join('');
  } else {
    const mine = (data.byPerson || []).filter(p => nk(p.name) === me);
    summaryHtml = mine.map(p => `
      <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:8px; margin-bottom:12px;">
        <div style="background:#E3F2FD; border-radius:10px; padding:10px;">
          <div style="font-size:11px; color:#1565C0; font-weight:bold;">チーム按分の出荷数（${esc(p.unitLabel)}）</div>
          <div style="font-size:22px; font-weight:bold; color:#0D47A1;">${num(p.teamShareQty)}</div>
          <div style="font-size:11px; color:#5472d2;">${p.keys}件・${hours(p.minutes)}（${num(p.teamSharePerHour)} ${esc(p.unitLabel)}/時）</div>
        </div>
        <div style="background:#F3E5F5; border-radius:10px; padding:10px;">
          <div style="font-size:11px; color:#6A1B9A; font-weight:bold;">本人実績（個人分の入力）</div>
          <div style="font-size:22px; font-weight:bold; color:#4A148C;">${p.individualQty ? num(p.individualQty) : '-'}</div>
          <div style="font-size:11px; color:#7B1FA2;">${p.individualQty ? (hours(p.individualMinutes) + '（' + num(p.individualPerHour) + ' ' + esc(p.unitLabel) + '/時）') : '個人分の入力なし'}</div>
        </div>
      </div>`).join('');
  }

  const badge = (j) => {
    const b = window.SHIP_JUDGMENT_LABELS_[j] || { label: j, color: '#555', bg: '#eee', hint: '' };
    return `<span title="${esc(b.hint)}" style="display:inline-block; font-size:11px; font-weight:bold; color:${b.color}; background:${b.bg}; border-radius:10px; padding:2px 8px; white-space:nowrap;">${esc(b.label)}</span>`;
  };
  const th = (s) => `<th style="padding:7px 6px; border-bottom:1px solid #AED581; white-space:nowrap;">${s}</th>`;
  const td = (s, extra) => `<td style="padding:7px 6px; border-bottom:1px solid #eee; ${extra || ''}">${s}</td>`;
  const tableHtml = `<div style="overflow:auto;"><table style="width:100%; border-collapse:collapse; font-size:12px;">
      <thead><tr style="background:#F1F8E9; text-align:left;">
        ${th('出荷日')}${th('出荷先')}${th('判定')}${th('確定数')}${th('伝票')}${th('全員分')}${th('個人分')}${th('人数')}${th('延べ時間')}${th('1人当たり')}${th('1人時当たり')}${th('伝票との差')}
      </tr></thead><tbody>
      ${rows.map(r => {
        const u = esc(r.unitLabel);
        const indTitle = (r.individuals || []).map(i => `${i.author}: ${num(i.quantity)}`).join(' / ');
        const allTitle = (r.allEntries || []).map(a => `${a.author}: ${num(a.quantity)}`).join(' / ');
        const notes = [];
        if (r.slipUnitMismatch) notes.push('単位の違う伝票あり');
        if (r.otherUnitEntries) notes.push(`単位の違う記録 ${r.otherUnitEntries}件は除外`);
        return `<tr>
          ${td(esc(r.shipDate), 'white-space:nowrap;')}
          ${td(`<b>${esc(r.destination)}</b>${notes.length ? `<div style="font-size:10px; color:#EF6C00;">${esc(notes.join('・'))}</div>` : ''}`)}
          ${td(badge(r.judgment))}
          ${td(`<b>${num(r.confirmedQty)}</b> ${u}`, 'white-space:nowrap;')}
          ${td(r.hasSlip ? `${num(r.slipQty)}（${r.slipCount}枚）` : '-', 'white-space:nowrap;')}
          ${td(r.allQty ? `<span title="${esc(allTitle)}">${num(r.allQty)}</span>` : '-')}
          ${td(r.individualQty ? `<span title="${esc(indTitle)}">${num(r.individualQty)}</span>` : '-')}
          ${td(`<span title="${esc((r.workers || []).join('、'))}">${r.workerCount}人</span>`)}
          ${td(hours(r.personMinutes), 'white-space:nowrap;')}
          ${td(`<b>${num(r.perPerson)}</b>`, 'white-space:nowrap;')}
          ${td(r.perPersonHour ? `${num(r.perPersonHour)}/時` : '-', 'white-space:nowrap;')}
          ${td(r.judgment === 'mismatch' ? `<span style="color:#C62828; font-weight:bold;">${r.diff > 0 ? '+' : ''}${num(r.diff)}</span>` : '-')}
        </tr>`;
      }).join('')}
      </tbody></table></div>`;

  let peopleHtml = '';
  if (!me) {
    const people = data.byPerson || [];
    peopleHtml = !people.length ? '' : `
      <div style="font-weight:bold; color:#33691E; margin:16px 0 8px; font-size:13px;">👤 人別（チーム按分＝各出荷の確定数÷人数の合計）</div>
      <div style="overflow:auto;"><table style="width:100%; border-collapse:collapse; font-size:12px;">
        <thead><tr style="background:#F1F8E9; text-align:left;">
          ${th('名前')}${th('単位')}${th('出荷件数')}${th('作業時間')}${th('チーム按分')}${th('按分/時')}${th('本人実績（個人分）')}${th('本人/時')}
        </tr></thead><tbody>
        ${people.map(p => `<tr>
          ${td(`<b>${esc(p.name)}</b>`)}
          ${td(esc(p.unitLabel))}
          ${td(p.keys)}
          ${td(hours(p.minutes), 'white-space:nowrap;')}
          ${td(num(p.teamShareQty))}
          ${td(p.teamSharePerHour ? num(p.teamSharePerHour) : '-')}
          ${td(p.individualQty ? num(p.individualQty) : '-')}
          ${td(p.individualPerHour ? num(p.individualPerHour) : '-')}
        </tr>`).join('')}
        </tbody></table></div>`;
  }

  return `
    ${summaryHtml}
    <div style="font-size:11px; color:#666; line-height:1.5; margin-bottom:8px;">
      その日・その出荷先の伝票（出荷記録）の数を正として、全員分・個人分の記録と突き合わせています。判定にカーソルを合わせると説明が出ます。
    </div>
    ${tableHtml}
    ${peopleHtml}`;
};

window.renderWorkRecordAnalysis_ = () => {
  const body = document.getElementById('workRecordAnalysisBody');
  const st = window._workAnalysisState;
  if (!body) return;
  const team = st.teamData;
  const data = st.data;
  if (!team && !data) {
    body.innerHTML = '<div style="color:#888; padding:12px;">データがありません</div>';
    return;
  }

  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const filterBar = `
          <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:flex-end; margin-bottom:10px;">
            <div>
              <label style="display:block; font-size:11px; color:#666; font-weight:bold; margin-bottom:2px;">開始</label>
              <input type="date" id="wa_from" value="${esc(st.fromYmd)}" style="padding:8px; border:1px solid #ccc; border-radius:6px; font-size:13px;">
            </div>
            <div>
              <label style="display:block; font-size:11px; color:#666; font-weight:bold; margin-bottom:2px;">終了</label>
              <input type="date" id="wa_to" value="${esc(st.toYmd)}" style="padding:8px; border:1px solid #ccc; border-radius:6px; font-size:13px;">
            </div>
            <button type="button" onclick="loadWorkRecordAnalysis()" style="background:#1565C0; color:#fff; border:none; border-radius:6px; padding:10px 14px; font-weight:bold; font-size:13px; cursor:pointer;">更新</button>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:14px;">
            <button type="button" onclick="setWorkAnalysisPreset_('7')" style="background:#E3F2FD; color:#1565C0; border:1px solid #90CAF9; border-radius:16px; padding:5px 10px; font-size:12px; font-weight:bold; cursor:pointer;">直近7日</button>
            <button type="button" onclick="setWorkAnalysisPreset_('30')" style="background:#E3F2FD; color:#1565C0; border:1px solid #90CAF9; border-radius:16px; padding:5px 10px; font-size:12px; font-weight:bold; cursor:pointer;">直近30日</button>
            <button type="button" onclick="setWorkAnalysisPreset_('month')" style="background:#E3F2FD; color:#1565C0; border:1px solid #90CAF9; border-radius:16px; padding:5px 10px; font-size:12px; font-weight:bold; cursor:pointer;">今月</button>
            <button type="button" onclick="setWorkAnalysisPreset_('lastMonth')" style="background:#E3F2FD; color:#1565C0; border:1px solid #90CAF9; border-radius:16px; padding:5px 10px; font-size:12px; font-weight:bold; cursor:pointer;">先月</button>
          </div>`;

  // ---- 出荷生産性（全員）ビュー ----
  if (st.view === 'shipping') {
    body.innerHTML = `
            ${filterBar}
            <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:12px; background:#33691E; color:#fff; border-radius:12px; padding:12px 14px;">
              <div style="font-size:26px; line-height:1;">📦</div>
              <div style="flex:1; min-width:120px;">
                <div style="font-size:17px; font-weight:bold;">出荷生産性（全員）</div>
                <div style="font-size:12px; opacity:0.9;">${esc(st.fromYmd)} 〜 ${esc(st.toYmd)}　伝票で答え合わせした1人当たりの出荷数</div>
              </div>
              <button type="button" onclick="closeWorkAnalysisShipping_()" style="background:rgba(255,255,255,0.2); color:#fff; border:1px solid rgba(255,255,255,0.5); border-radius:8px; padding:8px 12px; font-weight:bold; font-size:12px; cursor:pointer;">← 人一覧へ</button>
            </div>
            ${window.renderWorkAnalysisShippingHtml_('')}`;
    return;
  }

  // ---- 全員（人を選ぶ）ビュー ----
  if (st.view !== 'person' || !st.author) {
    const people = (team && team.byPerson) || [];
    const tsum = (team && team.summary) || {};
    const maxP = Math.max(1, ...people.map(p => p.minutes || 0));
    body.innerHTML = `
            ${filterBar}
            <div style="background:linear-gradient(135deg,#E3F2FD,#F3E5F5); border-radius:12px; padding:14px; margin-bottom:14px;">
              <div style="font-size:15px; font-weight:bold; color:#0D47A1; margin-bottom:6px;">👥 誰の働きを見る？</div>
              <div style="font-size:12px; color:#455A64; line-height:1.5;">人をタップすると、時間帯・曜日・作業の偏り・日々の稼働を可視化します。</div>
              <div style="display:flex; flex-wrap:wrap; gap:10px; margin-top:10px;">
                <div style="font-size:12px; color:#1565C0;"><b>${tsum.people || 0}</b> 人</div>
                <div style="font-size:12px; color:#2E7D32;"><b>${window.formatAnalysisMinutes_(tsum.totalMinutes)}</b> 合計</div>
                <div style="font-size:12px; color:#EF6C00;"><b>${tsum.count || 0}</b> 件</div>
              </div>
              <button type="button" onclick="openWorkAnalysisShipping_()" style="margin-top:10px; background:#33691E; color:#fff; border:none; border-radius:8px; padding:8px 12px; font-weight:bold; font-size:12px; cursor:pointer;">📦 出荷生産性（1人当たり何ケース）を見る</button>
            </div>
            ${!people.length ? '<div style="color:#888; text-align:center; padding:24px;">この期間の作業記録がありません</div>' : `
            <div style="display:grid; grid-template-columns:repeat(auto-fill,minmax(160px,1fr)); gap:10px;">
              ${people.map(p => {
      const pct = Math.round(((p.minutes || 0) / maxP) * 100);
      const safe = String(p.name).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      return `<button type="button" onclick="selectWorkAnalysisPerson_('${safe}')" style="text-align:left; background:#fff; border:2px solid #BBDEFB; border-radius:12px; padding:12px; cursor:pointer; box-shadow:0 1px 4px rgba(0,0,0,0.06);">
                  <div style="font-size:15px; font-weight:bold; color:#0D47A1; margin-bottom:6px;">👤 ${esc(p.name)}</div>
                  <div style="font-size:18px; font-weight:bold; color:#1565C0;">${window.formatAnalysisMinutes_(p.minutes)}</div>
                  <div style="font-size:11px; color:#666; margin:4px 0 8px;">${p.count || 0}件　／　${p.workDays || '-'}日稼働</div>
                  <div style="background:#E3F2FD; border-radius:6px; height:6px; overflow:hidden;"><div style="width:${pct}%; height:100%; background:#1976D2;"></div></div>
                  <div style="font-size:10px; color:#90A4AE; margin-top:6px;">1日平均 ${window.formatAnalysisMinutes_(p.avgMinutesPerDay || 0)}</div>
                </button>`;
    }).join('')}
            </div>`}
          `;
    return;
  }

  // ---- 個人プロフィールビュー ----
  const sum = (data && data.summary) || {};
  const teamSum = (team && team.summary) || {};
  const teamPeople = Math.max(1, teamSum.people || 1);
  const teamAvgMin = Math.round((teamSum.totalMinutes || 0) / teamPeople);
  const myMin = sum.totalMinutes || 0;
  const vsTeam = teamAvgMin ? Math.round((myMin / teamAvgMin) * 100) : 0;
  const tab = st.tab || 'overview';
  const tabBtn = (key, label) => {
    const on = tab === key;
    return `<button type="button" onclick="switchWorkAnalysisTab_('${key}')" style="padding:8px 12px; border:none; border-bottom:3px solid ${on ? '#1565C0' : 'transparent'}; background:transparent; color:${on ? '#1565C0' : '#666'}; font-weight:bold; font-size:13px; cursor:pointer; white-space:nowrap;">${label}</button>`;
  };

  let main = '';
  if (tab === 'overview') {
    main = `
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:14px;">
              <div style="background:#E8F5E9; border-radius:10px; padding:12px;">
                <div style="font-size:11px; color:#2E7D32; font-weight:bold;">⏱ 実作業時間</div>
                <div style="font-size:22px; font-weight:bold; color:#1B5E20;">${window.formatAnalysisMinutes_(sum.totalMinutes)}</div>
                <div style="font-size:11px; color:#558B2F; margin-top:4px;">チーム平均比 ${vsTeam || '-'}%</div>
              </div>
              <div style="background:#E3F2FD; border-radius:10px; padding:12px;">
                <div style="font-size:11px; color:#1565C0; font-weight:bold;">📅 稼働日</div>
                <div style="font-size:22px; font-weight:bold; color:#0D47A1;">${sum.workDays || 0}<span style="font-size:13px;"> 日</span></div>
                <div style="font-size:11px; color:#5472d2; margin-top:4px;">1日平均 ${window.formatAnalysisMinutes_(sum.avgMinutesPerDay)}</div>
              </div>
              <div style="background:#FFF3E0; border-radius:10px; padding:12px;">
                <div style="font-size:11px; color:#EF6C00; font-weight:bold;">📝 記録件数</div>
                <div style="font-size:22px; font-weight:bold; color:#E65100;">${sum.count || 0}</div>
                <div style="font-size:11px; color:#F57C00; margin-top:4px;">1件平均 ${window.formatAnalysisMinutes_(sum.avgMinutesPerRecord)}</div>
              </div>
              <div style="background:#F3E5F5; border-radius:10px; padding:12px;">
                <div style="font-size:11px; color:#6A1B9A; font-weight:bold;">🕐 活動帯</div>
                <div style="font-size:16px; font-weight:bold; color:#4A148C; margin-top:4px;">${esc(sum.earliestStart || '--:--')} 〜 ${esc(sum.latestEnd || '--:--')}</div>
                <div style="font-size:11px; color:#7B1FA2; margin-top:4px;">作業 ${sum.works || 0}種 / 圃場 ${sum.fields || 0}</div>
              </div>
            </div>
            <div style="background:#fff; border:1px solid #E0E0E0; border-radius:10px; padding:12px; margin-bottom:12px;">
              <div style="font-weight:bold; color:#1565C0; margin-bottom:8px; font-size:13px;">⏰ 何時に動き始めているか（開始時刻）</div>
              ${window.renderWorkAnalysisHourBars_(data.byHour)}
            </div>
            <div style="background:#fff; border:1px solid #E0E0E0; border-radius:10px; padding:12px; margin-bottom:12px;">
              <div style="font-weight:bold; color:#2E7D32; margin-bottom:8px; font-size:13px;">📆 曜日ごとの働き方</div>
              ${window.renderWorkAnalysisWeekday_(data.byWeekday)}
            </div>
            <div style="background:#fff; border:1px solid #E0E0E0; border-radius:10px; padding:12px;">
              <div style="font-weight:bold; color:#0D47A1; margin-bottom:8px; font-size:13px;">🔥 日々の稼働ヒートマップ</div>
              ${window.renderWorkAnalysisDayHeat_(data.byDay, data.fromYmd || st.fromYmd, data.toYmd || st.toYmd)}
            </div>`;
  } else if (tab === 'work') {
    main = `<div style="font-weight:bold; color:#2E7D32; margin-bottom:10px;">得意・多い作業（時間シェア）</div>${window.renderWorkAnalysisMixBars_(data.byWork, '#43A047')}`;
  } else if (tab === 'field') {
    main = `<div style="font-weight:bold; color:#EF6C00; margin-bottom:10px;">どこで働いたか</div>${window.renderWorkAnalysisMixBars_(data.byField, '#FB8C00')}`;
  } else if (tab === 'crop') {
    main = `<div style="font-weight:bold; color:#6A1B9A; margin-bottom:10px;">どの作物に時間を使ったか</div>${window.renderWorkAnalysisMixBars_(data.byCrop, '#8E24AA')}`;
  } else if (tab === 'day') {
    const list = data.byDay || [];
    const maxM = Math.max(1, ...list.map(r => r.minutes || 0));
    main = !list.length ? '<div style="color:#888; text-align:center;">日別データなし</div>' :
      `<div style="display:flex; align-items:flex-end; gap:3px; height:150px; overflow-x:auto; padding-bottom:8px;">` +
      list.map(r => {
        const h = Math.max(4, Math.round(((r.minutes || 0) / maxM) * 120));
        return `<div title="${esc(r.name)}: ${window.formatAnalysisMinutes_(r.minutes)}" style="flex:0 0 16px; height:100%; display:flex; flex-direction:column; justify-content:flex-end; align-items:center;">
                <div style="width:12px; height:${h}px; background:#42A5F5; border-radius:3px 3px 0 0;"></div>
                <div style="font-size:8px; color:#888; margin-top:2px;">${esc(String(r.name).slice(8))}</div>
              </div>`;
      }).join('') + `</div>`;
  } else if (tab === 'list') {
    const recs = data.records || [];
    main = !recs.length ? '<div style="color:#888; text-align:center;">記録なし</div>' :
      `<div style="overflow:auto;"><table style="width:100%; border-collapse:collapse; font-size:12px;">
              <thead><tr style="background:#E3F2FD; text-align:left;">
                <th style="padding:8px; border-bottom:1px solid #90CAF9;">日</th>
                <th style="padding:8px; border-bottom:1px solid #90CAF9;">作業</th>
                <th style="padding:8px; border-bottom:1px solid #90CAF9;">場所</th>
                <th style="padding:8px; border-bottom:1px solid #90CAF9;">時間</th>
                <th style="padding:8px; border-bottom:1px solid #90CAF9;">実働</th>
              </tr></thead><tbody>` +
      recs.map(r => `<tr>
              <td style="padding:7px 8px; border-bottom:1px solid #eee; white-space:nowrap;">${esc(r.workDate)}</td>
              <td style="padding:7px 8px; border-bottom:1px solid #eee; font-weight:bold;">${esc(r.workName)}</td>
              <td style="padding:7px 8px; border-bottom:1px solid #eee;">${esc(r.fieldName)}</td>
              <td style="padding:7px 8px; border-bottom:1px solid #eee; white-space:nowrap;">${esc(r.startTime)}〜${esc(r.endTime)}</td>
              <td style="padding:7px 8px; border-bottom:1px solid #eee;">${window.formatAnalysisMinutes_(r.minutes)}</td>
            </tr>`).join('') + `</tbody></table></div>`;
  } else if (tab === 'shipping') {
    main = window.renderWorkAnalysisShippingHtml_(st.author);
  }

  body.innerHTML = `
          ${filterBar}
          <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:12px; background:#0D47A1; color:#fff; border-radius:12px; padding:12px 14px;">
            <div style="font-size:28px; line-height:1;">👤</div>
            <div style="flex:1; min-width:120px;">
              <div style="font-size:18px; font-weight:bold;">${esc(st.author)}</div>
              <div style="font-size:12px; opacity:0.9;">${esc(st.fromYmd)} 〜 ${esc(st.toYmd)} の働きぶり</div>
            </div>
            <button type="button" onclick="clearWorkAnalysisPerson_()" style="background:rgba(255,255,255,0.2); color:#fff; border:1px solid rgba(255,255,255,0.5); border-radius:8px; padding:8px 12px; font-weight:bold; font-size:12px; cursor:pointer;">← 別の人を選ぶ</button>
          </div>
          <div style="display:flex; gap:2px; overflow-x:auto; border-bottom:1px solid #e0e0e0; margin-bottom:12px;">
            ${tabBtn('overview', '概要')}
            ${tabBtn('work', '作業の偏り')}
            ${tabBtn('field', '場所')}
            ${tabBtn('crop', '作物')}
            ${tabBtn('day', '日別')}
            ${tabBtn('list', '記録')}
            ${tabBtn('shipping', '出荷生産性')}
          </div>
          <div>${main}</div>
        `;
};

window.getScheduleCropNames = () => {
  const names = new Set();
  (globalSchedules || []).forEach(t => {
    const n = String(t.cropName || '').trim();
    if (n && n !== '-' && n !== 'なし') names.add(n);
  });
  try {
    if (typeof cpPlans !== 'undefined' && Array.isArray(cpPlans)) {
      cpPlans.forEach(p => {
        const n = String(p.crop || '').trim();
        if (n) names.add(n);
      });
    }
  } catch (e) { }
  return Array.from(names).sort((a, b) => a.localeCompare(b, 'ja'));
};

window.openCropMarketModal = () => {
  if (window.MarketInfo && typeof window.MarketInfo.open === 'function') {
    window.MarketInfo.open();
  } else if (typeof customAlert === 'function') {
    customAlert('市況モジュールの読み込み中です。少し待って再度お試しください。');
  } else {
    alert('市況モジュールの読み込み中です。少し待って再度お試しください。');
  }
};

function startScheduleOptimisticBoot_() {
  const id = String(localStorage.getItem('passionMapUserId') || '').trim();
  const pw = String(localStorage.getItem('passionMapUserPw') || '').trim();
  const idEl = document.getElementById('loginId');
  const pwEl = document.getElementById('loginPw');
  if (idEl && id && !idEl.value) idEl.value = id;
  if (pwEl && pw && !pwEl.value) pwEl.value = pw;

  // キャッシュがあればログイン完了を待たず画面を開く
  if (hasScheduleCache_() && id && pw) {
    continueCachedScheduleSession_(null, 'info');
  }

  const startMap = () => {
    try { initMap(); } catch (e) { console.warn('initMap failed', e); }
  };
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(startMap, 1);
  } else {
    window.addEventListener('load', startMap);
  }

  // ログイン確認は裏で並行（キャッシュ表示を待たせない）
  if (id && pw) {
    setTimeout(() => {
      if (window._scheduleLoginBusy) return;
      window._scheduleLoginBusy = true;
      Promise.resolve(executeLogin({ fromCache: true, isAuto: true }))
        .finally(() => { window._scheduleLoginBusy = false; });
    }, 0);
  }
}
startScheduleOptimisticBoot_();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js?v=schedule-share5-push1', { scope: '/schedule' });
}
window.updatePlanRatio = function (planId, index, value) {
  const plan = cpPlans.find(p => p.id === planId);
  if (!plan) return;
  if (!plan.harvestRatios) plan.harvestRatios = [];

  let usedBefore = 0;
  for (let j = 0; j < index; j++) usedBefore += (plan.harvestRatios[j] || 0);
  usedBefore = Math.round(usedBefore * 10) / 10;
  const maxForThis = index === 0 ? 1 : Math.round((1 - usedBefore) * 10) / 10;

  let v = parseFloat(value);
  if (isNaN(v) || v <= 0) {
    plan.harvestRatios[index] = 0;
  } else {
    plan.harvestRatios[index] = Math.min(Math.round(v * 10) / 10, maxForThis);
  }

  // 以降の枠が残りを超えないよう丸め・クリア
  let used = 0;
  for (let j = 0; j <= index; j++) used += (plan.harvestRatios[j] || 0);
  used = Math.round(used * 10) / 10;
  for (let j = index + 1; j < plan.harvestRatios.length; j++) {
    const rem = Math.round((1 - used) * 10) / 10;
    if ((plan.harvestRatios[j] || 0) > rem) {
      plan.harvestRatios[j] = rem > 0 ? rem : 0;
    }
    used += (plan.harvestRatios[j] || 0);
    used = Math.round(used * 10) / 10;
  }

  updateCpCellsText(planId, true);
  if (typeof window.pushCpEditHistoryDebounced === 'function') window.pushCpEditHistoryDebounced(350);
};

window.setCpPlanInputMode = function (planId, mode) {
  const plan = cpPlans.find(p => p.id === planId);
  if (!plan) return;
  plan.inputMode = (mode === 'trays') ? 'trays' : 'area';
  const modeSel = document.getElementById('inputMode_' + planId);
  if (modeSel) modeSel.value = plan.inputMode;
  // 旧ラジオ互換
  const areaRadio = document.getElementById('inputModeArea_' + planId);
  const traysRadio = document.getElementById('inputModeTrays_' + planId);
  if (areaRadio) areaRadio.checked = plan.inputMode === 'area';
  if (traysRadio) traysRadio.checked = plan.inputMode === 'trays';
  updateRowParams(planId, plan.inputMode);
};

window.updateRowParams = function (planId, source) {
  const plan = cpPlans.find(p => p.id === planId);
  if (!plan) return;

  const areaEl = document.getElementById('area_' + planId);
  const traysEl = document.getElementById('trays_' + planId);
  const yieldRateEl = document.getElementById('yieldRate_' + planId);
  const successEl = document.getElementById('seedlingSuccess_' + planId);
  const modeSel = document.getElementById('inputMode_' + planId);
  const areaRadio = document.getElementById('inputModeArea_' + planId);
  const traysRadio = document.getElementById('inputModeTrays_' + planId);

  if (yieldRateEl) plan.yieldRate = parseFloat(yieldRateEl.value) || 0;
  if (successEl) plan.seedlingSuccess = parseFloat(successEl.value) || 0.1;

  // モードselect優先 → 旧ラジオ → source / plan.inputMode
  if (modeSel && (modeSel.value === 'trays' || modeSel.value === 'area')) {
    plan.inputMode = modeSel.value;
  } else if (traysRadio && traysRadio.checked) {
    plan.inputMode = 'trays';
  } else if (areaRadio && areaRadio.checked) {
    plan.inputMode = 'area';
  } else if (source === 'trays' || source === 'area') {
    plan.inputMode = source;
  } else if (!plan.inputMode) {
    plan.inputMode = 'area';
  }

  if (plan.inputMode === 'trays' && traysEl) {
    plan.trays = Math.max(0, parseFloat(traysEl.value) || 0);
  } else if (areaEl) {
    plan.areaA = Math.max(0, parseFloat(areaEl.value) || 0);
  }

  updateRowCalculations(planId);
  if (!window.cpBulkPlanLoadInProgress && typeof window.pushCpEditHistoryDebounced === 'function') {
    window.pushCpEditHistoryDebounced(400);
  }
};

/**
 * 面積 ↔ 枚数/株数 の双方向計算
 * inputMode === 'trays' のとき枚数/株数から面積を逆算
 * それ以外は面積から枚数/株数を算出
 */
window.updateRowCalculations = function (planId) {
  const plan = cpPlans.find(p => p.id === planId);
  if (!plan) return;

  const pSpaceM = (parseFloat(plan.pSpace) || 0) / 100;
  const rSpaceM = (parseFloat(plan.rSpace) || 0) / 100;
  const rows = parseFloat(plan.rows) || 0;
  const holes = parseFloat(plan.holes) || 1;
  const seedlingSuccess = Math.max(0.01, parseFloat(plan.seedlingSuccess) || 0.9);
  const yieldRate = parseFloat(plan.yieldRate) || 0;
  const ypp = parseFloat(plan.yieldPerPlant) || 1;
  const ipp = parseFloat(plan.itemsPerPack) || 1;
  const canGeom = pSpaceM > 0 && rSpaceM > 0 && rows > 0;
  const areaPerPlant = canGeom ? (rSpaceM / rows) * pSpaceM : 0;
  const inputMode = plan.inputMode === 'trays' ? 'trays' : 'area';

  let totalPlants = 0;

  if (inputMode === 'trays' && canGeom) {
    const trays = Math.max(0, parseFloat(plan.trays) || 0);
    const requiredSeedlings = (holes === 1) ? trays : (trays * holes);
    totalPlants = Math.floor(requiredSeedlings * seedlingSuccess);
    plan.trays = trays;
    if (areaPerPlant > 0) {
      const areaM2 = totalPlants * areaPerPlant;
      plan.areaA = Math.round((areaM2 / 100) * 10) / 10;
    }
  } else if (canGeom && plan.areaA > 0) {
    const areaM2 = plan.areaA * 100;
    totalPlants = Math.floor(areaM2 / areaPerPlant);
    const requiredSeedlings = Math.ceil(totalPlants / seedlingSuccess);
    if (holes === 1) {
      plan.trays = requiredSeedlings;
    } else {
      plan.trays = Math.ceil(requiredSeedlings / holes);
    }
  } else if (!canGeom && inputMode === 'trays') {
    plan.trays = Math.max(0, parseFloat(plan.trays) || 0);
    totalPlants = (holes === 1) ? plan.trays : (plan.trays * holes);
    totalPlants = Math.floor(totalPlants * seedlingSuccess);
  } else {
    if (inputMode === 'area') plan.trays = 0;
    totalPlants = 0;
  }

  plan.yield = totalPlants > 0
    ? Math.floor((totalPlants * yieldRate * ypp) / ipp)
    : 0;

  const areaInput = document.getElementById('area_' + planId);
  const traysInput = document.getElementById('trays_' + planId);
  const traysLabel = document.getElementById('calcTrays_' + planId);
  const yieldEl = document.getElementById('calcYield_' + planId);
  const unitEl = document.getElementById('unitTrays_' + planId);
  const unitInputEl = document.getElementById('unitTraysInput_' + planId);
  const modeSel = document.getElementById('inputMode_' + planId);
  const qtyUnitEl = document.getElementById('cpQtyUnit_' + planId);
  const areaRadio = document.getElementById('inputModeArea_' + planId);
  const traysRadio = document.getElementById('inputModeTrays_' + planId);
  const unit = holes === 1 ? '株' : '枚';
  const qtyLabel = unit;

  if (modeSel) {
    modeSel.value = inputMode === 'trays' ? 'trays' : 'area';
    const traysOpt = Array.from(modeSel.options).find(o => o.value === 'trays');
    if (traysOpt) traysOpt.textContent = unit;
  }
  if (areaRadio) areaRadio.checked = inputMode === 'area';
  if (traysRadio) traysRadio.checked = inputMode === 'trays';
  if (qtyUnitEl) qtyUnitEl.textContent = inputMode === 'area' ? 'a' : unit;

  // 選択中のみ表示・編集可。もう一方は非表示（計算値は保持）
  if (areaInput) {
    areaInput.disabled = inputMode !== 'area';
    areaInput.style.display = inputMode === 'area' ? '' : 'none';
    areaInput.style.background = inputMode === 'area' ? '#fff' : '#f0f0f0';
    if (inputMode !== 'area' || document.activeElement !== areaInput) {
      if (typeof window.ensureCpNumericSelectValue === 'function') {
        window.ensureCpNumericSelectValue(areaInput, plan.areaA, 1);
      } else {
        areaInput.value = plan.areaA != null ? plan.areaA : '';
      }
    }
  }
  if (traysInput) {
    traysInput.disabled = inputMode !== 'trays';
    traysInput.style.display = inputMode === 'trays' ? '' : 'none';
    traysInput.style.background = inputMode === 'trays' ? '#fff' : '#f0f0f0';
    if (inputMode !== 'trays' || document.activeElement !== traysInput) {
      if (typeof window.ensureCpNumericSelectValue === 'function') {
        window.ensureCpNumericSelectValue(traysInput, plan.trays, 0);
      } else {
        traysInput.value = plan.trays != null ? plan.trays : '';
      }
    }
  }
  if (traysLabel) traysLabel.innerText = (plan.trays || 0).toLocaleString();
  if (yieldEl) yieldEl.innerText = (plan.yield || 0).toLocaleString();
  if (unitEl) unitEl.innerText = unit;
  if (unitInputEl) unitInputEl.innerText = unit;
  const qtyLabelEl = document.getElementById('qtyLabel_' + planId);
  if (qtyLabelEl) qtyLabelEl.textContent = qtyLabel;
  const cardPSpaceEl = document.getElementById('cardPSpace_' + planId);
  if (cardPSpaceEl) cardPSpaceEl.textContent = plan.pSpace || '-';
  const cardPSpaceBadgeEl = document.getElementById('cardPSpaceCustomBadge_' + planId);
  if (cardPSpaceBadgeEl) cardPSpaceBadgeEl.style.display = plan.pSpaceCustom ? 'inline-block' : 'none';

  if (typeof updateVarietyCardFieldsDisplay === 'function') {
    updateVarietyCardFieldsDisplay(planId);
  }
  if (typeof refreshCpSeedProcureDisplay === 'function') {
    refreshCpSeedProcureDisplay(planId);
  }
  if (typeof refreshCpPlanEconomics === 'function') {
    refreshCpPlanEconomics(planId);
  }
  updateCpCellsText(planId);
};


window.updateFieldAllocations = function () {
  if (!window.globalFields) return;

  // 1. 各作型の使用期間(start~end)を取得
  let planDataList = [];
  cpPlans.forEach(plan => {
    const select = document.getElementById('fieldSelect_' + plan.id);
    const areaInput = document.getElementById('area_' + plan.id);
    const fId = select ? select.value : "";
    const area = (areaInput && fId) ? (parseFloat(areaInput.value) || 0) : 0;

    let start = 108, end = -1;
    const tr = document.querySelector(`#cpTableBody tr[data-plan-id="${plan.id}"]`);
    if (tr) {
      // 定植と収穫を対象とする
      const cells = tr.querySelectorAll('td[data-task="planting"], td[data-task="harvesting"]');
      cells.forEach(cell => {
        const mIdx = parseInt(cell.dataset.monthIndex, 10);
        const pIdx = parseInt(cell.dataset.period, 10);
        const t = mIdx * 6 + pIdx;
        if (t < start) start = t;
        if (t > end) end = t;
      });
    }

    if (start > end) {
      // 定植や収穫が1つも塗られていない場合、安全のため全期間占有とみなす
      start = 0; end = 107;
    }

    planDataList.push({ id: plan.id, fId: fId, area: area, start: start, end: end });
    if (select) plan.fieldId = fId;
  });

  // 2. 各プランのプルダウンの選択肢を再構築する
  cpPlans.forEach(plan => {
    const select = document.getElementById('fieldSelect_' + plan.id);
    if (!select) return;

    const currentVal = select.value;
    const myData = planDataList.find(p => p.id === plan.id);

    let html = '<option value="">圃場選択</option>';
    window.globalFields.forEach(f => {
      const totalArea = parseFloat(f.area) || 0;

      // このプラン(myData)の期間内で、他の作型がこの圃場を使う最大の面積を求める
      let maxOtherUsage = 0;
      for (let t = myData.start; t <= myData.end; t++) {
        let usageAtT = 0;
        planDataList.forEach(other => {
          if (other.id !== plan.id && other.fId === String(f.id)) {
            if (t >= other.start && t <= other.end) {
              usageAtT += other.area;
            }
          }
        });
        if (usageAtT > maxOtherUsage) {
          maxOtherUsage = usageAtT;
        }
      }

      let remaining = totalArea - maxOtherUsage;
      remaining = Math.round(remaining * 10) / 10;

      let label = `${f.name} (残${remaining}a)`;
      let selected = (currentVal === String(f.id)) ? 'selected' : '';
      html += `<option value="${f.id}" ${selected}>${label}</option>`;
    });

    select.innerHTML = html;

    // 選択された圃場の残り面積が入力面積より少ない場合、赤字にするなどの警告
    const areaInput = document.getElementById('area_' + plan.id);
    if (currentVal && areaInput) {
      const myArea = parseFloat(areaInput.value) || 0;
      let maxOtherUsage = 0;
      for (let t = myData.start; t <= myData.end; t++) {
        let usageAtT = 0;
        planDataList.forEach(other => {
          if (other.id !== plan.id && other.fId === currentVal) {
            if (t >= other.start && t <= other.end) {
              usageAtT += other.area;
            }
          }
        });
        if (usageAtT > maxOtherUsage) maxOtherUsage = usageAtT;
      }
      let fieldTotal = parseFloat(window.globalFields.find(f => f.id == currentVal)?.area) || 0;

      if (myArea > (fieldTotal - maxOtherUsage)) {
        areaInput.style.color = 'red';
        areaInput.title = '残り面積を超過しています';
      } else {
        areaInput.style.color = 'black';
        areaInput.title = '';
      }
    }
  });
};

window.assignTags = function () {
  if (typeof assignCpPlanTags === 'function') assignCpPlanTags();
};

// =============================================
// 圃場から栽培計画モード
// =============================================
window.isFieldCultivationMode = false;
window.fieldCultivationTargetFieldId = null;
window._fcCadReturnPending = false;
let drawnRidgePolygons = [];

function setFieldCultivationBannerActions_(opts) {
  opts = opts || {};
  const cadBtn = document.getElementById('fcOpenCadBtn');
  const wholeBtn = document.getElementById('fcWholeFieldBtn');
  if (cadBtn) cadBtn.style.display = opts.showCad ? 'block' : 'none';
  if (wholeBtn) wholeBtn.style.display = opts.showWhole ? 'block' : 'none';
}

function isFieldCultivationCadUiOpen_() {
  if (window._cadRegistryOpen) return true;
  if (typeof window.cadIsCadOverlayOpen_ === 'function' && window.cadIsCadOverlayOpen_()) return true;
  const overlay = document.getElementById('cadOverlay');
  if (overlay) {
    try {
      if (window.getComputedStyle(overlay).display !== 'none') return true;
    } catch (e) {
      if (overlay.style.display && overlay.style.display !== 'none') return true;
    }
  }
  const registry = document.getElementById('cadRegistryModal');
  if (registry) {
    const display = registry.style.display;
    if (display === 'flex' || display === 'block') return true;
  }
  return false;
}

window.startFieldCultivationMode = function () {
  window.isFieldCultivationMode = true;
  window.fieldCultivationTargetFieldId = null;
  window._fcCadReturnPending = false;
  document.getElementById('fieldCultivationModeBanner').style.display = 'flex';
  document.getElementById('fieldCultivationModeMessage').innerText = '🗺️ 栽培計画を立てる圃場をタップしてください';
  setFieldCultivationBannerActions_({ showCad: false, showWhole: false });
  if (infoWindow) infoWindow.close();
  if (window.PassionMapAlerts) {
    window.PassionMapAlerts.applyFieldAlertOverlaysOnMap({
      shouldPause: () => !!(window._soilMoistureOverlayOn || window.isSnrMapPickingPlot || window.isMultiCropMapPicking)
    });
    const fcSum = document.getElementById('fcFieldAlertSummary');
    window.PassionMapAlerts.renderFieldAlertSummaryBar(fcSum);
  }
};

window.cancelFieldCultivationMode = function () {
  window.isFieldCultivationMode = false;
  window.fieldCultivationTargetFieldId = null;
  window._fcCadReturnPending = false;
  document.getElementById('fieldCultivationModeBanner').style.display = 'none';
  setFieldCultivationBannerActions_({ showCad: false, showWhole: false });
  const fcSum = document.getElementById('fcFieldAlertSummary');
  if (fcSum) { fcSum.style.display = 'none'; fcSum.innerHTML = ''; }
  clearDrawnRidges();
  if (typeof updateMapVisuals === 'function') {
    updateMapVisuals();
  }
};

function clearDrawnRidges() {
  drawnRidgePolygons.forEach(item => {
    if (item.polygon) item.polygon.setMap(null);
    if (item.label) item.label.setMap(null);
  });
  drawnRidgePolygons = [];
}

function getPolygonCenter(coords) {
  let bounds = new google.maps.LatLngBounds();
  coords.forEach(pt => bounds.extend(pt));
  return bounds.getCenter();
}

/** スリム化されたuneSimData({_slim:true})の場合、GASからフル図面データを取得して復元 */
window.ensureFullCadUneSimData_ = async function (p) {
  if (!p || !p.uneSimData) return;
  let isSlim = false;
  try {
    const parsed = (typeof p.uneSimData === 'string') ? JSON.parse(p.uneSimData) : p.uneSimData;
    if (parsed && parsed._slim) isSlim = true;
  } catch (e) { }
  if (!isSlim) return;
  try {
    const history = await callGAS('getPolygonDrawingHistory', { id: p.id });
    if (Array.isArray(history) && history.length > 0 && history[0] && history[0].data) {
      p.uneSimData = history[0].data;
      if (typeof window.onCadDataSaved === 'function') {
        window.onCadDataSaved(p.id, history[0].data);
      }
    }
  } catch (e) {
    console.warn('CADフルデータ取得失敗:', e);
  }
};

window.handleFieldCultivationClick = async function (p) {
  if (!p || p.isMarker) {
    customAlert('圃場を選択してください。');
    return;
  }

  window.fieldCultivationTargetFieldId = String(p.id);
  await window.ensureFullCadUneSimData_(p);
  const ridges = getCadRidgeShapes(p);
  if (!ridges.length) {
    const bounds = new google.maps.LatLngBounds();
    if (p.coords) p.coords.forEach(pt => bounds.extend(pt));
    if (!bounds.isEmpty()) map.fitBounds(bounds);
    clearDrawnRidges();
    document.getElementById('fieldCultivationModeMessage').innerText =
      'この圃場には畝CADがありません。畝CADを開いて登録してください';
    setFieldCultivationBannerActions_({ showCad: true, showWhole: true });
    return;
  }

  // 圃場にズーム
  const bounds = new google.maps.LatLngBounds();
  p.coords.forEach(pt => bounds.extend(pt));
  map.fitBounds(bounds);

  // 既存の畝描画をクリア
  clearDrawnRidges();

  document.getElementById('fieldCultivationModeMessage').innerText = '🌱 栽培計画を登録する畝をタップしてください（キャンセルで終了）';
  setFieldCultivationBannerActions_({ showCad: true, showWhole: false });

  // 畝ポリゴンを描画
  ridges.forEach((entry) => {
    const coords = entry.coords;
    const index = entry.index;
    const une = entry.une;
    if (!coords || coords.length < 3) return;

    const label = getCadRidgeLabel(une, index);
    const ridgeName = p.name + ' (' + label + ')';

    // 既存の計画があるか確認（俯瞰表示用）
    const ridgeTasks = globalSchedules.filter(t => t.fieldName === ridgeName);
    const hasPlan = ridgeTasks.length > 0;
    const fillColor = hasPlan ? '#FF9800' : '#8BC34A';

    const ridgePoly = new google.maps.Polygon({
      paths: coords,
      map: map,
      fillColor: fillColor,
      fillOpacity: 0.8,
      strokeColor: '#33691E',
      strokeWeight: 2,
      zIndex: 100
    });

    // ラベル表示
    const labelText = hasPlan ? (ridgeTasks[0].cropName || '計画あり') : label;
    const ridgeCenter = getPolygonCenter(coords);
    const marker = new google.maps.Marker({
      position: ridgeCenter,
      map: map,
      label: { text: labelText, color: '#000', fontSize: '12px', fontWeight: 'bold' },
      icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 },
      zIndex: 101
    });

    // 畝クリック時の処理
    google.maps.event.addListener(ridgePoly, 'click', function (e) {
      if (typeof e.stop === 'function') e.stop();

      const areaSqMeters = google.maps.geometry.spherical.computeArea(ridgePoly.getPath());
      const areaAres = Math.round((areaSqMeters / 100) * 10) / 10;
      const selectionId = makeRidgeSelectionId(p.id, index);

      cancelFieldCultivationMode();
      if (typeof openCultivationPlanFromField === 'function') {
        openCultivationPlanFromField(p, {
          fieldIds: [selectionId],
          areaA: areaAres,
          label: ridgeName
        });
      } else if (typeof openCultivationPlanModal === 'function') {
        openCultivationPlanModal();
      }
    });

    drawnRidgePolygons.push({ polygon: ridgePoly, label: marker });
  });
};

/** ポップアップなどから特定圃場で栽培計画を開始 */
window.startCultivationPlanForField = async function (fieldId) {
  const p = (typeof loadedPolygons !== 'undefined') ? loadedPolygons[fieldId] : null;
  if (!p || p.isMarker) {
    if (typeof customAlert === 'function') customAlert('圃場が見つかりません。');
    else alert('圃場が見つかりません。');
    return;
  }
  if (infoWindow) infoWindow.close();

  startFieldCultivationMode();
  await handleFieldCultivationClick(p);
};

window.openCadFromFieldCultivationMode = async function () {
  const fid = window.fieldCultivationTargetFieldId;
  if (!fid) {
    if (typeof customAlert === 'function') customAlert('先に圃場を選択してください。');
    return;
  }
  window._fcCadReturnPending = true;
  try {
    if (typeof window.openCadRegistry === 'function') {
      await window.openCadRegistry(fid);
    } else if (typeof window.openCADMode === 'function') {
      await window.openCADMode(fid, { blank: true });
    } else if (typeof customAlert === 'function') {
      customAlert('畝CAD機能を読み込めませんでした。');
    }
  } catch (e) {
    console.warn('畝CADを開けませんでした:', e);
  }
  setTimeout(function () {
    if (!isFieldCultivationCadUiOpen_()) window._fcCadReturnPending = false;
  }, 0);
};

window.openWholeFieldCultivationFromMode = function () {
  const fid = window.fieldCultivationTargetFieldId;
  const p = (fid && typeof loadedPolygons !== 'undefined') ? loadedPolygons[fid] : null;
  if (!p || p.isMarker) {
    if (typeof customAlert === 'function') customAlert('圃場を選択してください。');
    return;
  }
  cancelFieldCultivationMode();
  if (typeof openCultivationPlanFromField === 'function') {
    openCultivationPlanFromField(p, {
      skipRidgeChoice: true,
      fieldIds: [p.id],
      areaA: parseFloat(p.area) || computeCoordsAreaAres(p.coords) || 0,
      label: p.name
    });
  } else if (typeof openCultivationPlanModal === 'function') {
    openCultivationPlanModal();
  }
};

async function reloadCultivationFieldCad_(p) {
  if (!p) return;
  try { await window.ensureFullCadUneSimData_(p); } catch (e) { }
}

async function resumeFieldCultivationAfterCad_(fieldId) {
  if (!window._fcCadReturnPending) return;
  if (isFieldCultivationCadUiOpen_()) return;
  const fid = String(fieldId || window.fieldCultivationTargetFieldId || '');
  window._fcCadReturnPending = false;
  if (!fid) return;
  const p = (typeof loadedPolygons !== 'undefined') ? loadedPolygons[fid] : null;
  if (!p || p.isMarker) return;
  if (!window.isFieldCultivationMode) {
    window.isFieldCultivationMode = true;
    const banner = document.getElementById('fieldCultivationModeBanner');
    if (banner) banner.style.display = 'flex';
  }
  await reloadCultivationFieldCad_(p);
  await handleFieldCultivationClick(p);
}

window.onCadModeClosed = function (info) {
  if (!window._fcCadReturnPending) return;
  resumeFieldCultivationAfterCad_(info && info.fieldId);
};

window.onCadRegistryClosed = function (info) {
  if (!window._fcCadReturnPending) return;
  setTimeout(function () {
    resumeFieldCultivationAfterCad_(info && info.fieldId);
  }, 0);
};

// =============================================
// 🗺️ 圃場複数選択モード (地図上での選択 / CAD畝対応)
// =============================================
window.isMapSelectingField = false;
window.mapSelectionPlanId = null;
window.mapSelectedFieldIds = [];
window.mapSelectingRidgesForFieldId = null;

/** 畝CADのuneSimDataを正規化して畝配列を返す */
function parseCadUneSimData(uneSimData) {
  if (!uneSimData || String(uneSimData).trim() === '' || String(uneSimData).trim() === '[]') {
    return null;
  }
  let data;
  try {
    data = (typeof uneSimData === 'string') ? JSON.parse(uneSimData) : uneSimData;
  } catch (e) {
    return null;
  }
  if (!data) return null;

  // 新形式: { unePolygons: [{ coords, group, customLabel }, ...] }
  if (!Array.isArray(data) && Array.isArray(data.unePolygons)) {
    return data;
  }
  // 旧形式: [{ polygon: [...] }, ...] → 新形式に寄せる
  if (Array.isArray(data)) {
    return {
      unePolygons: data.map(item => {
        if (!item) return { coords: [] };
        if (item.coords) return item;
        if (item.polygon) return { coords: item.polygon, group: item.group || '', customLabel: item.customLabel || '' };
        if (Array.isArray(item)) return { coords: item };
        return { coords: [] };
      })
    };
  }
  return null;
}

function getCadRidgeShapes(p) {
  if (!p) return [];
  const data = parseCadUneSimData(p.uneSimData);
  if (!data || !Array.isArray(data.unePolygons)) return [];
  // 元のインデックスを保持（選択IDがずれないように）
  return data.unePolygons.map((u, index) => ({
    une: u,
    index: index,
    coords: getCadRidgeCoords(u)
  })).filter(e => e.coords && e.coords.length >= 3);
}

function getCadRidgeCoords(une) {
  if (!une) return null;
  if (Array.isArray(une.coords)) return une.coords;
  if (Array.isArray(une.polygon)) return une.polygon;
  if (Array.isArray(une)) return une;
  return null;
}

function getCadRidgeLabel(une, index) {
  if (une && une.customLabel) return String(une.customLabel);
  if (une && une.group) return String(une.group) + '-' + (index + 1);
  return '畝' + (index + 1);
}

function makeRidgeSelectionId(fieldId, uneIndex) {
  return String(fieldId) + '#une#' + uneIndex;
}

function parseFieldSelectionId(selId) {
  const m = String(selId).match(/^(.+)#une#(\d+)$/);
  if (m) {
    return { type: 'une', fieldId: m[1], uneIndex: parseInt(m[2], 10) };
  }
  return { type: 'field', fieldId: String(selId), uneIndex: null };
}

function computeCoordsAreaAres(coords) {
  if (!coords || coords.length < 3 || !google.maps || !google.maps.geometry) return 0;
  try {
    const path = coords.map(c => new google.maps.LatLng(
      typeof c.lat === 'function' ? c.lat() : parseFloat(c.lat),
      typeof c.lng === 'function' ? c.lng() : parseFloat(c.lng)
    ));
    const sqm = google.maps.geometry.spherical.computeArea(path);
    return Math.round((sqm / 100) * 10) / 10;
  } catch (e) {
    return 0;
  }
}

/** 選択ID → 面積(a)と表示名 */
window.resolveFieldSelectionInfo = function (selId) {
  const parsed = parseFieldSelectionId(selId);
  const p = (typeof loadedPolygons !== 'undefined') ? loadedPolygons[parsed.fieldId] : null;
  if (!p) {
    return { area: 0, name: String(selId), fieldId: parsed.fieldId, type: parsed.type };
  }
  if (parsed.type === 'field') {
    return {
      area: parseFloat(p.area) || 0,
      name: p.name || parsed.fieldId,
      fieldId: parsed.fieldId,
      type: 'field'
    };
  }
  const data = parseCadUneSimData(p.uneSimData);
  const une = (data && data.unePolygons) ? data.unePolygons[parsed.uneIndex] : null;
  const coords = getCadRidgeCoords(une);
  const label = getCadRidgeLabel(une, parsed.uneIndex);
  return {
    area: computeCoordsAreaAres(coords),
    name: (p.name || parsed.fieldId) + '(' + label + ')',
    fieldId: parsed.fieldId,
    type: 'une',
    uneIndex: parsed.uneIndex
  };
};

function removeSelectionsForField(fieldId) {
  const fid = String(fieldId);
  window.mapSelectedFieldIds = window.mapSelectedFieldIds.filter(id => {
    const parsed = parseFieldSelectionId(id);
    return parsed.fieldId !== fid;
  });
}

function fieldHasAnySelection(fieldId) {
  const fid = String(fieldId);
  return window.mapSelectedFieldIds.some(id => parseFieldSelectionId(id).fieldId === fid);
}

window.openFieldSelectMap = function (planId) {
  const plan = cpPlans.find(p => p.id === planId);
  if (!plan) return;

  window.mapSelectionPlanId = planId;
  window.mapSelectedFieldIds = [...(plan.fieldIds || [])];
  window.mapSelectingRidgesForFieldId = null;
  window._lastTappedSelectFieldId = null;
  window.isMapSelectingField = true;

  // 栽培計画モーダルを一旦非表示にする
  document.getElementById('cultivationPlanModal').style.display = 'none';

  // 圃場選択バナーを表示
  document.getElementById('fieldSelectionMapBanner').style.display = 'flex';
  const ridgeActions = document.getElementById('fsRidgeActions');
  if (ridgeActions) ridgeActions.style.display = 'none';

  // マップ上のポリゴンをハイライト
  window.highlightSelectedFieldsOnMap();
  window.updateFieldSelectionBanner();
};

window.highlightSelectedFieldsOnMap = function () {
  const skipAlertIds = {};
  for (let id in loadedPolygons) {
    const p = loadedPolygons[id];
    if (p.isMarker || !p.polygon) continue;

    const val = String(p.id);
    const isSelected = fieldHasAnySelection(val);
    const isFocus = window.mapSelectingRidgesForFieldId && String(window.mapSelectingRidgesForFieldId) === val;

    if (isFocus) {
      skipAlertIds[val] = true;
      p.polygon.setOptions({
        strokeColor: '#FFEB3B',
        strokeWeight: 4,
        fillOpacity: 0.15
      });
    } else if (isSelected) {
      skipAlertIds[val] = true;
      p.polygon.setOptions({
        strokeColor: '#FFEB3B',
        strokeWeight: 4,
        fillOpacity: 0.8
      });
    } else {
      const originalColor = p.color || '#4CAF50';
      p.polygon.setOptions({
        strokeColor: originalColor,
        strokeWeight: 1,
        fillColor: originalColor,
        fillOpacity: 0.3
      });
    }
  }
  if (window.PassionMapAlerts && typeof window.PassionMapAlerts.applyFieldAlertOverlaysOnMap === 'function') {
    window.PassionMapAlerts.applyFieldAlertOverlaysOnMap({
      skipIds: skipAlertIds,
      shouldPause: () => !!(window._soilMoistureOverlayOn || window.isSnrMapPickingPlot || window.isMultiCropMapPicking)
    });
  }
};

if (window.PassionMapAlerts && typeof window.PassionMapAlerts.registerRefreshCallback === 'function' && !window._schedAlertsRefreshBound) {
  window._schedAlertsRefreshBound = true;
  window.PassionMapAlerts.registerRefreshCallback(() => {
    if (window.isFieldCultivationMode && typeof window.PassionMapAlerts.applyFieldAlertOverlaysOnMap === 'function') {
      window.PassionMapAlerts.applyFieldAlertOverlaysOnMap({
        shouldPause: () => !!(window._soilMoistureOverlayOn || window.isSnrMapPickingPlot || window.isMultiCropMapPicking)
      });
      const fcSum = document.getElementById('fcFieldAlertSummary');
      if (fcSum) window.PassionMapAlerts.renderFieldAlertSummaryBar(fcSum);
    }
  });
}

window.updateFieldSelectionBanner = function () {
  const planId = window.mapSelectionPlanId;
  if (!planId) return;
  const plan = cpPlans.find(p => p.id === planId);
  if (!plan) return;

  const areaInput = document.getElementById('area_' + planId);
  const targetArea = areaInput ? (parseFloat(areaInput.value) || 0) : (plan.areaA || 0);

  let selectedArea = 0;
  let selectedNames = [];
  window.mapSelectedFieldIds.forEach(id => {
    const info = window.resolveFieldSelectionInfo(id);
    selectedArea += info.area || 0;
    selectedNames.push(info.name);
  });

  selectedArea = Math.round(selectedArea * 10) / 10;
  let diffArea = targetArea - selectedArea;
  diffArea = Math.round(diffArea * 10) / 10;

  const varInfo = document.getElementById('fieldSelectionVarietyInfo');
  if (varInfo) {
    varInfo.innerText = `品種: ${plan.crop} - ${plan.variety} (目標: ${targetArea}a)`;
  }

  const hintEl = document.getElementById('fieldSelectionModeHint');
  if (hintEl) {
    if (window.mapSelectingRidgesForFieldId) {
      const fp = loadedPolygons[window.mapSelectingRidgesForFieldId];
      hintEl.innerText = (fp ? fp.name : '') + ' の畝をタップして選択/解除';
    } else {
      hintEl.innerText = '畝CAD登録がある圃場は畝単位で選べます';
    }
  }

  const selAreaEl = document.getElementById('fsSelectedArea');
  if (selAreaEl) selAreaEl.innerText = selectedArea;

  const diffAreaEl = document.getElementById('fsDiffArea');
  if (diffAreaEl) {
    diffAreaEl.innerText = diffArea;
    diffAreaEl.style.color = diffArea > 0 ? '#ffeb3b' : '#fff';
  }

  const listEl = document.getElementById('fsSelectedFieldsList');
  if (listEl) {
    if (selectedNames.length > 0) {
      const htmlItems = window.mapSelectedFieldIds.map(id => {
        const info = window.resolveFieldSelectionInfo(id);
        const escName = String(info.name || '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
        const fp = loadedPolygons[info.fieldId];
        const badge = (window.PassionMapAlerts && typeof window.PassionMapAlerts.buildFieldBadgeHtml === 'function')
          ? window.PassionMapAlerts.buildFieldBadgeHtml(info.fieldId, fp ? fp.name : info.name, { compact: true })
          : '';
        return escName + badge;
      });
      listEl.innerHTML = '選択中: ' + htmlItems.join(', ');
    } else {
      listEl.innerText = '選択中の圃場: なし';
    }
  }

  if (window.PassionMapAlerts) {
    const sumEl = document.getElementById('fsFieldAlertSummary');
    window.PassionMapAlerts.renderFieldAlertSummaryBar(sumEl);
    const focEl = document.getElementById('fsFocusedFieldAlerts');
    let targetFid = window.mapSelectingRidgesForFieldId || window._lastTappedSelectFieldId || '';
    if (!targetFid && window.mapSelectedFieldIds.length) {
      const lastSel = window.resolveFieldSelectionInfo(window.mapSelectedFieldIds[window.mapSelectedFieldIds.length - 1]);
      targetFid = lastSel.fieldId || '';
    }
    const targetPoly = targetFid ? loadedPolygons[targetFid] : null;
    window.PassionMapAlerts.renderFocusedFieldAlertBox(focEl, targetFid, targetPoly ? targetPoly.name : '');
  }

  const ridgeActions = document.getElementById('fsRidgeActions');
  if (ridgeActions) {
    ridgeActions.style.display = window.mapSelectingRidgesForFieldId ? 'flex' : 'none';
  }
};

window.handleMapSelectFieldToggle = async function (p) {
  if (!window.isMapSelectingField) return;
  window._lastTappedSelectFieldId = String(p.id);

  await window.ensureFullCadUneSimData_(p);
  // 畝選択ビュー中に別圃場をタップ → そちらへ切替
  const ridges = getCadRidgeShapes(p);
  if (ridges.length > 0) {
    window.enterRidgeSelectionView(p);
    return;
  }

  // CADなし → 従来どおり圃場全体トグル
  window.exitRidgeSelectionView(true);
  const val = String(p.id);
  const idx = window.mapSelectedFieldIds.indexOf(val);

  if (idx > -1) {
    window.mapSelectedFieldIds.splice(idx, 1);
  } else {
    // 念のため同圃場の畝選択を除去してから全体追加
    removeSelectionsForField(val);
    window.mapSelectedFieldIds.push(val);
  }

  window.highlightSelectedFieldsOnMap();
  window.updateFieldSelectionBanner();
};

window.enterRidgeSelectionView = function (p) {
  const ridges = getCadRidgeShapes(p);
  if (!ridges.length) return;

  window.mapSelectingRidgesForFieldId = String(p.id);
  window._lastTappedSelectFieldId = String(p.id);
  clearDrawnRidges();

  const bounds = new google.maps.LatLngBounds();
  if (p.coords) p.coords.forEach(pt => bounds.extend(pt));

  ridges.forEach((entry) => {
    const coords = entry.coords;
    const index = entry.index;
    const une = entry.une;
    if (!coords || coords.length < 3) return;
    coords.forEach(pt => bounds.extend(pt));

    const selId = makeRidgeSelectionId(p.id, index);
    const isSelected = window.mapSelectedFieldIds.includes(selId);
    const label = getCadRidgeLabel(une, index);

    const ridgePoly = new google.maps.Polygon({
      paths: coords,
      map: map,
      fillColor: isSelected ? '#FFEB3B' : '#8BC34A',
      fillOpacity: isSelected ? 0.85 : 0.55,
      strokeColor: isSelected ? '#F57F17' : '#33691E',
      strokeWeight: isSelected ? 3 : 2,
      zIndex: 120,
      clickable: true
    });

    const marker = new google.maps.Marker({
      position: getPolygonCenter(coords),
      map: map,
      label: { text: label, color: '#000', fontSize: '11px', fontWeight: 'bold' },
      icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 },
      zIndex: 121,
      clickable: false
    });

    google.maps.event.addListener(ridgePoly, 'click', function (e) {
      if (typeof e.stop === 'function') e.stop();
      window.toggleRidgeSelection(p.id, index, ridgePoly, marker, label);
    });

    drawnRidgePolygons.push({ polygon: ridgePoly, label: marker, selId: selId, uneIndex: index });
  });

  if (!bounds.isEmpty()) map.fitBounds(bounds);
  window.highlightSelectedFieldsOnMap();
  window.updateFieldSelectionBanner();
};

window.toggleRidgeSelection = function (fieldId, uneIndex, ridgePoly, marker, label) {
  const selId = makeRidgeSelectionId(fieldId, uneIndex);
  // 圃場全体選択と畝選択は排他
  const wholeIdx = window.mapSelectedFieldIds.indexOf(String(fieldId));
  if (wholeIdx > -1) window.mapSelectedFieldIds.splice(wholeIdx, 1);

  const idx = window.mapSelectedFieldIds.indexOf(selId);
  let nowSelected;
  if (idx > -1) {
    window.mapSelectedFieldIds.splice(idx, 1);
    nowSelected = false;
  } else {
    window.mapSelectedFieldIds.push(selId);
    nowSelected = true;
  }

  if (ridgePoly) {
    ridgePoly.setOptions({
      fillColor: nowSelected ? '#FFEB3B' : '#8BC34A',
      fillOpacity: nowSelected ? 0.85 : 0.55,
      strokeColor: nowSelected ? '#F57F17' : '#33691E',
      strokeWeight: nowSelected ? 3 : 2
    });
  }
  window.highlightSelectedFieldsOnMap();
  window.updateFieldSelectionBanner();
};

window.selectWholeFieldInRidgeMode = function () {
  const fieldId = window.mapSelectingRidgesForFieldId;
  if (!fieldId) return;
  removeSelectionsForField(fieldId);
  window.mapSelectedFieldIds.push(String(fieldId));
  // 畝ハイライトを未選択色に戻す
  drawnRidgePolygons.forEach(item => {
    if (item.polygon) {
      item.polygon.setOptions({
        fillColor: '#8BC34A',
        fillOpacity: 0.55,
        strokeColor: '#33691E',
        strokeWeight: 2
      });
    }
  });
  window.highlightSelectedFieldsOnMap();
  window.updateFieldSelectionBanner();
};

window.exitRidgeSelectionView = function (silent) {
  window.mapSelectingRidgesForFieldId = null;
  clearDrawnRidges();
  if (!silent) {
    window.highlightSelectedFieldsOnMap();
    window.updateFieldSelectionBanner();
  }
};

window.confirmFieldSelection = function () {
  const planId = window.mapSelectionPlanId;
  if (!planId) return;
  const plan = cpPlans.find(p => p.id === planId);
  if (plan) {
    plan.fieldIds = [...window.mapSelectedFieldIds];
    if (typeof updateVarietyCardFieldsDisplay === 'function') {
      updateVarietyCardFieldsDisplay(planId);
    }
    // 圃場選択が変更されたので、未実行計画として保存する
    if (typeof saveCultivationPlan === 'function') {
      saveCultivationPlan({ keepOpen: true, silent: true });
    }
    if (typeof window.pushCpEditHistory === 'function') window.pushCpEditHistory();
  }
  window.exitFieldSelectionMode();
};

window.cancelFieldSelection = function () {
  window.exitFieldSelectionMode();
};

window.exitFieldSelectionMode = function () {
  window.isMapSelectingField = false;
  window.mapSelectionPlanId = null;
  window.mapSelectedFieldIds = [];
  window.mapSelectingRidgesForFieldId = null;
  window._lastTappedSelectFieldId = null;
  clearDrawnRidges();

  // バナーを非表示
  const banner = document.getElementById('fieldSelectionMapBanner');
  if (banner) banner.style.display = 'none';
  const ridgeActions = document.getElementById('fsRidgeActions');
  if (ridgeActions) ridgeActions.style.display = 'none';

  // 栽培計画モーダルを再表示
  const modal = document.getElementById('cultivationPlanModal');
  if (modal) modal.style.display = 'flex';

  // マップ表示を元に戻す
  if (typeof updateMapVisuals === 'function') {
    updateMapVisuals();
  }
};

window.openRadarModal = function (lat, lng) {
  if (typeof window.openAppRainRadarModal === 'function') {
    window.openAppRainRadarModal(lat, lng);
    return;
  }
  const url = `https://weather.yahoo.co.jp/weather/zoomradar/?lat=${lat}&lon=${lng}&z=11`;
  window.open(url, `_blank`);
};

window.closeRadarModal = function () {
  if (typeof window.closeAppRainRadarModal === 'function') {
    window.closeAppRainRadarModal();
    return;
  }
  const modal = document.getElementById(`radarModal`);
  if (modal) modal.style.display = `none`;
};

// ====== 畑の衛星確認（現状: Google衛星 / 生育: Sentinel-2） ======
window._fieldSat = {
  tab: 'now',
  map: null,
  overlays: [],
  selectedFieldId: null,
  scenes: [],
  viewMode: 'visual',
  compare: false,
  itemA: null,
  itemB: null,
  pickSlot: 'A',
  growthMaps: { A: null, B: null },
  growthOverlays: { A: null, B: null },
  growthPolys: { A: [], B: [] }
};

window.getFieldSatFields = function () {
  const list = [];
  for (const id in loadedPolygons) {
    const p = loadedPolygons[id];
    if (!p || p.isMarker || !p.coords || p.coords.length < 3) continue;
    list.push(p);
  }
  list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ja'));
  return list;
};

window.getFieldSatBounds = function (field) {
  const bounds = new google.maps.LatLngBounds();
  (field.coords || []).forEach(pt => bounds.extend(pt));
  return bounds;
};

window.getFieldSatBbox = function (field, padRatio) {
  const pad = typeof padRatio === 'number' ? padRatio : 0.5;
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  (field.coords || []).forEach(pt => {
    minLat = Math.min(minLat, pt.lat);
    maxLat = Math.max(maxLat, pt.lat);
    minLng = Math.min(minLng, pt.lng);
    maxLng = Math.max(maxLng, pt.lng);
  });
  const midLat = (minLat + maxLat) / 2;
  // Sentinel-2は約10m。圃場だけ切り出すと数ピクセルしかなく粗くなるため、最低約1.2km四方にする
  const minMeters = 1200;
  const minDegLat = minMeters / 111320;
  const minDegLng = minMeters / (111320 * Math.max(0.2, Math.cos(midLat * Math.PI / 180)));
  let halfLat = Math.max((maxLat - minLat) * (0.5 + pad), minDegLat / 2);
  let halfLng = Math.max((maxLng - minLng) * (0.5 + pad), minDegLng / 2);
  const west = ((minLng + maxLng) / 2) - halfLng;
  const east = ((minLng + maxLng) / 2) + halfLng;
  const south = midLat - halfLat;
  const north = midLat + halfLat;
  return {
    west, south, east, north,
    str: `${west.toFixed(6)},${south.toFixed(6)},${east.toFixed(6)},${north.toFixed(6)}`
  };
};

window.populateFieldSatSelect = function () {
  const sel = document.getElementById('fieldSatFieldSelect');
  if (!sel) return;
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const fields = window.getFieldSatFields();
  const prev = window._fieldSat.selectedFieldId || sel.value;
  sel.innerHTML = '<option value="">地図中心付近（圃場未選択）</option>' +
    fields.map(f => `<option value="${esc(f.id)}">${esc(f.name || f.id)}</option>`).join('');
  if (prev && fields.some(f => String(f.id) === String(prev))) {
    sel.value = prev;
    window._fieldSat.selectedFieldId = prev;
  } else if (!prev && fields.length === 1) {
    sel.value = fields[0].id;
    window._fieldSat.selectedFieldId = fields[0].id;
  }
};

window.getSelectedFieldSatField = function () {
  const id = window._fieldSat.selectedFieldId || document.getElementById('fieldSatFieldSelect')?.value;
  if (!id) return null;
  return loadedPolygons[id] || null;
};

window.clearFieldSatOverlays = function () {
  (window._fieldSat.overlays || []).forEach(o => {
    try { o.setMap(null); } catch (e) { }
  });
  window._fieldSat.overlays = [];
};

window.drawFieldSatOverlays = function () {
  const fmap = window._fieldSat.map;
  if (!fmap) return;
  window.clearFieldSatOverlays();
  const selectedId = window._fieldSat.selectedFieldId;
  const fields = window.getFieldSatFields();
  fields.forEach(f => {
    const isSel = selectedId && String(f.id) === String(selectedId);
    const poly = new google.maps.Polygon({
      paths: f.coords,
      map: fmap,
      fillColor: isSel ? '#FFEB3B' : '#4CAF50',
      fillOpacity: isSel ? 0.15 : 0.08,
      strokeColor: isSel ? '#FFEB3B' : '#81C784',
      strokeOpacity: 1,
      strokeWeight: isSel ? 3 : 1.5,
      clickable: true
    });
    poly.addListener('click', () => {
      window._fieldSat.selectedFieldId = f.id;
      const sel = document.getElementById('fieldSatFieldSelect');
      if (sel) sel.value = f.id;
      window.drawFieldSatOverlays();
      window.focusFieldSatOnSelection();
      if (window._fieldSat.tab === 'growth') {
        window.searchFieldSatScenes();
      }
    });
    window._fieldSat.overlays.push(poly);
  });
};

window.initFieldSatMap = function () {
  const el = document.getElementById('fieldSatMap');
  if (!el || typeof google === 'undefined') return;
  if (!window._fieldSat.map) {
    let center = { lat: 33.91, lng: 134.66 };
    try {
      if (map && map.getCenter) center = { lat: map.getCenter().lat(), lng: map.getCenter().lng() };
    } catch (e) { }
    window._fieldSat.map = new google.maps.Map(el, {
      center,
      zoom: 18,
      maxZoom: 22,
      mapTypeId: 'satellite',
      tilt: 0,
      heading: 0,
      gestureHandling: 'greedy',
      disableDefaultUI: true,
      zoomControl: false,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false
    });
  }
  setTimeout(() => {
    google.maps.event.trigger(window._fieldSat.map, 'resize');
    window.drawFieldSatOverlays();
    window.focusFieldSatOnSelection();
  }, 80);
};

window.focusFieldSatOnSelection = function () {
  const field = window.getSelectedFieldSatField();
  const fmap = window._fieldSat.map;
  if (!fmap) return;
  if (field) {
    const bounds = window.getFieldSatBounds(field);
    fmap.fitBounds(bounds, 48);
    const listener = google.maps.event.addListenerOnce(fmap, 'idle', () => {
      if (fmap.getZoom() > 20) fmap.setZoom(20);
    });
    void listener;
  } else {
    try {
      if (map && map.getCenter) {
        fmap.setCenter(map.getCenter());
        fmap.setZoom(Math.max(17, map.getZoom() || 17));
      }
    } catch (e) { }
  }
};

window.onFieldSatFieldChange = function () {
  const sel = document.getElementById('fieldSatFieldSelect');
  window._fieldSat.selectedFieldId = sel ? sel.value : null;
  window.drawFieldSatOverlays();
  window.focusFieldSatOnSelection();
  if (window._fieldSat.tab === 'growth' && window._fieldSat.selectedFieldId) {
    window.searchFieldSatScenes();
  }
};

window.setFieldSatTab = function (tab) {
  window._fieldSat.tab = tab;
  const nowBtn = document.getElementById('fieldSatTab_now');
  const growthBtn = document.getElementById('fieldSatTab_growth');
  const nowPanel = document.getElementById('fieldSatPanel_now');
  const growthPanel = document.getElementById('fieldSatPanel_growth');
  const hint = document.getElementById('fieldSatHint');
  const active = { background: '#2E7D32', borderColor: '#A5D6A7' };
  const idle = { background: '#333', borderColor: '#666' };
  if (nowBtn) Object.assign(nowBtn.style, tab === 'now' ? active : idle);
  if (growthBtn) Object.assign(growthBtn.style, tab === 'growth' ? active : idle);
  if (nowPanel) nowPanel.style.display = tab === 'now' ? 'flex' : 'none';
  if (growthPanel) growthPanel.style.display = tab === 'growth' ? 'flex' : 'none';
  if (hint) {
    hint.innerText = tab === 'now'
      ? '高解像度の衛星写真で畑の見た目を確認'
      : 'Sentinel-2で植生の変化を日付比較（約10m）';
  }
  if (tab === 'now') {
    window.initFieldSatMap();
  } else if (tab === 'growth') {
    window.ensureFieldSatGrowthMap('A');
    if (window._fieldSat.compare) window.ensureFieldSatGrowthMap('B');
    if (window._fieldSat.selectedFieldId && !(window._fieldSat.scenes || []).length) {
      window.searchFieldSatScenes();
    } else {
      window.renderFieldSatImages();
    }
  }
};

window.openFieldSatModal = function () {
  const modal = document.getElementById('fieldSatModal');
  if (!modal) return;
  modal.style.display = 'flex';
  window.populateFieldSatSelect();
  // 地図上で見ている圃場があれば優先
  if (!window._fieldSat.selectedFieldId && map) {
    try {
      const c = map.getCenter();
      let best = null, bestD = Infinity;
      window.getFieldSatFields().forEach(f => {
        const b = window.getFieldSatBounds(f);
        const ctr = b.getCenter();
        const d = Math.hypot(ctr.lat() - c.lat(), ctr.lng() - c.lng());
        if (d < bestD) { bestD = d; best = f; }
      });
      if (best && bestD < 0.05) {
        window._fieldSat.selectedFieldId = best.id;
        const sel = document.getElementById('fieldSatFieldSelect');
        if (sel) sel.value = best.id;
      }
    } catch (e) { }
  }
  window.setFieldSatTab(window._fieldSat.tab || 'now');
  if (window._fieldSat.tab === 'now') window.initFieldSatMap();
};

window.closeFieldSatModal = function () {
  const modal = document.getElementById('fieldSatModal');
  if (modal) modal.style.display = 'none';
};

// 圃場ポップアップから衛星モーダルを直接開くヘルパー
window.openFieldSatForField = function (fieldId) {
  infoWindow.close();
  // 対象圃場を事前選択してからモーダルを開く
  window._fieldSat.selectedFieldId = fieldId;
  window.openFieldSatModal();
  // セレクトボックスも同期
  const sel = document.getElementById('fieldSatFieldSelect');
  if (sel) sel.value = fieldId;
  // 「現状確認」タブで自動表示
  window.setFieldSatTab('now');
};

window.setFieldSatViewMode = function (mode) {
  window._fieldSat.viewMode = mode;
  const legend = document.getElementById('fieldSatNdviLegend');
  if (legend) legend.style.display = mode === 'ndvi' ? 'block' : 'none';
  window.renderFieldSatImages();
};

window.toggleFieldSatCompare = function (on) {
  window._fieldSat.compare = !!on;
  const paneB = document.getElementById('fieldSatPaneB');
  if (paneB) paneB.style.display = on ? 'block' : 'none';
  if (!on) {
    window._fieldSat.itemB = null;
    window._fieldSat.pickSlot = 'A';
  } else if (!window._fieldSat.itemB && (window._fieldSat.scenes || []).length > 1) {
    window._fieldSat.itemB = window._fieldSat.scenes[1];
    window._fieldSat.pickSlot = 'B';
  }
  window.renderFieldSatSceneList();
  window.renderFieldSatImages();
};

window.buildFieldSatImageUrl = function (itemId, bboxStr, mode) {
  const base = 'https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/' + bboxStr + '.png';
  const params = new URLSearchParams({
    collection: 'sentinel-2-l2a',
    item: itemId,
    width: '2048',
    height: '2048',
    resampling: 'bilinear'
  });
  if (mode === 'ndvi') {
    params.append('assets', 'B04');
    params.append('assets', 'B08');
    params.set('expression', '(B08-B04)/(B08+B04)');
    params.set('rescale', '-0.1,0.9');
    params.set('colormap_name', 'rdylgn');
    params.set('asset_as_band', 'true');
  } else {
    // 10mバンドを直接合成（visualよりシャープに出ることが多い）
    params.append('assets', 'B04');
    params.append('assets', 'B03');
    params.append('assets', 'B02');
    params.set('color_formula', 'Gamma RGB 3.2 Saturation 1.1 Sigmoidal RGB 10 0.35');
    params.set('nodata', '0');
  }
  return base + '?' + params.toString();
};

window.buildFieldSatTileQuery = function (itemId, mode) {
  const params = new URLSearchParams({
    collection: 'sentinel-2-l2a',
    item: itemId
  });
  if (mode === 'ndvi') {
    params.append('assets', 'B04');
    params.append('assets', 'B08');
    params.set('expression', '(B08-B04)/(B08+B04)');
    params.set('rescale', '-0.1,0.9');
    params.set('colormap_name', 'rdylgn');
    params.set('asset_as_band', 'true');
  } else {
    params.append('assets', 'B04');
    params.append('assets', 'B03');
    params.append('assets', 'B02');
    params.set('color_formula', 'Gamma RGB 3.2 Saturation 1.1 Sigmoidal RGB 10 0.35');
    params.set('nodata', '0');
  }
  return params.toString();
};

window.formatFieldSatDate = function (iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso).slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
};

window.renderFieldSatSceneList = function () {
  const box = document.getElementById('fieldSatSceneList');
  if (!box) return;
  const scenes = window._fieldSat.scenes || [];
  if (!scenes.length) {
    box.innerHTML = '<div style="padding:10px; color:#777; font-size:12px;">画像なし</div>';
    return;
  }
  const idA = window._fieldSat.itemA && window._fieldSat.itemA.id;
  const idB = window._fieldSat.itemB && window._fieldSat.itemB.id;
  box.innerHTML = scenes.map(s => {
    const cloud = (s.cloud != null) ? `雲${Number(s.cloud).toFixed(0)}%` : '';
    const isA = idA === s.id;
    const isB = idB === s.id;
    let bg = '#222', border = '#444', tag = '';
    if (isA) { bg = '#1B5E20'; border = '#81C784'; tag = 'A'; }
    if (isB) { bg = '#E65100'; border = '#FFB74D'; tag = window._fieldSat.compare ? 'B' : tag; }
    if (isA && isB) { bg = '#4A148C'; border = '#CE93D8'; tag = 'A/B'; }
    return `<button type="button" onclick="selectFieldSatScene('${s.id}')"
      style="display:block; width:100%; text-align:left; margin:0 0 4px 0; padding:8px; border-radius:4px; border:1px solid ${border}; background:${bg}; color:#eee; cursor:pointer; font-size:11px;">
      <div style="font-weight:bold;">${tag ? '[' + tag + '] ' : ''}${window.formatFieldSatDate(s.datetime)}</div>
      <div style="color:#90A4AE; margin-top:2px;">${cloud}</div>
    </button>`;
  }).join('');
};

window.selectFieldSatScene = function (itemId) {
  const scene = (window._fieldSat.scenes || []).find(s => s.id === itemId);
  if (!scene) return;
  if (window._fieldSat.compare) {
    if (window._fieldSat.pickSlot === 'B') {
      window._fieldSat.itemB = scene;
      window._fieldSat.pickSlot = 'A';
    } else {
      window._fieldSat.itemA = scene;
      window._fieldSat.pickSlot = 'B';
    }
  } else {
    window._fieldSat.itemA = scene;
    window._fieldSat.itemB = null;
  }
  window.renderFieldSatSceneList();
  window.renderFieldSatImages();
};

window.clearFieldSatGrowthLayer = function (slot) {
  const gmap = window._fieldSat.growthMaps[slot];
  if (gmap && gmap.overlayMapTypes) {
    try { gmap.overlayMapTypes.clear(); } catch (e) { }
  }
  const ov = window._fieldSat.growthOverlays[slot];
  if (ov) {
    try { ov.setMap(null); } catch (e) { }
    window._fieldSat.growthOverlays[slot] = null;
  }
  (window._fieldSat.growthPolys[slot] || []).forEach(p => {
    try { p.setMap(null); } catch (e) { }
  });
  window._fieldSat.growthPolys[slot] = [];
};

window.ensureFieldSatGrowthMap = function (slot) {
  const el = document.getElementById('fieldSatGrowthMap' + slot);
  if (!el || typeof google === 'undefined') return null;
  if (!window._fieldSat.growthMaps[slot]) {
    let center = { lat: 33.91, lng: 134.66 };
    try {
      if (map && map.getCenter) center = { lat: map.getCenter().lat(), lng: map.getCenter().lng() };
    } catch (e) { }
    window._fieldSat.growthMaps[slot] = new google.maps.Map(el, {
      center,
      zoom: 15,
      minZoom: 12,
      maxZoom: 17, // 10m解像度を超えて拡大しすぎない
      mapTypeId: 'roadmap',
      tilt: 0,
      gestureHandling: 'greedy',
      disableDefaultUI: true,
      zoomControl: false,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false,
      styles: [
        { elementType: 'geometry', stylers: [{ color: '#1d1d1d' }] },
        { elementType: 'labels.text.stroke', stylers: [{ color: '#1d1d1d' }] },
        { elementType: 'labels.text.fill', stylers: [{ color: '#8a8a8a' }] },
        { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2c2c2c' }] },
        { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0e1626' }] },
        { featureType: 'poi', stylers: [{ visibility: 'off' }] },
        { featureType: 'transit', stylers: [{ visibility: 'off' }] }
      ]
    });
  }
  setTimeout(() => {
    try { google.maps.event.trigger(window._fieldSat.growthMaps[slot], 'resize'); } catch (e) { }
  }, 60);
  return window._fieldSat.growthMaps[slot];
};

window.createFieldSatTileLayer = function (itemId, mode) {
  const qs = window.buildFieldSatTileQuery(itemId, mode);
  const tpl = 'https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/{z}/{x}/{y}@2x?' + qs;
  return new google.maps.ImageMapType({
    getTileUrl: function (coord, zoom) {
      if (zoom < 10 || zoom > 17) return null;
      const n = Math.pow(2, zoom);
      if (coord.y < 0 || coord.y >= n) return null;
      const x = ((coord.x % n) + n) % n;
      return tpl.replace('{z}', zoom).replace('{x}', x).replace('{y}', coord.y);
    },
    tileSize: new google.maps.Size(256, 256),
    maxZoom: 17,
    minZoom: 10,
    name: 'Sentinel-2',
    opacity: 1
  });
};

window.renderFieldSatImages = function () {
  const field = window.getSelectedFieldSatField();
  const mode = window._fieldSat.viewMode || 'visual';
  const setPane = (slot, item) => {
    const ph = document.getElementById('fieldSatImgPlaceholder' + slot);
    const label = document.getElementById('fieldSatImgLabel' + slot);
    const gmap = window.ensureFieldSatGrowthMap(slot);
    window.clearFieldSatGrowthLayer(slot);

    if (!field || !item) {
      if (ph) {
        ph.style.display = 'flex';
        ph.innerText = !field ? '圃場を選択してください' : (slot === 'B' ? '比較する日付を選択' : '画像を検索してください');
      }
      if (label) label.innerText = slot === 'A' ? '日付A' : '日付B';
      return;
    }
    if (!gmap) {
      if (ph) { ph.style.display = 'flex'; ph.innerText = '地図を初期化できませんでした'; }
      return;
    }

    const bbox = window.getFieldSatBbox(field);
    const bounds = new google.maps.LatLngBounds(
      { lat: bbox.south, lng: bbox.west },
      { lat: bbox.north, lng: bbox.east }
    );

    if (ph) { ph.style.display = 'flex'; ph.innerText = '高解像タイル読込中...'; }
    if (label) {
      const cloud = item.cloud != null ? ` 雲${Number(item.cloud).toFixed(0)}%` : '';
      label.innerText = `${window.formatFieldSatDate(item.datetime)}${cloud} (${mode === 'ndvi' ? 'NDVI' : '真色'})`;
    }

    const layer = window.createFieldSatTileLayer(item.id, mode);
    gmap.overlayMapTypes.push(layer);
    window._fieldSat.growthOverlays[slot] = layer;

    const poly = new google.maps.Polygon({
      paths: field.coords,
      map: gmap,
      fillColor: '#FFEB3B',
      fillOpacity: 0.1,
      strokeColor: '#FFEB3B',
      strokeOpacity: 1,
      strokeWeight: 2.5,
      clickable: false
    });
    window._fieldSat.growthPolys[slot] = [poly];

    google.maps.event.trigger(gmap, 'resize');
    gmap.fitBounds(bounds, 20);
    google.maps.event.addListenerOnce(gmap, 'idle', () => {
      if (gmap.getZoom() > 16) gmap.setZoom(16);
      if (ph) ph.style.display = 'none';
    });
    // タイル遅延時もプレースホルダを消す
    setTimeout(() => { if (ph) ph.style.display = 'none'; }, 1800);
  };

  setPane('A', window._fieldSat.itemA);
  if (window._fieldSat.compare) {
    setPane('B', window._fieldSat.itemB);
  } else {
    window.clearFieldSatGrowthLayer('B');
  }
};

window.searchFieldSatScenes = async function () {
  const status = document.getElementById('fieldSatGrowthStatus');
  const field = window.getSelectedFieldSatField();
  if (!field) {
    if (status) status.innerText = '先に圃場を選択してください';
    return;
  }
  if (status) status.innerText = 'Sentinel-2を検索中...';
  const bbox = window.getFieldSatBbox(field, 0.2);
  const end = new Date();
  const start = new Date();
  start.setMonth(start.getMonth() - 12);
  const body = {
    collections: ['sentinel-2-l2a'],
    bbox: [bbox.west, bbox.south, bbox.east, bbox.north],
    datetime: `${start.toISOString()}/${end.toISOString()}`,
    limit: 24,
    query: { 'eo:cloud_cover': { lt: 40 } },
    sortby: [{ field: 'datetime', direction: 'desc' }]
  };
  try {
    const res = await fetch('https://planetarycomputer.microsoft.com/api/stac/v1/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error('STAC ' + res.status);
    const data = await res.json();
    const scenes = (data.features || []).map(f => ({
      id: f.id,
      datetime: f.properties && f.properties.datetime,
      cloud: f.properties ? f.properties['eo:cloud_cover'] : null
    }));
    // 同日の重複を間引き（最初の1件）
    const seen = new Set();
    const deduped = [];
    scenes.forEach(s => {
      const day = String(s.datetime || '').slice(0, 10);
      if (seen.has(day)) return;
      seen.add(day);
      deduped.push(s);
    });
    window._fieldSat.scenes = deduped;
    window._fieldSat.itemA = deduped[0] || null;
    window._fieldSat.itemB = (window._fieldSat.compare && deduped[1]) ? deduped[1] : null;
    window._fieldSat.pickSlot = 'A';
    if (status) {
      status.innerText = deduped.length
        ? `${deduped.length}件（直近1年・雲量40%未満）`
        : '条件に合う画像がありません（雲が多い可能性）';
    }
    window.renderFieldSatSceneList();
    window.renderFieldSatImages();
  } catch (e) {
    console.error(e);
    if (status) status.innerText = '検索に失敗しました。通信環境を確認してください';
    window._fieldSat.scenes = [];
    window.renderFieldSatSceneList();
  }
};

// ====== 上バーのテーマカラー切替（黒廃止・3色） ======
const SCHEDULE_TOPBAR_THEME_KEY = 'passionMapScheduleTopbarTheme';
const SCHEDULE_TOPBAR_THEMES = [
  { id: 'blue', label: 'ディープブルー', themeColor: '#102e4a', preview: 'linear-gradient(135deg, #102e4a 0%, #194b78 100%)' },
  { id: 'light', label: 'クリーンライト', themeColor: '#f5f9fd', preview: '#f5f9fd' },
  { id: 'slate', label: 'スレートグレー', themeColor: '#1e293b', preview: 'linear-gradient(135deg, #1e293b 0%, #273549 100%)' }
];

function normalizeScheduleTopbarTheme_(theme) {
  return SCHEDULE_TOPBAR_THEMES.some(t => t.id === theme) ? theme : 'blue';
}

window.getScheduleTopbarTheme = function () {
  try {
    const saved = localStorage.getItem(SCHEDULE_TOPBAR_THEME_KEY);
    if (saved) return normalizeScheduleTopbarTheme_(saved);
  } catch (e) {}
  return normalizeScheduleTopbarTheme_(document.documentElement.getAttribute('data-sched-topbar'));
};

window.applyScheduleTopbarTheme = function (theme, opts) {
  const o = opts || {};
  const next = normalizeScheduleTopbarTheme_(theme);
  const metaObj = SCHEDULE_TOPBAR_THEMES.find(t => t.id === next) || SCHEDULE_TOPBAR_THEMES[0];
  document.documentElement.setAttribute('data-sched-topbar', next);
  const metaEl = document.getElementById('schedThemeColorMeta');
  if (metaEl) metaEl.setAttribute('content', metaObj.themeColor);
  if (o.persist !== false) {
    try { localStorage.setItem(SCHEDULE_TOPBAR_THEME_KEY, next); } catch (e) {}
  }
  const btn = document.getElementById('btnSchedTopbarTheme');
  if (btn) {
    const label = `上バーの色: ${metaObj.label}（タップで切替）`;
    btn.setAttribute('title', label);
    btn.setAttribute('aria-label', label);
  }
  document.querySelectorAll('.sched-theme-opt').forEach(el => {
    const active = el.getAttribute('data-sched-theme-opt') === next;
    el.classList.toggle('is-active', active);
    el.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  return next;
};

window.setScheduleTopbarTheme = function (theme) {
  const next = window.applyScheduleTopbarTheme(theme, { persist: true });
  const metaObj = SCHEDULE_TOPBAR_THEMES.find(t => t.id === next);
  const msg = `上バーを「${metaObj ? metaObj.label : next}」に切り替えました`;
  if (typeof window.showRecordSyncToast === 'function') {
    window.showRecordSyncToast(msg, 'info');
  } else if (typeof showMapSyncToast === 'function') {
    showMapSyncToast(msg, 'info');
  }
};

window.cycleScheduleTopbarTheme = function () {
  const cur = window.getScheduleTopbarTheme();
  const idx = SCHEDULE_TOPBAR_THEMES.findIndex(t => t.id === cur);
  const nextObj = SCHEDULE_TOPBAR_THEMES[(idx + 1) % SCHEDULE_TOPBAR_THEMES.length];
  window.setScheduleTopbarTheme(nextObj.id);
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    window.applyScheduleTopbarTheme(window.getScheduleTopbarTheme(), { persist: false });
  });
} else {
  window.applyScheduleTopbarTheme(window.getScheduleTopbarTheme(), { persist: false });
}

// ====== マイページ ======
window.openMyPage = function () {
  const modal = document.getElementById('modal');
  const modalBody = document.getElementById('modalBody');
  if (!modal || !modalBody) {
    alert('マイページの表示領域が見つかりません。ページを再読み込みしてください。');
    return;
  }

  const staffId = localStorage.getItem('passionMapUserId') || '';
  const userName = localStorage.getItem('passionMapUserName') || '';
  const userRole = localStorage.getItem('passionMapUserRole') || '管理者';
  const currentTopbarTheme = window.getScheduleTopbarTheme();
  const themeButtonsHtml = SCHEDULE_TOPBAR_THEMES.map(t => {
    const isActive = t.id === currentTopbarTheme;
    return `<button type="button" class="sched-theme-opt${isActive ? ' is-active' : ''}" data-sched-theme-opt="${t.id}" aria-pressed="${isActive ? 'true' : 'false'}" onclick="setScheduleTopbarTheme('${t.id}')">
      <span class="sched-theme-opt-preview" style="background:${t.preview};" aria-hidden="true"></span>
      <span>${t.label}</span>
    </button>`;
  }).join('');

  let html = `
        <h3 style="color:#7B1FA2; margin-top:0;">👤 マイページ</h3>
        <div style="background:#f5f5f5; padding:15px; border-radius:8px; margin-bottom:15px;">
            <div style="font-size:13px; color:#999;">スタッフID</div>
            <div style="font-size:16px; font-weight:bold; margin-bottom:10px;">${staffId}</div>
            <div style="font-size:13px; color:#999;">名前</div>
            <div style="font-size:16px; font-weight:bold; margin-bottom:10px;">${userName}</div>
            <div style="font-size:13px; color:#999;">役割</div>
            <div style="font-size:16px; font-weight:bold;">${userRole}</div>
        </div>

        <h4 style="color:#555; margin-bottom:8px;">🎨 上バーのテーマカラー</h4>
        <div class="sched-theme-picker" role="group" aria-label="上バーのテーマカラー">
          ${themeButtonsHtml}
        </div>
        
        <h4 style="color:#555; margin-bottom:10px;">🔑 パスワード変更</h4>
        <label style="display:block; font-size:14px; color:#555; margin-bottom:5px; font-weight:bold;">現在のパスワード</label>
        <input type="password" id="myCurrentPw" style="width:100%; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box; font-size:16px;" placeholder="現在のパスワード">
        <label style="display:block; font-size:14px; color:#555; margin-bottom:5px; font-weight:bold;">新しいパスワード</label>
        <input type="password" id="myNewPw" style="width:100%; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box; font-size:16px;" placeholder="新しいパスワード (4文字以上)">
        <label style="display:block; font-size:14px; color:#555; margin-bottom:5px; font-weight:bold;">新しいパスワード (確認)</label>
        <input type="password" id="myNewPwConfirm" style="width:100%; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box; font-size:16px;" placeholder="もう一度入力">
        <button id="changePwBtn" onclick="doChangePassword()" style="width:100%; background:#FF9800; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; margin-top:5px;">パスワードを変更する</button>
        <div id="changePwResult" style="margin-top:10px; font-size:14px; font-weight:bold;"></div>

        <h4 style="color:#555; margin-bottom:10px; margin-top:20px;">🆔 ID変更</h4>
        <label style="display:block; font-size:14px; color:#555; margin-bottom:5px; font-weight:bold;">新しいID</label>
        <input type="text" id="myNewId" style="width:100%; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box; font-size:16px;" placeholder="新しいID">
        <label style="display:block; font-size:14px; color:#555; margin-bottom:5px; font-weight:bold;">現在のパスワード</label>
        <input type="password" id="myPwForIdChange" style="width:100%; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box; font-size:16px;" placeholder="認証のため入力">
        <button id="changeIdBtn" onclick="doChangeId()" style="width:100%; background:#2196F3; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; margin-top:5px;">IDを変更する</button>
        <div id="changeIdResult" style="margin-top:10px; font-size:14px; font-weight:bold;"></div>

        <h4 style="color:#555; margin-bottom:10px; margin-top:20px;">🗓️ 出勤カレンダー</h4>
        <button type="button" onclick="document.getElementById('modal').style.display='none'; if(typeof openAttendanceCalendar==='function') openAttendanceCalendar();" style="width:100%; background:#2e7d32; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold;">出勤カレンダーを開く</button>

        ${(window.PassionMapInvite && typeof window.PassionMapInvite.isAdminEligible === 'function' && window.PassionMapInvite.isAdminEligible()) ? `
        <details id="schedInviteDetails" style="background:#f1f8e9; border:1px solid #a5d6a7; border-radius:8px; margin-top:16px; overflow:hidden;">
          <summary style="list-style:none; cursor:pointer; padding:12px 14px; font-size:14px; font-weight:bold; color:#2e7d32; display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <span>🎫 スタッフを招待する</span>
            <span style="font-size:11px; font-weight:normal; color:#666;">タップで開く ▾</span>
          </summary>
          <div style="padding:10px; border-top:1px solid #c8e6c9;">
            <div id="schedInviteMount"></div>
          </div>
        </details>` : ''}

        <button type="button" onclick="document.getElementById('modal').style.display='none'; if (window.PassionMapTutorial) window.PassionMapTutorial.start('schedule', { force: true });"
          style="width:100%; background:#E3F2FD; color:#1565C0; border:1px solid #90CAF9; padding:12px; border-radius:6px; font-weight:bold; margin-top:14px; cursor:pointer;">📖 チュートリアルをもう一度見る</button>

        <button onclick="document.getElementById('modal').style.display='none'" style="width:100%; background:#9e9e9e; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; margin-top:10px;">閉じる</button>
    `;
  modalBody.innerHTML = html;
  modal.style.display = 'flex';
  const schedInvDetails = document.getElementById('schedInviteDetails');
  if (schedInvDetails) {
    const hint = schedInvDetails.querySelector('summary span:last-child');
    schedInvDetails.addEventListener('toggle', () => {
      if (hint) hint.textContent = schedInvDetails.open ? '閉じる ▴' : 'タップで開く ▾';
      if (schedInvDetails.open) {
        const mount = document.getElementById('schedInviteMount');
        if (mount && !mount.getAttribute('data-pm-inv-org') && window.PassionMapInvite && typeof window.PassionMapInvite.mountMyPageInvitePanel === 'function') {
          window.PassionMapInvite.mountMyPageInvitePanel(mount, { theme: 'light' });
        }
      }
    });
  }
};


window.doChangeId = async function () {
  const newId = document.getElementById('myNewId').value;
  const currentPw = document.getElementById('myPwForIdChange').value;
  const resultDiv = document.getElementById('changeIdResult');
  const btn = document.getElementById('changeIdBtn');
  const staffId = localStorage.getItem('passionMapUserId') || (typeof currentStaffId !== 'undefined' ? currentStaffId : '');

  if (!newId || !currentPw) { resultDiv.innerText = '❌ すべての項目を入力してください'; resultDiv.style.color = 'red'; return; }

  btn.disabled = true; btn.innerText = '変更中...';
  try {
    const res = await callGAS('changeId', { userId: staffId, password: currentPw, newId: newId });
    if (res.success) {
      resultDiv.innerText = '✅ ' + res.message;
      resultDiv.style.color = 'green';
      localStorage.setItem('passionMapUserId', newId);
      if (typeof currentStaffId !== 'undefined') currentStaffId = newId; // Update global var if it exists
    } else {
      resultDiv.innerText = '❌ ' + res.message;
      resultDiv.style.color = 'red';
      btn.disabled = false; btn.innerText = 'IDを変更する';
    }
  } catch (e) {
    resultDiv.innerText = '❌ エラーが発生しました';
    resultDiv.style.color = 'red';
    btn.disabled = false; btn.innerText = 'IDを変更する';
  }
};

window.doChangePassword = async function () {
  const current = document.getElementById('myCurrentPw').value;
  const newPw = document.getElementById('myNewPw').value;
  const confirmPw = document.getElementById('myNewPwConfirm').value;
  const resultDiv = document.getElementById('changePwResult');
  const btn = document.getElementById('changePwBtn');
  const staffId = localStorage.getItem('passionMapUserId');

  if (!current || !newPw) { resultDiv.innerText = '❌ すべての項目を入力してください'; resultDiv.style.color = 'red'; return; }
  if (newPw !== confirmPw) { resultDiv.innerText = '❌ 新しいパスワードが一致しません'; resultDiv.style.color = 'red'; return; }
  if (newPw.length < 4) { resultDiv.innerText = '❌ 4文字以上で入力してください'; resultDiv.style.color = 'red'; return; }

  btn.disabled = true; btn.innerText = '変更中...';
  try {
    const result = await callGAS('changePassword', { userId: staffId, currentPassword: current, newPassword: newPw });
    if (result && result.success) {
      resultDiv.innerText = '✅ ' + (result.message || '変更しました');
      resultDiv.style.color = 'green';
      localStorage.setItem('passionMapUserPw', newPw);
    } else {
      resultDiv.innerText = '❌ ' + (result.message || '変更失敗');
      resultDiv.style.color = 'red';
    }
  } catch (e) {
    resultDiv.innerText = '❌ 通信エラー: ' + e.message;
    resultDiv.style.color = 'red';
  }
  btn.disabled = false; btn.innerText = 'パスワードを変更する';
};



window.passionWatchId = null;
window.passionLastTime = 0;

window.syncTrackingUI = function () {
  const clockInStr = localStorage.getItem('passionMapClockIn');
  const clockInTodayStr = localStorage.getItem('passionMapClockInToday');
  const btn = document.getElementById('btnTracking');

  let isCurrentlyClockedIn = false;
  let clockInState = null;

  if (clockInStr) {
    try {
      clockInState = JSON.parse(clockInStr);
      if (clockInState.active) {
        isCurrentlyClockedIn = true;
      }
    } catch (e) { }
  }

  if (isCurrentlyClockedIn) {
    if (typeof window.refreshTrackingModeUI === 'function') {
      window.refreshTrackingModeUI();
    } else if (btn) {
      if (btn.getAttribute('data-simple-clock') === '1') {
        btn.classList.add('is-clocked-in');
        btn.style.backgroundColor = '#4CAF50';
        btn.style.color = '#ffffff';
        btn.setAttribute('aria-pressed', 'true');
        btn.title = '出勤中（押すと退勤中に切替）';
        btn.innerHTML = '<span class="clock-btn-icon">' + (typeof window.pmIconHtml === 'function' ? window.pmIconHtml('clock', 'clock') : '🏃‍♂️') + '</span><span class="clock-btn-label">出勤中</span>';
      } else {
        btn.style.backgroundColor = '#4CAF50';
        btn.style.color = 'white';
        btn.innerHTML = '\uD83C\uDFC3\u200D\u2642\uFE0F<br><span style="font-size:10px; line-height:1;">\u51FA\u52E4\u4E2D</span>';
      }
    }
    if (typeof window.plotClockInMarker === 'function') {
      window.plotClockInMarker(clockInState, false);
    }
    if (typeof window.startMovementTracking_ === 'function') {
      window.startMovementTracking_();
    } else if (
      !(typeof window.hasNativeBgTrackingBridge_ === 'function' && window.hasNativeBgTrackingBridge_()) &&
      navigator.geolocation &&
      window.passionWatchId === null
    ) {
      window.passionWatchId = navigator.geolocation.watchPosition((p) => {
        updateScheduleUserLocationMarker_({ lat: p.coords.latitude, lng: p.coords.longitude });
        const now = Date.now();
        if (now - window.passionLastTime < 10000) return;
        window.passionLastTime = now;
        if (typeof currentUser !== 'undefined' && currentUser) {
          if (typeof callGAS === 'function') {
            callGAS('saveTrackingData', {
              userName: currentUser,
              lat: p.coords.latitude,
              lng: p.coords.longitude,
              type: '\u79FB\u52D5'
            }).catch(e => console.warn(e));
          }
        }
      }, (err) => { }, { enableHighAccuracy: true });
    }
  } else {
    if (typeof window.refreshTrackingModeUI === 'function') {
      window.refreshTrackingModeUI();
    } else if (btn) {
      if (btn.getAttribute('data-simple-clock') === '1') {
        btn.classList.remove('is-clocked-in', 'clock-out-nudge');
        btn.style.backgroundColor = '#ffffff';
        btn.style.color = '#546E7A';
        btn.setAttribute('aria-pressed', 'false');
        btn.title = '退勤中（押すと出勤中に切替）';
        btn.innerHTML = '<span class="clock-btn-icon">' + (typeof window.pmIconHtml === 'function' ? window.pmIconHtml('clock', 'clock') : '🏃‍♂️') + '</span><span class="clock-btn-label">退勤中</span>';
      } else {
        btn.style.backgroundColor = 'white';
        btn.style.color = '#4CAF50';
        btn.innerHTML = '\uD83C\uDFC3\u200D\u2642\uFE0F';
      }
    }
    if (window.passionWatchId !== null) {
      navigator.geolocation.clearWatch(window.passionWatchId);
      window.passionWatchId = null;
    }

    let showTodayPin = false;
    if (clockInTodayStr) {
      try {
        const todayState = JSON.parse(clockInTodayStr);
        const todayStr = new Date().toLocaleDateString();
        if (todayState.date === todayStr) {
          showTodayPin = true;
          if (typeof window.plotClockInMarker === 'function') {
            window.plotClockInMarker(todayState, false);
          }
        }
      } catch (e) { }
    }

    if (!showTodayPin && window.clockInMarker) {
      window.clockInMarker.setMap(null);
      window.clockInMarker = null;
    }
  }
};


// toggleTracking は tracking.js の共通モーダル処理を使用します


window.onScheduleHeaderAddClick_ = function () {
  if (window._scheduleViewMode === 'gantt') {
    if (typeof window.openGanttAddModal === 'function') window.openGanttAddModal();
    return;
  }
  if (typeof window.openAddWorkModal === 'function') window.openAddWorkModal('internal');
};

window._ganttCenterDate = null;
window._ganttMasters = null;
window._ganttAddDraft = { category: '', crop: '', workName: '' };
window._ganttDrag = null;
window._ganttShowCompleted = true;

function ganttToday_() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function ganttYmd_(d) {
  if (!d) return '';
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function ganttParseYmd_(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  d.setHours(0, 0, 0, 0);
  return isNaN(d.getTime()) ? null : d;
}

function ganttAddDays_(d, n) {
  const x = new Date(d.getTime());
  x.setDate(x.getDate() + n);
  return x;
}

function ganttMmDdToYmd_(mmdd, center) {
  const raw = String(mmdd || '').trim();
  if (!raw || raw === '-') return '';
  const iso = raw.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (iso) {
    return iso[1] + '-' + String(iso[2]).padStart(2, '0') + '-' + String(iso[3]).padStart(2, '0');
  }
  const m = raw.match(/(\d{1,2})[\/\-](\d{1,2})/);
  if (!m || !center) return '';
  const month = Number(m[1]);
  const day = Number(m[2]);
  let y = center.getFullYear();
  let d = new Date(y, month - 1, day);
  d.setHours(0, 0, 0, 0);
  const diff = Math.abs(d.getTime() - center.getTime());
  const alt = new Date(y + (d < center ? 1 : -1), month - 1, day);
  alt.setHours(0, 0, 0, 0);
  if (Math.abs(alt.getTime() - center.getTime()) < diff) d = alt;
  return ganttYmd_(d);
}

function ganttTaskRange_(t, center) {
  const startYmd = t.schedDateYmd
    || ganttMmDdToYmd_(t.schedDate, center)
    || t.workDateYmd
    || t.deadlineYmd
    || ganttMmDdToYmd_(t.deadline, center);
  const endYmd = t.deadlineYmd
    || ganttMmDdToYmd_(t.deadline, center)
    || startYmd;
  let start = ganttParseYmd_(startYmd);
  let end = ganttParseYmd_(endYmd);
  if (!start && !end) return null;
  if (!start) start = end;
  if (!end) end = start;
  if (end < start) end = start;
  return { start: start, end: end, startYmd: ganttYmd_(start), endYmd: ganttYmd_(end) };
}

function ganttFormatMmDd_(ymd) {
  const d = ganttParseYmd_(ymd);
  if (!d) return '-';
  return (d.getMonth() + 1) + '/' + d.getDate();
}

function ganttColor_(key) {
  const s = String(key || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const hues = [200, 122, 32, 262, 0, 168, 280, 45];
  return 'hsl(' + hues[h % hues.length] + ', 62%, 42%)';
}

function ganttEsc_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function ganttIsCpTask_(t) {
  if (!t) return false;
  const wn = String(t.workName || '').trim();
  return !!(t.isCultivation || t.cpKind || wn.indexOf('播種') === 0 || wn === '調達' || wn === '定植');
}

function ganttCropDescriptor_(t) {
  if (!t) return '';
  const parts = [];
  const crop = String(t.cropName || '').trim();
  const variety = String(t.variety || '').trim();
  const tag = String(t.tag || t.person || '').trim();
  if (crop) parts.push(crop);
  if (variety) parts.push(variety);
  if (tag) parts.push(tag);
  return parts.join(' / ');
}

function ganttGroupKey_(t) {
  const desc = ganttCropDescriptor_(t);
  if (desc) return desc;
  const crop = String(t.cropName || '').trim();
  if (crop) return crop;
  if (ganttIsCpTask_(t)) {
    const fn = String(t.fieldName || '').trim();
    if (fn && fn !== '(圃場未選択)') return fn;
  }
  return '（名称未設定）';
}

function ganttWorkSubLabel_(t) {
  if (!t) return '';
  const fn = String(t.fieldName || '').trim();
  const parts = [];
  if (fn && fn !== '(圃場未選択)') parts.push(fn);
  if (t.trays) parts.push(String(t.trays));
  if (t.periodLabel) parts.push(String(t.periodLabel));
  return parts.filter(Boolean).join(' · ');
}

function ganttBarLabel_(t) {
  const wn = String(t && t.workName || '').trim();
  const desc = ganttCropDescriptor_(t);
  if (desc) return desc + ' ' + wn;
  return wn;
}

function ganttBarTitle_(t) {
  const wn = String(t && t.workName || '').trim();
  const extra = [ganttCropDescriptor_(t), ganttWorkSubLabel_(t)].filter(Boolean).join(' · ');
  let title = extra ? (wn + ' — ' + extra) : wn;
  const vehs = Array.isArray(t && t.assignedVehicles) ? t.assignedVehicles : [];
  if (vehs.length) {
    title += ' [🛻 ' + vehs.map(function (v) { return v.name || v.plateNumber || v.id; }).filter(Boolean).join('・') + ']';
  }
  if (t && t.isCompleted) {
    title += ' [完了' + (t.compDate ? ' ' + t.compDate : '') + ']';
  } else if (t && t.workStatusLabel) {
    title += ' [' + t.workStatusLabel + ']';
  }
  return title;
}

function ganttStatusBadge_(t) {
  if (!t || t.isCompleted) return '<span class="gantt-status-badge is-done">完了</span>';
  const code = t.workStatus || (t.isMidWork ? 'running' : ((t.dayPlans && t.dayPlans.length) ? 'planned' : 'pending'));
  if (code === 'running') return '<span class="gantt-status-badge is-running">実行中</span>';
  if (code === 'planned') return '<span class="gantt-status-badge is-planned">予定中</span>';
  return '<span class="gantt-status-badge is-pending">未実行</span>';
}

window.toggleGanttShowCompleted_ = function (checked) {
  window._ganttShowCompleted = !!checked;
  renderScheduleGantt_();
};

function getGanttCenterDate_() {
  if (!(window._ganttCenterDate instanceof Date) || isNaN(window._ganttCenterDate.getTime())) {
    window._ganttCenterDate = ganttToday_();
  }
  return window._ganttCenterDate;
}

window.shiftGanttWindow_ = function (days) {
  const c = getGanttCenterDate_();
  window._ganttCenterDate = ganttAddDays_(c, Number(days) || 0);
  renderScheduleGantt_();
};

window.resetGanttWindowToToday_ = function () {
  window._ganttCenterDate = ganttToday_();
  renderScheduleGantt_();
};

window.renderScheduleGantt_ = function () {
  const root = document.getElementById('ganttChartRoot');
  if (!root) return;
  const center = getGanttCenterDate_();
  const days = [];
  for (let i = -5; i <= 5; i++) days.push(ganttAddDays_(center, i));
  const winStart = days[0];
  const winEnd = days[days.length - 1];
  const labelEl = document.getElementById('ganttWindowLabel');
  if (labelEl) {
    labelEl.textContent = (winStart.getMonth() + 1) + '/' + winStart.getDate()
      + ' 〜 ' + (winEnd.getMonth() + 1) + '/' + winEnd.getDate()
      + '（基準 ' + (center.getMonth() + 1) + '/' + center.getDate() + '）';
  }

  let list = currentDept === 'すべて' ? (globalSchedules || []).slice() : (globalSchedules || []).filter(function (t) {
    return t.dept === currentDept;
  });
  if (window._ganttShowCompleted) {
    const doneList = currentDept === 'すべて' ? (globalCompletedSchedules || []).slice() : (globalCompletedSchedules || []).filter(function (t) {
      return t.dept === currentDept;
    });
    list = list.concat(doneList);
  }
  const rows = [];
  list.forEach(function (t) {
    const range = ganttTaskRange_(t, center);
    if (!range) return;
    if (range.end < winStart || range.start > winEnd) return;
    rows.push({ t: t, range: range });
  });
  rows.sort(function (a, b) {
    const ga = ganttGroupKey_(a.t);
    const gb = ganttGroupKey_(b.t);
    const cg = ga.localeCompare(gb, 'ja');
    if (cg) return cg;
    return String(a.t.workName || '').localeCompare(String(b.t.workName || ''), 'ja');
  });

  const today = ganttToday_();
  root.innerHTML = buildGanttTableHtml_(days, today, rows, winStart);
};

function buildGanttTableHtml_(days, today, rows, winStart) {
  const weekday = ['日', '月', '火', '水', '木', '金', '土'];
  let html = '<table class="gantt-table"><thead><tr><th class="gantt-label-col">作物 / 作業</th>';
  days.forEach(function (d) {
    const isToday = d.getTime() === today.getTime();
    const isWe = d.getDay() === 0 || d.getDay() === 6;
    const ymd = ganttYmd_(d);
    const dayVehRes = window.VehicleDispatch ? window.VehicleDispatch.getReservationsForDate(ymd) : [];
    const vehBadge = dayVehRes.length
      ? '<span class="gantt-veh-badge" title="' + ganttEsc_('軽トラ利用希望: ' + dayVehRes.map(function (r) { return (r.vehicleName || r.vehicleId) + '(' + (r.userName || '') + ')'; }).join('、')) + '">🛻' + dayVehRes.length + '</span>'
      : '';
    html += '<th class="' + (isToday ? 'gantt-day-today' : (isWe ? 'gantt-day-weekend' : '')) + ' gantt-day-click" onclick="onGanttDayHeaderClick_(\'' + ymd + '\')" title="この日に追加">'
      + (d.getMonth() + 1) + '/' + d.getDate() + vehBadge + '<div style="font-size:10px;font-weight:normal;">' + weekday[d.getDay()] + '</div></th>';
  });
  html += '</tr></thead><tbody>';

  let lastGroup = null;
  (rows || []).forEach(function (row, idx) {
    const t = row.t;
    const group = ganttGroupKey_(t);
    if (group !== lastGroup) {
      html += '<tr class="gantt-crop-row"><td colspan="12">🌱 ' + ganttEsc_(group) + '</td></tr>';
      lastGroup = group;
    }
    const clipStart = row.range.start < winStart ? winStart : row.range.start;
    const clipEnd = row.range.end > days[days.length - 1] ? days[days.length - 1] : row.range.end;
    const startIdx = Math.round((clipStart.getTime() - winStart.getTime()) / 86400000);
    const endIdx = Math.round((clipEnd.getTime() - winStart.getTime()) / 86400000);
    const span = Math.max(1, endIdx - startIdx + 1);
    const leftPct = (startIdx / 11) * 100;
    const widthPct = (span / 11) * 100;
    const canDrag = !t.isCompleted && !t.isMidWork && Number(t.sheetRow) >= 2;
    let barColor = t.isCompleted ? '#9e9e9e' : (t.isOverdue ? '#c62828' : ganttColor_(group + t.workName));
    const key = (typeof buildScheduleRowKey_ === 'function') ? buildScheduleRowKey_(t) : ('g' + idx);
    const wn = String(t.workName || '').trim();
    const desc = ganttCropDescriptor_(t);
    const sub = ganttWorkSubLabel_(t);
    const leftMain = desc ? (wn + ' — ' + desc) : wn;
    let barText = ganttBarLabel_(t);
    if (t.isCompleted) barText = '✓ ' + barText;
    const barTitle = ganttBarTitle_(t);
    const barClass = t.isCompleted ? ' is-done' : (canDrag ? '' : ' is-mid');
    const leftStyle = t.isCompleted ? ' style="opacity:0.65;text-decoration:line-through;"' : '';
    const ganttVehs = Array.isArray(t.assignedVehicles) ? t.assignedVehicles : [];
    const ganttVehHtml = ganttVehs.length
      ? '<div class="gantt-veh-sub">🛻 ' + ganttEsc_(ganttVehs.map(function (v) { return v.name || v.plateNumber || v.id; }).filter(Boolean).join('、')) + '</div>'
      : '';
    html += '<tr data-gantt-row="' + idx + '">';
    html += '<td class="gantt-work-label"' + leftStyle + ' title="' + ganttEsc_(barTitle) + '">' + ganttStatusBadge_(t) + ' ' + ganttEsc_(leftMain)
      + (sub ? '<div style="font-size:10px;font-weight:normal;color:#888;">' + ganttEsc_(sub) + '</div>' : '')
      + ganttVehHtml
      + (t.isCompleted && t.compDate ? '<div style="font-size:10px;color:#757575;">完了 ' + ganttEsc_(t.compDate) + '</div>' : '')
      + '</td>';
    html += '<td colspan="11" class="gantt-cell" onclick="onGanttTrackClick_(event)">';
    html += '<div class="gantt-track">';
    days.forEach(function (d, di) {
      const isToday = d.getTime() === today.getTime();
      html += '<div style="position:absolute;left:' + (di / 11 * 100) + '%;top:0;bottom:0;width:calc(100%/11);border-right:1px solid #eee;pointer-events:none;'
        + (isToday ? 'background:rgba(255,236,179,.35);' : '') + '"></div>';
    });
    html += '<div class="gantt-bar' + barClass + '" style="left:' + leftPct + '%;width:' + widthPct + '%;background:' + barColor + ';"'
      + ' title="' + ganttEsc_(barTitle) + '"'
      + ' data-gantt-key="' + ganttEsc_(key) + '"'
      + ' data-sheet-row="' + (Number(t.sheetRow) || 0) + '"'
      + ' data-start="' + row.range.startYmd + '"'
      + ' data-end="' + row.range.endYmd + '"'
      + ' data-candrag="' + (canDrag ? '1' : '0') + '"'
      + (canDrag ? ' onpointerdown="startGanttBarDrag_(event, this)"' : '')
      + '>' + ganttEsc_(barText) + '</div>';
    html += '</div></td></tr>';
  });

  html += '<tr class="gantt-add-row"><td class="gantt-work-label" style="color:#1565c0;font-weight:bold;">＋ 追加</td>';
  html += '<td colspan="11" class="gantt-cell" onclick="onGanttTrackClick_(event)"><div class="gantt-track gantt-track-add">';
  days.forEach(function (d, di) {
    const isToday = d.getTime() === today.getTime();
    html += '<div style="position:absolute;left:' + (di / 11 * 100) + '%;top:0;bottom:0;width:calc(100%/11);border-right:1px solid #eee;pointer-events:none;'
      + (isToday ? 'background:rgba(255,236,179,.35);' : '') + '"></div>';
  });
  html += '<div class="gantt-add-hint">日付をクリックして追加</div></div></td></tr>';
  html += '</tbody></table>';
  return html;
}

window.onGanttTrackClick_ = function (ev) {
  if (window._ganttDrag && window._ganttDrag.moved) return;
  if (ev.target && ev.target.closest && ev.target.closest('.gantt-bar')) return;
  const track = ev.currentTarget;
  const rect = track.getBoundingClientRect();
  if (!rect.width) return;
  const ratio = (ev.clientX - rect.left) / rect.width;
  const idx = Math.max(0, Math.min(10, Math.floor(ratio * 11)));
  const center = getGanttCenterDate_();
  const ymd = ganttYmd_(ganttAddDays_(center, idx - 5));
  window._ganttClickDate = ymd;
  if (typeof window.openGanttAddModal === 'function') window.openGanttAddModal();
};

window.onGanttDayHeaderClick_ = function (ymd) {
  window._ganttClickDate = ymd;
  if (typeof window.openGanttAddModal === 'function') window.openGanttAddModal();
};

window.startGanttBarDrag_ = function (ev, bar) {
  if (!bar || bar.getAttribute('data-candrag') !== '1') return;
  ev.preventDefault();
  ev.stopPropagation();
  try { bar.setPointerCapture(ev.pointerId); } catch (e) { }
  const track = bar.parentElement;
  window._ganttDrag = {
    bar: bar,
    startX: ev.clientX,
    trackWidth: track ? track.getBoundingClientRect().width : 0,
    originStart: bar.getAttribute('data-start'),
    originEnd: bar.getAttribute('data-end'),
    dayShift: 0,
    moved: false
  };
  bar.classList.add('is-dragging');
  bar.onpointermove = onGanttBarDragMove_;
  bar.onpointerup = endGanttBarDrag_;
  bar.onpointercancel = endGanttBarDrag_;
};

function onGanttBarDragMove_(ev) {
  const st = window._ganttDrag;
  if (!st || !st.bar) return;
  const w = st.trackWidth || 1;
  const dx = ev.clientX - st.startX;
  if (Math.abs(dx) > 4) st.moved = true;
  const shift = Math.round((dx / w) * 11);
  st.dayShift = shift;
  st.bar.style.transform = 'translateX(' + (shift * (w / 11)) + 'px)';
}

function endGanttBarDrag_(ev) {
  const st = window._ganttDrag;
  const bar = st && st.bar;
  if (bar) {
    bar.onpointermove = null;
    bar.onpointerup = null;
    bar.onpointercancel = null;
    bar.classList.remove('is-dragging');
    bar.style.transform = '';
    try { bar.releasePointerCapture(ev.pointerId); } catch (e) { }
  }
  window._ganttDrag = null;
  if (!st || !st.moved || !st.dayShift) return;
  applyGanttBarShift_(st, st.dayShift);
}

async function applyGanttBarShift_(st, dayShift) {
  const start = ganttParseYmd_(st.originStart);
  const end = ganttParseYmd_(st.originEnd) || start;
  if (!start) return;
  const newStart = ganttAddDays_(start, dayShift);
  const dur = Math.round((end.getTime() - start.getTime()) / 86400000);
  const newEnd = ganttAddDays_(newStart, dur);
  const sheetRow = Number(st.bar && st.bar.getAttribute('data-sheet-row'));
  const key = st.bar && st.bar.getAttribute('data-gantt-key');
  const newStartYmd = ganttYmd_(newStart);
  const newEndYmd = ganttYmd_(newEnd);
  (globalSchedules || []).forEach(function (t) {
    const k = (typeof buildScheduleRowKey_ === 'function') ? buildScheduleRowKey_(t) : '';
    if (key && k === key) {
      t.schedDateYmd = newStartYmd;
      t.deadlineYmd = newEndYmd;
      t.schedDate = ganttFormatMmDd_(newStartYmd);
      t.deadline = ganttFormatMmDd_(newEndYmd);
    }
  });
  if (typeof persistScheduleDataCache_ === 'function') persistScheduleDataCache_();
  renderScheduleGantt_();
  if (!sheetRow) return;
  try {
    const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
    await callGAS('updateWorkScheduleDates', {
      sheetRow: sheetRow,
      schedDate: newStartYmd,
      deadline: newEndYmd,
      userName: userName
    });
    if (typeof showSchedSyncStatus_ === 'function') showSchedSyncStatus_('☁ 予定日を更新しました');
    if (typeof hideSchedSyncStatusSoon_ === 'function') hideSchedSyncStatusSoon_(1800);
  } catch (e) {
    alert('日付の保存に失敗しました: ' + (e.message || e));
  }
}

window._ganttAddType = 'master'; // master | free

window.setGanttAddType_ = function (type) {
  window._ganttAddType = (type === 'free') ? 'free' : 'master';
  const masterEl = document.getElementById('ganttAddMasterFields');
  const freeEl = document.getElementById('ganttAddFreeFields');
  const masterBtn = document.getElementById('ganttAddTypeMaster');
  const freeBtn = document.getElementById('ganttAddTypeFree');
  const titleEl = document.getElementById('ganttAddModalTitle');
  const isFree = window._ganttAddType === 'free';
  if (masterEl) masterEl.style.display = isFree ? 'none' : 'block';
  if (freeEl) freeEl.style.display = isFree ? 'block' : 'none';
  if (masterBtn) masterBtn.classList.toggle('active', !isFree);
  if (freeBtn) freeBtn.classList.toggle('active', isFree);
  if (titleEl) titleEl.textContent = isFree ? '＋ フリー入力で追加' : '＋ ガントに作業を追加';
  const resDiv = document.getElementById('ganttAddResult');
  if (resDiv) resDiv.textContent = '';
  if (isFree) {
    const freeWork = document.getElementById('ganttAddFreeWork');
    try { if (freeWork) freeWork.focus(); } catch (e) { }
  }
};

function populateGanttFreeCategorySelect_() {
  const sel = document.getElementById('ganttAddFreeCategory');
  if (!sel) return;
  const cats = getGanttCategories_();
  let html = '<option value="">未指定</option>';
  cats.forEach(function (c) {
    html += '<option value="' + String(c).replace(/"/g, '&quot;') + '">' + ganttEsc_(c) + '</option>';
  });
  sel.innerHTML = html;
}

window.openGanttAddModal = async function () {
  const modal = document.getElementById('ganttAddModal');
  if (!modal) return;
  window._ganttAddDraft = { category: '', crop: '', workName: '' };
  window._ganttAddInputKind = null;
  const startEl = document.getElementById('ganttAddStart');
  const endEl = document.getElementById('ganttAddEnd');
  const ymd = window._ganttClickDate || ganttYmd_(ganttToday_());
  if (startEl) startEl.value = ymd;
  if (endEl) endEl.value = '';
  const freeWork = document.getElementById('ganttAddFreeWork');
  const freeCrop = document.getElementById('ganttAddFreeCrop');
  if (freeWork) freeWork.value = '';
  if (freeCrop) freeCrop.value = '';
  const fieldSel = document.getElementById('ganttAddField');
  if (fieldSel && typeof populateAddWorkFieldSelect_ === 'function') {
    populateAddWorkFieldSelect_();
    const src = document.getElementById('addWorkField');
    if (src) fieldSel.innerHTML = src.innerHTML;
  } else if (fieldSel) {
    fieldSel.innerHTML = '<option value="">圃場を選択 (任意)</option>';
    Object.keys(loadedPolygons || {}).forEach(function (id) {
      const p = loadedPolygons[id];
      if (!p || p.isMarker || !p.name) return;
      fieldSel.innerHTML += '<option value="' + String(p.name).replace(/"/g, '&quot;') + '" data-poly-id="' + String(id).replace(/"/g, '&quot;') + '">' + ganttEsc_(p.name) + '</option>';
    });
  }
  const resDiv = document.getElementById('ganttAddResult');
  if (resDiv) resDiv.textContent = '';
  if (typeof window.refreshGanttAddVehiclePicker_ === 'function') {
    window.refreshGanttAddVehiclePicker_([]);
  }
  modal.style.display = 'flex';
  if (!window._ganttMasters) {
    try {
      window._ganttMasters = await callGAS('getScheduleGanttMasters');
    } catch (e) {
      window._ganttMasters = { categories: [], crops: [], works: [] };
    }
  }
  populateGanttFreeCategorySelect_();
  renderGanttAddChips_();
  setGanttAddType_(window._ganttAddType || 'master');
};

window.closeGanttAddModal = function () {
  const modal = document.getElementById('ganttAddModal');
  if (modal) modal.style.display = 'none';
};

function ganttFallbackCategories_() {
  return ['栽培', '生産', '出荷/配送', '育苗', '研修/調整', '管理/事務', '研究/開発', '保全/整備'];
}

function ensureGanttAddCustoms_() {
  if (!window._ganttAddCustoms) {
    window._ganttAddCustoms = { categories: [], crops: [], works: [] };
  }
  return window._ganttAddCustoms;
}

function pushUniqueName_(list, name) {
  const s = String(name || '').trim();
  if (!s) return '';
  if (list.indexOf(s) < 0) list.push(s);
  return s;
}

function getGanttCategories_() {
  const fromMaster = (window._ganttMasters && window._ganttMasters.categories) || [];
  const list = fromMaster.filter(Boolean);
  const base = list.length ? list.slice() : ganttFallbackCategories_().slice();
  const customs = ensureGanttAddCustoms_().categories || [];
  customs.forEach(function (c) { pushUniqueName_(base, c); });
  return base;
}

function getGanttCrops_() {
  const seen = {};
  const names = [];
  const push = function (n) {
    const s = String(n || '').trim();
    if (!s || seen[s]) return;
    seen[s] = true;
    names.push(s);
  };
  ((window._ganttMasters && window._ganttMasters.crops) || []).forEach(push);
  (globalSchedules || []).forEach(function (t) { push(t.cropName); });
  Object.keys(loadedPolygons || {}).forEach(function (id) {
    const p = loadedPolygons[id];
    if (p && p.crop) push(p.crop);
  });
  (ensureGanttAddCustoms_().crops || []).forEach(push);
  names.sort(function (a, b) { return a.localeCompare(b, 'ja'); });
  if (names.indexOf('共通') < 0) names.unshift('共通');
  return names;
}

function getGanttWorks_() {
  const draft = window._ganttAddDraft || {};
  const cat = String(draft.category || '').trim();
  const crop = String(draft.crop || '').trim();
  const masterWorks = (window._ganttMasters && window._ganttMasters.works) || [];
  const seen = {};
  const names = [];
  const push = function (n) {
    const s = String(n || '').trim();
    if (!s || s.indexOf('休憩') >= 0 || seen[s]) return;
    seen[s] = true;
    names.push(s);
  };
  masterWorks.forEach(function (w) {
    if (!w || !w.name) return;
    if (cat && String(w.category || '').trim() && String(w.category || '').trim() !== cat) return;
    if (crop && crop !== '共通' && Array.isArray(w.crops) && w.crops.length) {
      if (w.crops.indexOf(crop) < 0 && String(w.cropName || '').indexOf(crop) < 0) return;
    }
    push(w.name);
  });
  if (!names.length) {
    (globalSchedules || []).forEach(function (t) { push(t.workName); });
  }
  (ensureGanttAddCustoms_().works || []).forEach(push);
  names.sort(function (a, b) { return a.localeCompare(b, 'ja'); });
  return names;
}

function ganttChipAddPlaceholder_(kind) {
  if (kind === 'crop') return '新しい作物名';
  if (kind === 'work') return '新しい作業名';
  return '新しいカテゴリ名';
}

function ganttChipAddInputHtml_(kind) {
  const ph = ganttChipAddPlaceholder_(kind);
  return '<span class="gantt-chip-input-wrap" data-gantt-add-input="' + kind + '">'
    + '<input type="text" id="ganttChipAddInput" placeholder="' + ph + '" maxlength="40" autocomplete="off">'
    + '<button type="button" class="gantt-chip-add-ok">追加</button>'
    + '<button type="button" class="gantt-chip-add-cancel">取消</button>'
    + '</span>';
}

function bindGanttChipAddUi_(el, kind) {
  if (!el) return;
  const addBtn = el.querySelector('[data-gantt-add="' + kind + '"]');
  if (addBtn) {
    addBtn.addEventListener('click', function (ev) {
      ev.preventDefault();
      beginGanttChipAdd_(kind);
    });
  }
  const wrap = el.querySelector('[data-gantt-add-input="' + kind + '"]');
  if (!wrap) return;
  const input = wrap.querySelector('input');
  const okBtn = wrap.querySelector('.gantt-chip-add-ok');
  const cancelBtn = wrap.querySelector('.gantt-chip-add-cancel');
  if (okBtn) okBtn.addEventListener('click', function () { confirmGanttChipAdd_(kind); });
  if (cancelBtn) cancelBtn.addEventListener('click', function () { cancelGanttChipAdd_(); });
  if (input) {
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        confirmGanttChipAdd_(kind);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        cancelGanttChipAdd_();
      }
    });
    setTimeout(function () { try { input.focus(); } catch (e) { } }, 0);
  }
}

window.beginGanttChipAdd_ = function (kind) {
  window._ganttAddInputKind = (kind === 'crop' || kind === 'work') ? kind : 'cat';
  renderGanttAddChips_();
};

window.cancelGanttChipAdd_ = function () {
  window._ganttAddInputKind = null;
  renderGanttAddChips_();
};

window.confirmGanttChipAdd_ = function (kind) {
  const k = (kind === 'crop' || kind === 'work') ? kind : 'cat';
  const input = document.getElementById('ganttChipAddInput');
  const name = String(input && input.value || '').trim();
  if (!name) {
    const resDiv = document.getElementById('ganttAddResult');
    if (resDiv) {
      resDiv.textContent = ganttChipAddPlaceholder_(k) + 'を入力してください';
      resDiv.style.color = '#c62828';
    }
    if (input) try { input.focus(); } catch (e) { }
    return;
  }
  const customs = ensureGanttAddCustoms_();
  if (k === 'crop') {
    pushUniqueName_(customs.crops, name);
    window._ganttAddInputKind = null;
    pickGanttAddCrop_(name);
    return;
  }
  if (k === 'work') {
    pushUniqueName_(customs.works, name);
    window._ganttAddInputKind = null;
    pickGanttAddWork_(name);
    return;
  }
  pushUniqueName_(customs.categories, name);
  window._ganttAddInputKind = null;
  pickGanttAddCategory_(name);
};

function renderGanttAddChips_() {
  const draft = window._ganttAddDraft || { category: '', crop: '', workName: '' };
  const catsEl = document.getElementById('ganttAddCats');
  const cropsEl = document.getElementById('ganttAddCrops');
  const worksEl = document.getElementById('ganttAddWorks');
  const inputKind = window._ganttAddInputKind || null;

  if (catsEl) {
    let html = getGanttCategories_().map(function (c) {
      const on = draft.category === c;
      return '<button type="button" class="gantt-chip' + (on ? ' on-cat' : '') + '" data-gantt-pick="cat">' + ganttEsc_(c) + '</button>';
    }).join('');
    if (inputKind === 'cat') html += ganttChipAddInputHtml_('cat');
    else html += '<button type="button" class="gantt-chip gantt-chip-add" data-gantt-add="cat" title="カテゴリを追加">＋</button>';
    catsEl.innerHTML = html;
    Array.prototype.forEach.call(catsEl.querySelectorAll('[data-gantt-pick="cat"]'), function (btn) {
      btn.addEventListener('click', function () { pickGanttAddCategory_(btn.textContent); });
    });
    bindGanttChipAddUi_(catsEl, 'cat');
  }
  if (cropsEl) {
    let html = getGanttCrops_().map(function (c) {
      const on = draft.crop === c;
      return '<button type="button" class="gantt-chip' + (on ? ' on-crop' : '') + '" data-gantt-pick="crop">' + ganttEsc_(c) + '</button>';
    }).join('');
    if (inputKind === 'crop') html += ganttChipAddInputHtml_('crop');
    else html += '<button type="button" class="gantt-chip gantt-chip-add" data-gantt-add="crop" title="作物名を追加">＋</button>';
    cropsEl.innerHTML = html;
    Array.prototype.forEach.call(cropsEl.querySelectorAll('[data-gantt-pick="crop"]'), function (btn) {
      btn.addEventListener('click', function () { pickGanttAddCrop_(btn.textContent); });
    });
    bindGanttChipAddUi_(cropsEl, 'crop');
  }
  if (worksEl) {
    const works = getGanttWorks_();
    let html = works.length
      ? works.map(function (c) {
        const on = draft.workName === c;
        return '<button type="button" class="gantt-chip' + (on ? ' on-work' : '') + '" data-gantt-pick="work">' + ganttEsc_(c) + '</button>';
      }).join('')
      : '<div style="font-size:12px;color:#888;width:100%;">該当する作業がありません。＋で追加できます。</div>';
    if (inputKind === 'work') html += ganttChipAddInputHtml_('work');
    else html += '<button type="button" class="gantt-chip gantt-chip-add" data-gantt-add="work" title="作業を追加">＋</button>';
    worksEl.innerHTML = html;
    Array.prototype.forEach.call(worksEl.querySelectorAll('[data-gantt-pick="work"]'), function (btn) {
      btn.addEventListener('click', function () { pickGanttAddWork_(btn.textContent); });
    });
    bindGanttChipAddUi_(worksEl, 'work');
  }
}

window.pickGanttAddCategory_ = function (name) {
  window._ganttAddDraft.category = String(name || '');
  window._ganttAddDraft.workName = '';
  window._ganttAddInputKind = null;
  renderGanttAddChips_();
};

window.pickGanttAddCrop_ = function (name) {
  window._ganttAddDraft.crop = String(name || '');
  window._ganttAddDraft.workName = '';
  window._ganttAddInputKind = null;
  renderGanttAddChips_();
};

window.pickGanttAddWork_ = function (name) {
  window._ganttAddDraft.workName = String(name || '');
  window._ganttAddInputKind = null;
  renderGanttAddChips_();
};

window.submitGanttAddWork_ = async function () {
  const isFree = window._ganttAddType === 'free';
  const draft = window._ganttAddDraft || {};
  const resDiv = document.getElementById('ganttAddResult');
  const btn = document.getElementById('ganttAddSubmitBtn');

  let workName = '';
  let cropName = '';
  let category = '';

  if (isFree) {
    workName = String(document.getElementById('ganttAddFreeWork')?.value || '').trim();
    cropName = String(document.getElementById('ganttAddFreeCrop')?.value || '').trim();
    category = String(document.getElementById('ganttAddFreeCategory')?.value || '').trim();
  } else {
    if (!draft.category) {
      if (resDiv) { resDiv.textContent = 'カテゴリを選んでください'; resDiv.style.color = '#c62828'; }
      return;
    }
    if (!draft.crop) {
      if (resDiv) { resDiv.textContent = '作物名を選んでください'; resDiv.style.color = '#c62828'; }
      return;
    }
    if (!draft.workName) {
      if (resDiv) { resDiv.textContent = '作業を選んでください'; resDiv.style.color = '#c62828'; }
      return;
    }
    workName = draft.workName;
    cropName = draft.crop === '共通' ? '' : draft.crop;
    category = draft.category;
  }

  const start = document.getElementById('ganttAddStart')?.value || ganttYmd_(ganttToday_());
  const end = document.getElementById('ganttAddEnd')?.value || '';
  const fieldSel = document.getElementById('ganttAddField');
  const fieldName = (fieldSel?.value || '').trim();
  const selectedOpt = fieldSel ? fieldSel.options[fieldSel.selectedIndex] : null;
  const polyId = selectedOpt ? (selectedOpt.dataset.polyId || '') : '';
  const userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
  const assignedVehicles = (typeof window.readScheduleModalSelectedVehicles_ === 'function')
    ? window.readScheduleModalSelectedVehicles_('ganttAddVehiclePicker')
    : [];

  if (isFree) {
    // フリー入力は必須なし。どれか1項目（作業名/作物/カテゴリ/圃場/期限）があればOK
    if (!workName && !cropName && !category && !fieldName && !end) {
      if (resDiv) { resDiv.textContent = 'どれか1つ以上の項目を入力してください'; resDiv.style.color = '#c62828'; }
      return;
    }
    // サーバ側は作業名必須のため、空なら他項目から表示名を組み立てる
    if (!workName) {
      workName = [cropName, category, fieldName].filter(Boolean).join(' / ') || '予定';
    }
  }

  if (btn) { btn.disabled = true; btn.textContent = '登録中...'; }
  try {
    await callGAS('addWorkSchedule', {
      workName: workName,
      fieldName: fieldName,
      cropName: cropName,
      category: category,
      person: userName,
      schedDate: start,
      deadline: end,
      polyId: polyId,
      userName: userName,
      assignedVehicles: assignedVehicles
    });
    closeGanttAddModal();
    const data = await callGAS('getScheduleData');
    if (data) {
      localStorage.setItem('passionMapScheduleData', JSON.stringify(data));
      globalSchedules = data.activeSchedules || [];
      if (Array.isArray(data.vehicles)) window._scheduleVehicles = data.vehicles;
      if (window.VehicleDispatch && Array.isArray(data.vehicleReservations)) {
        window.VehicleDispatch.setReservationsCache(data.vehicleReservations);
      }
      if (typeof updateMapVisuals === 'function') updateMapVisuals();
    }
    renderScheduleGantt_();
    if (typeof window.renderScheduleVehicleReserveBanner_ === 'function') {
      window.renderScheduleVehicleReserveBanner_();
    }
  } catch (e) {
    if (resDiv) { resDiv.textContent = '登録失敗: ' + (e.message || e); resDiv.style.color = '#c62828'; }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '登録する'; }
  }
};

window.addEventListener('storage', (e) => {
  if (e.key === 'passionMapClockIn' || e.key === 'passionMapClockInToday') {
    window.syncTrackingUI();
  }
});

document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    if (typeof window.syncTrackingUI === 'function') {
      window.syncTrackingUI();
    }
  }, 500);
});

// ===== DUMP ツリー／ガント（schedule 内蔵） =====
window._dumpPanelsReady = false;
window._dumpPanelsLoading = null;

window.closeDumpFabMenu_ = function () {
  const menu = document.getElementById('dumpFabMenu');
  const btn = document.getElementById('dumpFabBtn');
  if (menu) menu.hidden = true;
  if (btn) {
    btn.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');
    btn.textContent = '＋';
  }
};

window.toggleDumpFabMenu_ = function () {
  const menu = document.getElementById('dumpFabMenu');
  const btn = document.getElementById('dumpFabBtn');
  if (!menu || !btn) return;
  const open = !!menu.hidden;
  menu.hidden = !open;
  btn.classList.toggle('is-open', open);
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
};

window.ensureDumpPanels_ = function () {
  if (document.getElementById('tree-mode') && document.getElementById('gantt-mode')) {
    window._dumpPanelsReady = true;
    return Promise.resolve();
  }
  if (window._dumpPanelsReady) return Promise.resolve();
  if (window._dumpPanelsLoading) return window._dumpPanelsLoading;
  const mount = document.getElementById('dumpAppMount');
  if (!mount) return Promise.reject(new Error('dumpAppMount missing'));
  window._dumpPanelsLoading = fetch('dump-embed/dump-panels.html?v=1788600000120')
    .then((res) => {
      if (!res.ok) throw new Error('dump-panels HTTP ' + res.status);
      return res.text();
    })
    .then((html) => {
      mount.innerHTML = html;
      window._dumpPanelsReady = true;
      window._dumpPanelsLoading = null;
    })
    .catch((err) => {
      window._dumpPanelsLoading = null;
      throw err;
    });
  return window._dumpPanelsLoading;
};

window.ensureDumpScript_ = function () {
  if (typeof window.initTreeMode === 'function' && typeof window.initGanttMode === 'function') {
    return Promise.resolve();
  }
  if (window._dumpScriptLoading) return window._dumpScriptLoading;
  window._dumpScriptLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'dump-embed/dump-tree-gantt.js?v=1788600000120';
    s.onload = () => {
      if (typeof window.initTreeMode === 'function' && typeof window.initGanttMode === 'function') resolve();
      else reject(new Error('dump script loaded without init'));
    };
    s.onerror = () => reject(new Error('dump-tree-gantt.js'));
    document.body.appendChild(s);
  }).catch((err) => {
    window._dumpScriptLoading = null;
    throw err;
  });
  return window._dumpScriptLoading;
};

window.showDumpPanel_ = function (view) {
  const v = (view === 'gantt' || view === 'gantt-mode') ? 'gantt' : 'tree';
  const tree = document.getElementById('tree-mode');
  const gantt = document.getElementById('gantt-mode');
  if (tree) {
    tree.classList.toggle('is-active', v === 'tree');
    tree.classList.toggle('active', v === 'tree');
  }
  if (gantt) {
    gantt.classList.toggle('is-active', v === 'gantt');
    gantt.classList.toggle('active', v === 'gantt');
  }
  if (v === 'tree' && typeof window.initTreeMode === 'function') {
    window.initTreeMode();
  } else if (v === 'gantt' && typeof window.initGanttMode === 'function') {
    window.initGanttMode();
  }
};

window.openDumpAppView_ = function (view) {
  const v = (view === 'gantt' || view === 'gantt-mode') ? 'gantt' : 'tree';
  const overlay = document.getElementById('dumpAppOverlay');
  const titleIcon = document.getElementById('dumpAppTitleIcon');
  const titleText = document.getElementById('dumpAppTitleText');
  window._dumpAppCurrentView = v;
  if (titleIcon) titleIcon.textContent = v === 'gantt' ? '▤' : '🌳';
  if (titleText) titleText.textContent = v === 'gantt' ? 'ガント' : 'ツリー';
  window.closeDumpFabMenu_();
  Promise.resolve()
    .then(() => window.ensureDumpPanels_())
    .then(() => window.ensureDumpScript_())
    .then(() => {
      if (overlay) {
        overlay.style.display = 'flex';
        overlay.classList.add('is-open');
        overlay.setAttribute('aria-hidden', 'false');
      }
      try {
        window.showDumpPanel_(v);
      } catch (e) {
        console.error('DUMPパネル初期化失敗', e);
      }
      if (v === 'tree' && typeof window.renderTree === 'function') {
        requestAnimationFrame(() => {
          try { window.renderTree(); } catch (e) { }
        });
      }
    })
    .catch((err) => {
      console.error('DUMPパネル読み込み失敗', err);
      alert('ツリー／ガントの読み込みに失敗しました');
    });
};

window.closeDumpAppOverlay_ = function () {
  const overlay = document.getElementById('dumpAppOverlay');
  if (overlay) {
    overlay.classList.remove('is-open');
    overlay.style.display = 'none';
    overlay.setAttribute('aria-hidden', 'true');
  }
  try {
    if (typeof window.closeTreeMemoDrawer === 'function') window.closeTreeMemoDrawer();
    if (typeof window.closeTreeEditModal === 'function') window.closeTreeEditModal();
  } catch (e) { }
};

document.addEventListener('click', (ev) => {
  const root = document.getElementById('dumpFabRoot');
  if (!root || root.contains(ev.target)) return;
  window.closeDumpFabMenu_();
});

document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  try {
    if (typeof window.isTreeMemoDrawerOpen === 'function' && window.isTreeMemoDrawerOpen()) return;
  } catch (e) { }
  const editModal = document.getElementById('tree-edit-modal');
  if (editModal && !editModal.classList.contains('hidden')) return;
  const overlay = document.getElementById('dumpAppOverlay');
  if (overlay && overlay.classList.contains('is-open')) {
    window.closeDumpAppOverlay_();
    return;
  }
  window.closeDumpFabMenu_();
});

// ====================================================
// 🔭 視野切替（拠点別 Viewpoint サイクル移動）
// ====================================================
window._currentViewpointIndex = -1;
let _viewpointToastTimer = null;

window.showViewpointToast = function (name, curIdx, totalCount, locName) {
  let toast = document.getElementById('viewpointToast');
  let textEl = document.getElementById('viewpointToastText');

  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'viewpointToast';
    toast.style.cssText = 'display:none; position:fixed; bottom:calc(var(--sched-legend-bottom, 72px) + 6px); right:70px; background:rgba(33,33,33,0.92); color:#fff; padding:8px 14px; border-radius:20px; font-size:13px; font-weight:bold; z-index:2100; box-shadow:0 4px 16px rgba(0,0,0,0.3); pointer-events:none; transition:opacity 0.25s ease, transform 0.25s ease; transform:translateY(8px); opacity:0; align-items:center; gap:8px; border:1px solid rgba(255,255,255,0.15);';
    toast.innerHTML = '<span style="font-size:15px;">🔭</span><span id="viewpointToastText">視野切替</span>';
    document.body.appendChild(toast);
    textEl = document.getElementById('viewpointToastText');
  }

  if (textEl) {
    const locBadge = locName ? `[${locName}] ` : '';
    textEl.textContent = `${locBadge}${name} (${curIdx}/${totalCount})`;
  }

  toast.style.display = 'flex';
  void toast.offsetWidth;
  toast.style.opacity = '1';
  toast.style.transform = 'translateY(0)';

  if (_viewpointToastTimer) clearTimeout(_viewpointToastTimer);
  _viewpointToastTimer = setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    setTimeout(() => {
      if (toast.style.opacity === '0') toast.style.display = 'none';
    }, 250);
  }, 2500);
};

function schedEscVpHtml_(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function schedCollectViewpointLocations_() {
  const set = new Set();
  const push = (v) => {
    const s = String(v || '').trim();
    if (s) set.add(s);
  };
  push(localStorage.getItem('passionMapUserLocation'));
  (window.pdlViewpoints || []).forEach((v) => push(v && v.location));
  try {
    const cacheKeys = ['passionMapInitData', 'pMapAdminInitData'];
    cacheKeys.forEach((key) => {
      const c = JSON.parse(localStorage.getItem(key) || '{}');
      const locs = c && c.pdl && c.pdl.locations;
      if (Array.isArray(locs)) locs.forEach(push);
      const details = c && c.pdl && c.pdl.locationDetails;
      if (Array.isArray(details)) details.forEach((d) => push(d && (d.name || d.location)));
    });
  } catch (e) { }
  if (typeof loadedPolygons === 'object' && loadedPolygons) {
    Object.keys(loadedPolygons).forEach((id) => {
      const p = loadedPolygons[id];
      if (p) push(p.location);
    });
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'ja'));
}

function schedResolveDisplayLang_() {
  if (window.ViewpointNameHelper && typeof window.ViewpointNameHelper.resolveDisplayLang === 'function') {
    return window.ViewpointNameHelper.resolveDisplayLang();
  }
  let raw = '';
  try {
    if (window.PassionMapI18n && typeof window.PassionMapI18n.getLang === 'function') {
      raw = window.PassionMapI18n.getLang();
    }
  } catch (e) { }
  if (!raw) {
    try { raw = localStorage.getItem('passionMapLang') || ''; } catch (e) { }
  }
  if (!raw) {
    try { raw = (document.documentElement && document.documentElement.lang) || ''; } catch (e) { }
  }
  const base = String(raw || '').trim().toLowerCase().replace(/_/g, '-').split('-')[0];
  if (base === 'fil') return 'tl';
  if (base === 'in') return 'id';
  return base || 'ja';
}

function schedMapGeocodeLang_(lang) {
  if (window.ViewpointNameHelper && typeof window.ViewpointNameHelper.mapGeocodeLang === 'function') {
    return window.ViewpointNameHelper.mapGeocodeLang(lang);
  }
  const code = String(lang || '').trim().toLowerCase();
  if (code === 'zh') return 'zh-CN';
  if (code === 'tl') return 'fil';
  return code || 'ja';
}

function schedFormatViewpointAroundName_(name, lang) {
  if (window.ViewpointNameHelper && typeof window.ViewpointNameHelper.formatAround === 'function') {
    return window.ViewpointNameHelper.formatAround(name, lang);
  }
  const trimmed = String(name || '').trim();
  if (!trimmed) return '';
  return lang === 'ja' ? (trimmed.endsWith('周辺') ? trimmed : (trimmed + '周辺')) : trimmed;
}

function schedCleanGeocodedAddress_(formattedAddress, lang) {
  if (window.ViewpointNameHelper && typeof window.ViewpointNameHelper.cleanGeocodedAddress === 'function') {
    return window.ViewpointNameHelper.cleanGeocodedAddress(formattedAddress, lang);
  }
  let addr = String(formattedAddress || '').trim();
  if (lang === 'ja' || lang === 'zh') {
    addr = addr.replace(/^日本[、,\s]*/, '');
  }
  addr = addr
    .replace(/,\s*(Japan|日本|Nhật Bản|Jepang|जापान|ဂျပန်)\s*$/i, '')
    .replace(/〒\d{3}-\d{4}\s*/g, '')
    .replace(/^[A-Z0-9]{2,}\+[A-Z0-9]{2,}[,、\s]*/i, '')
    .trim();
  return addr;
}

function schedBuildFieldCandidate_(lat, lng) {
  const polys = (typeof loadedPolygons === 'object' && loadedPolygons) ? loadedPolygons : null;
  if (!polys) return null;
  if (window.ViewpointNameHelper && typeof window.ViewpointNameHelper.findFieldMatch === 'function') {
    return window.ViewpointNameHelper.findFieldMatch(lat, lng, polys, { lang: schedResolveDisplayLang_() });
  }
  return null;
}

function schedRenderViewpointNameCandidates_() {
  const box = document.getElementById('schedVpNameCandidates');
  const d = window._schedVpDraft;
  if (!box || !d) return;
  const list = Array.isArray(d.candidates) ? d.candidates : [];
  const loading = !!d.candidatesLoading;
  if (!list.length && !loading) {
    box.innerHTML = '';
    return;
  }
  const inp = document.getElementById('schedVpInputName');
  const curVal = String((inp ? inp.value : d.name) || '').trim();
  const titleText = loading ? '候補から選択（住所候補を取得中...）' : '候補から選択（タップで入力）';
  const chipsHtml = list.map((c, idx) => {
    const isSel = curVal && curVal === String(c.value || '').trim();
    const border = isSel ? '1.5px solid #7B1FA2' : '1px solid #ddd';
    const bg = isSel ? '#F3E5F5' : '#fafafa';
    const color = isSel ? '#4A148C' : '#333';
    const check = isSel ? '<span style="margin-left:auto; font-weight:bold; color:#7B1FA2;">✓</span>' : '';
    return `<button type="button" onclick="window.selectScheduleViewpointNameCandidate_(${idx})"
      style="display:flex; align-items:flex-start; gap:6px; width:100%; text-align:left; padding:7px 10px; border:${border}; background:${bg}; color:${color}; border-radius:8px; cursor:pointer; font-size:13px; box-sizing:border-box;">
      <span style="flex-shrink:0; font-size:11px; font-weight:bold; padding:1px 6px; border-radius:4px; background:${isSel ? '#E1BEE7' : '#eee'}; color:${isSel ? '#4A148C' : '#555'};">${schedEscVpHtml_(c.badge || '')}</span>
      <span data-no-i18n="1" style="flex:1; min-width:0; white-space:normal; word-break:break-word; line-height:1.35;">${schedEscVpHtml_(c.value || '')}</span>
      ${check}
    </button>`;
  }).join('');
  box.innerHTML = `
    <div style="font-size:11px; color:#666; margin-bottom:6px; font-weight:bold;">${titleText}</div>
    <div style="display:flex; flex-direction:column; gap:5px;">${chipsHtml}</div>`;
}

window.selectScheduleViewpointNameCandidate_ = function (idx) {
  const d = window._schedVpDraft;
  if (!d || !Array.isArray(d.candidates)) return;
  const picked = d.candidates[idx];
  if (!picked || !picked.value) return;
  const el = document.getElementById('schedVpInputName');
  d.name = String(picked.value);
  d.nameAuto = false;
  if (el) {
    el.value = d.name;
    el.dataset.auto = '0';
  }
  schedRenderViewpointNameCandidates_();
};

function schedFindNearestFieldName_(lat, lng) {
  const cand = schedBuildFieldCandidate_(lat, lng);
  return cand ? cand.value : '';
}

function schedFillViewpointAddressName_(lat, lng) {
  const draft = window._schedVpDraft;
  if (!draft) return;
  const nameEl = document.getElementById('schedVpInputName');
  if (nameEl && !nameEl.value) nameEl.placeholder = '📍 周辺の地点名を取得中...';
  const lang = schedResolveDisplayLang_();
  const geocodeLang = schedMapGeocodeLang_(lang);
  try {
    new google.maps.Geocoder().geocode({ location: { lat: lat, lng: lng }, language: geocodeLang }, (results, status) => {
      const cur = window._schedVpDraft;
      if (!cur || cur.lat !== lat || cur.lng !== lng) return;
      const el = document.getElementById('schedVpInputName');
      let addrCands = [];
      if (status === 'OK' && results && results.length) {
        if (window.ViewpointNameHelper && typeof window.ViewpointNameHelper.parseAddressCandidates === 'function') {
          addrCands = window.ViewpointNameHelper.parseAddressCandidates(results, lang);
        } else {
          const r = results.find(x => !(x.types || []).includes('plus_code')) || results[0];
          let addr = schedCleanGeocodedAddress_(r.formatted_address, lang);
          if (addr) addr = schedFormatViewpointAroundName_(addr, lang);
          if (addr) addrCands = [{ key: 'full_address', badge: '📍 住所', value: addr }];
        }
      }
      if (window.ViewpointNameHelper && typeof window.ViewpointNameHelper.mergeCandidates === 'function') {
        cur.candidates = window.ViewpointNameHelper.mergeCandidates(cur.fieldCandidate, addrCands);
      } else {
        cur.candidates = (cur.fieldCandidate ? [cur.fieldCandidate] : []).concat(addrCands);
      }
      cur.candidatesLoading = false;
      if (cur.nameAuto && el && (!el.value || el.dataset.auto === '1') && !cur.fieldCandidate && cur.candidates.length > 0) {
        el.value = cur.candidates[0].value;
        el.dataset.auto = '1';
        cur.name = cur.candidates[0].value;
        cur.nameAuto = true;
      }
      if (el) el.placeholder = '地点名を入力';
      schedRenderViewpointNameCandidates_();
    });
  } catch (e) {
    const cur = window._schedVpDraft;
    if (cur && cur.lat === lat && cur.lng === lng) {
      cur.candidatesLoading = false;
      schedRenderViewpointNameCandidates_();
    }
    if (nameEl) nameEl.placeholder = '地点名を入力';
  }
}

window.closeScheduleViewpointRegisterModal_ = function () {
  const modal = document.getElementById('schedViewpointRegisterModal');
  if (modal) modal.style.display = 'none';
  window._schedVpDraft = null;
};

window.openScheduleViewpointRegisterModal_ = function () {
  const d = window._schedVpDraft;
  if (!d) return;
  let modal = document.getElementById('schedViewpointRegisterModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'schedViewpointRegisterModal';
    modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(0,0,0,0.7); z-index:9998; justify-content:center; align-items:center;';
    modal.innerHTML = `
      <div style="background:#f5f7fa; width:94%; max-width:520px; max-height:90vh; border-radius:12px; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 8px 32px rgba(0,0,0,0.35);">
        <div style="background:#fff; padding:12px 16px; border-bottom:1px solid #e0e0e0; display:flex; justify-content:space-between; align-items:center; gap:10px;">
          <h3 id="schedViewpointRegisterTitle" style="margin:0; color:#5E35B1; font-size:17px;">🔭 視野地点の登録</h3>
          <button type="button" onclick="window.closeScheduleViewpointRegisterModal_()"
            style="background:#f5f5f5; color:#666; border:1px solid #ccc; border-radius:6px; padding:6px 14px; font-weight:bold; font-size:14px; cursor:pointer;">閉じる ×</button>
        </div>
        <div id="schedViewpointRegisterBody" style="flex:1; min-height:0; overflow-y:auto; padding:16px; box-sizing:border-box;"></div>
      </div>`;
    document.body.appendChild(modal);
  }
  const titleEl = document.getElementById('schedViewpointRegisterTitle');
  if (titleEl) titleEl.textContent = d.id ? '✏️ 視野地点の編集' : '🔭 視野地点の登録';
  const body = document.getElementById('schedViewpointRegisterBody');
  if (!body) return;
  const locs = schedCollectViewpointLocations_();
  const userLoc = String(localStorage.getItem('passionMapUserLocation') || '').trim();
  if (userLoc && !d.location) d.location = userLoc;
  if (d.location && !locs.includes(d.location)) locs.unshift(d.location);
  body.innerHTML = `
    <div style="background:#fff; border-radius:10px; padding:16px; border:1px solid #e0e0e0; box-shadow:0 2px 8px rgba(0,0,0,0.06);">
      <label style="display:block; font-size:12px; font-weight:bold; color:#555; margin-bottom:4px;">所属拠点</label>
      <select id="schedVpInputLocation"
        style="width:100%; padding:10px; border:1px solid #ccc; border-radius:8px; font-size:15px; box-sizing:border-box; margin-bottom:14px;">
        <option value="">(拠点なし / 全社共通)</option>
        ${locs.map((l) => `<option value="${schedEscVpHtml_(l)}" ${l === d.location ? 'selected' : ''}>${schedEscVpHtml_(l)}</option>`).join('')}
      </select>
      <label style="display:block; font-size:12px; font-weight:bold; color:#555; margin-bottom:4px;">地点名 <span style="color:red;">*</span> <span style="font-weight:normal; color:#888;">（候補から選択・手入力可）</span></label>
      <input type="text" id="schedVpInputName" value="${schedEscVpHtml_(d.name || '')}" data-auto="${d.nameAuto ? '1' : '0'}"
        placeholder="地点名を入力" oninput="this.dataset.auto='0'; if (window._schedVpDraft) window._schedVpDraft.name=this.value; schedRenderViewpointNameCandidates_();"
        style="width:100%; padding:10px; border:1px solid #ccc; border-radius:8px; font-size:15px; box-sizing:border-box; margin-bottom:14px;">
      <div id="schedVpNameCandidates" style="margin:-6px 0 14px 0;"></div>
      <div style="font-size:12px; color:#666; margin-bottom:16px;">ズーム初期値: <b>${Number(d.zoom) || 16}</b>（登録後、ピンから拡大できます）</div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        ${d.id ? `<button type="button" onclick="window.deleteScheduleViewpointForm_()"
          style="flex:0 0 auto; background:#FFEBEE; color:#C62828; border:1px solid #EF9A9A; border-radius:8px; padding:10px 12px; font-size:13px; font-weight:bold; cursor:pointer;">🗑️ 削除</button>` : ''}
        <button type="button" onclick="window.closeScheduleViewpointRegisterModal_()"
          style="flex:1; background:#f5f5f5; color:#555; border:1px solid #ccc; border-radius:8px; padding:10px 12px; font-size:13px; font-weight:bold; cursor:pointer;">キャンセル</button>
        <button type="button" id="btnSchedSaveVp" onclick="window.saveScheduleViewpointForm_()"
          style="flex:2; background:#5E35B1; color:#fff; border:none; border-radius:8px; padding:10px 16px; font-size:15px; font-weight:bold; cursor:pointer;">${d.id ? '💾 変更を保存' : '＋ 登録する'}</button>
      </div>
    </div>`;
  modal.style.display = 'flex';
  schedRenderViewpointNameCandidates_();
};

window.beginScheduleViewpointEdit_ = function (vp) {
  if (!vp) return;
  const lat = Number(vp.lat);
  const lng = Number(vp.lng);
  if (!isFinite(lat) || !isFinite(lng)) return;
  if (window.ViewpointPicker && typeof window.ViewpointPicker.close === 'function') {
    try { window.ViewpointPicker.close({ restoreView: false }); } catch (e) { }
  }
  if (typeof window.cancelScheduleViewpointRegisterFlow_ === 'function') {
    window.cancelScheduleViewpointRegisterFlow_({ keepDraft: true });
  }
  const lat7 = Number(lat.toFixed(7));
  const lng7 = Number(lng.toFixed(7));
  const fieldCand = schedBuildFieldCandidate_(lat7, lng7);
  window._schedVpDraft = {
    id: vp.id || '',
    location: vp.location || '',
    name: vp.name || '',
    lat: lat7,
    lng: lng7,
    zoom: Number(vp.zoom) || 16,
    sortOrder: vp.sortOrder,
    nameAuto: false,
    fieldCandidate: fieldCand,
    candidates: fieldCand ? [fieldCand] : [],
    candidatesLoading: true
  };
  window.openScheduleViewpointRegisterModal_();
  schedFillViewpointAddressName_(lat7, lng7);
};

window.deleteScheduleViewpointForm_ = async function () {
  const d = window._schedVpDraft;
  if (!d || !d.id) return;
  const targetName = d.name || 'この視野地点';
  if (!confirm('視野地点「' + targetName + '」を削除してもよろしいですか？')) return;
  if (typeof callGAS !== 'function') {
    if (typeof customAlert === 'function') customAlert('削除機能が利用できません');
    return;
  }
  const userName = (typeof currentUser !== 'undefined' && currentUser)
    ? currentUser
    : (localStorage.getItem('passionMapUserName') || localStorage.getItem('pMapAdminName') || '');
  try {
    const res = await callGAS('deleteViewpoint', { id: d.id, userName: userName }, 2, { timeoutMs: 30000 });
    if (res && res.success) {
      window.pdlViewpoints = (window.pdlViewpoints || []).filter(v => v && v.id !== d.id);
      try { localStorage.setItem('passionMapViewpointsCache', JSON.stringify(window.pdlViewpoints)); } catch (e) { }
      try {
        const cache = JSON.parse(localStorage.getItem('passionMapInitData') || '{}');
        if (!cache.pdl || typeof cache.pdl !== 'object') cache.pdl = {};
        cache.pdl.viewpoints = window.pdlViewpoints;
        localStorage.setItem('passionMapInitData', JSON.stringify(cache));
      } catch (e) { }
      window.closeScheduleViewpointRegisterModal_();
      const reopenViewpointOverview_ = () => {
        if (typeof window.cancelScheduleViewpointRegisterFlow_ === 'function') {
          window.cancelScheduleViewpointRegisterFlow_();
        }
        if (window.ViewpointPicker && typeof window.ViewpointPicker.isOpen === 'function' && window.ViewpointPicker.isOpen()) {
          try { window.ViewpointPicker.close({ restoreView: false }); } catch (e) { }
        }
        if (typeof window.cycleNextViewpoint === 'function') {
          window.cycleNextViewpoint();
        }
      };
      if (typeof customAlert === 'function') {
        customAlert('削除しました', { onClose: reopenViewpointOverview_ });
      } else {
        reopenViewpointOverview_();
      }
    } else {
      if (typeof customAlert === 'function') customAlert('削除に失敗しました: ' + ((res && res.message) || '応答エラー'));
    }
  } catch (err) {
    if (typeof customAlert === 'function') customAlert('通信エラーが発生しました: ' + (err && err.message ? err.message : err));
  }
};

window.beginScheduleViewpointRegisterAt_ = function (lat, lng, zoom, opts) {
  opts = opts || {};
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!isFinite(nLat) || !isFinite(nLng)) return;
  if (window.ViewpointPicker && typeof window.ViewpointPicker.close === 'function') {
    try { window.ViewpointPicker.close({ restoreView: false }); } catch (e) { }
  }
  if (typeof window.cancelScheduleViewpointRegisterFlow_ === 'function') {
    window.cancelScheduleViewpointRegisterFlow_({ keepDraft: true });
  }
  const lat7 = Number(nLat.toFixed(7));
  const lng7 = Number(nLng.toFixed(7));
  const fieldCand = schedBuildFieldCandidate_(lat7, lng7);
  const defaultZoom = isFinite(Number(zoom)) ? Number(zoom) : 16;
  window._schedVpDraft = {
    location: String(localStorage.getItem('passionMapUserLocation') || '').trim(),
    name: fieldCand ? fieldCand.value : '',
    lat: lat7,
    lng: lng7,
    zoom: defaultZoom || 16,
    nameAuto: true,
    fieldCandidate: fieldCand,
    candidates: fieldCand ? [fieldCand] : [],
    candidatesLoading: true
  };
  if (!opts.keepMapView && typeof map !== 'undefined' && map && typeof map.setCenter === 'function') {
    try {
      map.setCenter({ lat: lat7, lng: lng7 });
      map.setZoom(defaultZoom || 16);
    } catch (e) { }
  }
  window.openScheduleViewpointRegisterModal_();
  schedFillViewpointAddressName_(lat7, lng7);
};

window._schedVpRegMode = null;
window._schedVpRegEscHandler = null;

function schedVpCenterPinSvg_() {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="44" viewBox="0 0 36 44">' +
    '<path d="M18 2C9.716 2 3 8.716 3 17c0 10.6 15 25 15 25s15-14.4 15-25C33 8.716 26.284 2 18 2z" fill="#7B1FA2" stroke="#FFFFFF" stroke-width="2.5"/>' +
    '<circle cx="18" cy="16.5" r="7.2" fill="#F3E5F5"/>' +
    '<circle cx="18" cy="16.5" r="3.4" fill="#4A148C"/>' +
    '</svg>';
}

function schedEnsureVpRegisterPrompt_() {
  let el = document.getElementById('schedVpRegisterPrompt');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'schedVpRegisterPrompt';
  el.className = 'sched-vp-register-prompt';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', '視野地点の登録確認');
  el.innerHTML =
    '<button type="button" class="sched-vp-register-prompt-btn" onclick="window.startScheduleViewpointPickMode_()">ここで視野地点を登録しますか？</button>' +
    '<button type="button" class="sched-vp-register-prompt-cancel" onclick="window.cancelScheduleViewpointRegisterFlow_()" aria-label="やめる">✕</button>';
  document.body.appendChild(el);
  return el;
}

function schedEnsureVpCenterPin_() {
  const mapEl = document.getElementById('map');
  if (!mapEl) return null;
  let pin = document.getElementById('schedVpCenterPin');
  if (!pin) {
    pin = document.createElement('div');
    pin.id = 'schedVpCenterPin';
    pin.className = 'sched-vp-center-pin';
    pin.setAttribute('aria-hidden', 'true');
    pin.innerHTML =
      '<div class="viewpoint-pin-ground"><span class="viewpoint-pin-pulse"></span></div>' +
      '<span class="viewpoint-pin-badge">🔭 この地点</span>' +
      '<span class="viewpoint-pin-head">' + schedVpCenterPinSvg_() + '</span>';
  }
  if (pin.parentNode !== mapEl) mapEl.appendChild(pin);
  return pin;
}

function schedEnsureVpPickBar_() {
  let bar = document.getElementById('schedVpPickBar');
  if (bar) return bar;
  bar = document.createElement('div');
  bar.id = 'schedVpPickBar';
  bar.className = 'sched-vp-pick-bar';
  bar.innerHTML =
    '<div class="sched-vp-pick-bar-text">地図を動かしてピン位置を合わせてください</div>' +
    '<div class="sched-vp-pick-bar-actions">' +
      '<button type="button" class="sched-vp-pick-cancel" onclick="window.cancelScheduleViewpointRegisterFlow_()">✕ やめる</button>' +
      '<button type="button" class="sched-vp-pick-confirm" onclick="window.confirmScheduleViewpointPick_()">この地点に決定</button>' +
    '</div>';
  document.body.appendChild(bar);
  return bar;
}

function schedBindVpRegEsc_() {
  if (window._schedVpRegEscHandler) return;
  window._schedVpRegEscHandler = function (ev) {
    if (ev && ev.key === 'Escape' && window._schedVpRegMode) {
      window.cancelScheduleViewpointRegisterFlow_();
    }
  };
  document.addEventListener('keydown', window._schedVpRegEscHandler);
}

function schedUnbindVpRegEsc_() {
  if (!window._schedVpRegEscHandler) return;
  document.removeEventListener('keydown', window._schedVpRegEscHandler);
  window._schedVpRegEscHandler = null;
}

window.isScheduleViewpointRegisterFlowActive_ = function () {
  return window._schedVpRegMode === 'prompt' || window._schedVpRegMode === 'pick';
};

window.cancelScheduleViewpointRegisterFlow_ = function (opts) {
  opts = opts || {};
  window._schedVpRegMode = null;
  schedUnbindVpRegEsc_();
  const prompt = document.getElementById('schedVpRegisterPrompt');
  if (prompt) prompt.classList.remove('is-visible');
  const pin = document.getElementById('schedVpCenterPin');
  if (pin) pin.classList.remove('is-visible');
  const bar = document.getElementById('schedVpPickBar');
  if (bar) bar.classList.remove('is-visible');
};

window.showScheduleViewpointRegisterPrompt_ = function () {
  if (window.ViewpointPicker && typeof window.ViewpointPicker.close === 'function') {
    try { window.ViewpointPicker.close({ restoreView: false }); } catch (e) { }
  }
  window.cancelScheduleViewpointRegisterFlow_({ keepDraft: true });
  window._schedVpRegMode = 'prompt';
  const prompt = schedEnsureVpRegisterPrompt_();
  prompt.classList.add('is-visible');
  schedBindVpRegEsc_();
};

window.startScheduleViewpointPickMode_ = function () {
  window._schedVpRegMode = 'pick';
  const prompt = document.getElementById('schedVpRegisterPrompt');
  if (prompt) prompt.classList.remove('is-visible');
  const pin = schedEnsureVpCenterPin_();
  if (pin) pin.classList.add('is-visible');
  const bar = schedEnsureVpPickBar_();
  bar.classList.add('is-visible');
  schedBindVpRegEsc_();
};

window.confirmScheduleViewpointPick_ = function () {
  if (typeof map === 'undefined' || !map || typeof map.getCenter !== 'function') {
    if (typeof customAlert === 'function') customAlert('地図が準備できていません');
    return;
  }
  const center = map.getCenter();
  if (!center) return;
  const zoom = (typeof map.getZoom === 'function' && isFinite(map.getZoom())) ? map.getZoom() : 16;
  window.beginScheduleViewpointRegisterAt_(center.lat(), center.lng(), zoom, { keepMapView: true });
};

window.saveScheduleViewpointForm_ = async function () {
  const d = window._schedVpDraft;
  const btn = document.getElementById('btnSchedSaveVp');
  if (!d) return;
  const locEl = document.getElementById('schedVpInputLocation');
  const nameEl = document.getElementById('schedVpInputName');
  if (locEl) d.location = String(locEl.value || '').trim();
  if (nameEl) {
    d.name = String(nameEl.value || '').trim();
    d.nameAuto = nameEl.dataset.auto === '1';
  }
  if (!d.name) {
    if (typeof customAlert === 'function') customAlert('地点名を入力してください');
    return;
  }
  if (typeof callGAS !== 'function') {
    if (typeof customAlert === 'function') customAlert('保存機能が利用できません');
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
  const payload = {
    id: d.id || '',
    location: d.location || '',
    name: d.name,
    lat: Number(d.lat),
    lng: Number(d.lng),
    zoom: Number(d.zoom) || 16
  };
  if (d.sortOrder != null) payload.sortOrder = d.sortOrder;
  const userName = (typeof currentUser !== 'undefined' && currentUser)
    ? currentUser
    : (localStorage.getItem('passionMapUserName') || localStorage.getItem('pMapAdminName') || '');
  try {
    const res = await callGAS('saveViewpoint', { viewpoint: payload, userName: userName }, 2, { timeoutMs: 30000 });
    if (res && res.success && res.viewpoint) {
      const saved = res.viewpoint;
      if (!Array.isArray(window.pdlViewpoints)) window.pdlViewpoints = [];
      const idx = window.pdlViewpoints.findIndex(v => v && v.id === saved.id);
      if (idx >= 0) window.pdlViewpoints[idx] = saved;
      else window.pdlViewpoints.push(saved);
      try { localStorage.setItem('passionMapViewpointsCache', JSON.stringify(window.pdlViewpoints)); } catch (e) { }
      try {
        const cache = JSON.parse(localStorage.getItem('passionMapInitData') || '{}');
        if (!cache.pdl || typeof cache.pdl !== 'object') cache.pdl = {};
        cache.pdl.viewpoints = window.pdlViewpoints;
        localStorage.setItem('passionMapInitData', JSON.stringify(cache));
      } catch (e) { }
      window.closeScheduleViewpointRegisterModal_();
      const reopenViewpointOverview_ = () => {
        if (typeof window.cancelScheduleViewpointRegisterFlow_ === 'function') {
          window.cancelScheduleViewpointRegisterFlow_();
        }
        if (window.ViewpointPicker && typeof window.ViewpointPicker.isOpen === 'function' && window.ViewpointPicker.isOpen()) {
          try { window.ViewpointPicker.close({ restoreView: false }); } catch (e) { }
        }
        if (typeof window.cycleNextViewpoint === 'function') {
          window.cycleNextViewpoint();
        }
        if (typeof window.showViewpointToast === 'function') {
          window.showViewpointToast(saved.name, window.pdlViewpoints.length, window.pdlViewpoints.length, saved.location);
        }
      };
      if (typeof customAlert === 'function') {
        customAlert('視野地点「' + saved.name + '」を保存しました', { onClose: reopenViewpointOverview_ });
      } else {
        reopenViewpointOverview_();
      }
    } else {
      if (typeof customAlert === 'function') customAlert('保存に失敗しました: ' + ((res && res.message) || '応答エラー'));
      if (btn) { btn.disabled = false; btn.textContent = d.id ? '💾 変更を保存' : '＋ 登録する'; }
    }
  } catch (err) {
    if (typeof customAlert === 'function') customAlert('通信エラーが発生しました: ' + (err && err.message ? err.message : err));
    if (btn) { btn.disabled = false; btn.textContent = d.id ? '💾 変更を保存' : '＋ 登録する'; }
  }
};

window.cycleNextViewpoint = function () {
  if (typeof map === 'undefined' || !map || typeof map.setCenter !== 'function') {
    if (typeof customAlert === 'function') customAlert('地図が準備できていません');
    return;
  }

  if (typeof window.isScheduleViewpointRegisterFlowActive_ === 'function' && window.isScheduleViewpointRegisterFlowActive_()) {
    window.cancelScheduleViewpointRegisterFlow_();
    return;
  }

  if (window.ViewpointPicker && typeof window.ViewpointPicker.isOpen === 'function' && window.ViewpointPicker.isOpen()) {
    window.ViewpointPicker.close({ restoreView: true });
    return;
  }

  let userLoc = String(localStorage.getItem('passionMapUserLocation') || '').trim();
  if (!userLoc && typeof localStorage !== 'undefined') {
    const uid = String(localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '').trim();
    const uname = String(localStorage.getItem('passionMapUserName') || (typeof currentUser !== 'undefined' ? currentUser : '') || '').trim();
    const cacheKeys = ['passionMapInitData', 'pMapAdminInitData'];
    for (let i = 0; i < cacheKeys.length && !userLoc; i++) {
      try {
        const c = JSON.parse(localStorage.getItem(cacheKeys[i]) || '{}');
        const arr = c && c.pdl && Array.isArray(c.pdl.userLocations) ? c.pdl.userLocations : [];
        const hit = arr.find(u => u && (
          (uid && (String(u.userId || '').trim() === uid || String(u.userName || '').trim() === uid)) ||
          (uname && (String(u.userName || '').trim() === uname || String(u.userId || '').trim() === uname))
        ));
        if (hit && String(hit.location || '').trim()) {
          userLoc = String(hit.location || '').trim();
          try { localStorage.setItem('passionMapUserLocation', userLoc); } catch (e) { }
        }
      } catch (e) { }
    }
  }
  const trimmedUserLoc = String(userLoc || '').trim();

  let allVps = window.pdlViewpoints || [];
  if ((!allVps || !allVps.length) && typeof localStorage !== 'undefined') {
    try {
      const vpCache = JSON.parse(localStorage.getItem('passionMapViewpointsCache') || '[]');
      if (Array.isArray(vpCache) && vpCache.length) {
        allVps = vpCache;
        window.pdlViewpoints = allVps;
      }
    } catch (e) { }
    if (!allVps || !allVps.length) {
      const cacheKeys = ['passionMapInitData', 'pMapAdminInitData'];
      for (let i = 0; i < cacheKeys.length && (!allVps || !allVps.length); i++) {
        try {
          const c = JSON.parse(localStorage.getItem(cacheKeys[i]) || '{}');
          if (c && c.pdl && Array.isArray(c.pdl.viewpoints) && c.pdl.viewpoints.length) {
            allVps = c.pdl.viewpoints;
            window.pdlViewpoints = allVps;
          }
        } catch (e) { }
      }
    }
  }

  if ((!allVps || !allVps.length) && typeof callGAS === 'function' && !window._vpFetchingForCycle && !window._vpFetchTriedForCycle) {
    window._vpFetchingForCycle = true;
    window._vpFetchTriedForCycle = true;
    const btn = document.getElementById('btnToggleViewpoint');
    if (btn) btn.disabled = true;
    callGAS('getViewpoints', {}, 1, { timeoutMs: 15000 }).then(res => {
      window._vpFetchingForCycle = false;
      if (btn) btn.disabled = false;
      if (res && res.success && Array.isArray(res.viewpoints)) {
        window.pdlViewpoints = res.viewpoints;
        try { localStorage.setItem('passionMapViewpointsCache', JSON.stringify(res.viewpoints)); } catch (e) { }
      }
      window.cycleNextViewpoint();
    }).catch(() => {
      window._vpFetchingForCycle = false;
      if (btn) btn.disabled = false;
      window.cycleNextViewpoint();
    });
    return;
  }
  window._vpFetchTriedForCycle = false;

  allVps = window.pdlViewpoints || allVps || [];

  let targetVps = [];
  if (trimmedUserLoc) {
    const userTokens = trimmedUserLoc.split(/[・,、\/｜|]+/).map(s => String(s || '').trim()).filter(Boolean);
    targetVps = allVps.filter(v => {
      const vLoc = String(v.location || '').trim();
      return vLoc === trimmedUserLoc || userTokens.includes(vLoc);
    });
    if (!targetVps.length && userTokens.length) {
      targetVps = allVps.filter(v => {
        const vLoc = String(v.location || '').trim();
        if (!vLoc) return false;
        return userTokens.some(ul => vLoc.indexOf(ul) >= 0 || ul.indexOf(vLoc) >= 0);
      });
    }
    if (!targetVps.length) {
      targetVps = allVps.filter(v => !String(v.location || '').trim());
    }
  }

  if (!targetVps.length) {
    targetVps = allVps;
  }

  if (window.ViewpointPicker && typeof window.ViewpointPicker.open === 'function') {
    window.ViewpointPicker.open(map, targetVps, {
      allowEmptyTap: true,
      emptyTapAction: 'zoom',
      emptyTapZoom: 17,
      onEmptyTap: function () {
        if (typeof window.showScheduleViewpointRegisterPrompt_ === 'function') {
          window.showScheduleViewpointRegisterPrompt_();
        }
      },
      onEdit: function (pickedVp) {
        if (pickedVp && typeof window.beginScheduleViewpointEdit_ === 'function') {
          window.beginScheduleViewpointEdit_(pickedVp);
        }
      },
      onSelect: function (picked, idx, validList) {
        window._currentViewpointIndex = idx;
        if (typeof window.showViewpointToast === 'function') {
          window.showViewpointToast(picked.name, idx + 1, validList.length, picked.location);
        }
      }
    });
    return;
  }

  if (!targetVps.length) {
    if (typeof customAlert === 'function') {
      customAlert('視野地点がまだ登録されていません。\n地図を表示できる状態で🔭を押し、空き地をタップして拡大したあと登録できます。');
    }
    return;
  }

  window._currentViewpointIndex = ((window._currentViewpointIndex != null ? window._currentViewpointIndex : -1) + 1) % targetVps.length;
  const target = targetVps[window._currentViewpointIndex];

  const lat = Number(target.lat);
  const lng = Number(target.lng);
  const zoom = Number(target.zoom) || 16;

  if (isNaN(lat) || isNaN(lng)) {
    if (typeof customAlert === 'function') customAlert('視野地点の座標が不正です');
    return;
  }

  map.setCenter({ lat: lat, lng: lng });
  if (zoom) map.setZoom(zoom);

  window.showViewpointToast(target.name, window._currentViewpointIndex + 1, targetVps.length, target.location);
};
