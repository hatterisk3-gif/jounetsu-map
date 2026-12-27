(function (global) {
  var SIGN_FUNCTION = '拠点';

  function isLocationPinSign_(signFunction) {
    return String(signFunction || '').trim() === SIGN_FUNCTION;
  }

  function zoomNum_(zoom) {
    var z = Number(zoom);
    return isFinite(z) ? z : 15;
  }

  function glowScaleForZoom_(zoom) {
    var z = zoomNum_(zoom);
    if (z >= 16) return 1;
    if (z >= 13) return 1.15;
    if (z >= 10) return 1.35;
    return 1.6;
  }

  function iconPxForZoom_(zoom) {
    var z = zoomNum_(zoom);
    if (z >= 16) return 32;
    if (z >= 13) return 38;
    if (z >= 10) return 46;
    return 56;
  }

  function locationPinLabelConfig_(name, zoom) {
    var z = zoomNum_(zoom);
    var font = z >= 16 ? '13px' : (z >= 12 ? '14px' : '15px');
    return {
      text: String(name || '拠点'),
      color: '#3E2723',
      fontSize: font,
      fontWeight: 'bold',
      className: 'location-pin-label'
    };
  }

  function locationPinMarkerIcon_(zoom) {
    var px = iconPxForZoom_(zoom);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
      '<defs><radialGradient id="lg" cx="50%" cy="50%" r="50%">' +
      '<stop offset="0%" stop-color="#FFEB3B" stop-opacity="0.95"/>' +
      '<stop offset="42%" stop-color="#FFEB3B" stop-opacity="0.55"/>' +
      '<stop offset="100%" stop-color="#FFEB3B" stop-opacity="0"/>' +
      '</radialGradient></defs>' +
      '<circle cx="32" cy="32" r="30" fill="url(#lg)"/>' +
      '<circle cx="32" cy="32" r="13" fill="#FFEB3B" stroke="#F57F17" stroke-width="4"/>' +
      '<circle cx="32" cy="32" r="5" fill="#FFFDE7"/>' +
      '</svg>';
    return {
      url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
      scaledSize: new google.maps.Size(px, px),
      anchor: new google.maps.Point(px / 2, px / 2),
      labelOrigin: new google.maps.Point(px / 2, px + 8)
    };
  }

  function ensureGlowClass_() {
    if (global.LocationPinGlowOverlay_) return global.LocationPinGlowOverlay_;
    global.LocationPinGlowOverlay_ = class LocationPinGlowOverlay extends google.maps.OverlayView {
      constructor(position) {
        super();
        this.position = position;
        this.div = null;
      }
      onAdd() {
        var div = document.createElement('div');
        div.className = 'location-pin-glow';
        div.innerHTML = '<span class="location-pin-ring"></span><span class="location-pin-ring delay"></span>';
        this.div = div;
        var panes = this.getPanes();
        var pane = panes && (panes.overlayLayer || panes.overlayMouseTarget);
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
      setPosition(pos) {
        this.position = pos;
        this.draw();
      }
    };
    return global.LocationPinGlowOverlay_;
  }

  function attachLocationPinGlow_(marker) {
    if (!marker || marker._locationGlow) return marker;
    if (typeof google === 'undefined' || !google.maps || typeof google.maps.OverlayView !== 'function') return marker;
    var Glow = ensureGlowClass_();
    var glow = new Glow(marker.getPosition());
    glow.setMap(marker.getMap());
    var origSetMap = marker.setMap.bind(marker);
    marker.setMap = function (nextMap) {
      origSetMap(nextMap);
      try { glow.setMap(nextMap); } catch (e) {}
    };
    google.maps.event.addListener(marker, 'position_changed', function () {
      try { glow.setPosition(marker.getPosition()); } catch (e) {}
    });
    marker._locationGlow = glow;
    return marker;
  }

  function syncLocationPinGlowScale_(map) {
    var z = map && typeof map.getZoom === 'function' ? map.getZoom() : 15;
    document.documentElement.style.setProperty('--location-pin-scale', String(glowScaleForZoom_(z)));
  }

  function refreshLocationPinMarker_(marker, name, zoom) {
    if (!marker) return;
    try { marker.setVisible(true); } catch (e) {}
    try { marker.setZIndex(1200); } catch (e) {}
    try { marker.setLabel(locationPinLabelConfig_(name, zoom)); } catch (e) {}
    try { marker.setIcon(locationPinMarkerIcon_(zoom)); } catch (e) {}
  }

  var PLACE_PIN_SIGN_FUNCTION = '地点';

  function isPlacePinSign_(signFunction) {
    return String(signFunction || '').trim() === PLACE_PIN_SIGN_FUNCTION;
  }

  function placePinKindMeta_(kindOrColor) {
    var raw = String(kindOrColor || '').trim();
    var ship = raw === 'ship' || raw === '出荷先' || raw === '出荷先店舗' || raw.indexOf('出荷') >= 0 || raw.indexOf('🏪') >= 0;
    if (ship) {
      return { kind: 'ship', label: '出荷先', emoji: '🏪', fill: '#1565C0', ink: '#0D47A1' };
    }
    return { kind: 'use', label: '利用場所', emoji: '📌', fill: '#00897B', ink: '#00695C' };
  }

  function resolvePlacePinMeta_(signFunction, color, placeKind) {
    if (placeKind) return placePinKindMeta_(placeKind);
    if (color) return placePinKindMeta_(color);
    return placePinKindMeta_('use');
  }

  function placeIconPxForZoom_(zoom) {
    var z = zoomNum_(zoom);
    if (z >= 16) return 40;
    if (z >= 13) return 34;
    return 28;
  }

  function placePinLabelConfig_(name, zoom, metaOrKind) {
    var meta = (metaOrKind && metaOrKind.kind) ? metaOrKind : placePinKindMeta_(metaOrKind);
    var z = zoomNum_(zoom);
    var font = z >= 16 ? '12px' : (z >= 12 ? '14px' : '16px');
    return {
      text: String(name || meta.label),
      color: meta.ink,
      fontSize: font,
      fontWeight: 'bold',
      className: 'place-pin-label ' + (meta.kind === 'ship' ? 'place-pin-ship' : 'place-pin-use')
    };
  }

  function placePinMarkerIcon_(zoom, signFunction, color, placeKind) {
    var meta = resolvePlacePinMeta_(signFunction, color, placeKind);
    var px = placeIconPxForZoom_(zoom);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
      '<path d="M32 4c-12.2 0-22 9.6-22 21.4C10 42 32 60 32 60s22-18 22-34.6C54 13.6 44.2 4 32 4z" fill="' + meta.fill + '" stroke="#ffffff" stroke-width="3"/>' +
      '<circle cx="32" cy="25" r="8" fill="#ffffff"/>' +
      '</svg>';
    var tip = px * (60 / 64);
    return {
      url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
      scaledSize: new google.maps.Size(px, px),
      anchor: new google.maps.Point(px / 2, tip),
      labelOrigin: new google.maps.Point(px / 2, px + 6)
    };
  }

  function refreshPlacePinMarker_(marker, name, zoom, signFunction, color, placeKind) {
    if (!marker) return;
    var meta = resolvePlacePinMeta_(signFunction, color, placeKind);
    try { marker.setVisible(true); } catch (e) {}
    try { marker.setZIndex(1100); } catch (e) {}
    try { marker.setLabel(placePinLabelConfig_(name, zoom, meta)); } catch (e) {}
    try { marker.setIcon(placePinMarkerIcon_(zoom, signFunction, color, placeKind)); } catch (e) {}
  }

  global.LOCATION_PIN_SIGN_FUNCTION = SIGN_FUNCTION;
  global.PLACE_PIN_SIGN_FUNCTION = PLACE_PIN_SIGN_FUNCTION;
  global.isLocationPinSign_ = isLocationPinSign_;
  global.isPlacePinSign_ = isPlacePinSign_;
  global.placePinKindMeta_ = placePinKindMeta_;
  global.locationPinLabelConfig_ = locationPinLabelConfig_;
  global.locationPinMarkerIcon_ = locationPinMarkerIcon_;
  global.placePinLabelConfig_ = placePinLabelConfig_;
  global.placePinMarkerIcon_ = placePinMarkerIcon_;
  global.attachLocationPinGlow_ = attachLocationPinGlow_;
  global.syncLocationPinGlowScale_ = syncLocationPinGlowScale_;
  global.refreshLocationPinMarker_ = refreshLocationPinMarker_;
  global.refreshPlacePinMarker_ = refreshPlacePinMarker_;

  // ==========================================
  // 🪧 SignGroup: 大看板・小看板グループ機能
  // ==========================================
  var SignGroup = {
    expandedParentId: null,
    connectorLines: [],

    getPolys: function (optPolys) {
      if (optPolys && typeof optPolys === 'object') return optPolys;
      if (typeof global.loadedPolygons === 'object' && global.loadedPolygons) return global.loadedPolygons;
      return {};
    },

    isSignMarker: function (p) {
      if (!p || !p.isMarker) return false;
      if (typeof global.isLocationPinSign_ === 'function' && global.isLocationPinSign_(p.signFunction)) return false;
      if (typeof global.isPlacePinSign_ === 'function' && global.isPlacePinSign_(p.signFunction)) return false;
      return true;
    },

    getParentId: function (p, optPolys) {
      if (!p || !p.parentSignId) return '';
      var pid = String(p.parentSignId).trim();
      if (!pid || pid === String(p.id)) return '';
      return pid;
    },

    isChildSign: function (p, optPolys) {
      return !!SignGroup.getParentId(p, optPolys);
    },

    getChildren: function (parentId, optPolys) {
      if (!parentId) return [];
      var pid = String(parentId).trim();
      var polys = SignGroup.getPolys(optPolys);
      var children = [];
      for (var id in polys) {
        var p = polys[id];
        if (p && p.isMarker && String(p.parentSignId || '').trim() === pid && String(p.id) !== pid) {
          children.push(p);
        }
      }
      return children;
    },

    isParentSign: function (p, optPolys) {
      if (!p || !p.id) return false;
      if (typeof global.isPlacePinSign_ === 'function' && global.isPlacePinSign_(p.signFunction)) return false;
      if (typeof global.isLocationPinSign_ === 'function' && global.isLocationPinSign_(p.signFunction)) return false;
      if (p.isParentSign === true || p.isParent === true) return true;
      if (String(p.signFunction || '').trim() === '大看板') return true;
      var polys = SignGroup.getPolys(optPolys);
      var children = SignGroup.getChildren(p.id, polys);
      return children.length > 0;
    },

    getCandidateParents: function (excludeId, optPolys) {
      var polys = SignGroup.getPolys(optPolys);
      var eid = excludeId ? String(excludeId).trim() : '';
      var list = [];
      for (var id in polys) {
        var p = polys[id];
        if (!p || !p.isMarker) continue;
        if (eid && String(p.id) === eid) continue;
        if (typeof global.isLocationPinSign_ === 'function' && global.isLocationPinSign_(p.signFunction)) continue;
        if (typeof global.isPlacePinSign_ === 'function' && global.isPlacePinSign_(p.signFunction)) continue;
        if (SignGroup.isChildSign(p, polys)) continue;
        list.push({ id: String(p.id), name: String(p.name || '看板 ' + p.id) });
      }
      return list;
    },

    /** 大看板に束ねられる候補（他の親の小看板・別の大看板は除外） */
    getCandidateChildren: function (parentId, optPolys) {
      var polys = SignGroup.getPolys(optPolys);
      var pid = parentId ? String(parentId).trim() : '';
      var list = [];
      for (var id in polys) {
        var p = polys[id];
        if (!p || !p.isMarker) continue;
        if (pid && String(p.id) === pid) continue;
        if (typeof global.isLocationPinSign_ === 'function' && global.isLocationPinSign_(p.signFunction)) continue;
        if (typeof global.isPlacePinSign_ === 'function' && global.isPlacePinSign_(p.signFunction)) continue;
        var existingParent = SignGroup.getParentId(p, polys);
        if (existingParent && existingParent !== pid) continue;
        if (SignGroup.isParentSign(p, polys)) continue;
        list.push({ id: String(p.id), name: String(p.name || '看板 ' + p.id) });
      }
      list.sort(function (a, b) {
        return String(a.name).localeCompare(String(b.name), 'ja');
      });
      return list;
    },

    getExpandedParentId: function () {
      return SignGroup.expandedParentId;
    },

    isExpandedParent: function (id) {
      return !!id && String(id) === String(SignGroup.expandedParentId);
    },

    isChildOfExpanded: function (p, optPolys) {
      if (!SignGroup.expandedParentId) return false;
      var pid = SignGroup.getParentId(p, optPolys);
      return !!pid && pid === String(SignGroup.expandedParentId);
    },

    clearConnectorLines: function () {
      if (Array.isArray(SignGroup.connectorLines)) {
        SignGroup.connectorLines.forEach(function (line) {
          try { line.setMap(null); } catch (e) {}
        });
      }
      SignGroup.connectorLines = [];
    },

    drawConnectorLines: function (map, parentPoly, children) {
      SignGroup.clearConnectorLines();
      if (!map || !parentPoly || !children || !children.length || typeof google === 'undefined' || !google.maps) return;
      var parentPos = null;
      if (parentPoly.marker && typeof parentPoly.marker.getPosition === 'function') {
        parentPos = parentPoly.marker.getPosition();
      } else if (Array.isArray(parentPoly.coords) && parentPoly.coords[0]) {
        var c = parentPoly.coords[0];
        parentPos = new google.maps.LatLng(
          typeof c.lat === 'function' ? c.lat() : parseFloat(c.lat),
          typeof c.lng === 'function' ? c.lng() : parseFloat(c.lng)
        );
      }
      if (!parentPos) return;

      var lineSymbol = {
        path: 'M 0,-1 0,1',
        strokeOpacity: 1,
        scale: 3
      };

      children.forEach(function (ch) {
        var childPos = null;
        if (ch.marker && typeof ch.marker.getPosition === 'function') {
          childPos = ch.marker.getPosition();
        } else if (Array.isArray(ch.coords) && ch.coords[0]) {
          var chC = ch.coords[0];
          childPos = new google.maps.LatLng(
            typeof chC.lat === 'function' ? chC.lat() : parseFloat(chC.lat),
            typeof chC.lng === 'function' ? chC.lng() : parseFloat(chC.lng)
          );
        }
        if (!childPos) return;

        var line = new google.maps.Polyline({
          path: [parentPos, childPos],
          strokeColor: '#7B1FA2',
          strokeOpacity: 0,
          icons: [{
            icon: lineSymbol,
            offset: '0',
            repeat: '10px'
          }],
          zIndex: 800,
          map: map,
          clickable: false
        });
        SignGroup.connectorLines.push(line);
      });
    },

    expand: function (parentId, map, optPolys, onRefresh) {
      if (!parentId) return;
      var polys = SignGroup.getPolys(optPolys);
      var parentPoly = polys[parentId];
      if (!parentPoly) return;

      SignGroup.expandedParentId = String(parentId);
      var children = SignGroup.getChildren(parentId, polys);

      var activeMap = map || (parentPoly.marker && parentPoly.marker.getMap()) || (typeof global.map !== 'undefined' ? global.map : null);
      if (activeMap) {
        SignGroup.drawConnectorLines(activeMap, parentPoly, children);
      }

      if (typeof onRefresh === 'function') {
        onRefresh();
      } else {
        SignGroup.refreshMarkers(optPolys);
      }
    },

    collapse: function (map, optPolys, onRefresh) {
      if (!SignGroup.expandedParentId) return;
      SignGroup.expandedParentId = null;
      SignGroup.clearConnectorLines();

      if (typeof onRefresh === 'function') {
        onRefresh();
      } else {
        SignGroup.refreshMarkers(optPolys);
      }
    },

    refreshMarkers: function (optPolys) {
      if (typeof global.updateMarkersVisibility === 'function') {
        global.updateMarkersVisibility();
      }
      // 管理画面の updateAdminMapVisuals は「看板リンク選択中」専用（非選択時は薄くしてしまう）
      if (global.isAdminMapSelecting && typeof global.updateAdminMapVisuals === 'function') {
        global.updateAdminMapVisuals();
      } else if (typeof google !== 'undefined' && google.maps && global.map) {
        try { google.maps.event.trigger(global.map, 'zoom_changed'); } catch (eZoom) {}
      }
      if (typeof global.updateMapVisuals === 'function') {
        global.updateMapVisuals();
      }
      if (typeof global.updateMapSelectVisuals === 'function') {
        global.updateMapSelectVisuals();
      }
    },

    // 互換エイリアス（古い呼び出し側が SignGroup.refresh を使う場合）
    refresh: function (optPolys) {
      return SignGroup.refreshMarkers(optPolys);
    },

    buildSignMarkerIcon: function (p, opts) {
      opts = opts || {};
      var isParent = opts.isParent !== undefined ? opts.isParent : SignGroup.isParentSign(p, opts.polys);
      var isExpandedParent = opts.isExpandedParent !== undefined ? opts.isExpandedParent : SignGroup.isExpandedParent(p.id);
      var isExpandedChild = opts.isExpandedChild !== undefined ? opts.isExpandedChild : SignGroup.isChildOfExpanded(p, opts.polys);
      var isSelected = !!opts.isSelected;
      var icon = p.color || '🪧';
      var name = String(p.name || '');
      if ((name.indexOf('排水口') >= 0 || name.indexOf('水落口') >= 0) && (!icon || icon === '🕳️')) {
        icon = '🚩';
      }

      if (isSelected) {
        if (isParent) {
          var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="46" height="46" viewBox="0 0 46 46">' +
            '<circle cx="23" cy="23" r="21" fill="#FF9800" fill-opacity="0.45" stroke="#E65100" stroke-width="2.5"/>' +
            '<circle cx="23" cy="23" r="16.5" fill="#FFF3E0" stroke="#E65100" stroke-width="2.5"/>' +
            '<rect x="25" y="1" width="18" height="15" rx="7.5" fill="#6A1B9A" stroke="#FFFFFF" stroke-width="1.5"/>' +
            '<text x="34" y="11.5" text-anchor="middle" font-size="9" fill="#FFF" font-weight="bold">大</text>' +
            '<text x="23" y="29.5" text-anchor="middle" font-size="20">' + icon + '</text>' +
            '</svg>';
          return {
            url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
            scaledSize: new google.maps.Size(46, 46),
            anchor: new google.maps.Point(23, 23),
            labelOrigin: new google.maps.Point(23, 50)
          };
        } else if (isExpandedChild) {
          var childSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">' +
            '<circle cx="20" cy="20" r="18.5" fill="#FF9800" fill-opacity="0.45" stroke="#E65100" stroke-width="2"/>' +
            '<circle cx="20" cy="20" r="14.5" fill="#FFF8E1" stroke="#F57C00" stroke-width="2"/>' +
            '<rect x="22" y="1" width="16" height="13" rx="6.5" fill="#FB8C00" stroke="#FFFFFF" stroke-width="1"/>' +
            '<text x="30" y="10" text-anchor="middle" font-size="8" fill="#FFF" font-weight="bold">小</text>' +
            '<text x="20" y="26.5" text-anchor="middle" font-size="18">' + icon + '</text>' +
            '</svg>';
          return {
            url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(childSvg),
            scaledSize: new google.maps.Size(40, 40),
            anchor: new google.maps.Point(20, 20),
            labelOrigin: new google.maps.Point(20, 44)
          };
        } else {
          var highlightSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">' +
            '<circle cx="20" cy="20" r="18.5" fill="#FF9800" fill-opacity="0.38" stroke="#F57C00" stroke-width="1.5"/>' +
            '<circle cx="20" cy="20" r="14.5" fill="#FFF3E0" stroke="#E65100" stroke-width="2.5"/>' +
            '<text x="20" y="27" text-anchor="middle" font-size="20">' + icon + '</text>' +
            '</svg>';
          return {
            url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(highlightSvg),
            scaledSize: new google.maps.Size(40, 40),
            anchor: new google.maps.Point(20, 20),
            labelOrigin: new google.maps.Point(20, 44)
          };
        }
      }

      if (isParent) {
        var childCount = SignGroup.getChildren(p.id, opts.polys).length;
        var badgeText = childCount > 9 ? '9+' : String(childCount);
        var ringStroke = isExpandedParent ? '#7B1FA2' : '#8E24AA';
        var ringFill = isExpandedParent ? '#EDE7F6' : '#F3E5F5';
        var glow = isExpandedParent ? '<circle cx="20" cy="20" r="19" fill="#9C27B0" fill-opacity="0.28" stroke="#AB47BC" stroke-width="1.5"/>' : '';

        var parentSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">' +
          glow +
          '<circle cx="20" cy="20" r="16.5" fill="' + ringFill + '" stroke="' + ringStroke + '" stroke-width="2.5"/>' +
          '<text x="18" y="27" text-anchor="middle" font-size="20">' + icon + '</text>' +
          '<circle cx="31" cy="9" r="8" fill="#6A1B9A" stroke="#FFFFFF" stroke-width="1.5"/>' +
          '<text x="31" y="12" text-anchor="middle" font-size="9" fill="#FFFFFF" font-weight="bold">' + badgeText + '</text>' +
          '</svg>';

        return {
          url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(parentSvg),
          scaledSize: new google.maps.Size(40, 40),
          anchor: new google.maps.Point(20, 20),
          labelOrigin: new google.maps.Point(20, 44)
        };
      }

      if (isExpandedChild) {
        var childSvgNormal = '<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34">' +
          '<circle cx="17" cy="17" r="15.5" fill="#FFF3E0" stroke="#FF9800" stroke-width="2.5"/>' +
          '<circle cx="17" cy="17" r="12" fill="#FFFFFF" stroke="#FB8C00" stroke-width="1"/>' +
          '<text x="17" y="23" text-anchor="middle" font-size="16">' + icon + '</text>' +
          '<circle cx="26" cy="7" r="6" fill="#EF6C00" stroke="#FFFFFF" stroke-width="1"/>' +
          '<text x="26" y="9.5" text-anchor="middle" font-size="7" fill="#FFFFFF" font-weight="bold">小</text>' +
          '</svg>';

        return {
          url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(childSvgNormal),
          scaledSize: new google.maps.Size(34, 34),
          anchor: new google.maps.Point(17, 17),
          labelOrigin: new google.maps.Point(17, 36)
        };
      }

      var normalSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26"><text x="13" y="20" text-anchor="middle" font-size="20">' + icon + '</text></svg>';
      return {
        url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(normalSvg),
        scaledSize: new google.maps.Size(26, 26),
        anchor: new google.maps.Point(13, 13),
        labelOrigin: new google.maps.Point(13, 30)
      };
    },

    buildSignLabelConfig: function (p, opts) {
      opts = opts || {};
      var isParent = opts.isParent !== undefined ? opts.isParent : SignGroup.isParentSign(p, opts.polys);
      var isExpandedParent = opts.isExpandedParent !== undefined ? opts.isExpandedParent : SignGroup.isExpandedParent(p.id);
      var isExpandedChild = opts.isExpandedChild !== undefined ? opts.isExpandedChild : SignGroup.isChildOfExpanded(p, opts.polys);
      var name = String(p.name || '');

      if (isParent) {
        var cls = isExpandedParent ? 'signboard-label sign-parent-label sign-parent-expanded' : 'signboard-label sign-parent-label';
        return {
          text: '🪧 ' + name,
          color: '#4A148C',
          fontSize: '13px',
          fontWeight: 'bold',
          className: cls
        };
      }
      if (isExpandedChild) {
        return {
          text: '↳ ' + name,
          color: '#E65100',
          fontSize: '12px',
          fontWeight: 'bold',
          className: 'signboard-label sign-child-expanded'
        };
      }
      return {
        text: name,
        color: '#333',
        fontSize: '13px',
        fontWeight: 'bold',
        className: 'signboard-label'
      };
    },

    formatRecordPlaceLabel: function (selectedIds, polys) {
      polys = SignGroup.getPolys(polys);
      var ids = (selectedIds || []).map(String);
      if (!ids.length) return '';

      var fieldNames = [];
      var signIds = [];
      ids.forEach(function (id) {
        var p = polys[id];
        if (!p) return;
        if (!p.isMarker) {
          fieldNames.push(p.name || id);
        } else {
          signIds.push(id);
        }
      });

      if (!signIds.length) {
        return fieldNames.join(', ');
      }

      var signGroups = {};
      var standalone = [];

      signIds.forEach(function (sid) {
        var sp = polys[sid];
        if (!sp) return;
        var pid = SignGroup.getParentId(sp, polys);
        if (pid) {
          if (!signGroups[pid]) {
            signGroups[pid] = { parent: polys[pid] || null, children: [] };
          }
          signGroups[pid].children.push(sp);
        } else if (SignGroup.isParentSign(sp, polys)) {
          if (!signGroups[sid]) {
            signGroups[sid] = { parent: sp, children: [] };
          } else {
            signGroups[sid].parent = sp;
          }
        } else {
          standalone.push(sp);
        }
      });

      var signLabels = [];

      for (var gid in signGroups) {
        var grp = signGroups[gid];
        var parentName = grp.parent ? (grp.parent.name || gid) : ('親看板 ' + gid);
        if (grp.children && grp.children.length > 0) {
          var childNames = grp.children.map(function (c) { return c.name || c.id; }).join('・');
          signLabels.push(parentName + '（' + childNames + '）');
        } else if (grp.parent) {
          signLabels.push(parentName);
        }
      }

      standalone.forEach(function (s) {
        signLabels.push(s.name || s.id);
      });

      var allParts = fieldNames.concat(signLabels);
      return allParts.join(', ');
    }
  };

  global.SignGroup = SignGroup;

  // ==========================================
  // 🔭 ViewpointPicker: 全体引き＋視野地点ピン選択拡大
  // ==========================================
  var vpState = {
    open: false,
    map: null,
    overlays: [],
    bannerEl: null,
    prevCenter: null,
    prevZoom: null,
    userInteracted: false,
    dragListener: null,
    boundsListener: null,
    keyHandler: null,
    resizeHandler: null,
    zoomTimers: [],
    animTimers: [],
    animDragListener: null,
    animDoneCb: null,
    fitTimeout: null,
    poiBackup: null,
    onSelect: null,
    onEmptyTap: null,
    allowEmptyTap: false,
    emptyTapAction: null,
    emptyTapZoom: 17,
    mapDiv: null,
    emptyTapClickHandler: null,
    emptyTapDownHandler: null,
    emptyTapMoveHandler: null,
    emptyTapMapClickListener: null,
    emptyTapPointer: null,
    lastHandledAt: 0
  };

  function latLngFromMapContainerPixel_(map, x, y) {
    if (!map) return null;
    try {
      if (global.google && global.google.maps && typeof map.getProjection === 'function') {
        var proj = map.getProjection();
        if (proj && typeof proj.fromContainerPixelToLatLng === 'function') {
          var ll = proj.fromContainerPixelToLatLng(new global.google.maps.Point(x, y));
          if (ll) return { lat: ll.lat(), lng: ll.lng() };
        }
      }
    } catch (e) {}
    var bounds = typeof map.getBounds === 'function' ? map.getBounds() : null;
    var div = typeof map.getDiv === 'function' ? map.getDiv() : null;
    if (!bounds || !div || typeof bounds.getNorthEast !== 'function') return null;
    var ne = bounds.getNorthEast();
    var sw = bounds.getSouthWest();
    var w = div.clientWidth || div.offsetWidth || 1;
    var h = div.clientHeight || div.offsetHeight || 1;
    var lng = sw.lng() + (x / w) * (ne.lng() - sw.lng());
    var latToY = function (lat) {
      var s = Math.sin(lat * Math.PI / 180);
      var clamped = Math.max(-0.9999, Math.min(0.9999, s));
      return Math.log((1 + clamped) / (1 - clamped)) / 2;
    };
    var yNorth = latToY(ne.lat());
    var ySouth = latToY(sw.lat());
    var yMerc = yNorth + (y / h) * (ySouth - yNorth);
    var lat = Math.atan(Math.sinh(yMerc)) * 180 / Math.PI;
    if (!isFinite(lat) || !isFinite(lng)) return null;
    return { lat: lat, lng: lng };
  }

  function collectOverviewFeaturePoints_() {
    var pts = [];
    var polys = global.loadedPolygons;
    if (!polys || typeof polys !== 'object') return pts;
    Object.keys(polys).forEach(function (id) {
      var p = polys[id];
      if (!p) return;
      if (Array.isArray(p.coords) && p.coords.length) {
        p.coords.forEach(function (pt) {
          if (!pt) return;
          var lat = typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat);
          var lng = typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng);
          if (isFinite(lat) && isFinite(lng)) pts.push({ lat: lat, lng: lng });
        });
        return;
      }
      if (p.marker && typeof p.marker.getPosition === 'function') {
        try {
          var pos = p.marker.getPosition();
          if (pos) pts.push({ lat: pos.lat(), lng: pos.lng() });
        } catch (e) {}
        return;
      }
      var la = Number(p.lat);
      var ln = Number(p.lng);
      if (isFinite(la) && isFinite(ln)) pts.push({ lat: la, lng: ln });
    });
    return pts;
  }

  function escapeVpHtml_(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function vpPinSvg_() {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="44" viewBox="0 0 36 44">' +
      '<path d="M18 2C9.716 2 3 8.716 3 17c0 10.6 15 25 15 25s15-14.4 15-25C33 8.716 26.284 2 18 2z" fill="#7B1FA2" stroke="#FFFFFF" stroke-width="2.5"/>' +
      '<circle cx="18" cy="16.5" r="7.2" fill="#F3E5F5"/>' +
      '<circle cx="18" cy="16.5" r="3.4" fill="#4A148C"/>' +
      '</svg>';
  }

  function ensureViewpointPinOverlayClass_() {
    if (global.ViewpointPinOverlay_) return global.ViewpointPinOverlay_;
    global.ViewpointPinOverlay_ = class ViewpointPinOverlay extends google.maps.OverlayView {
      constructor(vp, idx, onPick, onEdit) {
        super();
        this.vp = vp;
        this.idx = idx;
        this.onPick = onPick;
        this.onEdit = typeof onEdit === 'function' ? onEdit : null;
        this.position = new google.maps.LatLng(Number(vp.lat), Number(vp.lng));
        this.div = null;
      }
      onAdd() {
        var div = document.createElement('div');
        div.className = 'viewpoint-pin-wrap';
        var labelText = String((this.vp && this.vp.name) || ('視野地点 ' + (this.idx + 1)));
        var escLabel = escapeVpHtml_(labelText);
        var delayMs = Math.min(this.idx * 40, 360);
        var editBtnHtml = this.onEdit
          ? '<button type="button" class="viewpoint-pin-edit-btn" title="視野地点を編集" aria-label="' + escLabel + 'を編集">✏️</button>'
          : '';
        div.innerHTML =
          '<div class="viewpoint-pin-ground"><span class="viewpoint-pin-pulse"></span></div>' +
          '<div class="viewpoint-pin-stack" style="animation-delay:' + delayMs + 'ms;">' +
            '<div class="viewpoint-pin-label-row">' +
              '<button type="button" class="viewpoint-pin-badge viewpoint-pin-pick" aria-label="' + escLabel + '">🔭 ' + escLabel + '</button>' +
              editBtnHtml +
            '</div>' +
            '<button type="button" class="viewpoint-pin-head-btn viewpoint-pin-pick" aria-label="' + escLabel + '">' +
              '<span class="viewpoint-pin-head" aria-hidden="true">' + vpPinSvg_() + '</span>' +
            '</button>' +
          '</div>';

        if (typeof google !== 'undefined' && google.maps && google.maps.OverlayView && typeof google.maps.OverlayView.preventMapHitsFrom === 'function') {
          try { google.maps.OverlayView.preventMapHitsFrom(div); } catch (e) {}
        }

        var self = this;
        var pickBtns = div.querySelectorAll('.viewpoint-pin-pick');
        pickBtns.forEach(function (btn) {
          ['mousedown', 'touchstart', 'pointerdown'].forEach(function (evName) {
            btn.addEventListener(evName, function (ev) {
              ev.stopPropagation();
            }, { passive: true });
          });
          btn.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            if (typeof self.onPick === 'function') {
              self.onPick(self.vp, self.idx);
            }
          });
        });

        var editBtn = div.querySelector('.viewpoint-pin-edit-btn');
        if (editBtn) {
          ['mousedown', 'touchstart', 'pointerdown'].forEach(function (evName) {
            editBtn.addEventListener(evName, function (ev) {
              ev.stopPropagation();
            }, { passive: true });
          });
          editBtn.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            if (typeof self.onEdit === 'function') {
              self.onEdit(self.vp, self.idx);
            }
          });
        }

        this.div = div;
        var panes = this.getPanes();
        var pane = panes && (panes.overlayMouseTarget || panes.floatPane);
        if (pane) pane.appendChild(div);
      }
      draw() {
        if (!this.div) return;
        var proj = this.getProjection();
        if (!proj || !this.position) return;
        var pt = proj.fromLatLngToDivPixel(this.position);
        if (!pt) return;
        this.div.style.left = Math.round(pt.x) + 'px';
        this.div.style.top = Math.round(pt.y) + 'px';
      }
      onRemove() {
        if (this.div && this.div.parentNode) {
          this.div.parentNode.removeChild(this.div);
        }
        this.div = null;
      }
    };
    return global.ViewpointPinOverlay_;
  }

  function suppressViewpointPoi_(map) {
    if (!map) return;
    if (vpState.poiBackup) {
      if (vpState.poiBackup.map === map) {
        if (vpState.poiBackup.mode === 'mapType') {
          var existingType = typeof map.getMapTypeId === 'function' ? String(map.getMapTypeId() || '') : '';
          if (existingType === 'hybrid_stretched') {
            if ((!map.mapTypes || !map.mapTypes.get('hybrid_stretched_nopoi')) && typeof global.ensureNoPoiStretchedMapType_ === 'function') {
              global.ensureNoPoiStretchedMapType_(map);
            }
            if (map.mapTypes && map.mapTypes.get('hybrid_stretched_nopoi') && typeof map.setMapTypeId === 'function') {
              try { map.setMapTypeId('hybrid_stretched_nopoi'); } catch (e) {}
            }
          }
        }
        return;
      }
      restoreViewpointPoi_();
    }

    var curType = typeof map.getMapTypeId === 'function' ? String(map.getMapTypeId() || '') : '';
    if (curType === 'hybrid_stretched') {
      if ((!map.mapTypes || !map.mapTypes.get('hybrid_stretched_nopoi')) && typeof global.ensureNoPoiStretchedMapType_ === 'function') {
        global.ensureNoPoiStretchedMapType_(map);
      }
      if (map.mapTypes && map.mapTypes.get('hybrid_stretched_nopoi')) {
        vpState.poiBackup = { map: map, mode: 'mapType', prevMapTypeId: curType };
        try { map.setMapTypeId('hybrid_stretched_nopoi'); } catch (e) {}
        return;
      }
    }
    if (curType === 'hybrid_stretched_nopoi' || curType === 'satellite_stretched' || curType === 'satellite') {
      vpState.poiBackup = { map: map, mode: 'noop', prevMapTypeId: curType };
      return;
    }

    var prevStyles = typeof map.get === 'function' ? map.get('styles') : undefined;
    var prevClickableIcons = typeof map.get === 'function' ? map.get('clickableIcons') : undefined;
    vpState.poiBackup = {
      map: map,
      mode: 'styles',
      prevStyles: Array.isArray(prevStyles) ? prevStyles.slice() : prevStyles,
      prevClickableIcons: prevClickableIcons
    };
    var baseStyles = Array.isArray(prevStyles) ? prevStyles.filter(function (s) {
      if (!s || !s.featureType) return true;
      var ft = String(s.featureType);
      return ft !== 'poi' && ft.indexOf('poi.') !== 0;
    }) : [];
    var nextStyles = baseStyles.concat([
      { featureType: 'poi', stylers: [{ visibility: 'off' }] },
      { featureType: 'poi.business', stylers: [{ visibility: 'off' }] }
    ]);
    if (typeof map.setOptions === 'function') {
      try { map.setOptions({ styles: nextStyles, clickableIcons: false }); } catch (e) {}
    }
  }

  function restoreViewpointPoi_() {
    var backup = vpState.poiBackup;
    if (!backup) return;
    vpState.poiBackup = null;
    var m = backup.map;
    if (!m) return;
    if (typeof global.syncMapLayerPoi_ === 'function' && global.syncMapLayerPoi_(m)) {
      return;
    }
    try {
      if (backup.mode === 'mapType') {
        var curType = typeof m.getMapTypeId === 'function' ? String(m.getMapTypeId() || '') : '';
        if (curType === 'hybrid_stretched_nopoi' && typeof m.setMapTypeId === 'function') {
          m.setMapTypeId(backup.prevMapTypeId || 'hybrid_stretched');
        }
      } else if (backup.mode === 'styles' && typeof m.setOptions === 'function') {
        m.setOptions({
          styles: Array.isArray(backup.prevStyles) ? backup.prevStyles : [],
          clickableIcons: backup.prevClickableIcons !== undefined ? backup.prevClickableIcons : true
        });
      }
    } catch (e) {}
  }

  function clearVpAnimTimers_(opts) {
    opts = opts || {};
    if (Array.isArray(vpState.animTimers)) {
      vpState.animTimers.forEach(function (t) { clearTimeout(t); });
    }
    vpState.animTimers = [];
    if (vpState.animDragListener && typeof google !== 'undefined' && google.maps && google.maps.event) {
      try { google.maps.event.removeListener(vpState.animDragListener); } catch (e) {}
    }
    vpState.animDragListener = null;
    var doneCb = vpState.animDoneCb;
    vpState.animDoneCb = null;
    if (!opts.keepPoiSuppressed) {
      if (typeof doneCb === 'function') {
        try { doneCb(); } catch (e) {}
      }
      if (!vpState.open && vpState.poiBackup) {
        restoreViewpointPoi_();
      }
    }
  }

  function clearVpEmptyTapHandlers_() {
    var div = vpState.mapDiv;
    if (div) {
      if (vpState.emptyTapClickHandler) {
        try { div.removeEventListener('click', vpState.emptyTapClickHandler, true); } catch (e) {}
      }
      if (vpState.emptyTapDownHandler) {
        try { div.removeEventListener('pointerdown', vpState.emptyTapDownHandler, true); } catch (e) {}
      }
      if (vpState.emptyTapMoveHandler) {
        try { div.removeEventListener('pointermove', vpState.emptyTapMoveHandler, true); } catch (e) {}
      }
    }
    if (vpState.emptyTapMapClickListener && typeof google !== 'undefined' && google.maps && google.maps.event) {
      try { google.maps.event.removeListener(vpState.emptyTapMapClickListener); } catch (e) {}
    }
    vpState.emptyTapClickHandler = null;
    vpState.emptyTapDownHandler = null;
    vpState.emptyTapMoveHandler = null;
    vpState.emptyTapMapClickListener = null;
    vpState.emptyTapPointer = null;
    vpState.mapDiv = null;
  }

  function clearVpOpenTimersAndListeners_() {
    if (Array.isArray(vpState.zoomTimers)) {
      vpState.zoomTimers.forEach(function (t) { clearTimeout(t); });
    }
    vpState.zoomTimers = [];
    if (vpState.fitTimeout) {
      clearTimeout(vpState.fitTimeout);
      vpState.fitTimeout = null;
    }
    if (typeof google !== 'undefined' && google.maps && google.maps.event) {
      if (vpState.dragListener) {
        try { google.maps.event.removeListener(vpState.dragListener); } catch (e) {}
        vpState.dragListener = null;
      }
      if (vpState.boundsListener) {
        try { google.maps.event.removeListener(vpState.boundsListener); } catch (e) {}
        vpState.boundsListener = null;
      }
    }
    if (vpState.keyHandler) {
      document.removeEventListener('keydown', vpState.keyHandler);
      vpState.keyHandler = null;
    }
    if (vpState.resizeHandler) {
      global.removeEventListener('resize', vpState.resizeHandler);
      vpState.resizeHandler = null;
    }
    clearVpEmptyTapHandlers_();
  }

  function setViewpointToggleBtnActive_(active) {
    var btn = document.getElementById('btnToggleViewpoint');
    if (!btn) return;
    if (active) btn.classList.add('viewpoint-picker-btn-active');
    else btn.classList.remove('viewpoint-picker-btn-active');
  }

  function ensureBannerEl_() {
    var banner = vpState.bannerEl || document.getElementById('viewpointPickerBanner');
    if (banner) {
      vpState.bannerEl = banner;
      return banner;
    }
    banner = document.createElement('div');
    banner.id = 'viewpointPickerBanner';
    banner.className = 'viewpoint-picker-banner';
    banner.setAttribute('role', 'status');
    banner.innerHTML =
      '<span class="viewpoint-picker-banner-text" id="viewpointPickerBannerText">🔭 ピンを押すと拡大</span>' +
      '<button type="button" class="viewpoint-picker-close" aria-label="視野地点選択を閉じる">✕ 閉じる</button>';
    var closeBtn = banner.querySelector('.viewpoint-picker-close');
    if (closeBtn) {
      ['mousedown', 'touchstart', 'pointerdown'].forEach(function (evName) {
        closeBtn.addEventListener(evName, function (ev) {
          ev.stopPropagation();
        }, { passive: true });
      });
      closeBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        ViewpointPicker.close({ restoreView: true });
      });
    }
    document.body.appendChild(banner);
    vpState.bannerEl = banner;
    return banner;
  }

  function positionBanner_() {
    var banner = vpState.bannerEl || document.getElementById('viewpointPickerBanner');
    if (!banner) return;
    var vh = global.innerHeight || document.documentElement.clientHeight || 800;
    var cp = document.querySelector('.control-panel');
    if (cp && cp.getBoundingClientRect) {
      var cs = global.getComputedStyle ? global.getComputedStyle(cp) : null;
      var rect = cp.getBoundingClientRect();
      if ((!cs || cs.display !== 'none') && rect && rect.height > 0 && rect.bottom > 0 && rect.top < vh * 0.45) {
        banner.style.top = Math.ceil(rect.bottom + 8) + 'px';
        return;
      }
    }
    banner.style.top = 'calc(12px + env(safe-area-inset-top, 0px))';
  }

  function computeOverviewPadding_() {
    var vh = global.innerHeight || document.documentElement.clientHeight || 800;
    var cpBottom = 0;
    var cp = document.querySelector('.control-panel');
    if (cp && cp.getBoundingClientRect) {
      var cpCs = global.getComputedStyle ? global.getComputedStyle(cp) : null;
      var cpRect = cp.getBoundingClientRect();
      if ((!cpCs || cpCs.display !== 'none') && cpRect && cpRect.height > 0 && cpRect.bottom > 0 && cpRect.top < vh * 0.45) {
        cpBottom = Math.ceil(cpRect.bottom);
      }
    }
    var rawTop = (cpBottom > 0 ? cpBottom : 12) + 52 + 32;
    var maxTopCap = Math.max(104, Math.min(200, Math.floor(vh * 0.35)));
    var topPad = Math.min(Math.max(104, rawTop), maxTopCap);

    var barOccupancy = 0;
    ['.mobile-bottom-bar', '#mapSelectUI'].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (!el || !el.getBoundingClientRect) return;
      var cs = global.getComputedStyle ? global.getComputedStyle(el) : null;
      if (cs && cs.display === 'none') return;
      var r = el.getBoundingClientRect();
      if (r && r.height > 0 && r.top < vh && r.bottom > 0) {
        var occ = Math.ceil(vh - r.top);
        if (occ > barOccupancy) barOccupancy = occ;
      }
    });
    var rawBottom = Math.max(110, barOccupancy + 24);
    var maxBottomCap = Math.max(110, Math.min(240, Math.floor(vh * 0.35)));
    var bottomPad = Math.min(rawBottom, maxBottomCap);

    return { top: topPad, right: 76, bottom: bottomPad, left: 44 };
  }

  function zoomOutToLatLngPoints_(map, points) {
    if (!map || !points || !points.length) return false;
    var prevZ = (vpState.prevZoom != null && isFinite(vpState.prevZoom)) ? vpState.prevZoom : null;

    if (points.length === 1) {
      var pt0 = points[0];
      var ptZ = Number(pt0.zoom) || 16;
      var curZ = prevZ != null ? prevZ : 15;
      var overviewZ = Math.max(10, Math.min(14, curZ - 2, ptZ - 2));
      map.panTo({ lat: Number(pt0.lat), lng: Number(pt0.lng) });
      map.setZoom(overviewZ);
      return true;
    }

    var bounds = new google.maps.LatLngBounds();
    var minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    points.forEach(function (v) {
      var lat = Number(v.lat);
      var lng = Number(v.lng);
      if (!isFinite(lat) || !isFinite(lng)) return;
      bounds.extend({ lat: lat, lng: lng });
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    });
    if (bounds.isEmpty()) return false;

    var latSpan = maxLat - minLat;
    var lngSpan = maxLng - minLng;
    var maxOverviewZoom = Math.max(5, Math.min(15, (prevZ != null && prevZ > 12) ? (prevZ - 1) : 15));

    if (latSpan < 0.0008 && lngSpan < 0.0008) {
      var closeOverviewZ = Math.max(11, Math.min(14, (prevZ != null ? prevZ - 2 : 14)));
      map.panTo(bounds.getCenter());
      map.setZoom(closeOverviewZ);
      return true;
    }

    var pad = computeOverviewPadding_();
    map.fitBounds(bounds, pad);

    var clampZoomIfNeeded = function () {
      if (!vpState.open || !vpState.map) return;
      try {
        var z = vpState.map.getZoom();
        if (typeof z === 'number' && isFinite(z) && z > maxOverviewZoom) {
          vpState.map.setZoom(maxOverviewZoom);
        }
      } catch (e) {}
    };

    vpState.boundsListener = google.maps.event.addListenerOnce(map, 'bounds_changed', clampZoomIfNeeded);
    vpState.fitTimeout = setTimeout(clampZoomIfNeeded, 180);
    return true;
  }

  function zoomOutToViewpoints_(map, validVps) {
    if (validVps && validVps.length && zoomOutToLatLngPoints_(map, validVps)) return;
    var featurePts = collectOverviewFeaturePoints_();
    if (featurePts.length && zoomOutToLatLngPoints_(map, featurePts)) return;
    if (!map) return;
    var prevZ = (vpState.prevZoom != null && isFinite(vpState.prevZoom))
      ? vpState.prevZoom
      : (typeof map.getZoom === 'function' ? map.getZoom() : 14);
    var overviewZ = Math.max(10, Math.min(13, (isFinite(prevZ) ? prevZ : 14) - 3));
    try { map.setZoom(overviewZ); } catch (e) {}
  }

  function triggerEmptyTap_(lat, lng) {
    if (!vpState.open || !vpState.allowEmptyTap) return false;
    var nLat = Number(lat);
    var nLng = Number(lng);
    if (!isFinite(nLat) || !isFinite(nLng)) return false;

    var mapRef = vpState.map;
    var action = vpState.emptyTapAction;
    var targetZoom = vpState.emptyTapZoom || 17;
    var cb = vpState.onEmptyTap;
    vpState.lastHandledAt = Date.now();

    if (action === 'zoom') {
      var curZ = (mapRef && typeof mapRef.getZoom === 'function' && isFinite(mapRef.getZoom())) ? mapRef.getZoom() : 0;
      var destZoom = Math.max(targetZoom, Math.min(curZ, 19));
      ViewpointPicker.close({ restoreView: false, keepPoiSuppressed: true });
      animateZoomToViewpoint_(mapRef, nLat, nLng, destZoom, function () {
        restoreViewpointPoi_();
        if (typeof cb === 'function') {
          try { cb(nLat, nLng, mapRef); } catch (e) {}
        }
      });
      return true;
    }

    ViewpointPicker.close({ restoreView: false });
    if (typeof cb === 'function') {
      try { cb(nLat, nLng, mapRef); } catch (e) {}
    }
    return true;
  }

  function bindEmptyTapHandlers_(map) {
    clearVpEmptyTapHandlers_();
    if (!vpState.allowEmptyTap) return;
    var div = typeof map.getDiv === 'function' ? map.getDiv() : null;
    if (!div) return;
    vpState.mapDiv = div;
    vpState.emptyTapPointer = null;

    vpState.emptyTapDownHandler = function (ev) {
      if (!ev) return;
      if (ev.isPrimary === false) {
        if (vpState.emptyTapPointer) vpState.emptyTapPointer.moved = true;
        return;
      }
      vpState.emptyTapPointer = {
        x: ev.clientX,
        y: ev.clientY,
        moved: false
      };
    };
    vpState.emptyTapMoveHandler = function (ev) {
      var ptr = vpState.emptyTapPointer;
      if (!ptr || !ev) return;
      if (Math.abs(ev.clientX - ptr.x) > 10 || Math.abs(ev.clientY - ptr.y) > 10) {
        ptr.moved = true;
      }
    };
    vpState.emptyTapClickHandler = function (ev) {
      if (!vpState.open || !vpState.allowEmptyTap) return;
      var ptr = vpState.emptyTapPointer;
      vpState.emptyTapPointer = null;
      if (ptr && ptr.moved) return;
      if (!ev) return;
      var target = ev.target;
      if (target && target.closest && target.closest(
        '.viewpoint-pin-wrap, .viewpoint-picker-banner, .gmnoprint, .gm-bundled-control, .gm-control-active, a, button, input, select, textarea'
      )) return;

      var rect = div.getBoundingClientRect();
      var x = ev.clientX - rect.left;
      var y = ev.clientY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
      var pos = latLngFromMapContainerPixel_(map, x, y);
      if (!pos) return;
      if (ev.preventDefault) ev.preventDefault();
      if (ev.stopPropagation) ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();

      triggerEmptyTap_(pos.lat, pos.lng);
    };

    try {
      div.addEventListener('pointerdown', vpState.emptyTapDownHandler, true);
      div.addEventListener('pointermove', vpState.emptyTapMoveHandler, true);
      div.addEventListener('click', vpState.emptyTapClickHandler, true);
    } catch (e) {}

    if (typeof google !== 'undefined' && google.maps && google.maps.event) {
      try {
        vpState.emptyTapMapClickListener = google.maps.event.addListener(map, 'click', function (e) {
          if (!vpState.open || !vpState.allowEmptyTap) return;
          if (!e || !e.latLng) return;
          if (e && typeof e.stop === 'function') {
            try { e.stop(); } catch (err) {}
          }
          triggerEmptyTap_(e.latLng.lat(), e.latLng.lng());
        });
      } catch (e) {}
    }
  }

  function animateZoomToViewpoint_(map, lat, lng, targetZoom, onDone) {
    clearVpAnimTimers_({ keepPoiSuppressed: true });
    if (!map || typeof map.panTo !== 'function') {
      if (typeof onDone === 'function') {
        try { onDone(); } catch (e) {}
      }
      return;
    }

    var curZoom = (typeof map.getZoom === 'function' && isFinite(map.getZoom())) ? map.getZoom() : targetZoom;
    map.panTo({ lat: lat, lng: lng });

    if (curZoom >= targetZoom) {
      map.setZoom(targetZoom);
      if (typeof onDone === 'function') {
        try { onDone(); } catch (e) {}
      }
      return;
    }

    vpState.animDoneCb = typeof onDone === 'function' ? onDone : null;

    vpState.animDragListener = google.maps.event.addListenerOnce(map, 'dragstart', function () {
      clearVpAnimTimers_();
    });

    var diff = targetZoom - curZoom;
    var steps = diff > 5 ? 5 : Math.max(1, Math.round(diff));
    for (var s = 1; s <= steps; s++) {
      (function (stepIdx) {
        var timer = setTimeout(function () {
          try {
            if (stepIdx < steps) {
              var nextZ = Math.round(curZoom + (diff * stepIdx) / steps);
              map.setZoom(nextZ);
            } else {
              map.setCenter({ lat: lat, lng: lng });
              map.setZoom(targetZoom);
              clearVpAnimTimers_();
            }
          } catch (e) {
            clearVpAnimTimers_();
          }
        }, 150 + (stepIdx - 1) * 105);
        vpState.animTimers.push(timer);
      })(s);
    }
  }

  var ViewpointPicker = {
    isOpen: function () {
      return !!vpState.open;
    },

    isPoiSuppressed: function () {
      return !!(vpState.open || vpState.poiBackup);
    },

    wasJustHandled: function (windowMs) {
      var ms = windowMs || 450;
      return vpState.lastHandledAt > 0 && (Date.now() - vpState.lastHandledAt) < ms;
    },

    handleEmptyTapAt: function (lat, lng) {
      return triggerEmptyTap_(lat, lng);
    },

    close: function (opts) {
      opts = opts || {};
      var mapRef = vpState.map;
      var restore = !!opts.restoreView && !vpState.userInteracted && vpState.prevCenter && mapRef;
      var prevCenter = vpState.prevCenter;
      var prevZoom = vpState.prevZoom;

      vpState.open = false;
      clearVpOpenTimersAndListeners_();

      if (Array.isArray(vpState.overlays)) {
        vpState.overlays.forEach(function (ov) {
          try { ov.setMap(null); } catch (e) {}
        });
      }
      vpState.overlays = [];

      if (vpState.bannerEl) {
        vpState.bannerEl.classList.remove('is-visible');
      }
      setViewpointToggleBtnActive_(false);

      if (!opts.keepPoiSuppressed) {
        clearVpAnimTimers_();
        restoreViewpointPoi_();
      }

      if (restore) {
        try {
          mapRef.panTo(prevCenter);
          if (prevZoom != null && isFinite(prevZoom)) {
            mapRef.setZoom(prevZoom);
          }
        } catch (e) {}
      }

      vpState.prevCenter = null;
      vpState.prevZoom = null;
      vpState.userInteracted = false;
      vpState.onSelect = null;
      vpState.onEmptyTap = null;
      vpState.allowEmptyTap = false;
      vpState.emptyTapAction = null;
      vpState.emptyTapZoom = 17;
    },

    open: function (map, viewpoints, opts) {
      opts = opts || {};
      if (!map || typeof map.setCenter !== 'function' || typeof google === 'undefined' || !google.maps) {
        if (typeof global.customAlert === 'function') global.customAlert('地図が準備できていません');
        return false;
      }

      var validVps = (Array.isArray(viewpoints) ? viewpoints : []).filter(function (v) {
        if (!v) return false;
        if (v.lat === null || v.lat === undefined || v.lat === '') return false;
        if (v.lng === null || v.lng === undefined || v.lng === '') return false;
        return isFinite(Number(v.lat)) && isFinite(Number(v.lng));
      });

      var emptyTapAction = opts.emptyTapAction === 'zoom' ? 'zoom' : null;
      var allowEmptyTap = !!opts.allowEmptyTap && (typeof opts.onEmptyTap === 'function' || emptyTapAction === 'zoom');
      if (!validVps.length && !allowEmptyTap) {
        if (typeof global.customAlert === 'function') global.customAlert('視野地点の座標が不正です');
        return false;
      }

      clearVpAnimTimers_({ keepPoiSuppressed: true });
      if (vpState.open) {
        ViewpointPicker.close({ restoreView: false, keepPoiSuppressed: true });
      }

      try {
        if (global.infoWindow && typeof global.infoWindow.close === 'function') {
          global.infoWindow.close();
        }
      } catch (e) {}

      vpState.open = true;
      vpState.map = map;
      vpState.prevCenter = typeof map.getCenter === 'function' ? map.getCenter() : null;
      vpState.prevZoom = typeof map.getZoom === 'function' ? map.getZoom() : null;
      vpState.userInteracted = false;
      vpState.onSelect = typeof opts.onSelect === 'function' ? opts.onSelect : null;
      vpState.onEmptyTap = typeof opts.onEmptyTap === 'function' ? opts.onEmptyTap : null;
      vpState.allowEmptyTap = allowEmptyTap;
      vpState.emptyTapAction = allowEmptyTap ? emptyTapAction : null;
      vpState.emptyTapZoom = (opts.emptyTapZoom != null && isFinite(Number(opts.emptyTapZoom))) ? Number(opts.emptyTapZoom) : 17;

      suppressViewpointPoi_(map);

      var PinClass = ensureViewpointPinOverlayClass_();
      var onSelectCb = vpState.onSelect;
      var onEditCb = typeof opts.onEdit === 'function' ? opts.onEdit : null;

      validVps.forEach(function (vp, idx) {
        var editHandler = onEditCb ? function (pickedVp, pickedIdx) {
          vpState.lastHandledAt = Date.now();
          ViewpointPicker.close({ restoreView: false });
          try { onEditCb(pickedVp, pickedIdx, validVps); } catch (e) {}
        } : null;
        var ov = new PinClass(vp, idx, function (pickedVp, pickedIdx) {
          vpState.lastHandledAt = Date.now();
          var lat = Number(pickedVp.lat);
          var lng = Number(pickedVp.lng);
          var zoom = Number(pickedVp.zoom) || 16;
          ViewpointPicker.close({ restoreView: false, keepPoiSuppressed: true });
          animateZoomToViewpoint_(map, lat, lng, zoom, restoreViewpointPoi_);
          if (onSelectCb) {
            try { onSelectCb(pickedVp, pickedIdx, validVps); } catch (e) {}
          }
        }, editHandler);
        ov.setMap(map);
        vpState.overlays.push(ov);
      });

      var banner = ensureBannerEl_();
      var textEl = document.getElementById('viewpointPickerBannerText');
      if (textEl) {
        if (allowEmptyTap && emptyTapAction === 'zoom') {
          textEl.textContent = validVps.length
            ? ('🔭 ピンまたは空き地タップで拡大（' + validVps.length + '地点）')
            : '🔭 地図をタップするとその場所へ拡大';
        } else if (allowEmptyTap) {
          textEl.textContent = validVps.length
            ? ('🔭 ピンで拡大 / 空き地タップで新規登録（' + validVps.length + '地点）')
            : '🔭 地図をタップして視野地点を登録';
        } else {
          textEl.textContent = '🔭 ピンを押すと拡大（' + validVps.length + '地点）';
        }
      }
      positionBanner_();
      banner.classList.add('is-visible');
      setViewpointToggleBtnActive_(true);

      vpState.dragListener = google.maps.event.addListener(map, 'dragstart', function () {
        vpState.userInteracted = true;
        if (vpState.emptyTapPointer) vpState.emptyTapPointer.moved = true;
      });
      vpState.keyHandler = function (ev) {
        if (ev && ev.key === 'Escape' && vpState.open) {
          ViewpointPicker.close({ restoreView: true });
        }
      };
      document.addEventListener('keydown', vpState.keyHandler);
      vpState.resizeHandler = positionBanner_;
      global.addEventListener('resize', vpState.resizeHandler);

      bindEmptyTapHandlers_(map);
      zoomOutToViewpoints_(map, validVps);
      return true;
    },

    toggle: function (map, viewpoints, opts) {
      if (vpState.open) {
        ViewpointPicker.close({ restoreView: true });
        return false;
      }
      return ViewpointPicker.open(map, viewpoints, opts);
    }
  };

  global.ViewpointPicker = ViewpointPicker;
})(window);

