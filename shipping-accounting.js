/**
 * 出荷会計記録（schedule.html 組み込み）
 * 最上位タブで「出荷記録」と「会計」を分離し、各トップ画面を「記録一覧」として「追加」ボタンから入力：
 * 1. 出荷記録（shipping）
 *    - 記録一覧：日付降順の出荷一覧・取引先フィルタ・検索・「＋ 出荷記録を追加」ボタン
 *    - 日付別・総合個数：日付別・出荷先別・作物別の総合個数集計・マトリクス・CSV出力
 *    - 取引先：位置情報なしの取引先（出荷先）マスタ登録・編集・削除
 *    - 単位・入り数：作物×出荷先ごとの単位と入り数プリセット管理
 * 2. 会計（accounting）
 *    - 記録一覧：売上・領収書/経費・人件費の統合一覧・種別/出荷先フィルタ・各「追加」ボタン
 *    - 集計レポート：出荷先別売上・品目別売上・費目別経費・日別収支・CSV出力
 *    - 単価設定：品目・作物・出荷先・単価・単位マスタ
 *    - 取引先：位置情報なしの取引先（出荷先）マスタ管理（出荷記録と共通）
 */
(function (global) {
  'use strict';

  var MODAL_ID = 'shippingAccountingModal';
  var SUBMODAL_ID = 'shipaccSubModal';
  var MAX_PHOTOS = 3;
  var PHOTO_MAX_SIDE = 1400;
  var WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];
  var EXPENSE_CATEGORIES = [
    '資材・消耗品',
    '農薬・肥料',
    '包装・出荷資材',
    '燃料・光熱',
    '運賃・手数料',
    '機械整備',
    '外注・作業委託',
    '通信・事務',
    '雑費・その他'
  ];
  var PARTNER_CATEGORIES = [
    'JA',
    '産直市',
    '直売所',
    '市場',
    'スーパー・量販店',
    '飲食店',
    '卸・仲買',
    '個人・直販',
    'その他'
  ];
  var QUICK_DEST_PRESETS = [
    { key: 'ja', label: 'JA', name: 'JA', category: 'JA', promptTenant: false },
    { key: 'sanchoku', label: '産直市（テナント入力）', namePrefix: '産直市', category: '産直市', promptTenant: true },
    { key: 'market', label: '市場', name: '市場', category: '市場', promptTenant: false },
    { key: 'sukitoku', label: 'すきとく', name: 'すきとく', category: '直売所', promptTenant: false }
  ];
  var UNIT_PRESETS = ['個', '箱', 'ケース', '袋', 'パック', '束', 'kg', 'ネット', 'コンテナ'];
  var JA_SIZE_ORDER = ['5L', '4L', '3L', '2L', 'L', 'M', 'S', '2S', '3S'];
  var JA_GRADES = ['秀', '〇秀', '優', ''];

  function jstNow() {
    var d = new Date(Date.now() + 9 * 3600000);
    var y = d.getUTCFullYear();
    var m = String(d.getUTCMonth() + 1).padStart(2, '0');
    var day = String(d.getUTCDate()).padStart(2, '0');
    return { y: y, m: Number(m), ym: y + '-' + m, ymd: y + '-' + m + '-' + day };
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toHalfNumStr(v) {
    return String(v == null ? '' : v)
      .replace(/[０-９．－]/g, function (c) {
        if (c === '．') return '.';
        if (c === '－') return '-';
        return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
      })
      .replace(/[,，\s]/g, '');
  }

  function parseNum(v) {
    if (v === '' || v == null) return null;
    var s = toHalfNumStr(v);
    if (!s) return null;
    var n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function yen(n) {
    var v = Number(n);
    if (!Number.isFinite(v)) return '0円';
    return Math.round(v).toLocaleString('ja-JP') + '円';
  }

  function fmtQty(n) {
    var v = Number(n) || 0;
    return String(Math.round(v * 1000) / 1000);
  }

  function formatYmdWithWeekday(ymd) {
    var s = String(ymd || '').trim();
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return s;
    var dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return s + ' (' + (WEEKDAYS_JA[dt.getUTCDay()] || '') + ')';
  }

  function dailyRateFromMonthly(monthly) {
    var m = Number(monthly) || 0;
    return m > 0 ? Math.round(m / 30) : 0;
  }

  function calcLaborAmount(monthly, days) {
    var m = Number(monthly) || 0;
    var d = Number(days) || 0;
    if (m <= 0 || d <= 0) return 0;
    return Math.round((m / 30) * d);
  }

  function currentUserName() {
    try {
      if (typeof currentUser !== 'undefined' && currentUser) return String(currentUser);
    } catch (e) {}
    try {
      return localStorage.getItem('passionMapUserName') || localStorage.getItem('pMapAdminName') || '';
    } catch (e) {
      return '';
    }
  }

  function callApi(action, params) {
    if (typeof global.callGAS !== 'function') {
      return Promise.reject(new Error('通信機能が準備できていません。ページを再読み込みしてください'));
    }
    return global.callGAS(action, params || {});
  }

  function toast(msg, isErr) {
    var old = document.getElementById('shipaccToast');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var el = document.createElement('div');
    el.id = 'shipaccToast';
    el.className = 'shipacc-toast' + (isErr ? ' is-err' : '');
    el.textContent = String(msg || '');
    document.body.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, isErr ? 4200 : 2800);
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result || '')); };
      r.onerror = function () { reject(r.error || new Error('画像を読み込めませんでした')); };
      r.readAsDataURL(blob);
    });
  }

  function downscaleDataUrl(dataUrl, maxSide) {
    var limit = Number(maxSide) > 0 ? Number(maxSide) : PHOTO_MAX_SIDE;
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth || img.width || 1;
        var h = img.naturalHeight || img.height || 1;
        var scale = Math.min(1, limit / Math.max(w, h, 1));
        if (scale >= 1 && dataUrl.length < 1400000) {
          resolve(dataUrl);
          return;
        }
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * scale));
        c.height = Math.max(1, Math.round(h * scale));
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        try {
          resolve(c.toDataURL('image/jpeg', 0.85));
        } catch (e) {
          resolve(dataUrl);
        }
      };
      img.onerror = function () { resolve(dataUrl); };
      img.src = dataUrl;
    });
  }

  async function filesToDataUrls(fileList, currentPhotos) {
    var existing = Array.isArray(currentPhotos) ? currentPhotos.slice() : [];
    var files = Array.prototype.slice.call(fileList || []);
    for (var i = 0; i < files.length; i++) {
      if (existing.length >= MAX_PHOTOS) {
        toast('写真は最大' + MAX_PHOTOS + '枚まで添付できます', true);
        break;
      }
      var raw = await blobToDataUrl(files[i]);
      var scaled = await downscaleDataUrl(raw);
      if (scaled) existing.push(scaled);
    }
    return existing;
  }

  function shiftYm(ym, delta) {
    if (!ym || ym === 'ALL') ym = jstNow().ym;
    var parts = ym.split('-').map(Number);
    var d = new Date(Date.UTC(parts[0], (parts[1] - 1) + delta, 1));
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
  }

  function formatYmLabel(ym) {
    if (ym === 'ALL') return '全期間';
    var p = String(ym || '').split('-');
    if (p.length < 2) return ym;
    return p[0] + '年' + Number(p[1]) + '月';
  }

  function createCustomSaleLine(overrides) {
    return Object.assign({
      uid: 'cl-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      itemName: '',
      cropName: '',
      unitPrice: '',
      unitLabel: '個',
      quantity: '',
      saveToMaster: false
    }, overrides || {});
  }

  function createCustomShipLine(overrides) {
    return Object.assign({
      uid: 'sl-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      cropName: '',
      unitLabel: '箱',
      packCount: '1',
      quantity: '',
      saveToPreset: false
    }, overrides || {});
  }

  // ------------------------------------------------------------------
  // State
  // ------------------------------------------------------------------
  var state = {
    open: false,
    loading: false,
    saving: false,
    ym: jstNow().ym,
    section: 'shipping', // shipping | accounting
    shipTab: 'list',     // list | summary | field-rates | sukitoku | partners | presets
    shipView: 'list',    // list | add
    tab: 'list',         // list | summary | field-rates | sukitoku | units | partners
    accView: 'list',     // list | add-sale | add-expense | add-labor
    unitPrices: [],
    sales: [],
    expenses: [],
    packPresets: [],
    jaSizeMasters: [],
    shipments: [],
    partners: [],
    lots: [],
    fields: [],
    containers: [],
    boundaryShipments: [],
    boundarySales: [],
    boundarySukitoku: [],
    sukitokuRecords: [],
    sukitokuStatus: {
      configured: false,
      loginId: '',
      reportUrl: 'https://sukitoku.com/report/detail/?',
      lastSyncAt: '',
      lastSyncCount: 0,
      lastSyncError: ''
    },
    shipMstConfig: null,
    shipMstHolidays: { dates: {} },
    shipMstPlansByDate: {},
    memberSalaries: [],
    members: [],
    crops: [],
    destinations: [],
    shipForm: null,
    packPresetForm: null,
    partnerForm: null,
    shipListFilter: { destination: 'ALL', q: '' },
    shipSummaryFilter: { destination: 'ALL', crop: '' },
    accListFilter: { kind: 'all', destination: 'ALL', q: '' },
    fieldRateFilter: { crop: 'ALL', field: 'ALL', onlyActiveLots: false, expandedField: '', subView: 'fields' },
    lotQuickForm: null,
    sukitokuUi: {
      credOpen: false,
      importOpen: false,
      loginId: '',
      password: '',
      reportUrl: 'https://sukitoku.com/report/detail/?',
      dateFrom: '',
      dateTo: '',
      importText: '',
      cropFilter: 'ALL',
      storeFilter: 'ALL',
      storeSort: 'rank',
      syncing: false,
      lastDiagnostics: null
    },
    salesForm: null,
    expenseForm: null,
    laborForm: null,
    unitForm: null,
    jaSlip: null,
    jaSizeForm: null
  };

  function findPartnerByName(name) {
    var target = String(name || '').trim();
    if (!target) return null;
    return (state.partners || []).find(function (p) { return p.name === target; }) || null;
  }

  function allDestinationCandidates() {
    var seen = {};
    var out = [];
    function add(v) {
      var s = String(v || '').trim();
      if (s && !seen[s]) {
        seen[s] = true;
        out.push(s);
      }
    }
    (state.partners || []).forEach(function (p) { add(p.name); });
    (state.destinations || []).forEach(add);
    (state.packPresets || []).forEach(function (p) { add(p.destination); });
    (state.shipments || []).forEach(function (s) { add(s.destination); });
    (state.unitPrices || []).forEach(function (u) { add(u.destination); });
    (state.sales || []).forEach(function (s) { add(s.destination); });
    return out;
  }

  function allCropCandidates() {
    var seen = {};
    var out = [];
    function add(v) {
      var s = String(v || '').trim();
      if (s && !seen[s]) {
        seen[s] = true;
        out.push(s);
      }
    }
    (state.crops || []).forEach(add);
    (state.packPresets || []).forEach(function (p) { add(p.cropName); });
    (state.jaSizeMasters || []).forEach(function (j) { add(j.cropName); });
    (state.shipments || []).forEach(function (s) { add(s.cropName); });
    (state.unitPrices || []).forEach(function (u) { add(u.cropName); });
    (state.sales || []).forEach(function (s) { add(s.cropName); });
    return out;
  }

  function resetShipForm(keepMeta) {
    var prevDate = keepMeta && state.shipForm ? state.shipForm.shipDate : jstNow().ymd;
    var prevDest = keepMeta && state.shipForm ? state.shipForm.destination : '';
    var prevPid = keepMeta && state.shipForm ? state.shipForm.partnerId : '';
    state.shipForm = {
      shipDate: prevDate || jstNow().ymd,
      destination: prevDest || '',
      partnerId: prevPid || '',
      note: '',
      filter: '',
      showAllPresets: false,
      presetInputs: {},
      customLines: [],
      lotAllocations: {}
    };
  }

  function resetPackPresetForm(editItem) {
    var prevFilter = state.packPresetForm ? state.packPresetForm.filter : '';
    if (editItem) {
      state.packPresetForm = {
        id: editItem.id,
        cropName: editItem.cropName || '',
        destination: editItem.destination || '',
        unitLabel: editItem.unitLabel || '箱',
        packCount: editItem.packCount != null ? String(editItem.packCount) : '1',
        note: editItem.note || '',
        filter: prevFilter,
        createdAt: editItem.createdAt || ''
      };
      return;
    }
    state.packPresetForm = {
      id: '',
      cropName: '',
      destination: '',
      unitLabel: '箱',
      packCount: '1',
      note: '',
      filter: prevFilter,
      createdAt: ''
    };
  }

  function resetPartnerForm(editItem) {
    var prevFilter = state.partnerForm ? state.partnerForm.filter : '';
    if (editItem) {
      state.partnerForm = {
        id: editItem.id,
        name: editItem.name || '',
        category: editItem.category || '',
        contactName: editItem.contactName || '',
        phone: editItem.phone || '',
        address: editItem.address || '',
        lat: editItem.lat != null ? String(editItem.lat) : '',
        lng: editItem.lng != null ? String(editItem.lng) : '',
        googleMapsUrl: editItem.googleMapsUrl || '',
        note: editItem.note || '',
        filter: prevFilter,
        createdAt: editItem.createdAt || ''
      };
      return;
    }
    state.partnerForm = {
      id: '',
      name: '',
      category: '',
      contactName: '',
      phone: '',
      address: '',
      lat: '',
      lng: '',
      googleMapsUrl: '',
      note: '',
      filter: prevFilter,
      createdAt: ''
    };
  }

  function resetSalesForm(keepMeta) {
    var prevDate = keepMeta && state.salesForm ? state.salesForm.saleDate : jstNow().ymd;
    var prevDest = keepMeta && state.salesForm ? state.salesForm.destination : '';
    var prevPid = keepMeta && state.salesForm ? state.salesForm.partnerId : '';
    state.salesForm = {
      saleDate: prevDate || jstNow().ymd,
      slipNo: '',
      destination: prevDest || '',
      partnerId: prevPid || '',
      note: '',
      filter: '',
      showAllUnits: false,
      quantities: {}, // unitPriceId -> string
      prices: {},     // unitPriceId -> string (override)
      customLines: [],
      lineLots: {},
      photos: []
    };
  }

  function resetExpenseForm(editItem) {
    if (editItem) {
      state.expenseForm = {
        id: editItem.id,
        settingKey: editItem.settingKey || '',
        expenseDate: editItem.expenseDate || jstNow().ymd,
        expenseKind: editItem.expenseKind || 'receipt',
        category: editItem.category || EXPENSE_CATEGORIES[0],
        title: editItem.title || '',
        vendorName: editItem.vendorName || '',
        amount: editItem.amount != null ? String(editItem.amount) : '',
        note: editItem.note || '',
        photos: Array.isArray(editItem.receiptPhotos) ? editItem.receiptPhotos.slice() : []
      };
      return;
    }
    state.expenseForm = {
      id: '',
      settingKey: '',
      expenseDate: jstNow().ymd,
      expenseKind: 'receipt',
      category: EXPENSE_CATEGORIES[0],
      title: '',
      vendorName: '',
      amount: '',
      note: '',
      photos: []
    };
  }

  function buildSalaryRows() {
    var byId = {};
    var byName = {};
    (state.memberSalaries || []).forEach(function (s) {
      if (s.memberId) byId[s.memberId] = s;
      if (s.memberName) byName[s.memberName] = s;
    });
    var rows = [];
    var usedKeys = {};
    (state.members || []).forEach(function (m) {
      var hit = byId[m.id] || byName[m.name] || null;
      var rowKey = 'id:' + m.id;
      usedKeys[rowKey] = true;
      if (m.name) usedKeys['name:' + m.name] = true;
      rows.push({
        rowKey: rowKey,
        id: hit ? (hit.id || '') : '',
        memberId: m.id,
        memberName: m.name,
        department: m.department || '',
        isExternal: false,
        monthlySalary: hit ? Number(hit.monthlySalary || 0) : 0,
        note: hit ? (hit.note || '') : ''
      });
    });
    (state.memberSalaries || []).forEach(function (s) {
      var k1 = s.memberId ? ('id:' + s.memberId) : '';
      var k2 = s.memberName ? ('name:' + s.memberName) : '';
      if ((k1 && usedKeys[k1]) || (k2 && usedKeys[k2])) return;
      var rk = k1 || ('ext:' + (s.id || s.memberName));
      usedKeys[rk] = true;
      rows.push({
        rowKey: rk,
        id: s.id || '',
        memberId: s.memberId || '',
        memberName: s.memberName,
        department: '外部・臨時',
        isExternal: true,
        monthlySalary: Number(s.monthlySalary || 0),
        note: s.note || ''
      });
    });
    return rows;
  }

  function resetLaborForm(preserveSettingsOpen) {
    var prevOpen = preserveSettingsOpen && state.laborForm ? !!state.laborForm.settingsOpen : false;
    var rows = buildSalaryRows();
    var salaryDraft = {};
    var checks = {};
    var days = {};
    rows.forEach(function (r) {
      salaryDraft[r.rowKey] = {
        id: r.id,
        memberId: r.memberId,
        memberName: r.memberName,
        monthlySalary: r.monthlySalary ? String(r.monthlySalary) : '',
        note: r.note || '',
        isExternal: r.isExternal
      };
      checks[r.rowKey] = false;
      days[r.rowKey] = '1';
    });
    state.laborForm = {
      expenseDate: jstNow().ymd,
      note: '',
      checks: checks,
      days: days,
      tempName: '',
      tempMonthly: '',
      tempDays: '1',
      settingsOpen: prevOpen || rows.every(function (r) { return !r.monthlySalary; }),
      salaryDraft: salaryDraft,
      newMemberName: '',
      newMemberSalary: ''
    };
  }

  function resetUnitForm(editItem) {
    var prevFilter = state.unitForm ? state.unitForm.filter : '';
    var prevDestFilter = state.unitForm ? state.unitForm.destFilter : 'ALL';
    if (editItem) {
      state.unitForm = {
        id: editItem.id,
        itemName: editItem.itemName || '',
        cropName: editItem.cropName || '',
        destination: editItem.destination || '',
        unitPrice: editItem.unitPrice != null ? String(editItem.unitPrice) : '',
        unitLabel: editItem.unitLabel || '個',
        note: editItem.note || '',
        filter: prevFilter,
        destFilter: prevDestFilter || 'ALL',
        createdAt: editItem.createdAt || ''
      };
      return;
    }
    state.unitForm = {
      id: '',
      itemName: '',
      cropName: '',
      destination: '',
      unitPrice: '',
      unitLabel: '個',
      note: '',
      filter: prevFilter,
      destFilter: prevDestFilter || 'ALL',
      createdAt: ''
    };
  }

  function ensureForms() {
    if (!state.shipForm) resetShipForm();
    if (!state.packPresetForm) resetPackPresetForm();
    if (!state.partnerForm) resetPartnerForm();
    if (!state.salesForm) resetSalesForm();
    if (!state.expenseForm) resetExpenseForm();
    if (!state.laborForm) resetLaborForm();
    if (!state.unitForm) resetUnitForm();
    if (!state.jaSizeForm) resetJaSizeForm();
  }

  // ------------------------------------------------------------------
  // JA伝票（販売品荷受票）ヘルパー
  // ------------------------------------------------------------------
  function normalizeJaSize(raw) {
    var half = String(raw == null ? '' : raw)
      .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[\s　]+/g, '')
      .toUpperCase();
    if (half === 'LL') return '2L';
    if (half === 'SS') return '2S';
    return half;
  }

  function jaGradeLabel(grade) {
    return grade ? String(grade) : 'その他';
  }

  function jaItemName(crop, grade, size) {
    var c = String(crop || '').trim();
    var g = String(grade || '').trim();
    var s = normalizeJaSize(size);
    var suffix = g ? (g + s) : s;
    return [c, suffix].filter(Boolean).join(' ');
  }

  function defaultJaDestination() {
    try {
      var saved = localStorage.getItem('shipaccJaSlipDest');
      if (saved && saved.trim()) return saved.trim();
    } catch (e) {}
    var jaPt = (state.partners || []).find(function (p) { return p.category === 'JA' && p.name; });
    return jaPt ? jaPt.name : 'JA';
  }

  function createJaRow(overrides) {
    return Object.assign({
      uid: 'jr-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      grade: '秀',
      size: 'L',
      boxes: '',
      uncertain: false
    }, overrides || {});
  }

  function resetJaSlip() {
    state.jaSlip = {
      step: 'capture',
      photo: '',
      reading: false,
      cropHint: '',
      cropName: '',
      shipDate: jstNow().ymd,
      destination: defaultJaDestination(),
      slipNo: '',
      rows: [],
      readTotal: null,
      readSubtotals: [],
      warnings: [],
      packEdits: {},
      prices: {},
      alsoShipment: true,
      lotAlloc: { mode: 'auto', items: [], showAll: false },
      result: null
    };
  }

  function resetJaSizeForm(editItem) {
    var packs = {};
    if (editItem) {
      (editItem.sizes || []).forEach(function (s) {
        if (s && s.size && s.packCount > 0) {
          packs[normalizeJaSize(s.size)] = String(s.packCount);
        }
      });
      state.jaSizeForm = {
        id: editItem.id || '',
        cropName: editItem.cropName || '',
        packs: packs,
        note: editItem.note || '',
        createdAt: editItem.createdAt || ''
      };
      return;
    }
    state.jaSizeForm = {
      id: '',
      cropName: '',
      packs: {},
      note: '',
      createdAt: ''
    };
  }

  function findJaSizeMaster(cropName) {
    var q = normCropBase(cropName);
    if (!q.exact && !q.base) return null;
    var list = state.jaSizeMasters || [];
    var exactHit = list.find(function (m) {
      return normCropBase(m.cropName).exact === q.exact;
    });
    if (exactHit) return exactHit;
    return list.find(function (m) {
      return normCropBase(m.cropName).base === q.base;
    }) || null;
  }

  function matchJaCropCandidate(rawName) {
    var raw = String(rawName || '').trim();
    if (!raw) return '';
    var q = normCropBase(raw);
    var cands = allCropCandidates();
    var exactHit = cands.find(function (c) { return normCropBase(c).exact === q.exact; });
    if (exactHit) return exactHit;
    var baseHit = cands.find(function (c) { return normCropBase(c).base === q.base; });
    return baseHit || raw;
  }

  function getJaPackFromMaster(master, size) {
    var sz = normalizeJaSize(size);
    if (!master || !sz) return null;
    var hit = (master.sizes || []).find(function (s) { return normalizeJaSize(s.size) === sz; });
    return (hit && hit.packCount > 0) ? Number(hit.packCount) : null;
  }

  function getJaPack(size, slipObj) {
    var slip = slipObj || state.jaSlip;
    var sz = normalizeJaSize(size);
    if (!slip || !sz) return null;
    if (slip.packEdits && Object.prototype.hasOwnProperty.call(slip.packEdits, sz)) {
      var ed = parseNum(slip.packEdits[sz]);
      return (ed != null && ed > 0) ? ed : null;
    }
    var master = findJaSizeMaster(slip.cropName);
    return getJaPackFromMaster(master, sz);
  }

  function findJaUnitPrice(crop, grade, size, dest) {
    var target = jaItemName(crop, grade, size);
    if (!target) return null;
    var destTrim = String(dest || '').trim();
    var candidates = (state.unitPrices || []).filter(function (u) {
      if (String(u.itemName || '').trim() !== target) return false;
      if (destTrim && u.destination && u.destination !== destTrim) return false;
      return true;
    }).sort(function (a, b) {
      var ad = (destTrim && a.destination === destTrim) ? 0 : 1;
      var bd = (destTrim && b.destination === destTrim) ? 0 : 1;
      return ad - bd;
    });
    if (candidates.length) {
      return {
        unitPriceId: candidates[0].id,
        unitPrice: Number(candidates[0].unitPrice) || 0,
        unitObj: candidates[0],
        fromMaster: true
      };
    }
    var saleHits = (state.sales || []).filter(function (s) {
      return String(s.itemName || '').trim() === target;
    }).sort(function (a, b) {
      var ad = (destTrim && a.destination === destTrim) ? 0 : 1;
      var bd = (destTrim && b.destination === destTrim) ? 0 : 1;
      return ad - bd;
    });
    if (saleHits.length) {
      return {
        unitPriceId: '',
        unitPrice: Number(saleHits[0].unitPrice) || 0,
        unitObj: null,
        fromMaster: false
      };
    }
    return null;
  }

  function prefillJaPrices(slip, onlyEmpty) {
    if (!slip) return;
    (slip.rows || []).forEach(function (r) {
      if (onlyEmpty && String(slip.prices[r.uid] != null ? slip.prices[r.uid] : '').trim() !== '') return;
      var hit = findJaUnitPrice(slip.cropName, r.grade, r.size, slip.destination);
      if (hit && hit.unitPrice >= 0) {
        slip.prices[r.uid] = String(hit.unitPrice);
      }
    });
  }

  function computeJaDraft(slipObj) {
    var slip = slipObj || state.jaSlip;
    if (!slip) {
      return {
        rows: [],
        totals: { totalBoxes: 0, totalPieces: 0, totalAmount: 0, activeCount: 0 },
        gradeTotals: {},
        missingPacks: [],
        warnings: []
      };
    }
    var master = findJaSizeMaster(slip.cropName);
    var totalBoxes = 0;
    var totalPieces = 0;
    var totalAmount = 0;
    var activeCount = 0;
    var gradeTotals = {};
    var missingMap = {};
    var rows = (slip.rows || []).map(function (r) {
      var sz = normalizeJaSize(r.size);
      var boxes = parseNum(r.boxes);
      var validBoxes = (boxes != null && boxes > 0) ? Math.round(boxes * 1000) / 1000 : 0;
      var masterPack = getJaPackFromMaster(master, sz);
      var edited = slip.packEdits && Object.prototype.hasOwnProperty.call(slip.packEdits, sz);
      var pack = edited ? parseNum(slip.packEdits[sz]) : masterPack;
      var validPack = (pack != null && pack > 0) ? Math.round(pack * 1000) / 1000 : null;
      var pieces = (validBoxes > 0 && validPack != null) ? Math.round(validBoxes * validPack * 1000) / 1000 : 0;
      var priceRaw = (slip.prices && Object.prototype.hasOwnProperty.call(slip.prices, r.uid)) ? slip.prices[r.uid] : '';
      var priceNum = parseNum(priceRaw);
      var validPrice = (priceNum != null && priceNum >= 0) ? priceNum : 0;
      var sub = (validBoxes > 0 && priceNum != null && priceNum >= 0) ? Math.round(validBoxes * validPrice) : 0;
      var unitPriceHit = findJaUnitPrice(slip.cropName, r.grade, sz, slip.destination);

      if (validBoxes > 0) {
        activeCount++;
        totalBoxes += validBoxes;
        totalPieces += pieces;
        totalAmount += sub;
        var gKey = String(r.grade || '');
        if (!gradeTotals[gKey]) gradeTotals[gKey] = { boxes: 0, pieces: 0 };
        gradeTotals[gKey].boxes += validBoxes;
        gradeTotals[gKey].pieces += pieces;
        if (sz && validPack == null) missingMap[sz] = true;
      }

      return {
        uid: r.uid,
        grade: String(r.grade || ''),
        size: sz,
        boxes: validBoxes,
        pack: validPack,
        hasMasterPack: masterPack != null,
        masterPack: masterPack,
        isEditingPack: !!edited,
        pieces: pieces,
        price: priceNum,
        sub: sub,
        uncertain: !!r.uncertain,
        unitPriceHit: unitPriceHit
      };
    });

    totalBoxes = Math.round(totalBoxes * 1000) / 1000;
    totalPieces = Math.round(totalPieces * 1000) / 1000;

    var warnings = (slip.warnings || []).slice();
    if (slip.readTotal != null && Number.isFinite(Number(slip.readTotal)) && Math.abs(Number(slip.readTotal) - totalBoxes) > 0.001) {
      warnings.push('伝票の合計(' + fmtQty(slip.readTotal) + '箱)と入力合計(' + fmtQty(totalBoxes) + '箱)が一致しません');
    }
    (slip.readSubtotals || []).forEach(function (st) {
      if (!st || st.boxes == null) return;
      var g = String(st.grade || '');
      var actual = gradeTotals[g] ? gradeTotals[g].boxes : 0;
      if (Math.abs(Number(st.boxes) - actual) > 0.001) {
        warnings.push(jaGradeLabel(g) + 'の小計(' + fmtQty(st.boxes) + '箱)と一致しません（入力: ' + fmtQty(actual) + '箱）');
      }
    });

    return {
      rows: rows,
      totals: {
        totalBoxes: totalBoxes,
        totalPieces: totalPieces,
        totalAmount: totalAmount,
        activeCount: activeCount
      },
      gradeTotals: gradeTotals,
      missingPacks: Object.keys(missingMap),
      warnings: warnings
    };
  }

  function formatJaSlashDate(ymd) {
    var s = String(ymd || '').trim();
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return s;
    var dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return m[1] + '/' + m[2] + '/' + m[3] + '（' + (WEEKDAYS_JA[dt.getUTCDay()] || '') + '）';
  }

  function buildJaShareText(slip, draftOverride) {
    var s = slip || {};
    var crop = String(s.cropName || '').trim();
    var dateStr = formatJaSlashDate(s.shipDate);
    var dest = String(s.destination || '').trim();

    var linesList = [];
    if (draftOverride && Array.isArray(draftOverride.rows)) {
      linesList = draftOverride.rows.slice();
    } else {
      linesList = (s.rows || []).map(function (r) {
        var boxes = parseNum(r.boxes) || 0;
        var pack = r.pack != null ? parseNum(r.pack) : (r.packCount != null ? parseNum(r.packCount) : getJaPack(r.size, s));
        var pieces = r.pieces != null ? (parseNum(r.pieces) || 0) : (boxes > 0 && pack > 0 ? Math.round(boxes * pack * 1000) / 1000 : 0);
        return {
          grade: String(r.grade || ''),
          size: normalizeJaSize(r.size),
          boxes: boxes,
          pack: pack,
          pieces: pieces
        };
      });
    }

    var active = linesList.filter(function (r) { return r.boxes > 0 && r.size; });
    var byGrade = {};
    active.forEach(function (r) {
      var g = String(r.grade || '');
      if (!byGrade[g]) byGrade[g] = [];
      byGrade[g].push(r);
    });

    var blocks = [];
    var grandBoxes = 0;
    var grandPieces = 0;
    JA_GRADES.forEach(function (g) {
      var gRows = byGrade[g];
      if (!gRows || !gRows.length) return;
      gRows.sort(function (a, b) {
        var ia = JA_SIZE_ORDER.indexOf(a.size);
        var ib = JA_SIZE_ORDER.indexOf(b.size);
        if (ia >= 0 && ib >= 0) return ia - ib;
        if (ia >= 0) return -1;
        if (ib >= 0) return 1;
        return a.size.localeCompare(b.size, 'ja');
      });
      var gBoxes = 0;
      var gPieces = 0;
      var blockLines = ['■' + jaGradeLabel(g)];
      gRows.forEach(function (r) {
        gBoxes += r.boxes;
        gPieces += r.pieces;
        var packTxt = r.pack != null && r.pack > 0 ? ('（' + fmtQty(r.pack) + '入）') : '';
        blockLines.push(' ' + r.size + ' ' + fmtQty(r.boxes) + '箱' + packTxt + '= ' + fmtQty(r.pieces) + '個');
      });
      gBoxes = Math.round(gBoxes * 1000) / 1000;
      gPieces = Math.round(gPieces * 1000) / 1000;
      grandBoxes += gBoxes;
      grandPieces += gPieces;
      blockLines.push(' 小計 ' + fmtQty(gBoxes) + '箱 / ' + fmtQty(gPieces) + '個');
      blocks.push(blockLines.join('\n'));
    });

    grandBoxes = Math.round(grandBoxes * 1000) / 1000;
    grandPieces = Math.round(grandPieces * 1000) / 1000;

    var header = ['【出荷連絡】' + (crop || '農産物')];
    if (dateStr) header.push('出荷日: ' + dateStr);
    if (dest) header.push('出荷先: ' + dest);
    var parts = [header.join('\n')];
    if (blocks.length) parts.push(blocks.join('\n\n'));
    parts.push('合計 ' + fmtQty(grandBoxes) + '箱 / ' + fmtQty(grandPieces) + '個');
    return parts.join('\n\n');
  }

  // ------------------------------------------------------------------
  // 収穫ロット連携・按分ヘルパー
  // ------------------------------------------------------------------
  function shiftYmdDays(ymd, deltaDays) {
    if (global.PassionMapLotAnalytics && typeof global.PassionMapLotAnalytics.shiftYmd === 'function') {
      return global.PassionMapLotAnalytics.shiftYmd(ymd, deltaDays);
    }
    var m = String(ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    var dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (Number(deltaDays) || 0)));
    return dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' + String(dt.getUTCDate()).padStart(2, '0');
  }

  function diffYmdDays(fromYmd, toYmd) {
    if (global.PassionMapLotAnalytics && typeof global.PassionMapLotAnalytics.diffDays === 'function') {
      return global.PassionMapLotAnalytics.diffDays(fromYmd, toYmd);
    }
    var a = String(fromYmd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    var b = String(toYmd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!a || !b) return null;
    return Math.round((Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3])) - Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]))) / 86400000);
  }

  function formatMdShort(ymd) {
    var m = String(ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return ymd || '';
    return Number(m[2]) + '/' + Number(m[3]);
  }

  function getLotById(lotId) {
    var lid = String(lotId || '').trim();
    if (!lid) return null;
    return (state.lots || []).find(function (l) { return l.lotId === lid; }) || null;
  }

  function getCandidateLotsForShip(cropName, shipDate, showAll) {
    var targetBase = normCropBase(cropName).base;
    var list = (state.lots || []).filter(function (l) {
      if (!l || !l.lotId) return false;
      if (targetBase) {
        var lb = normCropBase(l.cropName).base;
        if (lb && lb !== targetBase && l.cropName !== cropName) return false;
      }
      if (!showAll && l.status === '完了') return false;
      return true;
    }).map(function (l) {
      var lag = (shipDate && l.harvestDate) ? diffYmdDays(l.harvestDate, shipDate) : null;
      var priority = 3;
      var tag = '';
      if (lag === 0) { priority = 0; tag = '当日'; }
      else if (lag === 1) { priority = 1; tag = '前日'; }
      else if (lag != null && lag > 1 && lag <= 7 && l.status !== '出荷済') { priority = 2; tag = lag + '日前'; }
      else if (l.status === '使用中') { priority = 2; }
      return { lot: l, lag: lag, priority: priority, tag: tag };
    });

    list.sort(function (a, b) {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if ((a.lot.status === '使用中') !== (b.lot.status === '使用中')) {
        return a.lot.status === '使用中' ? -1 : 1;
      }
      if (a.lot.harvestDate !== b.lot.harvestDate) {
        return a.lot.harvestDate < b.lot.harvestDate ? 1 : -1;
      }
      return String(b.lot.lotId).localeCompare(String(a.lot.lotId));
    });
    if (!showAll && list.length > 10) return list.slice(0, 10);
    return list;
  }

  function resolveLotUsagesForTotal(allocState, totalPieces) {
    if (!allocState || !Array.isArray(allocState.items) || !allocState.items.length) return [];
    var items = allocState.items.filter(function (it) { return it && it.lotId; });
    if (!items.length) return [];
    var tot = (totalPieces != null && isFinite(Number(totalPieces)) && Number(totalPieces) >= 0)
      ? Math.round(Number(totalPieces) * 1000) / 1000
      : 0;
    var mode = allocState.mode || 'auto';

    if (items.length === 1) {
      var only = items[0];
      var lot0 = getLotById(only.lotId);
      var uc0 = parseNum(only.usedContainers);
      return [{
        lotId: only.lotId,
        fieldName: only.fieldName || (lot0 && lot0.fieldName) || '',
        polyId: only.polyId || (lot0 && lot0.polyId) || '',
        harvestDate: only.harvestDate || (lot0 && lot0.harvestDate) || '',
        cropName: only.cropName || (lot0 && lot0.cropName) || '',
        usedContainers: (uc0 != null && uc0 >= 0) ? uc0 : null,
        usedPieces: tot,
        shareRatio: 1
      }];
    }

    var weights = [];
    if (mode === 'manual') {
      weights = items.map(function (it) {
        var up = parseNum(it.usedPieces);
        return (up != null && up > 0) ? up : 0;
      });
      var sumManual = weights.reduce(function (s, v) { return s + v; }, 0);
      if (sumManual <= 0) {
        weights = items.map(function () { return 1; });
      }
    } else if (mode === 'equal') {
      weights = items.map(function () { return 1; });
    } else {
      weights = items.map(function (it) {
        var lot = getLotById(it.lotId);
        if (!lot) return 1;
        if (lot.initialContainers > 0 && lot.remainingContainers > 0 && lot.harvestTotalQty > 0) {
          return lot.harvestTotalQty * (lot.remainingContainers / lot.initialContainers);
        }
        return (lot.harvestTotalQty > 0) ? lot.harvestTotalQty : 1;
      });
    }

    var sumW = weights.reduce(function (s, v) { return s + v; }, 0) || items.length;
    var allocated = 0;
    return items.map(function (it, idx) {
      var lot = getLotById(it.lotId);
      var ratio = weights[idx] / sumW;
      var pcs = (mode === 'manual' && parseNum(it.usedPieces) != null && parseNum(it.usedPieces) >= 0)
        ? Math.round(parseNum(it.usedPieces) * 1000) / 1000
        : (idx === items.length - 1
            ? Math.max(0, Math.round((tot - allocated) * 1000) / 1000)
            : Math.round(tot * ratio * 1000) / 1000);
      allocated += pcs;
      var uc = parseNum(it.usedContainers);
      return {
        lotId: it.lotId,
        fieldName: it.fieldName || (lot && lot.fieldName) || '',
        polyId: it.polyId || (lot && lot.polyId) || '',
        harvestDate: it.harvestDate || (lot && lot.harvestDate) || '',
        cropName: it.cropName || (lot && lot.cropName) || '',
        usedContainers: (uc != null && uc >= 0) ? uc : null,
        usedPieces: pcs,
        shareRatio: Math.round(ratio * 1000000) / 1000000
      };
    });
  }

  function toggleLotInAllocState(allocState, lotId) {
    if (!allocState) allocState = { mode: 'auto', items: [], showAll: false };
    if (!Array.isArray(allocState.items)) allocState.items = [];
    var idx = allocState.items.findIndex(function (it) { return it.lotId === lotId; });
    if (idx >= 0) {
      allocState.items.splice(idx, 1);
    } else {
      var lot = getLotById(lotId);
      allocState.items.push({
        lotId: lotId,
        fieldName: lot ? lot.fieldName : '',
        polyId: lot ? lot.polyId : '',
        harvestDate: lot ? lot.harvestDate : '',
        cropName: lot ? lot.cropName : '',
        usedPieces: '',
        usedContainers: ''
      });
    }
    return allocState;
  }

  function renderLotBadgesHtml(lotUsages, shipmentId) {
    var list = Array.isArray(lotUsages) ? lotUsages.filter(function (u) { return u && u.lotId; }) : [];
    if (!list.length) {
      return shipmentId
        ? ' <span class="shipacc-badge shipacc-badge-unlinked" data-action="edit-shipment" data-id="' + esc(shipmentId) + '" title="タップしてロットを紐付け">⚠️ ロット未紐付</span>'
        : '';
    }
    return ' ' + list.map(function (u) {
      var pct = Math.round((Number(u.shareRatio) || 0) * 100);
      var lbl = (u.fieldName || u.lotId) + (list.length > 1 ? (' ' + pct + '%') : '');
      return '<span class="shipacc-badge shipacc-badge-field">🌾 ' + esc(lbl) + '</span>';
    }).join(' ');
  }

  function renderLotPickerBlock(opts) {
    opts = opts || {};
    var scope = opts.scope || 'ship';
    var key = opts.key || '';
    var cropName = opts.cropName || '';
    var refDate = opts.refDate || jstNow().ymd;
    var totalPieces = Number(opts.totalPieces) || 0;
    var alloc = opts.allocState || { mode: 'auto', items: [], showAll: false };
    var showAll = !!alloc.showAll;
    var candidates = getCandidateLotsForShip(cropName, refDate, showAll);
    var selectedMap = {};
    (alloc.items || []).forEach(function (it) { selectedMap[it.lotId] = it; });

    var chipsHtml = !candidates.length
      ? '<span style="color:#64748b;font-size:11px;">該当する収穫ロットがありません（右の「＋ 収穫ロット」から追加できます）</span>'
      : '<div class="shipacc-lot-chips">' + candidates.map(function (c) {
          var l = c.lot;
          var isSel = !!selectedMap[l.lotId];
          var qtyText = l.harvestTotalQty > 0 ? (fmtQty(l.harvestTotalQty) + (l.qtyUnit || '個')) : (fmtQty(l.initialContainers) + 'コン');
          var isRecent = c.priority <= 1;
          return '<button type="button" class="shipacc-lot-chip' + (isSel ? ' is-selected' : '') + (isRecent ? ' is-recent' : '') + '"' +
            ' data-action="toggle-pick-lot" data-lot-scope="' + esc(scope) + '" data-lot-key="' + esc(key) + '" data-lot-id="' + esc(l.lotId) + '">' +
            (c.tag ? '<span class="shipacc-lot-tag">' + esc(c.tag) + '</span>' : '') +
            '<span>' + esc(formatMdShort(l.harvestDate)) + ' ' + esc(l.fieldName || '圃場未設定') + '</span>' +
            '<span style="opacity:0.85;">(' + esc(qtyText) + ')</span>' +
          '</button>';
        }).join('') + '</div>';

    var multiHtml = '';
    var selectedItems = (alloc.items || []).filter(function (it) { return it && it.lotId; });
    if (selectedItems.length > 1) {
      var resolved = resolveLotUsagesForTotal(alloc, totalPieces);
      var mode = alloc.mode || 'auto';
      multiHtml = '<div class="shipacc-lot-alloc">' +
        '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
          '<span style="font-weight:700;color:#166534;">混載按分:</span>' +
          '<button type="button" class="shipacc-chip is-green' + (mode === 'auto' ? ' is-active' : '') + '" data-action="set-lot-alloc-mode" data-lot-scope="' + esc(scope) + '" data-lot-key="' + esc(key) + '" data-mode="auto">収穫量比</button>' +
          '<button type="button" class="shipacc-chip is-green' + (mode === 'equal' ? ' is-active' : '') + '" data-action="set-lot-alloc-mode" data-lot-scope="' + esc(scope) + '" data-lot-key="' + esc(key) + '" data-mode="equal">均等</button>' +
          '<button type="button" class="shipacc-chip is-green' + (mode === 'manual' ? ' is-active' : '') + '" data-action="set-lot-alloc-mode" data-lot-scope="' + esc(scope) + '" data-lot-key="' + esc(key) + '" data-mode="manual">手動個数</button>' +
        '</div>' +
        resolved.map(function (ru, idx) {
          var rawIt = selectedItems[idx] || {};
          var pct = Math.round((ru.shareRatio || 0) * 1000) / 10;
          return '<div class="shipacc-lot-alloc-row">' +
            '<span>🌾 <b>' + esc(ru.fieldName || ru.lotId) + '</b> <span style="color:#64748b;">(' + esc(formatMdShort(ru.harvestDate)) + ')</span></span>' +
            (mode === 'manual'
              ? '<label style="display:inline-flex;align-items:center;gap:4px;">使用個数 <input type="number" inputmode="decimal" min="0" step="any" class="shipacc-inline-num" data-lot-manual-pcs data-lot-scope="' + esc(scope) + '" data-lot-key="' + esc(key) + '" data-lot-id="' + esc(ru.lotId) + '" value="' + esc(rawIt.usedPieces != null && rawIt.usedPieces !== '' ? rawIt.usedPieces : fmtQty(ru.usedPieces)) + '">個</label>'
              : '<span style="font-weight:800;color:#15803d;">' + esc(fmtQty(ru.usedPieces)) + '個 (' + pct + '%)</span>') +
          '</div>';
        }).join('') +
      '</div>';
    } else if (selectedItems.length === 1) {
      var sLot = getLotById(selectedItems[0].lotId);
      multiHtml = '<div style="margin-top:5px;font-size:11px;color:#15803d;font-weight:700;">' +
        '✓ 選択中: ' + esc((sLot && sLot.fieldName) || selectedItems[0].lotId) + '（' + esc(formatMdShort((sLot && sLot.harvestDate) || '')) + '）100%' +
        (totalPieces > 0 ? (' / ' + esc(fmtQty(totalPieces)) + '個') : '') +
      '</div>';
    }

    return '<div class="shipacc-lot-picker">' +
      '<div class="shipacc-lot-picker-head">' +
        '<span style="font-weight:800;color:#166534;">🌱 使用した収穫ロット' + (cropName ? ('（' + esc(cropName) + '）') : '') + '</span>' +
        '<div style="display:flex;gap:6px;align-items:center;">' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="toggle-lot-showall" data-lot-scope="' + esc(scope) + '" data-lot-key="' + esc(key) + '">' + (showAll ? '直近のみ' : '全ロット表示') + '</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm shipacc-btn-primary" data-action="open-quick-lot" data-lot-scope="' + esc(scope) + '" data-lot-key="' + esc(key) + '" data-crop="' + esc(cropName) + '" data-date="' + esc(shiftYmdDays(refDate, -1) || refDate) + '">＋ 収穫ロット</button>' +
        '</div>' +
      '</div>' +
      chipsHtml +
      multiHtml +
    '</div>';
  }

  // ------------------------------------------------------------------
  // Totals & Derived Calculations
  // ------------------------------------------------------------------
  function computeShippingTotals() {
    var totalPieces = 0;
    var dateSet = {};
    var destSet = {};
    var cropMap = {};
    (state.shipments || []).forEach(function (s) {
      var pcs = Number(s.totalPieces) || 0;
      totalPieces += pcs;
      if (s.shipDate) dateSet[s.shipDate] = true;
      if (s.destination) destSet[s.destination] = true;
      if (s.cropName) {
        if (!cropMap[s.cropName]) cropMap[s.cropName] = { cropName: s.cropName, pieces: 0 };
        cropMap[s.cropName].pieces += pcs;
      }
    });
    var topCrop = null;
    Object.keys(cropMap).forEach(function (k) {
      if (!topCrop || cropMap[k].pieces > topCrop.pieces) topCrop = cropMap[k];
    });
    return {
      totalPieces: Math.round(totalPieces * 1000) / 1000,
      recordCount: (state.shipments || []).length,
      dateCount: Object.keys(dateSet).length,
      destCount: Object.keys(destSet).length,
      cropCount: Object.keys(cropMap).length,
      topCrop: topCrop
    };
  }

  function getShipPresetInput(preset) {
    var sf = state.shipForm;
    var cur = sf.presetInputs[preset.id];
    if (!cur) {
      return {
        quantity: '',
        unitLabel: preset.unitLabel || '個',
        packCount: String(preset.packCount != null ? preset.packCount : 1)
      };
    }
    return cur;
  }

  function computeShipDraft() {
    var sf = state.shipForm;
    var lines = [];
    var totalPieces = 0;
    var activeCount = 0;
    var invalidError = '';

    (state.packPresets || []).forEach(function (p) {
      var inp = getShipPresetInput(p);
      var q = parseNum(inp.quantity);
      if (q != null && q > 0) {
        var pack = parseNum(inp.packCount);
        if (pack == null || pack <= 0) {
          invalidError = '「' + p.cropName + '」の入り数は0より大きい数値にしてください';
          return;
        }
        var uLabel = String(inp.unitLabel || p.unitLabel || '個').trim() || '個';
        var pcs = Math.round(q * pack * 1000) / 1000;
        totalPieces += pcs;
        activeCount++;
        lines.push({
          packPresetId: p.id,
          cropName: p.cropName,
          destination: sf.destination || p.destination || '',
          unitLabel: uLabel,
          packCount: pack,
          quantity: q,
          totalPieces: pcs,
          lotUsages: resolveLotUsagesForTotal(sf.lotAllocations && sf.lotAllocations['preset:' + p.id], pcs),
          saveToPreset: false
        });
      }
    });

    (sf.customLines || []).forEach(function (c) {
      var q = parseNum(c.quantity);
      var cropName = String(c.cropName || '').trim();
      var pack = c.packCount === '' ? 1 : parseNum(c.packCount);
      if (q != null && q > 0) {
        if (!cropName) {
          invalidError = '自由入力行の作物名を入力してください';
          return;
        }
        if (pack == null || pack <= 0) {
          invalidError = '「' + cropName + '」の入り数は0より大きい数値にしてください';
          return;
        }
        var uLabel = String(c.unitLabel || '個').trim() || '個';
        var pcs = Math.round(q * pack * 1000) / 1000;
        totalPieces += pcs;
        activeCount++;
        lines.push({
          packPresetId: '',
          cropName: cropName,
          destination: sf.destination || '',
          unitLabel: uLabel,
          packCount: pack,
          quantity: q,
          totalPieces: pcs,
          lotUsages: resolveLotUsagesForTotal(sf.lotAllocations && sf.lotAllocations['custom:' + c.uid], pcs),
          saveToPreset: !!c.saveToPreset
        });
      }
    });

    return {
      lines: lines,
      totalPieces: Math.round(totalPieces * 1000) / 1000,
      activeCount: activeCount,
      invalidError: invalidError
    };
  }

  function computeSummaryTotals() {
    var totalSales = 0;
    state.sales.forEach(function (s) { totalSales += Number(s.totalAmount) || 0; });
    var receiptExp = 0;
    var laborExp = 0;
    state.expenses.forEach(function (e) {
      var amt = Number(e.amount) || 0;
      if (e.expenseKind === 'labor') laborExp += amt;
      else receiptExp += amt;
    });
    var totalExpense = receiptExp + laborExp;
    var profit = totalSales - totalExpense;
    var margin = totalSales > 0 ? Math.round((profit / totalSales) * 1000) / 10 : null;
    return {
      totalSales: totalSales,
      salesCount: state.sales.length,
      receiptExp: receiptExp,
      laborExp: laborExp,
      totalExpense: totalExpense,
      expenseCount: state.expenses.length,
      profit: profit,
      margin: margin
    };
  }

  function getEffectiveSalePrice(unit) {
    var sf = state.salesForm;
    if (sf && sf.prices && Object.prototype.hasOwnProperty.call(sf.prices, unit.id)) {
      var p = parseNum(sf.prices[unit.id]);
      return (p != null && p >= 0) ? p : 0;
    }
    return Number(unit.unitPrice) || 0;
  }

  function computeSlipDraft() {
    var sf = state.salesForm;
    var lines = [];
    var total = 0;
    var totalQty = 0;
    var activeCount = 0;
    (state.unitPrices || []).forEach(function (u) {
      var q = parseNum(sf.quantities[u.id]);
      if (q != null && q > 0) {
        var price = getEffectiveSalePrice(u);
        var sub = Math.round(price * q);
        total += sub;
        totalQty += q;
        activeCount++;
        var llUnit = (sf.lineLots && sf.lineLots['unit:' + u.id]) || null;
        var pkUnit = u.packCount || 1;
        var pcsUnit = Math.round(q * pkUnit * 1000) / 1000;
        lines.push({
          unitPriceId: u.id,
          itemName: u.itemName,
          cropName: u.cropName,
          destination: sf.destination || u.destination || '',
          unitLabel: u.unitLabel,
          unitPrice: price,
          quantity: q,
          packCount: pkUnit,
          totalPieces: pcsUnit,
          shipmentIds: llUnit && Array.isArray(llUnit.shipmentIds) ? llUnit.shipmentIds.slice() : [],
          lotUsages: llUnit && llUnit.alloc ? resolveLotUsagesForTotal(llUnit.alloc, pcsUnit) : [],
          saveToMaster: false
        });
      }
    });
    (sf.customLines || []).forEach(function (c) {
      var q = parseNum(c.quantity);
      var p = parseNum(c.unitPrice);
      var nm = String(c.itemName || '').trim();
      var cn = String(c.cropName || '').trim();
      if ((nm || cn) && q != null && q > 0 && p != null && p >= 0) {
        var finalName = nm || cn;
        var sub = Math.round(p * q);
        total += sub;
        totalQty += q;
        activeCount++;
        var llCustom = (sf.lineLots && sf.lineLots['custom:' + c.uid]) || null;
        var uLab = String(c.unitLabel || '個').trim() || '個';
        var pkCustom = parseNum(c.packCount) || 1;
        var pcsCustom = Math.round(q * pkCustom * 1000) / 1000;
        lines.push({
          unitPriceId: '',
          itemName: finalName,
          cropName: cn || finalName,
          destination: sf.destination || '',
          unitLabel: uLab,
          unitPrice: p,
          quantity: q,
          packCount: pkCustom,
          totalPieces: pcsCustom,
          shipmentIds: llCustom && Array.isArray(llCustom.shipmentIds) ? llCustom.shipmentIds.slice() : [],
          lotUsages: llCustom && llCustom.alloc ? resolveLotUsagesForTotal(llCustom.alloc, pcsCustom) : [],
          saveToMaster: !!c.saveToMaster
        });
      }
    });
    return {
      lines: lines,
      total: total,
      totalQty: Math.round(totalQty * 1000) / 1000,
      activeCount: activeCount
    };
  }

  function computeLaborDraft() {
    var lf = state.laborForm;
    var rows = buildSalaryRows();
    var entries = [];
    var total = 0;
    rows.forEach(function (r) {
      if (!lf.checks[r.rowKey]) return;
      var draft = lf.salaryDraft[r.rowKey];
      var monthly = parseNum(draft ? draft.monthlySalary : r.monthlySalary);
      if (monthly == null || monthly <= 0) monthly = r.monthlySalary;
      var d = parseNum(lf.days[r.rowKey]);
      if (monthly > 0 && d != null && d > 0) {
        var amt = calcLaborAmount(monthly, d);
        total += amt;
        entries.push({
          memberId: r.memberId,
          memberName: r.memberName,
          monthlySalary: monthly,
          workDays: d,
          amount: amt
        });
      }
    });
    var tName = String(lf.tempName || '').trim();
    var tMon = parseNum(lf.tempMonthly);
    var tDays = parseNum(lf.tempDays);
    if (tName && tMon != null && tMon > 0 && tDays != null && tDays > 0) {
      var tAmt = calcLaborAmount(tMon, tDays);
      total += tAmt;
      entries.push({
        memberId: '',
        memberName: tName,
        monthlySalary: tMon,
        workDays: tDays,
        amount: tAmt
      });
    }
    return { entries: entries, total: total };
  }

  // ------------------------------------------------------------------
  // Modal Host & Rendering
  // ------------------------------------------------------------------
  function ensureModalElement() {
    var el = document.getElementById(MODAL_ID);
    if (el) return el;
    el = document.createElement('div');
    el.id = MODAL_ID;
    el.className = 'shipacc-modal';
    el.innerHTML =
      '<div class="shipacc-dialog" role="dialog" aria-modal="true" aria-label="出荷会計記録">' +
        '<div class="shipacc-head" id="shipaccHead"></div>' +
        '<div class="shipacc-top-tabs" id="shipaccTopTabs"></div>' +
        '<div class="shipacc-kpi-bar" id="shipaccKpi"></div>' +
        '<div class="shipacc-tabs" id="shipaccTabs"></div>' +
        '<div class="shipacc-body" id="shipaccBody"></div>' +
      '</div>';
    el.addEventListener('click', function (ev) {
      if (ev.target === el) closeShippingAccountingModal();
    });
    el.addEventListener('click', onModalClick);
    el.addEventListener('input', onModalInput);
    el.addEventListener('change', onModalChange);
    document.body.appendChild(el);
    return el;
  }

  function renderHead() {
    var host = document.getElementById('shipaccHead');
    if (!host) return;
    var isAll = state.ym === 'ALL';
    host.innerHTML =
      '<div class="shipacc-head-left">' +
        '<div class="shipacc-title">🧾 出荷会計記録</div>' +
        '<div class="shipacc-month-bar">' +
          '<button type="button" class="shipacc-month-btn" data-action="prev-month" title="前月">◀</button>' +
          '<span class="shipacc-month-label">' + esc(formatYmLabel(state.ym)) + '</span>' +
          '<button type="button" class="shipacc-month-btn" data-action="next-month" title="翌月">▶</button>' +
          '<button type="button" class="shipacc-month-btn" data-action="curr-month">今月</button>' +
          '<button type="button" class="shipacc-month-btn" data-action="toggle-all-months" style="' + (isAll ? 'background:#fff;color:#1b5e20;' : '') + '">全期間</button>' +
        '</div>' +
      '</div>' +
      '<div class="shipacc-head-actions">' +
        '<button type="button" class="shipacc-month-btn" data-action="reload" title="最新データ取得">🔄 更新</button>' +
        '<button type="button" class="shipacc-close" data-action="close-modal" aria-label="閉じる">×</button>' +
      '</div>';
  }

  function renderTopTabs() {
    var host = document.getElementById('shipaccTopTabs');
    if (!host) return;
    host.innerHTML =
      '<button type="button" class="shipacc-top-tab is-shipping' + (state.section === 'shipping' ? ' active' : '') + '" data-action="switch-section" data-section="shipping">📦 出荷記録</button>' +
      '<button type="button" class="shipacc-top-tab is-accounting' + (state.section === 'accounting' ? ' active' : '') + '" data-action="switch-section" data-section="accounting">💴 会計</button>';
  }

  function renderKpi() {
    var host = document.getElementById('shipaccKpi');
    if (!host) return;
    if ((state.section === 'shipping' && state.shipTab === 'field-rates') || (state.section === 'accounting' && state.tab === 'field-rates')) {
      var frStats = computeFieldRatesViewData();
      var frTot = frStats.totals;
      var shipR = frTot.shipRate != null ? (frTot.shipRate + '%') : '—';
      var sameR = frTot.sameDayShipRate != null ? (frTot.sameDayShipRate + '%') : '—';
      var laterR = frTot.laterDayShipRate != null ? (frTot.laterDayShipRate + '%') : '—';
      var sameS = frTot.sameDayShipShare != null ? (frTot.sameDayShipShare + '%') : '—';
      var laterS = frTot.laterDayShipShare != null ? (frTot.laterDayShipShare + '%') : '—';
      var sellShipR = frTot.sellRateVsShip != null ? (frTot.sellRateVsShip + '%') : '—';
      var sellHarvR = frTot.sellRateVsHarvest != null ? (frTot.sellRateVsHarvest + '%') : '—';
      var wasteR = frTot.wasteRate != null ? (frTot.wasteRate + '%') : '—';
      host.innerHTML =
        '<div class="shipacc-kpi-card is-profit">' +
          '<div class="shipacc-kpi-label">出荷率（対収穫）</div>' +
          '<div class="shipacc-kpi-val">' + esc(shipR) + '</div>' +
          '<div class="shipacc-kpi-sub">当日 ' + esc(sameR) + ' / 後日 ' + esc(laterR) + '（出荷比 ' + esc(sameS) + '/' + esc(laterS) + '）</div>' +
        '</div>' +
        '<div class="shipacc-kpi-card is-sales">' +
          '<div class="shipacc-kpi-label">販売率（対出荷 / 対収穫）</div>' +
          '<div class="shipacc-kpi-val">' + esc(sellShipR) + ' / ' + esc(sellHarvR) + '</div>' +
          '<div class="shipacc-kpi-sub">販売 ' + esc(fmtQty(frTot.soldQty)) + '個 / ' + esc(yen(frTot.salesAmount)) + '</div>' +
        '</div>' +
        '<div class="shipacc-kpi-card is-waste">' +
          '<div class="shipacc-kpi-label">廃棄率（対収穫）</div>' +
          '<div class="shipacc-kpi-val">' + esc(wasteR) + '</div>' +
          '<div class="shipacc-kpi-sub">選別 ' + esc(fmtQty(frTot.preShipWasteQty)) + ' / 店頭 ' + esc(fmtQty(frTot.storeWasteQty)) + '（計 ' + esc(fmtQty(frTot.totalWasteQty)) + '）</div>' +
        '</div>';
      return;
    }
    if (state.section === 'shipping') {
      var sk = computeShippingTotals();
      var topText = sk.topCrop ? ('最多: ' + sk.topCrop.cropName + ' (' + fmtQty(sk.topCrop.pieces) + '個)') : '—';
      host.innerHTML =
        '<div class="shipacc-kpi-card is-ship">' +
          '<div class="shipacc-kpi-label">総合出荷個数</div>' +
          '<div class="shipacc-kpi-val">' + esc(fmtQty(sk.totalPieces)) + '個</div>' +
          '<div class="shipacc-kpi-sub">' + sk.recordCount + '件の出荷記録</div>' +
        '</div>' +
        '<div class="shipacc-kpi-card is-profit">' +
          '<div class="shipacc-kpi-label">出荷日数 / 出荷先</div>' +
          '<div class="shipacc-kpi-val">' + sk.dateCount + '日 / ' + sk.destCount + '先</div>' +
          '<div class="shipacc-kpi-sub">' + esc(formatYmLabel(state.ym)) + '</div>' +
        '</div>' +
        '<div class="shipacc-kpi-card">' +
          '<div class="shipacc-kpi-label">出荷作物数</div>' +
          '<div class="shipacc-kpi-val">' + sk.cropCount + '品目</div>' +
          '<div class="shipacc-kpi-sub">' + esc(topText) + '</div>' +
        '</div>';
      return;
    }

    var k = computeSummaryTotals();
    var profitCls = k.profit >= 0 ? 'is-profit' : 'is-loss';
    host.innerHTML =
      '<div class="shipacc-kpi-card is-sales">' +
        '<div class="shipacc-kpi-label">売上合計</div>' +
        '<div class="shipacc-kpi-val">' + esc(yen(k.totalSales)) + '</div>' +
        '<div class="shipacc-kpi-sub">' + k.salesCount + '件</div>' +
      '</div>' +
      '<div class="shipacc-kpi-card is-expense">' +
        '<div class="shipacc-kpi-label">経費合計</div>' +
        '<div class="shipacc-kpi-val">' + esc(yen(k.totalExpense)) + '</div>' +
        '<div class="shipacc-kpi-sub">領収等 ' + esc(yen(k.receiptExp)) + ' / 人件費 ' + esc(yen(k.laborExp)) + '</div>' +
      '</div>' +
      '<div class="shipacc-kpi-card ' + profitCls + '">' +
        '<div class="shipacc-kpi-label">収支（粗利）</div>' +
        '<div class="shipacc-kpi-val">' + (k.profit > 0 ? '+' : '') + esc(yen(k.profit)) + '</div>' +
        '<div class="shipacc-kpi-sub">' + (k.margin != null ? ('利益率 ' + k.margin + '%') : '—') + '</div>' +
      '</div>';
  }

  function renderTabs() {
    var host = document.getElementById('shipaccTabs');
    if (!host) return;
    if (state.section === 'shipping') {
      var shipTabs = [
        { id: 'list', label: '📋 記録一覧' },
        { id: 'summary', label: '📅 日付別・総合個数' },
        { id: 'field-rates', label: '🌾 圃場率・ロット' },
        { id: 'sukitoku', label: '📈 すきとく分析' },
        { id: 'partners', label: '🏪 取引先' },
        { id: 'presets', label: '⚙️ 単位・入り数' }
      ];
      host.innerHTML = shipTabs.map(function (t) {
        return '<button type="button" class="shipacc-tab' + (state.shipTab === t.id ? ' active' : '') + '" data-action="switch-ship-tab" data-tab="' + t.id + '">' + esc(t.label) + '</button>';
      }).join('');
      return;
    }
    var tabs = [
      { id: 'list', label: '📋 記録一覧' },
      { id: 'summary', label: '📊 集計レポート' },
      { id: 'field-rates', label: '🌾 圃場率・ロット' },
      { id: 'sukitoku', label: '📈 すきとく分析' },
      { id: 'units', label: '🏷️ 単価設定' },
      { id: 'partners', label: '🏪 取引先' }
    ];
    host.innerHTML = tabs.map(function (t) {
      return '<button type="button" class="shipacc-tab' + (state.tab === t.id ? ' active' : '') + '" data-action="switch-tab" data-tab="' + t.id + '">' + esc(t.label) + '</button>';
    }).join('');
  }

  function renderDatalists() {
    var cropOpts = allCropCandidates().map(function (c) {
      return '<option value="' + esc(c) + '">';
    }).join('');
    var destOpts = allDestinationCandidates().map(function (d) {
      return '<option value="' + esc(d) + '">';
    }).join('');
    var unitOpts = UNIT_PRESETS.map(function (u) {
      return '<option value="' + esc(u) + '">';
    }).join('');
    return '<datalist id="shipaccCropList">' + cropOpts + '</datalist>' +
      '<datalist id="shipaccDestList">' + destOpts + '</datalist>' +
      '<datalist id="shipaccUnitList">' + unitOpts + '</datalist>';
  }

  function renderPhotoUploader(photos, targetKey) {
    var list = Array.isArray(photos) ? photos : [];
    var thumbs = list.map(function (src, idx) {
      return '<div class="shipacc-photo-item">' +
        '<img src="' + esc(src) + '" alt="添付写真" data-action="zoom-photo" data-src="' + esc(src) + '">' +
        '<button type="button" class="shipacc-photo-del" data-action="remove-photo" data-target="' + esc(targetKey) + '" data-idx="' + idx + '" title="削除">×</button>' +
      '</div>';
    }).join('');
    return '<div class="shipacc-photo-actions">' +
      '<label class="shipacc-btn shipacc-btn-blue shipacc-btn-sm" style="cursor:pointer;">' +
        '📷 カメラで撮影' +
        '<input type="file" accept="image/*" capture="environment" data-photo-target="' + esc(targetKey) + '" style="display:none;">' +
      '</label>' +
      '<label class="shipacc-btn shipacc-btn-sm" style="cursor:pointer;">' +
        '🖼️ 写真を選ぶ' +
        '<input type="file" accept="image/*" multiple data-photo-target="' + esc(targetKey) + '" style="display:none;">' +
      '</label>' +
      '<span style="font-size:11px;color:#64748b;align-self:center;">最大' + MAX_PHOTOS + '枚（自動圧縮）</span>' +
    '</div>' +
    (thumbs ? '<div class="shipacc-photo-grid">' + thumbs + '</div>' : '');
  }

  /**
   * 取引先（出荷先）ピッカー（位置情報なし）
   */
  function renderPartnerSelect(opts) {
    opts = opts || {};
    var curVal = String(opts.value || '').trim();
    var cands = allDestinationCandidates();
    if (curVal && cands.indexOf(curVal) < 0) cands.unshift(curVal);
    var partnerByName = {};
    (state.partners || []).forEach(function (p) {
      partnerByName[p.name] = p;
    });
    var emptyLabel = opts.emptyLabel || '取引先（出荷先）を選択...';
    var optionsHtml = '<option value="">' + esc(emptyLabel) + '</option>' +
      cands.map(function (name) {
        var pt = partnerByName[name];
        var label = pt && pt.category ? (name + '（' + pt.category + '）') : name;
        return '<option value="' + esc(name) + '"' + (curVal === name ? ' selected' : '') + '>' + esc(label) + '</option>';
      }).join('');
    return '<div class="shipacc-dest-picker">' +
      '<select class="shipacc-select" ' + (opts.selectAttr || '') + '>' + optionsHtml + '</select>' +
      '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="open-quick-partner" data-target="' + esc(opts.targetKey || '') + '">＋ 取引先を追加</button>' +
    '</div>';
  }

  function isQuickPresetActive(preset, curVal) {
    var v = String(curVal || '').trim();
    if (!v) return false;
    if (preset.key === 'ja') return v === 'JA';
    if (preset.key === 'market') return v === '市場';
    if (preset.key === 'sukitoku') return v === 'すきとく' || v === 'すきとく市';
    if (preset.key === 'sanchoku') return v.indexOf('産直市') === 0;
    return false;
  }

  function renderQuickDestBar(targetKey, currentValue) {
    var btns = QUICK_DEST_PRESETS.map(function (p) {
      var active = isQuickPresetActive(p, currentValue);
      return '<button type="button" class="shipacc-quick-dest-btn' + (active ? ' is-active' : '') + '" data-action="quick-dest-preset" data-preset="' + esc(p.key) + '" data-target="' + esc(targetKey || '') + '">' + esc(p.label) + '</button>';
    }).join('');
    return '<div class="shipacc-quick-dest-bar">' +
      '<span class="shipacc-quick-dest-label">⚡ クイック出荷先:</span>' +
      btns +
    '</div>';
  }

  // ==================================================================
  // 取引先位置情報ユーティリティ
  // ==================================================================
  function parseLatLngFromText(raw) {
    var s = String(raw || '').trim();
    if (!s) return null;
    var patterns = [
      /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
      /[?&](?:q|query|ll|destination)=(-?\d+(?:\.\d+)?)[,%2C\s]+(-?\d+(?:\.\d+)?)/i,
      /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
      /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/
    ];
    for (var i = 0; i < patterns.length; i++) {
      var m = s.match(patterns[i]);
      if (m) {
        var lat = Number(m[1]);
        var lng = Number(m[2]);
        if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
          return {
            lat: Math.round(lat * 1e6) / 1e6,
            lng: Math.round(lng * 1e6) / 1e6
          };
        }
      }
    }
    return null;
  }

  async function resolveMapUrlCoords(rawUrl) {
    var s = String(rawUrl || '').trim();
    if (!s) return null;
    var direct = parseLatLngFromText(s);
    if (direct) return direct;
    var urlMatch = s.match(/https?:\/\/[^\s]+/);
    if (!urlMatch) return null;
    try {
      var res = await callApi('getMapCoordinates', { url: urlMatch[0] });
      if (res && res.success && res.lat != null && res.lng != null) {
        var lat = Number(res.lat);
        var lng = Number(res.lng);
        if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
          return {
            lat: Math.round(lat * 1e6) / 1e6,
            lng: Math.round(lng * 1e6) / 1e6
          };
        }
      }
    } catch (e) {}
    return null;
  }

  function buildPartnerMapLinks(partner) {
    if (!partner) return { openUrl: '', navUrl: '' };
    var hasCoord = partner.lat != null && partner.lng != null && Number.isFinite(Number(partner.lat)) && Number.isFinite(Number(partner.lng));
    var latStr = hasCoord ? Number(partner.lat).toFixed(6) : '';
    var lngStr = hasCoord ? Number(partner.lng).toFixed(6) : '';
    var addr = String(partner.address || '').trim();
    var gUrl = String(partner.googleMapsUrl || '').trim();

    var openUrl = '';
    if (/^https?:\/\//i.test(gUrl)) {
      openUrl = gUrl;
    } else if (hasCoord) {
      openUrl = 'https://www.google.com/maps/search/?api=1&query=' + latStr + ',' + lngStr;
    } else if (addr) {
      openUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(addr);
    }

    var navUrl = '';
    if (hasCoord) {
      navUrl = 'https://www.google.com/maps/dir/?api=1&destination=' + latStr + ',' + lngStr + '&travelmode=driving';
    } else if (addr) {
      navUrl = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(addr) + '&travelmode=driving';
    }

    return { openUrl: openUrl, navUrl: navUrl };
  }

  function getCurrentPositionOnce() {
    return new Promise(function (resolve, reject) {
      if (typeof navigator === 'undefined' || !navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
        reject(new Error('この端末・ブラウザでは位置情報取得を利用できません'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        function (pos) {
          var lat = Math.round(pos.coords.latitude * 1e6) / 1e6;
          var lng = Math.round(pos.coords.longitude * 1e6) / 1e6;
          resolve({ lat: lat, lng: lng });
        },
        function (err) {
          var msg = (err && err.code === 1)
            ? '位置情報の利用が許可されていません'
            : '現在地を取得できませんでした';
          reject(new Error(msg));
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
      );
    });
  }

  // ==================================================================
  // 共通: 🏪 取引先マスタタブ（位置情報登録対応）
  // ==================================================================
  function renderPartnersTab() {
    var pf = state.partnerForm;
    var f = String(pf.filter || '').trim().toLowerCase();
    var list = (state.partners || []).filter(function (p) {
      if (!f) return true;
      return [p.name, p.category, p.contactName, p.phone, p.address, p.note].join(' ').toLowerCase().indexOf(f) >= 0;
    });

    var catChips = PARTNER_CATEGORIES.map(function (c) {
      return '<button type="button" class="shipacc-chip is-blue' + (pf.category === c ? ' is-active' : '') + '" data-action="pick-partner-cat" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');

    var rowsHtml = !list.length
      ? '<div class="shipacc-empty">取引先（出荷先）はまだ登録されていません。上のフォームから登録すると、出荷記録や販売入力で選べます。</div>'
      : '<div class="shipacc-list">' + list.map(function (p) {
          var hasLoc = (p.lat != null && p.lng != null) || !!p.googleMapsUrl;
          var links = buildPartnerMapLinks(p);
          return '<div class="shipacc-entry">' +
            '<div class="shipacc-entry-main">' +
              '<div class="shipacc-entry-head">' +
                '<span class="shipacc-entry-title">' + esc(p.name) + '</span>' +
                (p.category ? '<span class="shipacc-badge shipacc-badge-partner">' + esc(p.category) + '</span>' : '') +
                (hasLoc ? '<span class="shipacc-badge shipacc-badge-loc">📍 位置登録済</span>' : '') +
              '</div>' +
              '<div class="shipacc-entry-meta">' +
                ([
                  p.address ? ('住所: ' + p.address) : '',
                  (p.lat != null && p.lng != null) ? ('座標: ' + p.lat + ', ' + p.lng) : '',
                  p.contactName ? ('担当: ' + p.contactName) : '',
                  p.phone ? ('TEL: ' + p.phone) : '',
                  p.note || ''
                ].filter(Boolean).join(' ／ ') || '取引先マスタ登録済み') +
              '</div>' +
            '</div>' +
            '<div class="shipacc-entry-btns" style="flex-wrap:wrap;justify-content:flex-end;">' +
              (links.openUrl ? '<a class="shipacc-btn shipacc-btn-sm" href="' + esc(links.openUrl) + '" target="_blank" rel="noopener noreferrer">🗺️ 地図</a>' : '') +
              (links.navUrl ? '<a class="shipacc-btn shipacc-btn-blue shipacc-btn-sm" href="' + esc(links.navUrl) + '" target="_blank" rel="noopener noreferrer">🚗 ナビ</a>' : '') +
              '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-partner" data-id="' + esc(p.id) + '">編集</button>' +
              '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-partner" data-id="' + esc(p.id) + '">削除</button>' +
            '</div>' +
          '</div>';
        }).join('') + '</div>';

    return '<div class="shipacc-note-box">' +
        '🏪 取引先（出荷先）マスタに位置情報（住所・座標・GoogleマップURL）を登録できます。出荷記録や販売の登録ごとの位置情報入力は不要です。' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>' + (pf.id ? '✏️ 取引先（出荷先）を編集' : '🏪 取引先（出荷先）を新規登録') + '</span>' +
          (pf.id ? '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="cancel-edit-partner">新規登録へ</button>' : '') +
        '</div>' +
        renderQuickDestBar('partner', pf.name) +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>取引先名（出荷先名）*</label><input type="text" class="shipacc-input" placeholder="例: すきとく市、JA直売所" data-partner-field="name" value="' + esc(pf.name) + '"></div>' +
          '<div class="shipacc-field"><label>区分（任意）</label><input type="text" class="shipacc-input" placeholder="例: 直売所、市場" data-partner-field="category" value="' + esc(pf.category) + '"></div>' +
        '</div>' +
        '<div class="shipacc-field" style="margin-bottom:8px;">' +
          '<label>区分プリセット</label>' +
          '<div class="shipacc-chips">' + catChips + '</div>' +
        '</div>' +
        '<div class="shipacc-loc-box">' +
          '<div style="font-size:12px;font-weight:800;color:#0f172a;margin-bottom:6px;">📍 位置情報（任意）</div>' +
          '<div class="shipacc-loc-actions">' +
            '<button type="button" class="shipacc-btn shipacc-btn-sm shipacc-btn-primary" data-action="partner-get-geo">📍 現在地を取得</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-sm shipacc-btn-blue" data-action="partner-pick-map">🗺️ 地図でピン指定</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="partner-parse-url">🔗 URLから座標取得</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="partner-clear-loc">クリア</button>' +
          '</div>' +
          '<div class="shipacc-grid">' +
            '<div class="shipacc-field"><label>住所</label><input type="text" class="shipacc-input" placeholder="例: 徳島県〇〇市..." data-partner-field="address" value="' + esc(pf.address) + '"></div>' +
            '<div class="shipacc-field"><label>GoogleマップURL</label><input type="url" class="shipacc-input" placeholder="https://maps.app.goo.gl/..." data-partner-field="googleMapsUrl" value="' + esc(pf.googleMapsUrl) + '"></div>' +
          '</div>' +
          '<div class="shipacc-grid" style="margin-bottom:0;">' +
            '<div class="shipacc-field"><label>緯度 (lat)</label><input type="number" inputmode="decimal" step="any" class="shipacc-input shipacc-input-num" placeholder="例: 34.070300" data-partner-field="lat" value="' + esc(pf.lat) + '"></div>' +
            '<div class="shipacc-field"><label>経度 (lng)</label><input type="number" inputmode="decimal" step="any" class="shipacc-input shipacc-input-num" placeholder="例: 134.554800" data-partner-field="lng" value="' + esc(pf.lng) + '"></div>' +
          '</div>' +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>担当者名（任意）</label><input type="text" class="shipacc-input" placeholder="例: 田中様" data-partner-field="contactName" value="' + esc(pf.contactName) + '"></div>' +
          '<div class="shipacc-field"><label>電話番号（任意）</label><input type="tel" class="shipacc-input" placeholder="例: 088-000-0000" data-partner-field="phone" value="' + esc(pf.phone) + '"></div>' +
          '<div class="shipacc-field"><label>備考（任意）</label><input type="text" class="shipacc-input" placeholder="締日・メモなど" data-partner-field="note" value="' + esc(pf.note) + '"></div>' +
        '</div>' +
        '<div style="display:flex;justify-content:flex-end;">' +
          '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="save-partner"' + (state.saving ? ' disabled' : '') + '>' +
            (state.saving ? '保存中...' : (pf.id ? '💾 取引先を更新する' : '💾 取引先を登録する')) +
          '</button>' +
        '</div>' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>📋 登録済み取引先一覧（' + state.partners.length + '件）</span>' +
          '<input type="search" class="shipacc-input" style="max-width:220px;padding:6px 9px;font-size:13px;" placeholder="🔍 取引先を検索..." data-partner-field="filter" value="' + esc(pf.filter) + '">' +
        '</div>' +
        rowsHtml +
      '</div>';
  }

  // ==================================================================
  // セクション1: 📦 出荷記録
  // ==================================================================
  function renderShipListView() {
    var lf = state.shipListFilter;
    var destCounts = {};
    var allPieces = 0;
    (state.shipments || []).forEach(function (s) {
      allPieces += Number(s.totalPieces) || 0;
      var d = s.destination || '未設定';
      destCounts[d] = (destCounts[d] || 0) + (Number(s.totalPieces) || 0);
    });
    allPieces = Math.round(allPieces * 1000) / 1000;

    var q = String(lf.q || '').trim().toLowerCase();
    var filtered = (state.shipments || []).filter(function (s) {
      if (lf.destination !== 'ALL' && (s.destination || '未設定') !== lf.destination) return false;
      if (q && [s.shipDate, s.destination, s.cropName, s.note, s.recordedBy].join(' ').toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var filteredPieces = 0;
    filtered.forEach(function (s) { filteredPieces += Number(s.totalPieces) || 0; });
    filteredPieces = Math.round(filteredPieces * 1000) / 1000;

    var destChips = '<div class="shipacc-chips" style="margin-bottom:8px;">' +
      '<button type="button" class="shipacc-chip is-green' + (lf.destination === 'ALL' ? ' is-active' : '') + '" data-action="ship-list-dest" data-dest="ALL">すべて (' + esc(fmtQty(allPieces)) + '個)</button>' +
      Object.keys(destCounts).map(function (d) {
        return '<button type="button" class="shipacc-chip is-green' + (lf.destination === d ? ' is-active' : '') + '" data-action="ship-list-dest" data-dest="' + esc(d) + '">' + esc(d) + ' (' + esc(fmtQty(destCounts[d])) + '個)</button>';
      }).join('') +
    '</div>';

    var listHtml = !state.shipments.length
      ? '<div class="shipacc-empty">' +
          esc(formatYmLabel(state.ym)) + ' の出荷記録はまだありません。<br><br>' +
          '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="open-ship-add">＋ 最初の出荷記録を追加</button>' +
        '</div>'
      : renderShipmentList(filtered);

    return '<div class="shipacc-card">' +
      '<div class="shipacc-action-bar">' +
        '<div class="shipacc-add-actions">' +
          '<button type="button" class="shipacc-btn shipacc-btn-blue" data-action="open-ja-slip">📷 JA伝票を撮影して記録</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="open-ship-add">＋ 出荷記録を追加</button>' +
        '</div>' +
        '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="export-ship-csv">📥 出荷CSV</button>' +
      '</div>' +
      '<div class="shipacc-card-title" style="margin-bottom:6px;">' +
        '<span>📋 ' + esc(formatYmLabel(state.ym)) + ' の出荷記録一覧（' + filtered.length + '件 / 総合計 ' + esc(fmtQty(filteredPieces)) + '個）</span>' +
      '</div>' +
      destChips +
      '<div style="margin-bottom:10px;">' +
        '<input type="search" class="shipacc-input" style="padding:7px 10px;font-size:14px;" placeholder="🔍 作物名・出荷先・メモで絞り込み..." data-ship-list-search value="' + esc(lf.q) + '">' +
      '</div>' +
      listHtml +
    '</div>';
  }

  function renderShipAddView() {
    var sf = state.shipForm;
    var destCands = allDestinationCandidates();
    var qFilter = String(sf.filter || '').trim().toLowerCase();
    var selectedDest = String(sf.destination || '').trim();

    var filteredPresets = (state.packPresets || []).filter(function (p) {
      if (selectedDest && !sf.showAllPresets && p.destination && p.destination !== selectedDest) {
        return false;
      }
      if (!qFilter) return true;
      return [p.cropName, p.destination, p.unitLabel, p.note].join(' ').toLowerCase().indexOf(qFilter) >= 0;
    });

    if (!filteredPresets.length && (!sf.customLines || !sf.customLines.length)) {
      sf.customLines = [createCustomShipLine()];
    }

    var draft = computeShipDraft();

    var destChipsHtml = destCands.length
      ? '<div class="shipacc-chips" style="margin-bottom:8px;">' +
          destCands.map(function (d) {
            return '<button type="button" class="shipacc-chip is-green' + (selectedDest === d ? ' is-active' : '') + '" data-action="pick-ship-dest" data-dest="' + esc(d) + '">' + esc(d) + '</button>';
          }).join('') +
        '</div>'
      : '';

    var presetRowsHtml = '';
    if (!filteredPresets.length) {
      presetRowsHtml = '<div style="font-size:12px;color:#64748b;padding:4px 0 6px;">' +
        (state.packPresets.length
          ? 'この出荷先に一致する単位・入り数プリセットがありません。下の自由入力から登録するか「すべて表示」を有効にしてください。'
          : 'プリセット未登録のため、下の入力行から作物・単位・入り数を指定して登録できます（「プリセット保存」チェックで次回から自動表示されます）。') +
      '</div>';
    } else {
      presetRowsHtml = '<div class="shipacc-slip-list">' + filteredPresets.map(function (p) {
        var inp = getShipPresetInput(p);
        var q = parseNum(inp.quantity) || 0;
        var pack = parseNum(inp.packCount);
        var validPack = (pack != null && pack > 0) ? pack : (p.packCount || 1);
        var pieces = q > 0 ? Math.round(q * validPack * 1000) / 1000 : 0;
        var allocKey = 'preset:' + p.id;
        var allocSt = sf.lotAllocations && sf.lotAllocations[allocKey];
        var showPicker = q > 0 || (allocSt && allocSt.items && allocSt.items.length > 0);
        return '<div class="shipacc-ship-row' + (q > 0 ? ' has-qty' : '') + '" style="flex-direction:column;align-items:stretch;gap:6px;">' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '<div class="shipacc-slip-info">' +
              '<div class="shipacc-slip-name">' + esc(p.cropName) + '</div>' +
              '<div class="shipacc-slip-meta">' +
                (p.destination ? ('出荷先: ' + esc(p.destination)) : '全出荷先共通') +
                (p.note ? (' ・ ' + esc(p.note)) : '') +
              '</div>' +
            '</div>' +
            '<label class="shipacc-inline-field">単位' +
              '<input type="text" class="shipacc-inline-unit" list="shipaccUnitList" data-ship-preset-field="unitLabel" data-id="' + esc(p.id) + '" value="' + esc(inp.unitLabel) + '">' +
            '</label>' +
            '<label class="shipacc-inline-field">入り数' +
              '<input type="number" inputmode="decimal" min="0.001" step="any" class="shipacc-inline-num" data-ship-preset-field="packCount" data-id="' + esc(p.id) + '" value="' + esc(inp.packCount) + '">' +
            '</label>' +
            '<div class="shipacc-qty-ctrl">' +
              '<button type="button" class="shipacc-step-btn" data-action="step-ship-qty" data-id="' + esc(p.id) + '" data-delta="-1">−</button>' +
              '<input type="number" class="shipacc-qty-input" inputmode="decimal" min="0" step="any" placeholder="0" data-ship-preset-field="quantity" data-id="' + esc(p.id) + '" value="' + esc(inp.quantity) + '">' +
              '<button type="button" class="shipacc-step-btn" data-action="step-ship-qty" data-id="' + esc(p.id) + '" data-delta="1">＋</button>' +
            '</div>' +
            '<div class="shipacc-pieces-badge" data-ship-pieces="' + esc(p.id) + '">' + (q > 0 ? ('計 ' + esc(fmtQty(pieces)) + '個') : '—') + '</div>' +
          '</div>' +
          (showPicker ? renderLotPickerBlock({
            scope: 'ship',
            key: allocKey,
            cropName: p.cropName,
            refDate: sf.shipDate,
            totalPieces: pieces,
            allocState: allocSt
          }) : '') +
        '</div>';
      }).join('') + '</div>';
    }

    var customHtml = (sf.customLines || []).map(function (c, idx) {
      var q = parseNum(c.quantity) || 0;
      var pack = c.packCount === '' ? 1 : (parseNum(c.packCount) || 0);
      var pcs = (q > 0 && pack > 0) ? Math.round(q * pack * 1000) / 1000 : 0;
      var cAllocKey = 'custom:' + c.uid;
      var cAllocSt = sf.lotAllocations && sf.lotAllocations[cAllocKey];
      return '<div class="shipacc-custom-row">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
          '<strong style="font-size:12px;color:#166534;">作物を直接入力 #' + (idx + 1) + '</strong>' +
          '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="remove-ship-custom" data-uid="' + esc(c.uid) + '">削除</button>' +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>作物名 *</label><input type="text" class="shipacc-input" list="shipaccCropList" placeholder="例: キャベツ" data-ship-custom-field="cropName" data-uid="' + esc(c.uid) + '" value="' + esc(c.cropName) + '"></div>' +
          '<div class="shipacc-field"><label>出荷数 *</label><input type="number" inputmode="decimal" min="0" step="any" class="shipacc-input shipacc-input-num" placeholder="0" data-ship-custom-field="quantity" data-uid="' + esc(c.uid) + '" value="' + esc(c.quantity) + '"></div>' +
          '<div class="shipacc-field"><label>単位 *</label><input type="text" class="shipacc-input" list="shipaccUnitList" placeholder="箱 / 個 / 袋" data-ship-custom-field="unitLabel" data-uid="' + esc(c.uid) + '" value="' + esc(c.unitLabel) + '"></div>' +
          '<div class="shipacc-field"><label>入り数（1単位あたり個数）*</label><input type="number" inputmode="decimal" min="0.001" step="any" class="shipacc-input shipacc-input-num" placeholder="1" data-ship-custom-field="packCount" data-uid="' + esc(c.uid) + '" value="' + esc(c.packCount) + '"></div>' +
        '</div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<label style="font-size:12px;display:inline-flex;align-items:center;gap:5px;cursor:pointer;">' +
            '<input type="checkbox" data-ship-custom-field="saveToPreset" data-uid="' + esc(c.uid) + '"' + (c.saveToPreset ? ' checked' : '') + '> この単位・入り数をプリセット保存する' +
          '</label>' +
          '<strong style="color:#15803d;" data-ship-custom-pieces="' + esc(c.uid) + '">総個数: ' + esc(fmtQty(pcs)) + '個</strong>' +
        '</div>' +
        (c.cropName || q > 0 ? renderLotPickerBlock({
          scope: 'ship',
          key: cAllocKey,
          cropName: c.cropName,
          refDate: sf.shipDate,
          totalPieces: pcs,
          allocState: cAllocSt
        }) : '') +
      '</div>';
    }).join('');

    return '<div class="shipacc-form-nav">' +
        '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="close-ship-add">← 記録一覧に戻る</button>' +
        '<span class="shipacc-form-nav-title">📦 出荷記録を追加</span>' +
        '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="switch-ship-tab" data-tab="presets">⚙️ 単位・入り数</button>' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>出荷日 *</label><input type="date" class="shipacc-input" data-ship-meta="shipDate" value="' + esc(sf.shipDate) + '"></div>' +
          '<div class="shipacc-field"><label>出荷先（取引先）*</label>' +
            renderPartnerSelect({
              value: sf.destination,
              selectAttr: 'data-ship-dest-select',
              targetKey: 'ship',
              emptyLabel: '取引先（出荷先）を選択...'
            }) +
          '</div>' +
        '</div>' +
        renderQuickDestBar('ship', sf.destination) +
        destChipsHtml +
        '<div class="shipacc-field" style="margin-bottom:10px;"><label>備考（任意）</label><input type="text" class="shipacc-input" placeholder="メモなど" data-ship-meta="note" value="' + esc(sf.note) + '"></div>' +
        '<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap;">' +
          '<input type="search" class="shipacc-input" style="flex:1;min-width:150px;" placeholder="🔍 作物・出荷先で絞り込み..." data-ship-meta="filter" value="' + esc(sf.filter) + '">' +
          (selectedDest && state.packPresets.length
            ? '<label style="font-size:12px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap;">' +
                '<input type="checkbox" data-ship-meta-check="showAllPresets"' + (sf.showAllPresets ? ' checked' : '') + '> すべて表示' +
              '</label>'
            : '') +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="add-ship-custom">＋ 作物を追加</button>' +
        '</div>' +
        presetRowsHtml +
        customHtml +
        '<div class="shipacc-submit-bar">' +
          '<div class="shipacc-submit-total">' +
            '入力 <span id="shipaccShipCount">' + draft.activeCount + '</span>品目 / 総合個数 <strong id="shipaccShipTotalPieces">' + esc(fmtQty(draft.totalPieces)) + '個</strong>' +
          '</div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" class="shipacc-btn" data-action="close-ship-add">一覧へ戻る</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="save-shipments"' + (state.saving ? ' disabled' : '') + '>' +
              (state.saving ? '記録中...' : '💾 出荷を記録する') +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderShipmentList(items) {
    if (!items || !items.length) {
      return '<div class="shipacc-empty">この条件の出荷記録はまだありません</div>';
    }
    return '<div class="shipacc-list">' + items.map(function (s) {
      return '<div class="shipacc-entry">' +
        '<div class="shipacc-entry-main">' +
          '<div class="shipacc-entry-head">' +
            '<span class="shipacc-badge shipacc-badge-sale">' + esc(s.destination || '未設定') + '</span>' +
            '<span class="shipacc-entry-title">' + esc(s.cropName) + '</span>' +
            '<span style="font-size:12px;color:#475569;">' + esc(formatYmdWithWeekday(s.shipDate)) + '</span>' +
            renderLotBadgesHtml(s.lotUsages, s.id) +
          '</div>' +
          '<div class="shipacc-entry-meta">' +
            esc(fmtQty(s.quantity)) + esc(s.unitLabel) + ' × ' + esc(fmtQty(s.packCount)) + '個入 ＝ <b>' + esc(fmtQty(s.totalPieces)) + '個</b>' +
            (s.note ? (' ／ ' + esc(s.note)) : '') +
            (s.recordedBy ? (' （記録: ' + esc(s.recordedBy) + '）') : '') +
          '</div>' +
        '</div>' +
        '<div class="shipacc-entry-right">' +
          '<div class="shipacc-amount is-sale">' + esc(fmtQty(s.totalPieces)) + '個</div>' +
          '<div class="shipacc-entry-btns">' +
            '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-shipment" data-id="' + esc(s.id) + '">編集</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-shipment" data-id="' + esc(s.id) + '">削除</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  function renderShipSummaryTab() {
    var f = state.shipSummaryFilter;
    var qCrop = String(f.crop || '').trim().toLowerCase();
    var allDests = [];
    var seenD = {};
    (state.shipments || []).forEach(function (s) {
      var d = s.destination || '未設定';
      if (!seenD[d]) { seenD[d] = true; allDests.push(d); }
    });

    var filtered = (state.shipments || []).filter(function (s) {
      if (f.destination !== 'ALL' && (s.destination || '未設定') !== f.destination) return false;
      if (qCrop && [s.cropName, s.destination, s.note].join(' ').toLowerCase().indexOf(qCrop) < 0) return false;
      return true;
    });

    var grandPieces = 0;
    filtered.forEach(function (s) { grandPieces += Number(s.totalPieces) || 0; });
    grandPieces = Math.round(grandPieces * 1000) / 1000;

    // 1. 作物別総合個数
    var cropMap = {};
    filtered.forEach(function (s) {
      var c = s.cropName || '未設定';
      if (!cropMap[c]) cropMap[c] = { cropName: c, count: 0, totalPieces: 0, unitSums: {} };
      cropMap[c].count += 1;
      cropMap[c].totalPieces += Number(s.totalPieces) || 0;
      var u = s.unitLabel || '個';
      cropMap[c].unitSums[u] = (cropMap[c].unitSums[u] || 0) + (Number(s.quantity) || 0);
    });
    var cropRows = Object.keys(cropMap).map(function (k) { return cropMap[k]; })
      .sort(function (a, b) { return b.totalPieces - a.totalPieces; });

    var cropTableHtml = !cropRows.length
      ? '<div class="shipacc-empty">出荷記録がありません</div>'
      : '<div class="shipacc-table-wrap"><table class="shipacc-table"><thead><tr><th>作物名</th><th class="is-num">件数</th><th>単位別数量</th><th class="is-num">総合個数</th><th>構成比</th></tr></thead><tbody>' +
        cropRows.map(function (r) {
          var pct = grandPieces > 0 ? Math.round((r.totalPieces / grandPieces) * 100) : 0;
          var unitStr = Object.keys(r.unitSums).map(function (u) {
            return fmtQty(r.unitSums[u]) + u;
          }).join(' / ');
          return '<tr>' +
            '<td><b>' + esc(r.cropName) + '</b></td>' +
            '<td class="is-num">' + r.count + '件</td>' +
            '<td>' + esc(unitStr) + '</td>' +
            '<td class="is-num" style="color:#047857;font-weight:800;">' + esc(fmtQty(r.totalPieces)) + '個</td>' +
            '<td><span class="shipacc-bar-track"><span class="shipacc-bar-fill" style="width:' + pct + '%;"></span></span> ' + pct + '%</td>' +
          '</tr>';
        }).join('') +
        '<tr style="background:#f0fdf4;font-weight:800;">' +
          '<td>合計</td><td class="is-num">' + filtered.length + '件</td><td>—</td>' +
          '<td class="is-num" style="color:#047857;">' + esc(fmtQty(grandPieces)) + '個</td><td>100%</td>' +
        '</tr>' +
        '</tbody></table></div>';

    // 2. 出荷先別 × 作物別
    var destMap = {};
    filtered.forEach(function (s) {
      var d = s.destination || '未設定';
      if (!destMap[d]) destMap[d] = { destination: d, count: 0, totalPieces: 0, crops: {} };
      destMap[d].count += 1;
      destMap[d].totalPieces += Number(s.totalPieces) || 0;
      var c = s.cropName || '未設定';
      if (!destMap[d].crops[c]) destMap[d].crops[c] = { cropName: c, totalPieces: 0, unitSums: {} };
      destMap[d].crops[c].totalPieces += Number(s.totalPieces) || 0;
      var u = s.unitLabel || '個';
      destMap[d].crops[c].unitSums[u] = (destMap[d].crops[c].unitSums[u] || 0) + (Number(s.quantity) || 0);
    });
    var destRows = Object.keys(destMap).map(function (k) { return destMap[k]; })
      .sort(function (a, b) { return b.totalPieces - a.totalPieces; });

    var destCardsHtml = !destRows.length
      ? '<div class="shipacc-empty">出荷先データがありません</div>'
      : destRows.map(function (dr) {
          var subCrops = Object.keys(dr.crops).map(function (ck) { return dr.crops[ck]; })
            .sort(function (a, b) { return b.totalPieces - a.totalPieces; });
          return '<div class="shipacc-date-group">' +
            '<div class="shipacc-date-head">' +
              '<span>🏪 ' + esc(dr.destination) + '（' + dr.count + '件）</span>' +
              '<span class="shipacc-pieces-badge">計 ' + esc(fmtQty(dr.totalPieces)) + '個</span>' +
            '</div>' +
            '<div class="shipacc-table-wrap"><table class="shipacc-table"><thead><tr><th>作物</th><th>出荷数量</th><th class="is-num">総合個数</th></tr></thead><tbody>' +
            subCrops.map(function (cr) {
              var uStr = Object.keys(cr.unitSums).map(function (u) { return fmtQty(cr.unitSums[u]) + u; }).join(' / ');
              return '<tr><td><b>' + esc(cr.cropName) + '</b></td><td>' + esc(uStr) + '</td><td class="is-num" style="color:#047857;font-weight:800;">' + esc(fmtQty(cr.totalPieces)) + '個</td></tr>';
            }).join('') +
            '</tbody></table></div>' +
          '</div>';
        }).join('');

    // 3. 日付別クロス集計 & 日別明細
    var cropCols = cropRows.map(function (r) { return r.cropName; });
    var dateMap = {};
    filtered.forEach(function (s) {
      var d = s.shipDate;
      if (!dateMap[d]) dateMap[d] = { date: d, totalPieces: 0, byCrop: {}, items: [] };
      dateMap[d].totalPieces += Number(s.totalPieces) || 0;
      dateMap[d].byCrop[s.cropName] = (dateMap[d].byCrop[s.cropName] || 0) + (Number(s.totalPieces) || 0);
      dateMap[d].items.push(s);
    });
    var dateRows = Object.keys(dateMap).map(function (d) { return dateMap[d]; })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; });

    var matrixHtml = !dateRows.length
      ? '<div class="shipacc-empty">日付別データがありません</div>'
      : '<div class="shipacc-table-wrap"><table class="shipacc-table"><thead><tr><th>出荷日</th>' +
          cropCols.map(function (cn) { return '<th class="is-num">' + esc(cn) + '</th>'; }).join('') +
          '<th class="is-num">日計(個)</th></tr></thead><tbody>' +
          dateRows.map(function (dr) {
            return '<tr>' +
              '<td><b>' + esc(formatYmdWithWeekday(dr.date)) + '</b></td>' +
              cropCols.map(function (cn) {
                var v = dr.byCrop[cn] || 0;
                return '<td class="is-num">' + (v > 0 ? esc(fmtQty(v)) : '—') + '</td>';
              }).join('') +
              '<td class="is-num" style="color:#047857;font-weight:800;">' + esc(fmtQty(dr.totalPieces)) + '個</td>' +
            '</tr>';
          }).join('') +
          '<tr style="background:#f0fdf4;font-weight:800;">' +
            '<td>総合計</td>' +
            cropCols.map(function (cn) {
              return '<td class="is-num">' + esc(fmtQty(cropMap[cn].totalPieces)) + '</td>';
            }).join('') +
            '<td class="is-num" style="color:#047857;">' + esc(fmtQty(grandPieces)) + '個</td>' +
          '</tr>' +
        '</tbody></table></div>';

    var dateGroupsHtml = !dateRows.length
      ? ''
      : dateRows.map(function (dr) {
          return '<div class="shipacc-date-group">' +
            '<div class="shipacc-date-head">' +
              '<span>📅 ' + esc(formatYmdWithWeekday(dr.date)) + '（' + dr.items.length + '件）</span>' +
              '<span class="shipacc-pieces-badge">日計 ' + esc(fmtQty(dr.totalPieces)) + '個</span>' +
            '</div>' +
            '<div class="shipacc-date-items">' +
              dr.items.map(function (s) {
                return '<div class="shipacc-entry">' +
                  '<div class="shipacc-entry-main">' +
                    '<div class="shipacc-entry-head">' +
                      '<span class="shipacc-badge shipacc-badge-sale">' + esc(s.destination || '未設定') + '</span>' +
                      '<span class="shipacc-entry-title">' + esc(s.cropName) + '</span>' +
                      renderLotBadgesHtml(s.lotUsages, s.id) +
                    '</div>' +
                    '<div class="shipacc-entry-meta">' +
                      esc(fmtQty(s.quantity)) + esc(s.unitLabel) + ' × ' + esc(fmtQty(s.packCount)) + '個入 ＝ <b>' + esc(fmtQty(s.totalPieces)) + '個</b>' +
                      (s.note ? (' ／ ' + esc(s.note)) : '') +
                    '</div>' +
                  '</div>' +
                  '<div class="shipacc-entry-right">' +
                    '<div class="shipacc-amount is-sale">' + esc(fmtQty(s.totalPieces)) + '個</div>' +
                    '<div class="shipacc-entry-btns">' +
                      '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-shipment" data-id="' + esc(s.id) + '">編集</button>' +
                      '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-shipment" data-id="' + esc(s.id) + '">削除</button>' +
                    '</div>' +
                  '</div>' +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>';
        }).join('');

    var destFilterChips = '<div class="shipacc-chips">' +
      '<button type="button" class="shipacc-chip is-green' + (f.destination === 'ALL' ? ' is-active' : '') + '" data-action="ship-summary-dest" data-dest="ALL">すべて</button>' +
      allDests.map(function (d) {
        return '<button type="button" class="shipacc-chip is-green' + (f.destination === d ? ' is-active' : '') + '" data-action="ship-summary-dest" data-dest="' + esc(d) + '">' + esc(d) + '</button>';
      }).join('') +
    '</div>';

    return '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>📊 ' + esc(formatYmLabel(state.ym)) + ' 出荷総合個数サマリー</span>' +
          '<button type="button" class="shipacc-btn shipacc-btn-primary shipacc-btn-sm" data-action="export-ship-csv">📥 出荷CSV出力</button>' +
        '</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">' +
          destFilterChips +
          '<input type="search" class="shipacc-input" style="flex:1;min-width:150px;padding:7px 10px;font-size:14px;" placeholder="🔍 作物名で絞り込み..." data-ship-summary-search value="' + esc(f.crop) + '">' +
        '</div>' +
        '<div style="font-weight:800;font-size:13px;color:#047857;margin:6px 0;">🥬 作物別 総合個数</div>' +
        cropTableHtml +
        '<div style="font-weight:800;font-size:13px;color:#1d4ed8;margin:14px 0 6px;">🏪 出荷先別 内訳</div>' +
        destCardsHtml +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title"><span>📅 日付別 出荷個数（総合計: ' + esc(fmtQty(grandPieces)) + '個）</span></div>' +
        matrixHtml +
        '<div style="margin-top:12px;">' + dateGroupsHtml + '</div>' +
      '</div>';
  }

  function renderShipPresetsTab() {
    var pf = state.packPresetForm;
    var f = String(pf.filter || '').trim().toLowerCase();
    var list = (state.packPresets || []).filter(function (p) {
      if (!f) return true;
      return [p.cropName, p.destination, p.unitLabel, p.note].join(' ').toLowerCase().indexOf(f) >= 0;
    });

    var unitChips = UNIT_PRESETS.map(function (u) {
      return '<button type="button" class="shipacc-chip is-green' + (pf.unitLabel === u ? ' is-active' : '') + '" data-action="pick-preset-unit" data-unit="' + esc(u) + '">' + esc(u) + '</button>';
    }).join('');

    var rowsHtml = !list.length
      ? '<div class="shipacc-empty">単位・入り数プリセットはまだ登録されていません。上のフォームから登録できます。</div>'
      : '<div class="shipacc-list">' + list.map(function (p) {
          return '<div class="shipacc-entry">' +
            '<div class="shipacc-entry-main">' +
              '<div class="shipacc-entry-head">' +
                '<span class="shipacc-entry-title">' + esc(p.cropName) + '</span>' +
                '<span class="shipacc-badge shipacc-badge-sale">1' + esc(p.unitLabel) + ' ＝ ' + esc(fmtQty(p.packCount)) + '個入</span>' +
              '</div>' +
              '<div class="shipacc-entry-meta">' +
                [
                  p.destination ? ('出荷先: ' + p.destination) : '全出荷先共通',
                  p.note || ''
                ].filter(Boolean).join(' ／ ') +
              '</div>' +
            '</div>' +
            '<div class="shipacc-entry-btns">' +
              '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-pack-preset" data-id="' + esc(p.id) + '">編集</button>' +
              '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-pack-preset" data-id="' + esc(p.id) + '">削除</button>' +
            '</div>' +
          '</div>';
        }).join('') + '</div>';

    return '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>' + (pf.id ? '✏️ 単位・入り数を編集' : '⚙️ 出荷単位・入り数プリセット登録') + '</span>' +
          (pf.id ? '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="cancel-edit-preset">新規登録へ</button>' : '') +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>作物名 *</label><input type="text" class="shipacc-input" list="shipaccCropList" placeholder="例: キャベツ" data-preset-field="cropName" value="' + esc(pf.cropName) + '"></div>' +
          '<div class="shipacc-field"><label>出荷単位 *</label><input type="text" class="shipacc-input" list="shipaccUnitList" placeholder="例: 箱、ケース、袋" data-preset-field="unitLabel" value="' + esc(pf.unitLabel) + '"></div>' +
          '<div class="shipacc-field"><label>入り数（1単位あたりの個数）*</label><input type="number" inputmode="decimal" min="0.001" step="any" class="shipacc-input shipacc-input-num" placeholder="例: 8" data-preset-field="packCount" value="' + esc(pf.packCount) + '"></div>' +
        '</div>' +
        '<div class="shipacc-field" style="margin-bottom:8px;">' +
          '<label>単位プリセット</label>' +
          '<div class="shipacc-chips">' + unitChips + '</div>' +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>出荷先（取引先・空欄で共通）</label>' +
            renderPartnerSelect({
              value: pf.destination,
              selectAttr: 'data-preset-dest-select',
              targetKey: 'preset',
              emptyLabel: '全出荷先共通'
            }) +
          '</div>' +
          '<div class="shipacc-field"><label>備考（任意）</label><input type="text" class="shipacc-input" placeholder="規格・メモなど" data-preset-field="note" value="' + esc(pf.note) + '"></div>' +
        '</div>' +
        '<div style="display:flex;justify-content:flex-end;">' +
          '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="save-pack-preset"' + (state.saving ? ' disabled' : '') + '>' +
            (state.saving ? '保存中...' : (pf.id ? '💾 プリセットを更新する' : '💾 プリセットを登録する')) +
          '</button>' +
        '</div>' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>📋 登録済み単位・入り数（' + state.packPresets.length + '件）</span>' +
          '<input type="search" class="shipacc-input" style="max-width:220px;padding:6px 9px;font-size:13px;" placeholder="🔍 絞り込み..." data-preset-field="filter" value="' + esc(pf.filter) + '">' +
        '</div>' +
        rowsHtml +
      '</div>' +
      renderJaSizeMasterCard();
  }

  function renderJaSizeMasterCard() {
    var jf = state.jaSizeForm || { id: '', cropName: '', packs: {}, note: '' };
    var list = state.jaSizeMasters || [];

    var packInputsHtml = JA_SIZE_ORDER.map(function (sz) {
      var val = (jf.packs && jf.packs[sz] != null) ? jf.packs[sz] : '';
      return '<div class="shipacc-field">' +
        '<label>' + esc(sz) + '</label>' +
        '<input type="number" inputmode="decimal" min="0.001" step="any" class="shipacc-input shipacc-input-num" placeholder="—" data-jasize-pack="' + esc(sz) + '" value="' + esc(val) + '">' +
      '</div>';
    }).join('');

    var listHtml = !list.length
      ? '<div class="shipacc-empty" style="padding:12px;">JA伝票のサイズ別入り数マスタはまだ登録されていません。伝票読取時にも自動登録されます。</div>'
      : '<div class="shipacc-list" style="margin-top:10px;">' + list.map(function (m) {
          var sizeTxt = (m.sizes || []).map(function (s) { return s.size + ':' + fmtQty(s.packCount); }).join(' / ');
          return '<div class="shipacc-entry">' +
            '<div class="shipacc-entry-main">' +
              '<div class="shipacc-entry-head">' +
                '<span class="shipacc-entry-title">' + esc(m.cropName) + '</span>' +
              '</div>' +
              '<div class="shipacc-entry-meta">' +
                esc(sizeTxt || '未設定') + (m.note ? (' ／ ' + esc(m.note)) : '') +
              '</div>' +
            '</div>' +
            '<div class="shipacc-entry-btns">' +
              '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-ja-size-master" data-id="' + esc(m.id) + '">編集</button>' +
              '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-ja-size-master" data-id="' + esc(m.id) + '">削除</button>' +
            '</div>' +
          '</div>';
        }).join('') + '</div>';

    return '<div class="shipacc-card">' +
      '<div class="shipacc-card-title">' +
        '<span>🥦 JA伝票 サイズ別入り数（作物ごと）</span>' +
        (jf.id ? '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="cancel-edit-ja-size">新規登録へ</button>' : '') +
      '</div>' +
      '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">作物ごとにサイズ別（3L, 2L, L, M 等）の1箱あたり入り数を登録すると、JA伝票読取時に自動適用されます（空欄のサイズは使わない扱いになります）。</div>' +
      '<div class="shipacc-grid" style="margin-bottom:8px;">' +
        '<div class="shipacc-field"><label>作物名 *</label><input type="text" class="shipacc-input" list="shipaccCropList" placeholder="例: ブロッコリー" data-jasize-field="cropName" value="' + esc(jf.cropName) + '"></div>' +
        '<div class="shipacc-field"><label>備考（任意）</label><input type="text" class="shipacc-input" placeholder="箱規格など" data-jasize-field="note" value="' + esc(jf.note) + '"></div>' +
      '</div>' +
      '<div class="shipacc-jasize-grid">' + packInputsHtml + '</div>' +
      '<div style="display:flex;justify-content:flex-end;margin-top:8px;">' +
        '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="save-ja-size-master"' + (state.saving ? ' disabled' : '') + '>' +
          (state.saving ? '保存中...' : (jf.id ? '💾 入り数を更新する' : '💾 入り数を登録する')) +
        '</button>' +
      '</div>' +
      listHtml +
    '</div>';
  }

  // ==================================================================
  // セクション2: 💴 会計
  // ==================================================================
  function renderAccListView() {
    var af = state.accListFilter;
    var q = String(af.q || '').trim().toLowerCase();

    var saleDestSet = {};
    (state.sales || []).forEach(function (s) {
      saleDestSet[s.destination || '未設定'] = true;
    });
    var saleDests = Object.keys(saleDestSet);

    var timeline = [];
    if (af.kind === 'all' || af.kind === 'sale') {
      (state.sales || []).forEach(function (s) {
        if (af.destination !== 'ALL' && (s.destination || '未設定') !== af.destination) return;
        timeline.push({ kind: 'sale', date: s.saleDate, ts: s.createdAt || '', data: s });
      });
    }
    if (af.kind === 'all' || af.kind === 'receipt' || af.kind === 'labor') {
      (state.expenses || []).forEach(function (e) {
        if (af.kind === 'receipt' && e.expenseKind === 'labor') return;
        if (af.kind === 'labor' && e.expenseKind !== 'labor') return;
        timeline.push({ kind: e.expenseKind === 'labor' ? 'labor' : 'receipt', date: e.expenseDate, ts: e.createdAt || '', data: e });
      });
    }
    if (q) {
      timeline = timeline.filter(function (row) {
        var d = row.data;
        var text = row.kind === 'sale'
          ? [d.saleDate, d.itemName, d.destination, d.slipNo, d.note, d.recordedBy].join(' ')
          : [d.expenseDate, d.category, d.title, d.vendorName, d.memberName, d.note, d.recordedBy].join(' ');
        return text.toLowerCase().indexOf(q) >= 0;
      });
    }
    timeline.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return String(b.ts).localeCompare(String(a.ts));
    });

    var filterChips = [
      { id: 'all', lbl: 'すべて' },
      { id: 'sale', lbl: '💴 売上' },
      { id: 'receipt', lbl: '🧾 領収書・経費' },
      { id: 'labor', lbl: '👷 人件費' }
    ].map(function (f) {
      return '<button type="button" class="shipacc-chip is-blue' + (af.kind === f.id ? ' is-active' : '') + '" data-action="acc-list-kind" data-kind="' + f.id + '">' + esc(f.lbl) + '</button>';
    }).join('');

    var destChipsHtml = (af.kind === 'all' || af.kind === 'sale') && saleDests.length
      ? '<div class="shipacc-chips" style="margin-bottom:8px;">' +
          '<button type="button" class="shipacc-chip is-green' + (af.destination === 'ALL' ? ' is-active' : '') + '" data-action="acc-list-dest" data-dest="ALL">全出荷先</button>' +
          saleDests.map(function (d) {
            return '<button type="button" class="shipacc-chip is-green' + (af.destination === d ? ' is-active' : '') + '" data-action="acc-list-dest" data-dest="' + esc(d) + '">' + esc(d) + '</button>';
          }).join('') +
        '</div>'
      : '';

    var listHtml = '';
    if (!state.sales.length && !state.expenses.length) {
      listHtml = '<div class="shipacc-empty">' +
        esc(formatYmLabel(state.ym)) + ' の会計記録はまだありません。<br>上の「追加」ボタンから売上・経費・人件費を登録できます。' +
      '</div>';
    } else if (!timeline.length) {
      listHtml = '<div class="shipacc-empty">条件に一致する記録がありません</div>';
    } else {
      listHtml = '<div class="shipacc-list">' + timeline.map(function (row) {
        var d = row.data;
        if (row.kind === 'sale') {
          var sThumbs = (d.slipPhotos || []).map(function (u) {
            return '<img src="' + esc(u) + '" alt="伝票写真" data-action="zoom-photo" data-src="' + esc(u) + '">';
          }).join('');
          return '<div class="shipacc-entry">' +
            '<div class="shipacc-entry-main">' +
              '<div class="shipacc-entry-head">' +
                '<span class="shipacc-badge shipacc-badge-sale">' + esc(d.destination || '売上') + '</span>' +
                '<span class="shipacc-entry-title">' + esc(d.itemName) + '</span>' +
                '<span style="font-size:12px;color:#475569;">' + esc(formatYmdWithWeekday(d.saleDate)) + '</span>' +
                renderLotBadgesHtml(d.lotUsages, '') +
              '</div>' +
              '<div class="shipacc-entry-meta">' +
                esc(fmtQty(d.quantity)) + esc(d.unitLabel) + ' × ' + esc(yen(d.unitPrice)) +
                (d.slipNo ? ' ／ 伝票: ' + esc(d.slipNo) : '') +
                (d.note ? ' ／ ' + esc(d.note) : '') +
                (d.recordedBy ? ' （記録: ' + esc(d.recordedBy) + '）' : '') +
              '</div>' +
              (sThumbs ? '<div class="shipacc-entry-thumbs">' + sThumbs + '</div>' : '') +
            '</div>' +
            '<div class="shipacc-entry-right">' +
              '<div class="shipacc-amount is-sale">+' + esc(yen(d.totalAmount)) + '</div>' +
              '<div class="shipacc-entry-btns">' +
                '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-sale" data-id="' + esc(d.id) + '">編集</button>' +
                '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-sale" data-id="' + esc(d.id) + '">削除</button>' +
              '</div>' +
            '</div>' +
          '</div>';
        }
        var eThumbs = (d.receiptPhotos || []).map(function (u) {
          return '<img src="' + esc(u) + '" alt="領収書" data-action="zoom-photo" data-src="' + esc(u) + '">';
        }).join('');
        var isLabor = row.kind === 'labor';
        var bCls = isLabor ? 'shipacc-badge-labor' : (d.expenseKind === 'receipt' ? 'shipacc-badge-receipt' : 'shipacc-badge-other');
        var bLbl = isLabor ? '人件費' : esc(d.category || '経費');
        var laborFormula = isLabor && d.monthlySalary != null && d.workDays != null
          ? ('月給 ' + yen(d.monthlySalary) + ' ÷ 30日 × ' + fmtQty(d.workDays) + '日')
          : '';
        return '<div class="shipacc-entry">' +
          '<div class="shipacc-entry-main">' +
            '<div class="shipacc-entry-head">' +
              '<span class="shipacc-badge ' + bCls + '">' + bLbl + '</span>' +
              '<span class="shipacc-entry-title">' + esc(d.title || d.vendorName || d.category) + '</span>' +
              '<span style="font-size:12px;color:#475569;">' + esc(formatYmdWithWeekday(d.expenseDate)) + '</span>' +
            '</div>' +
            '<div class="shipacc-entry-meta">' +
              [
                d.vendorName ? ('支払先: ' + d.vendorName) : '',
                laborFormula,
                d.note || '',
                d.recordedBy ? ('記録: ' + d.recordedBy) : ''
              ].filter(Boolean).join(' ／ ') +
            '</div>' +
            (eThumbs ? '<div class="shipacc-entry-thumbs">' + eThumbs + '</div>' : '') +
          '</div>' +
          '<div class="shipacc-entry-right">' +
            '<div class="shipacc-amount is-exp">-' + esc(yen(d.amount)) + '</div>' +
            '<div class="shipacc-entry-btns">' +
              '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-expense" data-id="' + esc(d.id) + '">編集</button>' +
              '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-expense" data-id="' + esc(d.id) + '">削除</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      }).join('') + '</div>';
    }

    return '<div class="shipacc-card">' +
      '<div class="shipacc-action-bar">' +
        '<div class="shipacc-add-actions">' +
          '<button type="button" class="shipacc-btn shipacc-btn-blue" data-action="open-ja-slip">📷 JA伝票を撮影して記録</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="open-acc-add-sale">＋ 販売・売上を追加</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-orange" data-action="open-acc-add-expense">＋ 領収書・経費を追加</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-blue" data-action="open-acc-add-labor">＋ 人件費を追加</button>' +
        '</div>' +
        '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="export-csv">📥 会計CSV</button>' +
      '</div>' +
      '<div class="shipacc-card-title" style="margin-bottom:6px;">' +
        '<span>📋 ' + esc(formatYmLabel(state.ym)) + ' の会計記録一覧（' + timeline.length + '件）</span>' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">' +
        '<div class="shipacc-chips">' + filterChips + '</div>' +
        '<input type="search" class="shipacc-input" style="flex:1;min-width:150px;padding:7px 10px;font-size:14px;" placeholder="🔍 品目・出荷先・支払先・メモ..." data-acc-list-search value="' + esc(af.q) + '">' +
      '</div>' +
      destChipsHtml +
      listHtml +
    '</div>';
  }

  function getMatchingShipmentsForSales() {
    var sf = state.salesForm;
    if (!sf || !sf.saleDate) return [];
    var dest = String(sf.destination || '').trim();
    var prevDate = shiftYmdDays(sf.saleDate, -1);
    var pool = (state.shipments || []).concat(state.boundaryShipments || []);
    var seen = {};
    return pool.filter(function (s) {
      if (!s || !s.id || seen[s.id]) return false;
      seen[s.id] = true;
      if (s.shipDate !== sf.saleDate && s.shipDate !== prevDate) return false;
      if (dest && s.destination && s.destination !== dest) return false;
      return true;
    }).sort(function (a, b) {
      if (a.shipDate !== b.shipDate) return a.shipDate < b.shipDate ? 1 : -1;
      return 0;
    });
  }

  function renderSalesFormView() {
    var sf = state.salesForm;
    var destCands = allDestinationCandidates();
    var selectedDest = String(sf.destination || '').trim();
    var qFilter = String(sf.filter || '').trim().toLowerCase();

    var filteredUnits = (state.unitPrices || []).filter(function (u) {
      if (selectedDest && !sf.showAllUnits && u.destination && u.destination !== selectedDest) {
        return false;
      }
      if (!qFilter) return true;
      return [u.itemName, u.cropName, u.destination, u.note].join(' ').toLowerCase().indexOf(qFilter) >= 0;
    });

    if (!filteredUnits.length && (!sf.customLines || !sf.customLines.length)) {
      sf.customLines = [createCustomSaleLine()];
    }

    var slip = computeSlipDraft();

    var destChipsHtml = destCands.length
      ? '<div class="shipacc-chips" style="margin-bottom:8px;">' +
          '<button type="button" class="shipacc-chip is-blue' + (!selectedDest ? ' is-active' : '') + '" data-action="pick-sale-dest" data-dest="">指定なし</button>' +
          destCands.map(function (d) {
            return '<button type="button" class="shipacc-chip is-blue' + (selectedDest === d ? ' is-active' : '') + '" data-action="pick-sale-dest" data-dest="' + esc(d) + '">' + esc(d) + '</button>';
          }).join('') +
        '</div>'
      : '';

    var matchedShipments = getMatchingShipmentsForSales();
    var matchedShipPieces = 0;
    matchedShipments.forEach(function (s) { matchedShipPieces += Number(s.totalPieces) || 0; });
    var syncBannerHtml = matchedShipments.length
      ? '<div class="shipacc-sync-banner">' +
          '<span>📦 ' + esc(sf.saleDate) + (selectedDest ? ('（' + esc(selectedDest) + '）') : '') + ' の出荷記録が <b>' + matchedShipments.length + '件（計' + esc(fmtQty(matchedShipPieces)) + '個）</b> あります</span>' +
          '<button type="button" class="shipacc-btn shipacc-btn-blue shipacc-btn-sm" data-action="import-shipments-to-sales">📥 出荷記録から販売個数を読み込む</button>' +
        '</div>'
      : '';

    var unitRowsHtml = '';
    if (!state.unitPrices.length) {
      unitRowsHtml =
        '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">' +
          '単価マスタが未登録です。下の自由入力欄から作物・販売個数・単価を直接入力して計算できます（単価マスタへの同時登録も可）。' +
        '</div>';
    } else if (!filteredUnits.length) {
      unitRowsHtml = '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">条件に一致する単価マスタがありません。下の自由入力欄を使うか「全出荷先の単価を表示」をチェックしてください。</div>';
    } else {
      unitRowsHtml = '<div class="shipacc-slip-list">' + filteredUnits.map(function (u) {
        var qtyRaw = sf.quantities[u.id] != null ? sf.quantities[u.id] : '';
        var q = parseNum(qtyRaw) || 0;
        var priceVal = (sf.prices && Object.prototype.hasOwnProperty.call(sf.prices, u.id))
          ? sf.prices[u.id]
          : String(u.unitPrice);
        var effPrice = getEffectiveSalePrice(u);
        var sub = q > 0 ? Math.round(effPrice * q) : 0;
        var llUnitView = (sf.lineLots && sf.lineLots['unit:' + u.id]) || null;
        var unitTotalPcs = q > 0 ? Math.round(q * (u.packCount || 1) * 1000) / 1000 : 0;
        var unitAllocSt = llUnitView ? llUnitView.alloc : null;
        var showUnitLotPicker = q > 0 || (unitAllocSt && unitAllocSt.items && unitAllocSt.items.length > 0);
        return '<div class="shipacc-slip-row' + (q > 0 ? ' has-qty' : '') + '" style="flex-direction:column;align-items:stretch;gap:6px;">' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '<div class="shipacc-slip-info">' +
              '<div class="shipacc-slip-name">' + esc(u.itemName) + '</div>' +
              '<div class="shipacc-slip-meta">' +
                (u.destination ? esc(u.destination) : '全出荷先共通') +
                (u.cropName && u.cropName !== u.itemName ? ' ・ ' + esc(u.cropName) : '') +
                ' ・ 単位: ' + esc(u.unitLabel) +
              '</div>' +
            '</div>' +
            '<div class="shipacc-sale-row-inputs">' +
              '<label class="shipacc-inline-field">単価' +
                '<input type="number" inputmode="decimal" min="0" step="any" class="shipacc-inline-num" data-slip-price="' + esc(u.id) + '" value="' + esc(priceVal) + '">' +
                '<span>円/' + esc(u.unitLabel) + '</span>' +
              '</label>' +
              '<div class="shipacc-qty-ctrl">' +
                '<button type="button" class="shipacc-step-btn" data-action="step-qty" data-id="' + esc(u.id) + '" data-delta="-1">−</button>' +
                '<input type="number" class="shipacc-qty-input" inputmode="decimal" min="0" step="any" placeholder="0" data-slip-qty="' + esc(u.id) + '" value="' + esc(qtyRaw) + '">' +
                '<button type="button" class="shipacc-step-btn" data-action="step-qty" data-id="' + esc(u.id) + '" data-delta="1">＋</button>' +
              '</div>' +
            '</div>' +
            '<div class="shipacc-slip-sub" data-slip-sub="' + esc(u.id) + '">' + (q > 0 ? esc(yen(sub)) : '—') + '</div>' +
          '</div>' +
          (showUnitLotPicker ? renderLotPickerBlock({
            scope: 'sale',
            key: 'unit:' + u.id,
            cropName: u.cropName || u.itemName,
            refDate: sf.saleDate,
            totalPieces: unitTotalPcs,
            allocState: unitAllocSt
          }) : '') +
        '</div>';
      }).join('') + '</div>';
    }

    var customHtml = (sf.customLines || []).map(function (c, idx) {
      var q = parseNum(c.quantity) || 0;
      var p = parseNum(c.unitPrice) || 0;
      var sub = q > 0 && p >= 0 ? Math.round(q * p) : 0;
      var llCView = (sf.lineLots && sf.lineLots['custom:' + c.uid]) || null;
      var cAllocSt = llCView ? llCView.alloc : null;
      var cPcs = q > 0 ? Math.round(q * (parseNum(c.packCount) || 1) * 1000) / 1000 : 0;
      return '<div class="shipacc-custom-row">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
          '<strong style="font-size:12px;color:#3f6212;">作物の販売個数・単価入力 #' + (idx + 1) + '</strong>' +
          '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="remove-custom-line" data-uid="' + esc(c.uid) + '">削除</button>' +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>作物・品目名 *</label><input type="text" class="shipacc-input" list="shipaccCropList" placeholder="例: キャベツ" data-custom-field="itemName" data-uid="' + esc(c.uid) + '" value="' + esc(c.itemName) + '"></div>' +
          '<div class="shipacc-field"><label>販売個数 *</label><input type="number" inputmode="decimal" min="0" step="any" class="shipacc-input shipacc-input-num" placeholder="0" data-custom-field="quantity" data-uid="' + esc(c.uid) + '" value="' + esc(c.quantity) + '"></div>' +
          '<div class="shipacc-field"><label>単価(円) *</label><input type="number" inputmode="decimal" min="0" step="any" class="shipacc-input shipacc-input-num" placeholder="300" data-custom-field="unitPrice" data-uid="' + esc(c.uid) + '" value="' + esc(c.unitPrice) + '"></div>' +
          '<div class="shipacc-field"><label>単位</label><input type="text" class="shipacc-input" list="shipaccUnitList" placeholder="個" data-custom-field="unitLabel" data-uid="' + esc(c.uid) + '" value="' + esc(c.unitLabel) + '"></div>' +
        '</div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<label style="font-size:12px;display:inline-flex;align-items:center;gap:5px;cursor:pointer;">' +
            '<input type="checkbox" data-custom-field="saveToMaster" data-uid="' + esc(c.uid) + '"' + (c.saveToMaster ? ' checked' : '') + '> 単価マスタにも登録する' +
          '</label>' +
          '<strong style="color:#15803d;" data-custom-sub="' + esc(c.uid) + '">小計: ' + esc(yen(sub)) + '</strong>' +
        '</div>' +
        (c.itemName || q > 0 ? renderLotPickerBlock({
          scope: 'sale',
          key: 'custom:' + c.uid,
          cropName: c.cropName || c.itemName,
          refDate: sf.saleDate,
          totalPieces: cPcs,
          allocState: cAllocSt
        }) : '') +
      '</div>';
    }).join('');

    return '<div class="shipacc-form-nav">' +
        '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="close-acc-add">← 記録一覧に戻る</button>' +
        '<span class="shipacc-form-nav-title">💴 販売・売上を追加</span>' +
        '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="switch-tab" data-tab="units">🏷️ 単価設定</button>' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>販売日（出荷日）*</label><input type="date" class="shipacc-input" data-sales-meta="saleDate" value="' + esc(sf.saleDate) + '"></div>' +
          '<div class="shipacc-field"><label>出荷先（取引先）</label>' +
            renderPartnerSelect({
              value: sf.destination,
              selectAttr: 'data-sales-dest-select',
              targetKey: 'sale',
              emptyLabel: '指定なし（共通）'
            }) +
          '</div>' +
          '<div class="shipacc-field"><label>伝票番号（任意）</label><input type="text" class="shipacc-input" placeholder="例: 2026-001" data-sales-meta="slipNo" value="' + esc(sf.slipNo) + '"></div>' +
        '</div>' +
        renderQuickDestBar('sale', sf.destination) +
        destChipsHtml +
        syncBannerHtml +
        '<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap;">' +
          '<input type="search" class="shipacc-input" style="flex:1;min-width:150px;" placeholder="🔍 品目・作物・出荷先で絞り込み..." data-sales-meta="filter" value="' + esc(sf.filter) + '">' +
          (selectedDest && state.unitPrices.length
            ? '<label style="font-size:12px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap;">' +
                '<input type="checkbox" data-sales-meta-check="showAllUnits"' + (sf.showAllUnits ? ' checked' : '') + '> 全出荷先の単価を表示' +
              '</label>'
            : '') +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="add-custom-line">＋ 自由入力行</button>' +
        '</div>' +
        unitRowsHtml +
        customHtml +
        '<div style="margin-top:10px;">' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>備考・メモ（任意）</label><input type="text" class="shipacc-input" placeholder="伝票メモなど" data-sales-meta="note" value="' + esc(sf.note) + '"></div>' +
          '<div class="shipacc-field"><label>伝票写真（任意）</label>' + renderPhotoUploader(sf.photos, 'sales') + '</div>' +
        '</div>' +
        '<div class="shipacc-submit-bar">' +
          '<div class="shipacc-submit-total" id="shipaccSlipTotalBox">' +
            '入力 <span id="shipaccSlipCount">' + slip.activeCount + '</span>品目（計<span id="shipaccSlipQtySum">' + esc(fmtQty(slip.totalQty)) + '</span>） / 売上合計 <strong id="shipaccSlipTotal">' + esc(yen(slip.total)) + '</strong>' +
          '</div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" class="shipacc-btn" data-action="close-acc-add">一覧へ戻る</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-primary" id="shipaccSaveSalesBtn" data-action="save-sales"' + (state.saving ? ' disabled' : '') + '>' +
              (state.saving ? '記録中...' : '💾 売上を記録する') +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderJaSlipView() {
    if (!state.jaSlip) resetJaSlip();
    var slip = state.jaSlip;
    var navHtml =
      '<div class="shipacc-form-nav">' +
        '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="close-acc-add">← 記録一覧に戻る</button>' +
        '<span class="shipacc-form-nav-title">📷 JA伝票（販売品荷受票）</span>' +
        '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="go-ja-presets">⚙️ 入り数設定</button>' +
      '</div>';

    if (slip.step === 'capture') {
      var loadingHtml = slip.reading
        ? '<div class="shipacc-ja-warn" style="margin-top:12px;">' +
            '<strong>⏳ 伝票を読み取り中…（10〜30秒）</strong>' +
            '<div style="font-size:12px;margin-top:4px;">手書き文字や合計欄をAIが解析しています。このままお待ちください。</div>' +
            (slip.photo ? '<div style="margin-top:8px;"><img src="' + esc(slip.photo) + '" class="shipacc-ja-photo" alt="撮影伝票"></div>' : '') +
          '</div>'
        : '';
      return navHtml +
        '<div class="shipacc-card">' +
          '<div class="shipacc-note-box">' +
            'JAの販売品荷受票を撮影すると、等級・サイズ別の箱数を自動で読み取ります。入り数マスタと単価から総個数・売上合計を計算し、そのままLINE等で出荷連絡を共有できます。' +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:12px;">' +
            '<label>作物名のヒント（任意・手書きが読みづらい時用）</label>' +
            '<input type="text" class="shipacc-input" list="shipaccCropList" placeholder="例: ブロッコリー（空欄でも伝票から読み取ります）" data-ja-meta="cropHint" value="' + esc(slip.cropHint) + '"' + (slip.reading ? ' disabled' : '') + '>' +
          '</div>' +
          '<div class="shipacc-ja-capture-actions">' +
            '<label class="shipacc-btn shipacc-btn-primary" style="cursor:pointer;">' +
              '📷 伝票を撮影' +
              '<input type="file" accept="image/*" capture="environment" data-ja-slip-photo style="display:none;"' + (slip.reading ? ' disabled' : '') + '>' +
            '</label>' +
            '<label class="shipacc-btn shipacc-btn-blue" style="cursor:pointer;">' +
              '🖼️ 写真から選ぶ' +
              '<input type="file" accept="image/*" data-ja-slip-photo style="display:none;"' + (slip.reading ? ' disabled' : '') + '>' +
            '</label>' +
            '<button type="button" class="shipacc-btn" data-action="ja-manual"' + (slip.reading ? ' disabled' : '') + '>✍️ 読み取らずに手入力</button>' +
          '</div>' +
          loadingHtml +
        '</div>';
    }

    if (slip.step === 'done' && slip.result) {
      var resTot = slip.result.totals || { totalBoxes: 0, totalPieces: 0, totalAmount: 0 };
      return navHtml +
        '<div class="shipacc-card">' +
          '<div class="shipacc-card-title" style="color:#15803d;">' +
            '<span>✅ 記録しました</span>' +
          '</div>' +
          '<div style="font-size:14px;font-weight:700;margin-bottom:10px;color:#0f172a;">' +
            '合計 ' + esc(fmtQty(resTot.totalBoxes)) + '箱 / ' + esc(fmtQty(resTot.totalPieces)) + '個 / 売上 ' + esc(yen(resTot.totalAmount)) +
          '</div>' +
          '<div style="font-size:12px;color:#475569;margin-bottom:6px;">共有内容プレビュー（金額は含まれません）</div>' +
          '<pre class="shipacc-ja-share">' + esc(slip.result.text || '') + '</pre>' +
          '<div class="shipacc-ja-done-actions">' +
            '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="ja-share">📤 共有（LINEなど）</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-blue" data-action="ja-share-line">💬 LINEで送る</button>' +
            '<button type="button" class="shipacc-btn" data-action="ja-copy">📋 コピー</button>' +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;padding-top:10px;border-top:1px solid #e2e8f0;">' +
            '<button type="button" class="shipacc-btn" data-action="ja-next">📷 次の伝票</button>' +
            '<button type="button" class="shipacc-btn" data-action="ja-done-close">記録一覧へ</button>' +
          '</div>' +
        '</div>';
    }

    // step === 'confirm'
    var draft = computeJaDraft(slip);
    var sizeDatalist = '<datalist id="shipaccJaSizeList">' +
      JA_SIZE_ORDER.map(function (s) { return '<option value="' + esc(s) + '">'; }).join('') +
      '</datalist>';

    var warnHtml = draft.warnings.length
      ? '<div class="shipacc-ja-warn">' +
          '<strong>⚠️ 確認してください</strong>' +
          '<ul style="margin:4px 0 0 18px;padding:0;font-size:12px;">' +
            draft.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') +
          '</ul>' +
        '</div>'
      : '';

    var rowsHtml = (draft.rows || []).map(function (r, idx) {
      var origRow = slip.rows[idx] || {};
      var boxesVal = origRow.boxes != null ? origRow.boxes : '';
      var priceVal = (slip.prices && Object.prototype.hasOwnProperty.call(slip.prices, r.uid)) ? slip.prices[r.uid] : '';
      var gradeOpts = JA_GRADES.map(function (g) {
        return '<option value="' + esc(g) + '"' + (r.grade === g ? ' selected' : '') + '>' + esc(jaGradeLabel(g)) + '</option>';
      }).join('');

      var packCellHtml = '';
      if (r.hasMasterPack && !r.isEditingPack) {
        packCellHtml = '<div class="shipacc-ja-pack-fixed">' +
          '<span>' + esc(fmtQty(r.masterPack)) + '入（登録済）</span>' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="ja-edit-pack" data-size="' + esc(r.size) + '" title="入り数を変更">✎</button>' +
        '</div>';
      } else {
        var editPackVal = (slip.packEdits && Object.prototype.hasOwnProperty.call(slip.packEdits, r.size))
          ? slip.packEdits[r.size]
          : (r.masterPack != null ? String(r.masterPack) : '');
        var isMissing = !r.pack || r.pack <= 0;
        packCellHtml = '<input type="number" inputmode="decimal" min="0.001" step="any" ' +
          'class="shipacc-input shipacc-input-num' + (isMissing ? ' shipacc-ja-missing' : '') + '" ' +
          'placeholder="入り数未登録" data-ja-pack-size="' + esc(r.size) + '" value="' + esc(editPackVal) + '">';
      }

      return '<div class="shipacc-ja-row' + (r.uncertain ? ' is-uncertain' : '') + '" data-ja-row="' + esc(r.uid) + '">' +
        '<div class="shipacc-ja-cell shipacc-ja-cell-grade">' +
          '<label>等級</label>' +
          '<select class="shipacc-input" data-ja-row-field="grade" data-uid="' + esc(r.uid) + '">' + gradeOpts + '</select>' +
        '</div>' +
        '<div class="shipacc-ja-cell shipacc-ja-cell-size">' +
          '<label>サイズ</label>' +
          '<input type="text" class="shipacc-input" list="shipaccJaSizeList" placeholder="L" data-ja-row-field="size" data-uid="' + esc(r.uid) + '" value="' + esc(origRow.size || '') + '">' +
        '</div>' +
        '<div class="shipacc-ja-cell shipacc-ja-cell-boxes">' +
          '<label>箱数</label>' +
          '<input type="number" inputmode="decimal" min="0" step="any" class="shipacc-input shipacc-input-num" placeholder="0" data-ja-row-field="boxes" data-uid="' + esc(r.uid) + '" value="' + esc(boxesVal) + '">' +
        '</div>' +
        '<div class="shipacc-ja-cell shipacc-ja-cell-pack">' +
          '<label>入り数(個/箱)</label>' +
          packCellHtml +
        '</div>' +
        '<div class="shipacc-ja-cell shipacc-ja-cell-pcs">' +
          '<label>個数</label>' +
          '<div class="shipacc-ja-val" data-ja-row-pcs="' + esc(r.uid) + '">' + (r.pieces > 0 ? esc(fmtQty(r.pieces) + '個') : '—') + '</div>' +
        '</div>' +
        '<div class="shipacc-ja-cell shipacc-ja-cell-price">' +
          '<label>単価(円/箱)</label>' +
          '<input type="number" inputmode="decimal" min="0" step="any" class="shipacc-input shipacc-input-num" placeholder="0" data-ja-row-price="' + esc(r.uid) + '" value="' + esc(priceVal) + '">' +
        '</div>' +
        '<div class="shipacc-ja-cell shipacc-ja-cell-sub">' +
          '<label>小計</label>' +
          '<div class="shipacc-ja-val is-money" data-ja-row-sub="' + esc(r.uid) + '">' + (r.sub > 0 ? esc(yen(r.sub)) : '—') + '</div>' +
        '</div>' +
        '<div class="shipacc-ja-cell shipacc-ja-cell-del">' +
          '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="ja-remove-row" data-uid="' + esc(r.uid) + '">削除</button>' +
        '</div>' +
      '</div>';
    }).join('');

    return navHtml + sizeDatalist +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>読み取り結果 — これで大丈夫ですか？</span>' +
        '</div>' +
        (slip.photo
          ? '<div style="margin-bottom:10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
              '<img src="' + esc(slip.photo) + '" class="shipacc-ja-photo" alt="伝票写真" data-action="zoom-photo" data-src="' + esc(slip.photo) + '" style="cursor:pointer;">' +
              '<span style="font-size:12px;color:#64748b;">写真をタップで拡大確認できます</span>' +
            '</div>'
          : '') +
        '<div class="shipacc-grid" style="margin-bottom:8px;">' +
          '<div class="shipacc-field"><label>作物名 *</label><input type="text" class="shipacc-input" list="shipaccCropList" placeholder="例: ブロッコリー" data-ja-meta="cropName" value="' + esc(slip.cropName) + '"></div>' +
          '<div class="shipacc-field"><label>出荷日 *</label><input type="date" class="shipacc-input" data-ja-meta="shipDate" value="' + esc(slip.shipDate) + '"></div>' +
          '<div class="shipacc-field"><label>出荷先 *</label><input type="text" class="shipacc-input" list="shipaccDestList" placeholder="例: JA" data-ja-meta="destination" value="' + esc(slip.destination) + '"></div>' +
          '<div class="shipacc-field"><label>伝票番号（任意）</label><input type="text" class="shipacc-input" placeholder="任意" data-ja-meta="slipNo" value="' + esc(slip.slipNo) + '"></div>' +
        '</div>' +
        warnHtml +
        '<div style="margin-bottom:10px;">' +
          renderLotPickerBlock({
            scope: 'ja',
            key: 'ja',
            cropName: slip.cropName,
            refDate: slip.shipDate,
            totalPieces: draft.totals.totalPieces,
            allocState: slip.lotAlloc
          }) +
        '</div>' +
        '<div class="shipacc-ja-rows">' + (rowsHtml || '<div class="shipacc-empty">行がありません。「＋ 行を追加」から入力してください。</div>') + '</div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px;">' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="ja-add-row">＋ 行を追加</button>' +
          '<label style="font-size:13px;display:inline-flex;align-items:center;gap:5px;cursor:pointer;">' +
            '<input type="checkbox" data-ja-check="alsoShipment"' + (slip.alsoShipment ? ' checked' : '') + '> 出荷記録にも登録する' +
          '</label>' +
        '</div>' +
        '<div class="shipacc-submit-bar">' +
          '<div class="shipacc-submit-total">' +
            '計 <span id="shipaccJaTotalBoxes">' + esc(fmtQty(draft.totals.totalBoxes)) + '</span>箱 / ' +
            '<span id="shipaccJaTotalPieces">' + esc(fmtQty(draft.totals.totalPieces)) + '</span>個 / ' +
            '売上 <strong id="shipaccJaTotalAmount">' + esc(yen(draft.totals.totalAmount)) + '</strong>' +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<button type="button" class="shipacc-btn" data-action="ja-retake"' + (state.saving ? ' disabled' : '') + '>📷 撮り直す</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="save-ja-slip"' + (state.saving ? ' disabled' : '') + '>' +
              (state.saving ? '記録中...' : '✅ この内容で記録する') +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderExpenseFormView() {
    var ef = state.expenseForm;
    var catChips = EXPENSE_CATEGORIES.map(function (c) {
      return '<button type="button" class="shipacc-chip' + (ef.category === c ? ' is-active' : '') + '" data-action="pick-exp-cat" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');

    return '<div class="shipacc-form-nav">' +
        '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="close-acc-add">← 記録一覧に戻る</button>' +
        '<span class="shipacc-form-nav-title">' + (ef.id ? '✏️ 経費を編集' : '🧾 領収書・経費を追加') + '</span>' +
        '<span></span>' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-field" style="margin-bottom:10px;">' +
          '<label>レシート・領収書の写真</label>' +
          renderPhotoUploader(ef.photos, 'expense') +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>支払日 *</label><input type="date" class="shipacc-input" data-exp-field="expenseDate" value="' + esc(ef.expenseDate) + '"></div>' +
          '<div class="shipacc-field"><label>金額（円）*</label><input type="number" inputmode="numeric" min="0" step="1" class="shipacc-input shipacc-input-num" placeholder="例: 3500" data-exp-field="amount" value="' + esc(ef.amount) + '"></div>' +
        '</div>' +
        '<div class="shipacc-field" style="margin-bottom:10px;">' +
          '<label>費目カテゴリ</label>' +
          '<div class="shipacc-chips">' + catChips + '</div>' +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>購入先・店舗名（任意）</label><input type="text" class="shipacc-input" placeholder="例: コメリ、JA、ENEOS" data-exp-field="vendorName" value="' + esc(ef.vendorName) + '"></div>' +
          '<div class="shipacc-field"><label>内容・品名（任意）</label><input type="text" class="shipacc-input" placeholder="例: 段ボール50枚、軽油" data-exp-field="title" value="' + esc(ef.title) + '"></div>' +
        '</div>' +
        '<div class="shipacc-field" style="margin-bottom:10px;"><label>備考（任意）</label><input type="text" class="shipacc-input" placeholder="メモなど" data-exp-field="note" value="' + esc(ef.note) + '"></div>' +
        '<div style="display:flex;justify-content:flex-end;gap:8px;">' +
          '<button type="button" class="shipacc-btn" data-action="close-acc-add">一覧へ戻る</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-orange" data-action="save-expense"' + (state.saving ? ' disabled' : '') + '>' +
            (state.saving ? '保存中...' : (ef.id ? '💾 経費を更新する' : '💾 経費を記録する')) +
          '</button>' +
        '</div>' +
      '</div>';
  }

  function renderLaborFormView() {
    var lf = state.laborForm;
    var rows = buildSalaryRows();
    var laborDraft = computeLaborDraft();

    var memberRowsHtml = rows.map(function (r) {
      var draft = lf.salaryDraft[r.rowKey] || { monthlySalary: String(r.monthlySalary || '') };
      var monthly = parseNum(draft.monthlySalary);
      if (monthly == null) monthly = r.monthlySalary || 0;
      var daily = dailyRateFromMonthly(monthly);
      var checked = !!lf.checks[r.rowKey];
      var dVal = lf.days[r.rowKey] != null ? lf.days[r.rowKey] : '1';
      var dNum = parseNum(dVal) || 0;
      var sub = checked && monthly > 0 && dNum > 0 ? calcLaborAmount(monthly, dNum) : 0;

      return '<div class="shipacc-labor-row' + (checked ? ' is-checked' : '') + '">' +
        '<input type="checkbox" style="width:20px;height:20px;cursor:pointer;" data-labor-check="' + esc(r.rowKey) + '"' + (checked ? ' checked' : '') + '>' +
        '<div style="min-width:0;">' +
          '<div style="font-weight:800;font-size:14px;">' + esc(r.memberName) +
            (r.department ? ' <span style="font-size:11px;color:#64748b;font-weight:600;">(' + esc(r.department) + ')</span>' : '') +
          '</div>' +
          '<div style="font-size:12px;color:#475569;">' +
            (monthly > 0
              ? ('月給 ' + esc(yen(monthly)) + ' → 日額 <b>' + esc(yen(daily)) + '/日</b>')
              : '<span style="color:#c2410c;">月給未設定（下の月給設定から入力）</span>') +
          '</div>' +
        '</div>' +
        '<div class="shipacc-labor-controls">' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="set-labor-days" data-key="' + esc(r.rowKey) + '" data-days="0.5">0.5日</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="set-labor-days" data-key="' + esc(r.rowKey) + '" data-days="1">1日</button>' +
          '<input type="number" inputmode="decimal" min="0" step="0.5" class="shipacc-qty-input" style="width:62px;" data-labor-days="' + esc(r.rowKey) + '" value="' + esc(dVal) + '">' +
          '<span style="font-size:12px;color:#475569;">日</span>' +
          '<strong style="min-width:78px;text-align:right;color:#1d4ed8;" data-labor-sub="' + esc(r.rowKey) + '">' + (checked && sub > 0 ? esc(yen(sub)) : '—') + '</strong>' +
        '</div>' +
      '</div>';
    }).join('');

    var tAmt = calcLaborAmount(parseNum(lf.tempMonthly) || 0, parseNum(lf.tempDays) || 0);

    var salaryRowsHtml = Object.keys(lf.salaryDraft).map(function (rk) {
      var sd = lf.salaryDraft[rk];
      var m = parseNum(sd.monthlySalary) || 0;
      var d = dailyRateFromMonthly(m);
      return '<div style="display:grid;grid-template-columns:minmax(0,1fr) 130px auto;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid #f1f5f9;">' +
        '<div style="min-width:0;">' +
          '<div style="font-weight:700;font-size:13px;">' + esc(sd.memberName) + (sd.isExternal ? ' <span style="font-size:11px;color:#64748b;">(名簿外)</span>' : '') + '</div>' +
          '<div style="font-size:11px;color:#1d4ed8;" data-salary-daily="' + esc(rk) + '">日額(÷30日): ' + esc(yen(d)) + '</div>' +
        '</div>' +
        '<input type="number" inputmode="numeric" min="0" step="1000" class="shipacc-input shipacc-input-num" placeholder="月給(円)" data-salary-input="' + esc(rk) + '" value="' + esc(sd.monthlySalary) + '">' +
        (sd.isExternal
          ? '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="remove-ext-member" data-key="' + esc(rk) + '">削除</button>'
          : '<span style="font-size:11px;color:#64748b;">円/月</span>') +
      '</div>';
    }).join('');

    return '<div class="shipacc-form-nav">' +
        '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="close-acc-add">← 記録一覧に戻る</button>' +
        '<span class="shipacc-form-nav-title">👷 人件費を追加</span>' +
        '<span></span>' +
      '</div>' +
      '<div class="shipacc-note-box">' +
        '💡 <strong>人件費の計算式：</strong> <code>月給 ÷ 30日 × 出勤日数</code>（1円未満四捨五入）。月給をあらかじめ登録しておくと、メンバーを選んで日数を打つだけで経費計上できます。' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>👷 人件費を経費として記録</span>' +
          '<button type="button" class="shipacc-btn shipacc-btn-blue shipacc-btn-sm" data-action="pick-attendance-members">📅 この日の出勤者を選択</button>' +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>対象日 *</label><input type="date" class="shipacc-input" data-labor-meta="expenseDate" value="' + esc(lf.expenseDate) + '"></div>' +
          '<div class="shipacc-field"><label>備考（任意）</label><input type="text" class="shipacc-input" placeholder="例: 収穫・出荷作業" data-labor-meta="note" value="' + esc(lf.note) + '"></div>' +
        '</div>' +
        '<div class="shipacc-list" style="margin-bottom:10px;">' + (memberRowsHtml || '<div class="shipacc-empty">メンバーがいません</div>') + '</div>' +
        '<div style="border:1px dashed #93c5fd;background:#f8fafc;border-radius:10px;padding:10px;margin-bottom:8px;">' +
          '<div style="font-size:12px;font-weight:800;color:#1e40af;margin-bottom:6px;">＋ 臨時・スポットスタッフを直接入力（任意）</div>' +
          '<div class="shipacc-grid" style="margin-bottom:4px;">' +
            '<div class="shipacc-field"><label>名前</label><input type="text" class="shipacc-input" placeholder="例: 臨時アルバイトA" data-labor-meta="tempName" value="' + esc(lf.tempName) + '"></div>' +
            '<div class="shipacc-field"><label>月給換算(円)</label><input type="number" inputmode="numeric" min="0" step="1000" class="shipacc-input shipacc-input-num" placeholder="例: 240000" data-labor-meta="tempMonthly" value="' + esc(lf.tempMonthly) + '"></div>' +
            '<div class="shipacc-field"><label>日数</label><input type="number" inputmode="decimal" min="0" step="0.5" class="shipacc-input shipacc-input-num" data-labor-meta="tempDays" value="' + esc(lf.tempDays) + '"></div>' +
          '</div>' +
          '<div style="text-align:right;font-size:12px;color:#1e40af;font-weight:700;" id="shipaccTempLaborAmt">小計: ' + esc(yen(tAmt)) + '</div>' +
        '</div>' +
        '<div class="shipacc-submit-bar">' +
          '<div class="shipacc-submit-total is-expense" id="shipaccLaborTotalBox">' +
            '選択 <span id="shipaccLaborCount">' + laborDraft.entries.length + '</span>名 / 合計 <strong id="shipaccLaborTotal">' + esc(yen(laborDraft.total)) + '</strong>' +
          '</div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" class="shipacc-btn" data-action="close-acc-add">一覧へ戻る</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-blue" data-action="save-labor-batch"' + (state.saving ? ' disabled' : '') + '>' +
              (state.saving ? '記録中...' : '💾 人件費を記録する') +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title" style="cursor:pointer;" data-action="toggle-salary-settings">' +
          '<span>⚙️ メンバー月給設定（月給 ÷ 30日）</span>' +
          '<span class="shipacc-btn shipacc-btn-sm">' + (lf.settingsOpen ? '▲ 閉じる' : '▼ 開く') + '</span>' +
        '</div>' +
        (lf.settingsOpen
          ? ('<div>' + salaryRowsHtml +
              '<div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap;align-items:center;">' +
                '<input type="text" class="shipacc-input" style="flex:1;min-width:130px;" placeholder="名簿外メンバー名" data-labor-meta="newMemberName" value="' + esc(lf.newMemberName) + '">' +
                '<input type="number" inputmode="numeric" min="0" step="1000" class="shipacc-input shipacc-input-num" style="width:130px;" placeholder="月給(円)" data-labor-meta="newMemberSalary" value="' + esc(lf.newMemberSalary) + '">' +
                '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="add-ext-member">＋ 追加</button>' +
              '</div>' +
              '<div style="display:flex;justify-content:flex-end;margin-top:10px;">' +
                '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="save-salaries"' + (state.saving ? ' disabled' : '') + '>💾 月給設定を保存</button>' +
              '</div>' +
            '</div>')
          : '<div style="font-size:12px;color:#64748b;">設定済み: ' + rows.filter(function (r) { return r.monthlySalary > 0; }).length + '名（タップして月給を編集）</div>') +
      '</div>';
  }

  function renderUnitsTab() {
    var uf = state.unitForm;
    var f = String(uf.filter || '').trim().toLowerCase();
    var destFilter = uf.destFilter || 'ALL';
    var unitDests = [];
    var seenUD = {};
    (state.unitPrices || []).forEach(function (u) {
      if (u.destination && !seenUD[u.destination]) {
        seenUD[u.destination] = true;
        unitDests.push(u.destination);
      }
    });

    var list = (state.unitPrices || []).filter(function (u) {
      if (destFilter === 'COMMON' && u.destination) return false;
      if (destFilter !== 'ALL' && destFilter !== 'COMMON' && u.destination !== destFilter) return false;
      if (!f) return true;
      return [u.itemName, u.cropName, u.destination, u.note].join(' ').toLowerCase().indexOf(f) >= 0;
    });

    var unitChips = UNIT_PRESETS.map(function (u) {
      return '<button type="button" class="shipacc-chip is-green' + (uf.unitLabel === u ? ' is-active' : '') + '" data-action="pick-unit-label" data-unit="' + esc(u) + '">' + esc(u) + '</button>';
    }).join('');

    var destFilterChips = '<div class="shipacc-chips" style="margin-bottom:8px;">' +
      '<button type="button" class="shipacc-chip is-blue' + (destFilter === 'ALL' ? ' is-active' : '') + '" data-action="unit-dest-filter" data-dest="ALL">すべて</button>' +
      '<button type="button" class="shipacc-chip is-blue' + (destFilter === 'COMMON' ? ' is-active' : '') + '" data-action="unit-dest-filter" data-dest="COMMON">共通（未指定）</button>' +
      unitDests.map(function (d) {
        return '<button type="button" class="shipacc-chip is-blue' + (destFilter === d ? ' is-active' : '') + '" data-action="unit-dest-filter" data-dest="' + esc(d) + '">' + esc(d) + '</button>';
      }).join('') +
    '</div>';

    var rowsHtml = !list.length
      ? '<div class="shipacc-empty">該当する単価が登録されていません。上のフォームから登録してください。</div>'
      : '<div class="shipacc-list">' + list.map(function (u) {
          return '<div class="shipacc-entry">' +
            '<div class="shipacc-entry-main">' +
              '<div class="shipacc-entry-head">' +
                '<span class="shipacc-entry-title">' + esc(u.itemName) + '</span>' +
                '<span class="shipacc-badge shipacc-badge-sale">' + esc(yen(u.unitPrice)) + ' / ' + esc(u.unitLabel) + '</span>' +
              '</div>' +
              '<div class="shipacc-entry-meta">' +
                [
                  u.cropName ? ('作物: ' + u.cropName) : '',
                  u.destination ? ('出荷先: ' + u.destination) : '全出荷先共通',
                  u.note || ''
                ].filter(Boolean).join(' ／ ') +
              '</div>' +
            '</div>' +
            '<div class="shipacc-entry-btns">' +
              '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-unit" data-id="' + esc(u.id) + '">編集</button>' +
              '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-unit" data-id="' + esc(u.id) + '">削除</button>' +
            '</div>' +
          '</div>';
        }).join('') + '</div>';

    return '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>' + (uf.id ? '✏️ 単価設定を編集' : '🏷️ 出荷単価を新規登録') + '</span>' +
          (uf.id ? '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="cancel-edit-unit">新規登録へ</button>' : '') +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>品目・商品名 *</label><input type="text" class="shipacc-input" list="shipaccCropList" placeholder="例: キャベツ L玉 8個入" data-unit-field="itemName" value="' + esc(uf.itemName) + '"></div>' +
          '<div class="shipacc-field"><label>単価（円）*</label><input type="number" inputmode="decimal" min="0" step="any" class="shipacc-input shipacc-input-num" placeholder="例: 1200" data-unit-field="unitPrice" value="' + esc(uf.unitPrice) + '"></div>' +
          '<div class="shipacc-field"><label>販売単位 *</label><input type="text" class="shipacc-input" list="shipaccUnitList" placeholder="例: 箱、個、袋" data-unit-field="unitLabel" value="' + esc(uf.unitLabel) + '"></div>' +
        '</div>' +
        '<div class="shipacc-field" style="margin-bottom:8px;">' +
          '<label>単位プリセット</label>' +
          '<div class="shipacc-chips">' + unitChips + '</div>' +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>作物名（任意）</label><input type="text" class="shipacc-input" list="shipaccCropList" placeholder="例: キャベツ" data-unit-field="cropName" value="' + esc(uf.cropName) + '"></div>' +
          '<div class="shipacc-field"><label>出荷先（取引先・空欄で共通）</label>' +
            renderPartnerSelect({
              value: uf.destination,
              selectAttr: 'data-unit-dest-select',
              targetKey: 'unit',
              emptyLabel: '全出荷先共通'
            }) +
          '</div>' +
          '<div class="shipacc-field"><label>備考（任意）</label><input type="text" class="shipacc-input" placeholder="規格・メモなど" data-unit-field="note" value="' + esc(uf.note) + '"></div>' +
        '</div>' +
        '<div style="display:flex;justify-content:flex-end;">' +
          '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="save-unit"' + (state.saving ? ' disabled' : '') + '>' +
            (state.saving ? '保存中...' : (uf.id ? '💾 単価を更新する' : '💾 単価を登録する')) +
          '</button>' +
        '</div>' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>📋 登録済み単価一覧（' + list.length + '/' + state.unitPrices.length + '件）</span>' +
          '<input type="search" class="shipacc-input" style="max-width:220px;padding:6px 9px;font-size:13px;" placeholder="🔍 絞り込み..." data-unit-field="filter" value="' + esc(uf.filter) + '">' +
        '</div>' +
        destFilterChips +
        rowsHtml +
      '</div>';
  }

  function renderSummaryTab() {
    var k = computeSummaryTotals();

    // 出荷先別売上
    var destMap = {};
    state.sales.forEach(function (s) {
      var d = s.destination || '未設定';
      if (!destMap[d]) destMap[d] = { destination: d, qty: 0, total: 0, count: 0 };
      destMap[d].qty += Number(s.quantity) || 0;
      destMap[d].total += Number(s.totalAmount) || 0;
      destMap[d].count += 1;
    });
    var destRows = Object.keys(destMap).map(function (key) { return destMap[key]; })
      .sort(function (a, b) { return b.total - a.total; });

    var destTableHtml = !destRows.length
      ? '<div class="shipacc-empty">売上データがありません</div>'
      : '<div class="shipacc-table-wrap"><table class="shipacc-table"><thead><tr><th>出荷先</th><th class="is-num">件数</th><th class="is-num">販売数合計</th><th class="is-num">売上</th><th>構成比</th></tr></thead><tbody>' +
        destRows.map(function (r) {
          var pct = k.totalSales > 0 ? Math.round((r.total / k.totalSales) * 100) : 0;
          return '<tr>' +
            '<td><b>' + esc(r.destination) + '</b></td>' +
            '<td class="is-num">' + r.count + '件</td>' +
            '<td class="is-num">' + esc(fmtQty(r.qty)) + '</td>' +
            '<td class="is-num" style="color:#15803d;font-weight:800;">' + esc(yen(r.total)) + '</td>' +
            '<td><span class="shipacc-bar-track"><span class="shipacc-bar-fill" style="width:' + pct + '%;"></span></span> ' + pct + '%</td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';

    // 品目別売上
    var itemMap = {};
    state.sales.forEach(function (s) {
      var key = s.itemName + '\t' + s.unitLabel;
      if (!itemMap[key]) itemMap[key] = { itemName: s.itemName, unitLabel: s.unitLabel, qty: 0, total: 0, count: 0 };
      itemMap[key].qty += Number(s.quantity) || 0;
      itemMap[key].total += Number(s.totalAmount) || 0;
      itemMap[key].count += 1;
    });
    var itemRows = Object.keys(itemMap).map(function (key) { return itemMap[key]; })
      .sort(function (a, b) { return b.total - a.total; });

    var itemTableHtml = !itemRows.length
      ? '<div class="shipacc-empty">売上データがありません</div>'
      : '<div class="shipacc-table-wrap"><table class="shipacc-table"><thead><tr><th>品目</th><th class="is-num">数量</th><th class="is-num">売上</th><th>構成比</th></tr></thead><tbody>' +
        itemRows.map(function (r) {
          var pct = k.totalSales > 0 ? Math.round((r.total / k.totalSales) * 100) : 0;
          return '<tr>' +
            '<td><b>' + esc(r.itemName) + '</b></td>' +
            '<td class="is-num">' + esc(fmtQty(r.qty)) + esc(r.unitLabel) + '</td>' +
            '<td class="is-num" style="color:#15803d;font-weight:800;">' + esc(yen(r.total)) + '</td>' +
            '<td><span class="shipacc-bar-track"><span class="shipacc-bar-fill" style="width:' + pct + '%;"></span></span> ' + pct + '%</td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';

    // 費目別経費
    var catMap = {};
    state.expenses.forEach(function (e) {
      var cat = e.expenseKind === 'labor' ? '人件費' : (e.category || 'その他');
      if (!catMap[cat]) catMap[cat] = { cat: cat, count: 0, total: 0 };
      catMap[cat].count += 1;
      catMap[cat].total += Number(e.amount) || 0;
    });
    var catRows = Object.keys(catMap).map(function (key) { return catMap[key]; })
      .sort(function (a, b) { return b.total - a.total; });

    var catTableHtml = !catRows.length
      ? '<div class="shipacc-empty">経費データがありません</div>'
      : '<div class="shipacc-table-wrap"><table class="shipacc-table"><thead><tr><th>費目</th><th class="is-num">件数</th><th class="is-num">金額</th><th>構成比</th></tr></thead><tbody>' +
        catRows.map(function (r) {
          var pct = k.totalExpense > 0 ? Math.round((r.total / k.totalExpense) * 100) : 0;
          return '<tr>' +
            '<td><b>' + esc(r.cat) + '</b></td>' +
            '<td class="is-num">' + r.count + '件</td>' +
            '<td class="is-num" style="color:#c2410c;font-weight:800;">' + esc(yen(r.total)) + '</td>' +
            '<td><span class="shipacc-bar-track"><span class="shipacc-bar-fill is-exp" style="width:' + pct + '%;"></span></span> ' + pct + '%</td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';

    // 日別収支
    var dayMap = {};
    state.sales.forEach(function (s) {
      if (!dayMap[s.saleDate]) dayMap[s.saleDate] = { date: s.saleDate, sales: 0, exp: 0 };
      dayMap[s.saleDate].sales += Number(s.totalAmount) || 0;
    });
    state.expenses.forEach(function (e) {
      if (!dayMap[e.expenseDate]) dayMap[e.expenseDate] = { date: e.expenseDate, sales: 0, exp: 0 };
      dayMap[e.expenseDate].exp += Number(e.amount) || 0;
    });
    var dayRows = Object.keys(dayMap).map(function (d) { return dayMap[d]; })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; });

    var dayTableHtml = !dayRows.length
      ? '<div class="shipacc-empty">取引データがありません</div>'
      : '<div class="shipacc-table-wrap"><table class="shipacc-table"><thead><tr><th>日付</th><th class="is-num">売上</th><th class="is-num">経費</th><th class="is-num">収支</th></tr></thead><tbody>' +
        dayRows.map(function (r) {
          var diff = r.sales - r.exp;
          return '<tr>' +
            '<td>' + esc(r.date) + '</td>' +
            '<td class="is-num" style="color:#15803d;">' + esc(yen(r.sales)) + '</td>' +
            '<td class="is-num" style="color:#c2410c;">' + esc(yen(r.exp)) + '</td>' +
            '<td class="is-num" style="font-weight:800;color:' + (diff >= 0 ? '#1d4ed8' : '#b91c1c') + ';">' + (diff > 0 ? '+' : '') + esc(yen(diff)) + '</td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';

    return '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>📊 ' + esc(formatYmLabel(state.ym)) + ' の集計レポート</span>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
            '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="switch-tab" data-tab="list">📋 記録一覧を見る</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-primary shipacc-btn-sm" data-action="export-csv">📥 会計CSV出力</button>' +
          '</div>' +
        '</div>' +
        '<div style="font-weight:800;font-size:13px;color:#1d4ed8;margin:4px 0 6px;">🏪 出荷先別売上</div>' +
        destTableHtml +
        '<div style="font-weight:800;font-size:13px;color:#15803d;margin:14px 0 6px;">📦 品目別売上</div>' +
        itemTableHtml +
        '<div style="font-weight:800;font-size:13px;color:#c2410c;margin:14px 0 6px;">🧾 費目別経費</div>' +
        catTableHtml +
        '<div style="font-weight:800;font-size:13px;color:#1d4ed8;margin:14px 0 6px;">📅 日別収支</div>' +
        dayTableHtml +
      '</div>';
  }

  // ==================================================================
  // 📈 すきとく分析エンジン & UI
  // ==================================================================
  var HALF_KANA_TO_FULL = {
    'ｱ': 'ア', 'ｲ': 'イ', 'ｳ': 'ウ', 'ｴ': 'エ', 'ｵ': 'オ',
    'ｶ': 'カ', 'ｷ': 'キ', 'ｸ': 'ク', 'ｹ': 'ケ', 'ｺ': 'コ',
    'ｻ': 'サ', 'ｼ': 'シ', 'ｽ': 'ス', 'ｾ': 'セ', 'ｿ': 'ソ',
    'ﾀ': 'タ', 'ﾁ': 'チ', 'ﾂ': 'ツ', 'ﾃ': 'テ', 'ﾄ': 'ト',
    'ﾅ': 'ナ', 'ﾆ': 'ニ', 'ﾇ': 'ヌ', 'ﾈ': 'ネ', 'ﾉ': 'ノ',
    'ﾊ': 'ハ', 'ﾋ': 'ヒ', 'ﾌ': 'フ', 'ﾍ': 'ヘ', 'ﾎ': 'ホ',
    'ﾏ': 'マ', 'ﾐ': 'ミ', 'ﾑ': 'ム', 'ﾒ': 'メ', 'ﾓ': 'モ',
    'ﾔ': 'ヤ', 'ﾕ': 'ユ', 'ﾖ': 'ヨ',
    'ﾗ': 'ラ', 'ﾘ': 'リ', 'ﾙ': 'ル', 'ﾚ': 'レ', 'ﾛ': 'ロ',
    'ﾜ': 'ワ', 'ｦ': 'ヲ', 'ﾝ': 'ン',
    'ｧ': 'ァ', 'ｨ': 'ィ', 'ｩ': 'ゥ', 'ｪ': 'ェ', 'ｫ': 'ォ',
    'ｯ': 'ッ', 'ｬ': 'ャ', 'ｭ': 'ュ', 'ｮ': 'ョ',
    '｡': '。', '｢': '「', '｣': '」', '､': '、', '･': '・', 'ｰ': 'ー'
  };
  var HALF_DAKUTEN = {
    'ｶ': 'ガ', 'ｷ': 'ギ', 'ｸ': 'グ', 'ｹ': 'ゲ', 'ｺ': 'ゴ',
    'ｻ': 'ザ', 'ｼ': 'ジ', 'ｽ': 'ズ', 'ｾ': 'ゼ', 'ｿ': 'ゾ',
    'ﾀ': 'ダ', 'ﾁ': 'ヂ', 'ﾂ': 'ヅ', 'ﾃ': 'デ', 'ﾄ': 'ド',
    'ﾊ': 'バ', 'ﾋ': 'ビ', 'ﾌ': 'ブ', 'ﾍ': 'ベ', 'ﾎ': 'ボ',
    'ｳ': 'ヴ', 'ﾜ': 'ヷ', 'ｦ': 'ヺ'
  };
  var HALF_HANDAKUTEN = {
    'ﾊ': 'パ', 'ﾋ': 'ピ', 'ﾌ': 'プ', 'ﾍ': 'ペ', 'ﾎ': 'ポ'
  };

  function toFullWidthKana(str) {
    var s = String(str == null ? '' : str);
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      var next = s[i + 1];
      if (next === 'ﾞ' && HALF_DAKUTEN[ch]) {
        out += HALF_DAKUTEN[ch];
        i++;
        continue;
      }
      if (next === 'ﾟ' && HALF_HANDAKUTEN[ch]) {
        out += HALF_HANDAKUTEN[ch];
        i++;
        continue;
      }
      out += HALF_KANA_TO_FULL[ch] || ch;
    }
    return out;
  }

  function normTextCommon(s) {
    return toFullWidthKana(String(s == null ? '' : s).trim())
      .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) {
        return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
      })
      .replace(/[\u3041-\u3096]/g, function (ch) {
        return String.fromCharCode(ch.charCodeAt(0) + 0x60);
      })
      .toLowerCase();
  }

  function normCropBase(name) {
    var exact = normTextCommon(name).replace(/[\s　・\-_]/g, '');
    var stripped = normTextCommon(name)
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/[\s　・\-_]/g, '')
      .replace(/(?:\d+(?:\.\d+)?(?:g|kg|本|個|玉|束|袋|p)|2l|ll|xl|ss|l|m|s|大|中|小)+$/gi, '');
    return { exact: exact, base: stripped || exact };
  }

  function normStoreKey(name) {
    return normTextCommon(name)
      .replace(/[\s　・\-_]/g, '')
      .replace(/店$/, '');
  }

  function calcPriceRecommendation(avgPrice, sellRate) {
    var avg = Number(avgPrice) || 0;
    if (sellRate == null || !Number.isFinite(Number(sellRate)) || avg <= 0) {
      return { action: 'none', label: '—', recommendedPrice: null, deltaPct: null };
    }
    var r = Number(sellRate);
    if (r >= 95) {
      return { action: 'up', label: '↑ 値上げ推奨 (+10%)', recommendedPrice: Math.round(avg * 1.10), deltaPct: 10 };
    }
    if (r >= 85) {
      return { action: 'up', label: '↑ 値上げ推奨 (+5%)', recommendedPrice: Math.round(avg * 1.05), deltaPct: 5 };
    }
    if (r >= 65) {
      return { action: 'keep', label: '→ 現状維持', recommendedPrice: Math.round(avg), deltaPct: 0 };
    }
    if (r >= 50) {
      return { action: 'down', label: '↓ 値下げ検討 (-5%)', recommendedPrice: Math.round(avg * 0.95), deltaPct: -5 };
    }
    return { action: 'down', label: '↓ 値下げ検討 (-10%)', recommendedPrice: Math.round(avg * 0.90), deltaPct: -10 };
  }

  function parseSukitokuTableText(rawText, fallbackYm, fallbackDate) {
    var src = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    if (!src) return [];
    var lines = src.split('\n').filter(function (l) { return l.trim() !== ''; });
    if (!lines.length) return [];
    var delim = lines[0].indexOf('\t') >= 0 ? '\t' : ',';
    var rows = lines.map(function (line) {
      if (delim === '\t') return line.split('\t').map(function (c) { return c.trim(); });
      var cells = [];
      var cur = '';
      var inQ = false;
      for (var i = 0; i < line.length; i++) {
        var ch = line[i];
        if (ch === '"') {
          if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = !inQ;
        } else if (ch === ',' && !inQ) {
          cells.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cells.push(cur.trim());
      return cells;
    });

    var findCols = function (hdr) {
      var idx = { date: -1, client: -1, store: -1, productCode: -1, crop: -1, shipped: -1, sold: -1, price: -1, amount: -1 };
      hdr.forEach(function (h, i) {
        var t = String(h || '').replace(/[\s　]+/g, '');
        if (!t) return;
        if (idx.date < 0 && /(日付|売上日|販売日|出荷日|年月日)/.test(t)) idx.date = i;
        else if (idx.client < 0 && /^(取引先|企業|チェーン)$/.test(t)) idx.client = i;
        else if (idx.store < 0 && /(店舗|店名|売場|納品先|出荷先|拠点)/.test(t)) idx.store = i;
        else if (idx.productCode < 0 && /(商品コード|コード|jan)/.test(t.toLowerCase())) idx.productCode = i;
        else if (idx.crop < 0 && /(作物|品目|商品名|商品|品名|名称)/.test(t)) idx.crop = i;
        else if (idx.shipped < 0 && /(出荷数|出荷個数|出荷量|納品数|入荷数)/.test(t)) idx.shipped = i;
        else if (idx.sold < 0 && /(販売数|販売個数|売上数|売上個数|数量|個数|点数|売数)/.test(t)) idx.sold = i;
        else if (idx.price < 0 && /(単価|売価|価格)/.test(t)) idx.price = i;
        else if (idx.amount < 0 && /(店舗売上計|売上金額|販売金額|金額|売上計|売上|小計)/.test(t)) idx.amount = i;
      });
      return idx;
    };

    var headerIdx = -1;
    var cols = null;
    for (var r = 0; r < Math.min(20, rows.length); r++) {
      var c = findCols(rows[r]);
      if (c.crop >= 0 && (c.sold >= 0 || c.amount >= 0)) {
        headerIdx = r;
        cols = c;
        break;
      }
    }

    var startRow = headerIdx >= 0 ? headerIdx + 1 : 0;
    if (!cols) {
      var firstLen = rows[0].length;
      if (firstLen >= 6) {
        cols = { date: 0, client: -1, store: 1, productCode: -1, crop: 2, shipped: 3, sold: 4, price: -1, amount: 5 };
      } else if (firstLen === 5) {
        cols = { date: 0, client: -1, store: 1, productCode: -1, crop: 2, shipped: -1, sold: 3, price: -1, amount: 4 };
      } else {
        return [];
      }
    }

    var producerMatch = String(rawText || '').match(/【([^】]+)】/);
    var producerNorm = producerMatch ? producerMatch[1].replace(/[\s　]+/g, '') : '';
    var stripProd = function (rawCrop) {
      var cp = String(rawCrop || '').trim();
      if (!cp || !producerNorm) return cp;
      var pos = 0;
      var mLen = 0;
      while (pos < cp.length && mLen < producerNorm.length) {
        if (/[\s　]/.test(cp[pos])) { pos++; continue; }
        if (cp[pos] !== producerNorm[mLen]) return cp;
        pos++;
        mLen++;
      }
      if (mLen === producerNorm.length) {
        var rest = cp.slice(pos).replace(/^[\s　]+/, '').trim();
        return rest || cp;
      }
      return cp;
    };

    var fbDate = fallbackDate || jstNow().ymd;
    var fbYear = (fallbackYm && /^\d{4}/.test(fallbackYm)) ? fallbackYm.slice(0, 4) : fbDate.slice(0, 4);
    var normYmd = function (raw) {
      var s = toHalfNumStr(String(raw || '').trim());
      var m = s.match(/(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})/);
      if (m) return m[1] + '-' + String(Number(m[2])).padStart(2, '0') + '-' + String(Number(m[3])).padStart(2, '0');
      m = s.match(/(\d{1,2})[-/月.](\d{1,2})/);
      if (m) return fbYear + '-' + String(Number(m[1])).padStart(2, '0') + '-' + String(Number(m[2])).padStart(2, '0');
      return '';
    };
    var cleanNum = function (raw) {
      var s = String(raw == null ? '' : raw).replace(/[￥¥円個箱袋パック件点,\s]/g, '');
      return parseNum(s);
    };

    var lastDate = fbDate;
    var out = [];
    for (var i = startRow; i < rows.length; i++) {
      var row = rows[i];
      if (!row || !row.length) continue;
      var col0Compact = String(row[0] || '').replace(/[\s　]+/g, '').trim();
      if (/^(合計|小計|総計|計|徳島合計|関西合計|ページ合計)$/.test(col0Compact)) continue;
      var crop = cols.crop >= 0 ? toFullWidthKana(stripProd(row[cols.crop] || '')) : '';
      if (!crop || /^(合計|小計|総計|計|ページ合計)$/.test(crop.replace(/[\s　]+/g, ''))) continue;

      var d = cols.date >= 0 ? normYmd(row[cols.date]) : '';
      if (d) lastDate = d;
      else d = lastDate;

      var client = (cols.client >= 0 && cols.client != null) ? toFullWidthKana(String(row[cols.client] || '').trim()) : '';
      var rawStore = cols.store >= 0 ? toFullWidthKana(String(row[cols.store] || '').trim()) : '';
      var store = (client && rawStore && client !== rawStore) ? (client + ' ' + rawStore) : (rawStore || client);
      var shipped = cols.shipped >= 0 ? cleanNum(row[cols.shipped]) : null;
      var sold = (cols.sold >= 0 ? cleanNum(row[cols.sold]) : null) || 0;
      var amt = (cols.amount >= 0 ? cleanNum(row[cols.amount]) : null) || 0;
      var price = (cols.price >= 0 ? cleanNum(row[cols.price]) : null) || 0;
      if (amt === 0 && price > 0 && sold > 0) amt = Math.round(price * sold);
      if (price === 0 && amt > 0 && sold > 0) price = Math.round((amt / sold) * 100) / 100;
      if (sold <= 0 && amt <= 0 && (shipped == null || shipped <= 0)) continue;

      out.push({
        saleDate: d,
        ...(client ? { clientName: client } : {}),
        storeName: store || '未指定',
        cropName: crop,
        shippedQty: (shipped != null && shipped >= 0) ? Math.round(shipped * 1000) / 1000 : null,
        soldQty: Math.round(sold * 1000) / 1000,
        unitPrice: Math.round(price * 100) / 100,
        amount: Math.round(amt),
        source: 'manual_import'
      });
    }
    return out;
  }

  function computeSukitokuAnalytics(input) {
    input = input || {};
    var records = Array.isArray(input.sukitokuRecords) ? input.sukitokuRecords : (state.sukitokuRecords || []);
    var shipments = Array.isArray(input.shipments) ? input.shipments : (state.shipments || []);
    var mstCfg = input.shipMstConfig !== undefined ? input.shipMstConfig : state.shipMstConfig;
    var mstHolidays = input.shipMstHolidays !== undefined ? input.shipMstHolidays : state.shipMstHolidays;
    var mstPlans = input.shipMstPlansByDate !== undefined ? input.shipMstPlansByDate : state.shipMstPlansByDate;
    var mstEngine = input.ShippingMasterEngine || global.ShippingMasterEngine || null;

    var mstStoreCrop = {};
    var mstCrop = {};
    var mstStore = {};
    if (mstCfg && mstEngine && typeof mstEngine.computeDailyAllocation === 'function' && mstPlans) {
      var hDates = (mstHolidays && mstHolidays.dates) ? mstHolidays.dates : {};
      Object.keys(mstPlans).forEach(function (dt) {
        var plan = mstPlans[dt];
        if (!plan) return;
        try {
          var alloc = mstEngine.computeDailyAllocation(mstCfg, hDates, dt, plan);
          if (!alloc || !Array.isArray(alloc.rows)) return;
          alloc.rows.forEach(function (r) {
            var sName = r.store && r.store.storeName ? r.store.storeName : '';
            var cChain = r.store && r.store.chainName ? r.store.chainName : '';
            var keys = [];
            var k1 = normStoreKey(sName);
            if (k1) keys.push(k1);
            var k2 = cChain ? normStoreKey(cChain + sName) : '';
            if (k2 && k2 !== k1) keys.push(k2);
            if (!keys.length || !r.qtys) return;
            Object.keys(r.qtys).forEach(function (cName) {
              var q = Number(r.qtys[cName]) || 0;
              if (q <= 0) return;
              var cb = normCropBase(cName).base;
              mstCrop[cb] = (mstCrop[cb] || 0) + q;
              keys.forEach(function (sKey) {
                var csKey = sKey + '|' + cb;
                mstStoreCrop[csKey] = (mstStoreCrop[csKey] || 0) + q;
                mstStore[sKey] = (mstStore[sKey] || 0) + q;
              });
            });
          });
        } catch (e) {}
      });
    }

    var recCropShipped = {};
    shipments.forEach(function (s) {
      var dest = String(s.destination || '');
      if (dest.indexOf('すきとく') < 0) return;
      var cb = normCropBase(s.cropName).base;
      if (!cb) return;
      recCropShipped[cb] = (recCropShipped[cb] || 0) + (Number(s.totalPieces) || 0);
    });

    var cropStoreMap = {};
    var cropMap = {};
    var storeMap = {};
    var dayMap = {};

    records.forEach(function (r) {
      var cName = String(r.cropName || '').trim() || '未設定';
      var sName = String(r.storeName || '').trim() || '未指定';
      var cNorm = normCropBase(cName);
      var sKey = normStoreKey(sName);
      var sold = Number(r.soldQty) || 0;
      var amt = Number(r.amount) || 0;
      var recShip = (r.shippedQty != null && Number(r.shippedQty) > 0) ? Number(r.shippedQty) : 0;

      var csId = cNorm.base + '\t' + sKey;
      if (!cropStoreMap[csId]) {
        cropStoreMap[csId] = {
          cropName: cName,
          cropBase: cNorm.base,
          storeName: sName,
          storeKey: sKey,
          soldQty: 0,
          recShippedQty: 0,
          amount: 0,
          count: 0
        };
      }
      cropStoreMap[csId].soldQty += sold;
      cropStoreMap[csId].recShippedQty += recShip;
      cropStoreMap[csId].amount += amt;
      cropStoreMap[csId].count += 1;

      if (!cropMap[cNorm.base]) {
        cropMap[cNorm.base] = {
          cropName: cName,
          cropBase: cNorm.base,
          soldQty: 0,
          recShippedQty: 0,
          amount: 0,
          count: 0,
          stores: {}
        };
      }
      cropMap[cNorm.base].soldQty += sold;
      cropMap[cNorm.base].recShippedQty += recShip;
      cropMap[cNorm.base].amount += amt;
      cropMap[cNorm.base].count += 1;
      cropMap[cNorm.base].stores[sKey] = true;

      if (!storeMap[sKey]) {
        storeMap[sKey] = {
          storeName: sName,
          storeKey: sKey,
          soldQty: 0,
          recShippedQty: 0,
          amount: 0,
          count: 0,
          crops: {}
        };
      }
      storeMap[sKey].soldQty += sold;
      storeMap[sKey].recShippedQty += recShip;
      storeMap[sKey].amount += amt;
      storeMap[sKey].count += 1;
      storeMap[sKey].crops[cNorm.base] = true;

      if (r.saleDate) {
        if (!dayMap[r.saleDate]) dayMap[r.saleDate] = { date: r.saleDate, soldQty: 0, shippedQty: 0, amount: 0 };
        dayMap[r.saleDate].soldQty += sold;
        dayMap[r.saleDate].shippedQty += recShip;
        dayMap[r.saleDate].amount += amt;
      }
    });

    var cropStoreRows = Object.keys(cropStoreMap).map(function (k) {
      var item = cropStoreMap[k];
      var mstVal = mstStoreCrop[item.storeKey + '|' + item.cropBase] || 0;
      var shipped = item.recShippedQty > 0 ? item.recShippedQty : mstVal;
      var sellRate = shipped > 0 ? Math.round((item.soldQty / shipped) * 1000) / 10 : null;
      var avgPrice = item.soldQty > 0 ? Math.round((item.amount / item.soldQty) * 10) / 10 : 0;
      return {
        cropName: item.cropName,
        cropBase: item.cropBase,
        storeName: item.storeName,
        soldQty: Math.round(item.soldQty * 1000) / 1000,
        shippedQty: shipped > 0 ? Math.round(shipped * 1000) / 1000 : null,
        sellRate: sellRate,
        amount: Math.round(item.amount),
        avgPrice: avgPrice,
        rec: calcPriceRecommendation(avgPrice, sellRate)
      };
    }).sort(function (a, b) { return b.amount - a.amount; });

    var allCropBases = {};
    Object.keys(cropMap).forEach(function (b) { allCropBases[b] = true; });
    Object.keys(recCropShipped).forEach(function (b) { allCropBases[b] = true; });

    var cropRows = Object.keys(allCropBases).map(function (cb) {
      var item = cropMap[cb];
      var displayName = item ? item.cropName : '';
      if (!displayName) {
        var hitShip = shipments.find(function (s) {
          return String(s.destination || '').indexOf('すきとく') >= 0 && normCropBase(s.cropName).base === cb;
        });
        displayName = hitShip ? hitShip.cropName : cb;
      }
      var sold = item ? item.soldQty : 0;
      var amt = item ? item.amount : 0;
      var recShip = item ? item.recShippedQty : 0;
      var mstShip = mstCrop[cb] || 0;
      var logShip = recCropShipped[cb] || 0;
      var shipped = Math.max(recShip, mstShip, logShip);
      var sellRate = shipped > 0 ? Math.round((sold / shipped) * 1000) / 10 : null;
      var avgPrice = sold > 0 ? Math.round((amt / sold) * 10) / 10 : 0;
      return {
        cropName: displayName,
        cropBase: cb,
        soldQty: Math.round(sold * 1000) / 1000,
        shippedQty: shipped > 0 ? Math.round(shipped * 1000) / 1000 : null,
        sellRate: sellRate,
        amount: Math.round(amt),
        avgPrice: avgPrice,
        rec: calcPriceRecommendation(avgPrice, sellRate),
        storeCount: item ? Object.keys(item.stores).length : 0,
        recordCount: item ? item.count : 0
      };
    }).sort(function (a, b) { return b.amount - a.amount; });

    var rawStoreRows = Object.keys(storeMap).map(function (sk) {
      var item = storeMap[sk];
      var mstVal = mstStore[sk] || 0;
      var shipped = item.recShippedQty > 0 ? item.recShippedQty : mstVal;
      var sellRate = shipped > 0 ? Math.round((item.soldQty / shipped) * 1000) / 10 : null;
      var avgPrice = item.soldQty > 0 ? Math.round((item.amount / item.soldQty) * 10) / 10 : 0;
      return {
        storeName: item.storeName,
        storeKey: sk,
        soldQty: Math.round(item.soldQty * 1000) / 1000,
        shippedQty: shipped > 0 ? Math.round(shipped * 1000) / 1000 : null,
        sellRate: sellRate,
        amount: Math.round(item.amount),
        avgPrice: avgPrice,
        cropCount: Object.keys(item.crops).length
      };
    });

    var maxStoreSales = rawStoreRows.reduce(function (m, r) { return Math.max(m, r.amount); }, 0);
    var maxStoreSold = rawStoreRows.reduce(function (m, r) { return Math.max(m, r.soldQty); }, 0);
    var storeRows = rawStoreRows.map(function (r) {
      var salesRatio = maxStoreSales > 0 ? (r.amount / maxStoreSales) * 100 : 0;
      var soldRatio = maxStoreSold > 0 ? (r.soldQty / maxStoreSold) * 100 : 0;
      var score = r.sellRate != null
        ? Math.round(Math.min(100, r.sellRate) * 0.5 + salesRatio * 0.5)
        : Math.round(salesRatio * 0.7 + soldRatio * 0.3);
      var grade = score >= 80 ? 'S' : (score >= 60 ? 'A' : (score >= 40 ? 'B' : 'C'));
      return Object.assign({}, r, { rankScore: score, rankGrade: grade });
    }).sort(function (a, b) {
      if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
      return b.amount - a.amount;
    }).map(function (r, idx) {
      return Object.assign({}, r, { rank: idx + 1 });
    });

    var totalAmount = 0;
    var totalSoldQty = 0;
    var totalShippedQty = 0;
    cropRows.forEach(function (c) {
      totalAmount += c.amount;
      totalSoldQty += c.soldQty;
      if (c.shippedQty != null) totalShippedQty += c.shippedQty;
    });
    var overallSellRate = totalShippedQty > 0 ? Math.round((totalSoldQty / totalShippedQty) * 1000) / 10 : null;
    var overallAvgPrice = totalSoldQty > 0 ? Math.round((totalAmount / totalSoldQty) * 10) / 10 : 0;

    var dailyRows = Object.keys(dayMap).map(function (d) { return dayMap[d]; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });

    return {
      totalAmount: Math.round(totalAmount),
      totalSoldQty: Math.round(totalSoldQty * 1000) / 1000,
      totalShippedQty: totalShippedQty > 0 ? Math.round(totalShippedQty * 1000) / 1000 : null,
      overallSellRate: overallSellRate,
      overallAvgPrice: overallAvgPrice,
      cropRows: cropRows,
      storeRows: storeRows,
      cropStoreRows: cropStoreRows,
      dailyRows: dailyRows
    };
  }

  function renderSukitokuDailySvg(dailyRows) {
    if (!dailyRows || !dailyRows.length) {
      return '<div class="shipacc-empty">日別売上データがありません</div>';
    }
    var w = Math.max(360, dailyRows.length * 42 + 44);
    var h = 150;
    var padL = 16;
    var padR = 16;
    var padT = 22;
    var padB = 34;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var maxAmt = dailyRows.reduce(function (m, d) { return Math.max(m, d.amount); }, 0) || 1;
    var step = plotW / dailyRows.length;
    var barW = Math.min(28, Math.max(12, step * 0.62));

    var bars = dailyRows.map(function (d, idx) {
      var bh = Math.max(2, Math.round((d.amount / maxAmt) * plotH));
      var x = Math.round(padL + idx * step + (step - barW) / 2);
      var y = padT + (plotH - bh);
      var md = d.date.slice(5).replace('-', '/');
      var amtLbl = d.amount >= 1000 ? (Math.round(d.amount / 100) / 10 + 'k') : String(d.amount);
      return '<g>' +
        '<rect x="' + x + '" y="' + y + '" width="' + barW + '" height="' + bh + '" rx="4" fill="#16a34a"></rect>' +
        '<text x="' + (x + barW / 2) + '" y="' + (y - 4) + '" text-anchor="middle" font-size="9" font-weight="700" fill="#15803d">' + esc(amtLbl) + '</text>' +
        '<text x="' + (x + barW / 2) + '" y="' + (h - 14) + '" text-anchor="middle" font-size="9" fill="#475569">' + esc(md) + '</text>' +
      '</g>';
    }).join('');

    return '<div class="shipacc-svg-chart-wrap">' +
      '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="日別売上推移グラフ">' +
        '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (w - padR) + '" y2="' + (padT + plotH) + '" stroke="#cbd5e1" stroke-width="1"></line>' +
        bars +
      '</svg>' +
    '</div>';
  }

  function renderSukitokuTab() {
    var ui = state.sukitokuUi;
    var st = state.sukitokuStatus || {};
    var analytics = computeSukitokuAnalytics();

    var statusBadge = st.configured
      ? '<span class="shipacc-badge shipacc-badge-loc">✅ 接続設定済み（ID: ' + esc(st.loginId) + '）</span>'
      : '<span class="shipacc-badge shipacc-badge-receipt">⚠️ ID・パスワード未設定</span>';

    var credPanel = !ui.credOpen ? '' :
      '<div class="shipacc-loc-box" style="margin-top:10px;">' +
        '<div style="font-size:13px;font-weight:800;margin-bottom:6px;">🔐 すきとくログイン設定（暗号化保存）</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>ログインID *</label><input type="text" class="shipacc-input" placeholder="すきとく会員ID" data-sukitoku-ui="loginId" value="' + esc(ui.loginId || st.loginId || '') + '"></div>' +
          '<div class="shipacc-field"><label>パスワード' + (st.configured ? '（変更時のみ入力）' : ' *') + '</label><input type="password" class="shipacc-input" placeholder="••••••••" data-sukitoku-ui="password" value="' + esc(ui.password || '') + '"></div>' +
          '<div class="shipacc-field"><label>レポートURL</label><input type="url" class="shipacc-input" placeholder="https://sukitoku.com/report/detail/?" data-sukitoku-ui="reportUrl" value="' + esc(ui.reportUrl || st.reportUrl || 'https://sukitoku.com/report/detail/?') + '"></div>' +
        '</div>' +
        '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">' +
          (st.configured ? '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="sukitoku-clear-cred">設定を削除</button>' : '') +
          '<button type="button" class="shipacc-btn shipacc-btn-primary shipacc-btn-sm" data-action="sukitoku-save-cred"' + (state.saving ? ' disabled' : '') + '>💾 認証情報を保存</button>' +
        '</div>' +
      '</div>';

    var importPanel = !ui.importOpen ? '' :
      '<div class="shipacc-loc-box" style="margin-top:10px;">' +
        '<div style="font-size:13px;font-weight:800;margin-bottom:4px;">📋 すきとくレポート表コピペ / CSV取込</div>' +
        '<div style="font-size:11px;color:#475569;margin-bottom:6px;">https://sukitoku.com/report/detail/? の表をそのままコピーして貼り付けるか、CSV（日付, 店舗, 作物, 出荷数, 販売個数, 金額）を入力してください。</div>' +
        '<textarea class="shipacc-textarea" rows="5" placeholder="日付\t店舗\t作物\t出荷数\t販売個数\t金額&#10;2026-12-09\t福島\tキャベツ\t12\t10\t2100" data-sukitoku-ui="importText">' + esc(ui.importText) + '</textarea>' +
        '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="sukitoku-toggle-import">閉じる</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-primary shipacc-btn-sm" data-action="sukitoku-import-text"' + (state.saving ? ' disabled' : '') + '>📥 明細を取り込む</button>' +
        '</div>' +
      '</div>';

    var diagHtml = ui.lastDiagnostics
      ? '<div class="shipacc-diag-box">' +
          '<b>同期診断:</b> ' +
          (ui.lastDiagnostics.dateRange ? ('期間=' + esc(ui.lastDiagnostics.dateRange) + ' / ') : '') +
          'URL=' + esc(ui.lastDiagnostics.finalUrl || '') +
          (ui.lastDiagnostics.pageTitle ? (' / タイトル=' + esc(ui.lastDiagnostics.pageTitle)) : '') +
          ' / 検出テーブル=' + (ui.lastDiagnostics.tableCount || 0) +
          (ui.lastDiagnostics.detectedHeaders && ui.lastDiagnostics.detectedHeaders.length
            ? (' / 列=' + esc(ui.lastDiagnostics.detectedHeaders.join(', '))) : '') +
          (ui.lastDiagnostics.notice ? ('<div style="color:#b45309;font-weight:700;margin-top:4px;">ℹ️ ' + esc(ui.lastDiagnostics.notice) + '</div>') : '') +
        '</div>'
      : '';

    var kpiHtml = '<div class="shipacc-kpi-grid4">' +
      '<div class="shipacc-kpi-card is-sales">' +
        '<div class="shipacc-kpi-label">すきとく総売上</div>' +
        '<div class="shipacc-kpi-val">' + esc(yen(analytics.totalAmount)) + '</div>' +
        '<div class="shipacc-kpi-sub">' + state.sukitokuRecords.length + '件の明細</div>' +
      '</div>' +
      '<div class="shipacc-kpi-card is-ship">' +
        '<div class="shipacc-kpi-label">販売 / 出荷個数</div>' +
        '<div class="shipacc-kpi-val">' + esc(fmtQty(analytics.totalSoldQty)) + ' / ' + (analytics.totalShippedQty != null ? esc(fmtQty(analytics.totalShippedQty)) : '—') + '</div>' +
        '<div class="shipacc-kpi-sub">出荷記録・配分連動</div>' +
      '</div>' +
      '<div class="shipacc-kpi-card is-profit">' +
        '<div class="shipacc-kpi-label">全体販売率</div>' +
        '<div class="shipacc-kpi-val">' + (analytics.overallSellRate != null ? (analytics.overallSellRate + '%') : '—') + '</div>' +
        '<div class="shipacc-kpi-sub">' + (analytics.overallSellRate != null ? '消化率ベース' : '出荷数連携で自動算出') + '</div>' +
      '</div>' +
      '<div class="shipacc-kpi-card">' +
        '<div class="shipacc-kpi-label">全体平均単価</div>' +
        '<div class="shipacc-kpi-val">' + esc(yen(analytics.overallAvgPrice)) + '</div>' +
        '<div class="shipacc-kpi-sub">販売1個あたり平均</div>' +
      '</div>' +
    '</div>';

    var maxCropAmt = analytics.cropRows.reduce(function (m, r) { return Math.max(m, r.amount); }, 0) || 1;
    var cropChartHtml = !analytics.cropRows.length
      ? '<div class="shipacc-empty">データがありません</div>'
      : '<div class="shipacc-bar-chart">' + analytics.cropRows.slice(0, 12).map(function (c) {
          var amtPct = Math.round((c.amount / maxCropAmt) * 100);
          var ratePct = c.sellRate != null ? Math.min(100, Math.round(c.sellRate)) : 0;
          return '<div class="shipacc-bar-row">' +
            '<div>' +
              '<div style="font-weight:800;font-size:13px;">' + esc(c.cropName) + '</div>' +
              '<div style="font-size:11px;color:#64748b;">平均 ' + esc(yen(c.avgPrice)) + '</div>' +
            '</div>' +
            '<div class="shipacc-bar-dual">' +
              '<div style="display:flex;align-items:center;gap:6px;font-size:11px;">' +
                '<div class="shipacc-bar-track-lg"><div class="shipacc-bar-fill-sales" style="width:' + amtPct + '%;"></div></div>' +
                '<span style="min-width:66px;text-align:right;font-weight:800;color:#15803d;">' + esc(yen(c.amount)) + '</span>' +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:6px;font-size:11px;">' +
                '<div class="shipacc-bar-track-lg"><div class="shipacc-bar-fill-rate" style="width:' + ratePct + '%;"></div></div>' +
                '<span style="min-width:66px;text-align:right;font-weight:700;color:#1d4ed8;">' + (c.sellRate != null ? (c.sellRate + '%') : '—') + '</span>' +
              '</div>' +
            '</div>' +
            '<div><span class="shipacc-price-rec is-' + c.rec.action + '">' + esc(c.rec.label) + '</span></div>' +
          '</div>';
        }).join('') + '</div>';

    var maxStoreAmt = analytics.storeRows.reduce(function (m, r) { return Math.max(m, r.amount); }, 0) || 1;
    var storeChartHtml = !analytics.storeRows.length
      ? '<div class="shipacc-empty">店舗別データがありません</div>'
      : '<div class="shipacc-bar-chart">' + analytics.storeRows.slice(0, 15).map(function (s) {
          var amtPct = Math.round((s.amount / maxStoreAmt) * 100);
          var ratePct = s.sellRate != null ? Math.min(100, Math.round(s.sellRate)) : 0;
          return '<div class="shipacc-bar-row">' +
            '<div style="display:flex;align-items:center;gap:6px;">' +
              '<span class="shipacc-rank-badge is-' + s.rankGrade + '">' + s.rank + '位 ' + s.rankGrade + '</span>' +
              '<div style="min-width:0;"><div style="font-weight:800;font-size:13px;">' + esc(s.storeName) + '</div>' +
              '<div style="font-size:11px;color:#64748b;">販売 ' + esc(fmtQty(s.soldQty)) + '個</div></div>' +
            '</div>' +
            '<div class="shipacc-bar-dual">' +
              '<div style="display:flex;align-items:center;gap:6px;font-size:11px;">' +
                '<div class="shipacc-bar-track-lg"><div class="shipacc-bar-fill-sales" style="width:' + amtPct + '%;"></div></div>' +
                '<span style="min-width:66px;text-align:right;font-weight:800;color:#15803d;">' + esc(yen(s.amount)) + '</span>' +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:6px;font-size:11px;">' +
                '<div class="shipacc-bar-track-lg"><div class="shipacc-bar-fill-rate" style="width:' + ratePct + '%;"></div></div>' +
                '<span style="min-width:66px;text-align:right;font-weight:700;color:#1d4ed8;">' + (s.sellRate != null ? (s.sellRate + '%') : '—') + '</span>' +
              '</div>' +
            '</div>' +
            '<div style="font-size:11px;font-weight:700;color:#475569;">スコア ' + s.rankScore + '</div>' +
          '</div>';
        }).join('') + '</div>';

    var cropTableHtml = !analytics.cropRows.length
      ? '<div class="shipacc-empty">作物別データがありません</div>'
      : '<div class="shipacc-table-wrap"><table class="shipacc-table"><thead><tr><th>作物</th><th class="is-num">出荷数</th><th class="is-num">販売数</th><th class="is-num">販売率</th><th class="is-num">売上金額</th><th class="is-num">平均価格</th><th>推奨価格</th><th class="is-num">推奨目安</th></tr></thead><tbody>' +
        analytics.cropRows.map(function (c) {
          return '<tr>' +
            '<td><b>' + esc(c.cropName) + '</b></td>' +
            '<td class="is-num">' + (c.shippedQty != null ? esc(fmtQty(c.shippedQty)) : '—') + '</td>' +
            '<td class="is-num">' + esc(fmtQty(c.soldQty)) + '</td>' +
            '<td class="is-num" style="font-weight:800;color:#1d4ed8;">' + (c.sellRate != null ? (c.sellRate + '%') : '—') + '</td>' +
            '<td class="is-num" style="font-weight:800;color:#15803d;">' + esc(yen(c.amount)) + '</td>' +
            '<td class="is-num">' + esc(yen(c.avgPrice)) + '</td>' +
            '<td><span class="shipacc-price-rec is-' + c.rec.action + '">' + esc(c.rec.label) + '</span></td>' +
            '<td class="is-num" style="font-weight:800;">' + (c.rec.recommendedPrice != null ? esc(yen(c.rec.recommendedPrice)) : '—') + '</td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';

    var sortedStores = analytics.storeRows.slice().sort(function (a, b) {
      if (ui.storeSort === 'sales') return b.amount - a.amount;
      if (ui.storeSort === 'rate') return (b.sellRate != null ? b.sellRate : -1) - (a.sellRate != null ? a.sellRate : -1);
      if (ui.storeSort === 'qty') return b.soldQty - a.soldQty;
      return a.rank - b.rank;
    });
    var storeSortChips = [
      { id: 'rank', lbl: 'ランク順' },
      { id: 'sales', lbl: '売上順' },
      { id: 'rate', lbl: '販売率順' },
      { id: 'qty', lbl: '販売数順' }
    ].map(function (s) {
      return '<button type="button" class="shipacc-chip is-blue' + (ui.storeSort === s.id ? ' is-active' : '') + '" data-action="sukitoku-store-sort" data-sort="' + s.id + '">' + esc(s.lbl) + '</button>';
    }).join('');

    var storeTableHtml = !sortedStores.length
      ? '<div class="shipacc-empty">店舗別データがありません</div>'
      : '<div class="shipacc-table-wrap"><table class="shipacc-table"><thead><tr><th>順位</th><th>ランク</th><th>店舗</th><th class="is-num">出荷数</th><th class="is-num">販売数</th><th class="is-num">販売率</th><th class="is-num">売上金額</th><th class="is-num">平均単価</th><th class="is-num">スコア</th></tr></thead><tbody>' +
        sortedStores.map(function (s) {
          return '<tr>' +
            '<td><b>' + s.rank + '位</b></td>' +
            '<td><span class="shipacc-rank-badge is-' + s.rankGrade + '">' + s.rankGrade + '</span></td>' +
            '<td><b>' + esc(s.storeName) + '</b></td>' +
            '<td class="is-num">' + (s.shippedQty != null ? esc(fmtQty(s.shippedQty)) : '—') + '</td>' +
            '<td class="is-num">' + esc(fmtQty(s.soldQty)) + '</td>' +
            '<td class="is-num" style="font-weight:800;color:#1d4ed8;">' + (s.sellRate != null ? (s.sellRate + '%') : '—') + '</td>' +
            '<td class="is-num" style="font-weight:800;color:#15803d;">' + esc(yen(s.amount)) + '</td>' +
            '<td class="is-num">' + esc(yen(s.avgPrice)) + '</td>' +
            '<td class="is-num">' + s.rankScore + '</td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';

    var cropOpts = '<option value="ALL">すべての作物</option>' +
      analytics.cropRows.filter(function (c) { return c.soldQty > 0 || c.amount > 0; }).map(function (c) {
        return '<option value="' + esc(c.cropBase) + '"' + (ui.cropFilter === c.cropBase ? ' selected' : '') + '>' + esc(c.cropName) + '</option>';
      }).join('');
    var storeOpts = '<option value="ALL">すべての店舗</option>' +
      analytics.storeRows.map(function (s) {
        return '<option value="' + esc(s.storeName) + '"' + (ui.storeFilter === s.storeName ? ' selected' : '') + '>' + esc(s.storeName) + '</option>';
      }).join('');
    var filteredCS = analytics.cropStoreRows.filter(function (r) {
      if (ui.cropFilter !== 'ALL' && r.cropBase !== ui.cropFilter) return false;
      if (ui.storeFilter !== 'ALL' && r.storeName !== ui.storeFilter) return false;
      return true;
    });

    var csTableHtml = !filteredCS.length
      ? '<div class="shipacc-empty">条件に一致する作物×店舗データがありません</div>'
      : '<div class="shipacc-table-wrap"><table class="shipacc-table"><thead><tr><th>作物</th><th>店舗</th><th class="is-num">出荷数</th><th class="is-num">販売数</th><th class="is-num">販売率</th><th class="is-num">売上</th><th class="is-num">平均価格</th><th>推奨価格</th></tr></thead><tbody>' +
        filteredCS.slice(0, 100).map(function (r) {
          return '<tr>' +
            '<td><b>' + esc(r.cropName) + '</b></td>' +
            '<td>' + esc(r.storeName) + '</td>' +
            '<td class="is-num">' + (r.shippedQty != null ? esc(fmtQty(r.shippedQty)) : '—') + '</td>' +
            '<td class="is-num">' + esc(fmtQty(r.soldQty)) + '</td>' +
            '<td class="is-num" style="font-weight:800;color:#1d4ed8;">' + (r.sellRate != null ? (r.sellRate + '%') : '—') + '</td>' +
            '<td class="is-num" style="font-weight:800;color:#15803d;">' + esc(yen(r.amount)) + '</td>' +
            '<td class="is-num">' + esc(yen(r.avgPrice)) + '</td>' +
            '<td><span class="shipacc-price-rec is-' + r.rec.action + '">' + esc(r.rec.label) + '</span></td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';

    var rawListHtml = !state.sukitokuRecords.length
      ? '<div class="shipacc-empty">すきとく明細がまだありません。「⚙️ ID・パスワード設定」後に「🔄 すきとくから自動取得」または「📋 表コピペ / CSV取込」で取り込めます。</div>'
      : '<div class="shipacc-list">' + state.sukitokuRecords.slice(0, 80).map(function (r) {
          return '<div class="shipacc-entry">' +
            '<div class="shipacc-entry-main">' +
              '<div class="shipacc-entry-head">' +
                '<span class="shipacc-badge shipacc-badge-sale">' + esc(r.storeName) + '</span>' +
                '<span class="shipacc-entry-title">' + esc(r.cropName) + '</span>' +
                '<span style="font-size:12px;color:#475569;">' + esc(formatYmdWithWeekday(r.saleDate)) + '</span>' +
              '</div>' +
              '<div class="shipacc-entry-meta">' +
                '販売 ' + esc(fmtQty(r.soldQty)) + '個 × ' + esc(yen(r.unitPrice)) +
                (r.shippedQty != null ? (' ／ 出荷 ' + esc(fmtQty(r.shippedQty)) + '個') : '') +
              '</div>' +
            '</div>' +
            '<div class="shipacc-entry-right">' +
              '<div class="shipacc-amount is-sale">' + esc(yen(r.amount)) + '</div>' +
              '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="sukitoku-delete-rec" data-id="' + esc(r.id) + '" data-ym="' + esc(r.saleDate.slice(0, 7)) + '">削除</button>' +
            '</div>' +
          '</div>';
        }).join('') + '</div>';

    return '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>📈 すきとく自動集計・連携（' + esc(formatYmLabel(state.ym)) + '）</span>' +
          statusBadge +
        '</div>' +
        '<div style="font-size:11px;color:#475569;margin-bottom:8px;">' +
          '取得先: <code>' + esc(st.reportUrl || 'https://sukitoku.com/report/detail/?') + '</code>' +
          (st.lastSyncAt ? (' ／ 最終同期: ' + esc(st.lastSyncAt.slice(0, 16).replace('T', ' ')) + ' (' + (st.lastSyncCount || 0) + '件)') : '') +
          (st.lastSyncError ? ('<div style="color:#b91c1c;margin-top:4px;font-weight:700;">⚠️ ' + esc(st.lastSyncError) + '</div>') : '') +
        '</div>' +
        '<div class="shipacc-grid" style="margin-bottom:8px;">' +
          '<div class="shipacc-field"><label>取得開始日（空欄で表示月1日〜）</label><input type="date" class="shipacc-input" data-sukitoku-ui="dateFrom" value="' + esc(ui.dateFrom || '') + '"></div>' +
          '<div class="shipacc-field"><label>取得終了日（空欄で月末まで）</label><input type="date" class="shipacc-input" data-sukitoku-ui="dateTo" value="' + esc(ui.dateTo || '') + '"></div>' +
        '</div>' +
        '<div class="shipacc-add-actions">' +
          '<button type="button" class="shipacc-btn shipacc-btn-primary shipacc-btn-sm" data-action="sukitoku-sync"' + (ui.syncing ? ' disabled' : '') + '>' + (ui.syncing ? '⏳ 取得中...' : '🔄 すきとくから自動取得') + '</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="sukitoku-toggle-cred">⚙️ ID・パスワード設定</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="sukitoku-toggle-import">📋 表コピペ / CSV取込</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-blue shipacc-btn-sm" data-action="sukitoku-to-sales">💴 会計の売上へ反映</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="sukitoku-export-csv">📥 分析CSV</button>' +
        '</div>' +
        credPanel +
        importPanel +
        diagHtml +
      '</div>' +
      kpiHtml +
      '<div class="shipacc-chart-card">' +
        '<div class="shipacc-card-title"><span>📊 作物別 売上・販売率・推奨価格（↑↓）</span></div>' +
        cropChartHtml +
      '</div>' +
      '<div class="shipacc-chart-card">' +
        '<div class="shipacc-card-title"><span>🏆 店舗別 売上・販売率・ランクチャート</span></div>' +
        storeChartHtml +
      '</div>' +
      '<div class="shipacc-chart-card">' +
        '<div class="shipacc-card-title"><span>📅 日別 売上推移グラフ</span></div>' +
        renderSukitokuDailySvg(analytics.dailyRows) +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title"><span>🥬 作物別 販売率・平均価格・推奨価格</span></div>' +
        cropTableHtml +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title"><span>🏪 店舗別 販売率・ランク付け</span></div>' +
        '<div class="shipacc-chips" style="margin-bottom:8px;">' + storeSortChips + '</div>' +
        storeTableHtml +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title"><span>🔎 作物 × 店舗別 詳細</span></div>' +
        '<div class="shipacc-grid" style="margin-bottom:8px;">' +
          '<div class="shipacc-field"><label>作物フィルタ</label><select class="shipacc-select" data-sukitoku-filter="cropFilter">' + cropOpts + '</select></div>' +
          '<div class="shipacc-field"><label>店舗フィルタ</label><select class="shipacc-select" data-sukitoku-filter="storeFilter">' + storeOpts + '</select></div>' +
        '</div>' +
        csTableHtml +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>📃 取り込み明細一覧（' + state.sukitokuRecords.length + '件）</span>' +
          (state.sukitokuRecords.length && state.ym !== 'ALL'
            ? '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="sukitoku-clear-month">対象月を全削除</button>'
            : '') +
        '</div>' +
        rawListHtml +
      '</div>';
  }

  function computeFieldRatesViewData() {
    var fr = state.fieldRateFilter || {};
    var engine = global.PassionMapLotAnalytics;
    if (engine && typeof engine.compute === 'function') {
      return engine.compute({
        lots: state.lots || [],
        shipments: state.shipments || [],
        boundaryShipments: state.boundaryShipments || [],
        sales: state.sales || [],
        boundarySales: state.boundarySales || [],
        sukitokuRecords: state.sukitokuRecords || [],
        boundarySukitoku: state.boundarySukitoku || [],
        options: {
          ym: state.ym,
          fieldFilter: fr.field || 'ALL',
          cropFilter: fr.crop || 'ALL',
          onlyActiveLots: !!fr.onlyActiveLots
        }
      });
    }
    return {
      lotRows: [], fieldRows: [], fieldCropRows: [], unlinkedShipments: [], unlinkedSales: [],
      totals: {
        lotCount: 0, fieldCount: 0, harvestQty: 0, shippedQty: 0,
        sameDayShipped: 0, nextDayShipped: 0, otherDayShipped: 0, laterDayShipped: 0,
        soldQty: 0, salesAmount: 0,
        manualWasteQty: 0, autoUnshippedWasteQty: 0, preShipWasteQty: 0,
        storeWasteQty: 0, storeWasteAmount: 0, totalWasteQty: 0,
        shipRate: null, sameDayShipRate: null, laterDayShipRate: null,
        sameDayShipShare: null, laterDayShipShare: null,
        sellRateVsShip: null, sellRateVsHarvest: null,
        preShipWasteRate: null, storeWasteRateVsShip: null, storeWasteRateVsHarvest: null, wasteRate: null,
        unlinkedShipmentCount: 0, unlinkedSaleCount: 0
      }
    };
  }

  function renderFieldRatesTab() {
    var fr = state.fieldRateFilter || { crop: 'ALL', field: 'ALL', onlyActiveLots: false, expandedField: '', subView: 'fields' };
    var analytics = computeFieldRatesViewData();
    var tot = analytics.totals;
    var fmtPct = function (v) { return v != null ? (v + '%') : '—'; };

    var cropSet = {};
    var fieldSet = {};
    (state.lots || []).forEach(function (l) {
      if (l.cropName) cropSet[l.cropName] = true;
      if (l.fieldName) fieldSet[l.fieldName] = true;
    });
    var cropOpts = '<option value="ALL">すべての作物</option>' + Object.keys(cropSet).sort().map(function (c) {
      return '<option value="' + esc(c) + '"' + (fr.crop === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var fieldOpts = '<option value="ALL">すべての圃場</option>' + Object.keys(fieldSet).sort().map(function (f) {
      return '<option value="' + esc(f) + '"' + (fr.field === f ? ' selected' : '') + '>' + esc(f) + '</option>';
    }).join('');

    var unlinkedBanner = analytics.unlinkedShipments.length
      ? '<div class="shipacc-ja-warn" style="margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<span>⚠️ 収穫ロットに未紐付けの出荷記録が <b>' + analytics.unlinkedShipments.length + '件</b> あります。出荷記録を編集してロットを選択すると圃場別の出荷率に反映されます。</span>' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="switch-ship-tab" data-tab="list">出荷一覧で確認</button>' +
        '</div>'
      : '';

    var kpiGrid = '<div class="shipacc-kpi-grid4">' +
      '<div class="shipacc-kpi-card">' +
        '<div class="shipacc-kpi-label">総収穫量</div>' +
        '<div class="shipacc-kpi-val">' + esc(fmtQty(tot.harvestQty)) + '</div>' +
        '<div class="shipacc-kpi-sub">' + tot.lotCount + 'ロット / ' + tot.fieldCount + '圃場</div>' +
      '</div>' +
      '<div class="shipacc-kpi-card is-profit">' +
        '<div class="shipacc-kpi-label">出荷率（当日・後日）</div>' +
        '<div class="shipacc-kpi-val">' + esc(fmtQty(tot.shippedQty)) + ' <small style="font-size:13px;">(' + fmtPct(tot.shipRate) + ')</small></div>' +
        '<div class="shipacc-kpi-sub">当日 ' + fmtPct(tot.sameDayShipRate) + ' / 後日 ' + fmtPct(tot.laterDayShipRate) + '（出荷比 ' + fmtPct(tot.sameDayShipShare) + '/' + fmtPct(tot.laterDayShipShare) + '）</div>' +
      '</div>' +
      '<div class="shipacc-kpi-card is-sales">' +
        '<div class="shipacc-kpi-label">販売率（対出荷 / 対収穫）</div>' +
        '<div class="shipacc-kpi-val">' + esc(fmtQty(tot.soldQty)) + ' <small style="font-size:13px;">(' + fmtPct(tot.sellRateVsShip) + ')</small></div>' +
        '<div class="shipacc-kpi-sub">対収穫 ' + fmtPct(tot.sellRateVsHarvest) + ' ／ ' + esc(yen(tot.salesAmount)) + '</div>' +
      '</div>' +
      '<div class="shipacc-kpi-card is-waste">' +
        '<div class="shipacc-kpi-label">廃棄量・廃棄率</div>' +
        '<div class="shipacc-kpi-val">' + esc(fmtQty(tot.totalWasteQty)) + ' <small style="font-size:13px;">(' + fmtPct(tot.wasteRate) + ')</small></div>' +
        '<div class="shipacc-kpi-sub">選別 ' + esc(fmtQty(tot.preShipWasteQty)) + '(' + fmtPct(tot.preShipWasteRate) + ') / 店頭 ' + esc(fmtQty(tot.storeWasteQty)) + '(対出荷 ' + fmtPct(tot.storeWasteRateVsShip) + ')</div>' +
      '</div>' +
    '</div>';

    var bodyHtml = '';
    if (fr.subView === 'lots') {
      if (!analytics.lotRows.length) {
        bodyHtml = '<div class="shipacc-empty">この条件の収穫ロットがありません。「＋ 収穫ロットを作成」または作業画面から収穫ロットを登録してください。</div>';
      } else {
        bodyHtml = '<div class="shipacc-list">' + analytics.lotRows.map(function (m) {
          var l = m.lot;
          var shipRateStr = fmtPct(m.shipRate);
          var sellShipStr = fmtPct(m.sellRateVsShip);
          var sellHarvStr = fmtPct(m.sellRateVsHarvest);
          var wasteRateStr = fmtPct(m.wasteRate);
          var lagParts = [];
          if (m.sameDayShipped > 0 || m.sameDayShipRate != null) lagParts.push('当日 ' + fmtQty(m.sameDayShipped) + '(' + fmtPct(m.sameDayShipRate) + ')');
          if (m.laterDayShipped > 0 || m.laterDayShipRate != null) lagParts.push('後日 ' + fmtQty(m.laterDayShipped) + '(' + fmtPct(m.laterDayShipRate) + ')');
          var statusCls = l.status === '出荷済' ? 'shipacc-badge-sale' : (l.status === '完了' ? 'shipacc-badge-other' : 'shipacc-badge-field');
          return '<div class="shipacc-lot-subrow">' +
            '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">' +
              '<div>' +
                '<span class="shipacc-badge ' + statusCls + '">' + esc(l.status) + '</span> ' +
                '<b>' + esc(m.fieldName) + '</b> ／ <span>' + esc(m.cropName) + '</span> ' +
                '<span style="font-size:12px;color:#475569;">(' + esc(formatYmdWithWeekday(m.harvestDate)) + ')</span> ' +
                '<code style="font-size:11px;color:#64748b;">' + esc(m.lotId) + '</code>' +
              '</div>' +
              '<div style="display:flex;gap:6px;">' +
                '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-quick-lot" data-lot-id="' + esc(m.lotId) + '">編集</button>' +
                '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-quick-lot" data-lot-id="' + esc(m.lotId) + '">削除</button>' +
              '</div>' +
            '</div>' +
            '<div style="font-size:12px;color:#334155;margin-top:5px;">' +
              '収穫 <b>' + esc(fmtQty(m.harvestQty)) + esc(m.qtyUnit) + '</b> → 出荷 <b>' + esc(fmtQty(m.shippedQty)) + '個</b>（出荷率 <b style="color:#15803d;">' + esc(shipRateStr) + '</b>' +
              (lagParts.length ? ('：' + esc(lagParts.join(' / ')) + '・出荷比 ' + fmtPct(m.sameDayShipShare) + '/' + fmtPct(m.laterDayShipShare)) : '') + '） → 販売 <b>' + esc(fmtQty(m.soldQty)) + '個</b>（対出荷 <b style="color:#1d4ed8;">' + esc(sellShipStr) + '</b> / 対収穫 <b style="color:#7e22ce;">' + esc(sellHarvStr) + '</b>）' +
              (m.salesAmount > 0 ? (' ／ 売上 <b style="color:#15803d;">' + esc(yen(m.salesAmount)) + '</b>') : '') +
            '</div>' +
            '<div style="font-size:12px;color:#991b1b;margin-top:3px;">' +
              '🗑️ 廃棄 <b>' + esc(fmtQty(m.totalWasteQty)) + '個</b>（廃棄率 <b>' + esc(wasteRateStr) + '</b>：選別・未出荷 ' + esc(fmtQty(m.preShipWasteQty)) + '[' + fmtPct(m.preShipWasteRate) + '] / 店頭 ' + esc(fmtQty(m.storeWasteQty)) + '[対出荷 ' + fmtPct(m.storeWasteRateVsShip) + ']）' +
            '</div>' +
            (m.shipments.length ? '<div style="font-size:11px;color:#64748b;margin-top:4px;">出荷内訳: ' + m.shipments.map(function (sh) {
              return esc(formatMdShort(sh.shipDate)) + ' ' + esc(sh.destination || '未設定') + ' ' + esc(fmtQty(sh.usedPieces)) + '個';
            }).join(' ／ ') + '</div>' : '') +
          '</div>';
        }).join('') + '</div>';
      }
    } else {
      if (!analytics.fieldRows.length) {
        bodyHtml = '<div class="shipacc-empty">対象期間の収穫ロットがありません。「＋ 収穫ロットを作成」または作業画面から収穫ロットを登録してください。</div>';
      } else {
        bodyHtml = analytics.fieldRows.map(function (f) {
          var isExp = fr.expandedField === f.fieldName;
          var samePct = f.sameDayShipRate != null ? Math.min(100, Math.max(0, f.sameDayShipRate)) : 0;
          var laterPct = f.laterDayShipRate != null ? Math.min(Math.max(0, 100 - samePct), Math.max(0, f.laterDayShipRate)) : 0;
          var sellShipPct = f.sellRateVsShip != null ? Math.min(100, Math.max(0, f.sellRateVsShip)) : 0;
          var sellHarvPct = f.sellRateVsHarvest != null ? Math.min(100, Math.max(0, f.sellRateVsHarvest)) : 0;
          var wastePct = f.wasteRate != null ? Math.min(100, Math.max(0, f.wasteRate)) : 0;
          var lotsHtml = !isExp ? '' : '<div class="shipacc-field-card-body">' +
            f.lots.map(function (m) {
              return '<div class="shipacc-lot-subrow">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
                  '<div>' +
                    '<b>' + esc(formatYmdWithWeekday(m.harvestDate)) + '</b> ／ ' + esc(m.cropName) +
                    ' <code style="font-size:11px;color:#64748b;">' + esc(m.lotId) + '</code>' +
                    ' <span class="shipacc-badge shipacc-badge-field">' + esc(m.lot.status) + '</span>' +
                  '</div>' +
                  '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-quick-lot" data-lot-id="' + esc(m.lotId) + '">✏️ 編集</button>' +
                '</div>' +
                '<div style="font-size:12px;margin-top:4px;">' +
                  '収穫 <b>' + esc(fmtQty(m.harvestQty)) + esc(m.qtyUnit) + '</b>' +
                  ' ／ 出荷 <b>' + esc(fmtQty(m.shippedQty)) + '個</b>（<b>' + fmtPct(m.shipRate) + '</b>：当日 ' + esc(fmtQty(m.sameDayShipped)) + '[' + fmtPct(m.sameDayShipRate) + '] / 後日 ' + esc(fmtQty(m.laterDayShipped)) + '[' + fmtPct(m.laterDayShipRate) + ']・出荷比 ' + fmtPct(m.sameDayShipShare) + '/' + fmtPct(m.laterDayShipShare) + '）' +
                  ' ／ 販売 <b>' + esc(fmtQty(m.soldQty)) + '個</b>（対出荷 <b>' + fmtPct(m.sellRateVsShip) + '</b>・対収穫 <b>' + fmtPct(m.sellRateVsHarvest) + '</b>）' +
                  ' ／ <span style="color:#b91c1c;">廃棄 <b>' + esc(fmtQty(m.totalWasteQty)) + '個</b>（<b>' + fmtPct(m.wasteRate) + '</b>：選別 ' + esc(fmtQty(m.preShipWasteQty)) + ' / 店頭 ' + esc(fmtQty(m.storeWasteQty)) + '）</span>' +
                  (m.salesAmount > 0 ? (' ／ <b>' + esc(yen(m.salesAmount)) + '</b>') : '') +
                '</div>' +
                (m.shipments.length ? '<div style="font-size:11px;color:#475569;margin-top:3px;">🚚 ' + m.shipments.map(function (sh) {
                  return esc(formatMdShort(sh.shipDate)) + ' ' + esc(sh.destination) + ' ' + esc(fmtQty(sh.usedPieces)) + '個';
                }).join('、') + '</div>' : '') +
              '</div>';
            }).join('') +
          '</div>';

          return '<div class="shipacc-field-card">' +
            '<div class="shipacc-field-card-head" data-action="toggle-field-rate-expand" data-field="' + esc(f.fieldName) + '">' +
              '<div style="flex:1;min-width:200px;">' +
                '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                  '<strong style="font-size:15px;color:#0f172a;">🌾 ' + esc(f.fieldName) + '</strong>' +
                  '<span class="shipacc-badge shipacc-badge-field">' + f.lotCount + 'ロット</span>' +
                  '<span style="font-size:12px;color:#475569;">' + esc(f.cropNames.join('・')) + '</span>' +
                  (f.mixedUnits ? '<span class="shipacc-badge shipacc-badge-receipt">単位混在</span>' : '') +
                '</div>' +
                '<div style="font-size:12px;color:#334155;margin-top:4px;">' +
                  '収穫 <b>' + esc(fmtQty(f.harvestQty)) + esc(f.mixedUnits ? '' : f.unitLabel) + '</b>' +
                  ' → 出荷 <b>' + esc(fmtQty(f.shippedQty)) + '個</b>（当日 ' + esc(fmtQty(f.sameDayShipped)) + ' / 後日 ' + esc(fmtQty(f.laterDayShipped)) + '）' +
                  ' → 販売 <b>' + esc(fmtQty(f.soldQty)) + '個</b>' +
                  ' ／ 廃棄 <b style="color:#b91c1c;">' + esc(fmtQty(f.totalWasteQty)) + '個</b>（選別 ' + esc(fmtQty(f.preShipWasteQty)) + ' / 店頭 ' + esc(fmtQty(f.storeWasteQty)) + '）' +
                  (f.salesAmount > 0 ? (' ／ <b style="color:#15803d;">' + esc(yen(f.salesAmount)) + '</b>') : '') +
                '</div>' +
              '</div>' +
              '<div style="min-width:240px;flex:1;max-width:360px;">' +
                '<div class="shipacc-rate-bar-row"><span class="shipacc-rate-label">出荷率</span><div class="shipacc-rate-track"><div class="shipacc-rate-fill-sameday" style="width:' + samePct + '%;" title="当日出荷"></div><div class="shipacc-rate-fill-laterday" style="width:' + laterPct + '%;" title="後日出荷"></div></div><span class="shipacc-rate-val" style="color:#15803d;">' + fmtPct(f.shipRate) + '</span></div>' +
                '<div class="shipacc-rate-sub">当日 ' + fmtPct(f.sameDayShipRate) + '（出荷比 ' + fmtPct(f.sameDayShipShare) + '） / 後日 ' + fmtPct(f.laterDayShipRate) + '（出荷比 ' + fmtPct(f.laterDayShipShare) + '）</div>' +
                '<div class="shipacc-rate-bar-row"><span class="shipacc-rate-label">対出荷販売率</span><div class="shipacc-rate-track"><div class="shipacc-rate-fill-sellship" style="width:' + sellShipPct + '%;"></div></div><span class="shipacc-rate-val" style="color:#1d4ed8;">' + fmtPct(f.sellRateVsShip) + '</span></div>' +
                '<div class="shipacc-rate-bar-row"><span class="shipacc-rate-label">対収穫販売率</span><div class="shipacc-rate-track"><div class="shipacc-rate-fill-sellharv" style="width:' + sellHarvPct + '%;"></div></div><span class="shipacc-rate-val" style="color:#7e22ce;">' + fmtPct(f.sellRateVsHarvest) + '</span></div>' +
                '<div class="shipacc-rate-bar-row"><span class="shipacc-rate-label">廃棄率</span><div class="shipacc-rate-track"><div class="shipacc-rate-fill-waste" style="width:' + wastePct + '%;"></div></div><span class="shipacc-rate-val" style="color:#b91c1c;">' + fmtPct(f.wasteRate) + '</span></div>' +
                '<div class="shipacc-rate-sub">選別 ' + fmtPct(f.preShipWasteRate) + '（' + esc(fmtQty(f.preShipWasteQty)) + '個） / 店頭 対出荷' + fmtPct(f.storeWasteRateVsShip) + '・対収穫' + fmtPct(f.storeWasteRateVsHarvest) + '（' + esc(fmtQty(f.storeWasteQty)) + '個）</div>' +
              '</div>' +
              '<div style="font-size:12px;color:#64748b;align-self:center;">' + (isExp ? '▲ 閉じる' : '▼ ロット明細') + '</div>' +
            '</div>' +
            lotsHtml +
          '</div>';
        }).join('');
      }
    }

    return '<div class="shipacc-card">' +
        '<div class="shipacc-action-bar">' +
          '<div class="shipacc-add-actions">' +
            '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="open-quick-lot" data-lot-scope="tab">＋ 収穫ロットを作成</button>' +
            '<button type="button" class="shipacc-chip is-green' + (fr.subView !== 'lots' ? ' is-active' : '') + '" data-action="field-rate-subview" data-subview="fields">🌾 圃場別まとめ</button>' +
            '<button type="button" class="shipacc-chip is-green' + (fr.subView === 'lots' ? ' is-active' : '') + '" data-action="field-rate-subview" data-subview="lots">📦 ロット一覧 (' + analytics.lotRows.length + ')</button>' +
          '</div>' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="export-field-rates-csv">📥 圃場率CSV</button>' +
        '</div>' +
        '<div class="shipacc-grid" style="margin-bottom:8px;">' +
          '<div class="shipacc-field"><label>圃場フィルタ</label><select class="shipacc-select" data-field-rate-filter="field">' + fieldOpts + '</select></div>' +
          '<div class="shipacc-field"><label>作物フィルタ</label><select class="shipacc-select" data-field-rate-filter="crop">' + cropOpts + '</select></div>' +
          '<div class="shipacc-field" style="justify-content:flex-end;">' +
            '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;margin-top:18px;">' +
              '<input type="checkbox" data-field-rate-check="onlyActiveLots"' + (fr.onlyActiveLots ? ' checked' : '') + '> 使用中ロットのみ' +
            '</label>' +
          '</div>' +
        '</div>' +
        unlinkedBanner +
      '</div>' +
      kpiGrid +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title"><span>' + (fr.subView === 'lots' ? '📦 収穫ロット別 出荷・販売・廃棄トレース' : '🌾 圃場別 出荷率・販売率・廃棄率（タップでロット内訳）') + '</span></div>' +
        bodyHtml +
      '</div>';
  }

  function exportFieldRatesCsv() {
    var analytics = computeFieldRatesViewData();
    var rows = [['【圃場別サマリー】', '圃場名', 'ロット数', '作物', '収穫量', '出荷量', '当日出荷', '翌日出荷', '他日出荷', '後日出荷', '出荷率(%)', '当日出荷率(%)', '後日出荷率(%)', '当日出荷比率(%)', '後日出荷比率(%)', '販売量', '対出荷販売率(%)', '対収穫販売率(%)', '選別未出荷廃棄', '選別廃棄率(%)', '店頭廃棄', '店頭廃棄率(対出荷%)', '総廃棄量', '総廃棄率(%)', '売上(円)']];
    analytics.fieldRows.forEach(function (f) {
      rows.push([
        '圃場別', f.fieldName, f.lotCount, f.cropNames.join('/'),
        f.harvestQty, f.shippedQty, f.sameDayShipped, f.nextDayShipped, f.otherDayShipped, f.laterDayShipped,
        f.shipRate != null ? f.shipRate : '',
        f.sameDayShipRate != null ? f.sameDayShipRate : '',
        f.laterDayShipRate != null ? f.laterDayShipRate : '',
        f.sameDayShipShare != null ? f.sameDayShipShare : '',
        f.laterDayShipShare != null ? f.laterDayShipShare : '',
        f.soldQty,
        f.sellRateVsShip != null ? f.sellRateVsShip : '',
        f.sellRateVsHarvest != null ? f.sellRateVsHarvest : '',
        f.preShipWasteQty,
        f.preShipWasteRate != null ? f.preShipWasteRate : '',
        f.storeWasteQty,
        f.storeWasteRateVsShip != null ? f.storeWasteRateVsShip : '',
        f.totalWasteQty,
        f.wasteRate != null ? f.wasteRate : '',
        f.salesAmount
      ]);
    });
    rows.push([]);
    rows.push(['【ロット別明細】', 'ロットID', '収穫日', '圃場名', '作物', '状態', '収穫量', '単位', '出荷量', '当日出荷', '翌日出荷', '他日出荷', '後日出荷', '出荷率(%)', '当日出荷率(%)', '後日出荷率(%)', '当日出荷比率(%)', '後日出荷比率(%)', '販売量', '対出荷販売率(%)', '対収穫販売率(%)', '選別未出荷廃棄', '選別廃棄率(%)', '店頭廃棄', '店頭廃棄率(対出荷%)', '総廃棄量', '総廃棄率(%)', '売上(円)']);
    analytics.lotRows.forEach(function (m) {
      rows.push([
        'ロット別', m.lotId, m.harvestDate, m.fieldName, m.cropName, m.lot.status,
        m.harvestQty, m.qtyUnit, m.shippedQty, m.sameDayShipped, m.nextDayShipped, m.otherDayShipped, m.laterDayShipped,
        m.shipRate != null ? m.shipRate : '',
        m.sameDayShipRate != null ? m.sameDayShipRate : '',
        m.laterDayShipRate != null ? m.laterDayShipRate : '',
        m.sameDayShipShare != null ? m.sameDayShipShare : '',
        m.laterDayShipShare != null ? m.laterDayShipShare : '',
        m.soldQty,
        m.sellRateVsShip != null ? m.sellRateVsShip : '',
        m.sellRateVsHarvest != null ? m.sellRateVsHarvest : '',
        m.preShipWasteQty,
        m.preShipWasteRate != null ? m.preShipWasteRate : '',
        m.storeWasteQty,
        m.storeWasteRateVsShip != null ? m.storeWasteRateVsShip : '',
        m.totalWasteQty,
        m.wasteRate != null ? m.wasteRate : '',
        m.salesAmount
      ]);
    });
    downloadCsvFile('圃場別_出荷販売廃棄率_' + state.ym + '.csv', rows);
  }

  function renderBody() {
    var host = document.getElementById('shipaccBody');
    if (!host) return;
    ensureForms();
    if (state.loading) {
      host.innerHTML = '<div class="shipacc-empty">読み込み中...</div>';
      return;
    }
    var html = renderDatalists();
    if (state.section === 'shipping') {
      if (state.shipTab === 'summary') html += renderShipSummaryTab();
      else if (state.shipTab === 'field-rates') html += renderFieldRatesTab();
      else if (state.shipTab === 'sukitoku') html += renderSukitokuTab();
      else if (state.shipTab === 'partners') html += renderPartnersTab();
      else if (state.shipTab === 'presets') html += renderShipPresetsTab();
      else if (state.shipView === 'add') html += renderShipAddView();
      else html += renderShipListView();
    } else {
      if (state.tab === 'summary') html += renderSummaryTab();
      else if (state.tab === 'field-rates') html += renderFieldRatesTab();
      else if (state.tab === 'sukitoku') html += renderSukitokuTab();
      else if (state.tab === 'units') html += renderUnitsTab();
      else if (state.tab === 'partners') html += renderPartnersTab();
      else if (state.accView === 'ja-slip') html += renderJaSlipView();
      else if (state.accView === 'add-sale') html += renderSalesFormView();
      else if (state.accView === 'add-expense') html += renderExpenseFormView();
      else if (state.accView === 'add-labor') html += renderLaborFormView();
      else html += renderAccListView();
    }
    host.innerHTML = html;
  }

  function renderAll() {
    renderHead();
    renderTopTabs();
    renderKpi();
    renderTabs();
    renderBody();
  }

  // ------------------------------------------------------------------
  // Sub-modals (Photo Lightbox / Quick Partner / Shipment & Sale & Labor Edit)
  // ------------------------------------------------------------------
  function closeSubModal() {
    var el = document.getElementById(SUBMODAL_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function openPhotoZoom(src) {
    closeSubModal();
    var m = document.createElement('div');
    m.id = SUBMODAL_ID;
    m.className = 'shipacc-submodal';
    m.innerHTML = '<img class="shipacc-lightbox-img" src="' + esc(src) + '" alt="拡大写真">';
    m.addEventListener('click', closeSubModal);
    document.body.appendChild(m);
  }

  function applyQuickPartnerSelection(targetKey, partner, draftObj) {
    var name = partner.name;
    var pid = partner.id || '';
    if (targetKey === 'ship') {
      state.shipForm.destination = name;
      state.shipForm.partnerId = pid;
      renderBody();
    } else if (targetKey === 'sale') {
      state.salesForm.destination = name;
      state.salesForm.partnerId = pid;
      renderBody();
    } else if (targetKey === 'preset') {
      state.packPresetForm.destination = name;
      renderBody();
    } else if (targetKey === 'unit') {
      state.unitForm.destination = name;
      renderBody();
    } else if (targetKey === 'edit-ship' && draftObj) {
      draftObj.destination = name;
      draftObj.partnerId = pid;
      openShipmentEditModal(draftObj);
    } else if (targetKey === 'edit-sale' && draftObj) {
      draftObj.destination = name;
      draftObj.partnerId = pid;
      openSaleEditModal(draftObj);
    } else if (targetKey === 'partner') {
      resetPartnerForm(partner);
      renderBody();
    } else {
      renderBody();
    }
  }

  function openSanchokuTenantModal(preset, targetKey) {
    closeSubModal();
    var m = document.createElement('div');
    m.id = SUBMODAL_ID;
    m.className = 'shipacc-submodal';
    m.innerHTML =
      '<div class="shipacc-subbox" onclick="event.stopPropagation()">' +
        '<h4>🏪 産直市（テナント登録・選択）</h4>' +
        '<div style="font-size:12px;color:#475569;margin-bottom:10px;">産直市のテナント名（店舗名）を入力すると、「産直市（テナント名）」として取引先マスタに登録して選択します。</div>' +
        '<div class="shipacc-field" style="margin-bottom:8px;">' +
          '<label>テナント名（店舗名） *</label>' +
          '<input type="text" id="shipaccSanchokuTenant" class="shipacc-input" placeholder="例: みはらし / 福島 / 藍住">' +
        '</div>' +
        '<div id="shipaccSanchokuPreview" style="font-size:12px;font-weight:800;color:#15803d;margin-bottom:10px;">登録名: 産直市（...）</div>' +
        '<div class="shipacc-field" style="margin-bottom:8px;">' +
          '<label>住所・場所メモ（任意）</label>' +
          '<input type="text" id="shipaccSanchokuAddr" class="shipacc-input" placeholder="例: 徳島市〇〇町">' +
        '</div>' +
        '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">' +
          '<button type="button" class="shipacc-btn" id="shipaccSanchokuCancel">キャンセル</button>' +
          '<button type="button" class="shipacc-btn shipacc-btn-primary" id="shipaccSanchokuSubmit">登録して選択</button>' +
        '</div>' +
      '</div>';

    var tenantInp = m.querySelector('#shipaccSanchokuTenant');
    var previewEl = m.querySelector('#shipaccSanchokuPreview');
    function resolveFullName() {
      var raw = String((tenantInp && tenantInp.value) || '').trim();
      if (!raw) return '';
      if (raw.indexOf('産直市') === 0) return raw;
      return (preset && preset.namePrefix ? preset.namePrefix : '産直市') + '（' + raw + '）';
    }
    if (tenantInp && previewEl) {
      tenantInp.addEventListener('input', function () {
        var n = resolveFullName();
        previewEl.textContent = '登録名: ' + (n || '産直市（...）');
      });
    }
    m.querySelector('#shipaccSanchokuCancel').addEventListener('click', closeSubModal);
    m.querySelector('#shipaccSanchokuSubmit').addEventListener('click', async function () {
      var fullName = resolveFullName();
      if (!fullName) {
        toast('テナント名を入力してください', true);
        if (tenantInp) tenantInp.focus();
        return;
      }
      var existing = findPartnerByName(fullName);
      if (existing) {
        closeSubModal();
        toast('既存の出荷先「' + existing.name + '」を選択しました');
        applyQuickPartnerSelection(targetKey, existing);
        return;
      }
      var btn = m.querySelector('#shipaccSanchokuSubmit');
      btn.disabled = true;
      btn.textContent = '登録中...';
      try {
        var addr = String((m.querySelector('#shipaccSanchokuAddr') || {}).value || '').trim();
        var res = await callApi('shipAcc_savePartner', {
          userName: currentUserName(),
          partner: {
            name: fullName,
            category: (preset && preset.category) || '産直市',
            address: addr
          }
        });
        var saved = (res && res.partner) ? res.partner : { id: '', name: fullName, category: '産直市', address: addr };
        var idx = state.partners.findIndex(function (p) { return p.id === saved.id || p.name === saved.name; });
        if (idx >= 0) state.partners[idx] = saved;
        else state.partners.push(saved);
        if (state.destinations.indexOf(saved.name) < 0) state.destinations.push(saved.name);
        closeSubModal();
        toast('クイック登録: 「' + saved.name + '」を追加しました');
        applyQuickPartnerSelection(targetKey, saved);
      } catch (e) {
        toast(e.message || String(e), true);
        btn.disabled = false;
        btn.textContent = '登録して選択';
      }
    });
    m.addEventListener('click', closeSubModal);
    document.body.appendChild(m);
    setTimeout(function () {
      if (tenantInp) tenantInp.focus();
    }, 30);
  }

  async function handleQuickDestPreset(presetKey, targetKey) {
    var preset = QUICK_DEST_PRESETS.find(function (p) { return p.key === presetKey; });
    if (!preset) return;
    if (preset.promptTenant) {
      openSanchokuTenantModal(preset, targetKey);
      return;
    }
    var existing = findPartnerByName(preset.name);
    if (!existing && preset.key === 'sukitoku') {
      existing = findPartnerByName('すきとく市');
    }
    if (existing) {
      toast('出荷先「' + existing.name + '」を選択しました');
      applyQuickPartnerSelection(targetKey, existing);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      var res = await callApi('shipAcc_savePartner', {
        userName: currentUserName(),
        partner: {
          name: preset.name,
          category: preset.category || ''
        }
      });
      var saved = (res && res.partner) ? res.partner : { id: '', name: preset.name, category: preset.category || '' };
      var idx = state.partners.findIndex(function (p) { return p.id === saved.id || p.name === saved.name; });
      if (idx >= 0) state.partners[idx] = saved;
      else state.partners.push(saved);
      if (state.destinations.indexOf(saved.name) < 0) state.destinations.push(saved.name);
      toast('クイック登録: 「' + saved.name + '」を追加しました');
      applyQuickPartnerSelection(targetKey, saved);
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function updateJaSlipTotalsDom() {
    if (!state.jaSlip) return;
    var draft = computeJaDraft(state.jaSlip);
    draft.rows.forEach(function (r) {
      var pcsEl = document.querySelector('[data-ja-row-pcs="' + r.uid + '"]');
      if (pcsEl) pcsEl.textContent = r.pieces > 0 ? (fmtQty(r.pieces) + '個') : '—';
      var subEl = document.querySelector('[data-ja-row-sub="' + r.uid + '"]');
      if (subEl) subEl.textContent = r.sub > 0 ? yen(r.sub) : '—';
    });
    var bEl = document.getElementById('shipaccJaTotalBoxes');
    var pEl = document.getElementById('shipaccJaTotalPieces');
    var aEl = document.getElementById('shipaccJaTotalAmount');
    if (bEl) bEl.textContent = fmtQty(draft.totals.totalBoxes);
    if (pEl) pEl.textContent = fmtQty(draft.totals.totalPieces);
    if (aEl) aEl.textContent = yen(draft.totals.totalAmount);
  }

  async function handleJaSlipPhoto(file) {
    if (!file) return;
    if (!state.jaSlip) resetJaSlip();
    try {
      var raw = await blobToDataUrl(file);
      var scaled = await downscaleDataUrl(raw, 2000);
      state.jaSlip.photo = scaled;
      await runJaSlipRead();
    } catch (e) {
      toast('画像の読み込みに失敗しました: ' + (e.message || e), true);
    }
  }

  async function runJaSlipRead() {
    var slip = state.jaSlip;
    if (!slip || !slip.photo) return;
    slip.reading = true;
    renderBody();
    try {
      var cropSet = {};
      var cropNames = [];
      allCropCandidates().concat((state.jaSizeMasters || []).map(function (m) { return m.cropName; }))
        .forEach(function (c) {
          var s = String(c || '').trim();
          if (s && !cropSet[s]) {
            cropSet[s] = true;
            cropNames.push(s);
          }
        });
      var res = await callApi('shipAcc_readJaSlip', {
        imageDataUrl: slip.photo,
        mimeType: 'image/jpeg',
        cropNames: cropNames,
        knownSizes: JA_SIZE_ORDER.slice()
      });
      var data = (res && typeof res === 'object') ? res : {};
      var rawCrop = String(data.cropName || '').trim();
      var resolvedCrop = matchJaCropCandidate(rawCrop) || String(slip.cropHint || '').trim();
      slip.cropName = resolvedCrop;
      if (data.shipDate && /^\d{4}-\d{2}-\d{2}$/.test(String(data.shipDate))) {
        slip.shipDate = String(data.shipDate);
      }
      slip.slipNo = String(data.slipNo || '').trim();
      slip.readTotal = (data.total != null && Number.isFinite(Number(data.total))) ? Number(data.total) : null;
      slip.readSubtotals = Array.isArray(data.subtotals) ? data.subtotals : [];
      slip.warnings = Array.isArray(data.warnings) ? data.warnings : [];
      slip.packEdits = {};
      slip.prices = {};
      var aiRows = Array.isArray(data.rows) ? data.rows : [];
      slip.rows = aiRows.map(function (r) {
        return createJaRow({
          grade: String(r.grade || ''),
          size: normalizeJaSize(r.size || ''),
          boxes: r.boxes != null ? String(r.boxes) : '',
          uncertain: !!r.uncertain
        });
      });
      if (!slip.rows.length) {
        slip.rows = [createJaRow()];
        slip.warnings.push('伝票から数値が読み取れませんでした。手動で入力してください。');
      }
      prefillJaPrices(slip, false);
      slip.step = 'confirm';
    } catch (e) {
      toast('読み取りに失敗しました: ' + (e.message || e) + '（手入力で続けられます）', true);
      if (!slip.cropName && slip.cropHint) slip.cropName = String(slip.cropHint).trim();
      if (!slip.rows || !slip.rows.length) slip.rows = [createJaRow()];
      slip.step = 'confirm';
    } finally {
      slip.reading = false;
      renderBody();
    }
  }

  async function handleSaveJaSlip() {
    var slip = state.jaSlip;
    if (!slip) return;
    var crop = String(slip.cropName || '').trim();
    var shipDate = String(slip.shipDate || '').trim();
    var dest = String(slip.destination || '').trim();
    if (!crop) { toast('作物名を入力してください', true); return; }
    if (!shipDate) { toast('出荷日を選択してください', true); return; }
    if (!dest) { toast('出荷先を入力してください', true); return; }

    var draft = computeJaDraft(slip);
    var activeRows = draft.rows.filter(function (r) { return r.boxes > 0; });
    if (!activeRows.length) {
      toast('箱数が1以上の行を1つ以上入力してください', true);
      return;
    }
    for (var i = 0; i < activeRows.length; i++) {
      var ar = activeRows[i];
      if (!ar.size) {
        toast((i + 1) + '行目のサイズを入力してください', true);
        return;
      }
      if (ar.pack == null || ar.pack <= 0) {
        toast('「' + ar.size + '」の入り数を入力してください', true);
        return;
      }
    }
    var hasEmptyPrice = activeRows.some(function (r) { return r.price == null; });
    if (hasEmptyPrice && !confirm('単価未入力の行は0円で記録します。よろしいですか？')) {
      return;
    }

    var master = findJaSizeMaster(crop);
    var sizesToSaveMap = {};
    activeRows.forEach(function (r) {
      var mPack = getJaPackFromMaster(master, r.size);
      if (mPack == null || Math.abs(mPack - r.pack) > 0.0001) {
        sizesToSaveMap[r.size] = r.pack;
      }
    });
    var sizesToSave = Object.keys(sizesToSaveMap).map(function (sz) {
      return { size: sz, packCount: sizesToSaveMap[sz] };
    });

    var pt = findPartnerByName(dest);
    var partnerId = pt ? pt.id : '';
    var jaBaseUsages = resolveLotUsagesForTotal(slip.lotAlloc, draft.totals.totalPieces);
    function scaleJaUsages(pieces) {
      if (!jaBaseUsages.length) return [];
      var pcs = Number(pieces) || 0;
      return jaBaseUsages.map(function (u) {
        return Object.assign({}, u, {
          usedPieces: Math.round(pcs * (Number(u.shareRatio) || 0) * 1000) / 1000
        });
      });
    }
    var salesLines = activeRows.map(function (r) {
      var priceVal = (r.price != null && r.price >= 0) ? r.price : 0;
      var hitId = (r.unitPriceHit && r.unitPriceHit.unitPriceId) ? r.unitPriceHit.unitPriceId : '';
      return {
        unitPriceId: hitId,
        itemName: jaItemName(crop, r.grade, r.size),
        cropName: crop,
        destination: dest,
        partnerId: partnerId,
        unitLabel: '箱',
        unitPrice: priceVal,
        quantity: r.boxes,
        packCount: r.pack,
        totalPieces: r.pieces,
        lotUsages: scaleJaUsages(r.pieces),
        note: '入り数' + fmtQty(r.pack) + ' / ' + fmtQty(r.pieces) + '個',
        saveToMaster: !hitId && priceVal > 0
      };
    });

    state.saving = true;
    renderAll();
    try {
      if (sizesToSave.length) {
        await callApi('shipAcc_saveJaSizeMaster', {
          userName: currentUserName(),
          merge: true,
          item: {
            id: master ? master.id : '',
            cropName: master ? master.cropName : crop,
            sizes: sizesToSave
          }
        });
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                lotUsages: scaleJaUsages(r.pieces),
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      await callApi('shipAcc_recordSalesBatch', {
        saleDate: shipDate,
        slipNo: slip.slipNo,
        destination: dest,
        partnerId: partnerId,
        note: 'JA伝票読取',
        photos: slip.photo ? [slip.photo] : [],
        lines: salesLines,
        userName: currentUserName()
      });

      var updatedUnitIds = {};
      for (var j = 0; j < activeRows.length; j++) {
        var rowItem = activeRows[j];
        var priceVal2 = (rowItem.price != null && rowItem.price >= 0) ? rowItem.price : 0;
        var uHit = rowItem.unitPriceHit && rowItem.unitPriceHit.unitObj;
        if (uHit && uHit.id && priceVal2 > 0 && Math.abs(Number(uHit.unitPrice) - priceVal2) > 0.001 && !updatedUnitIds[uHit.id]) {
          updatedUnitIds[uHit.id] = true;
          try {
            await callApi('shipAcc_saveUnitPrice', {
              userName: currentUserName(),
              item: Object.assign({}, uHit, { unitPrice: priceVal2 })
            });
          } catch (ue) {
            toast('単価マスタの更新に失敗しました: ' + (ue.message || ue), true);
          }
        }
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('売上は記録しましたが、出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      try { localStorage.setItem('shipaccJaSlipDest', dest); } catch (e) {}
      state.ym = shipDate.slice(0, 7);
      slip.result = {
        text: buildJaShareText(slip, draft),
        totals: draft.totals
      };
      slip.step = 'done';
      toast('売上を記録しました（' + yen(draft.totals.totalAmount) + '）');
      await reloadData();
    } catch (e) {
      toast('記録エラー: ' + (e.message || e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  async function handleSaveJaSizeMaster() {
    var jf = state.jaSizeForm;
    if (!jf) return;
    var cropName = String(jf.cropName || '').trim();
    if (!cropName) { toast('作物名を入力してください', true); return; }
    var sizes = [];
    JA_SIZE_ORDER.forEach(function (sz) {
      var n = parseNum(jf.packs && jf.packs[sz]);
      if (n != null && n > 0) {
        sizes.push({ size: sz, packCount: n });
      }
    });
    if (!sizes.length) {
      toast('1つ以上のサイズの入り数を入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveJaSizeMaster', {
        userName: currentUserName(),
        merge: false,
        item: {
          id: jf.id,
          cropName: cropName,
          sizes: sizes,
          note: jf.note,
          createdAt: jf.createdAt
        }
      });
      var wasEdit = !!jf.id;
      resetJaSizeForm();
      toast(wasEdit ? 'JA入り数マスタを更新しました' : 'JA入り数マスタを登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function copyTextToClipboard(text) {
    var str = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).catch(function () {
        return fallbackCopyText(str);
      });
    }
    return fallbackCopyText(str);
  }

  function fallbackCopyText(str) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, str.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('コピーに失敗しました'));
      } catch (e) {
        reject(e);
      }
    });
  }

  function openPartnerMapPickerModal(initialLat, initialLng, onConfirm) {
    closeSubModal();
    var hasInit = initialLat != null && initialLng != null && Number.isFinite(Number(initialLat)) && Number.isFinite(Number(initialLng));
    var defLat = 34.0703;
    var defLng = 134.5548;
    if (!hasInit && global.map && typeof global.map.getCenter === 'function') {
      try {
        var c = global.map.getCenter();
        if (c && typeof c.lat === 'function') {
          defLat = Math.round(c.lat() * 1e6) / 1e6;
          defLng = Math.round(c.lng() * 1e6) / 1e6;
        }
      } catch (e) {}
    }
    var picked = hasInit
      ? { lat: Math.round(Number(initialLat) * 1e6) / 1e6, lng: Math.round(Number(initialLng) * 1e6) / 1e6 }
      : { lat: defLat, lng: defLng };

    var m = document.createElement('div');
    m.id = SUBMODAL_ID;
    m.className = 'shipacc-submodal';
    m.innerHTML =
      '<div class="shipacc-subcard" style="width:min(540px,95vw);">' +
        '<div class="shipacc-subhead"><span>🗺️ 取引先の位置を地図で指定</span><span style="cursor:pointer;font-size:22px;" data-sub-close>×</span></div>' +
        '<div class="shipacc-subbody">' +
          '<div id="shipaccMapCanvas" class="shipacc-map-canvas"></div>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">' +
            '<span id="shipaccMapCoordLabel" style="font-size:12px;font-weight:700;color:#0f172a;">座標: ' + picked.lat.toFixed(6) + ', ' + picked.lng.toFixed(6) + '</span>' +
            '<button type="button" class="shipacc-btn shipacc-btn-sm shipacc-btn-primary" id="shipaccMapGeoBtn">📍 現在地へ移動</button>' +
          '</div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" class="shipacc-btn" style="flex:1;" data-sub-close>キャンセル</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-blue" style="flex:1;" id="shipaccMapConfirmBtn">✅ この位置を決定</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    m.addEventListener('click', function (ev) {
      if (ev.target === m || ev.target.hasAttribute('data-sub-close')) closeSubModal();
    });

    document.body.appendChild(m);

    var canvas = m.querySelector('#shipaccMapCanvas');
    var labelEl = m.querySelector('#shipaccMapCoordLabel');
    var confirmBtn = m.querySelector('#shipaccMapConfirmBtn');
    var geoBtn = m.querySelector('#shipaccMapGeoBtn');
    var hasGoogleMaps = !!(global.google && global.google.maps && global.google.maps.Map);
    var gmap = null;
    var marker = null;

    var updateLabel = function (lat, lng) {
      picked = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
      if (labelEl) labelEl.textContent = '座標: ' + picked.lat.toFixed(6) + ', ' + picked.lng.toFixed(6);
    };

    if (hasGoogleMaps && canvas) {
      try {
        gmap = new global.google.maps.Map(canvas, {
          center: picked,
          zoom: 16,
          mapTypeControl: true,
          streetViewControl: false
        });
        marker = new global.google.maps.Marker({
          position: picked,
          map: gmap,
          draggable: true
        });
        gmap.addListener('click', function (ev) {
          if (!ev || !ev.latLng) return;
          var pos = { lat: ev.latLng.lat(), lng: ev.latLng.lng() };
          marker.setPosition(pos);
          updateLabel(pos.lat, pos.lng);
        });
        marker.addListener('dragend', function () {
          var p = marker.getPosition();
          if (p) updateLabel(p.lat(), p.lng());
        });
      } catch (e) {
        hasGoogleMaps = false;
      }
    }

    if (!hasGoogleMaps && canvas) {
      canvas.innerHTML = '<div class="shipacc-empty" style="padding:40px 16px;">地図コンポーネントが利用できないため、GoogleマップURL貼り付けまたは現在地取得をご利用ください。</div>';
      if (!hasInit) {
        picked = null;
        if (labelEl) labelEl.textContent = '座標未指定';
        if (confirmBtn) confirmBtn.disabled = true;
      }
    }

    if (geoBtn) {
      geoBtn.addEventListener('click', async function () {
        geoBtn.disabled = true;
        geoBtn.textContent = '取得中...';
        try {
          var pos = await getCurrentPositionOnce();
          updateLabel(pos.lat, pos.lng);
          if (gmap && marker) {
            gmap.setCenter(pos);
            marker.setPosition(pos);
          }
          if (confirmBtn) confirmBtn.disabled = false;
        } catch (e) {
          toast(e.message || String(e), true);
        } finally {
          geoBtn.disabled = false;
          geoBtn.textContent = '📍 現在地へ移動';
        }
      });
    }

    if (confirmBtn) {
      confirmBtn.addEventListener('click', function () {
        if (!picked) return;
        closeSubModal();
        if (typeof onConfirm === 'function') onConfirm(picked);
      });
    }
  }

  function openQuickPartnerModal(targetKey, restoreDraft) {
    closeSubModal();
    var pickedCat = '';
    var qpLat = null;
    var qpLng = null;
    var catChips = PARTNER_CATEGORIES.map(function (c) {
      return '<button type="button" class="shipacc-chip is-blue" data-qp-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');

    var m = document.createElement('div');
    m.id = SUBMODAL_ID;
    m.className = 'shipacc-submodal';
    m.innerHTML =
      '<div class="shipacc-subcard">' +
        '<div class="shipacc-subhead"><span>🏪 取引先（出荷先）を追加</span><span style="cursor:pointer;font-size:22px;" data-sub-close>×</span></div>' +
        '<div class="shipacc-subbody">' +
          '<div style="font-size:12px;color:#475569;margin-bottom:10px;">取引先を登録すると出荷記録・会計の両方で選べます。位置情報も任意で登録できます。</div>' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>取引先名（出荷先名）*</label><input type="text" id="shipaccQpName" class="shipacc-input" placeholder="例: すきとく市、JA直売所"></div>' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>区分（任意）</label><input type="text" id="shipaccQpCat" class="shipacc-input" placeholder="例: 直売所、市場"></div>' +
          '<div class="shipacc-chips" style="margin-bottom:8px;">' + catChips + '</div>' +
          '<div class="shipacc-loc-box" style="margin-bottom:8px;">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;flex-wrap:wrap;">' +
              '<span style="font-size:12px;font-weight:800;color:#0f172a;">📍 位置情報（任意）</span>' +
              '<button type="button" class="shipacc-btn shipacc-btn-sm shipacc-btn-primary" id="shipaccQpGeoBtn">📍 現在地を取得</button>' +
            '</div>' +
            '<div class="shipacc-field" style="margin-bottom:6px;"><label>住所</label><input type="text" id="shipaccQpAddr" class="shipacc-input" placeholder="例: 徳島県〇〇市..."></div>' +
            '<div class="shipacc-field" style="margin-bottom:4px;"><label>GoogleマップURL</label><input type="url" id="shipaccQpMapUrl" class="shipacc-input" placeholder="https://maps.app.goo.gl/..."></div>' +
            '<div id="shipaccQpLocStatus" style="font-size:11px;color:#64748b;">座標未取得</div>' +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:12px;"><label>備考（任意）</label><input type="text" id="shipaccQpNote" class="shipacc-input" placeholder="メモなど"></div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" class="shipacc-btn" style="flex:1;" data-sub-close>キャンセル</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-primary" style="flex:1;" id="shipaccQpSave">登録して選択</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var cancelOrRestore = function () {
      closeSubModal();
      if (targetKey === 'edit-ship' && restoreDraft) openShipmentEditModal(restoreDraft);
      else if (targetKey === 'edit-sale' && restoreDraft) openSaleEditModal(restoreDraft);
    };

    m.addEventListener('click', function (ev) {
      if (ev.target === m || ev.target.hasAttribute('data-sub-close')) {
        cancelOrRestore();
        return;
      }
      var chip = ev.target && ev.target.closest ? ev.target.closest('[data-qp-cat]') : null;
      if (chip) {
        pickedCat = chip.getAttribute('data-qp-cat') || '';
        m.querySelector('#shipaccQpCat').value = pickedCat;
        Array.prototype.forEach.call(m.querySelectorAll('[data-qp-cat]'), function (el) {
          el.classList.toggle('is-active', el.getAttribute('data-qp-cat') === pickedCat);
        });
      }
    });

    var qpGeoBtn = m.querySelector('#shipaccQpGeoBtn');
    var qpLocStatus = m.querySelector('#shipaccQpLocStatus');
    if (qpGeoBtn) {
      qpGeoBtn.addEventListener('click', async function () {
        qpGeoBtn.disabled = true;
        qpGeoBtn.textContent = '取得中...';
        try {
          var pos = await getCurrentPositionOnce();
          qpLat = pos.lat;
          qpLng = pos.lng;
          if (qpLocStatus) qpLocStatus.textContent = '取得済み: ' + qpLat + ', ' + qpLng;
          toast('現在地を取得しました');
        } catch (e) {
          toast(e.message || String(e), true);
        } finally {
          qpGeoBtn.disabled = false;
          qpGeoBtn.textContent = '📍 現在地を取得';
        }
      });
    }

    m.querySelector('#shipaccQpSave').addEventListener('click', async function () {
      var nameEl = m.querySelector('#shipaccQpName');
      var name = String(nameEl.value || '').trim();
      if (!name) {
        toast('取引先名を入力してください', true);
        nameEl.focus();
        return;
      }
      var mapUrlVal = String((m.querySelector('#shipaccQpMapUrl') || {}).value || '').trim();
      if (qpLat == null && qpLng == null && mapUrlVal) {
        var parsed = parseLatLngFromText(mapUrlVal);
        if (parsed) {
          qpLat = parsed.lat;
          qpLng = parsed.lng;
        }
      }
      var btn = m.querySelector('#shipaccQpSave');
      btn.disabled = true;
      btn.textContent = '保存中...';
      try {
        var res = await callApi('shipAcc_savePartner', {
          userName: currentUserName(),
          partner: {
            name: name,
            category: String(m.querySelector('#shipaccQpCat').value || '').trim(),
            address: String((m.querySelector('#shipaccQpAddr') || {}).value || '').trim(),
            lat: qpLat,
            lng: qpLng,
            googleMapsUrl: mapUrlVal,
            note: String(m.querySelector('#shipaccQpNote').value || '').trim()
          }
        });
        var saved = (res && res.partner) ? res.partner : { id: '', name: name };
        var idx = state.partners.findIndex(function (p) { return p.id === saved.id || p.name === saved.name; });
        if (idx >= 0) state.partners[idx] = saved;
        else state.partners.push(saved);
        if (state.destinations.indexOf(saved.name) < 0) state.destinations.push(saved.name);
        closeSubModal();
        toast('取引先「' + saved.name + '」を登録しました');
        applyQuickPartnerSelection(targetKey, saved, restoreDraft);
      } catch (e) {
        toast(e.message || String(e), true);
        btn.disabled = false;
        btn.textContent = '登録して選択';
      }
    });

    document.body.appendChild(m);
    setTimeout(function () {
      var inp = m.querySelector('#shipaccQpName');
      if (inp) inp.focus();
    }, 30);
  }

  function buildPartnerOptionsHtml(currentDest, emptyLabel) {
    var cur = String(currentDest || '').trim();
    var cands = allDestinationCandidates();
    if (cur && cands.indexOf(cur) < 0) cands.unshift(cur);
    var partnerByName = {};
    (state.partners || []).forEach(function (p) { partnerByName[p.name] = p; });
    return (emptyLabel ? '<option value="">' + esc(emptyLabel) + '</option>' : '') +
      cands.map(function (name) {
        var pt = partnerByName[name];
        var lbl = pt && pt.category ? (name + '（' + pt.category + '）') : name;
        return '<option value="' + esc(name) + '"' + (cur === name ? ' selected' : '') + '>' + esc(lbl) + '</option>';
      }).join('');
  }

  function buildEditLotSectionHtml(allocState, cropName, refDate, totalPieces) {
    return '<div id="shipaccEditLotWrap">' +
      renderLotPickerBlock({
        scope: 'submodal',
        key: 'edit',
        cropName: cropName || '',
        refDate: refDate || jstNow().ymd,
        totalPieces: Number(totalPieces) || 0,
        allocState: allocState || { mode: 'auto', items: [], showAll: false }
      }) +
    '</div>';
  }

  function bindSubmodalLotEvents(m, getCtx, onUpdated) {
    m.addEventListener('click', function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
      if (!target) return;
      var act = target.getAttribute('data-action');
      var ctx = getCtx();
      if (!ctx || !ctx.alloc) return;
      if (act === 'toggle-pick-lot') {
        toggleLotInAllocState(ctx.alloc, target.getAttribute('data-lot-id') || '');
        onUpdated();
      } else if (act === 'set-lot-alloc-mode') {
        ctx.alloc.mode = target.getAttribute('data-mode') || 'auto';
        onUpdated();
      } else if (act === 'toggle-lot-showall') {
        ctx.alloc.showAll = !ctx.alloc.showAll;
        onUpdated();
      } else if (act === 'open-quick-lot') {
        var curSnap = getCtx();
        openLotQuickModal({
          cropName: curSnap.cropName || '',
          harvestDate: target.getAttribute('data-date') || shiftYmdDays(curSnap.refDate, -1) || jstNow().ymd,
          onCreated: function (createdLot) {
            if (createdLot && createdLot.lotId) {
              toggleLotInAllocState(ctx.alloc, createdLot.lotId);
            }
            if (typeof curSnap.reopen === 'function') curSnap.reopen();
          },
          onCancel: function () {
            if (typeof curSnap.reopen === 'function') curSnap.reopen();
          }
        });
      }
    });
    m.addEventListener('input', function (ev) {
      var t = ev.target;
      if (!t || !t.hasAttribute('data-lot-manual-pcs')) return;
      var ctx = getCtx();
      var lid = t.getAttribute('data-lot-id') || '';
      var it = ctx && ctx.alloc && (ctx.alloc.items || []).find(function (x) { return x.lotId === lid; });
      if (it) it.usedPieces = t.value;
    });
  }

  function openLotQuickModal(opts) {
    opts = opts || {};
    closeSubModal();
    var editLot = opts.lot || null;
    var isEdit = !!(editLot && (editLot.id || editLot.lotId));
    var fieldOpts = '<option value="">畑（圃場）を選択...</option>' + (state.fields || []).map(function (f) {
      var sel = (editLot && editLot.fieldName === f.name) ? ' selected' : '';
      return '<option value="' + esc(f.name) + '" data-poly-id="' + esc(f.id) + '" data-loc="' + esc(f.location || '') + '"' + sel + '>' +
        esc(f.name) + (f.location ? ('（' + esc(f.location) + '）') : '') +
      '</option>';
    }).join('');
    var initMode = editLot && editLot.breakdown && editLot.breakdown.mode === 'direct' ? 'direct' : 'container';
    var initHarvestDate = (editLot && editLot.harvestDate) || opts.harvestDate || jstNow().ymd;
    var initCrop = (editLot && editLot.cropName) || opts.cropName || '';
    var initUnit = (editLot && (editLot.unitName || editLot.qtyUnit)) || '個';
    var initContainer = (editLot && editLot.containerType) || 'コンテナ';
    var initContainers = (editLot && editLot.initialContainers > 0) ? String(editLot.initialContainers) : '1';
    var initUnitQty = (editLot && editLot.unitQty != null && editLot.unitQty > 0) ? String(editLot.unitQty) : '';
    var initDirectQty = (editLot && editLot.harvestTotalQty > 0) ? String(editLot.harvestTotalQty) : '';
    var initStatus = (editLot && editLot.status) || '使用中';
    var initWasteQty = (editLot && editLot.wasteQty != null && editLot.wasteQty !== '') ? String(editLot.wasteQty) : '';
    var initNote = (editLot && editLot.note) || '';

    var m = document.createElement('div');
    m.id = SUBMODAL_ID;
    m.className = 'shipacc-submodal';
    m.innerHTML =
      '<div class="shipacc-subcard">' +
        '<div class="shipacc-subhead"><span>' + (isEdit ? '✏️ 収穫ロットを編集' : '🌱 収穫ロットを作成') + '</span><span style="cursor:pointer;font-size:22px;" data-lot-close>×</span></div>' +
        '<div class="shipacc-subbody">' +
          (isEdit ? '<div style="font-size:12px;color:#475569;margin-bottom:8px;">ロットID: <code>' + esc(editLot.lotId) + '</code></div>' : '') +
          '<div class="shipacc-grid">' +
            '<div class="shipacc-field"><label>収穫日 *</label><input type="date" id="shipaccLotDate" class="shipacc-input" value="' + esc(initHarvestDate) + '"></div>' +
            '<div class="shipacc-field"><label>作物名 *</label><input type="text" id="shipaccLotCrop" list="shipaccCropList" class="shipacc-input" placeholder="例: キャベツ" value="' + esc(initCrop) + '"></div>' +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>圃場（畑）*</label>' +
            '<select id="shipaccLotField" class="shipacc-select">' + fieldOpts + '</select>' +
          '</div>' +
          '<div class="shipacc-chips" style="margin-bottom:8px;">' +
            '<button type="button" class="shipacc-chip is-green' + (initMode === 'container' ? ' is-active' : '') + '" id="shipaccLotModeCont">📦 コンテナ数×1箱個数</button>' +
            '<button type="button" class="shipacc-chip is-green' + (initMode === 'direct' ? ' is-active' : '') + '" id="shipaccLotModeDirect">🔢 総収穫数を直接入力</button>' +
          '</div>' +
          '<div id="shipaccLotContBox" style="' + (initMode === 'container' ? '' : 'display:none;') + '">' +
            '<div class="shipacc-grid">' +
              '<div class="shipacc-field"><label>コンテナ種類</label><input type="text" id="shipaccLotContType" class="shipacc-input" value="' + esc(initContainer) + '"></div>' +
              '<div class="shipacc-field"><label>コンテナ数 *</label><input type="number" inputmode="decimal" min="0.1" step="any" id="shipaccLotCount" class="shipacc-input shipacc-input-num" value="' + esc(initContainers) + '"></div>' +
              '<div class="shipacc-field"><label>1コンテナ個数 *</label><input type="number" inputmode="decimal" min="0" step="any" id="shipaccLotUnitQty" class="shipacc-input shipacc-input-num" placeholder="例: 20" value="' + esc(initUnitQty) + '"></div>' +
            '</div>' +
          '</div>' +
          '<div id="shipaccLotDirectBox" style="' + (initMode === 'direct' ? '' : 'display:none;') + '">' +
            '<div class="shipacc-field" style="margin-bottom:8px;"><label>総収穫数 *</label><input type="number" inputmode="decimal" min="0.1" step="any" id="shipaccLotDirectQty" class="shipacc-input shipacc-input-num" placeholder="例: 120" value="' + esc(initDirectQty) + '"></div>' +
          '</div>' +
          '<div class="shipacc-grid">' +
            '<div class="shipacc-field"><label>単位</label><input type="text" id="shipaccLotUnitName" list="shipaccUnitList" class="shipacc-input" value="' + esc(initUnit) + '"></div>' +
            '<div class="shipacc-field"><label>🗑️ 廃棄数（選別・傷み等）</label><input type="number" inputmode="decimal" min="0" step="any" id="shipaccLotWasteQty" class="shipacc-input shipacc-input-num" placeholder="例: 5" value="' + esc(initWasteQty) + '"></div>' +
            (isEdit ? '<div class="shipacc-field"><label>状態</label><select id="shipaccLotStatus" class="shipacc-select">' +
              ['使用中', '出荷済', '完了'].map(function (st) {
                return '<option value="' + st + '"' + (initStatus === st ? ' selected' : '') + '>' + st + '</option>';
              }).join('') + '</select></div>' : '') +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:10px;"><label>備考（任意）</label><input type="text" id="shipaccLotNote" class="shipacc-input" value="' + esc(initNote) + '"></div>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">' +
            '<span style="font-size:13px;font-weight:700;">総収穫量プレビュー</span>' +
            '<strong id="shipaccLotTotalPreview" style="font-size:18px;color:#15803d;">—</strong>' +
          '</div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" class="shipacc-btn" style="flex:1;" data-lot-close>キャンセル</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-primary" style="flex:1;" id="shipaccLotSave">' + (isEdit ? '更新する' : '作成する') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var curMode = initMode;
    var contBox = m.querySelector('#shipaccLotContBox');
    var dirBox = m.querySelector('#shipaccLotDirectBox');
    var btnCont = m.querySelector('#shipaccLotModeCont');
    var btnDir = m.querySelector('#shipaccLotModeDirect');
    var prevEl = m.querySelector('#shipaccLotTotalPreview');

    function updatePreview() {
      var unit = (m.querySelector('#shipaccLotUnitName').value || '個').trim();
      var tot = 0;
      if (curMode === 'direct') {
        tot = parseNum(m.querySelector('#shipaccLotDirectQty').value) || 0;
      } else {
        var cnt = parseNum(m.querySelector('#shipaccLotCount').value) || 0;
        var uq = parseNum(m.querySelector('#shipaccLotUnitQty').value) || 0;
        tot = Math.round(cnt * uq * 1000) / 1000;
      }
      prevEl.textContent = tot > 0 ? (fmtQty(tot) + unit) : '—';
    }
    btnCont.addEventListener('click', function () {
      curMode = 'container';
      contBox.style.display = '';
      dirBox.style.display = 'none';
      btnCont.classList.add('is-active');
      btnDir.classList.remove('is-active');
      updatePreview();
    });
    btnDir.addEventListener('click', function () {
      curMode = 'direct';
      contBox.style.display = 'none';
      dirBox.style.display = '';
      btnDir.classList.add('is-active');
      btnCont.classList.remove('is-active');
      updatePreview();
    });
    ['#shipaccLotCount', '#shipaccLotUnitQty', '#shipaccLotDirectQty', '#shipaccLotUnitName'].forEach(function (sel) {
      var el = m.querySelector(sel);
      if (el) el.addEventListener('input', updatePreview);
    });
    updatePreview();

    function handleCancel() {
      closeSubModal();
      if (typeof opts.onCancel === 'function') opts.onCancel();
    }
    m.addEventListener('click', function (ev) {
      if (ev.target === m || ev.target.hasAttribute('data-lot-close')) handleCancel();
    });

    m.querySelector('#shipaccLotSave').addEventListener('click', async function () {
      var fSel = m.querySelector('#shipaccLotField');
      var fOpt = fSel.options[fSel.selectedIndex];
      var fieldName = (fSel.value || '').trim();
      var polyId = fOpt ? (fOpt.getAttribute('data-poly-id') || '') : '';
      var loc = fOpt ? (fOpt.getAttribute('data-loc') || '') : '';
      var cropName = (m.querySelector('#shipaccLotCrop').value || '').trim();
      var harvestDate = (m.querySelector('#shipaccLotDate').value || '').trim();
      if (!cropName) { toast('作物名を入力してください', true); return; }
      if (!fieldName) { toast('圃場（畑）を選択してください', true); return; }
      var btn = m.querySelector('#shipaccLotSave');
      btn.disabled = true;
      btn.textContent = '保存中...';
      try {
        var res = await callApi('shipAcc_saveLot', {
          userName: currentUserName(),
          lot: {
            id: editLot ? editLot.id : '',
            lotId: editLot ? editLot.lotId : '',
            harvestDate: harvestDate,
            cropName: cropName,
            fieldName: fieldName,
            polyId: polyId || (editLot && editLot.polyId) || '',
            location: loc || (editLot && editLot.location) || '',
            inputMode: curMode,
            containerType: m.querySelector('#shipaccLotContType').value,
            initialContainers: parseNum(m.querySelector('#shipaccLotCount').value),
            unitQty: parseNum(m.querySelector('#shipaccLotUnitQty').value),
            directQty: parseNum(m.querySelector('#shipaccLotDirectQty').value),
            unitName: m.querySelector('#shipaccLotUnitName').value,
            wasteQty: parseNum(m.querySelector('#shipaccLotWasteQty').value),
            status: isEdit && m.querySelector('#shipaccLotStatus') ? m.querySelector('#shipaccLotStatus').value : '使用中',
            note: m.querySelector('#shipaccLotNote').value
          }
        });
        closeSubModal();
        toast(isEdit ? '収穫ロットを更新しました' : '収穫ロットを作成しました');
        await reloadData();
        if (typeof opts.onCreated === 'function' && res && res.lot) {
          opts.onCreated(res.lot);
        }
      } catch (e) {
        toast(e.message || String(e), true);
        btn.disabled = false;
        btn.textContent = isEdit ? '更新する' : '作成する';
      }
    });
    document.body.appendChild(m);
  }

  function openShipmentEditModal(ship, overrideAlloc) {
    closeSubModal();
    var editAlloc = overrideAlloc || {
      mode: (ship.lotUsages && ship.lotUsages.length > 1) ? 'manual' : 'auto',
      items: (Array.isArray(ship.lotUsages) ? ship.lotUsages : []).map(function (u) {
        return {
          lotId: u.lotId,
          fieldName: u.fieldName || '',
          polyId: u.polyId || '',
          harvestDate: u.harvestDate || '',
          cropName: u.cropName || '',
          usedPieces: u.usedPieces != null ? String(u.usedPieces) : '',
          usedContainers: u.usedContainers != null ? String(u.usedContainers) : ''
        };
      }),
      showAll: false
    };
    var m = document.createElement('div');
    m.id = SUBMODAL_ID;
    m.className = 'shipacc-submodal';
    m.innerHTML =
      '<div class="shipacc-subcard">' +
        '<div class="shipacc-subhead"><span>✏️ 出荷記録を編集</span><span style="cursor:pointer;font-size:22px;" data-sub-close>×</span></div>' +
        '<div class="shipacc-subbody">' +
          '<div class="shipacc-grid">' +
            '<div class="shipacc-field"><label>出荷日 *</label><input type="date" id="shipaccEditShipDate" class="shipacc-input" value="' + esc(ship.shipDate) + '"></div>' +
            '<div class="shipacc-field"><label>出荷先（取引先）*</label>' +
              '<div class="shipacc-dest-picker">' +
                '<select id="shipaccEditShipDest" class="shipacc-select">' + buildPartnerOptionsHtml(ship.destination, '取引先を選択...') + '</select>' +
                '<button type="button" class="shipacc-btn shipacc-btn-sm" id="shipaccEditShipAddPartner">＋ 追加</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>作物名 *</label><input type="text" id="shipaccEditShipCrop" list="shipaccCropList" class="shipacc-input" value="' + esc(ship.cropName) + '"></div>' +
          '<div class="shipacc-grid">' +
            '<div class="shipacc-field"><label>出荷数 *</label><input type="number" inputmode="decimal" min="0" step="any" id="shipaccEditShipQty" class="shipacc-input shipacc-input-num" value="' + esc(ship.quantity) + '"></div>' +
            '<div class="shipacc-field"><label>単位 *</label><input type="text" id="shipaccEditShipUnit" list="shipaccUnitList" class="shipacc-input" value="' + esc(ship.unitLabel) + '"></div>' +
            '<div class="shipacc-field"><label>入り数 *</label><input type="number" inputmode="decimal" min="0.001" step="any" id="shipaccEditShipPack" class="shipacc-input shipacc-input-num" value="' + esc(ship.packCount) + '"></div>' +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>備考</label><input type="text" id="shipaccEditShipNote" class="shipacc-input" value="' + esc(ship.note) + '"></div>' +
          buildEditLotSectionHtml(editAlloc, ship.cropName, ship.shipDate, ship.totalPieces) +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin:12px 0;">' +
            '<span style="font-size:13px;font-weight:700;">総合個数</span>' +
            '<strong id="shipaccEditShipTotal" style="font-size:18px;color:#047857;">' + esc(fmtQty(ship.totalPieces)) + '個</strong>' +
          '</div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" class="shipacc-btn" style="flex:1;" data-sub-close>キャンセル</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-primary" style="flex:1;" id="shipaccEditShipSave">保存する</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    m.addEventListener('click', function (ev) {
      if (ev.target === m || ev.target.hasAttribute('data-sub-close')) closeSubModal();
    });
    var dateEl = m.querySelector('#shipaccEditShipDate');
    var cropEl = m.querySelector('#shipaccEditShipCrop');
    var qtyEl = m.querySelector('#shipaccEditShipQty');
    var packEl = m.querySelector('#shipaccEditShipPack');
    var totalEl = m.querySelector('#shipaccEditShipTotal');
    function curPieces() {
      var q = parseNum(qtyEl.value) || 0;
      var pk = parseNum(packEl.value) || 0;
      return Math.round(q * pk * 1000) / 1000;
    }
    function refreshLotWrap() {
      var wrap = m.querySelector('#shipaccEditLotWrap');
      if (wrap) {
        wrap.innerHTML = renderLotPickerBlock({
          scope: 'submodal',
          key: 'edit',
          cropName: cropEl.value || '',
          refDate: dateEl.value || ship.shipDate,
          totalPieces: curPieces(),
          allocState: editAlloc
        });
      }
    }
    var updatePreview = function () {
      totalEl.textContent = fmtQty(curPieces()) + '個';
      refreshLotWrap();
    };
    qtyEl.addEventListener('input', updatePreview);
    packEl.addEventListener('input', updatePreview);
    dateEl.addEventListener('change', refreshLotWrap);
    cropEl.addEventListener('change', refreshLotWrap);
    bindSubmodalLotEvents(m, function () {
      return {
        alloc: editAlloc,
        cropName: cropEl.value || '',
        refDate: dateEl.value || ship.shipDate,
        reopen: function () {
          var draftShip = Object.assign({}, ship, {
            shipDate: dateEl.value,
            destination: m.querySelector('#shipaccEditShipDest').value,
            cropName: cropEl.value,
            quantity: qtyEl.value,
            unitLabel: m.querySelector('#shipaccEditShipUnit').value,
            packCount: packEl.value,
            note: m.querySelector('#shipaccEditShipNote').value
          });
          openShipmentEditModal(draftShip, editAlloc);
        }
      };
    }, refreshLotWrap);
    m.querySelector('#shipaccEditShipAddPartner').addEventListener('click', function () {
      var draft = Object.assign({}, ship, {
        shipDate: m.querySelector('#shipaccEditShipDate').value,
        destination: m.querySelector('#shipaccEditShipDest').value,
        cropName: m.querySelector('#shipaccEditShipCrop').value,
        quantity: m.querySelector('#shipaccEditShipQty').value,
        unitLabel: m.querySelector('#shipaccEditShipUnit').value,
        packCount: m.querySelector('#shipaccEditShipPack').value,
        note: m.querySelector('#shipaccEditShipNote').value
      });
      openQuickPartnerModal('edit-ship', draft);
    });
    m.querySelector('#shipaccEditShipSave').addEventListener('click', async function () {
      try {
        var btn = m.querySelector('#shipaccEditShipSave');
        btn.disabled = true;
        btn.textContent = '保存中...';
        var destVal = m.querySelector('#shipaccEditShipDest').value;
        var pt = findPartnerByName(destVal);
        var resolvedUsages = resolveLotUsagesForTotal(editAlloc, curPieces());
        await callApi('shipAcc_updateShipment', {
          id: ship.id,
          settingKey: ship.settingKey,
          userName: currentUserName(),
          shipment: {
            shipDate: m.querySelector('#shipaccEditShipDate').value,
            destination: destVal,
            partnerId: pt ? pt.id : '',
            cropName: m.querySelector('#shipaccEditShipCrop').value,
            quantity: m.querySelector('#shipaccEditShipQty').value,
            unitLabel: m.querySelector('#shipaccEditShipUnit').value,
            packCount: m.querySelector('#shipaccEditShipPack').value,
            lotUsages: resolvedUsages,
            note: m.querySelector('#shipaccEditShipNote').value
          }
        });
        closeSubModal();
        toast('出荷記録を更新しました');
        await reloadData();
      } catch (e) {
        toast(e.message || String(e), true);
        var btn2 = m.querySelector('#shipaccEditShipSave');
        if (btn2) { btn2.disabled = false; btn2.textContent = '保存する'; }
      }
    });
    document.body.appendChild(m);
  }

  function openSaleEditModal(sale, overrideAlloc) {
    closeSubModal();
    var editAlloc = overrideAlloc || {
      mode: (sale.lotUsages && sale.lotUsages.length > 1) ? 'manual' : 'auto',
      items: (Array.isArray(sale.lotUsages) ? sale.lotUsages : []).map(function (u) {
        return {
          lotId: u.lotId,
          fieldName: u.fieldName || '',
          polyId: u.polyId || '',
          harvestDate: u.harvestDate || '',
          cropName: u.cropName || '',
          usedPieces: u.usedPieces != null ? String(u.usedPieces) : '',
          usedContainers: u.usedContainers != null ? String(u.usedContainers) : ''
        };
      }),
      showAll: false
    };
    var salePack = Number(sale.packCount) > 0 ? Number(sale.packCount) : 1;
    var m = document.createElement('div');
    m.id = SUBMODAL_ID;
    m.className = 'shipacc-submodal';
    m.innerHTML =
      '<div class="shipacc-subcard">' +
        '<div class="shipacc-subhead"><span>✏️ 売上記録を編集</span><span style="cursor:pointer;font-size:22px;" data-sub-close>×</span></div>' +
        '<div class="shipacc-subbody">' +
          '<div class="shipacc-grid">' +
            '<div class="shipacc-field"><label>販売日 *</label><input type="date" id="shipaccEditSaleDate" class="shipacc-input" value="' + esc(sale.saleDate) + '"></div>' +
            '<div class="shipacc-field"><label>伝票番号</label><input type="text" id="shipaccEditSaleSlip" class="shipacc-input" value="' + esc(sale.slipNo) + '"></div>' +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>品目名 *</label><input type="text" id="shipaccEditSaleItem" class="shipacc-input" value="' + esc(sale.itemName) + '"></div>' +
          '<div class="shipacc-grid">' +
            '<div class="shipacc-field"><label>単価(円) *</label><input type="number" inputmode="decimal" min="0" step="any" id="shipaccEditSalePrice" class="shipacc-input shipacc-input-num" value="' + esc(sale.unitPrice) + '"></div>' +
            '<div class="shipacc-field"><label>販売個数 *</label><input type="number" inputmode="decimal" min="0" step="any" id="shipaccEditSaleQty" class="shipacc-input shipacc-input-num" value="' + esc(sale.quantity) + '"></div>' +
            '<div class="shipacc-field"><label>単位</label><input type="text" id="shipaccEditSaleUnit" class="shipacc-input" value="' + esc(sale.unitLabel) + '"></div>' +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>出荷先（取引先）</label>' +
            '<div class="shipacc-dest-picker">' +
              '<select id="shipaccEditSaleDest" class="shipacc-select">' + buildPartnerOptionsHtml(sale.destination, '指定なし') + '</select>' +
              '<button type="button" class="shipacc-btn shipacc-btn-sm" id="shipaccEditSaleAddPartner">＋ 追加</button>' +
            '</div>' +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>備考</label><input type="text" id="shipaccEditSaleNote" class="shipacc-input" value="' + esc(sale.note) + '"></div>' +
          buildEditLotSectionHtml(editAlloc, sale.cropName || sale.itemName, sale.saleDate, sale.totalPieces || (Number(sale.quantity) * salePack)) +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin:12px 0;">' +
            '<span style="font-size:13px;font-weight:700;">売上金額</span>' +
            '<strong id="shipaccEditSaleTotal" style="font-size:18px;color:#15803d;">' + esc(yen(sale.totalAmount)) + '</strong>' +
          '</div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" class="shipacc-btn" style="flex:1;" data-sub-close>キャンセル</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-primary" style="flex:1;" id="shipaccEditSaleSave">保存する</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    m.addEventListener('click', function (ev) {
      if (ev.target === m || ev.target.hasAttribute('data-sub-close')) closeSubModal();
    });
    var dateEl = m.querySelector('#shipaccEditSaleDate');
    var itemEl = m.querySelector('#shipaccEditSaleItem');
    var priceEl = m.querySelector('#shipaccEditSalePrice');
    var qtyEl = m.querySelector('#shipaccEditSaleQty');
    var totalEl = m.querySelector('#shipaccEditSaleTotal');
    function curSalePieces() {
      var q = parseNum(qtyEl.value) || 0;
      return Math.round(q * salePack * 1000) / 1000;
    }
    function refreshSaleLotWrap() {
      var wrap = m.querySelector('#shipaccEditLotWrap');
      if (wrap) {
        wrap.innerHTML = renderLotPickerBlock({
          scope: 'submodal',
          key: 'edit',
          cropName: sale.cropName || itemEl.value || '',
          refDate: dateEl.value || sale.saleDate,
          totalPieces: curSalePieces(),
          allocState: editAlloc
        });
      }
    }
    var updatePreview = function () {
      var p = parseNum(priceEl.value) || 0;
      var q = parseNum(qtyEl.value) || 0;
      totalEl.textContent = yen(Math.round(p * q));
      refreshSaleLotWrap();
    };
    priceEl.addEventListener('input', updatePreview);
    qtyEl.addEventListener('input', updatePreview);
    dateEl.addEventListener('change', refreshSaleLotWrap);
    bindSubmodalLotEvents(m, function () {
      return {
        alloc: editAlloc,
        cropName: sale.cropName || itemEl.value || '',
        refDate: dateEl.value || sale.saleDate,
        reopen: function () {
          var draftSale = Object.assign({}, sale, {
            saleDate: dateEl.value,
            slipNo: m.querySelector('#shipaccEditSaleSlip').value,
            itemName: itemEl.value,
            unitPrice: priceEl.value,
            quantity: qtyEl.value,
            unitLabel: m.querySelector('#shipaccEditSaleUnit').value,
            destination: m.querySelector('#shipaccEditSaleDest').value,
            note: m.querySelector('#shipaccEditSaleNote').value
          });
          openSaleEditModal(draftSale, editAlloc);
        }
      };
    }, refreshSaleLotWrap);
    m.querySelector('#shipaccEditSaleAddPartner').addEventListener('click', function () {
      var draft = Object.assign({}, sale, {
        saleDate: m.querySelector('#shipaccEditSaleDate').value,
        slipNo: m.querySelector('#shipaccEditSaleSlip').value,
        itemName: m.querySelector('#shipaccEditSaleItem').value,
        unitPrice: m.querySelector('#shipaccEditSalePrice').value,
        quantity: m.querySelector('#shipaccEditSaleQty').value,
        unitLabel: m.querySelector('#shipaccEditSaleUnit').value,
        destination: m.querySelector('#shipaccEditSaleDest').value,
        note: m.querySelector('#shipaccEditSaleNote').value
      });
      openQuickPartnerModal('edit-sale', draft);
    });
    m.querySelector('#shipaccEditSaleSave').addEventListener('click', async function () {
      try {
        var btn = m.querySelector('#shipaccEditSaleSave');
        btn.disabled = true;
        btn.textContent = '保存中...';
        var destVal = m.querySelector('#shipaccEditSaleDest').value;
        var pt = findPartnerByName(destVal);
        var pcs = curSalePieces();
        var resolvedUsages = resolveLotUsagesForTotal(editAlloc, pcs);
        await callApi('shipAcc_updateSale', {
          id: sale.id,
          settingKey: sale.settingKey,
          userName: currentUserName(),
          sale: {
            saleDate: m.querySelector('#shipaccEditSaleDate').value,
            slipNo: m.querySelector('#shipaccEditSaleSlip').value,
            itemName: m.querySelector('#shipaccEditSaleItem').value,
            cropName: sale.cropName || '',
            unitPrice: m.querySelector('#shipaccEditSalePrice').value,
            quantity: m.querySelector('#shipaccEditSaleQty').value,
            packCount: salePack,
            totalPieces: pcs,
            lotUsages: resolvedUsages,
            unitLabel: m.querySelector('#shipaccEditSaleUnit').value,
            destination: destVal,
            partnerId: pt ? pt.id : '',
            note: m.querySelector('#shipaccEditSaleNote').value
          }
        });
        closeSubModal();
        toast('売上記録を更新しました');
        await reloadData();
      } catch (e) {
        toast(e.message || String(e), true);
        var btn2 = m.querySelector('#shipaccEditSaleSave');
        if (btn2) { btn2.disabled = false; btn2.textContent = '保存する'; }
      }
    });
    document.body.appendChild(m);
  }

  function openLaborEditModal(exp) {
    closeSubModal();
    var m = document.createElement('div');
    m.id = SUBMODAL_ID;
    m.className = 'shipacc-submodal';
    m.innerHTML =
      '<div class="shipacc-subcard">' +
        '<div class="shipacc-subhead"><span>✏️ 人件費を編集</span><span style="cursor:pointer;font-size:22px;" data-sub-close>×</span></div>' +
        '<div class="shipacc-subbody">' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>日付 *</label><input type="date" id="shipaccEditLabDate" class="shipacc-input" value="' + esc(exp.expenseDate) + '"></div>' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>メンバー名 *</label><input type="text" id="shipaccEditLabName" class="shipacc-input" value="' + esc(exp.memberName || exp.title) + '"></div>' +
          '<div class="shipacc-grid">' +
            '<div class="shipacc-field"><label>月給(円)</label><input type="number" inputmode="numeric" min="0" step="1000" id="shipaccEditLabSalary" class="shipacc-input shipacc-input-num" value="' + esc(exp.monthlySalary != null ? exp.monthlySalary : '') + '"></div>' +
            '<div class="shipacc-field"><label>日数</label><input type="number" inputmode="decimal" min="0" step="0.5" id="shipaccEditLabDays" class="shipacc-input shipacc-input-num" value="' + esc(exp.workDays != null ? exp.workDays : '1') + '"></div>' +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>金額(円) *</label><input type="number" inputmode="numeric" min="0" step="1" id="shipaccEditLabAmt" class="shipacc-input shipacc-input-num" value="' + esc(exp.amount) + '"></div>' +
          '<div class="shipacc-field" style="margin-bottom:12px;"><label>備考</label><input type="text" id="shipaccEditLabNote" class="shipacc-input" value="' + esc(exp.note) + '"></div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" class="shipacc-btn" style="flex:1;" data-sub-close>キャンセル</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-blue" style="flex:1;" id="shipaccEditLabSave">保存する</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    m.addEventListener('click', function (ev) {
      if (ev.target === m || ev.target.hasAttribute('data-sub-close')) closeSubModal();
    });
    var salEl = m.querySelector('#shipaccEditLabSalary');
    var dayEl = m.querySelector('#shipaccEditLabDays');
    var amtEl = m.querySelector('#shipaccEditLabAmt');
    var recalc = function () {
      var s = parseNum(salEl.value) || 0;
      var d = parseNum(dayEl.value) || 0;
      if (s > 0 && d > 0) amtEl.value = String(calcLaborAmount(s, d));
    };
    salEl.addEventListener('input', recalc);
    dayEl.addEventListener('input', recalc);
    m.querySelector('#shipaccEditLabSave').addEventListener('click', async function () {
      try {
        var btn = m.querySelector('#shipaccEditLabSave');
        btn.disabled = true;
        btn.textContent = '保存中...';
        var memberName = m.querySelector('#shipaccEditLabName').value.trim();
        var wDays = parseNum(dayEl.value);
        await callApi('shipAcc_saveExpense', {
          userName: currentUserName(),
          expense: {
            id: exp.id,
            settingKey: exp.settingKey,
            expenseDate: m.querySelector('#shipaccEditLabDate').value,
            expenseKind: 'labor',
            category: '人件費',
            memberId: exp.memberId || '',
            memberName: memberName,
            monthlySalary: parseNum(salEl.value),
            workDays: wDays,
            amount: parseNum(amtEl.value),
            title: memberName + (wDays != null ? (' 人件費（' + wDays + '日）') : ' 人件費'),
            note: m.querySelector('#shipaccEditLabNote').value
          }
        });
        closeSubModal();
        toast('人件費を更新しました');
        await reloadData();
      } catch (e) {
        toast(e.message || String(e), true);
        var btn2 = m.querySelector('#shipaccEditLabSave');
        if (btn2) { btn2.disabled = false; btn2.textContent = '保存する'; }
      }
    });
    document.body.appendChild(m);
  }

  // ------------------------------------------------------------------
  // Data Loading & Actions
  // ------------------------------------------------------------------
  async function reloadData() {
    state.loading = true;
    renderAll();
    try {
      var res = await callApi('shipAcc_getBundle', { ym: state.ym });
      state.unitPrices = (res && res.unitPrices) || [];
      state.sales = (res && res.sales) || [];
      state.expenses = (res && res.expenses) || [];
      state.packPresets = (res && res.packPresets) || [];
      state.jaSizeMasters = (res && res.jaSizeMasters) || [];
      state.shipments = (res && res.shipments) || [];
      state.partners = (res && res.partners) || [];
      state.lots = (res && res.lots) || [];
      state.fields = (res && res.fields) || [];
      state.containers = (res && res.containers) || [];
      state.boundaryShipments = (res && res.boundaryShipments) || [];
      state.boundarySales = (res && res.boundarySales) || [];
      state.boundarySukitoku = (res && res.boundarySukitoku) || [];
      state.sukitokuRecords = (res && res.sukitokuRecords) || [];
      if (res && res.sukitokuStatus) {
        state.sukitokuStatus = res.sukitokuStatus;
        if (!state.sukitokuUi.loginId && res.sukitokuStatus.loginId) {
          state.sukitokuUi.loginId = res.sukitokuStatus.loginId;
        }
        if (!state.sukitokuUi.reportUrl && res.sukitokuStatus.reportUrl) {
          state.sukitokuUi.reportUrl = res.sukitokuStatus.reportUrl;
        }
      }
      state.shipMstConfig = (res && res.shipMstConfig) || null;
      state.shipMstHolidays = (res && res.shipMstHolidays) || { dates: {} };
      state.shipMstPlansByDate = (res && res.shipMstPlansByDate) || {};
      state.memberSalaries = (res && res.memberSalaries) || [];
      state.members = (res && res.members) || [];
      state.crops = (res && res.crops) || [];
      state.destinations = (res && res.destinations) || [];
      if (!state.shipForm) resetShipForm();
      if (!state.packPresetForm) resetPackPresetForm();
      if (!state.partnerForm) resetPartnerForm();
      if (!state.salesForm) resetSalesForm();
      if (!state.expenseForm) resetExpenseForm();
      if (!state.unitForm) resetUnitForm();
      resetLaborForm(true);
    } catch (e) {
      toast('読込エラー: ' + (e.message || e), true);
    } finally {
      state.loading = false;
      renderAll();
    }
  }

  function updateShipTotalDom() {
    var draft = computeShipDraft();
    var cEl = document.getElementById('shipaccShipCount');
    var tEl = document.getElementById('shipaccShipTotalPieces');
    if (cEl) cEl.textContent = String(draft.activeCount);
    if (tEl) tEl.textContent = fmtQty(draft.totalPieces) + '個';
  }

  function updateSlipTotalDom() {
    var slip = computeSlipDraft();
    var cEl = document.getElementById('shipaccSlipCount');
    var qEl = document.getElementById('shipaccSlipQtySum');
    var tEl = document.getElementById('shipaccSlipTotal');
    if (cEl) cEl.textContent = String(slip.activeCount);
    if (qEl) qEl.textContent = fmtQty(slip.totalQty);
    if (tEl) tEl.textContent = yen(slip.total);
  }

  function updateLaborTotalDom() {
    var draft = computeLaborDraft();
    var cEl = document.getElementById('shipaccLaborCount');
    var tEl = document.getElementById('shipaccLaborTotal');
    if (cEl) cEl.textContent = String(draft.entries.length);
    if (tEl) tEl.textContent = yen(draft.total);
    var tAmt = calcLaborAmount(parseNum(state.laborForm.tempMonthly) || 0, parseNum(state.laborForm.tempDays) || 0);
    var tmpEl = document.getElementById('shipaccTempLaborAmt');
    if (tmpEl) tmpEl.textContent = '小計: ' + yen(tAmt);
  }

  async function handleSavePartner() {
    var pf = state.partnerForm;
    var name = String(pf.name || '').trim();
    if (!name) {
      toast('取引先名（出荷先名）を入力してください', true);
      return;
    }
    var gUrl = String(pf.googleMapsUrl || '').trim();
    var lat = parseNum(pf.lat);
    var lng = parseNum(pf.lng);
    if (lat == null && lng == null && gUrl) {
      var parsed = parseLatLngFromText(gUrl);
      if (parsed) {
        lat = parsed.lat;
        lng = parsed.lng;
      }
    }
    if ((lat == null) !== (lng == null)) {
      toast('緯度と経度は両方入力するか両方空欄にしてください', true);
      return;
    }
    if (lat != null && (lat < -90 || lat > 90 || lng < -180 || lng > 180)) {
      toast('緯度(-90〜90)・経度(-180〜180)の範囲が不正です', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_savePartner', {
        userName: currentUserName(),
        partner: {
          id: pf.id,
          name: name,
          category: pf.category,
          contactName: pf.contactName,
          phone: pf.phone,
          address: pf.address,
          lat: lat,
          lng: lng,
          googleMapsUrl: gUrl,
          note: pf.note,
          createdAt: pf.createdAt
        }
      });
      var wasEdit = !!pf.id;
      resetPartnerForm();
      toast(wasEdit ? '取引先を更新しました' : '取引先を登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function updateJaSlipTotalsDom() {
    if (!state.jaSlip) return;
    var draft = computeJaDraft(state.jaSlip);
    draft.rows.forEach(function (r) {
      var pcsEl = document.querySelector('[data-ja-row-pcs="' + r.uid + '"]');
      if (pcsEl) pcsEl.textContent = r.pieces > 0 ? (fmtQty(r.pieces) + '個') : '—';
      var subEl = document.querySelector('[data-ja-row-sub="' + r.uid + '"]');
      if (subEl) subEl.textContent = r.sub > 0 ? yen(r.sub) : '—';
    });
    var bEl = document.getElementById('shipaccJaTotalBoxes');
    var pEl = document.getElementById('shipaccJaTotalPieces');
    var aEl = document.getElementById('shipaccJaTotalAmount');
    if (bEl) bEl.textContent = fmtQty(draft.totals.totalBoxes);
    if (pEl) pEl.textContent = fmtQty(draft.totals.totalPieces);
    if (aEl) aEl.textContent = yen(draft.totals.totalAmount);
  }

  async function handleJaSlipPhoto(file) {
    if (!file) return;
    if (!state.jaSlip) resetJaSlip();
    try {
      var raw = await blobToDataUrl(file);
      var scaled = await downscaleDataUrl(raw, 2000);
      state.jaSlip.photo = scaled;
      await runJaSlipRead();
    } catch (e) {
      toast('画像の読み込みに失敗しました: ' + (e.message || e), true);
    }
  }

  async function runJaSlipRead() {
    var slip = state.jaSlip;
    if (!slip || !slip.photo) return;
    slip.reading = true;
    renderBody();
    try {
      var cropSet = {};
      var cropNames = [];
      allCropCandidates().concat((state.jaSizeMasters || []).map(function (m) { return m.cropName; }))
        .forEach(function (c) {
          var s = String(c || '').trim();
          if (s && !cropSet[s]) {
            cropSet[s] = true;
            cropNames.push(s);
          }
        });
      var res = await callApi('shipAcc_readJaSlip', {
        imageDataUrl: slip.photo,
        mimeType: 'image/jpeg',
        cropNames: cropNames,
        knownSizes: JA_SIZE_ORDER.slice()
      });
      var data = (res && typeof res === 'object') ? res : {};
      var rawCrop = String(data.cropName || '').trim();
      var resolvedCrop = matchJaCropCandidate(rawCrop) || String(slip.cropHint || '').trim();
      slip.cropName = resolvedCrop;
      if (data.shipDate && /^\d{4}-\d{2}-\d{2}$/.test(String(data.shipDate))) {
        slip.shipDate = String(data.shipDate);
      }
      slip.slipNo = String(data.slipNo || '').trim();
      slip.readTotal = (data.total != null && Number.isFinite(Number(data.total))) ? Number(data.total) : null;
      slip.readSubtotals = Array.isArray(data.subtotals) ? data.subtotals : [];
      slip.warnings = Array.isArray(data.warnings) ? data.warnings : [];
      slip.packEdits = {};
      slip.prices = {};
      var aiRows = Array.isArray(data.rows) ? data.rows : [];
      slip.rows = aiRows.map(function (r) {
        return createJaRow({
          grade: String(r.grade || ''),
          size: normalizeJaSize(r.size || ''),
          boxes: r.boxes != null ? String(r.boxes) : '',
          uncertain: !!r.uncertain
        });
      });
      if (!slip.rows.length) {
        slip.rows = [createJaRow()];
        slip.warnings.push('伝票から数値が読み取れませんでした。手動で入力してください。');
      }
      prefillJaPrices(slip, false);
      slip.step = 'confirm';
    } catch (e) {
      toast('読み取りに失敗しました: ' + (e.message || e) + '（手入力で続けられます）', true);
      if (!slip.cropName && slip.cropHint) slip.cropName = String(slip.cropHint).trim();
      if (!slip.rows || !slip.rows.length) slip.rows = [createJaRow()];
      slip.step = 'confirm';
    } finally {
      slip.reading = false;
      renderBody();
    }
  }

  async function handleSaveJaSlip() {
    var slip = state.jaSlip;
    if (!slip) return;
    var crop = String(slip.cropName || '').trim();
    var shipDate = String(slip.shipDate || '').trim();
    var dest = String(slip.destination || '').trim();
    if (!crop) { toast('作物名を入力してください', true); return; }
    if (!shipDate) { toast('出荷日を選択してください', true); return; }
    if (!dest) { toast('出荷先を入力してください', true); return; }

    var draft = computeJaDraft(slip);
    var activeRows = draft.rows.filter(function (r) { return r.boxes > 0; });
    if (!activeRows.length) {
      toast('箱数が1以上の行を1つ以上入力してください', true);
      return;
    }
    for (var i = 0; i < activeRows.length; i++) {
      var ar = activeRows[i];
      if (!ar.size) {
        toast((i + 1) + '行目のサイズを入力してください', true);
        return;
      }
      if (ar.pack == null || ar.pack <= 0) {
        toast('「' + ar.size + '」の入り数を入力してください', true);
        return;
      }
    }
    var hasEmptyPrice = activeRows.some(function (r) { return r.price == null; });
    if (hasEmptyPrice && !confirm('単価未入力の行は0円で記録します。よろしいですか？')) {
      return;
    }

    var master = findJaSizeMaster(crop);
    var sizesToSaveMap = {};
    activeRows.forEach(function (r) {
      var mPack = getJaPackFromMaster(master, r.size);
      if (mPack == null || Math.abs(mPack - r.pack) > 0.0001) {
        sizesToSaveMap[r.size] = r.pack;
      }
    });
    var sizesToSave = Object.keys(sizesToSaveMap).map(function (sz) {
      return { size: sz, packCount: sizesToSaveMap[sz] };
    });

    var pt = findPartnerByName(dest);
    var partnerId = pt ? pt.id : '';
    var jaBaseUsages = resolveLotUsagesForTotal(slip.lotAlloc, draft.totals.totalPieces);
    function scaleJaUsages(pieces) {
      if (!jaBaseUsages.length) return [];
      var pcs = Number(pieces) || 0;
      return jaBaseUsages.map(function (u) {
        return Object.assign({}, u, {
          usedPieces: Math.round(pcs * (Number(u.shareRatio) || 0) * 1000) / 1000
        });
      });
    }
    var salesLines = activeRows.map(function (r) {
      var priceVal = (r.price != null && r.price >= 0) ? r.price : 0;
      var hitId = (r.unitPriceHit && r.unitPriceHit.unitPriceId) ? r.unitPriceHit.unitPriceId : '';
      return {
        unitPriceId: hitId,
        itemName: jaItemName(crop, r.grade, r.size),
        cropName: crop,
        destination: dest,
        partnerId: partnerId,
        unitLabel: '箱',
        unitPrice: priceVal,
        quantity: r.boxes,
        packCount: r.pack,
        totalPieces: r.pieces,
        lotUsages: scaleJaUsages(r.pieces),
        note: '入り数' + fmtQty(r.pack) + ' / ' + fmtQty(r.pieces) + '個',
        saveToMaster: !hitId && priceVal > 0
      };
    });

    state.saving = true;
    renderAll();
    try {
      if (sizesToSave.length) {
        await callApi('shipAcc_saveJaSizeMaster', {
          userName: currentUserName(),
          merge: true,
          item: {
            id: master ? master.id : '',
            cropName: master ? master.cropName : crop,
            sizes: sizesToSave
          }
        });
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                lotUsages: scaleJaUsages(r.pieces),
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      await callApi('shipAcc_recordSalesBatch', {
        saleDate: shipDate,
        slipNo: slip.slipNo,
        destination: dest,
        partnerId: partnerId,
        note: 'JA伝票読取',
        photos: slip.photo ? [slip.photo] : [],
        lines: salesLines,
        userName: currentUserName()
      });

      var updatedUnitIds = {};
      for (var j = 0; j < activeRows.length; j++) {
        var rowItem = activeRows[j];
        var priceVal2 = (rowItem.price != null && rowItem.price >= 0) ? rowItem.price : 0;
        var uHit = rowItem.unitPriceHit && rowItem.unitPriceHit.unitObj;
        if (uHit && uHit.id && priceVal2 > 0 && Math.abs(Number(uHit.unitPrice) - priceVal2) > 0.001 && !updatedUnitIds[uHit.id]) {
          updatedUnitIds[uHit.id] = true;
          try {
            await callApi('shipAcc_saveUnitPrice', {
              userName: currentUserName(),
              item: Object.assign({}, uHit, { unitPrice: priceVal2 })
            });
          } catch (ue) {
            toast('単価マスタの更新に失敗しました: ' + (ue.message || ue), true);
          }
        }
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('売上は記録しましたが、出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      try { localStorage.setItem('shipaccJaSlipDest', dest); } catch (e) {}
      state.ym = shipDate.slice(0, 7);
      slip.result = {
        text: buildJaShareText(slip, draft),
        totals: draft.totals
      };
      slip.step = 'done';
      toast('売上を記録しました（' + yen(draft.totals.totalAmount) + '）');
      await reloadData();
    } catch (e) {
      toast('記録エラー: ' + (e.message || e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  async function handleSaveJaSizeMaster() {
    var jf = state.jaSizeForm;
    if (!jf) return;
    var cropName = String(jf.cropName || '').trim();
    if (!cropName) { toast('作物名を入力してください', true); return; }
    var sizes = [];
    JA_SIZE_ORDER.forEach(function (sz) {
      var n = parseNum(jf.packs && jf.packs[sz]);
      if (n != null && n > 0) {
        sizes.push({ size: sz, packCount: n });
      }
    });
    if (!sizes.length) {
      toast('1つ以上のサイズの入り数を入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveJaSizeMaster', {
        userName: currentUserName(),
        merge: false,
        item: {
          id: jf.id,
          cropName: cropName,
          sizes: sizes,
          note: jf.note,
          createdAt: jf.createdAt
        }
      });
      var wasEdit = !!jf.id;
      resetJaSizeForm();
      toast(wasEdit ? 'JA入り数マスタを更新しました' : 'JA入り数マスタを登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function copyTextToClipboard(text) {
    var str = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).catch(function () {
        return fallbackCopyText(str);
      });
    }
    return fallbackCopyText(str);
  }

  function fallbackCopyText(str) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, str.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('コピーに失敗しました'));
      } catch (e) {
        reject(e);
      }
    });
  }

  async function handleSaveShipments() {
    var sf = state.shipForm;
    var dest = String(sf.destination || '').trim();
    var draft = computeShipDraft();
    if (!sf.shipDate) {
      toast('出荷日を選択してください', true);
      return;
    }
    if (!dest) {
      toast('出荷先（取引先）を選択してください', true);
      return;
    }
    if (draft.invalidError) {
      toast(draft.invalidError, true);
      return;
    }
    if (!draft.lines.length) {
      toast('出荷数を1つ以上入力してください', true);
      return;
    }
    var pt = findPartnerByName(dest);
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_recordShipmentsBatch', {
        shipDate: sf.shipDate,
        destination: dest,
        partnerId: pt ? pt.id : (sf.partnerId || ''),
        note: sf.note,
        lines: draft.lines,
        userName: currentUserName()
      });
      var savedDate = sf.shipDate;
      resetShipForm(true);
      state.shipForm.shipDate = savedDate;
      state.ym = savedDate.slice(0, 7);
      state.shipView = 'list';
      toast('出荷を記録しました（総合計 ' + fmtQty(draft.totalPieces) + '個）');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function updateJaSlipTotalsDom() {
    if (!state.jaSlip) return;
    var draft = computeJaDraft(state.jaSlip);
    draft.rows.forEach(function (r) {
      var pcsEl = document.querySelector('[data-ja-row-pcs="' + r.uid + '"]');
      if (pcsEl) pcsEl.textContent = r.pieces > 0 ? (fmtQty(r.pieces) + '個') : '—';
      var subEl = document.querySelector('[data-ja-row-sub="' + r.uid + '"]');
      if (subEl) subEl.textContent = r.sub > 0 ? yen(r.sub) : '—';
    });
    var bEl = document.getElementById('shipaccJaTotalBoxes');
    var pEl = document.getElementById('shipaccJaTotalPieces');
    var aEl = document.getElementById('shipaccJaTotalAmount');
    if (bEl) bEl.textContent = fmtQty(draft.totals.totalBoxes);
    if (pEl) pEl.textContent = fmtQty(draft.totals.totalPieces);
    if (aEl) aEl.textContent = yen(draft.totals.totalAmount);
  }

  async function handleJaSlipPhoto(file) {
    if (!file) return;
    if (!state.jaSlip) resetJaSlip();
    try {
      var raw = await blobToDataUrl(file);
      var scaled = await downscaleDataUrl(raw, 2000);
      state.jaSlip.photo = scaled;
      await runJaSlipRead();
    } catch (e) {
      toast('画像の読み込みに失敗しました: ' + (e.message || e), true);
    }
  }

  async function runJaSlipRead() {
    var slip = state.jaSlip;
    if (!slip || !slip.photo) return;
    slip.reading = true;
    renderBody();
    try {
      var cropSet = {};
      var cropNames = [];
      allCropCandidates().concat((state.jaSizeMasters || []).map(function (m) { return m.cropName; }))
        .forEach(function (c) {
          var s = String(c || '').trim();
          if (s && !cropSet[s]) {
            cropSet[s] = true;
            cropNames.push(s);
          }
        });
      var res = await callApi('shipAcc_readJaSlip', {
        imageDataUrl: slip.photo,
        mimeType: 'image/jpeg',
        cropNames: cropNames,
        knownSizes: JA_SIZE_ORDER.slice()
      });
      var data = (res && typeof res === 'object') ? res : {};
      var rawCrop = String(data.cropName || '').trim();
      var resolvedCrop = matchJaCropCandidate(rawCrop) || String(slip.cropHint || '').trim();
      slip.cropName = resolvedCrop;
      if (data.shipDate && /^\d{4}-\d{2}-\d{2}$/.test(String(data.shipDate))) {
        slip.shipDate = String(data.shipDate);
      }
      slip.slipNo = String(data.slipNo || '').trim();
      slip.readTotal = (data.total != null && Number.isFinite(Number(data.total))) ? Number(data.total) : null;
      slip.readSubtotals = Array.isArray(data.subtotals) ? data.subtotals : [];
      slip.warnings = Array.isArray(data.warnings) ? data.warnings : [];
      slip.packEdits = {};
      slip.prices = {};
      var aiRows = Array.isArray(data.rows) ? data.rows : [];
      slip.rows = aiRows.map(function (r) {
        return createJaRow({
          grade: String(r.grade || ''),
          size: normalizeJaSize(r.size || ''),
          boxes: r.boxes != null ? String(r.boxes) : '',
          uncertain: !!r.uncertain
        });
      });
      if (!slip.rows.length) {
        slip.rows = [createJaRow()];
        slip.warnings.push('伝票から数値が読み取れませんでした。手動で入力してください。');
      }
      prefillJaPrices(slip, false);
      slip.step = 'confirm';
    } catch (e) {
      toast('読み取りに失敗しました: ' + (e.message || e) + '（手入力で続けられます）', true);
      if (!slip.cropName && slip.cropHint) slip.cropName = String(slip.cropHint).trim();
      if (!slip.rows || !slip.rows.length) slip.rows = [createJaRow()];
      slip.step = 'confirm';
    } finally {
      slip.reading = false;
      renderBody();
    }
  }

  async function handleSaveJaSlip() {
    var slip = state.jaSlip;
    if (!slip) return;
    var crop = String(slip.cropName || '').trim();
    var shipDate = String(slip.shipDate || '').trim();
    var dest = String(slip.destination || '').trim();
    if (!crop) { toast('作物名を入力してください', true); return; }
    if (!shipDate) { toast('出荷日を選択してください', true); return; }
    if (!dest) { toast('出荷先を入力してください', true); return; }

    var draft = computeJaDraft(slip);
    var activeRows = draft.rows.filter(function (r) { return r.boxes > 0; });
    if (!activeRows.length) {
      toast('箱数が1以上の行を1つ以上入力してください', true);
      return;
    }
    for (var i = 0; i < activeRows.length; i++) {
      var ar = activeRows[i];
      if (!ar.size) {
        toast((i + 1) + '行目のサイズを入力してください', true);
        return;
      }
      if (ar.pack == null || ar.pack <= 0) {
        toast('「' + ar.size + '」の入り数を入力してください', true);
        return;
      }
    }
    var hasEmptyPrice = activeRows.some(function (r) { return r.price == null; });
    if (hasEmptyPrice && !confirm('単価未入力の行は0円で記録します。よろしいですか？')) {
      return;
    }

    var master = findJaSizeMaster(crop);
    var sizesToSaveMap = {};
    activeRows.forEach(function (r) {
      var mPack = getJaPackFromMaster(master, r.size);
      if (mPack == null || Math.abs(mPack - r.pack) > 0.0001) {
        sizesToSaveMap[r.size] = r.pack;
      }
    });
    var sizesToSave = Object.keys(sizesToSaveMap).map(function (sz) {
      return { size: sz, packCount: sizesToSaveMap[sz] };
    });

    var pt = findPartnerByName(dest);
    var partnerId = pt ? pt.id : '';
    var jaBaseUsages = resolveLotUsagesForTotal(slip.lotAlloc, draft.totals.totalPieces);
    function scaleJaUsages(pieces) {
      if (!jaBaseUsages.length) return [];
      var pcs = Number(pieces) || 0;
      return jaBaseUsages.map(function (u) {
        return Object.assign({}, u, {
          usedPieces: Math.round(pcs * (Number(u.shareRatio) || 0) * 1000) / 1000
        });
      });
    }
    var salesLines = activeRows.map(function (r) {
      var priceVal = (r.price != null && r.price >= 0) ? r.price : 0;
      var hitId = (r.unitPriceHit && r.unitPriceHit.unitPriceId) ? r.unitPriceHit.unitPriceId : '';
      return {
        unitPriceId: hitId,
        itemName: jaItemName(crop, r.grade, r.size),
        cropName: crop,
        destination: dest,
        partnerId: partnerId,
        unitLabel: '箱',
        unitPrice: priceVal,
        quantity: r.boxes,
        packCount: r.pack,
        totalPieces: r.pieces,
        lotUsages: scaleJaUsages(r.pieces),
        note: '入り数' + fmtQty(r.pack) + ' / ' + fmtQty(r.pieces) + '個',
        saveToMaster: !hitId && priceVal > 0
      };
    });

    state.saving = true;
    renderAll();
    try {
      if (sizesToSave.length) {
        await callApi('shipAcc_saveJaSizeMaster', {
          userName: currentUserName(),
          merge: true,
          item: {
            id: master ? master.id : '',
            cropName: master ? master.cropName : crop,
            sizes: sizesToSave
          }
        });
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                lotUsages: scaleJaUsages(r.pieces),
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      await callApi('shipAcc_recordSalesBatch', {
        saleDate: shipDate,
        slipNo: slip.slipNo,
        destination: dest,
        partnerId: partnerId,
        note: 'JA伝票読取',
        photos: slip.photo ? [slip.photo] : [],
        lines: salesLines,
        userName: currentUserName()
      });

      var updatedUnitIds = {};
      for (var j = 0; j < activeRows.length; j++) {
        var rowItem = activeRows[j];
        var priceVal2 = (rowItem.price != null && rowItem.price >= 0) ? rowItem.price : 0;
        var uHit = rowItem.unitPriceHit && rowItem.unitPriceHit.unitObj;
        if (uHit && uHit.id && priceVal2 > 0 && Math.abs(Number(uHit.unitPrice) - priceVal2) > 0.001 && !updatedUnitIds[uHit.id]) {
          updatedUnitIds[uHit.id] = true;
          try {
            await callApi('shipAcc_saveUnitPrice', {
              userName: currentUserName(),
              item: Object.assign({}, uHit, { unitPrice: priceVal2 })
            });
          } catch (ue) {
            toast('単価マスタの更新に失敗しました: ' + (ue.message || ue), true);
          }
        }
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('売上は記録しましたが、出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      try { localStorage.setItem('shipaccJaSlipDest', dest); } catch (e) {}
      state.ym = shipDate.slice(0, 7);
      slip.result = {
        text: buildJaShareText(slip, draft),
        totals: draft.totals
      };
      slip.step = 'done';
      toast('売上を記録しました（' + yen(draft.totals.totalAmount) + '）');
      await reloadData();
    } catch (e) {
      toast('記録エラー: ' + (e.message || e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  async function handleSaveJaSizeMaster() {
    var jf = state.jaSizeForm;
    if (!jf) return;
    var cropName = String(jf.cropName || '').trim();
    if (!cropName) { toast('作物名を入力してください', true); return; }
    var sizes = [];
    JA_SIZE_ORDER.forEach(function (sz) {
      var n = parseNum(jf.packs && jf.packs[sz]);
      if (n != null && n > 0) {
        sizes.push({ size: sz, packCount: n });
      }
    });
    if (!sizes.length) {
      toast('1つ以上のサイズの入り数を入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveJaSizeMaster', {
        userName: currentUserName(),
        merge: false,
        item: {
          id: jf.id,
          cropName: cropName,
          sizes: sizes,
          note: jf.note,
          createdAt: jf.createdAt
        }
      });
      var wasEdit = !!jf.id;
      resetJaSizeForm();
      toast(wasEdit ? 'JA入り数マスタを更新しました' : 'JA入り数マスタを登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function copyTextToClipboard(text) {
    var str = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).catch(function () {
        return fallbackCopyText(str);
      });
    }
    return fallbackCopyText(str);
  }

  function fallbackCopyText(str) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, str.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('コピーに失敗しました'));
      } catch (e) {
        reject(e);
      }
    });
  }

  async function handleSavePackPreset() {
    var pf = state.packPresetForm;
    var cropName = String(pf.cropName || '').trim();
    var packCount = parseNum(pf.packCount);
    if (!cropName) {
      toast('作物名を入力してください', true);
      return;
    }
    if (packCount == null || packCount <= 0) {
      toast('入り数は0より大きい数値で入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_savePackPreset', {
        userName: currentUserName(),
        item: {
          id: pf.id,
          cropName: cropName,
          destination: pf.destination,
          unitLabel: pf.unitLabel || '個',
          packCount: packCount,
          note: pf.note,
          createdAt: pf.createdAt
        }
      });
      var wasEdit = !!pf.id;
      resetPackPresetForm();
      toast(wasEdit ? 'プリセットを更新しました' : 'プリセットを登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function updateJaSlipTotalsDom() {
    if (!state.jaSlip) return;
    var draft = computeJaDraft(state.jaSlip);
    draft.rows.forEach(function (r) {
      var pcsEl = document.querySelector('[data-ja-row-pcs="' + r.uid + '"]');
      if (pcsEl) pcsEl.textContent = r.pieces > 0 ? (fmtQty(r.pieces) + '個') : '—';
      var subEl = document.querySelector('[data-ja-row-sub="' + r.uid + '"]');
      if (subEl) subEl.textContent = r.sub > 0 ? yen(r.sub) : '—';
    });
    var bEl = document.getElementById('shipaccJaTotalBoxes');
    var pEl = document.getElementById('shipaccJaTotalPieces');
    var aEl = document.getElementById('shipaccJaTotalAmount');
    if (bEl) bEl.textContent = fmtQty(draft.totals.totalBoxes);
    if (pEl) pEl.textContent = fmtQty(draft.totals.totalPieces);
    if (aEl) aEl.textContent = yen(draft.totals.totalAmount);
  }

  async function handleJaSlipPhoto(file) {
    if (!file) return;
    if (!state.jaSlip) resetJaSlip();
    try {
      var raw = await blobToDataUrl(file);
      var scaled = await downscaleDataUrl(raw, 2000);
      state.jaSlip.photo = scaled;
      await runJaSlipRead();
    } catch (e) {
      toast('画像の読み込みに失敗しました: ' + (e.message || e), true);
    }
  }

  async function runJaSlipRead() {
    var slip = state.jaSlip;
    if (!slip || !slip.photo) return;
    slip.reading = true;
    renderBody();
    try {
      var cropSet = {};
      var cropNames = [];
      allCropCandidates().concat((state.jaSizeMasters || []).map(function (m) { return m.cropName; }))
        .forEach(function (c) {
          var s = String(c || '').trim();
          if (s && !cropSet[s]) {
            cropSet[s] = true;
            cropNames.push(s);
          }
        });
      var res = await callApi('shipAcc_readJaSlip', {
        imageDataUrl: slip.photo,
        mimeType: 'image/jpeg',
        cropNames: cropNames,
        knownSizes: JA_SIZE_ORDER.slice()
      });
      var data = (res && typeof res === 'object') ? res : {};
      var rawCrop = String(data.cropName || '').trim();
      var resolvedCrop = matchJaCropCandidate(rawCrop) || String(slip.cropHint || '').trim();
      slip.cropName = resolvedCrop;
      if (data.shipDate && /^\d{4}-\d{2}-\d{2}$/.test(String(data.shipDate))) {
        slip.shipDate = String(data.shipDate);
      }
      slip.slipNo = String(data.slipNo || '').trim();
      slip.readTotal = (data.total != null && Number.isFinite(Number(data.total))) ? Number(data.total) : null;
      slip.readSubtotals = Array.isArray(data.subtotals) ? data.subtotals : [];
      slip.warnings = Array.isArray(data.warnings) ? data.warnings : [];
      slip.packEdits = {};
      slip.prices = {};
      var aiRows = Array.isArray(data.rows) ? data.rows : [];
      slip.rows = aiRows.map(function (r) {
        return createJaRow({
          grade: String(r.grade || ''),
          size: normalizeJaSize(r.size || ''),
          boxes: r.boxes != null ? String(r.boxes) : '',
          uncertain: !!r.uncertain
        });
      });
      if (!slip.rows.length) {
        slip.rows = [createJaRow()];
        slip.warnings.push('伝票から数値が読み取れませんでした。手動で入力してください。');
      }
      prefillJaPrices(slip, false);
      slip.step = 'confirm';
    } catch (e) {
      toast('読み取りに失敗しました: ' + (e.message || e) + '（手入力で続けられます）', true);
      if (!slip.cropName && slip.cropHint) slip.cropName = String(slip.cropHint).trim();
      if (!slip.rows || !slip.rows.length) slip.rows = [createJaRow()];
      slip.step = 'confirm';
    } finally {
      slip.reading = false;
      renderBody();
    }
  }

  async function handleSaveJaSlip() {
    var slip = state.jaSlip;
    if (!slip) return;
    var crop = String(slip.cropName || '').trim();
    var shipDate = String(slip.shipDate || '').trim();
    var dest = String(slip.destination || '').trim();
    if (!crop) { toast('作物名を入力してください', true); return; }
    if (!shipDate) { toast('出荷日を選択してください', true); return; }
    if (!dest) { toast('出荷先を入力してください', true); return; }

    var draft = computeJaDraft(slip);
    var activeRows = draft.rows.filter(function (r) { return r.boxes > 0; });
    if (!activeRows.length) {
      toast('箱数が1以上の行を1つ以上入力してください', true);
      return;
    }
    for (var i = 0; i < activeRows.length; i++) {
      var ar = activeRows[i];
      if (!ar.size) {
        toast((i + 1) + '行目のサイズを入力してください', true);
        return;
      }
      if (ar.pack == null || ar.pack <= 0) {
        toast('「' + ar.size + '」の入り数を入力してください', true);
        return;
      }
    }
    var hasEmptyPrice = activeRows.some(function (r) { return r.price == null; });
    if (hasEmptyPrice && !confirm('単価未入力の行は0円で記録します。よろしいですか？')) {
      return;
    }

    var master = findJaSizeMaster(crop);
    var sizesToSaveMap = {};
    activeRows.forEach(function (r) {
      var mPack = getJaPackFromMaster(master, r.size);
      if (mPack == null || Math.abs(mPack - r.pack) > 0.0001) {
        sizesToSaveMap[r.size] = r.pack;
      }
    });
    var sizesToSave = Object.keys(sizesToSaveMap).map(function (sz) {
      return { size: sz, packCount: sizesToSaveMap[sz] };
    });

    var pt = findPartnerByName(dest);
    var partnerId = pt ? pt.id : '';
    var jaBaseUsages = resolveLotUsagesForTotal(slip.lotAlloc, draft.totals.totalPieces);
    function scaleJaUsages(pieces) {
      if (!jaBaseUsages.length) return [];
      var pcs = Number(pieces) || 0;
      return jaBaseUsages.map(function (u) {
        return Object.assign({}, u, {
          usedPieces: Math.round(pcs * (Number(u.shareRatio) || 0) * 1000) / 1000
        });
      });
    }
    var salesLines = activeRows.map(function (r) {
      var priceVal = (r.price != null && r.price >= 0) ? r.price : 0;
      var hitId = (r.unitPriceHit && r.unitPriceHit.unitPriceId) ? r.unitPriceHit.unitPriceId : '';
      return {
        unitPriceId: hitId,
        itemName: jaItemName(crop, r.grade, r.size),
        cropName: crop,
        destination: dest,
        partnerId: partnerId,
        unitLabel: '箱',
        unitPrice: priceVal,
        quantity: r.boxes,
        packCount: r.pack,
        totalPieces: r.pieces,
        lotUsages: scaleJaUsages(r.pieces),
        note: '入り数' + fmtQty(r.pack) + ' / ' + fmtQty(r.pieces) + '個',
        saveToMaster: !hitId && priceVal > 0
      };
    });

    state.saving = true;
    renderAll();
    try {
      if (sizesToSave.length) {
        await callApi('shipAcc_saveJaSizeMaster', {
          userName: currentUserName(),
          merge: true,
          item: {
            id: master ? master.id : '',
            cropName: master ? master.cropName : crop,
            sizes: sizesToSave
          }
        });
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                lotUsages: scaleJaUsages(r.pieces),
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      await callApi('shipAcc_recordSalesBatch', {
        saleDate: shipDate,
        slipNo: slip.slipNo,
        destination: dest,
        partnerId: partnerId,
        note: 'JA伝票読取',
        photos: slip.photo ? [slip.photo] : [],
        lines: salesLines,
        userName: currentUserName()
      });

      var updatedUnitIds = {};
      for (var j = 0; j < activeRows.length; j++) {
        var rowItem = activeRows[j];
        var priceVal2 = (rowItem.price != null && rowItem.price >= 0) ? rowItem.price : 0;
        var uHit = rowItem.unitPriceHit && rowItem.unitPriceHit.unitObj;
        if (uHit && uHit.id && priceVal2 > 0 && Math.abs(Number(uHit.unitPrice) - priceVal2) > 0.001 && !updatedUnitIds[uHit.id]) {
          updatedUnitIds[uHit.id] = true;
          try {
            await callApi('shipAcc_saveUnitPrice', {
              userName: currentUserName(),
              item: Object.assign({}, uHit, { unitPrice: priceVal2 })
            });
          } catch (ue) {
            toast('単価マスタの更新に失敗しました: ' + (ue.message || ue), true);
          }
        }
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('売上は記録しましたが、出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      try { localStorage.setItem('shipaccJaSlipDest', dest); } catch (e) {}
      state.ym = shipDate.slice(0, 7);
      slip.result = {
        text: buildJaShareText(slip, draft),
        totals: draft.totals
      };
      slip.step = 'done';
      toast('売上を記録しました（' + yen(draft.totals.totalAmount) + '）');
      await reloadData();
    } catch (e) {
      toast('記録エラー: ' + (e.message || e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  async function handleSaveJaSizeMaster() {
    var jf = state.jaSizeForm;
    if (!jf) return;
    var cropName = String(jf.cropName || '').trim();
    if (!cropName) { toast('作物名を入力してください', true); return; }
    var sizes = [];
    JA_SIZE_ORDER.forEach(function (sz) {
      var n = parseNum(jf.packs && jf.packs[sz]);
      if (n != null && n > 0) {
        sizes.push({ size: sz, packCount: n });
      }
    });
    if (!sizes.length) {
      toast('1つ以上のサイズの入り数を入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveJaSizeMaster', {
        userName: currentUserName(),
        merge: false,
        item: {
          id: jf.id,
          cropName: cropName,
          sizes: sizes,
          note: jf.note,
          createdAt: jf.createdAt
        }
      });
      var wasEdit = !!jf.id;
      resetJaSizeForm();
      toast(wasEdit ? 'JA入り数マスタを更新しました' : 'JA入り数マスタを登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function copyTextToClipboard(text) {
    var str = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).catch(function () {
        return fallbackCopyText(str);
      });
    }
    return fallbackCopyText(str);
  }

  function fallbackCopyText(str) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, str.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('コピーに失敗しました'));
      } catch (e) {
        reject(e);
      }
    });
  }

  function handleImportShipmentsToSales() {
    var sf = state.salesForm;
    var matched = getMatchingShipmentsForSales();
    if (!matched.length) {
      toast('対象の出荷記録が見つかりませんでした', true);
      return;
    }
    if (!String(sf.destination || '').trim()) {
      var uniqDests = {};
      matched.forEach(function (s) { if (s.destination) uniqDests[s.destination] = true; });
      var destKeys = Object.keys(uniqDests);
      if (destKeys.length === 1) {
        sf.destination = destKeys[0];
        var pt = findPartnerByName(destKeys[0]);
        sf.partnerId = pt ? pt.id : '';
      }
    }

    var activeDest = String(sf.destination || '').trim();
    var groups = {};
    matched.forEach(function (s) {
      var k = (s.cropName || '') + '\t' + (s.unitLabel || '個');
      if (!groups[k]) groups[k] = { cropName: s.cropName, unitLabel: s.unitLabel || '個', qtySum: 0, piecesSum: 0, shipmentIds: [], lotWeights: {} };
      groups[k].qtySum += Number(s.quantity) || 0;
      groups[k].piecesSum += Number(s.totalPieces) || 0;
      if (s.id && groups[k].shipmentIds.indexOf(s.id) < 0) groups[k].shipmentIds.push(s.id);
      (s.lotUsages || []).forEach(function (u) {
        if (!u || !u.lotId) return;
        var w = Number(u.usedPieces) || (Number(s.totalPieces || 0) * Number(u.shareRatio || 0));
        if (!(w > 0)) return;
        if (!groups[k].lotWeights[u.lotId]) {
          groups[k].lotWeights[u.lotId] = {
            lotId: u.lotId, fieldName: u.fieldName || '', polyId: u.polyId || '',
            harvestDate: u.harvestDate || '', cropName: u.cropName || s.cropName || '', usedPieces: 0
          };
        }
        groups[k].lotWeights[u.lotId].usedPieces += w;
      });
    });

    var latestPriceByCrop = {};
    (state.sales || []).forEach(function (s) {
      var key = (s.cropName || s.itemName || '').trim();
      if (key && !latestPriceByCrop[key]) {
        latestPriceByCrop[key] = s.unitPrice;
      }
    });

    var matchedCount = 0;
    var customCount = 0;

    sf.customLines = (sf.customLines || []).filter(function (c) {
      return String(c.itemName || '').trim() || String(c.quantity || '').trim();
    });
    if (!sf.lineLots) sf.lineLots = {};

    Object.keys(groups).forEach(function (gk) {
      var g = groups[gk];
      var lotItems = Object.keys(g.lotWeights).map(function (lid) {
        var lw = g.lotWeights[lid];
        return {
          lotId: lw.lotId, fieldName: lw.fieldName, polyId: lw.polyId,
          harvestDate: lw.harvestDate, cropName: lw.cropName,
          usedPieces: String(Math.round(lw.usedPieces * 1000) / 1000), usedContainers: ''
        };
      });
      var lotMeta = {
        shipmentIds: g.shipmentIds.slice(),
        alloc: { mode: lotItems.length > 1 ? 'manual' : 'auto', items: lotItems, showAll: false }
      };
      var candidates = (state.unitPrices || []).filter(function (u) {
        var nameMatch = (u.cropName && u.cropName === g.cropName) || u.itemName === g.cropName;
        if (!nameMatch) return false;
        if (activeDest && u.destination && u.destination !== activeDest) return false;
        return true;
      }).sort(function (a, b) {
        var ad = (activeDest && a.destination === activeDest) ? 0 : 1;
        var bd = (activeDest && b.destination === activeDest) ? 0 : 1;
        if (ad !== bd) return ad - bd;
        var au = a.unitLabel === g.unitLabel ? 0 : 1;
        var bu = b.unitLabel === g.unitLabel ? 0 : 1;
        return au - bu;
      });

      var hit = candidates[0] || null;
      if (hit) {
        var addQty = (hit.unitLabel === '個' && g.unitLabel !== '個') ? g.piecesSum : g.qtySum;
        var curQty = parseNum(sf.quantities[hit.id]) || 0;
        sf.quantities[hit.id] = fmtQty(curQty + addQty);
        sf.lineLots['unit:' + hit.id] = lotMeta;
        matchedCount++;
      } else {
        var hintPrice = latestPriceByCrop[g.cropName];
        var newCustom = createCustomSaleLine({
          itemName: g.cropName,
          cropName: g.cropName,
          unitLabel: '個',
          quantity: fmtQty(g.piecesSum),
          unitPrice: hintPrice != null ? String(hintPrice) : ''
        });
        sf.customLines.push(newCustom);
        sf.lineLots['custom:' + newCustom.uid] = lotMeta;
        customCount++;
      }
    });

    renderBody();
    toast('出荷記録から読み込みました（マスタ ' + matchedCount + '件 / 自由入力 ' + customCount + '件）');
  }

  async function handleSaveSales() {
    var sf = state.salesForm;
    var slip = computeSlipDraft();
    if (!sf.saleDate) {
      toast('販売日を選択してください', true);
      return;
    }
    if (!slip.lines.length) {
      toast('販売個数と単価を1つ以上入力してください', true);
      return;
    }
    var pt = findPartnerByName(sf.destination);
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_recordSalesBatch', {
        saleDate: sf.saleDate,
        slipNo: sf.slipNo,
        destination: sf.destination,
        partnerId: pt ? pt.id : (sf.partnerId || ''),
        note: sf.note,
        photos: sf.photos,
        lines: slip.lines,
        userName: currentUserName()
      });
      var savedDate = sf.saleDate;
      resetSalesForm(true);
      state.salesForm.saleDate = savedDate;
      state.ym = savedDate.slice(0, 7);
      state.accView = 'list';
      toast('売上を記録しました（' + yen(slip.total) + '）');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function updateJaSlipTotalsDom() {
    if (!state.jaSlip) return;
    var draft = computeJaDraft(state.jaSlip);
    draft.rows.forEach(function (r) {
      var pcsEl = document.querySelector('[data-ja-row-pcs="' + r.uid + '"]');
      if (pcsEl) pcsEl.textContent = r.pieces > 0 ? (fmtQty(r.pieces) + '個') : '—';
      var subEl = document.querySelector('[data-ja-row-sub="' + r.uid + '"]');
      if (subEl) subEl.textContent = r.sub > 0 ? yen(r.sub) : '—';
    });
    var bEl = document.getElementById('shipaccJaTotalBoxes');
    var pEl = document.getElementById('shipaccJaTotalPieces');
    var aEl = document.getElementById('shipaccJaTotalAmount');
    if (bEl) bEl.textContent = fmtQty(draft.totals.totalBoxes);
    if (pEl) pEl.textContent = fmtQty(draft.totals.totalPieces);
    if (aEl) aEl.textContent = yen(draft.totals.totalAmount);
  }

  async function handleJaSlipPhoto(file) {
    if (!file) return;
    if (!state.jaSlip) resetJaSlip();
    try {
      var raw = await blobToDataUrl(file);
      var scaled = await downscaleDataUrl(raw, 2000);
      state.jaSlip.photo = scaled;
      await runJaSlipRead();
    } catch (e) {
      toast('画像の読み込みに失敗しました: ' + (e.message || e), true);
    }
  }

  async function runJaSlipRead() {
    var slip = state.jaSlip;
    if (!slip || !slip.photo) return;
    slip.reading = true;
    renderBody();
    try {
      var cropSet = {};
      var cropNames = [];
      allCropCandidates().concat((state.jaSizeMasters || []).map(function (m) { return m.cropName; }))
        .forEach(function (c) {
          var s = String(c || '').trim();
          if (s && !cropSet[s]) {
            cropSet[s] = true;
            cropNames.push(s);
          }
        });
      var res = await callApi('shipAcc_readJaSlip', {
        imageDataUrl: slip.photo,
        mimeType: 'image/jpeg',
        cropNames: cropNames,
        knownSizes: JA_SIZE_ORDER.slice()
      });
      var data = (res && typeof res === 'object') ? res : {};
      var rawCrop = String(data.cropName || '').trim();
      var resolvedCrop = matchJaCropCandidate(rawCrop) || String(slip.cropHint || '').trim();
      slip.cropName = resolvedCrop;
      if (data.shipDate && /^\d{4}-\d{2}-\d{2}$/.test(String(data.shipDate))) {
        slip.shipDate = String(data.shipDate);
      }
      slip.slipNo = String(data.slipNo || '').trim();
      slip.readTotal = (data.total != null && Number.isFinite(Number(data.total))) ? Number(data.total) : null;
      slip.readSubtotals = Array.isArray(data.subtotals) ? data.subtotals : [];
      slip.warnings = Array.isArray(data.warnings) ? data.warnings : [];
      slip.packEdits = {};
      slip.prices = {};
      var aiRows = Array.isArray(data.rows) ? data.rows : [];
      slip.rows = aiRows.map(function (r) {
        return createJaRow({
          grade: String(r.grade || ''),
          size: normalizeJaSize(r.size || ''),
          boxes: r.boxes != null ? String(r.boxes) : '',
          uncertain: !!r.uncertain
        });
      });
      if (!slip.rows.length) {
        slip.rows = [createJaRow()];
        slip.warnings.push('伝票から数値が読み取れませんでした。手動で入力してください。');
      }
      prefillJaPrices(slip, false);
      slip.step = 'confirm';
    } catch (e) {
      toast('読み取りに失敗しました: ' + (e.message || e) + '（手入力で続けられます）', true);
      if (!slip.cropName && slip.cropHint) slip.cropName = String(slip.cropHint).trim();
      if (!slip.rows || !slip.rows.length) slip.rows = [createJaRow()];
      slip.step = 'confirm';
    } finally {
      slip.reading = false;
      renderBody();
    }
  }

  async function handleSaveJaSlip() {
    var slip = state.jaSlip;
    if (!slip) return;
    var crop = String(slip.cropName || '').trim();
    var shipDate = String(slip.shipDate || '').trim();
    var dest = String(slip.destination || '').trim();
    if (!crop) { toast('作物名を入力してください', true); return; }
    if (!shipDate) { toast('出荷日を選択してください', true); return; }
    if (!dest) { toast('出荷先を入力してください', true); return; }

    var draft = computeJaDraft(slip);
    var activeRows = draft.rows.filter(function (r) { return r.boxes > 0; });
    if (!activeRows.length) {
      toast('箱数が1以上の行を1つ以上入力してください', true);
      return;
    }
    for (var i = 0; i < activeRows.length; i++) {
      var ar = activeRows[i];
      if (!ar.size) {
        toast((i + 1) + '行目のサイズを入力してください', true);
        return;
      }
      if (ar.pack == null || ar.pack <= 0) {
        toast('「' + ar.size + '」の入り数を入力してください', true);
        return;
      }
    }
    var hasEmptyPrice = activeRows.some(function (r) { return r.price == null; });
    if (hasEmptyPrice && !confirm('単価未入力の行は0円で記録します。よろしいですか？')) {
      return;
    }

    var master = findJaSizeMaster(crop);
    var sizesToSaveMap = {};
    activeRows.forEach(function (r) {
      var mPack = getJaPackFromMaster(master, r.size);
      if (mPack == null || Math.abs(mPack - r.pack) > 0.0001) {
        sizesToSaveMap[r.size] = r.pack;
      }
    });
    var sizesToSave = Object.keys(sizesToSaveMap).map(function (sz) {
      return { size: sz, packCount: sizesToSaveMap[sz] };
    });

    var pt = findPartnerByName(dest);
    var partnerId = pt ? pt.id : '';
    var jaBaseUsages = resolveLotUsagesForTotal(slip.lotAlloc, draft.totals.totalPieces);
    function scaleJaUsages(pieces) {
      if (!jaBaseUsages.length) return [];
      var pcs = Number(pieces) || 0;
      return jaBaseUsages.map(function (u) {
        return Object.assign({}, u, {
          usedPieces: Math.round(pcs * (Number(u.shareRatio) || 0) * 1000) / 1000
        });
      });
    }
    var salesLines = activeRows.map(function (r) {
      var priceVal = (r.price != null && r.price >= 0) ? r.price : 0;
      var hitId = (r.unitPriceHit && r.unitPriceHit.unitPriceId) ? r.unitPriceHit.unitPriceId : '';
      return {
        unitPriceId: hitId,
        itemName: jaItemName(crop, r.grade, r.size),
        cropName: crop,
        destination: dest,
        partnerId: partnerId,
        unitLabel: '箱',
        unitPrice: priceVal,
        quantity: r.boxes,
        packCount: r.pack,
        totalPieces: r.pieces,
        lotUsages: scaleJaUsages(r.pieces),
        note: '入り数' + fmtQty(r.pack) + ' / ' + fmtQty(r.pieces) + '個',
        saveToMaster: !hitId && priceVal > 0
      };
    });

    state.saving = true;
    renderAll();
    try {
      if (sizesToSave.length) {
        await callApi('shipAcc_saveJaSizeMaster', {
          userName: currentUserName(),
          merge: true,
          item: {
            id: master ? master.id : '',
            cropName: master ? master.cropName : crop,
            sizes: sizesToSave
          }
        });
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                lotUsages: scaleJaUsages(r.pieces),
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      await callApi('shipAcc_recordSalesBatch', {
        saleDate: shipDate,
        slipNo: slip.slipNo,
        destination: dest,
        partnerId: partnerId,
        note: 'JA伝票読取',
        photos: slip.photo ? [slip.photo] : [],
        lines: salesLines,
        userName: currentUserName()
      });

      var updatedUnitIds = {};
      for (var j = 0; j < activeRows.length; j++) {
        var rowItem = activeRows[j];
        var priceVal2 = (rowItem.price != null && rowItem.price >= 0) ? rowItem.price : 0;
        var uHit = rowItem.unitPriceHit && rowItem.unitPriceHit.unitObj;
        if (uHit && uHit.id && priceVal2 > 0 && Math.abs(Number(uHit.unitPrice) - priceVal2) > 0.001 && !updatedUnitIds[uHit.id]) {
          updatedUnitIds[uHit.id] = true;
          try {
            await callApi('shipAcc_saveUnitPrice', {
              userName: currentUserName(),
              item: Object.assign({}, uHit, { unitPrice: priceVal2 })
            });
          } catch (ue) {
            toast('単価マスタの更新に失敗しました: ' + (ue.message || ue), true);
          }
        }
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('売上は記録しましたが、出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      try { localStorage.setItem('shipaccJaSlipDest', dest); } catch (e) {}
      state.ym = shipDate.slice(0, 7);
      slip.result = {
        text: buildJaShareText(slip, draft),
        totals: draft.totals
      };
      slip.step = 'done';
      toast('売上を記録しました（' + yen(draft.totals.totalAmount) + '）');
      await reloadData();
    } catch (e) {
      toast('記録エラー: ' + (e.message || e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  async function handleSaveJaSizeMaster() {
    var jf = state.jaSizeForm;
    if (!jf) return;
    var cropName = String(jf.cropName || '').trim();
    if (!cropName) { toast('作物名を入力してください', true); return; }
    var sizes = [];
    JA_SIZE_ORDER.forEach(function (sz) {
      var n = parseNum(jf.packs && jf.packs[sz]);
      if (n != null && n > 0) {
        sizes.push({ size: sz, packCount: n });
      }
    });
    if (!sizes.length) {
      toast('1つ以上のサイズの入り数を入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveJaSizeMaster', {
        userName: currentUserName(),
        merge: false,
        item: {
          id: jf.id,
          cropName: cropName,
          sizes: sizes,
          note: jf.note,
          createdAt: jf.createdAt
        }
      });
      var wasEdit = !!jf.id;
      resetJaSizeForm();
      toast(wasEdit ? 'JA入り数マスタを更新しました' : 'JA入り数マスタを登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function copyTextToClipboard(text) {
    var str = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).catch(function () {
        return fallbackCopyText(str);
      });
    }
    return fallbackCopyText(str);
  }

  function fallbackCopyText(str) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, str.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('コピーに失敗しました'));
      } catch (e) {
        reject(e);
      }
    });
  }

  async function handleSaveExpense() {
    var ef = state.expenseForm;
    var amt = parseNum(ef.amount);
    if (!ef.expenseDate) {
      toast('支払日を選択してください', true);
      return;
    }
    if (amt == null || amt < 0) {
      toast('金額を正しく入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveExpense', {
        userName: currentUserName(),
        photos: ef.photos,
        expense: {
          id: ef.id,
          settingKey: ef.settingKey,
          expenseDate: ef.expenseDate,
          expenseKind: ef.expenseKind || 'receipt',
          category: ef.category,
          vendorName: ef.vendorName,
          title: ef.title,
          amount: amt,
          note: ef.note
        }
      });
      var savedDate = ef.expenseDate;
      var wasEdit = !!ef.id;
      resetExpenseForm();
      state.expenseForm.expenseDate = savedDate;
      state.ym = savedDate.slice(0, 7);
      state.accView = 'list';
      toast(wasEdit ? '経費を更新しました' : '経費を記録しました（' + yen(amt) + '）');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function updateJaSlipTotalsDom() {
    if (!state.jaSlip) return;
    var draft = computeJaDraft(state.jaSlip);
    draft.rows.forEach(function (r) {
      var pcsEl = document.querySelector('[data-ja-row-pcs="' + r.uid + '"]');
      if (pcsEl) pcsEl.textContent = r.pieces > 0 ? (fmtQty(r.pieces) + '個') : '—';
      var subEl = document.querySelector('[data-ja-row-sub="' + r.uid + '"]');
      if (subEl) subEl.textContent = r.sub > 0 ? yen(r.sub) : '—';
    });
    var bEl = document.getElementById('shipaccJaTotalBoxes');
    var pEl = document.getElementById('shipaccJaTotalPieces');
    var aEl = document.getElementById('shipaccJaTotalAmount');
    if (bEl) bEl.textContent = fmtQty(draft.totals.totalBoxes);
    if (pEl) pEl.textContent = fmtQty(draft.totals.totalPieces);
    if (aEl) aEl.textContent = yen(draft.totals.totalAmount);
  }

  async function handleJaSlipPhoto(file) {
    if (!file) return;
    if (!state.jaSlip) resetJaSlip();
    try {
      var raw = await blobToDataUrl(file);
      var scaled = await downscaleDataUrl(raw, 2000);
      state.jaSlip.photo = scaled;
      await runJaSlipRead();
    } catch (e) {
      toast('画像の読み込みに失敗しました: ' + (e.message || e), true);
    }
  }

  async function runJaSlipRead() {
    var slip = state.jaSlip;
    if (!slip || !slip.photo) return;
    slip.reading = true;
    renderBody();
    try {
      var cropSet = {};
      var cropNames = [];
      allCropCandidates().concat((state.jaSizeMasters || []).map(function (m) { return m.cropName; }))
        .forEach(function (c) {
          var s = String(c || '').trim();
          if (s && !cropSet[s]) {
            cropSet[s] = true;
            cropNames.push(s);
          }
        });
      var res = await callApi('shipAcc_readJaSlip', {
        imageDataUrl: slip.photo,
        mimeType: 'image/jpeg',
        cropNames: cropNames,
        knownSizes: JA_SIZE_ORDER.slice()
      });
      var data = (res && typeof res === 'object') ? res : {};
      var rawCrop = String(data.cropName || '').trim();
      var resolvedCrop = matchJaCropCandidate(rawCrop) || String(slip.cropHint || '').trim();
      slip.cropName = resolvedCrop;
      if (data.shipDate && /^\d{4}-\d{2}-\d{2}$/.test(String(data.shipDate))) {
        slip.shipDate = String(data.shipDate);
      }
      slip.slipNo = String(data.slipNo || '').trim();
      slip.readTotal = (data.total != null && Number.isFinite(Number(data.total))) ? Number(data.total) : null;
      slip.readSubtotals = Array.isArray(data.subtotals) ? data.subtotals : [];
      slip.warnings = Array.isArray(data.warnings) ? data.warnings : [];
      slip.packEdits = {};
      slip.prices = {};
      var aiRows = Array.isArray(data.rows) ? data.rows : [];
      slip.rows = aiRows.map(function (r) {
        return createJaRow({
          grade: String(r.grade || ''),
          size: normalizeJaSize(r.size || ''),
          boxes: r.boxes != null ? String(r.boxes) : '',
          uncertain: !!r.uncertain
        });
      });
      if (!slip.rows.length) {
        slip.rows = [createJaRow()];
        slip.warnings.push('伝票から数値が読み取れませんでした。手動で入力してください。');
      }
      prefillJaPrices(slip, false);
      slip.step = 'confirm';
    } catch (e) {
      toast('読み取りに失敗しました: ' + (e.message || e) + '（手入力で続けられます）', true);
      if (!slip.cropName && slip.cropHint) slip.cropName = String(slip.cropHint).trim();
      if (!slip.rows || !slip.rows.length) slip.rows = [createJaRow()];
      slip.step = 'confirm';
    } finally {
      slip.reading = false;
      renderBody();
    }
  }

  async function handleSaveJaSlip() {
    var slip = state.jaSlip;
    if (!slip) return;
    var crop = String(slip.cropName || '').trim();
    var shipDate = String(slip.shipDate || '').trim();
    var dest = String(slip.destination || '').trim();
    if (!crop) { toast('作物名を入力してください', true); return; }
    if (!shipDate) { toast('出荷日を選択してください', true); return; }
    if (!dest) { toast('出荷先を入力してください', true); return; }

    var draft = computeJaDraft(slip);
    var activeRows = draft.rows.filter(function (r) { return r.boxes > 0; });
    if (!activeRows.length) {
      toast('箱数が1以上の行を1つ以上入力してください', true);
      return;
    }
    for (var i = 0; i < activeRows.length; i++) {
      var ar = activeRows[i];
      if (!ar.size) {
        toast((i + 1) + '行目のサイズを入力してください', true);
        return;
      }
      if (ar.pack == null || ar.pack <= 0) {
        toast('「' + ar.size + '」の入り数を入力してください', true);
        return;
      }
    }
    var hasEmptyPrice = activeRows.some(function (r) { return r.price == null; });
    if (hasEmptyPrice && !confirm('単価未入力の行は0円で記録します。よろしいですか？')) {
      return;
    }

    var master = findJaSizeMaster(crop);
    var sizesToSaveMap = {};
    activeRows.forEach(function (r) {
      var mPack = getJaPackFromMaster(master, r.size);
      if (mPack == null || Math.abs(mPack - r.pack) > 0.0001) {
        sizesToSaveMap[r.size] = r.pack;
      }
    });
    var sizesToSave = Object.keys(sizesToSaveMap).map(function (sz) {
      return { size: sz, packCount: sizesToSaveMap[sz] };
    });

    var pt = findPartnerByName(dest);
    var partnerId = pt ? pt.id : '';
    var jaBaseUsages = resolveLotUsagesForTotal(slip.lotAlloc, draft.totals.totalPieces);
    function scaleJaUsages(pieces) {
      if (!jaBaseUsages.length) return [];
      var pcs = Number(pieces) || 0;
      return jaBaseUsages.map(function (u) {
        return Object.assign({}, u, {
          usedPieces: Math.round(pcs * (Number(u.shareRatio) || 0) * 1000) / 1000
        });
      });
    }
    var salesLines = activeRows.map(function (r) {
      var priceVal = (r.price != null && r.price >= 0) ? r.price : 0;
      var hitId = (r.unitPriceHit && r.unitPriceHit.unitPriceId) ? r.unitPriceHit.unitPriceId : '';
      return {
        unitPriceId: hitId,
        itemName: jaItemName(crop, r.grade, r.size),
        cropName: crop,
        destination: dest,
        partnerId: partnerId,
        unitLabel: '箱',
        unitPrice: priceVal,
        quantity: r.boxes,
        packCount: r.pack,
        totalPieces: r.pieces,
        lotUsages: scaleJaUsages(r.pieces),
        note: '入り数' + fmtQty(r.pack) + ' / ' + fmtQty(r.pieces) + '個',
        saveToMaster: !hitId && priceVal > 0
      };
    });

    state.saving = true;
    renderAll();
    try {
      if (sizesToSave.length) {
        await callApi('shipAcc_saveJaSizeMaster', {
          userName: currentUserName(),
          merge: true,
          item: {
            id: master ? master.id : '',
            cropName: master ? master.cropName : crop,
            sizes: sizesToSave
          }
        });
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                lotUsages: scaleJaUsages(r.pieces),
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      await callApi('shipAcc_recordSalesBatch', {
        saleDate: shipDate,
        slipNo: slip.slipNo,
        destination: dest,
        partnerId: partnerId,
        note: 'JA伝票読取',
        photos: slip.photo ? [slip.photo] : [],
        lines: salesLines,
        userName: currentUserName()
      });

      var updatedUnitIds = {};
      for (var j = 0; j < activeRows.length; j++) {
        var rowItem = activeRows[j];
        var priceVal2 = (rowItem.price != null && rowItem.price >= 0) ? rowItem.price : 0;
        var uHit = rowItem.unitPriceHit && rowItem.unitPriceHit.unitObj;
        if (uHit && uHit.id && priceVal2 > 0 && Math.abs(Number(uHit.unitPrice) - priceVal2) > 0.001 && !updatedUnitIds[uHit.id]) {
          updatedUnitIds[uHit.id] = true;
          try {
            await callApi('shipAcc_saveUnitPrice', {
              userName: currentUserName(),
              item: Object.assign({}, uHit, { unitPrice: priceVal2 })
            });
          } catch (ue) {
            toast('単価マスタの更新に失敗しました: ' + (ue.message || ue), true);
          }
        }
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('売上は記録しましたが、出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      try { localStorage.setItem('shipaccJaSlipDest', dest); } catch (e) {}
      state.ym = shipDate.slice(0, 7);
      slip.result = {
        text: buildJaShareText(slip, draft),
        totals: draft.totals
      };
      slip.step = 'done';
      toast('売上を記録しました（' + yen(draft.totals.totalAmount) + '）');
      await reloadData();
    } catch (e) {
      toast('記録エラー: ' + (e.message || e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  async function handleSaveJaSizeMaster() {
    var jf = state.jaSizeForm;
    if (!jf) return;
    var cropName = String(jf.cropName || '').trim();
    if (!cropName) { toast('作物名を入力してください', true); return; }
    var sizes = [];
    JA_SIZE_ORDER.forEach(function (sz) {
      var n = parseNum(jf.packs && jf.packs[sz]);
      if (n != null && n > 0) {
        sizes.push({ size: sz, packCount: n });
      }
    });
    if (!sizes.length) {
      toast('1つ以上のサイズの入り数を入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveJaSizeMaster', {
        userName: currentUserName(),
        merge: false,
        item: {
          id: jf.id,
          cropName: cropName,
          sizes: sizes,
          note: jf.note,
          createdAt: jf.createdAt
        }
      });
      var wasEdit = !!jf.id;
      resetJaSizeForm();
      toast(wasEdit ? 'JA入り数マスタを更新しました' : 'JA入り数マスタを登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function copyTextToClipboard(text) {
    var str = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).catch(function () {
        return fallbackCopyText(str);
      });
    }
    return fallbackCopyText(str);
  }

  function fallbackCopyText(str) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, str.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('コピーに失敗しました'));
      } catch (e) {
        reject(e);
      }
    });
  }

  async function handleSaveLaborBatch() {
    var lf = state.laborForm;
    var draft = computeLaborDraft();
    if (!lf.expenseDate) {
      toast('対象日を選択してください', true);
      return;
    }
    if (!draft.entries.length) {
      toast('月給と日数が設定されたメンバーを1名以上選択してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_recordLaborBatch', {
        expenseDate: lf.expenseDate,
        note: lf.note,
        entries: draft.entries,
        userName: currentUserName()
      });
      var savedDate = lf.expenseDate;
      state.ym = savedDate.slice(0, 7);
      state.accView = 'list';
      toast('人件費を記録しました（' + draft.entries.length + '名 / ' + yen(draft.total) + '）');
      await reloadData();
      state.laborForm.expenseDate = savedDate;
      renderBody();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function updateJaSlipTotalsDom() {
    if (!state.jaSlip) return;
    var draft = computeJaDraft(state.jaSlip);
    draft.rows.forEach(function (r) {
      var pcsEl = document.querySelector('[data-ja-row-pcs="' + r.uid + '"]');
      if (pcsEl) pcsEl.textContent = r.pieces > 0 ? (fmtQty(r.pieces) + '個') : '—';
      var subEl = document.querySelector('[data-ja-row-sub="' + r.uid + '"]');
      if (subEl) subEl.textContent = r.sub > 0 ? yen(r.sub) : '—';
    });
    var bEl = document.getElementById('shipaccJaTotalBoxes');
    var pEl = document.getElementById('shipaccJaTotalPieces');
    var aEl = document.getElementById('shipaccJaTotalAmount');
    if (bEl) bEl.textContent = fmtQty(draft.totals.totalBoxes);
    if (pEl) pEl.textContent = fmtQty(draft.totals.totalPieces);
    if (aEl) aEl.textContent = yen(draft.totals.totalAmount);
  }

  async function handleJaSlipPhoto(file) {
    if (!file) return;
    if (!state.jaSlip) resetJaSlip();
    try {
      var raw = await blobToDataUrl(file);
      var scaled = await downscaleDataUrl(raw, 2000);
      state.jaSlip.photo = scaled;
      await runJaSlipRead();
    } catch (e) {
      toast('画像の読み込みに失敗しました: ' + (e.message || e), true);
    }
  }

  async function runJaSlipRead() {
    var slip = state.jaSlip;
    if (!slip || !slip.photo) return;
    slip.reading = true;
    renderBody();
    try {
      var cropSet = {};
      var cropNames = [];
      allCropCandidates().concat((state.jaSizeMasters || []).map(function (m) { return m.cropName; }))
        .forEach(function (c) {
          var s = String(c || '').trim();
          if (s && !cropSet[s]) {
            cropSet[s] = true;
            cropNames.push(s);
          }
        });
      var res = await callApi('shipAcc_readJaSlip', {
        imageDataUrl: slip.photo,
        mimeType: 'image/jpeg',
        cropNames: cropNames,
        knownSizes: JA_SIZE_ORDER.slice()
      });
      var data = (res && typeof res === 'object') ? res : {};
      var rawCrop = String(data.cropName || '').trim();
      var resolvedCrop = matchJaCropCandidate(rawCrop) || String(slip.cropHint || '').trim();
      slip.cropName = resolvedCrop;
      if (data.shipDate && /^\d{4}-\d{2}-\d{2}$/.test(String(data.shipDate))) {
        slip.shipDate = String(data.shipDate);
      }
      slip.slipNo = String(data.slipNo || '').trim();
      slip.readTotal = (data.total != null && Number.isFinite(Number(data.total))) ? Number(data.total) : null;
      slip.readSubtotals = Array.isArray(data.subtotals) ? data.subtotals : [];
      slip.warnings = Array.isArray(data.warnings) ? data.warnings : [];
      slip.packEdits = {};
      slip.prices = {};
      var aiRows = Array.isArray(data.rows) ? data.rows : [];
      slip.rows = aiRows.map(function (r) {
        return createJaRow({
          grade: String(r.grade || ''),
          size: normalizeJaSize(r.size || ''),
          boxes: r.boxes != null ? String(r.boxes) : '',
          uncertain: !!r.uncertain
        });
      });
      if (!slip.rows.length) {
        slip.rows = [createJaRow()];
        slip.warnings.push('伝票から数値が読み取れませんでした。手動で入力してください。');
      }
      prefillJaPrices(slip, false);
      slip.step = 'confirm';
    } catch (e) {
      toast('読み取りに失敗しました: ' + (e.message || e) + '（手入力で続けられます）', true);
      if (!slip.cropName && slip.cropHint) slip.cropName = String(slip.cropHint).trim();
      if (!slip.rows || !slip.rows.length) slip.rows = [createJaRow()];
      slip.step = 'confirm';
    } finally {
      slip.reading = false;
      renderBody();
    }
  }

  async function handleSaveJaSlip() {
    var slip = state.jaSlip;
    if (!slip) return;
    var crop = String(slip.cropName || '').trim();
    var shipDate = String(slip.shipDate || '').trim();
    var dest = String(slip.destination || '').trim();
    if (!crop) { toast('作物名を入力してください', true); return; }
    if (!shipDate) { toast('出荷日を選択してください', true); return; }
    if (!dest) { toast('出荷先を入力してください', true); return; }

    var draft = computeJaDraft(slip);
    var activeRows = draft.rows.filter(function (r) { return r.boxes > 0; });
    if (!activeRows.length) {
      toast('箱数が1以上の行を1つ以上入力してください', true);
      return;
    }
    for (var i = 0; i < activeRows.length; i++) {
      var ar = activeRows[i];
      if (!ar.size) {
        toast((i + 1) + '行目のサイズを入力してください', true);
        return;
      }
      if (ar.pack == null || ar.pack <= 0) {
        toast('「' + ar.size + '」の入り数を入力してください', true);
        return;
      }
    }
    var hasEmptyPrice = activeRows.some(function (r) { return r.price == null; });
    if (hasEmptyPrice && !confirm('単価未入力の行は0円で記録します。よろしいですか？')) {
      return;
    }

    var master = findJaSizeMaster(crop);
    var sizesToSaveMap = {};
    activeRows.forEach(function (r) {
      var mPack = getJaPackFromMaster(master, r.size);
      if (mPack == null || Math.abs(mPack - r.pack) > 0.0001) {
        sizesToSaveMap[r.size] = r.pack;
      }
    });
    var sizesToSave = Object.keys(sizesToSaveMap).map(function (sz) {
      return { size: sz, packCount: sizesToSaveMap[sz] };
    });

    var pt = findPartnerByName(dest);
    var partnerId = pt ? pt.id : '';
    var jaBaseUsages = resolveLotUsagesForTotal(slip.lotAlloc, draft.totals.totalPieces);
    function scaleJaUsages(pieces) {
      if (!jaBaseUsages.length) return [];
      var pcs = Number(pieces) || 0;
      return jaBaseUsages.map(function (u) {
        return Object.assign({}, u, {
          usedPieces: Math.round(pcs * (Number(u.shareRatio) || 0) * 1000) / 1000
        });
      });
    }
    var salesLines = activeRows.map(function (r) {
      var priceVal = (r.price != null && r.price >= 0) ? r.price : 0;
      var hitId = (r.unitPriceHit && r.unitPriceHit.unitPriceId) ? r.unitPriceHit.unitPriceId : '';
      return {
        unitPriceId: hitId,
        itemName: jaItemName(crop, r.grade, r.size),
        cropName: crop,
        destination: dest,
        partnerId: partnerId,
        unitLabel: '箱',
        unitPrice: priceVal,
        quantity: r.boxes,
        packCount: r.pack,
        totalPieces: r.pieces,
        lotUsages: scaleJaUsages(r.pieces),
        note: '入り数' + fmtQty(r.pack) + ' / ' + fmtQty(r.pieces) + '個',
        saveToMaster: !hitId && priceVal > 0
      };
    });

    state.saving = true;
    renderAll();
    try {
      if (sizesToSave.length) {
        await callApi('shipAcc_saveJaSizeMaster', {
          userName: currentUserName(),
          merge: true,
          item: {
            id: master ? master.id : '',
            cropName: master ? master.cropName : crop,
            sizes: sizesToSave
          }
        });
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                lotUsages: scaleJaUsages(r.pieces),
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      await callApi('shipAcc_recordSalesBatch', {
        saleDate: shipDate,
        slipNo: slip.slipNo,
        destination: dest,
        partnerId: partnerId,
        note: 'JA伝票読取',
        photos: slip.photo ? [slip.photo] : [],
        lines: salesLines,
        userName: currentUserName()
      });

      var updatedUnitIds = {};
      for (var j = 0; j < activeRows.length; j++) {
        var rowItem = activeRows[j];
        var priceVal2 = (rowItem.price != null && rowItem.price >= 0) ? rowItem.price : 0;
        var uHit = rowItem.unitPriceHit && rowItem.unitPriceHit.unitObj;
        if (uHit && uHit.id && priceVal2 > 0 && Math.abs(Number(uHit.unitPrice) - priceVal2) > 0.001 && !updatedUnitIds[uHit.id]) {
          updatedUnitIds[uHit.id] = true;
          try {
            await callApi('shipAcc_saveUnitPrice', {
              userName: currentUserName(),
              item: Object.assign({}, uHit, { unitPrice: priceVal2 })
            });
          } catch (ue) {
            toast('単価マスタの更新に失敗しました: ' + (ue.message || ue), true);
          }
        }
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('売上は記録しましたが、出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      try { localStorage.setItem('shipaccJaSlipDest', dest); } catch (e) {}
      state.ym = shipDate.slice(0, 7);
      slip.result = {
        text: buildJaShareText(slip, draft),
        totals: draft.totals
      };
      slip.step = 'done';
      toast('売上を記録しました（' + yen(draft.totals.totalAmount) + '）');
      await reloadData();
    } catch (e) {
      toast('記録エラー: ' + (e.message || e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  async function handleSaveJaSizeMaster() {
    var jf = state.jaSizeForm;
    if (!jf) return;
    var cropName = String(jf.cropName || '').trim();
    if (!cropName) { toast('作物名を入力してください', true); return; }
    var sizes = [];
    JA_SIZE_ORDER.forEach(function (sz) {
      var n = parseNum(jf.packs && jf.packs[sz]);
      if (n != null && n > 0) {
        sizes.push({ size: sz, packCount: n });
      }
    });
    if (!sizes.length) {
      toast('1つ以上のサイズの入り数を入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveJaSizeMaster', {
        userName: currentUserName(),
        merge: false,
        item: {
          id: jf.id,
          cropName: cropName,
          sizes: sizes,
          note: jf.note,
          createdAt: jf.createdAt
        }
      });
      var wasEdit = !!jf.id;
      resetJaSizeForm();
      toast(wasEdit ? 'JA入り数マスタを更新しました' : 'JA入り数マスタを登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function copyTextToClipboard(text) {
    var str = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).catch(function () {
        return fallbackCopyText(str);
      });
    }
    return fallbackCopyText(str);
  }

  function fallbackCopyText(str) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, str.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('コピーに失敗しました'));
      } catch (e) {
        reject(e);
      }
    });
  }

  async function handleSaveSalaries() {
    var lf = state.laborForm;
    var list = Object.keys(lf.salaryDraft).map(function (rk) {
      var sd = lf.salaryDraft[rk];
      return {
        id: sd.id,
        memberId: sd.memberId,
        memberName: sd.memberName,
        monthlySalary: parseNum(sd.monthlySalary) || 0,
        note: sd.note || ''
      };
    });
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveMemberSalaries', {
        salaries: list,
        userName: currentUserName()
      });
      toast('メンバー月給設定を保存しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function updateJaSlipTotalsDom() {
    if (!state.jaSlip) return;
    var draft = computeJaDraft(state.jaSlip);
    draft.rows.forEach(function (r) {
      var pcsEl = document.querySelector('[data-ja-row-pcs="' + r.uid + '"]');
      if (pcsEl) pcsEl.textContent = r.pieces > 0 ? (fmtQty(r.pieces) + '個') : '—';
      var subEl = document.querySelector('[data-ja-row-sub="' + r.uid + '"]');
      if (subEl) subEl.textContent = r.sub > 0 ? yen(r.sub) : '—';
    });
    var bEl = document.getElementById('shipaccJaTotalBoxes');
    var pEl = document.getElementById('shipaccJaTotalPieces');
    var aEl = document.getElementById('shipaccJaTotalAmount');
    if (bEl) bEl.textContent = fmtQty(draft.totals.totalBoxes);
    if (pEl) pEl.textContent = fmtQty(draft.totals.totalPieces);
    if (aEl) aEl.textContent = yen(draft.totals.totalAmount);
  }

  async function handleJaSlipPhoto(file) {
    if (!file) return;
    if (!state.jaSlip) resetJaSlip();
    try {
      var raw = await blobToDataUrl(file);
      var scaled = await downscaleDataUrl(raw, 2000);
      state.jaSlip.photo = scaled;
      await runJaSlipRead();
    } catch (e) {
      toast('画像の読み込みに失敗しました: ' + (e.message || e), true);
    }
  }

  async function runJaSlipRead() {
    var slip = state.jaSlip;
    if (!slip || !slip.photo) return;
    slip.reading = true;
    renderBody();
    try {
      var cropSet = {};
      var cropNames = [];
      allCropCandidates().concat((state.jaSizeMasters || []).map(function (m) { return m.cropName; }))
        .forEach(function (c) {
          var s = String(c || '').trim();
          if (s && !cropSet[s]) {
            cropSet[s] = true;
            cropNames.push(s);
          }
        });
      var res = await callApi('shipAcc_readJaSlip', {
        imageDataUrl: slip.photo,
        mimeType: 'image/jpeg',
        cropNames: cropNames,
        knownSizes: JA_SIZE_ORDER.slice()
      });
      var data = (res && typeof res === 'object') ? res : {};
      var rawCrop = String(data.cropName || '').trim();
      var resolvedCrop = matchJaCropCandidate(rawCrop) || String(slip.cropHint || '').trim();
      slip.cropName = resolvedCrop;
      if (data.shipDate && /^\d{4}-\d{2}-\d{2}$/.test(String(data.shipDate))) {
        slip.shipDate = String(data.shipDate);
      }
      slip.slipNo = String(data.slipNo || '').trim();
      slip.readTotal = (data.total != null && Number.isFinite(Number(data.total))) ? Number(data.total) : null;
      slip.readSubtotals = Array.isArray(data.subtotals) ? data.subtotals : [];
      slip.warnings = Array.isArray(data.warnings) ? data.warnings : [];
      slip.packEdits = {};
      slip.prices = {};
      var aiRows = Array.isArray(data.rows) ? data.rows : [];
      slip.rows = aiRows.map(function (r) {
        return createJaRow({
          grade: String(r.grade || ''),
          size: normalizeJaSize(r.size || ''),
          boxes: r.boxes != null ? String(r.boxes) : '',
          uncertain: !!r.uncertain
        });
      });
      if (!slip.rows.length) {
        slip.rows = [createJaRow()];
        slip.warnings.push('伝票から数値が読み取れませんでした。手動で入力してください。');
      }
      prefillJaPrices(slip, false);
      slip.step = 'confirm';
    } catch (e) {
      toast('読み取りに失敗しました: ' + (e.message || e) + '（手入力で続けられます）', true);
      if (!slip.cropName && slip.cropHint) slip.cropName = String(slip.cropHint).trim();
      if (!slip.rows || !slip.rows.length) slip.rows = [createJaRow()];
      slip.step = 'confirm';
    } finally {
      slip.reading = false;
      renderBody();
    }
  }

  async function handleSaveJaSlip() {
    var slip = state.jaSlip;
    if (!slip) return;
    var crop = String(slip.cropName || '').trim();
    var shipDate = String(slip.shipDate || '').trim();
    var dest = String(slip.destination || '').trim();
    if (!crop) { toast('作物名を入力してください', true); return; }
    if (!shipDate) { toast('出荷日を選択してください', true); return; }
    if (!dest) { toast('出荷先を入力してください', true); return; }

    var draft = computeJaDraft(slip);
    var activeRows = draft.rows.filter(function (r) { return r.boxes > 0; });
    if (!activeRows.length) {
      toast('箱数が1以上の行を1つ以上入力してください', true);
      return;
    }
    for (var i = 0; i < activeRows.length; i++) {
      var ar = activeRows[i];
      if (!ar.size) {
        toast((i + 1) + '行目のサイズを入力してください', true);
        return;
      }
      if (ar.pack == null || ar.pack <= 0) {
        toast('「' + ar.size + '」の入り数を入力してください', true);
        return;
      }
    }
    var hasEmptyPrice = activeRows.some(function (r) { return r.price == null; });
    if (hasEmptyPrice && !confirm('単価未入力の行は0円で記録します。よろしいですか？')) {
      return;
    }

    var master = findJaSizeMaster(crop);
    var sizesToSaveMap = {};
    activeRows.forEach(function (r) {
      var mPack = getJaPackFromMaster(master, r.size);
      if (mPack == null || Math.abs(mPack - r.pack) > 0.0001) {
        sizesToSaveMap[r.size] = r.pack;
      }
    });
    var sizesToSave = Object.keys(sizesToSaveMap).map(function (sz) {
      return { size: sz, packCount: sizesToSaveMap[sz] };
    });

    var pt = findPartnerByName(dest);
    var partnerId = pt ? pt.id : '';
    var jaBaseUsages = resolveLotUsagesForTotal(slip.lotAlloc, draft.totals.totalPieces);
    function scaleJaUsages(pieces) {
      if (!jaBaseUsages.length) return [];
      var pcs = Number(pieces) || 0;
      return jaBaseUsages.map(function (u) {
        return Object.assign({}, u, {
          usedPieces: Math.round(pcs * (Number(u.shareRatio) || 0) * 1000) / 1000
        });
      });
    }
    var salesLines = activeRows.map(function (r) {
      var priceVal = (r.price != null && r.price >= 0) ? r.price : 0;
      var hitId = (r.unitPriceHit && r.unitPriceHit.unitPriceId) ? r.unitPriceHit.unitPriceId : '';
      return {
        unitPriceId: hitId,
        itemName: jaItemName(crop, r.grade, r.size),
        cropName: crop,
        destination: dest,
        partnerId: partnerId,
        unitLabel: '箱',
        unitPrice: priceVal,
        quantity: r.boxes,
        packCount: r.pack,
        totalPieces: r.pieces,
        lotUsages: scaleJaUsages(r.pieces),
        note: '入り数' + fmtQty(r.pack) + ' / ' + fmtQty(r.pieces) + '個',
        saveToMaster: !hitId && priceVal > 0
      };
    });

    state.saving = true;
    renderAll();
    try {
      if (sizesToSave.length) {
        await callApi('shipAcc_saveJaSizeMaster', {
          userName: currentUserName(),
          merge: true,
          item: {
            id: master ? master.id : '',
            cropName: master ? master.cropName : crop,
            sizes: sizesToSave
          }
        });
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                lotUsages: scaleJaUsages(r.pieces),
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      await callApi('shipAcc_recordSalesBatch', {
        saleDate: shipDate,
        slipNo: slip.slipNo,
        destination: dest,
        partnerId: partnerId,
        note: 'JA伝票読取',
        photos: slip.photo ? [slip.photo] : [],
        lines: salesLines,
        userName: currentUserName()
      });

      var updatedUnitIds = {};
      for (var j = 0; j < activeRows.length; j++) {
        var rowItem = activeRows[j];
        var priceVal2 = (rowItem.price != null && rowItem.price >= 0) ? rowItem.price : 0;
        var uHit = rowItem.unitPriceHit && rowItem.unitPriceHit.unitObj;
        if (uHit && uHit.id && priceVal2 > 0 && Math.abs(Number(uHit.unitPrice) - priceVal2) > 0.001 && !updatedUnitIds[uHit.id]) {
          updatedUnitIds[uHit.id] = true;
          try {
            await callApi('shipAcc_saveUnitPrice', {
              userName: currentUserName(),
              item: Object.assign({}, uHit, { unitPrice: priceVal2 })
            });
          } catch (ue) {
            toast('単価マスタの更新に失敗しました: ' + (ue.message || ue), true);
          }
        }
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('売上は記録しましたが、出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      try { localStorage.setItem('shipaccJaSlipDest', dest); } catch (e) {}
      state.ym = shipDate.slice(0, 7);
      slip.result = {
        text: buildJaShareText(slip, draft),
        totals: draft.totals
      };
      slip.step = 'done';
      toast('売上を記録しました（' + yen(draft.totals.totalAmount) + '）');
      await reloadData();
    } catch (e) {
      toast('記録エラー: ' + (e.message || e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  async function handleSaveJaSizeMaster() {
    var jf = state.jaSizeForm;
    if (!jf) return;
    var cropName = String(jf.cropName || '').trim();
    if (!cropName) { toast('作物名を入力してください', true); return; }
    var sizes = [];
    JA_SIZE_ORDER.forEach(function (sz) {
      var n = parseNum(jf.packs && jf.packs[sz]);
      if (n != null && n > 0) {
        sizes.push({ size: sz, packCount: n });
      }
    });
    if (!sizes.length) {
      toast('1つ以上のサイズの入り数を入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveJaSizeMaster', {
        userName: currentUserName(),
        merge: false,
        item: {
          id: jf.id,
          cropName: cropName,
          sizes: sizes,
          note: jf.note,
          createdAt: jf.createdAt
        }
      });
      var wasEdit = !!jf.id;
      resetJaSizeForm();
      toast(wasEdit ? 'JA入り数マスタを更新しました' : 'JA入り数マスタを登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function copyTextToClipboard(text) {
    var str = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).catch(function () {
        return fallbackCopyText(str);
      });
    }
    return fallbackCopyText(str);
  }

  function fallbackCopyText(str) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, str.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('コピーに失敗しました'));
      } catch (e) {
        reject(e);
      }
    });
  }

  async function handlePickAttendanceMembers() {
    var lf = state.laborForm;
    try {
      var res = await callApi('shipAcc_getAttendanceForDate', { date: lf.expenseDate });
      var list = (res && res.members) || [];
      if (!list.length) {
        toast(lf.expenseDate + ' の出勤打刻が見つかりませんでした', true);
        return;
      }
      var rows = buildSalaryRows();
      var matched = 0;
      rows.forEach(function (r) {
        var hit = list.some(function (att) {
          if (r.memberId && att.memberId && r.memberId === att.memberId) return true;
          return r.memberName && att.userName && r.memberName === att.userName;
        });
        if (hit) {
          lf.checks[r.rowKey] = true;
          matched++;
        }
      });
      renderBody();
      toast('出勤者 ' + matched + '名を選択しました');
    } catch (e) {
      toast(e.message || String(e), true);
    }
  }

  async function handleSaveUnitPrice() {
    var uf = state.unitForm;
    var itemName = String(uf.itemName || '').trim();
    var price = parseNum(uf.unitPrice);
    if (!itemName) {
      toast('品目・商品名を入力してください', true);
      return;
    }
    if (price == null || price < 0) {
      toast('単価を0以上の数値で入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveUnitPrice', {
        userName: currentUserName(),
        item: {
          id: uf.id,
          itemName: itemName,
          cropName: uf.cropName,
          destination: uf.destination,
          unitPrice: price,
          unitLabel: uf.unitLabel || '個',
          note: uf.note,
          createdAt: uf.createdAt
        }
      });
      var wasEdit = !!uf.id;
      resetUnitForm();
      toast(wasEdit ? '単価を更新しました' : '単価を登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function updateJaSlipTotalsDom() {
    if (!state.jaSlip) return;
    var draft = computeJaDraft(state.jaSlip);
    draft.rows.forEach(function (r) {
      var pcsEl = document.querySelector('[data-ja-row-pcs="' + r.uid + '"]');
      if (pcsEl) pcsEl.textContent = r.pieces > 0 ? (fmtQty(r.pieces) + '個') : '—';
      var subEl = document.querySelector('[data-ja-row-sub="' + r.uid + '"]');
      if (subEl) subEl.textContent = r.sub > 0 ? yen(r.sub) : '—';
    });
    var bEl = document.getElementById('shipaccJaTotalBoxes');
    var pEl = document.getElementById('shipaccJaTotalPieces');
    var aEl = document.getElementById('shipaccJaTotalAmount');
    if (bEl) bEl.textContent = fmtQty(draft.totals.totalBoxes);
    if (pEl) pEl.textContent = fmtQty(draft.totals.totalPieces);
    if (aEl) aEl.textContent = yen(draft.totals.totalAmount);
  }

  async function handleJaSlipPhoto(file) {
    if (!file) return;
    if (!state.jaSlip) resetJaSlip();
    try {
      var raw = await blobToDataUrl(file);
      var scaled = await downscaleDataUrl(raw, 2000);
      state.jaSlip.photo = scaled;
      await runJaSlipRead();
    } catch (e) {
      toast('画像の読み込みに失敗しました: ' + (e.message || e), true);
    }
  }

  async function runJaSlipRead() {
    var slip = state.jaSlip;
    if (!slip || !slip.photo) return;
    slip.reading = true;
    renderBody();
    try {
      var cropSet = {};
      var cropNames = [];
      allCropCandidates().concat((state.jaSizeMasters || []).map(function (m) { return m.cropName; }))
        .forEach(function (c) {
          var s = String(c || '').trim();
          if (s && !cropSet[s]) {
            cropSet[s] = true;
            cropNames.push(s);
          }
        });
      var res = await callApi('shipAcc_readJaSlip', {
        imageDataUrl: slip.photo,
        mimeType: 'image/jpeg',
        cropNames: cropNames,
        knownSizes: JA_SIZE_ORDER.slice()
      });
      var data = (res && typeof res === 'object') ? res : {};
      var rawCrop = String(data.cropName || '').trim();
      var resolvedCrop = matchJaCropCandidate(rawCrop) || String(slip.cropHint || '').trim();
      slip.cropName = resolvedCrop;
      if (data.shipDate && /^\d{4}-\d{2}-\d{2}$/.test(String(data.shipDate))) {
        slip.shipDate = String(data.shipDate);
      }
      slip.slipNo = String(data.slipNo || '').trim();
      slip.readTotal = (data.total != null && Number.isFinite(Number(data.total))) ? Number(data.total) : null;
      slip.readSubtotals = Array.isArray(data.subtotals) ? data.subtotals : [];
      slip.warnings = Array.isArray(data.warnings) ? data.warnings : [];
      slip.packEdits = {};
      slip.prices = {};
      var aiRows = Array.isArray(data.rows) ? data.rows : [];
      slip.rows = aiRows.map(function (r) {
        return createJaRow({
          grade: String(r.grade || ''),
          size: normalizeJaSize(r.size || ''),
          boxes: r.boxes != null ? String(r.boxes) : '',
          uncertain: !!r.uncertain
        });
      });
      if (!slip.rows.length) {
        slip.rows = [createJaRow()];
        slip.warnings.push('伝票から数値が読み取れませんでした。手動で入力してください。');
      }
      prefillJaPrices(slip, false);
      slip.step = 'confirm';
    } catch (e) {
      toast('読み取りに失敗しました: ' + (e.message || e) + '（手入力で続けられます）', true);
      if (!slip.cropName && slip.cropHint) slip.cropName = String(slip.cropHint).trim();
      if (!slip.rows || !slip.rows.length) slip.rows = [createJaRow()];
      slip.step = 'confirm';
    } finally {
      slip.reading = false;
      renderBody();
    }
  }

  async function handleSaveJaSlip() {
    var slip = state.jaSlip;
    if (!slip) return;
    var crop = String(slip.cropName || '').trim();
    var shipDate = String(slip.shipDate || '').trim();
    var dest = String(slip.destination || '').trim();
    if (!crop) { toast('作物名を入力してください', true); return; }
    if (!shipDate) { toast('出荷日を選択してください', true); return; }
    if (!dest) { toast('出荷先を入力してください', true); return; }

    var draft = computeJaDraft(slip);
    var activeRows = draft.rows.filter(function (r) { return r.boxes > 0; });
    if (!activeRows.length) {
      toast('箱数が1以上の行を1つ以上入力してください', true);
      return;
    }
    for (var i = 0; i < activeRows.length; i++) {
      var ar = activeRows[i];
      if (!ar.size) {
        toast((i + 1) + '行目のサイズを入力してください', true);
        return;
      }
      if (ar.pack == null || ar.pack <= 0) {
        toast('「' + ar.size + '」の入り数を入力してください', true);
        return;
      }
    }
    var hasEmptyPrice = activeRows.some(function (r) { return r.price == null; });
    if (hasEmptyPrice && !confirm('単価未入力の行は0円で記録します。よろしいですか？')) {
      return;
    }

    var master = findJaSizeMaster(crop);
    var sizesToSaveMap = {};
    activeRows.forEach(function (r) {
      var mPack = getJaPackFromMaster(master, r.size);
      if (mPack == null || Math.abs(mPack - r.pack) > 0.0001) {
        sizesToSaveMap[r.size] = r.pack;
      }
    });
    var sizesToSave = Object.keys(sizesToSaveMap).map(function (sz) {
      return { size: sz, packCount: sizesToSaveMap[sz] };
    });

    var pt = findPartnerByName(dest);
    var partnerId = pt ? pt.id : '';
    var jaBaseUsages = resolveLotUsagesForTotal(slip.lotAlloc, draft.totals.totalPieces);
    function scaleJaUsages(pieces) {
      if (!jaBaseUsages.length) return [];
      var pcs = Number(pieces) || 0;
      return jaBaseUsages.map(function (u) {
        return Object.assign({}, u, {
          usedPieces: Math.round(pcs * (Number(u.shareRatio) || 0) * 1000) / 1000
        });
      });
    }
    var salesLines = activeRows.map(function (r) {
      var priceVal = (r.price != null && r.price >= 0) ? r.price : 0;
      var hitId = (r.unitPriceHit && r.unitPriceHit.unitPriceId) ? r.unitPriceHit.unitPriceId : '';
      return {
        unitPriceId: hitId,
        itemName: jaItemName(crop, r.grade, r.size),
        cropName: crop,
        destination: dest,
        partnerId: partnerId,
        unitLabel: '箱',
        unitPrice: priceVal,
        quantity: r.boxes,
        packCount: r.pack,
        totalPieces: r.pieces,
        lotUsages: scaleJaUsages(r.pieces),
        note: '入り数' + fmtQty(r.pack) + ' / ' + fmtQty(r.pieces) + '個',
        saveToMaster: !hitId && priceVal > 0
      };
    });

    state.saving = true;
    renderAll();
    try {
      if (sizesToSave.length) {
        await callApi('shipAcc_saveJaSizeMaster', {
          userName: currentUserName(),
          merge: true,
          item: {
            id: master ? master.id : '',
            cropName: master ? master.cropName : crop,
            sizes: sizesToSave
          }
        });
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                lotUsages: scaleJaUsages(r.pieces),
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      await callApi('shipAcc_recordSalesBatch', {
        saleDate: shipDate,
        slipNo: slip.slipNo,
        destination: dest,
        partnerId: partnerId,
        note: 'JA伝票読取',
        photos: slip.photo ? [slip.photo] : [],
        lines: salesLines,
        userName: currentUserName()
      });

      var updatedUnitIds = {};
      for (var j = 0; j < activeRows.length; j++) {
        var rowItem = activeRows[j];
        var priceVal2 = (rowItem.price != null && rowItem.price >= 0) ? rowItem.price : 0;
        var uHit = rowItem.unitPriceHit && rowItem.unitPriceHit.unitObj;
        if (uHit && uHit.id && priceVal2 > 0 && Math.abs(Number(uHit.unitPrice) - priceVal2) > 0.001 && !updatedUnitIds[uHit.id]) {
          updatedUnitIds[uHit.id] = true;
          try {
            await callApi('shipAcc_saveUnitPrice', {
              userName: currentUserName(),
              item: Object.assign({}, uHit, { unitPrice: priceVal2 })
            });
          } catch (ue) {
            toast('単価マスタの更新に失敗しました: ' + (ue.message || ue), true);
          }
        }
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('売上は記録しましたが、出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      try { localStorage.setItem('shipaccJaSlipDest', dest); } catch (e) {}
      state.ym = shipDate.slice(0, 7);
      slip.result = {
        text: buildJaShareText(slip, draft),
        totals: draft.totals
      };
      slip.step = 'done';
      toast('売上を記録しました（' + yen(draft.totals.totalAmount) + '）');
      await reloadData();
    } catch (e) {
      toast('記録エラー: ' + (e.message || e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  async function handleSaveJaSizeMaster() {
    var jf = state.jaSizeForm;
    if (!jf) return;
    var cropName = String(jf.cropName || '').trim();
    if (!cropName) { toast('作物名を入力してください', true); return; }
    var sizes = [];
    JA_SIZE_ORDER.forEach(function (sz) {
      var n = parseNum(jf.packs && jf.packs[sz]);
      if (n != null && n > 0) {
        sizes.push({ size: sz, packCount: n });
      }
    });
    if (!sizes.length) {
      toast('1つ以上のサイズの入り数を入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveJaSizeMaster', {
        userName: currentUserName(),
        merge: false,
        item: {
          id: jf.id,
          cropName: cropName,
          sizes: sizes,
          note: jf.note,
          createdAt: jf.createdAt
        }
      });
      var wasEdit = !!jf.id;
      resetJaSizeForm();
      toast(wasEdit ? 'JA入り数マスタを更新しました' : 'JA入り数マスタを登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function copyTextToClipboard(text) {
    var str = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).catch(function () {
        return fallbackCopyText(str);
      });
    }
    return fallbackCopyText(str);
  }

  function fallbackCopyText(str) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, str.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('コピーに失敗しました'));
      } catch (e) {
        reject(e);
      }
    });
  }

  function downloadCsvFile(filename, rows) {
    var csv = '\uFEFF' + rows.map(function (r) {
      return r.map(function (cell) {
        var s = String(cell == null ? '' : cell).replace(/"/g, '""');
        return '"' + s + '"';
      }).join(',');
    }).join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('CSVをダウンロードしました');
  }

  function exportShipmentsCsv() {
    var rows = [['出荷日', '出荷先', '作物名', '出荷数', '単位', '入り数', '総合個数', '備考', '記録者']];
    (state.shipments || []).forEach(function (s) {
      rows.push([
        s.shipDate, s.destination, s.cropName,
        fmtQty(s.quantity), s.unitLabel, fmtQty(s.packCount), fmtQty(s.totalPieces),
        s.note, s.recordedBy
      ]);
    });
    downloadCsvFile('出荷記録_' + state.ym + '.csv', rows);
  }

  function exportCsv() {
    var rows = [['日付', '区分', '費目・出荷先', '品目・内容', '数量', '単位', '単価/月給', '日数', '金額(円)', '伝票・支払先', '備考', '記録者']];
    state.sales.forEach(function (s) {
      rows.push([
        s.saleDate, '売上', s.destination, s.itemName,
        fmtQty(s.quantity), s.unitLabel, s.unitPrice, '',
        s.totalAmount, s.slipNo, s.note, s.recordedBy
      ]);
    });
    state.expenses.forEach(function (e) {
      var kindLbl = e.expenseKind === 'labor' ? '人件費' : '経費';
      rows.push([
        e.expenseDate, kindLbl, e.category, e.title,
        '', '', e.monthlySalary != null ? e.monthlySalary : '', e.workDays != null ? e.workDays : '',
        -Math.abs(Number(e.amount) || 0), e.vendorName, e.note, e.recordedBy
      ]);
    });
    downloadCsvFile('出荷会計_' + state.ym + '.csv', rows);
  }

  async function handleSukitokuSaveCred() {
    var ui = state.sukitokuUi;
    var st = state.sukitokuStatus || {};
    var loginId = String(ui.loginId || st.loginId || '').trim();
    var password = String(ui.password || '');
    var reportUrl = String(ui.reportUrl || st.reportUrl || 'https://sukitoku.com/report/detail/?').trim();
    if (!loginId) {
      toast('すきとくのログインIDを入力してください', true);
      return;
    }
    if (!st.configured && !password) {
      toast('パスワードを入力してください', true);
      return;
    }
    state.saving = true;
    renderBody();
    try {
      var status = await callApi('shipAcc_sukitokuSaveCredentials', {
        loginId: loginId,
        password: password,
        reportUrl: reportUrl
      });
      if (status && typeof status === 'object') {
        state.sukitokuStatus = status;
      }
      ui.password = '';
      ui.credOpen = false;
      toast('すきとくログイン設定を保存しました');
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderBody();
    }
  }

  async function handleSukitokuClearCred() {
    if (!confirm('すきとくのID・パスワード設定を削除しますか？（取り込み済みの集計データは残ります）')) return;
    state.saving = true;
    renderBody();
    try {
      var status = await callApi('shipAcc_sukitokuClearCredentials', {});
      state.sukitokuStatus = (status && typeof status === 'object') ? status : {
        configured: false,
        loginId: '',
        reportUrl: 'https://sukitoku.com/report/detail/?',
        lastSyncAt: '',
        lastSyncCount: 0,
        lastSyncError: ''
      };
      state.sukitokuUi.loginId = '';
      state.sukitokuUi.password = '';
      toast('すきとくログイン設定を削除しました');
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderBody();
    }
  }

  async function handleSukitokuSync() {
    var ui = state.sukitokuUi;
    var st = state.sukitokuStatus || {};
    if (!st.configured) {
      ui.credOpen = true;
      toast('先に「ID・パスワード設定」を行ってください', true);
      renderBody();
      return;
    }
    ui.syncing = true;
    renderBody();
    try {
      var ymTarget = (state.ym && state.ym !== 'ALL') ? state.ym : jstNow().ym;
      var res = await callApi('shipAcc_sukitokuSync', {
        ym: ymTarget,
        dateFrom: ui.dateFrom || '',
        dateTo: ui.dateTo || ''
      });
      if (res && res.diagnostics) ui.lastDiagnostics = res.diagnostics;
      if (res && res.status) state.sukitokuStatus = res.status;
      var syncedCount = (res && Number(res.syncedCount)) || 0;
      if (syncedCount > 0) {
        var ymKeys = res && res.ymMap ? Object.keys(res.ymMap).sort() : [];
        if (ymKeys.length && state.ym !== 'ALL' && ymKeys.indexOf(state.ym) < 0) {
          state.ym = ymKeys[ymKeys.length - 1];
        }
        toast('すきとくから ' + syncedCount + '件の明細を取得しました');
        await reloadData();
      } else {
        var noticeMsg = (res && res.diagnostics && res.diagnostics.notice)
          ? res.diagnostics.notice
          : '取得できましたが明細行が見つかりませんでした。開始日・終了日を変えるか「表コピペ / CSV取込」をご利用ください。';
        toast(noticeMsg, true);
        renderBody();
      }
    } catch (e) {
      toast('すきとく同期エラー: ' + (e.message || String(e)), true);
      renderBody();
    } finally {
      ui.syncing = false;
      renderBody();
    }
  }

  async function handleSukitokuImportText() {
    var ui = state.sukitokuUi;
    var raw = String(ui.importText || '').trim();
    if (!raw) {
      toast('貼り付ける表データまたはCSVを入力してください', true);
      return;
    }
    var fbYm = (state.ym && state.ym !== 'ALL') ? state.ym : jstNow().ym;
    var parsed = parseSukitokuTableText(raw, fbYm, jstNow().ymd);
    if (!parsed.length) {
      toast('取り込める行を認識できませんでした（日付・店舗・作物・販売個数・金額の列をご確認ください）', true);
      return;
    }
    state.saving = true;
    renderBody();
    try {
      var res = await callApi('shipAcc_sukitokuImportRecords', {
        userName: currentUserName(),
        records: parsed
      });
      ui.importText = '';
      ui.importOpen = false;
      toast('すきとく明細 ' + ((res && res.importedCount) || parsed.length) + '件を取り込みました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderBody();
    }
  }

  async function handleSyncSukitokuToSales() {
    var recs = (state.sukitokuRecords || []).filter(function (r) { return (Number(r.soldQty) || 0) > 0; });
    if (!recs.length) {
      toast('売上に反映できる販売個数(>0)のすきとく明細がありません', true);
      return;
    }
    var byDate = {};
    recs.forEach(function (r) {
      var dt = String(r.saleDate || '').trim();
      var crop = String(r.cropName || '').trim();
      if (!dt || !crop) return;
      if (!byDate[dt]) byDate[dt] = { crops: {}, stores: {} };
      if (r.storeName && r.storeName !== '未指定') byDate[dt].stores[r.storeName] = true;
      if (!byDate[dt].crops[crop]) byDate[dt].crops[crop] = { cropName: crop, soldQty: 0, amount: 0 };
      byDate[dt].crops[crop].soldQty += Number(r.soldQty) || 0;
      byDate[dt].crops[crop].amount += Number(r.amount) || 0;
    });
    var dates = Object.keys(byDate).sort();
    if (!dates.length) {
      toast('有効な日付・作物データがありません', true);
      return;
    }
    if (!confirm('すきとく明細（' + recs.length + '件 / ' + dates.length + '日分）を会計の売上（出荷先: すきとく）へ一括登録しますか？')) return;

    var pt = findPartnerByName('すきとく') || findPartnerByName('すきとく市');
    var destName = pt ? pt.name : 'すきとく';
    var partnerId = pt ? pt.id : '';

    state.saving = true;
    renderAll();
    try {
      var savedCount = 0;
      for (var i = 0; i < dates.length; i++) {
        var dt = dates[i];
        var dayBucket = byDate[dt];
        var storeList = Object.keys(dayBucket.stores);
        var lines = Object.keys(dayBucket.crops).map(function (ck) {
          var c = dayBucket.crops[ck];
          var qty = Math.round(c.soldQty * 1000) / 1000;
          var price = qty > 0 ? Math.round((c.amount / qty) * 100) / 100 : 0;
          return {
            itemName: c.cropName,
            cropName: c.cropName,
            unitLabel: '個',
            unitPrice: price,
            quantity: qty
          };
        }).filter(function (l) { return l.quantity > 0; });
        if (!lines.length) continue;

        await callApi('shipAcc_recordSalesBatch', {
          saleDate: dt,
          slipNo: 'SUKITOKU-' + dt,
          destination: destName,
          partnerId: partnerId,
          note: 'すきとく分析から反映' + (storeList.length ? ('（' + storeList.slice(0, 5).join('・') + (storeList.length > 5 ? ' 他' : '') + '）') : ''),
          photos: [],
          lines: lines,
          userName: currentUserName()
        });
        savedCount += lines.length;
      }
      toast('会計の売上へ ' + savedCount + '件を反映しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function updateJaSlipTotalsDom() {
    if (!state.jaSlip) return;
    var draft = computeJaDraft(state.jaSlip);
    draft.rows.forEach(function (r) {
      var pcsEl = document.querySelector('[data-ja-row-pcs="' + r.uid + '"]');
      if (pcsEl) pcsEl.textContent = r.pieces > 0 ? (fmtQty(r.pieces) + '個') : '—';
      var subEl = document.querySelector('[data-ja-row-sub="' + r.uid + '"]');
      if (subEl) subEl.textContent = r.sub > 0 ? yen(r.sub) : '—';
    });
    var bEl = document.getElementById('shipaccJaTotalBoxes');
    var pEl = document.getElementById('shipaccJaTotalPieces');
    var aEl = document.getElementById('shipaccJaTotalAmount');
    if (bEl) bEl.textContent = fmtQty(draft.totals.totalBoxes);
    if (pEl) pEl.textContent = fmtQty(draft.totals.totalPieces);
    if (aEl) aEl.textContent = yen(draft.totals.totalAmount);
  }

  async function handleJaSlipPhoto(file) {
    if (!file) return;
    if (!state.jaSlip) resetJaSlip();
    try {
      var raw = await blobToDataUrl(file);
      var scaled = await downscaleDataUrl(raw, 2000);
      state.jaSlip.photo = scaled;
      await runJaSlipRead();
    } catch (e) {
      toast('画像の読み込みに失敗しました: ' + (e.message || e), true);
    }
  }

  async function runJaSlipRead() {
    var slip = state.jaSlip;
    if (!slip || !slip.photo) return;
    slip.reading = true;
    renderBody();
    try {
      var cropSet = {};
      var cropNames = [];
      allCropCandidates().concat((state.jaSizeMasters || []).map(function (m) { return m.cropName; }))
        .forEach(function (c) {
          var s = String(c || '').trim();
          if (s && !cropSet[s]) {
            cropSet[s] = true;
            cropNames.push(s);
          }
        });
      var res = await callApi('shipAcc_readJaSlip', {
        imageDataUrl: slip.photo,
        mimeType: 'image/jpeg',
        cropNames: cropNames,
        knownSizes: JA_SIZE_ORDER.slice()
      });
      var data = (res && typeof res === 'object') ? res : {};
      var rawCrop = String(data.cropName || '').trim();
      var resolvedCrop = matchJaCropCandidate(rawCrop) || String(slip.cropHint || '').trim();
      slip.cropName = resolvedCrop;
      if (data.shipDate && /^\d{4}-\d{2}-\d{2}$/.test(String(data.shipDate))) {
        slip.shipDate = String(data.shipDate);
      }
      slip.slipNo = String(data.slipNo || '').trim();
      slip.readTotal = (data.total != null && Number.isFinite(Number(data.total))) ? Number(data.total) : null;
      slip.readSubtotals = Array.isArray(data.subtotals) ? data.subtotals : [];
      slip.warnings = Array.isArray(data.warnings) ? data.warnings : [];
      slip.packEdits = {};
      slip.prices = {};
      var aiRows = Array.isArray(data.rows) ? data.rows : [];
      slip.rows = aiRows.map(function (r) {
        return createJaRow({
          grade: String(r.grade || ''),
          size: normalizeJaSize(r.size || ''),
          boxes: r.boxes != null ? String(r.boxes) : '',
          uncertain: !!r.uncertain
        });
      });
      if (!slip.rows.length) {
        slip.rows = [createJaRow()];
        slip.warnings.push('伝票から数値が読み取れませんでした。手動で入力してください。');
      }
      prefillJaPrices(slip, false);
      slip.step = 'confirm';
    } catch (e) {
      toast('読み取りに失敗しました: ' + (e.message || e) + '（手入力で続けられます）', true);
      if (!slip.cropName && slip.cropHint) slip.cropName = String(slip.cropHint).trim();
      if (!slip.rows || !slip.rows.length) slip.rows = [createJaRow()];
      slip.step = 'confirm';
    } finally {
      slip.reading = false;
      renderBody();
    }
  }

  async function handleSaveJaSlip() {
    var slip = state.jaSlip;
    if (!slip) return;
    var crop = String(slip.cropName || '').trim();
    var shipDate = String(slip.shipDate || '').trim();
    var dest = String(slip.destination || '').trim();
    if (!crop) { toast('作物名を入力してください', true); return; }
    if (!shipDate) { toast('出荷日を選択してください', true); return; }
    if (!dest) { toast('出荷先を入力してください', true); return; }

    var draft = computeJaDraft(slip);
    var activeRows = draft.rows.filter(function (r) { return r.boxes > 0; });
    if (!activeRows.length) {
      toast('箱数が1以上の行を1つ以上入力してください', true);
      return;
    }
    for (var i = 0; i < activeRows.length; i++) {
      var ar = activeRows[i];
      if (!ar.size) {
        toast((i + 1) + '行目のサイズを入力してください', true);
        return;
      }
      if (ar.pack == null || ar.pack <= 0) {
        toast('「' + ar.size + '」の入り数を入力してください', true);
        return;
      }
    }
    var hasEmptyPrice = activeRows.some(function (r) { return r.price == null; });
    if (hasEmptyPrice && !confirm('単価未入力の行は0円で記録します。よろしいですか？')) {
      return;
    }

    var master = findJaSizeMaster(crop);
    var sizesToSaveMap = {};
    activeRows.forEach(function (r) {
      var mPack = getJaPackFromMaster(master, r.size);
      if (mPack == null || Math.abs(mPack - r.pack) > 0.0001) {
        sizesToSaveMap[r.size] = r.pack;
      }
    });
    var sizesToSave = Object.keys(sizesToSaveMap).map(function (sz) {
      return { size: sz, packCount: sizesToSaveMap[sz] };
    });

    var pt = findPartnerByName(dest);
    var partnerId = pt ? pt.id : '';
    var jaBaseUsages = resolveLotUsagesForTotal(slip.lotAlloc, draft.totals.totalPieces);
    function scaleJaUsages(pieces) {
      if (!jaBaseUsages.length) return [];
      var pcs = Number(pieces) || 0;
      return jaBaseUsages.map(function (u) {
        return Object.assign({}, u, {
          usedPieces: Math.round(pcs * (Number(u.shareRatio) || 0) * 1000) / 1000
        });
      });
    }
    var salesLines = activeRows.map(function (r) {
      var priceVal = (r.price != null && r.price >= 0) ? r.price : 0;
      var hitId = (r.unitPriceHit && r.unitPriceHit.unitPriceId) ? r.unitPriceHit.unitPriceId : '';
      return {
        unitPriceId: hitId,
        itemName: jaItemName(crop, r.grade, r.size),
        cropName: crop,
        destination: dest,
        partnerId: partnerId,
        unitLabel: '箱',
        unitPrice: priceVal,
        quantity: r.boxes,
        packCount: r.pack,
        totalPieces: r.pieces,
        lotUsages: scaleJaUsages(r.pieces),
        note: '入り数' + fmtQty(r.pack) + ' / ' + fmtQty(r.pieces) + '個',
        saveToMaster: !hitId && priceVal > 0
      };
    });

    state.saving = true;
    renderAll();
    try {
      if (sizesToSave.length) {
        await callApi('shipAcc_saveJaSizeMaster', {
          userName: currentUserName(),
          merge: true,
          item: {
            id: master ? master.id : '',
            cropName: master ? master.cropName : crop,
            sizes: sizesToSave
          }
        });
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                lotUsages: scaleJaUsages(r.pieces),
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      await callApi('shipAcc_recordSalesBatch', {
        saleDate: shipDate,
        slipNo: slip.slipNo,
        destination: dest,
        partnerId: partnerId,
        note: 'JA伝票読取',
        photos: slip.photo ? [slip.photo] : [],
        lines: salesLines,
        userName: currentUserName()
      });

      var updatedUnitIds = {};
      for (var j = 0; j < activeRows.length; j++) {
        var rowItem = activeRows[j];
        var priceVal2 = (rowItem.price != null && rowItem.price >= 0) ? rowItem.price : 0;
        var uHit = rowItem.unitPriceHit && rowItem.unitPriceHit.unitObj;
        if (uHit && uHit.id && priceVal2 > 0 && Math.abs(Number(uHit.unitPrice) - priceVal2) > 0.001 && !updatedUnitIds[uHit.id]) {
          updatedUnitIds[uHit.id] = true;
          try {
            await callApi('shipAcc_saveUnitPrice', {
              userName: currentUserName(),
              item: Object.assign({}, uHit, { unitPrice: priceVal2 })
            });
          } catch (ue) {
            toast('単価マスタの更新に失敗しました: ' + (ue.message || ue), true);
          }
        }
      }

      if (slip.alsoShipment) {
        try {
          await callApi('shipAcc_recordShipmentsBatch', {
            shipDate: shipDate,
            destination: dest,
            partnerId: partnerId,
            note: 'JA伝票読取',
            lines: activeRows.map(function (r) {
              return {
                cropName: crop,
                unitLabel: '箱',
                packCount: r.pack,
                quantity: r.boxes,
                note: jaGradeLabel(r.grade) + r.size
              };
            }),
            userName: currentUserName()
          });
        } catch (se) {
          toast('売上は記録しましたが、出荷記録の登録に失敗しました: ' + (se.message || se), true);
        }
      }

      try { localStorage.setItem('shipaccJaSlipDest', dest); } catch (e) {}
      state.ym = shipDate.slice(0, 7);
      slip.result = {
        text: buildJaShareText(slip, draft),
        totals: draft.totals
      };
      slip.step = 'done';
      toast('売上を記録しました（' + yen(draft.totals.totalAmount) + '）');
      await reloadData();
    } catch (e) {
      toast('記録エラー: ' + (e.message || e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  async function handleSaveJaSizeMaster() {
    var jf = state.jaSizeForm;
    if (!jf) return;
    var cropName = String(jf.cropName || '').trim();
    if (!cropName) { toast('作物名を入力してください', true); return; }
    var sizes = [];
    JA_SIZE_ORDER.forEach(function (sz) {
      var n = parseNum(jf.packs && jf.packs[sz]);
      if (n != null && n > 0) {
        sizes.push({ size: sz, packCount: n });
      }
    });
    if (!sizes.length) {
      toast('1つ以上のサイズの入り数を入力してください', true);
      return;
    }
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_saveJaSizeMaster', {
        userName: currentUserName(),
        merge: false,
        item: {
          id: jf.id,
          cropName: cropName,
          sizes: sizes,
          note: jf.note,
          createdAt: jf.createdAt
        }
      });
      var wasEdit = !!jf.id;
      resetJaSizeForm();
      toast(wasEdit ? 'JA入り数マスタを更新しました' : 'JA入り数マスタを登録しました');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
  }

  function copyTextToClipboard(text) {
    var str = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(str).catch(function () {
        return fallbackCopyText(str);
      });
    }
    return fallbackCopyText(str);
  }

  function fallbackCopyText(str) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, str.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('コピーに失敗しました'));
      } catch (e) {
        reject(e);
      }
    });
  }

  function exportSukitokuCsv() {
    var analytics = computeSukitokuAnalytics();
    var rows = [['【作物別集計】', '作物', '出荷数', '販売数', '販売率(%)', '売上金額(円)', '平均価格(円)', '推奨判定', '推奨理由', '推奨価格目安(円)']];
    analytics.cropRows.forEach(function (c) {
      rows.push([
        '作物別',
        c.cropName,
        c.shippedQty != null ? fmtQty(c.shippedQty) : '',
        fmtQty(c.soldQty),
        c.sellRate != null ? c.sellRate : '',
        c.amount,
        c.avgPrice,
        c.rec.label,
        c.rec.reason,
        c.rec.recommendedPrice != null ? c.rec.recommendedPrice : ''
      ]);
    });
    rows.push([]);
    rows.push(['【店舗別ランク】', '順位', 'ランク', '店舗', '出荷数', '販売数', '販売率(%)', '売上金額(円)', '平均単価(円)', '総合スコア']);
    analytics.storeRows.forEach(function (s) {
      rows.push([
        '店舗別',
        s.rank,
        s.rankGrade,
        s.storeName,
        s.shippedQty != null ? fmtQty(s.shippedQty) : '',
        fmtQty(s.soldQty),
        s.sellRate != null ? s.sellRate : '',
        s.amount,
        s.avgPrice,
        s.rankScore
      ]);
    });
    rows.push([]);
    rows.push(['【作物×店舗詳細】', '作物', '店舗', '出荷数', '販売数', '販売率(%)', '売上金額(円)', '平均価格(円)', '推奨判定', '推奨価格目安(円)']);
    analytics.cropStoreRows.forEach(function (r) {
      rows.push([
        '作物×店舗',
        r.cropName,
        r.storeName,
        r.shippedQty != null ? fmtQty(r.shippedQty) : '',
        fmtQty(r.soldQty),
        r.sellRate != null ? r.sellRate : '',
        r.amount,
        r.avgPrice,
        r.rec.label,
        r.rec.recommendedPrice != null ? r.rec.recommendedPrice : ''
      ]);
    });
    downloadCsvFile('すきとく分析_' + state.ym + '.csv', rows);
  }

  // ------------------------------------------------------------------
  // Event Delegation
  // ------------------------------------------------------------------
  async function onModalClick(ev) {
    var target = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
    if (!target) return;
    var act = target.getAttribute('data-action');
    var id = target.getAttribute('data-id') || '';

    if (act === 'close-modal') {
      closeShippingAccountingModal();
    } else if (act === 'reload') {
      await reloadData();
    } else if (act === 'prev-month') {
      state.ym = shiftYm(state.ym, -1);
      await reloadData();
    } else if (act === 'next-month') {
      state.ym = shiftYm(state.ym, 1);
      await reloadData();
    } else if (act === 'curr-month') {
      state.ym = jstNow().ym;
      await reloadData();
    } else if (act === 'toggle-all-months') {
      state.ym = state.ym === 'ALL' ? jstNow().ym : 'ALL';
      await reloadData();
    } else if (act === 'switch-section') {
      state.section = target.getAttribute('data-section') === 'accounting' ? 'accounting' : 'shipping';
      if (state.section === 'shipping' && state.shipTab === 'list') state.shipView = 'list';
      if (state.section === 'accounting' && state.tab === 'list') state.accView = 'list';
      renderAll();
    } else if (act === 'switch-ship-tab') {
      state.section = 'shipping';
      state.shipTab = target.getAttribute('data-tab') || 'list';
      if (state.shipTab === 'list') state.shipView = 'list';
      renderAll();
    } else if (act === 'switch-tab') {
      state.section = 'accounting';
      state.tab = target.getAttribute('data-tab') || 'list';
      if (state.tab === 'list') state.accView = 'list';
      renderAll();
    } else if (act === 'open-ship-add') {
      state.section = 'shipping';
      state.shipTab = 'list';
      state.shipView = 'add';
      renderAll();
    } else if (act === 'close-ship-add') {
      state.shipView = 'list';
      renderAll();
    } else if (act === 'open-ja-slip') {
      resetJaSlip();
      state.section = 'accounting';
      state.tab = 'list';
      state.accView = 'ja-slip';
      renderAll();
    } else if (act === 'go-ja-presets') {
      state.section = 'shipping';
      state.shipTab = 'presets';
      renderAll();
    } else if (act === 'ja-manual') {
      if (!state.jaSlip) resetJaSlip();
      state.jaSlip.cropName = String(state.jaSlip.cropHint || '').trim();
      state.jaSlip.rows = [createJaRow()];
      state.jaSlip.warnings = [];
      state.jaSlip.readTotal = null;
      state.jaSlip.readSubtotals = [];
      prefillJaPrices(state.jaSlip, false);
      state.jaSlip.step = 'confirm';
      renderBody();
    } else if (act === 'ja-retake') {
      if (state.jaSlip) {
        state.jaSlip.step = 'capture';
        renderBody();
      }
    } else if (act === 'ja-add-row') {
      if (state.jaSlip) {
        var newR = createJaRow();
        state.jaSlip.rows.push(newR);
        prefillJaPrices(state.jaSlip, true);
        renderBody();
      }
    } else if (act === 'ja-remove-row') {
      if (state.jaSlip) {
        var rmUid = target.getAttribute('data-uid');
        state.jaSlip.rows = (state.jaSlip.rows || []).filter(function (r) { return r.uid !== rmUid; });
        delete state.jaSlip.prices[rmUid];
        renderBody();
      }
    } else if (act === 'ja-edit-pack') {
      if (state.jaSlip) {
        var pSz = normalizeJaSize(target.getAttribute('data-size'));
        var curPk = getJaPack(pSz, state.jaSlip);
        state.jaSlip.packEdits[pSz] = curPk != null ? String(curPk) : '';
        renderBody();
      }
    } else if (act === 'save-ja-slip') {
      await handleSaveJaSlip();
    } else if (act === 'ja-share') {
      var shareTxt = state.jaSlip && state.jaSlip.result ? state.jaSlip.result.text : '';
      if (!shareTxt) return;
      copyTextToClipboard(shareTxt).catch(function () {});
      toast('クリップボードにコピーしました');
      if (navigator.share) {
        navigator.share({ text: shareTxt }).catch(function (err) {
          if (err && err.name === 'AbortError') return;
          window.open('https://line.me/R/share?text=' + encodeURIComponent(shareTxt), '_blank');
        });
      } else {
        window.open('https://line.me/R/share?text=' + encodeURIComponent(shareTxt), '_blank');
      }
    } else if (act === 'ja-share-line') {
      var lineTxt = state.jaSlip && state.jaSlip.result ? state.jaSlip.result.text : '';
      if (!lineTxt) return;
      copyTextToClipboard(lineTxt).catch(function () {});
      toast('クリップボードにコピーしました');
      window.open('https://line.me/R/share?text=' + encodeURIComponent(lineTxt), '_blank');
    } else if (act === 'ja-copy') {
      var copyTxt = state.jaSlip && state.jaSlip.result ? state.jaSlip.result.text : '';
      if (!copyTxt) return;
      try {
        await copyTextToClipboard(copyTxt);
        toast('クリップボードにコピーしました');
      } catch (e) {
        toast('コピーに失敗しました: ' + (e.message || e), true);
      }
    } else if (act === 'ja-next') {
      resetJaSlip();
      renderBody();
    } else if (act === 'ja-done-close') {
      state.jaSlip = null;
      state.accView = 'list';
      renderAll();
    } else if (act === 'save-ja-size-master') {
      await handleSaveJaSizeMaster();
    } else if (act === 'edit-ja-size-master') {
      var jm = (state.jaSizeMasters || []).find(function (x) { return x.id === id; });
      if (jm) {
        resetJaSizeForm(jm);
        renderBody();
      }
    } else if (act === 'cancel-edit-ja-size') {
      resetJaSizeForm();
      renderBody();
    } else if (act === 'delete-ja-size-master') {
      var djm = (state.jaSizeMasters || []).find(function (x) { return x.id === id; });
      if (!djm || !confirm('「' + djm.cropName + '」のJA入り数マスタを削除しますか？')) return;
      try {
        await callApi('shipAcc_deleteJaSizeMaster', { id: djm.id, userName: currentUserName() });
        toast('JA入り数マスタを削除しました');
        await reloadData();
      } catch (e) { toast(e.message || String(e), true); }
    } else if (act === 'open-acc-add-sale') {
      state.section = 'accounting';
      state.tab = 'list';
      state.accView = 'add-sale';
      renderAll();
    } else if (act === 'open-acc-add-expense') {
      resetExpenseForm();
      state.section = 'accounting';
      state.tab = 'list';
      state.accView = 'add-expense';
      renderAll();
    } else if (act === 'open-acc-add-labor') {
      state.section = 'accounting';
      state.tab = 'list';
      state.accView = 'add-labor';
      renderAll();
    } else if (act === 'close-acc-add') {
      state.accView = 'list';
      renderAll();
    } else if (act === 'open-quick-partner') {
      openQuickPartnerModal(target.getAttribute('data-target') || '');
    } else if (act === 'quick-dest-preset') {
      await handleQuickDestPreset(
        target.getAttribute('data-preset') || '',
        target.getAttribute('data-target') || ''
      );
    } else if (act === 'pick-partner-cat') {
      state.partnerForm.category = target.getAttribute('data-cat') || '';
      renderBody();
    } else if (act === 'partner-get-geo') {
      try {
        var pos = await getCurrentPositionOnce();
        state.partnerForm.lat = String(pos.lat);
        state.partnerForm.lng = String(pos.lng);
        renderBody();
        toast('現在地を取得しました（' + pos.lat + ', ' + pos.lng + '）');
      } catch (e) {
        toast(e.message || String(e), true);
      }
    } else if (act === 'partner-pick-map') {
      var curLat = parseNum(state.partnerForm.lat);
      var curLng = parseNum(state.partnerForm.lng);
      openPartnerMapPickerModal(curLat, curLng, function (picked) {
        state.partnerForm.lat = String(picked.lat);
        state.partnerForm.lng = String(picked.lng);
        renderBody();
        toast('地図で位置を指定しました（' + picked.lat + ', ' + picked.lng + '）');
      });
    } else if (act === 'partner-parse-url') {
      var rawUrl = state.partnerForm.googleMapsUrl;
      if (!String(rawUrl || '').trim()) {
        toast('GoogleマップURLを入力してください', true);
        return;
      }
      var coords = await resolveMapUrlCoords(rawUrl);
      if (!coords) {
        toast('URLから座標を取得できませんでした。フルURLや座標付きのURLをお試しください', true);
        return;
      }
      state.partnerForm.lat = String(coords.lat);
      state.partnerForm.lng = String(coords.lng);
      renderBody();
      toast('URLから座標を取得しました（' + coords.lat + ', ' + coords.lng + '）');
    } else if (act === 'partner-clear-loc') {
      state.partnerForm.address = '';
      state.partnerForm.lat = '';
      state.partnerForm.lng = '';
      state.partnerForm.googleMapsUrl = '';
      renderBody();
    } else if (act === 'save-partner') {
      await handleSavePartner();
    } else if (act === 'edit-partner') {
      var pt = state.partners.find(function (p) { return p.id === id; });
      if (pt) {
        resetPartnerForm(pt);
        renderBody();
      }
    } else if (act === 'cancel-edit-partner') {
      resetPartnerForm();
      renderBody();
    } else if (act === 'delete-partner') {
      var dpt = state.partners.find(function (p) { return p.id === id; });
      if (!dpt || !confirm('取引先「' + dpt.name + '」を削除しますか？（過去の出荷・売上記録は残ります）')) return;
      try {
        await callApi('shipAcc_deletePartner', { id: dpt.id, userName: currentUserName() });
        toast('取引先を削除しました');
        await reloadData();
      } catch (e) { toast(e.message || String(e), true); }
    } else if (act === 'zoom-photo') {
      var src = target.getAttribute('data-src');
      if (src) openPhotoZoom(src);
    } else if (act === 'remove-photo') {
      var pTarget = target.getAttribute('data-target');
      var idx = Number(target.getAttribute('data-idx'));
      var arr = pTarget === 'sales' ? state.salesForm.photos : state.expenseForm.photos;
      if (Array.isArray(arr) && idx >= 0 && idx < arr.length) {
        arr.splice(idx, 1);
        renderBody();
      }
    // --- 出荷記録アクション ---
    } else if (act === 'pick-ship-dest') {
      var sDest = target.getAttribute('data-dest') || '';
      var sPt = findPartnerByName(sDest);
      state.shipForm.destination = sDest;
      state.shipForm.partnerId = sPt ? sPt.id : '';
      renderBody();
    } else if (act === 'step-ship-qty') {
      var deltaShip = Number(target.getAttribute('data-delta')) || 0;
      var preset = state.packPresets.find(function (p) { return p.id === id; });
      if (!preset) return;
      var curObj = state.shipForm.presetInputs[id] || {
        quantity: '',
        unitLabel: preset.unitLabel || '個',
        packCount: String(preset.packCount != null ? preset.packCount : 1)
      };
      var curQ = parseNum(curObj.quantity) || 0;
      var nextQ = Math.max(0, curQ + deltaShip);
      curObj.quantity = nextQ > 0 ? String(nextQ) : '';
      state.shipForm.presetInputs[id] = curObj;
      var qInp = document.querySelector('[data-ship-preset-field="quantity"][data-id="' + id + '"]');
      if (qInp) qInp.value = curObj.quantity;
      var pk = parseNum(curObj.packCount);
      var pcsEl = document.querySelector('[data-ship-pieces="' + id + '"]');
      if (pcsEl) {
        pcsEl.textContent = (nextQ > 0 && pk != null && pk > 0)
          ? ('計 ' + fmtQty(Math.round(nextQ * pk * 1000) / 1000) + '個')
          : '—';
      }
      if (qInp && qInp.closest('.shipacc-ship-row')) {
        qInp.closest('.shipacc-ship-row').classList.toggle('has-qty', nextQ > 0);
      }
      if ((curQ === 0 && nextQ > 0) || (curQ > 0 && nextQ === 0)) {
        renderBody();
      } else {
        updateShipTotalDom();
      }
    } else if (act === 'add-ship-custom') {
      state.shipForm.customLines.push(createCustomShipLine());
      renderBody();
    } else if (act === 'remove-ship-custom') {
      var sUid = target.getAttribute('data-uid');
      state.shipForm.customLines = state.shipForm.customLines.filter(function (c) { return c.uid !== sUid; });
      renderBody();
    } else if (act === 'save-shipments') {
      await handleSaveShipments();
    } else if (act === 'ship-list-dest') {
      state.shipListFilter.destination = target.getAttribute('data-dest') || 'ALL';
      renderBody();
    } else if (act === 'edit-shipment') {
      var ship = state.shipments.find(function (s) { return s.id === id; });
      if (ship) openShipmentEditModal(ship);
    } else if (act === 'delete-shipment') {
      var delShip = state.shipments.find(function (s) { return s.id === id; });
      if (!delShip || !confirm('「' + delShip.cropName + ' (' + fmtQty(delShip.totalPieces) + '個 / ' + delShip.destination + ')」を削除しますか？')) return;
      try {
        await callApi('shipAcc_deleteShipment', { id: delShip.id, settingKey: delShip.settingKey, userName: currentUserName() });
        toast('出荷記録を削除しました');
        await reloadData();
      } catch (e) { toast(e.message || String(e), true); }
    } else if (act === 'ship-summary-dest') {
      state.shipSummaryFilter.destination = target.getAttribute('data-dest') || 'ALL';
      renderBody();
    } else if (act === 'export-ship-csv') {
      exportShipmentsCsv();
    } else if (act === 'pick-preset-unit') {
      state.packPresetForm.unitLabel = target.getAttribute('data-unit') || '個';
      renderBody();
    } else if (act === 'save-pack-preset') {
      await handleSavePackPreset();
    } else if (act === 'edit-pack-preset') {
      var pr = state.packPresets.find(function (x) { return x.id === id; });
      if (pr) {
        resetPackPresetForm(pr);
        renderBody();
      }
    } else if (act === 'cancel-edit-preset') {
      resetPackPresetForm();
      renderBody();
    } else if (act === 'delete-pack-preset') {
      var dp = state.packPresets.find(function (x) { return x.id === id; });
      if (!dp || !confirm('プリセット「' + dp.cropName + ' (' + dp.unitLabel + ')」を削除しますか？（過去の出荷記録は残ります）')) return;
      try {
        await callApi('shipAcc_deletePackPreset', { id: dp.id, userName: currentUserName() });
        toast('プリセットを削除しました');
        await reloadData();
      } catch (e) { toast(e.message || String(e), true); }
    // --- 会計（記録一覧・販売・経費・人件費・単価）アクション ---
    } else if (act === 'acc-list-kind') {
      state.accListFilter.kind = target.getAttribute('data-kind') || 'all';
      renderBody();
    } else if (act === 'acc-list-dest') {
      state.accListFilter.destination = target.getAttribute('data-dest') || 'ALL';
      renderBody();
    } else if (act === 'pick-sale-dest') {
      var saleDest = target.getAttribute('data-dest') || '';
      var salePt = findPartnerByName(saleDest);
      state.salesForm.destination = saleDest;
      state.salesForm.partnerId = salePt ? salePt.id : '';
      renderBody();
    } else if (act === 'import-shipments-to-sales') {
      handleImportShipmentsToSales();
    } else if (act === 'step-qty') {
      var delta = Number(target.getAttribute('data-delta')) || 0;
      var cur = parseNum(state.salesForm.quantities[id]) || 0;
      var next = Math.max(0, cur + delta);
      state.salesForm.quantities[id] = next > 0 ? String(next) : '';
      var inp = document.querySelector('[data-slip-qty="' + id + '"]');
      if (inp) inp.value = state.salesForm.quantities[id];
      var unit = state.unitPrices.find(function (u) { return u.id === id; });
      var subEl = document.querySelector('[data-slip-sub="' + id + '"]');
      if (subEl && unit) {
        var effP = getEffectiveSalePrice(unit);
        subEl.textContent = next > 0 ? yen(Math.round(effP * next)) : '—';
      }
      if (inp && inp.closest('.shipacc-slip-row')) {
        inp.closest('.shipacc-slip-row').classList.toggle('has-qty', next > 0);
      }
      if ((cur === 0 && next > 0) || (cur > 0 && next === 0)) {
        renderBody();
      } else {
        updateSlipTotalDom();
      }
    } else if (act === 'add-custom-line') {
      state.salesForm.customLines.push(createCustomSaleLine());
      renderBody();
    } else if (act === 'remove-custom-line') {
      var uid = target.getAttribute('data-uid');
      state.salesForm.customLines = state.salesForm.customLines.filter(function (c) { return c.uid !== uid; });
      renderBody();
    } else if (act === 'save-sales') {
      await handleSaveSales();
    } else if (act === 'edit-sale') {
      var sale = state.sales.find(function (s) { return s.id === id; });
      if (sale) openSaleEditModal(sale);
    } else if (act === 'delete-sale') {
      var delSale = state.sales.find(function (s) { return s.id === id; });
      if (!delSale || !confirm('「' + delSale.itemName + ' (' + yen(delSale.totalAmount) + ')」を削除しますか？')) return;
      try {
        await callApi('shipAcc_deleteSale', { id: delSale.id, settingKey: delSale.settingKey, userName: currentUserName() });
        toast('売上記録を削除しました');
        await reloadData();
      } catch (e) { toast(e.message || String(e), true); }
    } else if (act === 'pick-exp-cat') {
      state.expenseForm.category = target.getAttribute('data-cat') || EXPENSE_CATEGORIES[0];
      renderBody();
    } else if (act === 'save-expense') {
      await handleSaveExpense();
    } else if (act === 'cancel-edit-expense') {
      resetExpenseForm();
      state.accView = 'list';
      renderBody();
    } else if (act === 'edit-expense') {
      var exp = state.expenses.find(function (e) { return e.id === id; });
      if (!exp) return;
      if (exp.expenseKind === 'labor') {
        openLaborEditModal(exp);
      } else {
        resetExpenseForm(exp);
        state.section = 'accounting';
        state.tab = 'list';
        state.accView = 'add-expense';
        renderAll();
      }
    } else if (act === 'delete-expense') {
      var delExp = state.expenses.find(function (e) { return e.id === id; });
      if (!delExp || !confirm('「' + (delExp.title || delExp.category) + ' (' + yen(delExp.amount) + ')」を削除しますか？')) return;
      try {
        await callApi('shipAcc_deleteExpense', { id: delExp.id, settingKey: delExp.settingKey, userName: currentUserName() });
        toast('記録を削除しました');
        await reloadData();
      } catch (e) { toast(e.message || String(e), true); }
    } else if (act === 'set-labor-days') {
      var rk = target.getAttribute('data-key');
      var dv = target.getAttribute('data-days') || '1';
      state.laborForm.checks[rk] = true;
      state.laborForm.days[rk] = dv;
      renderBody();
    } else if (act === 'pick-attendance-members') {
      await handlePickAttendanceMembers();
    } else if (act === 'save-labor-batch') {
      await handleSaveLaborBatch();
    } else if (act === 'toggle-salary-settings') {
      state.laborForm.settingsOpen = !state.laborForm.settingsOpen;
      renderBody();
    } else if (act === 'add-ext-member') {
      var nm = String(state.laborForm.newMemberName || '').trim();
      var sal = parseNum(state.laborForm.newMemberSalary) || 0;
      if (!nm) { toast('メンバー名を入力してください', true); return; }
      var newKey = 'ext:new_' + Date.now().toString(36);
      state.laborForm.salaryDraft[newKey] = {
        id: 'sms-' + Date.now().toString(36),
        memberId: '',
        memberName: nm,
        monthlySalary: sal > 0 ? String(sal) : '',
        note: '',
        isExternal: true
      };
      state.laborForm.checks[newKey] = false;
      state.laborForm.days[newKey] = '1';
      state.laborForm.newMemberName = '';
      state.laborForm.newMemberSalary = '';
      await handleSaveSalaries();
    } else if (act === 'remove-ext-member') {
      var rmKey = target.getAttribute('data-key');
      delete state.laborForm.salaryDraft[rmKey];
      await handleSaveSalaries();
    } else if (act === 'save-salaries') {
      await handleSaveSalaries();
    } else if (act === 'pick-unit-label') {
      state.unitForm.unitLabel = target.getAttribute('data-unit') || '個';
      renderBody();
    } else if (act === 'unit-dest-filter') {
      state.unitForm.destFilter = target.getAttribute('data-dest') || 'ALL';
      renderBody();
    } else if (act === 'save-unit') {
      await handleSaveUnitPrice();
    } else if (act === 'edit-unit') {
      var u = state.unitPrices.find(function (x) { return x.id === id; });
      if (u) {
        resetUnitForm(u);
        renderBody();
      }
    } else if (act === 'cancel-edit-unit') {
      resetUnitForm();
      renderBody();
    } else if (act === 'delete-unit') {
      var du = state.unitPrices.find(function (x) { return x.id === id; });
      if (!du || !confirm('単価「' + du.itemName + '」を削除しますか？（過去の売上記録は残ります）')) return;
      try {
        await callApi('shipAcc_deleteUnitPrice', { id: du.id, userName: currentUserName() });
        toast('単価を削除しました');
        await reloadData();
      } catch (e) { toast(e.message || String(e), true); }
    } else if (act === 'sukitoku-toggle-cred') {
      state.sukitokuUi.credOpen = !state.sukitokuUi.credOpen;
      renderBody();
    } else if (act === 'sukitoku-toggle-import') {
      state.sukitokuUi.importOpen = !state.sukitokuUi.importOpen;
      renderBody();
    } else if (act === 'sukitoku-save-cred') {
      await handleSukitokuSaveCred();
    } else if (act === 'sukitoku-clear-cred') {
      await handleSukitokuClearCred();
    } else if (act === 'sukitoku-sync') {
      await handleSukitokuSync();
    } else if (act === 'sukitoku-import-text') {
      await handleSukitokuImportText();
    } else if (act === 'sukitoku-to-sales') {
      await handleSyncSukitokuToSales();
    } else if (act === 'sukitoku-export-csv') {
      exportSukitokuCsv();
    } else if (act === 'sukitoku-store-sort') {
      state.sukitokuUi.storeSort = target.getAttribute('data-sort') || 'rank';
      renderBody();
    } else if (act === 'sukitoku-delete-rec') {
      var skId = target.getAttribute('data-id') || '';
      var skYm = target.getAttribute('data-ym') || (state.ym !== 'ALL' ? state.ym : jstNow().ym);
      if (!skId || !confirm('このすきとく明細を削除しますか？')) return;
      try {
        await callApi('shipAcc_sukitokuDeleteRecord', { id: skId, ym: skYm, userName: currentUserName() });
        toast('明細を削除しました');
        await reloadData();
      } catch (e) { toast(e.message || String(e), true); }
    } else if (act === 'sukitoku-clear-month') {
      if (!state.ym || state.ym === 'ALL') {
        toast('対象月（YYYY-MM）を選択してから削除してください', true);
        return;
      }
      if (!confirm(formatYmLabel(state.ym) + ' のすきとく取り込み明細をすべて削除しますか？')) return;
      try {
        await callApi('shipAcc_sukitokuDeleteRecord', { id: '__CLEAR_MONTH__', ym: state.ym, userName: currentUserName() });
        toast(formatYmLabel(state.ym) + ' のすきとく明細を削除しました');
        await reloadData();
      } catch (e) { toast(e.message || String(e), true); }
    } else if (act === 'export-csv') {
      exportCsv();
    } else if (act === 'toggle-pick-lot' || act === 'set-lot-alloc-mode' || act === 'toggle-lot-showall') {
      var lScope = target.getAttribute('data-lot-scope') || '';
      var lKey = target.getAttribute('data-lot-key') || '';
      var allocObj = null;
      if (lScope === 'ship') {
        if (!state.shipForm.lotAllocations) state.shipForm.lotAllocations = {};
        if (!state.shipForm.lotAllocations[lKey]) state.shipForm.lotAllocations[lKey] = { mode: 'auto', items: [], showAll: false };
        allocObj = state.shipForm.lotAllocations[lKey];
      } else if (lScope === 'sale') {
        if (!state.salesForm.lineLots) state.salesForm.lineLots = {};
        if (!state.salesForm.lineLots[lKey]) state.salesForm.lineLots[lKey] = { shipmentIds: [], alloc: { mode: 'auto', items: [], showAll: false } };
        if (!state.salesForm.lineLots[lKey].alloc) state.salesForm.lineLots[lKey].alloc = { mode: 'auto', items: [], showAll: false };
        allocObj = state.salesForm.lineLots[lKey].alloc;
      } else if (lScope === 'ja' && state.jaSlip) {
        if (!state.jaSlip.lotAlloc) state.jaSlip.lotAlloc = { mode: 'auto', items: [], showAll: false };
        allocObj = state.jaSlip.lotAlloc;
      }
      if (allocObj) {
        if (act === 'toggle-pick-lot') {
          toggleLotInAllocState(allocObj, target.getAttribute('data-lot-id') || '');
        } else if (act === 'set-lot-alloc-mode') {
          allocObj.mode = target.getAttribute('data-mode') || 'auto';
        } else if (act === 'toggle-lot-showall') {
          allocObj.showAll = !allocObj.showAll;
        }
        renderBody();
      }
    } else if (act === 'open-quick-lot') {
      var qScope = target.getAttribute('data-lot-scope') || 'tab';
      var qKey = target.getAttribute('data-lot-key') || '';
      var qCrop = target.getAttribute('data-crop') || '';
      var qDate = target.getAttribute('data-date') || jstNow().ymd;
      openLotQuickModal({
        cropName: qCrop,
        harvestDate: qDate,
        onCreated: function (createdLot) {
          if (!createdLot || !createdLot.lotId) return;
          if (qScope === 'ship' && qKey) {
            if (!state.shipForm.lotAllocations) state.shipForm.lotAllocations = {};
            if (!state.shipForm.lotAllocations[qKey]) state.shipForm.lotAllocations[qKey] = { mode: 'auto', items: [], showAll: false };
            toggleLotInAllocState(state.shipForm.lotAllocations[qKey], createdLot.lotId);
            renderBody();
          } else if (qScope === 'sale' && qKey) {
            if (!state.salesForm.lineLots) state.salesForm.lineLots = {};
            if (!state.salesForm.lineLots[qKey]) state.salesForm.lineLots[qKey] = { shipmentIds: [], alloc: { mode: 'auto', items: [], showAll: false } };
            toggleLotInAllocState(state.salesForm.lineLots[qKey].alloc, createdLot.lotId);
            renderBody();
          } else if (qScope === 'ja' && state.jaSlip) {
            if (!state.jaSlip.lotAlloc) state.jaSlip.lotAlloc = { mode: 'auto', items: [], showAll: false };
            toggleLotInAllocState(state.jaSlip.lotAlloc, createdLot.lotId);
            renderBody();
          }
        }
      });
    } else if (act === 'edit-quick-lot') {
      var eLotId = target.getAttribute('data-lot-id') || '';
      var eLot = getLotById(eLotId);
      if (eLot) openLotQuickModal({ lot: eLot });
    } else if (act === 'delete-quick-lot') {
      var dLotId = target.getAttribute('data-lot-id') || '';
      var dLot = getLotById(dLotId);
      if (!dLot || !confirm('収穫ロット「' + dLotId + '（' + (dLot.fieldName || '') + ' / ' + (dLot.cropName || '') + '）」を削除しますか？')) return;
      try {
        await callApi('shipAcc_deleteLot', { id: dLot.id, lotId: dLot.lotId, userName: currentUserName() });
        toast('収穫ロットを削除しました');
        await reloadData();
      } catch (e) { toast(e.message || String(e), true); }
    } else if (act === 'field-rate-subview') {
      state.fieldRateFilter.subView = target.getAttribute('data-subview') === 'lots' ? 'lots' : 'fields';
      renderBody();
    } else if (act === 'toggle-field-rate-expand') {
      var fName = target.getAttribute('data-field') || '';
      state.fieldRateFilter.expandedField = (state.fieldRateFilter.expandedField === fName) ? '' : fName;
      renderBody();
    } else if (act === 'export-field-rates-csv') {
      exportFieldRatesCsv();
    }
  }

  function onModalInput(ev) {
    var t = ev.target;
    if (!t) return;

    if (t.hasAttribute('data-partner-field')) {
      var ptKey = t.getAttribute('data-partner-field');
      state.partnerForm[ptKey] = t.value;
      if (ptKey === 'filter') {
        var ptPos = t.selectionStart;
        renderBody();
        var ptRe = document.querySelector('[data-partner-field="filter"]');
        if (ptRe) { ptRe.focus(); try { ptRe.setSelectionRange(ptPos, ptPos); } catch (e) {} }
      }
    } else if (t.hasAttribute('data-ship-list-search')) {
      state.shipListFilter.q = t.value;
      var slPos = t.selectionStart;
      renderBody();
      var slRe = document.querySelector('[data-ship-list-search]');
      if (slRe) { slRe.focus(); try { slRe.setSelectionRange(slPos, slPos); } catch (e) {} }
    } else if (t.hasAttribute('data-acc-list-search')) {
      state.accListFilter.q = t.value;
      var alPos = t.selectionStart;
      renderBody();
      var alRe = document.querySelector('[data-acc-list-search]');
      if (alRe) { alRe.focus(); try { alRe.setSelectionRange(alPos, alPos); } catch (e) {} }
    // --- 出荷記録入力 ---
    } else if (t.hasAttribute('data-ship-preset-field')) {
      var pf = t.getAttribute('data-ship-preset-field');
      var pid = t.getAttribute('data-id');
      var preset = state.packPresets.find(function (p) { return p.id === pid; });
      if (!preset) return;
      var cur = state.shipForm.presetInputs[pid] || {
        quantity: '',
        unitLabel: preset.unitLabel || '個',
        packCount: String(preset.packCount != null ? preset.packCount : 1)
      };
      cur[pf] = t.value;
      state.shipForm.presetInputs[pid] = cur;
      var q = parseNum(cur.quantity) || 0;
      var pk = parseNum(cur.packCount);
      var pcsEl = document.querySelector('[data-ship-pieces="' + pid + '"]');
      if (pcsEl) {
        pcsEl.textContent = (q > 0 && pk != null && pk > 0)
          ? ('計 ' + fmtQty(Math.round(q * pk * 1000) / 1000) + '個')
          : '—';
      }
      if (t.closest('.shipacc-ship-row')) {
        t.closest('.shipacc-ship-row').classList.toggle('has-qty', q > 0);
      }
      updateShipTotalDom();
    } else if (t.hasAttribute('data-ship-meta')) {
      var smKey = t.getAttribute('data-ship-meta');
      state.shipForm[smKey] = t.value;
      if (smKey === 'filter') {
        var posS = t.selectionStart;
        renderBody();
        var reS = document.querySelector('[data-ship-meta="filter"]');
        if (reS) { reS.focus(); try { reS.setSelectionRange(posS, posS); } catch (e) {} }
      }
    } else if (t.hasAttribute('data-ship-custom-field')) {
      var scf = t.getAttribute('data-ship-custom-field');
      var scUid = t.getAttribute('data-uid');
      var sLine = (state.shipForm.customLines || []).find(function (c) { return c.uid === scUid; });
      if (sLine) {
        sLine[scf] = t.type === 'checkbox' ? !!t.checked : t.value;
        var spEl = document.querySelector('[data-ship-custom-pieces="' + scUid + '"]');
        if (spEl) {
          var sq = parseNum(sLine.quantity) || 0;
          var spk = sLine.packCount === '' ? 1 : (parseNum(sLine.packCount) || 0);
          var spcs = (sq > 0 && spk > 0) ? Math.round(sq * spk * 1000) / 1000 : 0;
          spEl.textContent = '総個数: ' + fmtQty(spcs) + '個';
        }
        updateShipTotalDom();
      }
    } else if (t.hasAttribute('data-ship-summary-search')) {
      state.shipSummaryFilter.crop = t.value;
      var ssPos = t.selectionStart;
      renderBody();
      var ssRe = document.querySelector('[data-ship-summary-search]');
      if (ssRe) { ssRe.focus(); try { ssRe.setSelectionRange(ssPos, ssPos); } catch (e) {} }
    } else if (t.hasAttribute('data-preset-field')) {
      var prKey = t.getAttribute('data-preset-field');
      state.packPresetForm[prKey] = t.value;
      if (prKey === 'filter') {
        var ppos = t.selectionStart;
        renderBody();
        var pre = document.querySelector('[data-preset-field="filter"]');
        if (pre) { pre.focus(); try { pre.setSelectionRange(ppos, ppos); } catch (e) {} }
      }
    // --- 会計（販売・経費・人件費・単価）入力 ---
    } else if (t.hasAttribute('data-slip-qty') || t.hasAttribute('data-slip-price')) {
      var uid = t.getAttribute('data-slip-qty') || t.getAttribute('data-slip-price');
      if (t.hasAttribute('data-slip-qty')) {
        state.salesForm.quantities[uid] = t.value;
      } else {
        state.salesForm.prices[uid] = t.value;
      }
      var qSale = parseNum(state.salesForm.quantities[uid]) || 0;
      var unit = state.unitPrices.find(function (u) { return u.id === uid; });
      var subEl = document.querySelector('[data-slip-sub="' + uid + '"]');
      if (subEl && unit) {
        var effP = getEffectiveSalePrice(unit);
        subEl.textContent = qSale > 0 ? yen(Math.round(effP * qSale)) : '—';
      }
      if (t.closest('.shipacc-slip-row')) t.closest('.shipacc-slip-row').classList.toggle('has-qty', qSale > 0);
      updateSlipTotalDom();
    } else if (t.hasAttribute('data-sales-meta')) {
      var sfKey = t.getAttribute('data-sales-meta');
      state.salesForm[sfKey] = t.value;
      if (sfKey === 'filter') {
        var pos = t.selectionStart;
        renderBody();
        var re = document.querySelector('[data-sales-meta="filter"]');
        if (re) { re.focus(); try { re.setSelectionRange(pos, pos); } catch (e) {} }
      }
    } else if (t.hasAttribute('data-custom-field')) {
      var cf = t.getAttribute('data-custom-field');
      var cUid = t.getAttribute('data-uid');
      var line = (state.salesForm.customLines || []).find(function (c) { return c.uid === cUid; });
      if (line) {
        line[cf] = t.type === 'checkbox' ? !!t.checked : t.value;
        if (cf === 'itemName' && !line.cropName) {
          line.cropName = t.value;
        }
        var cSubEl = document.querySelector('[data-custom-sub="' + cUid + '"]');
        if (cSubEl) {
          var cq = parseNum(line.quantity) || 0;
          var cp = parseNum(line.unitPrice) || 0;
          cSubEl.textContent = '小計: ' + yen(cq > 0 && cp >= 0 ? Math.round(cq * cp) : 0);
        }
        updateSlipTotalDom();
      }
    } else if (t.hasAttribute('data-exp-field')) {
      state.expenseForm[t.getAttribute('data-exp-field')] = t.value;
    } else if (t.hasAttribute('data-labor-days')) {
      var rk = t.getAttribute('data-labor-days');
      state.laborForm.days[rk] = t.value;
      var dVal = parseNum(t.value) || 0;
      if (dVal > 0) state.laborForm.checks[rk] = true;
      var chkEl = document.querySelector('[data-labor-check="' + rk + '"]');
      if (chkEl) chkEl.checked = !!state.laborForm.checks[rk];
      var row = buildSalaryRows().find(function (r) { return r.rowKey === rk; });
      var sd = state.laborForm.salaryDraft[rk];
      var m = parseNum(sd ? sd.monthlySalary : (row && row.monthlySalary)) || (row ? row.monthlySalary : 0);
      var sub = state.laborForm.checks[rk] && m > 0 && dVal > 0 ? calcLaborAmount(m, dVal) : 0;
      var lSubEl = document.querySelector('[data-labor-sub="' + rk + '"]');
      if (lSubEl) lSubEl.textContent = sub > 0 ? yen(sub) : '—';
      updateLaborTotalDom();
    } else if (t.hasAttribute('data-labor-meta')) {
      state.laborForm[t.getAttribute('data-labor-meta')] = t.value;
      updateLaborTotalDom();
    } else if (t.hasAttribute('data-salary-input')) {
      var srk = t.getAttribute('data-salary-input');
      if (state.laborForm.salaryDraft[srk]) {
        state.laborForm.salaryDraft[srk].monthlySalary = t.value;
        var dailyEl = document.querySelector('[data-salary-daily="' + srk + '"]');
        if (dailyEl) dailyEl.textContent = '日額(÷30日): ' + yen(dailyRateFromMonthly(parseNum(t.value) || 0));
        updateLaborTotalDom();
      }
    } else if (t.hasAttribute('data-unit-field')) {
      var ufKey = t.getAttribute('data-unit-field');
      state.unitForm[ufKey] = t.value;
      if (ufKey === 'filter') {
        var upos = t.selectionStart;
        renderBody();
        var ure = document.querySelector('[data-unit-field="filter"]');
        if (ure) { ure.focus(); try { ure.setSelectionRange(upos, upos); } catch (e) {} }
      }
    } else if (t.hasAttribute('data-ja-meta')) {
      if (state.jaSlip) {
        state.jaSlip[t.getAttribute('data-ja-meta')] = t.value;
      }
    } else if (t.hasAttribute('data-ja-row-field')) {
      if (state.jaSlip) {
        var jField = t.getAttribute('data-ja-row-field');
        var jUid = t.getAttribute('data-uid');
        var jRow = (state.jaSlip.rows || []).find(function (r) { return r.uid === jUid; });
        if (jRow) {
          jRow[jField] = jField === 'size' ? normalizeJaSize(t.value) : t.value;
          updateJaSlipTotalsDom();
        }
      }
    } else if (t.hasAttribute('data-ja-pack-size')) {
      if (state.jaSlip) {
        var pSizeKey = normalizeJaSize(t.getAttribute('data-ja-pack-size'));
        state.jaSlip.packEdits[pSizeKey] = t.value;
        updateJaSlipTotalsDom();
      }
    } else if (t.hasAttribute('data-ja-row-price')) {
      if (state.jaSlip) {
        var prUid = t.getAttribute('data-ja-row-price');
        state.jaSlip.prices[prUid] = t.value;
        updateJaSlipTotalsDom();
      }
    } else if (t.hasAttribute('data-jasize-field')) {
      if (state.jaSizeForm) state.jaSizeForm[t.getAttribute('data-jasize-field')] = t.value;
    } else if (t.hasAttribute('data-jasize-pack')) {
      if (state.jaSizeForm) {
        state.jaSizeForm.packs[t.getAttribute('data-jasize-pack')] = t.value;
      }
    } else if (t.hasAttribute('data-sukitoku-ui')) {
      state.sukitokuUi[t.getAttribute('data-sukitoku-ui')] = t.value;
    } else if (t.hasAttribute('data-lot-manual-pcs')) {
      var mScope = t.getAttribute('data-lot-scope') || '';
      var mKey = t.getAttribute('data-lot-key') || '';
      var mLid = t.getAttribute('data-lot-id') || '';
      var mAlloc = null;
      if (mScope === 'ship') mAlloc = state.shipForm.lotAllocations && state.shipForm.lotAllocations[mKey];
      else if (mScope === 'sale') mAlloc = state.salesForm.lineLots && state.salesForm.lineLots[mKey] && state.salesForm.lineLots[mKey].alloc;
      else if (mScope === 'ja' && state.jaSlip) mAlloc = state.jaSlip.lotAlloc;
      var mItem = mAlloc && (mAlloc.items || []).find(function (x) { return x.lotId === mLid; });
      if (mItem) mItem.usedPieces = t.value;
    }
  }

  async function onModalChange(ev) {
    var t = ev.target;
    if (!t) return;
    if (t.hasAttribute('data-ja-slip-photo')) {
      var jaFiles = t.files;
      if (jaFiles && jaFiles.length) {
        await handleJaSlipPhoto(jaFiles[0]);
      }
    } else if (t.hasAttribute('data-ja-meta')) {
      if (state.jaSlip) {
        var jmKey = t.getAttribute('data-ja-meta');
        state.jaSlip[jmKey] = t.value;
        if (jmKey === 'cropName') {
          state.jaSlip.packEdits = {};
          prefillJaPrices(state.jaSlip, true);
          renderBody();
        } else if (jmKey === 'destination') {
          prefillJaPrices(state.jaSlip, true);
          renderBody();
        } else if (jmKey === 'shipDate') {
          renderBody();
        }
      }
    } else if (t.hasAttribute('data-ja-row-field')) {
      if (state.jaSlip) {
        var jcf = t.getAttribute('data-ja-row-field');
        var jcUid = t.getAttribute('data-uid');
        var jcRow = (state.jaSlip.rows || []).find(function (r) { return r.uid === jcUid; });
        if (jcRow && (jcf === 'grade' || jcf === 'size')) {
          jcRow[jcf] = jcf === 'size' ? normalizeJaSize(t.value) : t.value;
          prefillJaPrices(state.jaSlip, true);
          renderBody();
        }
      }
    } else if (t.hasAttribute('data-ja-check')) {
      if (state.jaSlip) {
        state.jaSlip[t.getAttribute('data-ja-check')] = !!t.checked;
      }
    } else if (t.hasAttribute('data-photo-target')) {
      var pTarget = t.getAttribute('data-photo-target');
      var files = t.files;
      if (!files || !files.length) return;
      try {
        if (pTarget === 'sales') {
          state.salesForm.photos = await filesToDataUrls(files, state.salesForm.photos);
        } else {
          state.expenseForm.photos = await filesToDataUrls(files, state.expenseForm.photos);
        }
        renderBody();
      } catch (e) {
        toast(e.message || String(e), true);
      }
    } else if (t.hasAttribute('data-ship-dest-select')) {
      var sdVal = t.value || '';
      var sPt = findPartnerByName(sdVal);
      state.shipForm.destination = sdVal;
      state.shipForm.partnerId = sPt ? sPt.id : '';
      renderBody();
    } else if (t.hasAttribute('data-sales-dest-select')) {
      var adVal = t.value || '';
      var aPt = findPartnerByName(adVal);
      state.salesForm.destination = adVal;
      state.salesForm.partnerId = aPt ? aPt.id : '';
      renderBody();
    } else if (t.hasAttribute('data-preset-dest-select')) {
      state.packPresetForm.destination = t.value || '';
    } else if (t.hasAttribute('data-unit-dest-select')) {
      state.unitForm.destination = t.value || '';
    } else if (t.hasAttribute('data-ship-meta')) {
      var smChg = t.getAttribute('data-ship-meta');
      state.shipForm[smChg] = t.value;
      if (smChg === 'shipDate') renderBody();
    } else if (t.hasAttribute('data-ship-preset-field')) {
      if (t.getAttribute('data-ship-preset-field') === 'quantity') renderBody();
    } else if (t.hasAttribute('data-ship-custom-field') && t.type !== 'checkbox') {
      var scChg = t.getAttribute('data-ship-custom-field');
      if (scChg === 'cropName' || scChg === 'quantity') renderBody();
    } else if (t.hasAttribute('data-slip-qty')) {
      renderBody();
    } else if (t.hasAttribute('data-custom-field') && t.type !== 'checkbox') {
      var cChg = t.getAttribute('data-custom-field');
      if (cChg === 'itemName' || cChg === 'quantity') renderBody();
    } else if (t.hasAttribute('data-field-rate-filter')) {
      state.fieldRateFilter[t.getAttribute('data-field-rate-filter')] = t.value;
      renderBody();
    } else if (t.hasAttribute('data-field-rate-check')) {
      state.fieldRateFilter[t.getAttribute('data-field-rate-check')] = !!t.checked;
      renderBody();
    } else if (t.hasAttribute('data-sales-meta')) {
      var sfChg = t.getAttribute('data-sales-meta');
      state.salesForm[sfChg] = t.value;
      if (sfChg === 'saleDate') renderBody();
    } else if (t.hasAttribute('data-labor-check')) {
      var rk = t.getAttribute('data-labor-check');
      state.laborForm.checks[rk] = !!t.checked;
      renderBody();
    } else if (t.hasAttribute('data-ship-meta-check')) {
      state.shipForm[t.getAttribute('data-ship-meta-check')] = !!t.checked;
      renderBody();
    } else if (t.hasAttribute('data-sales-meta-check')) {
      state.salesForm[t.getAttribute('data-sales-meta-check')] = !!t.checked;
      renderBody();
    } else if (t.hasAttribute('data-ship-custom-field') && t.type === 'checkbox') {
      var scUid = t.getAttribute('data-uid');
      var sLine = (state.shipForm.customLines || []).find(function (c) { return c.uid === scUid; });
      if (sLine) sLine[t.getAttribute('data-ship-custom-field')] = !!t.checked;
    } else if (t.hasAttribute('data-custom-field') && t.type === 'checkbox') {
      var uid = t.getAttribute('data-uid');
      var line = (state.salesForm.customLines || []).find(function (c) { return c.uid === uid; });
      if (line) line[t.getAttribute('data-custom-field')] = !!t.checked;
    } else if (t.hasAttribute('data-sukitoku-filter')) {
      state.sukitokuUi[t.getAttribute('data-sukitoku-filter')] = t.value;
      renderBody();
    }
  }

  // ------------------------------------------------------------------
  // Public API
  // ------------------------------------------------------------------
  async function openShippingAccountingModal(opts) {
    opts = opts || {};
    var modal = ensureModalElement();
    if (opts.section === 'shipping' || opts.section === 'accounting') {
      state.section = opts.section;
    }
    if (opts.tab) {
      if (opts.tab === 'entry') {
        state.section = 'shipping';
        state.shipTab = 'list';
        state.shipView = 'add';
      } else if (opts.tab === 'presets') {
        state.section = 'shipping';
        state.shipTab = 'presets';
      } else if (opts.tab === 'partners') {
        if (state.section === 'accounting') state.tab = 'partners';
        else state.shipTab = 'partners';
      } else if (opts.tab === 'ja-slip') {
        resetJaSlip();
        state.section = 'accounting';
        state.tab = 'list';
        state.accView = 'ja-slip';
      } else if (opts.tab === 'sales') {
        state.section = 'accounting';
        state.tab = 'list';
        state.accView = 'add-sale';
      } else if (opts.tab === 'expenses') {
        state.section = 'accounting';
        state.tab = 'list';
        state.accView = 'add-expense';
      } else if (opts.tab === 'labor') {
        state.section = 'accounting';
        state.tab = 'list';
        state.accView = 'add-labor';
      } else if (opts.tab === 'units') {
        state.section = 'accounting';
        state.tab = 'units';
      } else if (opts.tab === 'summary') {
        if (opts.section === 'shipping') state.shipTab = 'summary';
        else {
          state.section = 'accounting';
          state.tab = 'summary';
        }
      } else if (opts.tab === 'sukitoku') {
        if (state.section === 'accounting') state.tab = 'sukitoku';
        else state.shipTab = 'sukitoku';
      } else if (opts.tab === 'field-rates') {
        if (state.section === 'accounting') state.tab = 'field-rates';
        else state.shipTab = 'field-rates';
      } else if (opts.tab === 'list') {
        if (state.section === 'accounting') {
          state.tab = 'list';
          state.accView = 'list';
        } else {
          state.shipTab = 'list';
          state.shipView = 'list';
        }
      }
    } else {
      state.shipView = 'list';
      state.accView = 'list';
      if (!opts.section) {
        state.shipTab = 'list';
        state.tab = 'list';
      } else if (opts.section === 'shipping') {
        state.shipTab = 'list';
      } else if (opts.section === 'accounting') {
        state.tab = 'list';
      }
    }
    if (opts.ym) state.ym = opts.ym;
    state.open = true;
    modal.style.display = 'flex';
    ensureForms();
    await reloadData();
  }

  function closeShippingAccountingModal() {
    closeSubModal();
    var modal = document.getElementById(MODAL_ID);
    if (modal) modal.style.display = 'none';
    state.open = false;
  }

  global.openShippingAccountingModal = openShippingAccountingModal;
  global.closeShippingAccountingModal = closeShippingAccountingModal;
  global.PassionMapShippingAccounting = {
    open: openShippingAccountingModal,
    close: closeShippingAccountingModal,
    reload: reloadData,
    computeSukitokuAnalytics: computeSukitokuAnalytics,
    parseSukitokuTableText: parseSukitokuTableText,
    calcPriceRecommendation: calcPriceRecommendation,
    buildJaShareText: buildJaShareText
  };
})(typeof window !== 'undefined' ? window : this);
