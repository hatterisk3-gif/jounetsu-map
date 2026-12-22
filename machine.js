// machine.js
let map;
let fieldPolygons = []; // 圃場表示用
let fieldLabelMarkers = []; // 圃場名＋面積ラベル表示用
let pdlLocations = []; // 拠点マスタ
let pdlSigns = []; // 看板（定位置用）
let pdlWorkMaster = []; // 作業マスタ（作業分類選択用）
let machines = {};
let vehicles = {};
let pendingVehiclePhotoBase64 = "";
let pendingMachinePhotoBase64 = "";
let machineGroups = ["圃場", "出荷"];
let machineTypes = ["トラクター", "ドローン"];
let vehicleTypes = ["軽トラ", "軽バン", "軽四", "普通車"];
let hitchTypes = (typeof window !== 'undefined' && window.MachineTaxonomy && Array.isArray(window.MachineTaxonomy.DEFAULT_HITCH_TYPES))
    ? window.MachineTaxonomy.DEFAULT_HITCH_TYPES.slice()
    : ["3点リンク 0形", "3点リンク 1形", "3点リンク 2形", "特殊3点リンク（ワンタッチ）", "特殊3点リンクBヒッチ", "Sヒッチ", "Aヒッチ", "Bヒッチ", "Lヒッチ", "オートヒッチ Aタイプ", "オートヒッチ Bタイプ", "スライドヒッチ", "直装"];
let machineCategories = machineTypes; // 互換エイリアス（機械名＝旧機種）
let maintenanceRecords = [];
let fuelRecords = [];
let machineMarkers = {};
let vehicleMarkers = {};

let currentMachineId = null;
let currentVehicleId = null;
let isPickingLocation = false;
let currentUser = localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';

function persistMachineAllCache_() {
    try {
        localStorage.setItem('passionMapMachineAllData', JSON.stringify({
            machineData: { machines, maintenanceRecords, fuelRecords },
            vehicleData: { vehicles }
        }));
    } catch (e) {}
}

/** Google Drive の画像共有URLを <img> タグ用直リンク画像URLに変換 */
function getDriveDirectImageUrl(url) {
    if (!url || typeof url !== 'string') return '';
    url = url.trim();
    if (!url) return '';
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    
    let fileId = null;
    const m1 = url.match(/\/file\/d\/([^\/\?]+)/);
    if (m1 && m1[1]) {
        fileId = m1[1];
    } else {
        const m2 = url.match(/[?&]id=([^&]+)/);
        if (m2 && m2[1]) {
            fileId = m2[1];
        }
    }
    if (fileId) {
        return `https://drive.google.com/thumbnail?id=${fileId}&sz=w1000`;
    }
    return url;
}

async function previewMachinePhoto(input) {
    pendingMachinePhotoBase64 = "";
    const preview = document.getElementById('photoPreview');
    if (!preview) return;
    if (!input || !input.files || !input.files[0]) {
        preview.innerHTML = '';
        return;
    }
    try {
        preview.innerHTML = '<div style="font-size:12px; color:#666;">画像を最適化中...</div>';
        pendingMachinePhotoBase64 = await resizeVehicleImg(input.files[0]);
        preview.innerHTML = `<img src="${pendingMachinePhotoBase64}" style="max-width:100%; max-height:140px; border-radius:4px;">`;
    } catch (e) {
        alert("画像の読み込みに失敗しました: " + e.message);
        preview.innerHTML = '';
    }
}
let pickingTargetType = 'machine'; // 'machine' | 'vehicle'
let pendingLocation = null;
let pendingBadgeAction = null; // 'maintenance' | 'fuel' | 'location'

let latestUserPos = null;
let userLocationMarker = null;

