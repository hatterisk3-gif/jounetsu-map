(function (global) {
  'use strict';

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

  async function loadFieldRidges(fieldId, fallbackField, opts) {
    var id = String(fieldId || '').trim();
    if (!id) return { uneSimData: null, ridges: [], historyItem: null };
    if (opts && opts.preferLocal && fallbackField && fallbackField.uneSimData) {
      var localParsed = parseUneSimData(fallbackField.uneSimData);
      if (localParsed.uneSimData && !localParsed.uneSimData._slim) {
        return { uneSimData: localParsed.uneSimData, ridges: localParsed.ridges, historyItem: null };
      }
    }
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

  global.JmRidgeCad = {
    parseUneSimData: parseUneSimData,
    loadFieldRidges: loadFieldRidges
  };
})(window);
