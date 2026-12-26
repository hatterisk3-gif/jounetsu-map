
let map;
let polygons = [];
let markers = [];
let currentStaffId = localStorage.getItem('passionMapUserId') || '';
let currentUserRole = localStorage.getItem('passionMapUserRole') || '';
let currentUserName = localStorage.getItem('passionMapUserName') || '';
let manureHistory = JSON.parse(localStorage.getItem('manureHistory') || '[]');
let lastWeatherFetchPos = null;
let isFirstBoundsFit = true;
let latestUserPos = null;
let userLocationMarker = null;

// Status colors
const STATUS_COLORS = {
    'none': '#2196F3',
    'request': '#F44336',
    'accepted': '#FF9800',
    'inprogress': '#FFEB3B',
    'completed': '#4CAF50',
    'canceled': '#FFFFFF'
};

const STATUS_LABELS = {
    'none': '未着手',
    'request': '依頼中',
    'accepted': '予定',
    'inprogress': '途中',
    'completed': '完了',
    'canceled': '中止'
};

/** 生産管理MAPの作業カテゴリ（堆肥散布=既存ステータスの移行先） */
const COMPOST_CATEGORY_ID = 'compost';
const DEFAULT_PROD_CATEGORIES = [
    { id: 'ridge_crush', name: '畝つぶし', order: 1 },
    { id: 'compost', name: '堆肥散布', order: 2 },
    { id: 'dolomite', name: '苦土石灰散布', order: 3 },
    { id: 'forward_pull', name: '正転引き', order: 4 },
    { id: 'fertilizer', name: '肥料散布', order: 5 },
    { id: 'forward_pull_finish', name: '正転引き（仕上げ）', order: 6 },
    { id: 'ridge_make', name: '畝立て', order: 7 }
];
let prodCategories = JSON.parse(localStorage.getItem('prodMgmtCategories') || 'null') || DEFAULT_PROD_CATEGORIES.slice();
let activeProdCategoryId = localStorage.getItem('prodMgmtActiveCategory') || COMPOST_CATEGORY_ID;

function emptyCatStatus() {
    return {
        status: 'none',
        deadline: '',
        scheduled_date: '',
        cancel_reason: '',
        has_pin: false,
        route_selected: false
    };
}

/** 旧フラット形式を catStatuses.compost に紐づけ */
function migratePDataManure(pData) {
    if (!pData || typeof pData !== 'object') return pData;
    if (!pData.catStatuses || typeof pData.catStatuses !== 'object') pData.catStatuses = {};
    if (!pData.catStatuses[COMPOST_CATEGORY_ID]) {
        pData.catStatuses[COMPOST_CATEGORY_ID] = {
            status: pData.manure_status || 'none',
            deadline: pData.manure_deadline || '',
            scheduled_date: pData.manure_scheduled_date || '',
            cancel_reason: pData.manure_cancel_reason || '',
            has_pin: !!pData.manure_has_pin,
            route_selected: !!pData.manure_route_selected
        };
    }
    // フラットは堆肥と同期（ルート設定・定植など既存処理互換）
    const compost = pData.catStatuses[COMPOST_CATEGORY_ID];
    // catStatuses 先行作成時に route_selected が欠けていても旧フラットから復元
    if (compost.route_selected == null && pData.manure_route_selected) {
        compost.route_selected = true;
    }
    compost.route_selected = !!compost.route_selected;
    pData.manure_status = compost.status || 'none';
    pData.manure_deadline = compost.deadline || '';
    pData.manure_scheduled_date = compost.scheduled_date || '';
    pData.manure_cancel_reason = compost.cancel_reason || '';
    pData.manure_has_pin = !!compost.has_pin;
    pData.manure_route_selected = !!compost.route_selected;
    return pData;
}

function getCatStatus(pData, catId) {
    migratePDataManure(pData);
    const id = catId || activeProdCategoryId || COMPOST_CATEGORY_ID;
    if (!pData.catStatuses[id]) pData.catStatuses[id] = emptyCatStatus();
    return pData.catStatuses[id];
}

function getActiveCategoryStatus(pData) {
    return getCatStatus(pData, activeProdCategoryId).status || 'none';
}

function getProdCategoryName(catId) {
    const c = (prodCategories || []).find(x => x && x.id === catId);
    return c ? c.name : catId;
}

function setProdCategories(list) {
    if (!Array.isArray(list) || !list.length) return;
    prodCategories = list.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    localStorage.setItem('prodMgmtCategories', JSON.stringify(prodCategories));
    if (!prodCategories.some(c => c.id === activeProdCategoryId)) {
        activeProdCategoryId = COMPOST_CATEGORY_ID;
        localStorage.setItem('prodMgmtActiveCategory', activeProdCategoryId);
    }
    renderProdCategorySelect();
}

function setActiveProdCategory(catId) {
    if (!catId) return;
    activeProdCategoryId = catId;
    localStorage.setItem('prodMgmtActiveCategory', catId);
    renderProdCategorySelect();
    // 地図色をカテゴリ切替に追従
    if (polygons && polygons.length) {
        polygons.forEach(p => {
            if (!p.pData) return;
            const st = getActiveCategoryStatus(p.pData);
            const color = STATUS_COLORS[st] || STATUS_COLORS.none;
            p.setOptions({ strokeColor: color, fillColor: color });
            p._manureStatus = st;
        });
        markers.forEach(m => {
            if (!m.pData) return;
            m._manureStatus = getActiveCategoryStatus(m.pData);
        });
        applyFilter();
    }
    if (window._soilMoistureOverlayOn && typeof window.applySoilMoistureColors === 'function') {
        window.applySoilMoistureColors();
    }
}

function renderProdCategorySelect() {
    const sel = document.getElementById('prodCategorySelect');
    if (!sel) return;
    const cur = activeProdCategoryId;
    sel.innerHTML = (prodCategories || []).map(c =>
        `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${c.name}</option>`
    ).join('');
}

/** 保存用 manureData JSON オブジェクトを組み立て */
function buildManureDataPayload(pData) {
    migratePDataManure(pData);
    return {
        catStatuses: pData.catStatuses || {},
        manure_status: pData.manure_status || 'none',
        manure_deadline: pData.manure_deadline || '',
        manure_scheduled_date: pData.manure_scheduled_date || '',
        manure_cancel_reason: pData.manure_cancel_reason || '',
        manure_has_pin: !!pData.manure_has_pin,
        manure_route_selected: !!pData.manure_route_selected,
        transplant_jun: pData.transplant_jun || ''
    };
}

/** 指定カテゴリのステータスを更新（堆肥ならフラット項目も同期） */
function applyCategoryStatusUpdate(pData, catId, patch) {
    migratePDataManure(pData);
    const id = catId || activeProdCategoryId || COMPOST_CATEGORY_ID;
    const c = getCatStatus(pData, id);
    Object.assign(c, patch || {});
    if (id === COMPOST_CATEGORY_ID) {
        pData.manure_status = c.status || 'none';
        pData.manure_deadline = c.deadline || '';
        pData.manure_scheduled_date = c.scheduled_date || '';
        pData.manure_cancel_reason = c.cancel_reason || '';
        pData.manure_has_pin = !!c.has_pin;
        pData.manure_route_selected = !!c.route_selected;
    }
}

/** 堆肥散布カテゴリを更新し、フラット項目と同期 */
function applyCompostStatusUpdate(pData, patch) {
    applyCategoryStatusUpdate(pData, COMPOST_CATEGORY_ID, patch);
}

function getStatusLabel(status) {
    return STATUS_LABELS[status] || status;
}

// ====== 圃場ステータス同期キュー（並列送信でGASが落ちるのを防ぐ） ======
const fieldSyncQueue_ = [];
let fieldSyncRunning_ = false;
const FIELD_SYNC_GAP_MS = 350;

function enqueueFieldSync_(task) {
    return new Promise((resolve, reject) => {
        fieldSyncQueue_.push({ task, resolve, reject });
        drainFieldSyncQueue_();
    });
}

async function drainFieldSyncQueue_() {
    if (fieldSyncRunning_) return;
    fieldSyncRunning_ = true;
    while (fieldSyncQueue_.length) {
        const item = fieldSyncQueue_.shift();
        try {
            const result = await item.task();
            item.resolve(result);
        } catch (e) {
            item.reject(e);
        }
        if (fieldSyncQueue_.length) {
            await new Promise(r => setTimeout(r, FIELD_SYNC_GAP_MS));
        }
    }
    fieldSyncRunning_ = false;
}

function rememberPendingFieldSync_(pData) {
    try {
        const key = 'manurePendingSync';
        const list = JSON.parse(localStorage.getItem(key) || '[]');
        const entry = {
            id: pData.id,
            manureData: buildManureDataPayload(pData),
            updatedAt: Date.now()
        };
        const idx = list.findIndex(x => String(x.id) === String(pData.id));
        if (idx >= 0) list[idx] = entry;
        else list.push(entry);
        localStorage.setItem(key, JSON.stringify(list.slice(-80)));
    } catch (e) {
        console.warn('rememberPendingFieldSync_ failed', e);
    }
}

function clearPendingFieldSync_(fieldId) {
    try {
        const key = 'manurePendingSync';
        const list = JSON.parse(localStorage.getItem(key) || '[]');
        const next = list.filter(x => String(x.id) !== String(fieldId));
        if (next.length) localStorage.setItem(key, JSON.stringify(next));
        else localStorage.removeItem(key);
    } catch (e) {}
}

async function flushPendingFieldSyncs_() {
    let list = [];
    try {
        list = JSON.parse(localStorage.getItem('manurePendingSync') || '[]');
    } catch (e) {
        return;
    }
    if (!list.length) return;
    showMapSyncToast('☁️ 未同期の更新を再送中…', 'info');
    let ok = 0;
    for (const item of list) {
        if (!item || !item.id) continue;
        try {
            await enqueueFieldSync_(() => callGAS('updatePolygon', {
                id: item.id,
                manureData: JSON.stringify(item.manureData || {})
            }, 2, { timeoutMs: 25000 }));
            clearPendingFieldSync_(item.id);
            ok++;
        } catch (e) {
            console.warn('flushPendingFieldSyncs_ item failed', item.id, e);
        }
    }
    if (ok > 0) showMapSyncToast(`☁️ 未同期 ${ok}件をサーバーへ反映しました`, 'ok');
}

// ====== 同期トースト（楽観UI用） ======
function showMapSyncToast(msg, kind) {
    kind = kind || 'info';
    let el = document.getElementById('mapSyncToast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'mapSyncToast';
        el.style.cssText = 'position:fixed;left:50%;bottom:88px;transform:translateX(-50%);z-index:3000000;max-width:90%;padding:12px 18px;border-radius:10px;font-size:13px;font-weight:bold;box-shadow:0 4px 16px rgba(0,0,0,0.25);display:none;text-align:center;line-height:1.4;';
        document.body.appendChild(el);
    }
    el.style.background = kind === 'error' ? '#c62828' : (kind === 'ok' ? '#2e7d32' : '#1565c0');
    el.style.color = '#fff';
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(window._mapSyncToastTimer);
    window._mapSyncToastTimer = setTimeout(() => {
        if (el) el.style.display = 'none';
    }, kind === 'error' ? 8000 : 2800);
}
window.showMapSyncToast = showMapSyncToast;

function syncPolygonsGlobal_() {
    window.polygons = polygons;
}

function continueCachedMapSession_(message, toastType) {
    currentUserName = currentUserName || localStorage.getItem('passionMapUserName') || '';
    currentUserRole = currentUserRole || localStorage.getItem('passionMapUserRole') || '';
    currentStaffId = currentStaffId || localStorage.getItem('passionMapUserId') || '';
    const loginScreen = document.getElementById('loginScreen');
    if (loginScreen) loginScreen.style.display = 'none';
    updateAdminOnlyButtons();
    if (message) showMapSyncToast(message, toastType || 'error');
    loadInitData({ background: true });
}

/** 更新ボタン用: 全再読込せず、裏で最新データを取得 */
async function refreshMapData() {
    const id = localStorage.getItem('passionMapUserId');
    const pw = localStorage.getItem('passionMapUserPw');
    if (!id || !pw) {
        location.reload();
        return;
    }
    if (!map) {
        location.reload();
        return;
    }
    showMapSyncToast('🔄 最新データを確認中…', 'info');
    const loginScreen = document.getElementById('loginScreen');
    if (loginScreen) loginScreen.style.display = 'none';
    try {
        const curOrg = (window.PassionMapOrg && window.PassionMapOrg.getCurrentOrgSlug) ? window.PassionMapOrg.getCurrentOrgSlug() : (localStorage.getItem('passionMapOrgId') || localStorage.getItem('pMapAdminOrgId') || 'default');
        const result = await callGAS('login', { orgId: curOrg, userId: id, password: pw });
        if (result && result.success) {
            currentUserName = result.name;
            currentUserRole = result.role || '作業員';
            currentStaffId = result.userId || id;
            localStorage.setItem('passionMapUserName', result.name);
            localStorage.setItem('passionMapUserRole', result.role || '作業員');
            if (result.spreadsheetId) localStorage.setItem('spreadsheetId', result.spreadsheetId);
            if (window.PassionMapOrg && typeof window.PassionMapOrg.setCurrentOrg === 'function') {
                window.PassionMapOrg.setCurrentOrg(result.orgSlug || curOrg || 'default', result.orgId || '', result.orgName || '', result.role === '管理者');
            }
            updateAdminOnlyButtons();
            await loadInitData({ background: true });
        } else {
            continueCachedMapSession_('⚠️ ログイン確認に失敗（キャッシュで続行）', 'error');
        }
    } catch (e) {
        console.warn('refreshMapData failed:', e);
        continueCachedMapSession_('⚠️ 通信エラー（キャッシュで続行）', 'error');
    }
}
window.refreshMapData = refreshMapData;

function schedulePendingFieldSyncFlush_() {
    setTimeout(() => { flushPendingFieldSyncs_().catch(() => {}); }, 2500);
}

window.addEventListener('online', () => { schedulePendingFieldSyncFlush_(); });
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedulePendingFieldSyncFlush_();
});

// ====== ログイン（楽観UI: キャッシュ即表示 → 裏で同期） ======
document.addEventListener('DOMContentLoaded', () => {
    const id = localStorage.getItem('passionMapUserId');
    const pw = localStorage.getItem('passionMapUserPw');
    if (document.getElementById('loginId') && id) document.getElementById('loginId').value = id;
    if (document.getElementById('loginPw') && pw) document.getElementById('loginPw').value = pw;
    updateAdminOnlyButtons();
    renderProdCategorySelect();

    if (!(id && pw)) return;

    const loginScreen = document.getElementById('loginScreen');
    if (loginScreen) loginScreen.style.display = 'none';

    currentUserName = localStorage.getItem('passionMapUserName') || '';
    currentUserRole = localStorage.getItem('passionMapUserRole') || '';
    currentStaffId = id;

    initMap();

    const cached = localStorage.getItem('manureMapData');
    if (cached) {
        // キャッシュがあればすぐ地図を出して操作可能にする
        const cacheLoad = (window.AppLoading && AppLoading.start)
            ? AppLoading.start({
                label: '圃場データを読み込み中...',
                detail: 'キャッシュを反映しています',
                current: 1,
                total: 2,
                blocking: true,
                lockMap: true,
                delay: 0
            })
            : null;
        requestAnimationFrame(() => {
            try {
                drawPolygons(JSON.parse(cached));
                if (cacheLoad) cacheLoad.done();
                else restoreMapInteractions_();
                // キャッシュ即起動の案内トーストは出さない
                setTimeout(refreshProductionMapDisplay_, 120);
                schedulePendingFieldSyncFlush_();
                // ログイン＋最新取得は裏で（ブロックしない）
                executeLogin(true, { fromCache: true });
            } catch (ex) {
                console.warn('キャッシュ描画失敗、通常ログインへ', ex);
                if (cacheLoad) {
                    cacheLoad.update({ detail: '最新データを取得します', current: null, total: null });
                    window._mapStartupLoading = cacheLoad;
                }
                executeLogin(true);
            }
        });
    } else {
        // 初回などキャッシュなし → 完了までブロック
        window._mapStartupLoading = (window.AppLoading && AppLoading.start)
            ? AppLoading.start({
                label: '圃場管理アプリを読み込み中...',
                detail: 'ログイン状態を確認しています',
                current: 0,
                total: 4,
                blocking: true,
                lockMap: true,
                delay: 0
            })
            : null;
        executeLogin(true);
    }
});

async function executeLogin(isAuto = false, options = {}) {
    const fromCache = !!(options && options.fromCache);
    const id = document.getElementById('loginId').value;
    const pw = document.getElementById('loginPw').value;
    const btn = document.querySelector('.login-btn');
    const errObj = document.getElementById('loginError');
    const startupLoad = isAuto ? window._mapStartupLoading : null;

    if (!id || !pw) {
        if (errObj) errObj.innerText = 'スタッフIDとパスワードを入力してください';
        return;
    }

    // キャッシュ起動時はログイン確認を待たず操作可能な状態を維持
    if (fromCache) {
        currentUserName = currentUserName || localStorage.getItem('passionMapUserName') || '';
        currentUserRole = currentUserRole || localStorage.getItem('passionMapUserRole') || '';
        currentStaffId = id;
        const loginScreen = document.getElementById('loginScreen');
        if (loginScreen) loginScreen.style.display = 'none';
        updateAdminOnlyButtons();
        if (startupLoad) {
            startupLoad.done();
            window._mapStartupLoading = null;
        }
    }

    if (!isAuto && btn) { btn.innerText = "通信中..."; btn.disabled = true; }

    try {
        const curOrg = (window.PassionMapOrg && window.PassionMapOrg.getCurrentOrgSlug) ? window.PassionMapOrg.getCurrentOrgSlug() : (localStorage.getItem('passionMapOrgId') || localStorage.getItem('pMapAdminOrgId') || 'default');
        const result = await callGAS('login', { orgId: curOrg, userId: id, password: pw });
        if (result.success) {
            if (window.__pmLoggingOut) return;
            if (startupLoad && !fromCache) startupLoad.update({ detail: 'ログイン確認完了', current: 1, total: 4 });
            currentUserName = result.name;
            currentUserRole = result.role || '作業員';
            currentStaffId = result.userId || id;
            document.getElementById('loginScreen').style.display = 'none';

            localStorage.setItem('passionMapUserId', currentStaffId);
            localStorage.setItem('passionMapUserPw', pw);
            localStorage.setItem('passionMapUserName', result.name);
            localStorage.setItem('passionMapUserRole', result.role || '作業員');
            localStorage.setItem('spreadsheetId', result.spreadsheetId);
            if (window.PassionMapOrg && typeof window.PassionMapOrg.setCurrentOrg === 'function') {
                window.PassionMapOrg.setCurrentOrg(result.orgSlug || curOrg || 'default', result.orgId || '', result.orgName || '', result.role === '管理者');
            }

            if (window.PassionMapTerms && typeof PassionMapTerms.ensureAccepted === 'function') {
                await PassionMapTerms.ensureAccepted({ userId: id });
            }

            updateAdminOnlyButtons();

            if (!isAuto && !fromCache) initMap();

            if (fromCache) {
                // 既にキャッシュ描画済み → 操作可能なまま裏で最新取得
                loadInitData({ background: true });
                return;
            }

            // キャッシュで即座に地図描画（手動ログイン／キャッシュなし起動）
            const cached = localStorage.getItem('manureMapData');
            if (cached) {
                if (startupLoad) startupLoad.update({ detail: 'キャッシュを反映しています', current: 2, total: 4 });
                try {
                    drawPolygons(JSON.parse(cached));
                } catch (ex) {
                    console.warn('圃場キャッシュの描画に失敗しました。最新データを再描画します。', ex);
                }
            } else if (startupLoad) {
                startupLoad.update({ detail: '保存データを確認しました', current: 2, total: 4 });
            }

            const loaded = await loadInitData({ loadingHandle: startupLoad });
            if (startupLoad) {
                if (loaded) startupLoad.done();
                else startupLoad.fail('圃場データの読み込みに失敗しました');
                window._mapStartupLoading = null;
            }
            setTimeout(refreshProductionMapDisplay_, 120);
        } else {
            if (fromCache) {
                continueCachedMapSession_('⚠️ ログイン確認に失敗しました（キャッシュで続行中）', 'error');
                return;
            }
            document.getElementById('loginScreen').style.display = 'flex';
            if (errObj) errObj.innerText = result.message || 'ログイン失敗';
            if (btn) { btn.innerText = "ログイン"; btn.disabled = false; }
            if (startupLoad) {
                startupLoad.done();
                window._mapStartupLoading = null;
            }
            if (typeof ensureMapGesturesEnabled === 'function') ensureMapGesturesEnabled();
        }
    } catch (e) {
        if (fromCache) {
            console.warn('Cache-mode login sync failed, continuing offline:', e);
            continueCachedMapSession_('⚠️ 通信タイムアウト（キャッシュで続行中）', 'error');
            return;
        }
        if (isAuto) {
            // オフラインでもキャッシュあれば起動
            const cached = localStorage.getItem('manureMapData');
            if (cached) {
                try { drawPolygons(JSON.parse(cached)); } catch (ex) {}
                showMapSyncToast('📦 オフライン（キャッシュで続行）', 'info');
            }
            if (startupLoad) {
                if (cached) startupLoad.done();
                else startupLoad.fail('圃場データの読み込みに失敗しました');
                window._mapStartupLoading = null;
            }
            if (typeof ensureMapGesturesEnabled === 'function') ensureMapGesturesEnabled();
        } else {
            document.getElementById('loginScreen').style.display = 'flex';
            if (errObj) errObj.innerText = '通信エラー: ' + e.message;
            if (btn) { btn.innerText = "ログイン"; btn.disabled = false; }
            if (typeof ensureMapGesturesEnabled === 'function') ensureMapGesturesEnabled();
        }
    }
}

