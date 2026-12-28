/**
 * Google Find Hub 連携・資産位置マップ表示モジュール（schedule.html / worker.html / admin.html 共通）
 * - 車両・農機・道具・資材と Find Hub タグを紐付けて Google Maps に表示
 * - Webhook 自動同期設定（Edge Function: find-hub-sync）と手動/GPS/地図タップ更新に対応
 * - 初期表示はデフォルト ON（任意で OFF 切替・状態保存可）、バッテリー残量可視化対応
 */
(function (global) {
  'use strict';

  var STORAGE_ACTIVE_KEY = 'passionMapFindHubLayerActive';
  var POLL_INTERVAL_MS = 20000;
  var STALE_THRESHOLD_MS = 24 * 60 * 60 * 1000;
  var DEFAULT_FIND_URL = 'https://www.google.com/android/find/';

  var CATEGORY_META = {
    all: { key: 'all', label: 'すべて', emoji: '📡', color: '#0f766e', bg: '#CCFBF1', ink: '#0f766e', border: '#0d9488' },
    vehicle: { key: 'vehicle', label: '車両', emoji: '🛻', color: '#1565C0', bg: '#E3F2FD', ink: '#0D47A1', border: '#1565C0' },
    machine: { key: 'machine', label: '農機', emoji: '🚜', color: '#E65100', bg: '#FFF3E0', ink: '#BF360C', border: '#E65100' },
    tool: { key: 'tool', label: '道具', emoji: '🔧', color: '#6A1B9A', bg: '#F3E5F5', ink: '#4A148C', border: '#6A1B9A' },
    material: { key: 'material', label: '資材', emoji: '📦', color: '#2E7D32', bg: '#E8F5E9', ink: '#1B5E20', border: '#2E7D32' },
    unlinked: { key: 'unlinked', label: '未紐付', emoji: '🏷️', color: '#546E7A', bg: '#ECEFF1', ink: '#1E293B', border: '#475569' }
  };

  var CATEGORY_COLOR_PRESETS = [
    { color: '#0284c7', bg: '#e0f2fe', ink: '#075985', border: '#0284c7', name: 'ブルー' },
    { color: '#16a34a', bg: '#dcfce7', ink: '#166534', border: '#16a34a', name: 'グリーン' },
    { color: '#ea580c', bg: '#ffedd5', ink: '#9a3412', border: '#ea580c', name: 'オレンジ' },
    { color: '#7c3aed', bg: '#ede9fe', ink: '#5b21b6', border: '#7c3aed', name: 'パープル' },
    { color: '#db2777', bg: '#fce7f3', ink: '#9d174d', border: '#db2777', name: 'ピンク' },
    { color: '#0d9488', bg: '#ccfbf1', ink: '#115e59', border: '#0d9488', name: 'ティール' },
    { color: '#dc2626', bg: '#fee2e2', ink: '#991b1b', border: '#dc2626', name: 'レッド' },
    { color: '#475569', bg: '#f1f5f9', ink: '#1e293b', border: '#475569', name: 'グレー' }
  ];

  var CUSTOM_SVG_ICONS = {
    'svg:dolly': {
      label: '手押し台車',
      fallback: '🛒',
      svgBody:
        '<path d="M3.5 5.2h2.2l1.1 8.8" fill="none" stroke="#334155" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<rect x="5.2" y="13.4" width="15.8" height="3.2" rx="1.2" fill="#2563eb" stroke="#1e3a8a" stroke-width="0.9"/>' +
        '<circle cx="8.5" cy="18.8" r="2.3" fill="#1e293b"/><circle cx="8.5" cy="18.8" r="0.9" fill="#e2e8f0"/>' +
        '<circle cx="18" cy="18.8" r="2.3" fill="#1e293b"/><circle cx="18" cy="18.8" r="0.9" fill="#e2e8f0"/>'
    },
    'svg:cartbox': {
      label: 'コンテナ台車',
      fallback: '🛒',
      svgBody:
        '<path d="M3.2 5.2h2.2l1.1 9" fill="none" stroke="#334155" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<rect x="8" y="6.6" width="11.5" height="7" rx="1.2" fill="#f59e0b" stroke="#b45309" stroke-width="1"/>' +
        '<line x1="8.6" y1="10.1" x2="18.9" y2="10.1" stroke="#fef3c7" stroke-width="1.1"/>' +
        '<rect x="5.2" y="13.6" width="15.8" height="3" rx="1.1" fill="#2563eb" stroke="#1e3a8a" stroke-width="0.9"/>' +
        '<circle cx="8.5" cy="18.8" r="2.2" fill="#1e293b"/><circle cx="8.5" cy="18.8" r="0.85" fill="#e2e8f0"/>' +
        '<circle cx="18" cy="18.8" r="2.2" fill="#1e293b"/><circle cx="18" cy="18.8" r="0.85" fill="#e2e8f0"/>'
    },
    'svg:barrow': {
      label: '一輪車（ネコ車）',
      fallback: '🛒',
      svgBody:
        '<path d="M2.8 7l4.2 1.2 4.5 6.8" fill="none" stroke="#334155" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<path d="M9.5 13l-1.3 4.8h2" fill="none" stroke="#334155" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<path d="M6.8 7.7h13.5l-2.4 6.2H9.2z" fill="#16a34a" stroke="#14532d" stroke-width="1.1" stroke-linejoin="round"/>' +
        '<line x1="15.5" y1="13.7" x2="18.2" y2="16.3" stroke="#334155" stroke-width="1.8" stroke-linecap="round"/>' +
        '<circle cx="18.4" cy="16.3" r="2.9" fill="#1e293b"/><circle cx="18.4" cy="16.3" r="1.1" fill="#e2e8f0"/>'
    }
  };

  var ICON_PRESETS = [
    '🛻', '🚗', '🚚', '🚙', '🛵', '🚜', 'svg:dolly', 'svg:cartbox', 'svg:barrow', '🛒',
    '🌾', '🧺', '🔧', '🪛', '🪚', '⛏️', '🧰', '✂️',
    '📦', '🪣', '🧯', '⛽', '🔋', '💧', '📱', '🎒', '🔑', '🏠', '⭐', '❤️', '🔴', '🔵', '🟢', '🟡'
  ];
  var ICON_MAX_LEN = 16;
  var FIT_MAX_ZOOM = 16;
  var LIST_FOCUS_MIN_ZOOM = 18;
  var TAG_LIST_MAX_HEIGHT_PX = 380;
  var SIDE_BUTTONS_WIDTH_PX = 64;
  var PIN_TO_CARD_GAP_PX = 57;
  var PIN_LABEL_SPACE_PX = 40;
  var HISTORY_FIT_MAX_ZOOM = 17;
  var COARSE_ACCURACY_M = 100;
  var ACCURACY_CIRCLE_MAX_M = 2000;
  var GPS_CORRECTION_MAX_ACCURACY_M = 30;
  var MANUAL_SOURCES = ['manual', 'map_tap', 'browser_gps'];
  var HISTORY_MAX_LABELED_PINS_PER_TRACKER = 36;
  var HISTORY_PALETTE = [
    '#0284c7', '#e11d48', '#16a34a', '#9333ea',
    '#ea580c', '#0d9488', '#ca8a04', '#4f46e5'
  ];

  var state_ = {
    active: false,
    barVisible: false,
    loading: false,
    loadedOnce: false,
    filterType: 'all',
    filterMenuOpen: false,
    listMenuOpen: false,
    fitIdleListener: null,
    listFocusId: '',
    listCardMaxHeight: '',
    trackers: [],
    categories: [],
    catEditingKey: '',
    catDraft: null,
    webhookConfig: {
      hasToken: false,
      tokenPrefix: '',
      webhookEnabled: false,
      lastWebhookAt: '',
      lastWebhookSource: '',
      lastWebhookCount: 0,
      historyEnabled: true,
      historyIntervalMinutes: 3,
      historyMinDistanceM: 15
    },
    assets: {
      vehicle: [],
      machine: [],
      tool: [],
      material: []
    },
    webhookUrl: '',
    supabaseUrl: '',
    isAdmin: false,
    findInUse: false,
    availabilityReady: false,
    assetsLoaded: false,
    revealedToken: '',
    testTokenInput: '',
    testResult: null,
    markers: [],
    markerById: {},
    infoWindow: null,
    accuracyCircle: null,
    selectedId: '',
    historyOpen: false,
    historyLoading: false,
    historyTrackerId: 'ALL',
    historyDate: '',
    historyRangeDays: 1,
    historyPoints: [],
    historyOverlays: [],
    historyInfoWindow: null,
    pollTimer: null,
    lastRefreshAt: 0,
    visibilityListenerBound: false,
    lastTrackerSignature: '',
    pickListener: null,
    pickContext: null,
    modalTab: 'list',
    modalFilterType: 'all',
    modalQuery: '',
    editingId: '',
    formOpen: false,
    formDraft: null,
    toastTimer: null,
    barObserverBound: false
  };

  function escHtml_(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast_(msg, kind) {
    if (typeof global.showMapSyncToast === 'function') {
      global.showMapSyncToast(msg, kind || 'info');
      return;
    }
    if (typeof document === 'undefined' || !document.body) {
      try { console.log('[FindHub]', msg); } catch (e) {}
      return;
    }
    var toast = document.getElementById('findHubToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'findHubToast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }
    var k = (kind === 'success' || kind === 'ok') ? 'success' : (kind === 'error' ? 'error' : 'info');
    toast.className = 'fh-toast is-' + k + ' is-visible';
    toast.textContent = String(msg || '');
    if (state_.toastTimer) clearTimeout(state_.toastTimer);
    state_.toastTimer = setTimeout(function () {
      var el = document.getElementById('findHubToast');
      if (el) el.classList.remove('is-visible');
    }, 2800);
  }

  function getBatteryMeta_(battery) {
    if (battery == null || battery === '' || !isFinite(Number(battery))) {
      return {
        hasValue: false,
        pct: null,
        level: 'unknown',
        icon: '🔋',
        text: '未取得',
        shortText: '',
        barColor: '#94a3b8'
      };
    }
    var pct = Math.max(0, Math.min(100, Math.round(Number(battery))));
    if (pct <= 20) {
      return {
        hasValue: true,
        pct: pct,
        level: 'low',
        icon: '🪫',
        text: pct + '%（残量低下）',
        shortText: '🪫' + pct + '%',
        barColor: '#ef4444'
      };
    }
    if (pct <= 50) {
      return {
        hasValue: true,
        pct: pct,
        level: 'mid',
        icon: '🔋',
        text: pct + '%',
        shortText: '🔋' + pct + '%',
        barColor: '#f59e0b'
      };
    }
    return {
      hasValue: true,
      pct: pct,
      level: 'high',
      icon: '🔋',
      text: pct + '%',
      shortText: '🔋' + pct + '%',
      barColor: '#22c55e'
    };
  }

  function buildBatteryPillHtml_(battery) {
    var b = getBatteryMeta_(battery);
    if (!b.hasValue) {
      return '<span class="fh-batt-pill fh-batt-unknown">🔋 未取得</span>';
    }
    return '<span class="fh-batt-pill fh-batt-' + b.level + '">' +
      '<span class="fh-batt-bar" aria-hidden="true"><span class="fh-batt-fill" style="width:' + b.pct + '%;"></span></span>' +
      b.icon + ' ' + escHtml_(b.text) +
      '</span>';
  }

  function findNearestFieldName_(lat, lng) {
    if (typeof global.schedFindNearestFieldName_ === 'function') {
      try { return global.schedFindNearestFieldName_(lat, lng) || ''; } catch (e) {}
    }
    try {
      var polys = global.loadedPolygons;
      if (!polys || typeof polys !== 'object') return '';
      var nLat = Number(lat);
      var nLng = Number(lng);
      if (!isFinite(nLat) || !isFinite(nLng)) return '';
      var cosLat = Math.cos(nLat * Math.PI / 180);
      var best = '';
      var bestDist = Infinity;
      Object.keys(polys).forEach(function (id) {
        var p = polys[id];
        if (!p || p.isMarker || !p.name) return;
        var cLat = null;
        var cLng = null;
        var pts = Array.isArray(p.coords) && p.coords.length ? p.coords : null;
        if (!pts && p.polygon && typeof p.polygon.getPath === 'function') {
          try {
            var path = p.polygon.getPath();
            if (path && typeof path.getArray === 'function') pts = path.getArray();
          } catch (e2) {}
        }
        if (pts && pts.length) {
          var sumLat = 0;
          var sumLng = 0;
          var n = 0;
          pts.forEach(function (pt) {
            if (!pt) return;
            var la = typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat);
            var ln = typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng);
            if (!isFinite(la) || !isFinite(ln)) return;
            sumLat += la;
            sumLng += ln;
            n++;
          });
          if (n > 0) {
            cLat = sumLat / n;
            cLng = sumLng / n;
          }
        } else if (p.lat != null && p.lng != null) {
          cLat = Number(p.lat);
          cLng = Number(p.lng);
        }
        if (!isFinite(cLat) || !isFinite(cLng)) return;
        var d = (cLat - nLat) * (cLat - nLat) + ((cLng - nLng) * cosLat) * ((cLng - nLng) * cosLat);
        if (d < bestDist) {
          bestDist = d;
          best = String(p.name);
        }
      });
      return best;
    } catch (e) {
      return '';
    }
  }

  function resolveMainGoogleMap_() {
    var m = global.map;
    if (m && typeof m.getCenter === 'function' && typeof m.setCenter === 'function') {
      return m;
    }
    return null;
  }

  function isValidCoords_(lat, lng) {
    var nLat = Number(lat);
    var nLng = Number(lng);
    if (lat == null || lng == null || lat === '' || lng === '') return false;
    if (!isFinite(nLat) || !isFinite(nLng)) return false;
    if (nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) return false;
    if (nLat === 0 && nLng === 0) return false;
    return true;
  }

  function getKnownAccuracy_(v) {
    var n = Number(v);
    return v != null && v !== '' && isFinite(n) && n > 0 ? n : null;
  }

  function formatMeters_(m) {
    return m >= 1000 ? (Math.round(m / 100) / 10) + 'km' : Math.round(m) + 'm';
  }

  /**
   * 表示中の位置の状態
   * anchor: 補正位置を表示中 / away: 補正はあるが離れている / held: 粗い測位を避けて前の位置を保持
   */
  function getPositionInfo_(t) {
    var acc = getKnownAccuracy_(t.accuracy);
    var hasAnchor = isValidCoords_(t.anchorLat, t.anchorLng);
    var showingAnchor = hasAnchor && Number(t.lat) === Number(t.anchorLat) && Number(t.lng) === Number(t.anchorLng);
    var isManual = MANUAL_SOURCES.indexOf(t.source) >= 0;
    var hasRaw = isValidCoords_(t.rawLat, t.rawLng);
    var rawDiffers = hasRaw && (Number(t.rawLat) !== Number(t.lat) || Number(t.rawLng) !== Number(t.lng));
    return {
      mode: showingAnchor ? 'anchor' : (rawDiffers && !isManual ? 'held' : (hasAnchor ? 'away' : 'raw')),
      hasAnchor: hasAnchor,
      accuracy: acc,
      coarse: !showingAnchor && !isManual && (acc == null || acc >= COARSE_ACCURACY_M),
      rawDistanceM: rawDiffers ? calcDistanceM_(Number(t.lat), Number(t.lng), Number(t.rawLat), Number(t.rawLng)) : 0,
      hasRaw: hasRaw,
      rawAccuracy: getKnownAccuracy_(t.rawAccuracy)
    };
  }

  function buildPositionNoteHtml_(t, pos) {
    if (pos.mode === 'raw') return '';
    var rawText = '';
    if (pos.hasRaw) {
      var rawUrl = 'https://www.google.com/maps/search/?api=1&query=' +
        encodeURIComponent(Number(t.rawLat).toFixed(6) + ',' + Number(t.rawLng).toFixed(6));
      rawText = '<br>Googleの測位: ' +
        (pos.rawDistanceM >= 1 ? formatMeters_(pos.rawDistanceM) + '離れた位置' : '表示位置と同じ') +
        '（誤差 ' + (pos.rawAccuracy != null ? '約' + formatMeters_(pos.rawAccuracy) : '不明') + '） ' +
        '<a href="' + escHtml_(rawUrl) + '" target="_blank" rel="noopener">地図で確認</a>';
    }
    if (pos.mode === 'anchor') {
      return '<div class="fh-iw-note is-anchor"><b>📌 補正位置を表示中</b><br>この近くでの小さな移動は地図に反映されません。' + rawText + '</div>';
    }
    if (pos.mode === 'held') {
      return '<div class="fh-iw-note"><b>前回の位置を表示中</b><br>最新の測位は誤差が大きいため、位置を変えていません。' + rawText + '</div>';
    }
    return '<div class="fh-iw-note"><b>測位した位置を表示中</b><br>登録済みの補正位置から離れています。</div>';
  }

  function parseCoordsFromInput_(raw) {
    var text = String(raw || '').trim();
    if (!text) return null;

    var patterns = [
      /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
      /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
      /[?&](?:q|query|ll|center)=(-?\d+(?:\.\d+)?)(?:%2C|,)\s*(-?\d+(?:\.\d+)?)/i,
      /(-?\d{1,2}\.\d+)\s*[,、\s]\s*(-?\d{1,3}\.\d+)/
    ];

    for (var i = 0; i < patterns.length; i++) {
      var m = text.match(patterns[i]);
      if (m) {
        var lat = Number(m[1]);
        var lng = Number(m[2]);
        if (isValidCoords_(lat, lng)) {
          return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
        }
      }
    }
    return null;
  }

  function formatRelativeAndAbsTime_(isoStr) {
    var raw = String(isoStr || '').trim();
    if (!raw) return { rel: '未計測', abs: '-', stale: true };
    var ms = Date.parse(raw);
    if (!isFinite(ms)) return { rel: raw, abs: raw, stale: true };
    var diff = Date.now() - ms;
    var stale = diff > STALE_THRESHOLD_MS;
    var rel = '';
    if (diff < 60000) rel = 'たった今';
    else if (diff < 3600000) rel = Math.floor(diff / 60000) + '分前';
    else if (diff < 86400000) rel = Math.floor(diff / 3600000) + '時間前';
    else rel = Math.floor(diff / 86400000) + '日前';

    var jst = new Date(ms + 9 * 3600 * 1000);
    var mm = String(jst.getUTCMonth() + 1).padStart(2, '0');
    var dd = String(jst.getUTCDate()).padStart(2, '0');
    var hh = String(jst.getUTCHours()).padStart(2, '0');
    var mi = String(jst.getUTCMinutes()).padStart(2, '0');
    return { rel: rel, abs: mm + '/' + dd + ' ' + hh + ':' + mi, stale: stale };
  }

  function findAssetRecord_(assetType, assetId) {
    if (!assetType || !assetId || assetType === 'unlinked') return null;
    var list = state_.assets[assetType];
    if (!Array.isArray(list)) return null;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].id) === String(assetId)) return list[i];
    }
    return null;
  }

  function isHttpPhotoUrl_(url) {
    return /^https?:\/\//i.test(String(url || '').trim());
  }

  function isPreviewPhotoUrl_(url) {
    var s = String(url || '').trim();
    return isHttpPhotoUrl_(s) || s.indexOf('data:image/') === 0;
  }

  function getAssetPhotoUrl_(assetType, assetId) {
    var asset = findAssetRecord_(assetType, assetId);
    return (asset && isHttpPhotoUrl_(asset.photo)) ? String(asset.photo).trim() : '';
  }

  function getTrackerPhotoUrl_(t) {
    if (t && isHttpPhotoUrl_(t.photo)) return String(t.photo).trim();
    return getAssetPhotoUrl_(t && t.assetType, t && t.assetId);
  }

  function getDraftOwnPhotoUrl_(d) {
    if (!d || d.clearPhoto) return '';
    if (isPreviewPhotoUrl_(d.photoPreview)) return String(d.photoPreview).trim();
    if (isHttpPhotoUrl_(d.photo)) return String(d.photo).trim();
    return '';
  }

  function getDraftPreviewPhotoUrl_(d) {
    return getDraftOwnPhotoUrl_(d) || getAssetPhotoUrl_(d && d.assetType, d && d.assetId);
  }

  function readPhotoFileAsDataUrl_(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        reject(new Error('写真ファイルがありません'));
        return;
      }
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(reader.error || new Error('写真の読み込みに失敗しました')); };
      reader.readAsDataURL(file);
    });
  }

  function isBuiltinAssetType_(assetType) {
    return assetType === 'vehicle' || assetType === 'machine' || assetType === 'tool' || assetType === 'material';
  }

  function resolveCategoryColorStyle_(hex) {
    var norm = String(hex || '').trim().toLowerCase();
    for (var i = 0; i < CATEGORY_COLOR_PRESETS.length; i++) {
      if (CATEGORY_COLOR_PRESETS[i].color === norm) return CATEGORY_COLOR_PRESETS[i];
    }
    var c = /^#[0-9a-f]{6}$/i.test(norm) ? norm : '#0284c7';
    return { color: c, bg: c + '1f', ink: c, border: c };
  }

  function getCategoryMeta_(assetType) {
    if (CATEGORY_META[assetType]) return CATEGORY_META[assetType];
    if (assetType && Array.isArray(state_.categories)) {
      for (var i = 0; i < state_.categories.length; i++) {
        var c = state_.categories[i];
        if (c && c.key === assetType) {
          var st = resolveCategoryColorStyle_(c.color);
          return {
            key: c.key,
            label: c.label || c.key,
            emoji: c.emoji || '🏷️',
            color: st.color,
            bg: st.bg,
            ink: st.ink,
            border: st.border,
            isCustom: true
          };
        }
      }
    }
    return CATEGORY_META.unlinked;
  }

  function getOrderedCategoryKeys_() {
    var keys = ['all', 'vehicle', 'machine', 'tool', 'material'];
    if (Array.isArray(state_.categories)) {
      state_.categories.forEach(function (c) {
        if (c && c.key && keys.indexOf(c.key) < 0) keys.push(c.key);
      });
    }
    keys.push('unlinked');
    return keys;
  }

  function buildCategoryBadgeHtml_(assetType) {
    var meta = getCategoryMeta_(assetType);
    if (meta.isCustom) {
      return '<span class="fh-iw-badge" style="background:' + escHtml_(meta.bg) + ';color:' + escHtml_(meta.ink) + ';border:1px solid ' + escHtml_(meta.border) + ';">' +
        escHtml_(meta.emoji) + ' ' + escHtml_(meta.label) +
      '</span>';
    }
    return '<span class="fh-iw-badge fh-badge-' + escHtml_(meta.key || 'unlinked') + '">' +
      meta.emoji + ' ' + escHtml_(meta.label) +
    '</span>';
  }

  function getDisplayTitle_(t) {
    if (!t) return '';
    return String(t.assetName || t.findDeviceName || t.findDeviceId || 'タグ').trim();
  }

  function getTrackerIcon_(t) {
    var custom = t && t.icon ? String(t.icon).trim() : '';
    return custom || getCategoryMeta_(t && t.assetType).emoji;
  }

  function getCustomSvgIcon_(iconVal) {
    var key = String(iconVal || '').trim();
    if (!key || !Object.prototype.hasOwnProperty.call(CUSTOM_SVG_ICONS, key)) return null;
    return CUSTOM_SVG_ICONS[key];
  }

  function renderIconHtml_(iconVal, cls) {
    var spec = getCustomSvgIcon_(iconVal);
    if (spec) {
      var className = 'fh-icon-svg' + (cls ? (' ' + cls) : '');
      return '<svg class="' + escHtml_(className) + '" viewBox="0 0 24 24" aria-label="' +
        escHtml_(spec.label) + '" role="img">' + spec.svgBody + '</svg>';
    }
    return escHtml_(iconVal || '');
  }

  function getIconPlainText_(iconVal) {
    var spec = getCustomSvgIcon_(iconVal);
    if (spec) return spec.fallback || '🛒';
    return String(iconVal || '');
  }

  function isWorkerPage_() {
    return !!document.querySelector('.fh-top-btn-worker');
  }

  function buildPinIcon_(assetType, stale, selected, battery, iconText) {
    var meta = getCategoryMeta_(assetType);
    var rawIcon = iconText || meta.emoji;
    var customSvg = getCustomSvgIcon_(rawIcon);
    var centerGlyph = customSvg
      ? '<g transform="translate(17.8,13.8) scale(0.85)">' + customSvg.svgBody + '</g>'
      : '<text x="28" y="24" dominant-baseline="central" text-anchor="middle" font-size="18">' + escHtml_(rawIcon) + '</text>';
    var dotColor = stale ? '#f59e0b' : '#22c55e';
    var batt = getBatteryMeta_(battery);
    var pinPath = 'M28 5C17 5 8 13.8 8 24.5c0 13.5 17.2 28.5 18.9 30a1.7 1.7 0 0 0 2.2 0C30.8 53 48 38 48 24.5 48 13.8 39 5 28 5z';
    var selectedRing = selected
      ? '<path d="' + pinPath + '" fill="none" stroke="#FFEB3B" stroke-width="9" stroke-linejoin="round"/>'
      : '';
    var battSvg = '';
    if (batt.hasValue) {
      var fillW = Math.max(1.5, Math.round((batt.pct / 100) * 12 * 10) / 10);
      battSvg =
        '<g aria-hidden="true">' +
          '<rect x="2" y="3" width="16" height="9.5" rx="2.2" fill="#0f172a" stroke="#ffffff" stroke-width="1.6"/>' +
          '<rect x="18.2" y="5.5" width="2" height="4.5" rx="0.8" fill="#ffffff"/>' +
          '<rect x="4" y="4.8" width="' + fillW + '" height="5.9" rx="1" fill="' + batt.barColor + '"/>' +
        '</g>';
    }
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="66" viewBox="0 0 56 66">' +
      '<ellipse cx="28" cy="60" rx="11" ry="4" fill="rgba(15,23,42,0.42)"/>' +
      selectedRing +
      '<path d="' + pinPath + '" fill="none" stroke="rgba(15,23,42,0.55)" stroke-width="6" stroke-linejoin="round"/>' +
      '<path d="' + pinPath + '" fill="' + meta.color + '" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>' +
      '<circle cx="28" cy="24" r="13.5" fill="#ffffff"/>' +
      centerGlyph +
      '<circle cx="42" cy="11" r="5.5" fill="' + dotColor + '" stroke="#ffffff" stroke-width="2"/>' +
      battSvg +
      '</svg>';
    return {
      url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
      scaledSize: new global.google.maps.Size(46, 54),
      // ピン先端（SVG の y=55 付近）を 46x54 に縮小した位置。下の余白は影
      anchor: new global.google.maps.Point(23, 45),
      labelOrigin: new global.google.maps.Point(23, 66)
    };
  }

  function buildMarkerLabel_(tracker, timeInfo, selected) {
    var catKey = CATEGORY_META[tracker.assetType] ? tracker.assetType : 'unlinked';
    var meta = getCategoryMeta_(catKey);
    var batt = getBatteryMeta_(tracker.battery);
    var labelText = getDisplayTitle_(tracker);
    var maxLen = batt.hasValue ? 14 : 16;
    if (labelText.length > maxLen) labelText = labelText.slice(0, maxLen - 1) + '…';
    if (batt.hasValue) {
      labelText += ' ' + batt.shortText;
    }
    var pos = getPositionInfo_(tracker);
    if (pos.coarse) {
      labelText += pos.accuracy != null ? ' ±' + formatMeters_(pos.accuracy) : ' 誤差不明';
    }
    return {
      text: labelText,
      color: selected ? '#ffffff' : (batt.level === 'low' ? '#b91c1c' : meta.ink),
      fontSize: '12px',
      fontWeight: 'bold',
      className: 'fh-map-label fh-map-label-' + catKey +
        (timeInfo && timeInfo.stale ? ' is-stale' : '') +
        (batt.level === 'low' ? ' is-low-battery' : '') +
        (selected ? ' is-selected' : '')
    };
  }

  function syncMarkerSelection_() {
    state_.markers.forEach(function (marker) {
      var t = marker && marker._fhTracker;
      if (!t) return;
      var timeInfo = formatRelativeAndAbsTime_(t.lastSeenAt || t.lastSyncedAt);
      var isSelected = state_.selectedId === t.id;
      try { marker.setIcon(buildPinIcon_(t.assetType, timeInfo.stale, isSelected, t.battery, getTrackerIcon_(t))); } catch (e) {}
      try { marker.setLabel(buildMarkerLabel_(t, timeInfo, isSelected)); } catch (e) {}
      try { marker.setZIndex(isSelected ? 9000 : 8500); } catch (e) {}
    });
  }

  function clearMarkers_() {
    state_.markers.forEach(function (m) {
      try { m.setMap(null); } catch (e) {}
    });
    state_.markers = [];
    state_.markerById = {};
    if (state_.accuracyCircle) {
      try { state_.accuracyCircle.setMap(null); } catch (e) {}
      state_.accuracyCircle = null;
    }
    if (state_.infoWindow) {
      try { state_.infoWindow.close(); } catch (e) {}
    }
  }

  function isArchived_(t) {
    return !!(t && t.archived === true);
  }

  function hasActiveFindTrackers_(list) {
    var items = Array.isArray(list) ? list : state_.trackers;
    return items.some(function (t) {
      return t && t.archived !== true;
    });
  }

  function findStartMenuButtons_() {
    if (typeof document === 'undefined') return [];
    return Array.prototype.slice.call(document.querySelectorAll('[data-find-start]'));
  }

  function applyFindAvailability_() {
    var inUse = !!state_.findInUse;
    var btn = document.getElementById('btnFindHub');
    if (btn) {
      if (inUse) {
        btn.hidden = false;
        btn.style.display = btn.classList.contains('fh-top-btn-admin') ? 'inline-flex' : '';
      } else {
        btn.hidden = true;
        btn.style.display = 'none';
      }
    }
    var showStart = !!(state_.availabilityReady && state_.isAdmin && !inUse);
    findStartMenuButtons_().forEach(function (el) {
      el.hidden = !showStart;
      el.style.display = showStart ? 'block' : 'none';
    });
    if (!inUse) {
      if (state_.active) {
        toggleScheduleFindHubLayer(false, { persist: false });
      } else {
        stopPolling_();
        clearMarkers_();
        var bar = document.getElementById('findHubMapBar');
        if (bar) bar.style.display = 'none';
      }
    }
    try {
      global.dispatchEvent(new CustomEvent('passionmap:find-availability', {
        detail: {
          findInUse: inUse,
          isAdmin: !!state_.isAdmin,
          ready: !!state_.availabilityReady
        }
      }));
    } catch (e) {}
  }

  function updateCountBadges_() {
    var badge = document.getElementById('findHubCountBadge');
    var positionedCount = state_.trackers.filter(function (t) {
      return !isArchived_(t) && t.enabled !== false && isValidCoords_(t.lat, t.lng);
    }).length;
    if (badge) {
      if (positionedCount > 0) {
        badge.textContent = String(positionedCount);
        badge.style.display = 'inline-block';
      } else {
        badge.style.display = 'none';
      }
    }
    var btn = document.getElementById('btnFindHub');
    if (btn) {
      btn.classList.toggle('is-find-active', !!state_.active);
      btn.setAttribute('aria-pressed', state_.active ? 'true' : 'false');
      btn.title = state_.active
        ? 'Find Hub 位置表示（ON・タップでOFF）'
        : 'Find Hub 位置表示（OFF・タップでON）';
    }
  }

  function updateBarPosition_() {
    if (typeof document === 'undefined') return;
    var bar = document.getElementById('findHubMapBar');
    var histBar = document.getElementById('findHubHistoryBar');
    var pickBanner = document.getElementById('findHubPickBanner');
    var cp = document.querySelector('.control-panel');
    var hud = document.getElementById('scheduleMapWeatherHud');
    var winH = global.innerHeight || 800;
    var baseBottom = 0;
    if (cp) {
      var rect = cp.getBoundingClientRect();
      if (rect && rect.height > 0 && rect.top >= 0 && rect.top < winH * 0.45 && rect.bottom > 0) {
        baseBottom = rect.bottom;
      }
    }
    if (hud) {
      var hudRect = hud.getBoundingClientRect();
      if (hudRect && hudRect.height > 0 && hudRect.top >= 0 && hudRect.top < winH * 0.45 && hudRect.bottom > 0) {
        baseBottom = Math.max(baseBottom, hudRect.bottom);
      }
    }
    var topPx = baseBottom > 0
      ? Math.min(Math.ceil(baseBottom) + 6, Math.max(120, Math.floor(winH * 0.48)))
      : null;
    if (bar) {
      bar.style.top = topPx != null ? (topPx + 'px') : '';
    }
    var nextTopPx = topPx;
    if (bar && bar.style.display !== 'none') {
      var barRect = bar.getBoundingClientRect();
      if (barRect && barRect.height > 0 && barRect.bottom > 0) {
        nextTopPx = Math.ceil(barRect.bottom) + 6;
      }
    }
    if (histBar) {
      histBar.style.top = nextTopPx != null ? (nextTopPx + 'px') : '';
      if (histBar.style.display !== 'none') {
        var histRect = histBar.getBoundingClientRect();
        if (histRect && histRect.height > 0 && histRect.bottom > 0) {
          nextTopPx = Math.ceil(histRect.bottom) + 6;
        }
      }
    }
    if (pickBanner) {
      pickBanner.style.top = nextTopPx != null ? (nextTopPx + 'px') : '';
    }
    fitTagListHeight_();
  }

  function fitTagListHeight_() {
    var list = document.getElementById('fhBarTagList');
    if (!list) return;
    var top = list.getBoundingClientRect().top;
    var avail = Math.floor((global.innerHeight || 800) - top - 8);
    var maxH = Math.max(96, Math.min(TAG_LIST_MAX_HEIGHT_PX, avail));
    list.style.maxHeight = maxH + 'px';
  }

  function bindBarPositionObservers_() {
    if (state_.barObserverBound) return;
    state_.barObserverBound = true;
    global.addEventListener('resize', updateBarPosition_);
    if (typeof ResizeObserver === 'function') {
      try {
        var cp = document.querySelector('.control-panel');
        var hud = document.getElementById('scheduleMapWeatherHud');
        if (cp || hud) {
          var ro = new ResizeObserver(updateBarPosition_);
          if (cp) ro.observe(cp);
          if (hud) ro.observe(hud);
        }
      } catch (e) {}
    }
    setTimeout(updateBarPosition_, 200);
    setTimeout(updateBarPosition_, 1000);
  }

  function getBarListTrackers_() {
    var items = [];
    state_.trackers.forEach(function (t) {
      if (!t || isArchived_(t) || t.enabled === false) return;
      if (state_.filterType !== 'all' && t.assetType !== state_.filterType) return;
      items.push(t);
    });
    items.sort(function (a, b) {
      var aPos = isValidCoords_(a.lat, a.lng);
      var bPos = isValidCoords_(b.lat, b.lng);
      if (aPos !== bPos) return aPos ? -1 : 1;
      var aMs = Date.parse(a.lastSeenAt || a.lastSyncedAt || '') || 0;
      var bMs = Date.parse(b.lastSeenAt || b.lastSyncedAt || '') || 0;
      if (aMs !== bMs) return bMs - aMs;
      return String(getDisplayTitle_(a)).localeCompare(String(getDisplayTitle_(b)), 'ja');
    });
    return items;
  }

  function buildBarTagListHtml_() {
    var items = getBarListTrackers_();
    if (!items.length) {
      return '<div class="fh-tag-list-empty">該当するタグがありません</div>';
    }
    return items.map(function (t) {
      var hasPos = isValidCoords_(t.lat, t.lng);
      var timeInfo = formatRelativeAndAbsTime_(t.lastSeenAt || t.lastSyncedAt);
      var title = getDisplayTitle_(t);
      var timeLabel = hasPos ? timeInfo.rel : '位置なし';
      var batt = getBatteryMeta_(t.battery);
      var battHtml = batt.hasValue
        ? '<span class="fh-tag-row-batt' + (batt.level === 'low' ? ' is-low' : '') + '">' + escHtml_(batt.shortText) + '</span>'
        : '';
      return '<button type="button" class="fh-tag-row"' +
        (hasPos ? ' data-fh-list-id="' + escHtml_(t.id) + '"' : ' disabled') +
        ' title="' + escHtml_(title) + '">' +
        '<span class="fh-tag-row-icon">' + renderIconHtml_(getTrackerIcon_(t)) + '</span>' +
        '<span class="fh-tag-row-name">' + escHtml_(title) + '</span>' +
        '<span class="fh-tag-row-time">' + escHtml_(timeLabel) + '</span>' +
        battHtml +
      '</button>';
    }).join('');
  }

  function closeBarMenus_() {
    var changed = false;
    if (state_.filterMenuOpen) {
      state_.filterMenuOpen = false;
      changed = true;
    }
    if (state_.listMenuOpen) {
      state_.listMenuOpen = false;
      changed = true;
    }
    return changed;
  }

  function ensureMapBar_() {
    var bar = document.getElementById('findHubMapBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'findHubMapBar';
      bar.onclick = function (ev) {
        ev.stopPropagation();
        var target = ev && ev.target;
        if (!state_.listMenuOpen || !target || !target.closest) return;
        if (target.closest('#fhBarTagList') || target.closest('#fhBarListBtn') || target.closest('#fhBarRefreshBtn')) return;
        state_.listMenuOpen = false;
        ensureMapBar_();
      };
      bar.ontouchstart = function (ev) { ev.stopPropagation(); };
      document.body.appendChild(bar);
      // 他のパネルや吹き出しが click の伝播を止めても、絞込メニューと一覧を閉じる。
      document.addEventListener('click', function (ev) {
        var target = ev && ev.target;
        var liveBar = document.getElementById('findHubMapBar');
        if (target && liveBar && liveBar.contains(target)) return;
        if (!closeBarMenus_()) return;
        ensureMapBar_();
      }, true);
      bindBarPositionObservers_();
    }

    var chipOrder = getOrderedCategoryKeys_();
    var counts = {};
    chipOrder.forEach(function (k) { counts[k] = 0; });
    var lowBatteryCount = 0;
    state_.trackers.forEach(function (t) {
      if (isArchived_(t) || t.enabled === false) return;
      if (t.battery != null && isFinite(Number(t.battery)) && Number(t.battery) <= 20) {
        lowBatteryCount++;
      }
      if (!isValidCoords_(t.lat, t.lng)) return;
      counts.all++;
      var k = counts.hasOwnProperty(t.assetType) ? t.assetType : 'unlinked';
      counts[k]++;
    });

    var chipsHtml = chipOrder.map(function (key) {
      var meta = getCategoryMeta_(key);
      var activeCls = state_.filterType === key ? ' is-active' : '';
      return '<button type="button" class="fh-chip' + activeCls + '" data-fh-filter="' + key + '">' +
        meta.emoji + ' ' + escHtml_(meta.label) + ' <span>(' + counts[key] + ')</span></button>';
    }).join('');
    var curFilterMeta = getCategoryMeta_(state_.filterType);
    var filterBtnLabel = state_.filterType === 'all'
      ? '🔽 絞込'
      : '🔽 ' + curFilterMeta.emoji + ' ' + escHtml_(curFilterMeta.label);
    var isWorker = isWorkerPage_();

    var cfg = state_.webhookConfig || {};
    var syncLabel = '手動';
    if (cfg.lastWebhookAt) {
      var syncInfo = formatRelativeAndAbsTime_(cfg.lastWebhookAt);
      syncLabel = '同期: ' + syncInfo.rel;
    } else if (cfg.webhookEnabled) {
      syncLabel = '同期待機';
    }
    var manageBtnLabel = state_.isAdmin ? '⚙️ 管理' : '🔍 一覧';
    var lowBattHtml = lowBatteryCount > 0
      ? '<button type="button" class="fh-bar-lowbatt-pill" id="fhBarLowBattBtn" title="バッテリー残量が20%以下のタグを確認">🪫 低残量 ' + lowBatteryCount + '</button>'
      : '';
    var listItems = getBarListTrackers_();
    var prevList = document.getElementById('fhBarTagList');
    var prevScroll = prevList ? prevList.scrollTop : 0;

    bar.innerHTML =
      '<div class="fh-bar-inner">' +
        '<div class="fh-bar-filter">' +
          '<button type="button" class="fh-bar-btn fh-bar-filter-btn' + (state_.filterType !== 'all' ? ' is-filtered' : '') +
            (state_.filterMenuOpen ? ' is-open' : '') + '" id="fhBarFilterBtn" aria-haspopup="true" aria-expanded="' +
            (state_.filterMenuOpen ? 'true' : 'false') + '" title="カテゴリで絞り込み">' +
            filterBtnLabel + ' <span>(' + counts[state_.filterType] + ')</span>' +
          '</button>' +
          (state_.filterMenuOpen ? '<div class="fh-filter-menu" role="menu">' + chipsHtml + '</div>' : '') +
        '</div>' +
        '<button type="button" class="fh-bar-btn fh-bar-list-btn' + (state_.listMenuOpen ? ' is-open' : '') +
          '" id="fhBarListBtn" aria-haspopup="true" aria-expanded="' + (state_.listMenuOpen ? 'true' : 'false') +
          '" title="タグ一覧から個別にズーム">📋 リスト <span>(' + listItems.length + ')</span></button>' +
        lowBattHtml +
        '<span class="fh-bar-sync-pill" title="最終自動同期">' + escHtml_(syncLabel) + '</span>' +
        '<div class="fh-bar-actions">' +
          '<button type="button" class="fh-bar-btn" id="fhBarFitBtn" title="表示中のタグ全体が収まるように移動">🎯 全体</button>' +
          (isWorker ? '' :
            '<button type="button" class="fh-bar-btn' + (state_.historyOpen ? ' is-active' : '') + '" id="fhBarHistoryBtn" title="タグの移動軌跡・時刻ピンを表示">📈 軌跡</button>' +
            '<button type="button" class="fh-bar-btn" id="fhBarRefreshBtn" title="最新位置を再取得">🔄</button>' +
            '<button type="button" class="fh-bar-btn fh-bar-btn-primary" id="fhBarManageBtn">' + manageBtnLabel + '</button>') +
          '<button type="button" class="fh-bar-btn fh-bar-btn-close" id="fhBarCloseBtn" title="Findレイヤーをオフにする">✕</button>' +
        '</div>' +
      '</div>' +
      (state_.listMenuOpen
        ? '<div class="fh-tag-list" id="fhBarTagList" role="listbox">' + buildBarTagListHtml_() + '</div>'
        : '');

    var nextList = document.getElementById('fhBarTagList');
    if (nextList) {
      fitTagListHeight_();
      nextList.scrollTop = prevScroll;
    }

    var filterBtn = document.getElementById('fhBarFilterBtn');
    if (filterBtn) {
      filterBtn.onclick = function () {
        var nextOpen = !state_.filterMenuOpen;
        state_.filterMenuOpen = nextOpen;
        if (nextOpen) state_.listMenuOpen = false;
        ensureMapBar_();
      };
    }
    var listBtn = document.getElementById('fhBarListBtn');
    if (listBtn) {
      listBtn.onclick = function () {
        var nextOpen = !state_.listMenuOpen;
        state_.listMenuOpen = nextOpen;
        if (nextOpen) state_.filterMenuOpen = false;
        ensureMapBar_();
      };
    }
    bar.querySelectorAll('[data-fh-list-id]').forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute('data-fh-list-id') || '';
        state_.listMenuOpen = false;
        ensureMapBar_();
        focusTrackerOnMap_(id, { minZoom: LIST_FOCUS_MIN_ZOOM });
      };
    });
    bar.querySelectorAll('[data-fh-filter]').forEach(function (btn) {
      btn.onclick = function () {
        state_.filterType = btn.getAttribute('data-fh-filter') || 'all';
        state_.filterMenuOpen = false;
        state_.listMenuOpen = false;
        ensureMapBar_();
        renderMarkers_();
      };
    });
    var lowBattBtn = document.getElementById('fhBarLowBattBtn');
    if (lowBattBtn) {
      lowBattBtn.onclick = function () {
        openFindHubManagerModal('list');
      };
    }
    var fitBtn = document.getElementById('fhBarFitBtn');
    if (fitBtn) {
      fitBtn.onclick = function () {
        fitMarkersToBounds_();
      };
    }
    var histBtn = document.getElementById('fhBarHistoryBtn');
    if (histBtn) {
      histBtn.onclick = function () {
        if (state_.historyOpen) {
          closeFindHubHistory_();
        } else {
          openFindHubHistory_(state_.selectedId || 'ALL');
        }
      };
    }
    var refBtn = document.getElementById('fhBarRefreshBtn');
    if (refBtn) {
      refBtn.onclick = function () {
        refreshScheduleFindHub({ showToast: true });
      };
    }
    var mngBtn = document.getElementById('fhBarManageBtn');
    if (mngBtn) {
      mngBtn.onclick = function () {
        openFindHubManagerModal('list');
      };
    }
    var clsBtn = document.getElementById('fhBarCloseBtn');
    if (clsBtn) {
      clsBtn.onclick = function () {
        toggleScheduleFindHubLayer(false);
      };
    }
    updateBarPosition_();
    var restoredList = document.getElementById('fhBarTagList');
    if (restoredList) restoredList.scrollTop = prevScroll;
    return bar;
  }

  function fitMarkersToBounds_() {
    var map = resolveMainGoogleMap_();
    if (!map || !global.google || !global.google.maps) return;
    if (!state_.markers.length) {
      showToast_('表示中の位置付きタグがありません', 'info');
      return;
    }
    if (state_.markers.length === 1) {
      var p = state_.markers[0].getPosition();
      if (p) {
        map.panTo(p);
        map.setZoom(FIT_MAX_ZOOM);
      }
      return;
    }
    var bounds = new global.google.maps.LatLngBounds();
    state_.markers.forEach(function (m) {
      var pos = m && typeof m.getPosition === 'function' ? m.getPosition() : null;
      if (pos) bounds.extend(pos);
    });
    map.fitBounds(bounds, 90);
    cancelPendingFitZoom_();
    state_.fitIdleListener = global.google.maps.event.addListenerOnce(map, 'idle', function () {
      state_.fitIdleListener = null;
      var z = map.getZoom();
      if (typeof z === 'number') map.setZoom(Math.min(z - 1, FIT_MAX_ZOOM));
    });
  }

  function cancelPendingFitZoom_() {
    if (state_.fitIdleListener) {
      global.google.maps.event.removeListener(state_.fitIdleListener);
      state_.fitIdleListener = null;
    }
  }

  function getFindOverlayBottom_() {
    var bottom = 8;
    ['findHubMapBar', 'findHubHistoryBar', 'findHubPickBanner'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el || el.style.display === 'none') return;
      var rect = el.getBoundingClientRect();
      if (rect && rect.height > 0 && rect.bottom > bottom) bottom = rect.bottom;
    });
    return bottom;
  }

  function setListFocus_(id) {
    state_.listFocusId = id || '';
    if (!state_.listFocusId) state_.listCardMaxHeight = '';
  }

  function isListFocusCard_(card) {
    return !!(card && state_.listFocusId && card.getAttribute('data-fh-iw-id') === String(state_.listFocusId));
  }

  function applyListFocusInfoWindowLayout_() {
    var card = document.querySelector('.fh-iw-card');
    if (!card) return;
    var active = isListFocusCard_(card);
    card.classList.toggle('is-list-focus', active);
    if (!active) {
      card.style.minWidth = '';
      card.style.maxWidth = '';
      card.style.maxHeight = '';
      card.style.overflow = '';
      return;
    }
    var cap = 'calc(100vw - ' + (SIDE_BUTTONS_WIDTH_PX + 44) + 'px)';
    card.style.minWidth = 'min(230px, ' + cap + ')';
    card.style.maxWidth = 'min(300px, ' + cap + ')';
    if (state_.listCardMaxHeight) {
      card.style.maxHeight = state_.listCardMaxHeight;
      card.style.overflow = 'auto';
    }
  }

  var listFocusPlaceSeq_ = 0;
  function scheduleListFocusPlace_(map, tracker, id) {
    listFocusPlaceSeq_ += 1;
    var seq = listFocusPlaceSeq_;
    var placeNow = function () {
      if (seq !== listFocusPlaceSeq_) return;
      if (!state_.listFocusId || String(state_.listFocusId) !== String(id)) return;
      applyListFocusInfoWindowLayout_();
      placeTrackerBelowBars_(map, tracker);
    };
    global.google.maps.event.addListenerOnce(state_.infoWindow, 'domready', placeNow);
    // ズームや panTo の途中で測ると吹き出しがバーの下に戻るため、地図の静止後にも置き直す。
    global.google.maps.event.addListenerOnce(map, 'idle', placeNow);
    setTimeout(placeNow, 450);
    setTimeout(placeNow, 1000);
  }

  function placeTrackerBelowBars_(map, tracker) {
    if (!map || !tracker || !state_.listFocusId || String(tracker.id) !== String(state_.listFocusId)) return;
    applyListFocusInfoWindowLayout_();
    var card = document.querySelector('.fh-iw-card');
    var iw = document.querySelector('.gm-style-iw-c') || card;
    if (!card || !iw) return;
    var overlayBottom = getFindOverlayBottom_();
    var needTop = overlayBottom + 8;
    var bottomLimit = (global.innerHeight || 800) - PIN_LABEL_SPACE_PX;
    var avail = Math.floor(bottomLimit - needTop - PIN_TO_CARD_GAP_PX);
    if (avail < 96) avail = 96;
    var iwRect = iw.getBoundingClientRect();
    if (iwRect.height > avail) {
      state_.listCardMaxHeight = avail + 'px';
      card.style.maxHeight = state_.listCardMaxHeight;
      card.style.overflow = 'auto';
      iwRect = iw.getBoundingClientRect();
    }
    var shiftY = 0;
    var shiftX = 0;
    if (iwRect.top < needTop) shiftY = Math.ceil(needTop - iwRect.top);
    var labelBottom = iwRect.bottom + shiftY + PIN_TO_CARD_GAP_PX + PIN_LABEL_SPACE_PX;
    if (labelBottom > (global.innerHeight || 800) && iwRect.top + shiftY > needTop) {
      shiftY -= Math.ceil(labelBottom - (global.innerHeight || 800));
      if (iwRect.top + shiftY < needTop) shiftY = Math.ceil(needTop - iwRect.top);
    }
    if ((global.innerWidth || 1024) <= 768) {
      var rightSafe = (global.innerWidth || 390) - SIDE_BUTTONS_WIDTH_PX - 8;
      if (iwRect.right > rightSafe) shiftX = Math.ceil(iwRect.right - rightSafe);
      if (iwRect.left - shiftX < 8) shiftX = Math.max(0, Math.ceil(iwRect.left - 8));
    }
    if (shiftX || shiftY) map.panBy(shiftX, -shiftY);
  }

  function showAccuracyCircle_(map, tracker) {
    if (state_.accuracyCircle) {
      try { state_.accuracyCircle.setMap(null); } catch (e) {}
      state_.accuracyCircle = null;
    }
    var acc = Number(tracker && tracker.accuracy);
    if (!isFinite(acc) || acc < 5 || acc > ACCURACY_CIRCLE_MAX_M) return;
    if (!isValidCoords_(tracker.lat, tracker.lng)) return;
    var meta = getCategoryMeta_(tracker.assetType);
    state_.accuracyCircle = new global.google.maps.Circle({
      map: map,
      center: { lat: Number(tracker.lat), lng: Number(tracker.lng) },
      radius: acc,
      strokeColor: meta.color,
      strokeOpacity: 0.75,
      strokeWeight: 1.5,
      fillColor: meta.color,
      fillOpacity: 0.14,
      clickable: false,
      zIndex: 8400
    });
  }

  function buildInfoWindowHtml_(t) {
    var meta = getCategoryMeta_(t.assetType);
    var asset = findAssetRecord_(t.assetType, t.assetId);
    var title = getDisplayTitle_(t);
    var timeInfo = formatRelativeAndAbsTime_(t.lastSeenAt || t.lastSyncedAt);
    var pos = getPositionInfo_(t);
    var nearestField = isValidCoords_(t.lat, t.lng)
      ? findNearestFieldName_(Number(t.lat), Number(t.lng))
      : '';
    var gmapUrl = 'https://www.google.com/maps/search/?api=1&query=' +
      encodeURIComponent(Number(t.lat).toFixed(6) + ',' + Number(t.lng).toFixed(6));
    var findUrl = (t.shareUrl && /^https?:\/\//i.test(t.shareUrl)) ? t.shareUrl : DEFAULT_FIND_URL;

    var rowsHtml = '';
    rowsHtml += '<div class="fh-iw-row"><span>タグ</span><strong>' +
      escHtml_(t.findDeviceName || '-') +
      (t.findDeviceId ? ' (' + escHtml_(t.findDeviceId) + ')' : '') + '</strong></div>';
    rowsHtml += '<div class="fh-iw-row"><span>最終測位</span><strong>' +
      escHtml_(timeInfo.rel + ' / ' + timeInfo.abs + (t.lastSeenEstimated ? '（推定）' : '')) + '</strong></div>';
    rowsHtml += '<div class="fh-iw-row"><span>バッテリー</span><strong>' + buildBatteryPillHtml_(t.battery) + '</strong></div>';
    if (pos.accuracy != null) {
      rowsHtml += '<div class="fh-iw-row"><span>誤差</span><strong>約 ' + escHtml_(formatMeters_(pos.accuracy)) + '</strong></div>';
    } else if (pos.coarse) {
      rowsHtml += '<div class="fh-iw-row"><span>誤差</span><strong>不明</strong></div>';
    }
    if (nearestField) {
      rowsHtml += '<div class="fh-iw-row"><span>最寄り圃場</span><strong>📍 ' + escHtml_(nearestField) + '</strong></div>';
    }
    if (t.semanticLocation) {
      rowsHtml += '<div class="fh-iw-row"><span>場所メモ</span><strong>' + escHtml_(t.semanticLocation) + '</strong></div>';
    }
    if (asset && asset.status) {
      rowsHtml += '<div class="fh-iw-row"><span>状態</span><strong>' + escHtml_(asset.status) + '</strong></div>';
    }

    var photoUrl = getTrackerPhotoUrl_(t);
    var subText = (asset && asset.sub) ? asset.sub : (t.assetType === 'unlinked' ? '資産未紐付け' : '');

    return '<div class="fh-iw-card" data-fh-iw-id="' + escHtml_(t.id) + '">' +
      '<div class="fh-iw-head">' +
        (photoUrl ? '<img class="fh-iw-thumb" src="' + escHtml_(photoUrl) + '" alt="">' : '') +
        '<div class="fh-iw-title-wrap">' +
          buildCategoryBadgeHtml_(t.assetType) +
          '<div class="fh-iw-name">' + renderIconHtml_(getTrackerIcon_(t), 'fh-icon-svg-inline') + ' ' + escHtml_(title) + '</div>' +
          (subText ? '<div class="fh-iw-sub">' + escHtml_(subText) + '</div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="fh-iw-meta">' + rowsHtml + '</div>' +
      buildPositionNoteHtml_(t, pos) +
      (t.memo ? '<div class="fh-iw-memo">📝 ' + escHtml_(t.memo) + '</div>' : '') +
      '<div class="fh-iw-actions">' +
        '<a class="fh-iw-btn fh-iw-btn-blue" href="' + escHtml_(gmapUrl) + '" target="_blank" rel="noopener">🗺️ 経路</a>' +
        '<button type="button" class="fh-iw-btn" data-fh-iw-act="history" data-fh-id="' + escHtml_(t.id) + '">📈 軌跡</button>' +
        (isWorkerPage_() ? '' :
          '<a class="fh-iw-btn" href="' + escHtml_(findUrl) + '" target="_blank" rel="noopener">📡 Find Hub</a>' +
          '<button type="button" class="fh-iw-btn fh-iw-btn-primary" data-fh-iw-act="edit" data-fh-id="' + escHtml_(t.id) + '">🔗 編集・紐付け</button>') +
      '</div>' +
      '<div class="fh-iw-actions fh-iw-correct">' +
        '<button type="button" class="fh-iw-btn" data-fh-iw-act="pick" data-fh-id="' + escHtml_(t.id) + '">👆 位置を補正</button>' +
        '<button type="button" class="fh-iw-btn" data-fh-iw-act="gps" data-fh-id="' + escHtml_(t.id) + '">📍 現在地で補正</button>' +
        (pos.hasAnchor
          ? '<button type="button" class="fh-iw-btn" data-fh-iw-act="unanchor" data-fh-id="' + escHtml_(t.id) + '">↩️ 補正を解除</button>'
          : '') +
      '</div>' +
    '</div>';
  }

  function bindInfoWindowDomEvents_() {
    var root = document.querySelector('.fh-iw-card');
    if (!root) return;
    root.querySelectorAll('[data-fh-iw-act]').forEach(function (btn) {
      btn.onclick = function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var act = btn.getAttribute('data-fh-iw-act');
        var id = btn.getAttribute('data-fh-id') || '';
        if (act === 'edit') {
          openFindHubManagerModal('list', id);
        } else if (act === 'history') {
          openFindHubHistory_(id);
        } else if (act === 'pick') {
          startMapPick_('tracker', id);
        } else if (act === 'gps') {
          updateTrackerWithBrowserGps_(id);
        } else if (act === 'unanchor') {
          clearTrackerAnchor_(id);
        }
      };
    });
  }

  function openTrackerInfoWindow_(id) {
    var map = resolveMainGoogleMap_();
    if (!map) return;
    var tracker = state_.trackers.find(function (t) { return t.id === id; });
    var marker = state_.markerById[id];
    if (!tracker || !marker) return;

    state_.selectedId = id;
    syncMarkerSelection_();
    if (!state_.infoWindow) {
      state_.infoWindow = new global.google.maps.InfoWindow();
      global.google.maps.event.addListener(state_.infoWindow, 'domready', bindInfoWindowDomEvents_);
      global.google.maps.event.addListener(state_.infoWindow, 'closeclick', function () {
        state_.selectedId = '';
        setListFocus_('');
        syncMarkerSelection_();
        if (state_.accuracyCircle) {
          try { state_.accuracyCircle.setMap(null); } catch (e) {}
          state_.accuracyCircle = null;
        }
      });
    }
    var listFocus = !!(state_.listFocusId && String(state_.listFocusId) === String(id));
    state_.infoWindow.setOptions({ disableAutoPan: listFocus });
    showAccuracyCircle_(map, tracker);
    state_.infoWindow.setContent(buildInfoWindowHtml_(tracker));
    state_.infoWindow.open(map, marker);
    if (listFocus) {
      scheduleListFocusPlace_(map, tracker, id);
    } else {
      applyListFocusInfoWindowLayout_();
    }
  }

  function renderMarkers_() {
    clearMarkers_();
    updateCountBadges_();
    if (!state_.active) return;

    var map = resolveMainGoogleMap_();
    if (!map || !global.google || !global.google.maps) return;

    state_.trackers.forEach(function (t) {
      if (isArchived_(t) || t.enabled === false) return;
      if (!isValidCoords_(t.lat, t.lng)) return;
      if (state_.filterType !== 'all' && t.assetType !== state_.filterType) return;

      var timeInfo = formatRelativeAndAbsTime_(t.lastSeenAt || t.lastSyncedAt);
      var isSelected = state_.selectedId === t.id;

      var marker = new global.google.maps.Marker({
        position: { lat: Number(t.lat), lng: Number(t.lng) },
        map: map,
        icon: buildPinIcon_(t.assetType, timeInfo.stale, isSelected, t.battery, getTrackerIcon_(t)),
        label: buildMarkerLabel_(t, timeInfo, isSelected),
        opacity: getPositionInfo_(t).coarse && !isSelected ? 0.6 : 1,
        zIndex: isSelected ? 9000 : 8500
      });
      marker._fhTracker = t;

      marker.addListener('click', function () {
        setListFocus_('');
        openTrackerInfoWindow_(t.id);
      });

      state_.markers.push(marker);
      state_.markerById[t.id] = marker;
    });

    if (state_.selectedId && state_.markerById[state_.selectedId]) {
      openTrackerInfoWindow_(state_.selectedId);
    }
  }

  function buildTrackersSignature_(list) {
    if (!Array.isArray(list) || !list.length) return '';
    return list.map(function (t) {
      if (!t) return '';
      return [
        t.id || '',
        t.lastSeenAt || '',
        t.lastHistoryAt || '',
        t.lat != null ? t.lat : '',
        t.lng != null ? t.lng : '',
        t.archived ? '1' : '0'
      ].join(':');
    }).join('|');
  }

  function bindVisibilityRefresh_() {
    if (state_.visibilityListenerBound || typeof document === 'undefined' || !document.addEventListener) return;
    state_.visibilityListenerBound = true;
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - state_.lastRefreshAt < 5000) return;
      if (!state_.findInUse) {
        refreshScheduleFindHub({ includeAssets: false, showToast: false });
        return;
      }
      if (!state_.active) return;
      refreshScheduleFindHub({ includeAssets: false, showToast: false });
    });
  }

  async function refreshScheduleFindHub(opts) {
    opts = opts || {};
    if (typeof global.callGAS !== 'function') return null;
    if (state_.loading) return null;
    state_.loading = true;
    try {
      var res = await global.callGAS('findHub_getBundle', {
        includeAssets: opts.includeAssets !== false
      });
      var prevSig = state_.lastTrackerSignature;
      if (res && Array.isArray(res.trackers)) {
        state_.trackers = res.trackers;
      }
      if (res && Array.isArray(res.categories)) {
        state_.categories = res.categories;
      }
      var nextSig = buildTrackersSignature_(state_.trackers);
      state_.lastTrackerSignature = nextSig;
      state_.lastRefreshAt = Date.now();
      if (res && res.webhookConfig) {
        state_.webhookConfig = res.webhookConfig;
      }
      if (res && res.assets) {
        state_.assets = res.assets;
        state_.assetsLoaded = true;
      }
      if (res && typeof res.isAdmin === 'boolean') state_.isAdmin = res.isAdmin;
      if (res && res.webhookUrl) state_.webhookUrl = res.webhookUrl;
      if (res && res.supabaseUrl) state_.supabaseUrl = res.supabaseUrl;
      state_.findInUse = (res && typeof res.findInUse === 'boolean')
        ? res.findInUse
        : hasActiveFindTrackers_();
      state_.loadedOnce = true;
      state_.availabilityReady = true;
      applyFindAvailability_();

      if (state_.active) {
        var bar = ensureMapBar_();
        bar.style.display = state_.barVisible ? 'block' : 'none';
        if (state_.barVisible) updateBarPosition_();
        renderMarkers_();
      } else {
        updateCountBadges_();
      }
      if (
        prevSig &&
        nextSig !== prevSig &&
        state_.historyOpen &&
        state_.historyDate === getTodayJstYmd_()
      ) {
        loadFindHubHistory_({ fit: false, showToast: false });
      }
      if (opts.showToast) {
        showToast_('Find Hub 位置情報を更新しました', 'success');
      }
      var modal = document.getElementById('findHubModal');
      if (modal && modal.style.display === 'flex') {
        renderModalContent_();
      }
      return res;
    } catch (err) {
      console.warn('FindHub load error:', err);
      if (opts.showToast) {
        showToast_((err && err.message) || 'Find Hub データの取得に失敗しました', 'error');
      }
      return null;
    } finally {
      state_.loading = false;
    }
  }

  function startPolling_() {
    stopPolling_();
    bindVisibilityRefresh_();
    state_.pollTimer = setInterval(function () {
      if (!state_.active) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      refreshScheduleFindHub({ includeAssets: false, showToast: false });
    }, POLL_INTERVAL_MS);
  }

  function stopPolling_() {
    if (state_.pollTimer) {
      clearInterval(state_.pollTimer);
      state_.pollTimer = null;
    }
  }

  function saveActivePref_(val) {
    try {
      localStorage.setItem(STORAGE_ACTIVE_KEY, val ? '1' : '0');
    } catch (e) {}
  }

  function toggleScheduleFindHubLayer(forceState, opts) {
    opts = opts || {};
    if (!state_.findInUse && forceState !== false) {
      return false;
    }
    var mainMap = resolveMainGoogleMap_();
    if (!mainMap) {
      if (forceState !== false) {
        showToast_('地図の読み込み完了後に再度お試しください', 'error');
      }
      return false;
    }

    var next;
    var showBar;
    if (typeof forceState === 'boolean') {
      next = forceState;
      showBar = next ? (opts.showBar !== false) : false;
    } else if (state_.active && !state_.barVisible) {
      // タグのみ表示中 → Findボタンでバーを表示
      state_.barVisible = true;
      var existingBar = ensureMapBar_();
      existingBar.style.display = 'block';
      updateBarPosition_();
      updateCountBadges_();
      return true;
    } else if (state_.active) {
      // タグ＋バー表示中 → Findボタンで両方非表示
      next = false;
      showBar = false;
    } else {
      // 非表示中 → Findボタンでタグ＋バー表示
      next = true;
      showBar = true;
    }

    state_.active = next;
    state_.barVisible = showBar;
    if (opts.persist !== false) {
      saveActivePref_(next);
    }
    updateCountBadges_();

    if (!next) {
      state_.filterMenuOpen = false;
      state_.listMenuOpen = false;
      setListFocus_('');
      stopPolling_();
      cancelMapPick_();
      closeFindHubHistory_();
      clearMarkers_();
      var bar = document.getElementById('findHubMapBar');
      if (bar) bar.style.display = 'none';
      return false;
    }

    var mapBar = ensureMapBar_();
    mapBar.style.display = state_.barVisible ? 'block' : 'none';
    if (state_.barVisible) updateBarPosition_();
    startPolling_();

    if (!state_.loadedOnce) {
      refreshScheduleFindHub({ includeAssets: true, showToast: false });
    } else {
      renderMarkers_();
      refreshScheduleFindHub({ includeAssets: false, showToast: false });
    }
    return true;
  }

  function ensurePickBanner_() {
    var banner = document.getElementById('findHubPickBanner');
    if (banner) return banner;
    banner = document.createElement('div');
    banner.id = 'findHubPickBanner';
    banner.innerHTML =
      '<div class="fh-pick-title">👆 地図上をタップして位置を指定</div>' +
      '<div class="fh-pick-sub" id="findHubPickSub">配置したい場所をタップしてください</div>' +
      '<button type="button" class="fh-pick-cancel" id="findHubPickCancelBtn">キャンセル</button>';
    document.body.appendChild(banner);
    document.getElementById('findHubPickCancelBtn').onclick = function () {
      var wasForm = state_.pickContext && state_.pickContext.mode === 'form';
      cancelMapPick_();
      if (wasForm) {
        var modal = document.getElementById('findHubModal');
        if (modal) modal.style.display = 'flex';
      }
    };
    return banner;
  }

  function cancelMapPick_() {
    if (state_.pickListener && global.google && global.google.maps && global.google.maps.event) {
      try { global.google.maps.event.removeListener(state_.pickListener); } catch (e) {}
    }
    state_.pickListener = null;
    state_.pickContext = null;
    var banner = document.getElementById('findHubPickBanner');
    if (banner) banner.style.display = 'none';
  }

  async function saveTrackerLocation_(params, successMsg, errorMsg) {
    try {
      var res = await global.callGAS('findHub_updateLocation', params);
      if (res && Array.isArray(res.items)) state_.trackers = res.items;
      setListFocus_('');
      state_.selectedId = params.id;
      if (state_.active) {
        ensureMapBar_();
        renderMarkers_();
      } else {
        updateCountBadges_();
      }
      var item = res && res.item;
      if (params.setAnchor && item && isValidCoords_(item.rawLat, item.rawLng) && !isValidCoords_(item.anchorRawLat, item.anchorRawLng)) {
        showToast_('位置を補正しました。Googleの測位と300m以上離れているため、次の測位で位置が変わることがあります', 'info');
      } else {
        showToast_(successMsg, 'success');
      }
    } catch (err) {
      showToast_((err && err.message) || errorMsg, 'error');
    }
  }

  function clearTrackerAnchor_(trackerId) {
    return saveTrackerLocation_(
      { id: trackerId, clearAnchor: true },
      '補正を解除しました',
      '補正の解除に失敗しました'
    );
  }

  function startMapPick_(mode, trackerId) {
    var map = resolveMainGoogleMap_();
    if (!map || !global.google || !global.google.maps) {
      showToast_('地図の準備完了後に実行してください', 'error');
      return;
    }
    cancelMapPick_();
    if (state_.infoWindow) {
      try { state_.infoWindow.close(); } catch (e) {}
    }
    if (mode === 'form') {
      readFormIntoDraft_();
      var modal = document.getElementById('findHubModal');
      if (modal) modal.style.display = 'none';
    }

    state_.pickContext = { mode: mode, trackerId: trackerId || '' };
    var banner = ensurePickBanner_();
    var sub = document.getElementById('findHubPickSub');
    if (sub) {
      sub.textContent = mode === 'form'
        ? '指定した緯度・経度を編集フォームに反映します'
        : 'タグが実際にある場所をタップしてください（補正位置として保存します）';
    }
    banner.style.display = 'block';
    updateBarPosition_();

    state_.pickListener = global.google.maps.event.addListenerOnce(map, 'click', async function (ev) {
      var ctx = state_.pickContext;
      state_.pickListener = null;
      state_.pickContext = null;
      banner.style.display = 'none';

      var lat = ev && ev.latLng ? Math.round(ev.latLng.lat() * 1e6) / 1e6 : null;
      var lng = ev && ev.latLng ? Math.round(ev.latLng.lng() * 1e6) / 1e6 : null;
      if (!isValidCoords_(lat, lng) || !ctx) return;

      if (ctx.mode === 'form') {
        if (!state_.formDraft) state_.formDraft = defaultDraft_();
        state_.formDraft.latText = lat + ', ' + lng;
        var modal = document.getElementById('findHubModal');
        if (modal) modal.style.display = 'flex';
        renderModalContent_();
        showToast_('地図座標をフォームへ反映しました', 'success');
      } else if (ctx.mode === 'tracker' && ctx.trackerId) {
        await saveTrackerLocation_(
          { id: ctx.trackerId, lat: lat, lng: lng, source: 'map_tap', setAnchor: true },
          '位置を補正しました',
          '位置の補正に失敗しました'
        );
      }
    });
  }

  function updateTrackerWithBrowserGps_(trackerId) {
    if (!navigator.geolocation) {
      showToast_('この端末は現在地取得（GPS）に対応していません', 'error');
      return;
    }
    showToast_('現在地を取得中...', 'info');
    navigator.geolocation.getCurrentPosition(
      async function (pos) {
        var lat = Math.round(pos.coords.latitude * 1e6) / 1e6;
        var lng = Math.round(pos.coords.longitude * 1e6) / 1e6;
        var acc = getKnownAccuracy_(pos.coords.accuracy);
        if (acc == null || acc > GPS_CORRECTION_MAX_ACCURACY_M) {
          showToast_('GPSの誤差が大きいため補正しませんでした（' +
            (acc != null ? '約' + formatMeters_(acc) : '誤差不明') + '）。空の開けた場所で再度お試しください', 'error');
          return;
        }
        await saveTrackerLocation_(
          { id: trackerId, lat: lat, lng: lng, accuracy: Math.round(acc), source: 'browser_gps', setAnchor: true },
          '現在地で位置を補正しました',
          '現在地の保存に失敗しました'
        );
      },
      function (err) {
        showToast_('現在地を取得できませんでした: ' + (err && err.message ? err.message : ''), 'error');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  function focusTrackerOnMap_(id, opts) {
    opts = opts || {};
    var tracker = state_.trackers.find(function (t) { return t.id === id; });
    if (!tracker || !isValidCoords_(tracker.lat, tracker.lng)) {
      showToast_('このタグにはまだ有効な位置座標がありません', 'error');
      return;
    }
    closeFindHubManagerModal();
    if (!state_.active) {
      toggleScheduleFindHubLayer(true);
    }
    if (state_.filterType !== 'all' && state_.filterType !== tracker.assetType) {
      state_.filterType = 'all';
      ensureMapBar_();
    }
    state_.selectedId = id;
    state_.listMenuOpen = false;
    var minZoom = Number(opts.minZoom);
    if (isFinite(minZoom) && minZoom > 0) {
      cancelPendingFitZoom_();
      setListFocus_(id);
    } else {
      setListFocus_('');
    }
    renderMarkers_();
    var map = resolveMainGoogleMap_();
    if (map) {
      map.panTo({ lat: Number(tracker.lat), lng: Number(tracker.lng) });
      if (isFinite(minZoom) && minZoom > 0) {
        if ((map.getZoom() || 0) < minZoom) map.setZoom(minZoom);
      } else if ((map.getZoom() || 0) < 16) {
        map.setZoom(17);
      }
      openTrackerInfoWindow_(id);
    }
  }

  function defaultDraft_(tracker) {
    if (!tracker) {
      return {
        id: '',
        findDeviceName: '',
        findDeviceId: '',
        assetType: 'vehicle',
        assetId: '',
        assetName: '',
        assetQuery: '',
        icon: '',
        photo: '',
        photoBase64: '',
        photoPreview: '',
        clearPhoto: false,
        shareUrl: '',
        latText: '',
        latOriginal: '',
        memo: '',
        enabled: true
      };
    }
    var latText = isValidCoords_(tracker.lat, tracker.lng)
      ? (Number(tracker.lat).toFixed(6) + ', ' + Number(tracker.lng).toFixed(6))
      : '';
    return {
      id: tracker.id || '',
      findDeviceName: tracker.findDeviceName || '',
      findDeviceId: tracker.findDeviceId || '',
      assetType: tracker.assetType || 'unlinked',
      assetId: tracker.assetId || '',
      assetName: tracker.assetName || '',
      assetQuery: '',
      icon: tracker.icon || '',
      photo: tracker.photo || '',
      photoBase64: '',
      photoPreview: tracker.photo || '',
      clearPhoto: false,
      shareUrl: tracker.shareUrl || '',
      latText: latText,
      latOriginal: latText,
      memo: tracker.memo || '',
      enabled: tracker.enabled !== false
    };
  }

  function readFormIntoDraft_() {
    if (!state_.formDraft) return;
    var d = state_.formDraft;
    var val = function (id) {
      var el = document.getElementById(id);
      return el ? el.value : '';
    };
    if (document.getElementById('fhFieldDeviceName')) {
      d.findDeviceName = val('fhFieldDeviceName');
      d.findDeviceId = val('fhFieldDeviceId');
      d.assetType = val('fhFieldAssetType') || 'unlinked';
      d.assetId = val('fhFieldAssetId');
      var sel = document.getElementById('fhFieldAssetId');
      if (sel && sel.selectedIndex >= 0) {
        var opt = sel.options[sel.selectedIndex];
        d.assetName = opt && opt.value ? (opt.getAttribute('data-name') || opt.textContent || '') : '';
      }
      d.assetQuery = val('fhFieldAssetQuery');
      if (document.getElementById('fhFieldIcon')) {
        d.icon = String(val('fhFieldIcon') || '').trim().slice(0, ICON_MAX_LEN);
      }
      d.shareUrl = val('fhFieldShareUrl');
      d.latText = val('fhFieldCoords');
      d.memo = val('fhFieldMemo');
      var enEl = document.getElementById('fhFieldEnabled');
      d.enabled = enEl ? !!enEl.checked : true;
    }
  }

  function ensureModal_() {
    var modal = document.getElementById('findHubModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'findHubModal';
    modal.onclick = function (ev) {
      if (ev.target === modal) closeFindHubManagerModal();
    };
    modal.innerHTML =
      '<div class="fh-modal-box" onclick="event.stopPropagation()">' +
        '<div class="fh-modal-header">' +
          '<h3>📡 Google Find Hub 連携・位置管理</h3>' +
          '<button type="button" class="fh-modal-close" id="fhModalCloseBtn" aria-label="閉じる">×</button>' +
        '</div>' +
        '<div class="fh-tabs">' +
          '<button type="button" class="fh-tab" data-fh-tab="list">🏷️ タグ一覧・紐付け</button>' +
          '<button type="button" class="fh-tab" data-fh-tab="categories">📂 カテゴリ</button>' +
          '<button type="button" class="fh-tab" data-fh-tab="webhook">🔄 自動同期（Webhook）</button>' +
        '</div>' +
        '<div class="fh-modal-body" id="fhModalBody"></div>' +
      '</div>';
    document.body.appendChild(modal);
    document.getElementById('fhModalCloseBtn').onclick = closeFindHubManagerModal;
    modal.querySelectorAll('[data-fh-tab]').forEach(function (tabBtn) {
      tabBtn.onclick = function () {
        state_.modalTab = tabBtn.getAttribute('data-fh-tab') || 'list';
        renderModalContent_();
      };
    });
    return modal;
  }

  function buildFormHtml_() {
    var d = state_.formDraft || defaultDraft_();
    var isEdit = !!d.id;
    var catalog = (d.assetType && d.assetType !== 'unlinked' && Array.isArray(state_.assets[d.assetType]))
      ? state_.assets[d.assetType]
      : [];
    var q = String(d.assetQuery || '').trim().toLowerCase();
    var filteredCatalog = catalog.filter(function (a) {
      if (!q) return true;
      return String(a.name || '').toLowerCase().indexOf(q) >= 0 ||
        String(a.sub || '').toLowerCase().indexOf(q) >= 0 ||
        String(a.locName || '').toLowerCase().indexOf(q) >= 0;
    });

    var assetOptsHtml = '<option value="">-- 選択してください --</option>' +
      filteredCatalog.map(function (a) {
        var selected = String(a.id) === String(d.assetId) ? ' selected' : '';
        var sub = a.sub ? (' [' + a.sub + ']') : '';
        return '<option value="' + escHtml_(a.id) + '" data-name="' + escHtml_(a.name) + '"' + selected + '>' +
          escHtml_(a.name + sub) + '</option>';
      }).join('');

    var selectedAsset = findAssetRecord_(d.assetType, d.assetId);
    var canImportAssetCoords = selectedAsset && isValidCoords_(selectedAsset.lat, selectedAsset.lng);
    var previewPhoto = getDraftPreviewPhotoUrl_(d);
    var ownPhoto = getDraftOwnPhotoUrl_(d);
    var assetPhoto = getAssetPhotoUrl_(d.assetType, d.assetId);
    var linkedAsset = d.assetType && d.assetType !== 'unlinked' && d.assetId;
    var photoHint = 'このタグの識別用写真として保存します';
    if (linkedAsset && !ownPhoto && assetPhoto) {
      photoHint = '紐付け資産の写真を表示中';
    } else if (linkedAsset && !assetPhoto) {
      photoHint = 'この写真を紐付け資産にも登録します';
    } else if (linkedAsset && assetPhoto) {
      photoHint = '資産の既存写真はそのまま残します';
    }
    var photoFieldHtml =
      '<div class="fh-field">' +
        '<label>写真（識別用・1枚）</label>' +
        '<div class="fh-photo-box">' +
          (previewPhoto
            ? '<img class="fh-photo-preview" src="' + escHtml_(previewPhoto) + '" alt="">'
            : '<div class="fh-photo-empty">写真未登録</div>') +
          '<div class="fh-photo-actions">' +
            '<label class="fh-btn fh-photo-pick">📸 撮影' +
              '<input id="fhFieldPhotoCamera" type="file" accept="image/*" capture="environment" hidden>' +
            '</label>' +
            '<label class="fh-btn fh-photo-pick">🖼️ 選択' +
              '<input id="fhFieldPhotoFile" type="file" accept="image/*" hidden>' +
            '</label>' +
            (ownPhoto ? '<button type="button" class="fh-btn" id="fhClearPhotoBtn">写真を外す</button>' : '') +
          '</div>' +
        '</div>' +
        '<div class="fh-hint">' + escHtml_(photoHint) + '</div>' +
      '</div>';

    var iconFieldHtml = '';
    if (!isWorkerPage_()) {
      var curIcon = String(d.icon || '');
      var presetHtml =
        '<button type="button" class="fh-icon-opt' + (curIcon ? '' : ' is-active') + '" data-fh-icon="" title="カテゴリの既定アイコンを使う">' +
          escHtml_(getCategoryMeta_(d.assetType).emoji) + '<small>既定</small></button>' +
        ICON_PRESETS.map(function (ic) {
          var svgSpec = getCustomSvgIcon_(ic);
          var titleText = svgSpec ? svgSpec.label : (ic === '🛒' ? 'カート' : '');
          var titleAttr = titleText ? (' title="' + escHtml_(titleText) + '"') : '';
          return '<button type="button" class="fh-icon-opt' + (curIcon === ic ? ' is-active' : '') + '" data-fh-icon="' + escHtml_(ic) + '"' + titleAttr + '>' +
            renderIconHtml_(ic) + '</button>';
        }).join('');
      iconFieldHtml =
        '<div class="fh-field">' +
          '<label for="fhFieldIcon">地図アイコン（カテゴリとは別に設定・空欄でカテゴリ既定）</label>' +
          '<div class="fh-icon-row">' +
            '<span class="fh-icon-preview" id="fhIconPreview">' + renderIconHtml_(curIcon || getCategoryMeta_(d.assetType).emoji) + '</span>' +
            '<input id="fhFieldIcon" class="fh-input fh-icon-input" type="text" maxlength="' + ICON_MAX_LEN + '" placeholder="絵文字を入力 or 下から選択" value="' + escHtml_(curIcon) + '">' +
          '</div>' +
          '<div class="fh-icon-grid">' + presetHtml + '</div>' +
        '</div>';
    }

    return '<div class="fh-form-card">' +
      '<div class="fh-form-title">' +
        '<span>' + (isEdit ? '✏️ タグ設定・紐付けを編集' : '➕ 新しい Find タグを登録') + '</span>' +
        '<button type="button" class="fh-btn" id="fhFormCancelTopBtn">閉じる</button>' +
      '</div>' +
      '<div class="fh-grid-2">' +
        '<div class="fh-field">' +
          '<label for="fhFieldDeviceName">Find Hub タグ名 / 端末名 *</label>' +
          '<input id="fhFieldDeviceName" class="fh-input" type="text" placeholder="例: 軽トラ1号タグ / トラクター用" value="' + escHtml_(d.findDeviceName) + '">' +
        '</div>' +
        '<div class="fh-field">' +
          '<label for="fhFieldDeviceId">Find Hub デバイスID（自動同期照合用・任意）</label>' +
          '<input id="fhFieldDeviceId" class="fh-input" type="text" placeholder="Home Assistant 等の ID と一致させる場合" value="' + escHtml_(d.findDeviceId) + '">' +
        '</div>' +
      '</div>' +
      '<div class="fh-grid-2">' +
        '<div class="fh-field">' +
          '<div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">' +
            '<label for="fhFieldAssetType" style="margin-bottom:0;">紐付け対象カテゴリ</label>' +
            '<button type="button" class="fh-btn" id="fhGoAddCategoryBtn" style="padding:2px 8px; font-size:11px;">＋ カテゴリ追加</button>' +
          '</div>' +
          '<select id="fhFieldAssetType" class="fh-select">' +
            '<option value="vehicle"' + (d.assetType === 'vehicle' ? ' selected' : '') + '>🛻 車両（軽トラ等）</option>' +
            '<option value="machine"' + (d.assetType === 'machine' ? ' selected' : '') + '>🚜 農機・機械</option>' +
            '<option value="tool"' + (d.assetType === 'tool' ? ' selected' : '') + '>🔧 道具</option>' +
            '<option value="material"' + (d.assetType === 'material' ? ' selected' : '') + '>📦 資材</option>' +
            (Array.isArray(state_.categories) ? state_.categories.map(function (c) {
              return '<option value="' + escHtml_(c.key) + '"' + (d.assetType === c.key ? ' selected' : '') + '>' +
                escHtml_((c.emoji || '🏷️') + ' ' + c.label) + '</option>';
            }).join('') : '') +
            '<option value="unlinked"' + (d.assetType === 'unlinked' ? ' selected' : '') + '>🏷️ 未紐付け</option>' +
          '</select>' +
        '</div>' +
        (isBuiltinAssetType_(d.assetType)
          ? '<div class="fh-field">' +
              '<label for="fhFieldAssetQuery">対象を絞り込み検索</label>' +
              '<input id="fhFieldAssetQuery" class="fh-input" type="search" placeholder="名前・型式・ナンバーで絞り込み" value="' + escHtml_(d.assetQuery) + '">' +
            '</div>'
          : '<div class="fh-field"><label>&nbsp;</label><div class="fh-hint" style="margin-top:6px;">カスタムカテゴリはタグ名そのまま分類表示されます</div></div>') +
      '</div>' +
      (isBuiltinAssetType_(d.assetType)
        ? '<div class="fh-field">' +
            '<label for="fhFieldAssetId">紐付ける資産（' + escHtml_(getCategoryMeta_(d.assetType).label) + '）</label>' +
            '<select id="fhFieldAssetId" class="fh-select">' + assetOptsHtml + '</select>' +
            (canImportAssetCoords
              ? '<div class="fh-coord-actions"><button type="button" class="fh-btn" id="fhImportAssetCoordsBtn">📥 マスタに保存済みの位置を取り込む (' +
                Number(selectedAsset.lat).toFixed(5) + ', ' + Number(selectedAsset.lng).toFixed(5) + ')</button></div>'
              : '') +
          '</div>'
        : '') +
      iconFieldHtml +
      photoFieldHtml +
      '<div class="fh-field">' +
        '<label for="fhFieldCoords">位置座標（緯度, 経度 または Googleマップ共有URLをそのまま貼付）</label>' +
        '<input id="fhFieldCoords" class="fh-input" type="text" placeholder="例: 33.912345, 134.661234 または https://maps.google.com/..." value="' + escHtml_(d.latText) + '">' +
        '<div class="fh-coord-actions">' +
          '<button type="button" class="fh-btn" id="fhFormGpsBtn">📍 今の現在地を取得</button>' +
          '<button type="button" class="fh-btn" id="fhFormMapPickBtn">👆 地図をタップして指定</button>' +
        '</div>' +
        '<div class="fh-hint">座標を変更して保存すると補正位置として登録され、近くでの測位のずれでは動かなくなります。</div>' +
      '</div>' +
      '<div class="fh-field">' +
        '<label for="fhFieldShareUrl">Find Hub 直リンクURL（任意）</label>' +
        '<input id="fhFieldShareUrl" class="fh-input" type="url" placeholder="https://www.google.com/android/find/..." value="' + escHtml_(d.shareUrl) + '">' +
      '</div>' +
      '<div class="fh-field">' +
        '<label for="fhFieldMemo">メモ（置き場所・タグ電池など）</label>' +
        '<input id="fhFieldMemo" class="fh-input" type="text" placeholder="例: 運転席ダッシュボード裏" value="' + escHtml_(d.memo) + '">' +
      '</div>' +
      '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-top:6px;">' +
        '<label style="display:flex; align-items:center; gap:6px; font-size:12px; font-weight:700; cursor:pointer;">' +
          '<input type="checkbox" id="fhFieldEnabled"' + (d.enabled ? ' checked' : '') + '> 地図上に表示する' +
        '</label>' +
        '<div style="display:flex; gap:8px;">' +
          '<button type="button" class="fh-btn" id="fhFormCancelBtn">キャンセル</button>' +
          '<button type="button" class="fh-btn fh-btn-primary" id="fhFormSaveBtn">💾 保存する</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderListTab_(body) {
    var unlinkedCount = state_.trackers.filter(function (t) {
      return !isArchived_(t) && t.assetType === 'unlinked' && t.enabled !== false;
    }).length;
    var archivedCount = state_.trackers.filter(function (t) {
      return isArchived_(t);
    }).length;
    var viewingArchived = state_.modalFilterType === 'archived';
    var q = String(state_.modalQuery || '').trim().toLowerCase();
    var filtered = state_.trackers.filter(function (t) {
      if (viewingArchived) {
        if (!isArchived_(t)) return false;
      } else {
        if (isArchived_(t)) return false;
        if (state_.modalFilterType !== 'all' && t.assetType !== state_.modalFilterType) return false;
      }
      if (!q) return true;
      return String(t.findDeviceName || '').toLowerCase().indexOf(q) >= 0 ||
        String(t.findDeviceId || '').toLowerCase().indexOf(q) >= 0 ||
        String(t.assetName || '').toLowerCase().indexOf(q) >= 0 ||
        String(t.memo || '').toLowerCase().indexOf(q) >= 0;
    });

    var listHtml = '';
    if (!filtered.length) {
      listHtml = viewingArchived
        ? '<div class="fh-empty">候補に移動された端末はありません。削除した端末はここに候補として残ります。</div>'
        : '<div class="fh-empty">登録された Find タグがありません。「＋ タグを追加」または Webhook 自動同期で追加できます。</div>';
    } else {
      listHtml = '<div class="fh-list">' + filtered.map(function (t) {
        var meta = getCategoryMeta_(t.assetType);
        var hasPos = isValidCoords_(t.lat, t.lng);
        var timeInfo = formatRelativeAndAbsTime_(t.lastSeenAt || t.lastSyncedAt);
        var title = getDisplayTitle_(t);
        var photoUrl = getTrackerPhotoUrl_(t);
        var subParts = [];
        if (t.assetName && t.findDeviceName && t.assetName !== t.findDeviceName) {
          subParts.push('タグ: ' + t.findDeviceName);
        }
        if (t.findDeviceId) subParts.push('ID: ' + t.findDeviceId);
        if (hasPos) subParts.push('測位: ' + timeInfo.rel + ' (' + timeInfo.abs + ')');
        else subParts.push('位置未設定');
        if (hasPos && getPositionInfo_(t).mode === 'anchor') subParts.push('📌補正位置を表示中');
        if (t.memo) subParts.push('📝' + t.memo);

        var archived = isArchived_(t);
        var actionsHtml = archived
          ? '<button type="button" class="fh-btn fh-btn-primary" data-fh-row-act="restore" data-fh-id="' + escHtml_(t.id) + '">♻️ 復元する</button>' +
            '<button type="button" class="fh-btn" data-fh-row-act="edit" data-fh-id="' + escHtml_(t.id) + '">🔗 紐付け・編集</button>'
          : (hasPos ? '<button type="button" class="fh-btn fh-btn-blue" data-fh-row-act="focus" data-fh-id="' + escHtml_(t.id) + '">📍 地図</button>' : '') +
            '<button type="button" class="fh-btn" data-fh-row-act="history" data-fh-id="' + escHtml_(t.id) + '">📈 軌跡</button>' +
            '<button type="button" class="fh-btn" data-fh-row-act="edit" data-fh-id="' + escHtml_(t.id) + '">🔗 紐付け・編集</button>' +
            '<button type="button" class="fh-btn fh-btn-danger" data-fh-row-act="delete" data-fh-id="' + escHtml_(t.id) + '">削除</button>';

        return '<div class="fh-item-card' + (t.assetType === 'unlinked' ? ' is-unlinked' : '') + '">' +
          (photoUrl ? '<img class="fh-item-thumb" src="' + escHtml_(photoUrl) + '" alt="">' : '') +
          '<div class="fh-item-main">' +
            '<div class="fh-item-title">' +
              buildCategoryBadgeHtml_(t.assetType) +
              '<span>' + renderIconHtml_(getTrackerIcon_(t), 'fh-icon-svg-inline') + ' ' + escHtml_(title) + '</span>' +
              buildBatteryPillHtml_(t.battery) +
              (archived
                ? '<span class="fh-iw-badge fh-badge-unlinked">候補</span>'
                : (t.enabled === false ? '<span class="fh-iw-badge fh-badge-unlinked">非表示</span>' : '')) +
            '</div>' +
            '<div class="fh-item-sub">' + escHtml_(subParts.join(' ／ ')) + '</div>' +
          '</div>' +
          '<div class="fh-item-actions">' +
            actionsHtml +
          '</div>' +
        '</div>';
      }).join('') + '</div>';
    }

    body.innerHTML =
      (unlinkedCount > 0 && !viewingArchived
        ? '<div class="fh-unlinked-alert">' +
            '<span>⚠️ 自動同期で受信した未紐付けタグが <b>' + unlinkedCount + '件</b> あります。車両・農機・道具・資材と紐付けてください。</span>' +
            '<button type="button" class="fh-btn" id="fhShowUnlinkedBtn">未紐付けだけ表示</button>' +
          '</div>'
        : '') +
      '<div class="fh-toolbar">' +
        '<input id="fhModalSearchInput" class="fh-input" type="search" placeholder="タグ名・資産名・メモで検索..." value="' + escHtml_(state_.modalQuery) + '">' +
        '<select id="fhModalFilterSelect" class="fh-select">' +
          '<option value="all"' + (state_.modalFilterType === 'all' ? ' selected' : '') + '>すべて</option>' +
          '<option value="vehicle"' + (state_.modalFilterType === 'vehicle' ? ' selected' : '') + '>🛻 車両</option>' +
          '<option value="machine"' + (state_.modalFilterType === 'machine' ? ' selected' : '') + '>🚜 農機</option>' +
          '<option value="tool"' + (state_.modalFilterType === 'tool' ? ' selected' : '') + '>🔧 道具</option>' +
          '<option value="material"' + (state_.modalFilterType === 'material' ? ' selected' : '') + '>📦 資材</option>' +
          (Array.isArray(state_.categories) ? state_.categories.map(function (c) {
            return '<option value="' + escHtml_(c.key) + '"' + (state_.modalFilterType === c.key ? ' selected' : '') + '>' +
              escHtml_((c.emoji || '🏷️') + ' ' + c.label) + '</option>';
          }).join('') : '') +
          '<option value="unlinked"' + (state_.modalFilterType === 'unlinked' ? ' selected' : '') + '>🏷️ 未紐付</option>' +
          '<option value="archived"' + (state_.modalFilterType === 'archived' ? ' selected' : '') + '>🗂️ 候補 (' + archivedCount + ')</option>' +
        '</select>' +
        '<button type="button" class="fh-btn fh-btn-primary" id="fhOpenNewFormBtn">＋ タグを追加</button>' +
      '</div>' +
      (state_.formOpen ? buildFormHtml_() : '') +
      listHtml;

    var unlinkedBtn = document.getElementById('fhShowUnlinkedBtn');
    if (unlinkedBtn) {
      unlinkedBtn.onclick = function () {
        state_.modalFilterType = 'unlinked';
        renderModalContent_();
      };
    }

    var searchEl = document.getElementById('fhModalSearchInput');
    if (searchEl) {
      searchEl.oninput = function () {
        state_.modalQuery = searchEl.value;
        renderModalContent_();
        var nextEl = document.getElementById('fhModalSearchInput');
        if (nextEl) {
          nextEl.focus();
          nextEl.setSelectionRange(nextEl.value.length, nextEl.value.length);
        }
      };
    }

    var filterEl = document.getElementById('fhModalFilterSelect');
    if (filterEl) {
      filterEl.onchange = function () {
        state_.modalFilterType = filterEl.value || 'all';
        renderModalContent_();
      };
    }

    var newBtn = document.getElementById('fhOpenNewFormBtn');
    if (newBtn) {
      newBtn.onclick = function () {
        state_.formOpen = true;
        state_.editingId = '';
        state_.formDraft = defaultDraft_();
        renderModalContent_();
      };
    }

    if (state_.formOpen) {
      bindFormEvents_();
    }

    body.querySelectorAll('[data-fh-row-act]').forEach(function (btn) {
      btn.onclick = function () {
        var act = btn.getAttribute('data-fh-row-act');
        var id = btn.getAttribute('data-fh-id') || '';
        if (act === 'focus') {
          focusTrackerOnMap_(id);
        } else if (act === 'history') {
          closeFindHubManagerModal();
          openFindHubHistory_(id);
        } else if (act === 'edit') {
          var t = state_.trackers.find(function (x) { return x.id === id; });
          state_.formOpen = true;
          state_.editingId = id;
          state_.formDraft = defaultDraft_(t);
          if (isArchived_(t)) {
            state_.formDraft.restore = true;
            state_.formDraft.enabled = true;
          }
          renderModalContent_();
        } else if (act === 'restore') {
          restoreTracker_(id);
        } else if (act === 'delete') {
          deleteTracker_(id);
        }
      };
    });
  }

  function bindFormEvents_() {
    var closeForm = function () {
      state_.formOpen = false;
      state_.editingId = '';
      state_.formDraft = null;
      renderModalContent_();
    };
    var cancelBtn = document.getElementById('fhFormCancelBtn');
    var cancelTopBtn = document.getElementById('fhFormCancelTopBtn');
    if (cancelBtn) cancelBtn.onclick = closeForm;
    if (cancelTopBtn) cancelTopBtn.onclick = closeForm;

    var typeEl = document.getElementById('fhFieldAssetType');
    if (typeEl) {
      typeEl.onchange = function () {
        readFormIntoDraft_();
        state_.formDraft.assetType = typeEl.value || 'unlinked';
        state_.formDraft.assetId = '';
        state_.formDraft.assetName = '';
        state_.formDraft.assetQuery = '';
        renderModalContent_();
      };
    }

    var goAddCatBtn = document.getElementById('fhGoAddCategoryBtn');
    if (goAddCatBtn) {
      goAddCatBtn.onclick = function () {
        readFormIntoDraft_();
        state_.catEditingKey = '';
        state_.catDraft = { key: '', label: '', emoji: '🏷️', color: '#0284c7' };
        state_.modalTab = 'categories';
        renderModalContent_();
      };
    }

    var assetQueryEl = document.getElementById('fhFieldAssetQuery');
    if (assetQueryEl) {
      assetQueryEl.oninput = function () {
        readFormIntoDraft_();
        state_.formDraft.assetQuery = assetQueryEl.value;
        renderModalContent_();
        var nextQ = document.getElementById('fhFieldAssetQuery');
        if (nextQ) {
          nextQ.focus();
          nextQ.setSelectionRange(nextQ.value.length, nextQ.value.length);
        }
      };
    }

    var iconInput = document.getElementById('fhFieldIcon');
    var iconPreview = document.getElementById('fhIconPreview');
    var syncIconUi = function () {
      var v = iconInput ? String(iconInput.value || '').trim() : '';
      if (iconPreview) iconPreview.innerHTML = renderIconHtml_(v || getCategoryMeta_(state_.formDraft && state_.formDraft.assetType).emoji);
      document.querySelectorAll('.fh-icon-opt').forEach(function (b) {
        b.classList.toggle('is-active', (b.getAttribute('data-fh-icon') || '') === v);
      });
    };
    if (iconInput) {
      iconInput.oninput = syncIconUi;
    }
    document.querySelectorAll('.fh-icon-opt').forEach(function (b) {
      b.onclick = function () {
        if (!iconInput) return;
        iconInput.value = b.getAttribute('data-fh-icon') || '';
        syncIconUi();
      };
    });

    var assetSel = document.getElementById('fhFieldAssetId');
    if (assetSel) {
      assetSel.onchange = function () {
        readFormIntoDraft_();
        renderModalContent_();
      };
    }

    var importBtn = document.getElementById('fhImportAssetCoordsBtn');
    if (importBtn) {
      importBtn.onclick = function () {
        readFormIntoDraft_();
        var asset = findAssetRecord_(state_.formDraft.assetType, state_.formDraft.assetId);
        if (asset && isValidCoords_(asset.lat, asset.lng)) {
          state_.formDraft.latText = Number(asset.lat).toFixed(6) + ', ' + Number(asset.lng).toFixed(6);
          renderModalContent_();
          showToast_('マスタ座標を取り込みました', 'success');
        }
      };
    }

    var gpsBtn = document.getElementById('fhFormGpsBtn');
    if (gpsBtn) {
      gpsBtn.onclick = function () {
        if (!navigator.geolocation) {
          showToast_('この端末は現在地取得に対応していません', 'error');
          return;
        }
        showToast_('現在地を取得中...', 'info');
        navigator.geolocation.getCurrentPosition(
          function (pos) {
            readFormIntoDraft_();
            state_.formDraft.latText =
              pos.coords.latitude.toFixed(6) + ', ' + pos.coords.longitude.toFixed(6);
            renderModalContent_();
            showToast_('現在地を入力欄へ反映しました', 'success');
          },
          function (err) {
            showToast_('現在地取得に失敗しました: ' + (err && err.message ? err.message : ''), 'error');
          },
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
        );
      };
    }

    var mapPickBtn = document.getElementById('fhFormMapPickBtn');
    if (mapPickBtn) {
      mapPickBtn.onclick = function () {
        startMapPick_('form', state_.editingId);
      };
    }

    var applyPhotoFile = function (file) {
      if (!file) return;
      readFormIntoDraft_();
      readPhotoFileAsDataUrl_(file).then(function (dataUrl) {
        if (!state_.formDraft) state_.formDraft = defaultDraft_();
        state_.formDraft.photoBase64 = dataUrl;
        state_.formDraft.photoPreview = dataUrl;
        state_.formDraft.clearPhoto = false;
        renderModalContent_();
      }).catch(function (err) {
        showToast_((err && err.message) || '写真の読み込みに失敗しました', 'error');
      });
    };
    var cameraInput = document.getElementById('fhFieldPhotoCamera');
    var fileInput = document.getElementById('fhFieldPhotoFile');
    if (cameraInput) {
      cameraInput.onchange = function () {
        applyPhotoFile(cameraInput.files && cameraInput.files[0]);
      };
    }
    if (fileInput) {
      fileInput.onchange = function () {
        applyPhotoFile(fileInput.files && fileInput.files[0]);
      };
    }
    var clearPhotoBtn = document.getElementById('fhClearPhotoBtn');
    if (clearPhotoBtn) {
      clearPhotoBtn.onclick = function () {
        readFormIntoDraft_();
        if (!state_.formDraft) return;
        state_.formDraft.photo = '';
        state_.formDraft.photoBase64 = '';
        state_.formDraft.photoPreview = '';
        state_.formDraft.clearPhoto = true;
        renderModalContent_();
      };
    }

    var saveBtn = document.getElementById('fhFormSaveBtn');
    if (saveBtn) {
      saveBtn.onclick = saveFormTracker_;
    }
  }

  async function saveFormTracker_() {
    readFormIntoDraft_();
    var d = state_.formDraft;
    if (!d) return;

    var coords = parseCoordsFromInput_(d.latText);
    if (String(d.latText || '').trim() && !coords) {
      showToast_('座標の形式が正しくありません（例: 33.912345, 134.661234 または GoogleマップURL）', 'error');
      return;
    }
    if (!String(d.findDeviceName || '').trim() && !String(d.assetName || '').trim()) {
      showToast_('タグ名または紐付ける資産を入力してください', 'error');
      return;
    }
    var btn = document.getElementById('fhFormSaveBtn');
    if (btn) btn.disabled = true;
    try {
      var payload = {
        id: d.id || undefined,
        findDeviceName: String(d.findDeviceName || '').trim(),
        findDeviceId: String(d.findDeviceId || '').trim(),
        assetType: d.assetType || 'unlinked',
        assetId: isBuiltinAssetType_(d.assetType) ? String(d.assetId || '').trim() : '',
        assetName: isBuiltinAssetType_(d.assetType) ? String(d.assetName || '').trim() : '',
        icon: String(d.icon || '').trim().slice(0, ICON_MAX_LEN),
        photo: d.clearPhoto ? '' : String(d.photo || '').trim(),
        shareUrl: String(d.shareUrl || '').trim(),
        memo: String(d.memo || '').trim(),
        enabled: !!d.enabled
      };
      // 座標を触っていなければ送らない（編集中に届いた新しい測位を古い値で上書きしない）
      if (!d.id || String(d.latText || '').trim() !== String(d.latOriginal || '')) {
        payload.lat = coords ? coords.lat : null;
        payload.lng = coords ? coords.lng : null;
        if (coords) payload.setAnchor = true;
      }
      if (d.restore) payload.restore = true;
      if (d.clearPhoto) payload.clearPhoto = true;
      if (d.photoBase64 && !d.clearPhoto) payload.photoBase64 = d.photoBase64;
      var res = await global.callGAS('findHub_saveTracker', { item: payload });
      if (res && Array.isArray(res.items)) state_.trackers = res.items;
      state_.formOpen = false;
      state_.editingId = '';
      state_.formDraft = null;
      await refreshScheduleFindHub({ includeAssets: true, showToast: false });
      state_.findInUse = hasActiveFindTrackers_();
      applyFindAvailability_();
      if (state_.findInUse && !state_.active) {
        toggleScheduleFindHubLayer(true, { persist: false, showBar: true });
      } else if (state_.active) {
        ensureMapBar_();
        renderMarkers_();
      } else {
        updateCountBadges_();
      }
      renderModalContent_();
      showToast_('Find 連携タグを保存しました', 'success');
    } catch (err) {
      showToast_((err && err.message) || '保存に失敗しました', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function deleteTracker_(id) {
    var t = state_.trackers.find(function (x) { return x.id === id; });
    var label = getDisplayTitle_(t) || id;
    var msg = '「' + label + '」を候補に移動しますか？\n（地図表示・通知・履歴保存から除外され、あとから候補一覧から復元できます）';
    var ok = true;
    if (typeof global.customConfirm === 'function') {
      ok = await global.customConfirm(msg);
    } else if (typeof global.confirm === 'function') {
      ok = global.confirm(msg);
    }
    if (!ok) return;
    try {
      var res = await global.callGAS('findHub_deleteTracker', { id: id });
      if (res && Array.isArray(res.items)) state_.trackers = res.items;
      if (state_.selectedId === id) state_.selectedId = '';
      state_.findInUse = hasActiveFindTrackers_();
      applyFindAvailability_();
      if (state_.active) {
        ensureMapBar_();
        renderMarkers_();
      } else {
        updateCountBadges_();
      }
      renderModalContent_();
      showToast_('候補に移動しました', 'success');
    } catch (err) {
      showToast_((err && err.message) || '候補への移動に失敗しました', 'error');
    }
  }

  async function restoreTracker_(id) {
    try {
      var res = await global.callGAS('findHub_restoreTracker', { id: id });
      if (res && Array.isArray(res.items)) state_.trackers = res.items;
      state_.findInUse = hasActiveFindTrackers_();
      applyFindAvailability_();
      if (state_.findInUse && !state_.active) {
        toggleScheduleFindHubLayer(true, { persist: false, showBar: true });
      } else if (state_.active) {
        ensureMapBar_();
        renderMarkers_();
      } else {
        updateCountBadges_();
      }
      renderModalContent_();
      showToast_('端末を復元しました', 'success');
    } catch (err) {
      showToast_((err && err.message) || '復元に失敗しました', 'error');
    }
  }

  function copyText_(text, label) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast_((label || 'テキスト') + 'をコピーしました', 'success');
      }).catch(function () {
        showToast_('コピーに失敗しました', 'error');
      });
    } else {
      showToast_('このブラウザでは自動コピーに対応していません', 'error');
    }
  }

  function renderWebhookTab_(body) {
    var cfg = state_.webhookConfig || {};
    var webhookUrl = state_.webhookUrl || 'https://<your-project>.supabase.co/functions/v1/find-hub-sync';
    var tokenSample = state_.revealedToken || '<発行したトークン (pmfh_...)>';
    var lastAtInfo = cfg.lastWebhookAt ? formatRelativeAndAbsTime_(cfg.lastWebhookAt) : null;

    if (!state_.isAdmin) {
      var roHistEnabled = cfg.historyEnabled !== false;
      var roHistMin = Math.max(1, Math.min(60, Math.round(Number(cfg.historyIntervalMinutes) || 3)));
      var roHistDist = Math.max(0, Math.min(500, Math.round(cfg.historyMinDistanceM != null ? Number(cfg.historyMinDistanceM) : 15)));
      body.innerHTML =
        '<div class="fh-webhook-box">' +
          '<div style="font-size:13px; font-weight:800; color:#0f172a; margin-bottom:6px;">🔄 自動同期の稼働状況</div>' +
          '<div class="fh-iw-meta" style="margin-bottom:0;">' +
            '<div class="fh-iw-row"><span>自動同期受信</span><strong>' + (cfg.webhookEnabled ? '✅ 有効' : '⏸️ 停止中') + '</strong></div>' +
            '<div class="fh-iw-row"><span>同期トークン</span><strong>' + (cfg.hasToken ? '発行済み' : '未発行') + '</strong></div>' +
            '<div class="fh-iw-row"><span>最終受信</span><strong>' +
              (lastAtInfo
                ? escHtml_(lastAtInfo.rel + ' (' + lastAtInfo.abs + ') [' + (cfg.lastWebhookSource || 'webhook') + ' / ' + String(cfg.lastWebhookCount || 0) + '件]')
                : 'まだ受信履歴はありません') +
            '</strong></div>' +
            '<div class="fh-iw-row"><span>位置履歴の自動保存</span><strong>' +
              (roHistEnabled ? ('✅ 有効（' + roHistMin + '分おき・' + roHistDist + 'm以上移動時／無期限保持）') : '⏸️ 停止中') +
            '</strong></div>' +
          '</div>' +
        '</div>' +
        '<div class="fh-readonly-note">' +
          '<b>🔐 管理者専用設定について</b><br>' +
          '同期トークンの発行・再発行や Webhook 自動同期設定の変更は、<b>管理者（developer / owner / admin）アカウント</b>で行えます。<br>' +
          '同じ組織（テナント）にログインしているメンバーは、管理者が自動同期を設定すると全員がそのまま地図上で最新の位置を確認できます。' +
        '</div>';
      return;
    }

    var haConfigYaml =
      '# configuration.yaml に追記（全 Find Hub / device_tracker を一括自動送信・電池/最終測位時刻対応）\n' +
      'rest_command:\n' +
      '  sync_jounetsu_find_hub:\n' +
      '    url: "' + webhookUrl + '"\n' +
      '    method: POST\n' +
      '    content_type: "application/json"\n' +
      '    headers:\n' +
      '      X-Find-Token: "' + tokenSample + '"\n' +
      '    payload: >-\n' +
      '      {%- set items = namespace(list=[]) -%}\n' +
      '      {%- for e in states.device_tracker\n' +
      '          | selectattr(\'attributes.latitude\', \'defined\')\n' +
      '          | selectattr(\'attributes.longitude\', \'defined\')\n' +
      '          | rejectattr(\'entity_id\', \'search\', \'_last_location$\') -%}\n' +
      '        {%- set ns = namespace(batt=none, seen=none) -%}\n' +
      '        {%- set batt_attr = e.attributes.battery_level | default(e.attributes.battery | default(none)) -%}\n' +
      '        {%- if batt_attr is not none and is_number(batt_attr) -%}\n' +
      '          {%- set ns.batt = batt_attr | float -%}\n' +
      '        {%- else -%}\n' +
      '          {%- for sid in [\n' +
      '            \'sensor.\' ~ e.object_id ~ \'_ble_battery\',\n' +
      '            \'sensor.\' ~ e.object_id ~ \'_battery\',\n' +
      '            \'sensor.\' ~ e.object_id ~ \'_battery_level\'\n' +
      '          ] -%}\n' +
      '            {%- if ns.batt is none -%}\n' +
      '              {%- set sv = states(sid) -%}\n' +
      '              {%- if sv not in [\'unknown\', \'unavailable\', \'none\', \'\'] and is_number(sv) -%}\n' +
      '                {%- set ns.batt = sv | float -%}\n' +
      '              {%- endif -%}\n' +
      '            {%- endif -%}\n' +
      '          {%- endfor -%}\n' +
      '        {%- endif -%}\n' +
      '        {%- set did = device_id(e.entity_id) -%}\n' +
      '        {%- if ns.batt is none and did -%}\n' +
      '          {%- for ent_id in device_entities(did) -%}\n' +
      '            {%- if ns.batt is none and ent_id.startswith(\'sensor.\') and state_attr(ent_id, \'device_class\') == \'battery\' -%}\n' +
      '              {%- set sv = states(ent_id) -%}\n' +
      '              {%- if sv not in [\'unknown\', \'unavailable\', \'none\', \'\'] and is_number(sv) -%}\n' +
      '                {%- set ns.batt = sv | float -%}\n' +
      '              {%- endif -%}\n' +
      '            {%- endif -%}\n' +
      '          {%- endfor -%}\n' +
      '        {%- endif -%}\n' +
      '        {%- set seen_attr = e.attributes.last_seen | default(none) -%}\n' +
      '        {%- if seen_attr not in [none, \'\', \'unknown\', \'unavailable\', \'None\'] -%}\n' +
      '          {%- set ns.seen = (seen_attr | float) if is_number(seen_attr) else (seen_attr | string) -%}\n' +
      '        {%- else -%}\n' +
      '          {%- set seen_s = states(\'sensor.\' ~ e.object_id ~ \'_last_seen\') -%}\n' +
      '          {%- if seen_s not in [\'unknown\', \'unavailable\', \'none\', \'\'] -%}\n' +
      '            {%- set ns.seen = seen_s -%}\n' +
      '          {%- endif -%}\n' +
      '        {%- endif -%}\n' +
      '        {%- if ns.seen is none and did -%}\n' +
      '          {%- for ent_id in device_entities(did) -%}\n' +
      '            {%- if ns.seen is none and ent_id.startswith(\'sensor.\') and state_attr(ent_id, \'device_class\') == \'timestamp\' and \'last_seen\' in ent_id -%}\n' +
      '              {%- set sv = states(ent_id) -%}\n' +
      '              {%- if sv not in [\'unknown\', \'unavailable\', \'none\', \'\'] -%}\n' +
      '                {%- set ns.seen = sv -%}\n' +
      '              {%- endif -%}\n' +
      '            {%- endif -%}\n' +
      '          {%- endfor -%}\n' +
      '        {%- endif -%}\n' +
      '        {%- set acc = e.attributes.accuracy_m | default(e.attributes.gps_accuracy | default(none), true) -%}\n' +
      '        {%- set items.list = items.list + [{\n' +
      '          "deviceId": e.entity_id,\n' +
      '          "deviceName": e.name,\n' +
      '          "lat": e.attributes.measured_latitude | default(e.attributes.latitude, true),\n' +
      '          "lng": e.attributes.measured_longitude | default(e.attributes.longitude, true),\n' +
      '          "accuracy": none if e.attributes.accuracy_estimated | default(false) else acc,\n' +
      '          "battery": ns.batt,\n' +
      '          "lastSeenAt": ns.seen if ns.seen is not none else e.last_updated.isoformat(),\n' +
      '          "lastSeenEstimated": ns.seen is none\n' +
      '        }] -%}\n' +
      '      {%- endfor -%}\n' +
      '      {{ {"source": "home_assistant", "devices": items.list} | tojson }}';

    var haAutoYaml =
      '# automations.yaml に追記（位置変化で即時送信[15秒集約]＋3分おきバックアップ＆起動時）\n' +
      '- id: "jounetsu_find_hub_sync_realtime"\n' +
      '  alias: "情熱MAPへFind Hub全タグを自動同期（即時＋定期）"\n' +
      '  mode: restart\n' +
      '  trigger:\n' +
      '    - platform: event\n' +
      '      event_type: state_changed\n' +
      '      id: "changed"\n' +
      '    - platform: time_pattern\n' +
      '      minutes: "/3"\n' +
      '      id: "periodic"\n' +
      '    - platform: homeassistant\n' +
      '      event: start\n' +
      '      id: "startup"\n' +
      '  condition:\n' +
      '    - condition: or\n' +
      '      conditions:\n' +
      '        - condition: trigger\n' +
      '          id:\n' +
      '            - "periodic"\n' +
      '            - "startup"\n' +
      '        - condition: template\n' +
      '          value_template: >-\n' +
      '            {% set eid = trigger.event.data.entity_id | default(\'\') %}\n' +
      '            {% set ns = trigger.event.data.new_state %}\n' +
      '            {% set os = trigger.event.data.old_state %}\n' +
      '            {{ eid.startswith(\'device_tracker.\')\n' +
      '               and not eid.endswith(\'_last_location\')\n' +
      '               and ns is not none\n' +
      '               and ns.attributes.latitude is defined\n' +
      '               and ns.attributes.longitude is defined\n' +
      '               and (os is none\n' +
      '                    or os.attributes.latitude | default(none) != ns.attributes.latitude\n' +
      '                    or os.attributes.longitude | default(none) != ns.attributes.longitude) }}\n' +
      '  action:\n' +
      '    - if:\n' +
      '        - condition: trigger\n' +
      '          id: "changed"\n' +
      '      then:\n' +
      '        - delay:\n' +
      '            seconds: 15\n' +
      '    - service: rest_command.sync_jounetsu_find_hub';

    var curlSnippet =
      'curl -X POST "' + webhookUrl + '" \\\n' +
      '  -H "Content-Type: application/json" \\\n' +
      '  -H "X-Find-Token: ' + tokenSample + '" \\\n' +
      '  -d \'{"source":"macrodroid","deviceId":"tag_1","deviceName":"軽トラ1号","lat":33.912345,"lng":134.661234,"accuracy":15,"battery":85}\'';

    var testResultHtml = '';
    if (state_.testResult) {
      testResultHtml = '<div class="fh-test-result ' + (state_.testResult.ok ? 'is-ok' : 'is-err') + '">' +
        escHtml_(state_.testResult.message) + '</div>';
    }

    var histEnabled = cfg.historyEnabled !== false;
    var histIntervalMin = Math.max(1, Math.min(60, Math.round(Number(cfg.historyIntervalMinutes) || 3)));
    var histMinDistM = Math.max(0, Math.min(500, Math.round(cfg.historyMinDistanceM != null ? Number(cfg.historyMinDistanceM) : 15)));
    // 現在の設定値が候補にないと先頭の項目が選ばれて見え、そのまま保存すると値が変わるため必ず候補に含める
    var withCurrent = function (list, current) {
      return (list.indexOf(current) >= 0 ? list : list.concat(current)).sort(function (a, b) { return a - b; });
    };
    var histIntervalOpts = withCurrent([1, 3, 5, 10, 15, 30, 60], histIntervalMin).map(function (v) {
      return '<option value="' + v + '"' + (histIntervalMin === v ? ' selected' : '') + '>' + v + '分おき</option>';
    }).join('');
    var histDistOpts = withCurrent([0, 10, 15, 25, 50, 100, 200], histMinDistM).map(function (v) {
      var lbl = v === 0 ? '0m（静止中も毎回記録）' : (v + 'm 以上の移動時のみ');
      return '<option value="' + v + '"' + (histMinDistM === v ? ' selected' : '') + '>' + lbl + '</option>';
    }).join('');

    body.innerHTML =
      '<div class="fh-callout-warn">' +
        '<b>🏷️ UGREEN FineTrack ＆ 現場スマホの設定ポイント</b><br>' +
        '・Android（Google Find Hub）で使う場合は <b>FineTrack G / Slim G / Finder Duo</b> を選択してください（<b>FineTrack Smart Finder は iPhone 専用</b>のため不可）。<br>' +
        '・現場の Android スマホで「Find Hub → 設定 → オフラインのデバイスを探す → <b>すべてのエリアのネットワークを使用</b>」を ON にすると、圃場でも測位が安定します。<br>' +
        '・Home Assistant の <b>GoogleFindMy-HA</b> は <b>v1.7.3 以降</b>に更新し、タグごとの「<b>Automatic location polling</b>」が ON か必ず確認してください（<b>初期値は OFF</b> で、OFF のままだと位置が自動更新されません）。取得間隔は 5〜1440 分で設定でき、Google から新しい位置が届くのは最短でも 5〜10 分おきです。<br>' +
        '・精度を保つため、同じ設定画面の <code>accuracy_gate_enabled</code> と <code>outlier_hold_enabled</code> は ON のままにしてください。「<b>ローカル Bluetooth 解決（Local BLE）</b>」を ON にすると BLE バッテリー残量も同期されます。<br>' +
        '・以前に下記 1-A を設定済みの場合は、<code>payload</code> 部分だけを最新の内容に差し替えてください（同期トークンの再発行は不要）。' +
      '</div>' +
      '<div class="fh-callout-warn">' +
        '<b>📌 いつも同じ方向にずれるタグは「位置を補正」</b><br>' +
        'タグの位置は近くを通ったスマホの位置から推定されるため、数十m ずれ続けることがあります。地図のタグを開いて「<b>位置を補正</b>」か「<b>現在地で補正</b>」で正しい場所を登録すると、その近くにいる間は補正位置を表示し、離れると測位した位置に切り替わります。' +
      '</div>' +
      '<div class="fh-webhook-box">' +
        '<div style="font-size:13px; font-weight:800; color:#0f172a; margin-bottom:6px;">📡 1テナント自動同期の仕組み</div>' +
        '<div style="font-size:12px; color:#475569; line-height:1.55;">' +
          'Google Find Hub は E2EE（暗号化）のため公式 API がありません。事務所 PC や Raspberry Pi の Home Assistant（Google Find My Device 連携）から下記 Webhook へ<b>位置変化で即時送信（15秒集約）＋ 3分おきバックアップ</b>で一括送信すると、<b>同じ組織の全スタッフが予定確認・作業画面・管理画面のすべてから確認</b>できます。静止していたタグが 5 分以内に 100m 以上動いた場合は、全メンバーへ急移動通知が届きます。' +
        '</div>' +
      '</div>' +
      '<div class="fh-webhook-box">' +
        '<div style="font-size:13px; font-weight:800; color:#0f172a; margin-bottom:6px;">📈 位置履歴の自動保存設定</div>' +
        '<label style="display:flex; align-items:center; gap:6px; font-size:12px; font-weight:800; cursor:pointer; margin-bottom:8px;">' +
          '<input type="checkbox" id="fhHistoryEnabledChk"' + (histEnabled ? ' checked' : '') + '>' +
          ' トラッカーの移動履歴を自動保存する' +
        '</label>' +
        '<div class="fh-grid-2">' +
          '<div class="fh-field" style="margin-bottom:6px;">' +
            '<label for="fhHistoryIntervalSelect">保存間隔</label>' +
            '<select id="fhHistoryIntervalSelect" class="fh-select">' + histIntervalOpts + '</select>' +
          '</div>' +
          '<div class="fh-field" style="margin-bottom:6px;">' +
            '<label for="fhHistoryMinDistSelect">移動距離しきい値</label>' +
            '<select id="fhHistoryMinDistSelect" class="fh-select">' + histDistOpts + '</select>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-top:4px;">' +
          '<span class="fh-hint" style="margin-top:0;">保存データは無期限保持（自動削除なし）です。手動/GPS/地図タップ更新時は 5m 以上の変更で即記録されます。</span>' +
          '<button type="button" class="fh-btn fh-btn-primary" id="fhSaveHistorySettingsBtn">💾 履歴設定を保存</button>' +
        '</div>' +
      '</div>' +
      '<div class="fh-webhook-box">' +
        '<div class="fh-field">' +
          '<label>受信 Webhook URL</label>' +
          '<div class="fh-code-row">' +
            '<input id="fhWebhookUrlInput" class="fh-input" type="text" readonly value="' + escHtml_(webhookUrl) + '">' +
            '<button type="button" class="fh-btn" id="fhCopyWebhookUrlBtn">コピー</button>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-top:8px;">' +
          '<label style="display:flex; align-items:center; gap:6px; font-size:12px; font-weight:800; cursor:pointer;">' +
            '<input type="checkbox" id="fhWebhookEnabledChk"' + (cfg.webhookEnabled ? ' checked' : '') + (cfg.hasToken ? '' : ' disabled') + '>' +
            ' 自動同期（Webhook受信）を有効にする' +
          '</label>' +
          '<button type="button" class="fh-btn fh-btn-primary" id="fhRotateTokenBtn">🔑 同期トークンを' + (cfg.hasToken ? '再発行' : '発行') + '</button>' +
        '</div>' +
        '<div class="fh-hint" style="margin-top:8px;">' +
          'トークン状態: <b>' + (cfg.hasToken ? ('発行済み (' + escHtml_(cfg.tokenPrefix || 'pmfh_...') + '...)') : '未発行') + '</b>' +
          (lastAtInfo ? (' ／ 最終受信: <b>' + escHtml_(lastAtInfo.rel + ' (' + lastAtInfo.abs + ')') + '</b> [' + escHtml_(cfg.lastWebhookSource || 'webhook') + ', ' + escHtml_(String(cfg.lastWebhookCount || 0)) + '件]') : ' ／ まだ受信履歴はありません') +
        '</div>' +
        (state_.revealedToken
          ? '<div class="fh-token-reveal">' +
              '<div style="font-size:12px; font-weight:800; margin-bottom:6px;">✅ 新しい同期トークン（この画面を閉じると再表示できません。必ずコピーしてください）</div>' +
              '<div class="fh-code-row">' +
                '<input id="fhRevealedTokenInput" class="fh-input" type="text" readonly value="' + escHtml_(state_.revealedToken) + '">' +
                '<button type="button" class="fh-btn fh-btn-primary" id="fhCopyTokenBtn">トークンをコピー</button>' +
              '</div>' +
            '</div>'
          : '') +
        '<div class="fh-test-box">' +
          '<div style="font-size:12px; font-weight:800; color:#0f172a; margin-bottom:6px;">🧪 テスト受信（疎通確認）</div>' +
          (state_.revealedToken
            ? '<div class="fh-hint" style="margin-top:0; margin-bottom:6px;">発行したばかりのトークンを使って Webhook 受信テストを実行できます。</div>'
            : '<div class="fh-field" style="margin-bottom:6px;">' +
                '<input id="fhTestTokenInput" class="fh-input" type="password" placeholder="控えの同期トークン (pmfh_...) を貼り付け" value="' + escHtml_(state_.testTokenInput) + '">' +
              '</div>') +
          '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<button type="button" class="fh-btn fh-btn-blue" id="fhSendTestWebhookBtn"' + (cfg.hasToken ? '' : ' disabled') + '>🧪 テスト位置を送信して確認</button>' +
            '<span class="fh-hint" style="margin-top:0;">テスト用タグ「🧪 疎通テスト（削除OK）」で受信確認します</span>' +
          '</div>' +
          testResultHtml +
        '</div>' +
      '</div>' +
      '<div class="fh-webhook-box">' +
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px;">' +
          '<b style="font-size:12px;">1-A. Home Assistant（configuration.yaml：全タグ一括送信）</b>' +
          '<button type="button" class="fh-btn" id="fhCopyHaBtn">コピー</button>' +
        '</div>' +
        '<div class="fh-hint" style="margin-top:0;">タグを追加しても YAML 書き換え不要で、すべての位置付きトラッカーを一括送信します。</div>' +
        '<pre class="fh-pre">' + escHtml_(haConfigYaml) + '</pre>' +
      '</div>' +
      '<div class="fh-webhook-box">' +
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px;">' +
          '<b style="font-size:12px;">1-B. Home Assistant（automations.yaml：位置変化で即時送信［15秒集約］＋ 3分おきバックアップ）</b>' +
          '<button type="button" class="fh-btn" id="fhCopyHaAutoBtn">コピー</button>' +
        '</div>' +
        '<pre class="fh-pre">' + escHtml_(haAutoYaml) + '</pre>' +
      '</div>' +
      '<div class="fh-webhook-box">' +
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px;">' +
          '<b style="font-size:12px;">2. MacroDroid / Tasker / OwnTracks・curl テスト例</b>' +
          '<button type="button" class="fh-btn" id="fhCopyCurlBtn">コピー</button>' +
        '</div>' +
        '<div class="fh-hint">OwnTracks 形式（<code>{"_type":"location","tid":"...","lat":...,"lon":...}</code>）の POST にも対応しています。</div>' +
        '<pre class="fh-pre">' + escHtml_(curlSnippet) + '</pre>' +
      '</div>';

    var copyUrlBtn = document.getElementById('fhCopyWebhookUrlBtn');
    if (copyUrlBtn) copyUrlBtn.onclick = function () { copyText_(webhookUrl, 'Webhook URL'); };

    var copyTokenBtn = document.getElementById('fhCopyTokenBtn');
    if (copyTokenBtn) copyTokenBtn.onclick = function () { copyText_(state_.revealedToken, '同期トークン'); };

    var copyHaBtn = document.getElementById('fhCopyHaBtn');
    if (copyHaBtn) copyHaBtn.onclick = function () { copyText_(haConfigYaml, 'configuration.yaml 例'); };

    var copyHaAutoBtn = document.getElementById('fhCopyHaAutoBtn');
    if (copyHaAutoBtn) copyHaAutoBtn.onclick = function () { copyText_(haAutoYaml, 'automations.yaml 例'); };

    var copyCurlBtn = document.getElementById('fhCopyCurlBtn');
    if (copyCurlBtn) copyCurlBtn.onclick = function () { copyText_(curlSnippet, 'テストコマンド'); };

    var testTokenEl = document.getElementById('fhTestTokenInput');
    if (testTokenEl) {
      testTokenEl.oninput = function () {
        state_.testTokenInput = testTokenEl.value;
      };
    }

    var testBtn = document.getElementById('fhSendTestWebhookBtn');
    if (testBtn) {
      testBtn.onclick = async function () {
        var tk = String(state_.revealedToken || state_.testTokenInput || '').trim();
        if (!tk) {
          state_.testResult = { ok: false, message: '同期トークン (pmfh_...) を入力してください（未控えの場合は「同期トークンを発行」から取得できます）' };
          renderModalContent_();
          return;
        }
        testBtn.disabled = true;
        state_.testResult = null;
        try {
          var map = resolveMainGoogleMap_();
          var center = map ? map.getCenter() : null;
          var lat = center ? Math.round(center.lat() * 1e6) / 1e6 : 33.91;
          var lng = center ? Math.round(center.lng() * 1e6) / 1e6 : 134.66;
          var resp = await fetch(webhookUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Find-Token': tk
            },
            body: JSON.stringify({
              source: 'schedule_test',
              devices: [{
                deviceId: 'test_ping_check',
                deviceName: '🧪 疎通テスト（削除OK）',
                lat: lat,
                lng: lng,
                accuracy: 15,
                battery: 100
              }]
            })
          });
          var json = await resp.json().catch(function () { return null; });
          if (!resp.ok || !json || !json.ok) {
            throw new Error((json && json.error) || ('HTTP ' + resp.status));
          }
          var histMsg = (typeof json.historySaved === 'number')
            ? (' / 履歴保存: ' + json.historySaved + '件')
            : '';
          state_.testResult = {
            ok: true,
            message: '✅ 疎通成功！（更新: ' + (json.updated || 0) + '件 / 新規: ' + (json.created || 0) + '件' + histMsg + '）一覧タブと最終受信時刻を更新しました。'
          };
          await refreshScheduleFindHub({ includeAssets: false, showToast: false });
        } catch (err) {
          state_.testResult = {
            ok: false,
            message: '❌ 疎通失敗: ' + ((err && err.message) || String(err))
          };
          renderModalContent_();
        } finally {
          testBtn.disabled = false;
        }
      };
    }

    var rotateBtn = document.getElementById('fhRotateTokenBtn');
    if (rotateBtn) {
      rotateBtn.onclick = async function () {
        if (cfg.hasToken) {
          var ok = true;
          if (typeof global.customConfirm === 'function') {
            ok = await global.customConfirm('既存の同期トークンは無効になります。新しいトークンを発行しますか？');
          } else if (typeof global.confirm === 'function') {
            ok = global.confirm('既存の同期トークンは無効になります。新しいトークンを発行しますか？');
          }
          if (!ok) return;
        }
        rotateBtn.disabled = true;
        try {
          var res = await global.callGAS('findHub_rotateWebhookToken', {});
          if (res && res.token) state_.revealedToken = res.token;
          state_.testResult = null;
          state_.webhookConfig = Object.assign({}, state_.webhookConfig, {
            hasToken: true,
            tokenPrefix: (res && res.tokenPrefix) || state_.webhookConfig.tokenPrefix,
            webhookEnabled: true
          });
          renderModalContent_();
          showToast_('新しい同期トークンを発行しました', 'success');
        } catch (err) {
          showToast_((err && err.message) || 'トークンの発行に失敗しました', 'error');
        } finally {
          rotateBtn.disabled = false;
        }
      };
    }

    var enChk = document.getElementById('fhWebhookEnabledChk');
    if (enChk) {
      enChk.onchange = async function () {
        enChk.disabled = true;
        try {
          var res = await global.callGAS('findHub_setWebhookEnabled', { enabled: !!enChk.checked });
          state_.webhookConfig = Object.assign({}, state_.webhookConfig, res || { webhookEnabled: !!enChk.checked });
          renderModalContent_();
          showToast_(enChk.checked ? '自動同期 Webhook を有効にしました' : '自動同期 Webhook を停止しました', 'success');
        } catch (err) {
          enChk.checked = !enChk.checked;
          showToast_((err && err.message) || '設定の更新に失敗しました', 'error');
        } finally {
          enChk.disabled = false;
        }
      };
    }

    var saveHistBtn = document.getElementById('fhSaveHistorySettingsBtn');
    if (saveHistBtn) {
      saveHistBtn.onclick = async function () {
        var hEnEl = document.getElementById('fhHistoryEnabledChk');
        var hIntEl = document.getElementById('fhHistoryIntervalSelect');
        var hDistEl = document.getElementById('fhHistoryMinDistSelect');
        var payload = {
          historyEnabled: hEnEl ? !!hEnEl.checked : true,
          historyIntervalMinutes: hIntEl ? Number(hIntEl.value) : 3,
          historyMinDistanceM: hDistEl ? Number(hDistEl.value) : 15
        };
        saveHistBtn.disabled = true;
        try {
          var res = await global.callGAS('findHub_setHistorySettings', payload);
          state_.webhookConfig = Object.assign({}, state_.webhookConfig, res || payload);
          renderModalContent_();
          showToast_('位置履歴の保存設定を更新しました', 'success');
        } catch (err) {
          showToast_((err && err.message) || '履歴設定の更新に失敗しました', 'error');
        } finally {
          saveHistBtn.disabled = false;
        }
      };
    }
  }

  function renderCategoriesTab_(body) {
    var draft = state_.catDraft || { key: '', label: '', emoji: '🏷️', color: '#0284c7' };
    var isEdit = !!draft.key;
    var cats = Array.isArray(state_.categories) ? state_.categories : [];

    var emojiChoices = ['🔑', '👤', '📦', '🧺', '🧰', '🛒', '🏠', '🚰', '⚡', '🔋', '🧯', '🌾', '📱', '🎒', '🏷️', '⭐'];
    var emojiBtnsHtml = emojiChoices.map(function (em) {
      var act = draft.emoji === em ? ' is-selected' : '';
      return '<button type="button" class="fh-icon-chip' + act + '" data-fh-cat-emoji="' + escHtml_(em) + '">' + escHtml_(em) + '</button>';
    }).join('');

    var colorBtnsHtml = CATEGORY_COLOR_PRESETS.map(function (p) {
      var sel = String(draft.color || '').toLowerCase() === p.color;
      return '<button type="button" class="fh-btn" data-fh-cat-color="' + escHtml_(p.color) + '" title="' + escHtml_(p.name) + '" style="padding:4px 10px; border:2px solid ' + (sel ? '#0f172a' : p.border) + '; background:' + p.bg + '; color:' + p.ink + '; font-weight:700;">' +
        (sel ? '✓ ' : '') + escHtml_(p.name) +
      '</button>';
    }).join('');

    var builtinHtml = ['vehicle', 'machine', 'tool', 'material'].map(function (k) {
      return buildCategoryBadgeHtml_(k);
    }).join(' ');

    var listHtml = '';
    if (!cats.length) {
      listHtml = '<div class="fh-empty">カスタムカテゴリはまだありません。上のフォームから「鍵」「作業員」「コンテナ」などを自由に追加できます。</div>';
    } else {
      listHtml = '<div class="fh-list">' + cats.map(function (c) {
        var usedCount = state_.trackers.filter(function (t) {
          return !isArchived_(t) && t.assetType === c.key;
        }).length;
        return '<div class="fh-item-card">' +
          '<div class="fh-item-main">' +
            '<div class="fh-item-title">' +
              buildCategoryBadgeHtml_(c.key) +
              '<span style="font-size:12px; color:#64748b;">使用中の端末: ' + usedCount + '件</span>' +
            '</div>' +
          '</div>' +
          '<div class="fh-item-actions">' +
            '<button type="button" class="fh-btn" data-fh-cat-act="edit" data-fh-cat-key="' + escHtml_(c.key) + '">編集</button>' +
            '<button type="button" class="fh-btn fh-btn-danger" data-fh-cat-act="delete" data-fh-cat-key="' + escHtml_(c.key) + '">削除</button>' +
          '</div>' +
        '</div>';
      }).join('') + '</div>';
    }

    body.innerHTML =
      '<div class="fh-webhook-box" style="margin-bottom:12px;">' +
        '<div style="font-size:12px; font-weight:800; color:#334155; margin-bottom:6px;">標準カテゴリ（マスタ資産と紐付け可能）</div>' +
        '<div style="display:flex; gap:6px; flex-wrap:wrap;">' + builtinHtml + '</div>' +
      '</div>' +
      '<div class="fh-form">' +
        '<div class="fh-form-title">' +
          '<span>' + (isEdit ? '✏️ カスタムカテゴリを編集' : '＋ カスタムカテゴリを追加') + '</span>' +
          (isEdit ? '<button type="button" class="fh-btn" id="fhCatCancelBtn">新規作成に戻る</button>' : '') +
        '</div>' +
        '<div class="fh-grid-2">' +
          '<div class="fh-field">' +
            '<label for="fhCatLabelInput">カテゴリ名 *</label>' +
            '<input id="fhCatLabelInput" class="fh-input" type="text" maxlength="30" placeholder="例: 鍵 / 作業員 / コンテナ" value="' + escHtml_(draft.label) + '">' +
          '</div>' +
          '<div class="fh-field">' +
            '<label for="fhCatEmojiInput">アイコン（絵文字）</label>' +
            '<input id="fhCatEmojiInput" class="fh-input" type="text" maxlength="16" placeholder="例: 🔑" value="' + escHtml_(draft.emoji) + '">' +
          '</div>' +
        '</div>' +
        '<div class="fh-field">' +
          '<div class="fh-icon-grid">' + emojiBtnsHtml + '</div>' +
        '</div>' +
        '<div class="fh-field">' +
          '<label>ピン・バッジの色</label>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap;">' + colorBtnsHtml + '</div>' +
        '</div>' +
        '<div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px;">' +
          '<button type="button" class="fh-btn fh-btn-primary" id="fhCatSaveBtn">💾 ' + (isEdit ? '変更を保存' : 'カテゴリを追加') + '</button>' +
        '</div>' +
      '</div>' +
      listHtml;

    var labelEl = document.getElementById('fhCatLabelInput');
    var emojiEl = document.getElementById('fhCatEmojiInput');
    var syncCatDraft = function () {
      if (!state_.catDraft) state_.catDraft = { key: draft.key || '', label: '', emoji: '🏷️', color: draft.color || '#0284c7' };
      if (labelEl) state_.catDraft.label = labelEl.value;
      if (emojiEl) state_.catDraft.emoji = emojiEl.value;
    };

    var cancelBtn = document.getElementById('fhCatCancelBtn');
    if (cancelBtn) {
      cancelBtn.onclick = function () {
        state_.catEditingKey = '';
        state_.catDraft = { key: '', label: '', emoji: '🏷️', color: '#0284c7' };
        renderModalContent_();
      };
    }

    body.querySelectorAll('[data-fh-cat-emoji]').forEach(function (btn) {
      btn.onclick = function () {
        syncCatDraft();
        state_.catDraft.emoji = btn.getAttribute('data-fh-cat-emoji') || '🏷️';
        renderModalContent_();
      };
    });

    body.querySelectorAll('[data-fh-cat-color]').forEach(function (btn) {
      btn.onclick = function () {
        syncCatDraft();
        state_.catDraft.color = btn.getAttribute('data-fh-cat-color') || '#0284c7';
        renderModalContent_();
      };
    });

    var saveBtn = document.getElementById('fhCatSaveBtn');
    if (saveBtn) {
      saveBtn.onclick = function () {
        syncCatDraft();
        saveCategory_();
      };
    }

    body.querySelectorAll('[data-fh-cat-act]').forEach(function (btn) {
      btn.onclick = function () {
        var act = btn.getAttribute('data-fh-cat-act');
        var key = btn.getAttribute('data-fh-cat-key') || '';
        if (act === 'edit') {
          var target = cats.find(function (x) { return x.key === key; });
          if (target) {
            state_.catEditingKey = target.key;
            state_.catDraft = { key: target.key, label: target.label, emoji: target.emoji, color: target.color };
            renderModalContent_();
          }
        } else if (act === 'delete') {
          deleteCategory_(key);
        }
      };
    });
  }

  async function saveCategory_() {
    var d = state_.catDraft || { key: '', label: '', emoji: '🏷️', color: '#0284c7' };
    var label = String(d.label || '').trim();
    if (!label) {
      showToast_('カテゴリ名を入力してください', 'error');
      return;
    }
    var btn = document.getElementById('fhCatSaveBtn');
    if (btn) btn.disabled = true;
    try {
      var res = await global.callGAS('findHub_saveCategory', {
        category: {
          key: d.key || undefined,
          label: label,
          emoji: String(d.emoji || '').trim() || '🏷️',
          color: String(d.color || '#0284c7').trim()
        }
      });
      if (res && Array.isArray(res.categories)) state_.categories = res.categories;
      state_.catEditingKey = '';
      state_.catDraft = { key: '', label: '', emoji: '🏷️', color: '#0284c7' };
      if (state_.active) {
        ensureMapBar_();
        renderMarkers_();
      }
      renderModalContent_();
      showToast_(d.key ? 'カテゴリを更新しました' : 'カテゴリを追加しました', 'success');
    } catch (err) {
      showToast_((err && err.message) || 'カテゴリの保存に失敗しました', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function deleteCategory_(key) {
    var target = (state_.categories || []).find(function (c) { return c.key === key; });
    var label = target ? target.label : key;
    var usedCount = state_.trackers.filter(function (t) { return t.assetType === key; }).length;
    var msg = usedCount > 0
      ? 'カテゴリ「' + label + '」を削除しますか？\n（このカテゴリを使用中の端末 ' + usedCount + '件 は「未紐付け」に戻ります）'
      : 'カテゴリ「' + label + '」を削除しますか？';
    var ok = true;
    if (typeof global.customConfirm === 'function') {
      ok = await global.customConfirm(msg);
    } else if (typeof global.confirm === 'function') {
      ok = global.confirm(msg);
    }
    if (!ok) return;
    try {
      var res = await global.callGAS('findHub_deleteCategory', { key: key });
      if (res && Array.isArray(res.categories)) state_.categories = res.categories;
      if (res && Array.isArray(res.items)) state_.trackers = res.items;
      if (state_.filterType === key) state_.filterType = 'all';
      if (state_.modalFilterType === key) state_.modalFilterType = 'all';
      if (state_.catEditingKey === key) {
        state_.catEditingKey = '';
        state_.catDraft = { key: '', label: '', emoji: '🏷️', color: '#0284c7' };
      }
      if (state_.active) {
        ensureMapBar_();
        renderMarkers_();
      } else {
        updateCountBadges_();
      }
      renderModalContent_();
      showToast_('カテゴリを削除しました', 'success');
    } catch (err) {
      showToast_((err && err.message) || 'カテゴリの削除に失敗しました', 'error');
    }
  }

  function renderModalContent_() {
    var modal = ensureModal_();
    modal.querySelectorAll('[data-fh-tab]').forEach(function (tabBtn) {
      var t = tabBtn.getAttribute('data-fh-tab');
      tabBtn.classList.toggle('is-active', t === state_.modalTab);
    });
    var body = document.getElementById('fhModalBody');
    if (!body) return;
    if (state_.modalTab === 'webhook') {
      renderWebhookTab_(body);
    } else if (state_.modalTab === 'categories') {
      renderCategoriesTab_(body);
    } else {
      renderListTab_(body);
    }
  }

  async function openFindHubManagerModal(initialTab, editTrackerId) {
    var modal = ensureModal_();
    state_.modalTab = initialTab === 'webhook' ? 'webhook' : (initialTab === 'categories' ? 'categories' : 'list');
    if (!state_.loadedOnce || !state_.assetsLoaded) {
      modal.style.display = 'flex';
      var body = document.getElementById('fhModalBody');
      if (body) body.innerHTML = '<div class="fh-empty">読み込み中...</div>';
      await refreshScheduleFindHub({ includeAssets: true, showToast: false });
    }
    if (editTrackerId) {
      var target = state_.trackers.find(function (t) { return t.id === editTrackerId; });
      state_.modalTab = 'list';
      state_.formOpen = true;
      state_.editingId = editTrackerId;
      state_.formDraft = defaultDraft_(target);
    }
    modal.style.display = 'flex';
    renderModalContent_();
  }

  function closeFindHubManagerModal() {
    var modal = document.getElementById('findHubModal');
    if (modal) modal.style.display = 'none';
  }

  function isLayerEnabledByDefault_() {
    try {
      return localStorage.getItem(STORAGE_ACTIVE_KEY) !== '0';
    } catch (e) {
      return true;
    }
  }

  function hasActiveSession_() {
    try {
      if (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.getAccessToken === 'function') {
        if (global.PassionMapSupabaseBridge.getAccessToken()) return true;
      }
      if (global.PassionMapSupabaseConfig && global.PassionMapSupabaseConfig.enabled === false) {
        return true;
      }
      var raw = localStorage.getItem('passionMapSupabaseSession');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.access_token) return true;
      }
    } catch (e) {}
    return false;
  }

  function activateOrSyncOnReady_() {
    if (!hasActiveSession_()) return false;
    if (!state_.loadedOnce && !state_.loading) {
      refreshScheduleFindHub({ includeAssets: true, showToast: false }).then(function () {
        if (state_.findInUse && resolveMainGoogleMap_() && isLayerEnabledByDefault_() && !state_.active) {
          toggleScheduleFindHubLayer(true, { persist: false, showBar: false });
        }
      }).catch(function () {});
    }
    if (!resolveMainGoogleMap_()) return false;
    if (!state_.loadedOnce) return false;
    if (!state_.findInUse) return true;
    if (isLayerEnabledByDefault_()) {
      if (!state_.active) {
        toggleScheduleFindHubLayer(true, { persist: false, showBar: false });
      }
    }
    return true;
  }

  // 初回ロード時、デフォルトON（明示的にOFF保存時のみ非表示）＆ログイン後に自動復元
  async function startFindHubSetup() {
    try {
      if (typeof global.closeAccountMenu === 'function') global.closeAccountMenu();
    } catch (e) {}
    if (!state_.loadedOnce) {
      await refreshScheduleFindHub({ includeAssets: true, showToast: false });
    }
    if (!state_.isAdmin) {
      showToast_('Findの利用開始は管理者アカウントで行えます', 'error');
      return;
    }
    await openFindHubManagerModal('list');
    if (!hasActiveFindTrackers_()) {
      state_.formOpen = true;
      state_.editingId = '';
      state_.formDraft = defaultDraft_();
      renderModalContent_();
    }
  }

  function scheduleAutoRestore_() {
    applyFindAvailability_();
    updateCountBadges_();
    bindVisibilityRefresh_();

    if (!state_.sessionListenerBound && typeof global.addEventListener === 'function') {
      state_.sessionListenerBound = true;
      global.addEventListener('passionmap:session-changed', function (ev) {
        var detail = ev && ev.detail;
        if (!detail || !detail.access_token) {
          stopPolling_();
          cancelMapPick_();
          closeFindHubHistory_();
          clearMarkers_();
          state_.active = false;
          state_.barVisible = false;
          state_.loadedOnce = false;
          state_.availabilityReady = false;
          state_.findInUse = false;
          state_.isAdmin = false;
          state_.trackers = [];
          var bar = document.getElementById('findHubMapBar');
          if (bar) bar.style.display = 'none';
          applyFindAvailability_();
          updateCountBadges_();
          return;
        }
        setTimeout(function () {
          if (!activateOrSyncOnReady_()) {
            var retry = 0;
            var t = setInterval(function () {
              retry++;
              if (activateOrSyncOnReady_() || retry >= 30) clearInterval(t);
            }, 300);
          }
        }, 150);
      });
    }

    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (activateOrSyncOnReady_() || tries >= 60) {
        clearInterval(timer);
      }
    }, 400);
  }

  function getTodayJstYmd_() {
    var jst = new Date(Date.now() + 9 * 3600 * 1000);
    return jst.getUTCFullYear() + '-' +
      String(jst.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(jst.getUTCDate()).padStart(2, '0');
  }

  function addDaysYmd_(ymd, delta) {
    var m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return getTodayJstYmd_();
    var dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta));
    return dt.getUTCFullYear() + '-' +
      String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(dt.getUTCDate()).padStart(2, '0');
  }

  function calcDistanceM_(lat1, lng1, lat2, lng2) {
    var R = 6371000;
    var toRad = Math.PI / 180;
    var dLat = (lat2 - lat1) * toRad;
    var dLng = (lng2 - lng1) * toRad;
    var a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function formatHistoryTime_(isoStr, includeDate) {
    var ms = Date.parse(String(isoStr || ''));
    if (!isFinite(ms)) return { hm: '-', full: '-' };
    var jst = new Date(ms + 9 * 3600 * 1000);
    var mm = String(jst.getUTCMonth() + 1).padStart(2, '0');
    var dd = String(jst.getUTCDate()).padStart(2, '0');
    var hh = String(jst.getUTCHours()).padStart(2, '0');
    var mi = String(jst.getUTCMinutes()).padStart(2, '0');
    var hm = hh + ':' + mi;
    return {
      hm: hm,
      shortLabel: includeDate ? (mm + '/' + dd + ' ' + hm) : hm,
      full: mm + '/' + dd + ' ' + hm
    };
  }

  function formatSourceLabel_(src) {
    var s = String(src || '').toLowerCase();
    if (s === 'home_assistant') return 'Home Assistant';
    if (s === 'browser_gps') return '現在地GPS';
    if (s === 'map_tap') return '地図タップ';
    if (s === 'manual') return '手動更新';
    if (s === 'owntracks') return 'OwnTracks';
    if (s === 'schedule_test') return '疎通テスト';
    if (s === 'macrodroid') return 'MacroDroid';
    return src || 'webhook';
  }

  function clearHistoryOverlays_() {
    if (Array.isArray(state_.historyOverlays)) {
      state_.historyOverlays.forEach(function (ov) {
        try { if (ov && typeof ov.setMap === 'function') ov.setMap(null); } catch (e) {}
      });
    }
    state_.historyOverlays = [];
    if (state_.historyInfoWindow) {
      try { state_.historyInfoWindow.close(); } catch (e) {}
    }
  }

  function closeFindHubHistory_() {
    state_.historyOpen = false;
    state_.historyLoading = false;
    clearHistoryOverlays_();
    var histBar = document.getElementById('findHubHistoryBar');
    if (histBar) histBar.style.display = 'none';
    if (state_.active) {
      ensureMapBar_();
    }
    updateBarPosition_();
  }

  function computeHistorySummary_() {
    if (state_.historyLoading) return '読込中...';
    var pts = Array.isArray(state_.historyPoints) ? state_.historyPoints : [];
    if (!pts.length) return '履歴なし';
    var byTracker = {};
    pts.forEach(function (p) {
      var k = p.trackerId || 'unknown';
      if (!byTracker[k]) byTracker[k] = [];
      byTracker[k].push(p);
    });
    var totalDistM = 0;
    Object.keys(byTracker).forEach(function (k) {
      var arr = byTracker[k];
      for (var i = 1; i < arr.length; i++) {
        totalDistM += calcDistanceM_(arr[i - 1].lat, arr[i - 1].lng, arr[i].lat, arr[i].lng);
      }
    });
    if (totalDistM >= 1000) {
      return pts.length + '点 / 約' + (totalDistM / 1000).toFixed(1) + 'km';
    }
    return pts.length + '点 / 約' + Math.round(totalDistM) + 'm';
  }

  function ensureHistoryBar_() {
    var bar = document.getElementById('findHubHistoryBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'findHubHistoryBar';
      bar.onclick = function (ev) { ev.stopPropagation(); };
      bar.ontouchstart = function (ev) { ev.stopPropagation(); };
      document.body.appendChild(bar);
      bindBarPositionObservers_();
    }

    if (!state_.historyDate) state_.historyDate = getTodayJstYmd_();

    var optionsHtml = '<option value="ALL"' + (state_.historyTrackerId === 'ALL' ? ' selected' : '') + '>📡 すべてのタグ</option>';
    state_.trackers.forEach(function (t) {
      if (isArchived_(t)) return;
      var label = getIconPlainText_(getTrackerIcon_(t)) + ' ' + getDisplayTitle_(t);
      var sel = state_.historyTrackerId === t.id ? ' selected' : '';
      optionsHtml += '<option value="' + escHtml_(t.id) + '"' + sel + '>' + escHtml_(label) + '</option>';
    });
    if (state_.historyTrackerId && state_.historyTrackerId !== 'ALL') {
      var exists = state_.trackers.some(function (t) { return !isArchived_(t) && t.id === state_.historyTrackerId; });
      if (!exists) {
        optionsHtml += '<option value="' + escHtml_(state_.historyTrackerId) + '" selected>タグ (' + escHtml_(state_.historyTrackerId) + ')</option>';
      }
    }

    var summaryText = computeHistorySummary_();
    bar.innerHTML =
      '<div class="fh-hist-inner">' +
        '<select id="fhHistTrackerSelect" class="fh-hist-select" aria-label="表示するタグ">' + optionsHtml + '</select>' +
        '<div class="fh-hist-date-group">' +
          '<button type="button" class="fh-hist-btn" id="fhHistPrevDateBtn" title="前日">◀</button>' +
          '<input type="date" id="fhHistDateInput" class="fh-hist-date" value="' + escHtml_(state_.historyDate) + '" aria-label="基準日">' +
          '<button type="button" class="fh-hist-btn" id="fhHistNextDateBtn" title="翌日">▶</button>' +
        '</div>' +
        '<select id="fhHistRangeSelect" class="fh-hist-select fh-hist-range" aria-label="期間">' +
          '<option value="1"' + (Number(state_.historyRangeDays) === 1 ? ' selected' : '') + '>1日</option>' +
          '<option value="3"' + (Number(state_.historyRangeDays) === 3 ? ' selected' : '') + '>3日</option>' +
          '<option value="7"' + (Number(state_.historyRangeDays) === 7 ? ' selected' : '') + '>7日</option>' +
        '</select>' +
        '<span class="fh-hist-summary" id="fhHistSummary">' + escHtml_(summaryText) + '</span>' +
        '<div class="fh-hist-actions">' +
          '<button type="button" class="fh-hist-btn" id="fhHistReloadBtn" title="軌跡を再読込">🔄</button>' +
          '<button type="button" class="fh-hist-btn fh-hist-btn-close" id="fhHistCloseBtn" title="軌跡表示を閉じる">✕</button>' +
        '</div>' +
      '</div>';

    var selEl = document.getElementById('fhHistTrackerSelect');
    if (selEl) {
      selEl.onchange = function () {
        state_.historyTrackerId = selEl.value || 'ALL';
        loadFindHubHistory_({ fit: true });
      };
    }
    var dateEl = document.getElementById('fhHistDateInput');
    if (dateEl) {
      dateEl.onchange = function () {
        if (!dateEl.value) return;
        state_.historyDate = dateEl.value;
        loadFindHubHistory_({ fit: true });
      };
    }
    var prevBtn = document.getElementById('fhHistPrevDateBtn');
    if (prevBtn) {
      prevBtn.onclick = function () {
        state_.historyDate = addDaysYmd_(state_.historyDate, -1);
        loadFindHubHistory_({ fit: true });
      };
    }
    var nextBtn = document.getElementById('fhHistNextDateBtn');
    if (nextBtn) {
      nextBtn.onclick = function () {
        state_.historyDate = addDaysYmd_(state_.historyDate, 1);
        loadFindHubHistory_({ fit: true });
      };
    }
    var rangeEl = document.getElementById('fhHistRangeSelect');
    if (rangeEl) {
      rangeEl.onchange = function () {
        state_.historyRangeDays = Math.max(1, Math.min(7, Number(rangeEl.value) || 1));
        loadFindHubHistory_({ fit: true });
      };
    }
    var reloadBtn = document.getElementById('fhHistReloadBtn');
    if (reloadBtn) {
      reloadBtn.onclick = function () {
        loadFindHubHistory_({ fit: false, showToast: true });
      };
    }
    var closeBtn = document.getElementById('fhHistCloseBtn');
    if (closeBtn) {
      closeBtn.onclick = closeFindHubHistory_;
    }

    bar.style.display = state_.historyOpen ? 'block' : 'none';
    updateBarPosition_();
    return bar;
  }

  function buildHistoryPinInfoHtml_(p, titleIcon, titleName, idx, total) {
    var tInfo = formatHistoryTime_(p.recordedAt, true);
    var nearestField = findNearestFieldName_(p.lat, p.lng);
    var gmapUrl = 'https://www.google.com/maps/search/?api=1&query=' +
      encodeURIComponent(Number(p.lat).toFixed(6) + ',' + Number(p.lng).toFixed(6));
    var roleLabel = idx === 0 ? '🟢 開始点' : (idx === total - 1 ? '🏁 最新点' : '📍 経過点');
    return '<div class="fh-iw-card">' +
      '<div class="fh-iw-head" style="margin-bottom:6px;">' +
        '<div class="fh-iw-title-wrap">' +
          '<span class="fh-iw-badge fh-badge-' + escHtml_(p.assetType || 'unlinked') + '">' + roleLabel + '</span>' +
          '<div class="fh-iw-name">' + (titleIcon ? (renderIconHtml_(titleIcon, 'fh-icon-svg-inline') + ' ') : '') + escHtml_(titleName) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="fh-iw-meta">' +
        '<div class="fh-iw-row"><span>記録日時</span><strong>' + escHtml_(tInfo.full) + '</strong></div>' +
        (nearestField ? '<div class="fh-iw-row"><span>最寄り圃場</span><strong>📍 ' + escHtml_(nearestField) + '</strong></div>' : '') +
        '<div class="fh-iw-row"><span>バッテリー</span><strong>' + buildBatteryPillHtml_(p.battery) + '</strong></div>' +
        (p.accuracy != null ? '<div class="fh-iw-row"><span>精度</span><strong>約 ' + escHtml_(String(Math.round(p.accuracy))) + ' m</strong></div>' : '') +
        '<div class="fh-iw-row"><span>記録元</span><strong>' + escHtml_(formatSourceLabel_(p.source)) + '</strong></div>' +
      '</div>' +
      '<div class="fh-iw-actions">' +
        '<a class="fh-iw-btn fh-iw-btn-blue" href="' + escHtml_(gmapUrl) + '" target="_blank" rel="noopener">🗺️ Googleマップ</a>' +
      '</div>' +
    '</div>';
  }

  function renderHistoryOverlays_() {
    clearHistoryOverlays_();
    var map = resolveMainGoogleMap_();
    if (!state_.historyOpen || !map || !global.google || !global.google.maps) return;
    var pts = Array.isArray(state_.historyPoints) ? state_.historyPoints : [];
    if (!pts.length) return;

    var grouped = {};
    var order = [];
    pts.forEach(function (p) {
      if (!isValidCoords_(p.lat, p.lng)) return;
      var k = p.trackerId || 'unknown';
      if (!grouped[k]) {
        grouped[k] = [];
        order.push(k);
      }
      grouped[k].push(p);
    });

    if (!state_.historyInfoWindow) {
      state_.historyInfoWindow = new global.google.maps.InfoWindow();
    }
    var multiDay = Number(state_.historyRangeDays) > 1;
    var singleMode = order.length === 1;

    order.forEach(function (trackerId, gIdx) {
      var list = grouped[trackerId];
      list.sort(function (a, b) { return Date.parse(a.recordedAt) - Date.parse(b.recordedAt); });
      var trackerObj = state_.trackers.find(function (t) { return t.id === trackerId; });
      var titleIcon = trackerObj ? getTrackerIcon_(trackerObj) : '';
      var titleName = trackerObj ? getDisplayTitle_(trackerObj) : (list[0].trackerName || trackerId);
      var strokeColor = singleMode
        ? getCategoryMeta_(trackerObj ? trackerObj.assetType : list[0].assetType).color
        : HISTORY_PALETTE[gIdx % HISTORY_PALETTE.length];

      var path = list.map(function (p) { return { lat: Number(p.lat), lng: Number(p.lng) }; });
      if (path.length >= 2) {
        var outlineLine = new global.google.maps.Polyline({
          map: map,
          path: path,
          strokeColor: '#ffffff',
          strokeOpacity: 0.9,
          strokeWeight: 6,
          geodesic: true,
          zIndex: 8200
        });
        var colorLine = new global.google.maps.Polyline({
          map: map,
          path: path,
          strokeColor: strokeColor,
          strokeOpacity: 0.95,
          strokeWeight: 3.5,
          geodesic: true,
          zIndex: 8210,
          icons: [{
            icon: {
              path: global.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
              scale: 2.8,
              strokeColor: '#ffffff',
              strokeWeight: 1,
              fillColor: strokeColor,
              fillOpacity: 1
            },
            offset: '45px',
            repeat: '90px'
          }]
        });
        state_.historyOverlays.push(outlineLine, colorLine);
      }

      var labelStep = list.length > HISTORY_MAX_LABELED_PINS_PER_TRACKER
        ? Math.ceil(list.length / HISTORY_MAX_LABELED_PINS_PER_TRACKER)
        : 1;

      list.forEach(function (p, idx) {
        var isFirst = idx === 0;
        var isLast = idx === list.length - 1;
        var showLabel = isFirst || isLast || (idx % labelStep === 0);
        var tInfo = formatHistoryTime_(p.recordedAt, multiDay);
        var markerOpts = {
          position: { lat: Number(p.lat), lng: Number(p.lng) },
          map: map,
          zIndex: isLast ? 8350 : (isFirst ? 8340 : (showLabel ? 8320 : 8290)),
          icon: {
            path: global.google.maps.SymbolPath.CIRCLE,
            scale: isLast ? 8 : (isFirst ? 7 : (showLabel ? 6 : 4)),
            fillColor: isFirst ? '#16a34a' : (isLast ? '#dc2626' : strokeColor),
            fillOpacity: showLabel ? 0.98 : 0.78,
            strokeColor: '#ffffff',
            strokeWeight: showLabel ? 2 : 1.2
          }
        };
        if (showLabel) {
          var lblText = isFirst ? ('開始 ' + tInfo.shortLabel) : (isLast ? ('最新 ' + tInfo.shortLabel) : tInfo.shortLabel);
          markerOpts.label = {
            text: lblText,
            color: isFirst ? '#14532d' : (isLast ? '#991b1b' : '#0f172a'),
            fontSize: '10px',
            fontWeight: 'bold',
            className: 'fh-hist-label' + (isFirst ? ' is-start' : (isLast ? ' is-end' : ''))
          };
        }
        var marker = new global.google.maps.Marker(markerOpts);
        marker.addListener('click', function () {
          state_.historyInfoWindow.setContent(buildHistoryPinInfoHtml_(p, titleIcon, titleName, idx, list.length));
          state_.historyInfoWindow.open(map, marker);
        });
        state_.historyOverlays.push(marker);
      });
    });
  }

  function fitHistoryToBounds_() {
    var map = resolveMainGoogleMap_();
    if (!map || !global.google || !global.google.maps) return;
    var pts = Array.isArray(state_.historyPoints) ? state_.historyPoints : [];
    if (!pts.length) return;
    if (pts.length === 1) {
      map.panTo({ lat: Number(pts[0].lat), lng: Number(pts[0].lng) });
      map.setZoom(HISTORY_FIT_MAX_ZOOM);
      return;
    }
    var bounds = new global.google.maps.LatLngBounds();
    pts.forEach(function (p) {
      if (isValidCoords_(p.lat, p.lng)) {
        bounds.extend({ lat: Number(p.lat), lng: Number(p.lng) });
      }
    });
    map.fitBounds(bounds, 90);
    global.google.maps.event.addListenerOnce(map, 'idle', function () {
      var z = map.getZoom();
      if (typeof z === 'number' && z > HISTORY_FIT_MAX_ZOOM) {
        map.setZoom(HISTORY_FIT_MAX_ZOOM);
      }
    });
  }

  async function loadFindHubHistory_(opts) {
    opts = opts || {};
    if (typeof global.callGAS !== 'function') return null;
    if (!state_.historyDate) state_.historyDate = getTodayJstYmd_();
    state_.historyLoading = true;
    ensureHistoryBar_();
    try {
      var res = await global.callGAS('findHub_getLocationHistory', {
        trackerId: state_.historyTrackerId === 'ALL' ? '' : state_.historyTrackerId,
        targetDate: state_.historyDate,
        days: state_.historyRangeDays
      });
      state_.historyPoints = (res && Array.isArray(res.points)) ? res.points : [];
      state_.historyLoading = false;
      ensureHistoryBar_();
      renderHistoryOverlays_();
      if (state_.historyPoints.length > 0) {
        if (opts.fit !== false) fitHistoryToBounds_();
        if (opts.showToast) showToast_('軌跡を再読込しました（' + state_.historyPoints.length + '点）', 'success');
      } else if (opts.showToast) {
        showToast_('該当期間の位置履歴はありません', 'info');
      }
      return res;
    } catch (err) {
      state_.historyLoading = false;
      state_.historyPoints = [];
      clearHistoryOverlays_();
      ensureHistoryBar_();
      showToast_((err && err.message) || '位置履歴の取得に失敗しました', 'error');
      return null;
    }
  }

  function openFindHubHistory_(trackerId) {
    var mainMap = resolveMainGoogleMap_();
    if (!mainMap) {
      showToast_('地図の読み込み完了後に再度お試しください', 'error');
      return;
    }
    if (!state_.active) {
      toggleScheduleFindHubLayer(true, { showBar: true });
    }
    state_.historyOpen = true;
    state_.historyTrackerId = trackerId || 'ALL';
    if (!state_.historyDate) state_.historyDate = getTodayJstYmd_();
    ensureMapBar_();
    ensureHistoryBar_();
    loadFindHubHistory_({ fit: true, showToast: false });
  }

  global.toggleScheduleFindHubLayer = toggleScheduleFindHubLayer;
  global.openFindHubManagerModal = openFindHubManagerModal;
  global.closeFindHubManagerModal = closeFindHubManagerModal;
  global.refreshScheduleFindHub = refreshScheduleFindHub;
  global.openFindHubHistory = openFindHubHistory_;
  global.startFindHubSetup = startFindHubSetup;
  global.PassionMapFindHub = {
    isReady: function () { return !!state_.availabilityReady; },
    isInUse: function () { return !!state_.findInUse; },
    isAdmin: function () { return !!state_.isAdmin; },
    startSetup: startFindHubSetup
  };
  global.FindHubMarkerHelper = {
    setCategories: function (categories) {
      if (Array.isArray(categories)) {
        state_.categories = categories;
      }
    },
    isVisibleTracker: function (t) {
      if (!t || isArchived_(t) || t.enabled === false) return false;
      var lat = t.lat != null ? t.lat : t.latitude;
      var lng = t.lng != null ? t.lng : t.longitude;
      return isValidCoords_(lat, lng);
    },
    buildMarkerVisual: function (t, isSelected) {
      var timeInfo = formatRelativeAndAbsTime_(t && (t.lastSeenAt || t.lastSyncedAt));
      var selected = !!isSelected;
      var pos = getPositionInfo_(t || {});
      return {
        icon: buildPinIcon_(t && t.assetType, timeInfo.stale, selected, t && t.battery, getTrackerIcon_(t)),
        label: buildMarkerLabel_(t || {}, timeInfo, selected),
        opacity: pos.coarse && !selected ? 0.6 : 1,
        zIndex: selected ? 9000 : 8500
      };
    }
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', scheduleAutoRestore_);
    } else {
      scheduleAutoRestore_();
    }
  }
})(window);
