(function (global) {
  'use strict';

  var VALID_CATS = ['栽培', '生産', '出荷/配送', '育苗', '研修/調整', '管理/事務', '研究/開発', '保全/整備'];
  var FIELD_CATS = ['栽培', '生産'];
  var STEPS = ['time', 'work', 'place', 'details', 'comment'];
  var STEP_LABEL = { time: '時間', work: '作業', place: '場所', details: '詳細', comment: 'コメント' };

  var host = null;
  var draft = null;
  var cache = [];
  var cacheReady = false;
  var loading = null;

  function h() { return host || {}; }
  function st() { return (h().state) || {}; }
  function pdl() { return (st().init && st().init.pdl) || {}; }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return h().esc ? h().esc(s) : String(s == null ? '' : s); }
  function toast(msg, err) { if (h().toast) h().toast(msg, err); }
  function call(action, params) { return h().call(action, params); }

  function todayYmd() {
    if (h().todayYmd) return h().todayYmd();
    var d = new Date();
    var z = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
  }
  function nowHm() {
    var d = new Date();
    var z = function (n) { return (n < 10 ? '0' : '') + n; };
    return z(d.getHours()) + ':' + z(d.getMinutes());
  }
  function normalizeYmd(val) {
    if (h().normalizeYmd) return h().normalizeYmd(val);
    var s = String(val || '').trim();
    var m = s.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (!m) return '';
    var z = function (n) { return (Number(n) < 10 ? '0' : '') + Number(n); };
    return m[1] + '-' + z(m[2]) + '-' + z(m[3]);
  }

  function parseFlag(v) {
    if (v === true || v === 1) return true;
    if (v === false || v === 0) return false;
    if (typeof v === 'number' && !isNaN(v)) return v !== 0;
    var s = String(v == null ? '' : v).trim().toLowerCase();
    if (!s) return null;
    if (['1', 'true', 'yes', 'on', 'はい', '有'].indexOf(s) >= 0) return true;
    if (['0', 'false', 'no', 'off', 'いいえ', '無', 'なし'].indexOf(s) >= 0) return false;
    return null;
  }
  function pickFlag(saved, fallback) {
    var p = parseFlag(saved);
    return p == null ? fallback : p;
  }
  function normCat(cat) {
    return String(cat || '')
      .replace(/[／⁄∕]/g, '/')
      .replace(/[・･·∙]/g, '/')
      .replace(/\s*\/\s*/g, '/')
      .trim();
  }
  function cropKey(val) {
    var s = String(val || '').trim();
    if (!s || s === '__common__' || s === '共通' || s === 'すべて' || s === '全て') return '__common__';
    return s;
  }
  function cropLabel(val) {
    return cropKey(val) === '__common__' ? '共通' : String(val || '');
  }
  function isFieldCat(cat) {
    var c = String(cat || '').trim();
    if (!c) return false;
    if (FIELD_CATS.indexOf(c) >= 0) return true;
    var parts = c.split(/[\/／]/).map(function (s) { return s.trim(); }).filter(Boolean);
    return parts.length > 1 && parts.some(function (p) { return FIELD_CATS.indexOf(p) >= 0; });
  }
  function isMaintCat(cat) {
    var c = String(cat || '').trim();
    return !!c && (c === '保全/整備' || c.indexOf('整備') >= 0 || c.indexOf('保全') >= 0 || c.indexOf('修理') >= 0);
  }
  function catMatches(workCat, selected) {
    var w = normCat(workCat);
    var s = normCat(selected);
    if (!s || s === 'すべて') return true;
    if (!w) return false;
    if (w === s) return true;
    var sp = s.split('/').filter(Boolean);
    var wp = w.split('/').filter(Boolean);
    if (sp.length > 1 && sp.indexOf(w) >= 0) return true;
    if (wp.length > 1 && sp.length === 1 && wp.indexOf(s) >= 0) return true;
    if (isMaintCat(s) && isMaintCat(w)) return true;
    return false;
  }

  function workMaster() {
    return (pdl().workMaster || []).filter(function (w) {
      if (!w || !w.name) return false;
      if (String(w.name).indexOf('work_extra_') === 0) return false;
      return true;
    });
  }
  function findWork(name) {
    var n = String(name || '').trim();
    return workMaster().find(function (w) { return String(w.name || '').trim() === n; }) || null;
  }
  function workCropKeys(w) {
    if (!w) return ['__common__'];
    var list = [];
    if (Array.isArray(w.crops) && w.crops.length) list = w.crops.map(function (c) { return String(c || '').trim(); }).filter(Boolean);
    else if (w.cropName) list = String(w.cropName).split(/[,、]/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!list.length) return ['__common__'];
    var keys = [];
    list.forEach(function (c) {
      var k = cropKey(c);
      if (k && keys.indexOf(k) < 0) keys.push(k);
    });
    return keys.length ? keys : ['__common__'];
  }
  function workMatchesCrops(w, crops) {
    if (!crops || !crops.length) return true;
    var keys = workCropKeys(w);
    if (keys.indexOf('__common__') >= 0) return true;
    return crops.some(function (c) { return keys.indexOf(cropKey(c)) >= 0; });
  }
  function categories() {
    var fromPdl = (pdl().workCategories || []).map(function (c) {
      return String((typeof c === 'string' ? c : (c && c.name)) || '').trim();
    }).filter(Boolean);
    var list = fromPdl.length ? fromPdl : VALID_CATS.slice();
    workMaster().forEach(function (w) {
      var c = String(w.category || '').trim();
      if (c && list.indexOf(c) < 0) list.push(c);
    });
    return list;
  }
  function cropsMaster() {
    var names = [];
    (pdl().crops || []).forEach(function (c) {
      var n = String((c && c.name) || c || '').trim();
      if (n && names.indexOf(n) < 0) names.push(n);
    });
    workMaster().forEach(function (w) {
      workCropKeys(w).forEach(function (k) {
        if (k !== '__common__' && names.indexOf(k) < 0) names.push(k);
      });
    });
    return names;
  }

  function inferFlags(workName, category) {
    var n = String(workName || '').trim();
    var c = String(category || '').trim();
    return {
      showMachine: c.indexOf('農機') >= 0,
      showField: isFieldCat(c) || isMaintCat(c),
      showMapPin: false,
      showFuel: n.indexOf('給油') >= 0,
      showRidgePolygon: n.indexOf('畝立') >= 0,
      showMaintenance: /整備|修理|点検|清掃|保全|交換/.test(n),
      showFieldMaintenance: /圃場整備|ハウス整備|施設整備|排水|畔|畦畔/.test(n),
      showMember: false,
      showWorkRegistration: false
    };
  }
  function flagsFor(workName, category) {
    var w = findWork(workName);
    var cat = String((w && w.category) || category || '').trim();
    var inferred = inferFlags(workName, cat);
    var machinery = String(category || cat).indexOf('農機') >= 0 || cat.indexOf('農機') >= 0;
    return {
      showMachine: machinery ? true : pickFlag(w && w.showMachine, inferred.showMachine),
      showField: pickFlag(w && w.showField, inferred.showField),
      showMapPin: pickFlag(w && w.showMapPin, inferred.showMapPin),
      showFuel: pickFlag(w && w.showFuel, inferred.showFuel),
      showRidgePolygon: pickFlag(w && w.showRidgePolygon, inferred.showRidgePolygon),
      showMaintenance: pickFlag(w && w.showMaintenance, inferred.showMaintenance),
      showFieldMaintenance: pickFlag(w && w.showFieldMaintenance, inferred.showFieldMaintenance),
      showMember: pickFlag(w && w.showMember, inferred.showMember),
      showWorkRegistration: pickFlag(w && w.showWorkRegistration, inferred.showWorkRegistration),
      showShipmentQty: pickFlag(w && w.showShipmentQty, false),
      shipmentQtyScope: (w && w.shipmentQtyScope === 'individual') ? 'individual' : 'all'
    };
  }
  function fieldSelectRules() {
    try {
      var raw = JSON.parse(localStorage.getItem('passionMapFieldSelectRules') || '{}') || {};
      return {
        categories: (raw.categories && typeof raw.categories === 'object') ? raw.categories : {},
        works: (raw.works && typeof raw.works === 'object') ? raw.works : {}
      };
    } catch (e) {
      return { categories: {}, works: {} };
    }
  }
  function showFieldSelect(workName, category) {
    var rules = fieldSelectRules();
    if (workName && Object.prototype.hasOwnProperty.call(rules.works, workName)) return !!rules.works[workName];
    var w = findWork(workName);
    if (w) {
      var parsed = parseFlag(w.showField);
      if (parsed != null) return parsed;
    }
    if (category && category !== 'すべて' && Object.prototype.hasOwnProperty.call(rules.categories, category)) {
      return !!rules.categories[category];
    }
    if (String(workName || '').indexOf('休憩') >= 0) return false;
    if (String(workName || '').indexOf('給油') >= 0) return false;
    if (isFieldCat(category) || isMaintCat(category)) return true;
    return false;
  }
  function requiresField(workName, category) {
    if (String(workName || '').indexOf('休憩') >= 0) return false;
    if (!showFieldSelect(workName, category)) return false;
    return isFieldCat(category);
  }
  function needsPlaceStep() {
    if (!draft) return false;
    if (draft.timeMode !== 'work') return false;
    return showFieldSelect(draft.workName, draft.category) || flagsFor(draft.workName, draft.category).showField;
  }

  function isSowing(name) { var n = String(name || '').trim(); return n === '播種' || n.indexOf('播種') === 0; }
  function isPlanting(name) { var n = String(name || '').trim(); return n === '定植' || n.indexOf('定植') === 0 || n.indexOf('植付') >= 0; }
  function isRidge(name) { var n = String(name || '').trim(); return n === '畝立て' || n.indexOf('畝立て') === 0 || n.indexOf('畝立') >= 0; }
  function isHarvest(name) { return String(name || '').trim() === '収穫'; }
  function isLotUse(name) { var n = String(name || ''); return n.indexOf('パック') >= 0 || n.indexOf('選別') >= 0 || n.indexOf('パッキング') >= 0; }
  function isIrrigation(name) { var n = String(name || ''); return n.indexOf('潅水') >= 0 || n.indexOf('灌水') >= 0; }
  function isWaterValve(name) { var n = String(name || ''); return isIrrigation(n) || n.indexOf('田まわり') >= 0 || n.indexOf('田回り') >= 0 || n.indexOf('田廻り') >= 0; }
  function isDelivery(name, cat) {
    if (String(cat || '') === '出荷・運搬' || String(cat || '') === '出荷/配送') return true;
    var n = String(name || '');
    return /配送|運搬|集荷|納品|出荷|配達|送迎|移動/.test(n);
  }
  function isFuelWork(name) { return String(name || '').indexOf('給油') >= 0; }
  function isMaintWork(name, category) {
    var f = flagsFor(name, category);
    if (f.showMaintenance) return true;
    return /整備|修理|点検|清掃|保全/.test(String(name || ''));
  }

  function fields() { return h().fields ? h().fields() : []; }
  function signs() { return h().signs ? h().signs() : []; }
  function polyById(id) {
    var all = fields().concat(signs());
    return all.find(function (p) { return String(p.id) === String(id); }) || null;
  }
  function machines() {
    var list = h().machineList ? h().machineList() : [];
    if (list.length) return list;
    return pdl().machines || [];
  }
  function vehicles() {
    var list = h().vehicleList ? h().vehicleList() : [];
    if (list.length) return list;
    return pdl().vehicles || [];
  }
  function members() { return pdl().userLocations || []; }
  function machineName(m) {
    return String((m && (m.displayName || m.name || m.id)) || '');
  }
  function vehicleName(v) {
    return String((v && (v.name || v.plateNumber || v.id)) || '');
  }

  function emptyDraft(prefill) {
    var pf = prefill || {};
    return {
      step: 'time',
      timeMode: 'work',
      editId: pf.editId || '',
      workDate: pf.date || todayYmd(),
      startTime: pf.startTime || '',
      endTime: pf.endTime || '',
      crops: pf.crop ? String(pf.crop).split(/[,、]/).map(function (s) { return s.trim(); }).filter(Boolean) : [],
      category: pf.category || '',
      workName: pf.workName || '',
      workQuery: '',
      fieldIds: pf.fieldId ? [String(pf.fieldId)] : [],
      machines: [],
      vehicles: [],
      members: [],
      alsoSaveForMembers: false,
      detailedWorks: [],
      concurrentWorks: [],
      mapPins: [],
      deliveryOrigin: { name: '' },
      deliveryDestination: { name: '' },
      comment: pf.comment || '',
      photos: [],
      keptUrls: [],
      extraOpen: {},
      sowing: {},
      planting: {},
      harvest: { scope: 'group', autoCreateLot: true, scaleItems: [] },
      ridge: {},
      valves: {},
      drains: {},
      pumps: [],
      fuel: { date: todayYmd(), targetId: '', amount: '', hourMeter: '' },
      maintenance: { targetId: '', symptom: '', content: '', parts: '' },
      fieldMaint: { category: '露地', items: [] },
      lotUse: { ids: [], remain: '', status: '使用中' },
      costHint: ''
    };
  }

  function calcTotal(start, end) {
    if (!start || !end) return '';
    var a = start.split(':');
    var b = end.split(':');
    var sm = parseInt(a[0], 10) * 60 + parseInt(a[1], 10);
    var em = parseInt(b[0], 10) * 60 + parseInt(b[1], 10);
    if (isNaN(sm) || isNaN(em)) return '';
    var diff = em - sm;
    if (diff < 0) diff += 24 * 60;
    var hh = Math.floor(diff / 60);
    var mm = diff % 60;
    return hh + '時間' + (mm < 10 ? '0' : '') + mm + '分';
  }

  function chip(label, on, attr) {
    return '<button type="button" class="pg-chip' + (on ? ' is-on' : '') + '" ' + attr + '>' + esc(label) + '</button>';
  }

  function syncDraftFromDom() {
    if (!draft) return;
    var dateEl = $('wlDate');
    if (dateEl) draft.workDate = dateEl.value || draft.workDate;
    var stEl = $('wlStart');
    if (stEl) draft.startTime = stEl.value || '';
    var enEl = $('wlEnd');
    if (enEl) draft.endTime = enEl.value || '';
    var qEl = $('wlWorkSearch');
    if (qEl) draft.workQuery = qEl.value || '';
    var cEl = $('wlComment');
    if (cEl) draft.comment = cEl.value || '';
    var also = $('wlAlsoMembers');
    if (also) draft.alsoSaveForMembers = !!also.checked;
    var sowTag = $('wlSowTag');
    if (sowTag) {
      draft.sowing = {
        tag: sowTag.value.trim(),
        variety: ($('wlSowVar') && $('wlSowVar').value.trim()) || '',
        nurseryName: ($('wlSowNur') && $('wlSowNur').value.trim()) || '',
        direction: ($('wlSowDir') && $('wlSowDir').value.trim()) || '',
        sowingDate: ($('wlSowDate') && $('wlSowDate').value) || draft.workDate,
        trays: ($('wlSowTrays') && $('wlSowTrays').value) || '',
        holes: ($('wlSowHoles') && $('wlSowHoles').value) || '',
        cropName: draft.crops[0] || ''
      };
    }
    if ($('wlPlantTag')) {
      draft.planting = {
        tag: $('wlPlantTag').value.trim(),
        variety: ($('wlPlantVar') && $('wlPlantVar').value.trim()) || '',
        plantingDate: ($('wlPlantDate') && $('wlPlantDate').value) || draft.workDate,
        plantCount: ($('wlPlantCount') && $('wlPlantCount').value) || '',
        trays: ($('wlPlantTrays') && $('wlPlantTrays').value) || '',
        note: ($('wlPlantNote') && $('wlPlantNote').value.trim()) || '',
        cropName: draft.crops[0] || ''
      };
    }
    if ($('wlHarvCount')) {
      draft.harvest.containerType = ($('wlHarvCont') && $('wlHarvCont').value) || '';
      draft.harvest.containerCount = $('wlHarvCount').value || '';
      draft.harvest.contentUnit = ($('wlHarvUnit') && $('wlHarvUnit').value) || '';
      draft.harvest.contentQty = ($('wlHarvQty') && $('wlHarvQty').value) || '';
      draft.harvest.autoCreateLot = !!($('wlHarvLot') && $('wlHarvLot').checked);
      var scopeEl = document.querySelector('input[name="wlHarvScope"]:checked');
      draft.harvest.scope = scopeEl ? scopeEl.value : 'group';
    }
    document.querySelectorAll('[data-ridge-field]').forEach(function (block) {
      var pid = block.getAttribute('data-ridge-field');
      draft.ridge[pid] = {
        workedRidges: (block.querySelector('.wl-ridge-worked') || {}).value || '',
        nextRidge: (block.querySelector('.wl-ridge-next') || {}).value || '',
        ridgeCount: (block.querySelector('.wl-ridge-count') || {}).value || '',
        completed: !!(block.querySelector('.wl-ridge-done') && block.querySelector('.wl-ridge-done').checked)
      };
    });
    document.querySelectorAll('.wl-valve').forEach(function (sel) {
      var key = sel.getAttribute('data-poly') + '_' + sel.getAttribute('data-valve');
      draft.valves[key] = sel.value;
    });
    document.querySelectorAll('.wl-drain').forEach(function (sel) {
      var key = sel.getAttribute('data-poly') + '_' + sel.getAttribute('data-valve');
      draft.drains[key] = sel.value;
    });
    if ($('wlFuelTarget')) {
      draft.fuel = {
        date: ($('wlFuelDate') && $('wlFuelDate').value) || draft.workDate,
        targetId: $('wlFuelTarget').value || '',
        amount: ($('wlFuelAmt') && $('wlFuelAmt').value) || '',
        hourMeter: ($('wlFuelMeter') && $('wlFuelMeter').value) || ''
      };
    }
    if ($('wlMaintTarget')) {
      draft.maintenance = {
        targetId: $('wlMaintTarget').value || '',
        symptom: ($('wlMaintSym') && $('wlMaintSym').value.trim()) || '',
        content: ($('wlMaintContent') && $('wlMaintContent').value.trim()) || '',
        parts: ($('wlMaintParts') && $('wlMaintParts').value.trim()) || ''
      };
    }
    if ($('wlDelivDest')) draft.deliveryDestination = { name: $('wlDelivDest').value.trim() };
    if ($('wlDelivOrig')) draft.deliveryOrigin = { name: $('wlDelivOrig').value.trim() };
    if ($('wlLotRemain')) {
      draft.lotUse.remain = $('wlLotRemain').value || '';
      draft.lotUse.status = ($('wlLotStatus') && $('wlLotStatus').value) || '使用中';
    }
    var fmCat = document.querySelector('input[name="wlFmCat"]:checked');
    if (fmCat) draft.fieldMaint.category = fmCat.value;
  }

  function setFoot(html) {
    var foot = $('pgSheetFoot');
    if (!foot) return;
    if (!html) {
      foot.hidden = true;
      foot.innerHTML = '';
      return;
    }
    foot.hidden = false;
    foot.innerHTML = html;
  }

  function renderFoot() {
    if (!draft) { setFoot(''); return; }
    var html = '<div class="wl-foot">';
    if (draft.timeMode === 'rest') {
      html += '<button type="button" class="pg-btn" id="wlSaveRestBtn">休憩を登録する</button>';
    } else if (draft.timeMode === 'lunch') {
      html += '<button type="button" class="pg-btn" id="wlSaveLunchBtn">昼休憩を登録する</button>';
    } else if (draft.step === 'comment' || draft.editId) {
      if (!draft.editId && draft.step === 'comment') {
        html += '<button type="button" class="pg-btn secondary" id="wlPrevBtn">戻る</button>';
      }
      html += '<button type="button" class="pg-btn" id="wlSaveBtn">' + (draft.editId ? '更新する' : '保存する') + '</button>';
    } else {
      html += '<button type="button" class="pg-btn secondary" id="wlPrevBtn"' + (draft.step === 'time' ? ' disabled' : '') + '>戻る</button>';
      html += '<button type="button" class="pg-btn" id="wlNextBtn">次へ</button>';
    }
    html += '</div>';
    setFoot(html);
  }

  function stepHeader() {
    var html = '<div class="wl-steps">';
    STEPS.forEach(function (id, i) {
      html += '<span class="wl-step' + (draft.step === id ? ' is-on' : '') + '">' + (i + 1) + ' ' + STEP_LABEL[id] + '</span>';
    });
    html += '</div>';
    if (draft.step !== 'time') {
      html += '<div class="wl-summary">';
      html += esc(draft.workDate || '') + ' ' + esc(draft.startTime || '--:--') + '〜' + esc(draft.endTime || '--:--');
      if (draft.workName) html += ' ／ ' + esc(draft.workName);
      if (draft.crops.length) html += ' ／ ' + esc(draft.crops.map(cropLabel).join('、'));
      html += '</div>';
    }
    return html;
  }

  function renderTime() {
    var html = '';
    if (!draft.editId) {
      html += '<div class="pg-chiprow is-wrap">';
      html += chip('作業', draft.timeMode === 'work', 'data-wl-mode="work"');
      html += chip('休憩', draft.timeMode === 'rest', 'data-wl-mode="rest"');
      html += chip('昼休憩', draft.timeMode === 'lunch', 'data-wl-mode="lunch"');
      html += '</div>';
    }
    html += '<label class="pg-label">作業日</label><input class="pg-input" id="wlDate" type="date" value="' + esc(draft.workDate) + '">';
    html += '<div class="pg-grid-2">';
    html += '<div><label class="pg-label">開始</label><input class="pg-input" id="wlStart" type="time" value="' + esc(draft.startTime) + '"></div>';
    html += '<div><label class="pg-label">終了</label><input class="pg-input" id="wlEnd" type="time" value="' + esc(draft.endTime) + '"></div>';
    html += '</div>';
    html += '<div class="wl-total">実作業時間 ' + esc(calcTotal(draft.startTime, draft.endTime) || '--') + '</div>';
    html += '<div class="pg-chiprow is-wrap">';
    html += '<button type="button" class="pg-chip" id="wlEndNow">終了を今にセット</button>';
    html += '<button type="button" class="pg-chip" id="wlMatchPrev">前の終了に合わせる</button>';
    html += '</div>';
    if (draft.timeMode === 'rest') html += '<p class="pg-muted">休憩は作業記録とは別枠で登録されます。</p>';
    if (draft.timeMode === 'lunch') html += '<p class="pg-muted">昼休憩は勤怠側に登録し、次の作業開始の目安にします。</p>';
    return html;
  }

  function filteredWorks() {
    var q = String((draft && draft.workQuery) || '').trim().toLowerCase();
    return workMaster().filter(function (w) {
      if (!catMatches(w.category, draft.category)) return false;
      if (!workMatchesCrops(w, draft.crops)) return false;
      if (!q) return true;
      var hay = [w.name, w.aliasNames, (w.aliases || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function workChipsHtml() {
    var list = filteredWorks();
    var html = '';
    if (!list.length) html += '<p class="pg-muted">該当する作業名がありません</p>';
    list.forEach(function (w) {
      html += chip(w.name, draft.workName === w.name, 'data-wl-work="' + esc(w.name) + '"');
    });
    return html;
  }

  function renderWork() {
    var html = '<label class="pg-label">作物 <span class="wl-req">必須</span></label><div class="pg-chiprow is-wrap">';
    html += chip('共通', draft.crops.indexOf('共通') >= 0 || draft.crops.indexOf('__common__') >= 0, 'data-wl-crop="共通"');
    cropsMaster().forEach(function (c) {
      html += chip(c, draft.crops.indexOf(c) >= 0, 'data-wl-crop="' + esc(c) + '"');
    });
    html += '</div>';
    if (!draft.crops.length) {
      html += '<p class="pg-muted">作物を選ぶと、カテゴリが表示されます</p>';
      return html;
    }
    html += '<label class="pg-label">カテゴリ</label><div class="pg-chiprow is-wrap">';
    categories().forEach(function (c) {
      html += chip(c, draft.category === c, 'data-wl-cat="' + esc(c) + '"');
    });
    html += '</div>';
    if (!draft.category) {
      html += '<p class="pg-muted">カテゴリを選ぶと、作業名が表示されます</p>';
      return html;
    }
    html += '<label class="pg-label">作業名</label>';
    html += '<input class="pg-input" id="wlWorkSearch" type="search" placeholder="作業名で検索" value="' + esc(draft.workQuery) + '" autocomplete="off" enterkeyhint="search">';
    html += '<div class="pg-chiprow is-wrap" id="wlWorkChips">' + workChipsHtml() + '</div>';
    var wObj = findWork(draft.workName);
    var details = [];
    if (wObj) {
      var raw = wObj.detailWorks || '';
      if (wObj.cropDetails && typeof wObj.cropDetails === 'object') {
        draft.crops.forEach(function (c) {
          var d = wObj.cropDetails[c] || wObj.cropDetails[cropKey(c)];
          if (d) raw += (raw ? ',' : '') + d;
        });
      }
      details = String(raw || '').split(/[,、\n]/).map(function (s) { return s.trim(); }).filter(Boolean);
    }
    if (details.length) {
      html += '<label class="pg-label">詳細作業</label><div class="pg-chiprow is-wrap">';
      details.forEach(function (d) {
        html += chip(d, draft.detailedWorks.indexOf(d) >= 0, 'data-wl-detail="' + esc(d) + '"');
      });
      html += '</div>';
    }
    html += '<label class="pg-label">同時作業</label>';
    (draft.concurrentWorks || []).forEach(function (cw, i) {
      html += '<div class="wl-row"><span>' + esc(cw.workName || '') + (cw.minutes ? (' ' + cw.minutes + '分') : '') + '</span>';
      html += '<button type="button" class="pg-chip" data-wl-cwdel="' + i + '">外す</button></div>';
    });
    html += '<div class="pg-grid-2"><input class="pg-input" id="wlCwName" placeholder="同時作業名"><input class="pg-input" id="wlCwMin" type="number" placeholder="分"></div>';
    html += '<button type="button" class="pg-btn secondary" id="wlCwAdd">同時作業を追加</button>';
    return html;
  }

  function renderPlace() {
    var html = '<label class="pg-label">圃場（複数可）</label><div class="pg-chiprow is-wrap">';
    fields().forEach(function (f) {
      html += chip(f.name, draft.fieldIds.indexOf(String(f.id)) >= 0, 'data-wl-field="' + esc(f.id) + '"');
    });
    html += '</div>';
    if (signs().length) {
      html += '<label class="pg-label">看板</label><div class="pg-chiprow is-wrap">';
      signs().forEach(function (s) {
        html += chip(s.name, draft.fieldIds.indexOf(String(s.id)) >= 0, 'data-wl-field="' + esc(s.id) + '"');
      });
      html += '</div>';
    }
    if (isDelivery(draft.workName, draft.category)) {
      html += '<label class="pg-label">運搬元</label><input class="pg-input" id="wlDelivOrig" value="' + esc((draft.deliveryOrigin && draft.deliveryOrigin.name) || '') + '">';
      html += '<label class="pg-label">運搬先</label><input class="pg-input" id="wlDelivDest" list="wlDelivList" value="' + esc((draft.deliveryDestination && draft.deliveryDestination.name) || '') + '">';
      html += '<datalist id="wlDelivList">' + (pdl().deliveryDestinations || []).map(function (d) {
        return '<option value="' + esc(d.name || d) + '">';
      }).join('') + '</datalist>';
    }
    return html;
  }

  function extraBtn(key, label) {
    var on = !!draft.extraOpen[key];
    return '<button type="button" class="pg-chip' + (on ? ' is-on' : '') + '" data-wl-extra="' + key + '">' + (on ? '▼ ' : '＋ ') + esc(label) + '</button>';
  }

  function cadPins(poly, type) {
    if (!poly || !poly.uneSimData) return [];
    try {
      var cad = typeof poly.uneSimData === 'string' ? JSON.parse(poly.uneSimData) : poly.uneSimData;
      if (!cad || !Array.isArray(cad.pins)) return [];
      return cad.pins.filter(function (p) { return p && p.type === type; });
    } catch (e) { return []; }
  }
  function cadUneCount(poly) {
    if (!poly || !poly.uneSimData) return 0;
    try {
      var cad = typeof poly.uneSimData === 'string' ? JSON.parse(poly.uneSimData) : poly.uneSimData;
      if (Array.isArray(cad)) return cad.length;
      if (cad && Array.isArray(cad.ridges)) return cad.ridges.length;
      if (cad && Array.isArray(cad.unes)) return cad.unes.length;
    } catch (e) {}
    return 0;
  }

  function renderDetails() {
    var f = flagsFor(draft.workName, draft.category);
    var html = '<p class="pg-muted">記録者: ' + esc(st().userName || '') + '</p>';
    html += '<div class="wl-total">実作業時間 ' + esc(calcTotal(draft.startTime, draft.endTime) || '--') + '</div>';

    html += '<label class="pg-label">使用車両</label><div class="pg-chiprow is-wrap">';
    vehicles().forEach(function (v) {
      var id = String(v.id || v.name);
      var on = draft.vehicles.some(function (x) { return String(x.id) === id; });
      html += chip(vehicleName(v), on, 'data-wl-veh="' + esc(id) + '"');
    });
    if (!vehicles().length) html += '<p class="pg-muted">車両がありません</p>';
    html += '</div>';

    if (f.showMachine || isMaintWork(draft.workName, draft.category)) {
      html += '<label class="pg-label">使用農機</label><div class="pg-chiprow is-wrap">';
      machines().forEach(function (m) {
        var id = String(m.id || m.name);
        var on = draft.machines.some(function (x) { return String(x.id) === id; });
        html += chip(machineName(m), on, 'data-wl-mac="' + esc(id) + '"');
      });
      html += '</div>';
      draft.machines.forEach(function (m) {
        html += '<label class="pg-label">' + esc(m.name) + ' の片づけ場所</label><select class="pg-select" data-wl-macloc="' + esc(m.id) + '">';
        html += '<option value="">変更しない</option>';
        signs().forEach(function (s) {
          html += '<option value="' + esc(s.id) + '"' + (String(m.locSignId) === String(s.id) ? ' selected' : '') + '>' + esc(s.name) + '</option>';
        });
        html += '</select>';
      });
    }

    if (f.showMember) {
      html += '<label class="pg-label">メンバー</label><div class="pg-chiprow is-wrap">';
      members().forEach(function (m) {
        var name = m.userName || m.userId;
        var on = draft.members.some(function (x) { return x.name === name; });
        html += chip(name, on, 'data-wl-mem="' + esc(name) + '" data-loc="' + esc(m.location || '') + '"');
      });
      html += '</div>';
      html += '<label class="wl-check"><input type="checkbox" id="wlAlsoMembers"' + (draft.alsoSaveForMembers ? ' checked' : '') + '> メンバー分も同時に登録する</label>';
    }

    if (f.showMapPin) {
      html += '<label class="pg-label">地図ピン</label>';
      (draft.mapPins || []).forEach(function (p, i) {
        html += '<div class="wl-row"><span>' + esc(p.lat) + ', ' + esc(p.lng) + '</span><button type="button" class="pg-chip" data-wl-pindel="' + i + '">外す</button></div>';
      });
      html += '<button type="button" class="pg-btn secondary" id="wlAddPin">現在地をピンする</button>';
    }

    html += '<label class="pg-label">追加記録</label><div class="pg-chiprow is-wrap">';
    if (isSowing(draft.workName)) html += extraBtn('sowing', '播種・育苗記録');
    if (isPlanting(draft.workName)) html += extraBtn('planting', '定植メモ・詳細');
    if (isRidge(draft.workName) || (isFieldCat(draft.category) && draft.fieldIds.length)) html += extraBtn('ridge', '畝進捗');
    if (isHarvest(draft.workName)) html += extraBtn('harvest', '収穫量記録');
    if (isLotUse(draft.workName)) html += extraBtn('lotUse', 'ロット使用');
    if (f.showFuel || isFuelWork(draft.workName)) html += extraBtn('fuel', '給油記録');
    if (isMaintWork(draft.workName, draft.category)) html += extraBtn('maintenance', '整備・修理詳細');
    if (isWaterValve(draft.workName)) html += extraBtn('irrigation', '水弁・ポンプ記録');
    if (f.showFieldMaintenance) html += extraBtn('fieldMaint', '圃場整備');
    html += '</div>';

    if (draft.extraOpen.sowing) {
      var s = draft.sowing || {};
      html += '<div class="wl-panel"><b>播種・育苗記録</b>';
      html += '<label class="pg-label">TAG</label><input class="pg-input" id="wlSowTag" value="' + esc(s.tag || '') + '">';
      html += '<label class="pg-label">品種</label><input class="pg-input" id="wlSowVar" value="' + esc(s.variety || '') + '">';
      html += '<label class="pg-label">育苗場所</label><select class="pg-select" id="wlSowNur"><option value="">選択</option>';
      (pdl().nurseryLocations || []).forEach(function (n) {
        var label = n.name || n.id;
        html += '<option value="' + esc(label) + '"' + (s.nurseryName === label ? ' selected' : '') + '>' + esc(label) + '</option>';
      });
      html += '</select>';
      html += '<label class="pg-label">方向</label><input class="pg-input" id="wlSowDir" value="' + esc(s.direction || '') + '">';
      html += '<label class="pg-label">播種日</label><input class="pg-input" id="wlSowDate" type="date" value="' + esc(s.sowingDate || draft.workDate) + '">';
      html += '<div class="pg-grid-2"><div><label class="pg-label">枚数</label><input class="pg-input" id="wlSowTrays" type="number" value="' + esc(s.trays || '') + '"></div>';
      html += '<div><label class="pg-label">穴数</label><input class="pg-input" id="wlSowHoles" type="number" value="' + esc(s.holes || '') + '"></div></div></div>';
    }
    if (draft.extraOpen.planting) {
      var p = draft.planting || {};
      html += '<div class="wl-panel"><b>定植記録</b>';
      html += '<label class="pg-label">TAG</label><input class="pg-input" id="wlPlantTag" value="' + esc(p.tag || '') + '">';
      html += '<label class="pg-label">品種</label><input class="pg-input" id="wlPlantVar" value="' + esc(p.variety || '') + '">';
      html += '<label class="pg-label">定植日</label><input class="pg-input" id="wlPlantDate" type="date" value="' + esc(p.plantingDate || draft.workDate) + '">';
      html += '<div class="pg-grid-2"><div><label class="pg-label">株数</label><input class="pg-input" id="wlPlantCount" type="number" value="' + esc(p.plantCount || '') + '"></div>';
      html += '<div><label class="pg-label">トレイ枚数</label><input class="pg-input" id="wlPlantTrays" type="number" value="' + esc(p.trays || '') + '"></div></div>';
      html += '<label class="pg-label">メモ</label><textarea class="pg-textarea" id="wlPlantNote">' + esc(p.note || '') + '</textarea></div>';
    }
    if (draft.extraOpen.ridge) {
      html += '<div class="wl-panel"><b>畝進捗</b>';
      draft.fieldIds.forEach(function (pid) {
        var poly = polyById(pid);
        if (!poly || poly.signFunction) return;
        var r = draft.ridge[pid] || {};
        var uneN = cadUneCount(poly);
        html += '<div class="wl-ridge" data-ridge-field="' + esc(pid) + '"><b>' + esc(poly.name) + '</b>';
        if (uneN) {
          html += '<p class="pg-muted">登録畝 ' + uneN + '本。作業した畝番号を選べます。</p><div class="pg-chiprow is-wrap">';
          for (var i = 1; i <= uneN; i++) {
            var token = String(i);
            var on = String(r.workedRidges || '').split(/[,、\s]+/).indexOf(token) >= 0;
            html += chip(token, on, 'data-wl-ridgepick="' + esc(pid) + '" data-n="' + i + '"');
          }
          html += '</div>';
        }
        html += '<label class="pg-label">作業畝</label><input class="pg-input wl-ridge-worked" value="' + esc(r.workedRidges || '') + '">';
        html += '<label class="pg-label">次回畝</label><input class="pg-input wl-ridge-next" value="' + esc(r.nextRidge || '') + '">';
        html += '<label class="pg-label">本数</label><input class="pg-input wl-ridge-count" type="number" value="' + esc(r.ridgeCount || '') + '">';
        html += '<label class="wl-check"><input type="checkbox" class="wl-ridge-done"' + (r.completed ? ' checked' : '') + '> 完了</label></div>';
      });
      html += '</div>';
    }
    if (draft.extraOpen.harvest) {
      var crop = draft.crops[0] || '';
      var conts = (pdl().containers || []).filter(function (c) { return !crop || c.crop === crop || c.cropName === crop; });
      html += '<div class="wl-panel"><b>収穫量</b>';
      html += '<div class="pg-chiprow"><label class="wl-check"><input type="radio" name="wlHarvScope" value="group"' + (draft.harvest.scope !== 'personal' ? ' checked' : '') + '> 全体</label>';
      html += '<label class="wl-check"><input type="radio" name="wlHarvScope" value="personal"' + (draft.harvest.scope === 'personal' ? ' checked' : '') + '> 個人</label></div>';
      html += '<label class="pg-label">コンテナ種類</label><select class="pg-select" id="wlHarvCont"><option value="">選択</option>';
      conts.forEach(function (c) {
        html += '<option value="' + esc(c.name) + '"' + (draft.harvest.containerType === c.name ? ' selected' : '') + '>' + esc(c.name) + '</option>';
      });
      html += '</select>';
      html += '<div class="pg-grid-2"><div><label class="pg-label">内容単位</label><input class="pg-input" id="wlHarvUnit" value="' + esc(draft.harvest.contentUnit || '') + '"></div>';
      html += '<div><label class="pg-label">1箱の量</label><input class="pg-input" id="wlHarvQty" type="number" step="any" value="' + esc(draft.harvest.contentQty || '') + '"></div></div>';
      html += '<label class="pg-label">コンテナ個数</label><input class="pg-input" id="wlHarvCount" type="number" value="' + esc(draft.harvest.containerCount || '') + '">';
      html += '<label class="wl-check"><input type="checkbox" id="wlHarvLot"' + (draft.harvest.autoCreateLot !== false ? ' checked' : '') + '> 保存と同時に収穫ロットを自動生成する</label></div>';
    }
    if (draft.extraOpen.lotUse) {
      html += '<div class="wl-panel"><b>ロット使用</b><div class="pg-chiprow is-wrap">';
      ((st().init && st().init.activeLots) || []).forEach(function (l) {
        html += chip(l.lotId, draft.lotUse.ids.indexOf(l.lotId) >= 0, 'data-wl-lot="' + esc(l.lotId) + '"');
      });
      html += '</div><label class="pg-label">残コンテナ数</label><input class="pg-input" id="wlLotRemain" type="number" value="' + esc(draft.lotUse.remain || '') + '">';
      html += '<label class="pg-label">状態</label><select class="pg-select" id="wlLotStatus"><option' + (draft.lotUse.status !== '完了' ? ' selected' : '') + '>使用中</option><option' + (draft.lotUse.status === '完了' ? ' selected' : '') + '>完了</option></select></div>';
    }
    if (draft.extraOpen.fuel) {
      html += '<div class="wl-panel"><b>給油記録</b>';
      html += '<label class="pg-label">対象</label><select class="pg-select" id="wlFuelTarget"><option value="">選択</option>';
      machines().forEach(function (m) {
        html += '<option value="' + esc(m.id) + '"' + (String(draft.fuel.targetId) === String(m.id) ? ' selected' : '') + '>' + esc(machineName(m)) + '</option>';
      });
      vehicles().forEach(function (v) {
        html += '<option value="veh:' + esc(v.id) + '"' + (String(draft.fuel.targetId) === ('veh:' + v.id) ? ' selected' : '') + '>' + esc(vehicleName(v)) + '</option>';
      });
      html += '</select>';
      html += '<label class="pg-label">日付</label><input class="pg-input" id="wlFuelDate" type="date" value="' + esc(draft.fuel.date || draft.workDate) + '">';
      html += '<div class="pg-grid-2"><div><label class="pg-label">量</label><input class="pg-input" id="wlFuelAmt" type="number" step="0.01" value="' + esc(draft.fuel.amount || '') + '"></div>';
      html += '<div><label class="pg-label">アワーメーター</label><input class="pg-input" id="wlFuelMeter" value="' + esc(draft.fuel.hourMeter || '') + '"></div></div></div>';
    }
    if (draft.extraOpen.maintenance) {
      html += '<div class="wl-panel"><b>整備・修理</b>';
      html += '<label class="pg-label">対象</label><select class="pg-select" id="wlMaintTarget"><option value="">選択</option>';
      machines().forEach(function (m) {
        html += '<option value="' + esc(m.id) + '"' + (String(draft.maintenance.targetId) === String(m.id) ? ' selected' : '') + '>' + esc(machineName(m)) + '</option>';
      });
      vehicles().forEach(function (v) {
        html += '<option value="veh:' + esc(v.id) + '"' + (String(draft.maintenance.targetId) === ('veh:' + v.id) ? ' selected' : '') + '>' + esc(vehicleName(v)) + '</option>';
      });
      html += '</select>';
      html += '<label class="pg-label">症状</label><input class="pg-input" id="wlMaintSym" value="' + esc(draft.maintenance.symptom || '') + '">';
      html += '<label class="pg-label">整備内容</label><input class="pg-input" id="wlMaintContent" value="' + esc(draft.maintenance.content || '') + '">';
      html += '<label class="pg-label">交換部品</label><input class="pg-input" id="wlMaintParts" value="' + esc(draft.maintenance.parts || '') + '"></div>';
    }
    if (draft.extraOpen.irrigation) {
      html += '<div class="wl-panel"><b>水弁・ポンプ</b>';
      draft.fieldIds.forEach(function (pid) {
        var poly = polyById(pid);
        if (!poly || poly.signFunction) return;
        var pins = cadPins(poly, 'water_in');
        var outs = cadPins(poly, 'water_out');
        html += '<b>' + esc(poly.name) + '</b>';
        if (!pins.length && !outs.length) html += '<p class="pg-muted">CADの吸水・排水ピンがありません</p>';
        pins.forEach(function (_pin, i) {
          var n = i + 1;
          var key = pid + '_' + n;
          var cur = draft.valves[key] || 'stopped';
          html += '<label class="pg-label">吸水栓 ' + n + '</label><select class="pg-select wl-valve" data-poly="' + esc(pid) + '" data-valve="' + n + '"><option value="supplying"' + (cur === 'supplying' ? ' selected' : '') + '>開</option><option value="stopped"' + (cur !== 'supplying' ? ' selected' : '') + '>閉</option></select>';
        });
        outs.forEach(function (_pin, i) {
          var n = i + 1;
          var key = pid + '_' + n;
          var cur = draft.drains[key] || 'closed';
          html += '<label class="pg-label">排水 ' + n + '</label><select class="pg-select wl-drain" data-poly="' + esc(pid) + '" data-valve="' + n + '"><option value="open"' + (cur === 'open' ? ' selected' : '') + '>開</option><option value="closed"' + (cur !== 'open' ? ' selected' : '') + '>閉</option></select>';
        });
      });
      html += '<label class="pg-label">設置ポンプ</label><div class="pg-chiprow is-wrap">';
      machines().filter(function (m) { return /ポンプ/.test(machineName(m) + (m.workCategory || '') + (m.type || '')); }).forEach(function (m) {
        var on = draft.pumps.some(function (p) { return String(p.id) === String(m.id); });
        html += chip(machineName(m), on, 'data-wl-pump="' + esc(m.id) + '"');
      });
      html += '</div></div>';
    }
    if (draft.extraOpen.fieldMaint) {
      var master = pdl().fieldMaintenanceMaster || { '露地': [], 'ハウス': [] };
      html += '<div class="wl-panel"><b>圃場整備</b><div class="pg-chiprow">';
      html += '<label class="wl-check"><input type="radio" name="wlFmCat" value="露地"' + (draft.fieldMaint.category !== 'ハウス' ? ' checked' : '') + '> 露地</label>';
      html += '<label class="wl-check"><input type="radio" name="wlFmCat" value="ハウス"' + (draft.fieldMaint.category === 'ハウス' ? ' checked' : '') + '> ハウス</label></div>';
      html += '<div class="pg-chiprow is-wrap">';
      (master[draft.fieldMaint.category] || []).forEach(function (item) {
        html += chip(item, draft.fieldMaint.items.indexOf(item) >= 0, 'data-wl-fm="' + esc(item) + '"');
      });
      html += '</div></div>';
    }

    var cost = costHintHtml();
    if (cost) html += cost;
    return html;
  }

  function costHintHtml() {
    var plans = pdl().cropCostPlans || [];
    if (!plans.length || !draft.crops.length) return '';
    var hours = 0;
    var tot = calcTotal(draft.startTime, draft.endTime);
    if (tot) {
      var m = tot.match(/(\d+)時間(\d+)分/);
      if (m) hours = Number(m[1]) + Number(m[2]) / 60;
    }
    var bits = [];
    draft.crops.forEach(function (crop) {
      var plan = plans.find(function (p) { return String(p.crop || p.cropName || '') === crop; });
      if (!plan) return;
      bits.push(crop + (hours ? (' ／ 作業 ' + hours.toFixed(1) + '時間') : ''));
    });
    if (!bits.length) return '';
    return '<div class="wl-panel"><b>原価の目安</b><p class="pg-muted">' + esc(bits.join('、')) + '</p></div>';
  }

  function renderComment() {
    var html = '<label class="pg-label">コメント</label><textarea class="pg-textarea" id="wlComment" placeholder="伝達事項・メモなど">' + esc(draft.comment) + '</textarea>';
    if (draft.keptUrls.length) {
      html += '<label class="pg-label">登録済みの写真</label><div class="wl-photos">';
      draft.keptUrls.forEach(function (u, i) {
        html += '<div class="wl-photo"><img src="' + esc(u) + '" alt=""><button type="button" data-wl-keepdel="' + i + '">×</button></div>';
      });
      html += '</div>';
    }
    html += '<label class="pg-label">写真を追加</label><div class="pg-grid-2">';
    html += '<label class="pg-btn">カメラ<input id="wlCam" type="file" accept="image/*" capture="environment" hidden></label>';
    html += '<label class="pg-btn secondary">フォルダ<input id="wlFiles" type="file" accept="image/*" multiple hidden></label>';
    html += '</div><div class="wl-photos">';
    draft.photos.forEach(function (p, i) {
      html += '<div class="wl-photo"><img src="' + esc(p.preview || '') + '" alt=""><button type="button" data-wl-photodel="' + i + '">×</button></div>';
    });
    html += '</div>';
    return html;
  }

  function refreshTimeStep() {
    if (!draft || draft.step !== 'time') return;
    var active = document.activeElement;
    var editing = active && (active.id === 'wlDate' || active.id === 'wlStart' || active.id === 'wlEnd');
    if (!editing || !h().isSheetOpen || !h().isSheetOpen()) {
      renderForm();
      return;
    }
    if ($('wlDate') && draft.workDate) $('wlDate').value = draft.workDate;
    if ($('wlStart') && draft.startTime) $('wlStart').value = draft.startTime;
    if ($('wlEnd') && draft.endTime) $('wlEnd').value = draft.endTime;
    var tot = document.querySelector('.wl-total');
    if (tot) tot.textContent = '実作業時間 ' + (calcTotal(draft.startTime, draft.endTime) || '--');
  }

  function renderForm() {
    if (!draft) return;
    var html = stepHeader();
    if (draft.editId) {
      html += renderTime() + renderWork() + (needsPlaceStep() ? renderPlace() : '') + renderDetails() + renderComment();
    } else if (draft.timeMode !== 'work') {
      html += renderTime();
    } else if (draft.step === 'time') html += renderTime();
    else if (draft.step === 'work') html += renderWork();
    else if (draft.step === 'place') html += renderPlace();
    else if (draft.step === 'details') html += renderDetails();
    else html += renderComment();
    var title = draft.editId ? '作業記録を編集' : '作業記録';
    h().openSheet(title, html, 'work-log');
    renderFoot();
  }

  function validateStep(step) {
    syncDraftFromDom();
    if (step === 'time') {
      if (!draft.startTime || !draft.endTime) { toast('開始時間と終了時間を入力してください', true); return false; }
      return true;
    }
    if (step === 'work') {
      if (!draft.crops.length) { toast('作物を1つ以上選んでください', true); return false; }
      if (!draft.category) { toast('カテゴリを選んでください', true); return false; }
      if (!draft.workName) { toast('作業名を選んでください', true); return false; }
      return true;
    }
    if (step === 'place') {
      if (!needsPlaceStep()) return true;
      if (isDelivery(draft.workName, draft.category)) return true;
      if (!requiresField(draft.workName, draft.category)) return true;
      var hasField = draft.fieldIds.some(function (id) {
        var p = polyById(id);
        return p && !p.signFunction;
      });
      if (!hasField) { toast('圃場を1つ以上選んでください', true); return false; }
      return true;
    }
    return true;
  }

  function nextStep() {
    if (!validateStep(draft.step)) return;
    var idx = STEPS.indexOf(draft.step);
    for (var i = idx + 1; i < STEPS.length; i++) {
      if (STEPS[i] === 'place' && !needsPlaceStep()) continue;
      draft.step = STEPS[i];
      renderForm();
      return;
    }
  }
  function prevStep() {
    syncDraftFromDom();
    var idx = STEPS.indexOf(draft.step);
    for (var i = idx - 1; i >= 0; i--) {
      if (STEPS[i] === 'place' && !needsPlaceStep()) continue;
      draft.step = STEPS[i];
      renderForm();
      return true;
    }
    return false;
  }

  function applyHints(hints) {
    if (!draft || draft.editId || !hints) return;
    if (!draft.startTime) {
      if (hints.latestEndTime) draft.startTime = hints.latestEndTime;
      else if (hints.clockInTime) draft.startTime = hints.clockInTime;
      else draft.startTime = '08:00';
    }
    if (!draft.endTime) draft.endTime = nowHm();
    if (hints.lunchStart) draft.lunchStart = hints.lunchStart;
    if (hints.lunchEnd) draft.lunchEnd = hints.lunchEnd;
  }

  async function openForm(prefill) {
    draft = emptyDraft(prefill);
    if (prefill && prefill.editRec) fillFromRecord(prefill.editRec);
    else if (prefill && prefill.dupRec) {
      fillFromRecord(prefill.dupRec);
      draft.editId = '';
      draft.workDate = todayYmd();
      draft.keptUrls = [];
      draft.photos = [];
      draft.step = 'time';
    }
    renderForm();
    try {
      var hints = await call('getWorkRecordTimeHints', { userName: st().userName, dateYmd: draft.workDate });
      applyHints(hints);
      if (draft && draft.step === 'time') refreshTimeStep();
    } catch (e) {
      if (draft && !draft.startTime) draft.startTime = '08:00';
      if (draft && !draft.endTime) draft.endTime = nowHm();
      if (draft && draft.step === 'time') refreshTimeStep();
    }
  }

  function fillFromRecord(rec) {
    var d = (rec.raw && rec.raw.data) || rec.data || {};
    draft.editId = rec.id;
    draft.workDate = normalizeYmd(d.workDate || rec.ymd || rec.date) || todayYmd();
    draft.startTime = d.startTime || '';
    draft.endTime = d.endTime || '';
    draft.crops = String(d.crop || rec.crop || '').split(/[,、]/).map(function (s) { return s.trim(); }).filter(Boolean);
    draft.category = d.category || '';
    draft.workName = d.workName || rec.workName || '';
    draft.fieldIds = (rec.fieldIds && rec.fieldIds.length) ? rec.fieldIds.slice() : (rec.fieldId ? [String(rec.fieldId)] : []);
    draft.machines = Array.isArray(d.usedMachines) ? d.usedMachines.map(function (m) { return { id: m.id, name: m.name }; }) : [];
    draft.vehicles = Array.isArray(d.usedVehicles) ? d.usedVehicles.slice() : [];
    if ((!draft.machines.length) && d.usedMaterials) {
      var macBlock = String(d.usedMaterials).split('【使用農機】')[1] || '';
      macBlock = macBlock.split(/\n【/)[0];
      macBlock.split(/\n/).forEach(function (line) {
        var name = String(line || '').replace(/^[・\-\s]+/, '').trim();
        if (!name) return;
        var hit = machines().find(function (m) { return machineName(m) === name; });
        draft.machines.push({ id: hit ? hit.id : name, name: name });
      });
    }
    draft.members = Array.isArray(d.workMembers) ? d.workMembers.slice() : [];
    draft.detailedWorks = String(d.detailedWorks || '').split(/[,、]/).map(function (s) { return s.trim(); }).filter(Boolean);
    draft.concurrentWorks = Array.isArray(d.concurrentWorks) ? d.concurrentWorks.slice() : [];
    draft.mapPins = Array.isArray(d.mapPins) ? d.mapPins.slice() : [];
    draft.comment = d.comment || rec.comment || '';
    draft.keptUrls = ((rec.raw && rec.raw.urls) || rec.urls || []).slice();
    draft.sowing = d.sowingRecord || {};
    draft.planting = d.plantingRecord || {};
    draft.harvest = d.harvestQty || draft.harvest;
    draft.deliveryOrigin = d.deliveryOrigin || { name: '' };
    draft.deliveryDestination = d.deliveryDestination || { name: '' };
    if (d.sowingRecord) draft.extraOpen.sowing = true;
    if (d.plantingRecord) draft.extraOpen.planting = true;
    if (d.harvestQty) draft.extraOpen.harvest = true;
    if (d.maintenanceTool) {
      draft.extraOpen.maintenance = true;
      draft.maintenance = { targetId: d.maintenanceToolId || '', symptom: d.maintenanceSymptom || '', content: d.maintenanceContent || '', parts: d.maintenanceParts || '' };
    }
    if (Array.isArray(d.ridgeProgress) && d.ridgeProgress.length) {
      draft.extraOpen.ridge = true;
      d.ridgeProgress.forEach(function (r) {
        if (!r || !r.polyId) return;
        draft.ridge[r.polyId] = {
          workedRidges: r.workedRidges || '',
          nextRidge: r.nextRidge || '',
          ridgeCount: r.ridgeCount || '',
          completed: !!r.completed
        };
      });
    }
    if (d.refuelRecord) {
      draft.extraOpen.fuel = true;
      var fuel = Array.isArray(d.refuelRecord) ? d.refuelRecord[0] : d.refuelRecord;
      draft.fuel = {
        date: (fuel && fuel.date) || draft.workDate,
        targetId: (fuel && (fuel.targetId || fuel.machineId)) || '',
        amount: (fuel && fuel.amount) || '',
        hourMeter: (fuel && fuel.hourMeter) || ''
      };
    }
    if (d.fieldMaintenance && Array.isArray(d.fieldMaintenance.items)) {
      draft.extraOpen.fieldMaint = true;
      draft.fieldMaint = { category: d.fieldMaintenance.category || '露地', items: d.fieldMaintenance.items.slice() };
    }
    if (d.lotAction === 'use') {
      draft.extraOpen.lotUse = true;
      draft.lotUse = {
        ids: String(d.selectedLots || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean),
        remain: d.lotRemain || '',
        status: d.lotStatus || '使用中'
      };
    }
    draft.step = 'details';
  }

  function ridgeProgress() {
    var rows = [];
    Object.keys(draft.ridge || {}).forEach(function (pid) {
      var r = draft.ridge[pid] || {};
      var poly = polyById(pid);
      var count = parseInt(r.ridgeCount, 10) || 0;
      var worked = String(r.workedRidges || '').trim();
      if (!worked && count > 0) worked = count + '本';
      if (!worked && !r.nextRidge && !count && !r.completed) return;
      rows.push({
        polyId: pid,
        name: poly ? poly.name : pid,
        uneCount: cadUneCount(poly),
        ridgeCount: count,
        ridgeCountDone: count,
        workedRidges: worked,
        nextRidge: String(r.nextRidge || '').trim(),
        completed: !!r.completed
      });
    });
    return rows;
  }

  function collectHarvest() {
    if (!draft.extraOpen.harvest) return null;
    var count = parseFloat(draft.harvest.containerCount || '0') || 0;
    if (!draft.harvest.containerType || !(count > 0)) return null;
    var qty = draft.harvest.contentQty !== '' && draft.harvest.contentQty != null ? Number(draft.harvest.contentQty) : '';
    var qtyNum = (qty !== '' && isFinite(qty)) ? qty : 0;
    return {
      pendingLot: true,
      autoCreateLot: !!draft.harvest.autoCreateLot,
      scope: draft.harvest.scope === 'personal' ? 'personal' : 'group',
      crop: draft.crops[0] || '',
      containerType: draft.harvest.containerType,
      containerCount: count,
      contentUnit: draft.harvest.contentUnit || '',
      contentQty: qty === '' ? '' : qty,
      contentTotal: count * qtyNum,
      contentMode: 'uniform',
      uniformQty: qty === '' ? '' : qty
    };
  }

  function collectValves(kind) {
    var src = kind === 'drain' ? draft.drains : draft.valves;
    var byPoly = {};
    Object.keys(src || {}).forEach(function (key) {
      var parts = key.split('_');
      var pid = parts[0];
      if (!byPoly[pid]) byPoly[pid] = {};
      byPoly[pid][parts[1]] = src[key];
    });
    return Object.keys(byPoly).map(function (pid) {
      var poly = polyById(pid);
      var status = byPoly[pid];
      var summary = Object.keys(status).map(function (n) { return n + ':' + status[n]; });
      return { polyId: pid, name: poly ? poly.name : pid, status: status, summary: summary.join(' / ') };
    });
  }

  function buildData() {
    var ridge = ridgeProgress();
    var first = ridge[0] || {};
    var fieldNames = draft.fieldIds.map(function (id) {
      var p = polyById(id);
      return (p && !p.signFunction) ? p.name : '';
    }).filter(Boolean);
    var progress = '';
    if (ridge.some(function (r) { return r.completed; })) progress = '完了';
    else if (ridge.some(function (r) { return r.workedRidges && r.nextRidge && !r.completed; })) progress = '途中';
    else if (ridge.some(function (r) { return r.workedRidges; })) progress = '完了';
    var data = {
      workDate: draft.workDate,
      workName: draft.workName,
      category: draft.category,
      crop: draft.crops.map(cropLabel).join(','),
      startTime: draft.startTime,
      endTime: draft.endTime,
      totalTime: calcTotal(draft.startTime, draft.endTime),
      breakMins: 0,
      progressStatus: progress,
      usedTools: '',
      usedMachines: draft.machines.map(function (m) { return { id: m.id, name: m.name }; }),
      usedVehicles: draft.vehicles.map(function (v) {
        return {
          id: v.id,
          name: v.name,
          plateNumber: v.plateNumber || '',
          vehicleType: v.vehicleType || ''
        };
      }),
      workMembers: draft.members,
      mapPins: draft.mapPins.map(function (p, i) {
        return {
          id: p.id || ('pin_' + (i + 1)),
          lat: p.lat,
          lng: p.lng,
          label: p.label || '',
          memo: p.memo || ''
        };
      }),
      alsoSaveForMembers: !!(draft.alsoSaveForMembers && draft.members.length && !draft.editId),
      workerCount: Math.max(1, 1 + draft.members.length),
      usedMaterials: draft.machines.length
        ? ('\n\n【使用農機】\n・' + draft.machines.map(function (m) { return m.name || m.id; }).join('\n・'))
        : '',
      usedPesticides: [],
      detailedWorks: draft.detailedWorks.join(', '),
      concurrentWorks: draft.concurrentWorks,
      comment: draft.comment,
      workedRidges: first.workedRidges || '',
      nextRidge: first.nextRidge || '',
      ridgeCount: first.ridgeCount || 0,
      ridgeProgress: ridge,
      multiFieldNames: fieldNames.join(', '),
      placeLabel: fieldNames.join(', ') || '未選択'
    };
    if (draft.extraOpen.sowing && (draft.sowing.tag || draft.sowing.trays)) data.sowingRecord = draft.sowing;
    if (draft.extraOpen.planting && (draft.planting.tag || draft.planting.plantCount)) data.plantingRecord = draft.planting;
    var harvest = collectHarvest();
    if (harvest) data.harvestQty = harvest;
    if (draft.extraOpen.irrigation) {
      data.irrigationValves = collectValves('valve');
      data.drainageValves = collectValves('drain');
      data.installedPumps = draft.pumps;
    }
    if (draft.extraOpen.maintenance && draft.maintenance.targetId) {
      var tid = draft.maintenance.targetId;
      var target = machines().concat(vehicles()).find(function (m) { return String(m.id) === String(tid).replace(/^veh:/, ''); });
      data.maintenanceToolId = String(tid).replace(/^veh:/, '');
      data.maintenanceTool = target ? (machineName(target) || vehicleName(target)) : tid;
      data.maintenanceTargetKind = String(tid).indexOf('veh:') === 0 ? 'vehicle' : 'machine';
      data.maintenanceSymptom = draft.maintenance.symptom;
      data.maintenanceContent = draft.maintenance.content;
      data.maintenanceParts = draft.maintenance.parts;
    }
    if (draft.extraOpen.fieldMaint && draft.fieldMaint.items.length) {
      data.fieldMaintenance = { category: draft.fieldMaint.category, items: draft.fieldMaint.items.slice() };
    }
    if (draft.extraOpen.fuel && draft.fuel.targetId) {
      data.refuelRecord = {
        targetId: draft.fuel.targetId,
        machineId: String(draft.fuel.targetId).replace(/^veh:/, ''),
        date: draft.fuel.date,
        amount: draft.fuel.amount,
        hourMeter: draft.fuel.hourMeter
      };
    }
    if (draft.extraOpen.lotUse && draft.lotUse.ids.length) {
      data.lotAction = 'use';
      data.selectedLots = draft.lotUse.ids.join(',');
      data.lotRemain = draft.lotUse.remain;
      data.lotStatus = draft.lotUse.status;
    }
    if (isDelivery(draft.workName, draft.category)) {
      if (draft.deliveryOrigin && draft.deliveryOrigin.name) data.deliveryOrigin = draft.deliveryOrigin;
      if (draft.deliveryDestination && draft.deliveryDestination.name) data.deliveryDestination = draft.deliveryDestination;
    }
    return data;
  }

  async function runSideEffects(data) {
    var jobs = [];
    if (data.harvestQty && data.harvestQty.autoCreateLot && draft.fieldIds.length === 1 && Number(data.harvestQty.containerCount || 0) > 0) {
      var poly = polyById(draft.fieldIds[0]);
      var ymd = String(data.workDate || todayYmd()).replace(/-/g, '');
      var lotId = 'LOT-' + ymd.slice(2) + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
      data.harvestQty.pendingLot = false;
      data.harvestQty.lotId = lotId;
      jobs.push(call('saveGlobalHarvest', {
        lotId: lotId,
        location: (poly && poly.location) || '',
        crop: data.harvestQty.crop,
        containerType: data.harvestQty.containerType,
        count: Number(data.harvestQty.containerCount || 0),
        date: data.workDate,
        author: st().userName,
        fieldName: poly ? poly.name : '',
        polyId: draft.fieldIds[0],
        contentUnit: data.harvestQty.contentUnit,
        contentQty: data.harvestQty.contentQty
      }));
    }
    (data.irrigationValves || []).forEach(function (row) {
      jobs.push(call('updatePolygon', { id: row.polyId, water_status: JSON.stringify(row.status) }));
    });
    (data.drainageValves || []).forEach(function (row) {
      jobs.push(call('updatePolygon', { id: row.polyId, drainage_status: JSON.stringify(row.status) }));
    });
    if (data.refuelRecord && data.refuelRecord.targetId) {
      var fuelTarget = machines().concat(vehicles()).find(function (m) {
        return String(m.id) === String(data.refuelRecord.machineId);
      });
      jobs.push(call('saveRefuelRecord', {
        machineId: data.refuelRecord.machineId,
        machineName: fuelTarget ? (machineName(fuelTarget) || vehicleName(fuelTarget)) : '',
        date: data.refuelRecord.date,
        amount: data.refuelRecord.amount,
        hourMeter: data.refuelRecord.hourMeter,
        userName: st().userName
      }));
    }
    var locUpdates = draft.machines.filter(function (m) { return m.locSignId; }).map(function (m) {
      var sign = polyById(m.locSignId);
      return { id: m.id, signId: m.locSignId, signName: sign ? sign.name : '' };
    });
    if (locUpdates.length) jobs.push(call('updateMachineLocations', { updates: locUpdates }));
    if (!draft.editId && data.maintenanceToolId) {
      var maintMaterial = data.maintenanceContent || data.workName || '整備';
      var maintComment = [];
      if (data.maintenanceSymptom) maintComment.push('症状: ' + data.maintenanceSymptom);
      if (data.workName && data.workName !== maintMaterial) maintComment.push('作業: ' + data.workName);
      if (data.maintenanceTool) maintComment.push('対象: ' + data.maintenanceTool);
      jobs.push(call('machine_saveMaintenance', {
        id: 'mr_work_' + String(data.maintenanceToolId) + '_' + String(data.workDate || ''),
        machineId: data.maintenanceToolId,
        date: data.workDate,
        material: maintMaterial,
        replaceParts: data.maintenanceParts || '',
        comment: maintComment.join(' / ') || '作業記録から登録',
        source: 'work'
      }));
    }
    if (data.endTime) {
      jobs.push(call('saveWorkRecordTimeHint', { userName: st().userName, dateYmd: data.workDate, endTime: data.endTime }));
    }
    await Promise.all(jobs.map(function (p) { return Promise.resolve(p).catch(function () { return null; }); }));
  }

  async function saveWork() {
    syncDraftFromDom();
    if (draft.timeMode === 'work') {
      if (!validateStep('time') || !validateStep('work')) return;
      if (needsPlaceStep() && !validateStep('place')) return;
      if (isMaintWork(draft.workName, draft.category)) {
        var hasField = draft.fieldIds.some(function (id) { var p = polyById(id); return p && !p.signFunction; });
        var hasMac = !!(draft.maintenance.targetId || draft.machines.length);
        if (!hasField && !hasMac) { toast('整備・修理の記録では、圃場または機械のどちらか一方を選んでください', true); return; }
      }
    }
    var btn = $('wlSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
    try {
      var data = buildData();
      await runSideEffects(data);
      var photos = draft.photos.map(function (p) { return { filename: p.filename, base64: p.base64 }; });
      var ids = draft.fieldIds.join(',');
      var names = draft.fieldIds.map(function (id) { var p = polyById(id); return p ? p.name : ''; }).filter(Boolean).join(', ');
      if (draft.editId) {
        await call('updateWorkRecordById', {
          recordId: draft.editId,
          data: data,
          photos: photos,
          keptUrls: draft.keptUrls,
          userName: st().userName
        });
      } else {
        await call('saveRecord', {
          id: ids,
          name: names,
          recordType: 'work',
          author: st().userName,
          data: data,
          photos: photos
        });
      }
      var wasEdit = !!draft.editId;
      h().closeSheet();
      draft = null;
      setFoot('');
      await loadRecords(true);
      if (h().afterSave) await h().afterSave();
      toast(wasEdit ? '記録を更新しました' : '作業記録を保存しました');
    } catch (e) {
      toast((e && e.message) || '保存に失敗しました', true);
      if (btn) { btn.disabled = false; btn.textContent = draft.editId ? '更新する' : '保存する'; }
    }
  }

  async function saveRest() {
    syncDraftFromDom();
    if (!draft.startTime || !draft.endTime || draft.startTime === draft.endTime) {
      toast('休憩の開始・終了時刻を入力してください', true);
      return;
    }
    try {
      await call('saveRecord', {
        id: '',
        name: '',
        recordType: 'work',
        author: st().userName,
        data: {
          workDate: draft.workDate,
          workName: '休憩',
          startTime: draft.startTime,
          endTime: draft.endTime,
          totalTime: calcTotal(draft.startTime, draft.endTime),
          crop: '',
          comment: ''
        }
      });
      h().closeSheet();
      draft = null;
      setFoot('');
      await loadRecords(true);
      if (h().afterSave) await h().afterSave();
      toast('休憩を登録しました');
    } catch (e) {
      toast((e && e.message) || '休憩を登録できませんでした', true);
    }
  }

  async function saveLunch() {
    syncDraftFromDom();
    if (!draft.startTime || !draft.endTime || draft.startTime === draft.endTime) {
      toast('昼休憩の開始・終了時刻を入力してください', true);
      return;
    }
    try {
      await call('saveLunchBreakRecord', {
        userName: st().userName,
        dateYmd: draft.workDate,
        start: draft.startTime,
        end: draft.endTime
      });
      h().closeSheet();
      draft = null;
      setFoot('');
      toast('昼休憩を登録しました');
    } catch (e) {
      toast((e && e.message) || '昼休憩を登録できませんでした', true);
    }
  }

  function resizeFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var max = 1600;
          var w = img.width;
          var hgt = img.height;
          if (w > max || hgt > max) {
            var r = Math.min(max / w, max / hgt);
            w = Math.round(w * r);
            hgt = Math.round(hgt * r);
          }
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = hgt;
          canvas.getContext('2d').drawImage(img, 0, 0, w, hgt);
          var base64 = canvas.toDataURL('image/jpeg', 0.82);
          resolve({ filename: (file.name || 'photo.jpg').replace(/\.\w+$/, '.jpg'), base64: base64, preview: base64 });
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    for (var i = 0; i < files.length; i++) {
      try { draft.photos.push(await resizeFile(files[i])); } catch (e) {}
    }
    renderForm();
  }

  function mapItem(ph) {
    var d = ph.data || {};
    return {
      id: ph.id,
      fieldId: ph.fieldId || '',
      fieldIds: ph.fieldId ? [String(ph.fieldId)] : [],
      fieldName: ph.fieldName || d.placeLabel || d.multiFieldNames || (ph.fieldId ? '' : '圃場なし'),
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
      fuelName: d.fuelName || '',
      comment: d.comment || d.notes || '',
      machines: d.usedMachines || [],
      vehicles: d.usedVehicles || [],
      members: d.workMembers || [],
      concurrentWorks: d.concurrentWorks || [],
      detailedWorks: d.detailedWorks || '',
      urls: ph.urls || [],
      planting: d.plantingRecord || null,
      sowing: d.sowingRecord || d.sowingLink || null,
      raw: ph,
      data: d
    };
  }

  function mergeRecords(items) {
    var byId = {};
    var order = [];
    (items || []).forEach(function (ph) {
      if (!ph) return;
      var d = ph.data || {};
      if (!(ph.type === 'work' || d.workName)) return;
      var id = String(ph.id || '');
      if (!id) return;
      if (!byId[id]) {
        byId[id] = mapItem(ph);
        order.push(id);
      } else if (ph.fieldId && byId[id].fieldIds.indexOf(String(ph.fieldId)) < 0) {
        byId[id].fieldIds.push(String(ph.fieldId));
        byId[id].fieldName = byId[id].fieldIds.map(function (fid) {
          var p = polyById(fid);
          return p ? p.name : '';
        }).filter(Boolean).join('、') || byId[id].fieldName;
      }
    });
    return order.map(function (id) { return byId[id]; }).sort(function (a, b) {
      return String(b.ymd || b.date).localeCompare(String(a.ymd || a.date));
    });
  }

  function fallbackFromInit() {
    var items = [];
    fields().concat(signs()).forEach(function (f) {
      (f.photos || []).forEach(function (ph) {
        items.push(Object.assign({}, ph, { fieldId: f.id, fieldName: f.name }));
      });
    });
    return mergeRecords(items);
  }

  async function loadRecords(force) {
    if (loading && !force) return loading;
    loading = (async function () {
      try {
        var rows = await call('getWorkLogRecords', {});
        cache = mergeRecords(Array.isArray(rows) ? rows : []);
        cacheReady = true;
      } catch (e) {
        try {
          var all = [];
          var polys = fields().concat(signs());
          for (var i = 0; i < polys.length; i += 6) {
            var chunk = polys.slice(i, i + 6);
            var got = await Promise.all(chunk.map(function (p) {
              return call('getPolygonPhotos', { id: p.id }).then(function (list) {
                return (list || []).map(function (ph) { return Object.assign({}, ph, { fieldId: p.id, fieldName: p.name }); });
              }).catch(function () { return []; });
            }));
            got.forEach(function (arr) { all = all.concat(arr); });
          }
          cache = mergeRecords(all);
          cacheReady = true;
        } catch (e2) {
          cache = fallbackFromInit();
        }
      }
      loading = null;
      return cache;
    })();
    return loading;
  }

  function records() {
    if (cacheReady) return cache.slice();
    return fallbackFromInit();
  }

  function searchHay(r) {
    var pest = (r.pesticides || []).map(function (p) { return p.name || ''; }).join(' ');
    var mac = (r.machines || []).map(function (m) { return m.name || m.id || ''; }).join(' ');
    var veh = (r.vehicles || []).map(function (v) { return v.name || v.id || ''; }).join(' ');
    return [r.workName, r.category, r.fieldName, r.crop, r.author, r.materials, r.comment, pest, mac, veh, r.startTime, r.endTime].join(' ').toLowerCase();
  }

  function renderListHtml(recs) {
    if (!recs.length) return '<div class="pg-empty">該当する記録はありません</div>';
    var html = '';
    var lastDate = '';
    recs.slice(0, 200).forEach(function (r) {
      var groupKey = r.ymd || String(r.date || '日付未設定').slice(0, 10);
      if (groupKey !== lastDate) {
        lastDate = groupKey;
        html += '<div class="pg-date-head">' + esc(groupKey) + '</div>';
      }
      var tags = [];
      if (r.crop) tags.push('<span class="pg-tag">🌱 ' + esc(r.crop) + '</span>');
      if (r.category) tags.push('<span class="pg-tag">' + esc(r.category) + '</span>');
      if (r.startTime) tags.push('<span class="pg-tag">' + esc(r.startTime) + '〜' + esc(r.endTime || '') + '</span>');
      (r.machines || []).slice(0, 2).forEach(function (m) { if (m && (m.name || m.id)) tags.push('<span class="pg-tag">' + esc(m.name || m.id) + '</span>'); });
      html += '<button type="button" class="pg-item" data-logid="' + esc(r.id) + '" data-field="' + esc(r.fieldId) + '">';
      html += '<div class="pg-grow"><div class="pg-item-title-row">';
      html += '<span class="pg-pill ' + (h().workPillClass ? h().workPillClass(r.workName) : '') + '">' + esc(r.workName || '作業') + '</span>';
      html += '<b>' + esc(r.fieldName || '圃場なし') + '</b></div>';
      html += '<small>' + esc(r.author || '記録者未設定') + (r.comment ? (' ／ ' + esc(String(r.comment).slice(0, 48))) : '') + '</small>';
      if (tags.length) html += '<div class="pg-tag-list">' + tags.join('') + '</div>';
      html += '</div><span class="pg-item-chev">›</span></button>';
    });
    return html;
  }

  function detailRow(label, val) {
    if (val == null || val === '' || (Array.isArray(val) && !val.length)) return '';
    return '<dt>' + esc(label) + '</dt><dd>' + val + '</dd>';
  }

  function openDetail(rec) {
    if (!rec) return;
    var d = rec.data || (rec.raw && rec.raw.data) || {};
    var html = '<dl class="pg-detail-grid">';
    html += detailRow('日付', esc(rec.ymd || rec.date || '-'));
    html += detailRow('時間', rec.startTime ? esc(rec.startTime + ' 〜 ' + (rec.endTime || '') + (rec.totalTime ? (' ／ ' + rec.totalTime) : '')) : '');
    html += detailRow('圃場', esc(rec.fieldName || '-'));
    html += detailRow('作業', '<span class="pg-pill ' + (h().workPillClass ? h().workPillClass(rec.workName) : '') + '">' + esc(rec.workName || '作業') + '</span>');
    html += detailRow('カテゴリ', esc(rec.category || d.category || ''));
    html += detailRow('作物', esc(rec.crop || '-'));
    html += detailRow('記録者', esc(rec.author || '-'));
    html += detailRow('詳細作業', esc(d.detailedWorks || rec.detailedWorks || ''));
    html += detailRow('農機', esc((rec.machines || []).map(function (m) { return m.name || m.id; }).filter(Boolean).join('、')));
    html += detailRow('車両', esc((rec.vehicles || []).map(function (v) { return v.name || v.id; }).filter(Boolean).join('、')));
    html += detailRow('メンバー', esc((rec.members || []).map(function (m) { return m.name || m.id; }).filter(Boolean).join('、')));
    if (Array.isArray(d.concurrentWorks) && d.concurrentWorks.length) {
      html += detailRow('同時作業', esc(d.concurrentWorks.map(function (cw) { return cw.workName || ''; }).filter(Boolean).join('、')));
    }
    if (d.workedRidges || d.ridgeCount) html += detailRow('畝', esc((d.ridgeCount ? d.ridgeCount + '本 ' : '') + (d.workedRidges || '') + (d.nextRidge ? (' ／ 次回 ' + d.nextRidge) : '')));
    if (d.harvestQty) html += detailRow('収穫', esc((d.harvestQty.containerType || '') + ' ' + (d.harvestQty.containerCount || '') + ' / ' + (d.harvestQty.contentTotal || '')));
    if (d.maintenanceTool) html += detailRow('整備', esc(d.maintenanceTool + ' ' + (d.maintenanceContent || '')));
    if (d.sowingRecord) html += detailRow('播種', esc((d.sowingRecord.tag || '') + ' ' + (d.sowingRecord.variety || '')));
    if (d.plantingRecord) html += detailRow('定植', esc((d.plantingRecord.tag || '') + ' ' + (d.plantingRecord.plantCount || '') + '本'));
    var pestStr = (rec.pesticides || []).map(function (p) { return (p.name || '') + (p.amount ? (' ' + p.amount + (p.unit || '')) : ''); }).join('、');
    if (pestStr) html += detailRow('農薬', esc(pestStr));
    if (rec.materials) html += detailRow('資材', esc(String(rec.materials).replace(/\n/g, ' / ')));
    if (rec.comment) html += detailRow('メモ', esc(rec.comment));
    html += '</dl>';
    var urls = rec.urls || (rec.raw && rec.raw.urls) || [];
    if (urls.length) {
      html += '<div class="wl-photos">';
      urls.forEach(function (u) { html += '<div class="wl-photo"><img src="' + esc(u) + '" alt=""></div>'; });
      html += '</div>';
    }
    html += '<button type="button" class="pg-btn" id="pgEditLogBtn" data-id="' + esc(rec.id) + '">この記録を編集</button>';
    html += '<button type="button" class="pg-btn secondary" id="pgDupLogBtn" data-id="' + esc(rec.id) + '">同じ内容でもう1件記録</button>';
    html += '<button type="button" class="pg-btn danger" id="pgDelLogBtn" data-id="' + esc(rec.id) + '" data-field="' + esc(rec.fieldId) + '">この記録を削除</button>';
    setFoot('');
    h().openSheet(rec.workName || '作業記録', html, 'log-detail');
  }

  async function deleteLog(id) {
    if (!confirm('この記録を削除しますか？')) return;
    try {
      await call('deleteWorkRecordById', { recordId: id, userName: st().userName });
      h().closeSheet();
      await loadRecords(true);
      if (h().afterSave) await h().afterSave();
      toast('記録を削除しました');
    } catch (e) {
      toast((e && e.message) || '削除できませんでした', true);
    }
  }

  function handleBack() {
    if (!draft || h().sheetMode && h().sheetMode() !== 'work-log') return false;
    if (draft.editId || draft.timeMode !== 'work' || draft.step === 'time') return false;
    return prevStep();
  }

  function handleClick(ev) {
    var el = ev.target;
    if (!el || !el.closest) return false;
    if (el.closest('#wlNextBtn')) { nextStep(); return true; }
    if (el.closest('#wlPrevBtn')) { prevStep(); return true; }
    if (el.closest('#wlSaveBtn')) { saveWork(); return true; }
    if (el.closest('#wlSaveRestBtn')) { saveRest(); return true; }
    if (el.closest('#wlSaveLunchBtn')) { saveLunch(); return true; }
    if (!draft) {
      var editBtn = el.closest('#pgEditLogBtn');
      if (editBtn) {
        var recE = records().find(function (r) { return String(r.id) === editBtn.getAttribute('data-id'); });
        if (recE) openForm({ editRec: recE });
        return true;
      }
      return false;
    }
    var mode = el.closest('[data-wl-mode]');
    if (mode) { syncDraftFromDom(); draft.timeMode = mode.getAttribute('data-wl-mode'); renderForm(); return true; }
    if (el.closest('#wlEndNow')) { syncDraftFromDom(); draft.endTime = nowHm(); renderForm(); return true; }
    if (el.closest('#wlMatchPrev')) {
      syncDraftFromDom();
      call('getWorkRecordTimeHints', { userName: st().userName, dateYmd: draft.workDate }).then(function (hints) {
        if (hints && hints.latestEndTime) draft.startTime = hints.latestEndTime;
        renderForm();
      }).catch(function () {});
      return true;
    }
    var crop = el.closest('[data-wl-crop]');
    if (crop) {
      syncDraftFromDom();
      var ck = crop.getAttribute('data-wl-crop');
      var ix = draft.crops.indexOf(ck);
      if (ix >= 0) draft.crops.splice(ix, 1); else draft.crops.push(ck);
      draft.category = '';
      draft.workName = '';
      renderForm();
      return true;
    }
    var cat = el.closest('[data-wl-cat]');
    if (cat) { syncDraftFromDom(); draft.category = cat.getAttribute('data-wl-cat'); draft.workName = ''; renderForm(); return true; }
    var work = el.closest('[data-wl-work]');
    if (work) { syncDraftFromDom(); draft.workName = work.getAttribute('data-wl-work'); renderForm(); return true; }
    var det = el.closest('[data-wl-detail]');
    if (det) {
      syncDraftFromDom();
      var dv = det.getAttribute('data-wl-detail');
      var di = draft.detailedWorks.indexOf(dv);
      if (di >= 0) draft.detailedWorks.splice(di, 1); else draft.detailedWorks.push(dv);
      renderForm();
      return true;
    }
    if (el.closest('#wlCwAdd')) {
      syncDraftFromDom();
      var nm = ($('wlCwName') && $('wlCwName').value.trim()) || '';
      if (nm) draft.concurrentWorks.push({ id: String(Date.now()), workName: nm, minutes: Number(($('wlCwMin') && $('wlCwMin').value) || 0) || null, category: draft.category, cropNames: draft.crops.slice() });
      renderForm();
      return true;
    }
    var cwd = el.closest('[data-wl-cwdel]');
    if (cwd) { syncDraftFromDom(); draft.concurrentWorks.splice(Number(cwd.getAttribute('data-wl-cwdel')), 1); renderForm(); return true; }
    var fld = el.closest('[data-wl-field]');
    if (fld) {
      syncDraftFromDom();
      var fid = String(fld.getAttribute('data-wl-field'));
      var fi = draft.fieldIds.indexOf(fid);
      if (fi >= 0) draft.fieldIds.splice(fi, 1); else draft.fieldIds.push(fid);
      renderForm();
      return true;
    }
    var mac = el.closest('[data-wl-mac]');
    if (mac) {
      syncDraftFromDom();
      var mid = mac.getAttribute('data-wl-mac');
      var mx = draft.machines.findIndex(function (m) { return String(m.id) === String(mid); });
      if (mx >= 0) draft.machines.splice(mx, 1);
      else {
        var mo = machines().find(function (m) { return String(m.id) === String(mid); });
        draft.machines.push({ id: mid, name: machineName(mo) || mid });
      }
      renderForm();
      return true;
    }
    var veh = el.closest('[data-wl-veh]');
    if (veh) {
      syncDraftFromDom();
      var vid = veh.getAttribute('data-wl-veh');
      var vx = draft.vehicles.findIndex(function (v) { return String(v.id) === String(vid); });
      if (vx >= 0) draft.vehicles.splice(vx, 1);
      else {
        var vo = vehicles().find(function (v) { return String(v.id) === String(vid); });
        draft.vehicles.push({
          id: vid,
          name: vehicleName(vo) || vid,
          plateNumber: (vo && vo.plateNumber) || '',
          vehicleType: (vo && (vo.vehicleType || vo.type)) || ''
        });
      }
      renderForm();
      return true;
    }
    var mem = el.closest('[data-wl-mem]');
    if (mem) {
      syncDraftFromDom();
      var mn = mem.getAttribute('data-wl-mem');
      var mi = draft.members.findIndex(function (m) { return m.name === mn; });
      if (mi >= 0) draft.members.splice(mi, 1);
      else draft.members.push({ id: mn, name: mn, location: mem.getAttribute('data-loc') || '' });
      renderForm();
      return true;
    }
    var extra = el.closest('[data-wl-extra]');
    if (extra) {
      syncDraftFromDom();
      var ek = extra.getAttribute('data-wl-extra');
      draft.extraOpen[ek] = !draft.extraOpen[ek];
      renderForm();
      return true;
    }
    var rp = el.closest('[data-wl-ridgepick]');
    if (rp) {
      syncDraftFromDom();
      var pid = rp.getAttribute('data-wl-ridgepick');
      var n = rp.getAttribute('data-n');
      draft.ridge[pid] = draft.ridge[pid] || {};
      var parts = String(draft.ridge[pid].workedRidges || '').split(/[,、\s]+/).filter(Boolean);
      var pi = parts.indexOf(n);
      if (pi >= 0) parts.splice(pi, 1); else parts.push(n);
      draft.ridge[pid].workedRidges = parts.join(',');
      renderForm();
      return true;
    }
    var lot = el.closest('[data-wl-lot]');
    if (lot) {
      syncDraftFromDom();
      var lid = lot.getAttribute('data-wl-lot');
      var li = draft.lotUse.ids.indexOf(lid);
      if (li >= 0) draft.lotUse.ids.splice(li, 1); else draft.lotUse.ids.push(lid);
      renderForm();
      return true;
    }
    var pump = el.closest('[data-wl-pump]');
    if (pump) {
      syncDraftFromDom();
      var pmid = pump.getAttribute('data-wl-pump');
      var pxi = draft.pumps.findIndex(function (p) { return String(p.id) === String(pmid); });
      if (pxi >= 0) draft.pumps.splice(pxi, 1);
      else {
        var pm = machines().find(function (m) { return String(m.id) === String(pmid); });
        draft.pumps.push({ id: pmid, name: machineName(pm) || pmid });
      }
      renderForm();
      return true;
    }
    var fm = el.closest('[data-wl-fm]');
    if (fm) {
      syncDraftFromDom();
      var item = fm.getAttribute('data-wl-fm');
      var fmi = draft.fieldMaint.items.indexOf(item);
      if (fmi >= 0) draft.fieldMaint.items.splice(fmi, 1); else draft.fieldMaint.items.push(item);
      renderForm();
      return true;
    }
    if (el.closest('#wlAddPin')) {
      syncDraftFromDom();
      if (!navigator.geolocation) { toast('位置情報を使えません', true); return true; }
      navigator.geolocation.getCurrentPosition(function (pos) {
        draft.mapPins.push({
          id: 'pin_' + Date.now(),
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: '',
          memo: ''
        });
        renderForm();
      }, function () { toast('現在地を取得できませんでした', true); });
      return true;
    }
    var pd = el.closest('[data-wl-pindel]');
    if (pd) { syncDraftFromDom(); draft.mapPins.splice(Number(pd.getAttribute('data-wl-pindel')), 1); renderForm(); return true; }
    var kd = el.closest('[data-wl-keepdel]');
    if (kd) { syncDraftFromDom(); draft.keptUrls.splice(Number(kd.getAttribute('data-wl-keepdel')), 1); renderForm(); return true; }
    var phd = el.closest('[data-wl-photodel]');
    if (phd) { syncDraftFromDom(); draft.photos.splice(Number(phd.getAttribute('data-wl-photodel')), 1); renderForm(); return true; }
    var delBtn = el.closest('#pgDelLogBtn');
    if (delBtn) { deleteLog(delBtn.getAttribute('data-id')); return true; }
    return false;
  }

  function handleChange(ev) {
    var t = ev.target;
    if (!t) return false;
    if (t.id === 'wlCam' || t.id === 'wlFiles') { addFiles(t.files); return true; }
    if (t.getAttribute && t.getAttribute('data-wl-macloc')) {
      var mid = t.getAttribute('data-wl-macloc');
      draft.machines.forEach(function (m) { if (String(m.id) === String(mid)) m.locSignId = t.value; });
      return true;
    }
    if (draft && (t.id === 'wlStart' || t.id === 'wlEnd' || t.id === 'wlDate')) {
      syncDraftFromDom();
      var tot = document.querySelector('.wl-total');
      if (tot) tot.textContent = '実作業時間 ' + (calcTotal(draft.startTime, draft.endTime) || '--');
      return true;
    }
    if (draft && t.name === 'wlFmCat') { syncDraftFromDom(); renderForm(); return true; }
    return false;
  }

  function handleInput(ev) {
    var t = ev.target;
    if (!draft || !t) return false;
    if (t.id === 'wlWorkSearch') {
      draft.workQuery = t.value || '';
      var box = $('wlWorkChips');
      if (box) box.innerHTML = workChipsHtml();
      else renderForm();
      return true;
    }
    return false;
  }

  function workNameOptions() {
    var names = workMaster().map(function (w) { return w.name; }).filter(Boolean);
    if (!names.length) names = ['播種', '定植', '防除', '施肥', '除草', 'かん水', '収穫', '給油', '点検'];
    return names;
  }

  function isFormOpen() {
    return !!(draft && h().isSheetOpen && h().isSheetOpen());
  }

  function clearDraft() {
    draft = null;
    setFoot('');
  }

  global.JMGuideWorkLog = {
    attach: function (api) { host = api || {}; },
    loadRecords: loadRecords,
    records: records,
    openForm: openForm,
    openDetail: openDetail,
    renderListHtml: renderListHtml,
    searchHay: searchHay,
    handleClick: handleClick,
    handleChange: handleChange,
    handleInput: handleInput,
    handleBack: handleBack,
    isFormOpen: isFormOpen,
    workNameOptions: workNameOptions,
    clearDraft: clearDraft,
    deleteLog: deleteLog
  };
})(window);
