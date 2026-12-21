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

  var state = {
    tab: 'home',
    userId: '',
    userName: '',
    role: '',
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
    weather: null,
    report: null,
    findTrackers: [],
    logFilterField: '',
    stockCat: '種苗',
    map: null,
    mapReady: false
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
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
  function toast(msg) {
    var el = $('pgToast');
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('is-on'); }, 3200);
  }
  function call(action, params) {
    return global.callGAS(action, params || {});
  }
  function openSheet(title, html) {
    $('pgSheetTitle').textContent = title;
    $('pgSheetBody').innerHTML = html;
    $('pgSheet').classList.add('is-open');
  }
  function closeSheet() { $('pgSheet').classList.remove('is-open'); }

  function fields() {
    var polys = (state.init && state.init.polygons) || [];
    return polys.filter(function (p) { return p && p.name && !(p.coords && p.coords.length === 1 && p.signFunction); });
  }
  function fieldById(id) {
    return fields().find(function (f) { return String(f.id) === String(id); }) || null;
  }
  function workRecords() {
    var out = [];
    fields().forEach(function (f) {
      (f.photos || []).forEach(function (ph) {
        if (!ph) return;
        var d = ph.data || {};
        out.push({
          id: ph.id,
          fieldId: f.id,
          fieldName: f.name,
          date: d.workDate || ph.date || '',
          workName: d.workName || '',
          crop: d.crop || d.cropName || '',
          author: ph.author || '',
          materials: d.usedMaterials || '',
          pesticides: Array.isArray(d.usedPesticides) ? d.usedPesticides : [],
          comment: d.comment || d.notes || '',
          planting: d.plantingRecord || null,
          sowing: d.sowingRecord || d.sowingLink || null,
          raw: ph
        });
      });
    });
    out.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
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

  async function loginWith(id, pw, orgId) {
    var result = await call('login', { orgId: orgId || localStorage.getItem('passionMapOrgId') || 'default', userId: id, password: pw });
    if (!result || !result.success) throw new Error((result && result.message) || 'ログインできませんでした');
    state.userId = result.userId || id;
    state.userName = result.name || id;
    state.role = result.role || '作業員';
    localStorage.setItem('passionMapUserId', state.userId);
    localStorage.setItem('passionMapUserPw', pw);
    localStorage.setItem('passionMapUserName', state.userName);
    localStorage.setItem('passionMapUserRole', state.role);
    if (result.orgSlug) localStorage.setItem('passionMapOrgId', result.orgSlug);
  }

  async function restoreSession() {
    var id = localStorage.getItem('passionMapUserId') || '';
    var pw = localStorage.getItem('passionMapUserPw') || '';
    if (global.PassionMapSupabaseBridge && typeof PassionMapSupabaseBridge.restoreSession === 'function') {
      try { await PassionMapSupabaseBridge.restoreSession(); } catch (e) {}
    }
    if (id && pw) {
      await loginWith(id, pw, localStorage.getItem('passionMapOrgId') || '');
      return true;
    }
    if (global.PassionMapSupabaseBridge && PassionMapSupabaseBridge.hasSession && PassionMapSupabaseBridge.hasSession()) {
      var profile = await call('getMyPortalProfile', {});
      if (profile && profile.success) {
        state.userId = profile.userId;
        state.userName = profile.userName;
        state.role = profile.role;
        return true;
      }
    }
    return false;
  }

  async function loadCore() {
    var init = await call('getInitData', { forceRefresh: true });
    state.init = init || {};
    try { state.schedule = await call('getScheduleData', {}); } catch (e) { state.schedule = { activeSchedules: [] }; }
    try { state.inventory = await call('inventory_getAll', {}); } catch (e2) { state.inventory = { items: [] }; }
    try {
      var mac = await call('machine_loadAll', {});
      state.machines = (mac && mac.machines) || {};
    } catch (e3) { state.machines = {}; }
    try {
      var veh = await call('vehicle_loadAll', {});
      state.vehicles = (veh && veh.vehicles) || {};
    } catch (e4) { state.vehicles = {}; }
    state.tools = ((state.init.pdl && state.init.pdl.tools) || []);
    try {
      var sow = await call('getSowingRecordsForPhoto', { limit: 120 });
      state.sowing = (sow && sow.records) || [];
    } catch (e5) { state.sowing = []; }
    try {
      var cult = await call('getCultivationBundle', { withSchedules: false });
      state.cultivation = (cult && cult.records) || [];
    } catch (e6) { state.cultivation = (state.init.pdl && state.init.pdl.cultivationRecords) || []; }
    try {
      var man = await call('getManualList', {});
      state.manuals = (man && man.manuals) || [];
    } catch (e7) { state.manuals = []; }
    try { state.deliveries = await call('notifications_getDeliveries', {}); } catch (e8) { state.deliveries = []; }
    try {
      var fh = await call('findHub_getBundle', { includeAssets: true });
      state.findTrackers = (fh && fh.trackers) || [];
    } catch (e9) { state.findTrackers = []; }
    updateBell();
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
            { timeout: 4000, maximumAge: 300000 }
          );
        });
      } catch (e) {}
    }
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + pos.lat + '&longitude=' + pos.lng +
      '&current=temperature_2m,weather_code,wind_speed_10m&wind_speed_unit=ms&timezone=Asia%2FTokyo';
    var res = await fetch(url);
    var data = await res.json();
    var cur = (data && data.current) || {};
    state.weather = {
      temp: cur.temperature_2m,
      wind: cur.wind_speed_10m,
      code: cur.weather_code,
      label: WEATHER_LABEL[cur.weather_code] || '天気'
    };
  }

  function myTasks() {
    var list = ((state.schedule && state.schedule.activeSchedules) || []).slice();
    var name = String(state.userName || '').toLowerCase();
    var mine = list.filter(function (item) {
      if (item.compDate || item.isCompleted) return false;
      var person = String(item.person || '').toLowerCase();
      var taskMatch = Array.isArray(item.taskUsers) && item.taskUsers.some(function (u) {
        var v = (typeof u === 'string') ? u : ((u && (u.userName || u.userId)) || '');
        return String(v).toLowerCase().indexOf(name) >= 0;
      });
      return !name || person.indexOf(name) >= 0 || taskMatch;
    });
    var src = mine.length ? mine : list.filter(function (item) { return !item.compDate && !item.isCompleted; });
    src.sort(function (a, b) { return String(a.schedDateYmd || a.date || '').localeCompare(String(b.schedDateYmd || b.date || '')); });
    return src.slice(0, 8);
  }

  function updateBell() {
    var n = (state.deliveries || []).length;
    var badge = $('pgBellBadge');
    if (n > 0) {
      badge.hidden = false;
      badge.textContent = n > 99 ? '99+' : String(n);
    } else {
      badge.hidden = true;
    }
  }

  function renderHome() {
    var w = state.weather || {};
    var tasks = myTasks();
    var html = '';
    html += '<section class="pg-card"><h2>今日の天気</h2>';
    html += '<div class="pg-kpis">';
    html += '<div class="pg-kpi"><b>' + esc(w.label || '取得中') + '</b><span>天気</span></div>';
    html += '<div class="pg-kpi"><b>' + (w.temp != null ? esc(w.temp) + '℃' : '--') + '</b><span>気温</span></div>';
    html += '<div class="pg-kpi"><b>' + (w.wind != null ? esc(w.wind) + ' m/s' : '--') + '</b><span>風速</span></div>';
    html += '</div></section>';
    html += '<section class="pg-card"><h2>直近のやること</h2><div class="pg-list">';
    if (!tasks.length) html += '<div class="pg-empty">直近の予定はありません</div>';
    tasks.forEach(function (t) {
      html += '<button type="button" class="pg-item" data-open-cal="1"><div class="pg-grow"><b>' +
        esc(t.workName || t.work || '予定') + '</b><small>' +
        esc(t.schedDate || t.date || '') + ' ／ ' + esc(t.fieldName || t.field || '') +
        (t.person ? (' ／ 担当: ' + esc(t.person)) : '') + '</small></div></button>';
    });
    html += '</div></section>';
    html += '<section class="pg-home-links">';
    html += '<button type="button" data-home="manual">📖 マニュアル<small>作業手順を確認</small></button>';
    html += '<button type="button" data-home="report">📊 データ / レポート<small>分析・収支・収量</small></button>';
    html += '<button type="button" data-home="calendar">📅 タスク / カレンダー<small>予定と担当</small></button>';
    html += '<button type="button" data-home="log">📝 作業ログ<small>記録の確認と登録</small></button>';
    html += '</section>';
    $('pgMain').innerHTML = html;
  }

  function renderLog() {
    var recs = workRecords();
    if (state.logFilterField) recs = recs.filter(function (r) { return r.fieldId === state.logFilterField || r.fieldName === state.logFilterField; });
    var html = '<section class="pg-card"><div class="pg-row"><h2 class="pg-grow">作業ログ</h2>';
    html += '<button type="button" class="pg-btn" id="pgNewLogBtn" style="width:auto;margin:0;padding:8px 12px;">＋ 登録</button></div>';
    html += '<p class="pg-muted">いつ・どの畑に・どの農薬や肥料をどれだけ使ったか、播種日・定植日を確認できます。</p>';
    if (state.logFilterField) {
      var f = fieldById(state.logFilterField);
      html += '<p class="pg-note">圃場フィルタ: ' + esc((f && f.name) || state.logFilterField) +
        ' <button type="button" class="pg-chip" id="pgClearLogFilter">解除</button></p>';
    }
    html += '<div class="pg-chiprow">';
    html += '<button type="button" class="pg-chip is-on" data-logtab="work">作業</button>';
    html += '<button type="button" class="pg-chip" data-logtab="sow">育苗・播種</button>';
    html += '<button type="button" class="pg-chip" data-logtab="plant">定植・生産</button>';
    html += '</div><div class="pg-list" id="pgLogList">';
    html += renderWorkLogItems(recs);
    html += '</div></section>';
    $('pgMain').innerHTML = html;
  }

  function renderWorkLogItems(recs) {
    if (!recs.length) return '<div class="pg-empty">記録はまだありません</div>';
    return recs.slice(0, 80).map(function (r) {
      var pest = (r.pesticides || []).map(function (p) { return (p.name || '') + (p.amount ? (' ' + p.amount + (p.unit || '')) : ''); }).join('、');
      return '<button type="button" class="pg-item" data-logid="' + esc(r.id) + '" data-field="' + esc(r.fieldId) + '"><div class="pg-grow"><b>' +
        esc(r.workName || '作業') + ' ／ ' + esc(r.fieldName) + '</b><small>' +
        esc(r.date) + ' ／ ' + esc(r.crop || '作物未設定') + ' ／ ' + esc(r.author) +
        (r.materials ? ('<br>資材: ' + esc(String(r.materials).replace(/\n/g, ' '))) : '') +
        (pest ? ('<br>農薬: ' + esc(pest)) : '') +
        '</small></div></button>';
    }).join('');
  }

  function renderSowItems() {
    if (!state.sowing.length) return '<div class="pg-empty">播種記録はまだありません</div>';
    return state.sowing.map(function (r) {
      return '<div class="pg-item"><div class="pg-grow"><b>' + esc(r.cropName || r.tag) + '</b><small>播種日 ' +
        esc(r.sowingDate) + ' ／ ' + esc(r.variety || '') + ' ／ ' + esc(r.nurseryName || '') +
        ' ／ ' + esc(r.trays) + '枚</small></div></div>';
    }).join('');
  }

  function renderPlantItems() {
    var recs = state.cultivation || [];
    if (!recs.length) {
      recs = workRecords().filter(function (r) { return /定植/.test(r.workName); }).map(function (r) {
        return { data: { cropName: r.crop, fieldName: r.fieldName, plantingDate: r.date } };
      });
    }
    if (!recs.length) return '<div class="pg-empty">定植からの生産記録はまだありません</div>';
    return recs.map(function (r) {
      var d = r.data || r;
      return '<div class="pg-item"><div class="pg-grow"><b>' + esc(d.cropName || d.crop || '作物') +
        ' ／ ' + esc(d.fieldName || d.field || '') + '</b><small>定植日 ' +
        esc(d.plantingDate || d.plantDate || d.teishokuDate || '') +
        (d.sowingDate ? (' ／ 播種日 ' + esc(d.sowingDate)) : '') + '</small></div></div>';
    }).join('');
  }

  function renderMap() {
    $('pgMain').innerHTML = '<section class="pg-card"><h2>圃場マップ</h2><p class="pg-muted">全圃場、Findの台車・農機位置、植わっている作物を確認できます。圃場をタップするとその畑のログへ移ります。</p><div id="pgMap"></div></section>';
    setTimeout(initMap, 30);
  }

  function initMap() {
    var el = $('pgMap');
    if (!el || !global.google || !google.maps) {
      if (el) el.innerHTML = '<div class="pg-empty">地図を読み込めませんでした</div>';
      return;
    }
    var center = firstCoord();
    state.map = new google.maps.Map(el, { center: center, zoom: 15, mapTypeId: 'hybrid', disableDefaultUI: true, zoomControl: true });
    var bounds = new google.maps.LatLngBounds();
    var has = false;
    fields().forEach(function (f) {
      var path = (f.coords || []).map(function (c) {
        return { lat: Number(c.lat || c.latitude), lng: Number(c.lng || c.longitude) };
      }).filter(function (c) { return isFinite(c.lat) && isFinite(c.lng); });
      if (path.length < 3) return;
      var poly = new google.maps.Polygon({
        paths: path,
        map: state.map,
        strokeColor: '#3ddc84',
        fillColor: '#3ddc84',
        fillOpacity: 0.22,
        strokeWeight: 2
      });
      path.forEach(function (p) { bounds.extend(p); has = true; });
      var crop = cropOnField(f);
      var mid = path[0];
      new google.maps.Marker({
        map: state.map,
        position: mid,
        label: { text: (f.name || '') + (crop ? (' / ' + crop) : ''), color: '#fff', fontSize: '11px', fontWeight: '700' },
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 }
      });
      poly.addListener('click', function () {
        state.logFilterField = f.id;
        setTab('log');
      });
    });
    (state.findTrackers || []).forEach(function (t) {
      var lat = Number(t.lat || t.latitude);
      var lng = Number(t.lng || t.longitude);
      if (!isFinite(lat) || !isFinite(lng)) return;
      new google.maps.Marker({
        map: state.map,
        position: { lat: lat, lng: lng },
        title: t.name || t.trackerName || 'Find',
        label: { text: 'Find', color: '#fff', fontSize: '10px' }
      });
      bounds.extend({ lat: lat, lng: lng });
      has = true;
    });
    if (has) state.map.fitBounds(bounds);
    state.mapReady = true;
  }

  function machineList() {
    return Object.keys(state.machines || {}).map(function (k) { return state.machines[k]; });
  }
  function vehicleList() {
    return Object.keys(state.vehicles || {}).map(function (k) { return state.vehicles[k]; });
  }

  function renderGarage() {
    var html = '<section class="pg-card"><div class="pg-row"><h2 class="pg-grow">ガレージ</h2>';
    if (isAdmin()) html += '<button type="button" class="pg-btn" id="pgNewAssetBtn" style="width:auto;margin:0;padding:8px 12px;">＋ 登録</button>';
    html += '</div><p class="pg-muted">農機・車両・道具の登録と点検記録ができます。</p>';
    html += '<div class="pg-chiprow"><button type="button" class="pg-chip is-on" data-gar="machine">農機</button>';
    html += '<button type="button" class="pg-chip" data-gar="vehicle">車両</button>';
    html += '<button type="button" class="pg-chip" data-gar="tool">道具</button>';
    html += '<button type="button" class="pg-chip" data-gar="insp">点検履歴</button></div>';
    html += '<div class="pg-list" id="pgGarageList">' + renderGarageItems('machine') + '</div></section>';
    $('pgMain').innerHTML = html;
  }

  function renderGarageItems(kind) {
    if (kind === 'machine') {
      var ms = machineList();
      if (!ms.length) return '<div class="pg-empty">農機はまだ登録されていません</div>';
      return ms.map(function (m) {
        return '<button type="button" class="pg-item" data-insp="' + esc(m.id) + '" data-inspname="' + esc(m.displayName || m.name || m.model || '') + '" data-insptype="' + esc(m.type || m.machineType || '') + '"><div class="pg-grow"><b>' +
          esc(m.displayName || m.name || m.model || '農機') + '</b><small>' + esc(m.type || m.machineType || '') +
          ' ／ ' + esc(m.fuel || m.fuelType || '') + ' ／ ' + esc(m.status || '') + '</small></div></button>';
      }).join('');
    }
    if (kind === 'vehicle') {
      var vs = vehicleList();
      if (!vs.length) return '<div class="pg-empty">車両はまだ登録されていません</div>';
      return vs.map(function (v) {
        return '<div class="pg-item"><div class="pg-grow"><b>' + esc(v.name || v.model || v.plateNumber || '車両') +
          '</b><small>' + esc(v.vehicleType || '') + ' ／ ' + esc(v.status || '') + '</small></div></div>';
      }).join('');
    }
    if (kind === 'tool') {
      var ts = state.tools || [];
      if (!ts.length) return '<div class="pg-empty">道具はまだ登録されていません</div>';
      return ts.map(function (t) {
        return '<div class="pg-item"><div class="pg-grow"><b>' + esc(t.name || '道具') +
          '</b><small>' + esc(t.status || '') + '</small></div></div>';
      }).join('');
    }
    return '<div class="pg-empty">農機を選ぶと点検を記録できます。履歴は各農機から確認します。</div>';
  }

  function stockItems() {
    var items = ((state.inventory && state.inventory.items) || []).slice();
    if (state.stockCat && state.stockCat !== 'すべて') {
      items = items.filter(function (it) { return String(it.category || '') === state.stockCat; });
    }
    return items;
  }

  function renderStock() {
    var html = '<section class="pg-card"><div class="pg-row"><h2 class="pg-grow">ストック</h2>';
    html += '<button type="button" class="pg-btn" id="pgInvFullBtn" style="width:auto;margin:0;padding:8px 12px;">詳細管理</button></div>';
    html += '<p class="pg-muted">種苗・肥料・農薬・燃料の一覧、購入時の入庫、出庫、棚卸しができます。</p><div class="pg-chiprow">';
    ['すべて'].concat(STOCK_CATS).forEach(function (c) {
      html += '<button type="button" class="pg-chip' + (state.stockCat === c ? ' is-on' : '') + '" data-stockcat="' + esc(c) + '">' + esc(c) + '</button>';
    });
    html += '</div><div class="pg-list">';
    var items = stockItems();
    if (!items.length) html += '<div class="pg-empty">この分類の在庫はまだありません</div>';
    items.forEach(function (it) {
      html += '<button type="button" class="pg-item" data-stockid="' + esc(it.id) + '"><div class="pg-grow"><b>' +
        esc(it.name) + '</b><small>' + esc(it.category || '未分類') + ' ／ 残 ' + esc(it.stock) +
        esc(it.stockUnit || '') + (it.minStock ? (' ／ 最低 ' + esc(it.minStock)) : '') + '</small></div></button>';
    });
    html += '</div>';
    if (isAdmin()) html += '<button type="button" class="pg-btn" id="pgNewStockBtn">＋ 品目を登録</button>';
    html += '<button type="button" class="pg-btn secondary" id="pgStockInBtn">購入時の入庫登録</button></section>';
    $('pgMain').innerHTML = html;
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.pg-bottom button').forEach(function (btn) {
      btn.classList.toggle('is-on', btn.getAttribute('data-tab') === tab);
    });
    if (tab === 'home') renderHome();
    else if (tab === 'log') renderLog();
    else if (tab === 'map') renderMap();
    else if (tab === 'garage') renderGarage();
    else if (tab === 'stock') renderStock();
  }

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

  function openLogForm(fieldId) {
    var html = '<label class="pg-label">日付</label><input class="pg-input" id="pgLogDate" type="date" value="' + todayYmd() + '">';
    html += '<label class="pg-label">圃場</label><select class="pg-select" id="pgLogField">' + fieldOptions(fieldId || state.logFilterField) + '</select>';
    html += '<label class="pg-label">作業</label><select class="pg-select" id="pgLogWork">' +
      WORK_PRESETS.map(function (w) { return '<option>' + w + '</option>'; }).join('') + '</select>';
    html += '<label class="pg-label">作物</label><input class="pg-input" id="pgLogCrop" placeholder="例: キャベツ">';
    html += '<label class="pg-label">農薬名</label><input class="pg-input" id="pgLogPest" placeholder="使った農薬">';
    html += '<label class="pg-label">農薬の量</label><input class="pg-input" id="pgLogPestAmt" type="number" step="0.01" placeholder="0">';
    html += '<label class="pg-label">肥料名</label><input class="pg-input" id="pgLogFert" placeholder="使った肥料">';
    html += '<label class="pg-label">肥料の量</label><input class="pg-input" id="pgLogFertAmt" type="number" step="0.01" placeholder="0">';
    html += '<label class="pg-label">燃料・その他資材</label><input class="pg-input" id="pgLogMat" placeholder="例: 軽油">';
    html += '<label class="pg-label">燃料・資材の量</label><input class="pg-input" id="pgLogMatAmt" type="number" step="0.01" placeholder="0">';
    html += '<label class="pg-label">メモ</label><textarea class="pg-textarea" id="pgLogMemo"></textarea>';
    html += '<p class="pg-muted">保存すると、名前が一致した在庫から自動で引き落とします。</p>';
    html += '<button type="button" class="pg-btn" id="pgSaveLogBtn">記録する</button>';
    openSheet('作業記録を登録', html);
  }

  async function saveLog() {
    var fieldId = $('pgLogField').value;
    var field = fieldById(fieldId);
    if (!field) { toast('圃場を選んでください'); return; }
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
      workName: $('pgLogWork').value,
      crop: $('pgLogCrop').value.trim(),
      comment: $('pgLogMemo').value.trim(),
      usedPesticides: usedPesticides,
      usedMaterials: mats.length ? ('【使用資材】\n・' + mats.join('\n・')) : '',
      fertilizerName: fertName,
      fertilizerAmount: fertAmt,
      fuelName: matName,
      fuelAmount: matAmt
    };
    $('pgSaveLogBtn').disabled = true;
    try {
      var res = await call('saveRecord', {
        id: fieldId,
        name: field.name,
        recordType: 'work',
        author: state.userName,
        data: data
      });
      closeSheet();
      await loadCore();
      renderLog();
      var unmatched = res && res.inventoryUnmatched;
      if (unmatched && unmatched.length) toast('記録しました。在庫に無い品: ' + unmatched.join('、'));
      else toast('記録し、一致した在庫を引き落としました');
    } catch (e) {
      toast((e && e.message) || '保存に失敗しました');
      $('pgSaveLogBtn').disabled = false;
    }
  }

  function openSowForm() {
    var html = '<label class="pg-label">播種日</label><input class="pg-input" id="pgSowDate" type="date" value="' + todayYmd() + '">';
    html += '<label class="pg-label">作物</label><input class="pg-input" id="pgSowCrop">';
    html += '<label class="pg-label">品種</label><input class="pg-input" id="pgSowVar">';
    html += '<label class="pg-label">TAG</label><input class="pg-input" id="pgSowTag">';
    html += '<label class="pg-label">枚数</label><input class="pg-input" id="pgSowTrays" type="number" value="1">';
    html += '<button type="button" class="pg-btn" id="pgSaveSowBtn">播種を記録</button>';
    openSheet('育苗・播種記録', html);
  }

  async function saveSow() {
    try {
      await call('saveSowingRecord', {
        userName: state.userName,
        sowingRecord: {
          sowingDate: $('pgSowDate').value,
          cropName: $('pgSowCrop').value.trim(),
          variety: $('pgSowVar').value.trim(),
          tag: $('pgSowTag').value.trim(),
          trays: Number($('pgSowTrays').value) || 0
        }
      });
      closeSheet();
      await loadCore();
      renderLog();
      toast('播種記録を保存しました');
    } catch (e) {
      toast((e && e.message) || '保存に失敗しました');
    }
  }

  function openManuals() {
    var html = '<div class="pg-list">';
    if (!state.manuals.length) html += '<div class="pg-empty">マニュアルはまだありません</div>';
    state.manuals.forEach(function (m) {
      html += '<button type="button" class="pg-item" data-manual="' + esc(m.id) + '"><div class="pg-grow"><b>' +
        esc(m.title) + '</b><small>' + esc(m.summary || m.category || '') + '</small></div></button>';
    });
    html += '</div>';
    openSheet('マニュアル', html);
  }

  function openManualDetail(id) {
    var m = state.manuals.find(function (x) { return String(x.id) === String(id); });
    if (!m) return;
    var html = '<p class="pg-muted">' + esc(m.summary || '') + '</p>';
    if (m.notice) html += '<p class="pg-note">' + esc(m.notice) + '</p>';
    (m.steps || []).forEach(function (s, i) {
      html += '<div class="pg-item"><div class="pg-grow"><b>手順 ' + (i + 1) + '</b><small>' +
        esc(typeof s === 'string' ? s : (s.text || s.title || '')) + '</small></div></div>';
    });
    openSheet(m.title || 'マニュアル', html);
  }

  async function openReports() {
    openSheet('データ / レポート', '<div class="pg-empty">集計しています...</div>');
    try {
      state.report = await call('pguide_getReportBundle', { year: new Date().getFullYear() });
    } catch (e) {
      state.report = { success: false, message: (e && e.message) || '集計できませんでした' };
    }
    var r = state.report || {};
    var html = '';
    if (!r.success) {
      html = '<p class="pg-error">' + esc(r.message || 'レポートを取得できませんでした') + '</p>';
    } else {
      html += '<div class="pg-kpis">';
      html += '<div class="pg-kpi"><b>' + esc(r.salesYen || 0) + '</b><span>売上(円)</span></div>';
      html += '<div class="pg-kpi"><b>' + esc(r.expenseYen || 0) + '</b><span>経費(円)</span></div>';
      html += '<div class="pg-kpi"><b>' + esc(r.profitYen || 0) + '</b><span>収支(円)</span></div>';
      html += '</div>';
      html += '<h3>昨年との収量比較</h3><table class="pg-table"><tr><th>作物</th><th>今年</th><th>昨年</th></tr>';
      (r.yieldCompare || []).forEach(function (row) {
        html += '<tr><td>' + esc(row.crop) + '</td><td>' + esc(row.thisYear) + '</td><td>' + esc(row.lastYear) + '</td></tr>';
      });
      if (!(r.yieldCompare || []).length) html += '<tr><td colspan="3">収量データがありません</td></tr>';
      html += '</table>';
      html += '<h3>農機・資材コスト</h3><table class="pg-table"><tr><th>区分</th><th>金額</th></tr>';
      (r.costRows || []).forEach(function (row) {
        html += '<tr><td>' + esc(row.label) + '</td><td>' + esc(row.yen) + '円</td></tr>';
      });
      html += '</table>';
    }
    openSheet('データ / レポート', html);
  }

  function openCalendar() {
    var list = ((state.schedule && state.schedule.activeSchedules) || []).filter(function (t) { return !t.compDate && !t.isCompleted; });
    var html = '<div class="pg-list">';
    if (!list.length) html += '<div class="pg-empty">未完了の予定はありません</div>';
    list.slice(0, 40).forEach(function (t) {
      html += '<div class="pg-item"><div class="pg-grow"><b>' + esc(t.workName || '予定') + '</b><small>' +
        esc(t.schedDate || t.date || '') + ' ／ ' + esc(t.fieldName || '') +
        ' ／ 担当: ' + esc(t.person || '未設定') + '</small></div></div>';
    });
    html += '</div>';
    html += '<label class="pg-label">作業</label><select class="pg-select" id="pgCalWork">' +
      WORK_PRESETS.map(function (w) { return '<option>' + w + '</option>'; }).join('') + '</select>';
    html += '<label class="pg-label">圃場</label><select class="pg-select" id="pgCalField"><option value="">指定なし</option>' + fieldOptions() + '</select>';
    html += '<label class="pg-label">日付</label><input class="pg-input" id="pgCalDate" type="date" value="' + todayYmd() + '">';
    html += '<label class="pg-label">担当者</label><select class="pg-select" id="pgCalPerson"><option value="">未設定</option>' + memberOptions() + '</select>';
    html += '<label class="pg-label">作物</label><input class="pg-input" id="pgCalCrop">';
    html += '<button type="button" class="pg-btn" id="pgSaveCalBtn">予定を追加</button>';
    openSheet('タスク / カレンダー', html);
  }

  async function saveCalendar() {
    var field = fieldById($('pgCalField').value);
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
      toast((e && e.message) || '予定を追加できませんでした');
    }
  }

  function openStockItem(id) {
    var it = ((state.inventory && state.inventory.items) || []).find(function (x) { return String(x.id) === String(id); });
    if (!it) return;
    var html = '<p class="pg-muted">' + esc(it.category || '') + ' ／ 残 ' + esc(it.stock) + esc(it.stockUnit || '') + '</p>';
    html += '<label class="pg-label">個数</label><input class="pg-input" id="pgMoveQty" type="number" step="0.01" value="1">';
    html += '<label class="pg-label">メモ</label><input class="pg-input" id="pgMoveNote">';
    html += '<button type="button" class="pg-btn" data-move="入庫" data-id="' + esc(it.id) + '">入庫</button>';
    html += '<button type="button" class="pg-btn secondary" data-move="出庫" data-id="' + esc(it.id) + '">出庫</button>';
    html += '<button type="button" class="pg-btn ghost" data-move="棚卸" data-id="' + esc(it.id) + '">棚卸し</button>';
    openSheet(it.name, html);
  }

  async function moveStock(id, op) {
    try {
      await call('inventory_move', {
        id: id,
        op: op,
        qty: Number($('pgMoveQty').value),
        note: $('pgMoveNote').value.trim(),
        userName: state.userName
      });
      state.inventory = await call('inventory_getAll', {});
      closeSheet();
      renderStock();
      toast(op + 'を記録しました');
    } catch (e) {
      toast((e && e.message) || '在庫を更新できませんでした');
    }
  }

  function openNewStock() {
    var html = '<label class="pg-label">品名</label><input class="pg-input" id="pgStockName">';
    html += '<label class="pg-label">分類</label><select class="pg-select" id="pgStockCat">' +
      STOCK_CATS.map(function (c) { return '<option>' + c + '</option>'; }).join('') + '</select>';
    html += '<label class="pg-label">初期在庫</label><input class="pg-input" id="pgStockQty" type="number" value="0">';
    html += '<label class="pg-label">単位</label><input class="pg-input" id="pgStockUnit" value="個">';
    html += '<button type="button" class="pg-btn" id="pgSaveStockBtn">登録する</button>';
    openSheet('品目を登録', html);
  }

  async function saveStockItem() {
    try {
      await call('inventory_saveItem', {
        userName: state.userName,
        item: {
          name: $('pgStockName').value.trim(),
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
      toast((e && e.message) || '登録できませんでした');
    }
  }

  function openInspect(id, name, type) {
    var html = '<p class="pg-muted">' + esc(name) + '</p>';
    html += '<label class="pg-label">点検種別</label><select class="pg-select" id="pgInspType"><option>始動前点検</option><option>定期点検</option><option>給油時点検</option></select>';
    html += '<label class="pg-label">アワメータ</label><input class="pg-input" id="pgInspHour" type="number" step="0.1">';
    html += '<label class="pg-label">結果</label><input class="pg-input" id="pgInspSummary" placeholder="異常なし など">';
    html += '<label class="pg-label">コメント</label><textarea class="pg-textarea" id="pgInspComment"></textarea>';
    html += '<button type="button" class="pg-btn" id="pgSaveInspBtn" data-id="' + esc(id) + '" data-name="' + esc(name) + '" data-type="' + esc(type) + '">点検を記録</button>';
    html += '<button type="button" class="pg-btn secondary" id="pgLoadInspBtn" data-id="' + esc(id) + '">この農機の履歴</button>';
    openSheet('点検記録', html);
  }

  async function saveInspect() {
    var btn = $('pgSaveInspBtn');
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
      closeSheet();
      toast('点検記録を保存しました');
    } catch (e) {
      toast((e && e.message) || '点検を保存できませんでした');
    }
  }

  async function loadInspectHistory(id) {
    try {
      var res = await call('machine_loadInspectionRecords', { limit: 50 });
      var rows = ((res && res.records) || res || []).filter(function (r) { return !id || String(r.machineId) === String(id); });
      var html = '<div class="pg-list">';
      if (!rows.length) html += '<div class="pg-empty">点検履歴はありません</div>';
      rows.slice(0, 40).forEach(function (r) {
        html += '<div class="pg-item"><div class="pg-grow"><b>' + esc(r.machineName || r.machineId) +
          '</b><small>' + esc(r.date || '') + ' ／ ' + esc(r.inspectionType || '') + ' ／ ' + esc(r.summary || '') + '</small></div></div>';
      });
      html += '</div>';
      openSheet('点検履歴', html);
    } catch (e) {
      toast('点検履歴を取得できませんでした');
    }
  }

  function openNewAsset() {
    var html = '<label class="pg-label">種類</label><select class="pg-select" id="pgAssetKind"><option value="machine">農機</option><option value="vehicle">車両</option><option value="tool">道具</option></select>';
    html += '<label class="pg-label">名称 / 型式</label><input class="pg-input" id="pgAssetName">';
    html += '<label class="pg-label">燃料（農機）</label><input class="pg-input" id="pgAssetFuel" placeholder="軽油 など">';
    html += '<button type="button" class="pg-btn" id="pgSaveAssetBtn">登録する</button>';
    openSheet('ガレージに登録', html);
  }

  async function saveAsset() {
    var kind = $('pgAssetKind').value;
    var name = $('pgAssetName').value.trim();
    if (!name) { toast('名称を入力してください'); return; }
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
      renderGarage();
      toast('登録しました');
    } catch (e) {
      toast((e && e.message) || '登録できませんでした');
    }
  }

  function openInfo() {
    var list = global.PASSION_MAP_RELEASES || [];
    var html = '<div class="pg-list">';
    list.slice(0, 30).forEach(function (r) {
      html += '<div class="pg-item"><div class="pg-grow"><b>' + esc(r.date || '') + '</b><small>' +
        esc(String(r.message || '').replace(/^Manual:\s*/, '')) + '</small></div></div>';
    });
    html += '</div>';
    openSheet('更新情報', html);
  }

  function openBell() {
    var html = '<div class="pg-list">';
    if (!(state.deliveries || []).length) html += '<div class="pg-empty">新しい通知はありません</div>';
    (state.deliveries || []).forEach(function (d) {
      html += '<div class="pg-item"><div class="pg-grow"><b>' + esc(d.title || '通知') + '</b><small>' +
        esc(d.body || '') + '</small></div></div>';
    });
    html += '</div><button type="button" class="pg-btn secondary" id="pgNotifySetBtn">通知設定</button>';
    openSheet('アクティビティ通知', html);
  }

  function openMe() {
    var html = '<p><b>' + esc(state.userName) + '</b><br><span class="pg-muted">' +
      esc(state.userId) + ' ／ ' + esc(state.role) + '</span></p>';
    html += '<button type="button" class="pg-btn secondary" id="pgMeCalBtn">自分の担当予定</button>';
    html += '<button type="button" class="pg-btn secondary" id="pgMeLogBtn">自分の作業記録</button>';
    html += '<a class="pg-btn ghost" href="privacy.html" style="text-decoration:none;">プライバシーポリシー</a>';
    html += '<button type="button" class="pg-btn danger" id="pgDeleteAccountBtn">アカウントを削除</button>';
    html += '<button type="button" class="pg-btn" id="pgLogoutBtn">ログアウト</button>';
    openSheet('マイページ', html);
  }

  function logout() {
    ['passionMapUserId', 'passionMapUserPw', 'passionMapUserName', 'passionMapUserRole', 'passionMapSupabaseSession'].forEach(function (k) {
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
      logout();
    } catch (e) {
      toast((e && e.message) || 'アカウント削除に失敗しました');
    }
  }

  function bind() {
    $('pgLoginBtn').onclick = async function () {
      $('pgLoginError').textContent = '';
      var id = $('pgLoginId').value.trim();
      var pw = $('pgLoginPw').value;
      if (!id || !pw) {
        $('pgLoginError').textContent = 'スタッフIDとパスワードを入力してください';
        return;
      }
      $('pgLoginBtn').disabled = true;
      try {
        await loginWith(id, pw, $('pgLoginOrg').value.trim());
        await enterApp();
      } catch (e) {
        $('pgLoginError').textContent = (e && e.message) || 'ログインできませんでした';
      }
      $('pgLoginBtn').disabled = false;
    };
    $('pgPortalLoginBtn').onclick = function () {
      location.href = 'index.html?next=jguide.html';
    };
    $('pgSheetClose').onclick = closeSheet;
    $('pgSheet').onclick = function (ev) { if (ev.target === $('pgSheet')) closeSheet(); };
    $('pgInfoBtn').onclick = openInfo;
    $('pgBellBtn').onclick = openBell;
    $('pgMeBtn').onclick = openMe;
    document.querySelectorAll('.pg-bottom button').forEach(function (btn) {
      btn.onclick = function () { setTab(btn.getAttribute('data-tab')); };
    });
    $('pgMain').onclick = function (ev) {
      var t = ev.target.closest('[data-home],[data-logtab],[data-logid],[data-gar],[data-insp],[data-stockcat],[data-stockid],[data-open-cal]');
      if (!t) {
        if (ev.target.id === 'pgNewLogBtn') openLogForm();
        if (ev.target.id === 'pgClearLogFilter') { state.logFilterField = ''; renderLog(); }
        if (ev.target.id === 'pgInvFullBtn' && global.InventoryUI) InventoryUI.open();
        if (ev.target.id === 'pgNewStockBtn') openNewStock();
        if (ev.target.id === 'pgStockInBtn' && global.InventoryUI) InventoryUI.open();
        if (ev.target.id === 'pgNewAssetBtn') openNewAsset();
        return;
      }
      if (t.hasAttribute('data-home')) {
        var h = t.getAttribute('data-home');
        if (h === 'manual') openManuals();
        if (h === 'report') openReports();
        if (h === 'calendar') openCalendar();
        if (h === 'log') setTab('log');
      }
      if (t.hasAttribute('data-open-cal')) openCalendar();
      if (t.hasAttribute('data-logtab')) {
        document.querySelectorAll('[data-logtab]').forEach(function (c) { c.classList.toggle('is-on', c === t); });
        var kind = t.getAttribute('data-logtab');
        var box = $('pgLogList');
        if (kind === 'sow') {
          box.innerHTML = renderSowItems();
          box.insertAdjacentHTML('beforeend', '<button type="button" class="pg-btn" id="pgNewSowBtn">＋ 播種を登録</button>');
        } else if (kind === 'plant') box.innerHTML = renderPlantItems();
        else box.innerHTML = renderWorkLogItems(workRecords());
      }
      if (t.id === 'pgNewSowBtn' || ev.target.id === 'pgNewSowBtn') openSowForm();
      if (t.hasAttribute('data-logid')) {
        var rec = workRecords().find(function (r) { return String(r.id) === t.getAttribute('data-logid'); });
        if (rec) {
          openSheet(rec.workName || '作業記録', '<p class="pg-muted">' + esc(rec.date) + ' ／ ' + esc(rec.fieldName) +
            '</p><p>作物: ' + esc(rec.crop || '-') + '</p><p>記録者: ' + esc(rec.author) +
            '</p><p>資材: ' + esc(String(rec.materials || '-')) + '</p><p>' + esc(rec.comment || '') + '</p>' +
            '<button type="button" class="pg-btn danger" id="pgDelLogBtn" data-id="' + esc(rec.id) + '" data-field="' + esc(rec.fieldId) + '">この記録を削除</button>');
        }
      }
      if (t.hasAttribute('data-gar')) {
        document.querySelectorAll('[data-gar]').forEach(function (c) { c.classList.toggle('is-on', c === t); });
        $('pgGarageList').innerHTML = renderGarageItems(t.getAttribute('data-gar'));
      }
      if (t.hasAttribute('data-insp')) openInspect(t.getAttribute('data-insp'), t.getAttribute('data-inspname'), t.getAttribute('data-insptype'));
      if (t.hasAttribute('data-stockcat')) { state.stockCat = t.getAttribute('data-stockcat'); renderStock(); }
      if (t.hasAttribute('data-stockid')) openStockItem(t.getAttribute('data-stockid'));
    };
    $('pgSheetBody').onclick = function (ev) {
      var t = ev.target;
      if (t.id === 'pgSaveLogBtn') saveLog();
      if (t.id === 'pgSaveSowBtn') saveSow();
      if (t.id === 'pgSaveCalBtn') saveCalendar();
      if (t.id === 'pgSaveStockBtn') saveStockItem();
      if (t.id === 'pgSaveInspBtn') saveInspect();
      if (t.id === 'pgLoadInspBtn') loadInspectHistory(t.getAttribute('data-id'));
      if (t.id === 'pgSaveAssetBtn') saveAsset();
      if (t.id === 'pgNotifySetBtn' && global.PassionMapNotifications) PassionMapNotifications.openSettings();
      if (t.id === 'pgMeCalBtn') openCalendar();
      if (t.id === 'pgMeLogBtn') { closeSheet(); setTab('log'); }
      if (t.id === 'pgLogoutBtn') logout();
      if (t.id === 'pgDeleteAccountBtn') deleteAccount();
      if (t.hasAttribute('data-manual')) openManualDetail(t.getAttribute('data-manual'));
      if (t.hasAttribute('data-move')) moveStock(t.getAttribute('data-id'), t.getAttribute('data-move'));
      if (t.id === 'pgDelLogBtn') deleteLog(t.getAttribute('data-id'), t.getAttribute('data-field'));
      var man = t.closest('[data-manual]');
      if (man) openManualDetail(man.getAttribute('data-manual'));
    };
  }

  async function deleteLog(id, fieldId) {
    if (!confirm('この記録を削除しますか？ 引き落とした在庫は戻します。')) return;
    try {
      await call('deleteRecordItem', { id: fieldId, recordId: id, userName: state.userName });
      closeSheet();
      await loadCore();
      renderLog();
      toast('記録を削除し、在庫を戻しました');
    } catch (e) {
      toast((e && e.message) || '削除できませんでした');
    }
  }

  async function enterApp() {
    $('pgLogin').style.display = 'none';
    $('pgApp').classList.add('is-ready');
    $('pgMain').innerHTML = '<div class="pg-empty">読み込み中...</div>';
    await loadCore();
    try { await loadWeather(); } catch (e) { state.weather = { label: '取得失敗' }; }
    setTab('home');
    if (global.JGuideApkUpdater) JGuideApkUpdater.checkForUpdate();
  }

  async function boot() {
    bind();
    var params = new URLSearchParams(location.search);
    if (params.get('fromPortal') === '1') {
      history.replaceState({}, '', 'jguide.html');
    }
    try {
      if (await restoreSession()) {
        await enterApp();
        return;
      }
    } catch (e) {
      $('pgLoginError').textContent = (e && e.message) || '';
    }
    $('pgLogin').style.display = 'flex';
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
