/**
 * 収穫・出荷 人員計画＆学習エンジン UI（harvest-shipping-planner.js）
 * - 売り先別の出荷予定個数と現在の収穫数から、必要な収穫人数・出荷人数を算出
 * - 収穫実績（人数・個数・畑情報）と出荷実績（人数・個数・出荷先）を蓄積し、予測精度を向上
 * - 逆算シミュレーター：売り先ごとの出荷人数から「できそうな個数」を算出
 */
(function (global) {
  'use strict';

  var MODAL_ID = 'harvestShippingPlannerModal';
  var WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];

  function eng() {
    return global.PassionMapHarvestShippingEngine || null;
  }

  function jstTodayYmd() {
    var d = new Date(Date.now() + 9 * 3600000);
    return (
      d.getUTCFullYear() + '-' +
      String(d.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(d.getUTCDate()).padStart(2, '0')
    );
  }

  function addDaysYmd(ymd, delta) {
    var m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return jstTodayYmd();
    var dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (Number(delta) || 0)));
    return (
      dt.getUTCFullYear() + '-' +
      String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(dt.getUTCDate()).padStart(2, '0')
    );
  }

  function weekdayJa(ymd) {
    var m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    var dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return WEEKDAYS_JA[dt.getUTCDay()] || '';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function genId(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  function toNum(v, fallback) {
    if (v === '' || v == null) return fallback;
    var n = Number(String(v).replace(/[,，\s]/g, ''));
    return Number.isFinite(n) ? n : fallback;
  }

  function fmtNum(v, digits) {
    var n = Number(v);
    if (!Number.isFinite(n)) return '0';
    var d = digits == null ? 0 : digits;
    if (d === 0) return Math.round(n).toLocaleString('ja-JP');
    return (Math.round(n * Math.pow(10, d)) / Math.pow(10, d)).toLocaleString('ja-JP', {
      minimumFractionDigits: 0,
      maximumFractionDigits: d
    });
  }

  function myUserName() {
    try {
      return localStorage.getItem('passionMapUserName') || localStorage.getItem('pMapAdminName') || '';
    } catch (e) {
      return '';
    }
  }

  function callApi(action, params) {
    if (typeof global.callGAS !== 'function') {
      return Promise.reject(new Error('通信機能が準備できていません'));
    }
    return global.callGAS(action, params || {});
  }

  function toast(msg, isErr) {
    var old = document.getElementById('hspToast');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var el = document.createElement('div');
    el.id = 'hspToast';
    el.className = 'hsp-toast' + (isErr ? ' is-err' : '');
    el.textContent = String(msg || '');
    document.body.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, isErr ? 4200 : 2600);
  }

  function createEmptyPlan(date, cfg) {
    return {
      date: date,
      crop: '',
      workHoursPerDay: (cfg && cfg.defaultWorkHoursPerDay) || 7,
      yieldRatePct: (cfg && cfg.defaultYieldRatePct) || 100,
      currentHarvestedQty: 0,
      availableWorkers: '',
      conditionTags: [],
      harvestFields: [],
      destinations: [
        { id: genId('d'), destination: '', partnerId: '', crop: '', plannedQty: '' }
      ],
      simAssignments: {}
    };
  }

  function normalizeLoadedPlan(raw, date, cfg) {
    var base = createEmptyPlan(date, cfg);
    if (!raw || typeof raw !== 'object') return base;
    var dests = Array.isArray(raw.destinations) && raw.destinations.length
      ? raw.destinations.map(function (d, idx) {
          return {
            id: String((d && d.id) || ('d-' + idx)),
            destination: String((d && d.destination) || ''),
            partnerId: String((d && d.partnerId) || ''),
            crop: String((d && d.crop) || ''),
            plannedQty: d && d.plannedQty != null ? d.plannedQty : ''
          };
        })
      : base.destinations;
    var hFields = Array.isArray(raw.harvestFields)
      ? raw.harvestFields.map(function (f) {
          return {
            fieldId: String((f && f.fieldId) || ''),
            fieldName: String((f && f.fieldName) || ''),
            sharePct: f && f.sharePct != null ? f.sharePct : ''
          };
        })
      : [];
    return {
      date: date,
      crop: String(raw.crop || ''),
      workHoursPerDay: raw.workHoursPerDay != null ? raw.workHoursPerDay : base.workHoursPerDay,
      yieldRatePct: raw.yieldRatePct != null ? raw.yieldRatePct : base.yieldRatePct,
      currentHarvestedQty: raw.currentHarvestedQty != null ? raw.currentHarvestedQty : 0,
      availableWorkers: raw.availableWorkers != null ? raw.availableWorkers : '',
      conditionTags: Array.isArray(raw.conditionTags) ? raw.conditionTags.slice() : [],
      harvestFields: hFields,
      destinations: dests,
      simAssignments: (raw.simAssignments && typeof raw.simAssignments === 'object') ? Object.assign({}, raw.simAssignments) : {}
    };
  }

  var state = {
    open: false,
    loading: false,
    saving: false,
    dirty: false,
    date: jstTodayYmd(),
    tab: 'plan', // plan | logs | accuracy | config
    logFilter: 'all', // all | harvest | shipping
    bundle: null,
    config: null,
    plan: createEmptyPlan(jstTodayYmd(), null),
    harvestForm: null,
    shippingForm: null
  };

  function resetLogForms() {
    var hrs = (state.config && state.config.defaultWorkHoursPerDay) || 7;
    state.harvestForm = {
      id: '',
      date: state.date,
      crop: state.plan.crop || '',
      fieldId: (state.plan.harvestFields[0] && state.plan.harvestFields[0].fieldId) || '',
      fieldName: (state.plan.harvestFields[0] && state.plan.harvestFields[0].fieldName) || '',
      workers: '',
      hours: hrs,
      quantity: '',
      conditionTags: [],
      note: ''
    };
    state.shippingForm = {
      id: '',
      date: state.date,
      destination: (state.plan.destinations[0] && state.plan.destinations[0].destination) || '',
      partnerId: (state.plan.destinations[0] && state.plan.destinations[0].partnerId) || '',
      crop: state.plan.crop || '',
      workers: '',
      hours: hrs,
      quantity: '',
      note: ''
    };
  }

  function getCatalogs() {
    var b = state.bundle || {};
    return {
      fields: Array.isArray(b.fields) ? b.fields : [],
      partners: Array.isArray(b.partners) ? b.partners : []
    };
  }

  function getAllHarvestLogs() {
    var b = state.bundle || {};
    var manual = Array.isArray(b.manualHarvestLogs) ? b.manualHarvestLogs : [];
    var auto = Array.isArray(b.autoHarvestLogs) ? b.autoHarvestLogs : [];
    return manual.concat(auto);
  }

  function getAllShippingLogs() {
    var b = state.bundle || {};
    var manual = Array.isArray(b.manualShippingLogs) ? b.manualShippingLogs : [];
    var auto = Array.isArray(b.autoShippingLogs) ? b.autoShippingLogs : [];
    return manual.concat(auto);
  }

  function getAllDestinationCandidates() {
    var b = state.bundle || {};
    var out = [];
    var seen = {};
    (b.partners || []).forEach(function (p) {
      if (p && p.name && !seen[p.name]) {
        seen[p.name] = true;
        out.push(p.name);
      }
    });
    (b.masterDestinations || []).forEach(function (d) {
      if (d && !seen[d]) {
        seen[d] = true;
        out.push(d);
      }
    });
    return out;
  }

  function ensureModalDom() {
    var el = document.getElementById(MODAL_ID);
    if (el) return el;
    el = document.createElement('div');
    el.id = MODAL_ID;
    el.className = 'hsp-modal';
    el.innerHTML =
      '<div class="hsp-dialog" role="dialog" aria-modal="true" aria-label="収穫・出荷 人員計画">' +
        '<div class="hsp-head">' +
          '<div class="hsp-head-left">' +
            '<span class="hsp-title">📊 収穫・出荷 人員計画</span>' +
            '<div class="hsp-date-bar">' +
              '<button type="button" class="hsp-head-btn" data-hsp-act="prev-day">◀</button>' +
              '<input type="date" id="hspDateInput">' +
              '<span id="hspWeekdayLabel" style="font-size:12px;font-weight:700;padding:0 4px;"></span>' +
              '<button type="button" class="hsp-head-btn" data-hsp-act="next-day">▶</button>' +
              '<button type="button" class="hsp-head-btn" data-hsp-act="today">今日</button>' +
            '</div>' +
          '</div>' +
          '<div class="hsp-head-right">' +
            '<button type="button" class="hsp-head-btn is-save" id="hspSavePlanBtn" data-hsp-act="save-plan">💾 計画を保存</button>' +
            '<button type="button" class="hsp-head-btn" data-hsp-act="reload">🔄</button>' +
            '<button type="button" class="hsp-close" data-hsp-act="close" aria-label="閉じる">×</button>' +
          '</div>' +
        '</div>' +
        '<div class="hsp-tabs" id="hspTabs">' +
          '<button type="button" class="hsp-tab active" data-hsp-tab="plan">🧮 人員計算</button>' +
          '<button type="button" class="hsp-tab" data-hsp-tab="logs">📝 実績記録</button>' +
          '<button type="button" class="hsp-tab" data-hsp-tab="accuracy">📈 学習・精度</button>' +
          '<button type="button" class="hsp-tab" data-hsp-tab="config">⚙️ 基準設定</button>' +
        '</div>' +
        '<div class="hsp-body" id="hspBody"></div>' +
      '</div>';

    document.body.appendChild(el);
    el.addEventListener('click', onModalClick);
    el.addEventListener('input', onModalInput);
    el.addEventListener('change', onModalChange);
    return el;
  }

  function confBadgeHtml(conf) {
    if (!conf) return '';
    var lv = conf.level || 'initial';
    var lbl = conf.label || '初期基準';
    var scoreTxt = lv !== 'initial' && conf.score ? (' ' + conf.score + '%') : '';
    return '<span class="hsp-badge hsp-conf-' + esc(lv) + '">精度:' + esc(lbl + scoreTxt) + '</span>';
  }

  function renderFieldAttrTags(field) {
    if (!field) return '';
    var tags = [];
    if (field.condition) tags.push(field.condition);
    if (field.location) tags.push('拠点:' + field.location);
    if (field.soilType) tags.push('土:' + field.soilType);
    if (field.areaSqm > 0) tags.push(fmtNum(field.areaSqm, 0) + '㎡');
    if (field.ridgeWidth > 0) tags.push('畝幅' + fmtNum(field.ridgeWidth, 0) + 'cm');
    if (!tags.length) return '<span class="hsp-attr-tag">属性未登録</span>';
    return tags.map(function (t) { return '<span class="hsp-attr-tag">' + esc(t) + '</span>'; }).join('');
  }

  function findFieldByIdOrName(id, name) {
    var fields = getCatalogs().fields;
    if (id) {
      var byId = fields.find(function (f) { return f.id === id || f.legacyId === id; });
      if (byId) return byId;
    }
    if (name) {
      var byName = fields.find(function (f) { return f.name === name; });
      if (byName) return byName;
    }
    return null;
  }

  function findPartnerByName(name) {
    var partners = getCatalogs().partners;
    return partners.find(function (p) { return p.name === name; }) || null;
  }

  function renderDatalists() {
    var b = state.bundle || {};
    var crops = (b.crops || []).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('');
    var dests = getAllDestinationCandidates().map(function (d) { return '<option value="' + esc(d) + '">'; }).join('');
    return '<datalist id="hspCropList">' + crops + '</datalist>' +
      '<datalist id="hspDestList">' + dests + '</datalist>';
  }

  function computeCurrentPlanResult() {
    var e = eng();
    if (!e) return null;
    return e.calculatePlan(state.plan, getAllHarvestLogs(), getAllShippingLogs(), getCatalogs(), state.config);
  }

  function computeCurrentSimulation(planRes) {
    var e = eng();
    if (!e || !planRes) return null;
    var assigns = state.plan.destinations.map(function (d) {
      var rawW = state.plan.simAssignments && state.plan.simAssignments[d.id];
      return {
        id: d.id,
        destination: d.destination,
        partnerId: d.partnerId,
        crop: d.crop || state.plan.crop || '',
        plannedQty: toNum(d.plannedQty, 0),
        workers: toNum(rawW, 0)
      };
    });
    return e.simulateShippingCapacity(assigns, getAllShippingLogs(), getCatalogs().partners, state.config, state.plan.workHoursPerDay, state.date);
  }

  function renderKpiSection(planRes) {
    if (!planRes) return '';
    var h = planRes.harvest;
    var s = planRes.shipping;
    var t = planRes.total;
    var gapCls = 'is-total';
    var gapText = '出勤予定人数を入れると過不足を表示します';
    if (t.availableWorkers > 0) {
      if (t.headcountGap >= 0) {
        gapCls = 'is-ok';
        gapText = '出勤 ' + fmtNum(t.availableWorkers, 1) + '人 → <b>+' + fmtNum(t.headcountGap, 1) + '人 余裕あり</b>';
      } else {
        gapCls = 'is-short';
        gapText = '出勤 ' + fmtNum(t.availableWorkers, 1) + '人 → <b>' + fmtNum(t.headcountGap, 1) + '人 不足</b>';
      }
      if (t.recommendedSplit) {
        gapText += '（推奨配分: 収穫' + t.recommendedSplit.harvest + '人 / 出荷' + t.recommendedSplit.shipping + '人）';
      }
    }

    return (
      '<div class="hsp-kpi-grid">' +
        '<div class="hsp-kpi-card is-harvest">' +
          '<div class="hsp-kpi-top"><span class="hsp-kpi-label">🌿 必要な収穫人数</span>' + confBadgeHtml(h.confidence) + '</div>' +
          '<div class="hsp-kpi-main">' +
            '<span class="hsp-kpi-big">' + fmtNum(h.peopleCeil, 0) + '人</span>' +
            '<span class="hsp-kpi-exact">（計算値 ' + fmtNum(h.peopleExact, 2) + '人 / ' + fmtNum(h.personHoursNeeded, 1) + '人時）</span>' +
          '</div>' +
          '<div class="hsp-kpi-sub">' +
            'あと収穫 <b>' + fmtNum(planRes.remainingHarvestNeeded, 0) + '個</b>（必要総数 ' + fmtNum(planRes.grossRequiredHarvestQty, 0) + ' − 現在 ' + fmtNum(planRes.currentHarvestedQty, 0) + '）<br>' +
            '予測ペース: <b>' + fmtNum(h.perPersonHour, 1) + '個/人・時</b>（' + fmtNum(h.perPersonDay, 0) + '個/人・日）' +
          '</div>' +
        '</div>' +
        '<div class="hsp-kpi-card is-shipping">' +
          '<div class="hsp-kpi-top"><span class="hsp-kpi-label">📦 必要な出荷人数</span>' + confBadgeHtml(s.confidence) + '</div>' +
          '<div class="hsp-kpi-main">' +
            '<span class="hsp-kpi-big">' + fmtNum(s.peopleCeil, 0) + '人</span>' +
            '<span class="hsp-kpi-exact">（計算値 ' + fmtNum(s.peopleExact, 2) + '人 / ' + fmtNum(s.personHoursNeeded, 1) + '人時）</span>' +
          '</div>' +
          '<div class="hsp-kpi-sub">' +
            '出荷予定合計 <b>' + fmtNum(planRes.totalPlannedShippingQty, 0) + '個</b>（' + s.destinations.length + '売り先）<br>' +
            '平均ペース: <b>' + fmtNum(s.avgPerPersonHour, 1) + '個/人・時</b>（' + fmtNum(s.avgPerPersonDay, 0) + '個/人・日）' +
          '</div>' +
        '</div>' +
        '<div class="hsp-kpi-card ' + gapCls + '">' +
          '<div class="hsp-kpi-top"><span class="hsp-kpi-label">👥 合計必要人数</span></div>' +
          '<div class="hsp-kpi-main">' +
            '<span class="hsp-kpi-big">' + fmtNum(t.peopleSeparateCeil, 0) + '人</span>' +
            '<span class="hsp-kpi-exact">（兼用時 ' + fmtNum(t.peopleCombinedCeil, 0) + '人 / ' + fmtNum(t.peopleExact, 2) + '人）</span>' +
          '</div>' +
          '<div class="hsp-kpi-sub">' + gapText + '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function renderPlanTab() {
    var e = eng();
    var b = state.bundle || {};
    var planRes = computeCurrentPlanResult();
    var simRes = computeCurrentSimulation(planRes);
    var fields = getCatalogs().fields;
    var tagsDef = e ? e.FIELD_CONDITION_TAGS : [];

    var noticeHtml = '';
    if (b.skippedNonPieceCount > 0) {
      noticeHtml =
        '<div class="hsp-note-banner">' +
          '<span>ℹ️ 入り数未登録のため箱/ケース単位の過去出荷記録 ' + b.skippedNonPieceCount + '件は個数計算から除外しています（出荷会計「単位・入り数」設定で自動換算されます）。</span>' +
        '</div>';
    }

    var hintHarvBtn = '';
    if (b.todayHarvestHint && b.todayHarvestHint.recommendedQty > 0) {
      hintHarvBtn =
        '<button type="button" class="hsp-chip" data-hsp-act="apply-today-harvest">' +
          '🌱 本日実績(' + fmtNum(b.todayHarvestHint.recommendedQty, 0) + '個)を反映' +
        '</button>';
    }

    var hintWorkerBtn = '';
    if (b.availableWorkersHint > 0) {
      hintWorkerBtn =
        '<button type="button" class="hsp-chip" data-hsp-act="apply-worker-hint">' +
          '👥 ' + esc(b.availableHintSource || 'シフト') + '(' + b.availableWorkersHint + '人)を反映' +
        '</button>';
    }

    var shipMstBtn = '';
    if (b.shipMasterPlanHint && b.shipMasterPlanHint.totalQty > 0) {
      shipMstBtn =
        '<button type="button" class="hsp-btn hsp-btn-sm" data-hsp-act="import-shipmst">' +
          '🚚 出荷マスタ(' + fmtNum(b.shipMasterPlanHint.totalQty, 0) + '個)を取込' +
        '</button>';
    }

    var prevCopyBtn = '';
    if (b.latestPrevPlan && b.latestPrevPlan.plan && Array.isArray(b.latestPrevPlan.plan.destinations) && b.latestPrevPlan.plan.destinations.length) {
      prevCopyBtn =
        '<button type="button" class="hsp-btn hsp-btn-sm" data-hsp-act="copy-prev-dests">' +
          '📋 直近(' + esc(b.latestPrevPlan.date.slice(5)) + ')の売り先をコピー' +
        '</button>';
    }

    var fieldOptionsHtml = function (selectedId, selectedName) {
      return '<option value="">-- 畑を選択 --</option>' + fields.map(function (f) {
        var sel = (selectedId && f.id === selectedId) || (!selectedId && selectedName && f.name === selectedName);
        var meta = [f.condition, f.location, f.soilType].filter(Boolean).join('/');
        return '<option value="' + esc(f.id) + '"' + (sel ? ' selected' : '') + '>' + esc(f.name + (meta ? '（' + meta + '）' : '')) + '</option>';
      }).join('');
    };

    var hFieldsHtml = '';
    if (!state.plan.harvestFields.length) {
      hFieldsHtml = '<div class="hsp-empty" style="padding:10px;">畑を選ぶと、その畑の実績＋属性（露地/ハウス・土質・面積・拠点）が近い畑のデータから収穫ペースを推定します。</div>';
    } else {
      hFieldsHtml = state.plan.harvestFields.map(function (hf, idx) {
        var fObj = findFieldByIdOrName(hf.fieldId, hf.fieldName);
        var bd = planRes && planRes.harvest.fields[idx];
        return (
          '<div class="hsp-field-row">' +
            '<div>' +
              '<select class="hsp-select" data-hsp-hfield="id" data-idx="' + idx + '">' + fieldOptionsHtml(hf.fieldId, hf.fieldName) + '</select>' +
              '<div class="hsp-field-attrs">' + renderFieldAttrTags(fObj) + '</div>' +
            '</div>' +
            '<div class="hsp-field">' +
              '<label>割合(%)</label>' +
              '<input type="number" class="hsp-input" min="0" max="100" step="10" placeholder="均等" data-hsp-hfield="sharePct" data-idx="' + idx + '" value="' + esc(hf.sharePct) + '">' +
            '</div>' +
            '<div style="font-size:12px;color:#334155;">' +
              (bd
                ? ('<b>' + fmtNum(bd.perPersonHour, 1) + '個/人・時</b>（' + fmtNum(bd.perPersonDay, 0) + '個/人・日） ' + confBadgeHtml(bd.confidence) +
                  '<div style="font-size:11px;color:#64748b;margin-top:2px;">' + esc(bd.basis) + '</div>')
                : '') +
            '</div>' +
            '<button type="button" class="hsp-btn hsp-btn-sm hsp-btn-danger" data-hsp-act="remove-hfield" data-idx="' + idx + '">削除</button>' +
          '</div>'
        );
      }).join('');
    }

    var tagChipsHtml = tagsDef.map(function (t) {
      var active = state.plan.conditionTags.indexOf(t.key) >= 0;
      return '<button type="button" class="hsp-chip' + (active ? ' active' : '') + '" data-hsp-act="toggle-plan-tag" data-tag="' + esc(t.key) + '">' + esc(t.label) + '</button>';
    }).join('');

    var destRowsHtml = state.plan.destinations.map(function (d, idx) {
      var r = planRes && planRes.shipping.destinations[idx];
      return (
        '<tr>' +
          '<td style="min-width:160px;">' +
            '<input type="text" class="hsp-input" list="hspDestList" placeholder="例: すきとく市 / JA" data-hsp-dest="destination" data-idx="' + idx + '" value="' + esc(d.destination) + '">' +
          '</td>' +
          '<td style="min-width:110px;">' +
            '<input type="text" class="hsp-input" list="hspCropList" placeholder="共通" data-hsp-dest="crop" data-idx="' + idx + '" value="' + esc(d.crop) + '">' +
          '</td>' +
          '<td style="width:115px;">' +
            '<input type="number" class="hsp-input hsp-num" min="0" step="1" placeholder="0" data-hsp-dest="plannedQty" data-idx="' + idx + '" value="' + esc(d.plannedQty) + '">' +
          '</td>' +
          '<td class="hsp-num">' + (r ? ('<b>' + fmtNum(r.capacityPerPerson, 0) + '</b>個/人') : '-') + '</td>' +
          '<td class="hsp-num">' + (r ? ('<b>' + fmtNum(r.peopleExact, 2) + '</b>人') : '-') + '</td>' +
          '<td>' + (r ? confBadgeHtml(r.confidence) : '') + '</td>' +
          '<td style="width:52px;"><button type="button" class="hsp-btn hsp-btn-sm hsp-btn-danger" data-hsp-act="remove-dest" data-idx="' + idx + '">×</button></td>' +
        '</tr>'
      );
    }).join('');

    var simRowsHtml = '';
    if (simRes && simRes.rows.length) {
      simRowsHtml = simRes.rows.map(function (sr, idx) {
        var dRow = state.plan.destinations[idx];
        var rawW = (dRow && state.plan.simAssignments[dRow.id] != null) ? state.plan.simAssignments[dRow.id] : '';
        var pct = sr.achievementPct != null ? sr.achievementPct : null;
        var barCls = pct == null ? '' : (pct >= 100 ? '' : (pct >= 80 ? 'is-warn' : 'is-bad'));
        return (
          '<tr>' +
            '<td><b>' + esc(sr.destination || ('売り先' + (idx + 1))) + '</b>' + (sr.crop ? ' <span style="color:#64748b;font-size:11px;">(' + esc(sr.crop) + ')</span>' : '') + '</td>' +
            '<td class="hsp-num">' + fmtNum(sr.plannedQty, 0) + '個</td>' +
            '<td style="width:100px;">' +
              '<input type="number" class="hsp-input hsp-num" min="0" step="0.5" placeholder="0" data-hsp-sim="' + esc(sr.id) + '" value="' + esc(rawW) + '">' +
            '</td>' +
            '<td class="hsp-num">' +
              '<b>' + fmtNum(sr.expectedQty, 0) + '個</b>' +
              '<div style="font-size:10px;color:#64748b;">(' + fmtNum(sr.lowQty, 0) + '〜' + fmtNum(sr.highQty, 0) + ')</div>' +
            '</td>' +
            '<td style="min-width:130px;">' +
              (pct != null
                ? ('<div style="font-size:11px;font-weight:700;margin-bottom:3px;">' + fmtNum(pct, 0) + '%（' + (sr.diffQty >= 0 ? '+' : '') + fmtNum(sr.diffQty, 0) + '個）</div>' +
                  '<div class="hsp-bar-track"><div class="hsp-bar-fill ' + barCls + '" style="width:' + Math.min(100, Math.max(0, pct)) + '%;"></div></div>')
                : '<span style="color:#94a3b8;font-size:11px;">予定未入力</span>') +
            '</td>' +
          '</tr>'
        );
      }).join('');
    }

    return (
      renderDatalists() +
      '<div id="hspKpiHost">' + renderKpiSection(planRes) + '</div>' +
      noticeHtml +
      '<div class="hsp-card">' +
        '<div class="hsp-card-head">' +
          '<div class="hsp-card-title">1. 基本条件・現在の収穫数</div>' +
          '<div class="hsp-card-actions">' + hintHarvBtn + hintWorkerBtn + '</div>' +
        '</div>' +
        '<div class="hsp-grid-4">' +
          '<div class="hsp-field">' +
            '<label>現在の収穫数（個）</label>' +
            '<input type="number" class="hsp-input hsp-num" min="0" step="1" data-hsp-plan="currentHarvestedQty" value="' + esc(state.plan.currentHarvestedQty) + '">' +
          '</div>' +
          '<div class="hsp-field">' +
            '<label>対象作物（任意・共通）</label>' +
            '<input type="text" class="hsp-input" list="hspCropList" placeholder="例: ブロッコリー" data-hsp-plan="crop" value="' + esc(state.plan.crop) + '">' +
          '</div>' +
          '<div class="hsp-field">' +
            '<label>1人あたり作業時間 (h)</label>' +
            '<input type="number" class="hsp-input hsp-num" min="1" max="16" step="0.5" data-hsp-plan="workHoursPerDay" value="' + esc(state.plan.workHoursPerDay) + '">' +
            '<div class="hsp-quick-row">' +
              [3, 4, 7, 8].map(function (hr) {
                return '<button type="button" class="hsp-chip' + (Number(state.plan.workHoursPerDay) === hr ? ' active' : '') + '" data-hsp-act="set-hours" data-val="' + hr + '">' + hr + 'h</button>';
              }).join('') +
            '</div>' +
          '</div>' +
          '<div class="hsp-field">' +
            '<label>本日の出勤予定人数（任意）</label>' +
            '<input type="number" class="hsp-input hsp-num" min="0" step="0.5" placeholder="例: 6" data-hsp-plan="availableWorkers" value="' + esc(state.plan.availableWorkers) + '">' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:12px;margin-top:10px;flex-wrap:wrap;">' +
          '<div style="display:flex;align-items:center;gap:6px;">' +
            '<label style="font-size:12px;font-weight:700;color:#475569;">出荷歩留り(%)</label>' +
            '<input type="number" class="hsp-input hsp-num" style="width:76px;" min="10" max="100" step="1" data-hsp-plan="yieldRatePct" value="' + esc(state.plan.yieldRatePct) + '">' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">' +
            '<span style="font-size:12px;font-weight:700;color:#475569;">当日の畑状態:</span>' +
            tagChipsHtml +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="hsp-card">' +
        '<div class="hsp-card-head">' +
          '<div class="hsp-card-title">2. 収穫する畑（実績＋畑属性から精度向上）</div>' +
          '<div class="hsp-card-actions">' +
            '<button type="button" class="hsp-btn hsp-btn-sm hsp-btn-primary" data-hsp-act="add-hfield">＋ 畑を追加</button>' +
          '</div>' +
        '</div>' +
        '<div class="hsp-dest-row-grid">' + hFieldsHtml + '</div>' +
        (planRes ? ('<div class="hsp-basis" id="hspHarvestBasis">算出根拠: ' + esc(planRes.harvest.basis) + '</div>') : '') +
      '</div>' +

      '<div class="hsp-card">' +
        '<div class="hsp-card-head">' +
          '<div class="hsp-card-title">3. 売り先別 出荷予定個数</div>' +
          '<div class="hsp-card-actions">' +
            shipMstBtn + prevCopyBtn +
            '<button type="button" class="hsp-btn hsp-btn-sm hsp-btn-blue" data-hsp-act="add-dest">＋ 売り先を追加</button>' +
          '</div>' +
        '</div>' +
        '<div class="hsp-table-wrap">' +
          '<table class="hsp-table">' +
            '<thead><tr>' +
              '<th>売り先（出荷先）</th>' +
              '<th>作物（任意）</th>' +
              '<th class="hsp-num">出荷予定(個)</th>' +
              '<th class="hsp-num">予測1人あたり</th>' +
              '<th class="hsp-num">必要出荷人数</th>' +
              '<th>精度</th>' +
              '<th></th>' +
            '</tr></thead>' +
            '<tbody id="hspDestTbody">' + destRowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>' +

      '<div class="hsp-card">' +
        '<div class="hsp-card-head">' +
          '<div class="hsp-card-title">4. 出荷人数から「できそうな個数」を逆算シミュレーション</div>' +
          '<div class="hsp-card-actions">' +
            '<button type="button" class="hsp-btn hsp-btn-sm" data-hsp-act="sim-fill-recommended">推奨人数を反映</button>' +
            '<button type="button" class="hsp-btn hsp-btn-sm" data-hsp-act="sim-fill-available">出勤残人数を配分</button>' +
          '</div>' +
        '</div>' +
        '<div class="hsp-table-wrap">' +
          '<table class="hsp-table">' +
            '<thead><tr>' +
              '<th>売り先</th>' +
              '<th class="hsp-num">予定(個)</th>' +
              '<th class="hsp-num">出荷人数</th>' +
              '<th class="hsp-num">できそうな個数（幅）</th>' +
              '<th>達成率 / 過不足</th>' +
            '</tr></thead>' +
            '<tbody id="hspSimTbody">' + simRowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
        (simRes ? (
          '<div class="hsp-basis" id="hspSimSummary">' +
            '合計出荷人数: <b>' + fmtNum(simRes.totals.workers, 1) + '人</b> → ' +
            'できそうな個数: <b>' + fmtNum(simRes.totals.expectedQty, 0) + '個</b>' +
            '（' + fmtNum(simRes.totals.lowQty, 0) + '〜' + fmtNum(simRes.totals.highQty, 0) + '個）' +
            (simRes.totals.achievementPct != null
              ? (' ／ 達成率 <b>' + fmtNum(simRes.totals.achievementPct, 0) + '%</b>（' + (simRes.totals.diffQty >= 0 ? '+' : '') + fmtNum(simRes.totals.diffQty, 0) + '個）')
              : '') +
          '</div>'
        ) : '') +
      '</div>'
    );
  }

  function renderLogsTab() {
    var e = eng();
    var fields = getCatalogs().fields;
    var tagsDef = e ? e.FIELD_CONDITION_TAGS : [];
    var hf = state.harvestForm || {};
    var sf = state.shippingForm || {};

    var fieldObj = findFieldByIdOrName(hf.fieldId, hf.fieldName);
    var fieldOpts = '<option value="">-- 畑を選択 --</option>' + fields.map(function (f) {
      var sel = (hf.fieldId && f.id === hf.fieldId) || (!hf.fieldId && hf.fieldName && f.name === hf.fieldName);
      return '<option value="' + esc(f.id) + '"' + (sel ? ' selected' : '') + '>' + esc(f.name) + '</option>';
    }).join('');

    var hTagChips = tagsDef.map(function (t) {
      var active = Array.isArray(hf.conditionTags) && hf.conditionTags.indexOf(t.key) >= 0;
      return '<button type="button" class="hsp-chip' + (active ? ' active' : '') + '" data-hsp-act="toggle-hf-tag" data-tag="' + esc(t.key) + '">' + esc(t.label) + '</button>';
    }).join('');

    var allItems = [];
    if (state.logFilter === 'all' || state.logFilter === 'harvest') {
      getAllHarvestLogs().forEach(function (l) {
        allItems.push({ kind: 'harvest', item: l });
      });
    }
    if (state.logFilter === 'all' || state.logFilter === 'shipping') {
      getAllShippingLogs().forEach(function (l) {
        allItems.push({ kind: 'shipping', item: l });
      });
    }
    allItems.sort(function (a, b) {
      var da = String(a.item.date || '');
      var db = String(b.item.date || '');
      if (da !== db) return da < db ? 1 : -1;
      return a.kind === 'harvest' ? -1 : 1;
    });

    var rowsHtml = allItems.length
      ? allItems.slice(0, 100).map(function (row) {
          var l = row.item;
          var isHarv = row.kind === 'harvest';
          var src = l.source || 'manual';
          var srcBadge = src === 'manual'
            ? '<span class="hsp-badge hsp-src-manual">手動</span>'
            : (src === 'slip_auto'
              ? '<span class="hsp-badge hsp-src-slip">伝票自動</span>'
              : '<span class="hsp-badge hsp-src-work">作業記録自動</span>');
          var hrs = Number(l.hours) > 0 ? Number(l.hours) : ((state.config && state.config.defaultWorkHoursPerDay) || 7);
          var ph = Number(l.personHours) > 0 ? Number(l.personHours) : (Number(l.workers) * hrs);
          var pace = ph > 0 ? (Number(l.quantity) / ph) : 0;
          var targetLabel = isHarv ? (l.fieldName || '（畑未指定）') : (l.destination || '（売り先未指定）');
          var actBtns = src === 'manual'
            ? ('<button type="button" class="hsp-btn hsp-btn-sm" data-hsp-act="edit-log" data-kind="' + row.kind + '" data-id="' + esc(l.id) + '">編集</button> ' +
              '<button type="button" class="hsp-btn hsp-btn-sm hsp-btn-danger" data-hsp-act="delete-log" data-kind="' + row.kind + '" data-id="' + esc(l.id) + '" data-date="' + esc(l.date) + '">削除</button>')
            : '<span style="font-size:11px;color:#94a3b8;">自動</span>';
          return (
            '<tr>' +
              '<td>' + esc(l.date) + '</td>' +
              '<td>' + (isHarv ? '🌿 収穫' : '📦 出荷') + '</td>' +
              '<td>' + srcBadge + '</td>' +
              '<td><b>' + esc(targetLabel) + '</b>' + (l.crop ? ' <span style="color:#64748b;font-size:11px;">/ ' + esc(l.crop) + '</span>' : '') + '</td>' +
              '<td class="hsp-num">' + fmtNum(l.workers, 1) + '人</td>' +
              '<td class="hsp-num">' + fmtNum(ph, 1) + '人時</td>' +
              '<td class="hsp-num"><b>' + fmtNum(l.quantity, 0) + '個</b></td>' +
              '<td class="hsp-num">' + fmtNum(pace, 1) + '/人時</td>' +
              '<td style="white-space:nowrap;">' + actBtns + '</td>' +
            '</tr>'
          );
        }).join('')
      : '<tr><td colspan="9" class="hsp-empty">実績データがありません。上のフォームから記録すると学習精度が上がります。</td></tr>';

    return (
      renderDatalists() +
      '<div class="hsp-card-actions" style="justify-content:flex-end;">' +
        '<button type="button" class="hsp-btn hsp-btn-sm" data-hsp-act="copy-plan-to-forms">📋 今日の計画条件をフォームに転記</button>' +
      '</div>' +
      '<div class="hsp-grid-2">' +
        '<div class="hsp-card">' +
          '<div class="hsp-card-head">' +
            '<div class="hsp-card-title">🌿 収穫実績を記録' + (hf.id ? '（編集中）' : '') + '</div>' +
            (hf.id ? '<button type="button" class="hsp-btn hsp-btn-sm" data-hsp-act="reset-hf">新規に戻る</button>' : '') +
          '</div>' +
          '<div class="hsp-grid-2">' +
            '<div class="hsp-field"><label>日付</label><input type="date" class="hsp-input" data-hsp-hf="date" value="' + esc(hf.date) + '"></div>' +
            '<div class="hsp-field"><label>作物</label><input type="text" class="hsp-input" list="hspCropList" placeholder="例: ブロッコリー" data-hsp-hf="crop" value="' + esc(hf.crop) + '"></div>' +
            '<div class="hsp-field" style="grid-column:1 / -1;">' +
              '<label>収穫した畑</label>' +
              '<select class="hsp-select" data-hsp-hf="fieldId">' + fieldOpts + '</select>' +
              '<div class="hsp-field-attrs">' + renderFieldAttrTags(fieldObj) + '</div>' +
            '</div>' +
            '<div class="hsp-field"><label>収穫人数</label><input type="number" class="hsp-input hsp-num" min="0.5" step="0.5" placeholder="例: 3" data-hsp-hf="workers" value="' + esc(hf.workers) + '"></div>' +
            '<div class="hsp-field"><label>1人作業時間 (h)</label><input type="number" class="hsp-input hsp-num" min="0.5" max="16" step="0.5" data-hsp-hf="hours" value="' + esc(hf.hours) + '"></div>' +
            '<div class="hsp-field"><label>収穫個数</label><input type="number" class="hsp-input hsp-num" min="1" step="1" placeholder="例: 800" data-hsp-hf="quantity" value="' + esc(hf.quantity) + '"></div>' +
            '<div class="hsp-field"><label>メモ（任意）</label><input type="text" class="hsp-input" placeholder="例: 朝露あり" data-hsp-hf="note" value="' + esc(hf.note) + '"></div>' +
          '</div>' +
          '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:8px;">' + hTagChips + '</div>' +
          '<div style="margin-top:10px;text-align:right;">' +
            '<button type="button" class="hsp-btn hsp-btn-primary" data-hsp-act="save-hf">💾 収穫実績を保存</button>' +
          '</div>' +
        '</div>' +

        '<div class="hsp-card">' +
          '<div class="hsp-card-head">' +
            '<div class="hsp-card-title">📦 出荷実績を記録' + (sf.id ? '（編集中）' : '') + '</div>' +
            (sf.id ? '<button type="button" class="hsp-btn hsp-btn-sm" data-hsp-act="reset-sf">新規に戻る</button>' : '') +
          '</div>' +
          '<div class="hsp-grid-2">' +
            '<div class="hsp-field"><label>日付</label><input type="date" class="hsp-input" data-hsp-sf="date" value="' + esc(sf.date) + '"></div>' +
            '<div class="hsp-field"><label>作物（任意）</label><input type="text" class="hsp-input" list="hspCropList" placeholder="例: ブロッコリー" data-hsp-sf="crop" value="' + esc(sf.crop) + '"></div>' +
            '<div class="hsp-field" style="grid-column:1 / -1;"><label>出荷先（売り先）</label><input type="text" class="hsp-input" list="hspDestList" placeholder="例: すきとく市 / JA" data-hsp-sf="destination" value="' + esc(sf.destination) + '"></div>' +
            '<div class="hsp-field"><label>出荷人数</label><input type="number" class="hsp-input hsp-num" min="0.5" step="0.5" placeholder="例: 2" data-hsp-sf="workers" value="' + esc(sf.workers) + '"></div>' +
            '<div class="hsp-field"><label>1人作業時間 (h)</label><input type="number" class="hsp-input hsp-num" min="0.5" max="16" step="0.5" data-hsp-sf="hours" value="' + esc(sf.hours) + '"></div>' +
            '<div class="hsp-field"><label>出荷個数</label><input type="number" class="hsp-input hsp-num" min="1" step="1" placeholder="例: 650" data-hsp-sf="quantity" value="' + esc(sf.quantity) + '"></div>' +
            '<div class="hsp-field"><label>メモ（任意）</label><input type="text" class="hsp-input" placeholder="例: ラベル貼り込み" data-hsp-sf="note" value="' + esc(sf.note) + '"></div>' +
          '</div>' +
          '<div style="margin-top:34px;text-align:right;">' +
            '<button type="button" class="hsp-btn hsp-btn-blue" data-hsp-act="save-sf">💾 出荷実績を保存</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="hsp-card">' +
        '<div class="hsp-card-head">' +
          '<div class="hsp-card-title">登録済み実績一覧（' + allItems.length + '件）</div>' +
          '<div class="hsp-card-actions">' +
            '<button type="button" class="hsp-chip' + (state.logFilter === 'all' ? ' active' : '') + '" data-hsp-act="log-filter" data-val="all">すべて</button>' +
            '<button type="button" class="hsp-chip' + (state.logFilter === 'harvest' ? ' active' : '') + '" data-hsp-act="log-filter" data-val="harvest">🌿 収穫</button>' +
            '<button type="button" class="hsp-chip' + (state.logFilter === 'shipping' ? ' active' : '') + '" data-hsp-act="log-filter" data-val="shipping">📦 出荷</button>' +
          '</div>' +
        '</div>' +
        '<div class="hsp-table-wrap">' +
          '<table class="hsp-table">' +
            '<thead><tr>' +
              '<th>日付</th><th>種別</th><th>取得元</th><th>畑 / 出荷先</th>' +
              '<th class="hsp-num">人数</th><th class="hsp-num">延べ時間</th><th class="hsp-num">個数</th><th class="hsp-num">ペース</th><th>操作</th>' +
            '</tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>'
    );
  }

  function renderAccuracySvg(trend, color) {
    if (!Array.isArray(trend) || trend.length < 2) {
      return '<div class="hsp-empty" style="padding:28px 10px;">精度推移グラフを表示するには2件以上の検証データが必要です。</div>';
    }
    var w = 460;
    var h = 130;
    var padL = 32;
    var padR = 12;
    var padT = 12;
    var padB = 22;
    var innerW = w - padL - padR;
    var innerH = h - padT - padB;
    var pts = trend.map(function (p, i) {
      var x = padL + (i / (trend.length - 1)) * innerW;
      var y = padT + (1 - Math.max(0, Math.min(100, p.accuracyPct)) / 100) * innerH;
      return x.toFixed(1) + ',' + y.toFixed(1);
    });
    var dots = trend.map(function (p, i) {
      var x = padL + (i / (trend.length - 1)) * innerW;
      var y = padT + (1 - Math.max(0, Math.min(100, p.accuracyPct)) / 100) * innerH;
      return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3" fill="' + color + '"><title>' +
        esc(p.date + ' ' + p.label + ' / 予測' + p.predictedRate + ' 実績' + p.actualRate + ' (精度' + p.accuracyPct + '%)') +
        '</title></circle>';
    }).join('');
    return (
      '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:140px;display:block;">' +
        '<line x1="' + padL + '" y1="' + padT + '" x2="' + (w - padR) + '" y2="' + padT + '" stroke="#e2e8f0" stroke-dasharray="3,3"/>' +
        '<line x1="' + padL + '" y1="' + (padT + innerH / 2) + '" x2="' + (w - padR) + '" y2="' + (padT + innerH / 2) + '" stroke="#e2e8f0" stroke-dasharray="3,3"/>' +
        '<line x1="' + padL + '" y1="' + (padT + innerH) + '" x2="' + (w - padR) + '" y2="' + (padT + innerH) + '" stroke="#cbd5e1"/>' +
        '<text x="4" y="' + (padT + 4) + '" font-size="10" fill="#64748b">100%</text>' +
        '<text x="8" y="' + (padT + innerH / 2 + 4) + '" font-size="10" fill="#64748b">50%</text>' +
        '<text x="14" y="' + (padT + innerH + 4) + '" font-size="10" fill="#64748b">0%</text>' +
        '<polyline fill="none" stroke="' + color + '" stroke-width="2.2" points="' + pts.join(' ') + '"/>' +
        dots +
        '<text x="' + padL + '" y="' + (h - 4) + '" font-size="10" fill="#64748b">' + esc(trend[0].date) + '</text>' +
        '<text x="' + (w - padR) + '" y="' + (h - 4) + '" font-size="10" fill="#64748b" text-anchor="end">' + esc(trend[trend.length - 1].date) + '</text>' +
      '</svg>'
    );
  }

  function renderAccuracyTab() {
    var e = eng();
    if (!e) return '';
    var hLogs = getAllHarvestLogs();
    var sLogs = getAllShippingLogs();
    var catalogs = getCatalogs();
    var acc = e.evaluateAccuracy(hLogs, sLogs, catalogs, state.config);

    var accCard = function (title, data, color) {
      var improveTxt = '';
      if (data.earlyAccuracyPct != null && data.recentAccuracyPct != null && data.evaluatedCount >= 4) {
        var diff = Math.round((data.recentAccuracyPct - data.earlyAccuracyPct) * 10) / 10;
        improveTxt = '初期 ' + data.earlyAccuracyPct + '% → 直近 ' + data.recentAccuracyPct + '%（' + (diff >= 0 ? '+' : '') + diff + 'pt）';
      } else {
        improveTxt = '学習データが増えると初期/直近の改善度を表示します';
      }
      return (
        '<div class="hsp-card">' +
          '<div class="hsp-card-head">' +
            '<div class="hsp-card-title">' + esc(title) + '</div>' +
            '<span class="hsp-badge hsp-conf-medium">学習 ' + data.totalRecords + '件 / 検証 ' + data.evaluatedCount + '件</span>' +
          '</div>' +
          '<div style="display:flex;align-items:baseline;gap:12px;margin-bottom:8px;flex-wrap:wrap;">' +
            '<span style="font-size:26px;font-weight:900;color:' + color + ';">' + (data.accuracyPct != null ? (data.accuracyPct + '%') : '—') + '</span>' +
            '<span style="font-size:12px;color:#475569;">' + (data.mapePct != null ? ('平均誤差 ' + data.mapePct + '%') : 'データ蓄積待ち') + ' ／ ' + esc(improveTxt) + '</span>' +
          '</div>' +
          '<div class="hsp-chart-box">' + renderAccuracySvg(data.trend, color) + '</div>' +
        '</div>'
      );
    };

    var fieldRows = catalogs.fields.slice(0, 40).map(function (f) {
      var pred = e.predictHarvestRate({
        fieldId: f.id,
        fieldName: f.name,
        crop: state.plan.crop || '',
        asOfDate: state.date,
        workHoursPerDay: state.plan.workHoursPerDay
      }, hLogs, catalogs.fields, state.config);
      return (
        '<tr>' +
          '<td><b>' + esc(f.name) + '</b></td>' +
          '<td>' + renderFieldAttrTags(f) + '</td>' +
          '<td class="hsp-num"><b>' + fmtNum(pred.perPersonHour, 1) + '</b> /時</td>' +
          '<td class="hsp-num">' + fmtNum(pred.perPersonDay, 0) + ' 個</td>' +
          '<td class="hsp-num">' + pred.confidence.exactCount + ' / 類似' + pred.confidence.similarCount + '</td>' +
          '<td>' + confBadgeHtml(pred.confidence) + '</td>' +
          '<td style="font-size:11px;color:#475569;">' + esc(pred.basis) + '</td>' +
        '</tr>'
      );
    }).join('');

    var destSet = {};
    getAllDestinationCandidates().forEach(function (d) { destSet[d] = true; });
    sLogs.forEach(function (l) { if (l.destination) destSet[l.destination] = true; });
    var destList = Object.keys(destSet).sort(function (a, b) { return a.localeCompare(b, 'ja'); });
    var destRows = destList.length
      ? destList.map(function (name) {
          var pt = findPartnerByName(name);
          var pred = e.predictShippingRate({
            destination: name,
            partnerId: pt ? pt.id : '',
            category: pt ? pt.category : '',
            crop: state.plan.crop || '',
            asOfDate: state.date,
            workHoursPerDay: state.plan.workHoursPerDay
          }, sLogs, catalogs.partners, state.config);
          return (
            '<tr>' +
              '<td><b>' + esc(name) + '</b>' + (pt && pt.category ? (' <span class="hsp-attr-tag">' + esc(pt.category) + '</span>') : '') + '</td>' +
              '<td class="hsp-num"><b>' + fmtNum(pred.perPersonHour, 1) + '</b> /時</td>' +
              '<td class="hsp-num"><b>' + fmtNum(pred.perPersonDay, 0) + '個</b> <span style="font-size:10px;color:#64748b;">(' + fmtNum(pred.lowPerPersonDay, 0) + '〜' + fmtNum(pred.highPerPersonDay, 0) + ')</span></td>' +
              '<td class="hsp-num">' + pred.confidence.destCount + '件</td>' +
              '<td>' + confBadgeHtml(pred.confidence) + '</td>' +
              '<td style="font-size:11px;color:#475569;">' + esc(pred.basis) + '</td>' +
            '</tr>'
          );
        }).join('')
      : '<tr><td colspan="6" class="hsp-empty">売り先データがまだありません。</td></tr>';

    return (
      '<div class="hsp-grid-2">' +
        accCard('🌿 収穫予測モデル精度（Walk-Forward 検証）', acc.harvest, '#16a34a') +
        accCard('📦 出荷予測モデル精度（Walk-Forward 検証）', acc.shipping, '#0284c7') +
      '</div>' +
      '<div class="hsp-card">' +
        '<div class="hsp-card-head"><div class="hsp-card-title">🌾 畑別の予測収穫ペース一覧（未収穫畑も属性類似度で推定）</div></div>' +
        '<div class="hsp-table-wrap"><table class="hsp-table">' +
          '<thead><tr><th>畑名</th><th>畑属性</th><th class="hsp-num">1人・時</th><th class="hsp-num">1人・日</th><th class="hsp-num">実績件数</th><th>精度</th><th>根拠</th></tr></thead>' +
          '<tbody>' + (fieldRows || '<tr><td colspan="7" class="hsp-empty">登録済みの畑がありません。</td></tr>') + '</tbody>' +
        '</table></div>' +
      '</div>' +
      '<div class="hsp-card">' +
        '<div class="hsp-card-head"><div class="hsp-card-title">🚚 売り先別の予測出荷ペース一覧（できそうな個数）</div></div>' +
        '<div class="hsp-table-wrap"><table class="hsp-table">' +
          '<thead><tr><th>売り先（出荷先）</th><th class="hsp-num">1人・時</th><th class="hsp-num">1人・日（幅）</th><th class="hsp-num">実績件数</th><th>精度</th><th>根拠</th></tr></thead>' +
          '<tbody>' + destRows + '</tbody>' +
        '</table></div>' +
      '</div>'
    );
  }

  function renderConfigTab() {
    var cfg = state.config || eng().DEFAULT_CONFIG;
    var hDay = Math.round(cfg.defaultHarvestPerPersonHour * cfg.defaultWorkHoursPerDay);
    var sDay = Math.round(cfg.defaultShippingPerPersonHour * cfg.defaultWorkHoursPerDay);
    return (
      '<div class="hsp-card">' +
        '<div class="hsp-card-head">' +
          '<div class="hsp-card-title">⚙️ 初期基準・学習設定</div>' +
          '<button type="button" class="hsp-btn hsp-btn-primary" data-hsp-act="save-config">💾 設定を保存</button>' +
        '</div>' +
        '<div class="hsp-grid-2">' +
          '<div class="hsp-field">' +
            '<label>標準稼働時間（時間 / 人・日）</label>' +
            '<input type="number" class="hsp-input hsp-num" min="1" max="16" step="0.5" data-hsp-cfg="defaultWorkHoursPerDay" value="' + esc(cfg.defaultWorkHoursPerDay) + '">' +
          '</div>' +
          '<div class="hsp-field">' +
            '<label>標準出荷歩留り（%）</label>' +
            '<input type="number" class="hsp-input hsp-num" min="10" max="100" step="1" data-hsp-cfg="defaultYieldRatePct" value="' + esc(cfg.defaultYieldRatePct) + '">' +
          '</div>' +
          '<div class="hsp-field">' +
            '<label>初期収穫ペース（個 / 人・時）</label>' +
            '<input type="number" class="hsp-input hsp-num" min="1" step="1" data-hsp-cfg="defaultHarvestPerPersonHour" value="' + esc(cfg.defaultHarvestPerPersonHour) + '">' +
            '<div style="font-size:11px;color:#64748b;">≒ 1人1日あたり ' + fmtNum(hDay, 0) + ' 個</div>' +
          '</div>' +
          '<div class="hsp-field">' +
            '<label>初期出荷ペース（個 / 人・時）</label>' +
            '<input type="number" class="hsp-input hsp-num" min="1" step="1" data-hsp-cfg="defaultShippingPerPersonHour" value="' + esc(cfg.defaultShippingPerPersonHour) + '">' +
            '<div style="font-size:11px;color:#64748b;">≒ 1人1日あたり ' + fmtNum(sDay, 0) + ' 個</div>' +
          '</div>' +
          '<div class="hsp-field">' +
            '<label>時間減衰の半減期（日）</label>' +
            '<input type="number" class="hsp-input hsp-num" min="7" max="365" step="1" data-hsp-cfg="halfLifeDays" value="' + esc(cfg.halfLifeDays) + '">' +
            '<div style="font-size:11px;color:#64748b;">小さいほど直近データを強く重視します（初期: 60日）</div>' +
          '</div>' +
          '<div class="hsp-field" style="justify-content:center;">' +
            '<label style="display:flex;align-items:center;gap:8px;cursor:pointer;">' +
              '<input type="checkbox" data-hsp-cfg="includeAutoRecords"' + (cfg.includeAutoRecords !== false ? ' checked' : '') + '>' +
              '<span>作業記録・出荷伝票の自動取込データを学習に含める</span>' +
            '</label>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function updateSaveBtnUi() {
    var btn = document.getElementById('hspSavePlanBtn');
    if (!btn) return;
    btn.innerHTML = '💾 計画を保存' + (state.dirty ? '<span class="hsp-dirty-dot"></span>' : '');
  }

  function renderHeaderDate() {
    var inp = document.getElementById('hspDateInput');
    var wd = document.getElementById('hspWeekdayLabel');
    if (inp && inp.value !== state.date) inp.value = state.date;
    if (wd) wd.textContent = '(' + weekdayJa(state.date) + ')';
  }

  function renderTabsActive() {
    var tabs = document.querySelectorAll('#hspTabs .hsp-tab');
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      if (t.getAttribute('data-hsp-tab') === state.tab) t.classList.add('active');
      else t.classList.remove('active');
    }
  }

  function renderBody() {
    renderHeaderDate();
    renderTabsActive();
    updateSaveBtnUi();
    var body = document.getElementById('hspBody');
    if (!body) return;
    if (state.loading) {
      body.innerHTML = '<div class="hsp-empty" style="padding:40px;">読み込み中...</div>';
      return;
    }
    if (state.tab === 'plan') body.innerHTML = renderPlanTab();
    else if (state.tab === 'logs') body.innerHTML = renderLogsTab();
    else if (state.tab === 'accuracy') body.innerHTML = renderAccuracyTab();
    else if (state.tab === 'config') body.innerHTML = renderConfigTab();
  }

  function updateLiveCalculations() {
    if (state.tab !== 'plan') return;
    var planRes = computeCurrentPlanResult();
    var simRes = computeCurrentSimulation(planRes);
    var kpiHost = document.getElementById('hspKpiHost');
    if (kpiHost) kpiHost.innerHTML = renderKpiSection(planRes);
    var basisEl = document.getElementById('hspHarvestBasis');
    if (basisEl && planRes) basisEl.textContent = '算出根拠: ' + planRes.harvest.basis;

    var destRows = document.querySelectorAll('#hspDestTbody tr');
    if (planRes && destRows.length === planRes.shipping.destinations.length) {
      for (var i = 0; i < destRows.length; i++) {
        var r = planRes.shipping.destinations[i];
        var cells = destRows[i].querySelectorAll('td');
        if (cells.length >= 6) {
          cells[3].innerHTML = '<b>' + fmtNum(r.capacityPerPerson, 0) + '</b>個/人';
          cells[4].innerHTML = '<b>' + fmtNum(r.peopleExact, 2) + '</b>人';
          cells[5].innerHTML = confBadgeHtml(r.confidence);
        }
      }
    }

    var simRows = document.querySelectorAll('#hspSimTbody tr');
    if (simRes && simRows.length === simRes.rows.length) {
      for (var j = 0; j < simRows.length; j++) {
        var sr = simRes.rows[j];
        var scells = simRows[j].querySelectorAll('td');
        if (scells.length >= 5) {
          scells[1].textContent = fmtNum(sr.plannedQty, 0) + '個';
          scells[3].innerHTML = '<b>' + fmtNum(sr.expectedQty, 0) + '個</b><div style="font-size:10px;color:#64748b;">(' + fmtNum(sr.lowQty, 0) + '〜' + fmtNum(sr.highQty, 0) + ')</div>';
          var pct = sr.achievementPct;
          var barCls = pct == null ? '' : (pct >= 100 ? '' : (pct >= 80 ? 'is-warn' : 'is-bad'));
          scells[4].innerHTML = pct != null
            ? ('<div style="font-size:11px;font-weight:700;margin-bottom:3px;">' + fmtNum(pct, 0) + '%（' + (sr.diffQty >= 0 ? '+' : '') + fmtNum(sr.diffQty, 0) + '個）</div>' +
              '<div class="hsp-bar-track"><div class="hsp-bar-fill ' + barCls + '" style="width:' + Math.min(100, Math.max(0, pct)) + '%;"></div></div>')
            : '<span style="color:#94a3b8;font-size:11px;">予定未入力</span>';
        }
      }
    }
    var simSum = document.getElementById('hspSimSummary');
    if (simSum && simRes) {
      simSum.innerHTML =
        '合計出荷人数: <b>' + fmtNum(simRes.totals.workers, 1) + '人</b> → ' +
        'できそうな個数: <b>' + fmtNum(simRes.totals.expectedQty, 0) + '個</b>' +
        '（' + fmtNum(simRes.totals.lowQty, 0) + '〜' + fmtNum(simRes.totals.highQty, 0) + '個）' +
        (simRes.totals.achievementPct != null
          ? (' ／ 達成率 <b>' + fmtNum(simRes.totals.achievementPct, 0) + '%</b>（' + (simRes.totals.diffQty >= 0 ? '+' : '') + fmtNum(simRes.totals.diffQty, 0) + '個）')
          : '');
    }
    updateSaveBtnUi();
  }

  async function loadBundle(targetDate) {
    state.loading = true;
    state.date = targetDate || state.date || jstTodayYmd();
    renderBody();
    try {
      var res = await callApi('hsp_getBundle', { date: state.date });
      state.bundle = res || {};
      var e = eng();
      state.config = e ? e.normalizeConfig(res && res.config) : (res && res.config) || {};
      state.plan = normalizeLoadedPlan(res && res.plan, state.date, state.config);
      state.dirty = false;
      if (!state.harvestForm || !state.harvestForm.id) resetLogForms();
    } catch (err) {
      toast('読み込みに失敗しました: ' + (err.message || err), true);
    } finally {
      state.loading = false;
      renderBody();
    }
  }

  async function savePlan() {
    if (state.saving) return;
    state.saving = true;
    try {
      await callApi('hsp_savePlan', {
        date: state.date,
        plan: state.plan,
        userName: myUserName()
      });
      state.dirty = false;
      updateSaveBtnUi();
      toast('計画を保存しました');
    } catch (err) {
      toast('保存失敗: ' + (err.message || err), true);
    } finally {
      state.saving = false;
    }
  }

  async function saveConfig() {
    try {
      var e = eng();
      var normalized = e ? e.normalizeConfig(state.config) : state.config;
      await callApi('hsp_saveConfig', {
        config: normalized,
        userName: myUserName()
      });
      state.config = normalized;
      toast('基準設定を保存しました');
      renderBody();
    } catch (err) {
      toast('設定保存失敗: ' + (err.message || err), true);
    }
  }

  async function saveHarvestForm() {
    var hf = state.harvestForm;
    if (!hf) return;
    var qty = toNum(hf.quantity, 0);
    var workers = toNum(hf.workers, 0);
    if (!(workers > 0)) return toast('収穫人数を入力してください', true);
    if (!(qty > 0)) return toast('収穫個数を入力してください', true);
    var fObj = findFieldByIdOrName(hf.fieldId, hf.fieldName);
    try {
      await callApi('hsp_saveHarvestLog', {
        userName: myUserName(),
        entry: {
          id: hf.id || undefined,
          date: hf.date || state.date,
          crop: hf.crop || '',
          fieldId: fObj ? fObj.id : (hf.fieldId || ''),
          fieldName: fObj ? fObj.name : (hf.fieldName || ''),
          fieldSnapshot: fObj || null,
          workers: workers,
          hours: toNum(hf.hours, state.config.defaultWorkHoursPerDay),
          quantity: qty,
          conditionTags: hf.conditionTags || [],
          note: hf.note || ''
        }
      });
      toast('収穫実績を保存しました');
      state.harvestForm = null;
      await loadBundle(state.date);
    } catch (err) {
      toast('収穫実績の保存に失敗: ' + (err.message || err), true);
    }
  }

  async function saveShippingForm() {
    var sf = state.shippingForm;
    if (!sf) return;
    var qty = toNum(sf.quantity, 0);
    var workers = toNum(sf.workers, 0);
    if (!String(sf.destination || '').trim()) return toast('出荷先（売り先）を入力してください', true);
    if (!(workers > 0)) return toast('出荷人数を入力してください', true);
    if (!(qty > 0)) return toast('出荷個数を入力してください', true);
    var pt = findPartnerByName(String(sf.destination).trim());
    try {
      await callApi('hsp_saveShippingLog', {
        userName: myUserName(),
        entry: {
          id: sf.id || undefined,
          date: sf.date || state.date,
          destination: String(sf.destination).trim(),
          partnerId: pt ? pt.id : (sf.partnerId || ''),
          category: pt ? pt.category : '',
          crop: sf.crop || '',
          workers: workers,
          hours: toNum(sf.hours, state.config.defaultWorkHoursPerDay),
          quantity: qty,
          note: sf.note || ''
        }
      });
      toast('出荷実績を保存しました');
      state.shippingForm = null;
      await loadBundle(state.date);
    } catch (err) {
      toast('出荷実績の保存に失敗: ' + (err.message || err), true);
    }
  }

  function onModalClick(ev) {
    var tabBtn = ev.target.closest('[data-hsp-tab]');
    if (tabBtn) {
      state.tab = tabBtn.getAttribute('data-hsp-tab') || 'plan';
      renderBody();
      return;
    }
    var actEl = ev.target.closest('[data-hsp-act]');
    if (!actEl) return;
    var act = actEl.getAttribute('data-hsp-act');

    if (act === 'close') {
      closePlanner();
    } else if (act === 'prev-day') {
      loadBundle(addDaysYmd(state.date, -1));
    } else if (act === 'next-day') {
      loadBundle(addDaysYmd(state.date, 1));
    } else if (act === 'today') {
      loadBundle(jstTodayYmd());
    } else if (act === 'reload') {
      loadBundle(state.date);
    } else if (act === 'save-plan') {
      savePlan();
    } else if (act === 'save-config') {
      saveConfig();
    } else if (act === 'set-hours') {
      state.plan.workHoursPerDay = toNum(actEl.getAttribute('data-val'), 7);
      state.dirty = true;
      renderBody();
    } else if (act === 'apply-today-harvest') {
      var hHint = state.bundle && state.bundle.todayHarvestHint;
      if (hHint && hHint.recommendedQty > 0) {
        state.plan.currentHarvestedQty = hHint.recommendedQty;
        state.dirty = true;
        renderBody();
        toast('本日の収穫数 ' + fmtNum(hHint.recommendedQty, 0) + '個 を反映しました');
      }
    } else if (act === 'apply-worker-hint') {
      var wHint = state.bundle && state.bundle.availableWorkersHint;
      if (wHint > 0) {
        state.plan.availableWorkers = wHint;
        state.dirty = true;
        renderBody();
        toast('出勤予定人数 ' + wHint + '人 を反映しました');
      }
    } else if (act === 'import-shipmst') {
      var sm = state.bundle && state.bundle.shipMasterPlanHint;
      if (sm && sm.totalQty > 0) {
        var existing = state.plan.destinations.find(function (d) { return d.destination === sm.destination; });
        if (existing) {
          existing.plannedQty = sm.totalQty;
        } else {
          if (state.plan.destinations.length === 1 && !state.plan.destinations[0].destination && !toNum(state.plan.destinations[0].plannedQty, 0)) {
            state.plan.destinations[0].destination = sm.destination;
            state.plan.destinations[0].plannedQty = sm.totalQty;
          } else {
            state.plan.destinations.push({ id: genId('d'), destination: sm.destination, partnerId: '', crop: '', plannedQty: sm.totalQty });
          }
        }
        state.dirty = true;
        renderBody();
        toast('出荷マスタ計画（' + fmtNum(sm.totalQty, 0) + '個）を取り込みました');
      }
    } else if (act === 'copy-prev-dests') {
      var prev = state.bundle && state.bundle.latestPrevPlan && state.bundle.latestPrevPlan.plan;
      if (prev && Array.isArray(prev.destinations)) {
        state.plan.destinations = prev.destinations.map(function (d) {
          return {
            id: genId('d'),
            destination: String(d.destination || ''),
            partnerId: String(d.partnerId || ''),
            crop: String(d.crop || ''),
            plannedQty: d.plannedQty != null ? d.plannedQty : ''
          };
        });
        state.dirty = true;
        renderBody();
        toast('直近計画の売り先をコピーしました');
      }
    } else if (act === 'toggle-plan-tag') {
      var tag = actEl.getAttribute('data-tag');
      var iTag = state.plan.conditionTags.indexOf(tag);
      if (iTag >= 0) state.plan.conditionTags.splice(iTag, 1);
      else state.plan.conditionTags.push(tag);
      state.dirty = true;
      renderBody();
    } else if (act === 'add-hfield') {
      state.plan.harvestFields.push({ fieldId: '', fieldName: '', sharePct: '' });
      state.dirty = true;
      renderBody();
    } else if (act === 'remove-hfield') {
      var rIdx = parseInt(actEl.getAttribute('data-idx'), 10);
      if (!isNaN(rIdx)) {
        state.plan.harvestFields.splice(rIdx, 1);
        state.dirty = true;
        renderBody();
      }
    } else if (act === 'add-dest') {
      state.plan.destinations.push({ id: genId('d'), destination: '', partnerId: '', crop: '', plannedQty: '' });
      state.dirty = true;
      renderBody();
    } else if (act === 'remove-dest') {
      var dIdx = parseInt(actEl.getAttribute('data-idx'), 10);
      if (!isNaN(dIdx)) {
        var removed = state.plan.destinations[dIdx];
        if (removed && state.plan.simAssignments) delete state.plan.simAssignments[removed.id];
        state.plan.destinations.splice(dIdx, 1);
        if (!state.plan.destinations.length) {
          state.plan.destinations.push({ id: genId('d'), destination: '', partnerId: '', crop: '', plannedQty: '' });
        }
        state.dirty = true;
        renderBody();
      }
    } else if (act === 'sim-fill-recommended') {
      var resRec = computeCurrentPlanResult();
      if (resRec) {
        state.plan.simAssignments = {};
        resRec.shipping.destinations.forEach(function (r) {
          state.plan.simAssignments[r.id] = Math.round(r.peopleExact * 2) / 2;
        });
        state.dirty = true;
        renderBody();
      }
    } else if (act === 'sim-fill-available') {
      var resAv = computeCurrentPlanResult();
      var av = toNum(state.plan.availableWorkers, 0);
      if (resAv && av > 0) {
        var recShipTotal = (resAv.total.recommendedSplit && resAv.total.recommendedSplit.shipping) || Math.max(0, av - resAv.harvest.peopleCeil);
        var sumPeople = resAv.shipping.destinations.reduce(function (s, r) { return s + r.peopleExact; }, 0);
        state.plan.simAssignments = {};
        resAv.shipping.destinations.forEach(function (r) {
          var share = sumPeople > 0 ? (r.peopleExact / sumPeople) : (1 / Math.max(1, resAv.shipping.destinations.length));
          state.plan.simAssignments[r.id] = Math.round(recShipTotal * share * 2) / 2;
        });
        state.dirty = true;
        renderBody();
      } else {
        toast('先に「本日の出勤予定人数」を入力してください', true);
      }
    } else if (act === 'copy-plan-to-forms') {
      resetLogForms();
      renderBody();
      toast('今日の計画条件をフォームに転記しました');
    } else if (act === 'toggle-hf-tag') {
      if (!state.harvestForm) resetLogForms();
      var hTag = actEl.getAttribute('data-tag');
      var list = state.harvestForm.conditionTags || (state.harvestForm.conditionTags = []);
      var idxT = list.indexOf(hTag);
      if (idxT >= 0) list.splice(idxT, 1);
      else list.push(hTag);
      renderBody();
    } else if (act === 'save-hf') {
      saveHarvestForm();
    } else if (act === 'reset-hf') {
      state.harvestForm = null;
      resetLogForms();
      renderBody();
    } else if (act === 'save-sf') {
      saveShippingForm();
    } else if (act === 'reset-sf') {
      state.shippingForm = null;
      resetLogForms();
      renderBody();
    } else if (act === 'log-filter') {
      state.logFilter = actEl.getAttribute('data-val') || 'all';
      renderBody();
    } else if (act === 'edit-log') {
      var kind = actEl.getAttribute('data-kind');
      var id = actEl.getAttribute('data-id');
      if (kind === 'harvest') {
        var hl = (state.bundle.manualHarvestLogs || []).find(function (x) { return x.id === id; });
        if (hl) {
          state.harvestForm = Object.assign({}, hl, { conditionTags: Array.isArray(hl.conditionTags) ? hl.conditionTags.slice() : [] });
          renderBody();
        }
      } else {
        var sl = (state.bundle.manualShippingLogs || []).find(function (x) { return x.id === id; });
        if (sl) {
          state.shippingForm = Object.assign({}, sl);
          renderBody();
        }
      }
    } else if (act === 'delete-log') {
      var dk = actEl.getAttribute('data-kind');
      var did = actEl.getAttribute('data-id');
      var ddate = actEl.getAttribute('data-date');
      if (!confirm('この実績データを削除しますか？')) return;
      var delAction = dk === 'harvest' ? 'hsp_deleteHarvestLog' : 'hsp_deleteShippingLog';
      callApi(delAction, { id: did, date: ddate, userName: myUserName() })
        .then(function () {
          toast('削除しました');
          return loadBundle(state.date);
        })
        .catch(function (err) {
          toast('削除失敗: ' + (err.message || err), true);
        });
    }
  }

  function onModalInput(ev) {
    var t = ev.target;
    if (t.hasAttribute('data-hsp-plan')) {
      var pk = t.getAttribute('data-hsp-plan');
      state.plan[pk] = t.value;
      state.dirty = true;
      updateLiveCalculations();
      return;
    }
    if (t.hasAttribute('data-hsp-hfield')) {
      var hIdx = parseInt(t.getAttribute('data-idx'), 10);
      var hKey = t.getAttribute('data-hsp-hfield');
      if (!isNaN(hIdx) && state.plan.harvestFields[hIdx]) {
        if (hKey === 'sharePct') {
          state.plan.harvestFields[hIdx].sharePct = t.value;
          state.dirty = true;
          updateLiveCalculations();
        }
      }
      return;
    }
    if (t.hasAttribute('data-hsp-dest')) {
      var dIdx = parseInt(t.getAttribute('data-idx'), 10);
      var dKey = t.getAttribute('data-hsp-dest');
      if (!isNaN(dIdx) && state.plan.destinations[dIdx]) {
        state.plan.destinations[dIdx][dKey] = t.value;
        if (dKey === 'destination') {
          var pt = findPartnerByName(t.value.trim());
          state.plan.destinations[dIdx].partnerId = pt ? pt.id : '';
        }
        state.dirty = true;
        updateLiveCalculations();
      }
      return;
    }
    if (t.hasAttribute('data-hsp-sim')) {
      var sid = t.getAttribute('data-hsp-sim');
      state.plan.simAssignments[sid] = t.value;
      state.dirty = true;
      updateLiveCalculations();
      return;
    }
    if (t.hasAttribute('data-hsp-hf')) {
      if (!state.harvestForm) resetLogForms();
      var hfk = t.getAttribute('data-hsp-hf');
      if (hfk !== 'fieldId') state.harvestForm[hfk] = t.value;
      return;
    }
    if (t.hasAttribute('data-hsp-sf')) {
      if (!state.shippingForm) resetLogForms();
      var sfk = t.getAttribute('data-hsp-sf');
      state.shippingForm[sfk] = t.value;
      return;
    }
    if (t.hasAttribute('data-hsp-cfg')) {
      var ck = t.getAttribute('data-hsp-cfg');
      if (t.type !== 'checkbox') state.config[ck] = toNum(t.value, state.config[ck]);
    }
  }

  function onModalChange(ev) {
    var t = ev.target;
    if (t.id === 'hspDateInput') {
      if (t.value) loadBundle(t.value);
      return;
    }
    if (t.hasAttribute('data-hsp-hfield') && t.getAttribute('data-hsp-hfield') === 'id') {
      var idx = parseInt(t.getAttribute('data-idx'), 10);
      if (!isNaN(idx) && state.plan.harvestFields[idx]) {
        var fObj = findFieldByIdOrName(t.value, '');
        state.plan.harvestFields[idx].fieldId = fObj ? fObj.id : '';
        state.plan.harvestFields[idx].fieldName = fObj ? fObj.name : '';
        state.dirty = true;
        renderBody();
      }
      return;
    }
    if (t.hasAttribute('data-hsp-hf') && t.getAttribute('data-hsp-hf') === 'fieldId') {
      if (!state.harvestForm) resetLogForms();
      var fObj2 = findFieldByIdOrName(t.value, '');
      state.harvestForm.fieldId = fObj2 ? fObj2.id : '';
      state.harvestForm.fieldName = fObj2 ? fObj2.name : '';
      renderBody();
      return;
    }
    if (t.hasAttribute('data-hsp-cfg') && t.type === 'checkbox') {
      state.config[t.getAttribute('data-hsp-cfg')] = !!t.checked;
    }
  }

  function openPlanner(opts) {
    opts = opts || {};
    var modal = ensureModalDom();
    state.open = true;
    state.date = opts.date || state.date || jstTodayYmd();
    state.tab = opts.tab || 'plan';
    modal.style.display = 'flex';
    loadBundle(state.date);
  }

  function closePlanner() {
    if (state.dirty) {
      if (!confirm('未保存の人員計画があります。閉じてもよろしいですか？')) return;
    }
    var modal = document.getElementById(MODAL_ID);
    if (modal) modal.style.display = 'none';
    state.open = false;
  }

  global.openHarvestShippingPlanner = openPlanner;
  global.closeHarvestShippingPlanner = closePlanner;
})(typeof window !== 'undefined' ? window : this);
