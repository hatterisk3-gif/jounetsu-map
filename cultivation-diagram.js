/**
 * 情熱MAP 栽培指標図エディタ＆ビューア (cultivation-diagram.js)
 * - 予定画面 (schedule.html) の下部メニューから起動
 * - きゅうり等の整枝・摘心・仕立て指標図をルールベースで編集しSVGリアルタイム生成
 * - 保存先: supabase-bridge.js (cultivationDiagram_list / save / delete -> org_settings)
 * - 出力: A4印刷 / PNG保存 / 写真・マニュアル (saveManualData) への登録
 */
(function (global) {
  'use strict';

  var DEFAULT_CROPS = [
    'きゅうり', 'トマト', 'ミニトマト', 'ナス', 'ピーマン',
    'スイカ', 'メロン', 'かぼちゃ', 'ゴーヤ', 'ズッキーニ'
  ];

  var VINE_COLOR_PRESETS = [
    { color: '#6A994E', label: '標準グリーン' },
    { color: '#2E7D32', label: '濃緑' },
    { color: '#558B2F', label: '若草' },
    { color: '#00796B', label: '深緑ティール' }
  ];

  var PINCH_COLOR_PRESETS = [
    { color: '#D32F2F', label: '赤' },
    { color: '#E65100', label: 'オレンジ' },
    { color: '#C2185B', label: 'マゼンタ' },
    { color: '#37474F', label: '濃グレー' }
  ];

  var FRUIT_OPTIONS = [
    { key: 'remove', label: '実を取り除く' },
    { key: 'harvest', label: '収穫サイズまで育てて出荷する' },
    { key: 'none', label: '指定なし（表記しない）' }
  ];

  var LATERAL_OPTIONS = [
    { key: 'remove', label: '脇芽を取り除く' },
    { key: 'stop1', label: '脇芽は1節で止める' },
    { key: 'stop2', label: '脇芽は2節で止める' },
    { key: 'extend', label: '脇芽（子づる）を伸ばす' },
    { key: 'none', label: '指定なし（親づるのみ）' }
  ];

  var DISPLAY_MODE_OPTIONS = [
    { key: 'auto', label: '自動（下位は節横・分岐以降は右まとめ）' },
    { key: 'inline', label: '節の横に個別表示' },
    { key: 'right_group', label: '右欄にまとめて表示' }
  ];

  var TEMPLATES = {
    cucumber_pinch_15: {
      key: 'cucumber_pinch_15',
      label: '🥒 きゅうり基本指標図（15節摘心・子づる4本）',
      desc: '1〜6節整理 / 7〜10節子づる伸ばし / 11〜14節1節止め / 15節摘心',
      data: {
        title: 'きゅうり栽培指標図（15節摘心・子づる4本）',
        crop: 'きゅうり',
        variety: '',
        subtitle: '親づる15節摘心・7〜10節子づる伸ばし型',
        totalNodes: 15,
        startSide: 'left',
        showGroundLine: true,
        groundLabel: '',
        showTopWire: true,
        topWireLabel: '',
        vineColor: '#6A994E',
        pinchColor: '#D32F2F',
        showDetailIcons: false,
        showLeaderLines: false,
        rules: [
          {
            id: 'r1', fromNode: 1, toNode: 3,
            fruitAction: 'remove', lateralAction: 'remove',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'auto', customText: ''
          },
          {
            id: 'r2', fromNode: 4, toNode: 6,
            fruitAction: 'remove', lateralAction: 'stop1',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'auto', customText: ''
          },
          {
            id: 'r3', fromNode: 7, toNode: 10,
            fruitAction: 'harvest', lateralAction: 'extend',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'auto', customText: ''
          },
          {
            id: 'r4', fromNode: 11, toNode: 14,
            fruitAction: 'harvest', lateralAction: 'stop1',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'auto', customText: ''
          },
          {
            id: 'r5', fromNode: 15, toNode: 15,
            fruitAction: 'harvest', lateralAction: 'none',
            pinchMain: true, pinchLabel: '摘心する',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'auto', customText: ''
          }
        ],
        nodeOverrides: {},
        footerMemo: ''
      }
    },
    cucumber_lowering: {
      key: 'cucumber_lowering',
      label: '🥒 きゅうり（つる下ろし・1本仕立て / 16節）',
      desc: '主枝を伸ばし続けるつる下ろし型の基本形',
      data: {
        title: 'きゅうり栽培指標図（つる下ろし・1本仕立て）',
        crop: 'きゅうり',
        variety: '',
        subtitle: '主枝1本仕立て・下葉かき＆側枝1節摘心',
        totalNodes: 16,
        startSide: 'left',
        showGroundLine: true,
        groundLabel: '',
        showTopWire: true,
        topWireLabel: '誘引ワイヤー',
        vineColor: '#6A994E',
        pinchColor: '#D32F2F',
        showDetailIcons: false,
        showLeaderLines: false,
        rules: [
          {
            id: 'r1', fromNode: 1, toNode: 5,
            fruitAction: 'remove', lateralAction: 'remove',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'inline', customText: ''
          },
          {
            id: 'r2', fromNode: 6, toNode: 16,
            fruitAction: 'harvest', lateralAction: 'stop1',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'right_group', customText: ''
          }
        ],
        nodeOverrides: {},
        footerMemo: '主枝がワイヤーに近づいたら順次つる下ろしを行い、下葉は黄化前に整理する。'
      }
    },
    tomato_single: {
      key: 'tomato_single',
      label: '🍅 トマト（1本仕立て・12節摘心）',
      desc: '脇芽はすべて除去し、上位段で主枝摘心する基本形',
      data: {
        title: 'トマト栽培指標図（1本仕立て・12節摘心）',
        crop: 'トマト',
        variety: '',
        subtitle: '主枝1本仕立て・脇芽すべて除去',
        totalNodes: 12,
        startSide: 'left',
        showGroundLine: true,
        groundLabel: '',
        showTopWire: true,
        topWireLabel: '誘引線',
        vineColor: '#2E7D32',
        pinchColor: '#D32F2F',
        showDetailIcons: false,
        showLeaderLines: false,
        rules: [
          {
            id: 'r1', fromNode: 1, toNode: 3,
            fruitAction: 'none', lateralAction: 'remove',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'inline', customText: '花房下も含め脇芽をすべて取り除く'
          },
          {
            id: 'r2', fromNode: 4, toNode: 11,
            fruitAction: 'harvest', lateralAction: 'remove',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'right_group', customText: '脇芽を取り除く・着色確認後に収穫出荷する'
          },
          {
            id: 'r3', fromNode: 12, toNode: 12,
            fruitAction: 'harvest', lateralAction: 'none',
            pinchMain: true, pinchLabel: '摘心する',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'right_group', customText: '最終花房の上2葉を残して摘心する'
          }
        ],
        nodeOverrides: {},
        footerMemo: ''
      }
    },
    eggplant_3stem: {
      key: 'eggplant_3stem',
      label: '🍆 ナス（3本仕立て / 10節）',
      desc: '主枝1本＋5〜6節の強い側枝2本を伸ばす3本仕立て',
      data: {
        title: 'ナス栽培指標図（3本仕立て）',
        crop: 'ナス',
        variety: '',
        subtitle: '主枝＋第一花下の側枝2本仕立て',
        totalNodes: 10,
        startSide: 'left',
        showGroundLine: true,
        groundLabel: '',
        showTopWire: true,
        topWireLabel: '誘引ひも',
        vineColor: '#558B2F',
        pinchColor: '#D32F2F',
        showDetailIcons: false,
        showLeaderLines: false,
        rules: [
          {
            id: 'r1', fromNode: 1, toNode: 4,
            fruitAction: 'remove', lateralAction: 'remove',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'auto', customText: ''
          },
          {
            id: 'r2', fromNode: 5, toNode: 6,
            fruitAction: 'harvest', lateralAction: 'extend',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'auto', customText: '側枝を伸ばして3本仕立てにする・実は収穫サイズまで育てて出荷する'
          },
          {
            id: 'r3', fromNode: 7, toNode: 10,
            fruitAction: 'harvest', lateralAction: 'stop1',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'auto', customText: '側枝は1果1葉で切り戻し・実は収穫サイズまで育てて出荷する'
          }
        ],
        nodeOverrides: {},
        footerMemo: ''
      }
    },
    blank: {
      key: 'blank',
      label: '📄 白紙から作成（10節）',
      desc: 'シンプルな初期ルールから自由に作成',
      data: {
        title: '新しい栽培指標図',
        crop: '',
        variety: '',
        subtitle: '',
        totalNodes: 10,
        startSide: 'left',
        showGroundLine: true,
        groundLabel: '',
        showTopWire: true,
        topWireLabel: '',
        vineColor: '#6A994E',
        pinchColor: '#D32F2F',
        showDetailIcons: false,
        showLeaderLines: false,
        rules: [
          {
            id: 'r1', fromNode: 1, toNode: 10,
            fruitAction: 'harvest', lateralAction: 'stop1',
            pinchMain: false, pinchLabel: '',
            subVineStop: 'wire', subVineNodes: 6, subVinePinchMark: true,
            displayMode: 'auto', customText: ''
          }
        ],
        nodeOverrides: {},
        footerMemo: ''
      }
    }
  };

  var state = {
    open: false,
    view: 'list', // 'list' | 'editor'
    mobileTab: 'preview', // 'preview' | 'form'
    items: [],
    loading: false,
    saving: false,
    error: '',
    searchQuery: '',
    cropFilter: '__all__',
    draft: null,
    dirty: false,
    zoom: 1,
    selectedNode: null,
    printOrientation: 'landscape'
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function clone(o) {
    return JSON.parse(JSON.stringify(o == null ? null : o));
  }

  function currentUserName_() {
    try {
      if (typeof currentUser !== 'undefined' && currentUser) return String(currentUser);
    } catch (e) {}
    try {
      return localStorage.getItem('passionMapUserName') || localStorage.getItem('pMapAdminName') || '';
    } catch (e2) {
      return '';
    }
  }

  function callApi_(action, params) {
    if (typeof global.callGAS === 'function') {
      return global.callGAS(action, params || {});
    }
    return Promise.reject(new Error('通信機能が初期化されていません。ページを再読み込みしてください'));
  }

  function toast(msg, isError) {
    var container = document.getElementById('cdToastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'cdToastContainer';
      container.className = 'cd-toast-container';
      document.body.appendChild(container);
    }
    var el = document.createElement('div');
    el.className = 'cd-toast' + (isError ? ' is-error' : '');
    el.textContent = String(msg || '');
    container.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, isError ? 4200 : 2800);
  }

  function lockBody_(lock) {
    try {
      document.documentElement.classList.toggle('cd-lock', !!lock);
    } catch (e) {}
  }

  function readCropCandidates_() {
    var list = DEFAULT_CROPS.slice();
    try {
      var raw = localStorage.getItem('passionMapInitData');
      if (raw) {
        var parsed = JSON.parse(raw);
        var pdl = (parsed && parsed.pdl) ? parsed.pdl : (parsed || {});
        if (Array.isArray(pdl.crops)) {
          pdl.crops.forEach(function (c) {
            var n = typeof c === 'string' ? c : (c && c.name);
            if (n && n !== 'すべて') list.push(String(n).trim());
          });
        }
      }
    } catch (e) {}
    try {
      if (typeof cropMaster !== 'undefined' && Array.isArray(cropMaster)) {
        cropMaster.forEach(function (c) {
          var n = typeof c === 'string' ? c : (c && c.name);
          if (n && n !== 'すべて') list.push(String(n).trim());
        });
      }
    } catch (e2) {}
    (state.items || []).forEach(function (it) {
      if (it && it.crop) list.push(String(it.crop).trim());
    });
    return Array.from(new Set(list.filter(Boolean)));
  }

  // ------------------------------------------------------------------------
  // データ正規化 & ルール解決
  // ------------------------------------------------------------------------
  function normalizeRule_(r, idx) {
    r = (r && typeof r === 'object') ? r : {};
    var fromN = parseInt(r.fromNode, 10);
    if (!isFinite(fromN) || fromN < 1) fromN = 1;
    if (fromN > 30) fromN = 30;
    var toN = parseInt(r.toNode, 10);
    if (!isFinite(toN) || toN < 1) toN = fromN;
    if (toN > 30) toN = 30;
    if (toN < fromN) {
      var tmp = fromN;
      fromN = toN;
      toN = tmp;
    }
    var fruit = String(r.fruitAction || 'harvest').trim();
    if (fruit !== 'remove' && fruit !== 'harvest' && fruit !== 'none') fruit = 'harvest';
    var lateral = String(r.lateralAction || 'none').trim();
    if (lateral !== 'remove' && lateral !== 'stop1' && lateral !== 'stop2' && lateral !== 'extend' && lateral !== 'none') {
      lateral = 'none';
    }
    var subStop = (String(r.subVineStop || 'wire').trim() === 'nodes') ? 'nodes' : 'wire';
    var subNodes = parseInt(r.subVineNodes, 10);
    if (!isFinite(subNodes) || subNodes < 1) subNodes = 6;
    if (subNodes > 20) subNodes = 20;
    var dm = String(r.displayMode || 'auto').trim();
    if (dm !== 'inline' && dm !== 'right_group') dm = 'auto';
    return {
      id: String(r.id || ('r' + (idx + 1) + '_' + Math.random().toString(36).slice(2, 5))),
      fromNode: fromN,
      toNode: toN,
      fruitAction: fruit,
      lateralAction: lateral,
      pinchMain: Boolean(r.pinchMain),
      pinchLabel: String(r.pinchLabel || '').trim(),
      subVineStop: subStop,
      subVineNodes: subNodes,
      subVinePinchMark: r.subVinePinchMark !== false,
      displayMode: dm,
      customText: String(r.customText || '').trim()
    };
  }

  function normalizeDiagram_(src) {
    src = (src && typeof src === 'object') ? src : {};
    var tn = parseInt(src.totalNodes, 10);
    if (!isFinite(tn)) tn = 15;
    tn = Math.max(4, Math.min(30, tn));
    var rules = Array.isArray(src.rules) ? src.rules.map(normalizeRule_) : [];
    var ov = (src.nodeOverrides && typeof src.nodeOverrides === 'object' && !Array.isArray(src.nodeOverrides))
      ? clone(src.nodeOverrides)
      : {};
    return {
      id: String(src.id || '').trim(),
      settingKey: String(src.settingKey || '').trim(),
      title: String(src.title || '').trim(),
      crop: String(src.crop || '').trim(),
      variety: String(src.variety || '').trim(),
      subtitle: String(src.subtitle || '').trim(),
      totalNodes: tn,
      startSide: String(src.startSide || '').trim() === 'right' ? 'right' : 'left',
      showGroundLine: src.showGroundLine !== false,
      groundLabel: String(src.groundLabel || '').trim(),
      showTopWire: src.showTopWire !== false,
      topWireLabel: String(src.topWireLabel || '').trim(),
      vineColor: String(src.vineColor || '').trim() || '#6A994E',
      pinchColor: String(src.pinchColor || '').trim() || '#D32F2F',
      showDetailIcons: src.showDetailIcons === true,
      showLeaderLines: src.showLeaderLines === true,
      rules: rules,
      nodeOverrides: ov,
      footerMemo: String(src.footerMemo || '').trim(),
      createdAt: String(src.createdAt || '').trim(),
      updatedAt: String(src.updatedAt || '').trim(),
      updatedBy: String(src.updatedBy || '').trim()
    };
  }

  function createDiagramFromTemplate_(tplKey) {
    var tpl = TEMPLATES[tplKey] || TEMPLATES.cucumber_pinch_15;
    var d = normalizeDiagram_(clone(tpl.data));
    d.id = '';
    d.settingKey = '';
    d.createdAt = '';
    d.updatedAt = '';
    return d;
  }

  function buildRuleText_(rule) {
    if (!rule) return '';
    var custom = String(rule.customText || '').trim();
    if (custom) return custom;

    var fruit = rule.fruitAction || 'none';
    var lateral = rule.lateralAction || 'none';
    var pinch = Boolean(rule.pinchMain);

    if (pinch && fruit === 'harvest' && lateral === 'none') {
      return '摘心する・実は収穫サイズまで育てて出荷する';
    }
    if (!pinch && fruit === 'remove' && lateral === 'remove') {
      return '実も脇芽も取り除く';
    }
    if (!pinch && fruit === 'remove' && lateral === 'stop1') {
      return '実を取り除く・脇芽は1節で止める';
    }
    if (!pinch && fruit === 'remove' && lateral === 'stop2') {
      return '実を取り除く・脇芽は2節で止める';
    }
    if (!pinch && fruit === 'harvest' && lateral === 'extend') {
      return '脇芽を伸ばす・実は収穫サイズまで育てて出荷する';
    }
    if (!pinch && fruit === 'harvest' && lateral === 'stop1') {
      return '脇芽は1節止め・実は収穫サイズまで育てて出荷する';
    }
    if (!pinch && fruit === 'harvest' && lateral === 'stop2') {
      return '脇芽は2節止め・実は収穫サイズまで育てて出荷する';
    }

    var parts = [];
    if (pinch) {
      parts.push(String(rule.pinchLabel || '').trim() || '摘心する');
    }
    if (lateral === 'extend') {
      parts.push('脇芽を伸ばす');
    } else if (lateral === 'stop1') {
      parts.push('脇芽は1節で止める');
    } else if (lateral === 'stop2') {
      parts.push('脇芽は2節で止める');
    } else if (lateral === 'remove') {
      parts.push('脇芽を取り除く');
    }

    if (fruit === 'remove') {
      parts.push('実を取り除く');
    } else if (fruit === 'harvest') {
      parts.push('実は収穫サイズまで育てて出荷する');
    }

    return parts.join('・');
  }

  function resolveNodes_(diagram) {
    var d = normalizeDiagram_(diagram);
    var nodes = [];
    for (var n = 1; n <= d.totalNodes; n++) {
      var side = (d.startSide === 'left')
        ? (n % 2 === 1 ? 'left' : 'right')
        : (n % 2 === 1 ? 'right' : 'left');

      var resolved = {
        node: n,
        side: side,
        fruitAction: 'none',
        lateralAction: 'none',
        pinchMain: false,
        pinchLabel: '',
        subVineStop: 'wire',
        subVineNodes: 6,
        subVinePinchMark: true,
        displayMode: 'auto',
        customText: '',
        ruleId: '',
        hasOverride: false
      };

      for (var i = 0; i < d.rules.length; i++) {
        var r = d.rules[i];
        if (n >= r.fromNode && n <= r.toNode) {
          resolved.fruitAction = r.fruitAction;
          resolved.lateralAction = r.lateralAction;
          resolved.pinchMain = r.pinchMain;
          resolved.pinchLabel = r.pinchLabel;
          resolved.subVineStop = r.subVineStop;
          resolved.subVineNodes = r.subVineNodes;
          resolved.subVinePinchMark = r.subVinePinchMark;
          resolved.displayMode = r.displayMode;
          resolved.customText = r.customText;
          resolved.ruleId = r.id;
        }
      }

      var ov = d.nodeOverrides[String(n)];
      if (ov && typeof ov === 'object') {
        resolved.hasOverride = true;
        if (ov.fruitAction) resolved.fruitAction = ov.fruitAction;
        if (ov.lateralAction) resolved.lateralAction = ov.lateralAction;
        if (typeof ov.pinchMain === 'boolean') resolved.pinchMain = ov.pinchMain;
        if (typeof ov.pinchLabel === 'string') resolved.pinchLabel = ov.pinchLabel;
        if (ov.subVineStop) resolved.subVineStop = ov.subVineStop;
        if (ov.subVineNodes != null && isFinite(Number(ov.subVineNodes))) {
          resolved.subVineNodes = Math.max(1, Math.min(20, Math.round(Number(ov.subVineNodes))));
        }
        if (typeof ov.subVinePinchMark === 'boolean') resolved.subVinePinchMark = ov.subVinePinchMark;
        if (ov.displayMode) resolved.displayMode = ov.displayMode;
        if (typeof ov.customText === 'string') resolved.customText = ov.customText;
      }

      resolved.text = buildRuleText_(resolved);
      nodes.push(resolved);
    }
    return { diagram: d, nodes: nodes };
  }

  // ------------------------------------------------------------------------
  // SVG テキスト計測・折り返しヘルパー（foreignObject 不使用で PNG 化安全）
  // ------------------------------------------------------------------------
  function estimateTextWidth_(str, fontSize) {
    var s = String(str || '');
    var w = 0;
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      w += (code > 255) ? fontSize : fontSize * 0.58;
    }
    return w;
  }

  function wrapTextByWidth_(str, fontSize, maxWidthPx) {
    var text = String(str || '').trim();
    if (!text) return [];
    var paragraphs = text.split(/\r?\n/);
    var out = [];
    paragraphs.forEach(function (para) {
      var line = '';
      var curW = 0;
      for (var i = 0; i < para.length; i++) {
        var ch = para.charAt(i);
        var cw = (para.charCodeAt(i) > 255) ? fontSize : fontSize * 0.58;
        if (line && curW + cw > maxWidthPx) {
          out.push(line);
          line = ch;
          curW = cw;
        } else {
          line += ch;
          curW += cw;
        }
      }
      if (line) out.push(line);
    });
    return out;
  }

  // ------------------------------------------------------------------------
  // SVG レンダラー
  // ------------------------------------------------------------------------
  function renderDiagramSvg_(diagramInput, opts) {
    opts = opts || {};
    var resolvedPack = resolveNodes_(diagramInput);
    var d = resolvedPack.diagram;
    var nodes = resolvedPack.nodes;

    var interactive = opts.interactive === true;
    var selectedNode = opts.selectedNode != null ? Number(opts.selectedNode) : null;
    var includeHeader = opts.includeHeader !== false && !!d.title;
    var fontFamily = "'Hiragino Kaku Gothic ProN', 'Yu Gothic', 'Meiryo', sans-serif";

    var stepY = 34;
    var mainDx = 22;
    var subDx = 14;
    var laneGap = 70;
    var inlineFontSize = 13;
    var numFontSize = 13;
    var panelFontSize = 13.5;

    // 分岐する節（子づるを伸ばす）を左右ごとに抽出
    var leftBranchNodes = [];
    var rightBranchNodes = [];
    var firstBranchNode = Infinity;

    nodes.forEach(function (nd) {
      if (nd.lateralAction === 'extend') {
        if (nd.node < firstBranchNode) firstBranchNode = nd.node;
        if (nd.side === 'left') leftBranchNodes.push(nd);
        else rightBranchNodes.push(nd);
      }
    });

    // 実効表示モードを決定
    nodes.forEach(function (nd) {
      if (nd.displayMode === 'inline' || nd.displayMode === 'right_group') {
        nd.effectiveDisplay = nd.displayMode;
      } else {
        if (nd.node < firstBranchNode && nd.lateralAction !== 'extend' && !nd.pinchMain) {
          nd.effectiveDisplay = 'inline';
        } else {
          nd.effectiveDisplay = 'right_group';
        }
      }
    });

    // 左右インライン文字の最大幅を計算
    var maxLeftInlineW = 0;
    var maxRightInlineW = 0;
    nodes.forEach(function (nd) {
      if (nd.effectiveDisplay === 'inline' && nd.text) {
        var tw = estimateTextWidth_(nd.text, inlineFontSize);
        if (nd.side === 'left') {
          if (tw > maxLeftInlineW) maxLeftInlineW = tw;
        } else {
          if (tw > maxRightInlineW) maxRightInlineW = tw;
        }
      }
    });

    // 親づる最上部の摘心ラベル幅
    var topPinchLabelW = 0;
    nodes.forEach(function (nd) {
      if (nd.pinchMain) {
        var lbl = (nd.pinchLabel || '摘心する');
        topPinchLabelW = Math.max(topPinchLabelW, estimateTextWidth_('←' + lbl, inlineFontSize) + 28);
      }
    });

    // 非交差レーン計算（低い節ほど外側レーン）
    var leftCount = leftBranchNodes.length;
    var rightCount = rightBranchNodes.length;
    var leftBranchReach = leftCount > 0 ? (54 + (leftCount - 1) * laneGap + subDx + 24) : 0;
    var rightBranchReach = rightCount > 0 ? (54 + (rightCount - 1) * laneGap + subDx + 24) : 0;

    var leftInlineReach = maxLeftInlineW > 0 ? (34 + maxLeftInlineW + 20) : 40;
    var leftNeeded = Math.max(mainDx + leftBranchReach, mainDx + leftInlineReach, 110);

    var rightInlineReach = maxRightInlineW > 0 ? (34 + maxRightInlineW + 18) : 40;
    var rightTreeNeeded = Math.max(mainDx + rightBranchReach, mainDx + topPinchLabelW + 20, 100);

    // 右パネルのグループ作成（上→下順に整理したいので総節から降順でグルーピングするか、節昇順で作ってから逆順にする）
    var rightPanelItems = [];
    nodes.forEach(function (nd) {
      if (nd.effectiveDisplay !== 'right_group' || !nd.text) return;
      var last = rightPanelItems.length ? rightPanelItems[rightPanelItems.length - 1] : null;
      if (last && last.text === nd.text && last.ruleId === nd.ruleId && nd.node === last.nodes[last.nodes.length - 1] + 1) {
        last.nodes.push(nd.node);
      } else {
        rightPanelItems.push({
          nodes: [nd.node],
          text: nd.text,
          ruleId: nd.ruleId,
          pinchMain: nd.pinchMain
        });
      }
    });
    // 上から下（大きい節番号が上）に並べる
    rightPanelItems.reverse();

    var hasRightPanel = rightPanelItems.length > 0;
    var panelMaxW = 540;

    // 座標系の計算
    var marginX = 28;
    var cx = marginX + leftNeeded;
    var mainLeftX = cx - mainDx;
    var mainRightX = cx + mainDx;

    // 右インラインと右分岐の横余白を確保しつつ、右パネル位置を決定
    var rightPanelX = cx + Math.max(rightTreeNeeded + 36, rightInlineReach + 24);
    if (rightCount > 0 && maxRightInlineW > 0) {
      // 右インライン（分岐より低い節）は右パネルと縦で離れているが、余裕を持たせる
      rightPanelX = Math.max(rightPanelX, cx + mainDx + rightBranchReach + 30);
    }

    var headerH = includeHeader ? (d.subtitle || d.variety || d.crop ? 68 : 48) : 16;
    var topPad = headerH + 28;

    // Y座標: totalNodes が上、1が下
    function nodeY(n) {
      return topPad + (d.totalNodes - n) * stepY;
    }
    function nodeX(n) {
      var isLeft = (d.startSide === 'left') ? (n % 2 === 1) : (n % 2 === 0);
      return isLeft ? mainLeftX : mainRightX;
    }

    var topNodeY = nodeY(d.totalNodes);
    var bottomNodeY = nodeY(1);
    var topWireY = topNodeY - 22;
    var groundY = bottomNodeY + 24;

    // 子づる（'nodes' 止め）が topWireY より上に出るケースを考慮
    var highestExtraY = topWireY - 24;
    var branchSpecs = [];

    leftBranchNodes.forEach(function (nd, idx) {
      var slot = leftCount - idx; // 低い節ほど大きいslot（外側）
      var laneCx = mainLeftX - 52 - (slot - 1) * laneGap;
      branchSpecs.push({ nd: nd, side: 'left', slot: slot, laneCx: laneCx });
    });
    rightBranchNodes.forEach(function (nd, idx) {
      var slot = rightCount - idx; // 低い節ほど大きいslot（外側）
      var laneCx = mainRightX + 52 + (slot - 1) * laneGap;
      branchSpecs.push({ nd: nd, side: 'right', slot: slot, laneCx: laneCx });
    });

    // 右パネル各項目のY位置計算と衝突回避
    var panelEntries = [];
    if (hasRightPanel) {
      var prevBottomY = topWireY + 8;
      rightPanelItems.forEach(function (item) {
        var midNode = item.nodes[Math.floor(item.nodes.length / 2)];
        var idealY = nodeY(midNode);
        if (item.nodes.length === 1 && item.nodes[0] === d.totalNodes) {
          idealY = Math.max(topWireY + 34, idealY + 12);
        }
        var prefix = item.nodes.join('、') + (item.nodes.length === 1 ? '、' : '　');
        var fullLine = prefix + item.text;
        var lines = wrapTextByWidth_(fullLine, panelFontSize, panelMaxW);
        var lineH = 20;
        var y = Math.max(idealY, prevBottomY + 14);
        var blockH = Math.max(1, lines.length) * lineH;
        prevBottomY = y + blockH;

        var topRefNode = item.nodes[item.nodes.length - 1];
        panelEntries.push({
          item: item,
          lines: lines,
          prefixLen: prefix.length,
          y: y,
          lineH: lineH,
          refNodeY: nodeY(topRefNode)
        });
      });
    }

    var maxPanelBottomY = panelEntries.length
      ? (panelEntries[panelEntries.length - 1].y + panelEntries[panelEntries.length - 1].lines.length * 20 + 16)
      : 0;

    // 地面ラインの左右範囲
    var treeLeftEdge = Math.min(mainLeftX - 30, leftCount > 0 ? (mainLeftX - leftBranchReach + 10) : mainLeftX - 30);
    var treeRightEdge = Math.max(mainRightX + 30, rightCount > 0 ? (mainRightX + rightBranchReach - 10) : mainRightX + 30);

    var groundLeftX = Math.max(marginX, mainLeftX - 115);
    var groundRightX = mainRightX + 115;
    if (leftCount > 0) groundLeftX = Math.min(groundLeftX, treeLeftEdge - 10);
    if (rightCount > 0) groundRightX = Math.max(groundRightX, treeRightEdge + 10);

    var wireLeftX = Math.min(groundLeftX, treeLeftEdge - 18);
    var wireRightX = Math.max(groundRightX, treeRightEdge + 18);

    // 下部補足メモ
    var footerLines = d.footerMemo ? wrapTextByWidth_(d.footerMemo, 12.5, Math.max(420, (hasRightPanel ? (rightPanelX + panelMaxW) : wireRightX) - marginX * 2 - 24)) : [];
    var contentBottomY = Math.max(groundY + 26, maxPanelBottomY);
    var footerBoxH = footerLines.length ? (24 + footerLines.length * 19 + 14) : 0;
    var svgHeight = Math.round(contentBottomY + footerBoxH + 22);

    // 横幅確定
    var panelRightEdge = hasRightPanel ? (rightPanelX + panelMaxW + marginX) : 0;
    var treeMaxRight = Math.max(wireRightX + marginX, cx + rightTreeNeeded + marginX, cx + rightInlineReach + marginX);
    var svgWidth = Math.round(Math.max(560, treeMaxRight, panelRightEdge));

    // SVG組み立て開始
    var svg = [];
    svg.push(
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + svgWidth + '" height="' + svgHeight + '" viewBox="0 0 ' + svgWidth + ' ' + svgHeight + '" role="img" aria-label="' + esc(d.title || '栽培指標図') + '">'
    );
    // 白背景
    svg.push('<rect x="0" y="0" width="' + svgWidth + '" height="' + svgHeight + '" fill="#ffffff"/>');

    // ヘッダタイトル
    if (includeHeader) {
      var badgeX = marginX;
      if (d.crop) {
        var cropTxt = d.crop + (d.variety ? (' / ' + d.variety) : '');
        var pillW = Math.round(estimateTextWidth_(cropTxt, 12) + 22);
        svg.push('<rect x="' + badgeX + '" y="14" width="' + pillW + '" height="22" rx="11" fill="#e8f5e9" stroke="#a5d6a7" stroke-width="1"/>');
        svg.push('<text x="' + (badgeX + pillW / 2) + '" y="29" text-anchor="middle" font-family="' + fontFamily + '" font-size="12" font-weight="bold" fill="#1b5e20">' + esc(cropTxt) + '</text>');
        badgeX += pillW + 10;
      }
      svg.push('<text x="' + badgeX + '" y="30" font-family="' + fontFamily + '" font-size="17" font-weight="bold" fill="#111827">' + esc(d.title) + '</text>');
      if (d.subtitle) {
        svg.push('<text x="' + marginX + '" y="50" font-family="' + fontFamily + '" font-size="12" fill="#4b5563">' + esc(d.subtitle) + '</text>');
      }
      svg.push('<line x1="' + marginX + '" y1="' + (headerH - 4) + '" x2="' + (svgWidth - marginX) + '" y2="' + (headerH - 4) + '" stroke="#e5e7eb" stroke-width="1"/>');
    }

    // 誘引ワイヤー（上部水平線）
    if (d.showTopWire) {
      svg.push('<line x1="' + wireLeftX + '" y1="' + topWireY + '" x2="' + wireRightX + '" y2="' + topWireY + '" stroke="#111827" stroke-width="2.4" stroke-linecap="square"/>');
      if (d.topWireLabel) {
        svg.push('<text x="' + wireLeftX + '" y="' + (topWireY - 7) + '" font-family="' + fontFamily + '" font-size="11.5" font-weight="bold" fill="#374151">' + esc(d.topWireLabel) + '</text>');
      }
    }

    // 地表面ライン（下部水平線）
    if (d.showGroundLine) {
      svg.push('<line x1="' + groundLeftX + '" y1="' + groundY + '" x2="' + groundRightX + '" y2="' + groundY + '" stroke="#111827" stroke-width="2.6" stroke-linecap="square"/>');
      if (d.groundLabel) {
        svg.push('<text x="' + groundLeftX + '" y="' + (groundY + 16) + '" font-family="' + fontFamily + '" font-size="11.5" fill="#4b5563">' + esc(d.groundLabel) + '</text>');
      }
    }

    // 子づる分岐（先に描いて親づると重なりを綺麗に）
    branchSpecs.forEach(function (spec) {
      var nd = spec.nd;
      var vx = nodeX(nd.node);
      var vy = nodeY(nd.node);
      var laneCx = spec.laneCx;
      var isLeft = spec.side === 'left';

      // 斜めに外へ伸ばしたあと、内側向きポイントからジグザグ開始
      var startY = vy - stepY * 1.15;
      var firstZigX = isLeft ? (laneCx + subDx) : (laneCx - subDx);
      var pts = [];
      pts.push(vx.toFixed(1) + ',' + vy.toFixed(1));
      pts.push(firstZigX.toFixed(1) + ',' + startY.toFixed(1));

      var curY = startY;
      var goOut = true;
      var endX = firstZigX;
      var endY = startY;

      if (nd.subVineStop === 'nodes') {
        var count = Math.max(1, nd.subVineNodes || 6);
        for (var k = 0; k < count; k++) {
          var nextY = curY - stepY;
          var nextX = goOut
            ? (isLeft ? (laneCx - subDx) : (laneCx + subDx))
            : (isLeft ? (laneCx + subDx) : (laneCx - subDx));
          if (d.showTopWire && nextY <= topWireY) {
            var ratioN = (curY - topWireY) / (curY - nextY);
            endX = endX + (nextX - endX) * ratioN;
            endY = topWireY;
            pts.push(endX.toFixed(1) + ',' + endY.toFixed(1));
            break;
          }
          pts.push(nextX.toFixed(1) + ',' + nextY.toFixed(1));
          endX = nextX;
          endY = nextY;
          curY = nextY;
          goOut = !goOut;
        }
      } else {
        var guard = 0;
        while (curY > topWireY + 0.5 && guard < 40) {
          guard++;
          var ny = curY - stepY;
          var nx = goOut
            ? (isLeft ? (laneCx - subDx) : (laneCx + subDx))
            : (isLeft ? (laneCx + subDx) : (laneCx - subDx));
          if (ny <= topWireY) {
            var t = (curY - topWireY) / (curY - ny);
            endX = endX + (nx - endX) * t;
            endY = topWireY;
            pts.push(endX.toFixed(1) + ',' + endY.toFixed(1));
            break;
          }
          pts.push(nx.toFixed(1) + ',' + ny.toFixed(1));
          endX = nx;
          endY = ny;
          curY = ny;
          goOut = !goOut;
        }
      }

      svg.push(
        '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + esc(d.vineColor) + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'
      );

      // 赤い摘心・止めマーク（ワイヤー到達時は画像を再現した太い赤バー）
      if (nd.subVinePinchMark !== false) {
        if (Math.abs(endY - topWireY) < 2 && d.showTopWire) {
          svg.push(
            '<line x1="' + (endX - 2.5).toFixed(1) + '" y1="' + (endY - 12).toFixed(1) + '" x2="' + (endX + 2.5).toFixed(1) + '" y2="' + (endY + 12).toFixed(1) + '" stroke="' + esc(d.pinchColor) + '" stroke-width="6.5" stroke-linecap="butt"/>'
          );
        } else {
          svg.push(
            '<line x1="' + (endX - 8).toFixed(1) + '" y1="' + (endY - 5).toFixed(1) + '" x2="' + (endX + 8).toFixed(1) + '" y2="' + (endY + 5).toFixed(1) + '" stroke="' + esc(d.pinchColor) + '" stroke-width="4.5" stroke-linecap="round"/>'
          );
        }
      }
    });

    // 親づるポリライン（地表面 → 1節目 → ... → 最上節）
    var mainPts = [];
    var x1 = nodeX(1);
    if (d.showGroundLine) {
      mainPts.push(x1.toFixed(1) + ',' + groundY.toFixed(1));
    } else {
      mainPts.push(x1.toFixed(1) + ',' + (nodeY(1) + 18).toFixed(1));
    }
    for (var m = 1; m <= d.totalNodes; m++) {
      mainPts.push(nodeX(m).toFixed(1) + ',' + nodeY(m).toFixed(1));
    }
    svg.push(
      '<polyline points="' + mainPts.join(' ') + '" fill="none" stroke="' + esc(d.vineColor) + '" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>'
    );

    // 親づる最上部の摘心強調（15節等に「←摘心する」）
    nodes.forEach(function (nd) {
      var vx = nodeX(nd.node);
      var vy = nodeY(nd.node);
      var isLeft = nd.side === 'left';

      // オプション詳細アイコン
      if (d.showDetailIcons) {
        if (nd.lateralAction === 'stop1' || nd.lateralAction === 'stop2') {
          var dir = isLeft ? -1 : 1;
          var sx1 = vx + dir * 13;
          var sy1 = vy - 7;
          if (nd.lateralAction === 'stop2') {
            var sx2 = sx1 + dir * 9;
            var sy2 = sy1 - 7;
            svg.push('<polyline points="' + vx + ',' + vy + ' ' + sx1 + ',' + sy1 + ' ' + sx2 + ',' + sy2 + '" fill="none" stroke="' + esc(d.vineColor) + '" stroke-width="1.6"/>');
            svg.push('<line x1="' + (sx2 - 3) + '" y1="' + (sy2 - 4) + '" x2="' + (sx2 + 3) + '" y2="' + (sy2 + 4) + '" stroke="' + esc(d.pinchColor) + '" stroke-width="2.5"/>');
          } else {
            svg.push('<line x1="' + vx + '" y1="' + vy + '" x2="' + sx1 + '" y2="' + sy1 + '" stroke="' + esc(d.vineColor) + '" stroke-width="1.6"/>');
            svg.push('<line x1="' + (sx1 - 3) + '" y1="' + (sy1 - 4) + '" x2="' + (sx1 + 3) + '" y2="' + (sy1 + 4) + '" stroke="' + esc(d.pinchColor) + '" stroke-width="2.5"/>');
          }
        }
        if (nd.fruitAction === 'harvest') {
          var fx = vx + (isLeft ? 8 : -8);
          svg.push('<ellipse cx="' + fx + '" cy="' + (vy + 6) + '" rx="3.2" ry="6.5" fill="#43a047" stroke="#1b5e20" stroke-width="0.9"/>');
        } else if (nd.fruitAction === 'remove' && nd.lateralAction === 'remove') {
          var rx = vx + (isLeft ? 8 : -8);
          svg.push('<line x1="' + (rx - 3) + '" y1="' + (vy - 3) + '" x2="' + (rx + 3) + '" y2="' + (vy + 3) + '" stroke="#ef5350" stroke-width="1.5"/>');
          svg.push('<line x1="' + (rx + 3) + '" y1="' + (vy - 3) + '" x2="' + (rx - 3) + '" y2="' + (vy + 3) + '" stroke="#ef5350" stroke-width="1.5"/>');
        }
      }

      // 節番号ラベル
      var numX = isLeft ? (vx - 11) : (vx + 11);
      var numAnchor = isLeft ? 'end' : 'start';
      var isSelected = interactive && selectedNode === nd.node;

      if (isSelected) {
        svg.push('<circle cx="' + vx + '" cy="' + vy + '" r="10" fill="rgba(25,118,210,0.16)" stroke="#1976d2" stroke-width="2"/>');
      } else if (nd.hasOverride) {
        svg.push('<circle cx="' + vx + '" cy="' + vy + '" r="5" fill="#fff" stroke="#f59e0b" stroke-width="2"/>');
      }

      svg.push(
        '<text x="' + numX + '" y="' + (vy + 4) + '" text-anchor="' + numAnchor + '" font-family="' + fontFamily + '" font-size="' + numFontSize + '" font-weight="bold" fill="' + (isSelected ? '#1565c0' : '#111827') + '">' + nd.node + '</text>'
      );

      // 「←摘心する」表示（親づる摘心時）
      if (nd.pinchMain) {
        var pinchTxt = String(nd.pinchLabel || '摘心する').trim() || '摘心する';
        if (isLeft) {
          svg.push(
            '<text x="' + (vx + 10) + '" y="' + (vy + 4) + '" text-anchor="start" font-family="' + fontFamily + '" font-size="' + inlineFontSize + '" font-weight="bold" fill="#111827">←' + esc(pinchTxt) + '</text>'
          );
        } else {
          svg.push(
            '<text x="' + (vx - 10) + '" y="' + (vy + 4) + '" text-anchor="end" font-family="' + fontFamily + '" font-size="' + inlineFontSize + '" font-weight="bold" fill="#111827">' + esc(pinchTxt) + '→</text>'
          );
        }
      }

      // インライン注釈（節のすぐ横）
      if (nd.effectiveDisplay === 'inline' && nd.text) {
        var inlineX = isLeft ? (vx - 34) : (vx + 34);
        var inlineAnchor = isLeft ? 'end' : 'start';
        svg.push(
          '<text x="' + inlineX + '" y="' + (vy + 4) + '" text-anchor="' + inlineAnchor + '" font-family="' + fontFamily + '" font-size="' + inlineFontSize + '" font-weight="bold" fill="#1f2937">' + esc(nd.text) + '</text>'
        );
      }

      // 節番号＋節点のヒット領域（タップ選択と横ドラッグ操作用）
      if (interactive) {
        var numW = (nd.node >= 10) ? 20 : 12;
        var hitPad = 8;
        var hitLeft = isLeft ? (numX - numW - hitPad) : (vx - 16);
        var hitRight = isLeft ? (vx + 16) : (numX + numW + hitPad);
        svg.push(
          '<rect class="cd-node-hit" data-cd-node="' + nd.node +
          '" data-cd-side="' + nd.side +
          '" data-cd-extended="' + (nd.lateralAction === 'extend' ? '1' : '0') +
          '" data-cd-vx="' + vx.toFixed(1) +
          '" data-cd-vy="' + vy.toFixed(1) +
          '" data-cd-num-x="' + numX.toFixed(1) +
          '" x="' + hitLeft.toFixed(1) + '" y="' + (vy - 16).toFixed(1) +
          '" width="' + (hitRight - hitLeft).toFixed(1) + '" height="32" fill="transparent"/>'
        );
      }
    });

    // 右パネルまとめ説明
    panelEntries.forEach(function (entry) {
      if (d.showLeaderLines) {
        var startLineX = Math.max(mainRightX + 46, rightCount > 0 ? (mainRightX + rightBranchReach + 6) : mainRightX + 46);
        svg.push(
          '<line x1="' + startLineX + '" y1="' + entry.refNodeY + '" x2="' + (rightPanelX - 10) + '" y2="' + (entry.y - 4) + '" stroke="#cbd5e1" stroke-width="1.2" stroke-dasharray="3 3"/>'
        );
      }
      entry.lines.forEach(function (lineStr, li) {
        var ty = entry.y + li * entry.lineH;
        svg.push(
          '<text x="' + rightPanelX + '" y="' + ty + '" text-anchor="start" font-family="' + fontFamily + '" font-size="' + panelFontSize + '" font-weight="bold" fill="#111827">' + esc(lineStr) + '</text>'
        );
      });
    });

    // 下部補足メモ
    if (footerLines.length) {
      var boxY = contentBottomY + 4;
      var boxW = svgWidth - marginX * 2;
      svg.push('<rect x="' + marginX + '" y="' + boxY + '" width="' + boxW + '" height="' + (footerBoxH - 4) + '" rx="8" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>');
      svg.push('<text x="' + (marginX + 12) + '" y="' + (boxY + 19) + '" font-family="' + fontFamily + '" font-size="11.5" font-weight="bold" fill="#475569">📝 栽培メモ</text>');
      footerLines.forEach(function (fl, fi) {
        svg.push('<text x="' + (marginX + 12) + '" y="' + (boxY + 38 + fi * 19) + '" font-family="' + fontFamily + '" font-size="12.5" fill="#1e293b">' + esc(fl) + '</text>');
      });
    }

    svg.push('</svg>');
    return {
      svg: svg.join(''),
      width: svgWidth,
      height: svgHeight,
      firstBranchNode: firstBranchNode,
      branchCount: branchSpecs.length
    };
  }

  // ------------------------------------------------------------------------
  // PNG 書き出し・印刷・マニュアル登録
  // ------------------------------------------------------------------------
  function exportDiagramPngDataUrl_(diagram, scale) {
    scale = scale || 2;
    var rendered = renderDiagramSvg_(diagram, { interactive: false, includeHeader: true });
    return new Promise(function (resolve, reject) {
      try {
        var svgBlob = new Blob([rendered.svg], { type: 'image/svg+xml;charset=utf-8' });
        var url = URL.createObjectURL(svgBlob);
        var img = new Image();
        img.onload = function () {
          try {
            var canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(rendered.width * scale));
            canvas.height = Math.max(1, Math.round(rendered.height * scale));
            var ctx = canvas.getContext('2d');
            if (!ctx) {
              URL.revokeObjectURL(url);
              reject(new Error('Canvas の初期化に失敗しました'));
              return;
            }
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.scale(scale, scale);
            ctx.drawImage(img, 0, 0);
            URL.revokeObjectURL(url);
            resolve(canvas.toDataURL('image/png'));
          } catch (err) {
            URL.revokeObjectURL(url);
            reject(err);
          }
        };
        img.onerror = function () {
          URL.revokeObjectURL(url);
          reject(new Error('SVG画像の変換に失敗しました'));
        };
        img.src = url;
      } catch (e) {
        reject(e);
      }
    });
  }

  async function downloadDiagramPng_(diagram) {
    try {
      var dataUrl = await exportDiagramPngDataUrl_(diagram, 2);
      var a = document.createElement('a');
      var baseName = String((diagram && diagram.title) || '栽培指標図').replace(/[\\/:*?"<>|]/g, '_');
      a.href = dataUrl;
      a.download = baseName + '.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast('🖼️ PNG画像を保存しました');
    } catch (e) {
      toast(e && e.message ? e.message : 'PNG書き出しに失敗しました', true);
    }
  }

  function printDiagram_(diagram, orientation) {
    var d = normalizeDiagram_(diagram);
    var ori = orientation || state.printOrientation || 'landscape';
    var rendered = renderDiagramSvg_(d, { interactive: false, includeHeader: true });
    var win = global.open('', '_blank', 'width=1024,height=768');
    if (!win) {
      toast('ポップアップがブロックされました。ブラウザの許可設定を確認してください', true);
      return;
    }
    var html = [
      '<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8">',
      '<title>' + esc(d.title || '栽培指標図') + '</title>',
      '<style>',
      '@page { size: A4 ' + (ori === 'portrait' ? 'portrait' : 'landscape') + '; margin: 10mm; }',
      'html, body { margin: 0; padding: 0; background: #fff; font-family: -apple-system, BlinkMacSystemFont, "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif; }',
      '.cd-print-bar { display:flex; align-items:center; justify-content:space-between; padding:10px 14px; background:#f1f5f9; border-bottom:1px solid #cbd5e1; }',
      '.cd-print-bar button { padding:8px 16px; border:none; border-radius:6px; background:#2e7d32; color:#fff; font-weight:bold; cursor:pointer; }',
      '.cd-print-sheet { padding: 8px; display:flex; justify-content:center; align-items:flex-start; }',
      '.cd-print-sheet svg { max-width: 100%; max-height: 92vh; width: auto; height: auto; }',
      '@media print { .cd-print-bar { display:none !important; } .cd-print-sheet { padding:0; } .cd-print-sheet svg { max-height: 185mm; } }',
      '</style></head><body>',
      '<div class="cd-print-bar"><span>🌿 ' + esc(d.title || '栽培指標図') + '（A4' + (ori === 'portrait' ? '縦' : '横') + '）</span>',
      '<button type="button" onclick="window.print()">🖨️ 印刷する</button></div>',
      '<div class="cd-print-sheet">' + rendered.svg + '</div>',
      '<script>setTimeout(function(){ try{ window.print(); }catch(e){} }, 280);<\/script>',
      '</body></html>'
    ].join('');
    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  async function registerDiagramToManual_(diagram) {
    var d = normalizeDiagram_(diagram);
    if (!d.title) {
      toast('タイトルを入力してからマニュアル登録してください', true);
      return;
    }
    try {
      toast('📘 マニュアル登録用の画像を生成中...');
      var dataUrl = await exportDiagramPngDataUrl_(d, 2);
      var resolved = resolveNodes_(d);
      var summaryLines = [];
      var seen = {};
      resolved.nodes.forEach(function (nd) {
        if (!nd.text) return;
        var key = nd.text;
        if (!seen[key]) {
          seen[key] = { text: key, nodes: [] };
          summaryLines.push(seen[key]);
        }
        seen[key].nodes.push(nd.node);
      });
      var summary = summaryLines.map(function (s) {
        return '【' + s.nodes.join('・') + '節】' + s.text;
      }).join('\n');

      var manualId = 'cd_man_' + (d.id || Date.now());
      var res = await callApi_('saveManualData', {
        manual: {
          id: manualId,
          title: d.title,
          manualType: 'work',
          crops: d.crop ? [d.crop] : [],
          workNames: ['整枝・摘心'],
          summary: summary || (d.subtitle || d.title),
          notice: d.footerMemo || '',
          authorName: currentUserName_(),
          photos: [
            {
              dataUrl: dataUrl,
              caption: d.title + (d.variety ? ('（' + d.variety + '）') : ''),
              badge: 'point'
            }
          ],
          steps: []
        }
      });
      if (!res || res.success === false) {
        throw new Error((res && res.message) || 'マニュアル登録に失敗しました');
      }
      toast('✅ 「写真・マニュアル」に登録しました（現場画面からも閲覧できます）');
    } catch (e) {
      toast(e && e.message ? e.message : 'マニュアル登録に失敗しました', true);
    }
  }

  // ------------------------------------------------------------------------
  // データ読込・保存・削除
  // ------------------------------------------------------------------------
  async function loadDiagrams_(renderAfter) {
    state.loading = true;
    state.error = '';
    if (renderAfter) render_();
    try {
      var res = await callApi_('cultivationDiagram_list', {});
      state.items = (res && Array.isArray(res.items)) ? res.items.map(normalizeDiagram_) : [];
    } catch (e) {
      state.error = (e && e.message) ? e.message : '栽培指標図の読み込みに失敗しました';
    } finally {
      state.loading = false;
      if (renderAfter) render_();
    }
  }

  async function saveDraft_() {
    if (!state.draft || state.saving) return;
    var d = normalizeDiagram_(state.draft);
    if (!d.title) {
      toast('タイトルを入力してください', true);
      return;
    }
    state.saving = true;
    render_();
    try {
      var res = await callApi_('cultivationDiagram_save', {
        item: d,
        userName: currentUserName_()
      });
      if (!res || res.success === false || !res.item) {
        throw new Error((res && res.message) || '保存に失敗しました');
      }
      var saved = normalizeDiagram_(res.item);
      state.draft = clone(saved);
      state.dirty = false;
      var idx = state.items.findIndex(function (it) { return it.id === saved.id; });
      if (idx >= 0) state.items[idx] = saved;
      else state.items.unshift(saved);
      toast('💾 栽培指標図を保存しました');
    } catch (e) {
      toast(e && e.message ? e.message : '保存に失敗しました', true);
    } finally {
      state.saving = false;
      render_();
    }
  }

  async function deleteDiagram_(id) {
    var target = state.items.find(function (it) { return it.id === id; });
    if (!target) return;
    if (!global.confirm('「' + target.title + '」を削除しますか？')) return;
    try {
      await callApi_('cultivationDiagram_delete', { id: target.id, settingKey: target.settingKey });
      state.items = state.items.filter(function (it) { return it.id !== target.id; });
      if (state.draft && state.draft.id === target.id) {
        state.draft = null;
        state.view = 'list';
      }
      toast('🗑️ 削除しました');
      render_();
    } catch (e) {
      toast(e && e.message ? e.message : '削除に失敗しました', true);
    }
  }

  // ------------------------------------------------------------------------
  // モーダル DOM とレンダリング
  // ------------------------------------------------------------------------
  function ensureModal_() {
    var root = document.getElementById('cdRootModal');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'cdRootModal';
    root.className = 'cd-root';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '栽培指標図');
    document.body.appendChild(root);

    document.addEventListener('keydown', function (ev) {
      if (ev && ev.key === 'Escape' && state.open) {
        closeModal_();
      }
    });
    return root;
  }

  function closeModal_() {
    if (state.view === 'editor' && state.dirty) {
      if (!global.confirm('未保存の変更があります。閉じてもよろしいですか？')) return;
    }
    state.open = false;
    var root = document.getElementById('cdRootModal');
    if (root) root.classList.remove('is-open');
    lockBody_(false);
  }

  function openEditorNew_(tplKey) {
    state.draft = createDiagramFromTemplate_(tplKey || 'cucumber_pinch_15');
    state.dirty = true;
    state.selectedNode = null;
    state.zoom = 1;
    state.mobileTab = 'preview';
    state.view = 'editor';
    render_();
  }

  function openEditorEdit_(id) {
    var found = state.items.find(function (it) { return it.id === id; });
    if (!found) return;
    state.draft = normalizeDiagram_(clone(found));
    state.dirty = false;
    state.selectedNode = null;
    state.zoom = 1;
    state.mobileTab = 'preview';
    state.view = 'editor';
    render_();
  }

  function openEditorDuplicate_(id) {
    var found = state.items.find(function (it) { return it.id === id; });
    if (!found) return;
    var copy = normalizeDiagram_(clone(found));
    copy.id = '';
    copy.settingKey = '';
    copy.createdAt = '';
    copy.updatedAt = '';
    copy.title = (copy.title || '栽培指標図') + '（コピー）';
    state.draft = copy;
    state.dirty = true;
    state.selectedNode = null;
    state.zoom = 1;
    state.mobileTab = 'preview';
    state.view = 'editor';
    render_();
  }

  function fmtDateShort_(iso) {
    var t = Date.parse(iso || '');
    if (!isFinite(t)) return '';
    var d = new Date(t + 9 * 3600000);
    return d.getUTCFullYear() + '/' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '/' + ('0' + d.getUTCDate()).slice(-2);
  }

  function renderListView_(root) {
    var crops = Array.from(new Set(state.items.map(function (it) { return it.crop || '未分類'; }))).sort();
    var q = state.searchQuery.trim().toLowerCase();
    var filtered = state.items.filter(function (it) {
      var c = it.crop || '未分類';
      if (state.cropFilter !== '__all__' && c !== state.cropFilter) return false;
      if (q) {
        var hay = (it.title + ' ' + it.crop + ' ' + it.variety + ' ' + it.subtitle).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });

    var filterChipsHtml = ['<button type="button" class="cd-chip' + (state.cropFilter === '__all__' ? ' is-active' : '') + '" data-cd-crop-filter="__all__">すべて (' + state.items.length + ')</button>']
      .concat(crops.map(function (c) {
        return '<button type="button" class="cd-chip' + (state.cropFilter === c ? ' is-active' : '') + '" data-cd-crop-filter="' + esc(c) + '">' + esc(c) + '</button>';
      })).join('');

    var cardsHtml = '';
    if (state.loading) {
      cardsHtml = '<div class="cd-empty">読み込み中...</div>';
    } else if (state.error) {
      cardsHtml = '<div class="cd-empty is-error">' + esc(state.error) + '<br><button type="button" class="cd-btn cd-btn-secondary" id="cdRetryBtn" style="margin-top:10px;">再読み込み</button></div>';
    } else if (!filtered.length) {
      cardsHtml = [
        '<div class="cd-empty-hero">',
        '  <div class="cd-empty-hero-title">🌿 栽培指標図を作成しましょう</div>',
        '  <div class="cd-empty-hero-desc">親づるのジグザグ・節番号・子づるの伸び・摘心マーク・節ごとの作業指示を、そのまま印刷・現場共有できる図として保存できます。</div>',
        '  <div class="cd-tpl-grid">',
        Object.keys(TEMPLATES).map(function (k) {
          var t = TEMPLATES[k];
          return '<button type="button" class="cd-tpl-card' + (k === 'cucumber_pinch_15' ? ' is-featured' : '') + '" data-cd-new-tpl="' + esc(k) + '">' +
            '<div class="cd-tpl-card-title">' + esc(t.label) + '</div>' +
            '<div class="cd-tpl-card-desc">' + esc(t.desc) + '</div>' +
            '</button>';
        }).join(''),
        '  </div>',
        '</div>'
      ].join('');
    } else {
      cardsHtml = '<div class="cd-card-grid">' + filtered.map(function (it) {
        var thumb = renderDiagramSvg_(it, { interactive: false, includeHeader: false });
        var dateLabel = fmtDateShort_(it.updatedAt || it.createdAt);
        return [
          '<div class="cd-card">',
          '  <div class="cd-card-thumb" data-cd-edit="' + esc(it.id) + '" title="クリックして編集">',
          thumb.svg,
          '  </div>',
          '  <div class="cd-card-body">',
          '    <div class="cd-card-meta">',
          it.crop ? '<span class="cd-badge">' + esc(it.crop) + '</span>' : '',
          it.variety ? '<span class="cd-badge is-sub">' + esc(it.variety) + '</span>' : '',
          '      <span class="cd-card-nodes">' + it.totalNodes + '節</span>',
          dateLabel ? '<span class="cd-card-date">' + esc(dateLabel) + '</span>' : '',
          '    </div>',
          '    <div class="cd-card-title">' + esc(it.title) + '</div>',
          it.subtitle ? '<div class="cd-card-sub">' + esc(it.subtitle) + '</div>' : '',
          '    <div class="cd-card-actions">',
          '      <button type="button" class="cd-btn cd-btn-primary cd-btn-sm" data-cd-edit="' + esc(it.id) + '">✏️ 編集</button>',
          '      <button type="button" class="cd-btn cd-btn-secondary cd-btn-sm" data-cd-print="' + esc(it.id) + '">🖨️ 印刷</button>',
          '      <button type="button" class="cd-btn cd-btn-secondary cd-btn-sm" data-cd-png="' + esc(it.id) + '">🖼️ PNG</button>',
          '      <button type="button" class="cd-btn cd-btn-ghost cd-btn-sm" data-cd-dup="' + esc(it.id) + '">複製</button>',
          '      <button type="button" class="cd-btn cd-btn-danger-ghost cd-btn-sm" data-cd-del="' + esc(it.id) + '">削除</button>',
          '    </div>',
          '  </div>',
          '</div>'
        ].join('');
      }).join('') + '</div>';
    }

    root.innerHTML = [
      '<div class="cd-header">',
      '  <div class="cd-header-left">',
      '    <div class="cd-header-title">🌿 栽培指標図 <small>整枝・摘心・仕立て図の作成・保存・A4印刷</small></div>',
      '  </div>',
      '  <div class="cd-header-actions">',
      '    <button type="button" class="cd-btn cd-btn-accent" id="cdNewCucumberBtn">＋ きゅうり15節から作成</button>',
      '    <button type="button" class="cd-btn cd-btn-ghost-light" id="cdNewBlankBtn">＋ 新規作成</button>',
      '    <button type="button" class="cd-icon-btn" id="cdCloseBtn" aria-label="閉じる">×</button>',
      '  </div>',
      '</div>',
      '<div class="cd-list-toolbar">',
      '  <input type="search" id="cdSearchInput" class="cd-input cd-search" placeholder="タイトル・作物・品種で検索" value="' + esc(state.searchQuery) + '">',
      '  <div class="cd-chip-row">' + filterChipsHtml + '</div>',
      '</div>',
      '<div class="cd-list-scroll">' + cardsHtml + '</div>'
    ].join('');

    root.querySelector('#cdCloseBtn').addEventListener('click', closeModal_);
    root.querySelector('#cdNewCucumberBtn').addEventListener('click', function () { openEditorNew_('cucumber_pinch_15'); });
    root.querySelector('#cdNewBlankBtn').addEventListener('click', function () { openEditorNew_('blank'); });

    var searchEl = root.querySelector('#cdSearchInput');
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        state.searchQuery = searchEl.value;
        renderListView_(root);
        var ref = root.querySelector('#cdSearchInput');
        if (ref) {
          ref.focus();
          ref.setSelectionRange(ref.value.length, ref.value.length);
        }
      });
    }

    var retryBtn = root.querySelector('#cdRetryBtn');
    if (retryBtn) retryBtn.addEventListener('click', function () { loadDiagrams_(true); });

    root.querySelectorAll('[data-cd-crop-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.cropFilter = btn.getAttribute('data-cd-crop-filter');
        renderListView_(root);
      });
    });

    root.querySelectorAll('[data-cd-new-tpl]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openEditorNew_(btn.getAttribute('data-cd-new-tpl'));
      });
    });

    root.querySelectorAll('[data-cd-edit]').forEach(function (el) {
      el.addEventListener('click', function () {
        openEditorEdit_(el.getAttribute('data-cd-edit'));
      });
    });

    root.querySelectorAll('[data-cd-print]').forEach(function (el) {
      el.addEventListener('click', function () {
        var found = state.items.find(function (it) { return it.id === el.getAttribute('data-cd-print'); });
        if (found) printDiagram_(found);
      });
    });

    root.querySelectorAll('[data-cd-png]').forEach(function (el) {
      el.addEventListener('click', function () {
        var found = state.items.find(function (it) { return it.id === el.getAttribute('data-cd-png'); });
        if (found) downloadDiagramPng_(found);
      });
    });

    root.querySelectorAll('[data-cd-dup]').forEach(function (el) {
      el.addEventListener('click', function () {
        openEditorDuplicate_(el.getAttribute('data-cd-dup'));
      });
    });

    root.querySelectorAll('[data-cd-del]').forEach(function (el) {
      el.addEventListener('click', function () {
        deleteDiagram_(el.getAttribute('data-cd-del'));
      });
    });
  }

  var previewNodeDrag_ = null;
  var BRANCH_DRAG_START_PX = 10;
  var BRANCH_DRAG_COMMIT_PX = 28;
  var BRANCH_TAP_SLOP_PX = 8;

  function getRuleLateralAction_(d, n) {
    var lateral = 'none';
    (d.rules || []).forEach(function (r) {
      if (n >= r.fromNode && n <= r.toNode) lateral = r.lateralAction || 'none';
    });
    return lateral;
  }

  function isEmptyNodeOverride_(ov) {
    if (!ov || typeof ov !== 'object') return true;
    return Object.keys(ov).every(function (k) {
      var v = ov[k];
      return v == null || v === '';
    });
  }

  function applyNodeBranchExtend_(d, n) {
    var pack = resolveNodes_(d);
    var nd = pack.nodes.find(function (x) { return x.node === n; });
    if (!nd || nd.lateralAction === 'extend') return false;
    if (!d.nodeOverrides || typeof d.nodeOverrides !== 'object') d.nodeOverrides = {};
    var nKey = String(n);
    var cur = (d.nodeOverrides[nKey] && typeof d.nodeOverrides[nKey] === 'object')
      ? clone(d.nodeOverrides[nKey])
      : {};
    cur.lateralAction = 'extend';
    d.nodeOverrides[nKey] = cur;
    return true;
  }

  function applyNodeBranchRetract_(d, n) {
    var pack = resolveNodes_(d);
    var nd = pack.nodes.find(function (x) { return x.node === n; });
    if (!nd || nd.lateralAction !== 'extend') return false;
    if (!d.nodeOverrides || typeof d.nodeOverrides !== 'object') d.nodeOverrides = {};
    var nKey = String(n);
    var cur = (d.nodeOverrides[nKey] && typeof d.nodeOverrides[nKey] === 'object')
      ? clone(d.nodeOverrides[nKey])
      : {};
    if (getRuleLateralAction_(d, n) === 'extend') {
      cur.lateralAction = 'stop1';
      d.nodeOverrides[nKey] = cur;
    } else {
      delete cur.lateralAction;
      if (isEmptyNodeOverride_(cur)) delete d.nodeOverrides[nKey];
      else d.nodeOverrides[nKey] = cur;
    }
    return true;
  }

  function clearBranchPreview_(root) {
    var stage = root && root.querySelector('#cdPreviewStage');
    if (!stage) return;
    stage.classList.remove('is-branch-dragging');
    stage.querySelectorAll('.cd-branch-preview').forEach(function (el) {
      if (el.parentNode) el.parentNode.removeChild(el);
    });
  }

  function updateBranchPreview_(root, drag, clientX) {
    var svg = root.querySelector('#cdPreviewStage svg');
    if (!svg || !drag) return;
    var dir = drag.side === 'left' ? -1 : 1;
    var travel = Math.abs(clientX - drag.startX) / Math.max(0.45, state.zoom || 1);
    var stub = Math.max(12, Math.min(56, travel));
    var x2 = drag.extended
      ? (drag.numX + dir * Math.max(8, 48 - stub))
      : (drag.numX + dir * stub);
    var line = svg.querySelector('.cd-branch-preview');
    if (!line) {
      line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('class', 'cd-branch-preview');
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', (state.draft && state.draft.vineColor) || '#6A994E');
      line.setAttribute('stroke-width', '2.6');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('pointer-events', 'none');
      svg.appendChild(line);
    }
    line.setAttribute('x1', String(drag.numX));
    line.setAttribute('y1', String(drag.vy));
    line.setAttribute('x2', String(x2));
    line.setAttribute('y2', String(drag.vy));
  }

  function unbindPreviewNodeDrag_() {
    if (!previewNodeDrag_) return;
    window.removeEventListener('pointermove', previewNodeDrag_.onMove);
    window.removeEventListener('pointerup', previewNodeDrag_.onUp);
    window.removeEventListener('pointercancel', previewNodeDrag_.onCancel);
    previewNodeDrag_ = null;
  }

  function bindPreviewNodeInteractions_(root) {
    var stage = root.querySelector('#cdPreviewStage');
    if (!stage) return;
    stage.querySelectorAll('.cd-node-hit').forEach(function (hit) {
      hit.addEventListener('pointerdown', function (ev) {
        if (ev.button != null && ev.button !== 0) return;
        var n = parseInt(hit.getAttribute('data-cd-node'), 10);
        if (!isFinite(n)) return;
        ev.stopPropagation();
        unbindPreviewNodeDrag_();
        clearBranchPreview_(root);

        var drag = {
          pointerId: ev.pointerId,
          node: n,
          side: hit.getAttribute('data-cd-side') === 'right' ? 'right' : 'left',
          extended: hit.getAttribute('data-cd-extended') === '1',
          numX: parseFloat(hit.getAttribute('data-cd-num-x')) || 0,
          vy: parseFloat(hit.getAttribute('data-cd-vy')) || 0,
          startX: ev.clientX,
          startY: ev.clientY,
          mode: '',
          onMove: null,
          onUp: null,
          onCancel: null
        };

        try { hit.setPointerCapture(ev.pointerId); } catch (eCap) {}

        drag.onMove = function (mv) {
          if (!previewNodeDrag_ || mv.pointerId !== drag.pointerId) return;
          var dx = mv.clientX - drag.startX;
          var dy = mv.clientY - drag.startY;
          if (!drag.mode) {
            if (Math.abs(dy) >= BRANCH_DRAG_START_PX && Math.abs(dy) > Math.abs(dx)) {
              drag.mode = 'scroll';
              return;
            }
            if (Math.abs(dx) >= BRANCH_DRAG_START_PX && Math.abs(dx) >= Math.abs(dy)) {
              drag.mode = 'branch';
              var stageEl = root.querySelector('#cdPreviewStage');
              if (stageEl) stageEl.classList.add('is-branch-dragging');
            }
          }
          if (drag.mode === 'branch') {
            mv.preventDefault();
            updateBranchPreview_(root, drag, mv.clientX);
          }
        };

        drag.onUp = function (up) {
          if (!previewNodeDrag_ || up.pointerId !== drag.pointerId) return;
          var dx = up.clientX - drag.startX;
          var dy = up.clientY - drag.startY;
          var absDx = Math.abs(dx);
          var absDy = Math.abs(dy);
          var mode = drag.mode;
          unbindPreviewNodeDrag_();
          clearBranchPreview_(root);

          if (mode === 'scroll') return;

          if (absDx <= BRANCH_TAP_SLOP_PX && absDy <= BRANCH_TAP_SLOP_PX) {
            state.selectedNode = (state.selectedNode === n) ? null : n;
            renderPreviewOnly_(root);
            return;
          }

          if (absDx >= BRANCH_DRAG_COMMIT_PX && absDx > absDy && state.draft) {
            var outward = drag.side === 'left' ? dx < 0 : dx > 0;
            var changed = false;
            if (outward && !drag.extended) changed = applyNodeBranchExtend_(state.draft, n);
            else if (!outward && drag.extended) changed = applyNodeBranchRetract_(state.draft, n);
            if (changed) {
              state.dirty = true;
              renderPreviewOnly_(root);
            }
          }
        };

        drag.onCancel = function (cancelEv) {
          if (!previewNodeDrag_ || cancelEv.pointerId !== drag.pointerId) return;
          unbindPreviewNodeDrag_();
          clearBranchPreview_(root);
        };

        previewNodeDrag_ = drag;
        window.addEventListener('pointermove', drag.onMove, { passive: false });
        window.addEventListener('pointerup', drag.onUp);
        window.addEventListener('pointercancel', drag.onCancel);
      });
    });
  }

  function renderSelectedNodeBox_(d) {
    if (!state.selectedNode) {
      return '<div class="cd-node-hint">💡 節番号を外側へ横に引っ張ると子づるが伸び、内側へ戻すと仕舞えます。タップで個別設定できます（1〜' + d.totalNodes + '）</div>';
    }
    var n = state.selectedNode;
    var resolved = resolveNodes_(d);
    var nd = resolved.nodes.find(function (x) { return x.node === n; });
    if (!nd) return '';

    return [
      '<div class="cd-node-override-box">',
      '  <div class="cd-node-ov-head">',
      '    <strong>🎯 第' + n + '節（' + (nd.side === 'left' ? '左側' : '右側') + '）の個別設定</strong>',
      '    <button type="button" class="cd-btn cd-btn-ghost cd-btn-xs" id="cdNodeCloseBtn">選択解除</button>',
      '  </div>',
      '  <div class="cd-node-ov-current">現在の適用内容: <b>' + esc(nd.text || '（表記なし）') + '</b></div>',
      '  <div class="cd-node-ov-quick">',
      '    <button type="button" class="cd-btn cd-btn-sm ' + (nd.lateralAction === 'extend' ? 'cd-btn-primary' : 'cd-btn-secondary') + '" data-cd-ov-preset="extend">🌿 子づるを伸ばす</button>',
      '    <button type="button" class="cd-btn cd-btn-sm ' + (nd.lateralAction === 'stop1' ? 'cd-btn-primary' : 'cd-btn-secondary') + '" data-cd-ov-preset="stop1">✂️ 脇芽1節止め</button>',
      '    <button type="button" class="cd-btn cd-btn-sm ' + (nd.lateralAction === 'remove' && nd.fruitAction === 'remove' ? 'cd-btn-primary' : 'cd-btn-secondary') + '" data-cd-ov-preset="remove_all">🧹 実も脇芽も除去</button>',
      '    <button type="button" class="cd-btn cd-btn-sm ' + (nd.pinchMain ? 'cd-btn-primary' : 'cd-btn-secondary') + '" data-cd-ov-preset="pinch">🛑 親づる摘心</button>',
      '  </div>',
      '  <div class="cd-form-row" style="margin-top:8px;">',
      '    <label class="cd-label">この節だけの自由文言（空欄で自動生成）</label>',
      '    <input type="text" id="cdNodeCustomText" class="cd-input" value="' + esc((d.nodeOverrides[String(n)] && d.nodeOverrides[String(n)].customText) || '') + '" placeholder="' + esc(nd.text) + '">',
      '  </div>',
      nd.hasOverride ? '<button type="button" class="cd-btn cd-btn-danger-ghost cd-btn-xs" id="cdNodeResetBtn" style="margin-top:6px;">この節の個別設定を解除（区間ルールに戻す）</button>' : '',
      '</div>'
    ].join('');
  }

  function renderPreviewOnly_(root) {
    var d = state.draft;
    if (!d) return;
    var stage = root.querySelector('#cdPreviewStage');
    var nodeBox = root.querySelector('#cdSelectedNodeMount');
    if (stage) {
      var rendered = renderDiagramSvg_(d, {
        interactive: true,
        selectedNode: state.selectedNode,
        includeHeader: true
      });
      stage.innerHTML = '<div class="cd-svg-frame" style="transform:scale(' + state.zoom + ');transform-origin:top center;">' + rendered.svg + '</div>';
      bindPreviewNodeInteractions_(root);
    }
    if (nodeBox) {
      nodeBox.innerHTML = renderSelectedNodeBox_(d);
      bindNodeOverrideEvents_(root);
    }
    var zoomLabel = root.querySelector('#cdZoomLabel');
    if (zoomLabel) zoomLabel.textContent = Math.round(state.zoom * 100) + '%';
    var dirtyBadge = root.querySelector('#cdDirtyBadge');
    if (dirtyBadge) dirtyBadge.style.display = state.dirty ? 'inline-block' : 'none';
  }

  function bindNodeOverrideEvents_(root) {
    var d = state.draft;
    if (!d || !state.selectedNode) return;
    var nKey = String(state.selectedNode);

    var closeBtn = root.querySelector('#cdNodeCloseBtn');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        state.selectedNode = null;
        renderPreviewOnly_(root);
      });
    }

    var resetBtn = root.querySelector('#cdNodeResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        delete d.nodeOverrides[nKey];
        state.dirty = true;
        renderPreviewOnly_(root);
      });
    }

    root.querySelectorAll('[data-cd-ov-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var preset = btn.getAttribute('data-cd-ov-preset');
        var cur = d.nodeOverrides[nKey] || {};
        if (preset === 'extend') {
          cur.lateralAction = 'extend';
          cur.fruitAction = 'harvest';
          cur.pinchMain = false;
        } else if (preset === 'stop1') {
          cur.lateralAction = 'stop1';
          cur.fruitAction = 'harvest';
          cur.pinchMain = false;
        } else if (preset === 'remove_all') {
          cur.lateralAction = 'remove';
          cur.fruitAction = 'remove';
          cur.pinchMain = false;
        } else if (preset === 'pinch') {
          cur.pinchMain = !cur.pinchMain;
          if (cur.pinchMain) {
            cur.lateralAction = 'none';
            cur.fruitAction = 'harvest';
            cur.pinchLabel = cur.pinchLabel || '摘心する';
          }
        }
        d.nodeOverrides[nKey] = cur;
        state.dirty = true;
        renderPreviewOnly_(root);
      });
    });

    var customEl = root.querySelector('#cdNodeCustomText');
    if (customEl) {
      customEl.addEventListener('input', function () {
        var cur = d.nodeOverrides[nKey] || {};
        cur.customText = customEl.value;
        d.nodeOverrides[nKey] = cur;
        state.dirty = true;
        var stage = root.querySelector('#cdPreviewStage');
        if (stage) {
          var rendered = renderDiagramSvg_(d, { interactive: true, selectedNode: state.selectedNode, includeHeader: true });
          stage.innerHTML = '<div class="cd-svg-frame" style="transform:scale(' + state.zoom + ');transform-origin:top center;">' + rendered.svg + '</div>';
          bindPreviewNodeInteractions_(root);
        }
      });
    }
  }

  function renderEditorView_(root) {
    var d = state.draft;
    if (!d) return;

    var cropOptionsHtml = readCropCandidates_().map(function (c) {
      return '<option value="' + esc(c) + '">';
    }).join('');

    var tplOptionsHtml = '<option value="">テンプレートを選択して適用...</option>' +
      Object.keys(TEMPLATES).map(function (k) {
        return '<option value="' + esc(k) + '">' + esc(TEMPLATES[k].label) + '</option>';
      }).join('');

    var rulesHtml = d.rules.map(function (r, idx) {
      var previewText = buildRuleText_(r);
      var fruitOpts = FRUIT_OPTIONS.map(function (o) {
        return '<option value="' + o.key + '"' + (r.fruitAction === o.key ? ' selected' : '') + '>' + esc(o.label) + '</option>';
      }).join('');
      var latOpts = LATERAL_OPTIONS.map(function (o) {
        return '<option value="' + o.key + '"' + (r.lateralAction === o.key ? ' selected' : '') + '>' + esc(o.label) + '</option>';
      }).join('');
      var dmOpts = DISPLAY_MODE_OPTIONS.map(function (o) {
        return '<option value="' + o.key + '"' + (r.displayMode === o.key ? ' selected' : '') + '>' + esc(o.label) + '</option>';
      }).join('');

      return [
        '<div class="cd-rule-card" data-cd-rule-idx="' + idx + '">',
        '  <div class="cd-rule-head">',
        '    <div class="cd-rule-range">',
        '      <input type="number" min="1" max="' + d.totalNodes + '" class="cd-input cd-num" data-cd-rule-field="fromNode" value="' + r.fromNode + '">',
        '      <span>〜</span>',
        '      <input type="number" min="1" max="' + d.totalNodes + '" class="cd-input cd-num" data-cd-rule-field="toNode" value="' + r.toNode + '">',
        '      <span>節</span>',
        '    </div>',
        '    <div class="cd-rule-btns">',
        idx > 0 ? '<button type="button" class="cd-btn cd-btn-ghost cd-btn-xs" data-cd-rule-move="-1" title="上へ">↑</button>' : '',
        idx < d.rules.length - 1 ? '<button type="button" class="cd-btn cd-btn-ghost cd-btn-xs" data-cd-rule-move="1" title="下へ">↓</button>' : '',
        '      <button type="button" class="cd-btn cd-btn-danger-ghost cd-btn-xs" data-cd-rule-del="' + idx + '">削除</button>',
        '    </div>',
        '  </div>',
        '  <div class="cd-rule-grid">',
        '    <div><label class="cd-label">実の扱い</label><select class="cd-input" data-cd-rule-field="fruitAction">' + fruitOpts + '</select></div>',
        '    <div><label class="cd-label">脇芽（子づる）</label><select class="cd-input" data-cd-rule-field="lateralAction">' + latOpts + '</select></div>',
        '  </div>',
        r.lateralAction === 'extend' ? [
          '<div class="cd-rule-subbox">',
          '  <label class="cd-label">子づるの止め方</label>',
          '  <div class="cd-rule-grid">',
          '    <select class="cd-input" data-cd-rule-field="subVineStop">',
          '      <option value="wire"' + (r.subVineStop === 'wire' ? ' selected' : '') + '>頭上ワイヤーまで伸ばして止める</option>',
          '      <option value="nodes"' + (r.subVineStop === 'nodes' ? ' selected' : '') + '>節数で止める</option>',
          '    </select>',
          r.subVineStop === 'nodes'
            ? '<input type="number" min="1" max="20" class="cd-input" data-cd-rule-field="subVineNodes" value="' + r.subVineNodes + '" title="子づる節数">'
            : '<label class="cd-check"><input type="checkbox" data-cd-rule-field="subVinePinchMark"' + (r.subVinePinchMark !== false ? ' checked' : '') + '> 赤の摘心マーク表示</label>',
          '  </div>',
          '</div>'
        ].join('') : '',
        '  <div class="cd-rule-grid" style="margin-top:6px;">',
        '    <label class="cd-check"><input type="checkbox" data-cd-rule-field="pinchMain"' + (r.pinchMain ? ' checked' : '') + '> この節で親づるを摘心する</label>',
        r.pinchMain ? '<input type="text" class="cd-input" data-cd-rule-field="pinchLabel" value="' + esc(r.pinchLabel || '摘心する') + '" placeholder="摘心ラベル">' : '<span></span>',
        '  </div>',
        '  <div class="cd-rule-grid" style="margin-top:6px;">',
        '    <div><label class="cd-label">表示位置</label><select class="cd-input" data-cd-rule-field="displayMode">' + dmOpts + '</select></div>',
        '    <div><label class="cd-label">文言上書き（空欄で自動）</label><input type="text" class="cd-input" data-cd-rule-field="customText" value="' + esc(r.customText) + '" placeholder="' + esc(previewText) + '"></div>',
        '  </div>',
        '  <div class="cd-rule-preview">表示: ' + esc(previewText || '（なし）') + '</div>',
        '</div>'
      ].join('');
    }).join('');

    var vineSwatches = VINE_COLOR_PRESETS.map(function (p) {
      return '<button type="button" class="cd-swatch' + (d.vineColor === p.color ? ' is-active' : '') + '" style="background:' + p.color + '" data-cd-vine-color="' + p.color + '" title="' + esc(p.label) + '"></button>';
    }).join('');
    var pinchSwatches = PINCH_COLOR_PRESETS.map(function (p) {
      return '<button type="button" class="cd-swatch' + (d.pinchColor === p.color ? ' is-active' : '') + '" style="background:' + p.color + '" data-cd-pinch-color="' + p.color + '" title="' + esc(p.label) + '"></button>';
    }).join('');

    root.innerHTML = [
      '<datalist id="cdCropDatalist">' + cropOptionsHtml + '</datalist>',
      '<div class="cd-header">',
      '  <div class="cd-header-left">',
      '    <button type="button" class="cd-btn cd-btn-ghost-light" id="cdBackListBtn">← 一覧</button>',
      '    <div class="cd-header-title">' + esc(d.title || '栽培指標図') + ' <span id="cdDirtyBadge" class="cd-dirty-badge" style="display:' + (state.dirty ? 'inline-block' : 'none') + '">未保存</span></div>',
      '  </div>',
      '  <div class="cd-header-actions">',
      '    <button type="button" class="cd-btn cd-btn-accent" id="cdSaveBtn"' + (state.saving ? ' disabled' : '') + '>' + (state.saving ? '保存中...' : '💾 保存') + '</button>',
      '    <button type="button" class="cd-btn cd-btn-ghost-light" id="cdPrintBtn">🖨️ 印刷</button>',
      '    <button type="button" class="cd-btn cd-btn-ghost-light" id="cdPngBtn">🖼️ PNG</button>',
      '    <button type="button" class="cd-btn cd-btn-ghost-light" id="cdManualBtn">📘 マニュアル登録</button>',
      '    <button type="button" class="cd-icon-btn" id="cdCloseBtn" aria-label="閉じる">×</button>',
      '  </div>',
      '</div>',
      '<div class="cd-mobile-tabs">',
      '  <button type="button" class="cd-mobile-tab' + (state.mobileTab === 'preview' ? ' is-active' : '') + '" data-cd-mtab="preview">📐 図面プレビュー</button>',
      '  <button type="button" class="cd-mobile-tab' + (state.mobileTab === 'form' ? ' is-active' : '') + '" data-cd-mtab="form">✏️ ルール・文字編集</button>',
      '</div>',
      '<div class="cd-editor-body">',
      '  <div class="cd-preview-pane' + (state.mobileTab === 'preview' ? ' is-mobile-show' : '') + '">',
      '    <div class="cd-preview-toolbar">',
      '      <div class="cd-zoom-group">',
      '        <button type="button" class="cd-btn cd-btn-secondary cd-btn-xs" id="cdZoomOutBtn">－</button>',
      '        <span id="cdZoomLabel" class="cd-zoom-label">' + Math.round(state.zoom * 100) + '%</span>',
      '        <button type="button" class="cd-btn cd-btn-secondary cd-btn-xs" id="cdZoomInBtn">＋</button>',
      '        <button type="button" class="cd-btn cd-btn-secondary cd-btn-xs" id="cdZoomResetBtn">100%</button>',
      '      </div>',
      '      <label class="cd-ori-label">印刷: <select id="cdPrintOriSelect" class="cd-input cd-ori-select">' +
        '<option value="landscape"' + (state.printOrientation === 'landscape' ? ' selected' : '') + '>A4横</option>' +
        '<option value="portrait"' + (state.printOrientation === 'portrait' ? ' selected' : '') + '>A4縦</option>' +
      '</select></label>',
      '    </div>',
      '    <div id="cdSelectedNodeMount"></div>',
      '    <div id="cdPreviewStage" class="cd-preview-stage"></div>',
      '  </div>',
      '  <div class="cd-form-pane' + (state.mobileTab === 'form' ? ' is-mobile-show' : '') + '">',
      '    <div class="cd-section">',
      '      <div class="cd-section-title">📋 テンプレートから読み込み</div>',
      '      <select id="cdTplApplySelect" class="cd-input">' + tplOptionsHtml + '</select>',
      '    </div>',
      '    <div class="cd-section">',
      '      <div class="cd-section-title">🏷️ 基本設定・見た目</div>',
      '      <div class="cd-form-row"><label class="cd-label">タイトル（必須）</label><input type="text" id="cdFieldTitle" class="cd-input" value="' + esc(d.title) + '"></div>',
      '      <div class="cd-rule-grid">',
      '        <div><label class="cd-label">作物名</label><input type="text" id="cdFieldCrop" list="cdCropDatalist" class="cd-input" value="' + esc(d.crop) + '" placeholder="例: きゅうり"></div>',
      '        <div><label class="cd-label">品種・作型</label><input type="text" id="cdFieldVariety" class="cd-input" value="' + esc(d.variety) + '" placeholder="例: 夏秋きゅうり"></div>',
      '      </div>',
      '      <div class="cd-form-row" style="margin-top:6px;"><label class="cd-label">サブタイトル</label><input type="text" id="cdFieldSubtitle" class="cd-input" value="' + esc(d.subtitle) + '" placeholder="例: 親づる15節摘心・子づる4本仕立て"></div>',
      '      <div class="cd-rule-grid" style="margin-top:8px;">',
      '        <div><label class="cd-label">親づる総節数 (4〜30)</label><input type="number" id="cdFieldTotalNodes" min="4" max="30" class="cd-input" value="' + d.totalNodes + '"></div>',
      '        <div><label class="cd-label">1節目の向き</label><select id="cdFieldStartSide" class="cd-input"><option value="left"' + (d.startSide === 'left' ? ' selected' : '') + '>左始まり (1左・2右…)</option><option value="right"' + (d.startSide === 'right' ? ' selected' : '') + '>右始まり (1右・2左…)</option></select></div>',
      '      </div>',
      '      <div class="cd-rule-grid" style="margin-top:8px;">',
      '        <label class="cd-check"><input type="checkbox" id="cdFieldTopWire"' + (d.showTopWire ? ' checked' : '') + '> 頭上ワイヤー線を表示</label>',
      '        <label class="cd-check"><input type="checkbox" id="cdFieldGroundLine"' + (d.showGroundLine ? ' checked' : '') + '> 地表面ラインを表示</label>',
      '      </div>',
      '      <div class="cd-rule-grid" style="margin-top:6px;">',
      '        <input type="text" id="cdFieldTopWireLabel" class="cd-input" value="' + esc(d.topWireLabel) + '" placeholder="ワイヤー名（任意）">',
      '        <input type="text" id="cdFieldGroundLabel" class="cd-input" value="' + esc(d.groundLabel) + '" placeholder="地表面メモ（任意）">',
      '      </div>',
      '      <div class="cd-rule-grid" style="margin-top:8px;">',
      '        <label class="cd-check"><input type="checkbox" id="cdFieldDetailIcons"' + (d.showDetailIcons ? ' checked' : '') + '> 果実・小脇芽アイコン表示</label>',
      '        <label class="cd-check"><input type="checkbox" id="cdFieldLeaderLines"' + (d.showLeaderLines ? ' checked' : '') + '> 右説明への補助線表示</label>',
      '      </div>',
      '      <div class="cd-rule-grid" style="margin-top:8px;">',
      '        <div><label class="cd-label">つるの色</label><div class="cd-swatch-row">' + vineSwatches + '</div></div>',
      '        <div><label class="cd-label">クリップ色</label><div class="cd-swatch-row">' + pinchSwatches + '</div></div>',
      '      </div>',
      '    </div>',
      '    <div class="cd-section">',
      '      <div class="cd-section-head">',
      '        <span class="cd-section-title">✂️ 節ごとの栽培ルール</span>',
      '        <button type="button" class="cd-btn cd-btn-primary cd-btn-xs" id="cdAddRuleBtn">＋ ルール区間を追加</button>',
      '      </div>',
      '      <div class="cd-rules-list">' + rulesHtml + '</div>',
      '    </div>',
      '    <div class="cd-section">',
      '      <div class="cd-section-title">📝 下部補足メモ</div>',
      '      <textarea id="cdFieldMemo" rows="3" class="cd-input" placeholder="追肥タイミングや病害虫の注意点など（図の下に表示）">' + esc(d.footerMemo) + '</textarea>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('');

    renderPreviewOnly_(root);
    bindEditorEvents_(root);
  }

  function bindEditorEvents_(root) {
    var d = state.draft;
    if (!d) return;

    root.querySelector('#cdCloseBtn').addEventListener('click', closeModal_);
    root.querySelector('#cdBackListBtn').addEventListener('click', function () {
      if (state.dirty && !global.confirm('未保存の変更があります。一覧に戻りますか？')) return;
      state.view = 'list';
      state.dirty = false;
      render_();
    });
    root.querySelector('#cdSaveBtn').addEventListener('click', saveDraft_);
    root.querySelector('#cdPrintBtn').addEventListener('click', function () { printDiagram_(d, state.printOrientation); });
    root.querySelector('#cdPngBtn').addEventListener('click', function () { downloadDiagramPng_(d); });
    root.querySelector('#cdManualBtn').addEventListener('click', function () { registerDiagramToManual_(d); });

    root.querySelectorAll('[data-cd-mtab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.mobileTab = btn.getAttribute('data-cd-mtab');
        renderEditorView_(root);
      });
    });

    root.querySelector('#cdZoomOutBtn').addEventListener('click', function () {
      state.zoom = Math.max(0.45, Math.round((state.zoom - 0.15) * 100) / 100);
      renderPreviewOnly_(root);
    });
    root.querySelector('#cdZoomInBtn').addEventListener('click', function () {
      state.zoom = Math.min(2.0, Math.round((state.zoom + 0.15) * 100) / 100);
      renderPreviewOnly_(root);
    });
    root.querySelector('#cdZoomResetBtn').addEventListener('click', function () {
      state.zoom = 1;
      renderPreviewOnly_(root);
    });
    root.querySelector('#cdPrintOriSelect').addEventListener('change', function (e) {
      state.printOrientation = e.target.value === 'portrait' ? 'portrait' : 'landscape';
    });

    var tplSel = root.querySelector('#cdTplApplySelect');
    if (tplSel) {
      tplSel.addEventListener('change', function () {
        var key = tplSel.value;
        if (!key || !TEMPLATES[key]) return;
        if (state.dirty && !global.confirm('現在の編集内容をテンプレートで上書きしますか？')) {
          tplSel.value = '';
          return;
        }
        var keepId = d.id;
        var keepKey = d.settingKey;
        var keepCreated = d.createdAt;
        var fresh = createDiagramFromTemplate_(key);
        fresh.id = keepId;
        fresh.settingKey = keepKey;
        fresh.createdAt = keepCreated;
        state.draft = fresh;
        state.dirty = true;
        state.selectedNode = null;
        renderEditorView_(root);
        toast('テンプレートを適用しました');
      });
    }

    function bindText(id, prop, reRenderFull) {
      var el = root.querySelector('#' + id);
      if (!el) return;
      el.addEventListener('input', function () {
        d[prop] = el.value;
        state.dirty = true;
        if (reRenderFull) renderEditorView_(root);
        else renderPreviewOnly_(root);
      });
    }
    bindText('cdFieldTitle', 'title');
    bindText('cdFieldCrop', 'crop');
    bindText('cdFieldVariety', 'variety');
    bindText('cdFieldSubtitle', 'subtitle');
    bindText('cdFieldTopWireLabel', 'topWireLabel');
    bindText('cdFieldGroundLabel', 'groundLabel');
    bindText('cdFieldMemo', 'footerMemo');

    var tnEl = root.querySelector('#cdFieldTotalNodes');
    if (tnEl) {
      tnEl.addEventListener('change', function () {
        var val = parseInt(tnEl.value, 10);
        if (!isFinite(val)) val = 15;
        val = Math.max(4, Math.min(30, val));
        d.totalNodes = val;
        tnEl.value = String(val);
        if (state.selectedNode && state.selectedNode > val) state.selectedNode = null;
        state.dirty = true;
        renderEditorView_(root);
      });
    }

    var ssEl = root.querySelector('#cdFieldStartSide');
    if (ssEl) {
      ssEl.addEventListener('change', function () {
        d.startSide = ssEl.value === 'right' ? 'right' : 'left';
        state.dirty = true;
        renderPreviewOnly_(root);
      });
    }

    function bindCheck(id, prop) {
      var el = root.querySelector('#' + id);
      if (!el) return;
      el.addEventListener('change', function () {
        d[prop] = !!el.checked;
        state.dirty = true;
        renderPreviewOnly_(root);
      });
    }
    bindCheck('cdFieldTopWire', 'showTopWire');
    bindCheck('cdFieldGroundLine', 'showGroundLine');
    bindCheck('cdFieldDetailIcons', 'showDetailIcons');
    bindCheck('cdFieldLeaderLines', 'showLeaderLines');

    root.querySelectorAll('[data-cd-vine-color]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        d.vineColor = btn.getAttribute('data-cd-vine-color');
        state.dirty = true;
        renderEditorView_(root);
      });
    });
    root.querySelectorAll('[data-cd-pinch-color]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        d.pinchColor = btn.getAttribute('data-cd-pinch-color');
        state.dirty = true;
        renderEditorView_(root);
      });
    });

    var addRuleBtn = root.querySelector('#cdAddRuleBtn');
    if (addRuleBtn) {
      addRuleBtn.addEventListener('click', function () {
        var lastTo = d.rules.length ? d.rules[d.rules.length - 1].toNode : 0;
        var nextFrom = Math.min(d.totalNodes, lastTo + 1);
        d.rules.push(normalizeRule_({
          fromNode: nextFrom,
          toNode: d.totalNodes,
          fruitAction: 'harvest',
          lateralAction: 'stop1'
        }, d.rules.length));
        state.dirty = true;
        renderEditorView_(root);
      });
    }

    root.querySelectorAll('.cd-rule-card').forEach(function (card) {
      var idx = parseInt(card.getAttribute('data-cd-rule-idx'), 10);
      var rule = d.rules[idx];
      if (!rule) return;

      card.querySelectorAll('[data-cd-rule-field]').forEach(function (input) {
        var field = input.getAttribute('data-cd-rule-field');
        var evtName = (input.tagName === 'SELECT' || input.type === 'checkbox') ? 'change' : 'input';
        input.addEventListener(evtName, function () {
          if (input.type === 'checkbox') {
            rule[field] = !!input.checked;
            state.dirty = true;
            renderEditorView_(root);
            return;
          }
          if (field === 'fromNode' || field === 'toNode' || field === 'subVineNodes') {
            var numVal = parseInt(input.value, 10);
            if (isFinite(numVal)) {
              rule[field] = Math.max(1, Math.min(30, numVal));
              if (field === 'fromNode' && rule.toNode < rule.fromNode) rule.toNode = rule.fromNode;
            }
          } else {
            rule[field] = input.value;
          }
          state.dirty = true;
          if (input.tagName === 'SELECT') {
            renderEditorView_(root);
          } else {
            var pv = card.querySelector('.cd-rule-preview');
            if (pv) pv.textContent = '表示: ' + (buildRuleText_(rule) || '（なし）');
            renderPreviewOnly_(root);
          }
        });
      });

      card.querySelectorAll('[data-cd-rule-move]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var dir = parseInt(btn.getAttribute('data-cd-rule-move'), 10);
          var swapIdx = idx + dir;
          if (swapIdx >= 0 && swapIdx < d.rules.length) {
            var tmp = d.rules[idx];
            d.rules[idx] = d.rules[swapIdx];
            d.rules[swapIdx] = tmp;
            state.dirty = true;
            renderEditorView_(root);
          }
        });
      });

      var delBtn = card.querySelector('[data-cd-rule-del]');
      if (delBtn) {
        delBtn.addEventListener('click', function () {
          if (d.rules.length <= 1) {
            toast('ルールは最低1件必要です', true);
            return;
          }
          d.rules.splice(idx, 1);
          state.dirty = true;
          renderEditorView_(root);
        });
      }
    });
  }

  function render_() {
    var root = ensureModal_();
    if (!state.open) return;
    if (state.view === 'editor' && state.draft) {
      renderEditorView_(root);
    } else {
      renderListView_(root);
    }
  }

  async function openCultivationDiagramModal(opts) {
    opts = opts || {};
    var root = ensureModal_();
    state.open = true;
    state.view = opts.template ? 'editor' : 'list';
    if (opts.template) {
      state.draft = createDiagramFromTemplate_(opts.template);
      state.dirty = true;
    }
    root.classList.add('is-open');
    lockBody_(true);
    render_();
    await loadDiagrams_(state.view === 'list');
  }

  global.CultivationDiagramUI = {
    open: openCultivationDiagramModal,
    close: closeModal_,
    renderSvg: renderDiagramSvg_,
    resolveNodes: resolveNodes_,
    buildRuleText: buildRuleText_,
    templates: TEMPLATES
  };
  global.openCultivationDiagramModal = openCultivationDiagramModal;
})(typeof window !== 'undefined' ? window : this);
