(function (global) {
  'use strict';

  var WEATHER_LABEL = {
    0: '快晴', 1: '晴れ', 2: '晴れ時々曇り', 3: '曇り',
    45: '霧', 48: '霧', 51: '霧雨', 53: '霧雨', 55: '霧雨',
    61: '雨', 63: '雨', 65: '大雨', 71: '雪', 73: '雪', 75: '大雪',
    80: 'にわか雨', 81: 'にわか雨', 82: '激しいにわか雨', 95: '雷雨'
  };
  var STOCK_CATS = ['種苗', '肥料', '農薬', '燃料'];
  var WORK_PRESETS = ['播種', '定植', '防除', '施肥', '除草', 'かん水', '収穫', '給油', '点検'];
  var INSP_SUMMARY_PRESETS = ['異常なし', 'オイル補充', 'グリスアップ', '要整備'];
  var WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
  var INSTALL_BANNER_DISMISS_KEY = 'jgHideInstallBanner';
  var SKIN_KEY = 'jmguideSkin';
  var DEFAULT_SKIN = 'field-photo';
  var SKINS = [
    { id: 'field-photo', name: '農地（写真）', desc: '標準・畑の写真を背景に使う', colors: ['#7eae45', '#f3e6cc', '#2e7d32'], theme: '#fbf6ea' },
    { id: 'field', name: '農地', desc: '空と畑のグラデーション', colors: ['#b9ddf4', '#c5dd78', '#2e7d32'], theme: '#fbf6ea' },
    { id: 'forest', name: 'フォレスト', desc: '落ち着いた深緑', colors: ['#0a0f0c', '#161f1a', '#3ddc84'], theme: '#0a0f0c' },
    { id: 'white', name: 'ホワイト', desc: '紙のような白背景', colors: ['#f4f6f3', '#ffffff', '#1c8a4b'], theme: '#f4f6f3' },
    { id: 'daylight', name: 'デイライト', desc: '屋外向けの高コントラスト', colors: ['#fffdf6', '#121410', '#0b6b34'], theme: '#fffdf6' },
    { id: 'night', name: 'ナイト', desc: '紺ベースの夜用', colors: ['#070b14', '#121b2e', '#6cb6ff'], theme: '#070b14' },
    { id: 'contrast', name: 'ハイコントラスト', desc: '黒地に黄色', colors: ['#000000', '#111111', '#ffe14a'], theme: '#000000' },
    { id: 'harvest', name: 'ハーベスト', desc: '暖色の土と琥珀', colors: ['#1a120c', '#2c1e14', '#f0a04a'], theme: '#1a120c' }
  ];

  var SVG = {
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="4"/><line x1="12" y1="20" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="6.34" y2="6.34"/><line x1="17.66" y1="17.66" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="4" y2="12"/><line x1="20" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="6.34" y2="17.66"/><line x1="17.66" y1="6.34" x2="19.07" y2="4.93"/></svg>',
    cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/></svg>',
    rain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="16" y1="13" x2="16" y2="21"/><line x1="8" y1="13" x2="8" y2="21"/><line x1="12" y1="15" x2="12" y2="23"/><path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"/></svg>',
    log: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
    wrench: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    search: '<svg class="pg-search-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>'
  };

  var state = {
    tab: 'home',
    userId: '',
    userName: '',
    role: '',
    rawRole: '',
    orgName: '',
    devOrgs: [],
    devHomeOrgId: '',
    devOrgQuery: '',
    devOrgSwitching: false,
    init: null,
    schedule: null,
    inventory: null,
    machines: {},
    vehicles: {},
    tools: [],
    sowing: [],
    cultivation: [],
    manuals: [],
    deliveries: [],
    inspections: [],
    inspectionsLoaded: false,
    weather: null,
    weatherHourIdx: -1,
    report: null,
    reportYear: new Date().getFullYear(),
    findTrackers: [],
    findInUse: false,
    homeTaskMode: 'mine',
    logSubTab: 'work',
    logFilterField: '',
    logQuery: '',
    garageSubTab: 'machine',
    garageQuery: '',
    stockCat: 'すべて',
    stockQuery: '',
    manualQuery: '',
    calFilter: 'all',
    map: null,
    mapType: 'hybrid',
    mapShowFind: true,
    mapSelected: null,
    mapPolygons: {},
    mapFindMarkers: [],
    mapLabelMarkers: [],
    mapSignMarkers: [],
    mapSignRecords: {},
    viewpointIndex: -1,
    viewpointFetchTried: false,
    mapBounds: null,
    mapUserMarker: null,
    mapQuery: '',
    mapColorMode: 'crop',
    mapCropColors: {},
    mapCropColorIdx: 0,
    mapStatusColors: {},
    mapStatusColorIdx: 0,
    mapRainOn: false,
    sheetMode: '',
    skin: DEFAULT_SKIN,
    activeMoveItem: null,
    activeMoveOp: '入庫',
    syncing: false,
    stage2Done: false,
    appReady: false,
    pendingShortcut: ''
  };

  function nativeApp() {
    return global.JMGuideNative || global.JGuideNative || null;
  }

  function nativeHaptic(kind) {
    try {
      var native = nativeApp();
      if (native && typeof native.haptic === 'function') native.haptic(kind || 'tap');
    } catch (e) {}
  }

  function nativeNotifyReady() {
    try {
      var native = nativeApp();
      if (native && typeof native.notifyAppReady === 'function') native.notifyAppReady();
    } catch (e) {}
  }

  function openExternalMap(url) {
    var native = nativeApp();
    if (native && typeof native.openMaps === 'function') {
      try {
        native.openMaps(url);
        return true;
      } catch (e) {}
    }
    return false;
  }

  function runShortcut(target) {
    var t = String(target || '').trim();
    if (!t) return;
    if (t === 'new-log') {
      setTab('home');
      openLogForm();
    } else if (t === 'map' || t === 'stock' || t === 'garage' || t === 'log' || t === 'home') {
      setTab(t);
    }
  }

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtNum(n) {
    var v = Number(n);
    if (!isFinite(v)) return '0';
    return v.toLocaleString('ja-JP');
  }

  function isAdmin() {
    var r = String(state.role || '');
    return r === '管理者' || r === 'admin' || r === 'owner' || r === '経営者' || r === 'developer' || r === '開発者';
  }

  function todayYmd() {
    var d = new Date();
    var z = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
  }

  function todayLabel() {
    var d = new Date();
    return (d.getMonth() + 1) + '月' + d.getDate() + '日（' + WEEKDAYS[d.getDay()] + '）';
  }

  function greetingText() {
    var h = new Date().getHours();
    if (h < 10) return 'おはようございます';
    if (h < 17) return 'こんにちは';
    return 'おつかれさまです';
  }

  function normalizeYmd(val) {
    var s = String(val || '').trim();
    var m = s.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (!m) return '';
    var z = function (n) { return (Number(n) < 10 ? '0' : '') + Number(n); };
    return m[1] + '-' + z(m[2]) + '-' + z(m[3]);
  }

  function dayDiffFromToday(ymd) {
    var norm = normalizeYmd(ymd);
    if (!norm) return null;
    var t = normalizeYmd(todayYmd()).split('-').map(Number);
    var p = norm.split('-').map(Number);
    var dt = new Date(t[0], t[1] - 1, t[2]).getTime();
    var dp = new Date(p[0], p[1] - 1, p[2]).getTime();
    return Math.round((dp - dt) / 86400000);
  }

  function relativeDateBadge(dateStr) {
    var diff = dayDiffFromToday(dateStr);
    if (diff === null) return '';
    if (diff < 0) return '<span class="pg-pill is-danger">期限超過</span>';
    if (diff === 0) return '<span class="pg-pill is-green">今日</span>';
    if (diff === 1) return '<span class="pg-pill is-warn">明日</span>';
    if (diff <= 7) return '<span class="pg-pill is-blue">' + diff + '日後</span>';
    return '';
  }

  function workPillClass(workName) {
    var w = String(workName || '');
    if (/防除|農薬|消毒/.test(w)) return 'is-danger';
    if (/施肥|追肥|元肥/.test(w)) return 'is-warn';
    if (/かん水|灌水|水/.test(w)) return 'is-blue';
    if (/収穫/.test(w)) return 'is-purple';
    if (/播種|定植|育苗/.test(w)) return 'is-green';
    return '';
  }

  function toast(msg, isError) {
    var el = $('pgToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('is-err', !!isError);
    el.classList.add('is-on');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('is-on'); }, 3200);
  }

  function call(action, params) {
    return global.callGAS(action, params || {});
  }

  function syncVisualViewport() {
    var root = document.documentElement;
    var vv = global.visualViewport;
    var height = vv ? vv.height : global.innerHeight;
    var offsetTop = vv ? vv.offsetTop : 0;
    var layoutH = global.innerHeight || height;
    var kb = Math.max(0, Math.round(layoutH - height - offsetTop));
    root.style.setProperty('--vv-height', Math.round(height) + 'px');
    root.style.setProperty('--vv-offset-top', Math.round(offsetTop) + 'px');
    root.style.setProperty('--kb-inset', kb + 'px');
    root.classList.toggle('jg-kb-open', kb > 80);
  }

  function openSheet(title, html, mode) {
    state.sheetMode = mode || '';
    $('pgSheetTitle').textContent = title;
    $('pgSheetBody').innerHTML = html;
    $('pgSheetBody').scrollTop = 0;
    var foot = $('pgSheetFoot');
    if (foot && mode !== 'work-log') {
      foot.hidden = true;
      foot.innerHTML = '';
    }
    $('pgSheet').classList.add('is-open');
    document.body.classList.add('jg-sheet-open');
    syncVisualViewport();
  }

  function stopSheetVideos() {
    var body = $('pgSheetBody');
    if (!body) return;
    body.querySelectorAll('video').forEach(function (v) {
      try { v.pause(); } catch (e) {}
    });
  }

  function closeSheet() {
    stopSheetVideos();
    if (global.JMGuideWorkLog && typeof JMGuideWorkLog.clearDraft === 'function') {
      JMGuideWorkLog.clearDraft();
    }
    if (global.JMGuideDecision && typeof JMGuideDecision.clearState === 'function') {
      JMGuideDecision.clearState();
    }
    state.sheetMode = '';
    $('pgSheet').classList.remove('is-open');
    document.body.classList.remove('jg-sheet-open');
    var foot = $('pgSheetFoot');
    if (foot) {
      foot.hidden = true;
      foot.innerHTML = '';
    }
    syncVisualViewport();
  }

  function requestCloseSheet() {
    if (global.JMGuideDecision && typeof JMGuideDecision.handleBack === 'function' && JMGuideDecision.handleBack()) {
      return;
    }
    if (global.JMGuideWorkLog && typeof JMGuideWorkLog.handleBack === 'function' && JMGuideWorkLog.handleBack()) {
      return;
    }
    closeSheet();
  }

  function isSheetOpen() {
    return $('pgSheet').classList.contains('is-open');
  }

  function fields() {
    var polys = (state.init && state.init.polygons) || [];
    return polys.filter(function (p) { return p && p.name && !(p.coords && p.coords.length === 1 && p.signFunction); });
  }

  function fieldById(id) {
    return fields().find(function (f) { return String(f.id) === String(id); }) || null;
  }

  function polygonPath(f) {
    return ((f && f.coords) || []).map(function (c) {
      return { lat: Number(c.lat || c.latitude), lng: Number(c.lng || c.longitude) };
    }).filter(function (c) { return isFinite(c.lat) && isFinite(c.lng); });
  }

  function polygonCenter(path) {
    if (!path || !path.length) return null;
    var sumLat = 0;
    var sumLng = 0;
    path.forEach(function (p) { sumLat += p.lat; sumLng += p.lng; });
    return { lat: sumLat / path.length, lng: sumLng / path.length };
  }

  function workRecords() {
    if (global.JMGuideWorkLog && typeof JMGuideWorkLog.records === 'function') {
      return JMGuideWorkLog.records();
    }
    var out = [];
    fields().concat(signs()).forEach(function (f) {
      (f.photos || []).forEach(function (ph) {
        if (!ph) return;
        var d = ph.data || {};
        if (!(ph.type === 'work' || d.workName)) return;
        out.push({
          id: ph.id,
          fieldId: f.id,
          fieldIds: [String(f.id)],
          fieldName: f.name,
          date: d.workDate || ph.date || '',
          ymd: normalizeYmd(d.workDate || ph.date || ''),
          workName: d.workName || '',
          category: d.category || '',
          crop: d.crop || d.cropName || '',
          author: ph.author || '',
          startTime: d.startTime || '',
          endTime: d.endTime || '',
          totalTime: d.totalTime || '',
          materials: d.usedMaterials || '',
          pesticides: Array.isArray(d.usedPesticides) ? d.usedPesticides : [],
          fertilizerName: d.fertilizerName || '',
          fertilizerAmount: d.fertilizerAmount || '',
          fuelName: d.fuelName || '',
          fuelAmount: d.fuelAmount || '',
          comment: d.comment || d.notes || '',
          machines: d.usedMachines || [],
          vehicles: d.usedVehicles || [],
          members: d.workMembers || [],
          urls: ph.urls || [],
          planting: d.plantingRecord || null,
          sowing: d.sowingRecord || d.sowingLink || null,
          raw: ph,
          data: d
        });
      });
    });
    out.sort(function (a, b) { return String(b.ymd || b.date).localeCompare(String(a.ymd || a.date)); });
    return out;
  }

  function cropOnField(field) {
    var recs = (state.cultivation || []).filter(function (r) {
      var d = r.data || r;
      return String(d.fieldName || d.field || '') === String(field.name);
    });
    if (recs.length) {
      var d0 = recs[0].data || recs[0];
      return String(d0.cropName || d0.crop || '');
    }
    var logs = workRecords().filter(function (r) { return r.fieldName === field.name && r.crop; });
    return logs.length ? logs[0].crop : (field.condition || '');
  }

  function allInventoryItems() {
    return ((state.inventory && state.inventory.items) || []).slice();
  }

  function isLowStock(it) {
    var min = Number(it && it.minStock) || 0;
    var stock = Number(it && it.stock) || 0;
    return min > 0 && stock <= min;
  }

  function lowStockItems() {
    return allInventoryItems().filter(isLowStock);
  }

  function machineList() {
    return Object.keys(state.machines || {}).map(function (k) { return state.machines[k]; });
  }

  function vehicleList() {
    return Object.keys(state.vehicles || {}).map(function (k) { return state.vehicles[k]; });
  }

  function latestInspectionFor(machineId) {
    var rows = (state.inspections || []).filter(function (r) {
      return String(r.machineId || '') === String(machineId);
    });
    if (!rows.length) return null;
    rows.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    return rows[0];
  }

  function isDeveloper() {
    var r = String(state.role || '').trim().toLowerCase();
    var rr = String(state.rawRole || '').trim().toLowerCase();
    var lr = '';
    try { lr = String(localStorage.getItem('passionMapUserRawRole') || '').trim().toLowerCase(); } catch (e) {}
    if (rr === 'developer' || lr === 'developer' || r === 'developer' || r === '開発者') return true;
    try {
      if (global.PassionMapSupabaseBridge && typeof PassionMapSupabaseBridge.getSession === 'function') {
        var sess = PassionMapSupabaseBridge.getSession();
        if (sess && String(sess.rawRole || '').trim().toLowerCase() === 'developer') return true;
      }
    } catch (e2) {}
    return false;
  }

  function getOrgCtx() {
    if (global.PassionMapSupabaseBridge && typeof PassionMapSupabaseBridge.getOrgContext === 'function') {
      try {
        var ctx = PassionMapSupabaseBridge.getOrgContext();
        if (ctx) return ctx;
      } catch (e) {}
    }
    var slug = '';
    var name = '';
    try {
      slug = localStorage.getItem('passionMapOrgId') || '';
      name = state.orgName || localStorage.getItem('passionMapOrgName') || '';
    } catch (e2) {}
    return { orgId: '', orgSlug: slug, orgName: name, homeOrgId: '', homeOrgSlug: '', homeOrgName: '', isCrossOrg: false };
  }

  function updateHeaderIdentity() {
    var orgEl = $('pgOrgSub');
    if (orgEl) {
      var ctx = getOrgCtx();
      var name = ctx.orgName || state.orgName || localStorage.getItem('passionMapOrgName') || ctx.orgSlug || '';
      if (name) {
        orgEl.textContent = ctx.isCrossOrg ? ('横断中: ' + name) : name;
        orgEl.classList.toggle('is-cross', !!ctx.isCrossOrg);
        orgEl.hidden = false;
      } else {
        orgEl.classList.remove('is-cross');
        orgEl.hidden = true;
      }
    }
    var meBtn = $('pgMeBtn');
    if (meBtn && state.userName) {
      var initial = String(state.userName).trim().slice(0, 1).toUpperCase();
      meBtn.textContent = initial;
    }
  }

  function updateBell() {
    var n = (state.deliveries || []).length;
    var badge = $('pgBellBadge');
    if (!badge) return;
    if (n > 0) {
      badge.hidden = false;
      badge.textContent = n > 99 ? '99+' : String(n);
    } else {
      badge.hidden = true;
    }
  }

  function syncLoginInstallButton() {
    var btn = $('pgLoginInstallBtn');
    if (!btn) return;
    var pf = (global.JMGuideApkUpdater && typeof JMGuideApkUpdater.getPlatform === 'function')
      ? JMGuideApkUpdater.getPlatform()
      : { mode: 'browser' };
    btn.hidden = (pf.mode === 'jmguide-apk' || pf.mode === 'pwa');
  }

  function renderInstallBanner() {
    syncLoginInstallButton();
    var banner = $('pgInstallBanner');
    if (!banner || !global.JMGuideApkUpdater || typeof JMGuideApkUpdater.getPlatform !== 'function') return;
    try {
      if (localStorage.getItem(INSTALL_BANNER_DISMISS_KEY) === '1') {
        banner.hidden = true;
        return;
      }
    } catch (e) {}
    var pf = JMGuideApkUpdater.getPlatform();
    if (pf.mode !== 'browser') {
      banner.hidden = true;
      return;
    }
    if (pf.os === 'desktop' && !JMGuideApkUpdater.canPromptPwa()) {
      banner.hidden = true;
      return;
    }
    var titleEl = $('pgInstallBannerTitle');
    var descEl = $('pgInstallBannerDesc');
    var btnEl = $('pgInstallBannerBtn');
    if (pf.isIos) {
      if (titleEl) titleEl.textContent = 'ホーム画面に追加できます';
      if (descEl) descEl.textContent = pf.isLineInApp ? 'Safariで開いて「ホーム画面に追加」を選択' : '共有ボタン（□↑）→「ホーム画面に追加」でアプリ化';
      if (btnEl) btnEl.textContent = '手順';
    } else if (pf.isAndroid) {
      if (titleEl) titleEl.textContent = 'JMGuide をアプリとして導入';
      if (descEl) descEl.textContent = 'Android版APKをインストールできます';
      if (btnEl) btnEl.textContent = '導入する';
    } else {
      if (titleEl) titleEl.textContent = 'アプリとしてインストール可能';
      if (descEl) descEl.textContent = 'デスクトップに追加できます';
      if (btnEl) btnEl.textContent = '追加';
    }
    banner.hidden = false;
  }

  function openInstallGuideSheet(activeTab) {
    if (!global.JMGuideApkUpdater || typeof JMGuideApkUpdater.buildInstallGuideHtml !== 'function') {
      toast('導入手順を読み込めませんでした', true);
      return;
    }
    var renderTab = function (tab) {
      openSheet('JMGuide をインストール', JMGuideApkUpdater.buildInstallGuideHtml(tab), 'install');
      var root = $('pgSheetBody').querySelector('[data-jg-guide-root]');
      JMGuideApkUpdater.bindGuideContainer(root, renderTab);
    };
    renderTab(activeTab);
  }

  /* ---------- Auth ---------- */
  function setLoginStatus_(text, isInfo) {
    var errEl = $('pgLoginError');
    if (!errEl) return;
    errEl.textContent = text || '';
    errEl.classList.toggle('is-info', !!isInfo && !!text);
  }

  function clearLoginOrgPicker_() {
    var wrap = $('pgLoginOrgSelectWrap');
    var list = $('pgLoginOrgSelectList');
    if (list) list.innerHTML = '';
    if (wrap) wrap.hidden = true;
  }

  function renderLoginOrgPicker_(orgs, onPick) {
    var wrap = $('pgLoginOrgSelectWrap');
    var list = $('pgLoginOrgSelectList');
    if (!wrap || !list) return;
    if (!Array.isArray(orgs) || !orgs.length) {
      clearLoginOrgPicker_();
      return;
    }
    list.innerHTML = '';
    orgs.forEach(function (o) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pg-org-pick-btn';
      btn.textContent = (o.orgName || o.orgSlug || '') + '（' + (o.roleLabel || o.role || '') + (o.userId ? (' / ' + o.userId) : '') + '）';
      btn.onclick = function () {
        clearLoginOrgPicker_();
        onPick(o);
      };
      list.appendChild(btn);
    });
    wrap.hidden = false;
  }

  function setLoginButtonsBusy_(busy) {
    var gBtn = $('pgGoogleLoginBtn');
    var lBtn = $('pgLineLoginBtn');
    var sBtn = $('pgLoginBtn');
    if (gBtn) gBtn.disabled = !!busy;
    if (lBtn) lBtn.disabled = !!busy;
    if (sBtn) sBtn.disabled = !!busy;
  }

  function getLoginOrgInput_() {
    var inp = $('pgLoginOrg');
    var val = inp ? inp.value.trim() : '';
    if (val) return val;
    if (global.PassionMapOrg && typeof global.PassionMapOrg.getUrlOrgSlug === 'function') {
      return String(global.PassionMapOrg.getUrlOrgSlug() || '').trim();
    }
    return '';
  }

  function normalizeRawRole_(rawRole, uiRole) {
    var r = String(rawRole || '').trim();
    var low = r.toLowerCase();
    if (low === 'developer' || r === '開発者') return 'developer';
    if (low === 'owner' || r === '経営者' || r === 'オーナー') return 'owner';
    if (low === 'admin' || r === '管理者') return 'admin';
    if (low === 'worker' || r === '作業者' || r === '作業員') return 'worker';
    return String(uiRole || '').trim() === '管理者' ? 'admin' : 'worker';
  }

  function applyAuthResult_(result, fallbackId, pw) {
    var userId = result.userId || fallbackId || '';
    var userName = result.name || userId;
    var rawRole = normalizeRawRole_(result.rawRole, result.role);
    var compatRole = (rawRole === 'worker') ? '作業員' : '管理者';
    var orgSlug = String(result.orgSlug || localStorage.getItem('passionMapOrgId') || 'default').trim() || 'default';
    var orgUuid = String(result.orgId || '').trim();
    var orgName = String(result.orgName || localStorage.getItem('passionMapOrgName') || '').trim();
    var isAdmin = rawRole !== 'worker';

    state.userId = userId;
    state.userName = userName;
    state.role = compatRole;
    state.rawRole = rawRole;
    state.orgName = orgName;

    try {
      localStorage.setItem('passionMapUserId', userId);
      localStorage.setItem('passionMapUserPw', pw != null ? String(pw) : '');
      localStorage.setItem('passionMapUserName', userName);
      localStorage.setItem('passionMapUserRole', compatRole);
      localStorage.setItem('passionMapUserRawRole', rawRole);
      if (result.spreadsheetId) localStorage.setItem('spreadsheetId', result.spreadsheetId);
      if (result.location != null) localStorage.setItem('passionMapUserLocation', result.location || '');
      if (global.PassionMapOrg && typeof global.PassionMapOrg.setCurrentOrg === 'function') {
        global.PassionMapOrg.setCurrentOrg(orgSlug, orgUuid, orgName, isAdmin);
      } else {
        localStorage.setItem('passionMapOrgId', orgSlug);
        if (orgUuid) localStorage.setItem('passionMapOrgUuid', orgUuid);
        if (orgName) localStorage.setItem('passionMapOrgName', orgName);
      }
      if (isAdmin) {
        localStorage.setItem('pMapAdminOrgId', orgSlug);
        localStorage.setItem('pMapAdminId', userId);
        localStorage.setItem('pMapAdminPw', pw != null ? String(pw) : '');
        localStorage.setItem('pMapAdminName', userName);
      } else {
        localStorage.removeItem('pMapAdminOrgId');
        localStorage.removeItem('pMapAdminId');
        localStorage.removeItem('pMapAdminPw');
        localStorage.removeItem('pMapAdminName');
      }
    } catch (e) {}

    updateHeaderIdentity();
  }

  async function loginWith(id, pw, orgId) {
    var result = await call('login', { orgId: orgId || localStorage.getItem('passionMapOrgId') || 'default', userId: id, password: pw });
    if (result && result.status === 'select_org' && Array.isArray(result.orgs)) {
      return result;
    }
    if (!result || !result.success) throw new Error((result && result.message) || 'ログインできませんでした');
    applyAuthResult_(result, id, pw);
    return result;
  }

  async function startGoogleLogin_() {
    clearLoginOrgPicker_();
    setLoginStatus_('', false);
    if (!global.PassionMapGoogleAuth || typeof global.PassionMapGoogleAuth.requestAccessToken !== 'function') {
      setLoginStatus_('Google認証モジュールが読み込まれていません', false);
      return;
    }
    setLoginButtonsBusy_(true);
    try {
      var accessToken = await global.PassionMapGoogleAuth.requestAccessToken();
      setLoginStatus_('Googleアカウントを照合しています...', true);
      var orgId = getLoginOrgInput_();
      var data = await call('googleAuth', {
        accessToken: accessToken,
        orgId: orgId,
        strictOrg: !!orgId
      });
      if (data && data.status === 'select_org' && Array.isArray(data.orgs)) {
        renderLoginOrgPicker_(data.orgs, async function (picked) {
          setLoginButtonsBusy_(true);
          setLoginStatus_('農園へログインしています...', true);
          try {
            var res2 = await call('googleAuth', {
              accessToken: accessToken,
              orgId: picked.orgSlug,
              strictOrg: true
            });
            if (!res2 || !res2.success) {
              setLoginStatus_((res2 && res2.message) || 'Googleログインに失敗しました', false);
              return;
            }
            applyAuthResult_(res2, res2.userId || res2.name || '', '');
            try { if (global.PassionMapLoginHistory) global.PassionMapLoginHistory.record('google'); } catch (eHist) {}
            setLoginStatus_('', false);
            await enterApp();
            refreshPortalProfile_();
          } catch (err2) {
            setLoginStatus_((err2 && err2.message) || 'Googleログインに失敗しました', false);
          } finally {
            setLoginButtonsBusy_(false);
          }
        });
        setLoginStatus_(data.message || 'ログインする農園を選択してください', true);
        return;
      }
      if (data && (data.status === 'needs_signup' || data.status === 'needs_invite_signup')) {
        setLoginStatus_(data.message || 'このGoogleアカウントは登録されていません。管理者に招待を依頼してください。', false);
        return;
      }
      if (!data || !data.success) {
        setLoginStatus_((data && data.message) || 'Google認証に失敗しました', false);
        return;
      }
      applyAuthResult_(data, data.userId || data.name || '', '');
      try { if (global.PassionMapLoginHistory) global.PassionMapLoginHistory.record('google'); } catch (eHist) {}
      setLoginStatus_('', false);
      await enterApp();
      refreshPortalProfile_();
    } catch (e) {
      setLoginStatus_((e && e.message) || 'Googleログインに失敗しました', false);
    } finally {
      setLoginButtonsBusy_(false);
    }
  }

  async function completeLineAuth_(cb) {
    if (!cb) return;
    clearLoginOrgPicker_();
    if (cb.error) {
      setLoginStatus_(cb.error, false);
      return;
    }
    setLoginButtonsBusy_(true);
    setLoginStatus_('LINEアカウントを照合しています...', true);
    try {
      var data = await call('lineAuth', {
        code: cb.code,
        redirectUri: cb.redirectUri,
        orgId: cb.orgId || '',
        strictOrg: !!cb.orgId
      });
      if (data && data.status === 'select_org' && Array.isArray(data.orgs)) {
        renderLoginOrgPicker_(data.orgs, async function (picked) {
          setLoginButtonsBusy_(true);
          setLoginStatus_('農園へログインしています...', true);
          try {
            var res2 = await call('lineAuth', {
              lineAccessToken: data.lineAccessToken || '',
              orgId: picked.orgSlug,
              strictOrg: true
            });
            if (!res2 || !res2.success) {
              setLoginStatus_((res2 && res2.message) || 'LINEログインに失敗しました', false);
              return;
            }
            applyAuthResult_(res2, res2.userId || res2.name || '', '');
            try { if (global.PassionMapLoginHistory) global.PassionMapLoginHistory.record('line'); } catch (eHist) {}
            setLoginStatus_('', false);
            await enterApp();
            refreshPortalProfile_();
          } catch (err2) {
            setLoginStatus_((err2 && err2.message) || 'LINEログインに失敗しました', false);
          } finally {
            setLoginButtonsBusy_(false);
          }
        });
        setLoginStatus_(data.message || 'ログインする農園を選択してください', true);
        return;
      }
      if (data && (data.status === 'needs_signup' || data.status === 'needs_invite_signup')) {
        setLoginStatus_(data.message || 'このLINEアカウントは登録されていません。管理者に招待を依頼してください。', false);
        return;
      }
      if (!data || !data.success) {
        setLoginStatus_((data && data.message) || 'LINE認証に失敗しました', false);
        return;
      }
      applyAuthResult_(data, data.userId || data.name || '', '');
      try { if (global.PassionMapLoginHistory) global.PassionMapLoginHistory.record('line'); } catch (eHist) {}
      setLoginStatus_('', false);
      await enterApp();
      refreshPortalProfile_();
    } catch (e) {
      setLoginStatus_((e && e.message) || 'LINEログインに失敗しました', false);
    } finally {
      setLoginButtonsBusy_(false);
    }
  }

  async function startLineLogin_() {
    clearLoginOrgPicker_();
    setLoginStatus_('', false);
    if (!global.PassionMapLineAuth || typeof global.PassionMapLineAuth.startRedirect !== 'function') {
      setLoginStatus_('LINE認証モジュールが読み込まれていません', false);
      return;
    }
    setLoginButtonsBusy_(true);
    try {
      var orgId = getLoginOrgInput_();
      var cb = await global.PassionMapLineAuth.startRedirect({
        fromMode: 'login',
        orgId: orgId,
        returnTo: 'jmguide',
        useNativeBridge: true
      });
      if (cb && (cb.code || cb.error)) {
        await completeLineAuth_(cb);
      }
    } catch (e) {
      setLoginStatus_((e && e.message) || 'LINEログインに失敗しました', false);
    } finally {
      setLoginButtonsBusy_(false);
    }
  }

  function readStoredAuth_() {
    var id = '';
    var pw = '';
    try {
      id = String(localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '').trim();
      pw = String(localStorage.getItem('passionMapUserPw') || localStorage.getItem('pMapAdminPw') || '');
    } catch (e) {}
    return { id: id, pw: pw };
  }

  function hasStoredSupabaseSession_() {
    try {
      if (global.PassionMapSupabaseBridge && typeof PassionMapSupabaseBridge.hasSession === 'function') {
        return !!PassionMapSupabaseBridge.hasSession();
      }
      var raw = localStorage.getItem('passionMapSupabaseSession');
      if (!raw) return false;
      var parsed = JSON.parse(raw);
      return !!(parsed && (parsed.access_token || parsed.refresh_token));
    } catch (e) {
      return false;
    }
  }

  function applyCachedIdentity_() {
    var stored = readStoredAuth_();
    try {
      if (stored.id) state.userId = stored.id;
      state.userName = localStorage.getItem('passionMapUserName') || localStorage.getItem('pMapAdminName') || state.userName || stored.id;
      state.role = localStorage.getItem('passionMapUserRole') || state.role || '作業員';
      state.rawRole = localStorage.getItem('passionMapUserRawRole') || state.rawRole || '';
      state.orgName = localStorage.getItem('passionMapOrgName') || state.orgName || '';
    } catch (e) {}
    if (!state.userId && global.PassionMapSupabaseBridge && typeof PassionMapSupabaseBridge.getSession === 'function') {
      try {
        var sess = PassionMapSupabaseBridge.getSession();
        if (sess && sess.loginId) state.userId = String(sess.loginId);
        if (!state.userName && sess && sess.loginId) state.userName = String(sess.loginId);
      } catch (eSess) {}
    }
    updateHeaderIdentity();
  }

  async function refreshPortalProfile_() {
    if (!(global.PassionMapSupabaseBridge && PassionMapSupabaseBridge.hasSession && PassionMapSupabaseBridge.hasSession())) {
      return;
    }
    try {
      var profile = await call('getMyPortalProfile', {});
      if (!(profile && profile.success)) return;
      state.userId = profile.userId || state.userId;
      state.userName = profile.userName || state.userName;
      state.role = profile.role || state.role;
      state.rawRole = profile.rawRole || state.rawRole;
      state.orgName = profile.orgName || state.orgName;
      try {
        if (profile.userId) localStorage.setItem('passionMapUserId', profile.userId);
        if (profile.userName) localStorage.setItem('passionMapUserName', profile.userName);
        if (profile.role) localStorage.setItem('passionMapUserRole', profile.role);
        if (profile.rawRole) localStorage.setItem('passionMapUserRawRole', profile.rawRole);
        if (profile.orgName) localStorage.setItem('passionMapOrgName', profile.orgName);
      } catch (eStore) {}
      updateHeaderIdentity();
    } catch (eProf) {}
  }

  async function restoreSession() {
    var stored = readStoredAuth_();
    state.orgName = localStorage.getItem('passionMapOrgName') || '';
    state.rawRole = localStorage.getItem('passionMapUserRawRole') || '';

    var sessRes = null;
    if (global.PassionMapSupabaseBridge && typeof PassionMapSupabaseBridge.restoreSession === 'function') {
      try {
        sessRes = await PassionMapSupabaseBridge.restoreSession({ clearOnInvalid: false });
      } catch (eRestore) {
        sessRes = {
          ok: false,
          reason: 'network_error',
          hasStoredToken: hasStoredSupabaseSession_()
        };
      }
    }

    // 既存 Supabase セッションを優先復元（開発者のカンパニー横断切替後のリロードで上書きしないため）
    if (sessRes && sessRes.ok) {
      applyCachedIdentity_();
      return true;
    }

    var restoreUnavailable = !sessRes;
    var networkError = !!(sessRes && sessRes.reason === 'network_error');
    if (networkError && (hasStoredSupabaseSession_() || stored.id)) {
      applyCachedIdentity_();
      return true;
    }
    if (restoreUnavailable && hasStoredSupabaseSession_()) {
      applyCachedIdentity_();
      return true;
    }

    if (stored.id && stored.pw) {
      await loginWith(stored.id, stored.pw, localStorage.getItem('passionMapOrgId') || '');
      return true;
    }
    return false;
  }

  /* ---------- Data Loading (Parallel 2-Stage) ---------- */
  function settledVal(res, fallback) {
    return (res && res.status === 'fulfilled' && res.value != null) ? res.value : fallback;
  }

  async function loadStage1() {
    var results = await Promise.allSettled([
      call('getInitData', { forceRefresh: true }),
      call('getScheduleData', {}),
      call('inventory_getAll', {}),
      call('notifications_getDeliveries', {}),
      loadWeather()
    ]);
    state.init = settledVal(results[0], state.init || {});
    state.schedule = settledVal(results[1], { activeSchedules: [] });
    state.inventory = settledVal(results[2], { items: [] });
    var deliv = settledVal(results[3], []);
    state.deliveries = Array.isArray(deliv) ? deliv : [];
    state.tools = (state.init && state.init.pdl && state.init.pdl.tools) || [];
    if (global.JMGuideWorkLog && typeof JMGuideWorkLog.loadRecords === 'function') {
      try { await JMGuideWorkLog.loadRecords(true); } catch (eLog) {}
    }
    if (typeof syncNativeCadGlobals_ === 'function') syncNativeCadGlobals_();
    updateBell();
    refreshMapHud();
  }

  async function loadStage2() {
    var results = await Promise.allSettled([
      call('machine_loadAll', {}),
      call('vehicle_loadAll', {}),
      call('getSowingRecordsForPhoto', { limit: 120 }),
      call('getCultivationBundle', { withSchedules: false }),
      call('getManualList', {}),
      call('findHub_getBundle', { includeAssets: true }),
      call('machine_loadInspectionRecords', { limit: 80 })
    ]);
    var mac = settledVal(results[0], {});
    state.machines = mac.machines || {};
    var veh = settledVal(results[1], {});
    state.vehicles = veh.vehicles || {};
    var sow = settledVal(results[2], {});
    state.sowing = sow.records || [];
    var cult = settledVal(results[3], {});
    state.cultivation = cult.records || ((state.init && state.init.pdl && state.init.pdl.cultivationRecords) || []);
    var man = settledVal(results[4], {});
    state.manuals = man.manuals || [];
    var fh = settledVal(results[5], {});
    state.findTrackers = fh.trackers || [];
    state.findCategories = fh.categories || [];
    state.findInUse = fh.findInUse === true || (state.findTrackers || []).some(function (t) {
      return t && t.archived !== true;
    });
    if (global.FindHubMarkerHelper && typeof global.FindHubMarkerHelper.setCategories === 'function') {
      global.FindHubMarkerHelper.setCategories(state.findCategories);
    }
    var insp = settledVal(results[6], {});
    var inspRows = Array.isArray(insp) ? insp : (insp.records || []);
    state.inspections = inspRows;
    state.inspectionsLoaded = true;
    state.stage2Done = true;
  }

  async function loadCore() {
    await loadStage1();
    await loadStage2();
  }

  async function refreshAll() {
    if (state.syncing) return;
    state.syncing = true;
    var btn = $('pgSyncBtn');
    if (btn) btn.classList.add('is-spinning');
    try {
      await loadStage1();
      await loadStage2();
      if (!isSheetOpen()) {
        if (state.tab === 'map') renderMap();
        else renderCurrentTab();
      }
      toast('最新データに更新しました');
    } catch (e) {
      toast('更新に失敗しました', true);
    } finally {
      state.syncing = false;
      if (btn) btn.classList.remove('is-spinning');
    }
  }

  function firstCoord() {
    var list = fields();
    for (var i = 0; i < list.length; i++) {
      var c = list[i].coords && list[i].coords[0];
      if (c && (c.lat || c.latitude) && (c.lng || c.longitude)) {
        return { lat: Number(c.lat || c.latitude), lng: Number(c.lng || c.longitude) };
      }
    }
    return { lat: 35.68, lng: 139.76 };
  }

  async function loadWeather() {
    var pos = firstCoord();
    if (navigator.geolocation) {
      try {
        pos = await new Promise(function (resolve) {
          navigator.geolocation.getCurrentPosition(
            function (p) { resolve({ lat: p.coords.latitude, lng: p.coords.longitude }); },
            function () { resolve(pos); },
            { timeout: 3500, maximumAge: 300000 }
          );
        });
      } catch (e) {}
    }
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + pos.lat + '&longitude=' + pos.lng +
      '&current=temperature_2m,weather_code,wind_speed_10m' +
      '&hourly=temperature_2m,precipitation,precipitation_probability,weather_code' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum' +
      '&forecast_days=2&wind_speed_unit=ms&timezone=Asia%2FTokyo';
    var res = await fetch(url);
    var data = await res.json();
    var cur = (data && data.current) || {};
    var daily = (data && data.daily) || {};
    var hourly = (data && data.hourly) || {};
    var hTimes = Array.isArray(hourly.time) ? hourly.time : [];
    var hTemps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
    var hPrecips = Array.isArray(hourly.precipitation) ? hourly.precipitation : [];
    var hPops = Array.isArray(hourly.precipitation_probability) ? hourly.precipitation_probability : [];
    var hCodes = Array.isArray(hourly.weather_code) ? hourly.weather_code : [];

    var curHourPrefix = cur.time ? String(cur.time).slice(0, 13) : '';
    var startIdx = -1;
    var i;
    if (curHourPrefix) {
      for (i = 0; i < hTimes.length; i++) {
        if (String(hTimes[i] || '').slice(0, 13) === curHourPrefix) {
          startIdx = i;
          break;
        }
      }
    }
    if (startIdx < 0) {
      var now = new Date();
      var pad2 = function (v) { return (v < 10 ? '0' : '') + v; };
      var localPrefix = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()) + 'T' + pad2(now.getHours());
      for (i = 0; i < hTimes.length; i++) {
        if (String(hTimes[i] || '').slice(0, 13) === localPrefix) {
          startIdx = i;
          break;
        }
      }
    }
    if (startIdx < 0) startIdx = 0;
    if (hTimes.length >= 24 && startIdx + 24 > hTimes.length) {
      startIdx = hTimes.length - 24;
    }

    var todayDateStr = cur.time ? String(cur.time).slice(0, 10) : (hTimes[startIdx] ? String(hTimes[startIdx]).slice(0, 10) : '');
    var series = [];
    var precipSum = 0;
    var endIdx = Math.min(hTimes.length, startIdx + 24);
    for (i = startIdx; i < endIdx; i++) {
      var tStr = String(hTimes[i] || '');
      var dateStr = tStr.slice(0, 10);
      var hourVal = Number(tStr.slice(11, 13));
      if (!isFinite(hourVal)) hourVal = (i - startIdx) % 24;
      var rawTemp = hTemps[i];
      var tempNum = (rawTemp != null && rawTemp !== '' && isFinite(Number(rawTemp))) ? Math.round(Number(rawTemp) * 10) / 10 : null;
      var rawPrecip = hPrecips[i];
      var precipNum = (rawPrecip != null && rawPrecip !== '' && isFinite(Number(rawPrecip)) && Number(rawPrecip) > 0)
        ? Math.round(Number(rawPrecip) * 10) / 10
        : 0;
      var rawPop = hPops[i];
      var popNum = (rawPop != null && rawPop !== '' && isFinite(Number(rawPop))) ? Math.round(Number(rawPop)) : null;
      var rawCode = hCodes[i];
      var codeNum = (rawCode != null && rawCode !== '' && isFinite(Number(rawCode))) ? Number(rawCode) : null;
      precipSum += precipNum;
      series.push({
        time: tStr,
        date: dateStr,
        hour: hourVal,
        isTomorrow: !!(todayDateStr && dateStr && dateStr > todayDateStr),
        temp: tempNum,
        precip: precipNum,
        pop: popNum,
        code: codeNum
      });
    }
    var precip24h = Math.round(precipSum * 10) / 10;

    state.weather = {
      temp: cur.temperature_2m,
      wind: cur.wind_speed_10m,
      code: cur.weather_code,
      label: WEATHER_LABEL[cur.weather_code] || '天気',
      max: Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max[0] : null,
      min: Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min[0] : null,
      pop: Array.isArray(daily.precipitation_probability_max) ? daily.precipitation_probability_max[0] : null,
      hourly: series,
      precip24h: precip24h
    };
    state.weatherHourIdx = -1;
  }

  function weatherIconSvg(code) {
    var c = Number(code);
    if (c >= 51) return SVG.rain;
    if (c === 3 || c === 45 || c === 48) return SVG.cloud;
    return SVG.sun;
  }

  function weatherAdvice(w) {
    if (!w || w.temp == null) return { text: '取得中', cls: '' };
    var code = Number(w.code);
    var wind = Number(w.wind) || 0;
    var pop = Number(w.pop) || 0;
    if (code >= 95) return { text: '雷雨警戒', cls: 'is-warn' };
    if (code >= 61 || code >= 80) return { text: '雨天・滑り注意', cls: 'is-rain' };
    if (wind >= 6) return { text: '強風・散布注意', cls: 'is-warn' };
    if (pop >= 60) return { text: '傘・雨具推奨', cls: 'is-rain' };
    if (Number(w.temp) >= 31) return { text: '熱中症注意', cls: 'is-warn' };
    return { text: '作業日和', cls: '' };
  }

  function buildSmoothTempPath(pts, minY, maxY) {
    if (!Array.isArray(pts) || pts.length < 2) return '';
    var fmt = function (v) { return (Math.round(v * 100) / 100).toString(); };
    var clampY = function (y) { return Math.max(minY, Math.min(maxY, y)); };
    if (pts.length === 2) {
      return 'M ' + fmt(pts[0].x) + ' ' + fmt(clampY(pts[0].y)) +
        ' L ' + fmt(pts[1].x) + ' ' + fmt(clampY(pts[1].y));
    }
    var d = 'M ' + fmt(pts[0].x) + ' ' + fmt(clampY(pts[0].y));
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[i > 0 ? i - 1 : 0];
      var p1 = pts[i];
      var p2 = pts[i + 1];
      var p3 = pts[i + 2 < pts.length ? i + 2 : pts.length - 1];
      var cp1x = p1.x + (p2.x - p0.x) / 6;
      var cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
      var cp2x = p2.x - (p3.x - p1.x) / 6;
      var cp2y = clampY(p2.y - (p3.y - p1.y) / 6);
      d += ' C ' + fmt(cp1x) + ' ' + fmt(cp1y) + ', ' + fmt(cp2x) + ' ' + fmt(cp2y) + ', ' +
        fmt(p2.x) + ' ' + fmt(clampY(p2.y));
    }
    return d;
  }

  function renderWeatherChartInnerHtml(w) {
    var series = (w && Array.isArray(w.hourly)) ? w.hourly : [];
    if (series.length < 2) {
      if (w && w.temp != null) {
        return '<div class="pg-wchart-empty">時間別データを取得できませんでした</div>';
      }
      return '<div class="pg-wchart-empty">気温・降水量を読み込み中…</div>';
    }

    var rawMinT = Infinity;
    var rawMaxT = -Infinity;
    var rawMaxP = 0;
    var maxTIdx = -1;
    var minTIdx = -1;
    var maxPIdx = -1;
    var precipSum = 0;
    var i;
    for (i = 0; i < series.length; i++) {
      var item = series[i];
      if (item.temp != null && isFinite(item.temp)) {
        if (item.temp < rawMinT) { rawMinT = item.temp; minTIdx = i; }
        if (item.temp > rawMaxT) { rawMaxT = item.temp; maxTIdx = i; }
      }
      var pVal = (item.precip != null && isFinite(item.precip) && item.precip > 0) ? item.precip : 0;
      precipSum += pVal;
      if (pVal > rawMaxP) { rawMaxP = pVal; maxPIdx = i; }
    }
    if (!isFinite(rawMinT) || !isFinite(rawMaxT)) {
      return '<div class="pg-wchart-empty">時間別データを取得できませんでした</div>';
    }

    var precip24h = (w.precip24h != null && isFinite(w.precip24h)) ? Number(w.precip24h) : (Math.round(precipSum * 10) / 10);

    var W = 320;
    var H = 128;
    var padL = 30;
    var padR = 32;
    var padT = 18;
    var padB = 22;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;
    var baseY = padT + plotH;
    var n = series.length;
    var step = plotW / n;
    var xAt = function (idx) { return padL + step * (idx + 0.5); };
    var barW = Math.max(4, Math.min(8, step * 0.62));
    var fmt = function (v) { return (Math.round(v * 100) / 100).toString(); };

    var tLow = Math.floor(rawMinT - 1);
    var tHigh = Math.ceil(rawMaxT + 1);
    while (tHigh - tLow < 4) {
      tHigh += 1;
      if (tHigh - tLow < 4) tLow -= 1;
    }
    if ((tHigh - tLow) % 2 !== 0) tHigh += 1;
    var tMid = (tLow + tHigh) / 2;
    var yTemp = function (v) {
      return padT + (1 - (v - tLow) / (tHigh - tLow)) * plotH;
    };

    var pMax = rawMaxP <= 2 ? 2
      : rawMaxP <= 4 ? 4
      : rawMaxP <= 10 ? 10
      : rawMaxP <= 20 ? 20
      : Math.ceil(rawMaxP / 10) * 10;
    var pMid = pMax / 2;

    var selIdx = (state.weatherHourIdx >= 0 && state.weatherHourIdx < n) ? state.weatherHourIdx : -1;

    var headHtml = '<div class="pg-wchart-head">';
    if (selIdx >= 0) {
      var sp = series[selIdx];
      var dayLabel = selIdx === 0 ? '現在' : (sp.isTomorrow ? ('明日 ' + sp.hour + '時') : ('今日 ' + sp.hour + '時'));
      var tText = (sp.temp != null && isFinite(sp.temp)) ? (sp.temp.toFixed(1) + '℃') : '--';
      var pText = (sp.precip != null && isFinite(sp.precip) ? sp.precip : 0).toFixed(1) + 'mm';
      var popText = (sp.pop != null && isFinite(sp.pop)) ? (' <span class="pg-wchart-pop">(降水' + sp.pop + '%)</span>') : '';
      headHtml += '<div class="pg-wchart-focus">' +
        '<b>' + esc(dayLabel) + '</b>' +
        '<span class="is-temp">' + esc(tText) + '</span>' +
        '<span class="is-rain">' + esc(pText) + '</span>' +
        popText +
        '</div>' +
        '<button type="button" class="pg-wchart-clear" data-whour-clear="1" aria-label="選択を解除">×</button>';
    } else {
      headHtml += '<div class="pg-wchart-title-wrap">' +
        '<span class="pg-wchart-title">24時間 気温・降水量</span>' +
        '<span class="pg-wchart-sum' + (precip24h > 0 ? ' has-rain' : '') + '">' +
        (precip24h > 0 ? ('計 ' + precip24h.toFixed(1) + 'mm') : '降水なし') +
        '</span></div>' +
        '<div class="pg-wchart-legend">' +
        '<span class="pg-wchart-leg"><i class="is-temp"></i>気温</span>' +
        '<span class="pg-wchart-leg"><i class="is-rain"></i>降水量</span>' +
        '</div>';
    }
    headHtml += '</div>';

    var svg = '<svg class="pg-wchart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="24時間の気温と降水量の推移グラフ">';
    svg += '<defs>' +
      '<linearGradient id="pgWchartTempFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" style="stop-color:var(--wchart-temp);stop-opacity:0.28"/>' +
      '<stop offset="100%" style="stop-color:var(--wchart-temp);stop-opacity:0.01"/>' +
      '</linearGradient>' +
      '<linearGradient id="pgWchartRainFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" style="stop-color:var(--wchart-rain);stop-opacity:0.9"/>' +
      '<stop offset="100%" style="stop-color:var(--wchart-rain);stop-opacity:0.35"/>' +
      '</linearGradient>' +
      '</defs>';

    // Horizontal gridlines
    var midY = padT + plotH / 2;
    svg += '<line class="pg-wchart-grid is-dash" x1="' + padL + '" y1="' + padT + '" x2="' + (padL + plotW) + '" y2="' + padT + '"/>';
    svg += '<line class="pg-wchart-grid is-dash" x1="' + padL + '" y1="' + fmt(midY) + '" x2="' + (padL + plotW) + '" y2="' + fmt(midY) + '"/>';
    svg += '<line class="pg-wchart-grid" x1="' + padL + '" y1="' + baseY + '" x2="' + (padL + plotW) + '" y2="' + baseY + '"/>';

    // Midnight boundary
    for (i = 1; i < n; i++) {
      if (series[i].hour === 0) {
        var mx = padL + step * i;
        svg += '<line class="pg-wchart-midnight" x1="' + fmt(mx) + '" y1="' + padT + '" x2="' + fmt(mx) + '" y2="' + baseY + '"/>';
        var labelX = Math.min(padL + plotW - 18, mx + 3);
        svg += '<text class="pg-wchart-daytag" x="' + fmt(labelX) + '" y="' + (padT + 9) + '">明日</text>';
        break;
      }
    }

    // Left Y-axis (temperature)
    svg += '<text class="pg-wchart-axis" x="' + (padL - 5) + '" y="' + (padT + 3) + '" text-anchor="end">' + tHigh + '°</text>';
    svg += '<text class="pg-wchart-axis" x="' + (padL - 5) + '" y="' + fmt(midY + 3) + '" text-anchor="end">' + tMid + '°</text>';
    svg += '<text class="pg-wchart-axis" x="' + (padL - 5) + '" y="' + (baseY + 3) + '" text-anchor="end">' + tLow + '°</text>';

    // Right Y-axis (precipitation)
    svg += '<text class="pg-wchart-axis is-rain" x="' + (padL + plotW + 5) + '" y="' + (padT + 3) + '" text-anchor="start">' + pMax + 'mm</text>';
    svg += '<text class="pg-wchart-axis is-rain" x="' + (padL + plotW + 5) + '" y="' + fmt(midY + 3) + '" text-anchor="start">' + pMid + '</text>';
    svg += '<text class="pg-wchart-axis is-rain" x="' + (padL + plotW + 5) + '" y="' + (baseY + 3) + '" text-anchor="start">0</text>';

    // Precipitation bars
    var barHeights = [];
    for (i = 0; i < n; i++) {
      var p = (series[i].precip != null && isFinite(series[i].precip) && series[i].precip > 0) ? series[i].precip : 0;
      var bh = p > 0 ? Math.max(2.5, Math.min(plotH, (p / pMax) * plotH)) : 0;
      barHeights.push(bh);
      if (bh > 0) {
        var bx = xAt(i) - barW / 2;
        var by = baseY - bh;
        svg += '<rect class="pg-wchart-bar' + (i === selIdx ? ' is-selected' : '') + '" x="' + fmt(bx) + '" y="' + fmt(by) + '" width="' + fmt(barW) + '" height="' + fmt(bh) + '" rx="2"/>';
      }
    }

    // Peak precipitation callout
    if (selIdx < 0 && rawMaxP >= 0.5 && maxPIdx >= 0) {
      var pkX = Math.max(padL + 14, Math.min(padL + plotW - 14, xAt(maxPIdx)));
      var pkY = Math.max(12, Math.min(baseY - 6, baseY - barHeights[maxPIdx] - 3));
      svg += '<text class="pg-wchart-val is-rain" x="' + fmt(pkX) + '" y="' + fmt(pkY) + '" text-anchor="middle">' + rawMaxP.toFixed(1) + 'mm</text>';
    }

    // Temperature points, smooth area and line
    var tempPts = [];
    var ptByIdx = {};
    for (i = 0; i < n; i++) {
      if (series[i].temp != null && isFinite(series[i].temp)) {
        var pt = { idx: i, x: xAt(i), y: yTemp(series[i].temp), val: series[i].temp };
        tempPts.push(pt);
        ptByIdx[i] = pt;
      }
    }
    if (tempPts.length >= 2) {
      var linePath = buildSmoothTempPath(tempPts, padT, baseY);
      var firstPt = tempPts[0];
      var lastPt = tempPts[tempPts.length - 1];
      var areaPath = linePath + ' L ' + fmt(lastPt.x) + ' ' + baseY + ' L ' + fmt(firstPt.x) + ' ' + baseY + ' Z';
      svg += '<path d="' + areaPath + '" fill="url(#pgWchartTempFill)"/>';
      svg += '<path class="pg-wchart-line" d="' + linePath + '"/>';
    }

    // Selected vertical guide line
    if (selIdx >= 0) {
      var gx = xAt(selIdx);
      svg += '<line class="pg-wchart-guide" x1="' + fmt(gx) + '" y1="' + padT + '" x2="' + fmt(gx) + '" y2="' + baseY + '"/>';
    }

    // Key temperature callouts (max / min) when nothing is selected
    if (selIdx < 0) {
      var clampLblX = function (x) { return Math.max(padL + 12, Math.min(padL + plotW - 12, x)); };
      if (maxTIdx >= 0 && ptByIdx[maxTIdx]) {
        var mp = ptByIdx[maxTIdx];
        if (maxTIdx !== 0) {
          svg += '<circle class="pg-wchart-dot-sub" cx="' + fmt(mp.x) + '" cy="' + fmt(mp.y) + '" r="2.3"/>';
        }
        var maxLblY = Math.max(12, Math.min(baseY - 4, mp.y - 6));
        svg += '<text class="pg-wchart-val is-temp" x="' + fmt(clampLblX(mp.x)) + '" y="' + fmt(maxLblY) + '" text-anchor="middle">' + Math.round(mp.val) + '°</text>';
      }
      if (minTIdx >= 0 && minTIdx !== maxTIdx && ptByIdx[minTIdx]) {
        var lp = ptByIdx[minTIdx];
        if (minTIdx !== 0) {
          svg += '<circle class="pg-wchart-dot-sub" cx="' + fmt(lp.x) + '" cy="' + fmt(lp.y) + '" r="2.3"/>';
        }
        var minLblY = Math.max(12, Math.min(baseY - 4, lp.y + 11));
        if (minLblY > baseY - 2) minLblY = Math.max(12, lp.y - 6);
        svg += '<text class="pg-wchart-val is-temp" x="' + fmt(clampLblX(lp.x)) + '" y="' + fmt(minLblY) + '" text-anchor="middle">' + Math.round(lp.val) + '°</text>';
      }
    }

    // Active dot (selected slot or current hour)
    var activeIdx = selIdx >= 0 ? selIdx : 0;
    var activePt = ptByIdx[activeIdx];
    if (activePt) {
      svg += '<circle class="pg-wchart-dot-halo" cx="' + fmt(activePt.x) + '" cy="' + fmt(activePt.y) + '" r="5.5"/>';
      svg += '<circle class="pg-wchart-dot" cx="' + fmt(activePt.x) + '" cy="' + fmt(activePt.y) + '" r="3.2"/>';
    }

    // X-axis labels
    var xLabelY = H - 5;
    for (i = 0; i < n; i++) {
      var isTick = (i === 0) || (i % 4 === 0) || (i === n - 1 && (n - 1) - 20 >= 3);
      if (!isTick) continue;
      var lbl = i === 0 ? '今' : (series[i].hour + '時');
      var cls = 'pg-wchart-axis' + (i === 0 ? ' is-now' : '') + (i === selIdx ? ' is-selected' : '');
      svg += '<text class="' + cls + '" x="' + fmt(xAt(i)) + '" y="' + xLabelY + '" text-anchor="middle">' + esc(lbl) + '</text>';
    }

    // Transparent full-height tap hit targets
    for (i = 0; i < n; i++) {
      var hx = padL + step * i;
      svg += '<rect class="pg-wchart-hit" data-whour="' + i + '" x="' + fmt(hx) + '" y="0" width="' + fmt(step) + '" height="' + H + '" fill="transparent"/>';
    }

    svg += '</svg>';
    return headHtml + svg;
  }

  function refreshWeatherChartBox() {
    var box = $('pgWeatherChartBox');
    if (box) box.innerHTML = renderWeatherChartInnerHtml(state.weather);
  }

  function pendingSchedules(mode) {
    var list = ((state.schedule && state.schedule.activeSchedules) || []).filter(function (item) {
      return !item.compDate && !item.isCompleted;
    });
    if (mode === 'mine') {
      var name = String(state.userName || '').toLowerCase();
      var mine = list.filter(function (item) {
        var person = String(item.person || '').toLowerCase();
        var taskMatch = Array.isArray(item.taskUsers) && item.taskUsers.some(function (u) {
          var v = (typeof u === 'string') ? u : ((u && (u.userName || u.userId)) || '');
          return String(v).toLowerCase().indexOf(name) >= 0;
        });
        return !name || person.indexOf(name) >= 0 || taskMatch;
      });
      list = mine;
    }
    list.sort(function (a, b) {
      return String(a.schedDateYmd || a.date || '').localeCompare(String(b.schedDateYmd || b.date || ''));
    });
    return list;
  }

  function searchBarHtml(id, value, placeholder) {
    return '<div class="pg-search-wrap">' + SVG.search +
      '<input class="pg-search" id="' + id + '" type="search" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '">' +
      (value ? '<button type="button" class="pg-search-clear" data-clear-search="' + id + '" aria-label="検索をクリア">×</button>' : '') +
      '</div>';
  }

  function renderSkeletonHome() {
    $('pgMain').innerHTML =
      '<div class="pg-skel pg-skel-hero"></div>' +
      '<div class="pg-skel pg-skel-row"></div>' +
      '<div class="pg-skel pg-skel-card"></div>' +
      '<div class="pg-skel pg-skel-card"></div>';
  }

  /* ---------- HOME ---------- */
  function renderHome() {
    var w = state.weather || {};
    var adv = weatherAdvice(w);
    var mineList = pendingSchedules('mine');
    var allList = pendingSchedules('all');
    var tasks = (state.homeTaskMode === 'mine' ? mineList : allList).slice(0, 8);
    var lows = lowStockItems();
    var recent7 = workRecords().filter(function (r) {
      var d = dayDiffFromToday(r.ymd || r.date);
      return d !== null && d >= -7 && d <= 0;
    }).length;

    var html = '<div class="pg-view">';
    html += '<div class="pg-greet"><div>';
    html += '<div class="pg-greet-date">' + esc(todayLabel()) + '</div>';
    html += '<h1 class="pg-greet-name">' + esc(greetingText()) + '、' + esc(state.userName || 'スタッフ') + 'さん</h1>';
    html += '</div></div>';

    // Weather Hero
    html += '<section class="pg-weather-hero">';
    html += '<div class="pg-weather-top"><div class="pg-weather-main">';
    html += '<div class="pg-weather-ico">' + weatherIconSvg(w.code) + '</div>';
    html += '<div><div class="pg-weather-temp">' + (w.temp != null ? esc(Math.round(w.temp * 10) / 10) + '℃' : '--') + '</div>';
    html += '<div class="pg-weather-cond">' + esc(w.label || '天気取得中') + '</div></div></div>';
    html += '<span class="pg-weather-advice ' + adv.cls + '">' + esc(adv.text) + '</span></div>';
    html += '<div class="pg-weather-stats">';
    html += '<div class="pg-wstat"><span>最高 / 最低</span><b>' + (w.max != null ? Math.round(w.max) + '°' : '--') + ' / ' + (w.min != null ? Math.round(w.min) + '°' : '--') + '</b></div>';
    html += '<div class="pg-wstat"><span>風速</span><b>' + (w.wind != null ? esc(w.wind) + ' m/s' : '--') + '</b></div>';
    html += '<div class="pg-wstat"><span>降水確率</span><b>' + (w.pop != null ? esc(w.pop) + '%' : '--') + '</b></div>';
    html += '</div>';
    html += '<div class="pg-weather-chart" id="pgWeatherChartBox">' + renderWeatherChartInnerHtml(w) + '</div>';
    html += '</section>';

    // Quick Actions
    html += '<section class="pg-quick-grid" aria-label="クイック操作">';
    html += '<button type="button" class="pg-quick-btn" data-qa="log"><span class="pg-quick-ico">' + SVG.log + '</span>作業記録</button>';
    html += '<button type="button" class="pg-quick-btn" data-qa="stock"><span class="pg-quick-ico is-amber">' + SVG.box + '</span>在庫入出庫</button>';
    html += '<button type="button" class="pg-quick-btn" data-qa="garage"><span class="pg-quick-ico is-blue">' + SVG.wrench + '</span>農機点検</button>';
    html += '<button type="button" class="pg-quick-btn" data-qa="cal"><span class="pg-quick-ico is-purple">' + SVG.cal + '</span>予定追加</button>';
    html += '</section>';

    // Low Stock Alert
    if (lows.length) {
      html += '<button type="button" class="pg-alert-strip" data-goto-low="1">';
      html += '<span style="font-size:18px;">⚠️</span>';
      html += '<div>在庫が少なめな品目が ' + lows.length + ' 件あります<small>' +
        esc(lows.slice(0, 2).map(function (it) { return it.name; }).join('、')) +
        (lows.length > 2 ? ' ほか' : '') + '</small></div>';
      html += '<span class="pg-alert-arrow">›</span></button>';
    }

    // Tasks
    html += '<section class="pg-card">';
    html += '<div class="pg-card-head"><h2>直近のやること</h2>';
    html += '<div class="pg-row" style="gap:4px;">';
    html += '<button type="button" class="pg-chip is-mini' + (state.homeTaskMode === 'mine' ? ' is-on' : '') + '" data-hometask="mine">自分 ' + mineList.length + '</button>';
    html += '<button type="button" class="pg-chip is-mini' + (state.homeTaskMode === 'all' ? ' is-on' : '') + '" data-hometask="all">全体 ' + allList.length + '</button>';
    html += '</div></div>';
    html += '<div class="pg-list">';
    if (!tasks.length) {
      html += '<div class="pg-empty">' + (state.homeTaskMode === 'mine' ? 'あなたの担当予定はありません' : '直近の予定はありません') + '</div>';
    }
    tasks.forEach(function (t) {
      var idx = allList.indexOf(t);
      var dStr = t.schedDateYmd || t.schedDate || t.date || '';
      html += '<button type="button" class="pg-item" data-task-idx="' + idx + '">';
      html += '<div class="pg-grow"><div class="pg-item-title-row"><b>' + esc(t.workName || t.work || '予定') + '</b>' + relativeDateBadge(dStr) + '</div>';
      html += '<small>' + esc(dStr) + (t.fieldName ? (' ／ ' + esc(t.fieldName)) : '') + (t.person ? (' ／ 担当: ' + esc(t.person)) : '') + '</small></div>';
      html += '<span class="pg-item-chev">›</span></button>';
    });
    html += '</div></section>';

    html += '<section class="pg-cp-card"><div class="pg-cp-card-head">';
    html += '<span class="pg-une3d-ico" aria-hidden="true">🌱</span>';
    html += '<span><b>栽培計画</b><small>シンプル・通常・多品目（圃場別）で作成</small></span></div>';
    html += '<div class="pg-cp-card-actions">';
    html += '<button type="button" class="pg-btn" data-home="cp-plan">計画を立てる</button>';
    html += '<button type="button" class="pg-btn ghost" data-home="cp-list">計画一覧</button>';
    html += '</div></section>';

    html += '<button type="button" class="pg-une3d-card" data-home="une3d">';
    html += '<span class="pg-une3d-ico" aria-hidden="true">🧊</span>';
    html += '<span><b>3D混植シミュレーター</b><small>畝の栽培計画を立てる</small></span>';
    html += '<span class="pg-une3d-arrow">›</span></button>';

    // Shortcut Grid
    html += '<section class="pg-home-links">';
    html += '<button type="button" class="pg-home-tile" data-home="manual"><div class="pg-ht-top"><span class="pg-ht-title">📖 マニュアル</span><span class="pg-ht-count">' + state.manuals.length + '</span></div><small>作業手順・注意事項</small></button>';
    html += '<button type="button" class="pg-home-tile" data-home="report"><div class="pg-ht-top"><span class="pg-ht-title">📊 レポート</span></div><small>収支・収量・コスト</small></button>';
    html += '<button type="button" class="pg-home-tile" data-home="calendar"><div class="pg-ht-top"><span class="pg-ht-title">📅 カレンダー</span><span class="pg-ht-count">' + allList.length + '</span></div><small>予定の確認・追加</small></button>';
    html += '<button type="button" class="pg-home-tile" data-home="log"><div class="pg-ht-top"><span class="pg-ht-title">📝 作業ログ</span><span class="pg-ht-count">' + recent7 + '</span></div><small>直近7日の記録数</small></button>';
    html += '</section>';

    // AI Decision (Gemini Decision 2)
    html += '<section class="pg-cp-card pg-dec-home-card">';
    html += '<div class="pg-cp-card-head">';
    html += '<span><b>AI 自動判定</b><small>写真から病害虫・収穫適期・等級・生育を判定</small></span></div>';
    html += '<div class="pg-cp-card-actions">';
    html += '<button type="button" class="pg-btn" data-home="decision-judge">📷 自動判定</button>';
    html += '<button type="button" class="pg-btn ghost" data-home="decision-history">履歴を見る</button>';
    html += '</div></section>';
    html += '</div>';

    $('pgMain').innerHTML = html;
  }

  /* ---------- LOG ---------- */
  function renderLog() {
    var html = '<div class="pg-view"><section class="pg-card">';
    html += '<div class="pg-card-head"><h2>作業ログ</h2>';
    html += '<button type="button" class="pg-btn sm" id="pgNewLogBtn">' + (state.logSubTab === 'sow' ? '＋ 播種登録' : '＋ 記録する') + '</button></div>';
    html += searchBarHtml('pgLogSearch', state.logQuery, '作業・作物・圃場・農機で検索');

    html += '<div class="pg-row" style="margin-bottom:10px;">';
    html += '<select class="pg-select" id="pgLogFieldFilter" style="padding:8px 10px;font-size:16px;">';
    html += '<option value="">すべての圃場</option>' + fieldOptions(state.logFilterField) + '</select>';
    if (state.logFilterField) {
      html += '<button type="button" class="pg-chip" id="pgClearLogFilter">解除</button>';
    }
    html += '</div>';

    html += '<div class="pg-chiprow">';
    html += '<button type="button" class="pg-chip' + (state.logSubTab === 'work' ? ' is-on' : '') + '" data-logtab="work">作業</button>';
    html += '<button type="button" class="pg-chip' + (state.logSubTab === 'sow' ? ' is-on' : '') + '" data-logtab="sow">育苗・播種</button>';
    html += '<button type="button" class="pg-chip' + (state.logSubTab === 'plant' ? ' is-on' : '') + '" data-logtab="plant">定植・生産</button>';
    html += '</div>';

    html += '<div class="pg-list" id="pgLogList">' + renderLogBodyHtml() + '</div>';
    html += '</section></div>';
    $('pgMain').innerHTML = html;
  }

  function renderLogBodyHtml() {
    if (state.logSubTab === 'sow') return renderSowItems();
    if (state.logSubTab === 'plant') return renderPlantItems();
    var recs = workRecords();
    var q = state.logQuery.trim().toLowerCase();
    if (state.logFilterField) {
      recs = recs.filter(function (r) {
        if (String(r.fieldId) === String(state.logFilterField) || r.fieldName === state.logFilterField) return true;
        return Array.isArray(r.fieldIds) && r.fieldIds.map(String).indexOf(String(state.logFilterField)) >= 0;
      });
    }
    if (q) {
      recs = recs.filter(function (r) {
        var pest = (r.pesticides || []).map(function (p) { return p.name || ''; }).join(' ');
        var hay = (global.JMGuideWorkLog && JMGuideWorkLog.searchHay)
          ? JMGuideWorkLog.searchHay(r)
          : [r.workName, r.fieldName, r.crop, r.author, r.materials, r.comment, pest].join(' ').toLowerCase();
        return hay.indexOf(q) >= 0;
      });
    }
    return renderWorkLogItems(recs);
  }

  function renderWorkLogItems(recs) {
    if (global.JMGuideWorkLog && typeof JMGuideWorkLog.renderListHtml === 'function') {
      return JMGuideWorkLog.renderListHtml(recs);
    }
    if (!recs.length) return '<div class="pg-empty">該当する記録はありません</div>';
    var html = '';
    var lastDate = '';
    recs.slice(0, 100).forEach(function (r) {
      var groupKey = r.ymd || String(r.date || '日付未設定').slice(0, 10);
      if (groupKey !== lastDate) {
        lastDate = groupKey;
        html += '<div class="pg-date-head">' + esc(groupKey) + '</div>';
      }
      var tags = [];
      if (r.crop) tags.push('<span class="pg-tag">🌱 ' + esc(r.crop) + '</span>');
      (r.pesticides || []).forEach(function (p) {
        if (p && p.name) tags.push('<span class="pg-tag">' + esc(p.name) + (p.amount ? (' ' + esc(p.amount) + esc(p.unit || '')) : '') + '</span>');
      });
      if (r.materials) {
        String(r.materials).replace(/【使用資材】/g, '').split(/[\n・]/).map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 3).forEach(function (m) {
          tags.push('<span class="pg-tag">' + esc(m) + '</span>');
        });
      }
      html += '<button type="button" class="pg-item" data-logid="' + esc(r.id) + '" data-field="' + esc(r.fieldId) + '">';
      html += '<div class="pg-grow"><div class="pg-item-title-row">';
      html += '<span class="pg-pill ' + workPillClass(r.workName) + '">' + esc(r.workName || '作業') + '</span>';
      html += '<b>' + esc(r.fieldName) + '</b></div>';
      html += '<small>' + esc(r.author || '記録者未設定') + (r.comment ? (' ／ ' + esc(String(r.comment).slice(0, 48))) : '') + '</small>';
      if (tags.length) html += '<div class="pg-tag-list">' + tags.join('') + '</div>';
      html += '</div><span class="pg-item-chev">›</span></button>';
    });
    return html;
  }

  function renderSowItems() {
    var q = state.logQuery.trim().toLowerCase();
    var list = (state.sowing || []).filter(function (r) {
      if (!q) return true;
      return [r.cropName, r.variety, r.tag, r.nurseryName, r.sowingDate].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    var html = '';
    if (!list.length) html += '<div class="pg-empty">播種記録はまだありません</div>';
    list.forEach(function (r) {
      html += '<div class="pg-item"><div class="pg-grow">';
      html += '<div class="pg-item-title-row"><span class="pg-pill is-green">播種</span><b>' + esc(r.cropName || r.tag || '作物') + '</b></div>';
      html += '<small>播種日 ' + esc(r.sowingDate || '-') +
        (r.variety ? (' ／ ' + esc(r.variety)) : '') +
        (r.nurseryName ? (' ／ ' + esc(r.nurseryName)) : '') +
        (r.trays != null ? (' ／ ' + esc(r.trays) + '枚') : '') + '</small>';
      html += '</div></div>';
    });
    html += '<button type="button" class="pg-btn" id="pgNewSowBtn">＋ 播種を登録</button>';
    return html;
  }

  function renderPlantItems() {
    var recs = state.cultivation || [];
    if (!recs.length) {
      recs = workRecords().filter(function (r) { return /定植/.test(r.workName); }).map(function (r) {
        return { data: { cropName: r.crop, fieldName: r.fieldName, plantingDate: r.date } };
      });
    }
    var q = state.logQuery.trim().toLowerCase();
    recs = recs.filter(function (r) {
      if (!q) return true;
      var d = r.data || r;
      return [d.cropName, d.crop, d.fieldName, d.field, d.plantingDate].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    if (!recs.length) return '<div class="pg-empty">定植からの生産記録はまだありません</div>';
    return recs.map(function (r) {
      var d = r.data || r;
      return '<div class="pg-item"><div class="pg-grow">' +
        '<div class="pg-item-title-row"><span class="pg-pill is-green">定植</span><b>' + esc(d.cropName || d.crop || '作物') + ' ／ ' + esc(d.fieldName || d.field || '') + '</b></div>' +
        '<small>定植日 ' + esc(d.plantingDate || d.plantDate || d.teishokuDate || '-') +
        (d.sowingDate ? (' ／ 播種日 ' + esc(d.sowingDate)) : '') + '</small></div></div>';
    }).join('');
  }

  /* ---------- MAP ---------- */
  var MAP_CROP_PALETTE = ['#4CAF50', '#2196F3', '#FF9800', '#E91E63', '#00BCD4', '#8BC34A', '#795548', '#3F51B5', '#9C27B0', '#F44336'];
  var MAP_STATUS_PALETTE = ['#4CAF50', '#2196F3', '#FF9800', '#E91E63', '#00BCD4', '#8BC34A', '#795548', '#3F51B5', '#9C27B0', '#009688'];

  function signs() {
    var polys = (state.init && state.init.polygons) || [];
    return polys.filter(function (p) {
      return p && p.name && p.coords && p.coords.length === 1 && p.signFunction;
    });
  }

  function restoreMapColorMode() {
    try {
      state.mapColorMode = localStorage.getItem('workerFieldColorMode') === 'status' ? 'status' : 'crop';
    } catch (e) {
      state.mapColorMode = state.mapColorMode === 'status' ? 'status' : 'crop';
    }
  }

  function currentCropFromPhotos(photos) {
    if (!photos || !photos.length) return null;
    var sorted = photos.slice().sort(function (a, b) {
      var da = normalizeYmd((a && a.data && a.data.workDate) || (a && a.date) || '');
      var db = normalizeYmd((b && b.data && b.data.workDate) || (b && b.date) || '');
      return String(db).localeCompare(String(da));
    });
    for (var i = 0; i < sorted.length; i++) {
      var ph = sorted[i];
      var work = ph && ph.data && ph.data.workName;
      if (!work) continue;
      if (String(work).indexOf('定植') >= 0) return ph.data.crop || ph.data.cropName || '不明な作物';
      if (String(work).indexOf('チッパー') >= 0 || String(work).indexOf('畝つぶし') >= 0) return null;
    }
    return null;
  }

  function getMapCropColor(cropName) {
    if (!cropName) return '#8D6E63';
    if (state.mapCropColors[cropName]) return state.mapCropColors[cropName];
    var masterList = (state.init && state.init.pdl && state.init.pdl.crops) || [];
    var master = masterList.find(function (c) {
      return c && String(c.name || '').trim() === String(cropName).trim();
    });
    if (master && master.color) {
      var hex = String(master.color).trim();
      if (hex) {
        state.mapCropColors[cropName] = hex;
        return hex;
      }
    }
    var color = MAP_CROP_PALETTE[state.mapCropColorIdx % MAP_CROP_PALETTE.length];
    state.mapCropColors[cropName] = color;
    state.mapCropColorIdx += 1;
    return color;
  }

  function getMapStatusColor(statusStr) {
    var s = String(statusStr || '').trim();
    if (!s || s.indexOf('未使用') >= 0) return '#9E9E9E';
    if (state.mapStatusColors[s]) return state.mapStatusColors[s];
    var color = MAP_STATUS_PALETTE[state.mapStatusColorIdx % MAP_STATUS_PALETTE.length];
    state.mapStatusColors[s] = color;
    state.mapStatusColorIdx += 1;
    return color;
  }

  function fieldBaseColor(field) {
    var statusStr = String((field && field.status) || '').trim();
    if (statusStr === '未使用（返却）' || statusStr === '未使用' || statusStr.indexOf('未使用') >= 0) return '#9E9E9E';
    if (state.mapColorMode === 'status') return getMapStatusColor(statusStr);
    return getMapCropColor(currentCropFromPhotos(field && field.photos));
  }

  function mapWeatherHudHtml() {
    var w = state.weather || {};
    var temp = w.temp != null ? (Math.round(w.temp * 10) / 10) + '℃' : '--℃';
    var wind = w.wind != null ? w.wind + 'm/s' : '--m/s';
    var pop = w.pop != null ? w.pop + '%' : '--%';
    return '<button type="button" class="pg-map-hud" id="pgMapWeatherHud" title="天気（タップで詳細）">' +
      '<span>🌡️</span><small>気温</small><span>' + esc(temp) + '</span>' +
      '<span>💨</span><small>風</small><span>' + esc(wind) + '</span>' +
      '<span>☔</span><small>降水</small><span>' + esc(pop) + '</span>' +
      '</button>';
  }

  function refreshMapHud() {
    var hud = $('pgMapWeatherHud');
    if (!hud) return;
    var wrap = document.createElement('div');
    wrap.innerHTML = mapWeatherHudHtml();
    if (wrap.firstChild) hud.replaceWith(wrap.firstChild);
  }

  var mapInitTimer = 0;

  function jmguideRainRadarIsOn() {
    var btn = document.getElementById('btnRainRadar');
    if (btn) return btn.classList.contains('is-radar-active');
    var bar = document.getElementById('mainMapRainRadarBar');
    return !!(bar && bar.style.display === 'block');
  }

  function jmguideFieldPolygonsForRadar() {
    var result = [];
    Object.keys(state.mapPolygons || {}).forEach(function (id) {
      var entry = state.mapPolygons[id];
      if (!entry || !entry.path || entry.path.length < 3) return;
      result.push({
        name: String((entry.field && entry.field.name) || '圃場'),
        path: entry.path.map(function (p) {
          return { lat: Number(p.lat), lng: Number(p.lng) };
        })
      });
    });
    return result;
  }

  function syncJmguideRainChrome() {
    var btn = document.getElementById('btnRainRadar');
    var on = btn ? btn.classList.contains('is-radar-active') : !!state.mapRainOn;
    if (btn) state.mapRainOn = on;
    var wrap = document.querySelector('.pg-map-wrap');
    if (wrap) wrap.classList.toggle('is-radar', on);
    if (btn) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    document.body.classList.toggle('jg-radar-on', on && state.tab === 'map');
    if (!on) return;
    var bar = document.getElementById('mainMapRainRadarBar');
    if (!bar) return;
    var h = bar.getBoundingClientRect().height;
    if (h > 48) {
      document.documentElement.style.setProperty('--pg-radar-lift', Math.ceil(h + 16) + 'px');
    }
  }

  function suspendJmguideRainRadar() {
    var wasOn = !!state.mapRainOn || jmguideRainRadarIsOn();
    if (wasOn && state.map && typeof global.toggleMainMapRainRadar === 'function') {
      global.toggleMainMapRainRadar(false);
    }
    state.mapRainOn = wasOn;
    state.map = null;
    document.body.classList.remove('jg-radar-on');
  }

  function restoreJmguideRainRadar() {
    if (!state.mapRainOn || typeof global.toggleMainMapRainRadar !== 'function') {
      syncJmguideRainChrome();
      return;
    }
    global.toggleMainMapRainRadar(true);
    syncJmguideRainChrome();
  }

  function renderMap() {
    restoreMapColorMode();
    state.map = null;
    var rainOn = !!state.mapRainOn;
    var findCount = visibleFindTrackers().length;
    var html = '<div class="pg-map-wrap' + (state.mapSelected ? ' has-card' : '') + (rainOn ? ' is-radar' : '') + '">';
    html += '<div id="pgMap"></div>';
    html += '<div class="pg-map-panel">';
    html += '<div class="pg-map-row">';
    html += '<div class="pg-map-search pg-map-search--field">';
    html += '<input type="text" id="pgMapSearch" placeholder="🔍 圃場・看板を検索..." value="' + esc(state.mapQuery) + '" autocomplete="off">';
    html += '<div class="pg-map-suggest" id="pgMapSuggestions"></div>';
    html += '</div>';
    html += '<div class="pg-map-search pg-map-search--addr">';
    html += '<input type="text" id="pgMapAddrSearch" placeholder="🌍 住所・短縮URL..." autocomplete="off">';
    html += '</div>';
    html += '</div>';
    html += '<div class="pg-map-chips">';
    html += '<button type="button" class="pg-map-chip is-rain' + (rainOn ? ' is-radar-active' : '') + '" id="btnRainRadar" title="雨雲レーダー" aria-pressed="' + (rainOn ? 'true' : 'false') + '"><span aria-hidden="true">🌧️</span><span>雨雲</span></button>';
    if (state.findInUse) {
      html += '<button type="button" class="pg-map-chip is-find' + (state.mapShowFind ? ' is-on' : '') + '" id="pgMapFindBtn"><span>📡</span><span>Find</span>';
      html += '<span class="pg-map-find-badge" id="pgMapFindBadge"' + (findCount ? '' : ' hidden') + '>' + findCount + '</span></button>';
    }
    html += '<button type="button" class="pg-map-chip is-type' + (state.mapType === 'hybrid' ? ' is-on' : '') + '" id="pgMapTypeBtn">' + (state.mapType === 'hybrid' ? '航空写真' : '地図') + '</button>';
    html += '</div>';
    html += mapWeatherHudHtml();
    html += '</div>';
    html += '<div class="pg-map-fabs">';
    html += '<button type="button" class="pg-map-fab is-view" id="btnToggleViewpoint" title="視野地点">🔭</button>';
    html += '<button type="button" class="pg-map-fab is-gps" id="pgMapGpsBtn" title="現在地">📍</button>';
    html += '</div>';
    html += '<div class="pg-map-legend" id="pgMapLegend"></div>';
    html += '<div id="pgMapCardHost"></div>';
    html += '</div>';

    $('pgMain').innerHTML = html;
    clearTimeout(mapInitTimer);
    mapInitTimer = setTimeout(initMap, 30);
  }

  function fieldLabelText(field, path) {
    var name = String((field && field.name) || '').trim();
    var areaNum = parseFloat(field && field.area);
    if (!(areaNum > 0) && path && path.length >= 3 && global.google && google.maps && google.maps.geometry) {
      try {
        var sqm = google.maps.geometry.spherical.computeArea(path.map(function (p) {
          return new google.maps.LatLng(p.lat, p.lng);
        }));
        if (sqm > 0) areaNum = Math.round((sqm / 100) * 10) / 10;
      } catch (e) {}
    }
    if (isFinite(areaNum) && areaNum > 0) {
      var rounded = Math.round(areaNum * 10) / 10;
      return name ? (name + ' / ' + rounded + 'a') : (rounded + 'a');
    }
    return name;
  }

  function viewpointBlocksMapTap(e) {
    var vp = global.ViewpointPicker;
    if (!vp) return false;
    if (typeof vp.wasJustHandled === 'function' && vp.wasJustHandled()) return true;
    if (typeof vp.isOpen === 'function' && vp.isOpen()) {
      var ll = e && e.latLng;
      if (ll && typeof vp.handleEmptyTapAt === 'function') {
        var lat = typeof ll.lat === 'function' ? ll.lat() : ll.lat;
        var lng = typeof ll.lng === 'function' ? ll.lng() : ll.lng;
        vp.handleEmptyTapAt(lat, lng);
      }
      return true;
    }
    return false;
  }

  function updateMapMarkerVisibility() {
    if (!state.map) return;
    var zoom = state.map.getZoom();
    if (zoom == null) zoom = 0;
    var far = 15;
    var close = 17;
    if (typeof global.syncLocationPinGlowScale_ === 'function') global.syncLocationPinGlowScale_(state.map);
    var SG = global.SignGroup;
    var expandedPid = SG && typeof SG.getExpandedParentId === 'function' ? SG.getExpandedParentId() : null;
    var selectedId = (state.mapSelected && state.mapSelected.type === 'sign' && state.mapSelected.sign)
      ? String(state.mapSelected.sign.id) : '';
    (state.mapLabelMarkers || []).forEach(function (m) { m.setVisible(zoom >= 16); });
    Object.keys(state.mapSignRecords || {}).forEach(function (id) {
      var p = state.mapSignRecords[id];
      if (!p || !p.marker) return;
      var isLoc = typeof global.isLocationPinSign_ === 'function' && global.isLocationPinSign_(p.signFunction);
      var isPlace = typeof global.isPlacePinSign_ === 'function' && global.isPlacePinSign_(p.signFunction);
      if (isLoc) {
        if (typeof global.refreshLocationPinMarker_ === 'function') global.refreshLocationPinMarker_(p.marker, p.name, zoom);
        else p.marker.setVisible(true);
        return;
      }
      if (isPlace) {
        if (typeof global.refreshPlacePinMarker_ === 'function') global.refreshPlacePinMarker_(p.marker, p.name, zoom, p.signFunction, p.color, p.placeKind);
        else p.marker.setVisible(true);
        return;
      }
      var isChild = SG && typeof SG.isChildSign === 'function' && SG.isChildSign(p, state.mapSignRecords);
      var isParent = SG && typeof SG.isParentSign === 'function' && SG.isParentSign(p, state.mapSignRecords);
      var isExpandedChild = SG && typeof SG.isChildOfExpanded === 'function' && SG.isChildOfExpanded(p, state.mapSignRecords);
      var isSelected = String(id) === selectedId;
      if (isChild) {
        var showChild = ((isExpandedChild || isSelected) && zoom >= far) || zoom >= 20;
        p.marker.setVisible(!!showChild);
        if (!showChild) return;
        p.marker.setZIndex(isSelected ? 9999 : 850);
        if (SG && typeof SG.buildSignMarkerIcon === 'function') {
          p.marker.setIcon(SG.buildSignMarkerIcon(p, { isExpandedChild: true, isSelected: isSelected, polys: state.mapSignRecords }));
        }
        if (SG && typeof SG.buildSignLabelConfig === 'function') {
          var childLabel = SG.buildSignLabelConfig(p, { isExpandedChild: true, polys: state.mapSignRecords });
          if (isSelected) childLabel.className = (childLabel.className || 'signboard-label') + ' selected';
          p.marker.setLabel(childLabel);
        }
        return;
      }
      if (isParent) {
        var isExp = String(id) === String(expandedPid);
        p.marker.setVisible(zoom >= far);
        p.marker.setZIndex(900);
        if (SG && typeof SG.buildSignMarkerIcon === 'function') {
          p.marker.setIcon(SG.buildSignMarkerIcon(p, { isParent: true, isExpandedParent: isExp, isSelected: isSelected, polys: state.mapSignRecords }));
        }
        if (zoom < close && !isExp && !isSelected) {
          p.marker.setLabel(null);
        } else if (SG && typeof SG.buildSignLabelConfig === 'function') {
          var parentLabel = SG.buildSignLabelConfig(p, { isParent: true, isExpandedParent: isExp, polys: state.mapSignRecords });
          if (isSelected) parentLabel.className = (parentLabel.className || 'signboard-label') + ' selected';
          p.marker.setLabel(parentLabel);
        }
        return;
      }
      p.marker.setVisible(zoom >= far);
      if (SG && typeof SG.buildSignMarkerIcon === 'function') {
        p.marker.setIcon(SG.buildSignMarkerIcon(p, { isSelected: isSelected, polys: state.mapSignRecords }));
      }
      if (zoom < close && !isSelected) {
        p.marker.setLabel(null);
      } else {
        p.marker.setLabel({
          text: p.name || '',
          color: '#333',
          fontSize: '12px',
          fontWeight: 'bold',
          className: 'signboard-label' + (isSelected ? ' selected' : '')
        });
      }
    });
  }
  global.updateMarkersVisibility = updateMapMarkerVisibility;

  function onSignMarkerClick(p, e) {
    if (viewpointBlocksMapTap(e)) return;
    var SG = global.SignGroup;
    var isLoc = typeof global.isLocationPinSign_ === 'function' && global.isLocationPinSign_(p.signFunction);
    var isPlace = typeof global.isPlacePinSign_ === 'function' && global.isPlacePinSign_(p.signFunction);
    if (SG && !isLoc && !isPlace) {
      var sid = String(p.id);
      if (typeof SG.isParentSign === 'function' && SG.isParentSign(p, state.mapSignRecords)) {
        if (String(SG.getExpandedParentId() || '') !== sid) {
          SG.expand(sid, state.map, state.mapSignRecords, updateMapMarkerVisibility);
          return;
        }
      } else if (!(typeof SG.isChildSign === 'function' && SG.isChildSign(p, state.mapSignRecords)) && SG.getExpandedParentId && SG.getExpandedParentId()) {
        SG.collapse(state.map, state.mapSignRecords, updateMapMarkerVisibility);
      }
    }
    var c = (p.coords && p.coords[0]) || {};
    selectMapSign(p.sign || p, Number(c.lat != null ? c.lat : p.lat), Number(c.lng != null ? c.lng : p.lng));
  }

  function renderSignMarkers() {
    (state.mapSignMarkers || []).forEach(function (m) { m.setMap(null); });
    state.mapSignMarkers = [];
    state.mapSignRecords = {};
    if (global.SignGroup) {
      try { global.SignGroup.expandedParentId = null; } catch (eSg) {}
      if (typeof global.SignGroup.clearConnectorLines === 'function') global.SignGroup.clearConnectorLines();
    }
    if (!state.map) return false;
    var added = false;
    var zoom = state.map.getZoom() || 0;
    signs().forEach(function (s) {
      var c = s.coords[0] || {};
      var lat = Number(c.lat || c.latitude);
      var lng = Number(c.lng || c.longitude);
      if (!isFinite(lat) || !isFinite(lng)) return;
      var signFn = s.signFunction || '一般看板';
      var isLoc = typeof global.isLocationPinSign_ === 'function' && global.isLocationPinSign_(signFn);
      var isPlace = typeof global.isPlacePinSign_ === 'function' && global.isPlacePinSign_(signFn);
      var rec = {
        id: String(s.id),
        name: s.name || '',
        color: s.color || '🪧',
        signFunction: signFn,
        parentSignId: s.parentSignId || '',
        placeKind: s.placeKind || '',
        isMarker: true,
        coords: s.coords,
        lat: lat,
        lng: lng,
        sign: s
      };
      var marker = new google.maps.Marker({
        map: state.map,
        position: { lat: lat, lng: lng },
        title: rec.name,
        clickable: true,
        visible: isLoc || isPlace || zoom >= 15,
        zIndex: isLoc ? 1200 : (isPlace ? 1100 : 2)
      });
      rec.marker = marker;
      marker.addListener('click', function (ev) { onSignMarkerClick(rec, ev); });
      if (isLoc && typeof global.attachLocationPinGlow_ === 'function') global.attachLocationPinGlow_(marker);
      state.mapSignRecords[rec.id] = rec;
      state.mapSignMarkers.push(marker);
      if (state.mapBounds) state.mapBounds.extend({ lat: lat, lng: lng });
      added = true;
    });
    return added;
  }

  function showViewpointToast(name, curIdx, total, locName) {
    var toastEl = document.getElementById('viewpointToast');
    var textEl = document.getElementById('viewpointToastText');
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'viewpointToast';
      toastEl.innerHTML = '<span aria-hidden="true">🔭</span><span id="viewpointToastText"></span>';
      document.body.appendChild(toastEl);
      textEl = document.getElementById('viewpointToastText');
    }
    if (textEl) {
      textEl.textContent = (locName ? ('[' + locName + '] ') : '') + (name || '視野地点') + ' (' + curIdx + '/' + total + ')';
    }
    toastEl.classList.add('is-on');
    clearTimeout(showViewpointToast._t);
    showViewpointToast._t = setTimeout(function () { toastEl.classList.remove('is-on'); }, 2500);
  }

  function collectViewpointsFromCache() {
    var fromInit = state.init && state.init.pdl && state.init.pdl.viewpoints;
    if (Array.isArray(fromInit) && fromInit.length) return fromInit.slice();
    if (global.pdlViewpoints && global.pdlViewpoints.length) return global.pdlViewpoints.slice();
    try {
      var cached = JSON.parse(localStorage.getItem('passionMapViewpointsCache') || '[]');
      if (Array.isArray(cached) && cached.length) return cached;
    } catch (e) {}
    var cacheKeys = ['passionMapInitData', 'pMapAdminInitData'];
    for (var i = 0; i < cacheKeys.length; i++) {
      try {
        var init = JSON.parse(localStorage.getItem(cacheKeys[i]) || '{}');
        if (init && init.pdl && Array.isArray(init.pdl.viewpoints) && init.pdl.viewpoints.length) {
          return init.pdl.viewpoints;
        }
      } catch (e2) {}
    }
    return [];
  }

  function currentUserBaseLocation() {
    var loc = '';
    try { loc = String(localStorage.getItem('passionMapUserLocation') || '').trim(); } catch (e) {}
    if (loc) return loc;
    var members = (state.init && state.init.pdl && state.init.pdl.userLocations) || [];
    var uid = '';
    var uname = String(state.userName || '').trim();
    try {
      uid = String(localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '').trim();
      if (!uname) uname = String(localStorage.getItem('passionMapUserName') || '').trim();
    } catch (e2) {}
    var hit = members.find(function (u) {
      if (!u) return false;
      var uId = String(u.userId || '').trim();
      var uName = String(u.userName || '').trim();
      return (uid && (uId === uid || uName === uid)) || (uname && (uName === uname || uId === uname));
    });
    if (hit && String(hit.location || '').trim()) {
      loc = String(hit.location).trim();
      try { localStorage.setItem('passionMapUserLocation', loc); } catch (e3) {}
    }
    return loc;
  }

  function filterViewpointsForUser(allVps, trimmedUserLoc) {
    var target = [];
    if (trimmedUserLoc) {
      var tokens = String(trimmedUserLoc).split(/[・,、\/｜|]+/).map(function (s) { return String(s || '').trim(); }).filter(Boolean);
      target = allVps.filter(function (v) {
        var vLoc = String((v && v.location) || '').trim();
        return vLoc === trimmedUserLoc || tokens.indexOf(vLoc) >= 0;
      });
      if (!target.length && tokens.length) {
        target = allVps.filter(function (v) {
          var vLoc = String((v && v.location) || '').trim();
          if (!vLoc) return false;
          return tokens.some(function (ul) { return vLoc.indexOf(ul) >= 0 || ul.indexOf(vLoc) >= 0; });
        });
      }
      if (!target.length) target = allVps.filter(function (v) { return !String((v && v.location) || '').trim(); });
    }
    if (!target.length && !trimmedUserLoc) target = allVps.slice();
    return target;
  }

  function tellNoViewpoints(loc, hasAny) {
    if (loc && hasAny) {
      toast('所属拠点「' + loc + '」の視野地点はまだ登録されていません。管理者画面（⚙️ マスタ ＞ 🔭 視野地点）で拠点を「' + loc + '」にして地点を登録してください。', true);
    } else {
      toast('視野地点がまだ登録されていません。管理者画面の「⚙️ マスタ」＞「🔭 視野地点」から登録してください。', true);
    }
  }

  function openViewpointPicker(targetMap, targetVps, opts) {
    opts = opts || {};
    var vp = global.ViewpointPicker;
    if (vp && typeof vp.open === 'function') {
      vp.open(targetMap, targetVps, {
        allowEmptyTap: true,
        emptyTapAction: 'zoom',
        emptyTapZoom: 17,
        onSelect: function (picked, idx, validList) {
          state.viewpointIndex = idx;
          showViewpointToast(picked && picked.name, idx + 1, (validList || targetVps).length, picked && picked.location);
          if (typeof opts.onSelect === 'function') opts.onSelect(picked, idx, validList);
        }
      });
      return;
    }
    if (!targetVps.length) {
      tellNoViewpoints(currentUserBaseLocation(), false);
      return;
    }
    state.viewpointIndex = ((state.viewpointIndex != null ? state.viewpointIndex : -1) + 1) % targetVps.length;
    var target = targetVps[state.viewpointIndex];
    var lat = Number(target.lat);
    var lng = Number(target.lng);
    var zoom = Number(target.zoom) || 16;
    if (!isFinite(lat) || !isFinite(lng)) {
      toast('視野地点の座標が不正です', true);
      return;
    }
    targetMap.setCenter({ lat: lat, lng: lng });
    targetMap.setZoom(zoom);
    showViewpointToast(target.name, state.viewpointIndex + 1, targetVps.length, target.location);
    if (typeof opts.onSelect === 'function') opts.onSelect(target, state.viewpointIndex, targetVps);
  }

  function cycleJmguideViewpointForMap(targetMap, opts) {
    opts = opts || {};
    if (!targetMap) {
      toast('地図が準備できていません', true);
      return;
    }
    var vp = global.ViewpointPicker;
    if (vp && typeof vp.isOpen === 'function' && vp.isOpen()) {
      vp.close({ restoreView: true });
      return;
    }
    var loc = currentUserBaseLocation();
    var allVps = collectViewpointsFromCache();
    if ((!allVps || !allVps.length) && !state.viewpointFetchTried) {
      state.viewpointFetchTried = true;
      var btn = opts.buttonEl || $('btnToggleViewpoint');
      if (btn) btn.disabled = true;
      call('getViewpoints', {}).then(function (res) {
        if (btn) btn.disabled = false;
        var list = [];
        if (res && Array.isArray(res.viewpoints)) list = res.viewpoints;
        else if (res && res.pdl && Array.isArray(res.pdl.viewpoints)) list = res.pdl.viewpoints;
        if (list.length) {
          global.pdlViewpoints = list;
          try { localStorage.setItem('passionMapViewpointsCache', JSON.stringify(list)); } catch (e) {}
        }
        cycleJmguideViewpointForMap(targetMap, opts);
      }).catch(function () {
        if (btn) btn.disabled = false;
        cycleJmguideViewpointForMap(targetMap, opts);
      });
      return;
    }
    state.viewpointFetchTried = false;
    var target = filterViewpointsForUser(allVps || [], loc);
    if (vp && typeof vp.open === 'function') {
      openViewpointPicker(targetMap, target, opts);
      return;
    }
    if (!target.length) {
      tellNoViewpoints(loc, !!(allVps && allVps.length));
      return;
    }
    openViewpointPicker(targetMap, target, opts);
  }

  function cycleJmguideViewpoint() {
    cycleJmguideViewpointForMap(state.map, { buttonEl: $('btnToggleViewpoint') });
  }

  function createFieldPolygon(map, f, onClick) {
    var path = polygonPath(f);
    if (path.length < 3) return null;
    var color = fieldBaseColor(f);
    var poly = new google.maps.Polygon({
      paths: path,
      map: map,
      strokeColor: color,
      fillColor: color,
      fillOpacity: 0.5,
      strokeOpacity: 1,
      strokeWeight: 3,
      zIndex: 1
    });
    if (typeof onClick === 'function') {
      poly.addListener('click', function (ev) { onClick(f, ev); });
    }
    return { poly: poly, field: f, path: path };
  }

  function initMap() {
    if (state.tab !== 'map') return;
    var el = $('pgMap');
    if (!el) return;
    if (!global.google || !google.maps) {
      el.innerHTML = '<div class="pg-empty" style="padding-top:120px;color:#333;">地図を読み込めませんでした。<br>通信状況を確認して再読み込みしてください。</div>';
      return;
    }
    var center = firstCoord();
    state.map = new google.maps.Map(el, {
      center: center,
      zoom: 15,
      maxZoom: 45,
      mapTypeId: state.mapType,
      gestureHandling: 'greedy',
      mapTypeControl: false,
      fullscreenControl: false,
      streetViewControl: true,
      rotateControl: false,
      cameraControl: true,
      zoomControl: false,
      styles: [{ featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] }]
    });
    state.mapPolygons = {};
    state.mapFindMarkers = [];
    state.mapLabelMarkers = [];
    state.mapSignMarkers = [];
    state.mapUserMarker = null;
    state.mapBounds = new google.maps.LatLngBounds();
    var has = false;

    fields().forEach(function (f) {
      var item = createFieldPolygon(state.map, f, function (field, ev) {
        if (viewpointBlocksMapTap(ev)) return;
        selectMapField(field.id);
      });
      if (!item) return;
      var path = item.path;
      state.mapPolygons[String(f.id)] = item;
      path.forEach(function (p) { state.mapBounds.extend(p); has = true; });
      var mid = polygonCenter(path);
      if (mid) {
        var label = new google.maps.Marker({
          map: state.map,
          position: mid,
          clickable: true,
          visible: false,
          zIndex: 2,
          label: {
            text: fieldLabelText(f, path),
            color: '#fff',
            fontSize: '14px',
            fontWeight: 'bold',
            className: 'polygon-label'
          },
          icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 }
        });
        label.addListener('click', function (ev) {
          if (viewpointBlocksMapTap(ev)) return;
          selectMapField(f.id);
        });
        state.mapLabelMarkers.push(label);
      }
    });

    var hasSign = renderSignMarkers();
    var hasFind = renderFindMarkers();
    if (has || hasSign || hasFind) state.map.fitBounds(state.mapBounds);
    state.map.addListener('zoom_changed', updateMapMarkerVisibility);
    state.map.addListener('click', hideMapSuggestions);
    updateMapMarkerVisibility();
    updateMapLegend();
    if (state.mapSelected) renderMapCard();
    restoreJmguideRainRadar();
  }

  function syncFindMapChip_() {
    var chips = document.querySelector('.pg-map-chips');
    if (!chips) return;
    var btn = $('pgMapFindBtn');
    if (state.findInUse) {
      if (btn) return;
      var findCount = visibleFindTrackers().length;
      var html = '<button type="button" class="pg-map-chip is-find' + (state.mapShowFind ? ' is-on' : '') + '" id="pgMapFindBtn"><span>📡</span><span>Find</span>';
      html += '<span class="pg-map-find-badge" id="pgMapFindBadge"' + (findCount ? '' : ' hidden') + '>' + findCount + '</span></button>';
      var typeBtn = $('pgMapTypeBtn');
      if (typeBtn) typeBtn.insertAdjacentHTML('beforebegin', html);
      else chips.insertAdjacentHTML('beforeend', html);
      return;
    }
    if (btn) btn.remove();
  }

  function visibleFindTrackers() {
    var list = state.findTrackers || [];
    var helper = global.FindHubMarkerHelper;
    if (helper && typeof helper.isVisibleTracker === 'function') {
      return list.filter(function (t) { return helper.isVisibleTracker(t); });
    }
    return list.filter(function (t) {
      if (!t || t.archived || t.enabled === false) return false;
      var lat = Number(t.lat != null ? t.lat : t.latitude);
      var lng = Number(t.lng != null ? t.lng : t.longitude);
      return isFinite(lat) && isFinite(lng);
    });
  }

  function isSelectedFindTracker(t) {
    var s = state.mapSelected;
    if (!s || s.type !== 'find' || !s.tracker || !t) return false;
    if (s.tracker.id != null && t.id != null) return String(s.tracker.id) === String(t.id);
    return s.tracker === t;
  }

  function syncFindMarkerSelection() {
    var helper = global.FindHubMarkerHelper;
    if (!helper || typeof helper.buildMarkerVisual !== 'function') return;
    (state.mapFindMarkers || []).forEach(function (marker) {
      var t = marker && marker._fhTracker;
      if (!t) return;
      var vis = helper.buildMarkerVisual(t, isSelectedFindTracker(t));
      try { marker.setIcon(vis.icon); } catch (e) {}
      try { marker.setLabel(vis.label); } catch (e) {}
      try { marker.setOpacity(vis.opacity); } catch (e) {}
      try { marker.setZIndex(vis.zIndex); } catch (e) {}
    });
  }

  function renderFindMarkers() {
    (state.mapFindMarkers || []).forEach(function (m) { m.setMap(null); });
    state.mapFindMarkers = [];
    if (!state.map || !state.mapShowFind || !state.findInUse) return false;
    var helper = global.FindHubMarkerHelper;
    if (helper && typeof helper.setCategories === 'function' && Array.isArray(state.findCategories)) {
      helper.setCategories(state.findCategories);
    }
    var added = false;
    visibleFindTrackers().forEach(function (t) {
      var lat = Number(t.lat != null ? t.lat : t.latitude);
      var lng = Number(t.lng != null ? t.lng : t.longitude);
      if (!isFinite(lat) || !isFinite(lng)) return;
      var opts = {
        map: state.map,
        position: { lat: lat, lng: lng },
        title: t.name || t.trackerName || 'Find'
      };
      if (helper && typeof helper.buildMarkerVisual === 'function') {
        var vis = helper.buildMarkerVisual(t, isSelectedFindTracker(t));
        opts.icon = vis.icon;
        opts.label = vis.label;
        opts.opacity = vis.opacity;
        opts.zIndex = vis.zIndex;
      } else {
        opts.icon = {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 9,
          fillColor: '#ffbe3b',
          fillOpacity: 1,
          strokeColor: '#0a0f0c',
          strokeWeight: 2
        };
      }
      var marker = new google.maps.Marker(opts);
      marker._fhTracker = t;
      marker.addListener('click', function (ev) {
        if (viewpointBlocksMapTap(ev)) return;
        state.mapSelected = { type: 'find', tracker: t, lat: lat, lng: lng };
        highlightPolygon('');
        renderMapCard();
      });
      state.mapFindMarkers.push(marker);
      if (state.mapBounds) state.mapBounds.extend({ lat: lat, lng: lng });
      added = true;
    });
    return added;
  }

  function refreshMapMarkers() {
    renderFindMarkers();
    var badge = $('pgMapFindBadge');
    var findCount = visibleFindTrackers().length;
    if (badge) {
      badge.textContent = String(findCount);
      badge.hidden = !findCount;
    }
    refreshMapHud();
    updateBell();
  }

  function applyFieldPolygonColors() {
    Object.keys(state.mapPolygons || {}).forEach(function (k) {
      var entry = state.mapPolygons[k];
      var color = fieldBaseColor(entry.field);
      entry.poly.setOptions({
        fillColor: color,
        strokeColor: color,
        fillOpacity: 0.5,
        strokeOpacity: 1,
        strokeWeight: 3
      });
    });
    if (state.mapSelected && state.mapSelected.type === 'field' && state.mapSelected.field) {
      highlightPolygon(state.mapSelected.field.id);
    }
  }

  function highlightPolygon(fieldId) {
    Object.keys(state.mapPolygons || {}).forEach(function (k) {
      var entry = state.mapPolygons[k];
      var selected = String(k) === String(fieldId);
      var color = fieldBaseColor(entry.field);
      entry.poly.setOptions({
        strokeColor: selected ? '#E65100' : color,
        fillColor: selected ? '#FFEB3B' : color,
        strokeWeight: selected ? 3.5 : 3,
        fillOpacity: selected ? 0.55 : 0.5
      });
    });
  }

  function setMapWrapCard(on, hasCadBtn) {
    var wrap = document.querySelector('.pg-map-wrap');
    if (wrap) {
      wrap.classList.toggle('has-card', !!on);
      wrap.classList.toggle('has-cad-btn', !!(on && hasCadBtn));
    }
  }

  function selectMapField(fieldId) {
    var entry = state.mapPolygons[String(fieldId)];
    if (!entry) return;
    state.mapSelected = { type: 'field', field: entry.field, center: polygonCenter(entry.path) };
    highlightPolygon(fieldId);
    hideMapSuggestions();
    var search = $('pgMapSearch');
    if (search) search.value = entry.field.name || '';
    state.mapQuery = entry.field.name || '';
    if (state.map && state.mapSelected.center) {
      state.map.panTo(state.mapSelected.center);
      if (state.map.getZoom() < 18) state.map.setZoom(18);
    }
    renderMapCard();
  }

  global.focusJmguideFieldOnMap_ = function (fieldId, fieldName) {
    var all = fields();
    var fid = String(fieldId || '').trim();
    var fnm = String(fieldName || '').trim();
    var target = null;
    if (fid) {
      target = all.find(function (f) { return String(f.id) === fid; }) || null;
    }
    if (!target && fnm) {
      target = all.find(function (f) { return String(f.name || '').trim() === fnm; }) || null;
    }
    if (!target) {
      toast((fnm || '対象の圃場') + ' が地図データに見つかりません', true);
      return false;
    }
    if (state.tab !== 'map') {
      setTab('map');
    }
    var tries = 0;
    (function waitAndFocus() {
      tries += 1;
      if (state.map && state.mapPolygons && state.mapPolygons[String(target.id)]) {
        selectMapField(target.id);
        return;
      }
      if (tries < 20) setTimeout(waitAndFocus, 120);
    })();
    return true;
  };

  function selectMapSign(sign, lat, lng) {
    state.mapSelected = { type: 'sign', sign: sign, lat: lat, lng: lng };
    highlightPolygon('');
    hideMapSuggestions();
    if (state.map) {
      state.map.panTo({ lat: lat, lng: lng });
      if (state.map.getZoom() < 18) state.map.setZoom(18);
    }
    renderMapCard();
    updateMapMarkerVisibility();
  }

  function renderMapCard() {
    var host = $('pgMapCardHost');
    if (!host) return;
    var s = state.mapSelected;
    if (!s) {
      host.innerHTML = '';
      setMapWrapCard(false);
      updateMapMarkerVisibility();
      syncFindMarkerSelection();
      return;
    }
    var html = '<div class="pg-map-card">';
    if (s.type === 'field' && s.field) {
      var f = s.field;
      var crop = currentCropFromPhotos(f.photos) || cropOnField(f);
      var lastLog = workRecords().find(function (r) { return String(r.fieldId) === String(f.id); });
      var c = s.center || { lat: 35.68, lng: 139.76 };
      var gmap = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(c.lat + ',' + c.lng) + '&travelmode=driving';
      html += '<div class="pg-map-card-head"><div><b>' + esc(f.name) + '</b>';
      html += '<small>' + (crop ? ('作物: ' + esc(crop)) : '作物未設定') +
        (lastLog ? (' ／ 直近: ' + esc(lastLog.ymd || lastLog.date) + ' ' + esc(lastLog.workName)) : '') + '</small></div>';
      html += '<button type="button" class="pg-close" id="pgMapCardClose" aria-label="閉じる">×</button></div>';
      html += '<div class="pg-map-card-actions">';
      html += '<a class="pg-map-act is-nav" href="' + gmap + '" target="_blank" rel="noopener" data-open-maps="' + esc(gmap) + '">🚗 ナビ開始</a>';
      html += '<button type="button" class="pg-map-act is-log" id="pgMapAddLogBtn" data-fid="' + esc(f.id) + '">🚜 作業記録</button>';
      html += '<button type="button" class="pg-map-act is-hist" id="pgMapOpenLogBtn" data-fid="' + esc(f.id) + '">📋 履歴を見る</button>';
      html += '<button type="button" class="pg-map-act is-add" id="pgMapAddLogBtn2" data-fid="' + esc(f.id) + '">＋ 記録を追加</button>';
      if (isAdmin()) {
        html += '<button type="button" class="pg-map-act is-cad" id="pgMapOpenCadBtn" data-fid="' + esc(f.id) + '">🚜 畝CADを開く</button>';
      }
      html += '</div>';
    } else if (s.type === 'sign' && s.sign) {
      var sg = s.sign;
      var gmapS = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(s.lat + ',' + s.lng) + '&travelmode=driving';
      html += '<div class="pg-map-card-head"><div><b>🪧 ' + esc(sg.name) + '</b>';
      html += '<small>' + esc(sg.signFunction || '看板') + '</small></div>';
      html += '<button type="button" class="pg-close" id="pgMapCardClose" aria-label="閉じる">×</button></div>';
      html += '<div class="pg-map-card-actions">';
      html += '<a class="pg-map-act is-nav" href="' + gmapS + '" target="_blank" rel="noopener" data-open-maps="' + esc(gmapS) + '">🚗 ナビ開始</a>';
      html += '</div>';
    } else if (s.type === 'find' && s.tracker) {
      var t = s.tracker;
      var gmapF = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(s.lat + ',' + s.lng) + '&travelmode=driving';
      html += '<div class="pg-map-card-head"><div><b>📍 ' + esc(t.name || t.trackerName || 'Find タグ') + '</b>';
      html += '<small>' + esc(t.assetName || t.linkedAssetName || 'トラッカー位置') +
        (t.updatedAt || t.recordedAt ? (' ／ 更新: ' + esc(String(t.updatedAt || t.recordedAt).slice(0, 16).replace('T', ' '))) : '') + '</small></div>';
      html += '<button type="button" class="pg-close" id="pgMapCardClose" aria-label="閉じる">×</button></div>';
      html += '<div class="pg-map-card-actions">';
      html += '<a class="pg-map-act is-find" href="' + gmapF + '" target="_blank" rel="noopener" data-open-maps="' + esc(gmapF) + '">🚗 ナビ開始</a>';
      html += '</div>';
    }
    html += '</div>';
    host.innerHTML = html;
    setMapWrapCard(true, !!(s.type === 'field' && s.field && isAdmin()));
    syncFindMarkerSelection();
  }

  function updateMapLegend() {
    var box = $('pgMapLegend');
    if (!box) return;
    var mode = state.mapColorMode === 'status' ? 'status' : 'crop';
    var html = '<div class="pg-map-legend-modes">';
    html += '<button type="button" class="is-crop' + (mode === 'crop' ? ' is-on' : '') + '" data-map-color="crop">🌾 作物</button>';
    html += '<button type="button" class="is-status' + (mode === 'status' ? ' is-on' : '') + '" data-map-color="status">🚜 稼働状況</button>';
    html += '</div>';
    if (mode === 'status') {
      html += '<div class="pg-map-legend-title">🚜 稼働状況の色分け</div>';
      var statusMap = {};
      var hasUnused = false;
      fields().forEach(function (f) {
        var statusStr = String(f.status || '').trim();
        if (!statusStr || statusStr.indexOf('未使用') >= 0) {
          hasUnused = true;
          return;
        }
        statusMap[statusStr] = getMapStatusColor(statusStr);
      });
      if (hasUnused || !Object.keys(statusMap).length) {
        html += '<div class="pg-map-legend-item"><div class="pg-map-legend-dot" style="background:#9E9E9E;"></div><span>未使用</span></div>';
      }
      Object.keys(statusMap).forEach(function (label) {
        html += '<div class="pg-map-legend-item"><div class="pg-map-legend-dot" style="background:' + statusMap[label] + ';"></div><span>' + esc(label) + '</span></div>';
      });
    } else {
      html += '<div class="pg-map-legend-title">🌾 作物色分け</div>';
      html += '<div class="pg-map-legend-item"><div class="pg-map-legend-dot" style="background:#8D6E63;"></div><span>未定植</span></div>';
      fields().forEach(function (f) {
        getMapCropColor(currentCropFromPhotos(f.photos));
      });
      Object.keys(state.mapCropColors).forEach(function (crop) {
        html += '<div class="pg-map-legend-item"><div class="pg-map-legend-dot" style="background:' + state.mapCropColors[crop] + ';"></div><span>' + esc(crop) + '</span></div>';
      });
    }
    box.innerHTML = html;
  }

  function setMapColorMode(mode) {
    state.mapColorMode = mode === 'status' ? 'status' : 'crop';
    try { localStorage.setItem('workerFieldColorMode', state.mapColorMode); } catch (e) {}
    applyFieldPolygonColors();
    updateMapLegend();
  }

  function hideMapSuggestions() {
    var sug = $('pgMapSuggestions');
    if (sug) {
      sug.classList.remove('is-open');
      sug.innerHTML = '';
    }
  }

  function renderMapSuggestions(query) {
    var sug = $('pgMapSuggestions');
    if (!sug) return;
    var q = String(query || '').trim().toLowerCase();
    if (!q) {
      hideMapSuggestions();
      return;
    }
    var html = '';
    fields().forEach(function (f) {
      if (String(f.name || '').toLowerCase().indexOf(q) < 0) return;
      html += '<button type="button" data-map-fid="' + esc(f.id) + '">🌿 ' + esc(f.name) + '</button>';
    });
    signs().forEach(function (s) {
      if (String(s.name || '').toLowerCase().indexOf(q) < 0) return;
      html += '<button type="button" data-map-sid="' + esc(s.id) + '">🪧 ' + esc(s.name) + '</button>';
    });
    sug.innerHTML = html;
    sug.classList.toggle('is-open', !!html);
  }

  function searchMapAddress() {
    var inp = $('pgMapAddrSearch');
    var q = inp ? String(inp.value || '').trim() : '';
    if (!q) return;
    if (!state.map || !global.google || !google.maps || !google.maps.Geocoder) {
      toast('住所検索を利用できません', true);
      return;
    }
    var geo = new google.maps.Geocoder();
    geo.geocode({ address: q }, function (results, status) {
      if (status === 'OK' && results && results[0] && results[0].geometry) {
        state.map.panTo(results[0].geometry.location);
        state.map.setZoom(16);
      } else {
        toast('住所が見つかりませんでした', true);
      }
    });
  }

  function openMapWeatherSheet() {
    var w = state.weather || {};
    var html = '<div class="pg-detail-grid">';
    html += '<dt>天気</dt><dd>' + esc(w.label || '取得中') + '</dd>';
    html += '<dt>気温</dt><dd>' + (w.temp != null ? esc(Math.round(w.temp * 10) / 10) + '℃' : '--') + '</dd>';
    html += '<dt>最高 / 最低</dt><dd>' + (w.max != null ? Math.round(w.max) + '°' : '--') + ' / ' + (w.min != null ? Math.round(w.min) + '°' : '--') + '</dd>';
    html += '<dt>風速</dt><dd>' + (w.wind != null ? esc(w.wind) + ' m/s' : '--') + '</dd>';
    html += '<dt>降水確率</dt><dd>' + (w.pop != null ? esc(w.pop) + '%' : '--') + '</dd>';
    html += '</div>';
    openSheet('天気', html, 'weather');
  }

  function locateUserOnMap() {
    if (!navigator.geolocation || !state.map) {
      toast('位置情報を取得できません', true);
      return;
    }
    toast('現在地を取得中...');
    navigator.geolocation.getCurrentPosition(
      function (p) {
        var pos = { lat: p.coords.latitude, lng: p.coords.longitude };
        if (!state.mapUserMarker) {
          state.mapUserMarker = new google.maps.Marker({
            map: state.map,
            position: pos,
            title: '現在地',
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: 8,
              fillColor: '#4285F4',
              fillOpacity: 1,
              strokeColor: '#fff',
              strokeWeight: 2
            }
          });
        } else {
          state.mapUserMarker.setPosition(pos);
        }
        state.map.panTo(pos);
        if (state.map.getZoom() < 16) state.map.setZoom(16);
      },
      function () { toast('現在地を取得できませんでした', true); },
      { timeout: 6000, enableHighAccuracy: true }
    );
  }

  /* ---------- 3D mixed planting ---------- */
  var UNE3D_INBOUND_KEY = 'pm_une3d_inbound_v1';
  var UNE3D_OUTBOUND_KEY = 'pm_une3d_outbound_v1';
  var UNE3D_PROCESSED_KEY = 'pm_une3d_processed_ids_v1';
  var UNE3D_RETURN_KEY = 'pm_une3d_return_v1';

  var une3dPicked_ = { fieldId: '', fieldName: '', ridgeNo: '1', label: '', lengthM: 0, widthM: 0 };
  var une3dPickerEl_ = null;
  function distMeters_(a, b) {
    if (!a || !b) return Infinity;
    var R = 6371000;
    var toRad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * toRad;
    var dLng = (b.lng - a.lng) * toRad;
    var lat1 = a.lat * toRad;
    var lat2 = b.lat * toRad;
    var s1 = Math.sin(dLat / 2);
    var s2 = Math.sin(dLng / 2);
    var h = s1 * s1 + Math.cos(lat1) * Math.cos(lat2) * s2 * s2;
    return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  }

  function readSavedMapView_() {
    var keySets = [
      ['lastLat', 'lastLng', 'lastZoom'],
      ['pMapAdminLastLat', 'pMapAdminLastLng', 'pMapAdminLastZoom']
    ];
    for (var i = 0; i < keySets.length; i++) {
      try {
        var lat = parseFloat(localStorage.getItem(keySets[i][0]));
        var lng = parseFloat(localStorage.getItem(keySets[i][1]));
        var zoom = parseInt(localStorage.getItem(keySets[i][2]), 10);
        if (isFinite(lat) && isFinite(lng)) {
          return { lat: lat, lng: lng, zoom: isFinite(zoom) ? zoom : 17 };
        }
      } catch (e) {}
    }
    return null;
  }

  function savePickerMapView_(lat, lng, zoom) {
    if (!isFinite(lat) || !isFinite(lng)) return;
    try {
      localStorage.setItem('lastLat', String(lat));
      localStorage.setItem('lastLng', String(lng));
      if (isFinite(zoom)) localStorage.setItem('lastZoom', String(zoom));
    } catch (e) {}
  }

  function filterFieldsByLocation_(fieldEntries, trimmedUserLoc) {
    if (!trimmedUserLoc || !Array.isArray(fieldEntries) || !fieldEntries.length) return [];
    var tokens = String(trimmedUserLoc).split(/[・,、\/｜|]+/).map(function (s) { return String(s || '').trim(); }).filter(Boolean);
    var target = fieldEntries.filter(function (entry) {
      var fLoc = String((entry && entry.field && entry.field.location) || '').trim();
      return fLoc === trimmedUserLoc || tokens.indexOf(fLoc) >= 0;
    });
    if (!target.length && tokens.length) {
      target = fieldEntries.filter(function (entry) {
        var fLoc = String((entry && entry.field && entry.field.location) || '').trim();
        if (!fLoc) return false;
        return tokens.some(function (ul) { return fLoc.indexOf(ul) >= 0 || ul.indexOf(fLoc) >= 0; });
      });
    }
    return target;
  }

  function hasFieldNear_(fieldEntries, pt, maxMeters) {
    if (!pt || !Array.isArray(fieldEntries)) return false;
    for (var i = 0; i < fieldEntries.length; i++) {
      if (fieldEntries[i].center && distMeters_(pt, fieldEntries[i].center) <= maxMeters) return true;
    }
    return false;
  }

  function resolvePickerInitialView_(fieldEntries) {
    if (state.map && typeof state.map.getCenter === 'function') {
      try {
        var mc = state.map.getCenter();
        var mz = state.map.getZoom() || 0;
        if (mc && mz >= 15) {
          var mapPt = { lat: mc.lat(), lng: mc.lng() };
          if (hasFieldNear_(fieldEntries, mapPt, 5000)) {
            return { center: mapPt, zoom: Math.max(17, Math.min(19, mz)), fitBounds: null };
          }
        }
      } catch (eMap) {}
    }

    var userLoc = currentUserBaseLocation();
    var vps = filterViewpointsForUser(collectViewpointsFromCache(), userLoc);
    if (vps.length) {
      var vLat = Number(vps[0].lat);
      var vLng = Number(vps[0].lng);
      var vZoom = Number(vps[0].zoom) || 17;
      if (isFinite(vLat) && isFinite(vLng)) {
        return { center: { lat: vLat, lng: vLng }, zoom: Math.max(16, Math.min(19, vZoom)), fitBounds: null };
      }
    }

    var saved = readSavedMapView_();
    if (saved && hasFieldNear_(fieldEntries, { lat: saved.lat, lng: saved.lng }, 5000)) {
      return {
        center: { lat: saved.lat, lng: saved.lng },
        zoom: Math.max(17, Math.min(19, saved.zoom || 17)),
        fitBounds: null
      };
    }

    var candidates = filterFieldsByLocation_(fieldEntries, userLoc);
    if (!candidates.length) candidates = fieldEntries;

    if (candidates.length) {
      var minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
      for (var i = 0; i < candidates.length; i++) {
        var c = candidates[i].center;
        if (!c) continue;
        if (c.lat < minLat) minLat = c.lat;
        if (c.lat > maxLat) maxLat = c.lat;
        if (c.lng < minLng) minLng = c.lng;
        if (c.lng > maxLng) maxLng = c.lng;
      }
      if (isFinite(minLat) && (maxLat - minLat) <= 0.0065 && (maxLng - minLng) <= 0.008) {
        var candBounds = new google.maps.LatLngBounds();
        var hasCandPt = false;
        candidates.forEach(function (entry) {
          entry.path.forEach(function (p) { candBounds.extend(p); hasCandPt = true; });
        });
        if (hasCandPt) {
          return { center: candidates[0].center || firstCoord(), zoom: 17, fitBounds: candBounds };
        }
      }
      var best = candidates[0];
      var bestCount = -1;
      for (var j = 0; j < candidates.length; j++) {
        var cj = candidates[j].center;
        if (!cj) continue;
        var cnt = 0;
        for (var k = 0; k < candidates.length; k++) {
          if (k === j || !candidates[k].center) continue;
          if (distMeters_(cj, candidates[k].center) <= 600) cnt++;
        }
        if (cnt > bestCount) {
          bestCount = cnt;
          best = candidates[j];
        }
      }
      if (best && best.center) {
        return { center: best.center, zoom: 17, fitBounds: null };
      }
    }

    return { center: firstCoord(), zoom: 17, fitBounds: null };
  }

  var nativeCadActiveFieldId_ = '';
  var nativeCadUpdated_ = false;
  var nativeCadCallbacks_ = null;
  var nativeCadHooksBound_ = false;

  function isCadElVisible_(id) {
    var el = document.getElementById(id);
    if (!el) return false;
    if (id === 'cadCloseConfirmModal') return true;
    return !!(el.style.display && el.style.display !== 'none');
  }

  function syncNativeCadGlobals_() {
    var map = {};
    var list = fields();
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (!f || f.id == null) continue;
      var fid = String(f.id);
      map[fid] = Object.assign({}, f, { id: fid, coords: polygonPath(f) });
    }
    global.loadedPolygons = map;
    global.currentUser = state.userName || state.userId || '';
    if (state.init && state.init.pdl && Array.isArray(state.init.pdl.crops)) {
      global.pdlCrops = state.init.pdl.crops;
    }
    global.isAdminAuthenticatedForCad_ = function () { return isAdmin(); };
    global.requireAdminLoginForCad_ = function () {
      if (isAdmin()) return true;
      toast('管理者の役割が必要です', true);
      return false;
    };
  }

  function bindNativeCadHooks_() {
    if (nativeCadHooksBound_) return;
    nativeCadHooksBound_ = true;
    global.onCadDataSaved = function (fieldId, uneSimData) {
      var fid = String(fieldId || '');
      if (fid) {
        var list = fields();
        for (var i = 0; i < list.length; i++) {
          if (String(list[i].id) === fid) {
            list[i].uneSimData = uneSimData || '';
            break;
          }
        }
        if (global.loadedPolygons && global.loadedPolygons[fid]) {
          global.loadedPolygons[fid].uneSimData = uneSimData || '';
        }
      }
      if (fid && fid === String(nativeCadActiveFieldId_)) {
        nativeCadUpdated_ = true;
      }
      if (nativeCadCallbacks_ && typeof nativeCadCallbacks_.onUpdated === 'function') {
        try { nativeCadCallbacks_.onUpdated({ fieldId: fid, uneSimData: uneSimData || '' }); } catch (eUpd) {}
      }
    };
    global.onCadModeClosed = function (info) {
      var cb = nativeCadCallbacks_;
      var fid = String((info && info.fieldId) || nativeCadActiveFieldId_ || '');
      var saved = !!(info && info.saved);
      var updated = nativeCadUpdated_ || saved;
      nativeCadCallbacks_ = null;
      nativeCadActiveFieldId_ = '';
      nativeCadUpdated_ = false;
      if (saved) {
        toast(isUne3dPickerOpen() ? '畝CADを反映しました。畝を選んでください' : '畝CADを保存しました');
      }
      if (cb && typeof cb.onClosed === 'function') {
        try { cb.onClosed({ fieldId: fid, saved: saved, updated: updated }); } catch (eCl) {}
      }
    };
    global.onCadRegistryClosed = function (info) {
      setTimeout(function () {
        if (!isCadElVisible_('cadOverlay') && nativeCadCallbacks_) {
          var cb = nativeCadCallbacks_;
          var fid = String((info && info.fieldId) || nativeCadActiveFieldId_ || '');
          var updated = nativeCadUpdated_;
          nativeCadCallbacks_ = null;
          nativeCadActiveFieldId_ = '';
          nativeCadUpdated_ = false;
          if (typeof cb.onClosed === 'function') {
            try { cb.onClosed({ fieldId: fid, saved: false, updated: updated }); } catch (eReg) {}
          }
        }
      }, 0);
    };
  }

  function closeTopNativeCadLayer_() {
    var confirmEl = document.getElementById('cadCloseConfirmModal');
    if (confirmEl) {
      confirmEl.remove();
      return true;
    }
    if (isCadElVisible_('cadPlantingModal')) {
      if (typeof global.closeCadPlantingModal === 'function') global.closeCadPlantingModal();
      else document.getElementById('cadPlantingModal').style.display = 'none';
      return true;
    }
    if (isCadElVisible_('cadFertilizerModal')) {
      if (typeof global.closeCadFertilizerModal === 'function') global.closeCadFertilizerModal();
      else document.getElementById('cadFertilizerModal').style.display = 'none';
      return true;
    }
    if (isCadElVisible_('cad3dOverlay')) {
      if (typeof global.closeCad3DPreview === 'function') global.closeCad3DPreview();
      else document.getElementById('cad3dOverlay').style.display = 'none';
      return true;
    }
    if (isCadElVisible_('cadEditPolyModal')) {
      if (typeof global.cadCancelEditPoly === 'function') global.cadCancelEditPoly();
      else document.getElementById('cadEditPolyModal').style.display = 'none';
      return true;
    }
    if (isCadElVisible_('cadHistoryModal')) {
      document.getElementById('cadHistoryModal').style.display = 'none';
      return true;
    }
    if (isCadElVisible_('cadOverlay')) {
      if (typeof global.closeCADMode === 'function') global.closeCADMode();
      else document.getElementById('cadOverlay').style.display = 'none';
      return true;
    }
    if (isCadElVisible_('cadRegistryModal')) {
      if (typeof global.cadCloseRegistryModal_ === 'function') global.cadCloseRegistryModal_();
      else document.getElementById('cadRegistryModal').style.display = 'none';
      return true;
    }
    return false;
  }

  function openNativeCadModal(field, callbacks) {
    if (!field || !field.id) return;
    if (!isAdmin()) {
      toast('管理者の役割が必要です', true);
      return;
    }
    if (typeof global.openCadRegistry !== 'function' && typeof global.openCADMode !== 'function') {
      toast('畝CADを読み込み中です。少し待ってから再度お試しください', true);
      return;
    }
    syncNativeCadGlobals_();
    bindNativeCadHooks_();
    nativeCadActiveFieldId_ = String(field.id);
    nativeCadUpdated_ = false;
    nativeCadCallbacks_ = callbacks || null;
    if (typeof global.openCadRegistry === 'function') {
      global.openCadRegistry(String(field.id));
    } else {
      global.openCADMode(String(field.id));
    }
  }

  function isUne3dPickerOpen() {
    return !!(une3dPickerEl_ && une3dPickerEl_.parentNode);
  }

  function closeUne3dFieldPicker() {
    if (global.ViewpointPicker && typeof global.ViewpointPicker.isOpen === 'function' && global.ViewpointPicker.isOpen()) {
      try { global.ViewpointPicker.close({ restoreView: false }); } catch (e) {}
    }
    if (une3dPickerEl_ && une3dPickerEl_.parentNode) {
      une3dPickerEl_.parentNode.removeChild(une3dPickerEl_);
    }
    une3dPickerEl_ = null;
  }

  function renderUne3dPickedCard_() {
    var box = $('pgUne3dPickedBox');
    var hidField = $('pgUne3dField');
    var inpRidge = $('pgUne3dRidge');
    if (hidField) hidField.value = une3dPicked_.fieldId || '';
    if (inpRidge && une3dPicked_.ridgeNo) inpRidge.value = une3dPicked_.ridgeNo;
    if (!box) return;
    if (une3dPicked_.fieldId) {
      var sub = une3dPicked_.label
        ? (une3dPicked_.label + (une3dPicked_.lengthM ? ('（長さ ' + une3dPicked_.lengthM + 'm' + (une3dPicked_.widthM ? (' / 幅 ' + Math.round(une3dPicked_.widthM * 100) + 'cm') : '') + '）') : ''))
        : ('畝' + (une3dPicked_.ridgeNo || '1') + '（手入力）');
      box.innerHTML = '<b>' + esc(une3dPicked_.fieldName || '圃場') + '</b><small>' + esc(sub) + '</small>';
    } else {
      box.innerHTML = '<b>未選択</b><small>地図から圃場と畝をタップして選んでください</small>';
    }
  }

  function openUne3dFieldPicker(onDone) {
    closeUne3dFieldPicker();
    if (!global.google || !google.maps) {
      toast('地図を読み込めませんでした', true);
      return;
    }

    var allFields = fields();
    var fieldEntries = [];
    for (var fi = 0; fi < allFields.length; fi++) {
      var ff = allFields[fi];
      var fp = polygonPath(ff);
      if (fp.length < 3) continue;
      fieldEntries.push({
        field: ff,
        path: fp,
        center: polygonCenter(fp)
      });
    }

    var overlay = document.createElement('div');
    overlay.id = 'pgUne3dPicker';
    overlay.className = 'pg-une3d-picker';
    overlay.innerHTML =
      '<div class="pg-une3d-picker-top">' +
        '<button type="button" class="pg-une3d-picker-close" id="pgUne3dPickerClose" aria-label="閉じる">×</button>' +
        '<div class="pg-une3d-picker-title">圃場と畝を選ぶ</div>' +
        '<button type="button" class="pg-une3d-picker-ok" id="pgUne3dPickerOk" disabled>決定</button>' +
      '</div>' +
      '<div class="pg-une3d-picker-map-wrap">' +
        '<div class="pg-une3d-picker-map" id="pgUne3dPickerMap"></div>' +
        '<div class="pg-une3d-picker-search">' +
          '<input type="search" id="pgUne3dPickerSearch" placeholder="🔍 圃場名で探す..." autocomplete="off">' +
          '<div class="pg-une3d-picker-sugs" id="pgUne3dPickerSugs" hidden></div>' +
        '</div>' +
        '<div class="pg-une3d-picker-fabs">' +
          '<button type="button" class="pg-une3d-fab" id="pgUne3dPickerVpBtn" aria-label="視野地点を切替" title="視野地点を切替">🔭</button>' +
          '<button type="button" class="pg-une3d-fab" id="pgUne3dPickerGpsBtn" aria-label="現在地へ移動" title="現在地へ移動">📍</button>' +
        '</div>' +
      '</div>' +
      '<div class="pg-une3d-picker-panel" id="pgUne3dPickerPanel">' +
        '<div class="pg-une3d-picker-hint">地図上の圃場をタップしてください</div>' +
      '</div>';
    document.body.appendChild(overlay);
    une3dPickerEl_ = overlay;

    var mapEl = overlay.querySelector('#pgUne3dPickerMap');
    var panelEl = overlay.querySelector('#pgUne3dPickerPanel');
    var okBtn = overlay.querySelector('#pgUne3dPickerOk');
    var closeBtn = overlay.querySelector('#pgUne3dPickerClose');
    var searchInp = overlay.querySelector('#pgUne3dPickerSearch');
    var sugsEl = overlay.querySelector('#pgUne3dPickerSugs');
    var vpBtn = overlay.querySelector('#pgUne3dPickerVpBtn');
    var gpsBtn = overlay.querySelector('#pgUne3dPickerGpsBtn');

    var initView = resolvePickerInitialView_(fieldEntries);
    var pMap = new google.maps.Map(mapEl, {
      center: initView.center,
      zoom: initView.zoom,
      maxZoom: 22,
      mapTypeId: 'satellite',
      gestureHandling: 'greedy',
      mapTypeControl: false,
      fullscreenControl: false,
      streetViewControl: false,
      rotateControl: false,
      zoomControl: false,
      styles: [{ featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] }]
    });

    if (!une3dPicked_.fieldId && initView.fitBounds) {
      pMap.fitBounds(initView.fitBounds, { top: 72, bottom: 130, left: 24, right: 24 });
      google.maps.event.addListenerOnce(pMap, 'idle', function () {
        var z = pMap.getZoom();
        if (z < 16) pMap.setZoom(16);
        else if (z > 18) pMap.setZoom(18);
      });
    }

    var fieldPolys = {};
    var pickerLabelMarkers = [];
    var ridgeOverlays = [];
    var pickerUserMarker = null;
    var pickerUserInteracted = false;
    var selectedField = null;
    var selectedFieldPath = [];
    var loadedRidges = [];
    var selectedRidge = null;

    pMap.addListener('dragstart', function () {
      pickerUserInteracted = true;
      if (sugsEl) sugsEl.hidden = true;
    });
    pMap.addListener('click', function (ev) {
      if (viewpointBlocksMapTap(ev)) return;
    });

    function updatePickerUserDot_(pos) {
      if (!pos || !isFinite(pos.lat) || !isFinite(pos.lng)) return;
      if (!pickerUserMarker) {
        pickerUserMarker = new google.maps.Marker({
          map: pMap,
          position: pos,
          clickable: false,
          zIndex: 15,
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: 7,
            fillColor: '#4285F4',
            fillOpacity: 1,
            strokeColor: '#FFFFFF',
            strokeWeight: 2.5
          }
        });
      } else {
        pickerUserMarker.setPosition(pos);
      }
    }

    function updatePickerLabelVisibility_() {
      var z = pMap.getZoom() || 0;
      var vis = z >= 15;
      for (var i = 0; i < pickerLabelMarkers.length; i++) {
        pickerLabelMarkers[i].setVisible(vis);
      }
    }

    function clearOverlays_(arr) {
      for (var i = 0; i < arr.length; i++) {
        if (arr[i] && arr[i].setMap) arr[i].setMap(null);
      }
      arr.length = 0;
    }

    function highlightPickerField_(fid) {
      Object.keys(fieldPolys).forEach(function (k) {
        var it = fieldPolys[k];
        var active = String(k) === String(fid);
        var base = fieldBaseColor(it.field);
        it.poly.setOptions({
          strokeColor: active ? '#E65100' : base,
          fillColor: active ? '#FFEB3B' : base,
          fillOpacity: active ? 0.22 : 0.45,
          strokeWeight: active ? 4 : 2.5,
          zIndex: active ? 3 : 1
        });
      });
    }

    function selectRidge_(idx) {
      selectedRidge = loadedRidges[idx] || null;
      ridgeOverlays.forEach(function (ov) {
        if (!ov._isRidgePoly) return;
        var active = ov._ridgeIdx === idx;
        ov.setOptions({
          strokeColor: active ? '#FFD600' : '#FF6F00',
          fillColor: active ? '#FFEB3B' : '#FF9800',
          fillOpacity: active ? 0.55 : 0.28,
          strokeWeight: active ? 3 : 1.5,
          zIndex: active ? 12 : 10
        });
      });
      var chips = panelEl.querySelectorAll('[data-ridge-chip]');
      for (var i = 0; i < chips.length; i++) {
        chips[i].classList.toggle('is-active', Number(chips[i].getAttribute('data-ridge-chip')) === idx);
      }
      var activeChip = panelEl.querySelector('[data-ridge-chip="' + idx + '"]');
      if (activeChip && activeChip.scrollIntoView) {
        activeChip.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    }

    function drawRidgesOnMap_(ridges) {
      clearOverlays_(ridgeOverlays);
      (ridges || []).forEach(function (r, idx) {
        var poly = new google.maps.Polygon({
          paths: r.coords,
          map: pMap,
          strokeColor: '#FF6F00',
          fillColor: '#FF9800',
          fillOpacity: 0.28,
          strokeOpacity: 1,
          strokeWeight: 1.5,
          zIndex: 10,
          clickable: true
        });
        poly._isRidgePoly = true;
        poly._ridgeIdx = idx;
        poly.addListener('click', function () { selectRidge_(idx); });
        ridgeOverlays.push(poly);
        var mid = polygonCenter(r.coords);
        if (mid) {
          var mk = new google.maps.Marker({
            map: pMap,
            position: mid,
            clickable: true,
            zIndex: 13,
            label: {
              text: r.label,
              color: '#fff',
              fontSize: '11px',
              fontWeight: 'bold',
              className: 'polygon-label'
            },
            icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 }
          });
          mk.addListener('click', function () { selectRidge_(idx); });
          ridgeOverlays.push(mk);
        }
      });
    }

    function openCadForSelectedField_() {
      if (!selectedField) return;
      openNativeCadModal(selectedField, {
        onUpdated: function (data) {
          if (selectedField && String(selectedField.id) === String(data.fieldId)) {
            reloadSelectedFieldRidges_(true);
          }
        },
        onClosed: function (info) {
          if (selectedField && String(selectedField.id) === String(info.fieldId)) {
            reloadSelectedFieldRidges_(!!info.updated);
          }
        }
      });
    }

    function renderRidgePanel_() {
      var cadBtnHtml = isAdmin()
        ? '<button type="button" class="pg-une3d-cad-btn" id="pgOpenRegularCadBtn">🚜 畝CAD</button>'
        : '';
      var html = '<div class="pg-une3d-picker-head">' +
        '<b>' + esc(selectedField.name || '圃場') + '</b>' +
        '<div class="pg-une3d-picker-head-meta"><span>' + loadedRidges.length + '本の畝</span>' + cadBtnHtml + '</div>' +
      '</div>';
      html += '<div class="pg-une3d-chips">';
      loadedRidges.forEach(function (r, idx) {
        html += '<button type="button" class="pg-une3d-chip" data-ridge-chip="' + idx + '">' +
          '<b>' + esc(r.label) + '</b>' +
          (r.lengthM ? '<small>' + esc(r.lengthM + 'm') + '</small>' : '') +
        '</button>';
      });
      html += '</div>';
      panelEl.innerHTML = html;
      panelEl.onclick = function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('#pgOpenRegularCadBtn')) {
          openCadForSelectedField_();
          return;
        }
        var chip = ev.target && ev.target.closest ? ev.target.closest('[data-ridge-chip]') : null;
        if (chip) selectRidge_(Number(chip.getAttribute('data-ridge-chip')));
      };
      if (loadedRidges.length) selectRidge_(0);
    }

    function renderNoRidgePanel_() {
      var html = '<div class="pg-une3d-picker-head"><b>' + esc(selectedField.name || '圃場') + '</b><span>畝CADなし</span></div>';
      if (!isAdmin()) {
        html += '<div class="pg-une3d-picker-hint">この圃場にはまだ畝CADがありません（管理者に作成を依頼してください）。決定すると畝番号を手入力できます。</div>';
        panelEl.innerHTML = html;
        panelEl.onclick = null;
        return;
      }
      html += '<div class="pg-une3d-picker-hint">この圃場にはまだ畝CADが登録されていません。通常の畝CADで畝を作成すると、ここから畝を選べます。</div>';
      html += '<button type="button" class="pg-btn sm pg-une3d-open-cad" id="pgOpenRegularCadBtn">🚜 通常の畝CADを開く</button>';
      panelEl.innerHTML = html;
      panelEl.onclick = function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('#pgOpenRegularCadBtn')) {
          openCadForSelectedField_();
        }
      };
    }

    async function reloadSelectedFieldRidges_(preferLocal) {
      if (!selectedField) return;
      var fid = String(selectedField.id);
      var f = selectedField;
      try {
        var res = global.JmRidgeCad
          ? await JmRidgeCad.loadFieldRidges(f.id, f, { preferLocal: !!preferLocal })
          : { uneSimData: null, ridges: [] };
        if (!selectedField || String(selectedField.id) !== fid) return;
        loadedRidges = res.ridges || [];
        if (loadedRidges.length) {
          drawRidgesOnMap_(loadedRidges);
          renderRidgePanel_();
        } else {
          clearOverlays_(ridgeOverlays);
          selectedRidge = null;
          renderNoRidgePanel_();
        }
      } catch (e) {
        if (!selectedField || String(selectedField.id) !== fid) return;
        clearOverlays_(ridgeOverlays);
        selectedRidge = null;
        renderNoRidgePanel_();
      }
    }

    async function onFieldTap_(f) {
      pickerUserInteracted = true;
      if (sugsEl) sugsEl.hidden = true;
      selectedField = f;
      selectedFieldPath = polygonPath(f);
      selectedRidge = null;
      loadedRidges = [];
      clearOverlays_(ridgeOverlays);
      highlightPickerField_(f.id);
      okBtn.disabled = false;

      var b = new google.maps.LatLngBounds();
      selectedFieldPath.forEach(function (p) { b.extend(p); });
      pMap.fitBounds(b, { top: 72, bottom: 200, left: 24, right: 24 });
      google.maps.event.addListenerOnce(pMap, 'idle', function () {
        var z = pMap.getZoom();
        if (z > 20) pMap.setZoom(20);
        var c = pMap.getCenter();
        if (c) savePickerMapView_(c.lat(), c.lng(), z);
      });

      panelEl.innerHTML = '<div class="pg-une3d-picker-head"><b>' + esc(f.name || '圃場') + '</b><span>読み込み中...</span></div>';
      await reloadSelectedFieldRidges_(false);
    }

    fieldEntries.forEach(function (entry) {
      var f = entry.field;
      var item = createFieldPolygon(pMap, f, function (field, ev) {
        if (viewpointBlocksMapTap(ev)) return;
        onFieldTap_(field);
      });
      if (!item) return;
      fieldPolys[String(f.id)] = item;
      var mid = entry.center || polygonCenter(item.path);
      if (mid) {
        var lb = new google.maps.Marker({
          map: pMap,
          position: mid,
          clickable: true,
          zIndex: 2,
          label: {
            text: fieldLabelText(f, item.path),
            color: '#fff',
            fontSize: '12px',
            fontWeight: 'bold',
            className: 'polygon-label'
          },
          icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 }
        });
        lb.addListener('click', function (ev) {
          if (viewpointBlocksMapTap(ev)) return;
          onFieldTap_(f);
        });
        pickerLabelMarkers.push(lb);
      }
    });
    updatePickerLabelVisibility_();
    pMap.addListener('zoom_changed', updatePickerLabelVisibility_);

    if (searchInp && sugsEl) {
      var renderSugs_ = function (q) {
        var needle = String(q || '').trim().toLowerCase();
        var matches = needle
          ? fieldEntries.filter(function (entry) {
              return String(entry.field.name || '').toLowerCase().indexOf(needle) >= 0;
            })
          : fieldEntries;
        matches = matches.slice(0, 12);
        if (!matches.length) {
          sugsEl.innerHTML = '<div class="pg-une3d-picker-sug" style="color:var(--muted);cursor:default;">該当する圃場がありません</div>';
          sugsEl.hidden = false;
          return;
        }
        sugsEl.innerHTML = matches.map(function (entry) {
          var f = entry.field;
          var loc = f.location ? '<small>' + esc(f.location) + '</small>' : '';
          return '<button type="button" class="pg-une3d-picker-sug" data-picker-fid="' + esc(String(f.id)) + '"><span>' + esc(f.name || '圃場') + '</span>' + loc + '</button>';
        }).join('');
        sugsEl.hidden = false;
      };
      searchInp.oninput = function () { renderSugs_(searchInp.value); };
      searchInp.onfocus = function () { if (searchInp.value.trim()) renderSugs_(searchInp.value); };
      sugsEl.onclick = function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-picker-fid]') : null;
        if (!btn) return;
        var fid = btn.getAttribute('data-picker-fid');
        var hit = fieldById(fid);
        sugsEl.hidden = true;
        searchInp.blur();
        if (hit) {
          searchInp.value = String(hit.name || '');
          onFieldTap_(hit);
        }
      };
    }

    if (gpsBtn) {
      gpsBtn.onclick = function () {
        pickerUserInteracted = true;
        if (!navigator.geolocation) {
          toast('現在地を取得できませんでした', true);
          return;
        }
        navigator.geolocation.getCurrentPosition(
          function (p) {
            if (!isUne3dPickerOpen()) return;
            var pos = { lat: p.coords.latitude, lng: p.coords.longitude };
            updatePickerUserDot_(pos);
            pMap.setCenter(pos);
            pMap.setZoom(17);
            savePickerMapView_(pos.lat, pos.lng, 17);
          },
          function () { toast('現在地を取得できませんでした', true); },
          { enableHighAccuracy: true, timeout: 6000 }
        );
      };
    }

    if (vpBtn) {
      vpBtn.onclick = function () {
        pickerUserInteracted = true;
        if (sugsEl) sugsEl.hidden = true;
        cycleJmguideViewpointForMap(pMap, {
          buttonEl: vpBtn,
          onSelect: function (picked) {
            if (!picked) return;
            var vLat = Number(picked.lat);
            var vLng = Number(picked.lng);
            var vZoom = Number(picked.zoom) || 16;
            if (isFinite(vLat) && isFinite(vLng)) savePickerMapView_(vLat, vLng, vZoom);
          }
        });
      };
    }

    if (une3dPicked_.fieldId) {
      var initF = fieldById(une3dPicked_.fieldId);
      if (initF) onFieldTap_(initF);
    } else if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        function (p) {
          if (!isUne3dPickerOpen()) return;
          var pos = { lat: p.coords.latitude, lng: p.coords.longitude };
          updatePickerUserDot_(pos);
          if (pickerUserInteracted || selectedField) return;
          var nearest = null;
          var bestDist = Infinity;
          for (var i = 0; i < fieldEntries.length; i++) {
            var ce = fieldEntries[i].center;
            if (!ce) continue;
            var d = distMeters_(pos, ce);
            if (d < bestDist) {
              bestDist = d;
              nearest = fieldEntries[i];
            }
          }
          if (bestDist <= 600) {
            pMap.setCenter(pos);
            pMap.setZoom(17);
          } else if (bestDist <= 5000 && nearest && nearest.center) {
            pMap.setCenter(nearest.center);
            pMap.setZoom(17);
          }
        },
        function () {},
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 }
      );
    }

    closeBtn.onclick = function () { closeUne3dFieldPicker(); };
    okBtn.onclick = function () {
      if (!selectedField) return;
      var c = pMap.getCenter();
      if (c) savePickerMapView_(c.lat(), c.lng(), pMap.getZoom());
      var result = {
        fieldId: String(selectedField.id),
        fieldName: String(selectedField.name || ''),
        ridgeNo: selectedRidge ? String(selectedRidge.ridgeNo) : '1',
        label: selectedRidge ? String(selectedRidge.label) : '',
        lengthM: selectedRidge ? (Number(selectedRidge.lengthM) || 0) : 0,
        widthM: selectedRidge ? (Number(selectedRidge.widthM) || 0) : 0
      };
      closeUne3dFieldPicker();
      if (typeof onDone === 'function') onDone(result);
    };
  }

  function openCultivation(kind) {
    if (!global.JMGuideCultivation) {
      toast('栽培計画を読み込めませんでした。画面を開き直してください', true);
      return;
    }
    global.JMGuideCultivation.open(kind);
  }

  // 栽培計画（jmguide-cultivation.js）へ渡す、JMGuide 側のデータと地図の部品
  global.__jgCultivationHost = {
    toast: toast,
    isAdmin: isAdmin,
    fields: fields,
    polygonPath: polygonPath,
    polygonCenter: polygonCenter,
    createFieldPolygon: createFieldPolygon,
    fieldBaseColor: fieldBaseColor,
    fieldLabelText: fieldLabelText,
    initialView: resolvePickerInitialView_,
    saveView: savePickerMapView_,
    openCad: openNativeCadModal,
    une3dReturnKey: UNE3D_RETURN_KEY,
    openUne3dSetup: function () { openUne3dSetup(); },
    initData: function () { return state.init; },
    userName: function () { return state.userName || state.userId || ''; },
    prepareNative: function () {
      syncNativeCadGlobals_();
      bindNativeCadHooks_();
    },
    refreshSchedule: async function () {
      try {
        state.schedule = await call('getScheduleData', {});
        if (state.tab === 'home') renderHome();
      } catch (e) {}
    }
  };

  function openUne3dSetup() {
    var html = '<p class="pg-muted">地図から圃場と畝を選んで、1畝の混植計画を3Dで作成します。</p>';
    html += '<input type="hidden" id="pgUne3dField" value="' + esc(une3dPicked_.fieldId || '') + '">';
    html += '<div class="pg-une3d-picked" id="pgUne3dPickedBox"></div>';
    html += '<button type="button" class="pg-btn ghost" id="pgUne3dPickBtn">地図から圃場・畝を選ぶ</button>';
    html += '<label class="pg-label">畝番号（手入力も可）</label><input class="pg-input" id="pgUne3dRidge" value="' + esc(une3dPicked_.ridgeNo || '1') + '" inputmode="text" placeholder="例: 1">';
    html += '<button type="button" class="pg-btn" id="pgOpenUne3dBtn">シミュレーターを開く</button>';
    openSheet('3D混植シミュレーター', html, 'une3d-setup');
    renderUne3dPickedCard_();
  }

  function findMultiCropPlanForField_(items, fieldId, fieldName) {
    var year = String(new Date().getFullYear());
    var list = Array.isArray(items) ? items : [];
    var matched = list.filter(function (p) {
      if (!p) return false;
      if (fieldId && String(p.fieldId || '') === String(fieldId)) return true;
      if (!fieldId && fieldName && String(p.fieldName || '') === String(fieldName)) return true;
      return false;
    });
    if (!matched.length) return null;
    var yearHit = matched.filter(function (p) { return String(p.fiscalYear || '') === year; });
    return (yearHit[0] || matched[0]) || null;
  }

  async function launchUne3dFromSheet() {
    var btn = $('pgOpenUne3dBtn');
    var fieldId = (($('pgUne3dField') && $('pgUne3dField').value) || '').trim();
    var field = fieldById(fieldId);
    var fieldName = field ? String(field.name || '') : '';
    var ridgeNo = (($('pgUne3dRidge') && $('pgUne3dRidge').value) || '1').trim() || '1';
    if (btn) btn.disabled = true;
    try {
      var plan = null;
      try {
        var listRes = await call('multiCropPlan_list', {});
        var items = (listRes && Array.isArray(listRes.items)) ? listRes.items : (Array.isArray(listRes) ? listRes : []);
        plan = findMultiCropPlanForField_(items, fieldId, fieldName);
      } catch (eList) {}

      var ridgeMeta = {};
      var ridgeRows = [];
      if (plan) {
        ridgeMeta = (plan.ridgeMeta && plan.ridgeMeta[ridgeNo]) || {};
        ridgeRows = (plan.rows || []).filter(function (r) { return String(r.ridgeNo) === String(ridgeNo); });
      }
      var cadMatched = (une3dPicked_.fieldId === fieldId && String(une3dPicked_.ridgeNo) === String(ridgeNo));
      var effectiveLengthM = (ridgeMeta.lengthM && Number(ridgeMeta.lengthM) > 0)
        ? Number(ridgeMeta.lengthM)
        : (cadMatched && une3dPicked_.lengthM > 0 ? une3dPicked_.lengthM : 0);
      var effectiveWidthM = (ridgeMeta.widthM && Number(ridgeMeta.widthM) > 0)
        ? Number(ridgeMeta.widthM)
        : (cadMatched && une3dPicked_.widthM > 0 ? une3dPicked_.widthM : 0);
      if (effectiveLengthM > 0 || effectiveWidthM > 0) {
        ridgeMeta = Object.assign({}, ridgeMeta);
        if (effectiveLengthM > 0 && !ridgeMeta.lengthM) ridgeMeta.lengthM = effectiveLengthM;
        if (effectiveWidthM > 0 && !ridgeMeta.widthM) ridgeMeta.widthM = effectiveWidthM;
      }

      var hasExisting = !!(ridgeMeta && (ridgeMeta.une3dPlan || ridgeRows.length));
      var bridgeId = 'jg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      var fieldList = fields().map(function (f) { return { id: String(f.id), name: String(f.name) }; });
      var inbound = {
        bridgeId: bridgeId,
        sentAt: Date.now(),
        source: hasExisting ? 'multi_crop' : 'jmguide',
        ridgeNo: ridgeNo,
        planTitle: (plan && plan.title) || '',
        fieldId: fieldId,
        fieldName: fieldName,
        fiscalYear: (plan && plan.fiscalYear) || String(new Date().getFullYear()),
        ridgeMeta: ridgeMeta,
        rows: hasExisting ? ridgeRows : [],
        fields: fieldList
      };
      try {
        localStorage.setItem(UNE3D_INBOUND_KEY, JSON.stringify(inbound));
        localStorage.setItem(UNE3D_RETURN_KEY, 'jmguide');
      } catch (eStore) {}

      var params = new URLSearchParams();
      params.set('from', 'jmguide');
      params.set('bridgeId', bridgeId);
      params.set('ridgeName', ((fieldName || '畝') + ' 畝' + ridgeNo).slice(0, 80));
      if (effectiveLengthM > 0) {
        params.set('lengthCm', String(Math.round(effectiveLengthM * 100)));
      }
      if (effectiveWidthM > 0) {
        params.set('widthCm', String(Math.round(effectiveWidthM * 100)));
      }
      closeSheet();
      window.location.href = 'une-plan-3d/index.html?' + params.toString();
    } catch (e) {
      toast((e && e.message) || 'シミュレーターを開けませんでした', true);
      if (btn) btn.disabled = false;
    }
  }

  function hasProcessedUne3dApproval_(approvalId) {
    if (!approvalId) return false;
    try {
      var raw = localStorage.getItem(UNE3D_PROCESSED_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) && list.indexOf(approvalId) >= 0;
    } catch (e) {
      return false;
    }
  }

  function markProcessedUne3dApproval_(approvalId) {
    if (!approvalId) return;
    try {
      var raw = localStorage.getItem(UNE3D_PROCESSED_KEY);
      var list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) list = [];
      if (list.indexOf(approvalId) < 0) list.unshift(approvalId);
      localStorage.setItem(UNE3D_PROCESSED_KEY, JSON.stringify(list.slice(0, 30)));
      localStorage.removeItem(UNE3D_OUTBOUND_KEY);
    } catch (e) {}
  }

  function emptyMultiCropPlan_(fieldId, fieldName) {
    var year = String(new Date().getFullYear());
    return {
      id: '',
      settingKey: '',
      title: year + '年 ' + (fieldName || '多品目栽培計画'),
      fiscalYear: year,
      location: '',
      fieldId: fieldId || '',
      fieldName: fieldName || '',
      startMonth: 1,
      endMonth: 12,
      monthSpan: 12,
      ridgeMeta: {},
      rows: [],
      workPlan: {},
      memo: '',
      createdAt: '',
      updatedAt: '',
      updatedBy: ''
    };
  }

  async function applyUne3dApprovedPayloadJm_(payload) {
    if (!payload || typeof payload !== 'object') return false;
    var approvalId = String(payload.approvalId || '');
    if (approvalId && hasProcessedUne3dApproval_(approvalId)) {
      try { localStorage.removeItem(UNE3D_OUTBOUND_KEY); } catch (eDup) {}
      return false;
    }

    var targetRidgeNo = String(payload.targetRidgeNo || '1').trim() || '1';
    var fieldName = String(payload.fieldName || '').trim();
    var polyId = String(payload.fieldId || '').trim();
    var multiSaved = false;
    var schedAdded = 0;
    var schedFailed = 0;
    var multiError = '';

    if (payload.applyToMultiCrop) {
      try {
        var listRes = await call('multiCropPlan_list', {});
        var items = (listRes && Array.isArray(listRes.items)) ? listRes.items : (Array.isArray(listRes) ? listRes : []);
        var plan = findMultiCropPlanForField_(items, polyId, fieldName) || emptyMultiCropPlan_(polyId, fieldName);
        if (!plan.fieldId && polyId) plan.fieldId = polyId;
        if (!plan.fieldName && fieldName) plan.fieldName = fieldName;
        var incomingRows = (Array.isArray(payload.multiCropRows) ? payload.multiCropRows : []).map(function (r, idx) {
          var row = Object.assign({}, r || {});
          row.id = String(row.id || ('mcr_' + Date.now() + '_' + idx));
          row.ridgeNo = targetRidgeNo;
          row.sortOrder = idx;
          return row;
        });
        plan.rows = (plan.rows || []).filter(function (r) {
          return String(r.ridgeNo) !== targetRidgeNo;
        }).concat(incomingRows);
        plan.ridgeMeta = plan.ridgeMeta || {};
        var patch = payload.ridgeMetaPatch || {};
        plan.ridgeMeta[targetRidgeNo] = {
          lengthM: patch.lengthM != null ? patch.lengthM : '',
          widthM: patch.widthM != null ? patch.widthM : '',
          note: patch.note || '',
          une3dPlan: patch.une3dPlan || payload.une3dPlan || null
        };
        var saveRes = await call('multiCropPlan_save', { item: plan, userName: state.userName || '' });
        if (saveRes && saveRes.item) multiSaved = true;
        else multiSaved = true;
      } catch (err) {
        multiError = (err && err.message) || '多品目計画を保存できませんでした';
      }
    }

    if (payload.applyToWorkSchedule && Array.isArray(payload.workSchedules) && payload.workSchedules.length) {
      for (var i = 0; i < payload.workSchedules.length; i++) {
        var ws = payload.workSchedules[i] || {};
        try {
          await call('addWorkSchedule', {
            workName: ws.workName,
            fieldName: ws.fieldName || fieldName,
            cropName: ws.cropName,
            category: ws.category || '栽培計画',
            person: state.userName || '',
            schedDate: ws.schedDate,
            deadline: ws.deadline || ws.schedDate,
            polyId: ws.polyId || polyId,
            userName: state.userName || '',
            notes: ws.notes || ''
          });
          schedAdded += 1;
        } catch (eSched) {
          schedFailed += 1;
        }
      }
      if (schedAdded > 0) {
        try { state.schedule = await call('getScheduleData', {}); } catch (eReload) {}
      }
    }

    if (multiError) {
      toast(multiError, true);
      return false;
    }
    markProcessedUne3dApproval_(approvalId);
    try { localStorage.removeItem(UNE3D_RETURN_KEY); } catch (eRet) {}
    var msg = '畝' + targetRidgeNo + ' の3D混植計画を反映しました';
    if (payload.applyToMultiCrop) msg += multiSaved ? '（計画保存済み）' : '';
    if (payload.applyToWorkSchedule) msg += ' 予定' + schedAdded + '件' + (schedFailed ? '・失敗' + schedFailed + '件' : '');
    toast(msg);
    if (state.tab === 'home') renderHome();
    return true;
  }

  async function consumePendingUne3dApproval_() {
    var params = new URLSearchParams(location.search);
    var applyFlag = params.get('applyUne3d') === '1';
    var returnFlag = '';
    try { returnFlag = localStorage.getItem(UNE3D_RETURN_KEY) || ''; } catch (eFlag) {}
    if (!applyFlag && returnFlag !== 'jmguide') return;
    if (applyFlag) {
      try { history.replaceState({}, '', location.pathname); } catch (eHist) {}
    }
    var raw = '';
    try { raw = localStorage.getItem(UNE3D_OUTBOUND_KEY) || ''; } catch (eRaw) {}
    if (!raw) {
      try { localStorage.removeItem(UNE3D_RETURN_KEY); } catch (eClr) {}
      return;
    }
    try {
      var payload = JSON.parse(raw);
      await applyUne3dApprovedPayloadJm_(payload);
    } catch (eParse) {
      toast('3D混植計画の反映に失敗しました', true);
    }
  }

  /* ---------- GARAGE ---------- */
  function toDriveThumbUrl(url) {
    var s = String(url || '').trim();
    if (!s) return '';
    if (s.indexOf('data:') === 0 || s.indexOf('blob:') === 0) return s;
    var m = s.match(/drive\.google\.com\/(?:.*[?&]id=|file\/d\/)([\w-]{20,})/);
    return m ? ('https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w600') : s;
  }

  function firstPhotoRaw_(primary, secondary) {
    var raw = String(primary || '').trim();
    if (raw) return raw;
    var extra = String(secondary || '').trim();
    if (!extra) return '';
    return extra.split(',')[0].trim();
  }

  function garagePhotoUrl(item, kind) {
    if (!item) return '';
    if (kind === 'tool') return toDriveThumbUrl(item.url || item.photo || '');
    return toDriveThumbUrl(firstPhotoRaw_(item.photo, item.photo2));
  }

  function garageThumbHtml(url) {
    if (!url) return '';
    return '<span class="pg-item-thumb"><img src="' + esc(url) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></span>';
  }

  function vehicleDisplayName(v) {
    if (!v) return '車両';
    return v.aliasName || v.name || v.model || v.plateNumber || '車両';
  }

  function machineById(id) {
    if (!id) return null;
    if (state.machines && state.machines[id]) return state.machines[id];
    return machineList().find(function (m) { return String(m.id) === String(id); }) || null;
  }

  function renderGarage() {
    var ms = machineList();
    var vs = vehicleList();
    var ts = state.tools || [];
    var html = '<div class="pg-view"><section class="pg-card">';
    html += '<div class="pg-card-head"><h2>ガレージ</h2>';
    if (isAdmin()) html += '<button type="button" class="pg-btn sm" id="pgNewAssetBtn">＋ 登録</button>';
    html += '</div>';
    html += searchBarHtml('pgGarageSearch', state.garageQuery, '名称・型式・種別で検索');
    html += '<div class="pg-chiprow">';
    html += '<button type="button" class="pg-chip' + (state.garageSubTab === 'machine' ? ' is-on' : '') + '" data-gar="machine">農機 (' + ms.length + ')</button>';
    html += '<button type="button" class="pg-chip' + (state.garageSubTab === 'vehicle' ? ' is-on' : '') + '" data-gar="vehicle">車両 (' + vs.length + ')</button>';
    html += '<button type="button" class="pg-chip' + (state.garageSubTab === 'tool' ? ' is-on' : '') + '" data-gar="tool">道具 (' + ts.length + ')</button>';
    html += '<button type="button" class="pg-chip' + (state.garageSubTab === 'insp' ? ' is-on' : '') + '" data-gar="insp">点検履歴 (' + state.inspections.length + ')</button>';
    html += '</div>';
    html += '<div class="pg-list" id="pgGarageList">' + renderGarageItems(state.garageSubTab) + '</div>';
    html += '</section></div>';
    $('pgMain').innerHTML = html;
  }

  function renderGarageItems(kind) {
    var q = state.garageQuery.trim().toLowerCase();
    if (kind === 'machine') {
      var ms = machineList().filter(function (m) {
        if (!q) return true;
        return [m.displayName, m.name, m.model, m.type, m.machineType, m.fuel, m.fuelType, m.status].join(' ').toLowerCase().indexOf(q) >= 0;
      });
      if (!ms.length) return '<div class="pg-empty">該当する農機はありません</div>';
      return ms.map(function (m) {
        var name = m.displayName || m.name || m.model || '農機';
        var last = latestInspectionFor(m.id);
        return '<button type="button" class="pg-item" data-insp="' + esc(m.id) + '" data-inspname="' + esc(name) + '" data-insptype="' + esc(m.type || m.machineType || '') + '">' +
          garageThumbHtml(garagePhotoUrl(m, 'machine')) +
          '<div class="pg-grow"><div class="pg-item-title-row"><b>' + esc(name) + '</b>' +
          (m.status ? '<span class="pg-pill is-green">' + esc(m.status) + '</span>' : '') + '</div>' +
          '<small>' + esc(m.type || m.machineType || '農機') + (m.fuel || m.fuelType ? (' ／ ' + esc(m.fuel || m.fuelType)) : '') +
          (last ? (' ／ 最終点検: ' + esc(last.date || '-')) : ' ／ 点検記録なし') + '</small></div>' +
          '<span class="pg-item-chev">›</span></button>';
      }).join('');
    }
    if (kind === 'vehicle') {
      var vs = vehicleList().filter(function (v) {
        if (!q) return true;
        return [v.aliasName, v.name, v.model, v.plateNumber, v.vehicleType, v.status].join(' ').toLowerCase().indexOf(q) >= 0;
      });
      if (!vs.length) return '<div class="pg-empty">該当する車両はありません</div>';
      return vs.map(function (v) {
        var vName = vehicleDisplayName(v);
        return '<button type="button" class="pg-item" data-veh-id="' + esc(v.id) + '">' +
          garageThumbHtml(garagePhotoUrl(v, 'vehicle')) +
          '<div class="pg-grow"><b>' + esc(vName) + '</b>' +
          '<small>' + esc(v.vehicleType || '車両') + (v.plateNumber ? (' ／ ' + esc(v.plateNumber)) : '') + (v.status ? (' ／ ' + esc(v.status)) : '') + '</small></div>' +
          '<span class="pg-item-chev">›</span></button>';
      }).join('');
    }
    if (kind === 'tool') {
      var ts = (state.tools || []).filter(function (t) {
        if (!q) return true;
        return [t.name, t.workTypes, t.category, t.status, t.note, t.regNumber].join(' ').toLowerCase().indexOf(q) >= 0;
      });
      if (!ts.length) return '<div class="pg-empty">該当する道具はありません</div>';
      return ts.map(function (t) {
        return '<div class="pg-item">' + garageThumbHtml(garagePhotoUrl(t, 'tool')) +
          '<div class="pg-grow"><b>' + esc(t.name || '道具') + '</b>' +
          '<small>' + esc(t.workTypes || t.category || '') + (t.status ? (' ／ ' + esc(t.status)) : '') + '</small></div></div>';
      }).join('');
    }
    var rows = (state.inspections || []).filter(function (r) {
      if (!q) return true;
      return [r.machineName, r.inspectionType, r.summary, r.inspector, r.comment].join(' ').toLowerCase().indexOf(q) >= 0;
    }).slice().sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    });
    if (!rows.length) return '<div class="pg-empty">点検履歴はまだありません</div>';
    return rows.slice(0, 60).map(function (r) {
      var warn = /要整備|異常|故障/.test(String(r.summary || '')) || Number(r.abnormalCount) > 0;
      var machine = machineById(r.machineId);
      return '<div class="pg-item">' + garageThumbHtml(garagePhotoUrl(machine, 'machine')) +
        '<div class="pg-grow">' +
        '<div class="pg-item-title-row"><span class="pg-pill ' + (warn ? 'is-danger' : 'is-green') + '">' + esc(r.inspectionType || '点検') + '</span>' +
        '<b>' + esc(r.machineName || r.machineId || '農機') + '</b></div>' +
        '<small>' + esc(r.date || '-') + (r.inspector ? (' ／ ' + esc(r.inspector)) : '') +
        (r.hourMeter !== '' && r.hourMeter != null ? (' ／ ' + esc(r.hourMeter) + 'h') : '') +
        ' ／ ' + esc(r.summary || '-') + '</small></div></div>';
    }).join('');
  }

  /* ---------- STOCK ---------- */
  function filteredStockItems() {
    var items = allInventoryItems();
    var q = state.stockQuery.trim().toLowerCase();
    if (state.stockCat === '残少') {
      items = items.filter(isLowStock);
    } else if (state.stockCat && state.stockCat !== 'すべて') {
      items = items.filter(function (it) { return String(it.category || '') === state.stockCat; });
    }
    if (q) {
      items = items.filter(function (it) {
        return [it.name, it.category, it.maker, it.note].join(' ').toLowerCase().indexOf(q) >= 0;
      });
    }
    return items;
  }

  function renderStock() {
    var lowCount = lowStockItems().length;
    var items = filteredStockItems();
    var html = '<div class="pg-view"><section class="pg-card">';
    html += '<div class="pg-card-head"><h2>ストック</h2>';
    html += '<button type="button" class="pg-btn sm secondary" id="pgInvFullBtn">詳細管理</button></div>';
    html += searchBarHtml('pgStockSearch', state.stockQuery, '品名・分類・メーカーで検索');
    html += '<div class="pg-chiprow">';
    html += '<button type="button" class="pg-chip' + (state.stockCat === 'すべて' ? ' is-on' : '') + '" data-stockcat="すべて">すべて</button>';
    html += '<button type="button" class="pg-chip is-warn' + (state.stockCat === '残少' ? ' is-on' : '') + '" data-stockcat="残少">⚠ 残少' + (lowCount ? ' (' + lowCount + ')' : '') + '</button>';
    STOCK_CATS.forEach(function (c) {
      html += '<button type="button" class="pg-chip' + (state.stockCat === c ? ' is-on' : '') + '" data-stockcat="' + esc(c) + '">' + esc(c) + '</button>';
    });
    html += '</div><div class="pg-list" id="pgStockList">';
    html += renderStockItemsHtml(items);
    html += '</div>';
    if (isAdmin()) html += '<button type="button" class="pg-btn" id="pgNewStockBtn">＋ 品目を登録</button>';
    html += '<button type="button" class="pg-btn secondary" id="pgStockInBtn">購入時の入庫登録（詳細画面）</button>';
    html += '</section></div>';
    $('pgMain').innerHTML = html;
  }

  function stockPhotoUrl(it) {
    if (!it) return '';
    var primary = it.photo || (Array.isArray(it.photos) && it.photos[0]) || '';
    return toDriveThumbUrl(firstPhotoRaw_(primary, it.photo2));
  }

  function renderStockItemsHtml(items) {
    if (!items.length) return '<div class="pg-empty">該当する在庫品目はありません</div>';
    return items.map(function (it) {
      var stock = Number(it.stock) || 0;
      var min = Number(it.minStock) || 0;
      var isZero = stock <= 0;
      var low = isLowStock(it);
      var pct = min > 0 ? Math.min(100, Math.round((stock / (min * 2)) * 100)) : (stock > 0 ? 100 : 0);
      var barCls = isZero ? 'is-zero' : (low ? 'is-low' : '');
      var qtyCls = isZero ? 'is-zero' : (low ? 'is-low' : '');
      return '<button type="button" class="pg-item" data-stockid="' + esc(it.id) + '">' +
        garageThumbHtml(stockPhotoUrl(it)) +
        '<div class="pg-grow"><div class="pg-item-title-row"><b>' + esc(it.name) + '</b>' +
        (isZero ? '<span class="pg-pill is-danger">在庫切れ</span>' : (low ? '<span class="pg-pill is-warn">残少</span>' : '')) + '</div>' +
        '<small>' + esc(it.category || '未分類') + (min > 0 ? (' ／ 最低 ' + fmtNum(min) + esc(it.stockUnit || '')) : '') + '</small>' +
        (min > 0 ? '<div class="pg-bar"><i class="' + barCls + '" style="width:' + pct + '%"></i></div>' : '') +
        '</div>' +
        '<div class="pg-item-right"><div class="pg-stock-qty ' + qtyCls + '">' + fmtNum(stock) + '<small>' + esc(it.stockUnit || '') + '</small></div></div>' +
        '</button>';
    }).join('');
  }

  function renderCurrentTab() {
    var main = $('pgMain');
    var app = $('pgApp');
    if (main) main.classList.toggle('is-map', state.tab === 'map');
    if (app) app.classList.toggle('is-map-tab', state.tab === 'map');
    if (state.tab === 'home') renderHome();
    else if (state.tab === 'log') renderLog();
    else if (state.tab === 'map') renderMap();
    else if (state.tab === 'garage') renderGarage();
    else if (state.tab === 'stock') renderStock();
  }

  function setTab(tab) {
    if (state.tab !== tab) nativeHaptic('tap');
    if (state.tab === 'map' && tab !== 'map') suspendJmguideRainRadar();
    state.tab = tab;
    document.querySelectorAll('.pg-bottom button').forEach(function (btn) {
      var on = btn.getAttribute('data-tab') === tab;
      btn.classList.toggle('is-on', on);
      if (on) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    renderCurrentTab();
    if (tab !== 'map') window.scrollTo({ top: 0, behavior: 'instant' });
  }

  /* ---------- Form Helpers ---------- */
  function fieldOptions(selected) {
    return fields().map(function (f) {
      return '<option value="' + esc(f.id) + '"' + (String(f.id) === String(selected) ? ' selected' : '') + '>' + esc(f.name) + '</option>';
    }).join('');
  }

  function memberOptions() {
    var members = ((state.init && state.init.pdl && state.init.pdl.userLocations) || []);
    return members.map(function (m) {
      return '<option value="' + esc(m.userName || m.userId) + '">' + esc(m.userName || m.userId) + '</option>';
    }).join('');
  }

  function invDatalistHtml(id, cat) {
    var items = allInventoryItems().filter(function (it) { return !cat || it.category === cat; });
    var opts = items.map(function (it) { return '<option value="' + esc(it.name) + '">'; }).join('');
    return '<datalist id="' + id + '">' + opts + '</datalist>';
  }

  function cropDatalistHtml() {
    var seen = {};
    workRecords().forEach(function (r) { if (r.crop) seen[r.crop] = true; });
    (state.cultivation || []).forEach(function (r) {
      var d = r.data || r;
      if (d.cropName || d.crop) seen[d.cropName || d.crop] = true;
    });
    return '<datalist id="pgCropList">' + Object.keys(seen).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>';
  }

  /* ---------- Sheets: Work Log ---------- */
  function openLogForm(prefill) {
    if (global.JMGuideWorkLog && typeof JMGuideWorkLog.openForm === 'function') {
      JMGuideWorkLog.openForm(prefill || {});
      return;
    }
    var pf = (prefill && typeof prefill === 'object') ? prefill : {};
    var selectedField = pf.fieldId || state.logFilterField || '';
    var workVal = pf.workName || WORK_PRESETS[0];

    var html = '<label class="pg-label">作業種別（ワンタップ選択）</label>';
    html += '<div class="pg-chiprow is-wrap" id="pgWorkChips">';
    WORK_PRESETS.forEach(function (w) {
      html += '<button type="button" class="pg-chip' + (w === workVal ? ' is-on' : '') + '" data-workchip="' + esc(w) + '">' + esc(w) + '</button>';
    });
    html += '</div>';
    html += '<input class="pg-input" id="pgLogWork" value="' + esc(workVal) + '" placeholder="作業名">';

    html += '<div class="pg-grid-2">';
    html += '<div><label class="pg-label">日付</label><input class="pg-input" id="pgLogDate" type="date" value="' + esc(pf.date || todayYmd()) + '"></div>';
    html += '<div><label class="pg-label">作物</label><input class="pg-input" id="pgLogCrop" list="pgCropList" value="' + esc(pf.crop || '') + '" placeholder="例: キャベツ"></div>';
    html += '</div>';

    html += '<label class="pg-label">圃場</label><select class="pg-select" id="pgLogField">' + fieldOptions(selectedField) + '</select>';

    html += '<div class="pg-grid-qty"><div><label class="pg-label">農薬名</label><input class="pg-input" id="pgLogPest" list="pgInvPest" value="' + esc(pf.pestName || '') + '" placeholder="在庫品名と一致で自動減算"></div>' +
      '<div><label class="pg-label">量</label><input class="pg-input" id="pgLogPestAmt" type="number" step="0.01" value="' + esc(pf.pestAmt || '') + '" placeholder="0"></div></div>';

    html += '<div class="pg-grid-qty"><div><label class="pg-label">肥料名</label><input class="pg-input" id="pgLogFert" list="pgInvFert" value="' + esc(pf.fertName || '') + '" placeholder="使った肥料"></div>' +
      '<div><label class="pg-label">量</label><input class="pg-input" id="pgLogFertAmt" type="number" step="0.01" value="' + esc(pf.fertAmt || '') + '" placeholder="0"></div></div>';

    html += '<div class="pg-grid-qty"><div><label class="pg-label">燃料・その他資材</label><input class="pg-input" id="pgLogMat" list="pgInvOther" value="' + esc(pf.matName || '') + '" placeholder="例: 軽油"></div>' +
      '<div><label class="pg-label">量</label><input class="pg-input" id="pgLogMatAmt" type="number" step="0.01" value="' + esc(pf.matAmt || '') + '" placeholder="0"></div></div>';

    html += '<label class="pg-label">メモ</label><textarea class="pg-textarea" id="pgLogMemo" placeholder="生育状況・天候・気づきなど">' + esc(pf.comment || '') + '</textarea>';
    html += '<p class="pg-muted" style="margin-top:8px;">保存すると名前が一致した在庫から自動で引き落とします。</p>';
    html += '<button type="button" class="pg-btn" id="pgSaveLogBtn">記録を保存</button>';
    html += cropDatalistHtml() + invDatalistHtml('pgInvPest', '農薬') + invDatalistHtml('pgInvFert', '肥料') + invDatalistHtml('pgInvOther', '');
    openSheet('作業記録を登録', html, 'log-form');
  }

  async function saveLog() {
    var fieldId = $('pgLogField').value;
    var field = fieldById(fieldId);
    if (!field) { toast('圃場を選んでください', true); return; }
    var workName = $('pgLogWork').value.trim();
    if (!workName) { toast('作業名を入力してください', true); return; }
    var pestName = $('pgLogPest').value.trim();
    var fertName = $('pgLogFert').value.trim();
    var matName = $('pgLogMat').value.trim();
    var pestAmt = $('pgLogPestAmt').value;
    var fertAmt = $('pgLogFertAmt').value;
    var matAmt = $('pgLogMatAmt').value;
    var usedPesticides = pestName ? [{ name: pestName, amount: pestAmt, unit: '' }] : [];
    var mats = [];
    if (fertName) mats.push(fertName + ': ' + (fertAmt || 0));
    if (matName) mats.push(matName + ': ' + (matAmt || 0));
    var data = {
      workDate: $('pgLogDate').value,
      workName: workName,
      crop: $('pgLogCrop').value.trim(),
      comment: $('pgLogMemo').value.trim(),
      usedPesticides: usedPesticides,
      usedMaterials: mats.length ? ('【使用資材】\n・' + mats.join('\n・')) : '',
      fertilizerName: fertName,
      fertilizerAmount: fertAmt,
      fuelName: matName,
      fuelAmount: matAmt
    };
    var btn = $('pgSaveLogBtn');
    btn.disabled = true;
    btn.textContent = '保存中...';
    try {
      var res = await call('saveRecord', {
        id: fieldId,
        name: field.name,
        recordType: 'work',
        author: state.userName,
        data: data
      });
      closeSheet();
      await loadStage1();
      state.logSubTab = 'work';
      if (state.tab === 'log') renderLog();
      else renderCurrentTab();
      var unmatched = res && res.inventoryUnmatched;
      nativeHaptic('confirm');
      if (unmatched && unmatched.length) toast('記録しました（在庫未登録: ' + unmatched.join('、') + '）');
      else toast('記録し、一致した在庫を引き落としました');
    } catch (e) {
      toast((e && e.message) || '保存に失敗しました', true);
      btn.disabled = false;
      btn.textContent = '記録を保存';
    }
  }

  function openLogDetail(rec) {
    if (global.JMGuideWorkLog && typeof JMGuideWorkLog.openDetail === 'function') {
      JMGuideWorkLog.openDetail(rec);
      return;
    }
    if (!rec) return;
    var pestStr = (rec.pesticides || []).map(function (p) { return (p.name || '') + (p.amount ? (' ' + p.amount + (p.unit || '')) : ''); }).join('、');
    var html = '<dl class="pg-detail-grid">';
    html += '<dt>日付</dt><dd>' + esc(rec.ymd || rec.date || '-') + '</dd>';
    html += '<dt>圃場</dt><dd>' + esc(rec.fieldName || '-') + '</dd>';
    html += '<dt>作業</dt><dd><span class="pg-pill ' + workPillClass(rec.workName) + '">' + esc(rec.workName || '作業') + '</span></dd>';
    html += '<dt>作物</dt><dd>' + esc(rec.crop || '-') + '</dd>';
    html += '<dt>記録者</dt><dd>' + esc(rec.author || '-') + '</dd>';
    if (pestStr) html += '<dt>農薬</dt><dd>' + esc(pestStr) + '</dd>';
    if (rec.materials) html += '<dt>資材</dt><dd>' + esc(String(rec.materials).replace(/\n/g, ' / ')) + '</dd>';
    if (rec.comment) html += '<dt>メモ</dt><dd>' + esc(rec.comment) + '</dd>';
    html += '</dl>';
    html += '<button type="button" class="pg-btn secondary" id="pgDupLogBtn" data-id="' + esc(rec.id) + '">同じ内容でもう1件記録</button>';
    html += '<button type="button" class="pg-btn danger" id="pgDelLogBtn" data-id="' + esc(rec.id) + '" data-field="' + esc(rec.fieldId) + '">この記録を削除</button>';
    openSheet(rec.workName || '作業記録', html, 'log-detail');
  }

  async function deleteLog(id, fieldId) {
    if (!confirm('この記録を削除しますか？ 引き落とした在庫は戻します。')) return;
    try {
      await call('deleteRecordItem', { id: fieldId, recordId: id, userName: state.userName });
      closeSheet();
      await loadStage1();
      renderCurrentTab();
      toast('記録を削除し、在庫を戻しました');
    } catch (e) {
      toast((e && e.message) || '削除できませんでした', true);
    }
  }

  function openSowForm() {
    var html = '<label class="pg-label">播種日</label><input class="pg-input" id="pgSowDate" type="date" value="' + todayYmd() + '">';
    html += '<div class="pg-grid-2">';
    html += '<div><label class="pg-label">作物</label><input class="pg-input" id="pgSowCrop" list="pgCropList" placeholder="例: キャベツ"></div>';
    html += '<div><label class="pg-label">品種</label><input class="pg-input" id="pgSowVar" placeholder="例: 彩音"></div>';
    html += '</div>';
    html += '<div class="pg-grid-2">';
    html += '<div><label class="pg-label">TAG</label><input class="pg-input" id="pgSowTag" placeholder="管理番号など"></div>';
    html += '<div><label class="pg-label">枚数</label><input class="pg-input" id="pgSowTrays" type="number" value="1"></div>';
    html += '</div>';
    html += '<button type="button" class="pg-btn" id="pgSaveSowBtn">播種を記録</button>';
    html += cropDatalistHtml();
    openSheet('育苗・播種記録', html, 'sow-form');
  }

  async function saveSow() {
    var crop = $('pgSowCrop').value.trim();
    if (!crop) { toast('作物を入力してください', true); return; }
    var btn = $('pgSaveSowBtn');
    btn.disabled = true;
    try {
      await call('saveSowingRecord', {
        userName: state.userName,
        sowingRecord: {
          sowingDate: $('pgSowDate').value,
          cropName: crop,
          variety: $('pgSowVar').value.trim(),
          tag: $('pgSowTag').value.trim(),
          trays: Number($('pgSowTrays').value) || 0
        }
      });
      closeSheet();
      await loadStage2();
      state.logSubTab = 'sow';
      if (state.tab === 'log') renderLog();
      toast('播種記録を保存しました');
    } catch (e) {
      toast((e && e.message) || '保存に失敗しました', true);
      btn.disabled = false;
    }
  }

  /* ---------- Sheets: Manuals ---------- */
  var PG_VIDEO_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  var PG_VIDEO_RATE_KEY = 'passionMapManualVideoRate';

  function getPgVideoRate() {
    try {
      var v = Number(localStorage.getItem(PG_VIDEO_RATE_KEY));
      if (PG_VIDEO_SPEEDS.indexOf(v) >= 0) return v;
    } catch (e) {}
    return 1;
  }

  function setPgVideoRate(rate) {
    var r = Number(rate);
    if (PG_VIDEO_SPEEDS.indexOf(r) < 0) r = 1;
    try { localStorage.setItem(PG_VIDEO_RATE_KEY, String(r)); } catch (e) {}
    return r;
  }

  function formatPgDuration(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    if (!s) return '';
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function filterManualsByQuery(q) {
    var key = String(q || '').trim().toLowerCase();
    return (state.manuals || []).filter(function (m) {
      if (!key) return true;
      var vids = Array.isArray(m.videos) ? m.videos : [];
      var vidText = vids.map(function (v) { return (v && v.title || '') + ' ' + (v && v.caption || ''); }).join(' ');
      return [m.title, m.summary, m.category, (m.crops || []).join(' '), (m.workNames || []).join(' '), vidText].join(' ').toLowerCase().indexOf(key) >= 0;
    });
  }

  function openManuals() {
    stopSheetVideos();
    var list = filterManualsByQuery(state.manualQuery);
    var html = searchBarHtml('pgManualSearch', state.manualQuery, 'マニュアルを検索');
    html += '<div class="pg-list" id="pgManualList">';
    html += renderManualListHtml(list);
    html += '</div>';
    openSheet('マニュアル', html, 'manuals');
  }

  function renderManualListHtml(list) {
    if (!list.length) return '<div class="pg-empty">該当するマニュアルはありません</div>';
    return list.map(function (m) {
      var isAlert = m.manualType === 'damage_alert';
      var vids = Array.isArray(m.videos) ? m.videos.filter(function (v) { return v && v.url; }) : [];
      return '<button type="button" class="pg-item" data-manual="' + esc(m.id) + '">' +
        '<div class="pg-grow"><div class="pg-item-title-row">' +
        (isAlert ? '<span class="pg-pill is-warn">注意喚起</span>' : (m.category ? '<span class="pg-pill">' + esc(m.category) + '</span>' : '')) +
        (vids.length ? '<span class="pg-pill pg-pill-video">🎬 動画</span>' : '') +
        '<b>' + esc(m.title) + '</b></div>' +
        '<small>' + esc(m.summary || ((m.steps || []).length + ' ステップ')) + '</small></div>' +
        '<span class="pg-item-chev">›</span></button>';
    }).join('');
  }

  function openManualDetail(id) {
    var m = (state.manuals || []).find(function (x) { return String(x.id) === String(id); });
    if (!m) return;
    var html = '<button type="button" class="pg-chip" id="pgBackManuals" style="margin-bottom:10px;">← 一覧へ戻る</button>';
    if (m.summary) html += '<p class="pg-muted">' + esc(m.summary) + '</p>';
    if (m.notice) html += '<div class="pg-note">⚠️ ' + esc(m.notice) + '</div>';
    var videos = Array.isArray(m.videos) ? m.videos.filter(function (v) { return v && v.url; }) : [];
    if (videos.length) {
      var rate = getPgVideoRate();
      html += '<div class="pg-video-list">';
      videos.forEach(function (v, idx) {
        var dur = formatPgDuration(v.durationSec);
        var btns = PG_VIDEO_SPEEDS.map(function (r) {
          var label = r === 1 ? '1.0x' : (String(r).indexOf('.') >= 0 ? r + 'x' : r + '.0x');
          var active = Math.abs(r - rate) < 0.01 ? ' is-active' : '';
          return '<button type="button" class="pg-speed-btn' + active + '" data-pg-video-rate="' + r + '">' + label + '</button>';
        }).join('');
        html += '<div class="pg-video-card">' +
          '<div class="pg-video-head"><b>🎬 ' + esc(v.title || ('動画 ' + (idx + 1))) + '</b>' + (dur ? '<span class="pg-pill">' + esc(dur) + '</span>' : '') + '</div>' +
          '<video class="pg-manual-video" controls playsinline preload="metadata"' + (v.posterUrl ? ' poster="' + esc(v.posterUrl) + '"' : '') + ' src="' + esc(v.url) + '"></video>' +
          '<div class="pg-video-speed-bar"><span class="pg-video-speed-label">再生速度:</span>' + btns + '</div>' +
          (v.caption ? '<div class="pg-video-cap">' + esc(v.caption) + '</div>' : '') +
        '</div>';
      });
      html += '</div>';
    }
    html += '<div class="pg-list">';
    (m.steps || []).forEach(function (s, i) {
      var text = typeof s === 'string' ? s : (s.text || s.title || s.body || '');
      html += '<div class="pg-item"><span class="jg-step-num">' + (i + 1) + '</span><div class="pg-grow"><b>手順 ' + (i + 1) + '</b><small>' + esc(text) + '</small></div></div>';
    });
    html += '</div>';
    var photos = (m.photos || []).map(function (p) { return typeof p === 'string' ? p : (p && (p.url || p.src || p.dataUrl)) || ''; }).filter(Boolean);
    if (photos.length) {
      html += '<div class="pg-photo-grid">';
      photos.slice(0, 8).forEach(function (u) {
        html += '<img src="' + esc(u) + '" alt="マニュアル写真" loading="lazy">';
      });
      html += '</div>';
    }
    openSheet(m.title || 'マニュアル', html, 'manual-detail');
    var sheetBody = $('pgSheetBody');
    if (sheetBody) {
      var savedRate = getPgVideoRate();
      sheetBody.querySelectorAll('video.pg-manual-video').forEach(function (vidEl) {
        try { vidEl.playbackRate = savedRate; } catch (e) {}
        vidEl.addEventListener('loadedmetadata', function () {
          try { vidEl.playbackRate = getPgVideoRate(); } catch (e) {}
        });
        vidEl.addEventListener('play', function () {
          try { vidEl.playbackRate = getPgVideoRate(); } catch (e) {}
        });
      });
    }
  }

  /* ---------- Sheets: Reports ---------- */
  function formatReportMetric(label, val) {
    var num = Number(val) || 0;
    if (/給油/.test(label)) return fmtNum(num) + ' L';
    if (/数量|出庫/.test(label)) return fmtNum(num);
    return '¥' + fmtNum(Math.round(num));
  }

  async function openReports(year) {
    var y = Number(year) || state.reportYear || new Date().getFullYear();
    state.reportYear = y;
    var thisYear = new Date().getFullYear();
    openSheet('データ / レポート', '<div class="pg-skel pg-skel-card"></div><div class="pg-skel pg-skel-card"></div>', 'report');
    try {
      state.report = await call('pguide_getReportBundle', { year: y });
    } catch (e) {
      state.report = { success: false, message: (e && e.message) || '集計できませんでした' };
    }
    var r = state.report || {};
    var html = '<div class="pg-chiprow">';
    [thisYear, thisYear - 1].forEach(function (yr) {
      html += '<button type="button" class="pg-chip' + (yr === y ? ' is-on' : '') + '" data-repyear="' + yr + '">' + yr + '年</button>';
    });
    html += '</div>';

    if (!r.success) {
      html += '<p class="pg-error">' + esc(r.message || 'レポートを取得できませんでした') + '</p>';
    } else {
      var profit = Number(r.profitYen) || 0;
      html += '<div class="pg-kpis">';
      html += '<div class="pg-kpi"><b>¥' + fmtNum(r.salesYen || 0) + '</b><span>売上</span></div>';
      html += '<div class="pg-kpi"><b>¥' + fmtNum(r.expenseYen || 0) + '</b><span>経費</span></div>';
      html += '<div class="pg-kpi"><b class="' + (profit >= 0 ? 'is-plus' : 'is-minus') + '">¥' + fmtNum(profit) + '</b><span>収支</span></div>';
      html += '</div>';

      var yc = r.yieldCompare || [];
      html += '<h3 style="font-size:14px;margin:12px 0 6px;">昨年との収量比較</h3>';
      if (!yc.length) {
        html += '<div class="pg-empty">収量データがありません</div>';
      } else {
        var maxVal = 1;
        yc.forEach(function (row) {
          maxVal = Math.max(maxVal, Number(row.thisYear) || 0, Number(row.lastYear) || 0);
        });
        html += '<div class="pg-ybars">';
        yc.forEach(function (row) {
          var tw = Math.round(((Number(row.thisYear) || 0) / maxVal) * 100);
          var lw = Math.round(((Number(row.lastYear) || 0) / maxVal) * 100);
          html += '<div><div class="pg-ybar-head"><b>' + esc(row.crop) + '</b><span>' + y + '年: ' + fmtNum(row.thisYear) + ' ／ 昨年: ' + fmtNum(row.lastYear) + '</span></div>';
          html += '<div class="pg-ybar-track"><i class="pg-ybar-fill" style="width:' + tw + '%"></i></div>';
          html += '<div class="pg-ybar-track"><i class="pg-ybar-fill is-last" style="width:' + lw + '%"></i></div></div>';
        });
        html += '</div>';
      }

      html += '<h3 style="font-size:14px;margin:14px 0 6px;">農機・資材コスト / 使用量</h3>';
      html += '<table class="pg-table"><tr><th>区分</th><th class="is-num">数値</th></tr>';
      (r.costRows || []).forEach(function (row) {
        html += '<tr><td>' + esc(row.label) + '</td><td class="is-num">' + esc(formatReportMetric(String(row.label || ''), row.yen)) + '</td></tr>';
      });
      if (!(r.costRows || []).length) html += '<tr><td colspan="2" style="color:var(--muted);">データがありません</td></tr>';
      html += '</table>';
    }
    openSheet('データ / レポート（' + y + '年）', html, 'report');
  }

  /* ---------- Sheets: Calendar / Tasks ---------- */
  function openTaskDetail(task) {
    if (!task) return;
    var dStr = task.schedDateYmd || task.schedDate || task.date || '';
    var html = '<dl class="pg-detail-grid">';
    html += '<dt>作業</dt><dd><b>' + esc(task.workName || task.work || '予定') + '</b></dd>';
    html += '<dt>日付</dt><dd>' + esc(dStr || '-') + ' ' + relativeDateBadge(dStr) + '</dd>';
    html += '<dt>圃場</dt><dd>' + esc(task.fieldName || task.field || '-') + '</dd>';
    html += '<dt>作物</dt><dd>' + esc(task.cropName || task.crop || '-') + '</dd>';
    html += '<dt>担当</dt><dd>' + esc(task.person || '未設定') + '</dd>';
    if (task.notes || task.comment) html += '<dt>メモ</dt><dd>' + esc(task.notes || task.comment) + '</dd>';
    html += '</dl>';
    var matchedField = fields().find(function (f) {
      return String(f.id) === String(task.polyId || '') || f.name === (task.fieldName || task.field || '');
    });
    html += '<button type="button" class="pg-btn" id="pgTaskToLogBtn" ' +
      'data-work="' + esc(task.workName || task.work || '') + '" ' +
      'data-field="' + esc(matchedField ? matchedField.id : '') + '" ' +
      'data-crop="' + esc(task.cropName || task.crop || '') + '">この予定から作業ログを登録</button>';
    html += '<button type="button" class="pg-btn secondary" id="pgTaskAllCalBtn">カレンダー一覧を見る</button>';
    openSheet('予定の詳細', html, 'task-detail');
  }

  function openCalendar(expandForm) {
    var all = pendingSchedules('all');
    var list = pendingSchedules(state.calFilter === 'mine' ? 'mine' : 'all');
    var html = '<div class="pg-chiprow">';
    html += '<button type="button" class="pg-chip' + (state.calFilter === 'all' ? ' is-on' : '') + '" data-calfilter="all">全体 (' + all.length + ')</button>';
    html += '<button type="button" class="pg-chip' + (state.calFilter === 'mine' ? ' is-on' : '') + '" data-calfilter="mine">自分担当</button>';
    html += '</div>';

    html += '<details class="pg-adv-toggle"' + (expandForm ? ' open' : '') + ' style="margin-bottom:12px;">';
    html += '<summary style="color:var(--accent);">＋ 新しい予定を追加</summary>';
    html += '<div class="pg-adv-body">';
    html += '<div class="pg-grid-2">';
    var calWorks = (global.JMGuideWorkLog && JMGuideWorkLog.workNameOptions) ? JMGuideWorkLog.workNameOptions() : WORK_PRESETS;
    html += '<div><label class="pg-label">作業</label><select class="pg-select" id="pgCalWork">' + calWorks.map(function (w) { return '<option>' + esc(w) + '</option>'; }).join('') + '</select></div>';
    html += '<div><label class="pg-label">日付</label><input class="pg-input" id="pgCalDate" type="date" value="' + todayYmd() + '"></div>';
    html += '</div>';
    html += '<label class="pg-label">圃場</label><select class="pg-select" id="pgCalField"><option value="">指定なし</option>' + fieldOptions() + '</select>';
    html += '<div class="pg-grid-2">';
    html += '<div><label class="pg-label">担当者</label><select class="pg-select" id="pgCalPerson"><option value="">未設定</option>' + memberOptions() + '</select></div>';
    html += '<div><label class="pg-label">作物</label><input class="pg-input" id="pgCalCrop" list="pgCropList"></div>';
    html += '</div>';
    html += '<button type="button" class="pg-btn" id="pgSaveCalBtn">予定を追加する</button>';
    html += cropDatalistHtml();
    html += '</div></details>';

    html += '<div class="pg-list">';
    if (!list.length) html += '<div class="pg-empty">未完了の予定はありません</div>';
    list.slice(0, 50).forEach(function (t) {
      var idx = all.indexOf(t);
      var dStr = t.schedDateYmd || t.schedDate || t.date || '';
      html += '<button type="button" class="pg-item" data-cal-idx="' + idx + '">' +
        '<div class="pg-grow"><div class="pg-item-title-row"><b>' + esc(t.workName || '予定') + '</b>' + relativeDateBadge(dStr) + '</div>' +
        '<small>' + esc(dStr) + (t.fieldName ? (' ／ ' + esc(t.fieldName)) : '') + ' ／ 担当: ' + esc(t.person || '未設定') + '</small></div>' +
        '<span class="pg-item-chev">›</span></button>';
    });
    html += '</div>';
    openSheet('タスク / カレンダー', html, 'calendar');
  }

  async function saveCalendar() {
    var field = fieldById($('pgCalField').value);
    var btn = $('pgSaveCalBtn');
    btn.disabled = true;
    try {
      await call('addWorkSchedule', {
        workName: $('pgCalWork').value,
        fieldName: field ? field.name : '',
        polyId: field ? field.id : '',
        cropName: $('pgCalCrop').value.trim(),
        schedDate: $('pgCalDate').value,
        person: $('pgCalPerson').value,
        userName: state.userName
      });
      state.schedule = await call('getScheduleData', {});
      closeSheet();
      if (state.tab === 'home') renderHome();
      toast('予定を追加しました');
    } catch (e) {
      toast((e && e.message) || '予定を追加できませんでした', true);
      btn.disabled = false;
    }
  }

  /* ---------- Sheets: Stock ---------- */
  function updateMovePreview() {
    var item = state.activeMoveItem;
    var el = $('pgMovePreview');
    var qtyEl = $('pgMoveQty');
    if (!item || !el || !qtyEl) return;
    var cur = Number(item.stock) || 0;
    var qty = Number(qtyEl.value) || 0;
    var op = state.activeMoveOp || '入庫';
    var next = op === '入庫' ? (cur + qty) : (op === '出庫' ? (cur - qty) : qty);
    next = Math.round(next * 100) / 100;
    el.textContent = fmtNum(next) + (item.stockUnit || '');
    el.classList.toggle('is-warn', next < 0);
    var submit = $('pgMoveSubmitBtn');
    if (submit) submit.textContent = op + 'を記録する';
  }

  function openStockItem(id) {
    var it = allInventoryItems().find(function (x) { return String(x.id) === String(id); });
    if (!it) return;
    state.activeMoveItem = it;
    state.activeMoveOp = '入庫';
    var html = '<p class="pg-muted">' + esc(it.category || '未分類') + ' ／ 現在残 <b>' + fmtNum(it.stock) + esc(it.stockUnit || '') + '</b>' +
      (it.minStock ? ('（最低 ' + fmtNum(it.minStock) + esc(it.stockUnit || '') + '）') : '') + '</p>';
    html += '<div class="pg-seg" id="pgMoveSeg">';
    html += '<button type="button" class="is-on" data-moveop="入庫">入庫（＋）</button>';
    html += '<button type="button" data-moveop="出庫">出庫（−）</button>';
    html += '<button type="button" data-moveop="棚卸">棚卸（＝）</button>';
    html += '</div>';
    html += '<label class="pg-label">数量（' + esc(it.stockUnit || '単位') + '）</label>';
    html += '<input class="pg-input" id="pgMoveQty" type="number" step="0.01" value="1">';
    html += '<div class="pg-chiprow" style="margin-top:8px;">';
    [1, 5, 10, 20].forEach(function (n) {
      html += '<button type="button" class="pg-chip" data-qtyadd="' + n + '">＋' + n + '</button>';
    });
    html += '</div>';
    html += '<div class="pg-preview-box"><span>変更後の残数</span><b id="pgMovePreview"></b></div>';
    html += '<label class="pg-label">メモ（任意）</label><input class="pg-input" id="pgMoveNote" placeholder="購入先・使用理由など">';
    html += '<button type="button" class="pg-btn" id="pgMoveSubmitBtn">入庫を記録する</button>';
    openSheet(it.name, html, 'stock-move');
    updateMovePreview();
  }

  async function moveStock() {
    var it = state.activeMoveItem;
    if (!it) return;
    var op = state.activeMoveOp || '入庫';
    var qty = Number($('pgMoveQty').value);
    if (!isFinite(qty) || qty < 0) { toast('正しい数量を入力してください', true); return; }
    var btn = $('pgMoveSubmitBtn');
    btn.disabled = true;
    try {
      await call('inventory_move', {
        id: it.id,
        op: op,
        qty: qty,
        note: $('pgMoveNote').value.trim(),
        userName: state.userName
      });
      state.inventory = await call('inventory_getAll', {});
      closeSheet();
      renderCurrentTab();
      nativeHaptic('confirm');
      toast(op + 'を記録しました');
    } catch (e) {
      toast((e && e.message) || '在庫を更新できませんでした', true);
      btn.disabled = false;
    }
  }

  function openNewStock() {
    var html = '<label class="pg-label">品名</label><input class="pg-input" id="pgStockName" placeholder="例: 軽油 / ○○肥料">';
    html += '<label class="pg-label">分類</label><select class="pg-select" id="pgStockCat">' +
      STOCK_CATS.map(function (c) { return '<option>' + c + '</option>'; }).join('') + '</select>';
    html += '<div class="pg-grid-2">';
    html += '<div><label class="pg-label">初期在庫</label><input class="pg-input" id="pgStockQty" type="number" step="0.01" value="0"></div>';
    html += '<div><label class="pg-label">単位</label><input class="pg-input" id="pgStockUnit" value="個"></div>';
    html += '</div>';
    html += '<button type="button" class="pg-btn" id="pgSaveStockBtn">品目を登録する</button>';
    openSheet('品目を登録', html, 'stock-new');
  }

  async function saveStockItem() {
    var name = $('pgStockName').value.trim();
    if (!name) { toast('品名を入力してください', true); return; }
    var btn = $('pgSaveStockBtn');
    btn.disabled = true;
    try {
      await call('inventory_saveItem', {
        userName: state.userName,
        item: {
          name: name,
          category: $('pgStockCat').value,
          stock: Number($('pgStockQty').value) || 0,
          stockUnit: $('pgStockUnit').value.trim() || '個'
        }
      });
      state.inventory = await call('inventory_getAll', {});
      closeSheet();
      renderStock();
      toast('品目を登録しました');
    } catch (e) {
      toast((e && e.message) || '登録できませんでした', true);
      btn.disabled = false;
    }
  }

  /* ---------- Sheets: Garage ---------- */
  function openInspect(id, name, type, initialTab) {
    var tab = initialTab || 'form';
    var html = '<div class="pg-chiprow">';
    html += '<button type="button" class="pg-chip' + (tab === 'form' ? ' is-on' : '') + '" data-insptab="form" data-id="' + esc(id) + '" data-name="' + esc(name) + '" data-type="' + esc(type) + '">点検を記録</button>';
    html += '<button type="button" class="pg-chip' + (tab === 'history' ? ' is-on' : '') + '" data-insptab="history" data-id="' + esc(id) + '" data-name="' + esc(name) + '" data-type="' + esc(type) + '">この農機の履歴</button>';
    html += '</div>';
    if (tab === 'form') {
      html += '<label class="pg-label">点検種別</label><select class="pg-select" id="pgInspType"><option>始動前点検</option><option>定期点検</option><option>給油時点検</option></select>';
      html += '<label class="pg-label">アワメータ（任意）</label><input class="pg-input" id="pgInspHour" type="number" step="0.1" placeholder="例: 245.5">';
      html += '<label class="pg-label">結果（ワンタップ入力）</label>';
      html += '<div class="pg-chiprow is-wrap">';
      INSP_SUMMARY_PRESETS.forEach(function (s) {
        html += '<button type="button" class="pg-chip" data-insppreset="' + esc(s) + '">' + esc(s) + '</button>';
      });
      html += '</div>';
      html += '<input class="pg-input" id="pgInspSummary" value="異常なし" placeholder="異常なし など">';
      html += '<label class="pg-label">コメント</label><textarea class="pg-textarea" id="pgInspComment" placeholder="気づいた点があれば入力"></textarea>';
      html += '<button type="button" class="pg-btn" id="pgSaveInspBtn" data-id="' + esc(id) + '" data-name="' + esc(name) + '" data-type="' + esc(type) + '">点検を記録する</button>';
    } else {
      var rows = (state.inspections || []).filter(function (r) { return String(r.machineId) === String(id); })
        .sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
      html += '<div class="pg-list">';
      if (!rows.length) html += '<div class="pg-empty">この農機の点検履歴はありません</div>';
      rows.slice(0, 40).forEach(function (r) {
        html += '<div class="pg-item"><div class="pg-grow"><b>' + esc(r.inspectionType || '点検') + ' ／ ' + esc(r.summary || '-') + '</b>' +
          '<small>' + esc(r.date || '-') + (r.inspector ? (' ／ ' + esc(r.inspector)) : '') +
          (r.hourMeter !== '' && r.hourMeter != null ? (' ／ ' + esc(r.hourMeter) + 'h') : '') +
          (r.comment ? ('<br>' + esc(r.comment)) : '') + '</small></div></div>';
      });
      html += '</div>';
    }
    openSheet(name || '農機点検', html, 'inspect');
  }

  async function saveInspect() {
    var btn = $('pgSaveInspBtn');
    btn.disabled = true;
    try {
      await call('machine_saveInspection', {
        machineId: btn.getAttribute('data-id'),
        machineName: btn.getAttribute('data-name'),
        machineType: btn.getAttribute('data-type'),
        inspectionType: $('pgInspType').value,
        hourMeter: $('pgInspHour').value,
        summary: $('pgInspSummary').value.trim() || '点検',
        comment: $('pgInspComment').value.trim(),
        inspector: state.userName,
        date: todayYmd()
      });
      try {
        var res = await call('machine_loadInspectionRecords', { limit: 80 });
        state.inspections = Array.isArray(res) ? res : ((res && res.records) || []);
      } catch (e2) {}
      closeSheet();
      if (state.tab === 'garage') renderGarage();
      nativeHaptic('confirm');
      toast('点検記録を保存しました');
    } catch (e) {
      toast((e && e.message) || '点検を保存できませんでした', true);
      btn.disabled = false;
    }
  }

  function openNewAsset() {
    var html = '<label class="pg-label">種類</label><select class="pg-select" id="pgAssetKind"><option value="machine">農機</option><option value="vehicle">車両</option><option value="tool">道具</option></select>';
    html += '<label class="pg-label">名称 / 型式</label><input class="pg-input" id="pgAssetName" placeholder="例: クボタ KL34">';
    html += '<label class="pg-label">燃料（農機の場合）</label><input class="pg-input" id="pgAssetFuel" placeholder="軽油 など">';
    html += '<button type="button" class="pg-btn" id="pgSaveAssetBtn">登録する</button>';
    openSheet('ガレージに登録', html, 'asset-new');
  }

  async function saveAsset() {
    var kind = $('pgAssetKind').value;
    var name = $('pgAssetName').value.trim();
    if (!name) { toast('名称を入力してください', true); return; }
    var btn = $('pgSaveAssetBtn');
    btn.disabled = true;
    try {
      if (kind === 'machine') {
        await call('machine_saveMachine', { model: name, name: name, fuel: $('pgAssetFuel').value.trim(), userName: state.userName });
      } else if (kind === 'vehicle') {
        await call('vehicle_saveVehicle', { model: name, vehicleType: name, userName: state.userName });
      } else {
        await call('addToolToMaster', { name: name, userName: state.userName });
      }
      await loadCore();
      closeSheet();
      state.garageSubTab = kind;
      renderGarage();
      toast('登録しました');
    } catch (e) {
      toast((e && e.message) || '登録できませんでした', true);
      btn.disabled = false;
    }
  }

  /* ---------- Sheets: Info / Notifications / Me ---------- */
  function openInfo() {
    var list = global.PASSION_MAP_RELEASES || [];
    var html = '<div class="pg-list">';
    list.slice(0, 30).forEach(function (r) {
      var tags = (r.tags || []).map(function (tg) { return '<span class="pg-tag">' + esc(tg) + '</span>'; }).join('');
      html += '<div class="pg-item"><div class="pg-grow"><b>' + esc(r.date || '') + '</b>' +
        '<small>' + esc(String(r.message || '').replace(/^Manual:\s*/, '')) + '</small>' +
        (tags ? '<div class="pg-tag-list">' + tags + '</div>' : '') + '</div></div>';
    });
    html += '</div>';
    openSheet('更新情報', html, 'info');
  }

  function openBell() {
    var html = '<div class="pg-list">';
    if (!(state.deliveries || []).length) html += '<div class="pg-empty">新しい通知はありません</div>';
    (state.deliveries || []).forEach(function (d) {
      var at = d.created_at ? String(d.created_at).slice(0, 16).replace('T', ' ') : '';
      var p = (d.payload && typeof d.payload === 'object') ? d.payload : {};
      var thumbHtml = p.photoUrl
        ? '<a href="' + esc(p.photoUrl) + '" target="_blank" rel="noopener" class="pg-bell-thumb-link"><img src="' + esc(p.photoUrl) + '" alt="" class="pg-bell-thumb" loading="lazy"></a>'
        : '';
      html += '<div class="pg-item">' + thumbHtml + '<div class="pg-grow"><div class="pg-item-title-row"><b>' + esc(d.title || '通知') + '</b>' +
        (at ? '<small style="margin-left:auto;">' + esc(at) + '</small>' : '') + '</div>' +
        '<small>' + esc(d.body || '') + '</small></div></div>';
    });
    html += '</div><button type="button" class="pg-btn secondary" id="pgNotifySetBtn">通知設定を開く</button>';
    openSheet('アクティビティ通知', html, 'bell');
  }

  function openMe() {
    var initial = String(state.userName || '?').trim().slice(0, 1).toUpperCase();
    var pf = (global.JMGuideApkUpdater && JMGuideApkUpdater.getPlatform) ? JMGuideApkUpdater.getPlatform() : { mode: 'browser', versionName: '' };
    var modeLabel = pf.mode === 'jmguide-apk' ? ('Androidアプリ v' + (pf.versionName || '1.0'))
      : (pf.mode === 'pwa' ? 'ホーム画面アプリ (PWA)'
        : (pf.mode === 'map-apk' ? '情熱MAPアプリ内' : 'Webブラウザ'));

    var ctx = getOrgCtx();
    var displayOrgName = ctx.orgName || state.orgName || ctx.orgSlug || '';

    var html = '<div class="pg-me-hero"><div class="pg-me-avatar">' + esc(initial) + '</div><div>';
    html += '<b>' + esc(state.userName || 'スタッフ') + '</b>';
    html += '<small>' + esc(state.userId) + ' ／ ' + esc(state.role) + (displayOrgName ? (' ／ ' + esc(displayOrgName)) : '') + '</small>';
    html += '</div></div>';

    if (isDeveloper() && global.PassionMapSupabaseBridge && typeof PassionMapSupabaseBridge.listAccessibleOrganizations === 'function') {
      var canHome = !!ctx.isCrossOrg && !!(state.devHomeOrgId || ctx.homeOrgId);
      html += '<div class="pg-dev-org-card' + (ctx.isCrossOrg ? ' is-cross' : '') + '">';
      html += '<div class="pg-dev-org-card-head"><b>🏢 カンパニー横断切替</b>';
      html += '<span class="pg-pill ' + (ctx.isCrossOrg ? 'is-warn' : 'is-purple') + '">' + (ctx.isCrossOrg ? '横断アクセス中' : 'ホーム') + '</span></div>';
      html += '<div class="pg-dev-org-name">' + esc(displayOrgName || 'カンパニー') + '</div>';
      html += '<p class="pg-muted">' + (ctx.orgSlug ? ('code: ' + esc(ctx.orgSlug)) : '開発者用アカウント切替') + '</p>';
      html += '<div class="pg-dev-org-actions">';
      html += '<button type="button" class="pg-btn is-purple" id="pgOpenOrgSwitcherBtn">カンパニーを切替</button>';
      if (canHome) {
        html += '<button type="button" class="pg-btn secondary" id="pgMeReturnHomeOrgBtn">🏠 ホームへ戻る</button>';
      }
      html += '</div></div>';
    }

    var st = (global.JMGuideApkUpdater && JMGuideApkUpdater.getState) ? JMGuideApkUpdater.getState() : null;
    var hasUpdate = !!(pf.mode === 'jmguide-apk' && st && st.hasUpdate && st.latest);
    var latestVer = hasUpdate ? String(st.latest.versionName || '').trim() : '';
    var pillClass = hasUpdate ? 'is-warn' : 'is-green';
    var pillText = hasUpdate
      ? ('v' + (pf.versionName || '') + ' → v' + latestVer)
      : (pf.mode === 'jmguide-apk' ? ('✅ v' + (pf.versionName || '1.1') + ' (最新)') : modeLabel);

    html += '<div class="pg-app-card">';
    html += '<div class="pg-app-card-head"><b>アプリ情報</b><span class="pg-pill ' + pillClass + '">' + esc(pillText) + '</span></div>';
    if (hasUpdate) {
      html += '<p class="pg-muted">' + esc(st.latest.notes || '最新版に更新できます') + '</p>';
    } else if (pf.mode !== 'jmguide-apk') {
      html += '<p class="pg-muted">アプリとして追加すると、通知や全画面起動でより快適になります。</p>';
    }
    html += '<div class="pg-app-actions">';
    if (hasUpdate) {
      html += '<button type="button" class="pg-btn" id="pgUpdateNowBtn">今すぐ更新' + (latestVer ? (' (v' + esc(latestVer) + ')') : '') + '</button>';
    } else if (pf.mode === 'jmguide-apk') {
      html += '<button type="button" class="pg-btn secondary" id="pgCheckUpdateBtn">更新を確認</button>';
    } else {
      html += '<button type="button" class="pg-btn" id="pgMeInstallBtn">導入手順を見る</button>';
    }
    html += '<button type="button" class="pg-btn secondary" id="pgMeShareBtn">URL を共有</button>';
    html += '</div></div>';

    html += '<button type="button" class="pg-btn secondary" id="pgMeSkinBtn">画面設定</button>';
    html += '<button type="button" class="pg-btn secondary" id="pgMeTutorialBtn">📖 チュートリアルをもう一度見る</button>';
    if (isAdmin()) {
      html += '<button type="button" class="pg-btn secondary" id="pgOpenOrgInviteBtn">🎫 スタッフを招待する</button>';
    }
    html += '<button type="button" class="pg-btn secondary" id="pgMeCalBtn">自分の担当予定</button>';
    html += '<button type="button" class="pg-btn secondary" id="pgMeLogBtn">作業ログを見る</button>';
    html += '<a class="pg-btn ghost" href="index.html">総合案内所へ戻る</a>';
    html += '<a class="pg-btn ghost" href="privacy.html">プライバシーポリシー</a>';
    html += '<button type="button" class="pg-btn secondary" id="pgLogoutBtn">ログアウト</button>';

    html += '<div class="pg-danger-zone"><p>危険な操作（取り消せません）</p>';
    html += '<button type="button" class="pg-btn danger" id="pgDeleteAccountBtn">アカウントを削除</button></div>';

    openSheet('マイページ', html, 'me');
  }

  function renderOrgSwitcherListHtml() {
    var q = String(state.devOrgQuery || '').trim().toLowerCase();
    var ctx = getOrgCtx();
    var filtered = (state.devOrgs || []).filter(function (o) {
      if (!q) return true;
      return String(o.name || '').toLowerCase().indexOf(q) >= 0 ||
        String(o.slug || '').toLowerCase().indexOf(q) >= 0;
    });
    if (!filtered.length) return '<div class="pg-empty">該当するカンパニーがありません</div>';
    return filtered.map(function (o) {
      var isCur = (ctx.orgId && o.id === ctx.orgId) || (!ctx.orgId && ctx.orgSlug && o.slug === ctx.orgSlug);
      var badges = '';
      if (isCur) badges += '<span class="pg-pill is-warn">現在</span>';
      if (o.isHome) badges += '<span class="pg-pill is-green">ホーム</span>';
      var memberTxt = (o.memberCount != null) ? (' ／ ' + o.memberCount + '人') : '';
      return '<button type="button" class="pg-item pg-org-item' + (isCur ? ' is-current' : '') + '" data-dev-org-id="' + esc(o.id) + '">' +
        '<div class="pg-grow"><div class="pg-item-title-row"><b>' + esc(o.name || o.slug) + '</b>' + badges + '</div>' +
        '<small>code: ' + esc(o.slug) + esc(memberTxt) + '</small></div>' +
        '<span class="pg-item-chev">›</span></button>';
    }).join('');
  }

  async function openOrgSwitcher(forceReload) {
    if (!global.PassionMapSupabaseBridge || typeof PassionMapSupabaseBridge.listAccessibleOrganizations !== 'function') {
      toast('カンパニー切替機能を利用できません', true);
      return;
    }
    var ctx = getOrgCtx();
    var canHome = !!ctx.isCrossOrg && !!(state.devHomeOrgId || ctx.homeOrgId);
    var html = '<div class="pg-chiprow">';
    html += '<button type="button" class="pg-chip" id="pgBackToMeBtn">← マイページ</button>';
    html += '<button type="button" class="pg-chip" id="pgOrgCreateOpenBtn">➕ 新規作成</button>';
    if (canHome) html += '<button type="button" class="pg-chip is-warn is-on" id="pgOrgReturnHomeBtn">🏠 ホームへ戻る</button>';
    html += '<button type="button" class="pg-chip" id="pgOrgReloadBtn">再読込</button>';
    html += '</div>';
    html += searchBarHtml('pgDevOrgSearch', state.devOrgQuery, 'カンパニー名・コードで検索');
    html += '<div class="pg-list" id="pgDevOrgList">';
    html += (!forceReload && state.devOrgs.length) ? renderOrgSwitcherListHtml() : '<div class="pg-empty">読み込み中...</div>';
    html += '</div>';
    openSheet('カンパニー横断切替', html, 'org-switcher');

    if (forceReload || !state.devOrgs.length) {
      try {
        var res = await PassionMapSupabaseBridge.listAccessibleOrganizations();
        if (!res || res.success === false) {
          var errBox = $('pgDevOrgList');
          if (errBox) errBox.innerHTML = '<div class="pg-error">' + esc((res && res.message) || '一覧の取得に失敗しました') + '</div>';
          return;
        }
        state.devOrgs = Array.isArray(res.organizations) ? res.organizations : [];
        state.devHomeOrgId = String(res.homeOrgId || state.devHomeOrgId || '');
        if (global.PassionMapOrg && typeof global.PassionMapOrg.setHomeOrg === 'function' && (res.homeOrgId || res.homeOrgSlug)) {
          global.PassionMapOrg.setHomeOrg(res.homeOrgSlug || '', res.homeOrgId || '', res.homeOrgName || '');
        }
        if (state.sheetMode === 'org-switcher' && $('pgDevOrgList')) {
          $('pgDevOrgList').innerHTML = renderOrgSwitcherListHtml();
        }
      } catch (e) {
        var failBox = $('pgDevOrgList');
        if (failBox) failBox.innerHTML = '<div class="pg-error">' + esc((e && e.message) || '一覧の取得に失敗しました') + '</div>';
      }
    }
  }

  async function executeOrgSwitch(targetOrgId) {
    if (state.devOrgSwitching || !targetOrgId) return;
    if (!global.PassionMapSupabaseBridge || typeof PassionMapSupabaseBridge.switchOrganization !== 'function') {
      toast('カンパニー切替機能を利用できません', true);
      return;
    }
    var ctx = getOrgCtx();
    if (ctx.orgId && targetOrgId === ctx.orgId) {
      closeSheet();
      return;
    }
    state.devOrgSwitching = true;
    var listEl = $('pgDevOrgList');
    if (listEl) listEl.innerHTML = '<div class="pg-empty">カンパニーを切り替えています...</div>';
    try {
      var sw = await PassionMapSupabaseBridge.switchOrganization(targetOrgId);
      if (!sw || sw.success === false) {
        toast((sw && sw.message) || 'カンパニー切替に失敗しました', true);
        if (listEl) listEl.innerHTML = renderOrgSwitcherListHtml();
        state.devOrgSwitching = false;
        return;
      }
      if (sw.orgSlug && global.PassionMapOrg && typeof global.PassionMapOrg.setCurrentOrg === 'function') {
        global.PassionMapOrg.setCurrentOrg(sw.orgSlug, sw.orgId || '', sw.orgName || '', true);
      }
      if (sw.homeOrgId || sw.homeOrgSlug) {
        state.devHomeOrgId = String(sw.homeOrgId || state.devHomeOrgId || '');
        if (global.PassionMapOrg && typeof global.PassionMapOrg.setHomeOrg === 'function') {
          global.PassionMapOrg.setHomeOrg(sw.homeOrgSlug || '', sw.homeOrgId || '', sw.homeOrgName || '');
        }
      }
      if (sw.orgSlug) localStorage.setItem('passionMapOrgId', sw.orgSlug);
      if (sw.orgName) localStorage.setItem('passionMapOrgName', sw.orgName);
      nativeHaptic('confirm');
      toast('「' + (sw.orgName || sw.orgSlug || '') + '」へ切り替えました');
      location.reload();
    } catch (err) {
      toast((err && err.message) || 'カンパニー切替に失敗しました', true);
      if (listEl) listEl.innerHTML = renderOrgSwitcherListHtml();
      state.devOrgSwitching = false;
    }
  }

  function openOrgCreateSheet() {
    if (!global.PassionMapSupabaseBridge || typeof PassionMapSupabaseBridge.developerCreateOrganization !== 'function') {
      toast('カンパニー作成機能を利用できません', true);
      return;
    }
    var html = '<div class="pg-chiprow">';
    html += '<button type="button" class="pg-chip" id="pgBackToOrgSwitcherBtn">← カンパニー一覧</button>';
    html += '</div>';
    html += '<label class="pg-label" for="pgNewOrgName">カンパニー名（必須・2〜60文字）</label>';
    html += '<input class="pg-input" id="pgNewOrgName" type="text" maxlength="60" placeholder="例: ○○農園">';
    html += '<label class="pg-label" for="pgNewOrgSlug">カンパニーコード（任意・空欄で自動生成）</label>';
    html += '<input class="pg-input" id="pgNewOrgSlug" type="text" maxlength="32" placeholder="例: sample-farm">';
    html += '<label class="pg-label" for="pgNewOrgLoc">初期拠点名（任意・既定: メイン農場）</label>';
    html += '<input class="pg-input" id="pgNewOrgLoc" type="text" maxlength="60" placeholder="例: 本社農場">';
    html += '<label style="display:flex;align-items:center;gap:8px;margin:12px 0 8px;font-size:13px;cursor:pointer;">';
    html += '<input type="checkbox" id="pgNewOrgSwitch" checked> 作成後にこのカンパニーへ切り替える</label>';
    html += '<div id="pgNewOrgMsg" class="pg-error" style="display:none;"></div>';
    html += '<button type="button" class="pg-btn is-purple" id="pgOrgCreateSubmitBtn">作成する</button>';
    openSheet('新規カンパニー作成', html, 'org-create');
    setTimeout(function () {
      var inp = $('pgNewOrgName');
      if (inp) { try { inp.focus(); } catch (e) {} }
    }, 30);
  }

  async function executeOrgCreate() {
    if (state.devOrgCreating || state.devOrgSwitching) return;
    if (!global.PassionMapSupabaseBridge || typeof PassionMapSupabaseBridge.developerCreateOrganization !== 'function') {
      toast('カンパニー作成機能を利用できません', true);
      return;
    }
    var nameInp = $('pgNewOrgName');
    var slugInp = $('pgNewOrgSlug');
    var locInp = $('pgNewOrgLoc');
    var swChk = $('pgNewOrgSwitch');
    var msgEl = $('pgNewOrgMsg');
    var btn = $('pgOrgCreateSubmitBtn');
    var setMsg = function (txt) {
      if (!msgEl) return;
      msgEl.textContent = txt || '';
      msgEl.style.display = txt ? 'block' : 'none';
    };
    var orgName = String(nameInp ? nameInp.value : '').trim();
    var orgSlug = String(slugInp ? slugInp.value : '').trim().toLowerCase();
    var location = String(locInp ? locInp.value : '').trim();
    var switchAfter = !!(swChk && swChk.checked);
    if (!orgName || orgName.length < 2) {
      setMsg('カンパニー名（2〜60文字）を入力してください');
      return;
    }
    if (orgSlug && !/^[a-z0-9][a-z0-9-]{2,30}[a-z0-9]$/.test(orgSlug)) {
      setMsg('コードは4〜32文字の半角英小文字・数字・ハイフンで入力してください');
      return;
    }
    state.devOrgCreating = true;
    if (btn) { btn.disabled = true; btn.textContent = '作成中...'; }
    setMsg('');
    try {
      var res = await PassionMapSupabaseBridge.developerCreateOrganization({
        orgName: orgName,
        orgSlug: orgSlug,
        location: location
      });
      if (!res || res.success === false) {
        setMsg((res && res.message) || 'カンパニー作成に失敗しました');
        return;
      }
      state.devOrgs = [];
      nativeHaptic('confirm');
      if (switchAfter && res.orgId) {
        await executeOrgSwitch(res.orgId);
        return;
      }
      toast('「' + (res.orgName || orgName) + '」を作成しました');
      openOrgSwitcher(true);
    } catch (err) {
      setMsg((err && err.message) || 'カンパニー作成に失敗しました');
    } finally {
      state.devOrgCreating = false;
      if (btn) { btn.disabled = false; btn.textContent = '作成する'; }
    }
  }

  function openOrgInviteSheet() {
    if (!global.PassionMapInvite || typeof global.PassionMapInvite.mountMyPageInvitePanel !== 'function') {
      toast('招待機能モジュールが読み込まれていません', true);
      return;
    }
    var html = '<div class="pg-chiprow">';
    html += '<button type="button" class="pg-chip" id="pgBackToMeBtn">← マイページ</button>';
    html += '</div>';
    html += '<div id="pgInviteSheetMount"></div>';
    openSheet('スタッフを招待する', html, 'org-invite');
    var mount = $('pgInviteSheetMount');
    if (mount) {
      global.PassionMapInvite.mountMyPageInvitePanel(mount, {
        theme: 'dark',
        onToast: function (msg, isErr) { toast(msg, !!isErr); }
      });
    }
  }

  function renderLoginHistoryHint_() {
    try {
      if (global.PassionMapLoginHistory && typeof global.PassionMapLoginHistory.applyToLoginUi === 'function') {
        global.PassionMapLoginHistory.applyToLoginUi({
          container: '#pgLoginHistoryHint',
          buttons: {
            google: '#pgGoogleLoginBtn',
            line: '#pgLineLoginBtn',
            password: '#pgLoginBtn'
          },
          theme: 'jmguide'
        });
      }
    } catch (e) {}
  }

  function logout() {
    try {
      if (!localStorage.getItem('passionMapLoginHistory') && localStorage.getItem('passionMapUserPw') &&
          global.PassionMapLoginHistory && typeof global.PassionMapLoginHistory.record === 'function') {
        global.PassionMapLoginHistory.record('password');
      }
    } catch (eHist) {}
    [
      'passionMapUserId', 'passionMapUserPw', 'passionMapUserName', 'passionMapUserRole',
      'passionMapUserRawRole', 'passionMapSupabaseSession',
      'pMapAdminId', 'pMapAdminPw', 'pMapAdminName', 'pMapAdminOrgId'
    ].forEach(function (k) {
      try { localStorage.removeItem(k); } catch (e) {}
    });
    if (global.PassionMapSupabaseBridge && PassionMapSupabaseBridge.clearSession) {
      try { PassionMapSupabaseBridge.clearSession(); } catch (e2) {}
    }
    location.reload();
  }

  async function deleteAccount() {
    if (!confirm('アカウントを削除します。この操作は取り消せません。よろしいですか？')) return;
    try {
      var res = await call('deleteMyAccount', { userName: state.userName });
      if (!res || !res.success) throw new Error((res && res.message) || '削除できませんでした');
      toast('アカウントを削除しました');
      try { if (global.PassionMapLoginHistory) global.PassionMapLoginHistory.clear(); } catch (eHist) {}
      logout();
    } catch (e) {
      toast((e && e.message) || 'アカウント削除に失敗しました', true);
    }
  }

  /* ---------- Event Binding ---------- */
  function bind() {
    global.getAppMainGoogleMap = function () {
      var m = state.map;
      if (m && typeof m.getCenter === 'function' && m.overlayMapTypes) return m;
      return null;
    };
    global.collectAppFieldPolygonsForRadar = jmguideFieldPolygonsForRadar;
    if (typeof global.showMapSyncToast !== 'function') {
      global.showMapSyncToast = function (msg, kind) {
        toast(msg, kind === 'error');
      };
    }
    document.addEventListener('click', function (ev) {
      var node = ev.target;
      if (!node || !node.closest) return;
      if (!node.closest('#rrMainCloseBtn, #rrModalMainMapBtn')) return;
      setTimeout(syncJmguideRainChrome, 0);
    }, true);
    window.addEventListener('resize', function () {
      syncVisualViewport();
      if (state.tab === 'map' && state.mapRainOn) syncJmguideRainChrome();
    });
    if (global.visualViewport) {
      global.visualViewport.addEventListener('resize', syncVisualViewport);
      global.visualViewport.addEventListener('scroll', syncVisualViewport);
    }
    document.addEventListener('focusin', function () { setTimeout(syncVisualViewport, 50); });
    document.addEventListener('focusout', function () { setTimeout(syncVisualViewport, 80); });
    syncVisualViewport();

    // Login form (Enter submit)
    $('pgLoginForm').onsubmit = async function (ev) {
      ev.preventDefault();
      clearLoginOrgPicker_();
      setLoginStatus_('', false);
      var id = $('pgLoginId').value.trim();
      var pw = $('pgLoginPw').value;
      if (!id || !pw) {
        setLoginStatus_('スタッフIDとパスワードを入力してください', false);
        return;
      }
      var btn = $('pgLoginBtn');
      var orgVal = $('pgLoginOrg').value.trim();
      setLoginButtonsBusy_(true);
      btn.textContent = 'ログイン中...';
      try {
        var res = await loginWith(id, pw, orgVal);
        if (res && res.status === 'select_org' && Array.isArray(res.orgs)) {
          renderLoginOrgPicker_(res.orgs, async function (picked) {
            setLoginButtonsBusy_(true);
            setLoginStatus_('農園へログインしています...', true);
            try {
              var res2 = await loginWith(id, pw, picked.orgSlug);
              if (res2 && res2.success) {
                try { if (global.PassionMapLoginHistory) global.PassionMapLoginHistory.record('password'); } catch (eHist) {}
                setLoginStatus_('', false);
                await enterApp();
              }
            } catch (err2) {
              setLoginStatus_((err2 && err2.message) || 'ログインできませんでした', false);
            } finally {
              setLoginButtonsBusy_(false);
              btn.textContent = 'ログインする';
            }
          });
          setLoginStatus_(res.message || 'ログインする農園を選択してください', true);
          return;
        }
        try { if (global.PassionMapLoginHistory) global.PassionMapLoginHistory.record('password'); } catch (eHist) {}
        await enterApp();
      } catch (e) {
        setLoginStatus_((e && e.message) || 'ログインできませんでした', false);
      } finally {
        setLoginButtonsBusy_(false);
        btn.textContent = 'ログインする';
      }
    };

    $('pgLoginPwToggle').onclick = function () {
      var inp = $('pgLoginPw');
      var show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      this.setAttribute('aria-pressed', show ? 'true' : 'false');
      this.setAttribute('aria-label', show ? 'パスワードを隠す' : 'パスワードを表示');
    };

    if ($('pgGoogleLoginBtn')) $('pgGoogleLoginBtn').onclick = startGoogleLogin_;
    if ($('pgLineLoginBtn')) $('pgLineLoginBtn').onclick = startLineLogin_;

    $('pgLoginInstallBtn').onclick = function () {
      openInstallGuideSheet();
    };
    renderLoginHistoryHint_();

    // Sheet & Keyboard
    $('pgSheetClose').onclick = requestCloseSheet;
    $('pgSheet').onclick = function (ev) { if (ev.target === $('pgSheet')) requestCloseSheet(); };
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (closeTopNativeCadLayer_()) return;
      if (isUne3dPickerOpen()) { closeUne3dFieldPicker(); return; }
      if (isSheetOpen()) requestCloseSheet();
    });
    var sheetFoot = $('pgSheetFoot');
    if (sheetFoot) {
      sheetFoot.onclick = function (ev) {
        if (global.JMGuideWorkLog && JMGuideWorkLog.handleClick(ev)) return;
      };
    }

    // Header actions
    $('pgSyncBtn').onclick = refreshAll;
    $('pgInfoBtn').onclick = openInfo;
    $('pgBellBtn').onclick = openBell;
    $('pgMeBtn').onclick = openMe;

    // Install banner
    $('pgInstallBannerBtn').onclick = function () {
      var pf = (global.JMGuideApkUpdater && JMGuideApkUpdater.getPlatform) ? JMGuideApkUpdater.getPlatform() : { os: 'desktop' };
      if (pf.isAndroid) {
        openInstallGuideSheet('android');
        return;
      }
      if (global.JMGuideApkUpdater && JMGuideApkUpdater.canPromptPwa()) {
        JMGuideApkUpdater.promptPwaInstall().then(function (outcome) {
          if (outcome === 'accepted') {
            $('pgInstallBanner').hidden = true;
            toast('JMGuide をホーム画面に追加しました');
          } else {
            openInstallGuideSheet('pwa');
          }
        });
      } else {
        openInstallGuideSheet();
      }
    };
    $('pgInstallBannerClose').onclick = function () {
      $('pgInstallBanner').hidden = true;
      try { localStorage.setItem(INSTALL_BANNER_DISMISS_KEY, '1'); } catch (e) {}
    };

    // Bottom tabs
    document.querySelectorAll('.pg-bottom button').forEach(function (btn) {
      btn.onclick = function () { setTab(btn.getAttribute('data-tab')); };
    });

    // Main delegated click
    $('pgMain').onclick = function (ev) {
      var el = ev.target;
      if (el.closest('#pgNewLogBtn')) {
        if (state.logSubTab === 'sow') openSowForm();
        else openLogForm();
        return;
      }
      if (el.closest('#pgNewSowBtn')) { openSowForm(); return; }
      if (el.closest('#pgClearLogFilter')) { state.logFilterField = ''; renderLog(); return; }
      if (el.closest('#pgInvFullBtn')) { if (global.InventoryUI) InventoryUI.open(); return; }
      if (el.closest('#pgStockInBtn')) { if (global.InventoryUI) InventoryUI.open(); return; }
      if (el.closest('#pgNewStockBtn')) { openNewStock(); return; }
      if (el.closest('#pgNewAssetBtn')) { openNewAsset(); return; }

      var clearBtn = el.closest('[data-clear-search]');
      if (clearBtn) {
        var tid = clearBtn.getAttribute('data-clear-search');
        if (tid === 'pgLogSearch') { state.logQuery = ''; renderLog(); }
        if (tid === 'pgGarageSearch') { state.garageQuery = ''; renderGarage(); }
        if (tid === 'pgStockSearch') { state.stockQuery = ''; renderStock(); }
        return;
      }

      // Map controls
      if (el.closest('#pgMapWeatherHud')) { openMapWeatherSheet(); return; }
      if (el.closest('#btnRainRadar')) {
        if (typeof global.toggleMainMapRainRadar === 'function') global.toggleMainMapRainRadar();
        else toast('雨雲レーダーを読み込めませんでした', true);
        syncJmguideRainChrome();
        return;
      }
      if (el.closest('#pgMapTypeBtn')) {
        state.mapType = state.mapType === 'hybrid' ? 'roadmap' : 'hybrid';
        if (state.map) state.map.setMapTypeId(state.mapType);
        var tb = $('pgMapTypeBtn');
        if (tb) {
          tb.textContent = state.mapType === 'hybrid' ? '航空写真' : '地図';
          tb.classList.toggle('is-on', state.mapType === 'hybrid');
        }
        return;
      }
      if (el.closest('#btnToggleViewpoint')) { cycleJmguideViewpoint(); return; }
      if (el.closest('#pgMapGpsBtn')) { locateUserOnMap(); return; }
      if (el.closest('#pgMapFindBtn')) {
        state.mapShowFind = !state.mapShowFind;
        var fb = $('pgMapFindBtn');
        if (fb) fb.classList.toggle('is-on', state.mapShowFind);
        renderFindMarkers();
        return;
      }
      var colorBtn = el.closest('[data-map-color]');
      if (colorBtn) {
        setMapColorMode(colorBtn.getAttribute('data-map-color'));
        return;
      }
      var sugField = el.closest('[data-map-fid]');
      if (sugField) { selectMapField(sugField.getAttribute('data-map-fid')); return; }
      var sugSign = el.closest('[data-map-sid]');
      if (sugSign) {
        var sid = sugSign.getAttribute('data-map-sid');
        var sign = signs().find(function (s) { return String(s.id) === String(sid); });
        if (sign && sign.coords && sign.coords[0]) {
          var sc = sign.coords[0];
          selectMapSign(sign, Number(sc.lat || sc.latitude), Number(sc.lng || sc.longitude));
        }
        return;
      }
      if (el.closest('#pgMapCardClose')) {
        state.mapSelected = null;
        highlightPolygon('');
        renderMapCard();
        return;
      }
      var mapAdd = el.closest('#pgMapAddLogBtn') || el.closest('#pgMapAddLogBtn2');
      if (mapAdd) { openLogForm({ fieldId: mapAdd.getAttribute('data-fid') }); return; }
      var mapCad = el.closest('#pgMapOpenCadBtn');
      if (mapCad) {
        var cf = fieldById(mapCad.getAttribute('data-fid'));
        if (cf) openNativeCadModal(cf);
        return;
      }
      var mapLog = el.closest('#pgMapOpenLogBtn');
      if (mapLog) {
        state.logFilterField = mapLog.getAttribute('data-fid');
        state.logSubTab = 'work';
        setTab('log');
        return;
      }
      var extMap = el.closest('[data-open-maps]');
      if (extMap && openExternalMap(extMap.getAttribute('data-open-maps'))) {
        ev.preventDefault();
        return;
      }

      // Quick actions & home
      var whClear = el.closest('[data-whour-clear]');
      if (whClear) {
        state.weatherHourIdx = -1;
        refreshWeatherChartBox();
        return;
      }
      var whBtn = el.closest('[data-whour]');
      if (whBtn) {
        var whIdx = Number(whBtn.getAttribute('data-whour'));
        if (isFinite(whIdx)) {
          state.weatherHourIdx = (state.weatherHourIdx === whIdx) ? -1 : whIdx;
          refreshWeatherChartBox();
        }
        return;
      }
      var qa = el.closest('[data-qa]');
      if (qa) {
        var q = qa.getAttribute('data-qa');
        if (q === 'log') openLogForm();
        if (q === 'stock') setTab('stock');
        if (q === 'garage') setTab('garage');
        if (q === 'cal') openCalendar(true);
        return;
      }
      if (el.closest('[data-goto-low]')) {
        state.stockCat = '残少';
        setTab('stock');
        return;
      }
      var ht = el.closest('[data-hometask]');
      if (ht) {
        state.homeTaskMode = ht.getAttribute('data-hometask');
        renderHome();
        return;
      }
      var taskBtn = el.closest('[data-task-idx]');
      if (taskBtn) {
        var all = pendingSchedules('all');
        openTaskDetail(all[Number(taskBtn.getAttribute('data-task-idx'))]);
        return;
      }
      var homeBtn = el.closest('[data-home]');
      if (homeBtn) {
        var h = homeBtn.getAttribute('data-home');
        if (h === 'manual') openManuals();
        if (h === 'report') openReports();
        if (h === 'calendar') openCalendar(false);
        if (h === 'log') setTab('log');
        if (h === 'une3d') openUne3dSetup();
        if (h === 'cp-plan') openCultivation('plan');
        if (h === 'cp-list') openCultivation('list');
        if (h === 'decision-judge' && global.JMGuideDecision) JMGuideDecision.open('judge');
        if (h === 'decision-history' && global.JMGuideDecision) JMGuideDecision.open('history');
        return;
      }

      // Log tab
      var lt = el.closest('[data-logtab]');
      if (lt) {
        state.logSubTab = lt.getAttribute('data-logtab');
        renderLog();
        return;
      }
      var logItem = el.closest('[data-logid]');
      if (logItem) {
        var rec = workRecords().find(function (r) { return String(r.id) === logItem.getAttribute('data-logid'); });
        openLogDetail(rec);
        return;
      }

      // Garage tab
      var gar = el.closest('[data-gar]');
      if (gar) {
        state.garageSubTab = gar.getAttribute('data-gar');
        if (state.garageSubTab === 'insp' && !state.inspectionsLoaded) {
          call('machine_loadInspectionRecords', { limit: 80 }).then(function (res) {
            state.inspections = Array.isArray(res) ? res : ((res && res.records) || []);
            state.inspectionsLoaded = true;
            if (state.tab === 'garage') renderGarage();
          }).catch(function () {});
        }
        renderGarage();
        return;
      }
      var insp = el.closest('[data-insp]');
      if (insp) {
        openInspect(insp.getAttribute('data-insp'), insp.getAttribute('data-inspname'), insp.getAttribute('data-insptype'), 'form');
        return;
      }
      var vehBtn = el.closest('[data-veh-id], [data-veh-idx]');
      if (vehBtn) {
        var vehId = vehBtn.getAttribute('data-veh-id');
        var v = vehId
          ? vehicleList().find(function (item) { return String(item.id) === String(vehId); })
          : vehicleList()[Number(vehBtn.getAttribute('data-veh-idx'))];
        if (v) {
          var vName = vehicleDisplayName(v);
          var vHtml = '<dl class="pg-detail-grid">' +
            '<dt>名称</dt><dd>' + esc(vName) + '</dd>' +
            '<dt>種別</dt><dd>' + esc(v.vehicleType || '-') + '</dd>' +
            '<dt>ナンバー</dt><dd>' + esc(v.plateNumber || '-') + '</dd>' +
            '<dt>状態</dt><dd>' + esc(v.status || '-') + '</dd>' +
            '</dl>';
          openSheet(vName || '車両詳細', vHtml, 'vehicle');
        }
        return;
      }

      // Stock tab
      var sc = el.closest('[data-stockcat]');
      if (sc) { state.stockCat = sc.getAttribute('data-stockcat'); renderStock(); return; }
      var si = el.closest('[data-stockid]');
      if (si) { openStockItem(si.getAttribute('data-stockid')); }
    };

    // Main input/change events (search & selects)
    $('pgMain').oninput = function (ev) {
      var id = ev.target && ev.target.id;
      if (id === 'pgLogSearch') {
        state.logQuery = ev.target.value;
        var box = $('pgLogList');
        if (box) box.innerHTML = renderLogBodyHtml();
      } else if (id === 'pgGarageSearch') {
        state.garageQuery = ev.target.value;
        var gbox = $('pgGarageList');
        if (gbox) gbox.innerHTML = renderGarageItems(state.garageSubTab);
      } else if (id === 'pgStockSearch') {
        state.stockQuery = ev.target.value;
        var sbox = $('pgStockList');
        if (sbox) sbox.innerHTML = renderStockItemsHtml(filteredStockItems());
      } else if (id === 'pgMapSearch') {
        state.mapQuery = ev.target.value;
        renderMapSuggestions(state.mapQuery);
      }
    };

    $('pgMain').onchange = function (ev) {
      var id = ev.target && ev.target.id;
      if (id === 'pgLogFieldFilter') {
        state.logFilterField = ev.target.value;
        renderLog();
      }
    };

    $('pgMain').onkeydown = function (ev) {
      if (ev.key === 'Enter' && ev.target && ev.target.id === 'pgMapAddrSearch') {
        ev.preventDefault();
        searchMapAddress();
      }
      if (ev.key === 'Enter' && ev.target && ev.target.id === 'pgMapSearch') {
        ev.preventDefault();
        var first = document.querySelector('#pgMapSuggestions [data-map-fid], #pgMapSuggestions [data-map-sid]');
        if (first) first.click();
      }
    };

    // Sheet delegated click
    $('pgSheetBody').onclick = function (ev) {
      var el = ev.target;
      if (global.JMGuideDecision && JMGuideDecision.handleClick(ev)) return;
      if (global.JMGuideWorkLog && JMGuideWorkLog.handleClick(ev)) return;
      if (el.closest('#pgSaveLogBtn')) { saveLog(); return; }
      if (el.closest('#pgSaveSowBtn')) { saveSow(); return; }
      if (el.closest('#pgSaveCalBtn')) { saveCalendar(); return; }
      if (el.closest('#pgSaveStockBtn')) { saveStockItem(); return; }
      if (el.closest('#pgMoveSubmitBtn')) { moveStock(); return; }
      if (el.closest('#pgSaveInspBtn')) { saveInspect(); return; }
      if (el.closest('#pgSaveAssetBtn')) { saveAsset(); return; }
      if (el.closest('#pgUne3dPickBtn')) {
        openUne3dFieldPicker(function (picked) {
          une3dPicked_ = picked;
          renderUne3dPickedCard_();
        });
        return;
      }
      if (el.closest('#pgOpenUne3dBtn')) { launchUne3dFromSheet(); return; }
      if (el.closest('#pgNotifySetBtn')) { if (global.PassionMapNotifications) PassionMapNotifications.openSettings(); return; }
      if (el.closest('#pgMeSkinBtn')) { openSkinSettings(); return; }
      if (el.closest('#pgMeCalBtn')) { state.calFilter = 'mine'; openCalendar(false); return; }
      var skinPick = el.closest('[data-jg-skin-pick]');
      if (skinPick) {
        applySkin(skinPick.getAttribute('data-jg-skin-pick'), true);
        paintSkinSelection();
        nativeHaptic('confirm');
        toast('画面のスキンを変更しました');
        return;
      }
      if (el.closest('#pgMeLogBtn')) { closeSheet(); setTab('log'); return; }
      if (el.closest('#pgMeTutorialBtn')) {
        closeSheet();
        if (global.PassionMapTutorial && typeof global.PassionMapTutorial.start === 'function') {
          global.PassionMapTutorial.start('jmguide', { force: true });
        } else {
          toast('チュートリアルを読み込めませんでした', true);
        }
        return;
      }
      if (el.closest('#pgOpenOrgSwitcherBtn')) { openOrgSwitcher(false); return; }
      if (el.closest('#pgOpenOrgInviteBtn')) { openOrgInviteSheet(); return; }
      if (el.closest('#pgOrgCreateOpenBtn')) { openOrgCreateSheet(); return; }
      if (el.closest('#pgBackToOrgSwitcherBtn')) { openOrgSwitcher(false); return; }
      if (el.closest('#pgOrgCreateSubmitBtn')) { executeOrgCreate(); return; }
      if (el.closest('#pgBackToMeBtn')) { openMe(); return; }
      if (el.closest('#pgOrgReloadBtn')) { openOrgSwitcher(true); return; }
      if (el.closest('#pgMeReturnHomeOrgBtn') || el.closest('#pgOrgReturnHomeBtn')) {
        var homeCtx = getOrgCtx();
        var hid = state.devHomeOrgId || homeCtx.homeOrgId;
        if (hid) executeOrgSwitch(hid);
        return;
      }
      if (el.closest('[data-clear-search="pgDevOrgSearch"]')) {
        state.devOrgQuery = '';
        openOrgSwitcher(false);
        return;
      }
      var orgPick = el.closest('[data-dev-org-id]');
      if (orgPick) {
        executeOrgSwitch(orgPick.getAttribute('data-dev-org-id'));
        return;
      }
      if (el.closest('#pgMeInstallBtn')) { openInstallGuideSheet(); return; }
      if (el.closest('#pgMeShareBtn')) {
        if (global.JMGuideApkUpdater && JMGuideApkUpdater.copyOrShareLink) {
          JMGuideApkUpdater.copyOrShareLink().then(function (r) {
            if (r && !r.aborted) toast(r.ok ? 'URL を共有 / コピーしました' : 'コピーに失敗しました', !r.ok);
          });
        }
        return;
      }
      var updateNowBtn = el.closest('#pgUpdateNowBtn');
      if (updateNowBtn) {
        if (global.JMGuideApkUpdater && JMGuideApkUpdater.startDownload) {
          updateNowBtn.disabled = true;
          updateNowBtn.textContent = 'ダウンロード準備中…';
          var dlMode = JMGuideApkUpdater.startDownload();
          if (dlMode === 'external' || dlMode === 'browser') {
            toast('ブラウザでダウンロードを開きました');
            setTimeout(function () {
              if (updateNowBtn.isConnected) {
                updateNowBtn.disabled = false;
                var stNow = JMGuideApkUpdater.getState();
                var vNow = stNow && stNow.latest && stNow.latest.versionName;
                updateNowBtn.textContent = '今すぐ更新' + (vNow ? (' (v' + vNow + ')') : '');
              }
            }, 2500);
          }
        }
        return;
      }
      if (el.closest('#pgCheckUpdateBtn')) {
        if (global.JMGuideApkUpdater && JMGuideApkUpdater.checkForUpdate) {
          toast('最新バージョンを確認中...');
          JMGuideApkUpdater.checkForUpdate({ forceBanner: true }).then(function (st) {
            if (!st) {
              toast('バージョン情報を取得できませんでした', true);
            } else if (st.hasUpdate) {
              if (state.sheetMode === 'me') openMe();
              toast('最新版 v' + (st.latest.versionName || '') + ' が見つかりました');
            } else {
              toast('最新版 (v' + (st.installed.versionName || st.latest.versionName || '') + ') を利用中です');
            }
          });
        }
        return;
      }
      if (el.closest('#pgLogoutBtn')) { logout(); return; }
      if (el.closest('#pgDeleteAccountBtn')) { deleteAccount(); return; }
      if (el.closest('#pgBackManuals')) { openManuals(); return; }
      if (el.closest('#pgTaskAllCalBtn')) { openCalendar(false); return; }

      var taskToLog = el.closest('#pgTaskToLogBtn');
      if (taskToLog) {
        openLogForm({
          workName: taskToLog.getAttribute('data-work'),
          fieldId: taskToLog.getAttribute('data-field'),
          crop: taskToLog.getAttribute('data-crop')
        });
        return;
      }

      var dupBtn = el.closest('#pgDupLogBtn');
      if (dupBtn) {
        var rDup = workRecords().find(function (r) { return String(r.id) === dupBtn.getAttribute('data-id'); });
        if (rDup) openLogForm({ dupRec: rDup });
        return;
      }

      var delBtn = el.closest('#pgDelLogBtn');
      if (delBtn) { deleteLog(delBtn.getAttribute('data-id'), delBtn.getAttribute('data-field')); return; }

      var wc = el.closest('[data-workchip]');
      if (wc) {
        var wv = wc.getAttribute('data-workchip');
        $('pgLogWork').value = wv;
        document.querySelectorAll('[data-workchip]').forEach(function (c) { c.classList.toggle('is-on', c === wc); });
        return;
      }

      var ip = el.closest('[data-insppreset]');
      if (ip) { $('pgInspSummary').value = ip.getAttribute('data-insppreset'); return; }

      var itab = el.closest('[data-insptab]');
      if (itab) {
        openInspect(itab.getAttribute('data-id'), itab.getAttribute('data-name'), itab.getAttribute('data-type'), itab.getAttribute('data-insptab'));
        return;
      }

      var mop = el.closest('[data-moveop]');
      if (mop) {
        state.activeMoveOp = mop.getAttribute('data-moveop');
        document.querySelectorAll('[data-moveop]').forEach(function (b) { b.classList.toggle('is-on', b === mop); });
        updateMovePreview();
        return;
      }

      var qaBtn = el.closest('[data-qtyadd]');
      if (qaBtn) {
        var inp = $('pgMoveQty');
        var nextVal = (Number(inp.value) || 0) + Number(qaBtn.getAttribute('data-qtyadd'));
        inp.value = String(Math.round(nextVal * 100) / 100);
        updateMovePreview();
        return;
      }

      var ry = el.closest('[data-repyear]');
      if (ry) { openReports(Number(ry.getAttribute('data-repyear'))); return; }

      var cf = el.closest('[data-calfilter]');
      if (cf) { state.calFilter = cf.getAttribute('data-calfilter'); openCalendar(false); return; }

      var calItem = el.closest('[data-cal-idx]');
      if (calItem) {
        openTaskDetail(pendingSchedules('all')[Number(calItem.getAttribute('data-cal-idx'))]);
        return;
      }

      var clearMs = el.closest('[data-clear-search="pgManualSearch"]');
      if (clearMs) { state.manualQuery = ''; openManuals(); return; }

      var speedBtn = el.closest('[data-pg-video-rate]');
      if (speedBtn) {
        var nextRate = setPgVideoRate(Number(speedBtn.getAttribute('data-pg-video-rate')));
        var vCard = speedBtn.closest('.pg-video-card');
        if (vCard) {
          var vEl = vCard.querySelector('video.pg-manual-video');
          if (vEl) {
            try { vEl.playbackRate = nextRate; } catch (e) {}
          }
          vCard.querySelectorAll('[data-pg-video-rate]').forEach(function (b) {
            b.classList.toggle('is-active', Math.abs(Number(b.getAttribute('data-pg-video-rate')) - nextRate) < 0.01);
          });
        }
        return;
      }

      var man = el.closest('[data-manual]');
      if (man) { openManualDetail(man.getAttribute('data-manual')); }
    };

    $('pgSheetBody').onchange = function (ev) {
      if (global.JMGuideDecision && JMGuideDecision.handleChange(ev)) return;
      if (global.JMGuideWorkLog && JMGuideWorkLog.handleChange(ev)) return;
    };
    $('pgSheetBody').oninput = function (ev) {
      if (global.JMGuideDecision && JMGuideDecision.handleInput(ev)) return;
      if (global.JMGuideWorkLog && JMGuideWorkLog.handleInput(ev)) return;
      var id = ev.target && ev.target.id;
      if (id === 'pgMoveQty') {
        updateMovePreview();
      } else if (id === 'pgManualSearch') {
        state.manualQuery = ev.target.value;
        var list = filterManualsByQuery(state.manualQuery);
        var box = $('pgManualList');
        if (box) box.innerHTML = renderManualListHtml(list);
      } else if (id === 'pgDevOrgSearch') {
        state.devOrgQuery = ev.target.value;
        var obox = $('pgDevOrgList');
        if (obox) obox.innerHTML = renderOrgSwitcherListHtml();
      }
    };

    global.addEventListener('jg:pwa-install-available', renderInstallBanner);
    global.addEventListener('jg:pwa-installed', renderInstallBanner);
    global.addEventListener('jg:apk-update-checked', function () {
      if (state.sheetMode === 'me') openMe();
    });
    global.addEventListener('jg:native-download-state', function (ev) {
      var dlState = (ev && ev.detail && ev.detail.state) || '';
      var btn = $('pgUpdateNowBtn');
      if (!btn) return;
      var stNow = (global.JMGuideApkUpdater && JMGuideApkUpdater.getState) ? JMGuideApkUpdater.getState() : null;
      var vNow = stNow && stNow.latest && stNow.latest.versionName;
      if (dlState === 'downloading') {
        btn.disabled = true;
        btn.textContent = 'ダウンロード中…';
      } else if (dlState === 'completed') {
        btn.disabled = true;
        btn.textContent = 'インストール画面を開いています…';
      } else if (dlState === 'failed' || dlState === 'fallback') {
        btn.disabled = false;
        btn.textContent = '今すぐ更新' + (vNow ? (' (v' + vNow + ')') : '');
      }
    });
  }

  /* ---------- Boot ---------- */
  function hideBoot() {
    var bootEl = $('pgBoot');
    if (bootEl) bootEl.classList.add('is-hidden');
    document.documentElement.classList.remove('jg-no-session');
  }

  function showLogin() {
    $('pgApp').classList.remove('is-ready');
    var loginEl = $('pgLogin');
    if (loginEl) {
      loginEl.style.display = '';
      loginEl.classList.add('is-open');
    }
    renderLoginHistoryHint_();
    syncLoginInstallButton();
    if (global.PassionMapGoogleAuth && typeof global.PassionMapGoogleAuth.ensureGsiScript === 'function') {
      global.PassionMapGoogleAuth.ensureGsiScript().catch(function () {});
    }
    hideBoot();
    nativeNotifyReady();
  }

  async function enterApp() {
    var loginEl = $('pgLogin');
    if (loginEl) {
      loginEl.classList.remove('is-open');
      loginEl.style.display = 'none';
    }
    hideBoot();
    $('pgApp').classList.add('is-ready');
    if (typeof global.refreshTrackingModeUI === 'function') {
      try { global.refreshTrackingModeUI(); } catch (e) {}
    }
    updateHeaderIdentity();
    renderInstallBanner();
    renderSkeletonHome();

    await loadStage1();
    if (typeof global.refreshTrackingModeUI === 'function') {
      try { global.refreshTrackingModeUI(); } catch (e) {}
    }
    state.appReady = true;
    setTab('home');
    nativeNotifyReady();
    consumePendingUne3dApproval_().catch(function () {});
    if (state.pendingShortcut) {
      var sc = state.pendingShortcut;
      state.pendingShortcut = '';
      setTimeout(function () { runShortcut(sc); }, 60);
    }

    if (global.JMGuideApkUpdater) JMGuideApkUpdater.checkForUpdate();

    loadStage2().then(function () {
      if (isSheetOpen()) return;
      if (state.tab === 'map') {
        syncFindMapChip_();
        if (state.map) refreshMapMarkers();
      } else if (state.tab === 'home') {
        renderHome();
      } else if (state.tab === 'garage' && !state.garageQuery) {
        renderGarage();
      } else if (state.tab === 'log' && state.logSubTab !== 'work' && !state.logQuery) {
        renderLog();
      }
    }).catch(function () {});
  }

  function skinById(id) {
    var found = null;
    SKINS.forEach(function (s) { if (s.id === id) found = s; });
    return found;
  }

  function readSkinId() {
    var id = '';
    try { id = localStorage.getItem(SKIN_KEY) || localStorage.getItem('jguideSkin') || ''; } catch (e) {}
    return skinById(id) ? id : DEFAULT_SKIN;
  }

  function applySkin(id, persist) {
    var skin = skinById(id) || skinById(DEFAULT_SKIN) || SKINS[0];
    var root = document.documentElement;
    if (skin.id === 'forest') root.removeAttribute('data-jg-skin');
    else root.setAttribute('data-jg-skin', skin.id);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', skin.theme);
    state.skin = skin.id;
    if (!persist) return;
    try {
      localStorage.setItem(SKIN_KEY, skin.id);
    } catch (e) {}
  }

  function paintSkinSelection() {
    var cur = state.skin || readSkinId();
    document.querySelectorAll('[data-jg-skin-pick]').forEach(function (btn) {
      var on = btn.getAttribute('data-jg-skin-pick') === cur;
      btn.classList.toggle('is-on', on);
      var mark = btn.querySelector('.pg-skin-check');
      if (mark) mark.textContent = on ? '使用中' : '';
    });
  }

  function openSkinSettings() {
    var cur = readSkinId();
    state.skin = cur;
    var html = '<div class="pg-chiprow">';
    html += '<button type="button" class="pg-chip" id="pgBackToMeBtn">← マイページ</button>';
    html += '</div>';
    html += '<p class="pg-muted">この端末だけに保存されます。選ぶとすぐに画面へ反映されます。</p>';
    html += '<div class="pg-skin-list">';
    SKINS.forEach(function (s) {
      var on = s.id === cur;
      html += '<button type="button" class="pg-skin-card' + (on ? ' is-on' : '') + '" data-jg-skin-pick="' + s.id + '">';
      html += '<span class="pg-skin-swatches" aria-hidden="true">';
      s.colors.forEach(function (c) { html += '<i style="background:' + c + '"></i>'; });
      html += '</span><span class="pg-grow"><b>' + esc(s.name) + '</b><small>' + esc(s.desc) + '</small></span>';
      html += '<span class="pg-skin-check">' + (on ? '使用中' : '') + '</span></button>';
    });
    html += '</div>';
    openSheet('画面設定', html, 'skin');
  }

  function attachDecisionHost() {
    if (!global.JMGuideDecision || typeof JMGuideDecision.attach !== 'function') return;
    JMGuideDecision.attach({
      state: state,
      call: call,
      toast: toast,
      esc: esc,
      fields: fields,
      workRecords: workRecords,
      openSheet: openSheet,
      closeSheet: closeSheet,
      todayYmd: todayYmd,
      isSheetOpen: isSheetOpen,
      sheetMode: function () { return state.sheetMode; },
      nativeHaptic: nativeHaptic
    });
  }

  function attachWorkLogHost() {
    if (!global.JMGuideWorkLog || typeof JMGuideWorkLog.attach !== 'function') return;
    JMGuideWorkLog.attach({
      state: state,
      call: call,
      toast: toast,
      esc: esc,
      fields: fields,
      signs: signs,
      machineList: machineList,
      vehicleList: vehicleList,
      openSheet: openSheet,
      closeSheet: closeSheet,
      todayYmd: todayYmd,
      normalizeYmd: normalizeYmd,
      workPillClass: workPillClass,
      isSheetOpen: isSheetOpen,
      sheetMode: function () { return state.sheetMode; },
      afterSave: async function () {
        await loadStage1();
        if (state.tab === 'log') renderLog();
        else renderCurrentTab();
      }
    });
  }

  var ssoInFlight_ = false;
  async function handleAppSsoHandoff_(rawCode) {
    var code = String(rawCode || '').trim();
    if (!/^sso\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(code)) return false;
    if (ssoInFlight_) return false;
    ssoInFlight_ = true;
    clearLoginOrgPicker_();
    setLoginStatus_('ログインしています...', true);
    setLoginButtonsBusy_(true);
    try {
      var data = await call('exchangeAppHandoff', { code: code });
      if (!data || !data.success) {
        throw new Error((data && data.message) || 'ログインに失敗しました');
      }
      applyAuthResult_(data, data.userId || data.name || '', '');
      setLoginStatus_('', false);
      await enterApp();
      refreshPortalProfile_();
      toast('ログインしました（' + (data.name || data.userId || '') + '）');
      return true;
    } catch (e) {
      var msg = (e && e.message) || 'ログインに失敗しました';
      setLoginStatus_(msg, false);
      toast(msg, true);
      if (!state.appReady) showLogin();
      return false;
    } finally {
      ssoInFlight_ = false;
      setLoginButtonsBusy_(false);
    }
  }

  async function boot() {
    applySkin(readSkinId(), false);
    attachWorkLogHost();
    attachDecisionHost();
    bind();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js?v=portal-share5-push1', { scope: '/' }).catch(function () {});
    }
    var params = new URLSearchParams(location.search);
    if (params.get('fromPortal') === '1') {
      history.replaceState({}, '', location.pathname);
    }
    var ssoFromUrl = String(params.get('sso') || '').trim();
    if (!ssoFromUrl && location.hash) {
      var hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
      ssoFromUrl = String(hashParams.get('sso') || '').trim();
    }
    if (ssoFromUrl) {
      try { history.replaceState({}, '', location.pathname); } catch (e) {}
    }
    var ssoPending = ssoFromUrl;
    if (!ssoPending && state.pendingShortcut && String(state.pendingShortcut).indexOf('sso.') === 0) {
      ssoPending = String(state.pendingShortcut);
      state.pendingShortcut = '';
    }
    if (ssoPending) {
      var okSso = await handleAppSsoHandoff_(ssoPending);
      if (okSso) return;
    }
    var lineCb = (global.PassionMapLineAuth && typeof global.PassionMapLineAuth.consumeCallback === 'function')
      ? global.PassionMapLineAuth.consumeCallback()
      : null;
    if (lineCb) {
      showLogin();
      await completeLineAuth_(lineCb);
      return;
    }
    var restored = false;
    try {
      restored = await restoreSession();
    } catch (e) {
      var errEl = $('pgLoginError');
      if (errEl) errEl.textContent = (e && e.message) || '';
    }
    if (restored) {
      try {
        await enterApp();
      } catch (eEnter) {}
      refreshPortalProfile_();
      return;
    }
    showLogin();
  }

  global.__jgHandleAndroidBack = function () {
    if (closeTopNativeCadLayer_()) return true;
    if (global.JMGuideCultivation && global.JMGuideCultivation.handleBack()) return true;
    if (isUne3dPickerOpen()) {
      closeUne3dFieldPicker();
      return true;
    }
    if (isSheetOpen()) {
      requestCloseSheet();
      return true;
    }
    var invModal = document.getElementById('invModalOverlay') || document.getElementById('inventoryModal');
    if (invModal && (invModal.classList.contains('is-open') || invModal.classList.contains('open') || invModal.style.display === 'flex' || invModal.style.display === 'block')) {
      if (global.InventoryUI && typeof InventoryUI.close === 'function') {
        InventoryUI.close();
        return true;
      }
    }
    if (state.tab === 'map' && state.mapSelected) {
      state.mapSelected = null;
      highlightPolygon('');
      renderMapCard();
      return true;
    }
    if (state.appReady && state.tab !== 'home') {
      setTab('home');
      return true;
    }
    return false;
  };

  global.openJmGuideNotificationsSheet_ = function () {
    if (state.appReady) openBell();
  };

  global.__jgHandleNativeShortcut = function (target) {
    if (!target) return;
    var s = String(target).trim();
    if (s.indexOf('sso.') === 0) {
      handleAppSsoHandoff_(s);
      return;
    }
    if (state.appReady) {
      runShortcut(s);
    } else {
      state.pendingShortcut = s;
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