/**
 * 視野地点の地点名候補ヘルパー（schedule.js / admin.js 共通）
 * - ① 畑ポリゴン内なら圃場名、外周から nearMaxMeters(既定800m) 以内なら圃場名＋付近
 * - ② 住所の町名を抜き出した「○○町エリア」
 * - ③ 番地手前の小字・地区（番地エリア）を抜き出した「○○エリア」
 * - ④ 従来の住所＋周辺
 */
(function (global) {
  'use strict';

  function resolveDisplayLang() {
    var raw = '';
    try {
      if (global.PassionMapI18n && typeof global.PassionMapI18n.getLang === 'function') {
        raw = global.PassionMapI18n.getLang();
      }
    } catch (e) {}
    if (!raw) {
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          raw = localStorage.getItem('passionMapLang') || '';
        }
      } catch (e) {}
    }
    if (!raw) {
      try {
        if (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) {
          raw = document.documentElement.lang;
        }
      } catch (e) {}
    }
    var base = String(raw || '').trim().toLowerCase().replace(/_/g, '-').split('-')[0];
    if (base === 'fil') return 'tl';
    if (base === 'in') return 'id';
    return base || 'ja';
  }

  function mapGeocodeLang(lang) {
    var code = String(lang || '').trim().toLowerCase();
    if (code === 'zh') return 'zh-CN';
    if (code === 'tl') return 'fil';
    return code || 'ja';
  }

  function formatNearby(name, lang) {
    var trimmed = String(name || '').trim();
    if (!trimmed) return '';
    switch (lang) {
      case 'ja':
        return trimmed.endsWith('付近') ? trimmed : (trimmed + '付近');
      case 'zh':
        return /(附近|付近)$/.test(trimmed) ? trimmed : (trimmed + '附近');
      case 'en':
        return /^Near\s/i.test(trimmed) ? trimmed : ('Near ' + trimmed);
      case 'vi':
        return /^Gần\s/i.test(trimmed) ? trimmed : ('Gần ' + trimmed);
      case 'id':
        return /^Dekat\s/i.test(trimmed) ? trimmed : ('Dekat ' + trimmed);
      case 'ne':
        return trimmed.endsWith('नजिक') ? trimmed : (trimmed + ' नजिक');
      case 'my':
        return trimmed.endsWith('အနီး') ? trimmed : (trimmed + ' အနီး');
      case 'tl':
        return /^Malapit sa\s/i.test(trimmed) ? trimmed : ('Malapit sa ' + trimmed);
      default:
        return trimmed;
    }
  }

  function formatArea(name, lang) {
    var trimmed = String(name || '').trim();
    if (!trimmed) return '';
    switch (lang) {
      case 'ja':
        return trimmed.endsWith('エリア') ? trimmed : (trimmed + 'エリア');
      case 'zh':
        return /(区域|エリア)$/.test(trimmed) ? trimmed : (trimmed + '区域');
      case 'en':
        return /\barea$/i.test(trimmed) ? trimmed : (trimmed + ' Area');
      case 'vi':
        return /^Khu vực\s/i.test(trimmed) ? trimmed : ('Khu vực ' + trimmed);
      case 'id':
        return /^Area\s/i.test(trimmed) ? trimmed : ('Area ' + trimmed);
      case 'ne':
        return trimmed.endsWith('क्षेत्र') ? trimmed : (trimmed + ' क्षेत्र');
      case 'my':
        return trimmed.endsWith('ဧရိယာ') ? trimmed : (trimmed + ' ဧရိယာ');
      case 'tl':
        return /^Lugar ng\s/i.test(trimmed) ? trimmed : ('Lugar ng ' + trimmed);
      default:
        return trimmed;
    }
  }

  function formatAround(name, lang) {
    var trimmed = String(name || '').trim();
    if (!trimmed) return '';
    switch (lang) {
      case 'ja':
        return trimmed.endsWith('周辺') ? trimmed : (trimmed + '周辺');
      case 'zh':
        return /(周边|周辺)$/.test(trimmed) ? trimmed : (trimmed + '周边');
      case 'en':
        return /\barea$/i.test(trimmed) ? trimmed : (trimmed + ' area');
      case 'vi':
        return /^Khu vực\s/i.test(trimmed) ? trimmed : ('Khu vực ' + trimmed);
      case 'id':
        return /^Sekitar\s/i.test(trimmed) ? trimmed : ('Sekitar ' + trimmed);
      case 'ne':
        return trimmed.endsWith('वरपर') ? trimmed : (trimmed + ' वरपर');
      case 'my':
        return trimmed.endsWith('အနီးတစ်ဝိုက်') ? trimmed : (trimmed + ' အနီးတစ်ဝိုက်');
      case 'tl':
        return /^Paligid ng\s/i.test(trimmed) ? trimmed : ('Paligid ng ' + trimmed);
      default:
        return trimmed;
    }
  }

  function cleanGeocodedAddress(formattedAddress, lang) {
    var addr = String(formattedAddress || '').trim();
    if (lang === 'ja' || lang === 'zh') {
      addr = addr.replace(/^日本[、,\s]*/, '');
    }
    addr = addr
      .replace(/,\s*(Japan|日本|Nhật Bản|Jepang|जापान|ဂျပန်)\s*$/i, '')
      .replace(/〒\d{3}-\d{4}\s*/g, '')
      .replace(/^[A-Z0-9]{2,}\+[A-Z0-9]{2,}[,、\s]*/i, '')
      .trim();
    return addr;
  }

  function extractCoordRing_(rawCoords) {
    var ring = [];
    if (!Array.isArray(rawCoords)) return ring;
    for (var i = 0; i < rawCoords.length; i++) {
      var pt = rawCoords[i];
      if (!pt) continue;
      var la = typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat);
      var ln = typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng);
      if (isFinite(la) && isFinite(ln)) ring.push({ lat: la, lng: ln });
    }
    return ring;
  }

  function pointInRing_(lat, lng, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var yi = ring[i].lat, xi = ring[i].lng;
      var yj = ring[j].lat, xj = ring[j].lng;
      var intersect = ((yi > lat) !== (yj > lat)) &&
        (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function ringAreaMetersSq_(ring, cosLat) {
    var sum = 0;
    var scaleY = 111320;
    var scaleX = 111320 * cosLat;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var x1 = ring[j].lng * scaleX, y1 = ring[j].lat * scaleY;
      var x2 = ring[i].lng * scaleX, y2 = ring[i].lat * scaleY;
      sum += (x1 * y2 - x2 * y1);
    }
    return Math.abs(sum) * 0.5;
  }

  function distMetersToSegment_(lat, lng, a, b, cosLat) {
    var scaleY = 111320;
    var scaleX = 111320 * cosLat;
    var px = lng * scaleX, py = lat * scaleY;
    var ax = a.lng * scaleX, ay = a.lat * scaleY;
    var bx = b.lng * scaleX, by = b.lat * scaleY;
    var dx = bx - ax, dy = by - ay;
    var lenSq = dx * dx + dy * dy;
    var t = 0;
    if (lenSq > 0) {
      t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }
    var cx = ax + t * dx - px;
    var cy = ay + t * dy - py;
    return Math.sqrt(cx * cx + cy * cy);
  }

  function findFieldMatch(lat, lng, polygons, opts) {
    opts = opts || {};
    var nLat = Number(lat);
    var nLng = Number(lng);
    if (!isFinite(nLat) || !isFinite(nLng) || !polygons) return null;

    var lang = opts.lang || resolveDisplayLang();
    var nearMaxMeters = (opts.nearMaxMeters != null && isFinite(Number(opts.nearMaxMeters)))
      ? Number(opts.nearMaxMeters)
      : 800;
    var list = Array.isArray(polygons) ? polygons : Object.keys(polygons).map(function (k) { return polygons[k]; });
    var cosLat = Math.cos((nLat * Math.PI) / 180) || 1;
    var gLatLng = null;
    try {
      if (global.google && global.google.maps && global.google.maps.LatLng &&
          global.google.maps.geometry && global.google.maps.geometry.poly &&
          typeof global.google.maps.geometry.poly.containsLocation === 'function') {
        gLatLng = new global.google.maps.LatLng(nLat, nLng);
      }
    } catch (e) {}

    var bestInside = null;
    var bestInsideArea = Infinity;
    var bestNear = null;
    var bestNearDist = Infinity;

    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!p || p.isMarker) continue;
      var name = String(p.name || '').trim();
      if (!name) continue;
      var ring = extractCoordRing_(p.coords);
      if (ring.length < 3) continue;

      var isInside = false;
      if (gLatLng && p.polygon) {
        try {
          isInside = !!global.google.maps.geometry.poly.containsLocation(gLatLng, p.polygon);
        } catch (e) {
          isInside = pointInRing_(nLat, nLng, ring);
        }
      } else {
        isInside = pointInRing_(nLat, nLng, ring);
      }

      if (isInside) {
        var area = ringAreaMetersSq_(ring, cosLat);
        if (area < bestInsideArea) {
          bestInsideArea = area;
          bestInside = name;
        }
        continue;
      }

      if (bestInside) continue;
      var minDist = Infinity;
      for (var j = 0; j < ring.length; j++) {
        var d = distMetersToSegment_(nLat, nLng, ring[j], ring[(j + 1) % ring.length], cosLat);
        if (d < minDist) minDist = d;
      }
      if (minDist < bestNearDist) {
        bestNearDist = minDist;
        bestNear = name;
      }
    }

    if (bestInside) {
      return {
        key: 'field',
        badge: '🌾 圃場名',
        value: bestInside,
        isInside: true,
        distMeters: 0,
        fieldName: bestInside
      };
    }

    if (bestNear && bestNearDist <= nearMaxMeters) {
      return {
        key: 'field',
        badge: '🌾 圃場付近',
        value: formatNearby(bestNear, lang),
        isInside: false,
        distMeters: Math.round(bestNearDist),
        fieldName: bestNear
      };
    }

    return null;
  }

  function isNumericOrChome_(text) {
    var t = String(text || '').trim();
    if (!t) return true;
    if (/^[0-9０-９\-−ー－\s]+$/.test(t)) return true;
    if (/^[0-9０-９一二三四五六七八九十]+丁目$/.test(t)) return true;
    return false;
  }

  function stripJaBanchi_(addr) {
    var s = String(addr || '').trim();
    var re = /(?:\s*[イロハ甲乙丙丁])?\s*[0-9０-９]+(?:[-−ー－の・番地号]+[0-9０-９]+)*(?:番地|番|号)?$/;
    for (var k = 0; k < 4; k++) {
      var next = s.replace(re, '').replace(/[-−ー－、,\s]+$/, '').trim();
      if (next === s) break;
      s = next;
    }
    return s;
  }

  function extractTownFromComponents_(components, lang) {
    if (!Array.isArray(components) || !components.length) return '';
    var priorityTypes = ['sublocality_level_2', 'sublocality_level_1', 'sublocality', 'locality'];
    var valid = [];
    for (var t = 0; t < priorityTypes.length; t++) {
      var tp = priorityTypes[t];
      for (var i = 0; i < components.length; i++) {
        var c = components[i];
        if (!c || !Array.isArray(c.types) || c.types.indexOf(tp) < 0) continue;
        var label = String(c.long_name || c.short_name || '').trim();
        if (isNumericOrChome_(label)) continue;
        if (valid.indexOf(label) < 0) valid.push(label);
      }
    }
    if (!valid.length) return '';
    if (lang === 'ja' || lang === 'zh') {
      var suffixRe = lang === 'zh' ? /[镇町]$/ : /町$/;
      for (var j = 0; j < valid.length; j++) {
        if (suffixRe.test(valid[j])) return valid[j];
      }
    }
    return valid[0];
  }

  function extractTownFallbackFromText_(cleanFull, lang) {
    var s = String(cleanFull || '').trim();
    if (!s) return '';
    if (lang === 'ja' || lang === 'zh') {
      var m = s.match(/([^都道府県市区郡\s0-9０-９]+町)/);
      if (m && m[1]) return m[1];
      var noBanchi = stripJaBanchi_(s);
      var mAfter = noBanchi.match(/[都道府県市区郡]([^都道府県市区郡0-9０-９\s]+?)(?:[0-9０-９一二三四五六七八九十]+丁目)?$/);
      if (mAfter && mAfter[1]) return mAfter[1].trim();
      return '';
    }
    var parts = s.split(',').map(function (p) { return p.trim(); }).filter(Boolean);
    for (var i = 0; i < parts.length; i++) {
      var cleaned = parts[i].replace(/^[0-9][0-9A-Za-z\-]*\s+/, '').trim();
      if (cleaned && !isNumericOrChome_(cleaned)) return cleaned;
    }
    return '';
  }

  function extractNoBanchiAddress_(components, cleanFull, lang) {
    if (lang === 'ja' || lang === 'zh') {
      return stripJaBanchi_(cleanFull);
    }
    if (Array.isArray(components) && components.length) {
      var skipTypes = {
        country: true,
        postal_code: true,
        plus_code: true,
        street_number: true,
        premise: true,
        subpremise: true
      };
      var kept = [];
      for (var i = 0; i < components.length; i++) {
        var c = components[i];
        if (!c || !Array.isArray(c.types)) continue;
        var shouldSkip = false;
        for (var j = 0; j < c.types.length; j++) {
          var tp = c.types[j];
          if (skipTypes[tp]) {
            shouldSkip = true;
            break;
          }
          if ((tp === 'sublocality_level_3' || tp === 'sublocality_level_4' || tp === 'sublocality_level_5') &&
              /^[0-9\-]+$/.test(String(c.long_name || '').trim())) {
            shouldSkip = true;
            break;
          }
        }
        if (shouldSkip) continue;
        var label = String(c.long_name || c.short_name || '').trim();
        if (label && kept.indexOf(label) < 0) kept.push(label);
      }
      if (kept.length) return kept.join(', ');
    }
    return String(cleanFull || '')
      .replace(/^\s*[0-9][0-9A-Za-z\-]*\s+/, '')
      .replace(/\s+\d{3}-\d{4}\s*$/, '')
      .replace(/\s+\d{5,}\s*$/, '')
      .trim();
  }

  function isChomeOnly_(text) {
    return /^[0-9０-９一二三四五六七八九十]+丁目$/.test(String(text || '').trim());
  }

  function stripLeadingAza_(text) {
    var t = String(text || '').trim();
    if (!t) return '';
    var m = t.match(/^大字.+?字(.+)$/);
    if (m && m[1]) return m[1].trim();
    var stripped = t.replace(/^(?:大字|字)(?=.+)/, '').trim();
    return stripped || t;
  }

  function stripJaAdminPrefix_(addr) {
    var s = String(addr || '').trim();
    s = s.replace(/^(?:北海道|東京都|(?:京都|大阪)府|[^都道府県]+県)/, '');
    var gunMatch = s.match(/^[^都道府県郡]+?郡[^都道府県郡市区]+?[町村](.+)$/);
    if (gunMatch && gunMatch[1]) return gunMatch[1].trim();
    s = s
      .replace(/^[^都道府県郡]+?郡/, '')
      .replace(/^(?:四日市市|廿日市市|野々市市|[^都道府県郡]+?市)(?:[^都道府県郡市]+?区)?/, '')
      .replace(/^[^都道府県郡市]+?区/, '');
    return s.trim();
  }

  function splitAfterMachi_(text) {
    var s = String(text || '').trim();
    var m = s.match(/^.+?町(?:大字|字)?(.+)$/);
    if (!m || !m[1]) return '';
    var rest = m[1].trim();
    if (!rest || isChomeOnly_(rest)) return '';
    if (rest.length === 1 && !/^[東西南北上中下原浜]$/.test(rest)) return '';
    return stripLeadingAza_(rest);
  }

  function extractJaBanchiArea_(components, cleanFull, town) {
    var noBanchi = stripJaBanchi_(cleanFull);
    var townStr = String(town || '').trim();
    var subNames = [];
    var chome = '';

    if (Array.isArray(components) && components.length) {
      var levels = ['sublocality_level_1', 'sublocality_level_2', 'sublocality_level_3', 'sublocality_level_4', 'sublocality_level_5'];
      for (var lv = 0; lv < levels.length; lv++) {
        var tp = levels[lv];
        for (var i = 0; i < components.length; i++) {
          var c = components[i];
          if (!c || !Array.isArray(c.types) || c.types.indexOf(tp) < 0) continue;
          var label = String(c.long_name || c.short_name || '').trim();
          if (!label) continue;
          if (!chome && isChomeOnly_(label)) {
            chome = label;
            continue;
          }
          if (isNumericOrChome_(label)) continue;
          if (subNames.indexOf(label) < 0) subNames.push(label);
        }
      }
    }

    if (noBanchi && townStr) {
      var idx = noBanchi.lastIndexOf(townStr);
      if (idx >= 0) {
        var afterTown = noBanchi.slice(idx + townStr.length).trim();
        if (afterTown) {
          if (isChomeOnly_(afterTown)) return townStr + afterTown;
          if (subNames.length) {
            var deepest = stripLeadingAza_(subNames[subNames.length - 1]);
            if (deepest && deepest !== townStr && afterTown.indexOf(deepest) >= 0) {
              return (chome && deepest.indexOf(chome) < 0) ? (deepest + chome) : deepest;
            }
          }
          return stripLeadingAza_(afterTown);
        }
      }
    }

    if (subNames.length) {
      var deepestComp = subNames[subNames.length - 1];
      var afterMachiComp = splitAfterMachi_(deepestComp);
      if (afterMachiComp) {
        return (chome && afterMachiComp.indexOf(chome) < 0) ? (afterMachiComp + chome) : afterMachiComp;
      }
      var cleanDeepest = stripLeadingAza_(deepestComp);
      if (chome && cleanDeepest.indexOf(chome) < 0) return cleanDeepest + chome;
      if (cleanDeepest && cleanDeepest !== townStr) return cleanDeepest;
    }

    if (noBanchi) {
      var tail = stripJaAdminPrefix_(noBanchi);
      if (tail) {
        var afterMachiTail = splitAfterMachi_(tail);
        return afterMachiTail || stripLeadingAza_(tail);
      }
      return noBanchi;
    }
    return '';
  }

  function extractBanchiArea_(components, cleanFull, lang, town) {
    if (lang === 'ja' || lang === 'zh') {
      return extractJaBanchiArea_(components, cleanFull, town);
    }
    if (Array.isArray(components) && components.length) {
      var priority = ['sublocality_level_4', 'sublocality_level_3', 'sublocality_level_2', 'sublocality_level_1', 'neighborhood', 'route'];
      for (var p = 0; p < priority.length; p++) {
        var tp = priority[p];
        for (var i = 0; i < components.length; i++) {
          var c = components[i];
          if (!c || !Array.isArray(c.types) || c.types.indexOf(tp) < 0) continue;
          var label = String(c.long_name || c.short_name || '').trim();
          if (!label || isNumericOrChome_(label) || label === town) continue;
          return label;
        }
      }
    }
    return extractNoBanchiAddress_(components, cleanFull, lang);
  }

  function parseAddressCandidates(results, lang) {
    lang = lang || resolveDisplayLang();
    if (!Array.isArray(results) || !results.length) return [];
    var r = null;
    for (var i = 0; i < results.length; i++) {
      var item = results[i];
      if (item && (!Array.isArray(item.types) || item.types.indexOf('plus_code') < 0)) {
        r = item;
        break;
      }
    }
    if (!r) r = results[0];
    if (!r) return [];

    var components = Array.isArray(r.address_components) ? r.address_components : [];
    var cleanFull = cleanGeocodedAddress(r.formatted_address, lang);
    var out = [];

    var townArea = '';
    var town = extractTownFromComponents_(components, lang) || extractTownFallbackFromText_(cleanFull, lang);
    if (town) {
      townArea = formatArea(town, lang);
      if (townArea) out.push({ key: 'town', badge: '🏘️ 町エリア', value: townArea });
    }

    var banchi = extractBanchiArea_(components, cleanFull, lang, town);
    if (banchi) {
      var banchiArea = formatArea(banchi, lang);
      if (banchiArea && banchiArea !== townArea) {
        out.push({ key: 'banchi_area', badge: '🗺️ 番地エリア', value: banchiArea });
      }
    }

    if (cleanFull) {
      var fullAround = formatAround(cleanFull, lang);
      if (fullAround) out.push({ key: 'full_address', badge: '📍 住所', value: fullAround });
    }

    return out;
  }

  function mergeCandidates(fieldCand, addressCands) {
    var list = [];
    if (fieldCand && fieldCand.value) list.push(fieldCand);
    if (Array.isArray(addressCands)) {
      for (var i = 0; i < addressCands.length; i++) {
        if (addressCands[i] && addressCands[i].value) list.push(addressCands[i]);
      }
    }
    var seen = {};
    var out = [];
    for (var j = 0; j < list.length; j++) {
      var val = String(list[j].value || '').trim();
      if (!val || seen[val]) continue;
      seen[val] = true;
      out.push(list[j]);
    }
    return out;
  }

  global.ViewpointNameHelper = {
    resolveDisplayLang: resolveDisplayLang,
    mapGeocodeLang: mapGeocodeLang,
    formatNearby: formatNearby,
    formatArea: formatArea,
    formatAround: formatAround,
    cleanGeocodedAddress: cleanGeocodedAddress,
    findFieldMatch: findFieldMatch,
    parseAddressCandidates: parseAddressCandidates,
    mergeCandidates: mergeCandidates
  };
})(typeof window !== 'undefined' ? window : globalThis);
