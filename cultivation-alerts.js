/**
 * 情熱MAP 圃場・品種 問題アラート共通モジュール (cultivation-alerts.js)
 * - 問題報告データの保持・同期・正規化検索（品種別 / 圃場別 / 作物別）
 * - 目印バッジ（HTML / DOM）生成
 * - 詳細確認・解消/再表示管理モーダル
 * - 予定画面・栽培計画からのクイック問題報告モーダル
 * - 地図選択モード用の圃場アラートハイライト補助
 */
(function (global) {
  'use strict';

  var reports_ = [];
  var hasLoaded_ = false;
  var refreshCallbacks_ = [];
  var varietyOptionsCache_ = null;
  var varietyOptionsPromise_ = null;

  var FIELD_CATEGORY_PRESETS = [
    '排水不良・水はけ悪い',
    '土壌病害・連作障害',
    '雑草が多い',
    '獣害（イノシシ・シカ・鳥等）',
    '石・残渣が多い',
    '機械進入・ぬかるみ注意',
    '日当たり・風害'
  ];

  var VARIETY_CATEGORY_PRESETS = [
    '抽苔（トウ立ち）しやすい',
    '病害が出やすい',
    '発芽・活着不良',
    '裂球・形状不良',
    '高温・低温障害',
    '品質・食味不良',
    '収量・歩留まり低い',
    '生育遅延・揃い悪い'
  ];

  function esc(s) {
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
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n')
      .replace(/"/g, '&quot;');
  }

  function normKey_(s) {
    return String(s == null ? '' : s)
      .normalize('NFKC')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '');
  }

  function baseFieldId_(fieldIdOrSelId) {
    var s = String(fieldIdOrSelId == null ? '' : fieldIdOrSelId).trim();
    if (!s) return '';
    return s.split('#')[0].trim();
  }

  function isActiveReport_(r, includeResolved) {
    if (!r) return false;
    if (includeResolved) return true;
    return r.alertActive !== false;
  }

  function isFieldAlertTarget_(r, includeResolved) {
    if (!r) return false;
    if (r.reportType === 'field' || r.reportType === 'both') {
      return isActiveReport_(r, includeResolved);
    }
    if (r.reportType === 'legacy_field') {
      if (includeResolved) return true;
      return !r.isCompleted && r.alertActive !== false;
    }
    return false;
  }

  function isVarietyAlertTarget_(r, includeResolved) {
    if (!r) return false;
    if (r.reportType !== 'variety' && r.reportType !== 'both') return false;
    if (!normKey_(r.varietyName)) return false;
    return isActiveReport_(r, includeResolved);
  }

  function sortAlerts_(list) {
    return list.slice().sort(function (a, b) {
      var sa = a.severity === 'high' ? 0 : 1;
      var sb = b.severity === 'high' ? 0 : 1;
      if (sa !== sb) return sa - sb;
      var da = String(b.reportedDate || b.createdAt || '');
      var db = String(a.reportedDate || a.createdAt || '');
      if (da !== db) return da < db ? -1 : 1;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
  }

  function shortText_(s, maxLen) {
    var t = String(s || '').trim().replace(/\s+/g, ' ');
    var n = maxLen || 14;
    return t.length > n ? (t.slice(0, n) + '…') : t;
  }

  function getMaxSeverity(alerts) {
    if (!Array.isArray(alerts) || !alerts.length) return '';
    for (var i = 0; i < alerts.length; i++) {
      if (alerts[i] && alerts[i].severity === 'high') return 'high';
    }
    return 'warn';
  }

  function getCurrentUserName_() {
    try {
      return String(
        global.currentUser ||
        localStorage.getItem('pMapAdminName') ||
        localStorage.getItem('passionMapUserName') ||
        localStorage.getItem('passionMapUserId') ||
        ''
      ).trim();
    } catch (e) {
      return '';
    }
  }

  function notifyRefresh_() {
    refreshCallbacks_.forEach(function (fn) {
      try { fn(); } catch (e) { console.warn('PassionMapAlerts refresh error:', e); }
    });
  }

  function registerRefreshCallback(fn) {
    if (typeof fn !== 'function') return;
    if (refreshCallbacks_.indexOf(fn) < 0) refreshCallbacks_.push(fn);
  }

  function setReports(list, opts) {
    opts = opts || {};
    if (!Array.isArray(list)) return;
    // キャッシュからの空配列で、すでに読み込み済みの実データを潰さない
    if (!opts.force && list.length === 0 && hasLoaded_ && reports_.length > 0) return;
    reports_ = list.slice();
    hasLoaded_ = true;
    global.scheduleProblemReports = reports_;
    if (opts.notify !== false) notifyRefresh_();
  }

  function getReports() {
    return reports_.slice();
  }

  function upsertLocalReport(report) {
    if (!report || !report.id) return;
    var next = reports_.slice();
    var idx = -1;
    for (var i = 0; i < next.length; i++) {
      if (next[i] && String(next[i].id) === String(report.id)) {
        idx = i;
        break;
      }
    }
    if (idx >= 0) next[idx] = Object.assign({}, next[idx], report);
    else next.unshift(report);
    reports_ = next;
    hasLoaded_ = true;
    global.scheduleProblemReports = reports_;
    notifyRefresh_();
  }

  async function refreshFromServer() {
    if (typeof global.callGAS !== 'function') return reports_;
    try {
      var list = await global.callGAS('getProblemReports', {}, 1, { timeoutMs: 25000 });
      if (Array.isArray(list)) {
        setReports(list, { force: true, notify: true });
      }
    } catch (e) {
      console.warn('getProblemReports failed:', e);
    }
    return reports_;
  }

  async function fetchVarietyOptions_(force) {
    if (!force && varietyOptionsCache_) return varietyOptionsCache_;
    if (!force && varietyOptionsPromise_) return varietyOptionsPromise_;
    if (typeof global.callGAS !== 'function') return { crops: [], varietiesByCrop: {} };
    varietyOptionsPromise_ = global.callGAS('getReportVarietyOptions', {}, 1, { timeoutMs: 20000 })
      .then(function (res) {
        varietyOptionsCache_ = (res && typeof res === 'object')
          ? { crops: Array.isArray(res.crops) ? res.crops : [], varietiesByCrop: res.varietiesByCrop || {} }
          : { crops: [], varietiesByCrop: {} };
        return varietyOptionsCache_;
      })
      .catch(function () {
        return { crops: [], varietiesByCrop: {} };
      })
      .finally(function () {
        varietyOptionsPromise_ = null;
      });
    return varietyOptionsPromise_;
  }

  function getVarietyAlerts(crop, variety, opts) {
    opts = opts || {};
    var vKey = normKey_(variety);
    if (!vKey) return [];
    var cKey = normKey_(crop);
    var includeResolved = !!opts.includeResolved;
    var hits = reports_.filter(function (r) {
      if (!isVarietyAlertTarget_(r, includeResolved)) return false;
      if (normKey_(r.varietyName) !== vKey) return false;
      var rcKey = normKey_(r.cropName);
      if (cKey && rcKey && cKey !== rcKey) return false;
      return true;
    });
    return sortAlerts_(hits);
  }

  function getVarietyAlertsByCrop(crop, opts) {
    opts = opts || {};
    var cKey = normKey_(crop);
    var includeResolved = !!opts.includeResolved;
    var hits = reports_.filter(function (r) {
      if (!isVarietyAlertTarget_(r, includeResolved)) return false;
      if (cKey && normKey_(r.cropName) !== cKey) return false;
      return true;
    });
    return sortAlerts_(hits);
  }

  function getFieldAlerts(fieldIdOrSelId, fieldName, opts) {
    opts = opts || {};
    var fid = baseFieldId_(fieldIdOrSelId);
    var fKey = normKey_(fieldName);
    if (!fid && !fKey) return [];
    var includeResolved = !!opts.includeResolved;
    var hits = reports_.filter(function (r) {
      if (!isFieldAlertTarget_(r, includeResolved)) return false;
      var rfid = baseFieldId_(r.fieldId);
      if (fid && rfid && rfid === fid) return true;
      var rfKey = normKey_(r.fieldName);
      if (fKey && rfKey && rfKey === fKey) return true;
      return false;
    });
    return sortAlerts_(hits);
  }

  function getAlertedFieldMap(opts) {
    opts = opts || {};
    var includeResolved = !!opts.includeResolved;
    var map = {};
    var polys = global.loadedPolygons || {};
    var idByName = {};
    Object.keys(polys).forEach(function (pid) {
      var p = polys[pid];
      if (!p || p.isMarker) return;
      var nk = normKey_(p.name);
      if (nk) idByName[nk] = String(p.id || pid);
    });
    reports_.forEach(function (r) {
      if (!isFieldAlertTarget_(r, includeResolved)) return;
      var key = baseFieldId_(r.fieldId) || idByName[normKey_(r.fieldName)] || ('name:' + normKey_(r.fieldName));
      if (!key || key === 'name:') return;
      if (!map[key]) {
        var matchedPoly = polys[key] || null;
        map[key] = {
          fieldId: matchedPoly ? String(matchedPoly.id || key) : baseFieldId_(r.fieldId),
          fieldName: (matchedPoly && matchedPoly.name) || r.fieldName || key,
          alerts: [],
          count: 0,
          highCount: 0,
          topText: ''
        };
      }
      map[key].alerts.push(r);
    });
    Object.keys(map).forEach(function (k) {
      map[k].alerts = sortAlerts_(map[k].alerts);
      map[k].count = map[k].alerts.length;
      map[k].highCount = map[k].alerts.filter(function (a) { return a.severity === 'high'; }).length;
      map[k].topText = map[k].alerts[0] ? (map[k].alerts[0].category || map[k].alerts[0].text || '') : '';
      map[k].severity = map[k].highCount > 0 ? 'high' : 'warn';
    });
    return map;
  }

  function badgeColors_(severity) {
    if (severity === 'high') {
      return { bg: '#FFEBEE', border: '#EF5350', fg: '#C62828', icon: '🚨' };
    }
    return { bg: '#FFF3E0', border: '#FFB74D', fg: '#E65100', icon: '⚠️' };
  }

  function buildTooltipText_(prefix, alerts) {
    var lines = [prefix + '（' + alerts.length + '件／タップで詳細）'];
    alerts.slice(0, 3).forEach(function (a) {
      var head = a.severity === 'high' ? '🚨' : '⚠️';
      var dt = a.reportedDate ? (a.reportedDate + ' ') : '';
      lines.push(head + ' ' + dt + (a.text || a.category || '問題報告'));
    });
    if (alerts.length > 3) lines.push('…ほか' + (alerts.length - 3) + '件');
    return lines.join('\n');
  }

  function buildVarietyBadgeHtml(crop, variety, opts) {
    opts = opts || {};
    var alerts = getVarietyAlerts(crop, variety);
    if (!alerts.length) return '';
    var sev = getMaxSeverity(alerts);
    var c = badgeColors_(sev);
    var text = opts.compact
      ? (c.icon + ' ' + alerts.length)
      : (c.icon + ' 品種問題(' + alerts.length + ')');
    var tip = esc(buildTooltipText_('品種アラート', alerts));
    var stop = 'event.preventDefault();event.stopPropagation();';
    var open = 'window.PassionMapAlerts && window.PassionMapAlerts.openVarietyModal(\'' + escJs(crop || '') + '\',\'' + escJs(variety || '') + '\');';
    return '<span class="pm-alert-badge pm-alert-badge--variety" role="button" tabindex="0" title="' + tip + '" ' +
      'onclick="' + stop + open + '" ' +
      'style="display:inline-flex;align-items:center;gap:2px;padding:0 5px;height:16px;border-radius:8px;background:' + c.bg + ';color:' + c.fg + ';border:1px solid ' + c.border + ';font-size:9.5px;font-weight:bold;line-height:1;cursor:pointer;white-space:nowrap;vertical-align:middle;margin-left:3px;">' +
      esc(text) + '</span>';
  }

  function createVarietyBadgeEl(crop, variety, opts) {
    opts = opts || {};
    var alerts = getVarietyAlerts(crop, variety);
    if (!alerts.length) return null;
    var sev = getMaxSeverity(alerts);
    var c = badgeColors_(sev);
    var el = document.createElement('span');
    el.className = 'pm-alert-badge pm-alert-badge--variety';
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.title = buildTooltipText_('品種アラート', alerts);
    el.textContent = opts.compact
      ? (c.icon + ' ' + alerts.length)
      : (c.icon + ' 品種問題(' + alerts.length + ')');
    el.style.cssText = 'display:inline-flex;align-items:center;gap:2px;padding:0 5px;height:16px;border-radius:8px;background:' + c.bg + ';color:' + c.fg + ';border:1px solid ' + c.border + ';font-size:9.5px;font-weight:bold;line-height:1;cursor:pointer;white-space:nowrap;vertical-align:middle;';
    el.onclick = function (e) {
      e.preventDefault();
      e.stopPropagation();
      openVarietyModal(crop, variety);
    };
    return el;
  }

  function buildFieldBadgeHtml(fieldId, fieldName, opts) {
    opts = opts || {};
    var alerts = getFieldAlerts(fieldId, fieldName);
    if (!alerts.length) return '';
    var sev = getMaxSeverity(alerts);
    var c = badgeColors_(sev);
    var text = opts.compact
      ? (c.icon + ' ' + alerts.length)
      : (c.icon + ' 圃場問題(' + alerts.length + ')');
    var tip = esc(buildTooltipText_('圃場アラート', alerts));
    var stop = 'event.preventDefault();event.stopPropagation();';
    var open = 'window.PassionMapAlerts && window.PassionMapAlerts.openFieldModal(\'' + escJs(baseFieldId_(fieldId)) + '\',\'' + escJs(fieldName || '') + '\');';
    return '<span class="pm-alert-badge pm-alert-badge--field" role="button" tabindex="0" title="' + tip + '" ' +
      'onclick="' + stop + open + '" ' +
      'style="display:inline-flex;align-items:center;gap:2px;padding:0 5px;height:16px;border-radius:8px;background:' + c.bg + ';color:' + c.fg + ';border:1px solid ' + c.border + ';font-size:9.5px;font-weight:bold;line-height:1;cursor:pointer;white-space:nowrap;vertical-align:middle;margin-left:3px;">' +
      esc(text) + '</span>';
  }

  // ---- 写真拡大表示 ----
  function openPhotoZoom_(url) {
    var existing = document.getElementById('pmAlertPhotoZoom');
    if (existing) existing.remove();
    var ov = document.createElement('div');
    ov.id = 'pmAlertPhotoZoom';
    ov.style.cssText = 'position:fixed;inset:0;z-index:10120;background:rgba(0,0,0,0.88);display:flex;align-items:center;justify-content:center;padding:16px;';
    ov.onclick = function () { ov.remove(); };
    ov.innerHTML = '<img src="' + esc(url) + '" alt="問題写真" style="max-width:96%;max-height:90vh;border-radius:8px;box-shadow:0 8px 30px rgba(0,0,0,0.5);">' +
      '<button type="button" onclick="event.stopPropagation();this.parentNode.remove();" style="position:fixed;top:16px;right:16px;background:rgba(255,255,255,0.2);color:#fff;border:none;border-radius:50%;width:40px;height:40px;font-size:22px;cursor:pointer;">×</button>';
    document.body.appendChild(ov);
  }

  // ---- 詳細・管理モーダル ----
  var modalState_ = { mode: '', crop: '', variety: '', fieldId: '', fieldName: '', includeResolved: false };

  function ensureAlertModalDom_() {
    var el = document.getElementById('pmAlertDetailModal');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'pmAlertDetailModal';
    el.style.cssText = 'display:none;position:fixed;inset:0;z-index:10080;background:rgba(0,0,0,0.62);align-items:center;justify-content:center;padding:12px;box-sizing:border-box;';
    el.onclick = function (e) { if (e.target === el) closeAlertModal(); };
    el.innerHTML =
      '<div style="background:#fff;width:100%;max-width:560px;max-height:88vh;border-radius:12px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 12px 36px rgba(0,0,0,0.35);font-family:sans-serif;" onclick="event.stopPropagation()">' +
      '  <div id="pmAlertModalHead" style="padding:12px 16px;background:#D32F2F;color:#fff;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-shrink:0;">' +
      '    <div style="min-width:0;flex:1;">' +
      '      <div id="pmAlertModalTitle" style="font-size:15px;font-weight:bold;line-height:1.3;word-break:break-word;"></div>' +
      '      <div id="pmAlertModalSub" style="font-size:11px;opacity:0.92;margin-top:2px;"></div>' +
      '    </div>' +
      '    <button type="button" onclick="window.PassionMapAlerts.closeAlertModal()" style="background:rgba(255,255,255,0.2);color:#fff;border:none;border-radius:6px;padding:4px 10px;font-size:18px;font-weight:bold;cursor:pointer;line-height:1;">×</button>' +
      '  </div>' +
      '  <div style="padding:8px 14px;background:#f8f9fa;border-bottom:1px solid #e0e0e0;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;flex-shrink:0;">' +
      '    <label style="font-size:12px;color:#455A64;display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-weight:bold;">' +
      '      <input type="checkbox" id="pmAlertIncludeResolvedCb"> 解消済みも表示' +
      '    </label>' +
      '    <button type="button" id="pmAlertModalAddBtn" style="padding:5px 11px;background:#D32F2F;color:#fff;border:none;border-radius:6px;font-size:11.5px;font-weight:bold;cursor:pointer;">＋ 新規に問題を報告</button>' +
      '  </div>' +
      '  <div id="pmAlertModalBody" style="flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:10px;background:#fafafa;"></div>' +
      '  <div style="padding:10px 14px;border-top:1px solid #e0e0e0;background:#fff;display:flex;justify-content:flex-end;gap:8px;flex-shrink:0;">' +
      '    <button type="button" onclick="window.PassionMapAlerts.closeAlertModal()" style="padding:8px 20px;background:#607D8B;color:#fff;border:none;border-radius:6px;font-size:13px;font-weight:bold;cursor:pointer;">閉じる</button>' +
      '  </div>' +
      '</div>';
    document.body.appendChild(el);
    var cb = document.getElementById('pmAlertIncludeResolvedCb');
    if (cb) {
      cb.onchange = function () {
        modalState_.includeResolved = !!cb.checked;
        renderAlertModalBody_();
      };
    }
    var addBtn = document.getElementById('pmAlertModalAddBtn');
    if (addBtn) {
      addBtn.onclick = function () {
        var st = modalState_;
        var preset = {
          reportType: st.mode === 'variety' || st.mode === 'cropVarieties' ? 'variety' : 'field',
          fieldId: st.fieldId || '',
          fieldName: st.fieldName || '',
          cropName: st.crop || '',
          varietyName: st.variety || ''
        };
        openQuickReportModal(preset);
      };
    }
    return el;
  }

  function closeAlertModal() {
    var el = document.getElementById('pmAlertDetailModal');
    if (el) el.style.display = 'none';
  }

  function typeLabel_(rt) {
    if (rt === 'both') return '🗺️＋🏷️ 圃場・品種';
    if (rt === 'variety') return '🏷️ 品種の問題';
    if (rt === 'field' || rt === 'legacy_field') return '🗺️ 圃場の問題';
    return '🔧 その他';
  }

  function buildReportCardHtml_(r, showJumpBtn) {
    var isResolved = r.alertActive === false;
    var isHigh = r.severity === 'high';
    var borderCol = isResolved ? '#CFD8DC' : (isHigh ? '#EF5350' : '#FFB74D');
    var bgCol = isResolved ? '#f5f5f5' : '#fff';
    var sevBadge = isResolved
      ? '<span style="background:#CFD8DC;color:#37474F;font-size:10px;font-weight:bold;padding:2px 6px;border-radius:10px;">✓ 解消済</span>'
      : (isHigh
          ? '<span style="background:#FFEBEE;color:#C62828;border:1px solid #EF5350;font-size:10px;font-weight:bold;padding:1px 6px;border-radius:10px;">🚨 重大</span>'
          : '<span style="background:#FFF3E0;color:#E65100;border:1px solid #FFB74D;font-size:10px;font-weight:bold;padding:1px 6px;border-radius:10px;">⚠️ 注意</span>');

    var metaParts = [];
    if (r.reportedDate) metaParts.push('📅 ' + esc(r.reportedDate));
    if (r.author) metaParts.push('👤 ' + esc(r.author));
    if (r.fieldName) metaParts.push('🗺️ ' + esc(r.fieldName));
    if (r.cropName || r.varietyName) {
      metaParts.push('🏷️ ' + esc([r.cropName, r.varietyName].filter(Boolean).join(' / ')));
    }

    var photosHtml = '';
    if (Array.isArray(r.photos) && r.photos.length) {
      photosHtml = '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">' +
        r.photos.map(function (u) {
          if (!u) return '';
          var url = typeof u === 'string' ? u : (u.url || u.src || '');
          if (!url) return '';
          return '<img src="' + esc(url) + '" alt="現場写真" onclick="window.PassionMapAlerts.openPhotoZoom(\'' + escJs(url) + '\')" ' +
            'style="width:68px;height:68px;object-fit:cover;border-radius:6px;border:1px solid #ddd;cursor:pointer;">';
        }).join('') +
        '</div>';
    }

    var resolvedInfo = '';
    if (isResolved && (r.resolvedAt || r.resolvedBy || r.resolveNote)) {
      resolvedInfo = '<div style="margin-top:6px;padding:5px 8px;background:#eceff1;border-radius:6px;font-size:11px;color:#455A64;">' +
        '解消: ' + esc([r.resolvedAt, r.resolvedBy].filter(Boolean).join(' / ')) +
        (r.resolveNote ? (' — ' + esc(r.resolveNote)) : '') +
        '</div>';
    }

    var jumpHtml = '';
    if (showJumpBtn && r.fieldId && global.loadedPolygons && global.loadedPolygons[baseFieldId_(r.fieldId)] && global.map) {
      jumpHtml = '<button type="button" onclick="window.PassionMapAlerts.jumpToField(\'' + escJs(baseFieldId_(r.fieldId)) + '\')" ' +
        'style="padding:5px 10px;background:#1976D2;color:#fff;border:none;border-radius:6px;font-size:11px;font-weight:bold;cursor:pointer;">🗺️ 地図へ</button>';
    }

    var toggleBtn = r.id
      ? (isResolved
          ? '<button type="button" onclick="window.PassionMapAlerts.toggleReportAlert(\'' + escJs(r.id) + '\', true)" ' +
              'style="padding:5px 10px;background:#fff;color:#E65100;border:1px solid #FFB74D;border-radius:6px;font-size:11px;font-weight:bold;cursor:pointer;">↩ 再表示</button>'
          : '<button type="button" onclick="window.PassionMapAlerts.toggleReportAlert(\'' + escJs(r.id) + '\', false)" ' +
              'style="padding:5px 10px;background:#E8F5E9;color:#2E7D32;border:1px solid #81C784;border-radius:6px;font-size:11px;font-weight:bold;cursor:pointer;">✓ 解消済みにする</button>')
      : '';

    return '<div style="background:' + bgCol + ';border:1px solid ' + borderCol + ';border-left:4px solid ' + borderCol + ';border-radius:8px;padding:10px 12px;opacity:' + (isResolved ? '0.82' : '1') + ';">' +
      '  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:5px;">' +
      sevBadge +
      '    <span style="font-size:10px;background:#e3f2fd;color:#1565C0;padding:1px 6px;border-radius:10px;font-weight:bold;">' + esc(typeLabel_(r.reportType)) + '</span>' +
      (r.isCompleted ? '<span style="font-size:10px;background:#eceff1;color:#546E7A;padding:1px 6px;border-radius:10px;">作業完了済</span>' : '') +
      '  </div>' +
      '  <div style="font-size:13.5px;font-weight:bold;color:#212121;line-height:1.45;white-space:pre-wrap;word-break:break-word;">' + esc(r.text || r.category || '問題報告') + '</div>' +
      (metaParts.length ? ('<div style="margin-top:5px;font-size:11px;color:#546E7A;display:flex;flex-wrap:wrap;gap:6px 10px;">' + metaParts.map(function (m) { return '<span>' + m + '</span>'; }).join('') + '</div>') : '') +
      photosHtml +
      resolvedInfo +
      '  <div style="margin-top:8px;display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap;">' + jumpHtml + toggleBtn + '</div>' +
      '</div>';
  }

  function renderAlertModalBody_() {
    var head = document.getElementById('pmAlertModalHead');
    var titleEl = document.getElementById('pmAlertModalTitle');
    var subEl = document.getElementById('pmAlertModalSub');
    var body = document.getElementById('pmAlertModalBody');
    var cb = document.getElementById('pmAlertIncludeResolvedCb');
    if (!body || !titleEl || !subEl) return;
    if (cb) cb.checked = !!modalState_.includeResolved;

    var alerts = [];
    var showJump = false;
    if (modalState_.mode === 'variety') {
      alerts = getVarietyAlerts(modalState_.crop, modalState_.variety, { includeResolved: modalState_.includeResolved });
      titleEl.textContent = '🏷️ 品種アラート：' + (modalState_.variety || '');
      subEl.textContent = (modalState_.crop ? (modalState_.crop + ' ／ ') : '') + '該当 ' + alerts.length + '件';
      showJump = true;
    } else if (modalState_.mode === 'cropVarieties') {
      alerts = getVarietyAlertsByCrop(modalState_.crop, { includeResolved: modalState_.includeResolved });
      titleEl.textContent = '🏷️ 品種問題アラート一覧' + (modalState_.crop ? ('（' + modalState_.crop + '）') : '');
      subEl.textContent = '栽培計画の品種選びに注意が必要な報告 ' + alerts.length + '件';
      showJump = true;
    } else if (modalState_.mode === 'field') {
      alerts = getFieldAlerts(modalState_.fieldId, modalState_.fieldName, { includeResolved: modalState_.includeResolved });
      titleEl.textContent = '🗺️ 圃場アラート：' + (modalState_.fieldName || modalState_.fieldId || '');
      subEl.textContent = '圃場選定時の参考情報 ' + alerts.length + '件';
    } else if (modalState_.mode === 'allFields') {
      var fmap = getAlertedFieldMap({ includeResolved: modalState_.includeResolved });
      Object.keys(fmap).forEach(function (k) { alerts = alerts.concat(fmap[k].alerts); });
      alerts = sortAlerts_(alerts);
      titleEl.textContent = '🗺️ 問題アラートのある圃場一覧';
      subEl.textContent = Object.keys(fmap).length + '圃場 ／ ' + alerts.length + '件';
      showJump = true;
    }

    if (head) {
      var maxSev = getMaxSeverity(alerts.filter(function (a) { return a.alertActive !== false; }));
      head.style.background = maxSev === 'high' ? '#C62828' : (alerts.length ? '#EF6C00' : '#546E7A');
    }

    if (!alerts.length) {
      body.innerHTML = '<div style="text-align:center;color:#78909C;padding:28px 12px;font-size:13px;">' +
        (modalState_.includeResolved ? '該当する問題報告はありません。' : '有効なアラートはありません。') +
        '</div>';
      return;
    }
    body.innerHTML = alerts.map(function (r) { return buildReportCardHtml_(r, showJump); }).join('');
  }

  function openVarietyModal(crop, variety) {
    var el = ensureAlertModalDom_();
    modalState_ = { mode: 'variety', crop: crop || '', variety: variety || '', fieldId: '', fieldName: '', includeResolved: false };
    renderAlertModalBody_();
    el.style.display = 'flex';
  }

  function openCropVarietyAlertsModal(crop) {
    var el = ensureAlertModalDom_();
    modalState_ = { mode: 'cropVarieties', crop: crop || '', variety: '', fieldId: '', fieldName: '', includeResolved: false };
    renderAlertModalBody_();
    el.style.display = 'flex';
  }

  function openFieldModal(fieldId, fieldName) {
    var el = ensureAlertModalDom_();
    modalState_ = { mode: 'field', crop: '', variety: '', fieldId: baseFieldId_(fieldId), fieldName: fieldName || '', includeResolved: false };
    renderAlertModalBody_();
    el.style.display = 'flex';
  }

  function openFieldAlertsListModal() {
    var el = ensureAlertModalDom_();
    modalState_ = { mode: 'allFields', crop: '', variety: '', fieldId: '', fieldName: '', includeResolved: false };
    renderAlertModalBody_();
    el.style.display = 'flex';
  }

  function jumpToField(fieldId) {
    var fid = baseFieldId_(fieldId);
    var p = global.loadedPolygons && global.loadedPolygons[fid];
    if (!p || !global.map || !Array.isArray(p.coords) || !p.coords.length) return;
    closeAlertModal();
    try {
      var bounds = new google.maps.LatLngBounds();
      p.coords.forEach(function (pt) { bounds.extend(pt); });
      global.map.fitBounds(bounds);
    } catch (e) {}
  }

  async function toggleReportAlert(reportId, nextActive) {
    if (!reportId || typeof global.callGAS !== 'function') return;
    var note = '';
    if (!nextActive) {
      var ans = prompt('解消メモがあれば入力してください（任意・空欄OK）');
      if (ans === null) return;
      note = String(ans || '').trim();
    }
    try {
      var res = await global.callGAS('updateProblemReportAlert', {
        id: reportId,
        alertActive: !!nextActive,
        resolveNote: note,
        userName: getCurrentUserName_()
      }, 1, { timeoutMs: 20000 });
      if (res && res.report) {
        upsertLocalReport(res.report);
      } else {
        await refreshFromServer();
      }
      renderAlertModalBody_();
    } catch (e) {
      alert('更新に失敗しました: ' + ((e && e.message) || e));
    }
  }

  // ---- クイック問題報告モーダル（schedule.html / 栽培計画から） ----
  var qrState_ = { reportType: 'field', severity: 'warn', fieldId: '', fieldName: '' };

  function buildCategoryOptionsHtml_(reportType) {
    var html = '<option value="">分類を選択...</option>';
    if (reportType === 'field') {
      FIELD_CATEGORY_PRESETS.forEach(function (c) { html += '<option value="' + esc(c) + '">' + esc(c) + '</option>'; });
    } else if (reportType === 'variety') {
      VARIETY_CATEGORY_PRESETS.forEach(function (c) { html += '<option value="' + esc(c) + '">' + esc(c) + '</option>'; });
    } else if (reportType === 'both') {
      html += '<optgroup label="圃場の問題">';
      FIELD_CATEGORY_PRESETS.forEach(function (c) { html += '<option value="' + esc(c) + '">' + esc(c) + '</option>'; });
      html += '</optgroup><optgroup label="品種の問題">';
      VARIETY_CATEGORY_PRESETS.forEach(function (c) { html += '<option value="' + esc(c) + '">' + esc(c) + '</option>'; });
      html += '</optgroup>';
    }
    html += '<option value="その他">その他（自由記述）</option>';
    return html;
  }

  function populateQuickReportVarieties_(cropName, presetVariety) {
    var vSel = document.getElementById('pmQrVarietySelect');
    var vInp = document.getElementById('pmQrVarietyInput');
    if (!vSel) return;
    var crop = String(cropName || '').trim();
    var list = [];
    if (global.cpMasterData && global.cpMasterData.crops && Array.isArray(global.cpMasterData.crops[crop])) {
      global.cpMasterData.crops[crop].forEach(function (v) { if (v && list.indexOf(v) < 0) list.push(v); });
    }
    if (varietyOptionsCache_ && varietyOptionsCache_.varietiesByCrop && Array.isArray(varietyOptionsCache_.varietiesByCrop[crop])) {
      varietyOptionsCache_.varietiesByCrop[crop].forEach(function (v) { if (v && list.indexOf(v) < 0) list.push(v); });
    }
    list.sort(function (a, b) { return a.localeCompare(b, 'ja'); });
    var html = '<option value="">登録済み品種から選択...</option>';
    list.forEach(function (v) {
      html += '<option value="' + esc(v) + '">' + esc(v) + '</option>';
    });
    html += '<option value="__manual__">＋ 手入力する</option>';
    vSel.innerHTML = html;
    if (presetVariety) {
      if (list.indexOf(presetVariety) >= 0) {
        vSel.value = presetVariety;
        if (vInp) vInp.value = presetVariety;
      } else {
        vSel.value = '__manual__';
        if (vInp) vInp.value = presetVariety;
      }
    }
  }

  function populateQuickReportCrops_(presetCrop, presetVariety) {
    var cSel = document.getElementById('pmQrCropSelect');
    if (!cSel) return;
    var set = {};
    var add = function (c) { var s = String(c || '').trim(); if (s) set[s] = true; };
    if (presetCrop) add(presetCrop);
    if (Array.isArray(global.pdlCrops)) global.pdlCrops.forEach(add);
    if (global.cpMasterData && global.cpMasterData.crops) {
      Object.keys(global.cpMasterData.crops).forEach(add);
    }
    if (varietyOptionsCache_ && Array.isArray(varietyOptionsCache_.crops)) {
      varietyOptionsCache_.crops.forEach(add);
    }
    var crops = Object.keys(set).sort(function (a, b) { return a.localeCompare(b, 'ja'); });
    var html = '<option value="">作物を選択（任意）</option>';
    crops.forEach(function (c) { html += '<option value="' + esc(c) + '">' + esc(c) + '</option>'; });
    cSel.innerHTML = html;
    if (presetCrop && set[presetCrop]) cSel.value = presetCrop;
    populateQuickReportVarieties_(cSel.value || presetCrop, presetVariety);
  }

  function populateQuickReportFields_(presetFieldId) {
    var fSel = document.getElementById('pmQrFieldSelect');
    if (!fSel) return;
    var polys = global.loadedPolygons || {};
    var fields = Object.keys(polys).map(function (id) { return polys[id]; })
      .filter(function (p) { return p && !p.isMarker; })
      .sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || ''), 'ja'); });
    var html = '<option value="">圃場を選択...</option>';
    fields.forEach(function (p) {
      var fid = String(p.id || '');
      html += '<option value="' + esc(fid) + '">' + esc(p.name || fid) + '</option>';
    });
    fSel.innerHTML = html;
    if (presetFieldId) fSel.value = baseFieldId_(presetFieldId);
  }

  function syncQuickReportTypeUi_() {
    var t = qrState_.reportType;
    document.querySelectorAll('.pm-qr-type-btn').forEach(function (btn) {
      var active = btn.getAttribute('data-type') === t;
      btn.style.background = active ? '#D32F2F' : '#fff';
      btn.style.color = active ? '#fff' : '#37474F';
      btn.style.borderColor = active ? '#B71C1C' : '#CFD8DC';
      btn.style.fontWeight = 'bold';
    });
    var cvWrap = document.getElementById('pmQrVarietyWrap');
    if (cvWrap) cvWrap.style.display = (t === 'variety' || t === 'both') ? 'block' : 'none';
    var fWrap = document.getElementById('pmQrFieldWrap');
    if (fWrap) fWrap.style.display = (t === 'field' || t === 'both' || t === 'other') ? 'block' : 'none';
    var catSel = document.getElementById('pmQrCategorySelect');
    if (catSel) catSel.innerHTML = buildCategoryOptionsHtml_(t);
  }

  function syncQuickReportSevUi_() {
    var sev = qrState_.severity;
    document.querySelectorAll('.pm-qr-sev-btn').forEach(function (btn) {
      var v = btn.getAttribute('data-sev');
      var active = v === sev;
      if (v === 'high') {
        btn.style.background = active ? '#C62828' : '#fff';
        btn.style.color = active ? '#fff' : '#C62828';
        btn.style.borderColor = active ? '#B71C1C' : '#EF9A9A';
      } else {
        btn.style.background = active ? '#EF6C00' : '#fff';
        btn.style.color = active ? '#fff' : '#E65100';
        btn.style.borderColor = active ? '#E65100' : '#FFCC80';
      }
    });
  }

  function openQuickReportModal(opts) {
    opts = opts || {};
    var existing = document.getElementById('pmQuickReportModal');
    if (!existing) {
      existing = document.createElement('div');
      existing.id = 'pmQuickReportModal';
      existing.style.cssText = 'display:none;position:fixed;inset:0;z-index:10095;background:rgba(0,0,0,0.65);align-items:center;justify-content:center;padding:12px;box-sizing:border-box;';
      existing.onclick = function (e) { if (e.target === existing) existing.style.display = 'none'; };
      existing.innerHTML =
        '<div style="background:#fff;width:100%;max-width:480px;max-height:90vh;border-radius:12px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 12px 36px rgba(0,0,0,0.35);font-family:sans-serif;" onclick="event.stopPropagation()">' +
        '  <div style="padding:12px 16px;background:#D32F2F;color:#fff;display:flex;align-items:center;justify-content:space-between;">' +
        '    <div style="font-size:15px;font-weight:bold;">⚠️ 圃場・品種の問題を報告</div>' +
        '    <button type="button" id="pmQrCloseBtn" style="background:rgba(255,255,255,0.2);color:#fff;border:none;border-radius:6px;padding:4px 10px;font-size:18px;font-weight:bold;cursor:pointer;line-height:1;">×</button>' +
        '  </div>' +
        '  <div style="flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;">' +
        '    <div>' +
        '      <div style="font-size:12px;font-weight:bold;color:#37474F;margin-bottom:5px;">報告の対象</div>' +
        '      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
        '        <button type="button" class="pm-qr-type-btn" data-type="field" style="padding:8px;border:1px solid #CFD8DC;border-radius:8px;font-size:12px;cursor:pointer;">🗺️ 圃場の問題</button>' +
        '        <button type="button" class="pm-qr-type-btn" data-type="variety" style="padding:8px;border:1px solid #CFD8DC;border-radius:8px;font-size:12px;cursor:pointer;">🏷️ 品種の問題</button>' +
        '        <button type="button" class="pm-qr-type-btn" data-type="both" style="padding:8px;border:1px solid #CFD8DC;border-radius:8px;font-size:12px;cursor:pointer;">🗺️＋🏷️ 圃場と品種</button>' +
        '        <button type="button" class="pm-qr-type-btn" data-type="other" style="padding:8px;border:1px solid #CFD8DC;border-radius:8px;font-size:12px;cursor:pointer;">🔧 その他・設備</button>' +
        '      </div>' +
        '    </div>' +
        '    <div id="pmQrFieldWrap">' +
        '      <label style="font-size:12px;font-weight:bold;color:#37474F;display:block;margin-bottom:4px;">🗺️ 対象圃場</label>' +
        '      <select id="pmQrFieldSelect" style="width:100%;padding:8px;border:1px solid #ccc;border-radius:6px;font-size:13px;box-sizing:border-box;"></select>' +
        '    </div>' +
        '    <div id="pmQrVarietyWrap" style="display:none;background:#FFF8E1;border:1px solid #FFE082;border-radius:8px;padding:10px;">' +
        '      <label style="font-size:12px;font-weight:bold;color:#E65100;display:block;margin-bottom:4px;">🌱 作物</label>' +
        '      <select id="pmQrCropSelect" style="width:100%;padding:8px;border:1px solid #ccc;border-radius:6px;font-size:13px;box-sizing:border-box;margin-bottom:8px;background:#fff;"></select>' +
        '      <label style="font-size:12px;font-weight:bold;color:#E65100;display:block;margin-bottom:4px;">🏷️ 品種（必須）</label>' +
        '      <select id="pmQrVarietySelect" style="width:100%;padding:8px;border:1px solid #ccc;border-radius:6px;font-size:13px;box-sizing:border-box;margin-bottom:6px;background:#fff;"></select>' +
        '      <input type="text" id="pmQrVarietyInput" placeholder="品種名（直接入力も可）" style="width:100%;padding:8px;border:1px solid #ccc;border-radius:6px;font-size:13px;box-sizing:border-box;">' +
        '    </div>' +
        '    <div>' +
        '      <div style="font-size:12px;font-weight:bold;color:#37474F;margin-bottom:5px;">重要度</div>' +
        '      <div style="display:flex;gap:8px;">' +
        '        <button type="button" class="pm-qr-sev-btn" data-sev="warn" style="flex:1;padding:8px;border:1px solid #FFCC80;border-radius:8px;font-size:12px;font-weight:bold;cursor:pointer;">⚠️ 注意（参考）</button>' +
        '        <button type="button" class="pm-qr-sev-btn" data-sev="high" style="flex:1;padding:8px;border:1px solid #EF9A9A;border-radius:8px;font-size:12px;font-weight:bold;cursor:pointer;">🚨 重大（要対策）</button>' +
        '      </div>' +
        '    </div>' +
        '    <div>' +
        '      <label style="font-size:12px;font-weight:bold;color:#37474F;display:block;margin-bottom:4px;">📝 問題の分類</label>' +
        '      <select id="pmQrCategorySelect" style="width:100%;padding:8px;border:1px solid #ccc;border-radius:6px;font-size:13px;box-sizing:border-box;"></select>' +
        '    </div>' +
        '    <div>' +
        '      <label style="font-size:12px;font-weight:bold;color:#37474F;display:block;margin-bottom:4px;">詳細メモ</label>' +
        '      <textarea id="pmQrDetailInput" rows="3" placeholder="発生状況や次回計画で気をつけたい点など" style="width:100%;padding:8px;border:1px solid #ccc;border-radius:6px;font-size:13px;box-sizing:border-box;resize:vertical;"></textarea>' +
        '    </div>' +
        '  </div>' +
        '  <div style="padding:10px 14px;border-top:1px solid #e0e0e0;display:flex;gap:8px;">' +
        '    <button type="button" id="pmQrSubmitBtn" style="flex:2;padding:11px;background:#D32F2F;color:#fff;border:none;border-radius:8px;font-size:14px;font-weight:bold;cursor:pointer;">報告を送信</button>' +
        '    <button type="button" id="pmQrCancelBtn" style="flex:1;padding:11px;background:#CFD8DC;color:#263238;border:none;border-radius:8px;font-size:13px;font-weight:bold;cursor:pointer;">キャンセル</button>' +
        '  </div>' +
        '</div>';
      document.body.appendChild(existing);

      document.getElementById('pmQrCloseBtn').onclick = function () { existing.style.display = 'none'; };
      document.getElementById('pmQrCancelBtn').onclick = function () { existing.style.display = 'none'; };
      existing.querySelectorAll('.pm-qr-type-btn').forEach(function (btn) {
        btn.onclick = function () {
          qrState_.reportType = btn.getAttribute('data-type') || 'field';
          syncQuickReportTypeUi_();
        };
      });
      existing.querySelectorAll('.pm-qr-sev-btn').forEach(function (btn) {
        btn.onclick = function () {
          qrState_.severity = btn.getAttribute('data-sev') || 'warn';
          syncQuickReportSevUi_();
        };
      });
      document.getElementById('pmQrCropSelect').onchange = function () {
        populateQuickReportVarieties_(this.value, '');
      };
      document.getElementById('pmQrVarietySelect').onchange = function () {
        var inp = document.getElementById('pmQrVarietyInput');
        if (!inp) return;
        if (this.value && this.value !== '__manual__') inp.value = this.value;
        else if (this.value === '__manual__') { inp.value = ''; inp.focus(); }
      };
      document.getElementById('pmQrSubmitBtn').onclick = submitQuickReport_;
    }

    qrState_ = {
      reportType: opts.reportType || (opts.varietyName ? 'variety' : 'field'),
      severity: opts.severity === 'high' ? 'high' : 'warn',
      fieldId: baseFieldId_(opts.fieldId),
      fieldName: String(opts.fieldName || '')
    };
    populateQuickReportFields_(qrState_.fieldId);
    populateQuickReportCrops_(opts.cropName || '', opts.varietyName || '');
    document.getElementById('pmQrDetailInput').value = '';
    syncQuickReportTypeUi_();
    syncQuickReportSevUi_();
    existing.style.display = 'flex';

    fetchVarietyOptions_(false).then(function () {
      var cSel = document.getElementById('pmQrCropSelect');
      var vInp = document.getElementById('pmQrVarietyInput');
      populateQuickReportCrops_((cSel && cSel.value) || opts.cropName || '', (vInp && vInp.value) || opts.varietyName || '');
    });
  }

  async function submitQuickReport_() {
    var modal = document.getElementById('pmQuickReportModal');
    var btn = document.getElementById('pmQrSubmitBtn');
    var rt = qrState_.reportType;
    var fSel = document.getElementById('pmQrFieldSelect');
    var fid = (fSel && fSel.value) ? fSel.value : '';
    var poly = fid && global.loadedPolygons ? global.loadedPolygons[fid] : null;
    var fName = poly ? (poly.name || '') : qrState_.fieldName;
    var cropName = (document.getElementById('pmQrCropSelect') || {}).value || '';
    var vInpVal = String(((document.getElementById('pmQrVarietyInput') || {}).value) || '').trim();
    var vSelVal = String(((document.getElementById('pmQrVarietySelect') || {}).value) || '').trim();
    var varietyName = vInpVal || (vSelVal !== '__manual__' ? vSelVal : '');
    var category = String(((document.getElementById('pmQrCategorySelect') || {}).value) || '').trim();
    var detail = String(((document.getElementById('pmQrDetailInput') || {}).value) || '').trim();

    if ((rt === 'field' || rt === 'both') && !fid) {
      alert('対象圃場を選択してください。');
      return;
    }
    if ((rt === 'variety' || rt === 'both') && !varietyName) {
      alert('品種名を選択または入力してください。');
      return;
    }
    if (!category && !detail) {
      alert('問題の分類を選択するか、詳細を入力してください。');
      return;
    }
    var finalText = '';
    if (category && category !== 'その他') finalText = detail ? (category + ' / ' + detail) : category;
    else {
      if (!detail) {
        alert('「その他」を選んだ場合は詳細を入力してください。');
        return;
      }
      finalText = detail;
    }

    if (btn) { btn.disabled = true; btn.textContent = '送信中...'; }
    try {
      var res = await global.callGAS('saveReport', {
        id: (rt === 'variety' && !fid) ? '' : fid,
        name: (rt === 'variety' && !fid) ? '' : fName,
        author: getCurrentUserName_() || '管理者',
        text: finalText,
        reportType: rt,
        cropName: (rt === 'variety' || rt === 'both') ? cropName : '',
        varietyName: (rt === 'variety' || rt === 'both') ? varietyName : '',
        category: category === 'その他' ? '' : category,
        detail: detail,
        severity: qrState_.severity,
        photos: []
      }, 1, { timeoutMs: 25000 });
      if (res && res.report) {
        upsertLocalReport(res.report);
      } else {
        await refreshFromServer();
      }
      if (modal) modal.style.display = 'none';
      var detailModal = document.getElementById('pmAlertDetailModal');
      if (detailModal && detailModal.style.display === 'flex') renderAlertModalBody_();
      if (typeof global.customAlert === 'function') global.customAlert('問題を報告しました。栽培計画に目印として表示されます！');
      else alert('問題を報告しました。栽培計画に目印として表示されます！');
    } catch (e) {
      alert('送信に失敗しました: ' + ((e && e.message) || e));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '報告を送信'; }
    }
  }

  // ---- 地図上の圃場アラート強調・チカチカ点滅 ----
  var blinkEntries_ = [];
  var blinkTimer_ = null;
  var blinkPhaseOn_ = true;
  var blinkShouldPause_ = null;
  var blinkIntervalMs_ = 450;
  var blinkVisBound_ = false;

  function ensureBlinkStyles_() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById('pmFieldAlertBlinkStyle')) return;
    var st = document.createElement('style');
    st.id = 'pmFieldAlertBlinkStyle';
    st.textContent =
      '@keyframes pmAlertLegendBlink {' +
      '  0%, 49% { background: #FF1744; border-color: #FFEB3B; box-shadow: 0 0 6px rgba(255,23,68,0.85); }' +
      '  50%, 100% { background: #FFCDD2; border-color: #D32F2F; box-shadow: none; }' +
      '}' +
      '.pm-alert-blink-swatch {' +
      '  display: inline-block; width: 12px; height: 12px; border-radius: 50%;' +
      '  border: 2px solid #FFEB3B; box-sizing: border-box; flex-shrink: 0;' +
      '  background: #FF1744; animation: pmAlertLegendBlink 0.9s steps(1, end) infinite;' +
      '}';
    document.head.appendChild(st);
  }

  function findBlinkEntryByPoly_(poly) {
    for (var i = 0; i < blinkEntries_.length; i++) {
      if (blinkEntries_[i] && blinkEntries_[i].polygon === poly) return blinkEntries_[i];
    }
    return null;
  }

  function readPolygonStyle_(poly) {
    if (!poly || typeof poly.get !== 'function') return null;
    try {
      var fillColor = poly.get('fillColor');
      var fillOpacity = poly.get('fillOpacity');
      var strokeColor = poly.get('strokeColor');
      var strokeOpacity = poly.get('strokeOpacity');
      var strokeWeight = poly.get('strokeWeight');
      var zIndex = poly.get('zIndex');
      return {
        fillColor: fillColor != null ? fillColor : '#4CAF50',
        fillOpacity: fillOpacity != null ? fillOpacity : 0.4,
        strokeColor: strokeColor != null ? strokeColor : (fillColor != null ? fillColor : '#4CAF50'),
        strokeOpacity: strokeOpacity != null ? strokeOpacity : 1,
        strokeWeight: strokeWeight != null ? strokeWeight : 2,
        zIndex: zIndex != null ? zIndex : 1
      };
    } catch (e) {
      return null;
    }
  }

  function buildBlinkStyles_(severity, baseStyle, keepBaseOnOff) {
    var base = baseStyle || {};
    if (severity === 'high') {
      return {
        onStyle: {
          fillColor: '#FF1744',
          fillOpacity: 0.78,
          strokeColor: '#FFEB3B',
          strokeOpacity: 1,
          strokeWeight: 5,
          zIndex: 45
        },
        offStyle: {
          fillColor: (keepBaseOnOff && base.fillColor) ? base.fillColor : '#FF5252',
          fillOpacity: keepBaseOnOff ? 0.20 : 0.16,
          strokeColor: '#D32F2F',
          strokeOpacity: 0.75,
          strokeWeight: 2.5,
          zIndex: 45
        }
      };
    }
    return {
      onStyle: {
        fillColor: '#FF9100',
        fillOpacity: 0.72,
        strokeColor: '#FFEB3B',
        strokeOpacity: 1,
        strokeWeight: 4.5,
        zIndex: 40
      },
      offStyle: {
        fillColor: (keepBaseOnOff && base.fillColor) ? base.fillColor : '#FFA726',
        fillOpacity: keepBaseOnOff ? 0.20 : 0.16,
        strokeColor: '#EF6C00',
        strokeOpacity: 0.75,
        strokeWeight: 2,
        zIndex: 40
      }
    };
  }

  function restoreEntryBaseStyle_(entry) {
    if (!entry || !entry.polygon || !entry.baseStyle) return;
    try {
      if (typeof entry.polygon.getMap === 'function' && !entry.polygon.getMap()) return;
      if (typeof entry.polygon.setOptions === 'function') {
        entry.polygon.setOptions(entry.baseStyle);
      }
    } catch (e) {}
  }

  function applyBlinkFrame_(phaseOn) {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (typeof blinkShouldPause_ === 'function' && blinkShouldPause_()) return;
    for (var i = 0; i < blinkEntries_.length; i++) {
      var entry = blinkEntries_[i];
      if (!entry || !entry.polygon) continue;
      try {
        if (typeof entry.polygon.getMap === 'function' && !entry.polygon.getMap()) continue;
        if (typeof entry.polygon.getVisible === 'function' && entry.polygon.getVisible() === false) continue;
        if (typeof entry.polygon.setOptions === 'function') {
          entry.polygon.setOptions(phaseOn ? entry.onStyle : entry.offStyle);
        }
      } catch (e) {}
    }
  }

  function bindBlinkVisibilityOnce_() {
    if (blinkVisBound_ || typeof document === 'undefined' || !document.addEventListener) return;
    blinkVisBound_ = true;
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && blinkEntries_.length > 0) {
        applyBlinkFrame_(blinkPhaseOn_);
      }
    });
  }

  function stopFieldBlinkOnMap(opts) {
    opts = opts || {};
    if (blinkTimer_ !== null) {
      clearInterval(blinkTimer_);
      blinkTimer_ = null;
    }
    if (opts.restore !== false) {
      for (var i = 0; i < blinkEntries_.length; i++) {
        restoreEntryBaseStyle_(blinkEntries_[i]);
      }
    }
    blinkEntries_ = [];
  }

  function syncFieldBlinkOnMap(opts) {
    opts = opts || {};
    var polygons = opts.polygons || global.loadedPolygons || {};
    var skipIds = opts.skipIds || {};
    var extraSeverityById = opts.extraSeverityById || {};
    var keepBaseOnOff = opts.keepBaseOnOff !== false;
    var prevEntries = blinkEntries_;
    var nextEntries = [];
    var nextPolys = [];

    Object.keys(polygons).forEach(function (pid) {
      var p = polygons[pid];
      if (!p || p.isMarker || !p.polygon) return;
      var sid = String(p.id != null ? p.id : pid);
      var keyPid = String(pid);
      if (skipIds[sid] || skipIds[keyPid]) return;

      var alerts = getFieldAlerts(sid, p.name);
      var sev = alerts.length ? getMaxSeverity(alerts) : '';
      var extraSev = extraSeverityById[sid] || extraSeverityById[keyPid] || '';
      var finalSev = (sev === 'high' || extraSev === 'high') ? 'high' : ((sev || extraSev) ? 'warn' : '');
      if (!finalSev) return;

      var prevEntry = findBlinkEntryByPoly_(p.polygon);
      var baseStyle = (typeof opts.getBaseStyle === 'function' ? opts.getBaseStyle(p) : null) ||
        (prevEntry && prevEntry.baseStyle) ||
        readPolygonStyle_(p.polygon);
      var styles = buildBlinkStyles_(finalSev, baseStyle, keepBaseOnOff);
      nextEntries.push({
        id: sid,
        polygon: p.polygon,
        severity: finalSev,
        baseStyle: baseStyle,
        onStyle: styles.onStyle,
        offStyle: styles.offStyle
      });
      nextPolys.push(p.polygon);
    });

    if (!opts.skipRestoreRemoved) {
      for (var i = 0; i < prevEntries.length; i++) {
        var oldEntry = prevEntries[i];
        if (!oldEntry || !oldEntry.polygon) continue;
        if (skipIds[oldEntry.id]) continue;
        if (nextPolys.indexOf(oldEntry.polygon) === -1) {
          restoreEntryBaseStyle_(oldEntry);
        }
      }
    }

    blinkEntries_ = nextEntries;
    blinkShouldPause_ = typeof opts.shouldPause === 'function' ? opts.shouldPause : null;
    bindBlinkVisibilityOnce_();

    if (blinkEntries_.length === 0) {
      if (blinkTimer_ !== null) {
        clearInterval(blinkTimer_);
        blinkTimer_ = null;
      }
      return 0;
    }

    ensureBlinkStyles_();
    if (blinkTimer_ === null) {
      blinkTimer_ = setInterval(function () {
        blinkPhaseOn_ = !blinkPhaseOn_;
        applyBlinkFrame_(blinkPhaseOn_);
      }, blinkIntervalMs_);
    }
    applyBlinkFrame_(blinkPhaseOn_);
    return blinkEntries_.length;
  }

  function getBlinkingFieldCount() {
    return blinkEntries_.length;
  }

  function buildFieldPopupAlertHtml(fieldId, fieldName) {
    var alerts = getFieldAlerts(fieldId, fieldName);
    if (!alerts.length) return '';
    var sev = getMaxSeverity(alerts);
    var c = badgeColors_(sev);
    var previewLines = alerts.slice(0, 2).map(function (a) {
      var aIc = a.severity === 'high' ? '🚨' : '⚠️';
      var txt = esc(a.text || a.category || '');
      var vTag = a.varietyName ? (' [' + esc(a.varietyName) + ']') : '';
      return '<div style="font-size:11px;color:#333;margin-top:2px;line-height:1.35;">' + aIc + vTag + ' ' + txt + '</div>';
    }).join('');
    return '<div style="text-align:left;background:' + c.bg + ';border:1px solid ' + c.border + ';border-radius:6px;padding:6px 8px;margin-bottom:8px;">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
      '<span style="font-size:11.5px;font-weight:bold;color:' + c.fg + ';">' + c.icon + ' 圃場の問題アラート (' + alerts.length + '件)</span>' +
      '<button type="button" onclick="window.PassionMapAlerts.openFieldModal(\'' + escJs(baseFieldId_(fieldId)) + '\',\'' + escJs(fieldName || '') + '\')" style="padding:2px 7px;background:' + c.fg + ';color:#fff;border:none;border-radius:4px;font-size:10px;font-weight:bold;cursor:pointer;white-space:nowrap;">詳細・管理</button>' +
      '</div>' +
      previewLines +
      '</div>';
  }

  function applyFieldAlertOverlaysOnMap(opts) {
    opts = opts || {};
    var polys = global.loadedPolygons || {};
    var skipIds = opts.skipIds || {};
    var baseStylesById = {};
    Object.keys(polys).forEach(function (pid) {
      var p = polys[pid];
      if (!p || p.isMarker || !p.polygon) return;
      var sid = String(p.id != null ? p.id : pid);
      if (skipIds[sid] || skipIds[String(pid)]) return;
      var alerts = getFieldAlerts(p.id, p.name);
      if (!alerts.length) return;
      var prevEntry = findBlinkEntryByPoly_(p.polygon);
      var capturedBase = (prevEntry && prevEntry.baseStyle) || readPolygonStyle_(p.polygon);
      if (capturedBase) baseStylesById[sid] = capturedBase;
      var sev = getMaxSeverity(alerts);
      var stroke = sev === 'high' ? '#D32F2F' : '#EF6C00';
      var fill = sev === 'high' ? '#EF5350' : '#FFA726';
      var icon = sev === 'high' ? '🚨' : '⚠️';
      try {
        p.polygon.setOptions({
          strokeColor: stroke,
          strokeWeight: 3.5,
          fillColor: fill,
          fillOpacity: sev === 'high' ? 0.5 : 0.42
        });
      } catch (e) {}
      if (p.marker) {
        var topTxt = shortText_(alerts[0].category || alerts[0].text || '問題あり', 10);
        try {
          p.marker.setVisible(true);
          p.marker.setLabel({
            text: icon + ' ' + (p.name || '') + (topTxt ? (' [' + topTxt + ']') : ''),
            color: '#fff',
            fontSize: '12px',
            fontWeight: 'bold',
            className: 'polygon-label'
          });
        } catch (e) {}
      }
    });
    syncFieldBlinkOnMap({
      polygons: polys,
      skipIds: skipIds,
      keepBaseOnOff: false,
      shouldPause: opts.shouldPause,
      getBaseStyle: function (p) {
        return baseStylesById[String(p && p.id)] || null;
      }
    });
  }

  function renderFieldAlertSummaryBar(el, opts) {
    if (!el) return;
    opts = opts || {};
    var fmap = getAlertedFieldMap();
    var keys = Object.keys(fmap);
    if (!keys.length) {
      el.style.display = 'none';
      el.innerHTML = '';
      return;
    }
    var highCount = keys.filter(function (k) { return fmap[k].severity === 'high'; }).length;
    var bg = highCount > 0 ? '#FFEBEE' : '#FFF3E0';
    var bd = highCount > 0 ? '#EF5350' : '#FFB74D';
    var fg = highCount > 0 ? '#B71C1C' : '#E65100';
    var icon = highCount > 0 ? '🚨' : '⚠️';
    el.style.display = 'flex';
    el.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:6px 10px;border-radius:6px;background:' + bg + ';border:1px solid ' + bd + ';color:' + fg + ';font-size:11.5px;font-weight:bold;box-sizing:border-box;';
    el.innerHTML =
      '<span>' + icon + ' 問題あり圃場: ' + keys.length + '件' + (highCount ? '（重大' + highCount + '）' : '') + '</span>' +
      '<button type="button" onclick="window.PassionMapAlerts.openFieldAlertsListModal()" style="padding:3px 9px;background:' + fg + ';color:#fff;border:none;border-radius:5px;font-size:11px;font-weight:bold;cursor:pointer;white-space:nowrap;">一覧</button>';
  }

  function renderFocusedFieldAlertBox(el, fieldId, fieldName) {
    if (!el) return;
    var alerts = getFieldAlerts(fieldId, fieldName);
    if (!alerts.length) {
      el.style.display = 'none';
      el.innerHTML = '';
      return;
    }
    var sev = getMaxSeverity(alerts);
    var c = badgeColors_(sev);
    var top = alerts.slice(0, 2).map(function (a) {
      var ic = a.severity === 'high' ? '🚨' : '⚠️';
      return '<div style="font-size:11px;line-height:1.35;color:#212121;margin-top:2px;">' + ic + ' ' + esc(shortText_(a.text || a.category, 32)) + '</div>';
    }).join('');
    el.style.display = 'block';
    el.style.cssText = 'display:block;width:100%;text-align:left;padding:7px 9px;border-radius:6px;background:' + c.bg + ';border:1px solid ' + c.border + ';box-sizing:border-box;';
    el.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
      '  <span style="font-size:11.5px;font-weight:bold;color:' + c.fg + ';">' + c.icon + ' ' + esc(fieldName || '') + ' の問題 (' + alerts.length + '件)</span>' +
      '  <button type="button" onclick="window.PassionMapAlerts.openFieldModal(\'' + escJs(baseFieldId_(fieldId)) + '\',\'' + escJs(fieldName || '') + '\')" style="padding:2px 8px;background:' + c.fg + ';color:#fff;border:none;border-radius:4px;font-size:10.5px;font-weight:bold;cursor:pointer;white-space:nowrap;">詳細</button>' +
      '</div>' + top;
  }

  global.PassionMapAlerts = {
    FIELD_CATEGORY_PRESETS: FIELD_CATEGORY_PRESETS,
    VARIETY_CATEGORY_PRESETS: VARIETY_CATEGORY_PRESETS,
    normKey: normKey_,
    baseFieldId: baseFieldId_,
    setReports: setReports,
    getReports: getReports,
    upsertLocalReport: upsertLocalReport,
    refreshFromServer: refreshFromServer,
    registerRefreshCallback: registerRefreshCallback,
    getVarietyAlerts: getVarietyAlerts,
    getVarietyAlertsByCrop: getVarietyAlertsByCrop,
    getFieldAlerts: getFieldAlerts,
    getAlertedFieldMap: getAlertedFieldMap,
    getMaxSeverity: getMaxSeverity,
    buildVarietyBadgeHtml: buildVarietyBadgeHtml,
    createVarietyBadgeEl: createVarietyBadgeEl,
    buildFieldBadgeHtml: buildFieldBadgeHtml,
    openVarietyModal: openVarietyModal,
    openCropVarietyAlertsModal: openCropVarietyAlertsModal,
    openFieldModal: openFieldModal,
    openFieldAlertsListModal: openFieldAlertsListModal,
    openQuickReportModal: openQuickReportModal,
    closeAlertModal: closeAlertModal,
    toggleReportAlert: toggleReportAlert,
    jumpToField: jumpToField,
    openPhotoZoom: openPhotoZoom_,
    applyFieldAlertOverlaysOnMap: applyFieldAlertOverlaysOnMap,
    syncFieldBlinkOnMap: syncFieldBlinkOnMap,
    stopFieldBlinkOnMap: stopFieldBlinkOnMap,
    getBlinkingFieldCount: getBlinkingFieldCount,
    buildFieldPopupAlertHtml: buildFieldPopupAlertHtml,
    renderFieldAlertSummaryBar: renderFieldAlertSummaryBar,
    renderFocusedFieldAlertBox: renderFocusedFieldAlertBox
  };
})(window);