// ======================
// 初期化
// ======================
function initMap() {
    map = new google.maps.Map(document.getElementById('map'), {
        center: { lat: 35.6895, lng: 139.6917 },
        zoom: 15,
        mapTypeId: 'hybrid',
        maxZoom: 45,
        tilt: 0,
        disableDefaultUI: false,
        mapTypeControl: false,
        fullscreenControl: false,
        streetViewControl: true,
        rotateControl: false,
        cameraControl: true,
        zoomControl: false
    });

    if (typeof window.setupStretchedZoom === 'function') {
        window.setupStretchedZoom(map, { maxZoom: 45 });
    }
    map.addListener('zoom_changed', updateFieldLabelMarkersVisibility_);

    map.addListener('click', (e) => {
        if (isPickingLocation) {
            handleLocationPicked(e.latLng);
        }
    });

    // GPS現在地取得ボタン
    let btnGPS = document.getElementById('btnCurrentLocation');
    if(btnGPS) {
        btnGPS.onclick = () => {
            if (latestUserPos) { map.setCenter(latestUserPos); map.setZoom(18); }
            else if (navigator.geolocation) {
                const orgText = btnGPS.innerHTML;
                btnGPS.innerHTML = "⌛"; btnGPS.disabled = true;
                navigator.geolocation.getCurrentPosition(p => {
                    latestUserPos = { lat: p.coords.latitude, lng: p.coords.longitude };
                    map.setCenter(latestUserPos); map.setZoom(18);
                    if (!userLocationMarker) { 
                        userLocationMarker = new google.maps.Marker({ 
                            position: latestUserPos, 
                            map: map, 
                            icon: { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#4285F4', fillOpacity: 1, strokeColor: 'white', strokeWeight: 2 }, 
                            zIndex: 999 
                        }); 
                    } else { 
                        userLocationMarker.setPosition(latestUserPos); 
                    }
                    btnGPS.innerHTML = orgText; btnGPS.disabled = false;
                }, function () { 
                    alert("現在地を取得できませんでした。"); 
                    btnGPS.innerHTML = orgText; btnGPS.disabled = false; 
                }, { enableHighAccuracy: true });
            }
        };
    }

    loadAllData();
}

async function loadAllData() {
    const MACHINE_INIT_CACHE_KEY = 'passionMapMachineInitData';
    const MACHINE_ALL_CACHE_KEY = 'passionMapMachineAllData';
    const applyInitPayload_ = (initData) => {
        if (!initData) return false;
        if (initData.pdl) {
            pdlLocations = initData.pdl.locations || [];
            pdlWorkMaster = initData.pdl.workMaster || [];
            if (Array.isArray(initData.pdl.machineTypes) && initData.pdl.machineTypes.length) {
                machineTypes = initData.pdl.machineTypes.slice();
                machineCategories = machineTypes;
            }
            if (Array.isArray(initData.pdl.machineGroups) && initData.pdl.machineGroups.length) {
                machineGroups = (window.MachineTaxonomy && MachineTaxonomy.migrateGroupList)
                    ? MachineTaxonomy.migrateGroupList(initData.pdl.machineGroups)
                    : initData.pdl.machineGroups.slice();
            } else if (Array.isArray(initData.pdl.machineCategories) && initData.pdl.machineCategories.length
                       && !initData.pdl.machineCategories.some(c => ['トラクター', 'ドローン'].includes(c))) {
                machineGroups = (window.MachineTaxonomy && MachineTaxonomy.migrateGroupList)
                    ? MachineTaxonomy.migrateGroupList(initData.pdl.machineCategories)
                    : initData.pdl.machineCategories.slice();
            }
            if (Array.isArray(initData.pdl.vehicleTypes) && initData.pdl.vehicleTypes.length) {
                vehicleTypes = initData.pdl.vehicleTypes.slice();
            }
            if (Array.isArray(initData.pdl.hitchTypes) && initData.pdl.hitchTypes.length) {
                hitchTypes = initData.pdl.hitchTypes.slice();
            }
            if (Array.isArray(initData.pdl.machineMakers)) {
                window.pdlMachineMakers = initData.pdl.machineMakers.slice();
            }
        }
        if (initData.polygons) {
            pdlSigns = (initData.polygons || []).filter(p => {
                let coords = p.coords;
                try { if (typeof coords === 'string') coords = JSON.parse(coords); } catch (e) { return false; }
                if (!(Array.isArray(coords) && coords.length === 1)) return false;
                const f = String(p.signFunction || '');
                return f.includes('車両・機械管理') || f.includes('農機管理');
            }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ja'));
            if (map) renderFieldPolygons(initData.polygons);
        }
        return true;
    };
    const applyMachinePayload_ = (machineData, vehicleData) => {
        if (machineData && machineData.machines) machines = machineData.machines;
        if (machineData && machineData.maintenanceRecords) maintenanceRecords = machineData.maintenanceRecords;
        if (machineData && machineData.fuelRecords) fuelRecords = machineData.fuelRecords;
        if (vehicleData && vehicleData.vehicles) vehicles = vehicleData.vehicles;
        for (let id in machines) {
            const m = machines[id];
            const g = (window.MachineTaxonomy && MachineTaxonomy.normalizeMainCategory)
                ? MachineTaxonomy.normalizeMainCategory('machine', m.group)
                : (m.group || '');
            if (g && !machineGroups.includes(g)) machineGroups.push(g);
            if (m.type && !machineTypes.includes(m.type)) machineTypes.push(m.type);
        }
        machineCategories = machineTypes;
        for (let id in vehicles) {
            const v = vehicles[id];
            const t = String(v.vehicleType || v.type || '').trim();
            if (t && !vehicleTypes.includes(t)) vehicleTypes.push(t);
        }
        if (map) {
            renderMachineMarkers();
            renderVehicleMarkers();
        }
    };

    let usedCache = false;
    try {
        const initRaw = localStorage.getItem(MACHINE_INIT_CACHE_KEY) || localStorage.getItem('passionMapInitData');
        if (initRaw) {
            applyInitPayload_(JSON.parse(initRaw));
            usedCache = true;
        }
        const allRaw = localStorage.getItem(MACHINE_ALL_CACHE_KEY);
        if (allRaw) {
            const all = JSON.parse(allRaw);
            applyMachinePayload_(all.machineData || all, all.vehicleData || { vehicles: all.vehicles || {} });
            usedCache = true;
        }
    } catch (eCache) {}

    const load = (!usedCache && window.AppLoading && AppLoading.start)
        ? AppLoading.start({ label: '機械管理を準備中...', detail: '1/4 圃場・マスタを取得しています', current: 0, total: 4, delay: 0 })
        : null;
    if (usedCache) showToast("キャッシュで起動（最新を確認中…）");
    else showToast("データ読み込み中...");
    try {
        if (load) load.update({ label: 'データを取得中...', detail: '圃場・機械・車両データを並列読み込みしています', current: 0, total: 4 });
        const [initData, machineData, vehicleData] = await Promise.all([
            callGAS('getInitData'),
            callGAS('machine_loadAll'),
            callGAS('vehicle_loadAll').catch(ve => {
                console.warn("Vehicle load skipped:", ve);
                return { vehicles: {} };
            })
        ]);

        // 1/4 圃場＋マスタデータ反映
        try {
            localStorage.setItem(MACHINE_INIT_CACHE_KEY, JSON.stringify({
                polygons: (initData && initData.polygons) || [],
                pdl: (initData && initData.pdl) || {}
            }));
        } catch (eSave) {}
        applyInitPayload_(initData);
        if (load) load.update({
            label: '圃場・マスタを読み込みました',
            detail: `2/4 機械 ${Object.keys((machineData && machineData.machines) || {}).length} 件 / 車両 ${Object.keys((vehicleData && vehicleData.vehicles) || {}).length} 件`,
            current: 3,
            total: 4
        });

        applyMachinePayload_(machineData, vehicleData);
        try {
            localStorage.setItem(MACHINE_ALL_CACHE_KEY, JSON.stringify({ machineData, vehicleData }));
        } catch (eSave2) {}
        
        // 4/4 機械・車両マーカー描画
        if (load) load.update({ label: '地図へ配置中...', detail: `4/4 機械 ${Object.keys(machines).length} 件・車両 ${Object.keys(vehicles).length} 件` });
        if (load) load.update({ label: '機械管理の準備が完了しました', detail: '4/4 地図表示を更新しました', current: 4, total: 4 });
        showToast(usedCache ? "最新に更新しました" : "読み込み完了");
        if (load) load.done();
        openRegistrationFromQuery_();
    } catch (e) {
        console.error("Data load error:", e);
        if (usedCache) {
            showToast("通信エラー（キャッシュで続行）");
            if (load) load.done();
            openRegistrationFromQuery_();
            return;
        }
        if (load) load.fail('機械データの読み込みに失敗しました');
        alert("データの読み込みに失敗しました: " + e.message);
    }
}

function openRegistrationFromQuery_() {
    if (window._machineRegistrationQueryHandled) return;
    const params = new URLSearchParams(window.location.search);
    const targetId = String(params.get('id') || params.get('editMachine') || '').trim();
    if (targetId) {
        const rawVehId = targetId.replace(/^veh:/, '');
        if ((targetId.indexOf('veh:') === 0 || (vehicles && vehicles[rawVehId])) && vehicles && vehicles[rawVehId]) {
            window._machineRegistrationQueryHandled = true;
            setTimeout(() => {
                currentVehicleId = rawVehId;
                openVehicleRegisterModal(rawVehId);
            }, 100);
            return;
        }
        if (machines && machines[targetId]) {
            window._machineRegistrationQueryHandled = true;
            setTimeout(() => {
                currentMachineId = targetId;
                openMachineRegisterModal(targetId);
            }, 100);
            return;
        }
    }
    const registerType = params.get('register');
    if (registerType !== 'machine' && registerType !== 'vehicle') return;
    window._machineRegistrationQueryHandled = true;
    setTimeout(() => {
        if (registerType === 'vehicle') openVehicleRegisterModal();
        else openMachineRegisterModal();
    }, 100);
}

// ======================
// 圃場ポリゴン描画（閲覧のみ）
// ======================
function updateFieldLabelMarkersVisibility_() {
    if (!map) return;
    const visible = map.getZoom() >= 15;
    fieldLabelMarkers.forEach(m => {
        if (m) m.setVisible(visible);
    });
}

function renderFieldPolygons(polygons) {
    fieldPolygons.forEach(p => p.setMap(null));
    fieldPolygons = [];
    fieldLabelMarkers.forEach(m => m.setMap(null));
    fieldLabelMarkers = [];
    
    let bounds = new google.maps.LatLngBounds();
    let hasPoint = false;
    
    polygons.forEach(p => {
        if (!p.coords || p.coords.length < 3) return;
        let coords;
        try {
            coords = (typeof p.coords === 'string') ? JSON.parse(p.coords) : p.coords;
        } catch(e) { return; }
        if (!Array.isArray(coords) || coords.length < 3) return;
        
        const poly = new google.maps.Polygon({
            paths: coords,
            map: map,
            fillColor: '#4CAF50',
            fillOpacity: 0.15,
            strokeColor: '#4CAF50',
            strokeOpacity: 0.6,
            strokeWeight: 2,
            clickable: false
        });
        fieldPolygons.push(poly);
        const fBounds = new google.maps.LatLngBounds();
        coords.forEach(c => {
            bounds.extend(c);
            fBounds.extend(c);
            hasPoint = true;
        });
        const labelText = (typeof window.formatMapFieldLabelWithArea_ === 'function')
            ? window.formatMapFieldLabelWithArea_(p.name, p.area, coords)
            : (p.name || '');
        fieldLabelMarkers.push(new google.maps.Marker({
            position: fBounds.getCenter(),
            map: map,
            visible: map ? map.getZoom() >= 15 : true,
            clickable: false,
            icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 },
            label: { text: labelText, color: '#fff', fontSize: '12px', fontWeight: 'bold', className: 'polygon-label' },
            zIndex: 1
        }));
    });
    
    if (hasPoint) {
        map.fitBounds(bounds);
        google.maps.event.addListenerOnce(map, 'idle', updateFieldLabelMarkersVisibility_);
    }
    updateFieldLabelMarkersVisibility_();
}

// ======================
// 機械ピン描画
// ======================
function renderMachineMarkers() {
    for (let id in machineMarkers) {
        machineMarkers[id].setMap(null);
    }
    machineMarkers = {};

    for (let id in machines) {
        let m = machines[id];
        if (m.lat && m.lng) {
            let color = (m.status === "修理中") ? "red" : "blue";
            let marker = new google.maps.Marker({
                position: { lat: parseFloat(m.lat), lng: parseFloat(m.lng) },
                map: map,
                title: (window.MachineTaxonomy && MachineTaxonomy.getDisplayName)
                    ? MachineTaxonomy.getDisplayName(m)
                    : m.name,
                icon: {
                    path: google.maps.SymbolPath.CIRCLE,
                    fillColor: color,
                    fillOpacity: 1,
                    strokeColor: 'white',
                    strokeWeight: 2,
                    scale: 10
                }
            });
            marker.addListener('click', () => {
                currentMachineId = id;
                openMachineSettingsModal();
                selectMachineFromList(id);
            });
            machineMarkers[id] = marker;
        }
    }
}

// ======================
// 移動車両ピン描画
// ======================
function renderVehicleMarkers() {
    for (let id in vehicleMarkers) {
        vehicleMarkers[id].setMap(null);
    }
    vehicleMarkers = {};

    for (let id in vehicles) {
        let v = vehicles[id];
        if (v.lat && v.lng) {
            let color = (v.status === "修理中") ? "#d32f2f" : "#FF9800";
            let marker = new google.maps.Marker({
                position: { lat: parseFloat(v.lat), lng: parseFloat(v.lng) },
                map: map,
                title: '🛻 ' + ((window.MachineTaxonomy && MachineTaxonomy.getDisplayName)
                    ? MachineTaxonomy.getDisplayName(Object.assign({}, v, { isVehicle: true }))
                    : (v.plateNumber || '移動車両')),
                icon: {
                    path: google.maps.SymbolPath.CIRCLE,
                    fillColor: color,
                    fillOpacity: 1,
                    strokeColor: 'white',
                    strokeWeight: 2,
                    scale: 12
                }
            });
            marker.addListener('click', () => {
                currentVehicleId = id;
                openVehicleSettingsModal();
                document.getElementById('settingVehicleSelect').value = id;
                loadVehicleSettings();
            });
            vehicleMarkers[id] = marker;
        }
    }
}

// ======================
// モーダル操作系共通
// ======================
function showToast(msg) {
    let t = document.getElementById("toast");
    t.innerText = msg;
    t.className = "show";
    setTimeout(() => { t.className = t.className.replace("show", ""); }, 3000);
}

function closeModal(id) {
    let el = document.getElementById(id);
    if(el) el.style.display = "none";
}

function removeDynamicModal(id) {
    let el = document.getElementById(id);
    if(el) el.remove();
}

/** 動的モーダルの外枠HTML（下から出るボトムシート） */
function buildDynamicOverlay(id, innerHtml) {
    return `<div id="${id}" class="modal-overlay" style="display:flex;" onclick="if(event.target===this) removeDynamicModal('${id}')">
      <div class="modal-content" onclick="event.stopPropagation()">
        ${innerHtml}
      </div>
    </div>`;
}

// ======================
// バッジ選択UI
// ======================
function openBadgeSelect(actionType) {
    pendingBadgeAction = actionType;
    let title = '';
    let filterFuel = false;
    
    if (actionType === 'maintenance') {
        title = '🛠 整備登録 - 機械を選択';
    } else if (actionType === 'fuel') {
        title = '⛽ 給油登録 - 機械を選択';
        filterFuel = true;
    } else if (actionType === 'location') {
        title = '📍 置き場所登録 - 対象を選択';
    }
    
    document.getElementById('badgeModalTitle').innerText = title;
    
    // グループ→機械カテゴリで分類
    let grouped = {};
    for (let id in machines) {
        let m = machines[id];
        if (filterFuel && (m.fuel || m.fuelType) !== '軽油') continue;
        
        let grp = m.group || '未分類';
        let typ = m.type || '未分類';
        if (!grouped[grp]) grouped[grp] = {};
        if (!grouped[grp][typ]) grouped[grp][typ] = [];
        grouped[grp][typ].push({
            id,
            name: (window.MachineTaxonomy && MachineTaxonomy.getDisplayName)
                ? MachineTaxonomy.getDisplayName(m)
                : m.name,
            status: m.status
        });
    }
    
    let html = '';
    let groupKeys = Object.keys(grouped);
    
    if (groupKeys.length === 0 && !(actionType === 'location' && Object.keys(vehicles).length > 0)) {
        html = '<p style="text-align:center; color:#888; padding:20px;">対象の機械がありません。</p>';
        if (filterFuel) {
            html += '<p style="text-align:center; font-size:12px; color:#aaa;">（燃料が「軽油」の機械のみ表示されます）</p>';
        }
    } else {
        groupKeys.forEach(grp => {
            html += `<div class="badge-group-title">━━ ${grp} ━━</div>`;
            let types = grouped[grp];
            Object.keys(types).forEach(typ => {
                html += `<div class="badge-type-title">${typ}</div>`;
                html += '<div class="badge-grid">';
                types[typ].forEach(m => {
                    let statusIcon = m.status === '修理中' ? '🔴' : '🟢';
                    html += `<div class="badge-item" onclick="onBadgeSelected('${m.id}', 'machine')">${statusIcon} ${m.name}</div>`;
                });
                html += '</div>';
            });
        });
    }

    if (actionType === 'location') {
        const vehicleIds = Object.keys(vehicles);
        html += `<div class="badge-group-title">━━ 移動車両（軽トラ） ━━</div>`;
        if (vehicleIds.length === 0) {
            html += '<p style="text-align:center; color:#888; padding:10px;">登録済みの移動車両がありません。</p>';
        } else {
            html += '<div class="badge-grid">';
            vehicleIds.forEach(id => {
                const v = vehicles[id];
                const statusIcon = v.status === '修理中' ? '🔴' : '🟢';
                const vLabel = (window.MachineTaxonomy && MachineTaxonomy.getDisplayName)
                    ? MachineTaxonomy.getDisplayName(Object.assign({}, v, { isVehicle: true }))
                    : (v.plateNumber || id);
                html += `<div class="badge-item" onclick="onBadgeSelected('${id}', 'vehicle')">${statusIcon} 🛻 ${vLabel}</div>`;
            });
            html += '</div>';
        }
    }
    
    document.getElementById('badgeContainer').innerHTML = html;
    document.getElementById('modalBadgeSelect').style.display = 'flex';
}

function onBadgeSelected(targetId, kind) {
    closeModal('modalBadgeSelect');
    const targetKind = kind || 'machine';

    if (targetKind === 'vehicle') {
        currentVehicleId = targetId;
        if (pendingBadgeAction === 'location') {
            startVehicleLocationPick();
        }
        return;
    }

    currentMachineId = targetId;
    if (pendingBadgeAction === 'maintenance') {
        openMaintenanceRegisterModal();
    } else if (pendingBadgeAction === 'fuel') {
        openFuelRegisterModal();
    } else if (pendingBadgeAction === 'location') {
        startLocationPick();
    }
}

// ======================
// 機械登録
// ======================
/** 指定された機械カテゴリ内の登録台数 + 1 の機械番号を算出 */
function getNextMachineNumberForType(targetType, excludeId = null) {
    if (!targetType) return '1';
    const list = Object.values(machines || {});
    const count = list.filter(m => {
        if (!m) return false;
        if (excludeId && String(m.id) === String(excludeId)) return false;
        const t = String(m.type || m.category || '').trim();
        return t === String(targetType).trim();
    }).length;
    return String(count + 1);
}

/** 機械カテゴリに応じて機械番号を自動入力 */
function autoSetNextMachineNumber(force = false) {
    const typeSel = document.getElementById('regMachineType');
    const numInput = document.getElementById('regMachineNumber');
    const editIdEl = document.getElementById('regMachineEditId');
    if (!typeSel || !numInput) return;
    
    const selectedType = typeSel.value || '';
    const editingId = editIdEl ? editIdEl.value : '';
    
    if (force || !editingId || !numInput.value.trim()) {
        numInput.value = getNextMachineNumberForType(selectedType, editingId);
    }
}

function getMachineSignsForLocation_(locationFilter, selectedId) {
    const locFilter = String(locationFilter || '').trim();
    let signs = (pdlSigns || []).slice();
    if (locFilter) {
        signs = signs.filter(s => String(s.location || '').trim() === locFilter);
    }
    if (selectedId && !(signs || []).some(s => String(s.id) === String(selectedId))) {
        const all = (pdlSigns || []).find(s => String(s.id) === String(selectedId));
        if (all) signs = [all, ...signs];
    }
    return signs.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ja'));
}

function refreshMachineRegSignOptions(keepSelectedId) {
    const locSel = document.getElementById('regLocation');
    const signSel = document.getElementById('regSign');
    const hint = document.getElementById('regSignHint');
    const setup = document.getElementById('regSignSetupBtns');
    if (!signSel) return;
    const loc = locSel ? String(locSel.value || '').trim() : '';
    let keepId = keepSelectedId != null ? String(keepSelectedId || '').trim() : String(signSel.value || '').trim();
    if (keepId && loc) {
        const cur = (pdlSigns || []).find(s => String(s.id) === keepId);
        if (cur && String(cur.location || '').trim() && String(cur.location || '').trim() !== loc) keepId = '';
    }
    const signs = getMachineSignsForLocation_(loc, keepId);
    const matched = loc ? signs.filter(s => String(s.location || '').trim() === loc) : [];
    let html = '<option value="">-- 選択（農機管理機能付き） --</option>';
    if (!loc) {
        html += '<option value="" disabled>※先に拠点を選択してください</option>';
        if (keepId) {
            const s = (pdlSigns || []).find(x => String(x.id) === keepId);
            if (s) html += `<option value="${String(s.id).replace(/"/g, '&quot;')}" selected>${s.name || s.id}</option>`;
        }
    } else if (!matched.length) {
        html += `<option value="" disabled>※拠点「${loc.replace(/</g, '')}」に紐づく看板がありません</option>`;
        if (keepId) {
            const s = signs.find(x => String(x.id) === keepId);
            if (s) html += `<option value="${String(s.id).replace(/"/g, '&quot;')}" selected>${s.name || s.id}（他拠点・現在の設定）</option>`;
        }
    } else {
        signs.forEach(s => {
            const sel = String(s.id) === keepId ? 'selected' : '';
            const locMark = s.location ? `［${s.location}］` : '';
            html += `<option value="${String(s.id).replace(/"/g, '&quot;')}" ${sel}>${locMark}${s.name || s.id}</option>`;
        });
    }
    signSel.innerHTML = html;
    if (hint) {
        hint.textContent = !loc
            ? '拠点を選ぶと、その拠点の看板だけが表示されます'
            : (matched.length
                ? `拠点「${loc}」の看板（車両・機械管理／農機管理）から選べます`
                : `拠点「${loc}」に紐づく看板がありません。管理者画面で拠点付きの看板を登録してください`);
    }
    if (setup) {
        if (loc && !matched.length) {
            setup.style.display = 'flex';
            setup.innerHTML = `<button type="button" onclick="openAdminSignSetupFromMachine_()" style="flex:1; background:#E3F2FD; color:#1565C0; border:1px solid #1565C0; border-radius:6px; padding:8px 10px; font-size:12px; font-weight:bold; cursor:pointer;">📍 管理者画面で看板登録</button>`;
        } else {
            setup.style.display = 'none';
            setup.innerHTML = '';
        }
    }
}

function openAdminSignSetupFromMachine_() {
    const loc = String((document.getElementById('regLocation') || {}).value || '').trim();
    try {
        sessionStorage.setItem('passionMapPendingSignLocation', loc);
    } catch (e) {}
    window.location.href = 'admin.html';
}

function openMachineRegisterModal(editId) {
    machineGroups = (window.MachineTaxonomy && MachineTaxonomy.migrateGroupList)
        ? MachineTaxonomy.migrateGroupList(machineGroups)
        : machineGroups;
    updateSelectOptions('regMachineGroup', machineGroups);
    updateSelectOptions('regMachineType', machineTypes);
    updateHitchSelectOptions('regHitch');
    
    // 機械カテゴリ変更時の自動ナンバリングイベント
    const typeSel = document.getElementById('regMachineType');
    if (typeSel) {
        typeSel.onchange = function() {
            autoSetNextMachineNumber(true);
            refreshMachineModalLinkPicker_();
        };
    }
    
    // 拠点プルダウン設定
    let locSel = document.getElementById('regLocation');
    if (locSel) {
        locSel.innerHTML = '<option value="">-- 選択 --</option>' + 
            pdlLocations.map(l => `<option value="${l}">${l}</option>`).join('');
    }

    const editingId = editId || '';
    const editIdEl = document.getElementById('regMachineEditId');
    if (editIdEl) editIdEl.value = editingId;
    const title = document.getElementById('macModalTitle');
    const existing = editingId && machines[editingId] ? machines[editingId] : null;

    pendingMachinePhotoBase64 = '';
    const photoInput = document.getElementById('regPhoto');
    if (photoInput) {
        photoInput.value = '';
        photoInput.onchange = function () {
            previewMachinePhoto(this);
        };
    }

    if (existing) {
        if (title) title.textContent = '✏️ 機械を編集';
        document.getElementById('regMachineNumber').value = existing.machineNumber || existing.serialNo || '';
        document.getElementById('regMachineGroup').value = existing.group || '';
        document.getElementById('regMachineType').value = existing.type || '';
        document.getElementById('regLocation').value = existing.location || '';
        const regSignEl = document.getElementById('regSign');
        if (regSignEl) regSignEl.value = existing.signId || existing.currentLocId || '';
        const workCats = String(existing.workCategory || '').split(/[,、]/).map(s => s.trim()).filter(Boolean);
        renderRegWorkCategoryRows(workCats.length ? workCats : ['']);
        document.getElementById('regPurchaseDate').value = formatDateInputValue(existing.purchaseDate);
        document.getElementById('regModel').value = existing.model || existing.modelType || '';
        document.getElementById('regFuel').value = existing.fuel || existing.fuelType || '';
        const regMakerEl = document.getElementById('regMaker');
        if (regMakerEl && window.MachineTaxonomy && typeof MachineTaxonomy.renderMachineMakerOptionsHtml === 'function') {
            regMakerEl.innerHTML = MachineTaxonomy.renderMachineMakerOptionsHtml(existing.maker || '', window.pdlMachineMakers);
        }
        setHitchSelectValue('regHitch', existing.hitch || '');
        const initLinked = (window.MachineTaxonomy && typeof MachineTaxonomy.getExplicitLinkedIds === 'function')
            ? MachineTaxonomy.getExplicitLinkedIds(existing, machines)
            : [];
        refreshMachineModalLinkPicker_(initLinked);
        const photoUrl = getDriveDirectImageUrl(existing.photo);
        document.getElementById('photoPreview').innerHTML = photoUrl
            ? `<img src="${photoUrl}" style="max-width:100%; max-height:140px; border-radius:4px;">`
            : '';
    } else {
        if (title) title.textContent = '⚙️ 機械登録';
        document.getElementById('regLocation').value = '';
        const regSignEl = document.getElementById('regSign');
        if (regSignEl) regSignEl.value = '';
        renderRegWorkCategoryRows(['']);
        document.getElementById('regPurchaseDate').value = '';
        document.getElementById('regModel').value = '';
        document.getElementById('regFuel').value = '';
        const regMakerEl = document.getElementById('regMaker');
        if (regMakerEl && window.MachineTaxonomy && typeof MachineTaxonomy.renderMachineMakerOptionsHtml === 'function') {
            regMakerEl.innerHTML = MachineTaxonomy.renderMachineMakerOptionsHtml('', window.pdlMachineMakers);
        }
        setHitchSelectValue('regHitch', '');
        document.getElementById('photoPreview').innerHTML = '';
        // 新規登録時は選択された機械カテゴリの（既存台数 + 1）を自動補完
        autoSetNextMachineNumber(true);
        refreshMachineModalLinkPicker_([]);
    }
    
    document.getElementById('modalMachineRegister').style.display = "flex";
}

function refreshMachineModalLinkPicker_(initialIds) {
    const typeEl = document.getElementById('regMachineType');
    const makerWrapEl = document.getElementById('regMakerWrap');
    const makerEl = document.getElementById('regMaker');
    const hitchEl = document.getElementById('regHitch');
    if (window.MachineTaxonomy && typeof MachineTaxonomy.syncTractorMakerAndHitchUi === 'function') {
        MachineTaxonomy.syncTractorMakerAndHitchUi({
            typeEl: typeEl,
            makerWrapEl: makerWrapEl,
            makerEl: makerEl,
            hitchEl: hitchEl,
            hitchList: getHitchTypeList()
        });
    }
    const wrap = document.getElementById('regMachineLinkWrap');
    if (!wrap || !window.MachineTaxonomy || typeof MachineTaxonomy.renderLinkPickerHtml !== 'function') return;
    const editEl = document.getElementById('regMachineEditId');
    const selectedIds = (initialIds !== undefined)
        ? initialIds
        : MachineTaxonomy.collectLinkPickerIds(wrap, 'reg-mac-link-chk');
    wrap.innerHTML = MachineTaxonomy.renderLinkPickerHtml({
        containerId: 'regMachineLinkWrap',
        checkboxClass: 'reg-mac-link-chk',
        type: typeEl ? typeEl.value : '',
        maker: makerEl ? makerEl.value : '',
        hitch: hitchEl ? hitchEl.value : '',
        selfId: editEl ? editEl.value : '',
        selectedIds: selectedIds,
        allMachines: machines,
        hitchSelectId: 'regHitch',
        onChangeFnName: 'refreshMachineModalLinkPicker_',
        onChangeExpr: 'refreshMachineModalLinkPicker_()'
    });
}

/** ヒッチ規格プルダウン。マスタ未登録でも既存機械に入っている値は選べるようにする */
function getHitchTypeList() {
    const base = (window.MachineTaxonomy && Array.isArray(MachineTaxonomy.DEFAULT_HITCH_TYPES))
        ? MachineTaxonomy.DEFAULT_HITCH_TYPES
        : [];
    const fromMachines = Object.values(machines || {}).map(m => String((m && m.hitch) || '').trim());
    return Array.from(new Set(base.concat(hitchTypes || []).concat(fromMachines).map(h => String(h || '').trim()).filter(Boolean)));
}

function updateHitchSelectOptions(selectId) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const keep = String(sel.value || '');
    const list = getHitchTypeList();
    if (window.MachineTaxonomy && typeof MachineTaxonomy.renderHitchTypeOptionsHtml === 'function') {
        sel.innerHTML = MachineTaxonomy.renderHitchTypeOptionsHtml(list, keep);
    } else {
        sel.innerHTML = '<option value="">ヒッチなし / 指定なし</option>' + list.map(h =>
            `<option value="${String(h).replace(/"/g, '&quot;')}">${String(h).replace(/</g, '&lt;')}</option>`
        ).join('');
    }
    if (keep && Array.from(sel.options).some(o => o.value === keep)) sel.value = keep;
}

