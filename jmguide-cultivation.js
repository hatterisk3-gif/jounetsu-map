/**
 * JMGuide 用 栽培計画ローダー
 *
 * 予定確認アプリと同じ栽培計画画面（cultivation_modal.html / cultivation.js など）を、
 * 初めて開いたときだけ順番に読み込む。
 * schedule.js は読み込まず、栽培計画が必要とする関数だけをここに用意する。
 */
(function (global) {
  'use strict';

  var STYLE_FILES = ['cultivation-multi.css'];
  var MODAL_FILE = 'cultivation_modal.html';
  var SCRIPT_FILES = [
    'cultivation-alerts.js',
    'variety_maker_catalog.js',
    'cultivation.js',
    'cultivation-solar-spacing.js',
    'cultivation-temp-guide.js',
    'cost_calc.js',
    'crop_work.js',
    'cultivation-multi.js'
  ];
  var UNE3D_INBOUND_KEY = 'pm_une3d_inbound_v1';

  var loadedFiles = {};
  var loadPromise = null;
  var ready = false;
  var openToken = 0;
  var picker = null;

  function host() { return global.__jgCultivationHost || {}; }
  function byId(id) { return document.getElementById(id); }

  function toast(msg, isError) {
    if (typeof host().toast === 'function') host().toast(msg, isError);
    else if (isError) alert(msg);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function round1(n) { return Math.round((Number(n) || 0) * 10) / 10; }

  function isShown(el) {
    return !!el && el.getClientRects().length > 0;
  }

  /* ---------- ファイルの読み込み ---------- */
  function assetVersion() {
    var rel = global.PASSION_MAP_RELEASES;
    if (Array.isArray(rel) && rel[0] && rel[0].id) return String(rel[0].id);
    return '';
  }

  function withVersion(file) {
    var v = assetVersion();
    return v ? file + '?v=' + encodeURIComponent(v) : file;
  }

  function loadStyle(file) {
    if (loadedFiles[file]) return Promise.resolve();
    return new Promise(function (resolve) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = withVersion(file);
      link.onload = function () { loadedFiles[file] = true; resolve(); };
      // 見た目だけのファイルなので、失敗しても画面は開く
      link.onerror = function () { link.remove(); resolve(); };
      document.head.appendChild(link);
    });
  }

  function loadScript(file) {
    if (loadedFiles[file]) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = withVersion(file);
      s.onload = function () { loadedFiles[file] = true; resolve(); };
      s.onerror = function () {
        s.remove();
        reject(new Error(file + ' を読み込めませんでした'));
      };
      document.body.appendChild(s);
    });
  }

  async function loadModalHtml() {
    if (loadedFiles[MODAL_FILE]) return;
    var res = await fetch(withVersion(MODAL_FILE));
    if (!res.ok) throw new Error(MODAL_FILE + ' を読み込めませんでした（' + res.status + '）');
    var html = await res.text();
    var box = byId('cultivationModalContainer');
    if (!box) {
      box = document.createElement('div');
      box.id = 'cultivationModalContainer';
      document.body.appendChild(box);
    }
    box.innerHTML = html;
    loadedFiles[MODAL_FILE] = true;
  }

  function ensureLoaded(onProgress) {
    if (ready) return Promise.resolve();
    if (loadPromise) return loadPromise;
    loadPromise = (async function () {
      var total = STYLE_FILES.length + 1 + SCRIPT_FILES.length;
      var done = 0;
      var step = function () {
        done += 1;
        if (typeof onProgress === 'function') onProgress(done, total);
      };
      syncHostGlobals();
      installCompat();
      for (var i = 0; i < STYLE_FILES.length; i++) { await loadStyle(STYLE_FILES[i]); step(); }
      await loadModalHtml();
      step();
      for (var j = 0; j < SCRIPT_FILES.length; j++) { await loadScript(SCRIPT_FILES[j]); step(); }
      document.body.classList.add('jg-cp-loaded');
      ready = true;
    })();
    loadPromise.catch(function () {}).then(function () { if (!ready) loadPromise = null; });
    return loadPromise;
  }

  function showLoading() {
    var el = byId('jgCpLoading');
    if (!el) {
      el = document.createElement('div');
      el.id = 'jgCpLoading';
      el.className = 'pg-cp-loading';
      el.innerHTML = '<div class="pg-cp-loading-box" role="status"><div class="pg-cp-spinner"></div>' +
        '<b>栽培計画を準備しています</b><small id="jgCpLoadingText"></small></div>';
      document.body.appendChild(el);
    }
    byId('jgCpLoadingText').textContent = '初回だけ少し時間がかかります';
  }

  function updateLoading(done, total) {
    var t = byId('jgCpLoadingText');
    if (t) t.textContent = done + ' / ' + total;
  }

  function hideLoading() {
    var el = byId('jgCpLoading');
    if (el) el.remove();
  }

  /* ---------- JMGuide のデータを栽培計画へ渡す ---------- */
  function syncHostGlobals() {
    var h = host();
    if (typeof h.prepareNative === 'function') h.prepareNative();
    var init = (typeof h.initData === 'function' && h.initData()) || {};
    var byIdMap = {};
    (Array.isArray(init.polygons) ? init.polygons : []).forEach(function (p) {
      if (p && p.id != null) byIdMap[String(p.id)] = p;
    });
    // 拠点ピンを含む全件（拠点の緯度経度の解決に使う）
    global._schedInitPolygonsById = byIdMap;
    var pdl = init.pdl || {};
    if (Array.isArray(pdl.crops)) global._schedPdlCrops = pdl.crops;
    if (Array.isArray(pdl.cropCultSettings)) global._schedCropCultSettings = pdl.cropCultSettings;
    global.currentUserName = (typeof h.userName === 'function' && h.userName()) || '';
  }

  /** 栽培計画を開く。kind: 'plan'（モード選択）/ 'list'（計画一覧） */
  async function open(kind) {
    var token = ++openToken;
    if (!ready) showLoading();
    try {
      await ensureLoaded(updateLoading);
    } catch (e) {
      if (token === openToken) {
        hideLoading();
        toast('栽培計画を開けませんでした。通信状況を確認して、もう一度お試しください', true);
      }
      return false;
    }
    hideLoading();
    if (token !== openToken) return false;
    syncHostGlobals();
    if (kind === 'list') {
      global.showPlanListModal({ mode: 'manage' });
    } else {
      // 拠点・作物の候補を先に取り始める（多品目モードの選択肢にも使う）
      if (typeof global.getCpMasterData_ === 'function' && !global.getCpMasterData_() &&
        typeof global.fetchCultivationMaster === 'function') {
        Promise.resolve(global.fetchCultivationMaster()).catch(function () {});
      }
      global.openCultivationPlanModal();
    }
    return true;
  }

  /* ---------- 畝CADの読み取り（schedule.js と同じ規則） ---------- */
  function parseCadUneSimData(raw) {
    if (!raw || String(raw).trim() === '' || String(raw).trim() === '[]') return null;
    var data;
    try { data = (typeof raw === 'string') ? JSON.parse(raw) : raw; } catch (e) { return null; }
    if (!data) return null;
    if (!Array.isArray(data) && Array.isArray(data.unePolygons)) return data;
    if (Array.isArray(data)) {
      return {
        unePolygons: data.map(function (item) {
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

  function getCadRidgeCoords(une) {
    if (!une) return null;
    if (Array.isArray(une.coords)) return une.coords;
    if (Array.isArray(une.polygon)) return une.polygon;
    if (Array.isArray(une)) return une;
    return null;
  }

  function getCadRidgeShapes(p) {
    var data = p ? parseCadUneSimData(p.uneSimData) : null;
    if (!data) return [];
    // 選択IDは元の並び順なので、除外しても番号を詰めない
    return data.unePolygons.map(function (u, index) {
      return { une: u, index: index, coords: getCadRidgeCoords(u) };
    }).filter(function (e) { return e.coords && e.coords.length >= 3; });
  }

  function getCadRidgeLabel(une, index) {
    if (une && une.customLabel) return String(une.customLabel);
    if (une && une.group) return String(une.group) + '-' + (index + 1);
    return '畝' + (index + 1);
  }

  function parseFieldSelectionId(selId) {
    var m = String(selId).match(/^(.+)#une#(\d+)$/);
    if (m) return { type: 'une', fieldId: m[1], uneIndex: parseInt(m[2], 10) };
    return { type: 'field', fieldId: String(selId), uneIndex: null };
  }

  function computeCoordsAreaAres(coords) {
    if (!coords || coords.length < 3 || !global.google || !google.maps || !google.maps.geometry) return 0;
    try {
      var path = coords.map(function (c) {
        return new google.maps.LatLng(
          typeof c.lat === 'function' ? c.lat() : parseFloat(c.lat),
          typeof c.lng === 'function' ? c.lng() : parseFloat(c.lng)
        );
      });
      return round1(google.maps.geometry.spherical.computeArea(path) / 100);
    } catch (e) {
      return 0;
    }
  }

  function loadedField(id) {
    return (global.loadedPolygons && global.loadedPolygons[String(id)]) || null;
  }

  function resolveFieldSelectionInfo(selId) {
    var parsed = parseFieldSelectionId(selId);
    var p = loadedField(parsed.fieldId);
    if (!p) return { area: 0, name: String(selId), fieldId: parsed.fieldId, type: parsed.type };
    if (parsed.type === 'field') {
      return { area: parseFloat(p.area) || 0, name: p.name || parsed.fieldId, fieldId: parsed.fieldId, type: 'field' };
    }
    var data = parseCadUneSimData(p.uneSimData);
    var une = data ? data.unePolygons[parsed.uneIndex] : null;
    return {
      area: computeCoordsAreaAres(getCadRidgeCoords(une)),
      name: (p.name || parsed.fieldId) + '(' + getCadRidgeLabel(une, parsed.uneIndex) + ')',
      fieldId: parsed.fieldId,
      type: 'une',
      uneIndex: parsed.uneIndex
    };
  }

  /** 圃場一覧の軽量データには畝の座標がないため、必要なときに図面を取得する */
  async function ensureFullCadUneSimData(p, preferLatest) {
    if (!p || p.id == null || !global.JmRidgeCad) return;
    if (!preferLatest && !p.uneSimData) return;
    var res = await global.JmRidgeCad.loadFieldRidges(p.id, p, { preferLocal: true });
    var data = res && res.uneSimData;
    if (!data || data._slim || !Array.isArray(data.unePolygons)) return;
    p.uneSimData = data;
    var live = loadedField(p.id);
    if (live) live.uneSimData = data;
  }

  /* ---------- 作付けカードの計算（schedule.js と同じ規則） ---------- */
  function findPlan(planId) {
    var plans = typeof global.getCpPlans_ === 'function' ? global.getCpPlans_() : [];
    return (plans || []).find(function (p) { return p && p.id === planId; }) || null;
  }

  function updatePlanRatio(planId, index, value) {
    var plan = findPlan(planId);
    if (!plan) return;
    if (!plan.harvestRatios) plan.harvestRatios = [];
    var ratios = plan.harvestRatios;
    var usedBefore = 0;
    for (var j = 0; j < index; j++) usedBefore += (ratios[j] || 0);
    var maxForThis = index === 0 ? 1 : round1(1 - round1(usedBefore));
    var v = parseFloat(value);
    ratios[index] = (isNaN(v) || v <= 0) ? 0 : Math.min(round1(v), maxForThis);
    // 以降の枠が残りを超えないようにする
    var used = 0;
    for (var k = 0; k <= index; k++) used += (ratios[k] || 0);
    used = round1(used);
    for (var n = index + 1; n < ratios.length; n++) {
      var rem = round1(1 - used);
      if ((ratios[n] || 0) > rem) ratios[n] = rem > 0 ? rem : 0;
      used = round1(used + (ratios[n] || 0));
    }
    global.updateCpCellsText(planId, true);
    if (typeof global.pushCpEditHistoryDebounced === 'function') global.pushCpEditHistoryDebounced(350);
  }

  function setCpPlanInputMode(planId, mode) {
    var plan = findPlan(planId);
    if (!plan) return;
    plan.inputMode = (mode === 'trays') ? 'trays' : 'area';
    var modeSel = byId('inputMode_' + planId);
    if (modeSel) modeSel.value = plan.inputMode;
    updateRowParams(planId, plan.inputMode);
  }

  function updateRowParams(planId, source) {
    var plan = findPlan(planId);
    if (!plan) return;
    var areaEl = byId('area_' + planId);
    var traysEl = byId('trays_' + planId);
    var yieldRateEl = byId('yieldRate_' + planId);
    var successEl = byId('seedlingSuccess_' + planId);
    var modeSel = byId('inputMode_' + planId);
    if (yieldRateEl) plan.yieldRate = parseFloat(yieldRateEl.value) || 0;
    if (successEl) plan.seedlingSuccess = parseFloat(successEl.value) || 0.1;
    if (modeSel && (modeSel.value === 'trays' || modeSel.value === 'area')) plan.inputMode = modeSel.value;
    else if (source === 'trays' || source === 'area') plan.inputMode = source;
    else if (!plan.inputMode) plan.inputMode = 'area';

    if (plan.inputMode === 'trays' && traysEl) plan.trays = Math.max(0, parseFloat(traysEl.value) || 0);
    else if (areaEl) plan.areaA = Math.max(0, parseFloat(areaEl.value) || 0);

    updateRowCalculations(planId);
    if (!global.cpBulkPlanLoadInProgress && typeof global.pushCpEditHistoryDebounced === 'function') {
      global.pushCpEditHistoryDebounced(400);
    }
  }

  function paintQtyInput(el, active, value, digits) {
    if (!el) return;
    el.disabled = !active;
    el.style.display = active ? '' : 'none';
    el.style.background = active ? '#fff' : '#f0f0f0';
    if (active && document.activeElement === el) return;
    if (typeof global.ensureCpNumericSelectValue === 'function') global.ensureCpNumericSelectValue(el, value, digits);
    else el.value = value != null ? value : '';
  }

  /** 面積と枚数（株数）の双方向計算 */
  function updateRowCalculations(planId) {
    var plan = findPlan(planId);
    if (!plan) return;
    var pSpaceM = (parseFloat(plan.pSpace) || 0) / 100;
    var rSpaceM = (parseFloat(plan.rSpace) || 0) / 100;
    var rows = parseFloat(plan.rows) || 0;
    var holes = parseFloat(plan.holes) || 1;
    var success = Math.max(0.01, parseFloat(plan.seedlingSuccess) || 0.9);
    var yieldRate = parseFloat(plan.yieldRate) || 0;
    var ypp = parseFloat(plan.yieldPerPlant) || 1;
    var ipp = parseFloat(plan.itemsPerPack) || 1;
    var canGeom = pSpaceM > 0 && rSpaceM > 0 && rows > 0;
    var areaPerPlant = canGeom ? (rSpaceM / rows) * pSpaceM : 0;
    var byTrays = plan.inputMode === 'trays';
    var totalPlants = 0;

    if (byTrays) {
      plan.trays = Math.max(0, parseFloat(plan.trays) || 0);
      totalPlants = Math.floor((holes === 1 ? plan.trays : plan.trays * holes) * success);
      if (canGeom) plan.areaA = round1((totalPlants * areaPerPlant) / 100);
    } else if (canGeom && plan.areaA > 0) {
      totalPlants = Math.floor((plan.areaA * 100) / areaPerPlant);
      var seedlings = Math.ceil(totalPlants / success);
      plan.trays = holes === 1 ? seedlings : Math.ceil(seedlings / holes);
    } else {
      plan.trays = 0;
    }
    plan.yield = totalPlants > 0 ? Math.floor((totalPlants * yieldRate * ypp) / ipp) : 0;

    var unit = holes === 1 ? '株' : '枚';
    var modeSel = byId('inputMode_' + planId);
    if (modeSel) {
      modeSel.value = byTrays ? 'trays' : 'area';
      var opt = Array.from(modeSel.options).find(function (o) { return o.value === 'trays'; });
      if (opt) opt.textContent = unit;
    }
    paintQtyInput(byId('area_' + planId), !byTrays, plan.areaA, 1);
    paintQtyInput(byId('trays_' + planId), byTrays, plan.trays, 0);
    var setText = function (id, text) { var el = byId(id + planId); if (el) el.textContent = text; };
    setText('cpQtyUnit_', byTrays ? unit : 'a');
    setText('calcTrays_', (plan.trays || 0).toLocaleString());
    setText('calcYield_', (plan.yield || 0).toLocaleString());
    setText('unitTrays_', unit);
    setText('unitTraysInput_', unit);
    setText('qtyLabel_', unit);
    setText('cardPSpace_', plan.pSpace || '-');
    var badge = byId('cardPSpaceCustomBadge_' + planId);
    if (badge) badge.style.display = plan.pSpaceCustom ? 'inline-block' : 'none';

    ['updateVarietyCardFieldsDisplay', 'refreshCpSeedProcureDisplay', 'refreshCpPlanEconomics', 'updateCpCellsText'].forEach(function (fn) {
      if (typeof global[fn] === 'function') global[fn](planId);
    });
  }

  /* ---------- 3Dシミュレーターへの移動 ---------- */
  function openUnePlan3d(opts) {
    opts = opts || {};
    var go = function () {
      var bridgeId = opts.bridgeId || ('jg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
      try {
        if (!opts.skipInboundOverwrite) {
          localStorage.setItem(UNE3D_INBOUND_KEY, JSON.stringify({
            bridgeId: bridgeId,
            sentAt: Date.now(),
            source: 'jmguide',
            ridgeNo: String(opts.ridgeNo || '1'),
            planTitle: String(opts.ridgeName || ''),
            fields: Object.keys(global.loadedPolygons || {}).map(function (id) {
              return { id: id, name: String(global.loadedPolygons[id].name || '') };
            })
          }));
        }
        localStorage.setItem(host().une3dReturnKey, 'jmguide');
      } catch (e) {}
      var params = new URLSearchParams({ from: 'jmguide', bridgeId: bridgeId });
      if (opts.ridgeName) params.set('ridgeName', String(opts.ridgeName).trim().slice(0, 80));
      if (Number(opts.lengthCm) > 0) params.set('lengthCm', String(Math.round(Number(opts.lengthCm))));
      if (Number(opts.widthCm) > 0) params.set('widthCm', String(Math.round(Number(opts.widthCm))));
      navigate('une-plan-3d/index.html?' + params.toString());
    };
    // 畝が決まっていない呼び出しは、ホームの3Dと同じ圃場・畝の選択シートを経由する
    if (!opts.bridgeId && !opts.skipInboundOverwrite && typeof host().openUne3dSetup === 'function') {
      go = function () {
        if (isShown(byId('cultivationPlanModal')) && typeof global.closeCultivationPlanModal === 'function') {
          global.closeCultivationPlanModal({ force: true });
        }
        if (isShown(byId('cpModeSelectModal')) && typeof global.closeCpModeSelectModal === 'function') {
          global.closeCpModeSelectModal();
        }
        host().openUne3dSetup();
      };
    }
    // 3Dの承認結果は保存済みの多品目計画へ反映されるので、未保存のままでは移動しない
    var draftBadge = byId('cmDraftBadge');
    if (isShown(byId('cmPlanModal')) && draftBadge && draftBadge.classList.contains('is-dirty')) {
      alert('未保存の変更があります。\n「保存」を押してから、もう一度3Dを開いてください。');
      return;
    }
    if (isShown(byId('cultivationPlanModal')) && typeof global.showCpLeaveWarningModal_ === 'function') {
      global.showCpLeaveWarningModal_({ onProceed: go });
      return;
    }
    go();
  }

  function navigate(url) {
    if (typeof host().navigate === 'function') host().navigate(url);
    else global.location.href = url;
  }

  /* ---------- schedule.js の代わりに用意する関数 ---------- */
  function installCompat() {
    var compat = {
      parseCadUneSimData: parseCadUneSimData,
      getCadRidgeShapes: getCadRidgeShapes,
      getCadRidgeCoords: getCadRidgeCoords,
      getCadRidgeLabel: getCadRidgeLabel,
      parseFieldSelectionId: parseFieldSelectionId,
      computeCoordsAreaAres: computeCoordsAreaAres,
      resolveFieldSelectionInfo: resolveFieldSelectionInfo,
      ensureFullCadUneSimData_: ensureFullCadUneSimData,
      updatePlanRatio: updatePlanRatio,
      setCpPlanInputMode: setCpPlanInputMode,
      updateRowParams: updateRowParams,
      updateRowCalculations: updateRowCalculations,
      openFieldSelectMap: openFieldSelectMap,
      jmguidePickFieldForMultiCrop_: pickFieldForMultiCrop,
      openUnePlan3dFromSchedule_: openUnePlan3d,
      customAlert: function (msg) { alert(msg); },
      loadData: function () { if (typeof host().refreshSchedule === 'function') host().refreshSchedule(); }
    };
    Object.keys(compat).forEach(function (name) {
      if (typeof global[name] !== 'function') global[name] = compat[name];
    });
  }

  /* ---------- 地図からの圃場・畝選択 ---------- */
  function openFieldSelectMap(planId) {
    var plan = findPlan(planId);
    if (!plan) return;
    openPicker({
      title: '圃場・畝を選ぶ',
      multi: true,
      plan: plan,
      selected: (plan.fieldIds || []).map(String),
      onDone: function (ids) {
        var current = findPlan(planId);
        if (!current) return;
        current.fieldIds = ids;
        if (typeof global.updateVarietyCardFieldsDisplay === 'function') global.updateVarietyCardFieldsDisplay(planId);
        if (typeof global.saveCultivationPlan === 'function') global.saveCultivationPlan({ keepOpen: true, silent: true });
        if (typeof global.pushCpEditHistory === 'function') global.pushCpEditHistory();
      }
    });
  }

  function pickFieldForMultiCrop(onPicked) {
    openPicker({
      title: '圃場を選ぶ',
      multi: false,
      selected: [],
      onDone: function (ids) {
        var p = loadedField(ids[0]);
        if (p && typeof onPicked === 'function') onPicked(p);
      }
    });
  }

  function closePicker() {
    if (!picker) return;
    picker.el.remove();
    picker = null;
  }

  function openPicker(opts) {
    closePicker();
    var h = host();
    if (!global.google || !google.maps || typeof h.fields !== 'function') {
      toast('地図を読み込めませんでした', true);
      return;
    }
    syncHostGlobals();

    var entries = [];
    h.fields().forEach(function (f) {
      var path = h.polygonPath(f);
      if (path.length >= 3) entries.push({ field: f, path: path, center: h.polygonCenter(path) });
    });
    if (!entries.length) {
      toast('地図に表示できる圃場がありません', true);
      return;
    }

    var el = document.createElement('div');
    el.id = 'jgCpPicker';
    el.className = 'pg-une3d-picker pg-cp-picker';
    el.innerHTML =
      '<div class="pg-une3d-picker-top">' +
        '<button type="button" class="pg-une3d-picker-close" data-cp-pick="close" aria-label="閉じる">×</button>' +
        '<div class="pg-une3d-picker-title">' + esc(opts.title) + '</div>' +
        '<button type="button" class="pg-une3d-picker-ok" data-cp-pick="ok">確定</button>' +
      '</div>' +
      '<div class="pg-une3d-picker-map-wrap">' +
        '<div class="pg-une3d-picker-map"></div>' +
        '<div class="pg-une3d-picker-search">' +
          '<input type="search" placeholder="🔍 圃場名で探す..." autocomplete="off" aria-label="圃場名で探す">' +
          '<div class="pg-une3d-picker-sugs" hidden></div>' +
        '</div>' +
        '<div class="pg-une3d-picker-fabs">' +
          '<button type="button" class="pg-une3d-fab" data-cp-pick="gps" aria-label="現在地へ移動" title="現在地へ移動">📍</button>' +
        '</div>' +
      '</div>' +
      '<div class="pg-une3d-picker-panel"></div>';
    document.body.appendChild(el);

    var self = picker = { el: el };
    var alive = function () { return picker === self; };
    var panel = el.querySelector('.pg-une3d-picker-panel');
    var okBtn = el.querySelector('[data-cp-pick="ok"]');
    var searchInp = el.querySelector('input[type="search"]');
    var sugs = el.querySelector('.pg-une3d-picker-sugs');

    var selected = opts.selected.slice();
    var active = null;
    var ridges = [];
    var ridgeLoading = false;
    var ridgeOverlays = [];
    var polys = {};
    var labels = [];
    var userDot = null;

    var view = h.initialView(entries);
    var map = new google.maps.Map(el.querySelector('.pg-une3d-picker-map'), {
      center: view.center,
      zoom: view.zoom,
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
    if (view.fitBounds) map.fitBounds(view.fitBounds, { top: 72, bottom: 130, left: 24, right: 24 });

    function selectionsOf(fieldId) {
      return selected.filter(function (id) { return parseFieldSelectionId(id).fieldId === String(fieldId); });
    }

    function removeField(fieldId) {
      selected = selected.filter(function (id) { return parseFieldSelectionId(id).fieldId !== String(fieldId); });
    }

    function paintFields() {
      Object.keys(polys).forEach(function (fid) {
        var it = polys[fid];
        var isActive = !!active && String(active.id) === fid;
        var isSel = selectionsOf(fid).length > 0;
        var base = h.fieldBaseColor(it.field);
        it.poly.setOptions({
          strokeColor: isActive ? '#E65100' : (isSel ? '#FFD600' : base),
          fillColor: (isActive || isSel) ? '#FFEB3B' : base,
          fillOpacity: isActive && ridges.length ? 0.15 : (isSel ? 0.65 : (isActive ? 0.3 : 0.45)),
          strokeWeight: (isActive || isSel) ? 4 : 2.5,
          zIndex: isActive ? 3 : (isSel ? 2 : 1)
        });
      });
    }

    function paintRidges() {
      ridgeOverlays.forEach(function (o) {
        if (o.index == null) return;
        var on = !!active && selected.indexOf(active.id + '#une#' + o.index) >= 0;
        o.shape.setOptions({
          strokeColor: on ? '#F57F17' : '#33691E',
          fillColor: on ? '#FFEB3B' : '#8BC34A',
          fillOpacity: on ? 0.85 : 0.5,
          strokeWeight: on ? 3 : 1.5
        });
      });
    }

    function clearRidges() {
      ridgeOverlays.forEach(function (o) { o.shape.setMap(null); });
      ridgeOverlays = [];
    }

    function drawRidges() {
      clearRidges();
      if (!opts.multi) return;
      ridges.forEach(function (r) {
        var shape = new google.maps.Polygon({ paths: r.coords, map: map, strokeOpacity: 1, zIndex: 10, clickable: true });
        shape.addListener('click', function () { toggleRidge(r.index); });
        ridgeOverlays.push({ shape: shape, index: r.index });
        var mid = h.polygonCenter(r.coords.map(function (c) { return { lat: Number(c.lat), lng: Number(c.lng) }; }));
        var mk = new google.maps.Marker({
          map: map, position: mid, clickable: false, zIndex: 13,
          label: { text: getCadRidgeLabel(r.une, r.index), color: '#fff', fontSize: '11px', fontWeight: 'bold', className: 'polygon-label' },
          icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 }
        });
        ridgeOverlays.push({ shape: mk });
      });
    }

    function toggleRidge(index) {
      if (!active) return;
      var fid = String(active.id);
      var selId = fid + '#une#' + index;
      var at = selected.indexOf(selId);
      if (at >= 0) {
        selected.splice(at, 1);
      } else {
        // 圃場全体と畝は同時に選ばない
        selected = selected.filter(function (id) { return id !== fid; });
        selected.push(selId);
      }
      repaint();
    }

    function toggleWhole() {
      if (!active) return;
      var fid = String(active.id);
      var had = selected.indexOf(fid) >= 0;
      removeField(fid);
      if (!had) selected.push(fid);
      repaint();
    }

    function repaint() {
      paintFields();
      paintRidges();
      renderPanel();
    }

    function targetArea() {
      var input = byId('area_' + opts.plan.id);
      return (input && parseFloat(input.value)) || parseFloat(opts.plan.areaA) || 0;
    }

    function cadButton(label) {
      return h.isAdmin() ? '<button type="button" class="pg-une3d-cad-btn" data-cp-pick="cad">🚜 ' + label + '</button>' : '';
    }

    function renderActive() {
      if (!active) return '<div class="pg-une3d-picker-hint">地図上の圃場をタップしてください</div>';
      var html = '<div class="pg-une3d-picker-head"><b>' + esc(active.name || '圃場') + '</b>' +
        '<div class="pg-une3d-picker-head-meta"><span>' +
        (ridgeLoading ? '畝を確認中...' : (ridges.length ? '畝 ' + ridges.length + '本' : '畝CADなし')) + '</span>' +
        (ridgeLoading ? '' : cadButton(ridges.length ? '畝CAD' : '畝CADを作る')) + '</div></div>';
      if (ridgeLoading) return html;
      if (!opts.multi) {
        if (ridges.length) return html + '<div class="pg-une3d-picker-hint">「確定」で、この圃場の畝を計画表へ取り込みます。</div>';
        return html + '<div class="pg-une3d-picker-hint">' + (h.isAdmin()
          ? 'この圃場には畝CADがありません。先に「畝CADを作る」で畝を登録してください。'
          : 'この圃場には畝CADがありません。管理者に作成を依頼してください。') + '</div>';
      }
      var whole = selected.indexOf(String(active.id)) >= 0;
      html += '<div class="pg-une3d-chips"><button type="button" class="pg-une3d-chip' + (whole ? ' is-active' : '') +
        '" data-cp-pick="whole" aria-pressed="' + whole + '"><b>圃場全体</b><small>' + round1(active.area) + 'a</small></button>';
      ridges.forEach(function (r) {
        var on = selected.indexOf(active.id + '#une#' + r.index) >= 0;
        html += '<button type="button" class="pg-une3d-chip' + (on ? ' is-active' : '') + '" data-cp-ridge="' + r.index +
          '" aria-pressed="' + on + '"><b>' + esc(getCadRidgeLabel(r.une, r.index)) + '</b><small>' +
          computeCoordsAreaAres(r.coords) + 'a</small></button>';
      });
      return html + '</div>';
    }

    function renderPanel() {
      var chips = panel.querySelector('.pg-une3d-chips');
      var keepScroll = chips ? chips.scrollLeft : 0;
      var html = '';
      if (opts.multi) {
        var infos = selected.map(resolveFieldSelectionInfo);
        var sum = round1(infos.reduce(function (a, i) { return a + (i.area || 0); }, 0));
        var target = round1(targetArea());
        var rest = round1(target - sum);
        html += '<div class="pg-cp-pick-sum"><span>' + esc([opts.plan.crop, opts.plan.variety].filter(Boolean).join(' - ')) + '</span>' +
          '<span>選択 <b>' + sum + 'a</b> / 目標 ' + target + 'a' + (rest > 0 ? '（あと ' + rest + 'a）' : '') + '</span></div>';
        if (infos.length) {
          html += '<div class="pg-cp-pick-list">' + infos.map(function (info, i) {
            return '<button type="button" data-cp-remove="' + i + '" aria-label="' + esc(info.name) + 'を外す">' + esc(info.name) + '<i aria-hidden="true">×</i></button>';
          }).join('') + '</div>';
        }
      }
      panel.innerHTML = html + renderActive();
      var next = panel.querySelector('.pg-une3d-chips');
      if (next) next.scrollLeft = keepScroll;
      okBtn.disabled = !opts.multi && (!active || ridgeLoading || !ridges.length);
    }

    async function loadRidges(field) {
      ridgeLoading = true;
      renderPanel();
      var p = loadedField(field.id) || field;
      try { await ensureFullCadUneSimData(p, true); } catch (e) {}
      if (!alive() || active !== field) return false;
      ridges = getCadRidgeShapes(p);
      ridgeLoading = false;
      drawRidges();
      return true;
    }

    async function tapField(field, fromSearch) {
      sugs.hidden = true;
      var same = active === field;
      if (same && ridgeLoading) return;
      if (same) {
        if (opts.multi && !ridges.length) toggleWhole();
        return;
      }
      active = field;
      ridges = [];
      clearRidges();
      paintFields();
      var bounds = new google.maps.LatLngBounds();
      h.polygonPath(field).forEach(function (pt) { bounds.extend(pt); });
      map.fitBounds(bounds, { top: 72, bottom: 60, left: 24, right: 24 });
      if (!(await loadRidges(field))) return;
      // 畝のない圃場は、地図のタップだけで圃場全体を選ぶ
      if (opts.multi && !fromSearch && !ridges.length && !selectionsOf(field.id).length) selected.push(String(field.id));
      repaint();
    }

    function openCad() {
      var field = active;
      if (!field || typeof h.openCad !== 'function') return;
      h.openCad(field, {
        onClosed: function () {
          if (!alive() || active !== field) return;
          syncHostGlobals();
          loadRidges(field).then(function (ok) { if (ok) repaint(); });
        }
      });
    }

    entries.forEach(function (entry) {
      var item = h.createFieldPolygon(map, entry.field, function (f) { tapField(f); });
      if (!item) return;
      polys[String(entry.field.id)] = item;
      var mk = new google.maps.Marker({
        map: map, position: entry.center, clickable: true, zIndex: 4,
        label: { text: h.fieldLabelText(entry.field, entry.path), color: '#fff', fontSize: '12px', fontWeight: 'bold', className: 'polygon-label' },
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 }
      });
      mk.addListener('click', function () { tapField(entry.field); });
      labels.push(mk);
    });
    var syncLabels = function () {
      var show = (map.getZoom() || 0) >= 15;
      labels.forEach(function (m) { m.setVisible(show); });
    };
    syncLabels();
    map.addListener('zoom_changed', syncLabels);
    map.addListener('dragstart', function () { sugs.hidden = true; });

    searchInp.oninput = function () {
      var q = searchInp.value.trim().toLowerCase();
      sugs.hidden = !q;
      if (!q) return;
      var hits = entries.filter(function (e) { return String(e.field.name || '').toLowerCase().indexOf(q) >= 0; }).slice(0, 12);
      sugs.innerHTML = hits.length ? hits.map(function (e) {
        return '<button type="button" class="pg-une3d-picker-sug" data-cp-field="' + esc(e.field.id) + '"><span>' + esc(e.field.name) + '</span>' +
          (e.field.location ? '<small>' + esc(e.field.location) + '</small>' : '') + '</button>';
      }).join('') : '<div class="pg-une3d-picker-sug">該当する圃場がありません</div>';
    };

    el.addEventListener('click', function (ev) {
      var t = ev.target;
      var fieldBtn = t.closest('[data-cp-field]');
      if (fieldBtn) {
        var hit = entries.find(function (e) { return String(e.field.id) === fieldBtn.getAttribute('data-cp-field'); });
        searchInp.value = '';
        searchInp.blur();
        if (hit) tapField(hit.field, true);
        return;
      }
      var ridgeBtn = t.closest('[data-cp-ridge]');
      if (ridgeBtn) { toggleRidge(Number(ridgeBtn.getAttribute('data-cp-ridge'))); return; }
      var rm = t.closest('[data-cp-remove]');
      if (rm) { selected.splice(Number(rm.getAttribute('data-cp-remove')), 1); repaint(); return; }
      var act = t.closest('[data-cp-pick]');
      if (!act) return;
      var kind = act.getAttribute('data-cp-pick');
      if (kind === 'close') closePicker();
      else if (kind === 'whole') toggleWhole();
      else if (kind === 'cad') openCad();
      else if (kind === 'gps') moveToGps();
      else if (kind === 'ok') {
        var c = map.getCenter();
        if (c) h.saveView(c.lat(), c.lng(), map.getZoom());
        var result = opts.multi ? selected.slice() : [String(active.id)];
        closePicker();
        opts.onDone(result);
      }
    });

    function moveToGps() {
      if (!navigator.geolocation) { toast('現在地を取得できませんでした', true); return; }
      navigator.geolocation.getCurrentPosition(function (p) {
        if (!alive()) return;
        var pos = { lat: p.coords.latitude, lng: p.coords.longitude };
        if (userDot) userDot.setPosition(pos);
        else {
          userDot = new google.maps.Marker({
            map: map, position: pos, clickable: false, zIndex: 15,
            icon: { path: google.maps.SymbolPath.CIRCLE, scale: 7, fillColor: '#4285F4', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2.5 }
          });
        }
        map.setCenter(pos);
        map.setZoom(17);
      }, function () { toast('現在地を取得できませんでした', true); }, { enableHighAccuracy: true, timeout: 6000 });
    }

    paintFields();
    renderPanel();
    // 選択済みの圃場があれば、最初の圃場を開いた状態にする
    if (selected.length) {
      var firstId = parseFieldSelectionId(selected[0]).fieldId;
      var first = entries.find(function (e) { return String(e.field.id) === firstId; });
      if (first) tapField(first.field, true);
    }
  }

  /* ---------- 戻る操作 ---------- */
  var CLOSE_BY_BUTTON = {
    cpLeaveWarningModal: 'cpLeaveWarnCancelBtn',
    cpSaveConflictModal: 'cpSaveConflictCancel',
    cmRowEditModal: 'cmRowEditClose',
    cmRidgeEditModal: 'cmRidgeEditClose',
    cmNoteModal: 'cmNoteClose',
    cmPlanListModal: 'cmPlanListClose',
    cmCheckModal: 'cmCheckClose',
    cmWorkCellModal: 'cmWorkCellClose'
  };
  var CLOSE_BY_FUNCTION = {
    cpModeSelectModal: 'closeCpModeSelectModal',
    historyListModal: 'closePlanListModal',
    varietyMetaDialog: 'closeVarietyMetaDialog',
    cpBasicMasterModal: 'closeCpBasicMasterManager',
    cpPresetSaveModal: 'closeCpPresetSaveModal',
    cpCroptypePickModal: 'closeCroptypePickModal',
    cpPaintQtyPop: 'closeCpPaintQtyEditor',
    cpQuickVarietyPopover: 'closeCpQuickVarietyPopover',
    cpHarvestTargetPlanDialog: 'closeCpHarvestTargetPlanDialog',
    cpCropHarvestModal: 'closeCropHarvestChartModal',
    cpOverallPlanModal: 'closeOverallPlanReviewModal',
    cpTagConfirmModal: 'closeCpTagConfirmModal',
    cpSimpleSaveModal: 'closeCpSimpleSaveModal',
    varietyRegistrationModal: 'closeVarietyRegistrationModal',
    croptypeRegistrationModal: 'closeCroptypeRegistrationModal',
    registeredCroptypeListModal: 'closeRegisteredCroptypeListModal',
    cropCostCalcModal: 'closeCropCostCalcModal',
    cultivationPlanModal: 'closeCultivationPlanModal',
    cmPlanModal: 'closeMultiCropPlanModal'
  };
  var HIDE_ONLY = ['pmAlertPhotoZoom', 'pmAlertDetailModal', 'pmQuickReportModal', 'ridgeCultModal'];

  function layerZ(el) {
    // 計画画面の中に置かれた小画面は、親より手前にあるものとして扱う
    var z = parseInt(global.getComputedStyle(el).zIndex, 10) || 0;
    var parent = el.parentElement ? el.parentElement.closest('#cultivationPlanModal, #cmPlanModal') : null;
    return parent ? (parseInt(global.getComputedStyle(parent).zIndex, 10) || 0) + 1 + z / 1e6 : z;
  }

  /** 一番手前の画面を1つだけ閉じる。閉じた（または戻る操作を受け止めた）ら true */
  function handleBack() {
    if (byId('jgCpLoading')) {
      openToken += 1;
      hideLoading();
      return true;
    }
    if (picker) {
      closePicker();
      return true;
    }
    if (!ready) return false;
    var progress = byId('cpLoadProgressOverlay');
    if (isShown(progress)) {
      var cancel = byId('cpLoadProgressCancel');
      if (isShown(cancel)) cancel.click();
      return true;
    }
    var top = null;
    var topZ = -1;
    Object.keys(CLOSE_BY_BUTTON).concat(Object.keys(CLOSE_BY_FUNCTION), HIDE_ONLY).forEach(function (id) {
      var el = byId(id);
      if (!isShown(el)) return;
      var z = layerZ(el);
      if (z >= topZ) { top = el; topZ = z; }
    });
    if (!top) return false;
    var btn = CLOSE_BY_BUTTON[top.id] && byId(CLOSE_BY_BUTTON[top.id]);
    var fn = CLOSE_BY_FUNCTION[top.id] && global[CLOSE_BY_FUNCTION[top.id]];
    if (btn) btn.click();
    else if (typeof fn === 'function') fn();
    else if (top.id === 'pmAlertPhotoZoom' || top.id === 'ridgeCultModal') top.remove();
    else top.style.display = 'none';
    return true;
  }

  // ブラウザの「戻る」も同じ順番で閉じる（cultivation.js の登録より先に受け取る）
  global.addEventListener('popstate', function (ev) {
    var planOpen = isShown(byId('cultivationPlanModal'));
    if (!planOpen && !picker) return;
    ev.stopImmediatePropagation();
    try { global.history.pushState({ cpModalGuard: true }, ''); } catch (e) {}
    handleBack();
  });

  global.JMGuideCultivation = {
    open: open,
    handleBack: handleBack,
    isReady: function () { return ready; }
  };
})(window);
