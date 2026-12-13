/**
 * 農業CAD：1m²あたりの施肥量 → 1畝ごとの施肥量・合計試算・2Dマップ表示・PNG出力・DB保存連携
 * cad.js / cad-planting.js 読込後にロードされるグローバルモジュール
 */
(function () {
    'use strict';

    const MAX_ITEMS = 6;
    const VALID_UNITS = ['g', 'kg', 'mL'];
    const QUICK_RATE_PRESETS = [
        { label: '50g', rate: 50, unit: 'g' },
        { label: '100g', rate: 100, unit: 'g' },
        { label: '150g', rate: 150, unit: 'g' },
        { label: '200g', rate: 200, unit: 'g' },
        { label: '300g', rate: 300, unit: 'g' },
        { label: '500g', rate: 500, unit: 'g' },
        { label: '1kg', rate: 1, unit: 'kg' }
    ];

    window.CAD_FERTILIZER_DEFAULTS = {
        enabled: true,
        areaBasis: 'bed', // 'bed' | 'pitch'
        excludeNonPlantingGroups: true,
        showOnMap: true,
        mapFocusItemId: 'all',
        items: [],
        memo: ''
    };

    let _fertModalDraft = null;
    let _fertHighlightedPoly = null;

    function escapeHtml(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function roundN(v, digits) {
        const p = Math.pow(10, digits);
        return Math.round(v * p) / p;
    }

    function trimTrailingZeros(numStr) {
        return String(numStr).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
    }

    function createEmptyItem(idx) {
        return {
            id: 'fert_' + idx,
            name: '',
            ratePerM2: null,
            unit: 'g',
            bagWeightKg: null
        };
    }

    window.cadNormalizeFertilizerConfig = function cadNormalizeFertilizerConfig(raw) {
        const src = (raw && typeof raw === 'object') ? raw : {};
        const def = window.CAD_FERTILIZER_DEFAULTS;
        const areaBasis = src.areaBasis === 'pitch' ? 'pitch' : 'bed';
        const enabled = src.enabled !== false;
        const excludeNonPlantingGroups = src.excludeNonPlantingGroups !== undefined
            ? !!src.excludeNonPlantingGroups
            : def.excludeNonPlantingGroups;
        const showOnMap = src.showOnMap !== undefined ? !!src.showOnMap : def.showOnMap;

        const rawItems = Array.isArray(src.items) ? src.items.slice(0, MAX_ITEMS) : [];
        const usedIds = new Set();
        const items = rawItems.map((it, idx) => {
            const obj = (it && typeof it === 'object') ? it : {};
            let id = String(obj.id || ('fert_' + (idx + 1))).trim();
            if (!id || usedIds.has(id)) {
                let n = idx + 1;
                while (usedIds.has('fert_' + n)) n++;
                id = 'fert_' + n;
            }
            usedIds.add(id);

            const rateNum = Number(obj.ratePerM2);
            const ratePerM2 = (obj.ratePerM2 !== '' && obj.ratePerM2 != null && Number.isFinite(rateNum) && rateNum > 0)
                ? roundN(rateNum, 4)
                : null;

            const unit = VALID_UNITS.indexOf(obj.unit) >= 0 ? obj.unit : 'g';

            const bagNum = Number(obj.bagWeightKg);
            const bagWeightKg = (obj.bagWeightKg !== '' && obj.bagWeightKg != null && Number.isFinite(bagNum) && bagNum > 0)
                ? roundN(bagNum, 2)
                : null;

            return {
                id: id,
                name: String(obj.name || '').trim(),
                ratePerM2: ratePerM2,
                unit: unit,
                bagWeightKg: bagWeightKg
            };
        });

        let mapFocusItemId = String(src.mapFocusItemId || 'all').trim() || 'all';
        if (mapFocusItemId !== 'all' && !items.some((it) => it.id === mapFocusItemId)) {
            mapFocusItemId = 'all';
        }

        return {
            enabled: enabled,
            areaBasis: areaBasis,
            excludeNonPlantingGroups: excludeNonPlantingGroups,
            showOnMap: showOnMap,
            mapFocusItemId: mapFocusItemId,
            items: items,
            memo: String(src.memo || '').trim()
        };
    };

    window.cadGetFertilizerConfig = function cadGetFertilizerConfig(opts) {
        const o = opts || {};
        if (window.cadFertilizerConfig && typeof window.cadFertilizerConfig === 'object') {
            const norm = window.cadNormalizeFertilizerConfig(window.cadFertilizerConfig);
            if (o.createIfMissing && norm.items.length === 0) {
                norm.items.push(createEmptyItem(1));
            }
            return norm;
        }
        if (o.createIfMissing) {
            const norm = window.cadNormalizeFertilizerConfig({});
            norm.items.push(createEmptyItem(1));
            return norm;
        }
        return null;
    };

    window.cadHasActiveFertilizerRate = function cadHasActiveFertilizerRate(cfg) {
        const target = cfg || window.cadFertilizerConfig;
        if (!target || typeof target !== 'object') return false;
        if (target.enabled === false) return false;
        if (!Array.isArray(target.items)) return false;
        return target.items.some((it) => it && Number(it.ratePerM2) > 0);
    };

    window.cadIsFertilizerMapLabelActive = function cadIsFertilizerMapLabelActive() {
        const cfg = window.cadGetFertilizerConfig({ createIfMissing: false });
        return !!(window.cadHasActiveFertilizerRate(cfg) && cfg.showOnMap !== false);
    };

    window.cadRefreshFertilizerVisuals = function cadRefreshFertilizerVisuals() {
        if (typeof window.reassignLabels === 'function') {
            try { window.reassignLabels(); } catch (e) {}
        }
        if (typeof window.updateCadSvgOverlay === 'function') {
            try { window.updateCadSvgOverlay({ light: false }); } catch (e) {}
        }
        if (typeof window.cadRenderFertilizerMapHud === 'function') {
            try { window.cadRenderFertilizerMapHud(); } catch (e) {}
        }
        if (typeof window.cadRenderFertilizerSaveTabBadge === 'function') {
            try { window.cadRenderFertilizerSaveTabBadge(); } catch (e) {}
        }
        if (typeof window.cadRefreshRidgeSelectionUi_ === 'function') {
            try { window.cadRefreshRidgeSelectionUi_(); } catch (e) {}
        }
    };

    window.cadSetFertilizerConfig = function cadSetFertilizerConfig(cfg, opts) {
        const o = opts || {};
        if (!cfg) {
            window.cadFertilizerConfig = null;
        } else {
            const norm = window.cadNormalizeFertilizerConfig(cfg);
            const hasRate = window.cadHasActiveFertilizerRate(norm);
            window.cadFertilizerConfig = (hasRate || o.allowEmpty) ? norm : null;
        }

        if (!o.silent) {
            window.cadRefreshFertilizerVisuals();
        }
        if (o.recordHistory && typeof window.saveCadStateToHistory === 'function') {
            try { window.saveCadStateToHistory(); } catch (e) {}
        }
        return window.cadFertilizerConfig;
    };

    // =========================================================================
    // ポリゴン実測（面積 m²・長さ m・幅 m）と施肥量フォーマット
    // =========================================================================

    function extractLatLngRings_(poly) {
        if (!poly) return [];
        const rings = [];
        const readMvcPath = (path) => {
            const arr = [];
            if (!path) return arr;
            if (typeof path.getLength === 'function') {
                for (let i = 0; i < path.getLength(); i++) {
                    const pt = path.getAt(i);
                    if (!pt) continue;
                    const lat = typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat);
                    const lng = typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng);
                    if (Number.isFinite(lat) && Number.isFinite(lng)) arr.push({ lat: lat, lng: lng });
                }
            } else if (Array.isArray(path)) {
                for (let i = 0; i < path.length; i++) {
                    const pt = path[i];
                    if (!pt) continue;
                    const lat = typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat);
                    const lng = typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng);
                    if (Number.isFinite(lat) && Number.isFinite(lng)) arr.push({ lat: lat, lng: lng });
                }
            }
            return arr;
        };

        try {
            const paths = poly.getPaths && poly.getPaths();
            if (paths && typeof paths.getLength === 'function' && paths.getLength() > 0) {
                for (let r = 0; r < paths.getLength(); r++) {
                    const ring = readMvcPath(paths.getAt(r));
                    if (ring.length >= 3) rings.push(ring);
                }
            } else if (poly.getPath) {
                const ring = readMvcPath(poly.getPath());
                if (ring.length >= 3) rings.push(ring);
            } else if (Array.isArray(poly.coords)) {
                if (Array.isArray(poly.coords[0])) {
                    poly.coords.forEach((c) => {
                        const ring = readMvcPath(c);
                        if (ring.length >= 3) rings.push(ring);
                    });
                } else {
                    const ring = readMvcPath(poly.coords);
                    if (ring.length >= 3) rings.push(ring);
                }
            }
        } catch (e) {}
        return rings;
    }

    function shoelaceArea2D_(ring) {
        if (!Array.isArray(ring) || ring.length < 3) return 0;
        let sum = 0;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            sum += (ring[j].x * ring[i].y) - (ring[i].x * ring[j].y);
        }
        return Math.abs(sum) * 0.5;
    }

    function fallbackLocalMetrics_(pts2d, fallbackAngleRad) {
        if (!Array.isArray(pts2d) || pts2d.length < 3) {
            return { lengthM: 0, widthM: 0 };
        }
        let maxEdgeLen = 0;
        let maxDx = 1;
        let maxDy = 0;
        for (let i = 0; i < pts2d.length; i++) {
            const a = pts2d[i];
            const b = pts2d[(i + 1) % pts2d.length];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const len = Math.hypot(dx, dy);
            if (len > maxEdgeLen) {
                maxEdgeLen = len;
                maxDx = dx;
                maxDy = dy;
            }
        }
        let ux, uy;
        if (maxEdgeLen > 0.3) {
            ux = maxDx / maxEdgeLen;
            uy = maxDy / maxEdgeLen;
        } else {
            const rad = Number.isFinite(fallbackAngleRad) ? fallbackAngleRad : 0;
            ux = Math.cos(rad);
            uy = Math.sin(rad);
        }
        const vx = -uy;
        const vy = ux;
        let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
        for (let i = 0; i < pts2d.length; i++) {
            const p = pts2d[i];
            const u = p.x * ux + p.y * uy;
            const v = p.x * vx + p.y * vy;
            if (u < uMin) uMin = u;
            if (u > uMax) uMax = u;
            if (v < vMin) vMin = v;
            if (v > vMax) vMax = v;
        }
        return {
            lengthM: Math.max(0, uMax - uMin),
            widthM: Math.max(0, vMax - vMin)
        };
    }

    function getFallbackAngleRad_() {
        try {
            const angleEl = document.getElementById('cadAngle');
            const deg = angleEl && angleEl.value ? parseFloat(angleEl.value) : 0;
            if (!Number.isFinite(deg)) return 0;
            return (90 - deg) * Math.PI / 180;
        } catch (e) {
            return 0;
        }
    }

    window.cadComputePolyMetrics = function cadComputePolyMetrics(poly) {
        const rings = extractLatLngRings_(poly);
        if (!rings.length || rings[0].length < 3) {
            return { areaM2: 0, lengthM: 0, widthM: 0, localOuter: [] };
        }
        const originLat = rings[0][0].lat;
        const originLng = rings[0][0].lng;
        const mPerDegLat = 111320;
        const mPerDegLng = 111320 * Math.cos((originLat * Math.PI) / 180);

        const localRings = rings.map((ring) => ring.map((pt) => ({
            x: (pt.lng - originLng) * mPerDegLng,
            y: (pt.lat - originLat) * mPerDegLat
        })));

        let areaM2 = shoelaceArea2D_(localRings[0]);
        for (let r = 1; r < localRings.length; r++) {
            areaM2 -= shoelaceArea2D_(localRings[r]);
        }
        areaM2 = Math.max(0, areaM2);

        const fallbackRad = getFallbackAngleRad_();
        const m = (typeof window.cadExtractPolyLocalMetrics === 'function')
            ? window.cadExtractPolyLocalMetrics(localRings[0], fallbackRad)
            : fallbackLocalMetrics_(localRings[0], fallbackRad);

        return {
            areaM2: areaM2,
            lengthM: m.lengthM || 0,
            widthM: m.widthM || 0,
            localOuter: localRings[0]
        };
    };

    window.cadComputePolyAreaM2 = function cadComputePolyAreaM2(poly) {
        return window.cadComputePolyMetrics(poly).areaM2;
    };

    function getPitchCmForAreaBasis_() {
        try {
            if (typeof window.cadMeasureRidgeGeometry === 'function') {
                const geo = window.cadMeasureRidgeGeometry();
                if (geo && Number(geo.pitchCm) > 0) return Number(geo.pitchCm);
            }
        } catch (e) {}
        try {
            if (typeof window.getCadWidthCm === 'function') {
                const w = Number(window.getCadWidthCm());
                if (w > 0) return w;
            }
            const el = document.getElementById('cadWidth');
            if (el && Number(el.value) > 0) return Number(el.value);
        } catch (e) {}
        try {
            if (window.cadPlantingConfig && Number(window.cadPlantingConfig.ridgePitchCm) > 0) {
                return Number(window.cadPlantingConfig.ridgePitchCm);
            }
        } catch (e) {}
        return null;
    }

    function computeEffectiveAreaM2_(poly, metrics, areaBasis, pitchCm) {
        if (areaBasis === 'pitch' && pitchCm > 0 && String((poly && poly.uneGroup) || '') !== '枕') {
            return Math.max(metrics.areaM2, metrics.lengthM * (pitchCm / 100));
        }
        return metrics.areaM2;
    }

    function formatKgNumber_(kg) {
        if (kg < 10) return trimTrailingZeros(kg.toFixed(2));
        return trimTrailingZeros(kg.toFixed(1));
    }

    function formatGramsOrMl_(val, unitLabel) {
        if (val < 10) return trimTrailingZeros(val.toFixed(1)) + unitLabel;
        return Math.round(val) + unitLabel;
    }

    window.cadFormatFertilizerAmount = function cadFormatFertilizerAmount(rawVal, unit, opts) {
        const u = VALID_UNITS.indexOf(unit) >= 0 ? unit : 'g';
        if (!(rawVal > 0) || !Number.isFinite(rawVal)) return '0' + u;
        const compact = !!(opts && opts.compact);

        if (u === 'g') {
            if (Math.round(rawVal) < 1000) {
                return formatGramsOrMl_(rawVal, 'g');
            }
            const kg = rawVal / 1000;
            return (compact && kg >= 100 ? String(Math.round(kg)) : formatKgNumber_(kg)) + 'kg';
        }
        if (u === 'kg') {
            if (rawVal < 1) {
                const g = rawVal * 1000;
                if (Math.round(g) < 1000) return formatGramsOrMl_(g, 'g');
            }
            return (compact && rawVal >= 100 ? String(Math.round(rawVal)) : formatKgNumber_(rawVal)) + 'kg';
        }
        // mL
        if (Math.round(rawVal) < 1000) {
            return formatGramsOrMl_(rawVal, 'mL');
        }
        const liters = rawVal / 1000;
        return (compact && liters >= 100 ? String(Math.round(liters)) : formatKgNumber_(liters)) + 'L';
    };

    function formatRatePer10aHint_(ratePerM2, unit) {
        if (!(ratePerM2 > 0) || !Number.isFinite(ratePerM2)) return '';
        if (unit === 'g') {
            return `10a換算: ${trimTrailingZeros(roundN(ratePerM2, 2).toFixed(2))} kg/10a`;
        }
        if (unit === 'kg') {
            return `10a換算: ${trimTrailingZeros(roundN(ratePerM2 * 1000, 1).toFixed(1))} kg/10a`;
        }
        return `10a換算: ${trimTrailingZeros(roundN(ratePerM2, 2).toFixed(2))} L/10a`;
    }

    function getRidgeDisplayLabel_(poly, fallbackIdx) {
        if (!poly) return String(fallbackIdx);
        const base = poly._displayLabel || poly.customLabel || String(fallbackIdx);
        if (typeof window.getCadUneLabelTitle === 'function') {
            return window.getCadUneLabelTitle(poly, base);
        }
        return (poly.uneGroup && poly.uneGroup !== 'default')
            ? `${base} (${poly.uneGroup})`
            : String(base);
    }

    function isRidgeExcluded_(poly, cfg) {
        if (!poly) return true;
        if (poly.plantingOverride && poly.plantingOverride.skip) return true;
        if (cfg && cfg.excludeNonPlantingGroups) {
            const g = String(poly.uneGroup || '');
            if (g === '空け' || g === '端') return true;
        }
        return false;
    }

    function toWeightKg_(rawVal, unit) {
        if (!(rawVal > 0) || !Number.isFinite(rawVal)) return 0;
        if (unit === 'g') return rawVal / 1000;
        if (unit === 'kg') return rawVal;
        return rawVal / 1000; // mL の場合も比重1目安で L/kg 換算可能にする
    }

    window.cadComputeAllRidgesFertilizerStats = function cadComputeAllRidgesFertilizerStats(rawCfg) {
        const cfg = window.cadNormalizeFertilizerConfig(rawCfg || window.cadGetFertilizerConfig({ createIfMissing: false }) || {});
        const une = Array.isArray(window.cadUnePolygons) ? window.cadUnePolygons : [];
        const custom = Array.isArray(window.cadCustomShapes) ? window.cadCustomShapes : [];
        const all = [...une, ...custom].filter(Boolean);
        const pitchCm = getPitchCmForAreaBasis_();
        const activeItems = cfg.items.filter((it) => Number(it.ratePerM2) > 0);

        let ridgeCount = 0;
        let excludedRidgeCount = 0;
        let totalLengthM = 0;
        let totalBedAreaM2 = 0;
        let totalEffectiveAreaM2 = 0;
        const perRidge = [];
        const totalByItemRaw = activeItems.map(() => 0);

        all.forEach((poly, idx) => {
            const metrics = window.cadComputePolyMetrics(poly);
            const effAreaRaw = computeEffectiveAreaM2_(poly, metrics, cfg.areaBasis, pitchCm);
            const excluded = isRidgeExcluded_(poly, cfg);
            const label = getRidgeDisplayLabel_(poly, idx + 1);
            const group = String(poly.uneGroup || '');
            const lenRounded = roundN(metrics.lengthM, 1);
            const widthCm = roundN(metrics.widthM * 100, 1);
            const bedAreaRounded = roundN(metrics.areaM2, 1);
            const effAreaRounded = roundN(effAreaRaw, 1);

            if (excluded) {
                excludedRidgeCount++;
                perRidge.push({
                    poly: poly,
                    label: label,
                    group: group,
                    lengthM: lenRounded,
                    widthCm: widthCm,
                    bedAreaM2: bedAreaRounded,
                    effectiveAreaM2: effAreaRounded,
                    excluded: true,
                    amounts: []
                });
                return;
            }

            ridgeCount++;
            totalLengthM += metrics.lengthM;
            totalBedAreaM2 += metrics.areaM2;
            totalEffectiveAreaM2 += effAreaRaw;

            const amounts = activeItems.map((it, itemIdx) => {
                const rawAmount = effAreaRaw * it.ratePerM2;
                totalByItemRaw[itemIdx] += rawAmount;
                return {
                    itemId: it.id,
                    name: it.name || `肥料${itemIdx + 1}`,
                    unit: it.unit,
                    ratePerM2: it.ratePerM2,
                    rawAmount: rawAmount,
                    formatted: window.cadFormatFertilizerAmount(rawAmount, it.unit)
                };
            });

            perRidge.push({
                poly: poly,
                label: label,
                group: group,
                lengthM: lenRounded,
                widthCm: widthCm,
                bedAreaM2: bedAreaRounded,
                effectiveAreaM2: effAreaRounded,
                excluded: false,
                amounts: amounts
            });
        });

        const totalsByItem = activeItems.map((it, itemIdx) => {
            const totalRaw = totalByItemRaw[itemIdx];
            const avgRaw = ridgeCount > 0 ? totalRaw / ridgeCount : 0;
            const bagWeightKg = (it.bagWeightKg && it.bagWeightKg > 0) ? it.bagWeightKg : null;
            let bagsExact = null;
            let bagsCeil = null;
            if (bagWeightKg && totalRaw > 0) {
                const totalKg = toWeightKg_(totalRaw, it.unit);
                bagsExact = roundN(totalKg / bagWeightKg, 1);
                bagsCeil = Math.ceil(totalKg / bagWeightKg);
            }
            return {
                itemId: it.id,
                name: it.name || `肥料${itemIdx + 1}`,
                unit: it.unit,
                ratePerM2: it.ratePerM2,
                totalRaw: totalRaw,
                totalFormatted: window.cadFormatFertilizerAmount(totalRaw, it.unit),
                avgPerRidgeFormatted: window.cadFormatFertilizerAmount(avgRaw, it.unit),
                bagWeightKg: bagWeightKg,
                bagsExact: bagsExact,
                bagsCeil: bagsCeil
            };
        });

        const totalAreaRounded = roundN(totalEffectiveAreaM2, 1);
        const totalBedAreaRounded = roundN(totalBedAreaM2, 1);

        return {
            areaBasis: cfg.areaBasis,
            pitchCm: pitchCm,
            ridgeCount: ridgeCount,
            excludedRidgeCount: excludedRidgeCount,
            totalLengthM: roundN(totalLengthM, 1),
            totalBedAreaM2: totalBedAreaRounded,
            totalAreaM2: totalAreaRounded,
            totalAreaA: roundN(totalEffectiveAreaM2 / 100, 2),
            avgAreaM2: ridgeCount > 0 ? roundN(totalEffectiveAreaM2 / ridgeCount, 1) : 0,
            activeItems: activeItems,
            totalsByItem: totalsByItem,
            perRidge: perRidge
        };
    };

    function formatFocusedItemsLabel_(areaM2, cfg) {
        const activeItems = cfg.items.filter((it) => Number(it.ratePerM2) > 0);
        if (!activeItems.length) return '';
        let targets = activeItems;
        if (cfg.mapFocusItemId && cfg.mapFocusItemId !== 'all') {
            const hit = activeItems.find((it) => it.id === cfg.mapFocusItemId);
            if (hit) targets = [hit];
        }
        if (targets.length === 1) {
            return window.cadFormatFertilizerAmount(areaM2 * targets[0].ratePerM2, targets[0].unit, { compact: true });
        }
        const firstTwo = targets.slice(0, 2).map((it) => window.cadFormatFertilizerAmount(areaM2 * it.ratePerM2, it.unit, { compact: true }));
        const joined = firstTwo.join('/');
        if (targets.length > 2) return firstTwo[0] + `+${targets.length - 1}`;
        return joined.length <= 13 ? joined : (firstTwo[0] + '+');
    }

    window.cadFormatRidgeFertilizerLabel = function cadFormatRidgeFertilizerLabel(poly) {
        if (!poly || !window.cadIsFertilizerMapLabelActive()) return '';
        const cfg = window.cadGetFertilizerConfig({ createIfMissing: false });
        if (!cfg || isRidgeExcluded_(poly, cfg)) return '';
        const metrics = window.cadComputePolyMetrics(poly);
        const pitchCm = cfg.areaBasis === 'pitch' ? getPitchCmForAreaBasis_() : null;
        const effArea = computeEffectiveAreaM2_(poly, metrics, cfg.areaBasis, pitchCm);
        if (!(effArea > 0)) return '';
        return formatFocusedItemsLabel_(effArea, cfg);
    };

    window.cadComputeSelectionFertilizerSummary = function cadComputeSelectionFertilizerSummary(polys) {
        const list = Array.isArray(polys) ? polys.filter(Boolean) : [];
        if (!list.length) return null;
        const cfg = window.cadGetFertilizerConfig({ createIfMissing: false });
        const areaBasis = cfg ? cfg.areaBasis : 'bed';
        const pitchCm = areaBasis === 'pitch' ? getPitchCmForAreaBasis_() : null;

        let bedArea = 0;
        let effArea = 0;
        let activeEffArea = 0;
        list.forEach((poly) => {
            const m = window.cadComputePolyMetrics(poly);
            const e = computeEffectiveAreaM2_(poly, m, areaBasis, pitchCm);
            bedArea += m.areaM2;
            effArea += e;
            if (!cfg || !isRidgeExcluded_(poly, cfg)) {
                activeEffArea += e;
            }
        });

        const hasFert = window.cadHasActiveFertilizerRate(cfg);
        const activeItems = hasFert ? cfg.items.filter((it) => Number(it.ratePerM2) > 0) : [];
        const items = activeItems.map((it, idx) => {
            const raw = activeEffArea * it.ratePerM2;
            return {
                itemId: it.id,
                name: it.name || `肥料${idx + 1}`,
                unit: it.unit,
                ratePerM2: it.ratePerM2,
                rawAmount: raw,
                formatted: window.cadFormatFertilizerAmount(raw, it.unit)
            };
        });

        return {
            count: list.length,
            areaBasis: areaBasis,
            bedAreaM2: roundN(bedArea, 1),
            totalAreaM2: roundN(effArea, 1),
            hasFertilizer: hasFert,
            items: items
        };
    };

    window.cadGetFertilizerSavePayload = function cadGetFertilizerSavePayload() {
        const cfg = window.cadGetFertilizerConfig({ createIfMissing: false });
        if (!window.cadHasActiveFertilizerRate(cfg)) {
            return { fertilizerConfig: null, fertilizerSummary: null };
        }
        const stats = window.cadComputeAllRidgesFertilizerStats(cfg);
        return {
            fertilizerConfig: cfg,
            fertilizerSummary: {
                areaBasis: stats.areaBasis,
                ridgeCount: stats.ridgeCount,
                excludedRidgeCount: stats.excludedRidgeCount,
                totalAreaM2: stats.totalAreaM2,
                totalAreaA: stats.totalAreaA,
                totalsByItem: stats.totalsByItem.map((t) => ({
                    name: t.name,
                    ratePerM2: t.ratePerM2,
                    unit: t.unit,
                    totalFormatted: t.totalFormatted,
                    bagsCeil: t.bagsCeil
                }))
            }
        };
    };

    // =========================================================================
    // 2D CADマップ上部の常駐HUD & 保存タブバッジ
    // =========================================================================

    window.cadRenderFertilizerMapHud = function cadRenderFertilizerMapHud() {
        const wrapper = document.getElementById('cadMapWrapper');
        if (!wrapper) return;
        let hud = document.getElementById('cadFertMapHud');

        const cfg = window.cadGetFertilizerConfig({ createIfMissing: false });
        if (!window.cadHasActiveFertilizerRate(cfg)) {
            if (hud) hud.style.display = 'none';
            return;
        }

        if (!hud) {
            hud = document.createElement('div');
            hud.id = 'cadFertMapHud';
            ['click', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'dblclick'].forEach((evt) => {
                hud.addEventListener(evt, (e) => e.stopPropagation());
            });
            wrapper.appendChild(hud);
        }

        const stats = window.cadComputeAllRidgesFertilizerStats(cfg);
        const primary = stats.totalsByItem[0];
        const moreCount = stats.totalsByItem.length > 1 ? ` 他${stats.totalsByItem.length - 1}種` : '';
        const rateStr = primary ? `${primary.name} ${primary.ratePerM2}${primary.unit}/m²` : '';
        const totalStr = primary ? `合計 ${primary.totalFormatted}` : '';
        const subStr = `${stats.ridgeCount}本・${stats.totalAreaM2}m²`;
        const showOnMap = cfg.showOnMap !== false;

        hud.style.display = 'flex';
        hud.innerHTML = `
            <button type="button" class="cadf-hud-main" id="cadfHudOpenBtn" title="施肥量計算モーダルを開く">
                <span class="cadf-hud-icon">🧪</span>
                <span class="cadf-hud-text">
                    <strong>${escapeHtml(rateStr)}${escapeHtml(moreCount)}</strong>
                    <span class="cadf-hud-sep">｜</span>
                    <span class="cadf-hud-total">${escapeHtml(totalStr)}</span>
                    <span class="cadf-hud-sub">(${escapeHtml(subStr)})</span>
                </span>
            </button>
            <button type="button" class="cadf-hud-toggle ${showOnMap ? 'is-on' : ''}" id="cadfHudMapToggleBtn" title="マップ上の各畝への施肥量表示を切り替え">
                ${showOnMap ? '🏷 表示中' : '🏷 非表示'}
            </button>
        `;

        const openBtn = hud.querySelector('#cadfHudOpenBtn');
        if (openBtn) {
            openBtn.onclick = (e) => {
                e.stopPropagation();
                window.openCadFertilizerModal();
            };
        }
        const toggleBtn = hud.querySelector('#cadfHudMapToggleBtn');
        if (toggleBtn) {
            toggleBtn.onclick = (e) => {
                e.stopPropagation();
                const current = window.cadGetFertilizerConfig({ createIfMissing: false });
                if (!current) return;
                current.showOnMap = !showOnMap;
                window.cadSetFertilizerConfig(current, { recordHistory: true });
            };
        }
    };

    window.cadRenderFertilizerSaveTabBadge = function cadRenderFertilizerSaveTabBadge() {
        const mode5 = document.getElementById('cadMode5');
        if (!mode5) return;
        let box = document.getElementById('cadFertilizerSaveTabBox');
        if (!box) {
            box = document.createElement('div');
            box.id = 'cadFertilizerSaveTabBox';
            const plantingBox = document.getElementById('cadPlantingSaveTabBox');
            if (plantingBox && plantingBox.parentNode === mode5) {
                plantingBox.insertAdjacentElement('afterend', box);
            } else {
                mode5.insertBefore(box, mode5.firstChild);
            }
        }

        const cfg = window.cadGetFertilizerConfig({ createIfMissing: false });
        if (!window.cadHasActiveFertilizerRate(cfg)) {
            box.innerHTML = `
                <div style="background:#261a14; border:1px solid #8d4e2a; border-radius:8px; padding:10px; margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                    <div style="font-size:12px; color:#fed7aa; line-height:1.4;">
                        🧪 <strong>施肥量計算</strong>：1m²の施肥量から1畝ごとの必要量を出せます
                    </div>
                    <button type="button" onclick="openCadFertilizerModal()" style="background:#e65100; color:#fff; border:none; padding:7px 12px; border-radius:6px; font-weight:bold; font-size:12px; cursor:pointer;">🧪 施肥設定を開く</button>
                </div>`;
            return;
        }

        const stats = window.cadComputeAllRidgesFertilizerStats(cfg);
        const basisTxt = stats.areaBasis === 'pitch' ? '畝間込み面積' : '畝実面積';
        const itemsSummary = stats.totalsByItem.map((t) =>
            `${escapeHtml(t.name)} ${t.ratePerM2}${escapeHtml(t.unit)}/m² → <strong>${escapeHtml(t.totalFormatted)}</strong>${t.bagsCeil ? ` (${t.bagsCeil}袋)` : ''}`
        ).join(' / ');

        box.innerHTML = `
            <div style="background:#2a1911; border:1px solid #ea580c; border-radius:8px; padding:10px; margin-bottom:10px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
                    <div style="font-size:12px; font-weight:bold; color:#fdba74;">
                        🧪 施肥設定済み（${escapeHtml(basisTxt)} / 図面と一緒に保存）
                    </div>
                    <button type="button" onclick="openCadFertilizerModal()" style="background:#e65100; color:#fff; border:none; padding:5px 10px; border-radius:5px; font-weight:bold; font-size:11px; cursor:pointer;">編集・1畝一覧</button>
                </div>
                <div style="font-size:11px; color:#f1f5f9; line-height:1.5;">
                    対象 ${stats.ridgeCount}本 (${stats.totalAreaM2}m²) ・ ${itemsSummary}
                </div>
            </div>`;
    };

    // =========================================================================
    // ミニマップ描画 & PNG施肥シート生成
    // =========================================================================

    function pointInPolyLocal_(pts, x, y) {
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const xi = pts[i].x, yi = pts[i].y;
            const xj = pts[j].x, yj = pts[j].y;
            const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    }

    function buildRidgeOverviewItems_(stats, cfg) {
        const rows = (stats && Array.isArray(stats.perRidge)) ? stats.perRidge : [];
        if (!rows.length) return [];

        let originLat = null;
        let originLng = null;
        rows.forEach((r) => {
            if (originLat != null) return;
            const rings = extractLatLngRings_(r.poly);
            if (rings.length && rings[0].length) {
                originLat = rings[0][0].lat;
                originLng = rings[0][0].lng;
            }
        });
        if (originLat == null) return [];

        const mPerDegLat = 111320;
        const mPerDegLng = 111320 * Math.cos((originLat * Math.PI) / 180);
        const items = [];

        rows.forEach((r, idx) => {
            const rings = extractLatLngRings_(r.poly);
            if (!rings.length || rings[0].length < 3) return;
            const local = rings[0].map((pt) => ({
                x: (pt.lng - originLng) * mPerDegLng,
                y: (pt.lat - originLat) * mPerDegLat
            }));
            let cx = 0;
            let cy = 0;
            local.forEach((p) => { cx += p.x; cy += p.y; });
            cx /= local.length;
            cy /= local.length;
            const fill = (typeof window.cadGetGroupColor === 'function')
                ? window.cadGetGroupColor(r.poly && r.poly.uneGroup)
                : '#8BC34A';

            let fertText = '';
            if (!r.excluded && r.amounts && r.amounts.length) {
                if (cfg && cfg.mapFocusItemId && cfg.mapFocusItemId !== 'all') {
                    const hit = r.amounts.find((a) => a.itemId === cfg.mapFocusItemId);
                    fertText = hit ? hit.formatted : r.amounts[0].formatted;
                } else {
                    fertText = r.amounts.length === 1
                        ? r.amounts[0].formatted
                        : r.amounts.slice(0, 2).map((a) => a.formatted).join('/');
                }
            }

            items.push({
                idx: idx,
                poly: r.poly,
                label: r.label,
                areaText: `${r.effectiveAreaM2}m²`,
                fertText: fertText,
                excluded: !!r.excluded,
                selected: !!(r.poly && _fertHighlightedPoly === r.poly),
                local: local,
                cx: cx,
                cy: cy,
                fill: fill || '#8BC34A'
            });
        });
        return items;
    }

    function drawRidgeOverviewOnCanvas_(canvas, stats, cfg, opts) {
        if (!canvas) return;
        const o = opts || {};
        const forExport = !!o.forExport;
        const items = buildRidgeOverviewItems_(stats, cfg);
        const dpr = forExport ? 1 : Math.min(window.devicePixelRatio || 1, 2);
        const logicalW = o.width || Math.max(280, canvas.clientWidth || 560);
        const logicalH = o.height || (items.length ? Math.max(180, Math.min(300, Math.round(logicalW * 0.46))) : 72);

        let ctx = o.ctx;
        let offsetX = o.x || 0;
        let offsetY = o.y || 0;

        if (!ctx) {
            canvas.width = Math.round(logicalW * dpr);
            canvas.height = Math.round(logicalH * dpr);
            ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.save();
            ctx.scale(dpr, dpr);
            offsetX = 0;
            offsetY = 0;
        } else {
            ctx.save();
        }

        ctx.fillStyle = '#efe6dc';
        ctx.fillRect(offsetX, offsetY, logicalW, logicalH);

        if (!items.length) {
            ctx.fillStyle = '#64748b';
            ctx.font = '12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('畝がまだないため配置図を表示できません', offsetX + logicalW * 0.5, offsetY + logicalH * 0.5);
            ctx.restore();
            if (!forExport) canvas._cadfHitItems = [];
            return;
        }

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        items.forEach((it) => {
            it.local.forEach((p) => {
                if (p.x < minX) minX = p.x;
                if (p.y < minY) minY = p.y;
                if (p.x > maxX) maxX = p.x;
                if (p.y > maxY) maxY = p.y;
            });
        });

        const pad = forExport ? 26 : 18;
        const spanX = Math.max(0.5, maxX - minX);
        const spanY = Math.max(0.5, maxY - minY);
        const scale = Math.min((logicalW - pad * 2) / spanX, (logicalH - pad * 2) / spanY);
        const padX = offsetX + (logicalW - spanX * scale) * 0.5;
        const padY = offsetY + (logicalH - spanY * scale) * 0.5;
        const toScreen = (p) => ({
            x: padX + (p.x - minX) * scale,
            y: padY + (maxY - p.y) * scale
        });

        const hitItems = [];
        const drawOne = (it, asSelected) => {
            const screenPts = it.local.map(toScreen);
            ctx.beginPath();
            screenPts.forEach((p, i) => {
                if (i === 0) ctx.moveTo(p.x, p.y);
                else ctx.lineTo(p.x, p.y);
            });
            ctx.closePath();
            ctx.fillStyle = it.excluded ? 'rgba(148, 163, 184, 0.55)' : it.fill;
            ctx.globalAlpha = asSelected ? 0.94 : (it.excluded ? 0.45 : 0.76);
            ctx.fill();
            ctx.globalAlpha = 1;
            if (asSelected) {
                ctx.strokeStyle = '#FFEB3B';
                ctx.lineWidth = 3;
            } else {
                ctx.strokeStyle = it.excluded ? '#94a3b8' : '#33691E';
                ctx.lineWidth = 1.4;
            }
            ctx.stroke();

            const c = toScreen({ x: it.cx, y: it.cy });
            const titleFontSize = forExport ? 13 : (asSelected ? 12 : 10);
            const fertFontSize = forExport ? 12 : 10;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';

            if (it.fertText) {
                ctx.font = `bold ${titleFontSize}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'rgba(0,0,0,0.65)';
                ctx.strokeText(String(it.label), c.x, c.y - fertFontSize * 0.62);
                ctx.fillStyle = asSelected ? '#FFEB3B' : '#ffffff';
                ctx.fillText(String(it.label), c.x, c.y - fertFontSize * 0.62);

                ctx.font = `bold ${fertFontSize}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'rgba(0,0,0,0.75)';
                ctx.strokeText(it.fertText, c.x, c.y + titleFontSize * 0.65);
                ctx.fillStyle = '#FFE082';
                ctx.fillText(it.fertText, c.x, c.y + titleFontSize * 0.65);
            } else {
                ctx.font = `bold ${titleFontSize}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'rgba(0,0,0,0.6)';
                ctx.strokeText(String(it.label), c.x, c.y);
                ctx.fillStyle = asSelected ? '#FFEB3B' : '#ffffff';
                ctx.fillText(String(it.label), c.x, c.y);
            }

            hitItems.push({
                poly: it.poly,
                idx: it.idx,
                screenPts: screenPts
            });
        };

        items.filter((it) => !it.selected).forEach((it) => drawOne(it, false));
        items.filter((it) => it.selected).forEach((it) => drawOne(it, true));

        ctx.restore();
        if (!forExport) {
            canvas._cadfHitItems = hitItems;
            canvas._cadfLogical = { w: logicalW, h: logicalH };
        }
    }

    function bindFertOverviewCanvasOnce_(canvas) {
        if (!canvas || canvas._cadfBound) return;
        canvas._cadfBound = true;
        canvas.addEventListener('click', (ev) => {
            const items = canvas._cadfHitItems || [];
            if (!items.length) return;
            const rect = canvas.getBoundingClientRect();
            const logical = canvas._cadfLogical || { w: rect.width, h: rect.height };
            const x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * logical.w;
            const y = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * logical.h;
            let hit = null;
            for (let i = items.length - 1; i >= 0; i--) {
                if (pointInPolyLocal_(items[i].screenPts, x, y)) {
                    hit = items[i];
                    break;
                }
            }
            if (!hit || !hit.poly) return;
            _fertHighlightedPoly = (_fertHighlightedPoly === hit.poly) ? null : hit.poly;
            renderFertModalResults();
            if (_fertHighlightedPoly) {
                const modal = document.getElementById('cadFertilizerModal');
                const rowEl = modal && modal.querySelector(`tr[data-cadf-row-idx="${hit.idx}"]`);
                if (rowEl && typeof rowEl.scrollIntoView === 'function') {
                    rowEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                }
            }
        });
    }

    window.cadCopyFertilizerSummaryText = async function cadCopyFertilizerSummaryText() {
        const cfg = _fertModalDraft
            ? window.cadNormalizeFertilizerConfig(_fertModalDraft)
            : window.cadGetFertilizerConfig({ createIfMissing: true });
        const stats = window.cadComputeAllRidgesFertilizerStats(cfg);
        const fieldName = (document.getElementById('cadTargetName')?.textContent || '').trim() || '圃場';
        const basisTxt = stats.areaBasis === 'pitch'
            ? `畝間込み（畝間${stats.pitchCm || '—'}cm）`
            : '畝面積（実測ポリゴン）';

        const lines = [];
        lines.push(`【施肥量計算】${fieldName}`);
        lines.push(`面積基準: ${basisTxt} / 対象: ${stats.ridgeCount}本 (${stats.totalAreaM2}m² / ${stats.totalAreaA}a)`);
        if (stats.totalsByItem.length) {
            lines.push('');
            lines.push('▼ 肥料設定・合計必要量');
            stats.totalsByItem.forEach((t) => {
                const bagTxt = t.bagsCeil ? ` / ${t.bagWeightKg}kg袋×${t.bagsCeil}袋(${t.bagsExact}袋分)` : '';
                lines.push(`・${t.name}: ${t.ratePerM2}${t.unit}/m² → 合計 ${t.totalFormatted}（1畝平均 ${t.avgPerRidgeFormatted}${bagTxt}）`);
            });
            lines.push('');
            lines.push('▼ 1畝ごとの施肥量');
            stats.perRidge.forEach((r) => {
                if (r.excluded) {
                    lines.push(`${r.label} (${r.effectiveAreaM2}m²): 除外`);
                } else {
                    const amts = r.amounts.map((a) => (stats.activeItems.length > 1 ? `${a.name} ${a.formatted}` : a.formatted)).join(' / ');
                    lines.push(`${r.label} (${r.lengthM}m・${r.effectiveAreaM2}m²): ${amts}`);
                }
            });
        } else {
            lines.push('※ 1m²あたりの施肥量が未入力です');
        }
        if (cfg.memo) {
            lines.push('');
            lines.push(`メモ: ${cfg.memo}`);
        }

        const text = lines.join('\n');
        let copied = false;
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                copied = true;
            }
        } catch (e) {}
        if (!copied) {
            try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.cssText = 'position:fixed; left:-9999px; top:0;';
                document.body.appendChild(ta);
                ta.select();
                copied = document.execCommand('copy');
                ta.remove();
            } catch (e) {}
        }

        const btn = document.getElementById('cadfCopyBtn');
        if (btn && copied) {
            const orig = btn.textContent;
            btn.textContent = '✅ コピーしました';
            setTimeout(() => {
                if (btn) btn.textContent = orig;
            }, 1800);
        } else if (!copied) {
            alert(text);
        }
    };

    window.cadDownloadFertilizerPng = function cadDownloadFertilizerPng() {
        const cfg = _fertModalDraft
            ? window.cadNormalizeFertilizerConfig(_fertModalDraft)
            : window.cadGetFertilizerConfig({ createIfMissing: true });
        const stats = window.cadComputeAllRidgesFertilizerStats(cfg);
        const fieldName = (document.getElementById('cadTargetName')?.textContent || '').trim() || '圃場';
        const today = new Date().toISOString().slice(0, 10);
        const basisTxt = stats.areaBasis === 'pitch'
            ? `畝間込み面積（畝間 ${stats.pitchCm || '—'}cm）`
            : '畝面積（実測ポリゴン）';

        const activeRidges = stats.perRidge.filter((r) => !r.excluded);
        const maxDisplayRows = 42;
        const shownRidges = activeRidges.slice(0, maxDisplayRows);
        const twoCol = shownRidges.length > 21;
        const rowCountPerCol = twoCol ? Math.ceil(shownRidges.length / 2) : Math.max(1, shownRidges.length);
        const rowH = 26;
        const tableH = Math.max(220, 76 + rowCountPerCol * rowH + (activeRidges.length > maxDisplayRows ? 26 : 0));

        const W = 1400;
        const topSectionY = 104;
        const topSectionH = 380;
        const tableY = topSectionY + topSectionH + 20;
        const H = Math.max(820, tableY + tableH + 28);

        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, W, H);

        // ヘッダー
        ctx.fillStyle = '#bf360c';
        ctx.fillRect(0, 0, W, 86);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 26px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`🧪 施肥量計算シート（1m² → 1畝ごと）  |  ${fieldName}`, 28, 30);
        ctx.font = '15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.fillStyle = '#ffedd5';
        ctx.fillText(`面積基準: ${basisTxt}   /   対象: ${stats.ridgeCount}本 (${stats.totalAreaM2}m² / ${stats.totalAreaA}a)   /   出力日: ${today}`, 28, 62);

        // 左上: 畝配置図
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(24, topSectionY, 760, topSectionH);
        drawRidgeOverviewOnCanvas_(canvas, stats, cfg, {
            ctx: ctx,
            x: 25,
            y: topSectionY + 1,
            width: 758,
            height: topSectionH - 2,
            forExport: true
        });

        // 右上: 合計サマリー
        const sx = 804;
        const sw = W - 24 - sx;
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(sx, topSectionY, sw, topSectionH);
        ctx.strokeStyle = '#cbd5e1';
        ctx.strokeRect(sx, topSectionY, sw, topSectionH);

        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('合計必要量サマリー', sx + 18, topSectionY + 16);

        ctx.fillStyle = '#475569';
        ctx.font = '13px sans-serif';
        ctx.fillText(`対象畝数: ${stats.ridgeCount}本（除外 ${stats.excludedRidgeCount}本）  /  総面積: ${stats.totalAreaM2}m² (${stats.totalAreaA}a)`, sx + 18, topSectionY + 46);
        ctx.fillText(`1畝平均面積: ${stats.avgAreaM2}m²  /  総延長: ${stats.totalLengthM}m`, sx + 18, topSectionY + 66);

        let ry = topSectionY + 98;
        if (!stats.totalsByItem.length) {
            ctx.fillStyle = '#94a3b8';
            ctx.font = '14px sans-serif';
            ctx.fillText('1m²あたりの施肥量が未入力です', sx + 18, ry);
        } else {
            stats.totalsByItem.slice(0, 5).forEach((t) => {
                ctx.fillStyle = '#fff7ed';
                ctx.fillRect(sx + 16, ry, sw - 32, 42);
                ctx.strokeStyle = '#fdba74';
                ctx.strokeRect(sx + 16, ry, sw - 32, 42);

                ctx.fillStyle = '#7c2d12';
                ctx.font = 'bold 14px sans-serif';
                ctx.textAlign = 'left';
                ctx.fillText(`${t.name} (${t.ratePerM2}${t.unit}/m²)`, sx + 26, ry + 7);

                ctx.fillStyle = '#475569';
                ctx.font = '12px sans-serif';
                const bagStr = t.bagsCeil ? `  /  ${t.bagWeightKg}kg袋 × ${t.bagsCeil}袋` : '';
                ctx.fillText(`1畝平均 ${t.avgPerRidgeFormatted}${bagStr}`, sx + 26, ry + 25);

                ctx.fillStyle = '#c2410c';
                ctx.font = 'bold 20px sans-serif';
                ctx.textAlign = 'right';
                ctx.fillText(t.totalFormatted, sx + sw - 26, ry + 11);

                ry += 48;
            });
        }

        if (cfg.memo && ry < topSectionY + topSectionH - 34) {
            ctx.fillStyle = '#334155';
            ctx.font = 'bold 12px sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText('📝 メモ: ' + cfg.memo.slice(0, 60), sx + 18, topSectionY + topSectionH - 24);
        }

        // 下段: 1畝ごとの施肥量テーブル
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(24, tableY, W - 48, tableH);
        ctx.strokeStyle = '#cbd5e1';
        ctx.strokeRect(24, tableY, W - 48, tableH);

        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 16px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('1畝ごとの施肥量一覧', 40, tableY + 14);

        const drawSubTable = (list, tx, ty, tw) => {
            ctx.fillStyle = '#e2e8f0';
            ctx.fillRect(tx, ty, tw, 26);
            ctx.fillStyle = '#334155';
            ctx.font = 'bold 12px sans-serif';
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            ctx.fillText('畝', tx + 8, ty + 13);
            ctx.textAlign = 'right';
            ctx.fillText('長さ / 面積', tx + tw * 0.46, ty + 13);
            ctx.fillText('施肥量', tx + tw - 8, ty + 13);

            list.forEach((r, idx) => {
                const y = ty + 26 + idx * rowH;
                if (idx % 2 === 1) {
                    ctx.fillStyle = '#f8fafc';
                    ctx.fillRect(tx, y, tw, rowH);
                }
                ctx.strokeStyle = '#e2e8f0';
                ctx.beginPath();
                ctx.moveTo(tx, y + rowH);
                ctx.lineTo(tx + tw, y + rowH);
                ctx.stroke();

                ctx.fillStyle = '#0f172a';
                ctx.font = 'bold 12px sans-serif';
                ctx.textAlign = 'left';
                ctx.fillText(String(r.label).slice(0, 14), tx + 8, y + rowH * 0.5);

                ctx.fillStyle = '#475569';
                ctx.font = '12px sans-serif';
                ctx.textAlign = 'right';
                ctx.fillText(`${r.lengthM}m / ${r.effectiveAreaM2}m²`, tx + tw * 0.46, y + rowH * 0.5);

                ctx.fillStyle = '#c2410c';
                ctx.font = 'bold 12px sans-serif';
                const amtStr = r.amounts.length
                    ? r.amounts.map((a) => (stats.activeItems.length > 1 ? `${a.name.slice(0, 4)}:${a.formatted}` : a.formatted)).join(' ')
                    : '—';
                ctx.fillText(amtStr, tx + tw - 8, y + rowH * 0.5);
            });
        };

        const innerTop = tableY + 42;
        if (twoCol) {
            const half = Math.ceil(shownRidges.length / 2);
            const colW = (W - 48 - 32 - 20) / 2;
            drawSubTable(shownRidges.slice(0, half), 40, innerTop, colW);
            drawSubTable(shownRidges.slice(half), 40 + colW + 20, innerTop, colW);
        } else {
            drawSubTable(shownRidges, 40, innerTop, W - 80);
        }

        if (activeRidges.length > maxDisplayRows) {
            ctx.fillStyle = '#64748b';
            ctx.font = '12px sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(`※ 全${activeRidges.length}本のうち先頭${maxDisplayRows}本を表示しています（全件はコピー機能で取得できます）`, 40, tableY + tableH - 18);
        }

        const rawField = fieldName.replace(/[\\/:*?"<>|\s]+/g, '_');
        const dateTag = today.replace(/-/g, '');
        const fileName = `施肥量シート_${rawField}_${dateTag}.png`;
        const triggerDownload = (url) => {
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            a.remove();
        };

        if (canvas.toBlob) {
            canvas.toBlob((blob) => {
                if (!blob) {
                    triggerDownload(canvas.toDataURL('image/png'));
                    return;
                }
                const url = URL.createObjectURL(blob);
                triggerDownload(url);
                setTimeout(() => URL.revokeObjectURL(url), 4000);
            }, 'image/png');
        } else {
            triggerDownload(canvas.toDataURL('image/png'));
        }
    };

    // =========================================================================
    // 施肥量計算モーダルUI
    // =========================================================================

    function ensureCadFertilizerModal_() {
        let modal = document.getElementById('cadFertilizerModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'cadFertilizerModal';
        modal.style.display = 'none';
        modal.innerHTML = `
            <div class="cadf-header">
                <div class="cadf-title-wrap">
                    <span class="cadf-title">🧪 施肥量計算（1m² → 1畝ごと）</span>
                    <span id="cadfFieldLabel" class="cadf-field-label"></span>
                </div>
                <div class="cadf-header-actions">
                    <button type="button" id="cadfCopyBtn" class="cadf-btn cadf-btn-amber">📋 コピー</button>
                    <button type="button" id="cadfDownloadPngBtn" class="cadf-btn cadf-btn-teal">📥 PNG保存</button>
                    <button type="button" id="cadfCloseBtn" class="cadf-btn cadf-btn-red">閉じる</button>
                </div>
            </div>
            <div class="cadf-body">
                <div class="cadf-form-col">
                    <div class="cadf-section">
                        <div class="cadf-section-head">
                            <span class="cadf-section-title">1m²あたりの施肥量</span>
                            <button type="button" id="cadfAddItemBtn" class="cadf-chip cadf-chip-add">＋ 肥料を追加</button>
                        </div>
                        <div id="cadfItemsWrap" class="cadf-items-wrap"></div>
                    </div>

                    <div class="cadf-section">
                        <div class="cadf-section-title">計算条件・マップ表示</div>
                        <div class="cadf-field" style="margin-bottom:8px;">
                            <span>面積の基準</span>
                            <div class="cadf-basis-row">
                                <button type="button" class="cadf-chip" data-cadf-basis="bed">🟫 畝面積（実測ポリゴン）</button>
                                <button type="button" class="cadf-chip" data-cadf-basis="pitch" id="cadfBasisPitchBtn">📏 畝間込み</button>
                            </div>
                        </div>
                        <div class="cadf-formula-note">
                            計算式：1畝の施肥量 ＝ 1m²あたりの施肥量 × 1畝の面積(m²)
                        </div>
                        <label class="cadf-check" style="margin-top:8px;">
                            <input type="checkbox" id="cadfExcludeNonPlanting">
                            <span>「空け」「端」グループ・植えない畝は計算から除外する</span>
                        </label>
                        <label class="cadf-check" style="margin-top:6px;">
                            <input type="checkbox" id="cadfShowOnMap">
                            <span>2D CADマップ上の各畝に施肥量を表示する</span>
                        </label>
                    </div>

                    <div class="cadf-section">
                        <div class="cadf-section-title">施肥メモ</div>
                        <label class="cadf-field">
                            <textarea id="cadfMemo" rows="2" placeholder="例: 定植1週間前に全面混和 / 元肥一発"></textarea>
                        </label>
                    </div>
                </div>

                <div class="cadf-result-col">
                    <div id="cadfWarnBanner" class="cadf-warn-banner" style="display:none;"></div>
                    <div id="cadfStatsGrid" class="cadf-stats-grid"></div>

                    <div class="cadf-map-card" id="cadfRidgeMapCard">
                        <div class="cadf-map-head">
                            <span class="cadf-map-title">🗺 畝ごとの施肥量マップ</span>
                            <div id="cadfMapFocusChips" class="cadf-focus-chips"></div>
                        </div>
                        <canvas id="cadfRidgeMapCanvas"></canvas>
                    </div>

                    <div class="cadf-table-card">
                        <div class="cadf-table-head">
                            <span>📋 1畝ごとの施肥量一覧</span>
                            <span id="cadfTableCountHint" class="cadf-table-hint"></span>
                        </div>
                        <div id="cadfPerRidgeTableWrap" class="cadf-table-wrap"></div>
                    </div>
                </div>
            </div>
            <div class="cadf-footer">
                <button type="button" id="cadfClearBtn" class="cadf-btn cadf-btn-slate">🗑️ 施肥設定をクリア</button>
                <button type="button" id="cadfApplyBtn" class="cadf-btn cadf-btn-orange cadf-btn-lg">✅ CADに適用（図面保存時にDBへ保存）</button>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector('#cadfCloseBtn').onclick = () => window.closeCadFertilizerModal();
        modal.querySelector('#cadfCopyBtn').onclick = () => window.cadCopyFertilizerSummaryText();
        modal.querySelector('#cadfDownloadPngBtn').onclick = () => window.cadDownloadFertilizerPng();

        modal.querySelector('#cadfAddItemBtn').onclick = () => {
            if (!_fertModalDraft) return;
            if (_fertModalDraft.items.length >= MAX_ITEMS) return;
            let n = _fertModalDraft.items.length + 1;
            const ids = new Set(_fertModalDraft.items.map((it) => it.id));
            while (ids.has('fert_' + n)) n++;
            _fertModalDraft.items.push(createEmptyItem(n));
            renderFertItemRows();
            renderFertModalResults();
        };

        modal.querySelectorAll('[data-cadf-basis]').forEach((btn) => {
            btn.onclick = () => {
                if (!_fertModalDraft) return;
                _fertModalDraft.areaBasis = btn.dataset.cadfBasis === 'pitch' ? 'pitch' : 'bed';
                syncFertOptionsFromDraft();
                renderFertModalResults();
            };
        });

        modal.querySelector('#cadfExcludeNonPlanting').addEventListener('change', (e) => {
            if (!_fertModalDraft) return;
            _fertModalDraft.excludeNonPlantingGroups = !!e.target.checked;
            renderFertModalResults();
        });

        modal.querySelector('#cadfShowOnMap').addEventListener('change', (e) => {
            if (!_fertModalDraft) return;
            _fertModalDraft.showOnMap = !!e.target.checked;
            renderFertModalResults();
        });

        modal.querySelector('#cadfMemo').addEventListener('input', (e) => {
            if (!_fertModalDraft) return;
            _fertModalDraft.memo = e.target.value;
        });

        modal.querySelector('#cadfClearBtn').onclick = () => {
            window.cadSetFertilizerConfig(null, { recordHistory: true });
            window.closeCadFertilizerModal();
        };

        modal.querySelector('#cadfApplyBtn').onclick = () => {
            if (!_fertModalDraft) return;
            const norm = window.cadNormalizeFertilizerConfig(_fertModalDraft);
            window.cadSetFertilizerConfig(norm, { recordHistory: true });
            window.closeCadFertilizerModal();
        };

        window.addEventListener('resize', () => {
            const m = document.getElementById('cadFertilizerModal');
            if (m && m.style.display !== 'none') {
                renderFertModalResults();
            }
        });

        return modal;
    }

    function renderFertItemRows() {
        const modal = document.getElementById('cadFertilizerModal');
        if (!modal || !_fertModalDraft) return;
        const wrap = modal.querySelector('#cadfItemsWrap');
        const addBtn = modal.querySelector('#cadfAddItemBtn');
        if (addBtn) {
            addBtn.disabled = _fertModalDraft.items.length >= MAX_ITEMS;
            addBtn.style.opacity = _fertModalDraft.items.length >= MAX_ITEMS ? '0.45' : '1';
        }

        if (!_fertModalDraft.items.length) {
            _fertModalDraft.items.push(createEmptyItem(1));
        }

        wrap.innerHTML = _fertModalDraft.items.map((it, idx) => {
            const hint = formatRatePer10aHint_(Number(it.ratePerM2), it.unit);
            const presetBtns = QUICK_RATE_PRESETS.map((pr) => {
                const on = Number(it.ratePerM2) === pr.rate && it.unit === pr.unit;
                return `<button type="button" class="cadf-chip cadf-chip-sm ${on ? 'is-active' : ''}" data-cadf-preset="${idx}:${pr.rate}:${pr.unit}">${pr.label}</button>`;
            }).join('');
            const unitOpts = VALID_UNITS.map((u) =>
                `<option value="${u}" ${it.unit === u ? 'selected' : ''}>${u}/m²</option>`
            ).join('');
            const removeBtn = _fertModalDraft.items.length > 1
                ? `<button type="button" class="cadf-item-del" data-cadf-del="${idx}" title="この肥料を削除">✕</button>`
                : '';

            return `
                <div class="cadf-item-card" data-cadf-item-idx="${idx}">
                    <div class="cadf-item-top">
                        <span class="cadf-item-num">肥料 ${idx + 1}</span>
                        <input type="text" class="cadf-item-name" data-cadf-name="${idx}" value="${escapeHtml(it.name)}" placeholder="例: 化成肥料 / 元肥">
                        ${removeBtn}
                    </div>
                    <div class="cadf-item-rate-row">
                        <label class="cadf-field cadf-rate-field">
                            <span>1m²あたりの施肥量</span>
                            <div class="cadf-rate-input-group">
                                <input type="number" inputmode="decimal" step="any" min="0" class="cadf-rate-input" data-cadf-rate="${idx}" value="${it.ratePerM2 != null ? it.ratePerM2 : ''}" placeholder="例: 100">
                                <select class="cadf-unit-select" data-cadf-unit="${idx}">${unitOpts}</select>
                            </div>
                        </label>
                        <label class="cadf-field cadf-bag-field">
                            <span>1袋(kg) 任意</span>
                            <input type="number" inputmode="decimal" step="any" min="0" class="cadf-bag-input" data-cadf-bag="${idx}" value="${it.bagWeightKg != null ? it.bagWeightKg : ''}" placeholder="例: 20">
                        </label>
                    </div>
                    <div class="cadf-preset-row">${presetBtns}</div>
                    <div class="cadf-10a-hint" data-cadf-hint="${idx}">${hint ? escapeHtml(hint) : '数値または上のボタンを選ぶと1畝ごとの量が出ます'}</div>
                </div>`;
        }).join('');

        wrap.querySelectorAll('[data-cadf-name]').forEach((inp) => {
            inp.addEventListener('input', () => {
                const idx = parseInt(inp.dataset.cadfName, 10);
                if (_fertModalDraft.items[idx]) _fertModalDraft.items[idx].name = inp.value;
                renderFertModalResults();
            });
        });

        wrap.querySelectorAll('[data-cadf-rate]').forEach((inp) => {
            inp.addEventListener('input', () => {
                const idx = parseInt(inp.dataset.cadfRate, 10);
                const item = _fertModalDraft.items[idx];
                if (!item) return;
                const val = parseFloat(inp.value);
                item.ratePerM2 = (inp.value !== '' && Number.isFinite(val) && val > 0) ? val : null;
                updateItemRowHintAndPresets_(idx);
                renderFertModalResults();
            });
        });

        wrap.querySelectorAll('[data-cadf-unit]').forEach((sel) => {
            sel.addEventListener('change', () => {
                const idx = parseInt(sel.dataset.cadfUnit, 10);
                const item = _fertModalDraft.items[idx];
                if (!item) return;
                item.unit = VALID_UNITS.indexOf(sel.value) >= 0 ? sel.value : 'g';
                updateItemRowHintAndPresets_(idx);
                renderFertModalResults();
            });
        });

        wrap.querySelectorAll('[data-cadf-bag]').forEach((inp) => {
            inp.addEventListener('input', () => {
                const idx = parseInt(inp.dataset.cadfBag, 10);
                const item = _fertModalDraft.items[idx];
                if (!item) return;
                const val = parseFloat(inp.value);
                item.bagWeightKg = (inp.value !== '' && Number.isFinite(val) && val > 0) ? val : null;
                renderFertModalResults();
            });
        });

        wrap.querySelectorAll('[data-cadf-preset]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const parts = btn.dataset.cadfPreset.split(':');
                const idx = parseInt(parts[0], 10);
                const rate = parseFloat(parts[1]);
                const unit = parts[2];
                const item = _fertModalDraft.items[idx];
                if (!item) return;
                item.ratePerM2 = rate;
                item.unit = unit;
                const rateInp = wrap.querySelector(`[data-cadf-rate="${idx}"]`);
                const unitSel = wrap.querySelector(`[data-cadf-unit="${idx}"]`);
                if (rateInp) rateInp.value = String(rate);
                if (unitSel) unitSel.value = unit;
                updateItemRowHintAndPresets_(idx);
                renderFertModalResults();
            });
        });

        wrap.querySelectorAll('[data-cadf-del]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.cadfDel, 10);
                if (_fertModalDraft.items.length <= 1) return;
                _fertModalDraft.items.splice(idx, 1);
                renderFertItemRows();
                renderFertModalResults();
            });
        });
    }

    function updateItemRowHintAndPresets_(idx) {
        const modal = document.getElementById('cadFertilizerModal');
        if (!modal || !_fertModalDraft || !_fertModalDraft.items[idx]) return;
        const it = _fertModalDraft.items[idx];
        const hintEl = modal.querySelector(`[data-cadf-hint="${idx}"]`);
        if (hintEl) {
            const h = formatRatePer10aHint_(Number(it.ratePerM2), it.unit);
            hintEl.textContent = h || '数値または上のボタンを選ぶと1畝ごとの量が出ます';
        }
        const card = modal.querySelector(`[data-cadf-item-idx="${idx}"]`);
        if (card) {
            card.querySelectorAll('[data-cadf-preset]').forEach((btn) => {
                const parts = btn.dataset.cadfPreset.split(':');
                const rate = parseFloat(parts[1]);
                const unit = parts[2];
                btn.classList.toggle('is-active', Number(it.ratePerM2) === rate && it.unit === unit);
            });
        }
    }

    function syncFertOptionsFromDraft() {
        const modal = document.getElementById('cadFertilizerModal');
        if (!modal || !_fertModalDraft) return;
        const pitchCm = getPitchCmForAreaBasis_();
        const pitchBtn = modal.querySelector('#cadfBasisPitchBtn');
        if (pitchBtn) {
            pitchBtn.textContent = pitchCm ? `📏 畝間込み（畝間 ${pitchCm}cm）` : '📏 畝間込み（畝間×長さ）';
            pitchBtn.disabled = !(pitchCm > 0);
            pitchBtn.style.opacity = pitchCm > 0 ? '1' : '0.45';
            if (!(pitchCm > 0) && _fertModalDraft.areaBasis === 'pitch') {
                _fertModalDraft.areaBasis = 'bed';
            }
        }
        modal.querySelectorAll('[data-cadf-basis]').forEach((b) => {
            b.classList.toggle('is-active', b.dataset.cadfBasis === _fertModalDraft.areaBasis);
        });
        modal.querySelector('#cadfExcludeNonPlanting').checked = !!_fertModalDraft.excludeNonPlantingGroups;
        modal.querySelector('#cadfShowOnMap').checked = _fertModalDraft.showOnMap !== false;
        modal.querySelector('#cadfMemo').value = _fertModalDraft.memo || '';
    }

    function renderFertModalResults() {
        const modal = document.getElementById('cadFertilizerModal');
        if (!modal || !_fertModalDraft) return;

        const cfg = window.cadNormalizeFertilizerConfig(_fertModalDraft);
        const stats = window.cadComputeAllRidgesFertilizerStats(cfg);

        // 警告バナー
        const warnEl = modal.querySelector('#cadfWarnBanner');
        const warnings = [];
        if (stats.perRidge.length === 0) {
            warnings.push('CADに畝がまだ生成されていません。先に「① 生成」で畝を作ると1畝ごとの施肥量が自動計算されます。');
        } else if (!stats.activeItems.length) {
            warnings.push('上の「1m²あたりの施肥量」に数値を入力（または 50g / 100g 等のボタンをタップ）してください。');
        }
        if (warnings.length) {
            warnEl.style.display = 'block';
            warnEl.innerHTML = warnings.map((w) => `<div>💡 ${escapeHtml(w)}</div>`).join('');
        } else {
            warnEl.style.display = 'none';
            warnEl.innerHTML = '';
        }

        // KPIカード
        const gridEl = modal.querySelector('#cadfStatsGrid');
        const basisShort = stats.areaBasis === 'pitch' ? '畝間込み' : '畝実面積';
        const firstTotal = stats.totalsByItem[0];
        const kpis = [
            `<div class="cadf-kpi">
                <div class="cadf-kpi-label">対象畝数 / 合計面積 (${escapeHtml(basisShort)})</div>
                <div class="cadf-kpi-val">${stats.ridgeCount}本 / ${stats.totalAreaM2}m²</div>
                <div class="cadf-kpi-sub">${stats.totalAreaA}a / 総延長 ${stats.totalLengthM}m${stats.excludedRidgeCount ? ` / 除外 ${stats.excludedRidgeCount}本` : ''}</div>
            </div>`,
            `<div class="cadf-kpi">
                <div class="cadf-kpi-label">1畝あたりの平均</div>
                <div class="cadf-kpi-val">${firstTotal ? escapeHtml(firstTotal.avgPerRidgeFormatted) : `${stats.avgAreaM2}m²`}</div>
                <div class="cadf-kpi-sub">平均面積 ${stats.avgAreaM2}m²</div>
            </div>`
        ];

        stats.totalsByItem.forEach((t, idx) => {
            const bagLine = t.bagsCeil
                ? `<div class="cadf-kpi-sub">${t.bagWeightKg}kg袋 × <strong>${t.bagsCeil}袋</strong>（${t.bagsExact}袋分）</div>`
                : `<div class="cadf-kpi-sub">基準 ${t.ratePerM2}${escapeHtml(t.unit)}/m²</div>`;
            kpis.push(`
                <div class="cadf-kpi ${idx === 0 ? 'cadf-kpi-accent' : ''}">
                    <div class="cadf-kpi-label">合計：${escapeHtml(t.name)}</div>
                    <div class="cadf-kpi-val">${escapeHtml(t.totalFormatted)}</div>
                    ${bagLine}
                </div>`);
        });
        gridEl.innerHTML = kpis.join('');

        // マップ表示肥料セレクタ（2種以上時）
        const focusWrap = modal.querySelector('#cadfMapFocusChips');
        if (focusWrap) {
            if (stats.activeItems.length >= 2) {
                const btns = [`<button type="button" class="cadf-chip cadf-chip-sm ${cfg.mapFocusItemId === 'all' ? 'is-active' : ''}" data-cadf-focus="all">すべて</button>`];
                stats.activeItems.forEach((it, idx) => {
                    const label = it.name || `肥料${idx + 1}`;
                    btns.push(`<button type="button" class="cadf-chip cadf-chip-sm ${cfg.mapFocusItemId === it.id ? 'is-active' : ''}" data-cadf-focus="${escapeHtml(it.id)}">${escapeHtml(label)}</button>`);
                });
                focusWrap.innerHTML = btns.join('');
                focusWrap.querySelectorAll('[data-cadf-focus]').forEach((b) => {
                    b.onclick = () => {
                        _fertModalDraft.mapFocusItemId = b.dataset.cadfFocus;
                        renderFertModalResults();
                    };
                });
            } else {
                focusWrap.innerHTML = '';
            }
        }

        // ミニマップ描画
        const mapCard = modal.querySelector('#cadfRidgeMapCard');
        const mapCanvas = modal.querySelector('#cadfRidgeMapCanvas');
        if (mapCard && mapCanvas) {
            mapCard.style.display = stats.perRidge.length ? 'block' : 'none';
            if (stats.perRidge.length) {
                bindFertOverviewCanvasOnce_(mapCanvas);
                drawRidgeOverviewOnCanvas_(mapCanvas, stats, cfg, { forExport: false });
            }
        }

        // 1畝ごとテーブル
        const hintEl = modal.querySelector('#cadfTableCountHint');
        if (hintEl) {
            hintEl.textContent = stats.perRidge.length
                ? `対象 ${stats.ridgeCount}本${stats.excludedRidgeCount ? ` / 除外 ${stats.excludedRidgeCount}本` : ''}`
                : '';
        }

        const tableWrap = modal.querySelector('#cadfPerRidgeTableWrap');
        if (!stats.perRidge.length) {
            tableWrap.innerHTML = '<div style="padding:12px; color:#94a3b8; font-size:12px;">畝データがありません</div>';
            return;
        }

        const itemHeaders = stats.activeItems.map((it, i) =>
            `<th class="cadf-num-col">${escapeHtml(it.name || `肥料${i + 1}`)}</th>`
        ).join('');

        const bodyRows = stats.perRidge.map((r, idx) => {
            const isHi = _fertHighlightedPoly && _fertHighlightedPoly === r.poly;
            const cls = [r.excluded ? 'is-excluded' : '', isHi ? 'is-selected' : ''].filter(Boolean).join(' ');
            const amtCells = stats.activeItems.length
                ? (r.excluded
                    ? `<td colspan="${stats.activeItems.length}" class="cadf-num-col cadf-muted">除外</td>`
                    : r.amounts.map((a) => `<td class="cadf-num-col cadf-amt-cell">${escapeHtml(a.formatted)}</td>`).join(''))
                : `<td class="cadf-num-col cadf-muted">—</td>`;
            return `
                <tr class="${cls}" data-cadf-row-idx="${idx}">
                    <td>${escapeHtml(r.label)}</td>
                    <td class="cadf-num-col">${r.lengthM}m</td>
                    <td class="cadf-num-col">${r.widthCm}cm</td>
                    <td class="cadf-num-col">${r.effectiveAreaM2}m²</td>
                    ${amtCells}
                </tr>`;
        }).join('');

        const footCells = stats.totalsByItem.length
            ? stats.totalsByItem.map((t) => `<th class="cadf-num-col cadf-amt-cell">${escapeHtml(t.totalFormatted)}</th>`).join('')
            : `<th class="cadf-num-col">—</th>`;

        tableWrap.innerHTML = `
            <table class="cadf-table">
                <thead>
                    <tr>
                        <th>畝</th>
                        <th class="cadf-num-col">長さ</th>
                        <th class="cadf-num-col">幅</th>
                        <th class="cadf-num-col">面積</th>
                        ${itemHeaders || '<th class="cadf-num-col">施肥量</th>'}
                    </tr>
                </thead>
                <tbody>${bodyRows}</tbody>
                <tfoot>
                    <tr>
                        <th>合計 (${stats.ridgeCount}本)</th>
                        <th class="cadf-num-col">${stats.totalLengthM}m</th>
                        <th class="cadf-num-col">—</th>
                        <th class="cadf-num-col">${stats.totalAreaM2}m²</th>
                        ${footCells}
                    </tr>
                </tfoot>
            </table>`;

        tableWrap.querySelectorAll('tr[data-cadf-row-idx]').forEach((tr) => {
            tr.style.cursor = 'pointer';
            tr.addEventListener('click', () => {
                const idx = parseInt(tr.dataset.cadfRowIdx, 10);
                const rec = stats.perRidge[idx];
                if (!rec || !rec.poly) return;
                _fertHighlightedPoly = (_fertHighlightedPoly === rec.poly) ? null : rec.poly;
                renderFertModalResults();
            });
        });
    }

    window.openCadFertilizerModal = function openCadFertilizerModal() {
        if (!window.cadTargetId && !(window.cadUnePolygons && window.cadUnePolygons.length) && !(window.cadCustomShapes && window.cadCustomShapes.length)) {
            alert('先に農業CADで圃場を開いてください。');
            return;
        }
        const modal = ensureCadFertilizerModal_();
        const existing = window.cadGetFertilizerConfig({ createIfMissing: true });
        _fertModalDraft = window.cadNormalizeFertilizerConfig(existing);
        if (_fertModalDraft.items.length === 0) {
            _fertModalDraft.items.push(createEmptyItem(1));
        }

        // 選択中畝が1本あればハイライト
        _fertHighlightedPoly = null;
        if (typeof window.cadGetSelectedRidges_ === 'function') {
            const sel = window.cadGetSelectedRidges_();
            if (sel && sel.length === 1) _fertHighlightedPoly = sel[0];
        }

        const fieldLabel = document.getElementById('cadfFieldLabel');
        if (fieldLabel) {
            const txt = (document.getElementById('cadTargetName')?.textContent || '').trim();
            fieldLabel.textContent = txt ? `（${txt}）` : '';
        }

        modal.style.display = 'flex';
        renderFertItemRows();
        syncFertOptionsFromDraft();
        requestAnimationFrame(() => renderFertModalResults());
    };

    window.closeCadFertilizerModal = function closeCadFertilizerModal() {
        const modal = document.getElementById('cadFertilizerModal');
        if (modal) modal.style.display = 'none';
    };
})();