function executeLogout() {
  if (typeof window.passionMapPerformLogout === 'function') {
    window.passionMapPerformLogout();
    return;
  }
  try { window.__pmSuppressExitGuard = true; } catch (e) {}
  try { localStorage.clear(); } catch (e) {}
  location.reload();
}

/** 管理者専用ボタンの表示制御 */
function updateAdminOnlyButtons() {
    const isAdmin = currentUserRole === '管理者';
    const resetBtn = document.getElementById('btnResetAllManure');
    if (resetBtn) resetBtn.style.display = isAdmin ? 'inline-block' : 'none';
    const openAdminFieldBtn = document.getElementById('btnOpenAdminField');
    if (openAdminFieldBtn) openAdminFieldBtn.style.display = isAdmin ? 'inline-block' : 'none';
    const catEditBtn = document.getElementById('btnEditProdCategories');
    if (catEditBtn) catEditBtn.style.display = isAdmin ? 'inline-block' : 'none';
}

/** 生産管理ステータス全リセット（管理者のみ） */
async function resetAllManureStatus() {
    if (currentUserRole !== '管理者') {
        alert('管理者のみ実行できます');
        return;
    }
    if (!confirm('すべての圃場・全カテゴリのステータスを「未着手（青）」にリセットします。\nよろしいですか？')) return;

    const btn = document.getElementById('btnResetAllManure');
    const prevLabel = btn ? btn.innerText : '';
    if (btn) { btn.disabled = true; btn.innerText = 'リセット中...'; }

    try {
        const res = await callGAS('resetAllManureStatus', {
            userName: currentUserName || localStorage.getItem('passionMapUserName') || ''
        });
        // 全再取得せず、ローカルを未着手に即反映
        polygons.forEach(p => {
            if (!p.pData) return;
            migratePDataManure(p.pData);
            const cats = p.pData.catStatuses || {};
            Object.keys(cats).forEach(cid => {
                applyCategoryStatusUpdate(p.pData, cid, {
                    status: 'none',
                    deadline: '',
                    scheduled_date: '',
                    cancel_reason: '',
                    has_pin: false,
                    route_selected: false
                });
            });
            applyCompostStatusUpdate(p.pData, {
                status: 'none',
                deadline: '',
                scheduled_date: '',
                cancel_reason: '',
                has_pin: false,
                route_selected: false
            });
            refreshFieldVisual_(p.pData);
        });
        persistManureMapCache_();
        showMapSyncToast(`✅ 全リセット完了（${res && res.count != null ? res.count : 0}件）`, 'ok');
    } catch (e) {
        alert('リセットに失敗しました: ' + (e.message || e));
    } finally {
        if (btn) { btn.disabled = false; btn.innerText = prevLabel || '🔄 全リセット'; }
    }
}
window.resetAllManureStatus = resetAllManureStatus;

// ====== 管理者：圃場追加（admin.html を iframe 表示） ======
window.openAdminFieldModal = function () {
    if (currentUserRole !== '管理者') { alert('管理者のみ利用できます'); return; }
    const modal = document.getElementById('adminFieldModal');
    const iframe = document.getElementById('adminFieldIframe');
    if (!modal || !iframe) return;

    modal.style.display = 'flex';
    // map 側で見ている中心座標・ズームを admin 側へ引き継ぐ
    const center = map && typeof map.getCenter === 'function' ? map.getCenter() : null;
    const lat = center && typeof center.lat === 'function' ? center.lat() : parseFloat(localStorage.getItem('manureMapLat') || '');
    const lng = center && typeof center.lng === 'function' ? center.lng() : parseFloat(localStorage.getItem('manureMapLng') || '');
    const zoom = map && typeof map.getZoom === 'function' ? map.getZoom() : '';
    const params = new URLSearchParams({
        startDraw: '1',
        action: 'draw',
        v: String(Date.now())
    });
    if (!isNaN(lat)) params.set('lat', String(lat));
    if (!isNaN(lng)) params.set('lng', String(lng));
    if (!isNaN(parseInt(zoom, 10))) params.set('zoom', String(zoom));
    iframe.src = `admin.html?${params.toString()}`;
};

window.closeAdminFieldModal = async function () {
    const modal = document.getElementById('adminFieldModal');
    const iframe = document.getElementById('adminFieldIframe');
    if (modal) modal.style.display = 'none';
    if (iframe) iframe.src = '';

    // admin 側で最後に見ていた位置を map 側へ引き継ぐ
    const adminLat = parseFloat(localStorage.getItem('pMapAdminLastLat') || '');
    const adminLng = parseFloat(localStorage.getItem('pMapAdminLastLng') || '');
    const adminZoom = parseInt(localStorage.getItem('pMapAdminLastZoom') || '', 10);
    if (!isNaN(adminLat) && !isNaN(adminLng)) {
        localStorage.setItem('manureMapLat', String(adminLat));
        localStorage.setItem('manureMapLng', String(adminLng));
        if (map && typeof map.setCenter === 'function') {
            map.setCenter({ lat: adminLat, lng: adminLng });
            if (!isNaN(adminZoom) && typeof map.setZoom === 'function') {
                map.setZoom(adminZoom);
            }
        }
    }

    // 圃場登録後の内容を自動再読込（操作はブロックしない）
    localStorage.removeItem('manureMapData');
    try {
        showMapSyncToast('🔄 圃場データを同期中…', 'info');
        await loadInitData({ background: true });
    } catch (e) {
        console.warn('Admin close refresh failed:', e);
    }
};

// ====== 地図初期化 ======
function initMap() {
    let savedLat = localStorage.getItem('manureMapLat');
    let savedLng = localStorage.getItem('manureMapLng');
    const lat = Number(savedLat);
    const lng = Number(savedLng);
    const hasValidCenter = savedLat !== null && savedLng !== null && savedLat !== '' && savedLng !== ''
        && Number.isFinite(lat) && Number.isFinite(lng)
        && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    let centerPos = hasValidCenter ? { lat, lng } : { lat: 33.91, lng: 134.66 };
    if (!hasValidCenter) {
        localStorage.removeItem('manureMapLat');
        localStorage.removeItem('manureMapLng');
    }

    map = new google.maps.Map(document.getElementById('map'), {
        center: centerPos,
        zoom: 15,
        mapTypeId: 'satellite',
        disableDefaultUI: true,
        zoomControl: true,
        zoomControlOptions: { position: google.maps.ControlPosition.RIGHT_BOTTOM },
        streetViewControl: true,
        cameraControl: true,
        gestureHandling: 'greedy',
        scrollwheel: true,
        draggable: true,
        disableDoubleClickZoom: false
    });
    window.map = map;

    map.addListener('idle', () => {
        let center = map.getCenter();
        localStorage.setItem('manureMapLat', center.lat());
        localStorage.setItem('manureMapLng', center.lng());
        fetchWeatherAndUpdateUI();
    });

    map.addListener('click', () => {
        const sug = document.getElementById('searchSuggestions');
        if (sug) sug.style.display = 'none';
    });

    setupSearch();
    fetchTyphoonInfo();
}

function refreshProductionMapDisplay_() {
    if (!map || !window.google || !google.maps) return;
    const center = map.getCenter();
    google.maps.event.trigger(map, 'resize');
    if (center) map.setCenter(center);
}

function restoreMapInteractions_() {
    if (typeof ensureMapGesturesEnabled === 'function') {
        ensureMapGesturesEnabled();
        return;
    }
    if (map && typeof map.setOptions === 'function') {
        map.setOptions({
            gestureHandling: 'greedy',
            draggable: true,
            scrollwheel: true,
            disableDoubleClickZoom: false
        });
    }
    if (typeof hideMapDataLoading === 'function') hideMapDataLoading();
}

// ====== データ読み込み (worker.jsと同じgetInitData使用 / SWR) ======
async function loadInitData(options = {}) {
    const background = !!options.background;
    const hasCache = !!localStorage.getItem('manureMapData');
    const externalLoad = options.loadingHandle || null;
    // バックグラウンド更新時は操作をブロックしない
    const appLoad = background
        ? null
        : (externalLoad || (window.AppLoading
            ? AppLoading.start({
                label: '圃場データを読み込み中...',
                detail: 'サーバーから取得しています',
                current: 1,
                total: 3,
                blocking: true,
                lockMap: true,
                delay: 0
            })
            : null));
    const ownsLoad = !!appLoad && !externalLoad;
    if (externalLoad) externalLoad.update({ detail: '最新データを取得しています', current: 2, total: 4 });
    if (!background && !appLoad && typeof beginMapDataLoad === 'function') beginMapDataLoad('圃場データを読み込み中...');
    try {
        const data = await callGAS('getInitData');
        if (appLoad) {
            appLoad.update(externalLoad
                ? { detail: '取得データを確認しています', current: 3, total: 4 }
                : { detail: 'データを確認しています', current: 2, total: 3 });
        }
        if (data && data.prodCategories) {
            setProdCategories(data.prodCategories);
        } else {
            renderProdCategorySelect();
        }
        if (data && data.polygons) {
            const incomingCount = Array.isArray(data.polygons) ? data.polygons.length : 0;
            // 空レスポンスで既存キャッシュを消さない
            if (hasCache && incomingCount === 0) {
                console.warn('getInitData が空のためキャッシュを維持します');
                if (background) showMapSyncToast('☁️ 読み込み完了しました', 'ok');
                if (ownsLoad) appLoad.done();
                else if (!background && !appLoad) restoreMapInteractions_();
                return true;
            }
            const newDataStr = JSON.stringify(data.polygons);
            const oldDataStr = localStorage.getItem('manureMapData');
            if (newDataStr === oldDataStr) {
                if (background) {
                    console.log('変更なし：バックグラウンド再描画をスキップ');
                    showMapSyncToast('☁️ 読み込み完了しました', 'ok');
                } else {
                    console.log('変更なし：表示漏れ防止のため再描画します');
                    drawPolygons(data.polygons);
                    if (externalLoad) externalLoad.update({ detail: '地図表示の準備が完了しました', current: 4, total: 4 });
                }
                if (ownsLoad) appLoad.done();
                else if (!background && !appLoad) restoreMapInteractions_();
                setTimeout(refreshProductionMapDisplay_, 120);
                return true;
            }
            // キャッシュに保存して再描画
            localStorage.setItem('manureMapData', newDataStr);
            if (appLoad) {
                appLoad.update(externalLoad
                    ? { detail: '地図を描画しています', current: 4, total: 4 }
                    : { detail: '地図を描画しています', current: 3, total: 3 });
            }
            drawPolygons(data.polygons);
            if (background) showMapSyncToast('☁️ 読み込み完了しました（最新に更新）', 'ok');
        } else if (background) {
            showMapSyncToast('☁️ 読み込み完了しました', 'ok');
        }
        setTimeout(refreshProductionMapDisplay_, 120);
        if (ownsLoad) appLoad.done();
        else if (!background && !appLoad) restoreMapInteractions_();
        return true;
    } catch (e) {
        console.error('InitData Error:', e);
        if (background) {
            showMapSyncToast(hasCache
                ? '⚠️ 最新の読み込みに失敗しました（キャッシュで続行中）'
                : '⚠️ データの読み込みに失敗しました', 'error');
            return hasCache;
        }
        // フォアグラウンド: キャッシュから読む
        const cached = localStorage.getItem('manureMapData');
        if (cached) {
            if (appLoad) appLoad.update({ detail: 'キャッシュから復元しています', current: externalLoad ? 4 : 3, total: externalLoad ? 4 : 3 });
            try { drawPolygons(JSON.parse(cached)); } catch (ex) {}
        }
        renderProdCategorySelect();
        if (ownsLoad) {
            if (cached) appLoad.done();
            else appLoad.fail('圃場データの読み込みに失敗しました');
        } else if (!appLoad) restoreMapInteractions_();
        return !!cached;
    }
}

// ====== 圃場描画 ======
function drawPolygons(dataList) {
    if (!Array.isArray(dataList)) {
        throw new Error('圃場データの形式が正しくありません');
    }
    polygons.forEach(p => p.setMap(null));
    polygons = [];
    syncPolygonsGlobal_();
    markers.forEach(m => m.setMap(null));
    markers = [];

    const bounds = new google.maps.LatLngBounds();
    let hasPolygons = false;

    dataList.forEach(pData => {
        const coords = pData.coords;
        if (!coords || coords.length === 0) return;
        if (coords.length === 1) return; // 看板アイコンは全て表示しない

        migratePDataManure(pData);
        const manureStatus = getActiveCategoryStatus(pData);
        const color = STATUS_COLORS[manureStatus] || STATUS_COLORS['none'];

        const poly = new google.maps.Polygon({
            paths: coords,
            strokeColor: color,
            strokeOpacity: 0.8,
            strokeWeight: 2,
            fillColor: color,
            fillOpacity: 0.4,
            map: map
        });

        poly.pData = pData;
        poly._manureStatus = manureStatus;
        polygons.push(poly);
        syncPolygonsGlobal_();

        coords.forEach(pos => bounds.extend(new google.maps.LatLng(pos.lat, pos.lng)));
        hasPolygons = true;

        // ラベル表示
        const center = getPolygonCenter(coords);
        const labelText = (typeof window.formatMapFieldLabelWithArea_ === 'function')
            ? window.formatMapFieldLabelWithArea_(pData.name, resolveFieldAreaA(pData), coords)
            : (pData.name || '');
        const labelMarker = new google.maps.Marker({
            position: center,
            map: map,
            clickable: false,
            icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 },
            label: { text: labelText, color: '#fff', fontSize: '11px', fontWeight: 'bold',
                     className: 'polygon-label' }
        });
        labelMarker._manureStatus = manureStatus;
        labelMarker._fieldId = pData.id || pData.name;
        markers.push(labelMarker);

        const handleFieldClick = (e) => {
            if (window._soilMoistureOverlayOn && typeof window.openSoilMoistureFieldEditor === 'function') {
                window.openSoilMoistureFieldEditor(pData, e && e.latLng);
                return;
            }
            migratePDataManure(pData);
            const catSt = getCatStatus(pData, activeProdCategoryId);
            const hadPin = !!catSt.has_pin || (activeProdCategoryId === COMPOST_CATEGORY_ID && pData.manure_has_pin);
            if (hadPin) {
                catSt.has_pin = false;
                if (activeProdCategoryId === COMPOST_CATEGORY_ID) pData.manure_has_pin = false;
                // ピンを消す
                const pinIdx = markers.findIndex(m => m._isPinMarker && String(m._fieldId) === String(pData.id || pData.name));
                if (pinIdx !== -1) {
                    markers[pinIdx].setMap(null);
                    markers.splice(pinIdx, 1);
                }
                persistManureMapCache_();
                syncFieldToServer_(pData, { silent: true }).catch(() => {});
            }
            openManureStatusModal(pData);
        };
        poly.addListener('click', handleFieldClick);

        // 通知ピン（表示中カテゴリ）
        const showPin = !!getCatStatus(pData, activeProdCategoryId).has_pin
            || (activeProdCategoryId === COMPOST_CATEGORY_ID && pData.manure_has_pin);
        if (showPin) {
            const pinMarker = new google.maps.Marker({
                position: center,
                map: map,
                icon: 'http://maps.google.com/mapfiles/ms/icons/red-dot.png',
                title: '状態更新あり',
                zIndex: 100
            });
            pinMarker._isPinMarker = true;
            pinMarker._fieldId = pData.id || pData.name;
            pinMarker._manureStatus = manureStatus;
            pinMarker.addListener('click', handleFieldClick);
            markers.push(pinMarker);
        }
    });

    applyFilter(); // 初回描画時にもフィルタを適用
    if (hasPolygons && isFirstBoundsFit) {
        isFirstBoundsFit = false;
        map.fitBounds(bounds);
        google.maps.event.addListenerOnce(map, 'idle', () => {
            if (map.getZoom() > 18) map.setZoom(18);
        });
    }
    if (window._soilMoistureOverlayOn && typeof window.applySoilMoistureColors === 'function') {
        window.applySoilMoistureColors();
    }
}

window.applyFilter = function() {
    const checkedValues = Array.from(document.querySelectorAll('.filter-cb:checked')).map(cb => cb.value);
    polygons.forEach(p => {
        p.setMap(checkedValues.includes(p._manureStatus) ? map : null);
    });
    markers.forEach(m => {
        m.setMap(checkedValues.includes(m._manureStatus) ? map : null);
    });
};

/** 現在の地図上ポリゴンからキャッシュを書き戻す（楽観UI用） */
function persistManureMapCache_() {
    try {
        const list = polygons.map(p => p.pData).filter(Boolean);
        if (!list.length) return;
        localStorage.setItem('manureMapData', JSON.stringify(list));
    } catch (e) {
        console.warn('manureMapData cache persist failed', e);
    }
}

/** 1圃場の色・ピン・フィルタ用ステータスを即反映（全再描画しない） */
function refreshFieldVisual_(pData) {
    if (!pData || !map) return;
    migratePDataManure(pData);
    const fieldId = String(pData.id || pData.name);
    const manureStatus = getActiveCategoryStatus(pData);
    const color = STATUS_COLORS[manureStatus] || STATUS_COLORS.none;
    const showPin = !!getCatStatus(pData, activeProdCategoryId).has_pin
        || (activeProdCategoryId === COMPOST_CATEGORY_ID && pData.manure_has_pin);

    let poly = null;
    polygons.forEach(p => {
        if (!p.pData) return;
        if (String(p.pData.id || p.pData.name) !== fieldId) return;
        p.pData = pData;
        p._manureStatus = manureStatus;
        p.setOptions({ strokeColor: color, fillColor: color, fillOpacity: 0.4 });
        poly = p;
    });

    markers.forEach(m => {
        if (String(m._fieldId) !== fieldId) return;
        m._manureStatus = manureStatus;
    });

    const pinIdx = markers.findIndex(m => m._isPinMarker && String(m._fieldId) === fieldId);
    if (showPin) {
        if (pinIdx === -1 && pData.coords && pData.coords.length) {
            const center = getPolygonCenter(pData.coords);
            const pinMarker = new google.maps.Marker({
                position: center,
                map: map,
                icon: 'http://maps.google.com/mapfiles/ms/icons/red-dot.png',
                title: '状態更新あり',
                zIndex: 100
            });
            pinMarker._isPinMarker = true;
            pinMarker._fieldId = pData.id || pData.name;
            pinMarker._manureStatus = manureStatus;
            pinMarker.addListener('click', () => openManureStatusModal(pData));
            markers.push(pinMarker);
        }
    } else if (pinIdx !== -1) {
        markers[pinIdx].setMap(null);
        markers.splice(pinIdx, 1);
    }

    applyFilter();
    return poly;
}

