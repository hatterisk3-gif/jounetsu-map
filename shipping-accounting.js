/**
 * 出荷会計記録（schedule.html 組み込み）
 * 最上位タブで「出荷記録」と「会計」を分離：
 * 1. 出荷記録（shipping）
 *    - 出荷登録：日付・出荷先別に作物の出荷個数（単位と入り数設定可）を登録し総合個数を自動計算
 *    - 日付別・総合個数：日付別・出荷先別・作物別の総合個数集計・マトリクス・履歴・CSV出力
 *    - 単位・入り数設定：作物×出荷先ごとの単位と入り数プリセット管理
 * 2. 会計（accounting）
 *    - 販売・売上：出荷先別で作物の販売個数と単価を入力・計算（単価その場編集・出荷記録読込連携・伝票写真）
 *    - 領収書・経費：レシート・領収書撮影/選択・金額・費目
 *    - 人件費：メンバー月給設定、月給÷30日×日数、出勤記録連動
 *    - 単価設定：品目・作物・出荷先・単価・単位マスタ
 *    - 集計・履歴：売上・経費・収支・出荷先別/品目別/費目別/日別・履歴・CSV出力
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
  var UNIT_PRESETS = ['個', '箱', 'ケース', '袋', 'パック', '束', 'kg', 'ネット', 'コンテナ'];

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

  function downscaleDataUrl(dataUrl) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth || img.width || 1;
        var h = img.naturalHeight || img.height || 1;
        var scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(w, h, 1));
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
    shipTab: 'entry',    // entry | summary | presets
    tab: 'sales',        // sales | expenses | labor | units | summary
    unitPrices: [],
    sales: [],
    expenses: [],
    packPresets: [],
    shipments: [],
    memberSalaries: [],
    members: [],
    crops: [],
    destinations: [],
    shipForm: null,
    packPresetForm: null,
    shipSummaryFilter: { destination: 'ALL', crop: '' },
    salesForm: null,
    expenseForm: null,
    laborForm: null,
    unitForm: null,
    summaryFilter: { kind: 'all', q: '' }
  };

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
    (state.shipments || []).forEach(function (s) { add(s.cropName); });
    (state.unitPrices || []).forEach(function (u) { add(u.cropName); });
    (state.sales || []).forEach(function (s) { add(s.cropName); });
    return out;
  }

  function resetShipForm(keepMeta) {
    var prevDate = keepMeta && state.shipForm ? state.shipForm.shipDate : jstNow().ymd;
    var prevDest = keepMeta && state.shipForm ? state.shipForm.destination : '';
    var prevFilter = keepMeta && state.shipForm ? state.shipForm.listDestFilter : 'ALL';
    state.shipForm = {
      shipDate: prevDate || jstNow().ymd,
      destination: prevDest || '',
      note: '',
      filter: '',
      showAllPresets: false,
      presetInputs: {},
      customLines: [],
      listDestFilter: prevFilter || 'ALL'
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

  function resetSalesForm(keepMeta) {
    var prevDate = keepMeta && state.salesForm ? state.salesForm.saleDate : jstNow().ymd;
    var prevDest = keepMeta && state.salesForm ? state.salesForm.destination : '';
    var prevListDest = keepMeta && state.salesForm ? state.salesForm.listDestFilter : 'ALL';
    state.salesForm = {
      saleDate: prevDate || jstNow().ymd,
      slipNo: '',
      destination: prevDest || '',
      note: '',
      filter: '',
      showAllUnits: false,
      listDestFilter: prevListDest || 'ALL',
      quantities: {}, // unitPriceId -> string
      prices: {},     // unitPriceId -> string (override)
      customLines: [],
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
    if (!state.salesForm) resetSalesForm();
    if (!state.expenseForm) resetExpenseForm();
    if (!state.laborForm) resetLaborForm();
    if (!state.unitForm) resetUnitForm();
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
        lines.push({
          unitPriceId: u.id,
          itemName: u.itemName,
          cropName: u.cropName,
          destination: sf.destination || u.destination || '',
          unitLabel: u.unitLabel,
          unitPrice: price,
          quantity: q,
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
        lines.push({
          unitPriceId: '',
          itemName: finalName,
          cropName: cn || finalName,
          destination: sf.destination || '',
          unitLabel: String(c.unitLabel || '個').trim() || '個',
          unitPrice: p,
          quantity: q,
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
        { id: 'entry', label: '✏️ 出荷登録' },
        { id: 'summary', label: '📅 日付別・総合個数' },
        { id: 'presets', label: '⚙️ 単位・入り数設定' }
      ];
      host.innerHTML = shipTabs.map(function (t) {
        return '<button type="button" class="shipacc-tab' + (state.shipTab === t.id ? ' active' : '') + '" data-action="switch-ship-tab" data-tab="' + t.id + '">' + esc(t.label) + '</button>';
      }).join('');
      return;
    }
    var tabs = [
      { id: 'sales', label: '💴 販売・売上' },
      { id: 'expenses', label: '🧾 領収書・経費' },
      { id: 'labor', label: '👷 人件費' },
      { id: 'units', label: '🏷️ 単価設定' },
      { id: 'summary', label: '📊 集計・履歴' }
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

  // ==================================================================
  // セクション1: 📦 出荷記録
  // ==================================================================
  function renderShipEntryTab() {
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

    // プリセットが0件または該当なしなら自由入力行を1つ自動準備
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
        return '<div class="shipacc-ship-row' + (q > 0 ? ' has-qty' : '') + '">' +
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
        '</div>';
      }).join('') + '</div>';
    }

    var customHtml = (sf.customLines || []).map(function (c, idx) {
      var q = parseNum(c.quantity) || 0;
      var pack = c.packCount === '' ? 1 : (parseNum(c.packCount) || 0);
      var pcs = (q > 0 && pack > 0) ? Math.round(q * pack * 1000) / 1000 : 0;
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
      '</div>';
    }).join('');

    // 下部履歴（出荷先フィルタ対応）
    var shipDestCounts = {};
    var allListPieces = 0;
    (state.shipments || []).forEach(function (s) {
      allListPieces += Number(s.totalPieces) || 0;
      var d = s.destination || '未設定';
      if (!shipDestCounts[d]) shipDestCounts[d] = 0;
      shipDestCounts[d] += Number(s.totalPieces) || 0;
    });
    var listFilter = sf.listDestFilter || 'ALL';
    var filteredHistory = (state.shipments || []).filter(function (s) {
      if (listFilter === 'ALL') return true;
      return (s.destination || '未設定') === listFilter;
    });
    var listFilterChips = '<div class="shipacc-chips" style="margin-bottom:8px;">' +
      '<button type="button" class="shipacc-chip is-green' + (listFilter === 'ALL' ? ' is-active' : '') + '" data-action="ship-list-dest" data-dest="ALL">すべて (' + esc(fmtQty(allListPieces)) + '個)</button>' +
      Object.keys(shipDestCounts).map(function (d) {
        return '<button type="button" class="shipacc-chip is-green' + (listFilter === d ? ' is-active' : '') + '" data-action="ship-list-dest" data-dest="' + esc(d) + '">' + esc(d) + ' (' + esc(fmtQty(shipDestCounts[d])) + '個)</button>';
      }).join('') +
    '</div>';

    return '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>📦 出荷個数を登録</span>' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="switch-ship-tab" data-tab="presets">⚙️ 単位・入り数設定</button>' +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>出荷日 *</label><input type="date" class="shipacc-input" data-ship-meta="shipDate" value="' + esc(sf.shipDate) + '"></div>' +
          '<div class="shipacc-field"><label>出荷先 *</label><input type="text" class="shipacc-input" list="shipaccDestList" placeholder="例: すきとく市 / JA直売所" data-ship-meta="destination" value="' + esc(sf.destination) + '"></div>' +
          '<div class="shipacc-field"><label>備考（任意）</label><input type="text" class="shipacc-input" placeholder="メモなど" data-ship-meta="note" value="' + esc(sf.note) + '"></div>' +
        '</div>' +
        destChipsHtml +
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
          '<button type="button" class="shipacc-btn shipacc-btn-primary" data-action="save-shipments"' + (state.saving ? ' disabled' : '') + '>' +
            (state.saving ? '記録中...' : '💾 出荷を記録する') +
          '</button>' +
        '</div>' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title"><span>📋 ' + esc(formatYmLabel(state.ym)) + ' の出荷記録（' + filteredHistory.length + '件）</span></div>' +
        listFilterChips +
        renderShipmentList(filteredHistory) +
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
          '<div class="shipacc-field"><label>出荷先（任意・空欄で全出荷先共通）</label><input type="text" class="shipacc-input" list="shipaccDestList" placeholder="例: すきとく市" data-preset-field="destination" value="' + esc(pf.destination) + '"></div>' +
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
      '</div>';
  }

  // ==================================================================
  // セクション2: 💴 会計
  // ==================================================================
  function getMatchingShipmentsForSales() {
    var sf = state.salesForm;
    if (!sf || !sf.saleDate) return [];
    var dest = String(sf.destination || '').trim();
    return (state.shipments || []).filter(function (s) {
      if (s.shipDate !== sf.saleDate) return false;
      if (dest && s.destination && s.destination !== dest) return false;
      return true;
    });
  }

  function renderSalesTab() {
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
        return '<div class="shipacc-slip-row' + (q > 0 ? ' has-qty' : '') + '">' +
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
        '</div>';
      }).join('') + '</div>';
    }

    var customHtml = (sf.customLines || []).map(function (c, idx) {
      var q = parseNum(c.quantity) || 0;
      var p = parseNum(c.unitPrice) || 0;
      var sub = q > 0 && p >= 0 ? Math.round(q * p) : 0;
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
      '</div>';
    }).join('');

    // 売上一覧の出荷先フィルタ
    var saleDestTotals = {};
    var allSalesYen = 0;
    (state.sales || []).forEach(function (s) {
      allSalesYen += Number(s.totalAmount) || 0;
      var d = s.destination || '未設定';
      saleDestTotals[d] = (saleDestTotals[d] || 0) + (Number(s.totalAmount) || 0);
    });
    var listDestFilter = sf.listDestFilter || 'ALL';
    var filteredSales = (state.sales || []).filter(function (s) {
      if (listDestFilter === 'ALL') return true;
      return (s.destination || '未設定') === listDestFilter;
    });
    var filteredSalesYen = 0;
    filteredSales.forEach(function (s) { filteredSalesYen += Number(s.totalAmount) || 0; });

    var saleDestFilterChips = '<div class="shipacc-chips" style="margin-bottom:8px;">' +
      '<button type="button" class="shipacc-chip is-blue' + (listDestFilter === 'ALL' ? ' is-active' : '') + '" data-action="sale-list-dest" data-dest="ALL">すべて (' + esc(yen(allSalesYen)) + ')</button>' +
      Object.keys(saleDestTotals).map(function (d) {
        return '<button type="button" class="shipacc-chip is-blue' + (listDestFilter === d ? ' is-active' : '') + '" data-action="sale-list-dest" data-dest="' + esc(d) + '">' + esc(d) + ' (' + esc(yen(saleDestTotals[d])) + ')</button>';
      }).join('') +
    '</div>';

    var historyHtml = renderSalesList(filteredSales);

    return '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>💴 出荷先別に販売個数・単価を入力</span>' +
          '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="switch-tab" data-tab="units">🏷️ 単価を編集</button>' +
        '</div>' +
        '<div class="shipacc-grid">' +
          '<div class="shipacc-field"><label>販売日（出荷日）*</label><input type="date" class="shipacc-input" data-sales-meta="saleDate" value="' + esc(sf.saleDate) + '"></div>' +
          '<div class="shipacc-field"><label>出荷先</label><input type="text" class="shipacc-input" list="shipaccDestList" placeholder="例: すきとく市 / JA直売所" data-sales-meta="destination" value="' + esc(sf.destination) + '"></div>' +
          '<div class="shipacc-field"><label>伝票番号（任意）</label><input type="text" class="shipacc-input" placeholder="例: 2026-001" data-sales-meta="slipNo" value="' + esc(sf.slipNo) + '"></div>' +
        '</div>' +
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
          '<button type="button" class="shipacc-btn shipacc-btn-primary" id="shipaccSaveSalesBtn" data-action="save-sales"' + (state.saving ? ' disabled' : '') + '>' +
            (state.saving ? '記録中...' : '💾 売上を記録する') +
          '</button>' +
        '</div>' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>📋 ' + esc(formatYmLabel(state.ym)) + ' の売上記録（' + filteredSales.length + '件 / ' + esc(yen(filteredSalesYen)) + '）</span>' +
        '</div>' +
        saleDestFilterChips +
        historyHtml +
      '</div>';
  }

  function renderSalesList(items) {
    if (!items || !items.length) {
      return '<div class="shipacc-empty">この条件の売上記録はまだありません</div>';
    }
    return '<div class="shipacc-list">' + items.map(function (s) {
      var thumbs = (s.slipPhotos || []).map(function (u) {
        return '<img src="' + esc(u) + '" alt="伝票写真" data-action="zoom-photo" data-src="' + esc(u) + '">';
      }).join('');
      return '<div class="shipacc-entry">' +
        '<div class="shipacc-entry-main">' +
          '<div class="shipacc-entry-head">' +
            '<span class="shipacc-badge shipacc-badge-sale">' + esc(s.destination || '売上') + '</span>' +
            '<span class="shipacc-entry-title">' + esc(s.itemName) + '</span>' +
            '<span style="font-size:12px;color:#475569;">' + esc(s.saleDate) + '</span>' +
          '</div>' +
          '<div class="shipacc-entry-meta">' +
            esc(fmtQty(s.quantity)) + esc(s.unitLabel) + ' × ' + esc(yen(s.unitPrice)) +
            (s.slipNo ? ' ／ 伝票: ' + esc(s.slipNo) : '') +
            (s.note ? ' ／ ' + esc(s.note) : '') +
            (s.recordedBy ? ' （記録: ' + esc(s.recordedBy) + '）' : '') +
          '</div>' +
          (thumbs ? '<div class="shipacc-entry-thumbs">' + thumbs + '</div>' : '') +
        '</div>' +
        '<div class="shipacc-entry-right">' +
          '<div class="shipacc-amount is-sale">+' + esc(yen(s.totalAmount)) + '</div>' +
          '<div class="shipacc-entry-btns">' +
            '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-sale" data-id="' + esc(s.id) + '">編集</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-sale" data-id="' + esc(s.id) + '">削除</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  function renderExpensesTab() {
    var ef = state.expenseForm;
    var receiptList = (state.expenses || []).filter(function (e) { return e.expenseKind !== 'labor'; });
    var catChips = EXPENSE_CATEGORIES.map(function (c) {
      return '<button type="button" class="shipacc-chip' + (ef.category === c ? ' is-active' : '') + '" data-action="pick-exp-cat" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');

    return '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>' + (ef.id ? '✏️ 経費を編集' : '🧾 レシート・領収書・経費を記録') + '</span>' +
          (ef.id ? '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="cancel-edit-expense">新規入力へ戻る</button>' : '') +
        '</div>' +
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
          '<button type="button" class="shipacc-btn shipacc-btn-orange" data-action="save-expense"' + (state.saving ? ' disabled' : '') + '>' +
            (state.saving ? '保存中...' : (ef.id ? '💾 経費を更新する' : '💾 経費を記録する')) +
          '</button>' +
        '</div>' +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title"><span>📋 ' + esc(formatYmLabel(state.ym)) + ' の領収書・経費（' + receiptList.length + '件）</span></div>' +
        renderExpenseList(receiptList, 'この期間の領収書・経費はまだありません') +
      '</div>';
  }

  function renderExpenseList(items, emptyText) {
    if (!items || !items.length) {
      return '<div class="shipacc-empty">' + esc(emptyText || '記録がありません') + '</div>';
    }
    return '<div class="shipacc-list">' + items.map(function (e) {
      var isLabor = e.expenseKind === 'labor';
      var badgeCls = isLabor ? 'shipacc-badge-labor' : (e.expenseKind === 'receipt' ? 'shipacc-badge-receipt' : 'shipacc-badge-other');
      var badgeLabel = isLabor ? '人件費' : esc(e.category || '経費');
      var thumbs = (e.receiptPhotos || []).map(function (u) {
        return '<img src="' + esc(u) + '" alt="領収書" data-action="zoom-photo" data-src="' + esc(u) + '">';
      }).join('');
      var laborFormula = isLabor && e.monthlySalary != null && e.workDays != null
        ? ('月給 ' + yen(e.monthlySalary) + ' ÷ 30日 × ' + fmtQty(e.workDays) + '日')
        : '';
      return '<div class="shipacc-entry">' +
        '<div class="shipacc-entry-main">' +
          '<div class="shipacc-entry-head">' +
            '<span class="shipacc-badge ' + badgeCls + '">' + badgeLabel + '</span>' +
            '<span class="shipacc-entry-title">' + esc(e.title || e.vendorName || e.category) + '</span>' +
            '<span style="font-size:12px;color:#475569;">' + esc(e.expenseDate) + '</span>' +
          '</div>' +
          '<div class="shipacc-entry-meta">' +
            [
              e.vendorName ? ('支払先: ' + e.vendorName) : '',
              laborFormula,
              e.note || '',
              e.recordedBy ? ('記録: ' + e.recordedBy) : ''
            ].filter(Boolean).join(' ／ ') +
          '</div>' +
          (thumbs ? '<div class="shipacc-entry-thumbs">' + thumbs + '</div>' : '') +
        '</div>' +
        '<div class="shipacc-entry-right">' +
          '<div class="shipacc-amount is-exp">-' + esc(yen(e.amount)) + '</div>' +
          '<div class="shipacc-entry-btns">' +
            '<button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-expense" data-id="' + esc(e.id) + '">編集</button>' +
            '<button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-expense" data-id="' + esc(e.id) + '">削除</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  function renderLaborTab() {
    var lf = state.laborForm;
    var rows = buildSalaryRows();
    var laborDraft = computeLaborDraft();
    var laborRecords = (state.expenses || []).filter(function (e) { return e.expenseKind === 'labor'; });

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

    return '<div class="shipacc-note-box">' +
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
          '<button type="button" class="shipacc-btn shipacc-btn-blue" data-action="save-labor-batch"' + (state.saving ? ' disabled' : '') + '>' +
            (state.saving ? '記録中...' : '💾 人件費を記録する') +
          '</button>' +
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
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title"><span>📋 ' + esc(formatYmLabel(state.ym)) + ' の人件費記録（' + laborRecords.length + '件）</span></div>' +
        renderExpenseList(laborRecords, 'この期間の人件費記録はまだありません') +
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
          '<div class="shipacc-field"><label>出荷先（任意・空欄で共通）</label><input type="text" class="shipacc-input" list="shipaccDestList" placeholder="例: ○○市場" data-unit-field="destination" value="' + esc(uf.destination) + '"></div>' +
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

    // 統合タイムライン
    var sf = state.summaryFilter;
    var q = String(sf.q || '').trim().toLowerCase();
    var timeline = [];
    if (sf.kind === 'all' || sf.kind === 'sale') {
      state.sales.forEach(function (s) {
        timeline.push({ kind: 'sale', date: s.saleDate, ts: s.createdAt || '', data: s });
      });
    }
    if (sf.kind === 'all' || sf.kind === 'receipt' || sf.kind === 'labor') {
      state.expenses.forEach(function (e) {
        if (sf.kind === 'receipt' && e.expenseKind === 'labor') return;
        if (sf.kind === 'labor' && e.expenseKind !== 'labor') return;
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

    var timelineHtml = !timeline.length
      ? '<div class="shipacc-empty">条件に一致する履歴がありません</div>'
      : '<div class="shipacc-list">' + timeline.map(function (row) {
          var d = row.data;
          if (row.kind === 'sale') {
            var sThumbs = (d.slipPhotos || []).map(function (u) {
              return '<img src="' + esc(u) + '" alt="伝票" data-action="zoom-photo" data-src="' + esc(u) + '">';
            }).join('');
            return '<div class="shipacc-entry">' +
              '<div class="shipacc-entry-main">' +
                '<div class="shipacc-entry-head"><span class="shipacc-badge shipacc-badge-sale">売上</span><span class="shipacc-entry-title">' + esc(d.itemName) + '</span><span style="font-size:12px;color:#475569;">' + esc(d.saleDate) + '</span></div>' +
                '<div class="shipacc-entry-meta">' + esc(fmtQty(d.quantity)) + esc(d.unitLabel) + ' × ' + esc(yen(d.unitPrice)) + (d.destination ? ' ／ ' + esc(d.destination) : '') + (d.note ? ' ／ ' + esc(d.note) : '') + '</div>' +
                (sThumbs ? '<div class="shipacc-entry-thumbs">' + sThumbs + '</div>' : '') +
              '</div>' +
              '<div class="shipacc-entry-right"><div class="shipacc-amount is-sale">+' + esc(yen(d.totalAmount)) + '</div>' +
                '<div class="shipacc-entry-btns"><button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-sale" data-id="' + esc(d.id) + '">編集</button><button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-sale" data-id="' + esc(d.id) + '">削除</button></div>' +
              '</div>' +
            '</div>';
          }
          var eThumbs = (d.receiptPhotos || []).map(function (u) {
            return '<img src="' + esc(u) + '" alt="領収書" data-action="zoom-photo" data-src="' + esc(u) + '">';
          }).join('');
          var bCls = row.kind === 'labor' ? 'shipacc-badge-labor' : 'shipacc-badge-receipt';
          var bLbl = row.kind === 'labor' ? '人件費' : esc(d.category || '経費');
          return '<div class="shipacc-entry">' +
            '<div class="shipacc-entry-main">' +
              '<div class="shipacc-entry-head"><span class="shipacc-badge ' + bCls + '">' + bLbl + '</span><span class="shipacc-entry-title">' + esc(d.title || d.vendorName || d.category) + '</span><span style="font-size:12px;color:#475569;">' + esc(d.expenseDate) + '</span></div>' +
              '<div class="shipacc-entry-meta">' + [d.vendorName, d.note].filter(Boolean).join(' ／ ') + '</div>' +
              (eThumbs ? '<div class="shipacc-entry-thumbs">' + eThumbs + '</div>' : '') +
            '</div>' +
            '<div class="shipacc-entry-right"><div class="shipacc-amount is-exp">-' + esc(yen(d.amount)) + '</div>' +
              '<div class="shipacc-entry-btns"><button type="button" class="shipacc-btn shipacc-btn-sm" data-action="edit-expense" data-id="' + esc(d.id) + '">編集</button><button type="button" class="shipacc-btn shipacc-btn-danger shipacc-btn-sm" data-action="delete-expense" data-id="' + esc(d.id) + '">削除</button></div>' +
            '</div>' +
          '</div>';
        }).join('') + '</div>';

    var filterChips = [
      { id: 'all', lbl: 'すべて' },
      { id: 'sale', lbl: '💴 売上' },
      { id: 'receipt', lbl: '🧾 領収書・経費' },
      { id: 'labor', lbl: '👷 人件費' }
    ].map(function (f) {
      return '<button type="button" class="shipacc-chip is-blue' + (sf.kind === f.id ? ' is-active' : '') + '" data-action="summary-kind" data-kind="' + f.id + '">' + esc(f.lbl) + '</button>';
    }).join('');

    return '<div class="shipacc-card">' +
        '<div class="shipacc-card-title">' +
          '<span>📊 ' + esc(formatYmLabel(state.ym)) + ' の集計レポート</span>' +
          '<button type="button" class="shipacc-btn shipacc-btn-primary shipacc-btn-sm" data-action="export-csv">📥 会計CSV出力</button>' +
        '</div>' +
        '<div style="font-weight:800;font-size:13px;color:#1d4ed8;margin:4px 0 6px;">🏪 出荷先別売上</div>' +
        destTableHtml +
        '<div style="font-weight:800;font-size:13px;color:#15803d;margin:14px 0 6px;">📦 品目別売上</div>' +
        itemTableHtml +
        '<div style="font-weight:800;font-size:13px;color:#c2410c;margin:14px 0 6px;">🧾 費目別経費</div>' +
        catTableHtml +
        '<div style="font-weight:800;font-size:13px;color:#1d4ed8;margin:14px 0 6px;">📅 日別収支</div>' +
        dayTableHtml +
      '</div>' +
      '<div class="shipacc-card">' +
        '<div class="shipacc-card-title"><span>📚 全取引履歴（' + timeline.length + '件）</span></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">' +
          '<div class="shipacc-chips">' + filterChips + '</div>' +
          '<input type="search" class="shipacc-input" style="flex:1;min-width:160px;padding:7px 10px;font-size:14px;" placeholder="🔍 品目・出荷先・支払先・メモ..." data-summary-search value="' + esc(sf.q) + '">' +
        '</div>' +
        timelineHtml +
      '</div>';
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
      else if (state.shipTab === 'presets') html += renderShipPresetsTab();
      else html += renderShipEntryTab();
    } else {
      if (state.tab === 'sales') html += renderSalesTab();
      else if (state.tab === 'expenses') html += renderExpensesTab();
      else if (state.tab === 'labor') html += renderLaborTab();
      else if (state.tab === 'units') html += renderUnitsTab();
      else html += renderSummaryTab();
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
  // Sub-modals (Photo Lightbox / Shipment & Sale & Labor Edit)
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

  function openShipmentEditModal(ship) {
    closeSubModal();
    var m = document.createElement('div');
    m.id = SUBMODAL_ID;
    m.className = 'shipacc-submodal';
    m.innerHTML =
      '<div class="shipacc-subcard">' +
        '<div class="shipacc-subhead"><span>✏️ 出荷記録を編集</span><span style="cursor:pointer;font-size:22px;" data-sub-close>×</span></div>' +
        '<div class="shipacc-subbody">' +
          '<div class="shipacc-grid">' +
            '<div class="shipacc-field"><label>出荷日 *</label><input type="date" id="shipaccEditShipDate" class="shipacc-input" value="' + esc(ship.shipDate) + '"></div>' +
            '<div class="shipacc-field"><label>出荷先 *</label><input type="text" id="shipaccEditShipDest" list="shipaccDestList" class="shipacc-input" value="' + esc(ship.destination) + '"></div>' +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>作物名 *</label><input type="text" id="shipaccEditShipCrop" list="shipaccCropList" class="shipacc-input" value="' + esc(ship.cropName) + '"></div>' +
          '<div class="shipacc-grid">' +
            '<div class="shipacc-field"><label>出荷数 *</label><input type="number" inputmode="decimal" min="0" step="any" id="shipaccEditShipQty" class="shipacc-input shipacc-input-num" value="' + esc(ship.quantity) + '"></div>' +
            '<div class="shipacc-field"><label>単位 *</label><input type="text" id="shipaccEditShipUnit" list="shipaccUnitList" class="shipacc-input" value="' + esc(ship.unitLabel) + '"></div>' +
            '<div class="shipacc-field"><label>入り数 *</label><input type="number" inputmode="decimal" min="0.001" step="any" id="shipaccEditShipPack" class="shipacc-input shipacc-input-num" value="' + esc(ship.packCount) + '"></div>' +
          '</div>' +
          '<div class="shipacc-field" style="margin-bottom:10px;"><label>備考</label><input type="text" id="shipaccEditShipNote" class="shipacc-input" value="' + esc(ship.note) + '"></div>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">' +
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
    var qtyEl = m.querySelector('#shipaccEditShipQty');
    var packEl = m.querySelector('#shipaccEditShipPack');
    var totalEl = m.querySelector('#shipaccEditShipTotal');
    var updatePreview = function () {
      var q = parseNum(qtyEl.value) || 0;
      var pk = parseNum(packEl.value) || 0;
      totalEl.textContent = fmtQty(Math.round(q * pk * 1000) / 1000) + '個';
    };
    qtyEl.addEventListener('input', updatePreview);
    packEl.addEventListener('input', updatePreview);
    m.querySelector('#shipaccEditShipSave').addEventListener('click', async function () {
      try {
        var btn = m.querySelector('#shipaccEditShipSave');
        btn.disabled = true;
        btn.textContent = '保存中...';
        await callApi('shipAcc_updateShipment', {
          id: ship.id,
          settingKey: ship.settingKey,
          userName: currentUserName(),
          shipment: {
            shipDate: m.querySelector('#shipaccEditShipDate').value,
            destination: m.querySelector('#shipaccEditShipDest').value,
            cropName: m.querySelector('#shipaccEditShipCrop').value,
            quantity: m.querySelector('#shipaccEditShipQty').value,
            unitLabel: m.querySelector('#shipaccEditShipUnit').value,
            packCount: m.querySelector('#shipaccEditShipPack').value,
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

  function openSaleEditModal(sale) {
    closeSubModal();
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
          '<div class="shipacc-field" style="margin-bottom:8px;"><label>出荷先</label><input type="text" id="shipaccEditSaleDest" list="shipaccDestList" class="shipacc-input" value="' + esc(sale.destination) + '"></div>' +
          '<div class="shipacc-field" style="margin-bottom:10px;"><label>備考</label><input type="text" id="shipaccEditSaleNote" class="shipacc-input" value="' + esc(sale.note) + '"></div>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">' +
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
    var priceEl = m.querySelector('#shipaccEditSalePrice');
    var qtyEl = m.querySelector('#shipaccEditSaleQty');
    var totalEl = m.querySelector('#shipaccEditSaleTotal');
    var updatePreview = function () {
      var p = parseNum(priceEl.value) || 0;
      var q = parseNum(qtyEl.value) || 0;
      totalEl.textContent = yen(Math.round(p * q));
    };
    priceEl.addEventListener('input', updatePreview);
    qtyEl.addEventListener('input', updatePreview);
    m.querySelector('#shipaccEditSaleSave').addEventListener('click', async function () {
      try {
        var btn = m.querySelector('#shipaccEditSaleSave');
        btn.disabled = true;
        btn.textContent = '保存中...';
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
            unitLabel: m.querySelector('#shipaccEditSaleUnit').value,
            destination: m.querySelector('#shipaccEditSaleDest').value,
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
      state.shipments = (res && res.shipments) || [];
      state.memberSalaries = (res && res.memberSalaries) || [];
      state.members = (res && res.members) || [];
      state.crops = (res && res.crops) || [];
      state.destinations = (res && res.destinations) || [];
      if (!state.shipForm) resetShipForm();
      if (!state.packPresetForm) resetPackPresetForm();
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

  async function handleSaveShipments() {
    var sf = state.shipForm;
    var dest = String(sf.destination || '').trim();
    var draft = computeShipDraft();
    if (!sf.shipDate) {
      toast('出荷日を選択してください', true);
      return;
    }
    if (!dest) {
      toast('出荷先を入力または選択してください', true);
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
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_recordShipmentsBatch', {
        shipDate: sf.shipDate,
        destination: dest,
        note: sf.note,
        lines: draft.lines,
        userName: currentUserName()
      });
      var savedDate = sf.shipDate;
      resetShipForm(true);
      state.shipForm.shipDate = savedDate;
      state.ym = savedDate.slice(0, 7);
      toast('出荷を記録しました（総合計 ' + fmtQty(draft.totalPieces) + '個）');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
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

  function handleImportShipmentsToSales() {
    var sf = state.salesForm;
    var matched = getMatchingShipmentsForSales();
    if (!matched.length) {
      toast('対象の出荷記録が見つかりませんでした', true);
      return;
    }
    // 出荷先が未選択で、出荷記録の出荷先が1種類だけなら自動セット
    if (!String(sf.destination || '').trim()) {
      var uniqDests = {};
      matched.forEach(function (s) { if (s.destination) uniqDests[s.destination] = true; });
      var destKeys = Object.keys(uniqDests);
      if (destKeys.length === 1) sf.destination = destKeys[0];
    }

    var activeDest = String(sf.destination || '').trim();
    // 作物 × 単位 ごとに合算
    var groups = {};
    matched.forEach(function (s) {
      var k = (s.cropName || '') + '\t' + (s.unitLabel || '個');
      if (!groups[k]) groups[k] = { cropName: s.cropName, unitLabel: s.unitLabel || '個', qtySum: 0, piecesSum: 0 };
      groups[k].qtySum += Number(s.quantity) || 0;
      groups[k].piecesSum += Number(s.totalPieces) || 0;
    });

    // 最新の過去販売単価をヒント用に集計
    var latestPriceByCrop = {};
    (state.sales || []).forEach(function (s) {
      var key = (s.cropName || s.itemName || '').trim();
      if (key && !latestPriceByCrop[key]) {
        latestPriceByCrop[key] = s.unitPrice;
      }
    });

    var matchedCount = 0;
    var customCount = 0;

    // 空の初期自由入力行は整理する
    sf.customLines = (sf.customLines || []).filter(function (c) {
      return String(c.itemName || '').trim() || String(c.quantity || '').trim();
    });

    Object.keys(groups).forEach(function (gk) {
      var g = groups[gk];
      // 単価マスタから最も一致するものを探す（出荷先一致優先）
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
        matchedCount++;
      } else {
        var hintPrice = latestPriceByCrop[g.cropName];
        sf.customLines.push(createCustomSaleLine({
          itemName: g.cropName,
          cropName: g.cropName,
          unitLabel: '個',
          quantity: fmtQty(g.piecesSum),
          unitPrice: hintPrice != null ? String(hintPrice) : ''
        }));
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
    state.saving = true;
    renderAll();
    try {
      await callApi('shipAcc_recordSalesBatch', {
        saleDate: sf.saleDate,
        slipNo: sf.slipNo,
        destination: sf.destination,
        note: sf.note,
        photos: sf.photos,
        lines: slip.lines,
        userName: currentUserName()
      });
      var savedDate = sf.saleDate;
      resetSalesForm(true);
      state.salesForm.saleDate = savedDate;
      state.ym = savedDate.slice(0, 7);
      toast('売上を記録しました（' + yen(slip.total) + '）');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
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
      toast(wasEdit ? '経費を更新しました' : '経費を記録しました（' + yen(amt) + '）');
      await reloadData();
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      state.saving = false;
      renderAll();
    }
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
      renderAll();
    } else if (act === 'switch-ship-tab') {
      state.section = 'shipping';
      state.shipTab = target.getAttribute('data-tab') || 'entry';
      renderAll();
    } else if (act === 'switch-tab') {
      state.section = 'accounting';
      state.tab = target.getAttribute('data-tab') || 'sales';
      renderAll();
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
      state.shipForm.destination = target.getAttribute('data-dest') || '';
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
      updateShipTotalDom();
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
      state.shipForm.listDestFilter = target.getAttribute('data-dest') || 'ALL';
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
    // --- 会計（販売・経費・人件費・単価）アクション ---
    } else if (act === 'pick-sale-dest') {
      state.salesForm.destination = target.getAttribute('data-dest') || '';
      renderBody();
    } else if (act === 'sale-list-dest') {
      state.salesForm.listDestFilter = target.getAttribute('data-dest') || 'ALL';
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
      updateSlipTotalDom();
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
      renderBody();
    } else if (act === 'edit-expense') {
      var exp = state.expenses.find(function (e) { return e.id === id; });
      if (!exp) return;
      if (exp.expenseKind === 'labor') {
        openLaborEditModal(exp);
      } else {
        resetExpenseForm(exp);
        state.section = 'accounting';
        state.tab = 'expenses';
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
    } else if (act === 'summary-kind') {
      state.summaryFilter.kind = target.getAttribute('data-kind') || 'all';
      renderBody();
    } else if (act === 'export-csv') {
      exportCsv();
    }
  }

  function onModalInput(ev) {
    var t = ev.target;
    if (!t) return;

    // --- 出荷記録入力 ---
    if (t.hasAttribute('data-ship-preset-field')) {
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
    } else if (t.hasAttribute('data-summary-search')) {
      state.summaryFilter.q = t.value;
      var spos = t.selectionStart;
      renderBody();
      var sre = document.querySelector('[data-summary-search]');
      if (sre) { sre.focus(); try { sre.setSelectionRange(spos, spos); } catch (e) {} }
    }
  }

  async function onModalChange(ev) {
    var t = ev.target;
    if (!t) return;
    if (t.hasAttribute('data-photo-target')) {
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
    } else if (t.hasAttribute('data-labor-check')) {
      var rk = t.getAttribute('data-labor-check');
      state.laborForm.checks[rk] = !!t.checked;
      renderBody();
    } else if (t.hasAttribute('data-ship-meta')) {
      var smChg = t.getAttribute('data-ship-meta');
      state.shipForm[smChg] = t.value;
      if (smChg === 'destination') renderBody();
    } else if (t.hasAttribute('data-sales-meta')) {
      var sfChg = t.getAttribute('data-sales-meta');
      state.salesForm[sfChg] = t.value;
      if (sfChg === 'destination' || sfChg === 'saleDate') renderBody();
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
      if (opts.tab === 'entry' || opts.tab === 'presets') {
        state.section = 'shipping';
        state.shipTab = opts.tab;
      } else if (opts.section === 'shipping' && opts.tab === 'summary') {
        state.shipTab = 'summary';
      } else if (['sales', 'expenses', 'labor', 'units', 'summary'].indexOf(opts.tab) >= 0) {
        state.section = 'accounting';
        state.tab = opts.tab;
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
    reload: reloadData
  };
})(typeof window !== 'undefined' ? window : this);
