/**
 * アプリ内 雨雲レーダー（気象庁 高解像度降水ナウキャスト × Google Maps）
 * 1. 大画面雨雲レーダーモーダル（タイムライン再生・圃場ポリゴン重ね・地図/航空切替・透過度・凡例・出典）
 * 2. 天気モーダル内のミニ雨雲レーダー常設（クイック時刻切替・ミニ再生・タップで大画面）
 * 3. メイン圃場マップ上の「雨雲 ON/OFF」レイヤー＋フローティング操作バー
 */
(function (global) {
  'use strict';

  const JMA_N1_URL = 'https://www.jma.go.jp/bosai/jmatile/data/nowc/targetTimes_N1.json';
  const JMA_N2_URL = 'https://www.jma.go.jp/bosai/jmatile/data/nowc/targetTimes_N2.json';
  const JMA_TILE_BASE = 'https://www.jma.go.jp/bosai/jmatile/data/nowc';
  const TIMELINE_CACHE_MS = 2 * 60 * 1000;
  const DEFAULT_CENTER = { lat: 33.91, lng: 134.66 };

  const JMA_RAIN_LEGEND = [
    { label: '0-1', color: '#f2f2ff' },
    { label: '1-5', color: '#a0d2ff' },
    { label: '5-10', color: '#218cff' },
    { label: '10-20', color: '#0041ff' },
    { label: '20-30', color: '#faf500' },
    { label: '30-50', color: '#ff9900' },
    { label: '50-80', color: '#ff2800' },
    { label: '80+', color: '#b40068' }
  ];

  const OPACITY_LEVELS = [
    { label: '濃', value: 0.80 },
    { label: '中', value: 0.65 },
    { label: '薄', value: 0.45 }
  ];

  let timelineCache_ = null;
  let timelineInflight_ = null;
  const pendingOverlayTimers_ = {};

  const modalState_ = {
    isOpen: false,
    lat: DEFAULT_CENTER.lat,
    lng: DEFAULT_CENTER.lng,
    map: null,
    mapCanvasEl: null,
    centerMarker: null,
    fieldPolys: [],
    fieldInfoWindow: null,
    showFields: true,
    mapTypeId: 'roadmap',
    opacityIdx: 0,
    timeline: null,
    frameIdx: 0,
    playing: false,
    playTimer: null
  };

  const miniState_ = {
    cardEl: null,
    map: null,
    centerMarker: null,
    fieldPolys: [],
    lat: null,
    lng: null,
    timeline: null,
    frameIdx: 0,
    playing: false,
    playTimer: null
  };

  const mainState_ = {
    active: false,
    opacityIdx: 1,
    timeline: null,
    frameIdx: 0,
    playing: false,
    playTimer: null,
    savedZoom: null,
    isWideView: false,
    loading: false
  };

  function pad2_(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function escHtml_(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function parseJmaUtcTimestamp_(str) {
    const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(str || '').trim());
    if (!m) return NaN;
    const y = Number(m[1]);
    const mo = Number(m[2]) - 1;
    const d = Number(m[3]);
    const h = Number(m[4]);
    const mi = Number(m[5]);
    const s = Number(m[6]);
    return Date.UTC(y, mo, d, h, mi, s);
  }

  function formatJstTime_(utcMs) {
    if (!isFinite(utcMs)) return '--:--';
    const d = new Date(utcMs + 9 * 3600 * 1000);
    return pad2_(d.getUTCHours()) + ':' + pad2_(d.getUTCMinutes());
  }

  function formatJstDateTime_(utcMs) {
    if (!isFinite(utcMs)) return '--/-- --:--';
    const d = new Date(utcMs + 9 * 3600 * 1000);
    return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + pad2_(d.getUTCHours()) + ':' + pad2_(d.getUTCMinutes());
  }

  function hasHrpnsElement_(entry) {
    if (!entry || typeof entry !== 'object') return false;
    if (!entry.basetime || !entry.validtime) return false;
    if (Array.isArray(entry.elements)) {
      return entry.elements.indexOf('hrpns') !== -1;
    }
    return true;
  }

  function buildTimelineFrames_(n1List, n2List) {
    const obsRaw = Array.isArray(n1List) ? n1List.filter(hasHrpnsElement_) : [];
    const fcRaw = Array.isArray(n2List) ? n2List.filter(hasHrpnsElement_) : [];

    const obsMapped = obsRaw
      .map(function (item) {
        return {
          basetime: String(item.basetime),
          validtime: String(item.validtime),
          validMs: parseJmaUtcTimestamp_(item.validtime),
          isForecast: false
        };
      })
      .filter(function (f) { return isFinite(f.validMs); })
      .sort(function (a, b) { return b.validMs - a.validMs; });

    const latestObsMs = obsMapped.length ? obsMapped[0].validMs : null;
    const obsKept = [];
    for (let i = 0; i < obsMapped.length && obsKept.length < 13; i++) {
      if (latestObsMs != null && (latestObsMs - obsMapped[i].validMs) > 60 * 60 * 1000) break;
      obsKept.push(obsMapped[i]);
    }

    const fcMapped = fcRaw
      .map(function (item) {
        return {
          basetime: String(item.basetime),
          validtime: String(item.validtime),
          validMs: parseJmaUtcTimestamp_(item.validtime),
          isForecast: true
        };
      })
      .filter(function (f) {
        if (!isFinite(f.validMs)) return false;
        if (latestObsMs != null && f.validMs <= latestObsMs) return false;
        return true;
      });

    const byValid = Object.create(null);
    fcMapped.forEach(function (f) {
      byValid[f.validtime] = f;
    });
    obsKept.forEach(function (f) {
      byValid[f.validtime] = f;
    });

    const frames = Object.keys(byValid)
      .map(function (k) { return byValid[k]; })
      .sort(function (a, b) { return a.validMs - b.validMs; });

    const refMs = latestObsMs != null ? latestObsMs : (frames.length ? frames[0].validMs : 0);
    let latestObsIndex = 0;
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const diffMin = Math.round((f.validMs - refMs) / 60000);
      f.diffMin = diffMin;
      f.timeLabel = formatJstTime_(f.validMs);
      f.dateTimeLabel = formatJstDateTime_(f.validMs);
      if (!f.isForecast && diffMin === 0) {
        f.badgeLabel = '実況';
        latestObsIndex = i;
      } else if (diffMin < 0) {
        f.badgeLabel = diffMin + '分';
      } else if (diffMin > 0) {
        f.badgeLabel = '+' + diffMin + '分 予報';
      } else {
        f.badgeLabel = f.isForecast ? '予報' : '実況';
      }
      if (!f.isForecast) latestObsIndex = i;
    }

    return {
      frames: frames,
      latestObsIndex: latestObsIndex,
      fetchedAt: Date.now()
    };
  }

  function fetchJmaNowcastTimeline_(forceRefresh) {
    if (!forceRefresh && timelineCache_ && timelineCache_.frames.length && (Date.now() - timelineCache_.fetchedAt) < TIMELINE_CACHE_MS) {
      return Promise.resolve(timelineCache_);
    }
    if (!forceRefresh && timelineInflight_) {
      return timelineInflight_;
    }

    const fetchJson = function (url) {
      return fetch(url, { cache: forceRefresh ? 'no-cache' : 'default' }).then(function (res) {
        if (!res.ok) throw new Error('JMA HTTP ' + res.status);
        return res.json();
      });
    };

    timelineInflight_ = Promise.all([fetchJson(JMA_N1_URL), fetchJson(JMA_N2_URL)])
      .then(function (results) {
        const parsed = buildTimelineFrames_(results[0], results[1]);
        if (!parsed.frames.length) {
          throw new Error('有効な雨雲データがありません');
        }
        timelineCache_ = parsed;
        timelineInflight_ = null;
        return parsed;
      })
      .catch(function (err) {
        timelineInflight_ = null;
        throw err;
      });

    return timelineInflight_;
  }

  function lngToTileX_(lng, z) {
    return Math.floor(((lng + 180) / 360) * Math.pow(2, z));
  }

  function latToTileY_(lat, z) {
    const rad = (lat * Math.PI) / 180;
    const n = Math.pow(2, z);
    return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  }

  /**
   * 気象庁 hrpns タイルは偶数ズーム (4, 6, 8, 10) のみ配信のため、
   * 奇数ズーム・高ズームは直近の偶数ネイティブズームへ丸めて拡大表示し、日本外リクエストも抑止する。
   */
  function resolveJmaTileSpec_(coord, zoom) {
    if (!coord || !isFinite(coord.x) || !isFinite(coord.y) || !isFinite(zoom)) return null;
    if (zoom < 4) return null;

    const nz = zoom >= 10 ? 10 : (zoom % 2 === 0 ? zoom : zoom - 1);
    const zDiff = zoom - nz;
    const scale = Math.pow(2, zDiff);
    const maxTiles = Math.pow(2, zoom);

    if (coord.y < 0 || coord.y >= maxTiles) return null;
    const normX = ((coord.x % maxTiles) + maxTiles) % maxTiles;
    const nx = Math.floor(normX / scale);
    const ny = Math.floor(coord.y / scale);
    const modX = normX - nx * scale;
    const modY = coord.y - ny * scale;

    const xMin = lngToTileX_(118, nz);
    const xMax = lngToTileX_(156, nz);
    const yMin = latToTileY_(49, nz);
    const yMax = latToTileY_(19, nz);
    if (nx < xMin || nx > xMax || ny < yMin || ny > yMax) return null;

    return {
      z: nz,
      x: nx,
      y: ny,
      scale: scale,
      modX: modX,
      modY: modY
    };
  }

  function createJmaNowcastMapType_(frame, opacity, tagKey) {
    const safeOpacity = isFinite(Number(opacity)) ? Number(opacity) : 0.7;
    return {
      tileSize: new google.maps.Size(256, 256),
      maxZoom: 45,
      minZoom: 4,
      name: 'JMA Nowcast',
      _jmaRainRadarLayer: true,
      _jmaRainRadarTag: tagKey || 'default',
      _frameKey: frame.basetime + '_' + frame.validtime,
      getTile: function (coord, zoom, ownerDocument) {
        const doc = ownerDocument || document;
        const div = doc.createElement('div');
        div.style.width = '256px';
        div.style.height = '256px';
        div.style.overflow = 'hidden';
        div.style.position = 'relative';
        div.style.pointerEvents = 'none';

        const spec = resolveJmaTileSpec_(coord, zoom);
        if (!spec) return div;

        const img = doc.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        img.src = JMA_TILE_BASE + '/' + frame.basetime + '/none/' + frame.validtime + '/surf/hrpns/' + spec.z + '/' + spec.x + '/' + spec.y + '.png';
        img.style.position = 'absolute';
        img.style.left = '0px';
        img.style.top = '0px';
        img.style.width = '256px';
        img.style.height = '256px';
        img.style.pointerEvents = 'none';
        img.style.opacity = String(safeOpacity);

        if (spec.scale > 1) {
          img.style.transformOrigin = '0 0';
          img.style.transform = 'translate(' + (-spec.modX * 256) + 'px, ' + (-spec.modY * 256) + 'px) scale(' + spec.scale + ')';
        }
        img.onerror = function () {
          img.style.display = 'none';
        };
        div.appendChild(img);
        return div;
      },
      releaseTile: function () {}
    };
  }

  function clearPendingOverlayTimer_(tagKey) {
    if (pendingOverlayTimers_[tagKey]) {
      clearTimeout(pendingOverlayTimers_[tagKey]);
      delete pendingOverlayTimers_[tagKey];
    }
  }

  function removeTaggedOverlays_(targetMap, tagKey, keepLayer) {
    if (!targetMap || !targetMap.overlayMapTypes) return;
    const arr = targetMap.overlayMapTypes;
    for (let i = arr.getLength() - 1; i >= 0; i--) {
      const item = arr.getAt(i);
      if (item && item._jmaRainRadarTag === tagKey && item !== keepLayer) {
        arr.removeAt(i);
      }
    }
  }

  function swapRadarOverlayOnMap_(targetMap, frame, opacity, tagKey) {
    if (!targetMap || !targetMap.overlayMapTypes || !frame || !global.google || !google.maps) return;
    clearPendingOverlayTimer_(tagKey);

    const arr = targetMap.overlayMapTypes;
    // 急速スクラブ時に古い待機レイヤーが溜まらないよう2層以上あれば即時掃除
    let existingCount = 0;
    for (let i = 0; i < arr.getLength(); i++) {
      const item = arr.getAt(i);
      if (item && item._jmaRainRadarTag === tagKey) existingCount++;
    }
    if (existingCount > 1) {
      removeTaggedOverlays_(targetMap, tagKey, null);
    }

    const newLayer = createJmaNowcastMapType_(frame, opacity, tagKey);
    arr.push(newLayer);

    pendingOverlayTimers_[tagKey] = setTimeout(function () {
      delete pendingOverlayTimers_[tagKey];
      removeTaggedOverlays_(targetMap, tagKey, newLayer);
    }, 220);
  }

  function clearRadarOverlayOnMap_(targetMap, tagKey) {
    clearPendingOverlayTimer_(tagKey);
    removeTaggedOverlays_(targetMap, tagKey, null);
  }

  function resolveMainGoogleMap_() {
    const candidates = [global.map];
    if (typeof global.getAppMainGoogleMap === 'function') {
      try { candidates.push(global.getAppMainGoogleMap()); } catch (e) {}
    }
    for (let i = 0; i < candidates.length; i++) {
      const m = candidates[i];
      if (m && typeof m.getCenter === 'function' && m.overlayMapTypes) return m;
    }
    return null;
  }

  function resolveTargetCoords_(lat, lng) {
    const nLat = Number(lat);
    const nLng = Number(lng);
    if (lat != null && lng != null && isFinite(nLat) && isFinite(nLng) && (nLat !== 0 || nLng !== 0)) {
      return { lat: nLat, lng: nLng };
    }
    const st = global.weatherSunshineState;
    if (st && isFinite(Number(st.lat)) && isFinite(Number(st.lng))) {
      return { lat: Number(st.lat), lng: Number(st.lng) };
    }
    const m = resolveMainGoogleMap_();
    if (m) {
      try {
        const c = m.getCenter();
        if (c && isFinite(c.lat()) && isFinite(c.lng())) {
          return { lat: c.lat(), lng: c.lng() };
        }
      } catch (e) {}
    }
    if (global.lastWeatherFetchPos && isFinite(Number(global.lastWeatherFetchPos.lat)) && isFinite(Number(global.lastWeatherFetchPos.lng))) {
      return { lat: Number(global.lastWeatherFetchPos.lat), lng: Number(global.lastWeatherFetchPos.lng) };
    }
    return { lat: DEFAULT_CENTER.lat, lng: DEFAULT_CENTER.lng };
  }

  function extractPathCoords_(gPoly) {
    if (!gPoly || typeof gPoly.getPath !== 'function') return null;
    try {
      const path = gPoly.getPath();
      if (!path || typeof path.getLength !== 'function') return null;
      const len = path.getLength();
      if (len < 3) return null;
      const coords = [];
      for (let i = 0; i < len; i++) {
        const pt = path.getAt(i);
        if (!pt) continue;
        const pLat = typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat);
        const pLng = typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng);
        if (isFinite(pLat) && isFinite(pLng)) coords.push({ lat: pLat, lng: pLng });
      }
      return coords.length >= 3 ? coords : null;
    } catch (e) {
      return null;
    }
  }

  function collectFieldPolygonsForRadar_() {
    if (typeof global.collectAppFieldPolygonsForRadar === 'function') {
      try {
        const extra = global.collectAppFieldPolygonsForRadar();
        if (Array.isArray(extra) && extra.length) return extra;
      } catch (e) {}
    }
    const result = [];
    const loaded = global.loadedPolygons;
    if (loaded && typeof loaded === 'object') {
      const keys = Object.keys(loaded);
      for (let i = 0; i < keys.length; i++) {
        const item = loaded[keys[i]];
        if (!item || item.isMarker || !item.polygon) continue;
        const path = extractPathCoords_(item.polygon);
        if (path) {
          result.push({ name: String(item.name || item.fieldName || '圃場'), path: path });
        }
      }
      if (result.length) return result;
    }
    const list = global.polygons;
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        const poly = list[i];
        const path = extractPathCoords_(poly);
        if (path) {
          const pd = (poly && poly.pData) || {};
          result.push({ name: String(pd.name || pd.fieldName || '圃場'), path: path });
        }
      }
    }
    return result;
  }

  function buildLegendSwatchesHtml_(compact) {
    return '<div class="rr-legend-bar' + (compact ? ' is-compact' : '') + '">' +
      '<span class="rr-legend-unit">mm/h</span>' +
      JMA_RAIN_LEGEND.map(function (item) {
        return '<span class="rr-legend-chip" title="' + escHtml_(item.label) + ' mm/h">' +
          '<i style="background:' + item.color + '"></i>' +
          (compact ? '' : '<em>' + escHtml_(item.label) + '</em>') +
        '</span>';
      }).join('') +
      '<span class="rr-legend-credit">出典：気象庁</span>' +
    '</div>';
  }

  function ensureRainRadarStyle_() {
    if (typeof document === 'undefined' || document.getElementById('jmaRainRadarStyle')) return;
    const style = document.createElement('style');
    style.id = 'jmaRainRadarStyle';
    style.textContent = [
      '#btnRainRadar.is-radar-active{background:#0277bd!important;color:#ffffff!important;border-color:#01579b!important;box-shadow:0 0 0 2px rgba(2,119,189,0.28);}',
      '.yw-mini-radar-card{position:relative;margin-top:10px;border-radius:12px;overflow:hidden;border:1px solid #2c3544;background:#0f172a;height:190px;cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent;}',
      '#weatherModal.yw-modal.yw-theme-light .yw-mini-radar-card{border-color:#cbd5e1;background:#e2e8f0;}',
      '.yw-mini-radar-map{position:absolute;inset:0;width:100%;height:100%;}',
      '.yw-mini-radar-placeholder{height:100%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#94a3b8;padding:12px;text-align:center;}',
      '.yw-mini-radar-top{position:absolute;top:8px;left:8px;right:8px;display:flex;align-items:center;justify-content:space-between;gap:6px;pointer-events:none;z-index:5;}',
      '.yw-mini-radar-badge{display:inline-flex;align-items:center;gap:5px;background:rgba(15,23,42,0.86);color:#f8fafc;border:1px solid rgba(148,163,184,0.35);border-radius:999px;padding:4px 9px;font-size:11px;font-weight:700;backdrop-filter:blur(4px);box-shadow:0 2px 6px rgba(0,0,0,0.28);}',
      '.yw-mini-radar-badge.is-forecast{border-color:rgba(251,146,60,0.65);}',
      '.yw-mini-radar-time{color:#38bdf8;font-variant-numeric:tabular-nums;}',
      '.yw-mini-radar-badge.is-forecast .yw-mini-radar-time{color:#fdba74;}',
      '.yw-mini-radar-play{pointer-events:auto;border:1px solid rgba(148,163,184,0.45);background:rgba(15,23,42,0.88);color:#fff;border-radius:999px;padding:4px 10px;font-size:11px;font-weight:700;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,0.28);}',
      '.yw-mini-radar-bottom{position:absolute;bottom:7px;left:8px;right:8px;display:flex;align-items:flex-end;justify-content:space-between;gap:6px;pointer-events:none;z-index:5;}',
      '.yw-mini-radar-chips{display:flex;flex-wrap:wrap;gap:4px;pointer-events:auto;}',
      '.yw-mini-radar-chip{border:1px solid rgba(148,163,184,0.45);background:rgba(15,23,42,0.84);color:#e2e8f0;border-radius:999px;padding:3px 7px;font-size:10px;font-weight:700;cursor:pointer;line-height:1.2;}',
      '.yw-mini-radar-chip.is-active{background:#0284c7;border-color:#38bdf8;color:#fff;}',
      '.yw-mini-radar-expand{display:inline-flex;flex-direction:column;align-items:flex-end;gap:2px;}',
      '.yw-mini-radar-expand-pill{background:rgba(2,132,199,0.92);color:#fff;border-radius:999px;padding:3px 8px;font-size:10px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,0.28);white-space:nowrap;}',
      '.yw-mini-radar-credit{background:rgba(15,23,42,0.72);color:#cbd5e1;border-radius:4px;padding:1px 5px;font-size:9px;white-space:nowrap;}',
      '.yw-radar-btn-row{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;}',
      '.yw-radar-btn-row .yw-radar-btn{margin-top:0;flex:1 1 140px;}',
      '.yw-radar-btn.yw-radar-btn-sub{border-color:#0ea5e9;background:linear-gradient(180deg,#0f3548,#0b2533);color:#e0f2fe;}',
      '#weatherModal.yw-modal.yw-theme-light .yw-radar-btn.yw-radar-btn-sub{border-color:#0284c7;background:linear-gradient(180deg,#0ea5e9,#0284c7);color:#ffffff;}',
      '#radarModal{z-index:10050!important;}',
      '.rr-modal-shell{background:#0f172a;color:#f8fafc;width:96%;max-width:980px;height:92vh;height:92dvh;border-radius:14px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 16px 48px rgba(0,0,0,0.55);border:1px solid #334155;}',
      '.rr-header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;background:linear-gradient(90deg,#0c4a6e,#1d4ed8);color:#fff;flex-shrink:0;}',
      '.rr-header-title{display:flex;align-items:center;gap:8px;min-width:0;flex:1;}',
      '.rr-header-title h3{margin:0;font-size:15px;font-weight:800;white-space:nowrap;}',
      '.rr-time-pill{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;background:rgba(15,23,42,0.55);border:1px solid rgba(255,255,255,0.28);white-space:nowrap;font-variant-numeric:tabular-nums;}',
      '.rr-time-pill.is-forecast{background:rgba(234,88,12,0.85);border-color:rgba(255,237,213,0.55);}',
      '.rr-header-actions{display:flex;align-items:center;gap:5px;flex-shrink:0;}',
      '.rr-hbtn{border:1px solid rgba(255,255,255,0.28);background:rgba(15,23,42,0.35);color:#fff;border-radius:8px;padding:5px 8px;font-size:12px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:3px;line-height:1.1;white-space:nowrap;}',
      '.rr-hbtn.is-on{background:#16a34a;border-color:#86efac;}',
      '.rr-close-btn{border:none;background:rgba(255,255,255,0.16);color:#fff;width:32px;height:32px;border-radius:8px;font-size:20px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;}',
      '.rr-map-wrap{flex:1;position:relative;min-height:220px;background:#1e293b;}',
      '.rr-map-canvas{position:absolute;inset:0;width:100%;height:100%;}',
      '.rr-map-tools{position:absolute;top:10px;right:10px;display:flex;flex-direction:column;gap:6px;z-index:10;}',
      '.rr-tool-btn{border:1px solid rgba(148,163,184,0.45);background:rgba(15,23,42,0.88);color:#f8fafc;border-radius:8px;padding:6px 10px;font-size:11px;font-weight:700;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.32);white-space:nowrap;}',
      '.rr-map-legend-wrap{position:absolute;left:10px;bottom:10px;z-index:10;max-width:calc(100% - 60px);pointer-events:none;}',
      '.rr-legend-bar{display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px;background:rgba(15,23,42,0.88);color:#e2e8f0;border:1px solid rgba(148,163,184,0.35);border-radius:8px;padding:4px 8px;font-size:10px;box-shadow:0 2px 8px rgba(0,0,0,0.3);}',
      '.rr-legend-unit{font-weight:700;color:#94a3b8;margin-right:2px;}',
      '.rr-legend-chip{display:inline-flex;align-items:center;gap:2px;}',
      '.rr-legend-chip i{display:inline-block;width:12px;height:9px;border-radius:2px;border:1px solid rgba(255,255,255,0.25);}',
      '.rr-legend-chip em{font-style:normal;font-size:9px;color:#cbd5e1;}',
      '.rr-legend-bar.is-compact .rr-legend-chip i{width:14px;height:7px;}',
      '.rr-legend-credit{font-size:9px;color:#94a3b8;margin-left:4px;}',
      '.rr-error-banner{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(15,23,42,0.82);z-index:15;padding:16px;}',
      '.rr-error-box{background:#1e293b;border:1px solid #475569;border-radius:12px;padding:16px;max-width:340px;text-align:center;color:#f8fafc;}',
      '.rr-controls{background:#111827;border-top:1px solid #1f2937;padding:10px 12px max(10px, env(safe-area-inset-bottom, 0px));flex-shrink:0;}',
      '.rr-ctrl-row{display:flex;align-items:center;gap:8px;}',
      '.rr-play-btn{border:none;background:#0284c7;color:#fff;border-radius:8px;padding:7px 12px;font-size:12px;font-weight:800;cursor:pointer;white-space:nowrap;}',
      '.rr-play-btn.is-playing{background:#dc2626;}',
      '.rr-step-btn{border:1px solid #334155;background:#1e293b;color:#e2e8f0;border-radius:8px;padding:6px 9px;font-size:12px;font-weight:700;cursor:pointer;}',
      '.rr-slider{flex:1;min-width:80px;accent-color:#38bdf8;cursor:pointer;}',
      '.rr-op-btn{border:1px solid #334155;background:#1e293b;color:#cbd5e1;border-radius:8px;padding:6px 9px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;}',
      '.rr-ticks{display:flex;justify-content:space-between;font-size:10px;color:#94a3b8;margin-top:5px;padding:0 2px;font-variant-numeric:tabular-nums;}',
      '#mainMapRainRadarBar{position:fixed;left:50%;transform:translateX(-50%);bottom:max(14px, calc(10px + env(safe-area-inset-bottom, 0px)));width:min(440px, calc(100vw - 20px));background:rgba(15,23,42,0.94);color:#f8fafc;border:1px solid rgba(56,189,248,0.45);border-radius:14px;padding:9px 12px;box-shadow:0 8px 28px rgba(0,0,0,0.45);z-index:2150;display:none;backdrop-filter:blur(6px);box-sizing:border-box;}',
      '.rr-float-head{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;}',
      '.rr-float-title{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:800;min-width:0;}',
      '.rr-float-actions{display:flex;align-items:center;gap:4px;flex-shrink:0;}',
      '.rr-fbtn{border:1px solid rgba(148,163,184,0.4);background:#1e293b;color:#f8fafc;border-radius:7px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;}',
      '.rr-fbtn.is-active{background:#0284c7;border-color:#38bdf8;}',
      '.rr-float-foot{margin-top:6px;display:flex;justify-content:center;}',
      '@media (max-width:520px){.rr-header-title h3{font-size:13px;}.rr-hbtn{padding:5px 7px;font-size:11px;}.rr-legend-chip em{display:none;}}'
    ].join('');
    document.head.appendChild(style);
  }

  function yahooRadarUrl_(lat, lng) {
    return 'https://weather.yahoo.co.jp/weather/zoomradar/?lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lng) + '&z=11';
  }

  function stopModalPlayback_() {
    modalState_.playing = false;
    if (modalState_.playTimer) {
      clearTimeout(modalState_.playTimer);
      modalState_.playTimer = null;
    }
    updateModalPlayButtonDom_();
  }

  function updateModalPlayButtonDom_() {
    const btn = document.getElementById('rrModalPlayBtn');
    if (!btn) return;
    btn.textContent = modalState_.playing ? '⏸ 停止' : '▶ 再生';
    btn.classList.toggle('is-playing', !!modalState_.playing);
  }

  function syncModalFieldPolygons_() {
    if (!modalState_.map || !global.google || !google.maps) return;
    modalState_.fieldPolys.forEach(function (p) {
      try { p.setMap(null); } catch (e) {}
    });
    modalState_.fieldPolys = [];
    if (!modalState_.showFields) return;

    const list = collectFieldPolygonsForRadar_();
    if (!list.length) return;
    if (!modalState_.fieldInfoWindow) {
      modalState_.fieldInfoWindow = new google.maps.InfoWindow();
    }
    list.forEach(function (item) {
      const poly = new google.maps.Polygon({
        paths: item.path,
        strokeColor: '#ffeb3b',
        strokeOpacity: 0.95,
        strokeWeight: 2,
        fillColor: '#ffeb3b',
        fillOpacity: 0.14,
        map: modalState_.map,
        zIndex: 5
      });
      poly.addListener('click', function (ev) {
        if (!modalState_.fieldInfoWindow) return;
        modalState_.fieldInfoWindow.setContent('<div style="color:#111;font-weight:bold;font-size:12px;">' + escHtml_(item.name) + '</div>');
        modalState_.fieldInfoWindow.setPosition(ev && ev.latLng ? ev.latLng : item.path[0]);
        modalState_.fieldInfoWindow.open(modalState_.map);
      });
      modalState_.fieldPolys.push(poly);
    });
  }

  function ensureModalSkeleton_() {
    ensureRainRadarStyle_();
    let modal = document.getElementById('radarModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'radarModal';
      document.body.appendChild(modal);
    }
    modal.style.cssText = 'display:none;position:fixed;inset:0;width:100%;height:100%;background:rgba(2,6,23,0.88);z-index:10050;flex-direction:column;justify-content:center;align-items:center;';
    modal.onclick = function (ev) {
      if (ev.target === modal) closeAppRainRadarModal();
    };

    if (!modal.querySelector('.rr-modal-shell')) {
      modal.innerHTML =
        '<div class="rr-modal-shell" onclick="event.stopPropagation()">' +
          '<div class="rr-header">' +
            '<div class="rr-header-title">' +
              '<h3>🌧️ 雨雲レーダー</h3>' +
              '<span id="rrModalTimeBadge" class="rr-time-pill">読込中...</span>' +
            '</div>' +
            '<div class="rr-header-actions">' +
              '<button type="button" id="rrModalRefreshBtn" class="rr-hbtn" title="最新データに更新">🔄</button>' +
              '<button type="button" id="rrModalFieldBtn" class="rr-hbtn is-on" title="登録圃場の表示切替">🌾 畑</button>' +
              '<a id="rrModalYahooLink" class="rr-hbtn" href="#" target="_blank" rel="noopener noreferrer" title="Yahoo!天気で見る">Yahoo! ↗</a>' +
              '<button type="button" id="rrModalCloseBtn" class="rr-close-btn" aria-label="閉じる">×</button>' +
            '</div>' +
          '</div>' +
          '<div class="rr-map-wrap">' +
            '<div id="rrMapCanvas" class="rr-map-canvas"></div>' +
            '<div class="rr-map-tools">' +
              '<button type="button" id="rrModalMapTypeBtn" class="rr-tool-btn">🛰️ 航空</button>' +
              '<button type="button" id="rrModalCenterBtn" class="rr-tool-btn">🎯 中心</button>' +
              '<button type="button" id="rrModalMainMapBtn" class="rr-tool-btn" style="display:none;">🗺️ 地図に重ねる</button>' +
            '</div>' +
            '<div class="rr-map-legend-wrap">' + buildLegendSwatchesHtml_(false) + '</div>' +
            '<div id="rrModalError" class="rr-error-banner">' +
              '<div class="rr-error-box">' +
                '<div id="rrModalErrorText" style="font-size:13px;font-weight:bold;margin-bottom:10px;">雨雲データの取得に失敗しました</div>' +
                '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">' +
                  '<button type="button" id="rrModalRetryBtn" class="rr-play-btn">🔄 再試行</button>' +
                  '<a id="rrModalErrYahoo" class="rr-hbtn" href="#" target="_blank" rel="noopener noreferrer">Yahoo!天気で開く ↗</a>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="rr-controls">' +
            '<div class="rr-ctrl-row">' +
              '<button type="button" id="rrModalPlayBtn" class="rr-play-btn">▶ 再生</button>' +
              '<button type="button" id="rrModalPrevBtn" class="rr-step-btn" title="1コマ戻る">◀</button>' +
              '<input type="range" id="rrModalSlider" class="rr-slider" min="0" max="0" value="0">' +
              '<button type="button" id="rrModalNextBtn" class="rr-step-btn" title="1コマ進む">▶</button>' +
              '<button type="button" id="rrModalOpacityBtn" class="rr-op-btn" title="雨雲の濃さ切替">濃</button>' +
            '</div>' +
            '<div id="rrModalTicks" class="rr-ticks"><span>--:--</span><span>実況</span><span>--:--</span></div>' +
          '</div>' +
        '</div>';

      document.getElementById('rrModalCloseBtn').onclick = closeAppRainRadarModal;
      document.getElementById('rrModalRefreshBtn').onclick = function () { loadModalRadarTimeline_(true); };
      document.getElementById('rrModalRetryBtn').onclick = function () { loadModalRadarTimeline_(true); };
      document.getElementById('rrModalFieldBtn').onclick = function () {
        modalState_.showFields = !modalState_.showFields;
        this.classList.toggle('is-on', modalState_.showFields);
        syncModalFieldPolygons_();
      };
      document.getElementById('rrModalMapTypeBtn').onclick = function () {
        modalState_.mapTypeId = modalState_.mapTypeId === 'roadmap' ? 'hybrid' : 'roadmap';
        this.textContent = modalState_.mapTypeId === 'roadmap' ? '🛰️ 航空' : '🗺️ 地図';
        if (modalState_.map) modalState_.map.setMapTypeId(modalState_.mapTypeId);
      };
      document.getElementById('rrModalCenterBtn').onclick = function () {
        if (modalState_.map) {
          modalState_.map.setCenter({ lat: modalState_.lat, lng: modalState_.lng });
          if (modalState_.map.getZoom() < 9) modalState_.map.setZoom(11);
        }
      };
      document.getElementById('rrModalMainMapBtn').onclick = function () {
        closeAppRainRadarModal();
        toggleMainMapRainRadar(true);
      };
      document.getElementById('rrModalPlayBtn').onclick = toggleModalPlayback_;
      document.getElementById('rrModalPrevBtn').onclick = function () {
        stopModalPlayback_();
        stepModalFrame_(-1);
      };
      document.getElementById('rrModalNextBtn').onclick = function () {
        stopModalPlayback_();
        stepModalFrame_(1);
      };
      document.getElementById('rrModalSlider').oninput = function () {
        stopModalPlayback_();
        applyModalFrame_(Number(this.value));
      };
      document.getElementById('rrModalOpacityBtn').onclick = function () {
        modalState_.opacityIdx = (modalState_.opacityIdx + 1) % OPACITY_LEVELS.length;
        this.textContent = OPACITY_LEVELS[modalState_.opacityIdx].label;
        applyModalFrame_(modalState_.frameIdx);
      };
    }

    return modal;
  }

  function applyModalFrame_(idx) {
    const tl = modalState_.timeline;
    if (!tl || !tl.frames.length || !modalState_.map) return;
    const clamped = Math.max(0, Math.min(tl.frames.length - 1, idx));
    modalState_.frameIdx = clamped;
    const frame = tl.frames[clamped];
    const opacity = OPACITY_LEVELS[modalState_.opacityIdx].value;

    swapRadarOverlayOnMap_(modalState_.map, frame, opacity, 'modal');

    const badge = document.getElementById('rrModalTimeBadge');
    if (badge) {
      badge.textContent = frame.timeLabel + ' (' + frame.badgeLabel + ')';
      badge.classList.toggle('is-forecast', !!frame.isForecast);
    }
    const slider = document.getElementById('rrModalSlider');
    if (slider) {
      slider.max = String(tl.frames.length - 1);
      slider.value = String(clamped);
    }
  }

  function stepModalFrame_(delta) {
    const tl = modalState_.timeline;
    if (!tl || !tl.frames.length) return;
    let next = modalState_.frameIdx + delta;
    if (next >= tl.frames.length) next = 0;
    if (next < 0) next = tl.frames.length - 1;
    applyModalFrame_(next);
  }

  function scheduleModalTick_() {
    if (!modalState_.playing || !modalState_.isOpen) return;
    const tl = modalState_.timeline;
    if (!tl || !tl.frames.length) {
      stopModalPlayback_();
      return;
    }
    const atEnd = modalState_.frameIdx >= tl.frames.length - 1;
    modalState_.playTimer = setTimeout(function () {
      if (!modalState_.playing || !modalState_.isOpen) return;
      stepModalFrame_(1);
      scheduleModalTick_();
    }, atEnd ? 1500 : 850);
  }

  function toggleModalPlayback_() {
    if (modalState_.playing) {
      stopModalPlayback_();
      return;
    }
    const tl = modalState_.timeline;
    if (!tl || tl.frames.length < 2) return;
    modalState_.playing = true;
    updateModalPlayButtonDom_();
    scheduleModalTick_();
  }

  function updateModalTicks_() {
    const ticksEl = document.getElementById('rrModalTicks');
    const tl = modalState_.timeline;
    if (!ticksEl || !tl || !tl.frames.length) return;
    const first = tl.frames[0];
    const obs = tl.frames[tl.latestObsIndex] || first;
    const last = tl.frames[tl.frames.length - 1];
    ticksEl.innerHTML =
      '<span>' + escHtml_(first.timeLabel) + ' (' + escHtml_(first.badgeLabel) + ')</span>' +
      '<span>● ' + escHtml_(obs.timeLabel) + ' 実況</span>' +
      '<span>' + escHtml_(last.timeLabel) + ' (' + escHtml_(last.badgeLabel) + ')</span>';
  }

  function setModalError_(errMsg) {
    const errEl = document.getElementById('rrModalError');
    const txtEl = document.getElementById('rrModalErrorText');
    if (!errEl) return;
    if (!errMsg) {
      errEl.style.display = 'none';
      return;
    }
    if (txtEl) txtEl.textContent = errMsg;
    errEl.style.display = 'flex';
  }

  function loadModalRadarTimeline_(forceRefresh) {
    const badge = document.getElementById('rrModalTimeBadge');
    if (badge) badge.textContent = '更新中...';
    setModalError_(null);

    fetchJmaNowcastTimeline_(!!forceRefresh)
      .then(function (tl) {
        if (!modalState_.isOpen) return;
        modalState_.timeline = tl;
        updateModalTicks_();
        applyModalFrame_(tl.latestObsIndex);
      })
      .catch(function (err) {
        console.warn('JMA radar load error:', err);
        if (badge) badge.textContent = '取得エラー';
        setModalError_('気象庁の雨雲データを取得できませんでした（通信環境または一時的な制限）');
      });
  }

  function openAppRainRadarModal(lat, lng) {
    stopWeatherMiniRadar_();
    const pos = resolveTargetCoords_(lat, lng);
    modalState_.lat = pos.lat;
    modalState_.lng = pos.lng;
    modalState_.isOpen = true;

    const modal = ensureModalSkeleton_();
    modal.style.display = 'flex';

    const yUrl = yahooRadarUrl_(pos.lat, pos.lng);
    const yLink = document.getElementById('rrModalYahooLink');
    const yErr = document.getElementById('rrModalErrYahoo');
    if (yLink) yLink.href = yUrl;
    if (yErr) yErr.href = yUrl;

    const mainBtn = document.getElementById('rrModalMainMapBtn');
    if (mainBtn) mainBtn.style.display = resolveMainGoogleMap_() ? 'block' : 'none';

    const canvas = document.getElementById('rrMapCanvas');
    if (canvas && global.google && google.maps) {
      if (!modalState_.map || modalState_.mapCanvasEl !== canvas) {
        modalState_.mapCanvasEl = canvas;
        modalState_.map = new google.maps.Map(canvas, {
          center: pos,
          zoom: 11,
          minZoom: 4,
          maxZoom: 18,
          mapTypeId: modalState_.mapTypeId,
          gestureHandling: 'greedy',
          disableDefaultUI: true,
          zoomControl: true
        });
      } else {
        modalState_.map.setCenter(pos);
        modalState_.map.setMapTypeId(modalState_.mapTypeId);
        google.maps.event.trigger(modalState_.map, 'resize');
      }

      if (!modalState_.centerMarker) {
        modalState_.centerMarker = new google.maps.Marker({
          position: pos,
          map: modalState_.map,
          title: '対象地点',
          zIndex: 20,
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: 7,
            fillColor: '#ef4444',
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2.5
          }
        });
      } else {
        modalState_.centerMarker.setPosition(pos);
        modalState_.centerMarker.setMap(modalState_.map);
      }

      syncModalFieldPolygons_();
      loadModalRadarTimeline_(false);
    } else {
      setModalError_('地図ライブラリが読み込まれていません。Yahoo!天気の雨雲レーダーをご利用ください。');
    }
  }

  function closeAppRainRadarModal() {
    modalState_.isOpen = false;
    stopModalPlayback_();
    const modal = document.getElementById('radarModal');
    if (modal) modal.style.display = 'none';
  }

  // =====================================================================
  // 天気モーダル内 ミニ雨雲レーダー
  // =====================================================================
  function stopWeatherMiniRadar_() {
    miniState_.playing = false;
    if (miniState_.playTimer) {
      clearTimeout(miniState_.playTimer);
      miniState_.playTimer = null;
    }
    const playBtn = miniState_.cardEl && miniState_.cardEl.querySelector ? miniState_.cardEl.querySelector('.yw-mini-radar-play') : null;
    if (playBtn) playBtn.textContent = '▶';
  }

  function isMiniCardActive_() {
    const card = miniState_.cardEl;
    if (!card || !card.isConnected) return false;
    const modal = document.getElementById('weatherModal');
    if (modal && (!modal.style.display || modal.style.display === 'none')) return false;
    return card.offsetParent !== null;
  }

  function applyMiniRadarFrame_(idx) {
    const tl = miniState_.timeline;
    const card = miniState_.cardEl;
    if (!tl || !tl.frames.length || !miniState_.map || !card) return;
    const clamped = Math.max(0, Math.min(tl.frames.length - 1, idx));
    miniState_.frameIdx = clamped;
    const frame = tl.frames[clamped];

    swapRadarOverlayOnMap_(miniState_.map, frame, 0.72, 'mini');

    const badge = card.querySelector('.yw-mini-radar-badge');
    const timeSpan = card.querySelector('.yw-mini-radar-time');
    if (badge) badge.classList.toggle('is-forecast', !!frame.isForecast);
    if (timeSpan) timeSpan.textContent = frame.timeLabel + ' (' + frame.badgeLabel + ')';

    card.querySelectorAll('.yw-mini-radar-chip').forEach(function (btn) {
      const targetMin = Number(btn.getAttribute('data-target-min'));
      const activeIdx = findClosestFrameIndex_(tl, targetMin);
      btn.classList.toggle('is-active', activeIdx === clamped);
    });
  }

  function findClosestFrameIndex_(tl, targetDiffMin) {
    if (!tl || !tl.frames.length) return 0;
    let bestIdx = tl.latestObsIndex;
    let bestDelta = Infinity;
    for (let i = 0; i < tl.frames.length; i++) {
      const d = Math.abs(tl.frames[i].diffMin - targetDiffMin);
      if (d < bestDelta) {
        bestDelta = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function scheduleMiniTick_() {
    if (!miniState_.playing) return;
    if (!isMiniCardActive_()) {
      stopWeatherMiniRadar_();
      return;
    }
    const tl = miniState_.timeline;
    if (!tl || !tl.frames.length) {
      stopWeatherMiniRadar_();
      return;
    }
    const startIdx = tl.latestObsIndex;
    const atEnd = miniState_.frameIdx >= tl.frames.length - 1;
    miniState_.playTimer = setTimeout(function () {
      if (!miniState_.playing || !isMiniCardActive_()) {
        stopWeatherMiniRadar_();
        return;
      }
      const next = atEnd ? startIdx : miniState_.frameIdx + 1;
      applyMiniRadarFrame_(next);
      scheduleMiniTick_();
    }, atEnd ? 1400 : 950);
  }

  function mountWeatherMiniRadar_(rootEl) {
    ensureRainRadarStyle_();
    const scope = rootEl && typeof rootEl.querySelector === 'function' ? rootEl : document;
    const card = scope.querySelector('[data-yw-mini-radar="1"]');
    if (!card) return;

    const lat = Number(card.getAttribute('data-lat'));
    const lng = Number(card.getAttribute('data-lng'));
    if (!isFinite(lat) || !isFinite(lng)) return;

    if (!global.google || !google.maps) {
      card.innerHTML = '<div class="yw-mini-radar-placeholder">🌧️ タップして雨雲レーダーを開く</div>';
      card.onclick = function () { openAppRainRadarModal(lat, lng); };
      return;
    }

    if (miniState_.cardEl === card && miniState_.map && Math.abs(miniState_.lat - lat) < 0.0001 && Math.abs(miniState_.lng - lng) < 0.0001) {
      try {
        google.maps.event.trigger(miniState_.map, 'resize');
        miniState_.map.setCenter({ lat: lat, lng: lng });
      } catch (e) {}
      return;
    }

    stopWeatherMiniRadar_();
    miniState_.cardEl = card;
    miniState_.lat = lat;
    miniState_.lng = lng;
    miniState_.fieldPolys.forEach(function (p) { try { p.setMap(null); } catch (e) {} });
    miniState_.fieldPolys = [];

    card.innerHTML =
      '<div class="yw-mini-radar-map"></div>' +
      '<div class="yw-mini-radar-top">' +
        '<span class="yw-mini-radar-badge"><span>🌧️ 雨雲</span><span class="yw-mini-radar-time">読込中...</span></span>' +
        '<button type="button" class="yw-mini-radar-play" title="再生/停止">▶</button>' +
      '</div>' +
      '<div class="yw-mini-radar-bottom">' +
        '<div class="yw-mini-radar-chips">' +
          '<button type="button" class="yw-mini-radar-chip is-active" data-target-min="0">実況</button>' +
          '<button type="button" class="yw-mini-radar-chip" data-target-min="15">+15分</button>' +
          '<button type="button" class="yw-mini-radar-chip" data-target-min="30">+30分</button>' +
          '<button type="button" class="yw-mini-radar-chip" data-target-min="60">+60分</button>' +
        '</div>' +
        '<div class="yw-mini-radar-expand">' +
          '<span class="yw-mini-radar-expand-pill">🔍 大画面</span>' +
          '<span class="yw-mini-radar-credit">出典：気象庁</span>' +
        '</div>' +
      '</div>';

    const mapDiv = card.querySelector('.yw-mini-radar-map');
    const pos = { lat: lat, lng: lng };
    const miniMap = new google.maps.Map(mapDiv, {
      center: pos,
      zoom: 10,
      mapTypeId: 'roadmap',
      disableDefaultUI: true,
      gestureHandling: 'none',
      clickableIcons: false,
      keyboardShortcuts: false
    });
    miniState_.map = miniMap;

    miniState_.centerMarker = new google.maps.Marker({
      position: pos,
      map: miniMap,
      clickable: false,
      zIndex: 20,
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 5.5,
        fillColor: '#ef4444',
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: 2
      }
    });

    const fields = collectFieldPolygonsForRadar_();
    for (let i = 0; i < fields.length && i < 250; i++) {
      miniState_.fieldPolys.push(new google.maps.Polygon({
        paths: fields[i].path,
        strokeColor: '#f59e0b',
        strokeOpacity: 0.9,
        strokeWeight: 1.5,
        fillColor: '#fbbf24',
        fillOpacity: 0.18,
        clickable: false,
        map: miniMap,
        zIndex: 5
      }));
    }

    card.onclick = function () {
      openAppRainRadarModal(lat, lng);
    };

    const playBtn = card.querySelector('.yw-mini-radar-play');
    if (playBtn) {
      playBtn.onclick = function (ev) {
        ev.stopPropagation();
        if (miniState_.playing) {
          stopWeatherMiniRadar_();
          return;
        }
        if (!miniState_.timeline || miniState_.timeline.frames.length < 2) return;
        miniState_.playing = true;
        playBtn.textContent = '⏸';
        scheduleMiniTick_();
      };
    }

    card.querySelectorAll('.yw-mini-radar-chip').forEach(function (btn) {
      btn.onclick = function (ev) {
        ev.stopPropagation();
        stopWeatherMiniRadar_();
        if (!miniState_.timeline) return;
        const targetMin = Number(btn.getAttribute('data-target-min'));
        applyMiniRadarFrame_(findClosestFrameIndex_(miniState_.timeline, targetMin));
      };
    });

    fetchJmaNowcastTimeline_(false)
      .then(function (tl) {
        if (miniState_.cardEl !== card || !card.isConnected) return;
        miniState_.timeline = tl;
        applyMiniRadarFrame_(tl.latestObsIndex);
      })
      .catch(function () {
        if (miniState_.cardEl !== card || !card.isConnected) return;
        const timeSpan = card.querySelector('.yw-mini-radar-time');
        if (timeSpan) timeSpan.textContent = '取得失敗（タップで再試行）';
      });
  }

  // =====================================================================
  // メイン圃場マップ上の「雨雲 ON/OFF」レイヤー＋フローティングバー
  // =====================================================================
  function stopMainPlayback_() {
    mainState_.playing = false;
    if (mainState_.playTimer) {
      clearTimeout(mainState_.playTimer);
      mainState_.playTimer = null;
    }
    const playBtn = document.getElementById('rrMainPlayBtn');
    if (playBtn) {
      playBtn.textContent = '▶ 再生';
      playBtn.classList.remove('is-playing');
    }
  }

  function ensureMainFloatBar_() {
    ensureRainRadarStyle_();
    let bar = document.getElementById('mainMapRainRadarBar');
    if (bar) return bar;

    bar = document.createElement('div');
    bar.id = 'mainMapRainRadarBar';
    bar.onclick = function (ev) { ev.stopPropagation(); };
    bar.innerHTML =
      '<div class="rr-float-head">' +
        '<div class="rr-float-title">' +
          '<span>🌧️ 雨雲</span>' +
          '<span id="rrMainTimeBadge" class="rr-time-pill">読込中...</span>' +
        '</div>' +
        '<div class="rr-float-actions">' +
          '<button type="button" id="rrMainWideBtn" class="rr-fbtn" title="広域と圃場ズームを切替">🔭 広域</button>' +
          '<button type="button" id="rrMainExpandBtn" class="rr-fbtn" title="大画面モーダルで開く">🔍 大画面</button>' +
          '<button type="button" id="rrMainCloseBtn" class="rr-fbtn" title="雨雲をOFFにする">✕</button>' +
        '</div>' +
      '</div>' +
      '<div class="rr-ctrl-row">' +
        '<button type="button" id="rrMainPlayBtn" class="rr-play-btn">▶ 再生</button>' +
        '<input type="range" id="rrMainSlider" class="rr-slider" min="0" max="0" value="0">' +
        '<button type="button" id="rrMainOpacityBtn" class="rr-op-btn" title="雨雲の濃さ切替">中</button>' +
      '</div>' +
      '<div class="rr-float-foot">' + buildLegendSwatchesHtml_(true) + '</div>';

    document.body.appendChild(bar);

    document.getElementById('rrMainCloseBtn').onclick = function () {
      toggleMainMapRainRadar(false);
    };
    document.getElementById('rrMainExpandBtn').onclick = function () {
      const m = resolveMainGoogleMap_();
      const c = m ? m.getCenter() : null;
      openAppRainRadarModal(c ? c.lat() : null, c ? c.lng() : null);
    };
    document.getElementById('rrMainWideBtn').onclick = function () {
      const m = resolveMainGoogleMap_();
      if (!m) return;
      if (!mainState_.isWideView) {
        const curZ = m.getZoom();
        mainState_.savedZoom = curZ;
        if (curZ > 11) m.setZoom(10);
        mainState_.isWideView = true;
        this.textContent = '📍 戻る';
        this.classList.add('is-active');
      } else {
        if (mainState_.savedZoom != null) m.setZoom(mainState_.savedZoom);
        mainState_.isWideView = false;
        this.textContent = '🔭 広域';
        this.classList.remove('is-active');
      }
    };
    document.getElementById('rrMainPlayBtn').onclick = function () {
      if (mainState_.playing) {
        stopMainPlayback_();
        return;
      }
      const tl = mainState_.timeline;
      if (!tl || tl.frames.length < 2) return;
      mainState_.playing = true;
      this.textContent = '⏸ 停止';
      this.classList.add('is-playing');
      scheduleMainTick_();
    };
    document.getElementById('rrMainSlider').oninput = function () {
      stopMainPlayback_();
      applyMainRadarFrame_(Number(this.value));
    };
    document.getElementById('rrMainOpacityBtn').onclick = function () {
      mainState_.opacityIdx = (mainState_.opacityIdx + 1) % OPACITY_LEVELS.length;
      this.textContent = OPACITY_LEVELS[mainState_.opacityIdx].label;
      applyMainRadarFrame_(mainState_.frameIdx);
    };

    return bar;
  }

  function applyMainRadarFrame_(idx) {
    const mainMap = resolveMainGoogleMap_();
    const tl = mainState_.timeline;
    if (!mainMap || !tl || !tl.frames.length) return;
    const clamped = Math.max(0, Math.min(tl.frames.length - 1, idx));
    mainState_.frameIdx = clamped;
    const frame = tl.frames[clamped];
    const opacity = OPACITY_LEVELS[mainState_.opacityIdx].value;

    swapRadarOverlayOnMap_(mainMap, frame, opacity, 'main');

    const badge = document.getElementById('rrMainTimeBadge');
    if (badge) {
      badge.textContent = frame.timeLabel + ' (' + frame.badgeLabel + ')';
      badge.classList.toggle('is-forecast', !!frame.isForecast);
    }
    const slider = document.getElementById('rrMainSlider');
    if (slider) {
      slider.max = String(tl.frames.length - 1);
      slider.value = String(clamped);
    }
  }

  function scheduleMainTick_() {
    if (!mainState_.playing || !mainState_.active) return;
    const tl = mainState_.timeline;
    if (!tl || !tl.frames.length) {
      stopMainPlayback_();
      return;
    }
    const atEnd = mainState_.frameIdx >= tl.frames.length - 1;
    mainState_.playTimer = setTimeout(function () {
      if (!mainState_.playing || !mainState_.active) return;
      const next = atEnd ? 0 : mainState_.frameIdx + 1;
      applyMainRadarFrame_(next);
      scheduleMainTick_();
    }, atEnd ? 1500 : 850);
  }

  function syncRainRadarButtonDom_() {
    const btn = document.getElementById('btnRainRadar');
    if (btn) btn.classList.toggle('is-radar-active', !!mainState_.active);
  }

  function showRadarToast_(msg, kind) {
    if (typeof global.showMapSyncToast === 'function') {
      global.showMapSyncToast(msg, kind || 'info');
    } else if (typeof global.customAlert === 'function') {
      global.customAlert(msg);
    }
  }

  function toggleMainMapRainRadar(forceState) {
    ensureRainRadarStyle_();
    const mainMap = resolveMainGoogleMap_();
    if (!mainMap) {
      if (forceState !== false) {
        showRadarToast_('地図の読み込み完了後に再度お試しください', 'error');
      }
      return false;
    }

    const nextActive = typeof forceState === 'boolean' ? forceState : !mainState_.active;
    if (!nextActive) {
      mainState_.active = false;
      stopMainPlayback_();
      clearRadarOverlayOnMap_(mainMap, 'main');
      const bar = document.getElementById('mainMapRainRadarBar');
      if (bar) bar.style.display = 'none';
      if (mainState_.isWideView && mainState_.savedZoom != null) {
        try { mainMap.setZoom(mainState_.savedZoom); } catch (e) {}
      }
      mainState_.isWideView = false;
      mainState_.savedZoom = null;
      const wideBtn = document.getElementById('rrMainWideBtn');
      if (wideBtn) {
        wideBtn.textContent = '🔭 広域';
        wideBtn.classList.remove('is-active');
      }
      syncRainRadarButtonDom_();
      return false;
    }

    mainState_.active = true;
    syncRainRadarButtonDom_();
    const bar = ensureMainFloatBar_();
    bar.style.display = 'block';
    const badge = document.getElementById('rrMainTimeBadge');
    if (badge) badge.textContent = '取得中...';

    if (mainState_.loading) return true;
    mainState_.loading = true;

    fetchJmaNowcastTimeline_(false)
      .then(function (tl) {
        mainState_.loading = false;
        if (!mainState_.active) return;
        mainState_.timeline = tl;
        applyMainRadarFrame_(tl.latestObsIndex);
      })
      .catch(function (err) {
        mainState_.loading = false;
        console.warn('Main map radar error:', err);
        if (!mainState_.active) return;
        if (badge) badge.textContent = '取得失敗';
        showRadarToast_('雨雲データの取得に失敗しました', 'error');
      });

    return true;
  }

  function activateMainMapRainRadarFromWeather() {
    if (typeof global.closeWeatherModal === 'function') {
      global.closeWeatherModal(true);
    } else {
      const modal = document.getElementById('weatherModal');
      if (modal) modal.style.display = 'none';
    }
    stopWeatherMiniRadar_();
    toggleMainMapRainRadar(true);
  }

  global.openAppRainRadarModal = openAppRainRadarModal;
  global.closeAppRainRadarModal = closeAppRainRadarModal;
  global.openRadarModal = openAppRainRadarModal;
  global.closeRadarModal = closeAppRainRadarModal;
  global.toggleMainMapRainRadar = toggleMainMapRainRadar;
  global.activateMainMapRainRadarFromWeather = activateMainMapRainRadarFromWeather;
  global.mountWeatherMiniRadar_ = mountWeatherMiniRadar_;
  global.stopWeatherMiniRadar_ = stopWeatherMiniRadar_;
  global._rainRadarInternals = {
    parseJmaUtcTimestamp_: parseJmaUtcTimestamp_,
    formatJstTime_: formatJstTime_,
    buildTimelineFrames_: buildTimelineFrames_,
    resolveJmaTileSpec_: resolveJmaTileSpec_
  };
})(window);