/** サーバーへステータス同期（UIはブロックしない・キュー経由） */
function syncFieldToServer_(pData, options = {}) {
    const silent = !!options.silent;
    const rollback = options.rollback || null;
    if (!pData || !pData.id) return Promise.resolve(false);

    rememberPendingFieldSync_(pData);

    return enqueueFieldSync_(() => callGAS('updatePolygon', {
        id: pData.id,
        manureData: JSON.stringify(buildManureDataPayload(pData))
    }, 2, { timeoutMs: 25000 })).then(() => {
        clearPendingFieldSync_(pData.id);
        persistManureMapCache_();
        if (!silent) showMapSyncToast('✅ 保存しました', 'ok');
        return true;
    }).catch(e => {
        console.error('syncFieldToServer_ failed', e);
        if (typeof rollback === 'function') {
            try { rollback(); } catch (ex) {}
        }
        showMapSyncToast('⚠️ 保存に失敗しました（未同期として保持・自動再送します）: ' + (e.message || e), 'error');
        return false;
    });
}

/** 複数圃場を順番に裏同期（並列送信しない） */
async function syncFieldsToServerBatch_(pDataList, successMsg) {
    const list = (pDataList || []).filter(p => p && p.id);
    if (!list.length) return true;
    showMapSyncToast('☁️ サーバーへ同期中…', 'info');
    let failed = 0;
    for (const pData of list) {
        const ok = await syncFieldToServer_(pData, { silent: true });
        if (!ok) failed++;
    }
    if (failed === 0) {
        showMapSyncToast(successMsg || '✅ 保存しました', 'ok');
        return true;
    }
    showMapSyncToast(`⚠️ ${failed}件の保存に失敗（未同期として保持・自動再送します）`, 'error');
    return false;
}

window.toggleFilterMenu = function() {
    const menu = document.getElementById('filterMenu');
    menu.style.display = menu.style.display === 'none' ? 'flex' : 'none';
};

function getPolygonCenter(paths) {
    let bounds = new google.maps.LatLngBounds();
    paths.forEach(p => bounds.extend(p));
    return bounds.getCenter();
}

function setupSearch() {
    const input = document.getElementById('searchInput');
    const sug = document.getElementById('searchSuggestions');
    if (!input || !sug) return;
    input.oninput = () => {
        const val = input.value.toLowerCase().trim();
        sug.innerHTML = '';
        if (!val) {
            sug.style.display = 'none';
            return;
        }
        const matches = polygons.filter(p => p.pData && p.pData.name && p.pData.name.toLowerCase().includes(val));
        matches.forEach(p => {
            const d = document.createElement('div');
            d.className = 'suggestion-item';
            d.innerHTML = '🌿 ' + p.pData.name;
            d.onclick = () => {
                input.value = p.pData.name;
                sug.style.display = 'none';
                focusFieldFromSearch(p.pData);
            };
            sug.appendChild(d);
        });
        sug.style.display = matches.length ? 'block' : 'none';
    };
}

function focusFieldFromSearch(pData) {
    if (!pData || !pData.coords || pData.coords.length === 0) {
        alert('該当の圃場が見つかりません');
        return;
    }
    const center = getPolygonCenter(pData.coords);
    map.setZoom(18);
    map.panTo(center);
    setTimeout(() => openManureStatusModal(pData), 300);
}

/** 堆肥車数: 20aに1車・端数切り上げ */
function calcCompostTrucksFromAreaA(areaA) {
    const a = parseFloat(areaA) || 0;
    if (a <= 0) return 0;
    return Math.ceil(a / 20);
}

function getFieldGoogleMapsSearchUrl(pData) {
    if (!pData) return '';
    const customMapUrl = String(pData.googleMapsUrl || '').trim();
    if (customMapUrl) return customMapUrl;
    let lat = null, lng = null;
    if (pData.coords && pData.coords.length > 0) {
        try {
            const center = getPolygonCenter(pData.coords);
            if (center && typeof center.lat === 'function') {
                lat = center.lat();
                lng = center.lng();
            } else if (center && center.lat != null) {
                lat = Number(center.lat);
                lng = Number(center.lng);
            }
        } catch (e) {}
    }
    if (lat == null || lng == null || isNaN(lat) || isNaN(lng)) return '';
    return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

function resolveFieldAreaA(pData) {
    let areaA = parseFloat(pData && pData.area) || 0;
    if ((!areaA || areaA <= 0) && pData && pData.coords && pData.coords.length > 2 && typeof google === 'object' && google.maps && google.maps.geometry && google.maps.geometry.spherical) {
        try {
            const latLngs = pData.coords.map(pt => new google.maps.LatLng(pt.lat, pt.lng));
            const sqM = google.maps.geometry.spherical.computeArea(latLngs);
            areaA = Math.round(sqM / 100 * 10) / 10;
        } catch (e) {}
    }
    return areaA;
}

window.editFieldGoogleMapsUrlFromMap = async function(pData) {
    const field = pData || currentEditPoly;
    if (!field || !field.id) {
        alert('圃場情報がありません');
        return;
    }
    const current = String(field.googleMapsUrl || '').trim();
    const input = prompt(
        `「${field.name || '圃場'}」の共有GoogleマップURL（maps.app.goo.gl 等）を入力してください。\n（空欄でOKを押すとクリアされます）`,
        current
    );
    if (input === null) return;
    const nextUrl = String(input).trim();
    if (nextUrl && !/^https?:\/\//i.test(nextUrl)) {
        alert('http:// または https:// で始まるURLを入力してください。');
        return;
    }
    field.googleMapsUrl = nextUrl;
    try {
        await enqueueFieldSync_(() => callGAS('updatePolygon', {
            id: field.id,
            googleMapsUrl: nextUrl,
            userName: (typeof currentUser !== 'undefined' && currentUser) ? currentUser : ''
        }));
        const btn = document.getElementById('btnEditFieldMapUrl');
        if (btn) {
            btn.textContent = nextUrl ? '✅ 共有マップURL変更' : '🔗 共有マップURL未設定（登録）';
        }
        alert(nextUrl ? '✅ 共有GoogleマップURLを保存しました。' : '共有GoogleマップURLをクリアしました。');
    } catch (e) {
        alert('❌ 保存に失敗しました');
    }
};

window.sharePigManureRequest = function(pData) {
    const field = pData || currentEditPoly;
    if (!field) {
        alert('圃場情報がありません');
        return;
    }
    const dumpConds = Array.isArray(field.directDumpConditions)
        ? field.directDumpConditions.map(v => String(v || '').trim()).filter(Boolean)
        : [];
    const has4tDump = dumpConds.some(v => {
        const norm = v.replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
        return norm === '4トン車まで可能' || /4\s*(?:t|ｔ|トン)車まで可能/i.test(norm);
    });
    if (!has4tDump) {
        const name = field.name || 'この圃場';
        const condLine = dumpConds.length ? '\n設定されている条件：' + dumpConds.join('、') : '';
        if (!confirm('「' + name + '」は「４トン車まで可能」にチェックが入っていません。' + condLine + '\n豚糞散布の依頼を続けますか？')) return;
    }
    const name = field.name || '圃場';
    const areaA = resolveFieldAreaA(field);
    const trucks = calcCompostTrucksFromAreaA(areaA);
    const trucksLabel = trucks > 0 ? `${trucks}車` : '面積未設定';
    const url = getFieldGoogleMapsSearchUrl(field);
    const text = `${name}\n堆肥 ${trucksLabel}（20aに1車）`;
    const sharePayload = url
        ? { title: name, text: text, url: url }
        : { title: name, text: text };

    const fallbackCopy = () => {
        const full = url ? `${text}\n${url}` : text;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(full).then(() => {
                alert('📋 豚糞散布依頼の内容をコピーしました');
            }).catch(() => {
                prompt('以下をコピーしてください', full);
            });
        } else {
            prompt('以下をコピーしてください', full);
        }
    };

    if (navigator.share) {
        navigator.share(sharePayload).catch(err => {
            if (err && err.name !== 'AbortError') fallbackCopy();
        });
    } else {
        fallbackCopy();
    }
};

// ====== 生産管理ステータスモーダル ======
let currentEditPoly = null;
let currentEditCategoryId = null;

function openManureStatusModal(pData) {
    currentEditPoly = pData;
    migratePDataManure(pData);
    currentEditCategoryId = activeProdCategoryId || COMPOST_CATEGORY_ID;
    const catSt = getCatStatus(pData, currentEditCategoryId);
    const currentStatus = catSt.status || 'none';
    const deadline = catSt.deadline || '';
    const scheduled = catSt.scheduled_date || '';
    const cancelReason = catSt.cancel_reason || '';
    const isCompost = currentEditCategoryId === COMPOST_CATEGORY_ID;

    // 圃場面積の取得・算出
    let areaA = parseFloat(pData.area) || 0;
    if ((!areaA || areaA <= 0) && pData.coords && pData.coords.length > 2 && typeof google === 'object' && google.maps && google.maps.geometry && google.maps.geometry.spherical) {
        try {
            const latLngs = pData.coords.map(pt => new google.maps.LatLng(pt.lat, pt.lng));
            const sqM = google.maps.geometry.spherical.computeArea(latLngs);
            areaA = Math.round(sqM / 100 * 10) / 10;
        } catch (e) {}
    }

    let bagsStr = '-';
    let trucksStr = '-';
    let areaStr = areaA > 0 ? `${areaA.toLocaleString()} a (${Math.round(areaA * 100).toLocaleString()} ㎡)` : '未設定';

    if (areaA > 0) {
        const rawBags = areaA * 3.4;
        const roundedBags = Math.round(rawBags * 10) / 10;
        const intBags = Math.round(rawBags);
        bagsStr = (roundedBags % 1 === 0) ? `${roundedBags} 袋` : `${roundedBags} 袋 (約 ${intBags} 袋)`;
        const rawTrucks = areaA * 0.05;
        const roundedTrucks = Math.round(rawTrucks * 100) / 100;
        trucksStr = `${roundedTrucks} 車`;
    }

    const catOptions = (prodCategories || []).map(c =>
        `<option value="${c.id}" ${c.id === currentEditCategoryId ? 'selected' : ''}>${c.name}</option>`
    ).join('');

    let html = `
        <h3 style="color:#795548; margin-top:0;">🌾 生産管理ステータス変更</h3>
        <div style="margin-bottom:15px;">
            <div style="margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
                <div><strong>圃場名:</strong> ${pData.name}</div>
                <div style="font-size:13px; font-weight:bold; color:#2E7D32;">${areaStr}</div>
            </div>
            <button type="button" onclick="sharePigManureRequest(currentEditPoly)" style="width:100%; padding:10px; margin-bottom:6px; border:none; border-radius:4px; background:#8D6E63; color:white; font-weight:bold; font-size:13px; box-sizing:border-box; cursor:pointer;">🐷 豚糞散布依頼</button>
            <button type="button" id="btnEditFieldMapUrl" onclick="editFieldGoogleMapsUrlFromMap(currentEditPoly)" style="width:100%; padding:7px 10px; margin-bottom:10px; border:1px solid #BCAAA4; border-radius:4px; background:#EFEBE9; color:#5D4037; font-weight:bold; font-size:12px; box-sizing:border-box; cursor:pointer;">${pData.googleMapsUrl ? '✅ 共有マップURL変更' : '🔗 共有マップURL未設定（登録）'}</button>
            
            <div style="background:#FFF8E1; border:1px solid #FFE082; border-radius:8px; padding:12px; ${isCompost ? '' : 'display:none;'}" id="compostHintBox">
                <div style="font-weight:bold; color:#795548; margin-bottom:8px; font-size:14px; border-bottom:1px dashed #FFD54F; padding-bottom:4px; display:flex; align-items:center; gap:6px;">
                    <span>🌾 圃場面積 & 堆肥散布目安</span>
                </div>
                <div style="margin-bottom:6px; font-size:13px; color:#333; display:flex; justify-content:space-between;">
                    <span><strong>圃場面積:</strong></span>
                    <span style="font-weight:bold; color:#2E7D32;">${areaStr}</span>
                </div>
                <div style="margin-bottom:6px; font-size:13px; color:#333; display:flex; justify-content:space-between; align-items:center;">
                    <span><strong>堆肥目安 (34袋/10a):</strong></span>
                    <span style="font-weight:bold; color:#D32F2F; font-size:15px;">${bagsStr}</span>
                </div>
                <div style="font-size:13px; color:#333; display:flex; justify-content:space-between; align-items:center;">
                    <span><strong>運搬車数 (0.5車/10a):</strong></span>
                    <span style="font-weight:bold; color:#E65100; font-size:15px;">${trucksStr}</span>
                </div>
            </div>
        </div>

        <label class="form-label">カテゴリ</label>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <select id="prodStatusCategorySelect" class="form-input" onchange="onModalCategoryChange()" style="flex:1; min-width:120px;">
                ${catOptions}
            </select>
            ${currentUserRole === '管理者' ? `
            <div style="display:flex; gap:4px; flex-shrink:0;">
                <button type="button" onclick="toggleInlineCategoryEditor()" title="カテゴリ編集" style="background:#5D4037; color:white; border:none; border-radius:4px; padding:6px 10px; font-size:12px; font-weight:bold; cursor:pointer;">✏️ 編集</button>
            </div>
            ` : ''}
        </div>
        <div id="inlineCategoryEditorArea" style="display:none; margin-top:10px; background:#FFF3E0; border:1px solid #FFE0B2; border-radius:8px; padding:12px;"></div>
        
        <label class="form-label">ステータス</label>
        <select id="manureStatusSelect" class="form-input" onchange="toggleDateInputs()">
            <option value="none" ${currentStatus === 'none' ? 'selected' : ''}>${STATUS_LABELS['none']}</option>
            <option value="request" ${currentStatus === 'request' ? 'selected' : ''}>${STATUS_LABELS['request']}</option>
            <option value="accepted" ${currentStatus === 'accepted' ? 'selected' : ''}>${STATUS_LABELS['accepted']}</option>
            <option value="inprogress" ${currentStatus === 'inprogress' ? 'selected' : ''}>${STATUS_LABELS['inprogress']}</option>
            <option value="completed" ${currentStatus === 'completed' ? 'selected' : ''}>${STATUS_LABELS['completed']}</option>
            <option value="canceled" ${currentStatus === 'canceled' ? 'selected' : ''}>${STATUS_LABELS['canceled']}</option>
        </select>

        <div id="deadlineContainer" style="display: ${currentStatus === 'request' ? 'block' : 'none'};">
            <label class="form-label">期限日 (依頼時)</label>
            <input type="date" id="manureDeadline" class="form-input" value="${deadline}">
        </div>
        <div id="scheduledContainer" style="display: ${currentStatus === 'accepted' ? 'block' : 'none'};">
            <label class="form-label">予定日</label>
            <input type="date" id="manureScheduledDate" class="form-input" value="${scheduled}">
        </div>
        <div id="cancelContainer" style="display: ${currentStatus === 'canceled' ? 'block' : 'none'};">
            <label class="form-label">中止理由</label>
            <input type="text" id="manureCancelReason" class="form-input" value="${cancelReason}" placeholder="理由を入力...">
        </div>

        <div style="display:flex; gap:10px; margin-top:20px;">
            <button onclick="saveManureStatus(this)" style="flex:1; background:#4CAF50; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold;">保存</button>
            <button onclick="closeModal()" style="flex:1; background:#9e9e9e; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold;">キャンセル</button>
        </div>
    `;

    document.getElementById('modalBody').innerHTML = html;
    document.getElementById('modal').style.display = 'flex';
}

function onModalCategoryChange() {
    if (!currentEditPoly) return;
    const sel = document.getElementById('prodStatusCategorySelect');
    if (!sel) return;
    currentEditCategoryId = sel.value;
    const catSt = getCatStatus(currentEditPoly, currentEditCategoryId);
    const statusSel = document.getElementById('manureStatusSelect');
    const deadlineEl = document.getElementById('manureDeadline');
    const scheduledEl = document.getElementById('manureScheduledDate');
    const cancelEl = document.getElementById('manureCancelReason');
    if (statusSel) statusSel.value = catSt.status || 'none';
    if (deadlineEl) deadlineEl.value = catSt.deadline || '';
    if (scheduledEl) scheduledEl.value = catSt.scheduled_date || '';
    if (cancelEl) cancelEl.value = catSt.cancel_reason || '';
    const hint = document.getElementById('compostHintBox');
    if (hint) hint.style.display = (currentEditCategoryId === COMPOST_CATEGORY_ID) ? 'block' : 'none';
    toggleDateInputs();
}

function toggleDateInputs() {
    const val = document.getElementById('manureStatusSelect').value;
    document.getElementById('deadlineContainer').style.display = (val === 'request') ? 'block' : 'none';
    document.getElementById('scheduledContainer').style.display = (val === 'accepted') ? 'block' : 'none';
    const cc = document.getElementById('cancelContainer');
    if (cc) cc.style.display = (val === 'canceled') ? 'block' : 'none';
}

async function saveManureStatus(btnElement) {
    if (!currentEditPoly) return;

    const catId = (document.getElementById('prodStatusCategorySelect')
        && document.getElementById('prodStatusCategorySelect').value)
        || currentEditCategoryId
        || activeProdCategoryId
        || COMPOST_CATEGORY_ID;
    const status = document.getElementById('manureStatusSelect').value;
    const deadline = document.getElementById('manureDeadline') ? document.getElementById('manureDeadline').value : '';
    const scheduled = document.getElementById('manureScheduledDate') ? document.getElementById('manureScheduledDate').value : '';
    const cancelReason = document.getElementById('manureCancelReason') ? document.getElementById('manureCancelReason').value : '';

    const btn = btnElement || (typeof event !== 'undefined' ? event.target : null);
    if (btn) {
        btn.disabled = true;
        btn.innerText = '保存中...';
    }

    migratePDataManure(currentEditPoly);
    const catSt = getCatStatus(currentEditPoly, catId);
    const oldStatus = catSt.status || 'none';

    if (oldStatus !== status) {
        catSt.has_pin = true;
        addHistory(currentEditPoly.name + '（' + getProdCategoryName(catId) + '）', oldStatus, status);
    }

    catSt.status = status;
    catSt.deadline = (status === 'request') ? deadline : '';
    catSt.scheduled_date = (status === 'accepted') ? scheduled : '';
    catSt.cancel_reason = (status === 'canceled') ? cancelReason : '';
    catSt.route_selected = !!catSt.route_selected && (status === 'accepted' || status === 'completed');

    // 堆肥カテゴリはフラット項目と同期
    if (catId === COMPOST_CATEGORY_ID) {
        currentEditPoly.manure_status = catSt.status;
        currentEditPoly.manure_deadline = catSt.deadline;
        currentEditPoly.manure_scheduled_date = catSt.scheduled_date;
        currentEditPoly.manure_cancel_reason = catSt.cancel_reason;
        currentEditPoly.manure_has_pin = !!catSt.has_pin;
        currentEditPoly.manure_route_selected = !!catSt.route_selected;
    } else {
        migratePDataManure(currentEditPoly);
    }

    const pData = currentEditPoly;
    // 楽観UI: すぐ地図反映してモーダルを閉じ、サーバーは裏で同期
    refreshFieldVisual_(pData);
    persistManureMapCache_();
    closeModal();
    showMapSyncToast('✅ 反映しました（同期中…）', 'ok');

    syncFieldToServer_(pData, { silent: true }).then(ok => {
        if (ok) showMapSyncToast('☁️ サーバーへ保存完了', 'ok');
    });
}

