
let currentUser = "", loadedPolygons = {}, editingId = null, originalCoordsForEdit = [], pdlLocations = [], pdlLocationDetails = [], pdlConditions = [], pdlStatuses = [], toukiList = [], map, drawingManager, infoWindow, currentPolygon = null, currentMarker = null, isMergeMode = false, mergeBaseId = null, userLocationMarker = null, isBatchDeleteMode = false, selectedForDelete = [];
window.loadedPolygons = loadedPolygons;

const JP_PREFECTURES = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'];
const CP_CLIMATE_OPTIONS = ['暖地', '温暖地', '一般地', '高冷地'];
const JP_CITIES_CACHE_KEY = 'jmap_jp_cities_by_pref_v1';
const JP_CITIES_API_URL = 'https://geolonia.github.io/japanese-addresses/api/ja.json';
let jpCitiesByPref = null;
let jpCitiesLoadPromise = null;

window.CROP_ICON_PRESETS_ = [
    '🌱', '🥬', '🥦', '🥒', '🍅', '🌶️', '🥕', '🧅', '🧄', '🥔',
    '🍆', '🌽', '🫘', '🫛', '🍄', '🍓', '🍇', '🍉', '🍑', '🍎',
    '🍊', '🍋', '🥝', '🍍', '🥑', '🌿', '🍃', '🌾', '🌻', '🌷',
    '🌸', '🪴', '🌳', '☘️', '🍀', '🎋', '💮', '🫐', '🍈', '🥜'
];

window.CROP_ICON_NAME_RULES_ = [
    [/トマト|とまと|tomato/i, '🍅'],
    [/きゅうり|キュウリ|胡瓜/i, '🥒'],
    [/なす|ナス|茄子/i, '🍆'],
    [/ピーマン|ししとう|唐辛子|とうがらし|パプリカ/i, '🌶️'],
    [/キャベツ|レタス|白菜|はくさい|ほうれん草|ホウレン|小松菜|こまつな|チンゲン|水菜|みずな|春菊/i, '🥬'],
    [/ブロッコリ|カリフラワー/i, '🥦'],
    [/にんじん|ニンジン|人参/i, '🥕'],
    [/たまねぎ|タマネギ|玉ねぎ|ねぎ|ネギ/i, '🧅'],
    [/にんにく|ニンニク/i, '🧄'],
    [/じゃがいも|ジャガイモ|馬鈴薯|さつまいも|サツマイモ|里芋|さといも/i, '🥔'],
    [/とうもろこし|トウモロコシ|コーン/i, '🌽'],
    [/えだまめ|枝豆|大豆|いんげん|豆/i, '🫘'],
    [/いちご|イチゴ|苺/i, '🍓'],
    [/ぶどう|ブドウ|葡萄/i, '🍇'],
    [/すいか|スイカ|西瓜/i, '🍉'],
    [/メロン/i, '🍈'],
    [/もも|モモ|桃/i, '🍑'],
    [/りんご|リンゴ|林檎/i, '🍎'],
    [/みかん|ミカン|柑橘|オレンジ|ゆず|レモン/i, '🍊'],
    [/キウイ/i, '🥝'],
    [/アボカド/i, '🥑'],
    [/きのこ|シイタケ|しいたけ|マッシュルーム/i, '🍄'],
    [/米|稲|いね|もみ/i, '🌾'],
    [/花|バラ|菊|きく/i, '🌸']
];

window.guessCropIconFromName_ = (cropName) => {
    const n = String(cropName || '').trim();
    if (!n || n === '共通' || n === '__common__') return '🌿';
    const rules = Array.isArray(window.CROP_ICON_NAME_RULES_) ? window.CROP_ICON_NAME_RULES_ : [];
    for (let i = 0; i < rules.length; i++) {
        if (rules[i][0].test(n)) return rules[i][1];
    }
    return '🌱';
};

window.suggestCropIconsFromName_ = (cropName) => {
    const n = String(cropName || '').trim();
    const out = [];
    const seen = new Set();
    const push = (ic) => {
        const icon = String(ic || '').trim();
        if (!icon || seen.has(icon)) return;
        seen.add(icon);
        out.push(icon);
    };
    if (!n || n === '共通' || n === '__common__') {
        push('🌿');
        return out;
    }
    (window.CROP_ICON_NAME_RULES_ || []).forEach(rule => {
        if (rule[0].test(n)) push(rule[1]);
    });
    push('🌱');
    push('🥬');
    push('🌿');
    return out.slice(0, 8);
};

window.getCropIconEmoji_ = (cropName) => {
    const n = String(cropName || '').trim();
    if (!n || n === '共通' || n === '__common__') return '🌿';
    const hit = (typeof pdlCrops !== 'undefined' && Array.isArray(pdlCrops))
        ? pdlCrops.find(c => c && String(c.name || '').trim() === n)
        : null;
    const stored = hit ? String(hit.icon || '').trim() : '';
    if (stored) return stored;
    return window.guessCropIconFromName_(n);
};

/** 条数・株間(cm)・畝間(cm) → 10aあたり栽植本数（栽培計画 calcCp と同式） */
window.calcCropDensityPer10a_ = (rows, pSpaceCm, rSpaceCm) => {
    const r = Number(rows) || 0;
    const p = Number(pSpaceCm) || 0;
    const ridge = Number(rSpaceCm) || 0;
    if (r <= 0 || p <= 0 || ridge <= 0) return 0;
    const areaPerPlant = (ridge / 100 / r) * (p / 100);
    if (!(areaPerPlant > 0)) return 0;
    return Math.floor(1000 / areaPerPlant);
};

window.readCropPlantingFields_ = (prefix) => {
    const p = String(prefix || 'edit');
    const densEl = document.getElementById(p + '_crop_density');
    const rows = Number(document.getElementById(p + '_crop_rows')?.value || 0) || 0;
    const pSpace = Number(document.getElementById(p + '_crop_pspace')?.value || 0) || 0;
    const rSpace = Number(document.getElementById(p + '_crop_rspace')?.value || 0) || 0;
    const yppRaw = document.getElementById(p + '_crop_yield_per_plant')?.value;
    const ippRaw = document.getElementById(p + '_crop_items_per_pack')?.value;
    const yieldPerPlant = (yppRaw === '' || yppRaw == null) ? '' : (Number(yppRaw) || 0);
    const itemsPerPack = (ippRaw === '' || ippRaw == null) ? '' : (Number(ippRaw) || 0);
    const calc = window.calcCropDensityPer10a_(rows, pSpace, rSpace);
    const fallback = Number(densEl?.getAttribute('data-fallback') || densEl?.value || 0) || 0;
    const density = calc > 0 ? calc : fallback;
    return { rows, pSpace, rSpace, density, calc, yieldPerPlant, itemsPerPack };
};

window.refreshCropPlantingDensityUi_ = (prefix) => {
    const p = String(prefix || 'edit');
    const { density, calc } = window.readCropPlantingFields_(p);
    const densEl = document.getElementById(p + '_crop_density');
    if (densEl) densEl.value = String(density || 0);
    const label = document.getElementById(p + '_crop_density_label');
    if (label) {
        if (calc > 0) {
            label.textContent = density.toLocaleString('ja-JP') + ' 本/10a';
        } else if (density > 0) {
            label.textContent = density.toLocaleString('ja-JP') + ' 本/10a（手入力の既存値）';
        } else {
            label.textContent = '条数・株間・畝間を入力すると算出されます';
        }
    }
};

window.buildCropPlantingFieldsHtml_ = (prefix, vals) => {
    const p = String(prefix || 'edit');
    const v = vals || {};
    const rows = v.rows != null && v.rows !== '' ? Number(v.rows) || '' : '';
    const pSpace = v.pSpace != null && v.pSpace !== '' ? Number(v.pSpace) || '' : '';
    const rSpace = v.rSpace != null && v.rSpace !== '' ? Number(v.rSpace) || '' : '';
    const calc = window.calcCropDensityPer10a_(rows || 0, pSpace || 0, rSpace || 0);
    const fallback = Number(v.density) || 0;
    const density = calc > 0 ? calc : fallback;
    const densLabel = calc > 0
        ? (density.toLocaleString('ja-JP') + ' 本/10a')
        : (density > 0
            ? (density.toLocaleString('ja-JP') + ' 本/10a（手入力の既存値）')
            : '条数・株間・畝間を入力すると算出されます');
    return `
            <div style="font-size:12px; font-weight:bold; color:#555; margin-top:4px;">栽植設計（10aあたり）</div>
            <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:8px; margin-top:4px;">
                <div>
                    <label class="form-label" style="margin:0 0 4px;">条数</label>
                    <input type="number" id="${p}_crop_rows" class="form-input" style="margin:0; padding:8px;" min="1" step="1" value="${rows}"
                        oninput="refreshCropPlantingDensityUi_('${p}')" placeholder="例: 2">
                </div>
                <div>
                    <label class="form-label" style="margin:0 0 4px;">株間 (cm)</label>
                    <input type="number" id="${p}_crop_pspace" class="form-input" style="margin:0; padding:8px;" min="1" step="any" value="${pSpace}"
                        oninput="refreshCropPlantingDensityUi_('${p}')" placeholder="例: 35">
                </div>
                <div>
                    <label class="form-label" style="margin:0 0 4px;">畝間 (cm)</label>
                    <input type="number" id="${p}_crop_rspace" class="form-input" style="margin:0; padding:8px;" min="1" step="any" value="${rSpace}"
                        oninput="refreshCropPlantingDensityUi_('${p}')" placeholder="例: 150">
                </div>
            </div>
            <input type="hidden" id="${p}_crop_density" value="${density || 0}" data-fallback="${fallback || 0}">
            <div style="background:#e8f5e9; border:1px solid #a5d6a7; border-radius:6px; padding:8px 10px; margin-top:8px; font-size:13px; color:#1b5e20;">
                栽植本数: <b id="${p}_crop_density_label">${densLabel}</b>
            </div>
            <div style="font-size:11px; color:#777; margin-top:4px;">本/10a = 1000 ÷ ((畝間m ÷ 条数) × 株間m)。作業・原価の本数換算に使います。</div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:10px;">
                <div>
                    <label class="form-label" style="margin:0 0 4px;">1苗あたり収量</label>
                    <input type="number" id="${p}_crop_yield_per_plant" class="form-input" style="margin:0; padding:8px;" min="0" step="any"
                        value="${v.yieldPerPlant != null && v.yieldPerPlant !== '' ? Number(v.yieldPerPlant) || '' : ''}" placeholder="例: 1">
                </div>
                <div>
                    <label class="form-label" style="margin:0 0 4px;">1Pあたり入り数</label>
                    <input type="number" id="${p}_crop_items_per_pack" class="form-input" style="margin:0; padding:8px;" min="0" step="any"
                        value="${v.itemsPerPack != null && v.itemsPerPack !== '' ? Number(v.itemsPerPack) || '' : ''}" placeholder="例: 1">
                </div>
            </div>`;
};

window.cropIconBtnStyle_ = (opts) => {
    const o = opts || {};
    const size = o.size || 42;
    const fontSize = o.fontSize || 22;
    const border = o.border || '#E0E0E0';
    const bg = o.bg || '#fff';
    return `width:${size}px; height:${size}px; border-radius:10px; border:2px solid ${border}; background:${bg}; padding:0; margin:0; box-sizing:border-box; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; line-height:1; font-size:${fontSize}px; font-family:"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif;`;
};
window.cropIconBtnInnerHtml_ = (icon) =>
    `<span style="display:block; line-height:1; transform:translateY(-0.5px); pointer-events:none;">${icon}</span>`;

window.buildCropIconPickerHtml_ = (inputId, selectedIcon) => {
    const id = String(inputId || 'crop_icon').trim() || 'crop_icon';
    const cur = String(selectedIcon || '🌱').trim() || '🌱';
    const presets = Array.isArray(window.CROP_ICON_PRESETS_) ? window.CROP_ICON_PRESETS_ : ['🌱'];
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const btns = presets.map(ic => {
        const on = ic === cur;
        const safe = String(ic).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const style = window.cropIconBtnStyle_({
            size: 40, fontSize: 20,
            border: on ? '#2E7D32' : '#E0E0E0',
            bg: on ? '#E8F5E9' : '#fff'
        });
        return `<button type="button" onclick="window.pickCropIconInput_('${esc(id)}','${safe}', true)" style="${style}">${window.cropIconBtnInnerHtml_(ic)}</button>`;
    }).join('');
    return `<input type="hidden" id="${esc(id)}" value="${esc(cur)}" data-manual="0">
    <div style="font-size:12px; color:#555; margin-bottom:4px;">選択中: <span id="${esc(id)}_preview" style="font-size:20px; line-height:1; vertical-align:middle;">${cur}</span></div>
    <div id="${esc(id)}_suggest" style="margin-bottom:8px;"></div>
    <div style="font-size:11px; color:#888; margin-bottom:4px;">すべて</div>
    <div id="${esc(id)}_grid" style="display:flex; flex-wrap:wrap; gap:6px; max-height:140px; overflow-y:auto; padding:2px; align-items:center;">${btns}</div>`;
};

window.pickCropIconInput_ = (inputId, icon, manual) => {
    const id = String(inputId || '').trim();
    const ic = String(icon || '🌱').trim() || '🌱';
    const input = document.getElementById(id);
    const preview = document.getElementById(id + '_preview');
    const grid = document.getElementById(id + '_grid');
    const suggest = document.getElementById(id + '_suggest');
    if (input) {
        input.value = ic;
        if (manual) input.setAttribute('data-manual', '1');
    }
    if (preview) preview.textContent = ic;
    const paint = (box) => {
        if (!box) return;
        box.querySelectorAll('button').forEach(btn => {
            const on = String(btn.getAttribute('data-icon') || btn.textContent || '').trim() === ic;
            btn.style.border = on ? '2px solid #2E7D32' : '2px solid #E0E0E0';
            btn.style.background = on ? '#E8F5E9' : '#fff';
        });
    };
    paint(grid);
    paint(suggest);
};

window.refreshCropIconSuggestions_ = (inputId, cropName) => {
    const id = String(inputId || '').trim();
    const suggestBox = document.getElementById(id + '_suggest');
    const input = document.getElementById(id);
    if (!suggestBox) return;
    const suggestions = window.suggestCropIconsFromName_(cropName);
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const cur = String((input && input.value) || '').trim() || '🌱';
    const manual = input && input.getAttribute('data-manual') === '1';
    if (!String(cropName || '').trim()) {
        suggestBox.innerHTML = '<div style="font-size:11px; color:#888;">作物名を入れると候補が出ます</div>';
        return;
    }
    suggestBox.innerHTML = `<div style="font-size:11px; font-weight:bold; color:#2E7D32; margin-bottom:4px;">名前からの候補</div>
    <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">${suggestions.map(ic => {
        const on = ic === cur;
        const safe = String(ic).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const style = window.cropIconBtnStyle_({
            size: 44, fontSize: 22,
            border: on ? '#2E7D32' : '#A5D6A7',
            bg: on ? '#E8F5E9' : '#F1F8E9'
        });
        return `<button type="button" data-icon="${esc(ic)}" onclick="window.pickCropIconInput_('${esc(id)}','${safe}', true)" style="${style}">${window.cropIconBtnInnerHtml_(ic)}</button>`;
    }).join('')}</div>`;
    if (!manual && suggestions[0]) window.pickCropIconInput_(id, suggestions[0], false);
};

window.bindCropNameToIconSuggestions_ = (nameInputId, iconInputId) => {
    const nameEl = document.getElementById(nameInputId);
    if (!nameEl) return;
    const run = () => window.refreshCropIconSuggestions_(iconInputId, nameEl.value);
    nameEl.addEventListener('input', run);
    run();
};

/** 県から産地の初期候補を返す（手動変更可） */
function suggestClimateFromPrefecture(pref) {
    const warm = ['沖縄県', '鹿児島県', '宮崎県', '熊本県', '長崎県', '佐賀県', '福岡県', '大分県', '高知県', '愛媛県', '香川県', '徳島県', '山口県', '広島県', '岡山県', '和歌山県', '三重県', '静岡県', '愛知県', '千葉県', '神奈川県', '東京都', '大阪府', '兵庫県', '京都府', '滋賀県', '奈良県'];
    const cool = ['北海道', '青森県', '岩手県', '秋田県', '山形県', '福島県', '長野県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '群馬県', '栃木県'];
    if (cool.includes(pref)) return '高冷地';
    if (warm.includes(pref)) return '暖地';
    if (pref) return '一般地';
    return '';
}

function buildPrefectureOptionsHtml(selected) {
    return '<option value="">県を選択</option>' + JP_PREFECTURES.map(p =>
        `<option value="${p}" ${p === selected ? 'selected' : ''}>${p}</option>`
    ).join('');
}

function parseLocationClimates(val) {
    if (Array.isArray(val)) return val.map(v => String(v || '').trim()).filter(Boolean);
    const s = String(val || '').trim();
    if (!s) return [];
    return s.split(/[,、\/／|｜]/).map(v => v.trim()).filter(Boolean);
}

function buildClimateCheckboxesHtml(prefix, selected) {
    const selectedSet = new Set(parseLocationClimates(selected));
    return `<div id="${prefix}_location_climates" style="display:flex; flex-wrap:wrap; gap:8px 12px; padding:6px 8px; background:#fff; border:1px solid #ccc; border-radius:4px;">` +
        CP_CLIMATE_OPTIONS.map(c => {
            const checked = selectedSet.has(c) ? 'checked' : '';
            return `<label style="font-size:13px; display:flex; align-items:center; gap:4px; cursor:pointer; white-space:nowrap;">
                <input type="checkbox" class="${prefix}_climate_cb" value="${c}" ${checked}>${c}
            </label>`;
        }).join('') +
        `</div>
        <div style="font-size:11px; color:#666; margin-top:2px;">※複数選択可（栽培計画で一致する品種・作型を読み込みます）</div>`;
}

function getSelectedLocationClimates(prefix) {
    return Array.from(document.querySelectorAll(`.${prefix}_climate_cb:checked`)).map(el => el.value);
}

function setLocationClimateCheckboxes(prefix, climates) {
    const selected = new Set(parseLocationClimates(climates));
    document.querySelectorAll(`.${prefix}_climate_cb`).forEach(cb => {
        cb.checked = selected.has(cb.value);
    });
}

function buildCityOptionsHtml(pref, selected) {
    const cities = (jpCitiesByPref && pref && Array.isArray(jpCitiesByPref[pref])) ? jpCitiesByPref[pref] : [];
    let html = '<option value="">市を選択</option>';
    cities.forEach(c => {
        html += `<option value="${c}" ${c === selected ? 'selected' : ''}>${c}</option>`;
    });
    html += `<option value="custom" ${selected && cities.indexOf(selected) === -1 && selected !== '' ? 'selected' : ''}>その他(手入力)</option>`;
    return html;
}

function ensureJpCitiesLoaded() {
    if (jpCitiesByPref) return Promise.resolve(jpCitiesByPref);
    if (jpCitiesLoadPromise) return jpCitiesLoadPromise;

    try {
        const cached = localStorage.getItem(JP_CITIES_CACHE_KEY);
        if (cached) {
            jpCitiesByPref = JSON.parse(cached);
            return Promise.resolve(jpCitiesByPref);
        }
    } catch (e) { }

    jpCitiesLoadPromise = fetch(JP_CITIES_API_URL)
        .then(res => {
            if (!res.ok) throw new Error('市区町村データの取得に失敗しました');
            return res.json();
        })
        .then(data => {
            jpCitiesByPref = data || {};
            try { localStorage.setItem(JP_CITIES_CACHE_KEY, JSON.stringify(jpCitiesByPref)); } catch (e) { }
            return jpCitiesByPref;
        })
        .catch(err => {
            console.warn(err);
            jpCitiesByPref = jpCitiesByPref || {};
            return jpCitiesByPref;
        })
        .finally(() => { jpCitiesLoadPromise = null; });

    return jpCitiesLoadPromise;
}

function syncLocationCityCustomVisibility(prefix) {
    const citySel = document.getElementById(prefix + '_location_city');
    const cityCustom = document.getElementById(prefix + '_location_city_custom');
    if (!citySel || !cityCustom) return;
    if (citySel.value === 'custom') {
        cityCustom.style.display = 'block';
        cityCustom.focus();
    } else {
        cityCustom.style.display = 'none';
        if (citySel.value) cityCustom.value = '';
    }
}

function getLocationCityValue(prefix) {
    const citySel = document.getElementById(prefix + '_location_city');
    const cityCustom = document.getElementById(prefix + '_location_city_custom');
    if (!citySel) return (cityCustom && cityCustom.value.trim()) || '';
    if (citySel.value === 'custom') return (cityCustom && cityCustom.value.trim()) || '';
    return citySel.value || '';
}

function populateLocationCitySelect(prefix, pref, selectedCity) {
    const citySel = document.getElementById(prefix + '_location_city');
    const cityCustom = document.getElementById(prefix + '_location_city_custom');
    if (!citySel) return;

    const cities = (jpCitiesByPref && pref && Array.isArray(jpCitiesByPref[pref])) ? jpCitiesByPref[pref] : [];
    const isCustom = selectedCity && cities.indexOf(selectedCity) === -1;
    citySel.innerHTML = buildCityOptionsHtml(pref, isCustom ? '' : (selectedCity || ''));
    if (isCustom) {
        citySel.value = 'custom';
        if (cityCustom) {
            cityCustom.style.display = 'block';
            cityCustom.value = selectedCity;
        }
    } else {
        if (cityCustom) {
            cityCustom.style.display = 'none';
            cityCustom.value = '';
        }
    }
}

function locationFormPrefix_(sel) {
    const id = sel && sel.id ? String(sel.id) : '';
    const matched = id.match(/^(.*)_location_(?:pref|city)$/);
    if (matched && matched[1]) return matched[1];
    return id.indexOf('edit_') === 0 ? 'edit' : 'add';
}

window.onLocationPrefChange = function (sel) {
    const prefix = locationFormPrefix_(sel);
    const currentClimates = getSelectedLocationClimates(prefix);
    if (currentClimates.length === 0) {
        const suggested = suggestClimateFromPrefecture(sel.value);
        if (suggested) setLocationClimateCheckboxes(prefix, [suggested]);
    }

    const citySel = document.getElementById(prefix + '_location_city');
    if (citySel) citySel.innerHTML = '<option value="">読込中...</option>';

    ensureJpCitiesLoaded().then(() => {
        populateLocationCitySelect(prefix, sel.value, '');
    });
};

window.onLocationCityChange = function (sel) {
    const prefix = locationFormPrefix_(sel);
    syncLocationCityCustomVisibility(prefix);
};
let pdlCrops = [], pdlWorkMaster = [], pdlTools = [], pdlMaterials = [], pdlPesticides = [], pdlFertilizers = [], pdlCropChemPlans = [], pdlCostItems = [], pdlCropCostPlans = [], pdlCropWorkPlans = [], pdlNurseryLocations = [], pdlCropCultSettings = [], pdlWorkCategories = [], pdlMachineTypes = [], pdlMachineGroups = [], pdlHitchTypes = [], pdlMachineMakers = [], pdlContainers = [], pdlContainerNames = [], pdlContentUnits = [], pdlInspections = [];
let mapInitPromise, resolveMapInit;
mapInitPromise = new Promise((resolve) => { resolveMapInit = resolve; });

function parseMapDeepLinkFromSearch(search) {
    const urlParams = new URLSearchParams(search || window.location.search);
    let lat = parseFloat(urlParams.get('lat'));
    let lng = parseFloat(urlParams.get('lng'));
    const q = urlParams.get('q');
    if ((isNaN(lat) || isNaN(lng)) && q) {
        const qMatch = String(q).match(/^(-?\d+\.?\d*),(-?\d+\.?\d*)$/);
        if (qMatch) {
            lat = parseFloat(qMatch[1]);
            lng = parseFloat(qMatch[2]);
        }
    }
    const zoomRaw = parseInt(urlParams.get('zoom') || '', 10);
    const openCad = urlParams.get('openCad');
    const shouldOpenCad = openCad && (openCad === '1' || openCad === 'true' || openCad === 'cad');
    const fieldIdParam = urlParams.get('fieldId');
    const idParam = urlParams.get('id');
    const targetFieldId = fieldIdParam || (!shouldOpenCad && idParam ? idParam : null);
    const fromBulkMemoRaw = urlParams.get('fromBulkMemo');
    const fromBulkMemo = !!(fromBulkMemoRaw && (fromBulkMemoRaw === '1' || fromBulkMemoRaw === 'true'));
    const fromWorkerMapSelectRaw = urlParams.get('fromWorkerMapSelect');
    const fromWorkerMapSelect = !!(fromWorkerMapSelectRaw && (fromWorkerMapSelectRaw === '1' || fromWorkerMapSelectRaw === 'true'));
    return {
        lat: isNaN(lat) ? null : lat,
        lng: isNaN(lng) ? null : lng,
        zoom: isNaN(zoomRaw) ? 18 : zoomRaw,
        fieldId: targetFieldId,
        openCad: !!shouldOpenCad,
        cadFieldId: targetFieldId,
        fromBulkMemo: fromBulkMemo,
        fromWorkerMapSelect: fromWorkerMapSelect,
        action: urlParams.get('action'),
        startDraw: urlParams.get('startDraw') || urlParams.get('mode') || urlParams.get('regMode'),
        sharedText: [urlParams.get('title'), urlParams.get('text'), urlParams.get('url')].filter(Boolean).join(' ')
    };
}

let pendingMapDeepLink = null;
try {
    if (typeof window !== 'undefined' && window.location && window.location.search) {
        pendingMapDeepLink = parseMapDeepLinkFromSearch(window.location.search);
        if (pendingMapDeepLink && pendingMapDeepLink.fromBulkMemo) {
            window._cadOpenedFromBulkMemo = true;
        }
        if (pendingMapDeepLink && pendingMapDeepLink.fromWorkerMapSelect) {
            window._openedFromWorkerMapSelect = true;
        }
    }
} catch (e) { pendingMapDeepLink = null; }

window._adminLoginConfirmed = false;
window._pendingCadOpenAfterLogin_ = null;

window.isAdminAuthenticatedForCad_ = () => {
    if (window._adminLoginConfirmed) return true;
    try {
        const role = localStorage.getItem('passionMapUserRole') || '';
        const adminId = localStorage.getItem('pMapAdminId') || localStorage.getItem('passionMapUserId') || '';
        const adminName = localStorage.getItem('pMapAdminName') || localStorage.getItem('passionMapUserName') || '';
        // キャッシュ起動中でも、管理者として保存済みの場合のみ許可
        if (window._adminCacheSessionActive && role === '管理者' && adminId && adminName) {
            return true;
        }
    } catch (e) { }
    return false;
};

window.showAdminLoginForCad_ = (msg) => {
    try {
        const loginScreen = document.getElementById('loginScreen');
        if (loginScreen) loginScreen.style.display = 'flex';
        const err = document.getElementById('loginError');
        if (err) err.innerText = msg || '⛔ 畝CADを開くには管理者ログインが必要です';
        // 作業員資格情報が入っていても、管理者PWを優先してフォームを戻す
        if (typeof restoreAdminLoginForm === 'function') restoreAdminLoginForm();
    } catch (e) { }
};

window.queueCadOpenAfterAdminLogin_ = (fieldId, fromBulkMemo) => {
    window._pendingCadOpenAfterLogin_ = {
        fieldId: String(fieldId || ''),
        fromBulkMemo: !!fromBulkMemo
    };
    window.showAdminLoginForCad_('⛔ 畝CADを開くには管理者としてログインしてください');
};

window.flushPendingCadOpenAfterLogin_ = () => {
    const pending = window._pendingCadOpenAfterLogin_;
    if (!pending || !pending.fieldId) return;
    if (!window.isAdminAuthenticatedForCad_()) return;
    window._pendingCadOpenAfterLogin_ = null;
    window._cadOpenedFromBulkMemo = !!pending.fromBulkMemo;
    const openNow = () => {
        if (typeof window.openCadRegistry === 'function') {
            window.openCadRegistry(pending.fieldId, { fromBulkMemo: !!pending.fromBulkMemo });
        } else if (typeof window.openCADMode === 'function') {
            window.openCADMode(pending.fieldId);
        }
    };
    // 圃場データ到着待ち
    const tryOpen = (attempt) => {
        if (typeof loadedPolygons !== 'undefined' && loadedPolygons[pending.fieldId]) {
            openNow();
            return;
        }
        if (attempt < 80) setTimeout(() => tryOpen(attempt + 1), 200);
        else openNow();
    };
    tryOpen(0);
};

window.requireAdminLoginForCad_ = (fieldId, fromBulkMemo) => {
    if (window.isAdminAuthenticatedForCad_()) return true;
    window.queueCadOpenAfterAdminLogin_(fieldId, fromBulkMemo);
    return false;
};

if (!window._openCadFieldMsgBound_) {
    window._openCadFieldMsgBound_ = true;
    window.addEventListener('message', (ev) => {
        const data = ev && ev.data;
        if (!data) return;
        if (data.type === 'openAdminRegMode') {
            window._openedFromWorkerMapSelect = !!data.fromWorkerMapSelect;
            if (typeof window.openAdminRegModeFromWorker_ === 'function') {
                window.openAdminRegModeFromWorker_(data);
            }
            return;
        }
        if (data.type !== 'openCadField') return;
        if (Object.prototype.hasOwnProperty.call(data, 'fromBulkMemo')) {
            window._cadOpenedFromBulkMemo = !!data.fromBulkMemo;
        }
        const fieldId = data.fieldId;
        if (!fieldId) return;
        if (!window.requireAdminLoginForCad_(fieldId, !!window._cadOpenedFromBulkMemo)) return;
        if (typeof window.openCadRegistry === 'function') {
            window.openCadRegistry(fieldId, { fromBulkMemo: !!window._cadOpenedFromBulkMemo });
        } else if (typeof window.openCADMode === 'function') {
            window.openCADMode(fieldId);
        }
    });
}

window.openAdminRegModeFromWorker_ = (opts) => {
    opts = opts || {};
    try {
        const cadOv = document.getElementById('cadOverlay');
        if (cadOv && cadOv.style.display !== 'none') {
            if (typeof window.closeCADMode === 'function') window.closeCADMode({ force: true });
            else cadOv.style.display = 'none';
        }
    } catch (e) { }
    try {
        const m = document.getElementById('modal');
        if (m) m.style.display = 'none';
    } catch (e) { }
    const lat = parseFloat(opts.lat);
    const lng = parseFloat(opts.lng);
    const zoom = parseInt(opts.zoom, 10) || 18;
    if (map && !isNaN(lat) && !isNaN(lng)) {
        map.setCenter({ lat, lng });
        map.setZoom(zoom);
    }
    const raw = String(opts.regMode || opts.startDraw || 'draw').trim();
    const mode = (raw === '1' || raw === 'true') ? 'draw' : raw;
    setTimeout(() => {
        if (typeof window.pickAdminRegPlus_ === 'function') {
            window.pickAdminRegPlus_(mode);
        }
    }, 250);
};

let mapDeepLinkUrlCleared = false;
let deepLinkFieldHandled = false;

function clearMapDeepLinkFromUrl() {
    if (mapDeepLinkUrlCleared) return;
    mapDeepLinkUrlCleared = true;
    try { window.history.replaceState(null, null, window.location.pathname); } catch (e) { }
}

function buildFieldShareUrl(id, centerLat, centerLng) {
    // Google Maps 公式の search URL（開いた瞬間にピン＆ズームされやすい）
    if (centerLat && centerLng) {
        return `https://maps.google.com/?q=${centerLat},${centerLng}`;
    }
    return `${window.location.origin}${window.location.pathname}?fieldId=${encodeURIComponent(id)}`;
}

function flyMapToDeepLinkPosition(lat, lng, zoom, withMarker) {
    if (!map || lat == null || lng == null || isNaN(lat) || isNaN(lng)) return;
    const pos = { lat, lng };
    map.setCenter(pos);
    map.setZoom(zoom || 18);
    if (withMarker) {
        if (window.sharedLocationMarker) window.sharedLocationMarker.setMap(null);
        window.sharedLocationMarker = new google.maps.Marker({
            position: pos, map: map,
            icon: { path: google.maps.SymbolPath.BACKWARD_CLOSED_ARROW, scale: 6, fillColor: '#9C27B0', fillOpacity: 1, strokeColor: 'white', strokeWeight: 2 },
            zIndex: 9999, animation: google.maps.Animation.DROP
        });
    }
}

function tryFocusFieldById(fieldId, attempt) {
    if (deepLinkFieldHandled || !fieldId || !map) return;
    const p = loadedPolygons[fieldId];
    if (p) {
        deepLinkFieldHandled = true;
        if (p.marker && typeof p.marker.getPosition === 'function' && p.marker.getPosition()) {
            map.setCenter(p.marker.getPosition());
            map.setZoom(18);
        } else if (p.polygon && typeof p.polygon.getPath === 'function') {
            const bounds = new google.maps.LatLngBounds();
            const path = p.polygon.getPath();
            if (path && typeof path.getArray === 'function') {
                path.getArray().forEach(pt => bounds.extend(pt));
                map.fitBounds(bounds);
            }
        }
        setTimeout(() => {
            if (typeof window.openM === 'function') window.openM(fieldId);
        }, 200);
        return;
    }
    if ((attempt || 0) < 80) {
        setTimeout(() => tryFocusFieldById(fieldId, (attempt || 0) + 1), 200);
    }
}

function normalizeMapLinkText_(text) {
    const s = String(text || '').trim();
    if (!s) return '';
    const http = s.match(/https?:\/\/\S+/i);
    if (http) return http[0].replace(/[)\]>,.，。]+$/, '');
    const bare = s.match(/(?:maps\.app\.goo\.gl|goo\.gl|maps\.google\.[a-z.]+|www\.google\.[a-z.]+\/maps|google\.[a-z.]+\/maps)\/\S+/i);
    if (bare) return 'https://' + bare[0].replace(/[)\]>,.，。]+$/, '');
    return '';
}

function looksLikeMapLocationShare_(raw) {
    if (typeof window.looksLikeMapLocationShare_ === 'function' && window.looksLikeMapLocationShare_ !== looksLikeMapLocationShare_) {
        try { return !!window.looksLikeMapLocationShare_(raw); } catch (e) { }
    }
    const s = String(raw || '').trim();
    if (!s) return false;
    if (/[?&](?:p|s)=[A-Za-z0-9\-_]+/.test(s)) return true;
    if (/[?&](?:lat|lng)=(-?\d+\.?\d*)/i.test(s)) return true;
    if (/豚糞/.test(s) && /(-?\d+\.\d+)/.test(s)) return true;
    if (/https?:\/\/\S*(?:maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.|google\.[^\s\/]+\/maps|maps\.apple\.com|map\.yahoo\.co\.jp)/i.test(s)) return true;
    if (/(?:^|\s)(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(s)) return true;
    if (/@(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/.test(s)) return true;
    if (/\d+°\d+'[\d.]+"[NS]/i.test(s)) return true;
    const m = s.match(/(?:^|[^\d\-])(-?\d{1,2}\.\d{3,})\s*[,，]\s*(-?\d{1,3}\.\d{3,})(?:[^\d]|$)/);
    if (m) {
        const lat = parseFloat(m[1]);
        const lng = parseFloat(m[2]);
        if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) return true;
    }
    return false;
}
window.looksLikeMapLocationShare_ = looksLikeMapLocationShare_;

async function applySharedTextMapDeepLink(sharedText, opts) {
    opts = opts || {};
    const flyOnly = !!opts.flyOnly;
    if (!sharedText || !map) return;
    let shareLat = null, shareLng = null;
    let finalExpandedUrl = "";
    try {
        sharedText = decodeURIComponent(String(sharedText).replace(/\+/g, ' '));
        if (/%[0-9A-Fa-f]{2}/.test(sharedText)) sharedText = decodeURIComponent(sharedText);
    } catch (e) { }
    sharedText = String(sharedText || '').replace(/%2C/gi, ',');

    const matchURL = sharedText.match(/@(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/)
        || sharedText.match(/[?&](?:q|query|ll|center)=(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/)
        || sharedText.match(/[?&](?:q|query|ll|center)=(-?\d+\.\d+)%2C(-?\d+\.\d+)/i)
        || sharedText.match(/[?&]lat=(-?\d+\.\d+)&(?:amp;)?lng=(-?\d+\.\d+)/i)
        || sharedText.match(/place\/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/)
        || sharedText.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    const matchDMS = sharedText.match(/(\d+)°(\d+)'([\d.]+)"N\s*(\d+)°(\d+)'([\d.]+)"E/);
    const matchDec = sharedText.match(/(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/);

    if (matchURL) { shareLat = parseFloat(matchURL[1]); shareLng = parseFloat(matchURL[2]); }
    else if (matchDMS) {
        shareLat = parseInt(matchDMS[1]) + parseInt(matchDMS[2]) / 60 + parseFloat(matchDMS[3]) / 3600;
        shareLng = parseInt(matchDMS[4]) + parseInt(matchDMS[5]) / 60 + parseFloat(matchDMS[6]) / 3600;
    }
    else if (matchDec) { shareLat = parseFloat(matchDec[1]); shareLng = parseFloat(matchDec[2]); }

    if (!shareLat || !shareLng) {
        const shortUrlMatch = sharedText.match(/https?:\/\/[^\s]+/);
        if (shortUrlMatch) {
            try {
                const result = await callGAS('getMapCoordinates', { url: shortUrlMatch[0] });
                if (result && result.success) {
                    shareLat = result.lat;
                    shareLng = result.lng;
                } else if (result && !result.success && result.expandedUrl) {
                    finalExpandedUrl = result.expandedUrl;
                    const placeMatch = result.expandedUrl.match(/\/maps\/place\/([^/?]+)/) || result.expandedUrl.match(/\/maps\/search\/([^/?]+)/) || result.expandedUrl.match(/\/maps\/\?q=([^&]+)/);
                    if (placeMatch) {
                        let addressText = decodeURIComponent(placeMatch[1]).replace(/\+/g, ' ');
                        if (addressText.indexOf('%') !== -1) addressText = decodeURIComponent(addressText);
                        const msgEl = document.getElementById('customAlertMessage');
                        if (msgEl) msgEl.innerText = `🔍 住所/施設名「${addressText}」を検索中...`;
                        const loc = await new Promise(resolve => {
                            new google.maps.Geocoder().geocode({ address: addressText }, (results, status) => {
                                resolve(status === 'OK' ? results[0].geometry.location : null);
                            });
                        });
                        if (loc) { shareLat = loc.lat(); shareLng = loc.lng(); }
                    }
                }
            } catch (e) { console.warn("短縮URLの展開に失敗", e); }
        }
    }

    if (shareLat && shareLng) {
        const alertModal = document.getElementById('customAlertModal');
        if (alertModal) alertModal.style.display = 'none';
        flyMapToDeepLinkPosition(shareLat, shareLng, 18, true);
        const sharedPos = new google.maps.LatLng(shareLat, shareLng);
        let foundHojoId = null;
        if (google.maps.geometry && google.maps.geometry.poly) {
            for (let id in loadedPolygons) {
                const p = loadedPolygons[id];
                if (!p.isMarker && p.polygon && google.maps.geometry.poly.containsLocation(sharedPos, p.polygon)) {
                    foundHojoId = id; break;
                }
            }
        }
        if (foundHojoId) {
            if (flyOnly && typeof showAdminSyncToast === 'function') {
                showAdminSyncToast('📍 この場所の圃場を開きます', 'ok');
            } else {
                customAlert("📍 既存の圃場が見つかりました！");
            }
            setTimeout(() => {
                document.getElementById('btnViewMode').click();
                openM(foundHojoId);
            }, flyOnly ? 300 : 600);
        } else if (flyOnly) {
            if (typeof showAdminSyncToast === 'function') showAdminSyncToast('📍 この場所へ移動しました', 'ok');
        } else {
            customAlert("📍 ここには圃場登録がありません。\n新規登録モードに切り替えます。");
            setTimeout(() => {
                document.getElementById('btnDrawMode').click();
            }, 800);
        }
    } else if (flyOnly) {
        if (typeof showAdminSyncToast === 'function') showAdminSyncToast('座標を読み取れませんでした。住所で検索するか、別のURLを試してください', 'error');
    } else {
        const debugText = finalExpandedUrl ? "\n(展開後: " + finalExpandedUrl + ")" : "";
        customAlert("📍 座標を取得できませんでした。\n手動で検索するか、地図上で場所を探してください。" + debugText);
    }
}

function applyPendingMapDeepLink() {
    if (!map || !pendingMapDeepLink) return;
    const link = pendingMapDeepLink;
    const hasCoords = link.lat != null && link.lng != null;
    const hasField = !!link.fieldId;
    let hasShared = !!link.sharedText;
    const rawStartMode = String(link.startDraw || '').trim();
    const shouldAutoStartDraw = rawStartMode && (rawStartMode === '1' || rawStartMode === 'true' || rawStartMode === 'draw');
    const shouldAutoStartOtherReg = rawStartMode && ['marker', 'marker_child', 'marker_parent', 'location', 'viewpoint'].includes(rawStartMode);

    // 通常メッセージは住所処理せず、作業画面のメッセージ受信へ渡す
    if (hasShared && !hasCoords && !hasField && !looksLikeMapLocationShare_(link.sharedText)) {
        clearMapDeepLinkFromUrl();
        pendingMapDeepLink = null;
        try {
            const params = new URLSearchParams();
            params.set('text', String(link.sharedText || '').trim());
            window.location.replace('worker.html?' + params.toString());
        } catch (e) {
            window.location.replace('worker.html');
        }
        return;
    }
    if (hasShared && !looksLikeMapLocationShare_(link.sharedText) && !hasCoords) {
        hasShared = false;
    }

    if (!hasCoords && !hasField && !hasShared && !link.openCad && !shouldAutoStartDraw && !shouldAutoStartOtherReg) return;

    clearMapDeepLinkFromUrl();

    if (link.fromWorkerMapSelect && (shouldAutoStartDraw || shouldAutoStartOtherReg)) {
        window._openedFromWorkerMapSelect = true;
        window.openAdminRegModeFromWorker_({
            regMode: shouldAutoStartDraw ? 'draw' : rawStartMode,
            lat: link.lat,
            lng: link.lng,
            zoom: link.zoom
        });
        return;
    }

    if (shouldAutoStartOtherReg) {
        if (hasCoords) flyMapToDeepLinkPosition(link.lat, link.lng, link.zoom, false);
        setTimeout(() => {
            if (typeof window.pickAdminRegPlus_ === 'function') window.pickAdminRegPlus_(rawStartMode);
        }, 300);
        return;
    }

    if (shouldAutoStartDraw && link.action !== 'draw') {
        setTimeout(() => {
            const btn = document.getElementById('btnDrawMode');
            if (btn) btn.click();
        }, 300);
    }

    if (link.openCad && link.cadFieldId) {
        const cadFieldId = link.cadFieldId;
        window._cadOpenedFromBulkMemo = !!link.fromBulkMemo;
        if (window.requireAdminLoginForCad_(cadFieldId, !!link.fromBulkMemo)) {
            const tryOpenCad = (attempt) => {
                if (loadedPolygons[cadFieldId] && typeof window.openCadRegistry === 'function') {
                    window.openCadRegistry(cadFieldId, { fromBulkMemo: !!link.fromBulkMemo });
                    return;
                }
                if (loadedPolygons[cadFieldId] && typeof window.openCADMode === 'function') {
                    window.openCADMode(cadFieldId);
                    return;
                }
                if (attempt < 80) setTimeout(() => tryOpenCad(attempt + 1), 200);
            };
            tryOpenCad(0);
        }
        // 未ログイン時は queueCadOpenAfterAdminLogin_ 済み。ログイン後に開く
    }

    if (hasCoords) {
        flyMapToDeepLinkPosition(link.lat, link.lng, link.zoom, link.action === 'draw');
        if (link.action === 'draw') {
            setTimeout(() => {
                const btn = document.getElementById('btnDrawMode');
                if (btn) btn.click();
                customAlert("📍 作業員からの引き継ぎが完了しました。\n圃場を描画して登録してください。");
            }, 400);
        }
    }

    if (hasField) {
        tryFocusFieldById(link.fieldId, 0);
    } else if (hasShared && !hasCoords) {
        customAlert("🔍 URLを解析中です...");
        applySharedTextMapDeepLink(link.sharedText);
    }
}

let pendingInitData = null; // 地図準備前に届いた初期データ（地図完成後に必ず描画）
let initDataLoadStarted = false;
let latestUserPos = null;
let customDrawingMode = null; let customDrawingPath = []; let customDrawingPolyline = null; let customDrawingPolygon = null;
let customDrawingMarkers = []; let customDrawingLabelMarker = null;

const pinCursor = "url('data:image/svg+xml;charset=UTF-8,<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"32\" height=\"32\" viewBox=\"0 0 24 24\"><path fill=\"%23d32f2f\" stroke=\"%23ffffff\" stroke-width=\"1.5\" d=\"M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z\"/></svg>') 16 32, crosshair";
window.isAdminMapSelecting = false; window.tempLinkedSigns = []; window.editingTargetForLink = null; window.isReturningFromLinkSelect = false;

const adminStatusColors = {}; const adminPalette = ['#4CAF50', '#2196F3', '#FF9800', '#E91E63', '#00BCD4', '#8BC34A', '#795548', '#3F51B5']; let adminColorIdx = 0;
function getAdminColor(statusStr) { if (!statusStr || statusStr.includes('未使用')) return '#9E9E9E'; if (adminStatusColors[statusStr]) return adminStatusColors[statusStr]; const color = adminPalette[adminColorIdx % adminPalette.length]; adminStatusColors[statusStr] = color; adminColorIdx++; return color; }

// 🌟修正：チェックボックス付きのスマートなアラート機能に進化！
window.customAlert = (msg, tutorialKey = null) => {
    // もし過去に「表示しない」にチェックを入れていたら、何もしないでスキップ！
    if (tutorialKey && localStorage.getItem('hide_tutorial_' + tutorialKey) === 'true') return;

    document.getElementById('customAlertMessage').innerText = msg;
    const wrapper = document.getElementById('tutorialCheckboxWrapper');
    const checkbox = document.getElementById('dontShowAgainCheckbox');

    if (wrapper) {
        if (tutorialKey) {
            wrapper.style.display = 'block'; // チュートリアル用の鍵があればチェックボックスを出す
            checkbox.checked = false;
        } else {
            wrapper.style.display = 'none';  // 普通のエラー警告などの場合は隠す
        }
    }

    document.getElementById('customAlertModal').style.display = 'flex';
    document.getElementById('customAlertOk').onclick = () => {
        // OKを押したときにチェックが入っていたら、ブラウザに記憶させる！
        if (tutorialKey && checkbox && checkbox.checked) {
            localStorage.setItem('hide_tutorial_' + tutorialKey, 'true');
        }
        document.getElementById('customAlertModal').style.display = 'none';
    };
};
window.customPrompt = (msg, defaultValue = '') => { return new Promise(resolve => { document.getElementById('customPromptMessage').innerText = msg; document.getElementById('customPromptInput').value = defaultValue; document.getElementById('customPromptModal').style.display = 'flex'; document.getElementById('customPromptInput').focus(); document.getElementById('customPromptOk').onclick = () => { document.getElementById('customPromptModal').style.display = 'none'; resolve(document.getElementById('customPromptInput').value); }; document.getElementById('customPromptCancel').onclick = () => { document.getElementById('customPromptModal').style.display = 'none'; resolve(null); }; }); };
window.customConfirm = (msg) => { return new Promise(resolve => { document.getElementById('customConfirmMessage').innerText = msg; document.getElementById('customConfirmModal').style.display = 'flex'; document.getElementById('customConfirmOk').onclick = () => { document.getElementById('customConfirmModal').style.display = 'none'; resolve(true); }; document.getElementById('customConfirmCancel').onclick = () => { document.getElementById('customConfirmModal').style.display = 'none'; resolve(false); }; }); };
window.promptLineUrl = async () => {
    // 1. 入力を受け取る（前後の余計な空白は自動で削除）
    const input = await customPrompt("📍 短縮URLを貼り付けてください");
    if (!input) return;
    const targetUrl = input.trim();

    // 2. 最低限のチェック（httpから始まっていなければ弾く）
    if (!targetUrl.startsWith('http')) {
        customAlert("📍 有効なURLを入力してください。");
        return;
    }

    customAlert("🔍 短縮URLを解析して座標を取得しています...");

    try {
        // 3. GASへURLをそのまま投げる
        const result = await callGAS('getMapCoordinates', { url: targetUrl });
        document.getElementById('customAlertModal').style.display = 'none';

        // 4. 解析成功 ＆ 座標が見つかった場合のみピンを刺す
        if (result && result.success && result.lat && result.lng) {
            const sharedPos = new google.maps.LatLng(result.lat, result.lng);
            map.setCenter(sharedPos);
            map.setZoom(18);

            new google.maps.Marker({
                position: sharedPos,
                map: map,
                icon: { path: google.maps.SymbolPath.BACKWARD_CLOSED_ARROW, scale: 6, fillColor: '#9C27B0', fillOpacity: 1, strokeColor: 'white', strokeWeight: 2 },
                zIndex: 9999,
                animation: google.maps.Animation.DROP
            });

            // 🌟ここが賢いポイント：既存の圃場か自動判定！
            let foundHojoId = null;
            if (google.maps.geometry && google.maps.geometry.poly) {
                for (let id in loadedPolygons) {
                    const p = loadedPolygons[id];
                    if (!p.isMarker && p.polygon && google.maps.geometry.poly.containsLocation(sharedPos, p.polygon)) {
                        foundHojoId = id; break;
                    }
                }
            }

            if (foundHojoId) {
                // 🌟あった場合：自動で「閲覧モード」にして詳細を開く！
                customAlert("📍 既存の圃場が見つかりました！");
                setTimeout(() => {
                    document.getElementById('btnViewMode').click(); // 閲覧モードのボタンを押す
                    openM(foundHojoId); // モーダルを開く
                }, 1000);
            } else {
                // 🌟なかった場合：質問せずに自動で「圃場登録モード」にする！
                customAlert("📍 ここには圃場登録がありません。\n新規登録モードに切り替えます。");
                setTimeout(() => {
                    document.getElementById('btnDrawMode').click();
                }, 1200);
            }

        } else {
            // 5. GAS側でエラーになった（座標が見つからなかった）場合
            const errorMsg = result && result.error ? `\n理由: ${result.error}` : "";
            customAlert(`📍 解析エラー${errorMsg}`);
        }

    } catch (e) {
        document.getElementById('customAlertModal').style.display = 'none';
        customAlert("通信エラーが発生しました。デプロイが最新か確認してください。");
    }
};
const iconFunctionMap = { '📦': '倉庫', '⛽': '給油', '🚜': '機械設置場所', '🚁': '機械設置場所', '🚚': '車両設置場所', '🚙': '車両設置場所', '🛠️': '道具管理', '🧰': '道具管理', '🪚': '道具管理', '🚫': '鳥獣害設定-鳥', '🐦': '鳥獣害設定-鳥', '🦌': '鳥獣害設定-シカ', '🐭': '鳥獣害設定-ネズミ', '🐗': '鳥獣害設定-イノシシ', '🐾': '鳥獣害設定' };
/** 看板登録・アイコン変更で共通。ジャンル見出し付きで表示する */
const ADMIN_SIGN_ICON_GROUPS = [
    { label: '案内・注意', tab: '🪧', icons: ['🪧', '⚠️', '🚧', '🚫', '🚩', '📢', '🔒', '📷'] },
    { label: '水・衛生', tab: '💧', icons: ['🚻', '🚰', '⛲', '💧', '🕳️', '🚿', '🧼', '🚮', '🗑️', '♻️'] },
    { label: '車両・農機', tab: '🚜', icons: ['🅿️', '🚗', '🚙', '🚐', '🚚', '🛻', '🚛', '🚜', '🚁', '🚲', '⛽'] },
    { label: '建物・場所', tab: '🏠', icons: ['🏠', '🏪', '🏢', '🏭', '📦', '🧺', '🚪', '⛺'] },
    { label: '道具・整備', tab: '🔧', icons: ['🛠️', '🧰', '🔧', '🔨', '⛏️', '🪓', '🪚', '🔩', '🧲', '⚙️'] },
    { label: '薬品・資材', tab: '🧪', icons: ['🧪', '🧴', '💊', '💉', '🔬', '🛢️', '🪣', '🧹', '🧽'] },
    { label: '作物', tab: '🌱', icons: ['🌱', '🌿', '🪴', '🌾', '🌻', '🍅', '🥕', '🌽', '🍆', '🥬', '🧅', '🧄', '🍓', '🍇', '🍑'] },
    { label: '生き物', tab: '🐓', icons: ['🐓', '🐔', '🐄', '🐖', '🐦', '🦌', '🐗', '🐭', '🐾', '🐝', '🐛'] },
    { label: '設備', tab: '💡', icons: ['❄️', '🧊', '🌡️', '🔥', '🧯', '💡', '🔌', '⚡', '🌀'] },
    { label: 'その他', tab: '📌', icons: ['🪵', '⛰️', '⚓', '⚖️', '✂️', '🔪'] }
];
const ADMIN_SIGN_ICONS = ADMIN_SIGN_ICON_GROUPS.reduce((list, group) => list.concat(group.icons), []);

function renderAdminSignIconPickerHtml_(opts) {
    opts = opts || {};
    const onPick = opts.onPick || 'selectMI';
    const arg0 = opts.arg0 != null ? String(opts.arg0).replace(/\\/g, '\\\\').replace(/'/g, "\\'") : '';
    const pickerId = 'sip' + Math.floor(Math.random() * 1e9);
    let activeIdx = 0;
    if (opts.activeIcon) {
        const found = ADMIN_SIGN_ICON_GROUPS.findIndex((group) => group.icons.indexOf(opts.activeIcon) >= 0);
        if (found >= 0) activeIdx = found;
    }
    const tabs = ADMIN_SIGN_ICON_GROUPS.map((group, i) => {
        const on = i === activeIdx;
        return `<button type="button" class="sign-icon-tab" data-picker="${pickerId}" data-idx="${i}" onclick="switchAdminSignIconTab_(this)" style="flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:72px;padding:7px 8px 5px;margin:0;border:none;border-bottom:3px solid ${on ? '#00695C' : 'transparent'};background:${on ? '#fff' : 'transparent'};color:${on ? '#00695C' : '#546E7A'};cursor:pointer;line-height:1.15;"><span style="font-size:18px;line-height:1;">${group.tab}</span><span style="font-size:11px;font-weight:bold;white-space:nowrap;">${group.label}</span></button>`;
    }).join('');
    const panels = ADMIN_SIGN_ICON_GROUPS.map((group, i) => {
        const cells = group.icons.map((icon) => {
            const click = arg0 ? `${onPick}('${arg0}','${icon}')` : `${onPick}('${icon}')`;
            return `<span class="ib" id="i_${icon}" onclick="${click}" style="cursor:pointer;padding:4px 0;border-radius:4px;line-height:1.1;">${icon}</span>`;
        }).join('');
        return `<div class="sign-icon-panel" data-picker="${pickerId}" data-idx="${i}" style="display:${i === activeIdx ? 'grid' : 'none'};grid-template-columns:repeat(6,1fr);font-size:22px;gap:2px;">${cells}</div>`;
    }).join('');
    return `<div>
        <div style="display:flex;flex-wrap:wrap;gap:0;position:sticky;top:0;z-index:2;background:#ECEFF1;border-bottom:2px solid #CFD8DC;border-radius:8px 8px 0 0;margin-bottom:8px;">${tabs}</div>
        ${panels}
    </div>`;
}

window.switchAdminSignIconTab_ = (btn) => {
    if (!btn) return;
    const picker = btn.getAttribute('data-picker');
    const idx = btn.getAttribute('data-idx');
    document.querySelectorAll('.sign-icon-tab[data-picker="' + picker + '"]').forEach((el) => {
        const on = el.getAttribute('data-idx') === idx;
        el.style.background = on ? '#fff' : 'transparent';
        el.style.color = on ? '#00695C' : '#546E7A';
        el.style.borderBottomColor = on ? '#00695C' : 'transparent';
    });
    document.querySelectorAll('.sign-icon-panel[data-picker="' + picker + '"]').forEach((el) => {
        el.style.display = el.getAttribute('data-idx') === idx ? 'grid' : 'none';
    });
};

const ADMIN_PENDING_SYNC_KEY = 'pMapAdminPendingSync';
const adminSyncQueue_ = [];
let adminSyncRunning_ = false;
const ADMIN_SYNC_GAP_MS = 40;

function showAdminSyncToast(msg, kind) {
    kind = kind || 'info';
    let el = document.getElementById('adminSyncToast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'adminSyncToast';
        el.style.cssText = 'position:fixed;left:50%;bottom:88px;transform:translateX(-50%);z-index:3000000;max-width:90%;padding:12px 18px;border-radius:10px;font-size:13px;font-weight:bold;box-shadow:0 4px 16px rgba(0,0,0,0.25);display:none;text-align:center;line-height:1.4;';
        document.body.appendChild(el);
    }
    el.style.background = kind === 'error' ? '#c62828' : (kind === 'ok' ? '#2e7d32' : '#1565c0');
    el.style.color = '#fff';
    el.textContent = msg;
    el.style.display = 'block';
    el.onclick = () => { el.style.display = 'none'; };
    clearTimeout(window._adminSyncToastTimer);
    const stay = (arguments.length >= 3) ? Number(arguments[2]) : (kind === 'error' ? 8000 : 2800);
    if (stay > 0) {
        window._adminSyncToastTimer = setTimeout(() => {
            if (el) el.style.display = 'none';
        }, stay);
    }
}
window.showAdminSyncToast = showAdminSyncToast;

function takeoverAdminSyncQueue_() {
    const queued = adminSyncQueue_.splice(0);
    queued.forEach((item) => {
        const err = new Error('cancelled');
        err.name = 'AbortError';
        err.cancelled = true;
        item.reject(err);
    });
    ['savePolygon', 'savePolygonBatch', 'updatePolygon', 'deletePolygon', 'deletePolygonBatch', 'splitField'].forEach((action) => {
        try { abortCallGAS(action); } catch (e) { }
    });
}

function enqueueAdminSync_(task) {
    return new Promise((resolve, reject) => {
        adminSyncQueue_.push({ task, resolve, reject });
        drainAdminSyncQueue_();
    });
}

async function drainAdminSyncQueue_() {
    if (adminSyncRunning_) return;
    adminSyncRunning_ = true;
    window._adminSyncActive = true;
    try {
        while (adminSyncQueue_.length) {
            const item = adminSyncQueue_.shift();
            try {
                item.resolve(await item.task());
            } catch (e) {
                item.reject(e);
            }
            if (adminSyncQueue_.length) {
                await new Promise(r => setTimeout(r, ADMIN_SYNC_GAP_MS));
            }
        }
    } finally {
        adminSyncRunning_ = false;
        window._adminSyncActive = false;
    }
}

function newAdminTempId_(prefix) {
    return (prefix || 'tmp') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

function isAdminTempId_(id) {
    return String(id || '').indexOf('tmp_') === 0;
}

function serializeAdminPolygon_(obj) {
    if (!obj) return null;
    let coords = obj.coords;
    try {
        if (obj.polygon && typeof obj.polygon.getPath === 'function') {
            coords = obj.polygon.getPath().getArray().map(pt => ({ lat: pt.lat(), lng: pt.lng() }));
        } else if (obj.isMarker && obj.marker && typeof obj.marker.getPosition === 'function' && obj.marker.getPosition()) {
            const pos = obj.marker.getPosition();
            coords = [{ lat: pos.lat(), lng: pos.lng() }];
        }
    } catch (e) { }
    if (typeof coords === 'string') {
        try { coords = JSON.parse(coords); } catch (e) { return null; }
    }
    if (!Array.isArray(coords) || !coords.length) return null;
    return {
        id: obj.id,
        name: obj.name,
        coords: coords,
        color: obj.color,
        location: obj.location || '',
        condition: obj.condition || '',
        soilType: obj.soilType || '',
        area: obj.area || 0,
        status: obj.status || '',
        toukiId: obj.toukiId || '',
        isMarker: !!obj.isMarker,
        signFunction: obj.signFunction || '',
        linkedSigns: obj.linkedSigns || '',
        parentSignId: obj.parentSignId || '',
        ridgeDir: obj.ridgeDir || '',
        ridgeWidth: obj.ridgeWidth || '',
        uneSimData: obj.uneSimData || '',
        author: obj.author || ''
    };
}

function hasPendingAdminSyncOf_(ops) {
    try {
        const list = JSON.parse(localStorage.getItem(ADMIN_PENDING_SYNC_KEY) || '[]');
        const set = new Set(ops || []);
        return list.some(x => x && set.has(x.op));
    } catch (e) {
        return false;
    }
}

function persistAdminInitCache_() {
    try {
        let cached = {};
        try { cached = JSON.parse(localStorage.getItem('pMapAdminInitData') || '{}') || {}; } catch (e) { cached = {}; }
        const polygons = Object.keys(loadedPolygons || {}).map(id => serializeAdminPolygon_(loadedPolygons[id])).filter(Boolean);
        const data = {
            ...cached,
            polygons: polygons.length ? polygons : (cached.polygons || []),
            toukiList: Array.isArray(toukiList) ? toukiList : (cached.toukiList || []),
            pdl: {
                ...(cached.pdl || {}),
                locations: pdlLocations,
                locationDetails: pdlLocationDetails,
                viewpoints: window.pdlViewpoints || (cached.pdl && cached.pdl.viewpoints) || [],
                userLocations: window.pdlUserLocations || (cached.pdl && cached.pdl.userLocations) || [],
                conditions: pdlConditions,
                statuses: pdlStatuses,
                crops: pdlCrops,
                containers: pdlContainers,
                containerNames: pdlContainerNames,
                workMaster: pdlWorkMaster,
                tools: pdlTools,
                materials: pdlMaterials,
                pesticides: pdlPesticides,
                fertilizers: pdlFertilizers,
                cropChemPlans: pdlCropChemPlans,
                costItems: pdlCostItems,
                cropCostPlans: pdlCropCostPlans,
                cropWorkPlans: pdlCropWorkPlans,
                nurseryLocations: pdlNurseryLocations,
                cropCultSettings: pdlCropCultSettings,
                inspections: pdlInspections,
                workCategories: pdlWorkCategories,
                contentUnits: pdlContentUnits,
                machineTypes: pdlMachineTypes,
                machineGroups: pdlMachineGroups,
                hitchTypes: pdlHitchTypes,
                machineMakers: pdlMachineMakers,
                machines: window.pdlMachines || (cached.pdl && cached.pdl.machines) || [],
                vehicles: window.pdlMobileVehicles || (cached.pdl && cached.pdl.vehicles) || cached.vehicles || []
            },
            vehicles: window.pdlMobileVehicles || (cached.pdl && cached.pdl.vehicles) || cached.vehicles || []
        };
        localStorage.setItem('pMapAdminInitData', JSON.stringify(data));
    } catch (e) {
        console.warn('pMapAdminInitData cache persist failed', e);
    }
}

function preservePendingLocalPolygons_() {
    const pending = [];
    for (const id in (loadedPolygons || {})) {
        if (isAdminTempId_(id)) {
            const ser = serializeAdminPolygon_(loadedPolygons[id]);
            if (ser) pending.push(ser);
        }
    }
    return pending;
}

function remapLoadedPolygonId_(oldId, newId) {
    if (!oldId || !newId || String(oldId) === String(newId)) return loadedPolygons[oldId];
    const obj = loadedPolygons[oldId];
    if (!obj) return null;
    obj.id = newId;
    if (obj._adminIdRef) obj._adminIdRef.id = newId;
    loadedPolygons[newId] = obj;
    delete loadedPolygons[oldId];
    if (editingId === oldId) editingId = newId;
    if (Array.isArray(selectedForDelete)) {
        const idx = selectedForDelete.indexOf(oldId);
        if (idx >= 0) selectedForDelete[idx] = newId;
    }
    if (obj._pendingUpdate) {
        const extra = obj._pendingUpdate;
        obj._pendingUpdate = null;
        setTimeout(() => { syncUpdatePolygon_(obj, extra).catch(() => { }); }, 0);
    }
    if (window.parent && window.parent !== window) {
        try {
            window.parent.postMessage({
                type: 'workerMapSelectPolygonIdRemapped',
                oldId: String(oldId),
                newId: String(newId)
            }, '*');
        } catch (e) { }
    }
    return obj;
}

function rememberPendingAdminSync_(item) {
    if (!item || !item.op) return;
    try {
        const list = JSON.parse(localStorage.getItem(ADMIN_PENDING_SYNC_KEY) || '[]');
        const key = item.key || (item.op + ':' + (item.tempId || item.id || item.updatedAt || Date.now()));
        item.key = key;
        item.updatedAt = Date.now();
        const idx = list.findIndex(x => x && x.key === key);
        if (idx >= 0) list[idx] = item;
        else list.push(item);
        localStorage.setItem(ADMIN_PENDING_SYNC_KEY, JSON.stringify(list.slice(-80)));
    } catch (e) {
        console.warn('rememberPendingAdminSync_ failed', e);
    }
}

function clearPendingAdminSync_(key) {
    if (!key) return;
    try {
        const list = JSON.parse(localStorage.getItem(ADMIN_PENDING_SYNC_KEY) || '[]');
        const next = list.filter(x => x && x.key !== key);
        if (next.length) localStorage.setItem(ADMIN_PENDING_SYNC_KEY, JSON.stringify(next));
        else localStorage.removeItem(ADMIN_PENDING_SYNC_KEY);
    } catch (e) { }
}

function holdAdminReadsForWrite_() {
    window._adminSyncWriteHold = (window._adminSyncWriteHold || 0) + 1;
    // 削除・保存の直後に「最新データの取得に失敗」を出さない
    window._adminSuppressInitFailToastUntil = Date.now() + 30000;
    if (window._adminInitDataBgRetryTimer) {
        clearTimeout(window._adminInitDataBgRetryTimer);
        window._adminInitDataBgRetryTimer = null;
    }
}

function releaseAdminReadsForWrite_() {
    window._adminSyncWriteHold = Math.max(0, (window._adminSyncWriteHold || 0) - 1);
}

function syncAdminCall_(action, payload, pendingItem) {
    payload = payload || {};
    if (pendingItem && pendingItem.tempId && !payload.clientTempId) payload.clientTempId = pendingItem.tempId;
    if (pendingItem && Array.isArray(pendingItem.tempIds)) {
        if (!payload.clientBatchId) payload.clientBatchId = pendingItem.tempIds.join(',');
        if (Array.isArray(payload.polygons)) {
            payload.polygons.forEach((p, i) => {
                if (p && !p.clientTempId && pendingItem.tempIds[i]) p.clientTempId = pendingItem.tempIds[i];
            });
        }
    }
    const isWrite = action === 'savePolygon' || action === 'savePolygonBatch' || action === 'updatePolygon' || action === 'deletePolygon' || action === 'deletePolygonBatch';
    if (pendingItem) rememberPendingAdminSync_(pendingItem);
    if (isWrite) holdAdminReadsForWrite_();
    const writeOpts = isWrite ? (
        (action === 'deletePolygon' || action === 'deletePolygonBatch')
            ? { timeoutMs: 180000, timeoutStepMs: 0, softNetRetries: 0 }
            : {
                timeoutMs: action === 'savePolygonBatch' ? 50000 : 45000,
                timeoutStepMs: 8000,
                softNetRetries: 2
            }
    ) : null;
    return enqueueAdminSync_(() => callGAS(action, payload, isWrite ? 0 : 2, writeOpts || undefined)).then(res => {
        if (pendingItem && pendingItem.key) clearPendingAdminSync_(pendingItem.key);
        persistAdminInitCache_();
        return res;
    }).catch(e => {
        console.warn('syncAdminCall_ failed', action, e);
        if (!(pendingItem && pendingItem.silent) && !window._adminPendingFlushRunning) {
            showAdminSyncToast('⚠️ 保存に失敗しました（未同期として保持・自動再送します）: ' + (e.message || e), 'error');
        }
        throw e;
    }).finally(() => {
        if (isWrite) releaseAdminReadsForWrite_();
    });
}

function syncUpdatePolygon_(p, extra) {
    if (!p || !p.id) return Promise.resolve(false);
    if (isAdminTempId_(p.id)) {
        p._pendingUpdate = Object.assign({}, extra || {});
        persistAdminInitCache_();
        return Promise.resolve(false);
    }
    const payload = Object.assign({
        id: p.id,
        name: p.name,
        userName: currentUser
    }, extra || {});
    if (p.isMarker) {
        if (payload.coords == null && p.coords) payload.coords = JSON.stringify(p.coords);
        if (payload.color == null && p.color != null) payload.color = p.color;
        if (payload.signFunction == null) payload.signFunction = p.signFunction;
        if (payload.location == null) payload.location = p.location || '';
        if (payload.condition == null) payload.condition = p.linkedSigns || '';
        if (payload.parentSignId == null) payload.parentSignId = p.parentSignId || '';
        if (isAdminPlacePin_(p) || p.placeKind || p.placeMemo) {
            if (payload.placeKind == null) payload.placeKind = p.placeKind || '';
            if (payload.placeMemo == null) payload.placeMemo = p.placeMemo || '';
        }
    } else {
        if (payload.location == null) payload.location = p.location;
        if (payload.condition == null) payload.condition = p.condition;
        if (payload.soilType == null) payload.soilType = p.soilType || '';
        if (payload.status == null) payload.status = p.status;
        if (payload.toukiId == null) payload.toukiId = p.toukiId || '';
        if (payload.ridgeDir == null) payload.ridgeDir = p.ridgeDir || '';
        if (payload.ridgeWidth == null) payload.ridgeWidth = p.ridgeWidth || '';
        if (payload.googleMapsUrl == null) payload.googleMapsUrl = p.googleMapsUrl || '';
        if (payload.directDumpAllowed == null) payload.directDumpAllowed = p.directDumpAllowed !== false;
        if (payload.area == null && p.area != null) payload.area = p.area;
        if (payload.coords == null && p.coords) payload.coords = JSON.stringify(p.coords);
        if (payload.color == null && p.color != null) payload.color = p.color;
    }
    persistAdminInitCache_();
    return syncAdminCall_('updatePolygon', payload, {
        key: 'updatePolygon:' + p.id,
        op: 'updatePolygon',
        payload: payload
    }).then(() => true).catch(() => false);
}

function polygonPayloadReady_(p) {
    const out = Object.assign({}, p || {});
    if (out.coords != null && typeof out.coords !== 'string') {
        try { out.coords = JSON.stringify(out.coords); } catch (e) { }
    }
    return out;
}

function pendingSaveIsField_(payload) {
    try {
        const coords = typeof payload.coords === 'string' ? JSON.parse(payload.coords) : payload.coords;
        return Array.isArray(coords) && coords.length !== 1;
    } catch (e) {
        return false;
    }
}

/** 圃場の新規保存は1回の通信にまとめる。失敗した塊だけ後から1件ずつ送る */
async function syncAdminPolygonList_(polygons, tempIds) {
    const list = (polygons || []).map(polygonPayloadReady_);
    const ids = Array.isArray(tempIds) ? tempIds : [];
    const total = list.length;
    const newIds = new Array(total);
    const chunkSize = 3;
    let saved = 0;
    for (let i = 0; i < list.length; i += chunkSize) {
        const sliceP = list.slice(i, i + chunkSize);
        const sliceT = ids.slice(i, i + chunkSize);
        showAdminSyncToast('☁️ ' + total + '件を同期しています… ' + Math.min(i + sliceP.length, total) + '/' + total, 'info', 0);
        const batchKey = sliceT.filter(Boolean).join(',') || ('batch_' + Date.now() + '_' + i);
        const payload = { polygons: sliceP, clientBatchId: batchKey };
        const pending = {
            key: 'savePolygonBatch:' + batchKey,
            op: 'savePolygonBatch',
            tempIds: sliceT,
            payload: payload,
            silent: true
        };
        let got = null;
        try {
            got = await syncAdminCall_('savePolygonBatch', payload, pending);
        } catch (e) {
            clearPendingAdminSync_(pending.key);
            got = [];
            for (let j = 0; j < sliceP.length; j++) {
                const one = polygonPayloadReady_(sliceP[j]);
                if (sliceT[j]) one.clientTempId = sliceT[j];
                try {
                    const nid = await syncAdminCall_('savePolygon', one, {
                        key: 'savePolygon:' + (sliceT[j] || ('i' + (i + j))),
                        op: 'savePolygon',
                        tempId: sliceT[j],
                        payload: one,
                        silent: true
                    });
                    got.push(nid);
                } catch (e2) {
                    got.push(null);
                }
            }
        }
        if (Array.isArray(got)) {
            got.forEach((nid, j) => {
                newIds[i + j] = nid || null;
                if (nid && sliceT[j] && loadedPolygons[sliceT[j]]) remapLoadedPolygonId_(sliceT[j], nid);
                if (nid) saved++;
            });
        }
    }
    persistAdminInitCache_();
    if (total && saved === total) showAdminSyncToast('☁️ ' + total + '件をサーバーへ保存しました', 'ok', 4000);
    else if (saved > 0) showAdminSyncToast('⚠️ ' + saved + '/' + total + '件だけ保存できました。残りは再送します', 'error', 8000);
    else showAdminSyncToast('⚠️ サーバーへ保存できませんでした。通信が戻り次第、再送します', 'error', 8000);
    return newIds;
}

function pendingSyncWriteOpts_(action) {
    const save = String(action || '').indexOf('savePolygon') === 0 || action === 'splitField';
    return { timeoutMs: save ? 120000 : 90000, timeoutStepMs: 20000, softNetRetries: 1 };
}

function pendingSyncAlreadyApplied_(err) {
    const m = String((err && err.message) || err || '');
    return /見つかりません|ALREADY_DELETED|既に削除|既に登録されています/.test(m);
}

function pendingSyncIsTransient_(err) {
    const m = String((err && err.message) || err || '');
    return /Failed to fetch|通信に失敗|タイムアウト|一時的な通信|cancelled|Abort|NetworkError|Load failed/i.test(m);
}

function readPendingAdminSyncList_() {
    try {
        return (JSON.parse(localStorage.getItem(ADMIN_PENDING_SYNC_KEY) || '[]') || []).filter(item => item && item.op);
    } catch (e) {
        return [];
    }
}

function callGasForPending_(action, payload) {
    return callGAS(action, payload, 0, {
        timeoutMs: 45000,
        timeoutStepMs: 8000,
        softNetRetries: 2,
        jumpQueue: true
    });
}

function collectPendingDeletes_(list) {
    const ids = [];
    const keys = [];
    const rest = [];
    let userName = '';
    let failCount = 0;
    (list || []).forEach((item) => {
        if (!item || !item.payload) {
            if (item) rest.push(item);
            return;
        }
        if (item.op === 'deletePolygon' && item.payload.id != null && String(item.payload.id).trim()) {
            ids.push(String(item.payload.id).trim());
            if (item.key) keys.push(item.key);
            if (!userName && item.payload.userName) userName = item.payload.userName;
            failCount = Math.max(failCount, Number(item.failCount) || 0);
            return;
        }
        if (item.op === 'deletePolygonBatch') {
            const raw = item.payload.ids;
            const arr = Array.isArray(raw) ? raw : String(raw || '').split(',');
            arr.forEach((id) => {
                const s = String(id == null ? '' : id).trim();
                if (s) ids.push(s);
            });
            if (item.key) keys.push(item.key);
            if (!userName && item.payload.userName) userName = item.payload.userName;
            failCount = Math.max(failCount, Number(item.failCount) || 0);
            return;
        }
        rest.push(item);
    });
    const seen = {};
    const unique = [];
    ids.forEach((id) => {
        if (seen[id]) return;
        seen[id] = 1;
        unique.push(id);
    });
    return { ids: unique, keys: keys, rest: rest, userName: userName, failCount: failCount };
}

async function flushPendingAdminSyncs_() {
    if (window._adminPendingFlushRunning) {
        window._adminPendingFlushAgain = true;
        return;
    }
    if (!localStorage.getItem('spreadsheetId')) return;
    if (!readPendingAdminSyncList_().length) return;

    window._adminPendingFlushRunning = true;
    if (typeof window.preferGasWrites_ === 'function') window.preferGasWrites_(true);
    let ok = 0;
    let failed = 0;
    let dropped = 0;
    let lastErr = '';
    try {
        const initialCount = readPendingAdminSyncList_().length;
        showAdminSyncToast('☁️ 未同期 ' + initialCount + '件を再送しています…', 'info', 0);
        const waitUntil = Date.now() + 1500;
        while (window._adminSyncActive && Date.now() < waitUntil) {
            const leftNow = readPendingAdminSyncList_().length;
            showAdminSyncToast('☁️ 保存を送信中… 残り' + leftNow + '件', 'info', 0);
            if (!leftNow) break;
            await new Promise(r => setTimeout(r, 500));
        }
        if (readPendingAdminSyncList_().length && window._adminSyncActive) {
            takeoverAdminSyncQueue_();
            await new Promise(r => setTimeout(r, 200));
        }
        const packedDeletes = collectPendingDeletes_(readPendingAdminSyncList_());
        const list = packedDeletes.rest;
        if (packedDeletes.ids.length) {
            showAdminSyncToast('☁️ 削除 ' + packedDeletes.ids.length + '件をサーバーへ送っています…', 'info', 0);
            const payload = {
                ids: packedDeletes.ids,
                userName: packedDeletes.userName || (typeof currentUser === 'string' ? currentUser : '') || ''
            };
            try {
                await callGAS('deletePolygonBatch', payload, 0, {
                    timeoutMs: 180000,
                    timeoutStepMs: 0,
                    softNetRetries: 0,
                    jumpQueue: true
                });
                packedDeletes.keys.forEach((key) => clearPendingAdminSync_(key));
                ok += packedDeletes.ids.length;
            } catch (e) {
                console.warn('flush pending deletes failed', e);
                if (pendingSyncAlreadyApplied_(e)) {
                    packedDeletes.keys.forEach((key) => clearPendingAdminSync_(key));
                    ok += packedDeletes.ids.length;
                } else {
                    const nFail = packedDeletes.failCount + 1;
                    lastErr = String((e && e.message) || e || '').replace(/\s+/g, ' ').slice(0, 60);
                    packedDeletes.keys.forEach((key) => clearPendingAdminSync_(key));
                    if (!pendingSyncIsTransient_(e) && nFail >= 3) {
                        dropped += packedDeletes.ids.length;
                    } else {
                        rememberPendingAdminSync_({
                            key: 'deletePolygonBatch:' + packedDeletes.ids.join(','),
                            op: 'deletePolygonBatch',
                            payload: payload,
                            silent: true,
                            failCount: nFail
                        });
                        failed += packedDeletes.ids.length;
                    }
                }
            }
        }
        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!readPendingAdminSyncList_().some(x => x && x.key === item.key)) {
                ok++;
                continue;
            }
            showAdminSyncToast('☁️ 再送 ' + (i + 1) + '/' + list.length + '（残り' + (list.length - i) + '件）', 'info', 0);
            const canSend = item.payload && (
                item.op === 'savePolygon' || item.op === 'savePolygonBatch' || item.op === 'updatePolygon'
                || item.op === 'deletePolygon' || item.op === 'deletePolygonBatch'
                || item.op === 'splitField' || item.op === 'mergeFields'
                || item.op === 'manageMaster' || item.op === 'saveTouki'
            );
            if (!canSend || (item.op === 'savePolygonBatch' && !Array.isArray(item.payload.polygons))) {
                clearPendingAdminSync_(item.key);
                dropped++;
                continue;
            }
            try {
                if (item.op === 'savePolygon') {
                    const payload = polygonPayloadReady_(item.payload);
                    if (!payload.clientTempId && item.tempId) payload.clientTempId = item.tempId;
                    const newId = await callGasForPending_('savePolygon', payload);
                    if (item.tempId && newId && loadedPolygons[item.tempId]) remapLoadedPolygonId_(item.tempId, newId);
                    clearPendingAdminSync_(item.key);
                    ok++;
                } else if (item.op === 'savePolygonBatch') {
                    const polys = (item.payload && item.payload.polygons) || [];
                    clearPendingAdminSync_(item.key);
                    const newIds = await syncAdminPolygonList_(polys, item.tempIds);
                    const saved = (newIds || []).filter(Boolean).length;
                    if (saved) ok += saved;
                    if (saved < polys.length) failed += (polys.length - saved);
                } else if (item.op === 'splitField') {
                    const newId = await callGasForPending_('splitField', item.payload);
                    if (item.tempId && newId && loadedPolygons[item.tempId]) remapLoadedPolygonId_(item.tempId, newId);
                    clearPendingAdminSync_(item.key);
                    ok++;
                } else {
                    const payload = item.op === 'updatePolygon' ? polygonPayloadReady_(item.payload) : item.payload;
                    await callGasForPending_(item.op, payload);
                    clearPendingAdminSync_(item.key);
                    ok++;
                }
            } catch (e) {
                console.warn('flushPendingAdminSyncs_ item failed', item.op, e);
                if (pendingSyncAlreadyApplied_(e)) {
                    clearPendingAdminSync_(item.key);
                    ok++;
                    continue;
                }
                item.failCount = (Number(item.failCount) || 0) + 1;
                lastErr = String((e && e.message) || e || '').replace(/\s+/g, ' ').slice(0, 60);
                if (!pendingSyncIsTransient_(e) && item.failCount >= 3) {
                    clearPendingAdminSync_(item.key);
                    dropped++;
                } else {
                    rememberPendingAdminSync_(item);
                    failed++;
                }
            }
        }
    } finally {
        if (typeof window.preferGasWrites_ === 'function') window.preferGasWrites_(false);
        window._adminPendingFlushRunning = false;
    }
    persistAdminInitCache_();
    const left = readPendingAdminSyncList_().length;
    if (left === 0 && dropped > 0 && ok === 0) {
        window._adminPendingFlushFailAt = 0;
        showAdminSyncToast('送れなかった下書きを整理しました', 'info', 4000);
    } else if (left === 0) {
        window._adminPendingFlushFailAt = 0;
        showAdminSyncToast('☁️ 未同期の保存をサーバーへ反映しました', 'ok', 5000);
    } else {
        window._adminPendingFlushFailAt = Date.now();
        showAdminSyncToast('⚠️ 未同期 ' + left + '件をまだ送れません' + (lastErr ? '（' + lastErr + '）' : ''), 'error', 8000);
    }
    if (left > 0 || window._adminPendingFlushAgain) {
        window._adminPendingFlushAgain = false;
        schedulePendingAdminSyncFlush_();
    } else if (window._adminInitDeferredForSync) {
        window._adminInitDeferredForSync = false;
        loadInitData({ background: true, light: true, afterFlush: true });
    }
}

function schedulePendingAdminSyncFlush_() {
    if (window._adminPendingFlushTimer) return;
    const failAt = Number(window._adminPendingFlushFailAt || 0);
    const waitAfterFail = failAt ? Math.max(0, 60000 - (Date.now() - failAt)) : 0;
    const delay = failAt ? Math.max(800, waitAfterFail) : 300;
    window._adminPendingFlushTimer = setTimeout(() => {
        window._adminPendingFlushTimer = null;
        flushPendingAdminSyncs_().catch(() => { });
    }, delay);
}

window.addEventListener('online', () => { schedulePendingAdminSyncFlush_(); });
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedulePendingAdminSyncFlush_();
});

function applyMasterServerList_(type, updatedList) {
    if (type === 'crop') pdlCrops = updatedList;
    else if (type === 'cropCultSetting') pdlCropCultSettings = updatedList || [];
    else if (type === 'nurseryLocation') pdlNurseryLocations = updatedList || [];
    else if (type === 'container') {
        pdlContainers = updatedList || [];
        pdlContainerNames = [...new Set((pdlContainers || []).map(c => c.name || c))];
    } else if (type === 'contentUnit') pdlContentUnits = updatedList || [];
    else if (type === 'location') {
        pdlLocationDetails = updatedList;
        pdlLocations = (updatedList || []).map(l => l.name || l);
        const locEl = document.getElementById('fieldLocation');
        if (locEl) locEl.innerHTML = '<option value="">拠点</option>' + pdlLocations.map(l => `<option value="${l}">${l}</option>`).join('');
    } else if (type === 'tool') pdlTools = updatedList;
    else if (type === 'material') pdlMaterials = updatedList;
    else if (type === 'pesticide') pdlPesticides = updatedList || [];
    else if (type === 'fertilizer') pdlFertilizers = updatedList || [];
    else if (type === 'costItem') pdlCostItems = updatedList || [];
    else if (type === 'work') pdlWorkMaster = updatedList;
    else if (type === 'workCategory') pdlWorkCategories = updatedList;
    else if (type === 'machineType') pdlMachineTypes = updatedList;
    else if (type === 'machineGroup' || type === 'machineCategory') pdlMachineGroups = updatedList;
    else if (type === 'hitchType') pdlHitchTypes = updatedList;
    else if (type === 'inspection') pdlInspections = updatedList || [];
}

function applyOptimisticMasterChange_(type, act, value) {
    const wrap = (getArr, setArr, itemKey) => {
        let arr = (getArr() || []).slice();
        if (act === 'add' || act === 'merge') {
            arr.push(value);
        } else if (act === 'edit') {
            const orig = value && (value.originalName != null ? value.originalName : value.id);
            const nextData = (value && value.newData) ? value.newData : value;
            arr = arr.map(item => {
                const key = itemKey(item);
                if (String(key) !== String(orig)) return item;
                if (item && typeof item === 'object') return Object.assign({}, item, nextData);
                return (nextData && nextData.name != null) ? nextData.name : nextData;
            });
        } else if (act === 'delete') {
            arr = arr.filter(item => {
                if (type === 'container' && value && typeof value === 'object') {
                    return !((item.name || item) === value.name && (item.crop || '') === (value.crop || ''));
                }
                const delId = value && (value.id != null ? value.id : value.name);
                return String(itemKey(item)) !== String(delId);
            });
        }
        setArr(arr);
    };
    const nameOf = item => (item && typeof item === 'object') ? (item.name || item.id || '') : item;
    if (type === 'crop') wrap(() => pdlCrops, v => { pdlCrops = v; }, nameOf);
    else if (type === 'cropCultSetting') wrap(() => pdlCropCultSettings, v => { pdlCropCultSettings = v; }, item => item.cropName || item.name || item.id);
    else if (type === 'nurseryLocation') wrap(() => pdlNurseryLocations, v => { pdlNurseryLocations = v; }, nameOf);
    else if (type === 'container') wrap(() => pdlContainers, v => {
        pdlContainers = v;
        pdlContainerNames = [...new Set((v || []).map(c => c.name || c))];
    }, item => (item.name || '') + '|' + (item.crop || ''));
    else if (type === 'contentUnit') wrap(() => pdlContentUnits, v => { pdlContentUnits = v; }, nameOf);
    else if (type === 'location') wrap(() => pdlLocationDetails, v => {
        pdlLocationDetails = v;
        pdlLocations = (v || []).map(l => l.name || l);
        const locEl = document.getElementById('fieldLocation');
        if (locEl) locEl.innerHTML = '<option value="">拠点</option>' + pdlLocations.map(l => `<option value="${l}">${l}</option>`).join('');
    }, nameOf);
    else if (type === 'tool') wrap(() => pdlTools, v => { pdlTools = v; }, nameOf);
    else if (type === 'material') wrap(() => pdlMaterials, v => { pdlMaterials = v; }, nameOf);
    else if (type === 'pesticide') wrap(() => pdlPesticides, v => { pdlPesticides = v; }, item => item.id || item.name);
    else if (type === 'fertilizer') wrap(() => pdlFertilizers, v => { pdlFertilizers = v; }, item => item.id || item.name);
    else if (type === 'costItem') wrap(() => pdlCostItems, v => { pdlCostItems = v; }, item => item.id || item.name);
    else if (type === 'work') wrap(() => pdlWorkMaster, v => { pdlWorkMaster = v; }, nameOf);
    else if (type === 'workCategory') wrap(() => pdlWorkCategories, v => { pdlWorkCategories = v; }, nameOf);
    else if (type === 'machineType') wrap(() => pdlMachineTypes, v => { pdlMachineTypes = v; }, nameOf);
    else if (type === 'machineGroup' || type === 'machineCategory') wrap(() => pdlMachineGroups, v => { pdlMachineGroups = v; }, nameOf);
    else if (type === 'hitchType') wrap(() => pdlHitchTypes, v => { pdlHitchTypes = v; }, nameOf);
    else if (type === 'inspection') wrap(() => pdlInspections, v => { pdlInspections = v; }, item => item.id || (item.machineType + '|' + item.inspectionCategory + '|' + (item.item || item.name)));
}

function saveAdminCredentials(id, pw, name) {
    try {
        localStorage.setItem('pMapAdminId', String(id).trim());
        localStorage.setItem('pMapAdminPw', String(pw));
        if (name) localStorage.setItem('pMapAdminName', name);
    } catch (e) { console.warn('保存失敗:', e); }
}

function restoreAdminLoginForm() {
    const id = localStorage.getItem('pMapAdminId') || localStorage.getItem('passionMapUserId');
    const pw = localStorage.getItem('pMapAdminPw') || localStorage.getItem('passionMapUserPw');
    const urlOrg = (window.PassionMapOrg && window.PassionMapOrg.getUrlOrgSlug) ? window.PassionMapOrg.getUrlOrgSlug() : '';
    const savedOrg = (localStorage.getItem('passionMapOrgId') || localStorage.getItem('pMapAdminOrgId') || '').trim();
    const loginOrg = document.getElementById('loginOrgId');
    const loginId = document.getElementById('loginId');
    const loginPw = document.getElementById('loginPw');
    if (loginOrg) {
        if (urlOrg) loginOrg.value = urlOrg;
        else if (savedOrg && savedOrg !== 'default') loginOrg.value = savedOrg;
    }
    if (id && loginId) loginId.value = id;
    if (pw && loginPw) loginPw.value = pw;
    return !!(id && pw);
}

/** キャッシュ起動：ログイン確認を待たず操作可能な状態を維持する */
function continueCachedAdminSession_(message, toastType) {
    window._adminCacheSessionActive = true;
    currentUser = currentUser || localStorage.getItem('pMapAdminName') || localStorage.getItem('passionMapUserName') || '';
    if (typeof window.vpEnsureAccountLocationLoaded_ === 'function') {
        try { window.vpEnsureAccountLocationLoaded_(); } catch (e) { }
    }
    const loginScreen = document.getElementById('loginScreen');
    if (loginScreen) loginScreen.style.display = 'none';
    setTimeout(refreshAdminMapSize, 50);
    startLocationWatch();
    schedulePendingAdminSyncFlush_();
    if (message) showAdminSyncToast(message, toastType || 'info');
    // Worker/Schedule と同様：セッションIDがあれば地図と並行して圃場取得を開始
    // （login 完了待ちにすると Admin だけ地図だけ先に出て圃場が遅れる）
    if (localStorage.getItem('spreadsheetId')) {
        ensureAdminInitDataLoad_('cache-session');
    }
}

function scheduleCachedAdminLoginRetry_() {
    const retryN = (window._adminCacheLoginRetryCount || 0) + 1;
    window._adminCacheLoginRetryCount = retryN;
    if (retryN > 2 || window._adminCacheLoginRetryTimer) return;
    window._adminCacheLoginRetryTimer = setTimeout(() => {
        window._adminCacheLoginRetryTimer = null;
        if (window._adminLoginBusy) return;
        try {
            window._adminLoginBusy = true;
            Promise.resolve(executeLogin(true, { fromCache: true }))
                .finally(() => { window._adminLoginBusy = false; });
        } catch (e) {
            window._adminLoginBusy = false;
        }
    }, retryN === 1 ? 4000 : 10000);
}

function ensureAdminInitDataLoad_(reason) {
    if (window._adminInitDataInFlight) return window._adminInitDataInFlight;
    if (!localStorage.getItem('spreadsheetId')) return null;
    try {
        return loadInitData({ background: true, light: true, reason: reason || '' });
    } catch (e) {
        console.warn('ensureAdminInitDataLoad_ failed:', e);
        return null;
    }
}

/** Admin専用キャッシュ → Worker/Scheduleキャッシュの順で起動用データを探す */
function readAdminBootInitData_() {
    const tryParse_ = (raw, source) => {
        if (!raw) return null;
        try {
            const data = JSON.parse(raw);
            if (!data || typeof data !== 'object') return null;
            const polys = Array.isArray(data.polygons) ? data.polygons : [];
            if (!data.pdl && polys.length === 0) return null;
            if (!data.pdl) data.pdl = {};
            data._bootSource = source;
            data._bootPolyCount = polys.length;
            return data;
        } catch (e) {
            return null;
        }
    };
    const admin = tryParse_(localStorage.getItem('pMapAdminInitData'), 'admin');
    if (admin && admin._bootPolyCount > 0) return admin;
    const worker = tryParse_(localStorage.getItem('passionMapInitData'), 'worker');
    if (worker && worker._bootPolyCount > 0) {
        // Adminキャッシュが空/無いとき、Workerの圃場で地図を先に出す
        return worker;
    }
    const schedule = tryParse_(localStorage.getItem('passionMapScheduleData'), 'schedule');
    if (schedule && schedule._bootPolyCount > 0) {
        if (!schedule.pdl) schedule.pdl = {};
        return schedule;
    }
    return admin || worker || schedule || null;
}

function countInitPolygons_(data) {
    return (data && Array.isArray(data.polygons)) ? data.polygons.length : 0;
}

function renderAdminOrgSelector_(orgs, onPick) {
    const wrap = document.getElementById('adminOrgSelectWrap');
    const list = document.getElementById('adminOrgSelectList');
    if (!wrap || !list) return;
    if (!Array.isArray(orgs) || !orgs.length) {
        wrap.style.display = 'none';
        list.innerHTML = '';
        return;
    }
    list.innerHTML = '';
    orgs.forEach(o => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'login-btn';
        btn.style.margin = '0';
        btn.style.padding = '8px 10px';
        btn.style.fontSize = '13px';
        btn.textContent = `🌱 ${o.orgName || o.orgSlug}（${o.roleLabel || o.role || ''} / ${o.userId || ''}）`;
        btn.addEventListener('click', () => {
            wrap.style.display = 'none';
            onPick(o);
        });
        list.appendChild(btn);
    });
    wrap.style.display = 'block';
}

function hasStoredAdminSupabaseSession_() {
    try {
        if (window.PassionMapSupabaseBridge && typeof window.PassionMapSupabaseBridge.hasSession === 'function') {
            return !!window.PassionMapSupabaseBridge.hasSession();
        }
        const raw = localStorage.getItem('passionMapSupabaseSession');
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        return !!(parsed && (parsed.access_token || parsed.refresh_token));
    } catch (e) {
        return false;
    }
}

async function restoreAdminSupabaseSession_(options = {}) {
    const fromCache = !!(options && options.fromCache);
    const hasCache = !!localStorage.getItem('pMapAdminInitData');
    const loginScreen = document.getElementById('loginScreen');
    const err = document.getElementById('loginError');
    const btn = document.getElementById('loginBtn');

    if (fromCache) {
        continueCachedAdminSession_(null, 'info');
    }

    const scheduleRetry_ = () => {
        const retryN = (window._adminCacheLoginRetryCount || 0) + 1;
        window._adminCacheLoginRetryCount = retryN;
        if (retryN > 2 || window._adminCacheLoginRetryTimer) return;
        window._adminCacheLoginRetryTimer = setTimeout(() => {
            window._adminCacheLoginRetryTimer = null;
            if (window._adminLoginBusy) return;
            try {
                window._adminLoginBusy = true;
                Promise.resolve(restoreAdminSupabaseSession_({ fromCache: true }))
                    .finally(() => { window._adminLoginBusy = false; });
            } catch (e2) {
                window._adminLoginBusy = false;
            }
        }, retryN === 1 ? 4000 : 10000);
    };

    const showLogin_ = (msg) => {
        window._adminLoginConfirmed = false;
        window._adminCacheSessionActive = false;
        try {
            if (typeof restoreAdminLoginForm === 'function') restoreAdminLoginForm();
        } catch (ePrefill) { }
        if (loginScreen) loginScreen.style.display = 'flex';
        if (err) {
            err.style.color = 'red';
            err.innerText = msg || '';
        }
        if (btn) {
            btn.disabled = false;
            btn.innerText = "管理者としてログイン";
        }
    };

    window._adminLoginBusy = true;
    let loginOk = false;
    try {
        let sessRes = null;
        if (window.PassionMapSupabaseBridge && typeof window.PassionMapSupabaseBridge.restoreSession === 'function') {
            try {
                sessRes = await window.PassionMapSupabaseBridge.restoreSession({ clearOnInvalid: false });
            } catch (eRestore) {
                sessRes = {
                    ok: false,
                    reason: 'network_error',
                    hasStoredToken: hasStoredAdminSupabaseSession_(),
                    message: (eRestore && eRestore.message) ? String(eRestore.message) : '通信エラー'
                };
            }
        } else {
            sessRes = hasStoredAdminSupabaseSession_()
                ? { ok: true, refreshed: false }
                : { ok: false, reason: 'no_session' };
        }

        if (sessRes && sessRes.ok) {
            if (window.__pmLoggingOut) return;

            let role = localStorage.getItem('passionMapUserRole') || '';
            let userId = localStorage.getItem('pMapAdminId') || localStorage.getItem('passionMapUserId') || '';
            let userName = localStorage.getItem('pMapAdminName') || localStorage.getItem('passionMapUserName') || '';
            let orgSlug = localStorage.getItem('passionMapOrgId') || localStorage.getItem('pMapAdminOrgId') || 'default';

            if (role !== '管理者' || !userName || !userId) {
                try {
                    const profile = await callGAS('getMyPortalProfile', {}, 1, { timeoutMs: 25000 });
                    if (profile && profile.success) {
                        if (profile.role) {
                            role = profile.role;
                            localStorage.setItem('passionMapUserRole', profile.role);
                        }
                        if (profile.rawRole) localStorage.setItem('passionMapUserRawRole', profile.rawRole);
                        if (profile.userId) {
                            userId = profile.userId;
                            localStorage.setItem('passionMapUserId', profile.userId);
                        }
                        if (profile.userName) {
                            userName = profile.userName;
                            localStorage.setItem('passionMapUserName', profile.userName);
                        }
                        if (profile.orgName) localStorage.setItem('passionMapOrgName', profile.orgName);
                        if (profile.orgSlug) {
                            orgSlug = profile.orgSlug;
                            localStorage.setItem('passionMapOrgId', profile.orgSlug);
                        }
                        if (profile.spreadsheetId) localStorage.setItem('spreadsheetId', profile.spreadsheetId);
                    }
                } catch (eProf) {
                    console.warn('getMyPortalProfile failed during admin session restore:', eProf);
                }
            }

            if (role !== '管理者') {
                showLogin_("⛔ 管理者権限がありません");
                try {
                    if (typeof window.cadCloseRegistryModal_ === 'function') window.cadCloseRegistryModal_();
                    if (typeof window.closeCADMode === 'function') window.closeCADMode({ force: true });
                } catch (eClose) { }
                return;
            }

            loginOk = true;
            window._adminLoginConfirmed = true;
            window._adminCacheLoginRetryCount = 0;
            currentUser = userName || userId || currentUser || '';

            try {
                if (orgSlug) localStorage.setItem('pMapAdminOrgId', orgSlug);
                if (userId) localStorage.setItem('pMapAdminId', userId);
                if (userName) localStorage.setItem('pMapAdminName', userName);
            } catch (eStore) { }

            if (loginScreen) loginScreen.style.display = 'none';
            if (err) err.innerText = '';
            setTimeout(refreshAdminMapSize, 50);

            if (typeof window.refreshAccountNameButtons === 'function') {
                window.refreshAccountNameButtons();
            }

            if (window.PassionMapTerms && typeof PassionMapTerms.ensureAccepted === 'function') {
                Promise.resolve(PassionMapTerms.ensureAccepted({ userId: userId })).catch(() => { });
            }

            ensureAdminInitDataLoad_('supabase-session');
            startLocationWatch();
            mapInitPromise.then(() => {
                applyPendingMapDeepLink();
                if (typeof window.flushPendingCadOpenAfterLogin_ === 'function') {
                    window.flushPendingCadOpenAfterLogin_();
                }
            });
            if (typeof window.flushPendingCadOpenAfterLogin_ === 'function') {
                window.flushPendingCadOpenAfterLogin_();
            }
            return;
        }

        if (sessRes && sessRes.reason === 'network_error') {
            if (fromCache || hasCache || sessRes.hasStoredToken) {
                continueCachedAdminSession_(null, 'info');
                scheduleRetry_();
                ensureAdminInitDataLoad_('supabase-neterr-cache');
                return;
            }
            showLogin_('⚠️ 通信エラー: ' + (sessRes.message || 'セッション確認に失敗しました'));
            return;
        }

        // invalid_session または no_session：保存済みID/PWがあれば従来ログインへフォールバック
        const savedId = localStorage.getItem('pMapAdminId') || localStorage.getItem('passionMapUserId') || '';
        const savedPw = localStorage.getItem('pMapAdminPw') || localStorage.getItem('passionMapUserPw') || '';
        if (savedId && savedPw) {
            window._adminLoginBusy = false;
            return executeLogin(true, options);
        }

        showLogin_('セッションの有効期限が切れました。再度ログインしてください。');
    } finally {
        window._adminLoginBusy = false;
        if (!loginOk && localStorage.getItem('spreadsheetId') && !window._adminInitDataInFlight && !initDataLoadStarted) {
            ensureAdminInitDataLoad_('supabase-finally');
        }
    }
}

async function executeLogin(isAuto = false, options = {}) {
    const fromCache = !!(options && options.fromCache);
    const orgInputEl = document.getElementById('loginOrgId');
    const urlOrg = (window.PassionMapOrg && window.PassionMapOrg.getUrlOrgSlug) ? window.PassionMapOrg.getUrlOrgSlug() : '';
    const explicitOrg = options.orgSlug != null
        ? String(options.orgSlug).trim()
        : String((orgInputEl ? orgInputEl.value : '') || urlOrg || (isAuto ? (localStorage.getItem('passionMapOrgId') || localStorage.getItem('pMapAdminOrgId') || '') : '')).trim();
    const id = document.getElementById('loginId').value;
    const pw = document.getElementById('loginPw').value;
    const btn = document.getElementById('loginBtn');
    const err = document.getElementById('loginError');
    const hasCache = !!localStorage.getItem('pMapAdminInitData');
    let loginOk = false;

    // キャッシュ起動時はログイン確認を待たず、すぐ操作可能な状態にする
    // ※ getInitData は login 完了後に開始（同時打診のコールドスタート失敗を避ける）
    if (fromCache) {
        continueCachedAdminSession_(null, 'info');
    }

    if (!isAuto && btn) { btn.innerText = "認証中..."; btn.disabled = true; }
    window._adminLoginBusy = true;

    try {
        // 自動/キャッシュ起動は短め。長リトライでデータ取得が始まらないのを防ぐ
        const loginTimeout = fromCache || isAuto ? 45000 : 60000;
        const loginRetries = fromCache || isAuto ? 1 : 2;
        const res = await callGAS('login', { orgId: explicitOrg, userId: id, password: pw }, loginRetries, {
            timeoutMs: loginTimeout,
            timeoutStepMs: 15000,
            softNetRetries: fromCache || isAuto ? 1 : 2
        });
        if (res && res.status === 'select_org' && Array.isArray(res.orgs)) {
            if (btn) { btn.innerText = "管理者としてログイン"; btn.disabled = false; }
            renderAdminOrgSelector_(res.orgs, async (picked) => {
                if (orgInputEl) orgInputEl.value = picked.orgSlug;
                await executeLogin(false, { orgSlug: picked.orgSlug });
            });
            if (err) {
                err.style.color = '#1565c0';
                err.innerText = res.message || 'ログインする農園を選択してください';
            }
            return;
        }
        if (res.success) {
            if (window.__pmLoggingOut) return;
            if (res.role !== "管理者") {
                window._adminLoginConfirmed = false;
                window._adminCacheSessionActive = false;
                document.getElementById('loginScreen').style.display = 'flex';
                if (err) { err.style.color = 'red'; err.innerText = "⛔ 管理者権限がありません"; }
                if (btn) { btn.disabled = false; btn.innerText = "管理者としてログイン"; }
                try {
                    if (typeof window.cadCloseRegistryModal_ === 'function') window.cadCloseRegistryModal_();
                    if (typeof window.closeCADMode === 'function') window.closeCADMode({ force: true });
                } catch (eClose) { }
                return;
            }
            loginOk = true;
            window._adminLoginConfirmed = true;
            currentUser = res.name;
            document.getElementById('loginScreen').style.display = 'none';
            if (err) err.innerText = '';
            setTimeout(refreshAdminMapSize, 50);
            window._adminCacheLoginRetryCount = 0;

            const resolvedUserId = res.userId || id;
            const resolvedOrgSlug = res.orgSlug || explicitOrg || 'default';
            localStorage.setItem('passionMapUserId', resolvedUserId);
            localStorage.setItem('passionMapUserPw', pw);
            localStorage.setItem('passionMapUserName', res.name);
            localStorage.setItem('passionMapUserRole', res.role || '管理者');
            if (res.rawRole) localStorage.setItem('passionMapUserRawRole', res.rawRole);
            if (res.dept != null) localStorage.setItem('passionMapUserDept', res.dept || '');
            if (res.location != null) {
                localStorage.setItem('passionMapUserLocation', res.location || '');
                if (res.location && typeof vpApplyResolvedAccountLocToOpenForm_ === 'function') {
                    try { vpApplyResolvedAccountLocToOpenForm_(res.location); } catch (e) { }
                }
            }
            localStorage.setItem('spreadsheetId', res.spreadsheetId);
            localStorage.setItem('pMapAdminOrgId', resolvedOrgSlug);
            localStorage.setItem('pMapAdminId', resolvedUserId);
            localStorage.setItem('pMapAdminPw', pw);
            localStorage.setItem('pMapAdminName', res.name);
            if (window.PassionMapOrg && typeof window.PassionMapOrg.setCurrentOrg === 'function') {
                window.PassionMapOrg.setCurrentOrg(resolvedOrgSlug, res.orgId || '', res.orgName || '', true);
            }
            if (orgInputEl && resolvedOrgSlug && resolvedOrgSlug !== 'default') {
                orgInputEl.value = resolvedOrgSlug;
            }

            if (typeof window.refreshAccountNameButtons === 'function') {
                window.refreshAccountNameButtons();
            }

            if (fromCache) {
                if (window.PassionMapTerms && typeof PassionMapTerms.ensureAccepted === 'function') {
                    Promise.resolve(PassionMapTerms.ensureAccepted({ userId: id })).catch(() => { });
                }
            } else {
                if (window.PassionMapTerms && typeof PassionMapTerms.ensureAccepted === 'function') {
                    await PassionMapTerms.ensureAccepted({ userId: id });
                }
                if (hasCache) {
                    try { renderInitData(JSON.parse(localStorage.getItem('pMapAdminInitData')), { interim: true }); } catch (e) { }
                }
            }
            ensureAdminInitDataLoad_('login-ok');
            startLocationWatch();
            mapInitPromise.then(() => {
                applyPendingMapDeepLink();
                if (typeof window.flushPendingCadOpenAfterLogin_ === 'function') {
                    window.flushPendingCadOpenAfterLogin_();
                }
            });
            if (typeof window.flushPendingCadOpenAfterLogin_ === 'function') {
                window.flushPendingCadOpenAfterLogin_();
            }
            if (btn) { btn.disabled = false; btn.innerText = "管理者としてログイン"; }
        } else {
            if (fromCache && hasCache) {
                continueCachedAdminSession_('📦 キャッシュで続行中（サーバー確認を再試行します）', 'info');
                scheduleCachedAdminLoginRetry_();
                ensureAdminInitDataLoad_('login-denied-cache');
                return;
            }
            document.getElementById('loginScreen').style.display = 'flex';
            if (err) err.innerText = "❌ ID/PWが違います";
            if (btn) { btn.disabled = false; btn.innerText = "管理者としてログイン"; }
        }
    } catch (e) {
        if (isAuto || fromCache) {
            const savedName = localStorage.getItem('pMapAdminName');
            if (savedName) currentUser = savedName;
            if (fromCache && hasCache) {
                continueCachedAdminSession_(null, 'info');
                scheduleCachedAdminLoginRetry_();
                // 認証失敗でもデータ取得は進める（キャッシュ表示＋最新取得）
                ensureAdminInitDataLoad_('login-fail-cache');
                return;
            }
            startLocationWatch();
            try {
                if (localStorage.getItem('spreadsheetId')) {
                    ensureAdminInitDataLoad_('login-fail-auto');
                } else {
                    const cached = localStorage.getItem('pMapAdminInitData');
                    if (cached) renderInitData(JSON.parse(cached));
                }
            } catch (err) {
                console.warn('自動ログイン失敗後の圃場描画に失敗:', err);
            }
        } else {
            document.getElementById('loginScreen').style.display = 'flex';
            if (err) err.innerText = "⚠️ 通信エラー: " + e.message;
            if (btn) { btn.disabled = false; btn.innerText = "管理者としてログイン"; }
        }
    } finally {
        window._adminLoginBusy = false;
        // 取りこぼし防止：ログイン後に未取得なら必ず開始
        if (!loginOk && localStorage.getItem('spreadsheetId') && !window._adminInitDataInFlight && !initDataLoadStarted) {
            ensureAdminInitDataLoad_('login-finally');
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

function updateAdminUserLocationMarker_(pos) {
    if (!pos) return;
    const lat = Number(pos.lat);
    const lng = Number(pos.lng);
    if (!isFinite(lat) || !isFinite(lng)) return;
    latestUserPos = { lat: lat, lng: lng };
    window.latestUserPos = latestUserPos;
    if (map && typeof google === 'object' && google.maps) {
        if (!userLocationMarker) {
            userLocationMarker = new google.maps.Marker({
                position: latestUserPos,
                map,
                icon: { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#4285F4', fillOpacity: 1, strokeColor: 'white', strokeWeight: 2 },
                zIndex: 999
            });
        } else {
            userLocationMarker.setPosition(latestUserPos);
        }
    }
}

function hasAdminInitialLocationDeepLink_() {
    if (deepLinkFieldHandled || window.sharedLocationMarker || window._openedFromWorkerMapSelect) return true;
    try {
        const link = pendingMapDeepLink || parseMapDeepLinkFromSearch(window.location.search);
        if (!link) return false;
        if ((link.lat != null && link.lng != null) || link.fieldId || link.openCad || link.fromWorkerMapSelect) return true;
        if (link.sharedText && typeof looksLikeMapLocationShare_ === 'function' && looksLikeMapLocationShare_(link.sharedText)) return true;
    } catch (e) { /* ignore */ }
    return false;
}

function isAdminLoggedInForInitialGps_() {
    if (window._adminLoginConfirmed || window._adminCacheSessionActive) return true;
    const ls = document.getElementById('loginScreen');
    return !!(ls && ls.style.display === 'none');
}

function tryCenterAdminMapOnInitialGps_() {
    if (!map || !isAdminLoggedInForInitialGps_() || typeof window.centerMapOnInitialGps_ !== 'function') return;
    window.centerMapOnInitialGps_(map, {
        initialPos: latestUserPos,
        skip: hasAdminInitialLocationDeepLink_(),
        shouldSkip: hasAdminInitialLocationDeepLink_,
        onPosition: updateAdminUserLocationMarker_
    });
}

function startLocationWatch() {
    tryCenterAdminMapOnInitialGps_();
    if (window._adminLocationWatchId != null) return;
    if (navigator.geolocation) {
        window._adminLocationWatchId = navigator.geolocation.watchPosition(p => {
            const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
            updateAdminUserLocationMarker_(pos);
            if (map && typeof window.notifyInitialMapGpsPosition_ === 'function') {
                window.notifyInitialMapGpsPosition_(map, pos);
            }
        }, null, { enableHighAccuracy: true, maximumAge: 30000, timeout: 27000 });
    }
}

function openMasterFromQuery_() {
    if (window._adminMasterQueryHandled) return;
    const params = new URLSearchParams(window.location.search);
    const editMachineId = String(params.get('editMachine') || '').trim();
    if (editMachineId) {
        if (editMachineId.indexOf('veh:') === 0) {
            const rawVehId = editMachineId.replace(/^veh:/, '');
            window._adminMasterQueryHandled = true;
            setTimeout(async () => {
                if (typeof openEquipmentManageModal === 'function') openEquipmentManageModal('vehicle');
                if (typeof ensureAdminVehiclesLoaded_ === 'function') await ensureAdminVehiclesLoaded_();
                const vList = typeof getAdminVehicleList_ === 'function' ? getAdminVehicleList_() : [];
                const foundVeh = vList.find(v => v && String(v.id) === rawVehId);
                if (foundVeh && typeof renderEquipmentVehiclePanel_ === 'function') {
                    renderEquipmentVehiclePanel_(foundVeh);
                }
            }, 0);
            return;
        }
        const macList = Array.isArray(window.pdlMachines) ? window.pdlMachines : [];
        const foundMac = macList.find(m => m && String(m.id) === editMachineId);
        if (foundMac) {
            window._adminMasterQueryHandled = true;
            setTimeout(() => {
                if (typeof openEquipmentManageModal === 'function') {
                    openEquipmentManageModal('machine');
                } else {
                    openMasterModal();
                }
                if (typeof openEditMachineMaster === 'function') {
                    openEditMachineMaster(encodeURIComponent(JSON.stringify(foundMac)));
                }
            }, 0);
            return;
        }
    }
    const masterType = params.get('master');
    if (!masterType) return;
    const allowed = [
        'menu', 'crop', 'cropCultSetting', 'nurseryLocation', 'cropChemPlan',
        'cropWorkPlan', 'costItem', 'cropCostPlan', 'container', 'contentUnit',
        'location', 'member', 'workCategory',
        'work', 'tool', 'material', 'pesticide', 'fertilizer'
    ];
    if (!allowed.includes(masterType)) return;
    window._adminMasterQueryHandled = true;

    const requestedTab = params.get('tab');
    if (masterType === 'fertilizer' || masterType === 'pesticide') {
        window['_' + masterType + 'MasterActiveTab'] =
            ['new', 'search', 'registered'].includes(requestedTab) ? requestedTab : 'registered';
    }
    setTimeout(() => {
        openMasterModal();
        if (masterType !== 'menu') openMasterDetail(masterType);
    }, 0);
}

function loadInitData(options) {
    options = options || {};
    // 既定は裏取得。地図を塞ぐ失敗画面を避けるため、特別な理由がなければ background
    let background = options.foreground !== true;
    const bootCache = readAdminBootInitData_();
    const cached = localStorage.getItem('pMapAdminInitData');
    const hasPolygons = Object.keys(loadedPolygons || {}).length > 0;

    initDataLoadStarted = true;

    // 圃場保存中は読取を遅らせる（同時実行で保存がタイムアウトする）
    if (window._adminSyncWriteHold) {
        if (!window._adminInitDataBgRetryTimer) {
            window._adminInitDataBgRetryTimer = setTimeout(() => {
                window._adminInitDataBgRetryTimer = null;
                try { loadInitData({ background: true, light: true }); } catch (e2) { }
            }, 6000);
        }
        return null;
    }

    // 二重 getInitData を避ける（ログイン完了と mapInit のレース対策）
    if (window._adminInitDataInFlight) {
        return window._adminInitDataInFlight;
    }

    if (window._adminInitLoading) {
        try { window._adminInitLoading.done(); } catch (e) { }
        window._adminInitLoading = null;
    }
    if (!background) {
        // 手動の強制フォアグラウンド時のみ。地図は操作可能な非ブロック表示
        window._adminInitLoading = (window.AppLoading && AppLoading.start)
            ? AppLoading.start({
                label: '管理画面を準備中...',
                detail: '初期データを確認しています',
                current: 0,
                total: 3,
                delay: 0,
                blocking: false,
                lockMap: false
            })
            : null;
        if (bootCache) {
            if (window._adminInitLoading) window._adminInitLoading.update({ label: '保存データを読み込み中...', detail: '地図を先に表示します', current: 1, total: 3 });
            try { renderInitData(bootCache, { interim: true }); } catch (e) { }
        }
        if (window._adminInitLoading) window._adminInitLoading.update({ label: '最新データを取得中...', detail: 'サーバーに接続しています', current: 1, total: 3 });
    } else if (bootCache && !hasPolygons) {
        try { renderInitData(bootCache, { interim: true }); } catch (e) { }
    } else if (!bootCache && !hasPolygons && typeof showAdminSyncToast === 'function') {
        // 初回などでキャッシュが無いときも、画面を塞がず控えめに案内
        showAdminSyncToast('☁️ 圃場データを取得しています…', 'info');
    }

    const closeAdminInitLoadingSoft_ = () => {
        if (!window._adminInitLoading) return;
        try { window._adminInitLoading.done(); } catch (e) { }
        window._adminInitLoading = null;
    };

    const scheduleAdminInitRetry_ = (delayMs) => {
        if (window._adminInitDataBgRetryTimer) return;
        window._adminInitDataBgRetryTimer = setTimeout(() => {
            window._adminInitDataBgRetryTimer = null;
            try { loadInitData({ background: true, light: true }); } catch (e2) { }
        }, delayMs);
    };

    // 未同期の保存がある間は、重い再取得を後回しにして保存を先に送る
    if (!options.afterFlush && readPendingAdminSyncList_().length) {
        window._adminInitDeferredForSync = true;
        try { if (typeof abortCallGAS === 'function') abortCallGAS('getInitData'); } catch (e) { }
        schedulePendingAdminSyncFlush_();
        closeAdminInitLoadingSoft_();
        return null;
    }

    // light: 農薬・肥料など重いマスタを省略して成功率を上げる（full 指定時のみフル）
    const useLight = options.full !== true;
    // 軽量は少し短め。未デプロイでフル応答になっても切れるよう余裕は残す
    const initTimeoutMs = useLight ? 120000 : 240000;
    const initTimeoutStepMs = useLight ? 30000 : 45000;
    const initReqStartedAt = Date.now();
    const p = callGAS('getInitData', useLight ? { light: true } : {}, 1, {
        timeoutMs: initTimeoutMs,
        timeoutStepMs: initTimeoutStepMs,
        softNetRetries: 1
    }).then(data => {
        if (data && typeof data === 'object') data._fetchedAt = initReqStartedAt;
        window._adminInitDataBgFailCount = 0;
        if (window._adminInitLoading) window._adminInitLoading.update({ label: '表示データを準備中...', detail: 'マスタと圃場を反映しています', current: 2, total: 3 });
        const incomingCount = (data && Array.isArray(data.polygons)) ? data.polygons.length : 0;
        const serverLooksFull = !!(data && data.pdl && !data._light && (
            (Array.isArray(data.pdl.pesticides) && data.pdl.pesticides.length)
            || (Array.isArray(data.pdl.fertilizers) && data.pdl.fertilizers.length)
        ));
        let skipCacheForEmpty = false;
        let skipCacheForLight = false;
        // 軽量応答でフルキャッシュを潰さない（サーバーがフルを返したときは保存してよい）
        if (useLight && cached && !serverLooksFull) {
            try {
                const c = JSON.parse(cached);
                const hadHeavy = c && c.pdl && (
                    (Array.isArray(c.pdl.pesticides) && c.pdl.pesticides.length)
                    || (Array.isArray(c.pdl.fertilizers) && c.pdl.fertilizers.length)
                );
                if (hadHeavy) skipCacheForLight = true;
            } catch (e) { }
        }
        if (incomingCount === 0 && cached) {
            try {
                const c = JSON.parse(cached);
                if (c && Array.isArray(c.polygons) && c.polygons.length > 0) skipCacheForEmpty = true;
            } catch (e) { }
        }
        // 軽量応答でメモリ上の重いマスタが空にならないよう、既存キャッシュから補完
        if (useLight && cached && data && data.pdl) {
            try {
                const c = JSON.parse(cached);
                if (c && c.pdl) {
                    const heavyKeys = [
                        'pesticides', 'fertilizers', 'cropChemPlans', 'costItems',
                        'cropCostPlans', 'cropWorkPlans', 'nurseryLocations', 'cropCultSettings',
                        'deliveryDestinations'
                    ];
                    heavyKeys.forEach((k) => {
                        if ((!Array.isArray(data.pdl[k]) || !data.pdl[k].length)
                            && Array.isArray(c.pdl[k]) && c.pdl[k].length) {
                            data.pdl[k] = c.pdl[k];
                        }
                    });
                    if (c.pdl.pastReports && typeof c.pdl.pastReports === 'object'
                        && Object.keys(c.pdl.pastReports).length
                        && (!data.pdl.pastReports || !Object.keys(data.pdl.pastReports || {}).length)) {
                        data.pdl.pastReports = c.pdl.pastReports;
                    }
                    // 重いマスタを既存キャッシュから補完できた場合は、最新の軽量データ(視野地点等)を含めてキャッシュを更新する
                    skipCacheForLight = false;
                }
                if (c && (!Array.isArray(data.activeLots) || !data.activeLots.length)
                    && Array.isArray(c.activeLots) && c.activeLots.length) {
                    data.activeLots = c.activeLots;
                }
            } catch (e) { }
        }
        const skipCacheSave = skipCacheForEmpty || skipCacheForLight;
        if (data && data.pdl && window._vpLastMutatedAt && data._fetchedAt && data._fetchedAt < window._vpLastMutatedAt && Array.isArray(window.pdlViewpoints)) {
            data.pdl.viewpoints = window.pdlViewpoints;
        }
        const skipRedraw = background && (editingId || customDrawingMode || (window.isEditingFude && window.selectedFudePaths && window.selectedFudePaths.length));
        if (!skipCacheSave && !skipRedraw) {
            try {
                localStorage.setItem('pMapAdminInitData', JSON.stringify(data));
            } catch (e) {
                console.warn('InitData cache save failed:', e);
            }
        } else if (skipCacheSave) {
            console.warn('軽量/空応答のため、既存キャッシュを保持します');
        }
        if (skipRedraw) {
            persistAdminInitCache_();
            if (background) showAdminSyncToast('☁️ 読み込み完了（編集中のため地図は維持）', 'ok');
            closeAdminInitLoadingSoft_();
            return;
        }
        // 空の圃場配列で画面を消さない（ここが Admin だけ圃場が消える主因だった）
        if (incomingCount === 0) {
            const fallback = bootCache || readAdminBootInitData_();
            if (fallback && countInitPolygons_(fallback) > 0) {
                if (Object.keys(loadedPolygons || {}).length === 0) {
                    try { renderInitData(fallback, { interim: false }); } catch (e) { }
                } else {
                    try { renderInitData(Object.assign({}, data, { polygons: fallback.polygons }), { interim: false, mastersOnly: true }); } catch (e) { }
                }
                closeAdminInitLoadingSoft_();
                if (!window._adminEmptyInitRetried) {
                    window._adminEmptyInitRetried = true;
                    scheduleAdminInitRetry_(30000);
                }
                return;
            }
            if (Object.keys(loadedPolygons || {}).length > 0) {
                try { renderInitData(data, { interim: false, mastersOnly: true }); } catch (e) { }
                closeAdminInitLoadingSoft_();
                if (!window._adminEmptyInitRetried) {
                    window._adminEmptyInitRetried = true;
                    scheduleAdminInitRetry_(30000);
                }
                return;
            }
        }
        if (background && cached && data && data.polygons) {
            try {
                const oldPolys = JSON.parse(cached).polygons || [];
                if (JSON.stringify(oldPolys) === JSON.stringify(data.polygons) && Object.keys(loadedPolygons || {}).length > 0) {
                    renderInitData(data, { interim: false, mastersOnly: true });
                    showAdminSyncToast('☁️ 読み込み完了しました', 'ok');
                    closeAdminInitLoadingSoft_();
                    const mmSame = document.getElementById('masterModal');
                    if (mmSame && mmSame.style.display === 'flex' && typeof renderMasterSection === 'function') {
                        renderMasterSection();
                    }
                    return;
                }
            } catch (e) { }
        }
        renderInitData(data, { interim: false });
        if (background) showAdminSyncToast('☁️ 読み込み完了しました（最新に更新）', 'ok');
        const mm = document.getElementById('masterModal');
        if (mm && mm.style.display === 'flex' && typeof renderMasterSection === 'function') {
            renderMasterSection();
        }
        schedulePendingAdminSyncFlush_();
        closeAdminInitLoadingSoft_();
        // フル取得は軽量成功の直後に重ねない。キャッシュに重いマスタが無いときだけ、間隔を空けて1回
        if (useLight && data && !serverLooksFull && !window._adminInitDataFullScheduled) {
            const heavyReady = data.pdl && (
                (Array.isArray(data.pdl.pesticides) && data.pdl.pesticides.length)
                || (Array.isArray(data.pdl.fertilizers) && data.pdl.fertilizers.length)
            );
            if (!heavyReady) {
                window._adminInitDataFullScheduled = true;
                setTimeout(() => {
                    if (window._adminInitDataInFlight || window._adminSyncWriteHold) return;
                    try { loadInitData({ background: true, full: true, quiet: true }); } catch (e3) { }
                }, 120000);
            }
        }
    }).catch(e => {
        console.log("InitData Error:", e);
        const detail = (e && e.message) ? String(e.message).replace(/\s+/g, ' ').slice(0, 80) : '';
        const errMsg = String((e && e.message) || '');
        const isTransient = /Failed to fetch|通信に失敗|タイムアウト|一時的な通信|cancelled|Abort|NetworkError|Load failed/i.test(errMsg)
            || (e && e.name === 'AbortError')
            || (e && e.name === 'TypeError');
        const canKeepShowing = !!(cached || Object.keys(loadedPolygons || {}).length > 0 || pendingInitData);

        // 通信系の失敗では絶対に fail() オーバーレイを出さない（地図を塞がない）
        closeAdminInitLoadingSoft_();

        if (Object.keys(loadedPolygons || {}).length === 0) {
            const fallback = bootCache || readAdminBootInitData_();
            if (fallback) {
                try { renderInitData(fallback, { interim: false }); } catch (err) { }
            }
        }

        // 保存・削除を優先して読取を中断したときは失敗扱いにしない
        const suppressInitToast = window._adminSyncWriteHold
            || /cancelled/i.test(errMsg)
            || (window._adminSuppressInitFailToastUntil && Date.now() < window._adminSuppressInitFailToastUntil);
        if (suppressInitToast) {
            closeAdminInitLoadingSoft_();
            if (!window._adminInitDataBgRetryTimer) {
                window._adminInitDataBgRetryTimer = setTimeout(() => {
                    window._adminInitDataBgRetryTimer = null;
                    try { loadInitData({ background: true, light: true }); } catch (e2) { }
                }, 8000);
            }
            return;
        }

        window._adminInitDataBgFailCount = (Number(window._adminInitDataBgFailCount || 0) || 0) + 1;
        const failCount = window._adminInitDataBgFailCount;
        const delayMs = Math.min(120000, failCount === 1 ? 8000 : 20000 * Math.min(failCount, 4));
        scheduleAdminInitRetry_(isTransient ? delayMs : Math.max(delayMs, 20000));

        // すでに圃場が見えているときの裏取り失敗は案内しない（連打で赤トーストが出ていた）
        if (canKeepShowing || options.quiet) {
            console.warn('最新データの取得に失敗（表示中のデータを維持）', detail);
            return;
        }

        // まだ何も表示できないときだけ、短い案内（赤い全画面エラーは出さない）
        showAdminSyncToast(
            isTransient
                ? '⚠️ サーバーに接続できません。自動で再試行します…'
                : ('⚠️ 圃場データの取得に失敗しました' + (detail ? '（' + detail + '）' : '')),
            'error'
        );
    }).finally(() => {
        if (window._adminInitDataInFlight === p) window._adminInitDataInFlight = null;
    });
    window._adminInitDataInFlight = p;
    return p;
}

function flushPendingInitData() {
    if (!map) return;
    if (pendingInitData) {
        const data = pendingInitData;
        const interim = !!window.pendingInitDataInterim;
        // 空待ち行列で本描画を潰さない
        if (countInitPolygons_(data) === 0 && Object.keys(loadedPolygons || {}).length === 0) {
            const fallback = readAdminBootInitData_();
            if (fallback && countInitPolygons_(fallback) > 0) {
                pendingInitData = null;
                window.pendingInitDataInterim = false;
                renderInitData(fallback, { interim: false });
                return;
            }
        }
        pendingInitData = null;
        window.pendingInitDataInterim = false;
        renderInitData(data, { interim: interim });
        return;
    }
    if (Object.keys(loadedPolygons || {}).length > 0) return;
    const boot = readAdminBootInitData_();
    if (!boot) return;
    try { renderInitData(boot); } catch (e) {
        console.warn('キャッシュからの圃場描画に失敗:', e);
    }
}

function renderInitData(data, opts) {
    if (!data) return;
    const interim = !!(opts && opts.interim);
    const incomingCount = countInitPolygons_(data);
    // 地図待ち中に空データで pending を上書きすると、地図準備後に圃場0件になる
    if (incomingCount === 0 && pendingInitData && countInitPolygons_(pendingInitData) > 0) {
        if (!(opts && opts.mastersOnly)) {
            console.warn('空の圃場データは無視（待ち中のキャッシュを維持）');
            return;
        }
    }
    if (incomingCount > 0 || !pendingInitData || countInitPolygons_(pendingInitData) === 0) {
        pendingInitData = data;
        window.pendingInitDataInterim = interim;
    }
    if (!map) {
        // 地図が出るまで諦めない（Google Maps 遅延で描画スキップすると圃場が一生出ない）
        let attempts = 0;
        const tryRender = () => {
            if (map) {
                flushPendingInitData();
                return;
            }
            attempts += 1;
            if (attempts === 300) {
                console.warn('地図初期化待機中（圃場データは保持して再試行します）');
            }
            setTimeout(tryRender, attempts > 300 ? 250 : 100);
        };
        tryRender();
        return;
    }
    if (!data.pdl) {
        // Worker/Scheduleキャッシュに pdl が薄い場合でも圃場だけは描く
        if (incomingCount > 0) data.pdl = data.pdl || {};
        else {
            if (!interim && window._adminInitLoading) { window._adminInitLoading.fail('表示データがありません'); window._adminInitLoading = null; }
            return;
        }
    }
    pendingInitData = null;

    const keepLocalMasters = hasPendingAdminSyncOf_(['manageMaster']);
    const isLightPayload = !!(data._light || (opts && opts.light));
    const keepIfLight_ = (incoming, current) => {
        if (!isLightPayload) return (incoming || []);
        if (Array.isArray(incoming) && incoming.length) return incoming;
        return Array.isArray(current) ? current : [];
    };
    if (!keepLocalMasters) {
        window.pdlMachines = data.pdl.machines || [];
        const vehIncoming = (data.pdl && data.pdl.vehicles) || data.vehicles || data.mobileVehicles;
        if (Array.isArray(vehIncoming) && vehIncoming.length) {
            window.pdlMobileVehicles = vehIncoming;
            window._adminVehiclesLoaded = true;
        } else if (!window.pdlMobileVehicles || !window.pdlMobileVehicles.length) {
            try {
                const pInit = JSON.parse(localStorage.getItem('passionMapInitData') || '{}');
                if (Array.isArray(pInit.mobileVehicles) && pInit.mobileVehicles.length) {
                    window.pdlMobileVehicles = pInit.mobileVehicles;
                }
            } catch (e) { }
        }
        if (typeof window.refreshAdminMachineDisplayNames_ === 'function') {
            window.refreshAdminMachineDisplayNames_();
        }
        pdlLocations = data.pdl.locations || [];
        pdlLocationDetails = data.pdl.locationDetails || pdlLocations.map(n => ({ name: n, prefecture: '', city: '', climate: '' }));
        if (data.pdl.locationDetails && data.pdl.locationDetails.length) {
            pdlLocations = data.pdl.locationDetails.map(l => l.name);
        }
        if (Array.isArray(data.pdl.viewpoints) && !(window._vpLastMutatedAt && data._fetchedAt && data._fetchedAt < window._vpLastMutatedAt)) {
            window.pdlViewpoints = data.pdl.viewpoints;
        } else if (!Array.isArray(window.pdlViewpoints)) {
            window.pdlViewpoints = [];
        }
        if (Array.isArray(data.pdl.userLocations) && data.pdl.userLocations.length) {
            window.pdlUserLocations = data.pdl.userLocations;
        }
        if (typeof window.vpUserLoc_ === 'function') {
            try {
                const resolvedLoc = window.vpUserLoc_();
                if (resolvedLoc && typeof vpApplyResolvedAccountLocToOpenForm_ === 'function') {
                    vpApplyResolvedAccountLocToOpenForm_(resolvedLoc);
                }
            } catch (e) { }
        }
        pdlConditions = data.pdl.conditions || [];
        pdlStatuses = data.pdl.statuses || [];
        toukiList = data.toukiList || [];
        pdlCrops = data.pdl.crops || [];
        pdlContainers = data.pdl.containers || [];
        pdlContainerNames = data.pdl.containerNames || (pdlContainers || []).map(c => c.name || c);
        pdlWorkMaster = data.pdl.workMaster || [];
        pdlTools = data.pdl.tools || [];
        pdlMaterials = data.pdl.materials || [];
        if (window.InventoryUI) window.InventoryUI.onInitData(pdlMaterials);
        if (window.PassionMapNotifications) window.PassionMapNotifications.onInitData();
        pdlPesticides = keepIfLight_(data.pdl.pesticides, pdlPesticides);
        pdlFertilizers = keepIfLight_(data.pdl.fertilizers, pdlFertilizers);
        pdlCropChemPlans = keepIfLight_(data.pdl.cropChemPlans, pdlCropChemPlans);
        pdlCostItems = keepIfLight_(data.pdl.costItems, pdlCostItems);
        pdlCropCostPlans = keepIfLight_(data.pdl.cropCostPlans, pdlCropCostPlans);
        pdlCropWorkPlans = keepIfLight_(data.pdl.cropWorkPlans, pdlCropWorkPlans);
        pdlNurseryLocations = keepIfLight_(data.pdl.nurseryLocations, pdlNurseryLocations);
        pdlCropCultSettings = keepIfLight_(data.pdl.cropCultSettings, pdlCropCultSettings);
        pdlInspections = keepIfLight_(data.pdl.inspections, pdlInspections);
        pdlWorkCategories = data.pdl.workCategories || ["圃場作業", "事務作業", "保全・整備"];
        pdlContentUnits = data.pdl.contentUnits || ['kg', 'g', '本', 'パック', '個', '束'];
        pdlMachineTypes = data.pdl.machineTypes || ["トラクター", "ドローン"];
        pdlMachineGroups = data.pdl.machineGroups || ["圃場", "出荷"];
        pdlHitchTypes = data.pdl.hitchTypes || [];
        pdlMachineMakers = data.pdl.machineMakers || [];
        window.pdlMachineMakers = pdlMachineMakers;
        if ((!data.pdl.machineGroups || !data.pdl.machineGroups.length) && Array.isArray(data.pdl.machineCategories)
            && data.pdl.machineCategories.length && !data.pdl.machineCategories.some(c => c === 'トラクター' || c === 'ドローン')) {
            pdlMachineGroups = data.pdl.machineCategories;
        }
    }
    openMasterFromQuery_();

    const html = (list) => list.map(l => `<option value="${l}">${l}</option>`).join('');
    const locEl = document.getElementById('fieldLocation');
    const condEl = document.getElementById('fieldCondition');
    const statEl = document.getElementById('fieldStatus');
    if (locEl) locEl.innerHTML = '<option value="">未選択</option>' + html(pdlLocations);
    if (condEl) condEl.innerHTML = '<option value="">未選択</option>' + html(pdlConditions);
    if (statEl) {
        statEl.innerHTML = '<option value="">未選択</option>' + html(pdlStatuses) + '<option value="ADD_NEW" style="color:#1976d2;font-weight:bold;">➕ 新規項目追加...</option><option value="MANAGE_STATUS" style="color:#d32f2f;font-weight:bold;">⚙️ 項目の編集・削除...</option>';
        statEl.setAttribute('onchange', 'handleStatusSelect(this)');
    }

    // 🌟防御：空（0件）のデータで、表示済み／キャッシュの圃場・看板を消さない
    const incomingPolys = Array.isArray(data.polygons) ? data.polygons : [];
    const mastersOnly = !!(opts && opts.mastersOnly);
    if (mastersOnly || (incomingPolys.length === 0 && Object.keys(loadedPolygons).length > 0)) {
        if (!mastersOnly) console.warn('取得データの圃場が0件のため、表示中の圃場・看板を保持します（マスタのみ更新）');
        if (!interim && window._adminInitLoading) { window._adminInitLoading.update({ label: '表示を更新しました', detail: '既存の圃場表示を保持しました', current: 1, total: 1 }); window._adminInitLoading.done(); window._adminInitLoading = null; }
        return;
    }
    if (incomingPolys.length === 0) {
        const fallback = readAdminBootInitData_();
        if (fallback && countInitPolygons_(fallback) > 0) {
            console.warn('取得圃場0件のためキャッシュから描画します', fallback._bootSource || '');
            renderInitData(fallback, { interim: false });
            return;
        }
        console.warn('描画できる圃場データがありません');
        if (!interim && window._adminInitLoading) { window._adminInitLoading.done(); window._adminInitLoading = null; }
        return;
    }
    console.log('圃場・看板の描画開始:', incomingPolys.length + '件');

    const pendingLocals = preservePendingLocalPolygons_();
    for (let id in loadedPolygons) {
        if (loadedPolygons[id].polygon) loadedPolygons[id].polygon.setMap(null);
        if (loadedPolygons[id].marker) loadedPolygons[id].marker.setMap(null);
    }
    loadedPolygons = {};
    window.loadedPolygons = loadedPolygons;

    window.pdlSignLinks = data.pdl.signLinks || {};
    // 🌟修正：スマホが固まらないように「50個ずつゆっくり」読み込む処理（チャンク処理）
    if (data.polygons) {
        const chunkSize = 50; // 1回に描画する数
        let currentIndex = 0;
        if (!interim && window._adminInitLoading) window._adminInitLoading.update({ label: '圃場・看板を描画中...', detail: `0 / ${data.polygons.length} 件`, current: 0, total: Math.max(1, data.polygons.length) });
        const drawId = (window._adminMapDrawId = (window._adminMapDrawId || 0) + 1);

        function renderChunk() {
            if (drawId !== window._adminMapDrawId) return;
            let end = Math.min(currentIndex + chunkSize, data.polygons.length);
            for (; currentIndex < end; currentIndex++) {
                let f = data.polygons[currentIndex];
                try {
                    if (f.coords && f.coords.length === 1) f.linkedSigns = window.pdlSignLinks[f.id] || "";
                    createPolygonObject(f);
                } catch (err) {
                    console.warn('圃場/看板の描画スキップ:', f && f.id, err);
                }
            }
            if (!interim && window._adminInitLoading) window._adminInitLoading.update({ detail: `${currentIndex} / ${data.polygons.length} 件`, current: currentIndex, total: Math.max(1, data.polygons.length) });

            if (currentIndex < data.polygons.length) {
                // まだ残っていたら、50ミリ秒だけ休んでから次を描画（これでスマホがフリーズしません！）
                setTimeout(renderChunk, 50);
            } else {
                // 全部の描画が終わったら検索機能をセット
                (pendingLocals || []).forEach(p => {
                    if (p && p.id && !loadedPolygons[p.id]) {
                        try { createPolygonObject(p); } catch (e) { }
                    }
                });
                updateAdminLegend();
                if (typeof setupSearch === 'function') setupSearch();
                if (!interim && window._adminInitLoading) { window._adminInitLoading.done(); window._adminInitLoading = null; }
            }
        }
        renderChunk(); // 最初の50個を描き始める
    } else {
        if (typeof setupSearch === 'function') setupSearch();
        if (!interim && window._adminInitLoading) { window._adminInitLoading.done(); window._adminInitLoading = null; }
    }
    if (!interim && pendingMapDeepLink && pendingMapDeepLink.fieldId) {
        tryFocusFieldById(pendingMapDeepLink.fieldId, 0);
    }
}

function updateAdminLegend() {
    let legendDiv = document.getElementById('adminLegendUI');
    if (!legendDiv) {
        legendDiv = document.createElement('div');
        legendDiv.id = 'adminLegendUI';
        legendDiv.style.cssText = 'position:absolute; bottom:20px; left:20px; background:rgba(255,255,255,0.9); padding:10px; border-radius:8px; z-index:1000; box-shadow:0 2px 10px rgba(0,0,0,0.2); max-height: 200px; overflow-y: auto; font-size:12px; pointer-events:none;';
        document.getElementById('map').appendChild(legendDiv);
    }
    let html = '<div style="font-weight:bold; margin-bottom:5px; font-size:13px; color:#333;">🚜 稼働状況</div>';
    html += `<div style="display:flex; align-items:center; margin-bottom:3px;"><div style="width:12px; height:12px; background:#9E9E9E; border-radius:50%; margin-right:5px;"></div><span style="color:#333;">未使用</span></div>`;
    for (let status in adminStatusColors) {
        if (status === '使用中' || status === '苗床 野菜 兼用') continue;
        html += `<div style="display:flex; align-items:center; margin-bottom:3px;"><div style="width:12px; height:12px; background:${adminStatusColors[status]}; border-radius:50%; margin-right:5px;"></div><span style="color:#333;">${status}</span></div>`;
    }
    legendDiv.innerHTML = html;
}

window._adminAllLogs = [];
window._adminLogKind = 'すべて';

window.closeAdminAllLogsModal_ = function () {
    const modal = document.getElementById('adminAllLogsModal');
    if (modal) modal.style.display = 'none';
};

window.openAdminAllLogsModal_ = function () {
    const modal = document.getElementById('adminAllLogsModal');
    if (!modal) return;
    modal.style.display = 'flex';
    window.loadAdminAllLogs_();
};

function formatAdminLogTime_(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('ja-JP', {
        timeZone: 'Asia/Tokyo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function escapeAdminLogHtml_(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

window.setAdminLogKind_ = function (kind) {
    window._adminLogKind = kind || 'すべて';
    window.renderAdminAllLogs_();
};

window.renderAdminAllLogs_ = function () {
    const body = document.getElementById('adminAllLogsBody');
    const kindsEl = document.getElementById('adminAllLogsKinds');
    const q = String((document.getElementById('adminAllLogsQuery') || {}).value || '').trim().toLowerCase();
    const kind = window._adminLogKind || 'すべて';
    const all = Array.isArray(window._adminAllLogs) ? window._adminAllLogs : [];
    const kinds = ['すべて', '操作', '在庫', '機械'];
    if (kindsEl) {
        kindsEl.innerHTML = kinds.map((k) => {
            const on = k === kind;
            const count = k === 'すべて' ? all.length : all.filter((row) => row.kind === k).length;
            return `<button type="button" onclick="setAdminLogKind_('${k}')" style="border:1px solid ${on ? '#1565C0' : '#CFD8DC'}; background:${on ? '#1565C0' : '#fff'}; color:${on ? '#fff' : '#455A64'}; border-radius:999px; padding:5px 10px; font-size:12px; font-weight:bold; cursor:pointer;">${k} ${count}</button>`;
        }).join('');
    }
    if (!body) return;
    const rows = all.filter((row) => {
        if (kind !== 'すべて' && row.kind !== kind) return false;
        if (!q) return true;
        return [row.actor, row.action, row.target, row.detail, row.kind].join(' ').toLowerCase().includes(q);
    });
    if (!rows.length) {
        body.innerHTML = '<div style="text-align:center; color:#90A4AE; padding:28px 8px; font-weight:bold;">表示できるログはありません</div>';
        return;
    }
    body.innerHTML = rows.map((row) => {
        const tone = row.kind === '在庫' ? '#E8F5E9' : (row.kind === '機械' ? '#FFF3E0' : '#E3F2FD');
        const ink = row.kind === '在庫' ? '#2E7D32' : (row.kind === '機械' ? '#E65100' : '#1565C0');
        return `<div style="background:#fff; border:1px solid #ECEFF1; border-radius:10px; padding:10px 12px; margin-bottom:8px;">
          <div style="display:flex; justify-content:space-between; gap:8px; align-items:center; margin-bottom:4px;">
            <span style="background:${tone}; color:${ink}; font-size:11px; font-weight:bold; border-radius:999px; padding:2px 8px;">${escapeAdminLogHtml_(row.kind)} · ${escapeAdminLogHtml_(row.action)}</span>
            <span style="font-size:11px; color:#90A4AE; white-space:nowrap;">${escapeAdminLogHtml_(formatAdminLogTime_(row.at))}</span>
          </div>
          <div style="font-size:13px; font-weight:bold; color:#263238;">${escapeAdminLogHtml_(row.target || '（対象なし）')}</div>
          <div style="font-size:12px; color:#546E7A; margin-top:2px;">${escapeAdminLogHtml_(row.actor || 'システム')}${row.detail ? ' · ' + escapeAdminLogHtml_(row.detail) : ''}</div>
        </div>`;
    }).join('');
};

window.loadAdminAllLogs_ = async function () {
    const body = document.getElementById('adminAllLogsBody');
    if (body) body.innerHTML = '<div style="text-align:center; color:#607D8B; padding:28px 8px; font-weight:bold;">読み込み中...</div>';
    try {
        const res = await callGAS('getUnifiedLogs', { limit: 250 });
        window._adminAllLogs = (res && Array.isArray(res.logs)) ? res.logs : [];
        window.renderAdminAllLogs_();
    } catch (e) {
        if (body) {
            body.innerHTML = '<div style="color:#C62828; font-weight:bold; padding:16px;">ログを読み込めませんでした: '
                + escapeAdminLogHtml_(e && e.message ? e.message : e) + '</div>';
        }
    }
};

window.openMasterModal = () => {
    if (typeof window.closeEquipmentManageModal === 'function') {
        try { window.closeEquipmentManageModal({ keepMaster: true }); } catch (e) { }
    }
    window._equipmentManageActive = false;
    ensureJpCitiesLoaded();
    renderMasterSection();
    document.getElementById('masterModal').style.display = 'flex';
};

/** マスタ詳細の描画先（通常は masterSections、機械管理モーダル時は equipmentManageBody） */
window.getMasterSectionsTargetEl_ = () => {
    const equip = !!window._equipmentManageActive;
    const tab = window._equipmentManageTab;
    if (equip && (tab === 'machine' || tab === 'tool' || tab === 'inspection' || currentActiveMasterType === 'machine' || currentActiveMasterType === 'tool' || currentActiveMasterType === 'inspection')) {
        const el = document.getElementById('equipmentManageBody');
        if (el) return el;
    }
    return document.getElementById('masterSections');
};

window._equipmentManageActive = false;
window._equipmentManageTab = 'machine';
window._adminVehicleTypes = ['軽トラ', '軽バン', '軽四', '普通車'];
window._adminVehPhotoB64 = '';

window.openEquipmentManageModal = (tab) => {
    window._equipmentManageActive = true;
    window._equipmentManageTab = tab || window._equipmentManageTab || 'machine';
    // 車両データを事前に裏読み（Prefetch）しておくことで、車両タブを開く時に0秒で表示
    try { window.ensureAdminVehiclesLoaded_(); } catch (e) { }
    const mm = document.getElementById('masterModal');
    if (mm) mm.style.display = 'none';
    const modal = document.getElementById('equipmentManageModal');
    if (modal) modal.style.display = 'flex';
    switchEquipmentManageTab(window._equipmentManageTab);
};

window.openEquipmentManageFromMaster_ = () => {
    window._equipmentOpenedFromMaster = true;
    if (typeof window.openEquipmentManageModal === 'function') window.openEquipmentManageModal('machine');
};

window.closeEquipmentManageModal = (opts) => {
    const fromMaster = !!window._equipmentOpenedFromMaster;
    window._equipmentManageActive = false;
    const modal = document.getElementById('equipmentManageModal');
    if (modal) modal.style.display = 'none';
    const body = document.getElementById('equipmentManageBody');
    if (body) body.innerHTML = '';
    if (opts && opts.keepMaster) {
        window._equipmentOpenedFromMaster = false;
    }
    if (!(opts && opts.keepMaster)) {
        if (currentActiveMasterType === 'machine' || currentActiveMasterType === 'tool' || currentActiveMasterType === 'inspection') {
            currentActiveMasterType = null;
        }
        if (fromMaster) {
            window._equipmentOpenedFromMaster = false;
            const mm = document.getElementById('masterModal');
            if (mm) {
                currentActiveMasterType = null;
                mm.style.display = 'flex';
                if (typeof renderMasterMenu === 'function') renderMasterMenu();
            }
        }
    }
};

window.switchEquipmentManageTab = (tab) => {
    const next = (tab === 'vehicle' || tab === 'tool' || tab === 'inspection') ? tab : 'machine';
    window._equipmentManageTab = next;
    window._equipmentManageActive = true;
    const styles = {
        machine: { on: '#43A047', bg: '#e8f5e9', fg: '#2e7d32' },
        vehicle: { on: '#FB8C00', bg: '#fff3e0', fg: '#e65100' },
        tool: { on: '#5C6BC0', bg: '#e8eaf6', fg: '#3949ab' },
        inspection: { on: '#00897B', bg: '#e0f2f1', fg: '#00695c' }
    };
    ['machine', 'vehicle', 'tool', 'inspection'].forEach(t => {
        const btn = document.getElementById('equipmentTab_' + t);
        if (!btn) return;
        const active = t === next;
        const s = styles[t];
        btn.style.borderBottom = active ? ('3px solid ' + s.on) : '3px solid transparent';
        btn.style.background = active ? s.bg : '#fff';
        btn.style.color = active ? s.fg : '#666';
    });
    if (next === 'vehicle') {
        currentActiveMasterType = null;
        renderEquipmentVehiclePanel_();
        return;
    }
    openMasterDetail(next);
};

window.getAdminVehicleList_ = () => {
    let list = window.pdlMobileVehicles;
    if (!list || (Array.isArray(list) && !list.length)) {
        try {
            const adminCache = JSON.parse(localStorage.getItem('pMapAdminInitData') || '{}');
            const vList = (adminCache.pdl && adminCache.pdl.vehicles) || adminCache.vehicles;
            if (Array.isArray(vList) && vList.length) {
                window.pdlMobileVehicles = vList;
                list = vList;
            } else {
                const pMapCache = JSON.parse(localStorage.getItem('passionMapInitData') || '{}');
                if (Array.isArray(pMapCache.mobileVehicles) && pMapCache.mobileVehicles.length) {
                    window.pdlMobileVehicles = pMapCache.mobileVehicles;
                    list = pMapCache.mobileVehicles;
                }
            }
        } catch (e) { }
    }
    if (Array.isArray(list)) return list;
    if (list && typeof list === 'object') {
        return Object.keys(list).map(k => Object.assign({ id: k }, list[k]));
    }
    return [];
};

window.setAdminVehicleList_ = (arr) => {
    window.pdlMobileVehicles = Array.isArray(arr) ? arr : [];
    window._adminVehiclesLoaded = true;
    try { persistAdminInitCache_(); } catch (e) { }
};

window.adminVehicleDisplayName_ = (v) => {
    if (!v) return '';
    if (window.MachineTaxonomy && MachineTaxonomy.getDisplayName) {
        try { return MachineTaxonomy.getDisplayName(Object.assign({}, v, { isVehicle: true })) || ''; } catch (e) { }
    }
    const type = String(v.vehicleType || v.type || '').trim();
    const plate = String(v.plateNumber || '').trim();
    if (type && plate) return type + ' ' + plate;
    return plate || type || v.id || '';
};

window.ensureAdminVehiclesLoaded_ = async (force) => {
    if (!force && window._adminVehiclesLoaded && Array.isArray(window.pdlMobileVehicles)) {
        return window.getAdminVehicleList_();
    }
    if (window._adminVehiclesPromise) {
        return window._adminVehiclesPromise;
    }
    const current = window.getAdminVehicleList_();
    if (!force && current.length > 0) {
        window._adminVehiclesLoaded = true;
    }
    window._adminVehiclesPromise = (async () => {
        try {
            const res = await callGAS('vehicle_loadAll', {}, 1, { jumpQueue: true, timeoutMs: 30000 });
            const map = (res && res.vehicles) ? res.vehicles : {};
            const arr = Object.keys(map).map(id => Object.assign({ id }, map[id]));
            window.pdlMobileVehicles = arr;
            window._adminVehiclesLoaded = true;
            try { persistAdminInitCache_(); } catch (e) { }
            return arr;
        } catch (e) {
            console.warn('vehicle_loadAll failed', e);
            if (!Array.isArray(window.pdlMobileVehicles)) {
                window.pdlMobileVehicles = [];
            }
            return window.getAdminVehicleList_();
        } finally {
            window._adminVehiclesPromise = null;
        }
    })();
    return window._adminVehiclesPromise;
};

window.renderEquipmentVehiclePanel_ = async (editVehicle) => {
    const body = document.getElementById('equipmentManageBody');
    if (!body) return;

    const currentList = window.getAdminVehicleList_();
    const hasData = currentList && currentList.length > 0;
    const isLoaded = !!window._adminVehiclesLoaded;

    // キャッシュやデータが全くなく、未取得の場合のみスピナーを表示して完了を待つ
    if (!hasData && !isLoaded) {
        body.innerHTML = `
          <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:240px; color:#666;">
            <div style="width:36px; height:36px; border:3px solid #ffe0b2; border-top-color:#e65100; border-radius:50%; animation:spinAdminVeh 0.8s linear infinite; margin-bottom:12px;"></div>
            <div style="font-weight:bold; font-size:14px; color:#e65100;">車両データを読み込み中...</div>
          </div>
          <style>@keyframes spinAdminVeh { to { transform: rotate(360deg); } }</style>
        `;
        await ensureAdminVehiclesLoaded_();
        if (window._equipmentManageTab !== 'vehicle') return;
    } else if (!isLoaded) {
        // キャッシュデータで即時描画しつつ、バックグラウンドで最新を取得
        ensureAdminVehiclesLoaded_().then(() => {
            if (window._equipmentManageActive && window._equipmentManageTab === 'vehicle') {
                const editInput = document.getElementById('admin_veh_edit_id');
                if (!editInput || !editInput.value) {
                    window.renderEquipmentVehiclePanel_(editVehicle);
                }
            }
        });
    }

    const list = window.getAdminVehicleList_().slice().sort((a, b) =>
        String(a.plateNumber || '').localeCompare(String(b.plateNumber || ''), 'ja'));
    const editing = editVehicle || null;
    const types = (window._adminVehicleTypes || []).slice();
    list.forEach(v => {
        const t = String(v.vehicleType || v.type || '').trim();
        if (t && types.indexOf(t) < 0) types.push(t);
    });
    window._adminVehicleTypes = types;
    if (editing && editing.vehicleType && types.indexOf(editing.vehicleType) < 0) types.push(editing.vehicleType);
    const typeOpts = types.map(t => {
        const sel = editing && String(editing.vehicleType || editing.type || '') === t ? ' selected' : '';
        return `<option value="${String(t).replace(/"/g, '&quot;')}"${sel}>${t}</option>`;
    }).join('');
    const mainCat = editing
        ? ((window.MachineTaxonomy && MachineTaxonomy.normalizeMainCategory)
            ? MachineTaxonomy.normalizeMainCategory('vehicle', editing.mainCategory || editing.group || editing.driveType)
            : (editing.mainCategory || editing.driveType || '自動車'))
        : '自動車';
    const regDate = editing && editing.registrationDate
        ? String(editing.registrationDate).replace(/\//g, '-').slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    window._adminVehPhotoB64 = '';

    let listRows = '';
    if (!list.length) {
        listRows = '<tr><td colspan="2" style="padding:20px; text-align:center; color:#888;">登録された車両はありません</td></tr>';
    } else {
        list.forEach(v => {
            const safe = encodeURIComponent(JSON.stringify(v));
            const sub = [v.mainCategory || v.driveType, v.vehicleType || v.type, (v.mileage === 0 || v.mileage) ? (v.mileage + ' km') : '', v.model].filter(Boolean).join(' / ');
            listRows += `<tr style="border-bottom:1px solid #eee;">
              <td style="padding:10px; vertical-align:middle;">
                <div style="font-weight:bold; color:#333; font-size:14px;">${adminVehicleDisplayName_(v) || '(未設定)'}</div>
                <div style="font-size:11px; color:#e65100; margin-top:2px;">${sub || '-'}</div>
              </td>
              <td style="padding:10px; vertical-align:middle; text-align:right; white-space:nowrap;">
                <button type="button" onclick="openAdminVehicleEdit('${safe}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button>
                <button type="button" onclick="deleteAdminVehicle('${String(v.id || '').replace(/'/g, "\\'")}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>
              </td>
            </tr>`;
        });
    }

    const formTitle = editing ? '✏️ 車両を編集' : '➕ 新規登録';
    const formColor = editing ? '#FF9800' : '#4CAF50';
    body.innerHTML = `
      <div style="display:flex; gap:20px; min-height:100%; height:100%; align-items:stretch; flex-wrap:wrap; box-sizing:border-box;">
        <div style="flex:1; min-width:320px; max-width:420px; display:flex; flex-direction:column; min-height:0;">
          <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; flex:1; min-height:0; display:flex; flex-direction:column; box-sizing:border-box; margin-bottom:0;">
            <h4 style="margin-top:0; margin-bottom:10px; color:${formColor}; font-size:15px; border-bottom:2px solid ${formColor}; padding-bottom:5px; flex-shrink:0;">${formTitle}</h4>
            <div style="flex:1; min-height:0; overflow-y:auto;">
              <input type="hidden" id="admin_veh_edit_id" value="${editing ? String(editing.id || '').replace(/"/g, '&quot;') : ''}">
              <div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">ナンバー（登録番号）*</label>
                <input type="text" id="admin_veh_plate" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例：徳島 480 あ 1234" value="${editing ? String(editing.plateNumber || '').replace(/"/g, '&quot;') : ''}">
                <label style="font-size:12px; font-weight:bold; color:#555;">用途別分類</label>
                <select id="admin_veh_main" class="form-input" style="margin-bottom:0; padding:8px;">
                  <option value="自動車"${mainCat === '自動車' ? ' selected' : ''}>自動車</option>
                  <option value="作業機"${mainCat === '作業機' ? ' selected' : ''}>作業機</option>
                </select>
                <label style="font-size:12px; font-weight:bold; color:#555;">ナンバー区分</label>
                <div style="display:flex; gap:5px;">
                  <select id="admin_veh_type" class="form-input" style="flex:1; margin-bottom:0; padding:8px;">${typeOpts}</select>
                  <button type="button" onclick="addAdminVehicleType_()" style="padding:8px; border-radius:4px; border:1px solid #ccc;" title="ナンバー区分を追加">➕</button>
                </div>
                <label style="font-size:12px; font-weight:bold; color:#555;">番号 / 型式</label>
                <div style="display:flex; gap:5px;">
                  <input type="text" id="admin_veh_number" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" placeholder="管理番号" value="${editing ? String(editing.vehicleNumber || editing.machineNumber || '').replace(/"/g, '&quot;') : ''}">
                  <input type="text" id="admin_veh_model" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" placeholder="型式" value="${editing ? String(editing.model || '').replace(/"/g, '&quot;') : ''}">
                </div>
                <label style="font-size:12px; font-weight:bold; color:#555;">走行距離(km) / 登録日</label>
                <div style="display:flex; gap:5px;">
                  <input type="number" id="admin_veh_mileage" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" placeholder="例: 12000" value="${editing && (editing.mileage === 0 || editing.mileage) ? editing.mileage : ''}">
                  <input type="date" id="admin_veh_date" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" value="${regDate}">
                </div>
                <label style="font-size:12px; font-weight:bold; color:#555;">状態</label>
                <select id="admin_veh_status" class="form-input" style="margin-bottom:0; padding:8px;">
                  <option value="使用可能"${(!editing || !editing.status || editing.status === '使用可能') ? ' selected' : ''}>使用可能</option>
                  <option value="整備中"${(editing && editing.status === '整備中') ? ' selected' : ''}>整備中</option>
                  <option value="使用不可"${(editing && editing.status === '使用不可') ? ' selected' : ''}>使用不可</option>
                </select>
                <label style="font-size:12px; font-weight:bold; color:#555;">写真</label>
                <div id="admin_veh_photo_preview" style="min-height:70px; background:#f5f5f5; border:1px dashed #bbb; border-radius:8px; display:flex; align-items:center; justify-content:center; overflow:hidden; margin-bottom:4px;">
                  ${editing && editing.photo ? `<img src="${String(editing.photo).replace(/"/g, '&quot;')}" style="max-width:100%; max-height:120px;">` : '<div style="color:#888; font-size:12px; padding:10px;">写真未登録</div>'}
                </div>
                <input type="file" accept="image/*" onchange="previewAdminVehiclePhoto_(this)" style="width:100%; font-size:12px;">
                <button type="button" onclick="saveAdminVehicle()" style="background:${formColor}; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">${editing ? '更新する' : '車両を追加する'}</button>
                ${editing ? '<button type="button" onclick="renderEquipmentVehiclePanel_()" style="background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>' : ''}
              </div>
            </div>
          </div>
        </div>
        <div style="flex:1.5; min-width:320px; display:flex; flex-direction:column; min-height:0;">
          <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; flex:1; min-height:0; display:flex; flex-direction:column; box-sizing:border-box;">
            <div style="font-weight:bold; font-size:15px; color:#333; margin-bottom:12px; padding-bottom:8px; border-bottom:2px solid #e0e0e0; flex-shrink:0;">登録済みデータ一覧 (${list.length}件)</div>
            <div style="flex:1; min-height:0; overflow-y:auto;">
              <table style="width:100%; border-collapse:collapse; font-size:13px;">
                <thead>
                  <tr style="background:#f4f6f8; text-align:left; border-bottom:2px solid #e0e0e0; color:#555;">
                    <th style="padding:10px;">名称 / 詳細</th>
                    <th style="padding:10px; width:110px; text-align:right;">操作</th>
                  </tr>
                </thead>
                <tbody>${listRows}</tbody>
              </table>
            </div>
          </div>
        </div>
      </div>`;
};

window.addAdminVehicleType_ = () => {
    const val = prompt('新しいナンバー区分を入力してください（例：軽トラ、普通車、トラック）');
    if (!val) return;
    const name = val.trim();
    if (!name) return;
    if (!window._adminVehicleTypes) window._adminVehicleTypes = [];
    if (window._adminVehicleTypes.indexOf(name) < 0) window._adminVehicleTypes.push(name);
    const sel = document.getElementById('admin_veh_type');
    if (sel) {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        sel.appendChild(opt);
        sel.value = name;
    }
};

window.previewAdminVehiclePhoto_ = (input) => {
    window._adminVehPhotoB64 = '';
    const preview = document.getElementById('admin_veh_photo_preview');
    if (!input.files || !input.files[0]) return;
    const file = input.files[0];
    const reader = new FileReader();
    reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
            const cvs = document.createElement('canvas');
            let w = img.width, h = img.height, max = 1200;
            if (w > h && w > max) { h *= max / w; w = max; }
            else if (h > max) { w *= max / h; h = max; }
            cvs.width = w; cvs.height = h;
            cvs.getContext('2d').drawImage(img, 0, 0, w, h);
            window._adminVehPhotoB64 = cvs.toDataURL('image/jpeg', 0.8);
            if (preview) preview.innerHTML = `<img src="${window._adminVehPhotoB64}" style="max-width:100%; max-height:120px;">`;
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
};

window.openAdminVehicleEdit = (encoded) => {
    try {
        const v = JSON.parse(decodeURIComponent(encoded));
        renderEquipmentVehiclePanel_(v);
    } catch (e) {
        customAlert('編集データを開けませんでした');
    }
};

window.saveAdminVehicle = async () => {
    const plateNumber = (document.getElementById('admin_veh_plate') || {}).value.trim();
    if (!plateNumber) { customAlert('ナンバーを入力してください'); return; }
    const editId = (document.getElementById('admin_veh_edit_id') || {}).value || '';
    const existing = window.getAdminVehicleList_().find(x => String(x.id) === String(editId));
    const mileageRaw = (document.getElementById('admin_veh_mileage') || {}).value;
    const mainCategory = (document.getElementById('admin_veh_main') || {}).value || (existing ? (existing.mainCategory || existing.group || '自動車') : '自動車');
    const vehicleType = (document.getElementById('admin_veh_type') || {}).value || '';
    const vehicleNumber = ((document.getElementById('admin_veh_number') || {}).value || '').trim();
    const model = ((document.getElementById('admin_veh_model') || {}).value || '').trim();
    const driveType = mainCategory === '作業機' ? '作業車両' : '移動車両';
    const payload = {
        id: existing ? existing.id : ('v_' + Date.now()),
        plateNumber,
        mainCategory,
        group: mainCategory,
        vehicleType,
        type: vehicleType,
        vehicleNumber,
        machineNumber: vehicleNumber,
        model,
        mileage: mileageRaw === '' ? '' : Number(mileageRaw),
        driveType,
        registrationDate: (document.getElementById('admin_veh_date') || {}).value || '',
        photoBase64: window._adminVehPhotoB64 || '',
        photoFilename: plateNumber.replace(/\s+/g, '_') + '.jpg',
        photo: existing ? (existing.photo || '') : '',
        status: (document.getElementById('admin_veh_status') || {}).value || (existing ? (existing.status || '使用可能') : '使用可能'),
        lat: existing ? (existing.lat || '') : '',
        lng: existing ? (existing.lng || '') : ''
    };
    showAdminSyncToast(existing ? '✅ 更新しました（同期中…）' : '✅ 追加しました（同期中…）', 'ok');
    try {
        const result = await callGAS('vehicle_saveVehicle', payload);
        const saved = {
            id: payload.id,
            plateNumber: payload.plateNumber,
            photo: (result && result.photo) || payload.photo || '',
            mileage: payload.mileage,
            driveType: payload.driveType,
            mainCategory: payload.mainCategory,
            group: payload.mainCategory,
            vehicleType: payload.vehicleType,
            type: payload.vehicleType,
            vehicleNumber: payload.vehicleNumber,
            machineNumber: payload.vehicleNumber,
            model: payload.model,
            registrationDate: payload.registrationDate,
            status: payload.status,
            lat: payload.lat,
            lng: payload.lng
        };
        let list = window.getAdminVehicleList_().slice();
        const idx = list.findIndex(x => String(x.id) === String(saved.id));
        if (idx >= 0) list[idx] = Object.assign({}, list[idx], saved);
        else list.push(saved);
        window.setAdminVehicleList_(list);
        window._adminVehPhotoB64 = '';
        showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
        renderEquipmentVehiclePanel_();
    } catch (e) {
        customAlert('保存に失敗しました: ' + (e.message || e));
    }
};

window.deleteAdminVehicle = async (id) => {
    if (!id) return;
    const v = window.getAdminVehicleList_().find(x => String(x.id) === String(id));
    const label = adminVehicleDisplayName_(v) || id;
    if (!await customConfirm(`車両「${label}」を削除しますか？`)) return;
    try {
        await callGAS('vehicle_deleteVehicle', { id });
        window.setAdminVehicleList_(window.getAdminVehicleList_().filter(x => String(x.id) !== String(id)));
        showAdminSyncToast('☁️ 削除しました', 'ok');
        renderEquipmentVehiclePanel_();
    } catch (e) {
        customAlert('削除に失敗しました: ' + (e.message || e));
    }
};

/** 詳細作業の複数枠 → カンマ区切り文字列 */
window.collectDetailWorksFromInputs = (containerId) => {
    const box = document.getElementById(containerId);
    if (!box) return '';
    return Array.from(box.querySelectorAll('.detail-work-input'))
        .map(el => (el.value || '').trim())
        .filter(Boolean)
        .join(',');
};

window.addDetailWorkRow = (containerId, value = '', placeholder = '詳細作業名') => {
    const box = document.getElementById(containerId);
    if (!box) return;
    const row = document.createElement('div');
    row.className = 'detail-work-row';
    row.style.cssText = 'display:flex; gap:6px; align-items:center; margin-bottom:6px;';
    const safeVal = String(value || '').replace(/"/g, '&quot;');
    const safePh = String(placeholder || '詳細作業名').replace(/"/g, '&quot;');
    row.innerHTML = `<input type="text" class="form-input detail-work-input" style="flex:1; margin-bottom:0; padding:8px;" placeholder="${safePh}" value="${safeVal}"><button type="button" onclick="this.closest('.detail-work-row').remove()" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:8px 10px; font-weight:bold; cursor:pointer; flex-shrink:0;">×</button>`;
    box.appendChild(row);
    const input = row.querySelector('input');
    if (input && !value) input.focus();
};

window.buildDetailWorksEditorHtml = (containerId, detailWorksStr, placeholder = '詳細作業名') => {
    const items = String(detailWorksStr || '').split(/[,、]/).map(s => s.trim()).filter(Boolean);
    const safePh = String(placeholder || '詳細作業名').replace(/"/g, '&quot;');
    const rows = (items.length ? items : ['']).map((item, idx) => {
        const safe = String(item).replace(/"/g, '&quot;');
        return `<div class="detail-work-row" style="display:flex; gap:6px; align-items:center; margin-bottom:6px;">
            <input type="text" class="form-input detail-work-input" style="flex:1; margin-bottom:0; padding:8px;" placeholder="${safePh} ${idx + 1}" value="${safe}">
            <button type="button" onclick="this.closest('.detail-work-row').remove()" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:8px 10px; font-weight:bold; cursor:pointer; flex-shrink:0;">×</button>
        </div>`;
    }).join('');
    return `<div id="${containerId}" style="background:#fafafa; border:1px solid #ddd; border-radius:6px; padding:8px; margin-bottom:8px;">${rows}</div>
        <button type="button" onclick="addDetailWorkRow('${containerId}', '', '${safePh}')" style="background:#e3f2fd; color:#1565c0; border:1px solid #90caf9; border-radius:4px; padding:6px 12px; font-size:12px; font-weight:bold; cursor:pointer; margin-bottom:10px;">＋ 追加</button>`;
};

window.getWorkMasterOptionsHtml = (selected) => {
    const selectedVal = String(selected || '').trim();
    let html = '<option value="">作業を選択...</option>';
    const names = (pdlWorkMaster || []).map(w => String((w && w.name) || w || '').trim()).filter(Boolean);
    const seen = {};
    names.forEach(name => {
        if (seen[name]) return;
        seen[name] = true;
        const sel = name === selectedVal ? 'selected' : '';
        html += `<option value="${name.replace(/"/g, '&quot;')}" ${sel}>${name}</option>`;
    });
    if (selectedVal && !seen[selectedVal]) {
        html += `<option value="${selectedVal.replace(/"/g, '&quot;')}" selected>${selectedVal}</option>`;
    }
    return html;
};

window.refreshMachineWorkCategorySelects_ = (containerId, autoSelectName) => {
    const box = document.getElementById(containerId);
    if (!box) return;
    const selects = Array.from(box.querySelectorAll('select.detail-work-input'));
    let assigned = false;
    selects.forEach(sel => {
        const cur = String(sel.value || '').trim();
        let nextVal = cur;
        if (!cur && autoSelectName && !assigned) {
            nextVal = autoSelectName;
            assigned = true;
        }
        sel.innerHTML = getWorkMasterOptionsHtml(nextVal);
        if (nextVal) sel.value = nextVal;
    });
    if (autoSelectName && !assigned) {
        const already = selects.some(sel => String(sel.value || '').trim() === autoSelectName);
        if (!already) {
            window.addMachineWorkCategoryRow(containerId, autoSelectName);
        }
    }
};

window.addWorkMasterFromMachineForm_ = async (containerId) => {
    const raw = prompt('新しい作業名（作業マスタ）を入力してください（例：耕起、定植、草刈）:');
    if (raw == null) return;
    const name = String(raw).trim();
    if (!name) return;
    const exists = (pdlWorkMaster || []).some(w => String((w && w.name) || w || '').trim() === name);
    if (exists) {
        if (typeof customAlert === 'function') customAlert('既に作業マスタに登録されています');
        window.refreshMachineWorkCategorySelects_(containerId, name);
        return;
    }
    pdlWorkMaster = [...(pdlWorkMaster || []), { name: name, category: '共通' }];
    if (typeof persistAdminInitCache_ === 'function') persistAdminInitCache_();
    window.refreshMachineWorkCategorySelects_(containerId, name);
    if (typeof showAdminSyncToast === 'function') {
        showAdminSyncToast(`✅ 作業マスタ「${name}」を追加しました（同期中…）`, 'ok');
    }
    try {
        const updated = await callGAS('manageMaster', {
            masterType: 'work',
            manageAction: 'add',
            value: { name: name, category: '共通' },
            userName: currentUser
        });
        if (Array.isArray(updated)) {
            pdlWorkMaster = updated;
            if (typeof persistAdminInitCache_ === 'function') persistAdminInitCache_();
            window.refreshMachineWorkCategorySelects_(containerId, '');
        }
        if (typeof showAdminSyncToast === 'function') {
            showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
        }
    } catch (e) {
        if (typeof showAdminSyncToast === 'function') {
            showAdminSyncToast('⚠️ 作業マスタの保存に失敗しました: ' + (e.message || e), 'error');
        }
    }
};

window.syncAdminMachineWorkCategoryFromType_ = () => {
    const typeEl = document.getElementById('add_mac_type');
    const box = document.getElementById('add_mac_category_rows');
    if (!typeEl || !box) return;
    const typeVal = String(typeEl.value || '').trim();
    const cats = [];
    const seen = new Set();
    if (typeVal && typeof pdlMachines !== 'undefined' && Array.isArray(pdlMachines)) {
        pdlMachines.forEach(m => {
            if (!m || m.isTool || m.isVehicle) return;
            if (String(m.type || '').trim() !== typeVal) return;
            String(m.workCategory || m.workTypes || '').split(/[,、]/).map(s => s.trim()).filter(Boolean).forEach(c => {
                if (!seen.has(c)) {
                    seen.add(c);
                    cats.push(c);
                }
            });
        });
    }
    box.innerHTML = '';
    (cats.length ? cats : ['']).forEach(c => {
        if (typeof window.addMachineWorkCategoryRow === 'function') {
            window.addMachineWorkCategoryRow('add_mac_category_rows', c);
        }
    });
};

window.addMachineWorkCategoryRow = (containerId, value = '') => {
    const box = document.getElementById(containerId);
    if (!box) return;
    const row = document.createElement('div');
    row.className = 'detail-work-row';
    row.style.cssText = 'display:flex; gap:6px; align-items:center; margin-bottom:6px;';
    row.innerHTML = `<select class="form-input detail-work-input" style="flex:1; margin-bottom:0; padding:8px;">${getWorkMasterOptionsHtml(value)}</select><button type="button" onclick="this.closest('.detail-work-row').remove()" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:8px 10px; font-weight:bold; cursor:pointer; flex-shrink:0;">×</button>`;
    box.appendChild(row);
};

window.buildMachineWorkCategoryEditorHtml = (containerId, workCategoryStr) => {
    const items = String(workCategoryStr || '').split(/[,、]/).map(s => s.trim()).filter(Boolean);
    const list = items.length ? items : [''];
    const rows = list.map(item => {
        return `<div class="detail-work-row" style="display:flex; gap:6px; align-items:center; margin-bottom:6px;">
            <select class="form-input detail-work-input" style="flex:1; margin-bottom:0; padding:8px;">${getWorkMasterOptionsHtml(item)}</select>
            <button type="button" onclick="this.closest('.detail-work-row').remove()" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:8px 10px; font-weight:bold; cursor:pointer; flex-shrink:0;">×</button>
        </div>`;
    }).join('');
    return `<div id="${containerId}" style="background:#fafafa; border:1px solid #ddd; border-radius:6px; padding:8px; margin-bottom:8px;">${rows}</div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
            <button type="button" onclick="addMachineWorkCategoryRow('${containerId}')" style="flex:1; min-width:120px; background:#e3f2fd; color:#1565c0; border:1px solid #90caf9; border-radius:4px; padding:6px 12px; font-size:12px; font-weight:bold; cursor:pointer;">＋ 作業を追加</button>
            <button type="button" onclick="addWorkMasterFromMachineForm_('${containerId}')" style="flex:1; min-width:140px; background:#e8f5e9; color:#2e7d32; border:1px solid #a5d6a7; border-radius:4px; padding:6px 12px; font-size:12px; font-weight:bold; cursor:pointer;">➕ 作業マスタを新規追加</button>
        </div>`;
};

window.getAdminHitchTypeOptionsList_ = () => {
    const defaults = (window.MachineTaxonomy && Array.isArray(MachineTaxonomy.DEFAULT_HITCH_TYPES))
        ? MachineTaxonomy.DEFAULT_HITCH_TYPES
        : ['3点リンク 0形', '3点リンク 1形', '3点リンク 2形', '特殊3点リンク（ワンタッチ）', '特殊3点リンクBヒッチ', 'Sヒッチ', 'Aヒッチ', 'Bヒッチ', 'Lヒッチ', 'オートヒッチ Aタイプ', 'オートヒッチ Bタイプ', 'スライドヒッチ', '直装'];
    const custom = Array.isArray(window.pdlHitchTypes) ? window.pdlHitchTypes : [];
    const fromMachines = (typeof pdlMachines !== 'undefined' && Array.isArray(pdlMachines))
        ? pdlMachines.map(m => String((m && m.hitch) || '').trim()).filter(Boolean)
        : [];
    return Array.from(new Set(defaults.concat(custom).concat(fromMachines)));
};

window.refreshAdminMachineLinkPicker_ = (mode, initialIds) => {
    const isEdit = mode === 'edit';
    const typeEl = document.getElementById(isEdit ? 'edit_mac_type' : 'add_mac_type');
    const makerWrapEl = document.getElementById(isEdit ? 'edit_mac_maker_wrap' : 'add_mac_maker_wrap');
    const makerEl = document.getElementById(isEdit ? 'edit_mac_maker' : 'add_mac_maker');
    const hitchEl = document.getElementById(isEdit ? 'edit_mac_hitch' : 'add_mac_hitch');
    if (window.MachineTaxonomy && typeof MachineTaxonomy.syncTractorMakerAndHitchUi === 'function') {
        MachineTaxonomy.syncTractorMakerAndHitchUi({
            typeEl: typeEl,
            makerWrapEl: makerWrapEl,
            makerEl: makerEl,
            hitchEl: hitchEl,
            hitchList: window.getAdminHitchTypeOptionsList_()
        });
    }
    const wrapId = isEdit ? 'edit_mac_link_wrap' : 'add_mac_link_wrap';
    const wrap = document.getElementById(wrapId);
    if (!wrap || !window.MachineTaxonomy || typeof MachineTaxonomy.renderLinkPickerHtml !== 'function') return;
    const idEl = isEdit ? document.getElementById('edit_mac_id') : null;
    const cls = isEdit ? 'edit-mac-link-chk' : 'add-mac-link-chk';
    const selectedIds = (initialIds !== undefined)
        ? initialIds
        : MachineTaxonomy.collectLinkPickerIds(wrap, cls);
    const callbackName = isEdit ? 'refreshAdminMachineLinkPickerEdit_' : 'refreshAdminMachineLinkPickerAdd_';
    wrap.innerHTML = MachineTaxonomy.renderLinkPickerHtml({
        containerId: wrapId,
        checkboxClass: cls,
        type: typeEl ? typeEl.value : '',
        maker: makerEl ? makerEl.value : '',
        hitch: hitchEl ? hitchEl.value : '',
        selfId: idEl ? idEl.value : '',
        selectedIds: selectedIds,
        allMachines: window.pdlMachines || [],
        hitchSelectId: isEdit ? 'edit_mac_hitch' : 'add_mac_hitch',
        onChangeFnName: callbackName,
        onChangeExpr: callbackName + '()'
    });
};
window.refreshAdminMachineLinkPickerAdd_ = () => window.refreshAdminMachineLinkPicker_('add');
window.refreshAdminMachineLinkPickerEdit_ = () => window.refreshAdminMachineLinkPicker_('edit');

window.getAdminHitchTypeOptionsHtml_ = (selected) => {
    const cur = String(selected || '').trim();
    const list = window.getAdminHitchTypeOptionsList_();
    if (cur && list.indexOf(cur) < 0) list.push(cur);
    if (window.MachineTaxonomy && typeof MachineTaxonomy.renderHitchTypeOptionsHtml === 'function') {
        return MachineTaxonomy.renderHitchTypeOptionsHtml(list, cur);
    }
    return '<option value="">ヒッチなし / 指定なし</option>' + list.map(h => {
        const safe = String(h).replace(/"/g, '&quot;');
        const sel = cur === h ? ' selected' : '';
        return `<option value="${safe}"${sel}>${String(h).replace(/</g, '&lt;')}</option>`;
    }).join('');
};

window.getAdminMachineMakerOptionsHtml_ = (selected) => {
    const cur = String(selected || '').trim();
    const extra = Array.isArray(window.pdlMachineMakers) ? window.pdlMachineMakers : (Array.isArray(pdlMachineMakers) ? pdlMachineMakers : []);
    if (window.MachineTaxonomy && typeof MachineTaxonomy.renderMachineMakerOptionsHtml === 'function') {
        return MachineTaxonomy.renderMachineMakerOptionsHtml(cur, extra);
    }
    return '<option value="">メーカーを選択...</option>';
};

window.addAdminMachineMakerFromForm_ = async (selectId, mode) => {
    const raw = prompt('新しい農機メーカー名を入力してください（例：ニプロ、クボタ、コバシ）:');
    if (raw == null) return;
    const t = String(raw).trim();
    if (!t) return;
    const sel = selectId ? document.getElementById(selectId) : null;
    const curList = Array.isArray(window.pdlMachineMakers) ? window.pdlMachineMakers.slice() : (Array.isArray(pdlMachineMakers) ? pdlMachineMakers.slice() : []);
    if (!curList.includes(t)) {
        curList.push(t);
        pdlMachineMakers = curList;
        window.pdlMachineMakers = pdlMachineMakers;
    }
    if (sel) {
        sel.innerHTML = window.getAdminMachineMakerOptionsHtml_(t);
        sel.value = t;
        window.refreshAdminMachineLinkPicker_(mode || (selectId === 'edit_mac_maker' ? 'edit' : 'add'));
    }
    if (typeof showAdminSyncToast === 'function') showAdminSyncToast(`✅ メーカー「${t}」を追加しました（同期中…）`, 'ok');
    try {
        const updated = await callGAS('manageMaster', { masterType: 'machineMaker', manageAction: 'add', value: t, userName: currentUser });
        if (Array.isArray(updated) && updated.length) {
            pdlMachineMakers = updated;
            window.pdlMachineMakers = updated;
        }
        if (sel) {
            sel.innerHTML = window.getAdminMachineMakerOptionsHtml_(t);
            sel.value = t;
            window.refreshAdminMachineLinkPicker_(mode || (selectId === 'edit_mac_maker' ? 'edit' : 'add'));
        }
        persistAdminInitCache_();
        if (typeof showAdminSyncToast === 'function') showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
    } catch (e) {
        if (typeof showAdminSyncToast === 'function') showAdminSyncToast('⚠️ メーカーの保存に失敗しました: ' + (e.message || e), 'error');
    }
};

window.addAdminHitchTypeFromForm_ = async (selectId) => {
    const raw = prompt('新しいヒッチ規格名を入力してください（例：オートヒッチ Aタイプ、3点リンク 1形）:');
    if (raw == null) return;
    const t = String(raw).trim();
    if (!t) return;
    const sel = selectId ? document.getElementById(selectId) : null;
    if (window.getAdminHitchTypeOptionsList_().includes(t)) {
        if (typeof customAlert === 'function') customAlert('既に登録されています');
        if (sel) sel.value = t;
        return;
    }
    window.pdlHitchTypes = [...window.getAdminHitchTypeOptionsList_(), t];
    if (sel) {
        sel.innerHTML = window.getAdminHitchTypeOptionsHtml_(t);
        sel.value = t;
        if (selectId === 'add_mac_hitch') window.refreshAdminMachineLinkPicker_('add');
        else if (selectId === 'edit_mac_hitch') window.refreshAdminMachineLinkPicker_('edit');
    }
    if (typeof showAdminSyncToast === 'function') showAdminSyncToast(`✅ ヒッチ規格「${t}」を追加しました（同期中…）`, 'ok');
    try {
        const updated = await callGAS('manageMaster', { masterType: 'hitchType', manageAction: 'add', value: t, userName: currentUser });
        if (Array.isArray(updated) && updated.length) window.pdlHitchTypes = updated;
        if (sel) {
            sel.innerHTML = window.getAdminHitchTypeOptionsHtml_(t);
            sel.value = t;
            if (selectId === 'add_mac_hitch') window.refreshAdminMachineLinkPicker_('add');
            else if (selectId === 'edit_mac_hitch') window.refreshAdminMachineLinkPicker_('edit');
        }
        if (typeof showAdminSyncToast === 'function') showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
    } catch (e) {
        if (typeof showAdminSyncToast === 'function') showAdminSyncToast('⚠️ ヒッチ規格の保存に失敗しました: ' + (e.message || e), 'error');
    }
};

window.isMachineManageSign = (p) => {
    const f = String((p && p.signFunction) || '');
    return f.includes('機械設置場所') || f.includes('車両設置場所') || f.includes('倉庫') || f.includes('車両・機械管理') || f.includes('農機管理');
};

/** 拠点に紐づく機械管理看板を取得（selectedId はフィルタ外でも残す） */
window.getAdminMachineSignsForLocation_ = (locationFilter, selectedId) => {
    const locFilter = String(locationFilter || '').trim();
    let signs = Object.values(loadedPolygons || {}).filter(p => p && p.isMarker && isMachineManageSign(p));
    if (locFilter) {
        signs = signs.filter(p => String(p.location || '').trim() === locFilter);
    }
    if (selectedId && loadedPolygons[selectedId] && loadedPolygons[selectedId].isMarker) {
        if (!signs.some(p => String(p.id) === String(selectedId))) {
            signs = [loadedPolygons[selectedId], ...signs];
        }
    }
    signs.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ja'));
    return signs;
};

window.getAdminSignOptionsHtml = (selectedId, locationFilter) => {
    const locFilter = String(locationFilter || '').trim();
    let signs = window.getAdminMachineSignsForLocation_(locFilter, selectedId);
    let html = '<option value="">定位置・片付け場所の看板を選択...</option>';
    if (!locFilter) {
        html += '<option value="" disabled>※先に拠点を選択してください</option>';
        // 拠点未選択でも既存選択値は残す
        if (selectedId && loadedPolygons[selectedId] && loadedPolygons[selectedId].isMarker) {
            const p = loadedPolygons[selectedId];
            const mark = isMachineManageSign(p) ? '' : '（一般看板）';
            const loc = p.location ? `［${p.location}］` : '';
            html += `<option value="${String(p.id).replace(/"/g, '&quot;')}" selected>${loc}${(p.name || p.id)}${mark}</option>`;
        }
        return html;
    }
    if (signs.length === 0) {
        html += `<option value="" disabled>※拠点「${String(locFilter).replace(/</g, '&lt;')}」に紐づく看板がありません</option>`;
        return html;
    }
    signs.forEach(p => {
        const sel = String(p.id) === String(selectedId || '') ? 'selected' : '';
        const mark = isMachineManageSign(p) ? '' : '（一般看板）';
        const loc = p.location ? `［${p.location}］` : '';
        const outside = locFilter && String(p.location || '').trim() !== locFilter ? '（他拠点・現在の設定）' : '';
        html += `<option value="${String(p.id).replace(/"/g, '&quot;')}" ${sel}>${loc}${(p.name || p.id)}${mark}${outside}</option>`;
    });
    return html;
};

/** 定位置看板UI（拠点に紐づく看板だけ） */
window.buildAdminMachineSignFieldHtml_ = (selectId, selectedId, location) => {
    const loc = String(location || '').trim();
    const signs = loc ? window.getAdminMachineSignsForLocation_(loc, selectedId) : [];
    const matchedCount = loc
        ? signs.filter(p => String(p.location || '').trim() === loc).length
        : 0;
    const opts = getAdminSignOptionsHtml(selectedId, loc);
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    let hint = '拠点を選ぶと、その拠点に紐づく看板だけが表示されます。';
    if (loc && matchedCount > 0) {
        hint = `拠点「${esc(loc)}」の看板（機械設置場所・車両設置場所・倉庫等）から選べます。`;
    } else if (loc && matchedCount === 0) {
        hint = `拠点「${esc(loc)}」に紐づく看板がありません。地図で看板を登録し、機能を「機械設置場所」「車両設置場所」「倉庫」のいずれかにしてください。`;
    }
    const showSetup = !!(loc && matchedCount === 0);
    const setupBtns = showSetup
        ? `<div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;">
            <button type="button" onclick="startMarkerRegisterForMachineSign_()" style="flex:1; min-width:120px; background:#E3F2FD; color:#1565C0; border:1px solid #1565C0; border-radius:6px; padding:8px 10px; font-size:12px; font-weight:bold; cursor:pointer;">📍 地図で看板登録</button>
          </div>`
        : '';
    return `<select id="${esc(selectId)}" class="form-input" style="margin-bottom:0; padding:8px;">${opts}</select>
      <div id="${esc(selectId)}_hint" style="font-size:11px; color:#666; margin:6px 0 0; line-height:1.4;">${hint}</div>
      ${setupBtns}`;
};

window.refreshAdminMachineSignOptionsFromLocation_ = (mode) => {
    const isEdit = String(mode || '') === 'edit';
    const locEl = document.getElementById(isEdit ? 'edit_mac_location' : 'add_mac_location');
    const signEl = document.getElementById(isEdit ? 'edit_mac_sign' : 'add_mac_sign');
    const wrap = document.getElementById(isEdit ? 'edit_mac_sign_wrap' : 'add_mac_sign_wrap');
    if (!locEl || !wrap) return;
    const loc = String(locEl.value || '').trim();
    const keepId = signEl ? String(signEl.value || '').trim() : '';
    // 拠点変更で、選択中看板が別拠点ならクリア
    let nextId = keepId;
    if (keepId && loc && loadedPolygons[keepId]) {
        const signLoc = String(loadedPolygons[keepId].location || '').trim();
        if (signLoc && signLoc !== loc) nextId = '';
    }
    wrap.innerHTML = window.buildAdminMachineSignFieldHtml_(
        isEdit ? 'edit_mac_sign' : 'add_mac_sign',
        nextId,
        loc
    );
};

window.startMarkerRegisterForMachineSign_ = () => {
    const loc = String(
        (document.getElementById('edit_mac_location') || {}).value
        || (document.getElementById('add_mac_location') || {}).value
        || ''
    ).trim();
    window._pendingMarkerPrefill = {
        location: loc,
        signFunction: '機械設置場所'
    };
    if (typeof window.closeEquipmentManageModal === 'function') {
        window.closeEquipmentManageModal();
    }
    const mm = document.getElementById('masterModal');
    if (mm) mm.style.display = 'none';
    const btn = document.getElementById('btnMarkerMode');
    if (btn) btn.click();
    else if (typeof customAlert === 'function') {
        customAlert('地図の「📍看板」モードで、拠点を選んで看板を登録してください。');
    }
};

window.getAdminMachineTypeGroupMap_ = () => {
    const map = {};
    const defaults = {
        '圃場': ['トラクター', 'コンバイン', '田植機', '定植機', '管理機', '草刈機', '動噴', '散布機', 'ドローン', 'マルチャー', '畝立て機', 'ロータリー', 'ハロー', 'プラウ'],
        '出荷': ['選別機', '洗浄機', '包装機', '結束機', '計量器', 'フォークリフト', 'コンベア', '保冷庫', '冷蔵庫']
    };
    Object.keys(defaults).forEach(g => {
        defaults[g].forEach(t => { map[t] = g; });
    });
    try {
        const saved = JSON.parse(localStorage.getItem('adminMachineTypeGroupMap') || '{}');
        if (saved && typeof saved === 'object') {
            Object.assign(map, saved);
        }
    } catch (e) { }
    (window.pdlMachines || []).forEach(m => {
        if (m && m.type && m.group) {
            const t = String(m.type).trim();
            const g = String(m.group).trim();
            if (t && g) map[t] = g;
        }
    });
    return map;
};

window.saveAdminMachineTypeGroupMapping_ = (type, group) => {
    if (!type || !group) return;
    try {
        const saved = JSON.parse(localStorage.getItem('adminMachineTypeGroupMap') || '{}');
        saved[type] = group;
        localStorage.setItem('adminMachineTypeGroupMap', JSON.stringify(saved));
    } catch (e) { }
};

window.getMachineTypeOptionsHtml = (selected, targetGroup) => {
    const list = pdlMachineTypes || [];
    const groupMap = window.getAdminMachineTypeGroupMap_();
    const currentGroup = String(targetGroup || '').trim();

    let html = '<option value="">機械カテゴリ（機種）を選択...</option>';

    if (currentGroup) {
        const matched = [];
        const others = [];
        list.forEach(t => {
            const g = groupMap[t];
            if (g === currentGroup) {
                matched.push(t);
            } else {
                others.push(t);
            }
        });

        if (matched.length > 0) {
            html += `<optgroup label="【${currentGroup}】の機械カテゴリ">`;
            matched.forEach(t => {
                const sel = String(t) === String(selected || '') ? 'selected' : '';
                html += `<option value="${String(t).replace(/"/g, '&quot;')}" ${sel}>${t}</option>`;
            });
            html += `</optgroup>`;
        }
        if (others.length > 0) {
            html += `<optgroup label="その他の機械カテゴリ">`;
            others.forEach(t => {
                const sel = String(t) === String(selected || '') ? 'selected' : '';
                html += `<option value="${String(t).replace(/"/g, '&quot;')}" ${sel}>${t}</option>`;
            });
            html += `</optgroup>`;
        }
    } else {
        const groups = [...(pdlMachineGroups || [])];
        const categorized = {};
        const uncategorized = [];

        list.forEach(t => {
            const g = groupMap[t];
            if (g && groups.includes(g)) {
                if (!categorized[g]) categorized[g] = [];
                categorized[g].push(t);
            } else {
                uncategorized.push(t);
            }
        });

        groups.forEach(g => {
            const items = categorized[g] || [];
            if (items.length > 0) {
                html += `<optgroup label="【${g}】">`;
                items.forEach(t => {
                    const sel = String(t) === String(selected || '') ? 'selected' : '';
                    html += `<option value="${String(t).replace(/"/g, '&quot;')}" ${sel}>${t}</option>`;
                });
                html += `</optgroup>`;
            }
        });

        if (uncategorized.length > 0) {
            html += `<optgroup label="未分類・その他">`;
            uncategorized.forEach(t => {
                const sel = String(t) === String(selected || '') ? 'selected' : '';
                html += `<option value="${String(t).replace(/"/g, '&quot;')}" ${sel}>${t}</option>`;
            });
            html += `</optgroup>`;
        }
    }

    return html;
};

window.getMachineGroupOptionsHtml = (selected) => {
    const list = [...(pdlMachineGroups || [])];
    if (selected && !list.includes(selected)) list.unshift(selected);
    let html = '<option value="">機種を選択...</option>';
    list.forEach(t => {
        const sel = String(t) === String(selected || '') ? 'selected' : '';
        html += `<option value="${String(t).replace(/"/g, '&quot;')}" ${sel}>${t}</option>`;
    });
    return html;
};

window.parseAdminInspectionTargets_ = (val) => {
    if (Array.isArray(val)) return [...new Set(val.map(s => String(s || '').trim()).filter(Boolean))];
    return [...new Set(String(val || '').split(/[,、]/).map(s => s.trim()).filter(Boolean))];
};

window.getAdminInspectionTargetGroups_ = () => {
    const macTypes = [...new Set([
        ...(pdlMachineTypes || []),
        ...((window.pdlMachines || []).map(m => m.type).filter(Boolean)),
        'トラクター', 'コンバイン', '田植機', '定植機', '管理機', '草刈機', '動噴', '散布機', 'ドローン', 'マルチャー', '畝立て機'
    ])].filter(Boolean);
    const vehicleUses = ['自動車', '作業機'];
    const vehTypes = [...new Set([
        ...(window._adminVehicleTypes || ['軽トラ', '軽バン', '軽四', '普通車', 'トラック']),
        ...((window.getAdminVehicleList_ ? window.getAdminVehicleList_() : []).map(v => v.vehicleType || v.type).filter(Boolean))
    ])].filter(Boolean).filter(vt => !macTypes.includes(vt) && !vehicleUses.includes(vt));
    return { macTypes, vehicleUses, vehTypes };
};

window.getAdminInspectionTargetKind_ = (targetName) => {
    const t = String(targetName || '').trim();
    if (!t || t === '一般・共通') return 'common';
    const { macTypes, vehicleUses, vehTypes } = window.getAdminInspectionTargetGroups_();
    if (vehicleUses.includes(t) || vehTypes.includes(t)) return 'vehicle';
    if (macTypes.includes(t)) return 'machine';
    return 'common';
};

window.inferAdminInspectionKindFromTargets_ = (targetsVal) => {
    const targets = window.parseAdminInspectionTargets_(targetsVal);
    if (!targets.length) return 'all';
    let hasMac = false;
    let hasVeh = false;
    targets.forEach(t => {
        const k = window.getAdminInspectionTargetKind_(t);
        if (k === 'machine') hasMac = true;
        else if (k === 'vehicle') hasVeh = true;
    });
    if (hasMac && !hasVeh) return 'machine';
    if (hasVeh && !hasMac) return 'vehicle';
    return 'all';
};

window.matchAdminInspectionItemKind_ = (item, kindFilter) => {
    const kf = kindFilter || 'all';
    if (kf === 'all') return true;
    const targets = window.parseAdminInspectionTargets_(item && (item.machineType || item.target));
    if (!targets.length) return true;
    const kinds = targets.map(t => window.getAdminInspectionTargetKind_(t));
    if (kinds.includes(kf)) return true;
    // 特定種別が1つも付かず common のみの場合も表示
    return kinds.every(k => k === 'common');
};

window.getAdminInspectionFormKind_ = (prefix) => {
    const p = prefix === 'edit' ? 'edit' : 'add';
    const el = document.getElementById(`${p}_insp_kind_filter`);
    if (el && el.value) return el.value;
    if (p === 'add' && (window._adminInspKindFilter === 'machine' || window._adminInspKindFilter === 'vehicle')) {
        return window._adminInspKindFilter;
    }
    return 'all';
};

window.switchAdminInspectionFormKind_ = (context, kind) => {
    const prefix = context === 'edit' ? 'edit' : 'add';
    const nextKind = (kind === 'machine' || kind === 'vehicle') ? kind : 'all';
    const hidden = document.getElementById(`${prefix}_insp_kind_filter`);
    if (hidden) hidden.value = nextKind;

    document.querySelectorAll(`.${prefix}-insp-kind-btn`).forEach(btn => {
        const k = btn.dataset.inspKind;
        const active = k === nextKind;
        const activeBg = k === 'machine' ? '#2e7d32' : (k === 'vehicle' ? '#1565c0' : '#455a64');
        btn.style.background = active ? activeBg : '#fff';
        btn.style.color = active ? '#fff' : '#444';
        btn.style.borderColor = active ? activeBg : '#ccc';
    });

    const macGrp = document.getElementById(`${prefix}_insp_grp_machine`);
    const vehUseGrp = document.getElementById(`${prefix}_insp_grp_veh_use`);
    const vehTypeGrp = document.getElementById(`${prefix}_insp_grp_veh_type`);
    if (macGrp) macGrp.style.display = (nextKind === 'all' || nextKind === 'machine') ? 'block' : 'none';
    if (vehUseGrp) vehUseGrp.style.display = (nextKind === 'all' || nextKind === 'vehicle') ? 'block' : 'none';
    if (vehTypeGrp) vehTypeGrp.style.display = (nextKind === 'all' || nextKind === 'vehicle') ? 'block' : 'none';

    const catSel = document.getElementById(`${prefix}_insp_category`);
    const targetVal = document.getElementById(`${prefix}_insp_mac_type`)?.value || '';
    if (catSel && typeof window.buildAdminInspectionCategoryOptionsHtml_ === 'function') {
        const prevCat = catSel.value || '';
        catSel.innerHTML = window.buildAdminInspectionCategoryOptionsHtml_(prevCat, targetVal, nextKind);
    }
};

window.buildAdminInspectionTargetMultiSelectHtml_ = (context, selected, initialKind) => {
    const esc = (s) => String(s == null ? '' : s).replace(/"/g, '&quot;');
    const prefix = context === 'edit' ? 'edit' : 'add';
    const selectedList = window.parseAdminInspectionTargets_(selected);
    const selectedSet = new Set(selectedList);
    const { macTypes, vehicleUses, vehTypes } = window.getAdminInspectionTargetGroups_();
    const knownAll = new Set([...macTypes, ...vehicleUses, ...vehTypes]);
    const extraTargets = selectedList.filter(t => !knownAll.has(t));

    let curKind = initialKind;
    if (!curKind) {
        if (prefix === 'edit') {
            curKind = window.inferAdminInspectionKindFromTargets_(selectedList);
        } else {
            curKind = (window._adminInspKindFilter === 'machine' || window._adminInspKindFilter === 'vehicle')
                ? window._adminInspKindFilter
                : 'all';
        }
    }

    const renderGroup = (grpId, title, items, visible) => {
        if (!items.length) return '';
        const chips = items.map(t => {
            const isChecked = selectedSet.has(t);
            const bg = isChecked ? '#e0f2f1' : '#fff';
            const border = isChecked ? '#00897b' : '#d0d7de';
            const color = isChecked ? '#00695c' : '#333';
            const fw = isChecked ? 'bold' : 'normal';
            return `<label style="display:inline-flex; align-items:center; gap:4px; padding:3px 8px; border-radius:14px; border:1px solid ${border}; background:${bg}; color:${color}; font-size:12px; font-weight:${fw}; cursor:pointer; user-select:none; transition:all 0.12s;">
                <input type="checkbox" class="${prefix}-insp-target-cb" value="${esc(t)}" ${isChecked ? 'checked' : ''} onchange="onAdminInspectionTargetCheckboxChange_('${prefix}')" style="margin:0; accent-color:#00897b; cursor:pointer;">
                <span>${esc(t)}</span>
            </label>`;
        }).join('');
        return `<div id="${grpId}" style="margin-bottom:6px; display:${visible ? 'block' : 'none'};">
            <div style="font-size:11px; font-weight:bold; color:#555; margin-bottom:4px;">${title}</div>
            <div style="display:flex; flex-wrap:wrap; gap:5px;">${chips}</div>
        </div>`;
    };

    const kindTabBtn = (k, label, activeBg) => {
        const active = curKind === k;
        return `<button type="button" class="${prefix}-insp-kind-btn" data-insp-kind="${k}" onclick="switchAdminInspectionFormKind_('${prefix}', '${k}')" style="flex:1; padding:4px 6px; border-radius:6px; border:1px solid ${active ? activeBg : '#ccc'}; background:${active ? activeBg : '#fff'}; color:${active ? '#fff' : '#444'}; font-size:11px; font-weight:bold; cursor:pointer; transition:all 0.12s;">${label}</button>`;
    };

    const countBadgeColor = selectedList.length > 0 ? '#00796b' : '#c62828';
    const countBadgeBg = selectedList.length > 0 ? '#e0f2f1' : '#ffebee';

    return `
        <input type="hidden" id="${prefix}_insp_mac_type" value="${esc(selectedList.join(','))}">
        <input type="hidden" id="${prefix}_insp_kind_filter" value="${curKind}">
        <div style="border:1px solid #ccc; border-radius:6px; background:#fafafa; padding:8px;">
            <div style="display:flex; gap:4px; margin-bottom:6px;">
                ${kindTabBtn('all', 'すべて', '#455a64')}
                ${kindTabBtn('machine', '🚜 農機のみ', '#2e7d32')}
                ${kindTabBtn('vehicle', '🛻 車両のみ', '#1565c0')}
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; padding-bottom:5px; border-bottom:1px solid #e5e5e5;">
                <span id="${prefix}_insp_mac_count" style="font-size:11px; font-weight:bold; padding:2px 8px; border-radius:10px; background:${countBadgeBg}; color:${countBadgeColor};">
                    ${selectedList.length > 0 ? `選択中: ${selectedList.length}件` : '未選択（1つ以上選択）'}
                </span>
                <div style="display:flex; gap:4px;">
                    <button type="button" onclick="toggleAllAdminInspectionTargets_('${prefix}', true)" style="font-size:11px; padding:2px 7px; border-radius:4px; border:1px solid #bbb; background:#fff; cursor:pointer;">表示中を全選択</button>
                    <button type="button" onclick="toggleAllAdminInspectionTargets_('${prefix}', false)" style="font-size:11px; padding:2px 7px; border-radius:4px; border:1px solid #bbb; background:#fff; cursor:pointer;">全解除</button>
                </div>
            </div>
            <div style="max-height:175px; overflow-y:auto; padding-right:2px;">
                ${renderGroup(`${prefix}_insp_grp_machine`, '🚜 機械カテゴリ（農機）', macTypes, curKind === 'all' || curKind === 'machine')}
                ${renderGroup(`${prefix}_insp_grp_veh_use`, '🚚 用途別分類（車両）', vehicleUses, curKind === 'all' || curKind === 'vehicle')}
                ${renderGroup(`${prefix}_insp_grp_veh_type`, '🛻 ナンバー区分（車両）', vehTypes, curKind === 'all' || curKind === 'vehicle')}
                ${renderGroup(`${prefix}_insp_grp_extra`, '📌 その他の対象', extraTargets, true)}
            </div>
        </div>
    `;
};

window.onAdminInspectionTargetCheckboxChange_ = (context) => {
    const prefix = context === 'edit' ? 'edit' : 'add';
    const cbs = document.querySelectorAll(`.${prefix}-insp-target-cb`);
    const selected = [];
    cbs.forEach(cb => {
        const lbl = cb.closest('label');
        if (cb.checked) {
            selected.push(String(cb.value || '').trim());
            if (lbl) {
                lbl.style.background = '#e0f2f1';
                lbl.style.borderColor = '#00897b';
                lbl.style.color = '#00695c';
                lbl.style.fontWeight = 'bold';
            }
        } else {
            if (lbl) {
                lbl.style.background = '#fff';
                lbl.style.borderColor = '#d0d7de';
                lbl.style.color = '#333';
                lbl.style.fontWeight = 'normal';
            }
        }
    });
    const hidden = document.getElementById(`${prefix}_insp_mac_type`);
    if (hidden) hidden.value = selected.join(',');

    const countEl = document.getElementById(`${prefix}_insp_mac_count`);
    if (countEl) {
        if (selected.length > 0) {
            countEl.textContent = `選択中: ${selected.length}件`;
            countEl.style.background = '#e0f2f1';
            countEl.style.color = '#00796b';
        } else {
            countEl.textContent = '未選択（1つ以上選択）';
            countEl.style.background = '#ffebee';
            countEl.style.color = '#c62828';
        }
    }
    if (typeof window.onAdminInspectionTargetChange_ === 'function') {
        window.onAdminInspectionTargetChange_(prefix);
    }
};

window.toggleAllAdminInspectionTargets_ = (context, checked) => {
    const prefix = context === 'edit' ? 'edit' : 'add';
    document.querySelectorAll(`.${prefix}-insp-target-cb`).forEach(cb => {
        if (checked) {
            const grp = cb.closest('[id*="_insp_grp_"]');
            if (grp && grp.style.display === 'none') return;
        }
        cb.checked = !!checked;
    });
    window.onAdminInspectionTargetCheckboxChange_(prefix);
};

window.collectAdminInspectionTargetStr_ = (context) => {
    const prefix = context === 'edit' ? 'edit' : 'add';
    const cbs = document.querySelectorAll(`.${prefix}-insp-target-cb:checked`);
    if (cbs && cbs.length > 0) {
        return Array.from(cbs).map(cb => String(cb.value || '').trim()).filter(Boolean).join(',');
    }
    return String(document.getElementById(`${prefix}_insp_mac_type`)?.value || '').trim();
};

window.normalizeAdminInspectionType_ = (val) => {
    const s = String(val || '').trim();
    if (s === '定期点検' || s === '給油時点検') return s;
    return '始動前点検';
};

window.parseAdminInspectionAlertMonths_ = (val) => {
    const arr = Array.isArray(val) ? val : String(val || '').split(/[,、\s]+/);
    return Array.from(new Set(arr.map(x => Number(String(x || '').trim())).filter(n => n >= 1 && n <= 12))).sort((a, b) => a - b);
};

window.formatAdminInspectionAlertMonths_ = (val) => {
    const ms = window.parseAdminInspectionAlertMonths_(val);
    if (ms.length === 12) return '毎月1日';
    if (ms.length === 1) return `${ms[0]}月1日`;
    if (ms.length > 1) return `${ms.map(m => `${m}月`).join('・')}の1日`;
    return '';
};

window.formatAdminInspectionAlertSummary_ = (item) => {
    if (!item || window.normalizeAdminInspectionType_(item.inspectionType) !== '定期点検') return '';
    const parts = [];
    const mStr = window.formatAdminInspectionAlertMonths_(item.alertMonths);
    if (mStr) parts.push(mStr);
    const h = Number(item.alertHourMeter);
    if (item.alertHourMeter !== '' && item.alertHourMeter != null && isFinite(h) && h > 0) parts.push(`⏱️ ${h}hごと`);
    const d = Number(item.alertDistance);
    if (item.alertDistance !== '' && item.alertDistance != null && isFinite(d) && d > 0) parts.push(`🚗 ${d}kmごと`);
    return parts.join(' / ');
};

window.buildAdminInspectionTypeButtonsHtml_ = (context, inspType) => {
    const prefix = context === 'edit' ? 'edit' : 'add';
    const curType = window.normalizeAdminInspectionType_(inspType);
    const typeBtns = [
        { val: '始動前点検', label: '🌅 始動前点検', color: '#00897B' },
        { val: '定期点検', label: '🗓️ 定期点検', color: '#FB8C00' },
        { val: '給油時点検', label: '⛽ 給油時点検', color: '#E91E63' }
    ].map(opt => {
        const active = curType === opt.val;
        const bg = active ? opt.color : '#fff';
        const fg = active ? '#fff' : '#444';
        const bd = active ? opt.color : '#ccc';
        return `<button type="button" class="${prefix}-insp-type-btn" data-insp-type="${opt.val}" onclick="onAdminInspectionTypeChange_('${prefix}', '${opt.val}')" style="flex:1; min-width:92px; padding:8px 6px; border-radius:6px; border:2px solid ${bd}; background:${bg}; color:${fg}; font-weight:bold; font-size:12px; cursor:pointer; transition:all 0.15s; white-space:nowrap;">${opt.label}</button>`;
    }).join('');
    return `
        <input type="hidden" id="${prefix}_insp_type" value="${curType}">
        <div style="display:flex; flex-wrap:wrap; gap:6px;">${typeBtns}</div>
    `;
};

window.buildAdminInspectionAlertBoxHtml_ = (context, inspType, alertMonths, alertHourMeter, alertDistance) => {
    const prefix = context === 'edit' ? 'edit' : 'add';
    const curType = window.normalizeAdminInspectionType_(inspType);
    const months = new Set(window.parseAdminInspectionAlertMonths_(alertMonths));
    const hourVal = (alertHourMeter !== '' && alertHourMeter != null && Number(alertHourMeter) > 0) ? Number(alertHourMeter) : '';
    const distVal = (alertDistance !== '' && alertDistance != null && Number(alertDistance) > 0) ? Number(alertDistance) : '';
    const isPeriodic = curType === '定期点検';
    const monthChips = Array.from({ length: 12 }, (_, idx) => {
        const m = idx + 1;
        const checked = months.has(m);
        const bg = checked ? '#fff3e0' : '#fff';
        const bd = checked ? '#FB8C00' : '#d0d7de';
        const fg = checked ? '#e65100' : '#333';
        const fw = checked ? 'bold' : 'normal';
        return `<label style="display:inline-flex; align-items:center; justify-content:center; gap:3px; padding:4px 8px; border-radius:12px; border:1px solid ${bd}; background:${bg}; color:${fg}; font-size:12px; font-weight:${fw}; cursor:pointer; user-select:none; min-width:44px;">
            <input type="checkbox" class="${prefix}-insp-alert-month-cb" value="${m}" ${checked ? 'checked' : ''} onchange="onAdminInspectionAlertMonthChange_('${prefix}')" style="margin:0; accent-color:#FB8C00; cursor:pointer;">
            <span>${m}月</span>
        </label>`;
    }).join('');

    return `
        <div id="${prefix}_insp_alert_box" style="display:${isPeriodic ? 'block' : 'none'}; border:1px solid #ffcc80; background:#fffaf2; border-radius:6px; padding:10px; margin-top:2px;">
            <div style="font-size:12px; font-weight:bold; color:#e65100; margin-bottom:8px;">🔔 定期点検アラート設定（任意・複数可）</div>
            <div style="background:#fff; border:1px solid #ffe0b2; border-radius:6px; padding:8px;">
                <div style="font-size:11px; font-weight:bold; color:#e65100; margin-bottom:6px;">🔁 メーターが増えるごとに通知</div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                    <div>
                        <label style="font-size:11px; font-weight:bold; color:#e65100; display:block; margin-bottom:3px;">⏱️ アワーメーター</label>
                        <div style="display:flex; align-items:center; gap:4px;">
                            <input type="number" id="${prefix}_insp_alert_hour" class="form-input" min="0" step="any" placeholder="例: 100" value="${hourVal}" style="margin-bottom:0; padding:6px 8px; flex:1; background:#fff;">
                            <span style="font-size:12px; font-weight:bold; color:#555; white-space:nowrap;">h ごと</span>
                        </div>
                        <div style="font-size:10px; color:#8d6e63; margin-top:3px;">前回点検から設定時間増えるごとに通知</div>
                    </div>
                    <div>
                        <label style="font-size:11px; font-weight:bold; color:#e65100; display:block; margin-bottom:3px;">🚗 走行距離</label>
                        <div style="display:flex; align-items:center; gap:4px;">
                            <input type="number" id="${prefix}_insp_alert_distance" class="form-input" min="0" step="any" placeholder="例: 5000" value="${distVal}" style="margin-bottom:0; padding:6px 8px; flex:1; background:#fff;">
                            <span style="font-size:12px; font-weight:bold; color:#555; white-space:nowrap;">km ごと</span>
                        </div>
                        <div style="font-size:10px; color:#8d6e63; margin-top:3px;">前回点検から設定距離増えるごとに通知</div>
                    </div>
                </div>
            </div>
            <div style="background:#fff; border:1px solid #ffe0b2; border-radius:6px; padding:8px; margin-top:8px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:6px; flex-wrap:wrap;">
                    <span style="font-size:11px; font-weight:bold; color:#e65100;">📅 指定月の1日に通知（追加条件）</span>
                    <div style="display:flex; gap:4px;">
                        <button type="button" onclick="setAllAdminInspectionAlertMonths_('${prefix}', true)" style="font-size:11px; padding:2px 7px; border-radius:4px; border:1px solid #ffb74d; background:#fff; color:#e65100; cursor:pointer;">毎月</button>
                        <button type="button" onclick="setAllAdminInspectionAlertMonths_('${prefix}', false)" style="font-size:11px; padding:2px 7px; border-radius:4px; border:1px solid #bbb; background:#fff; cursor:pointer;">クリア</button>
                    </div>
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:5px;">${monthChips}</div>
            </div>
            <div style="font-size:11px; color:#777; margin-top:6px;">※両方設定すると、メーター間隔と指定月の1日のどちらか（または両方）に達した時にアラートが出ます</div>
        </div>
    `;
};

window.buildAdminInspectionTypeAndAlertHtml_ = (context, inspType, alertMonths, alertHourMeter, alertDistance) => {
    return window.buildAdminInspectionTypeButtonsHtml_(context, inspType)
        + window.buildAdminInspectionAlertBoxHtml_(context, inspType, alertMonths, alertHourMeter, alertDistance);
};

window.onAdminInspectionTypeChange_ = (context, typeVal) => {
    const prefix = context === 'edit' ? 'edit' : 'add';
    const next = window.normalizeAdminInspectionType_(typeVal);
    const hidden = document.getElementById(`${prefix}_insp_type`);
    if (hidden) hidden.value = next;
    document.querySelectorAll(`.${prefix}-insp-type-btn`).forEach(btn => {
        const v = btn.getAttribute('data-insp-type');
        const active = v === next;
        const activeCol = v === '定期点検' ? '#FB8C00' : (v === '給油時点検' ? '#E91E63' : '#00897B');
        btn.style.background = active ? activeCol : '#fff';
        btn.style.color = active ? '#fff' : '#444';
        btn.style.borderColor = active ? activeCol : '#ccc';
    });
    const alertBox = document.getElementById(`${prefix}_insp_alert_box`);
    if (alertBox) alertBox.style.display = next === '定期点検' ? 'block' : 'none';
};

window.onAdminInspectionAlertMonthChange_ = (context) => {
    const prefix = context === 'edit' ? 'edit' : 'add';
    document.querySelectorAll(`.${prefix}-insp-alert-month-cb`).forEach(cb => {
        const lbl = cb.closest('label');
        if (!lbl) return;
        if (cb.checked) {
            lbl.style.background = '#fff3e0';
            lbl.style.borderColor = '#FB8C00';
            lbl.style.color = '#e65100';
            lbl.style.fontWeight = 'bold';
        } else {
            lbl.style.background = '#fff';
            lbl.style.borderColor = '#d0d7de';
            lbl.style.color = '#333';
            lbl.style.fontWeight = 'normal';
        }
    });
};

window.setAllAdminInspectionAlertMonths_ = (context, checked) => {
    const prefix = context === 'edit' ? 'edit' : 'add';
    document.querySelectorAll(`.${prefix}-insp-alert-month-cb`).forEach(cb => {
        cb.checked = !!checked;
    });
    window.onAdminInspectionAlertMonthChange_(prefix);
};

window.collectAdminInspectionTypeAndAlert_ = (context) => {
    const prefix = context === 'edit' ? 'edit' : 'add';
    const inspectionType = window.normalizeAdminInspectionType_(document.getElementById(`${prefix}_insp_type`)?.value);
    if (inspectionType !== '定期点検') return { inspectionType, alertMonths: '', alertHourMeter: '', alertDistance: '' };
    const months = Array.from(document.querySelectorAll(`.${prefix}-insp-alert-month-cb:checked`))
        .map(cb => Number(cb.value))
        .filter(n => n >= 1 && n <= 12)
        .sort((a, b) => a - b);
    const rawHour = document.getElementById(`${prefix}_insp_alert_hour`)?.value ?? '';
    const hourNum = Number(rawHour);
    const alertHourMeter = (String(rawHour).trim() !== '' && isFinite(hourNum) && hourNum > 0) ? hourNum : '';
    const rawDist = document.getElementById(`${prefix}_insp_alert_distance`)?.value ?? '';
    const distNum = Number(rawDist);
    const alertDistance = (String(rawDist).trim() !== '' && isFinite(distNum) && distNum > 0) ? distNum : '';
    return { inspectionType, alertMonths: months.join(','), alertHourMeter, alertDistance };
};

window.setAdminInspectionTypeFilter_ = (typeFilter) => {
    window._adminInspTypeFilter = typeFilter || 'all';
    openMasterDetail('inspection');
};

window.setAdminInspectionKindFilter_ = (kindFilter) => {
    window._adminInspKindFilter = (kindFilter === 'machine' || kindFilter === 'vehicle') ? kindFilter : 'all';
    openMasterDetail('inspection');
};

// ══════════════════════════════════════════════════════════════
// 📋 対象別 点検カテゴリ管理ヘルパー
// ══════════════════════════════════════════════════════════════
const DEFAULT_TARGET_INSP_CATEGORIES = {
    'トラクター': ['エンジン部', '走行部・タイヤ/クローラ', '油圧・昇降部', 'PTO・連結部', '電装・操作・安全'],
    'コンバイン': ['エンジン部', '走行・クローラ部', '刈取部', '脱穀・選別部', '排ワラ・カッター部', '電装・安全'],
    '田植機': ['エンジン部', '走行・車輪部', '植付部', '苗のせ台・送出部', '油圧・昇降部'],
    '管理機': ['エンジン部', '走行・車輪部', 'ロータリー・作業部', 'ベルト・クラッチ', '操作・安全レバー'],
    '草刈機': ['エンジン部', '刈刃・ローター部', '走行部', '飛散防止カバー', '操作・安全装置'],
    '動噴': ['エンジン・モーター部', 'ポンプ部', 'ホース・ノズル', '圧力計・調圧弁', '薬液タンク'],
    '散布機': ['エンジン・動力部', '散布部・シャッター', 'タンク・ノズル', '配管・フィルター'],
    'ドローン': ['機体・フレーム', 'モーター・ESC・プロペラ', '散布装置・ノズル', 'バッテリー・充電器', '送信機・通信'],
    '自動車': ['エンジンルーム', '足回り・タイヤ', 'ブレーキ', '灯火・電装', '車体・車内', '定期点検'],
    '作業機': ['連結・ヒッチ部', '駆動部・チェーン/ギア', '刃・作業部', '油圧・配管', '安全カバー・ボルト'],
    '軽トラ': ['エンジンルーム', '足回り・タイヤ', 'ブレーキ', '灯火・電装', '荷台・アオリ', '車内・計器'],
    '軽バン': ['エンジンルーム', '足回り・タイヤ', 'ブレーキ', '灯火・電装', '荷室・ドア', '車内・計器'],
    'トラック': ['エンジンルーム', 'タイヤ・ホイール', 'ブレーキ・エアー', '灯火・反射器', '荷台・油圧', '車内・計器']
};
const DEFAULT_COMMON_INSP_CATEGORIES = ['外観・ボルト緩み', '駆動・可動部', '給油・グリスアップ', '安全装置・機能'];

window.getAdminTargetInspectionCategoryCounts_ = (target) => {
    const tFilters = target ? window.parseAdminInspectionTargets_(target) : [];
    const counts = {};
    (pdlInspections || []).forEach(i => {
        const targets = window.parseAdminInspectionTargets_(i.machineType);
        const c = String(i.inspectionCategory || '').trim();
        if (!c) return;
        if (!tFilters.length || targets.some(t => tFilters.includes(t))) {
            counts[c] = (counts[c] || 0) + 1;
        }
    });
    return counts;
};

window.getAdminTargetInspectionCategoryMap_ = () => {
    const map = {};
    (pdlInspections || []).forEach(i => {
        const targets = window.parseAdminInspectionTargets_(i.machineType);
        const targetList = targets.length ? targets : ['一般・共通'];
        const c = String(i.inspectionCategory || '').trim();
        if (c) {
            targetList.forEach(t => {
                if (!map[t]) map[t] = new Set();
                map[t].add(c);
            });
        }
    });

    let customMap = {};
    try {
        const raw = localStorage.getItem('pMapAdminTargetInspCats_v2');
        if (raw) customMap = JSON.parse(raw);
    } catch (e) { }

    let deletedMap = {};
    try {
        const rawDel = localStorage.getItem('pMapAdminDeletedTargetInspCats_v2');
        if (rawDel) deletedMap = JSON.parse(rawDel);
    } catch (e) { }

    Object.keys(DEFAULT_TARGET_INSP_CATEGORIES).forEach(t => {
        if (!map[t]) map[t] = new Set();
        DEFAULT_TARGET_INSP_CATEGORIES[t].forEach(c => {
            const delList = (deletedMap[t] || []);
            if (!delList.includes(c)) map[t].add(c);
        });
    });

    Object.keys(customMap).forEach(t => {
        if (!map[t]) map[t] = new Set();
        (customMap[t] || []).forEach(c => {
            const delList = (deletedMap[t] || []);
            if (c && !delList.includes(c)) map[t].add(c);
        });
    });

    if (!map['一般・共通']) map['一般・共通'] = new Set();
    DEFAULT_COMMON_INSP_CATEGORIES.forEach(c => {
        const delList = (deletedMap['一般・共通'] || []);
        if (!delList.includes(c)) map['一般・共通'].add(c);
    });

    const result = {};
    Object.keys(map).forEach(t => {
        result[t] = Array.from(map[t]);
    });
    return result;
};

window.addAdminTargetInspectionCategory_ = (target, catName) => {
    const t = String(target || '').trim() || '一般・共通';
    const c = String(catName || '').trim();
    if (!c) return false;
    try {
        let deletedMap = JSON.parse(localStorage.getItem('pMapAdminDeletedTargetInspCats_v2') || '{}');
        if (deletedMap[t]) {
            deletedMap[t] = deletedMap[t].filter(x => x !== c);
            localStorage.setItem('pMapAdminDeletedTargetInspCats_v2', JSON.stringify(deletedMap));
        }
    } catch (e) { }
    try {
        let customMap = JSON.parse(localStorage.getItem('pMapAdminTargetInspCats_v2') || '{}');
        if (!customMap[t]) customMap[t] = [];
        if (!customMap[t].includes(c)) {
            customMap[t].push(c);
            localStorage.setItem('pMapAdminTargetInspCats_v2', JSON.stringify(customMap));
        }
    } catch (e) { }
    return true;
};

window.renameAdminTargetInspectionCategory_ = (target, oldName, newName) => {
    const t = String(target || '').trim() || '一般・共通';
    const oldC = String(oldName || '').trim();
    const newC = String(newName || '').trim();
    if (!oldC || !newC || oldC === newC) return false;
    try {
        let customMap = JSON.parse(localStorage.getItem('pMapAdminTargetInspCats_v2') || '{}');
        if (!customMap[t]) customMap[t] = [];
        customMap[t] = customMap[t].filter(x => x !== oldC);
        if (!customMap[t].includes(newC)) customMap[t].push(newC);
        localStorage.setItem('pMapAdminTargetInspCats_v2', JSON.stringify(customMap));
    } catch (e) { }
    try {
        let deletedMap = JSON.parse(localStorage.getItem('pMapAdminDeletedTargetInspCats_v2') || '{}');
        if (!deletedMap[t]) deletedMap[t] = [];
        if (!deletedMap[t].includes(oldC)) deletedMap[t].push(oldC);
        deletedMap[t] = deletedMap[t].filter(x => x !== newC);
        localStorage.setItem('pMapAdminDeletedTargetInspCats_v2', JSON.stringify(deletedMap));
    } catch (e) { }
    return true;
};

window.deleteAdminTargetInspectionCategory_ = (target, catName) => {
    const t = String(target || '').trim() || '一般・共通';
    const c = String(catName || '').trim();
    if (!c) return false;
    const counts = window.getAdminTargetInspectionCategoryCounts_(t);
    if (counts[c] > 0) {
        customAlert(`点検カテゴリ「${c}」には ${counts[c]}件の点検項目が登録されているため削除できません。`);
        return false;
    }
    try {
        let customMap = JSON.parse(localStorage.getItem('pMapAdminTargetInspCats_v2') || '{}');
        if (customMap[t]) {
            customMap[t] = customMap[t].filter(x => x !== c);
            localStorage.setItem('pMapAdminTargetInspCats_v2', JSON.stringify(customMap));
        }
    } catch (e) { }
    try {
        let deletedMap = JSON.parse(localStorage.getItem('pMapAdminDeletedTargetInspCats_v2') || '{}');
        if (!deletedMap[t]) deletedMap[t] = [];
        if (!deletedMap[t].includes(c)) deletedMap[t].push(c);
        localStorage.setItem('pMapAdminDeletedTargetInspCats_v2', JSON.stringify(deletedMap));
    } catch (e) { }
    return true;
};

window.addAdminInspectionCategory_ = (cat, target) => {
    const rawTarget = target != null ? target : (document.getElementById('add_insp_mac_type')?.value || document.getElementById('edit_insp_mac_type')?.value || '');
    const targets = window.parseAdminInspectionTargets_(rawTarget);
    if (!targets.length) return window.addAdminTargetInspectionCategory_('', cat);
    targets.forEach(t => window.addAdminTargetInspectionCategory_(t, cat));
    return true;
};

window.buildAdminInspectionCategoryOptionsHtml_ = (selectedCat, selectedTarget, kindFilter) => {
    const esc = (s) => String(s == null ? '' : s).replace(/"/g, '&quot;');
    const cur = String(selectedCat || '').trim();
    const targets = window.parseAdminInspectionTargets_(selectedTarget);
    const targetMap = window.getAdminTargetInspectionCategoryMap_();
    const allCounts = window.getAdminTargetInspectionCategoryCounts_();
    const effKind = (kindFilter === 'machine' || kindFilter === 'vehicle' || kindFilter === 'all')
        ? kindFilter
        : (targets.length > 0 ? window.inferAdminInspectionKindFromTargets_(targets) : 'all');

    let html = '<option value="">点検カテゴリを選択...</option>';

    if (targets.length > 0) {
        const primaryCats = [];
        targets.forEach(t => {
            (targetMap[t] || []).forEach(c => {
                if (!primaryCats.includes(c)) primaryCats.push(c);
            });
        });
        const targetCounts = window.getAdminTargetInspectionCategoryCounts_(targets);
        const labelText = targets.length === 1
            ? `【${esc(targets[0])}】の点検カテゴリ`
            : `【${esc(targets.slice(0, 3).join('・'))}${targets.length > 3 ? ' 他' : ''}】の点検カテゴリ`;

        if (primaryCats.length > 0) {
            html += `<optgroup label="${labelText}">`;
            primaryCats.forEach(cat => {
                const count = targetCounts[cat] || 0;
                const badge = count > 0 ? `(${count}件)` : `(0件・削除可)`;
                const isSel = (cat === cur) ? ' selected' : '';
                html += `<option value="${esc(cat)}"${isSel}>${esc(cat)} ${badge}</option>`;
            });
            html += `</optgroup>`;
        }

        const otherCats = [];
        Object.keys(targetMap).forEach(t => {
            if (targets.includes(t)) return;
            const tKind = window.getAdminInspectionTargetKind_(t);
            if (effKind !== 'all' && tKind !== effKind && tKind !== 'common') return;
            (targetMap[t] || []).forEach(c => {
                if (!primaryCats.includes(c) && !otherCats.includes(c)) otherCats.push(c);
            });
        });
        if (otherCats.length > 0) {
            const otherLabel = effKind === 'machine'
                ? '【その他の農機・共通カテゴリ】'
                : (effKind === 'vehicle' ? '【その他の車両・共通カテゴリ】' : '【その他の点検カテゴリ】');
            html += `<optgroup label="${otherLabel}">`;
            otherCats.forEach(cat => {
                const count = allCounts[cat] || 0;
                const badge = count > 0 ? `(${count}件)` : `(0件・削除可)`;
                const isSel = (cat === cur) ? ' selected' : '';
                html += `<option value="${esc(cat)}"${isSel}>${esc(cat)} ${badge}</option>`;
            });
            html += `</optgroup>`;
        }
    } else {
        const allKeys = Object.keys(targetMap);
        const machineKeys = allKeys.filter(t => window.getAdminInspectionTargetKind_(t) === 'machine');
        const vehicleKeys = allKeys.filter(t => window.getAdminInspectionTargetKind_(t) === 'vehicle');
        const commonKeys = allKeys.filter(t => window.getAdminInspectionTargetKind_(t) === 'common');

        const orderedKeys = effKind === 'machine'
            ? [...machineKeys, ...commonKeys]
            : (effKind === 'vehicle' ? [...vehicleKeys, ...commonKeys] : [...machineKeys, ...vehicleKeys, ...commonKeys]);

        orderedKeys.forEach(t => {
            const cats = targetMap[t] || [];
            if (!cats.length) return;
            const tKind = window.getAdminInspectionTargetKind_(t);
            const prefixIcon = tKind === 'vehicle' ? '🛻 ' : (tKind === 'machine' ? '🚜 ' : '🌐 ');
            const tCounts = window.getAdminTargetInspectionCategoryCounts_(t);
            html += `<optgroup label="${prefixIcon}【${esc(t)}】">`;
            cats.forEach(cat => {
                const count = tCounts[cat] || 0;
                const badge = count > 0 ? `(${count}件)` : `(0件・削除可)`;
                const isSel = (cat === cur) ? ' selected' : '';
                html += `<option value="${esc(cat)}"${isSel}>${esc(cat)} ${badge}</option>`;
            });
            html += `</optgroup>`;
        });
    }

    if (cur) {
        const allKnown = Object.values(targetMap).flat();
        if (!allKnown.includes(cur)) {
            html += `<option value="${esc(cur)}" selected>${esc(cur)} (0件・削除可)</option>`;
        }
    }
    return html;
};

window.onAdminInspectionTargetChange_ = (context) => {
    const isEdit = (context === 'edit');
    const prefix = isEdit ? 'edit' : 'add';
    const targetSel = document.getElementById(`${prefix}_insp_mac_type`);
    const catSel = document.getElementById(`${prefix}_insp_category`);
    if (!targetSel || !catSel) return;
    const target = (targetSel.value || '').trim();
    const prevCat = (catSel.value || '').trim();
    const kindFilter = window.getAdminInspectionFormKind_(prefix);
    catSel.innerHTML = window.buildAdminInspectionCategoryOptionsHtml_(prevCat, target, kindFilter);
};

window.buildAdminInspectionCategoryChipsHtml_ = () => {
    const esc = (s) => String(s == null ? '' : s).replace(/"/g, '&quot;');
    const targetMap = window.getAdminTargetInspectionCategoryMap_();
    const kf = window._adminInspKindFilter || 'all';

    const allTargets = Object.keys(targetMap);
    const machineTargets = allTargets.filter(t => window.getAdminInspectionTargetKind_(t) === 'machine');
    const vehicleTargets = allTargets.filter(t => window.getAdminInspectionTargetKind_(t) === 'vehicle');
    const commonTargets = allTargets.filter(t => window.getAdminInspectionTargetKind_(t) === 'common');

    const renderTargetBlock = (t, accentColor) => {
        const cats = targetMap[t] || [];
        if (!cats.length) return '';
        const tCounts = window.getAdminTargetInspectionCategoryCounts_(t);
        const chips = cats.map(cat => {
            const count = tCounts[cat] || 0;
            const safeCat = cat.replace(/'/g, "\\'");
            const safeTarget = t.replace(/'/g, "\\'");
            if (count > 0) {
                return `<span style="display:inline-flex; align-items:center; gap:4px; padding:2px 7px; border-radius:12px; background:#e0f2f1; color:#00695c; font-size:11px; font-weight:bold; border:1px solid #80cbc4;">
                    📁 ${esc(cat)} <span style="font-size:10px; background:#00796b; color:#fff; padding:1px 4px; border-radius:8px;">${count}件</span>
                </span>`;
            } else {
                return `<span style="display:inline-flex; align-items:center; gap:3px; padding:2px 7px; border-radius:12px; background:#fff3e0; color:#e65100; font-size:11px; font-weight:bold; border:1px dashed #ffb74d;" title="登録データがありません。削除可能です">
                    📁 ${esc(cat)} <span style="font-size:10px; background:#ff9800; color:#fff; padding:1px 4px; border-radius:8px;">0件</span>
                    <button type="button" onclick="confirmDeleteAdminInspectionCategory_('${safeCat}', '${safeTarget}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:50%; width:16px; height:16px; line-height:12px; font-size:11px; padding:0; cursor:pointer; font-weight:bold; margin-left:1px;" title="この点検カテゴリを削除">×</button>
                </span>`;
            }
        }).join('');

        return `
          <div style="margin-bottom:6px;">
            <div style="font-size:11px; font-weight:bold; color:${accentColor}; margin-bottom:3px;">🏷️ 【${esc(t)}】</div>
            <div style="display:flex; flex-wrap:wrap; gap:4px; margin-bottom:4px;">
              ${chips}
            </div>
          </div>
        `;
    };

    const renderSection = (sectionTitle, bg, border, titleColor, targetList, accentColor) => {
        const blocks = targetList.map(t => renderTargetBlock(t, accentColor)).filter(Boolean).join('');
        if (!blocks) return '';
        return `
          <div style="margin-bottom:8px; padding:6px 8px; background:${bg}; border:1px solid ${border}; border-radius:6px;">
            <div style="font-size:11px; font-weight:bold; color:${titleColor}; margin-bottom:5px; padding-bottom:3px; border-bottom:1px solid ${border};">${sectionTitle}</div>
            ${blocks}
          </div>
        `;
    };

    let groupsHtml = '';
    if (kf === 'all' || kf === 'machine') {
        groupsHtml += renderSection('🚜 農機カテゴリ', '#f1f8e9', '#c5e1a5', '#2e7d32', machineTargets, '#2e7d32');
    }
    if (kf === 'all' || kf === 'vehicle') {
        groupsHtml += renderSection('🛻 車両カテゴリ', '#e3f2fd', '#bbdefb', '#1565c0', vehicleTargets, '#1565c0');
    }
    groupsHtml += renderSection('🌐 一般・共通', '#f5f7fa', '#cfd8dc', '#455a64', commonTargets, '#455a64');

    return `
      <div style="margin-bottom:12px; padding:8px 10px; background:#f4fbf9; border:1px solid #b2dfdb; border-radius:8px; flex-shrink:0; max-height:220px; overflow-y:auto;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; position:sticky; top:0; background:#f4fbf9; padding-bottom:4px; border-bottom:1px solid #e0f2f1; z-index:2;">
          <span style="font-size:12px; font-weight:bold; color:#00695c;">📁 対象別 点検カテゴリ一覧（データ0件は「×」で削除可）:</span>
          <button type="button" onclick="addAdminInspectionCategoryPrompt_('list')" style="font-size:11px; padding:3px 8px; border-radius:4px; background:#00897b; color:#fff; border:none; cursor:pointer; font-weight:bold;">➕ カテゴリ追加</button>
        </div>
        ${groupsHtml || '<span style="color:#888; font-size:11px;">カテゴリがありません</span>'}
      </div>
    `;
};

window.refreshAdminInspectionCategorySelects_ = (selectedCat, selectedTarget) => {
    const addMac = (document.getElementById('add_insp_mac_type')?.value || '').trim();
    const editMac = (document.getElementById('edit_insp_mac_type')?.value || '').trim();

    const addSel = document.getElementById('add_insp_category');
    if (addSel) {
        const curAdd = selectedCat != null ? selectedCat : addSel.value;
        const curTarget = selectedTarget != null ? selectedTarget : addMac;
        addSel.innerHTML = window.buildAdminInspectionCategoryOptionsHtml_(curAdd, curTarget, window.getAdminInspectionFormKind_('add'));
    }
    const editSel = document.getElementById('edit_insp_category');
    if (editSel) {
        const curEdit = selectedCat != null ? selectedCat : editSel.value;
        const curTarget = selectedTarget != null ? selectedTarget : editMac;
        editSel.innerHTML = window.buildAdminInspectionCategoryOptionsHtml_(curEdit, curTarget, window.getAdminInspectionFormKind_('edit'));
    }
};

window.addAdminInspectionCategoryPrompt_ = (context) => {
    let curTargetRaw = '';
    if (context === 'edit') {
        curTargetRaw = (document.getElementById('edit_insp_mac_type')?.value || '').trim();
    } else if (context === 'add') {
        curTargetRaw = (document.getElementById('add_insp_mac_type')?.value || '').trim();
    }
    const curTargets = window.parseAdminInspectionTargets_(curTargetRaw);
    const targetHint = curTargets.length > 0 ? `（対象: ${curTargets.join('・')}）` : '（一般・共通）';
    const raw = prompt(`新しい点検カテゴリ名を入力してください ${targetHint}\n例: エンジン部、オイル・油脂類、足回り、作業部、消耗品`);
    if (raw == null) return;
    const name = raw.trim();
    if (!name) return;

    if (curTargets.length > 0) {
        curTargets.forEach(t => window.addAdminTargetInspectionCategory_(t, name));
    } else {
        window.addAdminTargetInspectionCategory_('', name);
    }
    window.refreshAdminInspectionCategorySelects_(name, curTargetRaw);
    if (context === 'list' || (currentActiveMasterType === 'inspection' && context !== 'edit')) {
        openMasterDetail('inspection');
        if (context === 'add' && curTargets.length > 0) {
            document.querySelectorAll('.add-insp-target-cb').forEach(cb => {
                cb.checked = curTargets.includes(cb.value);
            });
            window.onAdminInspectionTargetCheckboxChange_('add');
            const addSel = document.getElementById('add_insp_category');
            if (addSel) addSel.value = name;
        }
    }
    if (typeof showAdminSyncToast === 'function') {
        showAdminSyncToast(`✅ 点検カテゴリ「${name}」を追加しました`, 'ok');
    }
};

window.renameAdminInspectionCategoryPrompt_ = (context) => {
    const isEdit = (context === 'edit');
    const selId = isEdit ? 'edit_insp_category' : 'add_insp_category';
    const macSelId = isEdit ? 'edit_insp_mac_type' : 'add_insp_mac_type';
    const sel = document.getElementById(selId);
    const macSel = document.getElementById(macSelId);

    const oldName = sel ? String(sel.value || '').trim() : '';
    const curTargetRaw = macSel ? String(macSel.value || '').trim() : '';
    const curTargets = window.parseAdminInspectionTargets_(curTargetRaw);

    if (!oldName) {
        customAlert('名前を変更する点検カテゴリをプルダウンで選択してください');
        return;
    }

    const raw = prompt(`点検カテゴリ「${oldName}」の新しい名称を入力してください:`, oldName);
    if (raw == null) return;
    const newName = raw.trim();
    if (!newName || newName === oldName) return;

    if (curTargets.length > 0) {
        curTargets.forEach(t => window.renameAdminTargetInspectionCategory_(t, oldName, newName));
    } else {
        window.renameAdminTargetInspectionCategory_('', oldName, newName);
    }

    const matchingItems = (pdlInspections || []).filter(i => {
        const itemTargets = window.parseAdminInspectionTargets_(i.machineType);
        const matchTarget = !curTargets.length || !itemTargets.length || itemTargets.some(t => curTargets.includes(t));
        return matchTarget && String(i.inspectionCategory || '').trim() === oldName;
    });

    if (matchingItems.length > 0) {
        matchingItems.forEach(i => {
            i.inspectionCategory = newName;
            const payload = {
                masterType: 'inspection',
                manageAction: 'edit',
                value: {
                    id: i.id,
                    newData: Object.assign({}, i, { inspectionCategory: newName })
                },
                userName: currentUser
            };
            syncAdminCall_('manageMaster', payload, {
                key: 'manageMaster:inspection:edit:' + i.id,
                op: 'manageMaster',
                payload
            }).catch(e => console.warn('Sync inspection cat rename err:', e));
        });
        persistAdminInitCache_();
    }

    window.refreshAdminInspectionCategorySelects_(newName, curTargetRaw);
    if (!isEdit) {
        openMasterDetail('inspection');
        if (curTargets.length > 0) {
            document.querySelectorAll('.add-insp-target-cb').forEach(cb => {
                cb.checked = curTargets.includes(cb.value);
            });
            window.onAdminInspectionTargetCheckboxChange_('add');
            const addSel = document.getElementById('add_insp_category');
            if (addSel) addSel.value = newName;
        }
    }
    if (typeof showAdminSyncToast === 'function') {
        const countMsg = matchingItems.length > 0 ? `（${matchingItems.length}件の点検項目に反映）` : '';
        showAdminSyncToast(`✅ 点検カテゴリ「${oldName}」を「${newName}」に変更しました${countMsg}`, 'ok');
    }
};

window.removeAdminInspectionCategoryPrompt_ = (context) => {
    const isEdit = (context === 'edit');
    const selId = isEdit ? 'edit_insp_category' : 'add_insp_category';
    const macSelId = isEdit ? 'edit_insp_mac_type' : 'add_insp_mac_type';
    const sel = document.getElementById(selId);
    const macSel = document.getElementById(macSelId);

    const cat = sel ? String(sel.value || '').trim() : '';
    const curTargetRaw = macSel ? String(macSel.value || '').trim() : '';
    const curTargets = window.parseAdminInspectionTargets_(curTargetRaw);

    if (!cat) {
        customAlert('削除する点検カテゴリを選択してください');
        return;
    }
    const counts = window.getAdminTargetInspectionCategoryCounts_(curTargets);
    const count = counts[cat] || 0;
    if (count > 0) {
        customAlert(`点検カテゴリ「${cat}」には ${count}件の点検項目が登録されています。\n登録済みデータで使用されているカテゴリは削除できません。\n先に点検項目を変更または削除してください。`);
        return;
    }
    const ok = confirm(`点検カテゴリ「${cat}」は登録済みデータが0件です。\nこの点検カテゴリを削除しますか？`);
    if (!ok) return;

    if (curTargets.length > 0) {
        curTargets.forEach(t => window.deleteAdminTargetInspectionCategory_(t, cat));
    } else {
        window.deleteAdminTargetInspectionCategory_('', cat);
    }
    window.refreshAdminInspectionCategorySelects_('', curTargetRaw);
    if (!isEdit) {
        openMasterDetail('inspection');
        if (curTargets.length > 0) {
            document.querySelectorAll('.add-insp-target-cb').forEach(cb => {
                cb.checked = curTargets.includes(cb.value);
            });
            window.onAdminInspectionTargetCheckboxChange_('add');
        }
    }
    if (typeof showAdminSyncToast === 'function') {
        showAdminSyncToast(`✅ 点検カテゴリ「${cat}」を削除しました`, 'ok');
    }
};

window.saveAdminInspectionOrderFromDom_ = () => {
    const tbody = document.querySelector('#masterListTable tbody');
    if (!tbody) return;
    const rows = Array.from(tbody.querySelectorAll('tr.insp-sortable-row'));
    if (!rows.length) return;

    const orderedIds = rows.map(r => String(r.dataset.inspId || '').trim()).filter(Boolean);
    rows.forEach((r, idx) => {
        const numEl = r.querySelector('.insp-order-num');
        if (numEl) numEl.textContent = String(idx + 1);
    });

    const idToItem = new Map();
    (pdlInspections || []).forEach(item => {
        if (item && item.id) idToItem.set(String(item.id), item);
    });

    const changedItems = [];
    const nextList = [];
    orderedIds.forEach((id, idx) => {
        const item = idToItem.get(id);
        if (!item) return;
        const newSort = idx + 1;
        if (Number(item.sortOrder) !== newSort) {
            item.sortOrder = newSort;
            changedItems.push(item);
        }
        nextList.push(item);
        idToItem.delete(id);
    });
    idToItem.forEach(item => nextList.push(item));

    if (!changedItems.length) return;
    pdlInspections = nextList;
    persistAdminInitCache_();

    changedItems.forEach(item => {
        const payload = {
            masterType: 'inspection',
            manageAction: 'edit',
            value: {
                id: item.id,
                newData: {
                    machineType: item.machineType || item.target || '',
                    inspectionCategory: item.inspectionCategory || item.category || '',
                    item: item.item || item.name || '',
                    sortOrder: item.sortOrder,
                    note: item.note || '',
                    inspectionType: window.normalizeAdminInspectionType_(item.inspectionType),
                    alertMonths: item.alertMonths || '',
                    alertHourMeter: item.alertHourMeter || '',
                    alertDistance: item.alertDistance || ''
                }
            },
            userName: currentUser
        };
        syncAdminCall_('manageMaster', payload, {
            key: 'manageMaster:inspection:edit:' + item.id,
            op: 'manageMaster',
            payload
        }).catch(e => console.warn('Sync inspection sort err:', e));
    });

    if (typeof showAdminSyncToast === 'function') {
        showAdminSyncToast(`✅ 点検項目の並び順を更新しました（${changedItems.length}件保存）`, 'ok');
    }
};

window.initAdminInspectionSortHandlers_ = () => {
    const tbody = document.querySelector('#masterListTable tbody');
    if (!tbody || tbody.dataset.inspSortBound === '1') return;
    tbody.dataset.inspSortBound = '1';

    let draggedRow = null;
    let touchDragging = false;
    let longPressTimer = null;
    let startX = 0;
    let startY = 0;

    const resetRowStyle = (tr) => {
        if (!tr) return;
        tr.style.opacity = '';
        tr.style.background = '';
        tr.style.boxShadow = '';
    };

    const moveRowToPoint = (clientY) => {
        if (!draggedRow) return;
        const rows = Array.from(tbody.querySelectorAll('tr.insp-sortable-row')).filter(r => r !== draggedRow && r.style.display !== 'none');
        let targetBefore = null;
        for (const r of rows) {
            const rect = r.getBoundingClientRect();
            if (clientY < rect.top + rect.height / 2) {
                targetBefore = r;
                break;
            }
        }
        if (targetBefore) {
            if (draggedRow.nextSibling !== targetBefore) {
                tbody.insertBefore(draggedRow, targetBefore);
            }
        } else {
            const lastRow = rows[rows.length - 1];
            if (lastRow && lastRow.nextSibling !== draggedRow) {
                tbody.insertBefore(draggedRow, lastRow.nextSibling);
            }
        }
    };

    tbody.addEventListener('dragstart', (e) => {
        if (e.target && e.target.closest('button')) {
            e.preventDefault();
            return;
        }
        const tr = e.target ? e.target.closest('tr.insp-sortable-row') : null;
        if (!tr) return;
        draggedRow = tr;
        tr.style.opacity = '0.45';
        tr.style.background = '#e0f2f1';
        if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', tr.dataset.inspId || '');
        }
    });

    tbody.addEventListener('dragover', (e) => {
        if (!draggedRow) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        moveRowToPoint(e.clientY);
    });

    tbody.addEventListener('drop', (e) => {
        if (!draggedRow) return;
        e.preventDefault();
        resetRowStyle(draggedRow);
        draggedRow = null;
        window.saveAdminInspectionOrderFromDom_();
    });

    tbody.addEventListener('dragend', () => {
        if (draggedRow) {
            resetRowStyle(draggedRow);
            draggedRow = null;
            window.saveAdminInspectionOrderFromDom_();
        }
    });

    tbody.addEventListener('touchstart', (e) => {
        if (e.target && e.target.closest('button')) return;
        if (!e.touches || e.touches.length !== 1) return;
        const tr = e.target ? e.target.closest('tr.insp-sortable-row') : null;
        if (!tr) return;

        const touch = e.touches[0];
        startX = touch.clientX;
        startY = touch.clientY;
        const isHandle = !!(e.target && e.target.closest('.insp-drag-handle'));
        const delay = isHandle ? 80 : 250;

        clearTimeout(longPressTimer);
        longPressTimer = setTimeout(() => {
            touchDragging = true;
            draggedRow = tr;
            tr.style.background = '#e0f2f1';
            tr.style.boxShadow = '0 4px 12px rgba(0,137,123,0.28)';
            tr.style.opacity = '0.92';
            try { if (navigator.vibrate) navigator.vibrate(20); } catch (err) { }
        }, delay);
    }, { passive: true });

    tbody.addEventListener('touchmove', (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        const touch = e.touches[0];
        if (!touchDragging) {
            if (Math.abs(touch.clientX - startX) > 10 || Math.abs(touch.clientY - startY) > 10) {
                clearTimeout(longPressTimer);
            }
            return;
        }
        e.preventDefault();
        moveRowToPoint(touch.clientY);

        const scrollBox = tbody.closest('div[style*="overflow-y:auto"]');
        if (scrollBox) {
            const boxRect = scrollBox.getBoundingClientRect();
            if (touch.clientY < boxRect.top + 40) scrollBox.scrollTop -= 12;
            else if (touch.clientY > boxRect.bottom - 40) scrollBox.scrollTop += 12;
        }
    }, { passive: false });

    const finishTouchDrag = () => {
        clearTimeout(longPressTimer);
        if (touchDragging && draggedRow) {
            resetRowStyle(draggedRow);
            draggedRow = null;
            touchDragging = false;
            window.saveAdminInspectionOrderFromDom_();
        }
        touchDragging = false;
    };

    tbody.addEventListener('touchend', finishTouchDrag);
    tbody.addEventListener('touchcancel', finishTouchDrag);
};

window.confirmDeleteAdminInspectionCategory_ = (cat, target) => {
    const counts = window.getAdminTargetInspectionCategoryCounts_(target);
    const count = counts[cat] || 0;
    if (count > 0) {
        customAlert(`点検カテゴリ「${cat}」には ${count}件の点検項目が登録されているため削除できません。\n先に登録済みの点検項目を削除またはカテゴリを変更してください。`);
        return;
    }
    const targetMsg = target ? `（対象: ${target}）` : '';
    const ok = confirm(`点検カテゴリ「${cat}」${targetMsg}は登録済みデータが0件です。\nこの点検カテゴリを削除しますか？`);
    if (!ok) return;

    window.deleteAdminTargetInspectionCategory_(target, cat);
    window.refreshAdminInspectionCategorySelects_('', target);
    openMasterDetail('inspection');
    if (typeof showAdminSyncToast === 'function') {
        showAdminSyncToast(`✅ 点検カテゴリ「${cat}」を削除しました`, 'ok');
    }
};

let currentActiveMasterType = null;

window.getMasterTypeInfo = (type) => {
    // pdl* は script スコープの let（window には載らない）。農機のみ window.pdlMachines を使う。
    const listMap = {
        crop: { title: '🌱 作物マスタ', desc: '作物名・タグ略称・栽植設計（条数・株間・畝間→本/10a）の設定', list: pdlCrops || [] },
        location: { title: '🏢 拠点マスタ', desc: '拠点名・都道府県・産地データの設定', list: (pdlLocationDetails && pdlLocationDetails.length) ? pdlLocationDetails : (pdlLocations || []) },
        member: {
            title: '👥 メンバーマスタ',
            desc: 'メンバー一覧・新規登録・所属拠点・部署・権限などの設定',
            list: (Array.isArray(window.pdlMembers) && window.pdlMembers.length)
                ? window.pdlMembers.filter(m => m && m.isActive !== false)
                : (Array.isArray(window.pdlUserLocations) ? window.pdlUserLocations : [])
        },
        workCategory: { title: '📂 作業カテゴリマスタ', desc: '作業のカテゴリ区分設定', list: pdlWorkCategories || [] },
        contentUnit: { title: '📏 コンテナ内容単位マスタ', desc: '収穫記録の内容単位（kg・本など）', list: pdlContentUnits || [] },
        machineType: { title: '🏷️ 機械名マスタ', desc: '機械名・車両名（トラクター、軽トラ等）', list: pdlMachineTypes || [] },
        machineGroup: { title: '📁 機種マスタ', desc: '農機の機種区分（圃場、出荷など）', list: pdlMachineGroups || [] },
        hitchType: { title: '🔗 ヒッチ規格マスタ', desc: 'トラクターと作業機の連結規格。同じ規格の機械が作業記録で紐づきます', list: pdlHitchTypes || [] },
        work: { title: '📋 作業記録マスタ', desc: '作業項目および詳細作業名リストの設定', list: pdlWorkMaster || [] },
        machine: { title: '🚜 農機マスタ', desc: '管理車両・農業機械・機番・拠点・定位置の設定', list: window.pdlMachines || [] },
        tool: { title: '🔧 道具マスタ', desc: '使用道具・備品と対応作業の設定', list: pdlTools || [] },
        material: { title: '📦 資材マスタ', desc: '使用資材・規格・単位と対応作業の設定', list: pdlMaterials || [] },
        pesticide: { title: '🧪 農薬マスタ', desc: '自社で使う農薬。公式カタログから検索して登録', list: pdlPesticides || [] },
        fertilizer: { title: '🌿 肥料マスタ', desc: '自社で使う肥料。公式カタログから検索して登録', list: pdlFertilizers || [] },
        cropChemPlan: { title: '🗓️ 品目別農薬設定', desc: '品目ごとに半旬（1上前〜12下後）の農薬・肥料を設定', list: pdlCropChemPlans || [] },
        costItem: { title: '💰 原価マスタ', desc: '種・資材・機械などの規格と単価を登録', list: pdlCostItems || [] },
        cropCostPlan: { title: '📊 品目別原価設定', desc: '作物ごとに使う原価品目と用量を組み合わせる', list: pdlCropCostPlans || [] },
        cropWorkPlan: { title: '🛠️ 品目別作業設定', desc: '日数・半旬・積算温度/日射/降水＋降水キャンセル', list: pdlCropWorkPlans || [] },
        nurseryLocation: { title: '🪴 育苗場所マスタ', desc: '育苗区画（圃場）と方向の登録', list: pdlNurseryLocations || [] },
        cropCultSetting: { title: '📐 作物栽培設定マスタ', desc: '品目ごとの播種穴数など栽培デフォルト', list: pdlCropCultSettings || [] },
        container: { title: '🧺 コンテナマスタ', desc: 'コンテナ種類×品目ごとの内容単位・内容個数（共通なし）', list: pdlContainers || [] },
        inspection: { title: '📋 点検マスタ', desc: '機械カテゴリごとの点検カテゴリ・点検項目の設定', list: pdlInspections || [] },
        equipmentManage: {
            title: '🚜 機械管理マスタ',
            desc: '機械・車両・道具・点検項目の一覧と登録',
            list: []
                .concat(window.pdlMachines || [])
                .concat(typeof window.getAdminVehicleList_ === 'function' ? window.getAdminVehicleList_() : [])
                .concat(pdlTools || [])
                .concat(pdlInspections || [])
        }
    };
    return listMap[type] || { title: type, desc: '', list: [] };
};

window.renderMasterMenu = () => {
    if (window._equipmentManageActive) {
        // 機械管理モーダル中にメニューへ戻らない
        return;
    }
    currentActiveMasterType = null;
    const btnBack = document.getElementById('btnMasterBack');
    if (btnBack) btnBack.style.display = 'none';
    const titleEl = document.getElementById('masterModalTitle');
    if (titleEl) titleEl.innerHTML = '⚙️ マスタ項目設定';

    const masterTypes = [
        'crop', 'cropCultSetting', 'nurseryLocation', 'cropChemPlan', 'cropWorkPlan', 'costItem', 'cropCostPlan', 'container', 'contentUnit', 'location', 'member', 'workCategory',
        'equipmentManage', 'inspection', 'work', 'tool', 'material', 'pesticide', 'fertilizer'
    ];

    let html = `
      <div style="margin-bottom:15px;">
        <div style="font-weight:bold; font-size:15px; color:#444; margin-bottom:5px;">編集するマスタを選択してください</div>
        <div style="font-size:12px; color:#666;">各ボタンを押すと全画面で広々と項目の追加・編集・削除が行えます。</div>
      </div>
      <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap:15px;">
    `;

    masterTypes.forEach(type => {
        const info = getMasterTypeInfo(type);
        const count = info.list ? info.list.length : 0;
        const openAction = type === 'equipmentManage'
            ? 'openEquipmentManageFromMaster_()'
            : `openMasterDetail('${type}')`;
        html += `
          <div onclick="${openAction}" style="background:#fff; border:1px solid #e0e0e0; border-radius:10px; padding:16px; cursor:pointer; transition:all 0.2s ease; box-shadow:0 2px 6px rgba(0,0,0,0.05); display:flex; flex-direction:column; justify-content:space-between;"
               onmouseover="this.style.transform='translateY(-2px)'; this.style.boxShadow='0 6px 15px rgba(0,0,0,0.1)'; this.style.borderColor='#2196F3';"
               onmouseout="this.style.transform='none'; this.style.boxShadow='0 2px 6px rgba(0,0,0,0.05)'; this.style.borderColor='#e0e0e0';">
            <div>
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                <span style="font-size:16px; font-weight:bold; color:#1565c0;">${info.title}</span>
                <span style="background:#e3f2fd; color:#1565c0; font-size:12px; font-weight:bold; padding:3px 8px; border-radius:12px;">${count}件</span>
              </div>
              <div style="font-size:12px; color:#666; line-height:1.4;">${info.desc}</div>
            </div>
            <div style="margin-top:12px; text-align:right; font-size:12px; font-weight:bold; color:#2196F3;">編集画面を開く →</div>
          </div>
        `;
    });

    html += `</div>`;
    document.getElementById('masterSections').innerHTML = html;
};

window.switchCatalogMasterTab = (type, tab) => {
    if (type !== 'fertilizer' && type !== 'pesticide') return;
    const activeTab = ['new', 'search', 'registered'].includes(tab) ? tab : 'registered';
    window['_' + type + 'MasterActiveTab'] = activeTab;
    ['new', 'search', 'registered'].forEach(key => {
        const panel = document.getElementById(type + 'Panel_' + key);
        const btn = document.getElementById(type + 'Tab_' + key);
        const active = key === activeTab;
        if (panel) panel.style.display = active ? (key === 'registered' ? 'flex' : 'block') : 'none';
        if (btn) {
            btn.style.background = active ? '#558b2f' : '#f1f8e9';
            btn.style.color = active ? '#fff' : '#33691e';
            btn.style.borderColor = active ? '#558b2f' : '#aed581';
        }
    });
};
window.switchFertilizerMasterTab = tab => switchCatalogMasterTab('fertilizer', tab);
window.switchPesticideMasterTab = tab => switchCatalogMasterTab('pesticide', tab);

window.openMasterDetail = (type, customEditHtml = null) => {
    currentActiveMasterType = type;
    const inEquipment = !!window._equipmentManageActive && (type === 'machine' || type === 'tool' || type === 'inspection');
    const btnBack = document.getElementById('btnMasterBack');
    if (btnBack) btnBack.style.display = inEquipment ? 'none' : 'inline-block';

    const info = getMasterTypeInfo(type);
    const titleEl = document.getElementById('masterModalTitle');
    if (titleEl && !inEquipment) titleEl.innerHTML = `${info.title} の設定`;
    if (inEquipment) {
        const mm = document.getElementById('masterModal');
        if (mm) mm.style.display = 'none';
    }

    const masterTarget = () => (inEquipment ? document.getElementById('equipmentManageBody') : document.getElementById('masterSections'));

    if (type === 'cropChemPlan' && !customEditHtml) {
        const el = masterTarget();
        if (el) el.innerHTML = window.buildCropChemPlanUiHtml_();
        window.initCropChemPlanUi_();
        return;
    }
    if (type === 'cropCostPlan' && !customEditHtml) {
        const el = masterTarget();
        if (el) el.innerHTML = window.buildCropCostPlanUiHtml_();
        window.initCropCostPlanUi_();
        return;
    }
    if (type === 'cropWorkPlan' && !customEditHtml) {
        const el = masterTarget();
        if (el) el.innerHTML = window.buildCropWorkPlanUiHtml_();
        window.initCropWorkPlanUi_();
        return;
    }
    if (type === 'member' && !customEditHtml) {
        const el = masterTarget();
        if (el && typeof window.buildMemberMasterUiHtml_ === 'function') {
            el.innerHTML = window.buildMemberMasterUiHtml_();
            if (typeof window.initMemberMasterUi_ === 'function') window.initMemberMasterUi_();
            return;
        }
    }

    const pdlMachines = window.pdlMachines || [];
    let list = info.list;
    if (type === 'machine') {
        list = [...pdlMachines].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ja'));
    } else if (type === 'inspection') {
        const tf = window._adminInspTypeFilter || 'all';
        const kf = window._adminInspKindFilter || 'all';
        list = [...(info.list || [])]
            .filter(x => tf === 'all' || window.normalizeAdminInspectionType_(x.inspectionType) === tf)
            .filter(x => window.matchAdminInspectionItemKind_(x, kf))
            .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
    }

    // フォーム部分の生成
    let formHtml = '';
    if (customEditHtml) {
        // 編集パネルも一覧と同じ高さになるよう、カードを伸縮対応にする
        formHtml = String(customEditHtml).replace(
            /style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;"/,
            'style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; flex:1; min-height:0; display:flex; flex-direction:column; box-sizing:border-box; margin-bottom:0; overflow-y:auto;"'
        );
    } else {
        const catalogNewPanelAttr = (type === 'fertilizer' || type === 'pesticide') ? ` id="${type}Panel_new"` : '';
        formHtml = `<div${catalogNewPanelAttr} class="master-form-panel" style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; flex:1; min-height:0; display:flex; flex-direction:column; box-sizing:border-box; margin-bottom:0;">
            <h4 style="margin-top:0; margin-bottom:10px; color:#4CAF50; font-size:15px; border-bottom:2px solid #4CAF50; padding-bottom:5px; flex-shrink:0;">➕ 新規登録</h4>
            <div style="flex:1; min-height:0; overflow-y:auto;">`;

        if (type === 'crop') {
            const iconPicker = (typeof window.buildCropIconPickerHtml_ === 'function')
                ? window.buildCropIconPickerHtml_('add_crop_icon', '🌱')
                : `<input type="hidden" id="add_crop_icon" value="🌱"><div style="font-size:12px; color:#888;">🌱（既定）</div>`;
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">作物名</label>
                <input type="text" id="add_crop_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: キャベツ" oninput="if(window.refreshCropIconSuggestions_) window.refreshCropIconSuggestions_('add_crop_icon', this.value)">
                <label style="font-size:12px; font-weight:bold; color:#555;">アイコン</label>
                ${iconPicker}
                <label style="font-size:12px; font-weight:bold; color:#555;">タグ略称</label>
                <input type="text" id="add_crop_tag_abbreviation" class="form-input" maxlength="10" style="margin-bottom:0; padding:8px;" placeholder="例: キャ">
                <div style="font-size:11px; color:#777;">栽培タグに使用します（例: 徳阿-キャ本1）。空欄時は作物名を使用します。</div>
                ${typeof window.buildCropPlantingFieldsHtml_ === 'function' ? window.buildCropPlantingFieldsHtml_('add', {}) : '<input type="hidden" id="add_crop_density" value="0">'}
                <button onclick="execMaster('crop', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
            setTimeout(() => {
                if (typeof window.refreshCropIconSuggestions_ === 'function') {
                    window.refreshCropIconSuggestions_('add_crop_icon', document.getElementById('add_crop_name')?.value || '');
                }
                if (typeof window.refreshCropPlantingDensityUi_ === 'function') {
                    window.refreshCropPlantingDensityUi_('add');
                }
            }, 0);
        } else if (type === 'cropCultSetting') {
            const cropOpts = (pdlCrops || []).map(c => `<option value="${String(c.name || '').replace(/"/g, '&quot;')}">${c.name}</option>`).join('');
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">作物名</label>
                <select id="add_ccs_crop" class="form-input" style="margin-bottom:0; padding:8px;"><option value="">選択してください</option>${cropOpts}</select>
                <label style="font-size:12px; font-weight:bold; color:#555;">播種穴数（デフォルト）</label>
                <input type="number" id="add_ccs_holes" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 128" min="1">
                <label style="font-size:12px; font-weight:bold; color:#555;">備考</label>
                <input type="text" id="add_ccs_note" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="任意">
                <button onclick="execMaster('cropCultSetting', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'nurseryLocation') {
            const polyOpts = Object.keys(loadedPolygons || {}).map(id => {
                const p = loadedPolygons[id];
                if (!p || p.isMarker) return '';
                const n = String(p.name || id);
                return `<option value="${String(id).replace(/"/g, '&quot;')}" data-name="${n.replace(/"/g, '&quot;')}">${n}</option>`;
            }).filter(Boolean).join('');
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">育苗場所名</label>
                <input type="text" id="add_nur_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 育苗ハウスA-東">
                <label style="font-size:12px; font-weight:bold; color:#555;">圃場（区画）</label>
                <select id="add_nur_poly" class="form-input" style="margin-bottom:0; padding:8px;"><option value="">選択してください</option>${polyOpts}</select>
                <label style="font-size:12px; font-weight:bold; color:#555;">方向</label>
                <input type="text" id="add_nur_dir" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 東・南向き・北側">
                <label style="font-size:12px; font-weight:bold; color:#555;">備考</label>
                <input type="text" id="add_nur_note" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="任意">
                <button onclick="execMaster('nurseryLocation', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'container') {
            const cropOpts = (pdlCrops || []).map(c => `<option value="${String(c.name || '').replace(/"/g, '&quot;')}">${c.name}</option>`).join('');
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">コンテナ種類</label>
                <input type="text" id="add_container_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: コンテナA・オリコン大">
                <label style="font-size:12px; font-weight:bold; color:#555;">品目（必須）</label>
                <select id="add_container_crop" class="form-input" style="margin-bottom:0; padding:8px;"><option value="">選択してください</option>${cropOpts}</select>
                <div style="font-size:11px; color:#666;">※同じコンテナ種類でも品目ごとに別登録（内容個数が違うため共通はありません）</div>
                <div style="display:flex; gap:10px;">
                    <div style="flex:1;">
                        <label style="font-size:12px; font-weight:bold; color:#555;">内容単位</label>
                        <select id="add_container_content_unit" class="form-input" style="margin-bottom:0; padding:8px;">${typeof buildContentUnitOptionsHtml === 'function' ? buildContentUnitOptionsHtml('') : '<option value="">選択してください</option>'}</select>
                    </div>
                    <div style="flex:1;">
                        <label style="font-size:12px; font-weight:bold; color:#555;">内容個数</label>
                        <input type="number" id="add_container_content_qty" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 10" min="0" step="any">
                    </div>
                </div>
                <button onclick="execMaster('container', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'location') {
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">拠点名</label>
                <input type="text" id="add_location_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 本社農場">
                <label style="font-size:12px; font-weight:bold; color:#555;">タグ略称</label>
                <input type="text" id="add_location_tag_abbreviation" class="form-input" maxlength="10" style="margin-bottom:0; padding:8px;" placeholder="例: 徳阿">
                <div style="font-size:11px; color:#777;">栽培タグに使用します（例: 徳阿-キャ本1）。空欄時は拠点名を使用します。</div>
                <label style="font-size:12px; font-weight:bold; color:#555;">都道府県 / 市区町村</label>
                <div style="display:flex; gap:5px;">
                  <select id="add_location_pref" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" onchange="onLocationPrefChange(this)">${buildPrefectureOptionsHtml('')}</select>
                  <select id="add_location_city" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" onchange="onLocationCityChange(this)">
                    <option value="">先に県を選択</option>
                  </select>
                </div>
                <input type="text" id="add_location_city_custom" class="form-input" style="margin-bottom:0; padding:8px; display:none;" placeholder="市・町・村を手入力">
                <div>
                  <label style="font-size:12px; font-weight:bold; color:#555; margin-bottom:4px; display:block;">産地（複数可）</label>
                  ${buildClimateCheckboxesHtml('add', [])}
                </div>
                <button onclick="execMaster('location', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
                <div style="font-size:11px; color:#666;">※県を選ぶと市の候補が出ます。一覧に無い場合は「その他(手入力)」</div>
            </div>`;
        } else if (type === 'workCategory') {
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">カテゴリ名</label>
                <input type="text" id="add_workCategory_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 圃場作業">
                <button onclick="execMaster('workCategory', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'contentUnit') {
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">内容単位名</label>
                <input type="text" id="add_contentUnit_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: kg・本・パック">
                <div style="font-size:11px; color:#666;">※収穫記録・コンテナマスタの内容単位プルダウンに出ます</div>
                <button onclick="execMaster('contentUnit', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'machineType') {
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">機械カテゴリ名</label>
                <input type="text" id="add_machineType_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: トラクター">
                <button onclick="execMaster('machineType', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'machineGroup') {
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">機種名</label>
                <input type="text" id="add_machineGroup_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 圃場、出荷">
                <button onclick="execMaster('machineGroup', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'hitchType') {
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">ヒッチ規格名</label>
                <input type="text" id="add_hitchType_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: オートヒッチ Aタイプ">
                <div style="font-size:11px; color:#666;">トラクターと作業機に同じ規格を設定すると、作業記録で連結候補として提案されます。</div>
                <button onclick="execMaster('hitchType', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'inspection') {
            const defaultInspType = (window._adminInspTypeFilter === '定期点検' || window._adminInspTypeFilter === '給油時点検')
                ? window._adminInspTypeFilter
                : '始動前点検';
            const defaultInspKind = (window._adminInspKindFilter === 'machine' || window._adminInspKindFilter === 'vehicle')
                ? window._adminInspKindFilter
                : 'all';
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">点検種別 <span style="color:#d32f2f;">*</span></label>
                ${window.buildAdminInspectionTypeButtonsHtml_('add', defaultInspType)}
                <label style="font-size:12px; font-weight:bold; color:#555;">点検カテゴリ <span style="color:#d32f2f;">*</span></label>
                <div style="display:flex; gap:6px; align-items:center;">
                    <select id="add_insp_category" class="form-input" style="margin-bottom:0; padding:8px; flex:1; background:#fff;">${window.buildAdminInspectionCategoryOptionsHtml_('', '', defaultInspKind)}</select>
                    <button type="button" onclick="addAdminInspectionCategoryPrompt_('add')" style="background:#fff; border:1px solid #ccc; border-radius:6px; padding:7px 10px; cursor:pointer; font-size:14px; flex-shrink:0;" title="カテゴリを追加">➕</button>
                    <button type="button" onclick="renameAdminInspectionCategoryPrompt_('add')" style="background:#fff; border:1px solid #ccc; border-radius:6px; padding:7px 10px; cursor:pointer; font-size:14px; flex-shrink:0;" title="選択中のカテゴリ名を変更">✏️</button>
                    <button type="button" onclick="removeAdminInspectionCategoryPrompt_('add')" style="background:#fff5f5; border:1px solid #ef9a9a; border-radius:6px; padding:7px 10px; cursor:pointer; font-size:14px; flex-shrink:0;" title="選択中のカテゴリを削除（登録済みデータがない場合のみ）">➖</button>
                </div>
                <label style="font-size:12px; font-weight:bold; color:#555;">点検項目 <span style="color:#d32f2f;">*</span></label>
                <input type="text" id="add_insp_item" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: エンジンオイル量・汚れ">
                <div style="font-size:11px; color:#00695c; background:#e0f2f1; padding:6px 8px; border-radius:4px; line-height:1.4;">💡 表示順は右側の一覧をドラッグ（スマホは長押し）して入れ替えられます。</div>
                <label style="font-size:12px; font-weight:bold; color:#555;">点検基準・備考</label>
                <input type="text" id="add_insp_note" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: レベルゲージのH-L範囲内であること">
                ${window.buildAdminInspectionAlertBoxHtml_('add', defaultInspType, '', '', '')}
                <label style="font-size:12px; font-weight:bold; color:#555;">対象（農機 / 車両・複数選択可） <span style="color:#d32f2f;">*</span></label>
                ${window.buildAdminInspectionTargetMultiSelectHtml_('add', '', defaultInspKind)}
                <button onclick="execMaster('inspection', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'tool') {
            const wOpts = '<option value="">+ 関連作業を選ぶ...</option>' + pdlWorkMaster.map(w => `<option value="${w.name}">${w.name}</option>`).join('');
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">道具名</label>
                <input type="text" id="add_tool_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 草刈機">
                <label style="font-size:12px; font-weight:bold; color:#555;">関連作業 (任意)</label>
                <select class="form-input" style="margin-bottom:0; padding:8px;" onchange="let tb=document.getElementById('add_tool_cat'); if(this.value){ tb.value = tb.value ? tb.value + ',' + this.value : this.value; this.value=''; }">${wOpts}</select>
                <input type="text" id="add_tool_cat" class="form-input" style="margin-bottom:0; padding:8px; font-size:12px; background:#e8f0fe;" placeholder="プルダウンから選んだ作業がここに追加されます">
                <button onclick="execMaster('tool', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'costItem') {
            const catOpts = ['種', '資材', '機械', '燃料', '労務', '農薬', '肥料', 'その他'].map(c => '<option value="' + c + '">' + c + '</option>').join('');
            const baseOpts = [
                ['fixed', '固定（回数・式）'],
                ['area_a', '面積aあたり'],
                ['tray', 'トレーあたり'],
                ['plant', '本あたり'],
                ['yield_pack', '出荷単位あたり']
            ].map(x => '<option value="' + x[0] + '">' + x[1] + '</option>').join('');
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">品目名 *</label>
                <input type="text" id="add_cost_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: コート種子A / トラクター借上">
                <label style="font-size:12px; font-weight:bold; color:#555;">カテゴリ</label>
                <select id="add_cost_category" class="form-input" style="margin-bottom:0; padding:8px;">${catOpts}</select>
                <label style="font-size:12px; font-weight:bold; color:#555;">規格</label>
                <input type="text" id="add_cost_spec" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 1000粒 / 20kg / 1時間">
                <div style="display:flex; gap:8px;">
                  <div style="flex:1;">
                    <label style="font-size:12px; font-weight:bold; color:#555;">単価（円）*</label>
                    <input type="number" id="add_cost_price" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 800" min="0" step="any">
                  </div>
                  <div style="flex:1;">
                    <label style="font-size:12px; font-weight:bold; color:#555;">単価単位</label>
                    <input type="text" id="add_cost_price_unit" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 円/袋">
                  </div>
                </div>
                <label style="font-size:12px; font-weight:bold; color:#555;">用量基準</label>
                <select id="add_cost_base" class="form-input" style="margin-bottom:0; padding:8px;">${baseOpts}</select>
                <label style="font-size:12px; font-weight:bold; color:#555;">標準用量</label>
                <input type="number" id="add_cost_qty" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 1.2" min="0" step="any">
                <label style="font-size:12px; font-weight:bold; color:#555;">備考</label>
                <input type="text" id="add_cost_note" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="任意">
                <button onclick="execMaster('costItem', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'material') {
            const wOpts = '<option value="">+ 関連作業を選ぶ...</option>' + pdlWorkMaster.map(w => `<option value="${w.name}">${w.name}</option>`).join('');
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">資材名</label>
                <input type="text" id="add_mat_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 複合肥料1号">
                <label style="font-size:12px; font-weight:bold; color:#555;">関連作業 (任意)</label>
                <select class="form-input" style="margin-bottom:0; padding:8px;" onchange="let tb=document.getElementById('add_mat_cat'); if(this.value){ tb.value = tb.value ? tb.value + ',' + this.value : this.value; this.value=''; }">${wOpts}</select>
                <input type="text" id="add_mat_cat" class="form-input" style="margin-bottom:0; padding:8px; font-size:12px; background:#e8f0fe;" placeholder="プルダウンから選んだ作業がここに追加されます">
                <div style="display:flex; gap:5px;">
                  <input type="text" id="add_mat_size" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" placeholder="容量 (例: 20)">
                  <input type="text" id="add_mat_unit" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" placeholder="単位 (例: kg)">
                </div>
                <button onclick="execMaster('material', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">追加する</button>
            </div>`;
        } else if (type === 'pesticide') {
            const cropOpts = (pdlCrops || []).map(c => `<option value="${String(c.name || '').replace(/"/g, '&quot;')}">${c.name}</option>`).join('');
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <div style="font-size:11px; color:#888; background:#fff8e1; border:1px solid #ffe082; border-radius:6px; padding:8px; line-height:1.4;">使用時は必ず製品ラベルの登録内容を確認してください。本マスタは作業補助用です。</div>
                <label style="font-size:12px; font-weight:bold; color:#555;">農薬名 *</label>
                <input type="text" id="add_pest_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: ○○乳剤">
                <label style="font-size:12px; font-weight:bold; color:#555;">有効成分</label>
                <input type="text" id="add_pest_ingredient" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: ○○水和剤成分">
                <label style="font-size:12px; font-weight:bold; color:#555;">内容量（手入力）</label>
                <input type="text" id="add_pest_volume" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 500ml / 1kg">
                <label style="font-size:12px; font-weight:bold; color:#555;">製造メーカー</label>
                <input type="text" id="add_pest_maker" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: ○○農薬株式会社">
                <label style="font-size:12px; font-weight:bold; color:#555;">作物名</label>
                <input type="text" id="add_pest_crop" list="add_pest_crop_list" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: トマト">
                <datalist id="add_pest_crop_list">${cropOpts}</datalist>
                <label style="font-size:12px; font-weight:bold; color:#555;">希釈倍率</label>
                <input type="text" id="add_pest_dilution" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 1000倍">
                <label style="font-size:12px; font-weight:bold; color:#555;">散布後日数（日）</label>
                <input type="number" id="add_pest_phi" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 7" min="0">
                <label style="font-size:12px; font-weight:bold; color:#555;">登録番号（任意）</label>
                <input type="text" id="add_pest_reg" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="FAMIC登録番号">
                <label style="font-size:12px; font-weight:bold; color:#555;">備考</label>
                <input type="text" id="add_pest_note" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="任意">
                <button onclick="execMaster('pesticide', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">手入力で追加</button>
            </div>
            </div>
            </div>
            <div id="pesticidePanel_search" style="display:none; background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; margin-bottom:10px; color:#2e7d32; font-size:15px; border-bottom:2px solid #66bb6a; padding-bottom:5px;">🔍 カタログ検索・登録</h4>
            <div style="background:#e3f2fd; border:1px solid #90caf9; border-radius:8px; padding:12px;">
                <div style="font-weight:bold; color:#1565c0; margin-bottom:6px; font-size:14px;">① 公式CSVをカタログへ取込</div>
                <div style="font-size:11px; color:#555; line-height:1.45; margin-bottom:8px;">
                  一度カタログに入れておけば、あとは情熱MAP内で検索してマスタ登録できます。<br>
                  更新は裏で進みます。肥料カタログと同時に開始できます。<br>
                  <a href="https://www.acis.famic.go.jp/ddata/index2.htm" target="_blank" rel="noopener">FAMIC 農薬登録情報CSV</a>
                  （登録基本部＋登録適用部）
                </div>
                <div id="pestCatalogStats" style="font-size:12px; color:#1565c0; font-weight:bold; margin-bottom:8px;">カタログ件数: 読込中...</div>
                <label style="font-size:12px; font-weight:bold; color:#555;">登録基本部 CSV</label>
                <input type="file" id="famicBaseCsv" accept=".csv,text/csv" style="width:100%; margin-bottom:8px; font-size:12px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">登録適用部 CSV（複数可）</label>
                <input type="file" id="famicApplyCsv" accept=".csv,text/csv" multiple style="width:100%; margin-bottom:8px; font-size:12px;">
                <button type="button" id="pestCatalogUploadBtn" onclick="uploadPesticideCatalogFromCsv()" style="width:100%; background:#1565c0; color:#fff; border:none; border-radius:4px; padding:10px; font-weight:bold; cursor:pointer; margin-bottom:6px;">カタログを更新（全置換・裏で実行）</button>
                <div id="pestCatalogUploadStatus" style="font-size:11px; color:#666;"></div>
                <div id="pestCatalogUploadBar" style="display:none;margin-top:8px;">
                  <div style="height:10px;background:#e3f2fd;border-radius:99px;overflow:hidden;">
                    <div id="pestCatalogUploadBarFill" style="height:100%;width:0;background:#1565c0;"></div>
                  </div>
                  <div id="pestCatalogUploadBarLabel" style="font-size:11px;color:#1565c0;margin-top:3px;font-weight:bold;">0%</div>
                </div>
            </div>
            <div style="margin-top:12px; background:#e8f5e9; border:1px solid #a5d6a7; border-radius:8px; padding:12px;">
                <div style="font-weight:bold; color:#2e7d32; margin-bottom:6px; font-size:14px;">② カタログから検索してマスタ登録</div>
                <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:8px;">
                  <input type="text" id="pestCatSearchQ" class="form-input" style="flex:1; min-width:120px; margin:0; padding:8px;" placeholder="農薬名・成分・登録番号">
                  <input type="text" id="pestCatSearchCrop" class="form-input" style="flex:1; min-width:100px; margin:0; padding:8px;" placeholder="作物名">
                </div>
                <button type="button" onclick="searchPesticideCatalogUi()" style="width:100%; background:#2e7d32; color:#fff; border:none; border-radius:4px; padding:10px; font-weight:bold; cursor:pointer; margin-bottom:8px;">検索</button>
                <div id="pestCatalogSearchResult" style="font-size:12px; color:#666;"></div>
            </div>
            </div>`;
        } else if (type === 'fertilizer') {
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <div style="font-size:11px; color:#888; background:#fff8e1; border:1px solid #ffe082; border-radius:6px; padding:8px; line-height:1.4;">使用時は製品ラベル・保証票を確認してください。本マスタは作業補助用です。</div>
                <label style="font-size:12px; font-weight:bold; color:#555;">肥料名 *</label>
                <input type="text" id="add_fert_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: ○○化成 14-14-14">
                <label style="font-size:12px; font-weight:bold; color:#555;">肥料種類</label>
                <input type="text" id="add_fert_type" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 化成肥料">
                <div style="display:flex; gap:6px;">
                  <div style="flex:1;"><label style="font-size:12px; font-weight:bold; color:#555;">窒素(N)</label>
                  <input type="text" id="add_fert_n" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="%"></div>
                  <div style="flex:1;"><label style="font-size:12px; font-weight:bold; color:#555;">りん酸(P)</label>
                  <input type="text" id="add_fert_p" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="%"></div>
                  <div style="flex:1;"><label style="font-size:12px; font-weight:bold; color:#555;">加里(K)</label>
                  <input type="text" id="add_fert_k" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="%"></div>
                </div>
                <label style="font-size:12px; font-weight:bold; color:#555;">保証成分（その他）</label>
                <input type="text" id="add_fert_components" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 苦土3・ほう素0.2">
                <label style="font-size:12px; font-weight:bold; color:#555;">内容量 / 単位</label>
                <div style="display:flex; gap:6px;">
                  <input type="text" id="add_fert_volume_amount" class="form-input" style="flex:2; margin-bottom:0; padding:8px;" inputmode="decimal" placeholder="例: 20">
                  <input type="text" id="add_fert_volume_unit" list="fert_volume_unit_options" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" placeholder="kg">
                  <datalist id="fert_volume_unit_options"><option value="kg"><option value="g"><option value="L"><option value="mL"><option value="袋"><option value="本"></datalist>
                </div>
                <label style="font-size:12px; font-weight:bold; color:#555;">製造メーカー</label>
                <input type="text" id="add_fert_maker" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: ○○肥料株式会社">
                <label style="font-size:12px; font-weight:bold; color:#555;">登録番号（任意）</label>
                <input type="text" id="add_fert_reg" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="肥料登録番号">
                <label style="font-size:12px; font-weight:bold; color:#555;">備考</label>
                <input type="text" id="add_fert_note" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="任意">
                <button onclick="execMaster('fertilizer', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">手入力で追加</button>
            </div>
            </div>
            </div>
            <div id="fertilizerPanel_search" style="display:none; background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; margin-bottom:10px; color:#2e7d32; font-size:15px; border-bottom:2px solid #66bb6a; padding-bottom:5px;">🔍 カタログ検索・登録</h4>
            <div style="background:#e3f2fd; border:1px solid #90caf9; border-radius:8px; padding:12px;">
                <div style="font-weight:bold; color:#1565c0; margin-bottom:6px; font-size:14px;">① 公式CSVをカタログへ取込</div>
                <div style="font-size:11px; color:#555; line-height:1.45; margin-bottom:8px;">
                  一度カタログに入れておけば、あとは情熱MAP内で検索してマスタ登録できます。<br>
                  更新は裏で進みます。農薬カタログと同時に開始できます。<br>
                  <a href="https://fertilizer-search.maff.go.jp/FertilizerRegistrationSearch" target="_blank" rel="noopener">肥料登録銘柄検索</a>
                  からCSVをダウンロード
                </div>
                <div id="fertCatalogStats" style="font-size:12px; color:#1565c0; font-weight:bold; margin-bottom:8px;">カタログ件数: 読込中...</div>
                <label style="font-size:12px; font-weight:bold; color:#555;">登録銘柄 CSV</label>
                <input type="file" id="fertCsvFile" accept=".csv,text/csv" style="width:100%; margin-bottom:8px; font-size:12px;">
                <button type="button" id="fertCatalogUploadBtn" onclick="uploadFertilizerCatalogFromCsv()" style="width:100%; background:#1565c0; color:#fff; border:none; border-radius:4px; padding:10px; font-weight:bold; cursor:pointer; margin-bottom:6px;">カタログを更新（全置換・裏で実行）</button>
                <div id="fertCatalogUploadStatus" style="font-size:11px; color:#666;"></div>
                <div id="fertCatalogUploadBar" style="display:none;margin-top:8px;">
                  <div style="height:10px;background:#e3f2fd;border-radius:99px;overflow:hidden;">
                    <div id="fertCatalogUploadBarFill" style="height:100%;width:0;background:#1565c0;"></div>
                  </div>
                  <div id="fertCatalogUploadBarLabel" style="font-size:11px;color:#1565c0;margin-top:3px;font-weight:bold;">0%</div>
                </div>
            </div>
            <div style="margin-top:12px; background:#e8f5e9; border:1px solid #a5d6a7; border-radius:8px; padding:12px;">
                <div style="font-weight:bold; color:#2e7d32; margin-bottom:6px; font-size:14px;">② カタログから検索してマスタ登録</div>
                <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:8px;">
                  <input type="text" id="fertCatSearchQ" class="form-input" style="flex:1; min-width:120px; margin:0; padding:8px;" placeholder="肥料名・種類・登録番号">
                  <input type="text" id="fertCatSearchMaker" class="form-input" style="flex:1; min-width:100px; margin:0; padding:8px;" placeholder="メーカー">
                </div>
                <button type="button" onclick="searchFertilizerCatalogUi()" style="width:100%; background:#2e7d32; color:#fff; border:none; border-radius:4px; padding:10px; font-weight:bold; cursor:pointer; margin-bottom:8px;">検索</button>
                <div id="fertCatalogSearchResult" style="font-size:12px; color:#666;"></div>
            </div>
            </div>`;
        } else if (type === 'work') {
            window._adminWorkExtraFlagsTouched = false;
            const catOpts = pdlWorkCategories.map(c => `<option value="${c}">${c}</option>`).join('');
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">作業カテゴリ</label>
                <select id="add_work_category" class="form-input" style="margin-bottom:0; padding:8px;" onchange="syncAdminWorkUiFlagDefaults_('add_work')">${catOpts}</select>
                <label style="font-size:12px; font-weight:bold; color:#555;">作業名（正順名）</label>
                <input type="text" id="add_work_name" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 畝つぶし" oninput="syncAdminWorkUiFlagDefaults_('add_work')">
                <label style="font-size:12px; font-weight:bold; color:#555;">類似作業名（地域呼称・別名など）</label>
                <input type="text" id="add_work_aliases" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="例: 畝戻し, すき込み (カンマ区切り)">
                <div style="font-size:11px; color:#666; margin-top:-4px;">※地域ごとの呼称や表記ゆれを登録すると、同じ作業として連動します。</div>
                ${buildWorkRecordUiFlagsHtml_('add_work', inferWorkRecordUiFlags_('', (pdlWorkCategories && pdlWorkCategories[0]) || '圃場作業'))}
                ${(window.PassionMapWeatherGear && window.PassionMapWeatherGear.buildWorkMasterGearEditorHtml) ? window.PassionMapWeatherGear.buildWorkMasterGearEditorHtml('add_work', [], '') : ''}
                <label style="font-size:12px; font-weight:bold; color:#555;">対象作物（複数選択可）</label>
                ${buildWorkCropsCheckboxesHtml('add_work', ['__common__'])}
                ${buildPerCropDetailWorksEditorHtml('add_work', ['__common__'], {})}
                <button onclick="execMaster('work', 'add')" style="background:#4CAF50; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:pointer;">作業マスタを追加</button>
            </div>`;
        } else if (type === 'machine') {
            window._adminMacPhoto = {
                add: '', add2: '',
                edit: '', edit2: '',
                clearEdit: false, clearEdit2: false,
                existingEdit: '', existingEdit2: ''
            };
            const locOpts = '<option value="">拠点を選択...</option>' + (pdlLocations || []).map(l => `<option value="${String(l).replace(/"/g, '&quot;')}">${l}</option>`).join('');
            formHtml += `<div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">拠点名</label>
                <select id="add_mac_location" class="form-input" style="margin-bottom:0; padding:8px;" onchange="refreshAdminMachineSignOptionsFromLocation_('add')">${locOpts}</select>
                <label style="font-size:12px; font-weight:bold; color:#555;">メインカテゴリ</label>
                <div style="display:flex; gap:5px; align-items:center;">
                  <select id="add_mac_group" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" onchange="onAdminMachineGroupChanged_('add')">${getMachineGroupOptionsHtml('')}</select>
                  <button type="button" onclick="addAdminMachineGroupFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="メインカテゴリを追加">➕</button>
                  <button type="button" onclick="renameAdminMachineGroupFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="選択中のメインカテゴリ名を編集">✏️</button>
                  <button type="button" onclick="removeAdminMachineGroupFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; color:#c62828; cursor:pointer;" title="選択中のメインカテゴリを削除">➖</button>
                </div>
                <div style="font-size:11px; color:#888; margin-top:-4px;">例：圃場 / 出荷 — ➕で追加、✏️で名称変更、➖でマスタから削除</div>
                <label style="font-size:12px; font-weight:bold; color:#555;">機械カテゴリ（機種）</label>
                <div style="display:flex; gap:5px; align-items:center;">
                  <select id="add_mac_type" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" onchange="autoFillAdminMachineNumber_(true); syncAdminMachineWorkCategoryFromType_(); refreshAdminMachineLinkPicker_('add')">${getMachineTypeOptionsHtml('', '')}</select>
                  <button type="button" onclick="addAdminMachineTypeFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="機械カテゴリ（機種）を追加">➕</button>
                  <button type="button" onclick="renameAdminMachineTypeFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="選択中の名称を編集">✏️</button>
                  <button type="button" onclick="removeAdminMachineTypeFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; color:#c62828; cursor:pointer;" title="選択中を削除">➖</button>
                </div>
                <div style="font-size:11px; color:#888; margin-top:-4px;">例：トラクター / 定植機 — ➕で追加、✏️で名称変更、➖でマスタから削除</div>
                <label style="font-size:12px; font-weight:bold; color:#555;">型式名（最大2つ）</label>
                <div style="display:flex; gap:5px;">
                  <input type="text" id="add_mac_model" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" placeholder="型式1（例：PH2R）" oninput="autoFillAdminMachineNumber_(true)">
                  <input type="text" id="add_mac_model2" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" placeholder="型式2（任意）" oninput="autoFillAdminMachineNumber_(true)">
                </div>
                <label style="font-size:12px; font-weight:bold; color:#555;">番号</label>
                <input type="text" id="add_mac_number" class="form-input" style="margin-bottom:0; padding:8px;" placeholder="自動採番（手動変更可）" oninput="markAdminMachineNumberManual_()">
                <div id="add_mac_number_hint" style="font-size:11px; color:#888; margin-top:-4px;">メインカテゴリ・機械カテゴリ（機種）・型式名が一致する既存台があれば、次の番号を自動入力します</div>
                <div style="font-size:11px; color:#888;">表示名は「機械カテゴリ（機種） 型式1 / 型式2」＋（同型式が2台以上のときだけ）①②…</div>
                <label style="font-size:12px; font-weight:bold; color:#555;">購入日 / 燃料</label>
                <div style="display:flex; gap:5px;">
                  <input type="date" id="add_mac_date" class="form-input" style="flex:1; margin-bottom:0; padding:8px;">
                  <select id="add_mac_fuel" class="form-input" style="flex:1; margin-bottom:0; padding:8px;">
                    <option value="">燃料...</option>
                    <option value="軽油">軽油</option>
                    <option value="ガソリン">ガソリン</option>
                    <option value="混合油">混合油</option>
                    <option value="電動">電動</option>
                    <option value="電気100V">電気100V</option>
                    <option value="電気200V">電気200V</option>
                  </select>
                </div>
                <div id="add_mac_maker_wrap">
                  <label style="font-size:12px; font-weight:bold; color:#555;">🏭 メーカー</label>
                  <div style="display:flex; gap:5px; align-items:center;">
                    <select id="add_mac_maker" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" onchange="refreshAdminMachineLinkPicker_('add')">${window.getAdminMachineMakerOptionsHtml_('')}</select>
                    <button type="button" onclick="addAdminMachineMakerFromForm_('add_mac_maker', 'add')" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="メーカーを追加">➕</button>
                  </div>
                  <div style="font-size:11px; color:#888; margin-top:2px;">メーカー名を設定すると、リンク登録の候補や一覧に表示されます（トラクターはヒッチ規格も絞り込まれます）</div>
                </div>
                <label style="font-size:12px; font-weight:bold; color:#555;">🔗 ヒッチ規格</label>
                <div style="display:flex; gap:5px; align-items:center;">
                  <select id="add_mac_hitch" class="form-input" style="flex:1; margin-bottom:0; padding:8px;" onchange="refreshAdminMachineLinkPicker_('add')">${window.getAdminHitchTypeOptionsHtml_('')}</select>
                  <button type="button" onclick="addAdminHitchTypeFromForm_('add_mac_hitch')" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="ヒッチ規格を追加">➕</button>
                </div>
                <div style="font-size:11px; color:#888; margin-top:-4px;">トラクターと作業機に同じ規格を設定すると、同じ規格の相手が自動候補になります</div>
                <div id="add_mac_link_wrap"></div>
                <label style="font-size:12px; font-weight:bold; color:#555;">作業カテゴリ（対応可能な作業）</label>
                ${buildMachineWorkCategoryEditorHtml('add_mac_category_rows', '', '作業名 (例:草刈)')}
                <label style="font-size:12px; font-weight:bold; color:#555;">定位置（看板を選択）*</label>
                <div id="add_mac_sign_wrap">${buildAdminMachineSignFieldHtml_('add_mac_sign', '', '')}</div>
                ${buildAdminMachinePhotoFieldsHtml_('add')}
                <button id="btnAddAdminMachine" onclick="execMaster('machine', 'add')" ${window._adminMachineAdding ? 'disabled' : ''} style="background:${window._adminMachineAdding ? '#9e9e9e' : '#4CAF50'}; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; margin-top:5px; cursor:${window._adminMachineAdding ? 'wait' : 'pointer'};">${window._adminMachineAdding ? '⏳ 追加中です...' : '農機を追加する'}</button>
                <div id="add_mac_status_msg" style="display:${window._adminMachineAdding ? 'block' : 'none'}; font-size:12px; font-weight:bold; color:#1565c0; background:#e3f2fd; border:1px solid #90caf9; border-radius:4px; padding:6px 10px; text-align:center;">⏳ 農機を追加中です...（サーバーへ保存しています）</div>
            </div>`;
        }

        // 農薬・肥料は新規パネルと検索パネルを兄弟にして、タブ切替で閉じている
        if (type !== 'pesticide' && type !== 'fertilizer') formHtml += `</div></div>`;
    }

    // データ一覧テーブルの生成
    const catalogMasterType = (type === 'fertilizer' || type === 'pesticide') ? type : '';
    let listHtml = `
      <div${catalogMasterType ? ` id="${catalogMasterType}Panel_registered"` : ''} class="master-list-panel" style="background:#fff; padding:12px; border-radius:8px; border:1px solid #ddd; flex:1; min-height:0; ${catalogMasterType ? 'display:none;' : 'display:flex;'} flex-direction:column; box-sizing:border-box;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px; padding-bottom:8px; border-bottom:2px solid #e0e0e0; flex-shrink:0;">
          <div style="font-weight:bold; font-size:15px; color:#333;">登録済みデータ一覧 (${list.length}件)</div>
          <input type="text" id="masterSearchFilter" oninput="filterMasterListTable(this.value)" placeholder="🔍 一覧から検索..." style="padding:6px 10px; border:1px solid #ccc; border-radius:6px; font-size:13px; width:min(180px, 100%); box-sizing:border-box;">
        </div>
        ${type === 'inspection' ? (() => {
            const tf = window._adminInspTypeFilter || 'all';
            const kf = window._adminInspKindFilter || 'all';
            const allList = info.list || [];
            const kindBaseList = allList.filter(x => window.matchAdminInspectionItemKind_(x, kf));
            const macCount = allList.filter(x => window.matchAdminInspectionItemKind_(x, 'machine')).length;
            const vehCount = allList.filter(x => window.matchAdminInspectionItemKind_(x, 'vehicle')).length;
            const preCount = kindBaseList.filter(x => window.normalizeAdminInspectionType_(x.inspectionType) === '始動前点検').length;
            const perCount = kindBaseList.filter(x => window.normalizeAdminInspectionType_(x.inspectionType) === '定期点検').length;
            const fuelCount = kindBaseList.filter(x => window.normalizeAdminInspectionType_(x.inspectionType) === '給油時点検').length;
            const mkKindBtn = (val, label, activeBg) => {
                const on = kf === val;
                return `<button type="button" onclick="setAdminInspectionKindFilter_('${val}')" style="padding:5px 10px; border-radius:16px; border:1px solid ${on ? activeBg : '#ccc'}; background:${on ? activeBg : '#fff'}; color:${on ? '#fff' : '#444'}; font-size:12px; font-weight:bold; cursor:pointer;">${label}</button>`;
            };
            const mkBtn = (val, label, activeBg) => {
                const on = tf === val;
                return `<button type="button" onclick="setAdminInspectionTypeFilter_('${val}')" style="padding:5px 10px; border-radius:16px; border:1px solid ${on ? activeBg : '#ccc'}; background:${on ? activeBg : '#fff'}; color:${on ? '#fff' : '#444'}; font-size:12px; font-weight:bold; cursor:pointer;">${label}</button>`;
            };
            return `<div style="display:flex; flex-direction:column; gap:6px; margin-bottom:8px; flex-shrink:0;">
                <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
                    <span style="font-size:11px; font-weight:bold; color:#666;">対象区分:</span>
                    ${mkKindBtn('all', `📋 すべて (${allList.length})`, '#455a64')}
                    ${mkKindBtn('machine', `🚜 農機 (${macCount})`, '#2e7d32')}
                    ${mkKindBtn('vehicle', `🛻 車両 (${vehCount})`, '#1565c0')}
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
                    <span style="font-size:11px; font-weight:bold; color:#666;">点検種別:</span>
                    ${mkBtn('all', `すべて (${kindBaseList.length})`, '#455a64')}
                    ${mkBtn('始動前点検', `🌅 始動前点検 (${preCount})`, '#00897B')}
                    ${mkBtn('定期点検', `🗓️ 定期点検 (${perCount})`, '#FB8C00')}
                    ${mkBtn('給油時点検', `⛽ 給油時点検 (${fuelCount})`, '#E91E63')}
                </div>
            </div>`;
        })() : ''}
        ${type === 'inspection' ? window.buildAdminInspectionCategoryChipsHtml_() : ''}
        <div style="flex:1; min-height:0; overflow-y:auto;">
          <table id="masterListTable" style="width:100%; border-collapse:collapse; font-size:13px;">
            <thead>
              <tr style="background:#f4f6f8; text-align:left; border-bottom:2px solid #e0e0e0; color:#555;">
                ${type === 'inspection' ? '<th style="padding:8px 4px; width:36px; text-align:center;">順序</th>' : ''}
                <th style="padding:8px 10px;">名称 / 詳細</th>
                <th style="padding:8px 10px; ${type === 'inspection' ? 'width:96px;' : 'width:110px;'} text-align:right;">操作</th>
              </tr>
            </thead>
            <tbody>
    `;

    if (list.length === 0) {
        listHtml += `<tr><td colspan="${type === 'inspection' ? 3 : 2}" style="padding:20px; text-align:center; color:#888;">登録されたデータはありません</td></tr>`;
    } else {
        list.forEach((v, idx) => {
            let dispName = (type === 'cropCultSetting') ? (v.cropName || v.name || v) : (type === 'inspection') ? (v.item || v.name || '') : (v.name || v);
            if (type === 'machine' && typeof window.buildAdminMachineDisplayName_ === 'function') {
                dispName = window.buildAdminMachineDisplayName_(
                    v.type,
                    v.machineNumber || v.serialNo,
                    v.model || v.modelType,
                    v.name || v,
                    v.group || v.mainCategory,
                    v.id,
                    v.model2
                ) || dispName;
            }
            const deleteVal = (type === 'cropCultSetting') ? (v.cropName || v.name || v) : (type === 'inspection') ? (v.id || v.item || '') : (v.id || v.name || v);
            let subInfo = "";

            if (type === 'crop') {
                const tagLabel = v.tagAbbreviation
                    ? `<span style="font-size:11px; color:#c2185b; margin-left:6px;">タグ:${v.tagAbbreviation}</span>`
                    : '';
                const icon = (typeof window.getCropIconEmoji_ === 'function')
                    ? window.getCropIconEmoji_(v.name)
                    : (String(v.icon || '').trim() || '🌱');
                const plantBits = [];
                if (Number(v.rows) > 0) plantBits.push(Number(v.rows) + '条');
                if (Number(v.pSpace) > 0) plantBits.push('株間' + Number(v.pSpace) + 'cm');
                if (Number(v.rSpace) > 0) plantBits.push('畝間' + Number(v.rSpace) + 'cm');
                const plantLabel = plantBits.length
                    ? `<span style="font-size:11px; color:#2e7d32; margin-left:6px;">${plantBits.join('・')}</span>`
                    : '';
                subInfo = `<span style="margin-right:4px;">${icon}</span><span style="color:#666;">(${v.density || 0}本/10a)</span>${plantLabel}${tagLabel}`;
            }
            if (type === 'cropCultSetting') subInfo = `<span style="font-size:11px; color:#1565c0; margin-left:6px;">穴数: ${v.sowingHoles != null && v.sowingHoles !== '' ? v.sowingHoles : '-'}</span>`;
            if (type === 'nurseryLocation') {
                const bits = [];
                if (v.polyName) bits.push('圃場:' + v.polyName);
                if (v.direction) bits.push('方向:' + v.direction);
                if (bits.length) subInfo = `<div style="font-size:11px; color:#6a1b9a; margin-top:3px;">${bits.join(' ／ ')}</div>`;
            }
            if (type === 'container') {
                const cropDisp = v.crop || (v.crops && v.crops[0]) || v.cropName || '（品目未設定）';
                const unit = String(v.contentUnit || '').trim();
                const qty = (v.contentQty !== '' && v.contentQty != null) ? v.contentQty : '';
                const contentDisp = (unit || qty !== '') ? `${qty !== '' ? qty : '-'}${unit || ''}` : '未設定';
                subInfo = `<span style="font-size:11px; background:#e8f5e9; color:#2e7d32; padding:2px 6px; border-radius:4px; margin-left:6px;">🌱 ${cropDisp}</span><span style="font-size:11px; background:#fff3e0; color:#e65100; padding:2px 6px; border-radius:4px; margin-left:4px;">中身: ${contentDisp}</span>`;
            }
            if (type === 'location' && typeof v === 'object') {
                const climates = parseLocationClimates(v.climates != null ? v.climates : v.climate);
                const climateLabel = climates.length ? climates.join('・') : '';
                const bits = [v.prefecture, v.city, climateLabel].filter(Boolean);
                const tagLabel = v.tagAbbreviation
                    ? `<span style="font-size:11px; color:#c2185b; margin-left:6px;">タグ:${v.tagAbbreviation}</span>`
                    : '';
                if (bits.length) subInfo = `<span style="font-size:11px; color:#1565c0; margin-left:6px;">${bits.join(' / ')}</span>${tagLabel}`;
                else subInfo = tagLabel;
            }
            if (type === 'costItem') {
                const bits = [];
                if (v.category) bits.push(v.category);
                if (v.spec) bits.push(v.spec);
                bits.push((v.unitPrice != null ? v.unitPrice : '-') + (v.priceUnit ? v.priceUnit : '円'));
                if (bits.length) subInfo = `<div style="font-size:11px; color:#bf360c; margin-top:3px;">${bits.join(' ／ ')}</div>`;
            }
            if (type === 'tool' || type === 'material') subInfo = `<span style="font-size:11px; background:#e0e0e0; padding:2px 6px; border-radius:4px; margin-left:6px;">${v.workCategory || v.workTypes || '汎用'}</span>`;
            if (type === 'material' && v.unit) subInfo += ` <span style="font-size:11px; color:#1a73e8; margin-left:4px;">単位:${v.unit} (容量:${v.size || '-'})</span>`;
            if (type === 'pesticide') {
                const bits = [];
                if (v.cropName) bits.push('🌱 ' + v.cropName);
                if (v.dilution) bits.push('希釈:' + v.dilution);
                if (v.phiDays !== '' && v.phiDays != null) bits.push(v.phiDays + '日前');
                if (v.activeIngredient) bits.push(v.activeIngredient);
                if (v.manufacturer) bits.push(v.manufacturer);
                if (v.volume) bits.push('内容量:' + v.volume);
                if (bits.length) subInfo = `<div style="font-size:11px; color:#2e7d32; margin-top:3px; line-height:1.4;">${bits.join(' ／ ')}</div>`;
            }
            if (type === 'fertilizer') {
                const npk = [v.nitrogen, v.phosphate, v.potash].filter(x => x !== '' && x != null).join('-');
                const bits = [];
                if (v.fertilizerType) bits.push(v.fertilizerType);
                if (npk) bits.push('N-P-K ' + npk);
                if (v.manufacturer) bits.push(v.manufacturer);
                if (v.volume) bits.push(v.volume);
                if (bits.length) subInfo = `<div style="font-size:11px; color:#558b2f; margin-top:3px; line-height:1.4;">${bits.join(' ／ ')}</div>`;
            }
            if (type === 'work') {
                const cropsDisp = (v.crops && v.crops.length) ? v.crops.join(', ') : (v.cropName || '共通');
                const aliasStr = String(v.aliasNames || (Array.isArray(v.aliases) ? v.aliases.join(', ') : '')).trim();
                const aliasBadge = aliasStr ? `<span style="font-size:11px; background:#fff3e0; color:#e65100; padding:2px 6px; border-radius:4px; margin-left:4px; font-weight:bold;">🏷️ 別名: ${aliasStr}</span>` : '';
                subInfo = `<span style="font-size:11px; background:#d0e4f5; color:#0b5394; padding:2px 6px; border-radius:4px; margin-left:6px;">${v.category || '圃場作業'}</span> <span style="font-size:11px; background:#e8f5e9; color:#2e7d32; padding:2px 6px; border-radius:4px; margin-left:4px;">🌱 ${cropsDisp}</span>${aliasBadge}`;
                if (window.PassionMapWeatherGear && window.PassionMapWeatherGear.renderWorkMasterGearBadgesHtml) {
                    subInfo += window.PassionMapWeatherGear.renderWorkMasterGearBadgesHtml(v);
                }
                if (v.cropDetails && Object.keys(v.cropDetails).length > 0) {
                    let detailsPreview = Object.keys(v.cropDetails).map(cKey => {
                        const label = cKey === '__common__' ? '共通' : cKey;
                        return `<span style="font-size:10px; color:#555;">[${label}: ${v.cropDetails[cKey] || 'なし'}]</span>`;
                    }).join(' ');
                    subInfo += `<div style="font-size:11px; color:#666; margin-top:2px;">詳細: ${detailsPreview}</div>`;
                } else if (v.detailWorks) {
                    subInfo += `<div style="font-size:11px; color:#666; margin-top:2px;">詳細: ${v.detailWorks}</div>`;
                }
            }
            if (type === 'machine') {
                const bits = [];
                const sameCount = (typeof window.findAdminMachinesMatchingTrio_ === 'function')
                    ? window.findAdminMachinesMatchingTrio_(v.group || v.mainCategory, v.type, v.model || v.modelType, null, v.model2).length
                    : 0;
                if (v.machineNumber && sameCount > 1) {
                    const numLabel = (window.MachineTaxonomy && typeof MachineTaxonomy.formatMachineNumberLabel === 'function')
                        ? MachineTaxonomy.formatMachineNumberLabel(v.machineNumber)
                        : String(v.machineNumber);
                    bits.push(numLabel);
                }
                if (v.type) bits.push(v.type);
                if (v.group) bits.push(v.group);
                if (v.workCategory) bits.push(v.workCategory);
                if (v.signName || v.currentLocName) bits.push(`📍${v.signName || v.currentLocName}`);
                const thumbUrl = (typeof window.adminMachinePhotoUrl === 'function') ? window.adminMachinePhotoUrl(v.photo || '') : (v.photo || '');
                const thumb2Url = (typeof window.adminMachinePhotoUrl === 'function') ? window.adminMachinePhotoUrl(v.photo2 || '') : (v.photo2 || '');
                const thumb = thumbUrl
                    ? `<img src="${String(thumbUrl).replace(/"/g, '&quot;')}" alt="写真1" title="写真1" style="width:36px; height:36px; object-fit:cover; border-radius:6px; border:1px solid #cfd8dc; vertical-align:middle; margin-right:4px;">`
                    : '';
                const thumb2 = thumb2Url
                    ? `<img src="${String(thumb2Url).replace(/"/g, '&quot;')}" alt="写真2" title="写真2（型式・銘板）" style="width:36px; height:36px; object-fit:cover; border-radius:6px; border:1px solid #FFB74D; vertical-align:middle; margin-right:8px;">`
                    : '';
                const compatHtml = (window.MachineTaxonomy && typeof MachineTaxonomy.buildCompatibilityBadgeHtml === 'function')
                    ? MachineTaxonomy.buildCompatibilityBadgeHtml(v, window.pdlMachines || [], { compact: true })
                    : '';
                if (bits.length || compatHtml) subInfo = `${thumb}${thumb2}${bits.length ? `<div style="font-size:11px; color:#1565c0; margin-top:2px;">${bits.join(' / ')}</div>` : ''}${compatHtml}`;
                else if (thumb || thumb2) subInfo = `${thumb}${thumb2}`;
            }

            let actionBtns = '';
            const safeV = encodeURIComponent(JSON.stringify(v)).replace(/'/g, '%27');
            if (type === 'work') {
                actionBtns = `<button onclick="openEditWorkMaster('${safeV}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'crop') {
                actionBtns = `<button onclick="openEditCropMaster('${safeV}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'container') {
                const delPayload = encodeURIComponent(JSON.stringify({ name: v.name || dispName, crop: v.crop || (v.crops && v.crops[0]) || '' }));
                actionBtns = `<button onclick="openEditContainerMaster('${safeV}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${delPayload}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'workCategory') {
                const safeName = encodeURIComponent(String(dispName));
                actionBtns = `<button onclick="openEditWorkCategoryMaster('${safeName}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'contentUnit') {
                const safeName = encodeURIComponent(String(dispName));
                actionBtns = `<button onclick="openEditContentUnitMaster('${safeName}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'location' && typeof v === 'object') {
                actionBtns = `<button onclick="openEditLocationMaster('${safeV}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'machineGroup') {
                const safeName = encodeURIComponent(String(dispName));
                actionBtns = `<button onclick="openEditMachineGroupMaster('${safeName}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'machineType') {
                const safeName = encodeURIComponent(String(dispName));
                actionBtns = `<button onclick="openEditMachineTypeMaster('${safeName}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'machine') {
                actionBtns = `<button onclick="openEditMachineMaster('${safeV}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'tool') {
                actionBtns = `<button onclick="openEditToolMaster('${safeV}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'pesticide') {
                actionBtns = `<button onclick="openEditPesticideMaster('${safeV}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'fertilizer') {
                actionBtns = `<button onclick="openEditFertilizerMaster('${safeV}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else if (type === 'inspection') {
                const rawTarget = v.machineType || v.target || '';
                const rawCat = v.inspectionCategory || v.category || '';
                const inspType = window.normalizeAdminInspectionType_(v.inspectionType);
                const alertText = inspType === '定期点検' ? window.formatAdminInspectionAlertSummary_(v) : '';
                const typeBadge = inspType === '定期点検'
                    ? `<span style="font-size:11px; background:#fff3e0; color:#e65100; border:1px solid #ffcc80; padding:2px 6px; border-radius:4px; white-space:nowrap; display:inline-flex; align-items:center;">🗓️ 定期点検</span>`
                    : (inspType === '給油時点検'
                        ? `<span style="font-size:11px; background:#fce4ec; color:#c2185b; border:1px solid #f48fb1; padding:2px 6px; border-radius:4px; white-space:nowrap; display:inline-flex; align-items:center;">⛽ 給油時点検</span>`
                        : `<span style="font-size:11px; background:#e0f2f1; color:#00695c; padding:2px 6px; border-radius:4px; white-space:nowrap; display:inline-flex; align-items:center;">🌅 始動前</span>`);
                const alertBadge = alertText
                    ? `<span style="font-size:11px; background:#ffebee; color:#c62828; border:1px solid #ffcdd2; padding:2px 6px; border-radius:4px; white-space:nowrap; display:inline-flex; align-items:center;">🔔 ${alertText}</span>`
                    : '';
                const targets = window.parseAdminInspectionTargets_(rawTarget);
                const targetBadges = targets.map(t => {
                    const tKind = window.getAdminInspectionTargetKind_(t);
                    const isVeh = tKind === 'vehicle';
                    const icon = isVeh ? '🛻' : (tKind === 'machine' ? '🚜' : '🌐');
                    const bg = isVeh ? '#e3f2fd' : '#e0f2f1';
                    const fg = isVeh ? '#1565c0' : '#00695c';
                    return `<span style="font-size:11px; background:${bg}; color:${fg}; padding:2px 6px; border-radius:4px; white-space:nowrap; display:inline-flex; align-items:center;">${icon} ${t}</span>`;
                }).join('');
                const catBadge = rawCat
                    ? `<span style="font-size:11px; background:#ede7f6; color:#4527a0; padding:2px 6px; border-radius:4px; white-space:nowrap; display:inline-flex; align-items:center;">📁 ${rawCat}</span>`
                    : '';
                subInfo = `<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:6px;">${typeBadge}${alertBadge}${targetBadges}${catBadge}</div>`;
                if (v.note) subInfo += `<div style="font-size:12px; color:#555; font-weight:normal; margin-top:5px; line-height:1.4; word-break:break-word;">基準: ${v.note}</div>`;
                actionBtns = `<div style="display:inline-flex; gap:4px; flex-shrink:0;"><button onclick="openEditInspectionMaster('${safeV}')" style="background:#e0f2f1; color:#00695c; border:1px solid #80cbc4; border-radius:4px; padding:4px 7px; font-weight:bold; font-size:11px; white-space:nowrap; cursor:pointer;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 7px; font-weight:bold; font-size:11px; white-space:nowrap; cursor:pointer;">× 削除</button></div>`;
            } else if (type === 'costItem') {
                actionBtns = `<button onclick="openEditCostItemMaster('${safeV}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">✏️ 編集</button><button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            } else {
                actionBtns = `<button onclick="execMaster('${type}', 'delete', '${deleteVal}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-weight:bold; font-size:12px; cursor:pointer;">× 削除</button>`;
            }

            if (type === 'inspection') {
                const rowId = String(v.id || '').replace(/"/g, '&quot;');
                listHtml += `<tr class="insp-sortable-row" data-insp-id="${rowId}" draggable="true" style="border-bottom:1px solid #eee; transition:background 0.15s;">
                <td class="insp-drag-handle" style="padding:10px 4px; vertical-align:top; text-align:center; cursor:grab; user-select:none; touch-action:none; color:#78909c; width:36px;" title="ドラッグまたは長押しで並び替え">
                  <div style="font-size:15px; line-height:1;">⠿</div>
                  <div class="insp-order-num" style="font-size:10px; font-weight:bold; color:#90a4ae; margin-top:2px;">${idx + 1}</div>
                </td>
                <td colspan="2" style="padding:10px 6px 10px 4px; vertical-align:top;">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                    <div style="font-weight:bold; color:#333; font-size:14px; line-height:1.35; word-break:break-word; flex:1; min-width:0;">${dispName}</div>
                    ${actionBtns}
                  </div>
                  ${subInfo}
                </td>
            </tr>`;
            } else {
                listHtml += `<tr style="border-bottom:1px solid #eee;">
                <td style="padding:10px; vertical-align:middle;">
                  <div style="font-weight:bold; color:#333; font-size:14px;">${dispName} ${subInfo}</div>
                </td>
                <td style="padding:10px; vertical-align:middle; text-align:right;">
                  ${actionBtns}
                </td>
            </tr>`;
            }
        });
    }

    listHtml += `</tbody></table></div></div>`;

    const catalogTabbedLayout = !!catalogMasterType && !customEditHtml;
    const containerHtml = catalogTabbedLayout
        ? `<div style="height:100%; display:flex; flex-direction:column; min-height:0;">
          <div style="display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; margin-bottom:14px; flex-shrink:0;">
            <button type="button" id="${catalogMasterType}Tab_new" onclick="switchCatalogMasterTab('${catalogMasterType}','new')" style="border:1px solid #aed581; border-radius:8px; padding:11px 6px; background:#f1f8e9; color:#33691e; font-weight:bold; cursor:pointer;">➕ 新規登録</button>
            <button type="button" id="${catalogMasterType}Tab_search" onclick="switchCatalogMasterTab('${catalogMasterType}','search')" style="border:1px solid #aed581; border-radius:8px; padding:11px 6px; background:#f1f8e9; color:#33691e; font-weight:bold; cursor:pointer;">🔍 カタログ検索</button>
            <button type="button" id="${catalogMasterType}Tab_registered" onclick="switchCatalogMasterTab('${catalogMasterType}','registered')" style="border:1px solid #aed581; border-radius:8px; padding:11px 6px; background:#f1f8e9; color:#33691e; font-weight:bold; cursor:pointer;">📋 登録済み (${list.length})</button>
          </div>
          <div style="flex:1; min-height:0; overflow-y:auto;">
            ${formHtml}
            ${listHtml}
          </div>
        </div>`
        : `<div style="display:flex; gap:16px; min-height:100%; height:100%; align-items:stretch; flex-wrap:wrap; box-sizing:border-box;">
          <div style="flex:1; min-width:min(320px, 100%); max-width:420px; display:flex; flex-direction:column; min-height:0;">
            ${formHtml}
          </div>
          <div style="flex:1.5; min-width:min(320px, 100%); display:flex; flex-direction:column; min-height:0;">
            ${listHtml}
          </div>
      </div>`;

    const _outEl = (typeof window.getMasterSectionsTargetEl_ === 'function')
        ? window.getMasterSectionsTargetEl_()
        : document.getElementById('masterSections');
    if (_outEl) _outEl.innerHTML = containerHtml;
    if (type === 'inspection' && typeof window.initAdminInspectionSortHandlers_ === 'function') {
        window.initAdminInspectionSortHandlers_();
    }
    if (type === 'machine' && !customEditHtml) {
        if (typeof window.autoFillAdminMachineNumber_ === 'function') window.autoFillAdminMachineNumber_(true);
        if (typeof window.refreshAdminMachineLinkPicker_ === 'function') window.refreshAdminMachineLinkPicker_('add', []);
    }
    if (type === 'fertilizer' && !customEditHtml) {
        switchFertilizerMasterTab(window._fertilizerMasterActiveTab || 'registered');
        refreshFertilizerCatalogStats();
        window.syncCatalogUploadButtons_();
        const j = window._catalogJobs.fertilizer;
        const statusEl = document.getElementById('fertCatalogUploadStatus');
        if (statusEl && j && j.text) statusEl.textContent = j.text;
    }
    if (type === 'pesticide' && !customEditHtml) {
        switchPesticideMasterTab(window._pesticideMasterActiveTab || 'registered');
        refreshPesticideCatalogStats();
        window.syncCatalogUploadButtons_();
        const j = window._catalogJobs.pesticide;
        const statusEl = document.getElementById('pestCatalogUploadStatus');
        if (statusEl && j && j.text) statusEl.textContent = j.text;
    }
};

window.isAdminMasterFormBusy_ = () => {
    const outEl = (typeof window.getMasterSectionsTargetEl_ === 'function')
        ? window.getMasterSectionsTargetEl_()
        : document.getElementById('masterSections');
    if (!outEl) return false;
    // 編集フォームが開いているか、入力欄にフォーカス・入力中の値がある場合は自動再描画しない
    if (outEl.querySelector('[id^="edit_"]')) return true;
    const active = document.activeElement;
    if (active && outEl.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return true;
    const inputs = outEl.querySelectorAll('input[type="text"], input[type="number"], input[type="email"], input[type="password"], textarea');
    for (const inp of inputs) {
        if (inp.id === 'masterSearchFilter' || inp.id === 'memberMasterSearch') continue;
        if (String(inp.value || '').trim() !== '') return true;
    }
    return false;
};

window.filterMasterListTable = (keyword) => {
    const kw = (keyword || '').toLowerCase().trim();
    const rows = document.querySelectorAll('#masterListTable tbody tr');
    rows.forEach(tr => {
        const text = tr.textContent.toLowerCase();
        tr.style.display = text.includes(kw) ? '' : 'none';
    });
};

window.renderMasterSection = () => {
    if (window._equipmentManageActive) {
        const tab = window._equipmentManageTab || 'machine';
        if (tab === 'vehicle') {
            if (typeof window.renderEquipmentVehiclePanel_ === 'function') window.renderEquipmentVehiclePanel_();
            return;
        }
        const type = (currentActiveMasterType === 'machine' || currentActiveMasterType === 'tool' || currentActiveMasterType === 'inspection')
            ? currentActiveMasterType
            : (tab === 'tool' || tab === 'inspection' ? tab : 'machine');
        openMasterDetail(type);
        return;
    }
    if (currentActiveMasterType === 'member' && document.getElementById('memberMasterRoot')) {
        if (typeof window.isAdminMasterFormBusy_ === 'function' && window.isAdminMasterFormBusy_()) {
            if (typeof window.refreshMemberMasterNonDestructive_ === 'function') {
                window.refreshMemberMasterNonDestructive_();
            }
            return;
        }
    }
    if (currentActiveMasterType) {
        openMasterDetail(currentActiveMasterType);
    } else {
        renderMasterMenu();
    }
};

window.openEditLocationMaster = (encodedStr) => {
    const v = JSON.parse(decodeURIComponent(encodedStr));
    const safeName = (v.name || "").replace(/"/g, '&quot;');
    const safeTagAbbreviation = (v.tagAbbreviation || "").replace(/"/g, '&quot;');
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#2196F3; font-size:15px; border-bottom:2px solid #2196F3; padding-bottom:5px;">✏️ 拠点マスタの編集</h4>
            <input type="hidden" id="edit_location_original_name" value="${safeName}">
            <label class="form-label">拠点名</label>
            <input type="text" id="edit_location_name" class="form-input" value="${safeName}">
            <label class="form-label">タグ略称</label>
            <input type="text" id="edit_location_tag_abbreviation" class="form-input" maxlength="10" value="${safeTagAbbreviation}" placeholder="例: 徳阿">
            <div style="font-size:11px; color:#777; margin-top:-8px; margin-bottom:10px;">栽培タグに使用します（例: 徳阿-キャ本1）。空欄時は拠点名を使用します。</div>
            <label class="form-label">県</label>
            <select id="edit_location_pref" class="form-input" onchange="onLocationPrefChange(this)">${buildPrefectureOptionsHtml(v.prefecture || '')}</select>
            <label class="form-label">市・町・村</label>
            <select id="edit_location_city" class="form-input" onchange="onLocationCityChange(this)">
              <option value="">読込中...</option>
            </select>
            <input type="text" id="edit_location_city_custom" class="form-input" style="display:none; margin-top:6px;" placeholder="市・町・村を手入力" value="">
            <label class="form-label">産地（複数可）</label>
            ${buildClimateCheckboxesHtml('edit', v.climates != null ? v.climates : (v.climate || ''))}
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('location', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('location')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('location', editHtml);
    ensureJpCitiesLoaded().then(() => {
        populateLocationCitySelect('edit', v.prefecture || '', v.city || '');
    });
};

window.openEditMachineGroupMaster = (encodedName) => {
    const name = decodeURIComponent(encodedName || '');
    const safeName = String(name).replace(/"/g, '&quot;');
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#FF9800; font-size:15px; border-bottom:2px solid #FF9800; padding-bottom:5px;">✏️ 機械グループの編集</h4>
            <input type="hidden" id="edit_machineGroup_original_name" value="${safeName}">
            <label class="form-label">グループ名</label>
            <input type="text" id="edit_machineGroup_name" class="form-input" value="${safeName}">
            <div style="font-size:11px; color:#666; margin-top:6px;">※名前を変更すると、農機マスタ側の同じグループもまとめて更新されます。</div>
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('machineGroup', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('machineGroup')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('machineGroup', editHtml);
};

window.openEditMachineTypeMaster = (encodedName) => {
    const name = decodeURIComponent(encodedName || '');
    const safeName = String(name).replace(/"/g, '&quot;');
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#FF9800; font-size:15px; border-bottom:2px solid #FF9800; padding-bottom:5px;">✏️ 機械カテゴリの編集</h4>
            <input type="hidden" id="edit_machineType_original_name" value="${safeName}">
            <label class="form-label">機械カテゴリ名</label>
            <input type="text" id="edit_machineType_name" class="form-input" value="${safeName}">
            <div style="font-size:11px; color:#666; margin-top:6px;">※名前を変更すると、農機マスタ側の同じ機械カテゴリもまとめて更新されます。</div>
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('machineType', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('machineType')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('machineType', editHtml);
};

window.buildContentUnitOptionsHtml = (selected) => {
    const units = Array.isArray(pdlContentUnits) ? pdlContentUnits.slice() : [];
    const sel = String(selected || '').trim();
    if (sel && !units.includes(sel)) units.unshift(sel);
    let html = '<option value="">選択してください</option>';
    units.forEach(u => {
        const s = String(u || '').trim();
        if (!s) return;
        html += `<option value="${s.replace(/"/g, '&quot;')}"${s === sel ? ' selected' : ''}>${s.replace(/</g, '&lt;')}</option>`;
    });
    return html;
};

window.openEditWorkCategoryMaster = (encodedName) => {
    const name = decodeURIComponent(encodedName || '');
    const safeName = String(name).replace(/"/g, '&quot;');
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#1976D2; font-size:15px; border-bottom:2px solid #1976D2; padding-bottom:5px;">✏️ 作業カテゴリの編集</h4>
            <input type="hidden" id="edit_workCategory_original_name" value="${safeName}">
            <label class="form-label">カテゴリ名</label>
            <input type="text" id="edit_workCategory_name" class="form-input" value="${safeName}">
            <div style="font-size:11px; color:#666; margin-top:6px;">※名前を変更すると、作業マスタ側の同じカテゴリもまとめて更新されます。</div>
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('workCategory', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('workCategory')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('workCategory', editHtml);
};

window.openEditContentUnitMaster = (encodedName) => {
    const name = decodeURIComponent(encodedName || '');
    const safeName = String(name).replace(/"/g, '&quot;');
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#1976D2; font-size:15px; border-bottom:2px solid #1976D2; padding-bottom:5px;">✏️ 内容単位の編集</h4>
            <input type="hidden" id="edit_contentUnit_original_name" value="${safeName}">
            <label class="form-label">内容単位名</label>
            <input type="text" id="edit_contentUnit_name" class="form-input" value="${safeName}">
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('contentUnit', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('contentUnit')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('contentUnit', editHtml);
};

window.openEditCropMaster = (encoded) => {
    const v = JSON.parse(decodeURIComponent(encoded || '%7B%7D'));
    const name = String(v.name || '').replace(/"/g, '&quot;');
    const safeTagAbbreviation = String(v.tagAbbreviation || '').replace(/"/g, '&quot;');
    const curIcon = String(v.icon || '').trim()
        || ((typeof window.getCropIconEmoji_ === 'function') ? window.getCropIconEmoji_(v.name) : '🌱')
        || '🌱';
    const iconPicker = (typeof window.buildCropIconPickerHtml_ === 'function')
        ? window.buildCropIconPickerHtml_('edit_crop_icon', curIcon)
        : `<input type="hidden" id="edit_crop_icon" value="${String(curIcon).replace(/"/g, '&quot;')}">`;
    const plantingHtml = (typeof window.buildCropPlantingFieldsHtml_ === 'function')
        ? window.buildCropPlantingFieldsHtml_('edit', {
            rows: v.rows,
            pSpace: v.pSpace,
            rSpace: v.rSpace,
            density: v.density,
            yieldPerPlant: v.yieldPerPlant,
            itemsPerPack: v.itemsPerPack
        })
        : `<label class="form-label">標準栽植密度（本/10a）</label><input type="number" id="edit_crop_density" class="form-input" value="${v.density != null ? v.density : 0}">`;
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#2e7d32; font-size:15px; border-bottom:2px solid #4CAF50; padding-bottom:5px;">✏️ 作物マスタの編集</h4>
            <input type="hidden" id="edit_crop_original_name" value="${name}">
            <label class="form-label">作物名</label>
            <input type="text" id="edit_crop_name" class="form-input" value="${name}" oninput="if(window.refreshCropIconSuggestions_) window.refreshCropIconSuggestions_('edit_crop_icon', this.value)">
            <label class="form-label">アイコン</label>
            ${iconPicker}
            <label class="form-label">タグ略称</label>
            <input type="text" id="edit_crop_tag_abbreviation" class="form-input" maxlength="10" value="${safeTagAbbreviation}" placeholder="例: キャ">
            <div style="font-size:11px; color:#777; margin-top:-8px; margin-bottom:10px;">栽培タグに使用します（例: 徳阿-キャ本1）。空欄時は作物名を使用します。本作→本／試作→試 が続きます。</div>
            ${plantingHtml}
            <div style="font-size:11px; color:#666; margin-top:6px;">※名前を変更すると、作業マスタ側の同じ作物名もまとめて更新されます。</div>
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('crop', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('crop')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('crop', editHtml);
    setTimeout(() => {
        const iconEl = document.getElementById('edit_crop_icon');
        if (iconEl) iconEl.setAttribute('data-manual', '1');
        if (typeof window.refreshCropIconSuggestions_ === 'function') {
            window.refreshCropIconSuggestions_('edit_crop_icon', document.getElementById('edit_crop_name')?.value || '');
        }
        if (typeof window.refreshCropPlantingDensityUi_ === 'function') {
            window.refreshCropPlantingDensityUi_('edit');
        }
    }, 0);
};

window.openEditInspectionMaster = (encodedStr) => {
    const v = JSON.parse(decodeURIComponent(encodedStr));
    const safeId = String(v.id || "").replace(/"/g, '&quot;');
    const rawTarget = v.machineType || v.target || "";
    const rawCategory = v.inspectionCategory || v.category || "";
    const safeTarget = String(rawTarget).replace(/"/g, '&quot;');
    const safeCategory = String(rawCategory).replace(/"/g, '&quot;');
    const safeItem = String(v.item || "").replace(/"/g, '&quot;');
    const safeNote = String(v.note || "").replace(/"/g, '&quot;');
    const safeSortOrder = Number(v.sortOrder) || 0;
    const inspType = window.normalizeAdminInspectionType_(v.inspectionType);
    const alertMonths = v.alertMonths || '';
    const alertHourMeter = v.alertHourMeter || '';
    const alertDistance = v.alertDistance || '';
    const editKind = window.inferAdminInspectionKindFromTargets_(rawTarget);
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#00897b; font-size:15px; border-bottom:2px solid #00897b; padding-bottom:5px;">✏️ 点検項目の編集</h4>
            <input type="hidden" id="edit_insp_id" value="${safeId}">
            <input type="hidden" id="edit_insp_sortOrder" value="${safeSortOrder}">
            <div style="display:flex; flex-direction:column; gap:8px;">
                <label style="font-size:12px; font-weight:bold; color:#555;">点検種別 <span style="color:#d32f2f;">*</span></label>
                ${window.buildAdminInspectionTypeButtonsHtml_('edit', inspType)}
                <label style="font-size:12px; font-weight:bold; color:#555;">点検カテゴリ <span style="color:#d32f2f;">*</span></label>
                <div style="display:flex; gap:6px; align-items:center;">
                    <select id="edit_insp_category" class="form-input" style="margin-bottom:0; padding:8px; flex:1; background:#fff;">${window.buildAdminInspectionCategoryOptionsHtml_(rawCategory, rawTarget, editKind)}</select>
                    <button type="button" onclick="addAdminInspectionCategoryPrompt_('edit')" style="background:#fff; border:1px solid #ccc; border-radius:6px; padding:7px 10px; cursor:pointer; font-size:14px; flex-shrink:0;" title="カテゴリを追加">➕</button>
                    <button type="button" onclick="renameAdminInspectionCategoryPrompt_('edit')" style="background:#fff; border:1px solid #ccc; border-radius:6px; padding:7px 10px; cursor:pointer; font-size:14px; flex-shrink:0;" title="選択中のカテゴリ名を変更">✏️</button>
                    <button type="button" onclick="removeAdminInspectionCategoryPrompt_('edit')" style="background:#fff5f5; border:1px solid #ef9a9a; border-radius:6px; padding:7px 10px; cursor:pointer; font-size:14px; flex-shrink:0;" title="選択中のカテゴリを削除（登録済みデータがない場合のみ）">➖</button>
                </div>
                <label style="font-size:12px; font-weight:bold; color:#555;">点検項目 <span style="color:#d32f2f;">*</span></label>
                <input type="text" id="edit_insp_item" class="form-input" style="margin-bottom:0; padding:8px;" value="${safeItem}">
                <div style="font-size:11px; color:#00695c; background:#e0f2f1; padding:6px 8px; border-radius:4px; line-height:1.4;">💡 表示順は右側の一覧をドラッグ（スマホは長押し）して入れ替えられます。</div>
                <label style="font-size:12px; font-weight:bold; color:#555;">点検基準・備考</label>
                <input type="text" id="edit_insp_note" class="form-input" style="margin-bottom:0; padding:8px;" value="${safeNote}">
                ${window.buildAdminInspectionAlertBoxHtml_('edit', inspType, alertMonths, alertHourMeter, alertDistance)}
                <label style="font-size:12px; font-weight:bold; color:#555;">対象（農機 / 車両・複数選択可） <span style="color:#d32f2f;">*</span></label>
                ${window.buildAdminInspectionTargetMultiSelectHtml_('edit', rawTarget, editKind)}
            </div>
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('inspection', 'edit')" style="flex:1; background:#00897b; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('inspection')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('inspection', editHtml);
};

window.openEditPesticideMaster = (encoded) => {
    const v = JSON.parse(decodeURIComponent(encoded || '%7B%7D'));
    const esc = (s) => String(s == null ? '' : s).replace(/"/g, '&quot;');
    const cropOpts = (pdlCrops || []).map(c => `<option value="${esc(c.name)}"></option>`).join('');
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#2e7d32; font-size:15px; border-bottom:2px solid #4CAF50; padding-bottom:5px;">✏️ 農薬マスタの編集</h4>
            <input type="hidden" id="edit_pest_id" value="${esc(v.id)}">
            <label class="form-label">農薬名 *</label>
            <input type="text" id="edit_pest_name" class="form-input" value="${esc(v.name)}">
            <label class="form-label">有効成分</label>
            <input type="text" id="edit_pest_ingredient" class="form-input" value="${esc(v.activeIngredient)}">
            <label class="form-label">内容量</label>
            <input type="text" id="edit_pest_volume" class="form-input" value="${esc(v.volume)}">
            <label class="form-label">製造メーカー</label>
            <input type="text" id="edit_pest_maker" class="form-input" value="${esc(v.manufacturer)}">
            <label class="form-label">作物名</label>
            <input type="text" id="edit_pest_crop" list="edit_pest_crop_list" class="form-input" value="${esc(v.cropName)}">
            <datalist id="edit_pest_crop_list">${cropOpts}</datalist>
            <label class="form-label">希釈倍率</label>
            <input type="text" id="edit_pest_dilution" class="form-input" value="${esc(v.dilution)}">
            <label class="form-label">散布後日数（日）</label>
            <input type="number" id="edit_pest_phi" class="form-input" value="${esc(v.phiDays)}" min="0">
            <label class="form-label">使用時期原文</label>
            <input type="text" id="edit_pest_timing" class="form-input" value="${esc(v.useTimingText)}">
            <label class="form-label">登録番号</label>
            <input type="text" id="edit_pest_reg" class="form-input" value="${esc(v.regNumber)}">
            <label class="form-label">備考</label>
            <input type="text" id="edit_pest_note" class="form-input" value="${esc(v.note)}">
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('pesticide', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('pesticide')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('pesticide', editHtml);
};

window.openEditFertilizerMaster = (encoded) => {
    const v = JSON.parse(decodeURIComponent(encoded || '%7B%7D'));
    const esc = (s) => String(s == null ? '' : s).replace(/"/g, '&quot;');
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#558b2f; font-size:15px; border-bottom:2px solid #8BC34A; padding-bottom:5px;">✏️ 肥料マスタの編集</h4>
            <input type="hidden" id="edit_fert_id" value="${esc(v.id)}">
            <label class="form-label">肥料名 *</label>
            <input type="text" id="edit_fert_name" class="form-input" value="${esc(v.name)}">
            <label class="form-label">肥料種類</label>
            <input type="text" id="edit_fert_type" class="form-input" value="${esc(v.fertilizerType)}">
            <div style="display:flex; gap:6px;">
              <div style="flex:1;"><label class="form-label">窒素(N)</label><input type="text" id="edit_fert_n" class="form-input" value="${esc(v.nitrogen)}"></div>
              <div style="flex:1;"><label class="form-label">りん酸(P)</label><input type="text" id="edit_fert_p" class="form-input" value="${esc(v.phosphate)}"></div>
              <div style="flex:1;"><label class="form-label">加里(K)</label><input type="text" id="edit_fert_k" class="form-input" value="${esc(v.potash)}"></div>
            </div>
            <label class="form-label">保証成分（その他）</label>
            <input type="text" id="edit_fert_components" class="form-input" value="${esc(v.components)}">
            <label class="form-label">内容量 / 単位</label>
            <div style="display:flex; gap:6px;">
              <input type="text" id="edit_fert_volume_amount" class="form-input" style="flex:2;" inputmode="decimal" value="${esc(v.volumeAmount != null ? v.volumeAmount : v.volume)}" placeholder="例: 20">
              <input type="text" id="edit_fert_volume_unit" list="edit_fert_volume_unit_options" class="form-input" style="flex:1;" value="${esc(v.volumeUnit)}" placeholder="kg">
              <datalist id="edit_fert_volume_unit_options"><option value="kg"><option value="g"><option value="L"><option value="mL"><option value="袋"><option value="本"></datalist>
            </div>
            <label class="form-label">製造メーカー</label>
            <input type="text" id="edit_fert_maker" class="form-input" value="${esc(v.manufacturer)}">
            <label class="form-label">登録番号</label>
            <input type="text" id="edit_fert_reg" class="form-input" value="${esc(v.regNumber)}">
            <label class="form-label">備考</label>
            <input type="text" id="edit_fert_note" class="form-input" value="${esc(v.note)}">
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('fertilizer', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('fertilizer')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('fertilizer', editHtml);
};

// ===== FAMIC 農薬CSV取込 =====
window._famicPreviewRows = [];

window.parseCsvTextFlexible_ = function (text) {
    const raw = String(text || '').replace(/^\uFEFF/, '');
    const lines = raw.split(/\r\n|\n|\r/).filter(l => l.length);
    if (!lines.length) return [];
    const headerHints = [
        '肥料名称', '肥料名', 'FertilizerName', '登録番号', '農薬の名称', '有効成分',
        '肥料種類', '業者', '窒素', 'りん酸', '加里', '作物名', '希釈'
    ];
    let headerIdx = 0;
    const maxScan = Math.min(lines.length, 8);
    for (let i = 0; i < maxScan; i++) {
        const hit = headerHints.some(h => lines[i].indexOf(h) >= 0);
        if (hit) { headerIdx = i; break; }
    }
    const delim = (lines[headerIdx].split('\t').length > lines[headerIdx].split(',').length) ? '\t' : ',';
    const parseLine = (line) => {
        const cols = [];
        let cur = '';
        let inQ = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
                if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
                else inQ = !inQ;
            } else if (ch === delim && !inQ) {
                cols.push(cur);
                cur = '';
            } else cur += ch;
        }
        cols.push(cur);
        return cols.map(c => String(c || '').trim());
    };
    const headers = parseLine(lines[headerIdx]).map(h => h.replace(/^"|"$/g, '').trim());
    const rows = [];
    for (let i = headerIdx + 1; i < lines.length; i++) {
        const cols = parseLine(lines[i]);
        if (!cols.some(c => c)) continue;
        const obj = {};
        headers.forEach((h, idx) => { obj[h] = cols[idx] != null ? cols[idx] : ''; });
        rows.push(obj);
    }
    rows._csvHeaders = headers;
    return rows;
};

window.findCsvCol_ = function (row, aliases) {
    if (!row) return '';
    const keys = Object.keys(row);
    for (let a = 0; a < aliases.length; a++) {
        const alias = aliases[a];
        for (let k = 0; k < keys.length; k++) {
            const key = keys[k];
            if (key === alias || key.indexOf(alias) >= 0) {
                const v = String(row[key] || '').trim();
                if (v) return v;
            }
        }
    }
    // 部分一致（空白除去）
    const normKeys = keys.map(k => ({ k, n: k.replace(/\s/g, '') }));
    for (let a = 0; a < aliases.length; a++) {
        const alias = aliases[a].replace(/\s/g, '');
        const hit = normKeys.find(x => x.n.indexOf(alias) >= 0);
        if (hit) {
            const v = String(row[hit.k] || '').trim();
            if (v) return v;
        }
    }
    return '';
};

window.extractPhiDaysFromTiming_ = function (text) {
    const s = String(text || '');
    const m = s.match(/(\d+)\s*日\s*前/);
    if (m) return parseInt(m[1], 10);
    return '';
};

// ===== 品目別農薬設定（半旬グリッド） =====
window.CCP_PERIODS = ['上前', '上後', '中前', '中後', '下前', '下後'];
window._ccpState = {
    cropName: '',
    entries: [],
    dirty: false,
    selectedFlat: null,
    paintEntryId: null
};

window.ccpFlatLabel_ = function (flat) {
    const f = parseInt(flat, 10) || 0;
    const m = Math.floor(f / 6) + 1;
    return m + window.CCP_PERIODS[f % 6];
};

window.ccpEscape_ = function (s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/"/g, '&quot;');
};

window.buildCropChemPlanUiHtml_ = function () {
    const cropOpts = (pdlCrops || []).map(c => {
        const n = String(c.name || '');
        return `<option value="${window.ccpEscape_(n)}">${window.ccpEscape_(n)}</option>`;
    }).join('');
    const pestOpts = (pdlPesticides || []).map(p => {
        const label = [p.name, p.cropName, p.dilution].filter(Boolean).join(' / ');
        return `<option value="${window.ccpEscape_(p.id)}">${window.ccpEscape_(label || p.id)}</option>`;
    }).join('');
    const fertOpts = (pdlFertilizers || []).map(f => {
        const label = [f.name, f.manufacturer].filter(Boolean).join(' / ');
        return `<option value="${window.ccpEscape_(f.id)}">${window.ccpEscape_(label || f.id)}</option>`;
    }).join('');

    let gridHeadMonths = '';
    let gridHeadPeriods = '';
    for (let m = 1; m <= 12; m++) {
        gridHeadMonths += `<th colspan="6" style="border:1px solid #ddd;background:#e3f2fd;padding:4px;font-size:12px;">${m}月</th>`;
        window.CCP_PERIODS.forEach(p => {
            gridHeadPeriods += `<th style="border:1px solid #ddd;padding:2px;font-size:9px;background:#fafafa;writing-mode:vertical-rl;text-orientation:upright;min-width:22px;">${p}</th>`;
        });
    }

    return `
    <div style="display:flex;flex-direction:column;gap:12px;height:100%;min-height:0;">
      <div style="background:#fff8e1;border:1px solid #ffe082;border-radius:8px;padding:10px;font-size:12px;line-height:1.45;color:#555;">
        品目を選び、半旬マスをクリックして農薬・肥料を割り当てます。同じ半旬に複数登録できます。<br>
        マスタ未登録の剤は、下の「カタログから登録」でデータベース（公式カタログ）から農薬マスタ／肥料マスタへ追加できます。
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;">
        <div style="flex:1;min-width:180px;">
          <label style="font-size:12px;font-weight:bold;color:#555;">品目</label>
          <select id="ccpCropSelect" class="form-input" style="margin:0;padding:8px;" onchange="ccpOnCropChange()">
            <option value="">選択してください</option>${cropOpts}
          </select>
        </div>
        <button type="button" onclick="ccpSavePlan()" id="ccpSaveBtn" style="background:#1565c0;color:#fff;border:none;border-radius:4px;padding:10px 16px;font-weight:bold;cursor:pointer;">保存</button>
        <button type="button" onclick="ccpDeletePlan()" style="background:#c62828;color:#fff;border:none;border-radius:4px;padding:10px 16px;font-weight:bold;cursor:pointer;">この品目の設定を削除</button>
        <span id="ccpStatus" style="font-size:12px;color:#666;"></span>
      </div>
      <div style="display:flex;gap:12px;flex:1;min-height:0;flex-wrap:wrap;">
        <div style="flex:1.6;min-width:320px;overflow:auto;border:1px solid #ddd;border-radius:8px;background:#fff;">
          <table id="ccpGridTable" style="border-collapse:collapse;font-size:11px;min-width:900px;">
            <thead>
              <tr>${gridHeadMonths}</tr>
              <tr>${gridHeadPeriods}</tr>
            </thead>
            <tbody><tr id="ccpGridRow"></tr></tbody>
          </table>
        </div>
        <div style="flex:1;min-width:280px;max-width:420px;display:flex;flex-direction:column;gap:10px;">
          <div id="ccpCellPanel" style="background:#fff;border:1px solid #90caf9;border-radius:8px;padding:12px;">
            <div style="font-weight:bold;color:#1565c0;margin-bottom:8px;">半旬の詳細</div>
            <div style="font-size:12px;color:#888;">マスをクリックしてください</div>
          </div>
          <div style="background:#fff;border:1px solid #a5d6a7;border-radius:8px;padding:12px;">
            <div style="font-weight:bold;color:#2e7d32;margin-bottom:8px;">剤を追加（マスタから）</div>
            <label style="font-size:12px;font-weight:bold;color:#555;">種類</label>
            <select id="ccpAddKind" class="form-input" style="margin:0 0 8px;padding:8px;" onchange="ccpSyncAddProductOptions()">
              <option value="pesticide">農薬</option>
              <option value="fertilizer">肥料</option>
            </select>
            <label style="font-size:12px;font-weight:bold;color:#555;">マスタから選択</label>
            <select id="ccpAddProduct" class="form-input" style="margin:0 0 8px;padding:8px;">
              <option value="">選択...</option>${pestOpts}
            </select>
            <label style="font-size:12px;font-weight:bold;color:#555;">希釈・量（任意）</label>
            <input type="text" id="ccpAddDilution" class="form-input" style="margin:0 0 8px;padding:8px;" placeholder="例: 1000倍 / 20kg/10a">
            <label style="font-size:12px;font-weight:bold;color:#555;">備考</label>
            <input type="text" id="ccpAddNote" class="form-input" style="margin:0 0 8px;padding:8px;" placeholder="任意">
            <div style="font-size:11px;color:#666;margin-bottom:8px;">選択中の半旬に追加。未選択なら新規エントリを作り、後からマスをクリックして割当できます。</div>
            <button type="button" onclick="ccpAddProductToSelection()" style="width:100%;background:#2e7d32;color:#fff;border:none;border-radius:4px;padding:10px;font-weight:bold;cursor:pointer;">半旬設定へ追加</button>
          </div>
          <div style="background:#e3f2fd;border:1px solid #90caf9;border-radius:8px;padding:12px;">
            <div style="font-weight:bold;color:#1565c0;margin-bottom:6px;">カタログからマスタへ登録</div>
            <div style="font-size:11px;color:#555;margin-bottom:8px;line-height:1.4;">公式カタログ（データベース）を検索し、農薬マスタ／肥料マスタへ登録できます。登録後はそのまま半旬にも追加できます。</div>
            <div style="display:flex;gap:6px;margin-bottom:6px;">
              <button type="button" id="ccpCatTabPest" onclick="ccpSetCatalogTab('pesticide')" style="flex:1;border:none;border-radius:4px;padding:7px;font-weight:bold;cursor:pointer;background:#1565c0;color:#fff;">農薬</button>
              <button type="button" id="ccpCatTabFert" onclick="ccpSetCatalogTab('fertilizer')" style="flex:1;border:1px solid #90caf9;border-radius:4px;padding:7px;font-weight:bold;cursor:pointer;background:#fff;color:#1565c0;">肥料</button>
            </div>
            <div id="ccpCatPestBox">
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
                <input type="text" id="ccpCatPestQ" class="form-input" style="flex:1;min-width:100px;margin:0;padding:7px;" placeholder="農薬名・成分・登録番号">
                <input type="text" id="ccpCatPestCrop" class="form-input" style="flex:1;min-width:80px;margin:0;padding:7px;" placeholder="作物名">
              </div>
              <button type="button" onclick="ccpSearchPestCatalog()" style="width:100%;background:#1565c0;color:#fff;border:none;border-radius:4px;padding:8px;font-weight:bold;cursor:pointer;margin-bottom:6px;">カタログ検索</button>
            </div>
            <div id="ccpCatFertBox" style="display:none;">
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
                <input type="text" id="ccpCatFertQ" class="form-input" style="flex:1;min-width:100px;margin:0;padding:7px;" placeholder="肥料名・種類・登録番号">
                <input type="text" id="ccpCatFertMaker" class="form-input" style="flex:1;min-width:80px;margin:0;padding:7px;" placeholder="メーカー">
              </div>
              <button type="button" onclick="ccpSearchFertCatalog()" style="width:100%;background:#1565c0;color:#fff;border:none;border-radius:4px;padding:8px;font-weight:bold;cursor:pointer;margin-bottom:6px;">カタログ検索</button>
            </div>
            <div id="ccpCatalogSearchResult" style="font-size:12px;color:#666;max-height:220px;overflow:auto;"></div>
          </div>
          <div style="background:#fff;border:1px solid #ddd;border-radius:8px;padding:12px;max-height:220px;overflow:auto;">
            <div style="font-weight:bold;color:#444;margin-bottom:6px;">登録済みエントリ</div>
            <div id="ccpEntryList" style="font-size:12px;color:#666;">品目を選択すると表示されます</div>
          </div>
          <div id="ccpConfiguredList" style="background:#f5f5f5;border-radius:8px;padding:10px;font-size:12px;color:#555;"></div>
        </div>
      </div>
      <select id="ccpPestOptionsCache" style="display:none;">${pestOpts}</select>
      <select id="ccpFertOptionsCache" style="display:none;">${fertOpts}</select>
    </div>`;
};

window.initCropChemPlanUi_ = function () {
    window._ccpState = { cropName: '', entries: [], dirty: false, selectedFlat: null, paintEntryId: null };
    window._ccpPestCatalogHits = [];
    window._ccpFertCatalogHits = [];
    window.ccpSyncAddProductOptions();
    window.ccpRenderGrid_();
    window.ccpRenderConfiguredList_();
    window.ccpRenderEntryList_();
    // 選択中品目を作物名検索の初期値に
    const cropSel = document.getElementById('ccpCropSelect');
    if (cropSel && cropSel.value) {
        const cropInput = document.getElementById('ccpCatPestCrop');
        if (cropInput && !cropInput.value) cropInput.value = cropSel.value;
    }
};

window.ccpRebuildProductOptionCaches_ = function () {
    const pestCache = document.getElementById('ccpPestOptionsCache');
    const fertCache = document.getElementById('ccpFertOptionsCache');
    if (pestCache) {
        pestCache.innerHTML = (pdlPesticides || []).map(p => {
            const label = [p.name, p.cropName, p.dilution].filter(Boolean).join(' / ');
            return `<option value="${window.ccpEscape_(p.id)}">${window.ccpEscape_(label || p.id)}</option>`;
        }).join('');
    }
    if (fertCache) {
        fertCache.innerHTML = (pdlFertilizers || []).map(f => {
            const label = [f.name, f.manufacturer].filter(Boolean).join(' / ');
            return `<option value="${window.ccpEscape_(f.id)}">${window.ccpEscape_(label || f.id)}</option>`;
        }).join('');
    }
    window.ccpSyncAddProductOptions();
};

window.ccpSetCatalogTab = function (kind) {
    const pestBox = document.getElementById('ccpCatPestBox');
    const fertBox = document.getElementById('ccpCatFertBox');
    const tabP = document.getElementById('ccpCatTabPest');
    const tabF = document.getElementById('ccpCatTabFert');
    const isPest = kind !== 'fertilizer';
    if (pestBox) pestBox.style.display = isPest ? 'block' : 'none';
    if (fertBox) fertBox.style.display = isPest ? 'none' : 'block';
    if (tabP) {
        tabP.style.background = isPest ? '#1565c0' : '#fff';
        tabP.style.color = isPest ? '#fff' : '#1565c0';
        tabP.style.border = isPest ? 'none' : '1px solid #90caf9';
    }
    if (tabF) {
        tabF.style.background = isPest ? '#fff' : '#1565c0';
        tabF.style.color = isPest ? '#1565c0' : '#fff';
        tabF.style.border = isPest ? '1px solid #90caf9' : 'none';
    }
    const area = document.getElementById('ccpCatalogSearchResult');
    if (area) area.innerHTML = '';
};

window.ccpSearchPestCatalog = async function () {
    const area = document.getElementById('ccpCatalogSearchResult');
    if (!area) return;
    let q = (document.getElementById('ccpCatPestQ')?.value || '').trim();
    let crop = (document.getElementById('ccpCatPestCrop')?.value || '').trim();
    if (!crop && window._ccpState.cropName) {
        crop = window._ccpState.cropName;
        const cropInput = document.getElementById('ccpCatPestCrop');
        if (cropInput) cropInput.value = crop;
    }
    if (!q && !crop) {
        customAlert('農薬名または作物名を入力してください');
        return;
    }
    const searchLoad = window.AppLoading ? AppLoading.inline(area, { label: '農薬カタログを検索中...', detail: '最大50件を取得します', delay: 0 }) : null;
    if (!searchLoad) area.innerHTML = '<div style="padding:6px;color:#1565c0;">検索中...</div>';
    try {
        const res = await callGAS('searchPesticideCatalog', { q, crop, limit: 50 });
        if (searchLoad) searchLoad.done();
        window._ccpPestCatalogHits = (res && res.items) || [];
        if (!window._ccpPestCatalogHits.length) {
            const msg = (res && res.message) || '該当なし。カタログ未取込か、キーワードを変えてください。';
            area.innerHTML = '<div style="color:#888; line-height:1.45;">' + window.ccpEscape_(msg) + '</div>';
            return;
        }
        const note = (res.truncated ? '（上位のみ）' : '') +
            ' ／ カタログ ' + ((res.totalCatalog || 0).toLocaleString()) + ' 件';
        const rowsHtml = window._ccpPestCatalogHits.map((it, idx) => {
            const label = `${it.name} ／ ${it.cropName || '-'} ／ ${it.dilution || '-'} ／ ${it.phiDays !== '' && it.phiDays != null ? it.phiDays + '日前' : '-'}`;
            return `<label style="display:flex;gap:6px;align-items:flex-start;padding:4px 0;border-bottom:1px solid #bbdefb;cursor:pointer;">
              <input type="checkbox" class="ccpPestCatHit" data-idx="${idx}" style="margin-top:3px;">
              <span style="line-height:1.35;">${window.ccpEscape_(label)}</span>
            </label>`;
        }).join('');
        area.innerHTML =
            `<div style="font-weight:bold;color:#0d47a1;margin-bottom:6px;">${window._ccpPestCatalogHits.length} 件 ${note}</div>` +
            `<div style="background:#fff;border:1px solid #90caf9;border-radius:6px;padding:8px;margin-bottom:8px;">${rowsHtml}</div>` +
            `<button type="button" onclick="ccpRegisterSelectedPestFromCatalog(false)" style="width:100%;background:#c62828;color:#fff;border:none;border-radius:4px;padding:9px;font-weight:bold;cursor:pointer;margin-bottom:6px;">選択を農薬マスタへ登録</button>` +
            `<button type="button" onclick="ccpRegisterSelectedPestFromCatalog(true)" style="width:100%;background:#2e7d32;color:#fff;border:none;border-radius:4px;padding:9px;font-weight:bold;cursor:pointer;">登録して半旬設定にも追加</button>`;
    } catch (e) {
        if (searchLoad) searchLoad.done();
        area.innerHTML = '';
        customAlert(e.message || e);
    }
};

window.ccpSearchFertCatalog = async function () {
    const area = document.getElementById('ccpCatalogSearchResult');
    if (!area) return;
    const q = (document.getElementById('ccpCatFertQ')?.value || '').trim();
    const maker = (document.getElementById('ccpCatFertMaker')?.value || '').trim();
    if (!q && !maker) {
        customAlert('肥料名またはメーカーを入力してください');
        return;
    }
    const searchLoad = window.AppLoading ? AppLoading.inline(area, { label: '肥料カタログを検索中...', detail: '最大50件を取得します', delay: 0 }) : null;
    if (!searchLoad) area.innerHTML = '<div style="padding:6px;color:#1565c0;">検索中...</div>';
    try {
        const res = await callGAS('searchFertilizerCatalog', { q, maker, limit: 50 });
        if (searchLoad) searchLoad.done();
        window._ccpFertCatalogHits = (res && res.items) || [];
        if (!window._ccpFertCatalogHits.length) {
            area.innerHTML = '<div style="color:#888;">該当なし。カタログ未取込か、キーワードを変えてください。</div>';
            return;
        }
        const note = (res.truncated ? '（上位のみ）' : '') +
            ' ／ カタログ ' + ((res.totalCatalog || 0).toLocaleString()) + ' 件';
        const rowsHtml = window._ccpFertCatalogHits.map((it, idx) => {
            const npk = [it.nitrogen, it.phosphate, it.potash].filter(Boolean).join('-') || '-';
            const label = `${it.name} ／ ${it.manufacturer || '-'} ／ ${it.fertilizerType || '-'} ／ NPK ${npk}`;
            return `<label style="display:flex;gap:6px;align-items:flex-start;padding:4px 0;border-bottom:1px solid #bbdefb;cursor:pointer;">
              <input type="checkbox" class="ccpFertCatHit" data-idx="${idx}" style="margin-top:3px;">
              <span style="line-height:1.35;">${window.ccpEscape_(label)}</span>
            </label>`;
        }).join('');
        area.innerHTML =
            `<div style="font-weight:bold;color:#0d47a1;margin-bottom:6px;">${window._ccpFertCatalogHits.length} 件 ${note}</div>` +
            `<div style="background:#fff;border:1px solid #90caf9;border-radius:6px;padding:8px;margin-bottom:8px;">${rowsHtml}</div>` +
            `<button type="button" onclick="ccpRegisterSelectedFertFromCatalog(false)" style="width:100%;background:#c62828;color:#fff;border:none;border-radius:4px;padding:9px;font-weight:bold;cursor:pointer;margin-bottom:6px;">選択を肥料マスタへ登録</button>` +
            `<button type="button" onclick="ccpRegisterSelectedFertFromCatalog(true)" style="width:100%;background:#2e7d32;color:#fff;border:none;border-radius:4px;padding:9px;font-weight:bold;cursor:pointer;">登録して半旬設定にも追加</button>`;
    } catch (e) {
        if (searchLoad) searchLoad.done();
        area.innerHTML = '';
        customAlert(e.message || e);
    }
};

window.ccpPushEntriesFromProducts_ = function (kind, products) {
    if (!window._ccpState.cropName) {
        customAlert('半旬にも追加する場合は、先に品目を選択してください');
        return;
    }
    const flats = [];
    if (window._ccpState.selectedFlat != null) flats.push(window._ccpState.selectedFlat);
    (products || []).forEach(prod => {
        if (!prod || !prod.id) return;
        window._ccpState.entries.push({
            id: 'CCP-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            kind: kind,
            productId: String(prod.id),
            productName: String(prod.name || ''),
            dilution: kind === 'pesticide' ? String(prod.dilution || '') : '',
            amount: '',
            note: '',
            flats: flats.slice()
        });
    });
    window._ccpState.dirty = true;
    if (!flats.length && window._ccpState.entries.length) {
        window._ccpState.paintEntryId = window._ccpState.entries[window._ccpState.entries.length - 1].id;
    }
    window.ccpRenderGrid_();
    window.ccpRenderEntryList_();
    window.ccpRenderCellPanel_();
};

window.ccpRegisterSelectedPestFromCatalog = async function (alsoAddToPlan) {
    const checks = Array.from(document.querySelectorAll('.ccpPestCatHit'));
    const rows = [];
    checks.forEach(cb => {
        if (!cb.checked) return;
        const idx = parseInt(cb.getAttribute('data-idx'), 10);
        const row = window._ccpPestCatalogHits[idx];
        if (row) rows.push(row);
    });
    if (!rows.length) {
        customAlert('登録する行を選択してください');
        return;
    }
    const msg = alsoAddToPlan
        ? (rows.length + ' 件を農薬マスタへ登録し、半旬設定にも追加しますか？')
        : (rows.length + ' 件を農薬マスタへ登録しますか？');
    if (!await customConfirm(msg)) return;
    try {
        const beforeIds = new Set((pdlPesticides || []).map(p => String(p.id)));
        const res = await callGAS('importPesticideMasterRows', { rows, userName: currentUser });
        pdlPesticides = (res && res.pesticides) || pdlPesticides;
        localStorage.removeItem('pMapAdminInitData');
        localStorage.removeItem('passionMapInitData');
        window.ccpRebuildProductOptionCaches_();
        const kindSel = document.getElementById('ccpAddKind');
        if (kindSel) kindSel.value = 'pesticide';
        window.ccpSyncAddProductOptions();
        const addedProducts = (pdlPesticides || []).filter(p => !beforeIds.has(String(p.id)));
        customAlert(`農薬マスタ登録完了: ${res.added || 0} 件追加 / ${res.skipped || 0} 件スキップ`);
        if (alsoAddToPlan) {
            // 新規追加分が取れない場合は選択行の名前でフォールバック照合
            let toAdd = addedProducts;
            if (!toAdd.length) {
                toAdd = rows.map(r => {
                    return (pdlPesticides || []).find(p =>
                        String(p.name) === String(r.name) &&
                        String(p.cropName || '') === String(r.cropName || '') &&
                        String(p.dilution || '') === String(r.dilution || '')
                    );
                }).filter(Boolean);
            }
            window.ccpPushEntriesFromProducts_('pesticide', toAdd);
        }
        const area = document.getElementById('ccpCatalogSearchResult');
        if (area) area.innerHTML = '<div style="color:#2e7d32;">マスタへ登録しました。必要なら再度検索できます。</div>';
    } catch (e) {
        customAlert('登録に失敗しました: ' + (e.message || e));
    }
};

window.ccpRegisterSelectedFertFromCatalog = async function (alsoAddToPlan) {
    const checks = Array.from(document.querySelectorAll('.ccpFertCatHit'));
    const rows = [];
    checks.forEach(cb => {
        if (!cb.checked) return;
        const idx = parseInt(cb.getAttribute('data-idx'), 10);
        const row = window._ccpFertCatalogHits[idx];
        if (row) rows.push(row);
    });
    if (!rows.length) {
        customAlert('登録する行を選択してください');
        return;
    }
    const msg = alsoAddToPlan
        ? (rows.length + ' 件を肥料マスタへ登録し、半旬設定にも追加しますか？')
        : (rows.length + ' 件を肥料マスタへ登録しますか？');
    if (!await customConfirm(msg)) return;
    try {
        const beforeIds = new Set((pdlFertilizers || []).map(f => String(f.id)));
        const res = await callGAS('importFertilizerMasterRows', { rows, userName: currentUser });
        pdlFertilizers = (res && res.fertilizers) || pdlFertilizers;
        localStorage.removeItem('pMapAdminInitData');
        localStorage.removeItem('passionMapInitData');
        window.ccpRebuildProductOptionCaches_();
        const kindSel = document.getElementById('ccpAddKind');
        if (kindSel) kindSel.value = 'fertilizer';
        window.ccpSyncAddProductOptions();
        const addedProducts = (pdlFertilizers || []).filter(f => !beforeIds.has(String(f.id)));
        customAlert(`肥料マスタ登録完了: ${res.added || 0} 件追加 / ${res.skipped || 0} 件スキップ`);
        if (alsoAddToPlan) {
            let toAdd = addedProducts;
            if (!toAdd.length) {
                toAdd = rows.map(r => {
                    return (pdlFertilizers || []).find(f =>
                        String(f.name) === String(r.name) &&
                        String(f.regNumber || '') === String(r.regNumber || '')
                    );
                }).filter(Boolean);
            }
            window.ccpPushEntriesFromProducts_('fertilizer', toAdd);
        }
        const area = document.getElementById('ccpCatalogSearchResult');
        if (area) area.innerHTML = '<div style="color:#2e7d32;">マスタへ登録しました。必要なら再度検索できます。</div>';
    } catch (e) {
        customAlert('登録に失敗しました: ' + (e.message || e));
    }
};

window.ccpSyncAddProductOptions = function () {
    const kind = document.getElementById('ccpAddKind')?.value || 'pesticide';
    const dest = document.getElementById('ccpAddProduct');
    const src = document.getElementById(kind === 'fertilizer' ? 'ccpFertOptionsCache' : 'ccpPestOptionsCache');
    if (!dest || !src) return;
    dest.innerHTML = '<option value="">選択...</option>' + src.innerHTML;
};

window.ccpRenderConfiguredList_ = function () {
    const el = document.getElementById('ccpConfiguredList');
    if (!el) return;
    const plans = pdlCropChemPlans || [];
    if (!plans.length) {
        el.innerHTML = '設定済み品目: まだありません';
        return;
    }
    el.innerHTML = '設定済み品目: ' + plans.map(p => {
        const enc = encodeURIComponent(p.cropName || '');
        return `<a href="javascript:void(0)" onclick="ccpSelectCrop(decodeURIComponent('${enc}'))" style="margin-right:8px;">${window.ccpEscape_(p.cropName)}(${p.entryCount || 0})</a>`;
    }).join('');
};

window.ccpSelectCrop = function (name) {
    const sel = document.getElementById('ccpCropSelect');
    if (sel) sel.value = name;
    window.ccpOnCropChange();
};

window.ccpOnCropChange = async function () {
    const cropName = (document.getElementById('ccpCropSelect')?.value || '').trim();
    const status = document.getElementById('ccpStatus');
    if (window._ccpState.dirty && window._ccpState.cropName && window._ccpState.cropName !== cropName) {
        if (!await customConfirm('保存していない変更があります。品目を切り替えますか？')) {
            const sel = document.getElementById('ccpCropSelect');
            if (sel) sel.value = window._ccpState.cropName;
            return;
        }
    }
    window._ccpState.cropName = cropName;
    window._ccpState.entries = [];
    window._ccpState.dirty = false;
    window._ccpState.selectedFlat = null;
    window._ccpState.paintEntryId = null;
    const cropInput = document.getElementById('ccpCatPestCrop');
    if (cropInput && cropName) cropInput.value = cropName;
    if (!cropName) {
        if (status) status.textContent = '';
        window.ccpRenderGrid_();
        window.ccpRenderEntryList_();
        window.ccpRenderCellPanel_();
        return;
    }
    if (status) status.textContent = '読込中...';
    try {
        const res = await callGAS('getCropChemPlan', { cropName });
        window._ccpState.entries = (res && res.plan && res.plan.entries) || [];
        if (status) status.textContent = (res.plan && res.plan.updatedAt) ? ('最終更新: ' + res.plan.updatedAt) : '新規';
    } catch (e) {
        if (status) status.textContent = '';
        customAlert(e.message || e);
    }
    window.ccpRenderGrid_();
    window.ccpRenderEntryList_();
    window.ccpRenderCellPanel_();
};

window.ccpEntriesForFlat_ = function (flat) {
    return (window._ccpState.entries || []).filter(en => (en.flats || []).indexOf(flat) >= 0);
};

window.ccpRenderGrid_ = function () {
    const row = document.getElementById('ccpGridRow');
    if (!row) return;
    let html = '';
    for (let flat = 0; flat < 72; flat++) {
        const items = window.ccpEntriesForFlat_(flat);
        const selected = window._ccpState.selectedFlat === flat;
        const pestN = items.filter(x => x.kind !== 'fertilizer').length;
        const fertN = items.filter(x => x.kind === 'fertilizer').length;
        let bg = items.length ? '#e8f5e9' : '#fff';
        if (pestN && fertN) bg = '#fff3e0';
        else if (pestN) bg = '#e3f2fd';
        else if (fertN) bg = '#f1f8e9';
        if (selected) bg = '#ffe082';
        const tip = items.map(x => (x.kind === 'fertilizer' ? '肥:' : '薬:') + (x.productName || '')).join('\n') || window.ccpFlatLabel_(flat);
        const short = items.length
            ? items.slice(0, 2).map(x => {
                const mark = x.kind === 'fertilizer' ? '肥' : '薬';
                const n = String(x.productName || '').slice(0, 3);
                return mark + n;
            }).join('<br>') + (items.length > 2 ? '<br>…' : '')
            : '';
        html += `<td onclick="ccpOnCellClick(${flat})" title="${window.ccpEscape_(tip)}"
          style="border:1px solid #ccc;height:54px;vertical-align:top;padding:2px;cursor:pointer;background:${bg};font-size:9px;line-height:1.2;text-align:center;">
          <div style="color:#888;font-size:8px;">${window.ccpFlatLabel_(flat)}</div>
          <div>${short}</div>
        </td>`;
    }
    row.innerHTML = html;
};

window.ccpRenderEntryList_ = function () {
    const el = document.getElementById('ccpEntryList');
    if (!el) return;
    const entries = window._ccpState.entries || [];
    if (!window._ccpState.cropName) {
        el.innerHTML = '品目を選択すると表示されます';
        return;
    }
    if (!entries.length) {
        el.innerHTML = 'まだ登録がありません';
        return;
    }
    el.innerHTML = entries.map(en => {
        const mark = en.kind === 'fertilizer' ? '🌿肥料' : '🧪農薬';
        const periods = (en.flats || []).map(window.ccpFlatLabel_).join(', ');
        const active = window._ccpState.paintEntryId === en.id;
        return `<div style="padding:6px 0;border-bottom:1px solid #eee;">
          <div style="font-weight:bold;color:#333;">${mark} ${window.ccpEscape_(en.productName || '')}</div>
          <div style="color:#666;font-size:11px;">${window.ccpEscape_(periods || '（半旬未割当）')}</div>
          <div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" onclick="ccpSetPaintEntry('${window.ccpEscape_(en.id)}')" style="font-size:11px;padding:3px 8px;border:1px solid #90caf9;background:${active ? '#bbdefb' : '#fff'};border-radius:4px;cursor:pointer;">${active ? '塗布中（マスをクリック）' : '半旬へ塗る'}</button>
            <button type="button" onclick="ccpRemoveEntry('${window.ccpEscape_(en.id)}')" style="font-size:11px;padding:3px 8px;border:1px solid #ef9a9a;background:#fff;border-radius:4px;cursor:pointer;color:#c62828;">削除</button>
          </div>
        </div>`;
    }).join('');
};

window.ccpRenderCellPanel_ = function () {
    const el = document.getElementById('ccpCellPanel');
    if (!el) return;
    const flat = window._ccpState.selectedFlat;
    if (flat == null) {
        el.innerHTML = `<div style="font-weight:bold;color:#1565c0;margin-bottom:8px;">半旬の詳細</div>
          <div style="font-size:12px;color:#888;">マスをクリックしてください</div>`;
        return;
    }
    const items = window.ccpEntriesForFlat_(flat);
    const list = items.length
        ? items.map(en => {
            const mark = en.kind === 'fertilizer' ? '🌿' : '🧪';
            return `<div style="display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid #e3f2fd;">
              <span>${mark} ${window.ccpEscape_(en.productName || '')}${en.dilution ? '（' + window.ccpEscape_(en.dilution) + '）' : ''}</span>
              <button type="button" onclick="ccpRemoveFromFlat('${window.ccpEscape_(en.id)}', ${flat})" style="border:none;background:#ffebee;color:#c62828;border-radius:4px;padding:2px 6px;cursor:pointer;font-size:11px;">外す</button>
            </div>`;
        }).join('')
        : '<div style="font-size:12px;color:#888;">この半旬には未設定です。右の「剤を追加」から登録できます。</div>';
    el.innerHTML = `<div style="font-weight:bold;color:#1565c0;margin-bottom:8px;">${window.ccpFlatLabel_(flat)} の設定</div>${list}`;
};

window.ccpOnCellClick = function (flat) {
    const paintId = window._ccpState.paintEntryId;
    if (paintId) {
        const en = (window._ccpState.entries || []).find(x => x.id === paintId);
        if (en) {
            if (!en.flats) en.flats = [];
            const idx = en.flats.indexOf(flat);
            if (idx >= 0) en.flats.splice(idx, 1);
            else en.flats.push(flat);
            en.flats.sort((a, b) => a - b);
            window._ccpState.dirty = true;
        }
    }
    window._ccpState.selectedFlat = flat;
    window.ccpRenderGrid_();
    window.ccpRenderEntryList_();
    window.ccpRenderCellPanel_();
};

window.ccpSetPaintEntry = function (id) {
    window._ccpState.paintEntryId = (window._ccpState.paintEntryId === id) ? null : id;
    window.ccpRenderEntryList_();
};

window.ccpAddProductToSelection = function () {
    if (!window._ccpState.cropName) {
        customAlert('先に品目を選択してください');
        return;
    }
    const kind = document.getElementById('ccpAddKind')?.value || 'pesticide';
    const productId = document.getElementById('ccpAddProduct')?.value || '';
    if (!productId) {
        customAlert('マスタから剤を選択してください');
        return;
    }
    const list = kind === 'fertilizer' ? (pdlFertilizers || []) : (pdlPesticides || []);
    const prod = list.find(x => String(x.id) === String(productId));
    if (!prod) {
        customAlert('選択した剤が見つかりません');
        return;
    }
    const dilution = (document.getElementById('ccpAddDilution')?.value || '').trim()
        || (kind === 'pesticide' ? String(prod.dilution || '') : '');
    const note = (document.getElementById('ccpAddNote')?.value || '').trim();
    const flats = [];
    if (window._ccpState.selectedFlat != null) flats.push(window._ccpState.selectedFlat);
    const entry = {
        id: 'CCP-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        kind: kind,
        productId: String(prod.id),
        productName: String(prod.name || ''),
        dilution: dilution,
        amount: kind === 'fertilizer' ? dilution : '',
        note: note,
        flats: flats
    };
    window._ccpState.entries.push(entry);
    window._ccpState.dirty = true;
    if (!flats.length) window._ccpState.paintEntryId = entry.id;
    window.ccpRenderGrid_();
    window.ccpRenderEntryList_();
    window.ccpRenderCellPanel_();
};

window.ccpRemoveFromFlat = function (id, flat) {
    const en = (window._ccpState.entries || []).find(x => x.id === id);
    if (!en) return;
    en.flats = (en.flats || []).filter(f => f !== flat);
    if (!en.flats.length) {
        window._ccpState.entries = window._ccpState.entries.filter(x => x.id !== id);
    }
    window._ccpState.dirty = true;
    window.ccpRenderGrid_();
    window.ccpRenderEntryList_();
    window.ccpRenderCellPanel_();
};

window.ccpRemoveEntry = async function (id) {
    if (!await customConfirm('このエントリを削除しますか？')) return;
    window._ccpState.entries = (window._ccpState.entries || []).filter(x => x.id !== id);
    if (window._ccpState.paintEntryId === id) window._ccpState.paintEntryId = null;
    window._ccpState.dirty = true;
    window.ccpRenderGrid_();
    window.ccpRenderEntryList_();
    window.ccpRenderCellPanel_();
};

window.ccpSavePlan = async function () {
    const cropName = window._ccpState.cropName;
    if (!cropName) {
        customAlert('品目を選択してください');
        return;
    }
    const btn = document.getElementById('ccpSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
    try {
        const res = await callGAS('saveCropChemPlan', {
            cropName,
            entries: window._ccpState.entries || [],
            userName: currentUser
        });
        pdlCropChemPlans = (res && res.plans) || pdlCropChemPlans;
        window._ccpState.entries = (res && res.plan && res.plan.entries) || window._ccpState.entries;
        window._ccpState.dirty = false;
        const status = document.getElementById('ccpStatus');
        if (status) status.textContent = '保存しました' + ((res.plan && res.plan.updatedAt) ? (' (' + res.plan.updatedAt + ')') : '');
        window.ccpRenderConfiguredList_();
        window.ccpRenderGrid_();
        window.ccpRenderEntryList_();
        customAlert('保存しました');
    } catch (e) {
        customAlert('保存に失敗しました: ' + (e.message || e));
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = '保存'; }
    }
};

window.ccpDeletePlan = async function () {
    const cropName = window._ccpState.cropName;
    if (!cropName) {
        customAlert('品目を選択してください');
        return;
    }
    if (!await customConfirm(cropName + ' の品目別農薬設定をすべて削除しますか？')) return;
    try {
        const res = await callGAS('deleteCropChemPlan', { cropName, userName: currentUser });
        pdlCropChemPlans = (res && res.plans) || [];
        window._ccpState.entries = [];
        window._ccpState.dirty = false;
        window._ccpState.paintEntryId = null;
        window.ccpRenderConfiguredList_();
        window.ccpRenderGrid_();
        window.ccpRenderEntryList_();
        window.ccpRenderCellPanel_();
        const status = document.getElementById('ccpStatus');
        if (status) status.textContent = '削除しました';
    } catch (e) {
        customAlert(e.message || e);
    }
};

window.scoreCsvDecodedText_ = function (text) {
    const raw = String(text || '');
    const head = raw.slice(0, 4000);
    const firstLine = (raw.split(/\r\n|\n|\r/)[0] || '');
    let score = 0;
    score -= (raw.match(/\uFFFD/g) || []).length * 3;
    const keywords = [
        '肥料名称', '肥料名', '肥料種類', '肥料業者', '登録番号', '窒素', 'りん酸', '加里',
        'FertilizerName', 'SupplierName', 'FertilizerTypeName', 'RegistrationNumber',
        '農薬の名称', '有効成分', '適用作物', '作物名', '希釈'
    ];
    keywords.forEach(k => {
        if (head.indexOf(k) >= 0) score += 12;
    });
    const cjk = (firstLine.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) || []).length;
    score += Math.min(cjk, 25);
    // UTF-8をSJISと誤読したときの典型的な化けを減点
    if (/縺|繝|繧|繧/.test(head)) score -= 30;
    return score;
};

window.readFileAsTextSmart_ = function (file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('ファイル読込に失敗しました'));
        reader.onload = () => {
            const buf = reader.result;
            const bytes = new Uint8Array(buf);
            // ZIPをそのまま選んだ場合
            if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) {
                reject(new Error('ZIPのままでは読めません。解凍して中のCSVを選んでください。'));
                return;
            }
            try {
                let utf8 = '';
                let sjis = '';
                try { utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf); } catch (e) { utf8 = ''; }
                try { sjis = new TextDecoder('shift-jis', { fatal: false }).decode(buf); } catch (e) { sjis = ''; }
                // BOM付きUTF-8は優先
                if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
                    resolve(utf8.replace(/^\uFEFF/, ''));
                    return;
                }
                const sUtf = window.scoreCsvDecodedText_(utf8);
                const sSjis = window.scoreCsvDecodedText_(sjis);
                resolve((sUtf >= sSjis ? utf8 : sjis).replace(/^\uFEFF/, ''));
            } catch (e) {
                reject(e);
            }
        };
        reader.readAsArrayBuffer(file);
    });
};

window.refreshFertilizerCatalogStats = async function () {
    const el = document.getElementById('fertCatalogStats');
    if (!el) return;
    try {
        const res = await callGAS('getFertilizerCatalogStats', {});
        el.textContent = 'カタログ件数: ' + ((res && res.count) || 0).toLocaleString() + ' 件';
    } catch (e) {
        el.textContent = 'カタログ件数: 取得失敗';
    }
};

window.refreshPesticideCatalogStats = async function () {
    const el = document.getElementById('pestCatalogStats');
    if (!el) return;
    try {
        const res = await callGAS('getPesticideCatalogStats', {});
        el.textContent = 'カタログ件数: ' + ((res && res.count) || 0).toLocaleString() + ' 件';
    } catch (e) {
        el.textContent = 'カタログ件数: 取得失敗';
    }
};

/** 農薬・肥料カタログ更新を独立に裏で走らせるためのジョブ状態 */
window._catalogJobs = {
    pesticide: { running: false, state: 'idle', text: '' },
    fertilizer: { running: false, state: 'idle', text: '' }
};

window.yieldToUi_ = function () {
    return new Promise(resolve => setTimeout(resolve, 0));
};

window.ensureCatalogJobDock_ = function () {
    let dock = document.getElementById('catalogJobDock');
    if (!dock) {
        dock = document.createElement('div');
        dock.id = 'catalogJobDock';
        dock.style.cssText = [
            'display:none',
            'position:fixed',
            'right:12px',
            'bottom:12px',
            'z-index:12000',
            'width:min(380px,92vw)',
            'background:#fff',
            'border:1px solid #90caf9',
            'border-radius:10px',
            'box-shadow:0 8px 28px rgba(0,0,0,.18)',
            'padding:12px 14px',
            'font-size:12px',
            'color:#333',
            'line-height:1.45'
        ].join(';');
        document.body.appendChild(dock);
    }
    window.renderCatalogJobDock_();
    return dock;
};

window.renderCatalogJobDock_ = function () {
    const dock = document.getElementById('catalogJobDock');
    if (!dock) return;
    const jobs = window._catalogJobs;
    const labels = { pesticide: '農薬カタログ', fertilizer: '肥料カタログ' };
    const kinds = ['pesticide', 'fertilizer'];
    const visible = kinds.some(k => {
        const j = jobs[k];
        return j && (j.running || j.state === 'done' || j.state === 'error');
    });
    if (!visible) {
        dock.style.display = 'none';
        dock.innerHTML = '';
        return;
    }
    const rows = kinds.map(k => {
        const j = jobs[k];
        if (!j || (j.state === 'idle' && !j.running)) return '';
        const color = j.state === 'error' ? '#c62828' : (j.state === 'done' ? '#2e7d32' : '#1565c0');
        const mark = j.state === 'error' ? '✗' : (j.state === 'done' ? '✓' : '…');
        const pct = Math.max(0, Math.min(100, Math.round((Number(j.ratio) || 0) * 100)));
        const bar = (j.state === 'running' || j.state === 'done')
            ? `<div style="margin-top:6px;height:10px;background:#e3f2fd;border-radius:99px;overflow:hidden;">
               <div style="height:100%;width:${pct}%;background:${color};"></div>
             </div>
             <div style="font-size:11px;color:${color};margin-top:2px;font-weight:bold;">${pct}%</div>`
            : '';
        return `<div style="margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid #e3f2fd;">
          <div style="font-weight:bold;color:${color};">${mark} ${labels[k]}</div>
          <div style="color:#555;margin-top:2px;">${String(j.text || '').replace(/</g, '&lt;')}</div>
          ${bar}
        </div>`;
    }).join('');
    const canDismiss = kinds.every(k => {
        const j = jobs[k];
        return !j.running && (j.state === 'idle' || j.state === 'done' || j.state === 'error');
    });
    dock.style.display = 'block';
    dock.innerHTML =
        `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <div style="font-weight:bold;color:#0d47a1;font-size:13px;">カタログ更新（裏で実行中）</div>
          ${canDismiss ? '<button type="button" onclick="dismissCatalogJobDock_()" style="border:none;background:#eee;border-radius:4px;padding:4px 8px;cursor:pointer;font-size:11px;">閉じる</button>' : '<span style="font-size:11px;color:#888;">他の操作OK</span>'}
        </div>` + rows +
        `<div style="font-size:11px;color:#666;">農薬と肥料は同時に更新できます。画面を閉じず他の作業を続けてください。</div>`;
};

window.dismissCatalogJobDock_ = function () {
    ['pesticide', 'fertilizer'].forEach(k => {
        const j = window._catalogJobs[k];
        if (j && !j.running) {
            j.state = 'idle';
            j.text = '';
        }
    });
    window.renderCatalogJobDock_();
};

window.paintCatalogUploadBar_ = function (kind, ratio, state) {
    const prefix = kind === 'pesticide' ? 'pest' : 'fert';
    const box = document.getElementById(prefix + 'CatalogUploadBar');
    const fill = document.getElementById(prefix + 'CatalogUploadBarFill');
    const label = document.getElementById(prefix + 'CatalogUploadBarLabel');
    if (!box || !fill) return;
    if (!state || state === 'idle') {
        box.style.display = 'none';
        return;
    }
    const pct = Math.max(0, Math.min(100, Math.round((Number(ratio) || 0) * 100)));
    const color = state === 'error' ? '#c62828' : (state === 'done' ? '#2e7d32' : '#1565c0');
    box.style.display = 'block';
    fill.style.width = pct + '%';
    fill.style.background = color;
    if (label) {
        label.style.color = color;
        label.textContent = pct + '%';
    }
};

window.setCatalogJobProgress_ = function (kind, text, state, ratio) {
    const job = window._catalogJobs[kind];
    if (!job) return;
    job.text = text || '';
    job.state = state || (job.running ? 'running' : job.state);
    job.running = job.state === 'running';
    if (typeof ratio === 'number' && isFinite(ratio)) job.ratio = Math.max(0, Math.min(1, ratio));
    if (job.state === 'done') job.ratio = 1;
    if (job.state === 'running' && job.ratio == null) job.ratio = 0;
    window.ensureCatalogJobDock_();
    const statusId = kind === 'pesticide' ? 'pestCatalogUploadStatus' : 'fertCatalogUploadStatus';
    const statusEl = document.getElementById(statusId);
    if (statusEl) statusEl.textContent = text || '';
    window.paintCatalogUploadBar_(kind, job.ratio, job.state);
    window.syncCatalogUploadButtons_();
};

window.syncCatalogUploadButtons_ = function () {
    const pestBtn = document.getElementById('pestCatalogUploadBtn');
    if (pestBtn) {
        const run = !!(window._catalogJobs.pesticide && window._catalogJobs.pesticide.running);
        pestBtn.disabled = run;
        pestBtn.style.opacity = run ? '0.65' : '1';
        pestBtn.textContent = run ? '農薬カタログ更新中（裏で実行）...' : 'カタログを更新（全置換・裏で実行）';
    }
    const fertBtn = document.getElementById('fertCatalogUploadBtn');
    if (fertBtn) {
        const run = !!(window._catalogJobs.fertilizer && window._catalogJobs.fertilizer.running);
        fertBtn.disabled = run;
        fertBtn.style.opacity = run ? '0.65' : '1';
        fertBtn.textContent = run ? '肥料カタログ更新中（裏で実行）...' : 'カタログを更新（全置換・裏で実行）';
    }
};

window.uploadCatalogChunks_ = async function (actionName, rows, onProgress, opts) {
    opts = opts || {};
    const CHUNK = opts.chunkSize || 250;
    const ratioBase = opts.ratioBase || 0;
    const ratioSpan = opts.ratioSpan == null ? 1 : opts.ratioSpan;
    let lastRes = null;
    let nextRow = 2;
    for (let i = 0; i < rows.length; i += CHUNK) {
        const chunk = rows.slice(i, i + CHUNK);
        const done = Math.min(i + chunk.length, rows.length);
        const msg = '書き込み中... ' + done.toLocaleString() + ' / ' + rows.length.toLocaleString();
        const ratio = ratioBase + ratioSpan * (rows.length ? done / rows.length : 1);
        if (typeof onProgress === 'function') onProgress(msg, ratio);
        else if (onProgress && onProgress.textContent !== undefined) onProgress.textContent = msg;
        lastRes = await callGAS(actionName, {
            rows: chunk,
            clearFirst: i === 0,
            startRow: nextRow,
            flush: done >= rows.length,
            userName: currentUser
        });
        if (lastRes && lastRes.nextRow) nextRow = lastRes.nextRow;
        else nextRow += chunk.length;
        await window.yieldToUi_();
    }
    return lastRes;
};

window.buildFertilizerItemsFromCsvRows_ = function (csvRows) {
    const mapped = [];
    const seen = {};
    (csvRows || []).forEach(r => {
        const name = window.findCsvCol_(r, [
            '肥料名称', '肥料名', '銘柄名', '銘柄', '肥料の名称', 'FertilizerName', '名称'
        ]);
        const manufacturer = window.findCsvCol_(r, [
            '生産業者の氏名又は名称', '生産業者氏名又は名称', '生産業者名', '生産業者',
            '輸入業者の氏名又は名称', '輸入業者氏名又は名称', '輸入業者名', '輸入業者',
            '届出業者の氏名又は名称', '届出業者氏名又は名称', '届出業者名', '届出業者',
            '氏名又は名称', '肥料業者名称', '肥料業者名', '業者名称', '業者名', '会社名', '製造メーカー', 'メーカー', 'SupplierName'
        ]);
        const fertilizerType = window.findCsvCol_(r, [
            '肥料の種類', '肥料種類名称', '肥料種類名', '種類名称', 'FertilizerTypeName', '肥料種類', '種類'
        ]);
        const regNumber = window.findCsvCol_(r, [
            '登録番号', '肥料登録番号', 'RegistrationNumberForReport', 'RegistrationNumber', '登録No'
        ]);

        // 窒素 (N): 全量 → アンモニア性 → 硝酸性
        let nitrogen = window.findCsvCol_(r, ['窒素全量', '窒素全量(%)', '窒素', 'TN', '保証窒素']);
        if (!nitrogen) nitrogen = window.findCsvCol_(r, ['アンモニア性窒素', 'アンモニア性窒素(%)', 'AN']);
        if (!nitrogen) nitrogen = window.findCsvCol_(r, ['硝酸性窒素', '硝酸性窒素(%)', 'NN']);

        // りん酸 (P): 全量 → 水溶性 → く溶性 → 可溶性
        let phosphate = window.findCsvCol_(r, ['りん酸全量', 'リン酸全量', 'りん酸全量(%)', 'リン酸全量(%)', 'りん酸', 'リン酸', 'TP']);
        if (!phosphate) phosphate = window.findCsvCol_(r, ['水溶性りん酸', '水溶性リン酸', '水溶性りん酸(%)', 'WP', 'IWP']);
        if (!phosphate) phosphate = window.findCsvCol_(r, ['く溶性りん酸', 'く溶性リン酸', 'く溶性りん酸(%)', 'CP']);
        if (!phosphate) phosphate = window.findCsvCol_(r, ['可溶性りん酸', '可溶性リン酸', 'SP']);

        // 加里 (K): 全量 → 水溶性 → く溶性
        let potash = window.findCsvCol_(r, ['加里全量', 'カリ全量', '加里全量(%)', 'カリ全量(%)', '加里', 'カリ', 'TK']);
        if (!potash) potash = window.findCsvCol_(r, ['水溶性加里', '水溶性カリ', '水溶性加里(%)', '水溶性カリ(%)', 'WK']);
        if (!potash) potash = window.findCsvCol_(r, ['く溶性加里', 'く溶性カリ', 'く溶性加里(%)', 'CK']);

        // 微量要素・原料・副成分
        const extras = [];
        const rawMaterials = window.findCsvCol_(r, ['原料の種類', '原料', '主原料']);
        if (rawMaterials) extras.push('原料: ' + rawMaterials);

        const colorMat = window.findCsvCol_(r, ['材料の種類', '着色材', '着色剤']);
        if (colorMat) extras.push('着色材: ' + colorMat);

        const elementDefs = [
            ['苦土', ['苦土', 'SMG', 'CMG', 'WMG', '水溶性苦土', 'く溶性苦土']],
            ['石灰', ['石灰', 'SCa', 'アルカリ分', 'アルカリ']],
            ['ほう素', ['ほう素', 'ホウ素', 'CB', 'WB', '水溶性ほう素']],
            ['マンガン', ['マンガン', 'SMN', 'WMN', '水溶性マンガン']],
            ['けい酸', ['けい酸', 'ケイ酸', 'SSI']],
            ['鉄', ['鉄', 'SFe', 'WFe']],
            ['亜鉛', ['亜鉛', 'SZn', 'WZn']],
            ['銅', ['銅', 'SCu', 'WCu']],
            ['モリブデン', ['モリブデン', 'SMo']]
        ];
        elementDefs.forEach(def => {
            const val = window.findCsvCol_(r, def[1]);
            if (val) extras.push(def[0] + ': ' + val);
        });

        // 正味重量・荷姿
        const weight = window.findCsvCol_(r, ['正味重量', '重量', '容量', '正味容量', '荷姿']);

        if (!name) return;
        const item = {
            name,
            fertilizerType: fertilizerType || '',
            nitrogen: nitrogen || '',
            phosphate: phosphate || '',
            potash: potash || '',
            components: extras.join(' ／ '),
            volume: weight || '',
            manufacturer: manufacturer || '',
            regNumber: regNumber || '',
            note: ''
        };
        const key = (regNumber || name) + '\t' + (manufacturer || '');
        if (seen[key]) return;
        seen[key] = true;
        mapped.push(item);
    });
    return mapped;
};

window.uploadFertilizerCatalogFromCsv = async function () {
    if (window._catalogJobs.fertilizer && window._catalogJobs.fertilizer.running) {
        customAlert('肥料カタログの更新が既に進行中です。右下の進捗を確認してください。');
        return;
    }
    const fileInput = document.getElementById('fertCsvFile');
    if (!fileInput || !fileInput.files || !fileInput.files[0]) {
        customAlert('肥料登録銘柄CSVを選択してください');
        return;
    }
    if (!await customConfirm('カタログをこのCSVで全置換しますか？\n（肥料マスタ本体は消えません）\n裏で実行するので、開始後は他の操作ができます。')) return;
    const file = fileInput.files[0];
    window.setCatalogJobProgress_('fertilizer', 'CSV読込中...', 'running');
    // 裏で実行（awaitしない）ので、農薬アップロードや他操作と並行できる
    (async () => {
        try {
            await window.yieldToUi_();
            const text = await window.readFileAsTextSmart_(file);
            await window.yieldToUi_();
            const csvRows = window.parseCsvTextFlexible_(text);
            window.setCatalogJobProgress_('fertilizer', '変換中... ' + csvRows.length.toLocaleString() + ' 行', 'running');
            await window.yieldToUi_();
            const items = window.buildFertilizerItemsFromCsvRows_(csvRows);
            if (!items.length) {
                const headers = (csvRows && csvRows._csvHeaders) ? csvRows._csvHeaders.slice(0, 12).join(' / ') : '(なし)';
                window.setCatalogJobProgress_(
                    'fertilizer',
                    '有効な行がありません。列: ' + headers + '（ZIPのまま・文字化けの可能性）',
                    'error'
                );
                customAlert('有効な行がありません。\n\n読み取った列名:\n' + headers + '\n\n・ZIPは解凍してCSVを選んでください\n・公式の「登録データCSV」を選んでいるか確認してください');
                return;
            }
            const res = await window.uploadCatalogChunks_('importFertilizerCatalogChunk', items, (msg, ratio) => {
                window.setCatalogJobProgress_('fertilizer', msg, 'running', ratio);
            }, { chunkSize: 1500, ratioBase: 0.15, ratioSpan: 0.85 });
            const count = ((res && res.count) || items.length).toLocaleString();
            window.setCatalogJobProgress_('fertilizer', '完了: ' + count + ' 件', 'done');
            await refreshFertilizerCatalogStats();
        } catch (e) {
            window.setCatalogJobProgress_('fertilizer', '失敗: ' + (e.message || e), 'error');
        }
    })();
};

window._fertCatalogHits = [];

window.searchFertilizerCatalogUi = async function () {
    const area = document.getElementById('fertCatalogSearchResult');
    if (!area) return;
    const q = (document.getElementById('fertCatSearchQ')?.value || '').trim();
    const maker = (document.getElementById('fertCatSearchMaker')?.value || '').trim();
    if (!q && !maker) {
        customAlert('肥料名またはメーカーを入力してください');
        return;
    }
    const searchLoad = window.AppLoading ? AppLoading.inline(area, { label: '肥料カタログを検索中...', detail: '最大50件を取得します', delay: 0 }) : null;
    if (!searchLoad) area.innerHTML = '<div style="padding:8px;color:#2e7d32;">検索中...</div>';
    try {
        const res = await callGAS('searchFertilizerCatalog', { q, maker, limit: 50 });
        if (searchLoad) searchLoad.done();
        window._fertCatalogHits = (res && res.items) || [];
        if (!window._fertCatalogHits.length) {
            area.innerHTML = '<div style="color:#888;">該当なし。カタログ未取込か、キーワードを変えてください。</div>';
            return;
        }
        const note = (res.truncated ? '（上位のみ表示）' : '') +
            ' ／ カタログ全体 ' + ((res.totalCatalog || 0).toLocaleString()) + ' 件';
        const rowsHtml = window._fertCatalogHits.map((it, idx) => {
            const npk = [it.nitrogen, it.phosphate, it.potash].filter(Boolean).join('-') || '-';
            const label = `${it.name} ／ ${it.manufacturer || '-'} ／ ${it.fertilizerType || '-'} ／ NPK ${npk}`;
            return `<label style="display:flex;gap:6px;align-items:flex-start;padding:4px 0;border-bottom:1px solid #c8e6c9;cursor:pointer;">
              <input type="checkbox" class="fertCatHitCheck" data-idx="${idx}" style="margin-top:3px;">
              <span style="line-height:1.35;">${String(label).replace(/</g, '&lt;')}</span>
            </label>`;
        }).join('');
        area.innerHTML =
            `<div style="font-weight:bold;color:#1b5e20;margin-bottom:6px;">${window._fertCatalogHits.length} 件 ${note}</div>` +
            `<div style="max-height:220px;overflow:auto;background:#fff;border:1px solid #a5d6a7;border-radius:6px;padding:8px;margin-bottom:8px;">${rowsHtml}</div>` +
            `<button type="button" onclick="addSelectedFertilizerFromCatalog()" style="width:100%;background:#c62828;color:#fff;border:none;border-radius:4px;padding:10px;font-weight:bold;cursor:pointer;">選択した肥料をマスタへ登録</button>`;
    } catch (e) {
        if (searchLoad) searchLoad.done();
        area.innerHTML = '';
        customAlert(e.message || e);
    }
};

window.addSelectedFertilizerFromCatalog = async function () {
    const checks = Array.from(document.querySelectorAll('.fertCatHitCheck'));
    const rows = [];
    checks.forEach(cb => {
        if (!cb.checked) return;
        const idx = parseInt(cb.getAttribute('data-idx'), 10);
        const row = window._fertCatalogHits[idx];
        if (row) rows.push(row);
    });
    if (!rows.length) {
        customAlert('登録する行を選択してください');
        return;
    }
    if (!await customConfirm(rows.length + ' 件を肥料マスタへ登録しますか？')) return;
    try {
        const res = await callGAS('importFertilizerMasterRows', { rows, userName: currentUser });
        pdlFertilizers = (res && res.fertilizers) || pdlFertilizers;
        localStorage.removeItem('pMapAdminInitData');
        localStorage.removeItem('passionMapInitData');
        customAlert(`登録完了: ${res.added || 0} 件追加 / ${res.skipped || 0} 件スキップ`);
        window._fertilizerMasterActiveTab = 'registered';
        openMasterDetail('fertilizer');
    } catch (e) {
        customAlert('登録に失敗しました: ' + (e.message || e));
    }
};

window.bindCsvColumns_ = function (sample, fieldAliases) {
    const keys = Object.keys(sample || {}).filter(k => k && String(k).charAt(0) !== '_');
    const norm = keys.map(k => ({ k: k, n: String(k).replace(/\s/g, '') }));
    const out = {};
    Object.keys(fieldAliases || {}).forEach(field => {
        const aliases = fieldAliases[field] || [];
        let found = '';
        for (let a = 0; a < aliases.length && !found; a++) {
            const alias = aliases[a];
            const aliasN = String(alias).replace(/\s/g, '');
            for (let i = 0; i < norm.length; i++) {
                if (norm[i].k === alias || (aliasN && norm[i].n.indexOf(aliasN) >= 0)) {
                    found = norm[i].k;
                    break;
                }
            }
        }
        out[field] = found;
    });
    return out;
};

window.csvCol_ = function (row, map, field) {
    const key = map && map[field];
    return key ? String(row[key] == null ? '' : row[key]).trim() : '';
};

window.buildPesticideItemsFromFamicFiles_ = async function (baseFile, applyFiles, onProgress) {
    const report = (msg, ratio) => { if (typeof onProgress === 'function') onProgress(msg, ratio); };
    report('基本部CSV読込中...', 0.02);
    await window.yieldToUi_();
    const baseText = await window.readFileAsTextSmart_(baseFile);
    await window.yieldToUi_();
    report('基本部解析中...', 0.06);
    const baseRows = window.parseCsvTextFlexible_(baseText);
    const baseCols = window.bindCsvColumns_(baseRows[0], {
        reg: ['登録番号', '農薬登録番号'],
        name: ['農薬の名称', '農薬名'],
        activeIngredient: ['有効成分'],
        manufacturer: ['登録を有する者の名称', '登録を有する者', '製造メーカー', '会社名']
    });
    const baseMap = {};
    for (let i = 0; i < baseRows.length; i++) {
        const r = baseRows[i];
        const reg = window.csvCol_(r, baseCols, 'reg');
        if (!reg) continue;
        baseMap[reg] = {
            regNumber: reg,
            name: window.csvCol_(r, baseCols, 'name'),
            activeIngredient: window.csvCol_(r, baseCols, 'activeIngredient'),
            manufacturer: window.csvCol_(r, baseCols, 'manufacturer')
        };
        if (i > 0 && i % 8000 === 0) {
            report('基本部突合準備... ' + i.toLocaleString() + ' / ' + baseRows.length.toLocaleString(), 0.06 + 0.06 * (i / baseRows.length));
            await window.yieldToUi_();
        }
    }
    let applyRows = [];
    for (let i = 0; i < applyFiles.length; i++) {
        report('適用部CSV読込中... (' + (i + 1) + '/' + applyFiles.length + ')', 0.12 + 0.06 * ((i + 1) / applyFiles.length));
        await window.yieldToUi_();
        const t = await window.readFileAsTextSmart_(applyFiles[i]);
        await window.yieldToUi_();
        applyRows = applyRows.concat(window.parseCsvTextFlexible_(t));
        await window.yieldToUi_();
    }
    report('適用部突合中... ' + applyRows.length.toLocaleString() + ' 行', 0.2);
    const applyCols = window.bindCsvColumns_(applyRows[0], {
        reg: ['登録番号', '農薬登録番号'],
        name: ['農薬の名称', '農薬名'],
        cropName: ['作物名', '適用作物'],
        targetPest: ['適用病害虫名', '適用病害虫', '適用雑草名'],
        dilution: ['希釈倍数', '希釈倍率'],
        usageAmount: ['使用量'],
        usageCount: ['本剤の使用回数', '使用回数'],
        usageMethod: ['使用方法'],
        useTimingText: ['使用時期']
    });
    const seen = {};
    const joined = [];
    const totalApply = applyRows.length || 1;
    for (let i = 0; i < applyRows.length; i++) {
        const r = applyRows[i];
        const reg = window.csvCol_(r, applyCols, 'reg');
        const base = baseMap[reg] || {};
        const name = base.name || window.csvCol_(r, applyCols, 'name');
        if (!name) continue;
        const useTimingText = window.csvCol_(r, applyCols, 'useTimingText');
        const item = {
            name: name,
            activeIngredient: base.activeIngredient || '',
            volume: '',
            manufacturer: base.manufacturer || '',
            cropName: window.csvCol_(r, applyCols, 'cropName'),
            targetPest: window.csvCol_(r, applyCols, 'targetPest'),
            dilution: window.csvCol_(r, applyCols, 'dilution'),
            usageAmount: window.csvCol_(r, applyCols, 'usageAmount'),
            usageCount: window.csvCol_(r, applyCols, 'usageCount'),
            usageMethod: window.csvCol_(r, applyCols, 'usageMethod'),
            phiDays: window.extractPhiDaysFromTiming_(useTimingText),
            useTimingText: useTimingText,
            regNumber: reg || '',
            note: ''
        };
        if (!item.dilution && item.usageAmount) item.dilution = item.usageAmount;
        const key = [item.regNumber || item.name, item.cropName, item.targetPest, item.dilution, item.useTimingText].join('\t');
        if (seen[key]) continue;
        seen[key] = true;
        joined.push(item);
        if (i > 0 && i % 8000 === 0) {
            report('適用部突合中... ' + i.toLocaleString() + ' / ' + applyRows.length.toLocaleString(), 0.2 + 0.15 * (i / totalApply));
            await window.yieldToUi_();
        }
    }
    report('書き込みの準備完了... ' + joined.length.toLocaleString() + ' 件', 0.35);
    return joined;
};

window.uploadPesticideCatalogFromCsv = async function () {
    if (window._catalogJobs.pesticide && window._catalogJobs.pesticide.running) {
        customAlert('農薬カタログの更新が既に進行中です。右下の進捗を確認してください。');
        return;
    }
    const baseInput = document.getElementById('famicBaseCsv');
    const applyInput = document.getElementById('famicApplyCsv');
    if (!baseInput || !baseInput.files || !baseInput.files[0]) {
        customAlert('登録基本部CSVを選択してください');
        return;
    }
    if (!applyInput || !applyInput.files || !applyInput.files.length) {
        customAlert('登録適用部CSVを1つ以上選択してください');
        return;
    }
    if (!await customConfirm('農薬カタログをこのCSVで全置換しますか？\n（農薬マスタ本体は消えません）\n裏で実行するので、開始後は肥料カタログ更新や他の操作ができます。')) return;
    const baseFile = baseInput.files[0];
    const applyFiles = Array.from(applyInput.files);
    if (window._catalogJobs.pesticide) window._catalogJobs.pesticide.ratio = 0;
    window.setCatalogJobProgress_('pesticide', 'CSV読込・突合中...', 'running', 0);
    (async () => {
        try {
            const items = await window.buildPesticideItemsFromFamicFiles_(baseFile, applyFiles, (msg, ratio) => {
                window.setCatalogJobProgress_('pesticide', msg, 'running', ratio);
            });
            if (!items.length) {
                window.setCatalogJobProgress_('pesticide', '有効な行がありません', 'error');
                return;
            }
            const res = await window.uploadCatalogChunks_('importPesticideCatalogChunk', items, (msg, ratio) => {
                window.setCatalogJobProgress_('pesticide', msg, 'running', ratio);
            }, { chunkSize: 1500, ratioBase: 0.35, ratioSpan: 0.65 });
            const count = ((res && res.count) || items.length).toLocaleString();
            window.setCatalogJobProgress_('pesticide', '完了: ' + count + ' 件', 'done');
            await refreshPesticideCatalogStats();
        } catch (e) {
            window.setCatalogJobProgress_('pesticide', '失敗: ' + (e.message || e), 'error');
        }
    })();
};

window._pestCatalogHits = [];

window.searchPesticideCatalogUi = async function () {
    const area = document.getElementById('pestCatalogSearchResult');
    if (!area) return;
    const q = (document.getElementById('pestCatSearchQ')?.value || '').trim();
    const crop = (document.getElementById('pestCatSearchCrop')?.value || '').trim();
    if (!q && !crop) {
        customAlert('農薬名または作物名を入力してください');
        return;
    }
    const searchLoad = window.AppLoading ? AppLoading.inline(area, { label: '農薬カタログを検索中...', detail: '最大50件を取得します', delay: 0 }) : null;
    if (!searchLoad) area.innerHTML = '<div style="padding:8px;color:#2e7d32;">検索中...</div>';
    try {
        const res = await callGAS('searchPesticideCatalog', { q, crop, limit: 50 });
        if (searchLoad) searchLoad.done();
        window._pestCatalogHits = (res && res.items) || [];
        if (!window._pestCatalogHits.length) {
            const msg = (res && res.message) || '該当なし。カタログ未取込か、キーワードを変えてください。';
            area.innerHTML = '<div style="color:#888; line-height:1.45;">' + String(msg).replace(/</g, '&lt;') + '</div>';
            return;
        }
        const note = (res.truncated ? '（上位のみ表示）' : '') +
            ' ／ カタログ全体 ' + ((res.totalCatalog || 0).toLocaleString()) + ' 件';
        const rowsHtml = window._pestCatalogHits.map((it, idx) => {
            const label = `${it.name} ／ ${it.cropName || '-'} ／ ${it.dilution || '-'} ／ ${it.phiDays !== '' && it.phiDays != null ? it.phiDays + '日前' : (it.useTimingText || '-')}`;
            return `<label style="display:flex;gap:6px;align-items:flex-start;padding:4px 0;border-bottom:1px solid #c8e6c9;cursor:pointer;">
              <input type="checkbox" class="pestCatHitCheck" data-idx="${idx}" style="margin-top:3px;">
              <span style="line-height:1.35;">${String(label).replace(/</g, '&lt;')}</span>
            </label>`;
        }).join('');
        area.innerHTML =
            `<div style="font-weight:bold;color:#1b5e20;margin-bottom:6px;">${window._pestCatalogHits.length} 件 ${note}</div>` +
            `<div style="max-height:220px;overflow:auto;background:#fff;border:1px solid #a5d6a7;border-radius:6px;padding:8px;margin-bottom:8px;">${rowsHtml}</div>` +
            `<button type="button" onclick="addSelectedPesticideFromCatalog()" style="width:100%;background:#c62828;color:#fff;border:none;border-radius:4px;padding:10px;font-weight:bold;cursor:pointer;">選択した農薬をマスタへ登録</button>`;
    } catch (e) {
        if (searchLoad) searchLoad.done();
        area.innerHTML = '';
        customAlert(e.message || e);
    }
};

window.addSelectedPesticideFromCatalog = async function () {
    const checks = Array.from(document.querySelectorAll('.pestCatHitCheck'));
    const rows = [];
    checks.forEach(cb => {
        if (!cb.checked) return;
        const idx = parseInt(cb.getAttribute('data-idx'), 10);
        const row = window._pestCatalogHits[idx];
        if (row) rows.push(row);
    });
    if (!rows.length) {
        customAlert('登録する行を選択してください');
        return;
    }
    if (!await customConfirm(rows.length + ' 件を農薬マスタへ登録しますか？')) return;
    try {
        const res = await callGAS('importPesticideMasterRows', { rows, userName: currentUser });
        pdlPesticides = (res && res.pesticides) || pdlPesticides;
        localStorage.removeItem('pMapAdminInitData');
        localStorage.removeItem('passionMapInitData');
        customAlert(`登録完了: ${res.added || 0} 件追加 / ${res.skipped || 0} 件スキップ`);
        window._pesticideMasterActiveTab = 'registered';
        openMasterDetail('pesticide');
    } catch (e) {
        customAlert('登録に失敗しました: ' + (e.message || e));
    }
};

window.openEditContainerMaster = (encoded) => {
    const v = JSON.parse(decodeURIComponent(encoded || '%7B%7D'));
    const name = String(v.name || '').replace(/"/g, '&quot;');
    const crop = String(v.crop || (Array.isArray(v.crops) && v.crops[0]) || v.cropName || '');
    const contentUnit = String(v.contentUnit || '').replace(/"/g, '&quot;');
    const contentQty = (v.contentQty !== '' && v.contentQty != null) ? String(v.contentQty) : '';
    const cropOpts = (pdlCrops || []).map(c => {
        const n = c.name || c;
        const sel = String(n) === String(crop) ? ' selected' : '';
        return `<option value="${String(n).replace(/"/g, '&quot;')}"${sel}>${n}</option>`;
    }).join('');
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#2e7d32; font-size:15px; border-bottom:2px solid #4CAF50; padding-bottom:5px;">✏️ コンテナマスタの編集</h4>
            <input type="hidden" id="edit_container_original_name" value="${name}">
            <input type="hidden" id="edit_container_original_crop" value="${String(crop).replace(/"/g, '&quot;')}">
            <label class="form-label">コンテナ種類</label>
            <input type="text" id="edit_container_name" class="form-input" value="${name}">
            <label class="form-label">品目（必須）</label>
            <select id="edit_container_crop" class="form-input"><option value="">選択してください</option>${cropOpts}</select>
            <div style="font-size:11px; color:#666; margin-bottom:8px;">※共通設定はありません。品目ごとに内容個数を登録してください。</div>
            <div style="display:flex; gap:10px;">
                <div style="flex:1;">
                    <label class="form-label">内容単位</label>
                    <select id="edit_container_content_unit" class="form-input">${typeof buildContentUnitOptionsHtml === 'function' ? buildContentUnitOptionsHtml(contentUnit) : `<option value="${contentUnit}">${contentUnit}</option>`}</select>
                </div>
                <div style="flex:1;">
                    <label class="form-label">内容個数</label>
                    <input type="number" id="edit_container_content_qty" class="form-input" value="${contentQty}" placeholder="例: 10" min="0" step="any">
                </div>
            </div>
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('container', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('container')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('container', editHtml);
};

window.isWorkCropCommonKey_ = (val) => {
    const s = String(val || '').trim();
    if (!s) return false;
    return s === '__common__' || s === '共通' || s === 'すべて' || s === '全て' || s === '全作物' || s === '全対象';
};

window.applyWorkCropsCommonExclusive_ = (prefix, changedEl) => {
    const cbs = Array.from(document.querySelectorAll('.' + prefix + '_crop_cb'));
    if (!cbs.length) return;
    if (changedEl && changedEl.checked) {
        const pickCommon = window.isWorkCropCommonKey_(changedEl.value);
        cbs.forEach(cb => {
            if (cb === changedEl) return;
            if (pickCommon) cb.checked = false;
            else if (window.isWorkCropCommonKey_(cb.value)) cb.checked = false;
        });
    }
    if (!cbs.some(cb => cb.checked)) {
        const commonCb = cbs.find(cb => window.isWorkCropCommonKey_(cb.value));
        if (commonCb) commonCb.checked = true;
    }
};

/** 作物名マルチ選択（チェックボックス群）のHTML生成 */
window.buildWorkCropsCheckboxesHtml = (prefix, selectedCropsArray = []) => {
    const crops = (typeof pdlCrops !== 'undefined' && Array.isArray(pdlCrops))
        ? pdlCrops.map(c => String((c && c.name) || '').trim()).filter(Boolean).filter(c => !window.isWorkCropCommonKey_(c))
        : [];
    let normSelected = Array.isArray(selectedCropsArray) ? selectedCropsArray : String(selectedCropsArray || '').split(/[,、]/).map(s => s.trim()).filter(Boolean);
    const hasReal = normSelected.some(c => c && !window.isWorkCropCommonKey_(c));
    if (hasReal) normSelected = normSelected.filter(c => !window.isWorkCropCommonKey_(c));
    const isCommonChecked = !hasReal && (normSelected.length === 0 || normSelected.some(c => window.isWorkCropCommonKey_(c)));

    let html = `<div id="${prefix}_crops_container" style="display:flex; flex-wrap:wrap; gap:8px; padding:10px; background:#fafafa; border:1px solid #ddd; border-radius:6px; margin-bottom:10px;">`;

    html += `
        <label style="display:inline-flex; align-items:center; gap:4px; font-size:13px; font-weight:bold; background:${isCommonChecked ? '#e3f2fd' : '#fff'}; border:1px solid ${isCommonChecked ? '#2196F3' : '#ccc'}; padding:4px 10px; border-radius:15px; cursor:pointer;">
            <input type="checkbox" class="${prefix}_crop_cb" value="__common__" ${isCommonChecked ? 'checked' : ''} onchange="onWorkCropsChange('${prefix}', this)"> 🌐 共通
        </label>
    `;

    crops.forEach(cName => {
        const checked = normSelected.includes(cName);
        html += `
            <label style="display:inline-flex; align-items:center; gap:4px; font-size:13px; background:${checked ? '#e8f5e9' : '#fff'}; border:1px solid ${checked ? '#4CAF50' : '#ccc'}; padding:4px 10px; border-radius:15px; cursor:pointer;">
                <input type="checkbox" class="${prefix}_crop_cb" value="${String(cName).replace(/"/g, '&quot;')}" ${checked ? 'checked' : ''} onchange="onWorkCropsChange('${prefix}', this)"> 🌱 ${cName}
            </label>
        `;
    });

    html += `</div>
      <div style="font-size:11px; color:#666; margin-top:6px; line-height:1.4;">個別作物は複数選択可。「共通」と個別作物は同時に選べません。</div>`;
    return html;
};

/** 選択されている作物一覧の取得 */
window.getSelectedWorkCrops = (prefix) => {
    const cbs = document.querySelectorAll(`.${prefix}_crop_cb:checked`);
    let list = Array.from(cbs).map(cb => cb.value).filter(Boolean);
    const hasReal = list.some(c => !window.isWorkCropCommonKey_(c));
    if (hasReal) list = list.filter(c => !window.isWorkCropCommonKey_(c));
    else if (list.some(c => window.isWorkCropCommonKey_(c))) list = ['__common__'];
    return list.length ? list : ['__common__'];
};

/** コンテナマスタ用：共通以外の品目名だけ返す（空＝全品目） */
window.collectContainerLinkedCrops = (prefix) => {
    const selected = getSelectedWorkCrops(prefix);
    return selected.filter(c => c && c !== '__common__' && c !== '共通');
};

/** 作物選択が変更された時にタブおよび詳細作業エリアを自動更新する */
window.onWorkCropsChange = (prefix, changedEl) => {
    window.applyWorkCropsCommonExclusive_(prefix, changedEl || null);
    const selected = getSelectedWorkCrops(prefix);
    const tabsBox = document.getElementById(`${prefix}_crop_tabs`);
    if (!tabsBox) return;

    let activeTab = tabsBox.getAttribute('data-active-tab') || '__common__';
    if (!selected.includes(activeTab)) {
        activeTab = selected[0] || '__common__';
    }

    let tabsHtml = selected.map(cKey => {
        const label = cKey === '__common__' ? '🌐 共通' : `🌱 ${cKey}`;
        const isActive = (cKey === activeTab);
        return `
            <button type="button" onclick="switchWorkCropTab('${prefix}', '${String(cKey).replace(/'/g, "\\'")}')"
                style="background:${isActive ? '#2196F3' : '#f5f5f5'}; color:${isActive ? '#fff' : '#444'}; border:1px solid ${isActive ? '#1976D2' : '#ccc'}; border-bottom:none; border-radius:6px 6px 0 0; padding:6px 14px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">
                ${label}
            </button>
        `;
    }).join('');

    tabsBox.innerHTML = tabsHtml;
    tabsBox.setAttribute('data-active-tab', activeTab);

    const detailsBox = document.getElementById(`${prefix}_details_panels`);
    selected.forEach(cKey => {
        let panel = document.getElementById(`${prefix}_panel_${cKey}`);
        if (!panel && detailsBox) {
            panel = document.createElement('div');
            panel.id = `${prefix}_panel_${cKey}`;
            panel.className = `${prefix}_detail_panel`;
            panel.setAttribute('data-crop-key', cKey);
            const labelName = cKey === '__common__' ? '共通' : cKey;
            panel.innerHTML = `
                <div style="font-size:12px; font-weight:bold; color:#1565c0; margin-bottom:6px;">【${labelName}】の詳細作業リスト</div>
                ${buildDetailWorksEditorHtml(`${prefix}_details_${cKey}`, '')}
            `;
            detailsBox.appendChild(panel);
        }
        if (panel) {
            panel.style.display = (cKey === activeTab) ? 'block' : 'none';
        }
    });

    const allPanels = document.querySelectorAll(`.${prefix}_detail_panel`);
    allPanels.forEach(p => {
        const pk = p.getAttribute('data-crop-key');
        if (!selected.includes(pk)) {
            p.style.display = 'none';
        }
    });
};

window.switchWorkCropTab = (prefix, cKey) => {
    const tabsBox = document.getElementById(`${prefix}_crop_tabs`);
    if (tabsBox) tabsBox.setAttribute('data-active-tab', cKey);
    onWorkCropsChange(prefix);
};

window.buildPerCropDetailWorksEditorHtml = (prefix, selectedCropsArray = [], cropDetailsMap = {}) => {
    let normSelected = Array.isArray(selectedCropsArray) ? selectedCropsArray : String(selectedCropsArray || '').split(/[,、]/).map(s => s.trim()).filter(Boolean);
    if (!normSelected.length) normSelected = ['__common__'];

    const map = cropDetailsMap || {};
    let activeTab = normSelected[0] || '__common__';

    let tabsHtml = normSelected.map(cKey => {
        const label = cKey === '__common__' ? '🌐 共通' : `🌱 ${cKey}`;
        const isActive = (cKey === activeTab);
        return `
            <button type="button" onclick="switchWorkCropTab('${prefix}', '${String(cKey).replace(/'/g, "\\'")}')"
                style="background:${isActive ? '#2196F3' : '#f5f5f5'}; color:${isActive ? '#fff' : '#444'}; border:1px solid ${isActive ? '#1976D2' : '#ccc'}; border-bottom:none; border-radius:6px 6px 0 0; padding:6px 14px; font-weight:bold; font-size:12px; cursor:pointer; margin-right:4px;">
                ${label}
            </button>
        `;
    }).join('');

    let panelsHtml = normSelected.map(cKey => {
        const isActive = (cKey === activeTab);
        const detailStr = map[cKey] != null ? map[cKey] : (cKey === '__common__' ? (map['detailWorks'] || '') : '');
        const labelName = cKey === '__common__' ? '共通' : cKey;
        return `
            <div id="${prefix}_panel_${cKey}" class="${prefix}_detail_panel" data-crop-key="${cKey}" style="display:${isActive ? 'block' : 'none'};">
                <div style="font-size:12px; font-weight:bold; color:#1565c0; margin-bottom:6px;">【${labelName}】の詳細作業リスト</div>
                ${buildDetailWorksEditorHtml(`${prefix}_details_${cKey}`, detailStr)}
            </div>
        `;
    }).join('');

    return `
        <div style="margin-top:10px;">
            <div style="font-size:12px; font-weight:bold; color:#555; margin-bottom:4px;">詳細作業（作物別タブ設定）</div>
            <div id="${prefix}_crop_tabs" data-active-tab="${activeTab}" style="display:flex; border-bottom:1px solid #ccc; margin-bottom:10px; overflow-x:auto;">
                ${tabsHtml}
            </div>
            <div id="${prefix}_details_panels" style="background:#fff; border:1px solid #e0e0e0; border-radius:0 0 6px 6px; padding:10px;">
                ${panelsHtml}
            </div>
        </div>
    `;
};

window.collectPerCropDetailWorks = (prefix) => {
    const selectedCrops = getSelectedWorkCrops(prefix);
    const cropDetailsMap = {};
    let commonDetailsStr = '';

    selectedCrops.forEach(cKey => {
        const containerId = `${prefix}_details_${cKey}`;
        const str = collectDetailWorksFromInputs(containerId);
        cropDetailsMap[cKey] = str;
        if (cKey === '__common__') {
            commonDetailsStr = str;
        }
    });

    const realCrops = selectedCrops.filter(c => c !== '__common__');

    return {
        crops: realCrops,
        cropName: realCrops.join(','),
        cropDetails: cropDetailsMap,
        detailWorks: commonDetailsStr || Object.values(cropDetailsMap)[0] || ''
    };
};

function parseWorkUiFlagValue_(v) {
    if (v === true || v === 1) return true;
    if (v === false || v === 0) return false;
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (!s) return null;
    if (['1', 'true', 'yes', 'on', 'はい', '有', '☑', '✓', '✔'].includes(s)) return true;
    if (['0', 'false', 'no', 'off', 'いいえ', '無', 'なし'].includes(s)) return false;
    return null;
}

// 再開発中: 作業記録の資材・薬剤ルートを一時停止（管理者マスタ本体は残す）
window.WORK_UI_MATERIAL_PESTICIDE_ENABLED_ = false;

function inferWorkRecordUiFlags_(workName, category) {
    const n = String(workName || '').trim();
    const c = String(category || '').trim();
    const isMeta = /準備|片づけ|片付け|掃除/.test(c);
    const isFuel = n === '給油' || n.indexOf('給油') >= 0;
    const matPestOn = !!window.WORK_UI_MATERIAL_PESTICIDE_ENABLED_;
    return {
        showMachine: c === '圃場農機作業' || c.includes('農機'),
        showMaterial: matPestOn && /資材|肥料|マルチ|堆肥|石灰|被覆/.test(n),
        showPesticide: matPestOn && /防除|除草|農薬|散布|除草剤|殺虫|殺菌/.test(n),
        showField: !(isMeta || isFuel || n.includes('休憩'))
            && (c.includes('圃場') || c.includes('整備') || c.includes('保全') || !c),
        showMapPin: false,
        showFuel: isFuel,
        showRidgePolygon: n.indexOf('畝立') >= 0,
        showFieldMaintenance: /圃場整備|ハウス整備|施設整備|排水|畔|畦畔/.test(n),
        showPreInspection: n.indexOf('始動前点検') >= 0,
        showPeriodicInspection: n.indexOf('定期点検') >= 0,
        showFuelInspection: n.indexOf('給油時点検') >= 0,
        showMember: false,
        showWorkRegistration: false,
        showShipmentQty: false,
        shipmentQtyScope: 'all'
    };
}

function normalizeShipmentQtyScope_(v) {
    const s = String(v || '').trim();
    return (s === 'individual' || s === '個人分') ? 'individual' : 'all';
}

function resolveWorkRecordUiFlags_(work) {
    const w = work || {};
    const inferred = inferWorkRecordUiFlags_(w.name, w.category);
    const pick = (saved, fallback) => {
        const parsed = parseWorkUiFlagValue_(saved);
        return parsed == null ? fallback : parsed;
    };
    const matPestOn = !!window.WORK_UI_MATERIAL_PESTICIDE_ENABLED_;
    return {
        showMachine: pick(w.showMachine, inferred.showMachine),
        showMaterial: matPestOn ? pick(w.showMaterial, inferred.showMaterial) : false,
        showPesticide: matPestOn ? pick(w.showPesticide, inferred.showPesticide) : false,
        showField: pick(w.showField, inferred.showField),
        showMapPin: pick(w.showMapPin, inferred.showMapPin),
        showFuel: pick(w.showFuel, inferred.showFuel),
        showRidgePolygon: pick(w.showRidgePolygon, inferred.showRidgePolygon),
        showFieldMaintenance: pick(w.showFieldMaintenance, inferred.showFieldMaintenance),
        showPreInspection: pick(w.showPreInspection, inferred.showPreInspection),
        showPeriodicInspection: pick(w.showPeriodicInspection, inferred.showPeriodicInspection),
        showFuelInspection: pick(w.showFuelInspection, inferred.showFuelInspection),
        showMember: pick(w.showMember, inferred.showMember),
        showWorkRegistration: pick(w.showWorkRegistration, inferred.showWorkRegistration),
        showShipmentQty: pick(w.showShipmentQty, inferred.showShipmentQty),
        shipmentQtyScope: normalizeShipmentQtyScope_(w.shipmentQtyScope)
    };
}

function buildWorkRecordUiFlagsHtml_(prefix, flags) {
    const f = flags || {};
    const row = (id, checked, label, hint) => `
        <label style="display:flex; align-items:flex-start; gap:8px; font-size:13px; color:#333; cursor:pointer; background:#fff; border:1px solid #e0e0e0; border-radius:8px; padding:8px 10px;">
            <input type="checkbox" id="${prefix}_${id}" ${checked ? 'checked' : ''} onchange="window._adminWorkExtraFlagsTouched=true" style="margin-top:2px; transform:scale(1.15);">
            <span><b>${label}</b><br><span style="font-size:11px; color:#777; font-weight:normal;">${hint}</span></span>
        </label>`;
    const scope = normalizeShipmentQtyScope_(f.shipmentQtyScope);
    const scopeOpt = (val, label) => `<label style="display:inline-flex; align-items:center; gap:4px; margin-right:12px; cursor:pointer;">
            <input type="radio" name="${prefix}_shipment_qty_scope" value="${val}" ${scope === val ? 'checked' : ''}> ${label}
        </label>`;
    const scopeRadio = `<div style="font-size:12px; color:#333; background:#fff; border:1px dashed #C5E1A5; border-radius:8px; padding:6px 10px; margin-left:22px;">
            <div style="font-size:11px; color:#777; margin-bottom:4px;">出荷数の属性（既定値・記録時に変更できます）</div>
            ${scopeOpt('all', '👥 全員分')}${scopeOpt('individual', '🙋 個人分')}
            <div style="font-size:10px; color:#999; margin-top:4px; line-height:1.4;">全員分＝その日・その出荷先の全体数 ／ 個人分＝自分の分（全員分に足して統合）</div>
        </div>`;
    return `<div style="margin:4px 0 8px; background:#F1F8E9; border:1px solid #C5E1A5; border-radius:8px; padding:10px;">
        <div style="font-size:12px; font-weight:bold; color:#33691E; margin-bottom:4px;">記録画面に出す項目</div>
        <div style="font-size:11px; color:#558B2F; margin-bottom:8px; line-height:1.4;">作業記録で、チェックした項目の選択欄を出します。資材・薬剤の記録ルートは再開発中のため一時停止しています。</div>
        <div style="display:flex; flex-direction:column; gap:6px;">
            ${row('show_field', f.showField !== false, '🗺️ 圃場選択を出す', 'マップから圃場を選べます')}
            ${row('show_map_pin', !!f.showMapPin, '📍 地図ピンを出す', '地図上にピンを立てて位置を保存できます')}
            ${row('show_machine', !!f.showMachine, '🚜 農機マスタを出す', '使用した機械を選べます')}
            ${row('show_fuel', !!f.showFuel, '⛽ 給油マスタを出す', '給油した車両・機械を選べます。一覧に無い車両も登録できます')}
            ${row('show_ridge_polygon', !!f.showRidgePolygon, '🛤️ 畝ポリゴン登録を出す', '選んだ圃場の畝ポリゴンを畝CADで登録できます')}
            ${row('show_field_maintenance', !!f.showFieldMaintenance, '🏗️ 圃場整備UIを出す', '露地・ハウスごとの整備内容マスタから選んで記録できます')}
            ${row('show_pre_inspection', !!f.showPreInspection, '🌅 始動前点検UIを出す', '一括入力等で機械カテゴリ→機械・車両を選び、当日の始動前点検の確認・記録ができます')}
            ${row('show_periodic_inspection', !!f.showPeriodicInspection, '🗓️ 定期点検UIを出す', '一括入力等で機械カテゴリ→機械・車両を選び、当日の定期点検の確認・記録ができます')}
            ${row('show_fuel_inspection', !!f.showFuelInspection, '⛽ 給油時点検UIを出す', '一括入力等で機械カテゴリ→機械・車両を選び、当日の給油時点検の確認・記録ができます')}
            ${row('show_member', !!f.showMember, '👥 メンバー登録を出す', '所属拠点を選んでから、その拠点のメンバー名を選べます')}
            ${row('show_work_registration', !!f.showWorkRegistration, '📋 作業登録を出す', '作物名・作業名を選ぶUIを出します（選んだ作業の「記録画面に出す項目」も表示されます）')}
            ${row('show_shipment_qty', !!f.showShipmentQty, '📦 出荷数を登録する', '出荷先・数・単位・今日出荷／明日出荷を入力できます（伝票と突き合わせて1人当たりの出荷数を分析）')}
            ${scopeRadio}
        </div>
    </div>`;
}

function collectWorkRecordUiFlagsFromForm_(prefix) {
    const readOr = (suffix, fallback) => {
        const el = document.getElementById(prefix + '_' + suffix);
        if (!el) return fallback;
        return !!el.checked;
    };
    const name = String(document.getElementById(prefix + '_name')?.value || '').trim();
    const category = String(document.getElementById(prefix + '_category')?.value || '').trim();
    let baseline = {};
    if (typeof resolveWorkRecordUiFlags_ === 'function' && name) {
        const existing = (typeof pdlWorkMaster !== 'undefined' && Array.isArray(pdlWorkMaster))
            ? (pdlWorkMaster.find(w => String(w.name || '').trim() === name) || { name, category })
            : { name, category };
        baseline = resolveWorkRecordUiFlags_(existing) || {};
    } else if (typeof inferWorkRecordUiFlags_ === 'function') {
        baseline = inferWorkRecordUiFlags_(name, category) || {};
    }
    const matPestOn = !!window.WORK_UI_MATERIAL_PESTICIDE_ENABLED_;
    return {
        showField: readOr('show_field', baseline.showField !== false),
        showMapPin: readOr('show_map_pin', !!baseline.showMapPin),
        showMachine: readOr('show_machine', !!baseline.showMachine),
        showMaterial: matPestOn ? readOr('show_material', !!baseline.showMaterial) : false,
        showPesticide: matPestOn ? readOr('show_pesticide', !!baseline.showPesticide) : false,
        showFuel: readOr('show_fuel', !!baseline.showFuel),
        showRidgePolygon: readOr('show_ridge_polygon', !!baseline.showRidgePolygon),
        showFieldMaintenance: readOr('show_field_maintenance', !!baseline.showFieldMaintenance),
        showPreInspection: readOr('show_pre_inspection', !!baseline.showPreInspection),
        showPeriodicInspection: readOr('show_periodic_inspection', !!baseline.showPeriodicInspection),
        showFuelInspection: readOr('show_fuel_inspection', !!baseline.showFuelInspection),
        showMember: readOr('show_member', !!baseline.showMember),
        showWorkRegistration: readOr('show_work_registration', !!baseline.showWorkRegistration),
        showShipmentQty: readOr('show_shipment_qty', !!baseline.showShipmentQty),
        shipmentQtyScope: normalizeShipmentQtyScope_(
            document.querySelector(`input[name="${prefix}_shipment_qty_scope"]:checked`)?.value || baseline.shipmentQtyScope
        )
    };
}

window.syncAdminWorkUiFlagDefaults_ = (prefix) => {
    if (window._adminWorkExtraFlagsTouched) return;
    const inferred = inferWorkRecordUiFlags_(
        document.getElementById(prefix + '_name')?.value || '',
        document.getElementById(prefix + '_category')?.value || ''
    );
    const f = document.getElementById(prefix + '_show_field');
    const mapPin = document.getElementById(prefix + '_show_map_pin');
    const m = document.getElementById(prefix + '_show_machine');
    const fuel = document.getElementById(prefix + '_show_fuel');
    const ridge = document.getElementById(prefix + '_show_ridge_polygon');
    const fieldMaint = document.getElementById(prefix + '_show_field_maintenance');
    const preInsp = document.getElementById(prefix + '_show_pre_inspection');
    const perInsp = document.getElementById(prefix + '_show_periodic_inspection');
    const fuelInsp = document.getElementById(prefix + '_show_fuel_inspection');
    const workReg = document.getElementById(prefix + '_show_work_registration');
    if (f) f.checked = inferred.showField !== false;
    if (mapPin) mapPin.checked = !!inferred.showMapPin;
    if (m) m.checked = !!inferred.showMachine;
    if (fuel) fuel.checked = !!inferred.showFuel;
    if (ridge) ridge.checked = !!inferred.showRidgePolygon;
    if (fieldMaint) fieldMaint.checked = !!inferred.showFieldMaintenance;
    if (preInsp) preInsp.checked = !!inferred.showPreInspection;
    if (perInsp) perInsp.checked = !!inferred.showPeriodicInspection;
    if (fuelInsp) fuelInsp.checked = !!inferred.showFuelInspection;
    if (workReg) workReg.checked = !!inferred.showWorkRegistration;
    const shipQty = document.getElementById(prefix + '_show_shipment_qty');
    if (shipQty) shipQty.checked = !!inferred.showShipmentQty;
};

window.openEditWorkMaster = (encodedStr) => {
    try {
        const v = typeof encodedStr === 'string' ? JSON.parse(decodeURIComponent(encodedStr)) : encodedStr;
        window.openWorkMasterEditModal(v);
    } catch (e) {
        console.error('openEditWorkMaster error:', e);
    }
};

window.openWorkMasterEditModal = (v) => {
    if (!v) return;

    const safeName = window._escapeHtmlAdmin ? window._escapeHtmlAdmin(v.name) : v.name;
    const categories = (pdlWorkCategories && pdlWorkCategories.length) ? pdlWorkCategories : ["圃場作業", "事務作業", "保全・整備"];
    const catOpts = categories.map(c => `<option value="${c}" ${c === v.category ? 'selected' : ''}>${c}</option>`).join('');
    const selectedCrops = v.crops && v.crops.length ? v.crops : (v.cropName ? [v.cropName] : ['__common__']);

    let modal = document.getElementById('workMasterEditModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'workMasterEditModal';
        modal.style.cssText = 'display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.6); z-index:15000; justify-content:center; align-items:center;';
        modal.onclick = (e) => { if (e.target === modal) closeWorkMasterEditModal(); };
        document.body.appendChild(modal);
    }

    const html = `
    <div style="background:#ffffff; width:92%; max-width:680px; max-height:85vh; border-radius:12px; box-shadow:0 10px 30px rgba(0,0,0,0.35); display:flex; flex-direction:column; overflow:hidden; animation: fadeIn 0.2s ease;">
      <!-- モーダルヘッダー -->
      <div style="background:#f8f9fa; border-bottom:1px solid #e0e0e0; padding:14px 18px; display:flex; justify-content:space-between; align-items:center;">
        <div style="font-size:16px; font-weight:bold; color:#1976d2; display:flex; align-items:center; gap:6px;">
          <span>✏️ 作業マスタの編集</span>
          <span style="font-size:13px; color:#666; font-weight:normal;">(${safeName})</span>
        </div>
        <button onclick="closeWorkMasterEditModal()" style="background:none; border:none; font-size:22px; color:#888; cursor:pointer; line-height:1; padding:0 4px;">&times;</button>
      </div>

      <!-- モーダルボディ -->
      <div style="padding:20px; overflow-y:auto; flex:1;">
        <input type="hidden" id="edit_work_original_name" value="${safeName}">
        
        <div style="margin-bottom:12px;">
          <label style="font-size:12px; font-weight:bold; color:#555; display:block; margin-bottom:4px;">作業カテゴリ</label>
          <select id="edit_work_category" class="form-input" style="width:100%; padding:9px; border-radius:6px; border:1px solid #ccc; font-size:14px;">${catOpts}</select>
        </div>

        <div style="margin-bottom:16px;">
          <label style="font-size:12px; font-weight:bold; color:#555; display:block; margin-bottom:4px;">作業名</label>
          <input type="text" id="edit_work_name" class="form-input" style="width:100%; box-sizing:border-box; padding:9px; border-radius:6px; border:1px solid #ccc; font-size:14px;" value="${safeName}" oninput="window._adminWorkExtraFlagsTouched=true">
        </div>

        ${buildWorkRecordUiFlagsHtml_('edit_work', resolveWorkRecordUiFlags_(v))}

        ${(window.PassionMapWeatherGear && window.PassionMapWeatherGear.buildWorkMasterGearEditorHtml) ? window.PassionMapWeatherGear.buildWorkMasterGearEditorHtml('edit_work', v.requiredGear || [], v.gearNote || '') : ''}

        <div style="margin-bottom:16px; background:#fafafa; border:1px solid #eee; border-radius:8px; padding:12px;">
          ${buildWorkCropsCheckboxesHtml('edit_work', selectedCrops)}
        </div>

        <div style="margin-bottom:12px;">
          ${buildPerCropDetailWorksEditorHtml('edit_work', selectedCrops, v.cropDetails || { detailWorks: v.detailWorks })}
        </div>
      </div>

      <!-- モーダルフッター -->
      <div style="background:#f8f9fa; border-top:1px solid #e0e0e0; padding:12px 18px; display:flex; justify-content:flex-end; gap:10px;">
        <button onclick="closeWorkMasterEditModal()" style="background:#eee; color:#444; border:1px solid #ccc; border-radius:6px; padding:10px 18px; font-weight:bold; font-size:14px; cursor:pointer;">キャンセル</button>
        <button onclick="execMaster('work', 'edit')" style="background:#FF9800; color:white; border:none; border-radius:6px; padding:10px 24px; font-weight:bold; font-size:14px; cursor:pointer; box-shadow:0 2px 5px rgba(255,152,0,0.3);">更新保存する</button>
      </div>
    </div>
    `;

    modal.innerHTML = html;
    modal.style.display = 'flex';
    window._adminWorkExtraFlagsTouched = true;
};

window.closeWorkMasterEditModal = () => {
    const modal = document.getElementById('workMasterEditModal');
    if (modal) modal.style.display = 'none';
};

window.openEditWorkMasterLegacy = (encodedStr) => {
    const v = JSON.parse(decodeURIComponent(encodedStr));
    const catOpts = pdlWorkCategories.map(c => `<option value="${c}" ${c === v.category ? 'selected' : ''}>${c}</option>`).join('');

    let selectedCrops = [];
    if (v.crops && Array.isArray(v.crops) && v.crops.length) {
        selectedCrops = v.crops;
    } else if (v.cropName) {
        selectedCrops = String(v.cropName).split(/[,、]/).map(s => s.trim()).filter(Boolean);
    }
    if (!selectedCrops.length) selectedCrops = ['__common__'];

    const safeName = (v.name || "").replace(/"/g, '&quot;');
    const safeAliases = String(v.aliasNames || (Array.isArray(v.aliases) ? v.aliases.join(', ') : '')).replace(/"/g, '&quot;');

    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#2196F3; font-size:15px; border-bottom:2px solid #2196F3; padding-bottom:5px;">✏️ 作業マスタの編集</h4>
            <input type="hidden" id="edit_work_original_name" value="${safeName}">
            <label class="form-label">作業カテゴリ</label>
            <select id="edit_work_category" class="form-input">
                ${catOpts}
            </select>
            <label class="form-label">作業名（正順名）</label>
            <input type="text" id="edit_work_name" class="form-input" value="${safeName}">
            <label class="form-label">類似作業名（地域呼称・別名など）</label>
            <input type="text" id="edit_work_aliases" class="form-input" value="${safeAliases}" placeholder="例: 畝戻し, すき込み (カンマ区切り)">
            <div style="font-size:11px; color:#666; margin-top:-4px; margin-bottom:8px;">※地域ごとの呼称や表記ゆれを登録すると、同じ作業として連動します。</div>
            ${buildWorkRecordUiFlagsHtml_('edit_work', resolveWorkRecordUiFlags_(v))}
            ${(window.PassionMapWeatherGear && window.PassionMapWeatherGear.buildWorkMasterGearEditorHtml) ? window.PassionMapWeatherGear.buildWorkMasterGearEditorHtml('edit_work', v.requiredGear || [], v.gearNote || '') : ''}
            <label class="form-label">対象作物（複数選択可）</label>
            ${buildWorkCropsCheckboxesHtml('edit_work', selectedCrops)}
            ${buildPerCropDetailWorksEditorHtml('edit_work', selectedCrops, v.cropDetails || { detailWorks: v.detailWorks })}
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('work', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('work')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('work', editHtml);
};

window._adminMacPhoto = {
    add: '', add2: '',
    edit: '', edit2: '',
    clearEdit: false, clearEdit2: false,
    existingEdit: '', existingEdit2: ''
};

window.adminMachinePhotoUrl = (url) => {
    if (!url || typeof url !== 'string') return '';
    url = url.trim();
    if (!url) return '';
    if (url.startsWith('data:') || url.startsWith('blob:') || url.indexOf('thumbnail?id=') >= 0) return url;
    let fileId = null;
    const m1 = url.match(/\/file\/d\/([^\/\?]+)/);
    if (m1 && m1[1]) fileId = m1[1];
    else {
        const m2 = url.match(/[?&]id=([^&]+)/);
        if (m2 && m2[1]) fileId = m2[1];
    }
    if (fileId) return 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w800';
    return url;
};

window.resizeAdminMachineImg = (file) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = (e) => {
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
        img.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
        img.src = e.target.result;
    };
    r.onerror = () => reject(new Error('ファイルの読み込みに失敗しました'));
    r.readAsDataURL(file);
});

window.ensureAdminMacPhotoState_ = () => {
    window._adminMacPhoto = window._adminMacPhoto || {};
    const st = window._adminMacPhoto;
    if (st.add == null) st.add = '';
    if (st.add2 == null) st.add2 = '';
    if (st.edit == null) st.edit = '';
    if (st.edit2 == null) st.edit2 = '';
    if (st.clearEdit == null) st.clearEdit = false;
    if (st.clearEdit2 == null) st.clearEdit2 = false;
    if (st.existingEdit == null) st.existingEdit = '';
    if (st.existingEdit2 == null) st.existingEdit2 = '';
    return st;
};

/** which: 'add'|'edit'|'add2'|'edit2' */
window.renderAdminMachinePhotoPreview = (which) => {
    const key = String(which || 'add');
    const is2 = key.endsWith('2');
    const mode = is2 ? key.slice(0, -1) : key;
    const el = document.getElementById(
        mode === 'edit'
            ? (is2 ? 'edit_mac_photo2_preview' : 'edit_mac_photo_preview')
            : (is2 ? 'add_mac_photo2_preview' : 'add_mac_photo_preview')
    );
    if (!el) return;
    const st = window.ensureAdminMacPhotoState_();
    const b64 = is2
        ? (mode === 'edit' ? st.edit2 : st.add2)
        : (mode === 'edit' ? st.edit : st.add);
    const cleared = is2 ? st.clearEdit2 : st.clearEdit;
    const existing = mode === 'edit' && !cleared
        ? (is2 ? (st.existingEdit2 || '') : (st.existingEdit || ''))
        : '';
    const url = b64 || (mode === 'edit' ? window.adminMachinePhotoUrl(existing) : '');
    const emptyLabel = is2 ? '写真2（型式・銘板）未登録' : '写真未登録';
    if (url) {
        el.innerHTML = `<img src="${String(url).replace(/"/g, '&quot;')}" alt="" style="max-width:100%; max-height:160px; object-fit:contain; display:block;">`;
    } else {
        el.innerHTML = `<div style="color:#888; font-size:12px; padding:12px;">${emptyLabel}</div>`;
    }
};

window.previewAdminMachinePhoto = async (input, which) => {
    if (!input || !input.files || !input.files[0]) return;
    const key = String(which || 'add');
    try {
        const b64 = await window.resizeAdminMachineImg(input.files[0]);
        const st = window.ensureAdminMacPhotoState_();
        if (key === 'add2') st.add2 = b64;
        else if (key === 'edit2') { st.edit2 = b64; st.clearEdit2 = false; }
        else if (key === 'edit') { st.edit = b64; st.clearEdit = false; }
        else { st.add = b64; }
        window.renderAdminMachinePhotoPreview(key);
    } catch (e) {
        customAlert(e.message || '写真の読み込みに失敗しました');
    }
    input.value = '';
};

window.clearAdminMachinePhoto = (which) => {
    const key = String(which || 'add');
    const st = window.ensureAdminMacPhotoState_();
    if (key === 'add2') st.add2 = '';
    else if (key === 'edit2') { st.edit2 = ''; st.clearEdit2 = true; }
    else if (key === 'edit') { st.edit = ''; st.clearEdit = true; }
    else st.add = '';
    window.renderAdminMachinePhotoPreview(key);
};

window.buildAdminMachinePhotoFieldsHtml_ = (mode, existingPhoto, existingPhoto2) => {
    const isEdit = mode === 'edit';
    const p1Id = isEdit ? 'edit_mac_photo' : 'add_mac_photo';
    const p2Id = isEdit ? 'edit_mac_photo2' : 'add_mac_photo2';
    const which1 = isEdit ? 'edit' : 'add';
    const which2 = isEdit ? 'edit2' : 'add2';
    return `
      <label class="form-label" style="margin-top:4px;">写真1（機体全体・洗車／整備の選択用）</label>
      <div id="${p1Id}_preview" style="min-height:80px; background:#f5f5f5; border:1px dashed #bbb; border-radius:8px; display:flex; align-items:center; justify-content:center; overflow:hidden; margin-bottom:6px;"><div style="color:#888; font-size:12px; padding:12px;">写真未登録</div></div>
      <input type="file" id="${p1Id}" accept="image/*" onchange="previewAdminMachinePhoto(this, '${which1}')" style="width:100%; font-size:12px; margin-bottom:6px;">
      <button type="button" onclick="clearAdminMachinePhoto('${which1}')" style="background:#fff; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:6px; font-size:12px; cursor:pointer; margin-bottom:10px;">写真1を外す</button>
      <label class="form-label">写真2（型式・銘板）</label>
      <div style="font-size:11px; color:#666; margin:-4px 0 6px; line-height:1.35;">型式ラベルや銘板が読める写真を登録できます（スプレッドシート「写真2」列）。</div>
      <div id="${p2Id}_preview" style="min-height:80px; background:#FFF8E1; border:1px dashed #FFB74D; border-radius:8px; display:flex; align-items:center; justify-content:center; overflow:hidden; margin-bottom:6px;"><div style="color:#888; font-size:12px; padding:12px;">写真2（型式・銘板）未登録</div></div>
      <input type="file" id="${p2Id}" accept="image/*" onchange="previewAdminMachinePhoto(this, '${which2}')" style="width:100%; font-size:12px; margin-bottom:6px;">
      <button type="button" onclick="clearAdminMachinePhoto('${which2}')" style="background:#fff; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:6px; font-size:12px; cursor:pointer; margin-bottom:8px;">写真2を外す</button>
    `;
};

window.openEditToolMaster = (encodedStr) => {
    const v = JSON.parse(decodeURIComponent(encodedStr));
    const safeName = String(v.name || '').replace(/"/g, '&quot;');
    const workCat = String(v.workCategory || v.workTypes || '').replace(/"/g, '&quot;');
    const safeId = String(v.id || '').replace(/"/g, '&quot;');
    const safeDate = String(v.date || '').replace(/"/g, '&quot;');
    const safeReg = String(v.regNumber || '').replace(/"/g, '&quot;');
    const wOpts = '<option value="">+ 関連作業を選ぶ...</option>' + (pdlWorkMaster || []).map(w => `<option value="${String(w.name || '').replace(/"/g, '&quot;')}">${w.name}</option>`).join('');
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#1976D2; font-size:15px; border-bottom:2px solid #1976D2; padding-bottom:5px;">✏️ 道具マスタの編集</h4>
            <input type="hidden" id="edit_tool_id" value="${safeId}">
            <input type="hidden" id="edit_tool_original_name" value="${safeName}">
            <input type="hidden" id="edit_tool_date" value="${safeDate}">
            <input type="hidden" id="edit_tool_reg" value="${safeReg}">
            <label class="form-label">道具名</label>
            <input type="text" id="edit_tool_name" class="form-input" value="${safeName}">
            <label class="form-label">関連作業 (任意)</label>
            <select class="form-input" onchange="let tb=document.getElementById('edit_tool_cat'); if(this.value){ tb.value = tb.value ? tb.value + ',' + this.value : this.value; this.value=''; }">${wOpts}</select>
            <input type="text" id="edit_tool_cat" class="form-input" style="font-size:12px; background:#e8f0fe;" value="${workCat}" placeholder="プルダウンから選んだ作業がここに追加されます">
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('tool', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('tool')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('tool', editHtml);
};

window.openEditMachineMaster = (encodedStr) => {
  try {
    const v = JSON.parse(decodeURIComponent(encodedStr));
    const safeModel = String(v.model != null ? v.model : '').replace(/"/g, '&quot;');
    const safeModel2 = String(v.model2 != null ? v.model2 : '').replace(/"/g, '&quot;');
    const safeNumber = String(v.machineNumber != null ? v.machineNumber : (v.serialNo != null ? v.serialNo : '')).replace(/"/g, '&quot;');
    const purchaseDate = String(v.purchaseDate || '').replace(/\//g, '-').slice(0, 10);
    const fuel = String(v.fuel || v.fuelType || '');
    const locOpts = '<option value="">拠点を選択...</option>' + (pdlLocations || []).map(l => {
        const sel = String(l) === String(v.location || '') ? 'selected' : '';
        return `<option value="${String(l).replace(/"/g, '&quot;')}" ${sel}>${l}</option>`;
    }).join('');
    const fuelOpts = ['', '軽油', 'ガソリン', '混合油', '電動', '電気100V', '電気200V'].map(f => {
        if (!f) return `<option value="">燃料...</option>`;
        return `<option value="${f}" ${fuel === f ? 'selected' : ''}>${f}</option>`;
    }).join('');
    const editHtml = `
        <div style="background:#fff; padding:15px; border-radius:8px; border:1px solid #ddd; margin-bottom:15px;">
            <h4 style="margin-top:0; color:#1976D2; font-size:15px; border-bottom:2px solid #1976D2; padding-bottom:5px;">✏️ 農機マスタの編集</h4>
            <input type="hidden" id="edit_mac_id" value="${String(v.id || '').replace(/"/g, '&quot;')}">
            <label class="form-label">拠点名</label>
            <select id="edit_mac_location" class="form-input" onchange="refreshAdminMachineSignOptionsFromLocation_('edit')">${locOpts}</select>
            <label class="form-label">メインカテゴリ</label>
            <div style="display:flex; gap:5px; align-items:center; margin-bottom:10px;">
              <select id="edit_mac_group" class="form-input" style="flex:1; margin-bottom:0;" onchange="onAdminMachineGroupChanged_('edit')">${getMachineGroupOptionsHtml(v.group || '')}</select>
              <button type="button" onclick="addAdminMachineGroupFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="メインカテゴリを追加">➕</button>
              <button type="button" onclick="renameAdminMachineGroupFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="選択中のメインカテゴリ名を編集">✏️</button>
              <button type="button" onclick="removeAdminMachineGroupFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; color:#c62828; cursor:pointer;" title="選択中のメインカテゴリを削除">➖</button>
            </div>
            <label class="form-label">機械カテゴリ（機種）</label>
            <div style="display:flex; gap:5px; align-items:center; margin-bottom:10px;">
              <select id="edit_mac_type" class="form-input" style="flex:1; margin-bottom:0;" onchange="refreshAdminMachineLinkPicker_('edit')">${getMachineTypeOptionsHtml(v.type || '', v.group || '')}</select>
              <button type="button" onclick="addAdminMachineTypeFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="機械カテゴリ（機種）を追加">➕</button>
              <button type="button" onclick="renameAdminMachineTypeFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="選択中の名称を編集">✏️</button>
              <button type="button" onclick="removeAdminMachineTypeFromForm_()" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; color:#c62828; cursor:pointer;" title="選択中を削除">➖</button>
            </div>
            <label class="form-label">型式名（最大2つ）</label>
            <div style="display:flex; gap:5px; margin-bottom:10px;">
              <input type="text" id="edit_mac_model" class="form-input" style="flex:1; margin-bottom:0;" value="${safeModel}" placeholder="型式1">
              <input type="text" id="edit_mac_model2" class="form-input" style="flex:1; margin-bottom:0;" value="${safeModel2}" placeholder="型式2（任意）">
            </div>
            <label class="form-label">番号</label>
            <input type="text" id="edit_mac_number" class="form-input" value="${safeNumber}">
            <div style="font-size:11px; color:#888; margin:-6px 0 10px;">表示名は「機械カテゴリ（機種） 型式1 / 型式2」＋（同型式が2台以上のときだけ）①②…</div>
            <label class="form-label">燃料</label>
            <select id="edit_mac_fuel" class="form-input">${fuelOpts}</select>
            <div id="edit_mac_maker_wrap" style="margin-bottom:10px;">
              <label class="form-label">🏭 メーカー</label>
              <div style="display:flex; gap:5px; align-items:center; margin-bottom:2px;">
                <select id="edit_mac_maker" class="form-input" style="flex:1; margin-bottom:0;" onchange="refreshAdminMachineLinkPicker_('edit')">${window.getAdminMachineMakerOptionsHtml_(v.maker || '')}</select>
                <button type="button" onclick="addAdminMachineMakerFromForm_('edit_mac_maker', 'edit')" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="メーカーを追加">➕</button>
              </div>
              <div style="font-size:11px; color:#888;">メーカー名を設定すると、リンク登録の候補や一覧に表示されます（トラクターはヒッチ規格も絞り込まれます）</div>
            </div>
            <label class="form-label">🔗 ヒッチ規格</label>
            <div style="display:flex; gap:5px; align-items:center; margin-bottom:10px;">
              <select id="edit_mac_hitch" class="form-input" style="flex:1; margin-bottom:0;" onchange="refreshAdminMachineLinkPicker_('edit')">${window.getAdminHitchTypeOptionsHtml_(v.hitch || '')}</select>
              <button type="button" onclick="addAdminHitchTypeFromForm_('edit_mac_hitch')" style="padding:8px; border-radius:4px; border:1px solid #ccc; background:#fff; cursor:pointer;" title="ヒッチ規格を追加">➕</button>
            </div>
            <div id="edit_mac_link_wrap" style="margin-bottom:10px;"></div>
            <label class="form-label">購入年月日</label>
            <input type="date" id="edit_mac_date" class="form-input" value="${purchaseDate}">
            <label class="form-label">定位置・片付け場所（看板）*</label>
            <div id="edit_mac_sign_wrap">${buildAdminMachineSignFieldHtml_('edit_mac_sign', v.signId || v.currentLocId || '', v.location || '')}</div>
            <label class="form-label">作業分類（各枠で既存の作業から1つ選択）</label>
            ${buildMachineWorkCategoryEditorHtml('edit_mac_category_rows', v.workCategory || '')}
            ${buildAdminMachinePhotoFieldsHtml_('edit', v.photo || '', v.photo2 || '')}
            <div style="display:flex; gap:10px; margin-top:15px;">
                <button onclick="execMaster('machine', 'edit')" style="flex:1; background:#FF9800; color:white; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">更新する</button>
                <button onclick="openMasterDetail('machine')" style="flex:1; background:#ccc; color:#333; border-radius:4px; border:none; padding:10px; font-weight:bold; cursor:pointer;">キャンセル</button>
            </div>
        </div>
    `;
    openMasterDetail('machine', editHtml);
    if (typeof window.refreshAdminMachineLinkPicker_ === 'function') {
        const initLinkedIds = (window.MachineTaxonomy && typeof MachineTaxonomy.getExplicitLinkedIds === 'function')
            ? MachineTaxonomy.getExplicitLinkedIds(v, window.pdlMachines || [])
            : [];
        window.refreshAdminMachineLinkPicker_('edit', initLinkedIds);
    }
    const st = window.ensureAdminMacPhotoState_();
    st.edit = '';
    st.edit2 = '';
    st.clearEdit = false;
    st.clearEdit2 = false;
    st.existingEdit = v.photo || '';
    st.existingEdit2 = v.photo2 || '';
    if (typeof window.renderAdminMachinePhotoPreview === 'function') {
        window.renderAdminMachinePhotoPreview('edit');
        window.renderAdminMachinePhotoPreview('edit2');
    }
  } catch (e) {
    console.error('openEditMachineMaster error:', e);
    if (typeof customAlert === 'function') customAlert('編集画面を開けませんでした: ' + (e.message || e));
  }
};

window.joinAdminMachineModels_ = (model, model2) => {
    const a = String(model || '').trim();
    const b = String(model2 || '').trim();
    if (a && b && a !== b) return a + ' / ' + b;
    return a || b || '';
};

window.buildAdminMachineDisplayName_ = (typeName, number, model, fallback, group, excludeId, model2) => {
    const g = String(group || '').trim();
    const typePart = String(typeName || '').trim();
    const modelPart = window.joinAdminMachineModels_(model, model2);
    const matched = (typeof window.findAdminMachinesMatchingTrio_ === 'function')
        ? window.findAdminMachinesMatchingTrio_(g, typePart, model, excludeId || null, model2)
        : [];
    // 自分以外が0台＝同型式は自分だけ → 番号非表示
    const omitNumber = matched.length === 0;
    if (window.MachineTaxonomy && typeof MachineTaxonomy.buildDisplayName === 'function') {
        return MachineTaxonomy.buildDisplayName('machine', typeName, number, modelPart, fallback || '', {
            group: g,
            omitNumber: omitNumber,
            forceShowNumber: !omitNumber
        }) || '';
    }
    let numPart = String(number || '').trim();
    if (omitNumber) {
        numPart = '';
    } else if (numPart) {
        numPart = (window.MachineTaxonomy && typeof MachineTaxonomy.formatMachineNumberLabel === 'function')
            ? MachineTaxonomy.formatMachineNumberLabel(numPart)
            : numPart.replace(/^no\.?/i, '');
    }
    const parts = [typePart, modelPart, numPart].filter(Boolean);
    return parts.length ? parts.join(' ') : String(fallback || '').trim();
};

/** 同型式台数に応じて一覧の表示名を付け直す */
window.refreshAdminMachineDisplayNames_ = () => {
    (window.pdlMachines || []).forEach(m => {
        if (!m) return;
        m.name = window.buildAdminMachineDisplayName_(
            m.type,
            m.machineNumber || m.serialNo,
            m.model || m.modelType,
            m.name,
            m.group || m.mainCategory,
            m.id,
            m.model2
        ) || m.name;
    });
};

/** メインカテゴリ＋機械カテゴリ＋型式名（1・2）が一致する農機一覧 */
window.findAdminMachinesMatchingTrio_ = (group, typeName, model, excludeId, model2) => {
    const g = String(group || '').trim();
    const t = String(typeName || '').trim();
    const m = String(model || '').trim();
    const m2 = String(model2 || '').trim();
    return (window.pdlMachines || []).filter(mac => {
        if (!mac) return false;
        if (excludeId && String(mac.id) === String(excludeId)) return false;
        return String(mac.group || '').trim() === g
            && String(mac.type || '').trim() === t
            && String(mac.model || mac.modelType || '').trim() === m
            && String(mac.model2 || '').trim() === m2;
    });
};

/** 一致する既存台の最大番号+1（無ければ1） */
window.getNextAdminMachineNumber_ = (group, typeName, model, excludeId, model2) => {
    const matched = window.findAdminMachinesMatchingTrio_(group, typeName, model, excludeId, model2);
    let maxNum = 0;
    matched.forEach(mac => {
        const raw = String(mac.machineNumber || mac.serialNo || '').trim().replace(/^no\.?/i, '');
        const n = parseInt(raw, 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
    });
    if (maxNum > 0) return String(maxNum + 1);
    return String(matched.length + 1);
};

window.markAdminMachineNumberManual_ = () => {
    const numEl = document.getElementById('add_mac_number');
    if (numEl) numEl.dataset.autoFilled = '0';
};

window.autoFillAdminMachineNumber_ = (force) => {
    const groupEl = document.getElementById('add_mac_group');
    const typeEl = document.getElementById('add_mac_type');
    const modelEl = document.getElementById('add_mac_model');
    const model2El = document.getElementById('add_mac_model2');
    const numEl = document.getElementById('add_mac_number');
    const hintEl = document.getElementById('add_mac_number_hint');
    if (!groupEl || !typeEl || !modelEl || !numEl) return;

    const group = String(groupEl.value || '').trim();
    const typeName = String(typeEl.value || '').trim();
    const model = String(modelEl.value || '').trim();
    const model2 = model2El ? String(model2El.value || '').trim() : '';

    if (!group || !typeName || !model) {
        if (hintEl) {
            hintEl.textContent = '機種・機械カテゴリ・型式名を揃えると、一致する既存台から次の番号を自動入力します';
            hintEl.style.color = '#888';
        }
        return;
    }

    const matched = window.findAdminMachinesMatchingTrio_(group, typeName, model, null, model2);
    const next = window.getNextAdminMachineNumber_(group, typeName, model, null, model2);
    const shouldFill = force || !numEl.value.trim() || numEl.dataset.autoFilled === '1';
    if (shouldFill) {
        numEl.value = next;
        numEl.dataset.autoFilled = '1';
    }
    if (hintEl) {
        if (matched.length > 0) {
            hintEl.textContent = `同じ組み合わせが ${matched.length} 台あります。次の番号「${next}」で追加登録できます（番号は変更可）`;
            hintEl.style.color = '#1565c0';
        } else {
            hintEl.textContent = `同じ組み合わせはまだありません。番号「${next}」から登録できます`;
            hintEl.style.color = '#888';
        }
    }
};

window.getAdminMachineGroupSelectEl_ = () => {
    return document.getElementById('add_mac_group') || document.getElementById('edit_mac_group');
};

window.getAdminMachineTypeSelectEl_ = () => {
    return document.getElementById('add_mac_type') || document.getElementById('edit_mac_type');
};

window.onAdminMachineGroupChanged_ = (mode) => {
    const groupEl = document.getElementById(mode + '_mac_group');
    const typeEl = document.getElementById(mode + '_mac_type');
    if (!groupEl || !typeEl) return;
    const selectedGroup = groupEl.value || '';
    const currentType = typeEl.value || '';
    typeEl.innerHTML = window.getMachineTypeOptionsHtml(currentType, selectedGroup);
    if (currentType) typeEl.value = currentType;
    if (typeof autoFillAdminMachineNumber_ === 'function') {
        autoFillAdminMachineNumber_(true);
    }
};

window.refreshAdminMachineGroupSelect_ = (selected) => {
    const sel = window.getAdminMachineGroupSelectEl_();
    if (!sel) return;
    const cur = selected != null ? String(selected) : String(sel.value || '');
    sel.innerHTML = window.getMachineGroupOptionsHtml(cur);
    if (cur) sel.value = cur;
    window.refreshAdminMachineTypeSelect_();
};

window.refreshAdminMachineTypeSelect_ = (selected) => {
    const sel = window.getAdminMachineTypeSelectEl_();
    if (!sel) return;
    const grpSel = window.getAdminMachineGroupSelectEl_();
    const grp = grpSel ? grpSel.value : '';
    const cur = selected != null ? String(selected) : String(sel.value || '');
    sel.innerHTML = window.getMachineTypeOptionsHtml(cur, grp);
    if (cur) sel.value = cur;
};

window.renameAdminMachineGroupInLocalMachines_ = (oldName, newName) => {
    const o = String(oldName || '').trim();
    const n = String(newName || '').trim();
    if (!o || !n || o === n) return;
    (window.pdlMachines || []).forEach(m => {
        if (!m) return;
        if (String(m.group || m.mainCategory || '').trim() === o) {
            m.group = n;
            m.mainCategory = n;
        }
    });
};

window.renameAdminMachineTypeInLocalMachines_ = (oldName, newName) => {
    const o = String(oldName || '').trim();
    const n = String(newName || '').trim();
    if (!o || !n || o === n) return;
    (window.pdlMachines || []).forEach(m => {
        if (!m) return;
        if (String(m.type || '').trim() === o) m.type = n;
    });
};

window.addAdminMachineGroupFromForm_ = async () => {
    const raw = prompt('新しい機種名を入力してください（例：圃場、出荷、育苗、加工）');
    if (raw == null) return;
    const name = String(raw).trim();
    if (!name) return;
    if ((pdlMachineGroups || []).includes(name)) {
        customAlert('既に登録されています');
        window.refreshAdminMachineGroupSelect_(name);
        if (typeof autoFillAdminMachineNumber_ === 'function') autoFillAdminMachineNumber_(true);
        return;
    }
    pdlMachineGroups = [...(pdlMachineGroups || []), name];
    persistAdminInitCache_();
    window.refreshAdminMachineGroupSelect_(name);
    if (typeof autoFillAdminMachineNumber_ === 'function') autoFillAdminMachineNumber_(true);
    showAdminSyncToast('✅ 機種を追加しました（同期中…）', 'ok');
    try {
        const updated = await callGAS('manageMaster', {
            masterType: 'machineGroup', manageAction: 'add', value: name, userName: currentUser
        });
        if (Array.isArray(updated)) pdlMachineGroups = updated;
        persistAdminInitCache_();
        window.refreshAdminMachineGroupSelect_(name);
        showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
    } catch (e) {
        showAdminSyncToast('⚠️ 保存に失敗しました: ' + (e.message || e), 'error');
    }
};

window.renameAdminMachineGroupFromForm_ = async () => {
    const sel = window.getAdminMachineGroupSelectEl_();
    if (!sel || !sel.value) {
        customAlert('編集する機種を選択してください');
        return;
    }
    const original = String(sel.value).trim();
    const raw = prompt('機種名を変更', original);
    if (raw == null) return;
    const newName = String(raw).trim();
    if (!newName) return;
    if (newName !== original && (pdlMachineGroups || []).includes(newName)) {
        customAlert('既に登録されています');
        return;
    }
    if (!await customConfirm(`機種「${original}」を「${newName}」に変更しますか？\n※登録済み農機の同じ機種区分も更新されます。`)) return;
    pdlMachineGroups = (pdlMachineGroups || []).map(t => String(t) === original ? newName : t);
    window.renameAdminMachineGroupInLocalMachines_(original, newName);
    persistAdminInitCache_();
    window.refreshAdminMachineGroupSelect_(newName);
    if (typeof autoFillAdminMachineNumber_ === 'function') autoFillAdminMachineNumber_(true);
    showAdminSyncToast('✅ 機種名を更新しました（同期中…）', 'ok');
    try {
        const updated = await callGAS('manageMaster', {
            masterType: 'machineGroup',
            manageAction: 'edit',
            value: { originalName: original, newData: { name: newName } },
            userName: currentUser
        });
        if (Array.isArray(updated)) pdlMachineGroups = updated;
        persistAdminInitCache_();
        window.refreshAdminMachineGroupSelect_(newName);
        showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
    } catch (e) {
        showAdminSyncToast('⚠️ 保存に失敗しました: ' + (e.message || e), 'error');
    }
};

window.removeAdminMachineGroupFromForm_ = async () => {
    const sel = window.getAdminMachineGroupSelectEl_();
    if (!sel || !sel.value) {
        customAlert('削除する機種を選択してください');
        return;
    }
    const val = String(sel.value).trim();
    if (!await customConfirm(`機種「${val}」をマスタから削除しますか？\n※既に登録済みの農機の機種区分値自体は残ります。`)) return;
    pdlMachineGroups = (pdlMachineGroups || []).filter(t => String(t) !== val);
    persistAdminInitCache_();
    window.refreshAdminMachineGroupSelect_('');
    if (typeof autoFillAdminMachineNumber_ === 'function') autoFillAdminMachineNumber_(true);
    showAdminSyncToast('✅ 機種を削除しました（同期中…）', 'ok');
    try {
        const updated = await callGAS('manageMaster', {
            masterType: 'machineGroup', manageAction: 'delete', value: val, userName: currentUser
        });
        if (Array.isArray(updated)) pdlMachineGroups = updated;
        persistAdminInitCache_();
        window.refreshAdminMachineGroupSelect_('');
        showAdminSyncToast('☁️ サーバーへ削除完了', 'ok');
    } catch (e) {
        showAdminSyncToast('⚠️ 削除に失敗しました: ' + (e.message || e), 'error');
    }
};

window.addAdminMachineTypeFromForm_ = async () => {
    const raw = prompt('新しい機械カテゴリ名を入力してください（例：トラクター）');
    if (raw == null) return;
    const name = String(raw).trim();
    if (!name) return;
    const grpSel = window.getAdminMachineGroupSelectEl_();
    const curGroup = grpSel ? String(grpSel.value || '').trim() : '';
    if (curGroup) {
        window.saveAdminMachineTypeGroupMapping_(name, curGroup);
    }
    if ((pdlMachineTypes || []).includes(name)) {
        customAlert('既に登録されています');
        refreshAdminMachineTypeSelect_(name);
        if (typeof autoFillAdminMachineNumber_ === 'function') autoFillAdminMachineNumber_(true);
        return;
    }
    pdlMachineTypes = [...(pdlMachineTypes || []), name];
    persistAdminInitCache_();
    refreshAdminMachineTypeSelect_(name);
    if (typeof autoFillAdminMachineNumber_ === 'function') autoFillAdminMachineNumber_(true);
    showAdminSyncToast('✅ 機械カテゴリを追加しました（同期中…）', 'ok');
    try {
        const updated = await callGAS('manageMaster', {
            masterType: 'machineType', manageAction: 'add', value: name, userName: currentUser
        });
        if (Array.isArray(updated)) pdlMachineTypes = updated;
        persistAdminInitCache_();
        refreshAdminMachineTypeSelect_(name);
        showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
    } catch (e) {
        showAdminSyncToast('⚠️ 保存に失敗しました: ' + (e.message || e), 'error');
    }
};

window.renameAdminMachineTypeFromForm_ = async () => {
    const sel = window.getAdminMachineTypeSelectEl_();
    if (!sel || !sel.value) {
        customAlert('編集する機械カテゴリを選択してください');
        return;
    }
    const original = String(sel.value).trim();
    const raw = prompt('機械カテゴリ名を変更', original);
    if (raw == null) return;
    const newName = String(raw).trim();
    if (!newName) return;
    if (newName !== original && (pdlMachineTypes || []).includes(newName)) {
        customAlert('既に登録されています');
        return;
    }
    if (!await customConfirm(`機械カテゴリ「${original}」を「${newName}」に変更しますか？\n※登録済み農機の同じカテゴリも更新されます。`)) return;
    pdlMachineTypes = (pdlMachineTypes || []).map(t => String(t) === original ? newName : t);
    window.renameAdminMachineTypeInLocalMachines_(original, newName);
    const grpSel = window.getAdminMachineGroupSelectEl_();
    if (grpSel && grpSel.value) {
        window.saveAdminMachineTypeGroupMapping_(newName, grpSel.value);
    }
    persistAdminInitCache_();
    refreshAdminMachineTypeSelect_(newName);
    if (typeof autoFillAdminMachineNumber_ === 'function') autoFillAdminMachineNumber_(true);
    showAdminSyncToast('✅ 機械カテゴリ名を更新しました（同期中…）', 'ok');
    try {
        const updated = await callGAS('manageMaster', {
            masterType: 'machineType',
            manageAction: 'edit',
            value: { originalName: original, newData: { name: newName } },
            userName: currentUser
        });
        if (Array.isArray(updated)) pdlMachineTypes = updated;
        persistAdminInitCache_();
        refreshAdminMachineTypeSelect_(newName);
        showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
    } catch (e) {
        showAdminSyncToast('⚠️ 保存に失敗しました: ' + (e.message || e), 'error');
    }
};

window.removeAdminMachineTypeFromForm_ = async () => {
    const sel = window.getAdminMachineTypeSelectEl_();
    if (!sel || !sel.value) {
        customAlert('削除する機械カテゴリを選択してください');
        return;
    }
    const val = String(sel.value).trim();
    if (!await customConfirm(`機械カテゴリ「${val}」をマスタから削除しますか？\n※既に登録済みの農機のカテゴリ値自体は残ります。`)) return;
    pdlMachineTypes = (pdlMachineTypes || []).filter(t => String(t) !== val);
    persistAdminInitCache_();
    refreshAdminMachineTypeSelect_('');
    if (typeof autoFillAdminMachineNumber_ === 'function') autoFillAdminMachineNumber_(true);
    showAdminSyncToast('✅ 機械カテゴリを削除しました（同期中…）', 'ok');
    try {
        const updated = await callGAS('manageMaster', {
            masterType: 'machineType', manageAction: 'delete', value: val, userName: currentUser
        });
        if (Array.isArray(updated)) pdlMachineTypes = updated;
        persistAdminInitCache_();
        refreshAdminMachineTypeSelect_('');
        showAdminSyncToast('☁️ サーバーへ削除完了', 'ok');
    } catch (e) {
        showAdminSyncToast('⚠️ 削除に失敗しました: ' + (e.message || e), 'error');
    }
};

function setAdminMachineAddingState_(isAdding) {
    window._adminMachineAdding = !!isAdding;
    const btn = document.getElementById('btnAddAdminMachine');
    if (btn) {
        btn.disabled = !!isAdding;
        btn.style.background = isAdding ? '#9e9e9e' : '#4CAF50';
        btn.style.cursor = isAdding ? 'wait' : 'pointer';
        btn.textContent = isAdding ? '⏳ 追加中です...' : '農機を追加する';
    }
    const statusEl = document.getElementById('add_mac_status_msg');
    if (statusEl) {
        statusEl.style.display = isAdding ? 'block' : 'none';
    }
}

window.execMaster = async (type, act, val) => {
    // 農機マスタは専用GASを使う
    if (type === 'machine') {
        try {
            if (act === 'add') {
                if (window._adminMachineAdding) return;
                const signId = document.getElementById('add_mac_sign').value;
                if (!signId) { customAlert("定位置の看板を選択してください"); return; }
                const sign = loadedPolygons[signId];
                const signName = sign ? sign.name : '';
                let machineNumber = document.getElementById('add_mac_number').value.trim();
                const model = document.getElementById('add_mac_model').value.trim();
                const model2 = ((document.getElementById('add_mac_model2') || {}).value || '').trim();
                const macType = (document.getElementById('add_mac_type') || {}).value || '';
                const group = (document.getElementById('add_mac_group') || {}).value || '';
                const location = (document.getElementById('add_mac_location') || {}).value || '';
                // 同一メインカテゴリ・機械カテゴリ・型式が揃っている場合は番号を自動採番して追加登録可能にする
                if (group && macType && model && !machineNumber) {
                    machineNumber = window.getNextAdminMachineNumber_(group, macType, model, null, model2);
                    const numEl = document.getElementById('add_mac_number');
                    if (numEl) {
                        numEl.value = machineNumber;
                        numEl.dataset.autoFilled = '1';
                    }
                }
                if (!macType && !model && !model2 && !machineNumber) {
                    customAlert("機械カテゴリ・型式名・番号のいずれかを入力してください");
                    return;
                }
                if (group && macType && model && machineNumber) {
                    const newNum = String(machineNumber).trim().replace(/^no\.?/i, '');
                    const dup = window.findAdminMachinesMatchingTrio_(group, macType, model, null, model2).some(mac => {
                        const existingNum = String(mac.machineNumber || mac.serialNo || '').trim().replace(/^no\.?/i, '');
                        return existingNum && newNum && existingNum === newNum;
                    });
                    if (dup) {
                        const suggested = window.getNextAdminMachineNumber_(group, macType, model, null, model2);
                        customAlert(`同じ機種・機械カテゴリ・型式で番号「${machineNumber}」は既にあります。\n番号「${suggested}」などで登録してください。`);
                        return;
                    }
                }
                const name = window.buildAdminMachineDisplayName_(macType, machineNumber, model, macType || model || machineNumber, group, null, model2);
                const fuel = (document.getElementById('add_mac_fuel') || {}).value || '';
                const maker = String((document.getElementById('add_mac_maker') || {}).value || '').trim();
                const hitch = (document.getElementById('add_mac_hitch') || {}).value || '';
                const targetMachineIds = (window.MachineTaxonomy && typeof MachineTaxonomy.collectLinkPickerIds === 'function')
                    ? MachineTaxonomy.collectLinkPickerIds('add_mac_link_wrap', 'add-mac-link-chk')
                    : '';
                const purchaseDate = document.getElementById('add_mac_date').value;
                const workCategory = collectDetailWorksFromInputs('add_mac_category_rows');
                const photoB64 = (window._adminMacPhoto && window._adminMacPhoto.add) || '';
                const photo2B64 = (window._adminMacPhoto && window._adminMacPhoto.add2) || '';
                const photos = photoB64
                    ? [{ filename: (name || 'machine').replace(/\s+/g, '_') + '.jpg', base64: photoB64 }]
                    : [];
                const tempId = newAdminTempId_('tmp');
                if (!window.pdlMachines) window.pdlMachines = [];
                window.pdlMachines.push({
                    id: tempId,
                    name, machineNumber, workCategory, model, model2, type: macType, group, location, fuel, maker, hitch, targetMachineIds, purchaseDate,
                    photo: photoB64 || '',
                    photo2: photo2B64 || '',
                    signName, signId,
                    currentLocName: signName,
                    currentLocId: signId
                });
                if (typeof window.findAdminMachinesMatchingTrio_ === 'function') {
                    window.findAdminMachinesMatchingTrio_(group, macType, model, tempId, model2).forEach(sib => {
                        if (!sib || String(sib.id || '') === String(tempId)) return;
                        if (String(sib.machineNumber || sib.serialNo || '').trim()) return;
                        sib.machineNumber = '1';
                        sib.name = window.buildAdminMachineDisplayName_(sib.type, '1', sib.model, sib.name, sib.group, sib.id, sib.model2);
                        if (sib.id && String(sib.id).indexOf('tmp') !== 0) {
                            enqueueAdminSync_(() => callGAS('editMachineInMaster', {
                                machineId: sib.id,
                                name: sib.name || '',
                                machineNumber: '1',
                                model: sib.model || '',
                                model2: sib.model2 || '',
                                type: sib.type || '',
                                group: sib.group || '',
                                location: sib.location || '',
                                fuel: sib.fuel || '',
                                hitch: sib.hitch || '',
                                purchaseDate: sib.purchaseDate || '',
                                workCategory: sib.workCategory || '',
                                signId: sib.signId || '',
                                signName: sib.signName || ''
                            }));
                        }
                    });
                }
                if (typeof window.refreshAdminMachineDisplayNames_ === 'function') window.refreshAdminMachineDisplayNames_();
                if (window._adminMacPhoto) {
                    window._adminMacPhoto.add = '';
                    window._adminMacPhoto.add2 = '';
                }
                setAdminMachineAddingState_(true);
                showAdminSyncToast('⏳ 農機を追加中です…', 'info', 0);
                persistAdminInitCache_();
                renderMasterSection();
                enqueueAdminSync_(() => callGAS('addMachineToSign', {
                    name, machineNumber, model, model2, type: macType, group, location, fuel, maker, hitch, targetMachineIds, workCategory, purchaseDate,
                    parts: "", photos,
                    photoBase64: photoB64, photoFilename: (name || 'machine').replace(/\s+/g, '_') + '.jpg',
                    photo2Base64: photo2B64, photo2Filename: (name || 'machine').replace(/\s+/g, '_') + '_plate.jpg',
                    signId, signName, userName: currentUser
                })).then(newMac => {
                    const m = (window.pdlMachines || []).find(x => String(x.id) === String(tempId));
                    if (m && newMac) {
                        m.id = newMac.id;
                        m.photo = newMac.photo || m.photo;
                        m.photo2 = newMac.photo2 || m.photo2 || '';
                        m.signName = newMac.signName || signName;
                        m.signId = newMac.signId || signId;
                        if (newMac.name) m.name = newMac.name;
                    }
                    if (newMac && newMac.id && targetMachineIds && window.MachineTaxonomy && typeof MachineTaxonomy.syncBidirectionalLinksInList === 'function') {
                        MachineTaxonomy.syncBidirectionalLinksInList(window.pdlMachines, newMac.id, targetMachineIds, '');
                    }
                    persistAdminInitCache_();
                    if (currentActiveMasterType === 'machine' && (!window.isAdminMasterFormBusy_ || !window.isAdminMasterFormBusy_())) {
                        renderMasterSection();
                    }
                    showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
                }).catch(e => {
                    showAdminSyncToast('⚠️ 保存に失敗しました: ' + (e.message || e), 'error');
                }).finally(() => {
                    setAdminMachineAddingState_(false);
                });
                return;
            } else if (act === 'edit') {
                if (!await customConfirm('更新しますか？')) return;
                const machineId = document.getElementById('edit_mac_id').value;
                let number = document.getElementById('edit_mac_number').value.trim();
                const model = document.getElementById('edit_mac_model').value.trim();
                const model2 = ((document.getElementById('edit_mac_model2') || {}).value || '').trim();
                const macType = (document.getElementById('edit_mac_type') || {}).value || '';
                const group = (document.getElementById('edit_mac_group') || {}).value || '';
                const location = (document.getElementById('edit_mac_location') || {}).value || '';
                if (group && macType && model && !number) {
                    number = window.getNextAdminMachineNumber_(group, macType, model, machineId, model2);
                }
                if (!macType && !model && !model2 && !number) {
                    customAlert("機械カテゴリ・型式名・番号のいずれかを入力してください");
                    return;
                }
                if (group && macType && model && number) {
                    const newNum = String(number).trim().replace(/^no\.?/i, '');
                    const dup = window.findAdminMachinesMatchingTrio_(group, macType, model, machineId, model2).some(mac => {
                        const existingNum = String(mac.machineNumber || mac.serialNo || '').trim().replace(/^no\.?/i, '');
                        return existingNum && newNum && existingNum === newNum;
                    });
                    if (dup) {
                        const suggested = window.getNextAdminMachineNumber_(group, macType, model, machineId, model2);
                        customAlert(`同じ機種・機械カテゴリ・型式で番号「${number}」は既にあります。\n番号「${suggested}」などにしてください。`);
                        return;
                    }
                }
                const name = window.buildAdminMachineDisplayName_(macType, number, model, macType || model || number, group, machineId, model2);
                const fuel = (document.getElementById('edit_mac_fuel') || {}).value || '';
                const maker = String((document.getElementById('edit_mac_maker') || {}).value || '').trim();
                const hitch = (document.getElementById('edit_mac_hitch') || {}).value || '';
                const targetMachineIds = (window.MachineTaxonomy && typeof MachineTaxonomy.collectLinkPickerIds === 'function')
                    ? MachineTaxonomy.collectLinkPickerIds('edit_mac_link_wrap', 'edit-mac-link-chk')
                    : '';
                const date = (document.getElementById('edit_mac_date').value || '').replace(/-/g, '/');
                const category = collectDetailWorksFromInputs('edit_mac_category_rows');
                const signId = (document.getElementById('edit_mac_sign') || {}).value || '';
                if (!signId) { customAlert("定位置・片付け場所の看板を選択してください"); return; }
                const sign = loadedPolygons[signId];
                const signName = sign ? (sign.name || '') : '';
                const photoB64 = (window._adminMacPhoto && window._adminMacPhoto.edit) || '';
                const photo2B64 = (window._adminMacPhoto && window._adminMacPhoto.edit2) || '';
                const clearPhoto = !!(window._adminMacPhoto && window._adminMacPhoto.clearEdit && !photoB64);
                const clearPhoto2 = !!(window._adminMacPhoto && window._adminMacPhoto.clearEdit2 && !photo2B64);
                const photos = photoB64
                    ? [{ filename: (name || 'machine').replace(/\s+/g, '_') + '.jpg', base64: photoB64 }]
                    : [];
                const m = (window.pdlMachines || []).find(x => String(x.id) === String(machineId));
                const prevLinkedIds = (m && window.MachineTaxonomy && typeof MachineTaxonomy.getExplicitLinkedIds === 'function')
                    ? MachineTaxonomy.getExplicitLinkedIds(m, window.pdlMachines || [])
                    : [];
                if (m) {
                    m.name = name; m.machineNumber = number; m.model = model; m.model2 = model2; m.maker = maker;
                    m.type = macType; m.group = group; m.location = location; m.fuel = fuel; m.hitch = hitch;
                    m.targetMachineIds = targetMachineIds;
                    m.purchaseDate = date; m.workCategory = category;
                    m.signId = signId; m.signName = signName;
                    if (photoB64) m.photo = photoB64;
                    else if (clearPhoto) m.photo = '';
                    if (photo2B64) m.photo2 = photo2B64;
                    else if (clearPhoto2) m.photo2 = '';
                }
                if (window.MachineTaxonomy && typeof MachineTaxonomy.syncBidirectionalLinksInList === 'function') {
                    MachineTaxonomy.syncBidirectionalLinksInList(window.pdlMachines, machineId, targetMachineIds, prevLinkedIds);
                }
                if (typeof window.refreshAdminMachineDisplayNames_ === 'function') window.refreshAdminMachineDisplayNames_();
                if (window._adminMacPhoto) {
                    window._adminMacPhoto.edit = '';
                    window._adminMacPhoto.edit2 = '';
                    window._adminMacPhoto.clearEdit = false;
                    window._adminMacPhoto.clearEdit2 = false;
                }
                persistAdminInitCache_();
                renderMasterSection();
                showAdminSyncToast('✅ 反映しました（同期中…）', 'ok');
                enqueueAdminSync_(() => callGAS('editMachineInMaster', {
                    machineId, name, machineNumber: number, model, model2, type: macType, group, location, fuel, maker, hitch, targetMachineIds,
                    purchaseDate: date, workCategory: category, signId, signName,
                    photos,
                    photoBase64: photoB64, photoFilename: (name || 'machine').replace(/\s+/g, '_') + '.jpg',
                    photo2Base64: photo2B64, photo2Filename: (name || 'machine').replace(/\s+/g, '_') + '_plate.jpg',
                    clearPhoto: clearPhoto,
                    clearPhoto2: clearPhoto2
                })).then(saved => {
                    if (m && saved && saved.machine) {
                        m.photo = saved.machine.photo != null ? saved.machine.photo : m.photo;
                        m.photo2 = saved.machine.photo2 != null ? saved.machine.photo2 : m.photo2;
                        if (saved.machine.name) m.name = saved.machine.name;
                    }
                    persistAdminInitCache_();
                    showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
                }).catch(e => showAdminSyncToast('⚠️ 保存に失敗しました: ' + (e.message || e), 'error'));
                return;
            } else {
                if (!await customConfirm('削除しますか？')) return;
                window.pdlMachines = (window.pdlMachines || []).filter(x => String(x.id) !== String(val));
                if (typeof window.refreshAdminMachineDisplayNames_ === 'function') window.refreshAdminMachineDisplayNames_();
                persistAdminInitCache_();
                renderMasterSection();
                showAdminSyncToast('✅ 削除しました（同期中…）', 'ok');
                enqueueAdminSync_(() => callGAS('deleteMachineFromMaster', { machineId: val })).then(() => {
                    persistAdminInitCache_();
                    showAdminSyncToast('☁️ サーバーへ削除完了', 'ok');
                }).catch(e => showAdminSyncToast('⚠️ 削除に失敗しました: ' + (e.message || e), 'error'));
                return;
            }
            persistAdminInitCache_();
            renderMasterSection();
            showAdminSyncToast(act === 'edit' ? '✅ 更新しました（同期中…）' : (act === 'add' ? '✅ 追加しました（同期中…）' : '✅ 削除しました（同期中…）'), 'ok');
        } catch (e) {
            customAlert(e.message || "エラーが発生しました。再度お試しください。");
            renderMasterSection();
        }
        return;
    }

    // 道具マスタの編集は専用GAS（列構成: C=名前 E=使う作業）
    if (type === 'tool' && act === 'edit') {
        try {
            if (!await customConfirm('更新しますか？')) return;
            const toolId = (document.getElementById('edit_tool_id') || {}).value || '';
            const originalName = (document.getElementById('edit_tool_original_name') || {}).value || '';
            const name = (document.getElementById('edit_tool_name') || {}).value.trim();
            if (!name) { customAlert('道具名を入力してください'); return; }
            const workCategory = (document.getElementById('edit_tool_cat') || {}).value.trim();
            const date = (document.getElementById('edit_tool_date') || {}).value || '';
            const regNumber = (document.getElementById('edit_tool_reg') || {}).value || '';
            const key = toolId || originalName;
            pdlTools = (pdlTools || []).map(t => {
                const match = (toolId && String(t.id) === String(toolId)) || String(t.name) === String(originalName);
                if (!match) return t;
                return Object.assign({}, t, { name, workCategory, workTypes: workCategory, date: date || t.date, regNumber: regNumber || t.regNumber });
            });
            persistAdminInitCache_();
            renderMasterSection();
            showAdminSyncToast('✅ 更新しました（同期中…）', 'ok');
            if (toolId) {
                enqueueAdminSync_(() => callGAS('editToolInMaster', {
                    toolId, name, works: workCategory, date, regNumber, userName: currentUser
                })).then(() => {
                    persistAdminInitCache_();
                    showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
                }).catch(e => showAdminSyncToast('⚠️ 保存に失敗しました: ' + (e.message || e), 'error'));
            } else {
                enqueueAdminSync_(() => callGAS('manageMaster', {
                    masterType: 'tool', manageAction: 'edit',
                    value: { originalName, id: key, newData: { name, workCategory } },
                    userName: currentUser
                })).then(list => {
                    if (Array.isArray(list)) applyMasterServerList_('tool', list);
                    persistAdminInitCache_();
                    showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
                }).catch(e => showAdminSyncToast('⚠️ 保存に失敗しました: ' + (e.message || e), 'error'));
            }
        } catch (e) {
            customAlert(e.message || 'エラーが発生しました。再度お試しください。');
            renderMasterSection();
        }
        return;
    }

    let value = val;
    if (act === 'add') {
        if (type === 'crop') {
            const name = document.getElementById('add_crop_name').value.trim();
            if (!name) { customAlert("作物名を入力してください"); return; }
            const planting = (typeof window.readCropPlantingFields_ === 'function')
                ? window.readCropPlantingFields_('add')
                : { rows: 0, pSpace: 0, rSpace: 0, density: parseInt(document.getElementById('add_crop_density')?.value || 0, 10) || 0, yieldPerPlant: '', itemsPerPack: '' };
            value = {
                name: name,
                density: planting.density || 0,
                rows: planting.rows || 0,
                pSpace: planting.pSpace || 0,
                rSpace: planting.rSpace || 0,
                yieldPerPlant: planting.yieldPerPlant,
                itemsPerPack: planting.itemsPerPack,
                tagAbbreviation: (document.getElementById('add_crop_tag_abbreviation')?.value || '').trim(),
                icon: (document.getElementById('add_crop_icon')?.value || '🌱').trim() || '🌱'
            };
        }
        else if (type === 'cropCultSetting') {
            const cropName = (document.getElementById('add_ccs_crop')?.value || '').trim();
            if (!cropName) { customAlert('作物名を選択してください'); return; }
            const holesRaw = document.getElementById('add_ccs_holes')?.value;
            value = {
                cropName,
                sowingHoles: (holesRaw !== '' && holesRaw != null) ? holesRaw : '',
                note: (document.getElementById('add_ccs_note')?.value || '').trim()
            };
        }
        else if (type === 'nurseryLocation') {
            const name = (document.getElementById('add_nur_name')?.value || '').trim();
            if (!name) { customAlert('育苗場所名を入力してください'); return; }
            const polySel = document.getElementById('add_nur_poly');
            const polyId = (polySel?.value || '').trim();
            const polyName = polySel && polySel.selectedIndex >= 0
                ? (polySel.options[polySel.selectedIndex].getAttribute('data-name') || polySel.options[polySel.selectedIndex].text || '')
                : '';
            value = {
                name,
                polyId,
                polyName,
                direction: (document.getElementById('add_nur_dir')?.value || '').trim(),
                note: (document.getElementById('add_nur_note')?.value || '').trim()
            };
        }
        else if (type === 'container') {
            const name = document.getElementById('add_container_name').value.trim();
            if (!name) { customAlert("コンテナ種類を入力してください"); return; }
            const crop = (document.getElementById('add_container_crop')?.value || '').trim();
            if (!crop) { customAlert("品目を選択してください"); return; }
            const contentUnit = (document.getElementById('add_container_content_unit')?.value || '').trim();
            const qtyRaw = document.getElementById('add_container_content_qty')?.value;
            const contentQty = (qtyRaw !== '' && qtyRaw != null) ? Number(qtyRaw) || 0 : '';
            value = { name, crop, contentUnit, contentQty };
        }
        else if (type === 'location') {
            const name = document.getElementById('add_location_name').value.trim();
            if (!name) { customAlert("拠点名を入力してください"); return; }
            const climates = getSelectedLocationClimates('add');
            value = {
                name: name,
                tagAbbreviation: (document.getElementById('add_location_tag_abbreviation')?.value || '').trim(),
                prefecture: document.getElementById('add_location_pref').value,
                city: getLocationCityValue('add'),
                climates: climates,
                climate: climates.join(',')
            };
        }
        else if (type === 'workCategory') { const name = document.getElementById('add_workCategory_name').value.trim(); if (!name) { customAlert("カテゴリ名を入力してください"); return; } value = name; }
        else if (type === 'contentUnit') { const name = document.getElementById('add_contentUnit_name').value.trim(); if (!name) { customAlert("単位名を入力してください"); return; } if ((pdlContentUnits || []).includes(name)) { customAlert("既に登録されています"); return; } value = name; }
        else if (type === 'machineType') { const name = document.getElementById('add_machineType_name').value.trim(); if (!name) { customAlert("カテゴリ名を入力してください"); return; } if ((pdlMachineTypes || []).includes(name)) { customAlert("既に登録されています"); return; } value = name; }
        else if (type === 'machineGroup') { const name = document.getElementById('add_machineGroup_name').value.trim(); if (!name) { customAlert("グループ名を入力してください"); return; } if ((pdlMachineGroups || []).includes(name)) { customAlert("既に登録されています"); return; } value = name; }
        else if (type === 'hitchType') { const name = document.getElementById('add_hitchType_name').value.trim(); if (!name) { customAlert("ヒッチ規格名を入力してください"); return; } if ((pdlHitchTypes || []).includes(name)) { customAlert("既に登録されています"); return; } value = name; }
        else if (type === 'inspection') {
            const target = typeof window.collectAdminInspectionTargetStr_ === 'function'
                ? window.collectAdminInspectionTargetStr_('add')
                : String(document.getElementById('add_insp_target')?.value || '').trim();
            const category = (document.getElementById('add_insp_category')?.value || '').trim();
            const item = (document.getElementById('add_insp_item')?.value || '').trim();
            const note = (document.getElementById('add_insp_note')?.value || '').trim();
            const { inspectionType, alertMonths, alertHourMeter, alertDistance } = window.collectAdminInspectionTypeAndAlert_('add');
            if (!target) { customAlert("対象を1つ以上選択してください"); return; }
            if (!category) { customAlert("点検カテゴリを入力してください"); return; }
            if (!item) { customAlert("点検項目を入力してください"); return; }
            window.addAdminInspectionCategory_(category, target);
            const maxSort = (pdlInspections || []).reduce((mx, x) => Math.max(mx, Number(x.sortOrder) || 0), 0);
            const id = 'insp_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
            value = {
                id,
                machineType: target, target,
                inspectionCategory: category, category,
                item, note, sortOrder: maxSort + 1,
                inspectionType, alertMonths, alertHourMeter, alertDistance
            };
        }
        else if (type === 'tool') { const name = document.getElementById('add_tool_name').value.trim(); if (!name) { customAlert("道具名を入力してください"); return; } value = { name: name, workCategory: document.getElementById('add_tool_cat').value.trim() }; }
        else if (type === 'costItem') {
            const name = (document.getElementById('add_cost_name')?.value || '').trim();
            if (!name) { customAlert('品目名を入力してください'); return; }
            value = {
                name,
                category: document.getElementById('add_cost_category')?.value || 'その他',
                spec: document.getElementById('add_cost_spec')?.value || '',
                unitPrice: document.getElementById('add_cost_price')?.value || 0,
                priceUnit: document.getElementById('add_cost_price_unit')?.value || '円',
                base: document.getElementById('add_cost_base')?.value || 'fixed',
                defaultQty: document.getElementById('add_cost_qty')?.value,
                note: document.getElementById('add_cost_note')?.value || ''
            };
        }
        else if (type === 'material') { const name = document.getElementById('add_mat_name').value.trim(); if (!name) { customAlert("資材名を入力してください"); return; } value = { name: name, workCategory: document.getElementById('add_mat_cat').value.trim(), size: document.getElementById('add_mat_size').value.trim(), unit: document.getElementById('add_mat_unit').value.trim() }; }
        else if (type === 'pesticide') {
            const name = (document.getElementById('add_pest_name')?.value || '').trim();
            if (!name) { customAlert("農薬名を入力してください"); return; }
            const phiRaw = document.getElementById('add_pest_phi')?.value;
            value = {
                name: name,
                activeIngredient: (document.getElementById('add_pest_ingredient')?.value || '').trim(),
                volume: (document.getElementById('add_pest_volume')?.value || '').trim(),
                manufacturer: (document.getElementById('add_pest_maker')?.value || '').trim(),
                cropName: (document.getElementById('add_pest_crop')?.value || '').trim(),
                dilution: (document.getElementById('add_pest_dilution')?.value || '').trim(),
                phiDays: (phiRaw !== '' && phiRaw != null) ? phiRaw : '',
                regNumber: (document.getElementById('add_pest_reg')?.value || '').trim(),
                note: (document.getElementById('add_pest_note')?.value || '').trim()
            };
        }
        else if (type === 'fertilizer') {
            const name = (document.getElementById('add_fert_name')?.value || '').trim();
            if (!name) { customAlert("肥料名を入力してください"); return; }
            value = {
                name: name,
                fertilizerType: (document.getElementById('add_fert_type')?.value || '').trim(),
                nitrogen: (document.getElementById('add_fert_n')?.value || '').trim(),
                phosphate: (document.getElementById('add_fert_p')?.value || '').trim(),
                potash: (document.getElementById('add_fert_k')?.value || '').trim(),
                components: (document.getElementById('add_fert_components')?.value || '').trim(),
                volumeAmount: (document.getElementById('add_fert_volume_amount')?.value || '').trim(),
                volumeUnit: (document.getElementById('add_fert_volume_unit')?.value || '').trim(),
                manufacturer: (document.getElementById('add_fert_maker')?.value || '').trim(),
                regNumber: (document.getElementById('add_fert_reg')?.value || '').trim(),
                note: (document.getElementById('add_fert_note')?.value || '').trim()
            };
        }
        else if (type === 'work') {
            const name = document.getElementById('add_work_name').value.trim();
            if (!name) { customAlert("作業名を入力してください"); return; }
            const aliasNames = (document.getElementById('add_work_aliases')?.value || '').trim();
            const perCropData = collectPerCropDetailWorks('add_work');
            const uiFlags = collectWorkRecordUiFlagsFromForm_('add_work');
            const gearData = (window.PassionMapWeatherGear && window.PassionMapWeatherGear.collectWorkMasterGearFromForm) ? window.PassionMapWeatherGear.collectWorkMasterGearFromForm('add_work') : {};
            value = {
                name: name,
                category: document.getElementById('add_work_category').value,
                aliasNames: aliasNames,
                crops: perCropData.crops,
                cropName: perCropData.cropName,
                cropDetails: perCropData.cropDetails,
                detailWorks: perCropData.detailWorks,
                ...uiFlags,
                ...gearData
            };
            if (pdlWorkMaster.some(w => String(w.name || "").trim() === name)) {
                if (!await customConfirm(`作業名「${name}」は既に登録されています。\n\n既存の内容と、いまの設定を1件に統合して登録しますか？\n（作業名は「${name}」の1つになります）`)) return;
                act = 'merge';
            }
        }
    } else if (act === 'edit') {
        if (!await customConfirm(`更新しますか？`)) return;
        if (type === 'location') {
            const originalName = document.getElementById('edit_location_original_name').value;
            const newName = document.getElementById('edit_location_name').value.trim();
            if (!newName) { customAlert("拠点名を入力してください"); return; }
            const climates = getSelectedLocationClimates('edit');
            value = {
                originalName: originalName,
                newData: {
                    name: newName,
                    tagAbbreviation: (document.getElementById('edit_location_tag_abbreviation')?.value || '').trim(),
                    prefecture: document.getElementById('edit_location_pref').value,
                    city: getLocationCityValue('edit'),
                    climates: climates,
                    climate: climates.join(',')
                }
            };
        } else if (type === 'work') {
            const originalName = document.getElementById('edit_work_original_name').value;
            const newName = document.getElementById('edit_work_name').value.trim();
            if (!newName) { customAlert("作業名を入力してください"); return; }
            const aliasNames = (document.getElementById('edit_work_aliases')?.value || '').trim();
            const perCropData = collectPerCropDetailWorks('edit_work');
            const uiFlags = collectWorkRecordUiFlagsFromForm_('edit_work');
            const gearData = (window.PassionMapWeatherGear && window.PassionMapWeatherGear.collectWorkMasterGearFromForm) ? window.PassionMapWeatherGear.collectWorkMasterGearFromForm('edit_work') : {};
            value = {
                originalName: originalName,
                name: newName,
                newData: {
                    name: newName,
                    category: document.getElementById('edit_work_category').value,
                    aliasNames: aliasNames,
                    crops: perCropData.crops,
                    cropName: perCropData.cropName,
                    cropDetails: perCropData.cropDetails,
                    detailWorks: perCropData.detailWorks,
                    ...uiFlags,
                    ...gearData
                }
            };
            if (newName !== String(originalName || "").trim() && pdlWorkMaster.some(w => String(w.name || "").trim() === newName)) {
                if (!await customConfirm(`作業名「${newName}」は既に登録されています。\n\n既存の内容と「${originalName}」の設定を1件に統合しますか？\n「${originalName}」の行は削除し、類似作業名に残します。\n（作業名は「${newName}」の1つになります）`)) return;
                act = 'merge';
            }
        } else if (type === 'machineGroup') {
            const originalName = document.getElementById('edit_machineGroup_original_name').value;
            const newName = document.getElementById('edit_machineGroup_name').value.trim();
            if (!newName) { customAlert("グループ名を入力してください"); return; }
            if (newName !== String(originalName || "").trim() && (pdlMachineGroups || []).includes(newName)) {
                customAlert("既に登録されています");
                return;
            }
            value = {
                originalName: originalName,
                newData: { name: newName }
            };
        } else if (type === 'machineType') {
            const originalName = document.getElementById('edit_machineType_original_name').value;
            const newName = document.getElementById('edit_machineType_name').value.trim();
            if (!newName) { customAlert("機械カテゴリ名を入力してください"); return; }
            if (newName !== String(originalName || "").trim() && (pdlMachineTypes || []).includes(newName)) {
                customAlert("既に登録されています");
                return;
            }
            value = {
                originalName: originalName,
                newData: { name: newName }
            };
        } else if (type === 'workCategory') {
            const originalName = document.getElementById('edit_workCategory_original_name').value;
            const newName = document.getElementById('edit_workCategory_name').value.trim();
            if (!newName) { customAlert("カテゴリ名を入力してください"); return; }
            if (newName !== String(originalName || "").trim() && (pdlWorkCategories || []).includes(newName)) {
                customAlert(`カテゴリ名「${newName}」は既に登録されています`);
                return;
            }
            value = {
                originalName: originalName,
                newData: { name: newName }
            };
        } else if (type === 'contentUnit') {
            const originalName = document.getElementById('edit_contentUnit_original_name').value;
            const newName = document.getElementById('edit_contentUnit_name').value.trim();
            if (!newName) { customAlert("単位名を入力してください"); return; }
            if (newName !== String(originalName || "").trim() && (pdlContentUnits || []).includes(newName)) {
                customAlert(`単位名「${newName}」は既に登録されています`);
                return;
            }
            value = {
                originalName: originalName,
                newData: { name: newName }
            };
        } else if (type === 'crop') {
            const originalName = document.getElementById('edit_crop_original_name').value;
            const newName = document.getElementById('edit_crop_name').value.trim();
            if (!newName) { customAlert("作物名を入力してください"); return; }
            if (newName !== String(originalName || "").trim() && (pdlCrops || []).some(c => c.name === newName)) {
                customAlert(`作物名「${newName}」は既に登録されています`);
                return;
            }
            const planting = (typeof window.readCropPlantingFields_ === 'function')
                ? window.readCropPlantingFields_('edit')
                : { rows: 0, pSpace: 0, rSpace: 0, density: parseInt(document.getElementById('edit_crop_density')?.value || 0, 10) || 0, yieldPerPlant: '', itemsPerPack: '' };
            value = {
                originalName: originalName,
                newData: {
                    name: newName,
                    density: planting.density || 0,
                    rows: planting.rows || 0,
                    pSpace: planting.pSpace || 0,
                    rSpace: planting.rSpace || 0,
                    yieldPerPlant: planting.yieldPerPlant,
                    itemsPerPack: planting.itemsPerPack,
                    tagAbbreviation: (document.getElementById('edit_crop_tag_abbreviation')?.value || '').trim(),
                    icon: (document.getElementById('edit_crop_icon')?.value || '🌱').trim() || '🌱'
                }
            };
        } else if (type === 'container') {
            const originalName = document.getElementById('edit_container_original_name').value;
            const originalCrop = document.getElementById('edit_container_original_crop')?.value || '';
            const newName = document.getElementById('edit_container_name').value.trim();
            const newCrop = (document.getElementById('edit_container_crop')?.value || '').trim();
            if (!newName) { customAlert("コンテナ種類を入力してください"); return; }
            if (!newCrop) { customAlert("品目を選択してください"); return; }
            if ((newName !== String(originalName || "").trim() || newCrop !== String(originalCrop || "").trim())
                && (pdlContainers || []).some(c => c.name === newName && c.crop === newCrop)) {
                customAlert(`「${newName}」×「${newCrop}」は既に登録されています`);
                return;
            }
            const contentUnit = (document.getElementById('edit_container_content_unit')?.value || '').trim();
            const qtyRaw = document.getElementById('edit_container_content_qty')?.value;
            const contentQty = (qtyRaw !== '' && qtyRaw != null) ? Number(qtyRaw) || 0 : '';
            value = {
                originalName: originalName,
                originalCrop: originalCrop,
                newData: {
                    name: newName,
                    crop: newCrop,
                    contentUnit,
                    contentQty
                }
            };
        } else if (type === 'pesticide') {
            const id = document.getElementById('edit_pest_id')?.value || '';
            const newName = (document.getElementById('edit_pest_name')?.value || '').trim();
            if (!id) { customAlert("編集対象IDがありません"); return; }
            if (!newName) { customAlert("農薬名を入力してください"); return; }
            const phiRaw = document.getElementById('edit_pest_phi')?.value;
            value = {
                id: id,
                newData: {
                    name: newName,
                    activeIngredient: (document.getElementById('edit_pest_ingredient')?.value || '').trim(),
                    volume: (document.getElementById('edit_pest_volume')?.value || '').trim(),
                    manufacturer: (document.getElementById('edit_pest_maker')?.value || '').trim(),
                    cropName: (document.getElementById('edit_pest_crop')?.value || '').trim(),
                    dilution: (document.getElementById('edit_pest_dilution')?.value || '').trim(),
                    phiDays: (phiRaw !== '' && phiRaw != null) ? phiRaw : '',
                    useTimingText: (document.getElementById('edit_pest_timing')?.value || '').trim(),
                    regNumber: (document.getElementById('edit_pest_reg')?.value || '').trim(),
                    note: (document.getElementById('edit_pest_note')?.value || '').trim()
                }
            };
        } else if (type === 'fertilizer') {
            const id = document.getElementById('edit_fert_id')?.value || '';
            const newName = (document.getElementById('edit_fert_name')?.value || '').trim();
            if (!id) { customAlert("編集対象IDがありません"); return; }
            if (!newName) { customAlert("肥料名を入力してください"); return; }
            value = {
                id: id,
                newData: {
                    name: newName,
                    fertilizerType: (document.getElementById('edit_fert_type')?.value || '').trim(),
                    nitrogen: (document.getElementById('edit_fert_n')?.value || '').trim(),
                    phosphate: (document.getElementById('edit_fert_p')?.value || '').trim(),
                    potash: (document.getElementById('edit_fert_k')?.value || '').trim(),
                    components: (document.getElementById('edit_fert_components')?.value || '').trim(),
                    volumeAmount: (document.getElementById('edit_fert_volume_amount')?.value || '').trim(),
                    volumeUnit: (document.getElementById('edit_fert_volume_unit')?.value || '').trim(),
                    manufacturer: (document.getElementById('edit_fert_maker')?.value || '').trim(),
                    regNumber: (document.getElementById('edit_fert_reg')?.value || '').trim(),
                    note: (document.getElementById('edit_fert_note')?.value || '').trim()
                }
            };
        } else if (type === 'costItem') {
            const id = document.getElementById('edit_cost_id')?.value || '';
            const newName = (document.getElementById('edit_cost_name')?.value || '').trim();
            if (!id) { customAlert('編集対象IDがありません'); return; }
            if (!newName) { customAlert('品目名を入力してください'); return; }
            value = {
                id: id,
                newData: {
                    name: newName,
                    category: document.getElementById('edit_cost_category')?.value || 'その他',
                    spec: document.getElementById('edit_cost_spec')?.value || '',
                    unitPrice: document.getElementById('edit_cost_price')?.value || 0,
                    priceUnit: document.getElementById('edit_cost_price_unit')?.value || '円',
                    base: document.getElementById('edit_cost_base')?.value || 'fixed',
                    defaultQty: document.getElementById('edit_cost_qty')?.value,
                    note: document.getElementById('edit_cost_note')?.value || ''
                }
            };
        } else if (type === 'inspection') {
            const id = document.getElementById('edit_insp_id')?.value || '';
            const target = typeof window.collectAdminInspectionTargetStr_ === 'function'
                ? window.collectAdminInspectionTargetStr_('edit')
                : String(document.getElementById('edit_insp_target')?.value || '').trim();
            const category = (document.getElementById('edit_insp_category')?.value || '').trim();
            const item = (document.getElementById('edit_insp_item')?.value || '').trim();
            const note = (document.getElementById('edit_insp_note')?.value || '').trim();
            const sortOrder = Number(document.getElementById('edit_insp_sortOrder')?.value) || 0;
            const { inspectionType, alertMonths, alertHourMeter, alertDistance } = window.collectAdminInspectionTypeAndAlert_('edit');
            if (!id) { customAlert("編集対象IDがありません"); return; }
            if (!target) { customAlert("対象を1つ以上選択してください"); return; }
            if (!category) { customAlert("点検カテゴリを入力してください"); return; }
            if (!item) { customAlert("点検項目を入力してください"); return; }
            window.addAdminInspectionCategory_(category, target);
            value = {
                id,
                newData: {
                    machineType: target, target,
                    inspectionCategory: category, category,
                    item, note, sortOrder,
                    inspectionType, alertMonths, alertHourMeter, alertDistance
                }
            };
        }
    } else {
        if (type === 'container') {
            let parsed = null;
            try { parsed = JSON.parse(decodeURIComponent(val)); } catch (e) { parsed = null; }
            const delName = parsed ? (parsed.name || '') : val;
            const delCrop = parsed ? (parsed.crop || '') : '';
            const msg = delCrop
                ? `コンテナ「${delName}」×品目「${delCrop}」を削除しますか？`
                : `削除しますか？`;
            if (!await customConfirm(msg)) return;
            value = { name: delName, crop: delCrop };
        } else {
            if (!await customConfirm(`削除しますか？`)) return;
            value = { id: val };
        }
    }
    applyOptimisticMasterChange_(type, act, value);
    if (type === 'work') { try { closeWorkMasterEditModal(); } catch (e) { } }
    if (act === 'edit' && type === 'machineType' && value && value.originalName && value.newData) {
        const o = String(value.originalName).trim();
        const n = String(value.newData.name || '').trim();
        if (o && n && o !== n && typeof window.renameAdminMachineTypeInLocalMachines_ === 'function') {
            window.renameAdminMachineTypeInLocalMachines_(o, n);
        }
    }
    if (act === 'edit' && type === 'workCategory' && value && value.originalName && value.newData) {
        const o = String(value.originalName).trim();
        const n = String(value.newData.name || '').trim();
        if (o && n && o !== n && Array.isArray(pdlWorkMaster)) {
            pdlWorkMaster.forEach(w => { if ((w.category || '') === o) w.category = n; });
        }
    }
    if (act === 'edit' && type === 'crop' && value && value.originalName && value.newData) {
        const o = String(value.originalName).trim();
        const n = String(value.newData.name || '').trim();
        if (o && n && o !== n && Array.isArray(pdlWorkMaster)) {
            pdlWorkMaster.forEach(w => {
                if (!w) return;
                if (w.cropName === o) w.cropName = n;
                else if (w.cropName && String(w.cropName).includes(o)) {
                    w.cropName = String(w.cropName).split(/[,、]/).map(s => s.trim() === o ? n : s.trim()).filter(Boolean).join(',');
                }
                if (Array.isArray(w.crops)) w.crops = w.crops.map(c => c === o ? n : c);
            });
        }
    }
    if ((type === 'fertilizer' || type === 'pesticide') && act === 'add') {
        window['_' + type + 'MasterActiveTab'] = 'registered';
    }
    persistAdminInitCache_();
    renderMasterSection();
    showAdminSyncToast(act === 'merge' ? '✅ 統合しました（同期中…）' : (act === 'edit' ? '✅ 更新しました（同期中…）' : (act === 'add' ? '✅ 追加しました（同期中…）' : '✅ 削除しました（同期中…）')), 'ok');
    const _syncSeq = (window._adminMasterSyncSeq = (window._adminMasterSyncSeq || 0) + 1);
    const payload = { masterType: type, manageAction: act, value: value, userName: currentUser };
    syncAdminCall_('manageMaster', payload, { key: 'manageMaster:' + type + ':' + act + ':' + Date.now(), op: 'manageMaster', payload }).then(updatedList => {
        if (_syncSeq !== window._adminMasterSyncSeq) {
            showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
            return;
        }
        applyMasterServerList_(type, updatedList);
        persistAdminInitCache_();
        const mm = document.getElementById('masterModal');
        const em = document.getElementById('equipmentManageModal');
        const modalOpen = (mm && mm.style.display === 'flex') || (em && em.style.display === 'flex' && window._equipmentManageActive);
        if (modalOpen && !(typeof window.isAdminMasterFormBusy_ === 'function' && window.isAdminMasterFormBusy_())) {
            renderMasterSection();
        }
        showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
    }).catch(() => { });
};

function showToukiInfo(id) {
    const p = loadedPolygons[id]; if (!p.toukiId) { customAlert("紐付いている登記情報がありません"); return; }
    const modalBody = document.getElementById('modalBody');
    const detailLoad = window.AppLoading ? AppLoading.inline(modalBody, { label: '登記情報を取得中...', detail: '登録内容を確認しています', delay: 0 }) : null;
    if (!detailLoad) modalBody.innerHTML = "読み込み中...";
    document.getElementById('modal').style.display = 'flex';
    callGAS('getToukiDetails', { toukiIds: p.toukiId }).then(details => {
        if (detailLoad) detailLoad.done();
        let html = `<h3>${p.name} の登記情報</h3><table style="width:100%;font-size:12px;border-collapse:collapse;margin-bottom:15px;" border="1"><tr><th>ID</th><th>住所</th><th>面積</th><th>地主</th></tr>`;
        details.forEach(d => html += `<tr><td>${d.id}</td><td>${d.address}</td><td>${d.area}</td><td>${d.owner}</td></tr>`);
        document.getElementById('modalBody').innerHTML = html + `</table><button onclick="document.getElementById('modal').style.display='none'" style="width:100%;padding:10px;background:#666;color:#fff;border-radius:4px;border:none;font-weight:bold;">閉じる</button>`;
    }).catch(e => {
        if (detailLoad) detailLoad.fail('登記情報の取得に失敗しました');
        customAlert("取得失敗");
    });
}

function openAddTouki(hojoId) {
    document.getElementById('modalBody').innerHTML = `<h3>📋 登記マスタ登録</h3><label class="form-label">公報住所・地番</label><input type="text" id="t_addr" class="form-input" placeholder="例: 阿南市宝田町〇〇"><label class="form-label">住所面積 (㎡)</label><input type="text" id="t_area" class="form-input"><label class="form-label">地主名</label><input type="text" id="t_owner" class="form-input"><label class="form-label">所有形態</label><select id="t_type" class="form-input"><option value="借地">借地</option><option value="自作地">自作地</option></select><div style="display:flex;gap:10px;"><button onclick="saveTouki('${hojoId}')" style="background:#d32f2f;color:white;flex:1;padding:10px;border-radius:4px;border:none;font-weight:bold;">登録＆紐付</button><button onclick="document.getElementById('modal').style.display='none'" style="background:#ccc;flex:1;padding:10px;border-radius:4px;color:#333;border:none;font-weight:bold;">戻る</button></div>`;
    document.getElementById('modal').style.display = 'flex';
}

function saveTouki(hojoId) {
    const ad = document.getElementById('t_addr').value, ar = document.getElementById('t_area').value, ow = document.getElementById('t_owner').value, ty = document.getElementById('t_type').value;
    if (!ad) { customAlert("住所は必須です"); return; }
    const p = loadedPolygons[hojoId];
    const tempToukiId = 'T-tmp_' + Date.now().toString(36);
    toukiList = (toukiList || []).concat([{ id: tempToukiId, address: ad, area: ar, owner: ow, type: ty }]);
    if (p) {
        p.toukiId = p.toukiId ? (p.toukiId + ',' + tempToukiId) : tempToukiId;
        persistAdminInitCache_();
    }
    document.getElementById('modal').style.display = 'none';
    showAdminSyncToast('✅ 登記を反映しました（同期中…）', 'ok');
    const payload = { toukiData: { address: ad, area: ar, owner: ow, type: ty }, targetHojoId: hojoId };
    syncAdminCall_('saveTouki', payload, { key: 'saveTouki:' + hojoId + ':' + tempToukiId, op: 'saveTouki', payload }).then(realId => {
        if (p && realId && p.toukiId) p.toukiId = String(p.toukiId).split(',').map(x => x.trim() === tempToukiId ? realId : x).join(',');
        persistAdminInitCache_();
        showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
    }).catch(() => { });
}

function adminSignFunctionNames_() {
    const names = [];
    const push = (n) => {
        const s = String(n == null ? '' : (n.name || n)).trim();
        if (!s || names.indexOf(s) >= 0) return;
        names.push(s);
    };
    ['機能なし', '倉庫', '在庫', '給油', '車両設置場所', '機械設置場所', '道具管理', '鳥獣害設定'].forEach(push);
    return names;
}

function adminSignFunctionHint_(func) {
    const f = String(func || '').trim();
    if (!f || f === '機能なし') return '名前とアイコンだけの看板です。';
    if (f.indexOf('倉庫') >= 0 || f.indexOf('在庫') >= 0) return '資材の登録と、在庫の入出庫ができます。';
    if (f.indexOf('給油') >= 0) return '作業者画面に「給油する」が出ます。';
    if (f.indexOf('車両設置場所') >= 0) return '車両の定位置（設置看板場所）の候補として使えます。';
    if (f.indexOf('機械設置場所') >= 0) return '農機・機械の定位置（設置看板場所）の候補として使えます。';
    if (f.indexOf('車両・機械管理') >= 0 || f.indexOf('農機管理') >= 0) return '旧設定の車両・農機看板です（「車両設置場所」「機械設置場所」への変更を推奨）。';
    if (f.indexOf('道具管理') >= 0) return '作業者画面に「道具状況」が出ます。';
    if (f.indexOf('鳥獣害設定') === 0) {
        const species = f.slice('鳥獣害設定'.length).replace(/^[-－ー]/, '').trim();
        return species ? `生物名「${species}」を機能に残します。` : '生物名を「鳥獣害設定-生物名」として残します。';
    }
    return 'この看板に保存されている機能です。';
}

function adminSignFunctionSelectHtml_(id, selected, onchange) {
    const cur = String(selected || '').trim() || '機能なし';
    const names = adminSignFunctionNames_();
    if (names.indexOf(cur) < 0) names.unshift(cur);
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const oc = onchange ? ` onchange="${onchange}"` : '';
    return `<select id="${esc(id)}" class="form-input" style="width:100%; margin-bottom:4px; padding:8px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box;"${oc}>` +
        names.map((n) => `<option value="${esc(n)}" ${n === cur ? 'selected' : ''}>${esc(n)}</option>`).join('') +
        `</select>`;
}

function adminSignFunctionFieldHtml_(id, selected) {
    const cur = String(selected || '').trim() || '機能なし';
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    return `<div style="font-size:11px; font-weight:bold; color:#555; text-align:left; margin-bottom:4px;">看板機能</div>` +
        adminSignFunctionSelectHtml_(id, cur, 'updateAdminSignFunctionHint_(this)') +
        `<div id="${esc(id)}Hint" style="font-size:11px; color:#666; text-align:left; line-height:1.4; margin:0 0 10px;">${esc(adminSignFunctionHint_(cur))}</div>`;
}

function updateAdminSignFunctionHint_(selectEl) {
    if (!selectEl) return;
    const hint = document.getElementById(String(selectEl.id || '') + 'Hint');
    if (hint) hint.textContent = adminSignFunctionHint_(selectEl.value);
    const linkBtn = document.getElementById('btnLinkSignEdit');
    if (linkBtn) linkBtn.style.display = String(selectEl.value || '').indexOf('給油') >= 0 ? 'block' : 'none';
}

function signKeepsMaterials_(p) {
    if (window.SignGroup && window.SignGroup.isParentSign(p)) return false;
    const f = String((p && p.signFunction) || '');
    return f.indexOf('倉庫') >= 0 || f.indexOf('在庫') >= 0;
}

function openAttr(id) {
    const p = loadedPolygons[id];
    if (p.isMarker && isAdminLocationPin_(p)) {
        const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        infoWindow.setContent(`
             <div style="text-align:center; width:260px; box-sizing:border-box; padding:10px; font-family:sans-serif;">
               <div style="font-size:14px; margin-bottom:8px; color:#F57F17; font-weight:bold;">🏢 拠点名の変更</div>
               <div style="font-size:11px; color:#666; text-align:left; line-height:1.4; margin:0 0 8px;">名前を変えると、各項目の拠点の選択肢も同じ名前に変わります。</div>
               <input type="text" id="rnIn" value="${esc(p.name)}" class="form-input" style="width:100%; margin-bottom:10px; padding:8px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box;">
               <button onclick="execAttr('${id}')" style="width:100%; padding:10px; border-radius:4px; border:none; background:#F9A825; color:#3E2723; font-weight:bold; cursor:pointer;">保存</button>
             </div>
           `);
    } else if (p.isMarker && isAdminPlacePin_(p)) {
        const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        const meta = adminPlacePinMeta_(p);
        const shipOn = meta.kind === 'ship';
        const locOptions = `<option value="">未設定</option>` + (pdlLocations || []).map(l =>
            `<option value="${esc(l)}" ${String(l) === String(p.location || '') ? 'selected' : ''}>${esc(l)}</option>`
        ).join('');
        infoWindow.setContent(`
             <div style="text-align:left; width:280px; box-sizing:border-box; padding:10px; font-family:sans-serif; color:#333;">
               <div style="font-size:14px; margin-bottom:8px; color:#1565C0; font-weight:bold; text-align:center;">📍 地点の変更</div>
               <div style="font-size:11px; color:#666; line-height:1.4; margin:0 0 8px;">看板や拠点とは別の目印です。出荷先の店舗や、作業で使う場所の名前を直せます。</div>
               <label style="font-size:12px; font-weight:bold; color:#555;">地点名 *</label>
               <input type="text" id="ppName" value="${esc(p.name)}" class="form-input" style="width:100%; margin-bottom:8px; padding:8px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box;">
               <div style="font-size:12px; font-weight:bold; color:#555; margin-bottom:4px;">種類</div>
               <label style="display:block; font-size:13px; margin-bottom:4px;"><input type="radio" name="ppKind" value="ship" ${shipOn ? 'checked' : ''}> 🏪 出荷先店舗</label>
               <label style="display:block; font-size:13px; margin-bottom:8px;"><input type="radio" name="ppKind" value="use" ${shipOn ? '' : 'checked'}> 📌 利用する場所</label>
               <label style="font-size:12px; font-weight:bold; color:#555;">メモ</label>
               <textarea id="ppMemo" class="form-input" rows="2" style="width:100%; margin-bottom:8px; padding:8px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box; resize:vertical;">${esc(p.placeMemo || '')}</textarea>
               <label style="font-size:12px; font-weight:bold; color:#555;">関連する拠点</label>
               <select id="ppBase" class="form-input" style="width:100%; margin-bottom:10px; padding:8px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box;">${locOptions}</select>
               <button onclick="execAttr('${id}')" style="width:100%; padding:10px; border-radius:4px; border:none; background:#1565C0; color:white; font-weight:bold; cursor:pointer;">保存</button>
             </div>
           `);
    } else if (p.isMarker) {
        const defaultLoc = String(p.location || localStorage.getItem('passionMapUserLocation') || '').trim();
        const locOptions = `<option value="">未設定</option>` + (pdlLocations || []).map(l =>
            `<option value="${String(l).replace(/"/g, '&quot;')}" ${l === defaultLoc ? 'selected' : ''}>${l}</option>`
        ).join('');
        const currentParentId = String(p.parentSignId || '').trim();
        const parentPoly = currentParentId ? loadedPolygons[currentParentId] : null;
        const isParentNow = !!(window.SignGroup && window.SignGroup.isParentSign(p));
        const childCount = (window.SignGroup ? window.SignGroup.getChildren(id, loadedPolygons).length : 0);
        const childNote = currentParentId
            ? `<div style="background:#FFF3E0;color:#E65100;border-radius:6px;padding:6px;margin-bottom:8px;font-size:10px;text-align:left;line-height:1.4;">いまは「${String(parentPoly ? parentPoly.name : currentParentId).replace(/</g, '&lt;')}」の小看板です。大看板にすると外れます。</div>`
            : '';
        if (!window.isReturningFromLinkSelect) { window.tempLinkedSigns = p.linkedSigns ? p.linkedSigns.split(',').filter(String) : []; }
        window.isReturningFromLinkSelect = false;
        infoWindow.setContent(`
             <div style="text-align:center; width:280px; box-sizing:border-box; padding:10px; font-family:sans-serif;">
               <div style="font-size:14px; margin-bottom:10px;">看板情報変更</div>
               <div style="font-size:11px; font-weight:bold; color:#555; text-align:left; margin-bottom:4px;">看板名</div>
               <input type="text" id="rnIn" value="${p.name}" class="form-input" style="width:100%; margin-bottom:10px; padding:8px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box;">
               <div id="rnFuncBox" style="${isParentNow ? 'opacity:0.65;' : ''}">
                 ${adminSignFunctionFieldHtml_('rnFunc', isParentNow ? '機能なし' : p.signFunction)}
                 <div id="rnFuncParentNote" style="display:${isParentNow ? 'block' : 'none'}; font-size:10px; color:#7E57C2; font-weight:bold; margin-top:-6px; margin-bottom:8px; text-align:left;">※大看板（親看板）は目印のため看板機能は無効になります</div>
               </div>
               <div style="font-size:11px; font-weight:bold; color:#555; text-align:left; margin-bottom:4px;">拠点</div>
               <select id="rnLoc" class="form-input" style="width:100%; margin-bottom:4px; padding:8px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box;">${locOptions}</select>
               <div style="font-size:11px; color:#666; text-align:left; line-height:1.4; margin:0 0 8px;">この看板の所属拠点です。</div>
               ${childNote}
               ${isParentNow ? `
               <div style="background:#EDE7F6;border:1px solid #7E57C2;border-radius:8px;padding:8px;margin-bottom:8px;text-align:left;">
                 <div style="font-size:12px;font-weight:bold;color:#4A148C;margin-bottom:6px;">🪧 大看板（親看板・目印）</div>
                 <button type="button" onclick="startAdminSignGroupMapSelect('${id}')" style="width:100%;background:#6A1B9A;color:white;border:none;border-radius:6px;padding:9px;font-weight:bold;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;box-shadow:0 1px 3px rgba(0,0,0,0.15);">
                   <span>🗺️ 地図から小看板を束ねる</span>
                   <span style="background:rgba(255,255,255,0.25);border-radius:10px;padding:1px 6px;font-size:11px;">${childCount}件</span>
                 </button>
                 <div style="font-size:10px;color:#666;text-align:left;line-height:1.3;margin-top:4px;">タップすると地図上で束ねる小看板を選択できます。</div>
               </div>
               ` : ''}
               <button onclick="execAttr('${id}')" style="width:100%; padding:10px; border-radius:4px; border:none; background:#d32f2f; color:white; font-weight:bold; cursor:pointer;">保存</button>
             </div>
           `);
        if (isParentNow) {
            setTimeout(() => {
                const funcEl = document.getElementById('rnFunc');
                if (funcEl) { funcEl.disabled = true; funcEl.value = '機能なし'; }
            }, 0);
        }
    } else {
        infoWindow.setContent(`<div style="width:240px;max-width:100%;box-sizing:border-box;text-align:left;color:#333;padding:4px;"><b>圃場情報変更</b><br><label class="form-label">名前</label><input type="text" id="edN" value="${p.name}" class="form-input"><label class="form-label">拠点</label><select id="edL" class="form-input"><option value="">未設定</option>${pdlLocations.map(l => `<option value="${l}" ${l === p.location ? 'selected' : ''}>${l}</option>`).join('')}</select><label class="form-label">条件</label><select id="edC" class="form-input"><option value="">未設定</option>${pdlConditions.map(c => `<option value="${c}" ${c === p.condition ? 'selected' : ''}>${c}</option>`).join('')}</select><label class="form-label">土質</label><select id="edSoil" class="form-input"><option value="">未設定</option>${(['粘土質', '砂質', '壌質']).map(s => `<option value="${s}" ${s === (p.soilType || '') ? 'selected' : ''}>${s}</option>`).join('')}</select><div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;"><label class="form-label" style="margin:0;">稼働状況</label><button type="button" onclick="openFieldStatusManager()" style="background:none;border:none;color:#1976d2;font-size:11px;cursor:pointer;padding:0;font-weight:bold;">⚙️ 管理</button></div><select id="edS" class="form-input" onchange="handleStatusSelect(this)"><option value="">未設定</option>${pdlStatuses.map(s => `<option value="${s}" ${s === p.status ? 'selected' : ''}>${s}</option>`).join('')}<option value="ADD_NEW" style="color:#1976d2;font-weight:bold;">➕ 新規項目追加...</option><option value="MANAGE_STATUS" style="color:#d32f2f;font-weight:bold;">⚙️ 項目の編集・削除...</option></select><label class="form-label">直ダンプ</label><select id="edDirectDump" class="form-input"><option value="可" ${p.directDumpAllowed === false ? '' : 'selected'}>可</option><option value="不可" ${p.directDumpAllowed === false ? 'selected' : ''}>不可</option></select><label class="form-label">共有GoogleマップURL</label><button type="button" id="edMapUrlBtn" onclick="openAdminFieldMapUrlTool_('${id}')" class="form-input" style="background:${String(p.googleMapsUrl || '').trim() ? '#E8F5E9' : '#FFF8E1'};font-weight:bold;cursor:pointer;text-align:left;">${String(p.googleMapsUrl || '').trim() ? '✅ 共有ツールを開く（登録済）' : '🔗 共有ツールを開く'}</button><button onclick="execAttr('${id}')" style="background:#d32f2f;color:white;width:100%;padding:10px;border-radius:4px;font-weight:bold;border:none;margin-top:10px;">情報を更新</button></div>`);
    }
}

function execAttr(id) {
    const p = loadedPolygons[id];
    if (!p) return;
    if (p.isMarker && isAdminLocationPin_(p)) {
        const n = String((document.getElementById('rnIn') || {}).value || '').trim();
        if (!n) { customAlert('拠点名を入力してください'); return; }
        const prev = String(p.name || '').trim();
        if (n !== prev) {
            const dupId = findLocationPinIdByName_(n);
            if (dupId && dupId !== id) { customAlert('その拠点名のピンは既にあります'); return; }
            if ((pdlLocations || []).some(l => String(l) === n)) { customAlert('その拠点名は既に選択肢にあります'); return; }
            const detail = (pdlLocationDetails || []).find(l => String((l && l.name) || l) === prev) || { name: prev };
            const newData = Object.assign({}, detail, { name: n });
            applyOptimisticMasterChange_('location', 'edit', { originalName: prev, newData: newData });
            const masterPayload = { masterType: 'location', manageAction: 'edit', value: { originalName: prev, newData: newData }, userName: currentUser };
            syncAdminCall_('manageMaster', masterPayload, { key: 'manageMaster:location:edit:' + Date.now(), op: 'manageMaster', payload: masterPayload }).then(list => {
                if (Array.isArray(list)) applyMasterServerList_('location', list);
                persistAdminInitCache_();
            }).catch(() => { });
        }
        const pos = p.marker.getPosition();
        p.name = n;
        p.location = n;
        p.signFunction = window.LOCATION_PIN_SIGN_FUNCTION || '拠点';
        p.labelConfig = (typeof window.locationPinLabelConfig_ === 'function')
            ? window.locationPinLabelConfig_(n, map.getZoom())
            : { text: n, color: '#3E2723', fontSize: '13px', fontWeight: 'bold', className: 'location-pin-label' };
        p.marker.setMap(null);
        p.marker = createLocationPinMarker(n, pos, p._adminIdRef || id);
        infoWindow.close();
        showAdminSyncToast('✅ 拠点名を反映しました（同期中…）', 'ok');
        syncUpdatePolygon_(p).then(ok => { if (ok) showAdminSyncToast('☁️ サーバーへ保存完了', 'ok'); });
        return;
    }
    if (p.isMarker && isAdminPlacePin_(p)) {
        const n = String((document.getElementById('ppName') || {}).value || '').trim();
        if (!n) { customAlert('地点名を入力してください'); return; }
        const kindEl = document.querySelector('input[name="ppKind"]:checked');
        const kind = kindEl ? kindEl.value : (p.placeKind || 'use');
        const meta = (typeof window.placePinKindMeta_ === 'function') ? window.placePinKindMeta_(kind) : adminPlacePinMeta_({ placeKind: kind });
        const memo = String((document.getElementById('ppMemo') || {}).value || '').trim();
        const loc = String((document.getElementById('ppBase') || {}).value || '').trim();
        const pos = p.marker.getPosition();
        p.name = n;
        p.placeKind = meta.kind;
        p.placeMemo = memo;
        p.location = loc;
        p.color = meta.emoji;
        p.signFunction = window.PLACE_PIN_SIGN_FUNCTION || '地点';
        p.labelConfig = (typeof window.placePinLabelConfig_ === 'function')
            ? window.placePinLabelConfig_(n, map.getZoom(), meta)
            : { text: n, color: meta.ink || '#00695C', fontSize: '12px', fontWeight: 'bold', className: 'place-pin-label' };
        p.marker.setMap(null);
        p.marker = createPlacePinMarker(n, pos, p._adminIdRef || id, meta.kind, meta.emoji);
        infoWindow.close();
        showAdminSyncToast('✅ 地点を反映しました（同期中…）', 'ok');
        syncUpdatePolygon_(p).then(ok => { if (ok) showAdminSyncToast('☁️ サーバーへ保存完了', 'ok'); });
        return;
    }
    if (p.isMarker) {
        const n = document.getElementById('rnIn').value;
        const funcEl = document.getElementById('rnFunc');
        const f = funcEl ? funcEl.value : (p.signFunction || '機能なし');
        const locEl = document.getElementById('rnLoc');
        const loc = locEl ? locEl.value : (p.location || '');
        const asParent = !!(window.SignGroup && window.SignGroup.isParentSign(p));
        const cbEls = document.querySelectorAll('.admin_sign_child_cb');
        const selectedChildIds = asParent
            ? (cbEls.length > 0
                ? Array.from(document.querySelectorAll('.admin_sign_child_cb:checked')).map(el => String(el.value || '').trim()).filter(Boolean)
                : (window.SignGroup ? window.SignGroup.getChildren(id, loadedPolygons).map(c => String(c.id)) : []))
            : [];
        if (!n) return;
        // 大看板（親看板）にする場合は看板機能を無効（機能なし）にする（ただの目印のため）
        const finalFunc = asParent ? '機能なし' : f;
        p.name = n; p.signFunction = finalFunc; p.location = loc; p.labelConfig.text = n;
        p.linkedSigns = window.tempLinkedSigns ? window.tempLinkedSigns.join(',') : "";
        const changedIds = (typeof window.applyAdminSignGroupChildren_ === 'function')
            ? window.applyAdminSignGroupChildren_(id, selectedChildIds)
            : [];
        const savedPos = p.marker.getPosition();
        p.marker.setMap(null); p.marker = createSignboardMarker(n, savedPos, p.color, p._adminIdRef || id);
        try { p.marker.setOpacity(1.0); } catch (eOp) { }
        infoWindow.close();
        if (window.SignGroup) window.SignGroup.refreshMarkers();
        else { try { google.maps.event.trigger(map, 'zoom_changed'); } catch (eZ) { } }
        showAdminSyncToast('✅ 反映しました（同期中…）', 'ok');
        const syncIds = Array.from(new Set([String(id)].concat(changedIds || [])));
        Promise.all(syncIds.map(sid => {
            const sp = loadedPolygons[sid];
            return sp ? syncUpdatePolygon_(sp) : Promise.resolve(false);
        })).then(results => {
            if (results.some(Boolean)) showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
        });
    } else {
        const n = document.getElementById('edN').value, l = document.getElementById('edL').value, c = document.getElementById('edC').value, soil = (document.getElementById('edSoil') || {}).value || '', s = document.getElementById('edS').value, t = p.toukiId;
        const mapUrlEl = document.getElementById('edMapUrl');
        const dumpEl = document.getElementById('edDirectDump');
        if (!n) return; p.name = n; p.location = l; p.condition = c; p.soilType = soil; p.status = s; p.toukiId = t;
        if (mapUrlEl) p.googleMapsUrl = String(mapUrlEl.value || '').trim();
        if (dumpEl) p.directDumpAllowed = dumpEl.value !== '不可';
        const isU = (s === '未使用（返却）' || s === '未使用'), col = getAdminColor(s);
        p.polygon.setOptions({ fillColor: col, strokeColor: col, fillOpacity: isU ? 0.5 : 0.3 }); p.marker.setMap(null); p.marker = createLabelMarker(n, p.polygon.getPath().getArray(), col, p.area);
        updateAdminLegend();
        infoWindow.close();
        showAdminSyncToast('✅ 反映しました（同期中…）', 'ok');
        syncUpdatePolygon_(p).then(ok => { if (ok) showAdminSyncToast('☁️ サーバーへ保存完了', 'ok'); });
    }
}

window.onFuncChangeEdit = () => { const val = document.getElementById('rnFunc').value; document.getElementById('btnLinkSignEdit').style.display = val.includes('給油') ? 'block' : 'none'; };

window.toggleAdminSignGroupRoleUI_ = () => {
    const parentOn = !!(document.getElementById('rnAsParent') || {}).checked;
    const box = document.getElementById('rnChildrenBox');
    if (box) box.style.display = parentOn ? 'block' : 'none';
    const funcEl = document.getElementById('rnFunc');
    const funcBox = document.getElementById('rnFuncBox');
    const note = document.getElementById('rnFuncParentNote');
    if (funcEl) {
        if (parentOn) {
            if (!funcEl.dataset.prevFunc) funcEl.dataset.prevFunc = funcEl.value;
            funcEl.value = '機能なし';
            funcEl.disabled = true;
            if (funcBox) funcBox.style.opacity = '0.65';
            if (note) note.style.display = 'block';
            const hint = document.getElementById('rnFuncHint');
            if (hint) hint.textContent = '大看板（親看板）は目印のため看板機能は無効です';
            const linkBtn = document.getElementById('btnLinkSignEdit');
            if (linkBtn) linkBtn.style.display = 'none';
        } else {
            funcEl.disabled = false;
            if (funcBox) funcBox.style.opacity = '1.0';
            if (note) note.style.display = 'none';
            if (funcEl.dataset.prevFunc) {
                funcEl.value = funcEl.dataset.prevFunc;
                funcEl.dataset.prevFunc = '';
            }
            updateAdminSignFunctionHint_(funcEl);
        }
    }
};

/** 大看板の子一覧をローカルへ反映（変更されたID配列を返す） */
window.applyAdminSignGroupChildren_ = (parentId, selectedIds) => {
    const pid = String(parentId || '').trim();
    const selected = new Set((selectedIds || []).map(String));
    const changed = [];
    const parent = loadedPolygons[pid];
    if (parent && parent.isMarker) {
        let parentChanged = false;
        if (String(parent.parentSignId || '').trim()) {
            parent.parentSignId = '';
            parentChanged = true;
        }
        // 子看板から親看板にする場合、または大看板（親看板）として子看板を束ねる場合、看板機能は無効（機能なし）にする（ただの目印のため）
        if (selected.size > 0 && String(parent.signFunction || '機能なし') !== '機能なし') {
            parent.signFunction = '機能なし';
            parentChanged = true;
        }
        if (parentChanged) changed.push(pid);
    }
    Object.keys(loadedPolygons || {}).forEach((id) => {
        const p = loadedPolygons[id];
        if (!p || !p.isMarker) return;
        const sid = String(id);
        if (sid === pid) return;
        const prev = String(p.parentSignId || '').trim();
        if (selected.has(sid)) {
            if (prev !== pid) {
                p.parentSignId = pid;
                changed.push(sid);
            }
        } else if (prev === pid) {
            p.parentSignId = '';
            changed.push(sid);
        }
    });
    return changed;
};

// ========================================================
// 🪧 大看板・小看板 地図選択モード（Admin）
// ========================================================
window.isAdminSignGroupMapSelecting = false;
window.adminSignGroupTargetId = null;
window.tempSignGroupChildren = [];

window.startAdminSignGroupMapSelect = (targetId) => {
    const tid = String(targetId || '').trim();
    const p = loadedPolygons[tid];
    if (!p || !p.isMarker) return;
    if (typeof isAdminLocationPin_ === 'function' && isAdminLocationPin_(p)) {
        if (typeof customAlert === 'function') customAlert('位置ピンは大・小看板の対象外です');
        return;
    }
    if (typeof isAdminPlacePin_ === 'function' && isAdminPlacePin_(p)) {
        if (typeof customAlert === 'function') customAlert('地点は看板とは別の目印です。大・小看板には束ねられません。');
        return;
    }

    window.adminSignGroupTargetId = tid;
    window.isAdminSignGroupMapSelecting = true;
    if (infoWindow) infoWindow.close();

    // 初期選択：現在この親に属している小看板
    window.tempSignGroupChildren = [];
    if (window.SignGroup) {
        window.tempSignGroupChildren = window.SignGroup.getChildren(tid, loadedPolygons).map(c => String(c.id));
    }

    let ui = document.getElementById('adminSignGroupMapSelectUI');
    if (!ui) {
        ui = document.createElement('div');
        ui.id = 'adminSignGroupMapSelectUI';
        ui.style.cssText = 'display:none; position:fixed; top:20px; left:50%; transform:translateX(-50%); background:rgba(26,20,35,0.92); color:white; padding:16px 20px; border-radius:14px; z-index:9999; align-items:center; gap:10px; width:92%; max-width:440px; box-shadow:0 6px 24px rgba(0,0,0,0.45); flex-direction:column; box-sizing:border-box; backdrop-filter:blur(6px); border:1px solid rgba(186,104,200,0.5);';
        document.body.appendChild(ui);
    }

    const parentName = String(p.name || '大看板');
    ui.innerHTML = `
        <div style="width:100%; text-align:center;">
            <div style="font-weight:bold; font-size:15px; color:#E1BEE7; margin-bottom:4px; display:flex; align-items:center; justify-content:center; gap:6px;">
                <span>🪧</span>
                <span>大看板「${parentName.replace(/</g, '&lt;')}」に束ねる小看板を選択</span>
            </div>
            <div id="adminSignGroupMapSelectCount" style="font-size:12px; color:#FFE082; margin-bottom:10px;">
                地図上の看板をタップして選択 / 解除（${window.tempSignGroupChildren.length}件 選択中）
            </div>
        </div>
        <div style="display:flex; gap:10px; width:100%;">
            <button type="button" onclick="applyAdminSignGroupMapSelect()" style="flex:1; background:#4CAF50; color:white; border:none; padding:10px 14px; border-radius:8px; font-weight:bold; font-size:13px; cursor:pointer; box-shadow:0 2px 6px rgba(0,0,0,0.3);">✅ 決定して保存</button>
            <button type="button" onclick="cancelAdminSignGroupMapSelect()" style="flex:1; background:#616161; color:white; border:none; padding:10px 14px; border-radius:8px; font-weight:bold; font-size:13px; cursor:pointer;">キャンセル</button>
        </div>
    `;
    ui.style.display = 'flex';

    updateAdminSignGroupMapVisuals();
};

window.updateAdminSignGroupMapVisuals = () => {
    if (!window.isAdminSignGroupMapSelecting || !window.adminSignGroupTargetId) return;
    const parentId = String(window.adminSignGroupTargetId);
    const parentPoly = loadedPolygons[parentId];
    const selectedSet = new Set((window.tempSignGroupChildren || []).map(String));

    const countEl = document.getElementById('adminSignGroupMapSelectCount');
    if (countEl) {
        countEl.textContent = `地図上の看板をタップして選択 / 解除（${selectedSet.size}件 選択中）`;
    }

    const z = map.getZoom();
    for (const id in loadedPolygons) {
        const p = loadedPolygons[id];
        if (!p) continue;
        const sid = String(id);

        if (p.isMarker && p.marker) {
            const isLoc = typeof isAdminLocationPin_ === 'function' && isAdminLocationPin_(p);
            const isPlace = typeof isAdminPlacePin_ === 'function' && isAdminPlacePin_(p);
            if (isLoc || isPlace) {
                p.marker.setOpacity(0.3);
                p.marker.setVisible(true);
            } else if (sid === parentId) {
                p.marker.setOpacity(1.0);
                p.marker.setVisible(true);
                try { p.marker.setZIndex(1500); } catch (e) { }
            } else {
                p.marker.setVisible(true);
                if (selectedSet.has(sid)) {
                    p.marker.setOpacity(1.0);
                    try { p.marker.setZIndex(1400); } catch (e) { }
                } else {
                    p.marker.setOpacity(0.7);
                    try { p.marker.setZIndex(1000); } catch (e) { }
                }
            }
        } else if (p.polygon) {
            p.polygon.setOptions({ fillOpacity: 0.1, strokeOpacity: 0.25 });
        }
    }

    if (window.SignGroup && parentPoly) {
        const selectedChildren = Array.from(selectedSet).map(cid => loadedPolygons[cid]).filter(Boolean);
        window.SignGroup.drawConnectorLines(map, parentPoly, selectedChildren);
    }
};

window.handleAdminSignGroupMarkerClick_ = async (id) => {
    if (!window.isAdminSignGroupMapSelecting || !window.adminSignGroupTargetId) return;
    const sid = String(id || '').trim();
    const parentId = String(window.adminSignGroupTargetId);
    const p = loadedPolygons[sid];
    if (!p || !p.isMarker) return;

    if (sid === parentId) {
        if (typeof customAlert === 'function') {
            customAlert('これは現在選択中の「大看板」です。\n束ねたい周りの看板をタップして選んでください。');
        }
        return;
    }

    if (typeof isAdminLocationPin_ === 'function' && isAdminLocationPin_(p)) {
        if (typeof customAlert === 'function') customAlert('位置ピンは大・小看板の対象外です。');
        return;
    }
    if (typeof isAdminPlacePin_ === 'function' && isAdminPlacePin_(p)) {
        if (typeof customAlert === 'function') customAlert('地点は看板とは別の目印なので、大・小看板には選べません。');
        return;
    }

    if (window.SignGroup && window.SignGroup.isParentSign(p) && !window.tempSignGroupChildren.includes(sid)) {
        const ch = window.SignGroup.getChildren(sid, loadedPolygons);
        if (ch.length > 0) {
            const ok = await customConfirm(`「${p.name}」は現在別の大看板です。\nこの大看板の小看板にすると、元の子看板(${ch.length}件)は束ねから外れます。よろしいですか？`);
            if (!ok) return;
        }
    }

    const idx = window.tempSignGroupChildren.indexOf(sid);
    if (idx >= 0) {
        window.tempSignGroupChildren.splice(idx, 1);
    } else {
        window.tempSignGroupChildren.push(sid);
    }

    updateAdminSignGroupMapVisuals();
};

window.applyAdminSignGroupMapSelect = async () => {
    if (!window.isAdminSignGroupMapSelecting || !window.adminSignGroupTargetId) return;
    const targetId = String(window.adminSignGroupTargetId);
    const selectedIds = (window.tempSignGroupChildren || []).slice();

    window.isAdminSignGroupMapSelecting = false;
    window.adminSignGroupTargetId = null;
    window.tempSignGroupChildren = [];

    const ui = document.getElementById('adminSignGroupMapSelectUI');
    if (ui) ui.style.display = 'none';

    if (window.SignGroup) {
        window.SignGroup.clearConnectorLines();
    }

    const changedIds = (typeof window.applyAdminSignGroupChildren_ === 'function')
        ? window.applyAdminSignGroupChildren_(targetId, selectedIds)
        : [];

    const allAffectedIds = Array.from(new Set([targetId].concat(changedIds)));
    allAffectedIds.forEach(sid => {
        const sp = loadedPolygons[sid];
        if (sp && sp.isMarker && sp.marker) {
            const pos = sp.marker.getPosition();
            sp.marker.setMap(null);
            sp.marker = createSignboardMarker(sp.name, pos, sp.color, sp._adminIdRef || sid);
        }
    });

    restoreAdminMapVisuals_();

    persistAdminInitCache_();
    showAdminSyncToast(`✅ 大看板に${selectedIds.length}件の小看板を束ねました（同期中…）`, 'ok');

    Promise.all(allAffectedIds.map(sid => {
        const sp = loadedPolygons[sid];
        return sp ? syncUpdatePolygon_(sp) : Promise.resolve(false);
    })).then(results => {
        if (results.some(Boolean)) showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
    });
};

window.cancelAdminSignGroupMapSelect = () => {
    window.isAdminSignGroupMapSelecting = false;
    window.adminSignGroupTargetId = null;
    window.tempSignGroupChildren = [];

    const ui = document.getElementById('adminSignGroupMapSelectUI');
    if (ui) ui.style.display = 'none';

    if (window.SignGroup) {
        window.SignGroup.clearConnectorLines();
    }

    restoreAdminMapVisuals_();
};

function restoreAdminMapVisuals_() {
    const z = map.getZoom();
    for (const id in loadedPolygons) {
        const p = loadedPolygons[id];
        if (!p) continue;
        if (p.isMarker && p.marker) {
            p.marker.setOpacity(1.0);
            if (typeof isAdminLocationPin_ === 'function' && isAdminLocationPin_(p)) {
                if (typeof window.refreshLocationPinMarker_ === 'function') {
                    window.refreshLocationPinMarker_(p.marker, p.name, z);
                } else {
                    p.marker.setVisible(true);
                    if (p.labelConfig) p.marker.setLabel(p.labelConfig);
                }
            } else {
                const isChild = !!(window.SignGroup && window.SignGroup.isChildSign(p));
                const expId = window.SignGroup ? window.SignGroup.getExpandedParentId() : null;
                const parentId = window.SignGroup ? window.SignGroup.getParentId(p) : '';
                if (isChild && (!expId || expId !== parentId)) {
                    p.marker.setVisible(false);
                } else {
                    p.marker.setVisible(z >= 15);
                }
                if (p.labelConfig) {
                    p.marker.setLabel(null);
                    if (z >= 17) p.marker.setLabel(p.labelConfig);
                }
            }
        } else if (p.polygon) {
            const isU = (p.status === '未使用（返却）' || p.status === '未使用');
            p.polygon.setOptions({ fillOpacity: isU ? 0.5 : 0.3, strokeOpacity: 1 });
        }
    }
    if (window.SignGroup) {
        window.SignGroup.refreshMarkers(loadedPolygons);
    }
}

window.removeAdminSignFromGroup_ = async (id) => {
    const sid = String(id || '').trim();
    const p = loadedPolygons[sid];
    if (!p || !p.isMarker) return;
    const prevParentId = String(p.parentSignId || '').trim();
    if (!prevParentId) return;

    if (infoWindow) infoWindow.close();
    p.parentSignId = '';

    const pos = p.marker.getPosition();
    p.marker.setMap(null);
    p.marker = createSignboardMarker(p.name, pos, p.color, p._adminIdRef || sid);

    if (prevParentId && loadedPolygons[prevParentId]) {
        const pp = loadedPolygons[prevParentId];
        if (pp.marker) {
            const ppos = pp.marker.getPosition();
            pp.marker.setMap(null);
            pp.marker = createSignboardMarker(pp.name, ppos, pp.color, pp._adminIdRef || prevParentId);
        }
    }

    if (window.SignGroup) {
        window.SignGroup.collapse(map, loadedPolygons, () => {
            google.maps.event.trigger(map, 'zoom_changed');
        });
    }

    persistAdminInitCache_();
    showAdminSyncToast('✅ 大看板への束ねを解除しました（同期中…）', 'ok');

    const syncIds = [sid];
    if (prevParentId) syncIds.push(prevParentId);
    Promise.all(syncIds.map(s => {
        const sp = loadedPolygons[s];
        return sp ? syncUpdatePolygon_(sp) : Promise.resolve(false);
    })).then(results => {
        if (results.some(Boolean)) showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
    });
};

function openCol(id) {
    const p = loadedPolygons[id]; let h;
    const wide = 'min(780px, calc(100vw - 64px))';
    if (p.isMarker) {
        h = `<div style="max-height:360px;overflow-y:auto;width:${wide};box-sizing:border-box;">${renderAdminSignIconPickerHtml_({ onPick: 'applyCol', arg0: id, activeIcon: p.color })}</div>`;
        infoWindow.setOptions({ maxWidth: 860 });
    } else {
        const cl = ['#FF0000', '#FF6600', '#FFFF00', '#00FF00', '#556B2F', '#00CCFF', '#0033FF', '#9900FF', '#d32f2f'];
        h = `<div style="display:flex;flex-wrap:wrap;gap:5px;justify-content:center;">${cl.map(c => `<button style="background:${c};width:35px;height:35px;border-radius:4px;border:1px solid #ccc;" onclick="applyCol('${id}','${c}')"></button>`).join('')}</div>`;
        infoWindow.setOptions({ maxWidth: 320 });
    }
    const boxW = p.isMarker ? wide : '240px';
    infoWindow.setContent(`<div style="text-align:center;width:${boxW};box-sizing:border-box;color:#000;"><b>${p.isMarker ? 'アイコン' : '色'}変更</b><br><br>${h}</div>`);
    const pos = p.marker && p.marker.getPosition ? p.marker.getPosition() : null;
    if (pos) {
        infoWindow.close();
        infoWindow.setPosition(pos);
        infoWindow.open(map);
    }
}

function applyCol(id, v) {
    const p = loadedPolygons[id];
    if (p && p.isMarker && (isAdminLocationPin_(p) || isAdminPlacePin_(p))) return;
    p.color = v;
    if (p.isMarker) {
        if (p.marker) p.marker.setMap(null);
        p.marker = createSignboardMarker(p.name, p.marker.getPosition(), v, p._adminIdRef || id);
    }
    else { if (p.status !== '未使用（返却）' && p.status !== '未使用') p.polygon.setOptions({ fillColor: v, strokeColor: v }); }
    infoWindow.close();
    showAdminSyncToast('✅ 反映しました（同期中…）', 'ok');
    syncUpdatePolygon_(p, { color: v, signFunction: p.signFunction }).then(ok => { if (ok) showAdminSyncToast('☁️ サーバーへ保存完了', 'ok'); });
}

function actionEditShape(id) {
    infoWindow.close();
    editingId = id;
    loadedPolygons[id].polygon ? loadedPolygons[id].polygon.setEditable(true) : loadedPolygons[id].marker.setDraggable(true);

    if (loadedPolygons[id].polygon) {
        originalCoordsForEdit = loadedPolygons[id].polygon.getPath().getArray().map(p => ({ lat: p.lat(), lng: p.lng() }));
        if (document.getElementById('editLoadFudeBtn')) document.getElementById('editLoadFudeBtn').style.display = 'inline-block';
        // 範囲変更を開いた時点で県判定＋JSON先読み（「筆ポリから」押下を速くする）
        if (typeof window.preloadFudeData === 'function') {
            window.preloadFudeData();
        }
    } else {
        originalCoordsForEdit = [loadedPolygons[id].marker.getPosition()];
        if (document.getElementById('editLoadFudeBtn')) document.getElementById('editLoadFudeBtn').style.display = 'none';
    }

    document.getElementById('editShapePanel').style.display = 'block';
    if (typeof window.enterShapeEditFocusMode_ === 'function') {
        window.enterShapeEditFocusMode_(id);
    }
    map.setZoom(map.getZoom());
}
async function actionDelete(id) {
    if ((localStorage.getItem('passionMapUserRole') || '作業員') !== '管理者') {
        customAlert('管理者権限がないため、圃場の削除はできません。');
        return;
    }

    const p = loadedPolygons[id];
    if (!p) return;

    const label = isAdminLocationPin_(p) ? '拠点' : (isAdminPlacePin_(p) ? '地点' : (p.isMarker ? '看板' : '圃場'));
    const name = String(p.name || '').trim() || label;
    if (await customConfirm(`「${name}」を削除しますか？\n(復元できません)`)) {
        await doDeletePolygons([id]);
    }
}

async function doDeletePolygons(ids) {
    infoWindow.close();
    document.getElementById('modal').style.display = 'none';
    const releasedChildIds = [];
    ids.forEach(id => {
        if (!loadedPolygons[id]) return;
        if (loadedPolygons[id].polygon) loadedPolygons[id].polygon.setMap(null);
        if (loadedPolygons[id].marker) loadedPolygons[id].marker.setMap(null);
        delete loadedPolygons[id];
        for (const cid in loadedPolygons) {
            if (loadedPolygons[cid] && String(loadedPolygons[cid].parentSignId || '').trim() === String(id)) {
                loadedPolygons[cid].parentSignId = '';
                releasedChildIds.push(cid);
            }
        }
    });
    releasedChildIds.forEach(cid => {
        const cp = loadedPolygons[cid];
        if (!cp || !cp.isMarker || !cp.marker) return;
        const pos = cp.marker.getPosition();
        cp.marker.setMap(null);
        cp.marker = createSignboardMarker(cp.name, pos, cp.color, cp._adminIdRef || cid);
    });
    if (window.SignGroup) {
        const expPid = window.SignGroup.getExpandedParentId();
        if (expPid && !loadedPolygons[expPid]) {
            window.SignGroup.collapse(map, loadedPolygons);
        } else {
            window.SignGroup.refreshMarkers(loadedPolygons);
        }
    }
    persistAdminInitCache_();
    showAdminSyncToast('✅ 削除しました（同期中…）', 'ok');
    const realIds = ids.filter(id => !isAdminTempId_(id));
    if (typeof window.rememberDeletedPolygonIds_ === 'function') window.rememberDeletedPolygonIds_(realIds);
    if (!realIds.length) return;
    const payload = realIds.length === 1
        ? { id: realIds[0], userName: currentUser }
        : { ids: realIds, userName: currentUser };
    const op = realIds.length === 1 ? 'deletePolygon' : 'deletePolygonBatch';
    syncAdminCall_(op, payload, { key: op + ':' + realIds.join(','), op, payload }).then(() => {
        showAdminSyncToast('☁️ サーバーへ削除完了', 'ok');
    }).catch(() => { });
}
function cancelMerge() { isMergeMode = false; mergeBaseId = null; document.getElementById('mergeModePanel').style.display = 'none'; }
function startMerge(id) { isMergeMode = true; mergeBaseId = id; infoWindow.close(); document.getElementById('mergeModePanel').style.display = 'block'; customAlert("統合する別の圃場をクリックしてください。"); }
async function execMerge(bId, tId) { if (bId === tId) return; if (!await customConfirm("マスタと履歴を統合しますか？")) { cancelMerge(); return; } const bP = loadedPolygons[bId], tP = loadedPolygons[tId]; if (tP.toukiId) bP.toukiId = bP.toukiId ? [...new Set((bP.toukiId + "," + tP.toukiId).split(","))].join(",") : tP.toukiId; tP.polygon.setMap(null); tP.marker.setMap(null); delete loadedPolygons[tId]; cancelMerge(); persistAdminInitCache_(); showAdminSyncToast('✅ 統合しました（同期中…）', 'ok'); const payload = { baseId: bId, targetId: tId, userName: currentUser }; syncAdminCall_('mergeFields', payload, { key: 'mergeFields:' + bId + ':' + tId, op: 'mergeFields', payload }).then(() => showAdminSyncToast('☁️ サーバーへ保存完了', 'ok')).catch(() => { }); }

function isAdminLocationPin_(p) {
    if (!p) return false;
    if (typeof window.isLocationPinSign_ === 'function') return window.isLocationPinSign_(p.signFunction);
    return String(p.signFunction || '').trim() === '拠点';
}

function isAdminPlacePin_(p) {
    if (!p) return false;
    if (typeof window.isPlacePinSign_ === 'function') return window.isPlacePinSign_(p.signFunction);
    return String(p.signFunction || '').trim() === '地点';
}

function adminPlacePinMeta_(p) {
    const kind = p && (p.placeKind || p.color || '');
    if (typeof window.placePinKindMeta_ === 'function') return window.placePinKindMeta_(kind);
    return { kind: 'use', label: '利用場所', emoji: '📌', fill: '#00897B', ink: '#00695C' };
}

function refreshAdminPlacePin_(p) {
    if (!p || !p.marker || !isAdminPlacePin_(p)) return;
    const z = map ? map.getZoom() : 15;
    if (typeof window.refreshPlacePinMarker_ === 'function') {
        window.refreshPlacePinMarker_(p.marker, p.name, z, p.signFunction, p.color, p.placeKind);
    } else {
        try { p.marker.setVisible(true); } catch (e) { }
    }
}

function findLocationPinIdByName_(name) {
    const n = String(name || '').trim();
    if (!n) return '';
    for (const id in loadedPolygons) {
        const p = loadedPolygons[id];
        if (p && isAdminLocationPin_(p) && String(p.name || '').trim() === n) return id;
    }
    return '';
}

function bindAdminMarkerClick_(marker, getId) {
    google.maps.event.addListener(marker, 'click', (e) => {
        const id = getId();
        if (customDrawingMode) { google.maps.event.trigger(map, 'click', e); return; }
        if (window.isAdminSignGroupMapSelecting) {
            if (typeof window.handleAdminSignGroupMarkerClick_ === 'function') {
                window.handleAdminSignGroupMarkerClick_(id);
            }
            return;
        }
        if (isBatchDeleteMode) {
            let idx = selectedForDelete.indexOf(id);
            if (idx === -1) {
                selectedForDelete.push(id);
                marker.setOptions({ opacity: 0.5 });
            } else {
                selectedForDelete.splice(idx, 1);
                marker.setOptions({ opacity: 1.0 });
            }
            document.getElementById('batchDeleteCount').innerText = selectedForDelete.length;
            return;
        }
        if (window.isAdminMapSelecting) {
            if (isAdminPlacePin_(loadedPolygons[id])) return;
            if (window.tempLinkedSigns.includes(id)) { window.tempLinkedSigns = window.tempLinkedSigns.filter(x => x !== id); } else { window.tempLinkedSigns.push(id); }
            updateAdminMapVisuals(); return;
        }
        if (editingId) return;

        // 🪧 大看板・小看板の展開 & 2段階タップ制御
        const sid = String(id);
        const p = (typeof loadedPolygons !== 'undefined') ? loadedPolygons[sid] : null;
        if (window.SignGroup && p && p.isMarker && !isAdminLocationPin_(p) && !isAdminPlacePin_(p)) {
            const isParent = window.SignGroup.isParentSign(p);
            const isChild = window.SignGroup.isChildSign(p);
            const expId = window.SignGroup.getExpandedParentId();

            if (isParent) {
                if (expId !== sid) {
                    // 1回目のタップ：小看板を展開する
                    window.SignGroup.expand(sid, map, loadedPolygons, () => {
                        google.maps.event.trigger(map, 'zoom_changed');
                    });
                    if (infoWindow) infoWindow.close();
                    return;
                } else {
                    // 2回目のタップ：大看板のメニューを開く
                    openM(id);
                    return;
                }
            } else if (isChild) {
                // 展開された小看板をタップ：小看板のメニューを開く
                openM(id);
                return;
            } else {
                // 単独の看板：展開中の大看板があれば閉じる
                if (expId) {
                    window.SignGroup.collapse(map, loadedPolygons, () => {
                        google.maps.event.trigger(map, 'zoom_changed');
                    });
                }
            }
        }

        openM(id);
    });
}

function createSignboardMarker(name, pos, icon, idOrRef) {
    if ((String(name || '').indexOf('排水口') >= 0 || String(name || '').indexOf('水落口') >= 0) && (!icon || icon === '🕳️')) icon = '🚩';
    const getId = () => (idOrRef && typeof idOrRef === 'object' && 'id' in idOrRef) ? idOrRef.id : idOrRef;
    const zoom = map.getZoom(), config = { text: name, color: '#333', fontSize: '12px', fontWeight: 'bold', className: 'signboard-label' };
    const polyObj = (typeof loadedPolygons !== 'undefined' && loadedPolygons[getId()]) ? loadedPolygons[getId()] : { name: name, color: icon, id: getId() };
    const iconOpt = (window.SignGroup && typeof window.SignGroup.buildSignMarkerIcon === 'function')
        ? window.SignGroup.buildSignMarkerIcon(polyObj)
        : { url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26"><text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" font-size="20">${icon || '🪧'}</text></svg>`), scaledSize: new google.maps.Size(26, 26), labelOrigin: new google.maps.Point(13, 30) };
    const marker = new google.maps.Marker({ position: pos, map: map, visible: zoom >= 15, label: zoom >= 17 ? config : null, icon: iconOpt });
    bindAdminMarkerClick_(marker, getId);
    return marker;
}

function createLocationPinMarker(name, pos, idOrRef) {
    const getId = () => (idOrRef && typeof idOrRef === 'object' && 'id' in idOrRef) ? idOrRef.id : idOrRef;
    const zoom = map ? map.getZoom() : 15;
    const label = (typeof window.locationPinLabelConfig_ === 'function')
        ? window.locationPinLabelConfig_(name, zoom)
        : { text: name, color: '#3E2723', fontSize: '13px', fontWeight: 'bold', className: 'location-pin-label' };
    const icon = (typeof window.locationPinMarkerIcon_ === 'function')
        ? window.locationPinMarkerIcon_(zoom)
        : { path: google.maps.SymbolPath.CIRCLE, scale: 12, fillColor: '#FFEB3B', fillOpacity: 1, strokeColor: '#F57F17', strokeWeight: 3 };
    const marker = new google.maps.Marker({ position: pos, map: map, visible: true, zIndex: 1200, label: label, icon: icon });
    if (typeof window.attachLocationPinGlow_ === 'function') window.attachLocationPinGlow_(marker);
    if (typeof window.syncLocationPinGlowScale_ === 'function') window.syncLocationPinGlowScale_(map);
    bindAdminMarkerClick_(marker, getId);
    return marker;
}

function createPlacePinMarker(name, pos, idOrRef, placeKind, color) {
    const getId = () => (idOrRef && typeof idOrRef === 'object' && 'id' in idOrRef) ? idOrRef.id : idOrRef;
    const zoom = map ? map.getZoom() : 15;
    const meta = (typeof window.placePinKindMeta_ === 'function') ? window.placePinKindMeta_(placeKind || color) : { kind: 'use', label: '利用場所' };
    const label = (typeof window.placePinLabelConfig_ === 'function')
        ? window.placePinLabelConfig_(name, zoom, meta)
        : { text: name, color: '#00695C', fontSize: '12px', fontWeight: 'bold', className: 'place-pin-label place-pin-use' };
    const icon = (typeof window.placePinMarkerIcon_ === 'function')
        ? window.placePinMarkerIcon_(zoom, '地点', color, placeKind || meta.kind)
        : { path: google.maps.SymbolPath.BACKWARD_CLOSED_ARROW, scale: 7, fillColor: '#00897B', fillOpacity: 1, strokeColor: '#ffffff', strokeWeight: 2 };
    const marker = new google.maps.Marker({ position: pos, map: map, visible: true, zIndex: 1100, label: label, icon: icon });
    bindAdminMarkerClick_(marker, getId);
    return marker;
}

function createPolygonObject(p) {
    if (!p || !p.coords) return;
    if (typeof p.coords === 'string') {
        try {
            p.coords = JSON.parse(p.coords);
        } catch (e) {
            console.error('coords parse error:', e, p);
            return;
        }
    }
    if (!Array.isArray(p.coords) || p.coords.length === 0) return;
    p.isMarker = p.coords.length === 1;
    const idRef = p._adminIdRef || { id: p.id };
    idRef.id = p.id;
    p._adminIdRef = idRef;

    if (p.isMarker) {
        let lat = typeof p.coords[0].lat === 'function' ? p.coords[0].lat() : parseFloat(p.coords[0].lat);
        let lng = typeof p.coords[0].lng === 'function' ? p.coords[0].lng() : parseFloat(p.coords[0].lng);
        const locPin = isAdminLocationPin_(p);
        const placePin = !locPin && isAdminPlacePin_(p);
        const m = locPin
            ? createLocationPinMarker(p.name, new google.maps.LatLng(lat, lng), idRef)
            : (placePin
                ? createPlacePinMarker(p.name, new google.maps.LatLng(lat, lng), idRef, p.placeKind, p.color)
                : createSignboardMarker(p.name, new google.maps.LatLng(lat, lng), p.color, idRef));
        const placeMeta = placePin ? adminPlacePinMeta_(p) : null;
        const labelConfig = locPin
            ? ((typeof window.locationPinLabelConfig_ === 'function') ? window.locationPinLabelConfig_(p.name, map.getZoom()) : { text: p.name, color: '#3E2723', fontSize: '13px', fontWeight: 'bold', className: 'location-pin-label' })
            : (placePin
                ? ((typeof window.placePinLabelConfig_ === 'function') ? window.placePinLabelConfig_(p.name, map.getZoom(), placeMeta) : { text: p.name, color: '#00695C', fontSize: '12px', fontWeight: 'bold', className: 'place-pin-label' })
                : { text: p.name, color: '#333', fontSize: '12px', fontWeight: 'bold', className: 'signboard-label' });
        loadedPolygons[p.id] = { ...p, marker: m, labelConfig: labelConfig, signFunction: p.signFunction, linkedSigns: p.linkedSigns || "", parentSignId: p.parentSignId || "", _adminIdRef: idRef };
    } else {
        const isU = (p.status === '未使用（返却）' || p.status === '未使用'), dC = getAdminColor(p.status);
        const poly = new google.maps.Polygon({ paths: p.coords, map, fillColor: dC, fillOpacity: isU ? 0.5 : 0.3, strokeColor: dC, strokeOpacity: 1, strokeWeight: 3 });
        const m = createLabelMarker(p.name, p.coords, dC, p.area);

        google.maps.event.addListener(poly, 'click', (e) => {
            const id = idRef.id;
            if (customDrawingMode) { google.maps.event.trigger(map, 'click', e); return; }
            if (isBatchDeleteMode) {
                let idx = selectedForDelete.indexOf(id);
                if (idx === -1) {
                    selectedForDelete.push(id);
                    poly.setOptions({ strokeColor: '#000000', strokeWeight: 6 });
                } else {
                    selectedForDelete.splice(idx, 1);
                    poly.setOptions({ strokeColor: dC, strokeWeight: 3 });
                }
                document.getElementById('batchDeleteCount').innerText = selectedForDelete.length;
                return;
            }
            if (editingId) return;
            if (window.isAdminSignGroupMapSelecting) return;
            if (isMergeMode) { execMerge(mergeBaseId, id); return; }
            openM(id);
        });
        loadedPolygons[p.id] = { ...p, polygon: poly, marker: m, _adminIdRef: idRef };
    }
    window.loadedPolygons = loadedPolygons;
    if (typeof window.applyMapLayerFilter_ === 'function') window.applyMapLayerFilter_();
    if (window._openedFromWorkerMapSelect && window.parent && window.parent !== window && String(p.id || '').indexOf('tmp_') === 0) {
        try {
            const plainCoords = (p.coords || []).map(pt => ({
                lat: typeof pt.lat === 'function' ? pt.lat() : parseFloat(pt.lat),
                lng: typeof pt.lng === 'function' ? pt.lng() : parseFloat(pt.lng)
            }));
            window.parent.postMessage({
                type: 'workerMapSelectPolygonSaved',
                item: {
                    id: String(p.id),
                    name: p.name || '',
                    coords: plainCoords,
                    color: p.color || (p.isMarker ? '🚩' : '#FF9800'),
                    location: p.location || '',
                    condition: p.condition || '',
                    soilType: p.soilType || '',
                    area: p.area || 0,
                    status: p.status || '稼働中',
                    signFunction: p.signFunction || '',
                    parentSignId: p.parentSignId || '',
                    placeKind: p.placeKind || '',
                    placeMemo: p.placeMemo || '',
                    isMarker: !!p.isMarker
                }
            }, '*');
        } catch (e) { }
    }
}
function createLabelMarker(n, c, col, a) {
    const b = new google.maps.LatLngBounds();
    if (Array.isArray(c)) {
        c.forEach(pt => {
            if (pt) {
                let lat = typeof pt.lat === 'function' ? pt.lat() : parseFloat(pt.lat);
                let lng = typeof pt.lng === 'function' ? pt.lng() : parseFloat(pt.lng);
                if (!isNaN(lat) && !isNaN(lng)) {
                    b.extend(new google.maps.LatLng(lat, lng));
                }
            }
        });
    }
    return new google.maps.Marker({
        position: b.getCenter(),
        map,
        visible: map ? map.getZoom() >= 16 : true,
        clickable: false,
        label: {
            text: (typeof window.formatMapFieldLabelWithArea_ === 'function')
                ? window.formatMapFieldLabelWithArea_(n, a, c)
                : `${n} / ${a}a`,
            color: 'white', fontSize: '13px', fontWeight: 'bold', className: 'polygon-label'
        },
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 }
    });
}

window.calcRidges = (coords, dir, widthCm) => {
    if (!dir || !widthCm || widthCm <= 0 || !coords || coords.length < 3) return "--";
    let center = { lat: 0, lng: 0 };
    coords.forEach(pt => { center.lat += pt.lat; center.lng += pt.lng; });
    center.lat /= coords.length; center.lng /= coords.length;
    const cosLat = Math.cos(center.lat * Math.PI / 180);
    const LAT_TO_METER = 111320;

    let maxLenNS = 0, angleNS = 0, maxLenEW = 0, angleEW = 0;
    for (let i = 0; i < coords.length; i++) {
        let p1 = coords[i], p2 = coords[(i + 1) % coords.length];
        let dx = (p2.lng - p1.lng) * cosLat * LAT_TO_METER;
        let dy = (p2.lat - p1.lat) * LAT_TO_METER;
        let len = Math.sqrt(dx * dx + dy * dy);
        if (len > 0) {
            let angle = Math.atan2(dy, dx);
            let deg = Math.abs(angle * 180 / Math.PI);
            if (deg > 90) deg = 180 - deg;
            if (deg >= 45) { if (len > maxLenNS) { maxLenNS = len; angleNS = angle; } }
            else { if (len > maxLenEW) { maxLenEW = len; angleEW = angle; } }
        }
    }
    if (maxLenNS === 0) angleNS = Math.PI / 2;
    if (maxLenEW === 0) angleEW = 0;

    let rotAngle = (dir.includes('南北')) ? -angleNS : -angleEW;
    let minRy = Infinity, maxRy = -Infinity;
    coords.forEach(pt => {
        let dx = (pt.lng - center.lng) * cosLat * LAT_TO_METER;
        let dy = (pt.lat - center.lat) * LAT_TO_METER;
        let ry = dx * Math.sin(rotAngle) + dy * Math.cos(rotAngle);
        if (ry < minRy) minRy = ry;
        if (ry > maxRy) maxRy = ry;
    });

    let trueWidthM = maxRy - minRy;
    return Math.floor((trueWidthM * 0.95) / (widthCm / 100));
};

function initMap() {
    if (map) {
        if (typeof resolveMapInit === 'function') resolveMapInit();
        return; // 二重初期化防止
    }
    const mapEl = document.getElementById('map');
    if (!mapEl) {
        // 地図なしで resolve すると圃場描画が永久にスキップされるため、再試行のみ行う
        console.warn('地図コンテナ #map が見つかりません。再試行します');
        setTimeout(() => { try { initMap(); } catch (e) { console.warn(e); } }, 120);
        return;
    }
    if (typeof google === 'undefined' || !google.maps || typeof google.maps.Map !== 'function') {
        console.warn('Google Maps API が未ロードです。再試行します');
        setTimeout(() => { try { initMap(); } catch (e) { console.warn(e); } }, 120);
        return;
    }
    let centerPos = { lat: 33.91, lng: 134.66 };
    let zoomLevel = 15;
    const deepLinkForInit = pendingMapDeepLink || parseMapDeepLinkFromSearch(window.location.search);
    if (deepLinkForInit && deepLinkForInit.lat != null && deepLinkForInit.lng != null) {
        centerPos = { lat: deepLinkForInit.lat, lng: deepLinkForInit.lng };
        zoomLevel = deepLinkForInit.zoom || 18;
    } else {
        const shared = (typeof window.readSharedMapView_ === 'function')
            ? window.readSharedMapView_({ lat: 33.91, lng: 134.66, zoom: 15 })
            : null;
        if (shared && shared.lat != null && shared.lng != null) {
            centerPos = { lat: shared.lat, lng: shared.lng };
            zoomLevel = shared.zoom || 15;
        } else {
            let savedLat = localStorage.getItem('pMapAdminLastLat');
            let savedLng = localStorage.getItem('pMapAdminLastLng');
            let savedZoom = localStorage.getItem('pMapAdminLastZoom');
            let parsedLat = parseFloat(savedLat), parsedLng = parseFloat(savedLng);
            if (!isNaN(parsedLat) && !isNaN(parsedLng)) centerPos = { lat: parsedLat, lng: parsedLng };
            if (savedZoom) zoomLevel = parseInt(savedZoom);
        }
    }

    class StretchedMapType {
        constructor() {
            this.tileSize = new google.maps.Size(256, 256);
            this.maxZoom = 45;
            this.name = 'ハイブリッド';
            this.alt = 'ハイブリッド';
            this.maxNativeZoom = 21; // Googleの最大ネイティブズーム

            // Get standard projection to prevent Google Maps from rejecting the custom map type
            let baseType = null;
            try {
                baseType = (map && map.mapTypes)
                    ? (map.mapTypes.get('roadmap') || map.mapTypes.get('hybrid'))
                    : null;
            } catch (e) { baseType = null; }
            if (baseType && baseType.projection) {
                this.projection = baseType.projection;
            } else {
                // Fallback manual Mercator projection just in case
                this.projection = {
                    fromLatLngToPoint: function (latLng, opt_point) {
                        let point = opt_point || new google.maps.Point(0, 0);
                        let origin = new google.maps.Point(128, 128);
                        point.x = origin.x + latLng.lng() * (256 / 360);
                        let siny = Math.min(Math.max(Math.sin((latLng.lat() * Math.PI) / 180), -0.9999), 0.9999);
                        point.y = origin.y + 0.5 * Math.log((1 + siny) / (1 - siny)) * -(256 / (2 * Math.PI));
                        return point;
                    },
                    fromPointToLatLng: function (point) {
                        let origin = new google.maps.Point(128, 128);
                        let lng = (point.x - origin.x) / (256 / 360);
                        let latRadians = (point.y - origin.y) / -(256 / (2 * Math.PI));
                        let lat = (2 * Math.atan(Math.exp(latRadians)) - Math.PI / 2) * 180 / Math.PI;
                        return new google.maps.LatLng(lat, lng);
                    }
                };
            }
        }
        getTile(coord, zoom, ownerDocument) {
            let div = ownerDocument.createElement('div');
            div.style.width = '256px';
            div.style.height = '256px';
            div.style.overflow = 'hidden';
            div.style.position = 'relative';

            let z = zoom;
            let x = coord.x;
            let y = coord.y;
            let scale = 1;

            if (z > this.maxNativeZoom) {
                let zDiff = z - this.maxNativeZoom;
                scale = Math.pow(2, zDiff);
                z = this.maxNativeZoom;
                x = Math.floor(x / scale);
                y = Math.floor(y / scale);
            }

            let img = ownerDocument.createElement('img');
            img.src = `https://mt1.google.com/vt/lyrs=y&x=${x}&y=${y}&z=${z}`;
            img.style.position = 'absolute';

            if (scale > 1) {
                img.style.width = (256 * scale) + 'px';
                img.style.height = (256 * scale) + 'px';
                // JSの % は負になり得るので正の余りに揃える
                let modX = ((coord.x % scale) + scale) % scale;
                let modY = ((coord.y % scale) + scale) % scale;
                let offsetX = modX * 256;
                let offsetY = modY * 256;
                img.style.left = `-${offsetX}px`;
                img.style.top = `-${offsetY}px`;
                img.style.imageRendering = 'pixelated';
            } else {
                img.style.width = '256px';
                img.style.height = '256px';
                img.style.left = '0px';
                img.style.top = '0px';
            }

            div.appendChild(img);
            return div;
        }
        releaseTile(tile) { }
    }

    // Dummy map options to register MapType before instantiation? No, we can just instantiate Map directly if we use mapTypes.set inside a registry. But MapTypeRegistry is on the map instance!
    // Wait, mapTypes is a property of the map instance! So we MUST create the map first.
    map = new google.maps.Map(mapEl, {
        center: centerPos,
        zoom: zoomLevel,
        maxZoom: 45,
        mapTypeId: 'hybrid',
        gestureHandling: 'greedy',
        mapTypeControl: false,
        fullscreenControl: false,
        streetViewControl: true,
        rotateControl: false,
        cameraControl: true,
        zoomControl: false,
        styles: [{ featureType: "poi", elementType: "labels", stylers: [{ visibility: "off" }] }]
    });

    try {
        if (typeof window.setupStretchedZoom === 'function') {
            window.setupStretchedZoom(map, { maxZoom: 45 });
        } else {
            // 引き延ばしタイルは登録描画時のみ使用。通常閲覧は hybrid のままにし Google 店舗を出せる状態を保つ
            map.mapTypes.set('hybrid_stretched', new StretchedMapType());
            map.setOptions({ maxZoom: 45 });
        }
    } catch (e) {
        console.warn('StretchedMapType 登録スキップ:', e);
        try { map.setMapTypeId('hybrid'); } catch (e2) { }
    }

    // コンテナサイズが後から確定する場合に備えリサイズを通知
    setTimeout(() => {
        try { google.maps.event.trigger(map, 'resize'); } catch (e) { }
    }, 0);

    infoWindow = new google.maps.InfoWindow();
    google.maps.event.addListener(map, 'click', () => {
        if (window.isAdminSignGroupMapSelecting) return;
        if (window.SignGroup && window.SignGroup.getExpandedParentId()) {
            window.SignGroup.collapse(map, loadedPolygons, () => {
                try { google.maps.event.trigger(map, 'zoom_changed'); } catch (e) { }
            });
        }
        infoWindow.close();
    });

    map.data.setStyle({
        fillColor: '#2196F3',
        fillOpacity: 0.15,
        strokeColor: '#2196F3',
        strokeWeight: 1,
        clickable: true
    });

    // 🌟修正：読込中のブロックと、もう一度タップでの選択解除
    map.data.addListener('click', (e) => {
        if (window.isMapLoadingFude) return; // ★読込中バリア
        if (window.cadSplittingEdgeMode && typeof window.finishSplitEdgePick_ === 'function') {
            window.ignoreNextMapClick = true;
            setTimeout(() => { window.ignoreNextMapClick = false; }, 200);
            window.finishSplitEdgePick_(e.latLng);
            return;
        }

        // ★ 形状変更中の筆ポリゴン適用（複数選択→確定で合体）
        if (window.isEditingFude && editingId && document.getElementById('editShapePanel').style.display === 'block') {
            let geom = e.feature.getGeometry();
            let targetArray = null;
            if (geom.getType() === 'Polygon') {
                targetArray = geom.getAt(0).getArray();
            } else if (geom.getType() === 'MultiPolygon') {
                targetArray = geom.getAt(0).getAt(0).getArray();
            }

            if (targetArray) {
                let path = [];
                targetArray.forEach(latLng => path.push(latLng));

                if (!window.selectedFudePaths) window.selectedFudePaths = [];
                if (!window.selectedFudePolygons) window.selectedFudePolygons = [];

                let existingIndex = window.selectedFudePaths.findIndex(p =>
                    p.length > 0 && path.length > 0 &&
                    p[0].lat() === path[0].lat() && p[0].lng() === path[0].lng()
                );

                if (existingIndex !== -1) {
                    window.selectedFudePaths.splice(existingIndex, 1);
                    let removedPoly = window.selectedFudePolygons.splice(existingIndex, 1)[0];
                    if (removedPoly) removedPoly.setMap(null);
                } else {
                    window.selectedFudePaths.push(path);
                    let poly = new google.maps.Polygon({
                        map: map, paths: path,
                        fillColor: '#d32f2f', fillOpacity: 0.3,
                        strokeColor: '#d32f2f', strokeOpacity: 1.0, strokeWeight: 3,
                        zIndex: 9998, clickable: false
                    });
                    window.selectedFudePolygons.push(poly);
                }

                const hint = document.getElementById('editFudeHint');
                if (hint) {
                    const n = window.selectedFudePaths.length;
                    hint.innerText = n > 0
                        ? `筆ポリ ${n} 件選択中 →「確定」で合体適用`
                        : '筆ポリを複数タップして選択し、「確定」で合体';
                }
            }
            return;
        }

        if (customDrawingMode !== 'polygon') return;
        if (document.getElementById('drawStep2') && document.getElementById('drawStep2').style.display === 'block') return;

        window.ignoreNextMapClick = true;
        setTimeout(() => { window.ignoreNextMapClick = false; }, 200);

        let geom = e.feature.getGeometry();

        if (customDrawingPath.length > 0 && (!window.selectedFudePaths || window.selectedFudePaths.length === 0)) {
            clearCustomDrawing();
            customDrawingMode = 'polygon';
        }

        if (!window.selectedFudePaths) window.selectedFudePaths = [];
        if (!window.selectedFudePolygons) window.selectedFudePolygons = [];

        let targetArray = null;
        if (geom.getType() === 'Polygon') {
            targetArray = geom.getAt(0).getArray();
        } else if (geom.getType() === 'MultiPolygon') {
            targetArray = geom.getAt(0).getAt(0).getArray();
        }

        if (targetArray) {
            let path = [];
            targetArray.forEach(latLng => path.push(latLng));

            // ★重複チェック（同じ枠を2回タップしたら「選択解除」する！）
            let existingIndex = window.selectedFudePaths.findIndex(p =>
                p.length > 0 && path.length > 0 &&
                p[0].lat() === path[0].lat() && p[0].lng() === path[0].lng()
            );

            if (existingIndex !== -1) {
                window.selectedFudePaths.splice(existingIndex, 1);
                let removedPoly = window.selectedFudePolygons.splice(existingIndex, 1)[0];
                if (removedPoly) removedPoly.setMap(null); // 赤枠を消す

                if (window.selectedFudePaths.length === 0) {
                    document.getElementById('step1SaveBtn').disabled = true;
                    document.getElementById('undoDrawBtn').disabled = true;
                    document.getElementById('addressHint').style.display = 'none';
                }
                let splitPanel = document.getElementById('splitPolygonPanel');
                if (splitPanel) {
                    splitPanel.style.display = 'none';
                    if (document.getElementById('splitCountModal')) document.getElementById('splitCountModal').style.display = 'none';
                    clearSplitEdgePreview_();
                }
                if (typeof window.syncAdminDrawRegModeUi_ === 'function') window.syncAdminDrawRegModeUi_();
                return; // 処理を終了する
            }

            window.selectedFudePaths.push(path);

            let poly = new google.maps.Polygon({
                map: map, paths: path,
                fillColor: '#d32f2f', fillOpacity: 0.3,
                strokeColor: '#d32f2f', strokeOpacity: 1.0, strokeWeight: 3,
                zIndex: 9998, clickable: false
            });
            window.selectedFudePolygons.push(poly);

            document.getElementById('step1SaveBtn').disabled = false;
            document.getElementById('undoDrawBtn').disabled = false;

            if (window.selectedFudePaths.length === 1) {
                fetchAddressHint(e.latLng);
            }
            let splitPanel = document.getElementById('splitPolygonPanel');
            if (splitPanel) {
                if (window.selectedFudePaths.length === 1) {
                    splitPanel.style.display = 'block';
                } else {
                    splitPanel.style.display = 'none';
                    if (document.getElementById('splitCountModal')) document.getElementById('splitCountModal').style.display = 'none';
                    clearSplitEdgePreview_();
                }
            }
            if (typeof window.syncAdminDrawRegModeUi_ === 'function') window.syncAdminDrawRegModeUi_();
        }
    });

    // 🌟修正：手動ピン打ち時の読込中ブロック
    map.addListener('click', (e) => {
        if (window.isMapLoadingFude) return; // ★読込中バリア
        if (window.ignoreNextMapClick) return;
        if (!customDrawingMode) return;

        if (customDrawingMode === 'marker' || customDrawingMode === 'location' || customDrawingMode === 'place') {
            const placingLocation = customDrawingMode === 'location';
            const placingPlace = customDrawingMode === 'place';
            if (currentMarker) currentMarker.setMap(null);
            if (placingLocation) {
                const zoom = map.getZoom();
                currentMarker = new google.maps.Marker({
                    position: e.latLng,
                    map: map,
                    visible: true,
                    zIndex: 1200,
                    icon: (typeof window.locationPinMarkerIcon_ === 'function') ? window.locationPinMarkerIcon_(zoom) : { path: google.maps.SymbolPath.CIRCLE, scale: 12, fillColor: '#FFEB3B', fillOpacity: 1, strokeColor: '#F57F17', strokeWeight: 3 }
                });
                if (typeof window.attachLocationPinGlow_ === 'function') window.attachLocationPinGlow_(currentMarker);
                if (typeof window.syncLocationPinGlowScale_ === 'function') window.syncLocationPinGlowScale_(map);
                openLocationPinForm_(currentMarker);
            } else if (placingPlace) {
                const zoom = map.getZoom();
                currentMarker = new google.maps.Marker({
                    position: e.latLng,
                    map: map,
                    visible: true,
                    zIndex: 1100,
                    icon: (typeof window.placePinMarkerIcon_ === 'function')
                        ? window.placePinMarkerIcon_(zoom, '地点', '🏪', 'ship')
                        : { path: google.maps.SymbolPath.BACKWARD_CLOSED_ARROW, scale: 7, fillColor: '#1565C0', fillOpacity: 1, strokeColor: '#ffffff', strokeWeight: 2 }
                });
                openPlacePinForm_(currentMarker);
            } else {
                currentMarker = new google.maps.Marker({ position: e.latLng, map: map });
                openMarkerForm(currentMarker);
            }
            customDrawingMode = null;
            map.setOptions({ draggable: true, draggableCursor: null });
            document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
            document.getElementById('btnViewMode').classList.add('active');
            if (typeof window.syncAdminRegPlusBtnState_ === 'function') window.syncAdminRegPlusBtnState_('view');
        }
        else if (customDrawingMode === 'polygon') {
            if (window.cadSplittingEdgeMode && typeof window.finishSplitEdgePick_ === 'function') {
                window.finishSplitEdgePick_(e.latLng);
                return;
            }
            if (document.getElementById('drawStep2') && document.getElementById('drawStep2').style.display === 'block') return;
            // 筆ポリ選択中は、地図の余白を触っても頂点を打たない
            if (!window._adminDrawManualMode) return;

            customDrawingPath.push(e.latLng);
            let dotMarker = new google.maps.Marker({
                position: e.latLng, map: map,
                icon: { path: google.maps.SymbolPath.CIRCLE, scale: 5, fillColor: '#ffffff', fillOpacity: 1, strokeColor: '#d32f2f', strokeWeight: 2 },
                zIndex: 10000, draggable: true, cursor: 'move'
            });
            google.maps.event.addListener(dotMarker, 'drag', (evt) => {
                let idx = customDrawingMarkers.indexOf(dotMarker);
                if (idx !== -1) { customDrawingPath[idx] = evt.latLng; updateCustomDrawingVisuals(); }
            });
            customDrawingMarkers.push(dotMarker);
            updateCustomDrawingVisuals();

            if (customDrawingPath.length === 3) fetchAddressHint(e.latLng);
        } else {
            if (window.SignGroup && window.SignGroup.getExpandedParentId()) {
                window.SignGroup.collapse(map, loadedPolygons, () => {
                    google.maps.event.trigger(map, 'zoom_changed');
                });
            }
        }
    });

    map.addListener('zoom_changed', () => {
        const z = map.getZoom();
        if (typeof window.syncLocationPinGlowScale_ === 'function') window.syncLocationPinGlowScale_(map);
        const hasSignGroup = !!(window.SignGroup && typeof window.SignGroup.isChildSign === 'function');
        const expandedPid = hasSignGroup ? window.SignGroup.getExpandedParentId() : null;
        for (let id in loadedPolygons) {
            const p = loadedPolygons[id];
            if (!p.marker) continue;
            if (p.isMarker) {
                if (isAdminLocationPin_(p)) {
                    if (typeof window.refreshLocationPinMarker_ === 'function') window.refreshLocationPinMarker_(p.marker, p.name, z);
                    else p.marker.setVisible(true);
                } else if (isAdminPlacePin_(p)) {
                    refreshAdminPlacePin_(p);
                } else {
                    const isChild = hasSignGroup && window.SignGroup.isChildSign(p);
                    const isParent = hasSignGroup && window.SignGroup.isParentSign(p);
                    const isExpChild = hasSignGroup && window.SignGroup.isChildOfExpanded(p);

                    if (isChild) {
                        const showChild = (isExpChild && z >= 15) || (z >= 20);
                        p.marker.setVisible(showChild);
                        if (showChild) {
                            p.marker.setZIndex(850);
                            p.marker.setIcon(window.SignGroup.buildSignMarkerIcon(p, { isExpandedChild: true }));
                            p.marker.setLabel(customDrawingMode === 'polygon' ? null : window.SignGroup.buildSignLabelConfig(p, { isExpandedChild: true }));
                        }
                    } else if (isParent) {
                        p.marker.setVisible(z >= 15);
                        p.marker.setZIndex(900);
                        const isExp = String(id) === String(expandedPid);
                        p.marker.setIcon(window.SignGroup.buildSignMarkerIcon(p, { isParent: true, isExpandedParent: isExp }));
                        if ((z < 17 && !isExp) || customDrawingMode === 'polygon') {
                            p.marker.setLabel(null);
                        } else {
                            p.marker.setLabel(window.SignGroup.buildSignLabelConfig(p, { isParent: true, isExpandedParent: isExp }));
                        }
                    } else {
                        p.marker.setVisible(z >= 15);
                        try { p.marker.setOpacity(1.0); } catch (eOp2) { }
                        // ラベルは近接ズーム時のみ（圃場描画モード中は出さない）
                        if (z < 17 || customDrawingMode === 'polygon') p.marker.setLabel(null);
                        else if (p.labelConfig) p.marker.setLabel(p.labelConfig);
                    }
                }
            } else {
                p.marker.setVisible(z >= 14);
            }
        }
        if (typeof window.applyMapLayerFilter_ === 'function') window.applyMapLayerFilter_();
    });


    // 🌟変更：地図をスクロールし終わって少し待ってから判定する（もっさり感軽減のため1000ms→400msに変更）
    let idleTimer = null;
    map.addListener('idle', () => {
        let center = map.getCenter();
        if (typeof window.saveSharedMapView_ === 'function') {
            window.saveSharedMapView_(map);
        } else {
            localStorage.setItem('pMapAdminLastLat', center.lat());
            localStorage.setItem('pMapAdminLastLng', center.lng());
            localStorage.setItem('pMapAdminLastZoom', map.getZoom());
        }

        if (typeof autoSwitchFudeRegion === 'function') {
            clearTimeout(idleTimer);
            idleTimer = setTimeout(() => {
                autoSwitchFudeRegion();
                if (typeof refreshFudeMapData === 'function') refreshFudeMapData();
            }, 400);
        }
    });

    document.getElementById('btnCurrentLocation').onclick = () => {
        if (typeof window.cancelInitialMapGpsCenter_ === 'function') window.cancelInitialMapGpsCenter_(map);
        if (latestUserPos) { map.setCenter(latestUserPos); map.setZoom(18); }
        else if (navigator.geolocation) {
            const btn = document.getElementById('btnCurrentLocation');
            const orgText = btn.innerHTML;
            btn.innerHTML = "取得中..."; btn.disabled = true;
            navigator.geolocation.getCurrentPosition(p => {
                const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
                updateAdminUserLocationMarker_(pos);
                map.setCenter(latestUserPos); map.setZoom(18);
                btn.innerHTML = orgText; btn.disabled = false;
            }, function () { customAlert("現在地を取得できません"); btn.innerHTML = orgText; btn.disabled = false; }, { enableHighAccuracy: true });
        }
    };
    try {
        if (typeof setupSearch === 'function') setupSearch();
    } catch (e) {
        console.warn('圃場検索の初期化に失敗しました:', e);
    }
    try {
        if (typeof setupMapSearch === 'function') setupMapSearch();
    } catch (e) {
        console.warn('地図検索の初期化に失敗しました:', e);
    }
    if (typeof resolveMapInit === 'function') resolveMapInit();
    // 地図完成直後に、待ち行列・キャッシュの圃場を必ず描画する
    // （Schedule の initMap→loadData、Worker の map ready→renderInitData と同じタイミング）
    try { flushPendingInitData(); } catch (e) {
        console.warn('地図準備後の圃場描画に失敗:', e);
    }
    // まだ描画が無ければキャッシュを即反映（Admin→Worker→Schedule の順）
    if (Object.keys(loadedPolygons || {}).length === 0) {
        const boot = readAdminBootInitData_();
        if (boot) {
            try { renderInitData(boot, { interim: true }); } catch (e) { }
        }
    }
    // spreadsheetId があればログイン完了を待たず最新取得（Schedule と同じ）
    if (localStorage.getItem('spreadsheetId') && !window._adminInitDataInFlight) {
        try { ensureAdminInitDataLoad_('map-ready'); } catch (e) { }
    }
    window.map = map;
    window.loadedPolygons = loadedPolygons;
    if (typeof window.initMapLayerFilter_ === 'function') window.initMapLayerFilter_(map);
    if (typeof window.initMapPrintGuide_ === 'function') window.initMapPrintGuide_(map);
    tryCenterAdminMapOnInitialGps_();
}
window.initMap = initMap;

function refreshAdminMapSize() {
    if (!map || typeof google === 'undefined' || !google.maps || !google.maps.event) return;
    try { google.maps.event.trigger(map, 'resize'); } catch (e) { }
}

/** 推定住所から県・市と町名を除いた字・番地（例: 塩崎１２５） */
function townAndBelowFromGeocode_(result, formatted) {
    const comps = (result && result.address_components) || [];
    const keep = {
        sublocality_level_2: 1, sublocality_level_3: 1, sublocality_level_4: 1,
        sublocality_level_5: 1, premise: 1, subpremise: 1, street_number: 1
    };
    const parts = [];
    const seen = {};
    comps.slice().reverse().forEach((c) => {
        const types = c.types || [];
        if (types.indexOf('sublocality_level_1') >= 0) return;
        if (!types.some((t) => keep[t])) return;
        const name = String(c.long_name || '').trim();
        if (!name || seen[name]) return;
        seen[name] = 1;
        parts.push(name);
    });
    let text = parts.join('');
    const addr = String(formatted || '').replace(/^日本、/, '').replace(/〒\d{3}-\d{4}\s?/, '').trim();
    if (!text) {
        const m = addr.match(/^(?:.+?[都道府県])(?:.+?郡)?(?:.+?[市区町村])(.+)$/);
        text = m ? String(m[1] || '').trim() : '';
    }
    const belowTown = text.match(/^(.+?町)(.+)$/);
    if (belowTown && belowTown[2].trim() && !/丁目$/.test(belowTown[1])) {
        text = belowTown[2].trim();
    }
    const tail = addr.match(/([0-9０-９]+(?:[-－−][0-9０-９]+)*)\s*$/);
    if (tail && text && text.indexOf(tail[1]) < 0) text += tail[1];
    return text;
}

function applyTownAddressToFieldName_(text) {
    const input = document.getElementById('fieldName');
    if (!input || !text) return;
    const cur = String(input.value || '').trim();
    const prev = window._fieldNameFromAddress || '';
    if (cur && cur !== prev) return;
    input.value = text;
    window._fieldNameFromAddress = text;
}

function fetchAddressHint(latLng) {
    const hintDiv = document.getElementById('addressHint');
    hintDiv.innerHTML = "📍 住所を取得中..."; hintDiv.style.display = "block";
    new google.maps.Geocoder().geocode({ location: latLng }, (results, status) => {
        if (status === 'OK' && results.length > 0) {
            let targetResult = results.find(r => !r.types.includes("plus_code")) || results[0];
            let addr = targetResult.formatted_address.replace(/^日本、/, '').replace(/〒\d{3}-\d{4}\s?/, '').replace(/^[A-Z0-9\+]+\s/, '');
            hintDiv.innerHTML = `<div style="font-size:11px;font-weight:bold;color:#2E7D32;">推定住所</div><div style="font-size:14px;font-weight:bold;color:#1B5E20;margin-top:2px;">${addr}</div><div style="font-size:11px;color:#558B2F;margin-top:2px;">字と番地を圃場名に入れています。違えば書き換えてください。</div>`;
            applyTownAddressToFieldName_(townAndBelowFromGeocode_(targetResult, addr));
        } else { hintDiv.innerHTML = "📍 住所取得失敗"; }
    });
}

window.cancelMarkerForm_ = () => {
    try { if (infoWindow) infoWindow.close(); } catch (e) { }
    if (currentMarker) {
        currentMarker.setMap(null);
        currentMarker = null;
    }
    window._pendingSignRegPhotos = [];
    window._signRegState = null;
    window._targetSignKind = null;
    const modal = document.getElementById('modal');
    if (modal) modal.style.display = 'none';
};

window._signRegQuickPresets_ = {
    water: { label: '給水地点', icon: '💧', name: '給水地点', signFunction: '機能なし' },
    inlet: { label: '給水口', icon: '⛲', name: '給水口', signFunction: '機能なし' },
    drain: { label: '排水口/水落口', icon: '🚩', name: '排水口/水落口', signFunction: '機能なし' },
    sw: { label: 'スイッチ', icon: '🔌', name: 'スイッチ', signFunction: '機能なし' },
    parking: { label: '駐車場', icon: '🅿️', name: '駐車場', signFunction: '機能なし' },
    toilet: { label: 'トイレ', icon: '🚻', name: 'トイレ', signFunction: '機能なし' },
    warehouse: { label: '倉庫', icon: '📦', name: '倉庫', signFunction: '倉庫' },
    fuel: { label: '給油', icon: '⛽', name: '給油', signFunction: '給油' },
    bird: { label: '鳥被害', icon: '🐦', name: '鳥被害', signFunction: '鳥獣害設定-鳥', wildlife: '鳥' },
    deer: { label: 'シカ被害', icon: '🦌', name: 'シカ被害', signFunction: '鳥獣害設定-シカ', wildlife: 'シカ' },
    rat: { label: 'ネズミ被害', icon: '🐭', name: 'ネズミ被害', signFunction: '鳥獣害設定-ネズミ', wildlife: 'ネズミ' },
    boar: { label: 'イノシシ被害', icon: '🐗', name: 'イノシシ被害', signFunction: '鳥獣害設定-イノシシ', wildlife: 'イノシシ' },
    wildlife: { label: 'その他の鳥獣害', icon: '🐾', name: '鳥獣害', signFunction: '鳥獣害設定', wildlife: '' },
    caution: { label: '注意', icon: '⚠️', name: '注意', signFunction: '機能なし' }
};

function openMarkerForm(markerObj) {
    window.selectMI = (i) => {
        const sel = document.getElementById('selIco');
        if (sel) sel.value = i;
        const mapped = iconFunctionMap[i];
        const funcEl = document.getElementById('mFunc');
        const mappedOk = mapped && (String(mapped).indexOf('鳥獣害設定') === 0 || adminSignFunctionNames_().indexOf(mapped) >= 0);
        if (mappedOk && funcEl) {
            const cur = String(funcEl.value || '');
            const keepSpecies = cur.indexOf('鳥獣害設定-') === 0 && String(mapped).indexOf('鳥獣害設定') === 0 && cur !== mapped;
            if (!keepSpecies) {
                if (!Array.from(funcEl.options || []).some((opt) => opt.value === mapped)) {
                    const opt = document.createElement('option');
                    opt.value = mapped;
                    opt.textContent = mapped;
                    funcEl.appendChild(opt);
                }
                funcEl.value = mapped;
            }
        }
        document.querySelectorAll('.ib').forEach(el => el.style.background = 'none');
        const chip = document.getElementById('i_' + i);
        if (chip) chip.style.background = '#ddd';
    };

    const prefill = window._pendingMarkerPrefill || {};
    const defaultLoc = String(prefill.location || localStorage.getItem('passionMapUserLocation') || '').trim();
    const defaultFunc = String(prefill.signFunction || '').trim();
    const lat = markerObj && markerObj.getPosition ? markerObj.getPosition().lat() : null;
    const lng = markerObj && markerObj.getPosition ? markerObj.getPosition().lng() : null;
    const posLabel = (lat != null && lng != null)
        ? `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`
        : '';

    window._signRegState = {
        markerObj: markerObj,
        posLabel: posLabel,
        defaultLoc: defaultLoc,
        defaultFunc: defaultFunc,
        // 機械管理などから来た場合は最初から従来画面
        skipQuick: !!(defaultFunc && (defaultFunc.indexOf('車両') >= 0 || defaultFunc.indexOf('農機') >= 0 || defaultFunc.indexOf('機械') >= 0)),
        quick: null
    };
    window._pendingSignRegPhotos = [];
    window._pendingMarkerPrefill = null;

    try { if (infoWindow) infoWindow.close(); } catch (e) { }
    const modal = document.getElementById('modal');
    if (!modal || !document.getElementById('modalBody')) {
        customAlert('登録画面を開けませんでした。ページを再読み込みしてください。');
        return;
    }
    modal.style.display = 'flex';

    const preKind = window._targetSignKind || (window._signRegState.skipQuick ? 'child' : null);
    window._targetSignKind = null;

    if (preKind === 'parent') {
        window._signRegState.signKind = 'parent';
        window.renderSignRegParentScreen_({});
    } else if (preKind === 'child') {
        window._signRegState.signKind = 'child';
        if (window._signRegState.skipQuick) {
            window.renderSignRegDetailScreen_({});
        } else {
            window.renderSignRegQuickScreen_();
        }
    } else {
        // まず小看板か大看板かを選択する画面を表示
        window.renderSignRegKindChoiceScreen_();
    }
}

window.chooseSignRegKind_ = (kind) => {
    if (!window._signRegState) window._signRegState = {};
    window._signRegState.signKind = kind;
    if (kind === 'parent') {
        window.renderSignRegParentScreen_({});
    } else {
        window.renderSignRegQuickScreen_();
    }
};

window.renderSignRegKindChoiceScreen_ = () => {
    const st = window._signRegState || {};
    const modalBody = document.getElementById('modalBody');
    if (!modalBody) return;
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    modalBody.innerHTML = `
      <div style="width:min(92vw,380px);max-width:100%;box-sizing:border-box;padding:6px;color:#000;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <h3 style="margin:0; color:#d32f2f; font-size:18px;">🪧 看板作成</h3>
          <span onclick="cancelMarkerForm_()" style="cursor:pointer; font-size:24px; color:#888; line-height:1;">×</span>
        </div>
        ${st.posLabel ? `<div style="font-size:11px; color:#888; margin-bottom:12px; text-align:center;">📍 ${esc(st.posLabel)}</div>` : ''}
        <div style="font-size:13px; font-weight:bold; color:#444; margin-bottom:12px; text-align:left;">作成する看板の種類を選択してください</div>

        <!-- 小看板ボタン -->
        <button type="button" onclick="chooseSignRegKind_('child')"
          style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:14px; margin-bottom:12px; border:2px solid #81C784; border-radius:10px; background:#F1F8E9; cursor:pointer; box-shadow:0 1px 4px rgba(0,0,0,0.06); transition:background 0.15s;">
          <span style="font-size:32px; line-height:1;">🏷️</span>
          <div style="flex:1;">
            <div style="font-size:16px; font-weight:bold; color:#2E7D32;">小看板（通常看板）</div>
            <div style="font-size:11px; color:#558B2F; margin-top:3px; line-height:1.4;">給水口・排水口・倉庫・給油・道具・注意など、現場の個別設備やピンを登録します。</div>
          </div>
        </button>

        <!-- 大看板ボタン -->
        <button type="button" onclick="chooseSignRegKind_('parent')"
          style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:14px; margin-bottom:16px; border:2px solid #BA68C8; border-radius:10px; background:#EDE7F6; cursor:pointer; box-shadow:0 1px 4px rgba(0,0,0,0.06); transition:background 0.15s;">
          <span style="font-size:32px; line-height:1;">🪧</span>
          <div style="flex:1;">
            <div style="font-size:16px; font-weight:bold; color:#4A148C;">大看板（親看板・目印）</div>
            <div style="font-size:11px; color:#6A1B9A; margin-top:3px; line-height:1.4;">周辺の小看板をグループとして束ねる目印看板です。高倍率ズームで小看板が展開されます。</div>
          </div>
        </button>

        <button type="button" onclick="cancelMarkerForm_()"
          style="width:100%; background:#eee; color:#666; border:none; border-radius:8px; padding:11px; font-weight:bold; cursor:pointer;">キャンセル</button>
      </div>
    `;
};

window.renderSignRegParentScreen_ = (opts) => {
    opts = opts || {};
    const st = window._signRegState || {};
    const modalBody = document.getElementById('modalBody');
    if (!modalBody) return;

    const defaultLoc = String(st.defaultLoc || '').trim();
    const locOpts = `<option value="">拠点を選択...</option>` + (pdlLocations || []).map(l =>
        `<option value="${String(l).replace(/"/g, '&quot;')}" ${l === defaultLoc ? 'selected' : ''}>${l}</option>`
    ).join('');
    const presetName = opts.name != null ? String(opts.name) : '';
    const presetIcon = opts.icon || '🪧';
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');

    modalBody.innerHTML = `
      <div style="width:min(92vw,360px);max-width:100%;box-sizing:border-box;padding:4px;text-align:center;color:#000;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <h3 style="margin:0; color:#6A1B9A; font-size:18px;">🪧 大看板（目印）の登録</h3>
          <span onclick="cancelMarkerForm_()" style="cursor:pointer; font-size:24px; color:#888; line-height:1;">×</span>
        </div>
        <button type="button" onclick="renderSignRegKindChoiceScreen_()"
          style="width:100%; background:#f5f5f5; color:#555; border:1px solid #ddd; border-radius:6px; padding:8px; font-size:12px; font-weight:bold; cursor:pointer; margin-bottom:10px;">
          ← 種類選択（小看板 / 大看板）に戻る
        </button>
        ${st.posLabel ? `<div style="font-size:11px; color:#888; margin-bottom:8px;">📍 ${esc(st.posLabel)}</div>` : ''}

        <div style="font-size:11px; color:#4A148C; background:#EDE7F6; border:1px solid #D1C4E9; border-radius:8px; padding:8px 10px; margin-bottom:10px; text-align:left; line-height:1.4;">
          <b>※ 大看板（親看板）</b><br>
          エリアの目印となる看板です（看板機能は無効になります）。登録後、周辺の小看板を地図から束ねることができます。
        </div>

        <div style="font-size:11px; font-weight:bold; color:#555; text-align:left; margin-bottom:4px;">大看板名 <span style="color:#d32f2f;">*</span></div>
        <input type="text" id="mName" class="form-input" placeholder="例：第1農場、資材置場エリア、北側ハウス群" value="${esc(presetName)}" style="margin-bottom:8px;">

        <div style="font-size:11px; font-weight:bold; color:#555; text-align:left; margin-bottom:4px;">所属拠点</div>
        <select id="mLoc" class="form-input" style="margin-bottom:4px;">${locOpts}</select>
        <div style="font-size:11px; color:#666; text-align:left; line-height:1.4; margin:0 0 10px;">この大看板の所属拠点です。</div>

        <div style="font-size:11px; font-weight:bold; color:#555; text-align:left; margin-bottom:4px;">アイコン選択</div>
        <div style="max-height:240px;overflow-y:auto;padding:0 6px 6px;border:1px solid #ddd;border-radius:8px;background:#fafafa;margin-bottom:8px;">
          ${renderAdminSignIconPickerHtml_({ onPick: 'selectMI', activeIcon: presetIcon })}
        </div>
        <input type="hidden" id="selIco" value="${esc(presetIcon)}">
        <input type="hidden" id="mFunc" value="大看板">

        <div style="text-align:left; margin-top:10px;">
          <div style="font-size:11px; color:#666; margin-bottom:4px; font-weight:bold;">📷 写真（任意・複数可）</div>
          <div id="mPhotoPreview" style="min-height:64px; background:#f5f5f5; border:1px dashed #bbb; border-radius:8px; display:flex; flex-wrap:wrap; gap:6px; align-items:center; justify-content:center; overflow:hidden; padding:6px; margin-bottom:6px;">
            <div style="color:#888; font-size:12px;">写真未選択</div>
          </div>
          <input type="file" id="mPhotoInput" accept="image/*" multiple capture="environment" onchange="previewSignRegPhotos_(this)" style="width:100%; font-size:12px; margin-bottom:6px;">
          <button type="button" onclick="clearSignRegPhotos_()" style="width:100%; background:#fff; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:6px; font-size:12px; cursor:pointer;">写真をクリア</button>
        </div>

        <div style="display:flex; gap:8px; margin-top:14px;">
          <button type="button" id="btnSaveSignMarker" onclick="saveM()" style="background:#6A1B9A;color:white;flex:2;padding:12px;border-radius:6px;border:none;font-weight:bold;font-size:14px;cursor:pointer;box-shadow:0 2px 4px rgba(0,0,0,0.15);">🪧 大看板として登録</button>
          <button type="button" onclick="cancelMarkerForm_()" style="background:#ccc;color:#333;flex:1;padding:12px;border-radius:6px;border:none;font-weight:bold;cursor:pointer;">キャンセル</button>
        </div>
      </div>
    `;

    if (Array.isArray(window._pendingSignRegPhotos) && window._pendingSignRegPhotos.length) {
        const preview = document.getElementById('mPhotoPreview');
        const out = window._pendingSignRegPhotos;
        if (preview) {
            preview.innerHTML = out.map((p) =>
                `<img src="${p.base64}" alt="preview" style="width:64px; height:64px; object-fit:cover; border-radius:6px; border:1px solid #ccc;">`
            ).join('') + `<div style="width:100%; font-size:11px; color:#666; text-align:center;">${out.length}枚選択中</div>`;
        }
    }

    setTimeout(() => {
        if (typeof window.selectMI === 'function') window.selectMI(presetIcon);
        const nameEl = document.getElementById('mName');
        if (nameEl) {
            if (!presetName) nameEl.focus();
            else nameEl.select();
        }
    }, 10);
};

window.renderSignRegQuickScreen_ = () => {
    const st = window._signRegState || {};
    const modalBody = document.getElementById('modalBody');
    if (!modalBody) return;
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    modalBody.innerHTML = `
      <div style="width:min(92vw,380px);max-width:100%;box-sizing:border-box;padding:4px;color:#000;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <h3 style="margin:0; color:#2E7D32; font-size:18px;">🏷️ 小看板の登録</h3>
          <span onclick="cancelMarkerForm_()" style="cursor:pointer; font-size:24px; color:#888; line-height:1;">×</span>
        </div>
        <button type="button" onclick="renderSignRegKindChoiceScreen_()"
          style="width:100%; background:#f5f5f5; color:#555; border:1px solid #ddd; border-radius:6px; padding:7px; font-size:12px; font-weight:bold; cursor:pointer; margin-bottom:8px;">
          ← 種類選択（小看板 / 大看板）に戻る
        </button>
        ${st.posLabel ? `<div style="font-size:11px; color:#888; margin-bottom:8px; text-align:center;">📍 ${esc(st.posLabel)}</div>` : ''}
        <div style="font-size:13px; font-weight:bold; color:#333; margin-bottom:8px;">よく使う種類（クイックセット）</div>
        <div style="display:grid; grid-template-columns:1fr; gap:8px; margin-bottom:12px; max-height:46vh; overflow-y:auto;">
          <button type="button" onclick="pickSignRegQuick_('water')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #81D4FA; border-radius:10px; background:#E1F5FE; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">💧</span>
            <span><div style="font-weight:bold; color:#0277BD; font-size:15px;">給水地点</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">名前・アイコンを自動セット</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('inlet')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #64B5F6; border-radius:10px; background:#E3F2FD; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">⛲</span>
            <span><div style="font-weight:bold; color:#1565C0; font-size:15px;">給水口</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">名前・機能を自動セット</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('drain')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #80CBC4; border-radius:10px; background:#E0F2F1; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">🚩</span>
            <span><div style="font-weight:bold; color:#00695C; font-size:15px;">排水口/水落口</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">名前・機能を自動セット</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('sw')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #FFE082; border-radius:10px; background:#FFF8E1; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">🔌</span>
            <span><div style="font-weight:bold; color:#F57F17; font-size:15px;">スイッチ</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">名前・アイコンを自動セット</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('parking')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #90CAF9; border-radius:10px; background:#E3F2FD; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">🅿️</span>
            <span><div style="font-weight:bold; color:#1565C0; font-size:15px;">駐車場</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">名前・アイコンを自動セット</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('toilet')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #CE93D8; border-radius:10px; background:#F3E5F5; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">🚻</span>
            <span><div style="font-weight:bold; color:#6A1B9A; font-size:15px;">トイレ</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">名前・アイコンを自動セット</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('warehouse')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #BCAAA4; border-radius:10px; background:#EFEBE9; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">📦</span>
            <span><div style="font-weight:bold; color:#5D4037; font-size:15px;">倉庫</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">名前・アイコンを自動セット</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('fuel')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #F48FB1; border-radius:10px; background:#FCE4EC; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">⛽</span>
            <span><div style="font-weight:bold; color:#AD1457; font-size:15px;">給油</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">名前・機能「給油」を自動セット</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('bird')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #A5D6A7; border-radius:10px; background:#E8F5E9; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">🐦</span>
            <span><div style="font-weight:bold; color:#2E7D32; font-size:15px;">鳥被害</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">生物名を看板機能に入れます</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('deer')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #C5E1A5; border-radius:10px; background:#F1F8E9; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">🦌</span>
            <span><div style="font-weight:bold; color:#33691E; font-size:15px;">シカ被害</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">生物名を看板機能に入れます</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('rat')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #BCAAA4; border-radius:10px; background:#EFEBE9; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">🐭</span>
            <span><div style="font-weight:bold; color:#4E342E; font-size:15px;">ネズミ被害</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">生物名を看板機能に入れます</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('boar')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #FFCC80; border-radius:10px; background:#FFF3E0; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">🐗</span>
            <span><div style="font-weight:bold; color:#E65100; font-size:15px;">イノシシ被害</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">生物名を看板機能に入れます</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('wildlife')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #B0BEC5; border-radius:10px; background:#ECEFF1; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">🐾</span>
            <span><div style="font-weight:bold; color:#37474F; font-size:15px;">その他の鳥獣害</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">サルなど、生物名を入力</div></span>
          </button>
          <button type="button" onclick="pickSignRegQuick_('caution')"
            style="display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:12px 14px; border:2px solid #FFCC80; border-radius:10px; background:#FFF8E1; cursor:pointer;">
            <span style="font-size:28px; line-height:1;">⚠️</span>
            <span><div style="font-weight:bold; color:#E65100; font-size:15px;">注意</div><div style="font-size:11px; color:#546E7A; margin-top:2px;">内容は任意で追記できます</div></span>
          </button>
        </div>
        <div id="signRegWildlifeBox" style="display:none; margin-bottom:12px; padding:10px; background:#E8F5E9; border:1px solid #81C784; border-radius:8px; text-align:left;">
          <label style="font-size:12px; font-weight:bold; color:#2E7D32; display:block; margin-bottom:4px;">生物名（看板機能：鳥獣害設定-生物名）</label>
          <input type="text" id="signRegWildlifeName" class="form-input" placeholder="例：鳥、シカ、カラス" style="margin-bottom:8px;">
          <button type="button" onclick="confirmSignRegWildlifeQuick_()"
            style="width:100%; background:#2E7D32; color:#fff; border:none; border-radius:6px; padding:11px; font-weight:bold; cursor:pointer;">この生物名で次へ</button>
        </div>
        <div id="signRegCautionBox" style="display:none; margin-bottom:12px; padding:10px; background:#FFF3E0; border:1px solid #FFB74D; border-radius:8px; text-align:left;">
          <label style="font-size:12px; font-weight:bold; color:#E65100; display:block; margin-bottom:4px;">注意の内容（任意）</label>
          <input type="text" id="signRegCautionNote" class="form-input" placeholder="例：落石あり・ぬかるみ注意" style="margin-bottom:8px;">
          <button type="button" onclick="confirmSignRegCautionQuick_()"
            style="width:100%; background:#E65100; color:#fff; border:none; border-radius:6px; padding:11px; font-weight:bold; cursor:pointer;">この内容で次へ</button>
        </div>
        <div style="border-top:1px solid #eee; padding-top:12px; margin-top:4px;">
          <button type="button" onclick="renderSignRegDetailScreen_({})"
            style="width:100%; background:#fff; color:#37474F; border:1px solid #90A4AE; border-radius:8px; padding:13px; font-weight:bold; cursor:pointer; font-size:14px;">
            その他・詳細登録へ →
          </button>
          <div style="font-size:11px; color:#888; text-align:center; margin-top:6px; line-height:1.35;">アイコンや機能を自分で選ぶ従来の登録画面です</div>
        </div>
        <button type="button" onclick="cancelMarkerForm_()"
          style="width:100%; margin-top:10px; background:#eee; color:#666; border:none; border-radius:8px; padding:11px; font-weight:bold; cursor:pointer;">キャンセル</button>
      </div>
    `;
};

window.pickSignRegQuick_ = (key) => {
    const presets = window._signRegQuickPresets_ || {};
    const preset = presets[key];
    if (!preset) return;
    if (key === 'caution') {
        const wild = document.getElementById('signRegWildlifeBox');
        if (wild) wild.style.display = 'none';
        const box = document.getElementById('signRegCautionBox');
        if (box) {
            box.style.display = 'block';
            const note = document.getElementById('signRegCautionNote');
            if (note) note.focus();
        }
        return;
    }
    if (Object.prototype.hasOwnProperty.call(preset, 'wildlife')) {
        const caution = document.getElementById('signRegCautionBox');
        if (caution) caution.style.display = 'none';
        window._signRegWildlifeKey = key;
        const box = document.getElementById('signRegWildlifeBox');
        if (box) {
            box.style.display = 'block';
            const input = document.getElementById('signRegWildlifeName');
            if (input) {
                input.value = preset.wildlife || '';
                input.focus();
                input.select();
            }
        }
        return;
    }
    window.renderSignRegDetailScreen_({
        name: preset.name,
        icon: preset.icon,
        signFunction: preset.signFunction,
        fromQuick: key
    });
};

window.confirmSignRegWildlifeQuick_ = () => {
    const key = window._signRegWildlifeKey || 'wildlife';
    const preset = (window._signRegQuickPresets_ || {})[key] || { name: '鳥獣害', icon: '🐾', wildlife: '' };
    const input = document.getElementById('signRegWildlifeName');
    const animal = input ? String(input.value || '').trim() : '';
    const species = animal || String(preset.wildlife || '').trim();
    if (!species) {
        customAlert('生物名を入力してください');
        return;
    }
    const same = species === String(preset.wildlife || '').trim();
    const name = same && preset.name ? preset.name : (species + '被害');
    window.renderSignRegDetailScreen_({
        name: name,
        icon: preset.icon,
        signFunction: '鳥獣害設定-' + species,
        fromQuick: key
    });
};

window.confirmSignRegCautionQuick_ = () => {
    const preset = (window._signRegQuickPresets_ || {}).caution || { name: '注意', icon: '⚠️', signFunction: '機能なし' };
    const noteEl = document.getElementById('signRegCautionNote');
    const note = noteEl ? String(noteEl.value || '').trim() : '';
    const name = note ? (`注意：${note}`) : preset.name;
    window.renderSignRegDetailScreen_({
        name: name,
        icon: preset.icon,
        signFunction: preset.signFunction,
        fromQuick: 'caution'
    });
};

window.renderSignRegDetailScreen_ = (opts) => {
    opts = opts || {};
    const st = window._signRegState || {};
    const modalBody = document.getElementById('modalBody');
    if (!modalBody) return;

    const defaultLoc = String(st.defaultLoc || '').trim();
    const locOpts = `<option value="">拠点を選択...</option>` + (pdlLocations || []).map(l =>
        `<option value="${String(l).replace(/"/g, '&quot;')}" ${l === defaultLoc ? 'selected' : ''}>${l}</option>`
    ).join('');
    const presetName = opts.name != null ? String(opts.name) : '';
    const presetIcon = opts.icon || '🪧';
    const presetFunc = opts.signFunction || st.defaultFunc || '';
    const fromQuick = !!opts.fromQuick;
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');

    modalBody.innerHTML = `
            <div style="width:min(92vw,360px);max-width:100%;box-sizing:border-box;padding:4px;text-align:center;color:#000;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                <h3 style="margin:0; color:#d32f2f; font-size:18px;">🪧 ${fromQuick ? '内容確認・登録' : '詳細登録'}</h3>
                <span onclick="cancelMarkerForm_()" style="cursor:pointer; font-size:24px; color:#888; line-height:1;">×</span>
              </div>
              ${!st.skipQuick ? `<button type="button" onclick="renderSignRegQuickScreen_()" style="width:100%; background:#f5f5f5; color:#555; border:1px solid #ddd; border-radius:6px; padding:8px; font-size:12px; font-weight:bold; cursor:pointer; margin-bottom:10px;">← クイックセットに戻る</button>` : `<button type="button" onclick="renderSignRegKindChoiceScreen_()" style="width:100%; background:#f5f5f5; color:#555; border:1px solid #ddd; border-radius:6px; padding:8px; font-size:12px; font-weight:bold; cursor:pointer; margin-bottom:10px;">← 種類選択（小看板 / 大看板）に戻る</button>`}
              ${st.posLabel ? `<div style="font-size:11px; color:#888; margin-bottom:8px;">📍 ${esc(st.posLabel)}</div>` : ''}
              ${fromQuick ? `<div style="font-size:12px; color:#2E7D32; background:#E8F5E9; border-radius:6px; padding:8px; margin-bottom:10px; line-height:1.4;">✅ 「${esc(presetName)}」 ${presetIcon} をセットしました。必要なら修正して登録してください。</div>` : ''}
              <div style="font-size:11px; font-weight:bold; color:#555; text-align:left; margin-bottom:4px;">看板名</div>
              <input type="text" id="mName" class="form-input" placeholder="看板名" value="${esc(presetName)}" style="margin-bottom:8px;">
              ${adminSignFunctionFieldHtml_('mFunc', presetFunc || '機能なし')}
              <div style="font-size:11px; font-weight:bold; color:#555; text-align:left; margin-bottom:4px;">拠点</div>
              <select id="mLoc" class="form-input" style="margin-bottom:4px;">${locOpts}</select>
              <div style="font-size:11px; color:#666; text-align:left; line-height:1.4; margin:0 0 10px;">この看板の所属拠点です。</div>
              <div style="max-height:280px;overflow-y:auto;padding:0 6px 6px;border:1px solid #ddd;border-radius:8px;background:#fafafa;">
                ${renderAdminSignIconPickerHtml_({ onPick: 'selectMI', activeIcon: presetIcon })}
              </div>
              <input type="hidden" id="selIco" value="${esc(presetIcon)}">
              <div style="text-align:left; margin-top:12px;">
                <div style="font-size:11px; color:#666; margin-bottom:4px; font-weight:bold;">📷 写真（任意・複数可）</div>
                <div id="mPhotoPreview" style="min-height:72px; background:#f5f5f5; border:1px dashed #bbb; border-radius:8px; display:flex; flex-wrap:wrap; gap:6px; align-items:center; justify-content:center; overflow:hidden; padding:8px; margin-bottom:6px;">
                  <div style="color:#888; font-size:12px;">写真未選択</div>
                </div>
                <input type="file" id="mPhotoInput" accept="image/*" multiple capture="environment" onchange="previewSignRegPhotos_(this)" style="width:100%; font-size:12px; margin-bottom:6px;">
                <button type="button" onclick="clearSignRegPhotos_()" style="width:100%; background:#fff; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:7px; font-size:12px; cursor:pointer;">写真をクリア</button>
              </div>
              <div style="display:flex; gap:8px; margin-top:14px;">
                <button type="button" id="btnSaveSignMarker" onclick="saveM()" style="background:#d32f2f;color:white;flex:2;padding:12px;border-radius:6px;border:none;font-weight:bold;cursor:pointer;">マスタに登録</button>
                <button type="button" onclick="cancelMarkerForm_()" style="background:#ccc;color:#333;flex:1;padding:12px;border-radius:6px;border:none;font-weight:bold;cursor:pointer;">キャンセル</button>
              </div>
            </div>
          `;

    // 写真選択は詳細画面に移っても維持
    if (Array.isArray(window._pendingSignRegPhotos) && window._pendingSignRegPhotos.length) {
        const preview = document.getElementById('mPhotoPreview');
        const out = window._pendingSignRegPhotos;
        if (preview) {
            preview.innerHTML = out.map((p) =>
                `<img src="${p.base64}" alt="preview" style="width:64px; height:64px; object-fit:cover; border-radius:6px; border:1px solid #ccc;">`
            ).join('') + `<div style="width:100%; font-size:11px; color:#666; text-align:center;">${out.length}枚選択中</div>`;
        }
    }

    setTimeout(() => {
        if (typeof window.selectMI === 'function') window.selectMI(presetIcon);
        const nameEl = document.getElementById('mName');
        if (nameEl) {
            if (!presetName) nameEl.focus();
            else nameEl.select();
        }
    }, 10);
};

window.clearSignRegPhotos_ = () => {
    window._pendingSignRegPhotos = [];
    const input = document.getElementById('mPhotoInput');
    if (input) input.value = '';
    const preview = document.getElementById('mPhotoPreview');
    if (preview) preview.innerHTML = '<div style="color:#888; font-size:12px;">写真未選択</div>';
};

window.previewSignRegPhotos_ = async (input) => {
    const files = input && input.files ? Array.from(input.files) : [];
    const preview = document.getElementById('mPhotoPreview');
    if (!files.length) {
        window.clearSignRegPhotos_();
        return;
    }
    const maxCount = 5;
    const picked = files.slice(0, maxCount);
    if (files.length > maxCount && typeof customAlert === 'function') {
        customAlert(`写真は最大${maxCount}枚まで登録できます（先頭${maxCount}枚を使います）。`);
    }
    if (preview) preview.innerHTML = '<div style="color:#888; font-size:12px; padding:8px;">読み込み中...</div>';
    const out = [];
    for (let i = 0; i < picked.length; i++) {
        const file = picked[i];
        try {
            const base64 = (typeof window.resizeAdminMachineImg === 'function')
                ? await window.resizeAdminMachineImg(file)
                : await new Promise((resolve, reject) => {
                    const r = new FileReader();
                    r.onload = () => resolve(r.result);
                    r.onerror = () => reject(new Error('読込失敗'));
                    r.readAsDataURL(file);
                });
            out.push({
                filename: (file.name || ('sign_' + (i + 1) + '.jpg')).replace(/\s+/g, '_'),
                base64: base64
            });
        } catch (e) {
            console.warn('sign photo resize failed', e);
        }
    }
    window._pendingSignRegPhotos = out;
    if (preview) {
        if (!out.length) {
            preview.innerHTML = '<div style="color:#888; font-size:12px;">写真未選択</div>';
        } else {
            preview.innerHTML = out.map((p) =>
                `<img src="${p.base64}" alt="preview" style="width:64px; height:64px; object-fit:cover; border-radius:6px; border:1px solid #ccc;">`
            ).join('') + `<div style="width:100%; font-size:11px; color:#666; text-align:center;">${out.length}枚選択中</div>`;
        }
    }
};

function submitMapSearchLink_(raw) {
    const link = normalizeMapLinkText_(raw);
    if (!link) return false;
    const input = document.getElementById('mapSearchInput');
    if (input) input.value = '';
    if (!map) {
        if (typeof showAdminSyncToast === 'function') showAdminSyncToast('地図の準備ができてからもう一度開いてください', 'error');
        return true;
    }
    window._mapSearchLinkLock = true;
    setTimeout(() => { window._mapSearchLinkLock = false; }, 1500);
    if (typeof showAdminSyncToast === 'function') showAdminSyncToast('短縮URLの場所を開いています…', 'info');
    applySharedTextMapDeepLink(link, { flyOnly: true });
    return true;
}

function setupMapSearch() {
    const input = document.getElementById('mapSearchInput');
    if (!input || input.dataset.mapSearchBound) return;
    input.dataset.mapSearchBound = '1';
    input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        if (!submitMapSearchLink_(input.value)) return;
        e.preventDefault();
        e.stopPropagation();
    }, true);
    input.addEventListener('paste', (e) => {
        const text = (e.clipboardData && e.clipboardData.getData('text')) || '';
        if (!normalizeMapLinkText_(text)) return;
        e.preventDefault();
        e.stopPropagation();
        submitMapSearchLink_(text);
    }, true);
    if (!map || !google.maps.places || typeof google.maps.places.SearchBox !== 'function') return;
    const searchBox = new google.maps.places.SearchBox(input);
    map.addListener('bounds_changed', () => { searchBox.setBounds(map.getBounds()); });
    searchBox.addListener('places_changed', () => {
        if (window._mapSearchLinkLock) return;
        const places = searchBox.getPlaces();
        if (!places || places.length == 0) return;
        const bounds = new google.maps.LatLngBounds();
        places.forEach(place => {
            if (!place.geometry || !place.geometry.location) return;
            if (place.geometry.viewport) { bounds.union(place.geometry.viewport); }
            else { bounds.extend(place.geometry.location); }
        });
        map.fitBounds(bounds);
    });
}
function setupSearch() {
    const input = document.getElementById('searchInput'), sug = document.getElementById('searchSuggestions');
    if (!input || !sug) return;
    input.oninput = () => {
        const val = input.value.toLowerCase();
        sug.innerHTML = '';
        if (!val) { sug.style.display = 'none'; return; }
        const matches = Object.values(loadedPolygons).filter(p => p.name.toLowerCase().includes(val));
        matches.forEach(m => {
            const d = document.createElement('div');
            d.className = 'suggestion-item';
            d.innerHTML = (isAdminLocationPin_(m) ? '🏢' : (isAdminPlacePin_(m) ? adminPlacePinMeta_(m).emoji : (m.isMarker ? '🪧' : '🌿'))) + ' ' + m.name;
            d.onclick = () => { input.value = m.name; sug.style.display = 'none'; focusAndOpen(m.id); };
            sug.appendChild(d);
        });
        sug.style.display = matches.length ? 'block' : 'none';
    };
}
function focusAndOpen(id) { const p = loadedPolygons[id]; let center; if (p.isMarker) center = p.marker.getPosition(); else { const b = new google.maps.LatLngBounds(); p.polygon.getPath().forEach(pt => b.extend(pt)); center = b.getCenter(); } map.setZoom(18); map.panTo(center); setTimeout(() => { openM(id); infoWindow.setPosition(center); infoWindow.open(map); }, 500); }

function updateCustomDrawingVisuals() {
    let undoBtn = document.getElementById('undoDrawBtn');
    let step1SaveBtn = document.getElementById('step1SaveBtn');

    if (undoBtn) undoBtn.disabled = (customDrawingPath.length === 0);
    if (step1SaveBtn) step1SaveBtn.disabled = (customDrawingPath.length < 3);

    if (customDrawingPolyline) customDrawingPolyline.setMap(null);
    if (currentPolygon) currentPolygon.setMap(null);
    if (customDrawingLabelMarker) customDrawingLabelMarker.setMap(null);

    if (customDrawingPath.length > 0 && customDrawingPath.length < 3) {
        customDrawingPolyline = new google.maps.Polyline({ map: map, path: customDrawingPath, strokeColor: '#d32f2f', strokeOpacity: 1.0, strokeWeight: 3, zIndex: 9999, clickable: false });
    }

    if (customDrawingPath.length >= 3) {
        currentPolygon = new google.maps.Polygon({ map: map, paths: customDrawingPath, fillColor: '#d32f2f', fillOpacity: 0.3, strokeColor: '#d32f2f', strokeOpacity: 1.0, strokeWeight: 3, zIndex: 9998, clickable: false });
        let area = Math.round(google.maps.geometry.spherical.computeArea(customDrawingPath) / 100);
        let bounds = new google.maps.LatLngBounds();
        customDrawingPath.forEach(pt => bounds.extend(pt));
        customDrawingLabelMarker = new google.maps.Marker({ position: bounds.getCenter(), map: map, icon: { path: google.maps.SymbolPath.CIRCLE, scale: 0 }, label: { text: `約 ${area} a`, color: 'white', fontSize: '14px', fontWeight: 'bold', className: 'polygon-label' }, zIndex: 10001, clickable: false });
    }

    // Show splitPolygonPanel when exactly 4 points are drawn
    let splitPanel = document.getElementById('splitPolygonPanel');
    if (splitPanel) {
        if (customDrawingPath.length === 4 && customDrawingMode === 'polygon') {
            splitPanel.style.display = 'block';
        } else {
            splitPanel.style.display = 'none';
        }
    }
}

function clearCustomDrawing() {
    customDrawingPath = [];
    if (customDrawingPolyline) { customDrawingPolyline.setMap(null); customDrawingPolyline = null; }
    if (currentPolygon) { currentPolygon.setMap(null); currentPolygon = null; }
    if (currentMarker) { currentMarker.setMap(null); currentMarker = null; }
    if (customDrawingLabelMarker) { customDrawingLabelMarker.setMap(null); customDrawingLabelMarker = null; }
    if (typeof customDrawingMarkers !== 'undefined') { customDrawingMarkers.forEach(m => m.setMap(null)); customDrawingMarkers = []; }

    if (window.selectedFudePolygons) { window.selectedFudePolygons.forEach(p => p.setMap(null)); window.selectedFudePolygons = []; }
    window.selectedFudePaths = [];

    if (window.mergedPreviewPolygon) { window.mergedPreviewPolygon.setMap(null); window.mergedPreviewPolygon = null; }
    window.isMergedFude = false;

    if (window.gridDrawTempMarkers) { window.gridDrawTempMarkers.forEach(m => { if (m) m.setMap(null); }); window.gridDrawTempMarkers = []; }
    if (window.gridDrawTempLine) { window.gridDrawTempLine.setMap(null); window.gridDrawTempLine = null; }
    window.gridGeneratedPaths = [];
    if (document.getElementById('splitPolygonPanel')) document.getElementById('splitPolygonPanel').style.display = 'none';
    if (document.getElementById('splitCountModal')) document.getElementById('splitCountModal').style.display = 'none';
    clearSplitEdgePreview_();

    if (document.getElementById('step1SaveBtn')) document.getElementById('step1SaveBtn').disabled = true;
    if (document.getElementById('undoDrawBtn')) document.getElementById('undoDrawBtn').disabled = true;
    if (document.getElementById('addressHint')) document.getElementById('addressHint').style.display = 'none';

    if (document.getElementById('drawStep1')) document.getElementById('drawStep1').style.display = 'block';
    if (document.getElementById('drawStep2')) document.getElementById('drawStep2').style.display = 'none';

    if (document.getElementById('fieldName')) {
        document.getElementById('fieldName').value = '';
        document.getElementById('fieldName').placeholder = '圃場の名前を入力...';
        window._fieldNameFromAddress = '';
    }
    if (document.getElementById('fieldLocation')) document.getElementById('fieldLocation').value = '';
    if (document.getElementById('fieldCondition')) document.getElementById('fieldCondition').value = '';
    if (document.getElementById('fieldSoilType')) document.getElementById('fieldSoilType').value = '';
    if (document.getElementById('fieldStatus')) document.getElementById('fieldStatus').value = '';
    if (document.getElementById('fieldGoogleMapsUrl')) document.getElementById('fieldGoogleMapsUrl').value = '';
    window._adminMultiRegQueue = null;
    window._adminMultiRegIndex = 0;
    const stepTitle = document.getElementById('drawStep2Title');
    if (stepTitle) stepTitle.textContent = 'この形の情報を入力';
    if (typeof window.syncAdminDrawRegModeUi_ === 'function') window.syncAdminDrawRegModeUi_();
}

// 🌟閲覧ボタン
document.getElementById('btnViewMode').onclick = () => {
    if (window.sharedLocationMarker) { window.sharedLocationMarker.setMap(null); window.sharedLocationMarker = null; }
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
    document.getElementById('btnViewMode').classList.add('active');
    document.getElementById('drawArea').style.display = 'none';
    customDrawingMode = null;
    clearCustomDrawing();

    if (window.gridDrawTempMarkers) {
        window.gridDrawTempMarkers.forEach(m => { if (m) m.setMap(null); });
        window.gridDrawTempMarkers = [];
    }
    if (window.gridDrawTempLine) { window.gridDrawTempLine.setMap(null); window.gridDrawTempLine = null; }
    window.gridGeneratedPaths = [];

    setFudeVisibility(false);
    map.setOptions({ draggable: true, draggableCursor: null, maxZoom: 45 });
    // 閲覧に戻っても引き延ばしタイルを維持する
    if (typeof window.enableStretchedMapType === 'function') window.enableStretchedMapType();
    if (typeof window.refreshMapLayerFilter_ === 'function') window.refreshMapLayerFilter_();

    let legendDiv = document.getElementById('adminLegendUI');
    if (legendDiv) legendDiv.style.display = 'block';

    if (typeof updateMarkerLabels === 'function') updateMarkerLabels();
    if (typeof window.closeAdminRegPlusMenu_ === 'function') window.closeAdminRegPlusMenu_();
    if (typeof window.syncAdminRegPlusBtnState_ === 'function') window.syncAdminRegPlusBtnState_('view');
};

// 衛星タイルのCSS引き延ばし（ネイティブズーム超え）を有効化
window.enableStretchedMapType = function () {
    if (!map || !google || !google.maps) return false;
    try {
        if (!map.mapTypes.get('hybrid_stretched')) return false;
        map.setMapTypeId('hybrid_stretched');
        map.setOptions({ maxZoom: 45 });
        return true;
    } catch (e) {
        console.warn('stretched map 切替失敗:', e);
        return false;
    }
};

// 🌟圃場ボタン
document.getElementById('btnDrawMode').onclick = () => {
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
    document.getElementById('btnDrawMode').classList.add('active');
    document.getElementById('drawArea').style.display = 'block';

    customDrawingMode = 'polygon';
    clearCustomDrawing();

    // 圃場作成時は限界ズームを超えてCSS引き延ばしできるようにする
    if (typeof window.enableStretchedMapType === 'function') window.enableStretchedMapType();

    map.setOptions({ draggable: true, draggableCursor: pinCursor, maxZoom: 45 });

    if (typeof preloadFudeData === 'function') preloadFudeData();
    if (typeof updateMarkerLabels === 'function') updateMarkerLabels(); // ★追加（ここで文字が消えます！）

    let legendDiv = document.getElementById('adminLegendUI');
    if (legendDiv) legendDiv.style.display = 'none';

    // 登録開始時から筆ポリゴンを表示する（「手動で描く」に切り替えたときだけ隠す）
    const fudeBtn = document.getElementById('btnLoadFude');
    if (fudeBtn && !window.isMapLoadingFude && !window.isFudeVisibleFlag) {
        fudeBtn.click();
    } else if (window.loadedFudeRegion) {
        setFudeVisibility(true);
        if (typeof window.refreshFudeMapData === 'function') window.refreshFudeMapData(true);
    }

    window._adminDrawManualMode = false;
    if (typeof window.syncAdminDrawModeBtn_ === 'function') window.syncAdminDrawModeBtn_();
    customAlert("【圃場作成モード】\n筆ポリゴンを表示しています。\n青枠をタップして選ぶか、「👆 手動」で頂点を打てます。\n複数選んだときは、合体モードかマルチモードを選べます。", "drawMode");
    if (typeof window.closeAdminRegPlusMenu_ === 'function') window.closeAdminRegPlusMenu_();
    if (typeof window.syncAdminRegPlusBtnState_ === 'function') window.syncAdminRegPlusBtnState_('draw');
};

// 🌟看板ボタン
document.getElementById('btnMarkerMode').onclick = () => {
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
    document.getElementById('btnMarkerMode').classList.add('active');
    document.getElementById('drawArea').style.display = 'none';

    window._targetSignKind = null;
    customDrawingMode = 'marker';
    clearCustomDrawing();
    setFudeVisibility(false);

    map.setOptions({ draggable: true, draggableCursor: pinCursor });

    if (typeof preloadFudeData === 'function') preloadFudeData();
    if (typeof updateMarkerLabels === 'function') updateMarkerLabels(); // ★追加

    let legendDiv = document.getElementById('adminLegendUI');
    if (legendDiv) legendDiv.style.display = 'none';

    // 登録操作のたびに案内を出す（「今後表示しない」で消えないようにする）
    customAlert("【看板作成モード】\n地図上の看板を置きたい場所を1回タップしてください。\nタップ後に【小看板】か【大看板】を選んで登録できます。");
    if (typeof window.closeAdminRegPlusMenu_ === 'function') window.closeAdminRegPlusMenu_();
    if (typeof window.syncAdminRegPlusBtnState_ === 'function') window.syncAdminRegPlusBtnState_('marker');
};

window.startMarkerKindMode_ = (kind) => {
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
    const btnMarker = document.getElementById('btnMarkerMode');
    if (btnMarker) btnMarker.classList.add('active');
    const drawArea = document.getElementById('drawArea');
    if (drawArea) drawArea.style.display = 'none';

    window._targetSignKind = kind || null;
    customDrawingMode = 'marker';
    clearCustomDrawing();
    setFudeVisibility(false);

    map.setOptions({ draggable: true, draggableCursor: pinCursor });
    if (typeof preloadFudeData === 'function') preloadFudeData();
    if (typeof updateMarkerLabels === 'function') updateMarkerLabels();

    let legendDiv = document.getElementById('adminLegendUI');
    if (legendDiv) legendDiv.style.display = 'none';

    if (kind === 'parent') {
        customAlert("【大看板作成モード】\n地図上の大看板（親看板・目印）を置きたい場所を1回タップしてください。\n登録後に周辺の小看板を束ねることができます。");
    } else if (kind === 'child') {
        customAlert("【小看板作成モード】\n地図上の小看板を置きたい場所を1回タップしてください。\nタップ後に登録ポップアップが開きます。");
    } else {
        customAlert("【看板作成モード】\n地図上の看板を置きたい場所を1回タップしてください。\nタップ後に【小看板】か【大看板】を選んで登録できます。");
    }
    if (typeof window.closeAdminRegPlusMenu_ === 'function') window.closeAdminRegPlusMenu_();
    if (typeof window.syncAdminRegPlusBtnState_ === 'function') window.syncAdminRegPlusBtnState_('marker');
};

window.startLocationPinMode_ = () => {
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
    const drawArea = document.getElementById('drawArea');
    if (drawArea) drawArea.style.display = 'none';
    customDrawingMode = 'location';
    clearCustomDrawing();
    setFudeVisibility(false);
    map.setOptions({ draggable: true, draggableCursor: pinCursor });
    if (typeof updateMarkerLabels === 'function') updateMarkerLabels();
    const legendDiv = document.getElementById('adminLegendUI');
    if (legendDiv) legendDiv.style.display = 'none';
    customAlert("【拠点登録モード】\n地図上の拠点にしたい場所を1回タップしてください。\nタップ後に、拠点名の登録画面が開きます。");
    if (typeof window.closeAdminRegPlusMenu_ === 'function') window.closeAdminRegPlusMenu_();
    if (typeof window.syncAdminRegPlusBtnState_ === 'function') window.syncAdminRegPlusBtnState_('location');
};

window.startPlacePinMode_ = () => {
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
    const drawArea = document.getElementById('drawArea');
    if (drawArea) drawArea.style.display = 'none';
    customDrawingMode = 'place';
    clearCustomDrawing();
    setFudeVisibility(false);
    map.setOptions({ draggable: true, draggableCursor: pinCursor });
    if (typeof updateMarkerLabels === 'function') updateMarkerLabels();
    const legendDiv = document.getElementById('adminLegendUI');
    if (legendDiv) legendDiv.style.display = 'none';
    customAlert("【地点登録モード】\n出荷先の店舗や、作業で使う場所の目印にしたい地点を1回タップしてください。\n看板や拠点とは別に登録されます。");
    if (typeof window.closeAdminRegPlusMenu_ === 'function') window.closeAdminRegPlusMenu_();
    if (typeof window.syncAdminRegPlusBtnState_ === 'function') window.syncAdminRegPlusBtnState_('place');
};

window.closeAdminRegPlusMenu_ = () => {
    const menu = document.getElementById('adminRegPlusMenu');
    if (menu) menu.style.display = 'none';
};

window.toggleAdminRegPlusMenu_ = (ev) => {
    if (ev) {
        try { ev.preventDefault(); ev.stopPropagation(); } catch (e) { }
    }
    const menu = document.getElementById('adminRegPlusMenu');
    if (!menu) return;
    const open = menu.style.display === 'none' || !menu.style.display;
    menu.style.display = open ? 'flex' : 'none';
};

window.pickAdminRegPlus_ = (kind) => {
    window.closeAdminRegPlusMenu_();
    if (kind === 'draw') {
        const btn = document.getElementById('btnDrawMode');
        if (btn) btn.click();
    } else if (kind === 'marker_parent') {
        if (typeof window.startMarkerKindMode_ === 'function') window.startMarkerKindMode_('parent');
        else {
            const btn = document.getElementById('btnMarkerMode');
            if (btn) btn.click();
        }
    } else if (kind === 'marker_child') {
        if (typeof window.startMarkerKindMode_ === 'function') window.startMarkerKindMode_('child');
        else {
            const btn = document.getElementById('btnMarkerMode');
            if (btn) btn.click();
        }
    } else if (kind === 'marker') {
        const btn = document.getElementById('btnMarkerMode');
        if (btn) btn.click();
    } else if (kind === 'location') {
        if (typeof window.startLocationPinMode_ === 'function') window.startLocationPinMode_();
    } else if (kind === 'place') {
        if (typeof window.startPlacePinMode_ === 'function') window.startPlacePinMode_();
    } else if (kind === 'member') {
        window._equipmentManageActive = false;
        currentActiveMasterType = 'member';
        if (typeof window.openMasterModal === 'function') window.openMasterModal();
    } else if (kind === 'viewpoint') {
        if (typeof window.startViewpointPickMode_ === 'function') window.startViewpointPickMode_();
    } else if (kind === 'machineReg' || kind === 'vehicleReg' || kind === 'toolReg') {
        window._equipmentOpenedFromMaster = false;
        const tab = kind === 'vehicleReg' ? 'vehicle' : (kind === 'toolReg' ? 'tool' : 'machine');
        if (typeof window.openEquipmentManageModal === 'function') window.openEquipmentManageModal(tab);
    } else if (kind === 'mapUrlBatch') {
        if (typeof window.openMapUrlBatchModal === 'function') window.openMapUrlBatchModal();
    } else if (kind === 'batchDelete') {
        if (typeof window.openBatchDeleteModal === 'function') window.openBatchDeleteModal();
    }
};

window.syncAdminRegPlusBtnState_ = (mode) => {
    const plus = document.getElementById('btnAdminRegPlus');
    if (!plus) return;
    plus.classList.remove('is-reg-active', 'active');
    plus.textContent = '＋';
    if (mode === 'draw') {
        plus.classList.add('is-reg-active');
        plus.title = '圃場登録中';
    } else if (mode === 'marker') {
        plus.classList.add('is-reg-active');
        plus.title = '看板登録中';
    } else if (mode === 'location') {
        plus.classList.add('is-reg-active');
        plus.title = '拠点登録中';
    } else if (mode === 'place') {
        plus.classList.add('is-reg-active');
        plus.title = '地点登録中';
    } else {
        plus.title = '登録';
    }
};

// ====== 🔗 共有GoogleマップURL 一括登録ツール ======
function getFieldCenterForBatch_(p) {
    if (!p) return null;
    if (p.polygon && typeof p.polygon.getPath === 'function' && window.google && google.maps) {
        try {
            const b = new google.maps.LatLngBounds();
            p.polygon.getPath().forEach(pt => b.extend(pt));
            const c = b.getCenter();
            if (c) return { lat: c.lat(), lng: c.lng() };
        } catch (e) { }
    }
    if (Array.isArray(p.coords) && p.coords.length > 0) {
        let latSum = 0, lngSum = 0, n = 0;
        p.coords.forEach(pt => {
            const pla = (typeof pt.lat === 'function') ? pt.lat() : parseFloat(pt.lat);
            const pln = (typeof pt.lng === 'function') ? pt.lng() : parseFloat(pt.lng);
            if (!isNaN(pla) && !isNaN(pln)) { latSum += pla; lngSum += pln; n++; }
        });
        if (n > 0) return { lat: latSum / n, lng: lngSum / n };
    }
    return null;
}

function extractHttpUrlFromText_(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const m = s.match(/https?:\/\/[^\s"'<>]+/i);
    return m ? m[0] : s;
}

function updateMapUrlBatchProgress_() {
    const el = document.getElementById('mapUrlBatchProgress');
    if (!el) return;
    const fields = Object.values(loadedPolygons || {}).filter(p => p && !p.isMarker);
    const done = fields.filter(p => !!String(p.googleMapsUrl || '').trim()).length;
    el.textContent = `登録済: ${done} / 全 ${fields.length} 件（残り ${Math.max(0, fields.length - done)} 件）`;
}

window.openMapUrlBatchModal = function () {
    const modal = document.getElementById('mapUrlBatchModal');
    if (!modal) return;
    const locSel = document.getElementById('mapUrlBatchLoc');
    if (locSel) {
        const cur = locSel.value || '';
        const locs = Array.from(new Set(
            Object.values(loadedPolygons || {})
                .filter(p => p && !p.isMarker && p.location)
                .map(p => String(p.location).trim())
                .filter(Boolean)
        )).sort();
        locSel.innerHTML = '<option value="">すべての拠点</option>' + locs.map(l => `<option value="${l.replace(/"/g, '&quot;')}">${l}</option>`).join('');
        if (cur && locs.includes(cur)) locSel.value = cur;
    }
    modal.style.display = 'flex';
    window.renderMapUrlBatchList();
};

window.closeMapUrlBatchModal = function () {
    const modal = document.getElementById('mapUrlBatchModal');
    if (modal) modal.style.display = 'none';
};

window.openFieldInGoogleMapsForBatch_ = function (fieldId) {
    const p = loadedPolygons[fieldId];
    const c = getFieldCenterForBatch_(p);
    if (!c) {
        customAlert('この圃場の座標が見つかりません。');
        return;
    }
    const url = `https://www.google.com/maps/search/?api=1&query=${c.lat.toFixed(6)},${c.lng.toFixed(6)}`;
    window.open(url, '_blank', 'noopener');
};

window.saveMapUrlBatchRow_ = async function (fieldId, overrideText) {
    const p = loadedPolygons[fieldId];
    if (!p) return;
    const inp = document.getElementById('mapUrlBatchInp_' + fieldId);
    const statusEl = document.getElementById('mapUrlBatchSt_' + fieldId);
    const raw = (overrideText !== undefined) ? overrideText : (inp ? inp.value : '');
    const url = extractHttpUrlFromText_(raw);
    if (url && !/^https?:\/\//i.test(url)) {
        customAlert('http:// または https:// で始まるURLを入力してください。');
        return;
    }
    if (inp) inp.value = url;
    p.googleMapsUrl = url;
    if (statusEl) {
        statusEl.textContent = '⏳ 保存中...';
        statusEl.style.color = '#E65100';
    }
    const ok = await syncUpdatePolygon_(p, { googleMapsUrl: url });
    updateMapUrlBatchProgress_();
    if (statusEl) {
        if (ok) {
            statusEl.textContent = url ? '✅ 登録済' : '未登録';
            statusEl.style.color = url ? '#2E7D32' : '#888';
        } else {
            statusEl.textContent = '⚠️ 同期待ち';
            statusEl.style.color = '#E65100';
        }
    }
    showAdminSyncToast(url ? `✅ 「${p.name}」のURLを保存しました` : `「${p.name}」のURLをクリアしました`, 'ok');
};

window.pasteAndSaveMapUrlBatchRow_ = async function (fieldId) {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
        customAlert('このブラウザではワンタップ貼付が使えません。入力欄に長押し等で貼り付けて「保存」を押してください。');
        return;
    }
    try {
        const text = await navigator.clipboard.readText();
        const url = extractHttpUrlFromText_(text);
        if (!url || !/^https?:\/\//i.test(url)) {
            customAlert('クリップボードにURLが見つかりませんでした。\nGoogleマップで「共有 → リンクをコピー」をしてからもう一度お試しください。');
            return;
        }
        await window.saveMapUrlBatchRow_(fieldId, url);
    } catch (e) {
        customAlert('クリップボードの読み取りが許可されませんでした。入力欄に貼り付けて「保存」を押してください。');
    }
};

window.renderMapUrlBatchList = function () {
    updateMapUrlBatchProgress_();
    const listEl = document.getElementById('mapUrlBatchList');
    if (!listEl) return;
    const locFilter = (document.getElementById('mapUrlBatchLoc') || {}).value || '';
    const modeFilter = (document.getElementById('mapUrlBatchFilter') || {}).value || 'unregistered';
    const kw = String((document.getElementById('mapUrlBatchSearch') || {}).value || '').trim().toLowerCase();

    const fields = Object.values(loadedPolygons || {})
        .filter(p => p && !p.isMarker)
        .filter(p => !locFilter || String(p.location || '').trim() === locFilter)
        .filter(p => {
            const hasUrl = !!String(p.googleMapsUrl || '').trim();
            if (modeFilter === 'unregistered') return !hasUrl;
            if (modeFilter === 'registered') return hasUrl;
            return true;
        })
        .filter(p => !kw || String(p.name || '').toLowerCase().includes(kw) || String(p.location || '').toLowerCase().includes(kw))
        .sort((a, b) => String(a.location || '').localeCompare(String(b.location || ''), 'ja') || String(a.name || '').localeCompare(String(b.name || ''), 'ja'));

    if (!fields.length) {
        listEl.innerHTML = '<div style="text-align:center; padding:32px 12px; color:#777; font-size:13px;">該当する圃場がありません。</div>';
        return;
    }

    listEl.innerHTML = fields.map(p => {
        const url = String(p.googleMapsUrl || '').trim();
        const areaNum = parseFloat(p.area) || 0;
        const areaStr = areaNum > 0 ? `${Math.round(areaNum * 10) / 10}a` : '';
        const meta = [p.location || '拠点未設定', areaStr].filter(Boolean).join(' / ');
        const escId = String(p.id).replace(/'/g, "\\'");
        const escUrl = url.replace(/"/g, '&quot;');
        return `
          <div style="background:#fff; border:1px solid #e0d6d0; border-radius:10px; padding:10px 12px; margin-bottom:10px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
              <div>
                <div style="font-weight:bold; font-size:14px; color:#3E2723;">${p.name || '圃場'}</div>
                <div style="font-size:11px; color:#777;">${meta}</div>
              </div>
              <span id="mapUrlBatchSt_${p.id}" style="font-size:12px; font-weight:bold; color:${url ? '#2E7D32' : '#888'}; white-space:nowrap;">${url ? '✅ 登録済' : '未登録'}</span>
            </div>
            <div style="display:flex; gap:6px; margin-bottom:6px; flex-wrap:wrap;">
              <button type="button" onclick="openFieldInGoogleMapsForBatch_('${escId}')" style="flex:1; min-width:140px; padding:8px; border:none; border-radius:6px; background:#1565C0; color:#fff; font-weight:bold; font-size:12px; cursor:pointer;">🗺️ Googleマップで開く</button>
              <button type="button" onclick="pasteAndSaveMapUrlBatchRow_('${escId}')" style="flex:1; min-width:140px; padding:8px; border:none; border-radius:6px; background:#2E7D32; color:#fff; font-weight:bold; font-size:12px; cursor:pointer;">📋 貼付して保存</button>
            </div>
            <div style="display:flex; gap:6px; align-items:center;">
              <input type="url" id="mapUrlBatchInp_${p.id}" value="${escUrl}" placeholder="https://maps.app.goo.gl/..."
                onpaste="setTimeout(() => saveMapUrlBatchRow_('${escId}'), 80)"
                style="flex:1; padding:7px 9px; border:1px solid #ccc; border-radius:6px; font-size:12px; min-width:0;">
              <button type="button" onclick="saveMapUrlBatchRow_('${escId}')" style="padding:7px 12px; border:none; border-radius:6px; background:#5D4037; color:#fff; font-weight:bold; font-size:12px; cursor:pointer; white-space:nowrap;">保存</button>
            </div>
          </div>
        `;
    }).join('');
};

// メニュー外タップで閉じる
document.addEventListener('click', (e) => {
    const wrap = document.getElementById('adminRegPlusWrap');
    const menu = document.getElementById('adminRegPlusMenu');
    if (!wrap || !menu || menu.style.display === 'none') return;
    if (wrap.contains(e.target)) return;
    window.closeAdminRegPlusMenu_();
});

// ====================================================
// 🔭 視野地点登録・管理 (拠点別 Viewpoint / Camera Bookmark)
//   1) 照準モード：地図を動かして「この視野を登録」
//   2) 登録フォーム：所属拠点（ログイン拠点）・地点名（住所）自動入力
//   3) ズーム調整モード：ドラッグ不可・ズームのみ → 決定で倍率反映
// ====================================================
window._vpDraft = null;
window._viewpointFilterLoc = null;
window._vpFilterManual = false;
window._vpLastMutatedAt = 0;
window._vpMode = null; // 'pick' | 'zoom' | null
window._vpListeners = [];
window._vpSavedMapOpts = null;

const vpEsc_ = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function vpNormIdentity_(s) {
    return String(s == null ? '' : s).replace(/[\s\u3000]+/g, '').toLowerCase();
}

function vpMatchLocationOption_(rawLoc, locs) {
    const raw = String(rawLoc || '').trim();
    if (!raw) return '';
    const list = Array.isArray(locs) && locs.length ? locs.filter(Boolean) : (pdlLocations || []).filter(Boolean);
    if (!list.length) return raw.split(/[・,、\/｜|]+/)[0].trim() || raw;
    if (list.includes(raw)) return raw;
    const rawNorm = vpNormIdentity_(raw);
    const exactNormHit = list.find(l => vpNormIdentity_(l) === rawNorm);
    if (exactNormHit) return exactNormHit;
    const primaryTokens = raw.split(/[・,、\/｜|]+/).map(s => String(s || '').trim()).filter(Boolean);
    for (let i = 0; i < primaryTokens.length; i++) {
        if (list.includes(primaryTokens[i])) return primaryTokens[i];
        const pNorm = vpNormIdentity_(primaryTokens[i]);
        if (!pNorm) continue;
        const pHit = list.find(l => vpNormIdentity_(l) === pNorm);
        if (pHit) return pHit;
    }
    const tokens = raw.split(/[・,、\/｜|\s\u3000]+/).map(s => String(s || '').trim()).filter(Boolean);
    for (let i = 0; i < tokens.length; i++) {
        if (list.includes(tokens[i])) return tokens[i];
    }
    for (let i = 0; i < tokens.length; i++) {
        const tokNorm = vpNormIdentity_(tokens[i]);
        if (!tokNorm) continue;
        const normHit = list.find(l => vpNormIdentity_(l) === tokNorm);
        if (normHit) return normHit;
    }
    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        const tokNorm = vpNormIdentity_(tok);
        const hit = list.find(l => {
            const ln = vpNormIdentity_(l);
            return l.indexOf(tok) >= 0 || tok.indexOf(l) >= 0 || (tokNorm && ln && (ln.indexOf(tokNorm) >= 0 || tokNorm.indexOf(ln) >= 0));
        });
        if (hit) return hit;
    }
    return tokens[0] || raw;
}

function vpCollectAccountDisplayNames_() {
    const out = [
        typeof currentUser !== 'undefined' ? currentUser : '',
        localStorage.getItem('pMapAdminName'),
        localStorage.getItem('passionMapUserName')
    ];
    try {
        document.querySelectorAll('[data-account-name]').forEach(el => {
            const t = String(el && el.textContent ? el.textContent : '').trim();
            if (t && t !== 'マイページ' && t !== 'アカウント') out.push(t);
        });
    } catch (e) { }
    return out.map(s => String(s || '').trim()).filter(Boolean);
}

function vpResolveRawAccountLoc_() {
    const ids = [
        localStorage.getItem('passionMapUserId'),
        localStorage.getItem('pMapAdminId'),
        document.getElementById('loginId') ? document.getElementById('loginId').value : ''
    ].map(s => String(s || '').trim()).filter(Boolean);
    const names = vpCollectAccountDisplayNames_();
    const idNorms = ids.map(vpNormIdentity_).filter(Boolean);
    const nameNorms = names.map(vpNormIdentity_).filter(Boolean);

    const findInList_ = (arr) => {
        if (!Array.isArray(arr) || !arr.length) return '';
        const hit = arr.find(u => {
            if (!u) return false;
            const uid = String(u.userId || '').trim();
            const uname = String(u.userName || u.name || '').trim();
            const uidNorm = vpNormIdentity_(uid);
            const unameNorm = vpNormIdentity_(uname);
            return (uid && (ids.includes(uid) || names.includes(uid) || idNorms.includes(uidNorm) || nameNorms.includes(uidNorm)))
                || (uname && (names.includes(uname) || ids.includes(uname) || nameNorms.includes(unameNorm) || idNorms.includes(unameNorm)));
        });
        return (hit && String(hit.location || '').trim()) ? String(hit.location || '').trim() : '';
    };

    // 1. 最新のオンメモリ一覧（getInitData / listUsersForAdmin 反映済み）を最優先
    const liveSources = [];
    if (Array.isArray(window.pdlUserLocations)) liveSources.push(window.pdlUserLocations);
    if (Array.isArray(window._userRoleManageUsers)) liveSources.push(window._userRoleManageUsers);
    for (let s = 0; s < liveSources.length; s++) {
        const loc = findInList_(liveSources[s]);
        if (loc) {
            try { localStorage.setItem('passionMapUserLocation', loc); } catch (e) { }
            return loc;
        }
    }

    // 2. ログイン時・管理操作時に保存された localStorage を優先（古い initData キャッシュより優先）
    const storedLoc = String(localStorage.getItem('passionMapUserLocation') || '').trim();
    if (storedLoc) return storedLoc;

    // 3. フォールバックとして localStorage キャッシュ内の名簿を参照
    const cacheKeys = ['pMapAdminInitData', 'passionMapInitData', 'passionMapScheduleData'];
    for (let k = 0; k < cacheKeys.length; k++) {
        try {
            const c = JSON.parse(localStorage.getItem(cacheKeys[k]) || '{}');
            if (c && c.pdl && Array.isArray(c.pdl.userLocations)) {
                const loc = findInList_(c.pdl.userLocations);
                if (loc) {
                    try { localStorage.setItem('passionMapUserLocation', loc); } catch (e) { }
                    return loc;
                }
            }
        } catch (e) { }
    }
    return '';
}

const vpUserLoc_ = () => {
    const raw = vpResolveRawAccountLoc_();
    return vpMatchLocationOption_(raw, pdlLocations);
};
window.vpUserLoc_ = vpUserLoc_;

function vpApplyResolvedAccountLocToOpenForm_(loc, opts) {
    opts = opts || {};
    const sel = document.getElementById('vpInputLocation');
    const locs = (pdlLocations || []).filter(Boolean);
    if (sel && locs.length) {
        const existingVals = new Set(Array.from(sel.options).map(o => o.value));
        locs.forEach(l => {
            if (!existingVals.has(l)) {
                const opt = document.createElement('option');
                opt.value = l;
                opt.textContent = l;
                sel.appendChild(opt);
                existingVals.add(l);
            }
        });
    }

    const matched = vpMatchLocationOption_(loc, locs);
    const badgeEl = document.getElementById('vpUserLocBadge');
    if (!matched) {
        if (opts.checkedServer && badgeEl) {
            badgeEl.textContent = '（アカウントの所属拠点が未設定）';
            badgeEl.style.color = '#888';
            badgeEl.style.display = 'inline';
        }
        return;
    }

    if (badgeEl) {
        badgeEl.textContent = `（ログイン拠点: ${matched}）`;
        badgeEl.style.color = '#7E57C2';
        badgeEl.style.display = 'inline';
    }
    const d = window._vpDraft;
    const manual = (sel && sel.dataset.autoLoc === '0') || (d && d.locationManual);
    if (manual) return;
    if (d) d.location = matched;
    if (!sel) return;
    const hasOpt = Array.from(sel.options).some(o => o.value === matched);
    if (!hasOpt) {
        const opt = document.createElement('option');
        opt.value = matched;
        opt.textContent = matched;
        sel.appendChild(opt);
    }
    sel.value = matched;
}

window.vpEnsureAccountLocationLoaded_ = async function () {
    const existing = vpUserLoc_();
    if (existing) {
        vpApplyResolvedAccountLocToOpenForm_(existing);
        return existing;
    }
    if (window._vpLocFetchInFlight) return window._vpLocFetchInFlight;
    const id = String(
        localStorage.getItem('passionMapUserId')
        || localStorage.getItem('pMapAdminId')
        || (document.getElementById('loginId') ? document.getElementById('loginId').value : '')
        || ''
    ).trim();
    const uname = vpCollectAccountDisplayNames_()[0] || '';
    const pw = String(
        localStorage.getItem('passionMapUserPw')
        || localStorage.getItem('pMapAdminPw')
        || (document.getElementById('loginPw') ? document.getElementById('loginPw').value : '')
        || ''
    );
    if (typeof callGAS !== 'function') return '';

    window._vpLocFetchInFlight = (async () => {
        // 1) Supabase JWT / ID・氏名ベース（Google/LINEログイン等のパスワード無しセッションにも対応）
        try {
            const accRes = await callGAS('getAccountLocation', { userId: id, userName: uname }, 1, { timeoutMs: 15000 });
            if (accRes && accRes.success) {
                if (Array.isArray(accRes.locations) && accRes.locations.length && (!Array.isArray(pdlLocations) || !pdlLocations.length)) {
                    pdlLocations = accRes.locations.slice();
                }
                if (Array.isArray(accRes.userLocations) && accRes.userLocations.length) {
                    window.pdlUserLocations = accRes.userLocations;
                }
                const loc = String(accRes.location || '').trim() || vpResolveRawAccountLoc_();
                if (loc) {
                    try { localStorage.setItem('passionMapUserLocation', loc); } catch (e) { }
                    vpApplyResolvedAccountLocToOpenForm_(loc);
                    return vpMatchLocationOption_(loc, pdlLocations) || loc;
                }
                if (accRes.matched) {
                    vpApplyResolvedAccountLocToOpenForm_('', { checkedServer: true });
                    return '';
                }
            }
        } catch (e) { }

        // 2) listUsersForAdmin（Bearer トークン認証対応のためパスワード無しでも動作）
        try {
            const listRes = await callGAS('listUsersForAdmin', { adminUserId: id, adminPassword: pw }, 1, { timeoutMs: 15000 });
            if (listRes && listRes.success && Array.isArray(listRes.users)) {
                if (Array.isArray(listRes.locations) && listRes.locations.length && (!Array.isArray(pdlLocations) || !pdlLocations.length)) {
                    pdlLocations = listRes.locations.slice();
                }
                window._userRoleManageUsers = listRes.users;
                const loc = vpUserLoc_();
                if (loc) {
                    vpApplyResolvedAccountLocToOpenForm_(loc);
                    return loc;
                }
            }
        } catch (e) { }

        // 3) GAS 緊急モード等のフォールバック（ID/PW がある場合）
        if (id && pw) {
            try {
                const curOrg = (window.PassionMapOrg && window.PassionMapOrg.getCurrentOrgSlug) ? window.PassionMapOrg.getCurrentOrgSlug() : 'default';
                const loginRes = await callGAS('login', { orgId: curOrg, userId: id, password: pw }, 1, { timeoutMs: 20000 });
                if (loginRes && loginRes.success && String(loginRes.location || '').trim()) {
                    const loc = String(loginRes.location || '').trim();
                    try { localStorage.setItem('passionMapUserLocation', loc); } catch (e) { }
                    vpApplyResolvedAccountLocToOpenForm_(loc);
                    return vpMatchLocationOption_(loc, pdlLocations) || loc;
                }
            } catch (e) { }
        }

        vpApplyResolvedAccountLocToOpenForm_('', { checkedServer: true });
        return '';
    })().finally(() => {
        window._vpLocFetchInFlight = null;
    });
    return window._vpLocFetchInFlight;
};

function vpClearListeners_() {
    (window._vpListeners || []).forEach(l => { try { google.maps.event.removeListener(l); } catch (e) { } });
    window._vpListeners = [];
}

function vpEnsureCrosshair_() {
    if (!map || typeof map.getDiv !== 'function') return null;
    let el = document.getElementById('vpCrosshair');
    if (!el) {
        el = document.createElement('div');
        el.id = 'vpCrosshair';
        el.style.cssText = 'position:absolute; left:50%; top:50%; width:56px; height:56px; transform:translate(-50%,-50%); pointer-events:none; z-index:5;';
        el.innerHTML = `
          <svg width="56" height="56" viewBox="0 0 56 56" style="filter:drop-shadow(0 0 2px rgba(0,0,0,0.8));">
            <circle cx="28" cy="28" r="15" fill="none" stroke="#fff" stroke-width="2.5"/>
            <circle cx="28" cy="28" r="15" fill="none" stroke="#7E57C2" stroke-width="1.2"/>
            <line x1="28" y1="2" x2="28" y2="18" stroke="#fff" stroke-width="2.5"/>
            <line x1="28" y1="38" x2="28" y2="54" stroke="#fff" stroke-width="2.5"/>
            <line x1="2" y1="28" x2="18" y2="28" stroke="#fff" stroke-width="2.5"/>
            <line x1="38" y1="28" x2="54" y2="28" stroke="#fff" stroke-width="2.5"/>
            <circle cx="28" cy="28" r="2.5" fill="#FF5252" stroke="#fff" stroke-width="1"/>
          </svg>`;
        map.getDiv().appendChild(el);
    }
    el.style.display = 'block';
    return el;
}

function vpHideCrosshair_() {
    const el = document.getElementById('vpCrosshair');
    if (el) el.style.display = 'none';
}

function vpEnsureBar_() {
    let bar = document.getElementById('vpModeBar');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'vpModeBar';
        bar.style.cssText = 'position:fixed; left:50%; transform:translateX(-50%); bottom:max(16px, calc(env(safe-area-inset-bottom, 0px) + 16px)); z-index:9000; background:rgba(30,20,50,0.94); color:#fff; border-radius:14px; padding:10px 12px; box-shadow:0 6px 24px rgba(0,0,0,0.4); width:min(94vw, 460px); box-sizing:border-box;';
        document.body.appendChild(bar);
    }
    bar.style.display = 'block';
    return bar;
}

function vpHideBar_() {
    const bar = document.getElementById('vpModeBar');
    if (bar) bar.style.display = 'none';
}

function vpSetFabHidden_(hidden) {
    const wrap = document.getElementById('adminRegPlusWrap');
    if (wrap) wrap.style.visibility = hidden ? 'hidden' : '';
}

function vpExitMapModes_() {
    vpClearListeners_();
    vpHideCrosshair_();
    vpHideBar_();
    vpSetFabHidden_(false);
    if (window._vpSavedMapOpts && map) {
        try { map.setOptions(window._vpSavedMapOpts); } catch (e) { }
    }
    window._vpSavedMapOpts = null;
    window._vpMode = null;
    if (typeof window.syncAdminRegPlusBtnState_ === 'function') window.syncAdminRegPlusBtnState_('view');
}

// ---------- 1) 照準モード ----------
window.startViewpointPickMode_ = (opts) => {
    if (typeof map === 'undefined' || !map) { customAlert('地図が準備できていません'); return; }
    opts = opts || {};
    if (typeof window.vpEnsureAccountLocationLoaded_ === 'function') {
        try { window.vpEnsureAccountLocationLoaded_(); } catch (e) { }
    }
    window.closeViewpointManageModal(true);
    if (typeof window.closeAdminRegPlusMenu_ === 'function') window.closeAdminRegPlusMenu_();
    vpClearListeners_();
    if (window._vpSavedMapOpts) { try { map.setOptions(window._vpSavedMapOpts); } catch (e) { } window._vpSavedMapOpts = null; }

    // 編集時の地点選び直しは元の位置から
    if (opts.keepDraft && window._vpDraft && isFinite(window._vpDraft.lat)) {
        map.setCenter({ lat: Number(window._vpDraft.lat), lng: Number(window._vpDraft.lng) });
        if (window._vpDraft.zoom) map.setZoom(Number(window._vpDraft.zoom));
    } else if (!opts.keepDraft) {
        window._vpDraft = null;
    }

    window._vpMode = 'pick';
    try { map.setOptions({ draggable: true }); } catch (e) { }
    vpEnsureCrosshair_();
    vpSetFabHidden_(true);
    if (typeof window.syncAdminRegPlusBtnState_ === 'function') window.syncAdminRegPlusBtnState_('location');

    const count = (window.pdlViewpoints || []).length;
    const bar = vpEnsureBar_();
    bar.innerHTML = `
      <div style="font-size:13px; font-weight:bold; color:#D1C4E9; margin-bottom:8px; text-align:center;">
        🔭 地図を動かして、照準を登録したい視野の中心に合わせてください
      </div>
      <div style="display:flex; gap:8px;">
        <button type="button" onclick="window.cancelViewpointMode_()"
          style="flex:0 0 auto; background:#424242; color:#fff; border:none; border-radius:10px; padding:10px 12px; font-size:13px; font-weight:bold; cursor:pointer;">✕ 閉じる</button>
        <button type="button" id="btnVpPickList" onclick="window.openViewpointListModal()"
          style="flex:0 0 auto; background:#5E35B1; color:#fff; border:1px solid #9575CD; border-radius:10px; padding:10px 12px; font-size:13px; font-weight:bold; cursor:pointer;">📋 一覧(${count})</button>
        <button type="button" onclick="window.confirmViewpointPick_()"
          style="flex:1; background:#7C4DFF; color:#fff; border:none; border-radius:10px; padding:10px 12px; font-size:14px; font-weight:bold; cursor:pointer; box-shadow:0 2px 8px rgba(124,77,255,0.5);">✅ この視野を登録</button>
      </div>`;
    if (typeof callGAS === 'function') {
        const fetchStartedAt = Date.now();
        callGAS('getViewpoints', {}, 1, { timeoutMs: 15000 }).then(res => {
            if (window._vpLastMutatedAt && fetchStartedAt < window._vpLastMutatedAt) return;
            if (res && res.success && Array.isArray(res.viewpoints)) {
                window.pdlViewpoints = res.viewpoints;
                try { persistAdminInitCache_(); } catch (e) { }
                const listBtn = document.getElementById('btnVpPickList');
                if (listBtn && window._vpMode === 'pick') {
                    listBtn.textContent = `📋 一覧(${res.viewpoints.length})`;
                }
            }
        }).catch(() => { });
    }
};

window.cancelViewpointMode_ = () => {
    vpExitMapModes_();
    window._vpDraft = null;
};

// 画面に映っている圃場（畑）のうち、中心(lat,lng)に一番近い畑の名前＋「周辺」を返す
function vpFindNearestVisibleFieldName_(lat, lng) {
    try {
        const mapBounds = (typeof map !== 'undefined' && map && typeof map.getBounds === 'function') ? map.getBounds() : null;
        const centerLatLng = (typeof google !== 'undefined' && google.maps && google.maps.LatLng)
            ? new google.maps.LatLng(lat, lng) : null;
        const cosLat = Math.cos((lat * Math.PI) / 180) || 1;

        // 1) loadedPolygons から畑ポリゴン候補を収集（未ロード時はキャッシュから補完）
        let candidates = Object.values((typeof loadedPolygons !== 'undefined' && loadedPolygons) ? loadedPolygons : {})
            .filter(p => p && !p.isMarker && String(p.name || '').trim() && Array.isArray(p.coords) && p.coords.length >= 3);

        if (candidates.length === 0 && typeof readAdminBootInitData_ === 'function') {
            const cached = readAdminBootInitData_();
            if (cached && Array.isArray(cached.polygons)) {
                candidates = cached.polygons.filter(p => p && !p.isMarker && String(p.name || '').trim() && Array.isArray(p.coords) && p.coords.length >= 3);
            }
        }
        if (candidates.length === 0) return '';

        // 点(lat,lng)と線分ABの最短距離二乗（緯度経度スケール補正付き）
        const distSqToSeg = (px, py, ax, ay, bx, by) => {
            const dx = (bx - ax) * cosLat;
            const dy = by - ay;
            const lenSq = dx * dx + dy * dy;
            let t = 0;
            if (lenSq > 0) {
                t = (((px - ax) * cosLat) * dx + (py - ay) * dy) / lenSq;
                t = Math.max(0, Math.min(1, t));
            }
            const cx = (ax - px) * cosLat + t * dx;
            const cy = (ay - py) + t * dy;
            return cx * cx + cy * cy;
        };

        let bestVisible = null;
        let bestVisibleDist = Infinity;
        let bestAny = null;
        let bestAnyDist = Infinity;

        for (const p of candidates) {
            const name = String(p.name || '').trim();
            if (!name) continue;
            const coords = p.coords;
            let sumLat = 0, sumLng = 0, validCount = 0;
            let inView = !mapBounds;
            let minEdgeDistSq = Infinity;

            const polyBounds = (typeof google !== 'undefined' && google.maps && google.maps.LatLngBounds)
                ? new google.maps.LatLngBounds() : null;

            for (let i = 0; i < coords.length; i++) {
                const pt = coords[i];
                const plat = Number(pt.lat);
                const plng = Number(pt.lng);
                if (isNaN(plat) || isNaN(plng)) continue;
                sumLat += plat;
                sumLng += plng;
                validCount++;
                if (polyBounds) polyBounds.extend({ lat: plat, lng: plng });

                const next = coords[(i + 1) % coords.length];
                const nlat = Number(next.lat);
                const nlng = Number(next.lng);
                if (!isNaN(nlat) && !isNaN(nlng)) {
                    const dSq = distSqToSeg(lng, lat, plng, plat, nlng, nlat);
                    if (dSq < minEdgeDistSq) minEdgeDistSq = dSq;
                } else {
                    const dLat = plat - lat;
                    const dLng = (plng - lng) * cosLat;
                    const dSq = dLat * dLat + dLng * dLng;
                    if (dSq < minEdgeDistSq) minEdgeDistSq = dSq;
                }
            }
            if (validCount === 0) continue;

            if (mapBounds && polyBounds) {
                try { inView = mapBounds.intersects(polyBounds); } catch (e) { inView = true; }
            }

            // ポリゴン内部に照準がある場合は距離0（最優先）
            let containsCenter = false;
            try {
                if (centerLatLng && p.polygon && google.maps.geometry && google.maps.geometry.poly) {
                    containsCenter = google.maps.geometry.poly.containsLocation(centerLatLng, p.polygon);
                }
            } catch (e) { }

            const cLat = sumLat / validCount;
            const cLng = sumLng / validCount;
            const centroidDistSq = (cLat - lat) * (cLat - lat) + ((cLng - lng) * cosLat) * ((cLng - lng) * cosLat);
            // ポリゴン内部なら0、それ以外は外周への最短距離を主指標にしつつ重心距離を加味
            const scoreDist = containsCenter ? 0 : (minEdgeDistSq * 0.85 + centroidDistSq * 0.15);

            if (inView && scoreDist < bestVisibleDist) {
                bestVisibleDist = scoreDist;
                bestVisible = name;
            }
            if (scoreDist < bestAnyDist) {
                bestAnyDist = scoreDist;
                bestAny = name;
            }
        }

        const chosen = bestVisible || bestAny || '';
        if (!chosen) return '';
        return chosen.endsWith('周辺') ? chosen : (chosen + '周辺');
    } catch (e) {
        return '';
    }
}

window.confirmViewpointPick_ = () => {
    const c = map.getCenter();
    if (!c) return;
    const lat = Number(c.lat().toFixed(7));
    const lng = Number(c.lng().toFixed(7));
    const prev = window._vpDraft;
    const isEdit = !!(prev && prev.id);
    const shouldAutoName = !prev || !prev.name || !!prev.nameAuto;
    const nearFieldName = shouldAutoName ? vpFindNearestVisibleFieldName_(lat, lng) : '';
    window._vpDraft = {
        id: isEdit ? prev.id : '',
        location: (prev && prev.locationManual) ? prev.location : (vpUserLoc_() || (prev && prev.location) || ''),
        name: shouldAutoName ? (nearFieldName || '') : (prev ? prev.name : ''),
        lat: lat,
        lng: lng,
        zoom: map.getZoom() || 16,
        nameAuto: shouldAutoName,
        sortOrder: prev ? prev.sortOrder : undefined
    };
    vpExitMapModes_();
    window.openViewpointFormModal_();
    if (window._vpDraft && !window._vpDraft.locationManual && typeof window.vpEnsureAccountLocationLoaded_ === 'function') {
        try { window.vpEnsureAccountLocationLoaded_(); } catch (e) { }
    }
    // 近くに畑が見つからなかった場合のみ住所で自動入力（末尾に「周辺」を付与）
    if (window._vpDraft.nameAuto && !nearFieldName) vpFillAddressName_(lat, lng);
};

/** 全体引き中の空き地タップから新規登録フォームを開く */
window.beginViewpointRegisterAt_ = (lat, lng, zoom) => {
    const nLat = Number(lat);
    const nLng = Number(lng);
    if (!isFinite(nLat) || !isFinite(nLng)) return;
    if (window.ViewpointPicker && typeof window.ViewpointPicker.close === 'function') {
        try { window.ViewpointPicker.close({ restoreView: false }); } catch (e) { }
    }
    vpExitMapModes_();
    const lat7 = Number(nLat.toFixed(7));
    const lng7 = Number(nLng.toFixed(7));
    const nearFieldName = vpFindNearestVisibleFieldName_(lat7, lng7);
    const defaultZoom = isFinite(Number(zoom)) ? Number(zoom) : 16;
    window._vpDraft = {
        id: '',
        location: vpUserLoc_() || '',
        name: nearFieldName || '',
        lat: lat7,
        lng: lng7,
        zoom: defaultZoom || 16,
        nameAuto: true
    };
    if (typeof map !== 'undefined' && map && typeof map.setCenter === 'function') {
        try {
            map.setCenter({ lat: lat7, lng: lng7 });
            map.setZoom(defaultZoom || 16);
        } catch (e) { }
    }
    window.openViewpointFormModal_();
    if (window._vpDraft && !window._vpDraft.locationManual && typeof window.vpEnsureAccountLocationLoaded_ === 'function') {
        try { window.vpEnsureAccountLocationLoaded_(); } catch (e) { }
    }
    if (window._vpDraft.nameAuto && !nearFieldName) vpFillAddressName_(lat7, lng7);
};

function vpFillAddressName_(lat, lng) {
    const draft = window._vpDraft;
    if (!draft) return;
    const nameEl = document.getElementById('vpInputName');
    if (nameEl) nameEl.placeholder = '📍 周辺の地点名を取得中...';
    try {
        new google.maps.Geocoder().geocode({ location: { lat: lat, lng: lng } }, (results, status) => {
            const cur = window._vpDraft;
            if (!cur || cur.lat !== lat || cur.lng !== lng) return;
            const el = document.getElementById('vpInputName');
            if (status === 'OK' && results && results.length) {
                const r = results.find(x => !x.types.includes('plus_code')) || results[0];
                let addr = String(r.formatted_address || '')
                    .replace(/^日本、/, '').replace(/〒\d{3}-\d{4}\s?/, '').replace(/^[A-Z0-9\+]+\s/, '').trim();
                if (addr && !addr.endsWith('周辺')) addr += '周辺';
                // ユーザーが既に手入力していたら上書きしない
                if (el && (!el.value || el.dataset.auto === '1')) {
                    el.value = addr;
                    el.dataset.auto = '1';
                    cur.name = addr;
                    cur.nameAuto = true;
                }
                if (el) el.placeholder = '地点名を入力';
            } else if (el) {
                el.placeholder = '地点名を入力';
            }
        });
    } catch (e) {
        if (nameEl) nameEl.placeholder = '地点名を入力';
    }
}

// ---------- 2) 登録フォーム ----------
function vpReadFormToDraft_() {
    const d = window._vpDraft;
    if (!d) return;
    const locEl = document.getElementById('vpInputLocation');
    const nameEl = document.getElementById('vpInputName');
    if (locEl) {
        d.location = String(locEl.value || '').trim();
        d.locationManual = locEl.dataset.autoLoc === '0';
    }
    if (nameEl) {
        d.name = String(nameEl.value || '').trim();
        d.nameAuto = nameEl.dataset.auto === '1';
    }
}

window.openViewpointFormModal_ = () => {
    const modal = document.getElementById('viewpointManageModal');
    const body = document.getElementById('viewpointManageBody');
    const d = window._vpDraft;
    if (!modal || !body || !d) return;
    const titleEl = document.getElementById('viewpointManageTitle');
    if (titleEl) titleEl.textContent = d.id ? '✏️ 視野地点の編集' : '🔭 視野地点の登録';
    modal.style.display = 'flex';

    const locs = (pdlLocations || []).filter(Boolean);
    const userLoc = vpUserLoc_();
    if (userLoc && d.locationManual !== true) {
        d.location = vpMatchLocationOption_(userLoc, locs) || userLoc;
    } else if (d.location) {
        d.location = vpMatchLocationOption_(d.location, locs);
    }
    if (d.location && !locs.includes(d.location)) locs.unshift(d.location);

    const badgeText = userLoc
        ? `（ログイン拠点: ${vpEsc_(userLoc)}）`
        : (d.locationManual !== true ? '（ログイン拠点を確認中...）' : '');
    const badgeColor = userLoc ? '#7E57C2' : '#888';
    const badgeDisplay = badgeText ? 'inline' : 'none';

    body.innerHTML = `
    <div style="background:#fff; border-radius:10px; padding:16px; border:1px solid #e0e0e0; box-shadow:0 2px 8px rgba(0,0,0,0.06);">
      <label style="display:block; font-size:12px; font-weight:bold; color:#555; margin-bottom:4px;">
        所属拠点 <span id="vpUserLocBadge" style="font-weight:normal; color:${badgeColor}; display:${badgeDisplay};">${badgeText}</span>
      </label>
      <select id="vpInputLocation" data-auto-loc="${d.locationManual ? '0' : '1'}" onchange="this.dataset.autoLoc='0'"
        style="width:100%; padding:10px; border:1px solid #ccc; border-radius:8px; font-size:15px; box-sizing:border-box; margin-bottom:14px;">
        <option value="">(拠点なし / 全社共通)</option>
        ${locs.map(l => `<option value="${vpEsc_(l)}" ${l === d.location ? 'selected' : ''}>${vpEsc_(l)}</option>`).join('')}
      </select>

      <label style="display:block; font-size:12px; font-weight:bold; color:#555; margin-bottom:4px;">
        地点名 <span style="color:red;">*</span> <span style="font-weight:normal; color:#888;">（中心に近い畑名＋周辺を自動入力・書き換え可）</span>
      </label>
      <input type="text" id="vpInputName" value="${vpEsc_(d.name)}" data-auto="${d.nameAuto ? '1' : '0'}" placeholder="地点名を入力"
        oninput="this.dataset.auto='0'"
        style="width:100%; padding:10px; border:1px solid #ccc; border-radius:8px; font-size:15px; box-sizing:border-box; margin-bottom:14px;">

      <label style="display:block; font-size:12px; font-weight:bold; color:#555; margin-bottom:4px;">ズーム倍率</label>
      <div style="display:flex; align-items:center; gap:10px; margin-bottom:18px;">
        <div style="flex:1; background:#F3E5F5; border:1px solid #CE93D8; border-radius:8px; padding:9px 12px; font-size:16px; font-weight:bold; color:#6A1B9A;">
          🔍 <span id="vpZoomDisplay">${Number(d.zoom) || 16}</span>
        </div>
        <button type="button" onclick="window.startViewpointZoomMode_()"
          style="flex:0 0 auto; background:#fff; color:#6A1B9A; border:2px solid #9C27B0; border-radius:8px; padding:9px 14px; font-size:14px; font-weight:bold; cursor:pointer;">🔍 変更</button>
      </div>

      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" onclick="window.repickViewpointLocation_()"
          style="flex:1 1 auto; background:#f5f5f5; color:#555; border:1px solid #ccc; border-radius:8px; padding:10px 12px; font-size:13px; font-weight:bold; cursor:pointer;">📍 地点を選び直す</button>
        <button type="button" id="btnSaveVpForm" onclick="window.saveViewpointForm()"
          style="flex:2 1 auto; background:#5E35B1; color:#fff; border:none; border-radius:8px; padding:10px 16px; font-size:15px; font-weight:bold; cursor:pointer; box-shadow:0 2px 6px rgba(0,0,0,0.15);">
          ${d.id ? '💾 変更を保存' : '＋ 登録する'}
        </button>
      </div>
    </div>`;
    if (d.locationManual !== true && typeof window.vpEnsureAccountLocationLoaded_ === 'function') {
        try { window.vpEnsureAccountLocationLoaded_(); } catch (e) { }
    }
};

window.repickViewpointLocation_ = () => {
    vpReadFormToDraft_();
    window.startViewpointPickMode_({ keepDraft: true });
};

// ---------- 3) ズーム調整モード（ドラッグ不可） ----------
window.startViewpointZoomMode_ = () => {
    vpReadFormToDraft_();
    const d = window._vpDraft;
    if (!d || !map) return;
    window.closeViewpointManageModal(true);

    const center = { lat: Number(d.lat), lng: Number(d.lng) };
    window._vpSavedMapOpts = {
        draggable: true,
        keyboardShortcuts: map.get('keyboardShortcuts') !== false
    };
    map.setCenter(center);
    map.setZoom(Number(d.zoom) || 16);
    map.setOptions({ draggable: false, keyboardShortcuts: false });
    window._vpMode = 'zoom';
    vpEnsureCrosshair_();
    vpSetFabHidden_(true);

    // ピンチ・ホイールで中心がずれても元の地点へ戻す
    vpClearListeners_();
    let relocking = false;
    const relock = () => {
        if (relocking || window._vpMode !== 'zoom') return;
        const c = map.getCenter();
        if (!c) return;
        if (Math.abs(c.lat() - center.lat) > 1e-7 || Math.abs(c.lng() - center.lng) > 1e-7) {
            relocking = true;
            map.setCenter(center);
            relocking = false;
        }
    };
    window._vpListeners.push(map.addListener('center_changed', relock));
    window._vpListeners.push(map.addListener('zoom_changed', () => {
        relock();
        const z = document.getElementById('vpZoomModeValue');
        if (z) z.textContent = map.getZoom();
    }));

    const bar = vpEnsureBar_();
    const btnStyle = 'flex:0 0 52px; height:48px; background:#fff; color:#4A148C; border:none; border-radius:10px; font-size:26px; font-weight:bold; cursor:pointer; line-height:1;';
    bar.innerHTML = `
      <div style="font-size:12px; font-weight:bold; color:#D1C4E9; margin-bottom:8px; text-align:center;">
        🔍 ズーム（ピンチ / ＋−）で表示範囲を決めて「決定」を押してください
      </div>
      <div style="display:flex; gap:8px; align-items:center;">
        <button type="button" onclick="map.setZoom((map.getZoom()||16)-1)" style="${btnStyle}">−</button>
        <div style="flex:1; text-align:center; font-size:20px; font-weight:bold;">🔍 <span id="vpZoomModeValue">${map.getZoom()}</span></div>
        <button type="button" onclick="map.setZoom((map.getZoom()||16)+1)" style="${btnStyle}">＋</button>
        <button type="button" onclick="window.confirmViewpointZoom_()"
          style="flex:0 0 auto; height:48px; background:#7C4DFF; color:#fff; border:none; border-radius:10px; padding:0 18px; font-size:15px; font-weight:bold; cursor:pointer;">✅ 決定</button>
      </div>`;
};

window.confirmViewpointZoom_ = () => {
    const d = window._vpDraft;
    if (d && map) d.zoom = map.getZoom() || d.zoom || 16;
    vpExitMapModes_();
    window.openViewpointFormModal_();
};

window.saveViewpointForm = async () => {
    vpReadFormToDraft_();
    const d = window._vpDraft;
    const btn = document.getElementById('btnSaveVpForm');
    if (!d) return;
    if (!d.name) { customAlert('地点名を入力してください'); return; }
    if (!isFinite(Number(d.lat)) || !isFinite(Number(d.lng))) { customAlert('地点が選択されていません'); return; }

    if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
    const payload = {
        id: d.id || '',
        location: d.location || '',
        name: d.name,
        lat: Number(d.lat),
        lng: Number(d.lng),
        zoom: Number(d.zoom) || 16
    };
    if (d.sortOrder != null) payload.sortOrder = d.sortOrder;

    try {
        const res = await callGAS('saveViewpoint', { viewpoint: payload, userName: currentUser }, 2, { timeoutMs: 30000 });
        if (res && res.success && res.viewpoint) {
            const saved = res.viewpoint;
            window._vpLastMutatedAt = Date.now();
            if (!Array.isArray(window.pdlViewpoints)) window.pdlViewpoints = [];
            const idx = window.pdlViewpoints.findIndex(v => v.id === saved.id);
            if (idx >= 0) window.pdlViewpoints[idx] = saved; else window.pdlViewpoints.push(saved);
            try { persistAdminInitCache_(); } catch (e) { }
            try {
                const wCache = JSON.parse(localStorage.getItem('passionMapInitData') || '{}');
                if (wCache && wCache.pdl) {
                    wCache.pdl.viewpoints = window.pdlViewpoints;
                    localStorage.setItem('passionMapInitData', JSON.stringify(wCache));
                }
            } catch (e) { }
            window._vpDraft = null;
            window._viewpointFilterLoc = saved.location || '';
            window._vpFilterManual = true;
            customAlert('視野地点「' + saved.name + '」を保存しました');
            window.openViewpointListModal();
        } else {
            customAlert('保存に失敗しました: ' + ((res && res.message) || '応答エラー'));
            if (btn) { btn.disabled = false; btn.textContent = d.id ? '💾 変更を保存' : '＋ 登録する'; }
        }
    } catch (err) {
        customAlert('通信エラーが発生しました: ' + err.message);
        if (btn) { btn.disabled = false; btn.textContent = d.id ? '💾 変更を保存' : '＋ 登録する'; }
    }
};

// ---------- 一覧 ----------
// ＋メニューの「視野地点登録」からは照準モードを開始
window.openViewpointManageModal = () => window.startViewpointPickMode_();

window.openViewpointListModal = () => {
    vpExitMapModes_();
    const modal = document.getElementById('viewpointManageModal');
    if (!modal) return;
    if (window._viewpointFilterLoc === null || typeof window._viewpointFilterLoc === 'undefined') {
        window._viewpointFilterLoc = vpUserLoc_();
    }
    const ensureVisibleFilter_ = () => {
        if (window._vpFilterManual || !window._viewpointFilterLoc) return;
        const all = window.pdlViewpoints || [];
        if (all.length > 0 && !all.some(v => String(v.location || '').trim() === window._viewpointFilterLoc)) {
            window._viewpointFilterLoc = '';
        }
    };
    ensureVisibleFilter_();
    modal.style.display = 'flex';
    if (typeof callGAS === 'function') {
        const fetchStartedAt = Date.now();
        callGAS('getViewpoints', {}, 1, { timeoutMs: 15000 }).then(res => {
            if (window._vpLastMutatedAt && fetchStartedAt < window._vpLastMutatedAt) return;
            if (res && res.success && Array.isArray(res.viewpoints)) {
                window.pdlViewpoints = res.viewpoints;
                try { persistAdminInitCache_(); } catch (e) { }
                ensureVisibleFilter_();
                if (modal.style.display !== 'none' && window._vpListShowing) window.renderViewpointModalUI();
            }
        }).catch(err => console.warn('getViewpoints fetch skipped:', err));
    }
    window.renderViewpointModalUI();
};

window.closeViewpointManageModal = (keepState) => {
    const modal = document.getElementById('viewpointManageModal');
    if (modal) modal.style.display = 'none';
    window._vpListShowing = false;
    if (!keepState) window._vpDraft = null;
};

window.renderViewpointModalUI = () => {
    const body = document.getElementById('viewpointManageBody');
    if (!body) return;
    window._vpListShowing = true;
    const titleEl = document.getElementById('viewpointManageTitle');
    if (titleEl) titleEl.textContent = '📋 登録済み視野地点';

    const locs = (pdlLocations || []).filter(Boolean);
    const filterLoc = window._viewpointFilterLoc || '';
    const allVps = window.pdlViewpoints || [];
    const list = filterLoc ? allVps.filter(v => String(v.location || '').trim() === filterLoc) : allVps;

    body.innerHTML = `
    <button type="button" onclick="window.startViewpointPickMode_()"
      style="width:100%; background:#5E35B1; color:#fff; border:none; border-radius:10px; padding:12px; font-size:15px; font-weight:bold; cursor:pointer; margin-bottom:14px; box-shadow:0 2px 8px rgba(94,53,177,0.35);">
      ＋ 新しい視野地点を登録
    </button>
    <div style="background:#fff; border-radius:10px; padding:14px; border:1px solid #e0e0e0;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; gap:8px; flex-wrap:wrap;">
        <div style="font-weight:bold; font-size:14px; color:#333;">
          一覧 <span style="font-size:11px; font-weight:normal; color:#666; background:#eee; padding:2px 8px; border-radius:10px;">${list.length}件</span>
        </div>
        <select onchange="window.changeViewpointFilterLoc(this.value)"
          style="padding:6px 10px; border:1px solid #ccc; border-radius:6px; font-size:13px;">
          <option value="">すべての拠点</option>
          ${locs.map(l => `<option value="${vpEsc_(l)}" ${l === filterLoc ? 'selected' : ''}>🏢 ${vpEsc_(l)}</option>`).join('')}
        </select>
      </div>
      ${list.length === 0 ? `
        <div style="text-align:center; padding:26px 10px; color:#999; font-size:13px;">
          ${(filterLoc && allVps.length > 0)
                ? `拠点「${vpEsc_(filterLoc)}」の視野地点はありません（全拠点で ${allVps.length}件 登録済み）。<div style="margin-top:10px;"><button type="button" onclick="window.changeViewpointFilterLoc('')" style="background:#EDE7F6; color:#5E35B1; border:1px solid #B39DDB; border-radius:6px; padding:6px 12px; font-size:12px; font-weight:bold; cursor:pointer;">すべての拠点を表示</button></div>`
                : '登録されている視野地点はありません。'}
        </div>
      ` : `
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${list.map(vp => {
                    const idJs = String(vp.id).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                    return `
            <div style="border:1px solid #eee; border-radius:8px; padding:10px 12px; display:flex; justify-content:space-between; align-items:center; background:#fafafa; gap:10px;">
              <div style="flex:1; min-width:0;">
                <div style="font-weight:bold; font-size:14px; color:#222; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${vpEsc_(vp.name)}</div>
                <div style="font-size:11px; color:#777; margin-top:2px;">
                  <span style="background:${vp.location ? '#e8eaf6' : '#eee'}; color:${vp.location ? '#3949ab' : '#666'}; font-weight:bold; padding:1px 6px; border-radius:4px;">${vp.location ? '🏢 ' + vpEsc_(vp.location) : '全体'}</span>
                  <span style="margin-left:6px;">🔍 ${vp.zoom || 16}</span>
                </div>
              </div>
              <div style="display:flex; gap:6px; flex-shrink:0;">
                <button type="button" onclick="window.jumpToViewpoint('${idJs}')" title="地図をこの視野に移動"
                  style="background:#E8F5E9; color:#2E7D32; border:1px solid #A5D6A7; border-radius:6px; padding:6px 9px; font-size:12px; font-weight:bold; cursor:pointer;">🗺️ 移動</button>
                <button type="button" onclick="window.editViewpointItem('${idJs}')" title="編集"
                  style="background:#FFF3E0; color:#E65100; border:1px solid #FFCC80; border-radius:6px; padding:6px 9px; font-size:12px; cursor:pointer;">✏️</button>
                <button type="button" onclick="window.deleteViewpointItem('${idJs}')" title="削除"
                  style="background:#FFEBEE; color:#C62828; border:1px solid #EF9A9A; border-radius:6px; padding:6px 9px; font-size:12px; cursor:pointer;">🗑️</button>
              </div>
            </div>`;
                }).join('')}
        </div>
      `}
    </div>`;
};

window.changeViewpointFilterLoc = (loc) => {
    window._viewpointFilterLoc = loc;
    window._vpFilterManual = true;
    window.renderViewpointModalUI();
};

window.editViewpointItem = (id) => {
    const vp = (window.pdlViewpoints || []).find(v => v.id === id);
    if (!vp) return;
    window._vpDraft = {
        id: vp.id,
        location: vp.location || '',
        locationManual: !!String(vp.location || '').trim(),
        name: vp.name || '',
        lat: Number(vp.lat),
        lng: Number(vp.lng),
        zoom: Number(vp.zoom) || 16,
        nameAuto: false,
        sortOrder: vp.sortOrder
    };
    window._vpListShowing = false;
    window.openViewpointFormModal_();
};

window.deleteViewpointItem = async (id) => {
    const target = (window.pdlViewpoints || []).find(v => v.id === id);
    const targetName = target ? target.name : 'この視野地点';
    if (!confirm('視野地点「' + targetName + '」を削除してもよろしいですか？')) return;
    try {
        const res = await callGAS('deleteViewpoint', { id: id, userName: currentUser }, 2, { timeoutMs: 30000 });
        if (res && res.success) {
            window._vpLastMutatedAt = Date.now();
            window.pdlViewpoints = (window.pdlViewpoints || []).filter(v => v.id !== id);
            try { persistAdminInitCache_(); } catch (e) { }
            try {
                const wCache = JSON.parse(localStorage.getItem('passionMapInitData') || '{}');
                if (wCache && wCache.pdl) {
                    wCache.pdl.viewpoints = window.pdlViewpoints;
                    localStorage.setItem('passionMapInitData', JSON.stringify(wCache));
                }
            } catch (e) { }
            customAlert('削除しました');
            window.renderViewpointModalUI();
        } else {
            customAlert('削除に失敗しました: ' + ((res && res.message) || '応答エラー'));
        }
    } catch (err) {
        customAlert('通信エラーが発生しました: ' + err.message);
    }
};

window.jumpToViewpoint = (id) => {
    const vp = (window.pdlViewpoints || []).find(v => v.id === id);
    if (!vp || typeof map === 'undefined' || !map) return;
    map.setCenter({ lat: Number(vp.lat), lng: Number(vp.lng) });
    if (vp.zoom) map.setZoom(Number(vp.zoom));
    window.closeViewpointManageModal();
};

// ====================================================
// 🔭 視野切替（拠点別 Viewpoint サイクル移動）
// ====================================================
window._currentViewpointIndex = -1;
let _viewpointToastTimer = null;

window.showViewpointToast = function (name, curIdx, totalCount, locName) {
    let toast = document.getElementById('viewpointToast');
    let textEl = document.getElementById('viewpointToastText');

    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'viewpointToast';
        toast.style.cssText = 'display:none; position:fixed; bottom:100px; right:72px; background:rgba(33,33,33,0.92); color:#fff; padding:8px 14px; border-radius:20px; font-size:13px; font-weight:bold; z-index:2100; box-shadow:0 4px 16px rgba(0,0,0,0.3); pointer-events:none; transition:opacity 0.25s ease, transform 0.25s ease; transform:translateY(8px); opacity:0; align-items:center; gap:8px; border:1px solid rgba(255,255,255,0.15);';
        toast.innerHTML = '<span style="font-size:15px;">🔭</span><span id="viewpointToastText">視野切替</span>';
        document.body.appendChild(toast);
        textEl = document.getElementById('viewpointToastText');
    }

    if (textEl) {
        const locBadge = locName ? `[${locName}] ` : '';
        textEl.textContent = `${locBadge}${name} (${curIdx}/${totalCount})`;
    }

    toast.style.display = 'flex';
    void toast.offsetWidth;
    toast.style.opacity = '1';
    toast.style.transform = 'translateY(0)';

    if (_viewpointToastTimer) clearTimeout(_viewpointToastTimer);
    _viewpointToastTimer = setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(8px)';
        setTimeout(() => {
            if (toast.style.opacity === '0') toast.style.display = 'none';
        }, 250);
    }, 2500);
};

window.cycleNextViewpoint = function () {
    if (typeof map === 'undefined' || !map || typeof map.setCenter !== 'function') {
        if (typeof customAlert === 'function') customAlert('地図が準備できていません');
        return;
    }

    if (window.ViewpointPicker && typeof window.ViewpointPicker.isOpen === 'function' && window.ViewpointPicker.isOpen()) {
        window.ViewpointPicker.close({ restoreView: true });
        return;
    }

    const trimmedUserLoc = String((typeof vpResolveRawAccountLoc_ === 'function' ? vpResolveRawAccountLoc_() : localStorage.getItem('passionMapUserLocation')) || '').trim();

    let allVps = window.pdlViewpoints || [];
    if ((!allVps || !allVps.length) && typeof localStorage !== 'undefined') {
        try {
            const aCache = JSON.parse(localStorage.getItem('pMapAdminInitData') || '{}');
            if (aCache && aCache.pdl && Array.isArray(aCache.pdl.viewpoints)) {
                allVps = aCache.pdl.viewpoints;
                window.pdlViewpoints = allVps;
            }
        } catch (e) { }
        if (!allVps || !allVps.length) {
            try {
                const initCache = JSON.parse(localStorage.getItem('passionMapInitData') || '{}');
                if (initCache && initCache.pdl && Array.isArray(initCache.pdl.viewpoints)) {
                    allVps = initCache.pdl.viewpoints;
                    window.pdlViewpoints = allVps;
                }
            } catch (e) { }
        }
    }

    if ((!allVps || !allVps.length) && typeof callGAS === 'function' && !window._vpFetchingForCycle && !window._vpFetchTriedForCycle) {
        window._vpFetchingForCycle = true;
        window._vpFetchTriedForCycle = true;
        callGAS('getViewpoints', {}, 1, { timeoutMs: 15000 }).then(res => {
            window._vpFetchingForCycle = false;
            if (res && res.success && Array.isArray(res.viewpoints)) {
                window.pdlViewpoints = res.viewpoints;
            }
            window.cycleNextViewpoint();
        }).catch(() => {
            window._vpFetchingForCycle = false;
            // 未取得でも空き地タップ登録は可能
            window.cycleNextViewpoint();
        });
        return;
    }
    window._vpFetchTriedForCycle = false;

    allVps = window.pdlViewpoints || allVps || [];

    let targetVps = [];
    if (trimmedUserLoc) {
        const userTokens = trimmedUserLoc.split(/[・,、\/｜|]+/).map(s => String(s || '').trim()).filter(Boolean);
        targetVps = allVps.filter(v => {
            const vLoc = String(v.location || '').trim();
            return vLoc === trimmedUserLoc || userTokens.includes(vLoc);
        });
        if (!targetVps.length && userTokens.length) {
            targetVps = allVps.filter(v => {
                const vLoc = String(v.location || '').trim();
                if (!vLoc) return false;
                return userTokens.some(ul => vLoc.indexOf(ul) >= 0 || ul.indexOf(vLoc) >= 0);
            });
        }
        if (!targetVps.length) {
            targetVps = allVps.filter(v => !String(v.location || '').trim());
        }
    }

    if (!targetVps.length) {
        targetVps = allVps;
    }

    if (window.ViewpointPicker && typeof window.ViewpointPicker.open === 'function') {
        window.ViewpointPicker.open(map, targetVps, {
            allowEmptyTap: true,
            onEmptyTap: function (lat, lng) {
                if (typeof window.beginViewpointRegisterAt_ === 'function') {
                    window.beginViewpointRegisterAt_(lat, lng, 16);
                }
            },
            onSelect: function (picked, idx, validList) {
                window._currentViewpointIndex = idx;
                if (typeof window.showViewpointToast === 'function') {
                    window.showViewpointToast(picked.name, idx + 1, validList.length, picked.location);
                }
            }
        });
        return;
    }

    if (!targetVps.length) {
        if (typeof customAlert === 'function') {
            customAlert('視野地点がまだ登録されていません。\n「＋」メニュー ＞「🔭 視野地点登録」から登録してください。');
        }
        return;
    }

    window._currentViewpointIndex = ((window._currentViewpointIndex != null ? window._currentViewpointIndex : -1) + 1) % targetVps.length;
    const target = targetVps[window._currentViewpointIndex];

    const lat = Number(target.lat);
    const lng = Number(target.lng);
    const zoom = Number(target.zoom) || 16;

    if (isNaN(lat) || isNaN(lng)) {
        if (typeof customAlert === 'function') customAlert('視野地点の座標が不正です');
        return;
    }

    map.setCenter({ lat: lat, lng: lng });
    if (zoom) map.setZoom(zoom);

    window.showViewpointToast(target.name, window._currentViewpointIndex + 1, targetVps.length, target.location);
};

// --- 「進む」「戻る」の処理も修正 ---
let undoBtn = document.getElementById('undoDrawBtn');
if (undoBtn) {
    undoBtn.onclick = () => {
        if (window.selectedFudePaths && window.selectedFudePaths.length > 0) {
            window.selectedFudePaths.pop();
            let poly = window.selectedFudePolygons.pop();
            if (poly) poly.setMap(null);

            if (window.selectedFudePaths.length === 0) {
                document.getElementById('step1SaveBtn').disabled = true;
                undoBtn.disabled = true;
                document.getElementById('addressHint').style.display = 'none';
                let splitPanel = document.getElementById('splitPolygonPanel');
                if (splitPanel) {
                    splitPanel.style.display = 'none';
                    if (document.getElementById('splitCountModal')) document.getElementById('splitCountModal').style.display = 'none';
                    clearSplitEdgePreview_();
                }
            }
        } else if (customDrawingPath.length > 0) {
            customDrawingPath.pop();
            let m = customDrawingMarkers.pop();
            if (m) m.setMap(null);
            updateCustomDrawingVisuals();
            if (customDrawingPath.length < 3) document.getElementById('addressHint').style.display = 'none';
        }
        if (typeof window.syncAdminDrawRegModeUi_ === 'function') window.syncAdminDrawRegModeUi_();
    };
}
window.syncAdminDrawModeBtn_ = function () {
    const btn = document.getElementById('btnManualDraw');
    if (!btn) return;
    const manual = !!window._adminDrawManualMode;
    btn.innerHTML = manual ? '✏️ 筆ポリ' : '👆 手動';
    btn.style.background = manual ? '#673AB7' : '#00BCD4';
    btn.title = manual ? '筆ポリゴン選択に切り替え' : '手動で頂点を打つモードに切り替え';
};

// 筆ポリ選択 ⇔ 手動描画 の切り替え
document.getElementById('btnManualDraw').onclick = () => {
    const toManual = !window._adminDrawManualMode;
    window._adminDrawManualMode = toManual;
    customDrawingMode = 'polygon';
    if (toManual) {
        setFudeVisibility(false);
        if (window.selectedFudePaths && window.selectedFudePaths.length > 0) {
            clearCustomDrawing();
            customDrawingMode = 'polygon';
            window._adminDrawManualMode = true;
        }
        map.setOptions({ draggableCursor: pinCursor });
    } else {
        const fudeBtn = document.getElementById('btnLoadFude');
        if (fudeBtn && !window.isMapLoadingFude) {
            fudeBtn.click();
        } else if (window.loadedFudeRegion) {
            setFudeVisibility(true);
            if (typeof window.refreshFudeMapData === 'function') window.refreshFudeMapData(true);
        }
        map.setOptions({ draggableCursor: pinCursor });
    }
    window.syncAdminDrawModeBtn_();
};

window._adminDrawRegMode = 'merge';

window.syncAdminDrawRegModeUi_ = () => {
    const mode = window._adminDrawRegMode === 'multi' ? 'multi' : 'merge';
    window._adminDrawRegMode = mode;
    const mergeBtn = document.getElementById('btnDrawMergeMode');
    const multiBtn = document.getElementById('btnDrawMultiMode');
    const hint = document.getElementById('drawRegModeHint');
    const n = (window.selectedFudePaths || []).length;
    const paint = (btn, on, bg) => {
        if (!btn) return;
        btn.style.background = on ? bg : '#fff';
        btn.style.color = on ? '#fff' : '#455A64';
        btn.style.border = '2px solid ' + (on ? bg : '#B0BEC5');
    };
    paint(mergeBtn, mode === 'merge', '#E65100');
    paint(multiBtn, mode === 'multi', '#1565C0');
    if (!hint) return;
    if (n < 2) hint.textContent = '2件以上選ぶと、合体かマルチを使えます';
    else if (mode === 'multi') hint.textContent = n + '件選択中。形を決定で、1件ずつ画面の中央に出して登録します';
    else hint.textContent = n + '件選択中。形を決定で、1つの圃場に合体します';
};

window.setAdminDrawRegMode_ = (mode) => {
    window._adminDrawRegMode = mode === 'multi' ? 'multi' : 'merge';
    window.syncAdminDrawRegModeUi_();
};

window.focusAdminFudePath_ = (path) => {
    if (!map || !path || !path.length) return;
    const bounds = new google.maps.LatLngBounds();
    path.forEach(pt => bounds.extend(pt));
    try {
        map.fitBounds(bounds, { top: 230, right: 48, bottom: 56, left: 48 });
    } catch (e) {
        map.fitBounds(bounds);
    }
};

window.openAdminMultiRegCurrent_ = () => {
    const queue = window._adminMultiRegQueue || [];
    const index = window._adminMultiRegIndex || 0;
    const path = queue[index];
    if (!path) return;
    if (window.selectedFudePolygons) window.selectedFudePolygons.forEach(p => p.setVisible(false));
    if (window.mergedPreviewPolygon) window.mergedPreviewPolygon.setMap(null);
    window.mergedPreviewPolygon = new google.maps.Polygon({
        map: map,
        paths: path,
        fillColor: '#d32f2f',
        fillOpacity: 0.35,
        strokeColor: '#d32f2f',
        strokeOpacity: 1,
        strokeWeight: 3,
        zIndex: 9999,
        clickable: false
    });
    customDrawingPath = path.slice();
    window.isMergedFude = false;
    window.focusAdminFudePath_(path);
    const step1 = document.getElementById('drawStep1');
    const step2 = document.getElementById('drawStep2');
    if (step1) step1.style.display = 'none';
    if (step2) step2.style.display = 'block';
    const title = document.getElementById('drawStep2Title');
    if (title) title.textContent = 'この形の情報を入力（' + (index + 1) + ' / ' + queue.length + '件目）';
    const startWrap = document.getElementById('fieldStartNumberWrap');
    if (startWrap) startWrap.style.display = 'none';
    const nameEl = document.getElementById('fieldName');
    if (nameEl && index > 0) {
        nameEl.value = '';
        window._fieldNameFromAddress = '';
    }
    const mapUrlEl = document.getElementById('fieldGoogleMapsUrl');
    if (mapUrlEl) mapUrlEl.value = '';
    if (typeof setFudeVisibility === 'function') setFudeVisibility(false);
    try {
        const bounds = new google.maps.LatLngBounds();
        path.forEach(pt => bounds.extend(pt));
        if (typeof fetchAddressHint === 'function') fetchAddressHint(bounds.getCenter());
    } catch (e) { }
};

// 🌟修正：微細な隙間を無視して、複数の畑を美しく1つに結合する！
document.getElementById('step1SaveBtn').onclick = () => {
    const selectedPaths = window.selectedFudePaths || [];
    if (selectedPaths.length > 1 && window._adminDrawRegMode === 'multi') {
        window._adminMultiRegQueue = selectedPaths.map(path => path.slice());
        window._adminMultiRegIndex = 0;
        window.openAdminMultiRegCurrent_();
        return;
    }
    if (selectedPaths.length > 0) {
        try {
            const mergedPath = mergeFudePathsToLatLngs(window.selectedFudePaths);
            if (!mergedPath) return;

            window.selectedFudePolygons.forEach(p => p.setVisible(false));

            if (window.mergedPreviewPolygon) window.mergedPreviewPolygon.setMap(null);
            window.mergedPreviewPolygon = new google.maps.Polygon({
                map: map, paths: mergedPath,
                fillColor: '#d32f2f', fillOpacity: 0.3, strokeColor: '#d32f2f', strokeOpacity: 1.0, strokeWeight: 3,
                zIndex: 9999, clickable: false
            });

            customDrawingPath = mergedPath;
            window.isMergedFude = window.selectedFudePaths.length > 1;
            if (window.selectedFudePaths.length > 1) {
                customAlert(`${window.selectedFudePaths.length}件の筆ポリゴンを合体しました。続けて圃場情報を入力してください。`);
            }
        } catch (err) {
            console.error("結合エラー:", err);
            customAlert("図形の結合に失敗しました。");
            return;
        }
    } else if (customDrawingPath.length < 3) {
        customAlert("図形が未完成です。");
        return;
    }

    document.getElementById('drawStep1').style.display = 'none';
    document.getElementById('drawStep2').style.display = 'block';
    if (document.getElementById('addressHint').innerHTML) document.getElementById('addressHint').style.display = 'block';
    const startWrap = document.getElementById('fieldStartNumberWrap');
    if (startWrap) startWrap.style.display = 'none';
    setFudeVisibility(false);
    const stepTitle = document.getElementById('drawStep2Title');
    if (stepTitle) stepTitle.textContent = 'この形の情報を入力';
    window._adminMultiRegQueue = null;
    window._adminMultiRegIndex = 0;
};

// 🌟変更：やり直すボタンを押したときに、選択状態をキープして復活させる！
document.getElementById('backToStep1Btn').onclick = () => {
    window._adminMultiRegQueue = null;
    window._adminMultiRegIndex = 0;
    const stepTitle = document.getElementById('drawStep2Title');
    if (stepTitle) stepTitle.textContent = 'この形の情報を入力';
    document.getElementById('drawStep2').style.display = 'none';
    document.getElementById('drawStep1').style.display = 'block';

    if (window.isMergedFude || (window.selectedFudePaths && window.selectedFudePaths.length > 0)) {
        // 結合プレビューだけを消す
        if (window.mergedPreviewPolygon) {
            window.mergedPreviewPolygon.setMap(null);
            window.mergedPreviewPolygon = null;
        }
        // 個別の赤枠を再表示（選択状態キープ！）
        if (window.selectedFudePolygons) {
            window.selectedFudePolygons.forEach(p => p.setVisible(true));
        }
        customDrawingPath = [];
        window.isMergedFude = false;
    } else {
        // 手動描画モードの場合、クリアせずにそのまま状態を復元する
        // マーカーやポリゴンを再描画（分割パネルも条件を満たせば再表示される）
        updateCustomDrawingVisuals();
    }

    // ★追加：分割シミュレーション（緑ポリゴン）をクリアする（手動・筆ポリ共通）
    window.gridGeneratedPaths = [];
    if (window.gridDrawTempMarkers) {
        window.gridDrawTempMarkers.forEach(m => { if (m) m.setMap(null); });
        window.gridDrawTempMarkers = [];
    }
    if (window.gridDrawTempLine) {
        window.gridDrawTempLine.setMap(null);
        window.gridDrawTempLine = null;
    }

    if (window.loadedFudeRegion) setFudeVisibility(true);
};
// 🌟変更：いま青枠が表示されているか記憶するフラグを追加！
window.fudeCache = {};
window.loadedFudeRegion = null;
window.isFudeVisibleFlag = false;
window.setFudeVisibility = (isVisible) => {
    if (!map || !map.data) return;
    window.isFudeVisibleFlag = isVisible; // ★状態を記録する
    if (isVisible) {
        // 画面内の筆だけを data layer に載せるため、スタイルではズームのみ見る（高速化）
        map.data.setStyle(() => {
            if (map.getZoom() < 15) return { visible: false };
            return { fillColor: '#2196F3', fillOpacity: 0.15, strokeColor: '#2196F3', strokeWeight: 1, clickable: true, visible: true };
        });
    } else {
        map.data.setStyle({ visible: false }); // 隠す！
    }
    if (isVisible) window._adminDrawManualMode = false;
    if (typeof window.syncFudeLoadButtonLabels_ === 'function') {
        window.syncFudeLoadButtonLabels_();
    }
    if (typeof window.syncAdminDrawModeBtn_ === 'function') window.syncAdminDrawModeBtn_();
};

window.FUDE_BTN_IDLE = '✏️ 筆ポリから';
window.FUDE_BTN_SHOWING = '✏️ 筆ポリ表示中';

window.syncFudeLoadButtonLabels_ = function () {
    const showing = !!window.isFudeVisibleFlag;
    const label = showing ? window.FUDE_BTN_SHOWING : window.FUDE_BTN_IDLE;
    ['btnLoadFude', 'editLoadFudeBtn'].forEach(function (id) {
        const btn = document.getElementById(id);
        if (!btn) return;
        const t = String(btn.innerHTML || '');
        if (t.indexOf('⏳') >= 0 || t.indexOf('🔍') >= 0) return;
        btn.innerHTML = label;
    });
};

/** 範囲変更中: 他UI・他圃場を隠して編集対象だけ残す */
window.enterShapeEditFocusMode_ = function (editId) {
    if (window.ViewpointPicker && typeof window.ViewpointPicker.close === 'function') {
        window.ViewpointPicker.close({ restoreView: false });
    }
    window._shapeEditFocusId = String(editId || '');
    const chromeIds = [
        'btnCurrentLocation', 'btnToggleViewpoint', 'adminRegPlusWrap', 'btnAdminMaster', 'btnClockBoard', 'adminLegendUI'
    ];
    chromeIds.forEach(function (id) {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.dataset.shapeEditPrevDisplay === undefined) {
            el.dataset.shapeEditPrevDisplay = el.style.display || '';
        }
        el.style.display = 'none';
    });
    const panel = document.querySelector('.control-panel');
    if (panel) {
        if (panel.dataset.shapeEditPrevDisplay === undefined) {
            panel.dataset.shapeEditPrevDisplay = panel.style.display || '';
        }
        panel.style.display = 'none';
    }
    for (const id in loadedPolygons) {
        const p = loadedPolygons[id];
        if (!p) continue;
        const keep = String(id) === window._shapeEditFocusId;
        if (p.polygon) {
            try { p.polygon.setMap(keep ? map : null); } catch (e) { }
        }
        if (p.marker) {
            try { p.marker.setMap(keep ? map : null); } catch (e) { }
        }
    }
};

window.exitShapeEditFocusMode_ = function () {
    window._shapeEditFocusId = null;
    const chromeIds = [
        'btnCurrentLocation', 'btnToggleViewpoint', 'adminRegPlusWrap', 'btnAdminMaster', 'btnClockBoard', 'adminLegendUI'
    ];
    chromeIds.forEach(function (id) {
        const el = document.getElementById(id);
        if (!el) return;
        const prev = el.dataset.shapeEditPrevDisplay;
        el.style.display = prev !== undefined ? prev : '';
        delete el.dataset.shapeEditPrevDisplay;
    });
    const panel = document.querySelector('.control-panel');
    if (panel) {
        const prev = panel.dataset.shapeEditPrevDisplay;
        panel.style.display = prev !== undefined ? prev : '';
        delete panel.dataset.shapeEditPrevDisplay;
    }
    for (const id in loadedPolygons) {
        const p = loadedPolygons[id];
        if (!p) continue;
        if (p.polygon) {
            try { p.polygon.setMap(map); } catch (e) { }
        }
        if (p.marker) {
            try { p.marker.setMap(map); } catch (e) { }
        }
    }
    if (typeof window.updateMarkerLabels === 'function') {
        try { window.updateMarkerLabels(); } catch (e) { }
    }
};

// idle 時の再描画は map 初期化側（autoSwitchFudeRegion + refreshFudeMapData）に一本化

// 🌟ここに追加：モードに応じて看板のラベル（文字）を隠す関数
window.updateMarkerLabels = () => {
    const z = map ? map.getZoom() : 15;
    if (map && typeof window.syncLocationPinGlowScale_ === 'function') window.syncLocationPinGlowScale_(map);
    for (let id in loadedPolygons) {
        const p = loadedPolygons[id];
        if (p.isMarker && p.marker) {
            if (isAdminLocationPin_(p)) {
                if (typeof window.refreshLocationPinMarker_ === 'function') window.refreshLocationPinMarker_(p.marker, p.name, z);
                else { p.marker.setVisible(true); if (p.labelConfig) p.marker.setLabel(p.labelConfig); }
            } else if (isAdminPlacePin_(p)) {
                refreshAdminPlacePin_(p);
            } else if (customDrawingMode === 'polygon') {
                // ★圃場モードのときはラベルを非表示にしてスッキリさせる！
                p.marker.setLabel(null);
            } else {
                // 閲覧モードや看板モードのときは、ズームレベルに応じて再表示
                if (z >= 17 && p.labelConfig) {
                    p.marker.setLabel(p.labelConfig);
                } else {
                    p.marker.setLabel(null);
                }
            }
        }
    }
};

// ★県ごとのフォルダ名とファイル名のリスト（※ここは既存のままです）
const fudeFiles = {
    "愛知県": {
        folder: "aichi",
        files: ["2026_231011.json", "2026_231029.json", "2026_231037.json", "2026_231045.json", "2026_231053.json", "2026_231070.json", "2026_231088.json", "2026_231096.json", "2026_231100.json", "2026_231118.json", "2026_231126.json", "2026_231134.json", "2026_231142.json", "2026_231151.json", "2026_231169.json", "2026_232017.json", "2026_232025.json", "2026_232033.json", "2026_232041.json", "2026_232050.json", "2026_232068.json", "2026_232076.json", "2026_232084.json", "2026_232092.json", "2026_232106.json", "2026_232114.json", "2026_232122.json", "2026_232131.json", "2026_232149.json", "2026_232157.json", "2026_232165.json", "2026_232173.json", "2026_232190.json", "2026_232203.json", "2026_232211.json", "2026_232220.json", "2026_232238.json", "2026_232246.json", "2026_232254.json", "2026_232262.json", "2026_232271.json", "2026_232289.json", "2026_232297.json", "2026_232301.json", "2026_232319.json", "2026_232327.json", "2026_232335.json", "2026_232343.json", "2026_232351.json", "2026_232360.json", "2026_232378.json", "2026_232386.json", "2026_233021.json", "2026_233421.json", "2026_233617.json", "2026_233625.json", "2026_234249.json", "2026_234257.json", "2026_234273.json", "2026_234419.json", "2026_234427.json", "2026_234451.json", "2026_234460.json", "2026_234478.json", "2026_235016.json", "2026_235610.json", "2026_235628.json", "2026_235636.json"]
    },
    "秋田県": {
        folder: "akita",
        files: ["2026_052019.json", "2026_052027.json", "2026_052035.json", "2026_052043.json", "2026_052060.json", "2026_052078.json", "2026_052094.json", "2026_052108.json", "2026_052116.json", "2026_052124.json", "2026_052132.json", "2026_052141.json", "2026_052159.json", "2026_053031.json", "2026_053279.json", "2026_053465.json", "2026_053481.json", "2026_053490.json", "2026_053619.json", "2026_053635.json", "2026_053660.json", "2026_053686.json", "2026_054348.json", "2026_054631.json", "2026_054640.json"]
    },
    "青森県": {
        folder: "aomori",
        files: ["2026_022012.json", "2026_022021.json", "2026_022039.json", "2026_022047.json", "2026_022055.json", "2026_022063.json", "2026_022071.json", "2026_022080.json", "2026_022098.json", "2026_022101.json", "2026_023019.json", "2026_023035.json", "2026_023043.json", "2026_023078.json", "2026_023213.json", "2026_023230.json", "2026_023434.json", "2026_023612.json", "2026_023621.json", "2026_023671.json", "2026_023817.json", "2026_023841.json", "2026_023876.json", "2026_024015.json", "2026_024023.json", "2026_024058.json", "2026_024066.json", "2026_024082.json", "2026_024112.json", "2026_024121.json", "2026_024236.json", "2026_024244.json", "2026_024252.json", "2026_024261.json", "2026_024414.json", "2026_024422.json", "2026_024431.json", "2026_024457.json", "2026_024465.json", "2026_024503.json"]
    },
    "千葉県": {
        folder: "chiba",
        files: ["2026_121011.json", "2026_121029.json", "2026_121037.json", "2026_121045.json", "2026_121053.json", "2026_122025.json", "2026_122033.json", "2026_122041.json", "2026_122050.json", "2026_122068.json", "2026_122076.json", "2026_122084.json", "2026_122106.json", "2026_122114.json", "2026_122122.json", "2026_122131.json", "2026_122157.json", "2026_122165.json", "2026_122173.json", "2026_122181.json", "2026_122190.json", "2026_122203.json", "2026_122211.json", "2026_122220.json", "2026_122238.json", "2026_122246.json", "2026_122254.json", "2026_122262.json", "2026_122289.json", "2026_122297.json", "2026_122301.json", "2026_122319.json", "2026_122327.json", "2026_122335.json", "2026_122343.json", "2026_122351.json", "2026_122360.json", "2026_122378.json", "2026_122386.json", "2026_122394.json", "2026_123226.json", "2026_123293.json", "2026_123421.json", "2026_123471.json", "2026_123498.json", "2026_124036.json", "2026_124095.json", "2026_124109.json", "2026_124214.json", "2026_124222.json", "2026_124231.json", "2026_124249.json", "2026_124265.json", "2026_124273.json", "2026_124419.json", "2026_124435.json", "2026_124630.json"]
    },
    "愛媛県": {
        folder: "ehime",
        files: ["2026_382019.json", "2026_382027.json", "2026_382035.json", "2026_382043.json", "2026_382051.json", "2026_382060.json", "2026_382078.json", "2026_382108.json", "2026_382132.json", "2026_382141.json", "2026_382159.json", "2026_383562.json", "2026_383864.json", "2026_384011.json", "2026_384020.json", "2026_384224.json", "2026_384429.json", "2026_384844.json", "2026_384887.json", "2026_385069.json"]
    },
    "福井県": {
        folder: "fukui",
        files: ["2026_182010.json", "2026_182028.json", "2026_182044.json", "2026_182052.json", "2026_182061.json", "2026_182079.json", "2026_182087.json", "2026_182095.json", "2026_182109.json", "2026_183229.json", "2026_183822.json", "2026_184047.json", "2026_184233.json", "2026_184420.json", "2026_184811.json", "2026_184837.json", "2026_185019.json"]
    },
    "福岡県": {
        folder: "fukuoka",
        files: ["2026_401013.json", "2026_401030.json", "2026_401056.json", "2026_401064.json", "2026_401072.json", "2026_401081.json", "2026_401099.json", "2026_401315.json", "2026_401323.json", "2026_401331.json", "2026_401340.json", "2026_401358.json", "2026_401366.json", "2026_401374.json", "2026_402028.json", "2026_402036.json", "2026_402044.json", "2026_402052.json", "2026_402061.json", "2026_402079.json", "2026_402109.json", "2026_402117.json", "2026_402125.json", "2026_402133.json", "2026_402141.json", "2026_402150.json", "2026_402168.json", "2026_402176.json", "2026_402184.json", "2026_402192.json", "2026_402206.json", "2026_402214.json", "2026_402231.json", "2026_402249.json", "2026_402257.json", "2026_402265.json", "2026_402273.json", "2026_402281.json", "2026_402290.json", "2026_402303.json", "2026_402311.json", "2026_403415.json", "2026_403423.json", "2026_403431.json", "2026_403440.json", "2026_403458.json", "2026_403482.json", "2026_403491.json", "2026_403814.json", "2026_403822.json", "2026_403831.json", "2026_403849.json", "2026_404012.json", "2026_404021.json", "2026_404217.json", "2026_404471.json", "2026_404489.json", "2026_405035.json", "2026_405221.json", "2026_405442.json", "2026_406015.json", "2026_406023.json", "2026_406040.json", "2026_406058.json", "2026_406082.json", "2026_406091.json", "2026_406104.json", "2026_406210.json", "2026_406252.json", "2026_406422.json", "2026_406465.json", "2026_406473.json"]
    },
    "福島県": {
        folder: "fukushima",
        files: ["2026_072010.json", "2026_072028.json", "2026_072036.json", "2026_072044.json", "2026_072052.json", "2026_072079.json", "2026_072087.json", "2026_072095.json", "2026_072109.json", "2026_072117.json", "2026_072125.json", "2026_072133.json", "2026_072141.json", "2026_073016.json", "2026_073032.json", "2026_073083.json", "2026_073229.json", "2026_073423.json", "2026_073440.json", "2026_073628.json", "2026_073644.json", "2026_073679.json", "2026_073687.json", "2026_074021.json", "2026_074055.json", "2026_074071.json", "2026_074080.json", "2026_074217.json", "2026_074225.json", "2026_074233.json", "2026_074446.json", "2026_074454.json", "2026_074462.json", "2026_074471.json", "2026_074616.json", "2026_074641.json", "2026_074659.json", "2026_074667.json", "2026_074811.json", "2026_074829.json", "2026_074837.json", "2026_074845.json", "2026_075019.json", "2026_075027.json", "2026_075035.json", "2026_075043.json", "2026_075051.json", "2026_075213.json", "2026_075221.json", "2026_075418.json", "2026_075426.json", "2026_075434.json", "2026_075442.json", "2026_075451.json", "2026_075469.json", "2026_075477.json", "2026_075485.json", "2026_075612.json", "2026_075647.json"]
    },
    "岐阜県": {
        folder: "gifu",
        files: ["2026_212016.json", "2026_212024.json", "2026_212032.json", "2026_212041.json", "2026_212059.json", "2026_212067.json", "2026_212075.json", "2026_212083.json", "2026_212091.json", "2026_212105.json", "2026_212113.json", "2026_212121.json", "2026_212130.json", "2026_212148.json", "2026_212156.json", "2026_212164.json", "2026_212172.json", "2026_212181.json", "2026_212199.json", "2026_212202.json", "2026_212211.json", "2026_213021.json", "2026_213039.json", "2026_213411.json", "2026_213616.json", "2026_213624.json", "2026_213811.json", "2026_213829.json", "2026_213837.json", "2026_214019.json", "2026_214035.json", "2026_214043.json", "2026_214213.json", "2026_215015.json", "2026_215023.json", "2026_215031.json", "2026_215040.json", "2026_215058.json", "2026_215066.json", "2026_215074.json", "2026_215210.json", "2026_216046.json"]
    },
    "群馬県": {
        folder: "gunma",
        files: ["2026_102016.json", "2026_102024.json", "2026_102032.json", "2026_102041.json", "2026_102059.json", "2026_102067.json", "2026_102075.json", "2026_102083.json", "2026_102091.json", "2026_102105.json", "2026_102113.json", "2026_102121.json", "2026_103446.json", "2026_103454.json", "2026_103667.json", "2026_103675.json", "2026_103829.json", "2026_103837.json", "2026_103845.json", "2026_104213.json", "2026_104248.json", "2026_104256.json", "2026_104264.json", "2026_104281.json", "2026_104299.json", "2026_104434.json", "2026_104442.json", "2026_104485.json", "2026_104493.json", "2026_104647.json", "2026_105210.json", "2026_105228.json", "2026_105236.json", "2026_105244.json", "2026_105252.json"]
    },
    "広島県": {
        folder: "hiroshima",
        files: ["2026_341011.json", "2026_341029.json", "2026_341037.json", "2026_341045.json", "2026_341053.json", "2026_341061.json", "2026_341070.json", "2026_341088.json", "2026_342025.json", "2026_342033.json", "2026_342041.json", "2026_342050.json", "2026_342076.json", "2026_342084.json", "2026_342092.json", "2026_342106.json", "2026_342114.json", "2026_342122.json", "2026_342131.json", "2026_342149.json", "2026_342157.json", "2026_343021.json", "2026_343048.json", "2026_343072.json", "2026_343099.json", "2026_343684.json", "2026_343692.json", "2026_344311.json", "2026_344621.json", "2026_345458.json"]
    },
    "北海道": {
        folder: "hokkaido",
        files: ["2026_011011.json", "2026_011029.json", "2026_011037.json", "2026_011045.json", "2026_011053.json", "2026_011061.json", "2026_011070.json", "2026_011088.json", "2026_011096.json", "2026_011100.json", "2026_012025.json", "2026_012033.json", "2026_012041.json", "2026_012050.json", "2026_012068.json", "2026_012076.json", "2026_012084.json", "2026_012092.json", "2026_012106.json", "2026_012114.json", "2026_012122.json", "2026_012131.json", "2026_012149.json", "2026_012157.json", "2026_012165.json", "2026_012173.json", "2026_012181.json", "2026_012190.json", "2026_012203.json", "2026_012211.json", "2026_012220.json", "2026_012238.json", "2026_012246.json", "2026_012254.json", "2026_012262.json", "2026_012271.json", "2026_012289.json", "2026_012297.json", "2026_012301.json", "2026_012319.json", "2026_012335.json", "2026_012343.json", "2026_012351.json", "2026_012360.json", "2026_013030.json", "2026_013048.json", "2026_013315.json", "2026_013323.json", "2026_013331.json", "2026_013340.json", "2026_013374.json", "2026_013439.json", "2026_013455.json", "2026_013463.json", "2026_013471.json", "2026_013617.json", "2026_013625.json", "2026_013633.json", "2026_013641.json", "2026_013676.json", "2026_013706.json", "2026_013714.json", "2026_013919.json", "2026_013927.json", "2026_013935.json", "2026_013943.json", "2026_013951.json", "2026_013960.json", "2026_013978.json", "2026_013986.json", "2026_013994.json", "2026_014001.json", "2026_014010.json", "2026_014028.json", "2026_014036.json", "2026_014044.json", "2026_014052.json", "2026_014061.json", "2026_014079.json", "2026_014087.json", "2026_014095.json", "2026_014231.json", "2026_014249.json", "2026_014257.json", "2026_014273.json", "2026_014281.json", "2026_014290.json", "2026_014303.json", "2026_014311.json", "2026_014320.json", "2026_014338.json", "2026_014346.json", "2026_014362.json", "2026_014371.json", "2026_014389.json", "2026_014524.json", "2026_014532.json", "2026_014541.json", "2026_014559.json", "2026_014567.json", "2026_014575.json", "2026_014583.json", "2026_014591.json", "2026_014605.json", "2026_014613.json", "2026_014621.json", "2026_014630.json", "2026_014648.json", "2026_014656.json", "2026_014681.json", "2026_014699.json", "2026_014702.json", "2026_014711.json", "2026_014729.json", "2026_014818.json", "2026_014826.json", "2026_014834.json", "2026_014842.json", "2026_014851.json", "2026_014869.json", "2026_014877.json", "2026_015113.json", "2026_015121.json", "2026_015130.json", "2026_015148.json", "2026_015164.json", "2026_015172.json", "2026_015181.json", "2026_015199.json", "2026_015202.json", "2026_015431.json", "2026_015440.json", "2026_015458.json", "2026_015466.json", "2026_015474.json", "2026_015491.json", "2026_015504.json", "2026_015521.json", "2026_015555.json", "2026_015598.json", "2026_015601.json", "2026_015610.json", "2026_015628.json", "2026_015636.json", "2026_015644.json", "2026_015717.json", "2026_015750.json", "2026_015784.json", "2026_015814.json", "2026_015849.json", "2026_015857.json", "2026_015865.json", "2026_016012.json", "2026_016021.json", "2026_016047.json", "2026_016071.json", "2026_016080.json", "2026_016098.json", "2026_016101.json", "2026_016314.json", "2026_016322.json", "2026_016331.json", "2026_016349.json", "2026_016357.json", "2026_016365.json", "2026_016373.json", "2026_016381.json", "2026_016390.json", "2026_016411.json", "2026_016420.json", "2026_016438.json", "2026_016446.json", "2026_016454.json", "2026_016462.json", "2026_016471.json", "2026_016489.json", "2026_016497.json", "2026_016616.json", "2026_016624.json", "2026_016632.json", "2026_016641.json", "2026_016659.json", "2026_016675.json", "2026_016683.json", "2026_016918.json", "2026_016926.json", "2026_016934.json", "2026_016942.json"]
    },
    "兵庫県": {
        folder: "hyogo",
        files: ["2026_281018.json", "2026_281051.json", "2026_281069.json", "2026_281077.json", "2026_281085.json", "2026_281093.json", "2026_281115.json", "2026_282014.json", "2026_282022.json", "2026_282031.json", "2026_282049.json", "2026_282057.json", "2026_282065.json", "2026_282073.json", "2026_282081.json", "2026_282090.json", "2026_282103.json", "2026_282120.json", "2026_282138.json", "2026_282146.json", "2026_282154.json", "2026_282162.json", "2026_282171.json", "2026_282189.json", "2026_282197.json", "2026_282201.json", "2026_282219.json", "2026_282227.json", "2026_282235.json", "2026_282243.json", "2026_282251.json", "2026_282260.json", "2026_282278.json", "2026_282286.json", "2026_282294.json", "2026_283011.json", "2026_283657.json", "2026_283819.json", "2026_283827.json", "2026_284424.json", "2026_284432.json", "2026_284467.json", "2026_284645.json", "2026_284815.json", "2026_285013.json", "2026_285854.json", "2026_285862.json"]
    },
    "茨城県": {
        folder: "ibaraki",
        files: ["2026_082015.json", "2026_082023.json", "2026_082031.json", "2026_082040.json", "2026_082058.json", "2026_082074.json", "2026_082082.json", "2026_082104.json", "2026_082112.json", "2026_082121.json", "2026_082147.json", "2026_082155.json", "2026_082163.json", "2026_082171.json", "2026_082198.json", "2026_082201.json", "2026_082210.json", "2026_082228.json", "2026_082236.json", "2026_082244.json", "2026_082252.json", "2026_082261.json", "2026_082279.json", "2026_082287.json", "2026_082295.json", "2026_082309.json", "2026_082317.json", "2026_082325.json", "2026_082333.json", "2026_082341.json", "2026_082350.json", "2026_082368.json", "2026_083020.json", "2026_083097.json", "2026_083101.json", "2026_083411.json", "2026_083640.json", "2026_084425.json", "2026_084433.json", "2026_084476.json", "2026_085219.json", "2026_085421.json", "2026_085464.json", "2026_085642.json"]
    },
    "石川県": {
        folder: "ishikawa",
        files: ["2026_172014.json", "2026_172022.json", "2026_172031.json", "2026_172049.json", "2026_172057.json", "2026_172065.json", "2026_172073.json", "2026_172090.json", "2026_172103.json", "2026_172111.json", "2026_172120.json", "2026_173240.json", "2026_173614.json", "2026_173657.json", "2026_173843.json", "2026_173860.json", "2026_174076.json", "2026_174611.json", "2026_174637.json"]
    },
    "岩手県": {
        folder: "iwate",
        files: ["2026_032018.json", "2026_032026.json", "2026_032034.json", "2026_032051.json", "2026_032069.json", "2026_032077.json", "2026_032085.json", "2026_032093.json", "2026_032107.json", "2026_032115.json", "2026_032131.json", "2026_032140.json", "2026_032158.json", "2026_032166.json", "2026_033014.json", "2026_033022.json", "2026_033031.json", "2026_033219.json", "2026_033227.json", "2026_033669.json", "2026_033812.json", "2026_034029.json", "2026_034410.json", "2026_034614.json", "2026_034827.json", "2026_034835.json", "2026_034843.json", "2026_034851.json", "2026_035017.json", "2026_035033.json", "2026_035068.json", "2026_035076.json", "2026_035246.json"]
    },
    "香川県": {
        folder: "kagawa",
        files: ["2026_372013.json", "2026_372021.json", "2026_372030.json", "2026_372048.json", "2026_372056.json", "2026_372064.json", "2026_372072.json", "2026_372081.json", "2026_373222.json", "2026_373249.json", "2026_373419.json", "2026_373648.json", "2026_373869.json", "2026_373877.json", "2026_374032.json", "2026_374041.json", "2026_374067.json"]
    },
    "鹿児島県": {
        folder: "kagoshima",
        files: ["2026_462012.json", "2026_462039.json", "2026_462047.json", "2026_462063.json", "2026_462080.json", "2026_462101.json", "2026_462136.json", "2026_462144.json", "2026_462152.json", "2026_462161.json", "2026_462179.json", "2026_462187.json", "2026_462195.json", "2026_462209.json", "2026_462217.json", "2026_462225.json", "2026_462233.json", "2026_462241.json", "2026_462250.json", "2026_463035.json", "2026_463043.json", "2026_463922.json", "2026_464040.json", "2026_464520.json", "2026_464686.json", "2026_464821.json", "2026_464902.json", "2026_464911.json", "2026_464929.json", "2026_465011.json", "2026_465020.json", "2026_465054.json", "2026_465232.json", "2026_465241.json", "2026_465259.json", "2026_465275.json", "2026_465291.json", "2026_465305.json", "2026_465313.json", "2026_465321.json", "2026_465330.json", "2026_465348.json", "2026_465356.json"]
    },
    "神奈川県": {
        folder: "kanagawa",
        files: ["2026_141011.json", "2026_141020.json", "2026_141038.json", "2026_141046.json", "2026_141054.json", "2026_141062.json", "2026_141071.json", "2026_141089.json", "2026_141097.json", "2026_141101.json", "2026_141119.json", "2026_141127.json", "2026_141135.json", "2026_141143.json", "2026_141151.json", "2026_141160.json", "2026_141178.json", "2026_141186.json", "2026_141313.json", "2026_141321.json", "2026_141330.json", "2026_141348.json", "2026_141356.json", "2026_141364.json", "2026_141372.json", "2026_141518.json", "2026_141526.json", "2026_141534.json", "2026_142018.json", "2026_142034.json", "2026_142042.json", "2026_142051.json", "2026_142069.json", "2026_142077.json", "2026_142085.json", "2026_142107.json", "2026_142115.json", "2026_142123.json", "2026_142131.json", "2026_142140.json", "2026_142158.json", "2026_142166.json", "2026_142174.json", "2026_142182.json", "2026_143014.json", "2026_143219.json", "2026_143413.json", "2026_143421.json", "2026_143618.json", "2026_143626.json", "2026_143634.json", "2026_143642.json", "2026_143669.json", "2026_143821.json", "2026_143839.json", "2026_143847.json", "2026_144011.json", "2026_144029.json"]
    },
    "高知県": {
        folder: "kochi",
        files: ["2026_392014.json", "2026_392022.json", "2026_392031.json", "2026_392049.json", "2026_392057.json", "2026_392065.json", "2026_392081.json", "2026_392090.json", "2026_392103.json", "2026_392111.json", "2026_392120.json", "2026_393011.json", "2026_393029.json", "2026_393037.json", "2026_393045.json", "2026_393053.json", "2026_393061.json", "2026_393070.json", "2026_393410.json", "2026_393444.json", "2026_393631.json", "2026_393649.json", "2026_393860.json", "2026_393878.json", "2026_394017.json", "2026_394025.json", "2026_394033.json", "2026_394050.json", "2026_394106.json", "2026_394114.json", "2026_394122.json", "2026_394246.json", "2026_394271.json", "2026_394289.json"]
    },
    "熊本県": {
        folder: "kumamoto",
        files: ["2026_431010.json", "2026_431028.json", "2026_431036.json", "2026_431044.json", "2026_431052.json", "2026_432024.json", "2026_432032.json", "2026_432041.json", "2026_432059.json", "2026_432067.json", "2026_432083.json", "2026_432105.json", "2026_432113.json", "2026_432121.json", "2026_432130.json", "2026_432148.json", "2026_432156.json", "2026_432164.json", "2026_433489.json", "2026_433641.json", "2026_433675.json", "2026_433683.json", "2026_433691.json", "2026_434035.json", "2026_434043.json", "2026_434230.json", "2026_434248.json", "2026_434256.json", "2026_434281.json", "2026_434329.json", "2026_434337.json", "2026_434418.json", "2026_434426.json", "2026_434434.json", "2026_434442.json", "2026_434477.json", "2026_434680.json", "2026_434825.json", "2026_434841.json", "2026_435015.json", "2026_435058.json", "2026_435066.json", "2026_435074.json", "2026_435104.json", "2026_435112.json", "2026_435121.json", "2026_435139.json", "2026_435147.json", "2026_435317.json"]
    },
    "京都府": {
        folder: "kyoto",
        files: ["2026_261017.json", "2026_261025.json", "2026_261033.json", "2026_261050.json", "2026_261068.json", "2026_261076.json", "2026_261084.json", "2026_261092.json", "2026_261106.json", "2026_261114.json", "2026_262013.json", "2026_262021.json", "2026_262030.json", "2026_262048.json", "2026_262056.json", "2026_262064.json", "2026_262072.json", "2026_262081.json", "2026_262099.json", "2026_262102.json", "2026_262111.json", "2026_262129.json", "2026_262137.json", "2026_262145.json", "2026_263036.json", "2026_263222.json", "2026_263435.json", "2026_263443.json", "2026_263648.json", "2026_263656.json", "2026_263664.json", "2026_263672.json", "2026_264075.json", "2026_264636.json", "2026_264652.json"]
    },
    "三重県": {
        folder: "mie",
        files: ["2026_242012.json", "2026_242021.json", "2026_242039.json", "2026_242047.json", "2026_242055.json", "2026_242071.json", "2026_242080.json", "2026_242098.json", "2026_242101.json", "2026_242110.json", "2026_242128.json", "2026_242144.json", "2026_242152.json", "2026_242161.json", "2026_243035.json", "2026_243248.json", "2026_243418.json", "2026_243434.json", "2026_243442.json", "2026_244414.json", "2026_244422.json", "2026_244431.json", "2026_244619.json", "2026_244708.json", "2026_244716.json", "2026_244724.json", "2026_245437.json", "2026_245615.json", "2026_245623.json"]
    },
    "宮城県": {
        folder: "miyagi",
        files: ["2026_041017.json", "2026_041025.json", "2026_041033.json", "2026_041041.json", "2026_041050.json", "2026_042021.json", "2026_042030.json", "2026_042056.json", "2026_042064.json", "2026_042072.json", "2026_042081.json", "2026_042099.json", "2026_042111.json", "2026_042129.json", "2026_042137.json", "2026_042145.json", "2026_042153.json", "2026_042161.json", "2026_043010.json", "2026_043028.json", "2026_043214.json", "2026_043222.json", "2026_043231.json", "2026_043249.json", "2026_043419.json", "2026_043613.json", "2026_043621.json", "2026_044016.json", "2026_044041.json", "2026_044067.json", "2026_044211.json", "2026_044229.json", "2026_044245.json", "2026_044440.json", "2026_044458.json", "2026_045012.json", "2026_045055.json", "2026_045811.json", "2026_046060.json"]
    },
    "宮崎県": {
        folder: "miyazaki",
        files: ["2026_452017.json", "2026_452025.json", "2026_452033.json", "2026_452041.json", "2026_452050.json", "2026_452068.json", "2026_452076.json", "2026_452084.json", "2026_452092.json", "2026_453412.json", "2026_453617.json", "2026_453820.json", "2026_453838.json", "2026_454010.json", "2026_454028.json", "2026_454036.json", "2026_454044.json", "2026_454052.json", "2026_454061.json", "2026_454214.json", "2026_454290.json", "2026_454303.json", "2026_454311.json", "2026_454419.json", "2026_454427.json", "2026_454435.json"]
    },
    "長野県": {
        folder: "nagano",
        files: ["2026_202011.json", "2026_202029.json", "2026_202037.json", "2026_202045.json", "2026_202053.json", "2026_202061.json", "2026_202070.json", "2026_202088.json", "2026_202096.json", "2026_202100.json", "2026_202118.json", "2026_202126.json", "2026_202134.json", "2026_202142.json", "2026_202151.json", "2026_202177.json", "2026_202185.json", "2026_202193.json", "2026_202207.json", "2026_203033.json", "2026_203041.json", "2026_203050.json", "2026_203068.json", "2026_203076.json", "2026_203092.json", "2026_203211.json", "2026_203238.json", "2026_203246.json", "2026_203491.json", "2026_203505.json", "2026_203611.json", "2026_203629.json", "2026_203637.json", "2026_203823.json", "2026_203831.json", "2026_203840.json", "2026_203858.json", "2026_203866.json", "2026_203882.json", "2026_204021.json", "2026_204030.json", "2026_204048.json", "2026_204072.json", "2026_204099.json", "2026_204102.json", "2026_204111.json", "2026_204129.json", "2026_204137.json", "2026_204145.json", "2026_204153.json", "2026_204161.json", "2026_204170.json", "2026_204226.json", "2026_204234.json", "2026_204251.json", "2026_204293.json", "2026_204307.json", "2026_204323.json", "2026_204463.json", "2026_204480.json", "2026_204501.json", "2026_204510.json", "2026_204528.json", "2026_204811.json", "2026_204820.json", "2026_204854.json", "2026_204862.json", "2026_205214.json", "2026_205419.json", "2026_205435.json", "2026_205613.json", "2026_205621.json", "2026_205630.json", "2026_205834.json", "2026_205885.json", "2026_205907.json", "2026_206024.json"]
    },
    "長崎県": {
        folder: "nagasaki",
        files: ["2026_422011.json", "2026_422029.json", "2026_422037.json", "2026_422045.json", "2026_422053.json", "2026_422070.json", "2026_422088.json", "2026_422096.json", "2026_422100.json", "2026_422118.json", "2026_422126.json", "2026_422134.json", "2026_422142.json", "2026_423076.json", "2026_423084.json", "2026_423211.json", "2026_423220.json", "2026_423238.json", "2026_423831.json", "2026_423912.json", "2026_424111.json"]
    },
    "奈良県": {
        folder: "nara",
        files: ["2026_292010.json", "2026_292028.json", "2026_292036.json", "2026_292044.json", "2026_292052.json", "2026_292061.json", "2026_292079.json", "2026_292087.json", "2026_292095.json", "2026_292109.json", "2026_292117.json", "2026_292125.json", "2026_293229.json", "2026_293423.json", "2026_293431.json", "2026_293440.json", "2026_293458.json", "2026_293610.json", "2026_293628.json", "2026_293636.json", "2026_293857.json", "2026_293865.json", "2026_294012.json", "2026_294021.json", "2026_294241.json", "2026_294250.json", "2026_294268.json", "2026_294276.json", "2026_294411.json", "2026_294420.json", "2026_294438.json", "2026_294446.json", "2026_294462.json", "2026_294471.json", "2026_294497.json", "2026_294501.json", "2026_294519.json", "2026_294527.json", "2026_294535.json"]
    },
    "新潟県": {
        folder: "niigata",
        files: ["2026_151017.json", "2026_151025.json", "2026_151033.json", "2026_151041.json", "2026_151050.json", "2026_151068.json", "2026_151076.json", "2026_151084.json", "2026_152021.json", "2026_152048.json", "2026_152056.json", "2026_152064.json", "2026_152081.json", "2026_152099.json", "2026_152102.json", "2026_152111.json", "2026_152129.json", "2026_152137.json", "2026_152161.json", "2026_152170.json", "2026_152188.json", "2026_152226.json", "2026_152234.json", "2026_152242.json", "2026_152251.json", "2026_152269.json", "2026_152277.json", "2026_153079.json", "2026_153427.json", "2026_153613.json", "2026_153851.json", "2026_154059.json", "2026_154610.json", "2026_154822.json", "2026_155047.json", "2026_155811.json", "2026_155861.json"]
    },
    "大分県": {
        folder: "oita",
        files: ["2026_442011.json", "2026_442020.json", "2026_442038.json", "2026_442046.json", "2026_442054.json", "2026_442062.json", "2026_442071.json", "2026_442089.json", "2026_442097.json", "2026_442101.json", "2026_442119.json", "2026_442127.json", "2026_442135.json", "2026_442143.json", "2026_443221.json", "2026_443417.json", "2026_444618.json", "2026_444626.json"]
    },
    "岡山県": {
        folder: "okayama",
        files: ["2026_331015.json", "2026_331023.json", "2026_331031.json", "2026_331040.json", "2026_332020.json", "2026_332038.json", "2026_332046.json", "2026_332054.json", "2026_332071.json", "2026_332089.json", "2026_332097.json", "2026_332101.json", "2026_332119.json", "2026_332127.json", "2026_332135.json", "2026_332143.json", "2026_332151.json", "2026_332160.json", "2026_333468.json", "2026_334235.json", "2026_334456.json", "2026_334618.json", "2026_335860.json", "2026_336068.json", "2026_336220.json", "2026_336238.json", "2026_336432.json", "2026_336637.json", "2026_336661.json", "2026_336815.json"]
    },
    "沖縄県": {
        folder: "okinawa",
        files: ["2026_472018.json", "2026_472051.json", "2026_472077.json", "2026_472085.json", "2026_472093.json", "2026_472107.json", "2026_472115.json", "2026_472123.json", "2026_472131.json", "2026_472140.json", "2026_472158.json", "2026_473014.json", "2026_473022.json", "2026_473031.json", "2026_473065.json", "2026_473081.json", "2026_473111.json", "2026_473138.json", "2026_473146.json", "2026_473154.json", "2026_473243.json", "2026_473251.json", "2026_473260.json", "2026_473278.json", "2026_473286.json", "2026_473294.json", "2026_473481.json", "2026_473502.json", "2026_473537.json", "2026_473545.json", "2026_473553.json", "2026_473561.json", "2026_473570.json", "2026_473588.json", "2026_473596.json", "2026_473600.json", "2026_473618.json", "2026_473626.json", "2026_473758.json", "2026_473812.json", "2026_473821.json"]
    },
    "大阪府": {
        folder: "osaka",
        files: ["2026_271021.json", "2026_271039.json", "2026_271047.json", "2026_271071.json", "2026_271098.json", "2026_271110.json", "2026_271136.json", "2026_271144.json", "2026_271152.json", "2026_271161.json", "2026_271179.json", "2026_271187.json", "2026_271195.json", "2026_271209.json", "2026_271217.json", "2026_271225.json", "2026_271233.json", "2026_271241.json", "2026_271250.json", "2026_271268.json", "2026_271411.json", "2026_271420.json", "2026_271438.json", "2026_271446.json", "2026_271454.json", "2026_271462.json", "2026_271471.json", "2026_272027.json", "2026_272035.json", "2026_272043.json", "2026_272051.json", "2026_272060.json", "2026_272078.json", "2026_272086.json", "2026_272094.json", "2026_272108.json", "2026_272116.json", "2026_272124.json", "2026_272132.json", "2026_272141.json", "2026_272159.json", "2026_272167.json", "2026_272175.json", "2026_272183.json", "2026_272191.json", "2026_272205.json", "2026_272213.json", "2026_272221.json", "2026_272230.json", "2026_272248.json", "2026_272256.json", "2026_272264.json", "2026_272272.json", "2026_272281.json", "2026_272299.json", "2026_272302.json", "2026_272311.json", "2026_272329.json", "2026_273015.json", "2026_273210.json", "2026_273228.json", "2026_273414.json", "2026_273619.json", "2026_273627.json", "2026_273660.json", "2026_273813.json", "2026_273821.json", "2026_273830.json"]
    },
    "佐賀県": {
        folder: "saga",
        files: ["2026_412015.json", "2026_412023.json", "2026_412031.json", "2026_412040.json", "2026_412058.json", "2026_412066.json", "2026_412074.json", "2026_412082.json", "2026_412091.json", "2026_412104.json", "2026_413275.json", "2026_413411.json", "2026_413453.json", "2026_413461.json", "2026_413879.json", "2026_414018.json", "2026_414239.json", "2026_414247.json", "2026_414255.json", "2026_414417.json"]
    },
    "埼玉県": {
        folder: "saitama",
        files: ["2026_111015.json", "2026_111023.json", "2026_111031.json", "2026_111040.json", "2026_111058.json", "2026_111066.json", "2026_111074.json", "2026_111082.json", "2026_111091.json", "2026_111104.json", "2026_112011.json", "2026_112020.json", "2026_112038.json", "2026_112062.json", "2026_112071.json", "2026_112089.json", "2026_112097.json", "2026_112101.json", "2026_112119.json", "2026_112127.json", "2026_112143.json", "2026_112151.json", "2026_112160.json", "2026_112178.json", "2026_112186.json", "2026_112194.json", "2026_112216.json", "2026_112224.json", "2026_112232.json", "2026_112241.json", "2026_112259.json", "2026_112275.json", "2026_112283.json", "2026_112291.json", "2026_112305.json", "2026_112313.json", "2026_112321.json", "2026_112330.json", "2026_112348.json", "2026_112356.json", "2026_112372.json", "2026_112381.json", "2026_112399.json", "2026_112402.json", "2026_112411.json", "2026_112429.json", "2026_112437.json", "2026_112453.json", "2026_112461.json", "2026_113018.json", "2026_113247.json", "2026_113263.json", "2026_113271.json", "2026_113417.json", "2026_113425.json", "2026_113433.json", "2026_113468.json", "2026_113476.json", "2026_113484.json", "2026_113492.json", "2026_113611.json", "2026_113620.json", "2026_113638.json", "2026_113654.json", "2026_113697.json", "2026_113816.json", "2026_113832.json", "2026_113859.json", "2026_114081.json", "2026_114421.json", "2026_114642.json", "2026_114651.json"]
    },
    "滋賀県": {
        folder: "shiga",
        files: ["2026_252018.json", "2026_252026.json", "2026_252034.json", "2026_252042.json", "2026_252069.json", "2026_252077.json", "2026_252085.json", "2026_252093.json", "2026_252107.json", "2026_252115.json", "2026_252123.json", "2026_252131.json", "2026_252140.json", "2026_253839.json", "2026_253847.json", "2026_254258.json", "2026_254410.json", "2026_254428.json", "2026_254436.json"]
    },
    "島根県": {
        folder: "shimane",
        files: ["2026_322016.json", "2026_322024.json", "2026_322032.json", "2026_322041.json", "2026_322059.json", "2026_322067.json", "2026_322075.json", "2026_322091.json", "2026_323438.json", "2026_323861.json", "2026_324418.json", "2026_324485.json", "2026_324493.json", "2026_325015.json", "2026_325058.json", "2026_325252.json", "2026_325261.json", "2026_325279.json", "2026_325287.json"]
    },
    "静岡県": {
        folder: "shizuoka",
        files: ["2026_221015.json", "2026_221023.json", "2026_221031.json", "2026_221384.json", "2026_221392.json", "2026_221406.json", "2026_222038.json", "2026_222054.json", "2026_222062.json", "2026_222071.json", "2026_222089.json", "2026_222097.json", "2026_222101.json", "2026_222119.json", "2026_222127.json", "2026_222135.json", "2026_222143.json", "2026_222151.json", "2026_222160.json", "2026_222194.json", "2026_222208.json", "2026_222216.json", "2026_222224.json", "2026_222232.json", "2026_222241.json", "2026_222259.json", "2026_222267.json", "2026_223018.json", "2026_223026.json", "2026_223042.json", "2026_223051.json", "2026_223069.json", "2026_223255.json", "2026_223417.json", "2026_223425.json", "2026_223441.json", "2026_224243.json", "2026_224294.json", "2026_224618.json"]
    },
    "栃木県": {
        folder: "tochigi",
        files: ["2026_092011.json", "2026_092029.json", "2026_092037.json", "2026_092045.json", "2026_092053.json", "2026_092061.json", "2026_092088.json", "2026_092096.json", "2026_092100.json", "2026_092118.json", "2026_092134.json", "2026_092142.json", "2026_092151.json", "2026_092169.json", "2026_093017.json", "2026_093424.json", "2026_093432.json", "2026_093441.json", "2026_093459.json", "2026_093611.json", "2026_093645.json", "2026_093840.json", "2026_093866.json", "2026_094072.json", "2026_094111.json"]
    },
    "徳島県": {
        folder: "tokushima",
        files: ["2026_362018.json", "2026_362026.json", "2026_362034.json", "2026_362042.json", "2026_362051.json", "2026_362069.json", "2026_362077.json", "2026_362085.json", "2026_363014.json", "2026_363022.json", "2026_363219.json", "2026_363413.json", "2026_363421.json", "2026_363685.json", "2026_363839.json", "2026_363871.json", "2026_363880.json", "2026_364011.json", "2026_364029.json", "2026_364037.json", "2026_364045.json", "2026_364053.json", "2026_364681.json", "2026_364894.json"]
    },
    "東京都": {
        folder: "tokyo",
        files: ["2026_131105.json", "2026_131113.json", "2026_131121.json", "2026_131148.json", "2026_131156.json", "2026_131172.json", "2026_131199.json", "2026_131202.json", "2026_131211.json", "2026_131229.json", "2026_131237.json", "2026_132012.json", "2026_132021.json", "2026_132039.json", "2026_132047.json", "2026_132055.json", "2026_132063.json", "2026_132071.json", "2026_132080.json", "2026_132098.json", "2026_132101.json", "2026_132110.json", "2026_132128.json", "2026_132136.json", "2026_132144.json", "2026_132152.json", "2026_132187.json", "2026_132195.json", "2026_132209.json", "2026_132217.json", "2026_132225.json", "2026_132233.json", "2026_132241.json", "2026_132250.json", "2026_132276.json", "2026_132284.json", "2026_132292.json", "2026_133035.json", "2026_133051.json", "2026_133078.json", "2026_133086.json", "2026_133612.json", "2026_133621.json", "2026_133639.json", "2026_133647.json", "2026_133817.json", "2026_133825.json", "2026_134015.json", "2026_134023.json", "2026_134210.json"]
    },
    "鳥取県": {
        folder: "tottori",
        files: ["2026_312011.json", "2026_312029.json", "2026_312037.json", "2026_312045.json", "2026_313025.json", "2026_313254.json", "2026_313289.json", "2026_313297.json", "2026_313645.json", "2026_313700.json", "2026_313718.json", "2026_313726.json", "2026_313840.json", "2026_313866.json", "2026_313891.json", "2026_313904.json", "2026_314013.json", "2026_314021.json", "2026_314030.json"]
    },
    "富山県": {
        folder: "toyama",
        files: ["2026_162019.json", "2026_162027.json", "2026_162043.json", "2026_162051.json", "2026_162060.json", "2026_162078.json", "2026_162086.json", "2026_162094.json", "2026_162108.json", "2026_162116.json", "2026_163210.json", "2026_163228.json", "2026_163236.json", "2026_163422.json", "2026_163431.json"]
    },
    "和歌山県": {
        folder: "wakayama",
        files: ["2026_302015.json", "2026_302023.json", "2026_302031.json", "2026_302040.json", "2026_302058.json", "2026_302066.json", "2026_302074.json", "2026_302082.json", "2026_302091.json", "2026_303046.json", "2026_303411.json", "2026_303437.json", "2026_303445.json", "2026_303615.json", "2026_303623.json", "2026_303666.json", "2026_303810.json", "2026_303828.json", "2026_303836.json", "2026_303909.json", "2026_303917.json", "2026_303925.json", "2026_304018.json", "2026_304042.json", "2026_304069.json", "2026_304212.json", "2026_304221.json", "2026_304247.json", "2026_304271.json", "2026_304280.json"]
    },
    "山形県": {
        folder: "yamagata",
        files: ["2026_062014.json", "2026_062022.json", "2026_062031.json", "2026_062049.json", "2026_062057.json", "2026_062065.json", "2026_062073.json", "2026_062081.json", "2026_062090.json", "2026_062103.json", "2026_062111.json", "2026_062120.json", "2026_062138.json", "2026_063011.json", "2026_063029.json", "2026_063215.json", "2026_063223.json", "2026_063231.json", "2026_063240.json", "2026_063410.json", "2026_063614.json", "2026_063622.json", "2026_063631.json", "2026_063649.json", "2026_063657.json", "2026_063665.json", "2026_063673.json", "2026_063819.json", "2026_063827.json", "2026_064017.json", "2026_064025.json", "2026_064033.json", "2026_064262.json", "2026_064289.json", "2026_064611.json"]
    },
    "山口県": {
        folder: "yamaguchi",
        files: ["2026_352012.json", "2026_352021.json", "2026_352039.json", "2026_352047.json", "2026_352063.json", "2026_352071.json", "2026_352080.json", "2026_352101.json", "2026_352110.json", "2026_352128.json", "2026_352136.json", "2026_352152.json", "2026_352161.json", "2026_353051.json", "2026_353213.json", "2026_353418.json", "2026_353434.json", "2026_353442.json", "2026_355020.json"]
    },
    "山梨県": {
        folder: "yamanashi",
        files: ["2026_192015.json", "2026_192023.json", "2026_192040.json", "2026_192058.json", "2026_192066.json", "2026_192074.json", "2026_192082.json", "2026_192091.json", "2026_192104.json", "2026_192112.json", "2026_192121.json", "2026_192139.json", "2026_192147.json", "2026_193461.json", "2026_193640.json", "2026_193658.json", "2026_193666.json", "2026_193682.json", "2026_193844.json", "2026_194221.json", "2026_194239.json", "2026_194247.json", "2026_194255.json", "2026_194298.json", "2026_194301.json", "2026_194425.json", "2026_194433.json"]
    }
};
// 🌟修正：違う県に移動した瞬間に、古い県のデータを【完全に忘れて】スマホを軽くする！

const FUDE_R2_BASE_URL = "https://pub-bce70bc57bcf4e08b7a2394defbcc51a.r2.dev";
const FUDE_FETCH_CONCURRENCY = 10;
const FUDE_MAX_FEATURES_ON_MAP = 2200;

/** GeoJSON の概算バウンディングボックス（ファイル単位スキップ用） */
window.ensureFudeFileBounds_ = (geoJson) => {
    if (!geoJson) return null;
    if (geoJson.__bounds) return geoJson.__bounds;
    let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
    let n = 0;
    const feats = geoJson.features || [];
    for (let i = 0; i < feats.length; i++) {
        const f = feats[i];
        let coords = null;
        if (!f || !f.geometry) continue;
        if (f.geometry.type === 'Polygon') coords = f.geometry.coordinates[0] && f.geometry.coordinates[0][0];
        else if (f.geometry.type === 'MultiPolygon') coords = f.geometry.coordinates[0] && f.geometry.coordinates[0][0] && f.geometry.coordinates[0][0][0];
        if (!coords || coords.length < 2) continue;
        const lng = coords[0], lat = coords[1];
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        n++;
    }
    geoJson.__bounds = n ? { minLat, maxLat, minLng, maxLng } : null;
    return geoJson.__bounds;
};

window.fudeBoundsOverlap_ = (b, minLat, maxLat, minLng, maxLng) => {
    if (!b) return true;
    return !(b.maxLat < minLat || b.minLat > maxLat || b.maxLng < minLng || b.minLng > maxLng);
};

let fudeRenderTimer = null;
window._lastFudeRenderKey = '';
window.refreshFudeMapData = (immediate = false) => {
    if (!window.loadedFudeRegion || !window.isFudeVisibleFlag) return;
    if (!map || !map.getBounds) return;
    const bounds = map.getBounds();
    if (!bounds) return;

    const run = () => {
        const ne = bounds.getNorthEast();
        const sw = bounds.getSouthWest();
        const latBuf = (ne.lat() - sw.lat()) * 0.12;
        const lngBuf = (ne.lng() - sw.lng()) * 0.12;
        const minLat = sw.lat() - latBuf, maxLat = ne.lat() + latBuf;
        const minLng = sw.lng() - lngBuf, maxLng = ne.lng() + lngBuf;
        const zoom = map.getZoom() || 0;
        const renderKey = [
            window.loadedFudeRegion,
            zoom,
            minLat.toFixed(4), maxLat.toFixed(4),
            minLng.toFixed(4), maxLng.toFixed(4)
        ].join('|');

        // ほぼ同じ範囲なら再構築をスキップ（範囲変更→筆ポリの体感を短縮）
        if (window._lastFudeRenderKey === renderKey && window._fudeDataLayerCount > 0) {
            return;
        }

        const regionData = fudeFiles[window.loadedFudeRegion];
        if (!regionData) return;

        const featuresToAdd = [];
        const files = regionData.files || [];
        for (let fi = 0; fi < files.length; fi++) {
            const geoJson = window.fudeCache[files[fi]];
            if (!geoJson || !geoJson.features) continue;
            const fileBounds = window.ensureFudeFileBounds_(geoJson);
            if (!window.fudeBoundsOverlap_(fileBounds, minLat, maxLat, minLng, maxLng)) continue;

            const feats = geoJson.features;
            for (let i = 0; i < feats.length; i++) {
                const f = feats[i];
                let coords = null;
                if (!f || !f.geometry) continue;
                if (f.geometry.type === 'Polygon') coords = f.geometry.coordinates[0] && f.geometry.coordinates[0][0];
                else if (f.geometry.type === 'MultiPolygon') coords = f.geometry.coordinates[0] && f.geometry.coordinates[0][0] && f.geometry.coordinates[0][0][0];
                if (!coords) continue;
                const lng = coords[0], lat = coords[1];
                if (lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng) {
                    featuresToAdd.push(f);
                    if (featuresToAdd.length >= FUDE_MAX_FEATURES_ON_MAP) break;
                }
            }
            if (featuresToAdd.length >= FUDE_MAX_FEATURES_ON_MAP) break;
        }

        // ★ メモリ節約：見えない領域のポリゴンを一度消す
        map.data.forEach(f => map.data.remove(f));
        window._fudeDataLayerCount = 0;

        if (featuresToAdd.length > 0) {
            map.data.addGeoJson({ type: 'FeatureCollection', features: featuresToAdd });
            window._fudeDataLayerCount = featuresToAdd.length;
        }
        window._lastFudeRenderKey = renderKey;
    };

    clearTimeout(fudeRenderTimer);
    if (immediate) {
        fudeRenderTimer = null;
        run();
    } else {
        fudeRenderTimer = setTimeout(run, 80);
    }
};

/** 地図APIが英語名（Tokushima 等）を返すので、筆ポリの県キー（徳島県）へ揃える */
window.normalizeFudePrefectureName_ = (name) => {
    const raw = String(name || '').trim();
    if (!raw) return '';
    if (typeof fudeFiles !== 'undefined' && fudeFiles[raw]) return raw;
    const key = raw
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, '')
        .replace(/prefecture$/, '')
        .replace(/-ken$/, '')
        .replace(/ken$/, '');
    const map = {
        hokkaido: '北海道', aomori: '青森県', iwate: '岩手県', miyagi: '宮城県', akita: '秋田県',
        yamagata: '山形県', fukushima: '福島県', ibaraki: '茨城県', tochigi: '栃木県', gunma: '群馬県',
        saitama: '埼玉県', chiba: '千葉県', tokyo: '東京都', kanagawa: '神奈川県', niigata: '新潟県',
        toyama: '富山県', ishikawa: '石川県', fukui: '福井県', yamanashi: '山梨県', nagano: '長野県',
        gifu: '岐阜県', shizuoka: '静岡県', aichi: '愛知県', mie: '三重県', shiga: '滋賀県',
        kyoto: '京都府', osaka: '大阪府', hyogo: '兵庫県', nara: '奈良県', wakayama: '和歌山県',
        tottori: '鳥取県', shimane: '島根県', okayama: '岡山県', hiroshima: '広島県', yamaguchi: '山口県',
        tokushima: '徳島県', kagawa: '香川県', ehime: '愛媛県', kochi: '高知県', fukuoka: '福岡県',
        saga: '佐賀県', nagasaki: '長崎県', kumamoto: '熊本県', oita: '大分県', miyazaki: '宮崎県',
        kagoshima: '鹿児島県', okinawa: '沖縄県'
    };
    return map[key] || raw;
};

/** 地図中心から都道府県名を取得（近傍キャッシュで Geocoder 待ちを短縮） */
window.resolvePrefectureFromMap = () => {
    return new Promise((resolve) => {
        if (!map || !map.getCenter) {
            resolve(null);
            return;
        }
        const center = map.getCenter();
        const lat = center.lat();
        const lng = center.lng();
        if (window._fudePrefCache && window._fudePrefCache.name) {
            const dlat = Math.abs(window._fudePrefCache.lat - lat);
            const dlng = Math.abs(window._fudePrefCache.lng - lng);
            // 約5km以内なら再問い合わせしない
            if (dlat < 0.045 && dlng < 0.045) {
                resolve(window._fudePrefCache.name);
                return;
            }
        }
        new google.maps.Geocoder().geocode({ location: center }, (results, status) => {
            if (status !== 'OK' || !results || results.length === 0) {
                resolve(null);
                return;
            }
            let prefName = null;
            for (let ri = 0; ri < results.length && !prefName; ri++) {
                const comps = results[ri].address_components || [];
                for (let component of comps) {
                    if (component.types && component.types.includes("administrative_area_level_1")) {
                        prefName = component.long_name;
                        break;
                    }
                }
            }
            if (prefName && typeof window.normalizeFudePrefectureName_ === 'function') {
                prefName = window.normalizeFudePrefectureName_(prefName);
            }
            if (prefName) {
                window._fudePrefCache = { name: prefName, lat, lng };
            }
            resolve(prefName);
        });
    });
};

/**
 * 県内の筆ポリ JSON を並列取得してキャッシュする。
 * onFirstReady: 最初の1件が入った時点（表示可能）
 * onProgress(done, total)
 */
window.fetchFudeFilesParallel = async (regionData, options = {}) => {
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => { };
    const onFirstReady = typeof options.onFirstReady === 'function' ? options.onFirstReady : () => { };
    const files = (regionData && regionData.files) ? regionData.files.slice() : [];
    if (!files.length) return { loaded: 0, total: 0 };

    if (!window.fudeCache) window.fudeCache = {};
    let done = 0;
    let firstReadyFired = false;
    let refreshQueued = false;
    const queueRefresh = () => {
        if (refreshQueued) return;
        refreshQueued = true;
        requestAnimationFrame(() => {
            refreshQueued = false;
            if (typeof window.refreshFudeMapData === 'function') window.refreshFudeMapData(false);
        });
    };
    const markProgress = () => {
        done++;
        onProgress(done, files.length);
        if (!firstReadyFired) {
            firstReadyFired = true;
            onFirstReady();
        }
        queueRefresh();
    };

    const queue = files.slice();
    const worker = async () => {
        while (queue.length) {
            const fileName = queue.shift();
            if (window.fudeCache[fileName]) {
                markProgress();
                continue;
            }
            try {
                const res = await fetch(`${FUDE_R2_BASE_URL}/${regionData.folder}/${fileName}`);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const geoJson = await res.json();
                window.ensureFudeFileBounds_(geoJson);
                window.fudeCache[fileName] = geoJson;
            } catch (err) {
                console.warn('筆ポリ読込スキップ', fileName, err);
            }
            markProgress();
        }
    };

    const n = Math.min(FUDE_FETCH_CONCURRENCY, Math.max(1, files.length));
    await Promise.all(Array.from({ length: n }, () => worker()));
    if (typeof window.refreshFudeMapData === 'function') window.refreshFudeMapData(true);
    return { loaded: done, total: files.length };
};

window.autoSwitchFudeRegion = async () => {
    if (window.isMapLoadingFude) return;

    const prefName = await window.resolvePrefectureFromMap();
    if (!prefName || !fudeFiles[prefName]) return;
    if (window.loadedFudeRegion === prefName) return;

    console.log(`🗺️ エリア移動を検知: ${window.loadedFudeRegion} -> ${prefName}`);

    // 1. スマホが熱くならないように、前の県のデータを地図から消去
    if (window.loadedFudeRegion !== null) {
        map.data.forEach(function (feature) { map.data.remove(feature); });

        // ★超重要：裏側で溜め込んでいたデータ（キャッシュ）も空っぽにしてフリーズを防ぐ！
        window.fudeCache = {};
        window._lastFudeRenderKey = '';
        window._fudeDataLayerCount = 0;

        if (window.selectedFudePaths && window.selectedFudePaths.length > 0) {
            clearCustomDrawing();
            customDrawingMode = 'polygon';
        }
    }

    window.loadedFudeRegion = prefName;
    const regionData = fudeFiles[prefName];
    let wasVisible = window.isFudeVisibleFlag;
    if (wasVisible) setFudeVisibility(true);

    await window.fetchFudeFilesParallel(regionData);
    setFudeVisibility(wasVisible);
};
// 🌟ここに追加：裏でこっそりダウンロードだけしておく魔法の関数！
window.preloadFudeData = async () => {
    const prefName = await window.resolvePrefectureFromMap();
    if (!prefName || !fudeFiles[prefName]) return;

    const regionData = fudeFiles[prefName];
    // 表示はしない。現在県だけ並列で先読み（操作を止めない）
    try {
        await window.fetchFudeFilesParallel(regionData);
        if (!window.loadedFudeRegion) {
            window.loadedFudeRegion = prefName;
        }
    } catch (err) {
        console.warn('先読み失敗', err);
    }
};
// 🌟ここに追加：スマホをフリーズさせずに全県のデータを裏でゆっくり集めるステルス関数
window.preloadAllFudeDataSlowly = () => {
    let allFiles = [];

    // 全県の全ファイルを1つのリストにまとめる
    for (let pref in fudeFiles) {
        let folder = fudeFiles[pref].folder;
        fudeFiles[pref].files.forEach(fileName => {
            allFiles.push({ folder, fileName });
        });
    }

    let currentIndex = 0;

    // 1つずつゆっくりフェッチするリレー形式の関数
    function fetchNext() {
        if (currentIndex >= allFiles.length) return; // 全部終わったら静かに終了

        let target = allFiles[currentIndex];

        // まだキャッシュに無ければダウンロード
        if (!window.fudeCache[target.fileName]) {
            fetch(`${FUDE_R2_BASE_URL}/${target.folder}/${target.fileName}`)
                .then(res => res.json())
                .then(geoJson => {
                    window.fudeCache[target.fileName] = geoJson;
                    currentIndex++;
                    // バックグラウンド先読みは間隔を短めに（3秒→1.2秒）
                    setTimeout(fetchNext, 1200);
                })
                .catch(err => {
                    console.warn("全件先読みスキップ", err);
                    currentIndex++;
                    setTimeout(fetchNext, 1200);
                });
        } else {
            // すでに先読み済みならすぐ次へ
            currentIndex++;
            fetchNext();
        }
    }

    // アプリの起動が完全に終わって落ち着いた「3秒後」にひっそりとスタート！
    setTimeout(fetchNext, 3000);
};

// 🌟修正：並列取得＋最初の1件で即表示（待ち時間短縮）
document.getElementById('btnLoadFude').onclick = async () => {
    const btn = document.getElementById('btnLoadFude');
    const originalText = window.FUDE_BTN_IDLE || "✏️ 筆ポリから";
    btn.innerHTML = "🔍 エリアを判定中...";
    btn.disabled = true;
    window.isMapLoadingFude = true;

    if (customDrawingPath.length > 0 && (!window.selectedFudePaths || window.selectedFudePaths.length === 0)) {
        clearCustomDrawing();
        customDrawingMode = 'polygon';
    }

    try {
        const prefName = await window.resolvePrefectureFromMap();
        if (!prefName) {
            customAlert("現在のエリアの住所を取得できませんでした。");
            return;
        }
        if (!fudeFiles[prefName]) {
            customAlert(`現在のエリア（${prefName || '不明'}）の農地データはシステムに登録されていません。`);
            return;
        }

        const regionData = fudeFiles[prefName];
        const files = regionData.files || [];
        const allCached = files.length > 0 && files.every(f => window.fudeCache && window.fudeCache[f]);

        if (window.loadedFudeRegion === prefName || allCached) {
            window.loadedFudeRegion = prefName;
            setFudeVisibility(true);
            window.refreshFudeMapData(true);
            return;
        }

        if (window.loadedFudeRegion !== null) {
            map.data.forEach(function (feature) { map.data.remove(feature); });
            window._fudeDataLayerCount = 0;
            window._lastFudeRenderKey = '';
        }
        window.loadedFudeRegion = prefName;

        btn.innerHTML = `⏳ ${prefName} 0/${files.length}`;
        map.setOptions({ draggableCursor: 'wait' });
        // 最初から表示スタイルを有効化し、到着次第青枠を出す
        setFudeVisibility(true);

        let unlockedEarly = false;
        const unlockUi = () => {
            if (unlockedEarly) return;
            unlockedEarly = true;
            btn.disabled = false;
            window.isMapLoadingFude = false;
            map.setOptions({ draggableCursor: customDrawingMode ? pinCursor : null });
        };

        await window.fetchFudeFilesParallel(regionData, {
            onProgress: (d, t) => {
                btn.innerHTML = `⏳ ${prefName} ${d}/${t}`;
            },
            onFirstReady: () => {
                window.refreshFudeMapData(true);
                unlockUi();
                btn.innerHTML = `⏳ ${prefName} 追加読込中...`;
            }
        });
        window.refreshFudeMapData(true);
        unlockUi();
    } catch (e) {
        console.error(e);
        customAlert("筆ポリの読み込みに失敗しました: " + (e.message || e));
    } finally {
        btn.innerHTML = window.isFudeVisibleFlag
            ? (window.FUDE_BTN_SHOWING || '✏️ 筆ポリ表示中')
            : originalText;
        btn.disabled = false;
        window.isMapLoadingFude = false;
        map.setOptions({ draggableCursor: customDrawingMode ? pinCursor : null });
        if (typeof window.syncFudeLoadButtonLabels_ === 'function') window.syncFudeLoadButtonLabels_();
    }
};

function adminFieldCenter_(p) {
    if (!p) return null;
    try {
        if (p.polygon && typeof p.polygon.getPath === 'function' && window.google && google.maps) {
            const b = new google.maps.LatLngBounds();
            p.polygon.getPath().forEach(pt => b.extend(pt));
            const c = b.getCenter();
            if (c) return { lat: c.lat(), lng: c.lng() };
        }
    } catch (e) { }
    if (Array.isArray(p.coords) && p.coords.length) {
        let latSum = 0, lngSum = 0, n = 0;
        p.coords.forEach(pt => {
            const pla = (typeof pt.lat === 'function') ? pt.lat() : parseFloat(pt.lat);
            const pln = (typeof pt.lng === 'function') ? pt.lng() : parseFloat(pt.lng);
            if (!isNaN(pla) && !isNaN(pln)) { latSum += pla; lngSum += pln; n++; }
        });
        if (n > 0) return { lat: latSum / n, lng: lngSum / n };
    }
    return null;
}

function refreshAdminFieldMapUrlBtn_(p) {
    const btn = document.getElementById('edMapUrlBtn');
    if (!btn || !p) return;
    const has = !!String(p.googleMapsUrl || '').trim();
    btn.textContent = has ? '✅ 共有ツールを開く（登録済）' : '🔗 共有ツールを開く';
    btn.style.background = has ? '#E8F5E9' : '#FFF8E1';
}

window.closeAdminFieldMapUrlTool_ = function () {
    const modal = document.getElementById('adminFieldMapUrlModal');
    if (modal) modal.style.display = 'none';
};

window.saveAdminFieldMapUrl_ = async function (fieldId, overrideRaw) {
    const p = loadedPolygons[fieldId];
    if (!p) return false;
    const inp = document.getElementById('adminFieldMapUrlInp');
    const st = document.getElementById('adminFieldMapUrlStatus');
    const raw = (overrideRaw !== undefined) ? overrideRaw : (inp ? inp.value : '');
    const nextUrl = (typeof extractHttpUrlFromText_ === 'function') ? extractHttpUrlFromText_(raw) : String(raw || '').trim();
    if (nextUrl && !/^https?:\/\//i.test(nextUrl)) {
        customAlert('http:// または https:// で始まるURLを入力してください。');
        return false;
    }
    if (inp) inp.value = nextUrl;
    p.googleMapsUrl = nextUrl;
    if (st) {
        st.textContent = '⏳ 保存中...';
        st.style.color = '#E65100';
    }
    refreshAdminFieldMapUrlBtn_(p);
    const ok = await syncUpdatePolygon_(p, { googleMapsUrl: nextUrl });
    if (st) {
        st.textContent = ok
            ? (nextUrl ? '✅ 登録済（保存しました）' : '未登録（クリアしました）')
            : '⚠️ 端末には反映しました（同期待ち）';
        st.style.color = ok ? (nextUrl ? '#2E7D32' : '#777') : '#E65100';
    }
    showAdminSyncToast(nextUrl ? '✅ 共有GoogleマップURLを保存しました' : '共有GoogleマップURLをクリアしました', 'ok');
    return true;
};

window.pasteAdminFieldMapUrl_ = async function (fieldId) {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
        customAlert('このブラウザではワンタップ貼付が使えません。下の入力欄に貼り付けて「保存」を押してください。');
        return;
    }
    try {
        const text = await navigator.clipboard.readText();
        const url = (typeof extractHttpUrlFromText_ === 'function') ? extractHttpUrlFromText_(text) : String(text || '').trim();
        if (!url || !/^https?:\/\//i.test(url)) {
            customAlert('クリップボードにURLが見つかりませんでした。\nGoogleマップで「共有 → リンクをコピー」をしてからもう一度お試しください。');
            return;
        }
        await window.saveAdminFieldMapUrl_(fieldId, url);
    } catch (e) {
        customAlert('クリップボードの読み取りが許可されませんでした。下の入力欄に貼り付けて「保存」を押してください。');
    }
};

window.openInAppGoogleMap_ = function (lat, lng, label) {
    const latN = Number(lat);
    const lngN = Number(lng);
    if (!isFinite(latN) || !isFinite(lngN)) return;
    let overlay = document.getElementById('passionInAppGoogleMap');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'passionInAppGoogleMap';
        overlay.style.cssText = 'display:none;position:fixed;inset:0;z-index:280000;background:#102027;flex-direction:column;';
        overlay.innerHTML = ''
            + '<div style="display:flex;align-items:center;gap:8px;padding:10px 12px;padding-top:calc(10px + env(safe-area-inset-top,0px));background:#1565C0;color:#fff;flex-shrink:0;">'
            + '<button type="button" id="passionInAppGmapClose" style="background:rgba(255,255,255,0.2);border:none;color:#fff;border-radius:8px;padding:8px 12px;font-weight:bold;cursor:pointer;">← 戻る</button>'
            + '<div style="min-width:0;flex:1;">'
            + '<div style="font-weight:bold;font-size:14px;">Googleマップ</div>'
            + '<div id="passionInAppGmapTitle" style="font-size:12px;opacity:.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>'
            + '</div></div>'
            + '<iframe id="passionInAppGmapFrame" title="Googleマップ" style="flex:1;width:100%;border:0;background:#e0e0e0;" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>';
        document.body.appendChild(overlay);
        document.getElementById('passionInAppGmapClose').onclick = function () {
            if (typeof window.closeInAppGoogleMap_ === 'function') window.closeInAppGoogleMap_();
        };
    }
    const title = document.getElementById('passionInAppGmapTitle');
    if (title) title.textContent = label || '';
    const frame = document.getElementById('passionInAppGmapFrame');
    if (frame) {
        frame.src = 'https://maps.google.com/maps?q=' + encodeURIComponent(latN.toFixed(6) + ',' + lngN.toFixed(6)) + '&z=18&hl=ja&output=embed';
    }
    document.documentElement.classList.add('in-app-gmap-open');
    overlay.style.display = 'flex';
};

window.closeInAppGoogleMap_ = function () {
    const overlay = document.getElementById('passionInAppGoogleMap');
    if (overlay) overlay.style.display = 'none';
    const frame = document.getElementById('passionInAppGmapFrame');
    if (frame) frame.src = 'about:blank';
    document.documentElement.classList.remove('in-app-gmap-open');
};

window.openAdminFieldInGoogleMaps_ = function (fieldId) {
    const p = loadedPolygons[fieldId];
    const c = adminFieldCenter_(p);
    if (!c) {
        customAlert('この圃場の座標が見つかりません。');
        return;
    }
    window.openInAppGoogleMap_(c.lat, c.lng, p && p.name);
};

window.openAdminFieldMapUrlTool_ = function (fieldId) {
    const p = loadedPolygons[fieldId];
    if (!p) return;
    let modal = document.getElementById('adminFieldMapUrlModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'adminFieldMapUrlModal';
        modal.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(0,0,0,0.65); z-index:260000; justify-content:center; align-items:center; padding:14px; box-sizing:border-box;';
        modal.onclick = function (ev) { if (ev.target === modal) window.closeAdminFieldMapUrlTool_(); };
        document.body.appendChild(modal);
    }
    const curUrl = String(p.googleMapsUrl || '').trim();
    const escId = String(p.id).replace(/'/g, "\\'");
    const escUrl = curUrl.replace(/"/g, '&quot;');
    const escName = String(p.name || '圃場')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    modal.innerHTML = `
      <div style="background:#fff; width:100%; max-width:420px; border-radius:14px; overflow:hidden; box-shadow:0 8px 28px rgba(0,0,0,0.35); font-family:sans-serif;" onclick="event.stopPropagation()">
        <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 16px; background:#1565C0; color:#fff;">
          <div style="font-weight:bold; font-size:15px;">🔗 共有Googleマップ</div>
          <button type="button" onclick="closeAdminFieldMapUrlTool_()" style="background:rgba(255,255,255,0.2); border:none; color:#fff; border-radius:6px; padding:5px 10px; font-weight:bold; cursor:pointer;">✕</button>
        </div>
        <div style="padding:14px 16px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">
            <div style="font-weight:bold; font-size:15px; color:#0D47A1;">${escName}</div>
            <span id="adminFieldMapUrlStatus" style="font-size:12px; font-weight:bold; color:${curUrl ? '#2E7D32' : '#777'};">${curUrl ? '✅ 登録済' : '未登録'}</span>
          </div>
          <div style="background:#E3F2FD; border:1px solid #90CAF9; border-radius:8px; padding:8px 10px; font-size:12px; color:#0D47A1; line-height:1.45; margin-bottom:12px;">
            ① <b>「🗺️ Googleマップで開く」</b>で場所を開く<br>
            ② Googleマップで「共有」→「リンクをコピー」<br>
            ③ 戻って<b>「📋 貼付して保存」</b>を押す
          </div>
          <div style="display:flex; gap:8px; margin-bottom:10px;">
            <button type="button" onclick="openAdminFieldInGoogleMaps_('${escId}')" style="flex:1; padding:10px 8px; border:none; border-radius:8px; background:#1565C0; color:#fff; font-weight:bold; font-size:13px; cursor:pointer;">🗺️ Googleマップで開く</button>
            <button type="button" onclick="pasteAdminFieldMapUrl_('${escId}')" style="flex:1; padding:10px 8px; border:none; border-radius:8px; background:#2E7D32; color:#fff; font-weight:bold; font-size:13px; cursor:pointer;">📋 貼付して保存</button>
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            <input type="url" id="adminFieldMapUrlInp" value="${escUrl}" placeholder="https://maps.app.goo.gl/..."
              style="flex:1; padding:9px 10px; border:1px solid #ccc; border-radius:8px; font-size:13px; min-width:0;">
            <button type="button" onclick="saveAdminFieldMapUrl_('${escId}')" style="padding:9px 14px; border:none; border-radius:8px; background:#1565C0; color:#fff; font-weight:bold; font-size:13px; cursor:pointer; white-space:nowrap;">保存</button>
          </div>
          <button type="button" onclick="saveAdminFieldMapUrl_('${escId}', '')" style="margin-top:10px; padding:8px 12px; border:1px solid #ccc; border-radius:8px; background:#fff; color:#666; font-weight:bold; font-size:12px; cursor:pointer;">クリア</button>
        </div>
      </div>`;
    modal.style.display = 'flex';
};

window.openDrawingFieldInGoogleMaps_ = () => {
    let pts = null;
    if (Array.isArray(customDrawingPath) && customDrawingPath.length > 0) {
        pts = customDrawingPath;
    } else if (Array.isArray(window.gridGeneratedPaths) && window.gridGeneratedPaths.length > 0 && Array.isArray(window.gridGeneratedPaths[0])) {
        pts = window.gridGeneratedPaths[0];
    }
    if (!pts || pts.length === 0) {
        customAlert('圃場の形がまだ描画されていません。');
        return;
    }
    try {
        const bounds = new google.maps.LatLngBounds();
        pts.forEach(pt => {
            const lat = (typeof pt.lat === 'function') ? pt.lat() : parseFloat(pt.lat);
            const lng = (typeof pt.lng === 'function') ? pt.lng() : parseFloat(pt.lng);
            if (isFinite(lat) && isFinite(lng)) bounds.extend(new google.maps.LatLng(lat, lng));
        });
        const c = bounds.getCenter();
        const url = `https://www.google.com/maps/search/?api=1&query=${c.lat().toFixed(6)},${c.lng().toFixed(6)}`;
        window.open(url, '_blank', 'noopener');
    } catch (e) {
        customAlert('Googleマップを開けませんでした。');
    }
};

window.pasteDrawingFieldGoogleMapsUrl_ = async () => {
    const inp = document.getElementById('fieldGoogleMapsUrl');
    if (!navigator.clipboard || !navigator.clipboard.readText) {
        customAlert('このブラウザではワンタップ貼付が使えません。入力欄に長押し等で貼り付けてください。');
        return;
    }
    try {
        const text = await navigator.clipboard.readText();
        const url = (typeof extractHttpUrlFromText_ === 'function') ? extractHttpUrlFromText_(text) : String(text || '').trim();
        if (!url || !/^https?:\/\//i.test(url)) {
            customAlert('クリップボードにURLが見つかりませんでした。\nGoogleマップで「共有 → リンクをコピー」をしてからもう一度お試しください。');
            return;
        }
        if (inp) inp.value = url;
        showAdminSyncToast('📋 共有GoogleマップURLを貼り付けました', 'ok');
    } catch (e) {
        customAlert('クリップボードの読み取りが許可されませんでした。入力欄に直接貼り付けてください。');
    }
};

// 🌟変更：合体した外郭を「1つの圃場」として保存する
document.getElementById('finalSaveBtn').onclick = async () => {
    const n = document.getElementById('fieldName').value, l = document.getElementById('fieldLocation').value, c = document.getElementById('fieldCondition').value, soil = (document.getElementById('fieldSoilType') || {}).value || '', s = document.getElementById('fieldStatus').value, t = "";
    const directDumpAllowed = ((document.getElementById('fieldDirectDump') || {}).value || '可') !== '不可';
    const rawMapUrl = (document.getElementById('fieldGoogleMapsUrl') || {}).value || '';
    const mapUrl = (typeof extractHttpUrlFromText_ === 'function') ? extractHttpUrlFromText_(rawMapUrl) : String(rawMapUrl || '').trim();
    if (mapUrl && !/^https?:\/\//i.test(mapUrl)) {
        customAlert('共有GoogleマップURLは http:// または https:// で始まるURLを入力してください。');
        return;
    }
    const startNum = parseFloat(document.getElementById('fieldStartNumber').value) || 1;
    if (!n) { customAlert("圃場名を入力してください"); return; }

    try {
        if (window._adminMultiRegQueue && window._adminMultiRegQueue.length) {
            if (!customDrawingPath || customDrawingPath.length < 3) {
                customAlert("形が描画されていません");
                return;
            }
            const pathData = customDrawingPath.map(pt => ({ lat: pt.lat(), lng: pt.lng() }));
            const area = Math.round(google.maps.geometry.spherical.computeArea(customDrawingPath) / 100);
            const tempId = newAdminTempId_('tmp');
            createPolygonObject({ id: tempId, name: n, coords: pathData, color: '#d32f2f', location: l, condition: c, soilType: soil, area, status: s, toukiId: t, googleMapsUrl: mapUrl, directDumpAllowed, isMarker: false });
            persistAdminInitCache_();
            const payload = { name: n, coords: JSON.stringify(pathData), color: '#d32f2f', userName: currentUser, location: l, condition: c, soilType: soil, area, status: s, toukiId: t, googleMapsUrl: mapUrl, directDumpAllowed };
            syncAdminCall_('savePolygon', payload, { key: 'savePolygon:' + tempId, op: 'savePolygon', tempId, payload }).then(newId => {
                remapLoadedPolygonId_(tempId, newId);
                persistAdminInitCache_();
            }).catch(() => { });
            const next = (window._adminMultiRegIndex || 0) + 1;
            if (next < window._adminMultiRegQueue.length) {
                window._adminMultiRegIndex = next;
                showAdminSyncToast('✅ 次は ' + (next + 1) + ' / ' + window._adminMultiRegQueue.length + '件目です', 'ok');
                window.openAdminMultiRegCurrent_();
                return;
            }
            window._adminMultiRegQueue = null;
            window._adminMultiRegIndex = 0;
            document.getElementById('modal').style.display = 'none';
            document.getElementById('btnViewMode').click();
            showAdminSyncToast('✅ 選んだ圃場を登録しました', 'ok');
            return;
        }
        if (window.gridGeneratedPaths && window.gridGeneratedPaths.length > 0) {
            let paramsList = [];
            let tempIds = [];
            for (let i = 0; i < window.gridGeneratedPaths.length; i++) {
                let pathData = window.gridGeneratedPaths[i];
                let latLngs = pathData.map(pt => new google.maps.LatLng(pt.lat, pt.lng));
                let area = Math.round(google.maps.geometry.spherical.computeArea(latLngs) / 100);
                let currentNum = i === 0 ? startNum : Math.floor(startNum) + i;
                const tempId = newAdminTempId_('tmp');
                tempIds.push(tempId);
                paramsList.push({
                    name: `${n}_${currentNum}`,
                    coords: JSON.stringify(pathData),
                    color: '#d32f2f',
                    userName: currentUser,
                    location: l, condition: c, soilType: soil, area, status: s, toukiId: t, googleMapsUrl: mapUrl, directDumpAllowed
                });
                createPolygonObject({ ...paramsList[i], id: tempId, coords: pathData, isMarker: false });
            }
            window.gridGeneratedPaths = [];
            document.getElementById('modal').style.display = 'none';
            document.getElementById('btnViewMode').click();
            persistAdminInitCache_();
            showAdminSyncToast('☁️ ' + paramsList.length + '件を同期しています…', 'info', 0);
            syncAdminPolygonList_(paramsList, tempIds).catch(() => { });
        } else {
            let pathsToSave = [];
            if (window.isMergedFude || customDrawingPath.length >= 3) {
                pathsToSave = [customDrawingPath];
            } else {
                customAlert("形が描画されていません"); return;
            }

            let currentPath = pathsToSave[0];
            let pathData = currentPath.map(pt => ({ lat: pt.lat(), lng: pt.lng() }));
            let area = Math.round(google.maps.geometry.spherical.computeArea(currentPath) / 100);
            const tempId = newAdminTempId_('tmp');
            createPolygonObject({ id: tempId, name: n, coords: pathData, color: '#d32f2f', location: l, condition: c, soilType: soil, area, status: s, toukiId: t, googleMapsUrl: mapUrl, directDumpAllowed, isMarker: false });
            document.getElementById('modal').style.display = 'none';
            document.getElementById('btnViewMode').click();
            persistAdminInitCache_();
            showAdminSyncToast('✅ 反映しました（同期中…）', 'ok');
            const payload = { name: n, coords: JSON.stringify(pathData), color: '#d32f2f', userName: currentUser, location: l, condition: c, soilType: soil, area, status: s, toukiId: t, googleMapsUrl: mapUrl, directDumpAllowed };
            syncAdminCall_('savePolygon', payload, { key: 'savePolygon:' + tempId, op: 'savePolygon', tempId, payload }).then(newId => {
                remapLoadedPolygonId_(tempId, newId);
                persistAdminInitCache_();
                showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
            }).catch(() => { });
        }
    } catch (e) {
        document.getElementById('modal').style.display = 'none';
        customAlert("エラーが発生: " + e.message);
    }
};

window.openLocationPinForm_ = (markerObj) => {
    const lat = markerObj && markerObj.getPosition ? markerObj.getPosition().lat() : null;
    const lng = markerObj && markerObj.getPosition ? markerObj.getPosition().lng() : null;
    const posLabel = (lat != null && lng != null) ? `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}` : '';
    const modal = document.getElementById('modal');
    const modalBody = document.getElementById('modalBody');
    if (!modal || !modalBody) {
        customAlert('登録画面を開けませんでした。ページを再読み込みしてください。');
        return;
    }
    try { if (infoWindow) infoWindow.close(); } catch (e) { }
    modalBody.innerHTML = `
      <div style="width:min(92vw,380px);max-width:100%;box-sizing:border-box;padding:4px;text-align:left;color:#000;max-height:78vh;overflow-y:auto;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <h3 style="margin:0; color:#F57F17; font-size:18px;">🏢 拠点登録</h3>
          <span onclick="cancelMarkerForm_()" style="cursor:pointer; font-size:24px; color:#888; line-height:1;">×</span>
        </div>
        ${posLabel ? `<div style="font-size:11px; color:#888; margin-bottom:8px; text-align:center;">📍 ${posLabel}</div>` : ''}
        <div style="font-size:12px; color:#6D4C41; background:#FFF8E1; border:1px solid #FFE082; border-radius:8px; padding:8px 10px; margin-bottom:10px; line-height:1.45;">地図のこの場所が黄色く光ります。登録した拠点名は、圃場・看板・機械などの拠点の選択肢に出ます。</div>
        <label style="font-size:12px; font-weight:bold; color:#555;">拠点名 *</label>
        <input type="text" id="pinLocName" class="form-input" placeholder="例: 本社農場" style="margin-bottom:8px;">
        <label style="font-size:12px; font-weight:bold; color:#555;">タグ略称</label>
        <input type="text" id="pin_location_tag_abbreviation" class="form-input" maxlength="10" placeholder="例: 徳阿" style="margin-bottom:4px;">
        <div style="font-size:11px; color:#777; margin-bottom:8px;">栽培タグに使います。空欄のときは拠点名を使います。</div>
        <label style="font-size:12px; font-weight:bold; color:#555;">都道府県 / 市区町村</label>
        <div style="display:flex; gap:5px; margin-bottom:6px;">
          <select id="pin_location_pref" class="form-input" style="flex:1; margin-bottom:0;" onchange="onLocationPrefChange(this)">${buildPrefectureOptionsHtml('')}</select>
          <select id="pin_location_city" class="form-input" style="flex:1; margin-bottom:0;" onchange="onLocationCityChange(this)">
            <option value="">先に県を選択</option>
          </select>
        </div>
        <input type="text" id="pin_location_city_custom" class="form-input" style="margin-bottom:8px; display:none;" placeholder="市・町・村を手入力">
        <label style="font-size:12px; font-weight:bold; color:#555; display:block; margin-bottom:4px;">産地（複数可）</label>
        ${buildClimateCheckboxesHtml('pin', [])}
        <div style="display:flex; gap:8px; margin-top:14px;">
          <button type="button" id="btnSaveLocationPin" onclick="saveLocationPin_()" style="background:#F9A825;color:#3E2723;flex:2;padding:12px;border-radius:6px;border:none;font-weight:bold;cursor:pointer;">マスタに登録</button>
          <button type="button" onclick="cancelMarkerForm_()" style="background:#ccc;color:#333;flex:1;padding:12px;border-radius:6px;border:none;font-weight:bold;cursor:pointer;">キャンセル</button>
        </div>
      </div>`;
    modal.style.display = 'flex';
    setTimeout(() => {
        const nameEl = document.getElementById('pinLocName');
        if (nameEl) nameEl.focus();
        if (typeof ensureJpCitiesLoaded === 'function') ensureJpCitiesLoaded();
    }, 10);
};

window.saveLocationPin_ = async () => {
    const nameEl = document.getElementById('pinLocName');
    const name = nameEl ? String(nameEl.value || '').trim() : '';
    if (!name) { customAlert('拠点名を入力してください'); return; }
    if (!currentMarker) { customAlert('位置が設定されていません。地図をタップしてから登録してください。'); return; }
    const dupId = findLocationPinIdByName_(name);
    if (dupId) {
        customAlert('「' + name + '」の拠点ピンは既にあります。位置を変えるときは、そのピンの「範囲変更」を使ってください。');
        return;
    }
    const tagAbbreviation = String((document.getElementById('pin_location_tag_abbreviation') || {}).value || '').trim();
    const prefecture = String((document.getElementById('pin_location_pref') || {}).value || '').trim();
    const city = getLocationCityValue('pin');
    const climates = getSelectedLocationClimates('pin');
    const locValue = {
        name: name,
        tagAbbreviation: tagAbbreviation,
        prefecture: prefecture,
        city: city,
        climates: climates,
        climate: climates.join(',')
    };
    const already = (pdlLocations || []).some(l => String(l) === name);
    const pos = currentMarker.getPosition();
    const coords = [{ lat: pos.lat(), lng: pos.lng() }];
    const tempId = newAdminTempId_('tmp');
    const btn = document.getElementById('btnSaveLocationPin');
    if (btn) { btn.disabled = true; btn.textContent = '登録中...'; }

    try { if (infoWindow) infoWindow.close(); } catch (e) { }
    const modal = document.getElementById('modal');
    if (modal) modal.style.display = 'none';
    if (currentMarker) { currentMarker.setMap(null); currentMarker = null; }

    if (!already) applyOptimisticMasterChange_('location', 'add', locValue);
    createPolygonObject({
        id: tempId,
        name: name,
        coords: coords,
        color: '🏢',
        location: name,
        signFunction: window.LOCATION_PIN_SIGN_FUNCTION || '拠点',
        isMarker: true
    });
    const viewBtn = document.getElementById('btnViewMode');
    if (viewBtn) viewBtn.click();
    persistAdminInitCache_();
    showAdminSyncToast(already ? '✅ 地図に拠点ピンを置きました（同期中…）' : '✅ 拠点を追加しました（同期中…）', 'ok');

    // 地図ピン本体はマスタ登録の成否と切り離して必ず保存する
    // （以前はマスタ失敗時に savePolygon まで届かず、再読み込みで消えていた）
    let pinSaved = false;
    try {
        const payload = {
            name: name,
            coords: JSON.stringify(coords),
            color: '🏢',
            location: name,
            signFunction: window.LOCATION_PIN_SIGN_FUNCTION || '拠点',
            userName: currentUser
        };
        const id = await syncAdminCall_('savePolygon', payload, {
            key: 'savePolygon:' + tempId,
            op: 'savePolygon',
            tempId: tempId,
            payload: payload
        });
        if (id) {
            remapLoadedPolygonId_(tempId, id);
            pinSaved = true;
        }
        persistAdminInitCache_();
    } catch (e) {
        console.warn('location pin savePolygon failed', e);
        showAdminSyncToast('⚠️ 拠点ピンの保存に失敗しました（未同期として保持・自動再送します）: ' + (e.message || e), 'error');
    }

    if (!already) {
        try {
            const masterPayload = { masterType: 'location', manageAction: 'add', value: locValue, userName: currentUser };
            const list = await syncAdminCall_('manageMaster', masterPayload, {
                key: 'manageMaster:location:add:' + name,
                op: 'manageMaster',
                payload: masterPayload
            });
            if (Array.isArray(list)) applyMasterServerList_('location', list);
            persistAdminInitCache_();
        } catch (e) {
            const msg = String((e && e.message) || e || '');
            // 既にマスタにある名前なら選択肢側は問題ないので続行
            if (/既に登録|すでに登録|already/i.test(msg)) {
                if (!(pdlLocations || []).some(l => String(l) === name)) {
                    applyOptimisticMasterChange_('location', 'add', locValue);
                }
            } else {
                console.warn('location master add failed', e);
                showAdminSyncToast('⚠️ 拠点マスタへの追加に失敗しました: ' + msg, 'error');
            }
        }
    }

    if (pinSaved) {
        showAdminSyncToast('☁️ 拠点を保存しました', 'ok');
    }
};

window.previewPlacePinKind_ = (kind) => {
    if (!currentMarker || typeof window.placePinMarkerIcon_ !== 'function' || !map) return;
    try {
        currentMarker.setIcon(window.placePinMarkerIcon_(map.getZoom(), '地点', '', kind));
    } catch (e) { }
};

window.openPlacePinForm_ = (markerObj) => {
    const lat = markerObj && markerObj.getPosition ? markerObj.getPosition().lat() : null;
    const lng = markerObj && markerObj.getPosition ? markerObj.getPosition().lng() : null;
    const posLabel = (lat != null && lng != null) ? `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}` : '';
    const modal = document.getElementById('modal');
    const modalBody = document.getElementById('modalBody');
    if (!modal || !modalBody) {
        customAlert('登録画面を開けませんでした。ページを再読み込みしてください。');
        return;
    }
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const baseOptions = `<option value="">未設定</option>` + (pdlLocations || []).map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
    try { if (infoWindow) infoWindow.close(); } catch (e) { }
    modalBody.innerHTML = `
      <div style="width:min(92vw,380px);max-width:100%;box-sizing:border-box;padding:4px;text-align:left;color:#000;max-height:78vh;overflow-y:auto;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <h3 style="margin:0; color:#1565C0; font-size:18px;">📍 地点登録</h3>
          <span onclick="cancelMarkerForm_()" style="cursor:pointer; font-size:24px; color:#888; line-height:1;">×</span>
        </div>
        ${posLabel ? `<div style="font-size:11px; color:#888; margin-bottom:8px; text-align:center;">📍 ${posLabel}</div>` : ''}
        <div style="font-size:12px; color:#0D47A1; background:#E3F2FD; border:1px solid #90CAF9; border-radius:8px; padding:8px 10px; margin-bottom:10px; line-height:1.45;">看板や拠点とは別の目印です。出荷先の店舗や、作業で使う場所を地図に残せます。拠点の選択肢には追加されません。</div>
        <label style="font-size:12px; font-weight:bold; color:#555;">地点名 *</label>
        <input type="text" id="placePinName" class="form-input" placeholder="例: ○○農協、直売所、集荷場" style="margin-bottom:8px;">
        <div style="font-size:12px; font-weight:bold; color:#555; margin-bottom:4px;">種類</div>
        <label style="display:block; font-size:14px; margin-bottom:4px;"><input type="radio" name="placePinKind" value="ship" checked onchange="previewPlacePinKind_('ship')"> 🏪 出荷先店舗</label>
        <label style="display:block; font-size:14px; margin-bottom:8px;"><input type="radio" name="placePinKind" value="use" onchange="previewPlacePinKind_('use')"> 📌 利用する場所</label>
        <label style="font-size:12px; font-weight:bold; color:#555;">メモ</label>
        <textarea id="placePinMemo" class="form-input" rows="2" placeholder="例: 朝8時集荷、裏口から搬入" style="margin-bottom:8px; resize:vertical;"></textarea>
        <label style="font-size:12px; font-weight:bold; color:#555;">関連する拠点（任意）</label>
        <select id="placePinBase" class="form-input" style="margin-bottom:4px;">${baseOptions}</select>
        <div style="font-size:11px; color:#777; margin-bottom:8px;">どの拠点から使う場所かだけ残します。地点名そのものは拠点にはなりません。</div>
        <div style="display:flex; gap:8px; margin-top:14px;">
          <button type="button" id="btnSavePlacePin" onclick="savePlacePin_()" style="background:#1565C0;color:#fff;flex:2;padding:12px;border-radius:6px;border:none;font-weight:bold;cursor:pointer;">地点を登録</button>
          <button type="button" onclick="cancelMarkerForm_()" style="background:#ccc;color:#333;flex:1;padding:12px;border-radius:6px;border:none;font-weight:bold;cursor:pointer;">キャンセル</button>
        </div>
      </div>`;
    modal.style.display = 'flex';
    setTimeout(() => {
        const nameEl = document.getElementById('placePinName');
        if (nameEl) nameEl.focus();
    }, 10);
};

window.savePlacePin_ = async () => {
    const nameEl = document.getElementById('placePinName');
    const name = nameEl ? String(nameEl.value || '').trim() : '';
    if (!name) { customAlert('地点名を入力してください'); return; }
    if (!currentMarker) { customAlert('位置が設定されていません。地図をタップしてから登録してください。'); return; }
    const kindEl = document.querySelector('input[name="placePinKind"]:checked');
    const kind = kindEl ? kindEl.value : 'ship';
    const meta = (typeof window.placePinKindMeta_ === 'function') ? window.placePinKindMeta_(kind) : { kind: kind === 'ship' ? 'ship' : 'use', emoji: kind === 'ship' ? '🏪' : '📌', label: kind === 'ship' ? '出荷先' : '利用場所' };
    const memo = String((document.getElementById('placePinMemo') || {}).value || '').trim();
    const base = String((document.getElementById('placePinBase') || {}).value || '').trim();
    const pos = currentMarker.getPosition();
    const coords = [{ lat: pos.lat(), lng: pos.lng() }];
    const tempId = newAdminTempId_('tmp');
    const btn = document.getElementById('btnSavePlacePin');
    if (btn) { btn.disabled = true; btn.textContent = '登録中...'; }
    const signFunction = window.PLACE_PIN_SIGN_FUNCTION || '地点';

    try { if (infoWindow) infoWindow.close(); } catch (e) { }
    const modal = document.getElementById('modal');
    if (modal) modal.style.display = 'none';
    if (currentMarker) { currentMarker.setMap(null); currentMarker = null; }

    createPolygonObject({
        id: tempId,
        name: name,
        coords: coords,
        color: meta.emoji,
        location: base,
        signFunction: signFunction,
        placeKind: meta.kind,
        placeMemo: memo,
        isMarker: true
    });
    const viewBtn = document.getElementById('btnViewMode');
    if (viewBtn) viewBtn.click();
    persistAdminInitCache_();
    showAdminSyncToast('✅ 地点を置きました（同期中…）', 'ok');

    try {
        const payload = {
            name: name,
            coords: JSON.stringify(coords),
            color: meta.emoji,
            location: base,
            signFunction: signFunction,
            placeKind: meta.kind,
            placeMemo: memo,
            userName: currentUser
        };
        const id = await syncAdminCall_('savePolygon', payload, {
            key: 'savePolygon:' + tempId,
            op: 'savePolygon',
            tempId: tempId,
            payload: payload
        });
        if (id) remapLoadedPolygonId_(tempId, id);
        persistAdminInitCache_();
        showAdminSyncToast('☁️ 地点を保存しました', 'ok');
    } catch (e) {
        console.warn('place pin savePolygon failed', e);
        showAdminSyncToast('⚠️ 地点の保存に失敗しました（未同期として保持・自動再送します）: ' + (e.message || e), 'error');
    }
};

window.saveM = async () => {
    const isParent = !!(window._signRegState && window._signRegState.signKind === 'parent');
    const nameEl = document.getElementById('mName');
    const n = nameEl ? String(nameEl.value || '').trim() : '';
    if (!n) { customAlert(isParent ? "大看板名を入力してください" : "看板名を入力してください"); return; }
    if (!currentMarker) { customAlert("位置が設定されていません。地図をタップしてから登録してください。"); return; }
    const ic = (document.getElementById('selIco') || {}).value || (isParent ? '🪧' : '📍');
    const funcEl = document.getElementById('mFunc');
    const funcType = isParent ? '大看板' : (funcEl ? String(funcEl.value || '').trim() : '機能なし');
    const pos = currentMarker.getPosition();
    const coords = [{ lat: pos.lat(), lng: pos.lng() }];
    const locEl = document.getElementById('mLoc');
    const loc = locEl ? String(locEl.value || '').trim() : '';
    const parentSignId = '';
    const photos = Array.isArray(window._pendingSignRegPhotos) ? window._pendingSignRegPhotos.slice() : [];
    const tempId = newAdminTempId_('tmp');
    const btn = document.getElementById('btnSaveSignMarker');
    if (btn) { btn.disabled = true; btn.textContent = '登録中...'; }

    const now = new Date();
    const ymd = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')}`;
    const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const localPhotos = photos.length
        ? [{
            id: 'local_sign_' + Date.now(),
            type: 'growth',
            date: ymd,
            time: hm,
            author: currentUser || '',
            urls: photos.map(p => p.base64).filter(Boolean),
            data: { notes: isParent ? '大看板登録時' : '看板登録時' },
            _pendingSync: true
        }]
        : [];

    try { if (infoWindow) infoWindow.close(); } catch (e) { }
    const modal = document.getElementById('modal');
    if (modal) modal.style.display = 'none';
    if (currentMarker) { currentMarker.setMap(null); currentMarker = null; }
    window._pendingSignRegPhotos = [];

    createPolygonObject({
        id: tempId,
        name: n,
        coords,
        color: ic,
        location: loc,
        signFunction: funcType,
        parentSignId: parentSignId,
        isMarker: true,
        isParentSign: isParent,
        isParent: isParent,
        photos: localPhotos
    });
    document.getElementById('btnViewMode').click();
    persistAdminInitCache_();
    showAdminSyncToast(photos.length ? '✅ 反映しました（写真も同期中…）' : '✅ 反映しました（同期中…）', 'ok');

    const payload = {
        name: n,
        coords: JSON.stringify(coords),
        color: ic,
        location: loc,
        signFunction: funcType,
        parentSignId: parentSignId,
        userName: currentUser
    };
    try {
        const id = await syncAdminCall_('savePolygon', payload, {
            key: 'savePolygon:' + tempId,
            op: 'savePolygon',
            tempId,
            payload
        });
        remapLoadedPolygonId_(tempId, id);
        if (id && loadedPolygons[id]) {
            loadedPolygons[id].parentSignId = parentSignId;
            if (isParent) {
                loadedPolygons[id].isParentSign = true;
                loadedPolygons[id].isParent = true;
                loadedPolygons[id].signFunction = '大看板';
            }
        }
        if (window.SignGroup) window.SignGroup.refreshMarkers();
        if (photos.length && id) {
            try {
                const updated = await callGAS('saveRecord', {
                    id: id,
                    name: n,
                    author: currentUser,
                    recordType: 'growth',
                    data: { notes: isParent ? '大看板登録時' : '看板登録時' },
                    photos: photos
                });
                if (loadedPolygons[id] && Array.isArray(updated)) {
                    loadedPolygons[id].photos = updated;
                } else if (loadedPolygons[id] && localPhotos.length) {
                    loadedPolygons[id].photos = localPhotos.map(ph => Object.assign({}, ph, { _pendingSync: false }));
                }
                showAdminSyncToast('☁️ 看板と写真を保存しました', 'ok');
            } catch (photoErr) {
                console.warn('sign photo save failed', photoErr);
                showAdminSyncToast('⚠️ 看板は保存済み。写真の同期に失敗しました', 'error');
            }
        } else {
            showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
        }
        persistAdminInitCache_();

        // 大看板を登録した場合、続けて小看板の紐付け選択を促す
        if (isParent && id) {
            setTimeout(async () => {
                const ok = await customConfirm(`🪧 大看板「${n}」を登録しました！\n\n続けて、この大看板に束ねる小看板を地図から選びますか？`);
                if (ok && typeof window.startAdminSignGroupMapSelect === 'function') {
                    window.startAdminSignGroupMapSelect(id);
                }
            }, 300);
        }
    } catch (e) {
        showAdminSyncToast('⚠️ 保存に失敗しました: ' + (e.message || e), 'error');
    }
};

// 隣の筆程度のすき間までは合体可。それ以上離れた塊が残るときは合体しない
function fudeSelectionIsDisconnected_(paths) {
    if (!paths || paths.length < 2 || typeof turf === 'undefined') return false;
    const polys = [];
    paths.forEach(path => {
        if (!path || path.length < 3) return;
        const coords = path.map(p => [p.lng(), p.lat()]);
        const first = coords[0];
        const last = coords[coords.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) coords.push([first[0], first[1]]);
        try { polys.push(turf.polygon([coords])); } catch (e) { }
    });
    if (polys.length < 2) return false;
    let buffered = polys;
    try {
        buffered = polys.map(p => turf.buffer(p, 0.005, { units: 'kilometers' }));
    } catch (e) { }
    let unionPoly = buffered[0];
    for (let i = 1; i < buffered.length; i++) {
        try {
            const next = turf.union(unionPoly, buffered[i]);
            if (!next) return true;
            unionPoly = next;
        } catch (e) {
            return true;
        }
    }
    if (!unionPoly || !unionPoly.geometry) return true;
    if (unionPoly.geometry.type !== 'MultiPolygon') return false;
    const parts = (unionPoly.geometry.coordinates || []).filter(polyCoords => {
        try { return turf.area(turf.polygon([polyCoords[0]])) > 1; } catch (e) { return true; }
    });
    return parts.length > 1;
}

// 選択中の筆ポリゴンパスを合体して LatLng 配列を返す
function mergeFudePathsToLatLngs(paths) {
    if (!paths || paths.length === 0) return null;
    if (paths.length === 1) {
        return paths[0].map(p => new google.maps.LatLng(p.lat(), p.lng()));
    }
    if (fudeSelectionIsDisconnected_(paths)) {
        customAlert('離れた位置の圃場は合体できません。近い筆だけを選ぶか、マルチモードで1件ずつ登録してください。');
        return null;
    }
    if (typeof turf === 'undefined') {
        customAlert("図形結合ライブラリ(turf)が読み込まれていません。");
        return null;
    }
    try {
        let turfPolys = paths.map(path => {
            let coords = path.map(p => [p.lng(), p.lat()]);
            coords.push([path[0].lng(), path[0].lat()]);
            return turf.polygon([coords]);
        });
        let bufferedPolys = turfPolys;
        try {
            bufferedPolys = turfPolys.map(p => turf.buffer(p, 0.005, { units: 'kilometers' }));
        } catch (e) { console.warn("膨張スキップ"); }

        let unionPoly = bufferedPolys[0];
        for (let i = 1; i < bufferedPolys.length; i++) {
            try {
                unionPoly = turf.union(unionPoly, bufferedPolys[i]);
            } catch (e) { console.warn("結合スキップ"); }
        }
        try {
            let shrunkPoly = turf.buffer(unionPoly, -0.005, { units: 'kilometers' });
            if (shrunkPoly) unionPoly = shrunkPoly;
        } catch (e) { console.warn("縮小スキップ"); }

        let bestCoords = null;
        if (unionPoly.geometry.type === 'Polygon') {
            bestCoords = unionPoly.geometry.coordinates[0];
        } else if (unionPoly.geometry.type === 'MultiPolygon') {
            let largestArea = -1;
            unionPoly.geometry.coordinates.forEach(polyCoords => {
                let pArea = turf.area(turf.polygon([polyCoords[0]]));
                if (pArea > largestArea) { largestArea = pArea; bestCoords = polyCoords[0]; }
            });
        }
        if (!bestCoords) return null;
        let mergedPath = bestCoords.map(c => new google.maps.LatLng(c[1], c[0]));
        mergedPath.pop();
        return mergedPath;
    } catch (err) {
        console.error("結合エラー:", err);
        customAlert("図形の結合に失敗しました。");
        return null;
    }
}

function clearEditFudeSelection() {
    if (window.selectedFudePolygons) {
        window.selectedFudePolygons.forEach(p => { if (p) p.setMap(null); });
    }
    window.selectedFudePolygons = [];
    window.selectedFudePaths = [];
    const hint = document.getElementById('editFudeHint');
    if (hint) hint.innerText = '';
}

document.getElementById('editLoadFudeBtn').onclick = async () => {
    const btn = document.getElementById('editLoadFudeBtn');
    const originalText = window.FUDE_BTN_IDLE || "✏️ 筆ポリから";
    btn.innerHTML = "🔍 読込中...";
    btn.disabled = true;
    window.isMapLoadingFude = true;
    window.isEditingFude = true;
    clearEditFudeSelection();
    const hint = document.getElementById('editFudeHint');
    if (hint) hint.innerText = '筆ポリを複数タップして選択し、「確定」で合体';

    try {
        const prefName = await window.resolvePrefectureFromMap();
        if (!prefName) {
            customAlert("現在のエリアの住所を取得できませんでした。");
            window.isEditingFude = false;
            return;
        }
        if (!fudeFiles[prefName]) {
            customAlert(`現在のエリア（${prefName || '不明'}）の農地データはシステムに登録されていません。`);
            window.isEditingFude = false;
            return;
        }

        const regionData = fudeFiles[prefName];
        const files = regionData.files || [];
        const allCached = files.length > 0 && files.every(f => window.fudeCache && window.fudeCache[f]);

        // 同県が既読込、または先読み済みならネット待ちなしで即表示
        if (window.loadedFudeRegion === prefName || allCached) {
            window.loadedFudeRegion = prefName;
            setFudeVisibility(true);
            // 同一ビューポートなら renderKey でスキップ、移動後なら再構築
            window.refreshFudeMapData(true);
            return;
        }

        if (window.loadedFudeRegion !== null) {
            map.data.forEach(function (feature) { map.data.remove(feature); });
            window._fudeDataLayerCount = 0;
            window._lastFudeRenderKey = '';
        }
        window.loadedFudeRegion = prefName;

        btn.innerHTML = `⏳ 0/${files.length}`;
        map.setOptions({ draggableCursor: 'wait' });
        setFudeVisibility(true);

        let unlockedEarly = false;
        const unlockUi = () => {
            if (unlockedEarly) return;
            unlockedEarly = true;
            btn.disabled = false;
            window.isMapLoadingFude = false;
            map.setOptions({ draggableCursor: null });
        };

        await window.fetchFudeFilesParallel(regionData, {
            onProgress: (d, t) => {
                btn.innerHTML = `⏳ ${d}/${t}`;
            },
            onFirstReady: () => {
                window.refreshFudeMapData(true);
                unlockUi();
                btn.innerHTML = `⏳ 追加読込中...`;
            }
        });
        window.refreshFudeMapData(true);
        unlockUi();
    } catch (e) {
        console.error(e);
        customAlert("筆ポリの読み込みに失敗しました: " + (e.message || e));
        window.isEditingFude = false;
    } finally {
        btn.innerHTML = window.isFudeVisibleFlag
            ? (window.FUDE_BTN_SHOWING || '✏️ 筆ポリ表示中')
            : originalText;
        btn.disabled = false;
        window.isMapLoadingFude = false;
        map.setOptions({ draggableCursor: null });
        if (typeof window.syncFudeLoadButtonLabels_ === 'function') window.syncFudeLoadButtonLabels_();
    }
};

document.getElementById('saveShapeBtn').onclick = () => {
    const p = loadedPolygons[editingId];
    if (!p) return;

    // 筆ポリ複数選択がある場合は合体して適用してから保存
    if (window.isEditingFude && window.selectedFudePaths && window.selectedFudePaths.length > 0 && p.polygon) {
        const selCount = window.selectedFudePaths.length;
        const merged = mergeFudePathsToLatLngs(window.selectedFudePaths);
        if (!merged) return;
        p.polygon.setPath(merged);
        clearEditFudeSelection();
        if (selCount > 1) customAlert(`${selCount}件の筆ポリゴンを合体して適用しました。`);
    }

    window.isEditingFude = false;
    setFudeVisibility(false);
    if (p.isMarker) {
        const pos = p.marker.getPosition(); p.marker.setDraggable(false);
        p.coords = [{ lat: pos.lat(), lng: pos.lng() }];
    }
    else {
        p.polygon.setEditable(false);
        const path = p.polygon.getPath().getArray().map(pt => ({ lat: pt.lat(), lng: pt.lng() }));
        const area = Math.round(google.maps.geometry.spherical.computeArea(p.polygon.getPath()) / 100);
        p.area = area;
        p.coords = path;
        p.marker.setMap(null);
        p.marker = createLabelMarker(p.name, path, p.color, area);
    }
    document.getElementById('editShapePanel').style.display = 'none'; editingId = null;
    if (typeof window.exitShapeEditFocusMode_ === 'function') window.exitShapeEditFocusMode_();
    showAdminSyncToast('✅ 反映しました（同期中…）', 'ok');
    syncUpdatePolygon_(p).then(ok => { if (ok) showAdminSyncToast('☁️ サーバーへ保存完了', 'ok'); });
};
document.getElementById('cancelShapeBtn').onclick = () => {
    window.isEditingFude = false;
    clearEditFudeSelection();
    setFudeVisibility(false);
    const p = loadedPolygons[editingId];
    if (p.isMarker) { p.marker.setDraggable(false); p.marker.setPosition(originalCoordsForEdit[0]); }
    else { p.polygon.setEditable(false); p.polygon.setPath(originalCoordsForEdit); }
    document.getElementById('editShapePanel').style.display = 'none'; editingId = null;
    if (typeof window.exitShapeEditFocusMode_ === 'function') window.exitShapeEditFocusMode_();
};

window.executeNavigation = (id) => { const p = loadedPolygons[id]; let lat, lng; if (p.isMarker) { lat = p.marker.getPosition().lat(); lng = p.marker.getPosition().lng(); } else { const b = new google.maps.LatLngBounds(); p.polygon.getPath().forEach(pt => b.extend(pt)); lat = b.getCenter().lat(); lng = b.getCenter().lng(); } window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`, '_blank'); };

window.openLocationInGoogleMaps_ = (id) => {
    const p = loadedPolygons[id];
    if (!p) return;
    const customUrl = String(p.googleMapsUrl || '').trim();
    if (/^https?:\/\//i.test(customUrl)) {
        window.open(customUrl, '_blank', 'noopener,noreferrer');
        return;
    }
    let lat = NaN, lng = NaN;
    if (p.marker && typeof p.marker.getPosition === 'function' && p.marker.getPosition()) {
        const pos = p.marker.getPosition();
        lat = typeof pos.lat === 'function' ? Number(pos.lat()) : Number(pos.lat);
        lng = typeof pos.lng === 'function' ? Number(pos.lng()) : Number(pos.lng);
    } else if (p.polygon && typeof p.polygon.getPath === 'function') {
        const b = new google.maps.LatLngBounds();
        p.polygon.getPath().forEach(pt => b.extend(pt));
        const c = b.getCenter();
        lat = Number(c.lat());
        lng = Number(c.lng());
    } else if (Array.isArray(p.coords) && p.coords.length > 0) {
        const c0 = p.coords[0];
        lat = (typeof c0.lat === 'function') ? Number(c0.lat()) : Number(c0.lat);
        lng = (typeof c0.lng === 'function') ? Number(c0.lng()) : Number(c0.lng);
    }
    if (!isFinite(lat) || !isFinite(lng)) return;
    const query = encodeURIComponent(`${lat.toFixed(6)},${lng.toFixed(6)}`);
    window.open(`https://www.google.com/maps/search/?api=1&query=${query}`, '_blank', 'noopener,noreferrer');
};

window.copyFieldUrl = function (id) {
    const input = document.getElementById('fieldShareUrl_' + id);
    if (!input) return;
    const url = input.value;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(() => {
            if (typeof customAlert === 'function') customAlert('📋 圃場のURLをコピーしました！');
            else alert('📋 圃場のURLをコピーしました！');
        }).catch(() => {
            input.select();
            document.execCommand('copy');
            if (typeof customAlert === 'function') customAlert('📋 圃場のURLをコピーしました！');
            else alert('📋 圃場のURLをコピーしました！');
        });
    } else {
        input.select();
        document.execCommand('copy');
        if (typeof customAlert === 'function') customAlert('📋 圃場のURLをコピーしました！');
        else alert('📋 圃場のURLをコピーしました！');
    }
};

window.shareFieldUrl = function (id, fieldName) {
    const input = document.getElementById('fieldShareUrl_' + id);
    if (!input) return;
    const url = input.value;
    const title = fieldName || '圃場情報';
    if (navigator.share) {
        // 多くの共有先は title を無視するため、圃場名は text に入れる
        navigator.share({
            title: title,
            text: title,
            url: url
        }).catch(err => {
            if (err && err.name !== 'AbortError') {
                copyFieldUrl(id);
            }
        });
    } else {
        copyFieldUrl(id);
    }
};

window.openM = (id) => {
    const p = loadedPolygons[id], isU = (p.status === '未使用（返却）' || p.status === '未使用');
    const locPin = isAdminLocationPin_(p);
    const placePin = !locPin && isAdminPlacePin_(p);
    const placeMeta = placePin ? adminPlacePinMeta_(p) : null;
    const placeMemoHtml = placePin && String(p.placeMemo || '').trim()
        ? `<div style="font-size:11px; color:#555; margin-top:4px; line-height:1.4; white-space:pre-wrap;">${String(p.placeMemo).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>`
        : '';
    const titleHtml = p.isMarker
        ? (locPin
            ? `<div style="font-size:22px; line-height:1; margin-bottom:4px;">🏢</div><b>${p.name}</b><div style="font-size:11px; color:#F57F17; font-weight:bold; margin-top:2px;">拠点</div>`
            : (placePin
                ? `<div style="font-size:22px; line-height:1; margin-bottom:4px;">${placeMeta.emoji}</div><b>${p.name}</b><div style="font-size:11px; color:${placeMeta.ink}; font-weight:bold; margin-top:2px;">地点・${placeMeta.label}</div>${placeMemoHtml}`
                : `<div style="font-size:28px; line-height:1; margin-bottom:5px;">${((String(p.name || '').indexOf('排水口') >= 0 || String(p.name || '').indexOf('水落口') >= 0) && (!p.color || p.color === '🕳️')) ? '🚩' : p.color}</div><b>${p.name}</b>`))
        : `<b>${p.name}</b>`;

    let ridgeStr = ''; if (!p.isMarker && p.ridgeDir && p.ridgeWidth) { const ridges = calcRidges(p.coords, p.ridgeDir, p.ridgeWidth); ridgeStr = `<br><span style="color:#2196F3; font-weight:bold;">📏 約${ridges}畝 (${p.ridgeDir} / ${p.ridgeWidth}cm)</span>`; }

    let centerLat = '', centerLng = '';
    if (p.marker && typeof p.marker.getPosition === 'function' && p.marker.getPosition()) {
        const pos = p.marker.getPosition();
        centerLat = typeof pos.lat === 'function' ? pos.lat().toFixed(6) : parseFloat(pos.lat).toFixed(6);
        centerLng = typeof pos.lng === 'function' ? pos.lng().toFixed(6) : parseFloat(pos.lng).toFixed(6);
    } else if (p.polygon && typeof p.polygon.getPath === 'function') {
        const b = new google.maps.LatLngBounds();
        p.polygon.getPath().forEach(pt => b.extend(pt));
        const c = b.getCenter();
        centerLat = c.lat().toFixed(6);
        centerLng = c.lng().toFixed(6);
    } else if (Array.isArray(p.coords) && p.coords.length > 0) {
        let latSum = 0, lngSum = 0;
        p.coords.forEach(pt => {
            const pLat = (typeof pt.lat === 'function') ? pt.lat() : parseFloat(pt.lat);
            const pLng = (typeof pt.lng === 'function') ? pt.lng() : parseFloat(pt.lng);
            latSum += pLat;
            lngSum += pLng;
        });
        centerLat = (latSum / p.coords.length).toFixed(6);
        centerLng = (lngSum / p.coords.length).toFixed(6);
    }
    const fieldUrl = buildFieldShareUrl(id, centerLat, centerLng);
    const safeName = String(p.name || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');

    let signGroupInfo = '';
    if (p.isMarker && !locPin && !placePin && window.SignGroup) {
        if (window.SignGroup.isParentSign(p)) {
            const children = window.SignGroup.getChildren(p.id, loadedPolygons);
            signGroupInfo = `<div style="background:#EDE7F6; color:#4A148C; border:1px solid #D1C4E9; border-radius:6px; padding:6px; margin-bottom:8px; font-size:11px; text-align:left;">
                <b>🪧 大看板</b>（小看板 ${children.length}件を束ねています）
                <div style="font-size:10px; color:#6A1B9A; margin-top:2px;">${children.map(c => c.name || c.id).join('、') || 'なし'}</div>
                <button type="button" onclick="startAdminSignGroupMapSelect('${id}')" style="width:100%; margin-top:6px; background:#6A1B9A; color:white; border:none; border-radius:4px; padding:6px 0; font-size:11px; font-weight:bold; cursor:pointer;">🗺️ 束ねる小看板を地図から編集 (${children.length}件)</button>
            </div>`;
        } else if (window.SignGroup.isChildSign(p)) {
            const parentPoly = loadedPolygons[window.SignGroup.getParentId(p)];
            const parentName = parentPoly ? parentPoly.name : '大看板';
            signGroupInfo = `<div style="background:#FFF3E0; color:#E65100; border:1px solid #FFE0B2; border-radius:6px; padding:6px; margin-bottom:8px; font-size:11px; text-align:left;">
                <b>↳ 小看板</b>（親看板: ${parentName} に束ねられています）
                <button type="button" onclick="removeAdminSignFromGroup_('${id}')" style="width:100%; margin-top:6px; background:#E65100; color:white; border:none; border-radius:4px; padding:6px 0; font-size:11px; font-weight:bold; cursor:pointer;">❌ 大看板への束ねを解除する</button>
            </div>`;
        } else {
            // 通常の小看板（小看板から大看板への変更は行わない）
            signGroupInfo = '';
        }
    }

    let h = `<div style="text-align:center;width:240px;max-width:100%;box-sizing:border-box;padding:4px;color:#333;font-family:sans-serif;">${titleHtml}<br>${signGroupInfo}<div style="font-size:11px; color:#555; margin-bottom:8px;">${!p.isMarker ? (isU ? '<span style="background:#999;color:white;padding:2px 4px;font-size:11px;border-radius:4px;">未使用</span> ' : '') + (p.location || '-') + ' / ' + (p.condition || '-') + (p.soilType ? ' / ' + p.soilType : '') + ' / ' + p.area + 'a' + ridgeStr + '<hr style="margin:6px 0;">' : ''}</div>`;

    if (!p.isMarker) h += `<div style="display:flex;gap:4px;margin-bottom:8px;width:100%;"><button onclick="showToukiInfo('${id}')" style="background:#2196F3;color:white;flex:1;padding:8px 0;font-size:12px;border-radius:4px;border:none;white-space:nowrap;cursor:pointer;">📋登記情報</button><button onclick="openAddTouki('${id}')" style="background:#4CAF50;color:white;flex:1;padding:8px 0;font-size:12px;border-radius:4px;border:none;white-space:nowrap;cursor:pointer;">➕登記登録</button></div><div style="display:flex;gap:4px;margin-bottom:8px;width:100%;"><button onclick="startMerge('${id}')" style="background:#FF9800;color:white;flex:1;padding:8px 0;font-size:12px;border-radius:4px;border:none;white-space:nowrap;cursor:pointer;">🚜統合</button><button onclick="execDuplicate('${id}')" style="background:#9C27B0;color:white;flex:1;padding:8px 0;font-size:12px;border-radius:4px;border:none;white-space:nowrap;cursor:pointer;">✂️複製</button><button onclick="openAdvancedSplit('${id}')" style="background:#E91E63;color:white;flex:1;padding:8px 0;font-size:12px;border-radius:4px;border:none;white-space:nowrap;cursor:pointer;">✂️分割</button></div>`;
    if (p.isMarker && signKeepsMaterials_(p)) {
        h += `<button type="button" onclick="openAdminMaterialForm_('${id}')" style="width:100%; margin-bottom:8px; background:#5D4037; color:#fff; border:none; border-radius:4px; padding:9px 0; font-size:13px; font-weight:bold; cursor:pointer;">📦 資材を登録</button>`;
    }
    const safePrintId = String(id || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
    if (locPin) {
        h += `<button type="button" onclick="window.openLocationInGoogleMaps_('${safePrintId}')" style="width:100%; margin-bottom:8px; background:#1A73E8; color:#fff; border:none; border-radius:4px; padding:8px 0; font-size:12px; font-weight:bold; cursor:pointer;">🗺️ Googleマップを開く</button>`;
    } else {
        h += `<button type="button" onclick="window.openMapPrintGuide_ && window.openMapPrintGuide_({ targetId: '${safePrintId}' })" style="width:100%; margin-bottom:8px; background:#1565C0; color:#fff; border:none; border-radius:4px; padding:8px 0; font-size:12px; font-weight:bold; cursor:pointer;">🖨️ 道案内マップを拡大・印刷</button>`;
    }
    if (!p.isMarker) {
        h += `<div style="display:flex;gap:4px;margin-bottom:4px;width:100%;"><button onclick="openAttr('${id}')" style="flex:1;background:#f0f0f0;padding:8px 0;font-size:11px;border-radius:4px;color:#333;border:1px solid #ccc;white-space:nowrap;cursor:pointer;">情報変更</button><button onclick="actionEditShape('${id}')" style="flex:1;background:#f0f0f0;padding:8px 0;font-size:11px;border-radius:4px;color:#333;border:1px solid #ccc;white-space:nowrap;cursor:pointer;">範囲変更</button></div>`;
        h += `<div style="display:flex;gap:4px;width:100%;"><button onclick="openCadRegistry('${id}')" style="flex:1;background:#FF9800;color:white;padding:8px 0;font-size:11px;border-radius:4px;border:none;white-space:nowrap;cursor:pointer;">🚜 畝CADを開く</button><button onclick="actionDelete('${id}')" style="flex:1;background:#ffebee;color:red;padding:8px 0;font-size:11px;border-radius:4px;border:1px solid #f44336;white-space:nowrap;cursor:pointer;">削除</button></div></div>`;
    } else if (locPin) {
        h += `<div style="display:flex;gap:4px;margin-bottom:4px;width:100%;"><button onclick="openAttr('${id}')" style="flex:1;background:#FFF8E1;padding:8px 0;font-size:11px;border-radius:4px;color:#E65100;border:1px solid #FFB74D;white-space:nowrap;cursor:pointer;font-weight:bold;">拠点名を変更</button></div>`;
        h += `<div style="display:flex;gap:4px;width:100%;"><button onclick="actionEditShape('${id}')" style="flex:1;background:#f0f0f0;padding:8px 0;font-size:11px;border-radius:4px;color:#333;border:1px solid #ccc;white-space:nowrap;cursor:pointer;">位置を移動</button><button onclick="actionDelete('${id}')" style="flex:1;background:#ffebee;color:red;padding:8px 0;font-size:11px;border-radius:4px;border:1px solid #f44336;white-space:nowrap;cursor:pointer;">削除</button></div></div>`;
    } else if (placePin) {
        h += `<div style="display:flex;gap:4px;margin-bottom:4px;width:100%;"><button onclick="openAttr('${id}')" style="flex:1;background:#E3F2FD;padding:8px 0;font-size:11px;border-radius:4px;color:#1565C0;border:1px solid #90CAF9;white-space:nowrap;cursor:pointer;font-weight:bold;">地点を変更</button></div>`;
        h += `<div style="display:flex;gap:4px;width:100%;"><button onclick="actionEditShape('${id}')" style="flex:1;background:#f0f0f0;padding:8px 0;font-size:11px;border-radius:4px;color:#333;border:1px solid #ccc;white-space:nowrap;cursor:pointer;">位置を移動</button><button onclick="actionDelete('${id}')" style="flex:1;background:#ffebee;color:red;padding:8px 0;font-size:11px;border-radius:4px;border:1px solid #f44336;white-space:nowrap;cursor:pointer;">削除</button></div></div>`;
    } else {
        h += `<div style="display:flex;gap:4px;margin-bottom:4px;width:100%;"><button onclick="openAttr('${id}')" style="flex:1;background:#f0f0f0;padding:8px 0;font-size:11px;border-radius:4px;color:#333;border:1px solid #ccc;white-space:nowrap;cursor:pointer;">情報変更</button><button onclick="openCol('${id}')" style="flex:1;background:#f0f0f0;padding:8px 0;font-size:11px;border-radius:4px;color:#333;border:1px solid #ccc;white-space:nowrap;cursor:pointer;">アイコン変更</button></div>`;
        h += `<div style="display:flex;gap:4px;width:100%;"><button onclick="actionEditShape('${id}')" style="flex:1;background:#f0f0f0;padding:8px 0;font-size:11px;border-radius:4px;color:#333;border:1px solid #ccc;white-space:nowrap;cursor:pointer;">範囲変更</button><button onclick="actionDelete('${id}')" style="flex:1;background:#ffebee;color:red;padding:8px 0;font-size:11px;border-radius:4px;border:1px solid #f44336;white-space:nowrap;cursor:pointer;">削除</button></div></div>`;
    }
    infoWindow.setContent(h); infoWindow.setPosition(p.isMarker ? p.marker.getPosition() : p.marker.getPosition()); infoWindow.open(map);
    if (!p.isMarker && typeof window.cadPrefetchRegistry_ === 'function') {
        window.cadPrefetchRegistry_(id);
    }
};

window.openAdminMaterialForm_ = (signId) => {
    const p = loadedPolygons[signId];
    if (!p) return;
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const modal = document.getElementById('modal');
    const body = document.getElementById('modalBody');
    if (!modal || !body) return;
    try { infoWindow.close(); } catch (e) { }
    body.innerHTML = `
      <div style="width:min(92vw,360px);text-align:left;color:#333;padding:4px;box-sizing:border-box;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h3 style="margin:0;color:#5D4037;font-size:18px;">📦 資材を登録</h3>
          <span onclick="document.getElementById('modal').style.display='none'" style="cursor:pointer;font-size:24px;color:#888;line-height:1;">×</span>
        </div>
        <div style="font-size:12px;color:#666;margin-bottom:10px;">保管場所：${esc(p.name)}</div>
        <label style="font-size:11px;font-weight:bold;">資材名</label>
        <input type="text" id="admMatName" class="form-input" placeholder="例：尿素" style="margin-bottom:8px;">
        <div style="display:flex;gap:6px;margin-bottom:8px;">
          <div style="flex:1;"><label style="font-size:11px;font-weight:bold;">容量</label><input type="text" id="admMatSize" class="form-input" placeholder="20"></div>
          <div style="flex:1;"><label style="font-size:11px;font-weight:bold;">容量単位</label><input type="text" id="admMatVol" class="form-input" placeholder="kg"></div>
          <div style="flex:1;"><label style="font-size:11px;font-weight:bold;">在庫単位</label><input type="text" id="admMatUnit" class="form-input" placeholder="袋"></div>
        </div>
        <label style="font-size:11px;font-weight:bold;">初期数量</label>
        <input type="number" id="admMatStock" class="form-input" placeholder="0" style="margin-bottom:12px;">
        <button type="button" id="admMatSaveBtn" onclick="saveAdminMaterial_('${signId}')" style="width:100%;background:#5D4037;color:#fff;border:none;border-radius:6px;padding:12px;font-weight:bold;cursor:pointer;">この倉庫に登録</button>
      </div>`;
    modal.style.display = 'flex';
};

window.saveAdminMaterial_ = async (signId) => {
    const p = loadedPolygons[signId];
    const nameEl = document.getElementById('admMatName');
    const name = nameEl ? String(nameEl.value || '').trim() : '';
    if (!p || !name) { customAlert('資材名を入力してください'); return; }
    const btn = document.getElementById('admMatSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = '登録しています…'; }
    try {
        const created = await callGAS('addMaterialToSign', {
            name: name,
            size: (document.getElementById('admMatSize') || {}).value || '',
            volUnit: (document.getElementById('admMatVol') || {}).value || '',
            stockUnit: (document.getElementById('admMatUnit') || {}).value || '',
            initialStock: (document.getElementById('admMatStock') || {}).value || '',
            photos: [],
            signId: signId,
            signName: p.name,
            userName: currentUser
        }, 0, { timeoutMs: 60000, jumpQueue: true });
        if (created && Array.isArray(pdlMaterials)) pdlMaterials.push(created);
        document.getElementById('modal').style.display = 'none';
        showAdminSyncToast('☁️ 「' + name + '」を倉庫に登録しました', 'ok', 4000);
    } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = 'この倉庫に登録'; }
        customAlert('資材を登録できませんでした: ' + ((e && e.message) || e));
    }
};

window.execDuplicate = async (id) => {
    if (!await customConfirm("同じ形で複製しますか？(登記IDも引き継がれます)")) return;
    const p = loadedPolygons[id];
    const inputName = await customPrompt(`複製後の新しい圃場名を入力してください。`, p.name + "_複製");
    if (!inputName) return;
    infoWindow.close();
    let newCoords = [];
    if (p.polygon) { const path = p.polygon.getPath(); if (path && typeof path.getArray === 'function') { path.getArray().forEach(pt => newCoords.push({ lat: pt.lat(), lng: pt.lng() })); } }
    if (newCoords.length === 0 && p.coords) { newCoords = typeof p.coords === 'string' ? JSON.parse(p.coords) : JSON.parse(JSON.stringify(p.coords)); }
    if (newCoords.length === 0) { customAlert("座標データが取得できませんでした。一度リロードしてください。"); return; }

    const tempId = newAdminTempId_('tmp');
    createPolygonObject({ id: tempId, name: inputName, coords: newCoords, color: p.color, photos: [], author: p.author, location: p.location, condition: p.condition, soilType: p.soilType || '', area: p.area, status: p.status, isMarker: false, linkedSigns: "", toukiId: p.toukiId });
    if (loadedPolygons[tempId]) { loadedPolygons[tempId].coords = newCoords; if (loadedPolygons[tempId].polygon) { loadedPolygons[tempId].polygon.setOptions({ zIndex: 9999 }); } }
    persistAdminInitCache_();
    actionEditShape(tempId);
    showAdminSyncToast('✅ 複製しました（同期中…）', 'ok');
    const payload = { id, newName: inputName, userName: currentUser };
    syncAdminCall_('splitField', payload, { key: 'splitField:' + tempId, op: 'splitField', tempId, payload }).then(newId => {
        remapLoadedPolygonId_(tempId, newId);
        persistAdminInitCache_();
        showAdminSyncToast('☁️ サーバーへ保存完了', 'ok');
    }).catch(() => { });
};

window.startAdminLinkSelect = (targetId) => {
    window.editingTargetForLink = targetId; window.isAdminMapSelecting = true; infoWindow.close();
    if (!document.getElementById('adminMapSelectUI')) {
        const div = document.createElement('div'); div.id = 'adminMapSelectUI'; div.style.cssText = 'display:none; position:fixed; top:20px; left:50%; transform:translateX(-50%); background:rgba(0,0,0,0.85); color:white; padding:15px; border-radius:12px; z-index:5000; align-items:center; gap:10px; width: 90%; max-width: 350px; box-shadow:0 4px 15px rgba(0,0,0,0.3); flex-wrap: wrap; justify-content: center;';
        div.innerHTML = `<div style="width:100%; text-align:center; font-weight:bold; font-size:14px; margin-bottom:5px;" id="adminMapSelectCount">🗺️ 対象の看板をタップ</div><button onclick="applyAdminMapSelect()" style="flex:1; background:#4CAF50; color:white; border:none; padding:10px; border-radius:6px; font-weight:bold; font-size:14px;">決定する</button><button onclick="cancelAdminMapSelect()" style="flex:1; background:#666; color:white; border:none; padding:10px; border-radius:6px; font-weight:bold; font-size:14px;">キャンセル</button>`;
        document.body.appendChild(div);
    }
    document.getElementById('adminMapSelectUI').style.display = 'flex';
    setTimeout(() => {
        if (window.pdlMachines) {
            updateAdminMapVisuals();
            return;
        }
        // 起動中の getInitData と二重に打たない
        if (window._adminInitDataInFlight) {
            Promise.resolve(window._adminInitDataInFlight).then(() => updateAdminMapVisuals()).catch(() => { });
            return;
        }
        loadInitData({ background: true, full: true });
    }, 10);
};

window.applyAdminMapSelect = () => {
    window.isAdminMapSelecting = false; document.getElementById('adminMapSelectUI').style.display = 'none';
    const z = map.getZoom();
    for (let id in loadedPolygons) {
        const p = loadedPolygons[id];
        if (p.isMarker && p.marker) {
            p.marker.setOpacity(1.0);
            if (isAdminLocationPin_(p)) {
                if (typeof window.refreshLocationPinMarker_ === 'function') window.refreshLocationPinMarker_(p.marker, p.name, z);
                else { p.marker.setVisible(true); if (p.labelConfig) p.marker.setLabel(p.labelConfig); }
            } else if (p.labelConfig) {
                p.marker.setLabel(null);
                if (z >= 17) p.marker.setLabel(p.labelConfig);
            }
        }
        else if (p.polygon) { const isU = (p.status === '未使用（返却）' || p.status === '未使用'); p.polygon.setOptions({ fillOpacity: isU ? 0.5 : 0.3, strokeOpacity: 1 }); }
    }
    window.isReturningFromLinkSelect = true; openAttr(window.editingTargetForLink);
    const targetP = loadedPolygons[window.editingTargetForLink]; if (targetP && targetP.marker) { infoWindow.setPosition(targetP.marker.getPosition()); infoWindow.open(map); }
};

window.cancelAdminMapSelect = () => {
    const p = loadedPolygons[window.editingTargetForLink]; window.tempLinkedSigns = p.linkedSigns ? p.linkedSigns.split(',').filter(String) : [];
    window.isAdminMapSelecting = false; document.getElementById('adminMapSelectUI').style.display = 'none';
    const z = map.getZoom();
    for (let id in loadedPolygons) {
        const p_other = loadedPolygons[id];
        if (p_other.isMarker && p_other.marker) {
            p_other.marker.setOpacity(1.0);
            if (isAdminLocationPin_(p_other)) {
                if (typeof window.refreshLocationPinMarker_ === 'function') window.refreshLocationPinMarker_(p_other.marker, p_other.name, z);
                else { p_other.marker.setVisible(true); if (p_other.labelConfig) p_other.marker.setLabel(p_other.labelConfig); }
            } else if (p_other.labelConfig) {
                p_other.marker.setLabel(null);
                if (z >= 17) p_other.marker.setLabel(p_other.labelConfig);
            }
        }
        else if (p_other.polygon) { const isU = (p_other.status === '未使用（返却）' || p_other.status === '未使用'); p_other.polygon.setOptions({ fillOpacity: isU ? 0.5 : 0.3, strokeOpacity: 1 }); }
    }
    window.isReturningFromLinkSelect = true; openAttr(window.editingTargetForLink);
    if (p && p.marker) { infoWindow.setPosition(p.marker.getPosition()); infoWindow.open(map); }
};

window.updateAdminMapVisuals = () => {
    const count = (window.tempLinkedSigns || []).length, btn = document.getElementById('btnLinkSignEdit'), countUI = document.getElementById('adminMapSelectCount');
    if (btn) btn.innerText = `🗺️ 看板を選択 (${count}件)`; if (countUI) countUI.innerText = `🗺️ 対象の看板 (${count}件選択中)`;

    // リンク選択モード以外では薄くしない（保存後の refresh で透明になる不具合防止）
    if (!window.isAdminMapSelecting) {
        for (let id in loadedPolygons) {
            const p = loadedPolygons[id];
            if (p && p.isMarker && p.marker) {
                try { p.marker.setOpacity(1.0); } catch (eOp) { }
            } else if (p && p.polygon) {
                const isU = (p.status === '未使用（返却）' || p.status === '未使用');
                p.polygon.setOptions({ fillOpacity: isU ? 0.5 : 0.3, strokeOpacity: 1 });
            }
        }
        try { google.maps.event.trigger(map, 'zoom_changed'); } catch (eZ) { }
        return;
    }

    const validSignIds = [];
    (window.pdlMachines || []).forEach(m => { if (m.fuel && m.fuel.includes('軽油')) { if (m.signId) validSignIds.push(String(m.signId).trim().toLowerCase()); if (m.currentLocId) validSignIds.push(String(m.currentLocId).trim().toLowerCase()); } });
    for (let id in loadedPolygons) {
        const p = loadedPolygons[id];
        if (p.isMarker && p.marker) {
            if (isAdminLocationPin_(p)) {
                p.marker.setOpacity(1.0);
                if (typeof window.refreshLocationPinMarker_ === 'function') window.refreshLocationPinMarker_(p.marker, p.name, map.getZoom());
                else { p.marker.setVisible(true); if (p.labelConfig) p.marker.setLabel(p.labelConfig); }
            } else if (isAdminPlacePin_(p)) {
                p.marker.setOpacity(1.0);
                refreshAdminPlacePin_(p);
            } else {
                const checkId = String(id).trim().toLowerCase();
                if (window.tempLinkedSigns.includes(id)) {
                    p.marker.setOpacity(1.0); let lbl = Object.assign({}, p.labelConfig); lbl.className = 'signboard-label selected'; p.marker.setLabel(null); p.marker.setLabel(lbl);
                } else { p.marker.setOpacity(validSignIds.includes(checkId) ? 1.0 : 0.2); p.marker.setLabel(null); p.marker.setLabel(p.labelConfig); }
            }
        } else if (p.polygon) { p.polygon.setOptions({ fillOpacity: 0.05, strokeOpacity: 0.1 }); }
    }
};

window.openRidgeSim = (id) => {
    infoWindow.close();
    const p = loadedPolygons[id];
    const rDirOpts = ['未設定', '南北畝', '東西畝'].map(d => `<option value="${d === '未設定' ? '' : d}" ${p.ridgeDir === d || p.ridgeDir === d.replace('畝', '') ? 'selected' : ''}>${d}</option>`).join('');
    const rWidth = p.ridgeWidth || '';
    const html = `
           <h3 style="margin-top:0; color:#1a73e8;">📏 畝立てシミュレーション</h3>
           <div style="font-size:12px; color:#666; margin-bottom:15px;">圃場: <b>${p.name}</b> (${p.area}a)</div>
           <label class="form-label">畝の方角</label>
           <select id="simRDir" class="form-input" onchange="updateRidgeSimCalc('${id}')">${rDirOpts}</select>
           <label class="form-label">畝幅 (cm)</label>
           <input type="number" id="simRW" class="form-input" value="${rWidth}" placeholder="例: 135" oninput="updateRidgeSimCalc('${id}')">
           
           <div style="background:#e8f4fd; padding:15px; border-radius:4px; margin-top:15px; border:1px solid #bbdefb; text-align:center;">
             <div style="font-size:12px; color:#666; margin-bottom:5px;">この圃場での推定畝数</div>
             <div style="font-size:24px; font-weight:bold; color:#1a73e8;" id="simCalcResult">-- 畝</div>
           </div>
           
           <div style="display:flex; gap:10px; margin-top:20px;">
             <button onclick="execSaveRidgeSim('${id}')" style="flex:1; background:#4CAF50; color:white; padding:12px; border-radius:4px; border:none; font-weight:bold;">保存する</button>
             <button onclick="document.getElementById('modal').style.display='none'" style="flex:1; background:#ccc; color:#333; padding:12px; border-radius:4px; border:none; font-weight:bold;">キャンセル</button>
           </div>
         `;
    document.getElementById('modalBody').innerHTML = html; document.getElementById('modal').style.display = 'flex'; setTimeout(() => updateRidgeSimCalc(id), 50);
};

window.updateRidgeSimCalc = (id) => {
    const p = loadedPolygons[id], dir = document.getElementById('simRDir').value, width = parseFloat(document.getElementById('simRW').value), resDiv = document.getElementById('simCalcResult');
    if (!dir || !width) { resDiv.innerText = "-- 畝"; return; }
    resDiv.innerText = `約 ${calcRidges(p.coords, dir, width)} 畝`;
};

window.execSaveRidgeSim = (id) => {
    const p = loadedPolygons[id], dir = document.getElementById('simRDir').value, width = document.getElementById('simRW').value;
    p.ridgeDir = dir; p.ridgeWidth = width;
    document.getElementById('modal').style.display = 'none';
    showAdminSyncToast('✅ 反映しました（同期中…）', 'ok');
    syncUpdatePolygon_(p, { ridgeDir: dir, ridgeWidth: width }).then(ok => { if (ok) showAdminSyncToast('☁️ サーバーへ保存完了', 'ok'); });
};

window.advSplitTotalLength = 0;
window.advSplitRotAngle = 0;

window.openAdvancedSplit = (id) => {
    infoWindow.close();
    const p = loadedPolygons[id];
    let defDir = p.ridgeDir || '南北畝';
    let advDirOpts = `<option value="南北畝" ${defDir.includes('南北') ? 'selected' : ''}>南北畝 (東西にスライス)</option>
                            <option value="東西畝" ${defDir.includes('東西') ? 'selected' : ''}>東西畝 (南北にスライス)</option>`;

    const html = `
            <h3 style="margin-top:0; color:#E91E63;">✂️ 圃場を分割</h3>
            <div style="font-size:12px; color:#666; margin-bottom:5px;">圃場: <b>${p.name}</b></div>
            <div id="adv_split_total_length_disp" style="font-size:14px; font-weight:bold; color:#1a73e8; margin-bottom:15px;">切断方向の全長: 計算中...</div>
            
            <div style="display:flex; gap:10px; margin-bottom:15px;">
              <div style="flex:1;">
                <label class="form-label">分割数</label>
                <select id="adv_split_count" class="form-input" style="margin-bottom:0;" onchange="renderAdvSplitInputs('${id}')">
                  <option value="2">2分割</option><option value="3">3分割</option>
                  <option value="4">4分割</option><option value="5">5分割</option>
                </select>
              </div>
              <div style="flex:2;">
                <label class="form-label">カットする方向</label>
                <select id="adv_split_dir" class="form-input" style="margin-bottom:0;" onchange="updateAdvSplitLength('${id}')">
                  ${advDirOpts}
                </select>
              </div>
            </div>
            
            <div style="font-size:11px; color:#888; margin-bottom:5px;">※最後のエリアの畝数は、残りの長さから自動計算されます。</div>
            <div id="adv_split_inputs_container" style="background:#fef4f4; padding:10px; border-radius:6px; border:1px solid #f8bbd0; max-height:250px; overflow-y:auto; margin-bottom:15px;"></div>
            
            <div style="display:flex; gap:10px;">
              <button onclick="execAdvancedSplit('${id}')" style="flex:1; background:#E91E63; color:white; padding:12px; border-radius:4px; border:none; font-weight:bold;">分割を実行</button>
              <button onclick="document.getElementById('modal').style.display='none'" style="flex:1; background:#ccc; color:#333; padding:12px; border-radius:4px; border:none; font-weight:bold;">キャンセル</button>
            </div>
          `;
    document.getElementById('modalBody').innerHTML = html;
    document.getElementById('modal').style.display = 'flex';
    renderAdvSplitInputs(id);
};

window.renderAdvSplitInputs = (id) => {
    const count = parseInt(document.getElementById('adv_split_count').value);
    const p = loadedPolygons[id];
    const defWidth = p.ridgeWidth || 135;

    const container = document.getElementById('adv_split_inputs_container');
    let html = '';
    for (let i = 1; i <= count; i++) {
        let isLast = (i === count);
        let placeholderC = isLast ? "自動計算" : "畝数 (本)";
        let readonlyC = isLast ? 'readonly style="background:#ddd; font-weight:bold;"' : '';
        html += `<div style="margin-bottom:10px;"><div id="adv_area_label_${i}" style="font-size:12px; font-weight:bold; color:#d81b60; margin-bottom:4px;">エリア ${i}</div><div style="display:flex; gap:10px;"><div style="flex:1;"><input type="number" id="adv_w_${i}" class="form-input" style="margin-bottom:0;" value="${defWidth}" placeholder="畝幅 (cm)" oninput="calcAdvSplitRemain()"></div><div style="flex:1;"><input type="number" id="adv_c_${i}" class="form-input" style="margin-bottom:0;" placeholder="${placeholderC}" ${readonlyC} oninput="calcAdvSplitRemain()"></div></div></div>`;
    }
    container.innerHTML = html;
    updateAdvSplitLength(id);
};

window.updateAdvSplitLength = (id) => {
    const p = loadedPolygons[id];
    const dir = document.getElementById('adv_split_dir').value;
    let center = { lat: 0, lng: 0 };
    p.coords.forEach(pt => { center.lat += pt.lat; center.lng += pt.lng; });
    center.lat /= p.coords.length; center.lng /= p.coords.length;
    const cosLat = Math.cos(center.lat * Math.PI / 180);
    const LAT_TO_METER = 111320;

    let maxLenNS = 0, angleNS = 0, maxLenEW = 0, angleEW = 0;
    for (let i = 0; i < p.coords.length; i++) {
        let p1 = p.coords[i], p2 = p.coords[(i + 1) % p.coords.length];
        let dx = (p2.lng - p1.lng) * cosLat * LAT_TO_METER;
        let dy = (p2.lat - p1.lat) * LAT_TO_METER;
        let len = Math.sqrt(dx * dx + dy * dy);
        if (len > 0) {
            let angle = Math.atan2(dy, dx);
            let deg = Math.abs(angle * 180 / Math.PI);
            if (deg > 90) deg = 180 - deg;
            if (deg >= 45) { if (len > maxLenNS) { maxLenNS = len; angleNS = angle; } }
            else { if (len > maxLenEW) { maxLenEW = len; angleEW = angle; } }
        }
    }
    if (maxLenNS === 0) angleNS = Math.PI / 2;
    if (maxLenEW === 0) angleEW = 0;

    window.advSplitRotAngle = (dir.includes('南北')) ? -angleNS : -angleEW;

    let minVal = Infinity, maxVal = -Infinity;
    p.coords.forEach(pt => {
        let dx = (pt.lng - center.lng) * cosLat * LAT_TO_METER;
        let dy = (pt.lat - center.lat) * LAT_TO_METER;
        let ry = dx * Math.sin(window.advSplitRotAngle) + dy * Math.cos(window.advSplitRotAngle);
        if (ry < minVal) minVal = ry;
        if (ry > maxVal) maxVal = ry;
    });

    window.advSplitTotalLength = maxVal - minVal;

    let vx = Math.sin(window.advSplitRotAngle);
    let vy = Math.cos(window.advSplitRotAngle);
    let dirAngle = Math.atan2(vy, vx);

    let getDir = (rad) => {
        let d = rad * 180 / Math.PI;
        let heading = 90 - d;
        heading = (heading % 360 + 360) % 360;
        const dirs = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"];
        return dirs[Math.round(heading / 45) % 8];
    };

    let startDir = getDir(dirAngle + Math.PI);
    let endDir = getDir(dirAngle);

    document.getElementById('adv_split_total_length_disp').innerText = `切断方向の全長: 約 ${Math.round(window.advSplitTotalLength)} m (${startDir}側 から ${endDir}側へ)`;

    const count = parseInt(document.getElementById('adv_split_count').value);
    for (let i = 1; i <= count; i++) {
        let labelEl = document.getElementById(`adv_area_label_${i}`);
        if (labelEl) {
            let dirText = "";
            if (i === 1) {
                dirText = `(${startDir}側)`;
            } else if (i === count) {
                dirText = `(${endDir}側・残り全て)`;
            } else {
                if (count === 3) {
                    dirText = `(中央)`;
                } else if (count === 4) {
                    if (i === 2) dirText = `(中央${startDir})`;
                    if (i === 3) dirText = `(中央${endDir})`;
                } else if (count === 5) {
                    if (i === 2) dirText = `(中央${startDir})`;
                    if (i === 3) dirText = `(中央)`;
                    if (i === 4) dirText = `(中央${endDir})`;
                }
            }
            labelEl.innerText = `エリア ${i} ${dirText}`;
        }
    }

    window.calcAdvSplitRemain();
};

window.calcAdvSplitRemain = () => {
    if (!window.advSplitTotalLength) return;
    const count = parseInt(document.getElementById('adv_split_count').value);
    let usedLength = 0;
    for (let i = 1; i < count; i++) {
        let w = parseFloat(document.getElementById(`adv_w_${i}`).value || 0);
        let c = parseFloat(document.getElementById(`adv_c_${i}`).value || 0);
        usedLength += ((w * c) / 100) / 0.95;
    }

    let lastW = parseFloat(document.getElementById(`adv_w_${count}`).value || 0);
    let lastCInput = document.getElementById(`adv_c_${count}`);
    if (lastW > 0) {
        let remainLength = window.advSplitTotalLength - usedLength;
        if (remainLength < 0) remainLength = 0;
        let c = (remainLength * 0.95) / (lastW / 100);
        lastCInput.value = Math.floor(c);
    } else {
        lastCInput.value = "";
    }
};

window.sliceCartesianPolygon = (coords, axis, threshold) => {
    let poly1 = [], poly2 = [];
    for (let i = 0; i < coords.length; i++) {
        let p1 = coords[i], p2 = coords[(i + 1) % coords.length];
        let p1Val = p1[axis], p2Val = p2[axis];
        let p1In1 = p1Val <= threshold, p2In1 = p2Val <= threshold;
        if (p1In1) poly1.push(p1); else poly2.push(p1);
        if (p1In1 !== p2In1) {
            let intersect = {};
            let ratio = (threshold - p1Val) / (p2Val - p1Val);
            if (axis === 'x') { intersect.x = threshold; intersect.y = p1.y + (p2.y - p1.y) * ratio; }
            else { intersect.y = threshold; intersect.x = p1.x + (p2.x - p1.x) * ratio; }
            poly1.push(intersect); poly2.push(intersect);
        }
    }
    return [poly1, poly2];
};

window.execAdvancedSplit = async (id) => {
    const splitCount = parseInt(document.getElementById('adv_split_count').value);
    let widths = []; let totalW = 0;
    for (let i = 1; i <= splitCount; i++) {
        let w = parseFloat(document.getElementById(`adv_w_${i}`).value || 0);
        let c = parseFloat(document.getElementById(`adv_c_${i}`).value || 0);
        let areaW = ((w * c) / 100) / 0.95;
        widths.push(areaW); totalW += areaW;
    }
    if (totalW <= 0) { customAlert("すべてのエリアの幅と畝数を正しく入力してください。"); return; }
    if (!await customConfirm("指定したサイズで圃場を分割します。よろしいですか？\n（元の圃場は上書きされ、新しい圃場が追加されます）")) return;

    const p = loadedPolygons[id];
    let center = { lat: 0, lng: 0 };
    p.coords.forEach(pt => { center.lat += pt.lat; center.lng += pt.lng; });
    center.lat /= p.coords.length; center.lng /= p.coords.length;
    const cosLat = Math.cos(center.lat * Math.PI / 180);
    const LAT_TO_METER = 111320;

    let rotAngle = window.advSplitRotAngle;

    let minVal = Infinity, maxVal = -Infinity;
    let rotatedCoords = p.coords.map(pt => {
        let dx = (pt.lng - center.lng) * cosLat * LAT_TO_METER;
        let dy = (pt.lat - center.lat) * LAT_TO_METER;
        let rx = dx * Math.cos(rotAngle) - dy * Math.sin(rotAngle);
        let ry = dx * Math.sin(rotAngle) + dy * Math.cos(rotAngle);
        if (ry < minVal) minVal = ry;
        if (ry > maxVal) maxVal = ry;
        return { x: rx, y: ry };
    });

    let currentPoly = rotatedCoords, newPolygons = [], currentThreshold = minVal;

    for (let i = 0; i < splitCount - 1; i++) {
        let ratio = widths[i] / totalW;
        let step = (maxVal - minVal) * ratio;
        currentThreshold += step;
        let sliced = window.sliceCartesianPolygon(currentPoly, 'y', currentThreshold);
        if (sliced[0].length < 3) { newPolygons.push(currentPoly); currentPoly = []; break; }
        newPolygons.push(sliced[0]); currentPoly = sliced[1];
    }
    if (currentPoly && currentPoly.length >= 3) newPolygons.push(currentPoly);

    let finalLatLngPolygons = newPolygons.map(poly => {
        return poly.map(pt => {
            let invRot = -rotAngle;
            let ux = pt.x * Math.cos(invRot) - pt.y * Math.sin(invRot);
            let uy = pt.x * Math.sin(invRot) + pt.y * Math.cos(invRot);
            return { lat: (uy / LAT_TO_METER) + center.lat, lng: (ux / (cosLat * LAT_TO_METER)) + center.lng };
        });
    });

    try {
        document.getElementById('modal').style.display = 'none';
        infoWindow.close();
        const newSplitPayloads = [];
        const newSplitIds = [];
        for (let i = 0; i < finalLatLngPolygons.length; i++) {
            let coords = finalLatLngPolygons[i];
            let name = `${p.name}_${i + 1}`;
            let area = Math.round(google.maps.geometry.spherical.computeArea(coords.map(pt => new google.maps.LatLng(pt.lat, pt.lng))) / 100);

            if (i === 0) {
                p.name = name; p.coords = coords; p.area = area;
                if (p.polygon) { p.polygon.setPath(coords); p.marker.setMap(null); p.marker = createLabelMarker(p.name, coords, p.color, area); }
                syncUpdatePolygon_(p, { name: name, coords: JSON.stringify(coords), area: area });
            } else {
                const tempId = newAdminTempId_('tmp');
                createPolygonObject({ id: tempId, name: name, coords: coords, color: p.color, location: p.location, condition: p.condition, soilType: p.soilType || '', area: area, status: p.status, toukiId: p.toukiId, isMarker: false, linkedSigns: p.linkedSigns });
                newSplitPayloads.push({ name: name, coords: JSON.stringify(coords), color: p.color, userName: currentUser, location: p.location, condition: p.condition, soilType: p.soilType || '', area: area, status: p.status, toukiId: p.toukiId });
                newSplitIds.push(tempId);
            }
        }
        persistAdminInitCache_();
        showAdminSyncToast('☁️ ' + (newSplitPayloads.length + 1) + '件を同期しています…', 'info', 0);
        if (newSplitPayloads.length) syncAdminPolygonList_(newSplitPayloads, newSplitIds).catch(() => { });
    } catch (e) {
        document.getElementById('modal').style.display = 'none'; customAlert("エラーが発生しました: " + e.message);
    }
};
// 🌟 新機能：キャッシュを吹き飛ばして最新のシステムを強制取得する
window.forceUpdateApp = () => {
    if (confirm("最新のシステムデータに更新（再読込）しますか？\n※Cloudflareの更新を即座に反映します。")) {

        // ① PWAの強力なキャッシュをすべて削除する
        if ('caches' in window) {
            caches.keys().then((names) => {
                names.forEach(name => caches.delete(name));
            });
        }

        // ② 確実に新しいファイルを取りに行くため、URLの末尾に現在時刻（ランダムな数字）をつけて強制リロード！
        window.location.href = window.location.pathname + '?v=' + new Date().getTime();
    }
};

// 地図の初期化完了を待つPromiseは上部で定義済み

document.addEventListener('DOMContentLoaded', () => {
    try {
        const pendingLoc = sessionStorage.getItem('passionMapPendingSignLocation');
        if (pendingLoc) {
            window._pendingMarkerPrefill = {
                location: String(pendingLoc).trim(),
                signFunction: '車両・機械管理'
            };
            sessionStorage.removeItem('passionMapPendingSignLocation');
        }
    } catch (e) { }
    let mapInitAttempts = 0;
    function tryInitMap() {
        const mapsReady = typeof google === 'object'
            && google.maps
            && typeof google.maps.Map === 'function';
        if (!mapsReady) {
            mapInitAttempts += 1;
            // 警告のみ出して待ちは止めない（ここで止まると圃場が永久非表示になる）
            if (mapInitAttempts === 100 || mapInitAttempts === 300 || mapInitAttempts === 600) {
                console.warn('Google Maps API の読み込み待機中...', mapInitAttempts);
            }
            setTimeout(tryInitMap, mapInitAttempts > 300 ? 250 : 100);
            return;
        }
        try {
            initMap();
            // resolve は initMap 成功時に行う。ここでの早期 resolve は描画漏れの原因になる
            if (!map) {
                setTimeout(tryInitMap, 120);
            }
        } catch (err) {
            console.warn("地図の初期化エラー:", err);
            setTimeout(tryInitMap, 200);
        }
    }
    tryInitMap();

    // 共有URL・圃場URLはログイン前でも地図初期位置に反映する
    mapInitPromise.then(() => applyPendingMapDeepLink());

    // ログイン処理やキャッシュ読み込みは即座に実行（地図の初期化を待たない）
    const orgId = ((window.PassionMapOrg && window.PassionMapOrg.getUrlOrgSlug) ? window.PassionMapOrg.getUrlOrgSlug() : '') || localStorage.getItem('passionMapOrgId') || localStorage.getItem('pMapAdminOrgId') || 'default';
    const role = localStorage.getItem('passionMapUserRole') || '';
    const adminId = localStorage.getItem('pMapAdminId') || '';
    const adminPw = localStorage.getItem('pMapAdminPw') || '';
    const id = adminId || localStorage.getItem('passionMapUserId');
    const pw = adminPw || localStorage.getItem('passionMapUserPw');
    const savedName = localStorage.getItem('pMapAdminName') || localStorage.getItem('passionMapUserName');
    const isAdminRole = role === '管理者';
    const hasAdminCreds = !!(adminId && adminPw);
    const hasSupabaseSession = hasStoredAdminSupabaseSession_();

    // 1) 総合案内所等でログイン済みの Supabase セッションを優先して自動復元（パスワード非保存・Googleログイン対応）
    if (hasSupabaseSession && (isAdminRole || !role)) {
        const loginScreen = document.getElementById('loginScreen');
        if (loginScreen) loginScreen.style.display = 'none';
        setTimeout(refreshAdminMapSize, 50);

        if (savedName) currentUser = savedName;
        if (document.getElementById('loginOrgId') && orgId && orgId !== 'default') document.getElementById('loginOrgId').value = orgId;
        if (document.getElementById('loginId') && id) document.getElementById('loginId').value = id;
        if (document.getElementById('loginPw') && pw) document.getElementById('loginPw').value = pw;

        const bootData = readAdminBootInitData_();
        if (bootData && countInitPolygons_(bootData) > 0) {
            try { renderInitData(bootData, { interim: true }); } catch (e) { }
            continueCachedAdminSession_(null, 'info');
            restoreAdminSupabaseSession_({ fromCache: true });
        } else if (bootData) {
            try { renderInitData(bootData, { interim: true }); } catch (e) { }
            continueCachedAdminSession_(null, 'info');
            if (localStorage.getItem('spreadsheetId')) ensureAdminInitDataLoad_('boot-thin-cache');
            restoreAdminSupabaseSession_({ fromCache: true });
        } else {
            if (localStorage.getItem('spreadsheetId')) {
                ensureAdminInitDataLoad_('boot-no-cache');
            }
            restoreAdminSupabaseSession_({});
        }
        mapInitPromise.then(() => {
            try { flushPendingInitData(); } catch (e) { }
            if (!initDataLoadStarted && localStorage.getItem('spreadsheetId')) {
                ensureAdminInitDataLoad_('map-promise');
            }
        });
    } else if (orgId && id && pw && (isAdminRole || hasAdminCreds)) {
        // 2) 作業員ログイン情報だけでは Admin を開けない（管理者資格 or 管理者ロールが必要）
        const loginScreen = document.getElementById('loginScreen');
        if (loginScreen) loginScreen.style.display = 'none';
        setTimeout(refreshAdminMapSize, 50);

        if (savedName) currentUser = savedName;
        if (document.getElementById('loginOrgId')) document.getElementById('loginOrgId').value = orgId;
        document.getElementById('loginId').value = id;
        document.getElementById('loginPw').value = pw;

        // Worker/Schedule と同じ：キャッシュ即描画＋地図準備と並行して取得。ログインは裏で確認
        const bootData = readAdminBootInitData_();
        if (bootData && countInitPolygons_(bootData) > 0) {
            try { renderInitData(bootData, { interim: true }); } catch (e) { }
            continueCachedAdminSession_(null, 'info');
            executeLogin(true, { fromCache: true });
        } else if (bootData) {
            try { renderInitData(bootData, { interim: true }); } catch (e) { }
            continueCachedAdminSession_(null, 'info');
            if (localStorage.getItem('spreadsheetId')) ensureAdminInitDataLoad_('boot-thin-cache');
            executeLogin(true, { fromCache: true });
        } else {
            // キャッシュ無しでも spreadsheetId があれば地図と同時に取得開始
            if (localStorage.getItem('spreadsheetId')) {
                ensureAdminInitDataLoad_('boot-no-cache');
            }
            executeLogin(true);
        }
        mapInitPromise.then(() => {
            try { flushPendingInitData(); } catch (e) { }
            if (!initDataLoadStarted && localStorage.getItem('spreadsheetId')) {
                ensureAdminInitDataLoad_('map-promise');
            }
        });
    } else {
        // 管理者未ログイン：ログイン画面を出し、CAD自動オープンはログイン後に回す
        console.log("管理者ログインが必要なため、手動ログインを待機します");
        try {
            if (typeof restoreAdminLoginForm === 'function') restoreAdminLoginForm();
            else {
                if (document.getElementById('loginId') && id) document.getElementById('loginId').value = id;
                if (document.getElementById('loginPw') && pw) document.getElementById('loginPw').value = pw;
            }
        } catch (ePrefill) { }
        const loginScreen = document.getElementById('loginScreen');
        if (loginScreen) loginScreen.style.display = 'flex';
        // openCad ディープリンクはログイン後に flush
        if (pendingMapDeepLink && pendingMapDeepLink.openCad && pendingMapDeepLink.cadFieldId) {
            window.queueCadOpenAfterAdminLogin_(
                pendingMapDeepLink.cadFieldId,
                !!pendingMapDeepLink.fromBulkMemo
            );
        }
    }
});



function splitPathToLngLat_(path) {
    return (path || []).map((pt) => [
        typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng),
        typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat)
    ]).filter((pt) => Number.isFinite(pt[0]) && Number.isFinite(pt[1]));
}

function currentSplitSourcePath_() {
    if (window.selectedFudePaths && window.selectedFudePaths.length === 1) return window.selectedFudePaths[0];
    if (customDrawingPath && customDrawingPath.length > 2) return customDrawingPath;
    return null;
}

/** タップ位置から、ギザギザの短辺より長い基準辺を選ぶ */
function pickSplitEdge_(latLng) {
    const path = currentSplitSourcePath_();
    const coords = splitPathToLngLat_(path);
    if (!latLng || coords.length < 2 || typeof turf === 'undefined') return null;
    const click = turf.point([latLng.lng(), latLng.lat()]);
    const edges = [];
    for (let i = 0; i < coords.length; i++) {
        const a = coords[i];
        const b = coords[(i + 1) % coords.length];
        if (a[0] === b[0] && a[1] === b[1]) continue;
        const line = turf.lineString([a, b]);
        const distM = turf.pointToLineDistance(click, line, { units: 'meters' });
        const lenM = turf.distance(turf.point(a), turf.point(b), { units: 'meters' });
        let bearing = turf.bearing(turf.point(a), turf.point(b));
        while (bearing < 0) bearing += 180;
        while (bearing >= 180) bearing -= 180;
        edges.push({ distM, lenM, bearing, a, b });
    }
    if (!edges.length) return null;
    edges.sort((x, y) => x.distM - y.distM);
    const nearest = edges[0];
    const near = edges.filter((edge) => edge.distM <= nearest.distM + 12);
    near.sort((x, y) => y.lenM - x.lenM);
    return near[0];
}

function showSplitCountForAngle_(axis, angleDeg, titleHtml) {
    const axisEl = document.getElementById('splitTargetAxis');
    if (axisEl) axisEl.value = axis;
    const cadEl = document.getElementById('cadAngle');
    if (cadEl) cadEl.value = angleDeg;
    const row = document.getElementById('splitAngleRow');
    const input = document.getElementById('splitAngleInput');
    if (row) row.style.display = 'block';
    if (input) input.value = String(angleDeg);
    const titleEl = document.getElementById('splitModalTitle');
    if (titleEl) titleEl.innerHTML = titleHtml;
    const modalEl = document.getElementById('splitCountModal');
    if (modalEl) modalEl.style.display = 'block';
}

window.finishSplitEdgePick_ = (latLng) => {
    const edge = pickSplitEdge_(latLng);
    if (!edge) {
        if (typeof showAdminSyncToast === 'function') {
            showAdminSyncToast('先に筆ポリゴンを1つ選ぶか、図形を描いてから辺をタップしてください', 'error');
        }
        return;
    }
    window.cadSplittingEdgeMode = false;
    window.cadPinMode = null;
    const angle = Math.round(edge.bearing * 10) / 10;
    if (window._splitEdgePreview) {
        try { window._splitEdgePreview.setMap(null); } catch (e) { }
    }
    window._splitEdgePreview = new google.maps.Polyline({
        path: [
            { lng: edge.a[0], lat: edge.a[1] },
            { lng: edge.b[0], lat: edge.b[1] }
        ],
        map: map,
        strokeColor: '#FFEB3B',
        strokeWeight: 6,
        zIndex: 10020,
        clickable: false
    });
    showSplitCountForAngle_('edge_selected', angle, `✂️ 選んだ辺と平行に分ける（${angle}°）`);
    if (typeof showAdminSyncToast === 'function') {
        showAdminSyncToast('選んだ辺と平行に切ります。いくつに分けるか指定してください', 'ok');
    }
};

window.promptSplitPolygon = (axis) => {
    document.getElementById('splitPolygonPanel').style.display = 'none';
    document.getElementById('splitTargetAxis').value = axis;
    const angleRow = document.getElementById('splitAngleRow');
    if (angleRow && axis !== 'cad_angle') angleRow.style.display = 'none';

    if (axis === 'edge') {
        if (!currentSplitSourcePath_()) {
            document.getElementById('splitPolygonPanel').style.display = 'block';
            if (typeof showAdminSyncToast === 'function') {
                showAdminSyncToast('先に筆ポリゴンを1つ選ぶか、4点の図形を描いてください', 'error');
            }
            return;
        }
        if (typeof window.cadSetPinMode === 'function') {
            window.cadSetPinMode('snap_line');
        }
        window.cadSplittingEdgeMode = true;
        if (map) map.setOptions({ draggableCursor: 'crosshair' });
        if (typeof showAdminSyncToast === 'function') {
            showAdminSyncToast('平行に切りたい辺をタップしてください', 'info');
        }
        return;
    }

    let title = '✂️ いくつに分けますか？';
    if (axis === 'long') title = '✂️ 長いほうをいくつに分けますか？';
    else if (axis === 'short') title = '✂️ 短いほうをいくつに分けますか？';
    else if (axis === 'cad_angle') {
        const angleVal = document.getElementById('cadAngle') ? document.getElementById('cadAngle').value : 0;
        const row = document.getElementById('splitAngleRow');
        const input = document.getElementById('splitAngleInput');
        if (row) row.style.display = 'block';
        if (input) input.value = angleVal;
        title = `✂️ ${angleVal}° と平行に、いくつに分けますか？`;
    }

    document.getElementById('splitModalTitle').innerHTML = title;
    document.getElementById('splitCountModal').style.display = 'block';
};

function clearSplitEdgePreview_() {
    window.cadSplittingEdgeMode = false;
    window.cadPinMode = null;
    if (window._splitEdgePreview) {
        try { window._splitEdgePreview.setMap(null); } catch (e) { }
        window._splitEdgePreview = null;
    }
    if (map && customDrawingMode === 'polygon') map.setOptions({ draggableCursor: pinCursor });
}

window.cancelSplitCount_ = () => {
    clearSplitEdgePreview_();
    const axis = document.getElementById('splitTargetAxis');
    if (axis) axis.value = '';
    const modal = document.getElementById('splitCountModal');
    if (modal) modal.style.display = 'none';
    const panel = document.getElementById('splitPolygonPanel');
    if (panel) panel.style.display = 'block';
};

window.cancelSplitPolygon = () => {
    clearSplitEdgePreview_();
    document.getElementById('splitPolygonPanel').style.display = 'none';
    document.getElementById('splitCountModal').style.display = 'none';
};

/** 外形の最小外接矩形の長辺方位（北0°・時計回り）。対角線ではなく辺に沿う */
function longSideBearingOfRing_(ring) {
    if (!ring || ring.length < 3 || typeof turf === 'undefined') return 0;
    const closed = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
    const n = closed ? ring.length - 1 : ring.length;
    if (n < 3) return 0;
    const lat0 = ring[0][1];
    const cosLat = Math.cos(lat0 * Math.PI / 180) || 1;
    const M = 111320;
    let bestArea = Infinity;
    let bestBearing = 0;
    let bestAlong = 0;
    let bestAcross = 0;
    for (let i = 0; i < n; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % n];
        const bearing = turf.bearing(turf.point(a), turf.point(b));
        const rad = bearing * Math.PI / 180;
        const sinB = Math.sin(rad);
        const cosB = Math.cos(rad);
        let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
        for (let k = 0; k < n; k++) {
            const east = (ring[k][0] - a[0]) * cosLat * M;
            const north = (ring[k][1] - a[1]) * M;
            const along = east * sinB + north * cosB;
            const across = east * cosB - north * sinB;
            if (along < minU) minU = along;
            if (along > maxU) maxU = along;
            if (across < minV) minV = across;
            if (across > maxV) maxV = across;
        }
        const spanAlong = maxU - minU;
        const spanAcross = maxV - minV;
        const area = spanAlong * spanAcross;
        if (area < bestArea) {
            bestArea = area;
            bestBearing = bearing;
            bestAlong = spanAlong;
            bestAcross = spanAcross;
        }
    }
    let longBearing = bestBearing;
    if (bestAcross > bestAlong) longBearing += 90;
    return longBearing;
}

window.executeSplitPolygon = () => {
    let count = parseInt(document.getElementById('splitCountInput').value) || 2;
    let axis = document.getElementById('splitTargetAxis').value;
    if (count < 2) count = 2;

    let pathToSplit = null;
    let isFude = false;

    if (window.selectedFudePaths && window.selectedFudePaths.length === 1) {
        pathToSplit = window.selectedFudePaths[0];
        isFude = true;
    } else if (customDrawingPath && customDrawingPath.length > 2) {
        pathToSplit = customDrawingPath;
    }

    if (!pathToSplit) return;

    if (!isFude && pathToSplit.length === 4 && (axis === 'long' || axis === 'short')) {
        let p1 = pathToSplit[0];
        let p2 = pathToSplit[1];
        let p3 = pathToSplit[2];
        let p4 = pathToSplit[3];

        let t1 = turf.point([p1.lng(), p1.lat()]);
        let t2 = turf.point([p2.lng(), p2.lat()]);
        let t3 = turf.point([p3.lng(), p3.lat()]);
        let t4 = turf.point([p4.lng(), p4.lat()]);

        let d12 = turf.distance(t1, t2, { units: 'kilometers' });
        let d23 = turf.distance(t2, t3, { units: 'kilometers' });
        let d34 = turf.distance(t3, t4, { units: 'kilometers' });
        let d41 = turf.distance(t4, t1, { units: 'kilometers' });

        let avgA = (d12 + d34) / 2;
        let avgB = (d23 + d41) / 2;

        let splitA = false;
        if (axis === 'long') {
            splitA = avgA > avgB;
        } else {
            splitA = avgA <= avgB;
        }

        let line1Start, line1End, line2Start, line2End;
        if (splitA) {
            line1Start = t1; line1End = t2;
            line2Start = t4; line2End = t3;
        } else {
            line1Start = t2; line1End = t3;
            line2Start = t1; line2End = t4;
        }

        let bearing1 = turf.bearing(line1Start, line1End);
        let dist1 = turf.distance(line1Start, line1End, { units: 'kilometers' });

        let bearing2 = turf.bearing(line2Start, line2End);
        let dist2 = turf.distance(line2Start, line2End, { units: 'kilometers' });

        window.gridGeneratedPaths = [];
        if (!window.gridDrawTempMarkers) window.gridDrawTempMarkers = [];

        for (let i = 0; i < count; i++) {
            let f1 = i / count;
            let f2 = (i + 1) / count;

            let c1 = turf.destination(line1Start, dist1 * f1, bearing1, { units: 'kilometers' });
            let c2 = turf.destination(line1Start, dist1 * f2, bearing1, { units: 'kilometers' });

            let c4 = turf.destination(line2Start, dist2 * f1, bearing2, { units: 'kilometers' });
            let c3 = turf.destination(line2Start, dist2 * f2, bearing2, { units: 'kilometers' });

            let pathData = [
                { lng: c1.geometry.coordinates[0], lat: c1.geometry.coordinates[1] },
                { lng: c2.geometry.coordinates[0], lat: c2.geometry.coordinates[1] },
                { lng: c3.geometry.coordinates[0], lat: c3.geometry.coordinates[1] },
                { lng: c4.geometry.coordinates[0], lat: c4.geometry.coordinates[1] }
            ];

            window.gridGeneratedPaths.push(pathData);

            let gPoly = new google.maps.Polygon({
                paths: pathData, fillColor: '#8BC34A', fillOpacity: 0.4, strokeColor: '#558B2F', strokeOpacity: 0.8, strokeWeight: 2, map: map, clickable: false
            });
            window.gridDrawTempMarkers.push(gPoly);
        }
    } else {
        let coords = pathToSplit.map(p => [p.lng(), (typeof p.lat === 'function') ? p.lat() : p.lat]);
        if (coords[0][0] !== coords[coords.length - 1][0] || coords[0][1] !== coords[coords.length - 1][1]) {
            coords.push([...coords[0]]);
        }
        let poly = turf.polygon([coords]);

        let rotAngle = 0;
        if (axis === 'edge_selected' || axis === 'cad_angle') {
            const angleInput = document.getElementById('splitAngleInput');
            const angleRow = document.getElementById('splitAngleRow');
            const angleEl = document.getElementById('cadAngle');
            let deg = 0;
            if (angleRow && angleRow.style.display !== 'none' && angleInput && angleInput.value !== '') {
                deg = parseFloat(angleInput.value) || 0;
            } else if (angleEl) {
                deg = parseFloat(angleEl.value) || 0;
            }
            if (angleEl) angleEl.value = deg;
            // 既存の切り口は軸に対して直角。指定辺・CAD角度は分割線をその角度に平行にする
            rotAngle = deg + 90;
        } else {
            let hull = turf.convex(poly);
            let hullCoords = (hull && hull.geometry) ? hull.geometry.coordinates[0] : coords;
            // 頂点間の最長距離は対角線になりやすく、筆ポリが斜めに割れる。
            // 外形に沿った最小外接矩形の長辺を軸にする。
            rotAngle = longSideBearingOfRing_(hullCoords);
            if (axis === 'short') {
                rotAngle = (rotAngle + 90) % 360;
            }
        }

        // Convert bearing to mathematical angle
        let mathAngle = 90 - rotAngle;
        let rad = mathAngle * Math.PI / 180;
        let centerPt = turf.center(poly).geometry.coordinates;
        let cLng = centerPt[0], cLat = centerPt[1];
        let cosLat = Math.cos(cLat * Math.PI / 180);
        let LAT_TO_METER = 111320;

        let minX = Infinity, maxX = -Infinity;
        let localCoords = coords.map(pt => {
            let dx = (pt[0] - cLng) * cosLat * LAT_TO_METER;
            let dy = (pt[1] - cLat) * LAT_TO_METER;
            let rx = dx * Math.cos(-rad) - dy * Math.sin(-rad);
            let ry = dx * Math.sin(-rad) + dy * Math.cos(-rad);

            if (rx < minX) minX = rx;
            if (rx > maxX) maxX = rx;
            return [rx, ry];
        });

        window.gridGeneratedPaths = [];
        if (!window.gridDrawTempMarkers) window.gridDrawTempMarkers = [];

        let sliceWidth = (maxX - minX) / count;

        for (let i = 0; i < count; i++) {
            let startX = minX + i * sliceWidth;
            let endX = startX + sliceWidth;

            let slicePolyLocal = turf.polygon([[
                [startX, -9999999],
                [endX, -9999999],
                [endX, 9999999],
                [startX, 9999999],
                [startX, -9999999]
            ]]);

            let localPoly = turf.polygon([localCoords]);
            let intersected = turf.intersect(localPoly, slicePolyLocal);

            if (intersected && (intersected.geometry.type === 'Polygon' || intersected.geometry.type === 'MultiPolygon')) {
                let polys = intersected.geometry.type === 'Polygon' ? [intersected.geometry.coordinates] : intersected.geometry.coordinates;

                polys.forEach(pCoords => {
                    let pathData = pCoords[0].map(pt => {
                        let rx = pt[0], ry = pt[1];
                        let dx = rx * Math.cos(rad) - ry * Math.sin(rad);
                        let dy = rx * Math.sin(rad) + ry * Math.cos(rad);
                        let lat = cLat + (dy / LAT_TO_METER);
                        let lng = cLng + (dx / (cosLat * LAT_TO_METER));
                        return { lat: lat, lng: lng };
                    });

                    window.gridGeneratedPaths.push(pathData);
                    let gPoly = new google.maps.Polygon({
                        paths: pathData, fillColor: '#8BC34A', fillOpacity: 0.4, strokeColor: '#558B2F', strokeOpacity: 0.8, strokeWeight: 2, map: map, clickable: false
                    });
                    window.gridDrawTempMarkers.push(gPoly);
                });
            }
        }
    }

    if (!window.gridGeneratedPaths || !window.gridGeneratedPaths.length) {
        if (typeof showAdminSyncToast === 'function') {
            showAdminSyncToast('この角度では分割できませんでした。角度を少し変えてやり直してください', 'error');
        }
        return;
    }

    if (currentPolygon) currentPolygon.setMap(null);
    if (customDrawingPolyline) customDrawingPolyline.setMap(null);
    if (customDrawingLabelMarker) customDrawingLabelMarker.setMap(null);
    if (typeof customDrawingMarkers !== 'undefined') customDrawingMarkers.forEach(m => m.setMap(null));
    if (window.selectedFudePolygons) {
        window.selectedFudePolygons.forEach(p => p.setVisible(false));
    }

    document.getElementById('splitPolygonPanel').style.display = 'none';
    document.getElementById('splitCountModal').style.display = 'none';
    if (window._splitEdgePreview) {
        try { window._splitEdgePreview.setMap(null); } catch (e) { }
        window._splitEdgePreview = null;
    }
    if (map && customDrawingMode === 'polygon') map.setOptions({ draggableCursor: pinCursor });
    document.getElementById('drawStep1').style.display = 'none';
    document.getElementById('drawStep2').style.display = 'block';
    const startWrap = document.getElementById('fieldStartNumberWrap');
    if (startWrap) startWrap.style.display = 'block';
    if (document.getElementById('fieldName')) document.getElementById('fieldName').placeholder = "共通の名前（うしろに番号が付きます）";
};

if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js?v=admin-push1', { scope: '/admin' });
}

// ====== マイページ ======
window.openMyPage = function () {
    const staffId = localStorage.getItem('passionMapUserId') || '';
    const userName = localStorage.getItem('passionMapUserName') || currentUser || '';
    const userRole = localStorage.getItem('passionMapUserRole') || '管理者';
    const isAdmin = userRole === '管理者';

    let html = `
        <h3 style="color:#d32f2f; margin-top:0;">👤 マイページ</h3>
        <div style="background:#f5f5f5; padding:15px; border-radius:8px; margin-bottom:15px;">
            <div style="font-size:13px; color:#999;">スタッフID</div>
            <div style="font-size:16px; font-weight:bold; margin-bottom:10px;">${staffId}</div>
            <div style="font-size:13px; color:#999;">名前</div>
            <div style="font-size:16px; font-weight:bold; margin-bottom:10px;">${userName}</div>
            <div style="font-size:13px; color:#999;">権限</div>
            <div style="font-size:16px; font-weight:bold;">${userRole}</div>
        </div>
        
        <h4 style="color:#555; margin-bottom:10px;">🔑 パスワード変更</h4>
        <label style="display:block; font-size:14px; color:#555; margin-bottom:5px; font-weight:bold;">現在のパスワード</label>
        <input type="password" id="myCurrentPw" style="width:100%; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box; font-size:16px;" placeholder="現在のパスワード">
        <label style="display:block; font-size:14px; color:#555; margin-bottom:5px; font-weight:bold;">新しいパスワード</label>
        <input type="password" id="myNewPw" style="width:100%; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box; font-size:16px;" placeholder="新しいパスワード (4文字以上)">
        <label style="display:block; font-size:14px; color:#555; margin-bottom:5px; font-weight:bold;">新しいパスワード (確認)</label>
        <input type="password" id="myNewPwConfirm" style="width:100%; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box; font-size:16px;" placeholder="もう一度入力">
        <button id="changePwBtn" onclick="doChangePassword()" style="width:100%; background:#FF9800; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; margin-top:5px;">パスワードを変更する</button>
        <div id="changePwResult" style="margin-top:10px; font-size:14px; font-weight:bold;"></div>

        <h4 style="color:#555; margin-bottom:10px; margin-top:20px;">🆔 ID変更</h4>
        <label style="display:block; font-size:14px; color:#555; margin-bottom:5px; font-weight:bold;">新しいID</label>
        <input type="text" id="myNewId" style="width:100%; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box; font-size:16px;" placeholder="新しいID">
        <label style="display:block; font-size:14px; color:#555; margin-bottom:5px; font-weight:bold;">現在のパスワード</label>
        <input type="password" id="myPwForIdChange" style="width:100%; padding:10px; margin-bottom:10px; border:1px solid #ccc; border-radius:4px; box-sizing:border-box; font-size:16px;" placeholder="認証のため入力">
        <button id="changeIdBtn" onclick="doChangeId()" style="width:100%; background:#2196F3; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; margin-top:5px;">IDを変更する</button>
        <div id="changeIdResult" style="margin-top:10px; font-size:14px; font-weight:bold;"></div>
    `;

    if (isAdmin) {
        const orgSlugDisp = (window.PassionMapOrg && window.PassionMapOrg.getCurrentOrgSlug) ? window.PassionMapOrg.getCurrentOrgSlug() : (localStorage.getItem('passionMapOrgId') || 'default');
        const orgNameDisp = (localStorage.getItem('passionMapOrgName') || '').trim();
        const callerRank = (window.PassionMapInvite && typeof window.PassionMapInvite.getCallerRoleRank === 'function')
            ? window.PassionMapInvite.getCallerRoleRank()
            : 1;
        const inviteRoleOptionsHtml = (window.PassionMapInvite && typeof window.PassionMapInvite.buildRoleSelectOptionsHtml === 'function')
            ? window.PassionMapInvite.buildRoleSelectOptionsHtml(callerRank, 'worker')
            : `<option value="worker">権限: 作業者</option><option value="admin">権限: 管理者</option>${callerRank >= 2 ? '<option value="owner">権限: 経営者</option>' : ''}${callerRank >= 3 ? '<option value="developer">権限: 開発者</option>' : ''}`;
        const escTxt = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
        html += `
        <h4 style="color:#2e7d32; margin-bottom:8px; margin-top:20px;">🌱 農園情報・スタッフ招待リンク管理</h4>
        <div id="orgInviteInfoBox" style="background:#f1f8e9; border:1px solid #c5e1a5; border-radius:8px; padding:10px; margin-bottom:10px; font-size:13px;">
            <div><strong>農園名（会社名）:</strong> <span id="orgInviteOrgName">${escTxt(orgNameDisp || orgSlugDisp)}</span></div>
            <div style="display:flex; gap:6px; align-items:center; margin-top:6px;">
                <input type="text" id="orgNameEditInput" maxlength="60" value="${escTxt(orgNameDisp)}" placeholder="新しい農園名・会社名（2〜60文字）" style="flex:1; min-width:0; padding:6px 8px; border:1px solid #aed581; border-radius:4px; font-size:13px; background:#fff; box-sizing:border-box;">
                <button type="button" id="saveOrgNameBtn" onclick="saveOrgNameFromMyPage()" style="padding:6px 10px; background:#2e7d32; color:#fff; border:none; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer; white-space:nowrap;">変更を保存</button>
            </div>
            <div id="orgNameEditMsg" style="margin-top:4px; font-size:12px; font-weight:bold;"></div>
            <div style="margin-top:6px;"><strong>農園コード:</strong> <code id="orgInviteOrgSlug" style="background:#fff; padding:2px 6px; border-radius:4px; border:1px solid #ddd;">${escTxt(orgSlugDisp)}</code>
                <button type="button" onclick="copyOrgLoginUrl()" style="margin-left:6px; padding:3px 8px; background:#0288d1; color:#fff; border:none; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">🔗 専用URLをコピー</button>
            </div>
        </div>
        <div style="background:#fafafa; border:1px solid #e0e0e0; border-radius:8px; padding:10px; margin-bottom:8px;">
            <div style="font-size:12px; font-weight:bold; color:#444; margin-bottom:4px;">➕ 新しい招待リンクを発行</div>
            <div style="font-size:11px; color:#666; margin-bottom:6px;">共有した専用ページから、組織コードの入力なしで登録できます。</div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:6px;">
                <select id="inviteRoleSelect" style="padding:7px; border:1px solid #ccc; border-radius:4px; font-size:13px;">
                    ${inviteRoleOptionsHtml}
                </select>
                <select id="inviteLocationSelect" style="padding:7px; border:1px solid #ccc; border-radius:4px; font-size:13px;">
                    <option value="">初期拠点: 指定なし</option>
                </select>
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px; margin-bottom:8px;">
                <input type="text" id="inviteLabelInput" placeholder="メモ(例: 春採用)" style="padding:7px; border:1px solid #ccc; border-radius:4px; font-size:12px;">
                <input type="number" id="inviteMaxUsesInput" min="1" placeholder="上限人数(空=無制限)" style="padding:7px; border:1px solid #ccc; border-radius:4px; font-size:12px;">
                <input type="number" id="inviteExpDaysInput" min="1" max="365" value="30" placeholder="有効日数" style="padding:7px; border:1px solid #ccc; border-radius:4px; font-size:12px;">
            </div>
            <button type="button" id="createInviteBtn" onclick="createOrgInviteFromMyPage()" style="width:100%; background:#2e7d32; color:#fff; border:none; padding:9px; border-radius:6px; font-weight:bold; font-size:13px; cursor:pointer;">🎫 招待リンクを発行する</button>
            <div id="orgInviteManageMsg" style="margin-top:6px; font-size:12px; font-weight:bold;"></div>
        </div>
        <div id="orgInviteJustCreatedBox" style="display:none; background:#e8f5e9; border:1px solid #66bb6a; border-radius:8px; padding:10px; margin-bottom:8px; font-size:12px;"></div>
        <div id="orgInviteListBox" style="background:#fafafa; border:1px solid #e0e0e0; border-radius:8px; padding:8px; max-height:200px; overflow-y:auto; margin-bottom:8px;">
            <div style="text-align:center; color:#999; font-size:12px; padding:10px;">読み込み中...</div>
        </div>

        <h4 style="color:#555; margin-bottom:8px; margin-top:20px;">👥 ユーザー権限・部署・拠点の変更</h4>
        <p style="font-size:12px; color:#777; margin:0 0 8px 0; line-height:1.4;">管理者はユーザーの権限（管理者／作業員）、所属部署、所属拠点を変更できます。最後の管理者は作業員に変更できません。所属拠点は看板登録時に自動選択されます。</p>
        <div id="userRoleManageMsg" style="min-height:18px; margin-bottom:8px; font-size:13px; font-weight:bold;"></div>
        <div id="userRoleManageList" style="background:#fafafa; border:1px solid #e0e0e0; border-radius:8px; padding:8px; max-height:240px; overflow-y:auto; margin-bottom:8px;">
            <div style="text-align:center; color:#999; font-size:13px; padding:12px;">読み込み中...</div>
        </div>
        <button type="button" onclick="loadUserRoleManageList()" style="width:100%; background:#7B1FA2; color:white; border:none; padding:10px; border-radius:6px; font-weight:bold; margin-bottom:4px;">🔄 ユーザー一覧を再読込</button>
        `;
    }

    html += `
        <button type="button" onclick="document.getElementById('modal').style.display='none'; if (window.PassionMapTutorial) window.PassionMapTutorial.start('admin', { force: true });" style="width:100%; background:#E3F2FD; color:#1565C0; border:1px solid #90CAF9; padding:12px; border-radius:6px; font-weight:bold; margin-top:15px; cursor:pointer;">📖 チュートリアルをもう一度見る</button>
        <button onclick="document.getElementById('modal').style.display='none'" style="width:100%; background:#9e9e9e; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; margin-top:10px;">閉じる</button>
    `;
    document.getElementById('modalBody').innerHTML = html;
    document.getElementById('modal').style.display = 'flex';
    if (isAdmin) {
        loadOrgInvitesPanel();
        loadUserRoleManageList();
    }
};

window.setOrgInviteManageMsg = function (text, ok) {
    const el = document.getElementById('orgInviteManageMsg');
    if (!el) return;
    el.textContent = text || '';
    el.style.color = ok ? '#2e7d32' : '#c62828';
};

function buildOrgAppUrl_(queryParams) {
    const u = new URL('index.html', window.location.href);
    u.search = '';
    u.hash = '';
    Object.keys(queryParams || {}).forEach(k => {
        if (queryParams[k]) u.searchParams.set(k, queryParams[k]);
    });
    return u.toString();
}

window.copyTextWithFeedback_ = async function (text, msgSetter, label) {
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
        } else {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
        }
        msgSetter(`${label}をコピーしました: ${text}`, true);
    } catch (e) {
        msgSetter(`${label}: ${text}`, true);
    }
};

window.copyOrgLoginUrl = function () {
    const slugEl = document.getElementById('orgInviteOrgSlug');
    const slug = (slugEl ? slugEl.textContent : '') || ((window.PassionMapOrg && window.PassionMapOrg.getCurrentOrgSlug) ? window.PassionMapOrg.getCurrentOrgSlug() : 'default');
    const url = buildOrgAppUrl_({ org: slug });
    window.copyTextWithFeedback_(url, window.setOrgInviteManageMsg, '農園専用URL');
};

window.copyOrgInviteLink = function (code) {
    const url = (window.PassionMapInvite && typeof window.PassionMapInvite.buildInviteUrl === 'function')
        ? window.PassionMapInvite.buildInviteUrl(code)
        : buildOrgAppUrl_({ invite: code });
    window.copyTextWithFeedback_(url, window.setOrgInviteManageMsg, '招待リンク');
};

window.shareOrgInviteLink = async function (code, roleLabel) {
    const orgNameEl = document.getElementById('orgInviteOrgName');
    const orgName = (orgNameEl ? orgNameEl.textContent : '') || localStorage.getItem('passionMapOrgName') || '';
    if (window.PassionMapInvite && typeof window.PassionMapInvite.shareInvite === 'function') {
        const res = await window.PassionMapInvite.shareInvite({ orgName, code, roleLabel });
        if (res.shared) window.setOrgInviteManageMsg('招待リンクを共有しました', true);
        else if (!res.cancelled && res.copied) window.setOrgInviteManageMsg('招待リンクをコピーしました（貼り付けて送信できます）', true);
        return;
    }
    window.copyOrgInviteLink(code);
};

window.lineShareOrgInviteLink = function (code, roleLabel) {
    const orgNameEl = document.getElementById('orgInviteOrgName');
    const orgName = (orgNameEl ? orgNameEl.textContent : '') || localStorage.getItem('passionMapOrgName') || '';
    if (window.PassionMapInvite && typeof window.PassionMapInvite.openLineShare === 'function') {
        window.PassionMapInvite.openLineShare({ orgName, code, roleLabel });
        window.setOrgInviteManageMsg('LINEの共有画面を開きました', true);
        return;
    }
    window.copyOrgInviteLink(code);
};

window.loadOrgInvitesPanel = async function () {
    const listBox = document.getElementById('orgInviteListBox');
    if (!listBox) return;
    const adminUserId = localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '';
    const adminPassword = localStorage.getItem('passionMapUserPw') || localStorage.getItem('pMapAdminPw') || '';
    const orgSlug = (window.PassionMapOrg && window.PassionMapOrg.getCurrentOrgSlug) ? window.PassionMapOrg.getCurrentOrgSlug() : 'default';
    try {
        const res = await callGAS('listOrgInvites', {
            orgId: orgSlug,
            adminUserId: adminUserId,
            adminPassword: adminPassword
        });
        if (!res || res.success === false) {
            listBox.innerHTML = `<div style="text-align:center; color:#c62828; font-size:12px; padding:10px;">${(res && res.message) || '招待一覧の取得に失敗しました'}</div>`;
            return;
        }
        if (res.org) {
            const nameEl = document.getElementById('orgInviteOrgName');
            const nameInp = document.getElementById('orgNameEditInput');
            const slugEl = document.getElementById('orgInviteOrgSlug');
            if (nameEl && res.org.name) nameEl.textContent = res.org.name;
            if (nameInp && res.org.name) nameInp.value = res.org.name;
            if (slugEl && res.org.slug) slugEl.textContent = res.org.slug;
            if (window.PassionMapOrg && typeof window.PassionMapOrg.setCurrentOrg === 'function') {
                window.PassionMapOrg.setCurrentOrg(res.org.slug, res.org.id, res.org.name, true);
            }
        }
        let effectiveRank = (window.PassionMapInvite && typeof window.PassionMapInvite.getCallerRoleRank === 'function')
            ? window.PassionMapInvite.getCallerRoleRank()
            : 1;
        if (typeof res.callerRoleRank === 'number' && isFinite(res.callerRoleRank)) {
            effectiveRank = res.callerRoleRank;
            const roleSel = document.getElementById('inviteRoleSelect');
            if (roleSel && window.PassionMapInvite && typeof window.PassionMapInvite.buildRoleSelectOptionsHtml === 'function') {
                roleSel.innerHTML = window.PassionMapInvite.buildRoleSelectOptionsHtml(effectiveRank, roleSel.value);
            }
        }
        const locSel = document.getElementById('inviteLocationSelect');
        if (locSel && Array.isArray(res.locations)) {
            const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
            locSel.innerHTML = '<option value="">初期拠点: 指定なし</option>' + res.locations.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
        }
        const invites = (Array.isArray(res.invites) ? res.invites : []).filter(inv => {
            if (window.PassionMapInvite && typeof window.PassionMapInvite.getRoleRank === 'function') {
                return window.PassionMapInvite.getRoleRank(inv.rawRole || inv.role, inv.role) <= effectiveRank;
            }
            return true;
        });
        if (!invites.length) {
            listBox.innerHTML = '<div style="text-align:center; color:#888; font-size:12px; padding:10px;">発行済みの招待コードはまだありません</div>';
            return;
        }
        const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
        listBox.innerHTML = invites.map(inv => {
            const expired = inv.expiresAt && new Date(inv.expiresAt).getTime() <= Date.now();
            const maxed = inv.maxUses != null && inv.usedCount >= inv.maxUses;
            const active = inv.isActive && !expired && !maxed;
            const statusText = !inv.isActive ? '無効' : (expired ? '期限切れ' : (maxed ? '上限到達' : '有効'));
            const statusBg = active ? '#e8f5e9' : '#ffebee';
            const statusColor = active ? '#2e7d32' : '#c62828';
            const expStr = inv.expiresAt ? new Date(inv.expiresAt).toLocaleDateString('ja-JP') : '無期限';
            const usageStr = inv.maxUses != null ? `${inv.usedCount}/${inv.maxUses}回` : `${inv.usedCount}回`;
            return `
              <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding:7px 6px; border-bottom:1px solid #eee; font-size:12px;">
                <div style="flex:1; min-width:0;">
                  <div>
                    <code style="font-weight:bold; font-size:13px; background:#fff; padding:1px 5px; border:1px solid #ccc; border-radius:4px;">${esc(inv.code)}</code>
                    <span style="display:inline-block; margin-left:4px; padding:1px 6px; border-radius:10px; font-size:10px; font-weight:bold; background:${statusBg}; color:${statusColor};">${statusText}</span>
                    <span style="margin-left:4px; color:#555;">[${esc(inv.roleLabel || inv.role)}]</span>
                  </div>
                  <div style="font-size:11px; color:#777; margin-top:2px;">
                    ${inv.label ? esc(inv.label) + ' ・ ' : ''}${inv.defaultLocation ? '拠点:' + esc(inv.defaultLocation) + ' ・ ' : ''}使用:${usageStr} ・ 期限:${expStr}
                  </div>
                </div>
                <div style="display:flex; gap:4px; flex-shrink:0; flex-wrap:wrap; justify-content:flex-end;">
                  ${active ? `<button type="button" onclick="shareOrgInviteLink('${esc(inv.code)}','${esc(inv.roleLabel || inv.role)}')" style="padding:5px 8px; background:#1565c0; color:#fff; border:none; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">📤 送る</button>` : ''}
                  ${active ? `<button type="button" onclick="lineShareOrgInviteLink('${esc(inv.code)}','${esc(inv.roleLabel || inv.role)}')" style="padding:5px 8px; background:#06c755; color:#fff; border:none; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">💬 LINE</button>` : ''}
                  ${active ? `<button type="button" onclick="copyOrgInviteLink('${esc(inv.code)}')" style="padding:5px 8px; background:#0288d1; color:#fff; border:none; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">コピー</button>` : ''}
                  ${inv.isActive ? `<button type="button" onclick="revokeOrgInviteFromMyPage('${esc(inv.id)}','${esc(inv.code)}')" style="padding:5px 8px; background:#e53935; color:#fff; border:none; border-radius:4px; font-size:11px; font-weight:bold; cursor:pointer;">無効化</button>` : ''}
                </div>
              </div>
            `;
        }).join('');
    } catch (e) {
        listBox.innerHTML = `<div style="text-align:center; color:#c62828; font-size:12px; padding:10px;">${String(e.message || e)}</div>`;
    }
};

window.saveOrgNameFromMyPage = async function () {
    const inp = document.getElementById('orgNameEditInput');
    const btn = document.getElementById('saveOrgNameBtn');
    const msgEl = document.getElementById('orgNameEditMsg');
    const setMsg = (txt, ok) => {
        if (!msgEl) return;
        msgEl.textContent = txt || '';
        msgEl.style.color = ok ? '#2e7d32' : '#c62828';
    };
    const nextName = String(inp ? inp.value : '').trim();
    if (nextName.length < 2 || nextName.length > 60) {
        setMsg('農園名（会社名）は2〜60文字で入力してください', false);
        return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
    setMsg('', true);
    try {
        const res = await callGAS('updateOrganizationName', {
            name: nextName,
            userName: localStorage.getItem('passionMapUserName') || localStorage.getItem('pMapAdminName') || ''
        });
        if (!res || res.success === false) {
            setMsg((res && res.message) || '農園名の変更に失敗しました', false);
            return;
        }
        const savedName = String(res.orgName || nextName).trim();
        const nameEl = document.getElementById('orgInviteOrgName');
        if (nameEl) nameEl.textContent = savedName;
        if (inp) inp.value = savedName;
        if (window.PassionMapOrg && typeof window.PassionMapOrg.setCurrentOrg === 'function') {
            window.PassionMapOrg.setCurrentOrg(res.orgSlug || '', res.orgId || '', savedName, true);
        }
        setMsg(`✅ 農園名を「${savedName}」に変更しました`, true);
    } catch (e) {
        setMsg(String(e && e.message ? e.message : e), false);
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = '変更を保存'; }
    }
};

window.createOrgInviteFromMyPage = async function () {
    const btn = document.getElementById('createInviteBtn');
    const role = (document.getElementById('inviteRoleSelect') || {}).value || 'worker';
    const defaultLocation = (document.getElementById('inviteLocationSelect') || {}).value || '';
    const label = String((document.getElementById('inviteLabelInput') || {}).value || '').trim();
    const maxUsesRaw = String((document.getElementById('inviteMaxUsesInput') || {}).value || '').trim();
    const expDaysRaw = String((document.getElementById('inviteExpDaysInput') || {}).value || '').trim();
    const adminUserId = localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '';
    const adminPassword = localStorage.getItem('passionMapUserPw') || localStorage.getItem('pMapAdminPw') || '';
    const orgSlug = (window.PassionMapOrg && window.PassionMapOrg.getCurrentOrgSlug) ? window.PassionMapOrg.getCurrentOrgSlug() : 'default';

    if (btn) { btn.disabled = true; btn.textContent = '発行中...'; }
    window.setOrgInviteManageMsg('', true);
    try {
        const res = await callGAS('createOrgInvite', {
            orgId: orgSlug,
            adminUserId: adminUserId,
            adminPassword: adminPassword,
            rawRole: role,
            defaultLocation: defaultLocation,
            label: label,
            maxUses: maxUsesRaw ? Number(maxUsesRaw) : null,
            expiresInDays: expDaysRaw ? Number(expDaysRaw) : null
        });
        if (!res || res.success === false) {
            window.setOrgInviteManageMsg((res && res.message) || '発行に失敗しました', false);
            return;
        }
        const code = res.invite && res.invite.code;
        if (code) {
            const roleLbl = (res.invite && (res.invite.roleLabel || res.invite.role)) || '作業者';
            const invUrl = (window.PassionMapInvite && typeof window.PassionMapInvite.buildInviteUrl === 'function')
                ? window.PassionMapInvite.buildInviteUrl(code)
                : buildOrgAppUrl_({ invite: code });
            const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
            const justBox = document.getElementById('orgInviteJustCreatedBox');
            if (justBox) {
                justBox.style.display = 'block';
                justBox.innerHTML = `
                  <div style="font-weight:bold; color:#1b5e20;">✅ 招待コード発行完了: <code style="background:#fff; padding:1px 6px; border:1px solid #a5d6a7; border-radius:4px;">${esc(code)}</code></div>
                  <div style="font-size:11px; word-break:break-all; background:#fff; padding:5px 7px; border-radius:4px; border:1px solid #c8e6c9; margin:6px 0; color:#1b5e20;">${esc(invUrl)}</div>
                  <div style="display:flex; gap:5px; flex-wrap:wrap;">
                    <button type="button" onclick="shareOrgInviteLink('${esc(code)}','${esc(roleLbl)}')" style="padding:6px 10px; background:#1565c0; color:#fff; border:none; border-radius:5px; font-size:12px; font-weight:bold; cursor:pointer;">📤 共有して送る</button>
                    <button type="button" onclick="lineShareOrgInviteLink('${esc(code)}','${esc(roleLbl)}')" style="padding:6px 10px; background:#06c755; color:#fff; border:none; border-radius:5px; font-size:12px; font-weight:bold; cursor:pointer;">💬 LINEで送る</button>
                    <button type="button" onclick="copyOrgInviteLink('${esc(code)}')" style="padding:6px 10px; background:#0288d1; color:#fff; border:none; border-radius:5px; font-size:12px; font-weight:bold; cursor:pointer;">📋 リンクをコピー</button>
                  </div>
                `;
            }
            window.copyOrgInviteLink(code);
        } else {
            window.setOrgInviteManageMsg('招待リンクを発行しました', true);
        }
        if (document.getElementById('inviteLabelInput')) document.getElementById('inviteLabelInput').value = '';
        await loadOrgInvitesPanel();
    } catch (e) {
        window.setOrgInviteManageMsg(String(e.message || e), false);
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = '🎫 招待リンクを発行する'; }
    }
};

window.revokeOrgInviteFromMyPage = async function (inviteId, code) {
    if (!confirm(`招待コード「${code}」を無効化しますか？`)) return;
    const adminUserId = localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '';
    const adminPassword = localStorage.getItem('passionMapUserPw') || localStorage.getItem('pMapAdminPw') || '';
    const orgSlug = (window.PassionMapOrg && window.PassionMapOrg.getCurrentOrgSlug) ? window.PassionMapOrg.getCurrentOrgSlug() : 'default';
    try {
        const res = await callGAS('revokeOrgInvite', {
            orgId: orgSlug,
            adminUserId: adminUserId,
            adminPassword: adminPassword,
            inviteId: inviteId
        });
        if (!res || res.success === false) {
            window.setOrgInviteManageMsg((res && res.message) || '無効化に失敗しました', false);
            return;
        }
        window.setOrgInviteManageMsg(`招待コード「${code}」を無効化しました`, true);
        await loadOrgInvitesPanel();
    } catch (e) {
        window.setOrgInviteManageMsg(String(e.message || e), false);
    }
};

window.setUserRoleManageMsg = function (text, ok) {
    const el = document.getElementById('userRoleManageMsg');
    if (!el) return;
    el.textContent = text || '';
    el.style.color = ok ? '#2e7d32' : '#c62828';
};

window.loadUserRoleManageList = async function () {
    const listEl = document.getElementById('userRoleManageList');
    if (!listEl) return;
    const adminUserId = localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '';
    const adminPassword = localStorage.getItem('passionMapUserPw') || localStorage.getItem('pMapAdminPw') || '';
    if (!adminUserId || !adminPassword) {
        listEl.innerHTML = '<div style="text-align:center; color:#c62828; font-size:13px; padding:12px;">ログイン情報が不足しています。再ログインしてください。</div>';
        return;
    }
    listEl.innerHTML = '<div style="text-align:center; color:#999; font-size:13px; padding:12px;">読み込み中...</div>';
    window.setUserRoleManageMsg('', true);
    try {
        const res = await callGAS('listUsersForAdmin', {
            adminUserId: adminUserId,
            adminPassword: adminPassword
        });
        if (!res || res.success === false) {
            listEl.innerHTML = `<div style="text-align:center; color:#c62828; font-size:13px; padding:12px;">${(res && res.message) || '取得に失敗しました'}</div>`;
            return;
        }
        const users = Array.isArray(res.users) ? res.users : [];
        if (!users.length) {
            listEl.innerHTML = '<div style="text-align:center; color:#999; font-size:13px; padding:12px;">ユーザーがありません</div>';
            return;
        }
        const esc = (s) => String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
        let deptOpts = Array.isArray(res.departments) && res.departments.length
            ? res.departments.slice()
            : ['運営', '未設定'];
        users.forEach(u => {
            const d = String((u && u.dept) || '').trim();
            if (d && deptOpts.indexOf(d) < 0) deptOpts.unshift(d);
        });
        let locOpts = Array.isArray(res.locations) && res.locations.length
            ? res.locations.slice()
            : (Array.isArray(pdlLocations) ? pdlLocations.slice() : []);
        users.forEach(u => {
            const loc = String((u && u.location) || '').trim();
            if (loc && locOpts.indexOf(loc) < 0) locOpts.unshift(loc);
        });
        const normRawRole = (raw, ui) => {
            const r = String(raw || '').trim();
            const low = r.toLowerCase();
            if (low === 'developer' || r === '開発者') return 'developer';
            if (low === 'owner' || r === '経営者' || r === 'オーナー') return 'owner';
            if (low === 'admin' || r === '管理者') return 'admin';
            if (low === 'worker' || r === '作業者' || r === '作業員') return 'worker';
            return ui === '管理者' ? 'admin' : 'worker';
        };
        const getRank = (rr) => rr === 'developer' ? 3 : (rr === 'owner' ? 2 : (rr === 'admin' ? 1 : 0));
        const actorRawRole = normRawRole(localStorage.getItem('passionMapUserRawRole'), localStorage.getItem('passionMapUserRole'));
        const actorRank = getRank(actorRawRole);
        const roleChoices = [
            { raw: 'worker', label: '作業者', rank: 0 },
            { raw: 'admin', label: '管理者', rank: 1 },
            { raw: 'owner', label: '経営者', rank: 2 },
            { raw: 'developer', label: '開発者', rank: 3 }
        ];
        listEl.innerHTML = users.map((u, idx) => {
            const rawRole = normRawRole(u.rawRole, u.role);
            const isLocked = getRank(rawRole) > actorRank;
            const uid = esc(u.userId);
            const uname = esc(u.userName || '');
            const dept = String(u.dept || '未設定').trim() || '未設定';
            const location = String(u.location || '').trim();
            const roleOptions = roleChoices.map(rc => {
                const optDisabled = (rc.rank > actorRank && rc.raw !== rawRole) ? 'disabled' : '';
                return `<option value="${rc.raw}" ${rawRole === rc.raw ? 'selected' : ''} ${optDisabled}>${rc.label}</option>`;
            }).join('');
            const deptOptions = deptOpts.map(d =>
                `<option value="${esc(d)}" ${d === dept ? 'selected' : ''}>${esc(d)}</option>`
            ).join('');
            const locationOptions = `<option value="" ${!location ? 'selected' : ''}>未設定</option>` + locOpts.map(l =>
                `<option value="${esc(l)}" ${l === location ? 'selected' : ''}>${esc(l)}</option>`
            ).join('');
            return `
              <div style="display:flex; align-items:center; gap:8px; padding:8px; border-bottom:1px solid #eee; flex-wrap:wrap;" data-user-id="${uid}">
                <div style="flex:1; min-width:120px;">
                  <div style="font-weight:bold; font-size:13px; color:#333;">${uname || uid}</div>
                  <div style="font-size:11px; color:#888;">ID: ${uid}</div>
                </div>
                <select class="user-role-select" data-idx="${idx}" ${isLocked ? 'disabled' : ''} style="padding:6px 8px; font-size:13px; border:1px solid #ccc; border-radius:4px;">
                  ${roleOptions}
                </select>
                <select class="user-dept-select" data-idx="${idx}" style="padding:6px 8px; font-size:13px; border:1px solid #ccc; border-radius:4px; min-width:110px;" title="所属部署">
                  ${deptOptions}
                </select>
                <select class="user-location-select" data-idx="${idx}" style="padding:6px 8px; font-size:13px; border:1px solid #ccc; border-radius:4px; min-width:110px;" title="所属拠点">
                  ${locationOptions}
                </select>
                <button type="button" class="user-role-change-btn" data-idx="${idx}" ${isLocked ? 'disabled style="padding:6px 10px; background:#bdbdbd; color:#fff; border:none; border-radius:4px; font-size:12px; font-weight:bold; cursor:not-allowed; white-space:nowrap;"' : 'style="padding:6px 10px; background:#7B1FA2; color:#fff; border:none; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer; white-space:nowrap;"'}>権限</button>
                <button type="button" class="user-dept-change-btn" data-idx="${idx}" style="padding:6px 10px; background:#455a64; color:#fff; border:none; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer; white-space:nowrap;">部署</button>
                <button type="button" class="user-location-change-btn" data-idx="${idx}" style="padding:6px 10px; background:#2e7d32; color:#fff; border:none; border-radius:4px; font-size:12px; font-weight:bold; cursor:pointer; white-space:nowrap;">拠点</button>
              </div>
            `;
        }).join('');
        window._userRoleManageUsers = users;
        listEl.querySelectorAll('.user-role-change-btn').forEach(btn => {
            btn.addEventListener('click', function () {
                const idx = parseInt(this.getAttribute('data-idx'), 10);
                const user = (window._userRoleManageUsers || [])[idx];
                if (!user) return;
                const sel = listEl.querySelector('.user-role-select[data-idx="' + idx + '"]');
                changeUserRoleFromAdmin(user.userId, sel ? sel.value : user.role);
            });
        });
        listEl.querySelectorAll('.user-dept-change-btn').forEach(btn => {
            btn.addEventListener('click', function () {
                const idx = parseInt(this.getAttribute('data-idx'), 10);
                const user = (window._userRoleManageUsers || [])[idx];
                if (!user) return;
                const sel = listEl.querySelector('.user-dept-select[data-idx="' + idx + '"]');
                changeUserDeptFromAdmin(user.userId, sel ? sel.value : user.dept);
            });
        });
        listEl.querySelectorAll('.user-location-change-btn').forEach(btn => {
            btn.addEventListener('click', function () {
                const idx = parseInt(this.getAttribute('data-idx'), 10);
                const user = (window._userRoleManageUsers || [])[idx];
                if (!user) return;
                const sel = listEl.querySelector('.user-location-select[data-idx="' + idx + '"]');
                changeUserLocationFromAdmin(user.userId, sel ? sel.value : user.location);
            });
        });
    } catch (e) {
        listEl.innerHTML = `<div style="text-align:center; color:#c62828; font-size:13px; padding:12px;">${String(e.message || e)}</div>`;
    }
};

window.changeUserLocationFromAdmin = async function (targetUserId, selectedLocation) {
    const newLocation = String(selectedLocation || '').trim();
    const adminUserId = localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '';
    const adminPassword = localStorage.getItem('passionMapUserPw') || localStorage.getItem('pMapAdminPw') || '';
    if (!adminUserId || !adminPassword) {
        window.setUserRoleManageMsg('ログイン情報が不足しています', false);
        return;
    }
    const label = newLocation || '未設定';
    if (!confirm(`「${targetUserId}」の所属拠点を「${label}」に変更しますか？`)) return;
    window.setUserRoleManageMsg('拠点を変更中...', true);
    try {
        const res = await callGAS('updateUserLocations', {
            updates: [{ userId: targetUserId, location: newLocation }],
            userName: localStorage.getItem('passionMapUserName') || adminUserId
        });
        if (!res || res.success === false) {
            window.setUserRoleManageMsg((res && res.message) || '拠点の変更に失敗しました', false);
            return;
        }
        window.setUserRoleManageMsg(`拠点を変更しました（${targetUserId}: ${label}）`, true);
        const targetNorm = typeof vpNormIdentity_ === 'function' ? vpNormIdentity_(targetUserId) : String(targetUserId || '').trim().toLowerCase();
        [window.pdlUserLocations, window._userRoleManageUsers].forEach(arr => {
            if (!Array.isArray(arr)) return;
            arr.forEach(u => {
                if (!u) return;
                const uidNorm = typeof vpNormIdentity_ === 'function' ? vpNormIdentity_(u.userId) : String(u.userId || '').trim().toLowerCase();
                if (uidNorm && uidNorm === targetNorm) u.location = newLocation;
            });
        });
        const isSelf = [
            adminUserId,
            localStorage.getItem('pMapAdminId'),
            localStorage.getItem('passionMapUserId')
        ].some(id => {
            if (!id) return false;
            const n = typeof vpNormIdentity_ === 'function' ? vpNormIdentity_(id) : String(id).trim().toLowerCase();
            return n === targetNorm;
        });
        if (isSelf) {
            localStorage.setItem('passionMapUserLocation', newLocation);
            if (typeof vpApplyResolvedAccountLocToOpenForm_ === 'function') {
                try { vpApplyResolvedAccountLocToOpenForm_(newLocation, { checkedServer: !newLocation }); } catch (e) { }
            }
        }
        loadUserRoleManageList();
    } catch (e) {
        window.setUserRoleManageMsg(String(e.message || e), false);
    }
};

window.changeUserDeptFromAdmin = async function (targetUserId, selectedDept) {
    const newDept = String(selectedDept || '未設定').trim() || '未設定';
    const adminUserId = localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '';
    const adminPassword = localStorage.getItem('passionMapUserPw') || localStorage.getItem('pMapAdminPw') || '';
    if (!adminUserId || !adminPassword) {
        window.setUserRoleManageMsg('ログイン情報が不足しています', false);
        return;
    }
    if (!confirm(`「${targetUserId}」の部署を「${newDept}」に変更しますか？`)) return;
    window.setUserRoleManageMsg('部署を変更中...', true);
    try {
        const res = await callGAS('updateUserDepts', {
            updates: [{ userId: targetUserId, dept: newDept }],
            userName: localStorage.getItem('passionMapUserName') || adminUserId
        });
        if (!res || res.success === false) {
            window.setUserRoleManageMsg((res && res.message) || '部署の変更に失敗しました', false);
            return;
        }
        window.setUserRoleManageMsg(`部署を変更しました（${targetUserId}: ${newDept}）`, true);
        if (String(targetUserId) === String(adminUserId)) {
            localStorage.setItem('passionMapUserDept', newDept);
        }
        loadUserRoleManageList();
    } catch (e) {
        window.setUserRoleManageMsg(String(e.message || e), false);
    }
};

window.changeUserRoleFromAdmin = async function (targetUserId, selectedRole) {
    const rawInput = String(selectedRole || 'worker').trim();
    const roleLabelMap = { developer: '開発者', owner: '経営者', admin: '管理者', worker: '作業者' };
    const newRoleLabel = roleLabelMap[rawInput] || rawInput;
    const compatRole = (rawInput === 'worker' || rawInput === '作業者' || rawInput === '作業員') ? '作業員' : '管理者';
    const adminUserId = localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '';
    const adminPassword = localStorage.getItem('passionMapUserPw') || localStorage.getItem('pMapAdminPw') || '';
    if (!adminUserId || !adminPassword) {
        window.setUserRoleManageMsg('ログイン情報が不足しています', false);
        return;
    }
    if (!confirm(`「${targetUserId}」の権限を「${newRoleLabel}」に変更しますか？`)) return;
    window.setUserRoleManageMsg('変更中...', true);
    try {
        const res = await callGAS('updateUserRole', {
            adminUserId: adminUserId,
            adminPassword: adminPassword,
            targetUserId: targetUserId,
            newRole: compatRole,
            rawRole: rawInput
        });
        if (!res || res.success === false) {
            window.setUserRoleManageMsg((res && res.message) || '変更に失敗しました', false);
            return;
        }
        const dispRole = res.roleLabel || res.role || newRoleLabel;
        window.setUserRoleManageMsg((res.message || '変更しました') + `（${res.userName || targetUserId}: ${dispRole}）`, true);
        if (String(targetUserId) === String(adminUserId)) {
            if (res.role) localStorage.setItem('passionMapUserRole', res.role);
            if (res.rawRole) localStorage.setItem('passionMapUserRawRole', res.rawRole);
        }
        loadUserRoleManageList();
    } catch (e) {
        window.setUserRoleManageMsg(String(e.message || e), false);
    }
};


window.doChangeId = async function () {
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
            if (typeof currentStaffId !== 'undefined') currentStaffId = newId; // Update global var if it exists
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

window.doChangePassword = async function () {
    const current = document.getElementById('myCurrentPw').value;
    const newPw = document.getElementById('myNewPw').value;
    const confirmPw = document.getElementById('myNewPwConfirm').value;
    const resultDiv = document.getElementById('changePwResult');
    const btn = document.getElementById('changePwBtn');
    const staffId = localStorage.getItem('passionMapUserId');

    if (!current || !newPw) { resultDiv.innerText = '❌ すべての項目を入力してください'; resultDiv.style.color = 'red'; return; }
    if (newPw !== confirmPw) { resultDiv.innerText = '❌ 新しいパスワードが一致しません'; resultDiv.style.color = 'red'; return; }
    if (newPw.length < 4) { resultDiv.innerText = '❌ 4文字以上で入力してください'; resultDiv.style.color = 'red'; return; }

    btn.disabled = true; btn.innerText = '変更中...';
    try {
        const res = await callGAS('changePassword', { userId: staffId, currentPassword: current, newPassword: newPw });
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
};

window.openBatchDeleteModal = () => {
    if ((localStorage.getItem('passionMapUserRole') || '作業員') !== '管理者') {
        customAlert('管理者権限がないため、圃場の削除はできません。');
        return;
    }

    isBatchDeleteMode = true;
    selectedForDelete = [];
    document.getElementById('batchDeleteCount').innerText = '0';
    if (infoWindow) infoWindow.close();
    document.getElementById('batchDeleteModePanel').style.display = 'block';
    customAlert("削除したい圃場や看板を地図上でタップして選択してください。");
};

window.cancelBatchDeleteMode = () => {
    isBatchDeleteMode = false;
    selectedForDelete.forEach(id => {
        let p = loadedPolygons[id];
        if (p) {
            if (p.isMarker && p.marker) {
                p.marker.setOptions({ opacity: 1.0 });
            } else if (p.polygon) {
                const dC = getAdminColor(p.status);
                p.polygon.setOptions({ strokeColor: dC, strokeWeight: 3 });
            }
        }
    });
    selectedForDelete = [];
    document.getElementById('batchDeleteModePanel').style.display = 'none';
};

window.execBatchDelete = async () => {
    if (selectedForDelete.length === 0) {
        customAlert("削除する項目が選択されていません。");
        return;
    }
    if (await customConfirm(`選択した ${selectedForDelete.length}件 を完全に削除しますか？\n(※この操作は取り消せません)`)) {
        let targets = [...selectedForDelete];
        cancelBatchDeleteMode();
        await doDeletePolygons(targets);
    }
};

window.refreshAllStatusSelects = (selectedVal) => {
    const listHtml = pdlStatuses.map(s => `<option value="${s}">${s}</option>`).join('');
    const optionsWithSpecial = (emptyLabel) =>
        `<option value="">${emptyLabel}</option>` + listHtml +
        `<option value="ADD_NEW" style="color:#1976d2;font-weight:bold;">➕ 新規項目追加...</option>` +
        `<option value="MANAGE_STATUS" style="color:#d32f2f;font-weight:bold;">⚙️ 項目の編集・削除...</option>`;

    const statEl = document.getElementById('fieldStatus');
    if (statEl) {
        const curVal = selectedVal !== undefined ? selectedVal : statEl.value;
        statEl.innerHTML = optionsWithSpecial('稼働状況');
        if (curVal && pdlStatuses.includes(curVal)) statEl.value = curVal;
    }

    const edS = document.getElementById('edS');
    if (edS) {
        const curVal = selectedVal !== undefined ? selectedVal : edS.value;
        edS.innerHTML = optionsWithSpecial('未設定');
        if (curVal && pdlStatuses.includes(curVal)) edS.value = curVal;
    }
};

window.openFieldStatusManager = (autoFocusAdd = false) => {
    renderStatusManagerModalUI(autoFocusAdd);
};

function renderStatusManagerModalUI(autoFocusAdd = false) {
    const modal = document.getElementById('modal');
    const modalBody = document.getElementById('modalBody');
    if (!modal || !modalBody) return;

    let itemsHtml = '';
    if (pdlStatuses.length === 0) {
        itemsHtml = '<div style="color:#888; text-align:center; padding:15px; font-size:13px;">登録されている稼働状況はありません</div>';
    } else {
        itemsHtml = pdlStatuses.map((st, idx) => `
            <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 12px; border-bottom:1px solid #eee; background:${idx % 2 === 0 ? '#fff' : '#f9f9f9'}; border-radius:4px; margin-bottom:4px;">
                <span style="font-weight:bold; font-size:14px; color:#333; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:180px;">${st}</span>
                <div style="display:flex; gap:6px; flex-shrink:0;">
                    <button type="button" onclick="adminEditFieldStatusItem('${st}')" style="background:#e3f2fd; color:#1976d2; border:1px solid #90caf9; border-radius:4px; padding:4px 8px; font-size:12px; cursor:pointer; font-weight:bold;">✏️ 編集</button>
                    <button type="button" onclick="adminDeleteFieldStatusItem('${st}')" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:4px 8px; font-size:12px; cursor:pointer; font-weight:bold;">🗑️ 削除</button>
                </div>
            </div>
        `).join('');
    }

    modalBody.innerHTML = `
        <div style="width:340px; max-width:100%; box-sizing:border-box; text-align:left; font-family:sans-serif;">
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #4CAF50; padding-bottom:8px; margin-bottom:12px;">
                <h3 style="margin:0; font-size:16px; color:#2E7D32;">🚜 稼働状況マスタの管理</h3>
                <span onclick="document.getElementById('modal').style.display='none'" style="cursor:pointer; font-size:20px; color:#888; font-weight:bold;">&times;</span>
            </div>
            
            <div style="margin-bottom:15px; background:#f0f4c3; padding:10px; border-radius:6px;">
                <label style="font-size:12px; font-weight:bold; color:#33691E; display:block; margin-bottom:4px;">➕ 新規稼働状況の追加</label>
                <div style="display:flex; gap:6px;">
                    <input type="text" id="newStatusInput" placeholder="例: 休耕中, 作付中..." style="flex:1; padding:6px 8px; border:1px solid #ccc; border-radius:4px; font-size:13px;">
                    <button type="button" onclick="adminAddNewFieldStatusItem()" style="background:#4CAF50; color:white; border:none; padding:6px 12px; border-radius:4px; font-weight:bold; cursor:pointer; font-size:13px;">追加</button>
                </div>
            </div>

            <div style="margin-bottom:15px;">
                <div style="font-size:12px; font-weight:bold; color:#555; margin-bottom:6px;">📋 登録中の項目一覧 (${pdlStatuses.length}件)</div>
                <div style="max-height:220px; overflow-y:auto; border:1px solid #e0e0e0; border-radius:6px; padding:4px; background:#fafafa;">
                    ${itemsHtml}
                </div>
            </div>

            <div style="text-align:right;">
                <button type="button" onclick="document.getElementById('modal').style.display='none'" style="background:#757575; color:white; border:none; padding:8px 16px; border-radius:4px; font-weight:bold; cursor:pointer;">閉じる</button>
            </div>
        </div>
    `;
    modal.style.display = 'flex';
    if (autoFocusAdd) {
        setTimeout(() => {
            const input = document.getElementById('newStatusInput');
            if (input) input.focus();
        }, 100);
    }
}

window.adminAddNewFieldStatusItem = async () => {
    const input = document.getElementById('newStatusInput');
    if (!input) return;
    let newVal = String(input.value || '').trim();
    if (!newVal) {
        customAlert("稼働状況名を入力してください");
        return;
    }
    if (pdlStatuses.includes(newVal)) {
        customAlert("すでに同じ名前の稼働状況が存在します");
        return;
    }

    pdlStatuses.push(newVal);
    refreshAllStatusSelects(newVal);
    renderStatusManagerModalUI();

    try {
        await callGAS('addFieldStatus', { statusName: newVal });
        persistAdminInitCache_();
        showAdminSyncToast('☁️ 稼働状況を保存しました', 'ok');
    } catch (e) {
        customAlert("稼働状況の保存に失敗しました");
    }
};

window.adminEditFieldStatusItem = async (oldVal) => {
    let newVal = prompt(`「${oldVal}」の新しい名称を入力してください:`, oldVal);
    if (!newVal || newVal.trim() === '' || newVal.trim() === oldVal) return;
    newVal = newVal.trim();

    if (pdlStatuses.includes(newVal)) {
        customAlert("すでに同名の稼働状況が存在します");
        return;
    }

    const idx = pdlStatuses.indexOf(oldVal);
    if (idx !== -1) pdlStatuses[idx] = newVal;

    if (typeof loadedPolygons === 'object') {
        Object.keys(loadedPolygons).forEach(id => {
            if (loadedPolygons[id].status === oldVal) {
                loadedPolygons[id].status = newVal;
            }
        });
    }

    refreshAllStatusSelects(newVal);
    renderStatusManagerModalUI();

    try {
        await callGAS('editFieldStatus', { oldStatusName: oldVal, newStatusName: newVal });
    } catch (e) {
        customAlert("稼働状況の編集保存に失敗しました");
    }
};

window.adminDeleteFieldStatusItem = async (targetVal) => {
    if (!confirm(`「${targetVal}」を稼働状況マスタから削除しますか？\n（※既存の圃場の記録はそのまま保持されます）`)) return;

    pdlStatuses = pdlStatuses.filter(s => s !== targetVal);
    refreshAllStatusSelects();
    renderStatusManagerModalUI();

    try {
        await callGAS('deleteFieldStatus', { statusName: targetVal });
    } catch (e) {
        customAlert("稼働状況の削除に失敗しました");
    }
};

window.handleStatusSelect = async (sel) => {
    if (sel.value === 'ADD_NEW') {
        sel.value = '';
        openFieldStatusManager(true);
    } else if (sel.value === 'MANAGE_STATUS') {
        sel.value = '';
        openFieldStatusManager(false);
    }
};


// トラッキング（移動履歴）用
let trackingWatchId = null;
let lastTrackingTime = 0;

// window.toggleTracking は tracking.js の共通モジュールを使用
if (!window.toggleTracking) {
    window.toggleTracking = () => {
        if (typeof window.showClockModal === 'function') {
            const dt = { date: new Date().toISOString().split('T')[0], time: new Date().toTimeString().slice(0, 5) };
            let html = `<h3 style="margin-top:0; color:#4CAF50;">🏃‍♂️ 出勤処理</h3>`;
            html += `<label class="form-label" style="display:block; margin-bottom:5px;">出勤日</label>`;
            html += `<input type="date" id="clockInDate" class="form-input" style="width:100%; box-sizing:border-box; padding:10px; font-size:16px; margin-bottom:10px;" value="${dt.date}">`;
            html += `<label class="form-label" style="display:block; margin-bottom:5px;">出勤時間</label>`;
            html += `<input type="text" id="clockInTime" class="form-input app-time-input" readonly inputmode="none" style="width:100%; box-sizing:border-box; padding:10px; font-size:16px; margin-bottom:10px; background:#fff; cursor:pointer;" value="${dt.time}" onclick="if(window.openAppTimePicker) openAppTimePicker('clockInTime', '出勤時間')">`;
            if (typeof buildClockInAdjustmentButtonsHtml === 'function') {
                html += buildClockInAdjustmentButtonsHtml('clockInTime');
            } else {
                const btnP = 'background:#f1f8e9;color:#2e7d32;border:1px solid #a5d6a7;border-radius:6px;padding:8px 4px;font-weight:bold;font-size:12px;cursor:pointer;text-align:center;';
                const btnN = 'background:#fff3e0;color:#e65100;border:1px solid #ffcc80;border-radius:6px;padding:8px 4px;font-weight:bold;font-size:12px;cursor:pointer;text-align:center;';
                html += '<div style="display:grid;grid-template-columns:repeat(3, 1fr);gap:6px;margin:0 0 10px;">';
                html += '<button type="button" onclick="if(window.adjustClockInTime) adjustClockInTime(\'clockInTime\', 60)" style="' + btnP + '">+1時間</button>';
                html += '<button type="button" onclick="if(window.adjustClockInTime) adjustClockInTime(\'clockInTime\', 30)" style="' + btnP + '">+30分</button>';
                html += '<button type="button" onclick="if(window.adjustClockInTime) adjustClockInTime(\'clockInTime\', 15)" style="' + btnP + '">+15分</button>';
                html += '<button type="button" onclick="if(window.adjustClockInTime) adjustClockInTime(\'clockInTime\', -60)" style="' + btnN + '">-1時間</button>';
                html += '<button type="button" onclick="if(window.adjustClockInTime) adjustClockInTime(\'clockInTime\', -30)" style="' + btnN + '">-30分</button>';
                html += '<button type="button" onclick="if(window.adjustClockInTime) adjustClockInTime(\'clockInTime\', -15)" style="' + btnN + '">-15分</button>';
                html += '</div>';
            }
            html += `<div style="display:flex; gap:10px;">`;
            html += `  <button onclick="confirmClockIn()" style="background:#4CAF50; color:white; flex:1; padding:12px; border-radius:4px; border:none; font-weight:bold; cursor:pointer;">出勤する</button>`;
            html += `  <button onclick="if(window.hideClockModal) window.hideClockModal(); else document.getElementById('modal').style.display='none'" style="background:#ccc; color:#333; flex:1; padding:12px; border-radius:4px; border:none; font-weight:bold; cursor:pointer;">キャンセル</button>`;
            html += `</div>`;
            window.showClockModal(html);
        }
    };
}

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



window.passionWatchId = null;
window.passionLastTime = 0;

window.syncTrackingUI = function () {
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
        } catch (e) { }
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
        if (typeof window.startMovementTracking_ === 'function') {
            window.startMovementTracking_();
        } else if (
            !(typeof window.hasNativeBgTrackingBridge_ === 'function' && window.hasNativeBgTrackingBridge_()) &&
            navigator.geolocation &&
            window.passionWatchId === null
        ) {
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
            }, (err) => { }, { enableHighAccuracy: true });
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
            } catch (e) { }
        }

        if (!showTodayPin && window.clockInMarker) {
            window.clockInMarker.setMap(null);
            window.clockInMarker = null;
        }
    }
};


// toggleTracking は tracking.js の共通モーダル処理を使用します


window.addEventListener('storage', (e) => {
    if (e.key === 'passionMapClockIn' || e.key === 'passionMapClockInToday') {
        window.syncTrackingUI();
    }
});

document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => {
        if (typeof window.syncTrackingUI === 'function') {
            window.syncTrackingUI();
        }
        if (typeof window.refreshClockBoardBadge === 'function') {
            window.refreshClockBoardBadge();
        }
    }, 500);
});

function clockBoardEsc_(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function clockBoardRequester_() {
    return {
        requesterId: localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '',
        requesterName: localStorage.getItem('passionMapUserName') || ''
    };
}

function clockBoardShiftDate_(ymd, days) {
    const p = String(ymd || '').split('-').map(Number);
    const d = new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
    d.setDate(d.getDate() + days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + dd;
}

window._clockBoardState = { dateYmd: '', filter: '', data: null };

window.closeClockBoardModal = function () {
    const el = document.getElementById('clockBoardModal');
    if (el) el.style.display = 'none';
};

window.openClockBoardModal = function (dateYmd) {
    const el = document.getElementById('clockBoardModal');
    if (!el) return;
    el.style.display = 'flex';
    window.loadClockBoard(dateYmd || (window._clockBoardState && window._clockBoardState.dateYmd) || '');
};

window.setClockBoardFilter = function (filter) {
    window._clockBoardState.filter = filter || 'all';
    window.renderClockBoard();
};

window.loadClockBoard = async function (dateYmd) {
    const body = document.getElementById('clockBoardBody');
    if (!body) return;
    body.innerHTML = '<div style="text-align:center;padding:40px;color:#888;">読み込み中...</div>';
    try {
        const req = clockBoardRequester_();
        const data = await callGAS('getStaffClockBoard', {
            requesterId: req.requesterId,
            requesterName: req.requesterName,
            dateYmd: dateYmd || ''
        });
        if (!data || data.success === false) {
            body.innerHTML = '<div style="color:#c62828;padding:20px;">' + clockBoardEsc_((data && data.message) || '取得できませんでした') + '</div>';
            return;
        }
        window._clockBoardState.dateYmd = data.dateYmd;
        window._clockBoardState.data = data;
        if (!window._clockBoardState.filter) {
            window._clockBoardState.filter = (data.pendingCount > 0) ? 'pending' : 'all';
        }
        window.renderClockBoard();
        window.updateClockBoardBadge(data);
    } catch (e) {
        body.innerHTML = '<div style="color:#c62828;padding:20px;">' + clockBoardEsc_(e.message || e) + '</div>';
    }
};

window.updateClockBoardBadge = function (data) {
    const badge = document.getElementById('clockBoardPendingBadge');
    if (!badge) return;
    const n = data && typeof data.pendingCount === 'number' ? data.pendingCount : 0;
    if (n > 0) {
        badge.style.display = 'inline-block';
        badge.textContent = String(n);
    } else {
        badge.style.display = 'none';
    }
};

window.refreshClockBoardBadge = async function () {
    try {
        const req = clockBoardRequester_();
        if (!req.requesterId && !req.requesterName) return;
        const data = await callGAS('getStaffClockBoard', {
            requesterId: req.requesterId,
            requesterName: req.requesterName
        }, 0);
        if (data && data.success !== false) window.updateClockBoardBadge(data);
    } catch (e) { }
};

window.renderClockBoard = function () {
    const body = document.getElementById('clockBoardBody');
    const st = window._clockBoardState || {};
    const data = st.data;
    if (!body || !data) return;
    const filter = st.filter || 'all';
    const members = Array.isArray(data.members) ? data.members : [];
    const filtered = members.filter(function (m) {
        if (filter === 'pending') return m.status === 'clocked_out' && !m.confirmed;
        if (filter === 'working') return m.status === 'working' || m.status === 'forgot';
        if (filter === 'done') return m.status === 'clocked_out';
        if (filter === 'none') return m.status === 'none';
        return true;
    });
    const chip = function (id, label, count) {
        const on = filter === id;
        return '<button onclick="setClockBoardFilter(\'' + id + '\')" style="border:1px solid ' + (on ? '#2e7d32' : '#ccc') + ';background:' + (on ? '#e8f5e9' : '#fff') + ';color:' + (on ? '#1b5e20' : '#555') + ';border-radius:16px;padding:6px 12px;font-size:12px;font-weight:bold;cursor:pointer;">' + label + (count != null ? ' ' + count : '') + '</button>';
    };
    const pending = data.pendingCount || 0;
    let html = '';
    html += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap;">';
    html += '<button onclick="loadClockBoard(\'' + clockBoardShiftDate_(data.dateYmd, -1) + '\')" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:6px 10px;cursor:pointer;font-weight:bold;">◀</button>';
    html += '<input type="date" value="' + clockBoardEsc_(data.dateYmd) + '" onchange="loadClockBoard(this.value)" style="padding:6px 8px;border:1px solid #ccc;border-radius:6px;font-size:14px;font-weight:bold;">';
    html += '<button onclick="loadClockBoard(\'' + clockBoardShiftDate_(data.dateYmd, 1) + '\')" style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:6px 10px;cursor:pointer;font-weight:bold;">▶</button>';
    if (data.dateYmd !== data.todayYmd) {
        html += '<button onclick="loadClockBoard(\'' + clockBoardEsc_(data.todayYmd) + '\')" style="border:none;background:#2e7d32;color:#fff;border-radius:6px;padding:6px 10px;cursor:pointer;font-weight:bold;font-size:12px;">今日</button>';
    }
    html += '<button onclick="loadClockBoard(\'' + clockBoardEsc_(data.dateYmd) + '\')" style="margin-left:auto;border:1px solid #90caf9;background:#e3f2fd;color:#1565c0;border-radius:6px;padding:6px 10px;cursor:pointer;font-weight:bold;font-size:12px;">更新</button>';
    html += '</div>';
    html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">';
    html += chip('pending', '退勤あり（未確認）', pending);
    html += chip('working', '出勤中', data.workingCount || 0);
    html += chip('done', '退勤済み', data.clockedOutCount || 0);
    html += chip('none', '未出勤');
    html += chip('all', '全員', members.length);
    html += '</div>';
    if (pending > 0 && filter !== 'pending') {
        html += '<div style="background:#fff3e0;border:1px solid #ffcc80;color:#e65100;padding:8px 12px;border-radius:8px;margin-bottom:12px;font-size:13px;font-weight:bold;">退勤登録が ' + pending + ' 件あります。未確認タブから確認できます。</div>';
    }
    if (!filtered.length) {
        html += '<div style="text-align:center;color:#888;padding:30px;">該当するメンバーはいません</div>';
        body.innerHTML = html;
        return;
    }
    filtered.forEach(function (m) {
        const mi = members.indexOf(m);
        const name = clockBoardEsc_(m.userName);
        let statusLabel = '未出勤';
        let bg = '#fafafa';
        let border = '#e0e0e0';
        let accent = '#9e9e9e';
        if (m.status === 'working') {
            statusLabel = '出勤中';
            bg = '#e3f2fd';
            border = '#90caf9';
            accent = '#1565c0';
        } else if (m.status === 'forgot') {
            statusLabel = '退勤忘れ';
            bg = '#fce4ec';
            border = '#f48fb1';
            accent = '#c2185b';
        } else if (m.status === 'clocked_out' && !m.confirmed) {
            statusLabel = '退勤登録あり';
            bg = '#fff8e1';
            border = '#ffd54f';
            accent = '#f57f17';
        } else if (m.status === 'clocked_out') {
            statusLabel = '確認済み';
            bg = '#e8f5e9';
            border = '#a5d6a7';
            accent = '#2e7d32';
        }
        const timeLine = (m.clockInTime ? ('出勤 ' + m.clockInTime) : '') +
            (m.clockOutTime ? ((m.clockInTime ? '  →  ' : '') + '退勤 ' + m.clockOutTime) : '');
        const extra = [m.clockOutNote, m.lunchNote].filter(Boolean).join(' / ');
        html += '<div style="background:' + bg + ';border:1px solid ' + border + ';border-left:5px solid ' + accent + ';border-radius:10px;padding:12px;margin-bottom:8px;">';
        html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">';
        html += '<div><div style="font-weight:bold;font-size:16px;">' + name + '</div>';
        html += '<div style="font-size:12px;color:' + accent + ';font-weight:bold;margin-top:2px;">' + statusLabel + '</div>';
        if (timeLine) html += '<div style="font-size:14px;margin-top:4px;">' + clockBoardEsc_(timeLine) + '</div>';
        if (extra) html += '<div style="font-size:12px;color:#666;margin-top:2px;">' + clockBoardEsc_(extra) + '</div>';
        if (m.confirmedBy) html += '<div style="font-size:11px;color:#2e7d32;margin-top:4px;">確認: ' + clockBoardEsc_(m.confirmedBy) + (m.confirmedAt ? ('（' + clockBoardEsc_(m.confirmedAt) + '）') : '') + '</div>';
        html += '</div>';
        if (m.status === 'clocked_out') {
            if (!m.confirmed) {
                html += '<button onclick="confirmClockBoardMember(' + mi + ', false)" style="background:#f57f17;color:#fff;border:none;border-radius:8px;padding:10px 14px;font-weight:bold;cursor:pointer;white-space:nowrap;">確認する</button>';
            } else {
                html += '<button onclick="confirmClockBoardMember(' + mi + ', true)" style="background:#fff;color:#666;border:1px solid #ccc;border-radius:8px;padding:8px 12px;font-size:12px;cursor:pointer;white-space:nowrap;">確認を取消</button>';
            }
        }
        html += '</div></div>';
    });
    body.innerHTML = html;
};

window.confirmClockBoardMember = async function (memberIndex, undo) {
    const st = window._clockBoardState || {};
    const data = st.data;
    if (!data) return;
    const m = (data.members || [])[memberIndex];
    const userName = m && m.userName;
    if (!userName) return;
    try {
        const req = clockBoardRequester_();
        const res = await callGAS('confirmStaffClockOut', {
            requesterId: req.requesterId,
            requesterName: req.requesterName,
            dateYmd: data.dateYmd,
            targetUserName: userName,
            undo: !!undo,
            clockInTime: (m && m.clockInTime) || '',
            clockOutTime: (m && m.clockOutTime) || '',
            note: (m && (m.clockOutNote || m.lunchNote)) || ''
        });
        if (res && res.success === false) {
            if (typeof customAlert === 'function') customAlert(res.message || '保存できませんでした');
            else alert(res.message || '保存できませんでした');
            return;
        }
        await window.loadClockBoard(data.dateYmd);
    } catch (e) {
        if (typeof customAlert === 'function') customAlert(e.message || String(e));
        else alert(e.message || String(e));
    }
};