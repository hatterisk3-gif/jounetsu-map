(function (global) {
  'use strict';

  var TURF_CDN = 'https://cdn.jsdelivr.net/npm/@turf/turf@6/turf.min.js';
  var turfPromise_ = null;

  function ensureTurf() {
    if (global.turf) return Promise.resolve(global.turf);
    if (turfPromise_) return turfPromise_;
    turfPromise_ = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = TURF_CDN;
      s.async = true;
      s.onload = function () {
        if (global.turf) resolve(global.turf);
        else reject(new Error('Turf.js の読み込みに失敗しました'));
      };
      s.onerror = function () {
        turfPromise_ = null;
        reject(new Error('Turf.js の読み込みに失敗しました'));
      };
      document.head.appendChild(s);
    });
    return turfPromise_;
  }

  function haversineM_(a, b) {
    var R = 6371000;
    var toRad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * toRad;
    var dLng = (b.lng - a.lng) * toRad;
    var lat1 = a.lat * toRad;
    var lat2 = b.lat * toRad;
    var s1 = Math.sin(dLat / 2);
    var s2 = Math.sin(dLng / 2);
    var h = s1 * s1 + Math.cos(lat1) * Math.cos(lat2) * s2 * s2;
    return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  }

  function bearingDeg_(a, b) {
    var toRad = Math.PI / 180;
    var lat1 = a.lat * toRad;
    var lat2 = b.lat * toRad;
    var dLng = (b.lng - a.lng) * toRad;
    var y = Math.sin(dLng) * Math.cos(lat2);
    var x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    var deg = Math.atan2(y, x) * 180 / Math.PI;
    return ((deg % 360) + 360) % 360;
  }

  function normalizeCoords_(rawCoords) {
    if (!Array.isArray(rawCoords)) return [];
    var out = [];
    for (var i = 0; i < rawCoords.length; i++) {
      var p = rawCoords[i];
      if (!p) continue;
      var lat = Array.isArray(p) ? Number(p[1]) : Number(p.lat);
      var lng = Array.isArray(p) ? Number(p[0]) : Number(p.lng);
      if (isFinite(lat) && isFinite(lng)) out.push({ lat: lat, lng: lng });
    }
    return out;
  }

  function computeRectDimensions_(coords) {
    if (!coords || coords.length < 2) return { lengthM: 0, widthM: 0 };
    var edges = [];
    for (var i = 0; i < coords.length; i++) {
      var a = coords[i];
      var b = coords[(i + 1) % coords.length];
      var d = haversineM_(a, b);
      if (d > 0.05) edges.push(d);
    }
    if (!edges.length) return { lengthM: 0, widthM: 0 };
    edges.sort(function (x, y) { return x - y; });
    var lengthM = Math.round(edges[edges.length - 1] * 10) / 10;
    var widthM = Math.round(edges[0] * 100) / 100;
    return { lengthM: lengthM, widthM: widthM };
  }

  function ridgeLabel_(shape, idx) {
    if (shape && shape.customLabel && String(shape.customLabel).trim()) {
      return String(shape.customLabel).trim();
    }
    var g = shape && shape.group ? String(shape.group).trim() : '';
    if (g && g !== 'default') return g + '-' + (idx + 1);
    return '畝' + (idx + 1);
  }

  function extractRidgeNo_(label, idx) {
    var m = String(label || '').match(/(\d+)/);
    return m ? m[1] : String(idx + 1);
  }

  function parseUneSimData(raw) {
    var obj = null;
    if (typeof raw === 'string') {
      var s = raw.trim();
      if (s) {
        try { obj = JSON.parse(s); } catch (e) { obj = null; }
      }
    } else if (raw && typeof raw === 'object') {
      obj = raw;
    }
    if (!obj || typeof obj !== 'object' || obj._slim) {
      return { uneSimData: obj, ridges: [] };
    }
    var polys = Array.isArray(obj.unePolygons) ? obj.unePolygons : [];
    var ridges = [];
    for (var i = 0; i < polys.length; i++) {
      var p = polys[i];
      var coords = normalizeCoords_(p && (p.coords || p.path || p.points));
      if (coords.length < 3) continue;
      var label = ridgeLabel_(p, i);
      var ridgeNo = extractRidgeNo_(label, i);
      var dims = computeRectDimensions_(coords);
      ridges.push({
        index: i,
        coords: coords,
        label: label,
        ridgeNo: ridgeNo,
        lengthM: dims.lengthM,
        widthM: dims.widthM,
        uneIndex: (p && p.uneIndex) || ('une_' + (i + 1)),
        group: (p && p.group) || 'default',
        customLabel: (p && p.customLabel) || ''
      });
    }
    return { uneSimData: obj, ridges: ridges };
  }

  async function loadFieldRidges(fieldId, fallbackField) {
    var id = String(fieldId || '').trim();
    if (!id) return { uneSimData: null, ridges: [], historyItem: null };
    if (typeof global.callGAS === 'function') {
      try {
        var hist = await global.callGAS('getPolygonDrawingHistory', { id: id });
        var list = Array.isArray(hist) ? hist : (hist && Array.isArray(hist.history) ? hist.history : []);
        if (list.length) {
          var latest = list[0];
          var parsed = parseUneSimData(latest && latest.data);
          if (parsed.ridges.length || parsed.uneSimData) {
            return { uneSimData: parsed.uneSimData, ridges: parsed.ridges, historyItem: latest };
          }
        }
      } catch (e) {}
    }
    if (fallbackField && fallbackField.uneSimData) {
      var fb = parseUneSimData(fallbackField.uneSimData);
      return { uneSimData: fb.uneSimData, ridges: fb.ridges, historyItem: null };
    }
    return { uneSimData: null, ridges: [], historyItem: null };
  }

  function defaultAngle(fieldCoords) {
    var coords = normalizeCoords_(fieldCoords);
    if (coords.length < 2) return 0;
    var bestLen = -1;
    var bestDeg = 0;
    for (var i = 0; i < coords.length; i++) {
      var a = coords[i];
      var b = coords[(i + 1) % coords.length];
      var d = haversineM_(a, b);
      if (d > bestLen) {
        bestLen = d;
        bestDeg = bearingDeg_(a, b);
      }
    }
    var norm = ((bestDeg % 180) + 180) % 180;
    return Math.round(norm);
  }

  function generateRidges(fieldCoords, opts) {
    var turf = global.turf;
    if (!turf) throw new Error('Turf.js が読み込まれていません');
    var coords = normalizeCoords_(fieldCoords);
    if (coords.length < 3) return [];

    var o = opts || {};
    var angle = isFinite(Number(o.angle)) ? Number(o.angle) : defaultAngle(coords);
    var pitchCm = Math.max(40, Math.min(400, Number(o.pitchCm) || 150));
    var marginSideCm = Math.max(0, Math.min(500, isFinite(Number(o.marginSideCm)) ? Number(o.marginSideCm) : 50));
    var marginEndCm = Math.max(0, Math.min(1000, isFinite(Number(o.marginEndCm)) ? Number(o.marginEndCm) : 200));
    var ridgeRatio = Math.max(0.3, Math.min(0.95, Number(o.ridgeRatio) || 0.8));

    var pitchM = pitchCm / 100;
    var marginSideM = marginSideCm / 100;
    var marginEndM = marginEndCm / 100;
    var ridgeWidthM = pitchM * ridgeRatio;
    var halfW = ridgeWidthM / 2;

    var ring = coords.map(function (c) { return [c.lng, c.lat]; });
    var first = ring[0];
    var last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]]);
    var poly = turf.polygon([ring]);
    var center = turf.centroid(poly);
    var origin = center.geometry.coordinates;

    var cosLat = Math.cos(origin[1] * Math.PI / 180);
    var mPerDegLat = 111320;
    var mPerDegLng = 111320 * cosLat;

    var rad = angle * Math.PI / 180;
    // Unit vectors in local meters (east, north):
    // dir = (sin(angle), cos(angle)), perp = (cos(angle), -sin(angle))
    var dirE = Math.sin(rad);
    var dirN = Math.cos(rad);
    var perpE = Math.cos(rad);
    var perpN = -Math.sin(rad);

    var minPerp = Infinity, maxPerp = -Infinity;
    var minAlong = Infinity, maxAlong = -Infinity;
    for (var i = 0; i < coords.length; i++) {
      var eM = (coords[i].lng - origin[0]) * mPerDegLng;
      var nM = (coords[i].lat - origin[1]) * mPerDegLat;
      var pVal = eM * perpE + nM * perpN;
      var aVal = eM * dirE + nM * dirN;
      if (pVal < minPerp) minPerp = pVal;
      if (pVal > maxPerp) maxPerp = pVal;
      if (aVal < minAlong) minAlong = aVal;
      if (aVal > maxAlong) maxAlong = aVal;
    }

    var usableW = (maxPerp - minPerp) - 2 * marginSideM;
    if (usableW < pitchM * 0.5) return [];

    var count = Math.floor(usableW / pitchM);
    if (count < 1) count = 1;
    var startPerp = minPerp + marginSideM + (usableW - (count - 1) * pitchM) / 2;
    var spanHalf = (maxAlong - minAlong) / 2 + 50;
    var midAlong = (minAlong + maxAlong) / 2;

    var ridges = [];
    for (var idx = 0; idx < count; idx++) {
      var perpOff = startPerp + idx * pitchM;
      var p1E = perpOff * perpE + (midAlong - spanHalf) * dirE;
      var p1N = perpOff * perpN + (midAlong - spanHalf) * dirN;
      var p2E = perpOff * perpE + (midAlong + spanHalf) * dirE;
      var p2N = perpOff * perpN + (midAlong + spanHalf) * dirN;

      var line = turf.lineString([
        [origin[0] + p1E / mPerDegLng, origin[1] + p1N / mPerDegLat],
        [origin[0] + p2E / mPerDegLng, origin[1] + p2N / mPerDegLat]
      ]);

      var split;
      try {
        split = turf.lineSplit(line, poly);
      } catch (e) {
        continue;
      }
      var segs = (split && split.features) || [];
      for (var s = 0; s < segs.length; s++) {
        var seg = segs[s];
        var segLen = turf.length(seg, { units: 'meters' });
        if (segLen < 3 + 2 * marginEndM) continue;
        var midPt = turf.along(seg, segLen / 2, { units: 'meters' });
        if (!turf.booleanPointInPolygon(midPt, poly)) continue;

        var startPt = turf.along(seg, marginEndM, { units: 'meters' }).geometry.coordinates;
        var endPt = turf.along(seg, segLen - marginEndM, { units: 'meters' }).geometry.coordinates;
        var trimmedLen = segLen - 2 * marginEndM;
        if (trimmedLen < 3) continue;

        var c1 = turf.destination(startPt, halfW, angle - 90, { units: 'meters' }).geometry.coordinates;
        var c2 = turf.destination(endPt, halfW, angle - 90, { units: 'meters' }).geometry.coordinates;
        var c3 = turf.destination(endPt, halfW, angle + 90, { units: 'meters' }).geometry.coordinates;
        var c4 = turf.destination(startPt, halfW, angle + 90, { units: 'meters' }).geometry.coordinates;

        var rect = [
          { lat: c1[1], lng: c1[0] },
          { lat: c2[1], lng: c2[0] },
          { lat: c3[1], lng: c3[0] },
          { lat: c4[1], lng: c4[0] }
        ];
        var n = ridges.length + 1;
        ridges.push({
          index: ridges.length,
          coords: rect,
          label: '畝' + n,
          ridgeNo: String(n),
          lengthM: Math.round(trimmedLen * 10) / 10,
          widthM: Math.round(ridgeWidthM * 100) / 100,
          uneIndex: 'une_' + n,
          group: 'default',
          customLabel: ''
        });
      }
    }
    return ridges;
  }

  function buildUneSimData(prev, ridges, opts) {
    var base = (prev && typeof prev === 'object' && !prev._slim) ? prev : {};
    var o = opts || {};
    var pitchCm = Number(o.pitchCm) || Number(base.width) || 150;
    var ridgeRatio = Number(o.ridgeRatio) || 0.8;
    var bedTopWidth = Math.round(pitchCm * ridgeRatio);
    var aisleWidth = Math.max(10, pitchCm - bedTopWidth);
    var unePolygons = (ridges || []).map(function (r, i) {
      return {
        coords: r.coords,
        group: r.group || 'default',
        customLabel: r.customLabel || '',
        uneIndex: r.uneIndex || ('une_' + (i + 1))
      };
    });
    return {
      angle: isFinite(Number(o.angle)) ? Number(o.angle) : (Number(base.angle) || 0),
      width: pitchCm,
      bedTopWidth: bedTopWidth,
      aisleWidth: aisleWidth,
      ridgeGapRatio: Math.round((1 - ridgeRatio) * 100) / 100,
      uneCount: unePolygons.length,
      marginSide: isFinite(Number(o.marginSideCm)) ? Number(o.marginSideCm) : (Number(base.marginSide) || 50),
      marginEnd: isFinite(Number(o.marginEndCm)) ? Number(o.marginEndCm) : (Number(base.marginEnd) || 200),
      pins: Array.isArray(base.pins) ? base.pins : [],
      nakamichiLines: Array.isArray(base.nakamichiLines) ? base.nakamichiLines : [],
      drainageLines: Array.isArray(base.drainageLines) ? base.drainageLines : [],
      customShapes: Array.isArray(base.customShapes) ? base.customShapes : [],
      unePolygons: unePolygons,
      frontBaseline: base.frontBaseline || null,
      frontEdgeIndexes: Array.isArray(base.frontEdgeIndexes) ? base.frontEdgeIndexes : [],
      pinNumFontSize: base.pinNumFontSize || 12,
      drawingName: o.drawingName || 'JMGuide自動生成',
      drawingCrops: Array.isArray(base.drawingCrops) ? base.drawingCrops : [],
      plantingConfig: base.plantingConfig || null,
      plantingSummary: base.plantingSummary || null,
      fertilizerConfig: base.fertilizerConfig || null,
      fertilizerSummary: base.fertilizerSummary || null
    };
  }

  global.JmRidgeCad = {
    ensureTurf: ensureTurf,
    parseUneSimData: parseUneSimData,
    loadFieldRidges: loadFieldRidges,
    defaultAngle: defaultAngle,
    generateRidges: generateRidges,
    buildUneSimData: buildUneSimData
  };
})(window);
