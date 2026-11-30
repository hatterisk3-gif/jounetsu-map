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
      '<div style="font-size:11px; color:#888; margin-top:6px;">費目の追加・用量変更は管理画面の品目別原価設定で行います。</div>';
  }

  window.closeCropCostCalcModal = function () {
    const m = document.getElementById('cropCostCalcModal');
    if (m) m.style.display = 'none';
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
    setVal_('costCalcSellPrice', (plan.sellPricePerPack === '' || plan.sellPricePerPack == null) ? '' : plan.sellPricePerPack);
    refreshDensityLabel_();
    applyAutoScale_(true);
    renderProfileBox_(plan);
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
      const planRes = await callGAS('saveCropCostPlan', {
        cropName: crop,
        entries: prev.entries || [],
        sellPricePerPack: sellPricePerPack,
        userName: userName
      });
      if (planRes && planRes.plan) {
        window._costCalcState.plan = planRes.plan;
        renderProfileBox_(planRes.plan);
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
    const costPer10a = (area > 0 && res.totalCost != null)
      ? Math.round(res.totalCost * (10 / area))
      : (res.costPerA != null ? Math.round(res.costPerA * 10) : null);
    let html = '<div style="background:#fff8e1; border:1px solid #ffe082; border-radius:8px; padding:12px; margin-bottom:12px;">' +
      '<div style="font-size:13px; color:#555; margin-bottom:4px;">' + esc(res.cropName) + ' の概算原価</div>' +
      '<div style="font-size:26px; font-weight:bold; color:#e65100;">' + yen(res.totalCost) + '</div>' +
      '<div style="font-size:12px; color:#666; margin-top:6px; display:flex; flex-wrap:wrap; gap:10px;">';
    if (costPer10a != null) html += '<span style="font-weight:bold; color:#bf360c;">10aあたり ' + yen(costPer10a) + '</span>';
    if (res.costPerA != null) html += '<span>aあたり ' + yen(res.costPerA) + '</span>';
    if (res.costPerPack != null) html += '<span>出荷単位あたり ' + yen(res.costPerPack) + '</span>';
    html += '<span>明細 ' + (res.entryCount || 0) + ' 件</span></div>';
    if (res.totalRevenue != null) {
      html += '<div style="margin-top:8px; padding-top:8px; border-top:1px dashed #ffcc80; font-size:13px; display:flex; flex-wrap:wrap; gap:12px;">' +
        '<span>売上予測 <b style="color:#2e7d32;">' + yen(res.totalRevenue) + '</b></span>' +
        (res.profit != null ? '<span>利益 <b style="color:' + (res.profit >= 0 ? '#1565c0' : '#c62828') + ';">' + yen(res.profit) + '</b></span>' : '') +
        '</div>';
    }
    html += '</div>';

    if (!lines.length) {
      html += '<div style="color:#888; font-size:13px; padding:8px;">この作物の品目別原価設定がありません。管理画面で設定してください。</div>';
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
      const sellInput = document.getElementById('cpCostSellPriceOverride');
      if (sellInput && document.activeElement !== sellInput) {
        sellInput.value = (plan.sellPricePerPack === '' || plan.sellPricePerPack == null) ? '' : plan.sellPricePerPack;
      }
      if (loading) loading.done();
      window.updateCpCostProfileHint_();
      window.refreshAllCpPlanEconomics_();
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
    const profile = window._cpCostProfile;
    if (!profile || profile.cropName !== plan.crop) {
      el.innerHTML = '<span style="color:#999;">原価—</span>';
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
    const plans = (typeof cpPlans !== 'undefined' ? cpPlans : []).filter(p =>
      p && profile && p.crop === profile.cropName
    );
    if (!profile || !profile.cropName) {
      bar.style.display = 'none';
      if (empty) empty.style.display = 'block';
      return;
    }
    bar.style.display = 'block';
    if (empty) empty.style.display = 'none';
    let cost = 0, rev = 0, hasRev = false, area = 0, yieldSum = 0;
    plans.forEach(p => {
      const eco = window.computeCropEconomicsLocal_(profile, window.getCpPlanCostInputs_(p));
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
        yieldSum.toLocaleString('ja-JP') + ' ／ 計画 ' + plans.length + '件';
    }
  };
})();