function setHitchSelectValue(selectId, value) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const v = String(value || '').trim();
    if (v && !Array.from(sel.options).some(o => o.value === v)) {
        sel.insertAdjacentHTML('beforeend', `<option value="${v.replace(/"/g, '&quot;')}">${v.replace(/</g, '&lt;')}</option>`);
    }
    sel.value = v;
}

async function removeSelectedHitchType() {
    const sel = document.getElementById('regHitch');
    const val = sel ? String(sel.value || '').trim() : '';
    if (!val) { alert('削除するヒッチ規格を選択してください'); return; }
    if (!confirm(`ヒッチ規格「${val}」を削除しますか？`)) return;
    try {
        const updated = await callGAS('manageMaster', { masterType: 'hitchType', manageAction: 'delete', value: val, userName: (typeof currentUser !== 'undefined' ? currentUser : '') });
        if (Array.isArray(updated)) hitchTypes = updated;
        else hitchTypes = hitchTypes.filter(h => h !== val);
        updateHitchSelectOptions('regHitch');
        sel.value = '';
        refreshMachineModalLinkPicker_();
    } catch (e) {
        alert(e.message || 'ヒッチ規格の削除に失敗しました');
    }
}

function getWorkMasterOptionsHtml(selected) {
    const selectedVal = String(selected || '').trim();
    let html = '<option value="">作業を選択...</option>';
    const seen = {};
    (pdlWorkMaster || []).forEach(w => {
        const name = String((w && w.name) || w || '').trim();
        if (!name || seen[name]) return;
        seen[name] = true;
        html += `<option value="${name.replace(/"/g, '&quot;')}" ${name === selectedVal ? 'selected' : ''}>${name}</option>`;
    });
    if (selectedVal && !seen[selectedVal]) {
        html += `<option value="${selectedVal.replace(/"/g, '&quot;')}" selected>${selectedVal}</option>`;
    }
    return html;
}

function renderRegWorkCategoryRows(values) {
    const box = document.getElementById('regWorkCategoryRows');
    if (!box) return;
    const list = (Array.isArray(values) && values.length) ? values : [''];
    box.innerHTML = list.map((v, i) => `
        <div class="reg-work-cat-row" style="display:flex; gap:6px; align-items:center; margin-bottom:6px;">
            <select class="reg-work-cat-input" style="flex:1; padding:8px; border:1px solid #ccc; border-radius:4px;">${getWorkMasterOptionsHtml(v)}</select>
            <button type="button" onclick="removeRegWorkCategoryRow(${i})" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:8px 10px; font-weight:bold; cursor:pointer;">×</button>
        </div>
    `).join('');
}

function addRegWorkCategoryRow() {
    const box = document.getElementById('regWorkCategoryRows');
    if (!box) return;
    const current = Array.from(box.querySelectorAll('.reg-work-cat-input')).map(el => el.value || '');
    current.push('');
    renderRegWorkCategoryRows(current);
}

function removeRegWorkCategoryRow(index) {
    const box = document.getElementById('regWorkCategoryRows');
    if (!box) return;
    const current = Array.from(box.querySelectorAll('.reg-work-cat-input')).map(el => el.value || '');
    if (current.length <= 1) current[0] = '';
    else current.splice(index, 1);
    renderRegWorkCategoryRows(current);
}

function collectRegWorkCategoryValue() {
    const box = document.getElementById('regWorkCategoryRows');
    if (!box) return '';
    return Array.from(box.querySelectorAll('.reg-work-cat-input'))
        .map(el => (el.value || '').trim())
        .filter(Boolean)
        .join(', ');
}

function updateSelectOptions(elementId, items) {
    let sel = document.getElementById(elementId);
    if(!sel) return;
    sel.innerHTML = items.map(item => `<option value="${item}">${item}</option>`).join('');
}

const ADD_ITEM_PROMPTS = {
    MachineGroup: "新しい機械グループ名を入力してください:",
    MachineType: "新しい機械カテゴリ名を入力してください:",
    MachineMaker: "新しい農機メーカー名を入力してください（例：ニプロ、クボタ、コバシ）:",
    HitchType: "新しいヒッチ規格名を入力してください（例：オートヒッチ Aタイプ、3点リンク 1形）:"
};

function addNewItem(type) {
    let val = prompt(ADD_ITEM_PROMPTS[type] || "新しい項目名を入力してください:");
    if (!val) return;
    val = val.trim();
    if (!val) return;
    if (type === 'MachineGroup') {
        addMachineGroupToMaster(val);
    } else if (type === 'MachineType') {
        addMachineTypeToMaster(val);
    } else if (type === 'MachineMaker') {
        addMachineMakerToMaster(val);
    } else if (type === 'HitchType') {
        addHitchTypeToMaster(val);
    }
}

async function addMachineMakerToMaster(val) {
    const curList = Array.isArray(window.pdlMachineMakers) ? window.pdlMachineMakers.slice() : [];
    if (!curList.includes(val)) {
        curList.push(val);
        window.pdlMachineMakers = curList;
    }
    const sel = document.getElementById('regMaker');
    if (sel && window.MachineTaxonomy && typeof MachineTaxonomy.renderMachineMakerOptionsHtml === 'function') {
        sel.innerHTML = MachineTaxonomy.renderMachineMakerOptionsHtml(val, window.pdlMachineMakers);
        sel.value = val;
    }
    refreshMachineModalLinkPicker_();
    try {
        const updated = await callGAS('manageMaster', { masterType: 'machineMaker', manageAction: 'add', value: val });
        if (Array.isArray(updated) && updated.length) {
            window.pdlMachineMakers = updated;
            if (sel && window.MachineTaxonomy && typeof MachineTaxonomy.renderMachineMakerOptionsHtml === 'function') {
                sel.innerHTML = MachineTaxonomy.renderMachineMakerOptionsHtml(val, window.pdlMachineMakers);
                sel.value = val;
            }
        }
        showToast('メーカーを追加しました');
    } catch (e) {
        alert('メーカーマスタへの保存に失敗したため、この画面のみに追加しました: ' + e.message);
    }
}

async function addHitchTypeToMaster(val) {
    if (getHitchTypeList().includes(val)) {
        setHitchSelectValue('regHitch', val);
        return;
    }
    try {
        const updated = await callGAS('manageMaster', { masterType: 'hitchType', manageAction: 'add', value: val });
        hitchTypes = Array.isArray(updated) && updated.length ? updated : [...hitchTypes, val];
        updateHitchSelectOptions('regHitch');
        setHitchSelectValue('regHitch', val);
        refreshMachineModalLinkPicker_();
        showToast('ヒッチ規格を追加しました');
    } catch (e) {
        if (!hitchTypes.includes(val)) hitchTypes.push(val);
        updateHitchSelectOptions('regHitch');
        setHitchSelectValue('regHitch', val);
        refreshMachineModalLinkPicker_();
        alert('ヒッチ規格マスタへの保存に失敗したため、この画面のみに追加しました: ' + e.message);
    }
}

async function addMachineGroupToMaster(val) {
    if (machineGroups.includes(val)) {
        updateSelectOptions('regMachineGroup', machineGroups);
        document.getElementById('regMachineGroup').value = val;
        return;
    }
    try {
        const updated = await callGAS('manageMaster', { masterType: 'machineGroup', manageAction: 'add', value: val });
        machineGroups = Array.isArray(updated) && updated.length ? updated : [...machineGroups, val];
        updateSelectOptions('regMachineGroup', machineGroups);
        document.getElementById('regMachineGroup').value = val;
        showToast('機械グループを追加しました');
    } catch (e) {
        if (!machineGroups.includes(val)) machineGroups.push(val);
        updateSelectOptions('regMachineGroup', machineGroups);
        document.getElementById('regMachineGroup').value = val;
        alert('機械グループマスタへの保存に失敗したため、この画面のみに追加しました: ' + e.message);
    }
}

