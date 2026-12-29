/**
 * 地図レイヤーフィルター（schedule / worker / admin 共通）
 * 圃場・看板・拠点・地点・作業ピン・Googleマップ店舗ピンの表示切替
 */
(function (global) {
  var STORAGE_KEY = 'passionMapLayerFilter';
  var DEFAULT_STATE = {
    fields: true,
    signs: true,
    bases: true,
    places: true,
    googlePoi: true,
    workPins: false
  };
  var LAYER_KEYS = ['fields', 'signs', 'bases', 'places', 'googlePoi', 'workPins'];

  var state = Object.assign({}, DEFAULT_STATE);
  var mapRef = null;
  var baselineStyles = null;
  var lastPoiApplied = null;
  var uiRoot = null;
  var panelEl = null;
  var btnEl = null;
  var inited = false;
  var applying = false;
  var workPinRecords = [];
  var workPinMarkers = [];
  var workPinInfoWindow = null;
  var workPinsLoaded = false;
  var workPinsLoading = null;

  function readStored_() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return {
        fields: parsed.fields !== false,
        signs: parsed.signs !== false,
        bases: parsed.bases !== false,
        places: parsed.places !== false,
        googlePoi: parsed.googlePoi !== false,
        workPins: parsed.workPins === true
      };
    } catch (e) {
      return null;
    }
  }

  function saveState_() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) { /* ignore */ }
  }

  function classifyItem_(p) {
    if (!p) return null;
    if (p.isMarker) {
      if (typeof global.isLocationPinSign_ === 'function' && global.isLocationPinSign_(p.signFunction)) {
        return 'bases';
      }
      if (typeof global.isAdminLocationPin_ === 'function' && global.isAdminLocationPin_(p)) {
        return 'bases';
      }
      if (String(p.signFunction || '').trim() === '拠点') return 'bases';
      if (typeof global.isPlacePinSign_ === 'function' && global.isPlacePinSign_(p.signFunction)) return 'places';
      if (String(p.signFunction || '').trim() === '地点') return 'places';
      return 'signs';
    }
    return 'fields';
  }

  function isLayerOn_(key) {
    if (DEFAULT_STATE[key] === false) return state[key] === true;
    return state[key] !== false;
  }

  function escHtml_(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
  }

  function workPinZoom_() {
    try {
      if (mapRef && typeof mapRef.getZoom === 'function') return Number(mapRef.getZoom()) || 15;
    } catch (e) { /* ignore */ }
    return 15;
  }

  function workPinIcon_() {
    return {
      path: (global.google && google.maps && google.maps.SymbolPath) ? google.maps.SymbolPath.CIRCLE : 0,
      scale: 10,
      fillColor: '#D32F2F',
      fillOpacity: 1,
      strokeColor: '#ffffff',
      strokeWeight: 2
    };
  }

  function workPinLabel_(workName, zoom) {
    if (zoom < 17) return null;
    return {
      text: String(workName || '作業'),
      color: '#B71C1C',
      fontSize: '12px',
      fontWeight: 'bold',
      className: 'work-map-pin-label'
    };
  }

  function clearWorkMapPinMarkers_() {
    workPinMarkers.forEach(function (mk) {
      try { mk.setMap(null); } catch (e) { /* ignore */ }
    });
    workPinMarkers = [];
    if (workPinInfoWindow) {
      try { workPinInfoWindow.close(); } catch (e2) { /* ignore */ }
    }
  }

  function workPinInfoHtml_(rec, pin) {
    var memo = String((pin && (pin.memo || pin.label)) || '').trim();
    var rows = [
      '<div style="font-weight:bold;color:#B71C1C;margin-bottom:4px;">' + escHtml_(rec.workName || '作業') + '</div>'
    ];
    if (rec.workDate) rows.push('<div>日付: ' + escHtml_(rec.workDate) + '</div>');
    if (rec.author) rows.push('<div>記録者: ' + escHtml_(rec.author) + '</div>');
    if (rec.fieldName) rows.push('<div>圃場: ' + escHtml_(rec.fieldName) + '</div>');
    if (memo) rows.push('<div>メモ: ' + escHtml_(memo) + '</div>');
    return '<div style="font-size:12px;line-height:1.45;min-width:140px;">' + rows.join('') + '</div>';
  }

  function renderWorkMapPinOverlay_() {
    clearWorkMapPinMarkers_();
    if (!mapRef || !global.google || !google.maps) return;
    if (!workPinInfoWindow) {
      try { workPinInfoWindow = new google.maps.InfoWindow(); } catch (eIw) { workPinInfoWindow = null; }
    }
    var zoom = workPinZoom_();
    var show = isLayerOn_('workPins') && zoom >= 15;
    workPinRecords.forEach(function (rec) {
      (rec.pins || []).forEach(function (pin) {
        var mk = new google.maps.Marker({
          position: { lat: Number(pin.lat), lng: Number(pin.lng) },
          map: mapRef,
          icon: workPinIcon_(),
          label: workPinLabel_(rec.workName, zoom),
          zIndex: 980,
          visible: show,
          title: String(rec.workName || '作業')
        });
        mk.__workMapPin = true;
        mk.__workRec = rec;
        mk.addListener('click', function () {
          if (!workPinInfoWindow) return;
          workPinInfoWindow.setContent(workPinInfoHtml_(rec, pin));
          workPinInfoWindow.open({ map: mapRef, anchor: mk });
        });
        workPinMarkers.push(mk);
      });
    });
  }

  function applyWorkMapPinVisibility_() {
    var on = isLayerOn_('workPins');
    if (!on) {
      workPinMarkers.forEach(function (mk) {
        try { mk.setVisible(false); } catch (e) { /* ignore */ }
      });
      if (workPinInfoWindow) {
        try { workPinInfoWindow.close(); } catch (e2) { /* ignore */ }
      }
      return;
    }
    if (!workPinsLoaded) {
      loadWorkMapPins_();
      return;
    }
    if (!workPinMarkers.length && workPinRecords.length) renderWorkMapPinOverlay_();
    var zoom = workPinZoom_();
    var show = zoom >= 15;
    workPinMarkers.forEach(function (mk) {
      try {
        mk.setVisible(show);
        if (show) mk.setLabel(workPinLabel_(mk.__workRec && mk.__workRec.workName, zoom));
      } catch (e3) { /* ignore */ }
    });
  }

  function loadWorkMapPins_(force) {
    if (!isLayerOn_('workPins') && !force) return Promise.resolve(workPinRecords);
    if (workPinsLoading && !force) return workPinsLoading;
    if (typeof global.callGAS !== 'function') return Promise.resolve(workPinRecords);
    workPinsLoading = Promise.resolve(global.callGAS('getWorkMapPins', {}, 1, { timeoutMs: 30000 }))
      .then(function (rows) {
        workPinRecords = Array.isArray(rows) ? rows : [];
        workPinsLoaded = true;
        renderWorkMapPinOverlay_();
        applyWorkMapPinVisibility_();
        return workPinRecords;
      })
      .catch(function () {
        workPinsLoaded = true;
        workPinRecords = [];
        clearWorkMapPinMarkers_();
        return workPinRecords;
      })
      .then(function (rows) {
        workPinsLoading = null;
        return rows;
      });
    return workPinsLoading;
  }

  function refreshWorkMapPins_() {
    if (!workPinsLoaded && !isLayerOn_('workPins')) return Promise.resolve(workPinRecords);
    workPinsLoaded = false;
    return loadWorkMapPins_(true);
  }

  function isPoiManagedStyleRule_(s) {
    if (!s || !s.featureType) return false;
    var ft = String(s.featureType);
    if (ft === 'poi' || ft.indexOf('poi.') === 0) return true;
    if (ft === 'transit' && String(s.elementType || '') === 'labels.icon') return true;
    return false;
  }

  function stylesWithoutPoiRules_(styles) {
    if (!Array.isArray(styles)) return [];
    return styles.filter(function (s) { return !isPoiManagedStyleRule_(s); });
  }

  function captureBaselineStyles_(map) {
    if (!map || baselineStyles !== null) return;
    try {
      var opts = map.get('styles');
      var raw = Array.isArray(opts) ? opts.slice() : (opts || []);
      // 店舗表示は本フィルターで制御するため、初期の poi 非表示指定は baseline から除外する
      baselineStyles = stylesWithoutPoiRules_(raw);
    } catch (e) {
      baselineStyles = [];
    }
  }

  function googlePoiOnStyles_() {
    return stylesWithoutPoiRules_(baselineStyles || []);
  }

  function googlePoiOffStyles_() {
    return stylesWithoutPoiRules_(baselineStyles || []).concat([
      { featureType: 'poi', stylers: [{ visibility: 'off' }] },
      { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
      { featureType: 'transit', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] }
    ]);
  }

  function ensureStyleableMapType_() {
    // 限界拡大（hybrid_stretched / satellite_stretched）を通常閲覧時でも維持する
    return;
  }

  function isEffectiveGooglePoiOn_() {
    if (global.ViewpointPicker && typeof global.ViewpointPicker.isPoiSuppressed === 'function' && global.ViewpointPicker.isPoiSuppressed()) {
      return false;
    }
    return isLayerOn_('googlePoi');
  }

  function applyGooglePoiStyles_(force) {
    if (!mapRef || typeof mapRef.setOptions !== 'function') return;
    captureBaselineStyles_(mapRef);
    ensureStyleableMapType_();
    var on = isEffectiveGooglePoiOn_();
    var curType = typeof mapRef.getMapTypeId === 'function' ? String(mapRef.getMapTypeId() || '') : '';
    if (curType === 'hybrid_stretched' || curType === 'hybrid_stretched_nopoi') {
      if (!on && (!mapRef.mapTypes || !mapRef.mapTypes.get('hybrid_stretched_nopoi')) && typeof global.ensureNoPoiStretchedMapType_ === 'function') {
        global.ensureNoPoiStretchedMapType_(mapRef);
      }
      var desiredType = on ? 'hybrid_stretched' : 'hybrid_stretched_nopoi';
      if (curType !== desiredType && mapRef.mapTypes && mapRef.mapTypes.get(desiredType)) {
        try { mapRef.setMapTypeId(desiredType); } catch (eMt) { /* ignore */ }
      }
      lastPoiApplied = on;
      return;
    }
    if (curType === 'satellite_stretched' || curType === 'satellite') {
      lastPoiApplied = on;
      return;
    }
    if (!force && lastPoiApplied === on) return;
    lastPoiApplied = on;
    var styles = on ? googlePoiOnStyles_() : googlePoiOffStyles_();
    try {
      // 端末によっては同一参照の差し替えが無視されるため、一度空にしてから適用
      mapRef.setOptions({ styles: [], clickableIcons: on });
      mapRef.setOptions({ styles: styles, clickableIcons: !!on });
    } catch (e) {
      try {
        mapRef.setOptions({ styles: styles, clickableIcons: !!on });
      } catch (e2) { /* ignore */ }
    }
  }

  function syncMapLayerPoi_(targetMap) {
    if (!inited || !mapRef) return false;
    if (targetMap && targetMap !== mapRef) return false;
    lastPoiApplied = null;
    applyGooglePoiStyles_(true);
    return true;
  }

  function setOverlayVisible_(overlay, visible) {
    if (!overlay) return;
    try {
      if (typeof overlay.setVisible === 'function') overlay.setVisible(!!visible);
    } catch (e) { /* ignore */ }
  }

  function applyOneItem_(p) {
    if (!p) return;
    var kind = classifyItem_(p);
    if (!kind) return;
    var on = isLayerOn_(kind);
    if (p.polygon) setOverlayVisible_(p.polygon, on);
    if (!on) {
      setOverlayVisible_(p.marker, false);
      return;
    }
    // ON のときマーカー可視は各画面のズーム制御に任せる（直後に reapplyZoom_ する）
  }

  function reapplyZoomVisibility_() {
    try {
      if (typeof global.updateMarkersVisibility === 'function') {
        global.updateMarkersVisibility();
        return;
      }
    } catch (e) { /* ignore */ }
    if (!mapRef || !global.google || !google.maps || !google.maps.event) return;
    try {
      google.maps.event.trigger(mapRef, 'zoom_changed');
    } catch (e2) { /* ignore */ }
  }

  function applyMapLayerFilter_() {
    if (applying) return;
    applying = true;
    try {
      var polys = global.loadedPolygons || {};
      var id;
      for (id in polys) {
        if (!Object.prototype.hasOwnProperty.call(polys, id)) continue;
        if (id === '__global__') continue;
        applyOneItem_(polys[id]);
      }
      applyGooglePoiStyles_();
      applyWorkMapPinVisibility_();
      updateFilteredBadge_();
    } finally {
      applying = false;
    }
  }

  function refreshMapLayerFilter_() {
    reapplyZoomVisibility_();
    applyMapLayerFilter_();
  }

  function anyFilterOff_() {
    return LAYER_KEYS.some(function (key) {
      return !!state[key] !== !!DEFAULT_STATE[key];
    });
  }

  function updateFilteredBadge_() {
    if (!btnEl) return;
    if (anyFilterOff_()) btnEl.classList.add('is-filtered');
    else btnEl.classList.remove('is-filtered');
  }

  function syncUiFromState_() {
    if (!panelEl) return;
    LAYER_KEYS.forEach(function (key) {
      var input = panelEl.querySelector('input[data-layer="' + key + '"]');
      if (input) input.checked = !!state[key];
    });
    updateFilteredBadge_();
  }

  function setLayer_(key, on) {
    if (!(key in state)) return;
    state[key] = !!on;
    lastPoiApplied = null;
    saveState_();
    syncUiFromState_();
    if (key === 'workPins' && on) loadWorkMapPins_();
    refreshMapLayerFilter_();
  }

  function setAllLayers_(on) {
    LAYER_KEYS.forEach(function (key) {
      state[key] = !!on;
    });
    lastPoiApplied = null;
    saveState_();
    syncUiFromState_();
    if (on) loadWorkMapPins_();
    refreshMapLayerFilter_();
  }

  function closePanel_() {
    if (panelEl) panelEl.classList.remove('is-open');
    if (btnEl) {
      btnEl.classList.remove('is-active');
      btnEl.setAttribute('aria-expanded', 'false');
    }
  }

  function togglePanel_() {
    if (!panelEl || !btnEl) return;
    var open = !panelEl.classList.contains('is-open');
    if (open) {
      panelEl.classList.add('is-open');
      btnEl.classList.add('is-active');
      btnEl.setAttribute('aria-expanded', 'true');
    } else {
      closePanel_();
    }
  }

  function updateUiPosition_() {
    if (!uiRoot) return;
    var panel = document.querySelector('.control-panel');
    var winH = global.innerHeight || 800;
    var winW = global.innerWidth || 1024;
    var baseBottom = 0;
    if (panel) {
      var rect = panel.getBoundingClientRect();
      if (rect && rect.height > 0 && rect.top >= 0 && rect.top < winH * 0.45 && rect.bottom > 0) {
        baseBottom = rect.bottom;
      }
    }
    var hud = document.getElementById('scheduleMapWeatherHud');
    if (hud) {
      var hudRect = hud.getBoundingClientRect();
      if (hudRect && hudRect.height > 0 && hudRect.top >= 0 && hudRect.top < winH * 0.45 && hudRect.bottom > 0) {
        if (winW - hudRect.right < 120) {
          baseBottom = Math.max(baseBottom, hudRect.bottom);
        }
      }
    }
    if (baseBottom > 0) {
      uiRoot.style.top = (Math.ceil(baseBottom) + 8) + 'px';
      return;
    }
    uiRoot.style.top = '';
  }

  function buildUi_() {
    if (uiRoot && uiRoot.parentNode) return;

    uiRoot = document.createElement('div');
    uiRoot.className = 'map-layer-filter-root';
    uiRoot.id = 'mapLayerFilterRoot';

    btnEl = document.createElement('button');
    btnEl.type = 'button';
    btnEl.className = 'map-layer-filter-btn';
    btnEl.id = 'btnMapLayerFilter';
    btnEl.title = '地図表示フィルター';
    btnEl.setAttribute('aria-label', '地図表示フィルター');
    btnEl.setAttribute('aria-expanded', 'false');
    btnEl.setAttribute('aria-controls', 'mapLayerFilterPanel');
    btnEl.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<path fill="currentColor" d="M3 5h18l-7 8v5l-4 2v-7L3 5z"/>' +
      '</svg>';

    panelEl = document.createElement('div');
    panelEl.className = 'map-layer-filter-panel';
    panelEl.id = 'mapLayerFilterPanel';
    panelEl.setAttribute('role', 'dialog');
    panelEl.setAttribute('aria-label', '地図表示フィルター');
    panelEl.innerHTML =
      '<div class="map-layer-filter-title">' +
      '<span>地図表示フィルター</span>' +
      '<button type="button" class="map-layer-filter-close" aria-label="閉じる">×</button>' +
      '</div>' +
      '<p class="map-layer-filter-hint">オフにした項目は地図上に出ません。作業ピンは初期オフです。</p>' +
      rowHtml_('fields', '🌿', '圃場') +
      rowHtml_('signs', '🪧', '看板') +
      rowHtml_('bases', '📍', '拠点') +
      rowHtml_('places', '📌', '地点') +
      rowHtml_('workPins', '🛠️', '作業ピン') +
      rowHtml_('googlePoi', '🏪', 'Googleマップの店舗') +
      '<div class="map-layer-filter-actions">' +
      '<button type="button" data-action="all-on">すべてON</button>' +
      '<button type="button" data-action="all-off">すべてOFF</button>' +
      '</div>';

    uiRoot.appendChild(btnEl);
    uiRoot.appendChild(panelEl);
    document.body.appendChild(uiRoot);

    btnEl.addEventListener('click', function (e) {
      e.stopPropagation();
      togglePanel_();
    });
    panelEl.addEventListener('click', function (e) {
      e.stopPropagation();
    });
    var closeBtn = panelEl.querySelector('.map-layer-filter-close');
    if (closeBtn) closeBtn.addEventListener('click', closePanel_);

    panelEl.querySelectorAll('input[data-layer]').forEach(function (input) {
      input.addEventListener('change', function () {
        setLayer_(input.getAttribute('data-layer'), input.checked);
      });
    });
    panelEl.querySelectorAll('button[data-action]').forEach(function (b) {
      b.addEventListener('click', function () {
        var act = b.getAttribute('data-action');
        if (act === 'all-on') setAllLayers_(true);
        else if (act === 'all-off') setAllLayers_(false);
      });
    });

    document.addEventListener('click', function () {
      closePanel_();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closePanel_();
    });

    syncUiFromState_();
    updateUiPosition_();
    setTimeout(updateUiPosition_, 200);
    setTimeout(updateUiPosition_, 1000);
    global.addEventListener('resize', updateUiPosition_);
    if (typeof ResizeObserver === 'function') {
      try {
        var cp = document.querySelector('.control-panel');
        var hud = document.getElementById('scheduleMapWeatherHud');
        if (cp || hud) {
          var ro = new ResizeObserver(updateUiPosition_);
          if (cp) ro.observe(cp);
          if (hud) ro.observe(hud);
        }
      } catch (e) { /* ignore */ }
    }
  }

  function rowHtml_(key, emoji, label) {
    return (
      '<label class="map-layer-filter-row">' +
      '<span class="map-layer-filter-label"><span class="emoji">' + emoji + '</span>' + label + '</span>' +
      '<span class="map-layer-filter-switch">' +
      '<input type="checkbox" data-layer="' + key + '" checked>' +
      '<span class="map-layer-filter-slider"></span>' +
      '</span>' +
      '</label>'
    );
  }

  function bindMapListeners_(map) {
    if (!map || map.__mapLayerFilterBound) return;
    map.__mapLayerFilterBound = true;
    try {
      map.addListener('zoom_changed', function () {
        // 各画面のズーム制御の後に、OFF項目を再非表示
        setTimeout(applyMapLayerFilter_, 0);
      });
      map.addListener('idle', function () {
        applyMapLayerFilter_();
      });
    } catch (e) { /* ignore */ }
  }

  function initMapLayerFilter_(map) {
    if (!map) return;
    mapRef = map;
    global.map = global.map || map;

    var stored = readStored_();
    state = Object.assign({}, DEFAULT_STATE, stored || {});

    captureBaselineStyles_(map);
    buildUi_();
    bindMapListeners_(map);
    applyGooglePoiStyles_();
    // データ読込前でもUIは出す。ポリゴン反映は idle / 明示呼び出しで
    applyMapLayerFilter_();
    if (isLayerOn_('workPins')) loadWorkMapPins_();
    inited = true;
  }

  function ensureMapLayerFilter_() {
    if (inited && mapRef) return;
    var m = mapRef || global.map;
    if (m) initMapLayerFilter_(m);
  }

  global.MAP_LAYER_FILTER_DEFAULTS = Object.assign({}, DEFAULT_STATE);
  global.initMapLayerFilter_ = initMapLayerFilter_;
  global.ensureMapLayerFilter_ = ensureMapLayerFilter_;
  global.applyMapLayerFilter_ = applyMapLayerFilter_;
  global.refreshMapLayerFilter_ = refreshMapLayerFilter_;
  global.syncMapLayerPoi_ = syncMapLayerPoi_;
  global.isMapLayerOn_ = isLayerOn_;
  global.classifyMapLayerItem_ = classifyItem_;
  global.getMapLayerFilterState_ = function () { return Object.assign({}, state); };
  global.setMapLayerFilter_ = setLayer_;
  global.refreshWorkMapPins_ = refreshWorkMapPins_;
  global.loadWorkMapPins_ = loadWorkMapPins_;
})(window);

window.closeInAppGoogleMap_ = window.closeInAppGoogleMap_ || function () {
  var overlay = document.getElementById('passionInAppGoogleMap');
  if (overlay) overlay.style.display = 'none';
  var frame = document.getElementById('passionInAppGmapFrame');
  if (frame) frame.src = 'about:blank';
  document.documentElement.classList.remove('in-app-gmap-open');
};

if (typeof window.openInAppGoogleMap_ !== 'function') {
  window.openInAppGoogleMap_ = function (lat, lng, label) {
    var latN = Number(lat);
    var lngN = Number(lng);
    if (!isFinite(latN) || !isFinite(lngN)) return;
    var overlay = document.getElementById('passionInAppGoogleMap');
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
        window.closeInAppGoogleMap_();
      };
    }
    var title = document.getElementById('passionInAppGmapTitle');
    if (title) title.textContent = label || '';
    var frame = document.getElementById('passionInAppGmapFrame');
    if (frame) {
      frame.src = 'https://maps.google.com/maps?q=' + encodeURIComponent(latN.toFixed(6) + ',' + lngN.toFixed(6)) + '&z=18&hl=ja&output=embed';
    }
    document.documentElement.classList.add('in-app-gmap-open');
    overlay.style.display = 'flex';
  };
}
