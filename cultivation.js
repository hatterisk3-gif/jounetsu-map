// --- Cultivation Plan Feature ---

let cpMasterData = null;

// プルダウン→ボタン化する select
const CHOICE_BUTTON_SELECT_IDS = [
    'cpYear', 'cpLocation', 'cpCrop', 'cpClimate', 'cpFieldCondition',
    'cpPreset', 'cpTrayHoles', 'cpRows', 'cpPlantSpacing', 'cpRidgeSpacing',
    'cpYieldPerPlant', 'cpItemsPerPack', 'cpVariety',
    'crCrop', 'crClimate'
];

// 変更時に品種カードへ同期する栽培パラメーター（カード個別の収穫率・成苗率は対象外）
const CP_PARAM_SYNC_SELECT_IDS = [
    'cpTrayHoles', 'cpRows', 'cpPlantSpacing', 'cpRidgeSpacing',
    'cpYieldPerPlant', 'cpItemsPerPack'
];

/** ステップ3: 複数品種の選択状態（追加待ち） */
function getCpPendingVarietySet_() {
    if (!(window._cpPendingVarietySet instanceof Set)) {
        window._cpPendingVarietySet = new Set();
    }
    return window._cpPendingVarietySet;
}

function clearCpPendingVarieties_() {
    getCpPendingVarietySet_().clear();
}

/** 同じ作物・品種の作付けが計画に入っているか（crop省略時は編集中の作物） */
function isCpVarietyAlreadyInPlans_(variety, crop) {
    const v = String(variety || '').trim();
    if (!v) return false;
    const c = String(crop != null ? crop : (getCpVal('cpCrop') || '')).trim();
    return Array.isArray(cpPlans) && cpPlans.some(p => {
        if (!p || String(p.variety || '').trim() !== v) return false;
        const pc = String(p.crop || '').trim();
        return !c || !pc || pc === c;
    });
}

// ===== 通常モードの多品目対応（1計画に複数作物） =====
/** 計画に含める作物。先頭が代表作物（計画名・保存キーに使用） */
let cpNormalCrops = [];
/** 作物ごとの選択中品種とパラメーター { [crop]: { pending, params, preset } } */
let cpNormalCropStates = {};
/** 作物切替の途中。フォームの値を作付けへ同期しない */
let cpNormalCropSwitching = false;

const CP_CROP_PARAM_IDS = {
    holes: 'cpTrayHoles',
    rows: 'cpRows',
    pSpace: 'cpPlantSpacing',
    rSpace: 'cpRidgeSpacing',
    yieldPerPlant: 'cpYieldPerPlant',
    itemsPerPack: 'cpItemsPerPack',
    yieldRate: 'cpYieldRate',
    seedlingSuccess: 'cpSeedlingSuccess'
};

function normCpCrop_(crop) {
    return String(crop == null ? '' : crop).trim();
}

/** 代表作物（最初に選んだ作物） */
function getCpPlanPrimaryCrop_() {
    return cpNormalCrops[0] || normCpCrop_(getCpVal('cpCrop'));
}

function getCpPlanCropList_() {
    if (cpNormalCrops.length) return cpNormalCrops.slice();
    const c = normCpCrop_(getCpVal('cpCrop'));
    return c ? [c] : [];
}

function getCpPlansOfCrop_(crop) {
    const c = normCpCrop_(crop);
    return (Array.isArray(cpPlans) ? cpPlans : []).filter(p => p && normCpCrop_(p.crop) === c);
}

function captureCpCropParams_() {
    const params = {};
    Object.keys(CP_CROP_PARAM_IDS).forEach(k => {
        const v = getCpVal(CP_CROP_PARAM_IDS[k]);
        params[k] = v == null ? '' : v;
    });
    return params;
}

/** 作付けの値から作物のパラメーターを復元（保存済み計画の読込時） */
function deriveCpCropParamsFromPlans_(crop) {
    const rows = getCpPlansOfCrop_(crop).filter(p => normCpCrop_(p.variety));
    if (!rows.length) return null;
    const base = rows.find(p => !p.pSpaceCustom) || rows[0];
    const params = {};
    Object.keys(CP_CROP_PARAM_IDS).forEach(k => {
        params[k] = (base[k] == null || base[k] === 0) ? '' : base[k];
    });
    return params;
}

function applyCpCropState_(state) {
    if (!state || !state.params) return;
    Object.keys(CP_CROP_PARAM_IDS).forEach(k => {
        if (state.params[k] !== undefined) setCpVal(CP_CROP_PARAM_IDS[k], state.params[k]);
    });
    const presetSel = document.getElementById('cpPreset');
    if (presetSel) {
        const want = String(state.preset || '');
        presetSel.value = Array.from(presetSel.options).some(o => o.value === want) ? want : '';
        ['btnDeletePreset', 'btnRenamePreset'].forEach(id => {
            const btn = document.getElementById(id);
            if (btn) btn.style.display = presetSel.value ? 'inline-block' : 'none';
        });
        refreshChoiceButtons('cpPreset');
    }
}

function stashCpNormalCropState_(crop) {
    const c = normCpCrop_(crop);
    if (!c || cpNormalCrops.indexOf(c) < 0) return;
    cpNormalCropStates[c] = {
        pending: Array.from(getCpPendingVarietySet_()),
        params: captureCpCropParams_(),
        preset: getSelectedPresetKey()
    };
}

/** 編集中の作物も含めた、作物ごとの状態の控え（元に戻す用） */
function snapshotCpNormalCropStates_() {
    const active = normCpCrop_(window._cpPendingVarietyCrop);
    if (active) stashCpNormalCropState_(active);
    const out = {};
    cpNormalCrops.forEach(c => { if (cpNormalCropStates[c]) out[c] = cpNormalCropStates[c]; });
    return JSON.parse(JSON.stringify(out));
}

/** 指定作物の栽培パラメーター（編集中の作物はフォーム、それ以外は控え） */
function getCpCropParam_(crop, key) {
    const c = normCpCrop_(crop);
    let v = '';
    if (!c || c === normCpCrop_(getCpVal('cpCrop'))) {
        v = getCpVal(CP_CROP_PARAM_IDS[key]);
    } else if (cpNormalCropStates[c] && cpNormalCropStates[c].params) {
        v = cpNormalCropStates[c].params[key];
    } else {
        const derived = deriveCpCropParamsFromPlans_(c);
        v = derived ? derived[key] : '';
    }
    const n = parseFloat(v);
    return isNaN(n) ? 0 : n;
}
window.getCpCropParam_ = getCpCropParam_;

/** 作物一覧を作り直す（新規作成・保存済み計画の読込・一括反映） */
function resetCpNormalCrops_(crops, activeCrop) {
    const list = [];
    (crops || []).forEach(raw => {
        const c = normCpCrop_(raw);
        if (c && c !== 'custom' && list.indexOf(c) < 0) list.push(c);
    });
    cpNormalCrops = list;
    cpNormalCropStates = {};
    window._cpCostProfiles = {};
    clearCpPendingVarieties_();
    window._cpPendingVarietyCrop = undefined;
    const vSel = document.getElementById('cpVariety');
    if (vSel) vSel.value = '';
    list.forEach(c => {
        const params = deriveCpCropParamsFromPlans_(c);
        if (params) cpNormalCropStates[c] = { pending: [], params: params, preset: '' };
    });
    const active = normCpCrop_(activeCrop);
    if (active && cpNormalCropStates[active]) {
        applyCpCropState_(cpNormalCropStates[active]);
        window._cpPendingVarietyCrop = active;
    }
    renderCpNormalCropUi_();
}

/** 作物欄の選択を作物一覧へ反映する（何度呼んでもよい） */
function syncCpNormalCropFromSelect_() {
    const crop = normCpCrop_(getCpVal('cpCrop'));
    if (!crop || crop === 'custom') return false;
    if (cpNormalCrops.indexOf(crop) >= 0) return false;
    const active = normCpCrop_(window._cpPendingVarietyCrop);
    const idx = active ? cpNormalCrops.indexOf(active) : -1;
    const activeInUse = idx >= 0 && (getCpPendingVarietySet_().size > 0
        || getCpPlansOfCrop_(active).some(p => normCpCrop_(p.variety)));
    if (idx >= 0 && !activeInUse) {
        // まだ何も入れていない作物は、選び直しとして置き換える
        cpNormalCrops[idx] = crop;
        delete cpNormalCropStates[active];
    } else {
        cpNormalCrops.push(crop);
    }
    renderCpNormalCropUi_();
    return true;
}

/** 編集する作物を切り替える */
function switchCpNormalCrop(crop) {
    const c = normCpCrop_(crop);
    if (!c || cpNormalCrops.indexOf(c) < 0) return false;
    if (normCpCrop_(getCpVal('cpCrop')) !== c || getCpVal('cpCrop') !== c) {
        setChoiceValue('cpCrop', c, true);
    }
    renderCpNormalCropUi_();
    return true;
}

/** 計画に作物を追加して、その作物の編集へ移る */
function addCpNormalCrop(crop) {
    let c = normCpCrop_(crop);
    if (c === '__custom__') c = normCpCrop_(prompt('追加する作物名を入力してください', ''));
    if (!c || c === 'custom') return false;
    syncCpNormalCropFromSelect_();
    const isNew = cpNormalCrops.indexOf(c) < 0;
    if (isNew) {
        rememberCustomCrop(c);
        cpNormalCrops.push(c);
    }
    switchCpNormalCrop(c);
    updateCpDefaultPlanName();
    if (isNew && typeof pushCpEditHistory === 'function') pushCpEditHistory();
    return true;
}

/** 計画から作物を外す。作付けが残る場合は確認し、了承時だけ一緒に削除する */
function removeCpNormalCrop(crop) {
    const c = normCpCrop_(crop);
    const idx = cpNormalCrops.indexOf(c);
    if (idx < 0 || cpNormalCrops.length <= 1) return false;
    const rows = getCpPlansOfCrop_(c);
    const filled = rows.filter(p => normCpCrop_(p.variety));
    if (filled.length) {
        const executed = filled.filter(p => p.status === 'executed').length;
        const ok = confirm(`「${c}」には作付けが${filled.length}件あります。\n` +
            `作物を外すと、この${filled.length}件の作付けも計画から削除されます。` +
            (executed ? `\n（うち${executed}件は実行済みです。登録済みの作業予定は残ります）` : '') +
            '\n\nよろしいですか？');
        if (!ok) return false;
    }
    rows.forEach(p => removeCpPlanRow(p.id, { silentHistory: true }));
    const wasActive = normCpCrop_(getCpVal('cpCrop')) === c;
    cpNormalCrops.splice(idx, 1);
    delete cpNormalCropStates[c];
    if (wasActive) {
        clearCpPendingVarieties_();
        switchCpNormalCrop(cpNormalCrops[0]);
    }
    updateCpDefaultPlanName();
    if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
    if (typeof refreshCpStepNextButtons === 'function') refreshCpStepNextButtons();
    if (typeof pushCpEditHistory === 'function') pushCpEditHistory();
    return true;
}

/** 作物名の変更を、開いている計画へ反映 */
function renameCpNormalCrop_(oldName, newName) {
    const from = normCpCrop_(oldName);
    const to = normCpCrop_(newName);
    if (!from || !to || from === to) return;
    getCpPlansOfCrop_(from).forEach(p => {
        p.crop = to;
        const card = document.getElementById('cpLeftCard_' + p.id);
        const badge = card && card.querySelector('span[style*="background:#1976D2"]');
        if (badge) badge.textContent = to;
    });
    const idx = cpNormalCrops.indexOf(from);
    if (idx >= 0) {
        if (cpNormalCrops.indexOf(to) >= 0) cpNormalCrops.splice(idx, 1);
        else cpNormalCrops[idx] = to;
    }
    if (cpNormalCropStates[from]) {
        if (!cpNormalCropStates[to]) cpNormalCropStates[to] = cpNormalCropStates[from];
        delete cpNormalCropStates[from];
    }
    if (normCpCrop_(window._cpPendingVarietyCrop) === from) window._cpPendingVarietyCrop = to;
    renderCpNormalCropUi_();
}

/** 作物ごとの追加待ち品種（編集中の作物も含む） */
function getCpPendingVarietiesOfCrop_(crop) {
    const c = normCpCrop_(crop);
    if (c === normCpCrop_(getCpVal('cpCrop'))) return getCpStep3PendingVarieties_();
    const st = cpNormalCropStates[c];
    return ((st && st.pending) || []).filter(v => v && v !== 'custom' && !isCpVarietyAlreadyInPlans_(v, c));
}

/** 全作物の追加待ち品種 [{ crop, variety }] */
function getCpAllPendingVarieties_() {
    const jobs = [];
    getCpPlanCropList_().forEach(c => {
        getCpPendingVarietiesOfCrop_(c).forEach(v => jobs.push({ crop: c, variety: v }));
    });
    return jobs;
}

/** 作物チップ・追加セレクト・ステップ2/3の作物タブを描画 */
function renderCpNormalCropUi_() {
    const active = normCpCrop_(getCpVal('cpCrop'));
    const crops = cpNormalCrops.slice();
    const multi = crops.length > 1;
    const countText = (c) => {
        const rows = getCpPlansOfCrop_(c).filter(p => normCpCrop_(p.variety)).length;
        const pending = getCpPendingVarietiesOfCrop_(c).length;
        const bits = [];
        if (rows) bits.push('作付け' + rows);
        if (pending) bits.push('選択中' + pending);
        return bits.join('・') || '品種未選択';
    };

    const area = document.getElementById('cpNormalSelectedCropsArea');
    if (area) {
        area.innerHTML = '';
        if (!crops.length) {
            const empty = document.createElement('span');
            empty.style.cssText = 'font-size:11.5px; color:#78909C;';
            empty.textContent = '上で作物を選ぶと、ここに表示されます。';
            area.appendChild(empty);
        }
        crops.forEach((c, i) => {
            const on = c === active;
            const chip = document.createElement('span');
            chip.className = 'cp-crop-chip' + (on ? ' is-active' : '');
            chip.style.cssText = 'display:inline-flex; align-items:stretch; max-width:100%; border-radius:16px; overflow:hidden; border:1.5px solid ' +
                (on ? '#2E7D32' : '#A5D6A7') + '; background:' + (on ? '#43A047' : '#fff') + ';';
            const main = document.createElement('button');
            main.type = 'button';
            main.dataset.crop = c;
            main.setAttribute('aria-pressed', on ? 'true' : 'false');
            main.title = on ? '編集中の作物' : 'タップで編集する作物を切り替え';
            main.style.cssText = 'display:inline-flex; align-items:center; gap:5px; min-height:32px; padding:4px 10px; border:none; background:transparent; color:' +
                (on ? '#fff' : '#2E7D32') + '; font-size:12.5px; font-weight:bold; cursor:pointer; min-width:0;';
            if (i === 0) {
                const badge = document.createElement('span');
                badge.textContent = '代表';
                badge.title = '計画名に使われる作物';
                badge.style.cssText = 'font-size:9.5px; padding:1px 5px; border-radius:8px; background:#FFF59D; color:#5D4037; flex-shrink:0;';
                main.appendChild(badge);
            }
            const name = document.createElement('span');
            name.textContent = c;
            name.style.cssText = 'overflow:hidden; text-overflow:ellipsis; white-space:nowrap;';
            const cnt = document.createElement('small');
            cnt.textContent = countText(c);
            cnt.style.cssText = 'font-size:10px; font-weight:normal; opacity:0.9; white-space:nowrap;';
            main.appendChild(name);
            main.appendChild(cnt);
            main.onclick = () => switchCpNormalCrop(c);
            chip.appendChild(main);
            if (multi) {
                const del = document.createElement('button');
                del.type = 'button';
                del.textContent = '×';
                del.setAttribute('aria-label', c + 'を計画から外す');
                del.style.cssText = 'min-width:30px; border:none; border-left:1px solid ' + (on ? 'rgba(255,255,255,0.4)' : '#C8E6C9') +
                    '; background:transparent; color:' + (on ? '#fff' : '#C62828') + '; font-size:15px; font-weight:bold; cursor:pointer;';
                del.onclick = () => removeCpNormalCrop(c);
                chip.appendChild(del);
            }
            area.appendChild(chip);
        });
    }

    const addSel = document.getElementById('cpNormalAddCropSelect');
    if (addSel && document.activeElement !== addSel) {
        addSel.innerHTML = '';
        const addOpt = (value, text) => {
            const o = document.createElement('option');
            o.value = value;
            o.textContent = text;
            addSel.appendChild(o);
        };
        addOpt('', '＋ 品目を追加...');
        getAllKnownCrops().filter(c => crops.indexOf(c) < 0).forEach(c => addOpt(c, c));
        addOpt('__custom__', 'その他（手入力）...');
    }

    [['cpStep2CropTabs', 'cpStep2CropTabButtons'], ['cpStep3CropTabs', 'cpStep3CropTabButtons']].forEach(ids => {
        const box = document.getElementById(ids[0]);
        const btns = document.getElementById(ids[1]);
        if (!box || !btns) return;
        box.style.display = multi ? '' : 'none';
        btns.innerHTML = '';
        if (!multi) return;
        crops.forEach(c => {
            const on = c === active;
            const b = document.createElement('button');
            b.type = 'button';
            b.dataset.crop = c;
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            b.style.cssText = 'min-height:34px; padding:5px 12px; border-radius:8px; font-size:12.5px; font-weight:bold; cursor:pointer; border:1.5px solid ' +
                (on ? '#2E7D32; background:#43A047; color:#fff;' : '#A5D6A7; background:#fff; color:#2E7D32;');
            b.textContent = c;
            const sm = document.createElement('small');
            sm.textContent = '　' + countText(c);
            sm.style.cssText = 'font-size:10px; font-weight:normal;';
            b.appendChild(sm);
            b.onclick = () => switchCpNormalCrop(c);
            btns.appendChild(b);
        });
    });
}

window.addCpNormalCrop = addCpNormalCrop;
window.removeCpNormalCrop = removeCpNormalCrop;
window.switchCpNormalCrop = switchCpNormalCrop;
window.syncCpNormalCropFromSelect_ = syncCpNormalCropFromSelect_;
window.getCpPlanPrimaryCrop_ = getCpPlanPrimaryCrop_;
window.getCpPlanCropList_ = getCpPlanCropList_;

function toggleCpPendingVariety_(variety) {
    const v = String(variety || '').trim();
    if (!v || v === 'custom') return false;
    if (isCpVarietyAlreadyInPlans_(v)) return false;
    const set = getCpPendingVarietySet_();
    if (set.has(v)) set.delete(v);
    else set.add(v);
    return true;
}

function syncCpVarietySelectFromPending_() {
    const set = getCpPendingVarietySet_();
    const pending = Array.from(set).filter(v => v && v !== 'custom' && !isCpVarietyAlreadyInPlans_(v));
    const sel = document.getElementById('cpVariety');
    if (!sel) return;
    const next = pending.length ? pending[pending.length - 1] : '';
    if (next && !Array.from(sel.options).some(o => String(o.value) === String(next))) {
        const opt = document.createElement('option');
        opt.value = next;
        opt.text = next;
        const customOpt = Array.from(sel.options).find(o => o.value === 'custom');
        if (customOpt) sel.insertBefore(opt, customOpt);
        else sel.appendChild(opt);
    }
    sel.value = next;
    const customInp = document.getElementById('cpVariety_custom');
    if (customInp) {
        customInp.style.display = 'none';
        customInp.value = '';
    }
}

function seedCpPendingVarietiesFromSelect_() {
    const set = getCpPendingVarietySet_();
    if (set.size > 0) return;
    const v = String(typeof getCpVal === 'function' ? (getCpVal('cpVariety') || '') : '').trim();
    if (v && v !== 'custom' && !isCpVarietyAlreadyInPlans_(v)) set.add(v);
}

function refreshChoiceButtons(selectId) {
    const sel = document.getElementById(selectId);
    if (!sel || sel.tagName !== 'SELECT') return;

    sel.style.display = 'none';

    let wrap = document.getElementById(selectId + '_btns');
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = selectId + '_btns';
        wrap.className = 'cp-choice-btns';
        wrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;width:100%;';

        const parent = sel.parentNode;
        const parentStyle = parent ? getComputedStyle(parent) : null;
        const isRowFlex = parent && (parent.style.display === 'flex' || (parentStyle && parentStyle.display === 'flex')) && (!parentStyle || parentStyle.flexDirection !== 'column');
        if (isRowFlex) {
            parent.style.flexWrap = 'wrap';
            wrap.style.flex = '1 1 100%';
        }
        sel.insertAdjacentElement('afterend', wrap);

        const custom = document.getElementById(selectId + '_custom');
        if (custom && custom.parentNode === parent) {
            custom.style.width = '100%';
            custom.style.marginTop = '4px';
            custom.style.boxSizing = 'border-box';
            if (isRowFlex) custom.style.flex = '1 1 100%';
            wrap.insertAdjacentElement('afterend', custom);
        }
    }

    const isCr = selectId.startsWith('cr');
    const accent = isCr ? '#FF9800' : '#4CAF50';
    const accentDark = isCr ? '#EF6C00' : '#388E3C';
    const current = sel.value;
    wrap.innerHTML = '';

    if (selectId === 'cpVariety') {
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.gap = '8px';
        wrap.style.alignItems = 'stretch';
        wrap.style.width = '100%';

        seedCpPendingVarietiesFromSelect_();
        const pendingSet = getCpPendingVarietySet_();

        const groups = new Map();
        let addBtn = null;
        let totalCount = 0;
        let pendingCount = 0;

        Array.from(sel.options).forEach(opt => {
            if (opt.value === '') return;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.dataset.value = opt.value;
            const isCustom = opt.value === 'custom';
            const isCpVarietyAdd = isCustom;
            const canManageVariety = !isCustom;
            const showSideActions = canManageVariety;
            const alreadyAdded = !isCustom && isCpVarietyAlreadyInPlans_(opt.value);
            const isActive = !isCustom && !alreadyAdded && pendingSet.has(String(opt.value));
            if (isActive) pendingCount++;
            const cropForMeta = typeof getCpVal === 'function' ? getCpVal('cpCrop') : '';
            const varietyMeta = (canManageVariety && cropForMeta && typeof lookupVarietyMeta === 'function')
                ? lookupVarietyMeta(cropForMeta, opt.value)
                : null;
            const hasMaker = !canManageVariety || !!(varietyMeta && String(varietyMeta.maker || '').trim());
            const hasGrain = !canManageVariety || hasRegisteredGrainCount_(varietyMeta && varietyMeta.grainCount);

            if (isCpVarietyAdd) {
                btn.style.cssText = 'padding:6px 12px;border:1.5px dashed #FFB74D;border-radius:6px;background:#FFF3E0;color:#E65100;cursor:pointer;font-size:12.5px;font-weight:bold;line-height:1.25;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;';
            } else if (alreadyAdded) {
                btn.style.cssText = `padding:6px ${showSideActions ? '8' : '12'}px 6px 12px;border:1.5px solid #90CAF9;border-radius:6px;background:#E3F2FD;color:#1565C0;cursor:default;font-size:12.5px;font-weight:bold;line-height:1.25;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;opacity:0.92;`;
            } else if (isActive) {
                btn.style.cssText = `padding:6px ${showSideActions ? '8' : '12'}px 6px 12px;border:1.5px solid ${accentDark};border-radius:6px;background:${accent};color:#fff;cursor:pointer;font-size:12.5px;font-weight:bold;line-height:1.25;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;box-shadow:0 2px 4px rgba(0,0,0,0.14);`;
            } else if (!hasMaker) {
                btn.style.cssText = `padding:6px ${showSideActions ? '8' : '12'}px 6px 12px;border:1px solid #ef9a9a;border-radius:6px;background:#fff8f8;color:#c62828;cursor:pointer;font-size:12.5px;line-height:1.25;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;`;
            } else if (!hasGrain) {
                btn.style.cssText = `padding:6px ${showSideActions ? '8' : '12'}px 6px 12px;border:1px solid #ce93d8;border-radius:6px;background:#faf5ff;color:#6a1b9a;cursor:pointer;font-size:12.5px;line-height:1.25;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;`;
            } else {
                btn.style.cssText = `padding:6px ${showSideActions ? '8' : '12'}px 6px 12px;border:1px solid #cfd8dc;border-radius:6px;background:#fff;color:#333;cursor:pointer;font-size:12.5px;line-height:1.25;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;`;
            }

            if (canManageVariety && !isCpVarietyAdd) {
                const tips = [];
                if (alreadyAdded) tips.push('計画に追加済み');
                else tips.push(isActive ? '選択中（再タップで解除）' : 'タップで選択（複数可）');
                if (hasMaker) tips.push('メーカー: ' + String(varietyMeta.maker));
                else tips.push('メーカー未登録（✎で登録）');
                if (hasGrain) {
                    const gl = formatGrainTypeLabel(varietyMeta && varietyMeta.grainCount);
                    if (gl) tips.push('粒数: ' + gl);
                } else {
                    tips.push('粒数未登録（✎で登録）');
                }
            const drIds = parseDiseaseResistanceList(varietyMeta && varietyMeta.diseaseResistance);
            if (drIds.length) {
                const drNames = drIds.map(id => {
                    const item = findDiseaseResistanceById_(id);
                    return item ? (item.icon + ' ' + item.name) : id;
                }).join(' ');
                tips.push('耐病性: ' + drNames);
            }
            const varAlerts = (window.PassionMapAlerts && typeof window.PassionMapAlerts.getVarietyAlerts === 'function')
                ? window.PassionMapAlerts.getVarietyAlerts(cropForMeta, opt.value)
                : [];
            if (varAlerts.length) {
                tips.push('⚠ 品種問題報告あり (' + varAlerts.length + '件): ' + (varAlerts[0].category || varAlerts[0].text || ''));
            }
            btn.title = tips.join(' ／ ');
        }

            const label = document.createElement('span');
            label.textContent = isCpVarietyAdd ? '＋ 新規追加' : (opt.textContent || opt.value);
            btn.appendChild(label);

            if (canManageVariety && window.PassionMapAlerts && typeof window.PassionMapAlerts.createVarietyBadgeEl === 'function') {
                const alertBadge = window.PassionMapAlerts.createVarietyBadgeEl(cropForMeta, opt.value, { compact: true });
                if (alertBadge) {
                    const vSev = window.PassionMapAlerts.getMaxSeverity(window.PassionMapAlerts.getVarietyAlerts(cropForMeta, opt.value));
                    if (!isActive && !alreadyAdded) {
                        btn.style.borderColor = vSev === 'high' ? '#EF5350' : '#FFB74D';
                        btn.style.borderWidth = '1.5px';
                        if (hasMaker && hasGrain) {
                            btn.style.background = vSev === 'high' ? '#FFF5F5' : '#FFFBF2';
                        }
                    }
                    btn.appendChild(alertBadge);
                }
            }

            if (alreadyAdded) {
                const done = document.createElement('span');
                done.textContent = '✓済';
                done.title = '計画に追加済み';
                done.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;padding:0 5px;height:16px;border-radius:8px;background:rgba(21,101,192,0.15);color:#1565C0;font-size:10px;font-weight:bold;line-height:1;';
                btn.appendChild(done);
            } else if (isActive) {
                const mark = document.createElement('span');
                mark.textContent = '✓';
                mark.title = '選択中';
                mark.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:rgba(0,0,0,0.18);font-size:11px;font-weight:bold;line-height:1;';
                btn.appendChild(mark);
            }

            if (canManageVariety && !hasMaker && !alreadyAdded) {
                appendVarietyMissingWarn_(btn, isActive, 'メーカー未登録', '!', '#ef5350');
            }
            if (canManageVariety && !hasGrain && !alreadyAdded) {
                appendVarietyMissingWarn_(btn, isActive, '粒数未登録', '粒', '#8e24aa');
            }

            if (canManageVariety) {
                const edit = document.createElement('span');
                edit.textContent = '✎';
                edit.title = '品種・メーカー・粒数・耐病性を編集';
                edit.setAttribute('aria-label', '品種・メーカー・粒数・耐病性を編集');
                edit.style.cssText = (isActive || alreadyAdded)
                    ? 'display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:rgba(0,0,0,0.18);font-size:11px;font-weight:bold;line-height:1;'
                    : 'display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:#eee;color:#666;font-size:11px;font-weight:bold;line-height:1;';
                edit.onclick = function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    openVarietyMetaDialog({ mode: 'edit', target: 'cp', variety: opt.value });
                };
                btn.appendChild(edit);

                const del = document.createElement('span');
                del.textContent = '×';
                del.title = '一覧から削除';
                del.setAttribute('aria-label', '一覧から削除');
                del.style.cssText = (isActive || alreadyAdded)
                    ? 'display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:rgba(0,0,0,0.18);font-size:12px;font-weight:bold;line-height:1;'
                    : 'display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:#eee;color:#888;font-size:12px;font-weight:bold;line-height:1;';
                del.onclick = function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    removeVarietyFromChoices(opt.value);
                };
                btn.appendChild(del);
            }

            btn.onmouseenter = function () {
                if (!isActive && !alreadyAdded && !isCpVarietyAdd) {
                    btn.style.borderColor = !hasMaker ? '#e53935' : (!hasGrain ? '#8e24aa' : accent);
                }
            };
            btn.onmouseleave = function () {
                if (!isActive && !alreadyAdded && !isCpVarietyAdd) {
                    btn.style.borderColor = !hasMaker ? '#ef9a9a' : (!hasGrain ? '#ce93d8' : '#ccc');
                }
            };
            btn.onclick = function () {
                if (isCpVarietyAdd) {
                    openVarietyMetaDialog({ mode: 'add', target: 'cp' });
                    return;
                }
                if (alreadyAdded) return;
                toggleCpPendingVariety_(opt.value);
                syncCpVarietySelectFromPending_();
                sel.dispatchEvent(new Event('change', { bubbles: true }));
                refreshChoiceButtons(selectId);
            };

            if (isCpVarietyAdd) {
                addBtn = btn;
            } else {
                totalCount++;
                const maker = (varietyMeta && String(varietyMeta.maker || '').trim()) || '';
                const groupKey = maker || '__unregistered__';
                if (!groups.has(groupKey)) {
                    groups.set(groupKey, {
                        key: groupKey,
                        displayName: maker || 'メーカー未設定',
                        isUnregistered: !maker,
                        items: []
                    });
                }
                groups.get(groupKey).items.push({ opt, btn, isActive, alreadyAdded, varietyName: opt.value });
            }
        });

        if (totalCount === 0) {
            const emptyBox = document.createElement('div');
            emptyBox.style.cssText = 'width:100%; padding:14px; background:#fff8e1; border:1px dashed #ffb74d; border-radius:8px; text-align:center; box-sizing:border-box;';
            const msg = document.createElement('div');
            msg.style.cssText = 'font-size:12px; color:#b78103; font-weight:bold; margin-bottom:8px;';
            msg.textContent = '品種がまだ登録されていません。「＋ 新規追加」から登録し、複数選んでまとめて追加できます。';
            emptyBox.appendChild(msg);
            if (addBtn) emptyBox.appendChild(addBtn);
            wrap.appendChild(emptyBox);
        } else {
            const registeredKeys = Array.from(groups.keys())
                .filter(k => k !== '__unregistered__')
                .sort((a, b) => a.localeCompare(b, 'ja'));
            const orderedKeys = groups.has('__unregistered__')
                ? registeredKeys.concat(['__unregistered__'])
                : registeredKeys;

            let activeMakerKey = null;
            orderedKeys.forEach(k => {
                if (groups.get(k).items.some(it => it.isActive)) {
                    activeMakerKey = k;
                }
            });

            if (typeof window._cpVarietyMakerFilter === 'undefined') {
                window._cpVarietyMakerFilter = 'all';
            }
            if (window._cpVarietyMakerFilter !== 'all' && !groups.has(window._cpVarietyMakerFilter)) {
                window._cpVarietyMakerFilter = 'all';
            }
            const currentFilter = window._cpVarietyMakerFilter;

            const topBar = document.createElement('div');
            topBar.className = 'cp-variety-filter-bar';
            topBar.style.cssText = 'display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px; width:100%; padding-bottom:6px; border-bottom:1px solid #e2e8e0; box-sizing:border-box;';

            const filterChips = document.createElement('div');
            filterChips.style.cssText = 'display:flex; flex-wrap:wrap; align-items:center; gap:5px; flex:1 1 auto;';

            const filterLabel = document.createElement('span');
            filterLabel.style.cssText = 'font-size:11px; font-weight:bold; color:#455a64; display:inline-flex; align-items:center; gap:3px; margin-right:2px;';
            filterLabel.innerHTML = '<span>🏢</span>メーカー別:';
            filterChips.appendChild(filterLabel);

            const createChip = (key, label, count, isUnreg, isCurrentActiveMaker) => {
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'cp-variety-maker-chip';
                chip.dataset.makerKey = key;
                const isSelected = (currentFilter === key);

                let baseStyle = 'padding:3px 9px; border-radius:12px; font-size:11px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; line-height:1.3; transition:all 0.15s ease;';
                if (isSelected) {
                    chip.style.cssText = baseStyle + 'background:#2e7d32; color:#fff; border:1px solid #1b5e20; font-weight:bold; box-shadow:0 1px 3px rgba(0,0,0,0.18);';
                } else if (isUnreg) {
                    chip.style.cssText = baseStyle + 'background:#fff8f8; color:#c62828; border:1px solid #ffcdd2; font-weight:normal;';
                } else {
                    chip.style.cssText = baseStyle + 'background:#f1f8e9; color:#2e7d32; border:1px solid #c8e6c9; font-weight:normal;';
                }

                let text = label + ` (${count})`;
                if (isCurrentActiveMaker && key !== 'all') {
                    text += ' ●';
                    chip.title = '現在選択中の品種が含まれています';
                }
                chip.textContent = text;

                chip.onclick = function (e) {
                    e.preventDefault();
                    window._cpVarietyMakerFilter = key;
                    refreshChoiceButtons('cpVariety');
                };
                return chip;
            };

            filterChips.appendChild(createChip('all', 'すべて', totalCount, false, false));
            orderedKeys.forEach(k => {
                const g = groups.get(k);
                filterChips.appendChild(createChip(k, g.displayName, g.items.length, g.isUnregistered, (k === activeMakerKey)));
            });
            topBar.appendChild(filterChips);

            if (addBtn) {
                topBar.appendChild(addBtn);
            }
            wrap.appendChild(topBar);

            const multiHint = document.createElement('div');
            multiHint.style.cssText = 'display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px; width:100%; box-sizing:border-box;';
            const multiMsg = document.createElement('span');
            multiMsg.style.cssText = 'font-size:11px; color:#546E7A; line-height:1.35;';
            if (pendingCount > 0) {
                multiMsg.innerHTML = `<b style="color:#2e7d32;">${pendingCount}品種</b>を選択中（複数選択可・再タップで解除）`;
            } else {
                multiMsg.textContent = '品種バッジをタップして複数選択できます（再タップで解除）';
            }
            multiHint.appendChild(multiMsg);
            if (pendingCount > 0) {
                const clearBtn = document.createElement('button');
                clearBtn.type = 'button';
                clearBtn.textContent = '選択をクリア';
                clearBtn.style.cssText = 'padding:3px 10px; border-radius:12px; border:1px solid #cfd8dc; background:#fff; color:#546E7A; font-size:11px; cursor:pointer; font-weight:bold;';
                clearBtn.onclick = function (e) {
                    e.preventDefault();
                    clearCpPendingVarieties_();
                    syncCpVarietySelectFromPending_();
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                    refreshChoiceButtons('cpVariety');
                };
                multiHint.appendChild(clearBtn);
            }
            wrap.appendChild(multiHint);

            orderedKeys.forEach(k => {
                const g = groups.get(k);
                const isUnreg = g.isUnregistered;
                const isVisible = (currentFilter === 'all' || currentFilter === k);

                const sec = document.createElement('div');
                sec.className = 'cp-variety-maker-section';
                sec.dataset.makerKey = k;
                sec.style.cssText = (isUnreg
                    ? 'width:100%; box-sizing:border-box; background:#fffbfb; border:1px solid #ffcdd2; border-radius:8px; padding:8px 10px;'
                    : 'width:100%; box-sizing:border-box; background:#fafbf8; border:1px solid #dce4da; border-radius:8px; padding:8px 10px;'
                ) + (isVisible ? '' : 'display:none;');

                const secHead = document.createElement('div');
                secHead.style.cssText = 'display:flex; align-items:center; justify-content:space-between; margin-bottom:7px; padding-bottom:5px; border-bottom:1px solid ' + (isUnreg ? '#ffebee' : '#eaf0e8') + ';';

                const left = document.createElement('div');
                left.style.cssText = 'display:flex; align-items:center; gap:6px;';

                const titleSpan = document.createElement('span');
                titleSpan.style.cssText = isUnreg
                    ? 'font-size:12px; font-weight:bold; color:#c62828; display:inline-flex; align-items:center; gap:4px;'
                    : 'font-size:12px; font-weight:bold; color:#2e7d32; display:inline-flex; align-items:center; gap:4px;';
                titleSpan.innerHTML = isUnreg
                    ? '<span style="font-size:13px;">⚠️</span> メーカー未設定'
                    : '<span style="font-size:13px;">🏢</span> ' + escapeCpHtmlAttr(g.displayName);
                left.appendChild(titleSpan);

                const countBadge = document.createElement('span');
                countBadge.style.cssText = isUnreg
                    ? 'font-size:10px; color:#c62828; background:#ffebee; border:1px solid #ffcdd2; padding:1px 6px; border-radius:10px; font-weight:bold;'
                    : 'font-size:10px; color:#2e7d32; background:#e8f5e9; border:1px solid #c8e6c9; padding:1px 6px; border-radius:10px; font-weight:bold;';
                countBadge.textContent = g.items.length + '品種';
                left.appendChild(countBadge);

                const activeInGroup = g.items.filter(it => it.isActive).length;
                if (activeInGroup > 0) {
                    const activeBadge = document.createElement('span');
                    activeBadge.style.cssText = 'font-size:9.5px; color:#fff; background:#4CAF50; padding:1px 6px; border-radius:8px; font-weight:bold; letter-spacing:0.3px;';
                    activeBadge.textContent = activeInGroup > 1 ? (`選択中 ${activeInGroup}`) : '選択中';
                    left.appendChild(activeBadge);
                }
                const addedInGroup = g.items.filter(it => it.alreadyAdded).length;
                if (addedInGroup > 0) {
                    const addedBadge = document.createElement('span');
                    addedBadge.style.cssText = 'font-size:9.5px; color:#1565C0; background:#E3F2FD; border:1px solid #90CAF9; padding:1px 6px; border-radius:8px; font-weight:bold; letter-spacing:0.3px;';
                    addedBadge.textContent = `追加済 ${addedInGroup}`;
                    left.appendChild(addedBadge);
                }
                secHead.appendChild(left);

                if (isUnreg) {
                    const hint = document.createElement('span');
                    hint.style.cssText = 'font-size:10.5px; color:#d32f2f;';
                    hint.textContent = '✎でメーカーを登録できます';
                    secHead.appendChild(hint);
                }

                sec.appendChild(secHead);

                const btnsRow = document.createElement('div');
                btnsRow.style.cssText = 'display:flex; flex-wrap:wrap; gap:6px; align-items:center;';
                g.items.forEach(it => {
                    btnsRow.appendChild(it.btn);
                });
                sec.appendChild(btnsRow);

                wrap.appendChild(sec);
            });
        }
        if (typeof refreshCpStep3VarietyAlertSummary_ === 'function') {
            refreshCpStep3VarietyAlertSummary_();
        }
    } else {
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'row';
        wrap.style.flexWrap = 'wrap';
        wrap.style.gap = '6px';
        wrap.style.alignItems = 'center';
        wrap.style.width = '100%';

        Array.from(sel.options).forEach(opt => {
            if (opt.value === '') return;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.dataset.value = opt.value;
            const isActive = String(current) === String(opt.value);
            const isCustom = opt.value === 'custom';
            const canDeleteCrop = (selectId === 'cpCrop' || selectId === 'crCrop') && !isCustom;
            const showSideActions = canDeleteCrop;

            if (isActive) {
                btn.style.cssText = `padding:6px ${showSideActions ? '8' : '12'}px 6px 12px;border:1.5px solid ${accentDark};border-radius:6px;background:${accent};color:#fff;cursor:pointer;font-size:12.5px;font-weight:bold;line-height:1.25;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;box-shadow:0 2px 4px rgba(0,0,0,0.14);`;
            } else {
                btn.style.cssText = `padding:6px ${showSideActions ? '8' : '12'}px 6px 12px;border:1px solid #cfd8dc;border-radius:6px;background:${isCustom ? '#f5f5f5' : '#fff'};color:#333;cursor:pointer;font-size:12.5px;line-height:1.25;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;`;
            }

            const label = document.createElement('span');
            label.textContent = opt.textContent || opt.value;
            btn.appendChild(label);

            if (canDeleteCrop) {
                const del = document.createElement('span');
                del.textContent = '×';
                del.title = '一覧から削除';
                del.setAttribute('aria-label', '一覧から削除');
                del.style.cssText = isActive
                    ? 'display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:rgba(0,0,0,0.18);font-size:12px;font-weight:bold;line-height:1;'
                    : 'display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:#eee;color:#888;font-size:12px;font-weight:bold;line-height:1;';
                del.onclick = function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    const name = opt.value;
                    if (!confirm(`作物「${name}」を一覧から削除しますか？`)) return;
                    removeCropFromChoices(name);
                    if (selectId === 'crCrop') {
                        refreshCropSelectOptions(getCpVal('cpCrop'));
                        refreshChoiceButtons('crCrop');
                    }
                };
                btn.appendChild(del);
            }

            btn.onmouseenter = function () {
                if (!isActive) {
                    btn.style.borderColor = accent;
                }
            };
            btn.onmouseleave = function () {
                if (!isActive) {
                    btn.style.borderColor = '#ccc';
                }
            };
            btn.onclick = function () {
                sel.value = opt.value;
                const customInp = document.getElementById(selectId + '_custom');
                if (customInp) customInp.style.display = 'none';
                sel.dispatchEvent(new Event('change', { bubbles: true }));
                refreshChoiceButtons(selectId);
                if (CP_PARAM_SYNC_SELECT_IDS.indexOf(selectId) >= 0 && typeof syncCpParamsToExistingPlans === 'function') {
                    syncCpParamsToExistingPlans();
                }
            };
            wrap.appendChild(btn);
        });
    }

    if (typeof refreshCpStepNextButtons === 'function') refreshCpStepNextButtons();

    // 品種選択後のヒント更新
    if (selectId === 'cpVariety' && typeof syncCpVarietyMetaFields === 'function') {
        syncCpVarietyMetaFields();
    }
}

function refreshAllChoiceButtons() {
    CHOICE_BUTTON_SELECT_IDS.forEach(id => refreshChoiceButtons(id));
}

function setChoiceValue(selectId, value, fireChange) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    if (value !== undefined && value !== null && value !== '' &&
        !Array.from(sel.options).some(o => String(o.value) === String(value))) {
        const opt = document.createElement('option');
        opt.value = value;
        opt.text = value;
        const customOpt = Array.from(sel.options).find(o => o.value === 'custom');
        if (customOpt) sel.insertBefore(opt, customOpt);
        else sel.appendChild(opt);
    }
    sel.value = value;
    refreshChoiceButtons(selectId);
    if (fireChange) sel.dispatchEvent(new Event('change', { bubbles: true }));
}

// Utility to get the actual value, either from select or custom input
function getCpVal(id, isNumber = false) {
    const sel = document.getElementById(id);
    if (!sel) return isNumber ? 0 : '';
    let val = sel.value;
    if (val === 'custom') {
        const cInp = document.getElementById(id + '_custom');
        val = cInp ? cInp.value : '';
    }
    return isNumber ? parseFloat(val) : val;
}

function checkCustomInput(selectEl, customInputId) {
    const customInput = document.getElementById(customInputId);
    if (!customInput) return;
    if (selectEl.value === 'custom') {
        customInput.style.display = 'block';
        customInput.focus();
    } else {
        customInput.style.display = 'none';
        customInput.value = '';
    }
}

function populateSelect(id, arr, defaultOptions = []) {
    const sel = document.getElementById(id);
    if (!sel) return;

    // 現在の選択値を保存
    const currentVal = sel.value;

    // Merge master array with defaults, remove duplicates
    let merged = [...defaultOptions];
    if (arr && arr.length > 0) {
        arr.forEach(a => { if (a !== '' && !merged.includes(a)) merged.push(a); });
    }

    // Sort if numeric
    if (merged.length > 0 && typeof merged[0] === 'number') {
        merged.sort((a, b) => a - b);
    }

    let html = '<option value="">選択...</option>';
    merged.forEach(v => {
        html += `<option value="${v}">${v}</option>`;
    });
    html += '<option value="custom">その他(手入力)</option>';
    sel.innerHTML = html;

    // 選択値を復元
    if (currentVal !== '') {
        const exists = Array.from(sel.options).some(opt => opt.value == currentVal);
        if (exists) {
            sel.value = currentVal;
        } else if (currentVal === 'custom') {
            sel.value = 'custom';
        }
    }

    if (CHOICE_BUTTON_SELECT_IDS.includes(id)) {
        refreshChoiceButtons(id);
    }
}

const DEFAULT_CP_CROPS = ['キャベツ', 'ブロッコリー', 'トマト', 'ネギ'];
const CP_HIDDEN_CROPS_KEY = 'cpHiddenCrops';
/** 手入力・登録済み品種を作物ごとに端末へ記憶 { [crop]: string[] } */
const CP_CUSTOM_VARIETIES_KEY = 'customVarieties';

function getCustomCropsList() {
    try {
        const arr = JSON.parse(localStorage.getItem('customCrops') || '[]');
        return Array.isArray(arr) ? arr.map(c => String(c).trim()).filter(Boolean) : [];
    } catch (e) {
        return [];
    }
}

function getCustomVarietiesMap() {
    try {
        const map = JSON.parse(localStorage.getItem(CP_CUSTOM_VARIETIES_KEY) || '{}');
        if (!map || typeof map !== 'object' || Array.isArray(map)) return {};
        const out = {};
        Object.keys(map).forEach(crop => {
            const c = String(crop || '').trim();
            if (!c || !Array.isArray(map[crop])) return;
            out[c] = map[crop].map(v => String(v || '').trim()).filter(Boolean);
        });
        return out;
    } catch (e) {
        return {};
    }
}

function saveCustomVarietiesMap(map) {
    localStorage.setItem(CP_CUSTOM_VARIETIES_KEY, JSON.stringify(map || {}));
}

function getCustomVarietiesForCrop(crop) {
    const c = String(crop || '').trim();
    if (!c) return [];
    const map = getCustomVarietiesMap();
    return Array.isArray(map[c]) ? map[c].slice() : [];
}

/** 手入力／登録した品種を作物に紐づけて次回の候補に残す */
function rememberCustomVariety(crop, variety) {
    const c = String(crop || '').trim();
    const v = String(variety || '').trim();
    if (!c || !v || v === 'custom') return false;

    // 以前非表示にした品種を手入力で復活
    const hiddenMap = getHiddenVarietiesMap();
    if (Array.isArray(hiddenMap[c]) && hiddenMap[c].includes(v)) {
        hiddenMap[c] = hiddenMap[c].filter(x => x !== v);
        saveHiddenVarietiesMap(hiddenMap);
    }

    const map = getCustomVarietiesMap();
    if (!Array.isArray(map[c])) map[c] = [];
    let changed = false;
    if (!map[c].includes(v)) {
        map[c].push(v);
        saveCustomVarietiesMap(map);
        changed = true;
    }

    // メモリ上のマスタ候補にも即反映
    if (!cpMasterData) cpMasterData = { crops: {}, croptypesDB: [] };
    if (!cpMasterData.crops) cpMasterData.crops = {};
    if (!Array.isArray(cpMasterData.crops[c])) cpMasterData.crops[c] = [];
    if (!cpMasterData.crops[c].includes(v)) {
        cpMasterData.crops[c].push(v);
        changed = true;
    }
    return changed;
}

function forgetCustomVariety(crop, variety) {
    const c = String(crop || '').trim();
    const v = String(variety || '').trim();
    if (!c || !v) return;
    const map = getCustomVarietiesMap();
    if (!Array.isArray(map[c])) return;
    map[c] = map[c].filter(x => x !== v);
    if (!map[c].length) delete map[c];
    saveCustomVarietiesMap(map);
}

/** 保存時・行追加時に紐づける産地一覧（選択産地優先、未選択なら拠点の産地） */
function resolveCpClimatesForSave() {
    const selected = document.getElementById('cpClimate')
        ? String(document.getElementById('cpClimate').value || '').trim()
        : '';
    if (selected) return [selected];
    const locClimates = getLocationClimates(getCpVal('cpLocation'));
    if (locClimates && locClimates.length) return locClimates.slice();
    return [''];
}

/**
 * 品種を作物＋産地に紐づけて候補・作型DBメモリへ登録
 * （端末キャッシュ。サーバー保存と併用）
 */
function registerVarietyCandidateLocal(crop, variety, climates, tasks) {
    const c = String(crop || '').trim();
    const v = String(variety || '').trim();
    if (!c || !v || v === 'custom') return;

    rememberCustomVariety(c, v);

    if (!cpMasterData) cpMasterData = { crops: {}, croptypesDB: [] };
    if (!Array.isArray(cpMasterData.croptypesDB)) cpMasterData.croptypesDB = [];

    const climateList = (Array.isArray(climates) && climates.length) ? climates : [''];
    const sowing = tasks && Array.isArray(tasks.sowing) ? tasks.sowing.slice() : [];
    const planting = tasks && Array.isArray(tasks.planting) ? tasks.planting.slice() : [];
    const harvesting = tasks && Array.isArray(tasks.harvesting) ? tasks.harvesting.slice() : [];
    const fileUrl = (tasks && tasks.fileUrl) || '';

    climateList.forEach(climateRaw => {
        const climate = String(climateRaw || '').trim();
        const existing = cpMasterData.croptypesDB.find(db =>
            db &&
            String(db.crop || '').trim() === c &&
            String(db.variety || '').trim() === v &&
            String(db.climate || '').trim() === climate &&
            String(db.season || '').trim() === ''
        );
        if (existing) {
            if (sowing.length) existing.sowing = sowing;
            if (planting.length) existing.planting = planting;
            if (harvesting.length) existing.harvesting = harvesting;
            if (fileUrl) existing.fileUrl = fileUrl;
        } else {
            cpMasterData.croptypesDB.push({
                crop: c,
                variety: v,
                season: '',
                climate: climate,
                sowing: sowing.slice(),
                planting: planting.slice(),
                harvesting: harvesting.slice(),
                fileUrl: fileUrl
            });
        }
    });

    try {
        localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
    } catch (e) { }
}

/**
 * 品種をスプレッドシートの「栽培計画マスタ」（品種マスタ）へ追記
 * 失敗してもUIは止めない（ローカル候補は既に反映済み）
 */
async function syncVarietyToMasterDB(crop, variety, extras) {
    const c = String(crop || '').trim();
    const v = String(variety || '').trim();
    if (!c || !v || v === 'custom') return { success: false };
    if (typeof callGAS !== 'function') return { success: false };

    const params = Object.assign({
        crop: c,
        variety: v,
        holes: '',
        rows: '',
        pSpace: '',
        rSpace: '',
        yieldPerSeedling: '',
        itemsPerPack: ''
    }, extras || {});

    try {
        return await callGAS('appendCultivationMaster', params);
    } catch (e) {
        console.warn('品種マスタへの追記に失敗:', e);
        return { success: false, error: e && e.message ? e.message : String(e) };
    }
}

function getHiddenCropsList() {
    try {
        const arr = JSON.parse(localStorage.getItem(CP_HIDDEN_CROPS_KEY) || '[]');
        return Array.isArray(arr) ? arr.map(c => String(c).trim()).filter(Boolean) : [];
    } catch (e) {
        return [];
    }
}

function saveHiddenCropsList(list) {
    localStorage.setItem(CP_HIDDEN_CROPS_KEY, JSON.stringify(list));
}

function isCropHidden(crop) {
    return getHiddenCropsList().includes(String(crop || '').trim());
}

function getAllKnownCrops() {
    const customCrops = getCustomCropsList();
    const masterCrops = (cpMasterData && cpMasterData.crops) ? Object.keys(cpMasterData.crops) : [];
    return Array.from(new Set([...DEFAULT_CP_CROPS, ...masterCrops, ...customCrops]))
        .filter(c => c && !isCropHidden(c));
}

function getVisibleDefaultCrops() {
    return DEFAULT_CP_CROPS.filter(c => !isCropHidden(c));
}

/** 作物一覧から削除（この端末の選択肢）。手入力は削除、それ以外は非表示。 */
function removeCropFromChoices(cropName) {
    const crop = String(cropName || '').trim();
    if (!crop || crop === 'custom') return false;

    let customCrops = getCustomCropsList().filter(c => c !== crop);
    localStorage.setItem('customCrops', JSON.stringify(customCrops));

    // 標準・マスタ由来もこの端末の一覧から外す
    const hidden = getHiddenCropsList();
    if (!hidden.includes(crop)) {
        hidden.push(crop);
        saveHiddenCropsList(hidden);
    }

    // マスタのメモリ上からも外す（再取得まで）
    if (cpMasterData && cpMasterData.crops && cpMasterData.crops[crop]) {
        delete cpMasterData.crops[crop];
        try {
            localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
        } catch (e) { }
    }

    const wasSelected = getCpVal('cpCrop') === crop;
    const inUse = getCpPlansOfCrop_(crop).some(p => String(p.variety || '').trim());
    if (inUse) {
        // 作付けがある作物は、選択肢から消しても開いている計画には残す
        refreshCropSelectOptions(getCpVal('cpCrop'));
        return true;
    }
    const cropIdx = cpNormalCrops.indexOf(crop);
    if (cropIdx >= 0) {
        cpNormalCrops.splice(cropIdx, 1);
        delete cpNormalCropStates[crop];
        if (wasSelected) clearCpPendingVarieties_();
    }
    refreshCropSelectOptions(wasSelected ? '' : getCpVal('cpCrop'));
    if (wasSelected && cpNormalCrops.length) {
        switchCpNormalCrop(cpNormalCrops[0]);
        updateCpDefaultPlanName();
        return true;
    }
    renderCpNormalCropUi_();
    if (wasSelected) {
        setChoiceValue('cpCrop', '', false);
        updateVarietyList();
        calcCp();
        if (typeof checkCroptypeDB === 'function') checkCroptypeDB();
    }
    return true;
}

const CP_HIDDEN_VARIETIES_KEY = 'cpHiddenVarieties';

function getHiddenVarietiesMap() {
    try {
        const obj = JSON.parse(localStorage.getItem(CP_HIDDEN_VARIETIES_KEY) || '{}');
        return (obj && typeof obj === 'object') ? obj : {};
    } catch (e) {
        return {};
    }
}

function saveHiddenVarietiesMap(map) {
    localStorage.setItem(CP_HIDDEN_VARIETIES_KEY, JSON.stringify(map || {}));
}

function isVarietyHidden(crop, variety) {
    const c = String(crop || '').trim();
    const v = String(variety || '').trim();
    if (!c || !v) return false;
    const map = getHiddenVarietiesMap();
    const list = map[c];
    return Array.isArray(list) && list.includes(v);
}

function hideVarietyLocally(crop, variety) {
    const c = String(crop || '').trim();
    const v = String(variety || '').trim();
    if (!c || !v) return;
    const map = getHiddenVarietiesMap();
    if (!Array.isArray(map[c])) map[c] = [];
    if (!map[c].includes(v)) map[c].push(v);
    saveHiddenVarietiesMap(map);
}

/** 品種を一覧から削除（ローカル＋サーバー） */
async function removeVarietyFromChoices(varietyName) {
    const crop = getCpVal('cpCrop');
    const variety = String(varietyName || '').trim();
    if (!crop || !variety || variety === 'custom') return false;

    if (!confirm(`品種「${variety}」をマスタから削除しますか？\n関連する作型登録も削除されます。`)) return false;

    hideVarietyLocally(crop, variety);
    forgetCustomVariety(crop, variety);

    if (cpMasterData && cpMasterData.crops && Array.isArray(cpMasterData.crops[crop])) {
        cpMasterData.crops[crop] = cpMasterData.crops[crop].filter(v => String(v) !== variety);
    }
    if (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) {
        cpMasterData.croptypesDB = cpMasterData.croptypesDB.filter(db =>
            !(db && db.crop === crop && db.variety === variety)
        );
    }
    try {
        localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
    } catch (e) { }

    try {
        if (typeof callGAS === 'function') {
            await callGAS('deleteCultivationVariety', { crop: crop, variety: variety });
        }
    } catch (e) {
        console.warn('品種のサーバー削除に失敗（ローカルは反映済み）:', e);
        alert('品種は端末上で削除しましたが、サーバーへの同期に失敗しました。\n' + (e && e.message ? e.message : e));
    }

    try { getCpPendingVarietySet_().delete(String(variety)); } catch (e) { }
    const wasSelected = getCpVal('cpVariety') === variety;
    updateVarietyList();
    if (wasSelected) {
        syncCpVarietySelectFromPending_();
        setChoiceValue('cpVariety', getCpVal('cpVariety') || '', false);
        calcCp();
        if (typeof checkCroptypeDB === 'function') checkCroptypeDB();
        if (typeof syncCpVarietyMetaFields === 'function') syncCpVarietyMetaFields();
    } else {
        refreshChoiceButtons('cpVariety');
    }
    return true;
}

/** 品種名を編集（ローカル＋サーバー同期） */
async function renameVarietyFromChoices(oldName) {
    const crop = getCpVal('cpCrop');
    const oldVariety = String(oldName || '').trim();
    if (!crop || !oldVariety || oldVariety === 'custom') return;

    const input = prompt(`品種「${oldVariety}」の新しい名前:`, oldVariety);
    if (input == null) return;
    const newVariety = String(input).trim();
    if (!newVariety || newVariety === oldVariety) return;
    if (newVariety === 'custom') {
        alert('この名前は使えません。');
        return;
    }

    // 同一作物内の重複チェック
    const existing = (cpMasterData && cpMasterData.crops && cpMasterData.crops[crop])
        ? cpMasterData.crops[crop].map(v => String(v))
        : [];
    if (existing.some(v => v === newVariety && v !== oldVariety)) {
        alert(`品種「${newVariety}」は既にあります。`);
        return;
    }

    // メモリ上のマスタを更新
    if (cpMasterData && cpMasterData.crops) {
        if (!Array.isArray(cpMasterData.crops[crop])) cpMasterData.crops[crop] = [];
        cpMasterData.crops[crop] = cpMasterData.crops[crop].map(v =>
            String(v) === oldVariety ? newVariety : v
        );
        if (!cpMasterData.crops[crop].includes(newVariety)) {
            cpMasterData.crops[crop].push(newVariety);
        }
    }
    if (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) {
        cpMasterData.croptypesDB.forEach(db => {
            if (db && db.crop === crop && db.variety === oldVariety) {
                db.variety = newVariety;
            }
        });
    }
    // 非表示リストのキーも付け替え
    const map = getHiddenVarietiesMap();
    if (Array.isArray(map[crop])) {
        map[crop] = map[crop].map(v => (v === oldVariety ? newVariety : v));
        saveHiddenVarietiesMap(map);
    }
    // 端末記憶の品種名も付け替え
    const customMap = getCustomVarietiesMap();
    if (Array.isArray(customMap[crop])) {
        customMap[crop] = customMap[crop].map(v => (v === oldVariety ? newVariety : v));
        if (!customMap[crop].includes(newVariety)) customMap[crop].push(newVariety);
        saveCustomVarietiesMap(customMap);
    }
    try {
        localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
    } catch (e) { }

    // サーバー側のマスタ／作型DBも更新
    try {
        if (typeof callGAS === 'function') {
            await callGAS('renameCultivationVariety', {
                crop: crop,
                oldName: oldVariety,
                newName: newVariety
            });
        }
    } catch (e) {
        console.warn('品種名のサーバー更新に失敗（ローカルは反映済み）:', e);
        alert('品種名は端末上で変更しましたが、サーバーへの同期に失敗しました。\n' + (e && e.message ? e.message : e));
    }

    updateVarietyList();
    setChoiceValue('cpVariety', newVariety, true);
    calcCp();
    if (typeof applyVarietyRenameToOpenCpPlans_ === 'function') {
        applyVarietyRenameToOpenCpPlans_(crop, oldVariety, newVariety);
    }
    if (typeof refreshCpPlanVarietySelectsForCrop === 'function') {
        refreshCpPlanVarietySelectsForCrop(crop);
    }
    if (typeof checkCroptypeDB === 'function') checkCroptypeDB();
}

window.removeVarietyFromChoices = removeVarietyFromChoices;
window.renameVarietyFromChoices = renameVarietyFromChoices;

/** 作物+品種からメーカー・粒数を取得（作型DB優先）
 * 粒数はコート／生種ごとに複数登録でき、選択中の type+count を保存する。
 * 保存形式: JSON {"options":{"コート":[5000],"生種":[2000]},"type":"コート","count":5000}
 * 旧形式互換: 「コート」「生種」「5000」「コート:5000」
 */
const GRAIN_TYPE_OPTIONS = ['コート', '生種'];
const CROP_GRAIN_CANDIDATES_KEY = 'cropGrainCountCandidates';

function loadCropGrainCandidates() {
    try {
        const data = JSON.parse(localStorage.getItem(CROP_GRAIN_CANDIDATES_KEY) || '{}');
        return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch (e) {
        return {};
    }
}

function saveCropGrainCandidates(data) {
    localStorage.setItem(CROP_GRAIN_CANDIDATES_KEY, JSON.stringify(data || {}));
}

function registerCropGrainCandidates(crop, value) {
    const cropName = String(crop || '').trim();
    if (!cropName || cropName === 'custom') return;
    const meta = parseGrainMeta(value);
    const master = loadCropGrainCandidates();
    const current = master[cropName] && typeof master[cropName] === 'object'
        ? master[cropName]
        : { 'コート': [], '生種': [] };

    GRAIN_TYPE_OPTIONS.forEach(type => {
        current[type] = uniqSortedCounts(
            (current[type] || []).concat(meta.options[type] || [])
        );
    });
    master[cropName] = current;
    saveCropGrainCandidates(master);
}

function mergeCropGrainCandidates(crop, value) {
    const cropName = String(crop || '').trim();
    const meta = parseGrainMeta(value);
    if (!cropName || cropName === 'custom') return serializeGrainMeta(meta);
    const current = loadCropGrainCandidates()[cropName] || {};
    GRAIN_TYPE_OPTIONS.forEach(type => {
        meta.options[type] = uniqSortedCounts(
            (meta.options[type] || []).concat(current[type] || [])
        );
    });
    // 既存品種に登録済みの粒数も、同じ作物の候補としてすぐ利用する
    if (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) {
        cpMasterData.croptypesDB.forEach(item => {
            if (!item || String(item.crop || '').trim() !== cropName) return;
            const saved = parseGrainMeta(item.grainCount || '');
            GRAIN_TYPE_OPTIONS.forEach(type => {
                meta.options[type] = uniqSortedCounts(
                    (meta.options[type] || []).concat(saved.options[type] || [])
                );
            });
        });
    }
    return serializeGrainMeta(meta);
}

function emptyGrainMeta() {
    return { options: { 'コート': [], '生種': [] }, type: '', count: null };
}

function uniqSortedCounts(arr) {
    const nums = (Array.isArray(arr) ? arr : [])
        .map(n => Number(n))
        .filter(n => Number.isFinite(n) && n > 0)
        .map(n => Math.round(n));
    return Array.from(new Set(nums)).sort((a, b) => a - b);
}

function normalizeGrainMeta(meta) {
    const out = emptyGrainMeta();
    if (!meta || typeof meta !== 'object') return out;
    out.options['コート'] = uniqSortedCounts(meta.options && meta.options['コート']);
    out.options['生種'] = uniqSortedCounts(meta.options && meta.options['生種']);
    const type = String(meta.type || '').trim();
    out.type = GRAIN_TYPE_OPTIONS.includes(type) ? type : '';
    const count = meta.count != null && meta.count !== '' ? Number(meta.count) : null;
    out.count = (Number.isFinite(count) && count > 0) ? Math.round(count) : null;
    if (out.type && out.count != null && !out.options[out.type].includes(out.count)) {
        out.options[out.type] = uniqSortedCounts(out.options[out.type].concat([out.count]));
    }
    return out;
}

function parseGrainMeta(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        return normalizeGrainMeta(raw);
    }
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return emptyGrainMeta();

    if (s.charAt(0) === '{') {
        try {
            return normalizeGrainMeta(JSON.parse(s));
        } catch (e) { /* fallthrough */ }
    }
    if (GRAIN_TYPE_OPTIONS.includes(s)) {
        const m = emptyGrainMeta();
        m.type = s;
        return m;
    }
    const typed = s.match(/^(コート|生種)\s*[:：]\s*([\d,]+)/);
    if (typed) {
        const m = emptyGrainMeta();
        m.type = typed[1];
        m.count = Math.round(Number(String(typed[2]).replace(/,/g, '')));
        if (!Number.isFinite(m.count) || m.count <= 0) m.count = null;
        return normalizeGrainMeta(m);
    }
    if (/^[\d,]+$/.test(s)) {
        const m = emptyGrainMeta();
        m.count = Math.round(Number(s.replace(/,/g, '')));
        if (!Number.isFinite(m.count) || m.count <= 0) return emptyGrainMeta();
        return m;
    }
    return emptyGrainMeta();
}

function serializeGrainMeta(meta) {
    const m = normalizeGrainMeta(meta);
    const hasOpts = m.options['コート'].length > 0 || m.options['生種'].length > 0;
    if (!hasOpts && !m.type && m.count == null) return '';
    // 旧形式互換（タイプのみ）
    if (!hasOpts && m.type && m.count == null) return m.type;
    // 旧形式互換（数値のみ）
    if (!hasOpts && !m.type && m.count != null) return String(m.count);
    return JSON.stringify({
        options: m.options,
        type: m.type || '',
        count: m.count
    });
}

/** 互換: 旧コードが期待する単純文字列（タイプ or 数値） */
function normalizeGrainType(val) {
    const m = parseGrainMeta(val);
    if (m.type && m.count != null) return m.type + ':' + m.count;
    if (m.type) return m.type;
    if (m.count != null) return String(m.count);
    return String(val || '').trim();
}

function formatGrainTypeLabel(val) {
    const m = parseGrainMeta(val);
    if (m.type && m.count != null) {
        return m.type + ' ' + Number(m.count).toLocaleString('ja-JP') + '粒';
    }
    if (m.type) return m.type;
    if (m.count != null) return Number(m.count).toLocaleString('ja-JP') + '粒';
    return '';
}

/** 粒数（数値）が1つ以上登録されているか。タイプ名だけの登録は未登録扱い */
function hasRegisteredGrainCount_(raw) {
    const m = parseGrainMeta(raw);
    if (m.count != null && m.count > 0) return true;
    const coat = (m.options && m.options['コート']) || [];
    const seed = (m.options && m.options['生種']) || [];
    return coat.length > 0 || seed.length > 0;
}

function appendVarietyMissingWarn_(btn, isActive, title, text, bg) {
    const warn = document.createElement('span');
    warn.textContent = text;
    warn.title = title;
    warn.setAttribute('aria-label', title);
    warn.style.cssText = isActive
        ? 'display:inline-flex;align-items:center;justify-content:center;min-width:14px;height:14px;padding:0 3px;border-radius:7px;background:rgba(0,0,0,0.2);font-size:9px;font-weight:bold;line-height:1;'
        : ('display:inline-flex;align-items:center;justify-content:center;min-width:14px;height:14px;padding:0 3px;border-radius:7px;background:' + bg + ';color:#fff;font-size:9px;font-weight:bold;line-height:1;');
    btn.appendChild(warn);
}

function writeGrainMetaToHidden(hiddenId, meta) {
    const hidden = document.getElementById(hiddenId);
    if (hidden) hidden.value = serializeGrainMeta(meta);
}

function readGrainMetaFromHidden(hiddenId) {
    const hidden = document.getElementById(hiddenId);
    return parseGrainMeta(hidden ? hidden.value : '');
}

/** コート／生種タブ + タイプ別の複数粒数登録・選択 UI
 *  タブ=編集対象の切替（登録リスト）、チップ=選択中の粒数
 */
function renderGrainTypeButtons(wrapId, hiddenId, opts) {
    opts = opts || {};
    const wrap = document.getElementById(wrapId);
    const hidden = document.getElementById(hiddenId);
    if (!wrap || !hidden) return;

    const accent = opts.accent || '#FF9800';
    const accentDark = opts.accentDark || '#EF6C00';
    let meta = parseGrainMeta(hidden.value);
    let viewType = String(wrap.dataset.grainViewType || meta.type || 'コート').trim();
    if (!GRAIN_TYPE_OPTIONS.includes(viewType)) viewType = 'コート';
    wrap.dataset.grainViewType = viewType;

    wrap.innerHTML = '';
    wrap.style.cssText = 'display:flex; flex-direction:column; gap:8px;';

    const typeRow = document.createElement('div');
    typeRow.style.cssText = 'display:flex; flex-wrap:wrap; gap:6px; align-items:center;';
    GRAIN_TYPE_OPTIONS.forEach(tag => {
        const viewing = viewType === tag;
        const selectedType = meta.type === tag;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.cssText = viewing
            ? `display:inline-flex;align-items:center;gap:4px;padding:6px 14px;border:1px solid ${accentDark};border-radius:4px;background:${accent};color:#fff;cursor:pointer;font-size:12px;font-weight:bold;line-height:1.2;`
            : 'display:inline-flex;align-items:center;gap:4px;padding:6px 14px;border:1px solid #ccc;border-radius:4px;background:#fff;color:#333;cursor:pointer;font-size:12px;line-height:1.2;';
        const n = (meta.options[tag] || []).length;
        btn.textContent = (selectedType ? '✓ ' : '') + (n ? `${tag}（${n}）` : tag);
        btn.title = viewing ? `${tag}の粒数を編集中` : `${tag}の粒数リストを開く`;
        btn.onclick = function () {
            wrap.dataset.grainViewType = tag;
            renderGrainTypeButtons(wrapId, hiddenId, opts);
        };
        typeRow.appendChild(btn);
    });
    wrap.appendChild(typeRow);

    const listBox = document.createElement('div');
    listBox.style.cssText = 'padding:8px; background:#fafafa; border:1px solid #eee; border-radius:6px;';

    const listTitle = document.createElement('div');
    listTitle.style.cssText = 'font-size:10px; color:#666; margin-bottom:6px; font-weight:bold;';
    listTitle.textContent = `${viewType}の粒数（タップで選択・×で削除）`;
    listBox.appendChild(listTitle);

    const chips = document.createElement('div');
    chips.style.cssText = 'display:flex; flex-wrap:wrap; gap:6px; align-items:center; min-height:28px;';
    const counts = meta.options[viewType] || [];
    if (!counts.length) {
        const empty = document.createElement('span');
        empty.style.cssText = 'font-size:11px; color:#999;';
        empty.textContent = '未登録（下で追加）';
        chips.appendChild(empty);
    } else {
        counts.forEach(num => {
            const selected = meta.type === viewType && Number(meta.count) === Number(num);
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.style.cssText = selected
                ? `display:inline-flex;align-items:center;gap:4px;padding:5px 10px;border:1px solid ${accentDark};border-radius:14px;background:${accent};color:#fff;cursor:pointer;font-size:11px;font-weight:bold;`
                : 'display:inline-flex;align-items:center;gap:4px;padding:5px 10px;border:1px solid #ccc;border-radius:14px;background:#fff;color:#333;cursor:pointer;font-size:11px;';
            chip.textContent = Number(num).toLocaleString('ja-JP') + '粒';
            chip.onclick = function () {
                meta = parseGrainMeta(hidden.value);
                if (selected) {
                    meta.type = '';
                    meta.count = null;
                } else {
                    meta.type = viewType;
                    meta.count = Number(num);
                }
                writeGrainMetaToHidden(hiddenId, meta);
                renderGrainTypeButtons(wrapId, hiddenId, opts);
                if (typeof opts.onChange === 'function') opts.onChange(hidden.value);
            };
            const del = document.createElement('span');
            del.textContent = '×';
            del.title = 'この粒数を削除';
            del.style.cssText = selected
                ? 'margin-left:2px; opacity:0.9; font-weight:bold;'
                : 'margin-left:2px; color:#999; font-weight:bold;';
            del.onclick = function (e) {
                e.preventDefault();
                e.stopPropagation();
                meta = parseGrainMeta(hidden.value);
                meta.options[viewType] = (meta.options[viewType] || []).filter(x => Number(x) !== Number(num));
                if (meta.type === viewType && Number(meta.count) === Number(num)) {
                    meta.count = meta.options[viewType][0] != null ? meta.options[viewType][0] : null;
                    if (meta.count == null) meta.type = '';
                }
                writeGrainMetaToHidden(hiddenId, meta);
                renderGrainTypeButtons(wrapId, hiddenId, opts);
                if (typeof opts.onChange === 'function') opts.onChange(hidden.value);
            };
            chip.appendChild(del);
            chips.appendChild(chip);
        });
    }
    listBox.appendChild(chips);

    const addRow = document.createElement('div');
    addRow.style.cssText = 'display:flex; gap:6px; align-items:center; margin-top:8px;';
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.min = '1';
    inp.step = '1';
    inp.placeholder = '例: 5000';
    inp.style.cssText = 'flex:1; min-width:0; padding:6px 8px; border:1px solid #ccc; border-radius:4px; font-size:12px; box-sizing:border-box;';
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.textContent = '追加';
    addBtn.style.cssText = `flex-shrink:0; padding:6px 12px; border:none; border-radius:4px; background:${accent}; color:#fff; font-size:12px; font-weight:bold; cursor:pointer;`;
    const doAdd = function () {
        const n = Math.round(Number(inp.value));
        if (!Number.isFinite(n) || n <= 0) {
            alert('粒数は1以上の整数で入力してください。');
            return;
        }
        meta = parseGrainMeta(hidden.value);
        meta.options[viewType] = uniqSortedCounts((meta.options[viewType] || []).concat([n]));
        meta.type = viewType;
        meta.count = n;
        writeGrainMetaToHidden(hiddenId, meta);
        wrap.dataset.grainViewType = viewType;
        inp.value = '';
        renderGrainTypeButtons(wrapId, hiddenId, opts);
        if (typeof opts.onChange === 'function') opts.onChange(hidden.value);
    };
    addBtn.onclick = doAdd;
    inp.onkeydown = function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            doAdd();
        }
    };
    const unit = document.createElement('span');
    unit.textContent = '粒';
    unit.style.cssText = 'font-size:11px; color:#666; flex-shrink:0;';
    addRow.appendChild(inp);
    addRow.appendChild(unit);
    addRow.appendChild(addBtn);
    listBox.appendChild(addRow);

    const hint = document.createElement('div');
    hint.style.cssText = 'font-size:10px; color:#888; margin-top:6px; line-height:1.35;';
    const selLabel = formatGrainTypeLabel(meta);
    hint.textContent = selLabel
        ? `選択中: ${selLabel}　／　タブでコート・生種を切り替え、それぞれに粒数を登録できます`
        : 'コート／生種タブを切り替え、粒数を追加してタップ選択してください';
    listBox.appendChild(hint);

    wrap.appendChild(listBox);
}

function setGrainTypeValue(hiddenId, wrapId, val, opts) {
    const hidden = document.getElementById(hiddenId);
    const meta = parseGrainMeta(val);
    if (hidden) hidden.value = serializeGrainMeta(meta);
    if (wrapId) {
        const wrap = document.getElementById(wrapId);
        if (wrap) {
            wrap.dataset.grainViewType = meta.type || 'コート';
        }
        renderGrainTypeButtons(wrapId, hiddenId, opts || {});
    }
}

function getGrainTypeValue(hiddenId) {
    const hidden = document.getElementById(hiddenId);
    if (!hidden) return '';
    return serializeGrainMeta(parseGrainMeta(hidden.value));
}

function lookupVarietyMeta(crop, variety) {
    const c = String(crop || '').trim();
    const v = String(variety || '').trim();
    const result = { maker: '', grainCount: '', grainMeta: emptyGrainMeta(), diseaseResistance: '' };
    if (!c || !v) return result;
    if (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) {
        const climate = document.getElementById('cpClimate') ? document.getElementById('cpClimate').value : '';
        const matches = cpMasterData.croptypesDB.filter(db =>
            db && String(db.crop || '').trim() === c && String(db.variety || '').trim() === v
        );
        if (matches.length) {
            let found = null;
            if (climate) {
                found = matches.find(db => String(db.climate || '').trim() === climate) || matches[0];
            } else {
                found = matches.find(db => db.maker || db.grainCount || db.diseaseResistance) || matches[0];
            }
            if (found) {
                result.maker = String(found.maker || '').trim();
                result.grainMeta = parseGrainMeta(found.grainCount || '');
                result.grainCount = serializeGrainMeta(result.grainMeta);
                result.diseaseResistance = String(found.diseaseResistance || '').trim();
            }
        }
    }
    // Fallback: もしメーカー未設定なら品種メーカー辞典（カタログ/学習値）から探す
    if (!result.maker && typeof searchVarietyMakerCandidates_ === 'function') {
        try {
            const cands = searchVarietyMakerCandidates_(c, v);
            const exact = cands && cands.find(cand => cand && cand.exact);
            if (exact && exact.maker) {
                result.maker = String(exact.maker).trim();
                if (!result.grainCount && exact.grainCount) {
                    result.grainMeta = parseGrainMeta(exact.grainCount || '');
                    result.grainCount = serializeGrainMeta(result.grainMeta);
                }
            }
        } catch (e) { }
    }
    return result;
}

window.parseGrainMeta = parseGrainMeta;
window.serializeGrainMeta = serializeGrainMeta;
window.formatGrainTypeLabel = formatGrainTypeLabel;

function refreshCpVarietyMakerDatalist() {
    const list = document.getElementById('cpVarietyMakerList');
    if (!list) return;
    const makers = new Set();
    try {
        loadMakerMaster().forEach(m => { if (m) makers.add(String(m)); });
    } catch (e) { }
    if (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) {
        cpMasterData.croptypesDB.forEach(db => {
            if (db && db.maker) makers.add(String(db.maker).trim());
        });
    }
    list.innerHTML = Array.from(makers).filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'ja'))
        .map(m => `<option value="${escapeCpHtmlAttr(m)}"></option>`)
        .join('');
}

function syncCpVarietyMetaFields() {
    const makerEl = document.getElementById('cpVarietyMaker');
    const grainEl = document.getElementById('cpVarietyGrainCount');
    const hint = document.getElementById('cpVarietyMetaHint');
    if (!makerEl || !grainEl) return;

    refreshCpVarietyMakerDatalist();

    const crop = getCpVal('cpCrop');
    const variety = getCpVal('cpVariety');
    if (!crop || !variety || variety === 'custom') {
        makerEl.value = '';
        grainEl.value = '';
        if (hint) {
            const n = (typeof getCpStep3PendingVarieties_ === 'function') ? getCpStep3PendingVarieties_().length : 0;
            hint.textContent = n > 0
                ? `${n}品種を選択中。バッジを追加選択するか「＋ 新規追加」で登録できます。`
                : 'バッジを複数選ぶか「＋ 新規追加」で品種・メーカー・粒数（コート/生種）を登録できます。';
        }
        return;
    }
    const meta = lookupVarietyMeta(crop, variety);
    makerEl.value = meta.maker || '';
    grainEl.value = meta.grainCount || '';
    if (hint) {
        const bits = [];
        if (meta.maker) bits.push('メーカー: ' + meta.maker);
        else bits.push('メーカー未登録');
        if (hasRegisteredGrainCount_(meta.grainCount)) bits.push('粒数: ' + formatGrainTypeLabel(meta.grainCount));
        else bits.push('粒数未登録');
        const drIds = parseDiseaseResistanceList(meta.diseaseResistance);
        if (drIds.length) {
            const drNames = drIds.map(id => {
                const item = findDiseaseResistanceById_(id);
                return item ? (item.icon + item.name) : id;
            }).join(' ');
            bits.push('耐病性: ' + drNames);
        }
        const pendingN = (typeof getCpStep3PendingVarieties_ === 'function') ? getCpStep3PendingVarieties_().length : 0;
        const multi = pendingN > 1 ? `（他${pendingN - 1}品種も選択中）` : '';
        hint.textContent = `選択中「${variety}」${multi}— ${bits.join(' ／ ')}（✎で編集）`;
    }
}

function clearCpVarietyMetaFields() {
    const makerEl = document.getElementById('cpVarietyMaker');
    const grainEl = document.getElementById('cpVarietyGrainCount');
    if (makerEl) makerEl.value = '';
    if (grainEl) grainEl.value = '';
}

/** 品種＋メーカー＋粒数ダイアログ */
let _vmdState = { mode: 'add', target: 'cp', oldVariety: '', planId: null, crop: '' };

function normalizeVarietySearchKey_(name) {
    return String(name || '')
        .trim()
        .replace(/[\s　]+/g, '')
        .replace(/[ｰー−‐‑‒–—―]/g, 'ー')
        .toLowerCase();
}

/**
 * 登録済み作型DB ＋ 品種メーカー辞典 から候補を検索
 * 同じ作物の完全一致 > 他作物の完全一致 > 部分一致
 * source: 'history'（自農場の登録） / 'catalog'（辞典・学習）
 */
function searchVarietyMakerCandidates_(crop, varietyName) {
    const q = normalizeVarietySearchKey_(varietyName);
    if (!q || q.length < 1) return [];
    const cropName = String(crop || '').trim();
    const byMaker = new Map();

    const upsert = (entry) => {
        if (!entry || !entry.maker) return;
        const maker = String(entry.maker).trim();
        if (!maker) return;
        const prev = byMaker.get(maker);
        // 同点なら history（自農場）を優先
        if (!prev || entry.score > prev.score || (entry.score === prev.score && entry.source === 'history' && prev.source !== 'history')) {
            byMaker.set(maker, entry);
        }
    };

    if (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) {
        cpMasterData.croptypesDB.forEach(db => {
            if (!db) return;
            const v = String(db.variety || '').trim();
            const maker = String(db.maker || '').trim();
            if (!v || !maker) return;
            const key = normalizeVarietySearchKey_(v);
            if (!key) return;

            let score = 0;
            if (key === q) score = 100;
            else if (key.indexOf(q) === 0) score = 70;
            else if (q.length >= 2 && key.indexOf(q) >= 0) score = 50;
            else if (q.length >= 2 && q.indexOf(key) >= 0 && key.length >= 2) score = 40;
            else return;

            const sameCrop = cropName && String(db.crop || '').trim() === cropName;
            if (sameCrop) score += 20;

            upsert({
                maker: maker,
                variety: v,
                crop: String(db.crop || '').trim(),
                grainCount: db.grainCount || '',
                score: score,
                exact: key === q,
                source: 'history'
            });
        });
    }

    if (typeof window.searchCatalogMakerCandidates_ === 'function') {
        window.searchCatalogMakerCandidates_(cropName, varietyName).forEach(upsert);
    }

    return Array.from(byMaker.values())
        .sort((a, b) => b.score - a.score || a.maker.localeCompare(b.maker, 'ja'));
}

function setVmdMakerSuggestHint_(html, visible) {
    const hint = document.getElementById('vmdMakerSuggestHint');
    if (!hint) return;
    if (!visible || !html) {
        hint.style.display = 'none';
        hint.innerHTML = '';
        return;
    }
    hint.style.display = 'block';
    hint.innerHTML = html;
}

function applyVmdMakerSuggestion_(maker, opts) {
    opts = opts || {};
    const name = String(maker || '').trim();
    if (!name) return;
    const mEl = document.getElementById('vmdMaker');
    if (!mEl) return;

    fillVmdMakerDatalist(name);
    mEl.value = name;

    if (opts.grainCount && opts.fillGrain) {
        const crop = String((_vmdState && _vmdState.crop) || '').trim();
        setGrainTypeValue(
            'vmdGrainCount',
            'vmdGrainCountBtns',
            mergeCropGrainCandidates(crop, opts.grainCount),
            { accent: '#FF9800', accentDark: '#EF6C00' }
        );
    }
}

function onVmdMakerManualChange() {
    setVmdMakerSuggestHint_('', false);
}

function pickVmdMakerSuggestion_(maker) {
    const name = String(maker || '').trim();
    if (!name) return;
    const hits = searchVarietyMakerCandidates_(
        (_vmdState && _vmdState.crop) || '',
        document.getElementById('vmdVariety') ? document.getElementById('vmdVariety').value : ''
    );
    const hit = hits.find(h => h.maker === name) || { maker: name, grainCount: '' };
    applyVmdMakerSuggestion_(name, {
        grainCount: hit.grainCount,
        fillGrain: !!hit.grainCount
    });
    setVmdMakerSuggestHint_(
        `メーカー「${escapeCpHtmlAttr(name)}」を候補から選びました`,
        true
    );
}

function onVmdVarietyNameInput() {
    const vEl = document.getElementById('vmdVariety');
    const variety = vEl ? String(vEl.value || '').trim() : '';
    const crop = String((_vmdState && _vmdState.crop) || '').trim();

    if (!variety) {
        setVmdMakerSuggestHint_('', false);
        return;
    }

    const hits = searchVarietyMakerCandidates_(crop, variety);
    if (!hits.length) {
        setVmdMakerSuggestHint_('', false);
        return;
    }

    const exactHits = hits.filter(h => h.exact);
    const show = (exactHits.length ? exactHits : hits).slice(0, 6);
    const chips = show.map(h => {
        const src = h.source === 'history' ? '登録' : '辞典';
        const label = h.crop && h.crop !== crop
            ? `${escapeCpHtmlAttr(h.maker)}（${escapeCpHtmlAttr(h.crop)}）`
            : escapeCpHtmlAttr(h.maker);
        const vNote = h.exact ? '' : ` ← ${escapeCpHtmlAttr(h.variety)}`;
        return `<button type="button" onclick="pickVmdMakerSuggestion_('${String(h.maker).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}')" style="display:inline-block; margin:2px 4px 2px 0; padding:4px 10px; background:#fff; color:#EF6C00; border:1px solid #FFB74D; border-radius:14px; font-size:11px; font-weight:bold; cursor:pointer;">${label}<span style="font-weight:normal; color:#8D6E63; font-size:10px;"> [${src}]</span>${vNote}</button>`;
    }).join('');

    setVmdMakerSuggestHint_(
        `もしかして… このメーカー？ <span style="font-weight:normal; color:#8D6E63;">（タップで選択／辞典＝初回向け・登録＝自農場）</span><br>${chips}`,
        true
    );
}

window.onVmdVarietyNameInput = onVmdVarietyNameInput;
window.onVmdMakerManualChange = onVmdMakerManualChange;
window.pickVmdMakerSuggestion_ = pickVmdMakerSuggestion_;

function fillVmdMakerDatalist(selectedValue) {
    const select = document.getElementById('vmdMaker');
    if (!select) return;
    const selected = selectedValue !== undefined
        ? String(selectedValue || '').trim()
        : String(select.value || '').trim();
    const makers = new Set();
    try { loadMakerMaster().forEach(m => { if (m) makers.add(String(m).trim()); }); } catch (e) { }
    // 登録済み品種にだけ残っているメーカーも、その品種の編集中は選択値として表示する
    if (selected) makers.add(selected);

    select.innerHTML = '';
    const emptyOption = document.createElement('option');
    emptyOption.value = '';
    emptyOption.textContent = 'メーカーを選択...';
    select.appendChild(emptyOption);
    Array.from(makers).filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'ja'))
        .forEach(maker => {
            const option = document.createElement('option');
            option.value = maker;
            option.textContent = maker;
            select.appendChild(option);
        });
    select.value = selected;
}

function refreshMakerMasterUi(selectedValue) {
    fillVmdMakerDatalist(selectedValue);
    if (typeof renderMakerButtons === 'function') renderMakerButtons();
    if (typeof refreshCpVarietyMakerDatalist === 'function') refreshCpVarietyMakerDatalist();
    if (typeof populateRegCtMakerFilter === 'function') populateRegCtMakerFilter();
}

function addVmdMakerOption() {
    const input = prompt('追加するメーカー名を入力してください（例: サカタのタネ）');
    const name = String(input || '').trim();
    if (!name) return;
    registerMaker(name);
    refreshMakerMasterUi(name);
}

function editVmdMakerOption() {
    const select = document.getElementById('vmdMaker');
    const oldName = select ? String(select.value || '').trim() : '';
    if (!oldName) {
        alert('編集するメーカーをプルダウンから選択してください。');
        return;
    }
    const input = prompt('メーカー名を編集してください。', oldName);
    const newName = String(input || '').trim();
    if (!newName || newName === oldName) return;

    const list = loadMakerMaster();
    if (list.includes(newName)) {
        alert(`メーカー「${newName}」は既に登録されています。`);
        refreshMakerMasterUi(newName);
        return;
    }
    const renamed = list.map(name => name === oldName ? newName : name);
    if (!renamed.includes(newName)) renamed.push(newName);
    saveMakerMaster(Array.from(new Set(renamed)));
    refreshMakerMasterUi(newName);
}

function deleteVmdMakerOption() {
    const select = document.getElementById('vmdMaker');
    const name = select ? String(select.value || '').trim() : '';
    if (!name) {
        alert('削除するメーカーをプルダウンから選択してください。');
        return;
    }
    if (!confirm(`メーカー「${name}」を選択肢から削除しますか？\n登録済み品種のメーカー情報は変更されません。`)) return;
    removeMakerFromMaster(name);
    refreshMakerMasterUi('');
}

function openVarietyMetaDialog(opts) {
    opts = opts || {};
    const mode = opts.mode === 'edit' ? 'edit' : 'add';
    const target = opts.target === 'cr' ? 'cr' : 'cp';
    const variety = String(opts.variety || '').trim();
    const planId = opts.planId ? String(opts.planId) : null;

    let crop = String(opts.crop || '').trim();
    if (!crop) {
        crop = target === 'cr'
            ? (document.getElementById('crCrop') ? document.getElementById('crCrop').value : '')
            : getCpVal('cpCrop');
    }
    if (!crop || crop === 'custom') {
        alert('先に作物を選択してください。');
        return;
    }

    _vmdState = {
        mode: mode,
        target: target,
        oldVariety: variety,
        planId: planId,
        crop: crop,
        addCardAfter: !!opts.addCardAfter
    };

    const dlg = document.getElementById('varietyMetaDialog');
    const title = document.getElementById('vmdTitle');
    const btn = document.getElementById('vmdConfirmBtn');
    const vEl = document.getElementById('vmdVariety');
    const mEl = document.getElementById('vmdMaker');
    const gEl = document.getElementById('vmdGrainCount');
    if (!dlg || !vEl) {
        alert('ダイアログの読み込み中です。少し待って再度お試しください。');
        return;
    }

    setVmdMakerSuggestHint_('', false);

    if (mode === 'edit' && variety) {
        if (title) title.textContent = '品種を編集';
        if (btn) btn.textContent = '保存する';
        vEl.value = variety;
        const meta = lookupVarietyMeta(crop, variety);
        fillVmdMakerDatalist(meta.maker || '');
        if (mEl) mEl.value = meta.maker || '';
        let grainVal = meta.grainCount || '';
        if (target === 'cr') {
            const crMaker = getSelectedMaker();
            const crGrain = getGrainTypeValue('crGrainCount');
            if (crMaker && mEl) mEl.value = crMaker;
            if (crGrain) grainVal = crGrain;
        }
        grainVal = mergeCropGrainCandidates(crop, grainVal);
        setGrainTypeValue('vmdGrainCount', 'vmdGrainCountBtns', grainVal, { accent: '#FF9800', accentDark: '#EF6C00' });
        setVmdDiseaseResistanceValue(meta.diseaseResistance || '');
        renderVmdDiseaseResistanceBtns();
        // 編集時も候補は出すが、メーカーは自動では変えない
        if (typeof onVmdVarietyNameInput === 'function') onVmdVarietyNameInput();
    } else {
        if (title) title.textContent = '＋ 品種を新規追加';
        if (btn) btn.textContent = '追加する';
        vEl.value = '';
        fillVmdMakerDatalist('');
        setGrainTypeValue('vmdGrainCount', 'vmdGrainCountBtns',
            mergeCropGrainCandidates(crop, ''),
            { accent: '#FF9800', accentDark: '#EF6C00' });
        setVmdDiseaseResistanceValue('');
        renderVmdDiseaseResistanceBtns();
    }

    dlg.style.display = 'flex';
    setTimeout(() => { try { vEl.focus(); } catch (e) { } }, 50);
}

function closeVarietyMetaDialog() {
    const dlg = document.getElementById('varietyMetaDialog');
    if (dlg) dlg.style.display = 'none';
    setVmdMakerSuggestHint_('', false);
}

/** 品種メタのサーバー同期キュー（UIを止めない） */
window._cpVarietyMetaSyncQueue = window._cpVarietyMetaSyncQueue || [];
window._cpVarietyMetaSyncBusy = false;

function enqueueVarietyMetaServerSync_(job) {
    if (!job || typeof callGAS !== 'function') return;
    const q = window._cpVarietyMetaSyncQueue;
    const key = String(job.action || '') + '|' + String(job.crop || '') + '|' + String(job.variety || job.newName || '') + '|' + String(job.oldName || '');
    // 同キーは新しい内容で置き換え
    for (let i = q.length - 1; i >= 0; i--) {
        if (q[i]._key === key) q.splice(i, 1);
    }
    job._key = key;
    q.push(job);
    flushVarietyMetaServerSync_();
}

async function flushVarietyMetaServerSync_() {
    if (window._cpVarietyMetaSyncBusy) return;
    window._cpVarietyMetaSyncBusy = true;
    try {
        while (window._cpVarietyMetaSyncQueue.length) {
            const job = window._cpVarietyMetaSyncQueue.shift();
            if (!job) continue;
            try {
                if (job.action === 'renameCultivationVariety') {
                    await callGAS('renameCultivationVariety', {
                        crop: job.crop,
                        oldName: job.oldName,
                        newName: job.newName
                    });
                } else if (job.action === 'updateVarietyMeta') {
                    await callGAS('updateVarietyMeta', {
                        crop: job.crop,
                        variety: job.variety,
                        maker: job.maker,
                        grainCount: job.grainCount,
                        diseaseResistance: job.diseaseResistance || '',
                        climate: job.climate || ''
                    });
                }
            } catch (e) {
                console.warn('品種メタの裏同期失敗:', job, e);
            }
        }
    } finally {
        window._cpVarietyMetaSyncBusy = false;
        if (window._cpVarietyMetaSyncQueue.length) {
            setTimeout(flushVarietyMetaServerSync_, 50);
        }
    }
}

async function confirmVarietyMetaDialog() {
    const target = _vmdState.target || 'cp';
    const mode = _vmdState.mode || 'add';
    const oldVariety = String(_vmdState.oldVariety || '').trim();
    const planId = _vmdState.planId || null;
    const addCardAfter = !!_vmdState.addCardAfter;

    const crop = String(_vmdState.crop || '').trim() || (target === 'cr'
        ? (document.getElementById('crCrop') ? document.getElementById('crCrop').value : '')
        : getCpVal('cpCrop'));
    const variety = document.getElementById('vmdVariety')
        ? String(document.getElementById('vmdVariety').value || '').trim()
        : '';
    const maker = document.getElementById('vmdMaker')
        ? String(document.getElementById('vmdMaker').value || '').trim()
        : '';
    const grainCount = getGrainTypeValue('vmdGrainCount');
    const diseaseResistance = getVmdDiseaseResistanceValue();

    if (!crop || crop === 'custom') {
        alert('先に作物を選択してください。');
        return;
    }
    if (!variety) {
        alert('品種名を入力してください。');
        return;
    }
    if (variety === 'custom') {
        alert('この名前は使えません。');
        return;
    }

    const confirmBtn = document.getElementById('vmdConfirmBtn');
    const origText = confirmBtn ? confirmBtn.textContent : (mode === 'edit' ? '保存する' : '追加する');
    if (confirmBtn) {
        confirmBtn.textContent = '反映中...';
        confirmBtn.disabled = true;
    }

    try {
        registerCropGrainCandidates(crop, grainCount);

        // 選んだメーカーを辞典に学習（次回・他作物の初回候補に使う）
        if (maker && typeof window.rememberVarietyMakerCatalog_ === 'function') {
            window.rememberVarietyMakerCatalog_(crop, variety, maker);
        }

        // 改名は端末キャッシュを即反映し、サーバーは裏同期
        if (mode === 'edit' && oldVariety && oldVariety !== variety) {
            const existing = (cpMasterData && cpMasterData.crops && cpMasterData.crops[crop])
                ? cpMasterData.crops[crop].map(v => String(v))
                : [];
            if (existing.some(v => v === variety)) {
                alert(`品種「${variety}」は既にあります。`);
                return;
            }
            if (cpMasterData && cpMasterData.crops) {
                if (!Array.isArray(cpMasterData.crops[crop])) cpMasterData.crops[crop] = [];
                cpMasterData.crops[crop] = cpMasterData.crops[crop].map(v =>
                    String(v) === oldVariety ? variety : v
                );
                if (!cpMasterData.crops[crop].includes(variety)) cpMasterData.crops[crop].push(variety);
            }
            if (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) {
                cpMasterData.croptypesDB.forEach(db => {
                    if (db && db.crop === crop && db.variety === oldVariety) db.variety = variety;
                });
            }
            const customMap = getCustomVarietiesMap();
            if (Array.isArray(customMap[crop])) {
                customMap[crop] = customMap[crop].map(v => (v === oldVariety ? variety : v));
                if (!customMap[crop].includes(variety)) customMap[crop].push(variety);
                saveCustomVarietiesMap(customMap);
            }
            try { localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData)); } catch (e) { }
            enqueueVarietyMetaServerSync_({
                action: 'renameCultivationVariety',
                crop: crop,
                oldName: oldVariety,
                newName: variety
            });
            applyVarietyRenameToOpenCpPlans_(crop, oldVariety, variety);
        }

        const makerEl = document.getElementById('cpVarietyMaker');
        const grainEl = document.getElementById('cpVarietyGrainCount');
        if (makerEl) makerEl.value = maker;
        if (grainEl) grainEl.value = grainCount;

        if (target === 'cp') {
            rememberCustomVariety(crop, variety);
            const vSel = document.getElementById('cpVariety');
            if (vSel && !Array.from(vSel.options).some(o => o.value === variety)) {
                const opt = document.createElement('option');
                opt.value = variety;
                opt.text = variety;
                const customOpt = Array.from(vSel.options).find(o => o.value === 'custom');
                if (customOpt) vSel.insertBefore(opt, customOpt);
                else vSel.appendChild(opt);
            }
            if (getCpVal('cpCrop') === crop) {
                if (!isCpVarietyAlreadyInPlans_(variety)) {
                    getCpPendingVarietySet_().add(String(variety));
                }
                setChoiceValue('cpVariety', variety, false);
            }
            // 端末へ即反映 → UIクローズ。サーバーは裏同期
            saveCpVarietyMeta({
                silent: true,
                background: true,
                cropOverride: crop,
                varietyOverride: variety,
                makerOverride: maker,
                grainOverride: grainCount,
                diseaseResistanceOverride: diseaseResistance
            });
            if (getCpVal('cpCrop') === crop) {
                updateVarietyList();
                if (!isCpVarietyAlreadyInPlans_(variety)) {
                    getCpPendingVarietySet_().add(String(variety));
                }
                setChoiceValue('cpVariety', variety, true);
                refreshChoiceButtons('cpVariety');
                syncCpVarietyMetaFields();
            }
            const appliedCardId = applyAddedVarietyToCpCard_(crop, variety, planId);
            addCpVarietyOptionToOtherCards_(crop, variety, appliedCardId);
            if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
            if (typeof refreshCpVarietyGroupDividers === 'function') refreshCpVarietyGroupDividers();
            closeVarietyMetaDialog();
            if (mode === 'add' && addCardAfter && !appliedCardId) {
                if (typeof checkCroptypeDB === 'function') checkCroptypeDB();
                addCpPlanRow({
                    variety: variety,
                    croptypeData: (typeof pendingCroptypeData !== 'undefined' ? pendingCroptypeData : null)
                });
            }
        } else {
            // 作型登録画面
            rememberCustomVariety(crop, variety);
            if (maker) registerMaker(maker);
            setCrVariety(variety);
            setSelectedMaker(maker);
            setGrainTypeValue('crGrainCount', 'crGrainCountBtns', grainCount, { accent: '#FF9800', accentDark: '#EF6C00' });
            if (!cpMasterData) cpMasterData = { crops: {}, croptypesDB: [] };
            if (!cpMasterData.crops) cpMasterData.crops = {};
            if (!Array.isArray(cpMasterData.crops[crop])) cpMasterData.crops[crop] = [];
            if (!cpMasterData.crops[crop].includes(variety)) cpMasterData.crops[crop].push(variety);
            if (!Array.isArray(cpMasterData.croptypesDB)) cpMasterData.croptypesDB = [];
            let touched = 0;
            cpMasterData.croptypesDB.forEach(db => {
                if (db && db.crop === crop && db.variety === variety) {
                    db.maker = maker;
                    db.grainCount = grainCount;
                    db.diseaseResistance = diseaseResistance;
                    touched++;
                }
            });
            if (touched === 0) {
                cpMasterData.croptypesDB.push({
                    crop, variety, season: '', climate: document.getElementById('crClimate') ? document.getElementById('crClimate').value : '',
                    sowing: [], planting: [], harvesting: [], fileUrl: '', characteristics: '',
                    maker, grainCount, diseaseResistance, harvestSeason: ''
                });
            }
            try { localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData)); } catch (e) { }
            enqueueVarietyMetaServerSync_({
                action: 'updateVarietyMeta',
                crop: crop,
                variety: variety,
                maker: maker,
                grainCount: grainCount,
                diseaseResistance: diseaseResistance,
                climate: document.getElementById('crClimate') ? document.getElementById('crClimate').value : ''
            });
            renderCrVarietyBadges();
            closeVarietyMetaDialog();
        }
    } finally {
        if (confirmBtn) {
            confirmBtn.textContent = origText;
            confirmBtn.disabled = false;
        }
    }
}

window.openVarietyMetaDialog = openVarietyMetaDialog;
window.closeVarietyMetaDialog = closeVarietyMetaDialog;
window.confirmVarietyMetaDialog = confirmVarietyMetaDialog;

async function saveCpVarietyMeta(opts) {
    opts = opts || {};
    const crop = String(opts.cropOverride || getCpVal('cpCrop') || '').trim();
    let variety = opts.varietyOverride || getCpVal('cpVariety');
    if (!crop) {
        if (!opts.silent) alert('先に作物を選択してください。');
        return;
    }
    if (!variety || variety === 'custom') {
        const custom = document.getElementById('cpVariety_custom');
        variety = custom ? String(custom.value || '').trim() : '';
    }
    variety = String(variety || '').trim();
    if (!variety) {
        if (!opts.silent) alert('品種名を入力または選択してください。');
        return;
    }

    const makerEl = document.getElementById('cpVarietyMaker');
    const grainEl = document.getElementById('cpVarietyGrainCount');
    const maker = opts.makerOverride !== undefined
        ? String(opts.makerOverride || '').trim()
        : (makerEl ? String(makerEl.value || '').trim() : '');
    const grainCount = opts.grainOverride !== undefined
        ? String(opts.grainOverride || '').trim()
        : (grainEl ? String(grainEl.value || '').trim() : '');
    let diseaseResistance = '';
    if (opts.diseaseResistanceOverride !== undefined) {
        diseaseResistance = String(opts.diseaseResistanceOverride || '').trim();
    } else {
        const dlg = document.getElementById('varietyMetaDialog');
        const dlgOpen = dlg && dlg.style.display === 'flex';
        diseaseResistance = dlgOpen
            ? getVmdDiseaseResistanceValue()
            : String((lookupVarietyMeta(crop, variety).diseaseResistance) || '').trim();
    }
    const climate = document.getElementById('cpClimate') ? document.getElementById('cpClimate').value : '';

    rememberCustomVariety(crop, variety);
    if (maker) registerMaker(maker);
    if (maker && typeof window.rememberVarietyMakerCatalog_ === 'function') {
        window.rememberVarietyMakerCatalog_(crop, variety, maker);
    }
    registerCropGrainCandidates(crop, grainCount);

    // ローカル反映（即時）
    if (!cpMasterData) cpMasterData = { crops: {}, croptypesDB: [] };
    if (!cpMasterData.crops) cpMasterData.crops = {};
    if (!Array.isArray(cpMasterData.crops[crop])) cpMasterData.crops[crop] = [];
    if (!cpMasterData.crops[crop].includes(variety)) cpMasterData.crops[crop].push(variety);
    if (!Array.isArray(cpMasterData.croptypesDB)) cpMasterData.croptypesDB = [];

    let touched = 0;
    cpMasterData.croptypesDB.forEach(db => {
        if (db && db.crop === crop && db.variety === variety) {
            if (!climate || String(db.climate || '').trim() === climate) {
                db.maker = maker;
                db.grainCount = grainCount;
                db.diseaseResistance = diseaseResistance;
                touched++;
            }
        }
    });
    if (touched === 0) {
        cpMasterData.croptypesDB.push({
            crop: crop,
            variety: variety,
            season: '',
            climate: climate || '',
            sowing: [],
            planting: [],
            harvesting: [],
            fileUrl: '',
            characteristics: '',
            maker: maker,
            grainCount: grainCount,
            diseaseResistance: diseaseResistance,
            harvestSeason: ''
        });
    }
    try {
        localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
    } catch (e) { }

    // 選択肢に追加して選択状態を維持（サーバー待ちしない）
    const vSel = document.getElementById('cpVariety');
    if (vSel && !Array.from(vSel.options).some(o => o.value === variety)) {
        const opt = document.createElement('option');
        opt.value = variety;
        opt.text = variety;
        const customOpt = Array.from(vSel.options).find(o => o.value === 'custom');
        if (customOpt) vSel.insertBefore(opt, customOpt);
        else vSel.appendChild(opt);
    }
    setChoiceValue('cpVariety', variety, true);
    const vCustom = document.getElementById('cpVariety_custom');
    if (vCustom) vCustom.style.display = 'none';
    updateVarietyList();
    setChoiceValue('cpVariety', variety, false);
    syncCpVarietyMetaFields();
    refreshChoiceButtons('cpVariety');

    const syncPayload = {
        action: 'updateVarietyMeta',
        crop: crop,
        variety: variety,
        maker: maker,
        grainCount: grainCount,
        diseaseResistance: diseaseResistance,
        climate: climate || ''
    };

    if (opts.background) {
        enqueueVarietyMetaServerSync_(syncPayload);
        return;
    }

    try {
        if (typeof callGAS === 'function') {
            await callGAS('updateVarietyMeta', {
                crop: crop,
                variety: variety,
                maker: maker,
                grainCount: grainCount,
                diseaseResistance: diseaseResistance,
                climate: climate || ''
            });
        }
        if (!opts.silent) alert(`品種「${variety}」のメーカー・粒数を保存しました。`);
    } catch (e) {
        console.warn('品種メタのサーバー保存に失敗:', e);
        if (!opts.silent) {
            alert('端末上には反映しましたが、サーバーへの保存に失敗しました。\n' + (e && e.message ? e.message : e));
        }
    }
}

window.lookupVarietyMeta = lookupVarietyMeta;
window.syncCpVarietyMetaFields = syncCpVarietyMetaFields;
window.clearCpVarietyMetaFields = clearCpVarietyMetaFields;
window.saveCpVarietyMeta = saveCpVarietyMeta;

function round1(n) {
    return Math.round(Number(n) * 10) / 10;
}

/** 0.1〜max の選択肢HTMLを生成（歩留・成功率・収穫割合用） */
function buildDecimalSelectOptions(maxVal, selectedVal, includeEmpty = true) {
    let html = includeEmpty ? '<option value="">-</option>' : '';
    const max = round1(Math.max(0, maxVal));
    if (max < 0.1) return html;
    const selected = (selectedVal === '' || selectedVal === undefined || selectedVal === null)
        ? null
        : round1(selectedVal);
    for (let tenths = 1; tenths <= Math.round(max * 10); tenths++) {
        const v = tenths / 10;
        const sel = (selected !== null && selected === v) ? ' selected' : '';
        html += `<option value="${v}"${sel}>${v}</option>`;
    }
    return html;
}

function refreshCropSelectOptions(preferCrop) {
    const visibleDefaults = getVisibleDefaultCrops();
    const allCrops = getAllKnownCrops().filter(c => !DEFAULT_CP_CROPS.includes(c));
    const cropToSelect = preferCrop || getCpVal('cpCrop');
    populateSelect('cpCrop', allCrops, visibleDefaults);
    if (cropToSelect && (getAllKnownCrops().includes(cropToSelect) || cpNormalCrops.indexOf(cropToSelect) >= 0)) {
        setChoiceValue('cpCrop', cropToSelect, false);
        const customInput = document.getElementById('cpCrop_custom');
        if (customInput) {
            customInput.style.display = 'none';
            customInput.value = '';
        }
    } else if (!cropToSelect) {
        const sel = document.getElementById('cpCrop');
        if (sel) {
            sel.value = '';
            refreshChoiceButtons('cpCrop');
        }
    }
    const crSel = document.getElementById('crCrop');
    if (crSel) {
        populateSelect('crCrop', allCrops, visibleDefaults);
    }
}

/** 手入力した作物名を次回以降の選択肢に残す */
function rememberCustomCrop(crop) {
    crop = (crop || '').trim();
    if (!crop) return false;

    // 以前非表示にした作物を手入力で復活
    const hidden = getHiddenCropsList().filter(c => c !== crop);
    if (hidden.length !== getHiddenCropsList().length) {
        saveHiddenCropsList(hidden);
    }

    let customCrops = getCustomCropsList();
    const masterCrops = (cpMasterData && cpMasterData.crops) ? Object.keys(cpMasterData.crops) : [];
    const alreadyKnown = DEFAULT_CP_CROPS.includes(crop) || masterCrops.includes(crop) || customCrops.includes(crop);
    if (!customCrops.includes(crop) && !DEFAULT_CP_CROPS.includes(crop) && !masterCrops.includes(crop)) {
        customCrops.push(crop);
        localStorage.setItem('customCrops', JSON.stringify(customCrops));
    }
    // 選択肢だけ更新し、編集中の作物は切り替えない
    const editingCrop = getCpVal('cpCrop') || crop;
    if (!alreadyKnown || customCrops.includes(crop)) {
        refreshCropSelectOptions(editingCrop);
        return true;
    }
    // 既知でもセレクトに無ければ反映
    const sel = document.getElementById('cpCrop');
    if (sel && !Array.from(sel.options).some(o => o.value === crop)) {
        refreshCropSelectOptions(editingCrop);
    }
    return false;
}

function applyCultivationMasterData() {
    if (cpMasterData && cpMasterData.crops) {
        populateSelect('cpLocation', cpMasterData.locations || [], []);
        const customCrops = getCustomCropsList();
        const allCrops = Array.from(new Set([...Object.keys(cpMasterData.crops), ...customCrops]))
            .filter(c => c && !isCropHidden(c) && !DEFAULT_CP_CROPS.includes(c));
        const editingCrop = getCpVal('cpCrop');
        populateSelect('cpCrop', allCrops, getVisibleDefaultCrops());
        if (editingCrop && !getCpVal('cpCrop')) setChoiceValue('cpCrop', editingCrop, false);
        populateSelect('cpTrayHoles', cpMasterData.holes, [72, 128, 200, 288]);
        populateSelect('cpRows', cpMasterData.rows, [1, 2, 3, 4]);
        populateSelect('cpPlantSpacing', cpMasterData.pSpace, [20, 25, 30, 35, 40, 45, 50]);
        populateSelect('cpRidgeSpacing', cpMasterData.rSpace, [100, 120, 150, 180, 200]);
        populateSelect('cpYieldRate', cpMasterData.yields, [0.5, 0.6, 0.7, 0.8, 0.9, 1.0]);
        populateSelect('cpSeedlingSuccess', cpMasterData.seedlingSuccess || cpMasterData.yields, [0.5, 0.6, 0.7, 0.8, 0.9, 1.0]);
        populateSelect('cpArea', cpMasterData.areas, [5, 10, 15, 20, 50]);
        populateSelect('cpYieldPerPlant', cpMasterData.yieldPerSeedling || [], [1]);
        populateSelect('cpItemsPerPack', cpMasterData.itemsPerPack || [], [1]);
        populateCpFieldConditionSelect();

        if (document.getElementById('cpYieldRate') && !getCpVal('cpYieldRate')) setCpVal('cpYieldRate', 0.9);
        if (document.getElementById('cpSeedlingSuccess') && !getCpVal('cpSeedlingSuccess')) setCpVal('cpSeedlingSuccess', 1.0);

        updateVarietyList();
        calcCp();
        // 拠点が既に選ばれていれば産地を同期
        onCpLocationChange();
        if (window.PassionMapSolarSpacing) window.PassionMapSolarSpacing.onContextChanged();
        if (window.PassionMapTempGuide) window.PassionMapTempGuide.onContextChanged();
        if (cpMasterData && Array.isArray(cpMasterData.problemReports) && window.PassionMapAlerts && typeof window.PassionMapAlerts.setReports === 'function') {
            window.PassionMapAlerts.setReports(cpMasterData.problemReports);
        }
        if (typeof refreshAllCpAlertBadges === 'function') refreshAllCpAlertBadges();
    }
}

/** 拠点マスタの詳細（県・市・産地）を取得 */
function getLocationDetailByName(name) {
    if (!name || !cpMasterData) return null;
    const details = cpMasterData.locationDetails || [];
    return details.find(l => l && l.name === name) || null;
}

function parseLocationClimates(val) {
    if (Array.isArray(val)) return val.map(v => String(v || '').trim()).filter(Boolean);
    const s = String(val || '').trim();
    if (!s) return [];
    return s.split(/[,、\/／|｜]/).map(v => v.trim()).filter(Boolean);
}

/** 拠点に紐づく産地一覧 */
function getLocationClimates(detailOrName) {
    const detail = typeof detailOrName === 'string'
        ? getLocationDetailByName(detailOrName)
        : detailOrName;
    if (!detail) return [];
    if (Array.isArray(detail.climates) && detail.climates.length) {
        return parseLocationClimates(detail.climates);
    }
    return parseLocationClimates(detail.climate);
}

const ALL_CP_CLIMATES = ['暖地', '温暖地', '一般地', '高冷地'];

/** 産地マスタ候補（サーバー優先。未取得時のみ固定初期値） */
function getCpAllClimateOptions_() {
    const set = new Set();
    const fromMaster = (cpMasterData && Array.isArray(cpMasterData.climates)) ? cpMasterData.climates : null;
    if (fromMaster && fromMaster.length) {
        fromMaster.forEach(c => {
            const n = String(c || '').trim();
            if (n) set.add(n);
        });
    } else {
        ALL_CP_CLIMATES.forEach(c => set.add(c));
    }
    const details = (cpMasterData && cpMasterData.locationDetails) || [];
    details.forEach(d => {
        getLocationClimates(d).forEach(c => {
            if (c) set.add(c);
        });
    });
    return Array.from(set);
}

/** 圃場条件セレクトをマスタから反映 */
function populateCpFieldConditionSelect(preferred) {
    const sel = document.getElementById('cpFieldCondition');
    if (!sel) return;
    const prev = preferred != null ? preferred : sel.value;
    let list = (cpMasterData && Array.isArray(cpMasterData.conditions) && cpMasterData.conditions.length)
        ? cpMasterData.conditions.map(c => String(c || '').trim()).filter(Boolean)
        : ['露地', 'ハウス'];
    if (!list.length) list = ['露地', 'ハウス'];
    if (prev && list.indexOf(prev) < 0) list.push(prev);
    sel.innerHTML = list.map(c => `<option value="${escapeCpHtmlAttr(c)}">${escapeCpHtmlAttr(c)}</option>`).join('');
    if (prev && list.indexOf(prev) >= 0) sel.value = prev;
    else if (list.indexOf('露地') >= 0) sel.value = '露地';
    else sel.value = list[0] || '';
    if (typeof refreshChoiceButtons === 'function') refreshChoiceButtons('cpFieldCondition');
}

/** 産地セレクトを拠点の登録産地に合わせて更新 */
function rebuildCpClimateOptions(allowedClimates, preferred) {
    const sel = document.getElementById('cpClimate');
    if (!sel) return;
    const prev = preferred != null ? preferred : sel.value;
    const all = getCpAllClimateOptions_();
    const list = (allowedClimates && allowedClimates.length)
        ? allowedClimates.map(c => String(c || '').trim()).filter(Boolean)
        : all.slice();
    let html = '<option value="">拠点の全産地</option>';
    list.forEach(c => {
        html += `<option value="${escapeCpHtmlAttr(c)}">${escapeCpHtmlAttr(c)}</option>`;
    });
    sel.innerHTML = html;
    if (prev && list.includes(prev)) {
        sel.value = prev;
    } else if (list.length === 1) {
        sel.value = list[0];
    } else {
        sel.value = '';
    }
    refreshChoiceButtons('cpClimate');
}

/** 作型の産地が拠点（または選択中）産地と一致するか */
function isCroptypeClimateMatch(dbClimate, selectedClimate, locationClimates) {
    const db = String(dbClimate || '').trim();
    if (!db) return true;
    const selected = String(selectedClimate || '').trim();
    if (selected) return db === selected;
    if (locationClimates && locationClimates.length) {
        return locationClimates.includes(db);
    }
    return true;
}

/** 拠点選択に応じて産地を自動セットし、一致品種を絞り込む */
function onCpLocationChange() {
    const location = getCpVal('cpLocation');
    const hint = document.getElementById('cpLocationClimateHint');
    const detail = getLocationDetailByName(location);
    const climates = getLocationClimates(detail);

    rebuildCpClimateOptions(climates, climates.length === 1 ? climates[0] : '');

    // 1計画＝1拠点：既存カードの拠点もフォームに揃える
    if (location && Array.isArray(cpPlans)) {
        cpPlans.forEach(p => {
            if (p) p.location = location;
        });
    }

    if (!detail) {
        if (hint) {
            hint.textContent = location
                ? 'この拠点はマスタ未登録、または産地未設定です。「拠点」の管理から産地を登録できます'
                : '';
            hint.style.color = '#e65100';
        }
        updateVarietyList();
        checkCroptypeDB();
        if (typeof updateCpDefaultPlanName === 'function') updateCpDefaultPlanName();
        if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
        if (window.PassionMapTempGuide) window.PassionMapTempGuide.onContextChanged();
        return;
    }

    const bits = [detail.prefecture, detail.city].filter(Boolean);
    if (climates.length) {
        if (hint) {
            hint.style.color = '#2e7d32';
            hint.textContent = bits.length
                ? `拠点設定: ${bits.join(' ')} → 産地「${climates.join('・')}」に一致する品種・作型を読込`
                : `拠点の産地「${climates.join('・')}」に一致する品種・作型を読込`;
        }
    } else if (hint) {
        hint.style.color = '#e65100';
        hint.textContent = bits.length
            ? `拠点: ${bits.join(' ')}（産地未設定。「拠点」の管理から登録できます）`
            : 'この拠点に産地が未設定です。「拠点」の管理から登録できます';
    }

    updateVarietyList();
    checkCroptypeDB();
    // 拠点が実際に変わったときだけ、その拠点のプリセットを当て直す
    if (String(window._cpPresetLocation || '') !== String(location || '')) {
        window._cpPresetLocation = location;
        cpNormalCrops.forEach(c => {
            const st = cpNormalCropStates[c];
            if (st && String(st.preset || '').indexOf('loc::') === 0 && !getCpPlansOfCrop_(c).length) {
                delete st.params;
            }
        });
        updatePresetList(getCpVal('cpCrop'));
    }
    fillCpTagAbbreviationInputs();
    if (typeof updateCpDefaultPlanName === 'function') updateCpDefaultPlanName();
    if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
    if (window.PassionMapSolarSpacing) window.PassionMapSolarSpacing.onContextChanged();
    if (window.PassionMapTempGuide) window.PassionMapTempGuide.onContextChanged();
}

function fillCpTagAbbreviationInputs() {
    const locInp = document.getElementById('cpLocationTagAbbr');
    const cropInp = document.getElementById('cpCropTagAbbr');
    const location = getCpVal('cpLocation');
    const crop = getCpVal('cpCrop');
    const detail = typeof getLocationDetailByName === 'function' ? getLocationDetailByName(location) : null;
    if (locInp) locInp.value = (detail && detail.tagAbbreviation) ? detail.tagAbbreviation : '';
    const map = (cpMasterData && cpMasterData.cropTagAbbreviations) || {};
    if (cropInp) {
        const abbr = map[crop];
        cropInp.value = (abbr && abbr !== crop) ? abbr : (abbr || '');
    }
}

/** @deprecated 基本設定のチェックUIは廃止。拠点管理モーダル側を使用 */
function fillCpLocationClimateChecks() {
    // no-op（互換のため残置）
}

function getCheckedCpLocationClimates_() {
    return Array.from(document.querySelectorAll('#cpLocationClimateChecks input.cp-location-climate-cb:checked'))
        .map(el => String(el.value || '').trim())
        .filter(Boolean);
}

function showCpLocationClimateSaveResult(ok, message) {
    const el = document.getElementById('cpLocationClimateSaveStatus');
    if (el) {
        el.textContent = message;
        el.style.color = ok ? '#2e7d32' : '#c62828';
    }
    if (!ok) alert(message);
}

/** 拠点マスタへ産地を保存（共通） */
async function upsertCpLocationClimates_(location, climates, opts) {
    const options = opts || {};
    const detail = getLocationDetailByName(location) || {};
    const abbrEl = document.getElementById('cpLocationTagAbbr');
    const abbr = String(
        (options.tagAbbreviation != null ? options.tagAbbreviation : null)
        || (abbrEl && getCpVal('cpLocation') === location ? abbrEl.value : null)
        || detail.tagAbbreviation
        || ''
    ).trim();
    const existsInMaster = !!(detail && detail.name);
    const climatesArr = Array.isArray(climates) ? climates.slice() : [];
    if (existsInMaster) {
        await callGAS('manageMaster', {
            masterType: 'location',
            manageAction: 'edit',
            userName: getCpMasterUserName_(),
            value: {
                originalName: location,
                newData: {
                    name: location,
                    prefecture: options.prefecture != null ? options.prefecture : (detail.prefecture || ''),
                    city: options.city != null ? options.city : (detail.city || ''),
                    climates: climatesArr,
                    tagAbbreviation: abbr
                }
            }
        });
    } else {
        await callGAS('manageMaster', {
            masterType: 'location',
            manageAction: 'add',
            userName: getCpMasterUserName_(),
            value: {
                name: location,
                prefecture: options.prefecture != null ? options.prefecture : '',
                city: options.city != null ? options.city : '',
                climates: climatesArr,
                tagAbbreviation: abbr
            }
        });
    }
    if (!cpMasterData) cpMasterData = {};
    if (!Array.isArray(cpMasterData.locationDetails)) cpMasterData.locationDetails = [];
    if (!Array.isArray(cpMasterData.locations)) cpMasterData.locations = [];
    let d = cpMasterData.locationDetails.find(l => l && l.name === location);
    if (!d) {
        d = { name: location };
        cpMasterData.locationDetails.push(d);
    }
    d.climates = climatesArr.slice();
    d.climate = climatesArr.join(',');
    if (options.prefecture != null) d.prefecture = options.prefecture;
    if (options.city != null) d.city = options.city;
    if (abbr) d.tagAbbreviation = abbr;
    if (cpMasterData.locations.indexOf(location) === -1) {
        cpMasterData.locations.push(location);
    }
    persistCpMasterDataCache();
    const locSel = document.getElementById('cpLocation');
    if (locSel && !Array.from(locSel.options).some(o => o.value === location)) {
        const opt = document.createElement('option');
        opt.value = location;
        opt.textContent = location;
        const customOpt = Array.from(locSel.options).find(o => o.value === 'custom');
        if (customOpt) locSel.insertBefore(opt, customOpt);
        else locSel.appendChild(opt);
    }
    if (getCpVal('cpLocation') === location) {
        onCpLocationChange();
    } else {
        const allowed = getLocationClimates(getCpVal('cpLocation'));
        rebuildCpClimateOptions(allowed.length ? allowed : null, getCpVal('cpClimate'));
    }
    return climatesArr;
}

async function saveCpLocationClimates() {
    const location = getCpVal('cpLocation');
    if (!location) {
        alert('拠点を先に選んでください');
        return;
    }
    const climates = getCheckedCpLocationClimates_();
    if (!climates.length) {
        if (!confirm('産地が未選択です。この拠点の産地設定を空にして保存しますか？')) return;
    }
    const btn = document.getElementById('btnCpSaveLocationClimates');
    const prevBtnText = btn ? btn.textContent : '';
    if (btn) {
        btn.disabled = true;
        btn.textContent = '保存中…';
    }
    try {
        await upsertCpLocationClimates_(location, climates);
        showCpLocationClimateSaveResult(
            true,
            climates.length
                ? '✓ 拠点「' + location + '」の産地（' + climates.join('・') + '）を保存しました'
                : '✓ 拠点「' + location + '」の産地設定を空で保存しました'
        );
    } catch (e) {
        showCpLocationClimateSaveResult(false, (e && e.message) ? e.message : '拠点の産地設定の保存に失敗しました');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = prevBtnText || '産地を保存';
        }
    }
}

function getCpMasterUserName_() {
    return localStorage.getItem('passionMapUserName')
        || (typeof currentUser !== 'undefined' ? currentUser : '')
        || '';
}

function normalizeCpTagAbbr_(s) {
    let t = String(s || '').trim();
    try { t = t.normalize('NFKC'); } catch (e) { }
    return t.toLowerCase();
}

/** 作物・拠点を横断してタグ略称の重複を探す */
function findCpTagAbbreviationConflict_(code, options) {
    const opts = options || {};
    const raw = String(code || '').trim();
    const n = normalizeCpTagAbbr_(raw);
    if (!n) return null;
    const excludeCrop = String(opts.excludeCrop || '').trim();
    const excludeLoc = String(opts.excludeLocation || '').trim();
    const cropMap = (cpMasterData && cpMasterData.cropTagAbbreviations) || {};
    const cropNames = {};
    Object.keys(cropMap).forEach(name => { cropNames[name] = true; });
    Object.keys((cpMasterData && cpMasterData.crops) || {}).forEach(name => { cropNames[name] = true; });
    const cropKeys = Object.keys(cropNames);
    for (let i = 0; i < cropKeys.length; i++) {
        const name = cropKeys[i];
        if (excludeCrop && name === excludeCrop) continue;
        if (normalizeCpTagAbbr_(cropMap[name] || name) === n) {
            return { kind: '作物', name: name };
        }
    }
    const locs = (cpMasterData && cpMasterData.locationDetails) || [];
    for (let i = 0; i < locs.length; i++) {
        const loc = locs[i];
        if (!loc || !loc.name) continue;
        if (excludeLoc && loc.name === excludeLoc) continue;
        if (normalizeCpTagAbbr_(loc.tagAbbreviation || loc.name) === n) {
            return { kind: '拠点', name: loc.name };
        }
    }
    return null;
}

function showCpTagAbbrSaveResult(ok, message) {
    const el = document.getElementById('cpTagAbbrSaveStatus');
    if (el) {
        el.textContent = message;
        el.style.color = ok ? '#2e7d32' : '#c62828';
    }
    if (!ok) alert(message);
}

function persistCpMasterDataCache() {
    try {
        if (cpMasterData) localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
    } catch (e) { }
}

async function saveCpLocationTagAbbreviation() {
    const location = getCpVal('cpLocation');
    if (!location) {
        alert('拠点を先に選んでください');
        return;
    }
    const abbr = String((document.getElementById('cpLocationTagAbbr') || {}).value || '').trim();
    const conflict = findCpTagAbbreviationConflict_(abbr || location, { excludeLocation: location });
    if (conflict) {
        alert('タグ略称「' + (abbr || location) + '」は' + conflict.kind + '「' + conflict.name + '」で使われています。別の略称にしてください。');
        return;
    }
    const detail = getLocationDetailByName(location) || {};
    try {
        await callGAS('manageMaster', {
            masterType: 'location',
            manageAction: 'edit',
            userName: getCpMasterUserName_(),
            value: {
                originalName: location,
                newData: {
                    name: location,
                    prefecture: detail.prefecture || '',
                    city: detail.city || '',
                    climates: detail.climates || detail.climate || '',
                    tagAbbreviation: abbr
                }
            }
        });
        if (!cpMasterData) cpMasterData = {};
        if (!Array.isArray(cpMasterData.locationDetails)) cpMasterData.locationDetails = [];
        let d = cpMasterData.locationDetails.find(l => l && l.name === location);
        if (!d) {
            d = { name: location };
            cpMasterData.locationDetails.push(d);
        }
        d.tagAbbreviation = abbr;
        persistCpMasterDataCache();
        if (typeof assignCpPlanTags === 'function') assignCpPlanTags();
        showCpTagAbbrSaveResult(true, '✓ 拠点のタグ略称「' + (abbr || location) + '」をマスタに保存しました');
    } catch (e) {
        showCpTagAbbrSaveResult(false, (e && e.message) ? e.message : '拠点のタグ略称の保存に失敗しました');
    }
}

async function saveCpCropTagAbbreviation() {
    const crop = getCpVal('cpCrop');
    if (!crop) {
        alert('作物を先に選んでください');
        return;
    }
    const abbr = String((document.getElementById('cpCropTagAbbr') || {}).value || '').trim();
    const conflict = findCpTagAbbreviationConflict_(abbr || crop, { excludeCrop: crop });
    if (conflict) {
        alert('タグ略称「' + (abbr || crop) + '」は' + conflict.kind + '「' + conflict.name + '」で使われています。別の略称にしてください。');
        return;
    }
    try {
        await callGAS('manageMaster', {
            masterType: 'crop',
            manageAction: 'edit',
            userName: getCpMasterUserName_(),
            value: {
                originalName: crop,
                newData: { name: crop, tagAbbreviation: abbr }
            }
        });
        if (!cpMasterData) cpMasterData = {};
        if (!cpMasterData.cropTagAbbreviations) cpMasterData.cropTagAbbreviations = {};
        cpMasterData.cropTagAbbreviations[crop] = abbr || crop;
        persistCpMasterDataCache();
        if (typeof assignCpPlanTags === 'function') assignCpPlanTags();
        showCpTagAbbrSaveResult(true, '✓ 作物のタグ略称「' + (abbr || crop) + '」をマスタに保存しました');
    } catch (e) {
        showCpTagAbbrSaveResult(false, (e && e.message) ? e.message : '作物のタグ略称の保存に失敗しました');
    }
}
window.fillCpTagAbbreviationInputs = fillCpTagAbbreviationInputs;
window.fillCpLocationClimateChecks = fillCpLocationClimateChecks;
window.saveCpLocationClimates = saveCpLocationClimates;
window.saveCpLocationTagAbbreviation = saveCpLocationTagAbbreviation;
window.saveCpCropTagAbbreviation = saveCpCropTagAbbreviation;

// ===== 基本設定マスタ管理（拠点・作物・産地・圃場条件） =====
let cpBasicMasterKind_ = '';
let cpBasicMasterEditingLocation_ = '';

function getCpBasicMasterMeta_(kind) {
    const map = {
        location: {
            title: '拠点マスタ管理',
            hint: '拠点の追加・名称変更・削除と、各拠点の産地設定ができます。一覧の「産地」から割当を編集してください。',
            namePh: '拠点名',
            extra1Ph: '県（任意）',
            extra2Ph: '市（任意）',
            showExtra: true
        },
        crop: {
            title: '作物マスタ管理',
            hint: '作物の追加・名称変更・削除ができます。タグ略称は基本設定側でも保存できます。',
            namePh: '作物名',
            extra1Ph: 'タグ略称（任意）',
            extra2Ph: '',
            showExtra: 'crop'
        },
        climate: {
            title: '産地マスタ管理',
            hint: '産地候補の追加・名称変更・削除ができます。名称変更時は拠点マスタの産地設定もまとめて更新します。',
            namePh: '産地名',
            showExtra: false
        },
        condition: {
            title: '圃場条件マスタ管理',
            hint: '圃場条件（露地・ハウスなど）の追加・名称変更・削除ができます。',
            namePh: '圃場条件名',
            showExtra: false
        }
    };
    return map[kind] || { title: 'マスタ管理', hint: '', namePh: '名称', showExtra: false };
}

function setCpBasicMasterStatus_(ok, message) {
    const el = document.getElementById('cpBasicMasterStatus');
    if (!el) return;
    el.textContent = message || '';
    el.style.color = ok ? '#2e7d32' : '#c62828';
}

function renderCpClimateCheckboxes_(wrapId, selectedList, className) {
    const wrap = document.getElementById(wrapId);
    if (!wrap) return;
    const selected = new Set((selectedList || []).map(c => String(c || '').trim()).filter(Boolean));
    const opts = getCpAllClimateOptions_();
    const cls = className || 'cp-bm-climate-cb';
    if (!opts.length) {
        wrap.innerHTML = '<span style="font-size:11px; color:#999;">産地候補がありません。「産地」管理から追加してください</span>';
        return;
    }
    wrap.innerHTML = opts.map(c => {
        const checked = selected.has(c) ? ' checked' : '';
        return `<label style="font-size:11px; display:inline-flex; align-items:center; gap:3px; cursor:pointer; white-space:nowrap; color:#333;">` +
            `<input type="checkbox" class="${cls}" value="${escapeCpHtmlAttr(c)}"${checked}>${escapeCpHtmlAttr(c)}</label>`;
    }).join('');
}

function getCheckedClimatesByClass_(className) {
    return Array.from(document.querySelectorAll('input.' + className + ':checked'))
        .map(el => String(el.value || '').trim())
        .filter(Boolean);
}

function syncCpBasicMasterLocationClimateUi_(kind) {
    const addWrap = document.getElementById('cpBasicMasterClimateAddWrap');
    const editPanel = document.getElementById('cpBasicMasterLocClimatePanel');
    if (kind === 'location') {
        if (addWrap) addWrap.style.display = '';
        renderCpClimateCheckboxes_('cpBasicMasterClimateAddChecks', [], 'cp-bm-climate-add-cb');
    } else if (addWrap) {
        addWrap.style.display = 'none';
    }
    if (editPanel) editPanel.style.display = 'none';
    cpBasicMasterEditingLocation_ = '';
}

function getCpBasicMasterItemNames_(kind) {
    if (kind === 'location') {
        const fromDetails = ((cpMasterData && cpMasterData.locationDetails) || []).map(l => l && l.name).filter(Boolean);
        const fromList = (cpMasterData && cpMasterData.locations) || [];
        return Array.from(new Set([...fromDetails, ...fromList])).filter(Boolean).sort((a, b) => String(a).localeCompare(String(b), 'ja'));
    }
    if (kind === 'crop') {
        const masterCrops = Object.keys((cpMasterData && cpMasterData.crops) || {});
        const custom = getCustomCropsList();
        return Array.from(new Set([...DEFAULT_CP_CROPS, ...masterCrops, ...custom]))
            .filter(c => c && !isCropHidden(c))
            .sort((a, b) => String(a).localeCompare(String(b), 'ja'));
    }
    if (kind === 'climate') {
        return getCpAllClimateOptions_().slice().sort((a, b) => String(a).localeCompare(String(b), 'ja'));
    }
    if (kind === 'condition') {
        let list = (cpMasterData && Array.isArray(cpMasterData.conditions) && cpMasterData.conditions.length)
            ? cpMasterData.conditions.slice()
            : ['露地', 'ハウス'];
        return list.map(c => String(c || '').trim()).filter(Boolean)
            .sort((a, b) => String(a).localeCompare(String(b), 'ja'));
    }
    return [];
}

function renderCpBasicMasterList_() {
    const listEl = document.getElementById('cpBasicMasterList');
    if (!listEl) return;
    const kind = cpBasicMasterKind_;
    const names = getCpBasicMasterItemNames_(kind);
    if (!names.length) {
        listEl.innerHTML = '<div style="color:#999; font-size:12px; text-align:center; padding:16px;">登録がありません</div>';
        return;
    }
    listEl.innerHTML = names.map(name => {
        const safe = escapeCpHtmlAttr(name);
        const safeJs = String(name).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        if (kind === 'location') {
            const climates = getLocationClimates(name);
            const climateLabel = climates.length
                ? climates.map(c => escapeCpHtmlAttr(c)).join('・')
                : '未設定';
            const climateColor = climates.length ? '#2e7d32' : '#e65100';
            return `<div style="padding:8px; background:#fff; border:1px solid #eee; border-radius:6px; margin-bottom:6px;">` +
                `<div style="display:flex; align-items:flex-start; gap:6px;">` +
                `<div style="flex:1; min-width:0;">` +
                `<div style="font-size:13px; color:#333; font-weight:bold; word-break:break-all;">${safe}</div>` +
                `<div style="font-size:11px; color:${climateColor}; margin-top:2px;">産地: ${climateLabel}</div>` +
                `</div>` +
                `<button type="button" onclick="editCpLocationClimatesInManager('${safeJs}')" style="padding:3px 8px; font-size:11px; border:1px solid #81C784; background:#E8F5E9; color:#2e7d32; border-radius:4px; cursor:pointer;">産地</button>` +
                `<button type="button" onclick="editCpBasicMasterItem('${safeJs}')" style="padding:3px 8px; font-size:11px; border:1px solid #90CAF9; background:#E3F2FD; color:#1565C0; border-radius:4px; cursor:pointer;">名称</button>` +
                `<button type="button" onclick="deleteCpBasicMasterItem('${safeJs}')" style="padding:3px 8px; font-size:11px; border:1px solid #EF9A9A; background:#FFEBEE; color:#C62828; border-radius:4px; cursor:pointer;">削除</button>` +
                `</div></div>`;
        }
        return `<div style="display:flex; align-items:center; gap:6px; padding:6px 8px; background:#fff; border:1px solid #eee; border-radius:6px; margin-bottom:6px;">` +
            `<span style="flex:1; min-width:0; font-size:13px; color:#333; word-break:break-all;">${safe}</span>` +
            `<button type="button" onclick="editCpBasicMasterItem('${safeJs}')" style="padding:3px 8px; font-size:11px; border:1px solid #90CAF9; background:#E3F2FD; color:#1565C0; border-radius:4px; cursor:pointer;">編集</button>` +
            `<button type="button" onclick="deleteCpBasicMasterItem('${safeJs}')" style="padding:3px 8px; font-size:11px; border:1px solid #EF9A9A; background:#FFEBEE; color:#C62828; border-radius:4px; cursor:pointer;">削除</button>` +
            `</div>`;
    }).join('');
}

function openCpBasicMasterManager(kind) {
    if (!['location', 'crop', 'climate', 'condition'].includes(kind)) return;
    cpBasicMasterKind_ = kind;
    const meta = getCpBasicMasterMeta_(kind);
    const modal = document.getElementById('cpBasicMasterModal');
    const title = document.getElementById('cpBasicMasterTitle');
    const hint = document.getElementById('cpBasicMasterHint');
    const nameInp = document.getElementById('cpBasicMasterNewName');
    const ex1 = document.getElementById('cpBasicMasterExtra1');
    const ex2 = document.getElementById('cpBasicMasterExtra2');
    if (title) title.textContent = meta.title;
    if (hint) hint.textContent = meta.hint;
    if (nameInp) {
        nameInp.value = '';
        nameInp.placeholder = meta.namePh || '名称';
    }
    if (ex1) {
        if (meta.showExtra === true || meta.showExtra === 'crop') {
            ex1.style.display = '';
            ex1.placeholder = meta.extra1Ph || '';
            ex1.value = '';
        } else {
            ex1.style.display = 'none';
            ex1.value = '';
        }
    }
    if (ex2) {
        if (meta.showExtra === true) {
            ex2.style.display = '';
            ex2.placeholder = meta.extra2Ph || '';
            ex2.value = '';
        } else {
            ex2.style.display = 'none';
            ex2.value = '';
        }
    }
    syncCpBasicMasterLocationClimateUi_(kind);
    setCpBasicMasterStatus_(true, '');
    renderCpBasicMasterList_();
    if (modal) {
        modal.style.display = 'flex';
    }
}

function closeCpBasicMasterManager() {
    const modal = document.getElementById('cpBasicMasterModal');
    if (modal) modal.style.display = 'none';
    cpBasicMasterKind_ = '';
    cpBasicMasterEditingLocation_ = '';
    const editPanel = document.getElementById('cpBasicMasterLocClimatePanel');
    if (editPanel) editPanel.style.display = 'none';
}

function editCpLocationClimatesInManager(locationName) {
    const name = String(locationName || '').trim();
    if (!name) return;
    cpBasicMasterEditingLocation_ = name;
    const panel = document.getElementById('cpBasicMasterLocClimatePanel');
    const nameEl = document.getElementById('cpBasicMasterLocClimateName');
    if (nameEl) nameEl.textContent = name;
    renderCpClimateCheckboxes_('cpBasicMasterLocClimateChecks', getLocationClimates(name), 'cp-bm-climate-edit-cb');
    if (panel) panel.style.display = '';
    setCpBasicMasterStatus_(true, '産地を選んで「産地を保存」を押してください');
}

function cancelCpLocationClimateEditInManager() {
    cpBasicMasterEditingLocation_ = '';
    const panel = document.getElementById('cpBasicMasterLocClimatePanel');
    if (panel) panel.style.display = 'none';
    setCpBasicMasterStatus_(true, '');
}

async function saveCpLocationClimateEditInManager() {
    const location = String(cpBasicMasterEditingLocation_ || '').trim();
    if (!location) {
        setCpBasicMasterStatus_(false, '編集対象の拠点がありません');
        return;
    }
    const climates = getCheckedClimatesByClass_('cp-bm-climate-edit-cb');
    if (!climates.length) {
        if (!confirm('産地が未選択です。この拠点の産地設定を空にして保存しますか？')) return;
    }
    const btn = document.getElementById('cpBasicMasterLocClimateSaveBtn');
    if (btn) btn.disabled = true;
    setCpBasicMasterStatus_(true, '保存中…');
    try {
        await upsertCpLocationClimates_(location, climates);
        cancelCpLocationClimateEditInManager();
        renderCpBasicMasterList_();
        setCpBasicMasterStatus_(
            true,
            climates.length
                ? '✓ 「' + location + '」の産地（' + climates.join('・') + '）を保存しました'
                : '✓ 「' + location + '」の産地設定を空で保存しました'
        );
    } catch (e) {
        setCpBasicMasterStatus_(false, (e && e.message) ? e.message : '産地の保存に失敗しました');
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function refreshCpMasterAfterBasicEdit_() {
    try {
        const data = await callGAS('getCultivationMaster');
        if (data && !data.error) {
            cpMasterData = data;
            persistCpMasterDataCache();
            applyCultivationMasterData();
            return;
        }
    } catch (e) { }
    applyCultivationMasterData();
}

/** 産地マスタ変更をローカル反映（重い getCultivationMaster を避ける） */
function patchCpClimateMasterLocal_(list, opts) {
    if (!cpMasterData) cpMasterData = {};
    if (Array.isArray(list)) cpMasterData.climates = list.slice();
    const renameFrom = opts && opts.renameFrom;
    const renameTo = opts && opts.renameTo;
    const removeName = opts && opts.removeName;
    const details = cpMasterData.locationDetails || [];
    details.forEach(d => {
        if (!d) return;
        let climates = getLocationClimates(d);
        if (renameFrom && renameTo) {
            climates = climates
                .map(c => (c === renameFrom ? renameTo : c))
                .filter((c, idx, arr) => c && arr.indexOf(c) === idx);
        }
        if (removeName) climates = climates.filter(c => c !== removeName);
        d.climates = climates;
        d.climate = climates.join(',');
    });
    persistCpMasterDataCache();
    const loc = getCpVal('cpLocation');
    const allowed = getLocationClimates(loc);
    rebuildCpClimateOptions(allowed.length ? allowed : null, getCpVal('cpClimate'));
    if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
}

function patchCpConditionMasterLocal_(list) {
    if (!cpMasterData) cpMasterData = {};
    if (Array.isArray(list)) cpMasterData.conditions = list.slice();
    persistCpMasterDataCache();
    populateCpFieldConditionSelect();
    if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
}

async function submitCpBasicMasterAdd() {
    const kind = cpBasicMasterKind_;
    const name = String((document.getElementById('cpBasicMasterNewName') || {}).value || '').trim();
    if (!name) {
        setCpBasicMasterStatus_(false, '名称を入力してください');
        return;
    }
    const ex1 = String((document.getElementById('cpBasicMasterExtra1') || {}).value || '').trim();
    const ex2 = String((document.getElementById('cpBasicMasterExtra2') || {}).value || '').trim();
    const btn = document.getElementById('cpBasicMasterAddBtn');
    if (btn) btn.disabled = true;
    setCpBasicMasterStatus_(true, '追加中…');
    try {
        if (kind === 'location') {
            const climates = getCheckedClimatesByClass_('cp-bm-climate-add-cb');
            await callGAS('manageMaster', {
                masterType: 'location',
                manageAction: 'add',
                userName: getCpMasterUserName_(),
                value: { name: name, prefecture: ex1, city: ex2, climates: climates, tagAbbreviation: '' }
            });
            if (!cpMasterData) cpMasterData = {};
            if (!Array.isArray(cpMasterData.locationDetails)) cpMasterData.locationDetails = [];
            if (!Array.isArray(cpMasterData.locations)) cpMasterData.locations = [];
            cpMasterData.locationDetails.push({
                name: name,
                prefecture: ex1,
                city: ex2,
                climates: climates.slice(),
                climate: climates.join(','),
                tagAbbreviation: ''
            });
            if (cpMasterData.locations.indexOf(name) < 0) cpMasterData.locations.push(name);
            persistCpMasterDataCache();
            const locSel = document.getElementById('cpLocation');
            if (locSel && !Array.from(locSel.options).some(o => o.value === name)) {
                const opt = document.createElement('option');
                opt.value = name;
                opt.textContent = name;
                locSel.appendChild(opt);
            }
            renderCpClimateCheckboxes_('cpBasicMasterClimateAddChecks', [], 'cp-bm-climate-add-cb');
            // 拠点はローカル反映で十分（フル再取得はしない）
            if (typeof applyCultivationMasterData === 'function' && cpMasterData.crops) {
                const prevLoc = getCpVal('cpLocation');
                populateSelect('cpLocation', cpMasterData.locations || [], []);
                if (prevLoc) setChoiceValue('cpLocation', prevLoc, false);
            }
        } else if (kind === 'crop') {
            await callGAS('manageMaster', {
                masterType: 'crop',
                manageAction: 'add',
                userName: getCpMasterUserName_(),
                value: { name: name, density: 0, tagAbbreviation: ex1 }
            });
            try {
                let custom = getCustomCropsList();
                if (custom.indexOf(name) < 0) {
                    custom.push(name);
                    localStorage.setItem('customCrops', JSON.stringify(custom));
                }
            } catch (e) { }
            await refreshCpMasterAfterBasicEdit_();
        } else if (kind === 'climate') {
            const list = await callGAS('addClimateMaster', { climateName: name });
            patchCpClimateMasterLocal_(Array.isArray(list) ? list : (getCpAllClimateOptions_().concat([name])));
        } else if (kind === 'condition') {
            const list = await callGAS('addFieldCondition', { conditionName: name });
            patchCpConditionMasterLocal_(Array.isArray(list) ? list : null);
        }
        const nameInp = document.getElementById('cpBasicMasterNewName');
        if (nameInp) nameInp.value = '';
        if (document.getElementById('cpBasicMasterExtra1')) document.getElementById('cpBasicMasterExtra1').value = '';
        if (document.getElementById('cpBasicMasterExtra2')) document.getElementById('cpBasicMasterExtra2').value = '';
        renderCpBasicMasterList_();
        setCpBasicMasterStatus_(true, '✓ 「' + name + '」を追加しました');
    } catch (e) {
        setCpBasicMasterStatus_(false, (e && e.message) ? e.message : '追加に失敗しました');
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function editCpBasicMasterItem(oldName) {
    const kind = cpBasicMasterKind_;
    const name0 = String(oldName || '').trim();
    if (!name0) return;
    const newName = prompt('新しい名称', name0);
    if (newName == null) return;
    const trimmed = String(newName).trim();
    if (!trimmed) {
        alert('名称を入力してください');
        return;
    }
    if (trimmed === name0) return;
    setCpBasicMasterStatus_(true, '更新中…');
    try {
        if (kind === 'location') {
            const detail = getLocationDetailByName(name0) || {};
            await callGAS('manageMaster', {
                masterType: 'location',
                manageAction: 'edit',
                userName: getCpMasterUserName_(),
                value: {
                    originalName: name0,
                    newData: {
                        name: trimmed,
                        prefecture: detail.prefecture || '',
                        city: detail.city || '',
                        climates: detail.climates || detail.climate || '',
                        tagAbbreviation: detail.tagAbbreviation || ''
                    }
                }
            });
            if (getCpVal('cpLocation') === name0) setChoiceValue('cpLocation', trimmed, false);
            await refreshCpMasterAfterBasicEdit_();
        } else if (kind === 'crop') {
            await callGAS('manageMaster', {
                masterType: 'crop',
                manageAction: 'edit',
                userName: getCpMasterUserName_(),
                value: {
                    originalName: name0,
                    newData: { name: trimmed }
                }
            });
            try {
                let custom = getCustomCropsList().map(c => c === name0 ? trimmed : c);
                if (custom.indexOf(trimmed) < 0) custom.push(trimmed);
                localStorage.setItem('customCrops', JSON.stringify(custom));
            } catch (e) { }
            const renamingActive = getCpVal('cpCrop') === name0;
            renameCpNormalCrop_(name0, trimmed);
            if (renamingActive) setChoiceValue('cpCrop', trimmed, false);
            await refreshCpMasterAfterBasicEdit_();
        } else if (kind === 'climate') {
            const list = await callGAS('editClimateMaster', { oldClimateName: name0, newClimateName: trimmed });
            if (getCpVal('cpClimate') === name0) setChoiceValue('cpClimate', trimmed, false);
            patchCpClimateMasterLocal_(Array.isArray(list) ? list : null, { renameFrom: name0, renameTo: trimmed });
        } else if (kind === 'condition') {
            const list = await callGAS('editFieldCondition', { oldConditionName: name0, newConditionName: trimmed });
            if (getCpVal('cpFieldCondition') === name0) setChoiceValue('cpFieldCondition', trimmed, false);
            patchCpConditionMasterLocal_(Array.isArray(list) ? list : null);
        }
        renderCpBasicMasterList_();
        setCpBasicMasterStatus_(true, '✓ 「' + name0 + '」→「' + trimmed + '」に更新しました');
    } catch (e) {
        setCpBasicMasterStatus_(false, (e && e.message) ? e.message : '更新に失敗しました');
    }
}

async function deleteCpBasicMasterItem(name) {
    const kind = cpBasicMasterKind_;
    const target = String(name || '').trim();
    if (!target) return;
    const label = kind === 'location' ? '拠点' : kind === 'crop' ? '作物' : kind === 'climate' ? '産地' : '圃場条件';
    if (!confirm(label + '「' + target + '」を削除しますか？')) return;
    setCpBasicMasterStatus_(true, '削除中…');
    try {
        if (kind === 'location') {
            await callGAS('manageMaster', {
                masterType: 'location',
                manageAction: 'delete',
                userName: getCpMasterUserName_(),
                value: { name: target }
            });
            if (getCpVal('cpLocation') === target) setChoiceValue('cpLocation', '', false);
            await refreshCpMasterAfterBasicEdit_();
        } else if (kind === 'crop') {
            await callGAS('manageMaster', {
                masterType: 'crop',
                manageAction: 'delete',
                userName: getCpMasterUserName_(),
                value: { name: target }
            });
            try {
                const custom = getCustomCropsList().filter(c => c !== target);
                localStorage.setItem('customCrops', JSON.stringify(custom));
            } catch (e) { }
            if (typeof removeCropFromChoices === 'function') {
                try { removeCropFromChoices(target); } catch (e) { }
            }
            if (getCpVal('cpCrop') === target) setChoiceValue('cpCrop', '', false);
            await refreshCpMasterAfterBasicEdit_();
        } else if (kind === 'climate') {
            const list = await callGAS('deleteClimateMaster', { climateName: target });
            if (getCpVal('cpClimate') === target) setChoiceValue('cpClimate', '', false);
            patchCpClimateMasterLocal_(Array.isArray(list) ? list : null, { removeName: target });
        } else if (kind === 'condition') {
            const list = await callGAS('deleteFieldCondition', { conditionName: target });
            if (getCpVal('cpFieldCondition') === target) {
                setChoiceValue('cpFieldCondition', '露地', false);
            }
            patchCpConditionMasterLocal_(Array.isArray(list) ? list : null);
        }
        renderCpBasicMasterList_();
        setCpBasicMasterStatus_(true, '✓ 「' + target + '」を削除しました');
    } catch (e) {
        setCpBasicMasterStatus_(false, (e && e.message) ? e.message : '削除に失敗しました');
    }
}

window.openCpBasicMasterManager = openCpBasicMasterManager;
window.closeCpBasicMasterManager = closeCpBasicMasterManager;
window.submitCpBasicMasterAdd = submitCpBasicMasterAdd;
window.editCpBasicMasterItem = editCpBasicMasterItem;
window.deleteCpBasicMasterItem = deleteCpBasicMasterItem;
window.editCpLocationClimatesInManager = editCpLocationClimatesInManager;
window.cancelCpLocationClimateEditInManager = cancelCpLocationClimateEditInManager;
window.saveCpLocationClimateEditInManager = saveCpLocationClimateEditInManager;

let _cpMasterFetchPromise = null;
let _cpMasterFetchPaused = false;

async function fetchCultivationMaster() {
    if (_cpMasterFetchPaused) return cpMasterData;
    if (_cpMasterFetchPromise) return _cpMasterFetchPromise;
    _cpMasterFetchPromise = (async () => {
        try {
            const cachedStr = localStorage.getItem('cpMasterDataCache');
            if (cachedStr) {
                try {
                    let cachedData = JSON.parse(cachedStr);
                    if (cachedData && cachedData.locations && cachedData.locations.length > 0) {
                        cpMasterData = cachedData;
                        applyCultivationMasterData();
                    }
                } catch (e) { }
            }

            const data = await callGAS('getCultivationMaster');
            if (data && data.crops) {
                cpMasterData = data;
                localStorage.setItem('cpMasterDataCache', JSON.stringify(data));
                applyCultivationMasterData();
            }
        } catch (e) {
            if (e && (e.name === 'AbortError' || String(e.message || '') === 'cancelled')) return;
            console.error("マスタ取得エラー", e);
        }
    })().finally(() => {
        _cpMasterFetchPromise = null;
    });
    return _cpMasterFetchPromise;
}

function getVarietyOptionsForCrop(crop) {
    let opts = [];
    if (cpMasterData && cpMasterData.crops && cpMasterData.crops[crop]) {
        opts = cpMasterData.crops[crop].slice();
    }
    getCustomVarietiesForCrop(crop).forEach(v => {
        if (v && !opts.includes(v)) opts.push(v);
    });

    const presetNames = new Set();
    if (cpMasterData && cpMasterData.presets && Array.isArray(cpMasterData.presets[crop])) {
        cpMasterData.presets[crop].forEach(p => {
            const n = String(p && p.name || '').trim();
            if (n) presetNames.add(n);
        });
    }
    if (presetNames.size) {
        opts = opts.filter(v => !presetNames.has(String(v || '').trim()));
    }

    const locationClimates = getLocationClimates(getCpVal('cpLocation'));
    const selectedClimate = document.getElementById('cpClimate') ? document.getElementById('cpClimate').value : '';
    if (opts.length && cpMasterData && cpMasterData.croptypesDB && (locationClimates.length || selectedClimate)) {
        const matched = opts.filter(variety => {
            return cpMasterData.croptypesDB.some(db =>
                db.crop === crop &&
                db.variety === variety &&
                isCroptypeClimateMatch(db.climate, selectedClimate, locationClimates)
            );
        });
        if (matched.length) opts = matched;
    }

    opts = opts.filter(v => !isVarietyHidden(crop, v));
    // あいうえお順（カード内セレクト・クイック選択・品種一覧で共通）
    opts.sort((a, b) => String(a || '').localeCompare(String(b || ''), 'ja'));
    return opts;
}

function escapeCpHtmlAttr(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function buildCpVarietySelectHtml(plan) {
    const crop = plan.crop || '';
    const cur = String(plan.variety || '');
    let opts = getVarietyOptionsForCrop(crop);
    if (cur && !opts.map(String).includes(cur)) {
        opts = opts.concat([cur]).sort((a, b) => String(a || '').localeCompare(String(b || ''), 'ja'));
    }
    const placeholder = `<option value=""${cur ? '' : ' selected'}>品種を選択…</option>`;
    const optionsHtml = opts.map(v => {
        const esc = escapeCpHtmlAttr(v);
        const sel = String(v) === cur ? ' selected' : '';
        let prefix = '';
        if (window.PassionMapAlerts && typeof window.PassionMapAlerts.getVarietyAlerts === 'function') {
            const va = window.PassionMapAlerts.getVarietyAlerts(crop, v);
            if (va.length) {
                prefix = window.PassionMapAlerts.getMaxSeverity(va) === 'high' ? '🚨 ' : '⚠️ ';
            }
        }
        return `<option value="${esc}"${sel}>${prefix}${esc}</option>`;
    }).join('');
    return `<div style="display:flex; align-items:center; gap:3px; min-width:0;">
      <select id="varietySelect_${plan.id}" title="品種を変更" onchange="changeCpPlanVariety('${plan.id}', this.value)" style="display:block; flex:1; min-width:0; height:18px; font-size:11px; padding:0 2px; border:1px solid #90CAF9; border-radius:3px; color:#0d47a1; background:#fff; font-weight:bold; box-sizing:border-box;">${placeholder}${optionsHtml}<option value="__custom__">＋手入力…</option></select>
      <span id="varietyOrdinal_${plan.id}" class="cp-variety-ordinal" style="flex-shrink:0; min-width:1.8em; height:18px; line-height:18px; text-align:center; font-size:10px; font-weight:bold; color:#1565C0; background:#BBDEFB; border-radius:9px; padding:0 5px; box-sizing:border-box;"></span>
    </div>`;
}

let cpShowVarietyGroupDividers = true;

/** 同一品種を上から番号付け（表示は 1, 2, 3…） */
function refreshCpVarietyOrdinals() {
    if (Array.isArray(cpPlans)) {
        const counts = {};
        const indexes = {};
        cpPlans.forEach(plan => {
            if (!plan || !plan.id) return;
            const name = String(plan.variety || '').trim();
            if (!name) {
                indexes[plan.id] = { n: 0, total: 0, name: '' };
                return;
            }
            const key = String(plan.crop || '') + '\t' + name;
            counts[key] = (counts[key] || 0) + 1;
            indexes[plan.id] = { n: counts[key], total: 0, name: name, key: key };
        });
        cpPlans.forEach(plan => {
            if (!plan || !plan.id) return;
            const info = indexes[plan.id];
            if (!info) return;
            if (info.key) info.total = counts[info.key] || 0;
            const el = document.getElementById('varietyOrdinal_' + plan.id);
            if (!el) return;
            if (!info.name || info.total < 1) {
                el.textContent = '';
                el.style.display = 'none';
                el.title = '';
                return;
            }
            el.style.display = 'inline-block';
            el.textContent = String(info.n);
            el.title = info.name + '：上から' + info.n + '番目';
        });
    }
    if (typeof assignCpPlanTags === 'function') assignCpPlanTags({ silent: true });
    if (typeof refreshCpVarietyGroupDividers === 'function') refreshCpVarietyGroupDividers();
}

/** 同一品種の連続区間に仕切りを付ける（定植／収穫早い順のときだけ非表示） */
function refreshCpVarietyGroupDividers() {
    const leftBody = document.getElementById('cpLeftBody');
    const tbody = document.getElementById('cpTableBody');
    if (!leftBody || !Array.isArray(cpPlans)) return;

    const clearGroupClass = (el) => {
        if (!el) return;
        el.classList.remove('cp-var-group', 'cp-var-group-first', 'cp-var-group-mid', 'cp-var-group-last');
    };
    leftBody.querySelectorAll('.cp-var-group-label').forEach(el => el.remove());
    leftBody.querySelectorAll('.cp-var-group, .cp-var-group-first, .cp-var-group-mid, .cp-var-group-last').forEach(clearGroupClass);
    if (tbody) {
        tbody.querySelectorAll('.cp-var-group, .cp-var-group-first, .cp-var-group-mid, .cp-var-group-last').forEach(clearGroupClass);
    }

    if (!cpShowVarietyGroupDividers) {
        if (typeof scheduleSyncAllRowHeights === 'function') scheduleSyncAllRowHeights(30);
        else if (typeof syncAllRowHeights === 'function') setTimeout(() => { syncAllRowHeights(); }, 30);
        return;
    }

    const rows = [];
    cpPlans.forEach(plan => {
        if (!plan || !plan.id) return;
        const wrap = document.getElementById('cpLeftCardWrap_' + plan.id);
        const tr = tbody ? tbody.querySelector('tr[data-plan-id="' + plan.id + '"]') : null;
        if (!wrap && !tr) return;
        const name = String(plan.variety || '').trim();
        const key = name ? (String(plan.crop || '') + '\t' + name) : '';
        rows.push({ wrap: wrap, tr: tr, name: name, key: key, crop: String(plan.crop || '').trim() });
    });

    const markGroup = (el, isFirst, isLast) => {
        if (!el) return;
        el.classList.add('cp-var-group');
        if (isFirst) el.classList.add('cp-var-group-first');
        if (isLast) el.classList.add('cp-var-group-last');
        if (!isFirst && !isLast) el.classList.add('cp-var-group-mid');
    };

    let i = 0;
    while (i < rows.length) {
        const cur = rows[i];
        if (!cur.key) {
            i += 1;
            continue;
        }
        let j = i;
        while (j + 1 < rows.length && rows[j + 1].key === cur.key) j += 1;
        for (let k = i; k <= j; k++) {
            const isFirst = k === i;
            const isLast = k === j;
            markGroup(rows[k].wrap, isFirst, isLast);
            markGroup(rows[k].tr, isFirst, isLast);
        }
        if (rows[i].wrap) {
            const label = document.createElement('div');
            label.className = 'cp-var-group-label';
            const count = j - i + 1;
            const nameSpan = document.createElement('span');
            nameSpan.className = 'cp-var-group-name';
            nameSpan.textContent = cur.name;
            label.appendChild(nameSpan);
            const iconsHtml = buildDiseaseResistanceIconsHtml(cur.crop, cur.name);
            if (iconsHtml) {
                const resistSpan = document.createElement('span');
                resistSpan.className = 'cp-var-group-resist';
                resistSpan.innerHTML = iconsHtml;
                label.appendChild(resistSpan);
            }
            label.title = cur.name + '（' + count + '枚）' + (iconsHtml ? ' — 耐病性あり' : '');
            rows[i].wrap.insertBefore(label, rows[i].wrap.firstChild);
        }
        i = j + 1;
    }
    if (typeof scheduleSyncAllRowHeights === 'function') {
        scheduleSyncAllRowHeights(30);
    } else if (typeof syncAllRowHeights === 'function') {
        setTimeout(() => { syncAllRowHeights(); }, 30);
    }
}
window.refreshCpVarietyOrdinals = refreshCpVarietyOrdinals;
window.refreshCpVarietyGroupDividers = refreshCpVarietyGroupDividers;

const CP_AREA_CANDIDATES_KEY = 'cpAreaSelectCandidates';
const CP_TRAYS_CANDIDATES_KEY = 'cpTraysSelectCandidates';
const CP_QTY_SELECT_MAX = 1000;
let _cpIntOptions1to1000Cache = null;
let _cpAreaDefaultOptionsCache = null;

function getCpIntOptions1to1000() {
    if (!_cpIntOptions1to1000Cache) {
        const list = new Array(CP_QTY_SELECT_MAX);
        for (let i = 1; i <= CP_QTY_SELECT_MAX; i++) list[i - 1] = i;
        _cpIntOptions1to1000Cache = list;
    }
    return _cpIntOptions1to1000Cache;
}

/** 面積: 0.1〜0.9（0.1刻み）＋ 1〜1000（1刻み） */
function getCpAreaDefaultOptions() {
    if (!_cpAreaDefaultOptionsCache) {
        const list = [];
        for (let tenths = 1; tenths <= 9; tenths++) list.push(tenths / 10);
        getCpIntOptions1to1000().forEach(v => list.push(v));
        _cpAreaDefaultOptionsCache = list;
    }
    return _cpAreaDefaultOptionsCache;
}

function loadCpNumericCandidates(key) {
    try {
        const raw = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(raw) ? raw : [];
    } catch (e) {
        return [];
    }
}

function rememberCpNumericCandidate(key, value) {
    const num = Number(value);
    if (!isFinite(num) || num <= 0) return;
    // 1〜1000の整数は既定候補にあるので記憶不要
    if (Number.isInteger(num) && num >= 1 && num <= CP_QTY_SELECT_MAX) return;
    const list = loadCpNumericCandidates(key);
    const exists = list.some(v => Number(v) === num);
    if (!exists) {
        list.push(num);
        list.sort((a, b) => Number(a) - Number(b));
        localStorage.setItem(key, JSON.stringify(list.slice(-40)));
    }
}

function normalizeCpSelectNumber(value, decimals) {
    const num = Number(value);
    if (!isFinite(num) || num < 0) return null;
    if (decimals === 0) return Math.round(num);
    const factor = Math.pow(10, decimals);
    return Math.round(num * factor) / factor;
}

function mergeCpSelectOptions(baseOptions, extras, decimals) {
    const seen = new Set();
    const merged = [];
    const push = (v) => {
        const n = normalizeCpSelectNumber(v, decimals);
        if (n == null || n <= 0) return;
        const key = String(n);
        if (seen.has(key)) return;
        seen.add(key);
        merged.push(n);
    };
    (baseOptions || []).forEach(push);
    (extras || []).forEach(push);
    // base が 1..1000 の整列済みなら、追加分だけ後ろで再ソートが必要
    if (extras && extras.length) merged.sort((a, b) => a - b);
    return merged;
}

function getCpAreaSelectOptions(currentVal) {
    const extras = [];
    if (cpMasterData && Array.isArray(cpMasterData.areas)) {
        cpMasterData.areas.forEach(v => extras.push(v));
    }
    loadCpNumericCandidates(CP_AREA_CANDIDATES_KEY).forEach(v => extras.push(v));
    if (Array.isArray(cpPlans)) {
        cpPlans.forEach(p => { if (p && p.areaA != null) extras.push(p.areaA); });
    }
    if (currentVal != null && currentVal !== '') extras.push(currentVal);
    return mergeCpSelectOptions(getCpAreaDefaultOptions(), extras, 1);
}

function getCpTraysSelectOptions(currentVal) {
    const extras = [];
    loadCpNumericCandidates(CP_TRAYS_CANDIDATES_KEY).forEach(v => extras.push(v));
    if (Array.isArray(cpPlans)) {
        cpPlans.forEach(p => { if (p && p.trays != null) extras.push(p.trays); });
    }
    if (currentVal != null && currentVal !== '') extras.push(currentVal);
    return mergeCpSelectOptions(getCpIntOptions1to1000(), extras, 0);
}

/** 面積・枚数プルダウン: 5おきに帯色、10の倍数は強調（探しやすくする） */
function styleForCpNumericOption_(num) {
    const n = Number(num);
    if (!isFinite(n) || n <= 0) return '';
    const base = Math.floor(n + 1e-9);
    if (base <= 0) return '';
    const isTen = (base % 10 === 0);
    const isFive = (base % 5 === 0);
    const band = Math.floor((base - 1) / 5) % 2; // 1-5 / 6-10 / ...
    let bg = band === 0 ? '#ffffff' : '#E3F2FD';
    let color = '#333';
    let weight = 'normal';
    if (isTen) {
        bg = '#FFE0B2';
        color = '#E65100';
        weight = 'bold';
    } else if (isFive) {
        bg = band === 0 ? '#FFF8E1' : '#BBDEFB';
        color = '#1565C0';
        weight = 'bold';
    }
    return ` style="background:${bg};color:${color};font-weight:${weight};"`;
}

function buildCpNumericSelectOptionsHtml(options, selectedVal) {
    const selected = (selectedVal === '' || selectedVal == null || selectedVal === undefined)
        ? null
        : Number(selectedVal);
    let html = '<option value="">-</option>';
    (options || []).forEach(v => {
        const num = Number(v);
        const sel = (selected != null && isFinite(selected) && num === selected) ? ' selected' : '';
        html += `<option value="${num}"${sel}${styleForCpNumericOption_(num)}>${num}</option>`;
    });
    html += '<option value="__custom__">手入力…</option>';
    return html;
}

function buildCpAreaSelectHtml(plan, disabled) {
    const opts = getCpAreaSelectOptions(plan.areaA);
    const bg = disabled ? '#f0f0f0' : '#fff';
    const hide = disabled ? 'display:none;' : '';
    return `<select id="area_${plan.id}" title="定植面積(a)" onchange="onCpPlanQtySelectChange('${plan.id}', 'area', this)" ${disabled ? 'disabled' : ''} style="${hide}flex:1; min-width:40px; width:0; height:18px; font-size:11px; padding:0 1px; border:1px solid #ccc; border-radius:3px; box-sizing:border-box; background:${bg};">${buildCpNumericSelectOptionsHtml(opts, plan.areaA)}</select>`;
}

function buildCpTraysSelectHtml(plan, disabled) {
    const opts = getCpTraysSelectOptions(plan.trays);
    const bg = disabled ? '#f0f0f0' : '#fff';
    const hide = disabled ? 'display:none;' : '';
    return `<select id="trays_${plan.id}" title="枚数/株数" onchange="onCpPlanQtySelectChange('${plan.id}', 'trays', this)" ${disabled ? 'disabled' : ''} style="${hide}flex:1; min-width:40px; width:0; height:18px; font-size:11px; padding:0 1px; border:1px solid #ccc; border-radius:3px; box-sizing:border-box; background:${bg};">${buildCpNumericSelectOptionsHtml(opts, plan.trays)}</select>`;
}

function ensureCpNumericSelectValue(selectEl, value, decimals) {
    if (!selectEl) return;
    const n = normalizeCpSelectNumber(value, decimals);
    if (n == null) {
        selectEl.value = '';
        return;
    }
    const key = String(n);
    if (!Array.from(selectEl.options).some(opt => opt.value === key)) {
        const opt = document.createElement('option');
        opt.value = key;
        opt.textContent = key;
        const customOpt = Array.from(selectEl.options).find(o => o.value === '__custom__');
        if (customOpt) selectEl.insertBefore(opt, customOpt);
        else selectEl.appendChild(opt);
        // 数値順に並び替え（手入力オプションは末尾）
        const values = Array.from(selectEl.options)
            .filter(o => o.value && o.value !== '__custom__')
            .map(o => Number(o.value))
            .filter(v => isFinite(v))
            .sort((a, b) => a - b);
        const keepSelected = key;
        const html = buildCpNumericSelectOptionsHtml(values, keepSelected);
        selectEl.innerHTML = html;
    }
    selectEl.value = key;
}

function onCpPlanQtySelectChange(planId, kind, selectEl) {
    const sel = selectEl || document.getElementById((kind === 'trays' ? 'trays_' : 'area_') + planId);
    if (!sel) return;
    const prev = kind === 'trays'
        ? (cpPlans.find(p => p.id === planId) || {}).trays
        : (cpPlans.find(p => p.id === planId) || {}).areaA;

    if (sel.value === '__custom__') {
        const label = kind === 'trays' ? '枚数/株数' : '面積(a)';
        const input = prompt(`${label}を入力してください`, prev != null ? String(prev) : '');
        if (input == null || String(input).trim() === '') {
            ensureCpNumericSelectValue(sel, prev, kind === 'trays' ? 0 : 1);
            return;
        }
        const parsed = normalizeCpSelectNumber(input, kind === 'trays' ? 0 : 1);
        if (parsed == null || parsed <= 0) {
            alert('0より大きい数値を入力してください。');
            ensureCpNumericSelectValue(sel, prev, kind === 'trays' ? 0 : 1);
            return;
        }
        rememberCpNumericCandidate(
            kind === 'trays' ? CP_TRAYS_CANDIDATES_KEY : CP_AREA_CANDIDATES_KEY,
            parsed
        );
        ensureCpNumericSelectValue(sel, parsed, kind === 'trays' ? 0 : 1);
    } else if (sel.value) {
        rememberCpNumericCandidate(
            kind === 'trays' ? CP_TRAYS_CANDIDATES_KEY : CP_AREA_CANDIDATES_KEY,
            sel.value
        );
    }

    if (typeof updateRowParams === 'function') updateRowParams(planId, kind);
    else if (typeof window.updateRowParams === 'function') window.updateRowParams(planId, kind);
}
window.onCpPlanQtySelectChange = onCpPlanQtySelectChange;
window.ensureCpNumericSelectValue = ensureCpNumericSelectValue;

/** 計画カードの品種セレクトを作り直す */
function refreshCpPlanVarietySelect(planId, opts) {
    const plan = (typeof cpPlans !== 'undefined' ? cpPlans : []).find(p => p.id === planId);
    const sel = document.getElementById('varietySelect_' + planId);
    if (!plan || !sel) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = buildCpVarietySelectHtml(plan);
    const next = tmp.querySelector('select');
    if (next) sel.replaceWith(next);
    if (!opts || !opts.skipOrdinals) {
        if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
    }
}

function refreshCpPlanVarietySelectsForCrop(crop) {
    const c = String(crop || '').trim();
    if (!c || !Array.isArray(cpPlans)) return;
    cpPlans.forEach(p => {
        if (p && String(p.crop || '') === c) refreshCpPlanVarietySelect(p.id, { skipOrdinals: true });
    });
    if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
}

/** 他カードのセレクトへ、作り直しせず選択肢だけ足す（スクロールを動かさない） */
function addCpVarietyOptionToOtherCards_(crop, variety, skipPlanId) {
    const v = String(variety || '').trim();
    if (!v || !Array.isArray(cpPlans)) return;
    const c = String(crop || '').trim();
    cpPlans.forEach(p => {
        if (!p || String(p.id) === String(skipPlanId || '')) return;
        if (c && String(p.crop || '').trim() && String(p.crop || '').trim() !== c) return;
        const sel = document.getElementById('varietySelect_' + p.id);
        if (!sel) return;
        if (Array.from(sel.options).some(o => String(o.value) === v)) return;
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = v;
        const custom = Array.from(sel.options).find(o => o.value === '__custom__');
        if (custom) sel.insertBefore(opt, custom);
        else sel.appendChild(opt);
    });
}

/** 開いている栽培計画の品種カードへ、品種改名を一括反映 */
function applyVarietyRenameToOpenCpPlans_(crop, oldName, newName) {
    const c = String(crop || '').trim();
    const oldV = String(oldName || '').trim();
    const newV = String(newName || '').trim();
    if (!c || !oldV || !newV || oldV === newV) return 0;
    const formCrop = (typeof getCpVal === 'function') ? String(getCpVal('cpCrop') || '').trim() : '';
    let n = 0;
    (cpPlans || []).forEach(plan => {
        if (!plan) return;
        const planCrop = String(plan.crop || formCrop || '').trim();
        if (planCrop !== c) return;
        if (String(plan.variety || '').trim() !== oldV) return;
        plan.variety = newV;
        n += 1;
        if (typeof refreshCpSeedProcureDisplay === 'function') {
            refreshCpSeedProcureDisplay(plan.id);
        }
    });
    if (typeof refreshCpPlanVarietySelectsForCrop === 'function') {
        refreshCpPlanVarietySelectsForCrop(c);
    }
    if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
    if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
    if (n && typeof pushCpEditHistory === 'function') pushCpEditHistory();
    return n;
}

/** 計画カードへ品種を反映（マスタ登録後・セレクト変更共通） */
function applyCpPlanVariety(planId, variety) {
    const plan = (typeof cpPlans !== 'undefined' ? cpPlans : []).find(p => p.id === planId);
    if (!plan) return;
    const next = String(variety || '').trim();
    if (!next) {
        if (typeof refreshCpSeedProcureDisplay === 'function') refreshCpSeedProcureDisplay(planId);
        return;
    }
    const same = next === String(plan.variety || '').trim();
    if (!same) {
        plan.variety = next;
        plan.isBlankStarter = false;
        if (!plan.crop) {
            const formCrop = getCpVal('cpCrop') || '';
            if (formCrop) plan.crop = formCrop;
        }
        const card = document.getElementById('cpLeftCard_' + planId);
        if (card) {
            const cropBadge = card.querySelector('span[style*="background:#1976D2"]');
            if (cropBadge) cropBadge.textContent = plan.crop || '作物未設定';
        }

        // 作型DBに一致すればファイルリンクのみ更新（既に塗ったカレンダーは維持）
        const climate = document.getElementById('cpClimate') ? document.getElementById('cpClimate').value : '';
        const locationClimates = getLocationClimates(getCpVal('cpLocation') || plan.location);
        if (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) {
            const candidates = cpMasterData.croptypesDB.filter(db =>
                db.crop === plan.crop &&
                db.variety === next &&
                isCroptypeClimateMatch(db.climate, climate, locationClimates)
            );
            let found = null;
            if (climate) {
                found = candidates.find(db => String(db.climate || '').trim() === climate) || candidates[0] || null;
            } else {
                found = candidates[0] || null;
            }
            if (found && found.fileUrl) plan.fileUrl = found.fileUrl;
        }
    }

    if (typeof refreshCpPlanVarietySelect === 'function') refreshCpPlanVarietySelect(planId);
    if (typeof refreshCpSeedProcureDisplay === 'function') refreshCpSeedProcureDisplay(planId);
    if (typeof refreshCpCardAlerts_ === 'function') refreshCpCardAlerts_(planId);
    if (same) return;
    if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
    if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
    if (typeof pushCpEditHistory === 'function') pushCpEditHistory();
}

/** 新規追加した品種を、元のカード（なければ空カード）へセット */
function applyAddedVarietyToCpCard_(crop, variety, planId) {
    const v = String(variety || '').trim();
    if (!v) return '';
    let targetId = planId ? String(planId) : '';
    if (!targetId) {
        const blank = (cpPlans || []).find(p => p && (p.isBlankStarter || !String(p.variety || '').trim()));
        if (blank) targetId = String(blank.id || '');
    }
    if (!targetId) return '';
    const plan = (cpPlans || []).find(p => p && String(p.id) === targetId);
    if (plan && !String(plan.crop || '').trim() && crop) plan.crop = String(crop || '').trim();
    applyCpPlanVariety(targetId, v);
    return targetId;
}
function changeCpPlanVariety(planId, value) {
    const plan = (typeof cpPlans !== 'undefined' ? cpPlans : []).find(p => p.id === planId);
    if (!plan) return;
    const sel = document.getElementById('varietySelect_' + planId);
    let next = String(value || '');

    if (next === '__custom__') {
        // セレクトを元に戻し、品種マスタ登録ポップアップを開く
        if (sel) sel.value = plan.variety || '';
        openVarietyMetaDialog({
            mode: 'add',
            target: 'cp',
            planId: planId,
            crop: plan.crop
        });
        return;
    }

    if (!next || next === plan.variety) return;
    applyCpPlanVariety(planId, next);
}
window.changeCpPlanVariety = changeCpPlanVariety;
window.applyCpPlanVariety = applyCpPlanVariety;
window.refreshCpPlanVarietySelect = refreshCpPlanVarietySelect;

/** 計画カード: メーカー・粒種・種個数（調達確認） */
function listGrainMetaChoices(grainRaw) {
    const meta = parseGrainMeta(grainRaw);
    const choices = [];
    GRAIN_TYPE_OPTIONS.forEach(type => {
        (meta.options[type] || []).forEach(count => {
            choices.push({
                type: type,
                count: count,
                value: serializeGrainMeta({
                    options: meta.options,
                    type: type,
                    count: count
                }),
                label: type + ' ' + Number(count).toLocaleString('ja-JP') + '粒'
            });
        });
    });
    if (!choices.length) {
        const label = formatGrainTypeLabel(meta);
        if (label) {
            choices.push({
                type: meta.type || '',
                count: meta.count,
                value: serializeGrainMeta(meta),
                label: label
            });
        }
    }
    return choices;
}

function refreshCpPlanGrainPicker(planId) {
    const host = document.getElementById('cpPlanGrainPick_' + planId);
    const plan = (typeof cpPlans !== 'undefined' ? cpPlans : []).find(p => p.id === planId);
    if (!host || !plan) return;
    const meta = typeof lookupVarietyMeta === 'function'
        ? lookupVarietyMeta(plan.crop, plan.variety)
        : { maker: '', grainCount: '' };
    const choices = listGrainMetaChoices(meta.grainCount);
    if (choices.length <= 1) {
        host.innerHTML = '';
        return;
    }
    const cur = serializeGrainMeta(parseGrainMeta(plan.grainCount || meta.grainCount));
    let optsHtml = choices.map(c => {
        const sel = c.value === cur ? ' selected' : '';
        return `<option value="${escapeCpHtmlAttr(c.value)}"${sel}>${escapeCpHtmlAttr(c.label)}</option>`;
    }).join('');
    // 現在値が一覧外なら先頭に追加
    if (cur && !choices.some(c => c.value === cur)) {
        const lab = formatGrainTypeLabel(cur) || '選択中';
        optsHtml = `<option value="${escapeCpHtmlAttr(cur)}" selected>${escapeCpHtmlAttr(lab)}</option>` + optsHtml;
    }
    host.innerHTML = `<label style="display:flex;align-items:center;gap:4px;color:#555;">粒数
      <select onchange="setCpPlanGrainCount('${plan.id}', this.value)" style="flex:1;min-width:0;height:20px;font-size:10px;padding:0 2px;border:1px solid #ffcc80;border-radius:3px;background:#fff;">${optsHtml}</select>
    </label>`;
}

function setCpPlanGrainCount(planId, value) {
    const plan = (typeof cpPlans !== 'undefined' ? cpPlans : []).find(p => p.id === planId);
    if (!plan) return;
    plan.grainCount = serializeGrainMeta(parseGrainMeta(value));
    if (typeof refreshCpSeedProcureDisplay === 'function') refreshCpSeedProcureDisplay(planId);
    if (typeof pushCpEditHistory === 'function') pushCpEditHistory();
}
window.setCpPlanGrainCount = setCpPlanGrainCount;

function refreshCpSeedProcureDisplay(planId) {
    const el = document.getElementById('cpSeedProcure_' + planId);
    const plan = (typeof cpPlans !== 'undefined' ? cpPlans : []).find(p => p.id === planId);
    if (!el || !plan) return;
    const meta = typeof lookupVarietyMeta === 'function'
        ? lookupVarietyMeta(plan.crop, plan.variety)
        : { maker: '', grainCount: '' };
    const grainVal = plan.grainCount || meta.grainCount || '';
    const trays = Number(plan.trays) || 0;
    const holes = Number(plan.holes) || 0;
    const seedCount = (holes === 1) ? trays : (trays * (holes > 0 ? holes : 0));
    const bits = [];
    if (meta.maker) bits.push(escapeCpHtmlAttr(meta.maker));
    else bits.push('<span style="color:#c62828;font-weight:bold;">メーカー未登録</span>');
    if (hasRegisteredGrainCount_(grainVal)) {
        const gl = typeof formatGrainTypeLabel === 'function'
            ? formatGrainTypeLabel(grainVal)
            : String(grainVal);
        if (gl) bits.push(escapeCpHtmlAttr(gl));
    } else {
        bits.push('<span style="color:#6a1b9a;font-weight:bold;">粒数未登録</span>');
    }
    let seedPart = '種 —';
    if (seedCount > 0) {
        seedPart = '種 ' + seedCount.toLocaleString('ja-JP') + '粒';
        if (holes > 1 && trays > 0) seedPart += `（${trays}×${holes}）`;
        const grainMeta = typeof parseGrainMeta === 'function' ? parseGrainMeta(grainVal) : null;
        const specCount = grainMeta && grainMeta.count > 0 ? Number(grainMeta.count) : 0;
        if (specCount > 0) {
            const packs = Math.ceil(seedCount / specCount);
            seedPart += ' → ' + packs.toLocaleString('ja-JP') + '袋';
        }
    }
    el.innerHTML = bits.join(' ／ ') + ' ／ ' + escapeCpHtmlAttr(seedPart);
    if (typeof refreshCpPlanGrainPicker === 'function') refreshCpPlanGrainPicker(planId);
}
window.refreshCpSeedProcureDisplay = refreshCpSeedProcureDisplay;

function updateVarietyList() {
    syncCpNormalCropFromSelect_();
    const crop = getCpVal('cpCrop');
    let opts = getVarietyOptionsForCrop(crop);

    // 作物が変わったら、前の作物の選択とパラメーターを控え、次の作物の控えを戻す
    const prevCrop = window._cpPendingVarietyCrop;
    const cropKey = normCpCrop_(crop);
    const cropChanged = prevCrop === undefined || normCpCrop_(prevCrop) !== cropKey;
    let keepState = null;
    if (cropChanged) {
        if (prevCrop) stashCpNormalCropState_(prevCrop);
        if (prevCrop !== undefined) {
            clearCpPendingVarieties_();
            const vSel = document.getElementById('cpVariety');
            if (vSel) vSel.value = '';
        }
        const saved = cpNormalCropStates[cropKey];
        if (saved && Array.isArray(saved.pending)) {
            saved.pending.forEach(v => getCpPendingVarietySet_().add(v));
        }
        if (saved && saved.params) {
            keepState = saved;
        } else {
            const derived = deriveCpCropParamsFromPlans_(cropKey);
            if (derived) {
                keepState = { params: derived, preset: '' };
            } else if (prevCrop && cpNormalCrops.indexOf(normCpCrop_(prevCrop)) >= 0) {
                // 追加したばかりの作物へ、前の作物の株間などを持ち込まない
                CP_PARAM_SYNC_SELECT_IDS.forEach(id => setCpVal(id, ''));
            }
        }
    } else {
        const cur = captureCpCropParams_();
        const filled = CP_PARAM_SYNC_SELECT_IDS.some(id => String(getCpVal(id) || '').trim() !== '');
        if (filled) keepState = { params: cur, preset: getSelectedPresetKey() };
    }
    window._cpPendingVarietyCrop = crop;

    const prevVariety = getCpVal('cpVariety');
    populateSelect('cpVariety', opts, []);
    // 作物変更後は選択肢に残る選択のみ維持。複数選択セットも有効な品種だけ残す
    const optSet = new Set(opts.map(String));
    const pending = getCpPendingVarietySet_();
    Array.from(pending).forEach(v => {
        if (!optSet.has(String(v))) pending.delete(v);
    });
    if (prevVariety && optSet.has(String(prevVariety))) {
        setCpVal('cpVariety', prevVariety);
    } else {
        syncCpVarietySelectFromPending_();
    }
    refreshChoiceButtons('cpVariety');
    cpNormalCropSwitching = true;
    try {
        updatePresetList(crop);
        applyCpCropState_(keepState);
    } finally {
        cpNormalCropSwitching = false;
    }
    calcCp();
    checkCroptypeDB();
    renderCpNormalCropUi_();
    if (typeof syncCpVarietyMetaFields === 'function') syncCpVarietyMetaFields();
    if (typeof syncCropToBlankStarterCards === 'function') syncCropToBlankStarterCards();
    if (typeof fillCpTagAbbreviationInputs === 'function') fillCpTagAbbreviationInputs();
}

function encodePresetKey(location, name) {
    const loc = String(location || '').trim();
    const n = String(name || '').trim();
    if (!loc) return 'common::' + n;
    return 'loc::' + loc + '::' + n;
}

function decodePresetKey(key) {
    const s = String(key || '');
    if (s.startsWith('common::')) {
        return { location: '', name: s.slice('common::'.length), scope: 'common' };
    }
    if (s.startsWith('loc::')) {
        const rest = s.slice('loc::'.length);
        const idx = rest.indexOf('::');
        if (idx >= 0) {
            return { location: rest.slice(0, idx), name: rest.slice(idx + 2), scope: 'location' };
        }
    }
    return { location: null, name: s, scope: 'legacy' };
}

function getSelectedPresetKey() {
    const sel = document.getElementById('cpPreset');
    return sel ? String(sel.value || '') : '';
}

function findCultivationPreset(crop, location, name) {
    if (!cpMasterData || !cpMasterData.presets || !cpMasterData.presets[crop]) return null;
    const curLoc = String(location || '').trim();
    const targetName = String(name || '').trim();
    return (cpMasterData.presets[crop] || []).find(x =>
        String(x.name || '').trim() === targetName &&
        String(x.location || '').trim() === curLoc
    ) || null;
}

function updatePresetList(crop) {
    const presetSelect = document.getElementById('cpPreset');
    if (!presetSelect) return;

    const location = getCpVal('cpLocation');
    const curLoc = String(location || '').trim();
    const currentVal = presetSelect.value;

    presetSelect.innerHTML = '<option value="">選択...</option>';

    const presetsForCrop = (cpMasterData && cpMasterData.presets && cpMasterData.presets[crop])
        ? cpMasterData.presets[crop]
        : [];

    const locPresets = [];
    const commonPresets = [];
    presetsForCrop.forEach(p => {
        const pLoc = String(p.location || '').trim();
        const pName = String(p.name || '').trim();
        if (!pName) return;
        if (pLoc && curLoc && pLoc === curLoc) locPresets.push(p);
        else if (!pLoc) commonPresets.push(p);
    });

    locPresets.forEach(p => {
        const opt = document.createElement('option');
        opt.value = encodePresetKey(p.location, p.name);
        opt.innerText = `${p.name}（拠点）`;
        opt.dataset.location = String(p.location || '').trim();
        opt.dataset.scope = 'location';
        presetSelect.appendChild(opt);
    });
    commonPresets.forEach(p => {
        const opt = document.createElement('option');
        opt.value = encodePresetKey('', p.name);
        opt.innerText = `${p.name}（共通）`;
        opt.dataset.location = '';
        opt.dataset.scope = 'common';
        presetSelect.appendChild(opt);
    });

    if (currentVal && Array.from(presetSelect.options).some(opt => opt.value === currentVal)) {
        presetSelect.value = currentVal;
        loadCultivationPreset(currentVal);
    } else if (presetSelect.options.length > 1) {
        // 拠点限定を優先、なければ共通
        presetSelect.value = presetSelect.options[1].value;
        loadCultivationPreset(presetSelect.value);
    } else {
        presetSelect.value = '';
        loadCultivationPreset('');
    }
    refreshChoiceButtons('cpPreset');
}

// Removed duplicate loadCultivationPreset

function setCpVal(id, value) {
    const sel = document.getElementById(id);
    if (!sel) return;

    if (value === '' || value === 0 || value === null) {
        sel.value = '';
        const cInp = document.getElementById(id + '_custom');
        if (cInp) cInp.style.display = 'none';
        if (CHOICE_BUTTON_SELECT_IDS.includes(id)) refreshChoiceButtons(id);
        return;
    }

    const strVal = String(value);
    let exists = Array.from(sel.options).some(opt => opt.value === strVal);
    if (!exists) {
        sel.value = 'custom';
        const cInp = document.getElementById(id + '_custom');
        if (cInp) {
            cInp.style.display = 'block';
            cInp.value = strVal;
        }
    } else {
        sel.value = strVal;
        const cInp = document.getElementById(id + '_custom');
        if (cInp) {
            cInp.style.display = 'none';
        }
    }
    if (CHOICE_BUTTON_SELECT_IDS.includes(id)) refreshChoiceButtons(id);
}

window.openCpPresetSaveModal = function () {
    const crop = getCpVal('cpCrop');
    const location = getCpVal('cpLocation');
    if (!crop) {
        alert('作物を選択または入力してください。');
        return;
    }
    const modal = document.getElementById('cpPresetSaveModal');
    if (!modal) {
        saveCultivationPresetFromUI();
        return;
    }
    document.getElementById('cpPresetSaveCropLabel').textContent = crop;
    document.getElementById('cpPresetSaveLocLabel').textContent = location || '未選択';
    document.getElementById('cpPresetSaveName').value = '';

    const commonRadio = document.getElementById('cpPresetScopeCommon');
    const locRadio = document.getElementById('cpPresetScopeLoc');
    const locWrap = document.getElementById('cpPresetScopeLocWrap');
    const locHint = document.getElementById('cpPresetScopeLocHint');

    if (location) {
        if (locRadio) locRadio.disabled = false;
        if (locWrap) {
            locWrap.style.opacity = '1';
            locWrap.style.pointerEvents = 'auto';
        }
        if (locHint) locHint.style.display = 'none';
        if (locRadio) locRadio.checked = true;
    } else {
        if (locRadio) locRadio.disabled = true;
        if (locWrap) {
            locWrap.style.opacity = '0.5';
            locWrap.style.pointerEvents = 'none';
        }
        if (locHint) locHint.style.display = 'block';
        if (commonRadio) commonRadio.checked = true;
    }

    modal.style.display = 'flex';
    setTimeout(() => {
        const nameEl = document.getElementById('cpPresetSaveName');
        if (nameEl) nameEl.focus();
    }, 50);
};

window.closeCpPresetSaveModal = function () {
    const modal = document.getElementById('cpPresetSaveModal');
    if (modal) modal.style.display = 'none';
};

window.confirmCpPresetSave = async function () {
    const crop = getCpVal('cpCrop');
    const location = getCpVal('cpLocation');
    if (!crop) {
        alert('作物を選択または入力してください。');
        return;
    }
    const nameEl = document.getElementById('cpPresetSaveName');
    const presetName = nameEl ? String(nameEl.value || '').trim() : '';
    if (!presetName) {
        alert('設定名を入力してください。');
        if (nameEl) nameEl.focus();
        return;
    }

    const scopeEl = document.querySelector('input[name="cpPresetScope"]:checked');
    const scope = scopeEl ? scopeEl.value : 'common';
    if (scope === 'location' && !location) {
        alert('拠点限定で保存するには、先に拠点を選択してください。');
        return;
    }

    await saveCultivationPresetFromUI({
        name: presetName,
        location: scope === 'location' ? location : '',
        scope: scope
    });
};

async function saveCultivationPresetFromUI(options) {
    const opts = options || {};
    const crop = getCpVal('cpCrop');
    const uiLocation = getCpVal('cpLocation');
    if (!crop) {
        alert('作物を選択または入力してください。');
        return;
    }

    let presetName = opts.name;
    let saveLocation = opts.location;
    if (presetName == null) {
        const hasLoc = !!uiLocation;
        const choice = hasLoc
            ? prompt(`保存範囲を入力してください\n1 = 共通（全拠点）\n2 = 拠点「${uiLocation}」限定`, '2')
            : '1';
        if (choice === null) return;
        const isLoc = String(choice).trim() === '2' && hasLoc;
        saveLocation = isLoc ? uiLocation : '';
        const locStr = isLoc ? `【${uiLocation}】` : '【共通】';
        presetName = prompt(locStr + crop + ' の設定名を入力してください（例: 夏秋用）');
        if (!presetName) return;
        presetName = String(presetName).trim();
    }
    if (saveLocation === undefined) saveLocation = '';

    const presetData = {
        location: saveLocation || '',
        crop: crop,
        name: presetName,
        holes: getCpVal('cpTrayHoles', true) || 128,
        rows: getCpVal('cpRows', true) || 1,
        pSpace: getCpVal('cpPlantSpacing', true) || 30,
        rSpace: getCpVal('cpRidgeSpacing', true) || 150,
        yieldPerSeedling: getCpVal('cpYieldPerPlant', true) || 1,
        itemsPerPack: getCpVal('cpItemsPerPack', true) || 1
    };

    const key = encodePresetKey(presetData.location, presetData.name);

    try {
        const btn = document.getElementById('btnConfirmCpPresetSave') || document.getElementById('btnSavePreset');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '保存中...';
        }

        await callGAS('saveCultivationPreset', presetData);

        cpMasterData = await callGAS('getCultivationMaster');
        localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
        updatePresetList(crop);
        setChoiceValue('cpPreset', key, false);
        loadCultivationPreset(key);
        closeCpPresetSaveModal();

        const scopeLabel = presetData.location ? `拠点「${presetData.location}」限定` : '共通（全拠点）';
        alert(`設定を保存しました（${scopeLabel}）。`);
    } catch (e) {
        alert('保存エラー: ' + e.message);
    } finally {
        const confirmBtn = document.getElementById('btnConfirmCpPresetSave');
        if (confirmBtn) {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = '保存する';
        }
        const saveBtn = document.getElementById('btnSavePreset');
        if (saveBtn) saveBtn.innerHTML = '設定を保存';
    }
}

async function deleteCultivationPresetUI() {
    const crop = getCpVal('cpCrop');
    const key = getSelectedPresetKey();
    if (!crop || !key) {
        alert('削除するプリセットを選択してください。');
        return;
    }

    const decoded = decodePresetKey(key);
    const targetLoc = decoded.scope === 'legacy' ? (getCpVal('cpLocation') || '') : (decoded.location || '');
    const presetName = decoded.name;
    const scopeLabel = targetLoc ? `拠点「${targetLoc}」` : '共通';

    if (!confirm(`プリセット「${presetName}」（${scopeLabel}）を削除してもよろしいですか？`)) return;

    try {
        const btn = document.getElementById('btnDeletePreset');
        if (btn) btn.innerHTML = '削除中...';

        await callGAS('deleteCultivationPreset', { location: targetLoc, crop: crop, name: presetName });

        cpMasterData = await callGAS('getCultivationMaster');
        localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
        updatePresetList(crop);
        setChoiceValue('cpPreset', '', false);
        loadCultivationPreset('');

        alert('プリセットを削除しました。');
    } catch (e) {
        alert('削除エラー: ' + e.message);
    } finally {
        const btn = document.getElementById('btnDeletePreset');
        if (btn) btn.innerHTML = '削除';
    }
}

async function renameCultivationPresetUI() {
    const crop = getCpVal('cpCrop');
    const key = getSelectedPresetKey();
    if (!crop || !key) {
        alert('名前変更するプリセットを選択してください。');
        return;
    }

    const decoded = decodePresetKey(key);
    const targetLoc = decoded.scope === 'legacy' ? (getCpVal('cpLocation') || '') : (decoded.location || '');
    const presetName = decoded.name;
    const scopeLabel = targetLoc ? `拠点「${targetLoc}」` : '共通';

    const newName = prompt(`プリセット「${presetName}」（${scopeLabel}）の新しい名前:`, presetName);
    if (!newName || String(newName).trim() === presetName) return;

    const trimmed = String(newName).trim();
    const newKey = encodePresetKey(targetLoc, trimmed);

    try {
        const btn = document.getElementById('btnRenamePreset');
        if (btn) btn.innerHTML = '変更中...';

        await callGAS('renameCultivationPreset', {
            location: targetLoc,
            crop: crop,
            oldName: presetName,
            newName: trimmed
        });

        cpMasterData = await callGAS('getCultivationMaster');
        localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
        updatePresetList(crop);
        setChoiceValue('cpPreset', newKey, false);
        loadCultivationPreset(newKey);

        alert('プリセット名を変更しました。');
    } catch (e) {
        alert('変更エラー: ' + e.message);
    } finally {
        const btn = document.getElementById('btnRenamePreset');
        if (btn) btn.innerHTML = '名前変更';
    }
}

let cpCurrentCalc = { trays: 0, yield: 0 };

/**
 * 上部の栽培パラメーター（穴数・条数・株間・畝間・株収量・入数）を
 * 既存の品種カードへ反映し、面積モードなら枚数を再計算する。
 */
function readCpParamNumber(id, fallback) {
    const raw = getCpVal(id, true);
    if (raw != null && isFinite(Number(raw)) && String(getCpVal(id) || '').trim() !== '') {
        return Number(raw);
    }
    return fallback;
}

function syncCpParamsToExistingPlans(options) {
    const opts = options || {};
    if (window.cpBulkPlanLoadInProgress || (typeof cpEditHistoryNavigating !== 'undefined' && cpEditHistoryNavigating)) {
        return false;
    }
    if (!Array.isArray(cpPlans) || cpPlans.length === 0) return false;
    // フォームの値がどの作物のものか確定しているときだけ、その作物の作付けへ反映する
    const activeCrop = normCpCrop_(getCpVal('cpCrop'));
    if (cpNormalCropSwitching || window._cpPendingVarietyCrop === undefined
        || normCpCrop_(window._cpPendingVarietyCrop) !== activeCrop) {
        return false;
    }

    const holes = readCpParamNumber('cpTrayHoles', null);
    const rows = readCpParamNumber('cpRows', null);
    const pSpace = readCpParamNumber('cpPlantSpacing', null);
    const rSpace = readCpParamNumber('cpRidgeSpacing', null);
    const yieldPerPlant = readCpParamNumber('cpYieldPerPlant', null);
    const itemsPerPack = readCpParamNumber('cpItemsPerPack', null);

    let changed = false;
    cpPlans.forEach(plan => {
        if (!plan) return;
        const planCrop = normCpCrop_(plan.crop);
        if (planCrop && planCrop !== activeCrop) return;
        const before = [
            plan.holes, plan.rows, plan.pSpace, plan.rSpace,
            plan.yieldPerPlant, plan.itemsPerPack,
            plan.trays, plan.areaA, plan.yield
        ].join('|');

        if (holes != null) plan.holes = holes;
        if (rows != null) plan.rows = rows;
        if (pSpace != null && (!plan.pSpaceCustom || opts.forceOverwriteSpacing)) plan.pSpace = pSpace;
        if (rSpace != null) plan.rSpace = rSpace;
        if (yieldPerPlant != null) plan.yieldPerPlant = yieldPerPlant;
        if (itemsPerPack != null) plan.itemsPerPack = itemsPerPack;

        if (typeof window.updateRowCalculations === 'function') {
            window.updateRowCalculations(plan.id);
        } else if (typeof updateRowCalculations === 'function') {
            updateRowCalculations(plan.id);
        }

        const after = [
            plan.holes, plan.rows, plan.pSpace, plan.rSpace,
            plan.yieldPerPlant, plan.itemsPerPack,
            plan.trays, plan.areaA, plan.yield
        ].join('|');
        if (before !== after) changed = true;
    });

    if (changed && !opts.silent && typeof window.pushCpEditHistoryDebounced === 'function') {
        window.pushCpEditHistoryDebounced(400);
    }
    if (changed && typeof refreshCpHarvestChart === 'function') {
        refreshCpHarvestChart();
    }
    if (changed && typeof updateCpCellsText === 'function') {
        updateCpCellsText();
    }
    return changed;
}
window.syncCpParamsToExistingPlans = syncCpParamsToExistingPlans;

function calcCp() {
    const areaA = getCpVal('cpArea', true) || 0;
    const holes = readCpParamNumber('cpTrayHoles', 128);
    const rows = readCpParamNumber('cpRows', 1);
    const pSpace = readCpParamNumber('cpPlantSpacing', 30) / 100;
    const rSpace = readCpParamNumber('cpRidgeSpacing', 150) / 100;
    const yieldRate = readCpParamNumber('cpYieldRate', 0.9);
    const yieldPerPlant = readCpParamNumber('cpYieldPerPlant', 1);
    const itemsPerPack = readCpParamNumber('cpItemsPerPack', 1);

    if (areaA > 0 && pSpace > 0 && rSpace > 0 && rows > 0) {
        const areaM2 = areaA * 100;
        const areaPerPlant = (rSpace / rows) * pSpace;
        const totalPlants = Math.floor(areaM2 / areaPerPlant);

        cpCurrentCalc.trays = Math.ceil(totalPlants / holes);
        cpCurrentCalc.yield = Math.floor((totalPlants * yieldRate * yieldPerPlant) / itemsPerPack);

        const traysEl = document.getElementById('cpCalcTrays');
        const yieldEl = document.getElementById('cpCalcYield');
        if (traysEl) traysEl.innerText = cpCurrentCalc.trays.toLocaleString();
        if (yieldEl) yieldEl.innerText = cpCurrentCalc.yield.toLocaleString();
    } else {
        cpCurrentCalc = { trays: 0, yield: 0 };
        const traysEl = document.getElementById('cpCalcTrays');
        const yieldEl = document.getElementById('cpCalcYield');
        if (traysEl) traysEl.innerText = '0';
        if (yieldEl) yieldEl.innerText = '0';
    }
    // 既存カードへパラメーターを同期（面積モードなら枚数も再計算）
    syncCpParamsToExistingPlans();
    updateCpCellsText();
    if (window.PassionMapSolarSpacing) window.PassionMapSolarSpacing.onContextChanged();
    if (window.PassionMapTempGuide) window.PassionMapTempGuide.onContextChanged();
}

function populateDefaultCpSelects() {
    populateSelect('cpLocation', [], []);
    const customCrops = getCustomCropsList().filter(c => !isCropHidden(c) && !DEFAULT_CP_CROPS.includes(c));
    populateSelect('cpCrop', customCrops, getVisibleDefaultCrops());
    populateSelect('cpTrayHoles', [], [72, 128, 200, 288]);
    populateSelect('cpRows', [], [1, 2, 3, 4]);
    populateSelect('cpPlantSpacing', [], [20, 25, 30, 35, 40, 45, 50]);
    populateSelect('cpRidgeSpacing', [], [100, 120, 150, 180, 200]);
    populateSelect('cpYieldRate', [], [0.5, 0.6, 0.7, 0.8, 0.9, 1.0]);
    populateSelect('cpSeedlingSuccess', [], [0.5, 0.6, 0.7, 0.8, 0.9, 1.0]);
    populateSelect('cpArea', [], [5, 10, 15, 20, 50]);
    populateSelect('cpVariety', [], []);
    populateSelect('cpYieldPerPlant', [], [1]);
    populateSelect('cpItemsPerPack', [], [1]);
    // 初期値
    if (document.getElementById('cpYieldRate')) setCpVal('cpYieldRate', 0.9);
    if (document.getElementById('cpSeedlingSuccess')) setCpVal('cpSeedlingSuccess', 1.0);
}


// --- NEW CULTIVATION PLAN JS ---
let cpPlans = [];

// ===== 半旬列ハイライト機能 =====
window.cpHighlightedCols = window.cpHighlightedCols || new Set();

window.toggleCpColumnHighlight = function (colIdx) {
    if (window.cpHighlightedCols.has(colIdx)) {
        window.cpHighlightedCols.delete(colIdx);
    } else {
        window.cpHighlightedCols.add(colIdx);
    }
    window.applyCpColumnHighlights();
};

window.toggleCpMonthHighlight = function (mIdx) {
    const startCol = mIdx * 6;
    const endCol = startCol + 6;
    let allSelected = true;
    for (let c = startCol; c < endCol; c++) {
        if (!window.cpHighlightedCols.has(c)) {
            allSelected = false;
            break;
        }
    }
    for (let c = startCol; c < endCol; c++) {
        if (allSelected) {
            window.cpHighlightedCols.delete(c);
        } else {
            window.cpHighlightedCols.add(c);
        }
    }
    window.applyCpColumnHighlights();
};

window.clearCpColumnHighlights = function () {
    window.cpHighlightedCols.clear();
    window.applyCpColumnHighlights();
};

window.applyCpColumnHighlights = function () {
    const table = document.getElementById('cpTable');
    if (!table) return;

    const months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6];
    months.forEach((m, mIdx) => {
        const mTh = table.querySelector(`th[data-month-idx="${mIdx}"]`);
        if (!mTh) return;
        const startCol = mIdx * 6;
        let count = 0;
        for (let c = startCol; c < startCol + 6; c++) {
            if (window.cpHighlightedCols.has(c)) count++;
        }
        if (count === 6) {
            mTh.style.background = '#ffe082';
            mTh.style.color = '#bf360c';
            mTh.style.fontWeight = 'bold';
        } else if (count > 0) {
            mTh.style.background = '#fff59d';
            mTh.style.color = '#e65100';
            mTh.style.fontWeight = 'bold';
        } else {
            mTh.style.background = mIdx < 12 ? '#f1f8e9' : '#e8eaf6';
            mTh.style.color = '';
            mTh.style.fontWeight = '';
        }
    });

    const ths = table.querySelectorAll('th[data-col-idx]');
    ths.forEach(th => {
        const cIdx = parseInt(th.dataset.colIdx, 10);
        if (window.cpHighlightedCols.has(cIdx)) {
            th.style.background = '#ffd54f';
            th.style.color = '#000';
            th.style.fontWeight = 'bold';
            th.style.borderBottom = '3px solid #f57f17';
        } else {
            th.style.background = '#fafafa';
            th.style.color = '#555';
            th.style.fontWeight = '';
            th.style.borderBottom = '2px solid #ccc';
        }
    });

    const tbody = document.getElementById('cpTableBody');
    if (!tbody) return;
    const trs = tbody.querySelectorAll('tr');
    trs.forEach(tr => {
        const tds = tr.querySelectorAll('td[data-col-idx]');
        tds.forEach(td => {
            const cIdx = parseInt(td.dataset.colIdx, 10);
            const isHigh = window.cpHighlightedCols.has(cIdx);
            const div = td.querySelector('div');
            if (isHigh) {
                td.style.backgroundColor = '#fffde7';
                td.style.boxShadow = 'inset 0 0 0 1.5px #f57f17';
                if (div && (!td.dataset.task || td.dataset.task === '')) {
                    div.style.backgroundColor = '#fff59d';
                }
            } else {
                td.style.backgroundColor = '';
                td.style.boxShadow = '';
                if (div && (!td.dataset.task || td.dataset.task === '')) {
                    div.style.backgroundColor = '';
                }
            }
        });
    });
};

function renderCultivationPlanTable() {
    const table = document.getElementById('cpTable');
    if (!table) return;

    // 左パネルをクリア
    const leftBody = document.getElementById('cpLeftBody');
    if (leftBody) leftBody.innerHTML = '';
    if (typeof ensureCpAddVarietyBtn === 'function') ensureCpAddVarietyBtn();

    const months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6];

    let tHTML = '<thead><tr>';
    months.forEach((m, idx) => {
        let label = m + '月';
        if (idx === 0) label = '今年 ' + label;
        if (idx === 12) label = '来年 ' + label;
        let bg = idx < 12 ? '#f1f8e9' : '#e8eaf6';
        tHTML += `<th colspan="6" data-month-idx="${idx}" onclick="toggleCpMonthHighlight(${idx})" title="${label} 全6半旬をまとめて選択/解除" style="border: 1px solid #ddd; background: ${bg}; padding: 4px; min-width:150px; cursor:pointer; user-select:none;">${label}</th>`;
    });
    tHTML += '</tr><tr>';

    const periods = ['上前', '上後', '中前', '中後', '下前', '下後'];
    let globalColIdx = 0;
    months.forEach((m) => {
        for (let p of periods) {
            const colIdx = globalColIdx;
            tHTML += `<th data-col-idx="${colIdx}" onclick="toggleCpColumnHighlight(${colIdx})" title="${m}月 ${p} 列をハイライト" style="border: 1px solid #ddd; padding: 4px 2px; font-size: 10px; width: 25px; border-bottom: 2px solid #ccc; background: #fafafa; color: #555; writing-mode: vertical-rl; text-orientation: upright; cursor:pointer; user-select:none;">${p}</th>`;
            globalColIdx++;
        }
    });
    tHTML += '</tr></thead><tbody id="cpTableBody"></tbody>';

    table.innerHTML = tHTML;
    cpPlans = [];
    if (window.PassionMapTempGuide) window.PassionMapTempGuide.onTableRendered();

    // テーブルヘッダーの高さに左パネルヘッダーを同期＋縦スクロール時の固定
    setTimeout(() => {
        syncLeftHeaderHeight();
        applyCpTableStickyHeader();
        applyCpColumnHighlights();
    }, 50);
}

function applyCpTableStickyHeader() {
    const table = document.getElementById('cpTable');
    if (!table) return;
    const thead = table.querySelector('thead');
    if (!thead) return;
    const visibleRows = Array.from(thead.querySelectorAll('tr')).filter(r => r.style.display !== 'none');
    let topOffset = 0;
    visibleRows.forEach((row, idx) => {
        const isLast = idx === visibleRows.length - 1;
        const z = Math.max(2, 5 - idx);
        row.querySelectorAll('th').forEach(th => {
            th.style.position = 'sticky';
            th.style.top = topOffset + 'px';
            th.style.zIndex = String(z);
            th.style.boxShadow = isLast ? '0 2px 3px rgba(0,0,0,0.08)' : '0 1px 0 #ddd';
        });
        topOffset += row.offsetHeight || 0;
    });
}

function syncLeftHeaderHeight() {
    const table = document.getElementById('cpTable');
    const leftHeader = document.getElementById('cpLeftHeader');
    if (!table || !leftHeader) return;
    const thead = table.querySelector('thead');
    if (thead) {
        leftHeader.style.height = thead.offsetHeight + 'px';
    }
    applyCpTableStickyHeader();
    if (typeof refreshCpPlanLeftSummary === 'function') refreshCpPlanLeftSummary();
}

/** 左ヘッダー空きに、現在計画の枚数・面積・収穫量合計を表示 */
function refreshCpPlanLeftSummary() {
    const traysEl = document.getElementById('cpPlanSumTrays');
    const areaEl = document.getElementById('cpPlanSumArea');
    const yieldEl = document.getElementById('cpPlanSumYield');
    if (!traysEl && !areaEl && !yieldEl) return;

    let traySum = 0;
    let plantSum = 0;
    let areaSum = 0;
    let yieldSum = 0;
    let cardCount = 0;
    (cpPlans || []).forEach(p => {
        if (!p || !String(p.variety || '').trim()) return;
        cardCount += 1;
        const trays = Number(p.trays) || 0;
        if (Number(p.holes) === 1) plantSum += trays;
        else traySum += trays;
        areaSum += Number(p.areaA) || 0;
        yieldSum += Number(p.yield) || 0;
    });

    if (traysEl) {
        const parts = [];
        if (traySum > 0) parts.push(traySum.toLocaleString('ja-JP') + '枚');
        if (plantSum > 0) parts.push(plantSum.toLocaleString('ja-JP') + '株');
        traysEl.textContent = parts.length ? parts.join(' / ') : (cardCount ? '0' : '-');
    }
    if (areaEl) {
        const a = Math.round(areaSum * 10) / 10;
        areaEl.textContent = cardCount ? (a.toLocaleString('ja-JP') + 'a') : '-';
    }
    if (yieldEl) {
        yieldEl.textContent = cardCount
            ? (yieldSum > 0 ? yieldSum.toLocaleString('ja-JP') : '0')
            : '-';
    }
}
window.refreshCpPlanLeftSummary = refreshCpPlanLeftSummary;

function withPreservedCpPanelScroll(fn) {
    const leftPanel = document.getElementById('cpLeftPanel');
    const rightPanel = document.getElementById('cpRightPanel');
    const leftTop = leftPanel ? leftPanel.scrollTop : 0;
    const rightTop = rightPanel ? rightPanel.scrollTop : 0;
    const rightLeft = rightPanel ? rightPanel.scrollLeft : 0;
    window._cpPanelHeightSyncing = true;
    try {
        fn();
    } finally {
        window._cpPanelHeightSyncing = false;
    }
    // 行高リセットでブラウザが先頭へ飛ばしても、同期直前の位置へ戻す
    if (leftPanel && Math.abs(leftPanel.scrollTop - leftTop) > 1) leftPanel.scrollTop = leftTop;
    if (rightPanel) {
        if (Math.abs(rightPanel.scrollTop - rightTop) > 1) rightPanel.scrollTop = rightTop;
        if (Math.abs(rightPanel.scrollLeft - rightLeft) > 1) rightPanel.scrollLeft = rightLeft;
    }
}

let cpSyncRowHeightsTimer = null;
function syncAllRowHeights() {
    withPreservedCpPanelScroll(function () {
        cpPlans.forEach(plan => {
            const leftWrap = document.getElementById('cpLeftCardWrap_' + plan.id);
            const leftCard = document.getElementById('cpLeftCard_' + plan.id);
            const leftEl = leftWrap || leftCard;
            const rightRow = document.querySelector('#cpTableBody tr[data-plan-id="' + plan.id + '"]');
            if (leftEl && rightRow) {
                // リセットしてから計算
                leftEl.style.height = 'auto';
                if (leftCard && leftWrap) leftCard.style.height = 'auto';
                rightRow.style.height = 'auto';
                const leftH = leftEl.offsetHeight;
                const rightH = rightRow.offsetHeight;
                const maxH = Math.max(leftH, rightH);
                leftEl.style.height = maxH + 'px';
                rightRow.style.height = maxH + 'px';
            }
        });
        // 左の「＋品種を追加」分を右にも合わせ、スクロール量のズレを防ぐ
        ensureCpRightScrollSpacer_();
    });
}

/** 高さ同期を間引き（品種が多いときの連続呼び出しでスクロールを阻害しない） */
function scheduleSyncAllRowHeights(delayMs) {
    const delay = delayMs == null ? 60 : delayMs;
    if (cpSyncRowHeightsTimer) clearTimeout(cpSyncRowHeightsTimer);
    cpSyncRowHeightsTimer = setTimeout(() => {
        cpSyncRowHeightsTimer = null;
        // ユーザー操作中は少し待って再スケジュール
        if (window._cpPanelUserScrolling) {
            scheduleSyncAllRowHeights(120);
            return;
        }
        syncAllRowHeights();
    }, delay);
}

/** 右パネル下端に左パネルの追加ボタン相当の余白を置く */
function ensureCpRightScrollSpacer_() {
    const table = document.getElementById('cpTable');
    const tbody = document.getElementById('cpTableBody');
    if (!table || !tbody) return;

    let spacer = document.getElementById('cpRightScrollSpacer');
    if (!spacer) {
        spacer = document.createElement('tbody');
        spacer.id = 'cpRightScrollSpacer';
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 108; // 18ヶ月 × 6半旬
        td.style.cssText = 'padding:0; border:none; height:0; line-height:0;';
        td.innerHTML = '<div id="cpRightScrollSpacerInner" style="height:0;"></div>';
        tr.appendChild(td);
        spacer.appendChild(tr);
        table.appendChild(spacer);
    }
    const inner = document.getElementById('cpRightScrollSpacerInner');
    const btn = document.getElementById('cpAddVarietyCardBtn');
    const pop = document.getElementById('cpQuickVarietyPopover');
    let h = 0;
    if (btn) h += btn.offsetHeight + 12;
    if (pop) h += pop.offsetHeight + 4;
    if (inner) inner.style.height = Math.max(0, h) + 'px';
}

/** 保留中のスクロール位置復元をキャンセルし、しばらく高さ同期の巻き戻しを抑止 */
function invalidateCpScrollPreserve_(holdMs) {
    window._cpScrollPreserveGen = (window._cpScrollPreserveGen || 0) + 1;
    window._cpPanelUserScrolling = true;
    if (window._cpPanelUserScrollTimer) clearTimeout(window._cpPanelUserScrollTimer);
    window._cpPanelUserScrollTimer = setTimeout(() => {
        window._cpPanelUserScrolling = false;
        window._cpPanelUserScrollTimer = null;
    }, holdMs == null ? 400 : holdMs);
}

function markCpPanelUserScrolling_() {
    invalidateCpScrollPreserve_(400);
}

function setupCpPlanPanelScrollSync() {
    const leftPanel = document.getElementById('cpLeftPanel');
    const rightPanel = document.getElementById('cpRightPanel');
    if (!leftPanel || !rightPanel) return;

    // 旧 onscroll ハンドラを除去（二重同期の原因）
    leftPanel.onscroll = null;
    rightPanel.onscroll = null;

    if (leftPanel.dataset.scrollSyncBound === '1') return;

    let syncing = false;
    const syncTop = function (source, target) {
        if (syncing) return;
        // 高さ合わせ中に相手側へ書くと、操作中の位置が飛ぶ
        if (window._cpPanelHeightSyncing) return;
        syncing = true;
        markCpPanelUserScrolling_();
        // 行高さを揃えた前提なので、比例ではなく同じ scrollTop で同期する
        // （比例同期は高さ補正のたびに位置が巻き戻る原因だった）
        const next = source.scrollTop;
        if (Math.abs(target.scrollTop - next) > 0.5) {
            target.scrollTop = next;
        }
        requestAnimationFrame(function () { syncing = false; });
    };
    leftPanel.addEventListener('scroll', function () {
        syncTop(leftPanel, rightPanel);
    }, { passive: true });
    rightPanel.addEventListener('scroll', function () {
        syncTop(rightPanel, leftPanel);
    }, { passive: true });
    // スクロール開始時点で復元をキャンセル（scroll 発火前の高さ同期に負けない）
    ['wheel', 'touchstart', 'pointerdown'].forEach(function (evt) {
        leftPanel.addEventListener(evt, markCpPanelUserScrolling_, { passive: true });
        rightPanel.addEventListener(evt, markCpPanelUserScrolling_, { passive: true });
    });
    leftPanel.dataset.scrollSyncBound = '1';
    rightPanel.dataset.scrollSyncBound = '1';
}

/** 追加直後に対象カードが見える位置へスクロール */
function scrollCpPanelsToPlan_(planId, options) {
    const opts = options || {};
    const leftPanel = document.getElementById('cpLeftPanel');
    const rightPanel = document.getElementById('cpRightPanel');
    const leftEl = document.getElementById('cpLeftCardWrap_' + planId)
        || document.getElementById('cpLeftCard_' + planId);
    if (!leftPanel || !leftEl) return;

    // 直後の高さ同期が位置を戻さないよう、しばらく保護（保留中の restore も無効化）
    invalidateCpScrollPreserve_(900);

    const align = function () {
        try {
            const panelRect = leftPanel.getBoundingClientRect();
            const elRect = leftEl.getBoundingClientRect();
            const delta = (elRect.top - panelRect.top) - (opts.margin == null ? 8 : opts.margin);
            const nextTop = Math.max(0, leftPanel.scrollTop + delta);
            leftPanel.scrollTop = nextTop;
            if (rightPanel) rightPanel.scrollTop = nextTop;
        } catch (e) { }
    };
    requestAnimationFrame(() => {
        align();
        requestAnimationFrame(align);
    });
}

function waitForCpPlanLayoutReady() {
    return new Promise(resolve => {
        requestAnimationFrame(() => {
            syncLeftHeaderHeight();
            syncAllRowHeights();
            requestAnimationFrame(() => {
                const leftPanel = document.getElementById('cpLeftPanel');
                const rightPanel = document.getElementById('cpRightPanel');
                if (leftPanel) leftPanel.style.overflowY = 'auto';
                if (rightPanel) rightPanel.style.overflowY = 'auto';
                setupCpPlanPanelScrollSync();
                // 読み込み直後の自動高さ合わせが、ユーザーのスクロールを奪わないようにする
                invalidateCpScrollPreserve_(2000);
                requestAnimationFrame(resolve);
            });
        });
    });
}

let pendingCroptypeData = null;

function searchCroptypeWeb() {
    const crop = getCpVal('cpCrop');
    const variety = getCpVal('cpVariety');
    const climate = document.getElementById('cpClimate') ? document.getElementById('cpClimate').value : '';

    if (!crop || !variety) {
        alert("作物と品種を選択してから検索してください。");
        return;
    }

    let query = `${crop} ${variety} 作型`;
    if (climate) query += ` ${climate}`;

    const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    window.open(url, '_blank');
}

function describeCroptypePeriodLabel(item) {
    if (!item) return '作型未設定';
    const season = String(item.season || '').trim();
    if (season) return season;
    const harvestSeason = String(item.harvestSeason || '').trim();
    if (harvestSeason) return harvestSeason;

    const monthFromCells = (arr) => {
        const idxs = normalizeCroptypeCellIndices(arr);
        if (!idxs.length) return '';
        const months = Array.from(new Set(idxs.map(i => Math.floor(Math.max(0, i) / 6) + 1)))
            .filter(m => m >= 1 && m <= 12)
            .sort((a, b) => a - b);
        if (!months.length) return '';
        if (months.length === 1) return months[0] + '月';
        return months[0] + '〜' + months[months.length - 1] + '月';
    };
    const sow = monthFromCells(item.sowing);
    const plant = monthFromCells(item.planting);
    const harvest = monthFromCells(item.harvesting);
    const parts = [];
    if (sow) parts.push('播種' + sow);
    if (plant) parts.push('定植' + plant);
    if (harvest) parts.push('収穫' + harvest);
    return parts.length ? parts.join(' / ') : '時期未設定';
}

function croptypeScheduleFingerprint(item) {
    const norm = (arr) => {
        const idxs = (typeof normalizeCroptypeCellIndices === 'function')
            ? normalizeCroptypeCellIndices(arr)
            : (Array.isArray(arr) ? arr : []);
        return JSON.stringify(idxs.slice().sort((a, b) => a - b));
    };
    return [
        norm(item && item.sowing),
        norm(item && item.planting),
        norm(item && item.harvesting)
    ].join('|');
}

function parseCroptypeHistoryList(val) {
    if (Array.isArray(val)) {
        return val.map(v => String(v == null ? '' : v).trim()).filter(Boolean);
    }
    const s = String(val == null ? '' : val).trim();
    if (!s) return [];
    if (s.charAt(0) === '[') {
        try {
            const arr = JSON.parse(s);
            if (Array.isArray(arr)) {
                return arr.map(v => String(v == null ? '' : v).trim()).filter(Boolean);
            }
        } catch (e) { /* fall through */ }
    }
    return s.split(/[,、／/|]/).map(v => v.trim()).filter(Boolean);
}

function mergeCroptypeHistoryLists() {
    const set = new Set();
    for (let i = 0; i < arguments.length; i++) {
        parseCroptypeHistoryList(arguments[i]).forEach(v => set.add(v));
    }
    const arr = Array.from(set);
    const allNumeric = arr.every(v => /^\d{4}$/.test(v));
    if (allNumeric) arr.sort((a, b) => Number(a) - Number(b));
    else arr.sort((a, b) => a.localeCompare(b, 'ja'));
    return arr;
}

function formatCroptypeHistoryLabel(list, emptyLabel) {
    const arr = parseCroptypeHistoryList(list);
    return arr.length ? arr.join('、') : (emptyLabel || '未登録');
}

function collectCroptypePickCandidates(crop, variety) {
    const list = (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) ? cpMasterData.croptypesDB : [];
    if (!crop || !variety) return [];
    const climate = document.getElementById('cpClimate') ? document.getElementById('cpClimate').value : '';
    const locationClimates = getLocationClimates(getCpVal('cpLocation'));
    const grouped = new Map();

    list.forEach((db, index) => {
        if (!db) return;
        if (String(db.crop || '') !== String(crop)) return;
        if (String(db.variety || '') !== String(variety)) return;
        const climateMatch = isCroptypeClimateMatch(db.climate, climate, locationClimates);
        const key = [
            String(db.climate || '').trim(),
            croptypeScheduleFingerprint(db)
        ].join('\t');

        if (grouped.has(key)) {
            const g = grouped.get(key);
            g.indexes.push(index);
            g.climateMatch = g.climateMatch || !!climateMatch;
            g.item.years = mergeCroptypeHistoryLists(g.item.years, db.years, db.year);
            g.item.locations = mergeCroptypeHistoryLists(g.item.locations, db.locations, db.location);
            g.item.fieldConditions = mergeCroptypeHistoryLists(g.item.fieldConditions, db.fieldConditions, db.fieldCondition);
            if (!g.item.fileUrl && db.fileUrl) g.item.fileUrl = db.fileUrl;
            if (!g.item.maker && db.maker) g.item.maker = db.maker;
            if (!g.item.grainCount && db.grainCount) g.item.grainCount = db.grainCount;
            if (!g.item.season && db.season) g.item.season = db.season;
            if (!g.item.harvestSeason && db.harvestSeason) g.item.harvestSeason = db.harvestSeason;
        } else {
            grouped.set(key, {
                item: Object.assign({}, db, {
                    years: mergeCroptypeHistoryLists(db.years, db.year),
                    locations: mergeCroptypeHistoryLists(db.locations, db.location),
                    fieldConditions: mergeCroptypeHistoryLists(db.fieldConditions, db.fieldCondition)
                }),
                index: index,
                indexes: [index],
                climateMatch: !!climateMatch
            });
        }
    });

    const matches = Array.from(grouped.values());
    matches.sort((a, b) => {
        if (a.climateMatch !== b.climateMatch) return a.climateMatch ? -1 : 1;
        const ca = String(a.item.climate || '').localeCompare(String(b.item.climate || ''), 'ja');
        if (ca !== 0) return ca;
        return describeCroptypePeriodLabel(a.item).localeCompare(describeCroptypePeriodLabel(b.item), 'ja');
    });
    return matches;
}

function getCpPlanContextForCroptypePick() {
    return {
        year: getCpVal('cpYear') || '',
        location: getCpVal('cpLocation') || '',
        climate: document.getElementById('cpClimate') ? document.getElementById('cpClimate').value : '',
        fieldCondition: getCpVal('cpFieldCondition') || '露地',
        crop: getCpVal('cpCrop') || '',
        variety: getCpVal('cpVariety') || ''
    };
}

function openCroptypePickModal() {
    const crop = getCpVal('cpCrop');
    const variety = getCpVal('cpVariety');
    if (!crop || !variety) {
        alert('作物と品種を選択してから読み込んでください。');
        return;
    }
    checkCroptypeDB();
    const modal = document.getElementById('cpCroptypePickModal');
    if (!modal) {
        alert('作型選択画面の読み込み中です。数秒待ってから再度お試しください。');
        return;
    }
    const candidates = collectCroptypePickCandidates(crop, variety);
    if (!candidates.length) {
        alert('該当する品種の作型データがマスタに見つかりませんでした。手動で行を追加してください。');
        return;
    }
    window._cpCroptypePickCandidates = candidates;
    renderCroptypePickModal();
    modal.style.display = 'flex';
}

function closeCroptypePickModal() {
    const modal = document.getElementById('cpCroptypePickModal');
    if (modal) modal.style.display = 'none';
}

function renderCroptypePickModal() {
    const ctx = getCpPlanContextForCroptypePick();
    const contextEl = document.getElementById('cpCroptypePickContext');
    const listEl = document.getElementById('cpCroptypePickList');
    const countEl = document.getElementById('cpCroptypePickCount');
    const candidates = Array.isArray(window._cpCroptypePickCandidates) ? window._cpCroptypePickCandidates : [];

    if (contextEl) {
        contextEl.innerHTML =
            `<strong>今回の計画条件</strong>　` +
            `年度: <strong>${escapeCpHtmlAttr(ctx.year || '未設定')}</strong>　` +
            `拠点: <strong>${escapeCpHtmlAttr(ctx.location || '未設定')}</strong>　` +
            `産地: <strong>${escapeCpHtmlAttr(ctx.climate || '未選択')}</strong>　` +
            `圃場条件: <strong>${escapeCpHtmlAttr(ctx.fieldCondition || '未設定')}</strong><br>` +
            `対象品種: <strong>${escapeCpHtmlAttr(ctx.crop)}</strong> / <strong>${escapeCpHtmlAttr(ctx.variety)}</strong>`;
    }

    if (countEl) countEl.textContent = `${candidates.length} 件の作型`;

    if (!listEl) return;
    if (!candidates.length) {
        listEl.innerHTML = '<div style="text-align:center; color:#999; padding:24px; font-size:13px;">該当する作型がありません。</div>';
        return;
    }

    listEl.innerHTML = '';
    candidates.forEach((entry, i) => {
        const item = entry.item;
        const croptypeLabel = describeCroptypePeriodLabel(item);
        const climate = String(item.climate || '').trim() || '産地未設定';
        const yearsLabel = formatCroptypeHistoryLabel(item.years, '未登録');
        const locationsLabel = formatCroptypeHistoryLabel(item.locations, '未登録');
        const fieldCondLabel = formatCroptypeHistoryLabel(item.fieldConditions, '未登録');
                const matchBadge = entry.climateMatch
            ? '<span style="font-size:10px; color:#fff; background:#43A047; padding:1px 6px; border-radius:10px; margin-left:4px;">産地一致</span>'
            : '<span style="font-size:10px; color:#888; background:#eee; padding:1px 6px; border-radius:10px; margin-left:4px;">産地違い</span>';
        const varAlertBadge = (window.PassionMapAlerts && typeof window.PassionMapAlerts.buildVarietyBadgeHtml === 'function')
            ? window.PassionMapAlerts.buildVarietyBadgeHtml(item.crop || ctx.crop, item.variety || ctx.variety)
            : '';
        const row = document.createElement('label');
        row.style.cssText = entry.climateMatch
            ? 'display:block; padding:10px; margin-bottom:8px; background:#fff; border:2px solid #FFB74D; border-radius:8px; cursor:pointer;'
            : 'display:block; padding:10px; margin-bottom:8px; background:#fff; border:1px solid #ddd; border-radius:8px; cursor:pointer;';
        row.innerHTML = `
            <div style="display:flex; gap:8px; align-items:flex-start;">
              <input type="checkbox" class="cp-croptype-pick-cb" data-pick-index="${i}" ${entry.climateMatch ? 'checked' : ''} style="margin-top:3px; flex-shrink:0;">
              <div style="flex:1; min-width:0;">
                <div style="font-size:14px; font-weight:bold; color:#333;">
                  ${escapeCpHtmlAttr(item.variety || ctx.variety)}
                  ${matchBadge}${varAlertBadge}
                </div>
                <div style="margin-top:4px; font-size:12px; color:#555; line-height:1.5;">
                  <div><span style="color:#888;">作型</span>　<strong>${escapeCpHtmlAttr(croptypeLabel)}</strong></div>
                  <div style="display:flex; flex-wrap:wrap; gap:8px 14px; margin-top:2px;">
                    <span><span style="color:#888;">拠点名（実績）</span>　${escapeCpHtmlAttr(locationsLabel)}</span>
                    <span><span style="color:#888;">産地</span>　${escapeCpHtmlAttr(climate)}</span>
                    <span><span style="color:#888;">圃場条件（実績）</span>　${escapeCpHtmlAttr(fieldCondLabel)}</span>
                    <span><span style="color:#888;">登録年度（実績）</span>　${escapeCpHtmlAttr(yearsLabel)}</span>
                  </div>
                </div>
                ${buildCroptypeMiniCalendarHtml(item)}
                <div style="margin-top:4px; font-size:10px; color:#999;">
                  播種 ${normalizeCroptypeCellIndices(item.sowing).length}半旬 /
                  定植 ${normalizeCroptypeCellIndices(item.planting).length}半旬 /
                  収穫 ${normalizeCroptypeCellIndices(item.harvesting).length}半旬
                </div>
              </div>
            </div>
        `;
        listEl.appendChild(row);
    });
}

function setAllCroptypePickChecks(checked) {
    document.querySelectorAll('#cpCroptypePickList .cp-croptype-pick-cb').forEach(cb => {
        cb.checked = !!checked;
    });
}

function addSelectedCroptypesToPlan() {
    const candidates = Array.isArray(window._cpCroptypePickCandidates) ? window._cpCroptypePickCandidates : [];
    const selected = [];
    document.querySelectorAll('#cpCroptypePickList .cp-croptype-pick-cb:checked').forEach(cb => {
        const idx = parseInt(cb.getAttribute('data-pick-index'), 10);
        if (!isNaN(idx) && candidates[idx]) selected.push(candidates[idx].item);
    });
    if (!selected.length) {
        alert('追加する作型にチェックを入れてください。');
        return;
    }

    let added = 0;
    selected.forEach(item => {
        if (addCpPlanRow({ croptypeData: item, silentHistory: true })) added += 1;
    });
    closeCroptypePickModal();
    if (added > 0 && typeof pushCpEditHistory === 'function') pushCpEditHistory();
    if (added > 0) {
        if (typeof customAlert === 'function') customAlert(`${added}件の作型を計画に追加しました。`);
        else alert(`${added}件の作型を計画に追加しました。`);
    }
}

/** @deprecated openCroptypePickModal を使用 */
function loadAndAddCroptype() {
    openCroptypePickModal();
}
window.openCroptypePickModal = openCroptypePickModal;
window.closeCroptypePickModal = closeCroptypePickModal;
window.setAllCroptypePickChecks = setAllCroptypePickChecks;
window.addSelectedCroptypesToPlan = addSelectedCroptypesToPlan;
window.loadAndAddCroptype = loadAndAddCroptype;

/** 作物・品種に合う登録済み作型を、産地の条件つきで1件探す */
function findCpCroptypeFor_(crop, variety) {
    const climate = document.getElementById('cpClimate') ? document.getElementById('cpClimate').value : '';
    const locationClimates = getLocationClimates(getCpVal('cpLocation'));
    if (!crop || !variety) return null;

    if (cpMasterData && cpMasterData.croptypesDB) {
        const candidates = cpMasterData.croptypesDB.filter(db =>
            db.crop === crop &&
            db.variety === variety &&
            isCroptypeClimateMatch(db.climate, climate, locationClimates)
        );

        let found = null;
        if (climate) {
            found = candidates.find(db => String(db.climate || '').trim() === climate) || candidates[0] || null;
        } else if (locationClimates.length) {
            // 拠点産地の並び順を優先
            for (const locClimate of locationClimates) {
                found = candidates.find(db => String(db.climate || '').trim() === locClimate);
                if (found) break;
            }
            if (!found) found = candidates[0] || null;
        } else {
            found = candidates[0] || null;
        }
        return found;
    }
    return null;
}

function checkCroptypeDB() {
    const crop = getCpVal('cpCrop');
    const variety = getCpVal('cpVariety');

    pendingCroptypeData = null;

    if (!crop || !variety) return;

    pendingCroptypeData = findCpCroptypeFor_(crop, variety);

    // 作型ファイルリンクなどがあれば更新
    const linkArea = document.getElementById('varietyFileLinkArea');
    if (linkArea) {
        if (pendingCroptypeData && pendingCroptypeData.fileUrl) {
            linkArea.innerHTML = `<a href="${pendingCroptypeData.fileUrl}" target="_blank" style="color:#1565c0;">📄 作型表</a>`;
        } else {
            linkArea.innerHTML = '';
        }
    }
}

function addCpPlanRow(options) {
    const opts = options || {};
    const croptypeData = (opts.croptypeData !== undefined) ? opts.croptypeData : pendingCroptypeData;
    const location = getCpVal('cpLocation');
    const activeCrop = normCpCrop_(getCpVal('cpCrop'));
    const crop = normCpCrop_(opts.crop) || activeCrop;
    const isActiveCrop = crop === activeCrop;
    const variety = opts.variety || getCpVal('cpVariety');
    const fieldCondition = getCpVal('cpFieldCondition') || '露地';
    if (!crop || !variety) {
        alert("作物と品種を選択または入力してください。");
        return false;
    }

    // 手入力作物・品種は次回以降の選択肢に残す（作物＋産地に紐づけ）
    rememberCustomCrop(crop);
    const climatesForCandidate = resolveCpClimatesForSave();
    registerVarietyCandidateLocal(crop, variety, climatesForCandidate, croptypeData || {
        sowing: [], planting: [], harvesting: [], fileUrl: ''
    });

    // 作物ごとの栽培パラメーター
    const holes = getCpCropParam_(crop, 'holes') || 128;
    const rows = getCpCropParam_(crop, 'rows') || 1;
    const pSpace = getCpCropParam_(crop, 'pSpace') || 30;
    const rSpace = getCpCropParam_(crop, 'rSpace') || 150;
    const yieldPerPlant = getCpCropParam_(crop, 'yieldPerPlant') || 1;
    const itemsPerPack = getCpCropParam_(crop, 'itemsPerPack') || 1;

    // スプレッドシートの品種マスタ（栽培計画マスタ）へも追記
    syncVarietyToMasterDB(crop, variety, {
        holes: holes,
        rows: rows,
        pSpace: pSpace,
        rSpace: rSpace,
        yieldPerSeedling: yieldPerPlant,
        itemsPerPack: itemsPerPack
    });

    const plan = {
        id: 'plan_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
        location: location,
        crop: crop,
        variety: variety,
        fieldCondition: fieldCondition,
        holes: holes,
        rows: rows,
        pSpace: pSpace,
        rSpace: rSpace,
        yieldPerPlant: yieldPerPlant,
        itemsPerPack: itemsPerPack,
        // Default row parameters
        areaA: 0,
        yieldRate: getCpCropParam_(crop, 'yieldRate') || 0.9,
        seedlingSuccess: getCpCropParam_(crop, 'seedlingSuccess') || 0.9,
        harvestRatios: [],
        trays: 0,
        yield: 0,
        inputMode: 'area'
    };

    if (croptypeData) {
        plan.sowing = croptypeData.sowing ? [...croptypeData.sowing] : [];
        plan.planting = croptypeData.planting ? [...croptypeData.planting] : [];
        plan.harvesting = croptypeData.harvesting ? [...croptypeData.harvesting] : [];
        plan.fileUrl = croptypeData.fileUrl || '';
        if (croptypeData.climate) plan.climate = croptypeData.climate;
    } else {
        plan.sowing = [];
        plan.planting = [];
        plan.harvesting = [];
        plan.fileUrl = '';
    }

    // 空のスターターカードがあれば、最初の1件はそこに上書き
    const blankIdx = cpPlans.findIndex(p => p && (p.isBlankStarter || !String(p.variety || '').trim()));
    if (blankIdx >= 0 && !opts.forceNewRow) {
        const blankId = cpPlans[blankIdx].id;
        const blankCard = document.getElementById('cpLeftCard_' + blankId);
        const blankTr = document.querySelector(`#cpTableBody tr[data-plan-id="${blankId}"]`);
        if (blankCard) blankCard.remove();
        if (blankTr) blankTr.remove();
        plan.id = blankId;
        plan.isBlankStarter = false;
        if (cpPlans[blankIdx].fieldIds && cpPlans[blankIdx].fieldIds.length) {
            plan.fieldIds = cpPlans[blankIdx].fieldIds.slice();
        }
        if (cpPlans[blankIdx].areaA) plan.areaA = cpPlans[blankIdx].areaA;
        cpPlans[blankIdx] = plan;
    } else {
        cpPlans.push(plan);
    }

    applyCpPendingFieldAttach(plan);
    renderCpPlanRow(plan);
    updateRowCalculations(plan.id);
    // 追加済みは複数選択セットから外す
    if (isActiveCrop) {
        try { getCpPendingVarietySet_().delete(String(variety)); } catch (e) { }
        // ステップ3の品種候補を即更新（選択中の品種は維持）
        updateVarietyList();
        setChoiceValue('cpVariety', variety, true);
    } else {
        const st = cpNormalCropStates[crop];
        if (st && Array.isArray(st.pending)) st.pending = st.pending.filter(v => String(v) !== String(variety));
        if (cpNormalCrops.indexOf(crop) < 0) cpNormalCrops.push(crop);
        renderCpNormalCropUi_();
    }

    // UI改善: 作型を追加後、ペイント領域を広くするために初期設定を格納
    // 複数追加の途中は keepSettingsOpen で開いたままにする
    if (!opts.keepSettingsOpen) {
        if (typeof setCpInitialSettingsOpen === 'function') setCpInitialSettingsOpen(false);
        else if (typeof openCpStep === 'function') openCpStep(0);
        else {
            for (let i = 1; i <= 3; i++) {
                const el = document.getElementById('cpStep' + i);
                if (el) el.open = false;
            }
        }
    }
    if (typeof ensureCpAddVarietyBtn === 'function') ensureCpAddVarietyBtn();
    if (!opts.silentHistory && typeof pushCpEditHistory === 'function') pushCpEditHistory();
    if (typeof refreshCpStepNextButtons === 'function') refreshCpStepNextButtons();
    // 高さ合わせのあとに新カードへスクロール（先に高さ同期すると古い位置復元と競合する）
    if (!opts.skipScroll) {
        setupCpPlanPanelScrollSync();
        invalidateCpScrollPreserve_(800);
        setTimeout(() => {
            syncAllRowHeights();
            scrollCpPanelsToPlan_(plan.id);
        }, 60);
    }
    return true;
}

/** 新規作成時の空の品種カード（作物・品種未設定でも1枚出しておく） */
function addBlankCpPlanRow(options) {
    const opts = options || {};
    const location = getCpVal('cpLocation') || '';
    const crop = getCpVal('cpCrop') || '';
    const fieldCondition = getCpVal('cpFieldCondition') || '露地';
    const holes = getCpVal('cpTrayHoles', true) || 128;
    const rows = getCpVal('cpRows', true) || 1;
    const pSpace = getCpVal('cpPlantSpacing', true) || 30;
    const rSpace = getCpVal('cpRidgeSpacing', true) || 150;
    const yieldPerPlant = getCpVal('cpYieldPerPlant', true) || 1;
    const itemsPerPack = getCpVal('cpItemsPerPack', true) || 1;
    const areaDefault = (opts.areaA != null && opts.areaA !== '')
        ? Number(opts.areaA) || 0
        : 0;

    const plan = {
        id: 'plan_' + Date.now() + '_blank',
        location: location,
        crop: crop,
        variety: '',
        fieldCondition: fieldCondition,
        holes: holes,
        rows: rows,
        pSpace: pSpace,
        rSpace: rSpace,
        yieldPerPlant: yieldPerPlant,
        itemsPerPack: itemsPerPack,
        areaA: areaDefault,
        yieldRate: getCpVal('cpYieldRate', true) || 0.9,
        seedlingSuccess: getCpVal('cpSeedlingSuccess', true) || 0.9,
        harvestRatios: [],
        trays: 0,
        yield: 0,
        inputMode: 'area',
        sowing: [],
        planting: [],
        harvesting: [],
        fileUrl: '',
        isBlankStarter: true
    };

    cpPlans.push(plan);
    applyCpPendingFieldAttach(plan);
    renderCpPlanRow(plan);
    if (typeof window.updateRowCalculations === 'function') {
        window.updateRowCalculations(plan.id);
    } else if (typeof updateRowCalculations === 'function') {
        updateRowCalculations(plan.id);
    }
    return plan;
}

/** カードが0件のときだけ空白カードを1枚用意する（現在は自動追加しない） */
function ensureStarterCpPlanRow() {
    return null;
}

/** 空白スターターカードへ、上部で選んだ作物・拠点を反映 */
function syncCropToBlankStarterCards() {
    if (!Array.isArray(cpPlans) || !cpPlans.length) return;
    const crop = getCpVal('cpCrop') || '';
    const location = getCpVal('cpLocation') || '';
    cpPlans.forEach(plan => {
        if (!plan) return;
        const isBlank = plan.isBlankStarter || !String(plan.variety || '').trim();
        if (!isBlank) return;
        let dirty = false;
        if (crop && plan.crop !== crop) {
            plan.crop = crop;
            dirty = true;
        }
        if (location && plan.location !== location) {
            plan.location = location;
            dirty = true;
        }
        if (dirty) {
            const card = document.getElementById('cpLeftCard_' + plan.id);
            if (card) {
                const cropBadge = card.querySelector('span[style*="background:#1976D2"]');
                if (cropBadge) cropBadge.textContent = plan.crop || '作物未設定';
            }
            refreshCpPlanVarietySelect(plan.id);
        }
    });
}
window.addBlankCpPlanRow = addBlankCpPlanRow;
window.ensureStarterCpPlanRow = ensureStarterCpPlanRow;
window.syncCropToBlankStarterCards = syncCropToBlankStarterCards;

/** 初期設定（年度・拠点・作物）が揃っているか */
function isCpInitialSettingsReady() {
    const year = getCpVal('cpYear');
    const location = getCpVal('cpLocation');
    const crop = getCpVal('cpCrop');
    return !!(String(year || '').trim() && String(location || '').trim() && String(crop || '').trim());
}

function closeCpQuickVarietyPopover() {
    const pop = document.getElementById('cpQuickVarietyPopover');
    if (pop) pop.remove();
    document.removeEventListener('mousedown', onCpQuickVarietyPopoverOutside, true);
}

function onCpQuickVarietyPopoverOutside(e) {
    const pop = document.getElementById('cpQuickVarietyPopover');
    const btn = document.getElementById('cpAddVarietyCardBtn');
    if (!pop) return;
    if (pop.contains(e.target)) return;
    if (btn && btn.contains(e.target)) return;
    closeCpQuickVarietyPopover();
}

function addVarietyCardFromPick(variety) {
    const v = String(variety || '').trim();
    if (!v) return;
    closeCpQuickVarietyPopover();
    const crop = getCpVal('cpCrop');
    if (!crop) return;
    if (typeof setChoiceValue === 'function') setChoiceValue('cpVariety', v, true);
    else if (typeof setCpVal === 'function') setCpVal('cpVariety', v);
    if (typeof checkCroptypeDB === 'function') checkCroptypeDB();
    addCpPlanRow({
        variety: v,
        croptypeData: (typeof pendingCroptypeData !== 'undefined' ? pendingCroptypeData : null)
    });
}

function openCpQuickVarietyPicker(anchorEl) {
    const crop = getCpVal('cpCrop');
    if (!crop || crop === 'custom') {
        alert('先に作物を選択してください。');
        if (typeof setCpInitialSettingsOpen === 'function') {
            setCpInitialSettingsOpen(true, { openStep: 1, openDefaultStep: true });
        }
        return;
    }
    const opts = (typeof getVarietyOptionsForCrop === 'function') ? getVarietyOptionsForCrop(crop) : [];

    closeCpQuickVarietyPopover();
    const pop = document.createElement('div');
    pop.id = 'cpQuickVarietyPopover';
    pop.style.cssText = 'position:relative; z-index:30; background:#fff; border:1px solid #1976D2; border-radius:8px; box-shadow:0 4px 14px rgba(0,0,0,0.2); padding:8px; width:100%; max-height:260px; overflow:auto; box-sizing:border-box; margin:0 0 4px;';
    const head = document.createElement('div');
    head.style.cssText = 'display:flex; align-items:center; gap:4px; margin-bottom:6px;';
    const title = document.createElement('div');
    title.textContent = '品種を選択';
    title.style.cssText = 'font-size:11px; font-weight:bold; color:#1565C0; flex:1; min-width:0;';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.title = '閉じる';
    closeBtn.setAttribute('aria-label', '品種選択を閉じる');
    closeBtn.style.cssText = 'flex-shrink:0; width:20px; height:20px; padding:0; border:none; background:transparent; color:#546E7A; font-size:16px; font-weight:bold; line-height:1; cursor:pointer; border-radius:4px;';
    closeBtn.onclick = function (e) {
        e.preventDefault();
        e.stopPropagation();
        closeCpQuickVarietyPopover();
    };
    head.appendChild(title);
    head.appendChild(closeBtn);
    pop.appendChild(head);

    // 先頭に「＋新規追加」
    const addNewBtn = document.createElement('button');
    addNewBtn.type = 'button';
    addNewBtn.textContent = '＋ 新規追加';
    addNewBtn.style.cssText = 'display:block; width:100%; text-align:left; padding:8px; margin:0 0 6px; border:1px dashed #FFB74D; background:#FFF3E0; color:#E65100; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer;';
    addNewBtn.onclick = function () {
        closeCpQuickVarietyPopover();
        openVarietyMetaDialog({ mode: 'add', target: 'cp', crop: crop, addCardAfter: true });
    };
    pop.appendChild(addNewBtn);

    if (!opts.length) {
        const empty = document.createElement('div');
        empty.style.cssText = 'font-size:11px; color:#888; padding:4px 2px 2px;';
        empty.textContent = '登録済み品種がありません。上の「＋ 新規追加」から追加できます。';
        pop.appendChild(empty);
    } else {
        const groups = new Map();
        opts.forEach(v => {
            const meta = (typeof lookupVarietyMeta === 'function') ? lookupVarietyMeta(crop, v) : null;
            const maker = (meta && String(meta.maker || '').trim()) || '';
            const groupKey = maker || '__unregistered__';
            if (!groups.has(groupKey)) {
                groups.set(groupKey, {
                    key: groupKey,
                    displayName: maker || 'メーカー未設定',
                    isUnregistered: !maker,
                    items: []
                });
            }
            groups.get(groupKey).items.push({ variety: v, meta: meta });
        });

        const registeredKeys = Array.from(groups.keys())
            .filter(k => k !== '__unregistered__')
            .sort((a, b) => a.localeCompare(b, 'ja'));
        const orderedKeys = groups.has('__unregistered__')
            ? registeredKeys.concat(['__unregistered__'])
            : registeredKeys;

        orderedKeys.forEach(k => {
            const g = groups.get(k);
            const isUnreg = g.isUnregistered;
            const sec = document.createElement('div');
            sec.style.cssText = 'margin-bottom:6px;';

            const header = document.createElement('div');
            header.style.cssText = 'font-size:11px; font-weight:bold; color:' + (isUnreg ? '#c62828' : '#1565C0') + '; margin:6px 0 3px; padding:2px 6px; background:' + (isUnreg ? '#ffebee' : '#e3f2fd') + '; border-radius:4px; display:flex; justify-content:space-between; align-items:center;';
            header.innerHTML = `<span>${isUnreg ? '⚠️' : '🏢'} ${escapeCpHtmlAttr(g.displayName)}</span><span style="font-size:10px; font-weight:normal; opacity:0.85;">(${g.items.length}品種)</span>`;
            sec.appendChild(header);

            g.items.forEach(it => {
                const v = it.variety;
                const meta = it.meta;
                const b = document.createElement('button');
                b.type = 'button';
                const hasMaker = !!(meta && String(meta.maker || '').trim());
                const hasGrain = hasRegisteredGrainCount_(meta && meta.grainCount);
                const qAlerts = (window.PassionMapAlerts && typeof window.PassionMapAlerts.getVarietyAlerts === 'function')
                    ? window.PassionMapAlerts.getVarietyAlerts(crop, v)
                    : [];
                const qSev = qAlerts.length ? window.PassionMapAlerts.getMaxSeverity(qAlerts) : '';
                let mark = v;
                if (!hasMaker) mark += ' ⚠';
                if (!hasGrain) mark += ' 粒';
                if (qAlerts.length) mark += (qSev === 'high' ? ` 🚨${qAlerts.length}` : ` ⚠️${qAlerts.length}`);
                b.textContent = mark;
                const tips = [];
                if (hasMaker) tips.push('メーカー: ' + String(meta.maker));
                else tips.push('メーカー未登録（追加後に✎で登録できます）');
                if (hasGrain) {
                    const gl = formatGrainTypeLabel(meta && meta.grainCount);
                    if (gl) tips.push('粒数: ' + gl);
                } else {
                    tips.push('粒数未登録（追加後に✎で登録できます）');
                }
                if (qAlerts.length) {
                    tips.push('品種問題報告 ' + qAlerts.length + '件: ' + (qAlerts[0].category || qAlerts[0].text || ''));
                }
                b.title = tips.join(' ／ ');
                b.style.cssText = qSev === 'high'
                    ? 'display:block; width:100%; text-align:left; padding:6px 8px; margin:0 0 3px; border:1.5px solid #ef5350; background:#ffebee; color:#b71c1c; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer;'
                    : (qSev === 'warn'
                        ? 'display:block; width:100%; text-align:left; padding:6px 8px; margin:0 0 3px; border:1.5px solid #ffb74d; background:#fff3e0; color:#e65100; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer;'
                        : (!hasMaker
                            ? 'display:block; width:100%; text-align:left; padding:6px 8px; margin:0 0 3px; border:1px solid #ef9a9a; background:#fff8f8; color:#c62828; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer;'
                            : (!hasGrain
                                ? 'display:block; width:100%; text-align:left; padding:6px 8px; margin:0 0 3px; border:1px solid #ce93d8; background:#faf5ff; color:#6a1b9a; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer;'
                                : 'display:block; width:100%; text-align:left; padding:6px 8px; margin:0 0 3px; border:1px solid #bbdefb; background:#e3f2fd; color:#0d47a1; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer;')));
                b.onclick = function () { addVarietyCardFromPick(v); };
                sec.appendChild(b);
            });

            pop.appendChild(sec);
        });
    }
    const leftBody = document.getElementById('cpLeftBody');
    const btn = document.getElementById('cpAddVarietyCardBtn') || anchorEl;
    if (leftBody && btn && btn.parentNode === leftBody) {
        leftBody.insertBefore(pop, btn);
    } else if (leftBody) {
        leftBody.appendChild(pop);
    } else {
        document.body.appendChild(pop);
    }
    const panel = document.getElementById('cpLeftPanel');
    if (panel) {
        requestAnimationFrame(() => {
            try {
                panel.scrollTop = panel.scrollHeight;
                const rightPanel = document.getElementById('cpRightPanel');
                if (rightPanel) {
                    ensureCpRightScrollSpacer_();
                    const sMax = Math.max(0, panel.scrollHeight - panel.clientHeight);
                    const tMax = Math.max(0, rightPanel.scrollHeight - rightPanel.clientHeight);
                    rightPanel.scrollTop = sMax > 0 ? tMax : 0;
                }
            } catch (e) { }
        });
    }
    setTimeout(() => {
        document.addEventListener('mousedown', onCpQuickVarietyPopoverOutside, true);
    }, 0);
}

function onCpAddVarietyCardClick() {
    if (document.getElementById('cpQuickVarietyPopover')) {
        closeCpQuickVarietyPopover();
        return;
    }
    if (!isCpInitialSettingsReady()) {
        if (typeof setCpInitialSettingsOpen === 'function') {
            setCpInitialSettingsOpen(true, { openStep: 1, openDefaultStep: true });
        }
        return;
    }
    openCpQuickVarietyPicker(document.getElementById('cpAddVarietyCardBtn'));
}

/** 左パネル最下部に、カード相当サイズの＋を常時表示 */
function ensureCpAddVarietyBtn() {
    const leftBody = document.getElementById('cpLeftBody');
    if (!leftBody) return;
    let btn = document.getElementById('cpAddVarietyCardBtn');
    if (!btn) {
        btn = document.createElement('button');
        btn.id = 'cpAddVarietyCardBtn';
        btn.type = 'button';
        btn.title = '品種カードを追加';
        btn.setAttribute('aria-label', '品種カードを追加');
        btn.innerHTML = '<span style="font-size:28px; line-height:1; font-weight:bold;">＋</span>' +
            '<span style="font-size:11px; font-weight:bold; margin-top:4px;">品種を追加</span>';
        btn.style.cssText = 'display:flex; flex-direction:column; align-items:center; justify-content:center; width:100%; min-height:52px; margin:4px 0 8px; padding:6px 4px; box-sizing:border-box; background:#fff; color:#1565C0; border:2px dashed #1976D2; border-radius:6px; cursor:pointer; position:relative; z-index:2;';
        btn.onclick = onCpAddVarietyCardClick;
    } else {
        btn.onclick = onCpAddVarietyCardClick;
    }
    leftBody.appendChild(btn);
    const pop = document.getElementById('cpQuickVarietyPopover');
    if (pop && pop.parentNode === leftBody) leftBody.insertBefore(pop, btn);
    ensureCpRightScrollSpacer_();
}
window.ensureCpAddVarietyBtn = ensureCpAddVarietyBtn;
window.onCpAddVarietyCardClick = onCpAddVarietyCardClick;
window.addVarietyCardFromPick = addVarietyCardFromPick;
window.isCpInitialSettingsReady = isCpInitialSettingsReady;

function renderCpPlanRow(plan, options) {
    const opts = options || {};
    const tbody = document.getElementById('cpTableBody');
    const leftBody = document.getElementById('cpLeftBody');
    if (!tbody || !leftBody) return;

    // fieldIdsの初期化
    plan.fieldIds = plan.fieldIds || [];

    // --- 左パネル: 品種カード（作物・品種。枚数・面積はペイントマスで入力） ---
    let fileLinkHtml = '';
    if (plan.fileUrl) {
        let urls = plan.fileUrl.split(',');
        fileLinkHtml = urls.map(u => `<a href="${u.trim()}" target="_blank" style="font-size:10px; color:#1976d2; text-decoration:none;">📁</a>`).join(' ');
    }

    let card = document.createElement('div');
    card.id = 'cpLeftCard_' + plan.id;
    const qtyWord = (plan.holes === 1) ? '株' : '枚';
    card.style.cssText = 'padding:2px 3px 1px; background:#e3f2fd; border-bottom:1px solid #bbdefb; box-sizing:border-box;';
    card.innerHTML = `
        <div style="display:flex; align-items:center; gap:3px; min-height:16px;">
            <span style="background:#1976D2; color:#fff; padding:0 4px; border-radius:7px; font-size:9px; flex-shrink:0; font-weight:bold;">${escapeCpHtmlAttr(plan.crop || '作物未設定')}</span>
            ${fileLinkHtml}
            <span id="cpHarvestPeriodCount_${plan.id}" title="" style="display:none; flex-shrink:0; min-width:14px; height:14px; padding:0 4px; box-sizing:border-box; border-radius:7px; background:#FFE0B2; color:#E65100; border:1px solid #FFB74D; font-size:9px; font-weight:bold; line-height:12px; text-align:center; font-variant-numeric:tabular-nums;"></span>
            <span id="tagDisplay_${plan.id}" title="${escapeCpHtmlAttr(plan.tag || '')}" style="color:#e91e63; font-size:8px; font-weight:bold; margin-left:auto; min-width:0; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:right; letter-spacing:-0.04em;">${plan.tag || ''}</span>
            <button type="button" onclick="removeCpPlanRow('${plan.id}')" style="background:none; border:none; color:#d32f2f; cursor:pointer; font-size:13px; line-height:1; padding:0; width:14px; flex-shrink:0; font-weight:bold;">×</button>
        </div>
        <div style="margin-top:1px; min-width:0;">
            ${buildCpVarietySelectHtml(plan)}
        </div>
        <div style="margin-top:2px; display:flex; align-items:center; gap:3px;">
            <button type="button" id="cpCardDetailsBtn_${plan.id}" onclick="toggleCpCardDetails('${plan.id}')" title="詳細を開閉"
              style="flex:1; height:18px; padding:0 5px; font-size:9px; background:#fff; color:#1565C0; border:1px solid #90CAF9; border-radius:3px; cursor:pointer; font-weight:bold; white-space:nowrap;">詳細</button>
            <button type="button" id="cpCardAddBtn_${plan.id}" title="コピーして下に品種を追加" aria-label="品種カードをコピーして追加"
              onclick="copyCpPlanRow('${plan.id}')"
              style="width:28px; height:18px; box-sizing:border-box; background:#fff; color:#1565C0; border:1px dashed #1976D2; border-radius:3px; cursor:pointer; font-size:12px; font-weight:bold; line-height:1; padding:0; flex-shrink:0;">＋</button>
        </div>
        <div id="cpVarietyAlertBar_${plan.id}" style="display:none; margin-top:2px;"></div>
        <div id="cpTempCardWarn_${plan.id}" class="cp-temp-card-warn" style="display:none;"></div>
        <div id="cpCardDetails_${plan.id}" style="display:none; margin-top:3px; font-size:10px; flex-direction:column; gap:2px; background:#fff; padding:3px; border-radius:4px; border:1px solid #bbdefb; box-sizing:border-box;">
          <div id="cpSeedProcure_${plan.id}" style="font-size:9px; color:#bf360c; font-weight:bold; line-height:1.25;"></div>
          <div id="cpFinance_${plan.id}" style="font-size:9px; line-height:1.3; font-weight:bold;"></div>
          <div id="cpPlanGrainPick_${plan.id}" style="font-size:10px;"></div>
          <div id="fieldSelectContainer_${plan.id}" style="width:100%; font-size:10px; display:flex; flex-direction:column; gap:2px;">
             <button type="button" onclick="openFieldSelectMap('${plan.id}')" style="width:100%; height:20px; font-size:10px; padding:0; background:#2196F3; color:#fff; border:none; border-radius:3px; cursor:pointer; font-weight:bold;">🗺️ 圃場選択 (地図)</button>
             <div style="display:flex; justify-content:space-between; font-weight:bold; color:#e65100; margin-top:1px; font-size:9px;">
                <span>選択: <span id="selectedArea_${plan.id}">0</span>a</span>
                <span>あと: <span id="diffArea_${plan.id}">0</span>a</span>
             </div>
             <div id="selectedFieldNames_${plan.id}" style="font-size:9px; color:#666; max-height:36px; overflow-y:auto; line-height:1.2; background:#f9f9f9; padding:2px; border:1px solid #eee; border-radius:3px; word-break:break-all; box-sizing:border-box;">未選択</div>
          </div>
          <div class="cp-card-detail-rates" style="display:flex; flex-wrap:wrap; align-items:center; gap:3px;">
            <span>歩留:</span>
            <select id="yieldRate_${plan.id}" onchange="updateRowParams('${plan.id}')" style="width:52px; height:18px; font-size:11px; padding:0 1px; border:1px solid #ccc; border-radius:3px;">
              ${buildDecimalSelectOptions(1, plan.yieldRate != null ? plan.yieldRate : 0.9, false)}
            </select>
            <span style="margin-left:4px;">成功率:</span>
            <select id="seedlingSuccess_${plan.id}" onchange="updateRowParams('${plan.id}')" style="width:52px; height:18px; font-size:11px; padding:0 1px; border:1px solid #ccc; border-radius:3px;">
              ${buildDecimalSelectOptions(1, plan.seedlingSuccess != null ? plan.seedlingSuccess : 0.9, false)}
            </select>
          </div>
          <div style="color:#2e7d32; font-weight:bold; font-size:9px; line-height:1.25;">
            播種:<span id="calcTrays_${plan.id}">0</span><span id="unitTrays_${plan.id}">${qtyWord}</span>
            ／ 収穫:<span id="calcYield_${plan.id}">0</span>
          </div>
          <div style="display:flex; align-items:center; justify-content:space-between; gap:4px; font-size:9px; color:#555;">
            <span>株間: <b id="cardPSpace_${plan.id}">${plan.pSpace || '-'}</b>cm <span id="cardPSpaceCustomBadge_${plan.id}" style="display:${plan.pSpaceCustom ? 'inline-block' : 'none'}; background:#FFF3E0; color:#E65100; border:1px solid #FFB74D; border-radius:3px; padding:0 3px; font-size:8px; font-weight:bold;">個別</span></span>
            <button type="button" onclick="if(typeof openCpBottomTab==='function') openCpBottomTab('solar');" title="拠点の日射量から作型別の推奨株間を確認・反映" style="background:#FFF8E1; border:1px solid #FFD54F; color:#E65100; border-radius:3px; padding:1px 5px; font-size:9px; font-weight:bold; cursor:pointer;">☀️日射推奨</button>
          </div>
          <div id="ratios_${plan.id}" style="display:flex; gap: 3px; flex-wrap: wrap;"></div>
        </div>
    `;

    let wrap = document.createElement('div');
    wrap.id = 'cpLeftCardWrap_' + plan.id;
    wrap.style.cssText = 'display:flex; flex-direction:column; box-sizing:border-box;';
    wrap.appendChild(card);
    leftBody.appendChild(wrap);

    // --- 右パネル: ペイントセル行 ---
    const months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6];
    let tr = document.createElement('tr');
    tr.dataset.planId = plan.id;

    months.forEach((m, idx) => {
        for (let i = 0; i < 6; i++) {
            let td = document.createElement('td');
            let br = (i === 5) ? '1px solid #bbb' : '1px solid #eee';
            td.style.cssText = `border: 1px solid #eee; padding: 0; cursor: pointer; border-right: ${br}; min-width: 25px;`;
            td.dataset.colIdx = (idx * 6 + i);
            td.dataset.monthIndex = idx;
            td.dataset.month = m;
            td.dataset.period = i;
            td.dataset.task = '';
            td.style.userSelect = 'none';
            // タッチではスワイプをスクロールに使い、短いタップだけをペイントにする。
            td.style.touchAction = 'pan-x pan-y';
            bindCpCellPaintEvents(td, plan.id);

            let div = document.createElement('div');
            div.style.cssText = 'width: 100%; height: 32px; transition: 0.1s; box-sizing:border-box; text-align:center; overflow:hidden; pointer-events: none; display:flex; align-items:center; justify-content:center;';

            // 既存タスクがある場合はセルに色を塗る
            let taskType = '';
            if (plan.tasks) {
                if (plan.tasks.sowing && plan.tasks.sowing.some(x => x.monthIndex === idx && x.periodIndex === i)) {
                    taskType = 'sowing';
                } else if (plan.tasks.planting && plan.tasks.planting.some(x => x.monthIndex === idx && x.periodIndex === i)) {
                    taskType = 'planting';
                } else if (plan.tasks.harvesting && plan.tasks.harvesting.some(x => x.monthIndex === idx && x.periodIndex === i)) {
                    taskType = 'harvesting';
                }
            }
            if (taskType) {
                td.dataset.task = taskType;
                div.style.backgroundColor = TOOL_COLORS[taskType];
                if (taskType === 'harvesting') {
                    const taskItem = plan.tasks.harvesting.find(x => x.monthIndex === idx && x.periodIndex === i);
                    if (taskItem && taskItem.amount) {
                        td.dataset.amount = taskItem.amount;
                        div.innerHTML = `<span style="color:#fff; font-size:9px; font-weight:bold; line-height:1.1;">${Number(taskItem.amount).toLocaleString()}</span>`;
                    }
                }
            }

            td.appendChild(div);
            tr.appendChild(td);
        }
    });

    tbody.appendChild(tr);

    if (!opts.deferPostRender) {
        // 通常の1行追加時のみ即時反映。一括読込時は全行描画後に1回だけ行う。
        applyCpColumnHighlights();
        if (typeof refreshCpCardAlerts_ === 'function') refreshCpCardAlerts_(plan.id);
        if (typeof updateVarietyCardFieldsDisplay === 'function') {
            updateVarietyCardFieldsDisplay(plan.id);
        }
        syncCpSemiAutoStepForPlan(plan.id);
        if (typeof updateCpSemiAutoHint === 'function') updateCpSemiAutoHint();
        if (window.PassionMapTempGuide) window.PassionMapTempGuide.refreshWarnings();
        scheduleSyncAllRowHeights(50);
    } else if (typeof refreshCpCardAlerts_ === 'function') {
        refreshCpCardAlerts_(plan.id);
    }
    if (typeof ensureCpAddVarietyBtn === 'function') ensureCpAddVarietyBtn();
    if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
}

/** 品種カードの詳細（圃場・歩留など）を開閉 */
function toggleCpCardDetails(planId) {
    const details = document.getElementById('cpCardDetails_' + planId);
    const btn = document.getElementById('cpCardDetailsBtn_' + planId);
    if (!details) return;
    const open = details.style.display === 'none' || !details.style.display;
    details.style.display = open ? 'flex' : 'none';
    if (btn) btn.textContent = open ? '詳細▴' : '詳細';
    setTimeout(() => { syncAllRowHeights(); }, 30);
}

function removeCpPlanRow(planId, options) {
    const rmOpts = options || {};
    cpPlans = cpPlans.filter(p => p.id !== planId);
    delete cpSemiAutoSteps[planId];
    delete cpSemiAutoLastPaint[planId];
    if (cpSemiAutoActivePlanId === planId) cpSemiAutoActivePlanId = null;
    if (typeof refreshCpStepNextButtons === 'function') refreshCpStepNextButtons();
    // 右テーブルの行を削除
    const tbody = document.getElementById('cpTableBody');
    const tr = tbody.querySelector(`tr[data-plan-id="${planId}"]`);
    if (tr) tbody.removeChild(tr);
    // 旧形式の情報行も削除（互換性）
    const trInfo = tbody.querySelector(`tr[data-plan-id-info="${planId}"]`);
    if (trInfo) tbody.removeChild(trInfo);
    // 左パネルのカードを削除
    const leftWrap = document.getElementById('cpLeftCardWrap_' + planId);
    const leftCard = document.getElementById('cpLeftCard_' + planId);
    if (leftWrap) leftWrap.parentNode.removeChild(leftWrap);
    else if (leftCard) leftCard.parentNode.removeChild(leftCard);
    // 高さ再同期
    setTimeout(() => { syncAllRowHeights(); }, 50);
    updateCpSemiAutoHint();
    if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
    if (typeof refreshCpPlanLeftSummary === 'function') refreshCpPlanLeftSummary();
    if (window.PassionMapTempGuide) window.PassionMapTempGuide.refreshWarnings();
    if (!rmOpts.silentHistory && typeof pushCpEditHistory === 'function') pushCpEditHistory();
    if (typeof ensureCpAddVarietyBtn === 'function') ensureCpAddVarietyBtn();
    if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
}

/** 品種カードの設定（面積・歩留・成功率など）をコピーして直下に追加（作型カレンダーは空） */
function copyCpPlanRow(sourcePlanId) {
    const srcIdx = cpPlans.findIndex(p => p.id === sourcePlanId);
    if (srcIdx < 0) return;

    if (typeof window.updateRowParams === 'function') {
        window.updateRowParams(sourcePlanId);
    }

    const src = cpPlans[srcIdx];

    const areaEl = document.getElementById('area_' + sourcePlanId);
    const traysEl = document.getElementById('trays_' + sourcePlanId);
    const yieldEl = document.getElementById('yieldRate_' + sourcePlanId);
    const successEl = document.getElementById('seedlingSuccess_' + sourcePlanId);
    const modeEl = document.getElementById('inputMode_' + sourcePlanId);
    const copiedMode = (modeEl && modeEl.value === 'trays')
        ? 'trays'
        : ((src.inputMode === 'trays') ? 'trays' : 'area');

    const newPlan = {
        id: 'plan_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        location: src.location,
        crop: src.crop,
        variety: src.variety,
        fieldCondition: src.fieldCondition || '露地',
        holes: src.holes,
        rows: src.rows,
        pSpace: src.pSpace,
        pSpaceCustom: !!src.pSpaceCustom,
        rSpace: src.rSpace,
        yieldPerPlant: src.yieldPerPlant,
        itemsPerPack: src.itemsPerPack,
        areaA: areaEl ? (parseFloat(areaEl.value) || 0) : (src.areaA || 0),
        yieldRate: yieldEl ? (parseFloat(yieldEl.value) || 0.9) : (src.yieldRate != null ? src.yieldRate : 0.9),
        seedlingSuccess: successEl ? (parseFloat(successEl.value) || 0.9) : (src.seedlingSuccess != null ? src.seedlingSuccess : 0.9),
        harvestRatios: [],
        trays: traysEl ? (parseFloat(traysEl.value) || 0) : (src.trays || 0),
        yield: 0,
        inputMode: copiedMode,
        tasks: { sowing: [], planting: [], harvesting: [] },
        sowing: [],
        planting: [],
        harvesting: [],
        fileUrl: src.fileUrl || '',
        fieldIds: [],
        tag: ''
    };

    cpPlans.splice(srcIdx + 1, 0, newPlan);
    renderCpPlanRow(newPlan);

    // 直下に並ぶようDOMを差し替え（renderは末尾追加のため）
    const tbody = document.getElementById('cpTableBody');
    const srcWrap = document.getElementById('cpLeftCardWrap_' + sourcePlanId);
    const newWrap = document.getElementById('cpLeftCardWrap_' + newPlan.id);
    const srcCard = document.getElementById('cpLeftCard_' + sourcePlanId);
    const newCard = document.getElementById('cpLeftCard_' + newPlan.id);
    const srcTr = tbody ? tbody.querySelector(`tr[data-plan-id="${sourcePlanId}"]`) : null;
    const newTr = tbody ? tbody.querySelector(`tr[data-plan-id="${newPlan.id}"]`) : null;
    if (srcWrap && newWrap) srcWrap.after(newWrap);
    else if (srcCard && newCard) srcCard.after(newCard);
    if (srcTr && newTr) srcTr.after(newTr);

    if (typeof window.updateRowCalculations === 'function') {
        window.updateRowCalculations(newPlan.id);
    }
    if (typeof updateCpCellsText === 'function') updateCpCellsText(newPlan.id);
    if (typeof updateVarietyCardFieldsDisplay === 'function') updateVarietyCardFieldsDisplay(newPlan.id);
    setTimeout(() => { if (typeof scheduleSyncAllRowHeights === 'function') scheduleSyncAllRowHeights(50); }, 50);

    // コピーしたことが分かるようカードを一瞬強調
    const highlightEl = newWrap || newCard;
    if (highlightEl) {
        highlightEl.style.outline = '2px solid #FF9800';
        setTimeout(() => { highlightEl.style.outline = ''; }, 1200);
    }
    if (typeof pushCpEditHistory === 'function') pushCpEditHistory();
    if (typeof ensureCpAddVarietyBtn === 'function') ensureCpAddVarietyBtn();
    if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
    setTimeout(() => { scrollCpPanelsToPlan_(newPlan.id); }, 90);
}

window.copyCpPlanRow = copyCpPlanRow;

/** 計画行の指定タスクの最早期列（半旬 colIdx）。未塗は後ろへ */
function getCpPlanEarliestTaskCol(planId, taskType) {
    const tr = document.querySelector(`#cpTableBody tr[data-plan-id="${planId}"]`);
    if (tr) {
        let min = Infinity;
        tr.querySelectorAll(`td[data-task="${taskType}"]`).forEach(td => {
            const c = parseInt(td.dataset.colIdx, 10);
            if (!isNaN(c) && c < min) min = c;
        });
        if (min !== Infinity) return min;
    }
    const plan = (cpPlans || []).find(p => p && String(p.id) === String(planId));
    const list = plan && plan.tasks && Array.isArray(plan.tasks[taskType]) ? plan.tasks[taskType] : [];
    let min2 = Infinity;
    list.forEach(t => {
        if (!t) return;
        const mi = parseInt(t.monthIndex, 10);
        if (isNaN(mi)) return;
        let col;
        if (t.periodIndex != null || t.period != null) {
            const pi = parseInt(t.periodIndex != null ? t.periodIndex : t.period, 10) || 0;
            col = (mi <= 17) ? (mi * 6 + pi) : mi;
        } else {
            col = mi;
        }
        if (col < min2) min2 = col;
    });
    return min2 === Infinity ? 9999 : min2;
}

/** 定植の最早期列。未設定なら null */
function getCpPlanEarliestPlantingColOrNull_(planId) {
    const col = getCpPlanEarliestTaskCol(planId, 'planting');
    if (col == null || col >= 9999 || !isFinite(col)) return null;
    return col;
}

/** 収穫は定植より後の半旬のみ（定植未設定時は不可） */
function canPaintCpHarvestAtCol_(planId, colIdx) {
    const c = parseInt(colIdx, 10);
    if (isNaN(c)) return false;
    const plantCol = getCpPlanEarliestPlantingColOrNull_(planId);
    if (plantCol == null) return false;
    return c > plantCol;
}

function notifyCpHarvestBeforePlantingBlocked_() {
    if (window._cpHarvestBlockMsgAt && (Date.now() - window._cpHarvestBlockMsgAt) < 1600) return;
    window._cpHarvestBlockMsgAt = Date.now();
    const msg = '収穫は定植より後の半旬にのみ打てます。\n（定植がまだ無い場合も打てません）';
    if (typeof window.showRecordSyncToast === 'function') {
        window.showRecordSyncToast('⚠️ ' + msg.replace(/\n/g, ' '), 'error');
    } else {
        const hint = document.getElementById('cpSemiAutoHint');
        if (hint) {
            hint.style.display = '';
            hint.style.color = '#c62828';
            hint.textContent = '収穫は定植より後のみ';
            setTimeout(() => {
                if (typeof updateCpSemiAutoHint === 'function') updateCpSemiAutoHint();
            }, 1600);
        }
    }
}

/**
 * タグ番号は表示順ではなく、定植早い順→収穫早い順（安定ソート）の結果で振る。
 */
function assignCpPlanTags(options) {
    if (!Array.isArray(cpPlans) || !cpPlans.length) return;
    const groups = {};
    const defaultType = (typeof getCpPlanType === 'function' ? getCpPlanType() : '') || '本作';
    const defaultLocation = (typeof getCpVal === 'function' ? getCpVal('cpLocation') : '') || '';
    cpPlans.forEach((plan, idx) => {
        if (!plan) return;
        const location = String(plan.location || defaultLocation || '').trim();
        const crop = plan.crop || '';
        const planType = plan.planType || defaultType;
        const key = location + '\t' + crop + '\t' + planType;
        if (!groups[key]) groups[key] = { location: location, crop: crop, items: [] };
        groups[key].items.push({
            plan: plan,
            earliestPlanting: getCpPlanEarliestTaskCol(plan.id, 'planting'),
            earliestHarvesting: getCpPlanEarliestTaskCol(plan.id, 'harvesting'),
            idx: idx
        });
    });

    Object.keys(groups).forEach(key => {
        const group = groups[key];
        group.items.sort((a, b) => (a.earliestPlanting - b.earliestPlanting) || (a.idx - b.idx));
        group.items.forEach((item, i) => { item.idx = i; });
        group.items.sort((a, b) => (a.earliestHarvesting - b.earliestHarvesting) || (a.idx - b.idx));

        const detail = typeof getLocationDetailByName === 'function'
            ? getLocationDetailByName(group.location)
            : null;
        const locationCode = group.location
            ? String((detail && detail.tagAbbreviation) || group.location)
            : '';
        const cropMap = (cpMasterData && cpMasterData.cropTagAbbreviations) || {};
        const cropCode = String(cropMap[group.crop] || group.crop || '');
        const prefix = locationCode ? (locationCode + '-' + cropCode) : cropCode;
        group.items.forEach((item, index) => {
            item.plan.tag = prefix + (index + 1);
            const tagDisplay = document.getElementById('tagDisplay_' + item.plan.id);
            if (tagDisplay) {
                tagDisplay.innerText = item.plan.tag;
                tagDisplay.title = item.plan.tag;
            }
        });
    });
}
window.assignCpPlanTags = assignCpPlanTags;
window.assignTags = assignCpPlanTags;

/** cpPlans の順に左カード・右行を並べ直す */
function applyCpPlanOrderToDom() {
    const leftBody = document.getElementById('cpLeftBody');
    const tbody = document.getElementById('cpTableBody');
    if (!leftBody || !tbody) return;
    (cpPlans || []).forEach(plan => {
        if (!plan || !plan.id) return;
        const wrap = document.getElementById('cpLeftCardWrap_' + plan.id)
            || document.getElementById('cpLeftCard_' + plan.id);
        const tr = tbody.querySelector(`tr[data-plan-id="${plan.id}"]`);
        if (wrap && wrap.parentNode === leftBody) leftBody.appendChild(wrap);
        else if (wrap) leftBody.appendChild(wrap);
        if (tr) tbody.appendChild(tr);
    });
    if (typeof ensureCpAddVarietyBtn === 'function') ensureCpAddVarietyBtn();
    if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
    setTimeout(() => { if (typeof syncAllRowHeights === 'function') syncAllRowHeights(); }, 40);
}

/**
 * 品種カードを並べ替え
 * taskType: 'planting' | 'harvesting' | 'sowing'
 */
function sortCpPlansByTask(taskType, options) {
    const opts = options || {};
    const type = String(taskType || '').trim();
    if (!type || !Array.isArray(cpPlans) || cpPlans.length < 2) {
        if (!opts.silent && cpPlans && cpPlans.length < 2) {
            if (typeof customAlert === 'function') customAlert('並べ替える品種が2件以上必要です。');
            else alert('並べ替える品種が2件以上必要です。');
        }
        return false;
    }

    // DOMの塗り状態を plans に反映してから判定
    if (typeof collectCurrentCpPlansFromDom === 'function') {
        try {
            const synced = collectCurrentCpPlansFromDom();
            if (Array.isArray(synced) && synced.length) cpPlans = synced;
        } catch (e) { }
    }

    const before = cpPlans.map(p => p.id).join(',');
    const decorated = cpPlans.map((plan, idx) => ({
        plan: plan,
        key: getCpPlanEarliestTaskCol(plan.id, type),
        idx: idx
    }));
    decorated.sort((a, b) => {
        if (a.key !== b.key) return a.key - b.key;
        return a.idx - b.idx;
    });
    cpPlans = decorated.map(d => d.plan);
    const after = cpPlans.map(p => p.id).join(',');
    // 定植／収穫早い順のときだけ仕切りを隠す（播種早い順などは維持）
    if (type === 'planting' || type === 'harvesting') {
        cpShowVarietyGroupDividers = false;
    }
    applyCpPlanOrderToDom();

    // 並びが変わったカードを一瞬ハイライト
    cpPlans.forEach((plan, i) => {
        const el = document.getElementById('cpLeftCardWrap_' + plan.id)
            || document.getElementById('cpLeftCard_' + plan.id);
        if (!el) return;
        el.style.outline = '2px solid #66BB6A';
        setTimeout(() => { el.style.outline = ''; }, 700 + i * 30);
    });

    if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
    if (before !== after && typeof pushCpEditHistory === 'function') pushCpEditHistory();

    if (!opts.silent) {
        const label = type === 'planting' ? '定植' : (type === 'harvesting' ? '収穫' : (type === 'sowing' ? '播種' : type));
        flashCpPlanSortStatus(`✓ ${label}の早い順に並べ替えました`);
    }
    return true;
}

function sortCpPlansByPlanting() { return sortCpPlansByTask('planting'); }
function sortCpPlansByHarvesting() { return sortCpPlansByTask('harvesting'); }
function sortCpPlansBySowing() { return sortCpPlansByTask('sowing'); }

function flashCpPlanSortStatus(message) {
    const statusEl = document.getElementById('cpDraftStatus');
    if (!statusEl) return;
    const prev = statusEl.textContent;
    statusEl.textContent = message;
    statusEl.style.color = '#2e7d32';
    statusEl.style.fontWeight = 'bold';
    setTimeout(() => {
        if (typeof updateCpDraftStatusUI === 'function') updateCpDraftStatusUI();
        else {
            statusEl.textContent = prev;
            statusEl.style.color = '';
            statusEl.style.fontWeight = '';
        }
    }, 1800);
}

/** 今の並びを保ったまま、同一品種を連続してまとめる */
function groupCpPlansByVariety(options) {
    const opts = options || {};
    if (!Array.isArray(cpPlans) || cpPlans.length < 1) {
        if (!opts.silent) {
            if (typeof customAlert === 'function') customAlert('まとめる品種がありません。');
            else alert('まとめる品種がありません。');
        }
        return false;
    }

    if (typeof collectCurrentCpPlansFromDom === 'function') {
        try {
            const synced = collectCurrentCpPlansFromDom();
            if (Array.isArray(synced) && synced.length) cpPlans = synced;
        } catch (e) { }
    }

    const before = cpPlans.map(p => p.id).join(',');
    const groups = [];
    const map = new Map();
    cpPlans.forEach(plan => {
        if (!plan) return;
        const name = String(plan.variety || '').trim();
        const key = name
            ? (String(plan.crop || '') + '\t' + name)
            : ('__empty__' + String(plan.id));
        if (!map.has(key)) {
            const g = [];
            map.set(key, g);
            groups.push(g);
        }
        map.get(key).push(plan);
    });
    cpPlans = groups.reduce((acc, g) => acc.concat(g), []);
    const after = cpPlans.map(p => p.id).join(',');
    cpShowVarietyGroupDividers = true;
    applyCpPlanOrderToDom();

    cpPlans.forEach((plan, i) => {
        const el = document.getElementById('cpLeftCardWrap_' + plan.id)
            || document.getElementById('cpLeftCard_' + plan.id);
        if (!el) return;
        el.style.outline = '2px solid #42A5F5';
        setTimeout(() => { el.style.outline = ''; }, 700 + i * 30);
    });

    if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
    if (before !== after && typeof pushCpEditHistory === 'function') pushCpEditHistory();
    if (!opts.silent) flashCpPlanSortStatus('✓ 同一品種をまとめて表示しました');
    return true;
}

window.sortCpPlansByTask = sortCpPlansByTask;
window.sortCpPlansByPlanting = sortCpPlansByPlanting;
window.sortCpPlansByHarvesting = sortCpPlansByHarvesting;
window.sortCpPlansBySowing = sortCpPlansBySowing;
window.groupCpPlansByVariety = groupCpPlansByVariety;
window.applyCpPlanOrderToDom = applyCpPlanOrderToDom;


const TOOL_COLORS = {
    'sowing': '#8D6E63',
    'planting': '#4CAF50',
    'harvesting': '#FF9800',
    'eraser': ''
};

const SEMI_AUTO_LABELS = {
    sowing: '播種',
    planting: '定植',
    harvesting: '収穫'
};

// 半自動: 作型行ごとのクリック回数（0=播種, 1=定植, 2以降=収穫）
let cpSemiAutoSteps = {};
let cpSemiAutoActivePlanId = null;
// 半自動: 直前に塗ったセル（同じマス再クリックで取消用）
let cpSemiAutoLastPaint = {}; // planId -> { monthIndex, period, tool, stepBefore }
// 半自動: 作型登録ペイント用
let crSemiAutoStep = 0;
let crSemiAutoLastPaint = null; // { cellIndex or monthIndex+period, tool, stepBefore }

function getSemiAutoTool(step) {
    if (step <= 0) return 'sowing';
    if (step === 1) return 'planting';
    return 'harvesting';
}

/** 塗済みセル（または plan.tasks）から半自動の次工程を決める */
function planHasPaintedTask(plan, taskType) {
    if (!plan || !taskType) return false;
    const tr = document.querySelector(`#cpTableBody tr[data-plan-id="${plan.id}"]`);
    if (tr) {
        return !!tr.querySelector(`td[data-task="${taskType}"]`);
    }
    const fromTasks = plan.tasks && Array.isArray(plan.tasks[taskType]) ? plan.tasks[taskType] : null;
    if (fromTasks && fromTasks.length > 0) return true;
    const fromFlat = Array.isArray(plan[taskType]) ? plan[taskType] : null;
    return !!(fromFlat && fromFlat.length > 0);
}

function inferCpSemiAutoStepFromPlan(plan) {
    // 欠ける工程を播種→定植→収穫の順で埋める
    // 例: 播種のみ→定植 / 播種+定植→収穫 / 播種+収穫(定植なし)→定植 / 定植+収穫(播種なし)→播種
    if (!planHasPaintedTask(plan, 'sowing')) return 0;
    if (!planHasPaintedTask(plan, 'planting')) return 1;
    return 2;
}

function syncCpSemiAutoStepForPlan(planId) {
    const plan = (typeof cpPlans !== 'undefined' ? cpPlans : []).find(p => p && p.id === planId);
    if (!plan) return;
    cpSemiAutoSteps[planId] = inferCpSemiAutoStepFromPlan(plan);
}

function syncCpSemiAutoStepsFromPlans() {
    const next = {};
    (typeof cpPlans !== 'undefined' ? cpPlans : []).forEach(plan => {
        if (!plan || !plan.id) return;
        next[plan.id] = inferCpSemiAutoStepFromPlan(plan);
    });
    cpSemiAutoSteps = next;
    cpSemiAutoLastPaint = {};
    if (typeof updateCpSemiAutoHint === 'function') updateCpSemiAutoHint();
}
window.syncCpSemiAutoStepsFromPlans = syncCpSemiAutoStepsFromPlans;

function clearCpCellPaint(td) {
    const div = td.querySelector('div');
    td.dataset.task = '';
    const cIdx = td.dataset.colIdx != null ? parseInt(td.dataset.colIdx, 10) : null;
    const isHigh = cIdx != null && window.cpHighlightedCols && window.cpHighlightedCols.has(cIdx);
    if (div) {
        div.style.backgroundColor = isHigh ? '#fff59d' : '';
        div.innerHTML = '';
    }
    td.dataset.amount = '';
}

function isSameSemiAutoCell(a, b) {
    if (!a || !b) return false;
    return String(a.monthIndex) === String(b.monthIndex) && String(a.period) === String(b.period);
}

function updateCpSemiAutoHint(planId) {
    const hint = document.getElementById('cpSemiAutoHint');
    const resetBtn = document.getElementById('cpSemiAutoResetBtn');
    const checked = document.querySelector('input[name="cpTool"]:checked');
    const isSemi = checked && checked.value === 'semiauto';
    if (planId != null) cpSemiAutoActivePlanId = planId;

    // 操作中カードの枠だけ強調（「次:」文言はツールバー側のみ）
    cpPlans.forEach(plan => {
        const card = document.getElementById('cpLeftCard_' + plan.id);
        if (!card) return;
        if (isSemi) {
            const active = String(plan.id) === String(cpSemiAutoActivePlanId);
            card.style.outline = active ? '2px solid #1976D2' : '';
            card.style.outlineOffset = active ? '-2px' : '';
            card.style.background = active ? '#bbdefb' : '#e3f2fd';
        } else {
            card.style.outline = '';
            card.style.outlineOffset = '';
            card.style.background = '#e3f2fd';
        }
    });

    if (hint) {
        const pidActive = planId || cpSemiAutoActivePlanId;
        if (isSemi && pidActive != null) {
            const tool = getSemiAutoTool(cpSemiAutoSteps[pidActive] || 0);
            hint.style.display = '';
            hint.textContent = '操作中 → 次: ' + SEMI_AUTO_LABELS[tool];
            hint.style.color = TOOL_COLORS[tool] === '#8D6E63' ? '#6D4C41' : TOOL_COLORS[tool];
        } else if (isSemi) {
            hint.style.display = '';
            hint.textContent = '品種枠をタップして開始';
            hint.style.color = '#1565C0';
        } else {
            hint.style.display = 'none';
            hint.textContent = '';
        }
    }
    if (resetBtn) {
        resetBtn.style.display = isSemi ? '' : 'none';
        resetBtn.title = cpSemiAutoActivePlanId != null
            ? '操作中の品種カードの順序を播種からやり直す'
            : '全品種カードの半自動順序を播種からやり直す';
    }
}

function updateCrSemiAutoHint() {
    const hint = document.getElementById('crSemiAutoHint');
    const resetBtn = document.getElementById('crSemiAutoResetBtn');
    const checked = document.querySelector('input[name="crTool"]:checked');
    const isSemi = checked && checked.value === 'semiauto';
    if (hint) {
        if (isSemi) {
            const tool = getSemiAutoTool(crSemiAutoStep);
            hint.style.display = '';
            hint.textContent = '次: ' + SEMI_AUTO_LABELS[tool];
            hint.style.color = TOOL_COLORS[tool] === '#8D6E63' ? '#6D4C41' : TOOL_COLORS[tool];
        } else {
            hint.style.display = 'none';
        }
    }
    if (resetBtn) resetBtn.style.display = isSemi ? '' : 'none';
}

function onCpToolChange() {
    const checked = document.querySelector('input[name="cpTool"]:checked');
    if (checked && checked.value === 'semiauto') {
        // 塗済み状態から次工程を復元（播種から強制リセットしない）
        syncCpSemiAutoStepsFromPlans();
        return;
    }
    updateCpSemiAutoHint();
}

function onCrToolChange() {
    const checked = document.querySelector('input[name="crTool"]:checked');
    if (checked && checked.value === 'semiauto') {
        crSemiAutoStep = 0;
        crSemiAutoLastPaint = null;
    }
    updateCrSemiAutoHint();
}

function resetCpSemiAutoSteps() {
    // 操作中のカードがあればそのカードだけ、なければ全カード
    if (cpSemiAutoActivePlanId != null) {
        delete cpSemiAutoSteps[cpSemiAutoActivePlanId];
        delete cpSemiAutoLastPaint[cpSemiAutoActivePlanId];
        updateCpSemiAutoHint(cpSemiAutoActivePlanId);
        return;
    }
    cpSemiAutoSteps = {};
    cpSemiAutoLastPaint = {};
    updateCpSemiAutoHint();
}

function resetCrSemiAutoStep() {
    crSemiAutoStep = 0;
    crSemiAutoLastPaint = null;
    updateCrSemiAutoHint();
}

function applyPaintTool(td, tool, planId) {
    const div = td.querySelector('div');
    if (tool === 'eraser') {
        td.dataset.task = '';
        div.style.backgroundColor = '';
        div.innerHTML = '';
        td.dataset.amount = '';
        return true;
    }
    if (td.dataset.task === tool) {
        td.dataset.task = '';
        div.style.backgroundColor = '';
        div.innerHTML = '';
        td.dataset.amount = '';
        return true;
    }
    if (tool === 'harvesting' && planId != null) {
        const col = parseInt(td.dataset.colIdx, 10);
        if (!canPaintCpHarvestAtCol_(planId, col)) {
            notifyCpHarvestBeforePlantingBlocked_();
            return false;
        }
    }
    td.dataset.task = tool;
    div.style.backgroundColor = TOOL_COLORS[tool];
    if (tool !== 'harvesting') {
        td.dataset.amount = '';
    }
    return true;
}

/** ドラッグ塗り用: トグルせず強制で塗る／消す */
function forcePaintCpCell(td, tool, planId) {
    if (!td) return false;
    const div = td.querySelector('div');
    if (!div) return false;
    if (tool === 'eraser') {
        clearCpCellPaint(td);
        return true;
    }
    if (tool === 'harvesting' && planId != null) {
        const col = parseInt(td.dataset.colIdx, 10);
        if (!canPaintCpHarvestAtCol_(planId, col)) return false;
    }
    td.dataset.task = tool;
    div.style.backgroundColor = TOOL_COLORS[tool] || '';
    if (tool !== 'harvesting') {
        td.dataset.amount = '';
        div.innerHTML = '';
    }
    return true;
}

function paintCpCellRange(planId, colA, colB, tool) {
    const tr = document.querySelector(`#cpTableBody tr[data-plan-id="${planId}"]`);
    if (!tr) return;
    const lo = Math.min(colA, colB);
    const hi = Math.max(colA, colB);
    let blocked = false;
    for (let c = lo; c <= hi; c++) {
        const td = tr.querySelector(`td[data-col-idx="${c}"]`);
        if (!td) continue;
        if (tool === 'harvesting' && !canPaintCpHarvestAtCol_(planId, c)) {
            blocked = true;
            continue;
        }
        forcePaintCpCell(td, tool, planId);
    }
    if (blocked && tool === 'harvesting') notifyCpHarvestBeforePlantingBlocked_();
}

/** ドラッグ消し: 範囲内の指定工程セルのみクリア（収穫ドラッグ消し用） */
function eraseCpCellRange(planId, colA, colB, taskType) {
    const tr = document.querySelector(`#cpTableBody tr[data-plan-id="${planId}"]`);
    if (!tr) return;
    const lo = Math.min(colA, colB);
    const hi = Math.max(colA, colB);
    for (let c = lo; c <= hi; c++) {
        const td = tr.querySelector(`td[data-col-idx="${c}"]`);
        if (!td) continue;
        if (taskType && td.dataset.task !== taskType) continue;
        clearCpCellPaint(td);
    }
}

function captureCpPaintRow(planId) {
    const tr = document.querySelector(`#cpTableBody tr[data-plan-id="${planId}"]`);
    if (!tr) return [];
    return Array.from(tr.querySelectorAll('td[data-col-idx]')).map(td => {
        const div = td.querySelector('div');
        return {
            td: td,
            task: td.dataset.task || '',
            amount: td.dataset.amount || '',
            backgroundColor: div ? div.style.backgroundColor : '',
            html: div ? div.innerHTML : ''
        };
    });
}

function restoreCpPaintRow(snapshot) {
    (snapshot || []).forEach(cell => {
        if (!cell.td || !cell.td.isConnected) return;
        const div = cell.td.querySelector('div');
        cell.td.dataset.task = cell.task;
        cell.td.dataset.amount = cell.amount;
        if (div) {
            div.style.backgroundColor = cell.backgroundColor;
            div.innerHTML = cell.html;
        }
    });
}

// ドラッグ塗り状態
let cpPaintDrag = null;

/** 播種・定植は1点ずつ。収穫はドラッグ連続塗り／消し可 */
function isCpSinglePointPaintTool_(tool) {
    return tool === 'sowing' || tool === 'planting';
}

/** 収穫ペイント済みセルからのドラッグは消しモード */
function isCpHarvestEraseDragStart_(td) {
    return !!(td && td.dataset.task === 'harvesting');
}

function resolveCpPaintToolForPlan(planId) {
    const selected = document.querySelector('input[name="cpTool"]:checked');
    const mode = selected ? selected.value : 'semiauto';
    if (mode === 'semiauto') {
        cpSemiAutoActivePlanId = planId;
        const step = cpSemiAutoSteps[planId] || 0;
        return { mode: 'semiauto', tool: getSemiAutoTool(step) };
    }
    return { mode: mode, tool: mode };
}

const CP_PAINT_QTY_HOLD_MS = 450;

function canEditCpPaintBlockQty_(td) {
    const task = td && td.dataset.task;
    return task === 'sowing' || task === 'planting';
}

function clearCpPaintQtyHoldTimer_(drag) {
    if (!drag || !drag.qtyHoldTimer) return;
    clearTimeout(drag.qtyHoldTimer);
    drag.qtyHoldTimer = 0;
}

function computeCpLinkedQty_(plan, kind, value) {
    const pSpaceM = (parseFloat(plan && plan.pSpace) || 0) / 100;
    const rSpaceM = (parseFloat(plan && plan.rSpace) || 0) / 100;
    const rows = parseFloat(plan && plan.rows) || 0;
    const holes = parseFloat(plan && plan.holes) || 1;
    const seedlingSuccess = Math.max(0.01, parseFloat(plan && plan.seedlingSuccess) || 0.9);
    const canGeom = pSpaceM > 0 && rSpaceM > 0 && rows > 0;
    const areaPerPlant = canGeom ? (rSpaceM / rows) * pSpaceM : 0;
    const unit = holes === 1 ? '株' : '枚';

    if (kind === 'trays') {
        const trays = Math.max(0, Number(value) || 0);
        let areaA = Number(plan && plan.areaA) || 0;
        if (canGeom && areaPerPlant > 0) {
            const requiredSeedlings = (holes === 1) ? trays : (trays * holes);
            const totalPlants = Math.floor(requiredSeedlings * seedlingSuccess);
            areaA = Math.round((totalPlants * areaPerPlant / 100) * 10) / 10;
        }
        return { trays: trays, areaA: areaA, unit: unit, canGeom: canGeom };
    }

    const areaA = Math.max(0, Math.round((Number(value) || 0) * 10) / 10);
    let trays = Number(plan && plan.trays) || 0;
    if (canGeom && areaPerPlant > 0 && areaA > 0) {
        const areaM2 = areaA * 100;
        const totalPlants = Math.floor(areaM2 / areaPerPlant);
        const requiredSeedlings = Math.ceil(totalPlants / seedlingSuccess);
        trays = (holes === 1) ? requiredSeedlings : Math.ceil(requiredSeedlings / holes);
    }
    return { trays: trays, areaA: areaA, unit: unit, canGeom: canGeom };
}

function closeCpPaintQtyEditor() {
    const pop = document.getElementById('cpPaintQtyPop');
    if (pop) pop.remove();
    document.removeEventListener('keydown', onCpPaintQtyEditorKeydown_, true);
    if (window._cpPaintQtyDocClose) {
        document.removeEventListener('pointerdown', window._cpPaintQtyDocClose, true);
        window._cpPaintQtyDocClose = null;
    }
}
window.closeCpPaintQtyEditor = closeCpPaintQtyEditor;

function onCpPaintQtyEditorKeydown_(e) {
    if (e.key === 'Escape') {
        e.preventDefault();
        closeCpPaintQtyEditor();
    }
}

function applyCpPaintBlockQty_(planId, kind, value) {
    const plan = (cpPlans || []).find(p => p && p.id === planId);
    if (!plan) return false;
    const decimals = kind === 'trays' ? 0 : 1;
    const parsed = normalizeCpSelectNumber(value, decimals);
    if (parsed == null || parsed <= 0) {
        alert('0より大きい数値を入力してください。');
        return false;
    }

    plan.inputMode = kind === 'trays' ? 'trays' : 'area';
    if (kind === 'trays') plan.trays = parsed;
    else plan.areaA = parsed;

    const modeSel = document.getElementById('inputMode_' + planId);
    if (modeSel) modeSel.value = plan.inputMode;

    const el = document.getElementById((kind === 'trays' ? 'trays_' : 'area_') + planId);
    if (el && typeof window.ensureCpNumericSelectValue === 'function') {
        window.ensureCpNumericSelectValue(el, parsed, decimals);
    } else if (el) {
        el.value = String(parsed);
    }

    if (typeof rememberCpNumericCandidate === 'function') {
        rememberCpNumericCandidate(
            kind === 'trays' ? CP_TRAYS_CANDIDATES_KEY : CP_AREA_CANDIDATES_KEY,
            parsed
        );
    }
    if (typeof window.updateRowParams === 'function') {
        window.updateRowParams(planId, kind);
    } else if (typeof updateRowParams === 'function') {
        updateRowParams(planId, kind);
    }
    if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
    if (typeof refreshCpPlanLeftSummary === 'function') refreshCpPlanLeftSummary();
    if (window.PassionMapTempGuide) window.PassionMapTempGuide.refreshWarnings();
    return true;
}

function updateCpPaintQtyPreview_(plan, kind, inputEl, followEl) {
    if (!inputEl || !followEl) return;
    const raw = String(inputEl.value || '').trim();
    if (raw === '') {
        followEl.textContent = '数値を入力すると、もう一方が追随します';
        followEl.style.color = '#888';
        return;
    }
    const decimals = kind === 'trays' ? 0 : 1;
    const parsed = normalizeCpSelectNumber(raw, decimals);
    if (parsed == null || parsed <= 0) {
        followEl.textContent = '0より大きい数値を入力してください';
        followEl.style.color = '#c62828';
        return;
    }
    const linked = computeCpLinkedQty_(plan, kind, parsed);
    if (kind === 'trays') {
        followEl.textContent = linked.canGeom
            ? ('定植面積 → ' + linked.areaA + 'a')
            : '株間・畝間が未設定のため、面積は現状のままです';
    } else {
        followEl.textContent = linked.canGeom
            ? ('播種' + linked.unit + ' → ' + Number(linked.trays).toLocaleString())
            : '株間・畝間が未設定のため、枚数は現状のままです';
    }
    followEl.style.color = '#2e7d32';
}

function buildCpPaintQtySelectOptionsHtml_(kind, currentVal) {
    const opts = kind === 'trays'
        ? (typeof getCpTraysSelectOptions === 'function' ? getCpTraysSelectOptions(currentVal) : [])
        : (typeof getCpAreaSelectOptions === 'function' ? getCpAreaSelectOptions(currentVal) : []);
    const selected = (currentVal === '' || currentVal == null) ? null : Number(currentVal);
    let html = '<option value="">リストから選ぶ</option>';
    (opts || []).forEach(v => {
        const num = Number(v);
        if (!isFinite(num) || num <= 0) return;
        const sel = (selected != null && isFinite(selected) && num === selected) ? ' selected' : '';
        const style = (typeof styleForCpNumericOption_ === 'function') ? styleForCpNumericOption_(num) : '';
        html += '<option value="' + num + '"' + sel + style + '>' + num + '</option>';
    });
    return html;
}

function syncCpPaintQtySelectToInput_(sel, inputEl, decimals) {
    if (!sel || !inputEl) return;
    const parsed = normalizeCpSelectNumber(inputEl.value, decimals);
    if (parsed == null) {
        sel.value = '';
        return;
    }
    const key = String(parsed);
    if (Array.from(sel.options).some(o => o.value === key)) sel.value = key;
    else sel.value = '';
}

function openCpPaintBlockQtyEditor(td, planId) {
    const plan = (cpPlans || []).find(p => p && p.id === planId);
    if (!plan || !td) return;
    const task = td.dataset.task;
    const kind = task === 'sowing' ? 'trays' : (task === 'planting' ? 'area' : '');
    if (!kind) return;

    closeCpPaintQtyEditor();
    clearCpPaintQtyHoldTimer_(cpPaintDrag);
    cpPaintDrag = null;

    const holes = parseFloat(plan.holes) || 1;
    const unit = holes === 1 ? '株' : '枚';
    const isTrays = kind === 'trays';
    const decimals = isTrays ? 0 : 1;
    const current = isTrays ? (plan.trays || '') : (plan.areaA || '');
    const title = isTrays ? ('播種 ' + unit) : '定植 面積 (a)';
    const headerBg = isTrays ? '#EFEBE9' : '#E8F5E9';
    const headerFg = isTrays ? '#5D4037' : '#2E7D32';
    const headerBd = isTrays ? '#D7CCC8' : '#C8E6C9';
    const accent = isTrays ? '#6D4C41' : '#2E7D32';

    const pop = document.createElement('div');
    pop.id = 'cpPaintQtyPop';
    pop.style.cssText = 'position:fixed; z-index:10060; background:#fff; border:1px solid ' + headerBd + '; border-radius:12px; box-shadow:0 10px 28px rgba(0,0,0,0.22); width:min(300px, calc(100vw - 24px)); box-sizing:border-box; font-family:sans-serif; overflow:hidden;';
    pop.innerHTML =
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:10px 12px; background:' + headerBg + '; border-bottom:1px solid ' + headerBd + ';">' +
        '<div style="font-size:13px; font-weight:bold; color:' + headerFg + ';">' + title + '</div>' +
        '<button type="button" id="cpPaintQtyCloseX" title="閉じる" style="width:28px; height:28px; border:none; background:transparent; color:#888; font-size:20px; line-height:1; cursor:pointer; border-radius:6px;">×</button>' +
        '</div>' +
        '<div style="padding:12px;">' +
        '<label style="display:block; font-size:11px; font-weight:bold; color:#666; margin-bottom:4px;">リストから選択</label>' +
        '<select id="cpPaintQtySelect" style="width:100%; height:34px; padding:4px 8px; border:1px solid #ccc; border-radius:8px; font-size:15px; box-sizing:border-box; background:#fff;">' +
        buildCpPaintQtySelectOptionsHtml_(kind, current) +
        '</select>' +
        '<label style="display:block; font-size:11px; font-weight:bold; color:#666; margin:10px 0 4px;">手入力</label>' +
        '<div style="display:flex; align-items:center; gap:6px;">' +
        '<input type="number" id="cpPaintQtyInput" min="0" step="' + (isTrays ? '1' : '0.1') + '" value="' + current + '" inputmode="decimal" style="flex:1; min-width:0; height:34px; padding:4px 8px; border:1px solid #90CAF9; border-radius:8px; font-size:16px; box-sizing:border-box;">' +
        '<span style="flex-shrink:0; font-size:12px; font-weight:bold; color:#555;">' + (isTrays ? unit : 'a') + '</span>' +
        '</div>' +
        '<div id="cpPaintQtyFollow" style="font-size:11px; color:#2e7d32; margin-top:8px; min-height:16px; line-height:1.4;"></div>' +
        '<div style="display:flex; gap:8px; margin-top:12px;">' +
        '<button type="button" id="cpPaintQtyCancel" style="flex:1; height:36px; border:1px solid #ccc; background:#fff; color:#555; border-radius:8px; font-size:13px; font-weight:bold; cursor:pointer;">閉じる</button>' +
        '<button type="button" id="cpPaintQtyOk" style="flex:1.4; height:36px; border:none; background:' + accent + '; color:#fff; border-radius:8px; font-size:13px; font-weight:bold; cursor:pointer;">反映する</button>' +
        '</div>' +
        '<button type="button" id="cpPaintQtyErase" style="width:100%; margin-top:8px; height:34px; border:1px solid #EF9A9A; background:#FFEBEE; color:#C62828; border-radius:8px; font-size:12px; font-weight:bold; cursor:pointer;">このマスを消す</button>' +
        '</div>';

    document.body.appendChild(pop);
    const rect = td.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    let left = rect.left;
    let top = rect.bottom + 6;
    if (left + popRect.width > window.innerWidth - 8) left = window.innerWidth - popRect.width - 8;
    if (left < 8) left = 8;
    if (top + popRect.height > window.innerHeight - 8) top = Math.max(8, rect.top - popRect.height - 6);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';

    const inputEl = document.getElementById('cpPaintQtyInput');
    const selectEl = document.getElementById('cpPaintQtySelect');
    const followEl = document.getElementById('cpPaintQtyFollow');
    const refreshPreview = function () {
        updateCpPaintQtyPreview_(plan, kind, inputEl, followEl);
    };
    refreshPreview();
    if (selectEl) {
        selectEl.addEventListener('change', function () {
            if (!selectEl.value) return;
            if (inputEl) inputEl.value = selectEl.value;
            refreshPreview();
        });
    }
    if (inputEl) {
        inputEl.addEventListener('input', function () {
            syncCpPaintQtySelectToInput_(selectEl, inputEl, decimals);
            refreshPreview();
        });
        inputEl.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (applyCpPaintBlockQty_(planId, kind, inputEl.value)) closeCpPaintQtyEditor();
            }
        });
        setTimeout(function () {
            try { inputEl.focus(); inputEl.select(); } catch (err) { }
        }, 30);
    }
    const okBtn = document.getElementById('cpPaintQtyOk');
    const cancelBtn = document.getElementById('cpPaintQtyCancel');
    const closeX = document.getElementById('cpPaintQtyCloseX');
    const eraseBtn = document.getElementById('cpPaintQtyErase');
    if (okBtn) okBtn.onclick = function () {
        if (applyCpPaintBlockQty_(planId, kind, inputEl && inputEl.value)) closeCpPaintQtyEditor();
    };
    if (cancelBtn) cancelBtn.onclick = function () { closeCpPaintQtyEditor(); };
    if (closeX) closeX.onclick = function () { closeCpPaintQtyEditor(); };
    if (eraseBtn) eraseBtn.onclick = function () {
        const cellKey = { monthIndex: td.dataset.monthIndex, period: td.dataset.period };
        const last = cpSemiAutoLastPaint[planId];
        clearCpCellPaint(td);
        if (last && isSameSemiAutoCell(last, cellKey)) delete cpSemiAutoLastPaint[planId];
        syncCpSemiAutoStepForPlan(planId);
        updateCpCellsText(planId);
        updateCpSemiAutoHint(planId);
        if (typeof pushCpEditHistory === 'function') pushCpEditHistory();
        closeCpPaintQtyEditor();
    };

    const onDoc = function (e) {
        if (pop.contains(e.target)) return;
        if (selectEl && (e.target === selectEl || document.activeElement === selectEl)) return;
        closeCpPaintQtyEditor();
    };
    window._cpPaintQtyDocClose = onDoc;
    setTimeout(function () {
        document.addEventListener('pointerdown', onDoc, true);
    }, 0);
    document.addEventListener('keydown', onCpPaintQtyEditorKeydown_, true);
}
window.openCpPaintBlockQtyEditor = openCpPaintBlockQtyEditor;

function startCpPaintQtyHold_(td, planId, drag) {
    if (!drag || !canEditCpPaintBlockQty_(td)) return;
    clearCpPaintQtyHoldTimer_(drag);
    drag.qtyHoldTimer = setTimeout(function () {
        if (!cpPaintDrag || cpPaintDrag !== drag) return;
        drag.qtyHoldTimer = 0;
        drag.qtyEdit = true;
        drag.touchTap = false;
        drag.dragged = true;
        try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) { }
        openCpPaintBlockQtyEditor(td, planId);
    }, CP_PAINT_QTY_HOLD_MS);
}

function bindCpCellPaintEvents(td, planId) {
    td.onpointerdown = function (e) {
        if (e.button != null && e.button !== 0) return;
        const startCol = parseInt(td.dataset.colIdx, 10);
        const eraseHarvest = isCpHarvestEraseDragStart_(td);
        if (e.pointerType === 'touch') {
            cpPaintDrag = {
                planId: planId,
                startTd: td,
                startCol: startCol,
                lastCol: startCol,
                pointerId: e.pointerId,
                touchTap: !eraseHarvest,
                startX: e.clientX,
                startY: e.clientY,
                dragged: false,
                singlePoint: false,
                eraseHarvest: eraseHarvest,
                tool: eraseHarvest ? 'eraser' : '',
                rowSnapshot: eraseHarvest ? captureCpPaintRow(planId) : null,
                qtyHoldTimer: 0,
                qtyEdit: false
            };
            if (!eraseHarvest) startCpPaintQtyHold_(td, planId, cpPaintDrag);
            return;
        }
        // スクロールとの競合を抑えつつドラッグ塗りを開始
        e.preventDefault();
        try { td.setPointerCapture(e.pointerId); } catch (err) { }
        const resolved = resolveCpPaintToolForPlan(planId);
        const singlePoint = eraseHarvest ? false : isCpSinglePointPaintTool_(resolved.tool);
        cpPaintDrag = {
            planId: planId,
            startTd: td,
            startCol: startCol,
            lastCol: startCol,
            pointerId: e.pointerId,
            mode: resolved.mode,
            tool: eraseHarvest ? 'eraser' : resolved.tool,
            eraseHarvest: eraseHarvest,
            singlePoint: singlePoint,
            rowSnapshot: singlePoint ? null : captureCpPaintRow(planId),
            dragged: false,
            startX: e.clientX,
            startY: e.clientY,
            qtyHoldTimer: 0,
            qtyEdit: false
        };
        if (!eraseHarvest) startCpPaintQtyHold_(td, planId, cpPaintDrag);
    };

    td.onpointermove = function (e) {
        if (!cpPaintDrag || String(cpPaintDrag.planId) !== String(planId)) return;
        if (cpPaintDrag.pointerId != null && e.pointerId !== cpPaintDrag.pointerId) return;
        if (cpPaintDrag.qtyEdit) return;
        if (cpPaintDrag.touchTap) {
            const moved = Math.hypot(
                e.clientX - cpPaintDrag.startX,
                e.clientY - cpPaintDrag.startY
            );
            if (moved > 8) {
                clearCpPaintQtyHoldTimer_(cpPaintDrag);
                if (cpPaintDrag.eraseHarvest) {
                    cpPaintDrag.touchTap = false;
                    cpPaintDrag.dragged = false;
                    try { td.setPointerCapture(e.pointerId); } catch (err) { }
                } else {
                    cpPaintDrag = null;
                }
            }
            return;
        }
        if (cpPaintDrag.startX != null && cpPaintDrag.startY != null) {
            const moved = Math.hypot(
                e.clientX - cpPaintDrag.startX,
                e.clientY - cpPaintDrag.startY
            );
            if (moved > 6) clearCpPaintQtyHoldTimer_(cpPaintDrag);
        }
        // 播種・定植はドラッグ連続塗りしない（1点ずつ）
        if (cpPaintDrag.singlePoint) return;

        const el = document.elementFromPoint(e.clientX, e.clientY);
        const overTd = el && el.closest
            ? el.closest(`#cpTableBody tr[data-plan-id="${planId}"] td[data-col-idx]`)
            : null;
        if (!overTd) return;

        const col = parseInt(overTd.dataset.colIdx, 10);
        if (isNaN(col)) return;

        const applyRange = cpPaintDrag.eraseHarvest
            ? function (fromCol, toCol) { eraseCpCellRange(planId, fromCol, toCol, 'harvesting'); }
            : function (fromCol, toCol) { paintCpCellRange(planId, fromCol, toCol, cpPaintDrag.tool); };

        if (!cpPaintDrag.dragged) {
            if (col === cpPaintDrag.startCol) return;
            clearCpPaintQtyHoldTimer_(cpPaintDrag);
            // 隣の枠へ動いたらドラッグ開始（始点も含めて範囲適用）
            cpPaintDrag.dragged = true;
            restoreCpPaintRow(cpPaintDrag.rowSnapshot);
            applyRange(cpPaintDrag.startCol, col);
            cpPaintDrag.lastCol = col;
            if (typeof updateCpCellsText === 'function') updateCpCellsText(planId);
            return;
        }

        if (col === cpPaintDrag.lastCol) return;
        // 毎回ドラッグ開始時の状態へ戻してから現在範囲を描く。
        // これにより、伸ばしすぎた後にカーソルを戻すと余分なセルが消える。
        restoreCpPaintRow(cpPaintDrag.rowSnapshot);
        applyRange(cpPaintDrag.startCol, col);
        cpPaintDrag.lastCol = col;
        if (typeof updateCpCellsText === 'function') updateCpCellsText(planId);
    };

    const endDrag = function (e) {
        if (!cpPaintDrag || String(cpPaintDrag.planId) !== String(planId)) return;
        if (cpPaintDrag.pointerId != null && e.pointerId !== cpPaintDrag.pointerId) return;
        const drag = cpPaintDrag;
        clearCpPaintQtyHoldTimer_(drag);
        cpPaintDrag = null;
        if (drag.qtyEdit) return;
        if (drag.touchTap) {
            toggleCpCell(drag.startTd, planId);
            return;
        }
        try { td.releasePointerCapture(e.pointerId); } catch (err) { }

        if (!drag.dragged || drag.singlePoint) {
            // クリックのみ、または播種・定植 → 1点トグル
            toggleCpCell(drag.startTd, planId);
            return;
        }

        // ドラッグ終了: 半自動状態・履歴をまとめて更新
        if (drag.eraseHarvest) {
            delete cpSemiAutoLastPaint[planId];
            syncCpSemiAutoStepForPlan(planId);
            updateCpSemiAutoHint(planId);
        } else if (drag.mode === 'semiauto') {
            const endTd = document.querySelector(
                `#cpTableBody tr[data-plan-id="${planId}"] td[data-col-idx="${drag.lastCol}"]`
            ) || drag.startTd;
            cpSemiAutoLastPaint[planId] = {
                monthIndex: endTd.dataset.monthIndex,
                period: endTd.dataset.period,
                tool: drag.tool,
                stepBefore: cpSemiAutoSteps[planId] || 0
            };
            syncCpSemiAutoStepForPlan(planId);
            updateCpSemiAutoHint(planId);
        }
        if (typeof updateCpCellsText === 'function') updateCpCellsText(planId);
        if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
        if (typeof pushCpEditHistory === 'function') pushCpEditHistory();
    };

    td.onpointerup = endDrag;
    td.onpointercancel = function (e) {
        if (!cpPaintDrag || String(cpPaintDrag.planId) !== String(planId)) return;
        if (cpPaintDrag.pointerId != null && e.pointerId !== cpPaintDrag.pointerId) return;
        clearCpPaintQtyHoldTimer_(cpPaintDrag);
        cpPaintDrag = null;
    };
    td.oncontextmenu = function (e) {
        if (!canEditCpPaintBlockQty_(td)) return;
        e.preventDefault();
        e.stopPropagation();
        openCpPaintBlockQtyEditor(td, planId);
    };
}
window.bindCpCellPaintEvents = bindCpCellPaintEvents;

function toggleCpCell(td, planId) {
    const selected = document.querySelector('input[name="cpTool"]:checked').value;
    let tool = selected;

    if (selected === 'semiauto') {
        cpSemiAutoActivePlanId = planId;
        const step = cpSemiAutoSteps[planId] || 0;
        tool = getSemiAutoTool(step);
        const cellKey = { monthIndex: td.dataset.monthIndex, period: td.dataset.period };
        const last = cpSemiAutoLastPaint[planId];

        // 播種・定植ブロックはクリックで数値変更（短押しで消さない）
        if (td.dataset.task === 'sowing' || td.dataset.task === 'planting') {
            openCpPaintBlockQtyEditor(td, planId);
            return;
        }

        // 塗りつぶし済みのマスは、工程や操作順に関係なくクリックで消す
        if (td.dataset.task) {
            clearCpCellPaint(td);
            if (last && isSameSemiAutoCell(last, cellKey)) delete cpSemiAutoLastPaint[planId];
            syncCpSemiAutoStepForPlan(planId);
            updateCpCellsText(planId);
            updateCpSemiAutoHint(planId);
            if (typeof pushCpEditHistory === 'function') pushCpEditHistory();
            return;
        }

        // 収穫は定植より後のみ
        if (tool === 'harvesting') {
            const col = parseInt(td.dataset.colIdx, 10);
            if (!canPaintCpHarvestAtCol_(planId, col)) {
                notifyCpHarvestBeforePlantingBlocked_();
                updateCpSemiAutoHint(planId);
                return;
            }
        }

        // 新規に塗る
        const div = td.querySelector('div');
        td.dataset.task = tool;
        div.style.backgroundColor = TOOL_COLORS[tool];
        if (tool !== 'harvesting') {
            td.dataset.amount = '';
            div.innerHTML = '';
        }
        cpSemiAutoLastPaint[planId] = {
            monthIndex: cellKey.monthIndex,
            period: cellKey.period,
            tool: tool,
            stepBefore: step
        };
        syncCpSemiAutoStepForPlan(planId);
        updateCpCellsText(planId);
        updateCpSemiAutoHint(planId);
        if (typeof pushCpEditHistory === 'function') pushCpEditHistory();
        return;
    }

    if (td.dataset.task === 'sowing' || td.dataset.task === 'planting') {
        openCpPaintBlockQtyEditor(td, planId);
        return;
    }

    applyPaintTool(td, tool, planId);
    syncCpSemiAutoStepForPlan(planId);
    updateCpCellsText(planId);
    if (typeof updateCpSemiAutoHint === 'function') updateCpSemiAutoHint(planId);
    if (typeof pushCpEditHistory === 'function') pushCpEditHistory();
}

function updateCpCellsText(planId, forceRatioRebuild) {
    withPreservedCpPanelScroll(function () {
        const plansToUpdate = planId ? cpPlans.filter(p => p.id === planId) : cpPlans;

        plansToUpdate.forEach(plan => {
            const tr = document.querySelector(`#cpTableBody tr[data-plan-id="${plan.id}"]`);
            if (!tr) return;

            const sowingCells = tr.querySelectorAll('td[data-task="sowing"]');
            sowingCells.forEach(td => {
                const div = td.querySelector('div');
                if (!div) return;
                div.style.display = 'flex';
                div.style.alignItems = 'center';
                div.style.justifyContent = 'center';
                div.innerHTML = plan.trays > 0
                    ? `<span style="color:#fff; font-size:10px; font-weight:bold; line-height:1.1;">${plan.trays}${plan.holes === 1 ? '株' : '枚'}</span>`
                    : '';
                td.title = 'クリック／長押しで' + (plan.holes === 1 ? '株数' : '枚数') + 'を変更（定植面積も追随）';
            });

            const plantingCells = tr.querySelectorAll('td[data-task="planting"]');
            plantingCells.forEach(td => {
                const div = td.querySelector('div');
                if (!div) return;
                div.style.display = 'flex';
                div.style.alignItems = 'center';
                div.style.justifyContent = 'center';
                div.innerHTML = plan.areaA > 0
                    ? `<span style="color:#fff; font-size:10px; font-weight:bold; line-height:1.1;">${plan.areaA}a</span>`
                    : '';
                td.title = 'クリック／長押しで面積を変更（播種枚数も追随）';
            });

            const harvestCells = tr.querySelectorAll('td[data-task="harvesting"]');
            const harvestCount = harvestCells.length;

            // 作物バッジ横に半旬数だけ（行を増やさない）
            const periodCountEl = document.getElementById('cpHarvestPeriodCount_' + plan.id);
            if (periodCountEl) {
                if (harvestCount > 0) {
                    periodCountEl.style.display = 'inline-flex';
                    periodCountEl.style.alignItems = 'center';
                    periodCountEl.style.justifyContent = 'center';
                    periodCountEl.textContent = String(harvestCount);
                    periodCountEl.title = '収穫 ' + harvestCount + '半旬';
                } else {
                    periodCountEl.style.display = 'none';
                    periodCountEl.textContent = '';
                    periodCountEl.title = '';
                }
            }

            const ratioContainer = document.getElementById(`ratios_${plan.id}`);
            if (ratioContainer) {
                let ratios = plan.harvestRatios || [];
                let totalRatio = ratios.reduce((a, b) => a + (b || 0), 0);
                totalRatio = round1(totalRatio);
                let remaining = round1(1 - totalRatio);
                let hasAnyRatio = ratios.some(r => r > 0);
                let ratioText = hasAnyRatio ? `(残り${remaining})` : '均等';
                let colorStyle = remaining < 0 ? 'red' : '#666';
                const prevCount = parseInt(ratioContainer.dataset.harvestCount || '-1', 10);
                const needRebuild = forceRatioRebuild || prevCount !== harvestCount;

                if (needRebuild) {
                    let html = '';
                    if (harvestCount > 0) {
                        html += `<div id="harvestRatioLabel_${plan.id}" style="width:100%; font-size:10px; color:${colorStyle}; margin-bottom:2px;">収穫割合:${ratioText}</div>`;
                        for (let i = 0; i < harvestCount; i++) {
                            let usedBefore = 0;
                            for (let j = 0; j < i; j++) usedBefore += (ratios[j] || 0);
                            usedBefore = round1(usedBefore);
                            let maxForThis = (i === 0) ? 1 : round1(1 - usedBefore);
                            let val = (ratios[i] !== undefined && ratios[i] !== null && ratios[i] !== 0) ? ratios[i] : '';
                            if (val !== '' && Number(val) > maxForThis) val = maxForThis > 0 ? maxForThis : '';
                            html += `<select onchange="updatePlanRatio('${plan.id}', ${i}, this.value)" style="width: 42px; height: 18px; padding: 0 1px; font-size: 11px; border: 1px solid #ccc; border-radius: 3px;" title="枠${i + 1}">${buildDecimalSelectOptions(maxForThis, val, true)}</select>`;
                        }
                    }
                    ratioContainer.innerHTML = html;
                    ratioContainer.dataset.harvestCount = String(harvestCount);
                } else if (harvestCount > 0) {
                    // 枠数は同じ → ラベルだけ更新（DOM再生成でスクロールが飛ぶのを防ぐ）
                    const label = document.getElementById('harvestRatioLabel_' + plan.id);
                    if (label) {
                        label.textContent = '収穫割合:' + ratioText;
                        label.style.color = colorStyle;
                    }
                } else {
                    ratioContainer.innerHTML = '';
                    ratioContainer.dataset.harvestCount = '0';
                }
            }

            let ratios = plan.harvestRatios || [];

            harvestCells.forEach((td, index) => {
                const div = td.querySelector('div');
                if (!div) return;
                div.style.display = 'flex';
                div.style.alignItems = 'center';
                div.style.justifyContent = 'center';
                if (plan.yield > 0) {
                    let cellYield = plan.yield;
                    let totalRatio = ratios.reduce((a, b) => a + (b || 0), 0);
                    if (totalRatio > 0) {
                        let r = ratios[index] || 0;
                        cellYield = Math.floor(plan.yield * r / totalRatio);
                    } else {
                        cellYield = Math.floor(plan.yield / harvestCells.length);
                    }
                    td.dataset.amount = cellYield;
                    div.innerHTML = cellYield > 0
                        ? `<span style="color:#fff; font-size:9px; font-weight:bold; line-height:1.1;">${cellYield.toLocaleString()}</span>`
                        : '';
                } else {
                    td.dataset.amount = 0;
                    div.innerHTML = '';
                }
            });
        });
    });

    // 一括読込中は各行ごとの全体再計算を避け、最後に1回だけ実行する。
    if (!window.cpBulkPlanLoadInProgress) {
        if (typeof assignCpPlanTags === 'function') assignCpPlanTags();
        if (!window._cpPanelUserScrolling) {
            scheduleSyncAllRowHeights(80);
        }
        if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
        if (typeof refreshCpPlanLeftSummary === 'function') refreshCpPlanLeftSummary();
        if (window.PassionMapSolarSpacing && typeof window.PassionMapSolarSpacing.scheduleCalendarRefresh === 'function') {
            window.PassionMapSolarSpacing.scheduleCalendarRefresh();
        }
        if (window.PassionMapTempGuide) window.PassionMapTempGuide.refreshWarnings();
    }
}

// --- 半旬別グラフ（収穫量・定植量・播種量・メーカー比率） ---
const CP_HARVEST_PERIODS = 108;
const CP_HARVEST_COLORS = ['#FF9800', '#4CAF50', '#2196F3', '#9C27B0', '#F44336', '#00BCD4', '#795548', '#607D8B', '#E91E63', '#8BC34A'];
window._cpGraphMetric = window._cpGraphMetric || 'harvest';

function getCpCalendarMonths() {
    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6];
}

function cpHarvestFlatIndex(h) {
    if (h == null) return -1;
    if (typeof h === 'number' && isFinite(h)) return Math.floor(h);
    if (typeof h === 'object') {
        if (h.monthIndex != null && (h.periodIndex != null || h.period != null)) {
            const p = h.periodIndex != null ? h.periodIndex : h.period;
            return Number(h.monthIndex) * 6 + Number(p);
        }
    }
    return -1;
}

function getCpPlanTaskCells_(plan, taskType) {
    if (!plan) return [];
    let list = [];
    if (plan.tasks && Array.isArray(plan.tasks[taskType])) list = plan.tasks[taskType];
    else if (taskType === 'harvesting' && Array.isArray(plan.harvesting)) list = plan.harvesting;
    else if (taskType === 'sowing' && Array.isArray(plan.sowing)) list = plan.sowing;
    else if (taskType === 'planting' && Array.isArray(plan.planting)) list = plan.planting;
    const cells = [];
    (list || []).forEach(h => {
        const flat = cpHarvestFlatIndex(h);
        if (flat < 0 || flat >= CP_HARVEST_PERIODS) return;
        cells.push({
            flatIndex: flat,
            amount: (h && typeof h === 'object' && h.amount != null) ? Number(h.amount) : null
        });
    });
    return cells;
}

function getCpPlanMakerName_(plan) {
    if (!plan) return '未設定';
    const direct = String(plan.maker || '').trim();
    if (direct) return direct;
    if (typeof lookupVarietyMeta === 'function') {
        const meta = lookupVarietyMeta(plan.crop, plan.variety);
        const m = meta && String(meta.maker || '').trim();
        if (m) return m;
    }
    return '未設定';
}

/** 1計画の半旬別収穫量(108) */
function computePlanHarvestByPeriod(plan) {
    const amounts = new Array(CP_HARVEST_PERIODS).fill(0);
    if (!plan) return amounts;

    const cells = getCpPlanTaskCells_(plan, 'harvesting');
    if (!cells.length) return amounts;

    const yieldTotal = Number(plan.yield) || 0;
    const ratios = Array.isArray(plan.harvestRatios) ? plan.harvestRatios : [];
    const totalRatio = ratios.reduce((a, b) => a + (Number(b) || 0), 0);

    cells.forEach((cell, index) => {
        let cellYield = 0;
        if (yieldTotal > 0) {
            if (totalRatio > 0) cellYield = Math.floor(yieldTotal * (Number(ratios[index]) || 0) / totalRatio);
            else cellYield = Math.floor(yieldTotal / cells.length);
        } else if (cell.amount != null && cell.amount > 0) {
            cellYield = Math.floor(cell.amount);
        }
        amounts[cell.flatIndex] += cellYield;
    });
    return amounts;
}

/** 1計画の半旬別収穫面積(a) — 収穫セルへ面積を配分（収穫量と同じ比率） */
function computePlanHarvestAreaByPeriod(plan) {
    const amounts = new Array(CP_HARVEST_PERIODS).fill(0);
    if (!plan) return amounts;

    const cells = getCpPlanTaskCells_(plan, 'harvesting');
    if (!cells.length) return amounts;

    const areaTotal = Number(plan.areaA) || 0;
    if (!(areaTotal > 0)) return amounts;

    const ratios = Array.isArray(plan.harvestRatios) ? plan.harvestRatios : [];
    const totalRatio = ratios.reduce((a, b) => a + (Number(b) || 0), 0);

    cells.forEach((cell, index) => {
        let cellArea = 0;
        if (totalRatio > 0) cellArea = areaTotal * (Number(ratios[index]) || 0) / totalRatio;
        else cellArea = areaTotal / cells.length;
        amounts[cell.flatIndex] += cellArea;
    });
    return amounts;
}

/** 播種量: 枚数/株数を播種半旬へ均等配分 */
function computePlanSowingByPeriod(plan) {
    const amounts = new Array(CP_HARVEST_PERIODS).fill(0);
    if (!plan) return amounts;
    const cells = getCpPlanTaskCells_(plan, 'sowing');
    if (!cells.length) return amounts;
    const trays = Number(plan.trays) || 0;
    if (!(trays > 0)) return amounts;
    const each = trays / cells.length;
    cells.forEach(cell => {
        amounts[cell.flatIndex] += each;
    });
    return amounts;
}

/** 定植量: 面積(a)を定植半旬へ均等配分 */
function computePlanPlantingByPeriod(plan) {
    const amounts = new Array(CP_HARVEST_PERIODS).fill(0);
    if (!plan) return amounts;
    const cells = getCpPlanTaskCells_(plan, 'planting');
    if (!cells.length) return amounts;
    const area = Number(plan.areaA) || 0;
    if (!(area > 0)) return amounts;
    const each = area / cells.length;
    cells.forEach(cell => {
        amounts[cell.flatIndex] += each;
    });
    return amounts;
}

/** 品種（または作物）ごとに積み上げ系列を作る */
function aggregateCpHarvestChart(plans, keyFn) {
    const keyOf = keyFn || (p => String(p.variety || p.crop || '未設定'));
    const seriesMap = {};
    (plans || []).forEach(plan => {
        const key = keyOf(plan) || '未設定';
        if (!seriesMap[key]) seriesMap[key] = new Array(CP_HARVEST_PERIODS).fill(0);
        const amounts = computePlanHarvestByPeriod(plan);
        for (let i = 0; i < CP_HARVEST_PERIODS; i++) seriesMap[key][i] += amounts[i] || 0;
    });
    return Object.keys(seriesMap).sort().map((name, idx) => ({
        name: name,
        color: CP_HARVEST_COLORS[idx % CP_HARVEST_COLORS.length],
        values: seriesMap[name]
    }));
}

function aggregateCpMetricChart(plans, metric, keyFn) {
    const keyOf = keyFn || (p => String(p.variety || p.crop || '未設定'));
    const compute = metric === 'sowing'
        ? computePlanSowingByPeriod
        : (metric === 'planting'
            ? computePlanPlantingByPeriod
            : (metric === 'harvestArea' ? computePlanHarvestAreaByPeriod : computePlanHarvestByPeriod));
    const seriesMap = {};
    (plans || []).forEach(plan => {
        const key = keyOf(plan) || '未設定';
        if (!seriesMap[key]) seriesMap[key] = new Array(CP_HARVEST_PERIODS).fill(0);
        const amounts = compute(plan);
        for (let i = 0; i < CP_HARVEST_PERIODS; i++) seriesMap[key][i] += amounts[i] || 0;
    });
    return Object.keys(seriesMap).sort().map((name, idx) => ({
        name: name,
        color: CP_HARVEST_COLORS[idx % CP_HARVEST_COLORS.length],
        values: seriesMap[name]
    }));
}

/** 収穫量系列に半旬別面積(a)を付与 */
function aggregateCpHarvestWithArea_(plans, keyFn) {
    const harvestSeries = aggregateCpMetricChart(plans, 'harvest', keyFn);
    const areaSeries = aggregateCpMetricChart(plans, 'harvestArea', keyFn);
    const areaByName = {};
    areaSeries.forEach(s => { areaByName[s.name] = s.values; });
    harvestSeries.forEach(s => {
        s.areaValues = areaByName[s.name] || new Array(CP_HARVEST_PERIODS).fill(0);
    });
    return harvestSeries;
}

/** メーカー比率（面積・枚数・収穫量ベース） */
function aggregateCpMakerRatio(plans) {
    const map = {};
    (plans || []).forEach(plan => {
        if (!plan || !String(plan.variety || '').trim()) return;
        const maker = getCpPlanMakerName_(plan);
        if (!map[maker]) map[maker] = { maker: maker, area: 0, trays: 0, yield: 0, count: 0 };
        map[maker].area += Number(plan.areaA) || 0;
        map[maker].trays += Number(plan.trays) || 0;
        map[maker].yield += Number(plan.yield) || 0;
        map[maker].count += 1;
    });
    const rows = Object.keys(map).map(k => map[k]);
    const totalArea = rows.reduce((s, r) => s + r.area, 0);
    const totalTrays = rows.reduce((s, r) => s + r.trays, 0);
    const totalYield = rows.reduce((s, r) => s + r.yield, 0);
    // 比率の主軸: 面積 → 無ければ枚数 → 収穫量 → 件数
    const basis = totalArea > 0 ? 'area' : (totalTrays > 0 ? 'trays' : (totalYield > 0 ? 'yield' : 'count'));
    const total = basis === 'area' ? totalArea
        : (basis === 'trays' ? totalTrays : (basis === 'yield' ? totalYield : rows.length));
    rows.forEach((r, idx) => {
        const v = basis === 'area' ? r.area
            : (basis === 'trays' ? r.trays : (basis === 'yield' ? r.yield : r.count));
        r.value = v;
        r.ratio = total > 0 ? (v / total) : 0;
        r.color = CP_HARVEST_COLORS[idx % CP_HARVEST_COLORS.length];
    });
    rows.sort((a, b) => b.ratio - a.ratio || a.maker.localeCompare(b.maker, 'ja'));
    return { rows: rows, basis: basis, total: total, totalArea: totalArea, totalTrays: totalTrays, totalYield: totalYield };
}

function setCpGraphMetric(metric) {
    const m = String(metric || 'harvest').trim();
    window._cpGraphMetric = (m === 'planting' || m === 'sowing' || m === 'maker' || m === 'harvestArea') ? m : 'harvest';
    document.querySelectorAll('#cpGraphMetricTabs .cp-graph-metric-btn').forEach(btn => {
        btn.classList.toggle('is-active', btn.getAttribute('data-metric') === window._cpGraphMetric);
    });
    if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
}
window.setCpGraphMetric = setCpGraphMetric;

function updateCpGraphMetricChrome_(metric, crop) {
    const titleEl = document.getElementById('cpGraphMetricTitle');
    const hintEl = document.getElementById('cpGraphMetricHint');
    const bars = document.getElementById('cpHarvestChartBars');
    const axis = document.getElementById('cpHarvestChartAxis');
    const makerPanel = document.getElementById('cpMakerRatioPanel');
    const titles = {
        harvest: '収穫量・面積（半旬）',
        harvestArea: '収穫面積（半旬）',
        planting: '定植量・面積（半旬）',
        sowing: '播種量・枚数（半旬）',
        maker: 'メーカー比率'
    };
    const hints = {
        harvest: '収穫を塗った半旬ごとに収穫量を積み上げ表示します。各柱の下段に対応する面積(a)も表示されます。',
        harvestArea: '収穫を塗った半旬に、カードの面積(a)を収穫比率どおり配分して表示します（どの時期にどれだけの面積分を収穫するか）。',
        planting: '定植を塗った半旬に、カードの面積(a)を均等配分して表示します。',
        sowing: '播種を塗った半旬に、カードの枚数／株数を均等配分して表示します。',
        maker: '計画内の品種カードからメーカー構成比を集計します（面積優先。無ければ枚数→収穫量）。'
    };
    if (titleEl) titleEl.textContent = titles[metric] || titles.harvest;
    if (hintEl) hintEl.textContent = hints[metric] || hints.harvest;
    const isMaker = metric === 'maker';
    const frame = document.getElementById('cpHarvestChartFrame');
    if (frame) frame.style.display = isMaker ? 'none' : 'flex';
    if (bars) bars.style.display = isMaker ? 'none' : '';
    if (axis) axis.style.display = isMaker ? 'none' : '';
    if (makerPanel) makerPanel.style.display = isMaker ? '' : 'none';
    const cropEl = document.getElementById('cpHarvestChartCrop');
    if (cropEl) cropEl.textContent = crop ? `・${crop}` : '';
}

function renderCpMakerRatioPanel_(agg) {
    const panel = document.getElementById('cpMakerRatioPanel');
    const legendEl = document.getElementById('cpHarvestChartLegend');
    const totalEl = document.getElementById('cpHarvestChartTotal');
    if (!panel) return;
    const rows = (agg && agg.rows) || [];
    if (!rows.length) {
        panel.innerHTML = '<div style="color:#999; font-size:11px; text-align:center; padding:18px 8px;">メーカー情報のある品種カードがありません</div>';
        if (legendEl) legendEl.innerHTML = '';
        if (totalEl) totalEl.textContent = '';
        return;
    }
    const basisLabel = agg.basis === 'area' ? '面積比'
        : (agg.basis === 'trays' ? '枚数比' : (agg.basis === 'yield' ? '収穫量比' : '件数比'));
    if (totalEl) {
        totalEl.textContent = `${basisLabel} ／ ${rows.length}社`;
    }
    if (legendEl) {
        legendEl.innerHTML = rows.map(r =>
            `<span style="display:inline-flex;align-items:center;gap:3px;"><span style="width:8px;height:8px;border-radius:2px;background:${r.color};display:inline-block;"></span>${escapeCpHtmlAttr(r.maker)}</span>`
        ).join('');
    }
    // 積み上げバー
    let stack = '';
    rows.forEach(r => {
        const pct = Math.max(0, Math.round(r.ratio * 1000) / 10);
        if (pct <= 0) return;
        stack += `<div title="${escapeCpHtmlAttr(r.maker)}: ${pct}%" style="width:${pct}%; min-width:${pct > 0 ? '2px' : '0'}; height:100%; background:${r.color};"></div>`;
    });
    let list = rows.map(r => {
        const pct = Math.round(r.ratio * 1000) / 10;
        const detail = [
            r.area > 0 ? `${Math.round(r.area * 10) / 10}a` : '',
            r.trays > 0 ? `${r.trays.toLocaleString()}枚` : '',
            r.yield > 0 ? `収${Math.round(r.yield).toLocaleString()}` : ''
        ].filter(Boolean).join(' / ');
        return `<div style="display:flex; align-items:center; gap:8px; margin-top:6px; font-size:11px;">
          <span style="width:10px; height:10px; border-radius:2px; background:${r.color}; flex-shrink:0;"></span>
          <span style="font-weight:bold; color:#333; min-width:7em;">${escapeCpHtmlAttr(r.maker)}</span>
          <span style="font-weight:bold; color:#E65100; min-width:3.5em;">${pct}%</span>
          <span style="color:#888; font-size:10px;">${escapeCpHtmlAttr(detail || (r.count + '件'))}</span>
        </div>`;
    }).join('');
    panel.innerHTML = `
      <div style="height:18px; display:flex; width:100%; border-radius:4px; overflow:hidden; background:#f5f5f5; border:1px solid #eee;">${stack}</div>
      <div style="font-size:10px; color:#888; margin-top:4px;">集計基準: ${basisLabel}</div>
      ${list}`;
}

function syncCpHarvestScroll(barsId, axisId, targetsId) {
    const bars = document.getElementById(barsId);
    const axis = document.getElementById(axisId);
    const targets = targetsId ? document.getElementById(targetsId) : null;
    if (!bars || !axis) return;
    if (bars._cpScrollBound) {
        // 目標行が後から付いた場合も同期対象に含める
        if (targets && !bars._cpScrollTargets) {
            bars._cpScrollTargets = targets;
            bars.addEventListener('scroll', () => { targets.scrollLeft = bars.scrollLeft; });
            targets.addEventListener('scroll', () => {
                bars.scrollLeft = targets.scrollLeft;
                axis.scrollLeft = targets.scrollLeft;
            });
        }
        return;
    }
    bars._cpScrollBound = true;
    if (targets) bars._cpScrollTargets = targets;
    const syncFrom = (src) => {
        const left = src.scrollLeft;
        if (bars !== src) bars.scrollLeft = left;
        if (axis !== src) axis.scrollLeft = left;
        if (targets && targets !== src) targets.scrollLeft = left;
    };
    bars.addEventListener('scroll', () => syncFrom(bars));
    axis.addEventListener('scroll', () => syncFrom(axis));
    if (targets) targets.addEventListener('scroll', () => syncFrom(targets));
}

function collectCpHarvestPeriodTotals(series) {
    const totals = new Array(CP_HARVEST_PERIODS).fill(0);
    (series || []).forEach(s => {
        for (let i = 0; i < CP_HARVEST_PERIODS; i++) totals[i] += (s.values && s.values[i]) || 0;
    });
    return totals;
}

const CP_HARVEST_PERIOD_LABELS = ['上前', '上後', '中前', '中後', '下前', '下後'];

function getCpMonthLabel_(mIdx) {
    const months = getCpCalendarMonths();
    const m = months[mIdx];
    if (mIdx === 0) return '今年 ' + m + '月';
    if (mIdx === 12) return '来年 ' + m + '月';
    return m + '月';
}

function getCpPeriodShortLabel_(flatIdx) {
    return CP_HARVEST_PERIOD_LABELS[flatIdx % 6] || String((flatIdx % 6) + 1);
}

function getCpPeriodFullLabel_(flatIdx) {
    return getCpMonthLabel_(Math.floor(flatIdx / 6)) + ' ' + getCpPeriodShortLabel_(flatIdx);
}

function collectCpHarvestTotalsFromPlans_(plans) {
    const totals = new Array(CP_HARVEST_PERIODS).fill(0);
    (plans || []).forEach(plan => {
        const amounts = computePlanHarvestByPeriod(plan);
        for (let i = 0; i < CP_HARVEST_PERIODS; i++) totals[i] += amounts[i] || 0;
    });
    return totals;
}

function formatCpPlanHarvestRange_(plan) {
    const cells = getCpPlanTaskCells_(plan, 'harvesting');
    if (!cells.length) return '収穫なし';
    let min = cells[0].flatIndex;
    let max = cells[0].flatIndex;
    cells.forEach(c => {
        if (c.flatIndex < min) min = c.flatIndex;
        if (c.flatIndex > max) max = c.flatIndex;
    });
    if (min === max) return getCpPeriodFullLabel_(min);
    return getCpPeriodFullLabel_(min) + '〜' + getCpPeriodShortLabel_(max);
}

function setCpHarvestTargetApproveEnabled_(on) {
    const btn = document.getElementById('cpHtpApproveBtn');
    if (btn) btn.disabled = !on;
}

function invalidateCpHarvestTargetPreview_(msg) {
    window._cpHarvestTargetPreview = null;
    setCpHarvestTargetApproveEnabled_(false);
    const el = document.getElementById('cpHtpSimSection');
    if (!el) return;
    el.innerHTML = msg
        ? `<div style="font-size:12px; color:#888; background:#fafafa; border:1px dashed #ddd; border-radius:8px; padding:10px;">${msg}</div>`
        : '';
}

function readCpHtpTargetsFromDom_() {
    const targets = {};
    document.querySelectorAll('#cpHtpInputSection input.cp-htp-period').forEach(inp => {
        const idx = parseInt(inp.getAttribute('data-period'), 10);
        if (isNaN(idx)) return;
        const raw = String(inp.value || '').trim();
        if (raw === '') return;
        const n = parseFloat(raw);
        if (isFinite(n) && n >= 0) targets[idx] = n;
    });
    window._cpHarvestTargets = targets;
    return targets;
}

function syncCpHtpMonthSum_(mIdx) {
    const monthInp = document.querySelector(`#cpHtpInputSection input.cp-htp-month-total[data-month="${mIdx}"]`);
    if (!monthInp) return;
    let sum = 0;
    let filled = 0;
    for (let p = 0; p < 6; p++) {
        const inp = document.querySelector(`#cpHtpInputSection input.cp-htp-period[data-period="${mIdx * 6 + p}"]`);
        if (!inp) continue;
        const raw = String(inp.value || '').trim();
        if (raw === '') continue;
        const n = parseFloat(raw);
        if (!isFinite(n) || n < 0) continue;
        sum += n;
        filled += 1;
    }
    monthInp.value = filled ? String(Math.round(sum)) : '';
}

function onCpHtpPeriodInput(flatIdx) {
    syncCpHtpMonthSum_(Math.floor(Number(flatIdx) / 6));
    readCpHtpTargetsFromDom_();
    invalidateCpHarvestTargetPreview_('目標を変更したので、もう一度シミュレーションしてください。');
}
window.onCpHtpPeriodInput = onCpHtpPeriodInput;

function onCpHtpMonthInput(mIdx) {
    mIdx = Number(mIdx);
    const monthInp = document.querySelector(`#cpHtpInputSection input.cp-htp-month-total[data-month="${mIdx}"]`);
    const raw = monthInp ? String(monthInp.value || '').trim() : '';
    const current = window._cpHtpCurrentTotals || new Array(CP_HARVEST_PERIODS).fill(0);
    const idxs = [];
    for (let p = 0; p < 6; p++) {
        const i = mIdx * 6 + p;
        if ((current[i] || 0) > 0) idxs.push(i);
    }
    if (!idxs.length) return;
    if (raw === '') {
        idxs.forEach(i => {
            const inp = document.querySelector(`#cpHtpInputSection input.cp-htp-period[data-period="${i}"]`);
            if (inp) inp.value = '';
        });
    } else {
        const total = parseFloat(raw);
        if (!isFinite(total) || total < 0) return;
        const weightSum = idxs.reduce((s, i) => s + (current[i] || 0), 0);
        let assigned = 0;
        idxs.forEach((i, n) => {
            const inp = document.querySelector(`#cpHtpInputSection input.cp-htp-period[data-period="${i}"]`);
            if (!inp) return;
            let v;
            if (n === idxs.length - 1) v = Math.max(0, Math.round(total - assigned));
            else v = weightSum > 0
                ? Math.round(total * (current[i] / weightSum))
                : Math.round(total / idxs.length);
            assigned += v;
            inp.value = String(v);
        });
    }
    readCpHtpTargetsFromDom_();
    invalidateCpHarvestTargetPreview_('目標を変更したので、もう一度シミュレーションしてください。');
}
window.onCpHtpMonthInput = onCpHtpMonthInput;

function renderCpHarvestTargetPlanInputs_(plans) {
    const wrap = document.getElementById('cpHtpInputSection');
    if (!wrap) return;
    const totals = collectCpHarvestTotalsFromPlans_(plans);
    window._cpHtpCurrentTotals = totals;
    if (!window._cpHarvestTargets) window._cpHarvestTargets = {};
    Object.keys(window._cpHarvestTargets).forEach(k => {
        const idx = parseInt(k, 10);
        if (!(totals[idx] > 0)) delete window._cpHarvestTargets[idx];
    });

    const activeCount = totals.filter(v => v > 0).length;
    if (!activeCount) {
        wrap.innerHTML = '<div style="font-size:13px; color:#c62828; background:#ffebee; border:1px solid #ef9a9a; border-radius:8px; padding:12px;">収穫を塗った品種カードがありません。先に作型の収穫期間を塗ってから、目標収穫量を入れてください。</div>';
        return;
    }

    const yearBlocks = [
        { title: '今年', start: 0, end: 12 },
        { title: '来年', start: 12, end: 18 }
    ];
    let html = `<div style="font-size:12px; font-weight:bold; color:#E65100; margin-bottom:8px;">1. 期間別の目標収穫量</div>`;
    yearBlocks.forEach(block => {
        html += `<div style="font-size:11px; font-weight:bold; color:#888; margin:10px 0 6px;">${block.title}</div>`;
        html += `<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:8px;">`;
        for (let mIdx = block.start; mIdx < block.end; mIdx++) {
            const monthCurrent = totals.slice(mIdx * 6, mIdx * 6 + 6).reduce((s, v) => s + (v || 0), 0);
            const hasHarvest = monthCurrent > 0;
            let monthTargetSum = 0;
            let monthFilled = 0;
            for (let p = 0; p < 6; p++) {
                const t = window._cpHarvestTargets[mIdx * 6 + p];
                if (t == null || !isFinite(t)) continue;
                monthTargetSum += t;
                monthFilled += 1;
            }
            html += `<div class="cp-htp-month${hasHarvest ? '' : ' is-disabled'}">`;
            html += `<div style="display:flex; justify-content:space-between; align-items:baseline; gap:8px;">`;
            html += `<div style="font-size:12px; font-weight:bold; color:#333;">${getCpMonthLabel_(mIdx)}</div>`;
            html += `<div style="font-size:10px; color:#888;">現状 ${Math.round(monthCurrent).toLocaleString()}</div>`;
            html += `</div>`;
            if (!hasHarvest) {
                html += `<div style="font-size:10px; color:#aaa; margin-top:6px;">収穫期間なし</div>`;
            } else {
                html += `<label style="display:flex; align-items:center; gap:6px; margin-top:6px; font-size:11px; color:#555;">月目標`;
                html += `<input type="number" min="0" step="1" class="cp-htp-month-total" data-month="${mIdx}" value="${monthFilled ? Math.round(monthTargetSum) : ''}" placeholder="按分" onchange="onCpHtpMonthInput(${mIdx})" style="flex:1; min-width:0; height:26px; padding:2px 6px; border:1px solid #FFB74D; border-radius:4px; font-size:12px; box-sizing:border-box;">`;
                html += `</label>`;
                html += `<div class="cp-htp-period-grid">`;
                for (let p = 0; p < 6; p++) {
                    const i = mIdx * 6 + p;
                    const cur = totals[i] || 0;
                    const enabled = cur > 0;
                    const shown = (window._cpHarvestTargets[i] != null && isFinite(window._cpHarvestTargets[i]))
                        ? String(window._cpHarvestTargets[i]) : '';
                    html += `<label style="display:flex; flex-direction:column; gap:2px; font-size:9px; color:${enabled ? '#666' : '#bbb'};">`;
                    html += `<span>${getCpPeriodShortLabel_(i)}</span>`;
                    html += `<input type="number" min="0" step="1" class="cp-htp-period" data-period="${i}" value="${shown}" ${enabled ? '' : 'disabled'} placeholder="${enabled ? Math.round(cur) : '-'}" title="${getCpPeriodFullLabel_(i)} 現状 ${Math.round(cur).toLocaleString()}" onchange="onCpHtpPeriodInput(${i})" style="width:100%; height:24px; padding:0 2px; border:1px solid ${enabled ? '#FFCC80' : '#eee'}; border-radius:3px; font-size:11px; text-align:center; box-sizing:border-box; background:${enabled ? '#fff' : '#f5f5f5'};">`;
                    html += `</label>`;
                }
                html += `</div>`;
            }
            html += `</div>`;
        }
        html += `</div>`;
    });
    wrap.innerHTML = html;
}

function previewScaledPlanQty_(plan, scale) {
    let s = Number(scale);
    if (!isFinite(s) || s < 0) s = 0;
    if (s > 100) s = 100;
    const mode = plan.inputMode === 'trays' ? 'trays' : 'area';
    const curArea = Number(plan.areaA) || 0;
    const curTrays = Number(plan.trays) || 0;
    const curYield = Number(plan.yield) || 0;
    if (mode === 'trays') {
        const nextTrays = Math.max(0, Math.round(curTrays * s));
        const ratio = curTrays > 0 ? (nextTrays / curTrays) : s;
        return {
            mode: mode,
            scale: s,
            curArea: curArea,
            nextArea: Math.max(0, Math.round(curArea * ratio * 10) / 10),
            curTrays: curTrays,
            nextTrays: nextTrays,
            curYield: curYield,
            nextYield: Math.max(0, Math.round(curYield * ratio))
        };
    }
    const nextArea = Math.max(0, Math.round(curArea * s * 10) / 10);
    const ratio = curArea > 0 ? (nextArea / curArea) : s;
    return {
        mode: mode,
        scale: s,
        curArea: curArea,
        nextArea: nextArea,
        curTrays: curTrays,
        nextTrays: Math.max(0, Math.round(curTrays * ratio)),
        curYield: curYield,
        nextYield: Math.max(0, Math.round(curYield * ratio))
    };
}

function buildCpHarvestTargetPreview_(plans, targets) {
    const solved = solveCpHarvestTargetScales(plans, targets);
    if (!solved) return null;
    const contrib = solved.plans.map(plan => computePlanHarvestByPeriod(plan));
    const rows = solved.plans.map((plan, i) => {
        const qty = previewScaledPlanQty_(plan, solved.scales[i]);
        return {
            planId: plan.id,
            variety: String(plan.variety || '未設定'),
            range: formatCpPlanHarvestRange_(plan),
            ...qty
        };
    });
    const periodRows = solved.periods.map(period => {
        let current = 0;
        let predicted = 0;
        contrib.forEach((row, v) => {
            current += row[period] || 0;
            predicted += solved.scales[v] * (row[period] || 0);
        });
        return {
            period: period,
            label: getCpPeriodFullLabel_(period),
            target: Number(targets[period]) || 0,
            current: current,
            predicted: predicted
        };
    });
    const monthMap = {};
    periodRows.forEach(r => {
        const mIdx = Math.floor(r.period / 6);
        if (!monthMap[mIdx]) {
            monthMap[mIdx] = { mIdx: mIdx, label: getCpMonthLabel_(mIdx), target: 0, current: 0, predicted: 0 };
        }
        monthMap[mIdx].target += r.target;
        monthMap[mIdx].current += r.current;
        monthMap[mIdx].predicted += r.predicted;
    });
    const rmse = Math.sqrt(solved.residual / Math.max(1, solved.periods.length));
    return { rows: rows, periodRows: periodRows, months: Object.keys(monthMap).map(k => monthMap[k]), rmse: rmse, solved: solved, targets: Object.assign({}, targets) };
}

function renderCpHarvestTargetSimulation_(preview, errorText) {
    const el = document.getElementById('cpHtpSimSection');
    if (!el) return;
    if (errorText) {
        el.innerHTML = `<div style="font-size:12px; color:#c62828; background:#ffebee; border:1px solid #ef9a9a; border-radius:8px; padding:10px;">${errorText}</div>`;
        return;
    }
    if (!preview) {
        el.innerHTML = '';
        return;
    }
    const fmt = (n, digits) => {
        const v = Number(n) || 0;
        return (digits ? (Math.round(v * 10) / 10) : Math.round(v)).toLocaleString('ja-JP');
    };
    const varietyRows = preview.rows.map(r => {
        const scale = Math.round(r.scale * 100) / 100;
        return `<tr>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8; font-weight:bold;">${escapeCpHtmlAttr(r.variety)}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8; color:#888; font-size:11px; white-space:nowrap;">${escapeCpHtmlAttr(r.range)}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8; text-align:right;">${fmt(r.curArea, 1)}a</td>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8; text-align:right; font-weight:bold; color:#2e7d32;">${fmt(r.nextArea, 1)}a</td>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8; text-align:right;">${fmt(r.curYield)}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8; text-align:right; font-weight:bold; color:#E65100;">${fmt(r.nextYield)}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8; text-align:right;">×${scale}</td>
        </tr>`;
    }).join('');
    const monthRows = preview.months.map(m => {
        const diff = Math.round(m.predicted - m.target);
        const diffColor = Math.abs(diff) <= 1 ? '#2e7d32' : '#c62828';
        return `<tr>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8;">${escapeCpHtmlAttr(m.label)}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8; text-align:right;">${fmt(m.current)}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8; text-align:right; font-weight:bold;">${fmt(m.target)}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8; text-align:right;">${fmt(m.predicted)}</td>
          <td style="padding:6px 8px; border-bottom:1px solid #f0e6d8; text-align:right; color:${diffColor};">${diff > 0 ? '+' : ''}${fmt(diff)}</td>
        </tr>`;
    }).join('');
    const rmseNote = preview.rmse > 1
        ? `目標との平均誤差 約${Math.round(preview.rmse).toLocaleString()}（作型の重なりにより完全一致しない場合があります）`
        : '目標期間に対して近い面積配分です';
    el.innerHTML = `
      <div style="font-size:12px; font-weight:bold; color:#E65100; margin-bottom:8px;">2. シミュレーション結果（まだ反映していません）</div>
      <div style="font-size:11px; color:#666; margin-bottom:8px;">${rmseNote}</div>
      <div style="overflow:auto; border:1px solid #ffe0b2; border-radius:8px; margin-bottom:10px;">
        <table style="width:100%; border-collapse:collapse; font-size:12px;">
          <thead><tr style="background:#FFF3E0; color:#E65100;">
            <th style="padding:6px 8px; text-align:left;">品種</th>
            <th style="padding:6px 8px; text-align:left;">収穫期間</th>
            <th style="padding:6px 8px; text-align:right;">現状面積</th>
            <th style="padding:6px 8px; text-align:right;">計画面積</th>
            <th style="padding:6px 8px; text-align:right;">現状収穫</th>
            <th style="padding:6px 8px; text-align:right;">計画収穫</th>
            <th style="padding:6px 8px; text-align:right;">倍率</th>
          </tr></thead>
          <tbody>${varietyRows}</tbody>
        </table>
      </div>
      <div style="overflow:auto; border:1px solid #ffe0b2; border-radius:8px;">
        <table style="width:100%; border-collapse:collapse; font-size:12px;">
          <thead><tr style="background:#FFF8E1; color:#F57F17;">
            <th style="padding:6px 8px; text-align:left;">期間</th>
            <th style="padding:6px 8px; text-align:right;">現状</th>
            <th style="padding:6px 8px; text-align:right;">目標</th>
            <th style="padding:6px 8px; text-align:right;">計画</th>
            <th style="padding:6px 8px; text-align:right;">差</th>
          </tr></thead>
          <tbody>${monthRows}</tbody>
        </table>
      </div>
      <div style="font-size:11px; color:#888; margin-top:8px;">承認すると、各品種カードの面積（または枚数）が計画値に書き込まれます。元に戻すで取り消せます。</div>`;
}

function openCpHarvestTargetPlanDialog() {
    const dlg = document.getElementById('cpHarvestTargetPlanDialog');
    if (!dlg) {
        alert('画面の読み込み中です。少し待って再度お試しください。');
        return;
    }
    const plans = (typeof collectCurrentCpPlansFromDom === 'function')
        ? collectCurrentCpPlansFromDom()
        : (cpPlans || []);
    renderCpHarvestTargetPlanInputs_(plans);
    invalidateCpHarvestTargetPreview_('期間別の目標を入れて「シミュレーション」を押すと、品種ごとの面積が出ます。');
    dlg.style.display = 'flex';
}
window.openCpHarvestTargetPlanDialog = openCpHarvestTargetPlanDialog;

function closeCpHarvestTargetPlanDialog() {
    const dlg = document.getElementById('cpHarvestTargetPlanDialog');
    if (dlg) dlg.style.display = 'none';
}
window.closeCpHarvestTargetPlanDialog = closeCpHarvestTargetPlanDialog;

function runCpHarvestTargetSimulation() {
    const targets = readCpHtpTargetsFromDom_();
    if (!Object.keys(targets).length) {
        window._cpHarvestTargetPreview = null;
        setCpHarvestTargetApproveEnabled_(false);
        renderCpHarvestTargetSimulation_(null, '目標値が入力されていません。収穫がある月または半旬に数値を入れてください。');
        return;
    }
    const plans = (typeof collectCurrentCpPlansFromDom === 'function')
        ? collectCurrentCpPlansFromDom()
        : (cpPlans || []);
    const preview = buildCpHarvestTargetPreview_(plans, targets);
    if (!preview) {
        window._cpHarvestTargetPreview = null;
        setCpHarvestTargetApproveEnabled_(false);
        renderCpHarvestTargetSimulation_(null, '調整できる品種・収穫データがありません。収穫を塗った品種カードがあるか確認してください。');
        return;
    }
    window._cpHarvestTargetPreview = preview;
    setCpHarvestTargetApproveEnabled_(true);
    renderCpHarvestTargetSimulation_(preview);
    const simEl = document.getElementById('cpHtpSimSection');
    if (simEl && typeof simEl.scrollIntoView === 'function') {
        simEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}
window.runCpHarvestTargetSimulation = runCpHarvestTargetSimulation;

function applyCpHarvestTargetPreview_(preview) {
    if (!preview || !preview.rows) return 0;
    let changed = 0;
    preview.rows.forEach(row => {
        const live = (cpPlans || []).find(p => p && p.id === row.planId);
        if (!live) return;
        const mode = live.inputMode === 'trays' ? 'trays' : 'area';
        if (mode === 'trays') {
            const next = Math.max(0, Math.round(Number(row.nextTrays) || 0));
            if (Math.round(Number(live.trays) || 0) === next) return;
            live.trays = next;
            const el = document.getElementById('trays_' + live.id);
            if (el && typeof window.ensureCpNumericSelectValue === 'function') {
                window.ensureCpNumericSelectValue(el, next, 0);
            } else if (el) el.value = String(next);
        } else {
            const next = Math.max(0, Math.round((Number(row.nextArea) || 0) * 10) / 10);
            if (Math.round((Number(live.areaA) || 0) * 10) / 10 === next) return;
            live.areaA = next;
            const el = document.getElementById('area_' + live.id);
            if (el && typeof window.ensureCpNumericSelectValue === 'function') {
                window.ensureCpNumericSelectValue(el, next, 1);
            } else if (el) el.value = String(next);
        }
        if (typeof window.updateRowCalculations === 'function') {
            window.updateRowCalculations(live.id);
        } else if (typeof updateRowCalculations === 'function') {
            updateRowCalculations(live.id);
        }
        changed += 1;
    });
    if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
    if (typeof refreshCpPlanLeftSummary === 'function') refreshCpPlanLeftSummary();
    if (window.PassionMapTempGuide) window.PassionMapTempGuide.refreshWarnings();
    if (typeof window.pushCpEditHistory === 'function') window.pushCpEditHistory();
    return changed;
}

function approveCpHarvestTargetPlan() {
    const preview = window._cpHarvestTargetPreview;
    if (!preview) {
        alert('先にシミュレーションしてください。');
        return;
    }
    const extreme = preview.rows.some(r => r.scale > 50 || (r.scale > 0 && r.scale < 0.05));
    if (extreme) {
        const list = preview.rows.map(r => `${r.variety}: ×${Math.round(r.scale * 100) / 100}`).join('\n');
        if (!confirm('面積倍率が大きく変わる可能性があります。承認して反映しますか？\n\n' + list)) return;
    } else if (!confirm('シミュレーション結果の面積を計画に反映しますか？')) {
        return;
    }
    const changed = applyCpHarvestTargetPreview_(preview);
    closeCpHarvestTargetPlanDialog();
    window._cpHarvestTargetPreview = null;
    setCpHarvestTargetApproveEnabled_(false);
    const msg = changed === 0
        ? '面積の変更はありませんでした（すでに近い状態です）。'
        : `${changed}件の品種面積／枚数を目標収穫量に合わせて反映しました。`;
    if (typeof customAlert === 'function') customAlert(msg);
    else alert(msg);
}
window.approveCpHarvestTargetPlan = approveCpHarvestTargetPlan;

/** 正規方程式を解く簡易ガウス＝ジョルダン（正方行列） */
function solveLinearSystem_(A, b) {
    const n = b.length;
    if (!n) return [];
    const M = A.map((row, i) => row.slice().concat([b[i]]));
    for (let col = 0; col < n; col++) {
        let pivot = col;
        for (let r = col + 1; r < n; r++) {
            if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
        }
        if (Math.abs(M[pivot][col]) < 1e-12) return null;
        if (pivot !== col) {
            const tmp = M[col];
            M[col] = M[pivot];
            M[pivot] = tmp;
        }
        const div = M[col][col];
        for (let c = col; c <= n; c++) M[col][c] /= div;
        for (let r = 0; r < n; r++) {
            if (r === col) continue;
            const f = M[r][col];
            if (Math.abs(f) < 1e-15) continue;
            for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
        }
    }
    return M.map(row => row[n]);
}

/**
 * 目標半旬に合わせて各品種スケールを最小二乗で求める。
 * @returns {{ scales: number[], planIds: string[], periods: number[], residual: number }|null}
 */
function solveCpHarvestTargetScales(plans, targetsMap) {
    const list = (plans || []).filter(p => p && String(p.variety || '').trim());
    if (!list.length) return null;

    const contrib = list.map(plan => computePlanHarvestByPeriod(plan));
    const periods = Object.keys(targetsMap || {})
        .map(k => parseInt(k, 10))
        .filter(i => isFinite(i) && i >= 0 && i < CP_HARVEST_PERIODS && targetsMap[i] != null && isFinite(targetsMap[i]))
        .sort((a, b) => a - b);
    if (!periods.length) return null;

    // 目標半旬に寄与がある品種だけ変数にする
    const varIdx = [];
    for (let v = 0; v < list.length; v++) {
        let hit = false;
        for (let p = 0; p < periods.length; p++) {
            if ((contrib[v][periods[p]] || 0) > 0) { hit = true; break; }
        }
        if (hit) varIdx.push(v);
    }
    if (!varIdx.length) return null;

    const m = periods.length;
    const n = varIdx.length;
    // A: m x n, A[i][j] = contrib[varIdx[j]][periods[i]]
    // 正規方程式 (A^T A) s = A^T b
    const AtA = Array.from({ length: n }, () => new Array(n).fill(0));
    const Atb = new Array(n).fill(0);
    for (let i = 0; i < m; i++) {
        const period = periods[i];
        const bi = Number(targetsMap[period]) || 0;
        for (let j = 0; j < n; j++) {
            const aij = contrib[varIdx[j]][period] || 0;
            Atb[j] += aij * bi;
            for (let k = 0; k < n; k++) {
                AtA[j][k] += aij * (contrib[varIdx[k]][period] || 0);
            }
        }
    }

    // ランク不足対策: 対角に微小リidge
    for (let j = 0; j < n; j++) AtA[j][j] += 1e-8;

    let s = solveLinearSystem_(AtA, Atb);
    if (!s) {
        // フォールバック: 各品種を独立に、関係半旬の倍率の平均
        s = varIdx.map(v => {
            let num = 0;
            let den = 0;
            periods.forEach(period => {
                const c = contrib[v][period] || 0;
                if (c <= 0) return;
                const t = Number(targetsMap[period]) || 0;
                // その半旬の現状合計
                let total = 0;
                contrib.forEach(row => { total += row[period] || 0; });
                if (total <= 0) return;
                const share = c / total;
                const desired = t * share;
                num += desired;
                den += c;
            });
            return den > 0 ? num / den : 1;
        });
    }

    const scalesAll = list.map(() => 1);
    varIdx.forEach((v, j) => {
        let sv = s[j];
        if (!isFinite(sv) || sv < 0) sv = 0;
        scalesAll[v] = sv;
    });

    let residual = 0;
    periods.forEach(period => {
        let pred = 0;
        list.forEach((plan, v) => { pred += scalesAll[v] * (contrib[v][period] || 0); });
        const err = pred - (Number(targetsMap[period]) || 0);
        residual += err * err;
    });

    return {
        scales: scalesAll,
        planIds: list.map(p => p.id),
        periods: periods,
        residual: residual,
        plans: list
    };
}

function formatCpChartNumber_(v, decimals) {
    const n = Number(v) || 0;
    if (!(n > 0)) return '0';
    const d = decimals > 0 ? decimals : 0;
    if (d > 0) {
        const r = Math.round(n * Math.pow(10, d)) / Math.pow(10, d);
        return r.toLocaleString('ja-JP', { maximumFractionDigits: d, minimumFractionDigits: 0 });
    }
    const r = Math.round(n);
    if (r >= 100000) return Math.round(r / 10000) + '万';
    if (r >= 10000) return (Math.round(r / 1000) / 10) + '万';
    return r.toLocaleString();
}

function renderCpHarvestChart(barsEl, axisEl, legendEl, series, options) {
    const opts = options || {};
    const barH = opts.barHeight || 56;
    const barW = opts.barWidth || 8;
    const months = getCpCalendarMonths();
    const seriesList = series || [];
    const showValues = opts.showValues === true || (opts.showValues !== false && barW >= 18);
    const valueH = showValues ? (opts.dualValueLabels ? 28 : 16) : 0;
    const unit = String(opts.unit || '');
    const subUnit = String(opts.subUnit || '');
    const decimals = opts.valueDecimals != null ? opts.valueDecimals : 0;
    const subDecimals = opts.subValueDecimals != null ? opts.subValueDecimals : 1;
    const yearNum = Number(opts.year) || (typeof getCpVal === 'function' ? Number(getCpVal('cpYear', true)) : 0) || new Date().getFullYear();
    const yAxisEl = opts.yAxisEl || null;

    let maxVal = 0;
    const colAreaSums = new Array(CP_HARVEST_PERIODS).fill(0);
    for (let i = 0; i < CP_HARVEST_PERIODS; i++) {
        let sum = 0;
        seriesList.forEach(s => {
            sum += (s.values[i] || 0);
            if (Array.isArray(s.areaValues)) colAreaSums[i] += (s.areaValues[i] || 0);
        });
        if (sum > maxVal) maxVal = sum;
    }
    let totalArea = 0;
    colAreaSums.forEach(v => { totalArea += v; });

    if (legendEl) {
        legendEl.innerHTML = seriesList.map(s =>
            `<span style="display:inline-flex;align-items:center;gap:3px;"><span style="width:8px;height:8px;border-radius:2px;background:${s.color};display:inline-block;"></span>${s.name}</span>`
        ).join('');
    }

    const clearYAxis = () => {
        if (yAxisEl) yAxisEl.innerHTML = '';
    };

    if (!barsEl) return { total: 0, maxVal: 0 };
    if (!seriesList.length || maxVal <= 0) {
        const emptyMsg = opts.emptyMessage || 'データがありません';
        barsEl.innerHTML = `<div style="color:#999; font-size:11px; text-align:center; padding-top:${Math.max(8, barH / 2 - 8)}px; width:100%;">${emptyMsg}</div>`;
        if (axisEl) axisEl.innerHTML = '';
        clearYAxis();
        return { total: 0, maxVal: 0 };
    }

    const totalH = barH + valueH;
    if (yAxisEl) {
        const mid = maxVal / 2;
        yAxisEl.innerHTML =
            `<div style="height:${valueH}px;"></div>` +
            `<div style="height:${barH}px; display:flex; flex-direction:column; justify-content:space-between; padding-right:4px;">` +
            `<span>${formatCpChartNumber_(maxVal, decimals)}${unit}</span>` +
            `<span>${formatCpChartNumber_(mid, decimals)}</span>` +
            `<span>0</span>` +
            `</div>`;
    }

    const totalW = CP_HARVEST_PERIODS * barW;
    let barsHtml = `<div style="display:flex; align-items:flex-end; height:${totalH}px; width:${totalW}px; min-width:${totalW}px;">`;
    let total = 0;
    for (let i = 0; i < CP_HARVEST_PERIODS; i++) {
        let stack = '';
        let colSum = 0;
        seriesList.forEach(s => {
            const v = s.values[i] || 0;
            colSum += v;
            total += v;
            if (v > 0) {
                const h = Math.max(2, Math.round((v / maxVal) * (barH - 4)));
                const areaV = Array.isArray(s.areaValues) ? (s.areaValues[i] || 0) : 0;
                let tip = (typeof getCpPeriodFullLabel_ === 'function' ? getCpPeriodFullLabel_(i) + ' / ' : '') +
                    s.name + ': ' + formatCpChartNumber_(v, decimals) + unit;
                if (areaV > 0) tip += ' ／ ' + formatCpChartNumber_(areaV, subDecimals) + (subUnit || 'a');
                stack = `<div style="width:100%; height:${h}px; background:${s.color};" title="${tip.replace(/"/g, '&quot;')}"></div>` + stack;
            }
        });
        const monthIdx = Math.floor(i / 6);
        const monthEnd = (i % 6 === 5);
        const bg = monthIdx % 2 === 0 ? '#fff' : '#fff8e1';
        const border = monthEnd ? '1px solid #bdbdbd' : '1px solid #f0f0f0';
        const colArea = colAreaSums[i] || 0;
        let periodTip = (typeof getCpPeriodFullLabel_ === 'function' ? getCpPeriodFullLabel_(i) : '');
        if (colSum > 0) {
            if (opts.dualValueLabels) {
                periodTip += '  収穫 ' + formatCpChartNumber_(colSum, decimals) + unit;
                if (colArea > 0) periodTip += ' ／ 面積 ' + formatCpChartNumber_(colArea, subDecimals) + (subUnit || 'a');
            } else {
                periodTip += '  ' + formatCpChartNumber_(colSum, decimals) + unit;
            }
        }
        let valueLabelHtml = '';
        if (showValues && colSum > 0) {
            const mainLabel = formatCpChartNumber_(colSum, decimals);
            if (opts.dualValueLabels && colArea > 0) {
                valueLabelHtml = `<div class="cp-chart-col-value" style="height:auto; min-height:16px; line-height:1.15; padding-top:1px;">` +
                    `<div>${mainLabel}</div>` +
                    `<div style="font-size:8px; color:#2e7d32; font-weight:bold;">${formatCpChartNumber_(colArea, subDecimals)}a</div>` +
                    `</div>`;
            } else {
                valueLabelHtml = `<div class="cp-chart-col-value">${mainLabel}</div>`;
            }
        }
        barsHtml += `<div style="width:${barW}px; height:100%; display:flex; flex-direction:column; justify-content:flex-end; box-sizing:border-box; background:${bg}; border-right:${border};" title="${periodTip.replace(/"/g, '&quot;')}">` +
            (showValues ? valueLabelHtml : '') +
            `<div style="height:${barH}px; width:100%; display:flex; flex-direction:column; justify-content:flex-end;">${stack}</div>` +
            `</div>`;
    }
    barsHtml += '</div>';
    barsEl.innerHTML = barsHtml;

    if (axisEl) {
        const yearW = barW * 6 * 12;
        const nextW = barW * 6 * 6;
        let axisHtml = `<div style="width:${totalW}px; min-width:${totalW}px;">`;
        axisHtml += `<div style="display:flex;">` +
            `<div class="cp-chart-year-label" style="width:${yearW}px; border-right:1px solid #ffcc80;">${yearNum}年</div>` +
            `<div class="cp-chart-year-label" style="width:${nextW}px; background:#fff3e0; color:#EF6C00;">${yearNum + 1}年</div>` +
            `</div>`;
        axisHtml += `<div style="display:flex;">`;
        months.forEach((m, idx) => {
            const bg = idx % 2 === 0 ? '#fffde7' : '#fff';
            axisHtml += `<div class="cp-chart-month-label" style="width:${barW * 6}px; background:${bg}; border-right:1px solid #e0e0e0;">${m}月</div>`;
        });
        axisHtml += '</div></div>';
        axisEl.innerHTML = axisHtml;
    }

    return { total: total, maxVal: maxVal, barWidth: barW, totalArea: totalArea };
}

function refreshCpHarvestChart() {
    const bars = document.getElementById('cpHarvestChartBars');
    if (!bars) return;

    const plans = (typeof collectCurrentCpPlansFromDom === 'function')
        ? collectCurrentCpPlansFromDom()
        : (cpPlans || []);
    const cropList = getCpPlanCropList_();
    const crop = cropList.join('・') || (plans[0] && plans[0].crop) || '';
    // 複数作物のときは、同名品種が混ざらないよう作物名も付けて集計する
    const seriesLabel = p => (cropList.length > 1 ? (String(p.crop || '作物未設定') + ' ') : '') + String(p.variety || '未設定');
    const metric = window._cpGraphMetric || 'harvest';
    updateCpGraphMetricChrome_(metric, crop);

    if (metric === 'maker') {
        const agg = aggregateCpMakerRatio(plans);
        renderCpMakerRatioPanel_(agg);
        if (typeof scheduleRefreshCpWorkSchedulePanel === 'function') {
            scheduleRefreshCpWorkSchedulePanel();
        }
        return;
    }

    const series = metric === 'harvest'
        ? aggregateCpHarvestWithArea_(plans, seriesLabel)
        : aggregateCpMetricChart(plans, metric, seriesLabel);
    const emptyMessages = {
        harvest: '収穫を塗るとここに表示されます',
        harvestArea: '収穫を塗るとここに表示されます（面積が未入力のカードは含まれません）',
        planting: '定植を塗るとここに表示されます',
        sowing: '播種を塗るとここに表示されます'
    };
    const unitSuffix = metric === 'planting' || metric === 'harvestArea' ? 'a' : (metric === 'sowing' ? '枚' : '');
    const result = renderCpHarvestChart(
        bars,
        document.getElementById('cpHarvestChartAxis'),
        document.getElementById('cpHarvestChartLegend'),
        series,
        {
            barHeight: metric === 'harvest' ? 80 : 88,
            barWidth: 26,
            showValues: true,
            unit: unitSuffix,
            valueDecimals: (metric === 'planting' || metric === 'harvestArea') ? 1 : 0,
            dualValueLabels: metric === 'harvest',
            subUnit: 'a',
            subValueDecimals: 1,
            emptyMessage: emptyMessages[metric] || emptyMessages.harvest,
            yAxisEl: document.getElementById('cpHarvestChartYAxis'),
            year: typeof getCpVal === 'function' ? getCpVal('cpYear', true) : ''
        }
    );
    const totalEl = document.getElementById('cpHarvestChartTotal');
    if (totalEl) {
        if (result.total > 0 || (result.totalArea > 0 && metric === 'harvestArea')) {
            const displayTotal = metric === 'harvestArea'
                ? (result.totalArea > 0 ? result.totalArea : result.total)
                : result.total;
            const rounded = (metric === 'planting' || metric === 'harvestArea')
                ? (Math.round(displayTotal * 10) / 10)
                : Math.round(displayTotal);
            if (metric === 'harvest') {
                const areaRounded = Math.round((result.totalArea || 0) * 10) / 10;
                const parts = [`合計 ${rounded.toLocaleString()}`];
                if (areaRounded > 0) parts.push(`${areaRounded.toLocaleString()}a`);
                totalEl.textContent = parts.join(' ／ ');
            } else {
                totalEl.textContent = `合計 ${rounded.toLocaleString()}${unitSuffix}`;
            }
        } else {
            totalEl.textContent = '';
        }
    }
    syncCpHarvestScroll('cpHarvestChartBars', 'cpHarvestChartAxis', null);
    if (typeof scheduleRefreshCpWorkSchedulePanel === 'function') {
        scheduleRefreshCpWorkSchedulePanel();
    }
}

let cpCropHarvestSummaryCache = null;

async function openCropHarvestChartModal() {
    const modal = document.getElementById('cpCropHarvestModal');
    if (!modal) return;
    modal.style.display = 'flex';

    const yearSel = document.getElementById('cpCropHarvestYear');
    if (yearSel && yearSel.options.length === 0) {
        const cy = new Date().getFullYear();
        for (let y = cy - 1; y <= cy + 2; y++) {
            const opt = document.createElement('option');
            opt.value = String(y);
            opt.textContent = String(y);
            if (y === cy) opt.selected = true;
            yearSel.appendChild(opt);
        }
    }
    const formYear = typeof getCpVal === 'function' ? getCpVal('cpYear') : '';
    if (yearSel && formYear) yearSel.value = String(formYear);

    await refreshCropHarvestChartModal();
}

function closeCropHarvestChartModal() {
    const modal = document.getElementById('cpCropHarvestModal');
    if (modal) modal.style.display = 'none';
}

async function refreshCropHarvestChartModal() {
    const bars = document.getElementById('cpCropHarvestBars');
    if (!bars) return;
    const loading = window.AppLoading
        ? AppLoading.inline(bars, {
            label: '収穫サマリーを読み込み中...',
            detail: '作物別の半旬データを集計しています',
            delay: 0
        })
        : null;

    const yearSel = document.getElementById('cpCropHarvestYear');
    const modeSel = document.getElementById('cpCropHarvestMode');
    const year = yearSel ? yearSel.value : String(new Date().getFullYear());
    const mode = modeSel ? modeSel.value : 'both';

    try {
        const needFetch = !cpCropHarvestSummaryCache || String(cpCropHarvestSummaryCache.year) !== String(year);
        if (needFetch) {
            cpCropHarvestSummaryCache = await callGAS('getCultivationHarvestSummary', { year: year });
        }
        const data = cpCropHarvestSummaryCache;
        if (!data || data.success === false) {
            if (loading) loading.done();
            bars.innerHTML = `<div style="color:#d32f2f;font-size:12px;text-align:center;padding-top:40px;">${(data && data.message) || '取得に失敗しました'}</div>`;
            return;
        }

        const series = (data.crops || []).map((c, idx) => {
            let values;
            if (mode === 'planned') values = c.planned.slice();
            else if (mode === 'executed') values = c.executed.slice();
            else {
                values = c.planned.map((v, i) => (v || 0) + (c.executed[i] || 0));
            }
            return {
                name: c.crop,
                color: CP_HARVEST_COLORS[idx % CP_HARVEST_COLORS.length],
                values: values
            };
        }).filter(s => s.values.some(v => v > 0));

        const result = renderCpHarvestChart(
            bars,
            document.getElementById('cpCropHarvestAxis'),
            document.getElementById('cpCropHarvestLegend'),
            series,
            { barHeight: 120, barWidth: 14, showValues: false, year: year }
        );
        const totalEl = document.getElementById('cpCropHarvestTotal');
        if (totalEl) totalEl.textContent = result.total > 0 ? `合計 ${result.total.toLocaleString()}` : '';
        syncCpHarvestScroll('cpCropHarvestBars', 'cpCropHarvestAxis');
        if (loading) loading.done();
    } catch (e) {
        if (loading) loading.done();
        bars.innerHTML = `<div style="color:#d32f2f;font-size:12px;text-align:center;padding-top:40px;">エラー: ${e.message || e}</div>`;
    }
}

window.refreshCpHarvestChart = refreshCpHarvestChart;
window.openCropHarvestChartModal = openCropHarvestChartModal;
window.closeCropHarvestChartModal = closeCropHarvestChartModal;
window.refreshCropHarvestChartModal = refreshCropHarvestChartModal;

let cpLoadedPlanKey = null;
let cpPlanNameManuallyEdited = false;
let cpSaveProgressTimer = null;
let cpSaveProgressHideTimer = null;
let cpProductionSyncState = { status: 'idle', at: '', error: '' };
let cpLastProductionSig = '';
let cpProductionAutosaveDirty = false;
const CP_SAVED_PLAN_LIST_CACHE_KEY = 'cpSavedPlanListCache';
const CP_PENDING_PLAN_SAVES_KEY = 'cpPendingPlanSaves';
window._cpPlanSaveSyncBusy = false;
/** 計画一覧キャッシュの世代。削除後に古い裏同期で復活するのを防ぐ */
let cpSavedPlanListCacheEpoch_ = 0;

function bumpCpSavedPlanListCacheEpoch_() {
    cpSavedPlanListCacheEpoch_ = (cpSavedPlanListCacheEpoch_ || 0) + 1;
    return cpSavedPlanListCacheEpoch_;
}

function getCachedSavedPlanList_() {
    try {
        const raw = localStorage.getItem(CP_SAVED_PLAN_LIST_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
        if (parsed && Array.isArray(parsed.list)) return parsed.list;
    } catch (e) { }
    return null;
}

function setCachedSavedPlanList_(list) {
    try {
        localStorage.setItem(CP_SAVED_PLAN_LIST_CACHE_KEY, JSON.stringify({
            savedAt: Date.now(),
            list: Array.isArray(list) ? list : []
        }));
    } catch (e) { }
}

/** epoch が一致するときだけ一覧キャッシュを更新（古い裏同期の書き戻し防止） */
function setCachedSavedPlanListIfCurrent_(list, epoch) {
    if (epoch != null && epoch !== cpSavedPlanListCacheEpoch_) return false;
    setCachedSavedPlanList_(list);
    return true;
}

function upsertCachedSavedPlanSummary_(summary) {
    if (!summary) return;
    const list = (getCachedSavedPlanList_() || []).slice();
    const key = buildCpPlanSaveKey(summary.year, summary.crop, summary.planName);
    const idx = list.findIndex(item =>
        buildCpPlanSaveKey(item.year, item.crop, item.planName || '') === key
    );
    const next = Object.assign({}, (idx >= 0 ? list[idx] : {}), summary, {
        lastUpdated: summary.lastUpdated || new Date().toISOString()
    });
    if (idx >= 0) list[idx] = next;
    else list.unshift(next);
    setCachedSavedPlanList_(list);
}

/** 端末キャッシュから計画を除外（削除直後の再表示・裏同期復活を防ぐ） */
function removeCachedSavedPlanSummary_(year, crop, planName) {
    bumpCpSavedPlanListCacheEpoch_();
    const key = buildCpPlanSaveKey(year, crop, planName);
    const list = (getCachedSavedPlanList_() || []).filter(item =>
        buildCpPlanSaveKey(item.year, item.crop, item.planName || '') !== key
    );
    setCachedSavedPlanList_(list);
    return list;
}

function getPendingPlanSaves_() {
    try {
        const raw = localStorage.getItem(CP_PENDING_PLAN_SAVES_KEY);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
    } catch (e) {
        return [];
    }
}

function setPendingPlanSaves_(arr) {
    try {
        localStorage.setItem(CP_PENDING_PLAN_SAVES_KEY, JSON.stringify(Array.isArray(arr) ? arr : []));
    } catch (e) { }
}

function queuePendingPlanSave_(entry) {
    const q = getPendingPlanSaves_().filter(x => x && x.saveKey !== entry.saveKey);
    q.push(entry);
    setPendingPlanSaves_(q);
}

function removePendingPlanSave_(saveKey) {
    setPendingPlanSaves_(getPendingPlanSaves_().filter(x => x && x.saveKey !== saveKey));
}

async function flushPendingCultivationPlanSaves_() {
    if (window._cpPlanSaveSyncBusy) return;
    if (typeof callGAS !== 'function') return;
    const q = getPendingPlanSaves_();
    if (!q.length) return;
    window._cpPlanSaveSyncBusy = true;
    try {
        while (true) {
            const pending = getPendingPlanSaves_();
            if (!pending.length) break;
            const job = pending[0];
            try {
                const saveResult = await callGAS('saveCultivationPlans', {
                    year: job.year,
                    crop: job.crop,
                    planType: job.planType,
                    planName: job.planName,
                    planDataArray: job.payloadPlans,
                    previousPlanName: job.previousPlanName || '',
                    previousCrop: job.previousCrop || '',
                    skipMaster: !!job.skipMaster,
                    skipScheduleSync: !!job.unexecutedOnly,
                    unexecutedOnly: !!job.unexecutedOnly
                });
                if (!job.skipMaster && job.croptypeParamsArray && job.croptypeParamsArray.length > 0) {
                    await callGAS('saveCroptypeDBBatch', { croptypes: job.croptypeParamsArray });
                }
                if (!job.skipMaster) {
                    try {
                        const master = await callGAS('getCultivationMaster');
                        if (master) {
                            cpMasterData = master;
                            localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
                        }
                    } catch (e) {
                        console.warn('栽培マスタ裏同期失敗:', e);
                    }
                }
                try {
                    const listEpoch = cpSavedPlanListCacheEpoch_;
                    const list = await callGAS('getSavedCultivationPlanList');
                    setCachedSavedPlanListIfCurrent_(list, listEpoch);
                } catch (e) {
                    console.warn('計画一覧キャッシュ更新失敗:', e);
                }
                removePendingPlanSave_(job.saveKey);

                // 開いたままの画面へ実行済みタグ等を反映
                if (saveResult && Array.isArray(saveResult.plans) && Array.isArray(cpPlans)) {
                    const byId = {};
                    saveResult.plans.forEach(p => {
                        if (p && p.id != null) byId[String(p.id)] = p;
                    });
                    cpPlans.forEach(p => {
                        const meta = byId[String(p.id)];
                        if (!meta) return;
                        p.status = meta.status || p.status;
                        p.tag = meta.tag || '';
                        p.executedAt = meta.executedAt || '';
                        const tagDisplay = document.getElementById('tagDisplay_' + p.id);
                        if (tagDisplay) tagDisplay.innerText = p.tag || '';
                    });
                }
                if (!job.unexecutedOnly) {
                    if (typeof loadData === 'function' && window.__scheduleBootstrapFinished) loadData();
                    else if (typeof fetchScheduleData === 'function' && window.__scheduleBootstrapFinished) fetchScheduleData();
                }
            } catch (e) {
                console.warn('栽培計画の裏同期失敗:', e);
                if (!job._notifiedFail) {
                    job._notifiedFail = true;
                    const rest = getPendingPlanSaves_().map(x =>
                        x.saveKey === job.saveKey ? Object.assign({}, x, { _notifiedFail: true }) : x
                    );
                    setPendingPlanSaves_(rest);
                    const msg = '以前の栽培計画に未同期のものがあり、サーバー同期に失敗しました。\n通信環境を確認後、もう一度「計画を保存」してください。\n' + (e && e.message ? e.message : e);
                    const notify = () => {
                        if (typeof customAlert === 'function') customAlert(msg);
                        else alert(msg);
                    };
                    // 起動中は画面を塞がない
                    if (window.__scheduleBootstrapFinished) setTimeout(notify, 300);
                    else setTimeout(notify, 5000);
                }
                break; // 次は次回起動/保存時に再試行
            }
        }
    } finally {
        window._cpPlanSaveSyncBusy = false;
        if (cpProductionAutosaveDirty) {
            cpProductionAutosaveDirty = false;
            if (typeof scheduleCpDraftAutosave_ === 'function') scheduleCpDraftAutosave_(800);
        }
    }
}

/** 起動完了後に未同期計画を裏同期（起動中の GAS 通信とぶつからないようにする） */
function schedulePendingCultivationPlanFlush_() {
    const tryFlush = () => {
        if (!window.__scheduleBootstrapFinished && window.scheduleBootstrapLoading) {
            setTimeout(tryFlush, 800);
            return;
        }
        setTimeout(() => {
            try { flushPendingCultivationPlanSaves_(); } catch (e) { }
        }, 1200);
    };
    setTimeout(tryFlush, 2500);
}
schedulePendingCultivationPlanFlush_();

function getCpPlanType() {
    const checked = document.querySelector('input[name="cpPlanType"]:checked');
    return checked ? String(checked.value || '').trim() : '';
}

function stripCpPlanTypeSuffix(value) {
    let s = String(value || '').trim();
    // 末尾の「本作」「試作」「本作2」「試作3」など
    s = s.replace(/\s+(?:本作|試作)\d*$/, '').trim();
    // 先頭の種別ラベル「試作 〜」「本作2 〜」
    s = s.replace(/^(?:本作|試作)\d*\s+/, '').trim();
    // 名称全体が種別だけの場合（例: 「試作」「試作2」）
    if (/^(?:本作|試作)\d*$/.test(s)) return '';
    return s;
}

function getCpPlanSeriesNumber(planName, planType) {
    const type = String(planType || '').trim() === '試作' ? '試作' : '本作';
    const m = String(planName || '').trim().match(new RegExp('\\s' + type + '(\\d*)$'));
    if (!m) return 1;
    return m[1] ? (parseInt(m[1], 10) || 1) : 1;
}

function buildCpPlanNameWithType(value, planType, seriesNum) {
    const type = String(planType || getCpPlanType()).trim() || '本作';
    const base = stripCpPlanTypeSuffix(value);
    const n = Math.max(1, Number(seriesNum) || 1);
    const suffix = n > 1 ? (type + n) : type;
    if (!type) return base;
    // 本体が空（名称が「試作」のみ等）なら種別だけ返す → 「試作 試作」を防ぐ
    if (!base) return suffix;
    const maxBaseLength = Math.max(0, 80 - suffix.length - 1);
    return `${base.slice(0, maxBaseLength).trim()} ${suffix}`.trim();
}

function buildCpPlanSaveKey(year, crop, planName) {
    return String(year) + '\t' + String(crop) + '\t' + String(planName || '').trim();
}

function getNextCpPlanSeriesName(year, crop, planType, existingPlanNames, locationOverride) {
    const type = planType === '試作' ? '試作' : '本作';
    let max = 0;
    const re = new RegExp('\\s' + type + '(\\d*)$');
    (existingPlanNames || []).forEach(name => {
        const m = String(name || '').trim().match(re);
        if (!m) return;
        const n = m[1] ? (parseInt(m[1], 10) || 1) : 1;
        if (n > max) max = n;
    });
    const next = Math.max(2, max + 1);
    return buildCpPlanNameWithType(buildCpPlanBaseName_(year, crop, locationOverride), type, next);
}

function chooseCpSaveConflictMode(existingName, newName) {
    return new Promise(resolve => {
        let modal = document.getElementById('cpSaveConflictModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'cpSaveConflictModal';
            modal.style.cssText = 'display:none; position:fixed; inset:0; z-index:12600; background:rgba(0,0,0,.55); align-items:center; justify-content:center; padding:14px; box-sizing:border-box;';
            document.body.appendChild(modal);
        }
        const esc = (s) => String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const finish = (mode) => {
            modal.style.display = 'none';
            modal.onclick = null;
            resolve(mode);
        };
        modal.innerHTML = `
          <div style="width:min(94vw,440px); background:#fff; border-radius:10px; padding:18px; box-sizing:border-box; box-shadow:0 8px 28px rgba(0,0,0,.3);">
            <h3 style="margin:0 0 8px; color:#e65100; font-size:17px;">同じ計画が既にあります</h3>
            <div style="font-size:13px; color:#444; line-height:1.5; margin-bottom:14px;">
              「${esc(existingName)}」は既に保存されています。<br>
              上書きしますか？それとも「${esc(newName)}」として新しく作成しますか？
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">
              <button type="button" id="cpSaveConflictOverwrite" style="padding:11px; background:#FF9800; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">上書き保存</button>
              <button type="button" id="cpSaveConflictCreate" style="padding:11px; background:#4CAF50; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">新規作成（${esc(newName)}）</button>
              <button type="button" id="cpSaveConflictCancel" style="padding:10px; background:#fff; color:#555; border:1px solid #bbb; border-radius:6px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
          </div>`;
        modal.style.display = 'flex';
        modal.onclick = (e) => { if (e.target === modal) finish(''); };
        document.getElementById('cpSaveConflictOverwrite').onclick = () => finish('overwrite');
        document.getElementById('cpSaveConflictCreate').onclick = () => finish('create');
        document.getElementById('cpSaveConflictCancel').onclick = () => finish('');
    });
}

function setCpPlanType(value, updateName) {
    const type = value === '試作' ? '試作' : '本作';
    const radio = document.querySelector(`input[name="cpPlanType"][value="${type}"]`);
    if (radio) radio.checked = true;
    syncCpPlanTypeButtonStyles_();
    if (updateName !== false) applyCpPlanTypeToName();
}

function applyCpPlanTypeToName() {
    const input = document.getElementById('cpPlanName');
    if (!input) return;
    const type = getCpPlanType() || '本作';
    const baseName = stripCpPlanTypeSuffix(input.value) || stripCpPlanTypeSuffix(getCpDefaultPlanName());
    // ラジオ切替時は番号なし（本作 / 試作）に戻す
    input.value = buildCpPlanNameWithType(baseName, type, 1);
    cpPlanNameManuallyEdited = input.value !== getCpDefaultPlanName();
}

function onCpPlanTypeChange() {
    syncCpPlanTypeButtonStyles_();
    applyCpPlanTypeToName();
}

function syncCpPlanTypeButtonStyles_() {
    document.querySelectorAll('.cp-plan-type-btn').forEach(label => {
        const input = label.querySelector('input[type="radio"]');
        if (input && input.checked) label.classList.add('is-checked');
        else label.classList.remove('is-checked');
    });
}

function getCpDefaultPlanName(yearOverride, cropOverride, planTypeOverride, seriesNum, locationOverride) {
    const year = String(yearOverride || getCpVal('cpYear', true) || new Date().getFullYear()).trim();
    const crop = String(cropOverride || getCpPlanPrimaryCrop_() || '').trim();
    const baseName = buildCpPlanBaseName_(year, crop, locationOverride);
    return buildCpPlanNameWithType(baseName, planTypeOverride || getCpPlanType(), seriesNum || 1);
}

/** 計画名の本体（年度 ＋ 拠点 ＋ 作物）。1計画＝1拠点 */
function buildCpPlanBaseName_(year, crop, locationOverride) {
    const y = String(year || '').trim() || String(new Date().getFullYear());
    const loc = String(
        locationOverride !== undefined && locationOverride !== null
            ? locationOverride
            : (typeof getCpVal === 'function' ? getCpVal('cpLocation') : '')
    ).trim();
    const c = String(crop || '').trim();
    const parts = [y + '年'];
    if (loc && loc !== 'custom') parts.push(loc);
    parts.push(c || '栽培計画');
    return parts.join(' ');
}

function updateCpDefaultPlanName() {
    const input = document.getElementById('cpPlanName');
    if (!input) return;
    if (!cpPlanNameManuallyEdited || !String(input.value || '').trim()) {
        input.value = getCpDefaultPlanName();
    }
}

function onCpPlanNameInput() {
    const input = document.getElementById('cpPlanName');
    if (!input) return;
    const value = String(input.value || '').trim();
    cpPlanNameManuallyEdited = !!value && value !== getCpDefaultPlanName();
    if (typeof scheduleCpDraftAutosave_ === 'function') scheduleCpDraftAutosave_(2000);
}

function setCpPlanName(value, options) {
    const input = document.getElementById('cpPlanName');
    const opts = options || {};
    const name = String(value || '').trim();
    if (input) input.value = name || getCpDefaultPlanName(opts.year, opts.crop);
    cpPlanNameManuallyEdited = !!opts.loaded || (!!name && name !== getCpDefaultPlanName(opts.year, opts.crop));
}

window.updateCpDefaultPlanName = updateCpDefaultPlanName;
window.onCpPlanNameInput = onCpPlanNameInput;
window.onCpPlanTypeChange = onCpPlanTypeChange;
window.applyCpPlanTypeToName = applyCpPlanTypeToName;

function updateCpSaveButtonLabel() {
    const btn = document.getElementById('btnCpSavePlan');
    if (!btn || btn.disabled) return;
    btn.textContent = '計画を保存';
    const executed = typeof cpHasExecutedPlans_ === 'function' && cpHasExecutedPlans_();
    btn.title = executed
        ? '実行済みの作型を含みます。押すと本番へ更新します。'
        : '本番へすぐ同期します。未実行の計画は編集のたびに自動保存されます';
}

function showCpToast(msg, isSuccess, durationMs) {
    if (isSuccess === undefined) isSuccess = true;
    const dur = durationMs || (isSuccess ? 3000 : 4500);
    let toast = document.getElementById('cpGlobalToast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'cpGlobalToast';
        toast.style.cssText = 'position:fixed; top:18px; left:50%; transform:translateX(-50%) translateY(-24px); opacity:0; padding:10px 22px; border-radius:8px; font-size:13px; font-weight:bold; color:#fff; box-shadow:0 4px 16px rgba(0,0,0,0.3); z-index:100005; transition:transform 0.25s ease, opacity 0.25s ease; pointer-events:none; max-width:90vw; text-align:center; line-height:1.4; white-space:pre-wrap;';
        document.body.appendChild(toast);
    }
    toast.style.background = isSuccess ? '#2E7D32' : '#C62828';
    toast.textContent = msg;
    requestAnimationFrame(() => {
        toast.style.transform = 'translateX(-50%) translateY(0)';
        toast.style.opacity = '1';
    });
    if (window._cpToastTimer) clearTimeout(window._cpToastTimer);
    window._cpToastTimer = setTimeout(() => {
        toast.style.transform = 'translateX(-50%) translateY(-24px)';
        toast.style.opacity = '0';
    }, dur);
}
window.showCpToast = showCpToast;

function setCpSaveProgress(percent, label, autoAdvanceTo) {
    const box = document.getElementById('cpSaveProgress');
    const bar = document.getElementById('cpSaveProgressBar');
    const labelEl = document.getElementById('cpSaveProgressLabel');
    if (!box || !bar || !labelEl) return;

    if (cpSaveProgressHideTimer) {
        clearTimeout(cpSaveProgressHideTimer);
        cpSaveProgressHideTimer = null;
    }
    if (cpSaveProgressTimer) {
        clearInterval(cpSaveProgressTimer);
        cpSaveProgressTimer = null;
    }

    box.style.display = 'block';
    bar.style.background = '#FF9800';
    bar.style.width = Math.max(0, Math.min(100, percent)) + '%';
    labelEl.style.color = '#795548';
    labelEl.textContent = label;

    const cap = Number(autoAdvanceTo) || 0;
    if (cap > percent) {
        let current = percent;
        cpSaveProgressTimer = setInterval(() => {
            current = Math.min(cap, current + 1);
            bar.style.width = current + '%';
            if (current >= cap) {
                clearInterval(cpSaveProgressTimer);
                cpSaveProgressTimer = null;
            }
        }, 700);
    }
}

function finishCpSaveProgress(success, customMsg) {
    if (cpSaveProgressTimer) {
        clearInterval(cpSaveProgressTimer);
        cpSaveProgressTimer = null;
    }
    const box = document.getElementById('cpSaveProgress');
    const bar = document.getElementById('cpSaveProgressBar');
    const labelEl = document.getElementById('cpSaveProgressLabel');
    if (!box || !bar || !labelEl) return;

    box.style.display = 'block';
    bar.style.width = '100%';
    bar.style.background = success ? '#4CAF50' : '#d32f2f';
    labelEl.style.color = success ? '#2e7d32' : '#c62828';
    labelEl.textContent = customMsg || (success ? '保存が完了しました' : '保存に失敗しました');
    cpSaveProgressHideTimer = setTimeout(() => {
        box.style.display = 'none';
        bar.style.width = '0%';
        cpSaveProgressHideTimer = null;
    }, success ? 1500 : 3500);
}

async function saveCultivationPlan(options) {
    const opts = options || {};
    if (opts.auto) {
        opts.silent = true;
        opts.keepOpen = true;
        opts.skipConflictCheck = true;
        opts.allowNoSowing = true;
        opts.skipMasterBgSync = true;
        opts.unexecutedOnly = true;
    }
    if (cpPlans.length === 0) {
        if (opts.auto) return false;
        if (!confirm("この計画タイプの作型がすべて削除されます。保存してよろしいですか？")) {
            return false;
        }
    }

    const btn = document.getElementById('btnCpSavePlan') || document.querySelector('#cultivationPlanModal button[onclick*="saveCultivationPlan"]');
    let acquiredSaveLock = false;

    try {
        // 自動保存実行中に手動保存が押された場合は待機
        if (!opts.auto && window._cpPlanSaveSyncBusy) {
            let waitCount = 0;
            while (window._cpPlanSaveSyncBusy && waitCount < 15) {
                await new Promise(res => setTimeout(res, 100));
                waitCount++;
            }
        }
        if (opts.auto && window._cpPlanSaveSyncBusy) {
            cpProductionAutosaveDirty = true;
            return false;
        }
        window._cpPlanSaveSyncBusy = true;
        acquiredSaveLock = true;

        const year = getCpVal('cpYear', true) || new Date().getFullYear();
        syncCpNormalCropFromSelect_();
        const crop = getCpPlanPrimaryCrop_();

        if (!crop) {
            if (opts.auto) return false;
            alert("作物が選択されていません。基本設定から作物を選択してください。");
            return false;
        }
        const planNameInput = document.getElementById('cpPlanName');
        const planType = getCpPlanType() || '本作';
        let planName = buildCpPlanNameWithType(
            String(planNameInput ? planNameInput.value : '').trim() || getCpDefaultPlanName(year, crop),
            planType,
            getCpPlanSeriesNumber(
                String(planNameInput ? planNameInput.value : '').trim() || getCpDefaultPlanName(year, crop),
                planType
            )
        );
        if (planNameInput) planNameInput.value = planName;

        // 同じ計画名が既にある場合は上書き / 新規（本作2…）を選択
        let wasOverwrite = cpLoadedPlanKey === buildCpPlanSaveKey(year, crop, planName);
        if (!opts.auto && !opts.skipConflictCheck && !wasOverwrite) {
            let existingNames = [];
            const cachedList = getCachedSavedPlanList_();
            if (cachedList && cachedList.length) {
                existingNames = cachedList
                    .filter(item => String(item.year) === String(year) && String(item.crop) === String(crop))
                    .map(item => String(item.planName || '').trim())
                    .filter(Boolean);
            } else {
                try {
                    const list = await callGAS('getSavedCultivationPlanList');
                    setCachedSavedPlanList_(list);
                    existingNames = (Array.isArray(list) ? list : [])
                        .filter(item => String(item.year) === String(year) && String(item.crop) === String(crop))
                        .map(item => String(item.planName || '').trim())
                        .filter(Boolean);
                } catch (e) {
                    console.warn('既存計画名の取得に失敗:', e);
                }
            }
            if (existingNames.indexOf(planName) !== -1) {
                const nextName = getNextCpPlanSeriesName(year, crop, planType, existingNames, getCpVal('cpLocation'));
                // 圃場選択などの確認を出さない保存では、同名の別計画を上書きせず別名にする
                const mode = opts.silent ? 'create' : await chooseCpSaveConflictMode(planName, nextName);
                if (!mode) return false;
                if (mode === 'create') {
                    planName = nextName;
                    if (planNameInput) planNameInput.value = planName;
                    cpPlanNameManuallyEdited = true;
                    wasOverwrite = false;
                } else {
                    wasOverwrite = true;
                }
            }
        } else if (opts.auto && !cpLoadedPlanKey) {
            const cachedList = getCachedSavedPlanList_() || [];
            const existingNames = cachedList
                .filter(item => String(item.year) === String(year) && String(item.crop) === String(crop))
                .map(item => String(item.planName || '').trim())
                .filter(Boolean);
            if (existingNames.indexOf(planName) !== -1) {
                planName = getNextCpPlanSeriesName(year, crop, planType, existingNames, getCpVal('cpLocation'));
                if (planNameInput) planNameInput.value = planName;
                cpPlanNameManuallyEdited = true;
            }
        }
        let saveKey = buildCpPlanSaveKey(year, crop, planName);

        // 未実行はタグ空・planned。実行済みは status/tag/executedAt を維持（サーバ側でも照合）
        // 品種未設定の空白スターターカードは保存対象外
        const payloadPlans = collectCurrentCpPlansFromDom()
            .filter(plan => String(plan.variety || '').trim())
            .map(plan => {
                const isExecuted = plan.status === 'executed';
                return {
                    year: year,
                    planName: planName,
                    planType: planType,
                    location: plan.location || getCpVal('cpLocation') || '',
                    fieldCondition: plan.fieldCondition || getCpVal('cpFieldCondition') || '露地',
                    crop: plan.crop || crop,
                    planCrops: getCpPlanCropList_(),
                    variety: plan.variety,
                    areaA: plan.areaA,
                    holes: plan.holes,
                    rows: plan.rows,
                    pSpace: plan.pSpace,
                    pSpaceCustom: !!plan.pSpaceCustom,
                    rSpace: plan.rSpace,
                    yieldRate: plan.yieldRate,
                    seedlingSuccess: plan.seedlingSuccess,
                    harvestRatios: plan.harvestRatios || [],
                    yieldPerPlant: plan.yieldPerPlant,
                    itemsPerPack: plan.itemsPerPack,
                    trays: plan.trays,
                    yield: plan.yield,
                    tasks: plan.tasks,
                    fieldIds: plan.fieldIds || [],
                    tag: isExecuted ? (plan.tag || '') : '',
                    id: plan.id,
                    status: isExecuted ? 'executed' : 'planned',
                    executedAt: isExecuted ? (plan.executedAt || '') : undefined
                };
            });
        const hadExecutedPlans = payloadPlans.some(p => p.status === 'executed');
        if (opts.auto && hadExecutedPlans) {
            cpProductionSyncState = { status: 'executed', at: '', error: '' };
            if (typeof updateCpDraftStatusUI === 'function') updateCpDraftStatusUI();
            return false;
        }
        if (opts.auto && payloadPlans.length === 0) return false;

        const missingSowing = payloadPlans.filter(p => !p.tasks || !p.tasks.sowing || p.tasks.sowing.length === 0);
        if (missingSowing.length > 0 && !opts.allowNoSowing) {
            if (!confirm('播種期間が未設定の作型があります。このまま未実行計画として保存しますか？')) {
                return false;
            }
        }

        const formLocation = String(getCpVal('cpLocation') || '').trim();
        if (!formLocation) {
            if (opts.auto) return false;
            alert('拠点を選択してから保存してください。\n（1つの計画は1拠点です。別拠点は保存後に拠点を切り替えて新たに計画します）');
            return false;
        }
        // 全作型の拠点をフォームの拠点に統一
        payloadPlans.forEach(p => { p.location = formLocation; });
        (cpPlans || []).forEach(p => {
            if (p) p.location = formLocation;
        });

        if (btn && !opts.silent) {
            btn.innerHTML = '保存中...';
            btn.disabled = true;
            setCpSaveProgress(15, 'サーバーへ保存しています...', 55);
        }

        // 手入力作物・品種をローカルに記憶（作物＋産地に紐づけて候補化）
        const climatesForSave = resolveCpClimatesForSave();
        payloadPlans.forEach(plan => {
            if (plan.crop) rememberCustomCrop(plan.crop);
            if (plan.crop && plan.variety) {
                registerVarietyCandidateLocal(plan.crop, plan.variety, climatesForSave, {
                    sowing: plan.tasks.sowing || [],
                    planting: plan.tasks.planting || [],
                    harvesting: plan.tasks.harvesting || [],
                    fileUrl: plan.fileUrl || ''
                });
            }
            if (plan.areaA) rememberCpNumericCandidate(CP_AREA_CANDIDATES_KEY, plan.areaA);
            if (plan.trays) rememberCpNumericCandidate(CP_TRAYS_CANDIDATES_KEY, plan.trays);
        });

        const croptypeParamsArray = [];
        if (!opts.skipMasterBgSync) {
            payloadPlans.forEach(plan => {
                climatesForSave.forEach(climate => {
                    const meta = (typeof lookupVarietyMeta === 'function')
                        ? lookupVarietyMeta(plan.crop, plan.variety)
                        : { maker: '', grainCount: '' };
                    croptypeParamsArray.push({
                        crop: plan.crop,
                        variety: plan.variety,
                        season: '',
                        climate: climate,
                        sowing: plan.tasks.sowing || [],
                        planting: plan.tasks.planting || [],
                        harvesting: plan.tasks.harvesting || [],
                        maker: meta.maker || '',
                        grainCount: meta.grainCount || '',
                        year: year,
                        location: plan.location || getCpVal('cpLocation') || '',
                        fieldCondition: plan.fieldCondition || getCpVal('cpFieldCondition') || '露地'
                    });
                });
            });
        }

        // サーバー保存完了まで待つ（途中で閉じると未完了のままになるため、成功表示は完了後のみ）
        if (typeof callGAS !== 'function') {
            throw new Error('サーバー通信の準備ができていません。ページを再読み込みしてから保存してください。');
        }
        if (opts.auto) {
            cpProductionSyncState = { status: 'saving', at: '', error: '' };
            if (typeof updateCpDraftStatusUI === 'function') updateCpDraftStatusUI();
        }
        const replacedPlan = getCpReplacedPlan_(year, crop, planName);
        const saveParams = {
            year: year,
            crop: crop,
            planType: planType,
            planName: planName,
            planDataArray: payloadPlans,
            skipMaster: !!opts.skipMasterBgSync,
            skipScheduleSync: !!opts.unexecutedOnly,
            unexecutedOnly: !!opts.unexecutedOnly,
            createOnly: !!(opts.auto && !cpLoadedPlanKey),
            previousPlanName: replacedPlan ? replacedPlan.planName : '',
            previousCrop: replacedPlan ? replacedPlan.crop : ''
        };
        let saveResult = await callGAS('saveCultivationPlans', saveParams);
        if (opts.auto && saveResult && saveResult.status === 'skipped' && saveResult.reason === 'exists') {
            const cachedList = getCachedSavedPlanList_() || [];
            const existingNames = cachedList
                .filter(item => String(item.year) === String(year) && String(item.crop) === String(crop))
                .map(item => String(item.planName || '').trim())
                .filter(Boolean);
            if (existingNames.indexOf(planName) === -1) existingNames.push(planName);
            planName = getNextCpPlanSeriesName(year, crop, planType, existingNames, formLocation);
            if (planNameInput) planNameInput.value = planName;
            cpPlanNameManuallyEdited = true;
            payloadPlans.forEach(p => { p.planName = planName; });
            saveParams.planName = planName;
            saveParams.planDataArray = payloadPlans;
            saveParams.createOnly = true;
            saveParams.previousPlanName = '';
            saveParams.previousCrop = '';
            saveResult = await callGAS('saveCultivationPlans', saveParams);
            saveKey = buildCpPlanSaveKey(year, crop, planName);
        }
        if (saveResult && saveResult.status === 'skipped' && saveResult.reason === 'executed') {
            cpProductionSyncState = { status: 'executed', at: '', error: '' };
            if (typeof updateCpDraftStatusUI === 'function') updateCpDraftStatusUI();
            return false;
        }
        if (saveResult && saveResult.status === 'skipped') {
            return false;
        }

        // 一覧はローカル即反映（getCultivationMaster / 全一覧再取得を待たない）
        if (btn && !opts.silent) setCpSaveProgress(88, '保存を反映しています...', 98);
        const saveLocations = [];
        payloadPlans.forEach(p => {
            const loc = String(p.location || '').trim();
            if (loc && saveLocations.indexOf(loc) === -1) saveLocations.push(loc);
        });
        upsertCachedSavedPlanSummary_({
            year: year,
            crop: crop,
            crops: [crop].concat(payloadPlans.map(p => p.crop)).filter((c, i, arr) => c && arr.indexOf(c) === i),
            planType: planType,
            planName: planName,
            location: saveLocations.length === 1 ? saveLocations[0] : (saveLocations.join('・') || ''),
            locations: saveLocations,
            count: payloadPlans.length,
            plannedCount: payloadPlans.filter(p => p.status !== 'executed').length,
            executedCount: payloadPlans.filter(p => p.status === 'executed').length,
            plans: payloadPlans.map(p => ({
                crop: p.crop,
                variety: p.variety,
                areaA: Number(p.areaA) || 0,
                trays: p.trays,
                holes: p.holes,
                status: p.status,
                location: p.location || '',
                maker: (typeof lookupVarietyMeta === 'function' ? (lookupVarietyMeta(p.crop, p.variety).maker || '') : ''),
                grainCount: (typeof lookupVarietyMeta === 'function' ? (lookupVarietyMeta(p.crop, p.variety).grainCount || '') : ''),
                seedCount: (Number(p.holes) === 1)
                    ? (Number(p.trays) || 0)
                    : ((Number(p.trays) || 0) * (Number(p.holes) || 0))
            })),
            lastUpdated: new Date().toISOString()
        });
        if (replacedPlan) {
            removeCachedSavedPlanSummary_(year, replacedPlan.crop, replacedPlan.planName);
        }

        // 作型DB・マスタ・一覧の最新同期は裏で実施（保存完了を待たせない）
        const listEpochAtSave = cpSavedPlanListCacheEpoch_;
        if (!opts.skipMasterBgSync) {
            const bgSync = (async () => {
                if (croptypeParamsArray.length > 0) {
                    try {
                        await callGAS('saveCroptypeDBBatch', { croptypes: croptypeParamsArray });
                    } catch (e) {
                        console.warn('作型マスタの裏同期失敗:', e);
                    }
                }
                try {
                    const master = await callGAS('getCultivationMaster');
                    if (master) {
                        cpMasterData = master;
                        localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
                    }
                } catch (e) {
                    console.warn('栽培マスタの裏同期失敗:', e);
                }
                try {
                    const list = await callGAS('getSavedCultivationPlanList');
                    // 削除などで世代が進んでいたら書き戻さない
                    setCachedSavedPlanListIfCurrent_(list, listEpochAtSave);
                } catch (e) {
                    console.warn('計画一覧の裏同期失敗:', e);
                }
            })();
            if (typeof bgSync.then === 'function') {
                bgSync.catch(e => console.warn('保存後の裏同期失敗:', e));
            }
        }

        // 以前の未同期キューに同じ計画があれば除去
        removePendingPlanSave_(saveKey);
        if (replacedPlan) {
            removePendingPlanSave_(buildCpPlanSaveKey(year, replacedPlan.crop, replacedPlan.planName));
        }

        cpLoadedPlanKey = saveKey;
        try {
            cpLastProductionSig = JSON.stringify({ form: collectCpFormState(), plans: collectCurrentCpPlansFromDom() });
        } catch (e) {
            cpLastProductionSig = saveKey + ':' + Date.now();
        }
        cpProductionSyncState = { status: 'saved', at: new Date().toISOString(), error: '' };

        // サーバー結果を画面へ反映
        if (saveResult && Array.isArray(saveResult.plans) && Array.isArray(cpPlans)) {
            const byId = {};
            saveResult.plans.forEach(p => {
                if (p && p.id != null) byId[String(p.id)] = p;
            });
            cpPlans.forEach(p => {
                const meta = byId[String(p.id)];
                if (!meta) {
                    if (!hadExecutedPlans && String(p.variety || '').trim()) {
                        p.status = 'planned';
                        p.tag = '';
                        p.executedAt = '';
                        const tagDisplay = document.getElementById('tagDisplay_' + p.id);
                        if (tagDisplay) tagDisplay.innerText = '';
                    }
                    return;
                }
                p.status = meta.status || p.status;
                p.tag = meta.tag || '';
                p.executedAt = meta.executedAt || '';
                const tagDisplay = document.getElementById('tagDisplay_' + p.id);
                if (tagDisplay) tagDisplay.innerText = p.tag || '';
            });
        } else if (!hadExecutedPlans) {
            cpPlans.forEach(p => {
                if (!String(p.variety || '').trim()) return;
                p.status = 'planned';
                p.tag = '';
                p.executedAt = '';
                const tagDisplay = document.getElementById('tagDisplay_' + p.id);
                if (tagDisplay) tagDisplay.innerText = '';
            });
        }

        if (!opts.silent) finishCpSaveProgress(true, wasOverwrite ? `「${planName}」を更新保存しました` : `「${planName}」を保存しました`);

        if (!opts.keepOpen) {
            const modal = document.getElementById('cultivationPlanModal');
            if (modal) modal.style.display = 'none';
        }

        if (!opts.silent) {
            const baseMsg = wasOverwrite
                ? `✅ 栽培計画「${planName}」を保存しました`
                : `✅ 栽培計画「${planName}」を新規保存しました`;
            const msg = baseMsg +
                (hadExecutedPlans ? '\n（実行済み計画の作業予定も更新しました）' : '');
            showCpToast(msg, true, 2800);
        }

        if (!opts.auto) {
            cpCropHarvestSummaryCache = null;
            if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
            if (typeof updateMapVisuals === 'function') {
                try { updateMapVisuals(); } catch (e) { }
            }
        }
        if (typeof updateCpDraftStatusUI === 'function') updateCpDraftStatusUI();
        if (typeof updateCpSaveButtonLabel === 'function') updateCpSaveButtonLabel();

        return true;

    } catch (e) {
        console.error("栽培計画保存エラー:", e);
        if (opts.auto) {
            cpProductionSyncState = { status: 'offline', at: '', error: String(e && e.message ? e.message : e) };
            try {
                const year = getCpVal('cpYear', true) || new Date().getFullYear();
                const crop = getCpPlanPrimaryCrop_();
                const planNameInput = document.getElementById('cpPlanName');
                const planType = getCpPlanType() || '本作';
                const planName = String(planNameInput ? planNameInput.value : '').trim() || getCpDefaultPlanName(year, crop);
                const payloadPlans = collectCurrentCpPlansFromDom()
                    .filter(plan => String(plan.variety || '').trim());
                if (crop && payloadPlans.length) {
                    const cropList = getCpPlanCropList_();
                    payloadPlans.forEach(p => { p.planCrops = cropList; });
                    const replaced = getCpReplacedPlan_(year, crop, planName);
                    queuePendingPlanSave_({
                        previousPlanName: replaced ? replaced.planName : '',
                        previousCrop: replaced ? replaced.crop : '',
                        saveKey: buildCpPlanSaveKey(year, crop, planName),
                        year: year,
                        crop: crop,
                        planType: planType,
                        planName: planName,
                        payloadPlans: payloadPlans,
                        croptypeParamsArray: [],
                        skipMaster: true,
                        unexecutedOnly: true,
                        queuedAt: Date.now()
                    });
                }
            } catch (qErr) { }
            if (typeof updateCpDraftStatusUI === 'function') updateCpDraftStatusUI();
            return false;
        }
        if (!opts.silent) finishCpSaveProgress(false, '保存に失敗しました');
        showCpToast("保存エラー: " + (e.message || e), false, 5000);
        return false;
    } finally {
        if (acquiredSaveLock) window._cpPlanSaveSyncBusy = false;
        if (btn) {
            btn.disabled = false;
            updateCpSaveButtonLabel();
        }
        if (acquiredSaveLock && cpProductionAutosaveDirty) {
            cpProductionAutosaveDirty = false;
            if (typeof scheduleCpDraftAutosave_ === 'function') scheduleCpDraftAutosave_(800);
        }
    }
}
window.saveCultivationPlan = saveCultivationPlan;

/** モーダル内からの直接実行は廃止。計画一覧へ誘導 */
async function executeCultivationPlanFromModal() {
    alert('計画の実行は「計画一覧」から行います。\n先に「計画を保存」してから、メニューの「計画一覧」で実行してください。');
    if (typeof showPlanListModal === 'function') showPlanListModal({ mode: 'manage' });
}

async function runExecuteCultivationPlans(year, crop, planIds, planType, planName) {
    try {
        const res = await callGAS('executeCultivationPlans', {
            year: year,
            crop: crop,
            planType: planType || '',
            planName: planName || '',
            planIds: planIds || []
        });
        if (!res || res.success === false) {
            alert((res && res.message) ? res.message : '計画実行に失敗しました');
            return false;
        }
        alert(res.message || '計画を実行しました');
        if (typeof loadData === 'function') loadData();
        const modal = document.getElementById('cultivationPlanModal');
        if (modal) modal.style.display = 'none';
        closeExecutePlanListModal();
        return true;
    } catch (e) {
        alert('計画実行エラー: ' + e.message);
        return false;
    }
}

async function showExecutePlanListModal() {
    return showPlanListModal({ mode: 'manage' });
}

async function showHistoryListModal() {
    return showPlanListModal({ mode: 'manage' });
}

let currentPlanListMode = 'manage';

/** 一覧用: 端末の品種マスタからメーカー・粒種を補完 */
function enrichSavedPlanListMeta_(list) {
    return (Array.isArray(list) ? list : []).map(item => {
        const crop = item && item.crop;
        const plans = (item && Array.isArray(item.plans) ? item.plans : []).map(p => {
            if (!p) return p;
            if (p.maker && p.grainCount) return p;
            const meta = (typeof lookupVarietyMeta === 'function')
                ? lookupVarietyMeta(p.crop || crop, p.variety)
                : { maker: '', grainCount: '' };
            return Object.assign({}, p, {
                maker: p.maker || meta.maker || '',
                grainCount: p.grainCount || meta.grainCount || ''
            });
        });
        return Object.assign({}, item, { plans: plans });
    });
}

function renderSavedPlanListHtml_(list, isLoadMode) {
    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const formatGrain = (g) => {
        if (typeof formatGrainTypeLabel === 'function') {
            const label = formatGrainTypeLabel(g);
            if (label) return label;
        }
        const v = String(g || '').trim();
        if (!v) return '';
        if (v === 'コート' || v === '生種') return v;
        return /^\d+(\.\d+)?$/.test(v) ? (v + '粒') : v;
    };
    const formatSeedLine = (p) => {
        const seeds = Number(p.seedCount) || 0;
        const trays = Number(p.trays) || 0;
        const holes = Number(p.holes) || 0;
        let detail = '';
        if (holes === 1) {
            detail = trays ? `（${trays.toLocaleString('ja-JP')}株）` : '';
        } else if (trays && holes) {
            detail = `（${trays.toLocaleString('ja-JP')}枚×${holes}穴）`;
        }
        return seeds.toLocaleString('ja-JP') + '粒' + detail;
    };

    let html = '<div style="display: flex; flex-direction: column; gap: 8px;">';
    list.forEach(item => {
        const dateStr = item.lastUpdated
            ? new Date(item.lastUpdated).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
            : '';
        const planned = (typeof item.plannedCount === 'number') ? item.plannedCount : item.count;
        const executed = item.executedCount || 0;
        const y = String(item.year).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const c = String(item.crop).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const pt = String(item.planType || (/試作\d*$/.test(String(item.planName || '')) ? '試作' : '本作'))
            .replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const pn = String(item.planName || (item.year + '年 ' + item.crop + ' ' + (item.planType || '本作')))
            .replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const canExec = planned > 0;
        const locList = Array.isArray(item.locations) && item.locations.length
            ? item.locations.filter(Boolean)
            : (item.location ? [item.location] : []);
        if (!locList.length && Array.isArray(item.plans)) {
            item.plans.forEach(p => {
                const loc = String(p && p.location || '').trim();
                if (loc && locList.indexOf(loc) === -1) locList.push(loc);
            });
        }
        const locationLabel = locList.length ? locList.join('・') : '拠点未設定';

        const plans = Array.isArray(item.plans) ? item.plans : [];
        const itemCrops = [];
        [item.crop].concat(Array.isArray(item.crops) ? item.crops : [], plans.map(p => p && p.crop)).forEach(raw => {
            const name = String(raw || '').trim();
            if (name && itemCrops.indexOf(name) < 0) itemCrops.push(name);
        });
        const isMultiCropPlan = itemCrops.length > 1;
        let qtyHtml = '';
        if (plans.length) {
            let traySum = 0, plantSum = 0, areaSum = 0;
            plans.forEach(p => {
                const trays = Number(p.trays) || 0;
                if (Number(p.holes) === 1) plantSum += trays;
                else traySum += trays;
                areaSum += Number(p.areaA) || 0;
            });
            const qtyBits = [];
            if (traySum > 0) qtyBits.push(traySum.toLocaleString('ja-JP') + '枚');
            if (plantSum > 0) qtyBits.push(plantSum.toLocaleString('ja-JP') + '株');
            const areaTxt = (Math.round(areaSum * 10) / 10).toLocaleString('ja-JP') + 'a';
            qtyHtml = '<div style="font-size:12px; color:#1B5E20; font-weight:bold; margin-bottom:3px;">播種 ' + (qtyBits.length ? qtyBits.join(' / ') : '0') + ' ／ 定植 ' + areaTxt + '</div>';
        }
        let varietyHtml = '';
        if (plans.length) {
            const agg = {};
            plans.forEach(p => {
                const key = [p.crop || item.crop || '', p.variety || '', p.maker || '', p.grainCount || '', p.status || '', p.location || ''].join('\t');
                if (!agg[key]) {
                    agg[key] = {
                        crop: p.crop || item.crop || '',
                        variety: p.variety || '(品種未設定)',
                        maker: p.maker || '',
                        grainCount: p.grainCount || '',
                        location: p.location || '',
                        status: p.status || 'planned',
                        seedCount: 0,
                        trays: 0,
                        holes: Number(p.holes) || 0,
                        planCount: 0
                    };
                }
                agg[key].seedCount += Number(p.seedCount) || 0;
                agg[key].trays += Number(p.trays) || 0;
                if (!agg[key].holes && p.holes) agg[key].holes = Number(p.holes) || 0;
                agg[key].planCount += 1;
            });
            const rows = Object.values(agg);
            varietyHtml = '<details style="margin-top:6px; font-size:11px;">' +
                '<summary style="color:#795548; cursor:pointer; font-weight:bold;">🌱 品種・メーカー等（' + rows.length + '件／種 ' + (Number(item.seedTotal) || 0).toLocaleString('ja-JP') + '粒）</summary>' +
                '<div style="margin-top:5px; background:#fff8e1; border:1px solid #ffe082; border-radius:5px; padding:6px;">' +
                rows.map(p => {
                    const statusLabel = p.status === 'executed'
                        ? '<span style="background:#e8f5e9;color:#2e7d32;font-size:10px;padding:1px 5px;border-radius:3px;margin-left:4px;">実行済</span>'
                        : '<span style="background:#fff3e0;color:#e65100;font-size:10px;padding:1px 5px;border-radius:3px;margin-left:4px;">未実行</span>';
                    const bits = [];
                    if (p.location) bits.push(esc(p.location));
                    if (p.maker) bits.push(esc(p.maker));
                    else bits.push('<span style="color:#c62828;">メーカー未登録</span>');
                    const gLabel = hasRegisteredGrainCount_(p.grainCount) ? formatGrain(p.grainCount) : '';
                    if (gLabel) bits.push(esc(gLabel));
                    else bits.push('<span style="color:#6a1b9a;">粒数未登録</span>');
                    const meta = '<span style="color:#666; font-size:11px;"> ／ ' + bits.join(' ／ ') + '</span>';
                    return '<div style="display:flex; justify-content:space-between; gap:8px; align-items:flex-start; padding:5px 0; border-bottom:1px solid #ffe0b2; font-size:12px;">' +
                        '<div style="flex:1; min-width:0; line-height:1.35;">' +
                        (isMultiCropPlan ? '<span style="background:#E3F2FD;color:#1565C0;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:4px;">' + esc(p.crop) + '</span>' : '') +
                        '<b style="color:#333;">' + esc(p.variety) + '</b>' + statusLabel + meta +
                        (p.planCount > 1 ? '<div style="font-size:10px; color:#999; margin-top:1px;">計画 ' + p.planCount + '件合算</div>' : '') +
                        '</div>' +
                        '<div style="text-align:right; flex-shrink:0; font-weight:bold; color:#bf360c; white-space:nowrap; line-height:1.35;">' +
                        formatSeedLine(p) +
                        '</div></div>';
                }).join('') +
                '<div style="display:flex; justify-content:space-between; margin-top:5px; padding-top:5px; border-top:1px dashed #ffb74d; font-size:11px; font-weight:bold; color:#e65100;">' +
                '<span>種 合計</span>' +
                '<span>' + (Number(item.seedTotal) || 0).toLocaleString('ja-JP') + '粒' +
                (item.seedPlannedTotal != null && item.seedPlannedTotal !== item.seedTotal
                    ? ' <span style="font-weight:normal; color:#888; font-size:11px;">（未実行 ' + (Number(item.seedPlannedTotal) || 0).toLocaleString('ja-JP') + '粒）</span>'
                    : '') +
                '</span></div></div></details>';
        }

        html += `
            <div style="background: #f9f9f9; border: 1px solid #ddd; border-radius: 8px; padding: 12px;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
                  <div style="flex:1; min-width:140px;">
                    <div style="font-size: 16px; font-weight: bold; color: #333; margin-bottom: 2px;">${esc(item.planName || (item.year + '年 ' + item.crop + ' ' + (item.planType || '本作')))}</div>
                    <div style="font-size: 11px; color: #666; margin-bottom: 4px;">${item.year}年度 ／ ${esc(itemCrops.join('・') || item.crop)} ／ <b style="color:${/試作/.test(String(item.planType || item.planName || '')) ? '#ef6c00' : '#2e7d32'};">${esc(item.planType || pt || '本作')}</b></div>
                    <div style="font-size: 12px; color:#1565C0; font-weight:bold; margin-bottom: 3px;">📍 拠点: ${esc(locationLabel)}</div>
                    ${qtyHtml}
                    <div style="font-size: 12px; color: #777;">作型: ${item.count}件（未実行 ${planned} / 実行済 ${executed}）</div>
                    <div style="font-size: 11px; color: #999; margin-top:2px;">最終更新 ${dateStr}</div>
                    ${varietyHtml}
                  </div>
                  <div style="display:flex; flex-wrap:wrap; gap:6px; justify-content:flex-end;">
                    <button type="button" onclick="event.stopPropagation(); selectHistoryPlan('${y}', '${c}', '${pt}', '${pn}')" style="background:#fff; color:#1565C0; border:1px solid #90CAF9; border-radius:6px; padding:8px 10px; font-weight:bold; font-size:12px; cursor:pointer;">📂 読込</button>
                    ${isLoadMode ? '' : `<button type="button" class="cp-plan-exec-btn" data-can-exec="${canExec ? '1' : '0'}" onclick="event.stopPropagation(); executeSavedCultivationGroup('${y}', '${c}', null, '${pt}', '${pn}', event)" ${canExec ? '' : 'disabled'} title="${canExec ? '未実行計画を作業予定へ' : '未実行がありません'}" style="background:${canExec ? '#4CAF50' : '#bbb'}; color:#fff; border:none; border-radius:6px; padding:8px 10px; font-weight:bold; font-size:12px; cursor:${canExec ? 'pointer' : 'not-allowed'};">▶️ 実行</button>`}
                    <button type="button" onclick="event.stopPropagation(); deleteSavedCultivationGroup('${y}', '${c}', '${pt}', '${pn}')" style="background:#fff; color:#c62828; border:1px solid #ef9a9a; border-radius:6px; padding:8px 10px; font-weight:bold; font-size:12px; cursor:pointer;">🗑 削除</button>
                  </div>
                </div>
            </div>`;
    });
    html += '</div>';
    return html;
}

function renderMultiCropSavedSectionHtml_(multiList) {
    if (!Array.isArray(multiList) || !multiList.length) return '';
    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    let html = '<div style="margin-bottom:14px; padding:10px; background:#F0FDFA; border:1.5px solid #80CBC4; border-radius:10px;">';
    html += '<div style="font-size:13px; font-weight:bold; color:#00695C; margin-bottom:8px;">🥗 多品目栽培計画（圃場別モード）— ' + multiList.length + '件</div>';
    html += '<div style="display:flex; flex-direction:column; gap:8px;">';
    multiList.forEach(it => {
        const upd = it.updatedAt
            ? new Date(it.updatedAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
            : '';
        const rows = Array.isArray(it.rows) ? it.rows : [];
        const ridgeSet = {};
        rows.forEach(r => { if (r && r.ridgeNo != null) ridgeSet[String(r.ridgeNo)] = true; });
        const safeId = String(it.id || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        html += `
          <div style="background:#fff; border:1px solid #B2DFDB; border-radius:8px; padding:10px 12px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div style="flex:1; min-width:160px;">
              <div style="font-size:15px; font-weight:bold; color:#0F172A;">${esc(it.title || '無題の多品目計画')}</div>
              <div style="font-size:11.5px; color:#475569; margin-top:2px;">${esc(it.fiscalYear || '')}年度 ／ ${esc(it.location || '拠点未設定')}${it.fieldName ? ' ／ ' + esc(it.fieldName) : ''} ／ ${Object.keys(ridgeSet).length}畝・${rows.length}作付け${upd ? ' ／ 更新 ' + esc(upd) : ''}</div>
            </div>
            <div style="display:flex; gap:6px;">
              <button type="button" onclick="event.stopPropagation(); closePlanListModal(); if (window.openMultiCropPlanModal) window.openMultiCropPlanModal({ planId: '${safeId}' });" style="background:#00897B; color:#fff; border:none; border-radius:6px; padding:8px 12px; font-weight:bold; font-size:12px; cursor:pointer;">📂 開く</button>
              <button type="button" onclick="event.stopPropagation(); deleteMultiCropPlanFromList_('${safeId}');" style="background:#fff; color:#c62828; border:1px solid #ef9a9a; border-radius:6px; padding:8px 10px; font-weight:bold; font-size:12px; cursor:pointer;">🗑 削除</button>
            </div>
          </div>`;
    });
    html += '</div></div>';
    return html;
}

async function deleteMultiCropPlanFromList_(id) {
    if (!id) return;
    if (!confirm('この多品目栽培計画を削除しますか？')) return;
    try {
        await callGAS('multiCropPlan_delete', { id: id });
        showPlanListModal({ mode: currentPlanListMode });
    } catch (e) {
        alert('削除に失敗しました: ' + (e && e.message ? e.message : e));
    }
}
window.deleteMultiCropPlanFromList_ = deleteMultiCropPlanFromList_;

function paintSavedPlanList_(container, list, isLoadMode, syncNote, multiList) {
    if (!container) return;
    const enriched = enrichSavedPlanListMeta_(list);
    const multiHtml = renderMultiCropSavedSectionHtml_(multiList);
    if (!enriched.length && !multiHtml) {
        container.innerHTML = '<div style="text-align: center; color: #666; font-size: 14px; padding: 20px;">保存済みの計画はありません。<br>「栽培計画を立てる」→「計画を保存」してください。</div>';
        return;
    }
    const note = syncNote
        ? `<div id="cpPlanListSyncNote" style="font-size:11px; color:#888; margin:0 0 8px; padding:6px 8px; background:#f5f5f5; border-radius:4px;">${syncNote}</div>`
        : '';
    const standardHtml = enriched.length ? renderSavedPlanListHtml_(enriched, isLoadMode) : '';
    container.innerHTML = note + multiHtml + standardHtml;
}

async function showPlanListModal(options) {
    const requestedMode = options && options.mode;
    if (requestedMode === 'load' || requestedMode === 'manage') {
        currentPlanListMode = requestedMode;
    }
    const isLoadMode = currentPlanListMode === 'load';
    const modal = document.getElementById('historyListModal');
    if (!modal) {
        alert('計画一覧の読み込み中です。数秒待ってから再度お試しください。');
        return;
    }
    modal.style.display = 'flex';
    const container = document.getElementById('historyListContainer');
    if (!container) return;

    const cached = getCachedSavedPlanList_();
    const hasCache = !!(cached && cached.length);
    if (hasCache) {
        paintSavedPlanList_(container, cached, isLoadMode, '端末キャッシュを表示中… 最新を取得しています', []);
    } else {
        container.innerHTML = '<div style="text-align:center; color:#666; font-size:14px; padding:28px;">栽培計画一覧を読み込み中...</div>';
    }

    try {
        const listEpoch = cpSavedPlanListCacheEpoch_;
        const [list, multiRes] = await Promise.all([
            callGAS('getSavedCultivationPlanList'),
            callGAS('multiCropPlan_list').catch(() => ({ items: [] }))
        ]);
        const multiItems = (multiRes && Array.isArray(multiRes.items)) ? multiRes.items : [];
        // 取得中に削除されていたら古い一覧で上書きしない
        if (listEpoch === cpSavedPlanListCacheEpoch_) {
            bumpCpSavedPlanListCacheEpoch_();
            setCachedSavedPlanList_(list);
            paintSavedPlanList_(container, Array.isArray(list) ? list : [], isLoadMode, '', multiItems);
        } else {
            paintSavedPlanList_(container, getCachedSavedPlanList_() || [], isLoadMode, '', multiItems);
        }
    } catch (e) {
        console.warn('計画一覧の取得失敗:', e);
        const latestCache = getCachedSavedPlanList_();
        if (latestCache && latestCache.length) {
            paintSavedPlanList_(container, latestCache, isLoadMode, '最新の取得に失敗したため、前回の一覧を表示しています', []);
        } else {
            container.innerHTML = '<div style="text-align: center; color: #666; font-size: 14px; padding: 20px;">保存済みの計画はありません。<br>「栽培計画を立てる」→「計画を保存」してください。</div>';
        }
    }
}

function closeExecutePlanListModal() {
    closePlanListModal();
}

function closeHistoryListModal() {
    closePlanListModal();
}

function closePlanListModal() {
    const modal = document.getElementById('historyListModal');
    if (modal) modal.style.display = 'none';
}

window.showPlanListModal = showPlanListModal;
window.closePlanListModal = closePlanListModal;

function formatOverallPlanQtyLabel_(traySum, plantSum) {
    const parts = [];
    if (traySum > 0) parts.push(Number(traySum).toLocaleString('ja-JP') + '枚');
    if (plantSum > 0) parts.push(Number(plantSum).toLocaleString('ja-JP') + '株');
    return parts.length ? parts.join(' / ') : '0枚';
}

function formatOverallPlanAreaLabel_(areaA) {
    const a = Math.round((Number(areaA) || 0) * 10) / 10;
    const ha = a / 100;
    const haTxt = ha >= 0.01 ? ha.toLocaleString('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + 'ha' : '';
    return { a: a, text: a.toLocaleString('ja-JP') + 'a', ha: haTxt };
}

/** 保存時に置き換える、読込元の計画（同じ年度で名前か代表作物が変わったときだけ） */
function getCpReplacedPlan_(year, crop, planName) {
    if (!cpLoadedPlanKey) return null;
    const parts = String(cpLoadedPlanKey).split('\t');
    if (parts.length < 3) return null;
    const prevCrop = String(parts[1] || '').trim();
    const prevName = String(parts[2] || '').trim();
    if (String(parts[0]) !== String(year) || !prevName) return null;
    if (prevCrop === String(crop) && prevName === String(planName)) return null;
    return { crop: prevCrop, planName: prevName };
}

function buildLiveEditorPlanListItem_() {
    if (typeof isCpPlanModalOpen_ === 'function' && !isCpPlanModalOpen_()) return null;
    const form = (typeof collectCpFormState === 'function') ? collectCpFormState() : {};
    const crop = String(form.primaryCrop || form.crop || '').trim();
    if (!crop) return null;
    const src = (typeof collectCurrentCpPlansFromDom === 'function')
        ? collectCurrentCpPlansFromDom()
        : (typeof cpPlans !== 'undefined' ? cpPlans : []);
    const plans = (src || []).filter(p => p && String(p.variety || '').trim()).map(p => {
        const trays = Number(p.trays) || 0;
        const holes = Number(p.holes) || 0;
        const sowR = cpNurseryTaskRangeFromTasks_(p.tasks, 'sowing');
        const plantR = cpNurseryTaskRangeFromTasks_(p.tasks, 'planting');
        return {
            crop: String(p.crop || '').trim() || crop,
            variety: p.variety,
            trays: trays,
            holes: holes,
            areaA: Number(p.areaA) || 0,
            seedCount: (holes === 1) ? trays : (trays * (holes > 0 ? holes : 0)),
            status: p.status || 'planned',
            location: p.location || form.location || '',
            sowFrom: sowR.min,
            sowTo: sowR.max,
            plantFrom: plantR.min,
            plantTo: plantR.max
        };
    });
    if (!plans.length) return null;
    return {
        year: String(form.year || ''),
        crop: crop,
        planType: form.planType || '本作',
        planName: form.planName || '',
        location: form.location || '',
        locations: form.location ? [form.location] : [],
        plans: plans,
        _live: true
    };
}

function overlayLiveEditorOnPlanList_(list) {
    const includeEl = document.getElementById('cpOverallIncludeLive');
    if (includeEl && !includeEl.checked) return list || [];
    const live = buildLiveEditorPlanListItem_();
    if (!live) return list || [];
    const key = (typeof buildCpPlanSaveKey === 'function')
        ? buildCpPlanSaveKey(live.year, live.crop, live.planName)
        : (live.year + '_' + live.crop + '_' + live.planName);
    const next = (list || []).filter(item => {
        const k = (typeof buildCpPlanSaveKey === 'function')
            ? buildCpPlanSaveKey(item.year, item.crop, item.planName || '')
            : (item.year + '_' + item.crop + '_' + (item.planName || ''));
        return k !== key;
    });
    next.unshift(live);
    return next;
}

function summarizeOverallCultivationPlans_(list, opts) {
    opts = opts || {};
    const year = String(opts.year || '');
    const planType = opts.planType || 'all';
    const status = opts.status || 'both';
    const location = String(opts.location || '').trim();
    const byCrop = {};
    let groupCount = 0;
    (list || []).forEach(item => {
        if (!item) return;
        if (year && String(item.year) !== year) return;
        const type = item.planType || (/試作/.test(String(item.planName || '')) ? '試作' : '本作');
        if (planType !== 'all' && type !== planType) return;
        const locs = Array.isArray(item.locations) && item.locations.length
            ? item.locations
            : (item.location ? String(item.location).split('・') : []);
        if (location) {
            const hit = locs.some(l => String(l || '').trim() === location)
                || String(item.location || '').indexOf(location) >= 0;
            if (!hit) return;
        }
        const itemCrop = String(item.crop || '').trim() || '(作物未設定)';
        const rowOfCrop = (crop) => {
            if (!byCrop[crop]) {
                byCrop[crop] = {
                    crop: crop,
                    traySum: 0,
                    plantSum: 0,
                    areaSum: 0,
                    seedSum: 0,
                    lineCount: 0,
                    live: false,
                    varieties: {}
                };
            }
            if (item._live) byCrop[crop].live = true;
            return byCrop[crop];
        };
        let used = false;
        (item.plans || []).forEach(p => {
            if (!p) return;
            if (status === 'planned' && p.status === 'executed') return;
            if (status === 'executed' && p.status !== 'executed') return;
            if (location) {
                const ploc = String(p.location || '').trim();
                if (ploc && ploc !== location) return;
            }
            used = true;
            const row = rowOfCrop(String(p.crop || '').trim() || itemCrop);
            const trays = Number(p.trays) || 0;
            const holes = Number(p.holes) || 0;
            const areaA = Number(p.areaA) || 0;
            const seed = Number(p.seedCount) || ((holes === 1) ? trays : (trays * (holes > 0 ? holes : 0)));
            if (holes === 1) row.plantSum += trays;
            else row.traySum += trays;
            row.areaSum += areaA;
            row.seedSum += seed;
            row.lineCount += 1;
            const vName = String(p.variety || '').trim() || '(品種未設定)';
            if (!row.varieties[vName]) row.varieties[vName] = { variety: vName, traySum: 0, plantSum: 0, areaSum: 0, seedSum: 0, lineCount: 0 };
            if (holes === 1) row.varieties[vName].plantSum += trays;
            else row.varieties[vName].traySum += trays;
            row.varieties[vName].areaSum += areaA;
            row.varieties[vName].seedSum += seed;
            row.varieties[vName].lineCount += 1;
        });
        if (used) groupCount += 1;
    });
    const crops = Object.values(byCrop).filter(c => c.lineCount > 0)
        .sort((a, b) => b.areaSum - a.areaSum || String(a.crop).localeCompare(String(b.crop), 'ja'));
    const total = crops.reduce((acc, c) => {
        acc.traySum += c.traySum;
        acc.plantSum += c.plantSum;
        acc.areaSum += c.areaSum;
        acc.seedSum += c.seedSum;
        acc.lineCount += c.lineCount;
        return acc;
    }, { traySum: 0, plantSum: 0, areaSum: 0, seedSum: 0, lineCount: 0 });
    return { crops: crops, total: total, groupCount: groupCount };
}

function collectOverallPlanFilterOptions_(list) {
    const years = [];
    const locations = [];
    (list || []).forEach(item => {
        const y = String(item && item.year || '').trim();
        if (y && years.indexOf(y) < 0) years.push(y);
        const locs = Array.isArray(item.locations) && item.locations.length
            ? item.locations
            : (item.location ? String(item.location).split('・') : []);
        locs.forEach(l => {
            const s = String(l || '').trim();
            if (s && locations.indexOf(s) < 0) locations.push(s);
        });
    });
    years.sort((a, b) => String(b).localeCompare(String(a)));
    locations.sort((a, b) => a.localeCompare(b, 'ja'));
    return { years: years, locations: locations };
}

function fillOverallPlanFilterSelects_(list) {
    const opts = collectOverallPlanFilterOptions_(list);
    const yearSel = document.getElementById('cpOverallYear');
    const locSel = document.getElementById('cpOverallLocation');
    const formYear = (typeof getCpVal === 'function') ? String(getCpVal('cpYear') || '') : '';
    const cy = String(new Date().getFullYear());
    if (yearSel) {
        const existing = Array.from(yearSel.options).map(o => o.value);
        const years = opts.years.slice();
        [formYear, cy, String(Number(cy) + 1)].forEach(y => {
            if (y && years.indexOf(y) < 0) years.push(y);
        });
        years.sort((a, b) => String(b).localeCompare(String(a)));
        years.forEach(y => {
            if (existing.indexOf(y) < 0) {
                const opt = document.createElement('option');
                opt.value = y;
                opt.textContent = y;
                yearSel.appendChild(opt);
            }
        });
        if (!yearSel.dataset.filled) {
            const all = Array.from(yearSel.options).map(o => o.value);
            yearSel.value = (formYear && all.indexOf(formYear) >= 0) ? formYear : (all.indexOf(cy) >= 0 ? cy : (all[0] || cy));
            yearSel.dataset.filled = '1';
        }
    }
    if (locSel) {
        const prev = locSel.value;
        locSel.innerHTML = '<option value="">すべて</option>' + opts.locations.map(l => {
            const esc = String(l).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
            return '<option value="' + esc + '">' + esc + '</option>';
        }).join('');
        if (prev && opts.locations.indexOf(prev) >= 0) locSel.value = prev;
    }
    const liveWrap = document.getElementById('cpOverallLiveWrap');
    const liveOn = !!(typeof isCpPlanModalOpen_ === 'function' && isCpPlanModalOpen_() && buildLiveEditorPlanListItem_());
    if (liveWrap) liveWrap.style.display = liveOn ? 'flex' : 'none';
}

const CP_NURSERY_TRAYS_PER_BED_KEY = 'passionMapNurseryTraysPerBed';
const CP_NURSERY_TRAYS_PER_BED_DEFAULT = 500;
let _cpOverallLastSummary = null;
let _cpOverallLastTimeline = null;
let _cpOverallActiveTab = 'summary';
let _cpOverallChartMetric = 'harvest';
let _cpOverallChartSummaryCache = null;
let _cpOverallChartCacheKey = '';

function cpNurseryTaskFlat_(h) {
    const limit = (typeof CP_HARVEST_PERIODS === 'number') ? CP_HARVEST_PERIODS : 108;
    if (h == null) return -1;
    if (typeof h === 'number' && isFinite(h)) {
        const n = Math.floor(h);
        return (n >= 0 && n < limit) ? n : -1;
    }
    if (h && typeof h === 'object') {
        if (h.flatIndex != null && isFinite(Number(h.flatIndex))) {
            const n = Math.floor(Number(h.flatIndex));
            return (n >= 0 && n < limit) ? n : -1;
        }
        const mi = Number(h.monthIndex);
        if (!isFinite(mi)) return -1;
        if (h.periodIndex != null || h.period != null) {
            const pi = Number(h.periodIndex != null ? h.periodIndex : h.period) || 0;
            const f = mi > 17 ? mi : (mi * 6 + pi);
            return (f >= 0 && f < limit) ? Math.floor(f) : -1;
        }
        const n = Math.floor(mi);
        return (n >= 0 && n < limit) ? n : -1;
    }
    return -1;
}

function cpNurseryTaskRangeFromTasks_(tasks, key) {
    const arr = (tasks && Array.isArray(tasks[key])) ? tasks[key] : [];
    let min = -1;
    let max = -1;
    arr.forEach(h => {
        const f = cpNurseryTaskFlat_(h);
        if (f < 0) return;
        if (min < 0 || f < min) min = f;
        if (max < 0 || f > max) max = f;
    });
    return { min: min, max: max };
}

function cpNurseryOccupyRange_(p) {
    const limit = (typeof CP_HARVEST_PERIODS === 'number') ? CP_HARVEST_PERIODS : 108;
    const sowFrom = Number(p && p.sowFrom);
    const sowTo = Number(p && p.sowTo);
    const plantFrom = Number(p && p.plantFrom);
    const plantTo = Number(p && p.plantTo);
    const hasSow = isFinite(sowFrom) && sowFrom >= 0 && isFinite(sowTo) && sowTo >= 0;
    const hasPlant = isFinite(plantFrom) && plantFrom >= 0 && isFinite(plantTo) && plantTo >= 0;
    if (hasSow && hasPlant) {
        const from = Math.max(0, Math.min(sowFrom, plantTo));
        const to = Math.min(limit - 1, Math.max(sowFrom, plantTo));
        return { from: from, to: to, note: '' };
    }
    if (hasSow) {
        return { from: Math.max(0, sowFrom), to: limit - 1, note: 'plantUnset' };
    }
    if (hasPlant) {
        return { from: Math.max(0, plantFrom), to: Math.min(limit - 1, plantTo), note: 'sowUnset' };
    }
    return { from: -1, to: -1, note: 'unset' };
}

function nurseryMonthLabel_(monthIndex, year) {
    const cal = (typeof getCpCalendarMonths === 'function')
        ? getCpCalendarMonths()
        : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6];
    const mon = cal[monthIndex] || ((monthIndex % 12) + 1);
    const y = Number(year);
    const isNext = monthIndex >= 12;
    if (isFinite(y) && y > 0) {
        return (isNext ? (y + 1) : y) + '年' + mon + '月';
    }
    return (isNext ? '翌' : '') + mon + '月';
}

function buildNurseryTimeline_(list, opts) {
    opts = opts || {};
    const year = String(opts.year || '');
    const planType = opts.planType || 'all';
    const status = opts.status || 'both';
    const location = String(opts.location || '').trim();
    const periodCount = (typeof CP_HARVEST_PERIODS === 'number') ? CP_HARVEST_PERIODS : 108;
    const traysByPeriod = new Array(periodCount).fill(0);
    const cropTraysByPeriod = {};
    let timedTrays = 0;
    let unsetTrays = 0;
    let plantUnsetTrays = 0;
    let sowUnsetTrays = 0;
    let plantSum = 0;
    (list || []).forEach(item => {
        if (!item) return;
        if (year && String(item.year) !== year) return;
        const type = item.planType || (/試作/.test(String(item.planName || '')) ? '試作' : '本作');
        if (planType !== 'all' && type !== planType) return;
        const locs = Array.isArray(item.locations) && item.locations.length
            ? item.locations
            : (item.location ? String(item.location).split('・') : []);
        if (location) {
            const hit = locs.some(l => String(l || '').trim() === location)
                || String(item.location || '').indexOf(location) >= 0;
            if (!hit) return;
        }
        const itemCrop = String(item.crop || '').trim() || '(作物未設定)';
        (item.plans || []).forEach(p => {
            if (!p) return;
            const crop = String(p.crop || '').trim() || itemCrop;
            if (status === 'planned' && p.status === 'executed') return;
            if (status === 'executed' && p.status !== 'executed') return;
            if (location) {
                const ploc = String(p.location || '').trim();
                if (ploc && ploc !== location) return;
            }
            const trays = Number(p.trays) || 0;
            const holes = Number(p.holes) || 0;
            if (holes === 1) {
                plantSum += trays;
                return;
            }
            if (!(trays > 0)) return;
            const occ = cpNurseryOccupyRange_(p);
            if (occ.from < 0 || occ.to < occ.from) {
                unsetTrays += trays;
                return;
            }
            if (occ.note === 'plantUnset') plantUnsetTrays += trays;
            if (occ.note === 'sowUnset') sowUnsetTrays += trays;
            timedTrays += trays;
            if (!cropTraysByPeriod[crop]) cropTraysByPeriod[crop] = new Array(periodCount).fill(0);
            for (let i = occ.from; i <= occ.to && i < periodCount; i++) {
                traysByPeriod[i] += trays;
                cropTraysByPeriod[crop][i] += trays;
            }
        });
    });
    let peakTrays = 0;
    let peakPeriod = 0;
    for (let i = 0; i < periodCount; i++) {
        if (traysByPeriod[i] > peakTrays) {
            peakTrays = traysByPeriod[i];
            peakPeriod = i;
        }
    }
    const months = [];
    for (let m = 0; m < 18; m++) {
        let monthPeak = 0;
        let monthPeakPeriod = m * 6;
        for (let p = 0; p < 6; p++) {
            const idx = m * 6 + p;
            if (idx >= periodCount) break;
            const t = traysByPeriod[idx];
            if (t > monthPeak) {
                monthPeak = t;
                monthPeakPeriod = idx;
            }
        }
        const crops = {};
        Object.keys(cropTraysByPeriod).forEach(crop => {
            const t = (cropTraysByPeriod[crop] && cropTraysByPeriod[crop][monthPeakPeriod]) || 0;
            if (t > 0) crops[crop] = t;
        });
        months.push({
            monthIndex: m,
            trays: monthPeak,
            peakPeriod: monthPeakPeriod,
            crops: crops
        });
    }
    const peakCrops = {};
    Object.keys(cropTraysByPeriod).forEach(crop => {
        const t = (cropTraysByPeriod[crop] && cropTraysByPeriod[crop][peakPeriod]) || 0;
        if (t > 0) peakCrops[crop] = t;
    });
    return {
        year: year,
        months: months,
        peakTrays: peakTrays,
        peakPeriod: peakPeriod,
        peakMonthIndex: Math.floor(peakPeriod / 6),
        peakCrops: peakCrops,
        timedTrays: timedTrays,
        unsetTrays: unsetTrays,
        plantUnsetTrays: plantUnsetTrays,
        sowUnsetTrays: sowUnsetTrays,
        plantSum: plantSum
    };
}

function getNurseryTraysPerBed_() {
    try {
        const raw = localStorage.getItem(CP_NURSERY_TRAYS_PER_BED_KEY);
        const n = Number(raw);
        if (!isNaN(n) && n > 0) return n;
    } catch (e) { }
    return CP_NURSERY_TRAYS_PER_BED_DEFAULT;
}

function setNurseryTraysPerBed_(value) {
    const n = Number(value);
    const next = (!isNaN(n) && n > 0) ? n : CP_NURSERY_TRAYS_PER_BED_DEFAULT;
    try { localStorage.setItem(CP_NURSERY_TRAYS_PER_BED_KEY, String(next)); } catch (e) { }
    return next;
}

function switchOverallPlanTab_(key) {
    _cpOverallActiveTab = (key === 'nursery') ? 'nursery' : (key === 'chart' ? 'chart' : 'summary');
    const summaryBtn = document.getElementById('cpOverallTabSummary');
    const chartBtn = document.getElementById('cpOverallTabChart');
    const nurseryBtn = document.getElementById('cpOverallTabNursery');
    const summaryPanel = document.getElementById('cpOverallPanelSummary');
    const chartPanel = document.getElementById('cpOverallPanelChart');
    const nurseryPanel = document.getElementById('cpOverallPanelNursery');
    const tabs = [
        { btn: summaryBtn, panel: summaryPanel, key: 'summary' },
        { btn: chartBtn, panel: chartPanel, key: 'chart' },
        { btn: nurseryBtn, panel: nurseryPanel, key: 'nursery' }
    ];
    tabs.forEach(t => {
        const on = _cpOverallActiveTab === t.key;
        if (t.btn) {
            t.btn.style.background = '';
            t.btn.style.color = '';
            t.btn.style.borderColor = '';
            t.btn.classList.toggle('is-active', on);
        }
        if (t.panel) t.panel.hidden = !on;
    });
    if (_cpOverallActiveTab === 'chart') {
        if (typeof refreshOverallPlanChart_ === 'function') refreshOverallPlanChart_();
    }
}

function getOverallPlanChartFilters_() {
    return {
        year: document.getElementById('cpOverallYear')?.value || '',
        planType: document.getElementById('cpOverallPlanType')?.value || 'all',
        status: document.getElementById('cpOverallStatus')?.value || 'both',
        location: document.getElementById('cpOverallLocation')?.value || ''
    };
}

function buildOverallChartCacheKey_(filters, excludeKeys) {
    return [filters.year, filters.planType, filters.status, filters.location, (excludeKeys || []).join('|')].join('\t');
}

function collectLiveChartPlans_(opts) {
    opts = opts || {};
    const includeEl = document.getElementById('cpOverallIncludeLive');
    if (includeEl && !includeEl.checked) return [];
    if (typeof isCpPlanModalOpen_ !== 'function' || !isCpPlanModalOpen_()) return [];
    const form = (typeof collectCpFormState === 'function') ? collectCpFormState() : {};
    const crop = String(form.primaryCrop || form.crop || '').trim();
    if (!crop) return [];
    if (opts.year && String(form.year || '') !== String(opts.year)) return [];
    const planType = form.planType || '本作';
    if (opts.planType && opts.planType !== 'all' && planType !== opts.planType) return [];
    const formLoc = String(form.location || '').trim();
    if (opts.location) {
        const hit = formLoc === opts.location || formLoc.indexOf(opts.location) >= 0;
        if (!hit) return [];
    }
    const src = (typeof collectCurrentCpPlansFromDom === 'function')
        ? collectCurrentCpPlansFromDom()
        : (typeof cpPlans !== 'undefined' ? cpPlans : []);
    return (src || []).filter(p => {
        if (!p || !String(p.variety || '').trim()) return false;
        const st = p.status === 'executed' ? 'executed' : 'planned';
        if (opts.status === 'planned' && st === 'executed') return false;
        if (opts.status === 'executed' && st !== 'executed') return false;
        if (opts.location) {
            const ploc = String(p.location || formLoc || '').trim();
            if (ploc && ploc !== opts.location) return false;
        }
        return true;
    }).map(p => Object.assign({}, p, {
        crop: String(p.crop || '').trim() || crop,
        status: p.status || 'planned',
        location: p.location || formLoc
    }));
}

function mergeLivePlansIntoChartSummary_(summary, livePlans) {
    if (!summary || !Array.isArray(livePlans) || !livePlans.length) return summary;
    const PERIODS = (typeof CP_HARVEST_PERIODS === 'number') ? CP_HARVEST_PERIODS : 108;
    const cropMap = {};
    (summary.crops || []).forEach(c => {
        cropMap[c.crop] = {
            crop: c.crop,
            harvest: (c.harvest || []).slice(),
            planting: (c.planting || []).slice(),
            sowing: (c.sowing || []).slice()
        };
    });
    livePlans.forEach(plan => {
        const crop = String(plan.crop || '').trim() || '(作物未設定)';
        if (!cropMap[crop]) {
            cropMap[crop] = {
                crop: crop,
                harvest: new Array(PERIODS).fill(0),
                planting: new Array(PERIODS).fill(0),
                sowing: new Array(PERIODS).fill(0)
            };
        }
        const h = computePlanHarvestByPeriod(plan);
        const pl = computePlanPlantingByPeriod(plan);
        const sw = computePlanSowingByPeriod(plan);
        for (let i = 0; i < PERIODS; i++) {
            cropMap[crop].harvest[i] += h[i] || 0;
            cropMap[crop].planting[i] += pl[i] || 0;
            cropMap[crop].sowing[i] += sw[i] || 0;
        }
    });
    summary.crops = Object.keys(cropMap).sort((a, b) => String(a).localeCompare(String(b), 'ja')).map(k => {
        const row = cropMap[k];
        let harvestTotal = 0;
        let plantingTotal = 0;
        let sowingTotal = 0;
        for (let i = 0; i < PERIODS; i++) {
            harvestTotal += row.harvest[i] || 0;
            plantingTotal += row.planting[i] || 0;
            sowingTotal += row.sowing[i] || 0;
        }
        return {
            crop: row.crop,
            harvest: row.harvest,
            planting: row.planting,
            sowing: row.sowing,
            harvestTotal: harvestTotal,
            plantingTotal: plantingTotal,
            sowingTotal: sowingTotal
        };
    });
    return summary;
}

function updateCpOverallChartChrome_(metric, year) {
    const titleEl = document.getElementById('cpOverallChartTitle');
    const hintEl = document.getElementById('cpOverallChartHint');
    const yearEl = document.getElementById('cpOverallChartYear');
    const titles = {
        harvest: '収穫量（半旬）',
        planting: '定植量・面積（半旬）',
        sowing: '播種量・枚数（半旬）'
    };
    const hints = {
        harvest: '全作物の保存済み計画から、半旬ごとの収穫量を作物別に積み上げ表示します。',
        planting: '定植を塗った半旬に、各カードの面積(a)を均等配分して全作物合算します。',
        sowing: '播種を塗った半旬に、各カードの枚数を均等配分して全作物合算します。'
    };
    if (titleEl) titleEl.textContent = titles[metric] || titles.harvest;
    if (hintEl) hintEl.textContent = hints[metric] || hints.harvest;
    if (yearEl) yearEl.textContent = year ? `・${year}年` : '';
}

function setCpOverallChartMetric_(metric) {
    const m = String(metric || 'harvest').trim();
    _cpOverallChartMetric = (m === 'planting' || m === 'sowing') ? m : 'harvest';
    document.querySelectorAll('#cpOverallChartMetricTabs .cp-graph-metric-btn').forEach(btn => {
        btn.classList.toggle('is-active', btn.getAttribute('data-metric') === _cpOverallChartMetric);
    });
    if (typeof refreshOverallPlanChart_ === 'function') refreshOverallPlanChart_();
}

async function refreshOverallPlanChart_() {
    const bars = document.getElementById('cpOverallChartBars');
    if (!bars) return;
    const panel = document.getElementById('cpOverallPanelChart');
    if (panel && panel.hidden) return;

    const filters = getOverallPlanChartFilters_();
    const metric = _cpOverallChartMetric || 'harvest';
    updateCpOverallChartChrome_(metric, filters.year);

    const liveItem = (typeof buildLiveEditorPlanListItem_ === 'function') ? buildLiveEditorPlanListItem_() : null;
    const includeEl = document.getElementById('cpOverallIncludeLive');
    const includeLive = !!(includeEl && includeEl.checked && liveItem);
    const excludeKeys = [];
    if (includeLive && liveItem && typeof buildCpPlanSaveKey === 'function') {
        excludeKeys.push(buildCpPlanSaveKey(liveItem.year, liveItem.crop, liveItem.planName));
    }
    const cacheKey = buildOverallChartCacheKey_(filters, excludeKeys);
    bars.innerHTML = '<div style="color:#666; font-size:11px; text-align:center; padding-top:28px;">グラフを集計しています...</div>';

    try {
        let summary = null;
        if (_cpOverallChartSummaryCache && _cpOverallChartCacheKey === cacheKey) {
            summary = _cpOverallChartSummaryCache;
        } else if (typeof callGAS === 'function') {
            summary = await callGAS('getCultivationPlanChartSummary', Object.assign({}, filters, {
                excludePlanKeys: excludeKeys
            }));
            if (summary && summary.success !== false) {
                _cpOverallChartSummaryCache = summary;
                _cpOverallChartCacheKey = cacheKey;
            }
        }
        if (!summary || summary.success === false) {
            bars.innerHTML = `<div style="color:#d32f2f; font-size:12px; text-align:center; padding-top:28px;">${(summary && summary.message) || 'グラフデータの取得に失敗しました'}</div>`;
            return;
        }
        const livePlans = includeLive ? collectLiveChartPlans_(filters) : [];
        summary = mergeLivePlansIntoChartSummary_(summary, livePlans);

        const valueKey = metric === 'planting' ? 'planting' : (metric === 'sowing' ? 'sowing' : 'harvest');
        const series = (summary.crops || []).map((c, idx) => ({
            name: c.crop,
            color: CP_HARVEST_COLORS[idx % CP_HARVEST_COLORS.length],
            values: (c[valueKey] || []).slice()
        })).filter(s => s.values.some(v => v > 0));

        const emptyMessages = {
            harvest: '収穫時期が設定された計画がありません',
            planting: '定植時期が設定された計画がありません',
            sowing: '播種時期が設定された計画がありません'
        };
        const unitSuffix = metric === 'planting' ? 'a' : (metric === 'sowing' ? '枚' : '');
        const result = renderCpHarvestChart(
            bars,
            document.getElementById('cpOverallChartAxis'),
            document.getElementById('cpOverallChartLegend'),
            series,
            {
                barHeight: 160,
                barWidth: 26,
                showValues: false,
                unit: unitSuffix,
                valueDecimals: metric === 'planting' ? 1 : 0,
                emptyMessage: emptyMessages[metric] || emptyMessages.harvest,
                yAxisEl: document.getElementById('cpOverallChartYAxis'),
                year: filters.year
            }
        );
        const totalEl = document.getElementById('cpOverallChartTotal');
        if (totalEl) {
            if (result.total > 0) {
                const rounded = metric === 'planting'
                    ? (Math.round(result.total * 10) / 10)
                    : Math.round(result.total);
                totalEl.textContent = `合計 ${rounded.toLocaleString()}${unitSuffix}`;
                totalEl.style.display = 'inline-block';
            } else {
                totalEl.textContent = '';
                totalEl.style.display = 'none';
            }
        }
        const breakdownEl = document.getElementById('cpOverallChartCropBreakdown');
        if (breakdownEl) {
            if (series.length && result.total > 0) {
                const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                const items = series.map(s => {
                    const sum = s.values.reduce((a, b) => a + (Number(b) || 0), 0);
                    return { name: s.name, color: s.color, sum: sum };
                }).sort((a, b) => b.sum - a.sum);
                breakdownEl.innerHTML = '<div style="font-size:11px; font-weight:bold; color:#475569; margin-bottom:6px;">📌 作物別の期間合計（上位順）</div>' +
                    '<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(180px, 1fr)); gap:6px;">' +
                    items.map(it => {
                        const valTxt = (metric === 'planting' ? (Math.round(it.sum * 10) / 10) : Math.round(it.sum)).toLocaleString('ja-JP') + unitSuffix;
                        const share = Math.round((it.sum / result.total) * 1000) / 10;
                        return '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; background:#F8FAFC; border:1px solid #E2E8F0; border-radius:6px; padding:6px 10px; font-size:12px;">' +
                            '<span style="display:inline-flex; align-items:center; gap:6px; font-weight:bold; color:#1E293B; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">' +
                            '<span style="width:10px; height:10px; border-radius:3px; background:' + it.color + '; flex-shrink:0;"></span>' +
                            esc(it.name) + '</span>' +
                            '<span style="white-space:nowrap; font-weight:bold; color:#0F172A; font-variant-numeric:tabular-nums;">' + valTxt +
                            ' <small style="color:#64748B; font-weight:normal;">(' + share + '%)</small></span></div>';
                    }).join('') + '</div>';
            } else {
                breakdownEl.innerHTML = '';
            }
        }
        syncCpHarvestScroll('cpOverallChartBars', 'cpOverallChartAxis', null);
    } catch (e) {
        bars.innerHTML = `<div style="color:#d32f2f; font-size:12px; text-align:center; padding-top:28px;">エラー: ${e.message || e}</div>`;
    }
}

window.setCpOverallChartMetric_ = setCpOverallChartMetric_;
window.refreshOverallPlanChart_ = refreshOverallPlanChart_;

function onNurseryTraysPerBedChange_(presetVal) {
    const el = document.getElementById('cpNurseryTraysPerBed');
    const rawVal = presetVal != null ? presetVal : (el ? el.value : CP_NURSERY_TRAYS_PER_BED_DEFAULT);
    const next = setNurseryTraysPerBed_(rawVal);
    if (el) el.value = String(next);
    paintOverallNurseryPanel_(_cpOverallLastSummary, _cpOverallLastTimeline);
}

function calcNurseryBedsNeeded_(traySum, perBed) {
    const trays = Math.max(0, Number(traySum) || 0);
    const cap = Math.max(1, Number(perBed) || CP_NURSERY_TRAYS_PER_BED_DEFAULT);
    const beds = trays > 0 ? Math.ceil(trays / cap) : 0;
    const lastFill = trays > 0 ? (trays % cap || cap) : 0;
    const remainToNext = trays > 0 && lastFill < cap ? (cap - lastFill) : 0;
    return { trays: trays, perBed: cap, beds: beds, lastFill: lastFill, remainToNext: remainToNext };
}

function paintOverallNurseryPanel_(summary, timeline) {
    const panel = document.getElementById('cpOverallPanelNursery');
    if (!panel) return;
    panel.innerHTML = renderOverallNurseryBedsHtml_(
        summary || { crops: [], total: { traySum: 0, plantSum: 0 } },
        timeline || _cpOverallLastTimeline
    );
}

function renderOverallNurseryBedsHtml_(summary, timeline) {
    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const perBed = getNurseryTraysPerBed_();
    const tl = timeline || {};
    const plantSum = Number(tl.plantSum != null ? tl.plantSum : (summary && summary.total && summary.total.plantSum)) || 0;
    const peakTrays = Number(tl.peakTrays) || 0;
    const unsetTrays = Number(tl.unsetTrays) || 0;
    const timedTrays = Number(tl.timedTrays) || 0;
    const calc = calcNurseryBedsNeeded_(peakTrays, perBed);
    const peakLabel = peakTrays > 0 ? nurseryMonthLabel_(tl.peakMonthIndex || 0, tl.year) : '';

    const presets = [300, 400, 500, 600, 1000];
    const presetBtns = presets.map(p => {
        const active = Number(perBed) === p;
        return '<button type="button" onclick="onNurseryTraysPerBedChange_(' + p + ')" style="padding:4px 9px; border-radius:6px; border:1px solid ' +
            (active ? '#2E7D32' : '#CBD5E1') + '; background:' + (active ? '#2E7D32' : '#fff') + '; color:' + (active ? '#fff' : '#334155') +
            '; font-size:11px; font-weight:bold; cursor:pointer;">' + p + '枚</button>';
    }).join('');

    let html = '<div style="background:#fff; border:1px solid #C5E1A5; border-left:4px solid #558B2F; border-radius:10px; padding:10px 14px; margin-bottom:12px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; box-shadow:0 1px 3px rgba(0,0,0,0.03);">' +
        '<div style="display:flex; flex-wrap:wrap; align-items:center; gap:8px;">' +
        '<label style="font-size:13px; font-weight:bold; color:#33691E; display:inline-flex; align-items:center;">🪴 1区画あたりの収容枚数：' +
        '<input type="number" id="cpNurseryTraysPerBed" min="1" step="1" value="' + esc(perBed) + '" onchange="onNurseryTraysPerBedChange_()" style="width:84px; margin:0 6px; padding:5px 8px; border:1px solid #81C784; border-radius:6px; font-size:14px; font-weight:bold; text-align:right; color:#1B5E20;">枚 / 区画</label>' +
        '<div style="display:inline-flex; gap:4px; align-items:center; flex-wrap:wrap;"><span style="font-size:11px; color:#64748B;">クイック切替:</span>' + presetBtns + '</div>' +
        '</div>' +
        '<div style="font-size:11px; color:#64748B;">※播種開始〜定植終了の半旬まで苗床を使用するものとして集計</div>' +
        '</div>';

    let remainSub = '対象データなし';
    if (calc.beds > 0) {
        if (calc.lastFill < calc.perBed) {
            remainSub = '最終区画 ' + calc.lastFill.toLocaleString('ja-JP') + ' / ' + calc.perBed.toLocaleString('ja-JP') + '枚（あと ' + calc.remainToNext.toLocaleString('ja-JP') + '枚 余裕）';
        } else {
            remainSub = '全 ' + calc.beds.toLocaleString('ja-JP') + ' 区画ちょうど満杯';
        }
    }

    html += '<div class="cp-overall-kpi-grid">' +
        '<div class="cp-overall-kpi-card" style="border:1px solid #A5D6A7; border-left:4px solid #2E7D32; background:#F1F8E9;">' +
        '<div style="font-size:11px; color:#2E7D32; font-weight:bold;">🏠 ピーク時の必要苗床</div>' +
        '<div style="display:flex; align-items:baseline; justify-content:space-between; gap:8px; margin-top:4px;">' +
        '<div style="font-size:26px; font-weight:bold; color:#1B5E20; line-height:1.15; font-variant-numeric:tabular-nums;">' + calc.beds.toLocaleString('ja-JP') + '<span style="font-size:13px; margin-left:3px;">区画</span></div>' +
        (peakLabel ? '<span style="font-size:11px; font-weight:bold; background:#2E7D32; color:#fff; padding:2px 8px; border-radius:99px;">最大: ' + esc(peakLabel) + '</span>' : '') +
        '</div></div>' +
        '<div class="cp-overall-kpi-card" style="border:1px solid #FFE082; border-left:4px solid #F57F17; background:#FFFDE7;">' +
        '<div style="font-size:11px; color:#E65100; font-weight:bold;">🪴 ピーク時の苗床枚数</div>' +
        '<div style="font-size:24px; font-weight:bold; color:#BF360C; line-height:1.2; margin-top:4px; font-variant-numeric:tabular-nums;">' + calc.trays.toLocaleString('ja-JP') + '<span style="font-size:13px; margin-left:3px;">枚</span></div>' +
        '<div style="font-size:11px; color:#795548; margin-top:3px;">' + calc.trays.toLocaleString('ja-JP') + '枚 ÷ ' + calc.perBed.toLocaleString('ja-JP') + '枚 ＝ ' + calc.beds.toLocaleString('ja-JP') + '区画</div>' +
        '</div>' +
        '<div class="cp-overall-kpi-card" style="border:1px solid #CBD5E1; border-left:4px solid #475569; background:#fff;">' +
        '<div style="font-size:11px; color:#475569; font-weight:bold;">📦 区画の空き・収まり状況</div>' +
        '<div style="font-size:14px; font-weight:bold; color:#1E293B; line-height:1.35; margin-top:6px;">' + remainSub + '</div>' +
        '</div></div>';

    if (timedTrays <= 0 && unsetTrays <= 0) {
        html += '<div style="background:#fff; border:1px dashed #CBD5E1; border-radius:10px; text-align:center; color:#64748B; font-size:13px; padding:28px 12px;">この条件では播種枚数がありません。' +
            (plantSum > 0 ? '<br><span style="font-size:11px; color:#888;">※穴数1の株数（' + plantSum.toLocaleString('ja-JP') + '株）は苗床枚数に含めていません。</span>' : '') +
            '</div>';
        return html;
    }

    const months = Array.isArray(tl.months) ? tl.months : [];
    const activeMonths = months.filter(m => (Number(m.trays) || 0) > 0);
    if (activeMonths.length) {
        const maxMonthTrays = activeMonths.reduce((n, m) => Math.max(n, Number(m.trays) || 0), 0) || 1;
        html += '<div style="background:#fff; border:1px solid #CBD5E1; border-radius:10px; padding:12px 14px; margin-bottom:14px; box-shadow:0 1px 3px rgba(0,0,0,0.03);">';
        html += '<div style="font-size:13px; font-weight:bold; color:#1B5E20; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center;">' +
            '<span>📅 月別の苗床必要数（各月の最大半旬）</span>' +
            '<span style="font-size:11px; font-weight:normal; color:#64748B;">対象 ' + activeMonths.length + ' ヶ月</span></div>';
        html += '<div style="display:flex; flex-direction:column; gap:8px;">';
        activeMonths.forEach(m => {
            const trays = Number(m.trays) || 0;
            const beds = calcNurseryBedsNeeded_(trays, perBed);
            const pct = Math.max(4, Math.round((trays / maxMonthTrays) * 100));
            const isPeak = (m.monthIndex === tl.peakMonthIndex) && trays === peakTrays;
            const cropChips = Object.keys(m.crops || {}).sort((a, b) => (m.crops[b] || 0) - (m.crops[a] || 0))
                .map(name => '<span style="display:inline-flex; align-items:center; gap:4px; background:' + (isPeak ? '#fff' : '#F1F5F9') + '; border:1px solid ' + (isPeak ? '#A5D6A7' : '#E2E8F0') + '; border-radius:6px; padding:2px 7px; font-size:11px; color:#334155;"><b>' + esc(name) + '</b> ' + Number(m.crops[name] || 0).toLocaleString('ja-JP') + '枚</span>')
                .join('');
            html += '<div style="background:' + (isPeak ? '#F1F8E9' : '#FAFDFC') + '; border:1px solid ' + (isPeak ? '#66BB6A' : '#E2E8F0') + '; border-left:4px solid ' + (isPeak ? '#2E7D32' : '#94A3B8') + '; border-radius:8px; padding:9px 12px;">' +
                '<div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; align-items:center;">' +
                '<div style="display:flex; align-items:center; gap:6px;">' +
                '<b style="font-size:13px; color:#0F172A;">' + esc(nurseryMonthLabel_(m.monthIndex, tl.year)) + '</b>' +
                (isPeak ? '<span style="font-size:10px; font-weight:bold; background:#2E7D32; color:#fff; border-radius:99px; padding:2px 8px;">★ ピーク月</span>' : '') +
                '</div>' +
                '<div style="display:flex; align-items:center; gap:6px; font-variant-numeric:tabular-nums;">' +
                '<span style="font-size:12px; font-weight:bold; background:#E8F5E9; color:#1B5E20; border:1px solid #A5D6A7; padding:2px 8px; border-radius:6px;">' + beds.beds.toLocaleString('ja-JP') + ' 区画</span>' +
                '<span style="font-size:12px; font-weight:bold; color:#334155;">' + trays.toLocaleString('ja-JP') + ' 枚</span>' +
                '</div></div>' +
                '<div style="height:7px; background:#E2E8F0; border-radius:99px; margin-top:7px; overflow:hidden;">' +
                '<div style="width:' + pct + '%; height:100%; background:' + (isPeak ? '#2E7D32' : '#66BB6A') + '; border-radius:99px;"></div></div>' +
                (cropChips ? '<div style="display:flex; flex-wrap:wrap; gap:5px; margin-top:7px;">' + cropChips + '</div>' : '') +
                '</div>';
        });
        html += '</div></div>';
    }

    if (peakTrays > 0) {
        html += '<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:12px;">';

        // 左列: 区画の埋まり方（コンパクトグリッド）
        html += '<div style="background:#fff; border:1px solid #CBD5E1; border-radius:10px; padding:12px 14px; box-shadow:0 1px 3px rgba(0,0,0,0.03);">' +
            '<div style="font-size:13px; font-weight:bold; color:#1B5E20; margin-bottom:8px;">🏠 ピーク時の区画の埋まり方</div>' +
            '<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(135px, 1fr)); gap:8px;">';
        const maxShow = 12;
        const showBeds = Math.min(calc.beds, maxShow);
        for (let i = 0; i < showBeds; i++) {
            const fill = (i === calc.beds - 1) ? calc.lastFill : calc.perBed;
            const pct = Math.max(4, Math.round((fill / calc.perBed) * 100));
            const isFull = fill >= calc.perBed;
            html += '<div style="background:' + (isFull ? '#F1F8E9' : '#FFFDE7') + '; border:1px solid ' + (isFull ? '#C5E1A5' : '#FFE082') + '; border-radius:8px; padding:8px 10px;">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; margin-bottom:5px;">' +
                '<b style="color:#1B5E20;">区画 ' + (i + 1) + '</b>' +
                '<span style="color:#475569; font-weight:bold; font-variant-numeric:tabular-nums;">' + pct + '%</span></div>' +
                '<div style="height:7px; background:#E2E8F0; border-radius:99px; overflow:hidden; margin-bottom:4px;">' +
                '<div style="width:' + pct + '%; height:100%; background:' + (isFull ? '#2E7D32' : '#F59E0B') + '; border-radius:99px;"></div></div>' +
                '<div style="font-size:11px; color:#334155; text-align:right; font-variant-numeric:tabular-nums;">' + fill.toLocaleString('ja-JP') + ' / ' + calc.perBed.toLocaleString('ja-JP') + '枚</div>' +
                '</div>';
        }
        html += '</div>';
        if (calc.beds > maxShow) {
            html += '<div style="font-size:11px; color:#64748B; text-align:center; margin-top:8px;">＋ ほか ' + (calc.beds - maxShow).toLocaleString('ja-JP') + ' 区画（すべて満杯）</div>';
        }
        html += '</div>';

        // 右列: ピーク月の作物内訳
        const peakCropRows = Object.keys(tl.peakCrops || {}).map(name => ({ crop: name, traySum: tl.peakCrops[name] }))
            .sort((a, b) => (b.traySum || 0) - (a.traySum || 0));
        if (peakCropRows.length) {
            const maxTrays = peakCropRows.reduce((n, c) => Math.max(n, Number(c.traySum) || 0), 0) || 1;
            html += '<div style="background:#fff; border:1px solid #CBD5E1; border-radius:10px; padding:12px 14px; box-shadow:0 1px 3px rgba(0,0,0,0.03);">' +
                '<div style="font-size:13px; font-weight:bold; color:#1B5E20; margin-bottom:8px;">🌾 ピーク月の作物別内訳</div>' +
                '<div style="display:flex; flex-direction:column; gap:7px;">';
            peakCropRows.forEach(c => {
                const trays = Number(c.traySum) || 0;
                const beds = trays / calc.perBed;
                const ownBeds = Math.ceil(trays / calc.perBed);
                const pct = Math.max(4, Math.round((trays / maxTrays) * 100));
                html += '<div style="background:#F8FAFC; border:1px solid #E2E8F0; border-radius:8px; padding:8px 10px;">' +
                    '<div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; align-items:center;">' +
                    '<b style="font-size:13px; color:#0F172A;">' + esc(c.crop) + '</b>' +
                    '<span style="font-size:12px; font-weight:bold; color:#1B5E20; white-space:nowrap; font-variant-numeric:tabular-nums;">' + trays.toLocaleString('ja-JP') + '枚 ／ ' +
                    beds.toLocaleString('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '区画分' +
                    (ownBeds > 1 ? ' <small style="color:#64748B; font-weight:normal;">(単独' + ownBeds + '区画)</small>' : '') + '</span></div>' +
                    '<div style="height:6px; background:#E2E8F0; border-radius:99px; margin-top:6px; overflow:hidden;">' +
                    '<div style="width:' + pct + '%; height:100%; background:#66BB6A; border-radius:99px;"></div></div></div>';
            });
            html += '</div></div>';
        }
        html += '</div>';
    }

    const notes = [];
    if (unsetTrays > 0) {
        const unsetBeds = calcNurseryBedsNeeded_(unsetTrays, perBed).beds;
        notes.push('時期未設定の苗 ' + unsetTrays.toLocaleString('ja-JP') + '枚（' + unsetBeds.toLocaleString('ja-JP') + '区画分）は月別グラフに含めていません。播種・定植時期を入れると時期別に反映されます。');
    }
    if ((Number(tl.plantUnsetTrays) || 0) > 0) {
        notes.push('定植未設定の苗 ' + Number(tl.plantUnsetTrays).toLocaleString('ja-JP') + '枚は、播種以降カレンダー末まで苗床に残る計算です。');
    }
    if ((Number(tl.sowUnsetTrays) || 0) > 0) {
        notes.push('播種未設定の苗 ' + Number(tl.sowUnsetTrays).toLocaleString('ja-JP') + '枚は、定植期間のみ苗床に置く計算です。');
    }
    if (plantSum > 0) {
        notes.push('穴数1の株数（' + plantSum.toLocaleString('ja-JP') + '株）は苗床の枚数換算から除外しています。');
    }
    if (notes.length) {
        html += '<div style="font-size:11px; color:#475569; background:#FFF8E1; border:1px solid #FFE082; border-radius:8px; padding:8px 12px; margin-top:12px; line-height:1.55;">' + notes.map(n => '💡 ' + n).join('<br>') + '</div>';
    }
    return html;
}

function toggleAllOverallCropDetails_(openState) {
    document.querySelectorAll('#cpOverallPanelSummary details.cp-overall-crop-card').forEach(d => {
        d.open = !!openState;
    });
}
window.toggleAllOverallCropDetails_ = toggleAllOverallCropDetails_;

function renderOverallPlanReviewHtml_(summary) {
    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const qty = formatOverallPlanQtyLabel_(summary.total.traySum, summary.total.plantSum);
    const area = formatOverallPlanAreaLabel_(summary.total.areaSum);
    const totalArea = Number(summary.total.areaSum) || 0;
    const maxArea = summary.crops.reduce((m, c) => Math.max(m, c.areaSum), 0) || 1;
    if (!summary.crops.length) {
        return '<div style="background:#fff; border:1px dashed #CBD5E1; border-radius:10px; text-align:center; color:#64748B; font-size:13px; padding:36px 16px;">この条件の保存済み計画はありません。<br>作物ごとの計画を保存すると、ここに合算されます。</div>';
    }
    const accentColors = ['#2E7D32', '#1565C0', '#EF6C00', '#6A1B9A', '#00838F', '#C62828', '#4E342E', '#283593'];

    let html = '<div class="cp-overall-kpi-grid">' +
        '<div class="cp-overall-kpi-card" style="border:1px solid #A5D6A7; border-left:4px solid #2E7D32; background:#F1F8E9;">' +
        '<div style="font-size:11px; color:#2E7D32; font-weight:bold;">🌱 定植面積合計（全作物）</div>' +
        '<div style="display:flex; align-items:baseline; justify-content:space-between; gap:8px; margin-top:4px;">' +
        '<div style="font-size:24px; font-weight:bold; color:#1B5E20; line-height:1.2; font-variant-numeric:tabular-nums;">' + esc(area.text) + '</div>' +
        (area.ha ? '<span style="font-size:12px; font-weight:bold; color:#1B5E20; background:#C8E6C9; padding:2px 8px; border-radius:99px;">約 ' + esc(area.ha) + '</span>' : '') +
        '</div></div>' +
        '<div class="cp-overall-kpi-card" style="border:1px solid #90CAF9; border-left:4px solid #1565C0; background:#E3F2FD;">' +
        '<div style="font-size:11px; color:#1565C0; font-weight:bold;">🪴 播種枚数・株数合計（全作物）</div>' +
        '<div style="font-size:24px; font-weight:bold; color:#0D47A1; line-height:1.2; margin-top:4px; font-variant-numeric:tabular-nums;">' + esc(qty) + '</div>' +
        '</div>' +
        '<div class="cp-overall-kpi-card" style="border:1px solid #CBD5E1; border-left:4px solid #475569; background:#fff;">' +
        '<div style="font-size:11px; color:#475569; font-weight:bold;">🌾 対象作物・作型・種子合計</div>' +
        '<div style="font-size:18px; font-weight:bold; color:#0F172A; line-height:1.25; margin-top:4px;">' + summary.crops.length + ' <span style="font-size:12px; font-weight:normal; color:#475569;">作物</span> ／ ' + summary.total.lineCount + ' <span style="font-size:12px; font-weight:normal; color:#475569;">作型</span></div>' +
        (summary.total.seedSum ? '<div style="font-size:11px; color:#64748B; margin-top:3px;">必要種子合計: <b>' + Number(summary.total.seedSum).toLocaleString('ja-JP') + '粒</b></div>' : '') +
        '</div></div>';

    html += '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">' +
        '<div style="font-size:13px; font-weight:bold; color:#1E293B;">📋 作物別・品種別の内訳 <span style="font-size:11px; font-weight:normal; color:#64748B;">（クリックで品種一覧を開閉）</span></div>' +
        '<div style="display:inline-flex; gap:6px;">' +
        '<button type="button" onclick="toggleAllOverallCropDetails_(true)" style="padding:4px 10px; font-size:11px; font-weight:bold; color:#1B5E20; background:#E8F5E9; border:1px solid #A5D6A7; border-radius:6px; cursor:pointer;">すべて開く</button>' +
        '<button type="button" onclick="toggleAllOverallCropDetails_(false)" style="padding:4px 10px; font-size:11px; font-weight:bold; color:#475569; background:#fff; border:1px solid #CBD5E1; border-radius:6px; cursor:pointer;">すべて閉じる</button>' +
        '</div></div>';

    html += '<div style="display:flex; flex-direction:column; gap:8px;">';
    summary.crops.forEach((c, idx) => {
        const pct = Math.max(4, Math.round((c.areaSum / maxArea) * 100));
        const sharePct = totalArea > 0 ? (Math.round((c.areaSum / totalArea) * 1000) / 10) : 0;
        const cQty = formatOverallPlanQtyLabel_(c.traySum, c.plantSum);
        const cArea = formatOverallPlanAreaLabel_(c.areaSum);
        const accent = accentColors[idx % accentColors.length];
        const vars = Object.values(c.varieties || {}).sort((a, b) => b.areaSum - a.areaSum);
        const cropArea = Number(c.areaSum) || 0;

        const varRowsHtml = vars.map(v => {
            const vQty = formatOverallPlanQtyLabel_(v.traySum, v.plantSum);
            const vArea = formatOverallPlanAreaLabel_(v.areaSum);
            const vShare = cropArea > 0 ? Math.round((v.areaSum / cropArea) * 100) : 0;
            const vSeeds = v.seedSum > 0 ? Number(v.seedSum).toLocaleString('ja-JP') + '粒' : '-';
            return '<tr>' +
                '<td style="font-weight:bold; color:#0F172A;">' + esc(v.variety) + '</td>' +
                '<td style="text-align:center; color:#64748B; width:64px;">' + (v.lineCount || 1) + '作型</td>' +
                '<td style="text-align:right; font-weight:bold; color:#1565C0;">' + esc(vQty) + '</td>' +
                '<td style="text-align:right; color:#64748B;">' + esc(vSeeds) + '</td>' +
                '<td style="text-align:right; font-weight:bold; color:#1B5E20; min-width:120px;">' +
                '<div>' + esc(vArea.text) + (cropArea > 0 ? ' <small style="color:#64748B; font-weight:normal;">(' + vShare + '%)</small>' : '') + '</div>' +
                '</td></tr>';
        }).join('');

        html += '<details class="cp-overall-crop-card" style="border-left:4px solid ' + accent + ';"' + (idx < 3 ? ' open' : '') + '>' +
            '<summary>' +
            '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">' +
            '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<span class="cp-overall-chevron">▶</span>' +
            '<b style="font-size:15px; color:#0F172A;">' + esc(c.crop) + '</b>' +
            '<span style="font-size:11px; color:#475569; background:#F1F5F9; border:1px solid #CBD5E1; border-radius:99px; padding:1px 8px; font-weight:bold;">' + vars.length + '品種・' + c.lineCount + '作型</span>' +
            (sharePct > 0 ? '<span style="font-size:11px; color:#2E7D32; background:#E8F5E9; border-radius:99px; padding:1px 8px; font-weight:bold;">面積比 ' + sharePct + '%</span>' : '') +
            (c.live ? '<span style="font-size:10px; background:#E3F2FD; color:#1565C0; border:1px solid #90CAF9; border-radius:99px; padding:1px 8px; font-weight:bold;">✏️ 編集中を含む</span>' : '') +
            '</div>' +
            '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-variant-numeric:tabular-nums;">' +
            '<span style="font-size:12px; font-weight:bold; color:#0D47A1; background:#E3F2FD; border:1px solid #BBDEFB; padding:3px 9px; border-radius:6px;">🪴 ' + esc(cQty) + '</span>' +
            '<span style="font-size:12px; font-weight:bold; color:#1B5E20; background:#E8F5E9; border:1px solid #C8E6C9; padding:3px 9px; border-radius:6px;">🌱 ' + esc(cArea.text) + (cArea.ha ? ' <small style="font-weight:normal;">(' + esc(cArea.ha) + ')</small>' : '') + '</span>' +
            '</div>' +
            '</div>' +
            '<div style="height:6px; background:#E2E8F0; border-radius:99px; margin-top:8px; overflow:hidden;">' +
            '<div style="width:' + pct + '%; height:100%; background:' + accent + '; border-radius:99px;"></div></div>' +
            '</summary>' +
            '<div style="overflow-x:auto;">' +
            '<table class="cp-overall-var-table">' +
            '<thead><tr>' +
            '<th>品種名</th>' +
            '<th style="text-align:center;">作型</th>' +
            '<th style="text-align:right;">播種枚数・株数</th>' +
            '<th style="text-align:right;">種子数</th>' +
            '<th style="text-align:right;">定植面積（作物内比）</th>' +
            '</tr></thead>' +
            '<tbody>' + varRowsHtml + '</tbody>' +
            '</table></div>' +
            '</details>';
    });
    html += '</div>';
    return html;
}

async function openOverallPlanReviewModal() {
    const modal = document.getElementById('cpOverallPlanModal');
    if (!modal) {
        alert('全体計画の確認画面の読込に失敗しています。ページを再読み込みしてください。');
        return;
    }
    modal.style.display = 'flex';
    const yearSel = document.getElementById('cpOverallYear');
    if (yearSel) yearSel.dataset.filled = '';
    await refreshOverallPlanReviewModal();
}

function closeOverallPlanReviewModal() {
    const modal = document.getElementById('cpOverallPlanModal');
    if (modal) modal.style.display = 'none';
}

async function refreshOverallPlanReviewModal() {
    const summaryPanel = document.getElementById('cpOverallPanelSummary');
    const nurseryPanel = document.getElementById('cpOverallPanelNursery');
    const body = document.getElementById('cpOverallPlanBody');
    const target = summaryPanel || body;
    if (!target) return;
    target.innerHTML = '<div style="text-align:center; color:#666; font-size:13px; padding:28px;">全体計画を集計しています...</div>';
    if (nurseryPanel) nurseryPanel.innerHTML = '';
    let list = getCachedSavedPlanList_() || [];
    try {
        if (typeof callGAS === 'function') {
            const fetched = await callGAS('getSavedCultivationPlanList');
            if (Array.isArray(fetched)) {
                list = fetched;
                if (typeof setCachedSavedPlanList_ === 'function') setCachedSavedPlanList_(fetched);
            }
        }
    } catch (e) {
        if (!list.length) {
            const err = '<div style="text-align:center; color:#d32f2f; font-size:13px; padding:28px;">計画一覧の取得に失敗しました。</div>';
            if (summaryPanel) summaryPanel.innerHTML = err;
            else if (body) body.innerHTML = err;
            return;
        }
    }
    fillOverallPlanFilterSelects_(list);
    const withLive = overlayLiveEditorOnPlanList_(list);
    fillOverallPlanFilterSelects_(withLive);
    const year = document.getElementById('cpOverallYear')?.value || '';
    const planType = document.getElementById('cpOverallPlanType')?.value || 'all';
    const status = document.getElementById('cpOverallStatus')?.value || 'both';
    const location = document.getElementById('cpOverallLocation')?.value || '';
    const summary = summarizeOverallCultivationPlans_(withLive, {
        year: year,
        planType: planType,
        status: status,
        location: location
    });
    _cpOverallLastSummary = summary;
    _cpOverallLastTimeline = buildNurseryTimeline_(withLive, {
        year: year,
        planType: planType,
        status: status,
        location: location
    });
    _cpOverallChartSummaryCache = null;
    _cpOverallChartCacheKey = '';
    if (summaryPanel) summaryPanel.innerHTML = renderOverallPlanReviewHtml_(summary);
    else if (body) body.innerHTML = renderOverallPlanReviewHtml_(summary);
    paintOverallNurseryPanel_(summary, _cpOverallLastTimeline);
    switchOverallPlanTab_(_cpOverallActiveTab || 'summary');
}

window.openOverallPlanReviewModal = openOverallPlanReviewModal;
window.closeOverallPlanReviewModal = closeOverallPlanReviewModal;
window.refreshOverallPlanReviewModal = refreshOverallPlanReviewModal;
window.switchOverallPlanTab_ = switchOverallPlanTab_;
window.onNurseryTraysPerBedChange_ = onNurseryTraysPerBedChange_;

let cpPendingTagExecution = null;

function closeCpTagConfirmModal() {
    const modal = document.getElementById('cpTagConfirmModal');
    if (modal) modal.style.display = 'none';
    cpPendingTagExecution = null;
}

function buildCpProcurePreviewLines_(plans) {
    const groups = {};
    (plans || []).forEach(plan => {
        if (!plan) return;
        let grainVal = plan.grainCount || '';
        if (!grainVal && typeof lookupVarietyMeta === 'function') {
            const meta = lookupVarietyMeta(plan.crop, plan.variety) || {};
            grainVal = meta.grainCount || '';
            if (!plan.maker && meta.maker) plan.maker = meta.maker;
        }
        const trays = Number(plan.trays) || 0;
        const holes = Number(plan.holes) || 0;
        const seeds = holes === 1 ? trays : (trays * (holes > 0 ? holes : 0));
        if (!(seeds > 0)) return;
        const parsed = typeof parseGrainMeta === 'function' ? parseGrainMeta(grainVal) : { count: null, type: '' };
        const specCount = parsed && parsed.count > 0 ? Number(parsed.count) : 0;
        const specBase = (typeof formatGrainTypeLabel === 'function' ? formatGrainTypeLabel(grainVal) : '') || '規格未登録';
        const crop = String(plan.crop || '').trim() || '（作物）';
        const variety = String(plan.variety || '').trim() || '(品種未設定)';
        const maker = String(plan.maker || '').trim();
        const spec = (maker ? maker + ' ' : '') + specBase;
        const key = [crop, variety, maker, spec].join('\t');
        if (!groups[key]) {
            groups[key] = { crop: crop, variety: variety, spec: spec, specCount: specCount, seeds: 0 };
        }
        groups[key].seeds += seeds;
    });
    return Object.keys(groups).map(k => {
        const g = groups[k];
        const packs = g.specCount > 0 ? Math.ceil(g.seeds / g.specCount) : 0;
        return {
            crop: g.crop,
            variety: g.variety,
            spec: g.spec,
            seedsLabel: g.seeds.toLocaleString('ja-JP') + '粒',
            packsLabel: g.specCount > 0
                ? (packs.toLocaleString('ja-JP') + '袋')
                : '規格未登録'
        };
    });
}

function showCpTagConfirmModal(year, crop, plans, planIds, planType, planName) {
    let modal = document.getElementById('cpTagConfirmModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'cpTagConfirmModal';
        modal.style.cssText = 'display:none; position:fixed; inset:0; z-index:12050; background:rgba(0,0,0,.6); align-items:center; justify-content:center; padding:14px; box-sizing:border-box;';
        modal.addEventListener('click', function (e) {
            if (e.target === modal) closeCpTagConfirmModal();
        });
        document.body.appendChild(modal);
    }

    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const typeLabel = String(planType || '').trim() || '';
    const planCropNames = (plans || []).map(p => String((p && p.crop) || '').trim())
        .filter((c, i, arr) => c && arr.indexOf(c) === i);
    const rows = (plans || []).map(plan => {
        const qty = Number(plan.trays) || 0;
        const unit = Number(plan.holes) === 1 ? '株' : '枚';
        return `
          <div style="display:grid; grid-template-columns:minmax(110px,auto) 1fr auto; gap:8px; align-items:center; padding:9px 8px; border-bottom:1px solid #e0e0e0;">
            <b style="color:#c2185b; font-size:14px;">${esc(plan.tag)}</b>
            <span style="min-width:0; word-break:break-word; font-size:13px;">${planCropNames.length > 1 ? esc(plan.crop) + ' ／ ' : ''}${esc(plan.variety)}<small style="display:block; color:#777; margin-top:2px;">${esc(plan.location || '拠点未設定')}</small></span>
            <span style="color:#777; font-size:11px; white-space:nowrap;">${qty.toLocaleString('ja-JP')}${unit}</span>
          </div>`;
    }).join('');
    const procureLines = buildCpProcurePreviewLines_(plans);
    const procureHtml = procureLines.length
        ? ('<div style="margin-bottom:12px; border:1px solid #ffe0b2; border-radius:7px; overflow:hidden; background:#fff8e1;">' +
            '<div style="padding:8px 10px; font-size:12px; font-weight:bold; color:#e65100;">📦 調達（播種の前）</div>' +
            procureLines.map(line => (
                '<div style="padding:7px 10px; border-top:1px solid #ffe0b2; font-size:12px; color:#5d4037; line-height:1.45;">' +
                '<b>' + esc(line.crop) + '</b> ／ ' + esc(line.variety) +
                '<div style="font-size:11px; color:#6d4c41; margin-top:2px;">規格 ' + esc(line.spec) +
                ' ／ 必要 ' + esc(line.seedsLabel) +
                ' → <b style="color:#e65100;">' + esc(line.packsLabel) + '</b></div>' +
                '</div>'
            )).join('') +
            '</div>')
        : '';

    const nameLabel = String(planName || '').trim();
    cpPendingTagExecution = {
        year: year,
        crop: crop,
        planType: typeLabel,
        planName: nameLabel,
        planIds: Array.isArray(planIds) ? planIds.slice() : []
    };
    modal.innerHTML = `
      <div style="width:min(94vw,520px); max-height:88vh; overflow:auto; background:#fff; border-radius:10px; padding:18px; box-sizing:border-box; box-shadow:0 8px 28px rgba(0,0,0,.3);">
        <h3 style="margin:0 0 5px; color:#2e7d32; font-size:18px;">🏷️ タグ割り当て確認</h3>
        <div style="font-size:12px; color:#666; margin-bottom:12px;">${esc(nameLabel || (year + '年 ' + crop + (typeLabel ? ' ' + typeLabel : '')))} ／ 定植が早い順、同じ場合は収穫が早い順に自動割り当て</div>
        <div style="border:1px solid #ddd; border-radius:7px; overflow:hidden; margin-bottom:14px;">
          ${rows}
        </div>
        ${procureHtml}
        <div style="font-size:11px; color:#795548; background:#fff8e1; border:1px solid #ffe082; border-radius:6px; padding:8px; margin-bottom:14px;">
          このタグで確定すると、今回の計画分の調達が作業予定へ入ります。調達を完了すると、その計画だけ播種へ進みます。あとから別の計画を実行すると、新しい調達になります。
        </div>
        <div style="display:flex; gap:10px;">
          <button type="button" onclick="closeCpTagConfirmModal()" style="flex:1; padding:11px; background:#fff; color:#555; border:1px solid #bbb; border-radius:6px; font-weight:bold; cursor:pointer;">戻る</button>
          <button type="button" id="cpConfirmExecuteBtn" onclick="confirmCpTagExecution()" style="flex:1.5; padding:11px; background:#4CAF50; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer;">このタグで実行</button>
        </div>
      </div>`;
    modal.style.display = 'flex';
}

let cpConfirmExecuteBusy = false;

async function confirmCpTagExecution() {
    if (cpConfirmExecuteBusy || !cpPendingTagExecution) return;
    cpConfirmExecuteBusy = true;
    const pending = cpPendingTagExecution;
    const btn = document.getElementById('cpConfirmExecuteBtn');
    if (btn) {
        btn.disabled = true;
        btn.style.pointerEvents = 'none';
        btn.textContent = '実行中...';
    }
    const tagModal = document.getElementById('cpTagConfirmModal');
    if (tagModal) tagModal.style.display = 'none';
    try {
        const ok = await runExecuteCultivationPlans(
            pending.year, pending.crop, pending.planIds, pending.planType, pending.planName
        );
        if (ok) {
            cpPendingTagExecution = null;
            cpCropHarvestSummaryCache = null;
            await showPlanListModal({ mode: 'manage' });
        } else if (btn) {
            if (tagModal) tagModal.style.display = 'flex';
            btn.disabled = false;
            btn.style.pointerEvents = '';
            btn.textContent = 'このタグで実行';
        }
    } finally {
        cpConfirmExecuteBusy = false;
    }
}

let cpExecutePreviewBusy = false;

function setCpPlanExecButtonsBusy_(busy, activeBtn) {
    const buttons = document.querySelectorAll('.cp-plan-exec-btn');
    buttons.forEach(btn => {
        const can = btn.getAttribute('data-can-exec') !== '0';
        if (busy) {
            btn.disabled = true;
            btn.style.pointerEvents = 'none';
            btn.style.cursor = 'not-allowed';
            if (btn === activeBtn) btn.textContent = '確認中...';
            else btn.style.opacity = '0.65';
            return;
        }
        btn.disabled = !can;
        btn.style.pointerEvents = '';
        btn.style.cursor = can ? 'pointer' : 'not-allowed';
        btn.style.opacity = '';
        btn.textContent = '▶️ 実行';
    });
}

async function executeSavedCultivationGroup(year, crop, planIds, planType, planName, evt) {
    if (cpExecutePreviewBusy) return;
    cpExecutePreviewBusy = true;
    const btn = (evt && evt.currentTarget)
        || (evt && evt.target && evt.target.closest && evt.target.closest('.cp-plan-exec-btn'))
        || null;
    setCpPlanExecButtonsBusy_(true, btn);
    try {
        const res = await callGAS('previewCultivationPlanTags', {
            year: year,
            crop: crop,
            planType: planType || '',
            planName: planName || '',
            planIds: planIds || []
        });
        if (!res || res.success === false) {
            alert((res && res.message) ? res.message : 'タグ割り当てを確認できませんでした');
            return;
        }
        showCpTagConfirmModal(
            year, crop, res.plans || [], planIds || [],
            planType || res.planType || '',
            planName || res.planName || ''
        );
    } catch (e) {
        alert('タグ割り当て確認エラー: ' + e.message);
    } finally {
        cpExecutePreviewBusy = false;
        setCpPlanExecButtonsBusy_(false);
    }
}

window.closeCpTagConfirmModal = closeCpTagConfirmModal;
window.confirmCpTagExecution = confirmCpTagExecution;

// ===== 栽培計画 編集履歴（元に戻す / 次へ） =====
const CP_EDIT_HISTORY_MAX = 40;
let cpEditHistory = [];
let cpEditHistoryIndex = -1;
let cpEditHistoryNavigating = false;
let cpEditHistoryDebounceTimer = null;

function captureCpEditSnapshot() {
    return {
        form: collectCpFormState(),
        plans: collectCurrentCpPlansFromDom(),
        semi: {
            steps: Object.assign({}, (typeof cpSemiAutoSteps !== 'undefined' ? cpSemiAutoSteps : {})),
            lastPaint: (typeof cpSemiAutoLastPaint !== 'undefined')
                ? JSON.parse(JSON.stringify(cpSemiAutoLastPaint || {}))
                : {},
            activePlanId: (typeof cpSemiAutoActivePlanId !== 'undefined') ? cpSemiAutoActivePlanId : null
        }
    };
}

function updateCpUndoRedoUI() {
    const undoBtn = document.getElementById('cpUndoBtn');
    const redoBtn = document.getElementById('cpRedoBtn');
    if (undoBtn) undoBtn.disabled = cpEditHistoryIndex <= 0;
    if (redoBtn) redoBtn.disabled = cpEditHistoryIndex < 0 || cpEditHistoryIndex >= cpEditHistory.length - 1;
}

function pushCpEditHistory() {
    if (cpEditHistoryNavigating) return;
    const modal = document.getElementById('cultivationPlanModal');
    if (modal && modal.style.display === 'none') return;
    let str;
    try {
        str = JSON.stringify(captureCpEditSnapshot());
    } catch (e) {
        return;
    }
    if (cpEditHistoryIndex >= 0 && cpEditHistory[cpEditHistoryIndex] === str) {
        updateCpUndoRedoUI();
        return;
    }
    if (cpEditHistoryIndex < cpEditHistory.length - 1) {
        cpEditHistory = cpEditHistory.slice(0, cpEditHistoryIndex + 1);
    }
    cpEditHistory.push(str);
    while (cpEditHistory.length > CP_EDIT_HISTORY_MAX) {
        cpEditHistory.shift();
    }
    cpEditHistoryIndex = cpEditHistory.length - 1;
    updateCpUndoRedoUI();
    if (typeof scheduleCpDraftAutosave_ === 'function') scheduleCpDraftAutosave_(1800);
}

function pushCpEditHistoryDebounced(delayMs) {
    if (cpEditHistoryNavigating) return;
    clearTimeout(cpEditHistoryDebounceTimer);
    cpEditHistoryDebounceTimer = setTimeout(() => {
        cpEditHistoryDebounceTimer = null;
        pushCpEditHistory();
    }, delayMs != null ? delayMs : 400);
}

function flushCpEditHistoryDebounce() {
    if (!cpEditHistoryDebounceTimer) return;
    clearTimeout(cpEditHistoryDebounceTimer);
    cpEditHistoryDebounceTimer = null;
    pushCpEditHistory();
}

/** 履歴を捨てて現在状態を起点にする（保存済み読込後など） */
function resetCpEditHistory() {
    clearTimeout(cpEditHistoryDebounceTimer);
    cpEditHistoryDebounceTimer = null;
    cpEditHistory = [];
    cpEditHistoryIndex = -1;
    pushCpEditHistory();
}

function applyCpEditorSnapshot(snap) {
    if (!snap) return;
    cpEditHistoryNavigating = true;
    try {
        const tbody = document.getElementById('cpTableBody');
        if (tbody) tbody.innerHTML = '';
        const leftBody = document.getElementById('cpLeftBody');
        if (leftBody) leftBody.innerHTML = '';
        cpPlans = [];
        cpSemiAutoSteps = {};
        cpSemiAutoLastPaint = {};
        cpSemiAutoActivePlanId = null;

        if (typeof applyCpFormState === 'function') applyCpFormState(snap.form || {});

        (snap.plans || []).forEach(raw => {
            let plan;
            try { plan = JSON.parse(JSON.stringify(raw)); } catch (e) { plan = Object.assign({}, raw); }
            if (!plan.id) plan.id = 'plan_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
            if (plan.yieldRate == null) plan.yieldRate = 0.9;
            if (plan.seedlingSuccess == null) plan.seedlingSuccess = 0.9;
            if (!plan.harvestRatios) plan.harvestRatios = [];
            if (!plan.fieldIds) plan.fieldIds = [];
            cpPlans.push(plan);
            renderCpPlanRow(plan);
        });

        cpPlans.forEach(plan => {
            if (typeof window.updateRowCalculations === 'function') window.updateRowCalculations(plan.id);
        });

        if (snap.semi) {
            cpSemiAutoSteps = Object.assign({}, snap.semi.steps || {});
            try {
                cpSemiAutoLastPaint = JSON.parse(JSON.stringify(snap.semi.lastPaint || {}));
            } catch (e) {
                cpSemiAutoLastPaint = {};
            }
            cpSemiAutoActivePlanId = snap.semi.activePlanId || null;
            if (typeof updateCpSemiAutoHint === 'function') updateCpSemiAutoHint();
        } else if (typeof syncCpSemiAutoStepsFromPlans === 'function') {
            syncCpSemiAutoStepsFromPlans();
        }

        if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
        if (typeof scheduleRefreshCpWorkSchedulePanel === 'function') scheduleRefreshCpWorkSchedulePanel();
        if (typeof ensureCpAddVarietyBtn === 'function') ensureCpAddVarietyBtn();
        if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
        if (window.PassionMapTempGuide) window.PassionMapTempGuide.refreshWarnings();
        setTimeout(() => { if (typeof syncAllRowHeights === 'function') syncAllRowHeights(); }, 50);
    } finally {
        cpEditHistoryNavigating = false;
        updateCpUndoRedoUI();
    }
}

function undoCpEdit() {
    flushCpEditHistoryDebounce();
    if (cpEditHistoryIndex <= 0) return;
    cpEditHistoryIndex--;
    try {
        applyCpEditorSnapshot(JSON.parse(cpEditHistory[cpEditHistoryIndex]));
    } catch (e) {
        console.warn('undoCpEdit', e);
    }
}

function redoCpEdit() {
    flushCpEditHistoryDebounce();
    if (cpEditHistoryIndex >= cpEditHistory.length - 1) return;
    cpEditHistoryIndex++;
    try {
        applyCpEditorSnapshot(JSON.parse(cpEditHistory[cpEditHistoryIndex]));
    } catch (e) {
        console.warn('redoCpEdit', e);
    }
}

window.pushCpEditHistory = pushCpEditHistory;
window.pushCpEditHistoryDebounced = pushCpEditHistoryDebounced;
window.resetCpEditHistory = resetCpEditHistory;
window.undoCpEdit = undoCpEdit;
window.redoCpEdit = redoCpEdit;
window.updateCpUndoRedoUI = updateCpUndoRedoUI;

if (!window._cpEditHistoryKeyBound) {
    window._cpEditHistoryKeyBound = true;
    document.addEventListener('keydown', function (e) {
        const modal = document.getElementById('cultivationPlanModal');
        if (!modal) return;
        const display = modal.style.display || '';
        if (!display || display === 'none') return;
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const key = e.key;
        if (key === 'z' || key === 'Z') {
            e.preventDefault();
            if (e.shiftKey) redoCpEdit();
            else undoCpEdit();
        } else if (key === 'y' || key === 'Y') {
            e.preventDefault();
            redoCpEdit();
        }
    });
}

function collectCurrentCpPlansFromDom() {
    const formLocation = (typeof getCpVal === 'function' ? getCpVal('cpLocation') : '') || '';
    return cpPlans.map(plan => {
        const tr = document.querySelector(`#cpTableBody tr[data-plan-id="${plan.id}"]`);
        let tasks = { sowing: [], planting: [], harvesting: [] };

        if (tr) {
            const cells = tr.querySelectorAll('td[data-task]');
            cells.forEach(cell => {
                const t = cell.dataset.task;
                if (t && tasks[t]) {
                    const m = parseInt(cell.dataset.month, 10);
                    const p = parseInt(cell.dataset.period, 10);
                    const mIdx = parseInt(cell.dataset.monthIndex, 10);

                    let taskData = { month: m, periodIndex: p, monthIndex: mIdx };
                    if (t === 'harvesting' && cell.dataset.amount) {
                        taskData.amount = parseInt(cell.dataset.amount, 10);
                    }
                    tasks[t].push(taskData);
                }
            });
        }

        // 1計画＝1拠点：フォームの拠点を全作型へ揃える
        if (formLocation) plan.location = formLocation;
        const varietySel = document.getElementById('varietySelect_' + plan.id);
        if (varietySel && varietySel.value && varietySel.value !== '__custom__') {
            plan.variety = String(varietySel.value || '').trim();
        }

        return Object.assign({}, plan, { tasks: tasks });
    });
}

function collectCpFormState() {
    return {
        year: getCpVal('cpYear'),
        planName: document.getElementById('cpPlanName') ? document.getElementById('cpPlanName').value : '',
        planType: getCpPlanType() || '本作',
        location: getCpVal('cpLocation'),
        crop: getCpVal('cpCrop'),
        primaryCrop: getCpPlanPrimaryCrop_(),
        crops: getCpPlanCropList_(),
        cropStates: snapshotCpNormalCropStates_(),
        climate: document.getElementById('cpClimate') ? document.getElementById('cpClimate').value : '',
        fieldCondition: getCpVal('cpFieldCondition') || '露地',
        holes: getCpVal('cpTrayHoles'),
        rows: getCpVal('cpRows'),
        pSpace: getCpVal('cpPlantSpacing'),
        rSpace: getCpVal('cpRidgeSpacing'),
        yieldPerPlant: getCpVal('cpYieldPerPlant'),
        itemsPerPack: getCpVal('cpItemsPerPack'),
        yieldRate: getCpVal('cpYieldRate'),
        seedlingSuccess: getCpVal('cpSeedlingSuccess'),
        variety: getCpVal('cpVariety')
    };
}

function formatCpDraftSavedAt(iso) {
    try {
        const d = new Date(iso);
        if (isNaN(d.getTime())) return '';
        return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch (e) {
        return '';
    }
}

function updateCpDraftStatusUI() {
    const statusEl = document.getElementById('cpDraftStatus');
    if (!statusEl) return;

    const sync = cpProductionSyncState || { status: 'idle' };
    statusEl.style.fontWeight = '';
    if (sync.status === 'saving') {
        statusEl.style.color = '#1565c0';
        statusEl.textContent = '保存中…';
        return;
    }
    if (sync.status === 'dirty') {
        statusEl.style.color = '#e65100';
        statusEl.textContent = '未保存の変更があります（「計画を保存」で保存）';
        return;
    }
    if (sync.status === 'saved' && sync.at) {
        const when = formatCpDraftSavedAt(sync.at);
        statusEl.style.color = '#2e7d32';
        statusEl.textContent = '保存済み' + (when ? '（' + when + '）' : '');
        return;
    }

    statusEl.style.color = '#607D8B';
    statusEl.textContent = '「計画を保存」を押すまで保存されません';
}

function cpDraftHasContent_(form, plans) {
    if (form && String(form.crop || '').trim()) return true;
    if (form && String(form.planName || '').trim()) return true;
    return (plans || []).some(p => {
        if (!p) return false;
        if (String(p.variety || '').trim()) return true;
        if ((Number(p.areaA) || 0) > 0 || (Number(p.trays) || 0) > 0) return true;
        const t = p.tasks || {};
        return ['sowing', 'planting', 'harvesting'].some(k => Array.isArray(t[k]) && t[k].length > 0);
    });
}

function isCpPlanModalOpen_() {
    const modal = document.getElementById('cultivationPlanModal');
    if (!modal) return false;
    const display = modal.style.display || '';
    return !!display && display !== 'none';
}

let cpDraftAutosaveTimer = null;
let cpDraftAutosavePaused = false;

function scheduleCpDraftAutosave_(delayMs) {
    // 自動保存は無効化: 明示的に「計画を保存」を押したときのみ保存する
    clearTimeout(cpDraftAutosaveTimer);
    cpDraftAutosaveTimer = null;
    if (cpDraftAutosavePaused) return;
    if (!isCpPlanModalOpen_()) return;
    if (cpEditHistoryNavigating || window.cpBulkPlanLoadInProgress) return;
    if (cpProductionSyncState && cpProductionSyncState.status !== 'saving') {
        cpProductionSyncState = { status: 'dirty', at: '', error: '' };
        updateCpDraftStatusUI();
    }
}

function flushCpDraftAutosave_(opts) {
    // 自動保存は無効化
    clearTimeout(cpDraftAutosaveTimer);
    cpDraftAutosaveTimer = null;
}

function cpHasExecutedPlans_(plans) {
    const list = plans || (typeof collectCurrentCpPlansFromDom === 'function'
        ? collectCurrentCpPlansFromDom()
        : (cpPlans || []));
    return (list || []).some(p => p && p.status === 'executed');
}

function runCpProductionAutosave_(opts) {
    // 自動保存は無効化（手動保存のみ）
    return;
}

function bindCpDraftAutosaveGuards_() {
    if (window._cpDraftAutosaveGuardsBound) return;
    window._cpDraftAutosaveGuardsBound = true;
    try { localStorage.removeItem('jmap_cp_plan_draft'); } catch (e) { }
    document.addEventListener('input', function (e) {
        const modal = document.getElementById('cultivationPlanModal');
        if (!modal || !isCpPlanModalOpen_()) return;
        if (!e.target || !modal.contains(e.target)) return;
        scheduleCpDraftAutosave_(0);
    }, true);
}
bindCpDraftAutosaveGuards_();

function applyCpFormState(form) {
    if (!form) return;
    const restoredPlanType = form.planType
        || (/\s+試作$/.test(String(form.planName || '')) ? '試作' : '本作');
    setCpPlanType(restoredPlanType, false);
    if (form.year != null && form.year !== '') setChoiceValue('cpYear', String(form.year), false);
    if (form.crop) {
        // 作物一覧と作物ごとの控えを先に戻し、以降の更新で上書きされないようにする
        cpNormalCrops = (Array.isArray(form.crops) && form.crops.length) ? form.crops.slice() : [String(form.crop)];
        cpNormalCropStates = JSON.parse(JSON.stringify(form.cropStates || {}));
        clearCpPendingVarieties_();
        window._cpPendingVarietyCrop = undefined;
        rememberCustomCrop(form.crop);
        setChoiceValue('cpCrop', form.crop, false);
    }
    if (form.location) {
        window._cpPresetLocation = form.location;
        setCpVal('cpLocation', form.location);
        onCpLocationChange();
    }
    if (form.crop) {
        updateVarietyList();
        if (typeof onCpCropChangedForCost === 'function') onCpCropChangedForCost();
    }
    if (form.climate != null) {
        const climates = getLocationClimates(form.location || getCpVal('cpLocation'));
        rebuildCpClimateOptions(climates, form.climate || '');
    }
    if (form.fieldCondition) setCpVal('cpFieldCondition', form.fieldCondition);
    if (form.holes !== undefined && form.holes !== '') setCpVal('cpTrayHoles', form.holes);
    if (form.rows !== undefined && form.rows !== '') setCpVal('cpRows', form.rows);
    if (form.pSpace !== undefined && form.pSpace !== '') setCpVal('cpPlantSpacing', form.pSpace);
    if (form.rSpace !== undefined && form.rSpace !== '') setCpVal('cpRidgeSpacing', form.rSpace);
    if (form.yieldPerPlant !== undefined && form.yieldPerPlant !== '') setCpVal('cpYieldPerPlant', form.yieldPerPlant);
    if (form.itemsPerPack !== undefined && form.itemsPerPack !== '') setCpVal('cpItemsPerPack', form.itemsPerPack);
    if (form.yieldRate !== undefined && form.yieldRate !== '') setCpVal('cpYieldRate', form.yieldRate);
    if (form.seedlingSuccess !== undefined && form.seedlingSuccess !== '') setCpVal('cpSeedlingSuccess', form.seedlingSuccess);
    if (form.variety) setCpVal('cpVariety', form.variety);
    setCpPlanName(form.planName || '', {
        loaded: !!form.planName,
        year: form.year,
        crop: form.primaryCrop || form.crop
    });
    applyCpPlanTypeToName();
    calcCp();
    checkCroptypeDB();
    refreshAllChoiceButtons();
}

window.cpHasExecutedPlans_ = cpHasExecutedPlans_;
window.runCpProductionAutosave_ = runCpProductionAutosave_;
// --- END NEW CULTIVATION PLAN JS ---

/** 圃場から起動したときの圃場紐づけ待ち */
window.cpPendingFieldAttach = null;

function setCpHeaderChip_(el, text, prefix) {
    if (!el) return;
    const v = String(text || '').trim();
    if (!v) {
        el.style.display = 'none';
        el.textContent = '';
        el.title = '';
        return;
    }
    const label = prefix ? (prefix + v) : v;
    el.style.display = 'inline-block';
    el.textContent = label;
    el.title = label;
}

/** ヘッダー右（初期設定の横）に基本設定の選択内容を表示 */
function refreshCpHeaderContextBar() {
    const location = typeof getCpVal === 'function' ? getCpVal('cpLocation') : '';
    const fieldCond = typeof getCpVal === 'function' ? getCpVal('cpFieldCondition') : '';
    const crop = getCpPlanCropList_().join('・');
    const year = typeof getCpVal === 'function' ? getCpVal('cpYear', true) : '';

    const fieldNames = [];
    const seen = {};
    const pushName = (n) => {
        const name = String(n || '').trim();
        if (!name || seen[name]) return;
        seen[name] = true;
        fieldNames.push(name);
    };

    if (window.cpPendingFieldAttach && window.cpPendingFieldAttach.label) {
        pushName(window.cpPendingFieldAttach.label);
    }
    (cpPlans || []).forEach(plan => {
        if (!plan || !Array.isArray(plan.fieldIds)) return;
        plan.fieldIds.forEach(id => {
            if (typeof window.resolveFieldSelectionInfo === 'function') {
                const info = window.resolveFieldSelectionInfo(id);
                if (info && info.name) pushName(info.name);
            } else {
                const p = window.loadedPolygons ? window.loadedPolygons[id] : null;
                if (p && p.name) pushName(p.name);
            }
        });
    });

    const climateSel = document.getElementById('cpClimate');
    let climate = typeof getCpVal === 'function' ? String(getCpVal('cpClimate') || '').trim() : '';
    if (!climate && climateSel && climateSel.selectedIndex >= 0) {
        const opt = climateSel.options[climateSel.selectedIndex];
        climate = opt ? String(opt.text || '').trim() : '';
    }
    if (!climate) climate = '全産地';

    setCpHeaderChip_(document.getElementById('cpHeaderCtxLocation'), location, '📍 ');
    setCpHeaderChip_(document.getElementById('cpHeaderCtxClimate'), climate, '');
    setCpHeaderChip_(document.getElementById('cpHeaderCtxFieldCond'), fieldCond, '');
    setCpHeaderChip_(document.getElementById('cpHeaderCtxCrop'), crop, '');
    setCpHeaderChip_(document.getElementById('cpHeaderCtxYear'), year ? (year + '年') : '', '');
    setCpHeaderChip_(
        document.getElementById('cpHeaderCtxField'),
        fieldNames.length ? fieldNames.join('・') : '',
        '🗺 '
    );
}
window.refreshCpHeaderContextBar = refreshCpHeaderContextBar;

function updateCpFieldAttachBanner() {
    const banner = document.getElementById('cpFieldAttachBanner');
    const textEl = document.getElementById('cpFieldAttachBannerText');
    if (!banner) return;
    const att = window.cpPendingFieldAttach;
    if (!att) {
        banner.style.display = 'none';
        if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
        return;
    }
    banner.style.display = 'flex';
    if (textEl) {
        const baseText = `📍 「${att.label || '圃場'}」を紐づけ予定（面積 ${att.areaA || '-'}a）。作型を追加すると反映されます。`;
        let alertBadge = '';
        if (window.PassionMapAlerts && Array.isArray(att.fieldIds) && att.fieldIds.length) {
            const firstFid = String(att.fieldIds[0]).split('#')[0];
            alertBadge = window.PassionMapAlerts.buildFieldBadgeHtml(firstFid, att.label || '');
        }
        textEl.innerHTML = escapeCpHtmlAttr(baseText) + alertBadge;
    }
    if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
}

window.clearCpPendingFieldAttach = function () {
    window.cpPendingFieldAttach = null;
    updateCpFieldAttachBanner();
};

window.setCpPendingFieldAttach = function (attach) {
    window.cpPendingFieldAttach = attach || null;
    updateCpFieldAttachBanner();
};

function applyCpPendingFieldAttach(plan) {
    const att = window.cpPendingFieldAttach;
    if (!att || !plan) return false;
    plan.fieldIds = Array.isArray(att.fieldIds) ? att.fieldIds.slice() : [];
    if (att.areaA != null && att.areaA !== '') {
        plan.areaA = parseFloat(att.areaA) || plan.areaA;
    }
    window.cpPendingFieldAttach = null;
    updateCpFieldAttachBanner();
    return true;
}

function hasActiveCpPlanInput_() {
    const hasVarieties = Array.isArray(cpPlans) && cpPlans.some(p => p && String(p.variety || '').trim());
    if (hasVarieties) return true;
    const loc = String(getCpVal('cpLocation') || '').trim();
    const crop = String(getCpVal('cpCrop') || '').trim();
    return !!(loc || crop);
}

function showCpLeaveWarningModal_(options) {
    const opts = options || {};
    const onProceed = typeof opts.onProceed === 'function' ? opts.onProceed : function () {};
    const existing = document.getElementById('cpLeaveWarningModal');
    if (existing) existing.remove();

    const hasVarieties = Array.isArray(cpPlans) && cpPlans.some(p => p && String(p.variety || '').trim());
    const canSave = hasVarieties && !!(String(getCpVal('cpLocation') || '').trim() && getCpPlanPrimaryCrop_());

    const overlay = document.createElement('div');
    overlay.id = 'cpLeaveWarningModal';
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.62); z-index:13000; display:flex; align-items:center; justify-content:center; padding:16px; box-sizing:border-box; font-family:sans-serif;';

    overlay.innerHTML = `
      <div style="background:#fff; border-radius:12px; width:100%; max-width:420px; padding:20px; box-shadow:0 10px 30px rgba(0,0,0,0.35); box-sizing:border-box;">
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:10px; padding-bottom:10px; border-bottom:1px solid #ECEFF1;">
          <span style="font-size:20px; line-height:1;">⚠️</span>
          <h3 style="margin:0; font-size:16px; font-weight:bold; color:#D84315;">他の画面へ移動しますか？</h3>
        </div>
        <div style="font-size:13px; color:#37474F; line-height:1.6; margin-bottom:16px;">
          ${opts.message || '現在、栽培計画を作成・編集中です。<br>「計画を保存」を押さずに移動すると、変更内容は保存されません。'}
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${canSave ? `<button type="button" id="cpLeaveWarnSaveBtn" style="width:100%; padding:10px 14px; background:#FF9800; color:#fff; border:none; border-radius:6px; font-size:13px; font-weight:bold; cursor:pointer; box-shadow:0 2px 5px rgba(255,152,0,0.3);">💾 計画を保存して移動する</button>` : ''}
          <button type="button" id="cpLeaveWarnProceedBtn" style="width:100%; padding:9px 14px; background:#ECEFF1; color:#37474F; border:1px solid #CFD8DC; border-radius:6px; font-size:13px; font-weight:bold; cursor:pointer;">保存せずに移動する</button>
          <button type="button" id="cpLeaveWarnCancelBtn" style="width:100%; padding:10px 14px; background:#2E7D32; color:#fff; border:none; border-radius:6px; font-size:13px; font-weight:bold; cursor:pointer;">編集を続ける（移動しない）</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const cancelBtn = document.getElementById('cpLeaveWarnCancelBtn');
    const proceedBtn = document.getElementById('cpLeaveWarnProceedBtn');
    const saveBtn = document.getElementById('cpLeaveWarnSaveBtn');

    if (cancelBtn) {
        cancelBtn.onclick = function () {
            overlay.remove();
        };
    }
    if (proceedBtn) {
        proceedBtn.onclick = function () {
            overlay.remove();
            onProceed();
        };
    }
    if (saveBtn) {
        saveBtn.onclick = async function () {
            saveBtn.disabled = true;
            saveBtn.textContent = '保存中...';
            const ok = await saveCultivationPlan({ keepOpen: true });
            overlay.remove();
            if (ok) onProceed();
        };
    }
}

window.closeCultivationPlanModal = function (options) {
    const opts = options || {};
    const doClose_ = function () {
        // 自動保存は無効化（明示的に保存ボタンを押したときのみ保存）
        const modal = document.getElementById('cultivationPlanModal');
        if (modal) modal.style.display = 'none';
        window.cpPendingFieldAttach = null;
        updateCpFieldAttachBanner();
    };
    if (opts.force === true) {
        doClose_();
        return;
    }
    showCpLeaveWarningModal_({
        onProceed: doClose_
    });
};

if (!window._cpModalPopstateBound) {
    window._cpModalPopstateBound = true;
    window.addEventListener('popstate', function () {
        if (!isCpPlanModalOpen_()) return;
        try {
            history.pushState({ cpModalGuard: true }, '');
        } catch (e) {}
        if (!document.getElementById('cpLeaveWarningModal')) {
            window.closeCultivationPlanModal();
        }
    });
}

/**
 * options:
 *  - location: 拠点をセット
 *  - fieldCondition: 圃場条件
 *  - fieldAttach: { fieldIds, areaA, label }
 */
function openCultivationPlanModal(options) {
    const opts = options || {};

    // モード未指定の場合はモード選択モーダル（シンプルモード／通常モード）を表示
    if (!opts.skipModeChoice && !opts.mode && !opts.skipMasterFetch) {
        if (typeof openCpModeSelectModal === 'function') {
            openCpModeSelectModal(opts);
            return;
        }
    }

    const modal = document.getElementById('cultivationPlanModal');
    if (!modal) {
        alert('栽培計画画面の読み込み中です。数秒待ってから再度お試しください。');
        return;
    }
    modal.style.display = 'flex';
    try {
        if (!history.state || !history.state.cpModalGuard) {
            history.pushState({ cpModalGuard: true }, '');
        }
    } catch (e) {}
    if (typeof initCpStepsAccordion === 'function') initCpStepsAccordion();
    if (typeof initCpAdvancedSettings_ === 'function') initCpAdvancedSettings_();
    if (typeof initCpExternalSheetUrl_ === 'function') initCpExternalSheetUrl_();
    if (typeof refreshCpStepNextButtons === 'function') refreshCpStepNextButtons();
    renderCultivationPlanTable();
    populateDefaultCpSelects();

    // 既存の行をクリア
    const tbody = document.getElementById('cpTableBody');
    if (tbody) tbody.innerHTML = '';
    const leftBody = document.getElementById('cpLeftBody');
    if (leftBody) leftBody.innerHTML = '';
    cpPlans = [];
    // 前の計画の作物・パラメーターを引き継がない
    resetCpNormalCrops_([]);
    CP_PARAM_SYNC_SELECT_IDS.forEach(id => setCpVal(id, ''));
    window._cpPresetLocation = getCpVal('cpLocation');
    syncCpNormalCropFromSelect_();
    if (typeof ensureCpAddVarietyBtn === 'function') ensureCpAddVarietyBtn();
    if (typeof setCpInitialSettingsOpen === 'function') {
        if (opts.mode === 'simple') {
            setCpInitialSettingsOpen(true, { keepPanels: true });
            openCpStep('simple');
        } else {
            setCpInitialSettingsOpen(true, { openDefaultStep: true });
        }
    }
    cpSemiAutoSteps = {};
    cpSemiAutoLastPaint = {};
    cpSemiAutoActivePlanId = null;
    cpLoadedPlanKey = null;
    cpPlanNameManuallyEdited = false;
    cpProductionSyncState = { status: 'idle', at: '', error: '' };
    cpLastProductionSig = '';
    cpProductionAutosaveDirty = false;
    setCpPlanType('本作', false);
    updateCpDefaultPlanName();
    updateCpSaveButtonLabel();
    if (typeof resetCpEditHistory === 'function') resetCpEditHistory();

    // デフォルトを半自動に合わせ、ヒント表示を更新
    const semiRadio = document.querySelector('input[name="cpTool"][value="semiauto"]');
    if (semiRadio) semiRadio.checked = true;
    updateCpSemiAutoHint();
    refreshAllChoiceButtons();
    updateCpDraftStatusUI();
    if (typeof updateCpUndoRedoUI === 'function') updateCpUndoRedoUI();

    if (opts.fieldAttach) {
        window.setCpPendingFieldAttach(opts.fieldAttach);
    } else if (!opts.keepFieldAttach) {
        window.cpPendingFieldAttach = null;
        updateCpFieldAttachBanner();
    } else {
        updateCpFieldAttachBanner();
    }

    const applyOpenedPlanUi_ = () => {
        if (opts.location) {
            setChoiceValue('cpLocation', opts.location, true);
        }
        if (opts.fieldCondition) {
            const cond = String(opts.fieldCondition);
            if (cond.indexOf('ハウス') >= 0) setChoiceValue('cpFieldCondition', 'ハウス', false);
            else if (cond.indexOf('露地') >= 0) setChoiceValue('cpFieldCondition', '露地', false);
        }
        calcCp();
        refreshAllChoiceButtons();
        updateCpFieldAttachBanner();
        if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
        if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
        if (typeof onCpCropChangedForCost === 'function') onCpCropChangedForCost();
        if (typeof scheduleRefreshCpWorkSchedulePanel === 'function') scheduleRefreshCpWorkSchedulePanel();

        // 指定モードに応じたステップを開く
        if (opts.mode === 'simple') {
            openCpStep('simple');
        } else if (opts.mode === 'normal') {
            openCpStep(1);
        }
    };
    if (opts.mode === 'simple') {
        // シンプルモードは通信を待たずにキャッシュ・内蔵ライブラリから即座に起動
        applyCachedCultivationMasterIfAny_();
        applyOpenedPlanUi_();
        cpDraftAutosavePaused = false;
        if (!opts.skipMasterFetch && typeof fetchCultivationMaster === 'function') {
            fetchCultivationMaster().then(() => {
                if (typeof buildCpSimpleCropSelect_ === 'function') buildCpSimpleCropSelect_();
            }).catch(() => {});
        }
    } else if (opts.skipMasterFetch) {
        applyCachedCultivationMasterIfAny_();
        applyOpenedPlanUi_();
        cpDraftAutosavePaused = false;
    } else {
        fetchCultivationMaster().then(applyOpenedPlanUi_).finally(() => {
            cpDraftAutosavePaused = false;
        });
    }

    // 左右パネルの縦スクロール同期（二重登録を避ける共通関数）
    setupCpPlanPanelScrollSync();
    ensureCpRightScrollSpacer_();
    if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
}

/** 圃場（または畝）を起点に栽培計画を開く（畝CAD設定の畝連動対応） */
window.openCultivationPlanFromField = function (p, attachOpts) {
    if (!p || p.isMarker) {
        if (typeof customAlert === 'function') customAlert('圃場を選択してください。');
        else alert('圃場を選択してください。');
        return;
    }
    const attach = attachOpts || {};

    // 既に具体的なfieldIds (畝ID #une# 含む) やオプションが指定されている場合
    if (attach.fieldIds && attach.fieldIds.length > 0 && (attach.fieldIds[0].includes('#une#') || attach.skipRidgeChoice)) {
        proceedOpen(attach.fieldIds, attach.areaA, attach.label);
        return;
    }

    // 畝CADの畝設定（uneSimData / getCadRidgeShapes）が存在するかチェック
    let ridges = [];
    if (typeof getCadRidgeShapes === 'function') {
        ridges = getCadRidgeShapes(p);
    } else if (p.uneSimData) {
        try {
            const rawData = (typeof p.uneSimData === 'string') ? JSON.parse(p.uneSimData) : p.uneSimData;
            if (rawData && Array.isArray(rawData.unePolygons)) {
                ridges = rawData.unePolygons;
            }
        } catch (e) { }
    }

    // CAD畝が存在し、かつ明示的にスキップされていない場合は選択肢ダイアログを表示
    if (ridges.length > 0 && !attach.skipRidgeChoice) {
        showRidgeSelectionModalForCultivation(p, ridges);
        return;
    }

    // 畝なし、または全体選択の場合
    let areaA = attach.areaA;
    if (areaA == null || areaA === '') {
        areaA = parseFloat(p.area);
        if (!areaA && typeof computeCoordsAreaAres === 'function') {
            areaA = computeCoordsAreaAres(p.coords);
        }
        areaA = areaA || 0;
    }
    proceedOpen([p.id], areaA, attach.label || p.name || '圃場');

    function proceedOpen(fIds, aA, lbl) {
        openCultivationPlanModal({
            location: p.location || '',
            fieldCondition: p.condition || '',
            fieldAttach: {
                fieldIds: fIds,
                areaA: aA,
                label: lbl
            }
        });
    }
};

/** 畝CAD畝が存在する圃場で、計画を作成する対象畝を選択するモーダル */
function showRidgeSelectionModalForCultivation(p, ridges) {
    const existing = document.getElementById('ridgeCultModal');
    if (existing) existing.remove();

    const totalAreaA = parseFloat(p.area) || (typeof computeCoordsAreaAres === 'function' ? computeCoordsAreaAres(p.coords) : 0) || 0;

    const modal = document.createElement('div');
    modal.id = 'ridgeCultModal';
    modal.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.6); z-index:99999; display:flex; justify-content:center; align-items:center; padding:15px; box-sizing:border-box; font-family:sans-serif;';

    let ridgeButtonsHtml = ridges.map((r, idx) => {
        const uLabel = (r.une && r.une.customLabel) ? r.une.customLabel : ((r.une && r.une.group) ? `${r.une.group}-${idx + 1}` : `畝${idx + 1}`);
        const selId = `${p.id}#une#${r.index != null ? r.index : idx}`;

        let ridgeArea = 0;
        if (r.coords && typeof computeCoordsAreaAres === 'function') {
            ridgeArea = computeCoordsAreaAres(r.coords);
        }
        if (!ridgeArea && totalAreaA > 0) {
            ridgeArea = Math.round((totalAreaA / ridges.length) * 10) / 10;
        }

        return `
          <button type="button" class="ridge-select-btn" data-sel-id="${selId}" data-area="${ridgeArea}" data-label="${p.name} (${uLabel})"
            style="background:#ffffff; border:1.5px solid #8BC34A; border-radius:8px; padding:10px 12px; font-weight:bold; font-size:13px; color:#2E7D32; cursor:pointer; text-align:left; display:flex; justify-content:space-between; align-items:center; box-shadow:0 2px 4px rgba(0,0,0,0.08);">
            <span>🚜 ${uLabel}</span>
            <span style="font-size:11px; background:#e8f5e9; color:#1b5e20; padding:2px 6px; border-radius:4px;">${ridgeArea > 0 ? ridgeArea + 'a' : '面積指定なし'}</span>
          </button>`;
    }).join('');

    modal.innerHTML = `
      <div style="background:#fff; border-radius:12px; width:100%; max-width:400px; padding:18px; box-shadow:0 8px 24px rgba(0,0,0,0.3); max-height:85vh; display:flex; flex-direction:column; box-sizing:border-box;">
        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #eee; padding-bottom:10px; margin-bottom:12px;">
          <h3 style="margin:0; font-size:16px; color:#1B5E20; font-weight:bold; display:flex; align-items:center; gap:6px;">🌱 栽培計画の対象を選択</h3>
          <button type="button" id="closeRidgeCultModal" style="background:none; border:none; font-size:20px; color:#888; cursor:pointer; font-weight:bold; padding:0; line-height:1;">×</button>
        </div>
        <div style="font-size:12px; color:#555; margin-bottom:12px;">【${escapeCpHtmlAttr(p.name)}】には畝CADの畝設定が登録されています。計画を作成する対象を選択してください。</div>
        
        <div style="overflow-y:auto; flex:1; display:flex; flex-direction:column; gap:8px; padding-right:2px; margin-bottom:12px;">
          <button type="button" id="btnSelectAllField" style="background:linear-gradient(135deg, #4CAF50, #2E7D32); color:#fff; border:none; border-radius:8px; padding:12px; font-weight:bold; font-size:14px; cursor:pointer; text-align:center; box-shadow:0 3px 6px rgba(46,125,50,0.25);">
            🌾 圃場全体で計画を作成 (全${ridges.length}畝 / ${totalAreaA}a)
          </button>
          
          <div style="font-size:11px; font-weight:bold; color:#777; margin-top:6px;">または対象の畝を個別選択:</div>
          ${ridgeButtonsHtml}
        </div>
        
        <button type="button" id="btnCancelRidgeCult" style="background:#f5f5f5; border:1px solid #ccc; color:#666; border-radius:6px; padding:8px; font-weight:bold; font-size:12px; cursor:pointer;">キャンセル</button>
      </div>
    `;

    document.body.appendChild(modal);

    document.getElementById('closeRidgeCultModal').onclick = () => modal.remove();
    document.getElementById('btnCancelRidgeCult').onclick = () => modal.remove();

    document.getElementById('btnSelectAllField').onclick = () => {
        modal.remove();
        openCultivationPlanFromField(p, { skipRidgeChoice: true, fieldIds: [p.id], areaA: totalAreaA, label: p.name });
    };

    modal.querySelectorAll('.ridge-select-btn').forEach(btn => {
        btn.onclick = () => {
            const selId = btn.dataset.selId;
            const area = parseFloat(btn.dataset.area) || 0;
            const label = btn.dataset.label;
            modal.remove();
            openCultivationPlanFromField(p, { skipRidgeChoice: true, fieldIds: [selId], areaA: area, label: label });
        };
    });
}

// --- VARIETY REGISTRATION ---

function loadCultivationPreset(presetKey) {
    const btnDel = document.getElementById('btnDeletePreset');
    const btnRen = document.getElementById('btnRenamePreset');
    if (!presetKey) {
        const fileArea = document.getElementById('varietyFileLinkArea');
        if (fileArea) fileArea.innerHTML = '';
        if (btnDel) btnDel.style.display = 'none';
        if (btnRen) btnRen.style.display = 'none';
        return;
    }
    const crop = getCpVal('cpCrop');
    if (!cpMasterData || !cpMasterData.presets || !cpMasterData.presets[crop]) {
        if (btnDel) btnDel.style.display = 'none';
        if (btnRen) btnRen.style.display = 'none';
        return;
    }

    const decoded = decodePresetKey(presetKey);
    const curLoc = getCpVal('cpLocation');
    let p = null;

    if (decoded.scope === 'common') {
        p = findCultivationPreset(crop, '', decoded.name);
    } else if (decoded.scope === 'location') {
        p = findCultivationPreset(crop, decoded.location, decoded.name);
    } else {
        // 旧形式（名前のみ）: 拠点一致 → 共通 の順
        p = findCultivationPreset(crop, curLoc, decoded.name)
            || findCultivationPreset(crop, '', decoded.name);
    }

    if (p) {
        setCpVal('cpTrayHoles', p.holes);
        setCpVal('cpRows', p.rows);
        setCpVal('cpPlantSpacing', p.pSpace);
        setCpVal('cpRidgeSpacing', p.rSpace);
        setCpVal('cpYieldPerPlant', p.yieldPerSeedling);
        setCpVal('cpItemsPerPack', p.itemsPerPack);
        calcCp();

        const fileArea = document.getElementById('varietyFileLinkArea');
        if (fileArea) {
            if (p.fileUrl) {
                let urls = p.fileUrl.split(',');
                fileArea.innerHTML = urls.map((u, i) => `<a href="${u.trim()}" target="_blank" style="color: #E91E63; text-decoration: none; font-weight: bold; margin-right: 4px;">📄 資料${urls.length > 1 ? i + 1 : ''}を確認</a>`).join('');
            } else {
                fileArea.innerHTML = '';
            }
        }
        if (btnDel) btnDel.style.display = 'inline-block';
        if (btnRen) btnRen.style.display = 'inline-block';
    } else {
        if (btnDel) btnDel.style.display = 'none';
        if (btnRen) btnRen.style.display = 'none';
    }
}

function openVarietyRegistrationModal() {
    const crop = getCpVal('cpCrop');
    if (!crop) {
        alert("作物を選択してください。");
        return;
    }

    const variety = getCpVal('cpVariety');

    document.getElementById('vrCrop').value = crop;
    document.getElementById('vrVariety').value = variety || '';

    // 現在のUIパラメータをプレビュー
    const params = [
        `穴数: ${getCpVal('cpTrayHoles', true) || '-'}`,
        `条数: ${getCpVal('cpRows', true) || '-'}`,
        `株間: ${getCpVal('cpPlantSpacing', true) || '-'}`,
        `畝間: ${getCpVal('cpRidgeSpacing', true) || '-'}`,
        `歩留り: ${getCpVal('cpYieldRate', true) || '-'}%`,
        `1苗収量: ${getCpVal('cpYieldPerPlant', true) || '-'}`,
        `1P入り数: ${getCpVal('cpItemsPerPack', true) || '-'}`
    ];
    document.getElementById('vrParamsPreview').innerText = params.join(' / ');

    document.getElementById('vrFile').value = '';
    document.getElementById('varietyRegistrationModal').style.display = 'flex';
}

function closeVarietyRegistrationModal() {
    document.getElementById('varietyRegistrationModal').style.display = 'none';
}

async function saveVarietyData() {
    const crop = document.getElementById('vrCrop').value;
    const variety = document.getElementById('vrVariety').value;

    if (!variety) {
        alert("品種名(設定名)を入力してください。");
        return;
    }

    const fileInput = document.getElementById('vrFile');
    const file = fileInput.files[0];

    const btn = document.getElementById('btnSaveVarietyModal');
    const originalText = btn ? btn.innerHTML : '保存する';
    if (btn) {
        btn.innerHTML = '保存中...';
        btn.disabled = true;
    }

    const params = {
        location: getCpVal('cpLocation') || '',
        crop: crop,
        name: variety,
        holes: getCpVal('cpTrayHoles', true) || '',
        rows: getCpVal('cpRows', true) || '',
        pSpace: getCpVal('cpPlantSpacing', true) || '',
        rSpace: getCpVal('cpRidgeSpacing', true) || '',
        yieldPerSeedling: getCpVal('cpYieldPerPlant', true) || '',
        itemsPerPack: getCpVal('cpItemsPerPack', true) || ''
    };

    try {
        if (file) {
            // Read file as Base64
            const reader = new FileReader();
            reader.onload = async function (e) {
                params.fileData = e.target.result;
                params.fileName = file.name;
                params.fileType = file.type;
                await sendVarietyToGAS(params, btn, originalText);
            };
            reader.readAsDataURL(file);
        } else {
            await sendVarietyToGAS(params, btn, originalText);
        }
    } catch (e) {
        alert("エラー: " + e.message);
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
}

async function sendVarietyToGAS(params, btn, originalText) {
    try {
        const res = await callGAS('saveVarietyWithFile', params);
        alert(res.message);

        // Reload master data to get the new preset & url
        cpMasterData = await callGAS('getCultivationMaster');
        localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));

        // Update the select box
        populateDefaultCpSelects();

        closeVarietyRegistrationModal();
    } catch (e) {
        alert("保存エラー: " + e.message);
    } finally {
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
}

/** 品種カードがあるときは初期設定を閉じて、ペイント領域を広くする */
function syncCpInitialSettingsForExistingCards_() {
    if (typeof setCpInitialSettingsOpen !== 'function') return;
    if (Array.isArray(cpPlans) && cpPlans.length > 0) {
        setCpInitialSettingsOpen(false);
    }
}

/** 初期設定（ステップ1〜3画面）とカレンダー画面の段階的切り替え */
function setCpInitialSettingsOpen(open, options) {
    const opts = options || {};
    const row = document.getElementById('cpStepsRow');
    const calStage = document.getElementById('cpCalendarStage');
    const btn = document.getElementById('cpInitialSettingsBtn');
    const labelEl = document.getElementById('cpInitialSettingsBtnLabel');
    const chevEl = document.getElementById('cpInitialSettingsBtnChevron');
    const willOpen = !!open;
    if (row) row.classList.toggle('is-collapsed', !willOpen);
    if (calStage) calStage.classList.toggle('is-hidden', willOpen);
    if (btn) {
        btn.classList.toggle('is-open', willOpen);
        btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    }
    if (labelEl) {
        labelEl.textContent = willOpen ? '📅 カレンダー画面へ' : '⚙ 初期設定に戻る';
    }
    if (chevEl) {
        chevEl.textContent = willOpen ? '▸' : '◂';
    }
    if (!willOpen) {
        // カレンダー画面へ遷移時はパネルを閉じ、カレンダーの高さ・スクロールを再計測
        if (opts.keepPanels !== true) {
            openCpStep(0, { skipExpand: true });
        }
        setTimeout(() => {
            if (typeof syncLeftHeaderHeight === 'function') syncLeftHeaderHeight();
            if (typeof syncAllRowHeights === 'function') syncAllRowHeights();
            if (typeof ensureCpRightScrollSpacer_ === 'function') ensureCpRightScrollSpacer_();
            if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
            if (window.PassionMapTempGuide) window.PassionMapTempGuide.onCalendarShown();
        }, 30);
    } else if (opts.openStep != null) {
        openCpStep(opts.openStep, { skipExpand: true });
    } else if (opts.openDefaultStep) {
        // 展開時に開いているパネルがなければ前回のモード（クイックモードならsimple、通常ならステップ1）を開く
        let anyOpen = false;
        const sp = document.getElementById('cpStepSimple');
        if (sp && sp.classList.contains('is-open')) {
            anyOpen = true;
        }
        for (let i = 1; i <= 3; i++) {
            const p = document.getElementById('cpStep' + i);
            if (p && p.classList.contains('is-open')) { anyOpen = true; break; }
        }
        if (!anyOpen) {
            if (window._cpLastActiveMode === 'simple') {
                openCpStep('simple', { skipExpand: true });
            } else {
                openCpStep(1, { skipExpand: true });
            }
        }
    }
}
window.setCpInitialSettingsOpen = setCpInitialSettingsOpen;

function toggleCpInitialSettings() {
    const row = document.getElementById('cpStepsRow');
    const isCollapsed = !row || row.classList.contains('is-collapsed');
    setCpInitialSettingsOpen(isCollapsed, { openDefaultStep: true });
}
window.toggleCpInitialSettings = toggleCpInitialSettings;

const CP_ADVANCED_SETTINGS_KEY = 'cpAdvancedSettingsOpen';

function setCpAdvancedSettingsOpen(open) {
    const wrap = document.getElementById('cpAdvancedSettings');
    const body = document.getElementById('cpAdvancedBody');
    const btn = document.getElementById('cpAdvancedToggle');
    const willOpen = !!open;
    if (wrap) wrap.classList.toggle('is-open', willOpen);
    if (body) body.hidden = !willOpen;
    if (btn) btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    try { localStorage.setItem(CP_ADVANCED_SETTINGS_KEY, willOpen ? '1' : '0'); } catch (e) { }
}

function toggleCpAdvancedSettings() {
    const wrap = document.getElementById('cpAdvancedSettings');
    const isOpen = !!(wrap && wrap.classList.contains('is-open'));
    setCpAdvancedSettingsOpen(!isOpen);
}
window.toggleCpAdvancedSettings = toggleCpAdvancedSettings;

function initCpAdvancedSettings_() {
    let saved = false;
    try { saved = localStorage.getItem(CP_ADVANCED_SETTINGS_KEY) === '1'; } catch (e) { }
    setCpAdvancedSettingsOpen(saved);
}

/** ステップを開く（0で全閉じ、'simple'でシンプルモード）。同じタブ再クリックで閉じる */
function openCpStep(step, options) {
    const opts = options || {};
    const isSimple = (step === 'simple');
    const n = isSimple ? 'simple' : (Number(step) || 0);
    const panelsWrap = document.getElementById('cpStepPanels');
    let anyOpen = false;

    if (isSimple) {
        window._cpLastActiveMode = 'simple';
    } else if (typeof n === 'number' && n > 0) {
        window._cpLastActiveMode = 'normal';
    }

    // クイックモード時は STEP 1〜3 タブバー（.cp-step-tabs）を非表示にする
    const stepsRow = document.getElementById('cpStepsRow');
    if (stepsRow) {
        const hideStepTabs = isSimple || (n === 0 && window._cpLastActiveMode === 'simple');
        stepsRow.classList.toggle('is-simple-mode', hideStepTabs);
        const tabsBar = stepsRow.querySelector('.cp-step-tabs');
        if (tabsBar) {
            tabsBar.style.display = hideStepTabs ? 'none' : '';
        }
    }

    // ステップを開くときは初期設定バーを自動展開
    if ((isSimple || (typeof n === 'number' && n > 0)) && !opts.skipExpand) {
        setCpInitialSettingsOpen(true, { keepPanels: true });
    }
    // 全閉じのときは初期設定バーも格納（明示指定時のみ）
    if (!isSimple && n === 0 && opts.collapseBar) {
        setCpInitialSettingsOpen(false, { keepPanels: true });
    }

    // シンプルモードパネルとタブの切り替え
    const simplePanel = document.getElementById('cpStepSimple');
    const simpleTab = document.getElementById('cpStepTabSimple');
    if (simplePanel) {
        simplePanel.classList.toggle('is-open', isSimple);
        simplePanel.hidden = !isSimple;
        if (isSimple) simplePanel.style.display = 'flex';
        else simplePanel.style.display = 'none';
    }
    if (simpleTab) {
        simpleTab.classList.toggle('is-active', isSimple);
        simpleTab.setAttribute('aria-selected', isSimple ? 'true' : 'false');
    }
    if (isSimple) {
        anyOpen = true;
        try {
            if (typeof initCpSimpleMode === 'function') initCpSimpleMode();
        } catch (e) {
            console.error('initCpSimpleMode error:', e);
        }
    }

    // 通常ステップ1〜3の切り替え
    for (let i = 1; i <= 3; i++) {
        const panel = document.getElementById('cpStep' + i);
        const tab = document.getElementById('cpStepTab' + i);
        const on = !isSimple && (i === n);
        if (on) anyOpen = true;
        if (panel) {
            panel.classList.toggle('is-open', on);
            panel.hidden = !on;
            panel.open = on; // 旧details互換
            if (on) panel.style.display = 'flex';
            else panel.style.display = 'none';
        }
        if (tab) {
            tab.classList.toggle('is-active', on);
            tab.setAttribute('aria-selected', on ? 'true' : 'false');
        }
    }
    if (panelsWrap) panelsWrap.classList.toggle('has-open', anyOpen);

    if (anyOpen) {
        const targetPanel = isSimple ? simplePanel : document.getElementById('cpStep' + n);
        if (targetPanel) {
            setTimeout(() => {
                targetPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }, 40);
        }
    }
    if (typeof refreshCpStepNextButtons === 'function') refreshCpStepNextButtons();
    if (!isSimple && n === 2 && window.PassionMapSolarSpacing) {
        window.PassionMapSolarSpacing.onStep2Open();
    }
}
window.openCpStep = openCpStep;

function getCpStep1Missing_() {
    const missing = [];
    if (!String(getCpVal('cpYear') || '').trim()) missing.push('年度');
    if (!String(getCpVal('cpLocation') || '').trim()) missing.push('拠点');
    if (!String(getCpVal('cpCrop') || '').trim()) missing.push('作物');
    return missing;
}

function getCpStep2Missing_() {
    const missing = [];
    const fields = [
        ['cpTrayHoles', '穴数'],
        ['cpRows', '条数'],
        ['cpPlantSpacing', '株間'],
        ['cpRidgeSpacing', '畝間']
    ];
    fields.forEach(([id, label]) => {
        const v = getCpVal(id, true);
        if (!(v > 0)) missing.push(label);
    });
    return missing;
}

function getCpStep3PendingVarieties_() {
    seedCpPendingVarietiesFromSelect_();
    const seen = new Set();
    const list = [];
    getCpPendingVarietySet_().forEach(raw => {
        const v = String(raw || '').trim();
        if (!v || v === 'custom' || seen.has(v) || isCpVarietyAlreadyInPlans_(v)) return;
        seen.add(v);
        list.push(v);
    });
    if (list.length) return list;
    // 互換: セレクトにだけ値が残っている場合
    const variety = String(getCpVal('cpVariety') || '').trim();
    if (variety && variety !== 'custom' && !isCpVarietyAlreadyInPlans_(variety)) return [variety];
    return [];
}

function getCpStep3PendingVariety_() {
    const list = getCpStep3PendingVarieties_();
    return list.length ? list[0] : '';
}

function getCpStep3Missing_() {
    const hasPlan = Array.isArray(cpPlans) && cpPlans.some(p => p && String(p.variety || '').trim());
    if (hasPlan) return [];
    if (getCpAllPendingVarieties_().length) return [];
    return ['品種を選択'];
}

function setCpNextBtnState_(btn, hintEl, ready, waitingMsg) {
    if (btn) {
        const wasWaiting = btn.classList.contains('is-waiting');
        btn.classList.toggle('is-waiting', !ready);
        btn.classList.toggle('is-ready-pulse', ready && wasWaiting);
        btn.disabled = false; // クリックは許可し、未完了時は案内する
        if (ready) {
            setTimeout(() => { btn.classList.remove('is-ready-pulse'); }, 1300);
        }
    }
    if (hintEl) {
        const msg = ready ? '' : (waitingMsg || '');
        hintEl.textContent = msg;
        hintEl.style.display = msg ? '' : 'none';
        hintEl.classList.toggle('is-ready', false);
    }
}

function setCpStepTabStatus_(stepNum, ready) {
    const el = document.getElementById('cpStepTab' + stepNum + 'Status');
    if (!el) return;
    el.textContent = ready ? '✓ 入力済' : '未完了';
    el.style.color = ready ? '#2E7D32' : '#90A4AE';
}

function refreshCpStepNextButtons() {
    const m1 = getCpStep1Missing_();
    setCpStepTabStatus_(1, m1.length === 0);
    setCpNextBtnState_(
        document.getElementById('cpStep1NextBtn'),
        document.getElementById('cpStep1ReadyHint'),
        m1.length === 0,
        m1.length ? ('未入力: ' + m1.join('・')) : '',
        '入力完了 → 次へ'
    );

    const m2 = getCpStep2Missing_();
    setCpStepTabStatus_(2, m2.length === 0);
    setCpNextBtnState_(
        document.getElementById('cpStep2NextBtn'),
        document.getElementById('cpStep2ReadyHint'),
        m2.length === 0,
        m2.length ? ('未入力: ' + m2.join('・')) : '',
        '入力完了 → 次へ'
    );

    const hasPlan = Array.isArray(cpPlans) && cpPlans.some(p => p && String(p.variety || '').trim());
    const pendingCount = getCpAllPendingVarieties_().length;
    renderCpNormalCropUi_();
    const step3Ready = hasPlan || pendingCount > 0;
    setCpStepTabStatus_(3, step3Ready);

    const jump1 = document.getElementById('cpStep1JumpCalBtn');
    const jump2 = document.getElementById('cpStep2JumpCalBtn');
    if (jump1) jump1.style.display = hasPlan ? 'inline-block' : 'none';
    if (jump2) jump2.style.display = hasPlan ? 'inline-block' : 'none';

    const nextBtn = document.getElementById('cpStep3NextBtn');
    if (nextBtn) {
        nextBtn.textContent = pendingCount > 1
            ? `${pendingCount}品種を追加してカレンダーへ ▸`
            : (pendingCount === 1
                ? '追加してカレンダーへ ▸'
                : '次へ (作型カレンダーへ) ▸');
    }
    setCpNextBtnState_(
        nextBtn,
        document.getElementById('cpStep3ReadyHint'),
        step3Ready,
        step3Ready ? '' : '品種を選んでください（複数可）',
        pendingCount > 1
            ? `${pendingCount}品種選択済み → まとめて追加`
            : (pendingCount === 1 ? '品種選択済み → 追加して進む' : '追加完了 → カレンダーへ')
    );
}
window.refreshCpStepNextButtons = refreshCpStepNextButtons;

function nextCpStep(step) {
    const n = Number(step) || 0;
    if (n === 2) {
        const missing = getCpStep1Missing_();
        if (missing.length) {
            alert('基本設定の入力を完了してください（' + missing.join('・') + '）');
            refreshCpStepNextButtons();
            return;
        }
    }
    if (n === 3) {
        const missing = getCpStep2Missing_();
        if (missing.length) {
            alert('栽培パラメーターを入力してください（' + missing.join('・') + '）');
            refreshCpStepNextButtons();
            return;
        }
    }
    openCpStep(n);
}
window.nextCpStep = nextCpStep;

/** 品種登録完了後: 必要なら作型を追加し、初期設定を閉じて作型カレンダーへ */
function finishCpInitialSettings() {
    // 全作物の選択品種を、それぞれの作物・パラメーター・作型で追加する
    const pendingVarieties = getCpAllPendingVarieties_();
    const hasPlan = Array.isArray(cpPlans) && cpPlans.some(p => p && String(p.variety || '').trim());

    // 未登録の選択品種があればまとめて追加（最後の1件でカレンダーへ閉じる）
    if (pendingVarieties.length) {
        if (typeof addCpPlanRow !== 'function') return;
        let lastOkId = null;
        let added = 0;
        for (let i = 0; i < pendingVarieties.length; i++) {
            const job = pendingVarieties[i];
            const isLast = i === pendingVarieties.length - 1;
            const ok = addCpPlanRow({
                crop: job.crop,
                variety: job.variety,
                forceNewRow: i > 0,
                keepSettingsOpen: !isLast,
                silentHistory: true,
                skipScroll: !isLast,
                croptypeData: findCpCroptypeFor_(job.crop, job.variety)
            });
            if (!ok) {
                if (added === 0) {
                    refreshCpStepNextButtons();
                    return;
                }
                // 途中失敗時はここまで追加した分でカレンダーへ
                break;
            }
            added += 1;
            if (Array.isArray(cpPlans) && cpPlans.length) {
                lastOkId = cpPlans[cpPlans.length - 1].id;
            }
        }
        clearCpPendingVarieties_();
        Object.keys(cpNormalCropStates).forEach(c => { cpNormalCropStates[c].pending = []; });
        if (typeof pushCpEditHistory === 'function') pushCpEditHistory();
        if (typeof setCpInitialSettingsOpen === 'function') setCpInitialSettingsOpen(false);
        if (typeof refreshCpStepNextButtons === 'function') refreshCpStepNextButtons();
        if (lastOkId) {
            setupCpPlanPanelScrollSync();
            invalidateCpScrollPreserve_(800);
            setTimeout(() => {
                if (typeof syncAllRowHeights === 'function') syncAllRowHeights();
                if (typeof scrollCpPanelsToPlan_ === 'function') scrollCpPanelsToPlan_(lastOkId);
            }, 60);
        }
        return;
    }

    if (!hasPlan) {
        alert('品種を選択してから進んでください。');
        refreshCpStepNextButtons();
        return;
    }

    if (typeof setCpInitialSettingsOpen === 'function') {
        setCpInitialSettingsOpen(false);
    } else {
        openCpStep(0);
    }
    const paint = document.getElementById('cpPlanEditorSurface') || document.getElementById('cpTableBody');
    if (paint && typeof paint.scrollIntoView === 'function') {
        setTimeout(() => paint.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
    }
}
window.finishCpInitialSettings = finishCpInitialSettings;

/** タブ初期化（設定画面ではクリックしたステップへ切り替え） */
function initCpStepsAccordion() {
    for (let i = 1; i <= 3; i++) {
        const tab = document.getElementById('cpStepTab' + i);
        if (!tab || tab._cpStepBound) continue;
        tab._cpStepBound = true;
        tab.addEventListener('click', function (e) {
            // onclick="openCpStep(n)" と二重になる場合はこちらを優先
            e.preventDefault();
            openCpStep(i);
        });
        // inline onclick を外して二重発火を防ぐ
        tab.removeAttribute('onclick');
    }
    // 初期表示は openCultivationPlanModal 側で制御する
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCpStepsAccordion);
} else {
    initCpStepsAccordion();
}
// モーダルHTMLが後から差し込まれる場合にも対応
setTimeout(initCpStepsAccordion, 500);
setTimeout(initCpStepsAccordion, 2000);

/** 下部ドックタブ（グラフ・作業・原価・日射株間）。同じタブ再クリックで閉じる */
const CP_BOTTOM_TAB_KEYS = ['harvest', 'work', 'cost', 'solar'];

function openCpBottomTab(key) {
    const k = String(key || '').trim();
    const panelsWrap = document.getElementById('cpBottomPanels');
    let anyOpen = false;

    CP_BOTTOM_TAB_KEYS.forEach(id => {
        const panel = document.getElementById('cpBottomPanel' + id.charAt(0).toUpperCase() + id.slice(1));
        const tab = document.getElementById('cpBottomTab' + id.charAt(0).toUpperCase() + id.slice(1));
        const on = id === k;
        if (on) anyOpen = true;
        if (panel) {
            panel.classList.toggle('is-open', on);
            panel.hidden = !on;
        }
        if (tab) {
            tab.classList.toggle('is-active', on);
            tab.setAttribute('aria-selected', on ? 'true' : 'false');
        }
    });
    if (panelsWrap) panelsWrap.classList.toggle('has-open', anyOpen);

    if (anyOpen && k === 'harvest' && typeof refreshCpHarvestChart === 'function') {
        refreshCpHarvestChart();
    }
    if (anyOpen && k === 'work' && typeof refreshCpWorkSchedulePanel === 'function') {
        refreshCpWorkSchedulePanel();
    }
    if (anyOpen && k === 'cost') {
        if (typeof ensureCpCostProfileLoaded_ === 'function') {
            Promise.resolve(ensureCpCostProfileLoaded_()).finally(() => {
                if (typeof refreshCpCostSummaryBar_ === 'function') refreshCpCostSummaryBar_();
            });
        } else if (typeof refreshCpCostSummaryBar_ === 'function') {
            refreshCpCostSummaryBar_();
        }
    }
    if (anyOpen && k === 'solar' && window.PassionMapSolarSpacing) {
        window.PassionMapSolarSpacing.refreshCalendarPanel();
    }
}
window.openCpBottomTab = openCpBottomTab;

function initCpBottomDock() {
    CP_BOTTOM_TAB_KEYS.forEach(id => {
        const tabId = 'cpBottomTab' + id.charAt(0).toUpperCase() + id.slice(1);
        const tab = document.getElementById(tabId);
        if (!tab || tab._cpBottomBound) return;
        tab._cpBottomBound = true;
        tab.addEventListener('click', function (e) {
            e.preventDefault();
            const panel = document.getElementById('cpBottomPanel' + id.charAt(0).toUpperCase() + id.slice(1));
            if (panel && panel.classList.contains('is-open')) openCpBottomTab('');
            else openCpBottomTab(id);
        });
        tab.removeAttribute('onclick');
    });
    // 初期は閉じてペイント領域を広く
    openCpBottomTab('');
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCpBottomDock);
} else {
    initCpBottomDock();
}
setTimeout(initCpBottomDock, 500);
setTimeout(initCpBottomDock, 2000);

// --- CULTIVATION MENU ---
function toggleCultivationMenu() {
    const menu = document.getElementById('cultivationMenu');
    if (menu) {
        menu.style.display = menu.style.display === 'none' ? 'flex' : 'none';
    }
}

document.addEventListener('click', function (e) {
    const menu = document.getElementById('cultivationMenu');
    const btn = document.querySelector('button[onclick="toggleCultivationMenu()"]');
    if (menu && btn && !menu.contains(e.target) && !btn.contains(e.target)) {
        menu.style.display = 'none';
    }
});

// --- CROPTYPE REGISTRATION ---
function openCroptypeRegistrationModal() {
    if (!document.getElementById('croptypeRegistrationModal')) {
        alert('品種登録画面の読み込み中です。数秒待ってから再度お試しください。');
        return;
    }
    const customCrops = getCustomCropsList();
    let allCrops = [];
    if (cpMasterData && cpMasterData.crops) {
        allCrops = Array.from(new Set([...Object.keys(cpMasterData.crops), ...customCrops]));
    } else {
        allCrops = customCrops.slice();
    }
    allCrops = allCrops.filter(c => c && !isCropHidden(c) && !DEFAULT_CP_CROPS.includes(c));
    populateSelect('crCrop', allCrops, getVisibleDefaultCrops());

    const currentCrop = getCpVal('cpCrop');
    if (currentCrop) {
        setChoiceValue('crCrop', currentCrop, false);
    }

    document.getElementById('croptypeRegistrationModal').style.display = 'flex';
    crSemiAutoStep = 0;
    const semiRadio = document.querySelector('input[name="crTool"][value="semiauto"]');
    if (semiRadio) semiRadio.checked = true;
    renderCroptypePaintGrid();
    updateCrSemiAutoHint();
    refreshChoiceButtons('crClimate');
    refreshChoiceButtons('crCrop');
    renderCharacteristicButtons();
    renderMakerButtons();
    renderCrVarietyBadges();
    renderGrainTypeButtons('crGrainCountBtns', 'crGrainCount', { accent: '#FF9800', accentDark: '#EF6C00' });
}

function closeCroptypeRegistrationModal() {
    document.getElementById('croptypeRegistrationModal').style.display = 'none';
}

/** 作型の播種/定植/収穫配列をセルindex配列に正規化 */
/** 作型の旬番号（1年=72）を、播種→定植→収穫の順に並ぶカレンダーのマスへ直す（年またぎは翌年側へ） */
function buildCpTasksFromCroptype_(item) {
    const tasks = {};
    let floor = 0;
    ['sowing', 'planting', 'harvesting'].forEach(key => {
        let list = Array.from(new Set(normalizeCroptypeCellIndices(item && item[key]))).sort((a, b) => a - b);
        if (list.length && list[list.length - 1] < 72) {
            // 12月→1月にまたがる期間は、いちばん広い空きの次を先頭にする
            let start = 0;
            let widest = list[0] + 72 - list[list.length - 1];
            for (let i = 1; i < list.length; i++) {
                if (list[i] - list[i - 1] > widest) { widest = list[i] - list[i - 1]; start = i; }
            }
            list = list.slice(start).concat(list.slice(0, start).map(v => v + 72));
        }
        const shift = list.length && list[0] < floor ? 72 : 0;
        list = list.map(v => v + shift);
        if (list.length) floor = list[0];
        tasks[key] = list.filter(v => v >= 0 && v < 108).map(v => ({
            month: (Math.floor(v / 6) % 12) + 1,
            periodIndex: v % 6,
            monthIndex: Math.floor(v / 6)
        }));
    });
    return tasks;
}

function normalizeCroptypeCellIndices(arr) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    arr.forEach(x => {
        if (typeof x === 'number' && !isNaN(x)) {
            out.push(x);
        } else if (x && typeof x === 'object') {
            const mi = parseInt(x.monthIndex, 10);
            if (!isNaN(mi)) {
                if (x.periodIndex != null || x.period != null) {
                    const pi = parseInt(x.periodIndex != null ? x.periodIndex : x.period, 10) || 0;
                    // monthIndex が月列(0-17)の場合と、既にセルindexの場合がある
                    // periodIndex があるなら月×6+旬 とみなす（ただし monthIndex が既に大きい場合はそのまま）
                    out.push(mi > 17 ? mi : (mi * 6 + pi));
                } else {
                    out.push(mi);
                }
            }
        }
    });
    return out;
}

function buildCroptypeMiniCalendarHtml(item) {
    const sowing = new Set(normalizeCroptypeCellIndices(item.sowing));
    const planting = new Set(normalizeCroptypeCellIndices(item.planting));
    const harvesting = new Set(normalizeCroptypeCellIndices(item.harvesting));
    let calendarHtml = '<div style="margin-top:6px; overflow-x:auto;"><table style="border-collapse:collapse; font-size:9px; min-width:100%; text-align:center;">';
    calendarHtml += '<tr>';
    for (let m = 1; m <= 12; m++) {
        calendarHtml += `<th colspan="6" style="border:1px solid #eee; background:#f5f5f5; padding:1px;">${m}月</th>`;
    }
    calendarHtml += '</tr><tr>';
    for (let i = 0; i < 72; i++) {
        let bgColor = 'transparent';
        if (sowing.has(i)) bgColor = '#8D6E63';
        else if (planting.has(i)) bgColor = '#4CAF50';
        else if (harvesting.has(i)) bgColor = '#FF9800';
        calendarHtml += `<td style="border:1px solid #eee; padding:0; min-width:4px; height:8px;"><div style="width:100%; height:100%; background-color:${bgColor};"></div></td>`;
    }
    calendarHtml += '</tr></table></div>';
    return calendarHtml;
}

async function showRegisteredCroptypeListModal(options) {
    const opts = options || {};
    const modal = document.getElementById('registeredCroptypeListModal');
    if (!modal) {
        alert('一覧画面の読み込み中です。数秒待ってから再度お試しください。');
        return;
    }
    modal.style.display = 'flex';
    const container = document.getElementById('regCtListContainer');
    const loading = container && window.AppLoading
        ? AppLoading.inline(container, {
            label: '登録品種を読み込み中...',
            detail: '品種マスタを準備しています',
            delay: 0
        })
        : null;

    // マスタが無ければ取得
    try {
        if (!cpMasterData || !Array.isArray(cpMasterData.croptypesDB)) {
            await fetchCultivationMaster();
        }
    } catch (e) {
        console.error(e);
    }

    if (loading) loading.done();
    populateRegisteredCroptypeFilters();
    setRegisteredCroptypeMode(opts.mode === 'search' ? 'search' : (window._regCtMode || 'list'));
}

function closeRegisteredCroptypeListModal() {
    const modal = document.getElementById('registeredCroptypeListModal');
    if (modal) modal.style.display = 'none';
}

async function refreshRegisteredCroptypeList() {
    const container = document.getElementById('regCtListContainer');
    const loading = container && window.AppLoading
        ? AppLoading.inline(container, {
            label: '登録品種を再読み込み中...',
            detail: '最新の品種マスタを取得しています',
            delay: 0
        })
        : null;
    try {
        const data = await callGAS('getCultivationMaster');
        if (data && data.crops) {
            cpMasterData = data;
            localStorage.setItem('cpMasterDataCache', JSON.stringify(data));
            applyCultivationMasterData();
        }
    } catch (e) {
        console.error(e);
        alert('マスタの再読込に失敗しました。');
    }
    if (loading) loading.done();
    populateRegisteredCroptypeFilters();
    renderRegCtTagChips();
    renderRegisteredCroptypeList();
}

function setRegisteredCroptypeMode(mode) {
    window._regCtMode = (mode === 'search') ? 'search' : 'list';
    const isSearch = window._regCtMode === 'search';

    const listBtn = document.getElementById('regCtModeListBtn');
    const searchBtn = document.getElementById('regCtModeSearchBtn');
    if (listBtn) {
        listBtn.style.background = isSearch ? '#fff' : '#FF9800';
        listBtn.style.color = isSearch ? '#E65100' : '#fff';
    }
    if (searchBtn) {
        searchBtn.style.background = isSearch ? '#FF9800' : '#fff';
        searchBtn.style.color = isSearch ? '#fff' : '#E65100';
    }

    const title = document.getElementById('regCtModalTitle');
    if (title) title.textContent = isSearch ? '🔍 品種検索' : '📋 登録中の品種一覧';

    const hint = document.getElementById('regCtModeHint');
    if (hint) {
        hint.textContent = isSearch
            ? '作物・産地・メーカー・特性タグで品種を探せます。見つかった品種は栽培計画にセット、または編集画面へ送れます。'
            : 'すでにマスタ登録されている品種の内容を確認できます。編集したい場合は「編集画面へ」を押してください。';
    }

    const searchPanel = document.getElementById('regCtSearchPanel');
    if (searchPanel) searchPanel.style.display = isSearch ? 'block' : 'none';
    const makerWrap = document.getElementById('regCtMakerFilterWrap');
    if (makerWrap) makerWrap.style.display = isSearch ? '' : 'none';

    const textInput = document.getElementById('regCtFilterText');
    if (textInput) {
        textInput.placeholder = isSearch ? '品種名・メーカー・特性で検索' : '品種名・特性で検索';
    }

    if (isSearch) {
        populateRegCtMakerFilter();
        renderRegCtTagChips();
    }
    renderRegisteredCroptypeList();
}

function onRegCtFilterCropChange() {
    if (window._regCtMode === 'search') {
        // 作物変更時は選択タグをクリア（作物ごとにタグが違うため）
        window._regCtSelectedTags = [];
        renderRegCtTagChips();
        populateRegCtMakerFilter();
    }
    renderRegisteredCroptypeList();
}

function clearRegCtSearchFilters() {
    window._regCtSelectedTags = [];
    const makerSel = document.getElementById('regCtFilterMaker');
    if (makerSel) makerSel.value = '';
    const text = document.getElementById('regCtFilterText');
    if (text) text.value = '';
    const climate = document.getElementById('regCtFilterClimate');
    if (climate) climate.value = '';
    const andRadio = document.querySelector('input[name="regCtTagMatch"][value="and"]');
    if (andRadio) andRadio.checked = true;
    renderRegCtTagChips();
    renderRegisteredCroptypeList();
}

function populateRegisteredCroptypeFilters() {
    const cropSel = document.getElementById('regCtFilterCrop');
    if (!cropSel) return;
    const prev = cropSel.value;
    const crops = new Set();
    const list = (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) ? cpMasterData.croptypesDB : [];
    list.forEach(item => {
        if (item && item.crop) crops.add(String(item.crop));
    });
    const sorted = Array.from(crops).sort((a, b) => a.localeCompare(b, 'ja'));
    let html = '<option value="">すべて</option>';
    sorted.forEach(c => {
        html += `<option value="${escapeCpHtmlAttr(c)}">${escapeCpHtmlAttr(c)}</option>`;
    });
    cropSel.innerHTML = html;
    if (prev && sorted.includes(prev)) cropSel.value = prev;
    else {
        const crCrop = document.getElementById('crCrop');
        const cpCrop = (typeof getCpVal === 'function') ? getCpVal('cpCrop') : '';
        const cur = (crCrop && crCrop.value) || cpCrop || '';
        if (cur && sorted.includes(cur)) cropSel.value = cur;
    }
    populateRegCtMakerFilter();
}

function populateRegCtMakerFilter() {
    const makerSel = document.getElementById('regCtFilterMaker');
    if (!makerSel) return;
    const prev = makerSel.value;
    const crop = document.getElementById('regCtFilterCrop') ? document.getElementById('regCtFilterCrop').value : '';
    const makers = new Set();
    const list = (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) ? cpMasterData.croptypesDB : [];
    list.forEach(item => {
        if (!item || !item.maker) return;
        if (crop && String(item.crop) !== crop) return;
        makers.add(String(item.maker).trim());
    });
    // 端末に記憶したメーカーも候補に
    if (typeof loadMakerMaster === 'function') {
        loadMakerMaster().forEach(m => { if (m) makers.add(String(m)); });
    }
    const sorted = Array.from(makers).filter(Boolean).sort((a, b) => a.localeCompare(b, 'ja'));
    let html = '<option value="">すべて</option>';
    sorted.forEach(m => {
        html += `<option value="${escapeCpHtmlAttr(m)}">${escapeCpHtmlAttr(m)}</option>`;
    });
    makerSel.innerHTML = html;
    if (prev && sorted.includes(prev)) makerSel.value = prev;
}

function collectRegCtAvailableTags() {
    const crop = document.getElementById('regCtFilterCrop') ? document.getElementById('regCtFilterCrop').value : '';
    const tags = new Set();
    const list = (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) ? cpMasterData.croptypesDB : [];
    list.forEach(item => {
        if (!item) return;
        if (crop && String(item.crop) !== crop) return;
        parseCharacteristicsList(item.characteristics).forEach(t => tags.add(t));
    });
    if (crop && typeof getCharacteristicsForCrop === 'function') {
        getCharacteristicsForCrop(crop).forEach(t => tags.add(t));
    } else if (!crop && typeof loadCropCharacteristicsMaster === 'function') {
        const master = loadCropCharacteristicsMaster();
        Object.keys(master || {}).forEach(c => {
            (master[c] || []).forEach(t => tags.add(t));
        });
    }
    return Array.from(tags).filter(Boolean).sort((a, b) => a.localeCompare(b, 'ja'));
}

function renderRegCtTagChips() {
    const wrap = document.getElementById('regCtTagChips');
    const selectedEl = document.getElementById('regCtSelectedTags');
    if (!wrap) return;
    if (!Array.isArray(window._regCtSelectedTags)) window._regCtSelectedTags = [];

    const tags = collectRegCtAvailableTags();
    // 選択中だが候補に無いタグも残す
    window._regCtSelectedTags.forEach(t => {
        if (t && !tags.includes(t)) tags.push(t);
    });

    if (tags.length === 0) {
        wrap.innerHTML = '<span style="font-size:11px; color:#999;">特性タグがまだありません。品種登録でタグを付けるとここに出ます。</span>';
    } else {
        wrap.innerHTML = '';
        tags.forEach(tag => {
            const on = window._regCtSelectedTags.includes(tag);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = tag;
            btn.style.cssText = on
                ? 'padding:4px 10px; border:none; border-radius:14px; background:#E65100; color:#fff; font-size:11px; font-weight:bold; cursor:pointer;'
                : 'padding:4px 10px; border:1px solid #FFB74D; border-radius:14px; background:#fff; color:#E65100; font-size:11px; cursor:pointer;';
            btn.onclick = function () { toggleRegCtSearchTag(tag); };
            wrap.appendChild(btn);
        });
    }

    if (selectedEl) {
        selectedEl.textContent = window._regCtSelectedTags.length
            ? `選択中: ${window._regCtSelectedTags.join(' / ')}`
            : '';
    }
}

function toggleRegCtSearchTag(tag) {
    if (!Array.isArray(window._regCtSelectedTags)) window._regCtSelectedTags = [];
    const idx = window._regCtSelectedTags.indexOf(tag);
    if (idx >= 0) window._regCtSelectedTags.splice(idx, 1);
    else window._regCtSelectedTags.push(tag);
    renderRegCtTagChips();
    renderRegisteredCroptypeList();
}

function getRegCtTagMatchMode() {
    const checked = document.querySelector('input[name="regCtTagMatch"]:checked');
    return (checked && checked.value === 'or') ? 'or' : 'and';
}

function getRegisteredCroptypeListFiltered() {
    const list = (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) ? cpMasterData.croptypesDB : [];
    const crop = document.getElementById('regCtFilterCrop') ? document.getElementById('regCtFilterCrop').value : '';
    const climate = document.getElementById('regCtFilterClimate') ? document.getElementById('regCtFilterClimate').value : '';
    const text = document.getElementById('regCtFilterText') ? document.getElementById('regCtFilterText').value.trim().toLowerCase() : '';
    const isSearch = window._regCtMode === 'search';
    const maker = isSearch && document.getElementById('regCtFilterMaker')
        ? document.getElementById('regCtFilterMaker').value
        : '';
    const selectedTags = isSearch && Array.isArray(window._regCtSelectedTags) ? window._regCtSelectedTags : [];
    const tagMode = getRegCtTagMatchMode();

    return list.filter(item => {
        if (!item || !item.crop || !item.variety) return false;
        if (crop && String(item.crop) !== crop) return false;
        if (climate && String(item.climate || '') !== climate) return false;
        if (maker && String(item.maker || '').trim() !== maker) return false;
        if (text) {
            const hay = `${item.crop} ${item.variety} ${item.maker || ''} ${item.grainCount || ''} ${item.characteristics || ''}`.toLowerCase();
            if (!hay.includes(text)) return false;
        }
        if (selectedTags.length > 0) {
            const itemTags = parseCharacteristicsList(item.characteristics);
            if (tagMode === 'or') {
                if (!selectedTags.some(t => itemTags.includes(t))) return false;
            } else {
                if (!selectedTags.every(t => itemTags.includes(t))) return false;
            }
        }
        return true;
    }).sort((a, b) => {
        const c = String(a.crop).localeCompare(String(b.crop), 'ja');
        if (c !== 0) return c;
        return String(a.variety).localeCompare(String(b.variety), 'ja');
    });
}

function renderRegisteredCroptypeList() {
    const container = document.getElementById('regCtListContainer');
    const countEl = document.getElementById('regCtListCount');
    if (!container) return;

    const filtered = getRegisteredCroptypeListFiltered();
    const isSearch = window._regCtMode === 'search';
    if (countEl) {
        const total = (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) ? cpMasterData.croptypesDB.length : 0;
        const noMaker = filtered.filter(item => !(item && String(item.maker || '').trim())).length;
        const noGrain = filtered.filter(item => !hasRegisteredGrainCount_(item && item.grainCount)).length;
        const base = isSearch
            ? `検索結果 ${filtered.length} 件（登録合計 ${total} 件）`
            : `表示 ${filtered.length} 件 / 登録合計 ${total} 件`;
        const missing = [];
        if (noMaker > 0) missing.push(`<span style="color:#c62828; font-weight:bold;">メーカー未登録 ${noMaker} 件</span>`);
        if (noGrain > 0) missing.push(`<span style="color:#6a1b9a; font-weight:bold;">粒数未登録 ${noGrain} 件</span>`);
        countEl.innerHTML = missing.length ? `${base} ／ ${missing.join(' ／ ')}` : base;
    }

    if (filtered.length === 0) {
        container.innerHTML = isSearch
            ? '<div style="text-align:center; color:#999; font-size:13px; padding:24px;">条件に合う品種が見つかりません。<br>タグやメーカーの条件を緩めてみてください。</div>'
            : '<div style="text-align:center; color:#999; font-size:13px; padding:24px;">該当する品種がありません。<br>「品種を登録する」から追加してください。</div>';
        return;
    }

    const planModal = document.getElementById('cultivationPlanModal');
    const planOpen = planModal && planModal.style.display === 'flex';

    container.innerHTML = '';
    filtered.forEach((item) => {
        const sourceIndex = (cpMasterData.croptypesDB || []).indexOf(item);
        const div = document.createElement('div');

        let filesText = '';
        if (item.fileUrl) {
            const urls = String(item.fileUrl).split(',').map(u => u.trim()).filter(Boolean);
            filesText = urls.map((u, i) =>
                ` <a href="${escapeCpHtmlAttr(u)}" target="_blank" rel="noopener" style="font-size:10px; color:#1976d2; background:#e3f2fd; padding:2px 4px; border-radius:2px; text-decoration:none;">📎 資料${urls.length > 1 ? (i + 1) : ''}</a>`
            ).join('');
        }
        const hasMaker = !!(item.maker && String(item.maker).trim());
        const hasGrain = hasRegisteredGrainCount_(item.grainCount);
        const makerText = hasMaker
            ? ` <span style="font-size:10px; color:#388e3c; background:#e8f5e9; padding:2px 4px; border-radius:2px;">🏢 ${escapeCpHtmlAttr(item.maker)}</span>`
            : ` <span style="font-size:10px; color:#c62828; background:#ffebee; padding:2px 6px; border-radius:2px; font-weight:bold; border:1px solid #ef9a9a;">⚠ メーカー未登録</span>`;
        const grainText = hasGrain
            ? ` <span style="font-size:10px; color:#6a1b9a; background:#f3e5f5; padding:2px 4px; border-radius:2px;">🔢 ${escapeCpHtmlAttr(formatGrainTypeLabel(item.grainCount))}</span>`
            : ` <span style="font-size:10px; color:#6a1b9a; background:#f3e5f5; padding:2px 6px; border-radius:2px; font-weight:bold; border:1px solid #ce93d8;">⚠ 粒数未登録</span>`;
        const itemTags = parseCharacteristicsList(item.characteristics);
        const selectedTags = Array.isArray(window._regCtSelectedTags) ? window._regCtSelectedTags : [];
        const charText = itemTags.length
            ? itemTags.map(t => {
                const hit = selectedTags.includes(t);
                return ` <span style="font-size:10px; color:${hit ? '#fff' : '#e65100'}; background:${hit ? '#E65100' : '#fff3e0'}; padding:2px 4px; border-radius:2px;">🏷️ ${escapeCpHtmlAttr(t)}</span>`;
            }).join('')
            : '';
        const climateText = item.climate
            ? `<span style="font-size:10px; color:#1565c0; background:#e3f2fd; padding:2px 6px; border-radius:10px; margin-left:4px;">${escapeCpHtmlAttr(item.climate)}</span>`
            : '';

        let actionBtns = `
          <button type="button" onclick="loadRegisteredCroptypeToEditor(${sourceIndex})" style="background:#2196F3; color:#fff; border:none; border-radius:4px; padding:6px 10px; font-size:11px; font-weight:bold; cursor:pointer; white-space:nowrap;">✏️ 編集画面へ</button>
          <button type="button" onclick="deleteRegisteredCroptype(${sourceIndex})" style="background:#ef5350; color:#fff; border:none; border-radius:4px; padding:6px 10px; font-size:11px; font-weight:bold; cursor:pointer; white-space:nowrap;">🗑 削除</button>`;
        if (isSearch) {
            actionBtns = `
              <button type="button" onclick="applyRegisteredCroptypeToPlan(${sourceIndex})" style="background:#4CAF50; color:#fff; border:none; border-radius:4px; padding:6px 10px; font-size:11px; font-weight:bold; cursor:pointer; white-space:nowrap;">🌱 計画にセット</button>
              ${actionBtns}`;
        } else if (planOpen) {
            actionBtns = `
              <button type="button" onclick="applyRegisteredCroptypeToPlan(${sourceIndex})" style="background:#4CAF50; color:#fff; border:none; border-radius:4px; padding:6px 10px; font-size:11px; font-weight:bold; cursor:pointer; white-space:nowrap;">🌱 計画にセット</button>
              ${actionBtns}`;
        }

        div.style.cssText = !hasMaker
            ? 'padding:10px; background:#fff8f8; border:1px solid #ef9a9a; border-left:4px solid #e53935; border-radius:8px; margin-bottom:8px;'
            : (!hasGrain
                ? 'padding:10px; background:#faf5ff; border:1px solid #ce93d8; border-left:4px solid #8e24aa; border-radius:8px; margin-bottom:8px;'
                : (isSearch
                    ? 'padding:10px; background:#fffaf0; border:1px solid #ffe082; border-radius:8px; margin-bottom:8px;'
                    : 'padding:10px; background:#fff; border:1px solid #ddd; border-radius:8px; margin-bottom:8px;'));

        div.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
              <div style="flex:1; min-width:160px;">
                <div style="font-size:14px; font-weight:bold; color:#333;">
                  <span style="background:#FF9800; color:#fff; padding:1px 6px; border-radius:8px; font-size:11px; margin-right:4px;">${escapeCpHtmlAttr(item.crop)}</span>
                  ${escapeCpHtmlAttr(item.variety)}${climateText}${window.PassionMapAlerts ? window.PassionMapAlerts.buildVarietyBadgeHtml(item.crop, item.variety) : ''}
                </div>
                <div style="margin-top:4px;">${filesText}${makerText}${grainText}${charText}</div>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:6px; justify-content:flex-end;">${actionBtns}</div>
            </div>
            ${buildCroptypeMiniCalendarHtml(item)}
            <div style="margin-top:4px; font-size:10px; color:#999;">
              播種 ${normalizeCroptypeCellIndices(item.sowing).length}半旬 /
              定植 ${normalizeCroptypeCellIndices(item.planting).length}半旬 /
              収穫 ${normalizeCroptypeCellIndices(item.harvesting).length}半旬
            </div>
        `;
        container.appendChild(div);
    });
}

function applyRegisteredCroptypeToPlan(sourceIndex) {
    const list = (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) ? cpMasterData.croptypesDB : [];
    const item = list[sourceIndex];
    if (!item) {
        alert('対象の品種が見つかりません。再読込してください。');
        return;
    }

    closeRegisteredCroptypeListModal();

    const planModal = document.getElementById('cultivationPlanModal');
    if (!planModal || planModal.style.display !== 'flex') {
        openCultivationPlanModal();
    }

    if (item.crop) {
        rememberCustomCrop(item.crop);
        setChoiceValue('cpCrop', item.crop, false);
        const custom = document.getElementById('cpCrop_custom');
        if (custom) custom.style.display = 'none';
    }
    if (item.climate) {
        const climateSel = document.getElementById('cpClimate');
        if (climateSel) setChoiceValue('cpClimate', item.climate, false);
    }
    if (typeof updateVarietyList === 'function') updateVarietyList();

    if (item.variety) {
        // 品種選択肢に無ければ追加して選択
        const vSel = document.getElementById('cpVariety');
        if (vSel && !Array.from(vSel.options).some(o => o.value === item.variety)) {
            const opt = document.createElement('option');
            opt.value = item.variety;
            opt.text = item.variety;
            const customOpt = Array.from(vSel.options).find(o => o.value === 'custom');
            if (customOpt) vSel.insertBefore(opt, customOpt);
            else vSel.appendChild(opt);
        }
        setChoiceValue('cpVariety', item.variety, false);
        const vCustom = document.getElementById('cpVariety_custom');
        if (vCustom) vCustom.style.display = 'none';
        if (typeof rememberCustomVariety === 'function') {
            rememberCustomVariety(item.crop, item.variety);
        }
    }

    if (typeof checkCroptypeDB === 'function') checkCroptypeDB();
    if (typeof syncCpVarietyMetaFields === 'function') syncCpVarietyMetaFields();
    if (typeof openCpStep === 'function') openCpStep(3);

    alert(`「${item.crop} / ${item.variety}」を栽培計画にセットしました。\nステップ3で品種を確認し、「追加してカレンダーへ」で進めます。`);
}

function applyCroptypePeriodsToPaintGrid(item) {
    const table = document.getElementById('crTable');
    if (!table || !item) return;
    const tds = table.querySelectorAll('td[data-month-index]');
    tds.forEach(td => {
        td.dataset.task = '';
        const div = td.querySelector('div');
        if (div) div.style.backgroundColor = '';
    });

    const paint = (indices, task, color) => {
        normalizeCroptypeCellIndices(indices).forEach(idx => {
            const td = table.querySelector(`td[data-month-index="${idx}"]`);
            if (td) {
                td.dataset.task = task;
                const div = td.querySelector('div');
                if (div) div.style.backgroundColor = color;
            }
        });
    };
    paint(item.sowing, 'sowing', '#8D6E63');
    paint(item.planting, 'planting', '#4CAF50');
    paint(item.harvesting, 'harvesting', '#FF9800');
}

function loadRegisteredCroptypeToEditor(sourceIndex) {
    const list = (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) ? cpMasterData.croptypesDB : [];
    const item = list[sourceIndex];
    if (!item) {
        alert('対象の作型が見つかりません。再読込してください。');
        return;
    }

    closeRegisteredCroptypeListModal();

    // 登録モーダルが閉じていれば開く
    const regModal = document.getElementById('croptypeRegistrationModal');
    if (!regModal || regModal.style.display !== 'flex') {
        openCroptypeRegistrationModal();
    }

    if (item.crop) setChoiceValue('crCrop', item.crop, true);
    if (item.climate) setChoiceValue('crClimate', item.climate, false);
    if (item.variety) setCrVariety(item.variety);
    else setCrVariety('');
    if (item.crop && item.characteristics) {
        registerCharacteristicsForCrop(item.crop, parseCharacteristicsList(item.characteristics));
    }
    setSelectedCharacteristics(item.characteristics || '');
    if (item.maker) registerMaker(item.maker);
    setSelectedMaker(item.maker || '');
    setGrainTypeValue('crGrainCount', 'crGrainCountBtns', item.grainCount || '', { accent: '#FF9800', accentDark: '#EF6C00' });
    applyCroptypePeriodsToPaintGrid(item);

    // 既存ファイルURLは再アップロード不要のため保持しない（上書き時は新規ファイルのみ）
    window._crEditingFiles = [];

    alert(`「${item.crop} / ${item.variety}」を編集画面に読み込みました。\n内容を直したら「リストに追加」→「一括で登録」で上書き保存できます。`);
}

window.showRegisteredCroptypeListModal = showRegisteredCroptypeListModal;
window.closeRegisteredCroptypeListModal = closeRegisteredCroptypeListModal;
window.refreshRegisteredCroptypeList = refreshRegisteredCroptypeList;
window.renderRegisteredCroptypeList = renderRegisteredCroptypeList;
window.loadRegisteredCroptypeToEditor = loadRegisteredCroptypeToEditor;
window.setRegisteredCroptypeMode = setRegisteredCroptypeMode;
window.onRegCtFilterCropChange = onRegCtFilterCropChange;
window.clearRegCtSearchFilters = clearRegCtSearchFilters;
window.toggleRegCtSearchTag = toggleRegCtSearchTag;
window.applyRegisteredCroptypeToPlan = applyRegisteredCroptypeToPlan;

async function deleteRegisteredCroptype(sourceIndex) {
    const list = (cpMasterData && Array.isArray(cpMasterData.croptypesDB)) ? cpMasterData.croptypesDB : [];
    const item = list[sourceIndex];
    if (!item) {
        alert('対象の作型が見つかりません。再読込してください。');
        return;
    }
    const label = `${item.crop} / ${item.variety}` + (item.climate ? `（${item.climate}）` : '');
    if (!confirm(`「${label}」を削除しますか？\nこの操作は取り消せません。`)) return;

    try {
        if (typeof callGAS === 'function') {
            await callGAS('deleteCroptypeDB', {
                crop: item.crop,
                variety: item.variety,
                season: item.season || '',
                climate: item.climate || ''
            });
        }
        cpMasterData.croptypesDB.splice(sourceIndex, 1);
        try {
            localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
        } catch (e) { }
        renderRegisteredCroptypeList();
        if (typeof updateVarietyList === 'function') updateVarietyList();
        alert('削除しました。');
    } catch (e) {
        alert('削除に失敗しました: ' + (e && e.message ? e.message : e));
    }
}
window.deleteRegisteredCroptype = deleteRegisteredCroptype;

function renderCroptypePaintGrid() {
    const table = document.getElementById('crTable');
    if (!table) return;
    table.innerHTML = '';

    const months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6];
    const periods = ['上前', '上後', '中前', '中後', '下前', '下後'];

    let headerTr1 = document.createElement('tr');
    months.forEach((m, idx) => {
        let label = m + '月';
        if (idx === 0) label = '今年 ' + label;
        if (idx === 12) label = '来年 ' + label;
        let bg = idx < 12 ? '#f1f8e9' : '#e8eaf6';
        let th = document.createElement('th');
        th.colSpan = 6;
        th.textContent = label;
        th.style.cssText = `padding: 4px; border: 1px solid #ccc; font-size: 11px; min-width: 150px; text-align: center; background: ${bg}; white-space: nowrap;`;
        headerTr1.appendChild(th);
    });
    table.appendChild(headerTr1);

    let headerTr2 = document.createElement('tr');
    months.forEach(() => {
        for (let p of periods) {
            let th = document.createElement('th');
            th.textContent = p;
            th.style.cssText = 'border: 1px solid #ddd; padding: 4px 2px; font-size: 10px; width: 25px; border-bottom: 2px solid #ccc; background: #fafafa; color: #555; writing-mode: vertical-rl; text-orientation: upright;';
            headerTr2.appendChild(th);
        }
    });
    table.appendChild(headerTr2);

    let tr = document.createElement('tr');
    let cellIndex = 0;
    months.forEach(() => {
        for (let p of periods) {
            let td = document.createElement('td');
            td.dataset.monthIndex = cellIndex;
            td.dataset.task = '';
            td.style.cssText = 'padding: 0; border: 1px dashed #ccc; cursor: pointer; min-width: 25px;';
            td.onclick = function () { toggleCrCell(this); };

            let div = document.createElement('div');
            div.style.cssText = 'width: 100%; height: 35px; transition: 0.1s; box-sizing:border-box; pointer-events: none;';
            td.appendChild(div);
            tr.appendChild(td);
            cellIndex++;
        }
    });
    table.appendChild(tr);
}

function toggleCrCell(td) {
    const selected = document.querySelector('input[name="crTool"]:checked').value;

    if (selected === 'semiauto') {
        const tool = getSemiAutoTool(crSemiAutoStep);
        const div = td.querySelector('div');
        const cellKey = {
            monthIndex: td.dataset.monthIndex,
            period: td.dataset.period != null ? td.dataset.period : td.dataset.monthIndex
        };
        const last = crSemiAutoLastPaint;

        // 直前に塗った同じマスを再クリック → 消して順序を戻す
        if (last && isSameSemiAutoCell(last, cellKey) && td.dataset.task === last.tool) {
            td.dataset.task = '';
            div.style.backgroundColor = '';
            crSemiAutoStep = Math.max(0, last.stepBefore);
            crSemiAutoLastPaint = null;
            updateCrSemiAutoHint();
            return;
        }

        if (td.dataset.task === tool) {
            td.dataset.task = '';
            div.style.backgroundColor = '';
            crSemiAutoStep = Math.max(0, crSemiAutoStep - 1);
            if (last && isSameSemiAutoCell(last, cellKey)) crSemiAutoLastPaint = null;
            updateCrSemiAutoHint();
            return;
        }

        td.dataset.task = tool;
        div.style.backgroundColor = TOOL_COLORS[tool];
        crSemiAutoLastPaint = {
            monthIndex: cellKey.monthIndex,
            period: cellKey.period,
            tool: tool,
            stepBefore: crSemiAutoStep
        };
        crSemiAutoStep += 1;
        updateCrSemiAutoHint();
        return;
    }

    const tool = selected;
    const div = td.querySelector('div');

    if (tool === 'eraser') {
        td.dataset.task = '';
        div.style.backgroundColor = '';
    } else {
        if (td.dataset.task === tool) {
            td.dataset.task = '';
            div.style.backgroundColor = '';
        } else {
            td.dataset.task = tool;
            div.style.backgroundColor = TOOL_COLORS[tool];
        }
    }
}

let crPendingCroptypes = [];

const CROP_CHAR_STORAGE_KEY = 'cropCharacteristicsMaster';

function loadCropCharacteristicsMaster() {
    try {
        return JSON.parse(localStorage.getItem(CROP_CHAR_STORAGE_KEY) || '{}') || {};
    } catch (e) {
        return {};
    }
}

function saveCropCharacteristicsMaster(master) {
    localStorage.setItem(CROP_CHAR_STORAGE_KEY, JSON.stringify(master || {}));
}

function getCharacteristicsForCrop(crop) {
    if (!crop) return [];
    const master = loadCropCharacteristicsMaster();
    return Array.isArray(master[crop]) ? master[crop].slice() : [];
}

function registerCharacteristicsForCrop(crop, tags) {
    if (!crop) return;
    const list = (Array.isArray(tags) ? tags : [tags])
        .map(t => String(t || '').trim())
        .filter(Boolean);
    if (list.length === 0) return;
    const master = loadCropCharacteristicsMaster();
    const existing = Array.isArray(master[crop]) ? master[crop] : [];
    let changed = false;
    list.forEach(tag => {
        if (!existing.includes(tag)) {
            existing.push(tag);
            changed = true;
        }
    });
    if (changed) {
        master[crop] = existing;
        saveCropCharacteristicsMaster(master);
    }
}

function removeCharacteristicFromCrop(crop, tag) {
    if (!crop || !tag) return;
    const master = loadCropCharacteristicsMaster();
    const existing = Array.isArray(master[crop]) ? master[crop] : [];
    master[crop] = existing.filter(t => t !== tag);
    saveCropCharacteristicsMaster(master);
}

function parseCharacteristicsList(val) {
    if (!val) return [];
    if (Array.isArray(val)) {
        return val.map(t => String(t || '').trim()).filter(Boolean);
    }
    return String(val)
        .split(/[,、，／|｜\/]/)
        .map(t => t.trim())
        .filter(Boolean);
}

function getSelectedCharacteristics() {
    const hidden = document.getElementById('crCharacteristics');
    return hidden ? hidden.value : '';
}

function getSelectedCharacteristicsList() {
    return parseCharacteristicsList(getSelectedCharacteristics());
}

function setSelectedCharacteristics(val) {
    const hidden = document.getElementById('crCharacteristics');
    const list = parseCharacteristicsList(val);
    if (hidden) hidden.value = list.join(', ');
    renderCharacteristicButtons();
}

function onCrCropChange() {
    // 作物切替時は選択肢を差し替え（選択中タグはクリア）
    const hidden = document.getElementById('crCharacteristics');
    if (hidden) hidden.value = '';
    renderCharacteristicButtons();
    setCrVariety('');
    renderCrVarietyBadges();
}

/** 作型登録: 品種バッジ */
function getCrVariety() {
    const el = document.getElementById('crVariety');
    return el ? String(el.value || '').trim() : '';
}

function setCrVariety(name) {
    const el = document.getElementById('crVariety');
    const v = String(name || '').trim();
    if (el) el.value = v;
    renderCrVarietyBadges();
    // 選択時にメーカー・粒数を自動セット
    if (v) {
        const crop = document.getElementById('crCrop') ? document.getElementById('crCrop').value : '';
        const meta = lookupVarietyMeta(crop, v);
        if (meta.maker) setSelectedMaker(meta.maker);
        setGrainTypeValue('crGrainCount', 'crGrainCountBtns',
            mergeCropGrainCandidates(crop, meta.grainCount || ''),
            { accent: '#FF9800', accentDark: '#EF6C00' });
        const hint = document.getElementById('crVarietyHint');
        if (hint) {
            const bits = [];
            if (meta.maker) bits.push(meta.maker);
            if (meta.grainCount) bits.push(formatGrainTypeLabel(meta.grainCount));
            hint.textContent = bits.length
                ? `選択中「${v}」— ${bits.join(' / ')}`
                : `選択中「${v}」`;
        }
    } else {
        const crop = document.getElementById('crCrop') ? document.getElementById('crCrop').value : '';
        setGrainTypeValue('crGrainCount', 'crGrainCountBtns',
            mergeCropGrainCandidates(crop, ''),
            { accent: '#FF9800', accentDark: '#EF6C00' });
        const hint = document.getElementById('crVarietyHint');
        if (hint) hint.textContent = '「＋ 新規追加」で品種名・メーカー・粒数（コート/生種）をまとめて登録できます。';
    }
}

function renderCrVarietyBadges() {
    const wrap = document.getElementById('crVarietyBtns');
    if (!wrap) return;
    const crop = document.getElementById('crCrop') ? document.getElementById('crCrop').value : '';
    const selected = getCrVariety();
    wrap.innerHTML = '';

    if (!crop) {
        wrap.innerHTML = '<span style="font-size:11px;color:#999;">先に作物を選択してください</span>';
        return;
    }

    let opts = [];
    if (typeof getVarietyOptionsForCrop === 'function') {
        opts = getVarietyOptionsForCrop(crop);
    } else if (cpMasterData && cpMasterData.crops && Array.isArray(cpMasterData.crops[crop])) {
        opts = cpMasterData.crops[crop].slice();
    }
    getCustomVarietiesForCrop(crop).forEach(v => {
        if (v && !opts.includes(v)) opts.push(v);
    });
    if (selected && !opts.includes(selected)) opts = [selected].concat(opts);

    if (opts.length === 0) {
        wrap.innerHTML = '<span style="font-size:11px;color:#999;">未登録です。「＋ 新規追加」で追加できます</span>';
        return;
    }

    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '6px';

    const groups = new Map();
    opts.forEach(tag => {
        const meta = (typeof lookupVarietyMeta === 'function') ? lookupVarietyMeta(crop, tag) : null;
        const maker = (meta && String(meta.maker || '').trim()) || '';
        const groupKey = maker || '__unregistered__';
        if (!groups.has(groupKey)) {
            groups.set(groupKey, {
                key: groupKey,
                displayName: maker || 'メーカー未設定',
                isUnregistered: !maker,
                items: []
            });
        }
        groups.get(groupKey).items.push({ tag, meta });
    });

    const registeredKeys = Array.from(groups.keys()).filter(k => k !== '__unregistered__').sort((a, b) => a.localeCompare(b, 'ja'));
    const orderedKeys = groups.has('__unregistered__') ? registeredKeys.concat(['__unregistered__']) : registeredKeys;

    orderedKeys.forEach(k => {
        const g = groups.get(k);
        const isUnreg = g.isUnregistered;
        const sec = document.createElement('div');
        sec.style.cssText = 'margin-bottom:4px;';

        const head = document.createElement('div');
        head.style.cssText = 'font-size:10.5px; font-weight:bold; color:' + (isUnreg ? '#c62828' : '#e65100') + '; margin-bottom:3px; display:flex; align-items:center; gap:4px;';
        head.innerHTML = `<span>${isUnreg ? '⚠️' : '🏢'}</span> <span>${escapeCpHtmlAttr(g.displayName)}</span> <span style="font-size:9.5px; font-weight:normal; opacity:0.8;">(${g.items.length})</span>`;
        sec.appendChild(head);

        const row = document.createElement('div');
        row.style.cssText = 'display:flex; flex-wrap:wrap; gap:4px; align-items:center;';

        g.items.forEach(it => {
            const tag = it.tag;
            const meta = it.meta;
            const isOn = selected === tag;
            const hasMaker = !!(meta && String(meta.maker || '').trim());
            const hasGrain = hasRegisteredGrainCount_(meta && meta.grainCount);
            const btn = document.createElement('button');
            btn.type = 'button';
            const tips = [];
            if (hasMaker) tips.push('メーカー: ' + String(meta.maker));
            else tips.push('メーカー未登録（✎で登録）');
            if (hasGrain) {
                const gl = formatGrainTypeLabel(meta && meta.grainCount);
                if (gl) tips.push('粒数: ' + gl);
            } else {
                tips.push('粒数未登録（✎で登録）');
            }
            btn.title = tips.join(' ／ ');
            btn.style.cssText = isOn
                ? 'display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid #EF6C00;border-radius:4px;background:#FF9800;color:#fff;cursor:pointer;font-size:11px;font-weight:bold;line-height:1.2;'
                : (!hasMaker
                    ? 'display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid #ef9a9a;border-radius:4px;background:#fff8f8;color:#c62828;cursor:pointer;font-size:11px;line-height:1.2;'
                    : (!hasGrain
                        ? 'display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid #ce93d8;border-radius:4px;background:#faf5ff;color:#6a1b9a;cursor:pointer;font-size:11px;line-height:1.2;'
                        : 'display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid #ccc;border-radius:4px;background:#fff;color:#333;cursor:pointer;font-size:11px;line-height:1.2;'));
            const label = document.createElement('span');
            label.textContent = tag;
            btn.appendChild(label);

            if (!hasMaker) {
                appendVarietyMissingWarn_(btn, isOn, 'メーカー未登録', '!', '#ef5350');
            }
            if (!hasGrain) {
                appendVarietyMissingWarn_(btn, isOn, '粒数未登録', '粒', '#8e24aa');
            }

            const edit = document.createElement('span');
            edit.textContent = '✎';
            edit.title = '品種・メーカー・粒数を編集';
            edit.style.cssText = isOn
                ? 'opacity:0.9;font-weight:bold;padding-left:2px;'
                : 'opacity:0.45;font-weight:bold;padding-left:2px;color:#888;';
            edit.onclick = function (e) {
                e.preventDefault();
                e.stopPropagation();
                openVarietyMetaDialog({ mode: 'edit', target: 'cr', variety: tag });
            };
            btn.appendChild(edit);

            const del = document.createElement('span');
            del.textContent = '×';
            del.title = '一覧から削除';
            del.style.cssText = isOn
                ? 'opacity:0.9;font-weight:bold;padding-left:2px;'
                : 'opacity:0.45;font-weight:bold;padding-left:2px;color:#888;';
            del.onclick = function (e) {
                e.preventDefault();
                e.stopPropagation();
                if (!confirm(`品種「${tag}」を一覧から削除しますか？`)) return;
                forgetCustomVariety(crop, tag);
                if (cpMasterData && cpMasterData.crops && Array.isArray(cpMasterData.crops[crop])) {
                    cpMasterData.crops[crop] = cpMasterData.crops[crop].filter(v => String(v) !== tag);
                }
                if (getCrVariety() === tag) setCrVariety('');
                else renderCrVarietyBadges();
            };
            btn.appendChild(del);

            btn.onclick = function (e) {
                if (e.target === del || e.target === edit) return;
                setCrVariety(isOn ? '' : tag);
            };
            row.appendChild(btn);
        });

        sec.appendChild(row);
        wrap.appendChild(sec);
    });
}

window.setCrVariety = setCrVariety;
window.renderCrVarietyBadges = renderCrVarietyBadges;
window.getCrVariety = getCrVariety;

function toggleCharacteristicTag(tag) {
    const list = getSelectedCharacteristicsList();
    const idx = list.indexOf(tag);
    if (idx >= 0) list.splice(idx, 1);
    else list.push(tag);
    const hidden = document.getElementById('crCharacteristics');
    if (hidden) hidden.value = list.join(', ');
    renderCharacteristicButtons();
}

function addNewCharacteristicTag() {
    const crop = document.getElementById('crCrop') ? document.getElementById('crCrop').value : '';
    if (!crop) {
        alert('先に作物を選択してください。特性は作物ごとに記憶されます。');
        return;
    }
    const name = prompt('新しい特性タグ名を入力してください（例: ネコブ耐病性）');
    if (!name) return;
    const tag = name.trim();
    if (!tag) return;
    registerCharacteristicsForCrop(crop, [tag]);
    const list = getSelectedCharacteristicsList();
    if (!list.includes(tag)) list.push(tag);
    const hidden = document.getElementById('crCharacteristics');
    if (hidden) hidden.value = list.join(', ');
    renderCharacteristicButtons();
}

function deleteCharacteristicTag(tag, ev) {
    if (ev) {
        ev.preventDefault();
        ev.stopPropagation();
    }
    const crop = document.getElementById('crCrop') ? document.getElementById('crCrop').value : '';
    if (!crop) return;
    if (!confirm(`作物「${crop}」の特性「${tag}」を選択肢から削除しますか？`)) return;
    removeCharacteristicFromCrop(crop, tag);
    const list = getSelectedCharacteristicsList().filter(t => t !== tag);
    const hidden = document.getElementById('crCharacteristics');
    if (hidden) hidden.value = list.join(', ');
    renderCharacteristicButtons();
}

function renderCharacteristicButtons() {
    const wrap = document.getElementById('crCharacteristicsBtns');
    const hint = document.getElementById('crCharHint');
    if (!wrap) return;

    const crop = document.getElementById('crCrop') ? document.getElementById('crCrop').value : '';
    const options = getCharacteristicsForCrop(crop);
    const selected = getSelectedCharacteristicsList();

    // 選択中だがマスタに無いタグも表示（編集読込・AI直後用）
    selected.forEach(tag => {
        if (!options.includes(tag)) options.push(tag);
    });

    wrap.innerHTML = '';
    if (!crop) {
        wrap.innerHTML = '<span style="font-size:11px;color:#999;">作物を選択すると特性ボタンが表示されます</span>';
        if (hint) hint.textContent = '';
        return;
    }

    if (options.length === 0) {
        wrap.innerHTML = '<span style="font-size:11px;color:#999;">未登録です。「＋ 特性を新規登録」かAI抽出で追加できます</span>';
    } else {
        options.forEach(tag => {
            const isOn = selected.includes(tag);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.style.cssText = isOn
                ? 'display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid #EF6C00;border-radius:4px;background:#FF9800;color:#fff;cursor:pointer;font-size:11px;font-weight:bold;line-height:1.2;'
                : 'display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid #ccc;border-radius:4px;background:#fff;color:#333;cursor:pointer;font-size:11px;line-height:1.2;';
            const label = document.createElement('span');
            label.textContent = tag;
            label.onclick = function (e) {
                e.stopPropagation();
                toggleCharacteristicTag(tag);
            };
            btn.appendChild(label);
            const del = document.createElement('span');
            del.textContent = '×';
            del.title = 'この作物の選択肢から削除';
            del.style.cssText = isOn
                ? 'opacity:0.85;font-weight:bold;padding-left:2px;'
                : 'opacity:0.45;font-weight:bold;padding-left:2px;color:#888;';
            del.onclick = function (e) { deleteCharacteristicTag(tag, e); };
            btn.appendChild(del);
            btn.onclick = function (e) {
                if (e.target === del) return;
                toggleCharacteristicTag(tag);
            };
            wrap.appendChild(btn);
        });
    }

    if (hint) {
        hint.textContent = selected.length > 0
            ? `選択中: ${selected.length}件`
            : `登録済: ${getCharacteristicsForCrop(crop).length}件`;
    }
}

// --- メーカー（作物横断・単一選択・共通記憶） ---
const MAKER_STORAGE_KEY = 'makerMasterList';
const DEFAULT_MAKERS = ['サカタのタネ', 'タキイ種苗', 'カネコ種苗', '雪印種苗', '武蔵野種苗園', '住化アグリテック'];

// --- 耐病性マスタ（品種ごとに複数選択・共通記憶） ---
const DISEASE_RESISTANCE_STORAGE_KEY = 'diseaseResistanceMasterList';
const DEFAULT_DISEASE_RESISTANCES = [
    { id: 'nematode', name: 'ネコブ', icon: '🪱' },
    { id: 'verticillium', name: '黄萎病', icon: '🍂' },
    { id: 'damping_off', name: '立枯病', icon: '🥀' },
    { id: 'soft_rot', name: '軟腐病', icon: '💧' },
    { id: 'black_spot', name: '黑斑病', icon: '⚫' },
    { id: 'downy_mildew', name: '霜霉病', icon: '🌫️' },
    { id: 'blight', name: '疫病', icon: '🦠' }
];

function loadDiseaseResistanceMaster() {
    try {
        const raw = JSON.parse(localStorage.getItem(DISEASE_RESISTANCE_STORAGE_KEY) || 'null');
        if (Array.isArray(raw) && raw.length) {
            return raw.filter(item => item && item.id && item.name).map(item => ({
                id: String(item.id),
                name: String(item.name),
                icon: String(item.icon || '🛡️')
            }));
        }
    } catch (e) { }
    saveDiseaseResistanceMaster(DEFAULT_DISEASE_RESISTANCES.slice());
    return DEFAULT_DISEASE_RESISTANCES.slice();
}

function saveDiseaseResistanceMaster(list) {
    localStorage.setItem(DISEASE_RESISTANCE_STORAGE_KEY, JSON.stringify(list || []));
}

function findDiseaseResistanceById_(id) {
    const key = String(id || '').trim();
    if (!key) return null;
    return loadDiseaseResistanceMaster().find(item => item.id === key) || null;
}

function makeDiseaseResistanceId_(name) {
    const n = String(name || '').trim();
    if (!n) return 'dr_' + Date.now();
    let id = n.replace(/[\s　]+/g, '_').replace(/[^\w\u3040-\u30ff\u4e00-\u9fff_-]/g, '');
    if (!id) id = 'dr_' + Date.now();
    const list = loadDiseaseResistanceMaster();
    if (list.some(item => item.id === id)) id = id + '_' + Date.now().toString(36);
    return id;
}

function registerDiseaseResistance(item) {
    if (!item || !item.name) return;
    const name = String(item.name).trim();
    if (!name) return;
    const list = loadDiseaseResistanceMaster();
    const id = item.id ? String(item.id) : makeDiseaseResistanceId_(name);
    const icon = String(item.icon || '🛡️').trim() || '🛡️';
    const idx = list.findIndex(x => x.id === id);
    const entry = { id: id, name: name, icon: icon };
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
    saveDiseaseResistanceMaster(list);
    return entry;
}

function removeDiseaseResistanceFromMaster(id) {
    const key = String(id || '').trim();
    if (!key) return;
    saveDiseaseResistanceMaster(loadDiseaseResistanceMaster().filter(item => item.id !== key));
}

function parseDiseaseResistanceList(val) {
    const raw = String(val || '').trim();
    if (!raw) return [];
    return raw.split(/[,、，／|]/).map(s => String(s || '').trim()).filter(Boolean);
}

function serializeDiseaseResistanceList(ids) {
    return parseDiseaseResistanceList(Array.isArray(ids) ? ids.join(',') : ids).join(',');
}

function getVmdDiseaseResistanceValue() {
    const hidden = document.getElementById('vmdDiseaseResistance');
    return hidden ? String(hidden.value || '').trim() : '';
}

function setVmdDiseaseResistanceValue(val) {
    const hidden = document.getElementById('vmdDiseaseResistance');
    if (hidden) hidden.value = serializeDiseaseResistanceList(val);
}

function fillVmdDiseaseResistanceManageSelect(selectedId) {
    const sel = document.getElementById('vmdDrManage');
    if (!sel) return;
    const list = loadDiseaseResistanceMaster();
    const cur = String(selectedId || sel.value || '').trim();
    sel.innerHTML = '<option value="">耐病性マスタを選択...</option>' +
        list.map(item => `<option value="${escapeCpHtmlAttr(item.id)}">${item.icon} ${escapeCpHtmlAttr(item.name)}</option>`).join('');
    if (cur && list.some(item => item.id === cur)) sel.value = cur;
}

function toggleVmdDiseaseResistance(id) {
    const key = String(id || '').trim();
    if (!key) return;
    const ids = parseDiseaseResistanceList(getVmdDiseaseResistanceValue());
    const idx = ids.indexOf(key);
    if (idx >= 0) ids.splice(idx, 1);
    else ids.push(key);
    setVmdDiseaseResistanceValue(ids);
    renderVmdDiseaseResistanceBtns();
}

function renderVmdDiseaseResistanceBtns() {
    const wrap = document.getElementById('vmdDiseaseResistanceBtns');
    if (!wrap) return;
    const list = loadDiseaseResistanceMaster();
    const selected = new Set(parseDiseaseResistanceList(getVmdDiseaseResistanceValue()));
    fillVmdDiseaseResistanceManageSelect();
    wrap.innerHTML = '';
    if (!list.length) {
        wrap.innerHTML = '<span style="font-size:11px;color:#999;">未登録です。「＋ 追加」で耐病性を登録できます</span>';
        return;
    }
    list.forEach(item => {
        const isOn = selected.has(item.id);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.title = item.name + (isOn ? '（選択中）' : '');
        btn.style.cssText = isOn
            ? 'display:inline-flex;align-items:center;gap:3px;padding:3px 7px;border:1px solid #2E7D32;border-radius:4px;background:#E8F5E9;color:#1B5E20;cursor:pointer;font-size:11px;font-weight:bold;line-height:1.2;'
            : 'display:inline-flex;align-items:center;gap:3px;padding:3px 7px;border:1px solid #ccc;border-radius:4px;background:#fff;color:#333;cursor:pointer;font-size:11px;line-height:1.2;';
        const icon = document.createElement('span');
        icon.textContent = item.icon;
        icon.style.fontSize = '12px';
        btn.appendChild(icon);
        const label = document.createElement('span');
        label.textContent = item.name;
        btn.appendChild(label);
        btn.onclick = function () { toggleVmdDiseaseResistance(item.id); };
        wrap.appendChild(btn);
    });
}

function addVmdDiseaseResistanceOption() {
    const name = prompt('耐病性の名称を入力してください（例: ネコブ）');
    const trimmed = String(name || '').trim();
    if (!trimmed) return;
    const iconInput = prompt('表示アイコン（絵文字）を入力してください', '🛡️');
    const icon = String(iconInput || '🛡️').trim() || '🛡️';
    const entry = registerDiseaseResistance({ name: trimmed, icon: icon });
    if (entry) fillVmdDiseaseResistanceManageSelect(entry.id);
    renderVmdDiseaseResistanceBtns();
}

function editVmdDiseaseResistanceOption() {
    const sel = document.getElementById('vmdDrManage');
    const id = sel ? String(sel.value || '').trim() : '';
    if (!id) {
        alert('編集する耐病性をプルダウンから選択してください。');
        return;
    }
    const item = findDiseaseResistanceById_(id);
    if (!item) return;
    const newName = prompt('耐病性の名称を編集してください。', item.name);
    const trimmed = String(newName || '').trim();
    if (!trimmed) return;
    const iconInput = prompt('表示アイコン（絵文字）を入力してください。', item.icon || '🛡️');
    const icon = String(iconInput || item.icon || '🛡️').trim() || '🛡️';
    registerDiseaseResistance({ id: item.id, name: trimmed, icon: icon });
    fillVmdDiseaseResistanceManageSelect(item.id);
    renderVmdDiseaseResistanceBtns();
    if (typeof refreshCpVarietyGroupDividers === 'function') refreshCpVarietyGroupDividers();
}

function deleteVmdDiseaseResistanceOption() {
    const sel = document.getElementById('vmdDrManage');
    const id = sel ? String(sel.value || '').trim() : '';
    if (!id) {
        alert('削除する耐病性をプルダウンから選択してください。');
        return;
    }
    const item = findDiseaseResistanceById_(id);
    if (!item) return;
    if (!confirm(`耐病性「${item.icon} ${item.name}」を選択肢から削除しますか？\n登録済み品種の耐病性情報は変更されません。`)) return;
    removeDiseaseResistanceFromMaster(id);
    const ids = parseDiseaseResistanceList(getVmdDiseaseResistanceValue()).filter(x => x !== id);
    setVmdDiseaseResistanceValue(ids);
    fillVmdDiseaseResistanceManageSelect('');
    renderVmdDiseaseResistanceBtns();
}

function buildDiseaseResistanceIconsHtml(crop, variety) {
    const meta = lookupVarietyMeta(crop, variety);
    const ids = parseDiseaseResistanceList(meta && meta.diseaseResistance);
    if (!ids.length) return '';
    const master = loadDiseaseResistanceMaster();
    const byId = new Map(master.map(item => [item.id, item]));
    return ids.map(id => {
        const item = byId.get(id);
        if (item) {
            return `<span class="cp-dr-icon" title="${escapeCpHtmlAttr(item.name)}">${item.icon}</span>`;
        }
        return `<span class="cp-dr-icon" title="${escapeCpHtmlAttr(id)}">🛡️</span>`;
    }).join('');
}

window.loadDiseaseResistanceMaster = loadDiseaseResistanceMaster;
window.renderVmdDiseaseResistanceBtns = renderVmdDiseaseResistanceBtns;
window.addVmdDiseaseResistanceOption = addVmdDiseaseResistanceOption;
window.editVmdDiseaseResistanceOption = editVmdDiseaseResistanceOption;
window.deleteVmdDiseaseResistanceOption = deleteVmdDiseaseResistanceOption;
window.buildDiseaseResistanceIconsHtml = buildDiseaseResistanceIconsHtml;

function loadMakerMaster() {
    try {
        const raw = JSON.parse(localStorage.getItem(MAKER_STORAGE_KEY) || 'null');
        if (Array.isArray(raw)) return raw;
    } catch (e) { }
    // 初回は代表メーカーを入れておく
    saveMakerMaster(DEFAULT_MAKERS.slice());
    return DEFAULT_MAKERS.slice();
}

function saveMakerMaster(list) {
    localStorage.setItem(MAKER_STORAGE_KEY, JSON.stringify(list || []));
}

function registerMaker(name) {
    const tag = String(name || '').trim();
    if (!tag) return;
    const list = loadMakerMaster();
    if (!list.includes(tag)) {
        list.push(tag);
        saveMakerMaster(list);
    }
}

function removeMakerFromMaster(name) {
    const list = loadMakerMaster().filter(t => t !== name);
    saveMakerMaster(list);
}

function getSelectedMaker() {
    const hidden = document.getElementById('crMaker');
    return hidden ? (hidden.value || '') : '';
}

function setSelectedMaker(val) {
    const hidden = document.getElementById('crMaker');
    const name = String(val || '').trim();
    if (hidden) hidden.value = name;
    if (name) registerMaker(name);
    renderMakerButtons();
}

function selectMakerTag(name) {
    const hidden = document.getElementById('crMaker');
    if (!hidden) return;
    // 同じボタン再クリックで解除
    hidden.value = (hidden.value === name) ? '' : name;
    renderMakerButtons();
}

function addNewMakerTag() {
    const name = prompt('新しいメーカー名を入力してください（例: サカタのタネ）');
    if (!name) return;
    const tag = name.trim();
    if (!tag) return;
    registerMaker(tag);
    setSelectedMaker(tag);
}

function deleteMakerTag(name, ev) {
    if (ev) {
        ev.preventDefault();
        ev.stopPropagation();
    }
    if (!confirm(`メーカー「${name}」を選択肢から削除しますか？`)) return;
    removeMakerFromMaster(name);
    if (getSelectedMaker() === name) {
        const hidden = document.getElementById('crMaker');
        if (hidden) hidden.value = '';
    }
    renderMakerButtons();
}

function renderMakerButtons() {
    const wrap = document.getElementById('crMakerBtns');
    if (!wrap) return;

    const options = loadMakerMaster();
    const selected = getSelectedMaker();
    if (selected && !options.includes(selected)) options.push(selected);

    wrap.innerHTML = '';
    if (options.length === 0) {
        wrap.innerHTML = '<span style="font-size:11px;color:#999;">未登録です。「＋ メーカーを新規登録」で追加できます</span>';
        return;
    }

    options.forEach(tag => {
        const isOn = selected === tag;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.cssText = isOn
            ? 'display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid #EF6C00;border-radius:4px;background:#FF9800;color:#fff;cursor:pointer;font-size:11px;font-weight:bold;line-height:1.2;'
            : 'display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid #ccc;border-radius:4px;background:#fff;color:#333;cursor:pointer;font-size:11px;line-height:1.2;';
        const label = document.createElement('span');
        label.textContent = tag;
        btn.appendChild(label);
        const del = document.createElement('span');
        del.textContent = '×';
        del.title = '選択肢から削除';
        del.style.cssText = isOn
            ? 'opacity:0.85;font-weight:bold;padding-left:2px;'
            : 'opacity:0.45;font-weight:bold;padding-left:2px;color:#888;';
        del.onclick = function (e) { deleteMakerTag(tag, e); };
        btn.appendChild(del);
        btn.onclick = function (e) {
            if (e.target === del) return;
            selectMakerTag(tag);
        };
        wrap.appendChild(btn);
    });
}

function addCroptypeToList() {
    const variety = getCrVariety() || (document.getElementById('crVariety') ? document.getElementById('crVariety').value : '');
    const crop = document.getElementById('crCrop').value;
    const climate = document.getElementById('crClimate').value;
    const characteristics = getSelectedCharacteristics();
    const maker = getSelectedMaker();
    const grainCount = getGrainTypeValue('crGrainCount');

    if (!variety) {
        alert('品種は必ず選択または新規追加してください。');
        return;
    }

    // 選択した特性を作物マスタに記憶
    if (crop && characteristics) {
        registerCharacteristicsForCrop(crop, parseCharacteristicsList(characteristics));
    }
    if (maker) registerMaker(maker);
    registerCropGrainCandidates(crop, grainCount);

    const tr = document.querySelector('#crTable tr:last-child');
    const tds = tr.querySelectorAll('td[data-month-index]');

    let sowing = [];
    let planting = [];
    let harvesting = [];

    tds.forEach((td, idx) => {
        if (td.dataset.task === 'sowing') sowing.push(idx);
        if (td.dataset.task === 'planting') planting.push(idx);
        if (td.dataset.task === 'harvesting') harvesting.push(idx);
    });

    const fileInput = document.getElementById('crFile');
    const files = fileInput && fileInput.files ? Array.from(fileInput.files) : [];

    const payload = {
        crop: crop,
        variety: variety,
        season: '',
        climate: climate,
        characteristics: characteristics,
        maker: maker,
        grainCount: grainCount,
        harvestSeason: '',
        sowing: sowing,
        planting: planting,
        harvesting: harvesting,
        files: []
    };

    if (files.length > 0) {
        const filePromises = files.map(file => {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = function (e) {
                    const dataUrl = e.target.result;
                    const base64Data = dataUrl.split(',')[1];
                    resolve({
                        base64Data: base64Data,
                        mimeType: dataUrl.substring(dataUrl.indexOf(':') + 1, dataUrl.indexOf(';')),
                        fileName: file.name,
                        fileType: file.type
                    });
                };
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });
        });

        Promise.all(filePromises).then(fileDataArray => {
            // Append previously edited files if any
            if (window._crEditingFiles && window._crEditingFiles.length > 0) {
                payload.files = window._crEditingFiles.concat(fileDataArray);
            } else {
                payload.files = fileDataArray;
            }
            window._crEditingFiles = null;
            crPendingCroptypes.push(payload);
            resetCrInputArea();
            renderCrPendingList();
        }).catch(err => {
            console.error(err);
            if (window._crEditingFiles && window._crEditingFiles.length > 0) {
                payload.files = window._crEditingFiles;
            }
            window._crEditingFiles = null;
            crPendingCroptypes.push(payload);
            resetCrInputArea();
            renderCrPendingList();
        });
    } else {
        if (window._crEditingFiles && window._crEditingFiles.length > 0) {
            payload.files = window._crEditingFiles;
        }
        window._crEditingFiles = null;
        crPendingCroptypes.push(payload);
        resetCrInputArea();
        renderCrPendingList();
    }
}

function resetCrInputArea() {
    setCrVariety('');
    document.getElementById('crFile').value = '';
    const crop = document.getElementById('crCrop') ? document.getElementById('crCrop').value : '';
    setGrainTypeValue('crGrainCount', 'crGrainCountBtns',
        mergeCropGrainCandidates(crop, ''),
        { accent: '#FF9800', accentDark: '#EF6C00' });
    setSelectedCharacteristics('');
    setSelectedMaker('');

    const tr = document.querySelector('#crTable tr:last-child');
    if (tr) {
        const tds = tr.querySelectorAll('td[data-month-index]');
        tds.forEach(td => {
            td.dataset.task = '';
            const div = td.querySelector('div');
            if (div) div.style.backgroundColor = '';
        });
    }
}

function removeCroptypeFromList(index) {
    crPendingCroptypes.splice(index, 1);
    renderCrPendingList();
}

function editPendingCroptype(index) {
    const item = crPendingCroptypes[index];
    if (!item) return;

    // Set UI values
    if (item.variety) setCrVariety(item.variety);
    else setCrVariety('');
    if (item.crop) setChoiceValue('crCrop', item.crop, false);
    if (item.climate) setChoiceValue('crClimate', item.climate, false);
    if (item.crop && item.characteristics) {
        registerCharacteristicsForCrop(item.crop, parseCharacteristicsList(item.characteristics));
    }
    setSelectedCharacteristics(item.characteristics || '');
    setSelectedMaker(item.maker || '');
    setGrainTypeValue('crGrainCount', 'crGrainCountBtns', item.grainCount || '', { accent: '#FF9800', accentDark: '#EF6C00' });

    // Files are hard to re-attach to the file input (security limits). 
    // We can store them globally and re-attach when saving, but for simplicity we keep them if we just edit the UI?
    // Wait, if we splice, we lose files. So we must put them back in the new payload.
    // Instead of full reset, let's keep crCurrentData and files?
    // Let's populate the table:
    const table = document.getElementById('crTable');
    if (table) {
        const tds = table.querySelectorAll('td[data-month-index]');
        tds.forEach(td => {
            td.dataset.task = '';
            const div = td.querySelector('div');
            if (div) div.style.backgroundColor = '';
        });

        if (item.sowing) {
            item.sowing.forEach(idx => {
                let td = table.querySelector(`td[data-month-index="${idx}"]`);
                if (td) {
                    td.dataset.task = 'sowing';
                    td.querySelector('div').style.background = '#8D6E63';
                }
            });
        }
        if (item.planting) {
            item.planting.forEach(idx => {
                let td = table.querySelector(`td[data-month-index="${idx}"]`);
                if (td) {
                    td.dataset.task = 'planting';
                    td.querySelector('div').style.background = '#4CAF50';
                }
            });
        }
        if (item.harvesting) {
            item.harvesting.forEach(idx => {
                let td = table.querySelector(`td[data-month-index="${idx}"]`);
                if (td) {
                    td.dataset.task = 'harvesting';
                    td.querySelector('div').style.background = '#FF9800';
                }
            });
        }
    }

    // We can't re-populate <input type="file">. 
    // If the user clicks "リストに追加" again, it creates a new item with no files, 
    // UNLESS we temporarily hold the files from the edited item.
    // Let's store edited files globally.
    window._crEditingFiles = item.files || [];

    // Remove from pending list
    crPendingCroptypes.splice(index, 1);
    renderCrPendingList();
}

function renderCrPendingList() {
    const listDiv = document.getElementById('crPendingList');
    const countSpan = document.getElementById('crPendingCount');
    if (!listDiv || !countSpan) return;

    countSpan.innerText = crPendingCroptypes.length;

    if (crPendingCroptypes.length === 0) {
        listDiv.innerHTML = '<div style="color: #999; font-size: 12px; text-align: center; padding: 10px;">追加された作型がここに表示されます</div>';
        return;
    }

    listDiv.innerHTML = '';
    crPendingCroptypes.forEach((item, index) => {
        const div = document.createElement('div');
        const hasMaker = !!(item.maker && String(item.maker).trim());
        const hasGrain = hasRegisteredGrainCount_(item.grainCount);
        div.style.cssText = !hasMaker
            ? 'padding: 8px; background: #fff8f8; border: 1px solid #ef9a9a; border-left: 4px solid #e53935; border-radius: 4px; margin-bottom: 8px;'
            : (!hasGrain
                ? 'padding: 8px; background: #faf5ff; border: 1px solid #ce93d8; border-left: 4px solid #8e24aa; border-radius: 4px; margin-bottom: 8px;'
                : 'padding: 8px; background: #fff; border: 1px solid #ccc; border-radius: 4px; margin-bottom: 8px;');

        let filesText = '';
        if (item.files && item.files.length > 0) {
            filesText = item.files.map(f => ` <span style="font-size:10px; color:#1976d2; background:#e3f2fd; padding:2px 4px; border-radius:2px;">📎 ${f.fileName}</span>`).join('');
        }
        let makerText = hasMaker
            ? ` <span style="font-size:10px; color:#388e3c; background:#e8f5e9; padding:2px 4px; border-radius:2px; margin-left: 4px;">🏢 ${item.maker}</span>`
            : ` <span style="font-size:10px; color:#c62828; background:#ffebee; padding:2px 6px; border-radius:2px; font-weight:bold; border:1px solid #ef9a9a; margin-left: 4px;">⚠ メーカー未登録</span>`;
        let grainText = hasGrain
            ? ` <span style="font-size:10px; color:#6a1b9a; background:#f3e5f5; padding:2px 4px; border-radius:2px; margin-left: 4px;">🔢 ${formatGrainTypeLabel(item.grainCount)}</span>`
            : ` <span style="font-size:10px; color:#6a1b9a; background:#f3e5f5; padding:2px 6px; border-radius:2px; font-weight:bold; border:1px solid #ce93d8; margin-left: 4px;">⚠ 粒数未登録</span>`;
        let charText = item.characteristics ? ` <span style="font-size:10px; color:#e65100; background:#fff3e0; padding:2px 4px; border-radius:2px; margin-left: 4px;">🏷️ ${item.characteristics}</span>` : '';

        // Build mini calendar
        let calendarHtml = '<div style="margin-top: 6px; overflow-x: auto;"><table style="border-collapse: collapse; font-size: 9px; min-width: 100%; text-align: center;">';
        calendarHtml += '<tr>';
        for (let m = 1; m <= 12; m++) {
            calendarHtml += `<th colspan="6" style="border: 1px solid #eee; background: #f5f5f5; padding: 1px;">${m}月</th>`;
        }
        calendarHtml += '</tr><tr>';

        for (let i = 0; i < 72; i++) {
            let bgColor = 'transparent';
            if (item.sowing && item.sowing.includes(i)) bgColor = '#8D6E63';
            else if (item.planting && item.planting.includes(i)) bgColor = '#4CAF50';
            else if (item.harvesting && item.harvesting.includes(i)) bgColor = '#FF9800';

            calendarHtml += `<td style="border: 1px solid #eee; padding: 0; min-width: 4px; height: 8px;"><div style="width:100%; height:100%; background-color:${bgColor};"></div></td>`;
        }
        calendarHtml += '</tr></table></div>';

        div.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                <div style="font-size: 13px; font-weight: bold; color: #333;">
                    ${item.variety}${filesText}${makerText}${grainText}${charText}
                </div>
                <div>
                    <button onclick="editPendingCroptype(${index})" style="background: #2196F3; color: white; border: none; border-radius: 4px; padding: 4px 8px; font-size: 11px; cursor: pointer; margin-left: 8px;">編集</button>
                    <button onclick="removeCroptypeFromList(${index})" style="background: #f44336; color: white; border: none; border-radius: 4px; padding: 4px 8px; font-size: 11px; cursor: pointer; margin-left: 8px;">削除</button>
                </div>
            </div>
            ${calendarHtml}
        `;
        listDiv.appendChild(div);
    });
}

async function saveCroptypeData() {
    if (crPendingCroptypes.length === 0) {
        alert('リストに登録する作型がありません。まずは「リストに追加」してください。');
        return;
    }

    const crop = document.getElementById('crCrop').value;
    const climate = document.getElementById('crClimate').value;

    if (!crop || !climate) {
        alert('上部の「作物」と「産地」を選択してください。');
        return;
    }

    // 共通項目を全てのリストアイテムに適用
    crPendingCroptypes.forEach(item => {
        item.crop = crop;
        item.climate = climate;
    });

    const btn = document.getElementById('btnSaveCroptype');
    const originalText = btn.innerHTML;
    btn.innerHTML = '保存中...';
    btn.disabled = true;

    try {
        // 全てのアイテムを順番に保存する
        for (let i = 0; i < crPendingCroptypes.length; i++) {
            const item = crPendingCroptypes[i];
            btn.innerHTML = `保存中 (${i + 1}/${crPendingCroptypes.length})...`;
            await callGAS('saveCroptypeWithFile', item);
        }

        // 全て保存できたらマスタデータを再読み込み（栽培計画ステップ3の候補にも反映）
        btn.innerHTML = 'マスター更新中...';
        for (const item of crPendingCroptypes) {
            registerVarietyCandidateLocal(crop, item.variety, [climate], {
                sowing: item.sowing || [],
                planting: item.planting || [],
                harvesting: item.harvesting || [],
                fileUrl: item.fileUrl || ''
            });
            await syncVarietyToMasterDB(crop, item.variety, {});
        }
        cpMasterData = await callGAS('getCultivationMaster');
        localStorage.setItem('cpMasterDataCache', JSON.stringify(cpMasterData));
        applyCultivationMasterData();

        crPendingCroptypes = [];
        renderCrPendingList();

        btn.innerHTML = originalText;
        btn.disabled = false;

        alert('全ての作型が登録されました！\n作物「' + crop + '」・産地「' + climate + '」の候補として、栽培計画の「3. 品種登録」に表示されます。\n品種マスタ（栽培計画マスタ）にも追加済みです。');
        closeCroptypeRegistrationModal();
    } catch (e) {
        console.error(e);
        alert('保存中にエラーが発生しました: ' + e.message);
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
}

function updateVarietyCardFieldsDisplay(planId) {
    const plan = cpPlans.find(p => p.id === planId);
    if (!plan) return;

    // planned area
    const areaInput = document.getElementById('area_' + planId);
    const targetArea = areaInput ? (parseFloat(areaInput.value) || 0) : (plan.areaA || 0);

    // selected area
    let selectedArea = 0;
    let selectedNames = [];

    if (plan.fieldIds && Array.isArray(plan.fieldIds)) {
        plan.fieldIds.forEach(id => {
            if (typeof window.resolveFieldSelectionInfo === 'function') {
                const info = window.resolveFieldSelectionInfo(id);
                selectedArea += info.area || 0;
                selectedNames.push(info.name);
            } else {
                const p = window.loadedPolygons ? window.loadedPolygons[id] : null;
                if (p) {
                    selectedArea += parseFloat(p.area) || 0;
                    selectedNames.push(p.name);
                }
            }
        });
    }

    selectedArea = Math.round(selectedArea * 10) / 10;
    let diffArea = targetArea - selectedArea;
    diffArea = Math.round(diffArea * 10) / 10;

    // UI要素を更新
    const selAreaEl = document.getElementById('selectedArea_' + planId);
    if (selAreaEl) selAreaEl.innerText = selectedArea;

    const diffAreaEl = document.getElementById('diffArea_' + planId);
    if (diffAreaEl) {
        diffAreaEl.innerText = diffArea;
        if (diffArea > 0) {
            diffAreaEl.style.color = '#d32f2f'; // 不足時は赤色
        } else {
            diffAreaEl.style.color = '#2e7d32'; // 足りている時は緑色
        }
    }

    const namesEl = document.getElementById('selectedFieldNames_' + planId);
    let hasAnyFieldAlert = false;
    let fieldAlertHigh = false;
    if (namesEl) {
        if (selectedNames.length > 0 && Array.isArray(plan.fieldIds)) {
            const partsHtml = plan.fieldIds.map(id => {
                let info;
                if (typeof window.resolveFieldSelectionInfo === 'function') {
                    info = window.resolveFieldSelectionInfo(id);
                } else {
                    const p = window.loadedPolygons ? window.loadedPolygons[id] : null;
                    info = { fieldId: String(id).split('#')[0], name: p ? p.name : String(id) };
                }
                const fp = window.loadedPolygons ? window.loadedPolygons[info.fieldId] : null;
                let badge = '';
                if (window.PassionMapAlerts) {
                    const fa = window.PassionMapAlerts.getFieldAlerts(info.fieldId, fp ? fp.name : info.name);
                    if (fa.length) {
                        hasAnyFieldAlert = true;
                        if (window.PassionMapAlerts.getMaxSeverity(fa) === 'high') fieldAlertHigh = true;
                        badge = window.PassionMapAlerts.buildFieldBadgeHtml(info.fieldId, fp ? fp.name : info.name, { compact: true });
                    }
                }
                return escapeCpHtmlAttr(info.name || '') + badge;
            });
            namesEl.innerHTML = partsHtml.join(', ');
        } else {
            namesEl.innerText = '未選択';
        }
    }
    const detailsBtn = document.getElementById('cpCardDetailsBtn_' + planId);
    if (detailsBtn) {
        const isOpen = (document.getElementById('cpCardDetails_' + planId) || {}).style?.display === 'flex';
        const baseLbl = isOpen ? '詳細▴' : '詳細';
        detailsBtn.textContent = hasAnyFieldAlert ? (baseLbl + (fieldAlertHigh ? ' 🚨' : ' ⚠️')) : baseLbl;
    }

    if (!window.cpBulkPlanLoadInProgress) {
        setTimeout(() => { if (typeof syncAllRowHeights === 'function') syncAllRowHeights(); }, 50);
        if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
    }
}

let cpLoadProgressTimer = null;

function setCpPlanInteractionLocked(locked) {
    const surface = document.getElementById('cpPlanEditorSurface');
    if (!surface) return;
    surface.inert = !!locked;
    if (locked) surface.setAttribute('aria-busy', 'true');
    else surface.removeAttribute('aria-busy');
}

function setCpLoadProgress(percent, label, autoAdvanceTo) {
    const overlay = document.getElementById('cpLoadProgressOverlay');
    const bar = document.getElementById('cpLoadProgressBar');
    const labelEl = document.getElementById('cpLoadProgressLabel');
    const percentEl = document.getElementById('cpLoadProgressPercent');
    if (!overlay || !bar || !labelEl || !percentEl) return;

    if (cpLoadProgressTimer) {
        clearInterval(cpLoadProgressTimer);
        cpLoadProgressTimer = null;
    }

    let current = Math.max(0, Math.min(100, Math.round(percent)));
    setCpPlanInteractionLocked(true);
    overlay.style.display = 'flex';
    bar.style.background = '#4CAF50';
    bar.style.width = current + '%';
    labelEl.style.color = '#555';
    labelEl.textContent = label;
    percentEl.textContent = current + '%';
    const cancelBtn = document.getElementById('cpLoadProgressCancel');
    if (cancelBtn) cancelBtn.style.display = 'block';

    const cap = Number(autoAdvanceTo) || 0;
    if (cap > current) {
        // 見た目の進捗。実処理を待たせず、止まって見えないよう早めに動かす
        cpLoadProgressTimer = setInterval(() => {
            current = Math.min(cap, current + 1);
            bar.style.width = current + '%';
            percentEl.textContent = current + '%';
            if (current >= cap) {
                clearInterval(cpLoadProgressTimer);
                cpLoadProgressTimer = null;
            }
        }, 90);
    }
}

/** 端末キャッシュのマスタがあれば即適用（読込をサーバー待ちで塞がない） */
function applyCachedCultivationMasterIfAny_() {
    try {
        const cachedStr = localStorage.getItem('cpMasterDataCache');
        if (!cachedStr) return false;
        const cachedData = JSON.parse(cachedStr);
        if (!(cachedData && cachedData.crops)) return false;
        cpMasterData = cachedData;
        applyCultivationMasterData();
        return !!(cachedData.locations && cachedData.locations.length);
    } catch (e) {
        return false;
    }
}

/** 計画読込用: キャッシュ優先。無ければサーバー取得。あれば裏で最新化 */
async function ensureCultivationMasterForPlanLoad_(opts) {
    opts = opts || {};
    const hasCache = applyCachedCultivationMasterIfAny_()
        || !!(cpMasterData && cpMasterData.crops);
    if (hasCache) {
        if (!opts.deferRefresh && typeof fetchCultivationMaster === 'function') {
            Promise.resolve().then(() => fetchCultivationMaster()).catch(() => { });
        }
        return;
    }
    if (typeof fetchCultivationMaster === 'function') {
        await fetchCultivationMaster();
    }
}

function finishCpLoadProgress(success, label) {
    if (cpLoadProgressTimer) {
        clearInterval(cpLoadProgressTimer);
        cpLoadProgressTimer = null;
    }
    const overlay = document.getElementById('cpLoadProgressOverlay');
    const bar = document.getElementById('cpLoadProgressBar');
    const labelEl = document.getElementById('cpLoadProgressLabel');
    const percentEl = document.getElementById('cpLoadProgressPercent');
    if (!overlay || !bar || !labelEl || !percentEl) return;

    bar.style.width = '100%';
    bar.style.background = success ? '#4CAF50' : '#d32f2f';
    labelEl.style.color = success ? '#2e7d32' : '#c62828';
    labelEl.textContent = label || (success ? '読み込みが完了しました' : '読み込みに失敗しました');
    percentEl.textContent = success ? '100%' : 'エラー';
    const cancelBtn = document.getElementById('cpLoadProgressCancel');
    if (cancelBtn) cancelBtn.style.display = 'none';
    if (success) {
        // 完了メッセージを一瞬見せてから閉じる（読み込み中だったことが分かるように）
        setTimeout(() => {
            overlay.style.display = 'none';
            bar.style.width = '0%';
            setCpPlanInteractionLocked(false);
        }, 450);
    } else {
        setTimeout(() => {
            overlay.style.display = 'none';
            bar.style.width = '0%';
            setCpPlanInteractionLocked(false);
        }, 1800);
    }
}

function yieldCpLoadRender() {
    return new Promise(resolve => {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
        else setTimeout(resolve, 0);
    });
}

let cpLoadCancelled_ = false;
function cancelCpLoadProgress_() {
    cpLoadCancelled_ = true;
    if (typeof window.abortCallGAS === 'function') window.abortCallGAS('getCultivationPlans');
    finishCpLoadProgress(false, '読み込みを中止しました');
}
window.cancelCpLoadProgress_ = cancelCpLoadProgress_;

/** 読み込んだ計画から拠点を復元（同一計画内で最多の拠点を採用） */
function resolvePrimaryLocationFromPlans_(plans) {
    const counts = {};
    (plans || []).forEach(p => {
        const loc = String((p && p.location) || '').trim();
        if (!loc || loc === '未設定') return;
        counts[loc] = (counts[loc] || 0) + 1;
    });
    let best = '';
    let bestN = 0;
    Object.keys(counts).forEach(loc => {
        if (counts[loc] > bestN) {
            best = loc;
            bestN = counts[loc];
        }
    });
    return best;
}

function applyCpLocationFromLoadedPlans_(plans) {
    const loc = resolvePrimaryLocationFromPlans_(plans);
    if (!loc) return '';
    setChoiceValue('cpLocation', loc, true);
    return loc;
}

async function loadHistoryPlans(yearOverride, cropOverride, planTypeOverride, planNameOverride) {
    const year = (yearOverride != null && yearOverride !== '')
        ? yearOverride
        : (getCpVal('cpYear', true) || new Date().getFullYear());
    const crop = (cropOverride != null && cropOverride !== '')
        ? String(cropOverride)
        : getCpVal('cpCrop');
    const planType = (planTypeOverride != null && String(planTypeOverride).trim() !== '')
        ? (String(planTypeOverride).trim().indexOf('試作') === 0 ? '試作' : '本作')
        : (getCpPlanType() || '本作');
    const planName = (planNameOverride != null && String(planNameOverride).trim() !== '')
        ? String(planNameOverride).trim()
        : '';

    if (!crop) {
        alert("作物を選択してください。");
        finishCpLoadProgress(false, '作物が未選択です');
        return;
    }

    // 既存の行をクリア
    const tbody = document.getElementById('cpTableBody');
    if (tbody) tbody.innerHTML = '';
    const leftBody = document.getElementById('cpLeftBody');
    if (leftBody) leftBody.innerHTML = '';
    cpPlans = [];
    window.cpBulkPlanLoadInProgress = true;
    cpLoadCancelled_ = false;
    _cpMasterFetchPaused = true;
    if (typeof window.abortCallGAS === 'function') window.abortCallGAS('getCultivationMaster');

    const btn = document.querySelector('button[onclick="loadHistoryPlans()"]');
    let orgText = '📂 この条件で保存済み計画を読み込む';
    try {
        if (btn) {
            orgText = btn.innerHTML;
            btn.innerHTML = '読み込み中...';
            btn.disabled = true;
        }

        setCpLoadProgress(12, 'サーバーから計画を取得しています...', 42);
        const waitStarted = Date.now();
        const waitHint = setInterval(() => {
            if (cpLoadCancelled_) return;
            const sec = Math.max(1, Math.round((Date.now() - waitStarted) / 1000));
            const shown = Math.min(68, 42 + Math.floor(sec / 4));
            setCpLoadProgress(
                shown,
                'サーバーの応答を待っています…（' + sec + '秒）計画が多いと時間がかかります',
                Math.min(72, shown + 4)
            );
        }, 4000);
        let plans;
        try {
            plans = await callGAS('getCultivationPlans', {
                year: year,
                crop: crop,
                planType: planName ? '' : planType,
                planName: planName
            }, 0);
        } finally {
            clearInterval(waitHint);
        }
        if (cpLoadCancelled_) return;
        if (plans && Array.isArray(plans) && plans.length > 0) {
            plans.forEach((plan, index) => {
                if (!plan.id) {
                    plan.id = 'cp_' + Date.now() + '_' + index + '_' + Math.random().toString(36).substr(2, 6);
                }
            });
            cpPlans = plans;
            // 代表作物と作物一覧・作物ごとのパラメーターを復元
            const withCropList = plans.find(p => p && Array.isArray(p.planCrops) && p.planCrops.length);
            cpPlans.forEach(p => { if (p && !String(p.crop || '').trim()) p.crop = crop; });
            resetCpNormalCrops_([crop].concat(withCropList ? withCropList.planCrops : [], plans.map(p => p && p.crop)), crop);
            const yieldEvery = plans.length > 40 ? 30 : (plans.length > 15 ? 20 : 12);
            setCpLoadProgress(50, `計画を画面へ展開しています（0/${plans.length}件）`);
            for (let i = 0; i < plans.length; i++) {
                renderCpPlanRow(plans[i], { deferPostRender: true });
                if (i % yieldEvery === yieldEvery - 1 || i === plans.length - 1) {
                    setCpLoadProgress(50 + ((i + 1) / plans.length) * 30,
                        `計画を画面へ展開しています（${i + 1}/${plans.length}件）`);
                    await yieldCpLoadRender();
                }
            }
            applyCpColumnHighlights();

            // 各種数値を再計算・表示（進捗更新は間引き）
            setCpLoadProgress(82, `計算結果を反映しています（0/${cpPlans.length}件）`);
            const updateFn = (typeof window.updateRowParams === 'function')
                ? window.updateRowParams
                : (typeof updateRowParams === 'function' ? updateRowParams : null);
            for (let i = 0; i < cpPlans.length; i++) {
                if (updateFn) updateFn(cpPlans[i].id);
                if (i % yieldEvery === yieldEvery - 1 || i === cpPlans.length - 1) {
                    setCpLoadProgress(82 + ((i + 1) / cpPlans.length) * 12,
                        `計算結果を反映しています（${i + 1}/${cpPlans.length}件）`);
                    await yieldCpLoadRender();
                }
            }
            setCpLoadProgress(95, '画面を整えています...');
            if (typeof syncCpSemiAutoStepsFromPlans === 'function') {
                syncCpSemiAutoStepsFromPlans();
            }
            const loadedPlanName = plans.find(plan => plan && String(plan.planName || '').trim());
            const loadedPlanType = plans.find(plan => plan && String(plan.planType || '').trim());
            const resolvedName = planName
                || (loadedPlanName ? String(loadedPlanName.planName).trim() : '')
                || getCpDefaultPlanName(year, crop, planType);
            const resolvedType = loadedPlanType
                ? (String(loadedPlanType.planType).indexOf('試作') === 0 ? '試作' : '本作')
                : (/\s+試作\d*$/.test(resolvedName) ? '試作' : planType);
            setCpPlanType(resolvedType, false);
            setCpPlanName(resolvedName, {
                loaded: true,
                year: year,
                crop: crop
            });
            // 拠点復元（change発火は重いので後で軽く同期）
            const restoredLoc = resolvePrimaryLocationFromPlans_(plans);
            if (restoredLoc) {
                setChoiceValue('cpLocation', restoredLoc, false);
                window._cpPresetLocation = restoredLoc;
                cpPlans.forEach(p => { if (p) p.location = restoredLoc; });
            }
            cpLoadedPlanKey = buildCpPlanSaveKey(year, crop, resolvedName);
            // 計画名・拠点まで戻した状態を「元に戻す」の起点にする
            if (typeof resetCpEditHistory === 'function') resetCpEditHistory();
            updateCpSaveButtonLabel();
            try {
                cpLastProductionSig = JSON.stringify({
                    form: collectCpFormState(),
                    plans: collectCurrentCpPlansFromDom()
                });
            } catch (e) { }
            cpProductionSyncState = cpHasExecutedPlans_(plans)
                ? { status: 'executed', at: '', error: '' }
                : { status: 'saved', at: new Date().toISOString(), error: '' };
            if (typeof updateCpDraftStatusUI === 'function') updateCpDraftStatusUI();
            if (typeof ensureCpAddVarietyBtn === 'function') ensureCpAddVarietyBtn();
            if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
            try {
                syncLeftHeaderHeight();
                syncAllRowHeights();
            } catch (e) { }
            window.cpBulkPlanLoadInProgress = false;
            if (typeof refreshCpPlanLeftSummary === 'function') refreshCpPlanLeftSummary();
            if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
            if (typeof syncCpInitialSettingsForExistingCards_ === 'function') syncCpInitialSettingsForExistingCards_();
            if (window.PassionMapTempGuide) window.PassionMapTempGuide.onContextChanged();
            finishCpLoadProgress(true, `${plans.length}件の計画（${resolvedName}）を読み込みました`);
            if (typeof fetchCultivationMaster === 'function') {
                Promise.resolve().then(() => fetchCultivationMaster()).catch(() => { });
            }
            // 読み込み直後の自動レイアウトがスクロールを奪わないよう保護
            invalidateCpScrollPreserve_(2500);
            // グラフ・詳細レイアウトは完了表示のあとで調整
            Promise.resolve().then(async () => {
                try {
                    if (restoredLoc) {
                        const detail = typeof getLocationDetailByName === 'function'
                            ? getLocationDetailByName(restoredLoc) : null;
                        const climates = typeof getLocationClimates === 'function'
                            ? getLocationClimates(detail) : [];
                        if (typeof rebuildCpClimateOptions === 'function') {
                            rebuildCpClimateOptions(climates, climates.length === 1 ? climates[0] : '');
                        }
                        const hint = document.getElementById('cpLocationClimateHint');
                        if (hint && detail) {
                            const bits = [detail.prefecture, detail.city].filter(Boolean);
                            hint.style.color = '#2e7d32';
                            hint.textContent = climates.length
                                ? (bits.length
                                    ? `拠点設定: ${bits.join(' ')} → 産地「${climates.join('・')}」`
                                    : `拠点の産地「${climates.join('・')}」`)
                                : '';
                        }
                    }
                    if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
                    await waitForCpPlanLayoutReady();
                    invalidateCpScrollPreserve_(2000);
                } catch (e) { }
            });
        } else {
            resetCpNormalCrops_([crop]);
            finishCpLoadProgress(false, '保存済みの計画が見つかりませんでした');
            alert(planName
                ? `「${planName}」の保存済み計画は見つかりませんでした。`
                : `${year}年「${crop}」の${planType}計画は見つかりませんでした。`);
        }
    } catch (e) {
        if (cpLoadCancelled_) return;
        console.error("計画読み込みエラー", e);
        const msg = (e && e.message) ? String(e.message) : '';
        const timedOut = /タイムアウト/.test(msg) || (e && e.name === 'AbortError');
        finishCpLoadProgress(false, timedOut ? '計画の取得が時間切れになりました' : '計画の読み込みに失敗しました');
        alert(timedOut
            ? '計画の取得に時間がかかりすぎました。通信が混み合っているか、データが大きい可能性があります。もう一度お試しください。'
            : '計画の読み込みに失敗しました。');
    } finally {
        _cpMasterFetchPaused = false;
        window.cpBulkPlanLoadInProgress = false;
        if (btn) {
            btn.innerHTML = orgText;
            btn.disabled = false;
        }
    }
}

// --- History / Plan List Modal ---

async function deleteSavedCultivationGroup(year, crop, planType, planName) {
    const y = String(year || '').trim();
    const c = String(crop || '').trim();
    const t = String(planType || '').trim().indexOf('試作') === 0 ? '試作' : '本作';
    const n = String(planName || '').trim() || `${y}年 ${c} ${t}`;
    if (!y || !c) return;

    if (!confirm(`「${n}」を削除しますか？\n\n※同じ作物の他の計画（本作2や試作など）は残ります。元に戻せません。`)) {
        return;
    }

    const container = document.getElementById('historyListContainer');
    if (container) {
        container.innerHTML = '<div style="text-align: center; color: #666; font-size: 14px; padding: 20px;">削除中...</div>';
    }

    try {
        const res = await callGAS('deleteSavedCultivationPlans', {
            year: y,
            crop: c,
            planType: t,
            planName: n
        });
        if (!res || res.success === false) {
            alert((res && res.message) ? res.message : '削除に失敗しました');
            await showPlanListModal({ mode: currentPlanListMode });
            return;
        }
        // 端末キャッシュから即除外（保存後の裏同期で復活させない）
        removeCachedSavedPlanSummary_(y, c, n);
        try { removePendingPlanSave_(buildCpPlanSaveKey(y, c, n)); } catch (e) { }
        if (cpLoadedPlanKey === buildCpPlanSaveKey(y, c, n)) cpLoadedPlanKey = null;
        cpCropHarvestSummaryCache = null;
        alert(res.message || '削除しました');
        await showPlanListModal({ mode: currentPlanListMode });
    } catch (e) {
        alert('削除エラー: ' + (e && e.message ? e.message : e));
        await showPlanListModal({ mode: currentPlanListMode });
    }
}

window.deleteSavedCultivationGroup = deleteSavedCultivationGroup;

async function selectHistoryPlan(year, crop, planType, planName) {
    closePlanListModal();

    // メニューから計画一覧だけ開いた場合、栽培計画モーダルが閉じたままだと
    // 読み込んでも画面に何も出ないため、先に開く
    const modal = document.getElementById('cultivationPlanModal');
    if (!modal) {
        alert('栽培計画画面の読み込み中です。数秒待ってから再度お試しください。');
        return;
    }
    if (modal.style.display !== 'flex') {
        openCultivationPlanModal({ skipMasterFetch: true });
    }

    // マスタ取得より先にローディングを出す（「止まっている」ように見せない）
    setCpLoadProgress(4, '計画の読み込みを準備しています...', 18);

    // キャッシュ優先でマスタを用意（サーバー待ちで塞がない）
    try {
        await ensureCultivationMasterForPlanLoad_({ deferRefresh: true });
    } catch (e) { }
    setCpLoadProgress(10, '年度・作物をセットしています...', 20);

    // Set Year
    const yearSelect = document.getElementById('cpYear');
    if (yearSelect) {
        let foundYear = false;
        for (let i = 0; i < yearSelect.options.length; i++) {
            if (yearSelect.options[i].value == year) foundYear = true;
        }
        if (!foundYear) {
            const opt = document.createElement('option');
            opt.value = year;
            opt.text = year;
            yearSelect.appendChild(opt);
        }
        setChoiceValue('cpYear', year, false);
    }

    // Set Crop（手入力だった作物も選択肢へ記憶）
    if (crop) rememberCustomCrop(crop);
    const cropSelect = document.getElementById('cpCrop');
    if (cropSelect) {
        let foundCrop = false;
        for (let i = 0; i < cropSelect.options.length; i++) {
            if (cropSelect.options[i].value == crop) foundCrop = true;
        }
        if (!foundCrop) {
            const custom = document.getElementById('cpCrop_custom');
            if (custom) {
                cropSelect.value = 'custom';
                custom.style.display = 'block';
                custom.value = crop;
                refreshChoiceButtons('cpCrop');
            } else {
                setChoiceValue('cpCrop', crop, false);
            }
        } else {
            setChoiceValue('cpCrop', crop, false);
            const custom = document.getElementById('cpCrop_custom');
            if (custom) custom.style.display = 'none';
        }
    }

    // 品種リスト等の重い更新は読込後に回す（読込自体を優先）
    const resolvedType = String(planType || '').trim().indexOf('試作') === 0 ? '試作' : '本作';
    const resolvedName = String(planName || '').trim();
    setCpPlanType(resolvedType, false);
    if (resolvedName) setCpPlanName(resolvedName, { loaded: true, year: year, crop: crop });
    // フォーム値に依存せず、一覧で選んだ年度・作物・計画名を直接渡す
    await loadHistoryPlans(year, crop, resolvedType, resolvedName);
    Promise.resolve().then(() => {
        try {
            if (typeof updateVarietyList === 'function') updateVarietyList();
            if (typeof checkCroptypeDB === 'function') checkCroptypeDB();
            if (typeof onCpCropChangedForCost === 'function') onCpCropChangedForCost();
            if (typeof scheduleRefreshCpWorkSchedulePanel === 'function') scheduleRefreshCpWorkSchedulePanel();
        } catch (e) { }
    });
}
window.selectHistoryPlan = selectHistoryPlan;
window.loadHistoryPlans = loadHistoryPlans;

/** AI送信用: 画像を縮小・JPEG圧縮してトークン/転送量を抑える（PDF等はそのまま） */
function compressFileForAI(file, maxSide = 1600, quality = 0.72) {
    return new Promise((resolve, reject) => {
        if (!file.type || !file.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onload = function (e) {
                const dataUrl = e.target.result;
                resolve({
                    base64Data: dataUrl.split(',')[1],
                    mimeType: dataUrl.substring(dataUrl.indexOf(':') + 1, dataUrl.indexOf(';')),
                    fileName: file.name,
                    fileType: file.type
                });
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
            return;
        }

        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = function () {
            URL.revokeObjectURL(url);
            let w = img.naturalWidth || img.width;
            let h = img.naturalHeight || img.height;
            const scale = Math.min(1, maxSide / Math.max(w, h));
            w = Math.round(w * scale);
            h = Math.round(h * scale);
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);
            const dataUrl = canvas.toDataURL('image/jpeg', quality);
            resolve({
                base64Data: dataUrl.split(',')[1],
                mimeType: 'image/jpeg',
                fileName: file.name.replace(/\.\w+$/, '.jpg'),
                fileType: 'image/jpeg'
            });
        };
        img.onerror = function () {
            URL.revokeObjectURL(url);
            reject(new Error('画像の読み込みに失敗しました: ' + file.name));
        };
        img.src = url;
    });
}

async function executeAICropExtraction() {
    const fileInput = document.getElementById('crFile');
    const climateSelect = document.getElementById('crClimate');
    const loadingDiv = document.getElementById('crAILoading');

    if (!fileInput.files || fileInput.files.length === 0) {
        alert("関連資料（画像やPDF）を選択してください。");
        return;
    }

    const climate = climateSelect.value || '一般地';
    const allFiles = Array.from(fileInput.files);
    const MAX_AI_FILES = 3;
    const files = allFiles.slice(0, MAX_AI_FILES);
    if (allFiles.length > MAX_AI_FILES) {
        alert(`トークン節約のため、先頭${MAX_AI_FILES}ファイルのみAI解析します（選択: ${allFiles.length}件）。`);
    }

    loadingDiv.style.display = 'block';

    try {
        const fileDataArray = await Promise.all(files.map(f => compressFileForAI(f)));

        try {
            const res = await callGAS('parseCropImageWithGemini', {
                files: fileDataArray,
                climate: climate
            });
            loadingDiv.style.display = 'none';
            if (res) {
                applyAICropExtractionResult(res);
            } else {
                alert("AI解析に失敗しました。データがありません。");
            }
        } catch (err) {
            loadingDiv.style.display = 'none';
            alert("AI解析中にエラーが発生しました: " + err.message);
        }
    } catch (err) {
        loadingDiv.style.display = 'none';
        alert("ファイルの読み込みに失敗しました。");
    }
}

function applyAICropExtractionResult(data) {
    if (!data) return;

    const mapPeriodToIndex = (month, period) => {
        let mIdx = parseInt(month);
        if (isNaN(mIdx) || mIdx < 1 || mIdx > 12) return -1;
        let baseMonthIndex = mIdx - 1;

        let pOffset = 0; // 上前
        if (period && period.includes('中')) pOffset = 2; // 中前
        else if (period && period.includes('下')) pOffset = 4; // 下前

        return baseMonthIndex * 6 + pOffset;
    };

    const table = document.getElementById('crTable');
    if (!table) return;

    // reset all
    const allTds = table.querySelectorAll('td[data-month-index]');
    allTds.forEach(td => {
        td.dataset.task = '';
        const div = td.querySelector('div');
        if (div) div.style.background = 'transparent';
    });

    // Auto-fill crop, climate, variety if present
    if (data.crop) {
        let crCrop = document.getElementById('crCrop');
        if (crCrop) {
            let found = false;
            for (let i = 0; i < crCrop.options.length; i++) {
                if (crCrop.options[i].text === data.crop || crCrop.options[i].value === data.crop) {
                    found = true;
                    break;
                }
            }
            if (!found) {
                let opt = document.createElement('option');
                opt.value = data.crop;
                opt.text = data.crop;
                crCrop.add(opt);
            }
            setChoiceValue('crCrop', data.crop, false);
        }
    }

    if (data.climate) {
        let crClimate = document.getElementById('crClimate');
        if (crClimate) {
            for (let i = 0; i < crClimate.options.length; i++) {
                if (crClimate.options[i].text.includes(data.climate) || crClimate.options[i].value.includes(data.climate)) {
                    setChoiceValue('crClimate', crClimate.options[i].value, false);
                    break;
                }
            }
        }
    }

    if (data.variety) {
        setCrVariety(data.variety);
    }

    if (data.characteristics) {
        const crop = document.getElementById('crCrop') ? document.getElementById('crCrop').value : '';
        const tags = parseCharacteristicsList(data.characteristics);
        if (crop && tags.length > 0) {
            registerCharacteristicsForCrop(crop, tags);
        }
        setSelectedCharacteristics(tags);
    } else {
        renderCharacteristicButtons();
    }

    if (data.maker) {
        setSelectedMaker(data.maker);
    } else {
        renderMakerButtons();
    }
    if (data.grainCount !== undefined && data.grainCount !== null) {
        setGrainTypeValue('crGrainCount', 'crGrainCountBtns', data.grainCount, { accent: '#FF9800', accentDark: '#EF6C00' });
    }

    // Process multiple types if available
    if (data.types && Array.isArray(data.types) && data.types.length > 0) {
        const fileInput = document.getElementById('crFile');
        const files = fileInput && fileInput.files ? Array.from(fileInput.files) : [];

        const processPayloads = (fileDataArray) => {
            data.types.forEach(t => {
                let maxLen = 1;
                if (t.sowing && Array.isArray(t.sowing)) maxLen = Math.max(maxLen, t.sowing.length);
                if (t.planting && Array.isArray(t.planting)) maxLen = Math.max(maxLen, t.planting.length);
                if (t.harvesting && Array.isArray(t.harvesting)) maxLen = Math.max(maxLen, t.harvesting.length);

                for (let idx = 0; idx < maxLen; idx++) {
                    let s_arr = [];
                    let p_arr = [];
                    let h_arr = [];

                    if (t.sowing && Array.isArray(t.sowing) && t.sowing[idx]) {
                        let item = t.sowing[idx];
                        let startIdx = mapPeriodToIndex(item.start_month, item.start_period);
                        let endIdx = mapPeriodToIndex(item.end_month, item.end_period);
                        if (endIdx < startIdx && endIdx !== -1) endIdx += 12 * 6;
                        if (startIdx >= 0 && endIdx >= startIdx) {
                            for (let i = startIdx; i <= endIdx + 1; i++) {
                                s_arr.push(i);
                            }
                        } else if (item.month) {
                            // Fallback for old format
                            let mappedIdx = mapPeriodToIndex(item.month, item.period);
                            if (mappedIdx >= 0) s_arr.push(mappedIdx);
                        }
                    }
                    if (t.planting && Array.isArray(t.planting) && t.planting[idx]) {
                        let item = t.planting[idx];
                        let startIdx = mapPeriodToIndex(item.start_month, item.start_period);
                        let endIdx = mapPeriodToIndex(item.end_month, item.end_period);
                        if (endIdx < startIdx && endIdx !== -1) endIdx += 12 * 6;
                        if (startIdx >= 0 && endIdx >= startIdx) {
                            for (let i = startIdx; i <= endIdx + 1; i++) {
                                p_arr.push(i);
                            }
                        } else if (item.month) {
                            // Fallback for old format
                            let mappedIdx = mapPeriodToIndex(item.month, item.period);
                            if (mappedIdx >= 0) p_arr.push(mappedIdx);
                        }
                    }
                    if (t.harvesting && Array.isArray(t.harvesting) && t.harvesting[idx]) {
                        let item = t.harvesting[idx];
                        let startIdx = mapPeriodToIndex(item.start_month, item.start_period);
                        let endIdx = mapPeriodToIndex(item.end_month, item.end_period);
                        if (endIdx < startIdx && endIdx !== -1) endIdx += 12 * 6;
                        if (startIdx >= 0 && endIdx >= startIdx) {
                            for (let i = startIdx; i <= endIdx + 1; i++) {
                                h_arr.push(i);
                            }
                        }
                    }

                    const payload = {
                        crop: document.getElementById('crCrop') ? document.getElementById('crCrop').value : '',
                        variety: getCrVariety() || (document.getElementById('crVariety') ? document.getElementById('crVariety').value : ''),
                        season: '',
                        climate: document.getElementById('crClimate') ? document.getElementById('crClimate').value : '',
                        characteristics: getSelectedCharacteristics(),
                        maker: getSelectedMaker(),
                        grainCount: getGrainTypeValue('crGrainCount'),
                        harvestSeason: '',
                        sowing: s_arr,
                        planting: p_arr,
                        harvesting: h_arr,
                        files: fileDataArray // Array of {base64Data, mimeType, fileName, fileType}
                    };
                    crPendingCroptypes.push(payload);
                } // End for loop
            });
            renderCrPendingList();
            alert(`AIによる自動入力が完了し、作型をリストに追加しました。不要な作型は「削除」してください。`);
        };

        if (files.length > 0) {
            const filePromises = files.map(file => {
                return new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = function (e) {
                        const dataUrl = e.target.result;
                        const base64Data = dataUrl.split(',')[1];
                        resolve({
                            base64Data: base64Data,
                            mimeType: dataUrl.substring(dataUrl.indexOf(':') + 1, dataUrl.indexOf(';')),
                            fileName: file.name,
                            fileType: file.type
                        });
                    };
                    reader.onerror = reject;
                    reader.readAsDataURL(file);
                });
            });
            Promise.all(filePromises).then(fileDataArray => {
                processPayloads(fileDataArray);
            }).catch(err => {
                console.error("File read error:", err);
                processPayloads([]);
            });
        } else {
            processPayloads([]);
        }
    } else {
        // Fallback for single format
        // Apply sowing
        if (data.sowing && Array.isArray(data.sowing)) {
            data.sowing.forEach(item => {
                let startIdx = mapPeriodToIndex(item.start_month, item.start_period);
                let endIdx = mapPeriodToIndex(item.end_month, item.end_period);
                if (endIdx < startIdx && endIdx !== -1) endIdx += 12 * 6;
                if (startIdx >= 0 && endIdx >= startIdx) {
                    for (let i = startIdx; i <= endIdx + 1; i++) {
                        let td = table.querySelector(`td[data-month-index="${i}"]`);
                        if (td) {
                            td.dataset.task = 'sowing';
                            td.querySelector('div').style.background = '#8D6E63';
                        }
                    }
                } else if (item.month) {
                    let idx = mapPeriodToIndex(item.month, item.period);
                    if (idx >= 0) {
                        let td = table.querySelector(`td[data-month-index="${idx}"]`);
                        if (td) {
                            td.dataset.task = 'sowing';
                            td.querySelector('div').style.background = '#8D6E63';
                        }
                    }
                }
            });
        }

        // Apply planting
        if (data.planting && Array.isArray(data.planting)) {
            data.planting.forEach(item => {
                let startIdx = mapPeriodToIndex(item.start_month, item.start_period);
                let endIdx = mapPeriodToIndex(item.end_month, item.end_period);
                if (endIdx < startIdx && endIdx !== -1) endIdx += 12 * 6;
                if (startIdx >= 0 && endIdx >= startIdx) {
                    for (let i = startIdx; i <= endIdx + 1; i++) {
                        let td = table.querySelector(`td[data-month-index="${i}"]`);
                        if (td) {
                            td.dataset.task = 'planting';
                            td.querySelector('div').style.background = '#4CAF50';
                        }
                    }
                } else if (item.month) {
                    let idx = mapPeriodToIndex(item.month, item.period);
                    if (idx >= 0) {
                        let td = table.querySelector(`td[data-month-index="${idx}"]`);
                        if (td) {
                            td.dataset.task = 'planting';
                            td.querySelector('div').style.background = '#4CAF50';
                        }
                    }
                }
            });
        }

        // Apply harvesting
        if (data.harvesting && Array.isArray(data.harvesting)) {
            data.harvesting.forEach(item => {
                let startIdx = mapPeriodToIndex(item.start_month, item.start_period);
                let endIdx = mapPeriodToIndex(item.end_month, item.end_period);

                if (endIdx < startIdx && endIdx !== -1) {
                    endIdx += 12 * 6; // next year
                }

                if (startIdx >= 0 && endIdx >= startIdx) {
                    for (let i = startIdx; i <= endIdx + 1; i++) { // Include upper bound + 1 to cover "後" half of the period
                        let td = table.querySelector(`td[data-month-index="${i}"]`);
                        if (td) {
                            td.dataset.task = 'harvesting';
                            td.querySelector('div').style.background = '#FF9800';
                        }
                    }
                }
            });
        }

        alert("AIによる自動入力が完了しました。はみ出た箇所や不足箇所を微調整してください。");
    }
}

const CP_EXT_SHEET_URL_KEY = 'cpExternalSheetUrl';
const CP_EXT_SHEET_DEFAULT_URL = 'https://docs.google.com/spreadsheets/d/1bna_GwP7Zn-n525ox9Jxu7Z6Z3Hp90bbnJa6VP7qPlU/edit?gid=592303438#gid=592303438';

function initCpExternalSheetUrl_() {
    const urlEl = document.getElementById('cpExternalSheetUrl');
    if (!urlEl) return;
    if (urlEl.value && urlEl.value.trim()) return;
    try {
        const saved = localStorage.getItem(CP_EXT_SHEET_URL_KEY);
        urlEl.value = saved || CP_EXT_SHEET_DEFAULT_URL;
    } catch (e) {
        urlEl.value = CP_EXT_SHEET_DEFAULT_URL;
    }
}

function getCpExternalSheetUrl_() {
    const urlEl = document.getElementById('cpExternalSheetUrl');
    const url = (urlEl && urlEl.value.trim()) || CP_EXT_SHEET_DEFAULT_URL;
    if (urlEl) urlEl.value = url;
    try { localStorage.setItem(CP_EXT_SHEET_URL_KEY, url); } catch (e) { }
    return url;
}

function setCpExternalSheetStatus_(text, color) {
    const el = document.getElementById('cpExternalSheetStatus');
    if (!el) return;
    el.style.color = color || '#666';
    el.textContent = text || '';
}

function applyImportedCpPlans_(importedPlans, crop) {
    if (!importedPlans || !importedPlans.length) {
        setCpExternalSheetStatus_('読み込める品種がありません（R列に播種枚数がある行のみ）', '#c62828');
        return;
    }
    if (typeof rememberCustomCrop === 'function') rememberCustomCrop(crop);
    setChoiceValue('cpCrop', crop, true);

    // 取り込む作物の作付けだけを入れ替える（ほかの作物は残す）
    cpPlans.filter(p => p && (!String(p.variety || '').trim() || String(p.crop || '').trim() === crop))
        .forEach(p => removeCpPlanRow(p.id, { silentHistory: true }));

    const location = getCpVal('cpLocation');
    const fieldCondition = getCpVal('cpFieldCondition') || '露地';
    const holes = getCpVal('cpTrayHoles', true) || 128;
    const rows = getCpVal('cpRows', true) || 1;
    const pSpace = getCpVal('cpPlantSpacing', true) || 30;
    const rSpace = getCpVal('cpRidgeSpacing', true) || 150;
    const yieldPerPlant = getCpVal('cpYieldPerPlant', true) || 1;
    const itemsPerPack = getCpVal('cpItemsPerPack', true) || 1;
    const yieldRate = getCpVal('cpYieldRate', true) || 0.9;
    const seedlingSuccess = getCpVal('cpSeedlingSuccess', true) || 0.9;

    importedPlans.forEach((imp, idx) => {
        const plan = {
            id: 'plan_imp_' + Date.now() + '_' + idx + '_' + Math.floor(Math.random() * 1000),
            location: location,
            crop: crop,
            variety: String(imp.variety || '').trim(),
            fieldCondition: fieldCondition,
            holes: holes,
            rows: rows,
            pSpace: pSpace,
            rSpace: rSpace,
            yieldPerPlant: yieldPerPlant,
            itemsPerPack: itemsPerPack,
            areaA: Number(imp.areaA) || 0,
            trays: Number(imp.trays) || 0,
            yieldRate: yieldRate,
            seedlingSuccess: seedlingSuccess,
            harvestRatios: [],
            yield: 0,
            inputMode: 'area',
            tasks: imp.tasks || { sowing: [], planting: [], harvesting: [] }
        };
        if (typeof registerVarietyCandidateLocal === 'function') {
            registerVarietyCandidateLocal(crop, plan.variety, [], plan.tasks);
        }
        cpPlans.push(plan);
        const defer = idx < importedPlans.length - 1;
        renderCpPlanRow(plan, defer ? { deferPostRender: true } : undefined);
    });

    if (typeof applyCpColumnHighlights === 'function') applyCpColumnHighlights();
    renderCpNormalCropUi_();
    cpPlans.forEach(plan => {
        if (typeof updateRowCalculations === 'function') updateRowCalculations(plan.id);
        if (typeof updateVarietyCardFieldsDisplay === 'function') updateVarietyCardFieldsDisplay(plan.id);
        if (typeof syncCpSemiAutoStepForPlan === 'function') syncCpSemiAutoStepForPlan(plan.id);
    });
    if (typeof updateCpSemiAutoHint === 'function') updateCpSemiAutoHint();
    if (typeof ensureCpAddVarietyBtn === 'function') ensureCpAddVarietyBtn();
    if (typeof refreshCpVarietyOrdinals === 'function') refreshCpVarietyOrdinals();
    if (typeof scheduleSyncAllRowHeights === 'function') scheduleSyncAllRowHeights(50);
    if (typeof pushCpEditHistory === 'function') pushCpEditHistory();
    if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
    if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
    if (typeof setCpInitialSettingsOpen === 'function') setCpInitialSettingsOpen(false);
}

async function importCpFromExternalSheet() {
    const crop = String(getCpVal('cpCrop') || '').trim();
    if (!crop) {
        alert('作物を選択または入力してください。シートタブ名と一致させてください。');
        return;
    }
    const url = getCpExternalSheetUrl_();
    setCpExternalSheetStatus_('インポート中…', '#1565c0');
    try {
        const res = await callGAS('importCultivationPlanFromExternalSheet', {
            crop: crop,
            spreadsheetUrl: url
        });
        if (!res || !res.success) {
            const msg = (res && res.message) || 'インポートに失敗しました';
            alert(msg);
            setCpExternalSheetStatus_(msg, '#c62828');
            return;
        }
        applyImportedCpPlans_(res.plans, crop);
        setCpExternalSheetStatus_(
            (res.count || 0) + '品種をインポートしました（シート: ' + (res.sheetName || crop) + '）',
            '#2e7d32'
        );
    } catch (e) {
        const msg = e && e.message ? e.message : String(e);
        alert('インポートエラー: ' + msg);
        setCpExternalSheetStatus_(msg, '#c62828');
    }
}

async function exportCpToExternalSheet() {
    const crop = String(getCpVal('cpCrop') || '').trim();
    if (!crop) {
        alert('作物を選択または入力してください。');
        return;
    }
    const plans = (typeof collectCurrentCpPlansFromDom === 'function'
        ? collectCurrentCpPlansFromDom()
        : (cpPlans || []))
        .filter(p => p && String(p.variety || '').trim() && (String(p.crop || '').trim() || crop) === crop);
    if (!plans.length) {
        alert('「' + crop + '」のエクスポートする品種がありません。品種名を入力してください。');
        return;
    }
    const url = getCpExternalSheetUrl_();
    setCpExternalSheetStatus_('エクスポート中…', '#1565c0');
    try {
        const res = await callGAS('exportCultivationPlanToExternalSheet', {
            crop: crop,
            spreadsheetUrl: url,
            plans: plans
        });
        if (!res || !res.success) {
            const msg = (res && res.message) || 'エクスポートに失敗しました';
            alert(msg);
            setCpExternalSheetStatus_(msg, '#c62828');
            return;
        }
        const sheetName = res.sheetName || crop;
        const msg = res.message || ('シート「' + sheetName + '」へ' + (res.count || plans.length) + '品種を書き出しました');
        setCpExternalSheetStatus_(msg, '#2e7d32');
        if (res.spreadsheetUrl && confirm(msg + '\n\nスプレッドシートを開きますか？')) {
            window.open(res.spreadsheetUrl, '_blank');
        }
    } catch (e) {
        const msg = e && e.message ? e.message : String(e);
        alert('エクスポートエラー: ' + msg);
        setCpExternalSheetStatus_(msg, '#c62828');
    }
}

window.importCpFromExternalSheet = importCpFromExternalSheet;
window.exportCpToExternalSheet = exportCpToExternalSheet;




// =============================================================================
// 🌱 栽培計画 シンプルモード（目標売上・上限面積・上限作業時間からの理想作型AIシミュレーション）
// =============================================================================

/** 主要野菜の基準ベンチマーク（単価・10a標準収量・10a標準作業工数・栽培パラメータ） */
const CROP_DEFAULT_BENCHMARKS = {
    'キャベツ': { price: 160, yieldPer10a: 3200, hoursPer10a: 65, holes: 128, rows: 2, pSpace: 35, rSpace: 65, yieldPerPlant: 1, itemsPerPack: 1 },
    'ブロッコリー': { price: 180, yieldPer10a: 2800, hoursPer10a: 75, holes: 128, rows: 2, pSpace: 35, rSpace: 65, yieldPerPlant: 1, itemsPerPack: 1 },
    'ネギ': { price: 200, yieldPer10a: 2600, hoursPer10a: 90, holes: 200, rows: 1, pSpace: 5, rSpace: 90, yieldPerPlant: 1, itemsPerPack: 3 },
    'レタス': { price: 150, yieldPer10a: 3500, hoursPer10a: 70, holes: 128, rows: 2, pSpace: 30, rSpace: 60, yieldPerPlant: 1, itemsPerPack: 1 },
    'トマト': { price: 280, yieldPer10a: 5000, hoursPer10a: 200, holes: 72, rows: 1, pSpace: 45, rSpace: 120, yieldPerPlant: 25, itemsPerPack: 4 },
    'ミニトマト': { price: 220, yieldPer10a: 4500, hoursPer10a: 220, holes: 72, rows: 1, pSpace: 45, rSpace: 120, yieldPerPlant: 150, itemsPerPack: 15 },
    'キュウリ': { price: 180, yieldPer10a: 4800, hoursPer10a: 180, holes: 72, rows: 1, pSpace: 50, rSpace: 120, yieldPerPlant: 30, itemsPerPack: 3 },
    'ナス': { price: 220, yieldPer10a: 4200, hoursPer10a: 160, holes: 72, rows: 1, pSpace: 60, rSpace: 150, yieldPerPlant: 40, itemsPerPack: 3 },
    'トウモロコシ': { price: 160, yieldPer10a: 2500, hoursPer10a: 50, holes: 128, rows: 2, pSpace: 30, rSpace: 75, yieldPerPlant: 1, itemsPerPack: 1 },
    'ニンジン': { price: 140, yieldPer10a: 3500, hoursPer10a: 60, holes: 200, rows: 3, pSpace: 12, rSpace: 60, yieldPerPlant: 1, itemsPerPack: 3 },
    'ダイコン': { price: 140, yieldPer10a: 2600, hoursPer10a: 55, holes: 128, rows: 2, pSpace: 25, rSpace: 60, yieldPerPlant: 1, itemsPerPack: 1 },
    'ジャガイモ': { price: 160, yieldPer10a: 2400, hoursPer10a: 50, holes: 72, rows: 1, pSpace: 30, rSpace: 75, yieldPerPlant: 8, itemsPerPack: 5 },
    'サツマイモ': { price: 180, yieldPer10a: 2200, hoursPer10a: 55, holes: 72, rows: 1, pSpace: 30, rSpace: 80, yieldPerPlant: 5, itemsPerPack: 3 },
    'タマネギ': { price: 130, yieldPer10a: 4000, hoursPer10a: 65, holes: 288, rows: 4, pSpace: 12, rSpace: 120, yieldPerPlant: 1, itemsPerPack: 3 },
    'ホウレンソウ': { price: 150, yieldPer10a: 3000, hoursPer10a: 80, holes: 200, rows: 4, pSpace: 8, rSpace: 120, yieldPerPlant: 1, itemsPerPack: 5 },
    'コマツナ': { price: 130, yieldPer10a: 3200, hoursPer10a: 75, holes: 200, rows: 4, pSpace: 8, rSpace: 120, yieldPerPlant: 1, itemsPerPack: 5 },
    'ハクサイ': { price: 180, yieldPer10a: 2000, hoursPer10a: 60, holes: 128, rows: 2, pSpace: 40, rSpace: 65, yieldPerPlant: 1, itemsPerPack: 1 },
    'ピーマン': { price: 170, yieldPer10a: 3800, hoursPer10a: 150, holes: 72, rows: 1, pSpace: 50, rSpace: 120, yieldPerPlant: 60, itemsPerPack: 5 },
    'エダマメ': { price: 200, yieldPer10a: 2000, hoursPer10a: 65, holes: 128, rows: 2, pSpace: 25, rSpace: 60, yieldPerPlant: 1, itemsPerPack: 1 }
};

/** 主要作物の内蔵デフォルト作型ライブラリ（播種・定植・収穫の半旬インデックス: 0=1月上前, 5=1月下後 ... 71=12月下後） */
const CROP_DEFAULT_CROPTYPES = {
    'キャベツ': [
        {
            name: '春まき初夏どり',
            season: '春作',
            variety: '初恋',
            sowing: [7, 8],          // 2月中旬〜下旬
            planting: [15, 16],      // 3月下旬〜4月上旬
            harvesting: [30, 31, 32, 33, 34], // 6月上旬〜6月下旬
            months: [5, 6]           // 6月, 7月
        },
        {
            name: '夏まき年内どり（秋作）',
            season: '秋作',
            variety: '彩音',
            sowing: [37, 38],        // 7月上旬〜中旬
            planting: [43, 44],      // 8月上旬〜中旬
            harvesting: [57, 58, 59, 60, 61], // 10月下旬〜11月下旬
            months: [9, 10, 11]      // 10月, 11月, 12月
        },
        {
            name: '夏秋まき冬春どり（越冬作）',
            season: '冬作',
            variety: '冬藍',
            sowing: [46, 47],        // 8月下旬〜9月上旬
            planting: [53, 54],      // 9月下旬〜10月上旬
            harvesting: [66, 67, 68, 69, 70, 71, 0, 1, 2, 3], // 12月〜翌2月
            months: [11, 0, 1]       // 12月, 1月, 2月
        }
    ],
    'ブロッコリー': [
        {
            name: '初夏どり作型',
            season: '春作',
            variety: 'おはよう',
            sowing: [7, 8],
            planting: [14, 15],
            harvesting: [28, 29, 30, 31],
            months: [4, 5]
        },
        {
            name: '秋どり作型',
            season: '秋作',
            variety: 'ピクセル',
            sowing: [38, 39],
            planting: [44, 45],
            harvesting: [58, 59, 60, 61],
            months: [9, 10]
        },
        {
            name: '冬どり作型',
            season: '冬作',
            variety: 'グランドーム',
            sowing: [45, 46],
            planting: [51, 52],
            harvesting: [65, 66, 67, 68, 69, 70],
            months: [10, 11, 0]
        }
    ],
    'ネギ': [
        {
            name: '夏秋どり（春植え）',
            season: '夏秋作',
            variety: '夏扇4号',
            sowing: [6, 7],
            planting: [20, 21],
            harvesting: [42, 43, 44, 45, 46, 47, 48, 49],
            months: [6, 7, 8]
        },
        {
            name: '秋冬・越冬どり（初夏植え）',
            season: '秋冬作',
            variety: 'ホワイトスター',
            sowing: [14, 15],
            planting: [32, 33],
            harvesting: [58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69],
            months: [9, 10, 11, 0]
        }
    ],
    'レタス': [
        {
            name: '春どり作型',
            season: '春作',
            variety: 'サリナス',
            sowing: [4, 5],
            planting: [13, 14],
            harvesting: [24, 25, 26, 27],
            months: [3, 4]
        },
        {
            name: '初夏どり作型',
            season: '初夏作',
            variety: 'シスコ',
            sowing: [12, 13],
            planting: [20, 21],
            harvesting: [30, 31, 32, 33],
            months: [5, 6]
        },
        {
            name: '秋どり作型',
            season: '秋作',
            variety: 'オリンピア',
            sowing: [43, 44],
            planting: [49, 50],
            harvesting: [58, 59, 60, 61],
            months: [9, 10]
        },
        {
            name: '冬どり作型',
            season: '冬作',
            variety: 'エクシード',
            sowing: [52, 53],
            planting: [58, 59],
            harvesting: [68, 69, 70, 71, 0, 1],
            months: [11, 0]
        }
    ],
    'トマト': [
        {
            name: '夏秋どり作型（露地・雨よけ）',
            season: '夏秋作',
            variety: '桃太郎ホープ',
            sowing: [10, 11],
            planting: [22, 23],
            harvesting: [38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53],
            months: [6, 7, 8, 9]
        }
    ],
    'キュウリ': [
        {
            name: '春夏どり作型',
            season: '春夏作',
            variety: '夏すずみ',
            sowing: [15, 16],
            planting: [23, 24],
            harvesting: [33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43],
            months: [5, 6, 7]
        },
        {
            name: '秋どり作型',
            season: '秋作',
            variety: 'よしなり',
            sowing: [37, 38],
            planting: [43, 44],
            harvesting: [50, 51, 52, 53, 54, 55, 56, 57],
            months: [8, 9]
        }
    ],
    'トウモロコシ': [
        {
            name: '初夏どり作型',
            season: '初夏作',
            variety: 'ゴールドラッシュ',
            sowing: [14, 15],
            planting: [20, 21],
            harvesting: [34, 35, 36, 37],
            months: [5, 6]
        },
        {
            name: '夏どり作型',
            season: '夏作',
            variety: '味来',
            sowing: [24, 25],
            planting: [29, 30],
            harvesting: [41, 42, 43, 44],
            months: [6, 7]
        }
    ],
    'タマネギ': [
        {
            name: '秋まき初夏どり（標準作型）',
            season: '秋作',
            variety: 'ターザン',
            sowing: [49, 50],
            planting: [61, 62],
            harvesting: [28, 29, 30, 31, 32, 33],
            months: [4, 5]
        }
    ],
    'ハクサイ': [
        {
            name: '秋どり作型',
            season: '秋作',
            variety: 'きらぼし65',
            sowing: [43, 44],
            planting: [49, 50],
            harvesting: [61, 62, 63, 64],
            months: [10, 11]
        },
        {
            name: '冬どり作型',
            season: '冬作',
            variety: '黄ごころ85',
            sowing: [46, 47],
            planting: [52, 53],
            harvesting: [67, 68, 69, 70, 71, 0],
            months: [11, 0]
        }
    ]
};

let _cpSimpleModeInitialized = false;
window._cpSimpleSimResult = null;
window._cpSimpleCropResults = {};
let _cpSimpleSelectedCrops = ['キャベツ'];

/** シンプルモードUIの初期化 */
function initCpSimpleMode() {
    buildCpSimpleCropSelect_();
    buildCpSimpleMonthsGrid_();
    if (typeof onCpSimpleWorkTimeChanged === 'function') onCpSimpleWorkTimeChanged();
    populateCpSimpleYearAndLocation_();

    // 圃場が選択されていれば上限面積に自動反映
    const attach = window.cpPendingFieldAttach;
    if (attach && attach.areaA > 0) {
        const areaInp = document.getElementById('cpSimpleMaxArea');
        if (areaInp && (!areaInp.value || Number(areaInp.value) === 100)) {
            areaInp.value = Math.round(Number(attach.areaA) * 10) / 10;
        }
    }

    // 基本設定の作物が既に選ばれていれば反映
    const currentCrop = (typeof getCpVal === 'function') ? getCpVal('cpCrop') : '';
    if (currentCrop) {
        _cpSimpleSelectedCrops = getCpPlanCropList_();
    } else {
        if (!_cpSimpleSelectedCrops || !_cpSimpleSelectedCrops.length) {
            _cpSimpleSelectedCrops = ['キャベツ'];
        }
    }
    renderCpSimpleSelectedCropsUI();
    onCpSimpleSelectedCropsChanged();

    // 目標売上が空なら、例として年間600万円（月50万）をセットしてすぐにシミュレーションできる状態にする
    const anyFilled = checkAnyCpSimpleMonthFilled_();
    if (!anyFilled) {
        const annInp = document.getElementById('cpSimpleAnnualInput');
        if (annInp) annInp.value = '600';
        applyCpSimpleSalesDistribution('season');
    }

    _cpSimpleModeInitialized = true;
}
window.initCpSimpleMode = initCpSimpleMode;

/** クイックモードの年度・拠点セレクトの初期化と同期 */
function populateCpSimpleYearAndLocation_() {
    // 1. 年度の初期化・同期
    const mainYear = (typeof getCpVal === 'function' ? getCpVal('cpYear') : '') || new Date().getFullYear();
    const simpleYearSel = document.getElementById('cpSimpleYear');
    if (simpleYearSel) {
        if (!Array.from(simpleYearSel.options).some(o => String(o.value) === String(mainYear))) {
            const opt = document.createElement('option');
            opt.value = mainYear;
            opt.textContent = mainYear + '年';
            simpleYearSel.appendChild(opt);
        }
        simpleYearSel.value = String(mainYear);
    }

    // 2. 拠点の初期化・同期
    const mainLoc = (typeof getCpVal === 'function' ? getCpVal('cpLocation') : '') || '';
    const simpleLocSel = document.getElementById('cpSimpleLocation');
    if (simpleLocSel) {
        const locations = [];
        if (typeof cpMasterData !== 'undefined' && cpMasterData && Array.isArray(cpMasterData.locations)) {
            cpMasterData.locations.forEach(loc => {
                const name = (typeof loc === 'object') ? (loc.name || loc.location) : loc;
                if (name && !locations.includes(name)) locations.push(name);
            });
        }
        const mainLocSel = document.getElementById('cpLocation');
        if (mainLocSel) {
            Array.from(mainLocSel.options).forEach(o => {
                if (o.value && !locations.includes(o.value)) locations.push(o.value);
            });
        }
        if (locations.length) {
            let html = '<option value="">拠点を選択してください</option>';
            locations.forEach(l => {
                html += `<option value="${escCpSimple(l)}">${escCpSimple(l)}</option>`;
            });
            simpleLocSel.innerHTML = html;
        }
        if (mainLoc) {
            simpleLocSel.value = mainLoc;
        } else if (locations.length > 0) {
            simpleLocSel.value = locations[0];
            syncCpSimpleLocationToMain(locations[0]);
        }
    }

    // 3. 地域（気候区分）の初期化・同期
    const mainClimate = (typeof getCpVal === 'function' ? getCpVal('cpClimate') : '') || '';
    if (mainClimate) {
        setCpSimpleClimate(mainClimate);
    } else {
        const curLoc = (simpleLocSel && simpleLocSel.value) ? simpleLocSel.value : mainLoc;
        const locClimates = (typeof getLocationClimates === 'function') ? getLocationClimates(curLoc) : [];
        if (locClimates && locClimates.length) {
            setCpSimpleClimate(locClimates[0]);
        } else {
            setCpSimpleClimate('中間地');
        }
    }
}
window.populateCpSimpleYearAndLocation_ = populateCpSimpleYearAndLocation_;

const CP_CLIMATE_DESCRIPTIONS = {
    '中間地': '🌱 関東・東海・近畿・瀬戸内等の標準作型（春・秋・冬）',
    '暖地': '☀️ 九州・四国・太平洋沿岸等。春の早植え・越冬長期収穫が可能',
    '冷涼地': '🏔️ 東北・長野・高冷地等。夏の冷涼を活かした夏秋どり中心（冬期露地なし）',
    '寒冷地': '❄️ 北海道・積雪地等。春まき夏秋集中型（冬期作付けなし）'
};

function getCpSimpleClimate() {
    const sel = document.getElementById('cpSimpleClimate');
    const val = (sel ? sel.value : '') || '中間地';
    if (val.includes('暖地') || val.includes('温暖地')) return '暖地';
    if (val.includes('冷涼地') || val.includes('高冷地')) return '冷涼地';
    if (val.includes('寒冷地')) return '寒冷地';
    return '中間地';
}
window.getCpSimpleClimate = getCpSimpleClimate;

function setCpSimpleClimate(climate) {
    const raw = String(climate || '中間地').trim();
    let norm = '中間地';
    if (raw.includes('暖地') || raw.includes('温暖地')) norm = '暖地';
    else if (raw.includes('冷涼地') || raw.includes('高冷地')) norm = '冷涼地';
    else if (raw.includes('寒冷地')) norm = '寒冷地';

    const sel = document.getElementById('cpSimpleClimate');
    if (sel) {
        sel.value = norm;
    }

    // チップボタンのアクティブ更新
    ['中間地', '暖地', '冷涼地', '寒冷地'].forEach(c => {
        const btn = document.getElementById('btnCpSimpleClimate_' + c);
        if (btn) {
            const isMatch = (c === norm);
            btn.style.background = isMatch ? '#0284c7' : '#fff';
            btn.style.color = isMatch ? '#fff' : '#0369a1';
            btn.style.borderColor = isMatch ? '#0284c7' : '#cbd5e1';
            btn.style.fontWeight = isMatch ? 'bold' : 'normal';
        }
    });

    // 地域説明テキストの更新
    const descEl = document.getElementById('cpSimpleClimateDesc');
    if (descEl) {
        descEl.textContent = CP_CLIMATE_DESCRIPTIONS[norm] || CP_CLIMATE_DESCRIPTIONS['中間地'];
    }

    // 通常モードの cpClimate と同期
    if (typeof setChoiceValue === 'function') {
        setChoiceValue('cpClimate', norm, true);
    }
    const mainClimateSel = document.getElementById('cpClimate');
    if (mainClimateSel && mainClimateSel.value !== norm) {
        mainClimateSel.value = norm;
    }
    if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();

    onCpSimpleSelectedCropsChanged();
}
window.setCpSimpleClimate = setCpSimpleClimate;

function onCpSimpleClimateChanged(val) {
    setCpSimpleClimate(val);
    // 既存シミュレーション結果があれば、地域に応じた作型で自動再計算
    if (window._cpSimpleCropResults && Object.keys(window._cpSimpleCropResults).length > 0) {
        runCpSimpleSimulation();
    }
}
window.onCpSimpleClimateChanged = onCpSimpleClimateChanged;

function syncCpSimpleYearToMain(val) {
    if (typeof setChoiceValue === 'function') {
        setChoiceValue('cpYear', val, true);
    }
    const yearSel = document.getElementById('cpYear');
    if (yearSel) yearSel.value = val;
    if (typeof updateCpDefaultPlanName === 'function') updateCpDefaultPlanName();
    if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
}
window.syncCpSimpleYearToMain = syncCpSimpleYearToMain;

function syncCpSimpleLocationToMain(val) {
    if (typeof setChoiceValue === 'function') {
        setChoiceValue('cpLocation', val, true);
    }
    const locSel = document.getElementById('cpLocation');
    if (locSel) locSel.value = val;
    if (typeof onCpLocationChange === 'function') onCpLocationChange();
    if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();
}
window.syncCpSimpleLocationToMain = syncCpSimpleLocationToMain;

/** 選択中の品目リスト取得 */
function getCpSimpleSelectedCrops() {
    if (!Array.isArray(_cpSimpleSelectedCrops)) _cpSimpleSelectedCrops = [];
    return _cpSimpleSelectedCrops.map(c => String(c).trim()).filter(Boolean);
}
window.getCpSimpleSelectedCrops = getCpSimpleSelectedCrops;

/** 品目を追加 */
function addCpSimpleCrop(crop) {
    if (!crop) return;
    const c = String(crop).trim();
    if (!c) return;
    if (!Array.isArray(_cpSimpleSelectedCrops)) _cpSimpleSelectedCrops = [];
    if (!_cpSimpleSelectedCrops.includes(c)) {
        _cpSimpleSelectedCrops.push(c);
    }
    renderCpSimpleSelectedCropsUI();
    onCpSimpleSelectedCropsChanged();
}
window.addCpSimpleCrop = addCpSimpleCrop;

/** 品目を解除 */
function removeCpSimpleCrop(crop) {
    const c = String(crop).trim();
    if (!Array.isArray(_cpSimpleSelectedCrops)) _cpSimpleSelectedCrops = [];
    _cpSimpleSelectedCrops = _cpSimpleSelectedCrops.filter(item => item !== c);
    renderCpSimpleSelectedCropsUI();
    // もし右側のシミュレーション結果にこの作物があれば除外して再描画
    if (window._cpSimpleCropResults && window._cpSimpleCropResults[c]) {
        delete window._cpSimpleCropResults[c];
        refreshCpSimpleResultsView();
    }
    onCpSimpleSelectedCropsChanged();
}
window.removeCpSimpleCrop = removeCpSimpleCrop;

/** 品目の選択/解除トグル */
function toggleCpSimpleCrop(crop) {
    const c = String(crop).trim();
    if (!Array.isArray(_cpSimpleSelectedCrops)) _cpSimpleSelectedCrops = [];
    if (_cpSimpleSelectedCrops.includes(c)) {
        removeCpSimpleCrop(c);
    } else {
        addCpSimpleCrop(c);
    }
}
window.toggleCpSimpleCrop = toggleCpSimpleCrop;

/** 全品目を解除 */
function clearAllCpSimpleSelectedCrops() {
    _cpSimpleSelectedCrops = [];
    renderCpSimpleSelectedCropsUI();
    if (window._cpSimpleCropResults) {
        window._cpSimpleCropResults = {};
        refreshCpSimpleResultsView();
    }
    onCpSimpleSelectedCropsChanged();
}
window.clearAllCpSimpleSelectedCrops = clearAllCpSimpleSelectedCrops;

/** 選択中品目UIの描画 */
function renderCpSimpleSelectedCropsUI() {
    const area = document.getElementById('cpSimpleSelectedCropsArea');
    const countBadge = document.getElementById('cpSimpleSelectedCropCount');
    const crops = getCpSimpleSelectedCrops();

    if (countBadge) {
        countBadge.textContent = crops.length + '品目選択中';
        countBadge.style.background = crops.length ? '#f3e5f5' : '#ffebee';
        countBadge.style.color = crops.length ? '#7b1fa2' : '#c62828';
        countBadge.style.borderColor = crops.length ? '#ce93d8' : '#ef9a9a';
    }

    if (area) {
        if (!crops.length) {
            area.innerHTML = '<span style="font-size:12px; color:#999; font-style:italic;">品目が選択されていません。下のクイックチップまたは一覧から選択してください。</span>';
        } else {
            let html = '';
            crops.forEach(c => {
                const icon = (typeof getCpCropIcon === 'function') ? getCpCropIcon(c) : '🌱';
                html += `
                  <span style="display:inline-flex; align-items:center; gap:5px; background:#fff; border:1.5px solid #ba68c8; color:#4a148c; padding:5px 10px; border-radius:999px; font-size:13px; font-weight:bold; box-shadow:0 1px 3px rgba(142,36,170,0.08);">
                    <span>${icon}</span>
                    <span>${escCpSimple(c)}</span>
                    <button type="button" onclick="removeCpSimpleCrop('${escCpSimple(c)}')" style="background:#fdf2f8; border:none; border-radius:999px; width:20px; height:20px; display:inline-flex; align-items:center; justify-content:center; color:#c62828; cursor:pointer; font-size:12px; line-height:1; padding:0; margin-left:2px; font-weight:bold;" title="${escCpSimple(c)}を解除">✕</button>
                  </span>
                `;
            });
            area.innerHTML = html;
        }
    }

    // クイックチップのボタンスタイル更新
    const quickContainer = document.getElementById('cpSimpleQuickCropChips');
    if (quickContainer) {
        quickContainer.querySelectorAll('button[data-crop]').forEach(btn => {
            const cropName = btn.getAttribute('data-crop');
            const isSelected = crops.includes(cropName);
            if (isSelected) {
                btn.style.background = '#8e24aa';
                btn.style.color = '#fff';
                btn.style.borderColor = '#6a1b9a';
                btn.style.fontWeight = 'bold';
                btn.style.boxShadow = '0 2px 6px rgba(142,36,170,0.28)';
            } else {
                btn.style.background = '#fff';
                btn.style.color = '#334155';
                btn.style.borderColor = '#cbd5e1';
                btn.style.fontWeight = 'bold';
                btn.style.boxShadow = 'none';
            }
        });
    }

    // 互換用 hidden select
    const sel = document.getElementById('cpSimpleCrop');
    if (sel) {
        sel.value = crops.length ? crops[0] : '';
    }
}
window.renderCpSimpleSelectedCropsUI = renderCpSimpleSelectedCropsUI;

/** 作物選択変更時のパラメータ自動更新・ヒント表示 */
function onCpSimpleSelectedCropsChanged() {
    const crops = getCpSimpleSelectedCrops();
    const hintEl = document.getElementById('cpSimpleCropHint');

    if (!crops.length) {
        if (hintEl) {
            hintEl.innerHTML = '品目を1つ以上選択してください。';
            hintEl.style.color = '#c62828';
        }
        onCpSimpleParamChange();
        return;
    }

    const climate = (typeof getCpSimpleClimate === 'function') ? getCpSimpleClimate() : '中間地';

    if (crops.length === 1) {
        const crop = crops[0];
        const bm = CROP_DEFAULT_BENCHMARKS[crop] || { price: 150, yieldPer10a: 2500, hoursPer10a: 70 };
        const priceInp = document.getElementById('cpSimplePrice');
        const yieldInp = document.getElementById('cpSimpleYieldPer10a');
        const hoursInp = document.getElementById('cpSimpleHoursPer10a');
        if (priceInp) priceInp.value = bm.price;
        if (yieldInp) yieldInp.value = bm.yieldPer10a;
        if (hoursInp) hoursInp.value = bm.hoursPer10a;

        const dbTypes = getCpMasterCroptypesFor_(crop, climate);
        const defaultTypes = (typeof adaptCroptypesForClimate_ === 'function')
            ? adaptCroptypesForClimate_(CROP_DEFAULT_CROPTYPES[crop] || [], crop, climate)
            : (CROP_DEFAULT_CROPTYPES[crop] || []);

        if (hintEl) {
            if (dbTypes.length) {
                hintEl.innerHTML = `✨ <b>${escCpSimple(crop)}</b>（地域: <b>${climate}</b>）: 登録済み作型マスタから <b>${dbTypes.length}作型</b> を検出しました（優先使用）`;
                hintEl.style.color = '#2e7d32';
            } else if (defaultTypes.length) {
                hintEl.innerHTML = `💡 <b>${escCpSimple(crop)}</b>（地域: <b>${climate}</b>）: 内蔵作型ライブラリから <b>${defaultTypes.length}作型</b>（${climate}向け）を利用可能です`;
                hintEl.style.color = '#1565c0';
            } else {
                hintEl.innerHTML = `<b>${escCpSimple(crop)}</b>（地域: <b>${climate}</b>）: ${climate}向けの標準作型パターンを自動生成してシミュレーションします`;
                hintEl.style.color = '#795548';
            }
        }
    } else {
        if (hintEl) {
            hintEl.innerHTML = `✨ <b>${crops.length}品目</b>（${crops.map(escCpSimple).join('・')}）× 地域【<b>${climate}</b>】。各品目の${climate}収穫期に合わせて売上・面積・作業時間をリレー配分します。`;
            hintEl.style.color = '#4a148c';
        }
    }

    onCpSimpleParamChange();
}
window.onCpSimpleSelectedCropsChanged = onCpSimpleSelectedCropsChanged;

/** ドロップダウンセレクトから品目を追加 */
function onCpSimpleCropSelectAdd(val) {
    if (!val) return;
    if (val === 'custom') {
        const wrap = document.getElementById('cpSimpleCropCustomWrap');
        if (wrap) wrap.style.display = 'flex';
        const inp = document.getElementById('cpSimpleCropCustom');
        if (inp) inp.focus();
        return;
    }
    addCpSimpleCrop(val);
    const sel = document.getElementById('cpSimpleCropSelectAdd');
    if (sel) sel.value = '';
}
window.onCpSimpleCropSelectAdd = onCpSimpleCropSelectAdd;

/** 手入力品目の追加 */
function addCpSimpleCropCustom() {
    const inp = document.getElementById('cpSimpleCropCustom');
    const val = (inp && inp.value) ? inp.value.trim() : '';
    if (val) {
        addCpSimpleCrop(val);
        inp.value = '';
        const wrap = document.getElementById('cpSimpleCropCustomWrap');
        if (wrap) wrap.style.display = 'none';
        const sel = document.getElementById('cpSimpleCropSelectAdd');
        if (sel) sel.value = '';
    }
}
window.addCpSimpleCropCustom = addCpSimpleCropCustom;

/** 作物選択UIの構築（クイックチップ ＋ 追加ドロップダウン） */
function buildCpSimpleCropSelect_() {
    // 1. 主要野菜クイックチップ（スマホでも押しやすい大きめピルボタン）
    const quickContainer = document.getElementById('cpSimpleQuickCropChips');
    if (quickContainer && !quickContainer.children.length) {
        const QUICK_CROPS = [
            'キャベツ', 'ブロッコリー', 'ネギ', 'レタス', 'トマト', 'キュウリ',
            'ナス', 'トウモロコシ', 'ダイコン', 'ニンジン', 'ピーマン', 'エダマメ', 'ホウレンソウ'
        ];
        let chipsHtml = '';
        QUICK_CROPS.forEach(crop => {
            const icon = (typeof getCpCropIcon === 'function') ? getCpCropIcon(crop) : '🌱';
            chipsHtml += `<button type="button" data-crop="${escCpSimple(crop)}" class="cp-chip-btn" onclick="toggleCpSimpleCrop('${escCpSimple(crop)}')" style="display:inline-flex; align-items:center; gap:4px; min-height:36px; padding:6px 12px; font-size:13px; font-weight:bold; border-radius:999px; cursor:pointer; touch-action:manipulation;"><span>${icon}</span><span>${escCpSimple(crop)}</span></button>`;
        });
        quickContainer.innerHTML = chipsHtml;
    }

    // 2. ドロップダウンセレクトの構築
    const addSel = document.getElementById('cpSimpleCropSelectAdd');
    if (addSel && addSel.options.length <= 1) {
        const set = new Set();
        if (typeof cpMasterData !== 'undefined' && cpMasterData && cpMasterData.crops) {
            Object.keys(cpMasterData.crops).forEach(c => { if (c) set.add(String(c).trim()); });
        }
        Object.keys(CROP_DEFAULT_BENCHMARKS).forEach(c => set.add(c));

        const list = Array.from(set).sort((a, b) => a.localeCompare(b, 'ja'));
        let html = '<option value="">＋ その他の品目を一覧から追加...</option>';
        list.forEach(c => {
            html += `<option value="${escCpSimple(c)}">${escCpSimple(c)}</option>`;
        });
        html += '<option value="custom">＋ 手入力（その他）</option>';
        addSel.innerHTML = html;
    }

    renderCpSimpleSelectedCropsUI();
}

/** 12ヶ月グリッドの構築（スマホでもタップ・入力しやすいサイズ） */
function buildCpSimpleMonthsGrid_() {
    const grid = document.getElementById('cpSimpleMonthsGrid');
    if (!grid || grid.children.length > 0) return;

    let html = '';
    for (let m = 0; m < 12; m++) {
        const monthNum = m + 1;
        html += '<div style="background:#fafafa; border:1px solid #e2e8f0; border-radius:8px; padding:6px 8px; display:flex; flex-direction:column; gap:3px;">';
        html += '  <div style="font-size:11px; font-weight:bold; color:#475569;">' + monthNum + '月</div>';
        html += '  <div style="display:flex; align-items:center; gap:3px;">';
        html += '    <input type="number" min="0" step="10" inputmode="decimal" onfocus="this.select()" class="cp-simple-month-input" data-month="' + m + '" placeholder="0" oninput="onCpSimpleMonthTargetChange()" style="width:100%; height:34px; padding:2px 6px; font-size:14px; font-weight:bold; text-align:right; border:1px solid #cbd5e1; border-radius:6px; background:#fff; box-sizing:border-box;">';
        html += '    <span style="font-size:11px; color:#64748b; font-weight:bold;">万</span>';
        html += '  </div>';
        html += '</div>';
    }
    grid.innerHTML = html;
}

function checkAnyCpSimpleMonthFilled_() {
    const inputs = document.querySelectorAll('.cp-simple-month-input');
    for (let i = 0; i < inputs.length; i++) {
        if (Number(inputs[i].value) > 0) return true;
    }
    return false;
}

function escCpSimple(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** 互換用: 単一作物の変更ハンドラ */
function onCpSimpleCropChanged(cropVal) {
    if (!cropVal) return;
    _cpSimpleSelectedCrops = [cropVal];
    renderCpSimpleSelectedCropsUI();
    onCpSimpleSelectedCropsChanged();
}
window.onCpSimpleCropChanged = onCpSimpleCropChanged;

function onCpSimpleCropCustomInput(val) {
    if (val) addCpSimpleCrop(val);
}
window.onCpSimpleCropCustomInput = onCpSimpleCropCustomInput;

/** 月別目標売上変更時の合計更新 */
function onCpSimpleMonthTargetChange() {
    let total = 0;
    document.querySelectorAll('.cp-simple-month-input').forEach(inp => {
        const v = parseFloat(inp.value);
        if (isFinite(v) && v > 0) total += v;
    });

    const disp = document.getElementById('cpSimpleAnnualTargetDisplay');
    if (disp) {
        disp.textContent = '年間合計: ' + Math.round(total).toLocaleString() + ' 万円';
    }
    const annInp = document.getElementById('cpSimpleAnnualInput');
    if (annInp && total > 0) {
        annInp.value = Math.round(total);
    }
}
window.onCpSimpleMonthTargetChange = onCpSimpleMonthTargetChange;

/** クイック配分ボタン */
function applyCpSimpleSalesDistribution(mode) {
    const crop = getCpSimpleSelectedCrop_();
    const annInp = document.getElementById('cpSimpleAnnualInput');
    let annual = parseFloat(annInp ? annInp.value : 0) || 0;
    if (annual <= 0 && mode !== 'clear') {
        annual = 600; // デフォルト600万
        if (annInp) annInp.value = annual;
    }

    const inputs = document.querySelectorAll('.cp-simple-month-input');
    if (mode === 'clear') {
        inputs.forEach(inp => { inp.value = ''; });
        onCpSimpleMonthTargetChange();
        return;
    }

    if (mode === 'even') {
        const each = Math.round((annual / 12) * 10) / 10;
        inputs.forEach(inp => { inp.value = each > 0 ? each : ''; });
        onCpSimpleMonthTargetChange();
        return;
    }

    if (mode === 'season') {
        // 選択中の全作物の収穫適期（選択された地域に応じた適期）にウェイトを配分
        const crops = getCpSimpleSelectedCrops();
        const climate = (typeof getCpSimpleClimate === 'function') ? getCpSimpleClimate() : '中間地';
        const weights = new Array(12).fill(1);
        if (crops.length) {
            crops.forEach(crop => {
                const masterTypes = getCpMasterCroptypesFor_(crop, climate);
                let types = [];
                if (masterTypes.length) {
                    types = masterTypes.map(t => {
                        const hCells = t.harvesting || [];
                        const months = [];
                        hCells.forEach(cell => {
                            const flat = (typeof cell === 'object') ? (cell.flatIndex != null ? cell.flatIndex : (cell.monthIndex * 6 + cell.periodIndex)) : Number(cell);
                            const m = Math.floor(flat / 6) % 12;
                            if (!months.includes(m)) months.push(m);
                        });
                        return { months: months };
                    });
                } else {
                    const rawTypes = CROP_DEFAULT_CROPTYPES[crop] || [];
                    types = adaptCroptypesForClimate_(rawTypes, crop, climate);
                }

                if (types.length) {
                    types.forEach(t => {
                        const ms = t.months || [];
                        ms.forEach(m => {
                            const idx = (Number(m) % 12 + 12) % 12;
                            weights[idx] += 4; // 収穫期に高い重み
                        });
                    });
                }
            });
        }
        // もしどの作型にもマッチしなかった場合のフォールバック（地域別）
        const maxW = Math.max(...weights);
        if (maxW === 1) {
            if (climate === '暖地') {
                [3, 4, 5, 10, 11, 0, 1].forEach(m => { weights[m] += 3; });
            } else if (climate === '冷涼地' || climate === '寒冷地') {
                [6, 7, 8, 9].forEach(m => { weights[m] += 4; });
            } else {
                [4, 5, 6, 9, 10, 11].forEach(m => { weights[m] += 3; });
            }
        }

        const totalW = weights.reduce((a, b) => a + b, 0);
        inputs.forEach((inp, idx) => {
            const w = weights[idx];
            const allocated = Math.round((annual * (w / totalW)) * 10) / 10;
            inp.value = allocated > 0 ? allocated : '';
        });
        onCpSimpleMonthTargetChange();
    }
}
window.applyCpSimpleSalesDistribution = applyCpSimpleSalesDistribution;

/** 年間目標売上のステッパー（±万円） */
function stepCpSimpleAnnualTarget(deltaMan) {
    const annInp = document.getElementById('cpSimpleAnnualInput');
    if (!annInp) return;
    const cur = parseFloat(annInp.value) || 0;
    const next = Math.max(50, Math.round((cur + deltaMan) / 50) * 50);
    annInp.value = next;
    applyCpSimpleSalesDistribution('season');
}
window.stepCpSimpleAnnualTarget = stepCpSimpleAnnualTarget;

/** 年間目標売上のワンタップ・プリセット設定 */
function setCpSimpleAnnualPreset(manVal) {
    const annInp = document.getElementById('cpSimpleAnnualInput');
    if (annInp) annInp.value = manVal;
    applyCpSimpleSalesDistribution('season');
}
window.setCpSimpleAnnualPreset = setCpSimpleAnnualPreset;

function setCpSimpleMaxArea(a) {
    const inp = document.getElementById('cpSimpleMaxArea');
    if (inp) {
        inp.value = a;
        onCpSimpleParamChange();
    }
}
window.setCpSimpleMaxArea = setCpSimpleMaxArea;

/** 上限面積のステッパー（±a） */
function stepCpSimpleMaxArea(deltaA) {
    const inp = document.getElementById('cpSimpleMaxArea');
    if (!inp) return;
    const cur = parseFloat(inp.value) || 100;
    const next = Math.max(5, Math.round(cur + deltaA));
    inp.value = next;
    onCpSimpleParamChange();
}
window.stepCpSimpleMaxArea = stepCpSimpleMaxArea;

/** 1日あたり作業時間 × 月稼働日数 × 人数 から月間上限作業時間を算出 */
function getCpSimpleWorkTimeInputs_() {
    const daily = parseFloat((document.getElementById('cpSimpleDailyHours') || {}).value) || 8;
    const days = parseFloat((document.getElementById('cpSimpleWorkDays') || {}).value) || 20;
    const staff = parseFloat((document.getElementById('cpSimpleStaffCount') || {}).value) || 1;
    return { daily: daily, days: days, staff: staff, monthly: Math.round(daily * days * staff * 10) / 10 };
}

function onCpSimpleWorkTimeChanged() {
    const w = getCpSimpleWorkTimeInputs_();
    const hidden = document.getElementById('cpSimpleMaxWorkHours');
    if (hidden) hidden.value = w.monthly;
    const hint = document.getElementById('cpSimpleMonthlyHoursHint');
    if (hint) {
        hint.textContent = '→ 月間上限 ' + w.monthly.toLocaleString() + 'h（' + w.daily + 'h × ' + w.days + '日 × ' + w.staff + '人）';
    }
    onCpSimpleParamChange();
}
window.onCpSimpleWorkTimeChanged = onCpSimpleWorkTimeChanged;

function setCpSimpleDailyHours(h) {
    const inp = document.getElementById('cpSimpleDailyHours');
    if (inp) inp.value = h;
    onCpSimpleWorkTimeChanged();
}
window.setCpSimpleDailyHours = setCpSimpleDailyHours;

/** 1日あたり作業時間のステッパー（±h） */
function stepCpSimpleDailyHours(deltaH) {
    const inp = document.getElementById('cpSimpleDailyHours');
    if (!inp) return;
    const cur = parseFloat(inp.value) || 8;
    const next = Math.min(24, Math.max(1, Math.round((cur + deltaH) * 2) / 2));
    inp.value = next;
    onCpSimpleWorkTimeChanged();
}
window.stepCpSimpleDailyHours = stepCpSimpleDailyHours;

/** 月稼働日数のステッパー（±日） */
function stepCpSimpleWorkDays(deltaDays) {
    const inp = document.getElementById('cpSimpleWorkDays');
    if (!inp) return;
    const cur = parseInt(inp.value, 10) || 20;
    const next = Math.min(31, Math.max(1, cur + deltaDays));
    inp.value = next;
    onCpSimpleWorkTimeChanged();
}
window.stepCpSimpleWorkDays = stepCpSimpleWorkDays;

/** 作業人数のステッパー（±人） */
function stepCpSimpleStaffCount(deltaStaff) {
    const inp = document.getElementById('cpSimpleStaffCount');
    if (!inp) return;
    const cur = parseFloat(inp.value) || 1;
    let next;
    if (cur <= 1 && deltaStaff < 0) next = 0.5;
    else if (cur === 0.5 && deltaStaff > 0) next = 1;
    else next = Math.max(0.5, Math.round((cur + deltaStaff) * 2) / 2);
    inp.value = next;
    onCpSimpleWorkTimeChanged();
}
window.stepCpSimpleStaffCount = stepCpSimpleStaffCount;

/** 互換用: 人数のみ変更 */
function onCpSimpleStaffCountChanged(staff) {
    const inp = document.getElementById('cpSimpleStaffCount');
    if (inp) inp.value = parseFloat(staff) || 1;
    onCpSimpleWorkTimeChanged();
}
window.onCpSimpleStaffCountChanged = onCpSimpleStaffCountChanged;

function onCpSimpleParamChange() {
    // 既存シミュレーション結果があれば更新を促す
    if (window._cpSimpleSimResult) {
        const btn = document.getElementById('btnRunCpSimpleSim');
        if (btn) btn.style.transform = 'scale(1.02)';
    }
}
window.onCpSimpleParamChange = onCpSimpleParamChange;

function resetCpSimpleModeForm() {
    if (!confirm('シンプルモードの入力をリセットしますか？')) return;
    _cpSimpleSelectedCrops = ['キャベツ'];
    window._cpSimpleSelectedCandIds = {};
    renderCpSimpleSelectedCropsUI();
    setCpSimpleClimate('中間地');
    onCpSimpleSelectedCropsChanged();
    const annInp = document.getElementById('cpSimpleAnnualInput');
    if (annInp) annInp.value = '600';
    applyCpSimpleSalesDistribution('season');
    setCpSimpleMaxArea(100);
    const dailyInp = document.getElementById('cpSimpleDailyHours');
    if (dailyInp) dailyInp.value = '8';
    const daysInp = document.getElementById('cpSimpleWorkDays');
    if (daysInp) daysInp.value = '20';
    onCpSimpleStaffCountChanged('1');
    const resContainer = document.getElementById('cpSimpleResultContainer');
    const placeholder = document.getElementById('cpSimpleResultPlaceholder');
    if (resContainer) resContainer.style.display = 'none';
    if (placeholder) placeholder.style.display = 'flex';
    window._cpSimpleSimResult = null;
    window._cpSimpleCropResults = {};
}
window.resetCpSimpleModeForm = resetCpSimpleModeForm;

function getCpSimpleSelectedCrop_() {
    const crops = getCpSimpleSelectedCrops();
    return crops.length ? crops[0] : 'キャベツ';
}

/** 登録済みマスタから、作物名および地域（気候帯）に合致する作型を取得 */
function getCpMasterCroptypesFor_(crop, climate) {
    if (!crop || typeof cpMasterData === 'undefined' || !cpMasterData || !Array.isArray(cpMasterData.croptypesDB)) {
        return [];
    }
    const c = String(crop).trim();
    const clm = climate ? String(climate).trim() : '';

    if (clm) {
        const matched = cpMasterData.croptypesDB.filter(db => {
            if (!db || String(db.crop || '').trim() !== c) return false;
            const dbClm = String(db.climate || '').trim();
            return dbClm && (dbClm === clm || dbClm.includes(clm) || clm.includes(dbClm));
        });
        if (matched.length > 0) return matched;
    }

    return cpMasterData.croptypesDB.filter(db => {
        if (!db || String(db.crop || '').trim() !== c) return false;
        const dbClm = String(db.climate || '').trim();
        return !dbClm || dbClm === '全産地' || dbClm === '共通' || dbClm === '中間地';
    });
}

/** セル配列から収穫月（0〜11）の重複なし配列を導出 */
function recalcMonthsFromCells_(cells) {
    const months = [];
    (cells || []).forEach(cell => {
        const flat = (typeof cell === 'object') ? (cell.flatIndex != null ? cell.flatIndex : (cell.monthIndex * 6 + cell.periodIndex)) : Number(cell);
        const m = Math.floor(flat / 6) % 12;
        if (!months.includes(m)) months.push(m);
    });
    return months.sort((a, b) => a - b);
}

/** 地域（気候区分）に応じた作型シフト・調整 */
function adaptCroptypesForClimate_(croptypes, crop, climate) {
    if (!Array.isArray(croptypes) || !croptypes.length) return [];
    if (!climate || climate === '中間地') {
        return JSON.parse(JSON.stringify(croptypes));
    }

    const res = [];
    croptypes.forEach((cand, idx) => {
        const copy = JSON.parse(JSON.stringify(cand));
        const originalName = copy.name || (crop + '作型' + (idx + 1));
        const originalSeason = copy.season || '';

        if (climate === '暖地') {
            // ☀️ 暖地: 春作は半月〜1ヶ月（3半旬）前倒し、秋冬作は冬〜早春まで収穫期間を延長
            const isSpring = originalSeason.includes('春') || (copy.months && copy.months.some(m => [3, 4, 5, 6].includes(m)));
            const isAutumnWinter = originalSeason.includes('秋') || originalSeason.includes('冬') || (copy.months && copy.months.some(m => [9, 10, 11, 0, 1].includes(m)));

            if (isSpring) {
                copy.sowing = (copy.sowing || []).map(i => (i - 3 + 72) % 72);
                copy.planting = (copy.planting || []).map(i => (i - 3 + 72) % 72);
                copy.harvesting = (copy.harvesting || []).map(i => (i - 3 + 72) % 72);
                copy.months = recalcMonthsFromCells_(copy.harvesting);
                copy.name = originalName.replace(/（.*）/, '') + '（暖地・早春まき）';
            } else if (isAutumnWinter) {
                const maxHarv = Math.max(...(copy.harvesting || [60]));
                const ext = [];
                for (let h = 1; h <= 6; h++) ext.push((maxHarv + h) % 72);
                copy.harvesting = Array.from(new Set((copy.harvesting || []).concat(ext))).sort((a, b) => a - b);
                copy.months = recalcMonthsFromCells_(copy.harvesting);
                copy.name = originalName.replace(/（.*）/, '') + '（暖地・冬春長期どり）';
            } else {
                copy.name = originalName + '（暖地）';
            }
            res.push(copy);
        } else if (climate === '冷涼地') {
            // 🏔️ 冷涼地（高冷地）: 冬作（12〜3月収穫）は露地不可のため除外。春作は遅霜回避で1ヶ月（6半旬）遅らせて夏秋どりへシフト
            const isPureWinter = (copy.months || []).length > 0 && (copy.months || []).every(m => [11, 0, 1, 2].includes(m));
            if (isPureWinter) {
                // 冬作の代わりに夏秋どり作型を生成
                copy.sowing = [24, 25]; // 5月上旬
                copy.planting = [30, 31]; // 6月上旬
                copy.harvesting = [45, 46, 47, 48, 49]; // 8月中旬〜9月上旬
                copy.months = recalcMonthsFromCells_(copy.harvesting);
                copy.name = crop + '（高冷地・夏秋どり）';
                copy.season = '夏秋作';
            } else {
                copy.sowing = (copy.sowing || []).map(i => (i + 6) % 72);
                copy.planting = (copy.planting || []).map(i => (i + 6) % 72);
                copy.harvesting = (copy.harvesting || []).map(i => (i + 6) % 72);
                copy.months = recalcMonthsFromCells_(copy.harvesting);
                copy.name = originalName.replace(/（.*）/, '') + '（冷涼地・夏秋）';
            }
            res.push(copy);
        } else if (climate === '寒冷地') {
            // ❄️ 寒冷地: 4〜5月播種、7〜9月収穫の集中作型
            const isWinter = (copy.months || []).some(m => [11, 0, 1, 2, 3].includes(m));
            if (!isWinter) {
                copy.sowing = (copy.sowing || []).map(i => (i + 8) % 72);
                copy.planting = (copy.planting || []).map(i => (i + 8) % 72);
                copy.harvesting = (copy.harvesting || []).map(i => (i + 8) % 72);
                copy.months = recalcMonthsFromCells_(copy.harvesting);
                copy.name = originalName.replace(/（.*）/, '') + '（寒冷地作型）';
                res.push(copy);
            }
        }
    });

    return res.length ? res : JSON.parse(JSON.stringify(croptypes));
}

/**
 * =============================================================================
 * 🚀 中核シミュレーション処理（地域・複数品目対応・候補選択式・理想作型と数値を導出）
 * =============================================================================
 */
// 作物ごとの選択中候補IDを保持（ユーザーが選んだ品種のみカレンダー反映）
window._cpSimpleSelectedCandIds = window._cpSimpleSelectedCandIds || {};

function runCpSimpleSimulation(options) {
    const opts = options || {};
    const crops = getCpSimpleSelectedCrops();
    if (!crops || !crops.length) {
        alert('作物名を選択してください（複数選択可）。');
        return;
    }

    const climate = (typeof getCpSimpleClimate === 'function') ? getCpSimpleClimate() : '中間地';

    // 1. 入力値の取得
    const maxArea = parseFloat((document.getElementById('cpSimpleMaxArea') || {}).value) || 100;
    const workTime = getCpSimpleWorkTimeInputs_();
    const maxWorkHours = workTime.monthly || 160;

    // 月別目標売上（円）
    const monthlyTargets = [];
    let annualTargetSum = 0;
    document.querySelectorAll('.cp-simple-month-input').forEach(inp => {
        const m = parseInt(inp.getAttribute('data-month'), 10);
        const valMan = parseFloat(inp.value) || 0;
        const valYen = Math.round(valMan * 10000);
        monthlyTargets[m] = valYen;
        annualTargetSum += valYen;
    });

    if (annualTargetSum <= 0) {
        alert('月ごとの目標売上を入力してください（「一括配分」ボタンを使うと素早く入力できます）。');
        return;
    }

    // 結果オブジェクトを初期化
    window._cpSimpleCropResults = {};

    // 2. 各作物の地域別作型候補を収集し、全作型候補の統合リストを構築
    const allCandList = [];
    crops.forEach(crop => {
        let croptypeCandidates = [];
        const dbTypes = getCpMasterCroptypesFor_(crop, climate);
        if (dbTypes.length) {
            croptypeCandidates = dbTypes.map((t, idx) => {
                const hCells = t.harvesting || [];
                const pCells = t.planting || [];
                const sCells = t.sowing || [];
                const months = recalcMonthsFromCells_(hCells);
                const clmTag = t.climate ? `【${t.climate}】` : '';
                const candId = `cand_${encodeURIComponent(crop)}_${idx}`;
                return {
                    id: candId,
                    crop: crop,
                    name: (t.variety ? t.variety + clmTag + '（' + (t.season || 'マスタ作型') + '）' : (t.season || '作型' + (idx + 1))),
                    variety: t.variety || (crop + (idx + 1)),
                    season: t.season || '',
                    sowing: sCells,
                    planting: pCells,
                    harvesting: hCells,
                    months: months.length ? months : [5, 6]
                };
            });
        } else if (CROP_DEFAULT_CROPTYPES[crop] && CROP_DEFAULT_CROPTYPES[crop].length) {
            const adapted = adaptCroptypesForClimate_(CROP_DEFAULT_CROPTYPES[crop], crop, climate);
            croptypeCandidates = adapted.map((cand, idx) => {
                const candId = `cand_${encodeURIComponent(crop)}_${idx}`;
                return Object.assign({}, cand, { id: candId, crop: crop });
            });
        } else {
            // フォールバック作型（地域適応）
            const baseFallback = [
                {
                    crop: crop,
                    name: crop + '（春まき初夏どり）',
                    variety: crop + '・春品種',
                    season: '春作',
                    sowing: [7, 8],
                    planting: [15, 16],
                    harvesting: [30, 31, 32, 33, 34],
                    months: [5, 6]
                },
                {
                    crop: crop,
                    name: crop + '（夏まき秋冬どり）',
                    variety: crop + '・秋品種',
                    season: '秋作',
                    sowing: [40, 41],
                    planting: [47, 48],
                    harvesting: [60, 61, 62, 63, 64],
                    months: [10, 11]
                }
            ];
            croptypeCandidates = adaptCroptypesForClimate_(baseFallback, crop, climate).map((cand, idx) => {
                const candId = `cand_${encodeURIComponent(crop)}_${idx}`;
                return Object.assign({}, cand, { id: candId, crop: crop });
            });
        }

        // ベンチマーク・単価・反収・工数の紐付け
        const bm = CROP_DEFAULT_BENCHMARKS[crop] || { price: 150, yieldPer10a: 2500, hoursPer10a: 70, holes: 128 };
        let price = bm.price || 150;
        let yieldPer10a = bm.yieldPer10a || 2500;
        let hoursPer10a = bm.hoursPer10a || 70;
        if (crops.length === 1) {
            const pInp = parseFloat((document.getElementById('cpSimplePrice') || {}).value);
            const yInp = parseFloat((document.getElementById('cpSimpleYieldPer10a') || {}).value);
            const hInp = parseFloat((document.getElementById('cpSimpleHoursPer10a') || {}).value);
            if (pInp > 0) price = pInp;
            if (yInp > 0) yieldPer10a = yInp;
            if (hInp > 0) hoursPer10a = hInp;
        }
        const yieldPer1a = Math.max(1, yieldPer10a / 10);

        croptypeCandidates.forEach(cand => {
            const pCells = cand.planting || [];
            const hCells = cand.harvesting || [];
            let plantMonth = 3;
            let harvestEndMonth = 6;
            if (pCells.length) {
                const f = (typeof pCells[0] === 'object') ? pCells[0].flatIndex : Number(pCells[0]);
                plantMonth = Math.floor(f / 6) % 12;
            }
            if (hCells.length) {
                const f = (typeof hCells[hCells.length - 1] === 'object') ? hCells[hCells.length - 1].flatIndex : Number(hCells[hCells.length - 1]);
                harvestEndMonth = Math.floor(f / 6) % 12;
            }

            cand.price = price;
            cand.yieldPer10a = yieldPer10a;
            cand.yieldPer1a = yieldPer1a;
            cand.hoursPer10a = hoursPer10a;
            cand.holes = bm.holes || 128;
            cand.plantMonth = plantMonth;
            cand.harvestEndMonth = harvestEndMonth;
            cand.rawTargetSales = 0;
            cand.monthlySalesShare = new Array(12).fill(0);

            allCandList.push(cand);
        });

        // 3. 各作物の選択状態の初期決定（初回は無理に全部入れず、目標月に適期のある代表的な1〜3作型のみ初期選択）
        if (!window._cpSimpleSelectedCandIds[crop]) {
            const selectedSet = new Set();
            // 目標売上がある月を特定
            const targetMonths = [];
            for (let m = 0; m < 12; m++) {
                if (monthlyTargets[m] > 0) targetMonths.push(m);
            }

            // 各目標月に合致する作型から、重複が少ない代表的な作型を最大3件選ぶ
            const coveredMonths = new Set();
            croptypeCandidates.forEach(cand => {
                if (selectedSet.size >= 3) return; // 最大3作型に抑える
                const ms = cand.months || [];
                const hasUncoveredTarget = ms.some(m => targetMonths.includes(m) && !coveredMonths.has(m));
                if (hasUncoveredTarget || (selectedSet.size === 0 && targetMonths.length === 0)) {
                    selectedSet.add(cand.id);
                    ms.forEach(m => coveredMonths.add(m));
                }
            });

            // もし何も選ばれなかった場合は最初の1作型だけを初期選択
            if (selectedSet.size === 0 && croptypeCandidates.length > 0) {
                selectedSet.add(croptypeCandidates[0].id);
            }
            window._cpSimpleSelectedCandIds[crop] = Array.from(selectedSet);
        }
    });

    if (!allCandList.length) {
        alert('作型データが見つかりませんでした。');
        return;
    }

    // 4. カレンダーに採用されている作型（選択中）のみを抽出してシミュレーション計算
    const activeCandList = allCandList.filter(cand => {
        const cropSelected = window._cpSimpleSelectedCandIds[cand.crop] || [];
        return cropSelected.includes(cand.id);
    });

    if (activeCandList.length > 0) {
        // 各月の目標売上を、その月に収穫適期を持つ「採用作型」で頭割りシェア配分
        for (let m = 0; m < 12; m++) {
            const targetForM = monthlyTargets[m] || 0;
            if (targetForM <= 0) continue;

            const availableCandsForMonth = activeCandList.filter(cand => (cand.months || []).includes(m));
            if (availableCandsForMonth.length > 0) {
                const share = targetForM / availableCandsForMonth.length;
                availableCandsForMonth.forEach(cand => {
                    cand.rawTargetSales += share;
                    cand.monthlySalesShare[m] += share;
                });
            } else {
                // どの採用作型も収穫期でない月: 採用作型全体でシェア
                const share = targetForM / activeCandList.length;
                activeCandList.forEach(cand => {
                    cand.rawTargetSales += share;
                    cand.monthlySalesShare[m] += share;
                });
            }
        }

        // 各採用作型の目標売上に応じた必要面積と月別占有面積を算出
        const rawMonthlyTotalOccArea = new Array(12).fill(0);
        activeCandList.forEach(cand => {
            let targetSales = cand.rawTargetSales;
            if (targetSales <= 0 && annualTargetSum > 0) {
                targetSales = annualTargetSum / activeCandList.length;
            }
            cand.rawTargetSales = targetSales;

            const rawYield = Math.max(1, Math.round(targetSales / cand.price));
            cand.rawAreaA = Math.max(0.1, Math.round((rawYield / cand.yieldPer1a) * 10) / 10);

            // 圃場占有月（定植月〜収穫終了月）
            let curM = cand.plantMonth;
            for (let step = 0; step < 12; step++) {
                rawMonthlyTotalOccArea[curM] += cand.rawAreaA;
                if (curM === cand.harvestEndMonth) break;
                curM = (curM + 1) % 12;
            }
        });

        const globalPeakOccAreaRaw = Math.max(...rawMonthlyTotalOccArea, 0.1);

        // ★重要: 上限面積（maxArea）を超過している場合のみ縮小スケール。上限以内の場合は拡大せず目標売上を維持！
        const areaScale = (globalPeakOccAreaRaw > maxArea && maxArea > 0) ? (maxArea / globalPeakOccAreaRaw) : 1.0;

        activeCandList.forEach(cand => {
            let finalAreaA = Math.round(cand.rawAreaA * areaScale * 10) / 10;
            if (finalAreaA <= 0) finalAreaA = 0.1;
            cand.finalAreaA = finalAreaA;

            // 面積に準拠した確定収量・見込売上・トレイ数・作業工数
            cand.finalYield = Math.max(1, Math.round(finalAreaA * cand.yieldPer1a));
            cand.finalForecastSales = Math.round(cand.finalYield * cand.price);
            cand.trays = Math.max(1, Math.round((cand.finalYield / cand.holes) * 1.15));
            cand.totalWorkHours = (finalAreaA / 10) * cand.hoursPer10a;
        });

        window._cpSimpleSimGlobalMeta = {
            globalPeakOccAreaRaw: globalPeakOccAreaRaw,
            areaScale: areaScale,
            annualTargetSum: annualTargetSum,
            maxArea: maxArea,
            maxWorkHours: maxWorkHours,
            dailyWorkHours: workTime.daily,
            workDaysPerMonth: workTime.days
        };
    } else {
        window._cpSimpleSimGlobalMeta = {
            globalPeakOccAreaRaw: 0,
            areaScale: 1.0,
            annualTargetSum: annualTargetSum,
            maxArea: maxArea,
            maxWorkHours: maxWorkHours,
            dailyWorkHours: workTime.daily,
            workDaysPerMonth: workTime.days
        };
    }

    // 5. 各作物ごとの集計（採用作型 + 全候補リストを保持）
    crops.forEach(crop => {
        const cropAllCands = allCandList.filter(c => c.crop === crop);
        const cropActiveCands = activeCandList.filter(c => c.crop === crop);
        const bm = CROP_DEFAULT_BENCHMARKS[crop] || { price: 150, yieldPer10a: 2500, hoursPer10a: 70 };
        const price = cropAllCands[0] ? cropAllCands[0].price : (bm.price || 150);
        const yieldPer10a = cropAllCands[0] ? cropAllCands[0].yieldPer10a : (bm.yieldPer10a || 2500);
        const hoursPer10a = cropAllCands[0] ? cropAllCands[0].hoursPer10a : (bm.hoursPer10a || 70);

        const plannedCroptypes = [];
        const monthlyForecastSales = new Array(12).fill(0);
        const monthlyOccArea = new Array(12).fill(0);
        const monthlyWorkHours = new Array(12).fill(0);
        const cropMonthlyTargets = new Array(12).fill(0);

        cropActiveCands.forEach(cand => {
            const ms = cand.months || [];

            // 月別売上配分
            const totalCandSales = cand.finalForecastSales;
            ms.forEach(m => {
                const ratio = (cand.monthlySalesShare[m] > 0) ? (cand.monthlySalesShare[m] / Math.max(1, cand.rawTargetSales)) : (1 / ms.length);
                const s = Math.round(totalCandSales * ratio);
                monthlyForecastSales[m] += s;
                cropMonthlyTargets[m] += Math.round(cand.monthlySalesShare[m]);
            });

            // 月別占有面積
            let curM = cand.plantMonth;
            for (let step = 0; step < 12; step++) {
                monthlyOccArea[curM] += cand.finalAreaA;
                if (curM === cand.harvestEndMonth) break;
                curM = (curM + 1) % 12;
            }

            // 作業工数の月別配分
            let sowMonth = (cand.plantMonth - 1 + 12) % 12;
            if (cand.sowing && cand.sowing.length) {
                const f = (typeof cand.sowing[0] === 'object') ? cand.sowing[0].flatIndex : Number(cand.sowing[0]);
                sowMonth = Math.floor(f / 6) % 12;
            }
            monthlyWorkHours[sowMonth] += cand.totalWorkHours * 0.10;
            monthlyWorkHours[cand.plantMonth] += cand.totalWorkHours * 0.25;

            // 管理工数
            let occMonthsCount = 0;
            curM = cand.plantMonth;
            for (let step = 0; step < 12; step++) {
                occMonthsCount++;
                if (curM === cand.harvestEndMonth) break;
                curM = (curM + 1) % 12;
            }
            if (occMonthsCount > 0) {
                const mgmtPerM = (cand.totalWorkHours * 0.25) / occMonthsCount;
                curM = cand.plantMonth;
                for (let step = 0; step < occMonthsCount; step++) {
                    monthlyWorkHours[curM] += mgmtPerM;
                    curM = (curM + 1) % 12;
                }
            }

            // 収穫工数
            if (ms.length > 0) {
                const harvPerM = (cand.totalWorkHours * 0.40) / ms.length;
                ms.forEach(m => {
                    monthlyWorkHours[m] += harvPerM;
                });
            }

            plannedCroptypes.push({
                id: cand.id,
                crop: crop,
                name: cand.name,
                variety: cand.variety || (crop + ' ' + (cand.season || '')),
                season: cand.season || '',
                areaA: cand.finalAreaA,
                trays: cand.trays,
                yield: cand.finalYield,
                forecastSales: cand.finalForecastSales,
                coveredTargetSales: Math.round(cand.rawTargetSales),
                sowing: cand.sowing,
                planting: cand.planting,
                harvesting: cand.harvesting,
                months: ms,
                plantMonth: cand.plantMonth,
                harvestEndMonth: cand.harvestEndMonth
            });
        });

        let peakOccArea = 0;
        let peakWorkHours = 0;
        let totalForecastSales = 0;
        for (let m = 0; m < 12; m++) {
            monthlyOccArea[m] = Math.round(monthlyOccArea[m] * 10) / 10;
            monthlyWorkHours[m] = Math.round(monthlyWorkHours[m] * 10) / 10;
            monthlyForecastSales[m] = Math.round(monthlyForecastSales[m]);
            if (monthlyOccArea[m] > peakOccArea) peakOccArea = monthlyOccArea[m];
            if (monthlyWorkHours[m] > peakWorkHours) peakWorkHours = monthlyWorkHours[m];
            totalForecastSales += monthlyForecastSales[m];
        }

        const cropAnnualTarget = cropMonthlyTargets.reduce((a, b) => a + b, 0) || annualTargetSum;

        const simResult = {
            crop: crop,
            climate: climate,
            maxArea: maxArea,
            maxWorkHours: maxWorkHours,
            dailyWorkHours: workTime.daily,
            workDaysPerMonth: workTime.days,
            staffCount: workTime.staff,
            price: price,
            yieldPer10a: yieldPer10a,
            hoursPer10a: hoursPer10a,
            annualTargetSum: cropAnnualTarget,
            totalForecastSales: totalForecastSales,
            salesAchieveRate: Math.round((totalForecastSales / Math.max(1, cropAnnualTarget)) * 100),
            peakOccArea: peakOccArea,
            peakWorkHours: peakWorkHours,
            monthlyTargets: cropMonthlyTargets,
            monthlyForecastSales: monthlyForecastSales,
            monthlyOccArea: monthlyOccArea,
            monthlyWorkHours: monthlyWorkHours,
            allCandidates: cropAllCands,
            plannedCroptypes: plannedCroptypes
        };

        window._cpSimpleCropResults[crop] = simResult;
    });

    // 6. 結果UIの更新
    refreshCpSimpleResultsView();

    // 初回実行時でスマホ・タブレット画面なら結果エリアへスクロール
    if (!opts.keepScroll && typeof window !== 'undefined' && window.innerWidth <= 920) {
        const resCol = document.getElementById('cpSimpleResultCol');
        if (resCol) {
            setTimeout(() => {
                resCol.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 60);
        }
    }
}
window.runCpSimpleSimulation = runCpSimpleSimulation;

/** 候補作型のカレンダー採用/解除トグル */
function toggleCpSimpleCandidate(crop, candId) {
    if (!crop || !candId) return;
    if (!window._cpSimpleSelectedCandIds) window._cpSimpleSelectedCandIds = {};
    const list = window._cpSimpleSelectedCandIds[crop] || [];
    const idx = list.indexOf(candId);
    if (idx >= 0) {
        list.splice(idx, 1);
    } else {
        list.push(candId);
    }
    window._cpSimpleSelectedCandIds[crop] = list;
    runCpSimpleSimulation({ keepScroll: true });
}
window.toggleCpSimpleCandidate = toggleCpSimpleCandidate;

/** 全候補の一括採用または全解除 */
function setAllCpSimpleCandidates(crop, selectAll) {
    if (!crop) return;
    if (!window._cpSimpleSelectedCandIds) window._cpSimpleSelectedCandIds = {};
    const cropRes = (window._cpSimpleCropResults || {})[crop];
    if (!cropRes || !Array.isArray(cropRes.allCandidates)) return;

    if (selectAll) {
        window._cpSimpleSelectedCandIds[crop] = cropRes.allCandidates.map(c => c.id);
    } else {
        window._cpSimpleSelectedCandIds[crop] = [];
    }
    runCpSimpleSimulation({ keepScroll: true });
}
window.setAllCpSimpleCandidates = setAllCpSimpleCandidates;

/** 作物アイコン取得 */
function getCpCropIcon(crop) {
    const c = String(crop || '');
    if (c.includes('キャベツ')) return '🥬';
    if (c.includes('レタス')) return '🥗';
    if (c.includes('ブロッコリー')) return '🥦';
    if (c.includes('ネギ')) return '🧅';
    if (c.includes('トマト')) return '🍅';
    if (c.includes('キュウリ')) return '🥒';
    if (c.includes('ナス')) return '🍆';
    if (c.includes('トウモロコシ')) return '🌽';
    if (c.includes('ニンジン')) return '🥕';
    if (c.includes('ダイコン')) return '🥣';
    if (c.includes('ジャガイモ')) return '🥔';
    if (c.includes('サツマイモ')) return '🍠';
    if (c.includes('タマネギ')) return '🧅';
    if (c.includes('ホウレンソウ') || c.includes('コマツナ')) return '🥬';
    if (c.includes('ハクサイ')) return '🥬';
    if (c.includes('ピーマン')) return '🫑';
    if (c.includes('エダマメ')) return '🫛';
    return '🌱';
}
window.getCpCropIcon = getCpCropIcon;

/** 作物別の年間ガントチャートカレンダーの生成（72半旬グリッド） */
function buildCpSimpleCropGanttHtml(plannedCroptypes, crop) {
    if (!Array.isArray(plannedCroptypes) || !plannedCroptypes.length) {
        return '<div style="font-size:12px; color:#64748b; padding:16px 12px; text-align:center; background:#f8fafc; border:1px dashed #cbd5e1; border-radius:8px;">現在カレンダーに反映されている作型はありません。<br><span style="font-size:11px; color:#94a3b8;">上の「作型・品種候補」から「＋ カレンダーに追加」をタップして作型を選んでください。</span></div>';
    }

    const PERIOD_LABELS = ['上前', '上後', '中前', '中後', '下前', '下後'];
    const tempGuide = (window.PassionMapTempGuide && typeof window.PassionMapTempGuide.getSimpleGanttTempData === 'function')
        ? window.PassionMapTempGuide.getSimpleGanttTempData(crop)
        : null;
    const over72 = tempGuide && Array.isArray(tempGuide.over72) ? tempGuide.over72 : null;
    const overMonths = tempGuide && Array.isArray(tempGuide.overMonths) ? tempGuide.overMonths : null;

    let html = '<div style="overflow-x:auto; background:#fff; border:1px solid #cbd5e1; border-radius:6px; box-shadow:inset 0 1px 2px rgba(0,0,0,0.03);">';
    html += '<table style="min-width:620px; width:100%; border-collapse:collapse; font-size:10px; table-layout:fixed;">';

    // 1. 月ヘッダー行
    html += '<thead><tr style="background:#f1f5f9; border-bottom:1px solid #cbd5e1;">';
    html += '<th style="width:140px; padding:5px 6px; text-align:left; font-size:11px; color:#334155; font-weight:bold; white-space:nowrap; border-right:1px solid #cbd5e1;">作型 / 月</th>';
    for (let m = 1; m <= 12; m++) {
        html += `<th colspan="6" style="padding:4px 0; text-align:center; font-size:10px; color:#475569; font-weight:bold; border-right:1px solid #cbd5e1;">${m}月</th>`;
    }
    html += '</tr>';
    if (tempGuide && tempGuide.monthly) {
        const isTmean = tempGuide.metric === 'tmean';
        const metricLabel = isTmean ? '日平均' : '最高';
        const mArr = isTmean ? tempGuide.monthly.tmean : tempGuide.monthly.tmax;
        html += '<tr style="background:#fff8f8; border-bottom:1px solid #cbd5e1;">';
        html += `<th style="padding:2px 6px; text-align:left; font-size:9px; color:#5d4037; font-weight:bold; white-space:nowrap; border-right:1px solid #cbd5e1;" title="${escCpSimple(tempGuide.location)}（${escCpSimple(tempGuide.years)}）">🌡️ 平年(${metricLabel})</th>`;
        for (let m = 0; m < 12; m++) {
            const val = Number(mArr[m]);
            const isOver = (overMonths && overMonths[m]) || (isFinite(val) && val >= tempGuide.threshold);
            const thBg = isOver ? '#ffcdd2' : '#f8fafc';
            const thColor = isOver ? '#b71c1c' : '#475569';
            const thTitle = `${m + 1}月平年（${metricLabel} ${isFinite(val) ? val.toFixed(1) : '-'}℃ / 最高 ${Number(tempGuide.monthly.tmax[m]).toFixed(1)}℃）` +
                (isOver ? `\n🚫 ${crop || tempGuide.profile.displayName}上限(${tempGuide.threshold}℃)以上：${tempGuide.profile.reason}` : '');
            html += `<th colspan="6" style="padding:2px 0; text-align:center; font-size:9px; font-weight:${isOver ? 'bold' : 'normal'}; background:${thBg}; color:${thColor}; border-right:1px solid #cbd5e1;" title="${escCpSimple(thTitle)}">${isFinite(val) ? Math.round(val) : '-'}℃${isOver ? '🚫' : ''}</th>`;
        }
        html += '</tr>';
    }
    html += '</thead>';

    // 2. 作型ごとのガント行
    html += '<tbody>';
    const hotWarnRows = [];
    plannedCroptypes.forEach((type, idx) => {
        const sowing = new Set(normalizeCroptypeCellIndices(type.sowing));
        const planting = new Set(normalizeCroptypeCellIndices(type.planting));
        const harvesting = new Set(normalizeCroptypeCellIndices(type.harvesting));
        let hasHotHarvest = false;

        const bgRow = (idx % 2 === 0) ? '#ffffff' : '#fafafa';
        html += `<tr style="background:${bgRow}; border-bottom:1px solid #e2e8f0;">`;
        html += `<td style="padding:4px 6px; font-size:10px; font-weight:bold; color:#1e293b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; border-right:1px solid #cbd5e1;" title="${escCpSimple(type.name)}（品種: ${escCpSimple(type.variety)}）">`;
        html += `<div style="overflow:hidden; text-overflow:ellipsis; line-height:1.2;">`;
        html += `  <div style="color:#0f172a; font-weight:bold;">${escCpSimple(type.name)}</div>`;
        html += `  <div style="font-size:9px; color:#6a1b9a;">品種: <b>${escCpSimple(type.variety)}</b>${window.PassionMapAlerts ? window.PassionMapAlerts.buildVarietyBadgeHtml(crop, type.variety, { compact: true }) : ''}</div>`;
        html += `</div>`;
        html += `</td>`;

        for (let col = 0; col < 72; col++) {
            const m = Math.floor(col / 6) + 1;
            const pIdx = col % 6;
            const isMonthEnd = (pIdx === 5);
            const borderRight = isMonthEnd ? 'border-right:1px solid #cbd5e1;' : 'border-right:1px dotted #f1f5f9;';
            const isOverCol = !!(over72 && over72[col]);

            let cellBg = 'transparent';
            let taskText = '';
            if (harvesting.has(col)) {
                cellBg = '#FF9800'; // 収穫
                taskText = '収穫期';
                if (isOverCol) hasHotHarvest = true;
            } else if (planting.has(col)) {
                cellBg = '#4CAF50'; // 定植
                taskText = '定植期';
            } else if (sowing.has(col)) {
                cellBg = '#8D6E63'; // 播種
                taskText = '播種期';
            }

            const overBgCss = isOverCol
                ? 'background-image:repeating-linear-gradient(-45deg, rgba(229,57,53,0.14) 0px, rgba(229,57,53,0.14) 3px, rgba(255,235,238,0.22) 3px, rgba(255,235,238,0.22) 6px);'
                : '';
            let title = taskText ? `${m}月${PERIOD_LABELS[pIdx]}：${taskText}（${type.name} / 品種: ${type.variety}）` : '';
            if (isOverCol && tempGuide) {
                if (taskText === '収穫期') {
                    title += `\n⚠️ 高温不可範囲(${tempGuide.threshold}℃以上)：${tempGuide.profile.reason}`;
                } else if (!title) {
                    title = `${m}月${PERIOD_LABELS[pIdx]}：高温栽培不可範囲（${tempGuide.threshold}℃以上）`;
                }
            }
            const hotOutline = (isOverCol && taskText === '収穫期') ? 'outline:1.5px solid #d32f2f;' : '';
            html += `<td style="padding:0; height:20px; ${borderRight} ${overBgCss} text-align:center; vertical-align:middle;" title="${escCpSimple(title)}">`;
            if (cellBg !== 'transparent') {
                html += `<div style="width:100%; height:14px; background:${cellBg}; border-radius:2px; box-shadow:0 1px 2px rgba(0,0,0,0.12); ${hotOutline}"></div>`;
            }
            html += `</td>`;
        }
        html += '</tr>';
        if (hasHotHarvest) hotWarnRows.push(type.name || type.variety || '作型');
    });
    html += '</tbody></table></div>';
    if (tempGuide) {
        const rangeText = tempGuide.rangeSummary
            ? `栽培不可範囲: <b style="color:#b71c1c;">${escCpSimple(tempGuide.rangeSummary)}</b>（${escCpSimple(tempGuide.profile.reason)}）`
            : '年間通して上限未満';
        html += `<div style="margin-top:6px; padding:5px 8px; border-radius:5px; font-size:10px; line-height:1.4; background:${tempGuide.rangeSummary ? '#fff5f5' : '#f0fdf4'}; border:1px solid ${tempGuide.rangeSummary ? '#fecaca' : '#bbf7d0'}; color:#334155;">`;
        html += `🌡️ <b>${escCpSimple(tempGuide.location)}</b>（${escCpSimple(tempGuide.years)}）基準：${escCpSimple(crop || tempGuide.profile.displayName)} 上限 <b>${tempGuide.threshold}℃以上</b> → ${rangeText}`;
        if (hotWarnRows.length) {
            html += `<div style="color:#b71c1c; font-weight:bold; margin-top:2px;">⚠️ 高温期の収穫を含む作型あり（${escCpSimple(hotWarnRows.join('、'))}）— 傷みやすく歩留まり低下の恐れ</div>`;
        }
        html += '</div>';
    }
    return html;
}
window.buildCpSimpleCropGanttHtml = buildCpSimpleCropGanttHtml;

/** 作物カードの開閉トグル（作物を押してカレンダー表示/非表示） */
function toggleCpSimpleCropCard(cropKey) {
    const body = document.getElementById('cpSimpleCropBody_' + cropKey);
    const arrow = document.getElementById('cpSimpleCropArrow_' + cropKey);
    if (!body) return;
    const isHidden = (body.style.display === 'none');
    body.style.display = isHidden ? 'flex' : 'none';
    if (arrow) arrow.textContent = isHidden ? '▼' : '▶';
}
window.toggleCpSimpleCropCard = toggleCpSimpleCropCard;

/** 作物単体のシミュレーション結果削除（左側の選択リストとも同期） */
function removeCpSimpleCropResult(crop) {
    if (!crop || !window._cpSimpleCropResults) return;
    if (!confirm(`「${crop}」のシミュレーション結果を削除しますか？`)) return;
    delete window._cpSimpleCropResults[crop];
    // 左側の選択中リストからも解除して同期
    const c = String(crop).trim();
    if (Array.isArray(_cpSimpleSelectedCrops)) {
        _cpSimpleSelectedCrops = _cpSimpleSelectedCrops.filter(item => item !== c);
        renderCpSimpleSelectedCropsUI();
        onCpSimpleSelectedCropsChanged();
    }
    refreshCpSimpleResultsView();
}
window.removeCpSimpleCropResult = removeCpSimpleCropResult;

/** 全作物のシミュレーション結果クリア */
function clearAllCpSimpleCropResults() {
    if (!confirm('すべての作物のシミュレーション結果をクリアしますか？')) return;
    window._cpSimpleCropResults = {};
    window._cpSimpleSimResult = null;
    const placeholder = document.getElementById('cpSimpleResultPlaceholder');
    const container = document.getElementById('cpSimpleResultContainer');
    if (placeholder) placeholder.style.display = 'flex';
    if (container) container.style.display = 'none';
    const listEl = document.getElementById('cpSimpleCroptypesList');
    if (listEl) listEl.innerHTML = '';
}
window.clearAllCpSimpleCropResults = clearAllCpSimpleCropResults;

/** 作物カードHTML（作物ヘッダー ＋ 作型候補選択セレクター ＋ カレンダー ＋ 品種詳細） */
function renderCpSimpleCropCardHtml_(crop, cropRes, isLastSimulated) {
    const cropKey = encodeURIComponent(crop).replace(/%/g, '_');
    const allCands = cropRes.allCandidates || [];
    const types = cropRes.plannedCroptypes || [];
    const activeIds = new Set(types.map(t => t.id));
    const totalSales = types.reduce((sum, t) => sum + (t.forecastSales || 0), 0);
    const peakArea = cropRes.peakOccArea || 0;
    const cropIcon = getCpCropIcon(crop);

    // 1. 作型・品種の候補一覧（タップでカレンダーに追加/除外）
    let candidateChipsHtml = '';
    if (allCands.length > 0) {
        allCands.forEach((cand, idx) => {
            const isAdopted = activeIds.has(cand.id);
            const harvestMonthsLabel = (cand.months || []).map(m => (m + 1) + '月').join('・');
            const bg = isAdopted ? '#faf5ff' : '#ffffff';
            const border = isAdopted ? '1.5px solid #8e24aa' : '1px solid #cbd5e1';
            const shadow = isAdopted ? '0 2px 6px rgba(142,36,170,0.12)' : 'none';

            candidateChipsHtml += `
              <div style="background:${bg}; border:${border}; border-radius:8px; padding:8px 10px; display:flex; flex-direction:column; justify-content:space-between; gap:6px; box-shadow:${shadow}; transition:all 0.15s ease;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">
                  <div style="min-width:0; flex:1;">
                    <div style="font-size:13px; font-weight:bold; color:${isAdopted ? '#4a148c' : '#1e293b'}; line-height:1.3; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escCpSimple(cand.variety)}">
                      ${escCpSimple(cand.variety)}${window.PassionMapAlerts ? window.PassionMapAlerts.buildVarietyBadgeHtml(crop, cand.variety, { compact: true }) : ''}
                    </div>
                    <div style="font-size:11px; color:#64748b; margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escCpSimple(cand.name)}">
                      ${escCpSimple(cand.name)}
                    </div>
                  </div>
                  <span style="font-size:10px; font-weight:bold; padding:2px 6px; border-radius:4px; white-space:nowrap; background:${isAdopted ? '#f3e5f5' : '#f1f5f9'}; color:${isAdopted ? '#7b1fa2' : '#475569'};">
                    収穫: ${harvestMonthsLabel || '設定なし'}
                  </span>
                </div>
                <button type="button" onclick="toggleCpSimpleCandidate('${escCpSimple(crop)}', '${cand.id}')"
                  style="width:100%; min-height:30px; font-size:11px; font-weight:bold; border-radius:6px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:4px; transition:all 0.15s ease; ${isAdopted ? 'background:#8e24aa; color:#fff; border:none; box-shadow:0 1px 4px rgba(142,36,170,0.3);' : 'background:#fff; color:#8e24aa; border:1px solid #ba68c8;'}">
                  <span>${isAdopted ? '✓ カレンダー反映中' : '＋ カレンダーに追加'}</span>
                </button>
              </div>
            `;
        });
    }

    // 2. 作物別の年間ガントチャートカレンダー（採用中の作型のみ描画）
    const calendarHtml = buildCpSimpleCropGanttHtml(types, crop);

    // 3. 品種詳細カード
    let varietiesHtml = '';
    types.forEach((type, idx) => {
        const harvestMonthsLabel = (type.months || []).map(m => (m + 1) + '月').join('〜');
        varietiesHtml += `
            <div style="background:#fff; border:1px solid #e2e8f0; border-radius:6px; padding:10px 12px; display:flex; flex-direction:column; gap:6px; box-shadow:0 1px 2px rgba(0,0,0,0.03);">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                <div style="display:flex; align-items:center; gap:8px;">
                  <span style="background:#8e24aa; color:#fff; font-size:10px; font-weight:bold; padding:2px 6px; border-radius:4px;">作型 ${idx + 1}</span>
                  <span style="font-size:13px; font-weight:bold; color:#1e293b;">${escCpSimple(type.name)}</span>
                  <span style="font-size:12px; background:#f3e5f5; color:#7b1fa2; border:1px solid #ce93d8; font-weight:bold; padding:2px 8px; border-radius:12px;">推奨品種: <b>${escCpSimple(type.variety)}</b>${window.PassionMapAlerts ? window.PassionMapAlerts.buildVarietyBadgeHtml(crop, type.variety) : ''}</span>
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                  <span style="font-size:12px; font-weight:bold; color:#e65100;">
                    見込売上 ${Math.round((type.forecastSales || 0) / 10000).toLocaleString()} 万円
                  </span>
                  <button type="button" onclick="toggleCpSimpleCandidate('${escCpSimple(crop)}', '${type.id}')" style="background:#fff; border:1px solid #cbd5e1; color:#c62828; border-radius:4px; font-size:11px; padding:2px 6px; cursor:pointer;" title="カレンダーから外す">外す</button>
                </div>
              </div>
              <div style="display:flex; align-items:center; gap:12px; font-size:11px; color:#475569; flex-wrap:wrap; background:#f8fafc; padding:6px 10px; border-radius:6px; border:1px solid #f1f5f9;">
                <span>🚜 作付面積: <b style="color:#2e7d32; font-size:12px;">${type.areaA} a</b></span>
                <span>📦 トレイ数: <b>${type.trays} 枚</b></span>
                <span>🥬 予想収量: <b>${Number(type.yield || 0).toLocaleString()}</b> 個/pk</span>
                <span>📅 収穫時期: <b style="color:#e65100;">${harvestMonthsLabel}</b></span>
              </div>
            </div>
        `;
    });

    const uniqueVarieties = Array.from(new Set(types.map(t => escCpSimple(t.variety)).filter(Boolean)));
    let varietySummaryText = '';
    if (uniqueVarieties.length === 0) {
        varietySummaryText = '未選択（候補から追加してください）';
    } else if (uniqueVarieties.length <= 4) {
        varietySummaryText = uniqueVarieties.join('、');
    } else {
        varietySummaryText = uniqueVarieties.slice(0, 4).join('、') + ` など他${uniqueVarieties.length - 4}品種`;
    }
    const fullVarietiesTooltip = uniqueVarieties.join('、');

    return `
      <div class="cp-simple-crop-card" id="cpSimpleCropCard_${cropKey}" style="background:#fff; border:1px solid #cbd5e1; border-radius:10px; box-shadow:0 2px 6px rgba(0,0,0,0.04); overflow:hidden;">
        <!-- 作物ヘッダー（クリックで作物を押してカレンダー・詳細を開閉） -->
        <div class="cp-simple-crop-header" onclick="toggleCpSimpleCropCard('${cropKey}')" style="padding:12px 14px; background:linear-gradient(135deg, #f0fdf4 0%, #ffffff 100%); border-bottom:1px solid #e2e8f0; cursor:pointer; display:flex; justify-content:space-between; align-items:center; user-select:none; gap:12px;" title="クリックで作物別カレンダーを展開/折りたたみ">
          <!-- 左側: アイコン ＆ 作物名 ＆ 反映数 ＆ 推奨品種概要 -->
          <div class="cp-simple-crop-head-left" style="display:flex; align-items:center; gap:10px; flex:1; min-width:0; overflow:hidden;">
            <span style="font-size:22px; flex-shrink:0;">${cropIcon}</span>
            <div style="flex:1; min-width:0; overflow:hidden;">
              <div class="cp-simple-crop-title-row" style="display:flex; align-items:center; gap:8px;">
                <span style="font-size:15px; font-weight:bold; color:#166534; white-space:nowrap;">${escCpSimple(crop)}</span>
                <span style="font-size:11px; font-weight:bold; background:${types.length > 0 ? '#dcfce7' : '#f1f5f9'}; color:${types.length > 0 ? '#15803d' : '#64748b'}; border:1px solid ${types.length > 0 ? '#86efac' : '#cbd5e1'}; padding:1px 8px; border-radius:12px; white-space:nowrap;">
                  ${types.length} 作型カレンダー反映中（候補全${allCands.length}件）
                </span>
              </div>
              <div style="font-size:11px; color:#64748b; margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="推奨品種: ${fullVarietiesTooltip}">
                カレンダー反映品種: <b style="color:#1e293b;">${varietySummaryText}</b>
              </div>
            </div>
          </div>
          <!-- 右側: 売上 ＆ 面積 ＆ 操作ボタン -->
          <div class="cp-simple-crop-head-right" style="display:flex; align-items:center; gap:12px; flex-shrink:0; white-space:nowrap; margin-left:8px;">
            <div style="text-align:right; white-space:nowrap;">
              <div style="font-size:13px; font-weight:bold; color:#e65100; white-space:nowrap;">売上 ${Math.round(totalSales / 10000).toLocaleString()} 万円</div>
              <div style="font-size:11px; color:#64748b; white-space:nowrap;">ピーク面積: <b style="color:#1b5e20;">${peakArea} a</b></div>
            </div>
            <button type="button" onclick="event.stopPropagation(); removeCpSimpleCropResult('${escCpSimple(crop)}')" title="この作物を削除" style="background:none; border:none; cursor:pointer; color:#94a3b8; font-size:14px; padding:4px 6px; border-radius:4px; flex-shrink:0;" onmouseover="this.style.color='#ef4444'" onmouseout="this.style.color='#94a3b8'">🗑️</button>
            <span class="cp-simple-crop-arrow" id="cpSimpleCropArrow_${cropKey}" style="font-size:13px; color:#64748b; font-weight:bold; flex-shrink:0;">▼</span>
          </div>
        </div>

        <!-- 作物コンテンツ -->
        <div class="cp-simple-crop-body" id="cpSimpleCropBody_${cropKey}" style="padding:12px 14px; display:flex; flex-direction:column; gap:12px;">
          
          <!-- 1. 作型・品種の候補一覧（タップでカレンダーに追加／除外） -->
          <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">
              <div style="display:flex; align-items:center; gap:6px;">
                <span style="font-size:13px; font-weight:bold; color:#1e293b;">💡 ${escCpSimple(crop)}の作型・品種候補</span>
                <span style="font-size:11px; background:#ede9fe; color:#6d28d9; border:1px solid #ddd6fe; padding:1px 8px; border-radius:999px; font-weight:bold;">
                  ${types.length} / ${allCands.length} 件 カレンダー反映中
                </span>
              </div>
              <div style="display:flex; gap:6px; align-items:center;">
                <button type="button" onclick="setAllCpSimpleCandidates('${escCpSimple(crop)}', true)" style="font-size:11px; font-weight:bold; padding:3px 8px; background:#fff; border:1px solid #cbd5e1; border-radius:4px; cursor:pointer; color:#1e293b;">全選択</button>
                <button type="button" onclick="setAllCpSimpleCandidates('${escCpSimple(crop)}', false)" style="font-size:11px; font-weight:bold; padding:3px 8px; background:#fff; border:1px solid #cbd5e1; border-radius:4px; cursor:pointer; color:#be123c;">全解除</button>
              </div>
            </div>
            <div style="font-size:11px; color:#64748b; margin-bottom:10px;">
              下の候補から、作付けしたい品種の<b>［＋ カレンダーに追加］</b>をタップしてください。選んだ品種だけがカレンダーと売上・面積に反映されます。
            </div>
            <div class="cp-simple-cand-grid" style="display:grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap:8px; max-height:280px; overflow-y:auto; padding-right:4px;">
              ${candidateChipsHtml}
            </div>
          </div>

          <!-- 2. 作物別年間カレンダー（ガントチャート） -->
          <div style="background:#fafafa; border:1px solid #e2e8f0; border-radius:8px; padding:10px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:4px;">
              <div style="font-size:12px; font-weight:bold; color:#166534; display:flex; align-items:center; gap:6px;">
                <span>📅</span>
                <span>${escCpSimple(crop)} カレンダー反映作型タイムライン（${types.length}作型）</span>
              </div>
              <div style="display:flex; align-items:center; gap:10px; font-size:10px; color:#475569;">
                <span style="display:inline-flex; align-items:center; gap:3px;"><span style="display:inline-block; width:10px; height:10px; background:#8D6E63; border-radius:2px;"></span> 播種</span>
                <span style="display:inline-flex; align-items:center; gap:3px;"><span style="display:inline-block; width:10px; height:10px; background:#4CAF50; border-radius:2px;"></span> 定植</span>
                <span style="display:inline-flex; align-items:center; gap:3px;"><span style="display:inline-block; width:10px; height:10px; background:#FF9800; border-radius:2px;"></span> 収穫</span>
              </div>
            </div>
            ${calendarHtml}
          </div>

          <!-- 3. 品種詳細アコーディオン（カレンダー反映中の作型） -->
          <details class="cp-simple-crop-varieties-details" style="border:1px solid #cbd5e1; border-radius:8px; background:#f8fafc; overflow:hidden; ${types.length > 0 ? '' : 'display:none;'}" ${types.length > 0 ? '' : ''}>
            <summary style="padding:9px 12px; cursor:pointer; font-size:12px; font-weight:bold; color:#475569; display:flex; justify-content:space-between; align-items:center; background:#f1f5f9; user-select:none; gap:10px;">
              <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
                <span>🏷️</span>
                <span>カレンダー反映中の作型詳細（${types.length}作型）</span>
                <span style="font-size:10px; background:#e2e8f0; color:#475569; padding:1px 6px; border-radius:10px;">クリックして展開</span>
              </div>
              <div style="font-size:11px; color:#64748b; font-weight:normal; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:60%;" title="推奨品種: ${fullVarietiesTooltip}">
                反映中: <span style="font-weight:bold; color:#1e293b;">${varietySummaryText}</span>
              </div>
            </summary>
            <div style="padding:10px; display:flex; flex-direction:column; gap:8px; background:#fff; border-top:1px solid #e2e8f0;">
              ${types.length > 0 ? varietiesHtml : '<div style="font-size:11px; color:#888; text-align:center; padding:10px;">反映中の作型がありません。上の候補一覧から追加してください。</div>'}
            </div>
          </details>
        </div>
      </div>
    `;
}

/** 品目を追加して即座に再シミュレーションを実行 */
function addCpSimpleCropAndSimulate(crop) {
    if (!crop) return;
    addCpSimpleCrop(crop);
    if (typeof runCpSimpleSimulation === 'function') {
        runCpSimpleSimulation();
    }
}
window.addCpSimpleCropAndSimulate = addCpSimpleCropAndSimulate;

/** 既存の面積・作業時間設定で目標売上に近くなるおすすめ品目を算出 */
function getSuggestedCropsForConstraints_(options) {
    const maxArea = options.maxArea || 100;
    const maxWorkHours = options.maxWorkHoursLimit || 160;
    const annualTargetSum = options.annualTargetSum || 0;
    const selectedCrops = options.selectedCrops || [];

    const suggestions = [];
    const targetSalesMan = Math.round(annualTargetSum / 10000);

    Object.keys(CROP_DEFAULT_BENCHMARKS).forEach(crop => {
        if (selectedCrops.includes(crop)) return; // 既に選択中の品目は除外

        const bm = CROP_DEFAULT_BENCHMARKS[crop];
        if (!bm || !bm.price || !bm.yieldPer10a || !bm.hoursPer10a) return;

        // 10aあたりの粗収益（円）
        const revPer10a = bm.price * bm.yieldPer10a;
        const revPer1a = revPer10a / 10;
        // 1時間あたりの売上（円/時間）
        const revPerHour = Math.round(revPer10a / bm.hoursPer10a);

        // ピーク月作業時間の集中率（概ね28%）から、上限作業時間内で作付可能な最大面積（a）を推定
        const peakMonthRatio = 0.28;
        const workFeasibleArea = Math.floor((maxWorkHours / peakMonthRatio) / (bm.hoursPer10a / 10));

        // 面積上限と作業時間上限の両方を満たす実行可能面積 (a)
        const feasibleArea = Math.max(1, Math.min(maxArea, Math.max(5, workFeasibleArea)));

        // 既存条件での最大見込売上（円）
        const feasibleSales = Math.round(feasibleArea * revPer1a);
        const feasibleSalesMan = Math.round(feasibleSales / 10000);
        const achieveRate = Math.round((feasibleSales / Math.max(1, annualTargetSum)) * 100);

        // 特徴タグの選定
        const tags = [];
        if (achieveRate >= 95) {
            tags.push({ text: '目標達成可能', bg: '#dcfce7', color: '#15803d' });
        } else if (achieveRate >= 70) {
            tags.push({ text: '高達成率', bg: '#fef3c7', color: '#b45309' });
        }

        if (revPer10a >= 800000) {
            tags.push({ text: '高収益・高反収', bg: '#ede9fe', color: '#6d28d9' });
        } else if (bm.hoursPer10a <= 60) {
            tags.push({ text: '省力・時短', bg: '#e0f2fe', color: '#0369a1' });
        }

        if (revPerHour >= 7000) {
            tags.push({ text: '高時間生産性', bg: '#f1f5f9', color: '#334155' });
        }

        // スコア（目標売上への近さ・改善ポテンシャル）
        // 目標売上に対する達成率が高く、既存上限面積・作業時間内で無理なく売上を伸ばせる品目を上位に
        let score = achieveRate;
        if (revPer10a >= 800000) score += 20;
        if (workFeasibleArea < maxArea) score -= 10; // 作業時間オーバーリスクがある場合はやや減点

        suggestions.push({
            crop: crop,
            icon: (typeof getCpCropIcon === 'function') ? getCpCropIcon(crop) : '🌱',
            revPer10aMan: Math.round(revPer10a / 10000),
            hoursPer10a: bm.hoursPer10a,
            revPerHour: revPerHour,
            feasibleArea: feasibleArea,
            feasibleSalesMan: feasibleSalesMan,
            achieveRate: achieveRate,
            tags: tags,
            score: score
        });
    });

    // スコア降順（目標売上に最も近く、条件適合度の高い順）
    suggestions.sort((a, b) => b.score - a.score);
    return suggestions.slice(0, 4);
}

/** 全作物のシミュレーション結果ビューの更新 */
function refreshCpSimpleResultsView(lastSimulatedCrop) {
    const placeholder = document.getElementById('cpSimpleResultPlaceholder');
    const container = document.getElementById('cpSimpleResultContainer');

    const cropMap = window._cpSimpleCropResults || {};
    const cropKeys = Object.keys(cropMap);

    if (!cropKeys.length) {
        if (placeholder) placeholder.style.display = 'flex';
        if (container) container.style.display = 'none';
        window._cpSimpleSimResult = null;
        return;
    }

    if (placeholder) placeholder.style.display = 'none';
    if (container) container.style.display = 'flex';

    // 1. 全作物の合算集計
    let totalForecastSales = 0;
    let annualTargetSum = 0;
    let maxAreaLimit = 0;
    let maxWorkHoursLimit = 0;
    const monthlyForecastSales = new Array(12).fill(0);
    const monthlyOccArea = new Array(12).fill(0);
    const monthlyWorkHours = new Array(12).fill(0);
    const allPlannedCroptypes = [];

    cropKeys.forEach(crop => {
        const r = cropMap[crop];
        totalForecastSales += (r.totalForecastSales || 0);
        annualTargetSum += (r.annualTargetSum || 0);
        if (r.maxArea > maxAreaLimit) maxAreaLimit = r.maxArea;
        if (r.maxWorkHours > maxWorkHoursLimit) maxWorkHoursLimit = r.maxWorkHours;

        for (let m = 0; m < 12; m++) {
            monthlyForecastSales[m] += (r.monthlyForecastSales[m] || 0);
            monthlyOccArea[m] += (r.monthlyOccArea[m] || 0);
            monthlyWorkHours[m] += (r.monthlyWorkHours[m] || 0);
        }

        (r.plannedCroptypes || []).forEach(pt => {
            allPlannedCroptypes.push(Object.assign({}, pt, { crop: crop }));
        });
    });

    let peakOccArea = 0;
    let peakWorkHours = 0;
    const areaOverMonths = [];
    const workOverMonths = [];

    for (let m = 0; m < 12; m++) {
        monthlyOccArea[m] = Math.round(monthlyOccArea[m] * 10) / 10;
        monthlyWorkHours[m] = Math.round(monthlyWorkHours[m] * 10) / 10;
        monthlyForecastSales[m] = Math.round(monthlyForecastSales[m]);

        if (monthlyOccArea[m] > peakOccArea) peakOccArea = monthlyOccArea[m];
        if (monthlyWorkHours[m] > peakWorkHours) peakWorkHours = monthlyWorkHours[m];

        if (maxAreaLimit > 0 && monthlyOccArea[m] > maxAreaLimit) areaOverMonths.push(m + 1);
        if (maxWorkHoursLimit > 0 && monthlyWorkHours[m] > maxWorkHoursLimit) workOverMonths.push(m + 1);
    }

    const salesAchieveRate = Math.round((totalForecastSales / Math.max(1, annualTargetSum)) * 100);
    const areaUsageRate = Math.round((peakOccArea / Math.max(0.1, maxAreaLimit)) * 100);
    const workLoadRate = Math.round((peakWorkHours / Math.max(1, maxWorkHoursLimit)) * 100);

    // 日別換算（1日あたり作業時間 = 月間時間 ÷ 月稼働日数）
    const wtIn = (typeof getCpSimpleWorkTimeInputs_ === 'function') ? getCpSimpleWorkTimeInputs_() : { days: 20 };
    const workDaysPerMonth = wtIn.days > 0 ? wtIn.days : 20;
    const toDaily_ = (h) => Math.round((h / workDaysPerMonth) * 10) / 10;
    const dailyLimit = toDaily_(maxWorkHoursLimit);
    const peakDaily = toDaily_(peakWorkHours);

    const currentClimate = (typeof getCpSimpleClimate === 'function') ? getCpSimpleClimate() : '中間地';

    // 合算オブジェクトを互換性のため _cpSimpleSimResult に保存
    window._cpSimpleSimResult = {
        crop: cropKeys.length === 1 ? cropKeys[0] : (cropKeys.join('・')),
        climate: currentClimate,
        maxArea: maxAreaLimit,
        maxWorkHours: maxWorkHoursLimit,
        annualTargetSum: annualTargetSum,
        totalForecastSales: totalForecastSales,
        salesAchieveRate: salesAchieveRate,
        peakOccArea: peakOccArea,
        areaUsageRate: areaUsageRate,
        peakWorkHours: peakWorkHours,
        workLoadRate: workLoadRate,
        areaOverMonths: areaOverMonths,
        workOverMonths: workOverMonths,
        monthlyForecastSales: monthlyForecastSales,
        monthlyOccArea: monthlyOccArea,
        monthlyWorkHours: monthlyWorkHours,
        plannedCroptypes: allPlannedCroptypes
    };

    // 2. KPIサマリーカード
    const meta = window._cpSimpleSimGlobalMeta || {};
    const globalPeakOccAreaRaw = meta.globalPeakOccAreaRaw || peakOccArea;
    const targetSalesMan = Math.round(annualTargetSum / 10000);
    const forecastSalesMan = Math.round(totalForecastSales / 10000);
    const shortSalesYen = Math.max(0, annualTargetSum - totalForecastSales);
    const shortSalesMan = Math.round(shortSalesYen / 10000);
    const isSalesShort = salesAchieveRate < 95;
    const isAreaBottleneck = globalPeakOccAreaRaw > (maxAreaLimit + 0.1);
    const isWorkOver = workOverMonths.length > 0;

    const kpiRow = document.getElementById('cpSimpleKpiRow');
    if (kpiRow) {
        const salesColor = isSalesShort ? '#c62828' : '#2e7d32';
        const areaColor = (areaOverMonths.length || (isSalesShort && isAreaBottleneck)) ? '#c62828' : (areaUsageRate > 80 ? '#e65100' : '#2e7d32');
        const workColor = isWorkOver ? '#c62828' : (workLoadRate > 80 ? '#e65100' : '#2e7d32');

        const salesBadge = isSalesShort ? '<span style="background:#fee2e2; color:#b91c1c; font-size:10px; padding:1px 6px; border-radius:4px; font-weight:bold; margin-left:4px;">🚨 不足中</span>' : '<span style="background:#dcfce7; color:#15803d; font-size:10px; padding:1px 6px; border-radius:4px; font-weight:bold; margin-left:4px;">達成</span>';
        const areaBadge = isAreaBottleneck ? '<span style="background:#fee2e2; color:#b91c1c; font-size:10px; padding:1px 6px; border-radius:4px; font-weight:bold; margin-left:4px;">上限到達</span>' : '';
        const workBadge = isWorkOver ? '<span style="background:#fee2e2; color:#b91c1c; font-size:10px; padding:1px 6px; border-radius:4px; font-weight:bold; margin-left:4px;">超過</span>' : '';

        kpiRow.innerHTML = '' +
            '<div style="background:#fff; border:1px solid ' + (isSalesShort ? '#fca5a5' : '#e0e0e0') + '; border-radius:8px; padding:10px; text-align:center; box-shadow:0 1px 2px rgba(0,0,0,0.04);">' +
            '  <div style="font-size:11px; color:#666; font-weight:bold;">💰 見込売上合計 ' + salesBadge + '</div>' +
            '  <div style="font-size:18px; font-weight:bold; color:' + salesColor + '; margin:4px 0;">' + forecastSalesMan.toLocaleString() + '<span style="font-size:11px;">万円</span></div>' +
            '  <div style="font-size:10px; color:#888;">目標 ' + targetSalesMan.toLocaleString() + '万円 (達成率 <b>' + salesAchieveRate + '%</b>)</div>' +
            '</div>' +
            '<div style="background:#fff; border:1px solid ' + (isAreaBottleneck ? '#fca5a5' : '#e0e0e0') + '; border-radius:8px; padding:10px; text-align:center; box-shadow:0 1px 2px rgba(0,0,0,0.04);">' +
            '  <div style="font-size:11px; color:#666; font-weight:bold;">🚜 合計ピーク面積 ' + areaBadge + '</div>' +
            '  <div style="font-size:18px; font-weight:bold; color:' + areaColor + '; margin:4px 0;">' + peakOccArea + '<span style="font-size:11px;">a</span></div>' +
            '  <div style="font-size:10px; color:#888;">上限 ' + maxAreaLimit + 'a (' + areaUsageRate + '%)</div>' +
            '</div>' +
            '<div style="background:#fff; border:1px solid ' + (isWorkOver ? '#fca5a5' : '#e0e0e0') + '; border-radius:8px; padding:10px; text-align:center; box-shadow:0 1px 2px rgba(0,0,0,0.04);">' +
            '  <div style="font-size:11px; color:#666; font-weight:bold;">⏱️ ピーク作業時間/日 ' + workBadge + '</div>' +
            '  <div style="font-size:18px; font-weight:bold; color:' + workColor + '; margin:4px 0;">' + peakDaily + '<span style="font-size:11px;">h/日</span></div>' +
            '  <div style="font-size:10px; color:#888;">上限 ' + dailyLimit + 'h/日 (' + workLoadRate + '%)<br>月間 ' + peakWorkHours + 'h / ' + maxWorkHoursLimit + 'h</div>' +
            '</div>' +
            '<div style="background:#fff; border:1px solid #e0e0e0; border-radius:8px; padding:10px; text-align:center; box-shadow:0 1px 2px rgba(0,0,0,0.04);">' +
            '  <div style="font-size:11px; color:#666; font-weight:bold;">🌏 地域 / 作型</div>' +
            '  <div style="font-size:16px; font-weight:bold; color:#0369a1; margin:4px 0;">' + escCpSimple(currentClimate) + ' <span style="font-size:11px; color:#6a1b9a;">(' + allPlannedCroptypes.length + '作型)</span></div>' +
            '  <div style="font-size:10px; color:#888;">' + cropKeys.length + '品目リレー栽培</div>' +
            '</div>';
    }

    // 3. 診断・アドバイスメッセージ ＆ ボトルネック分析
    const adviceBox = document.getElementById('cpSimpleAdviceBox');
    if (adviceBox) {
        let alerts = [];
        let okPoints = [];

        okPoints.push('🌏 <b>地域基準:</b> 【' + escCpSimple(currentClimate) + '】の気候特性（' + (CP_CLIMATE_DESCRIPTIONS[currentClimate] || '') + '）に合わせて作型・作業適期をシミュレーションしています。');

        // ① 目標売上 ＆ 面積不足の診断・アラート
        if (isSalesShort) {
            if (isAreaBottleneck) {
                const neededAreaA = Math.ceil(globalPeakOccAreaRaw);
                const shortAreaA = Math.ceil(globalPeakOccAreaRaw - maxAreaLimit);
                alerts.push(
                    '🚨 <b>目標売上未達（上限面積の不足）:</b> 目標売上 <b>' + targetSalesMan.toLocaleString() + '万円</b> に対し、上限面積（' + maxAreaLimit + 'a）の制約により見込売上は <b>' + forecastSalesMan.toLocaleString() + '万円（達成率 ' + salesAchieveRate + '%）</b> で <b style="color:#b91c1c;">' + shortSalesMan.toLocaleString() + '万円不足</b> しています。<br>' +
                    '現在の選択品目で目標売上を100%達成するには約 <b>' + neededAreaA + 'a（あと +' + shortAreaA + 'a）</b> の圃場面積が必要です。'
                );
            } else {
                alerts.push(
                    '⚠️ <b>目標売上未達（収穫期・作型の空白）:</b> 年間目標売上 ' + targetSalesMan.toLocaleString() + '万円 に対し、見込売上は ' + forecastSalesMan.toLocaleString() + '万円（達成率 ' + salesAchieveRate + '%）で <b>' + shortSalesMan.toLocaleString() + '万円不足</b> しています。特定月に収穫適期の作型がないため、他品目との組み合わせをご検討ください。'
                );
            }
        } else {
            okPoints.push('🎯 <b>売上目標:</b> 年間目標に対して <b>' + salesAchieveRate + '%</b> 達成（見込売上 ' + forecastSalesMan.toLocaleString() + '万円 / 目標 ' + targetSalesMan.toLocaleString() + '万円）可能な理想的な作型規模です！');
        }

        // ② 作業時間不足（労働力オーバー）の診断・アラート
        if (isWorkOver) {
            const overDaily = Math.round((peakDaily - dailyLimit) * 10) / 10;
            const overHoursMonth = Math.round((peakWorkHours - maxWorkHoursLimit) * 10) / 10;
            alerts.push(
                '🚨 <b>作業時間不足（労働力オーバー）:</b> ' + workOverMonths.join('月・') + '月に設定上限（1日 ' + dailyLimit + 'h / 月間 ' + maxWorkHoursLimit + 'h）を超過します（最大 1日 <b>' + peakDaily + 'h</b> / 月間 <b>' + peakWorkHours + 'h</b>、<b style="color:#b91c1c;">+' + overDaily + 'h/日（月間 +' + overHoursMonth + 'h）不足</b>）。定植時期の分散や臨時雇用の確保、または省力型品目をご検討ください。'
            );
        } else {
            okPoints.push('✅ <b>作業時間:</b> 全月で上限（1日 ' + dailyLimit + 'h / 月間 ' + maxWorkHoursLimit + 'h）以内に収まっています（ピーク 1日 ' + peakDaily + 'h）。');
        }

        // ③ 圃場面積の超過（もしスケーリング後に上限超過月がある場合）
        if (areaOverMonths.length) {
            alerts.push('⚠️ <b>圃場面積の超過:</b> ' + areaOverMonths.join('月・') + '月に上限面積（' + maxAreaLimit + 'a）を超過します（最大 ' + peakOccArea + 'a 必要）。');
        } else if (!isAreaBottleneck) {
            okPoints.push('✅ <b>圃場面積:</b> 全月で上限（' + maxAreaLimit + 'a）以内に収まっています（最大 ' + peakOccArea + 'a）。');
        }

        // ④ 既存の面積・作業時間設定で目標売上に近くなるおすすめ品目サジェスト
        const suggestions = getSuggestedCropsForConstraints_({
            maxArea: maxAreaLimit,
            maxWorkHoursLimit: maxWorkHoursLimit,
            dailyLimit: dailyLimit,
            annualTargetSum: annualTargetSum,
            selectedCrops: cropKeys,
            climate: currentClimate
        });

        let suggestionsHtml = '';
        if (suggestions && suggestions.length > 0) {
            const cardsHtml = suggestions.map(s => {
                const tagSpans = (s.tags || []).map(t =>
                    '<span style="font-size:9px; padding:1px 5px; border-radius:3px; background:' + t.bg + '; color:' + t.color + '; font-weight:bold;">' + t.text + '</span>'
                ).join('');

                const achieveColor = s.achieveRate >= 95 ? '#15803d' : (s.achieveRate >= 70 ? '#b45309' : '#0369a1');

                return '' +
                    '<div style="background:#fff; border:1px solid #cbd5e1; border-radius:6px; padding:8px 10px; display:flex; flex-direction:column; justify-content:space-between; gap:5px; box-shadow:0 1px 2px rgba(0,0,0,0.03);">' +
                    '  <div>' +
                    '    <div style="display:flex; justify-content:space-between; align-items:center;">' +
                    '      <span style="font-size:13px; font-weight:bold; color:#0f172a;">' + s.icon + ' ' + escCpSimple(s.crop) + '</span>' +
                    '      <span style="font-size:11px; font-weight:bold; color:' + achieveColor + ';">達成率 ' + s.achieveRate + '%</span>' +
                    '    </div>' +
                    '    <div style="font-size:11px; color:#334155; margin-top:3px; font-weight:bold;">' +
                    '      見込売上: <span style="color:#0f172a;">約 ' + s.feasibleSalesMan.toLocaleString() + '万円</span> <span style="font-size:10px; color:#64748b; font-weight:normal;">(' + s.feasibleArea + 'a作付時)</span>' +
                    '    </div>' +
                    '    <div style="font-size:10px; color:#64748b; margin-top:2px;">' +
                    '      10aあたり: 売上 ' + s.revPer10aMan + '万円 / 工数 ' + s.hoursPer10a + 'h' +
                    '    </div>' +
                    '    <div style="display:flex; flex-wrap:wrap; gap:3px; margin-top:4px;">' +
                    tagSpans +
                    '    </div>' +
                    '  </div>' +
                    '  <button type="button" onclick="addCpSimpleCropAndSimulate(\'' + escCpSimple(s.crop) + '\')" style="width:100%; height:26px; font-size:11px; font-weight:bold; background:#7c3aed; color:#fff; border:none; border-radius:4px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:4px; margin-top:4px; transition:background 0.2s;" onmouseover="this.style.background=\'#6d28d9\'" onmouseout="this.style.background=\'#7c3aed\'" title="' + escCpSimple(s.crop) + 'を品目に追加して再シミュレーション">' +
                    '    <span>＋</span> <span>この品目を追加して再計算</span>' +
                    '  </button>' +
                    '</div>';
            }).join('');

            suggestionsHtml = '' +
                '<div style="margin-top:10px; padding:10px 12px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px;">' +
                '  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:4px;">' +
                '    <div style="font-size:12px; font-weight:bold; color:#1e293b; display:flex; align-items:center; gap:6px;">' +
                '      <span>💡</span> <span>既存の条件（上限 ' + maxAreaLimit + 'a / 1日 ' + dailyLimit + 'h）で目標売上に近くなるおすすめ品目</span>' +
                '    </div>' +
                '    <span style="font-size:10px; color:#64748b;">目標売上: ' + targetSalesMan.toLocaleString() + '万円</span>' +
                '  </div>' +
                '  <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap:8px;">' +
                cardsHtml +
                '  </div>' +
                '</div>';
        }

        let bg = alerts.length ? '#fff5f5' : '#e8f5e9';
        let border = alerts.length ? '#fca5a5' : '#c8e6c9';
        let color = alerts.length ? '#7f1d1d' : '#1b5e20';

        adviceBox.style.background = bg;
        adviceBox.style.borderColor = border;
        adviceBox.style.color = color;
        adviceBox.innerHTML = '' +
            '<div style="font-weight:bold; font-size:13px; margin-bottom:6px; display:flex; align-items:center; gap:6px;">' +
            '  <span>' + (alerts.length ? '🚨' : '💡') + '</span> <span>営農診断 ＆ ボトルネック分析</span>' +
            '</div>' +
            '<div style="display:flex; flex-direction:column; gap:5px; font-size:12px; line-height:1.5;">' +
            alerts.map(a => '<div style="background:#fff; border-left:4px solid #ef4444; padding:6px 10px; border-radius:4px; box-shadow:0 1px 2px rgba(0,0,0,0.03);">' + a + '</div>').join('') +
            okPoints.map(p => '<div style="color:#166534;">' + p + '</div>').join('') +
            '</div>' +
            suggestionsHtml;
    }

    // 4. 作物別カレンダー ＆ 推奨品種一覧（作物別にまとめて作物を押してカレンダー、品種は閉じられている）
    const listEl = document.getElementById('cpSimpleCroptypesList');
    const cropBadgeEl = document.getElementById('cpSimpleCropCountBadge');
    const badgeEl = document.getElementById('cpSimpleCroptypeCountBadge');

    if (cropBadgeEl) cropBadgeEl.textContent = cropKeys.length + ' 作物';
    if (badgeEl) badgeEl.textContent = allPlannedCroptypes.length + ' 作型';

    if (listEl) {
        let html = '';
        cropKeys.forEach(crop => {
            const isLast = (crop === lastSimulatedCrop);
            html += renderCpSimpleCropCardHtml_(crop, cropMap[crop], isLast);
        });
        listEl.innerHTML = html;
    }

    // 5. 月別シミュレーション分析テーブル（全作物合算）
    const analysisEl = document.getElementById('cpSimpleMonthlyAnalysis');
    if (analysisEl) {
        let table = '' +
          '<table style="width:100%; border-collapse:collapse; font-size:11px; text-align:center;">' +
          '  <thead>' +
          '    <tr style="background:#f5f5f5; color:#555; border-bottom:1px solid #ddd;">' +
          '      <th style="padding:6px 4px; text-align:left;">項目</th>' +
          Array.from({length:12}, (_, i) => '<th style="padding:6px 2px;">' + (i + 1) + '月</th>').join('') +
          '    </tr>' +
          '  </thead>' +
          '  <tbody>' +
          '    <tr style="border-bottom:1px solid #eee;">' +
          '      <td style="padding:6px 4px; text-align:left; font-weight:bold; color:#e65100; white-space:nowrap;">売上(万)</td>' +
          monthlyForecastSales.map((s, m) => {
              const val = Math.round(s / 10000);
              return '<td style="padding:6px 2px; color:' + (val > 0 ? '#e65100' : '#aaa') + ';">' + (val > 0 ? val : '-') + '</td>';
          }).join('') +
          '    </tr>' +
          '    <tr style="border-bottom:1px solid #eee;">' +
          '      <td style="padding:6px 4px; text-align:left; font-weight:bold; color:#2e7d32; white-space:nowrap;">面積(a)</td>' +
          monthlyOccArea.map(a => {
              const isOver = maxAreaLimit > 0 && a > maxAreaLimit;
              return '<td style="padding:6px 2px; font-weight:' + (isOver ? 'bold' : 'normal') + '; color:' + (isOver ? '#c62828' : (a > 0 ? '#2e7d32' : '#aaa')) + ';">' + (a > 0 ? a : '-') + '</td>';
          }).join('') +
          '    </tr>' +
          '    <tr>' +
          '      <td style="padding:6px 4px; text-align:left; font-weight:bold; color:#1565c0; white-space:nowrap;">労働(h)</td>' +
          monthlyWorkHours.map(w => {
              const isOver = maxWorkHoursLimit > 0 && w > maxWorkHoursLimit;
              return '<td style="padding:6px 2px; font-weight:' + (isOver ? 'bold' : 'normal') + '; color:' + (isOver ? '#c62828' : (w > 0 ? '#1565c0' : '#aaa')) + ';">' + (w > 0 ? Math.round(w) : '-') + '</td>';
          }).join('') +
          '    </tr>' +
          '    <tr style="border-top:1px solid #eee;">' +
          '      <td style="padding:6px 4px; text-align:left; font-weight:bold; color:#0d47a1; white-space:nowrap;">1日(h)</td>' +
          monthlyWorkHours.map(w => {
              const d = toDaily_(w);
              const isOver = dailyLimit > 0 && d > dailyLimit;
              return '<td style="padding:6px 2px; font-weight:' + (isOver ? 'bold' : 'normal') + '; color:' + (isOver ? '#c62828' : (d > 0 ? '#0d47a1' : '#aaa')) + ';">' + (d > 0 ? d : '-') + '</td>';
          }).join('') +
          '    </tr>' +
          '  </tbody>' +
          '</table>';
        analysisEl.innerHTML = table;
    }

    // 6. 反映ボタンのラベル更新
    const applyBtn = document.getElementById('btnApplyCpSimpleToPlan');
    if (applyBtn) {
        applyBtn.innerHTML = `<span>📅 カレンダーへ反映して微調整 <small style="font-size:11px; font-weight:normal; opacity:0.85;">(${allPlannedCroptypes.length}作型)</small></span>`;
    }
}
window.refreshCpSimpleResultsView = refreshCpSimpleResultsView;
window.renderCpSimpleResult_ = refreshCpSimpleResultsView;

/**
 * =============================================================================
 * 🚀 シミュレーション結果を計画・カレンダーへ一括反映
 * =============================================================================
 */
function applyCpSimpleResultToPlan(options) {
    const opts = options || {};
    const res = window._cpSimpleSimResult;
    if (!res || !Array.isArray(res.plannedCroptypes) || !res.plannedCroptypes.length) {
        alert('シミュレーション結果がありません。先にシミュレーションを実行してください。');
        return;
    }

    if (!opts.silent && cpPlans && cpPlans.length > 0 && cpPlans.some(p => p && p.variety && !p.isBlankStarter)) {
        if (!confirm('現在のカレンダー上の計画行をクリアして、シンプルモードの理想作型（' + res.plannedCroptypes.length + '件）で上書きしますか？')) {
            return;
        }
    }

    // テーブルのクリア
    const tbody = document.getElementById('cpTableBody');
    if (tbody) tbody.innerHTML = '';
    const leftBody = document.getElementById('cpLeftBody');
    if (leftBody) leftBody.innerHTML = '';
    cpPlans = [];
    // 開いていた保存済み計画とは別の新しい計画として扱う（元の計画を置き換えない）
    cpLoadedPlanKey = null;

    // 作物名・地域の同期（複数作物の結果では res.crop が「A・B」の表示名になるため、作型の作物を使う）
    const planCrops = Array.from(new Set(res.plannedCroptypes.map(t => normCpCrop_(t && t.crop)).filter(Boolean)));
    const primaryCrop = planCrops.indexOf(normCpCrop_(res.crop)) >= 0 ? normCpCrop_(res.crop) : (planCrops[0] || res.crop);
    if (typeof setChoiceValue === 'function') {
        setChoiceValue('cpCrop', primaryCrop, true);
        if (res.climate) setChoiceValue('cpClimate', res.climate, true);
    }
    const cropInput = document.getElementById('cpCrop');
    if (cropInput) cropInput.value = primaryCrop;
    const climateInput = document.getElementById('cpClimate');
    if (climateInput && res.climate) climateInput.value = res.climate;

    // 計画名・年度・拠点の設定
    const year = opts.yearOverride || (typeof getCpVal === 'function' ? getCpVal('cpYear') : '') || new Date().getFullYear();
    const location = opts.locationOverride || (typeof getCpVal === 'function' ? getCpVal('cpLocation') : '') || '本社';
    const planName = opts.planNameOverride || (res.crop + ' 理想作型計画 ' + year);

    const planNameInp = document.getElementById('cpPlanName');
    if (planNameInp) {
        planNameInp.value = planName;
    }

    // 各作型の追加
    res.plannedCroptypes.forEach((type, idx) => {
        const itemCrop = type.crop || primaryCrop;
        const bm = CROP_DEFAULT_BENCHMARKS[itemCrop] || {
            holes: 128, rows: 2, pSpace: 35, rSpace: 65, yieldPerPlant: 1, itemsPerPack: 1
        };
        const planId = 'plan_' + Date.now() + '_' + idx + '_' + Math.floor(Math.random() * 1000);
        const plan = {
            id: planId,
            location: location,
            crop: itemCrop,
            variety: type.variety,
            fieldCondition: (typeof getCpVal === 'function' ? getCpVal('cpFieldCondition') : '') || '露地',
            holes: bm.holes || 128,
            rows: bm.rows || 2,
            pSpace: bm.pSpace || 35,
            rSpace: bm.rSpace || 65,
            yieldPerPlant: bm.yieldPerPlant || 1,
            itemsPerPack: bm.itemsPerPack || 1,
            areaA: type.areaA,
            yieldRate: 0.9,
            seedlingSuccess: 0.9,
            harvestRatios: [],
            trays: type.trays,
            yield: type.yield,
            inputMode: 'area',
            sowing: Array.isArray(type.sowing) ? type.sowing.slice() : [],
            planting: Array.isArray(type.planting) ? type.planting.slice() : [],
            harvesting: Array.isArray(type.harvesting) ? type.harvesting.slice() : [],
            tasks: buildCpTasksFromCroptype_(type),
            fileUrl: ''
        };

        cpPlans.push(plan);
        renderCpPlanRow(plan, { deferPostRender: true });
    });
    // 作物一覧と作物ごとのパラメーターを、反映した作付けから作り直す
    resetCpNormalCrops_([primaryCrop].concat(cpPlans.map(p => p.crop)), primaryCrop);
    updateVarietyList();
    if (typeof applyCpColumnHighlights === 'function') applyCpColumnHighlights();
    cpPlans.forEach(p => {
        if (typeof window.updateRowCalculations === 'function') window.updateRowCalculations(p.id);
        if (typeof updateVarietyCardFieldsDisplay === 'function') updateVarietyCardFieldsDisplay(p.id);
    });
    if (typeof syncCpSemiAutoStepsFromPlans === 'function') syncCpSemiAutoStepsFromPlans();
    if (typeof updateCpSemiAutoHint === 'function') updateCpSemiAutoHint();
    if (typeof scheduleSyncAllRowHeights === 'function') scheduleSyncAllRowHeights(50);
    if (typeof pushCpEditHistory === 'function') pushCpEditHistory();

    if (!opts.skipCalendarOpen) {
        // カレンダー画面へ切り替え
        openCpStep(0); // ステップパネルを閉じる
        if (typeof setCpInitialSettingsOpen === 'function') {
            setCpInitialSettingsOpen(false); // カレンダーを最大化
        }

        // カレンダー上のシミュレーション反映バナーを表示
        const banner = document.getElementById('cpSimpleFromSimBanner');
        const bannerText = document.getElementById('cpSimpleFromSimBannerText');
        if (banner) {
            banner.style.display = 'flex';
            if (bannerText) {
                bannerText.textContent = `✨ クイックシミュレーションから理想作型（${res.plannedCroptypes.length}件）を反映しました。半旬カレンダーの微調整が終わったら保存してください。`;
            }
        }
    }

    if (typeof calcCpTotal === 'function') calcCpTotal();
    if (typeof refreshCpHarvestChart === 'function') refreshCpHarvestChart();
    if (typeof refreshCpHeaderContextBar === 'function') refreshCpHeaderContextBar();

    if (!opts.silent) {
        const toastMsg = '🎉 理想作型（' + res.plannedCroptypes.length + '件）を計画カレンダーへ反映しました！\n半旬カレンダーで播種・定植・収穫の微調整や保存が可能です。';
        if (typeof customAlert === 'function') {
            customAlert(toastMsg);
        } else {
            alert(toastMsg);
        }
    }
}
window.applyCpSimpleResultToPlan = applyCpSimpleResultToPlan;

/**
 * =============================================================================
 * 💾 クイックモードから栽培計画を確定・直接クラウド保存する制御
 * =============================================================================
 */
function openCpSimpleSaveConfirmModal() {
    const cropMap = window._cpSimpleCropResults || {};
    const cropKeys = Object.keys(cropMap);
    const res = window._cpSimpleSimResult;

    if (!cropKeys.length || !res || !Array.isArray(res.plannedCroptypes) || !res.plannedCroptypes.length) {
        alert('シミュレーション結果がありません。先に条件を入力して「シミュレーション」を実行してください。');
        return;
    }

    const modal = document.getElementById('cpSimpleSaveModal');
    if (!modal) return;

    // 計画名の自動生成
    const year = (typeof getCpVal === 'function' ? getCpVal('cpYear') : '') || new Date().getFullYear();
    const planNameInp = document.getElementById('cpSimpleSavePlanName');
    if (planNameInp) {
        const cropName = cropKeys.length === 1 ? cropKeys[0] : (cropKeys.join('・'));
        planNameInp.value = `${cropName} 理想作型計画 ${year}`;
    }

    // 年度の同期
    const yearSel = document.getElementById('cpSimpleSaveYear');
    if (yearSel) {
        yearSel.value = String(year);
    }

    // 拠点の選択肢と同期
    const locSel = document.getElementById('cpSimpleSaveLocation');
    const simpleLocSel = document.getElementById('cpSimpleLocation');
    if (locSel) {
        if (simpleLocSel && simpleLocSel.options.length > 1) {
            locSel.innerHTML = simpleLocSel.innerHTML;
        } else {
            // locationsから取得
            const locations = [];
            if (typeof cpMasterData !== 'undefined' && cpMasterData && Array.isArray(cpMasterData.locations)) {
                cpMasterData.locations.forEach(loc => {
                    const name = (typeof loc === 'object') ? (loc.name || loc.location) : loc;
                    if (name && !locations.includes(name)) locations.push(name);
                });
            }
            let html = '<option value="">拠点を選択してください</option>';
            locations.forEach(l => {
                html += `<option value="${escCpSimple(l)}">${escCpSimple(l)}</option>`;
            });
            locSel.innerHTML = html;
        }

        const curLoc = (typeof getCpVal === 'function' ? getCpVal('cpLocation') : '') || (simpleLocSel ? simpleLocSel.value : '');
        if (curLoc) locSel.value = curLoc;
    }

    // サマリーテキストの生成
    const summaryEl = document.getElementById('cpSimpleSaveSummaryText');
    if (summaryEl) {
        const varieties = res.plannedCroptypes.map(t => `${t.variety || t.name}（${t.areaA}a）`).join('、');
        const salesMan = Math.round((res.totalForecastSales || 0) / 10000).toLocaleString();
        summaryEl.innerHTML = `
          <div>🌱 <b>対象作物:</b> ${escCpSimple(cropKeys.join('、'))} （合計 <b>${res.plannedCroptypes.length} 作型</b>）</div>
          <div>🏷️ <b>推奨品種:</b> ${escCpSimple(varieties)}</div>
          <div>💰 <b>見込売上合計:</b> <b style="color:#e65100;">${salesMan} 万円</b> （ピーク面積: <b>${res.peakOccArea} a</b>）</div>
          <div style="margin-top:4px; font-size:11px; color:#15803d;">※「計画を保存して完了」を押すと、クラウドへ正式に保存され、半旬カレンダー画面が開きます。いつでも計画一覧から読み込めます。</div>
        `;
    }

    modal.style.display = 'flex';
}
window.openCpSimpleSaveConfirmModal = openCpSimpleSaveConfirmModal;

function closeCpSimpleSaveModal() {
    const modal = document.getElementById('cpSimpleSaveModal');
    if (modal) modal.style.display = 'none';
}
window.closeCpSimpleSaveModal = closeCpSimpleSaveModal;

async function executeCpSimpleDirectSave() {
    const nameInp = document.getElementById('cpSimpleSavePlanName');
    const yearSel = document.getElementById('cpSimpleSaveYear');
    const locSel = document.getElementById('cpSimpleSaveLocation');

    const planName = (nameInp ? nameInp.value : '').trim();
    if (!planName) {
        alert('栽培計画名を入力してください。');
        if (nameInp) nameInp.focus();
        return;
    }

    const year = yearSel ? yearSel.value : (new Date().getFullYear());
    const location = (locSel ? locSel.value : '').trim();
    if (!location) {
        alert('対象拠点を選択してください。');
        if (locSel) locSel.focus();
        return;
    }

    const btn = document.getElementById('btnConfirmCpSimpleSave');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span>⏳ クラウドへ保存中...</span>';
    }

    try {
        // 1. 基本設定（年度・拠点・計画名）を同期
        syncCpSimpleYearToMain(year);
        syncCpSimpleLocationToMain(location);

        const mainPlanNameInp = document.getElementById('cpPlanName');
        if (mainPlanNameInp) mainPlanNameInp.value = planName;

        // 2. 計画データをカレンダーテーブルへ反映
        applyCpSimpleResultToPlan({
            silent: true,
            skipCalendarOpen: true,
            planNameOverride: planName,
            locationOverride: location,
            yearOverride: year
        });

        // 3. 正式保存を実行
        const saveOk = await saveCultivationPlan({
            silent: false,
            keepOpen: true
        });

        if (saveOk !== false) {
            closeCpSimpleSaveModal();
            // カレンダー画面へ切り替え
            openCpStep(0);
            if (typeof setCpInitialSettingsOpen === 'function') {
                setCpInitialSettingsOpen(false);
            }

            // カレンダー上のシミュレーションバナーを表示
            const banner = document.getElementById('cpSimpleFromSimBanner');
            const bannerText = document.getElementById('cpSimpleFromSimBannerText');
            if (banner) {
                banner.style.display = 'flex';
                if (bannerText) {
                    bannerText.textContent = `🎉 栽培計画「${planName}」を正常にクラウドへ保存しました！半旬カレンダーの微調整も可能です。`;
                }
            }

            const successMsg = `🎉 栽培計画「${planName}」を保存しました！\n半旬カレンダーから作業スケジュールの微調整や印刷・共有が可能です。`;
            if (typeof customAlert === 'function') customAlert(successMsg);
            else alert(successMsg);
        }
    } catch (err) {
        console.error('クイック直接保存エラー:', err);
        alert('計画の保存中にエラーが発生しました: ' + (err.message || err));
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<span>💾 計画を保存して完了</span>';
        }
    }
}
window.executeCpSimpleDirectSave = executeCpSimpleDirectSave;



// =============================================================================
// 🧭 栽培計画 モード選択モーダル（シンプルモード／通常モード）制御
// =============================================================================
window._pendingCpOpenOptions = null;

function openCpModeSelectModal(options) {
    window._pendingCpOpenOptions = options ? Object.assign({}, options) : {};
    const modal = document.getElementById('cpModeSelectModal');
    if (modal) {
        modal.style.display = 'flex';
    } else {
        // モーダルDOMが存在しない場合はフォールバック
        openCultivationPlanModal(Object.assign({}, window._pendingCpOpenOptions, { skipModeChoice: true }));
    }
}
window.openCpModeSelectModal = openCpModeSelectModal;

function closeCpModeSelectModal() {
    const modal = document.getElementById('cpModeSelectModal');
    if (modal) modal.style.display = 'none';
}
window.closeCpModeSelectModal = closeCpModeSelectModal;

function selectCultivationMode(mode) {
    closeCpModeSelectModal();
    const opts = Object.assign({}, window._pendingCpOpenOptions || {}, {
        mode: mode,
        skipModeChoice: true
    });
    window._pendingCpOpenOptions = null;
    if (mode === 'multi') {
        if (typeof window.openMultiCropPlanModal === 'function') {
            window.openMultiCropPlanModal(opts);
        } else {
            alert('多品目モードの読み込み中です。数秒待ってから再度お試しください。');
        }
        return;
    }
    openCultivationPlanModal(opts);
}
window.selectCultivationMode = selectCultivationMode;
window.getCpMasterData_ = () => cpMasterData;
window.getCpPlans_ = () => cpPlans;
window.CP_CROP_DEFAULT_BENCHMARKS = CROP_DEFAULT_BENCHMARKS;

/** Step 3：選択中作物で問題報告のある品種サマリーバー更新 */
function refreshCpStep3VarietyAlertSummary_() {
    const el = document.getElementById('cpStep3VarietyAlertSummary');
    if (!el) return;
    if (!window.PassionMapAlerts) {
        el.style.display = 'none';
        el.innerHTML = '';
        return;
    }
    const crop = (typeof getCpVal === 'function' ? getCpVal('cpCrop') : '') || '';
    const alerts = window.PassionMapAlerts.getVarietyAlertsByCrop(crop);
    if (!alerts.length) {
        el.style.display = 'none';
        el.innerHTML = '';
        return;
    }
    const varieties = Array.from(new Set(alerts.map(a => a.varietyName).filter(Boolean)));
    const highCount = alerts.filter(a => a.severity === 'high').length;
    const isHigh = highCount > 0;
    const bg = isHigh ? '#FFEBEE' : '#FFF3E0';
    const bd = isHigh ? '#EF5350' : '#FFB74D';
    const fg = isHigh ? '#C62828' : '#E65100';
    const ic = isHigh ? '🚨' : '⚠️';
    const safeCrop = String(crop).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    el.style.display = 'flex';
    el.style.cssText = `display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:6px 10px; border-radius:6px; background:${bg}; border:1px solid ${bd}; color:${fg}; font-size:11.5px; font-weight:bold; margin-top:6px;`;
    el.innerHTML =
        `<span>${ic} 問題報告のある品種: ${varieties.length}品種（計${alerts.length}件${highCount ? '／重大' + highCount : ''}）</span>` +
        `<button type="button" onclick="window.PassionMapAlerts.openCropVarietyAlertsModal('${safeCrop}')" style="padding:3px 9px; background:${fg}; color:#fff; border:none; border-radius:5px; font-size:11px; font-weight:bold; cursor:pointer;">一覧を見る</button>`;
}
window.refreshCpStep3VarietyAlertSummary_ = refreshCpStep3VarietyAlertSummary_;

/** Step 4：個別計画カードの品種問題アラートバー更新 */
function refreshCpCardAlerts_(planId) {
    const bar = document.getElementById('cpVarietyAlertBar_' + planId);
    if (!bar) return;
    const plan = (Array.isArray(cpPlans) ? cpPlans : []).find(p => p && String(p.id) === String(planId));
    if (!plan || !plan.variety || !window.PassionMapAlerts) {
        bar.style.display = 'none';
        bar.innerHTML = '';
        return;
    }
    const alerts = window.PassionMapAlerts.getVarietyAlerts(plan.crop, plan.variety);
    if (!alerts.length) {
        bar.style.display = 'none';
        bar.innerHTML = '';
        return;
    }
    const sev = window.PassionMapAlerts.getMaxSeverity(alerts);
    const isHigh = sev === 'high';
    const bg = isHigh ? '#FFEBEE' : '#FFF3E0';
    const bd = isHigh ? '#EF5350' : '#FFB74D';
    const fg = isHigh ? '#C62828' : '#E65100';
    const ic = isHigh ? '🚨' : '⚠️';
    const topRaw = String(alerts[0].category || alerts[0].text || '問題あり').trim();
    const topShort = topRaw.length > 14 ? (topRaw.slice(0, 14) + '…') : topRaw;
    const safeCrop = String(plan.crop || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const safeVar = String(plan.variety || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    bar.style.display = 'block';
    bar.innerHTML = `<button type="button" onclick="window.PassionMapAlerts.openVarietyModal('${safeCrop}','${safeVar}')" title="タップで品種アラートの詳細を確認・管理" style="width:100%; text-align:left; padding:2px 5px; border-radius:4px; border:1px solid ${bd}; background:${bg}; color:${fg}; font-size:9px; font-weight:bold; cursor:pointer; line-height:1.25; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; box-sizing:border-box;">${ic} 品種問題 ${alerts.length}件: ${escapeCpHtmlAttr(topShort)} ▸</button>`;
    if (!window.cpBulkPlanLoadInProgress && typeof scheduleSyncAllRowHeights === 'function') {
        scheduleSyncAllRowHeights(40);
    }
}
window.refreshCpCardAlerts_ = refreshCpCardAlerts_;

/** 栽培計画の全アラート表示（Step 3・カード・圃場名・紐づけバナー）を一括再描画 */
function refreshAllCpAlertBadges() {
    try {
        if (typeof refreshChoiceButtons === 'function') refreshChoiceButtons('cpVariety');
    } catch (e) {}
    try { refreshCpStep3VarietyAlertSummary_(); } catch (e) {}
    (Array.isArray(cpPlans) ? cpPlans : []).forEach(plan => {
        if (!plan || !plan.id) return;
        try {
            if (typeof refreshCpPlanVarietySelect === 'function') refreshCpPlanVarietySelect(plan.id);
        } catch (e) {}
        try { refreshCpCardAlerts_(plan.id); } catch (e) {}
        try {
            if (typeof updateVarietyCardFieldsDisplay === 'function') updateVarietyCardFieldsDisplay(plan.id);
        } catch (e) {}
    });
    try {
        if (typeof updateCpFieldAttachBanner === 'function') updateCpFieldAttachBanner();
    } catch (e) {}
}
window.refreshAllCpAlertBadges = refreshAllCpAlertBadges;

if (window.PassionMapAlerts && typeof window.PassionMapAlerts.registerRefreshCallback === 'function') {
    window.PassionMapAlerts.registerRefreshCallback(() => {
        refreshAllCpAlertBadges();
        if (typeof window.highlightSelectedFieldsOnMap === 'function' && window.isMapSelectingField) {
            window.highlightSelectedFieldsOnMap();
        }
        if (typeof window.updateFieldSelectionBanner === 'function' && window.isMapSelectingField) {
            window.updateFieldSelectionBanner();
        }
        if (typeof window.updateMapVisuals === 'function' && !window.isMapSelectingField && !window.isFieldCultivationMode && !window.isMultiCropMapPicking) {
            window.updateMapVisuals();
        }
    });
}