function closeModal() {
    document.getElementById('modal').style.display = 'none';
}

// ====== GPS ======
function showUserLocationMarker(pos) {
    if (!userLocationMarker) {
        userLocationMarker = new google.maps.Marker({
            position: pos,
            map: map,
            icon: {
                path: google.maps.SymbolPath.CIRCLE,
                scale: 8,
                fillColor: '#4285F4',
                fillOpacity: 1,
                strokeColor: 'white',
                strokeWeight: 2
            },
            zIndex: 999
        });
    } else {
        userLocationMarker.setPosition(pos);
        userLocationMarker.setMap(map);
    }
}

function moveToCurrentLocation() {
    if (!map) return;
    const btn = document.getElementById('btnCurrentLocation');
    if (latestUserPos) {
        map.setCenter(latestUserPos);
        map.setZoom(18);
        showUserLocationMarker(latestUserPos);
        return;
    }
    if (!navigator.geolocation) {
        alert('お使いの端末ではGPSがサポートされていません。');
        return;
    }
    const orgText = btn ? btn.innerHTML : '📍';
    if (btn) { btn.innerHTML = '⌛'; btn.disabled = true; }
    navigator.geolocation.getCurrentPosition(position => {
        latestUserPos = { lat: position.coords.latitude, lng: position.coords.longitude };
        map.setCenter(latestUserPos);
        map.setZoom(18);
        showUserLocationMarker(latestUserPos);
        if (btn) { btn.innerHTML = orgText; btn.disabled = false; }
    }, () => {
        alert('現在地を取得できませんでした。位置情報を許可してください。');
        if (btn) { btn.innerHTML = orgText; btn.disabled = false; }
    }, { enableHighAccuracy: true });
}

// ====== 履歴 ======
function addHistory(fieldName, fromStatus, toStatus) {
    const entry = {
        date: new Date().toLocaleString('ja-JP'),
        field: fieldName,
        from: STATUS_LABELS[fromStatus] || fromStatus,
        to: STATUS_LABELS[toStatus] || toStatus,
        user: currentUserName || currentStaffId
    };
    manureHistory.unshift(entry);
    if (manureHistory.length > 100) manureHistory = manureHistory.slice(0, 100);
    localStorage.setItem('manureHistory', JSON.stringify(manureHistory));
}

window.openHistoryModal = function(activeTab = 'history') {
    const tabs = [
        { id: 'history', label: '履歴' },
        { id: 'request', label: '依頼中' },
        { id: 'accepted', label: '予定' },
        { id: 'inprogress', label: '途中' },
        { id: 'completed', label: '完了' },
        { id: 'canceled', label: '中止' }
    ];

    let html = `<div style="display:flex; overflow-x:auto; margin-bottom:15px; border-bottom:1px solid #ccc;">`;
    tabs.forEach(t => {
        const isActive = activeTab === t.id;
        const color = isActive ? '#1976D2' : '#666';
        const border = isActive ? 'border-bottom:3px solid #1976D2;' : 'border-bottom:3px solid transparent;';
        const weight = isActive ? 'bold' : 'normal';
        html += `<div onclick="openHistoryModal('${t.id}')" style="padding:10px 12px; cursor:pointer; color:${color}; font-weight:${weight}; ${border} white-space:nowrap; font-size:14px;">${t.label}</div>`;
    });
    html += `</div>`;

    if (activeTab === 'history') {
        if (manureHistory.length === 0) {
            html += `<p style="color:#999; text-align:center;">まだ履歴がありません。</p>`;
        } else {
            html += `<div style="max-height:60vh; overflow-y:auto;">`;
            manureHistory.forEach(h => {
                html += `<div style="border-bottom:1px solid #eee; padding:10px 0; display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <div style="font-size:12px; color:#999;">${h.date} / ${h.user}</div>
                        <div style="font-size:14px; font-weight:bold; color:#333;">${h.field}</div>
                        <div style="font-size:13px;">${h.from} → ${h.to}</div>
                    </div>
                    <button onclick="flyToField('${h.field}')" style="background:#1976D2; color:white; border:none; padding:6px 12px; border-radius:4px; font-weight:bold; cursor:pointer; font-size:12px; white-space:nowrap; margin-left:10px;">📍 場所を見る</button>
                </div>`;
            });
            html += `</div>`;
        }
    } else {
        const list = polygons.filter(p => p.pData && getActiveCategoryStatus(p.pData) === activeTab);
        if (list.length === 0) {
            html += `<p style="color:#999; text-align:center;">該当する圃場はありません。</p>`;
        } else {
            html += `<div style="max-height:60vh; overflow-y:auto;">`;
            list.forEach(p => {
                const pData = p.pData;
                const catSt = getCatStatus(pData, activeProdCategoryId);
                let subtext = '';
                if (activeTab === 'request' && catSt.deadline) subtext = `期限: ${catSt.deadline}`;
                if (activeTab === 'accepted' && catSt.scheduled_date) subtext = `予定日: ${catSt.scheduled_date}`;
                if (activeTab === 'canceled' && catSt.cancel_reason) subtext = `理由: ${catSt.cancel_reason}`;

                html += `<div style="border-bottom:1px solid #eee; padding:10px 0; display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <div style="font-size:14px; font-weight:bold; color:#333;">${pData.name}</div>
                        ${subtext ? `<div style="font-size:12px; color:#666; margin-top:3px;">${subtext}</div>` : ''}
                    </div>
                    <button onclick="flyToField('${pData.name}')" style="background:#1976D2; color:white; border:none; padding:6px 12px; border-radius:4px; font-weight:bold; cursor:pointer; font-size:12px; white-space:nowrap; margin-left:10px;">📍 場所を見る</button>
                </div>`;
            });
            html += `</div>`;
        }
    }

    html += `<button onclick="closeModal()" style="width:100%; background:#9e9e9e; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; margin-top:15px;">閉じる</button>`;
    document.getElementById('modalBody').innerHTML = html;
    document.getElementById('modal').style.display = 'flex';
}

function flyToField(fieldName) {
    closeModal();
    const targetPoly = polygons.find(p => p.pData && p.pData.name === fieldName);
    if (targetPoly && targetPoly.pData && targetPoly.pData.coords && targetPoly.pData.coords.length > 0) {
        const center = getPolygonCenter(targetPoly.pData.coords);
        map.setCenter(center);
        map.setZoom(18);
    } else {
        alert('該当の圃場が見つかりません');
    }
}

// ====== 天気予報 ======
function getWeatherEmoji(code) {
    if (code === 0) return '☀️';
    if (code === 1 || code === 2 || code === 3) return '🌤️';
    if (code === 45 || code === 48) return '🌫️';
    if (code >= 51 && code <= 57) return '🌧️';
    if (code >= 61 && code <= 67) return '☔';
    if (code >= 71 && code <= 77) return '❄️';
    if (code >= 80 && code <= 82) return '🌧️';
    if (code >= 85 && code <= 86) return '⛄';
    if (code >= 95) return '⚡';
    return '☁️';
}

function getWeatherDescription(code) {
    if (code === 0) return '快晴';
    if (code === 1) return '晴れ';
    if (code === 2) return '一部曇り';
    if (code === 3) return '曇り';
    if (code === 45 || code === 48) return '霧';
    if (code >= 51 && code <= 57) return '霧雨';
    if (code >= 61 && code <= 67) return '雨';
    if (code >= 71 && code <= 77) return '雪';
    if (code >= 80 && code <= 82) return 'にわか雨';
    if (code >= 85 && code <= 86) return '雪あられ';
    if (code >= 95) return '雷雨';
    return '不明';
}

function renderSunshineDiffBadge(thisYearH, lastYearH) {
  let ty = parseFloat(thisYearH);
  let ly = parseFloat(lastYearH);
  if (isNaN(ty) || isNaN(ly)) {
    return `<span style="font-size:11px; color:#666;">-</span>`;
  }
  let diff = Math.round((ty - ly) * 10) / 10;
  let ratio = (!isNaN(ly) && ly !== 0) ? Math.round((ty / ly) * 100) : '-';
  if (diff > 0) {
    return `<span style="background:#ffebee; color:#c62828; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #ffcdd2; white-space:nowrap;">+${diff.toFixed(1)}h 多い${ratio !== '-' ? ' (' + ratio + '%)' : ''}</span>`;
  } else if (diff < 0) {
    return `<span style="background:#e3f2fd; color:#1565c0; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #bbdefb; white-space:nowrap;">${Math.abs(diff).toFixed(1)}h 少ない${ratio !== '-' ? ' (' + ratio + '%)' : ''}</span>`;
  } else {
    return `<span style="background:#f5f5f5; color:#616161; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #e0e0e0; white-space:nowrap;">±0.0h</span>`;
  }
}

function renderTempDiffBadge(thisYearC, lastYearC) {
  let ty = parseFloat(thisYearC);
  let ly = parseFloat(lastYearC);
  if (isNaN(ty) || isNaN(ly)) {
    return `<span style="font-size:11px; color:#666;">-</span>`;
  }
  let diff = Math.round((ty - ly) * 10) / 10;
  if (diff > 0) {
    return `<span style="background:#ffebee; color:#c62828; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #ffcdd2; white-space:nowrap;">+${diff.toFixed(1)}℃ 高い</span>`;
  } else if (diff < 0) {
    return `<span style="background:#e3f2fd; color:#1565c0; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #bbdefb; white-space:nowrap;">${Math.abs(diff).toFixed(1)}℃ 低い</span>`;
  } else {
    return `<span style="background:#f5f5f5; color:#616161; padding:3px 7px; border-radius:12px; font-weight:bold; font-size:11px; border:1px solid #e0e0e0; white-space:nowrap;">±0.0℃</span>`;
  }
}

/** 日平均気温（meanがあれば優先、なければ (最高+最低)/2） */
function avgDailyMeanTemp(daily, startIdx, endIdx) {
  if (!daily || startIdx >= endIdx) return null;
  let sum = 0;
  let n = 0;
  for (let i = startIdx; i < endIdx; i++) {
    let mean = null;
    if (daily.temperature_2m_mean && daily.temperature_2m_mean[i] != null && !isNaN(daily.temperature_2m_mean[i])) {
      mean = Number(daily.temperature_2m_mean[i]);
    } else if (
      daily.temperature_2m_max && daily.temperature_2m_min &&
      daily.temperature_2m_max[i] != null && daily.temperature_2m_min[i] != null &&
      !isNaN(daily.temperature_2m_max[i]) && !isNaN(daily.temperature_2m_min[i])
    ) {
      mean = (Number(daily.temperature_2m_max[i]) + Number(daily.temperature_2m_min[i])) / 2;
    }
    if (mean != null) {
      sum += mean;
      n++;
    }
  }
  return n ? Math.round((sum / n) * 10) / 10 : null;
}

function sumSunshineHours(daily, startIdx, endIdx) {
  if (!daily || !daily.sunshine_duration || startIdx >= endIdx) return null;
  let sec = 0;
  let n = 0;
  for (let i = startIdx; i < endIdx; i++) {
    if (daily.sunshine_duration[i] != null && !isNaN(daily.sunshine_duration[i])) {
      sec += Number(daily.sunshine_duration[i]);
      n++;
    }
  }
  return n ? Math.round((sec / 3600) * 10) / 10 : null;
}

window.switchWeatherTab = function(tabName) {
    const names = ['forecast', 'past', 'history'];
    const active = names.indexOf(tabName) >= 0 ? tabName : 'forecast';
    const tabIds = { forecast: 'tabForecast', past: 'tabPast', history: 'tabHistory' };
    const contentIds = { forecast: 'contentForecast', past: 'contentPast', history: 'contentHistory' };
    const tF = document.getElementById('tabForecast');
    const cF = document.getElementById('contentForecast');
    if (!tF || !cF) return;
    names.forEach(function (name) {
        const t = document.getElementById(tabIds[name]);
        const c = document.getElementById(contentIds[name]);
        if (!t || !c) return;
        const on = name === active;
        t.style.borderBottom = on ? '3px solid #2196F3' : '3px solid transparent';
        t.style.color = on ? '#2196F3' : '#999';
        c.style.display = on ? 'block' : 'none';
    });
};

// --- 気温・日照 昨年比較 ---
window.weatherSunshineState = window.weatherSunshineState || {
  data: null,
  historyData: null,
  todayStr: '',
  lastYearTodayStr: '',
  activeDays: 7
};

window.calculateClimateDiff = (days) => {
  const st = window.weatherSunshineState;
  if (!st.data || !st.data.daily || !st.data.daily.time) return null;
  const todayIndex = st.data.daily.time.indexOf(st.todayStr);
  if (todayIndex === -1) return null;

  const pastStartIdx = Math.max(0, todayIndex - days);
  const pastThisYearH = sumSunshineHours(st.data.daily, pastStartIdx, todayIndex);
  const pastThisYearC = avgDailyMeanTemp(st.data.daily, pastStartIdx, todayIndex);

  let pastLastYearH = null;
  let pastLastYearC = null;
  let nextLastYearH = null;
  let nextLastYearC = null;
  const lyTodayIdx = (st.historyData && st.historyData.daily && st.historyData.daily.time)
    ? st.historyData.daily.time.indexOf(st.lastYearTodayStr) : -1;
  if (lyTodayIdx !== -1) {
    const lyPastStartIdx = Math.max(0, lyTodayIdx - days);
    pastLastYearH = sumSunshineHours(st.historyData.daily, lyPastStartIdx, lyTodayIdx);
    pastLastYearC = avgDailyMeanTemp(st.historyData.daily, lyPastStartIdx, lyTodayIdx);
  }

  const nextEndIdx = Math.min(st.data.daily.time.length, todayIndex + days);
  const actualNextDays = nextEndIdx - todayIndex;
  const nextThisYearH = sumSunshineHours(st.data.daily, todayIndex, nextEndIdx);
  const nextThisYearC = avgDailyMeanTemp(st.data.daily, todayIndex, nextEndIdx);

  if (lyTodayIdx !== -1) {
    const lyNextEndIdx = Math.min(st.historyData.daily.time.length, lyTodayIdx + actualNextDays);
    nextLastYearH = sumSunshineHours(st.historyData.daily, lyTodayIdx, lyNextEndIdx);
    nextLastYearC = avgDailyMeanTemp(st.historyData.daily, lyTodayIdx, lyNextEndIdx);
  }

  const fmtH = (v) => (v == null ? '-' : v.toFixed(1));
  const fmtC = (v) => (v == null ? '-' : v.toFixed(1));

  return {
    days: days,
    actualNextDays: actualNextDays,
    pastThisYearH: fmtH(pastThisYearH),
    pastLastYearH: fmtH(pastLastYearH),
    nextThisYearH: fmtH(nextThisYearH),
    nextLastYearH: fmtH(nextLastYearH),
    pastThisYearC: fmtC(pastThisYearC),
    pastLastYearC: fmtC(pastLastYearC),
    nextThisYearC: fmtC(nextThisYearC),
    nextLastYearC: fmtC(nextLastYearC),
    pastSunBadge: renderSunshineDiffBadge(pastThisYearH, pastLastYearH),
    nextSunBadge: renderSunshineDiffBadge(nextThisYearH, nextLastYearH),
    pastTempBadge: renderTempDiffBadge(pastThisYearC, pastLastYearC),
    nextTempBadge: renderTempDiffBadge(nextThisYearC, nextLastYearC),
    // 互換
    pastBadge: renderSunshineDiffBadge(pastThisYearH, pastLastYearH),
    nextBadge: renderSunshineDiffBadge(nextThisYearH, nextLastYearH)
  };
};

window.calculateSunshineDiff = (days) => window.calculateClimateDiff(days);

window.renderSunshineContentHtml = (diff) => {
  if (!diff) return '<div style="color:#888; text-align:center; padding:10px;">比較データなし</div>';
  const pastLabel = diff.days === 7 ? '7日間' : (diff.days === 14 ? '2週間' : '1ヶ月');
  const nextLabel = diff.actualNextDays === 7 ? '7日間' : (diff.actualNextDays === 14 ? '2週間' : `${diff.actualNextDays}日間`);
  return `
    <div style="display:flex; flex-direction:column; gap:8px;">
      <div style="background:#ffffff; padding:8px 10px; border-radius:6px; border:1px solid #ffe0b2;">
        <div style="font-weight:bold; color:#e65100; margin-bottom:6px; font-size:12px;">直近${pastLabel}</div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px; flex-wrap:wrap;">
          <span style="font-size:12px;">🌡 平均気温 <b>${diff.pastThisYearC}℃</b> <span style="color:#888;">/ 昨年 ${diff.pastLastYearC}℃</span></span>
          <div>${diff.pastTempBadge}</div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-size:12px;">☀️ 日照時間 <b>${diff.pastThisYearH}h</b> <span style="color:#888;">/ 昨年 ${diff.pastLastYearH}h</span></span>
          <div>${diff.pastSunBadge || diff.pastBadge}</div>
        </div>
      </div>
      <div style="background:#ffffff; padding:8px 10px; border-radius:6px; border:1px solid #ffe0b2;">
        <div style="font-weight:bold; color:#e65100; margin-bottom:6px; font-size:12px;">今後${nextLabel}（予報 vs 昨年実績）</div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px; flex-wrap:wrap;">
          <span style="font-size:12px;">🌡 平均気温 <b>${diff.nextThisYearC}℃</b> <span style="color:#888;">/ 昨年 ${diff.nextLastYearC}℃</span></span>
          <div>${diff.nextTempBadge}</div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-size:12px;">☀️ 日照時間 <b>${diff.nextThisYearH}h</b> <span style="color:#888;">/ 昨年 ${diff.nextLastYearH}h</span></span>
          <div>${diff.nextSunBadge || diff.nextBadge}</div>
        </div>
      </div>
    </div>
  `;
};

window.switchSunshinePeriod = (days) => {
  window.weatherSunshineState.activeDays = days;
  const btn7 = document.getElementById('btnSun7');
  const btn14 = document.getElementById('btnSun14');
  const btn30 = document.getElementById('btnSun30');

  [ {el: btn7, d: 7}, {el: btn14, d: 14}, {el: btn30, d: 30} ].forEach(item => {
    if (item.el) {
      if (item.d === days) {
        item.el.style.background = '#e65100';
        item.el.style.color = '#ffffff';
      } else {
        item.el.style.background = 'transparent';
        item.el.style.color = '#e65100';
      }
    }
  });

  const diff = window.calculateClimateDiff(days);
  const container = document.getElementById('sunshineComparisonContent');
  if (container) {
    container.innerHTML = window.renderSunshineContentHtml(diff);
  }
};