async function renameSelectedMachineGroup() {
    const sel = document.getElementById('regMachineGroup');
    if (!sel || !sel.value) { alert('編集するグループを選択してください'); return; }
    const oldName = sel.value;
    const next = prompt(`グループ名を編集してください:`, oldName);
    if (next == null) return;
    const newName = next.trim();
    if (!newName) { alert('グループ名を入力してください'); return; }
    if (newName === oldName) return;
    if (machineGroups.includes(newName)) { alert('同じグループ名が既にあります'); return; }
    try {
        const updated = await callGAS('manageMaster', {
            masterType: 'machineGroup',
            manageAction: 'edit',
            value: { originalName: oldName, newData: { name: newName } }
        });
        machineGroups = Array.isArray(updated) && updated.length ? updated : machineGroups.map(c => c === oldName ? newName : c);
        for (let id in machines) {
            if (machines[id].group === oldName) machines[id].group = newName;
        }
        updateSelectOptions('regMachineGroup', machineGroups);
        document.getElementById('regMachineGroup').value = newName;
        showToast('機械グループ名を更新しました');
    } catch (e) {
        alert('編集に失敗しました: ' + e.message);
    }
}

async function removeSelectedMachineGroup() {
    const sel = document.getElementById('regMachineGroup');
    if (!sel || !sel.value) { alert('削除するグループを選択してください'); return; }
    const val = sel.value;
    if (!confirm(`機械グループ「${val}」をマスタから削除しますか？\n※既に登録済みの機械のグループ値自体は残ります。`)) return;
    try {
        const updated = await callGAS('manageMaster', { masterType: 'machineGroup', manageAction: 'delete', value: val });
        machineGroups = Array.isArray(updated) ? updated : machineGroups.filter(t => t !== val);
        updateSelectOptions('regMachineGroup', machineGroups);
        showToast('機械グループを削除しました');
    } catch (e) {
        alert('削除に失敗しました: ' + e.message);
    }
}

async function addMachineTypeToMaster(val) {
    if (machineTypes.includes(val)) {
        updateSelectOptions('regMachineType', machineTypes);
        document.getElementById('regMachineType').value = val;
        return;
    }
    try {
        const updated = await callGAS('manageMaster', { masterType: 'machineType', manageAction: 'add', value: val });
        machineTypes = Array.isArray(updated) && updated.length ? updated : [...machineTypes, val];
        machineCategories = machineTypes;
        updateSelectOptions('regMachineType', machineTypes);
        document.getElementById('regMachineType').value = val;
        showToast('機械カテゴリを追加しました');
    } catch (e) {
        // オフライン時などはローカルのみ追加
        if (!machineTypes.includes(val)) machineTypes.push(val);
        updateSelectOptions('regMachineType', machineTypes);
        document.getElementById('regMachineType').value = val;
        alert('機械カテゴリマスタへの保存に失敗したため、この画面のみに追加しました: ' + e.message);
    }
}

async function removeSelectedMachineType() {
    const sel = document.getElementById('regMachineType');
    if (!sel || !sel.value) { alert('削除する機械カテゴリを選択してください'); return; }
    const val = sel.value;
    if (!confirm(`機械カテゴリ「${val}」をマスタから削除しますか？`)) return;
    try {
        const updated = await callGAS('manageMaster', { masterType: 'machineType', manageAction: 'delete', value: val });
        machineTypes = Array.isArray(updated) ? updated : machineTypes.filter(t => t !== val);
        machineCategories = machineTypes;
        updateSelectOptions('regMachineType', machineTypes);
        showToast('機械カテゴリを削除しました');
    } catch (e) {
        alert('削除に失敗しました: ' + e.message);
    }
}

async function saveMachineRegistration() {
    const editId = (document.getElementById('regMachineEditId') || {}).value || '';
    const existing = editId && machines[editId] ? machines[editId] : null;
    // 定位置看板UIは撤去。既存値は維持し、新規は空で保存
    const signId = existing ? String(existing.signId || '') : '';
    const signName = existing ? String(existing.signName || '') : '';
    const typeName = document.getElementById('regMachineType').value;
    const machineNumber = document.getElementById('regMachineNumber').value.trim();
    const model = document.getElementById('regModel').value.trim();
    let displayName = '';
    if (window.MachineTaxonomy) {
        displayName = MachineTaxonomy.buildDisplayName('machine', typeName, machineNumber, model, '');
    } else {
        const numLabel = machineNumber
          ? String(machineNumber).replace(/^no\.?/i, '')
          : '';
        displayName = [typeName, model, numLabel]
          .map(x => String(x || '').trim()).filter(Boolean).join(' ');
    }
    let group = document.getElementById('regMachineGroup').value;
    if (window.MachineTaxonomy) group = MachineTaxonomy.normalizeMainCategory('machine', group);
    const targetMachineIds = (window.MachineTaxonomy && typeof MachineTaxonomy.collectLinkPickerIds === 'function')
        ? MachineTaxonomy.collectLinkPickerIds('regMachineLinkWrap', 'reg-mac-link-chk')
        : '';
    const prevLinkedIds = (existing && window.MachineTaxonomy && typeof MachineTaxonomy.getExplicitLinkedIds === 'function')
        ? MachineTaxonomy.getExplicitLinkedIds(existing, machines)
        : [];
    let m = {
        id: existing ? existing.id : undefined,
        name: displayName,
        machineNumber: machineNumber,
        group: group,
        mainCategory: group,
        location: document.getElementById('regLocation').value,
        purchaseDate: document.getElementById('regPurchaseDate').value,
        model: model,
        type: typeName,
        fuel: document.getElementById('regFuel').value,
        maker: String((document.getElementById('regMaker') || {}).value || '').trim(),
        hitch: (document.getElementById('regHitch') || {}).value || '',
        targetMachineIds: targetMachineIds,
        workCategory: collectRegWorkCategoryValue(),
        signId: signId,
        signName: signName,
        currentLocId: existing ? (existing.currentLocId || '') : '',
        currentLocName: existing ? (existing.currentLocName || '') : '',
        status: existing ? (existing.status || '使用可能') : '使用可能',
        lat: existing ? (existing.lat || null) : null,
        lng: existing ? (existing.lng || null) : null,
        maintenanceSettings: existing ? (existing.maintenanceSettings || []) : [],
        photo: existing ? (existing.photo || '') : '',
        photoBase64: pendingMachinePhotoBase64 || "",
        photoFilename: (displayName || typeName || 'machine').replace(/\s+/g, '_') + '.jpg'
    };

    if (!m.name && !m.type) { alert("③機械名（機種）、④番号、⑤型式のいずれかを入力してください"); return; }
    if (!m.name) m.name = m.type;
    
    showToast("保存中...");
    try {
        const res = await callGAS('machine_saveMachine', m);
        const saved = (res && res.machine) ? res.machine : m;
        if (saved.id) {
            machines[saved.id] = Object.assign({}, existing || {}, saved);
            if (window.MachineTaxonomy && typeof MachineTaxonomy.syncBidirectionalLinksInList === 'function') {
                MachineTaxonomy.syncBidirectionalLinksInList(machines, saved.id, targetMachineIds, prevLinkedIds);
            }
        }
        pendingMachinePhotoBase64 = "";
        persistMachineAllCache_();
        closeModal('modalMachineRegister');
        showToast(existing ? "機械を更新しました" : "機械を登録しました");
        if (saved.id) currentMachineId = saved.id;
        renderMachineList();
        loadMachineSettings();
        renderMachineMarkers();
    } catch(e) {
        alert("保存に失敗しました: " + e.message);
    }
}

// ======================
// 移動車両（軽トラ）登録
// ======================
function resizeVehicleImg(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = e => {
            const img = new Image();
            img.onload = () => {
                const cvs = document.createElement('canvas');
                let w = img.width, h = img.height, max = 1200;
                if (w > h && w > max) { h *= max / w; w = max; }
                else if (h > max) { w *= max / h; h = max; }
                cvs.width = w; cvs.height = h;
                cvs.getContext('2d').drawImage(img, 0, 0, w, h);
                resolve(cvs.toDataURL('image/jpeg', 0.8));
            };
            img.onerror = () => reject(new Error("画像の読み込みに失敗しました"));
            img.src = e.target.result;
        };
        r.onerror = () => reject(new Error("ファイルの読み込みに失敗しました"));
        r.readAsDataURL(file);
    });
}

async function previewVehiclePhoto(input) {
    pendingVehiclePhotoBase64 = "";
    const preview = document.getElementById('vehPhotoPreview');
    if (!preview) return;
    preview.innerHTML = '';
    if (!input.files || !input.files[0]) return;
    try {
        pendingVehiclePhotoBase64 = await resizeVehicleImg(input.files[0]);
        preview.innerHTML = `<img src="${pendingVehiclePhotoBase64}" style="max-width:100%; max-height:140px; border-radius:4px;">`;
    } catch (e) {
        alert(e.message);
    }
}

function updateVehicleTypeOptions() {
    updateSelectOptions('vehType', vehicleTypes);
}

function addVehicleTypeFromForm() {
    const val = prompt('新しい車種を入力してください（例：ステップワゴン、キャリー）');
    if (!val) return;
    const name = val.trim();
    if (!name) return;
    if (!vehicleTypes.includes(name)) vehicleTypes.push(name);
    updateVehicleTypeOptions();
    const sel = document.getElementById('vehType');
    if (sel) sel.value = name;
}

function openVehicleRegisterModal(editId) {
    pendingVehiclePhotoBase64 = "";
    updateVehicleTypeOptions();
    const editingId = editId || '';
    document.getElementById('vehEditId').value = editingId;
    document.getElementById('vehPhoto').value = '';

    const title = document.getElementById('vehModalTitle');
    if (editingId && vehicles[editingId]) {
        const v = vehicles[editingId];
        if (title) title.textContent = '✏️ 車両を編集';
        document.getElementById('vehPlateNumber').value = v.plateNumber || '';
        document.getElementById('vehMainCategory').value = (window.MachineTaxonomy && MachineTaxonomy.normalizeMainCategory)
            ? MachineTaxonomy.normalizeMainCategory('vehicle', v.mainCategory || v.group || v.driveType)
            : (v.mainCategory || v.driveType || '自動車');
        document.getElementById('vehType').value = v.vehicleType || v.type || '';
        document.getElementById('vehNumber').value = v.vehicleNumber || v.machineNumber || '';
        document.getElementById('vehModel').value = v.model || '';
        document.getElementById('vehMileage').value = (v.mileage === 0 || v.mileage) ? v.mileage : '';
        document.getElementById('vehDriveType').value = v.driveType || '';
        document.getElementById('vehRegistrationDate').value = formatDateInputValue(v.registrationDate);
        const preview = document.getElementById('vehPhotoPreview');
        preview.innerHTML = v.photo
            ? `<img src="${v.photo}" style="max-width:100%; max-height:140px; border-radius:4px;">`
            : '';
    } else {
        if (title) title.textContent = '🛻 車両登録（B：車両）';
        document.getElementById('vehPlateNumber').value = '';
        document.getElementById('vehMainCategory').value = '自動車';
        document.getElementById('vehType').value = vehicleTypes[0] || '';
        document.getElementById('vehNumber').value = '';
        document.getElementById('vehModel').value = '';
        document.getElementById('vehMileage').value = '';
        document.getElementById('vehDriveType').value = '';
        document.getElementById('vehRegistrationDate').value = new Date().toISOString().slice(0, 10);
        document.getElementById('vehPhotoPreview').innerHTML = '';
    }
    document.getElementById('modalVehicleRegister').style.display = "flex";
}

function formatDateInputValue(val) {
    if (!val) return '';
    if (typeof val === 'string') {
        if (/^\d{4}-\d{2}-\d{2}/.test(val)) return val.slice(0, 10);
        const d = new Date(val);
        if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
        return '';
    }
    try {
        const d = new Date(val);
        if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    } catch (e) {}
    return '';
}

async function saveVehicleRegistration() {
    const plateNumber = (document.getElementById('vehPlateNumber').value || '').trim();
    if (!plateNumber) { alert("ナンバーを入力してください"); return; }

    const editId = document.getElementById('vehEditId').value;
    const existing = editId && vehicles[editId] ? vehicles[editId] : null;
    const mileageRaw = document.getElementById('vehMileage').value;
    const mainCategory = document.getElementById('vehMainCategory').value;
    const vehicleType = document.getElementById('vehType').value;
    const vehicleNumber = (document.getElementById('vehNumber').value || '').trim();
    const model = (document.getElementById('vehModel').value || '').trim();
    const driveType = mainCategory === '作業機' ? '作業車両' : '移動車両';
    const v = {
        id: existing ? existing.id : ("v_" + new Date().getTime()),
        plateNumber: plateNumber,
        mainCategory: mainCategory,
        group: mainCategory,
        vehicleType: vehicleType,
        type: vehicleType,
        vehicleNumber: vehicleNumber,
        machineNumber: vehicleNumber,
        model: model,
        mileage: mileageRaw === '' ? '' : Number(mileageRaw),
        driveType: driveType,
        registrationDate: document.getElementById('vehRegistrationDate').value,
        photoBase64: pendingVehiclePhotoBase64 || '',
        photoFilename: plateNumber.replace(/\s+/g, '_') + '.jpg',
        photo: existing ? (existing.photo || '') : '',
        status: existing ? (existing.status || '使用可能') : '使用可能',
        lat: existing ? (existing.lat || '') : '',
        lng: existing ? (existing.lng || '') : '',
        location: existing ? (existing.location || '') : '',
        signName: existing ? (existing.signName || '') : '',
        signId: existing ? (existing.signId || '') : '',
        currentLocName: existing ? (existing.currentLocName || '') : '',
        currentLocId: existing ? (existing.currentLocId || '') : '',
        symptoms: existing ? (existing.symptoms || '') : '',
        parts: existing ? (existing.parts || '') : '',
        maintenanceContents: existing ? (existing.maintenanceContents || '') : ''
    };

    showToast("保存中...");
    try {
        const result = await callGAS('vehicle_saveVehicle', v);
        vehicles[v.id] = {
            ...(existing || {}),
            ...v,
            photo: (result && result.photo) || v.photo || ''
        };
        pendingVehiclePhotoBase64 = "";
        persistMachineAllCache_();
        closeModal('modalVehicleRegister');
        renderVehicleMarkers();
        updateVehicleSettingsDropdown();
        renderVehicleList();
        showToast(existing ? "移動車両を更新しました" : "移動車両を登録しました");
        if (document.getElementById('modalVehicleSettings').style.display === 'flex') {
            document.getElementById('settingVehicleSelect').value = v.id;
            loadVehicleSettings();
        }
    } catch (e) {
        alert("保存に失敗しました: " + e.message);
    }
}

