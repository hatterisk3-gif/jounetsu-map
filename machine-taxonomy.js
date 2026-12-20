/**
 * 機械・車両の統一分類（L1〜L5）
 * L1: 農機(A) / 車両(B) — 登録画面・マスタで分離
 * L2: メインカテゴリ — 農機=圃場/出荷、車両=自動車/作業機
 * L3: 機械名（機種） / 車両名 — type
 * L4: 型式名 — model
 * L5: 番号 — 農機=管理番号 / 車両=ナンバープレート番号
 * 農機の表示名は「機種 + 型式 + ①番号」（マスタB列 name は使わない）
 */
(function (global) {
  'use strict';

  var MACHINE_MAIN_CATS = ['圃場', '出荷'];
  var VEHICLE_MAIN_CATS = ['自動車', '作業機'];
  var DEFAULT_VEHICLE_TYPES = ['軽トラ', '軽バン', '軽四', '普通車', 'トラック'];

  /** 1→① … 50→㊿。それ以外は (n) */
  function formatMachineNumberLabel(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    // 既に丸数字ならそのまま
    if (/^[①-⑳㉑-㉟㊱-㊿]$/.test(s)) return s;
    s = s.replace(/^no\.?\s*/i, '').trim();
    if (!s) return '';
    // 全角数字を半角へ
    s = s.replace(/[０-９]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    });
    var m = s.match(/^(\d+)/);
    if (!m) return s;
    var n = parseInt(m[1], 10);
    if (!isFinite(n) || n < 1) return s;
    if (n <= 20) return String.fromCharCode(0x245F + n); // ①=0x2460
    if (n <= 35) return String.fromCharCode(0x3251 + (n - 21)); // ㉑
    if (n <= 50) return String.fromCharCode(0x32B1 + (n - 36)); // ㊱
    return '(' + n + ')';
  }

  var LEGACY_GROUP_MAP = {
    '農業機械': '圃場',
    '農機インプルメント': '圃場',
    '出荷機械': '出荷',
    '圃場': '圃場',
    '出荷': '出荷'
  };

  var LEGACY_DRIVE_MAP = {
    '移動車両': '自動車',
    '作業車両': '作業機',
    '自動車': '自動車',
    '作業機': '作業機'
  };

  function normalizeMainCategory(kind, raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    if (kind === 'vehicle') return LEGACY_DRIVE_MAP[s] || s;
    return LEGACY_GROUP_MAP[s] || s;
  }

  function getMainCategoryOptions(kind) {
    return (kind === 'vehicle' ? VEHICLE_MAIN_CATS : MACHINE_MAIN_CATS).slice();
  }
  0
  function looksLikeVehicle_(item) {
    if (!item) return false;
    if (item._kind === 'vehicle' || item.isVehicle) return true;
    if (item.plateNumber) return true;
    var drive = String(item.driveType || '').trim();
    if (drive && (LEGACY_DRIVE_MAP[drive] || drive === '自動車' || drive === '作業機')) return true;
    var group = String(item.group || item.mainCategory || '').trim();
    if (group && (LEGACY_DRIVE_MAP[group] || group === '自動車' || group === '作業機' || group === '移動車両' || group === '作業車両')) {
      return true;
    }
    return false;
  }

  function getKindFromItem(item) {
    if (!item) return 'machine';
    if (item.isTool) return 'machine';
    if (looksLikeVehicle_(item)) return 'vehicle';
    return 'machine';
  }

  function getItemMainCategory(item) {
    var kind = getKindFromItem(item);
    if (kind === 'vehicle') {
      return normalizeMainCategory('vehicle', item.mainCategory || item.driveType || item.group);
    }
    return normalizeMainCategory('machine', item.mainCategory || item.group);
  }

  function getItemTypeName(item) {
    if (!item) return '';
    if (getKindFromItem(item) === 'vehicle') {
      return String(item.vehicleType || item.type || '').trim();
    }
    return String(item.type || item.vehicleType || '').trim();
  }

  function getItemNumber(item) {
    if (!item) return '';
    // 車両はナンバー／管理番号を「具体車両」の識別子として使う
    if (getKindFromItem(item) === 'vehicle') {
      return getVehiclePlate(item);
    }
    return String(item.machineNumber || item.serialNo || item.vehicleNumber || '').trim();
  }

  function joinModels_(model, model2) {
    var a = String(model || '').trim();
    var b = String(model2 || '').trim();
    if (a && b && a !== b) return a + ' / ' + b;
    return a || b || '';
  }

  function getItemModel(item) {
    if (!item) return '';
    return joinModels_(item.model || item.modelType, item.model2);
  }

  function getVehiclePlate(item) {
    if (!item) return '';
    return String(item.plateNumber || item.vehicleNumber || item.machineNumber || item.name || '').trim();
  }

  function getKnownMachines_() {
    try {
      if (typeof global.pdlMachines !== 'undefined' && Array.isArray(global.pdlMachines)) {
        return global.pdlMachines;
      }
    } catch (e) { }
    try {
      if (typeof window !== 'undefined' && Array.isArray(window.pdlMachines)) {
        return window.pdlMachines;
      }
    } catch (e) { }
    return [];
  }

  /** 番号の共有単位（メインカテゴリ＋機械カテゴリ＋型式名） */
  function sameModelKey_(group, typeName, model) {
    return [
      String(group || '').trim(),
      String(typeName || '').trim(),
      String(model || '').trim()
    ].join('\t');
  }

  function getItemSameModelKey_(item) {
    if (!item) return '\t\t';
    return sameModelKey_(
      item.group || item.mainCategory || item._mainCategory || '',
      getItemTypeName(item),
      getItemModel(item)
    );
  }

  function countMachinesWithSameModel_(group, typeName, model, list) {
    var key = sameModelKey_(group, typeName, model);
    if (!String(key).replace(/\t/g, '')) return 0;
    var n = 0;
    (list || []).forEach(function (mac) {
      if (!mac || mac.isVehicle || mac.isTool || mac.kind === 'vehicle' || mac.kind === 'tool') return;
      if (getItemSameModelKey_(mac) === key) n++;
    });
    return n;
  }

  /** 同じ型式が1台以下なら番号を表示しない */
  function shouldOmitMachineNumber_(group, typeName, model, list) {
    if (!list || !list.length) return false;
    return countMachinesWithSameModel_(group, typeName, model, list) <= 1;
  }

  /** 農機名 = 機械名（機種）+ 型式名 + ①番号（同じ型式が1台なら番号なし） */
  function buildDisplayName(kind, typeName, number, model, fallbackName, opts) {
    kind = kind === 'vehicle' ? 'vehicle' : 'machine';
    opts = opts || {};
    if (kind === 'vehicle') {
      var vParts = [typeName, number].map(function (x) { return String(x || '').trim(); }).filter(Boolean);
      if (vParts.length) return vParts.join(' ');
      return String(fallbackName || '').trim();
    }
    var typePart = String(typeName || '').trim();
    var modelPart = String(model || '').trim();
    var numPart = String(number || '').trim();
    var groupPart = String(opts.group || '').trim();
    var list = opts.machineList;
    if (list == null) list = getKnownMachines_();
    var omitNumber = !!opts.omitNumber;
    if (!omitNumber && opts.forceShowNumber !== true) {
      omitNumber = shouldOmitMachineNumber_(groupPart, typePart, modelPart, list);
    }
    if (omitNumber) {
      numPart = '';
    } else if (numPart) {
      numPart = formatMachineNumberLabel(numPart);
    } else if (opts.defaultNumberWhenMultiple !== false && list && list.length && countMachinesWithSameModel_(groupPart, typePart, modelPart, list) >= 2) {
      numPart = formatMachineNumberLabel('1');
    }
    var mParts = [typePart, modelPart, numPart].filter(Boolean);
    if (mParts.length) return mParts.join(' ');
    return String(fallbackName || '').trim();
  }

  function sanitizeLegacyName_(s) {
    var n = String(s || '').trim();
    if (!n || n === '(無名)' || n === '（無名）' || n === '名称未設定' || n === '（名称未設定）') return '';
    return n;
  }

  function getDisplayName(item) {
    if (!item) return '';
    if (item.isTool) return sanitizeLegacyName_(item.name) || String(item.name || '').trim();
    var kind = getKindFromItem(item);
    var type = getItemTypeName(item);
    var model = getItemModel(item);
    var number = getItemNumber(item);
    var legacy = sanitizeLegacyName_(item.name);
    if (kind === 'vehicle') {
      var alias = String(item.aliasName || item.nickname || '').trim();
      var plate = getVehiclePlate(item);
      if (alias) {
        if (type && alias.indexOf(type) !== 0) return type + ' ' + alias;
        return alias;
      }
      if (type && plate && plate !== type) return type + ' ' + plate;
      return plate || type || legacy || '';
    }
    var group = String(item.group || item.mainCategory || '').trim();
    var built = buildDisplayName('machine', type, number, model, '', { group: group });
    if (built) return built;
    if (legacy) {
      var needModel = model && legacy.indexOf(model) < 0 ? model : '';
      var needNum = number && legacy.indexOf(String(number)) < 0
        && legacy.indexOf('No.' + number) < 0
        && legacy.indexOf(formatMachineNumberLabel(number)) < 0
        ? number : '';
      return buildDisplayName('machine', legacy, needNum, needModel, legacy, { group: group });
    }
    return '';
  }

  function normalizeItem(item) {
    if (!item) return null;
    var kind = getKindFromItem(item);
    var mainCat = getItemMainCategory(item);
    var typeName = getItemTypeName(item);
    var number = getItemNumber(item);
    var model = getItemModel(item);
    return Object.assign({}, item, {
      _kind: kind,
      _mainCategory: mainCat,
      _typeName: typeName,
      _number: number,
      _model: model,
      _displayName: getDisplayName(item)
    });
  }

  function collectAllEquipment(machines, vehicles) {
    var out = [];
    var seen = {};
    var pushItem = function (item) {
      if (!item) return;
      var key = String(item.id || item.plateNumber || item.name || '').trim();
      if (key && seen[key]) return;
      if (key) seen[key] = true;
      out.push(item);
    };

    (machines || []).forEach(function (m) {
      if (!m) return;
      var asVehicle = looksLikeVehicle_(m);
      var n = normalizeItem(Object.assign({}, m, {
        isVehicle: asVehicle,
        _kind: asVehicle ? 'vehicle' : 'machine'
      }));
      pushItem(n);
    });
    (vehicles || []).forEach(function (v) {
      if (!v) return;
      var rawId = String(v.id || '').trim();
      var id = rawId ? (rawId.indexOf('veh:') === 0 ? rawId : ('veh:' + rawId)) : '';
      var n = normalizeItem(Object.assign({}, v, {
        id: id || v.id,
        isVehicle: true,
        _kind: 'vehicle',
        name: v.plateNumber || v.name || '',
        plateNumber: v.plateNumber || v.vehicleNumber || v.machineNumber || v.name || ''
      }));
      pushItem(n);
    });
    return out;
  }

  function matchesFilters(item, filters) {
    filters = filters || {};
    if (filters.kind && filters.kind !== 'all' && item._kind !== filters.kind) return false;
    if (filters.mainCategory && item._mainCategory !== filters.mainCategory) return false;
    if (filters.typeName && item._typeName !== filters.typeName) return false;
    if (filters.number && item._number !== filters.number) return false;
    return true;
  }

  function filterEquipment(list, filters) {
    return (list || []).filter(function (item) { return matchesFilters(item, filters); });
  }

  function uniqueSorted(arr) {
    var set = {};
    (arr || []).forEach(function (v) {
      v = String(v || '').trim();
      if (v) set[v] = true;
    });
    return Object.keys(set).sort(function (a, b) { return a.localeCompare(b, 'ja'); });
  }

  /** 絞り込み用: 現在の選択に応じた次レベルの候補を返す */
  function getCascadeOptions(allItems, filters) {
    filters = filters || {};
    var kind = filters.kind || 'all';
    var base = (allItems || []).filter(function (item) {
      if (kind !== 'all' && item._kind !== kind) return false;
      return true;
    });

    var mainCategories = uniqueSorted(base.map(function (i) { return i._mainCategory; }).filter(Boolean));
    var afterMain = base.filter(function (i) {
      return !filters.mainCategory || i._mainCategory === filters.mainCategory;
    });
    var typeNames = uniqueSorted(afterMain.map(function (i) { return i._typeName; }).filter(Boolean));
    var afterType = afterMain.filter(function (i) {
      return !filters.typeName || i._typeName === filters.typeName;
    });
    // 車両はナンバーを具体車両の候補として出す
    var numbers = uniqueSorted(afterType.map(function (i) { return i._number; }).filter(Boolean));

    return {
      mainCategories: mainCategories,
      typeNames: typeNames,
      numbers: numbers
    };
  }

  function formatOptionLabel(item) {
    if (!item) return '';
    var icon = item._kind === 'vehicle' ? '🛻' : (item.isTool ? '🔧' : '🚜');
    var main = item._displayName || getDisplayName(item);
    if (!main) {
      if (item.isTool) main = String(item.name || '').trim();
      else if (item._kind === 'vehicle' || item.isVehicle) main = String(item.plateNumber || item.name || '').trim();
      else main = '（名称未設定）';
    }
    if (item._mainCategory) {
      return icon + ' [' + item._mainCategory + '] ' + main;
    }
    return icon + ' ' + main;
  }

  function migrateGroupList(groups) {
    var out = [];
    (groups || []).forEach(function (g) {
      var n = normalizeMainCategory('machine', g);
      if (n && out.indexOf(n) < 0) out.push(n);
    });
    MACHINE_MAIN_CATS.forEach(function (d) {
      if (out.indexOf(d) < 0) out.push(d);
    });
    return out;
  }

  var HITCH_TYPE_GROUPS = [
    {
      id: 'kubota',
      label: 'クボタ（Kubota）系',
      matchRe: /クボタ|kubota/i,
      items: [
        { value: 'Bヒッチ', label: 'Bヒッチ（クボタ主流・中型〜大型ワンタッチ）' },
        { value: '特殊3点リンクBヒッチ', label: '特殊3点リンクBヒッチ（クボタ 特殊3点B）' },
        { value: 'Sヒッチ', label: 'Sヒッチ（小型ワンタッチ・日農工S）' },
        { value: 'Lヒッチ', label: 'Lヒッチ（大型/大馬力・日農工L）' },
        { value: 'クボタ W3P（ワンタッチ）', label: 'クボタ W3P（ワンタッチ）' }
      ]
    },
    {
      id: 'yanmar',
      label: 'ヤンマー（YANMAR）系',
      matchRe: /ヤンマー|yanmar/i,
      items: [
        { value: 'Aヒッチ', label: 'Aヒッチ（ヤンマー主流・A1/A2ワンタッチ）' },
        { value: 'オートヒッチ Aタイプ', label: 'オートヒッチ Aタイプ（ヤンマー等）' },
        { value: 'オートヒッチ Bタイプ', label: 'オートヒッチ Bタイプ' },
        { value: 'ヤンマー 3P（特殊3点）', label: 'ヤンマー 3P（特殊3点）' }
      ]
    },
    {
      id: 'iseki',
      label: 'イセキ（ISEKI）系',
      matchRe: /イセキ|井関|iseki/i,
      items: [
        { value: 'イセキ Wヒッチ', label: 'イセキ Wヒッチ（ワンタッチ）' },
        { value: 'イセキ 3P（特殊3点）', label: 'イセキ 3P（特殊3点）' }
      ]
    },
    {
      id: 'mitsubishi',
      label: '三菱（MITSUBISHI）系',
      matchRe: /三菱|mitsubishi/i,
      items: [
        { value: '三菱 3P（特殊3点）', label: '三菱 3P（特殊3点・ワンタッチ）' }
      ]
    },
    {
      id: 'common',
      label: '全メーカー共通（JIS・海外メーカー含む）',
      matchRe: null,
      items: [
        { value: '3点リンク 0形', label: '3点リンク 0形（共通・小型 〜20馬力目安）' },
        { value: '3点リンク 1形', label: '3点リンク 1形（共通・中型 20〜45馬力目安）' },
        { value: '3点リンク 2形', label: '3点リンク 2形（共通・大型 45馬力〜 / 輸入車）' },
        { value: '特殊3点リンク（ワンタッチ）', label: '特殊3点リンク（ワンタッチ全般）' },
        { value: 'スライドヒッチ', label: 'スライドヒッチ（左右移動タイプ）' },
        { value: '直装', label: '直装（ヒッチなし・直接装着）' }
      ]
    }
  ];

  var DEFAULT_HITCH_TYPES = [];
  var HITCH_LABEL_MAP_ = {};
  var HITCH_GROUP_MAP_ = {};
  HITCH_TYPE_GROUPS.forEach(function (grp) {
    grp.items.forEach(function (it) {
      DEFAULT_HITCH_TYPES.push(it.value);
      HITCH_LABEL_MAP_[it.value] = it.label;
      HITCH_GROUP_MAP_[it.value] = grp.id;
    });
  });

  var MACHINE_MAKERS = [
    { id: 'kubota', name: 'クボタ', group: 'tractor' },
    { id: 'yanmar', name: 'ヤンマー', group: 'tractor' },
    { id: 'iseki', name: 'イセキ', group: 'tractor' },
    { id: 'mitsubishi', name: '三菱', group: 'tractor' },
    { id: 'niplo', name: 'ニプロ（松山）', group: 'implement' },
    { id: 'kobashi', name: 'コバシ', group: 'implement' },
    { id: 'sasaki', name: 'ササキ', group: 'implement' },
    { id: 'takakita', name: 'タカキタ', group: 'implement' },
    { id: 'star', name: 'スター農機', group: 'implement' },
    { id: 'sugano', name: 'スガノ', group: 'implement' },
    { id: 'taisho', name: 'タイショー', group: 'implement' },
    { id: 'johnishi', name: 'ジョーニシ', group: 'implement' },
    { id: 'kyoritsu', name: '共立（やまびこ）', group: 'implement' },
    { id: 'maruyama', name: '丸山製作所', group: 'implement' },
    { id: 'zenoah', name: 'ゼノア', group: 'implement' },
    { id: 'orec', name: 'オーレック', group: 'implement' },
    { id: 'minoru', name: 'みのる産業', group: 'implement' },
    { id: 'agritechno', name: 'アグリテクノサーチ', group: 'implement' },
    { id: 'kawabe', name: 'カワベ', group: 'implement' },
    { id: 'honda', name: 'ホンダ', group: 'implement' },
    { id: 'makita', name: 'マキタ', group: 'implement' },
    { id: 'other', name: 'その他・海外メーカー', group: 'other' }
  ];

  var TRACTOR_MAKERS = [
    { id: 'kubota', name: 'クボタ' },
    { id: 'yanmar', name: 'ヤンマー' },
    { id: 'iseki', name: 'イセキ' },
    { id: 'mitsubishi', name: '三菱' },
    { id: 'other', name: 'その他・海外メーカー' }
  ];

  function getKnownCustomMakers_(extraMakers) {
    var out = [];
    var seen = {};
    var add = function (v) {
      var s = String(v || '').trim();
      if (!s || seen[s]) return;
      seen[s] = true;
      out.push(s);
    };
    if (Array.isArray(extraMakers)) extraMakers.forEach(add);
    try {
      if (typeof global.pdlMachineMakers !== 'undefined' && Array.isArray(global.pdlMachineMakers)) {
        global.pdlMachineMakers.forEach(add);
      }
    } catch (e) { }
    try {
      if (typeof window !== 'undefined' && Array.isArray(window.pdlMachineMakers)) {
        window.pdlMachineMakers.forEach(add);
      }
    } catch (e) { }
    getKnownMachines_().forEach(function (m) {
      if (m && m.maker) add(m.maker);
    });
    return out;
  }

  function getMakerGroupId(makerName) {
    var m = String(makerName || '').trim();
    if (!m) return '';
    if (/クボタ|kubota/i.test(m)) return 'kubota';
    if (/ヤンマー|yanmar/i.test(m)) return 'yanmar';
    if (/イセキ|井関|iseki/i.test(m)) return 'iseki';
    if (/三菱|mitsubishi/i.test(m)) return 'mitsubishi';
    if (/その他|海外|輸入|common/i.test(m)) return 'common';
    return 'other';
  }

  function renderMachineMakerOptionsHtml(selectedMaker, extraMakers) {
    var cur = String(selectedMaker || '').trim();
    var html = '<option value="">メーカーを選択...</option>';
    var found = !cur;
    var presetSeen = {};
    MACHINE_MAKERS.forEach(function (m) { presetSeen[m.name] = true; });

    var tractorGroup = MACHINE_MAKERS.filter(function (m) { return m.group === 'tractor'; });
    var implementGroup = MACHINE_MAKERS.filter(function (m) { return m.group === 'implement'; });
    var otherGroup = MACHINE_MAKERS.filter(function (m) { return m.group === 'other'; });

    var renderGroup = function (label, items) {
      if (!items.length) return;
      html += '<optgroup label="' + escapeHtml_(label) + '">';
      items.forEach(function (m) {
        var sel = cur === m.name ? ' selected' : '';
        if (sel) found = true;
        html += '<option value="' + escapeHtml_(m.name) + '"' + sel + '>' + escapeHtml_(m.name) + '</option>';
      });
      html += '</optgroup>';
    };

    renderGroup('総合農機メーカー', tractorGroup);
    renderGroup('作業機・管理機・その他メーカー', implementGroup);

    var customItems = [];
    getKnownCustomMakers_(extraMakers).forEach(function (name) {
      if (!presetSeen[name]) {
        customItems.push({ name: name });
      }
    });
    if (customItems.length) {
      renderGroup('追加登録メーカー', customItems);
    }

    renderGroup('その他', otherGroup);

    if (!found && cur) {
      html += '<option value="' + escapeHtml_(cur) + '" selected>' + escapeHtml_(cur) + '</option>';
    }
    return html;
  }

  function renderTractorMakerOptionsHtml(selectedMaker, extraMakers) {
    return renderMachineMakerOptionsHtml(selectedMaker, extraMakers);
  }

  function renderHitchTypeOptionsHtml(hitchList, selectedValue, opts) {
    opts = opts || {};
    var cur = String(selectedValue || '').trim();
    var makerFilter = String(opts.maker || opts.makerFilter || '').trim();
    var makerGroupId = getMakerGroupId(makerFilter);
    var emptyLabel = opts.emptyLabel != null ? String(opts.emptyLabel) : 'ヒッチなし / 指定なし';
    var seen = {};
    var allValues = [];
    var addVal = function (v) {
      var s = String(v || '').trim();
      if (!s || seen[s]) return;
      seen[s] = true;
      allValues.push(s);
    };
    (Array.isArray(hitchList) && hitchList.length ? hitchList : DEFAULT_HITCH_TYPES).forEach(addVal);
    if (cur) addVal(cur);

    var buckets = {};
    HITCH_TYPE_GROUPS.forEach(function (g) { buckets[g.id] = []; });
    var otherBucket = [];

    allValues.forEach(function (val) {
      var gid = HITCH_GROUP_MAP_[val];
      if (!gid) {
        for (var i = 0; i < HITCH_TYPE_GROUPS.length; i++) {
          if (HITCH_TYPE_GROUPS[i].matchRe && HITCH_TYPE_GROUPS[i].matchRe.test(val)) {
            gid = HITCH_TYPE_GROUPS[i].id;
            break;
          }
        }
      }
      var label = HITCH_LABEL_MAP_[val] || val;
      var entry = { value: val, label: label };
      if (gid && buckets[gid]) buckets[gid].push(entry);
      else otherBucket.push(entry);
    });

    var allowedGroupIds = null;
    if (makerGroupId) {
      allowedGroupIds = {};
      if (makerGroupId !== 'common' && makerGroupId !== 'other') {
        allowedGroupIds[makerGroupId] = true;
      }
      allowedGroupIds['common'] = true;
    }

    var html = '<option value="">' + escapeHtml_(emptyLabel) + '</option>';
    var renderedCur = !cur;
    HITCH_TYPE_GROUPS.forEach(function (g) {
      if (allowedGroupIds && !allowedGroupIds[g.id]) return;
      var arr = buckets[g.id];
      if (!arr || !arr.length) return;
      html += '<optgroup label="' + escapeHtml_(g.label) + '">';
      arr.forEach(function (it) {
        var sel = cur === it.value ? ' selected' : '';
        if (sel) renderedCur = true;
        html += '<option value="' + escapeHtml_(it.value) + '"' + sel + '>' + escapeHtml_(it.label) + '</option>';
      });
      html += '</optgroup>';
    });
    if (otherBucket.length) {
      html += '<optgroup label="その他・カスタム規格">';
      otherBucket.forEach(function (it) {
        var sel = cur === it.value ? ' selected' : '';
        if (sel) renderedCur = true;
        html += '<option value="' + escapeHtml_(it.value) + '"' + sel + '>' + escapeHtml_(it.label) + '</option>';
      });
      html += '</optgroup>';
    }
    if (!renderedCur && cur) {
      html += '<optgroup label="現在の設定値（他メーカー）"><option value="' + escapeHtml_(cur) + '" selected>' + escapeHtml_(HITCH_LABEL_MAP_[cur] || cur) + '</option></optgroup>';
    }
    return html;
  }

  function syncTractorMakerAndHitchUi(opts) {
    opts = opts || {};
    var typeVal = opts.typeEl ? String(opts.typeEl.value || '').trim() : String(opts.type || '').trim();
    var isTrac = isTractor(typeVal);
    if (opts.makerWrapEl) {
      opts.makerWrapEl.style.display = '';
    }
    var makerVal = opts.makerEl ? String(opts.makerEl.value || '').trim() : '';
    var hitchMakerFilter = isTrac ? makerVal : '';
    if (opts.hitchEl) {
      var curHitch = String(opts.hitchEl.value || '').trim();
      var list = Array.isArray(opts.hitchList) ? opts.hitchList : DEFAULT_HITCH_TYPES;
      opts.hitchEl.innerHTML = renderHitchTypeOptionsHtml(list, curHitch, { maker: hitchMakerFilter });
      if (curHitch && Array.from(opts.hitchEl.options).some(function (o) { return o.value === curHitch; })) {
        opts.hitchEl.value = curHitch;
      }
    }
    return { isTractor: isTrac, maker: makerVal };
  }

  var ROTARY_ATTACHMENT_RE_ = /ロータリ|ハロー|プラウ|マルチャ|畝立|うね立|サブソイラ|ブロード|ライムソワ|マニア|スプレッダ|アタッチメント|作業機|掘取|堀取|培土|中耕|カルチ|フロントローダ|グレーダ|チゼル|スタブル|ブームスプレヤ/i;

  function escapeHtml_(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeJsAttr_(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/"/g, '&quot;');
  }

  function isTractor(itemOrType) {
    if (!itemOrType) return false;
    var t = (typeof itemOrType === 'string')
      ? itemOrType
      : String(itemOrType.type || itemOrType.name || '');
    return /トラクタ/i.test(t);
  }

  function isRotaryOrAttachment(itemOrType) {
    if (!itemOrType || isTractor(itemOrType)) return false;
    var text = '';
    if (typeof itemOrType === 'string') {
      text = itemOrType;
    } else {
      var primary = [itemOrType.type, itemOrType.category, itemOrType.workCategory]
        .map(function (x) { return String(x || '').trim(); })
        .filter(Boolean)
        .join(' ');
      text = primary || String(itemOrType.name || '').trim();
    }
    return ROTARY_ATTACHMENT_RE_.test(text);
  }

  function getLinkRole(itemOrType) {
    if (isTractor(itemOrType)) return 'tractor';
    if (isRotaryOrAttachment(itemOrType)) return 'rotary';
    return 'other';
  }

  function parseLinkedMachineIds(raw) {
    var arr = Array.isArray(raw) ? raw : String(raw == null ? '' : raw).split(/[,、]/);
    var out = [];
    var seen = {};
    arr.forEach(function (v) {
      var id = String(v == null ? '' : v).trim();
      if (!id || seen[id]) return;
      seen[id] = true;
      out.push(id);
    });
    return out;
  }

  function formatLinkedMachineIds(ids) {
    return parseLinkedMachineIds(ids).join(',');
  }

  function normalizeMachineList_(allMachines) {
    var list = [];
    if (Array.isArray(allMachines)) {
      list = allMachines;
    } else if (allMachines && typeof allMachines === 'object') {
      Object.keys(allMachines).forEach(function (k) {
        if (allMachines[k]) list.push(allMachines[k]);
      });
    }
    return list.filter(function (m) {
      return m && !m.isTool && !m.isVehicle && m._kind !== 'vehicle' && m.kind !== 'vehicle' && m.kind !== 'tool';
    });
  }

  function getMachineHitchValue_(m) {
    if (!m) return '';
    return String(m.hitch || m.hitchType || '').trim();
  }

  function getMachineLabelForLink_(m) {
    if (!m) return '';
    return getDisplayName(m) || String(m.name || m.type || m.id || '').trim();
  }

  function getExplicitLinkedIds(machine, allMachines) {
    if (!machine) return [];
    var selfId = String(machine.id || '').trim();
    var out = [];
    var seen = {};
    var addId = function (id) {
      var s = String(id || '').trim();
      if (!s || (selfId && s === selfId) || seen[s]) return;
      seen[s] = true;
      out.push(s);
    };
    parseLinkedMachineIds(machine.targetMachineIds).forEach(addId);
    if (selfId) {
      normalizeMachineList_(allMachines).forEach(function (other) {
        var oid = String(other.id || '').trim();
        if (!oid || oid === selfId) return;
        var otherIds = parseLinkedMachineIds(other.targetMachineIds);
        if (otherIds.indexOf(selfId) >= 0) addId(oid);
      });
    }
    return out;
  }

  function getCompatibleMachines(machine, allMachines) {
    var role = getLinkRole(machine);
    var hitch = getMachineHitchValue_(machine);
    if (!machine) return { role: role, hitch: hitch, direct: [], byHitch: [], all: [] };
    var list = normalizeMachineList_(allMachines);
    var selfId = String(machine.id || '').trim();
    var byId = {};
    list.forEach(function (m) {
      var id = String(m.id || '').trim();
      if (id) byId[id] = m;
    });

    var directIds = getExplicitLinkedIds(machine, list);
    var direct = [];
    var directSeen = {};
    directIds.forEach(function (id) {
      var target = byId[id];
      if (!target || directSeen[id]) return;
      directSeen[id] = true;
      direct.push(target);
    });

    var byHitch = [];
    if (hitch) {
      list.forEach(function (m) {
        var id = String(m.id || '').trim();
        if (!id || (selfId && id === selfId) || directSeen[id]) return;
        if (getMachineHitchValue_(m) !== hitch) return;
        var otherRole = getLinkRole(m);
        if (role === 'tractor' && otherRole === 'tractor') return;
        if (role === 'rotary' && otherRole !== 'tractor') return;
        byHitch.push(m);
      });
      if (role === 'other') {
        byHitch.sort(function (a, b) {
          var ar = getLinkRole(a) === 'tractor' ? 0 : 1;
          var br = getLinkRole(b) === 'tractor' ? 0 : 1;
          if (ar !== br) return ar - br;
          return getMachineLabelForLink_(a).localeCompare(getMachineLabelForLink_(b), 'ja');
        });
      }
    }

    return {
      role: role,
      hitch: hitch,
      direct: direct,
      byHitch: byHitch,
      all: direct.concat(byHitch)
    };
  }

  function getLinkCandidateMachines(role, selfId, allMachines) {
    var sid = String(selfId || '').trim();
    var list = normalizeMachineList_(allMachines).filter(function (m) {
      var id = String(m.id || '').trim();
      return id && (!sid || id !== sid);
    });
    var sortByLabel = function (a, b) {
      return getMachineLabelForLink_(a).localeCompare(getMachineLabelForLink_(b), 'ja');
    };
    var primary = [];
    var secondary = [];
    if (role === 'rotary') {
      list.forEach(function (m) {
        if (getLinkRole(m) === 'tractor') primary.push(m);
        else secondary.push(m);
      });
      primary.sort(sortByLabel);
      secondary.sort(sortByLabel);
    } else if (role === 'tractor') {
      list.forEach(function (m) {
        var r = getLinkRole(m);
        if (r === 'rotary') primary.push(m);
        else if (r !== 'tractor') secondary.push(m);
        else secondary.push(m);
      });
      primary.sort(function (a, b) {
        var aRot = /ロータリ/i.test(String(a.type || a.name || '')) ? 0 : 1;
        var bRot = /ロータリ/i.test(String(b.type || b.name || '')) ? 0 : 1;
        if (aRot !== bRot) return aRot - bRot;
        return sortByLabel(a, b);
      });
      secondary.sort(function (a, b) {
        var at = getLinkRole(a) === 'tractor' ? 1 : 0;
        var bt = getLinkRole(b) === 'tractor' ? 1 : 0;
        if (at !== bt) return at - bt;
        return sortByLabel(a, b);
      });
    } else {
      list.forEach(function (m) {
        var r = getLinkRole(m);
        if (r === 'tractor' || r === 'rotary') primary.push(m);
        else secondary.push(m);
      });
      primary.sort(function (a, b) {
        var ar = getLinkRole(a) === 'tractor' ? 0 : 1;
        var br = getLinkRole(b) === 'tractor' ? 0 : 1;
        if (ar !== br) return ar - br;
        return sortByLabel(a, b);
      });
      secondary.sort(sortByLabel);
    }
    return { primary: primary, secondary: secondary };
  }

  function syncBidirectionalLinksInList(allMachines, sourceId, nextTargetIds, prevTargetIds) {
    var sid = String(sourceId || '').trim();
    if (!sid) return;
    var nextArr = parseLinkedMachineIds(nextTargetIds).filter(function (id) { return id !== sid; });
    var prevArr = parseLinkedMachineIds(prevTargetIds).filter(function (id) { return id !== sid; });
    var nextSet = {};
    nextArr.forEach(function (id) { nextSet[id] = true; });
    var prevSet = {};
    prevArr.forEach(function (id) { prevSet[id] = true; });

    var allItems = [];
    if (Array.isArray(allMachines)) {
      allItems = allMachines;
    } else if (allMachines && typeof allMachines === 'object') {
      Object.keys(allMachines).forEach(function (k) {
        if (allMachines[k]) allItems.push(allMachines[k]);
      });
    }

    allItems.forEach(function (m) {
      if (!m || !m.id) return;
      var mid = String(m.id).trim();
      if (mid === sid) {
        m.targetMachineIds = formatLinkedMachineIds(nextArr);
        return;
      }
      var cur = parseLinkedMachineIds(m.targetMachineIds);
      var changed = false;
      if (nextSet[mid]) {
        if (cur.indexOf(sid) < 0) {
          cur.push(sid);
          changed = true;
        }
      } else if (prevSet[mid] || cur.indexOf(sid) >= 0) {
        var filtered = cur.filter(function (x) { return x !== sid; });
        if (filtered.length !== cur.length) {
          cur = filtered;
          changed = true;
        }
      }
      if (changed) {
        m.targetMachineIds = formatLinkedMachineIds(cur);
      }
    });
  }

  function renderLinkPickerHtml(opts) {
    opts = opts || {};
    var containerId = String(opts.containerId || '');
    var checkboxClass = String(opts.checkboxClass || 'mt-link-check');
    var role = getLinkRole({ type: opts.type || '', name: opts.type || '' });
    var selfMaker = String(opts.maker || '').trim();
    var selfMakerBadgeHtml = selfMaker
      ? ' <span style="display:inline-block; background:#E3F2FD; color:#1565C0; border:1px solid #90CAF9; border-radius:10px; padding:1px 7px; font-size:11px; font-weight:bold; white-space:nowrap;">🏭 ' + escapeHtml_(selfMaker) + '</span>'
      : '';
    var hitch = String(opts.hitch || '').trim();
    var selfId = String(opts.selfId || '').trim();
    var selectedArr = parseLinkedMachineIds(opts.selectedIds);
    var selectedSet = {};
    selectedArr.forEach(function (id) { selectedSet[id] = true; });
    var list = normalizeMachineList_(opts.allMachines);
    var candidates = getLinkCandidateMachines(role, selfId, list);
    var hitchSelectId = String(opts.hitchSelectId || '');
    var onChangeExpr = String(opts.onChangeExpr || '').trim();
    var changeCallbackName = String(opts.onChangeFnName || '').trim();

    var title = role === 'rotary'
      ? '🔗 リンク登録：この規格・作業機に合うトラクター'
      : (role === 'tractor'
        ? '🔗 リンク登録：このトラクターに合うロータリー・作業機'
        : '🔗 リンク登録：適合するトラクター・作業機');
    var targetLabel = role === 'rotary' ? 'トラクター' : (role === 'tractor' ? 'ロータリー・作業機' : '機械');

    var allCandidates = candidates.primary.concat(candidates.secondary);
    var hitchMatches = [];
    if (hitch) {
      hitchMatches = allCandidates.filter(function (m) {
        if (getMachineHitchValue_(m) !== hitch) return false;
        if (role === 'tractor' && getLinkRole(m) === 'tractor') return false;
        if (role === 'rotary' && getLinkRole(m) !== 'tractor') return false;
        return true;
      });
    }

    var bannerHtml = '';
    if (hitch) {
      if (hitchMatches.length) {
        var namesText = hitchMatches.map(function (m) {
          var lbl = getMachineLabelForLink_(m);
          var mm = String((m && m.maker) || '').trim();
          return mm ? (lbl + '（' + mm + '）') : lbl;
        }).join('、');
        var uncheckedMatch = hitchMatches.some(function (m) { return !selectedSet[String(m.id)]; });
        bannerHtml = '<div style="background:#E8F5E9; border:1px solid #A5D6A7; border-radius:6px; padding:7px 9px; margin-bottom:8px; font-size:12px; color:#1B5E20;">'
          + '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">'
          + '<span>✨ 規格「<b>' + escapeHtml_(hitch) + '</b>」に合う' + escapeHtml_(targetLabel) + ': <b>' + escapeHtml_(namesText) + '</b></span>'
          + (uncheckedMatch
            ? '<button type="button" onclick="MachineTaxonomy.checkMatchingHitchInPicker(\'' + escapeJsAttr_(containerId) + '\',\'' + escapeJsAttr_(checkboxClass) + '\',\'' + escapeJsAttr_(hitch) + '\',\'' + escapeJsAttr_(changeCallbackName) + '\')" style="background:#2E7D32; color:#fff; border:none; border-radius:14px; padding:4px 10px; font-size:11px; font-weight:bold; cursor:pointer; white-space:nowrap;">一致をすべてチェック</button>'
            : '<span style="font-size:11px; color:#2E7D32; font-weight:bold;">✓ すべて選択中</span>')
          + '</div></div>';
      } else {
        bannerHtml = '<div style="background:#FFF8E1; border:1px solid #FFE082; border-radius:6px; padding:6px 9px; margin-bottom:8px; font-size:11px; color:#8D6E63;">'
          + '規格「<b>' + escapeHtml_(hitch) + '</b>」に合う' + escapeHtml_(targetLabel) + 'はまだありません。下の候補から直接リンクできます。'
          + '</div>';
      }
    } else if (hitchSelectId && selectedArr.length) {
      var suggestedHitch = '';
      for (var i = 0; i < allCandidates.length; i++) {
        var cm = allCandidates[i];
        if (selectedSet[String(cm.id)] && getMachineHitchValue_(cm)) {
          suggestedHitch = getMachineHitchValue_(cm);
          break;
        }
      }
      if (suggestedHitch) {
        bannerHtml = '<div style="background:#EDE7F6; border:1px solid #B39DDB; border-radius:6px; padding:6px 9px; margin-bottom:8px; font-size:11px; color:#4527A0; display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">'
          + '<span>💡 選択した機械の規格「<b>' + escapeHtml_(suggestedHitch) + '</b>」をヒッチ規格欄に反映できます</span>'
          + '<button type="button" onclick="MachineTaxonomy.applyHitchFromPicker(\'' + escapeJsAttr_(hitchSelectId) + '\',\'' + escapeJsAttr_(suggestedHitch) + '\')" style="background:#5E35B1; color:#fff; border:none; border-radius:14px; padding:4px 10px; font-size:11px; font-weight:bold; cursor:pointer;">規格をセット</button>'
          + '</div>';
      }
    }

    var renderChip = function (m) {
      var mid = String(m.id || '');
      var checked = !!selectedSet[mid];
      var mRole = getLinkRole(m);
      var icon = mRole === 'tractor' ? '🚜' : '⚙️';
      var label = getMachineLabelForLink_(m);
      var mMaker = String(m.maker || '').trim();
      var mh = getMachineHitchValue_(m);
      var isHitchMatch = !!(hitch && mh && mh === hitch);
      var loc = String(m.location || m.signName || '').trim();
      var bg = checked ? '#EDE7F6' : (isHitchMatch ? '#F1F8E9' : '#fff');
      var bd = checked ? '#7E57C2' : (isHitchMatch ? '#81C784' : '#D1C4E9');
      var changeAttr = onChangeExpr ? ' onchange="' + escapeHtml_(onChangeExpr) + '"' : '';
      return '<label style="display:inline-flex; align-items:center; flex-wrap:wrap; gap:5px; padding:5px 10px; border-radius:16px; border:1px solid ' + bd + '; background:' + bg + '; font-size:12px; cursor:pointer; font-weight:' + (checked ? 'bold' : 'normal') + '; line-height:1.3;">'
        + '<input type="checkbox" class="' + escapeHtml_(checkboxClass) + '" value="' + escapeHtml_(mid) + '" data-hitch="' + escapeHtml_(mh) + '" data-role="' + escapeHtml_(mRole) + '"' + (checked ? ' checked' : '') + changeAttr + '>'
        + '<span>' + icon + ' ' + escapeHtml_(label) + '</span>'
        + (mMaker ? '<span style="font-size:10px; color:#1565C0; background:#E3F2FD; border:1px solid #BBDEFB; padding:1px 6px; border-radius:8px; font-weight:bold; white-space:nowrap;">🏭 ' + escapeHtml_(mMaker) + '</span>' : '')
        + (mh ? '<span style="font-size:10px; color:#5E35B1; background:#F3E5F5; padding:1px 5px; border-radius:8px; white-space:nowrap;">🔗' + escapeHtml_(mh) + '</span>' : '')
        + (isHitchMatch ? '<span style="font-size:10px; color:#2E7D32; font-weight:bold; white-space:nowrap;">✓規格一致</span>' : '')
        + (loc ? '<span style="font-size:10px; color:#888;">(' + escapeHtml_(loc) + ')</span>' : '')
        + '</label>';
    };

    var bodyHtml = '';
    if (!candidates.primary.length && !candidates.secondary.length) {
      bodyHtml = '<div style="font-size:11px; color:#777;">リンクできる他の農機がまだ登録されていません。先に相手側を登録するか、ヒッチ規格を設定してください。</div>';
    } else {
      bodyHtml += bannerHtml;
      if (candidates.primary.length) {
        bodyHtml += '<div style="display:flex; flex-wrap:wrap; gap:6px;">' + candidates.primary.map(renderChip).join('') + '</div>';
      } else {
        bodyHtml += '<div style="font-size:11px; color:#777; margin-bottom:4px;">' + escapeHtml_(targetLabel) + 'の候補がまだありません。</div>';
      }
      if (candidates.secondary.length) {
        var hasCheckedSec = candidates.secondary.some(function (m) { return !!selectedSet[String(m.id)]; });
        bodyHtml += '<details' + (hasCheckedSec || !candidates.primary.length ? ' open' : '') + ' style="margin-top:8px;">'
          + '<summary style="font-size:11px; color:#5E35B1; cursor:pointer; font-weight:bold;">その他の農機も表示（' + candidates.secondary.length + '台）</summary>'
          + '<div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px;">' + candidates.secondary.map(renderChip).join('') + '</div>'
          + '</details>';
      }
    }

    var shouldExpand = (role === 'tractor' || role === 'rotary' || !!hitch || selectedArr.length > 0);
    if (shouldExpand) {
      return '<div style="background:#F3E5F5; border:1px solid #D1C4E9; border-radius:8px; padding:10px;">'
        + '<div style="font-size:12px; font-weight:bold; color:#4527A0; margin-bottom:6px; display:flex; align-items:center; flex-wrap:wrap; gap:6px;"><span>' + escapeHtml_(title) + '</span>' + selfMakerBadgeHtml + '</div>'
        + '<div style="font-size:11px; color:#666; margin-bottom:8px;">相手側にも自動で双方向リンクされます（ヒッチ規格が同じ相手も自動候補になります）</div>'
        + bodyHtml
        + '</div>';
    }
    return '<details style="background:#FAFAFA; border:1px solid #E0E0E0; border-radius:8px; padding:8px 10px;">'
      + '<summary style="font-size:12px; font-weight:bold; color:#5E35B1; cursor:pointer;">🔗 適合トラクター・ロータリーをリンク登録（任意）' + selfMakerBadgeHtml + '</summary>'
      + '<div style="margin-top:8px;">' + bodyHtml + '</div>'
      + '</details>';
  }

  function collectLinkPickerIds(containerOrId, checkboxClass) {
    var root = (typeof containerOrId === 'string')
      ? (typeof document !== 'undefined' ? document.getElementById(containerOrId) : null)
      : containerOrId;
    if (!root) return '';
    var cls = String(checkboxClass || 'mt-link-check');
    var nodes = root.querySelectorAll('.' + cls + ':checked');
    var ids = [];
    for (var i = 0; i < nodes.length; i++) {
      ids.push(nodes[i].value);
    }
    return formatLinkedMachineIds(ids);
  }

  function checkMatchingHitchInPicker(containerId, checkboxClass, hitchValue, onChangeFnName) {
    if (typeof document === 'undefined') return;
    var root = document.getElementById(containerId);
    if (!root) return;
    var want = String(hitchValue || '').trim();
    if (!want) return;
    var cls = String(checkboxClass || 'mt-link-check');
    var nodes = root.querySelectorAll('.' + cls);
    for (var i = 0; i < nodes.length; i++) {
      var cb = nodes[i];
      if (String(cb.getAttribute('data-hitch') || '').trim() === want) {
        cb.checked = true;
      }
    }
    if (onChangeFnName && typeof global[onChangeFnName] === 'function') {
      global[onChangeFnName]();
    }
  }

  function applyHitchFromPicker(hitchSelectId, hitchValue) {
    if (typeof document === 'undefined') return;
    var sel = document.getElementById(hitchSelectId);
    var val = String(hitchValue || '').trim();
    if (!sel || !val) return;
    var found = false;
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === val) { found = true; break; }
    }
    if (!found && typeof document.createElement === 'function') {
      var opt = document.createElement('option');
      opt.value = val;
      opt.textContent = val;
      sel.appendChild(opt);
    }
    sel.value = val;
    if (typeof Event === 'function') {
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (typeof sel.onchange === 'function') {
      sel.onchange();
    }
  }

  function buildCompatibilityBadgeHtml(machine, allMachines, opts) {
    if (!machine || machine.isVehicle || machine.isTool || machine._kind === 'vehicle') return '';
    opts = opts || {};
    var maker = String(machine.maker || '').trim();
    var compat = getCompatibleMachines(machine, allMachines);
    if (!maker && !compat.hitch && !compat.all.length) return '';
    var parts = [];
    if (maker) {
      parts.push('<span style="display:inline-block; background:#E3F2FD; color:#1565C0; border:1px solid #BBDEFB; border-radius:6px; padding:1px 6px; font-size:10px; font-weight:bold;">🏭 ' + escapeHtml_(maker) + '</span>');
    }
    if (compat.hitch) {
      parts.push('<span style="display:inline-block; background:#F3E5F5; color:#4527A0; border:1px solid #D1C4E9; border-radius:6px; padding:1px 6px; font-size:10px; font-weight:bold;">🔗 規格: ' + escapeHtml_(compat.hitch) + '</span>');
    }
    var directIds = {};
    compat.direct.forEach(function (m) { directIds[String(m.id)] = true; });
    if (compat.all.length) {
      var labelPrefix = compat.role === 'rotary'
        ? '🚜 適合トラクター: '
        : (compat.role === 'tractor' ? '⚙️ 適合ロータリー・作業機: ' : '🔗 適合機械: ');
      var names = compat.all.map(function (m) {
        var n = getMachineLabelForLink_(m);
        return directIds[String(m.id)] ? n : (n + '(規格一致)');
      });
      parts.push('<span style="display:inline-block; background:#E8F5E9; color:#2E7D32; border:1px solid #A5D6A7; border-radius:6px; padding:1px 6px; font-size:10px; font-weight:bold;">' + escapeHtml_(labelPrefix + names.join('・')) + '</span>');
    } else if (compat.hitch) {
      var hint = compat.role === 'rotary' ? 'この規格に一致するトラクター未登録' : (compat.role === 'tractor' ? 'この規格の作業機未登録' : '');
      if (hint && !opts.compact) {
        parts.push('<span style="font-size:10px; color:#888;">(' + escapeHtml_(hint) + ')</span>');
      }
    }
    return '<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:3px;">' + parts.join('') + '</div>';
  }

  global.MachineTaxonomy = {
    MACHINE_MAIN_CATS: MACHINE_MAIN_CATS,
    VEHICLE_MAIN_CATS: VEHICLE_MAIN_CATS,
    DEFAULT_VEHICLE_TYPES: DEFAULT_VEHICLE_TYPES,
    HITCH_TYPE_GROUPS: HITCH_TYPE_GROUPS,
    MACHINE_MAKERS: MACHINE_MAKERS,
    TRACTOR_MAKERS: TRACTOR_MAKERS,
    DEFAULT_HITCH_TYPES: DEFAULT_HITCH_TYPES,
    getMakerGroupId: getMakerGroupId,
    renderMachineMakerOptionsHtml: renderMachineMakerOptionsHtml,
    renderTractorMakerOptionsHtml: renderTractorMakerOptionsHtml,
    renderHitchTypeOptionsHtml: renderHitchTypeOptionsHtml,
    syncTractorMakerAndHitchUi: syncTractorMakerAndHitchUi,
    syncMakerAndHitchUi: syncTractorMakerAndHitchUi,
    normalizeMainCategory: normalizeMainCategory,
    getMainCategoryOptions: getMainCategoryOptions,
    getKindFromItem: getKindFromItem,
    getItemMainCategory: getItemMainCategory,
    getItemTypeName: getItemTypeName,
    getItemNumber: getItemNumber,
    getItemModel: getItemModel,
    getVehiclePlate: getVehiclePlate,
    buildDisplayName: buildDisplayName,
    formatMachineNumberLabel: formatMachineNumberLabel,
    getDisplayName: getDisplayName,
    sameModelKey_: sameModelKey_,
    countMachinesWithSameModel_: countMachinesWithSameModel_,
    shouldOmitMachineNumber_: shouldOmitMachineNumber_,
    normalizeItem: normalizeItem,
    collectAllEquipment: collectAllEquipment,
    filterEquipment: filterEquipment,
    getCascadeOptions: getCascadeOptions,
    formatOptionLabel: formatOptionLabel,
    migrateGroupList: migrateGroupList,
    isTractor: isTractor,
    isRotaryOrAttachment: isRotaryOrAttachment,
    getLinkRole: getLinkRole,
    parseLinkedMachineIds: parseLinkedMachineIds,
    formatLinkedMachineIds: formatLinkedMachineIds,
    getExplicitLinkedIds: getExplicitLinkedIds,
    getCompatibleMachines: getCompatibleMachines,
    getLinkCandidateMachines: getLinkCandidateMachines,
    syncBidirectionalLinksInList: syncBidirectionalLinksInList,
    renderLinkPickerHtml: renderLinkPickerHtml,
    collectLinkPickerIds: collectLinkPickerIds,
    checkMatchingHitchInPicker: checkMatchingHitchInPicker,
    applyHitchFromPicker: applyHitchFromPicker,
    buildCompatibilityBadgeHtml: buildCompatibilityBadgeHtml
  };
})(typeof window !== 'undefined' ? window : this);