window.renderSunshinePanelHtml = () => {
  const activeDays = (window.weatherSunshineState && window.weatherSunshineState.activeDays) || 7;
  const diff = window.calculateClimateDiff(activeDays);
  return `
    <div style="background:#fff8e1; border:1px solid #ffe082; border-radius:8px; padding:10px 12px; margin-bottom:12px; font-size:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:6px;">
        <span style="font-weight:bold; color:#e65100;">📊 昨年との気温・日照比較</span>
        <div style="display:flex; gap:3px; background:#ffe0b2; padding:2px; border-radius:6px;">
          <button type="button" onclick="switchSunshinePeriod(7)" id="btnSun7" style="border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer; background:${activeDays===7?'#e65100':'transparent'}; color:${activeDays===7?'#fff':'#e65100'};">7日間</button>
          <button type="button" onclick="switchSunshinePeriod(14)" id="btnSun14" style="border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer; background:${activeDays===14?'#e65100':'transparent'}; color:${activeDays===14?'#fff':'#e65100'};">2週間</button>
          <button type="button" onclick="switchSunshinePeriod(30)" id="btnSun30" style="border:none; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer; background:${activeDays===30?'#e65100':'transparent'}; color:${activeDays===30?'#fff':'#e65100'};">1ヶ月</button>
        </div>
      </div>
      <div id="sunshineComparisonContent">
        ${window.renderSunshineContentHtml(diff)}
      </div>
      <div style="font-size:10px; color:#888; margin-top:6px; line-height:1.4;">※平均気温は日ごとの（最高+最低）÷2 の平均。今後は予報値と昨年実績の比較です。</div>
    </div>
  `;
};

async function fetchWeatherAndUpdateUI(options = {}) {
  options = options || {};
  const explicit = isFinite(Number(options.lat)) && isFinite(Number(options.lng));
  const placeId = options.placeId || 'here';
  const force = !!(options && options.force) || placeId !== 'here';
  if (!explicit && !map) return;
  let lat;
  let lng;
  if (explicit) {
    lat = Number(options.lat);
    lng = Number(options.lng);
  } else {
    const center = map.getCenter();
    lat = center.lat();
    lng = center.lng();
  }

  if (!force && lastWeatherFetchPos) {
    let diffLat = Math.abs(lat - lastWeatherFetchPos.lat);
    let diffLng = Math.abs(lng - lastWeatherFetchPos.lng);
    if (diffLat < 0.05 && diffLng < 0.05) {
      if (typeof window.computeAgriWeatherInsights === 'function'
          && window.weatherSunshineState.data
          && window.weatherSunshineState.data.daily
          && !window.weatherSunshineState.agriInsights) {
        window.weatherSunshineState.agriInsights = window.computeAgriWeatherInsights(
          window.weatherSunshineState.data.daily,
          window.weatherSunshineState.todayStr
        );
      }
      return;
    }
  }
  if (placeId === 'here') lastWeatherFetchPos = {lat, lng};
  const ctx = (typeof window.beginWeatherFetch === 'function')
    ? window.beginWeatherFetch({ lat: lat, lng: lng, placeId: placeId, refreshModal: !!options.refreshModal })
    : { lat: lat, lng: lng, placeId: placeId, refreshModal: false, isolate: false };

  try {
    let forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current_weather=true&current=temperature_2m,relative_humidity_2m,pressure_msl,weather_code,wind_speed_10m,wind_direction_10m,precipitation&past_days=31&forecast_days=16&hourly=temperature_2m,precipitation,precipitation_probability,relative_humidity_2m,wind_speed_10m,wind_direction_10m,pressure_msl,weathercode&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunshine_duration,wind_speed_10m_max,sunrise,sunset&wind_speed_unit=ms&timezone=Asia%2FTokyo`;
    
    let today = new Date();
    let formatYMD = (d) => d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2, '0') + "-" + String(d.getDate()).padStart(2, '0');
    let todayStr = formatYMD(today);

    let lastYearToday = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());
    let lastYearTodayStr = formatYMD(lastYearToday);
    let lastYearStart = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() - 31);
    let lastYearEnd = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() + 31);
    
    let historyUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lng}&start_date=${formatYMD(lastYearStart)}&end_date=${formatYMD(lastYearEnd)}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,sunshine_duration,wind_speed_10m_max&wind_speed_unit=ms&timezone=Asia%2FTokyo`;

    let [resForecast, resHistory] = await Promise.all([
       fetch(forecastUrl),
       fetch(historyUrl).catch(() => null)
    ]);
    
    let data = await resForecast.json();
    let historyData = resHistory && resHistory.ok ? await resHistory.json() : null;

    let todayIndex = data.daily && data.daily.time ? data.daily.time.indexOf(todayStr) : -1;
    if (todayIndex === -1) todayIndex = 31;
    
    let currentCode = data.current_weather.weathercode;
    let emoji = getWeatherEmoji(currentCode);
    let tomorrowCode = data.daily.weathercode[todayIndex + 1] || data.daily.weathercode[1];
    let tomorrowEmoji = getWeatherEmoji(tomorrowCode);
    let btnWeather = document.getElementById('btnWeather');
    if (placeId === 'here' && btnWeather) {
      btnWeather.innerHTML = `<div style="display:flex; flex-direction:column; align-items:center; line-height:1.2; margin-top:2px;"><span style="font-size:18px;">${emoji}</span><span style="font-size:10px; color:#555;">明${tomorrowEmoji}</span></div>`;
    }

    if (typeof window.holdWeatherFetch === 'function') window.holdWeatherFetch(ctx);
    // --- 気温・日照比較ステート保持 ---
    window.weatherSunshineState.data = data;
    window.weatherSunshineState.historyData = historyData;
    window.weatherSunshineState.todayStr = todayStr;
    window.weatherSunshineState.lastYearTodayStr = lastYearTodayStr;
    window.weatherSunshineState.lat = lat;
    window.weatherSunshineState.lng = lng;
    if (typeof window.computeAgriWeatherInsights === 'function' && data.daily) {
      window.weatherSunshineState.agriInsights = window.computeAgriWeatherInsights(data.daily, todayStr);
    }

    let html = `<div style="padding: 10px;">`;

    if (typeof window.renderNearTermWeatherSectionHtml === 'function') {
      html += window.renderNearTermWeatherSectionHtml(data);
    }

    html += `<div style="font-size: 16px; font-weight: bold; margin-bottom: 10px; border-bottom: 2px solid #2196F3; padding-bottom: 5px;">現在の天気: ${emoji} ${getWeatherDescription(currentCode)} (${data.current_weather.temperature}℃)</div>`;

    
    // --- 🌡️ 昨日との温度差計算・表示パネル ---
    if (todayIndex > 0 && data.daily && data.daily.temperature_2m_max) {
      let yMax = data.daily.temperature_2m_max[todayIndex - 1];
      let yMin = data.daily.temperature_2m_min[todayIndex - 1];
      let tMax = data.daily.temperature_2m_max[todayIndex];
      let tMin = data.daily.temperature_2m_min[todayIndex];
      
      let diffMaxStr = '';
      let diffMinStr = '';
      if (yMax !== undefined && tMax !== undefined) {
        let diffMax = Math.round((tMax - yMax) * 10) / 10;
        if (diffMax > 0) diffMaxStr = `<span style="color:#d32f2f; font-weight:bold; background:#ffebee; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 +${diffMax}℃ 🔺</span>`;
        else if (diffMax < 0) diffMaxStr = `<span style="color:#1976d2; font-weight:bold; background:#e3f2fd; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 ${diffMax}℃ 🔻</span>`;
        else diffMaxStr = `<span style="color:#666; font-weight:bold; background:#f0f0f0; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 ±0℃</span>`;
      }
      if (yMin !== undefined && tMin !== undefined) {
        let diffMin = Math.round((tMin - yMin) * 10) / 10;
        if (diffMin > 0) diffMinStr = `<span style="color:#d32f2f; font-weight:bold; background:#ffebee; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 +${diffMin}℃ 🔺</span>`;
        else if (diffMin < 0) diffMinStr = `<span style="color:#1976d2; font-weight:bold; background:#e3f2fd; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 ${diffMin}℃ 🔻</span>`;
        else diffMinStr = `<span style="color:#666; font-weight:bold; background:#f0f0f0; padding:2px 6px; border-radius:10px; font-size:11px;">昨日比 ±0℃</span>`;
      }

      html += `<div style="background:#f8f9fa; border:1px solid #e0e0e0; border-radius:8px; padding:8px 12px; margin-bottom:10px; font-size:12px;">
        <div style="font-weight:bold; color:#333; margin-bottom:4px; font-size:13px;">🌡️ 本日の予想気温（昨日との温度差）</div>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
          <div>最高: <span style="color:#F44336; font-weight:bold; font-size:14px;">${tMax}℃</span> ${diffMaxStr}</div>
          <div>最低: <span style="color:#1976D2; font-weight:bold; font-size:14px;">${tMin}℃</span> ${diffMinStr}</div>
        </div>
      </div>`;
    }

    // --- 📊 気温・日照 昨年比較パネル ---
    if (historyData && historyData.daily) {
      html += window.renderSunshinePanelHtml();
    }
    // --- 🌱 農業天気（土壌水分・適日・アラート） ---
    if (typeof window.renderAgriWeatherPanelHtml === 'function') {
      html += window.renderAgriWeatherPanelHtml();
    }

    html += `<div style="display:flex; margin-bottom:15px; border-bottom:1px solid #ccc;">
      <div id="tabForecast" onclick="switchWeatherTab('forecast')" style="flex:1; text-align:center; padding:10px; font-weight:bold; cursor:pointer; border-bottom:3px solid #2196F3; color:#2196F3;">週間予報</div>
      <div id="tabHistory" onclick="switchWeatherTab('history')" style="flex:1; text-align:center; padding:10px; font-weight:bold; cursor:pointer; border-bottom:3px solid transparent; color:#999;">昨年の同時期 (前後1ヶ月)</div>
    </div>`;

    html += `<div id="contentForecast">`;
    html += `<div style="margin-bottom:15px; text-align:center;">`;
    html += `<button onclick="openRadarModal(${lat}, ${lng})" style="width:100%; max-width:300px; padding:12px; background:#2196F3; color:white; border:none; border-radius:6px; font-weight:bold; font-size:16px; cursor:pointer; box-shadow:0 2px 5px rgba(0,0,0,0.2);">🌧️ 雨雲レーダーを大画面で見る</button>`;
    html += `</div>`;

    html += `<div style="font-weight:bold; color:#333; margin-bottom:5px;">📅 週間予報</div>`;
    html += `<table style="width: 100%; border-collapse: collapse; font-size: 13px;">`;
    html += `<tr style="background: #f0f0f0; border-bottom: 1px solid #ccc;">
               <th style="padding: 6px 4px; text-align: left;">日付</th>
               <th style="padding: 6px 4px; text-align: center;">天気</th>
               <th style="padding: 6px 4px; text-align: right;">最高/最低 (前日差)</th>
               <th style="padding: 6px 4px; text-align: right;">降水</th>
               <th style="padding: 6px 4px; text-align: right;">日照</th>
               <th style="padding: 6px 4px; text-align: right;">風速</th>
             </tr>`;
    
    for (let i = todayIndex; i < data.daily.time.length; i++) {
      let dateStr = data.daily.time[i];
      let d = new Date(dateStr);
      let shortDate = `${d.getMonth()+1}/${d.getDate()}`;
      let code = data.daily.weathercode[i];
      let maxT = data.daily.temperature_2m_max[i];
      let minT = data.daily.temperature_2m_min[i];
      let pcp = data.daily.precipitation_sum ? (data.daily.precipitation_sum[i] !== undefined ? data.daily.precipitation_sum[i] + 'mm' : '-') : '-';
      let sunSec = data.daily.sunshine_duration ? data.daily.sunshine_duration[i] : null;
      let sunHours = (sunSec !== null && sunSec !== undefined) ? (sunSec / 3600).toFixed(1) + 'h' : '-';
      let wind = data.daily.wind_speed_10m_max ? (data.daily.wind_speed_10m_max[i] !== undefined ? data.daily.wind_speed_10m_max[i] + 'm/s' : '-') : '-';
      let dEmoji = getWeatherEmoji(code);
      let dDesc = getWeatherDescription(code);

      let prevMax = (i > 0 && data.daily.temperature_2m_max) ? data.daily.temperature_2m_max[i - 1] : undefined;
      let prevMin = (i > 0 && data.daily.temperature_2m_min) ? data.daily.temperature_2m_min[i - 1] : undefined;
      let diffMaxInline = '';
      let diffMinInline = '';
      if (prevMax !== undefined && maxT !== undefined) {
        let dm = Math.round((maxT - prevMax) * 10) / 10;
        if (dm > 0) diffMaxInline = `<span style="font-size:10px; color:#d32f2f;">(+${dm})</span>`;
        else if (dm < 0) diffMaxInline = `<span style="font-size:10px; color:#1976d2;">(${dm})</span>`;
      }
      if (prevMin !== undefined && minT !== undefined) {
        let dn = Math.round((minT - prevMin) * 10) / 10;
        if (dn > 0) diffMinInline = `<span style="font-size:10px; color:#d32f2f;">(+${dn})</span>`;
        else if (dn < 0) diffMinInline = `<span style="font-size:10px; color:#1976d2;">(${dn})</span>`;
      }
      
      html += `<tr style="border-bottom: 1px solid #eee;">
                 <td style="padding: 6px 4px; text-align: left;">${shortDate}</td>
                 <td style="padding: 6px 4px; text-align: center;" title="${dDesc}">${dEmoji}</td>
                 <td style="padding: 6px 4px; text-align: right;"><span style="color: #F44336;">${maxT}</span>${diffMaxInline} / <span style="color: #1976D2;">${minT}</span>${diffMinInline}℃</td>
                 <td style="padding: 6px 4px; text-align: right; color:#2196F3;">${pcp}</td>
                 <td style="padding: 6px 4px; text-align: right; color:#FF9800;">${sunHours}</td>
                 <td style="padding: 6px 4px; text-align: right; color:#4CAF50;">${wind}</td>
               </tr>`;
    }
    html += `</table>`;
    if (typeof window.renderPastWeatherTableHtml === 'function') {
      html += window.renderPastWeatherTableHtml();
    }
    html += `<div style="font-size: 11px; color: #999; text-align: right; margin-top: 10px;">Data: Open-Meteo</div>`;
    html += `</div>`; 

    html += `<div id="contentHistory" style="display:none;">`;
    if (historyData && historyData.daily) {
       let lastYearTodayStr = formatYMD(lastYearToday);
       html += `<div style="font-weight:bold; color:#333; margin-bottom:5px;">📅 昨年の天気 (本日±1ヶ月) ★:本日の同日</div>`;
       html += `<table style="width: 100%; border-collapse: collapse; font-size: 13px;">`;
       html += `<tr style="background: #fff8e1; border-bottom: 1px solid #ccc;">
                  <th style="padding: 6px 4px; text-align: left;">日付</th>
                  <th style="padding: 6px 4px; text-align: center;">天気</th>
                  <th style="padding: 6px 4px; text-align: right;">最高/最低</th>
                  <th style="padding: 6px 4px; text-align: right;">降水</th>
                  <th style="padding: 6px 4px; text-align: right;">日照</th>
                  <th style="padding: 6px 4px; text-align: right;">風速</th>
                </tr>`;
       for (let i = 0; i < historyData.daily.time.length; i++) {
          let dateStr = historyData.daily.time[i];
          let d = new Date(dateStr);
          let shortDate = `${d.getMonth()+1}/${d.getDate()}`;
          let isTodayLastYear = (dateStr === lastYearTodayStr);
          if (isTodayLastYear) {
            shortDate += '★';
          }
          let code = historyData.daily.weathercode[i];
          let maxT = historyData.daily.temperature_2m_max[i];
          let minT = historyData.daily.temperature_2m_min[i];
          let pcp = historyData.daily.precipitation_sum ? (historyData.daily.precipitation_sum[i] !== undefined ? historyData.daily.precipitation_sum[i] + 'mm' : '-') : '-';
          let sunSec = historyData.daily.sunshine_duration ? historyData.daily.sunshine_duration[i] : null;
          let sunHours = (sunSec !== null && sunSec !== undefined) ? (sunSec / 3600).toFixed(1) + 'h' : '-';
          let wind = historyData.daily.wind_speed_10m_max ? (historyData.daily.wind_speed_10m_max[i] !== undefined ? historyData.daily.wind_speed_10m_max[i] + 'm/s' : '-') : '-';
          let dEmoji = getWeatherEmoji(code);
          let dDesc = getWeatherDescription(code);
          
          let rowStyle = isTodayLastYear ? 'border-bottom: 1px solid #eee; background: #e3f2fd; font-weight: bold;' : 'border-bottom: 1px solid #eee;';

          html += `<tr style="${rowStyle}">
                     <td style="padding: 6px 4px; text-align: left;">${shortDate}</td>
                     <td style="padding: 6px 4px; text-align: center;" title="${dDesc}">${dEmoji}</td>
                     <td style="padding: 6px 4px; text-align: right;"><span style="color: #F44336;">${maxT}</span> / <span style="color: #1976D2;">${minT}</span>℃</td>
                     <td style="padding: 6px 4px; text-align: right; color:#2196F3;">${pcp}</td>
                     <td style="padding: 6px 4px; text-align: right; color:#FF9800;">${sunHours}</td>
                     <td style="padding: 6px 4px; text-align: right; color:#4CAF50;">${wind}</td>
                   </tr>`;
       }
       html += `</table>`;
       html += `<div style="font-size: 11px; color: #999; text-align: right; margin-top: 10px;">Historical Data: Open-Meteo</div>`;
    } else {
       html += `<div style="text-align:center; padding:20px; color:#666;">昨年のデータが取得できませんでした。</div>`;
    }
    html += `</div>`; 

    html += `</div>`; 
    
    if (typeof window.finishWeatherFetch === 'function') window.finishWeatherFetch(ctx, html);
    else window.cachedWeatherHtml = html;

  } catch (e) {
    console.error("天気取得エラー:", e);
  }
}
window.fetchWeatherAndUpdateUI = fetchWeatherAndUpdateUI;

window.openWeatherModal = function() {
  if (typeof window.presentWeatherModal === 'function') {
    window.presentWeatherModal();
    return;
  }
  let contentDiv = document.getElementById('weatherContent');
  if (window.cachedWeatherHtml) {
    contentDiv.innerHTML = window.cachedWeatherHtml;
  } else {
    contentDiv.innerHTML = '<div style="text-align:center; padding:20px;">天気情報を取得できませんでした。</div>';
  }
  document.getElementById('weatherModal').style.display = 'flex';
};

window.openRadarModal = function(lat, lng) {
  if (typeof window.openAppRainRadarModal === 'function') {
    window.openAppRainRadarModal(lat, lng);
    return;
  }
  const url = `https://weather.yahoo.co.jp/weather/zoomradar/?lat=${lat}&lon=${lng}&z=11`;
  window.open(url, `_blank`);
};

window.closeRadarModal = function() {
  if (typeof window.closeAppRainRadarModal === 'function') {
    window.closeAppRainRadarModal();
    return;
  }
  const modal = document.getElementById(`radarModal`);
  if (modal) modal.style.display = `none`;
};

async function fetchTyphoonInfo() {
    try {
        let url = "https://www.jma.go.jp/bosai/typhoon/data/targetTc.json";
        let res = await fetch(url);
        let btnTyphoon = document.getElementById('btnTyphoon');

        if (!res.ok) { if (btnTyphoon) btnTyphoon.style.display = 'none'; return; }

        let data = await res.json();
        if (data && data.length > 0) {
            if (btnTyphoon) btnTyphoon.style.display = 'inline-block';

            let html = `<div style="padding: 10px; text-align: center;">`;
            html += `<h4 style="color:#d32f2f; margin-top:0; margin-bottom:15px; font-size:18px;">⚠️ 現在台風が発生しています</h4>`;
            html += `<p style="font-size:14px; color:#333; line-height:1.6; text-align:left;">現在、気象庁より台風情報が発表されています。最新の進路予想や警報については、気象庁の公式ページをご確認ください。</p>`;

            try {
                let typhoons = data.map(t => {
                    let num = t.typhoonNumber ? parseInt(t.typhoonNumber.substring(2)) : 0;
                    return num ? `台風${num}号` : null;
                }).filter(Boolean);
                if (typhoons.length > 0) {
                    html += `<div style="background:#ffebee; padding:10px; border-radius:5px; margin:15px 0; font-weight:bold; color:#d32f2f;">発表中: ${typhoons.join('、 ')}</div>`;
                }
            } catch(e) {}

            html += `<a href="https://www.jma.go.jp/bosai/map.html#contents=typhoon" target="_blank" style="display:inline-block; margin-top:15px; padding:12px 20px; background:#d32f2f; color:white; font-weight:bold; border-radius:8px; text-decoration:none;">👉 気象庁の台風情報を見る</a>`;
            html += `</div>`;
            window.cachedTyphoonHtml = html;
        } else {
            if (btnTyphoon) btnTyphoon.style.display = 'none';
        }
    } catch (e) {
        console.error("台風情報取得エラー:", e);
        let btn = document.getElementById('btnTyphoon');
        if (btn) btn.style.display = 'none';
    }
}