// ======================
// 移動車両一覧・設定
// ======================
function openVehicleSettingsModal() {
    updateVehicleSettingsDropdown();
    renderVehicleList();
    document.getElementById('vehicleActionPanel').style.display = "none";
    document.getElementById('modalVehicleSettings').style.display = "flex";
}

function getVehicleDisplayName(v) {
    if (!v) return '';
    if (window.MachineTaxonomy && MachineTaxonomy.getDisplayName) {
        return MachineTaxonomy.getDisplayName(Object.assign({}, v, { isVehicle: true }));
    }
    const type = String(v.vehicleType || v.type || '').trim();
    const plate = String(v.plateNumber || '').trim();
    if (type && plate) return type + ' ' + plate;
    return plate || type || '';
}

function updateVehicleSettingsDropdown() {
    let sel = document.getElementById('settingVehicleSelect');
    if (!sel) return;
    let html = '<option value="">-- 車両を選択 --</option>';
    Object.keys(vehicles).sort((a, b) => String(vehicles[a].plateNumber || '').localeCompare(String(vehicles[b].plateNumber || ''), 'ja'))
        .forEach(id => {
            const label = getVehicleDisplayName(vehicles[id]) || id;
            html += `<option value="${id}">${label}</option>`;
        });
    let currentVal = sel.value;
    sel.innerHTML = html;
    if (vehicles[currentVal]) sel.value = currentVal;
}

function renderVehicleList() {
    const panel = document.getElementById('vehicleListPanel');
    if (!panel) return;
    const ids = Object.keys(vehicles);
    if (ids.length === 0) {
        panel.innerHTML = '<p style="text-align:center; color:#888; padding:16px; margin:0;">登録済みの移動車両はありません。</p>';
        return;
    }
    let html = '';
    ids.sort((a, b) => String(vehicles[a].plateNumber || '').localeCompare(String(vehicles[b].plateNumber || ''), 'ja'))
        .forEach(id => {
            const v = vehicles[id];
            const statusIcon = v.status === '修理中' ? '🔴' : '🟢';
            const pin = (v.lat && v.lng) ? '📍' : '・';
            const safeId = String(id).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const photoUrl = getDriveDirectImageUrl(v.photo);
            html += `<div onclick="selectVehicleFromList('${safeId}')" style="display:flex; gap:10px; align-items:center; padding:10px 12px; border-bottom:1px solid #f0f0f0; cursor:pointer;">
                <div style="width:48px; height:48px; border-radius:6px; overflow:hidden; background:#eee; flex-shrink:0; display:flex; align-items:center; justify-content:center;">
                    ${photoUrl ? `<img src="${photoUrl}" style="width:100%; height:100%; object-fit:cover;">` : '🛻'}
                </div>
                <div style="flex:1; min-width:0;">
                    <div style="font-weight:bold; color:#333;">${statusIcon} ${getVehicleDisplayName(v) || '(未設定)'}</div>
                    <div style="font-size:12px; color:#666;">${v.driveType || '-'} / ${v.mileage === '' || v.mileage == null ? '-' : v.mileage + ' km'} ${pin}</div>
                </div>
                <div style="display:flex; flex-direction:column; gap:4px; flex-shrink:0;" onclick="event.stopPropagation();">
                    <button type="button" onclick="editVehicleFromList('${safeId}')" style="background:#fff3e0; color:#e65100; border:1px solid #ffcc80; border-radius:4px; padding:6px 10px; font-size:11px; font-weight:bold; cursor:pointer;">編集</button>
                    <button type="button" onclick="deleteVehicleFromList('${safeId}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:6px 10px; font-size:11px; font-weight:bold; cursor:pointer;">削除</button>
                </div>
            </div>`;
        });
    panel.innerHTML = html;
}

function selectVehicleFromList(id) {
    const sel = document.getElementById('settingVehicleSelect');
    if (sel) sel.value = id;
    loadVehicleSettings();
}

function editVehicleFromList(id) {
    if (!id || !vehicles[id]) return;
    currentVehicleId = id;
    closeModal('modalVehicleSettings');
    openVehicleRegisterModal(id);
}

async function deleteVehicleFromList(id) {
    if (!id || !vehicles[id]) return;
    const label = getVehicleDisplayName(vehicles[id]) || vehicles[id].plateNumber || id;
    if (!confirm(`車両「${label}」を削除しますか？\nこの操作は取り消せません。`)) return;
    showToast("削除中...");
    try {
        await callGAS('vehicle_deleteVehicle', { id: id });
        delete vehicles[id];
        if (vehicleMarkers[id]) {
            vehicleMarkers[id].setMap(null);
            delete vehicleMarkers[id];
        }
        if (String(currentVehicleId) === String(id)) {
            currentVehicleId = null;
            const panel = document.getElementById('vehicleActionPanel');
            if (panel) panel.style.display = 'none';
        }
        persistMachineAllCache_();
        updateVehicleSettingsDropdown();
        renderVehicleList();
        renderVehicleMarkers();
        showToast("車両を削除しました");
    } catch (e) {
        alert("削除に失敗しました: " + e.message);
    }
}

async function deleteSelectedVehicle() {
    if (!currentVehicleId) return;
    await deleteVehicleFromList(currentVehicleId);
}

function loadVehicleSettings() {
    let sel = document.getElementById('settingVehicleSelect');
    currentVehicleId = sel ? sel.value : '';
    let panel = document.getElementById('vehicleActionPanel');
    if (currentVehicleId && vehicles[currentVehicleId]) {
        const v = vehicles[currentVehicleId];
        document.getElementById('selectedVehicleTitle').innerText = getVehicleDisplayName(v) || currentVehicleId;
        const dateStr = formatDateInputValue(v.registrationDate) || '-';
        const photoUrl = getDriveDirectImageUrl(v.photo);
        const photoHtml = photoUrl
            ? `<div style="margin-bottom:8px;"><img src="${photoUrl}" style="max-width:100%; max-height:120px; border-radius:6px;"></div>`
            : '';
        document.getElementById('selectedVehicleDetail').innerHTML =
            photoHtml +
            `走行距離: <b>${v.mileage === '' || v.mileage == null ? '-' : v.mileage + ' km'}</b><br>` +
            `駆動方式: <b>${v.driveType || '-'}</b><br>` +
            `登録日: <b>${dateStr}</b><br>` +
            `稼働状況: <b>${v.status || '使用可能'}</b><br>` +
            `置き場所: <b>${(v.lat && v.lng) ? '設定済み' : '未設定'}</b>`;
        panel.style.display = "block";
    } else {
        panel.style.display = "none";
    }
}

function editSelectedVehicle() {
    if (!currentVehicleId || !vehicles[currentVehicleId]) return;
    closeModal('modalVehicleSettings');
    openVehicleRegisterModal(currentVehicleId);
}

function focusSelectedVehicle() {
    if (!currentVehicleId || !vehicles[currentVehicleId]) return;
    const v = vehicles[currentVehicleId];
    if (!v.lat || !v.lng) {
        alert("置き場所が未設定です。先に置き場所を登録してください。");
        return;
    }
    closeModal('modalVehicleSettings');
    map.setCenter({ lat: parseFloat(v.lat), lng: parseFloat(v.lng) });
    map.setZoom(18);
}

function openVehicleStatusModal() {
    let v = vehicles[currentVehicleId];
    if (!v) return;
    let isUsable = v.status !== "修理中";
    let html = buildDynamicOverlay('modalVehicleStatus', `
        <h3>🔄 稼働状況登録</h3>
        <p>対象: <b>${v.plateNumber || ''}</b></p>
        <div class="form-group">
            <select id="vehicleStatusSelect">
                <option value="使用可能" ${isUsable ? "selected":""}>🟢 使用可能</option>
                <option value="修理中" ${!isUsable ? "selected":""}>🔴 修理中</option>
            </select>
        </div>
        <button class="btn btn-register" onclick="saveVehicleStatus(this)">保存</button>
        <button class="btn btn-close" onclick="removeDynamicModal('modalVehicleStatus')">キャンセル</button>
    `);
    document.getElementById('dynamicModals').innerHTML = html;
}

async function saveVehicleStatus(btn) {
    let val = document.getElementById('vehicleStatusSelect').value;
    btn.disabled = true;
    showToast("保存中...");
    try {
        await callGAS('vehicle_saveStatus', { id: currentVehicleId, status: val });
        vehicles[currentVehicleId].status = val;
        persistMachineAllCache_();
        removeDynamicModal('modalVehicleStatus');
        renderVehicleMarkers();
        renderVehicleList();
        loadVehicleSettings();
        showToast("稼働状況を更新しました");
    } catch(e) {
        btn.disabled = false;
        alert("保存に失敗しました: " + e.message);
    }
}

// ======================
// 機械一覧・設定メイン
// ======================
function openMachineSettingsModal() {
    renderMachineList();
    if (currentMachineId && machines[currentMachineId]) {
        loadMachineSettings();
    } else {
        document.getElementById('machineActionPanel').style.display = "none";
    }
    document.getElementById('modalMachineSettings').style.display = "flex";
}

function renderMachineList() {
    const panel = document.getElementById('machineListPanel');
    if (!panel) return;
    const ids = Object.keys(machines);
    if (ids.length === 0) {
        panel.innerHTML = '<p style="text-align:center; color:#888; padding:16px; margin:0;">登録済みの機械はありません。</p>';
        return;
    }
    let html = '';
    ids.sort((a, b) => String(machines[a].name || '').localeCompare(String(machines[b].name || ''), 'ja'))
        .forEach(id => {
            const m = machines[id];
            const statusIcon = m.status === '修理中' ? '🔴' : '🟢';
            const pin = (m.lat && m.lng) ? '📍' : '・';
            const safeId = String(id).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const sub = [m.group, m.type, m.machineNumber || m.serialNo].filter(Boolean).join(' / ') || '-';
            const hub = m.location || '拠点未設定';
            const selected = String(currentMachineId) === String(id);
            const photoUrl = getDriveDirectImageUrl(m.photo);
            html += `<div onclick="selectMachineFromList('${safeId}')" style="display:flex; gap:10px; align-items:center; padding:10px 12px; border-bottom:1px solid #f0f0f0; cursor:pointer; background:${selected ? '#e3f2fd' : 'transparent'};">
                <div style="width:48px; height:48px; border-radius:6px; overflow:hidden; background:#eee; flex-shrink:0; display:flex; align-items:center; justify-content:center;">
                    ${photoUrl ? `<img src="${photoUrl}" style="width:100%; height:100%; object-fit:cover;">` : '🚜'}
                </div>
                <div style="flex:1; min-width:0;">
                    <div style="font-weight:bold; color:#333;">${statusIcon} ${(window.MachineTaxonomy && MachineTaxonomy.getDisplayName) ? MachineTaxonomy.getDisplayName(m) : (m.name || '(未設定)')}</div>
                    <div style="font-size:12px; color:#666;">${sub}</div>
                    <div style="font-size:11px; color:#888;">📍 拠点: ${hub}${pin === '📍' ? ' / 地図ピンあり' : ''}</div>
                    ${(window.MachineTaxonomy && typeof MachineTaxonomy.buildCompatibilityBadgeHtml === 'function') ? MachineTaxonomy.buildCompatibilityBadgeHtml(m, machines, { compact: true }) : ''}
                </div>
                <div style="display:flex; flex-direction:column; gap:4px; flex-shrink:0;" onclick="event.stopPropagation();">
                    <button type="button" onclick="editMachineFromList('${safeId}')" style="background:#e3f2fd; color:#1565c0; border:1px solid #90caf9; border-radius:4px; padding:6px 10px; font-size:11px; font-weight:bold; cursor:pointer;">編集</button>
                    <button type="button" onclick="deleteMachineFromList('${safeId}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:6px 10px; font-size:11px; font-weight:bold; cursor:pointer;">削除</button>
                </div>
            </div>`;
        });
    panel.innerHTML = html;
}

function selectMachineFromList(id) {
    currentMachineId = id;
    loadMachineSettings();
    renderMachineList();
}

function editMachineFromList(id) {
    if (!id || !machines[id]) return;
    currentMachineId = id;
    closeModal('modalMachineSettings');
    openMachineRegisterModal(id);
}

function editSelectedMachine() {
    if (!currentMachineId || !machines[currentMachineId]) return;
    editMachineFromList(currentMachineId);
}

async function deleteMachineFromList(id) {
    if (!id || !machines[id]) return;
    const name = machines[id].name || id;
    if (!confirm(`機械「${name}」を削除しますか？\nこの操作は取り消せません。`)) return;
    showToast("削除中...");
    try {
        await callGAS('deleteMachineFromMaster', { machineId: id });
        delete machines[id];
        if (machineMarkers[id]) {
            machineMarkers[id].setMap(null);
            delete machineMarkers[id];
        }
        if (String(currentMachineId) === String(id)) {
            currentMachineId = null;
            const panel = document.getElementById('machineActionPanel');
            if (panel) panel.style.display = 'none';
        }
        persistMachineAllCache_();
        renderMachineList();
        renderMachineMarkers();
        showToast("機械を削除しました");
    } catch (e) {
        alert("削除に失敗しました: " + e.message);
    }
}

async function deleteSelectedMachine() {
    if (!currentMachineId) return;
    await deleteMachineFromList(currentMachineId);
}

function loadMachineSettings() {
    let panel = document.getElementById('machineActionPanel');
    if (currentMachineId && machines[currentMachineId]) {
        const m = machines[currentMachineId];
        document.getElementById('selectedMachineTitle').innerText = m.name || currentMachineId;
        const detailEl = document.getElementById('selectedMachineDetail');
        if (detailEl) {
            const photoUrl = getDriveDirectImageUrl(m.photo);
            const photoHtml = photoUrl
                ? `<div style="margin-bottom:8px;"><img src="${photoUrl}" style="max-width:100%; max-height:120px; border-radius:6px;"></div>`
                : '';
            const compatHtml = (window.MachineTaxonomy && typeof MachineTaxonomy.buildCompatibilityBadgeHtml === 'function')
                ? MachineTaxonomy.buildCompatibilityBadgeHtml(m, machines, { compact: false })
                : '';
            detailEl.innerHTML =
                photoHtml +
                `機番: <b>${m.machineNumber || m.serialNo || '-'}</b><br>` +
                `グループ: <b>${m.group || '-'}</b> / カテゴリ: <b>${m.type || '-'}</b><br>` +
                `型式: <b>${m.model || m.modelType || '-'}</b> / 燃料: <b>${m.fuel || m.fuelType || '-'}</b><br>` +
                `拠点名: <b>${m.location || '-'}</b>${(m.lat && m.lng) ? ' <span style="color:#888; font-size:12px;">(地図ピンあり)</span>' : ''}<br>` +
                `稼働状況: <b>${m.status || '使用可能'}</b>` +
                (compatHtml ? `<div style="margin-top:6px;">${compatHtml}</div>` : '');
        }
        panel.style.display = "block";
    } else {
        panel.style.display = "none";
    }
}

