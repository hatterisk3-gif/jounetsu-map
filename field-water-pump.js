/**
 * 圃場 給水口ON/OFF・稼働期間（何月〜何月）・ポンプ設置 共通モジュール
 * worker.html / schedule.html 両対応
 */
(function (global) {
  'use strict';

  var MODAL_ID = 'fwpModalBackdrop';
  var _modalState = null;

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escJs(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\r/g, '')
      .replace(/\n/g, ' ');
  }

  function normalizeHasWaterInlet(raw) {
    if (raw === true || raw === 'true' || raw === '1' || raw === 1 || raw === 'あり' || raw === 'yes') return true;
    if (raw === false || raw === 'false' || raw === '0' || raw === 0 || raw === 'なし' || raw === 'no') return false;
    return null;
  }

  function normalizeMonth(raw) {
    if (raw === '' || raw === null || raw === undefined) return null;
    var n = parseInt(raw, 10);
    return (!isNaN(n) && n >= 1 && n <= 12) ? n : null;
  }

  function getCurrentJstMonth() {
    var d = new Date(Date.now() + 9 * 3600000);
    return d.getUTCMonth() + 1;
  }

  function parseWaterStatus(raw) {
    if (!raw) return {};
    try {
      if (typeof raw === 'string') {
        var trimmed = raw.trim();
        if (!trimmed) return {};
        if (trimmed.charAt(0) === '{') {
          var obj = JSON.parse(trimmed);
          return (obj && typeof obj === 'object') ? obj : {};
        }
        return { '1': trimmed === 'supplying' ? 'supplying' : 'stopped' };
      }
      if (typeof raw === 'object') return Object.assign({}, raw);
      return { '1': String(raw) === 'supplying' ? 'supplying' : 'stopped' };
    } catch (e) {
      return { '1': String(raw) === 'supplying' ? 'supplying' : 'stopped' };
    }
  }

  function getWaterInPins(poly) {
    if (!poly || poly.isMarker || !poly.uneSimData) return [];
    try {
      var cad = (typeof poly.uneSimData === 'string') ? JSON.parse(poly.uneSimData) : poly.uneSimData;
      if (!cad || !Array.isArray(cad.pins)) return [];
      return cad.pins.filter(function (pin) { return pin && pin.type === 'water_in'; });
    } catch (e) {
      return [];
    }
  }

  function getValveCount(poly) {
    var pinsCount = getWaterInPins(poly).length;
    if (pinsCount > 0) return pinsCount;
    var st = parseWaterStatus(poly && poly.water_status);
    var numericKeys = Object.keys(st).map(function (k) { return parseInt(k, 10); }).filter(function (n) { return !isNaN(n) && n >= 1; });
    if (numericKeys.length > 1) return Math.max.apply(null, numericKeys);
    return 1;
  }

  function isWaterSupplying(poly) {
    var st = parseWaterStatus(poly && poly.water_status);
    var keys = Object.keys(st);
    for (var i = 0; i < keys.length; i++) {
      if (st[keys[i]] === 'supplying') return true;
    }
    return false;
  }

  function countSupplyingValves(poly) {
    var count = getValveCount(poly);
    var st = parseWaterStatus(poly && poly.water_status);
    var onCount = 0;
    for (var i = 1; i <= count; i++) {
      if (st[String(i)] === 'supplying') onCount++;
    }
    return onCount;
  }

  function formatActiveMonths(startMonth, endMonth) {
    var s = normalizeMonth(startMonth);
    var e = normalizeMonth(endMonth);
    if (s != null && e != null) return s + '月〜' + e + '月';
    if (s != null) return s + '月〜';
    if (e != null) return '〜' + e + '月';
    return '';
  }

  function isWithinActiveMonths(startMonth, endMonth, month) {
    var s = normalizeMonth(startMonth);
    var e = normalizeMonth(endMonth);
    if (s == null && e == null) return true;
    var m = normalizeMonth(month);
    if (m == null) m = getCurrentJstMonth();
    if (s != null && e == null) return m >= s;
    if (s == null && e != null) return m <= e;
    if (s <= e) return m >= s && m <= e;
    return m >= s || m <= e;
  }

  function getEffectiveWaterInletState(poly) {
    if (!poly) return 'unset';
    var raw = normalizeHasWaterInlet(poly.hasWaterInlet);
    if (raw === false) return 'none';
    if (raw === true) return 'yes';
    if (getWaterInPins(poly).length > 0 || isWaterSupplying(poly)) return 'yes';
    return 'unset';
  }

  function getWaterFieldColor(poly) {
    if (!poly) return '#BDBDBD';
    if (isWaterSupplying(poly)) return '#1E88E5';
    var st = getEffectiveWaterInletState(poly);
    if (st === 'none') return '#616161';
    if (st === 'yes') {
      var inSeason = isWithinActiveMonths(poly.waterInletStartMonth, poly.waterInletEndMonth);
      return inSeason ? '#EF5350' : '#78909C';
    }
    return '#BDBDBD';
  }

  // ===== 機械（ポンプ）関連 =====
  function normalizeMachinesArray(raw) {
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === 'object') {
      return Object.keys(raw).map(function (k) { return raw[k]; }).filter(Boolean);
    }
    return [];
  }

  function getAllMachines() {
    var list = normalizeMachinesArray(global.pdlMachines);
    if (list.length > 0) return list;
    try {
      var raw = localStorage.getItem('passionMapInitData');
      if (raw) {
        var parsed = JSON.parse(raw);
        var cached = parsed && parsed.pdl ? normalizeMachinesArray(parsed.pdl.machines) : [];
        if (cached.length > 0) {
          global.pdlMachines = cached;
          return cached;
        }
      }
    } catch (e) { }
    return [];
  }

  function isPumpMachine(m) {
    if (!m) return false;
    var workCat = String(m.workCategory || '');
    if (workCat.indexOf('潅水') >= 0 || workCat.indexOf('灌水') >= 0) return true;
    var name = String(m.name || '');
    var cat = String(m.category || '');
    var type = String(m.type || '');
    return name.indexOf('ポンプ') >= 0 || cat.indexOf('ポンプ') >= 0 || type.indexOf('ポンプ') >= 0;
  }

  function getPumpMachines() {
    return getAllMachines().filter(isPumpMachine);
  }

  function getInstalledPumpsForField(fieldId) {
    var fid = String(fieldId || '');
    if (!fid) return [];
    return getPumpMachines().filter(function (m) {
      return m && String(m.currentLocId || '') === fid;
    });
  }

  function ensureMachinesLoaded() {
    var existing = getAllMachines();
    if (existing.length > 0) return Promise.resolve(existing);
    if (typeof global.callGAS !== 'function') return Promise.resolve([]);
    return Promise.resolve(global.callGAS('machine_loadAll', {}, 1, { timeoutMs: 25000 }))
      .then(function (res) {
        var list = res && res.machines ? normalizeMachinesArray(res.machines) : [];
        if (list.length > 0) {
          global.pdlMachines = list;
          try {
            var raw = localStorage.getItem('passionMapInitData');
            if (raw) {
              var parsed = JSON.parse(raw);
              if (parsed && typeof parsed === 'object') {
                if (!parsed.pdl || typeof parsed.pdl !== 'object') parsed.pdl = {};
                parsed.pdl.machines = list;
                localStorage.setItem('passionMapInitData', JSON.stringify(parsed));
              }
            }
          } catch (e) { }
        }
        return list;
      })
      .catch(function () { return []; });
  }

  function getFieldLabelPrefix(poly) {
    if (!poly || poly.isMarker) return '';
    var prefix = '';
    if (isWaterSupplying(poly)) prefix += '💧';
    if (getInstalledPumpsForField(poly.id).length > 0) prefix += '🚰';
    return prefix ? (prefix + ' ') : '';
  }

  function getPolyById(polyId) {
    var mapObj = global.loadedPolygons;
    if (!mapObj) return null;
    return mapObj[polyId] || mapObj[String(polyId)] || null;
  }

  function showToast(msg, kind) {
    kind = kind || 'info';
    if (typeof global.showRecordSyncToast === 'function') {
      global.showRecordSyncToast(msg, kind);
      return;
    }
    if (typeof global.showMapSyncToast === 'function') {
      global.showMapSyncToast(msg, kind);
      return;
    }
    var id = 'fwpToast';
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.style.cssText = 'position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:29000;max-width:90vw;padding:10px 16px;border-radius:10px;font-size:13px;font-weight:bold;color:#fff;box-shadow:0 4px 16px rgba(0,0,0,0.28);text-align:center;line-height:1.4;';
      document.body.appendChild(el);
    }
    el.style.background = kind === 'error' ? '#c62828' : (kind === 'ok' ? '#2e7d32' : '#0277bd');
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(el._timer);
    el._timer = setTimeout(function () { el.style.display = 'none'; }, kind === 'error' ? 5000 : 2800);
  }

  function confirmMsg(msg) {
    if (typeof global.customConfirm === 'function') {
      return Promise.resolve(global.customConfirm(msg));
    }
    return Promise.resolve(global.confirm(msg));
  }

  function patchFieldInCaches(polyId, patchObj) {
    var pid = String(polyId || '');
    ['passionMapInitData', 'passionMapScheduleData', 'waterMapData'].forEach(function (key) {
      try {
        var raw = localStorage.getItem(key);
        if (!raw) return;
        var parsed = JSON.parse(raw);
        var list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.polygons) ? parsed.polygons : null);
        if (!list) return;
        var changed = false;
        for (var i = 0; i < list.length; i++) {
          if (list[i] && String(list[i].id) === pid) {
            Object.keys(patchObj).forEach(function (pk) {
              list[i][pk] = patchObj[pk];
            });
            changed = true;
            break;
          }
        }
        if (changed) localStorage.setItem(key, JSON.stringify(parsed));
      } catch (e) { }
    });
  }

  function patchMachinesInInitCache(updates) {
    if (!Array.isArray(updates) || !updates.length) return;
    try {
      var raw = localStorage.getItem('passionMapInitData');
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.pdl || !Array.isArray(parsed.pdl.machines)) return;
      var byId = {};
      updates.forEach(function (u) { if (u && u.id != null) byId[String(u.id)] = u; });
      parsed.pdl.machines.forEach(function (m) {
        var u = m && byId[String(m.id)];
        if (u) {
          m.currentLocId = String(u.signId || '');
          m.currentLocName = String(u.signName || '');
        }
      });
      localStorage.setItem('passionMapInitData', JSON.stringify(parsed));
    } catch (e) { }
  }

  function refreshMapAndPopup(polyId, page) {
    var p = getPolyById(polyId);
    if (!p) return;
    if (page === 'schedule') {
      try {
        if (typeof global.updateMapVisuals === 'function') global.updateMapVisuals();
      } catch (e) { }
      try {
        if (global.infoWindow && typeof global.showPopup === 'function' && global.infoWindow.getMap && global.infoWindow.getMap()) {
          global.showPopup(p, global.infoWindow.getPosition());
        }
      } catch (e2) { }
      return;
    }
    // worker
    try {
      if (typeof global.updatePolygonColor === 'function') global.updatePolygonColor(polyId, true);
      if (typeof global.updateWorkerFieldLabel_ === 'function') global.updateWorkerFieldLabel_(polyId);
      if (typeof global.updateWorkerLegend === 'function') global.updateWorkerLegend();
    } catch (e3) { }
    try {
      if (global.infoWindow && typeof global.openMainMenu === 'function' && String(global._activeMainMenuFieldId || '') === String(polyId)) {
        global.openMainMenu(polyId);
      }
    } catch (e4) { }
  }

  function buildFieldPopupControlsHtml(poly, opts) {
    if (!poly || poly.isMarker) return '';
    opts = opts || {};
    var page = opts.page === 'schedule' ? 'schedule' : 'worker';
    var pid = String(poly.id || '');
    var jsPid = escJs(pid);
    var jsPage = escJs(page);

    var inletState = getEffectiveWaterInletState(poly);
    var supplying = isWaterSupplying(poly);
    var valveCount = getValveCount(poly);
    var onCount = countSupplyingValves(poly);
    var periodStr = formatActiveMonths(poly.waterInletStartMonth, poly.waterInletEndMonth);
    var inSeason = isWithinActiveMonths(poly.waterInletStartMonth, poly.waterInletEndMonth);
    var installedPumps = getInstalledPumpsForField(pid);

    var badges = '';
    if (inletState === 'none') {
      badges += '<span class="fwp-badge fwp-badge--none">🚫 給水口なし</span>';
    } else if (supplying) {
      badges += '<span class="fwp-badge fwp-badge--on">💧 給水中 ON' + (valveCount > 1 ? (' (' + onCount + '/' + valveCount + ')') : '') + '</span>';
    } else if (inletState === 'yes') {
      badges += '<span class="fwp-badge fwp-badge--off">止水中 OFF</span>';
    } else {
      badges += '<span class="fwp-badge fwp-badge--unset">給水口: 未設定</span>';
    }

    if (inletState !== 'none' && periodStr) {
      badges += '<span class="fwp-badge ' + (inSeason ? 'fwp-badge--in-season' : 'fwp-badge--out-season') + '">' +
        escHtml(periodStr) + (inSeason ? '' : '・期間外') + '</span>';
    }

    if (installedPumps.length > 0) {
      var pumpNames = installedPumps.map(function (m) { return m.name || 'ポンプ'; }).join('、');
      badges += '<span class="fwp-badge fwp-badge--pump" title="' + escHtml(pumpNames) + '">🚰 ' + escHtml(pumpNames) + '</span>';
    }

    var waterBtns = '';
    if (inletState === 'none') {
      waterBtns =
        '<button type="button" class="fwp-btn fwp-btn--water-none" onclick="window.FieldWaterPump.openWaterModal(\'' + jsPid + '\',\'' + jsPage + '\')">🚫 給水口なし（設定）</button>';
    } else if (valveCount <= 1) {
      waterBtns =
        '<button type="button" class="fwp-btn ' + (supplying ? 'fwp-btn--water-off' : 'fwp-btn--water-on') + '" ' +
        'onclick="window.FieldWaterPump.quickToggleWater(\'' + jsPid + '\',\'' + jsPage + '\')">' +
        (supplying ? '🚫 給水OFFにする' : '💧 給水ONにする') + '</button>' +
        '<button type="button" class="fwp-btn fwp-btn--gear" title="給水口・稼働期間設定" aria-label="給水口・稼働期間設定" ' +
        'onclick="window.FieldWaterPump.openWaterModal(\'' + jsPid + '\',\'' + jsPage + '\')">⚙️</button>';
    } else {
      waterBtns =
        '<button type="button" class="fwp-btn fwp-btn--water-multi" ' +
        'onclick="window.FieldWaterPump.openWaterModal(\'' + jsPid + '\',\'' + jsPage + '\')">💧 給水ON/OFF (' + onCount + '/' + valveCount + ')</button>' +
        '<button type="button" class="fwp-btn fwp-btn--gear" title="給水口・稼働期間設定" aria-label="給水口・稼働期間設定" ' +
        'onclick="window.FieldWaterPump.openWaterModal(\'' + jsPid + '\',\'' + jsPage + '\')">⚙️</button>';
    }

    var pumpBtnClass = 'fwp-btn fwp-btn--pump' + (installedPumps.length > 0 ? ' is-installed' : '');
    var pumpBtnLabel = installedPumps.length > 0 ? ('🚰 ポンプ設置中 (' + installedPumps.length + ')') : '🚰 ポンプ設置';

    var cardClass = 'fwp-card' + (supplying ? ' is-supplying' : (inletState === 'none' ? ' is-no-inlet' : ''));

    return '<div class="' + cardClass + '" onclick="event.stopPropagation();">' +
      '<div class="fwp-status-row">' + badges + '</div>' +
      '<div class="fwp-btn-row">' +
      '<div class="fwp-water-group">' + waterBtns + '</div>' +
      '<button type="button" class="' + pumpBtnClass + '" onclick="window.FieldWaterPump.openPumpModal(\'' + jsPid + '\',\'' + jsPage + '\')">' + pumpBtnLabel + '</button>' +
      '</div>' +
      '</div>';
  }

  async function quickToggleWater(polyId, page) {
    var p = getPolyById(polyId);
    if (!p) return;
    var currentlyOn = isWaterSupplying(p);
    var nextVal = currentlyOn ? 'stopped' : 'supplying';

    if (!currentlyOn) {
      var periodStr = formatActiveMonths(p.waterInletStartMonth, p.waterInletEndMonth);
      var inSeason = isWithinActiveMonths(p.waterInletStartMonth, p.waterInletEndMonth);
      if (periodStr && !inSeason) {
        var curMonth = getCurrentJstMonth();
        var ok = await confirmMsg('この圃場の給水口稼働期間は ' + periodStr + ' です（現在は' + curMonth + '月で期間外）。\nそれでも給水をONにしますか？');
        if (!ok) return;
      }
    }

    var prevStatus = p.water_status;
    var statusObj = {};
    var vCount = getValveCount(p);
    for (var i = 1; i <= vCount; i++) statusObj[String(i)] = nextVal;
    var statusStr = JSON.stringify(statusObj);

    p.water_status = statusStr;
    patchFieldInCaches(polyId, { water_status: statusStr });
    refreshMapAndPopup(polyId, page);
    showToast(nextVal === 'supplying' ? '💧 給水をONにしました（保存中…）' : '🚫 給水をOFFにしました（保存中…）', 'info');

    try {
      await global.callGAS('updatePolygon', { id: polyId, water_status: statusStr });
      showToast(nextVal === 'supplying' ? '💧 給水ONを保存しました' : '🚫 給水OFFを保存しました', 'ok');
      if (typeof global.logPassionMapActivity === 'function') {
        try {
          global.logPassionMapActivity(nextVal === 'supplying' ? '給水ON' : '給水OFF', p.name || '', p.location || '', {
            source: 'client_nav',
            category: 'water',
            fieldId: String(polyId),
            fieldName: String(p.name || '')
          });
        } catch (eLog) { }
      }
    } catch (err) {
      p.water_status = prevStatus;
      patchFieldInCaches(polyId, { water_status: prevStatus });
      refreshMapAndPopup(polyId, page);
      showToast('⚠️ 給水状態の保存に失敗しました: ' + ((err && err.message) || err), 'error');
    }
  }

  function closeModal() {
    var el = document.getElementById(MODAL_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    _modalState = null;
  }

  function buildMonthOptionsHtml(selected) {
    var sel = normalizeMonth(selected);
    var html = '<option value=""' + (sel == null ? ' selected' : '') + '>未設定</option>';
    for (var m = 1; m <= 12; m++) {
      html += '<option value="' + m + '"' + (sel === m ? ' selected' : '') + '>' + m + '月</option>';
    }
    return html;
  }

  function ensureModalBackdrop() {
    closeModal();
    var el = document.createElement('div');
    el.id = MODAL_ID;
    el.className = 'fwp-modal-backdrop';
    el.onclick = function (ev) {
      if (ev.target === el) closeModal();
    };
    document.body.appendChild(el);
    return el;
  }

  function openWaterModal(polyId, page) {
    var p = getPolyById(polyId);
    if (!p) return;
    var valveCount = getValveCount(p);
    var st = parseWaterStatus(p.water_status);
    var valveStates = {};
    for (var i = 1; i <= valveCount; i++) {
      valveStates[String(i)] = st[String(i)] === 'supplying' ? 'supplying' : 'stopped';
    }
    var hasWI = normalizeHasWaterInlet(p.hasWaterInlet);
    _modalState = {
      mode: 'water',
      polyId: String(polyId),
      page: page === 'schedule' ? 'schedule' : 'worker',
      valveCount: valveCount,
      valveStates: valveStates,
      hasWaterInlet: hasWI === true ? 'true' : (hasWI === false ? 'false' : ''),
      startMonth: normalizeMonth(p.waterInletStartMonth),
      endMonth: normalizeMonth(p.waterInletEndMonth)
    };
    renderWaterModal();
  }

  function renderWaterModal() {
    if (!_modalState || _modalState.mode !== 'water') return;
    var st = _modalState;
    var p = getPolyById(st.polyId);
    if (!p) return;

    var el = document.getElementById(MODAL_ID) || ensureModalBackdrop();
    var periodStr = formatActiveMonths(st.startMonth, st.endMonth);
    var inSeason = isWithinActiveMonths(st.startMonth, st.endMonth);
    var curMonth = getCurrentJstMonth();

    var seasonAlertHtml = '';
    if (st.hasWaterInlet !== 'false' && periodStr && !inSeason) {
      seasonAlertHtml = '<div class="fwp-season-alert">⚠️ 現在は' + curMonth + '月です。設定された稼働期間（' + escHtml(periodStr) + '）外です。</div>';
    }

    var valvesSectionHtml = '';
    if (st.hasWaterInlet !== 'false') {
      var rowsHtml = '';
      for (var i = 1; i <= st.valveCount; i++) {
        var on = st.valveStates[String(i)] === 'supplying';
        rowsHtml += '<div class="fwp-valve-row">' +
          '<span style="font-weight:bold;font-size:13.5px;color:#0d47a1;">💧 給水栓 ' + i + '</span>' +
          '<button type="button" class="fwp-toggle-btn' + (on ? ' is-on' : '') + '" onclick="window.FieldWaterPump._toggleValve(\'' + i + '\')">' +
          (on ? '💧 ON（給水中）' : 'OFF（止水中）') + '</button>' +
          '</div>';
      }
      var bulkHtml = st.valveCount > 1
        ? '<div class="fwp-bulk-row">' +
          '<button type="button" class="fwp-bulk-btn fwp-bulk-btn--on" onclick="window.FieldWaterPump._setAllValves(\'supplying\')">すべてON</button>' +
          '<button type="button" class="fwp-bulk-btn fwp-bulk-btn--off" onclick="window.FieldWaterPump._setAllValves(\'stopped\')">すべてOFF</button>' +
          '</div>'
        : '';
      valvesSectionHtml =
        '<div class="fwp-modal-section">' +
        '<div class="fwp-modal-section-title"><span>💧 給水口 ON / OFF</span></div>' +
        seasonAlertHtml + bulkHtml + rowsHtml +
        '</div>';
    }

    el.innerHTML =
      '<div class="fwp-modal" onclick="event.stopPropagation();">' +
      '<div class="fwp-modal-head">' +
      '<div class="fwp-modal-title">💧 ' + escHtml(p.name || '圃場') + ' — 給水口</div>' +
      '<button type="button" class="fwp-modal-close" onclick="window.FieldWaterPump.closeModal()" aria-label="閉じる">×</button>' +
      '</div>' +
      '<div class="fwp-modal-body">' +
      valvesSectionHtml +
      '<div class="fwp-modal-section">' +
      '<div class="fwp-modal-section-title"><span>⚙️ 給水口の有無・稼働期間</span></div>' +
      '<label style="display:block;font-size:11.5px;font-weight:bold;color:#475569;margin-bottom:4px;">給水口の有無</label>' +
      '<select id="fwpHasWaterInletSel" class="fwp-select" onchange="window.FieldWaterPump._onWaterInletSettingChange()">' +
      '<option value=""' + (st.hasWaterInlet === '' ? ' selected' : '') + '>未設定</option>' +
      '<option value="true"' + (st.hasWaterInlet === 'true' ? ' selected' : '') + '>あり</option>' +
      '<option value="false"' + (st.hasWaterInlet === 'false' ? ' selected' : '') + '>なし</option>' +
      '</select>' +
      '<div id="fwpMonthWrap" style="margin-top:8px;display:' + (st.hasWaterInlet === 'false' ? 'none' : 'block') + ';">' +
      '<label style="display:block;font-size:11.5px;font-weight:bold;color:#475569;margin-bottom:2px;">稼働期間（何月〜何月）</label>' +
      '<div class="fwp-month-row">' +
      '<select id="fwpStartMonthSel" class="fwp-select" style="flex:1;" onchange="window.FieldWaterPump._onMonthSettingChange()">' + buildMonthOptionsHtml(st.startMonth) + '</select>' +
      '<span style="font-weight:bold;color:#1565c0;">〜</span>' +
      '<select id="fwpEndMonthSel" class="fwp-select" style="flex:1;" onchange="window.FieldWaterPump._onMonthSettingChange()">' + buildMonthOptionsHtml(st.endMonth) + '</select>' +
      '</div>' +
      '<div style="font-size:10.5px;color:#64748b;margin-top:4px;">年またぎ（例: 10月〜3月）にも対応しています</div>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="fwp-modal-foot">' +
      '<button type="button" class="fwp-cancel-btn" onclick="window.FieldWaterPump.closeModal()">キャンセル</button>' +
      '<button type="button" id="fwpWaterSaveBtn" class="fwp-save-btn" onclick="window.FieldWaterPump._saveWaterModal()">保存する</button>' +
      '</div>' +
      '</div>';
  }

  function _toggleValve(idx) {
    if (!_modalState || _modalState.mode !== 'water') return;
    var k = String(idx);
    _modalState.valveStates[k] = _modalState.valveStates[k] === 'supplying' ? 'stopped' : 'supplying';
    renderWaterModal();
  }

  function _setAllValves(status) {
    if (!_modalState || _modalState.mode !== 'water') return;
    for (var i = 1; i <= _modalState.valveCount; i++) {
      _modalState.valveStates[String(i)] = status === 'supplying' ? 'supplying' : 'stopped';
    }
    renderWaterModal();
  }

  function _onWaterInletSettingChange() {
    if (!_modalState || _modalState.mode !== 'water') return;
    var sel = document.getElementById('fwpHasWaterInletSel');
    _modalState.hasWaterInlet = sel ? sel.value : '';
    renderWaterModal();
  }

  function _onMonthSettingChange() {
    if (!_modalState || _modalState.mode !== 'water') return;
    var s = document.getElementById('fwpStartMonthSel');
    var e = document.getElementById('fwpEndMonthSel');
    _modalState.startMonth = s ? normalizeMonth(s.value) : null;
    _modalState.endMonth = e ? normalizeMonth(e.value) : null;
    renderWaterModal();
  }

  async function _saveWaterModal() {
    if (!_modalState || _modalState.mode !== 'water') return;
    var st = _modalState;
    var p = getPolyById(st.polyId);
    if (!p) return;

    var hasWI = st.hasWaterInlet === 'true' ? true : (st.hasWaterInlet === 'false' ? false : null);
    var startMonth = hasWI === false ? null : normalizeMonth(st.startMonth);
    var endMonth = hasWI === false ? null : normalizeMonth(st.endMonth);
    var anyOn = false;
    var outValves = {};
    for (var i = 1; i <= st.valveCount; i++) {
      var v = hasWI === false ? 'stopped' : (st.valveStates[String(i)] === 'supplying' ? 'supplying' : 'stopped');
      outValves[String(i)] = v;
      if (v === 'supplying') anyOn = true;
    }

    if (anyOn) {
      var periodStr = formatActiveMonths(startMonth, endMonth);
      var inSeason = isWithinActiveMonths(startMonth, endMonth);
      if (periodStr && !inSeason) {
        var curMonth = getCurrentJstMonth();
        var ok = await confirmMsg('この圃場の給水口稼働期間は ' + periodStr + ' です（現在は' + curMonth + '月で期間外）。\nそれでも給水をONにして保存しますか？');
        if (!ok) return;
      }
    }

    var statusStr = JSON.stringify(outValves);
    var saveBtn = document.getElementById('fwpWaterSaveBtn');
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = '保存中…';
    }

    var prevSnap = {
      water_status: p.water_status,
      hasWaterInlet: p.hasWaterInlet,
      waterInletStartMonth: p.waterInletStartMonth,
      waterInletEndMonth: p.waterInletEndMonth
    };
    var nextSnap = {
      water_status: statusStr,
      hasWaterInlet: hasWI,
      waterInletStartMonth: startMonth,
      waterInletEndMonth: endMonth
    };

    Object.assign(p, nextSnap);
    patchFieldInCaches(st.polyId, nextSnap);
    refreshMapAndPopup(st.polyId, st.page);

    try {
      await global.callGAS('updatePolygon', Object.assign({ id: st.polyId }, nextSnap));
      closeModal();
      showToast('💧 給水口設定を保存しました', 'ok');
    } catch (err) {
      Object.assign(p, prevSnap);
      patchFieldInCaches(st.polyId, prevSnap);
      refreshMapAndPopup(st.polyId, st.page);
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = '保存する';
      }
      showToast('⚠️ 給水口設定の保存に失敗しました: ' + ((err && err.message) || err), 'error');
    }
  }

  // ===== ポンプ設置モーダル =====
  function openPumpModal(polyId, page) {
    var p = getPolyById(polyId);
    if (!p) return;
    var existingMachines = getAllMachines();
    var initialSelected = {};
    existingMachines.forEach(function (m) {
      if (m && String(m.currentLocId || '') === String(polyId)) {
        initialSelected[String(m.id)] = true;
      }
    });
    _modalState = {
      mode: 'pump',
      polyId: String(polyId),
      page: page === 'schedule' ? 'schedule' : 'worker',
      loading: existingMachines.length === 0,
      showAllMachines: false,
      selectedMap: initialSelected
    };
    ensureModalBackdrop();
    renderPumpModal();

    if (existingMachines.length === 0) {
      ensureMachinesLoaded().then(function (list) {
        if (!_modalState || _modalState.mode !== 'pump' || _modalState.polyId !== String(polyId)) return;
        _modalState.loading = false;
        list.forEach(function (m) {
          if (m && String(m.currentLocId || '') === String(polyId)) {
            _modalState.selectedMap[String(m.id)] = true;
          }
        });
        renderPumpModal();
      });
    }
  }

  function renderPumpModal() {
    if (!_modalState || _modalState.mode !== 'pump') return;
    var st = _modalState;
    var p = getPolyById(st.polyId);
    if (!p) return;

    var el = document.getElementById(MODAL_ID) || ensureModalBackdrop();
    var allMachines = getAllMachines();
    var pumpList = getPumpMachines();
    var displayList = st.showAllMachines ? allMachines : pumpList;

    var canAddPump = st.page === 'worker' &&
      typeof global.isWorkerAdmin === 'function' && global.isWorkerAdmin() &&
      typeof global.openNewMachineFromIrrigationPump === 'function';

    var bodyHtml = '';
    if (st.loading) {
      bodyHtml = '<div style="text-align:center;padding:24px 8px;color:#546e7a;font-size:13px;">機械データを読み込み中…</div>';
    } else {
      bodyHtml += '<div class="fwp-modal-section">' +
        '<div class="fwp-modal-section-title">' +
        '<span>🚰 設置するポンプを選択</span>' +
        (canAddPump ? '<button type="button" onclick="window.FieldWaterPump._openNewPumpMaster()" style="background:#1976d2;color:#fff;border:none;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:bold;cursor:pointer;">＋ 農機追加</button>' : '') +
        '</div>';

      if (displayList.length === 0) {
        bodyHtml += '<div style="font-size:12.5px;color:#c62828;padding:8px 0;line-height:1.5;">作業分類が「潅水」または名前に「ポンプ」を含む農機が見つかりませんでした。</div>';
      } else {
        displayList.forEach(function (m) {
          var mid = String(m.id || '');
          var isOn = !!st.selectedMap[mid];
          var curLocId = String(m.currentLocId || '');
          var curLocName = String(m.currentLocName || m.signName || '場所未設定');
          var isOtherField = curLocId && curLocId !== st.polyId && !isOn;
          var locBadge = (curLocId === st.polyId)
            ? '<span class="fwp-pump-here">現在この圃場に設置中</span>'
            : (isOtherField ? '<span class="fwp-pump-other">他所から移動します</span>' : '');
          bodyHtml +=
            '<div class="fwp-pump-item' + (isOn ? ' is-installed' : '') + '">' +
            '<div class="fwp-pump-meta">' +
            '<div class="fwp-pump-name">' + escHtml(m.name || mid) + '</div>' +
            '<div class="fwp-pump-loc">📍 現在地: ' + escHtml(curLocName) + '</div>' +
            locBadge +
            '</div>' +
            '<button type="button" class="fwp-toggle-btn' + (isOn ? ' is-pump-on' : '') + '" onclick="window.FieldWaterPump._togglePump(\'' + escJs(mid) + '\')">' +
            (isOn ? '✓ 設置中' : '未設置') + '</button>' +
            '</div>';
        });
      }

      if (allMachines.length > pumpList.length) {
        bodyHtml +=
          '<label style="display:flex;align-items:center;gap:6px;margin-top:8px;font-size:12px;color:#455a64;cursor:pointer;">' +
          '<input type="checkbox" ' + (st.showAllMachines ? 'checked' : '') + ' onchange="window.FieldWaterPump._toggleShowAllMachines(this.checked)">' +
          '<span>その他の農機も表示（全' + allMachines.length + '台）</span>' +
          '</label>';
      }
      bodyHtml += '</div>';
    }

    el.innerHTML =
      '<div class="fwp-modal" onclick="event.stopPropagation();">' +
      '<div class="fwp-modal-head fwp-modal-head--pump">' +
      '<div class="fwp-modal-title">🚰 ' + escHtml(p.name || '圃場') + ' — ポンプ設置</div>' +
      '<button type="button" class="fwp-modal-close" onclick="window.FieldWaterPump.closeModal()" aria-label="閉じる">×</button>' +
      '</div>' +
      '<div class="fwp-modal-body">' + bodyHtml + '</div>' +
      '<div class="fwp-modal-foot">' +
      '<button type="button" class="fwp-cancel-btn" onclick="window.FieldWaterPump.closeModal()">キャンセル</button>' +
      '<button type="button" id="fwpPumpSaveBtn" class="fwp-save-btn fwp-save-btn--pump" ' + (st.loading ? 'disabled' : '') + ' onclick="window.FieldWaterPump._savePumpModal()">保存する</button>' +
      '</div>' +
      '</div>';
  }

  function _togglePump(machineId) {
    if (!_modalState || _modalState.mode !== 'pump') return;
    var mid = String(machineId);
    _modalState.selectedMap[mid] = !_modalState.selectedMap[mid];
    renderPumpModal();
  }

  function _toggleShowAllMachines(checked) {
    if (!_modalState || _modalState.mode !== 'pump') return;
    _modalState.showAllMachines = !!checked;
    renderPumpModal();
  }

  function _openNewPumpMaster() {
    closeModal();
    if (typeof global.openNewMachineFromIrrigationPump === 'function') {
      global.openNewMachineFromIrrigationPump();
    }
  }

  async function _savePumpModal() {
    if (!_modalState || _modalState.mode !== 'pump') return;
    var st = _modalState;
    var p = getPolyById(st.polyId);
    if (!p) return;

    var allMachines = getAllMachines();
    var updates = [];
    var prevSnapshots = [];
    var noticeMachines = [];

    allMachines.forEach(function (m) {
      if (!m || m.id == null) return;
      var mid = String(m.id);
      var wasHere = String(m.currentLocId || '') === st.polyId;
      var nextHere = !!st.selectedMap[mid];
      if (wasHere === nextHere) return;

      var targetSignId = nextHere ? st.polyId : String(m.signId || '');
      var targetSignName = nextHere ? String(p.name || st.polyId) : String(m.signName || '');

      prevSnapshots.push({
        machine: m,
        currentLocId: m.currentLocId,
        currentLocName: m.currentLocName
      });
      updates.push({
        id: m.id,
        signId: targetSignId,
        signName: targetSignName
      });
      noticeMachines.push({
        id: mid,
        name: String(m.name || mid),
        fromName: String(m.currentLocName || m.signName || ''),
        toName: targetSignName
      });
    });

    if (updates.length === 0) {
      closeModal();
      return;
    }

    var saveBtn = document.getElementById('fwpPumpSaveBtn');
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = '保存中…';
    }

    // 楽観反映
    updates.forEach(function (u) {
      var target = allMachines.find(function (m) { return m && String(m.id) === String(u.id); });
      if (target) {
        target.currentLocId = String(u.signId || '');
        target.currentLocName = String(u.signName || '');
      }
    });
    patchMachinesInInitCache(updates);
    refreshMapAndPopup(st.polyId, st.page);

    try {
      await global.callGAS('updateMachineLocations', { updates: updates });
      if (noticeMachines.length && typeof global.pushMachineLocationActivityNotice_ === 'function') {
        try {
          var d = new Date(Date.now() + 9 * 3600000);
          var ymd = d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
          global.pushMachineLocationActivityNotice_({
            machines: noticeMachines,
            workDate: ymd,
            userName: String(localStorage.getItem('passionMapUserName') || global.currentUser || '')
          });
        } catch (eN) { }
      }
      closeModal();
      showToast('🚰 ポンプの設置場所を更新しました', 'ok');
    } catch (err) {
      prevSnapshots.forEach(function (snap) {
        snap.machine.currentLocId = snap.currentLocId;
        snap.machine.currentLocName = snap.currentLocName;
      });
      patchMachinesInInitCache(prevSnapshots.map(function (snap) {
        return { id: snap.machine.id, signId: snap.currentLocId, signName: snap.currentLocName };
      }));
      refreshMapAndPopup(st.polyId, st.page);
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = '保存する';
      }
      showToast('⚠️ ポンプ設置の保存に失敗しました: ' + ((err && err.message) || err), 'error');
    }
  }

  function buildWaterLegendSummaryHtml(loadedPolygonsObj) {
    var curMonth = getCurrentJstMonth();
    var onCnt = 0, offInCnt = 0, offOutCnt = 0, noneCnt = 0, unsetCnt = 0, pumpCnt = 0;
    var polys = loadedPolygonsObj || {};
    Object.keys(polys).forEach(function (id) {
      var p = polys[id];
      if (!p || p.isMarker || id === '__global__') return;
      if (isWaterSupplying(p)) {
        onCnt++;
      } else {
        var st = getEffectiveWaterInletState(p);
        if (st === 'none') noneCnt++;
        else if (st === 'yes') {
          if (isWithinActiveMonths(p.waterInletStartMonth, p.waterInletEndMonth, curMonth)) offInCnt++;
          else offOutCnt++;
        } else {
          unsetCnt++;
        }
      }
      if (getInstalledPumpsForField(p.id).length > 0) pumpCnt++;
    });

    return '<div class="leg-item"><div class="leg-color" style="background:#1E88E5;"></div>給水中 ON (' + onCnt + ')</div>' +
      '<div class="leg-item"><div class="leg-color" style="background:#EF5350;"></div>止水中・期間内 (' + offInCnt + ')</div>' +
      '<div class="leg-item"><div class="leg-color" style="background:#78909C;"></div>稼働期間外 (' + offOutCnt + ')</div>' +
      '<div class="leg-item"><div class="leg-color" style="background:#616161;"></div>給水口なし (' + noneCnt + ')</div>' +
      '<div class="leg-item"><div class="leg-color" style="background:#BDBDBD;"></div>未設定 (' + unsetCnt + ')</div>' +
      (pumpCnt > 0 ? '<div style="font-size:10.5px;color:#00695C;font-weight:bold;margin-top:2px;">🚰 ポンプ設置中: ' + pumpCnt + '圃場</div>' : '');
  }

  global.FieldWaterPump = {
    normalizeHasWaterInlet: normalizeHasWaterInlet,
    normalizeMonth: normalizeMonth,
    getCurrentJstMonth: getCurrentJstMonth,
    parseWaterStatus: parseWaterStatus,
    getWaterInPins: getWaterInPins,
    getValveCount: getValveCount,
    isWaterSupplying: isWaterSupplying,
    countSupplyingValves: countSupplyingValves,
    formatActiveMonths: formatActiveMonths,
    isWithinActiveMonths: isWithinActiveMonths,
    getEffectiveWaterInletState: getEffectiveWaterInletState,
    getWaterFieldColor: getWaterFieldColor,
    getAllMachines: getAllMachines,
    isPumpMachine: isPumpMachine,
    getPumpMachines: getPumpMachines,
    getInstalledPumpsForField: getInstalledPumpsForField,
    ensureMachinesLoaded: ensureMachinesLoaded,
    getFieldLabelPrefix: getFieldLabelPrefix,
    buildFieldPopupControlsHtml: buildFieldPopupControlsHtml,
    buildWaterLegendSummaryHtml: buildWaterLegendSummaryHtml,
    quickToggleWater: quickToggleWater,
    openWaterModal: openWaterModal,
    openPumpModal: openPumpModal,
    closeModal: closeModal,
    _toggleValve: _toggleValve,
    _setAllValves: _setAllValves,
    _onWaterInletSettingChange: _onWaterInletSettingChange,
    _onMonthSettingChange: _onMonthSettingChange,
    _saveWaterModal: _saveWaterModal,
    _togglePump: _togglePump,
    _toggleShowAllMachines: _toggleShowAllMachines,
    _openNewPumpMaster: _openNewPumpMaster,
    _savePumpModal: _savePumpModal
  };
})(window);