function openTyphoonModal() {
    let contentDiv = document.getElementById('typhoonContent');
    if (window.cachedTyphoonHtml) {
        contentDiv.innerHTML = window.cachedTyphoonHtml;
    }
    document.getElementById('typhoonModal').style.display = 'flex';
}

// ====== 連絡先 (名簿シートD列の「管理者」のみ編集可) ======
function openContactModal() {
    const isAdmin = (currentUserRole === '管理者');
    if (isAdmin) {
        let contactName = localStorage.getItem('manureContactName') || '担当者';
        let contactPhone = localStorage.getItem('manureContactPhone') || '090-0000-0000';

        let html = `
            <h3 style="color:#388E3C; margin-top:0;">📞 連絡先設定 (管理者用)</h3>
            <label class="form-label">連絡者名</label>
            <input type="text" id="contactName" class="form-input" value="${contactName}">
            <label class="form-label">電話番号</label>
            <input type="text" id="contactPhone" class="form-input" value="${contactPhone}">
            <div style="display:flex; gap:10px; margin-top:20px;">
                <button onclick="saveContact()" style="flex:1; background:#4CAF50; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold;">保存</button>
                <button onclick="closeModal()" style="flex:1; background:#9e9e9e; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold;">キャンセル</button>
            </div>
        `;
        document.getElementById('modalBody').innerHTML = html;
        document.getElementById('modal').style.display = 'flex';
    } else {
        let contactName = localStorage.getItem('manureContactName') || '担当者';
        let contactPhone = localStorage.getItem('manureContactPhone') || '090-0000-0000';
        let html = `
            <h3 style="color:#388E3C; margin-top:0;">📞 連絡先</h3>
            <p><strong>${contactName}</strong>: <a href="tel:${contactPhone}">${contactPhone}</a></p>
            <button onclick="closeModal()" style="width:100%; background:#9e9e9e; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; margin-top:15px;">閉じる</button>
        `;
        document.getElementById('modalBody').innerHTML = html;
        document.getElementById('modal').style.display = 'flex';
    }
}

function saveContact() {
    const name = document.getElementById('contactName').value;
    const phone = document.getElementById('contactPhone').value;
    localStorage.setItem('manureContactName', name);
    localStorage.setItem('manureContactPhone', phone);
    closeModal();
    alert('保存しました。');
}

// ====== マイページ ======
function openMyPage() {
    let html = `
        <h3 style="color:#795548; margin-top:0;">👤 マイページ</h3>
        <div style="background:#f5f5f5; padding:15px; border-radius:8px; margin-bottom:15px;">
            <div style="font-size:13px; color:#999;">スタッフID</div>
            <div style="font-size:16px; font-weight:bold; margin-bottom:10px;">${currentStaffId}</div>
            <div style="font-size:13px; color:#999;">名前</div>
            <div style="font-size:16px; font-weight:bold; margin-bottom:10px;">${currentUserName}</div>
            <div style="font-size:13px; color:#999;">権限</div>
            <div style="font-size:16px; font-weight:bold;">${currentUserRole}</div>
        </div>
        
        
        <button onclick="toggleIdForm()" style="width:100%; background:#2196F3; color:white; border:none; padding:10px; border-radius:6px; font-weight:bold; margin-bottom:15px; cursor:pointer;">🆔 IDを変更する</button>
        <div id="idFormContainer" style="display:none; border-top:1px solid #ccc; padding-top:10px; margin-bottom:15px;">
            <h4 style="color:#555; margin-bottom:10px;">🆔 ID変更</h4>
            <label class="form-label">新しいID</label>
            <input type="text" id="myNewId" class="form-input" placeholder="新しいID">
            <label class="form-label">現在のパスワード</label>
            <input type="password" id="myPwForIdChange" class="form-input" placeholder="認証のため入力">
            <button id="changeIdBtn" onclick="doChangeId()" style="width:100%; background:#2196F3; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; margin-top:10px;">IDを変更する</button>
            <div id="changeIdResult" style="margin-top:10px; font-size:14px; font-weight:bold;"></div>
        </div>

        <button onclick="togglePasswordForm()" style="width:100%; background:#795548; color:white; border:none; padding:10px; border-radius:6px; font-weight:bold; margin-bottom:15px; cursor:pointer;">🔑 パスワードを変更する</button>
        
        <div id="passwordFormContainer" style="display:none; border-top:1px solid #ccc; padding-top:10px; margin-bottom:15px;">
            <h4 style="color:#555; margin-bottom:10px;">🔑 パスワード変更</h4>
            <label class="form-label">現在のパスワード</label>
            <input type="password" id="myCurrentPw" class="form-input" placeholder="現在のパスワード">
            <label class="form-label">新しいパスワード</label>
            <input type="password" id="myNewPw" class="form-input" placeholder="新しいパスワード (4文字以上)">
            <label class="form-label">新しいパスワード (確認)</label>
            <input type="password" id="myNewPwConfirm" class="form-input" placeholder="もう一度入力">
            <button id="changePwBtn" onclick="doChangePassword()" style="width:100%; background:#FF9800; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; margin-top:10px;">パスワードを変更する</button>
            <div id="changePwResult" style="margin-top:10px; font-size:14px; font-weight:bold;"></div>
        </div>

        <h4 style="color:#555; margin-top:20px; margin-bottom:10px;">📋 最近の操作履歴</h4>
    `;
    if (manureHistory.length === 0) {
        html += `<p style="color:#999;">まだ履歴がありません。</p>`;
    } else {
        const recentHistory = manureHistory.slice(0, 10);
        recentHistory.forEach(h => {
            html += `<div style="border-bottom:1px solid #eee; padding:8px 0; font-size:13px;">
                <span style="color:#999;">${h.date}</span> ${h.field}: ${h.from} → ${h.to}
            </div>`;
        });
    }
    html += `<button onclick="closeModal()" style="width:100%; background:#9e9e9e; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; margin-top:15px;">閉じる</button>`;

    document.getElementById('modalBody').innerHTML = html;
    document.getElementById('modal').style.display = 'flex';
}


window.doChangeId = async function() {
    const newId = document.getElementById('myNewId').value;
    const currentPw = document.getElementById('myPwForIdChange').value;
    const resultDiv = document.getElementById('changeIdResult');
    const btn = document.getElementById('changeIdBtn');
    const staffId = localStorage.getItem('passionMapUserId') || (typeof currentStaffId !== 'undefined' ? currentStaffId : '');

    if (!newId || !currentPw) { resultDiv.innerText = '❌ すべての項目を入力してください'; resultDiv.style.color = 'red'; return; }
    
    btn.disabled = true; btn.innerText = '変更中...';
    try {
        const res = await callGAS('changeId', { userId: staffId, password: currentPw, newId: newId });
        if (res.success) {
            resultDiv.innerText = '✅ ' + res.message;
            resultDiv.style.color = 'green';
            localStorage.setItem('passionMapUserId', newId);
            if (typeof currentStaffId !== 'undefined') currentStaffId = newId;
        } else {
            resultDiv.innerText = '❌ ' + res.message;
            resultDiv.style.color = 'red';
            btn.disabled = false; btn.innerText = 'IDを変更する';
        }
    } catch (e) {
        resultDiv.innerText = '❌ エラーが発生しました';
        resultDiv.style.color = 'red';
        btn.disabled = false; btn.innerText = 'IDを変更する';
    }
};

async function doChangePassword() {
    const current = document.getElementById('myCurrentPw').value;
    const newPw = document.getElementById('myNewPw').value;
    const confirmPw = document.getElementById('myNewPwConfirm').value;
    const resultDiv = document.getElementById('changePwResult');
    const btn = document.getElementById('changePwBtn');

    if (!current || !newPw) { resultDiv.innerText = '❌ すべての項目を入力してください'; resultDiv.style.color = 'red'; return; }
    if (newPw !== confirmPw) { resultDiv.innerText = '❌ 新しいパスワードが一致しません'; resultDiv.style.color = 'red'; return; }
    if (newPw.length < 4) { resultDiv.innerText = '❌ 4文字以上で入力してください'; resultDiv.style.color = 'red'; return; }

    btn.disabled = true; btn.innerText = '変更中...';
    try {
        const res = await callGAS('changePassword', { userId: currentStaffId, currentPassword: current, newPassword: newPw });
        if (res.success) {
            resultDiv.innerText = '✅ ' + res.message;
            resultDiv.style.color = 'green';
            localStorage.setItem('passionMapUserPw', newPw);
        } else {
            resultDiv.innerText = '❌ ' + res.message;
            resultDiv.style.color = 'red';
        }
    } catch (e) {
        resultDiv.innerText = '❌ 通信エラー: ' + e.message;
        resultDiv.style.color = 'red';
    }
    btn.disabled = false; btn.innerText = 'パスワードを変更する';
}

window.togglePasswordForm = function() {
    const container = document.getElementById('passwordFormContainer');
    if (container) {
        container.style.display = container.style.display === 'none' ? 'block' : 'none';
    }
};
function toggleIdForm() {
    const div = document.getElementById('idFormContainer');
    div.style.display = div.style.display === 'none' ? 'block' : 'none';
}

// ====== ルート設定 ＆ 設定ルート表 機能 ======
let currentCandidateRoute = null;
let candidateHighlightOverlays = [];

/** Google Polygon または {polygon} ラッパーから実体を取る */
function getGmapPolygonEntity(polyObj) {
    if (!polyObj) return null;
    if (typeof polyObj.getPath === 'function') return polyObj;
    if (polyObj.polygon && typeof polyObj.polygon.getPath === 'function') return polyObj.polygon;
    return null;
}

// ルート容量表示の更新
window.updateSprayRouteCapacityDisplay = function() {
    const truckEl = document.getElementById('sprayTruckCount');
    const capEl = document.getElementById('sprayCapacityPerTruck');
    const trucks = parseInt((truckEl && truckEl.value) || 1, 10);
    const capPerTruckA = parseFloat((capEl && capEl.value) || 20);
    const totalA = (trucks * capPerTruckA).toFixed(1);
    const totalSqm = Math.round(totalA * 100).toLocaleString();
    
    const dispA = document.getElementById('sprayMaxCapacityDisp');
    const dispSqm = document.getElementById('sprayMaxSqmDisp');
    if (dispA) dispA.textContent = totalA + ' a';
    if (dispSqm) dispSqm.textContent = totalSqm;

    const catLabel = document.getElementById('sprayRouteCategoryLabel');
    if (catLabel) catLabel.textContent = getProdCategoryName(activeProdCategoryId);
};

window.openSprayRouteModal = function() {
    try {
        clearCandidateHighlights();
        currentCandidateRoute = null;
        const resArea = document.getElementById('sprayRouteResultArea');
        if (resArea) {
            resArea.style.display = 'none';
            resArea.innerHTML = '';
        }
        const modal = document.getElementById('sprayRouteModal');
        if (!modal) {
            alert('ルート設定画面が見つかりません。ページを再読み込みしてください。');
            return;
        }
        const titleEl = document.getElementById('sprayRouteModalTitle');
        if (titleEl) titleEl.textContent = '🚜 ルート設定（' + getProdCategoryName(activeProdCategoryId) + '）';
        updateSprayRouteCapacityDisplay();
        modal.style.display = 'flex';
    } catch (e) {
        console.error(e);
        alert('ルート設定を開けませんでした: ' + (e.message || e));
    }
};

window.closeSprayRouteModal = function() {
    clearCandidateHighlights();
    currentCandidateRoute = null;
    const modal = document.getElementById('sprayRouteModal');
    if (modal) modal.style.display = 'none';
};

// 圃場の面積（㎡）を取得するヘルパー
function getPolygonAreaSqm(polyObj) {
    if (!polyObj) return 0;
    const pData = polyObj.pData || {};
    let areaVal = pData.area;
    if (typeof areaVal === 'number' && areaVal > 0) {
        // 生産管理MAPの面積はアール(a)保存が基本 → ㎡へ
        return areaVal * 100;
    }
    if (typeof areaVal === 'string' && areaVal.trim()) {
        const num = parseFloat(areaVal);
        if (!isNaN(num)) {
            if (areaVal.indexOf('ha') >= 0) return num * 10000;
            // 「a」「アール」表記、または数値のみ → アールとして扱う
            return num * 100;
        }
    }
    const gPoly = getGmapPolygonEntity(polyObj);
    if (gPoly && google.maps.geometry && google.maps.geometry.spherical) {
        const path = gPoly.getPath();
        if (path && path.getLength() > 2) {
            return google.maps.geometry.spherical.computeArea(path);
        }
    }
    return 3000; // デフォルト3,000㎡ (30a)
}

// 圃場の中心緯度経度を取得
function getPolygonCenterLatLng(polyObj) {
    const gPoly = getGmapPolygonEntity(polyObj);
    if (gPoly) {
        try {
            const path = gPoly.getPath();
            const bounds = new google.maps.LatLngBounds();
            for (let i = 0; i < path.getLength(); i++) {
                bounds.extend(path.getAt(i));
            }
            const center = bounds.getCenter();
            return { lat: center.lat(), lng: center.lng() };
        } catch (e) { /* fallthrough */ }
    }
    const pData = polyObj && polyObj.pData;
    if (pData && pData.coords && pData.coords.length) {
        const c = getPolygonCenter(pData.coords);
        if (c && typeof c.lat === 'function') return { lat: c.lat(), lng: c.lng() };
        if (c && c.lat != null) return { lat: Number(c.lat), lng: Number(c.lng) };
    }
    return { lat: 35.0, lng: 135.0 };
}

// ハイライト表示のクリア
function clearCandidateHighlights() {
    candidateHighlightOverlays.forEach(ov => {
        if (ov && ov.setMap) ov.setMap(null);
    });
    candidateHighlightOverlays = [];
}

// ルート（候補圃場群）の算出 ※表示中カテゴリのステータスを参照
window.calculateSprayRoute = function(isRecalculate) {
    isRecalculate = !!isRecalculate;
    const truckEl = document.getElementById('sprayTruckCount');
    const capEl = document.getElementById('sprayCapacityPerTruck');
    const trucks = parseInt((truckEl && truckEl.value) || 1, 10);
    const capPerTruckA = parseFloat((capEl && capEl.value) || 20);
    const maxCapacitySqm = trucks * capPerTruckA * 100;
    const catId = activeProdCategoryId || COMPOST_CATEGORY_ID;
    const catName = getProdCategoryName(catId);

    // 対象候補: 依頼中 / 未着手 / 予定
    const candidates = polygons.filter(p => {
        if (!p || !p.pData) return false;
        const st = getCatStatus(p.pData, catId).status || 'none';
        return st === 'request' || st === 'none' || st === 'accepted';
    });

    if (candidates.length === 0) {
        alert('「' + catName + '」の対象圃場（依頼中・未着手・予定）がありません。\nカテゴリを切り替えてから再度お試しください。');
        return;
    }

    let bestGroup = [];
    let bestTotalArea = 0;
    const seedIndex = isRecalculate ? Math.floor(Math.random() * candidates.length) : 0;
    const startPoly = candidates[seedIndex];
    const startCenter = getPolygonCenterLatLng(startPoly);

    const sortedCandidates = candidates.slice().sort((a, b) => {
        const cA = getPolygonCenterLatLng(a);
        const cB = getPolygonCenterLatLng(b);
        const distA = Math.pow(cA.lat - startCenter.lat, 2) + Math.pow(cA.lng - startCenter.lng, 2);
        const distB = Math.pow(cB.lat - startCenter.lat, 2) + Math.pow(cB.lng - startCenter.lng, 2);
        return distA - distB;
    });

    let currentSum = 0;
    const selected = [];
    for (let i = 0; i < sortedCandidates.length; i++) {
        const p = sortedCandidates[i];
        const area = getPolygonAreaSqm(p);
        if (currentSum + area <= maxCapacitySqm) {
            selected.push(p);
            currentSum += area;
        } else if (maxCapacitySqm - currentSum > 500) {
            continue;
        } else {
            break;
        }
    }

    currentCandidateRoute = {
        categoryId: catId,
        polygons: selected,
        totalAreaSqm: currentSum,
        totalAreaA: (currentSum / 100).toFixed(1),
        maxCapacityA: (maxCapacitySqm / 100).toFixed(1),
        fillRate: maxCapacitySqm > 0 ? Math.round((currentSum / maxCapacitySqm) * 100) : 0
    };

    // マップ上のハイライト描画
    clearCandidateHighlights();
    let bounds = new google.maps.LatLngBounds();
    let hasBounds = false;

    selected.forEach(p => {
        const gPoly = getGmapPolygonEntity(p);
        let path = null;
        if (gPoly) {
            path = gPoly.getPath();
        } else if (p.pData && p.pData.coords && p.pData.coords.length) {
            path = p.pData.coords.map(function(c) {
                return new google.maps.LatLng(c.lat, c.lng);
            });
        }
        if (!path) return;
        const highlightPoly = new google.maps.Polygon({
            paths: path,
            strokeColor: '#FF9800',
            strokeOpacity: 1.0,
            strokeWeight: 5,
            fillColor: '#FFC107',
            fillOpacity: 0.45,
            map: map,
            zIndex: 9999
        });
        candidateHighlightOverlays.push(highlightPoly);
        if (path.getLength) {
            for (let i = 0; i < path.getLength(); i++) {
                bounds.extend(path.getAt(i));
                hasBounds = true;
            }
        } else if (path.length) {
            path.forEach(function(ll) { bounds.extend(ll); hasBounds = true; });
        }
    });

    if (selected.length > 0 && map && hasBounds) {
        map.fitBounds(bounds);
    }

    const resArea = document.getElementById('sprayRouteResultArea');
    if (!resArea) return;
    resArea.style.display = 'block';

    let listRowsHtml = selected.map((p, idx) => {
        const pData = p.pData || {};
        const areaA = (getPolygonAreaSqm(p) / 100).toFixed(1);
        const statusLabel = getStatusLabel(getCatStatus(pData, catId).status || 'none');
        return `
            <div style="display:flex; justify-content:space-between; align-items:center; background:#fff; padding:8px 10px; border-radius:6px; border:1px solid #e0e0e0; margin-bottom:6px; font-size:13px;">
                <div>
                    <b>${idx + 1}. ${pData.name || '圃場'}</b>
                    <span style="font-size:11px; color:#666; margin-left:6px;">(${areaA} a)</span>
                </div>
                <span style="font-size:11px; background:#f0f0f0; padding:2px 6px; border-radius:4px;">${statusLabel}</span>
            </div>
        `;
    }).join('');

    resArea.innerHTML = `
        <div style="background:#FFF3E0; border:1px solid #FFE0B2; border-radius:8px; padding:12px; margin-bottom:12px;">
            <div style="font-weight:bold; color:#E65100; font-size:15px; margin-bottom:6px;">✨ 算出された候補（${catName}）</div>
            <div style="font-size:13px; color:#333; line-height:1.4;">
                ・対象圃場数: <b>${selected.length} 筆</b><br>
                ・合計面積: <b style="color:#D84315; font-size:16px;">${currentCandidateRoute.totalAreaA} a</b> / 許容 ${currentCandidateRoute.maxCapacityA} a<br>
                ・充填率: <b style="color:#2E7D32;">${currentCandidateRoute.fillRate}%</b>
            </div>
        </div>

        <div style="font-size:13px; font-weight:bold; color:#444; margin-bottom:6px;">選定された畑の候補一覧:</div>
        <div style="max-height:160px; overflow-y:auto; margin-bottom:12px; padding-right:2px;">
            ${listRowsHtml || '<div style="color:#888; text-align:center;">該当する圃場がありません</div>'}
        </div>

        <div style="display:flex; gap:10px;">
            <button type="button" onclick="calculateSprayRoute(true)" style="flex:1; background:#795548; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; cursor:pointer;">🔄 再算出</button>
            <button type="button" onclick="applySprayRouteCandidate()" style="flex:1.5; background:#4CAF50; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; font-size:14px; cursor:pointer; box-shadow:0 2px 4px rgba(0,0,0,0.2);">✅ 設定する（予定に切替）</button>
        </div>
    `;
};

