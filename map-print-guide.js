/**
 * 地図拡大表示・道案内印刷スタジオ（schedule / worker / admin 共通）
 * スマホが使えないスタッフ・業者向けのA4道案内マップ作成＆印刷機能
 */
(function (global) {
  'use strict';

  var PREFS_KEY = 'passionMapPrintGuidePrefs';
  var DEFAULT_CENTER = { lat: 33.91, lng: 134.66 };

  var sourceMapRef = null;
  var fabRootEl = null;
  var overlayEl = null;
  var printMap = null;
  var overviewMap = null;
  var overviewRect = null;
  var directionsService = null;
  var geocoder = null;
  var geocodeCache = {};

  var inited = false;
  var studioBuilt = false;
  var isOpen = false;
  var interactiveMode = null; // null | 'pick-target' | 'pick-origin' | 'draw-route' | 'place-stamp'
  var pendingStampKind = 'turn';
  var mapListenersBound = false;

  // オーバーレイ管理
  var fieldPolygons = [];
  var fieldLabels = [];
  var extraMarkers = [];
  var routePolylines = [];
  var overviewOverlays = [];
  var drawWaypoints = [];
  var drawVertexMarkers = [];
  var autoRoutePath = [];
  var autoRouteSummary = null; // { distanceText, durationText, steps }
  var stampItems = []; // { id, kind, lat, lng, note, number, marker, labelOv }
  var stampSeq = 1;

  var catalogItems = []; // loadedPolygons から抽出したアイテム一覧

  var state = {
    orientation: 'landscape', // 'landscape' | 'portrait'
    mapType: 'roadmap',       // 'roadmap' | 'hybrid' | 'satellite' | 'terrain'
    monochrome: false,
    expanded: false,
    showOverview: true,
    overviewZoomOffset: 4,
    showQr: true,
    showLargeLabels: true,
    showAllFields: true,
    showCadPins: true,
    showGooglePoi: true,
    targetId: '',
    targetCustom: null,       // { lat, lng, name, address, meta }
    targetAddress: '',
    origin: null,             // { id, name, lat, lng }
    title: '道案内マップ',
    dateStr: '',
    recipient: '',
    memo: '',
    contactName: '',
    contactPhone: ''
  };

  var STAMP_META = {
    turn: { emoji: '➡️', label: '曲がり角', color: '#ea580c', prefix: '角' },
    parking: { emoji: '🅿️', label: '駐車場所', color: '#1d4ed8', prefix: '駐' },
    entry: { emoji: '🚜', label: '侵入口', color: '#15803d', prefix: '入' },
    caution: { emoji: '⚠️', label: '注意・狭い道', color: '#ca8a04', prefix: '注' },
    landmark: { emoji: '🏪', label: '目印', color: '#7e22ce', prefix: '印' }
  };

  /* =========================================================
   * ユーティリティ & 設定永続化
   * ========================================================= */
  function escapeHtml_(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function todayYmd_() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function loadPrefs_() {
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      var p = JSON.parse(raw);
      if (!p || typeof p !== 'object') return;
      if (p.orientation === 'portrait' || p.orientation === 'landscape') state.orientation = p.orientation;
      if (p.mapType === 'roadmap' || p.mapType === 'hybrid' || p.mapType === 'satellite' || p.mapType === 'terrain') {
        state.mapType = p.mapType;
      }
      if (typeof p.monochrome === 'boolean') state.monochrome = p.monochrome;
      if (typeof p.showOverview === 'boolean') state.showOverview = p.showOverview;
      if (p.overviewZoomOffset === 3 || p.overviewZoomOffset === 4 || p.overviewZoomOffset === 5) {
        state.overviewZoomOffset = p.overviewZoomOffset;
      }
      if (typeof p.showQr === 'boolean') state.showQr = p.showQr;
      if (typeof p.showLargeLabels === 'boolean') state.showLargeLabels = p.showLargeLabels;
      if (typeof p.showAllFields === 'boolean') state.showAllFields = p.showAllFields;
      if (typeof p.showCadPins === 'boolean') state.showCadPins = p.showCadPins;
      if (typeof p.showGooglePoi === 'boolean') state.showGooglePoi = p.showGooglePoi;
      if (typeof p.contactName === 'string') state.contactName = p.contactName;
      if (typeof p.contactPhone === 'string') state.contactPhone = p.contactPhone;
    } catch (e) { /* ignore */ }
  }

  function savePrefs_() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        orientation: state.orientation,
        mapType: state.mapType,
        monochrome: state.monochrome,
        showOverview: state.showOverview,
        overviewZoomOffset: state.overviewZoomOffset,
        showQr: state.showQr,
        showLargeLabels: state.showLargeLabels,
        showAllFields: state.showAllFields,
        showCadPins: state.showCadPins,
        showGooglePoi: state.showGooglePoi,
        contactName: state.contactName,
        contactPhone: state.contactPhone
      }));
    } catch (e) { /* ignore */ }
  }

  function showToast_(msg) {
    if (typeof global.customAlert === 'function') {
      global.customAlert(msg);
    } else {
      alert(msg);
    }
  }

  /* =========================================================
   * 純JS ベクター SVG QR コード生成器 (Version 1-10, Byte, ECC-L)
   * ========================================================= */
  var QR_VER_SPEC = [
    null,
    { size: 21, total: 26, data: 19, ec: 7, align: [] },
    { size: 25, total: 44, data: 34, ec: 10, align: [6, 18] },
    { size: 29, total: 70, data: 55, ec: 15, align: [6, 22] },
    { size: 33, total: 100, data: 80, ec: 20, align: [6, 26] },
    { size: 37, total: 134, data: 108, ec: 26, align: [6, 30] },
    { size: 41, total: 172, data: 136, ec: 18, blocks: 2, align: [6, 34] },
    { size: 45, total: 196, data: 156, ec: 20, blocks: 2, align: [6, 22, 38] },
    { size: 49, total: 242, data: 194, ec: 24, blocks: 2, align: [6, 24, 42] },
    { size: 53, total: 292, data: 232, ec: 30, blocks: 2, align: [6, 26, 46] },
    { size: 57, total: 346, data: 274, ec: 18, blocks: 4, blockData: [68, 68, 69, 69], align: [6, 28, 50] }
  ];

  var GF_EXP = new Array(512);
  var GF_LOG = new Array(256);
  (function initGf_() {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) {
      GF_EXP[j] = GF_EXP[j - 255];
    }
  })();

  function gfMul_(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly_(degree) {
    var poly = [1];
    for (var i = 0; i < degree; i++) {
      var next = new Array(poly.length + 1).fill(0);
      var factor = GF_EXP[i];
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul_(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEc_(dataBytes, ecLen) {
    var gen = rsGeneratorPoly_(ecLen);
    var res = new Array(dataBytes.length + ecLen).fill(0);
    for (var i = 0; i < dataBytes.length; i++) res[i] = dataBytes[i];
    for (var j = 0; j < dataBytes.length; j++) {
      var coef = res[j];
      if (coef !== 0) {
        for (var k = 1; k < gen.length; k++) {
          res[j + k] ^= gfMul_(gen[k], coef);
        }
      }
    }
    return res.slice(dataBytes.length);
  }

  function encodeUtf8Bytes_(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(String(str || '')));
    }
    var utf8 = unescape(encodeURIComponent(String(str || '')));
    var out = [];
    for (var i = 0; i < utf8.length; i++) out.push(utf8.charCodeAt(i));
    return out;
  }

  function bchFormatInfo_(mask) {
    // ECC L = 01
    var data = (1 << 3) | (mask & 7);
    var d = data << 10;
    var poly = 0x537;
    for (var i = 4; i >= 0; i--) {
      if (d & (1 << (i + 10))) d ^= (poly << i);
    }
    return ((data << 10) | d) ^ 0x5412;
  }

  function bchVersionInfo_(ver) {
    var d = ver << 12;
    var poly = 0x1f25;
    for (var i = 5; i >= 0; i--) {
      if (d & (1 << (i + 12))) d ^= (poly << i);
    }
    return (ver << 12) | d;
  }

  function buildQrMatrix_(text) {
    var bytes = encodeUtf8Bytes_(text);
    var ver = 0;
    for (var v = 1; v < QR_VER_SPEC.length; v++) {
      var countBits = v <= 9 ? 8 : 16;
      var bitCap = QR_VER_SPEC[v].data * 8;
      if (4 + countBits + bytes.length * 8 <= bitCap) {
        ver = v;
        break;
      }
    }
    if (!ver) return null;

    var spec = QR_VER_SPEC[ver];
    var bits = [];
    function pushBits_(val, len) {
      for (var b = len - 1; b >= 0; b--) bits.push((val >> b) & 1);
    }

    pushBits_(4, 4); // Byte mode
    pushBits_(bytes.length, ver <= 9 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) pushBits_(bytes[i], 8);

    var maxBits = spec.data * 8;
    var term = Math.min(4, maxBits - bits.length);
    for (var t = 0; t < term; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    var dataCodewords = [];
    for (var p = 0; p < bits.length; p += 8) {
      var cw = 0;
      for (var b = 0; b < 8; b++) cw = (cw << 1) | bits[p + b];
      dataCodewords.push(cw);
    }
    var padIdx = 0;
    while (dataCodewords.length < spec.data) {
      dataCodewords.push(padIdx % 2 === 0 ? 0xec : 0x11);
      padIdx++;
    }

    // ブロック分割 & RS 符号化 & インターリーブ
    var blocksCount = spec.blocks || 1;
    var dataBlocks = [];
    var ecBlocks = [];
    var offset = 0;
    for (var blk = 0; blk < blocksCount; blk++) {
      var bLen = spec.blockData ? spec.blockData[blk] : Math.floor(spec.data / blocksCount);
      var slice = dataCodewords.slice(offset, offset + bLen);
      offset += bLen;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEc_(slice, spec.ec));
    }

    var finalBytes = [];
    var maxDataLen = Math.max.apply(null, dataBlocks.map(function (b) { return b.length; }));
    for (var c = 0; c < maxDataLen; c++) {
      for (var b1 = 0; b1 < blocksCount; b1++) {
        if (c < dataBlocks[b1].length) finalBytes.push(dataBlocks[b1][c]);
      }
    }
    for (var e = 0; e < spec.ec; e++) {
      for (var b2 = 0; b2 < blocksCount; b2++) {
        finalBytes.push(ecBlocks[b2][e]);
      }
    }

    var n = spec.size;
    function createEmptyGrid_() {
      var m = new Array(n);
      var rsv = new Array(n);
      for (var r = 0; r < n; r++) {
        m[r] = new Array(n).fill(0);
        rsv[r] = new Array(n).fill(false);
      }
      return { m: m, rsv: rsv };
    }

    function setFunc_(g, r, col, val) {
      if (r < 0 || r >= n || col < 0 || col >= n) return;
      g.m[r][col] = val ? 1 : 0;
      g.rsv[r][col] = true;
    }

    function placeFinder_(g, topR, leftC) {
      for (var dr = -1; dr <= 7; dr++) {
        for (var dc = -1; dc <= 7; dc++) {
          var r = topR + dr;
          var col = leftC + dc;
          if (r < 0 || r >= n || col < 0 || col >= n) continue;
          var inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          var dark = inBox && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setFunc_(g, r, col, dark);
        }
      }
    }

    function placeAlignment_(g, centerR, centerC) {
      for (var dr = -2; dr <= 2; dr++) {
        for (var dc = -2; dc <= 2; dc++) {
          var dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc_(g, centerR + dr, centerC + dc, dark);
        }
      }
    }

    function populateBase_(g) {
      placeFinder_(g, 0, 0);
      placeFinder_(g, 0, n - 7);
      placeFinder_(g, n - 7, 0);

      for (var i = 8; i < n - 8; i++) {
        setFunc_(g, 6, i, i % 2 === 0);
        setFunc_(g, i, 6, i % 2 === 0);
      }

      if (spec.align && spec.align.length >= 2) {
        for (var a1 = 0; a1 < spec.align.length; a1++) {
          for (var a2 = 0; a2 < spec.align.length; a2++) {
            var ar = spec.align[a1];
            var ac = spec.align[a2];
            if ((ar <= 8 && ac <= 8) || (ar <= 8 && ac >= n - 9) || (ar >= n - 9 && ac <= 8)) continue;
            placeAlignment_(g, ar, ac);
          }
        }
      }

      // Dark module
      setFunc_(g, 4 * ver + 9, 8, true);

      // Reserve format info
      for (var fi = 0; fi < 9; fi++) {
        if (fi !== 6) {
          setFunc_(g, 8, fi, false);
          setFunc_(g, fi, 8, false);
        }
      }
      for (var fj = 0; fj < 8; fj++) {
        setFunc_(g, 8, n - 1 - fj, false);
        if (fj < 7) setFunc_(g, n - 1 - fj, 8, false);
      }

      // Version info (ver >= 7)
      if (ver >= 7) {
        var vi = bchVersionInfo_(ver);
        for (var vk = 0; vk < 18; vk++) {
          var bit = ((vi >> vk) & 1) === 1;
          var vr = Math.floor(vk / 3);
          var vc = (n - 11) + (vk % 3);
          setFunc_(g, vr, vc, bit);
          setFunc_(g, vc, vr, bit);
        }
      }
    }

    function placeData_(g, maskIdx) {
      var allBits = [];
      for (var i = 0; i < finalBytes.length; i++) {
        for (var b = 7; b >= 0; b--) allBits.push((finalBytes[i] >> b) & 1);
      }
      var bitIdx = 0;
      var up = true;
      for (var col = n - 1; col >= 1; col -= 2) {
        if (col === 6) col--;
        for (var step = 0; step < n; step++) {
          var r = up ? (n - 1 - step) : step;
          for (var dc = 0; dc < 2; dc++) {
            var cc = col - dc;
            if (g.rsv[r][cc]) continue;
            var rawBit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
            var maskBit = false;
            switch (maskIdx) {
              case 0: maskBit = (r + cc) % 2 === 0; break;
              case 1: maskBit = r % 2 === 0; break;
              case 2: maskBit = cc % 3 === 0; break;
              case 3: maskBit = (r + cc) % 3 === 0; break;
              case 4: maskBit = (Math.floor(r / 2) + Math.floor(cc / 3)) % 2 === 0; break;
              case 5: maskBit = ((r * cc) % 2 + (r * cc) % 3) === 0; break;
              case 6: maskBit = (((r * cc) % 2 + (r * cc) % 3) % 2) === 0; break;
              case 7: maskBit = (((r + cc) % 2 + (r * cc) % 3) % 2) === 0; break;
            }
            g.m[r][cc] = rawBit ^ (maskBit ? 1 : 0);
          }
        }
        up = !up;
      }

      // Write format info
      var fmt = bchFormatInfo_(maskIdx);
      for (var i1 = 0; i1 < 6; i1++) g.m[8][i1] = (fmt >> i1) & 1;
      g.m[8][7] = (fmt >> 6) & 1;
      g.m[8][8] = (fmt >> 7) & 1;
      g.m[7][8] = (fmt >> 8) & 1;
      for (var i2 = 9; i2 < 15; i2++) g.m[14 - i2][8] = (fmt >> i2) & 1;

      for (var j1 = 0; j1 < 8; j1++) g.m[8][n - 1 - j1] = (fmt >> j1) & 1;
      for (var j2 = 8; j2 < 15; j2++) g.m[n - 15 + j2][8] = (fmt >> j2) & 1;
      g.m[n - 8][8] = 1;
    }

    function penaltyScore_(m) {
      var score = 0;
      for (var r = 0; r < n; r++) {
        var runColor = m[r][0], runLen = 1;
        for (var c = 1; c < n; c++) {
          if (m[r][c] === runColor) {
            runLen++;
            if (runLen === 5) score += 3;
            else if (runLen > 5) score += 1;
          } else {
            runColor = m[r][c];
            runLen = 1;
          }
        }
      }
      for (var c2 = 0; c2 < n; c2++) {
        var runColor2 = m[0][c2], runLen2 = 1;
        for (var r2 = 1; r2 < n; r2++) {
          if (m[r2][c2] === runColor2) {
            runLen2++;
            if (runLen2 === 5) score += 3;
            else if (runLen2 > 5) score += 1;
          } else {
            runColor2 = m[r2][c2];
            runLen2 = 1;
          }
        }
      }
      for (var r3 = 0; r3 < n - 1; r3++) {
        for (var c3 = 0; c3 < n - 1; c3++) {
          var v3 = m[r3][c3];
          if (v3 === m[r3][c3 + 1] && v3 === m[r3 + 1][c3] && v3 === m[r3 + 1][c3 + 1]) score += 3;
        }
      }
      var darkCount = 0;
      for (var r4 = 0; r4 < n; r4++) {
        for (var c4 = 0; c4 < n; c4++) if (m[r4][c4]) darkCount++;
      }
      var pct = Math.abs((darkCount * 100) / (n * n) - 50);
      score += Math.floor(pct / 5) * 10;
      return score;
    }

    var bestMatrix = null;
    var bestScore = Infinity;
    for (var mIdx = 0; mIdx < 8; mIdx++) {
      var g = createEmptyGrid_();
      populateBase_(g);
      placeData_(g, mIdx);
      var sc = penaltyScore_(g.m);
      if (sc < bestScore) {
        bestScore = sc;
        bestMatrix = g.m;
      }
    }
    return bestMatrix;
  }

  function generateQrSvg_(text) {
    var matrix = buildQrMatrix_(text);
    if (!matrix) return '';
    var n = matrix.length;
    var quiet = 2;
    var total = n + quiet * 2;
    var pathParts = [];
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (matrix[r][c]) {
          pathParts.push('M' + (c + quiet) + ',' + (r + quiet) + 'h1v1h-1z');
        }
      }
    }
    return '<svg class="mp-footer-qr-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total + '" shape-rendering="crispEdges">'
      + '<rect width="' + total + '" height="' + total + '" fill="#ffffff"/>'
      + '<path d="' + pathParts.join('') + '" fill="#000000"/>'
      + '</svg>';
  }

  /* =========================================================
   * 圃場・看板・拠点データ抽出
   * ========================================================= */
  function classifyLoadedItem_(p) {
    if (!p) return null;
    if (p.isMarker) {
      if (typeof global.isLocationPinSign_ === 'function' && global.isLocationPinSign_(p.signFunction)) return 'base';
      if (typeof global.isAdminLocationPin_ === 'function' && global.isAdminLocationPin_(p)) return 'base';
      if (String(p.signFunction || '').trim() === '拠点') return 'base';
      if (typeof global.isPlacePinSign_ === 'function' && global.isPlacePinSign_(p.signFunction)) return 'place';
      if (String(p.signFunction || '').trim() === '地点') return 'place';
      return 'sign';
    }
    return 'field';
  }

  function extractLatLngPoint_(pt) {
    if (!pt) return null;
    if (typeof pt.lat === 'function' && typeof pt.lng === 'function') {
      var la = Number(pt.lat());
      var ln = Number(pt.lng());
      return isFinite(la) && isFinite(ln) ? { lat: la, lng: ln } : null;
    }
    if (Array.isArray(pt) && pt.length >= 2) {
      var a = Number(pt[0]), b = Number(pt[1]);
      return isFinite(a) && isFinite(b) ? { lat: a, lng: b } : null;
    }
    var lat = Number(pt.lat != null ? pt.lat : pt.latitude);
    var lng = Number(pt.lng != null ? pt.lng : pt.longitude);
    return isFinite(lat) && isFinite(lng) ? { lat: lat, lng: lng } : null;
  }

  function extractPath_(p) {
    var raw = null;
    if (Array.isArray(p.coords) && p.coords.length) {
      raw = p.coords;
    } else if (p.polygon && typeof p.polygon.getPath === 'function') {
      try {
        var pathObj = p.polygon.getPath();
        if (pathObj && typeof pathObj.getArray === 'function') raw = pathObj.getArray();
      } catch (e) { /* ignore */ }
    }
    if (!Array.isArray(raw)) return [];
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var pt = extractLatLngPoint_(raw[i]);
      if (pt) out.push(pt);
    }
    return out;
  }

  function computeCenter_(p, path) {
    if (p.marker && typeof p.marker.getPosition === 'function') {
      var mp = extractLatLngPoint_(p.marker.getPosition());
      if (mp) return mp;
    }
    if (path && path.length) {
      var sumLat = 0, sumLng = 0;
      for (var i = 0; i < path.length; i++) {
        sumLat += path[i].lat;
        sumLng += path[i].lng;
      }
      return { lat: sumLat / path.length, lng: sumLng / path.length };
    }
    if (p.lat != null && p.lng != null) {
      var direct = extractLatLngPoint_({ lat: p.lat, lng: p.lng });
      if (direct) return direct;
    }
    return null;
  }

  function parseCadData_(raw) {
    if (!raw) return null;
    try {
      var obj = (typeof raw === 'string') ? JSON.parse(raw) : raw;
      return (obj && typeof obj === 'object') ? obj : null;
    } catch (e) {
      return null;
    }
  }

  function extractCadPinsFromItem_(p) {
    if (!p || !p.uneSimData) return [];
    var parsed = parseCadData_(p.uneSimData);
    if (!parsed || !Array.isArray(parsed.pins)) return [];
    var out = [];
    parsed.pins.forEach(function (pin) {
      if (!pin) return;
      var t = String(pin.type || '');
      if (t !== 'machine_entry' && t !== 'parking_truck') return;
      var lat = Number(pin.lat);
      var lng = Number(pin.lng);
      if (!isFinite(lat) || !isFinite(lng)) return;
      out.push({
        type: t,
        emoji: t === 'parking_truck' ? '🅿️' : '🚜',
        label: t === 'parking_truck' ? '駐車場' : '侵入口',
        lat: lat,
        lng: lng,
        fieldId: String(p.id || ''),
        fieldName: String(p.name || '')
      });
    });
    return out;
  }

  function refreshCatalog_() {
    var polys = global.loadedPolygons || {};
    var items = [];
    for (var id in polys) {
      if (!Object.prototype.hasOwnProperty.call(polys, id)) continue;
      if (id === '__global__') continue;
      var p = polys[id];
      if (!p) continue;
      var cat = classifyLoadedItem_(p);
      if (!cat) continue;
      var path = cat === 'field' ? extractPath_(p) : [];
      var center = computeCenter_(p, path);
      if (!center) continue;
      items.push({
        id: String(p.id != null ? p.id : id),
        raw: p,
        name: String(p.name || (cat === 'field' ? '圃場' : '地点')),
        category: cat,
        center: center,
        path: path,
        color: String(p.color || (cat === 'field' ? '#2e7d32' : '#f59e0b')),
        area: p.area != null && p.area !== '' ? p.area : '',
        location: String(p.location || ''),
        condition: String(p.condition || ''),
        signFunction: String(p.signFunction || ''),
        googleMapsUrl: String(p.googleMapsUrl || ''),
        cadPins: extractCadPinsFromItem_(p)
      });
    }
    var order = { base: 0, field: 1, place: 2, sign: 3 };
    items.sort(function (a, b) {
      var oa = order[a.category] != null ? order[a.category] : 9;
      var ob = order[b.category] != null ? order[b.category] : 9;
      if (oa !== ob) return oa - ob;
      return a.name.localeCompare(b.name, 'ja');
    });
    catalogItems = items;
    return items;
  }

  function findCatalogItem_(id) {
    if (!id) return null;
    var sid = String(id);
    for (var i = 0; i < catalogItems.length; i++) {
      if (catalogItems[i].id === sid) return catalogItems[i];
    }
    return null;
  }

  /* =========================================================
   * 常設 FAB 配置（#mapLayerFilterRoot・.control-panel 非干渉）
   * ========================================================= */
  function syncFabPosition_() {
    if (!fabRootEl) return;
    var filterBtn = document.getElementById('btnMapLayerFilter');
    var filterRoot = document.getElementById('mapLayerFilterRoot');
    var hasFilter = !!(filterBtn && filterRoot && filterRoot.offsetParent !== null && filterBtn.getBoundingClientRect().width > 0);

    var topPx = '';
    if (hasFilter) {
      var fRect = filterRoot.getBoundingClientRect();
      if (fRect && fRect.top > 0) topPx = Math.round(fRect.top) + 'px';
      fabRootEl.style.right = '64px';
    } else {
      fabRootEl.style.right = '12px';
    }

    if (!topPx) {
      var cp = document.querySelector('.control-panel');
      if (cp && cp.getBoundingClientRect) {
        var cpRect = cp.getBoundingClientRect();
        if (cpRect && cpRect.height > 0 && cpRect.top >= 0 && cpRect.top < (global.innerHeight || 800) * 0.45 && cpRect.bottom > 0) {
          topPx = (Math.ceil(cpRect.bottom) + 8) + 'px';
        }
      }
    }
    fabRootEl.style.top = topPx;
  }

  function buildFab_() {
    if (fabRootEl && fabRootEl.parentNode) return;
    fabRootEl = document.createElement('div');
    fabRootEl.id = 'mapPrintGuideFabRoot';
    fabRootEl.className = 'mp-fab-root';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btnMapPrintGuide';
    btn.className = 'mp-fab-btn';
    btn.title = '地図拡大表示・道案内印刷';
    btn.setAttribute('aria-label', '地図拡大表示・道案内印刷');
    btn.innerHTML = (typeof global.pmIconHtml === 'function')
      ? global.pmIconHtml('printer', 'fab')
      : '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
        '<path fill="currentColor" d="M19 8H5c-1.66 0-3 1.34-3 3v6h4v4h12v-4h4v-6c0-1.66-1.34-3-3-3zm-3 11H8v-5h8v5zm3-7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-1-9H6v4h12V3z"/>' +
        '</svg>';
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      openMapPrintGuide_();
    });

    fabRootEl.appendChild(btn);
    document.body.appendChild(fabRootEl);
    syncFabPosition_();
    setTimeout(syncFabPosition_, 250);
    setTimeout(syncFabPosition_, 1200);
    global.addEventListener('resize', syncFabPosition_);
    if (typeof ResizeObserver === 'function') {
      try {
        var scheduleSync = function () {
          if (typeof global.requestAnimationFrame === 'function') {
            global.requestAnimationFrame(syncFabPosition_);
          } else {
            syncFabPosition_();
          }
        };
        var ro = new ResizeObserver(scheduleSync);
        var cp = document.querySelector('.control-panel');
        if (cp) ro.observe(cp);
        var fl = document.getElementById('mapLayerFilterRoot');
        if (fl) ro.observe(fl);
        var hud = document.getElementById('scheduleMapWeatherHud');
        if (hud) ro.observe(hud);
      } catch (e) { /* ignore */ }
    }
  }

  /* =========================================================
   * 地図上カスタムラベル OverlayView
   * ========================================================= */
  var LabelOverlayClass_ = null;
  function getLabelOverlayClass_() {
    if (LabelOverlayClass_) return LabelOverlayClass_;
    LabelOverlayClass_ = class MapPrintLabelOverlay extends google.maps.OverlayView {
      constructor(position, text, clsName) {
        super();
        this.position = position;
        this.text = text;
        this.clsName = clsName || '';
        this.div = null;
      }
      onAdd() {
        var div = document.createElement('div');
        div.className = 'mp-large-label ' + this.clsName;
        div.textContent = this.text;
        this.div = div;
        var panes = this.getPanes();
        var pane = panes && (panes.overlayMouseTarget || panes.overlayLayer);
        if (pane) pane.appendChild(div);
      }
      draw() {
        if (!this.div) return;
        var proj = this.getProjection();
        if (!proj || !this.position) return;
        var pt = proj.fromLatLngToDivPixel(this.position);
        if (!pt) return;
        this.div.style.left = pt.x + 'px';
        this.div.style.top = pt.y + 'px';
      }
      onRemove() {
        if (this.div && this.div.parentNode) this.div.parentNode.removeChild(this.div);
        this.div = null;
      }
      setText(nextText) {
        this.text = nextText;
        if (this.div) this.div.textContent = nextText;
      }
      setPosition(pos) {
        this.position = pos;
        this.draw();
      }
    };
    return LabelOverlayClass_;
  }

  /* =========================================================
   * 印刷スタジオ DOM 構築
   * ========================================================= */
  function buildStudio_() {
    if (studioBuilt && overlayEl && overlayEl.parentNode) return;
    studioBuilt = true;

    overlayEl = document.createElement('div');
    overlayEl.id = 'mapPrintStudioOverlay';
    overlayEl.className = 'mp-studio-overlay';
    overlayEl.setAttribute('role', 'dialog');
    overlayEl.setAttribute('aria-label', '地図拡大・道案内印刷スタジオ');

    overlayEl.innerHTML =
      '<div class="mp-topbar mp-no-print">' +
        '<div class="mp-topbar-left">' +
          '<button type="button" id="mpBtnClose" class="mp-btn mp-btn-close">← 閉じる</button>' +
          '<button type="button" id="mpBtnDrawerToggle" class="mp-btn" title="設定パネルの開閉">⚙️ 設定・メモ</button>' +
          '<span class="mp-topbar-title">🗺️ 地図拡大・道案内印刷</span>' +
        '</div>' +
        '<div class="mp-topbar-center">' +
          '<div class="mp-seg" role="group" aria-label="用紙向き">' +
            '<button type="button" data-mp-orient="landscape">A4横</button>' +
            '<button type="button" data-mp-orient="portrait">A4縦</button>' +
          '</div>' +
          '<div class="mp-maptype-group" role="group" aria-label="地図の種類">' +
            '<button type="button" class="mp-btn" data-mp-maptype="roadmap">🗺️ 道路地図</button>' +
            '<button type="button" class="mp-btn" data-mp-maptype="hybrid">🛰️ 航空+道路</button>' +
            '<button type="button" class="mp-btn" data-mp-maptype="satellite">📷 航空写真</button>' +
            '<button type="button" class="mp-btn" data-mp-maptype="terrain">⛰️ 地形</button>' +
          '</div>' +
          '<button type="button" id="mpBtnMono" class="mp-btn" title="白黒コピー機での見え方を確認・印刷">🖨️ 白黒確認</button>' +
          '<button type="button" id="mpBtnExpand" class="mp-btn" title="設定パネルを隠して地図を全画面拡大">⛶ 全画面拡大</button>' +
        '</div>' +
        '<div class="mp-topbar-right">' +
          '<button type="button" id="mpBtnPrint" class="mp-btn mp-btn-print">🖨️ <span class="mp-print-label-full">印刷する / PDF保存</span><span class="mp-print-label-short">印刷 / PDF</span></button>' +
        '</div>' +
      '</div>' +

      '<div class="mp-workspace">' +
        '<div class="mp-drawer-backdrop mp-no-print" id="mpDrawerBackdrop" aria-hidden="true"></div>' +
        '<aside class="mp-sidebar mp-no-print" id="mpSidebar">' +
          '<div class="mp-sidebar-mobile-head">' +
            '<span>⚙️ 印刷・道案内設定</span>' +
            '<button type="button" id="mpBtnDrawerClose" class="mp-tool-btn">✕ 閉じる</button>' +
          '</div>' +

          // 1. 目的地
          '<div class="mp-card">' +
            '<div class="mp-card-title"><span>🎯 目的地</span><button type="button" id="mpBtnZoomTarget" class="mp-tool-btn">🔍 目的地へ</button></div>' +
            '<input type="search" id="mpTargetFilter" class="mp-input" placeholder="圃場・看板・拠点名で絞込...">' +
            '<select id="mpTargetSelect" class="mp-select" style="margin-top:6px;"></select>' +
            '<div class="mp-row" style="margin-top:6px;">' +
              '<button type="button" id="mpBtnPickTarget" class="mp-tool-btn" style="flex:1;">👆 地図タップで指定</button>' +
              '<button type="button" id="mpBtnClearTarget" class="mp-tool-btn">解除</button>' +
            '</div>' +
            '<div id="mpTargetAddressNote" class="mp-status-note">目的地を選ぶと住所を自動取得します</div>' +
          '</div>' +

          // 2. 出発地 & ルート案内
          '<div class="mp-card">' +
            '<div class="mp-card-title"><span>🚩 出発地・道案内ルート</span></div>' +
            '<div style="font-size:11px; color:#475569; font-weight:bold;">拠点からワンタップで出発地設定</div>' +
            '<div id="mpBaseChips" class="mp-chip-list"></div>' +
            '<div class="mp-row" style="margin-top:7px;">' +
              '<button type="button" id="mpBtnOriginGps" class="mp-tool-btn" style="flex:1;">📍 現在地</button>' +
              '<button type="button" id="mpBtnPickOrigin" class="mp-tool-btn" style="flex:1;">👆 地図で指定</button>' +
              '<button type="button" id="mpBtnClearOrigin" class="mp-tool-btn">解除</button>' +
            '</div>' +
            '<div class="mp-row" style="margin-top:8px;">' +
              '<button type="button" id="mpBtnAutoRoute" class="mp-tool-btn is-primary" style="flex:1;">🚗 車ルート検索</button>' +
              '<button type="button" id="mpBtnDrawRoute" class="mp-tool-btn is-amber" style="flex:1;">✏️ 手描きルート</button>' +
            '</div>' +
            '<div class="mp-row" style="margin-top:5px;">' +
              '<button type="button" id="mpBtnUndoRoute" class="mp-tool-btn" style="flex:1;">↩ 1点戻す</button>' +
              '<button type="button" id="mpBtnClearRoute" class="mp-tool-btn is-danger" style="flex:1;">🗑 ルート消去</button>' +
            '</div>' +
            '<div id="mpRouteNote" class="mp-status-note">出発地と目的地を選ぶと車ルートを検索できます。農道は「手描きルート」が便利です。</div>' +
            '<button type="button" id="mpBtnAppendSteps" class="mp-tool-btn is-green" style="width:100%; margin-top:6px; display:none;">📝 曲がり角案内を行き方メモに追記</button>' +
          '</div>' +

          // 3. 道案内スタンプ
          '<div class="mp-card">' +
            '<div class="mp-card-title"><span>📌 道案内スタンプ</span></div>' +
            '<div style="font-size:11px; color:#475569; margin-bottom:5px;">選んで地図をタップすると印を置けます（ドラッグ移動可）</div>' +
            '<div class="mp-row-wrap">' +
              '<button type="button" class="mp-tool-btn" data-mp-stamp="turn">➡️ 曲がり角</button>' +
              '<button type="button" class="mp-tool-btn" data-mp-stamp="parking">🅿️ 駐車場所</button>' +
              '<button type="button" class="mp-tool-btn" data-mp-stamp="entry">🚜 侵入口</button>' +
              '<button type="button" class="mp-tool-btn" data-mp-stamp="caution">⚠️ 注意</button>' +
              '<button type="button" class="mp-tool-btn" data-mp-stamp="landmark">🏪 目印</button>' +
            '</div>' +
            '<div id="mpStampList" class="mp-stamp-list"></div>' +
          '</div>' +

          // 4. 表示・印刷オプション
          '<div class="mp-card">' +
            '<div class="mp-card-title"><span>🧭 表示・印刷オプション</span></div>' +
            '<label class="mp-toggle-row"><span>2面印刷（広域ミニマップ）</span><input type="checkbox" id="mpChkOverview"></label>' +
            '<div id="mpOverviewZoomRow" class="mp-row" style="margin:3px 0 6px; justify-content:space-between;">' +
              '<span style="font-size:11px; color:#475569; font-weight:bold;">広域図の引き具合</span>' +
              '<div class="mp-row">' +
                '<button type="button" class="mp-chip" data-mp-ovzoom="3">近め</button>' +
                '<button type="button" class="mp-chip" data-mp-ovzoom="4">標準</button>' +
                '<button type="button" class="mp-chip" data-mp-ovzoom="5">広め</button>' +
              '</div>' +
            '</div>' +
            '<label class="mp-toggle-row"><span>大きい日本語ラベル表示</span><input type="checkbox" id="mpChkLargeLabels"></label>' +
            '<label class="mp-toggle-row"><span>周辺の圃場枠も表示</span><input type="checkbox" id="mpChkAllFields"></label>' +
            '<label class="mp-toggle-row"><span>CADの侵入口・駐車場ピン</span><input type="checkbox" id="mpChkCadPins"></label>' +
            '<label class="mp-toggle-row"><span>Googleマップの目印・店舗</span><input type="checkbox" id="mpChkPoi"></label>' +
            '<label class="mp-toggle-row"><span>スマホ用ナビQRコードを印刷</span><input type="checkbox" id="mpChkQr"></label>' +
          '</div>' +

          // 5. 紙に載せるメモ・連絡先
          '<div class="mp-card">' +
            '<div class="mp-card-title"><span>📝 紙に載せる案内メモ・連絡先</span></div>' +
            '<label class="mp-field-label" for="mpInpTitle">タイトル</label>' +
            '<input type="text" id="mpInpTitle" class="mp-input" placeholder="例: ○○圃場 道案内マップ">' +
            '<div class="mp-row">' +
              '<div style="flex:1;">' +
                '<label class="mp-field-label" for="mpInpDate">作成日</label>' +
                '<input type="date" id="mpInpDate" class="mp-input">' +
              '</div>' +
              '<div style="flex:1.2;">' +
                '<label class="mp-field-label" for="mpInpRecipient">宛先・作業内容</label>' +
                '<input type="text" id="mpInpRecipient" class="mp-input" placeholder="例: 配送業者様 / 収穫班">' +
              '</div>' +
            '</div>' +
            '<label class="mp-field-label" for="mpInpMemo">行き方メモ（文字を大きく印刷します）</label>' +
            '<textarea id="mpInpMemo" class="mp-textarea" placeholder="例: 県道○号のコンビニを右折し、200m先の用水路手前を左折。軽トラは北側スペースに駐車。"></textarea>' +
            '<div class="mp-chip-list">' +
              '<button type="button" class="mp-chip" data-mp-preset="農道に入ったら徐行してください。">＋徐行</button>' +
              '<button type="button" class="mp-chip" data-mp-preset="入口が狭いのでご注意ください。">＋入口注意</button>' +
              '<button type="button" class="mp-chip" data-mp-preset="到着したら電話でお知らせください。">＋到着時連絡</button>' +
              '<button type="button" class="mp-chip" data-mp-preset="車は路肩・駐車枠に寄せて停めてください。">＋駐車案内</button>' +
            '</div>' +
            '<div class="mp-row" style="margin-top:4px;">' +
              '<div style="flex:1;">' +
                '<label class="mp-field-label" for="mpInpContactName">迷った時の連絡先名</label>' +
                '<input type="text" id="mpInpContactName" class="mp-input" placeholder="例: 担当 〇〇">' +
              '</div>' +
              '<div style="flex:1.2;">' +
                '<label class="mp-field-label" for="mpInpContactPhone">電話番号</label>' +
                '<input type="tel" id="mpInpContactPhone" class="mp-input" placeholder="例: 090-1234-5678">' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</aside>' +

        '<main class="mp-stage">' +
          '<div class="mp-sheet" id="mpSheet" data-orientation="landscape">' +
            '<div class="mp-sheet-header">' +
              '<div class="mp-sheet-title-col">' +
                '<h2 class="mp-sheet-title" id="mpSheetTitle">道案内マップ</h2>' +
                '<div class="mp-sheet-sub" id="mpSheetSub"></div>' +
              '</div>' +
              '<div class="mp-sheet-target-box" id="mpSheetTargetBox" style="display:none;">' +
                '<div class="mp-sheet-target-name" id="mpSheetTargetName"></div>' +
                '<div class="mp-sheet-target-meta" id="mpSheetTargetMeta"></div>' +
              '</div>' +
            '</div>' +

            '<div class="mp-map-wrap">' +
              '<div id="mpMainMap" class="mp-map-canvas"></div>' +

              // コンパス（北上）
              '<div class="mp-compass" aria-label="北方位">' +
                '<svg width="32" height="32" viewBox="0 0 32 32">' +
                  '<polygon points="16,3 21,17 16,14 11,17" fill="#dc2626"/>' +
                  '<polygon points="16,29 21,17 16,14 11,17" fill="#64748b"/>' +
                  '<text x="16" y="13" text-anchor="middle" font-size="8" font-weight="900" fill="#ffffff" stroke="#0f172a" stroke-width="0.6">N</text>' +
                '</svg>' +
              '</div>' +

              // 実測スケールバー
              '<div class="mp-scalebar" id="mpScalebar">' +
                '<div class="mp-scalebar-label" id="mpScalebarLabel">100 m</div>' +
                '<div class="mp-scalebar-line" id="mpScalebarLine" style="width:60px;"></div>' +
              '</div>' +

              // 凡例
              '<div class="mp-map-legend" id="mpMapLegend">' +
                '<span class="mp-map-legend-item">🎯 目的地</span>' +
                '<span class="mp-map-legend-item" id="mpLegOrigin" style="display:none;">🚩 出発地</span>' +
                '<span class="mp-map-legend-item" id="mpLegRoute" style="display:none;"><span style="display:inline-block;width:16px;height:4px;background:#1d4ed8;border-radius:2px;"></span> 案内ルート</span>' +
                '<span class="mp-map-legend-item" id="mpLegCad" style="display:none;">🚜侵入口 / 🅿️駐車</span>' +
              '</div>' +

              // 2面印刷用の広域ミニマップ
              '<div class="mp-overview-wrap" id="mpOverviewWrap">' +
                '<div class="mp-overview-badge">広域図（周辺位置）</div>' +
                '<div id="mpOverviewMap" class="mp-overview-canvas"></div>' +
              '</div>' +

              // 地図上操作（非印刷）
              '<div class="mp-map-controls mp-no-print">' +
                '<button type="button" id="mpMapZoomIn" class="mp-map-ctrl-btn" title="拡大">+</button>' +
                '<button type="button" id="mpMapZoomOut" class="mp-map-ctrl-btn" title="縮小">−</button>' +
                '<button type="button" id="mpMapFitAll" class="mp-map-ctrl-btn is-wide" title="出発地と目的地が両方入るよう調整">全体</button>' +
                '<button type="button" id="mpMapExpandQuick" class="mp-map-ctrl-btn is-wide" title="拡大表示切替">拡大</button>' +
              '</div>' +

              // モード通知バナー（非印刷）
              '<div class="mp-mode-banner mp-no-print" id="mpModeBanner">' +
                '<span id="mpModeBannerText"></span>' +
                '<button type="button" id="mpModeBannerDone">完了</button>' +
              '</div>' +
            '</div>' +

            '<div class="mp-sheet-footer">' +
              '<div class="mp-footer-info">' +
                '<div class="mp-footer-memo-box" id="mpFooterMemoBox">' +
                  '<div class="mp-footer-box-title">📋 行き方・現地案内メモ</div>' +
                  '<div class="mp-footer-memo-text" id="mpFooterMemoText">（「設定・メモ」から入力するとここに大きく印刷されます）</div>' +
                '</div>' +
                '<div class="mp-footer-stamps" id="mpFooterStamps" style="display:none;"></div>' +
                '<div class="mp-footer-contact-box" id="mpFooterContactBox" style="display:none;">' +
                  '<span>📞 迷った時の連絡先:</span>' +
                  '<span id="mpFooterContactText" class="mp-footer-phone"></span>' +
                '</div>' +
              '</div>' +
              '<div class="mp-footer-qr-box" id="mpFooterQrBox">' +
                '<div id="mpFooterQrSvgWrap"></div>' +
                '<div class="mp-footer-qr-meta">' +
                  '<div class="mp-footer-qr-caption">スマホがある方用<br>GoogleマップQR</div>' +
                  '<div class="mp-footer-qr-coords" id="mpFooterQrCoords"></div>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</main>' +
      '</div>';

    document.body.appendChild(overlayEl);
    bindStudioEvents_();
  }

  /* =========================================================
   * 地図インスタンス初期化・同期・オーバーレイ描画
   * ========================================================= */
  function mapStylesForState_() {
    if (state.showGooglePoi) return [];
    return [
      { featureType: 'poi', stylers: [{ visibility: 'off' }] },
      { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
      { featureType: 'transit.station', stylers: [{ visibility: 'off' }] }
    ];
  }

  function ensureMaps_() {
    if (typeof google === 'undefined' || !google.maps || typeof google.maps.Map !== 'function') return false;
    var mainEl = document.getElementById('mpMainMap');
    var ovEl = document.getElementById('mpOverviewMap');
    if (!mainEl) return false;

    var initCenter = DEFAULT_CENTER;
    var initZoom = 16;
    if (sourceMapRef && typeof sourceMapRef.getCenter === 'function') {
      try {
        var c = sourceMapRef.getCenter();
        if (c) initCenter = { lat: c.lat(), lng: c.lng() };
        var z = sourceMapRef.getZoom();
        if (isFinite(z)) initZoom = Math.min(20, Math.max(11, z));
      } catch (e) { /* ignore */ }
    }

    var renderingType = (google.maps.RenderingType && google.maps.RenderingType.RASTER) || 'RASTER';

    if (!printMap) {
      printMap = new google.maps.Map(mainEl, {
        center: initCenter,
        zoom: initZoom,
        maxZoom: 22,
        mapTypeId: state.mapType,
        gestureHandling: 'greedy',
        disableDefaultUI: true,
        zoomControl: false,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        rotateControl: false,
        keyboardShortcuts: false,
        styles: mapStylesForState_(),
        renderingType: renderingType
      });
    } else {
      printMap.setOptions({
        mapTypeId: state.mapType,
        styles: mapStylesForState_()
      });
    }

    if (ovEl && !overviewMap) {
      overviewMap = new google.maps.Map(ovEl, {
        center: initCenter,
        zoom: Math.max(9, initZoom - state.overviewZoomOffset),
        mapTypeId: 'roadmap',
        gestureHandling: 'none',
        disableDefaultUI: true,
        zoomControl: false,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        clickableIcons: false,
        keyboardShortcuts: false,
        renderingType: renderingType
      });
      overviewRect = new google.maps.Rectangle({
        map: overviewMap,
        strokeColor: '#dc2626',
        strokeOpacity: 0.95,
        strokeWeight: 2.5,
        fillColor: '#ef4444',
        fillOpacity: 0.14,
        clickable: false
      });
    }

    if (!mapListenersBound && printMap) {
      mapListenersBound = true;
      printMap.addListener('idle', function () {
        syncOverviewMap_();
        updateScaleBar_();
        renderLabelsAndPolygonsVisibility_();
        updateQrBox_();
      });
      printMap.addListener('zoom_changed', function () {
        updateScaleBar_();
      });
      printMap.addListener('center_changed', function () {
        syncOverviewMap_();
      });
      printMap.addListener('click', function (ev) {
        if (ev && ev.latLng) handleStudioMapClick_(ev.latLng);
      });
    }
    return true;
  }

  function syncOverviewMap_() {
    if (!printMap || !overviewMap || !state.showOverview) return;
    try {
      var c = printMap.getCenter();
      var z = printMap.getZoom();
      var bounds = printMap.getBounds();
      if (c) overviewMap.setCenter(c);
      if (isFinite(z)) {
        var targetOvZoom = Math.max(8, Math.min(16, z - state.overviewZoomOffset));
        if (overviewMap.getZoom() !== targetOvZoom) overviewMap.setZoom(targetOvZoom);
      }
      if (bounds && overviewRect) {
        overviewRect.setBounds(bounds);
      }
    } catch (e) { /* ignore */ }
  }

  function updateScaleBar_() {
    if (!printMap) return;
    var labelEl = document.getElementById('mpScalebarLabel');
    var lineEl = document.getElementById('mpScalebarLine');
    if (!labelEl || !lineEl) return;
    var c = printMap.getCenter();
    var z = printMap.getZoom();
    if (!c || !isFinite(z)) return;
    var latRad = (c.lat() * Math.PI) / 180;
    var metersPerPx = (156543.03392 * Math.cos(latRad)) / Math.pow(2, z);
    if (!isFinite(metersPerPx) || metersPerPx <= 0) return;

    var steps = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
    var targetMeters = metersPerPx * 85;
    var chosen = steps[0];
    for (var i = 0; i < steps.length; i++) {
      if (steps[i] <= targetMeters * 1.25) chosen = steps[i];
    }
    var px = Math.max(32, Math.min(140, Math.round(chosen / metersPerPx)));
    lineEl.style.width = px + 'px';
    labelEl.textContent = chosen >= 1000 ? (chosen / 1000) + ' km' : chosen + ' m';
  }

  function clearArrayOverlays_(arr) {
    for (var i = 0; i < arr.length; i++) {
      try { arr[i].setMap(null); } catch (e) { /* ignore */ }
    }
    arr.length = 0;
  }

  function createPinMarkerIcon_(emoji, bg, border) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="52" viewBox="0 0 44 52">'
      + '<path d="M22 2 C11 2 3 10 3 21 C3 34 22 50 22 50 C22 50 41 34 41 21 C41 10 33 2 22 2 Z" fill="' + bg + '" stroke="' + border + '" stroke-width="3"/>'
      + '<circle cx="22" cy="20" r="12" fill="#ffffff"/>'
      + '<text x="22" y="25" text-anchor="middle" font-size="16">' + emoji + '</text>'
      + '</svg>';
    return {
      url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
      scaledSize: new google.maps.Size(36, 42),
      anchor: new google.maps.Point(18, 42)
    };
  }

  function createStepDotIcon_(labelText, bg) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26">'
      + '<circle cx="13" cy="13" r="11" fill="' + bg + '" stroke="#ffffff" stroke-width="2.5"/>'
      + '<text x="13" y="17" text-anchor="middle" font-size="12" font-weight="bold" fill="#ffffff" font-family="sans-serif">' + escapeHtml_(labelText) + '</text>'
      + '</svg>';
    return {
      url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
      scaledSize: new google.maps.Size(24, 24),
      anchor: new google.maps.Point(12, 12)
    };
  }

  function getCurrentTargetInfo_() {
    if (state.targetId) {
      var item = findCatalogItem_(state.targetId);
      if (item) {
        return {
          id: item.id,
          name: item.name,
          center: item.center,
          item: item,
          meta: [
            item.category === 'field' && item.area ? (item.area + 'a') : '',
            item.location || '',
            item.condition || '',
            item.signFunction || ''
          ].filter(Boolean).join(' / ')
        };
      }
    }
    if (state.targetCustom) {
      return {
        id: '',
        name: state.targetCustom.name || '指定目的地',
        center: { lat: state.targetCustom.lat, lng: state.targetCustom.lng },
        item: null,
        meta: state.targetCustom.meta || ''
      };
    }
    return null;
  }

  function renderMapOverlays_() {
    if (!printMap) return;
    clearArrayOverlays_(fieldPolygons);
    clearArrayOverlays_(fieldLabels);
    clearArrayOverlays_(extraMarkers);
    clearArrayOverlays_(routePolylines);
    clearArrayOverlays_(overviewOverlays);
    clearArrayOverlays_(drawVertexMarkers);

    var target = getCurrentTargetInfo_();
    var targetId = target ? target.id : '';
    var LabelCls = getLabelOverlayClass_();
    var bounds = printMap.getBounds ? printMap.getBounds() : null;
    var z = printMap.getZoom ? printMap.getZoom() : 16;

    // 1. 圃場ポリゴン＆ラベル
    catalogItems.forEach(function (it) {
      var isTarget = targetId && it.id === targetId;
      if (it.category === 'field' && it.path.length >= 3) {
        if (!state.showAllFields && !isTarget) return;
        var poly = new google.maps.Polygon({
          paths: it.path,
          map: printMap,
          strokeColor: isTarget ? '#dc2626' : (state.monochrome ? '#1e293b' : (it.color || '#15803d')),
          strokeOpacity: 0.95,
          strokeWeight: isTarget ? 4.5 : 2,
          fillColor: isTarget ? '#ef4444' : (it.color || '#22c55e'),
          fillOpacity: isTarget ? 0.3 : 0.16,
          zIndex: isTarget ? 30 : 10,
          clickable: true
        });
        poly.addListener('click', function (ev) {
          if (interactiveMode && ev && ev.latLng) {
            handleStudioMapClick_(ev.latLng, it);
          }
        });
        fieldPolygons.push(poly);

        if (isTarget && overviewMap) {
          overviewOverlays.push(new google.maps.Polygon({
            paths: it.path,
            map: overviewMap,
            strokeColor: '#dc2626',
            strokeWeight: 2,
            fillColor: '#ef4444',
            fillOpacity: 0.35,
            clickable: false
          }));
        }
      }

      // 大型ラベル
      if (state.showLargeLabels) {
        var shouldLabel = false;
        if (isTarget) shouldLabel = true;
        else if (it.category === 'base' && z >= 12) shouldLabel = true;
        else if (it.category === 'field' && state.showAllFields && z >= 16) shouldLabel = true;
        else if ((it.category === 'place' || it.category === 'sign') && z >= 17) shouldLabel = true;

        if (shouldLabel && (!bounds || isTarget || bounds.contains(it.center))) {
          var cls = isTarget ? 'is-target' : (it.category === 'base' ? 'is-base' : '');
          var prefix = isTarget ? '🎯 ' : (it.category === 'base' ? '🏢 ' : '');
          var ov = new LabelCls(new google.maps.LatLng(it.center.lat, it.center.lng), prefix + it.name, cls);
          ov.setMap(printMap);
          fieldLabels.push(ov);
        }
      }

      // 対象圃場の CAD 侵入口・駐車場ピン
      if (state.showCadPins && it.cadPins.length && (isTarget || (state.showAllFields && z >= 16))) {
        it.cadPins.forEach(function (cp) {
          var mk = new google.maps.Marker({
            position: { lat: cp.lat, lng: cp.lng },
            map: printMap,
            icon: createPinMarkerIcon_(cp.emoji, cp.type === 'parking_truck' ? '#1d4ed8' : '#15803d', '#ffffff'),
            title: cp.label + ' (' + cp.fieldName + ')',
            zIndex: 60
          });
          extraMarkers.push(mk);
          if (state.showLargeLabels && isTarget) {
            var lov = new LabelCls(new google.maps.LatLng(cp.lat, cp.lng), cp.emoji + ' ' + cp.label, 'is-stamp');
            lov.setMap(printMap);
            fieldLabels.push(lov);
          }
        });
      }
    });

    // 2. 目的地マーカー
    if (target) {
      var targetMk = new google.maps.Marker({
        position: target.center,
        map: printMap,
        icon: createPinMarkerIcon_('🎯', '#dc2626', '#7f1d1d'),
        title: '目的地: ' + target.name,
        zIndex: 100
      });
      extraMarkers.push(targetMk);
      if (state.showLargeLabels && !target.id) {
        var tLov = new LabelCls(new google.maps.LatLng(target.center.lat, target.center.lng), '🎯 ' + target.name, 'is-target');
        tLov.setMap(printMap);
        fieldLabels.push(tLov);
      }
      if (overviewMap) {
        overviewOverlays.push(new google.maps.Marker({
          position: target.center,
          map: overviewMap,
          icon: createStepDotIcon_('着', '#dc2626'),
          clickable: false,
          zIndex: 100
        }));
      }
    }

    // 3. 出発地マーカー
    if (state.origin) {
      var orgMk = new google.maps.Marker({
        position: { lat: state.origin.lat, lng: state.origin.lng },
        map: printMap,
        icon: createPinMarkerIcon_('🚩', '#15803d', '#14532d'),
        title: '出発地: ' + state.origin.name,
        zIndex: 95
      });
      extraMarkers.push(orgMk);
      if (state.showLargeLabels) {
        var oLov = new LabelCls(new google.maps.LatLng(state.origin.lat, state.origin.lng), '🚩 ' + state.origin.name, 'is-base');
        oLov.setMap(printMap);
        fieldLabels.push(oLov);
      }
      if (overviewMap) {
        overviewOverlays.push(new google.maps.Marker({
          position: { lat: state.origin.lat, lng: state.origin.lng },
          map: overviewMap,
          icon: createStepDotIcon_('発', '#15803d'),
          clickable: false,
          zIndex: 95
        }));
      }
    }

    // 4. 自動ルート描画
    var arrowSym = {
      path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
      scale: 3.4,
      strokeColor: '#ffffff',
      strokeWeight: 1.5,
      fillColor: '#1d4ed8',
      fillOpacity: 1
    };
    if (autoRoutePath.length >= 2) {
      routePolylines.push(new google.maps.Polyline({
        path: autoRoutePath,
        map: printMap,
        strokeColor: '#ffffff',
        strokeOpacity: 0.95,
        strokeWeight: 9,
        zIndex: 40,
        clickable: false
      }));
      routePolylines.push(new google.maps.Polyline({
        path: autoRoutePath,
        map: printMap,
        strokeColor: '#1d4ed8',
        strokeOpacity: 0.95,
        strokeWeight: 5.5,
        icons: [{ icon: arrowSym, offset: '24px', repeat: '90px' }],
        zIndex: 41,
        clickable: false
      }));
      if (overviewMap) {
        overviewOverlays.push(new google.maps.Polyline({
          path: autoRoutePath,
          map: overviewMap,
          strokeColor: '#1d4ed8',
          strokeOpacity: 0.95,
          strokeWeight: 3.5,
          clickable: false
        }));
      }
    }

    // 5. 手描きルート描画
    if (drawWaypoints.length >= 1) {
      if (drawWaypoints.length >= 2) {
        var drawArrow = {
          path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
          scale: 3.4,
          strokeColor: '#ffffff',
          strokeWeight: 1.5,
          fillColor: '#ea580c',
          fillOpacity: 1
        };
        routePolylines.push(new google.maps.Polyline({
          path: drawWaypoints,
          map: printMap,
          strokeColor: '#ffffff',
          strokeOpacity: 0.95,
          strokeWeight: 9,
          zIndex: 45,
          clickable: false
        }));
        routePolylines.push(new google.maps.Polyline({
          path: drawWaypoints,
          map: printMap,
          strokeColor: '#ea580c',
          strokeOpacity: 0.98,
          strokeWeight: 5.5,
          icons: [{ icon: drawArrow, offset: '20px', repeat: '75px' }],
          zIndex: 46,
          clickable: false
        }));
        if (overviewMap) {
          overviewOverlays.push(new google.maps.Polyline({
            path: drawWaypoints,
            map: overviewMap,
            strokeColor: '#ea580c',
            strokeOpacity: 0.95,
            strokeWeight: 3.5,
            clickable: false
          }));
        }
      }
      drawWaypoints.forEach(function (pt, idx) {
        drawVertexMarkers.push(new google.maps.Marker({
          position: pt,
          map: printMap,
          icon: createStepDotIcon_(String(idx + 1), '#ea580c'),
          zIndex: 55,
          clickable: false
        }));
      });
    }

    // 6. スタンプ位置・ラベル同期
    stampItems.forEach(function (st) {
      if (st.marker) st.marker.setMap(printMap);
      if (st.labelOv) {
        st.labelOv.setText(buildStampBadgeText_(st));
        st.labelOv.setMap(printMap);
      }
    });

    updateLegendAndHeader_();
  }

  function renderLabelsAndPolygonsVisibility_() {
    renderMapOverlays_();
  }

  function buildStampBadgeText_(st) {
    var meta = STAMP_META[st.kind] || STAMP_META.turn;
    var num = st.kind === 'turn' && st.number ? String(st.number) + ' ' : '';
    var note = String(st.note || '').trim();
    return meta.emoji + ' ' + num + (note || meta.label);
  }

  /* =========================================================
   * 目的地・住所・出発地・ルート・スタンプ操作
   * ========================================================= */
  function setTargetById_(id, shouldZoom) {
    state.targetId = id ? String(id) : '';
    state.targetCustom = null;
    state.targetAddress = '';
    var item = findCatalogItem_(state.targetId);
    if (item) {
      if (!state.title || state.title === '道案内マップ' || state.title.indexOf('【道案内】') === 0) {
        state.title = '【道案内】' + item.name;
        var titleInp = document.getElementById('mpInpTitle');
        if (titleInp) titleInp.value = state.title;
      }
      if (shouldZoom && printMap) {
        printMap.setCenter(item.center);
        printMap.setZoom(item.category === 'field' ? 17 : 16);
      }
      // CAD スリムデータ復元（必要時）
      if (state.showCadPins && item.raw && item.raw.uneSimData && typeof global.ensureFullCadUneSimData_ === 'function') {
        var parsed = parseCadData_(item.raw.uneSimData);
        if (parsed && parsed._slim) {
          global.ensureFullCadUneSimData_(item.raw).then(function () {
            item.cadPins = extractCadPinsFromItem_(item.raw);
            renderMapOverlays_();
          }).catch(function () { /* ignore */ });
        }
      }
      fetchTargetAddress_(item.center.lat, item.center.lng);
    } else {
      updateTargetAddressNote_('目的地を選ぶと住所を自動取得します', '');
    }
    syncTargetSelectValue_();
    renderMapOverlays_();
    updateQrBox_();
  }

  function setCustomTarget_(lat, lng, name) {
    state.targetId = '';
    state.targetCustom = {
      lat: lat,
      lng: lng,
      name: name || '指定地点',
      meta: lat.toFixed(5) + ', ' + lng.toFixed(5)
    };
    state.targetAddress = '';
    if (!state.title || state.title === '道案内マップ' || state.title.indexOf('【道案内】') === 0) {
      state.title = '【道案内】' + state.targetCustom.name;
      var titleInp = document.getElementById('mpInpTitle');
      if (titleInp) titleInp.value = state.title;
    }
    syncTargetSelectValue_();
    fetchTargetAddress_(lat, lng);
    renderMapOverlays_();
    updateQrBox_();
  }

  function updateTargetAddressNote_(text, level) {
    var el = document.getElementById('mpTargetAddressNote');
    if (!el) return;
    el.textContent = text;
    el.className = 'mp-status-note' + (level ? ' ' + level : '');
  }

  function cleanFormattedAddress_(raw) {
    return String(raw || '')
      .replace(/^日本、\s*/, '')
      .replace(/〒\d{3}-\d{4}\s*/, '')
      .replace(/^[A-Z0-9]+\+[A-Z0-9]+\s*/, '')
      .trim();
  }

  function fetchTargetAddress_(lat, lng) {
    var key = lat.toFixed(5) + ',' + lng.toFixed(5);
    if (geocodeCache[key]) {
      state.targetAddress = geocodeCache[key];
      updateTargetAddressNote_('📍 ' + state.targetAddress, 'is-ok');
      updateLegendAndHeader_();
      return;
    }
    updateTargetAddressNote_('📍 住所を取得中...', '');
    if (typeof google === 'undefined' || !google.maps || !google.maps.Geocoder) {
      updateTargetAddressNote_('住所取得機能を利用できません', 'is-warn');
      return;
    }
    if (!geocoder) geocoder = new google.maps.Geocoder();
    geocoder.geocode({ location: { lat: lat, lng: lng }, language: 'ja' }, function (results, status) {
      var cur = getCurrentTargetInfo_();
      if (!cur || cur.center.lat.toFixed(5) !== lat.toFixed(5) || cur.center.lng.toFixed(5) !== lng.toFixed(5)) return;
      if (status === 'OK' && results && results.length) {
        var picked = results.find(function (r) {
          return !(r.types || []).includes('plus_code');
        }) || results[0];
        var addr = cleanFormattedAddress_(picked.formatted_address);
        if (addr) {
          geocodeCache[key] = addr;
          state.targetAddress = addr;
          updateTargetAddressNote_('📍 ' + addr, 'is-ok');
          updateLegendAndHeader_();
          return;
        }
      }
      updateTargetAddressNote_('住所を取得できませんでした（座標: ' + key + '）', 'is-warn');
    });
  }

  function setOriginPoint_(originObj) {
    state.origin = originObj;
    renderBaseChips_();
    renderMapOverlays_();
    updateRouteNote_();
  }

  function fitOriginAndTarget_() {
    if (!printMap) return;
    var target = getCurrentTargetInfo_();
    if (target && state.origin) {
      var b = new google.maps.LatLngBounds();
      b.extend(target.center);
      b.extend({ lat: state.origin.lat, lng: state.origin.lng });
      autoRoutePath.forEach(function (pt) { b.extend(pt); });
      drawWaypoints.forEach(function (pt) { b.extend(pt); });
      printMap.fitBounds(b, 48);
    } else if (target) {
      printMap.setCenter(target.center);
      printMap.setZoom(17);
    } else if (state.origin) {
      printMap.setCenter({ lat: state.origin.lat, lng: state.origin.lng });
      printMap.setZoom(16);
    }
  }

  function simplifyDirectionInstruction_(htmlInstr) {
    var plain = String(htmlInstr || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return plain
      .replace(/Turn right onto /gi, '右折 → ')
      .replace(/Turn left onto /gi, '左折 → ')
      .replace(/Turn slight right onto /gi, '斜め右 → ')
      .replace(/Turn slight left onto /gi, '斜め左 → ')
      .replace(/Turn sharp right onto /gi, '大きく右折 → ')
      .replace(/Turn sharp left onto /gi, '大きく左折 → ')
      .replace(/Continue onto /gi, '直進 → ')
      .replace(/Head (north|south|east|west|northeast|northwest|southeast|southwest) on /gi, '進む → ')
      .replace(/Head (north|south|east|west|northeast|northwest|southeast|southwest)/gi, '出発')
      .replace(/Turn right/gi, '右折')
      .replace(/Turn left/gi, '左折')
      .replace(/Destination will be on the right/gi, '右手が目的地')
      .replace(/Destination will be on the left/gi, '左手が目的地');
  }

  function runAutoDirections_() {
    var target = getCurrentTargetInfo_();
    if (!target) {
      showToast_('先に目的地を選んでください。');
      return;
    }
    if (!state.origin) {
      showToast_('先に出発地（拠点・現在地・地図タップ）を指定してください。');
      return;
    }
    if (typeof google === 'undefined' || !google.maps || !google.maps.DirectionsService) {
      setRouteNote_('ルート検索APIを利用できません。農道は「✏️ 手描きルート」をご使用ください。', 'is-warn');
      return;
    }
    if (!directionsService) directionsService = new google.maps.DirectionsService();
    setRouteNote_('🚗 車ルートを検索中...', '');
    directionsService.route({
      origin: { lat: state.origin.lat, lng: state.origin.lng },
      destination: target.center,
      travelMode: google.maps.TravelMode.DRIVING
    }, function (result, status) {
      if (status === 'OK' && result && result.routes && result.routes[0]) {
        var route = result.routes[0];
        var path = [];
        if (Array.isArray(route.overview_path) && route.overview_path.length) {
          path = route.overview_path.map(function (ll) { return { lat: ll.lat(), lng: ll.lng() }; });
        }
        var leg = route.legs && route.legs[0];
        var steps = [];
        if (leg && Array.isArray(leg.steps)) {
          leg.steps.forEach(function (st, i) {
            var d = st.distance && st.distance.text ? st.distance.text : '';
            var txt = simplifyDirectionInstruction_(st.instructions || '');
            if (txt) steps.push((i + 1) + '. ' + txt + (d ? ' (' + d + ')' : ''));
          });
        }
        autoRoutePath = path;
        autoRouteSummary = {
          distanceText: leg && leg.distance ? leg.distance.text : '',
          durationText: leg && leg.duration ? leg.duration.text : '',
          steps: steps
        };
        var appendBtn = document.getElementById('mpBtnAppendSteps');
        if (appendBtn) appendBtn.style.display = steps.length ? 'inline-flex' : 'none';
        renderMapOverlays_();
        fitOriginAndTarget_();
        updateRouteNote_();
      } else {
        autoRoutePath = [];
        autoRouteSummary = null;
        var appendBtn2 = document.getElementById('mpBtnAppendSteps');
        if (appendBtn2) appendBtn2.style.display = 'none';
        setRouteNote_('車ルートを取得できませんでした（' + status + '）。農道・細い道は「✏️ 手描きルート」で線を描けます。', 'is-warn');
        renderMapOverlays_();
      }
    });
  }

  function setRouteNote_(msg, cls) {
    var el = document.getElementById('mpRouteNote');
    if (!el) return;
    el.textContent = msg;
    el.className = 'mp-status-note' + (cls ? ' ' + cls : '');
  }

  function computeDrawRouteStats_() {
    if (drawWaypoints.length < 2) return null;
    var meters = 0;
    if (google.maps.geometry && google.maps.geometry.spherical && typeof google.maps.geometry.spherical.computeLength === 'function') {
      var latLngs = drawWaypoints.map(function (pt) { return new google.maps.LatLng(pt.lat, pt.lng); });
      meters = google.maps.geometry.spherical.computeLength(latLngs);
    }
    var distText = meters >= 1000 ? (meters / 1000).toFixed(2) + ' km' : Math.round(meters) + ' m';
    var mins = Math.max(1, Math.round((meters / 1000) / 25 * 60));
    return { distText: distText, durationText: '約' + mins + '分' };
  }

  function updateRouteNote_() {
    var parts = [];
    if (autoRouteSummary && autoRoutePath.length >= 2) {
      parts.push('🚗 車ルート: ' + autoRouteSummary.distanceText + ' / ' + autoRouteSummary.durationText);
    }
    var drawStats = computeDrawRouteStats_();
    if (drawStats) {
      parts.push('✏️ 手描きルート: ' + drawStats.distText + ' (' + drawStats.durationText + ')');
    }
    if (!parts.length) {
      setRouteNote_('出発地と目的地を選ぶと車ルートを検索できます。農道は「✏️ 手描きルート」が便利です。', '');
    } else {
      setRouteNote_(parts.join(' ｜ '), 'is-ok');
    }
  }

  function appendAutoRouteStepsToMemo_() {
    if (!autoRouteSummary || !autoRouteSummary.steps.length) return;
    var block = '【道順目安】\n' + autoRouteSummary.steps.join('\n');
    state.memo = state.memo ? (state.memo.trim() + '\n\n' + block) : block;
    var memoEl = document.getElementById('mpInpMemo');
    if (memoEl) memoEl.value = state.memo;
    updateLegendAndHeader_();
  }

  function addStamp_(kind, lat, lng, initialNote) {
    var meta = STAMP_META[kind] || STAMP_META.turn;
    var id = 'st_' + (stampSeq++);
    var num = kind === 'turn' ? (stampItems.filter(function (s) { return s.kind === 'turn'; }).length + 1) : 0;
    var item = {
      id: id,
      kind: kind,
      lat: lat,
      lng: lng,
      note: initialNote || '',
      number: num,
      marker: null,
      labelOv: null
    };
    var mk = new google.maps.Marker({
      position: { lat: lat, lng: lng },
      map: printMap,
      draggable: true,
      icon: createPinMarkerIcon_(num ? String(num) : meta.emoji, meta.color, '#ffffff'),
      title: meta.label + '（ドラッグで位置調整可）',
      zIndex: 85
    });
    mk.addListener('dragend', function () {
      var pos = mk.getPosition();
      if (!pos) return;
      item.lat = pos.lat();
      item.lng = pos.lng();
      if (item.labelOv) item.labelOv.setPosition(pos);
    });
    var LabelCls = getLabelOverlayClass_();
    var lov = new LabelCls(new google.maps.LatLng(lat, lng), buildStampBadgeText_(item), 'is-stamp');
    lov.setMap(printMap);
    item.marker = mk;
    item.labelOv = lov;
    stampItems.push(item);
    renumberTurnStamps_();
    renderStampList_();
    updateLegendAndHeader_();
  }

  function renumberTurnStamps_() {
    var n = 1;
    stampItems.forEach(function (st) {
      if (st.kind === 'turn') {
        st.number = n++;
        if (st.marker) st.marker.setIcon(createPinMarkerIcon_(String(st.number), STAMP_META.turn.color, '#ffffff'));
      }
      if (st.labelOv) st.labelOv.setText(buildStampBadgeText_(st));
    });
  }

  function removeStamp_(id) {
    for (var i = 0; i < stampItems.length; i++) {
      if (stampItems[i].id === id) {
        try { if (stampItems[i].marker) stampItems[i].marker.setMap(null); } catch (e) { /* ignore */ }
        try { if (stampItems[i].labelOv) stampItems[i].labelOv.setMap(null); } catch (e2) { /* ignore */ }
        stampItems.splice(i, 1);
        break;
      }
    }
    renumberTurnStamps_();
    renderStampList_();
    updateLegendAndHeader_();
  }

  function setInteractiveMode_(mode, stampKind) {
    interactiveMode = mode;
    if (stampKind) pendingStampKind = stampKind;
    var banner = document.getElementById('mpModeBanner');
    var bannerText = document.getElementById('mpModeBannerText');
    if (banner && bannerText) {
      if (!mode) {
        banner.classList.remove('is-visible');
      } else {
        var msg = '';
        if (mode === 'pick-target') msg = '🎯 地図上の圃場・場所をタップして目的地に設定';
        else if (mode === 'pick-origin') msg = '🚩 地図をタップして出発地に設定';
        else if (mode === 'draw-route') msg = '✏️ 地図を順番にタップして農道・案内ルートを描画（終わったら「完了」）';
        else if (mode === 'place-stamp') {
          var sm = STAMP_META[pendingStampKind] || STAMP_META.turn;
          msg = sm.emoji + ' 地図をタップして「' + sm.label + '」スタンプを配置';
        }
        bannerText.textContent = msg;
        banner.classList.add('is-visible');
      }
    }
    if (printMap) {
      printMap.setOptions({ draggableCursor: mode ? 'crosshair' : null });
    }
    syncModeButtons_();
  }

  function syncModeButtons_() {
    var pt = document.getElementById('mpBtnPickTarget');
    var po = document.getElementById('mpBtnPickOrigin');
    var dr = document.getElementById('mpBtnDrawRoute');
    if (pt) pt.classList.toggle('is-active', interactiveMode === 'pick-target');
    if (po) po.classList.toggle('is-active', interactiveMode === 'pick-origin');
    if (dr) dr.classList.toggle('is-active', interactiveMode === 'draw-route');
    if (overlayEl) {
      overlayEl.querySelectorAll('[data-mp-stamp]').forEach(function (b) {
        var k = b.getAttribute('data-mp-stamp');
        b.classList.toggle('is-active', interactiveMode === 'place-stamp' && pendingStampKind === k);
      });
    }
  }

  function handleStudioMapClick_(latLng, clickedItem) {
    if (!interactiveMode) return;
    var lat = latLng.lat();
    var lng = latLng.lng();
    if (interactiveMode === 'pick-target') {
      if (clickedItem) {
        setTargetById_(clickedItem.id, false);
      } else {
        setCustomTarget_(lat, lng, '指定目的地');
      }
      setInteractiveMode_(null);
    } else if (interactiveMode === 'pick-origin') {
      setOriginPoint_({ id: '', name: '指定出発地', lat: lat, lng: lng });
      setInteractiveMode_(null);
    } else if (interactiveMode === 'draw-route') {
      drawWaypoints.push({ lat: lat, lng: lng });
      renderMapOverlays_();
      updateRouteNote_();
    } else if (interactiveMode === 'place-stamp') {
      addStamp_(pendingStampKind, lat, lng, '');
      setInteractiveMode_(null);
    }
  }

  /* =========================================================
   * サイドバー・シート表示同期
   * ========================================================= */
  function renderTargetOptions_() {
    var sel = document.getElementById('mpTargetSelect');
    var filterInp = document.getElementById('mpTargetFilter');
    if (!sel) return;
    var q = filterInp ? String(filterInp.value || '').trim().toLowerCase() : '';
    var groups = {
      base: { label: '🏢 拠点', list: [] },
      field: { label: '🌿 圃場', list: [] },
      place: { label: '📍 地点', list: [] },
      sign: { label: '🪧 看板', list: [] }
    };
    catalogItems.forEach(function (it) {
      if (q) {
        var hay = (it.name + ' ' + it.location + ' ' + it.signFunction).toLowerCase();
        if (hay.indexOf(q) === -1) return;
      }
      if (groups[it.category]) groups[it.category].list.push(it);
    });

    var html = '<option value="">-- 目的地を選択（任意） --</option>';
    ['field', 'base', 'place', 'sign'].forEach(function (key) {
      var grp = groups[key];
      if (!grp.list.length) return;
      html += '<optgroup label="' + grp.label + ' (' + grp.list.length + ')">';
      grp.list.forEach(function (it) {
        var extra = it.category === 'field' && it.area ? ' (' + it.area + 'a)' : (it.location ? ' (' + it.location + ')' : '');
        html += '<option value="' + escapeHtml_(it.id) + '">' + escapeHtml_(it.name + extra) + '</option>';
      });
      html += '</optgroup>';
    });
    sel.innerHTML = html;
    syncTargetSelectValue_();
  }

  function syncTargetSelectValue_() {
    var sel = document.getElementById('mpTargetSelect');
    if (sel) sel.value = state.targetId || '';
  }

  function renderBaseChips_() {
    var wrap = document.getElementById('mpBaseChips');
    if (!wrap) return;
    var bases = catalogItems.filter(function (it) { return it.category === 'base'; });
    if (!bases.length) {
      wrap.innerHTML = '<span style="font-size:11px; color:#64748b;">登録された拠点ピンがありません（現在地や地図タップを使えます）</span>';
      return;
    }
    wrap.innerHTML = bases.map(function (b) {
      var active = state.origin && state.origin.id === b.id ? ' is-active' : '';
      return '<button type="button" class="mp-chip' + active + '" data-mp-base-id="' + escapeHtml_(b.id) + '">🏢 ' + escapeHtml_(b.name) + '</button>';
    }).join('');
    wrap.querySelectorAll('[data-mp-base-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var bid = btn.getAttribute('data-mp-base-id');
        var found = findCatalogItem_(bid);
        if (found) {
          setOriginPoint_({ id: found.id, name: found.name, lat: found.center.lat, lng: found.center.lng });
        }
      });
    });
  }

  function renderStampList_() {
    var wrap = document.getElementById('mpStampList');
    if (!wrap) return;
    if (!stampItems.length) {
      wrap.innerHTML = '';
      return;
    }
    wrap.innerHTML = stampItems.map(function (st) {
      var meta = STAMP_META[st.kind] || STAMP_META.turn;
      var num = st.kind === 'turn' && st.number ? ' #' + st.number : '';
      return '<div class="mp-stamp-item" data-stamp-id="' + escapeHtml_(st.id) + '">'
        + '<div class="mp-stamp-item-head">'
        + '<span>' + meta.emoji + ' ' + meta.label + num + '</span>'
        + '<button type="button" class="mp-tool-btn is-danger" style="padding:2px 7px; font-size:11px;" data-stamp-del="' + escapeHtml_(st.id) + '">削除</button>'
        + '</div>'
        + '<input type="text" class="mp-input" data-stamp-note="' + escapeHtml_(st.id) + '" value="' + escapeHtml_(st.note) + '" placeholder="例: ここを右折 / 軽トラ駐車可">'
        + '<div class="mp-chip-list">'
        + '<button type="button" class="mp-chip" data-stamp-quick="ここを右折" data-stamp-target="' + escapeHtml_(st.id) + '">右折</button>'
        + '<button type="button" class="mp-chip" data-stamp-quick="ここを左折" data-stamp-target="' + escapeHtml_(st.id) + '">左折</button>'
        + '<button type="button" class="mp-chip" data-stamp-quick="直進" data-stamp-target="' + escapeHtml_(st.id) + '">直進</button>'
        + '<button type="button" class="mp-chip" data-stamp-quick="軽トラ駐車可" data-stamp-target="' + escapeHtml_(st.id) + '">駐車可</button>'
        + '<button type="button" class="mp-chip" data-stamp-quick="道幅狭い注意" data-stamp-target="' + escapeHtml_(st.id) + '">狭い注意</button>'
        + '</div>'
        + '</div>';
    }).join('');

    wrap.querySelectorAll('[data-stamp-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        removeStamp_(btn.getAttribute('data-stamp-del'));
      });
    });
    wrap.querySelectorAll('[data-stamp-note]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        var sid = inp.getAttribute('data-stamp-note');
        var found = stampItems.find(function (s) { return s.id === sid; });
        if (found) {
          found.note = inp.value;
          if (found.labelOv) found.labelOv.setText(buildStampBadgeText_(found));
          updateLegendAndHeader_();
        }
      });
    });
    wrap.querySelectorAll('[data-stamp-quick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sid = btn.getAttribute('data-stamp-target');
        var val = btn.getAttribute('data-stamp-quick');
        var found = stampItems.find(function (s) { return s.id === sid; });
        if (found) {
          found.note = val;
          var inp = wrap.querySelector('[data-stamp-note="' + sid + '"]');
          if (inp) inp.value = val;
          if (found.labelOv) found.labelOv.setText(buildStampBadgeText_(found));
          updateLegendAndHeader_();
        }
      });
    });
  }

  function updateQrBox_() {
    var qrBox = document.getElementById('mpFooterQrBox');
    var svgWrap = document.getElementById('mpFooterQrSvgWrap');
    var coordsEl = document.getElementById('mpFooterQrCoords');
    if (!qrBox || !svgWrap || !coordsEl) return;

    if (!state.showQr) {
      qrBox.classList.add('is-hidden');
      return;
    }
    qrBox.classList.remove('is-hidden');

    var target = getCurrentTargetInfo_();
    var latLng = target ? target.center : (printMap && printMap.getCenter ? { lat: printMap.getCenter().lat(), lng: printMap.getCenter().lng() } : DEFAULT_CENTER);
    var latStr = Number(latLng.lat).toFixed(6);
    var lngStr = Number(latLng.lng).toFixed(6);
    var url = 'https://maps.google.com/?q=' + latStr + ',' + lngStr;
    svgWrap.innerHTML = generateQrSvg_(url);
    coordsEl.textContent = latStr + ', ' + lngStr;
  }

  function updateLegendAndHeader_() {
    var sheet = document.getElementById('mpSheet');
    if (sheet) {
      sheet.setAttribute('data-orientation', state.orientation);
      sheet.classList.toggle('is-monochrome', !!state.monochrome);
    }

    var ovWrap = document.getElementById('mpOverviewWrap');
    if (ovWrap) ovWrap.classList.toggle('is-hidden', !state.showOverview);

    var titleEl = document.getElementById('mpSheetTitle');
    if (titleEl) titleEl.textContent = String(state.title || '').trim() || '道案内マップ';

    var subEl = document.getElementById('mpSheetSub');
    if (subEl) {
      var parts = [];
      if (state.dateStr) parts.push('📅 作成日: ' + state.dateStr);
      if (state.recipient) parts.push('👤 宛先・用途: ' + state.recipient);
      if (state.origin) parts.push('🚩 出発: ' + state.origin.name);
      var drawStats = computeDrawRouteStats_();
      if (autoRouteSummary && autoRoutePath.length >= 2) {
        parts.push('🚗 車約' + autoRouteSummary.durationText + '（' + autoRouteSummary.distanceText + '）');
      } else if (drawStats) {
        parts.push('✏️ ルート: ' + drawStats.distText + '（' + drawStats.durationText + '）');
      }
      subEl.innerHTML = parts.map(function (p) { return '<span>' + escapeHtml_(p) + '</span>'; }).join('');
    }

    var target = getCurrentTargetInfo_();
    var tBox = document.getElementById('mpSheetTargetBox');
    var tName = document.getElementById('mpSheetTargetName');
    var tMeta = document.getElementById('mpSheetTargetMeta');
    if (tBox && tName && tMeta) {
      if (target) {
        tBox.style.display = 'block';
        tName.textContent = '🎯 目的地: ' + target.name;
        var mParts = [];
        if (state.targetAddress) mParts.push('住所: ' + state.targetAddress);
        if (target.meta) mParts.push(target.meta);
        tMeta.textContent = mParts.join(' ／ ');
      } else {
        tBox.style.display = 'none';
      }
    }

    var legOrigin = document.getElementById('mpLegOrigin');
    var legRoute = document.getElementById('mpLegRoute');
    var legCad = document.getElementById('mpLegCad');
    if (legOrigin) legOrigin.style.display = state.origin ? 'inline-flex' : 'none';
    if (legRoute) legRoute.style.display = (autoRoutePath.length >= 2 || drawWaypoints.length >= 2) ? 'inline-flex' : 'none';
    if (legCad) legCad.style.display = state.showCadPins ? 'inline-flex' : 'none';

    var memoTextEl = document.getElementById('mpFooterMemoText');
    if (memoTextEl) {
      var trimmedMemo = String(state.memo || '').trim();
      memoTextEl.textContent = trimmedMemo || '（行き方メモが未入力です。「設定・メモ」から入力すると大きく印刷されます）';
      memoTextEl.style.color = trimmedMemo ? '#0f172a' : '#64748b';
    }

    var stampsEl = document.getElementById('mpFooterStamps');
    if (stampsEl) {
      if (stampItems.length) {
        stampsEl.style.display = 'flex';
        stampsEl.innerHTML = stampItems.map(function (st) {
          return '<span class="mp-footer-stamp-chip">' + escapeHtml_(buildStampBadgeText_(st)) + '</span>';
        }).join('');
      } else {
        stampsEl.style.display = 'none';
        stampsEl.innerHTML = '';
      }
    }

    var contactBox = document.getElementById('mpFooterContactBox');
    var contactText = document.getElementById('mpFooterContactText');
    if (contactBox && contactText) {
      var cParts = [String(state.contactName || '').trim(), String(state.contactPhone || '').trim()].filter(Boolean);
      if (cParts.length) {
        contactBox.style.display = 'flex';
        contactText.textContent = cParts.join('  ');
      } else {
        contactBox.style.display = 'none';
      }
    }
  }

  function syncAllControlsUi_() {
    if (!overlayEl) return;
    overlayEl.classList.toggle('is-expanded', !!state.expanded);

    overlayEl.querySelectorAll('[data-mp-orient]').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-mp-orient') === state.orientation);
    });
    overlayEl.querySelectorAll('[data-mp-maptype]').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-mp-maptype') === state.mapType);
    });
    overlayEl.querySelectorAll('[data-mp-ovzoom]').forEach(function (b) {
      b.classList.toggle('is-active', Number(b.getAttribute('data-mp-ovzoom')) === state.overviewZoomOffset);
    });

    var monoBtn = document.getElementById('mpBtnMono');
    if (monoBtn) monoBtn.classList.toggle('is-active', !!state.monochrome);

    var expBtn = document.getElementById('mpBtnExpand');
    if (expBtn) {
      expBtn.classList.toggle('is-active', !!state.expanded);
      expBtn.textContent = state.expanded ? '↩ 通常表示' : '⛶ 全画面拡大';
    }

    var expQuickBtn = document.getElementById('mpMapExpandQuick');
    if (expQuickBtn) {
      expQuickBtn.classList.toggle('is-active', !!state.expanded);
      expQuickBtn.textContent = state.expanded ? '戻す' : '拡大';
    }

    var drawerToggleBtn = document.getElementById('mpBtnDrawerToggle');
    if (drawerToggleBtn) {
      drawerToggleBtn.classList.toggle('is-active', global.innerWidth <= 959 && overlayEl.classList.contains('is-mobile-drawer-open'));
    }

    var chkOv = document.getElementById('mpChkOverview');
    var chkLl = document.getElementById('mpChkLargeLabels');
    var chkAf = document.getElementById('mpChkAllFields');
    var chkCp = document.getElementById('mpChkCadPins');
    var chkPoi = document.getElementById('mpChkPoi');
    var chkQr = document.getElementById('mpChkQr');
    if (chkOv) chkOv.checked = !!state.showOverview;
    if (chkLl) chkLl.checked = !!state.showLargeLabels;
    if (chkAf) chkAf.checked = !!state.showAllFields;
    if (chkCp) chkCp.checked = !!state.showCadPins;
    if (chkPoi) chkPoi.checked = !!state.showGooglePoi;
    if (chkQr) chkQr.checked = !!state.showQr;

    var ovRow = document.getElementById('mpOverviewZoomRow');
    if (ovRow) ovRow.style.display = state.showOverview ? 'flex' : 'none';

    var inpTitle = document.getElementById('mpInpTitle');
    var inpDate = document.getElementById('mpInpDate');
    var inpRecip = document.getElementById('mpInpRecipient');
    var inpMemo = document.getElementById('mpInpMemo');
    var inpCName = document.getElementById('mpInpContactName');
    var inpCPhone = document.getElementById('mpInpContactPhone');
    if (inpTitle) inpTitle.value = state.title;
    if (inpDate) inpDate.value = state.dateStr;
    if (inpRecip) inpRecip.value = state.recipient;
    if (inpMemo) inpMemo.value = state.memo;
    if (inpCName) inpCName.value = state.contactName;
    if (inpCPhone) inpCPhone.value = state.contactPhone;

    updateLegendAndHeader_();
    updateQrBox_();
  }

  /* =========================================================
   * 印刷実行 & @page 向き制御
   * ========================================================= */
  function ensureDynamicPageStyle_() {
    var stEl = document.getElementById('mpDynamicPageStyle');
    if (!stEl) {
      stEl = document.createElement('style');
      stEl.id = 'mpDynamicPageStyle';
      document.head.appendChild(stEl);
    }
    var pageRule = state.orientation === 'portrait'
      ? '@media print { @page { size: A4 portrait; margin: 8mm; } }'
      : '@media print { @page { size: A4 landscape; margin: 7mm; } }';
    stEl.textContent = pageRule;
  }

  function resizeAndKeepCenter_(targetMap) {
    if (!targetMap || typeof google === 'undefined' || !google.maps) return;
    try {
      var c = targetMap.getCenter();
      google.maps.event.trigger(targetMap, 'resize');
      if (c) targetMap.setCenter(c);
    } catch (e) { /* ignore */ }
  }

  function triggerPrint_() {
    setInteractiveMode_(null);
    ensureDynamicPageStyle_();

    var savedCenter = printMap && printMap.getCenter ? printMap.getCenter() : null;
    var savedZoom = printMap && printMap.getZoom ? printMap.getZoom() : null;

    var printed = false;
    function doPrint_() {
      if (printed) return;
      printed = true;
      resizeAndKeepCenter_(printMap);
      resizeAndKeepCenter_(overviewMap);
      if (savedCenter && printMap) printMap.setCenter(savedCenter);
      if (savedZoom != null && printMap) printMap.setZoom(savedZoom);
      syncOverviewMap_();
      updateScaleBar_();
      try {
        global.print();
      } catch (e) {
        showToast_('印刷画面を開けませんでした: ' + (e && e.message ? e.message : e));
      }
      setTimeout(function () {
        resizeAndKeepCenter_(printMap);
        resizeAndKeepCenter_(overviewMap);
        if (savedCenter && printMap) printMap.setCenter(savedCenter);
        syncOverviewMap_();
      }, 600);
    }

    if (printMap && typeof google !== 'undefined' && google.maps) {
      var onceListener = google.maps.event.addListenerOnce(printMap, 'tilesloaded', doPrint_);
      setTimeout(function () {
        try { google.maps.event.removeListener(onceListener); } catch (e) { /* ignore */ }
        doPrint_();
      }, 450);
      resizeAndKeepCenter_(printMap);
    } else {
      doPrint_();
    }
  }

  /* =========================================================
   * イベントバインド
   * ========================================================= */
  function setMobileDrawerOpen_(open) {
    if (!overlayEl) return;
    overlayEl.classList.toggle('is-mobile-drawer-open', !!open);
    var drawerToggleBtn = document.getElementById('mpBtnDrawerToggle');
    if (drawerToggleBtn) {
      drawerToggleBtn.classList.toggle('is-active', !!open && global.innerWidth <= 959);
    }
  }

  function bindStudioEvents_() {
    document.getElementById('mpBtnClose').addEventListener('click', closeMapPrintGuide_);

    document.getElementById('mpBtnDrawerToggle').addEventListener('click', function () {
      if (global.innerWidth <= 959) {
        setMobileDrawerOpen_(!overlayEl.classList.contains('is-mobile-drawer-open'));
      } else {
        state.expanded = !state.expanded;
        syncAllControlsUi_();
        setTimeout(function () {
          resizeAndKeepCenter_(printMap);
          resizeAndKeepCenter_(overviewMap);
        }, 60);
      }
    });

    document.getElementById('mpBtnDrawerClose').addEventListener('click', function () {
      setMobileDrawerOpen_(false);
    });

    var drawerBackdrop = document.getElementById('mpDrawerBackdrop');
    if (drawerBackdrop) {
      drawerBackdrop.addEventListener('click', function () {
        setMobileDrawerOpen_(false);
      });
    }

    overlayEl.querySelectorAll('[data-mp-orient]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.orientation = btn.getAttribute('data-mp-orient');
        savePrefs_();
        syncAllControlsUi_();
        setTimeout(function () {
          resizeAndKeepCenter_(printMap);
          resizeAndKeepCenter_(overviewMap);
        }, 60);
      });
    });

    overlayEl.querySelectorAll('[data-mp-maptype]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.mapType = btn.getAttribute('data-mp-maptype');
        savePrefs_();
        if (printMap) printMap.setMapTypeId(state.mapType);
        syncAllControlsUi_();
      });
    });

    document.getElementById('mpBtnMono').addEventListener('click', function () {
      state.monochrome = !state.monochrome;
      savePrefs_();
      syncAllControlsUi_();
      renderMapOverlays_();
    });

    document.getElementById('mpBtnExpand').addEventListener('click', function () {
      state.expanded = !state.expanded;
      syncAllControlsUi_();
      setTimeout(function () {
        resizeAndKeepCenter_(printMap);
        resizeAndKeepCenter_(overviewMap);
      }, 60);
    });

    document.getElementById('mpMapExpandQuick').addEventListener('click', function () {
      state.expanded = !state.expanded;
      syncAllControlsUi_();
      setTimeout(function () {
        resizeAndKeepCenter_(printMap);
        resizeAndKeepCenter_(overviewMap);
      }, 60);
    });

    document.getElementById('mpBtnPrint').addEventListener('click', triggerPrint_);

    // 目的地
    document.getElementById('mpTargetFilter').addEventListener('input', renderTargetOptions_);
    document.getElementById('mpTargetSelect').addEventListener('change', function (e) {
      setTargetById_(e.target.value, true);
    });
    document.getElementById('mpBtnZoomTarget').addEventListener('click', function () {
      var target = getCurrentTargetInfo_();
      if (!target || !printMap) {
        showToast_('目的地がまだ選択されていません。');
        return;
      }
      printMap.setCenter(target.center);
      printMap.setZoom(17);
      if (global.innerWidth <= 959) setMobileDrawerOpen_(false);
    });
    document.getElementById('mpBtnPickTarget').addEventListener('click', function () {
      setInteractiveMode_(interactiveMode === 'pick-target' ? null : 'pick-target');
      if (global.innerWidth <= 959) setMobileDrawerOpen_(false);
    });
    document.getElementById('mpBtnClearTarget').addEventListener('click', function () {
      state.targetId = '';
      state.targetCustom = null;
      state.targetAddress = '';
      syncTargetSelectValue_();
      updateTargetAddressNote_('目的地を選ぶと住所を自動取得します', '');
      renderMapOverlays_();
      updateQrBox_();
    });

    // 出発地 & ルート
    document.getElementById('mpBtnOriginGps').addEventListener('click', function () {
      if (!navigator.geolocation) {
        showToast_('この端末では現在地を取得できません。');
        return;
      }
      navigator.geolocation.getCurrentPosition(function (pos) {
        setOriginPoint_({
          id: '__gps__',
          name: '現在地',
          lat: pos.coords.latitude,
          lng: pos.coords.longitude
        });
        fitOriginAndTarget_();
      }, function () {
        showToast_('現在地を取得できませんでした。地図タップで指定してください。');
      }, { enableHighAccuracy: true, timeout: 8000 });
    });
    document.getElementById('mpBtnPickOrigin').addEventListener('click', function () {
      setInteractiveMode_(interactiveMode === 'pick-origin' ? null : 'pick-origin');
      if (global.innerWidth <= 959) setMobileDrawerOpen_(false);
    });
    document.getElementById('mpBtnClearOrigin').addEventListener('click', function () {
      state.origin = null;
      autoRoutePath = [];
      autoRouteSummary = null;
      var appendBtn = document.getElementById('mpBtnAppendSteps');
      if (appendBtn) appendBtn.style.display = 'none';
      renderBaseChips_();
      renderMapOverlays_();
      updateRouteNote_();
    });

    document.getElementById('mpBtnAutoRoute').addEventListener('click', runAutoDirections_);
    document.getElementById('mpBtnDrawRoute').addEventListener('click', function () {
      setInteractiveMode_(interactiveMode === 'draw-route' ? null : 'draw-route');
      if (global.innerWidth <= 959) setMobileDrawerOpen_(false);
    });
    document.getElementById('mpBtnUndoRoute').addEventListener('click', function () {
      if (drawWaypoints.length) {
        drawWaypoints.pop();
        renderMapOverlays_();
        updateRouteNote_();
      }
    });
    document.getElementById('mpBtnClearRoute').addEventListener('click', function () {
      drawWaypoints = [];
      autoRoutePath = [];
      autoRouteSummary = null;
      var appendBtn = document.getElementById('mpBtnAppendSteps');
      if (appendBtn) appendBtn.style.display = 'none';
      renderMapOverlays_();
      updateRouteNote_();
    });
    document.getElementById('mpBtnAppendSteps').addEventListener('click', appendAutoRouteStepsToMemo_);

    // スタンプ
    overlayEl.querySelectorAll('[data-mp-stamp]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var kind = btn.getAttribute('data-mp-stamp');
        if (interactiveMode === 'place-stamp' && pendingStampKind === kind) {
          setInteractiveMode_(null);
        } else {
          setInteractiveMode_('place-stamp', kind);
          if (global.innerWidth <= 959) setMobileDrawerOpen_(false);
        }
      });
    });

    // オプションチェック
    document.getElementById('mpChkOverview').addEventListener('change', function (e) {
      state.showOverview = !!e.target.checked;
      savePrefs_();
      syncAllControlsUi_();
      if (state.showOverview) {
        setTimeout(function () {
          resizeAndKeepCenter_(overviewMap);
          syncOverviewMap_();
        }, 60);
      }
    });
    overlayEl.querySelectorAll('[data-mp-ovzoom]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.overviewZoomOffset = Number(btn.getAttribute('data-mp-ovzoom')) || 4;
        savePrefs_();
        syncAllControlsUi_();
        syncOverviewMap_();
      });
    });
    document.getElementById('mpChkLargeLabels').addEventListener('change', function (e) {
      state.showLargeLabels = !!e.target.checked;
      savePrefs_();
      renderMapOverlays_();
    });
    document.getElementById('mpChkAllFields').addEventListener('change', function (e) {
      state.showAllFields = !!e.target.checked;
      savePrefs_();
      renderMapOverlays_();
    });
    document.getElementById('mpChkCadPins').addEventListener('change', function (e) {
      state.showCadPins = !!e.target.checked;
      savePrefs_();
      renderMapOverlays_();
      updateLegendAndHeader_();
    });
    document.getElementById('mpChkPoi').addEventListener('change', function (e) {
      state.showGooglePoi = !!e.target.checked;
      savePrefs_();
      if (printMap) printMap.setOptions({ styles: mapStylesForState_() });
    });
    document.getElementById('mpChkQr').addEventListener('change', function (e) {
      state.showQr = !!e.target.checked;
      savePrefs_();
      updateQrBox_();
    });

    // メモ・連絡先
    document.getElementById('mpInpTitle').addEventListener('input', function (e) {
      state.title = e.target.value;
      updateLegendAndHeader_();
    });
    document.getElementById('mpInpDate').addEventListener('input', function (e) {
      state.dateStr = e.target.value;
      updateLegendAndHeader_();
    });
    document.getElementById('mpInpRecipient').addEventListener('input', function (e) {
      state.recipient = e.target.value;
      updateLegendAndHeader_();
    });
    document.getElementById('mpInpMemo').addEventListener('input', function (e) {
      state.memo = e.target.value;
      updateLegendAndHeader_();
    });
    document.getElementById('mpInpContactName').addEventListener('input', function (e) {
      state.contactName = e.target.value;
      savePrefs_();
      updateLegendAndHeader_();
    });
    document.getElementById('mpInpContactPhone').addEventListener('input', function (e) {
      state.contactPhone = e.target.value;
      savePrefs_();
      updateLegendAndHeader_();
    });
    overlayEl.querySelectorAll('[data-mp-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var txt = btn.getAttribute('data-mp-preset');
        state.memo = state.memo ? (state.memo.trim() + '\n' + txt) : txt;
        var m = document.getElementById('mpInpMemo');
        if (m) m.value = state.memo;
        updateLegendAndHeader_();
      });
    });

    // 地図上操作
    document.getElementById('mpMapZoomIn').addEventListener('click', function () {
      if (printMap) printMap.setZoom((printMap.getZoom() || 16) + 1);
    });
    document.getElementById('mpMapZoomOut').addEventListener('click', function () {
      if (printMap) printMap.setZoom(Math.max(5, (printMap.getZoom() || 16) - 1));
    });
    document.getElementById('mpMapFitAll').addEventListener('click', fitOriginAndTarget_);
    document.getElementById('mpModeBannerDone').addEventListener('click', function () {
      setInteractiveMode_(null);
    });

    document.addEventListener('keydown', function (e) {
      if (!isOpen) return;
      if (e.key === 'Escape') {
        if (interactiveMode) setInteractiveMode_(null);
        else closeMapPrintGuide_();
      }
    });

    global.addEventListener('beforeprint', function () {
      if (!isOpen) return;
      ensureDynamicPageStyle_();
      resizeAndKeepCenter_(printMap);
      resizeAndKeepCenter_(overviewMap);
    });
    global.addEventListener('afterprint', function () {
      if (!isOpen) return;
      setTimeout(function () {
        resizeAndKeepCenter_(printMap);
        resizeAndKeepCenter_(overviewMap);
        syncOverviewMap_();
      }, 150);
    });
  }

  /* =========================================================
   * 公開 API
   * ========================================================= */
  function openMapPrintGuide_(opts) {
    opts = opts || {};
    if (typeof google === 'undefined' || !google.maps || typeof google.maps.Map !== 'function') {
      showToast_('地図データを読み込み中です。少し待ってからもう一度お試しください。');
      return;
    }

    loadPrefs_();
    if (!state.dateStr) state.dateStr = todayYmd_();

    buildStudio_();
    refreshCatalog_();

    // 情報ウィンドウは閉じておく
    try {
      if (global.infoWindow && typeof global.infoWindow.close === 'function') {
        global.infoWindow.close();
      }
    } catch (e) { /* ignore */ }

    isOpen = true;
    document.documentElement.classList.add('mp-studio-open');
    overlayEl.classList.add('is-open');
    setMobileDrawerOpen_(false);

    renderTargetOptions_();
    renderBaseChips_();
    renderStampList_();
    ensureMaps_();
    syncAllControlsUi_();

    setTimeout(function () {
      resizeAndKeepCenter_(printMap);
      resizeAndKeepCenter_(overviewMap);
      if (opts.targetId) {
        setTargetById_(opts.targetId, true);
      } else if (opts.lat != null && opts.lng != null && isFinite(Number(opts.lat)) && isFinite(Number(opts.lng))) {
        var latN = Number(opts.lat);
        var lngN = Number(opts.lng);
        setCustomTarget_(latN, lngN, opts.name || '指定地点');
        if (printMap) {
          printMap.setCenter({ lat: latN, lng: lngN });
          printMap.setZoom(17);
        }
      } else if (sourceMapRef && typeof sourceMapRef.getCenter === 'function' && printMap) {
        var sc = sourceMapRef.getCenter();
        var sz = sourceMapRef.getZoom();
        if (sc) printMap.setCenter(sc);
        if (isFinite(sz)) printMap.setZoom(Math.min(20, Math.max(11, sz)));
      }
      renderMapOverlays_();
      syncOverviewMap_();
      updateScaleBar_();
      updateQrBox_();
    }, 50);

    setTimeout(function () {
      if (!isOpen) return;
      resizeAndKeepCenter_(printMap);
      resizeAndKeepCenter_(overviewMap);
      syncOverviewMap_();
      updateScaleBar_();
    }, 220);
  }

  function closeMapPrintGuide_() {
    isOpen = false;
    setInteractiveMode_(null);
    document.documentElement.classList.remove('mp-studio-open');
    if (overlayEl) {
      overlayEl.classList.remove('is-open');
      setMobileDrawerOpen_(false);
    }
  }

  function initMapPrintGuide_(map) {
    if (map) sourceMapRef = map;
    if (!sourceMapRef && global.map) sourceMapRef = global.map;
    if (!inited) {
      loadPrefs_();
      buildFab_();
      inited = true;
    } else {
      syncFabPosition_();
    }
  }

  // 自動初期化フォールバック（各画面の初期化タイミング差に対応）
  function startAutoInitWatcher_() {
    if (inited) return;
    if (global.map) {
      initMapPrintGuide_(global.map);
      return;
    }
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (inited) {
        clearInterval(timer);
        return;
      }
      if (global.map) {
        initMapPrintGuide_(global.map);
        clearInterval(timer);
      } else if (tries >= 30) {
        clearInterval(timer);
      }
    }, 500);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startAutoInitWatcher_);
    } else {
      startAutoInitWatcher_();
    }
  }

  global.initMapPrintGuide_ = initMapPrintGuide_;
  global.openMapPrintGuide_ = openMapPrintGuide_;
  global.closeMapPrintGuide_ = closeMapPrintGuide_;
  // テスト用（QR単体検証）
  global._mpGenerateQrSvgForTest_ = generateQrSvg_;
  global._mpBuildQrMatrixForTest_ = buildQrMatrix_;
})(typeof window !== 'undefined' ? window : globalThis);