function focusSelectedMachine() {
    if (!currentMachineId || !machines[currentMachineId]) return;
    const m = machines[currentMachineId];
    if (!m.lat || !m.lng) {
        alert("地図ピンが未設定です。");
        return;
    }
    closeModal('modalMachineSettings');
    map.setCenter({ lat: parseFloat(m.lat), lng: parseFloat(m.lng) });
    map.setZoom(18);
}

// ======================
// 稼働状況
// ======================
function openStatusModal() {
    let m = machines[currentMachineId];
    if (!m) return;
    let isUsable = m.status !== "修理中";
    
    let html = buildDynamicOverlay('modalStatus', `
        <h3>🔄 稼働状況登録</h3>
        <p>対象: <b>${m.name}</b></p>
        <div class="form-group">
            <select id="statusSelect">
                <option value="使用可能" ${isUsable ? "selected":""}>🟢 使用可能</option>
                <option value="修理中" ${!isUsable ? "selected":""}>🔴 修理中</option>
            </select>
        </div>
        <button class="btn btn-register" onclick="saveStatus(this)">保存</button>
        <button class="btn btn-close" onclick="removeDynamicModal('modalStatus')">キャンセル</button>
    `);
    document.getElementById('dynamicModals').innerHTML = html;
}

async function saveStatus(btn) {
    let val = document.getElementById('statusSelect').value;
    btn.disabled = true;
    showToast("保存中...");
    try {
        await callGAS('machine_saveStatus', { id: currentMachineId, status: val });
        machines[currentMachineId].status = val;
        persistMachineAllCache_();
        removeDynamicModal('modalStatus');
        renderMachineMarkers();
        renderMachineList();
        loadMachineSettings();
        showToast("稼働状況を更新しました");
    } catch(e) {
        btn.disabled = false;
        alert("保存に失敗しました: " + e.message);
    }
}

// ======================
// 置き場所
// ======================
function startLocationPick() {
    pickingTargetType = 'machine';
    closeModal('modalMachineSettings');
    closeModal('modalBadgeSelect');
    isPickingLocation = true;
    document.getElementById('pickingModeUI').style.display = "block";
}

function startVehicleLocationPick() {
    if (!currentVehicleId || !vehicles[currentVehicleId]) {
        alert("車両を選択してください");
        return;
    }
    pickingTargetType = 'vehicle';
    closeModal('modalVehicleSettings');
    closeModal('modalBadgeSelect');
    isPickingLocation = true;
    document.getElementById('pickingModeUI').style.display = "block";
}

function handleLocationPicked(latLng) {
    pendingLocation = { lat: latLng.lat(), lng: latLng.lng() };
    if(machineMarkers["_preview"]) machineMarkers["_preview"].setMap(null);
    machineMarkers["_preview"] = new google.maps.Marker({
        position: pendingLocation,
        map: map,
        icon: { path: google.maps.SymbolPath.BACKWARD_CLOSED_ARROW, scale: 5, fillColor: 'yellow', fillOpacity: 1, strokeColor: 'black', strokeWeight: 1 }
    });
}

async function savePickedLocation() {
    if (!pendingLocation) {
        cancelPicking();
        return;
    }

    showToast("保存中...");
    try {
        if (pickingTargetType === 'vehicle' && currentVehicleId) {
            await callGAS('vehicle_saveLocation', { id: currentVehicleId, lat: pendingLocation.lat, lng: pendingLocation.lng });
            vehicles[currentVehicleId].lat = pendingLocation.lat;
            vehicles[currentVehicleId].lng = pendingLocation.lng;
            persistMachineAllCache_();
            showToast("車両の置き場所を保存しました");
            renderVehicleMarkers();
        } else if (currentMachineId) {
            await callGAS('machine_saveLocation', { id: currentMachineId, lat: pendingLocation.lat, lng: pendingLocation.lng });
            machines[currentMachineId].lat = pendingLocation.lat;
            machines[currentMachineId].lng = pendingLocation.lng;
            persistMachineAllCache_();
            showToast("置き場所を保存しました");
            renderMachineMarkers();
            renderMachineList();
            if (typeof loadMachineSettings === 'function') loadMachineSettings();
        }
        cancelPicking();
    } catch(e) {
        alert("保存に失敗しました: " + e.message);
    }
}

function cancelPicking() {
    isPickingLocation = false;
    pendingLocation = null;
    pickingTargetType = 'machine';
    document.getElementById('pickingModeUI').style.display = "none";
    if(machineMarkers["_preview"]) machineMarkers["_preview"].setMap(null);
}