// 候補圃場群を一括で「予定 (accepted)」に設定する（表示中カテゴリ）
window.applySprayRouteCandidate = async function() {
    if (!currentCandidateRoute || !currentCandidateRoute.polygons || currentCandidateRoute.polygons.length === 0) {
        alert('設定する候補圃場が選択されていません。');
        return;
    }

    const catId = currentCandidateRoute.categoryId || activeProdCategoryId || COMPOST_CATEGORY_ID;
    const catName = getProdCategoryName(catId);
    const count = currentCandidateRoute.polygons.length;
    if (!confirm('選定された ' + count + ' 筆の「' + catName + '」を「予定（橙色）」に変更して設定しますか？')) return;

    const resArea = document.getElementById('sprayRouteResultArea');
    if (resArea) resArea.innerHTML = '<div style="text-align:center; padding:20px; font-weight:bold; color:#E65100;">一括保存中...</div>';

    const todayStr = new Date().toISOString().split('T')[0];

    try {
        const synced = [];
        for (let i = 0; i < currentCandidateRoute.polygons.length; i++) {
            const p = currentCandidateRoute.polygons[i];
            const pData = p.pData || {};
            applyCategoryStatusUpdate(pData, catId, {
                status: 'accepted',
                scheduled_date: todayStr,
                has_pin: true,
                route_selected: true,
                cancel_reason: ''
            });
            refreshFieldVisual_(pData);
            synced.push(pData);
        }

        persistManureMapCache_();
        closeSprayRouteModal();
        showMapSyncToast('✅ ' + count + ' 筆（' + catName + '）を設定しました', 'ok');
        // サーバー同期は裏で並列実行（全画面読み込みなし）
        syncFieldsToServerBatch_(synced, '☁️ ルート設定をサーバーへ保存完了');
    } catch (e) {
        alert('エラーが発生しました: ' + e.message);
        if (resArea) calculateSprayRoute();
    }
};

// ====== 設定ルート表 モーダル ======
window.openTodayRouteTableModal = function() {
    renderTodayRouteTable();
    const modal = document.getElementById('todayRouteTableModal');
    if (modal) modal.style.display = 'flex';
};

