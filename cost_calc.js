/**
 * 作物別原価計算・設計ハブ（schedule / cultivation）
 */
(function () {
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
  }

  function yen(n) {
    const v = Number(n);
    if (isNaN(v)) return '-';
    return Math.round(v).toLocaleString('ja-JP') + '円';
  }

  function numOrEmpty_(el) {
    if (!el || el.value === '' || el.value == null) return '';
    const n = Number(el.value);
    return isNaN(n) ? '' : n;
  }

  function setVal_(id, v) {
    const el = document.getElementById(id);
    if (!el) return;
    el.value = (v === '' || v == null) ? '' : v;
  }

  function currentUserName_() {
    if (typeof currentUser !== 'undefined' && currentUser) return String(currentUser);
    try {
      return String(localStorage.getItem('passionMapUserName') || localStorage.getItem('currentUser') || '');
    } catch (e) {
      return '';
    }
  }

  function getLocalCropList_() {
    if (typeof pdlCrops !== 'undefined' && Array.isArray(pdlCrops)) return pdlCrops;
    if (Array.isArray(window._schedPdlCrops)) return window._schedPdlCrops;
    return [];
  }

  function getLocalCultSettings_() {
    if (typeof pdlCropCultSettings !== 'undefined' && Array.isArray(pdlCropCultSettings)) return pdlCropCultSettings;
    if (Array.isArray(window._schedCropCultSettings)) return window._schedCropCultSettings;
    const opts = (typeof window.getSowingNurseryFormOpts_ === 'function') ? window.getSowingNurseryFormOpts_() : null;
    if (opts && Array.isArray(opts.cropCultSettings)) return opts.cropCultSettings;
    return [];
  }

  function findCrop_(name) {
    const n = String(name || '').trim();
    return getLocalCropList_().find(c => c && String(c.name || '').trim() === n) || null;
  }

  function findCultSetting_(name) {
    const n = String(name || '').trim();
    return getLocalCultSettings_().find(c => c && String(c.cropName || c.name || '').trim() === n) || null;
  }

  function collectCropNames() {
    const set = new Set();
    getLocalCropList_().forEach(c => {
      if (c && c.name) set.add(String(c.name));
    });
    if (typeof cpMasterData !== 'undefined' && cpMasterData && cpMasterData.crops) {
      Object.keys(cpMasterData.crops).forEach(c => { if (c) set.add(String(c)); });
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ja'));
  }

  if (typeof window.calcCropDensityPer10a_ !== 'function') {
    window.calcCropDensityPer10a_ = function (rows, pSpaceCm, rSpaceCm) {
      const r = Number(rows) || 0;
      const p = Number(pSpaceCm) || 0;
      const ridge = Number(rSpaceCm) || 0;
      if (r <= 0 || p <= 0 || ridge <= 0) return 0;
      const areaPerPlant = (ridge / 100 / r) * (p / 100);
      if (!(areaPerPlant > 0)) return 0;
      return Math.floor(1000 / areaPerPlant);
    };
  }

  function densityFromDesign_() {
    const rows = Number((document.getElementById('costCalcRows') || {}).value || 0) || 0;
    const pSpace = Number((document.getElementById('costCalcPSpace') || {}).value || 0) || 0;
    const rSpace = Number((document.getElementById('costCalcRSpace') || {}).value || 0) || 0;
    const calc = window.calcCropDensityPer10a_(rows, pSpace, rSpace) || 0;
    const fallback = Number((window._costCalcState && window._costCalcState.densityFallback) || 0) || 0;
    return { rows, pSpace, rSpace, calc, density: calc > 0 ? calc : fallback };
  }

  function refreshDensityLabel_() {
    const { density, calc } = densityFromDesign_();
    const label = document.getElementById('costCalcDensityLabel');
    if (!label) return density;
    if (calc > 0) {
      label.textContent = '栽植本数: ' + density.toLocaleString('ja-JP') + ' 本/10a';
    } else if (density > 0) {
      label.textContent = '栽植本数: ' + density.toLocaleString('ja-JP') + ' 本/10a（既存値）';
    } else {
      label.textContent = '栽植本数: 条数・株間・畝間を入力すると算出されます';
    }
    return density;
  }

  function applyAutoScale_(force) {
    const st = window._costCalcState || (window._costCalcState = {});
    if (!force && st.manualScale) return;
    const areaA = Number((document.getElementById('costCalcAreaA') || {}).value || 0) || 0;
    const density = refreshDensityLabel_();
    const holes = Number((document.getElementById('costCalcHoles') || {}).value || 0) || 0;
    const ypp = Number((document.getElementById('costCalcYieldPerPlant') || {}).value || 0) || 0;
    const ipp = Number((document.getElementById('costCalcItemsPerPack') || {}).value || 0) || 0;
    const plants = (density > 0 && areaA > 0) ? Math.floor(density * (areaA / 10)) : 0;
    const trays = (plants > 0 && holes > 0) ? Math.ceil(plants / holes) : 0;
    const yieldPack = (plants > 0 && ypp > 0 && ipp > 0) ? Math.floor((plants * ypp) / ipp) : 0;
    if (!st.manualScale || force) {
      setVal_('costCalcPlants', plants || '');
      setVal_('costCalcTrays', trays || '');
      setVal_('costCalcYield', yieldPack || '');
    }
  }

  function renderProfileBox_(plan) {
    const box = document.getElementById('costCalcProfileBox');
    if (!box) return;
    const crop = (document.getElementById('costCalcCrop') || {}).value || '';
    if (!crop) {
      box.innerHTML = '作物を選択すると原価プロファイル要約を表示します';
      return;
    }
    const entries = (plan && plan.entries) || [];
    const sell = plan && plan.sellPricePerPack;
    if (!entries.length && (sell === '' || sell == null)) {
      box.innerHTML = '<span style="color:#c62828;">「' + esc(crop) + '」の品目別原価設定がありません。</span> ' +
        '管理画面の「品目別原価設定」で費目を登録すると明細が出ます。出荷単価はこの画面で保存できます。';
      return;
    }
    const byCat = {};
    entries.forEach(e => {
      const c = e.category || 'その他';
      byCat[c] = (byCat[c] || 0) + 1;
    });
    const cats = Object.keys(byCat).sort((a, b) => a.localeCompare(b, 'ja'))
      .map(c => esc(c) + ' ' + byCat[c] + '件').join(' ／ ');
    box.innerHTML =
      '<div style="font-weight:bold; color:#333; margin-bottom:4px;">原価プロファイル: ' + esc(crop) + '</div>' +
      '<div>費目 ' + entries.length + ' 件' + (cats ? '（' + cats + '）' : '') + '</div>' +
      '<div style="margin-top:4px;">出荷単価: ' +
      ((sell !== '' && sell != null) ? (Number(sell).toLocaleString('ja-JP') + ' 円') : '<span style="color:#e65100;">未設定</span>') +
      '</div>' +
      '<div style="font-size:11px; color:#888; margin-top:6px;">費目の追加・用量変更は管理画面の品目別原価設定で行います。下の作業項目は人数・時間・資材・機械から計算します。</div>';
  }

  const WORK_CATS_ = ['耕起', '播種', '定植', '管理', '防除', '施肥', '収穫', '出荷', 'その他'];

  function workState_() {
    const st = window._costCalcState || (window._costCalcState = {});
    if (!Array.isArray(st.workLines)) st.workLines = [];
    return st;
  }

  function blankWorkDraft_() {
    return {
      id: '',
      category: '管理',
      workName: '',
      people: 1,
      hours: '',
      times: 1,
      wage: '',
      materials: [{ name: '', qty: '', unitPrice: '' }],
      machines: [{ name: '', purchase: '', years: '', annualHours: '', useHours: '' }]
    };
  }

  function areaScale_() {
    const areaA = Number((document.getElementById('costCalcAreaA') || {}).value || 0) || 0;
    return areaA > 0 ? (areaA / 10) : 1;
  }

  function priceWorkLine_(line, scale) {
    const times = Number(line.times) || 0;
    const labor = (Number(line.people) || 0) * (Number(line.hours) || 0) * (Number(line.wage) || 0) * times * scale;
    let material = 0;
    (line.materials || []).forEach(m => {
      material += (Number(m.qty) || 0) * (Number(m.unitPrice) || 0) * times * scale;
    });
    let machine = 0;
    (line.machines || []).forEach(m => {
      const denom = (Number(m.years) || 0) * (Number(m.annualHours) || 0);
      const perHour = denom > 0 ? ((Number(m.purchase) || 0) / denom) : 0;
      machine += perHour * (Number(m.useHours) || 0) * times * scale;
    });
    return {
      labor: Math.round(labor),
      material: Math.round(material),
      machine: Math.round(machine),
      total: Math.round(labor + material + machine)
    };
  }

  function readWorkForm_() {
    const st = workState_();
    const base = st.workDraft || blankWorkDraft_();
    const materials = [];
    let i = 0;
    while (document.getElementById('costWorkMatName_' + i)) {
      materials.push({
        name: (document.getElementById('costWorkMatName_' + i).value || '').trim(),
        qty: document.getElementById('costWorkMatQty_' + i).value,
        unitPrice: document.getElementById('costWorkMatPrice_' + i).value
      });
      i += 1;
    }
    const machines = [];
    let j = 0;
    while (document.getElementById('costWorkMacName_' + j)) {
      machines.push({
        name: (document.getElementById('costWorkMacName_' + j).value || '').trim(),
        purchase: document.getElementById('costWorkMacBuy_' + j).value,
        years: document.getElementById('costWorkMacYears_' + j).value,
        annualHours: document.getElementById('costWorkMacAnnual_' + j).value,
        useHours: document.getElementById('costWorkMacUse_' + j).value
      });
      j += 1;
    }
    return {
      id: base.id || '',
      category: ((document.getElementById('costWorkCat') || {}).value || '').trim(),
      workName: ((document.getElementById('costWorkName') || {}).value || '').trim(),
      people: (document.getElementById('costWorkPeople') || {}).value,
      hours: (document.getElementById('costWorkHours') || {}).value,
      times: (document.getElementById('costWorkTimes') || {}).value,
      wage: (document.getElementById('costWorkWage') || {}).value,
      materials: materials.length ? materials : [{ name: '', qty: '', unitPrice: '' }],
      machines: machines.length ? machines : [{ name: '', purchase: '', years: '', annualHours: '', useHours: '' }]
    };
  }

  function cleanWorkLine_(draft) {
    const materials = (draft.materials || []).map(m => ({
      name: String(m.name || '').trim(),
      qty: Number(m.qty) || 0,
      unitPrice: Number(m.unitPrice) || 0
    })).filter(m => m.name || m.unitPrice);
    const machines = (draft.machines || []).map(m => ({
      name: String(m.name || '').trim(),
      purchase: Number(m.purchase) || 0,
      years: Number(m.years) || 0,
      annualHours: Number(m.annualHours) || 0,
      useHours: Number(m.useHours) || 0
    })).filter(m => m.name || m.purchase);
    return {
      id: draft.id || ('CWL-' + Date.now().toString(36)),
      category: String(draft.category || '').trim(),
      workName: String(draft.workName || '').trim(),
      people: Number(draft.people) || 0,
      hours: Number(draft.hours) || 0,
      times: Number(draft.times) || 0,
      wage: Number(draft.wage) || 0,
      materials: materials,
      machines: machines
    };
  }

  function inp_(id, val, placeholder, extra) {
    return '<input ' + (extra || '') + ' id="' + id + '" value="' + esc(val == null ? '' : val) + '" placeholder="' + esc(placeholder || '') + '" style="width:100%; margin:2px 0 0; padding:7px; font-size:13px; box-sizing:border-box;">';
  }

  function renderCostWorkBox_() {
    const box = document.getElementById('costCalcWorkBox');
    if (!box) return;
    const st = workState_();
    const crop = (document.getElementById('costCalcCrop') || {}).value || '';
    const scale = areaScale_();
    const areaA = Number((document.getElementById('costCalcAreaA') || {}).value || 0) || 10;
    let sum = 0;
    let html = '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">' +
      '<div style="font-size:13px; font-weight:bold; color:#5d4037;">🛠️ 作業項目（10aあたりの回数）</div>' +
      (crop ? '<button type="button" onclick="costWorkToggleForm()" style="background:#6d4c41; color:#fff; border:none; border-radius:4px; padding:6px 10px; font-weight:bold; font-size:12px; cursor:pointer;">' +
        (st.workFormOpen ? '閉じる' : '作業を追加') + '</button>' : '') +
      '</div>';
    if (!crop) {
      html += '<div style="font-size:12px; color:#888;">作物を選ぶと作業項目を追加できます</div>';
      box.innerHTML = html;
      return;
    }
    html += '<div style="font-size:11px; color:#777; margin-bottom:8px; line-height:1.45;">労務＝人数×時間×時給×回数、資材＝数量×単価×回数、機械＝取得価額÷(耐用年数×年間使用時間)×使用時間×回数。回数は10aあたりです。面積が10a以外のときは × 面積/10。</div>';
    if (!st.workLines.length) {
      html += '<div style="font-size:12px; color:#888; margin-bottom:8px;">まだ作業項目がありません</div>';
    } else {
      st.workLines.forEach(line => {
        const c = priceWorkLine_(line, scale);
        sum += c.total;
        html += '<div style="border:1px solid #efebe9; border-radius:6px; padding:8px; margin-bottom:6px; background:#fff;">' +
          '<div style="display:flex; justify-content:space-between; gap:8px;">' +
          '<div><b>' + esc(line.workName) + '</b>' +
          (line.category ? ' <span style="font-size:11px; background:#efebe9; color:#5d4037; border-radius:8px; padding:1px 6px;">' + esc(line.category) + '</span>' : '') +
          '<div style="font-size:11px; color:#666; margin-top:3px;">' +
          esc(line.people || 0) + '人 × ' + esc(line.hours || 0) + '時間 × ' + esc(line.times || 0) + '回' +
          (line.wage ? ' ／ 時給' + esc(line.wage) + '円' : '') +
          ' ／ 労務' + yen(c.labor) + ' 資材' + yen(c.material) + ' 機械' + yen(c.machine) +
          '</div></div>' +
          '<div style="text-align:right; white-space:nowrap;">' +
          '<div style="font-weight:bold; color:#e65100;">' + yen(c.total) + '</div>' +
          '<button type="button" onclick="costWorkEdit(\'' + esc(line.id) + '\')" style="margin-top:4px; background:#fff; border:1px solid #bcaaa4; border-radius:4px; padding:2px 6px; font-size:11px; cursor:pointer;">編集</button> ' +
          '<button type="button" onclick="costWorkRemove(\'' + esc(line.id) + '\')" style="margin-top:4px; background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:2px 6px; font-size:11px; cursor:pointer;">削除</button>' +
          '</div></div></div>';
      });
      html += '<div style="text-align:right; font-size:13px; font-weight:bold; color:#5d4037; margin:4px 0 8px;">作業原価 合計 ' + yen(sum) +
        ' <span style="font-weight:normal; color:#888;">（' + esc(areaA) + 'a）</span></div>';
    }
    if (st.workFormOpen) {
      const d = st.workDraft || blankWorkDraft_();
      html += '<div style="border:1px dashed #bcaaa4; border-radius:8px; padding:10px; background:#fff;">';
      html += '<div style="display:grid; grid-template-columns:1fr 1.4fr; gap:8px;">';
      html += '<div><label style="font-size:11px; font-weight:bold; color:#555;">作業カテゴリ</label><select id="costWorkCat" style="width:100%; margin:2px 0 0; padding:7px; font-size:13px;">' +
        WORK_CATS_.map(c => '<option' + (c === d.category ? ' selected' : '') + '>' + esc(c) + '</option>').join('') +
        '</select></div>';
      html += '<div><label style="font-size:11px; font-weight:bold; color:#555;">作業内容 *</label>' + inp_('costWorkName', d.workName, '例: 定植') + '</div>';
      html += '</div>';
      html += '<div style="display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin-top:8px;">';
      html += '<div><label style="font-size:11px; font-weight:bold; color:#555;">人数</label>' + inp_('costWorkPeople', d.people, '1', 'type="number" min="0" step="1"') + '</div>';
      html += '<div><label style="font-size:11px; font-weight:bold; color:#555;">時間/回</label>' + inp_('costWorkHours', d.hours, '例: 2', 'type="number" min="0" step="any"') + '</div>';
      html += '<div><label style="font-size:11px; font-weight:bold; color:#555;">回数/10a</label>' + inp_('costWorkTimes', d.times, '1', 'type="number" min="0" step="any"') + '</div>';
      html += '<div><label style="font-size:11px; font-weight:bold; color:#555;">時給（円）</label>' + inp_('costWorkWage', d.wage, '例: 1200', 'type="number" min="0" step="any"') + '</div>';
      html += '</div>';
      html += '<div style="font-size:12px; font-weight:bold; color:#6d4c41; margin:10px 0 4px;">使う資材</div>';
      (d.materials || []).forEach((m, idx) => {
        html += '<div style="display:grid; grid-template-columns:1.4fr 0.7fr 0.8fr; gap:6px; margin-bottom:4px;">' +
          inp_('costWorkMatName_' + idx, m.name, '資材名') +
          inp_('costWorkMatQty_' + idx, m.qty, '数量/回', 'type="number" min="0" step="any"') +
          inp_('costWorkMatPrice_' + idx, m.unitPrice, '単価', 'type="number" min="0" step="any"') +
          '</div>';
      });
      html += '<button type="button" onclick="costWorkAddMaterial()" style="background:#fff; border:1px solid #bcaaa4; border-radius:4px; padding:4px 8px; font-size:12px; cursor:pointer;">＋資材</button>';
      html += '<div style="font-size:12px; font-weight:bold; color:#6d4c41; margin:10px 0 4px;">使う機械（定額法・時間あたり）</div>';
      (d.machines || []).forEach((m, idx) => {
        html += '<div style="display:grid; grid-template-columns:1.2fr repeat(4, 0.8fr); gap:6px; margin-bottom:4px;">' +
          inp_('costWorkMacName_' + idx, m.name, '機械名') +
          inp_('costWorkMacBuy_' + idx, m.purchase, '取得価額', 'type="number" min="0" step="any"') +
          inp_('costWorkMacYears_' + idx, m.years, '耐用年数', 'type="number" min="0" step="any"') +
          inp_('costWorkMacAnnual_' + idx, m.annualHours, '年間時間', 'type="number" min="0" step="any"') +
          inp_('costWorkMacUse_' + idx, m.useHours, '使用時間/回', 'type="number" min="0" step="any"') +
          '</div>';
      });
      html += '<button type="button" onclick="costWorkAddMachine()" style="background:#fff; border:1px solid #bcaaa4; border-radius:4px; padding:4px 8px; font-size:12px; cursor:pointer;">＋機械</button>';
      html += '<div style="display:flex; gap:8px; margin-top:10px;">' +
        '<button type="button" onclick="costWorkCommit()" style="flex:1; background:#5d4037; color:#fff; border:none; border-radius:4px; padding:8px; font-weight:bold; cursor:pointer;">' +
        (d.id ? 'この作業を更新' : '作業リストへ追加') + '</button>' +
        '<button type="button" onclick="costWorkToggleForm(true)" style="background:#eee; border:none; border-radius:4px; padding:8px 12px; cursor:pointer;">キャンセル</button>' +
        '</div></div>';
    }
    box.innerHTML = html;
  }

  window.costWorkToggleForm = function (forceClose) {
    const st = workState_();
    if (st.workFormOpen && !forceClose) {
      st.workDraft = readWorkForm_();
    }
    st.workFormOpen = forceClose ? false : !st.workFormOpen;
    if (st.workFormOpen && !st.workDraft) st.workDraft = blankWorkDraft_();
    if (forceClose) st.workDraft = null;
    renderCostWorkBox_();
  };

  window.costWorkAddMaterial = function () {
    const st = workState_();
    st.workDraft = readWorkForm_();
    st.workDraft.materials.push({ name: '', qty: '', unitPrice: '' });
    renderCostWorkBox_();
  };

  window.costWorkAddMachine = function () {
    const st = workState_();
    st.workDraft = readWorkForm_();
    st.workDraft.machines.push({ name: '', purchase: '', years: '', annualHours: '', useHours: '' });
    renderCostWorkBox_();
  };

  window.costWorkCommit = function () {
    const st = workState_();
    const line = cleanWorkLine_(readWorkForm_());
    if (!line.workName) {
      alert('作業内容を入力してください');
      return;
    }
    const idx = st.workLines.findIndex(x => x.id === line.id);
    if (idx >= 0) st.workLines[idx] = line;
    else st.workLines.push(line);
    st.workFormOpen = false;
    st.workDraft = null;
    renderCostWorkBox_();
  };

  window.costWorkEdit = function (id) {
    const st = workState_();
    const hit = st.workLines.find(x => x.id === id);
    if (!hit) return;
    st.workDraft = JSON.parse(JSON.stringify(hit));
    if (!st.workDraft.materials.length) st.workDraft.materials.push({ name: '', qty: '', unitPrice: '' });
    if (!st.workDraft.machines.length) st.workDraft.machines.push({ name: '', purchase: '', years: '', annualHours: '', useHours: '' });
    st.workFormOpen = true;
    renderCostWorkBox_();
  };

  window.costWorkRemove = function (id) {
    const st = workState_();
    st.workLines = st.workLines.filter(x => x.id !== id);
    renderCostWorkBox_();
  };

  window.closeCropCostCalcModal = function () {
    const m = document.getElementById('cropCostCalcModal');
    if (m) m.style.display = 'none';
    if (typeof window.resetCostPurchaseForm === 'function') window.resetCostPurchaseForm();
  };

  const COST_PURCHASE_CATS_ = ['種', '資材', '機械', '燃料', '労務', '農薬', '肥料', 'その他'];
  const COST_PURCHASE_UNITS_ = ['円/袋', '円/kg', '円/本', '円/個', '円/L', '円/箱', '円'];

  function purchaseState_() {
    const st = window._costPurchaseState || (window._costPurchaseState = {
      items: [],
      editingId: '',
      editing: null,
      saving: false,
      loaded: false
    });
    return st;
  }

  function costPurchaseIsAdmin_() {
    try {
      if (typeof window.isWorkerAdmin === 'function') return !!window.isWorkerAdmin();
    } catch (e) { /* ignore */ }
    try {
      return (localStorage.getItem('passionMapUserRole') || '') === '管理者';
    } catch (e2) {
      return false;
    }
  }

  function paintCostCalcTab_(btn, active) {
    if (!btn) return;
    btn.style.background = active ? '#e65100' : '#fff';
    btn.style.color = active ? '#fff' : '#e65100';
    btn.style.borderColor = active ? '#e65100' : '#ffcc80';
  }

  function formatPurchasePrice_(it) {
    const v = Number(it && it.unitPrice);
    if (!Number.isFinite(v)) return '-';
    const num = v.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
    const unit = String((it && it.priceUnit) || '円').trim() || '円';
    if (unit.indexOf('円') === 0) return num + unit;
    return num + '円 / ' + unit;
  }

  function setPurchaseStatus_(text, isError) {
    const el = document.getElementById('costPurchaseFormStatus');
    if (!el) return;
    el.style.color = isError ? '#c62828' : '#2e7d32';
    el.textContent = text || '';
  }

  window.highlightCostPurchaseUnit = function () {
    const current = String((document.getElementById('costPurchaseUnit') || {}).value || '').trim();
    document.querySelectorAll('[data-cost-unit]').forEach(btn => {
      const on = btn.getAttribute('data-cost-unit') === current;
      btn.style.background = on ? '#e65100' : '#fff';
      btn.style.color = on ? '#fff' : '#e65100';
      btn.style.borderColor = on ? '#e65100' : '#ffcc80';
    });
  };

  window.setCostPurchaseUnit = function (unit) {
    const el = document.getElementById('costPurchaseUnit');
    if (el) el.value = unit;
    window.highlightCostPurchaseUnit();
  };

  function ensurePurchaseUnitChips_() {
    const host = document.getElementById('costPurchaseUnitChips');
    if (!host || host.childElementCount) return;
    host.innerHTML = COST_PURCHASE_UNITS_.map(unit =>
      '<button type="button" data-cost-unit="' + esc(unit) + '" onclick="setCostPurchaseUnit(\'' + esc(unit) + '\')" ' +
      'style="border:1px solid #ffcc80; background:#fff; color:#e65100; border-radius:999px; padding:4px 10px; font-size:12px; font-weight:bold; cursor:pointer;">' +
      esc(unit) + '</button>'
    ).join('');
    window.highlightCostPurchaseUnit();
  }

  function applyPurchaseAdminUi_() {
    const admin = costPurchaseIsAdmin_();
    const editor = document.getElementById('costPurchaseEditor');
    const note = document.getElementById('costPurchaseReadonlyNote');
    if (editor) editor.style.display = admin ? 'block' : 'none';
    if (note) note.style.display = admin ? 'none' : 'block';
  }

  window.resetCostPurchaseForm = function () {
    const st = purchaseState_();
    st.editingId = '';
    st.editing = null;
    setVal_('costPurchaseName', '');
    setVal_('costPurchaseSpec', '');
    setVal_('costPurchasePrice', '');
    setVal_('costPurchaseUnit', '円/袋');
    setVal_('costPurchaseNote', '');
    const cat = document.getElementById('costPurchaseCategory');
    if (cat) cat.value = '資材';
    const title = document.getElementById('costPurchaseFormTitle');
    if (title) title.textContent = '仕入単価を登録';
    const saveBtn = document.getElementById('costPurchaseSaveBtn');
    if (saveBtn) saveBtn.textContent = '仕入単価を登録';
    const cancelBtn = document.getElementById('costPurchaseCancelBtn');
    if (cancelBtn) cancelBtn.style.display = 'none';
    setPurchaseStatus_('');
    window.highlightCostPurchaseUnit();
  };

  window.renderCostPurchaseList = function () {
    const host = document.getElementById('costPurchaseList');
    if (!host) return;
    const st = purchaseState_();
    const q = String((document.getElementById('costPurchaseFilter') || {}).value || '').trim().toLowerCase();
    const admin = costPurchaseIsAdmin_();
    const items = (st.items || []).filter(it => {
      if (!q) return true;
      return [it.name, it.category, it.spec, it.note, it.priceUnit].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    if (!st.loaded) {
      host.innerHTML = '読み込み中...';
      return;
    }
    if (!items.length) {
      host.innerHTML = '<div style="padding:10px; color:#888;">' +
        (q ? '一致する品目がありません' : 'まだ仕入単価が登録されていません') + '</div>';
      return;
    }
    host.innerHTML = items.map(it => {
      const id = encodeURIComponent(it.id || '');
      const priceLabel = formatPurchasePrice_(it);
      const meta = [it.category, it.spec, it.note].filter(Boolean).map(esc).join(' ／ ');
      const buttons = admin
        ? '<div style="display:flex; gap:6px; flex-shrink:0;">' +
          '<button type="button" onclick="editCostPurchaseItem(\'' + id + '\')" style="background:#fff; color:#e65100; border:1px solid #ffcc80; border-radius:6px; padding:6px 10px; font-size:12px; font-weight:bold; cursor:pointer;">編集</button>' +
          '<button type="button" onclick="deleteCostPurchaseItem(\'' + id + '\')" style="background:#fff; color:#c62828; border:1px solid #ef9a9a; border-radius:6px; padding:6px 10px; font-size:12px; font-weight:bold; cursor:pointer;">削除</button>' +
          '</div>'
        : '';
      return '<div style="display:flex; justify-content:space-between; gap:8px; align-items:flex-start; padding:10px; margin-bottom:8px; border:1px solid #eee; border-radius:8px; background:#fff;">' +
        '<div style="min-width:0;">' +
          '<div style="font-weight:bold; color:#333; word-break:break-word;">' + esc(it.name || '') + '</div>' +
          '<div style="margin-top:2px; color:#e65100; font-weight:bold;">' + esc(priceLabel) + '</div>' +
          (meta ? '<div style="margin-top:2px; font-size:12px; color:#777; word-break:break-word;">' + meta + '</div>' : '') +
        '</div>' + buttons + '</div>';
    }).join('');
  };

  window.editCostPurchaseItem = function (encodedId) {
    if (!costPurchaseIsAdmin_()) return;
    const id = decodeURIComponent(encodedId || '');
    const st = purchaseState_();
    const hit = (st.items || []).find(it => String(it.id) === id);
    if (!hit) return;
    st.editingId = id;
    st.editing = hit;
    setVal_('costPurchaseName', hit.name || '');
    setVal_('costPurchaseSpec', hit.spec || '');
    setVal_('costPurchasePrice', hit.unitPrice != null ? hit.unitPrice : '');
    setVal_('costPurchaseUnit', hit.priceUnit || '円');
    setVal_('costPurchaseNote', hit.note || '');
    const cat = document.getElementById('costPurchaseCategory');
    if (cat) cat.value = COST_PURCHASE_CATS_.indexOf(hit.category) >= 0 ? hit.category : 'その他';
    const title = document.getElementById('costPurchaseFormTitle');
    if (title) title.textContent = '仕入単価を編集';
    const saveBtn = document.getElementById('costPurchaseSaveBtn');
    if (saveBtn) saveBtn.textContent = '仕入単価を更新';
    const cancelBtn = document.getElementById('costPurchaseCancelBtn');
    if (cancelBtn) cancelBtn.style.display = 'block';
    setPurchaseStatus_('');
    window.highlightCostPurchaseUnit();
    const editor = document.getElementById('costPurchaseEditor');
    if (editor && editor.scrollIntoView) editor.scrollIntoView({ block: 'nearest' });
  };

  function rememberCostItems_(list) {
    const items = (Array.isArray(list) ? list.slice() : []).sort((a, b) => {
      const ca = COST_PURCHASE_CATS_.indexOf(a && a.category);
      const cb = COST_PURCHASE_CATS_.indexOf(b && b.category);
      const c = (ca < 0 ? 99 : ca) - (cb < 0 ? 99 : cb);
      if (c) return c;
      return String((a && a.name) || '').localeCompare(String((b && b.name) || ''), 'ja');
    });
    purchaseState_().items = items;
    purchaseState_().loaded = true;
    try {
      if (typeof pdlCostItems !== 'undefined') pdlCostItems = items;
      window.pdlCostItems = items;
    } catch (e) { /* ignore */ }
  }

  window.loadCostPurchaseItems = async function () {
    applyPurchaseAdminUi_();
    ensurePurchaseUnitChips_();
    const host = document.getElementById('costPurchaseList');
    if (typeof callGAS !== 'function') {
      if (host) host.innerHTML = '<div style="color:#c62828;">通信機能が利用できません</div>';
      return;
    }
    if (host && !purchaseState_().loaded) host.textContent = '読み込み中...';
    try {
      const list = await callGAS('manageMaster', {
        masterType: 'costItem',
        manageAction: 'list',
        value: {},
        userName: currentUserName_()
      });
      rememberCostItems_(Array.isArray(list) ? list : []);
      window.renderCostPurchaseList();
    } catch (e) {
      purchaseState_().loaded = false;
      if (host) host.innerHTML = '<div style="color:#c62828;">' + esc((e && e.message) || '読み込みに失敗しました') + '</div>';
    }
  };

  window.saveCostPurchaseItem = async function () {
    if (!costPurchaseIsAdmin_()) {
      setPurchaseStatus_('仕入単価の登録は管理者のみできます', true);
      return;
    }
    if (purchaseState_().saving) return;
    const name = String((document.getElementById('costPurchaseName') || {}).value || '').trim();
    const priceRaw = (document.getElementById('costPurchasePrice') || {}).value;
    const price = priceRaw === '' || priceRaw == null ? null : Number(priceRaw);
    if (!name) {
      setPurchaseStatus_('品目名を入力してください', true);
      return;
    }
    if (price == null || isNaN(price) || price < 0) {
      setPurchaseStatus_('単価を0以上の数値で入力してください', true);
      return;
    }
    if (typeof callGAS !== 'function') {
      setPurchaseStatus_('通信機能が利用できません', true);
      return;
    }
    const st = purchaseState_();
    const prev = st.editing || {};
    const payload = {
      name: name,
      category: (document.getElementById('costPurchaseCategory') || {}).value || '資材',
      spec: String((document.getElementById('costPurchaseSpec') || {}).value || '').trim(),
      unitPrice: price,
      priceUnit: String((document.getElementById('costPurchaseUnit') || {}).value || '').trim() || '円',
      base: prev.base || 'fixed',
      defaultQty: prev.defaultQty != null ? prev.defaultQty : '',
      note: String((document.getElementById('costPurchaseNote') || {}).value || '').trim()
    };
    const editing = !!st.editingId;
    const saveBtn = document.getElementById('costPurchaseSaveBtn');
    st.saving = true;
    if (saveBtn) saveBtn.disabled = true;
    setPurchaseStatus_(editing ? '更新中...' : '登録中...');
    try {
      const list = await callGAS('manageMaster', {
        masterType: 'costItem',
        manageAction: editing ? 'edit' : 'add',
        value: editing ? { id: st.editingId, newData: payload } : payload,
        userName: currentUserName_()
      });
      if (Array.isArray(list)) rememberCostItems_(list);
      else await window.loadCostPurchaseItems();
      window.resetCostPurchaseForm();
      window.renderCostPurchaseList();
      setPurchaseStatus_(editing ? '仕入単価を更新しました' : '仕入単価を登録しました');
    } catch (e) {
      setPurchaseStatus_((e && e.message) || '保存に失敗しました', true);
    } finally {
      st.saving = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  };

  window.deleteCostPurchaseItem = async function (encodedId) {
    if (!costPurchaseIsAdmin_()) return;
    const id = decodeURIComponent(encodedId || '');
    const st = purchaseState_();
    const hit = (st.items || []).find(it => String(it.id) === id);
    if (!hit) return;
    if (!confirm('「' + (hit.name || '') + '」の仕入単価を削除しますか？')) return;
    if (typeof callGAS !== 'function') return;
    setPurchaseStatus_('削除中...');
    try {
      const list = await callGAS('manageMaster', {
        masterType: 'costItem',
        manageAction: 'delete',
        value: { id: id },
        userName: currentUserName_()
      });
      if (Array.isArray(list)) rememberCostItems_(list);
      else await window.loadCostPurchaseItems();
      if (st.editingId === id) window.resetCostPurchaseForm();
      window.renderCostPurchaseList();
      setPurchaseStatus_('仕入単価を削除しました');
    } catch (e) {
      setPurchaseStatus_((e && e.message) || '削除に失敗しました', true);
    }
  };

  window.switchCostCalcTab = function (tab) {
    const showPurchase = tab === 'purchase';
    const design = document.getElementById('costCalcDesignPane');
    const purchase = document.getElementById('costCalcPurchasePane');
    if (design) design.style.display = showPurchase ? 'none' : 'block';
    if (purchase) purchase.style.display = showPurchase ? 'block' : 'none';
    paintCostCalcTab_(document.getElementById('costCalcTabDesign'), !showPurchase);
    paintCostCalcTab_(document.getElementById('costCalcTabPurchase'), showPurchase);
    if (showPurchase) {
      ensurePurchaseUnitChips_();
      applyPurchaseAdminUi_();
      window.loadCostPurchaseItems();
    }
  };

  window.onCostCalcDesignInput = function () {
    const st = window._costCalcState || (window._costCalcState = {});
    st.manualScale = false;
    refreshDensityLabel_();
    applyAutoScale_(true);
  };

  window.onCostCalcAreaInput = function () {
    const st = window._costCalcState || (window._costCalcState = {});
    st.manualScale = false;
    applyAutoScale_(true);
    if (st.workFormOpen && document.getElementById('costWorkName')) st.workDraft = readWorkForm_();
    renderCostWorkBox_();
  };

  window.onCostCalcScaleManual = function () {
    const st = window._costCalcState || (window._costCalcState = {});
    st.manualScale = true;
  };

  window.onCostCalcCropChange = async function () {
    const crop = (document.getElementById('costCalcCrop') || {}).value || '';
    const status = document.getElementById('costCalcStatus');
    const st = window._costCalcState || (window._costCalcState = {});
    st.manualScale = false;
    st.plan = null;
    st.densityFallback = 0;
    if (!crop) {
      ['costCalcRows', 'costCalcPSpace', 'costCalcRSpace', 'costCalcHoles', 'costCalcSellPrice',
        'costCalcYieldPerPlant', 'costCalcItemsPerPack', 'costCalcPlants', 'costCalcTrays', 'costCalcYield'
      ].forEach(id => setVal_(id, ''));
      setVal_('costCalcAreaA', 10);
      refreshDensityLabel_();
      renderProfileBox_(null);
      st.workLines = [];
      st.workFormOpen = false;
      renderCostWorkBox_();
      return;
    }
    if (status) status.textContent = '設計値を読み込み中...';
    const cropRow = findCrop_(crop) || {};
    const cult = findCultSetting_(crop) || {};
    setVal_('costCalcRows', cropRow.rows || '');
    setVal_('costCalcPSpace', cropRow.pSpace || '');
    setVal_('costCalcRSpace', cropRow.rSpace || '');
    setVal_('costCalcYieldPerPlant', cropRow.yieldPerPlant || '');
    setVal_('costCalcItemsPerPack', cropRow.itemsPerPack || '');
    setVal_('costCalcHoles', (cult.sowingHoles != null && cult.sowingHoles !== '') ? cult.sowingHoles : '');
    st.densityFallback = Number(cropRow.density) || 0;
    if (!((document.getElementById('costCalcAreaA') || {}).value)) setVal_('costCalcAreaA', 10);

    let plan = { cropName: crop, entries: [], sellPricePerPack: '' };
    try {
      if (typeof callGAS === 'function') {
        const res = await callGAS('getCropCostPlan', { cropName: crop });
        plan = (res && res.plan) || plan;
      }
    } catch (e) { /* ignore */ }
    st.plan = plan;
    st.workLines = Array.isArray(plan.workLines) ? plan.workLines : [];
    st.workFormOpen = false;
    st.workDraft = null;
    setVal_('costCalcSellPrice', (plan.sellPricePerPack === '' || plan.sellPricePerPack == null) ? '' : plan.sellPricePerPack);
    refreshDensityLabel_();
    applyAutoScale_(true);
    renderProfileBox_(plan);
    renderCostWorkBox_();
    if (status) status.textContent = '';
  };

  window.openCropCostCalcModal = async function () {
    const modal = document.getElementById('cropCostCalcModal');
    if (!modal) {
      alert('原価計算画面の読込に失敗しています。ページを再読み込みしてください。');
      return;
    }
    const sel = document.getElementById('costCalcCrop');
    const status = document.getElementById('costCalcStatus');
    const result = document.getElementById('costCalcResult');
    if (result) result.innerHTML = '';
    modal.style.display = 'flex';
    window.switchCostCalcTab('design');
    window._costCalcState = { manualScale: false, plan: null, densityFallback: 0 };
    const loading = result && window.AppLoading
      ? AppLoading.inline(result, {
          label: '原価設計データを読み込み中...',
          detail: '作物マスタを確認しています',
          current: 0,
          total: 3,
          delay: 0
        })
      : null;
    if (status) status.textContent = '';

    try {
      if ((!cpMasterData || !cpMasterData.crops) && typeof callGAS === 'function') {
        const data = await callGAS('getCultivationMaster');
        if (data && data.crops) cpMasterData = data;
      }
    } catch (e) { /* ignore */ }

    if (loading) loading.update({ detail: '作物・栽培設定を取得しています', current: 1, total: 3 });
    try {
      if (typeof callGAS === 'function' && getLocalCropList_().length === 0) {
        const init = await callGAS('getInitData', {});
        if (init && init.pdl) {
          if (Array.isArray(init.pdl.crops)) window._schedPdlCrops = init.pdl.crops;
          if (Array.isArray(init.pdl.cropCultSettings)) window._schedCropCultSettings = init.pdl.cropCultSettings;
          if (typeof pdlCrops !== 'undefined') pdlCrops = init.pdl.crops || pdlCrops;
          if (typeof pdlCropCultSettings !== 'undefined') pdlCropCultSettings = init.pdl.cropCultSettings || pdlCropCultSettings;
        }
      } else if (typeof callGAS === 'function' && getLocalCultSettings_().length === 0) {
        const init = await callGAS('getInitData', {});
        if (init && init.pdl && Array.isArray(init.pdl.cropCultSettings)) {
          window._schedCropCultSettings = init.pdl.cropCultSettings;
          if (typeof pdlCropCultSettings !== 'undefined') pdlCropCultSettings = init.pdl.cropCultSettings;
        }
      }
    } catch (e) { /* ignore */ }

    if (loading) loading.update({ detail: '原価設定のある作物を取得しています', current: 2, total: 3 });
    let crops = collectCropNames();
    try {
      if (typeof callGAS === 'function') {
        const plansRes = await callGAS('listCropCostPlans', {});
        const plans = (plansRes && plansRes.plans) || [];
        plans.forEach(p => {
          if (p && p.cropName && !crops.includes(p.cropName)) crops.push(p.cropName);
        });
        crops.sort((a, b) => a.localeCompare(b, 'ja'));
      }
    } catch (e) { /* ignore */ }

    if (sel) {
      sel.innerHTML = '<option value="">選択してください</option>' +
        crops.map(c => '<option value="' + esc(c) + '">' + esc(c) + '</option>').join('');
    }
    setVal_('costCalcAreaA', 10);
    refreshDensityLabel_();
    renderProfileBox_(null);
    renderCostWorkBox_();
    if (status) {
      status.textContent = crops.length
        ? '作物を選び、設計値を整えてから保存・計算してください（面積の既定は10a）'
        : '作物がありません。作物マスタか品目別原価設定を登録してください';
    }
    if (loading) {
      loading.update({ detail: '読み込み完了', current: 3, total: 3 });
      loading.done();
      result.innerHTML = '';
    }
  };

  window.saveCostCalcDesign = async function () {
    const crop = (document.getElementById('costCalcCrop') || {}).value || '';
    const status = document.getElementById('costCalcStatus');
    if (!crop) {
      alert('作物を選択してください');
      return;
    }
    if (typeof callGAS !== 'function') {
      alert('通信機能が利用できません');
      return;
    }
    const { rows, pSpace, rSpace, density } = densityFromDesign_();
    const holes = numOrEmpty_(document.getElementById('costCalcHoles'));
    const ypp = numOrEmpty_(document.getElementById('costCalcYieldPerPlant'));
    const ipp = numOrEmpty_(document.getElementById('costCalcItemsPerPack'));
    const sellRaw = (document.getElementById('costCalcSellPrice') || {}).value;
    const sellPricePerPack = (sellRaw === '' || sellRaw == null) ? '' : Number(sellRaw);
    const userName = currentUserName_();
    const existing = findCrop_(crop) || { name: crop };
    if (status) status.textContent = '設計を保存中...';
    try {
      const cropPayload = {
        originalName: existing.name || crop,
        newData: {
          name: crop,
          density: density || 0,
          rows: rows || 0,
          pSpace: pSpace || 0,
          rSpace: rSpace || 0,
          yieldPerPlant: ypp === '' ? '' : ypp,
          itemsPerPack: ipp === '' ? '' : ipp,
          tagAbbreviation: existing.tagAbbreviation || '',
          icon: existing.icon || ''
        }
      };
      if (findCrop_(crop)) {
        const updatedCrops = await callGAS('manageMaster', {
          masterType: 'crop', manageAction: 'edit', value: cropPayload, userName: userName
        });
        if (Array.isArray(updatedCrops)) {
          window._schedPdlCrops = updatedCrops;
          if (typeof pdlCrops !== 'undefined') pdlCrops = updatedCrops;
        }
      } else {
        const updatedCrops = await callGAS('manageMaster', {
          masterType: 'crop',
          manageAction: 'add',
          value: {
            name: crop,
            density: density || 0,
            rows: rows || 0,
            pSpace: pSpace || 0,
            rSpace: rSpace || 0,
            yieldPerPlant: ypp === '' ? '' : ypp,
            itemsPerPack: ipp === '' ? '' : ipp,
            tagAbbreviation: '',
            icon: '🌱'
          },
          userName: userName
        });
        if (Array.isArray(updatedCrops)) {
          window._schedPdlCrops = updatedCrops;
          if (typeof pdlCrops !== 'undefined') pdlCrops = updatedCrops;
        }
      }

      const cultExists = !!findCultSetting_(crop);
      const cultList = await callGAS('manageMaster', {
        masterType: 'cropCultSetting',
        manageAction: cultExists ? 'edit' : 'add',
        value: cultExists
          ? { cropName: crop, originalName: crop, sowingHoles: holes, note: '' }
          : { cropName: crop, sowingHoles: holes, note: '' },
        userName: userName
      });
      if (Array.isArray(cultList)) {
        window._schedCropCultSettings = cultList;
        if (typeof pdlCropCultSettings !== 'undefined') pdlCropCultSettings = cultList;
      }

      const prev = (window._costCalcState && window._costCalcState.plan) || { entries: [] };
      const workLines = (window._costCalcState && window._costCalcState.workLines) || [];
      const planRes = await callGAS('saveCropCostPlan', {
        cropName: crop,
        entries: prev.entries || [],
        sellPricePerPack: sellPricePerPack,
        workLines: workLines,
        userName: userName
      });
      if (planRes && planRes.plan) {
        window._costCalcState.plan = planRes.plan;
        if (Array.isArray(planRes.plan.workLines)) window._costCalcState.workLines = planRes.plan.workLines;
        renderProfileBox_(planRes.plan);
        renderCostWorkBox_();
      }
      window._costCalcState.densityFallback = density || 0;
      if (status) status.textContent = '設計を保存しました';
      refreshDensityLabel_();
      applyAutoScale_(false);
    } catch (e) {
      if (status) status.textContent = '保存に失敗しました';
      alert(e.message || String(e));
    }
  };

  window.runCropCostCalc = async function () {
    const crop = (document.getElementById('costCalcCrop') || {}).value || '';
    const status = document.getElementById('costCalcStatus');
    const result = document.getElementById('costCalcResult');
    if (!crop) {
      alert('作物を選択してください');
      return;
    }
    if (typeof callGAS !== 'function') {
      alert('通信機能が利用できません');
      return;
    }
    applyAutoScale_(false);
    const areaA = Number((document.getElementById('costCalcAreaA') || {}).value || 0) || 0;
    const trays = Number((document.getElementById('costCalcTrays') || {}).value || 0) || 0;
    const plants = Number((document.getElementById('costCalcPlants') || {}).value || 0) || 0;
    const yieldPack = Number((document.getElementById('costCalcYield') || {}).value || 0) || 0;

    if (result) result.innerHTML = '';
    const loading = result && window.AppLoading
      ? AppLoading.inline(result, {
          label: '原価を計算中...',
          detail: crop + ' の原価明細を集計しています',
          delay: 0
        })
      : null;
    if (status) status.textContent = '';
    try {
      const res = await callGAS('calcCropCost', {
        cropName: crop,
        areaA: areaA,
        trays: trays,
        plants: plants,
        yield: yieldPack
      });
      if (loading) loading.done();
      if (status) status.textContent = '';
      renderCostResult_(res, areaA);
    } catch (e) {
      if (loading) loading.done();
      if (status) status.textContent = '計算に失敗しました';
      alert(e.message || String(e));
    }
  };

  function renderCostResult_(res, areaA) {
    const result = document.getElementById('costCalcResult');
    if (!result) return;
    if (!res || !res.success) {
      result.innerHTML = '<div style="color:#c62828;">結果を取得できませんでした</div>';
      return;
    }
    const lines = res.lines || [];
    const area = Number(areaA != null ? areaA : ((res.inputs && res.inputs.areaA) || 0)) || 0;
    const scale = area > 0 ? (area / 10) : 1;
    const workLines = (window._costCalcState && window._costCalcState.workLines) || [];
    let workTotal = 0;
    const workPriced = workLines.map(line => {
      const priced = priceWorkLine_(line, scale);
      workTotal += priced.total;
      return { line: line, priced: priced };
    });
    const itemCost = Number(res.totalCost) || 0;
    const grand = itemCost + workTotal;
    const costPer10a = area > 0 ? Math.round(grand * (10 / area)) : (area === 0 ? grand : null);
    let html = '<div style="background:#fff8e1; border:1px solid #ffe082; border-radius:8px; padding:12px; margin-bottom:12px;">' +
      '<div style="font-size:13px; color:#555; margin-bottom:4px;">' + esc(res.cropName) + ' の概算原価</div>' +
      '<div style="font-size:26px; font-weight:bold; color:#e65100;">' + yen(grand) + '</div>' +
      '<div style="font-size:12px; color:#666; margin-top:6px; display:flex; flex-wrap:wrap; gap:10px;">';
    if (costPer10a != null) html += '<span style="font-weight:bold; color:#bf360c;">10aあたり ' + yen(costPer10a) + '</span>';
    html += '<span>費目 ' + yen(itemCost) + '</span>';
    html += '<span>作業 ' + yen(workTotal) + '</span>';
    if (res.costPerPack != null && grand > 0 && Number((res.inputs && res.inputs.yield) || 0) > 0) {
      html += '<span>出荷単位あたり ' + yen(Math.round(grand / Number(res.inputs.yield))) + '</span>';
    } else if (res.costPerPack != null) {
      html += '<span>出荷単位あたり ' + yen(res.costPerPack) + '</span>';
    }
    html += '<span>費目明細 ' + (res.entryCount || 0) + ' 件 / 作業 ' + workLines.length + ' 件</span></div>';
    if (res.totalRevenue != null) {
      html += '<div style="margin-top:8px; padding-top:8px; border-top:1px dashed #ffcc80; font-size:13px; display:flex; flex-wrap:wrap; gap:12px;">' +
        '<span>売上予測 <b style="color:#2e7d32;">' + yen(res.totalRevenue) + '</b></span>' +
        (res.totalRevenue != null ? (function () {
          const profit = res.totalRevenue - grand;
          return '<span>利益 <b style="color:' + (profit >= 0 ? '#1565c0' : '#c62828') + ';">' + yen(profit) + '</b></span>';
        })() : '') +
        '</div>';
    }
    html += '</div>';

    if (workPriced.length) {
      html += '<div style="margin-bottom:12px;"><div style="font-weight:bold; color:#5d4037; font-size:13px; margin-bottom:4px; border-bottom:1px solid #d7ccc8; padding-bottom:2px;">作業項目 <span style="font-weight:normal; color:#888;">小計 ' + yen(workTotal) + '</span></div>';
      workPriced.forEach(row => {
        const line = row.line;
        const p = row.priced;
        html += '<div style="display:flex; justify-content:space-between; gap:8px; padding:6px 0; border-bottom:1px solid #f0f0f0; font-size:13px;">' +
          '<div style="flex:1; min-width:0;"><div style="font-weight:bold; color:#333;">' + esc(line.workName) +
          (line.category ? ' <span style="font-weight:normal; color:#888; font-size:11px;">' + esc(line.category) + '</span>' : '') +
          '</div><div style="font-size:11px; color:#666; margin-top:2px;">労務 ' + yen(p.labor) + ' ／ 資材 ' + yen(p.material) + ' ／ 機械 ' + yen(p.machine) + '</div></div>' +
          '<div style="font-weight:bold; color:#e65100; white-space:nowrap;">' + yen(p.total) + '</div></div>';
      });
      html += '</div>';
    }

    if (!lines.length && !workPriced.length) {
      html += '<div style="color:#888; font-size:13px; padding:8px;">費目も作業項目もまだありません。作業を追加するか、管理画面で品目別原価を設定してください。</div>';
      result.innerHTML = html;
      return;
    }
    if (!lines.length) {
      result.innerHTML = html;
      return;
    }

    const byCat = {};
    lines.forEach(l => {
      const c = l.category || 'その他';
      if (!byCat[c]) byCat[c] = [];
      byCat[c].push(l);
    });

    html += '<div style="overflow:auto;">';
    Object.keys(byCat).sort((a, b) => a.localeCompare(b, 'ja')).forEach(cat => {
      const catTotal = byCat[cat].reduce((s, l) => s + (Number(l.amount) || 0), 0);
      html += '<div style="margin-bottom:12px;">' +
        '<div style="font-weight:bold; color:#bf360c; font-size:13px; margin-bottom:4px; border-bottom:1px solid #ffcc80; padding-bottom:2px;">' +
        esc(cat) + ' <span style="font-weight:normal; color:#888;">小計 ' + yen(catTotal) + '</span></div>';
      byCat[cat].forEach(l => {
        html += '<div style="display:flex; justify-content:space-between; gap:8px; padding:6px 0; border-bottom:1px solid #f0f0f0; font-size:13px;">' +
          '<div style="flex:1; min-width:0;">' +
          '<div style="font-weight:bold; color:#333;">' + esc(l.name) +
          (l.spec ? ' <span style="font-weight:normal; color:#888; font-size:11px;">' + esc(l.spec) + '</span>' : '') +
          '</div>' +
          '<div style="font-size:11px; color:#666; margin-top:2px;">' +
          esc(l.qtyPerBase) + ' × ' + esc(l.baseLabel) +
          (l.scale != null && l.base !== 'fixed' ? ' × ' + esc(l.scale) : '') +
          ' × ' + yen(l.unitPrice).replace('円', '') + esc(l.priceUnit || '円') +
          '</div></div>' +
          '<div style="font-weight:bold; color:#e65100; white-space:nowrap;">' + yen(l.amount) + '</div>' +
          '</div>';
      });
      html += '</div>';
    });
    html += '</div>';
    result.innerHTML = html;
  }

  // ===== 栽培計画: 原価プロファイル連携 =====
  window._cpCostProfile = null;
  window._cpCostProfileLoading = null;

  function scaleOfBase_(base, inputs) {
    if (base === 'area_a') return Number(inputs.areaA) || 0;
    if (base === 'tray') return Number(inputs.trays) || 0;
    if (base === 'plant') return Number(inputs.plants) || 0;
    if (base === 'yield_pack') return Number(inputs.yield) || 0;
    return 1;
  }

  window.computeCropEconomicsLocal_ = function (profile, inputs) {
    const entries = (profile && profile.entries) || [];
    let totalCost = 0;
    entries.forEach(e => {
      const unitPrice = Number(e.unitPrice != null ? e.unitPrice : 0) || 0;
      const qtyPerBase = Number(e.qtyPerBase != null ? e.qtyPerBase : 1) || 0;
      const base = e.base || 'fixed';
      totalCost += qtyPerBase * scaleOfBase_(base, inputs || {}) * unitPrice;
    });
    totalCost = Math.round(totalCost);
    const yieldPack = Number((inputs && inputs.yield) || 0) || 0;
    const sellRaw = profile && profile.sellPricePerPack;
    const sell = (sellRaw === '' || sellRaw == null) ? null : Number(sellRaw);
    const revenue = (sell != null && !isNaN(sell) && yieldPack > 0) ? Math.round(yieldPack * sell) : null;
    const profit = revenue != null ? (revenue - totalCost) : null;
    const areaA = Number((inputs && inputs.areaA) || 0) || 0;
    return {
      totalCost: totalCost,
      totalRevenue: revenue,
      profit: profit,
      costPerA: areaA > 0 ? Math.round(totalCost / areaA) : null,
      entryCount: entries.length,
      sellPricePerPack: sell,
      hasProfile: !!(profile && ((entries && entries.length) || (sell != null && !isNaN(sell))))
    };
  };

  window.getCpPlanCostInputs_ = function (plan) {
    if (!plan) return { areaA: 0, trays: 0, plants: 0, yield: 0 };
    const trays = Number(plan.trays) || 0;
    const holes = Number(plan.holes) || 0;
    const plants = (holes === 1) ? trays : (trays * (holes > 0 ? holes : 0));
    return {
      areaA: Number(plan.areaA) || 0,
      trays: trays,
      plants: plants,
      yield: Number(plan.yield) || 0
    };
  };

  window.updateCpCostProfileHint_ = function () {
    const el = document.getElementById('cpCostProfileHint');
    if (!el) return;
    const p = window._cpCostProfile;
    if (!p || !p.cropName) {
      el.innerHTML = '<span style="color:#888;">作物を選んでから、ここで原価プロファイルを読み込みます</span>';
      return;
    }
    const n = (p.entries && p.entries.length) || 0;
    const sell = p.sellPricePerPack;
    if (!n && (sell === '' || sell == null)) {
      el.innerHTML = '<span style="color:#c62828;">「' + esc(p.cropName) + '」の品目別原価設定がありません（管理画面で登録）</span>';
      return;
    }
    const bits = [];
    bits.push('原価項目 ' + n + '件');
    if (sell !== '' && sell != null) bits.push('出荷単価 ' + Number(sell).toLocaleString('ja-JP') + '円');
    else bits.push('<span style="color:#e65100;">出荷単価未設定</span>');
    el.innerHTML = '<span style="color:#2e7d32;">✓ ' + esc(p.cropName) + ' の原価プロファイル適用中</span> — ' + bits.join(' ／ ');
  };

  function isCpCostTabOpen_() {
    const panel = document.getElementById('cpBottomPanelCost');
    return !!(panel && panel.classList.contains('is-open') && !panel.hidden);
  }

  // 1計画に複数作物があるとき用の、作物ごとの原価プロファイル
  window._cpCostProfiles = window._cpCostProfiles || {};
  const cpCostProfileFetching_ = {};

  function costProfileOfPlan_(plan) {
    const crop = String((plan && plan.crop) || '').trim();
    const active = window._cpCostProfile;
    if (active && active.cropName === crop) return active;
    return (window._cpCostProfiles || {})[crop] || null;
  }

  /** 編集中以外の作物の原価プロファイルも読み込む（原価タブ表示中のみ） */
  async function loadOtherCpCostProfiles_() {
    if (!isCpCostTabOpen_() || typeof callGAS !== 'function') return;
    const crops = [];
    (typeof cpPlans !== 'undefined' ? cpPlans : []).forEach(p => {
      const c = String((p && p.crop) || '').trim();
      if (c && crops.indexOf(c) < 0 && !costProfileOfPlan_(p) && !cpCostProfileFetching_[c]) crops.push(c);
    });
    for (let i = 0; i < crops.length; i++) {
      const crop = crops[i];
      const store = window._cpCostProfiles;
      cpCostProfileFetching_[crop] = true;
      try {
        const res = await callGAS('getCropCostPlan', { cropName: crop });
        const plan = (res && res.plan) || { entries: [], sellPricePerPack: '' };
        store[crop] = { cropName: crop, entries: plan.entries || [], sellPricePerPack: plan.sellPricePerPack };
      } catch (e) {
        store[crop] = { cropName: crop, entries: [], sellPricePerPack: '', _error: true };
      } finally {
        delete cpCostProfileFetching_[crop];
      }
    }
    if (crops.length) window.refreshAllCpPlanEconomics_();
  }

  window.loadCpCostProfileForCrop = async function (cropName) {
    const crop = String(cropName || '').trim();
    const hint = document.getElementById('cpCostProfileHint');
    if (!crop) {
      window._cpCostProfile = null;
      window.updateCpCostProfileHint_();
      window.refreshAllCpPlanEconomics_();
      return null;
    }
    if (window._cpCostProfile && window._cpCostProfile.cropName === crop && !window._cpCostProfile._forceReload) {
      window.updateCpCostProfileHint_();
      window.refreshAllCpPlanEconomics_();
      loadOtherCpCostProfiles_();
      return window._cpCostProfile;
    }
    // 読み込み表示は原価タブが開いているときだけ出す
    const showLoading = isCpCostTabOpen_() && hint && window.AppLoading;
    const loading = showLoading
      ? AppLoading.inline(hint, {
          label: '原価プロファイルを読み込み中...',
          detail: crop,
          delay: 100
        })
      : null;
    const token = Symbol('costProfile');
    window._cpCostProfileLoading = token;
    try {
      if (typeof callGAS !== 'function') throw new Error('通信不可');
      const res = await callGAS('getCropCostPlan', { cropName: crop });
      if (window._cpCostProfileLoading !== token) {
        if (loading) loading.done();
        return null;
      }
      const plan = (res && res.plan) || { cropName: crop, entries: [], sellPricePerPack: '' };
      window._cpCostProfile = {
        cropName: plan.cropName || crop,
        entries: plan.entries || [],
        sellPricePerPack: plan.sellPricePerPack
      };
      window._cpCostProfiles[crop] = window._cpCostProfile;
      const sellInput = document.getElementById('cpCostSellPriceOverride');
      if (sellInput && document.activeElement !== sellInput) {
        sellInput.value = (plan.sellPricePerPack === '' || plan.sellPricePerPack == null) ? '' : plan.sellPricePerPack;
      }
      if (loading) loading.done();
      window.updateCpCostProfileHint_();
      window.refreshAllCpPlanEconomics_();
      loadOtherCpCostProfiles_();
      return window._cpCostProfile;
    } catch (e) {
      if (window._cpCostProfileLoading !== token) {
        if (loading) loading.done();
        return null;
      }
      window._cpCostProfile = { cropName: crop, entries: [], sellPricePerPack: '', _error: true };
      if (loading) loading.done();
      window.updateCpCostProfileHint_();
      window.refreshAllCpPlanEconomics_();
      return null;
    }
  };

  window.onCpCropChangedForCost = function () {
    const crop = (typeof getCpVal === 'function') ? getCpVal('cpCrop') : '';
    // 作物変更時はキャッシュを切る。実ロードは原価タブ表示時に行う
    if (window._cpCostProfile && window._cpCostProfile.cropName !== String(crop || '').trim()) {
      window._cpCostProfile = null;
    }
    window._cpCostProfilePendingCrop = String(crop || '').trim();
    window.updateCpCostProfileHint_();
    if (isCpCostTabOpen_()) {
      window.loadCpCostProfileForCrop(crop);
    } else {
      window.refreshAllCpPlanEconomics_();
    }
  };

  window.ensureCpCostProfileLoaded_ = function () {
    const crop = (typeof getCpVal === 'function')
      ? getCpVal('cpCrop')
      : (window._cpCostProfilePendingCrop || '');
    return window.loadCpCostProfileForCrop(crop);
  };

  window.onCpCostSellPriceOverride = function () {
    const raw = (document.getElementById('cpCostSellPriceOverride') || {}).value;
    if (!window._cpCostProfile) {
      const crop = (typeof getCpVal === 'function') ? getCpVal('cpCrop') : '';
      if (!crop) return;
      window._cpCostProfile = { cropName: crop, entries: [], sellPricePerPack: '' };
    }
    window._cpCostProfile.sellPricePerPack = (raw === '' || raw == null) ? '' : Number(raw);
    window.updateCpCostProfileHint_();
    window.refreshAllCpPlanEconomics_();
  };

  window.refreshCpPlanEconomics = function (planId) {
    const el = document.getElementById('cpFinance_' + planId);
    const plan = (typeof cpPlans !== 'undefined' ? cpPlans : []).find(p => p.id === planId);
    if (!el) return;
    if (!plan) {
      el.textContent = '';
      return;
    }
    const profile = costProfileOfPlan_(plan);
    if (!profile) {
      el.innerHTML = '<span style="color:#999;">原価—</span>';
      loadOtherCpCostProfiles_();
      window.refreshCpCostSummaryBar_();
      return;
    }
    const eco = window.computeCropEconomicsLocal_(profile, window.getCpPlanCostInputs_(plan));
    if (!eco.hasProfile && !eco.entryCount) {
      el.innerHTML = '<span style="color:#999;">原価未設定</span>';
      window.refreshCpCostSummaryBar_();
      return;
    }
    const parts = [];
    parts.push('<span style="color:#e65100;">原価 ' + yen(eco.totalCost) + '</span>');
    if (eco.totalRevenue != null) {
      parts.push('<span style="color:#2e7d32;">売上 ' + yen(eco.totalRevenue) + '</span>');
      parts.push('<span style="color:' + (eco.profit >= 0 ? '#1565c0' : '#c62828') + ';">益 ' + yen(eco.profit) + '</span>');
    } else {
      parts.push('<span style="color:#999;">売上—</span>');
    }
    el.innerHTML = parts.join(' <span style="color:#ccc;">|</span> ');
    window.refreshCpCostSummaryBar_();
  };

  window.refreshAllCpPlanEconomics_ = function () {
    (typeof cpPlans !== 'undefined' ? cpPlans : []).forEach(p => {
      if (p && p.id) window.refreshCpPlanEconomics(p.id);
    });
    window.refreshCpCostSummaryBar_();
  };

  window.refreshCpCostSummaryBar_ = function () {
    const bar = document.getElementById('cpCostSummaryBar');
    const empty = document.getElementById('cpCostSummaryEmpty');
    if (!bar) return;
    const profile = window._cpCostProfile;
    const plans = (typeof cpPlans !== 'undefined' ? cpPlans : []).filter(p => p && costProfileOfPlan_(p));
    const cropNames = plans.map(p => p.crop).filter((c, i, arr) => arr.indexOf(c) === i);
    if (!profile || !profile.cropName) {
      bar.style.display = 'none';
      if (empty) empty.style.display = 'block';
      return;
    }
    bar.style.display = 'block';
    if (empty) empty.style.display = 'none';
    let cost = 0, rev = 0, hasRev = false, area = 0, yieldSum = 0;
    plans.forEach(p => {
      const eco = window.computeCropEconomicsLocal_(costProfileOfPlan_(p), window.getCpPlanCostInputs_(p));
      cost += eco.totalCost || 0;
      if (eco.totalRevenue != null) {
        rev += eco.totalRevenue;
        hasRev = true;
      }
      area += Number(p.areaA) || 0;
      yieldSum += Number(p.yield) || 0;
    });
    const profit = hasRev ? (rev - cost) : null;
    const costEl = document.getElementById('cpCostSumCost');
    const revEl = document.getElementById('cpCostSumRevenue');
    const profitEl = document.getElementById('cpCostSumProfit');
    const metaEl = document.getElementById('cpCostSumMeta');
    if (costEl) costEl.textContent = yen(cost);
    if (revEl) revEl.textContent = hasRev ? yen(rev) : '—（出荷単価を設定）';
    if (profitEl) {
      profitEl.textContent = profit != null ? yen(profit) : '—';
      profitEl.style.color = profit == null ? '#888' : (profit >= 0 ? '#1565c0' : '#c62828');
    }
    if (metaEl) {
      metaEl.textContent = '面積合計 ' + (Math.round(area * 10) / 10) + 'a ／ 出荷予測 ' +
        yieldSum.toLocaleString('ja-JP') + ' ／ 計画 ' + plans.length + '件' +
        (cropNames.length > 1 ? '（' + cropNames.join('・') + ' の合計）' : '');
    }
  };
})();