// ======================
// 整備履歴
// ======================
function openMaintenanceHistoryModal() {
    let m = machines[currentMachineId];
    if (!m) return;
    
    let mRecords = maintenanceRecords.filter(r => r.machineId === currentMachineId);
    let historyHtml = mRecords.length === 0 ? "<p>整備履歴はありません。</p>" : "";
    mRecords.sort((a,b) => new Date(b.date) - new Date(a.date)).forEach(r => {
        const photos = Array.isArray(r.photos) ? r.photos.filter(Boolean) : [];
        const photosHtml = photos.length
          ? `<div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;">${photos.map(url => {
              const safe = String(url).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,"\\'");
              return `<img src="${String(url).replace(/&/g,'&amp;').replace(/"/g,'&quot;')}" alt="整備写真" onclick="window.open('${safe}','_blank')" style="width:72px;height:72px;object-fit:cover;border-radius:6px;border:1px solid #ddd;cursor:pointer;">`;
            }).join('')}</div>`
          : '';
        historyHtml += `
        <div style="border-bottom:1px solid #ccc; padding:10px 0;">
            <div style="font-size:12px; color:#888;">${r.date}</div>
            <div style="font-weight:bold;">資材: ${r.material}</div>
            <div>部品: ${r.replaceParts || '-'}</div>
            <div style="font-size:13px; margin-top:4px;">${r.comment || ''}</div>
            ${photosHtml}
        </div>`;
    });

    let html = buildDynamicOverlay('modalHistory', `
        <h3>📋 整備履歴</h3>
        <p>対象: <b>${m.name}</b></p>
        <div style="max-height: 60vh; overflow-y: auto; margin-bottom:15px; border:1px solid #eee; padding:10px;">
            ${historyHtml}
        </div>
        <button class="btn btn-close" style="width:100%;" onclick="removeDynamicModal('modalHistory')">閉じる</button>
    `);
    document.getElementById('dynamicModals').innerHTML = html;
}

// ======================
// 作業履歴（作業記録の使用農機・車両から逆引き）
// ======================
let workLogRecordsCache = null;
let workLogRecordsPromise = null;
let workHistoryState = { kind: 'machine', id: '', filter: '' };

async function loadWorkLogRecords_(forceRefresh) {
    if (workLogRecordsCache && !forceRefresh) return workLogRecordsCache;
    if (workLogRecordsPromise && !forceRefresh) return workLogRecordsPromise;
    workLogRecordsPromise = callGAS('getWorkLogRecords', {})
        .then(rows => {
            workLogRecordsCache = Array.isArray(rows) ? rows : [];
            return workLogRecordsCache;
        })
        .finally(() => { workLogRecordsPromise = null; });
    return workLogRecordsPromise;
}

function normEquipId_(raw) {
    return String(raw == null ? '' : raw).trim().replace(/^veh:/, '');
}

function normEquipName_(raw) {
    return String(raw == null ? '' : raw).replace(/\s+/g, '');
}

function getEquipmentMatchKeys_(target, kind) {
    const ids = new Set();
    const names = new Set();
    if (!target) return { ids, names };
    [target.id, target._id].forEach(v => { const k = normEquipId_(v); if (k) ids.add(k); });
    const nameCands = kind === 'vehicle'
        ? [getVehicleDisplayName(target), target.name, target.plateNumber]
        : [target.name, target._displayName];
    nameCands.forEach(v => { const k = normEquipName_(v); if (k) names.add(k); });
    return { ids, names };
}

function equipRefMatches_(ref, keys) {
    if (!ref) return false;
    if (typeof ref === 'string') return keys.names.has(normEquipName_(ref)) || keys.ids.has(normEquipId_(ref));
    const id = normEquipId_(ref.id);
    if (id && keys.ids.has(id)) return true;
    const name = normEquipName_(ref.name || ref.vehicleName || ref.plateNumber);
    return !!(name && keys.names.has(name));
}

function equipListMatches_(list, keys) {
    return Array.isArray(list) && list.some(ref => equipRefMatches_(ref, keys));
}

function legacyMachineNamesFromMaterials_(usedMaterials) {
    const sec = String(usedMaterials || '').match(/【使用農機】([\s\S]*?)(?=\n\s*【|$)/);
    if (!sec) return [];
    return sec[1].split(/\r?\n/).map(line => line.replace(/^[\s・]+/, '').trim()).filter(Boolean);
}

function formatDetailedWorks_(list) {
    if (!Array.isArray(list)) return String(list || '').trim();
    return list.map(x => (x && typeof x === 'object') ? (x.name || x.workName || x.label || '') : String(x || ''))
        .map(s => String(s).trim()).filter(Boolean).join('、');
}

function normWorkDateYmd_(rec) {
    const d = (rec && rec.data) || {};
    const raw = String(d.workDate || rec.date || '').trim().replace(/\//g, '-');
    const m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return raw;
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function collectEquipmentWorkHistory_(records, target, kind) {
    const keys = getEquipmentMatchKeys_(target, kind);
    if (!keys.ids.size && !keys.names.size) return [];
    const byKey = new Map();
    (records || []).forEach(rec => {
        if (!rec || (rec.type && rec.type !== 'work')) return;
        const d = rec.data || {};
        const hits = [];
        if (equipListMatches_(d.usedMachines, keys) || equipListMatches_(d.usedVehicles, keys)) {
            hits.push({ workName: d.workName, detail: formatDetailedWorks_(d.detailedWorks) });
        } else if (!Array.isArray(d.usedMachines) && d.usedMaterials) {
            if (legacyMachineNamesFromMaterials_(d.usedMaterials).some(n => keys.names.has(normEquipName_(n)))) {
                hits.push({ workName: d.workName, detail: formatDetailedWorks_(d.detailedWorks) });
            }
        }
        if (Array.isArray(d.concurrentWorks)) {
            d.concurrentWorks.forEach(cw => {
                if (!cw) return;
                if (equipListMatches_(cw.usedMachines, keys) || equipListMatches_(cw.usedVehicles, keys)) {
                    hits.push({ workName: cw.workName, detail: formatDetailedWorks_(cw.detailedWorks) });
                }
            });
        }
        if (!hits.length) return;
        const ymd = normWorkDateYmd_(rec);
        hits.forEach((h, idx) => {
            const workName = String(h.workName || '').trim() || '（作業名なし）';
            const key = `${rec.id || ''}|${idx}|${workName}`;
            const fieldName = String(rec.fieldName || '').trim();
            const existing = byKey.get(key);
            if (existing) {
                if (fieldName && !existing.fieldNames.includes(fieldName)) existing.fieldNames.push(fieldName);
                return;
            }
            byKey.set(key, {
                id: rec.id || '',
                ymd,
                time: String(d.startTime || rec.time || '').trim(),
                endTime: String(d.endTime || '').trim(),
                workName,
                detail: h.detail,
                author: String(rec.author || '').trim(),
                multiFieldNames: String(d.multiFieldNames || '').trim(),
                fieldNames: fieldName ? [fieldName] : []
            });
        });
    });
    return Array.from(byKey.values()).sort((a, b) =>
        String(b.ymd).localeCompare(String(a.ymd)) || String(b.time).localeCompare(String(a.time)));
}

function getWorkHistoryTarget_(kind) {
    if (kind === 'vehicle') {
        return currentVehicleId && vehicles[currentVehicleId]
            ? Object.assign({ id: currentVehicleId }, vehicles[currentVehicleId], { _id: currentVehicleId }) : null;
    }
    return currentMachineId && machines[currentMachineId]
        ? Object.assign({ id: currentMachineId }, machines[currentMachineId], { _id: currentMachineId }) : null;
}

async function openWorkHistoryModal(kind, forceRefresh) {
    const k = kind === 'vehicle' ? 'vehicle' : 'machine';
    const target = getWorkHistoryTarget_(k);
    if (!target) return;
    const sameTarget = workHistoryState.kind === k && workHistoryState.id === target._id;
    workHistoryState = { kind: k, id: target._id, filter: sameTarget ? workHistoryState.filter : '' };
    const title = k === 'vehicle' ? (getVehicleDisplayName(target) || target.id) : (target.name || target.id);
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

    document.getElementById('dynamicModals').innerHTML = buildDynamicOverlay('modalWorkHistory', `
        <h3>🚜 作業履歴</h3>
        <p>対象: <b>${esc(title)}</b></p>
        <div style="padding:20px; text-align:center; color:#666;">作業記録を読み込み中...</div>
        <button class="btn btn-close" style="width:100%;" onclick="removeDynamicModal('modalWorkHistory')">閉じる</button>
    `);

    let records;
    try {
        records = await loadWorkLogRecords_(!!forceRefresh);
    } catch (e) {
        const box = document.getElementById('modalWorkHistory');
        if (box) {
            box.querySelector('.modal-content').innerHTML = `
                <h3>🚜 作業履歴</h3>
                <p style="color:#c62828;">作業記録の取得に失敗しました: ${esc(e && e.message || e)}</p>
                <button class="btn btn-close" style="width:100%;" onclick="removeDynamicModal('modalWorkHistory')">閉じる</button>`;
        }
        return;
    }
    if (!document.getElementById('modalWorkHistory')) return;
    if (workHistoryState.kind !== k || workHistoryState.id !== target._id) return;
    renderWorkHistoryModal_(target, title, collectEquipmentWorkHistory_(records, target, k));
}

function setWorkHistoryFilter(workName) {
    workHistoryState.filter = workHistoryState.filter === workName ? '' : workName;
    const target = getWorkHistoryTarget_(workHistoryState.kind);
    if (!target || !workLogRecordsCache) return;
    const title = workHistoryState.kind === 'vehicle' ? (getVehicleDisplayName(target) || target.id) : (target.name || target.id);
    renderWorkHistoryModal_(target, title, collectEquipmentWorkHistory_(workLogRecordsCache, target, workHistoryState.kind));
}

function renderWorkHistoryModal_(target, title, entries) {
    const box = document.getElementById('modalWorkHistory');
    if (!box) return;
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const jsArg = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');

    const counts = {};
    entries.forEach(e => { counts[e.workName] = (counts[e.workName] || 0) + 1; });
    const countList = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
    const filter = workHistoryState.filter && counts[workHistoryState.filter] ? workHistoryState.filter : '';
    const shown = filter ? entries.filter(e => e.workName === filter) : entries;

    const chipsHtml = countList.map(name => {
        const on = name === filter;
        return `<button type="button" onclick="setWorkHistoryFilter('${jsArg(name)}')" style="border:1px solid ${on ? '#E65100' : '#FFCC80'}; background:${on ? '#E65100' : '#FFF3E0'}; color:${on ? '#fff' : '#E65100'}; border-radius:14px; padding:4px 10px; font-size:12px; font-weight:bold; cursor:pointer;">${esc(name)} ${counts[name]}回</button>`;
    }).join('');

    let listHtml = '';
    if (!entries.length) {
        listHtml = '<p style="color:#666;">作業記録での使用履歴はありません。</p>';
    } else {
        shown.forEach(e => {
            const fields = e.multiFieldNames || e.fieldNames.join('、');
            const timeRange = e.time ? (e.endTime ? `${e.time}〜${e.endTime}` : e.time) : '';
            listHtml += `
            <div style="border-bottom:1px solid #eee; padding:10px 0;">
                <div style="font-size:12px; color:#888;">${esc(e.ymd)}${timeRange ? ' ' + esc(timeRange) : ''}${e.author ? ' / ' + esc(e.author) : ''}</div>
                <div style="font-weight:bold;">${esc(e.workName)}${e.detail ? `<span style="font-weight:normal; color:#555;">（${esc(e.detail)}）</span>` : ''}</div>
                ${fields ? `<div style="font-size:13px; color:#555;">📍 ${esc(fields)}</div>` : ''}
            </div>`;
        });
    }

    box.querySelector('.modal-content').innerHTML = `
        <h3>🚜 作業履歴</h3>
        <p>対象: <b>${esc(title)}</b></p>
        <div style="font-size:13px; color:#333; margin-bottom:8px;">作業記録 <b>${entries.length}</b> 件${filter ? `（「${esc(filter)}」で絞り込み中: ${shown.length} 件）` : ''}</div>
        ${chipsHtml ? `<div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;">${chipsHtml}</div>` : ''}
        <div style="max-height:55vh; overflow-y:auto; margin-bottom:15px; border:1px solid #eee; padding:0 10px;">
            ${listHtml}
        </div>
        <div style="display:flex; gap:8px;">
            <button class="btn" style="flex:1; background:#546E7A; min-height:44px; flex-direction:row;" onclick="openWorkHistoryModal('${workHistoryState.kind}', true)">🔄 最新に更新</button>
            <button class="btn btn-close" style="flex:1; min-height:44px; flex-direction:row;" onclick="removeDynamicModal('modalWorkHistory')">閉じる</button>
        </div>`;
}

// ======================
// 整備登録
// ======================
function openMaintenanceRegisterModal() {
    let m = machines[currentMachineId];
    if (!m) return;
    
    let today = new Date().toISOString().split('T')[0];
    window._maintRegPhotos = [];
    
    let html = buildDynamicOverlay('modalMaintReg', `
        <h3>🛠 整備登録</h3>
        <p>対象: <b>${m.name}</b></p>
        
        <div class="form-group">
            <label>日時</label>
            <input type="date" id="maintDate" value="${today}">
        </div>
        <div class="form-group">
            <label>使用資材</label>
            <input type="text" id="maintMaterial" placeholder="例：エンジンオイル">
        </div>
        <div class="form-group">
            <label>交換部品型式</label>
            <input type="text" id="maintParts" placeholder="例：オイルフィルター型式">
        </div>
        <div class="form-group">
            <label>コメント</label>
            <textarea id="maintComment" rows="3" placeholder="整備内容や気になった点など"></textarea>
        </div>
        <div class="form-group">
            <label>写真（任意・複数可）</label>
            <div id="maintPhotoPreview" style="min-height:64px; background:#f5f5f5; border:1px dashed #bbb; border-radius:8px; display:flex; flex-wrap:wrap; gap:6px; align-items:center; justify-content:center; padding:8px; margin-bottom:6px;">
              <div style="color:#888; font-size:12px;">写真未選択</div>
            </div>
            <input type="file" id="maintPhotoInput" accept="image/*" multiple capture="environment" onchange="previewMaintRegPhotos_(this)">
        </div>
        
        <div style="display:flex; gap:10px;">
            <button class="btn btn-register" style="flex:1;" onclick="saveMaintenance(this)">登録する</button>
            <button class="btn btn-close" style="flex:1;" onclick="removeDynamicModal('modalMaintReg')">キャンセル</button>
        </div>
    `);
    document.getElementById('dynamicModals').innerHTML = html;
}

window.previewMaintRegPhotos_ = async function(input) {
    const files = input && input.files ? Array.from(input.files) : [];
    const preview = document.getElementById('maintPhotoPreview');
    window._maintRegPhotos = [];
    if (!files.length) {
        if (preview) preview.innerHTML = '<div style="color:#888; font-size:12px;">写真未選択</div>';
        return;
    }
    if (preview) preview.innerHTML = '<div style="color:#888; font-size:12px;">読み込み中...</div>';
    const out = [];
    const max = Math.min(files.length, 5);
    for (let i = 0; i < max; i++) {
        const file = files[i];
        try {
            const base64 = await new Promise((resolve, reject) => {
                const r = new FileReader();
                r.onload = (e) => {
                    const img = new Image();
                    img.onload = () => {
                        const cvs = document.createElement('canvas');
                        let w = img.width, h = img.height, maxW = 1200;
                        if (w > h && w > maxW) { h *= maxW / w; w = maxW; }
                        else if (h > maxW) { w *= maxW / h; h = maxW; }
                        cvs.width = w; cvs.height = h;
                        cvs.getContext('2d').drawImage(img, 0, 0, w, h);
                        resolve(cvs.toDataURL('image/jpeg', 0.8));
                    };
                    img.onerror = () => reject(new Error('img'));
                    img.src = e.target.result;
                };
                r.onerror = () => reject(new Error('file'));
                r.readAsDataURL(file);
            });
            out.push({ filename: (file.name || ('maint_' + (i + 1) + '.jpg')).replace(/\s+/g, '_'), base64 });
        } catch (e) {}
    }
    window._maintRegPhotos = out;
    if (preview) {
        preview.innerHTML = out.length
          ? out.map(p => `<img src="${p.base64}" style="width:64px;height:64px;object-fit:cover;border-radius:6px;border:1px solid #ccc;">`).join('')
          : '<div style="color:#888; font-size:12px;">写真未選択</div>';
    }
};

async function saveMaintenance(btn) {
    const photosPayload = Array.isArray(window._maintRegPhotos) ? window._maintRegPhotos.slice() : [];
    let data = {
        id: "mr_" + new Date().getTime(),
        machineId: currentMachineId,
        date: document.getElementById('maintDate').value,
        material: document.getElementById('maintMaterial').value,
        replaceParts: document.getElementById('maintParts').value,
        comment: document.getElementById('maintComment').value,
        photos: photosPayload
    };
    
    btn.disabled = true;
    showToast("保存中...");
    try {
        const res = await callGAS('machine_saveMaintenance', data);
        maintenanceRecords.push({
            id: data.id,
            machineId: data.machineId,
            date: data.date,
            material: data.material,
            replaceParts: data.replaceParts,
            comment: data.comment,
            photos: (res && Array.isArray(res.photos)) ? res.photos : []
        });
        window._maintRegPhotos = [];
        persistMachineAllCache_();
        removeDynamicModal('modalMaintReg');
        showToast("整備内容を登録しました");
    } catch(e) {
        btn.disabled = false;
        alert("保存に失敗しました: " + e.message);
    }
}

// ======================
// 整備設定
// ======================
function openMaintenanceSettingsModal() {
    let m = machines[currentMachineId];
    if (!m) return;
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    
    let itemsHtml = "";
    if(m.maintenanceSettings && m.maintenanceSettings.length > 0) {
        m.maintenanceSettings.forEach((s, idx) => {
            itemsHtml += `
            <div style="background:#f9f9f9; padding:8px; margin-bottom:5px; border-radius:4px; font-size:13px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
                <div>
                    <b>${esc(s.item_name)}</b> - リマインダー: ${esc(s.reminder_hours)}h おき <br>
                    目安・量: ${esc(s.amount)}
                </div>
                <button type="button" onclick="deleteMaintenanceSetting(${idx})" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-size:11px; font-weight:bold; cursor:pointer; flex-shrink:0;">削除</button>
            </div>`;
        });
    } else {
        itemsHtml = "<p style='font-size:13px; color:#666;'>設定された整備項目はありません。</p>";
    }
    
    let html = buildDynamicOverlay('modalMaintSet', `
        <h3>⚙️ 整備設定</h3>
        <p>対象: <b>${esc(m.name)}</b></p>
        
        <div style="margin-bottom:20px;">
            <h4>現在の設定</h4>
            ${itemsHtml}
        </div>
        
        <hr style="border:0; border-top:1px solid #ccc; margin:15px 0;">
        <h4>新規項目追加</h4>
        <div class="form-group">
            <label>整備項目名</label>
            <input type="text" id="maintSetItem" placeholder="例：エンジンオイル交換">
        </div>
        <div class="form-group">
            <label>リマインダー（〇hおき）</label>
            <input type="number" id="maintSetHours" placeholder="例：500">
        </div>
        <div class="form-group">
            <label>量・具合設定</label>
            <input type="text" id="maintSetAmount" placeholder="例：10L">
        </div>
        
        <div style="display:flex; gap:10px; margin-top:10px;">
            <button class="btn btn-register" style="flex:1;" onclick="saveMaintenanceSetting(this)">追加して保存</button>
            <button class="btn btn-close" style="flex:1;" onclick="removeDynamicModal('modalMaintSet')">閉じる</button>
        </div>
    `);
    document.getElementById('dynamicModals').innerHTML = html;
}

async function deleteMaintenanceSetting(idx) {
    let m = machines[currentMachineId];
    if (!m || !Array.isArray(m.maintenanceSettings) || idx < 0 || idx >= m.maintenanceSettings.length) return;
    const item = m.maintenanceSettings[idx];
    const label = (item && item.item_name) ? item.item_name : ('項目' + (idx + 1));
    if (!confirm(`整備設定「${label}」を削除しますか？`)) return;
    let newSettings = JSON.parse(JSON.stringify(m.maintenanceSettings));
    newSettings.splice(idx, 1);
    showToast("削除中...");
    try {
        await callGAS('machine_saveMaintenanceSetting', { id: currentMachineId, maintenanceSettings: newSettings });
        m.maintenanceSettings = newSettings;
        persistMachineAllCache_();
        removeDynamicModal('modalMaintSet');
        openMaintenanceSettingsModal();
        showToast("整備設定を削除しました");
    } catch(e) {
        alert("削除に失敗しました: " + e.message);
    }
}

async function saveMaintenanceSetting(btn) {
    let item = document.getElementById('maintSetItem').value;
    let hours = document.getElementById('maintSetHours').value;
    let amount = document.getElementById('maintSetAmount').value;
    
    if(!item) { alert("整備項目名を入力してください"); return; }
    
    let m = machines[currentMachineId];
    let newSettings = JSON.parse(JSON.stringify(m.maintenanceSettings || []));
    newSettings.push({
        item_name: item,
        reminder_hours: parseInt(hours) || 0,
        amount: amount
    });
    
    btn.disabled = true;
    showToast("保存中...");
    try {
        await callGAS('machine_saveMaintenanceSetting', { id: currentMachineId, maintenanceSettings: newSettings });
        m.maintenanceSettings = newSettings;
        persistMachineAllCache_();
        removeDynamicModal('modalMaintSet');
        openMaintenanceSettingsModal();
        showToast("整備設定を追加しました");
    } catch(e) {
        btn.disabled = false;
        alert("保存に失敗しました: " + e.message);
    }
}

// ======================
// 給油登録
// ======================
function openFuelRegisterModal() {
    let m = machines[currentMachineId];
    if (!m) return;
    
    let today = new Date().toISOString().split('T')[0];
    
    let latestFuel = fuelRecords.filter(r => r.machineId === currentMachineId).sort((a,b) => b.hourMeter - a.hourMeter)[0];
    let placeholderHour = latestFuel ? latestFuel.hourMeter : 0;
    
    let html = buildDynamicOverlay('modalFuel', `
        <h3>⛽ 給油登録</h3>
        <p>対象: <b>${m.name}</b></p>
        
        <div class="form-group">
            <label>日時</label>
            <input type="date" id="fuelDate" value="${today}">
        </div>
        <div class="form-group">
            <label>現在のアワメーター (h)</label>
            <input type="number" id="fuelHour" placeholder="前回: ${placeholderHour}h">
        </div>
        <div class="form-group">
            <label>給油量 (L)</label>
            <input type="number" id="fuelAmount" placeholder="例：20">
        </div>
        <div class="form-group">
            <label>軽油缶の量</label>
            <select id="fuelCan">
                <option value="問題なし">問題なし</option>
                <option value="注文が必要">注文が必要</option>
            </select>
        </div>
        <div class="form-group" style="display:flex; align-items:center; gap:10px;">
            <input type="checkbox" id="fuelCap" style="width:20px; height:20px;">
            <label for="fuelCap" style="margin:0; cursor:pointer;">給油キャップは確実に閉めましたか？</label>
        </div>
        
        <div style="display:flex; gap:10px; margin-top:20px;">
            <button class="btn btn-register" style="flex:1;" onclick="saveFuel(this)">登録する</button>
            <button class="btn btn-close" style="flex:1;" onclick="removeDynamicModal('modalFuel')">キャンセル</button>
        </div>
    `);
    document.getElementById('dynamicModals').innerHTML = html;
}

async function saveFuel(btn) {
    let capChecked = document.getElementById('fuelCap').checked;
    if(!capChecked) {
        alert("給油キャップの確認にチェックを入れてください。");
        return;
    }
    
    let hour = parseInt(document.getElementById('fuelHour').value) || 0;
    let data = {
        id: "fr_" + new Date().getTime(),
        machineId: currentMachineId,
        date: document.getElementById('fuelDate').value,
        hourMeter: hour,
        fuelAmount: parseFloat(document.getElementById('fuelAmount').value) || 0,
        fuelCanStatus: document.getElementById('fuelCan').value,
        capCheck: capChecked
    };
    
    btn.disabled = true;
    showToast("保存中...");
    try {
        await callGAS('machine_saveFuel', data);
        fuelRecords.push(data);
        persistMachineAllCache_();
        removeDynamicModal('modalFuel');
        showToast("給油情報を登録しました");
        
        // リマインダーチェック
        let m = machines[currentMachineId];
        if(m.maintenanceSettings && m.maintenanceSettings.length > 0 && hour > 0) {
            let alerts = [];
            m.maintenanceSettings.forEach(s => {
                if(s.reminder_hours > 0 && hour >= s.reminder_hours) {
                    alerts.push(`・${s.item_name} (設定: ${s.reminder_hours}h)`);
                }
            });
            
            if(alerts.length > 0) {
                setTimeout(() => {
                    alert(`⚠️ 整備アラート ⚠️\nアワメーターが設定値に達した項目があります:\n${alerts.join('\n')}\n\n整備登録を行ってください。`);
                }, 500);
            }
        }
    } catch(e) {
        btn.disabled = false;
        alert("保存に失敗しました: " + e.message);
    }
}


      // トラッキング（移動履歴）用
      let trackingWatchId = null;
      let lastTrackingTime = 0;

      window.toggleTracking = () => {
    const btn = document.getElementById('btnTracking');
    if (trackingWatchId !== null) {
        // 退勤（トラッキング停止）
        navigator.geolocation.clearWatch(trackingWatchId);
        trackingWatchId = null;
        if(btn) {
            btn.style.backgroundColor = 'white';
            btn.style.color = '#4CAF50';
            btn.innerHTML = '🏃‍♂️';
        }
        
        // ローカルストレージをクリア
        localStorage.removeItem('passionMapClockIn');
        
        // 出勤マーカーを消去
        if (window.clockInMarker) {
            window.clockInMarker.setMap(null);
            window.clockInMarker = null;
        }

        // 退勤をGASへ送信
        if (typeof currentUser !== 'undefined' && currentUser) {
            navigator.geolocation.getCurrentPosition((p) => {
                if(typeof callGAS !== 'undefined') {
                    callGAS('saveTrackingData', {
                        userName: currentUser,
                        lat: p.coords.latitude,
                        lng: p.coords.longitude,
                        type: '退勤'
                    }).catch(e => console.warn("退勤送信エラー", e));
                }
            }, (err) => {
                console.warn("GPSエラー: 退勤時");
            }, { enableHighAccuracy: true });
        }
    } else {
        // 出勤（トラッキング開始）
        if (!navigator.geolocation) {
            if (window.customAlert) customAlert("お使いの端末ではGPSがサポートされていません。");
            return;
        }
        if(btn) {
            btn.style.backgroundColor = '#4CAF50';
            btn.style.color = 'white';
            btn.innerHTML = '🏃‍♂️<br><span style="font-size:10px; line-height:1;">出勤中</span>';
        }
        
        // 現在位置を取得して出勤処理
        navigator.geolocation.getCurrentPosition((p) => {
            const lat = p.coords.latitude;
            const lng = p.coords.longitude;
            const now = new Date();
            const timeStr = now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0');
            
            // ローカルストレージに保存
            const clockInState = { lat: lat, lng: lng, time: timeStr, active: true };
            localStorage.setItem('passionMapClockIn', JSON.stringify(clockInState));
            
            // マーカーをプロット
            if (window.plotClockInMarker) {
                window.plotClockInMarker(clockInState, true);
            }

            // 出勤をGASへ送信
            if (typeof currentUser !== 'undefined' && currentUser) {
                if(typeof callGAS !== 'undefined') {
                    callGAS('saveTrackingData', {
                        userName: currentUser,
                        lat: lat,
                        lng: lng,
                        type: '出勤'
                    }).catch(e => console.warn("出勤送信エラー", e));
                }
            }
        }, (err) => {
            if (window.customAlert) customAlert("GPSエラー: 現在地が取得できません。位置情報を許可してください。");
            if(btn) {
                btn.style.backgroundColor = 'white';
                btn.style.color = '#4CAF50';
                btn.innerHTML = '🏃‍♂️';
            }
            return;
        }, { enableHighAccuracy: true });
        
        // 移動トラッキングを開始（tracking.js / APKネイティブ側で一元管理）
        if (typeof window.startMovementTracking_ === 'function') {
            window.startMovementTracking_();
        } else if (!(typeof window.hasNativeBgTrackingBridge_ === 'function' && window.hasNativeBgTrackingBridge_())) {
            trackingWatchId = navigator.geolocation.watchPosition((p) => {
                const now = Date.now();
                // 10秒に1回程度の頻度に制限（GASの呼び出し過多を防ぐ）
                if (now - lastTrackingTime < 10000) return;
                lastTrackingTime = now;

                const lat = p.coords.latitude;
                const lng = p.coords.longitude;
                
                // GASへ送信
                if (typeof currentUser !== 'undefined' && currentUser) {
                    if(typeof callGAS !== 'undefined') {
                        callGAS('saveTrackingData', {
                            userName: currentUser,
                            lat: lat,
                            lng: lng,
                            type: '移動'
                        }).catch(e => console.warn("トラッキング送信エラー", e));
                    }
                }
            }, (err) => {
                console.warn("GPSエラー: ", err);
            }, {
                enableHighAccuracy: true,
                timeout: 10000,
                maximumAge: 0
            });
        }
    }
};

window.plotClockInMarker = (state, doCenter) => {
    if (window.clockInMarker) window.clockInMarker.setMap(null);
    if (typeof map === 'undefined' || !map || typeof google === 'undefined') return;
    const pos = new google.maps.LatLng(state.lat, state.lng);
    window.clockInMarker = new google.maps.Marker({
        position: pos,
        map: map,
        icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: 10,
            fillColor: '#FF9800',
            fillOpacity: 1,
            strokeWeight: 2,
            strokeColor: 'white'
        },
        title: '出勤: ' + state.time,
        zIndex: 9999
    });
    const infoWindow = new google.maps.InfoWindow({
        content: `<div style="padding:5px;font-weight:bold;">出勤時間: ${state.time}</div>`
    });
    window.clockInMarker.addListener('click', () => {
        infoWindow.open(map, window.clockInMarker);
    });
    if (doCenter) {
        map.setCenter(pos);
        map.setZoom(18);
    }
};

document.addEventListener("DOMContentLoaded", () => {

          // 出勤状態の復元とトラッキング自動再開
          const clockInStr = localStorage.getItem('passionMapClockIn');
          if (clockInStr) {
              try {
                  const state = JSON.parse(clockInStr);
                  if (state.active) {
                      const btn = document.getElementById('btnTracking');
                      if(btn) {
                          btn.style.backgroundColor = '#4CAF50';
                          btn.style.color = 'white';
                          btn.innerHTML = '🏃‍♂️<br><span style="font-size:10px; line-height:1;">出勤中</span>';
                      }
                      // マーカー表示
                      if (window.plotClockInMarker) {
                          window.plotClockInMarker(state);
                      }
                      
                      // 移動トラッキング再開（tracking.js / APKネイティブ側で一元管理）
                      if (typeof window.startMovementTracking_ === 'function') {
                          window.startMovementTracking_();
                      } else if (
                          !(typeof window.hasNativeBgTrackingBridge_ === 'function' && window.hasNativeBgTrackingBridge_()) &&
                          navigator.geolocation &&
                          typeof trackingWatchId !== 'undefined' &&
                          trackingWatchId === null
                      ) {
                          trackingWatchId = navigator.geolocation.watchPosition((p) => {
                              const now = Date.now();
                              if (now - lastTrackingTime < 10000) return;
                              lastTrackingTime = now;
                              if (typeof currentUser !== 'undefined' && currentUser && typeof callGAS !== 'undefined') {
                                  callGAS('saveTrackingData', { 
                                      userName: currentUser, 
                                      lat: p.coords.latitude, 
                                      lng: p.coords.longitude, 
                                      type: '移動' 
                                  }).catch(e => console.warn(e));
                              }
                          }, (err) => console.warn(err), { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
                      }
                  }
              } catch(e) {
                  console.warn("localStorage parse error", e);
              }
          }

});



window.passionWatchId = null;
window.passionLastTime = 0;

window.syncTrackingUI = function() {
    const clockInStr = localStorage.getItem('passionMapClockIn');
    const clockInTodayStr = localStorage.getItem('passionMapClockInToday');
    const btn = document.getElementById('btnTracking');
    
    let isCurrentlyClockedIn = false;
    let clockInState = null;

    if (clockInStr) {
        try {
            clockInState = JSON.parse(clockInStr);
            if (clockInState.active) {
                isCurrentlyClockedIn = true;
            }
        } catch(e) {}
    }

    if (isCurrentlyClockedIn) {
        if (btn) {
            btn.style.backgroundColor = '#4CAF50';
            btn.style.color = 'white';
            btn.innerHTML = '\uD83C\uDFC3\u200D\u2642\uFE0F<br><span style="font-size:10px; line-height:1;">\u51FA\u52E4\u4E2D</span>';
        }
        if (typeof window.plotClockInMarker === 'function') {
            window.plotClockInMarker(clockInState, false);
        }
        if (navigator.geolocation && window.passionWatchId === null) {
            window.passionWatchId = navigator.geolocation.watchPosition((p) => {
                const now = Date.now();
                if (now - window.passionLastTime < 10000) return;
                window.passionLastTime = now;
                if (typeof currentUser !== 'undefined' && currentUser) {
                    if (typeof callGAS === 'function') {
                        callGAS('saveTrackingData', {
                            userName: currentUser,
                            lat: p.coords.latitude,
                            lng: p.coords.longitude,
                            type: '\u79FB\u52D5'
                        }).catch(e => console.warn(e));
                    }
                }
            }, (err) => {}, { enableHighAccuracy: true });
        }
    } else {
        if (btn) {
            btn.style.backgroundColor = 'white';
            btn.style.color = '#4CAF50';
            btn.innerHTML = '\uD83C\uDFC3\u200D\u2642\uFE0F';
        }
        if (window.passionWatchId !== null) {
            navigator.geolocation.clearWatch(window.passionWatchId);
            window.passionWatchId = null;
        }
        
        let showTodayPin = false;
        if (clockInTodayStr) {
            try {
                const todayState = JSON.parse(clockInTodayStr);
                const todayStr = new Date().toLocaleDateString();
                if (todayState.date === todayStr) {
                    showTodayPin = true;
                    if (typeof window.plotClockInMarker === 'function') {
                        window.plotClockInMarker(todayState, false);
                    }
                }
            } catch(e) {}
        }
        
        if (!showTodayPin && window.clockInMarker) {
            window.clockInMarker.setMap(null);
            window.clockInMarker = null;
        }
    }
};

window.toggleTracking = () => {
    if (window.passionWatchId !== null || localStorage.getItem('passionMapClockIn')) {
        localStorage.removeItem('passionMapClockIn');
        window.syncTrackingUI();
        if (typeof currentUser !== 'undefined' && currentUser) {
            if(typeof callGAS === 'function') {
                callGAS('saveTrackingData', {
                    userName: currentUser,
                    lat: '',
                    lng: '',
                    type: '退勤'
                }).catch(e => console.warn(e));
            }
            navigator.geolocation.getCurrentPosition((p) => {
                if(typeof callGAS === 'function') {
                    callGAS('saveTrackingData', {
                        userName: currentUser,
                        lat: p.coords.latitude,
                        lng: p.coords.longitude,
                        type: '退勤'
                    }).catch(e => console.warn(e));
                }
            }, (err) => { console.warn(err); }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
        }
    } else {
        if (!navigator.geolocation) {
            return;
        }
        
        const btn = document.getElementById('btnTracking');
        const now = new Date();
        const timeStr = now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0');
        const dateStr = now.toLocaleDateString();
        
        const clockInState = { lat: '', lng: '', time: timeStr, active: true };
        const clockInTodayState = { lat: '', lng: '', time: timeStr, date: dateStr };
        localStorage.setItem('passionMapClockIn', JSON.stringify(clockInState));
        localStorage.setItem('passionMapClockInToday', JSON.stringify(clockInTodayState));
        window.syncTrackingUI();

        navigator.geolocation.getCurrentPosition((p) => {
            const lat = p.coords.latitude;
            const lng = p.coords.longitude;
            clockInState.lat = lat;
            clockInState.lng = lng;
            clockInTodayState.lat = lat;
            clockInTodayState.lng = lng;
            localStorage.setItem('passionMapClockIn', JSON.stringify(clockInState));
            localStorage.setItem('passionMapClockInToday', JSON.stringify(clockInTodayState));
            window.syncTrackingUI();

            if (typeof currentUser !== 'undefined' && currentUser) {
                if(typeof callGAS === 'function') {
                    callGAS('saveTrackingData', {
                        userName: currentUser,
                        lat: lat,
                        lng: lng,
                        type: '出勤'
                    }).catch(e => console.warn(e));
                }
            }
        }, (err) => {
            console.warn('GPSエラー', err);
            if (typeof customAlert !== 'undefined' && typeof customAlert === 'function') {
                customAlert('GPSの取得に失敗しましたが、出勤時間は記録しました。');
            }
            if (typeof currentUser !== 'undefined' && currentUser) {
                if(typeof callGAS === 'function') {
                    callGAS('saveTrackingData', {
                        userName: currentUser,
                        lat: '',
                        lng: '',
                        type: '出勤'
                    }).catch(e => console.warn(e));
                }
            }
        }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
    }
};

window.addEventListener('storage', (e) => {
    if (e.key === 'passionMapClockIn' || e.key === 'passionMapClockInToday') {
        window.syncTrackingUI();
    }
});

document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => {
        if(typeof window.syncTrackingUI === 'function') {
            window.syncTrackingUI();
        }
    }, 500);
});