function renderTodayRouteTable() {
    const container = document.getElementById('todayRouteTableContent');
    if (!container) return;

    const catId = activeProdCategoryId || COMPOST_CATEGORY_ID;
    const catName = getProdCategoryName(catId);
    const titleEl = document.getElementById('todayRouteTableTitle');
    if (titleEl) titleEl.textContent = '🗺️ 設定ルート表（' + catName + '）';

    // ルート設定済み & 予定/完了（表示中カテゴリ）
    const routePolys = polygons.filter(p => {
        if (!p || !p.pData) return false;
        const st = getCatStatus(p.pData, catId);
        return !!st.route_selected && (st.status === 'accepted' || st.status === 'completed');
    });

    if (routePolys.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:30px 10px; color:#888;">
                <div style="font-size:32px; margin-bottom:10px;">🗺️</div>
                <div style="font-size:14px; font-weight:bold; margin-bottom:6px;">「${catName}」の設定ルートはありません</div>
                <div style="font-size:12px;">カテゴリを選んだうえで「ルート設定」から登録してください。</div>
            </div>
        `;
        return;
    }

    let totalSqm = 0;
    let completedCount = 0;

    let rowsHtml = routePolys.map((p, idx) => {
        const pData = p.pData || {};
        const areaSqm = getPolygonAreaSqm(p);
        totalSqm += areaSqm;
        const areaA = (areaSqm / 100).toFixed(1);
        const status = getCatStatus(pData, catId).status || 'accepted';
        const isDone = status === 'completed';
        if (isDone) completedCount++;

        const polyId = p.id || pData.id;
        const safeName = (pData.name || '圃場').replace(/'/g, "\\'");

        return `
            <tr id="routeRow_${polyId}" style="border-bottom: 1px solid #eee; background: ${isDone ? '#f9f9f9' : '#fff'};">
                <td style="padding: 10px 8px; text-align: center; font-weight: bold; color: #555;">${idx + 1}</td>
                <td style="padding: 10px 8px;">
                    <div style="font-weight: bold; color: #333; font-size: 14px;">${pData.name || '圃場'}</div>
                    <div style="font-size: 11px; color: #666;">面積: ${areaA} a (${Math.round(areaSqm).toLocaleString()} ㎡)</div>
                </td>
                <td style="padding: 10px 8px; text-align: center;">
                    <span id="routeStatusBadge_${polyId}" style="font-size: 12px; font-weight: bold; padding: 4px 10px; border-radius: 12px; background: ${isDone ? '#E8F5E9' : '#FFF3E0'}; color: ${isDone ? '#2E7D32' : '#E65100'}; border: 1px solid ${isDone ? '#A5D6A7' : '#FFE082'};">
                        ${isDone ? '✅ 完了' : '🍊 予定'}
                    </span>
                </td>
                <td style="padding: 10px 8px; text-align: right; white-space: nowrap;">
                    ${isDone ? `
                        <button type="button" disabled style="background:#e0e0e0; color:#888; border:none; padding:6px 10px; border-radius:4px; font-size:12px; font-weight:bold; margin-right:4px;">完了済</button>
                    ` : `
                        <button type="button" onclick="markFieldSprayCompleted('${polyId}', '${safeName}')" style="background:#4CAF50; color:white; border:none; padding:6px 12px; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer; margin-right:4px; box-shadow:0 1px 3px rgba(0,0,0,0.15);">✅ 完了</button>
                    `}
                    <button type="button" onclick="hideTodayRouteRow('${polyId}')" style="background:#fff; color:#777; border:1px solid #ccc; padding:6px 10px; border-radius:4px; font-size:12px; cursor:pointer;">👁️ 非表示</button>
                </td>
            </tr>
        `;
    }).join('');

    const totalA = (totalSqm / 100).toFixed(1);

    container.innerHTML = `
        <div style="background:#E8F5E9; border:1px solid #C8E6C9; border-radius:8px; padding:10px 14px; margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
                <span style="font-size:13px; color:#2E7D32; font-weight:bold;">${catName} ルート対象:</span>
                <b style="font-size:16px; color:#1B5E20; margin-left:6px;">${routePolys.length} 筆</b>
                <span style="font-size:12px; color:#555; margin-left:8px;">(計 ${totalA} a)</span>
            </div>
            <div style="font-size:13px; font-weight:bold; color:#2E7D32;">
                進捗: <span style="font-size:16px; color:#D84315;">${completedCount}</span> / ${routePolys.length} 完了
            </div>
        </div>

        <table style="width:100%; border-collapse:collapse; font-size:13px;">
            <thead>
                <tr style="background:#f4f6f8; text-align:left; border-bottom:2px solid #ddd; color:#555;">
                    <th style="padding:8px; text-align:center; width:35px;">No</th>
                    <th style="padding:8px;">圃場名・面積</th>
                    <th style="padding:8px; text-align:center; width:100px;">ステータス</th>
                    <th style="padding:8px; text-align:right; width:170px;">操作</th>
                </tr>
            </thead>
            <tbody>
                ${rowsHtml}
            </tbody>
        </table>
    `;
}

// 散布完了にする機能
window.markFieldSprayCompleted = async function(polyId, polyName) {
    const catId = activeProdCategoryId || COMPOST_CATEGORY_ID;
    const catName = getProdCategoryName(catId);
    if (!confirm('「' + (polyName || 'この圃場') + '」の' + catName + 'を完了にしますか？')) return;

    const polyObj = polygons.find(p => String(p.id || (p.pData && p.pData.id)) === String(polyId));
    if (!polyObj) {
        alert('対象の圃場データが見つかりませんでした。');
        return;
    }

    const pData = polyObj.pData || {};
    const prev = getCatStatus(pData, catId).status || 'accepted';
    applyCategoryStatusUpdate(pData, catId, {
        status: 'completed',
        has_pin: true,
        cancel_reason: '',
        route_selected: true
    });

    addHistory((pData.name || '圃場') + '（' + catName + '）', prev, 'completed');
    refreshFieldVisual_(pData);
    persistManureMapCache_();
    renderTodayRouteTable();
    showMapSyncToast('✅ 完了に更新しました', 'ok');
    syncFieldToServer_(pData, { silent: true }).then(ok => {
        if (ok) showMapSyncToast('☁️ サーバーへ保存完了', 'ok');
    });
};

// ルート表の行を非表示にする機能
window.hideTodayRouteRow = function(polyId) {
    const row = document.getElementById(`routeRow_${polyId}`);
    if (row) {
        row.style.display = 'none';
    }
};

// ====== 定植設定 ======
const TRANSPLANT_PERIOD_LABELS = ['上前', '上後', '中前', '中後', '下前', '下後'];
let transplantSettingRows = [];

function getTransplantJunOptionsHtml(selectedValue) {
    let html = '<option value="">未設定</option>';
    for (let month = 1; month <= 12; month++) {
        for (const label of TRANSPLANT_PERIOD_LABELS) {
            const value = `${month}月${label}`;
            html += `<option value="${value}" ${value === selectedValue ? 'selected' : ''}>${value}</option>`;
        }
    }
    return html;
}

function parseTransplantJun(value) {
    const m = String(value || '').trim().match(/^(\d{1,2})月(上前|上後|中前|中後|下前|下後)$/);
    if (!m) return null;
    return { month: parseInt(m[1], 10), period: m[2] };
}

function getPeriodStartDate(year, month, periodLabel) {
    const dayMap = { '上前': 1, '上後': 6, '中前': 11, '中後': 16, '下前': 21, '下後': 26 };
    const day = dayMap[periodLabel];
    if (!day) return null;
    return new Date(year, month - 1, day);
}

function formatDateInputValue(dt) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function calcDeadlineFromTransplantJun(junValue) {
    const parsed = parseTransplantJun(junValue);
    if (!parsed) return '';
    const now = new Date();
    const baseDate = getPeriodStartDate(now.getFullYear(), parsed.month, parsed.period);
    if (!baseDate) return '';
    // 定植旬開始の20日前を期限日にする（例: 5月上前 -> 4/11）
    baseDate.setDate(baseDate.getDate() - 20);
    return formatDateInputValue(baseDate);
}

function isPolygonVisibleInCurrentMap(polyObj) {
    if (!polyObj || !polyObj.pData || typeof polyObj.getPath !== 'function' || polyObj.getMap() !== map) return false;
    const mapBounds = map && typeof map.getBounds === 'function' ? map.getBounds() : null;
    if (!mapBounds) return true;

    const path = polyObj.getPath();
    if (!path || path.getLength() === 0) return false;

    for (let i = 0; i < path.getLength(); i++) {
        if (mapBounds.contains(path.getAt(i))) return true;
    }

    const localBounds = new google.maps.LatLngBounds();
    for (let i = 0; i < path.getLength(); i++) {
        localBounds.extend(path.getAt(i));
    }
    return mapBounds.contains(localBounds.getCenter());
}

function renderTransplantSettingTable() {
    const area = document.getElementById('transplantSettingTableArea');
    if (!area) return;

    if (!transplantSettingRows.length) {
        area.innerHTML = `<div style="text-align:center; padding:24px; color:#888;">表示中の圃場がありません</div>`;
        return;
    }

    const rowsHtml = transplantSettingRows.map((row, idx) => {
        const deadline = row.transplantJun ? calcDeadlineFromTransplantJun(row.transplantJun) : '';
        return `
            <tr style="border-bottom:1px solid #eee;">
                <td style="padding:8px; text-align:center;">${idx + 1}</td>
                <td style="padding:8px;">
                    <div style="font-weight:bold; color:#333;">${row.name}</div>
                    <div style="font-size:11px; color:#666;">面積: ${row.areaA} a</div>
                </td>
                <td style="padding:8px; text-align:center; white-space:nowrap;">${getStatusLabel(row.status || 'none')}</td>
                <td style="padding:8px;">
                    <select onchange="onTransplantJunChange('${row.id}', this.value)" style="width:100%; min-width:130px;">
                        ${getTransplantJunOptionsHtml(row.transplantJun)}
                    </select>
                </td>
                <td style="padding:8px; white-space:nowrap; color:${deadline ? '#D84315' : '#999'};">${deadline || '—'}</td>
            </tr>
        `;
    }).join('');

    area.innerHTML = `
        <table style="width:100%; border-collapse:collapse; font-size:13px; background:#fff;">
            <thead>
                <tr style="background:#F1F8E9; color:#2E7D32;">
                    <th style="padding:8px; width:40px;">No</th>
                    <th style="padding:8px;">圃場名</th>
                    <th style="padding:8px; width:110px;">現在ステータス</th>
                    <th style="padding:8px; width:170px;">定植旬</th>
                    <th style="padding:8px; width:120px;">自動期限日</th>
                </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
        </table>
    `;
}

window.onTransplantJunChange = function(fieldId, value) {
    transplantSettingRows = transplantSettingRows.map(row =>
        String(row.id) === String(fieldId) ? { ...row, transplantJun: value } : row
    );
    renderTransplantSettingTable();
};

window.openTransplantSettingModal = function() {
    const modal = document.getElementById('transplantSettingModal');
    if (!modal) return;
    transplantSettingRows = [];
    renderTransplantSettingTable();
    modal.style.display = 'flex';
};

window.closeTransplantSettingModal = function() {
    const modal = document.getElementById('transplantSettingModal');
    if (modal) modal.style.display = 'none';
};

window.loadVisibleFieldsForTransplantSetting = function() {
    const visiblePolys = polygons
        .filter(isPolygonVisibleInCurrentMap)
        .sort((a, b) => String((a.pData && a.pData.name) || '').localeCompare(String((b.pData && b.pData.name) || ''), 'ja'));

    transplantSettingRows = visiblePolys.map(poly => {
        const pData = poly.pData || {};
        const areaA = (getPolygonAreaSqm(poly) / 100).toFixed(1);
        return {
            id: poly.id || pData.id,
            name: pData.name || '圃場',
            areaA,
            status: pData.manure_status || 'none',
            transplantJun: pData.transplant_jun || ''
        };
    });

    renderTransplantSettingTable();
};

window.saveTransplantSettings = async function() {
    if (!transplantSettingRows.length) {
        alert('先に「表示中の圃場を全て表示」を押してください。');
        return;
    }

    const area = document.getElementById('transplantSettingTableArea');
    if (area) area.style.pointerEvents = 'none';

    try {
        const synced = [];
        let updatedCount = 0;
        for (const row of transplantSettingRows) {
            const polyObj = polygons.find(p => String(p.id || (p.pData && p.pData.id)) === String(row.id));
            if (!polyObj || !polyObj.pData) continue;

            const pData = polyObj.pData;
            pData.transplant_jun = row.transplantJun || '';
            migratePDataManure(pData);

            let manureStatus = pData.manure_status || 'none';
            let manureDeadline = pData.manure_deadline || '';
            let manureScheduledDate = pData.manure_scheduled_date || '';
            let manureCancelReason = pData.manure_cancel_reason || '';
            let manureHasPin = pData.manure_has_pin || false;
            let manureRouteSelected = !!pData.manure_route_selected;

            if (row.transplantJun && manureStatus !== 'completed') {
                manureStatus = 'request';
                manureDeadline = calcDeadlineFromTransplantJun(row.transplantJun);
                manureScheduledDate = '';
                manureCancelReason = '';
                manureHasPin = true;
                manureRouteSelected = false;
            }

            applyCompostStatusUpdate(pData, {
                status: manureStatus,
                deadline: manureDeadline,
                scheduled_date: manureScheduledDate,
                cancel_reason: manureCancelReason,
                has_pin: manureHasPin,
                route_selected: manureRouteSelected
            });

            refreshFieldVisual_(pData);
            synced.push(pData);
            updatedCount++;
        }

        persistManureMapCache_();
        closeTransplantSettingModal();
        showMapSyncToast(`✅ 定植設定を反映しました（${updatedCount}件）`, 'ok');
        syncFieldsToServerBatch_(synced, '☁️ 定植設定をサーバーへ保存完了');
    } catch (e) {
        alert('定植設定の保存に失敗しました: ' + (e.message || e));
    } finally {
        if (area) area.style.pointerEvents = '';
    }
};

// ====== 生産管理ステータス変更モーダル内 インラインカテゴリ編集（管理者） ======
let inlineCatDraft = [];

window.toggleInlineCategoryEditor = function() {
    const area = document.getElementById('inlineCategoryEditorArea');
    if (!area) return;
    if (area.style.display !== 'none') {
        area.style.display = 'none';
        area.innerHTML = '';
        return;
    }
    inlineCatDraft = (prodCategories || []).map((c, i) => ({
        id: c.id,
        name: c.name,
        order: c.order != null ? c.order : (i + 1)
    }));
    area.style.display = 'block';
    renderInlineCategoryEditor();
};

function renderInlineCategoryEditor() {
    const area = document.getElementById('inlineCategoryEditorArea');
    if (!area) return;
    inlineCatDraft.sort((a, b) => (a.order || 0) - (b.order || 0));
    inlineCatDraft.forEach((c, i) => { c.order = i + 1; });

    let html = `<div style="font-size:14px; font-weight:bold; color:#5D4037; margin-bottom:10px; border-bottom:1px solid #FFE0B2; padding-bottom:6px;">
        ✏️ カテゴリ管理（追加・編集・削除）
    </div>`;

    if (!inlineCatDraft.length) {
        html += '<div style="color:#888; padding:8px; text-align:center; font-size:13px;">カテゴリがありません</div>';
    } else {
        inlineCatDraft.forEach((c, idx) => {
            const safeName = String(c.name || '').replace(/"/g, '&quot;');
            const safeId = String(c.id || '').replace(/"/g, '&quot;');
            html += `<div style="display:flex; gap:6px; align-items:center; margin-bottom:6px; flex-wrap:wrap;">
                <div style="display:flex; flex-direction:column; gap:1px;">
                    <button type="button" onclick="inlineMoveCategory(${idx}, -1)" ${idx === 0 ? 'disabled' : ''}
                        style="background:#fff; border:1px solid #bbb; border-radius:3px; padding:1px 6px; cursor:pointer; font-size:10px;" title="上へ">▲</button>
                    <button type="button" onclick="inlineMoveCategory(${idx}, 1)" ${idx === inlineCatDraft.length - 1 ? 'disabled' : ''}
                        style="background:#fff; border:1px solid #bbb; border-radius:3px; padding:1px 6px; cursor:pointer; font-size:10px;" title="下へ">▼</button>
                </div>
                <span style="width:22px; text-align:center; font-weight:bold; color:#5D4037; font-size:12px;">${idx + 1}</span>
                <input type="text" value="${safeName}"
                    oninput="inlineCatDraft[${idx}].name=this.value"
                    style="flex:1; min-width:90px; padding:6px 8px; border:1px solid #ccc; border-radius:4px; font-size:13px;" placeholder="カテゴリ名">
                <button type="button" onclick="inlineRemoveCategory(${idx})"
                    style="background:#f44336; color:#fff; border:none; padding:6px 8px; border-radius:4px; font-weight:bold; cursor:pointer; font-size:12px;" title="削除">🗑️</button>
            </div>`;
        });
    }

    html += `<div style="display:flex; gap:8px; margin-top:10px; flex-wrap:wrap;">
        <button type="button" onclick="inlineAddCategory()"
            style="flex:1; min-width:100px; background:#FF9800; color:white; border:none; padding:10px; border-radius:6px; font-weight:bold; font-size:13px; cursor:pointer;">＋ カテゴリ追加</button>
        <button type="button" onclick="inlineSaveCategories(this)"
            style="flex:1; min-width:100px; background:#4CAF50; color:white; border:none; padding:10px; border-radius:6px; font-weight:bold; font-size:13px; cursor:pointer;">💾 保存</button>
        <button type="button" onclick="toggleInlineCategoryEditor()"
            style="flex:0.5; min-width:60px; background:#9e9e9e; color:white; border:none; padding:10px; border-radius:6px; font-weight:bold; font-size:13px; cursor:pointer;">閉じる</button>
    </div>`;
    area.innerHTML = html;
}

window.inlineMoveCategory = function(idx, delta) {
    const to = idx + delta;
    if (to < 0 || to >= inlineCatDraft.length) return;
    const item = inlineCatDraft.splice(idx, 1)[0];
    inlineCatDraft.splice(to, 0, item);
    inlineCatDraft.forEach((c, i) => { c.order = i + 1; });
    renderInlineCategoryEditor();
};

window.inlineAddCategory = function() {
    const maxOrder = inlineCatDraft.reduce((m, c) => Math.max(m, parseInt(c.order, 10) || 0), 0);
    const n = inlineCatDraft.length + 1;
    inlineCatDraft.push({
        id: 'cat_' + Date.now().toString(36),
        name: '新しいカテゴリ' + n,
        order: maxOrder + 1
    });
    renderInlineCategoryEditor();
};

window.inlineRemoveCategory = function(idx) {
    const item = inlineCatDraft[idx];
    if (item && item.id === COMPOST_CATEGORY_ID) {
        if (!confirm('「堆肥散布」は既存データと紐づいています。削除すると地図上の既存ステータス参照に影響します。本当に削除しますか？')) return;
    }
    if (!confirm('「' + (item ? item.name : '') + '」を削除しますか？')) return;
    inlineCatDraft.splice(idx, 1);
    inlineCatDraft.forEach((c, i) => { c.order = i + 1; });
    renderInlineCategoryEditor();
};

window.inlineSaveCategories = async function(btnElement) {
    if (currentUserRole !== '管理者') {
        alert('管理者のみ保存できます');
        return;
    }
    const cleaned = [];
    const seen = {};
    for (let i = 0; i < inlineCatDraft.length; i++) {
        const c = inlineCatDraft[i];
        const id = String(c.id || '').trim();
        const name = String(c.name || '').trim();
        if (!id || !name) {
            alert((i + 1) + '行目: IDと名前を入力してください');
            return;
        }
        if (seen[id]) {
            alert('IDが重複しています: ' + id);
            return;
        }
        seen[id] = true;
        cleaned.push({ id, name, order: parseInt(c.order, 10) || (i + 1) });
    }
    if (!cleaned.length) {
        alert('カテゴリを1つ以上残してください');
        return;
    }
    cleaned.sort((a, b) => (a.order || 0) - (b.order || 0));
    cleaned.forEach((c, i) => { c.order = i + 1; });
    const btn = btnElement;
    if (btn) { btn.disabled = true; btn.innerText = '保存中...'; }
    try {
        const res = await callGAS('saveProdMgmtCategories', {
            categories: cleaned,
            userName: currentUserName || localStorage.getItem('passionMapUserName') || ''
        });
        setProdCategories((res && res.categories) ? res.categories : cleaned);
        // ドロップダウンを更新
        const sel = document.getElementById('prodStatusCategorySelect');
        if (sel) {
            const prevVal = sel.value;
            sel.innerHTML = (prodCategories || []).map(c =>
                `<option value="${c.id}" ${c.id === prevVal ? 'selected' : ''}>${c.name}</option>`
            ).join('');
        }
        toggleInlineCategoryEditor();
        alert('カテゴリを保存しました');
        if (polygons && polygons.length) setActiveProdCategory(activeProdCategoryId);
    } catch (e) {
        alert('カテゴリ保存に失敗しました: ' + (e.message || e));
    } finally {
        if (btn) { btn.disabled = false; btn.innerText = '💾 保存'; }
    }
};

// ====== 生産管理カテゴリ編集（管理者） ======
let prodCategoryEditDraft = [];

window.openProdCategoryEditModal = function() {
    if (currentUserRole !== '管理者') {
        alert('管理者のみ編集できます');
        return;
    }
    prodCategoryEditDraft = (prodCategories || []).map((c, i) => ({
        id: c.id,
        name: c.name,
        order: c.order != null ? c.order : (i + 1)
    }));
    sortProdCategoryDraftByOrder_();
    renderProdCategoryEditList();
    const modal = document.getElementById('prodCategoryEditModal');
    if (modal) modal.style.display = 'flex';
};

window.closeProdCategoryEditModal = function() {
    const modal = document.getElementById('prodCategoryEditModal');
    if (modal) modal.style.display = 'none';
};

function renumberProdCategoryDraftOrders() {
    // 配列の並びを正とし、order を振り直す（古い order で再ソートしない）
    prodCategoryEditDraft.forEach((c, i) => { c.order = i + 1; });
}

function sortProdCategoryDraftByOrder_() {
    prodCategoryEditDraft.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    renumberProdCategoryDraftOrders();
}

window.moveProdCategoryDraft = function(displayPos, delta) {
    const to = displayPos + delta;
    if (to < 0 || to >= prodCategoryEditDraft.length) return;
    const item = prodCategoryEditDraft.splice(displayPos, 1)[0];
    prodCategoryEditDraft.splice(to, 0, item);
    renumberProdCategoryDraftOrders();
    renderProdCategoryEditList();
};

function renderProdCategoryEditList() {
    const area = document.getElementById('prodCategoryEditList');
    if (!area) return;
    if (!prodCategoryEditDraft.length) {
        area.innerHTML = '<div style="color:#888; padding:12px; text-align:center;">カテゴリがありません</div>';
        return;
    }
    renumberProdCategoryDraftOrders();
    area.innerHTML = `
        <div style="display:flex; gap:6px; font-size:11px; color:#888; margin-bottom:6px; padding:0 4px; flex-wrap:wrap;">
            <span style="width:40px;">移動</span>
            <span style="width:28px;">順</span>
            <span style="flex:1; min-width:80px;">カテゴリ名</span>
            <span style="width:100px;">ID</span>
            <span style="width:70px;"></span>
        </div>
    ` + prodCategoryEditDraft.map((c, idx) => `
        <div style="display:flex; gap:6px; align-items:center; margin-bottom:8px; flex-wrap:wrap; background:#fafafa; border:1px solid #e0e0e0; border-radius:6px; padding:8px;">
            <div style="display:flex; flex-direction:column; gap:2px;">
                <button type="button" onclick="moveProdCategoryDraft(${idx}, -1)" ${idx === 0 ? 'disabled' : ''}
                    style="background:#fff; border:1px solid #bbb; border-radius:3px; padding:2px 8px; cursor:pointer; font-size:11px;" title="上へ（工程を前へ）">▲</button>
                <button type="button" onclick="moveProdCategoryDraft(${idx}, 1)" ${idx === prodCategoryEditDraft.length - 1 ? 'disabled' : ''}
                    style="background:#fff; border:1px solid #bbb; border-radius:3px; padding:2px 8px; cursor:pointer; font-size:11px;" title="下へ（工程を後へ）">▼</button>
            </div>
            <span style="width:28px; text-align:center; font-weight:bold; color:#5D4037;">${idx + 1}</span>
            <input type="text" value="${String(c.name || '').replace(/"/g, '&quot;')}"
                oninput="prodCategoryEditDraft[${idx}].name=this.value"
                style="flex:1; min-width:120px; padding:8px; border:1px solid #ccc; border-radius:4px; font-size:14px;" placeholder="カテゴリ名">
            <input type="text" value="${String(c.id || '').replace(/"/g, '&quot;')}"
                oninput="prodCategoryEditDraft[${idx}].id=this.value"
                style="width:110px; padding:8px; border:1px solid #ccc; border-radius:4px; font-size:12px;" placeholder="ID" title="内部ID（英数字推奨）">
            <button type="button" onclick="removeProdCategoryDraft(${idx})"
                style="background:#f44336; color:#fff; border:none; padding:8px 10px; border-radius:4px; font-weight:bold; cursor:pointer;">削除</button>
        </div>
    `).join('');
}

window.removeProdCategoryDraft = function(idx) {
    const item = prodCategoryEditDraft[idx];
    if (item && item.id === COMPOST_CATEGORY_ID) {
        if (!confirm('「堆肥散布」は既存データと紐づいています。削除すると地図上の既存ステータス参照に影響します。本当に削除しますか？')) return;
    }
    prodCategoryEditDraft.splice(idx, 1);
    renumberProdCategoryDraftOrders();
    renderProdCategoryEditList();
};

window.addProdCategoryDraft = function() {
    const maxOrder = prodCategoryEditDraft.reduce((m, c) => Math.max(m, parseInt(c.order, 10) || 0), 0);
    const n = prodCategoryEditDraft.length + 1;
    prodCategoryEditDraft.push({
        id: 'cat_' + Date.now().toString(36),
        name: '新しいカテゴリ' + n,
        order: maxOrder + 1
    });
    renderProdCategoryEditList();
};

window.saveProdCategoryEdits = async function() {
    if (currentUserRole !== '管理者') {
        alert('管理者のみ保存できます');
        return;
    }
    const cleaned = [];
    const seen = {};
    for (let i = 0; i < prodCategoryEditDraft.length; i++) {
        const c = prodCategoryEditDraft[i];
        const id = String(c.id || '').trim();
        const name = String(c.name || '').trim();
        if (!id || !name) {
            alert((i + 1) + '行目: IDと名前を入力してください');
            return;
        }
        if (seen[id]) {
            alert('IDが重複しています: ' + id);
            return;
        }
        seen[id] = true;
        cleaned.push({ id, name, order: parseInt(c.order, 10) || (i + 1) });
    }
    if (!cleaned.length) {
        alert('カテゴリを1つ以上残してください');
        return;
    }
    cleaned.sort((a, b) => (a.order || 0) - (b.order || 0));
    cleaned.forEach((c, i) => { c.order = i + 1; });
    try {
        const res = await callGAS('saveProdMgmtCategories', {
            categories: cleaned,
            userName: currentUserName || localStorage.getItem('passionMapUserName') || ''
        });
        setProdCategories((res && res.categories) ? res.categories : cleaned);
        closeProdCategoryEditModal();
        alert('カテゴリを保存しました');
        if (polygons && polygons.length) setActiveProdCategory(activeProdCategoryId);
    } catch (e) {
        alert('カテゴリの保存に失敗しました: ' + (e.message || e));
    }
};

window.onProdCategorySelectChange = function() {
    const sel = document.getElementById('prodCategorySelect');
    if (!sel) return;
    setActiveProdCategory(sel.value);
};

// ====== 工程順ガントチャート ======
const GANTT_BAR_COLORS = ['#8D6E63', '#66BB6A', '#42A5F5', '#FFA726', '#AB47BC', '#26A69A', '#EF5350', '#78909C'];
const GANTT_STEP_DAYS = 2; // 日付未設定時の工程間隔（日）

function parseYmdToDate(str) {
    if (!str) return null;
    const m = String(str).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const d = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    return isNaN(d.getTime()) ? null : d;
}

function formatYmd(d) {
    if (!d) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
}

function addDays(d, n) {
    const x = new Date(d.getTime());
    x.setDate(x.getDate() + n);
    return x;
}

/** カテゴリの代表日（予定日 → 期限日） */
function getCategoryAnchorDate(catSt) {
    if (!catSt) return null;
    return parseYmdToDate(catSt.scheduled_date)
        || parseYmdToDate(catSt.deadline)
        || null;
}

function isCatActiveForGantt(status) {
    return status && status !== 'none' && status !== 'canceled';
}

/**
 * 圃場の工程タイムライン起点を決める
 * - 実日付があるカテゴリのうち、工程順が最も早いものの日付を基準
 * - 日付が無くても着手中のカテゴリがあれば、その工程位置を「今日」とみなす
 * - どれも無ければ null（ガント対象外）
 */
function resolveFieldGanttAnchor(pData, sortedCats, today) {
    let bestDated = null; // { idx, date }
    let bestActive = null; // { idx }

    sortedCats.forEach((cat, idx) => {
        const st = getCatStatus(pData, cat.id);
        const status = st.status || 'none';
        const date = getCategoryAnchorDate(st);
        if (date && (!bestDated || idx < bestDated.idx)) {
            bestDated = { idx, date };
        }
        if (isCatActiveForGantt(status) && (bestActive === null || idx < bestActive.idx)) {
            bestActive = { idx };
        }
    });

    if (bestDated) {
        // 工程0相当の日 = 基準カテゴリ日 - idx * STEP
        return {
            sequenceStart: addDays(bestDated.date, -bestDated.idx * GANTT_STEP_DAYS),
            sortKey: bestDated.date
        };
    }
    if (bestActive) {
        return {
            sequenceStart: addDays(today, -bestActive.idx * GANTT_STEP_DAYS),
            sortKey: today
        };
    }
    return null;
}

/**
 * カテゴリ工程順に沿ってバー期間を決める
 * - 日付があるカテゴリはその日を使用
 * - 無い場合は sequenceStart + (工程インデックス)×2日
 */
function buildFieldGanttBars(pData, sortedCats, sequenceStart) {
    const bars = [];
    sortedCats.forEach((cat, idx) => {
        const st = getCatStatus(pData, cat.id);
        const status = st.status || 'none';
        const realDate = getCategoryAnchorDate(st);
        const start = realDate || addDays(sequenceStart, idx * GANTT_STEP_DAYS);
        const duration = (status === 'completed') ? 1 : GANTT_STEP_DAYS;
        const end = addDays(start, duration);
        bars.push({
            catId: cat.id,
            catName: cat.name,
            status: status,
            start: start,
            end: end,
            color: GANTT_BAR_COLORS[idx % GANTT_BAR_COLORS.length],
            estimated: !realDate
        });
    });
    return bars;
}

window.openProdGanttModal = function() {
    renderProdGanttChart();
    const modal = document.getElementById('prodGanttModal');
    if (modal) modal.style.display = 'flex';
};

window.closeProdGanttModal = function() {
    const modal = document.getElementById('prodGanttModal');
    if (modal) modal.style.display = 'none';
};

window.renderProdGanttChart = function() {
    const area = document.getElementById('prodGanttChartArea');
    if (!area) return;

    const cats = (prodCategories || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const orderLabel = cats.map((c, i) => (i + 1) + '.' + c.name).join(' → ');

    const rows = [];
    polygons.forEach(p => {
        if (!p || !p.pData) return;
        migratePDataManure(p.pData);
        const anchor = resolveFieldGanttAnchor(p.pData, cats, today);
        if (!anchor) return;
        const bars = buildFieldGanttBars(p.pData, cats, anchor.sequenceStart);
        rows.push({
            name: p.pData.name || '圃場',
            id: p.pData.id,
            sortKey: anchor.sortKey,
            bars: bars
        });
    });

    rows.sort((a, b) => a.sortKey - b.sortKey || String(a.name).localeCompare(String(b.name), 'ja'));

    if (!rows.length) {
        area.innerHTML = '<div style="text-align:center; padding:40px 12px; color:#888;">表示できる圃場がありません。<br>いずれかのカテゴリで「依頼中〜完了」または予定日／期限を入れてください。</div>';
        return;
    }

    let minD = rows[0].bars[0].start;
    let maxD = rows[0].bars[0].end;
    rows.forEach(r => {
        r.bars.forEach(b => {
            if (b.start < minD) minD = b.start;
            if (b.end > maxD) maxD = b.end;
        });
    });
    minD = addDays(minD, -1);
    maxD = addDays(maxD, 2);
    const totalDays = Math.max(1, Math.round((maxD - minD) / 86400000));

    const dayHeaders = [];
    for (let i = 0; i <= totalDays; i++) {
        const d = addDays(minD, i);
        if (i === 0 || i === totalDays || d.getDate() === 1 || i % 3 === 0) {
            dayHeaders.push({ i: i, label: (d.getMonth() + 1) + '/' + d.getDate() });
        }
    }

    const chartW = Math.max(520, totalDays * 28);
    const labelW = 120;
    const rowH = 22;
    const fieldGap = 8;
    const catsCount = cats.length;
    const fieldBlockH = catsCount * rowH + fieldGap;

    let svgBars = '';
    let y = 36;
    rows.forEach(r => {
        svgBars += `<text x="8" y="${y + 14}" font-size="12" font-weight="bold" fill="#333">${escapeXml(r.name)}</text>`;
        r.bars.forEach((b, bi) => {
            const x1 = labelW + ((b.start - minD) / 86400000) * (chartW - labelW) / totalDays;
            const x2 = labelW + ((b.end - minD) / 86400000) * (chartW - labelW) / totalDays;
            const w = Math.max(6, x2 - x1);
            const yy = y + bi * rowH;
            const opacity = b.status === 'none' ? 0.25 : (b.status === 'completed' ? 1 : 0.75);
            const stroke = b.status === 'completed' ? '#1B5E20' : (b.estimated ? '#999' : '#555');
            svgBars += `<rect x="${x1.toFixed(1)}" y="${yy}" width="${w.toFixed(1)}" height="${rowH - 4}" rx="3" fill="${b.color}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="1"/>`;
            svgBars += `<text x="${(x1 + 4).toFixed(1)}" y="${yy + 13}" font-size="10" fill="#fff">${escapeXml(b.catName)}</text>`;
        });
        y += fieldBlockH;
    });

    const todayX = labelW + ((today - minD) / 86400000) * (chartW - labelW) / totalDays;
    const svgH = y + 10;
    let headerSvg = dayHeaders.map(h => {
        const x = labelW + h.i * (chartW - labelW) / totalDays;
        return `<text x="${x}" y="18" font-size="10" fill="#666">${h.label}</text><line x1="${x}" y1="22" x2="${x}" y2="${svgH}" stroke="#eee" stroke-width="1"/>`;
    }).join('');

    area.innerHTML = `
        <div style="font-size:12px; color:#666; margin-bottom:8px; line-height:1.4;">
            <b>工程順:</b> ${escapeXml(orderLabel) || '（カテゴリなし）'}<br>
            順番は「カテゴリ編集」の ▲▼ で変更できます。日付未設定は工程順に ${GANTT_STEP_DAYS} 日おきの仮予定です。
        </div>
        <div style="overflow:auto; border:1px solid #e0e0e0; border-radius:8px; background:#fff; max-height:60vh;">
            <svg width="${chartW}" height="${svgH}" style="display:block; min-width:100%;">
                ${headerSvg}
                <line x1="${todayX}" y1="22" x2="${todayX}" y2="${svgH}" stroke="#E53935" stroke-width="2" stroke-dasharray="4 3"/>
                <text x="${todayX + 4}" y="14" font-size="10" fill="#E53935">今日</text>
                ${svgBars}
            </svg>
        </div>
        <div style="margin-top:8px; font-size:11px; color:#888;">対象 ${rows.length} 圃場 ／ カテゴリ ${cats.length}</div>
    `;
};

function escapeXml(s) {
    return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

