/**
 * 農業CAD：栽植間隔イメージ生成・2D/3D苗配置・株数/資材試算・DB保存連携
 * cad.js 読込後にロードされるグローバルモジュール
 */
(function () {
    'use strict';

    const MULCH_COLOR_META = {
        black: { label: '黒', fill: '#263238', stroke: '#455a64', threeHex: 0x263238, threeRoughness: 0.58 },
        silver: { label: 'シルバー', fill: '#b0bec5', stroke: '#78909c', threeHex: 0xb0bec5, threeRoughness: 0.35 },
        white: { label: '白', fill: '#eceff1', stroke: '#b0bec5', threeHex: 0xeceff1, threeRoughness: 0.55 },
        green: { label: '緑', fill: '#2e7d32', stroke: '#1b5e20', threeHex: 0x2e7d32, threeRoughness: 0.62 },
        clear: { label: '透明', fill: 'rgba(189, 183, 107, 0.45)', stroke: '#8d8741', threeHex: 0x9e9d24, threeRoughness: 0.4 }
    };

    const PLANTING_PRESETS = [
        {
            id: '1row_brassica',
            label: '1条 (ブロッコリー/キャベツ)',
            cfg: { ridgePitchCm: 120, bedTopWidthCm: 70, ridgeHeightCm: 20, rows: 1, rowSpacingCm: 35, plantSpacingCm: 35, endMarginCm: 15, pattern: 'parallel', canopyDiameterCm: 45, mulchEnabled: true, mulchColor: 'black', mulchWidthCm: 120 }
        },
        {
            id: '2row_lettuce',
            label: '2条千鳥 (レタス)',
            cfg: { ridgePitchCm: 150, bedTopWidthCm: 90, ridgeHeightCm: 20, rows: 2, rowSpacingCm: 40, plantSpacingCm: 30, endMarginCm: 15, pattern: 'staggered', canopyDiameterCm: 30, mulchEnabled: true, mulchColor: 'black', mulchWidthCm: 135 }
        },
        {
            id: '2row_hakusai',
            label: '2条千鳥 (白菜)',
            cfg: { ridgePitchCm: 150, bedTopWidthCm: 95, ridgeHeightCm: 20, rows: 2, rowSpacingCm: 45, plantSpacingCm: 40, endMarginCm: 20, pattern: 'staggered', canopyDiameterCm: 42, mulchEnabled: true, mulchColor: 'black', mulchWidthCm: 135 }
        },
        {
            id: '4row_onion',
            label: '4条千鳥 (玉ねぎ)',
            cfg: { ridgePitchCm: 150, bedTopWidthCm: 100, ridgeHeightCm: 18, rows: 4, rowSpacingCm: 22, plantSpacingCm: 15, endMarginCm: 12, pattern: 'staggered', canopyDiameterCm: 16, mulchEnabled: true, mulchColor: 'black', mulchWidthCm: 135 }
        },
        {
            id: '3row_leaf',
            label: '3条並列 (葉物)',
            cfg: { ridgePitchCm: 120, bedTopWidthCm: 85, ridgeHeightCm: 15, rows: 3, rowSpacingCm: 25, plantSpacingCm: 15, endMarginCm: 12, pattern: 'parallel', canopyDiameterCm: 18, mulchEnabled: true, mulchColor: 'black', mulchWidthCm: 120 }
        }
    ];

    window.CAD_PLANTING_DEFAULTS = {
        enabled: true,
        crop: '',
        variety: '',
        ridgePitchCm: 150,
        bedTopWidthCm: 90,
        ridgeHeightCm: 20,
        rows: 2,
        rowSpacingCm: 40,
        plantSpacingCm: 30,
        endMarginCm: 15,
        pattern: 'staggered',
        canopyDiameterCm: 28,
        mulchEnabled: true,
        mulchColor: 'black',
        mulchWidthCm: 135,
        mulchRollLengthM: 200,
        trayHoles: 128,
        spareRatePct: 10,
        excludeNonPlantingGroups: true,
        showIn2D: false,
        showIn3D: true,
        memo: ''
    };

    window.CAD_PLANTING_MULCH_COLORS = MULCH_COLOR_META;
    window.CAD_PLANTING_PRESETS = PLANTING_PRESETS;

    let _plantingDotsCache = new WeakMap();
    let _plantingModalDraft = null;
    let _plantingModalLastStats = null;

    function clampNum(v, min, max, fallback) {
        const n = Number(v);
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
    }

    function clampInt(v, min, max, fallback) {
        const n = parseInt(v, 10);
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
    }

    function escapeHtml(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function getCadWidthFallbackCm() {
        try {
            if (typeof window.getCadWidthCm === 'function') {
                const w = Number(window.getCadWidthCm());
                if (w > 0) return w;
            }
            const el = document.getElementById('cadWidth');
            if (el && Number(el.value) > 0) return Number(el.value);
        } catch (e) {}
        return window.CAD_PLANTING_DEFAULTS.ridgePitchCm;
    }

    window.cadNormalizePlantingConfig = function cadNormalizePlantingConfig(raw) {
        const src = (raw && typeof raw === 'object') ? raw : {};
        const def = window.CAD_PLANTING_DEFAULTS;
        const ridgePitchCm = clampNum(src.ridgePitchCm, 40, 400, getCadWidthFallbackCm());
        const defaultBedTop = Math.min(ridgePitchCm - 10, Math.max(20, Math.round((ridgePitchCm * 0.6) / 5) * 5));
        const bedTopWidthCm = clampNum(src.bedTopWidthCm, 20, Math.max(20, ridgePitchCm - 10), defaultBedTop);
        const ridgeHeightCm = clampNum(src.ridgeHeightCm, 5, 50, def.ridgeHeightCm);
        const rows = clampInt(src.rows, 1, 6, def.rows);
        const defaultRowSpacing = rows >= 2
            ? Math.max(15, Math.round((bedTopWidthCm * 0.55) / Math.max(1, rows - 1) / 5) * 5)
            : def.rowSpacingCm;
        const rowSpacingCm = clampNum(src.rowSpacingCm, 8, 250, defaultRowSpacing);
        const plantSpacingCm = clampNum(src.plantSpacingCm, 5, 200, def.plantSpacingCm);
        const endMarginCm = clampNum(src.endMarginCm, 0, 200, def.endMarginCm);
        const pattern = src.pattern === 'parallel' ? 'parallel' : 'staggered';
        const canopyDiameterCm = clampNum(src.canopyDiameterCm, 5, 150, def.canopyDiameterCm);
        const mulchEnabled = src.mulchEnabled !== undefined ? !!src.mulchEnabled : def.mulchEnabled;
        const mulchColor = Object.prototype.hasOwnProperty.call(MULCH_COLOR_META, src.mulchColor)
            ? src.mulchColor
            : def.mulchColor;
        const mulchWidthCm = clampNum(src.mulchWidthCm, 50, 300, def.mulchWidthCm);
        const mulchRollLengthM = clampNum(src.mulchRollLengthM, 20, 500, def.mulchRollLengthM);
        const trayHoles = clampInt(src.trayHoles, 1, 512, def.trayHoles);
        const spareRatePct = clampNum(src.spareRatePct, 0, 50, def.spareRatePct);
        const excludeNonPlantingGroups = src.excludeNonPlantingGroups !== undefined ? !!src.excludeNonPlantingGroups : def.excludeNonPlantingGroups;
        const showIn2D = src.showIn2D !== undefined ? !!src.showIn2D : def.showIn2D;
        const showIn3D = src.showIn3D !== undefined ? !!src.showIn3D : def.showIn3D;

        return {
            enabled: src.enabled !== false,
            crop: String(src.crop || '').trim(),
            variety: String(src.variety || '').trim(),
            ridgePitchCm: Math.round(ridgePitchCm * 10) / 10,
            bedTopWidthCm: Math.round(bedTopWidthCm * 10) / 10,
            ridgeHeightCm: Math.round(ridgeHeightCm * 10) / 10,
            rows: rows,
            rowSpacingCm: Math.round(rowSpacingCm * 10) / 10,
            plantSpacingCm: Math.round(plantSpacingCm * 10) / 10,
            endMarginCm: Math.round(endMarginCm * 10) / 10,
            pattern: pattern,
            canopyDiameterCm: Math.round(canopyDiameterCm * 10) / 10,
            mulchEnabled: mulchEnabled,
            mulchColor: mulchColor,
            mulchWidthCm: Math.round(mulchWidthCm * 10) / 10,
            mulchRollLengthM: Math.round(mulchRollLengthM * 10) / 10,
            trayHoles: trayHoles,
            spareRatePct: Math.round(spareRatePct * 10) / 10,
            excludeNonPlantingGroups: excludeNonPlantingGroups,
            showIn2D: showIn2D,
            showIn3D: showIn3D,
            memo: String(src.memo || '').trim()
        };
    };

    function buildInitialConfigFromContext() {
        const seed = {};
        const cadWidth = getCadWidthFallbackCm();
        if (cadWidth > 0) seed.ridgePitchCm = cadWidth;

        const plan = window.cadLinkedCultivationPlan;
        if (plan && typeof plan === 'object') {
            if (Number(plan.rSpace) > 0) seed.ridgePitchCm = Number(plan.rSpace);
            if (Number(plan.pSpace) > 0) seed.plantSpacingCm = Number(plan.pSpace);
            if (parseInt(plan.rows, 10) > 0) seed.rows = parseInt(plan.rows, 10);
            if (parseInt(plan.holes, 10) > 0) seed.trayHoles = parseInt(plan.holes, 10);
            if (plan.crop) seed.crop = String(plan.crop).trim();
            if (plan.variety) seed.variety = String(plan.variety).trim();
        }
        if (!seed.crop && Array.isArray(window.cadDrawingCrops) && window.cadDrawingCrops.length) {
            seed.crop = String(window.cadDrawingCrops[0] || '').trim();
        }
        return window.cadNormalizePlantingConfig(seed);
    }

    window.cadInvalidatePlantingCache = function cadInvalidatePlantingCache() {
        _plantingDotsCache = new WeakMap();
    };

    window.cadGetPlantingConfig = function cadGetPlantingConfig(opts) {
        const o = opts || {};
        if (window.cadPlantingConfig && typeof window.cadPlantingConfig === 'object') {
            return window.cadNormalizePlantingConfig(window.cadPlantingConfig);
        }
        if (o.createIfMissing) {
            return buildInitialConfigFromContext();
        }
        return null;
    };

    window.cadSetPlantingConfig = function cadSetPlantingConfig(cfg, opts) {
        const o = opts || {};
        if (!cfg) {
            window.cadPlantingConfig = null;
        } else {
            window.cadPlantingConfig = window.cadNormalizePlantingConfig(cfg);
        }
        window.cadInvalidatePlantingCache();

        if (!o.silent) {
            if (typeof window.updateCadSvgOverlay === 'function') {
                try { window.updateCadSvgOverlay({ light: false }); } catch (e) {}
            }
            if (typeof window.cadRenderPlantingSaveTabBadge === 'function') {
                try { window.cadRenderPlantingSaveTabBadge(); } catch (e) {}
            }
            const overlay3d = document.getElementById('cad3dOverlay');
            if (overlay3d && overlay3d.style.display !== 'none' && typeof window.refreshCad3DPreview === 'function') {
                try { window.refreshCad3DPreview(); } catch (e) {}
            }
        }
        if (o.recordHistory && typeof window.saveCadStateToHistory === 'function') {
            try { window.saveCadStateToHistory(); } catch (e) {}
        }
        return window.cadPlantingConfig;
    };

    window.cadSyncPlantingFromPlan = function cadSyncPlantingFromPlan(planParams, opts) {
        const o = opts || {};
        if (planParams && typeof planParams === 'object') {
            window.cadLinkedCultivationPlan = Object.assign({}, planParams);
        }
        if (!planParams || typeof planParams !== 'object') return window.cadPlantingConfig || null;
        if (window.cadPlantingConfig && !o.force) {
            if (typeof window.cadRenderPlantingSaveTabBadge === 'function') {
                try { window.cadRenderPlantingSaveTabBadge(); } catch (e) {}
            }
            return window.cadPlantingConfig;
        }
        const base = window.cadPlantingConfig
            ? Object.assign({}, window.cadPlantingConfig)
            : buildInitialConfigFromContext();

        if (Number(planParams.rSpace) > 0) base.ridgePitchCm = Number(planParams.rSpace);
        if (Number(planParams.pSpace) > 0) base.plantSpacingCm = Number(planParams.pSpace);
        if (parseInt(planParams.rows, 10) > 0) {
            base.rows = parseInt(planParams.rows, 10);
            const estBedTop = Math.min(base.ridgePitchCm - 10, Math.max(20, Math.round((base.ridgePitchCm * 0.6) / 5) * 5));
            base.bedTopWidthCm = o.force ? estBedTop : (base.bedTopWidthCm || estBedTop);
            if (base.rows >= 2) {
                base.rowSpacingCm = Math.max(15, Math.round((base.bedTopWidthCm * 0.55) / Math.max(1, base.rows - 1) / 5) * 5);
            }
        }
        if (parseInt(planParams.holes, 10) > 0) base.trayHoles = parseInt(planParams.holes, 10);
        if (planParams.crop) base.crop = String(planParams.crop).trim();
        if (planParams.variety) base.variety = String(planParams.variety).trim();

        const normalized = window.cadNormalizePlantingConfig(base);
        // 計画から自動取得しただけではまだ未保存の「設定済み」と混同しないよう、force時のみ即反映、またはplan連動設定として保持
        if (o.force) {
            return window.cadSetPlantingConfig(normalized, { silent: !!o.silent, recordHistory: !!o.recordHistory });
        }
        if (typeof window.cadRenderPlantingSaveTabBadge === 'function') {
            try { window.cadRenderPlantingSaveTabBadge(); } catch (e) {}
        }
        return normalized;
    };

    // =========================================================================
    // 共通幾何アルゴリズム（2D CAD / 3Dプレビュー / 株数試算で完全統一）
    // =========================================================================

    /**
     * ローカルメートル座標の頂点配列から、長手方向単位ベクトル u・幅方向単位ベクトル v・投影範囲を算出
     */
    window.cadExtractPolyLocalMetrics = function cadExtractPolyLocalMetrics(pts2d, fallbackAngleRad) {
        if (!Array.isArray(pts2d) || pts2d.length < 3) {
            return {
                ux: 1, uy: 0, vx: 0, vy: 1,
                uMin: 0, uMax: 0, vMin: 0, vMax: 0,
                lengthM: 0, widthM: 0
            };
        }

        let maxEdgeLen = 0;
        let minEdgeLen = Infinity;
        let maxEdgeDx = 1;
        let maxEdgeDy = 0;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

        for (let i = 0; i < pts2d.length; i++) {
            const a = pts2d[i];
            const b = pts2d[(i + 1) % pts2d.length];
            if (a.x < minX) minX = a.x;
            if (a.x > maxX) maxX = a.x;
            if (a.y < minY) minY = a.y;
            if (a.y > maxY) maxY = a.y;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const len = Math.hypot(dx, dy);
            if (len > maxEdgeLen) {
                maxEdgeLen = len;
                maxEdgeDx = dx;
                maxEdgeDy = dy;
            }
            if (len > 1e-4 && len < minEdgeLen) {
                minEdgeLen = len;
            }
        }

        const bboxDiag = Math.hypot(maxX - minX, maxY - minY);
        const hasDistinctLongEdge = maxEdgeLen >= 0.3 && (
            (Number.isFinite(minEdgeLen) && maxEdgeLen >= minEdgeLen * 1.25) ||
            (bboxDiag > 0 && maxEdgeLen >= bboxDiag * 0.35)
        );

        let ux, uy;
        if (hasDistinctLongEdge && maxEdgeLen > 1e-6) {
            ux = maxEdgeDx / maxEdgeLen;
            uy = maxEdgeDy / maxEdgeLen;
            // ベクトルの向きを安定させる（u方向の反転による千鳥ズレ防止）
            if (ux < -1e-6 || (Math.abs(ux) <= 1e-6 && uy < 0)) {
                ux = -ux;
                uy = -uy;
            }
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
            ux: ux,
            uy: uy,
            vx: vx,
            vy: vy,
            uMin: uMin,
            uMax: uMax,
            vMin: vMin,
            vMax: vMax,
            lengthM: Math.max(0, uMax - uMin),
            widthM: Math.max(0, vMax - vMin)
        };
    };

    /** Ray-casting による多角形内外判定 */
    window.cadPointInPolygon2D = function cadPointInPolygon2D(px, py, ring) {
        if (!Array.isArray(ring) || ring.length < 3) return false;
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const xi = ring[i].x, yi = ring[i].y;
            const xj = ring[j].x, yj = ring[j].y;
            // 辺上の点を許容
            const cross = (px - xi) * (yj - yi) - (py - yi) * (xj - xi);
            if (Math.abs(cross) < 1e-7) {
                const minRx = Math.min(xi, xj) - 1e-6;
                const maxRx = Math.max(xi, xj) + 1e-6;
                const minRy = Math.min(yi, yj) - 1e-6;
                const maxRy = Math.max(yi, yj) + 1e-6;
                if (px >= minRx && px <= maxRx && py >= minRy && py <= maxRy) return true;
            }
            const intersect = ((yi > py) !== (yj > py)) &&
                (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    };

    /** 穴あきポリゴン対応の内外判定（rings[0]=外輪, rings[1..]=内輪） */
    window.cadPointInRings2D = function cadPointInRings2D(px, py, rings) {
        if (!Array.isArray(rings) || !rings.length) return false;
        if (!window.cadPointInPolygon2D(px, py, rings[0])) return false;
        for (let r = 1; r < rings.length; r++) {
            if (window.cadPointInPolygon2D(px, py, rings[r])) return false;
        }
        return true;
    };

    /**
     * ローカルメートル座標の1畝に対して植穴座標を計算
     * @param {Array} ringsOrPts [{x,y}, ...] または [[{x,y},...], ...]
     * @param {Object} rawCfg
     * @param {Object} opts { fallbackAngleRad?: number, maxPoints?: number }
     * @returns {{ points: Array<{x:number,y:number,rowIdx:number}>, totalCount: number, lengthM: number, widthM: number }}
     */
    window.cadComputeRidgePlantPointsLocal = function cadComputeRidgePlantPointsLocal(ringsOrPts, rawCfg, opts) {
        const o = opts || {};
        const cfg = window.cadNormalizePlantingConfig(rawCfg);
        let rings = [];
        if (Array.isArray(ringsOrPts) && ringsOrPts.length > 0) {
            if (Array.isArray(ringsOrPts[0])) {
                rings = ringsOrPts.filter(r => Array.isArray(r) && r.length >= 3);
            } else {
                rings = [ringsOrPts];
            }
        }
        if (!rings.length || rings[0].length < 3) {
            return { points: [], totalCount: 0, lengthM: 0, widthM: 0 };
        }

        const outer = rings[0];
        const m = window.cadExtractPolyLocalMetrics(outer, o.fallbackAngleRad || 0);
        const rows = cfg.rows;
        const rowSpacingM = cfg.rowSpacingCm / 100;
        const plantSpacingM = Math.max(0.05, cfg.plantSpacingCm / 100);
        const endMarginM = Math.max(0, cfg.endMarginCm / 100);

        const vCenter = (m.vMin + m.vMax) * 0.5;
        const uStartBase = m.uMin + endMarginM;
        const uEnd = m.uMax - endMarginM;
        if (uEnd < uStartBase - 1e-6) {
            return { points: [], totalCount: 0, lengthM: m.lengthM, widthM: m.widthM };
        }

        const allPts = [];
        for (let r = 0; r < rows; r++) {
            const vOffset = rows === 1 ? 0 : (r - (rows - 1) * 0.5) * rowSpacingM;
            const vCoord = vCenter + vOffset;
            const staggerOffset = (cfg.pattern === 'staggered' && (r % 2 === 1)) ? plantSpacingM * 0.5 : 0;
            const uStart = uStartBase + staggerOffset;

            let k = 0;
            while (k < 20000) {
                const uCoord = uStart + k * plantSpacingM;
                if (uCoord > uEnd + 1e-6) break;
                const px = m.ux * uCoord + m.vx * vCoord;
                const py = m.uy * uCoord + m.vy * vCoord;
                if (window.cadPointInRings2D(px, py, rings)) {
                    allPts.push({ x: px, y: py, rowIdx: r });
                }
                k++;
            }
        }

        const totalCount = allPts.length;
        let outPts = allPts;
        if (o.maxPoints && o.maxPoints > 0 && totalCount > o.maxPoints) {
            const step = Math.ceil(totalCount / o.maxPoints);
            outPts = [];
            for (let i = 0; i < totalCount; i += step) {
                outPts.push(allPts[i]);
            }
        }

        return {
            points: outPts,
            totalCount: totalCount,
            lengthM: m.lengthM,
            widthM: m.widthM
        };
    };

    function extractLatLngRingsFromPoly(poly) {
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
                    poly.coords.forEach(c => {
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

    function getFallbackAngleRadFromCad() {
        try {
            const angleEl = document.getElementById('cadAngle');
            const deg = angleEl && angleEl.value ? parseFloat(angleEl.value) : 0;
            if (!Number.isFinite(deg)) return 0;
            // Turf bearing(北=0, 東=90) → 東基準(+X)・北(+Y)ラジアンへ
            return (90 - deg) * Math.PI / 180;
        } catch (e) {
            return 0;
        }
    }

    function computeLatLngPlantPointsForPoly(poly, cfg) {
        const rings = extractLatLngRingsFromPoly(poly);
        if (!rings.length) {
            return { latLngs: [], totalCount: 0, lengthM: 0, widthM: 0 };
        }
        const originLat = rings[0][0].lat;
        const originLng = rings[0][0].lng;
        const mPerDegLat = 111320;
        const mPerDegLng = 111320 * Math.cos((originLat * Math.PI) / 180);

        const localRings = rings.map(ring => ring.map(pt => ({
            x: (pt.lng - originLng) * mPerDegLng,
            y: (pt.lat - originLat) * mPerDegLat
        })));

        const res = window.cadComputeRidgePlantPointsLocal(localRings, cfg, {
            fallbackAngleRad: getFallbackAngleRadFromCad()
        });
        const latLngs = res.points.map(pt => ({
            lat: originLat + pt.y / mPerDegLat,
            lng: originLng + pt.x / mPerDegLng
        }));

        return {
            latLngs: latLngs,
            totalCount: res.totalCount,
            lengthM: res.lengthM,
            widthM: res.widthM
        };
    }

    function getRidgeDisplayLabel(poly, fallbackIdx) {
        if (!poly) return String(fallbackIdx);
        const base = poly._displayLabel || poly.customLabel || String(fallbackIdx);
        if (typeof window.getCadUneLabelTitle === 'function') {
            return window.getCadUneLabelTitle(poly, base);
        }
        return (poly.uneGroup && poly.uneGroup !== 'default')
            ? `${base} (${poly.uneGroup})`
            : String(base);
    }

    function isExcludedGroup(poly, cfg) {
        if (!cfg || !cfg.excludeNonPlantingGroups || !poly) return false;
        const g = String(poly.uneGroup || '');
        return g === '空け' || g === '端';
    }

    window.cadComputeAllRidgesPlantingStats = function cadComputeAllRidgesPlantingStats(rawCfg) {
        const cfg = window.cadNormalizePlantingConfig(rawCfg || window.cadGetPlantingConfig({ createIfMissing: true }));
        const une = Array.isArray(window.cadUnePolygons) ? window.cadUnePolygons : [];
        const custom = Array.isArray(window.cadCustomShapes) ? window.cadCustomShapes : [];
        const all = [...une, ...custom];

        let ridgeCount = 0;
        let excludedRidgeCount = 0;
        let totalLengthM = 0;
        let totalPlants = 0;
        const perRidge = [];

        all.forEach((poly, idx) => {
            if (!poly) return;
            const excluded = isExcludedGroup(poly, cfg);
            const res = computeLatLngPlantPointsForPoly(poly, cfg);
            const label = getRidgeDisplayLabel(poly, idx + 1);
            const group = String(poly.uneGroup || '');
            const lenRounded = Math.round(res.lengthM * 10) / 10;

            if (excluded) {
                excludedRidgeCount++;
                perRidge.push({ label: label, group: group, lengthM: lenRounded, plants: 0, excluded: true });
                return;
            }

            ridgeCount++;
            totalLengthM += res.lengthM;
            totalPlants += res.totalCount;
            perRidge.push({ label: label, group: group, lengthM: lenRounded, plants: res.totalCount, excluded: false });
        });

        const totalLengthRounded = Math.round(totalLengthM * 10) / 10;
        const totalPlantsWithSpare = Math.ceil(totalPlants * (1 + cfg.spareRatePct / 100));
        const traysNeeded = cfg.trayHoles > 0 ? Math.ceil(totalPlantsWithSpare / cfg.trayHoles) : 0;
        const mulchLengthM = cfg.mulchEnabled && ridgeCount > 0
            ? Math.round((totalLengthRounded + ridgeCount * 1.0) * 10) / 10
            : 0;
        const mulchRollsNeeded = (cfg.mulchEnabled && cfg.mulchRollLengthM > 0 && mulchLengthM > 0)
            ? Math.ceil(mulchLengthM / cfg.mulchRollLengthM)
            : 0;
        const plantsPer10a = (cfg.ridgePitchCm > 0 && cfg.plantSpacingCm > 0)
            ? Math.round((1000 / ((cfg.ridgePitchCm / 100) * (cfg.plantSpacingCm / 100))) * cfg.rows)
            : 0;

        return {
            ridgeCount: ridgeCount,
            excludedRidgeCount: excludedRidgeCount,
            totalLengthM: totalLengthRounded,
            totalPlants: totalPlants,
            totalPlantsWithSpare: totalPlantsWithSpare,
            traysNeeded: traysNeeded,
            mulchLengthM: mulchLengthM,
            mulchRollsNeeded: mulchRollsNeeded,
            plantsPer10a: plantsPer10a,
            perRidge: perRidge
        };
    };

    window.cadGetPlantingSavePayload = function cadGetPlantingSavePayload() {
        const cfg = window.cadGetPlantingConfig({ createIfMissing: false });
        if (!cfg || !cfg.enabled) {
            return { plantingConfig: null, plantingSummary: null };
        }
        const stats = window.cadComputeAllRidgesPlantingStats(cfg);
        return {
            plantingConfig: cfg,
            plantingSummary: {
                ridgeCount: stats.ridgeCount,
                excludedRidgeCount: stats.excludedRidgeCount,
                totalLengthM: stats.totalLengthM,
                totalPlants: stats.totalPlants,
                totalPlantsWithSpare: stats.totalPlantsWithSpare,
                traysNeeded: stats.traysNeeded,
                mulchLengthM: stats.mulchLengthM,
                mulchRollsNeeded: stats.mulchRollsNeeded,
                plantsPer10a: stats.plantsPer10a
            }
        };
    };

    // =========================================================================
    // パターンB (2D側): 2D CAD SVG上への植穴ドット重ね描画
    // =========================================================================

    function buildConfigHash(cfg) {
        return [
            cfg.rows, cfg.rowSpacingCm, cfg.plantSpacingCm,
            cfg.endMarginCm, cfg.pattern, cfg.excludeNonPlantingGroups ? 1 : 0,
            cfg.mulchEnabled ? 1 : 0, cfg.mulchColor
        ].join('|');
    }

    function getPolyCoordsFingerprint(poly) {
        try {
            const path = poly.getPath && poly.getPath();
            if (!path || typeof path.getLength !== 'function') return '';
            const n = path.getLength();
            if (n === 0) return '0';
            const first = path.getAt(0);
            const mid = path.getAt(Math.floor(n / 2));
            const last = path.getAt(n - 1);
            return `${n}:${first.lat().toFixed(7)},${first.lng().toFixed(7)}:${mid.lat().toFixed(7)},${mid.lng().toFixed(7)}:${last.lat().toFixed(7)},${last.lng().toFixed(7)}:${poly.uneGroup || ''}`;
        } catch (e) {
            return '';
        }
    }

    window.cadRender2DPlantingOverlay = function cadRender2DPlantingOverlay(svg, opts) {
        if (!svg) return;
        const dotsGroup = svg.querySelector('#cadSvgPlantingDots');
        if (!dotsGroup) return;

        const cfg = window.cadGetPlantingConfig({ createIfMissing: false });
        if (!cfg || !cfg.showIn2D) {
            if (dotsGroup.childNodes.length > 0) dotsGroup.innerHTML = '';
            return;
        }

        const allPolys = [...(window.cadUnePolygons || []), ...(window.cadCustomShapes || [])];
        if (!allPolys.length || typeof window.latLngToScreenPixel !== 'function') {
            dotsGroup.innerHTML = '';
            return;
        }

        const isLight = !!(opts && opts.light);
        if (isLight && allPolys.length >= 40) {
            return; // パン操作中の多畝時は前フレームを維持し、終了時に再描画
        }

        const rect = svg.getBoundingClientRect();
        const w = rect.width || window.innerWidth || 800;
        const h = rect.height || window.innerHeight || 600;

        // 現在の1mあたりの画面ピクセル数を確認（ズーム引きすぎ時の負荷・過密防止）
        let pxPerMeter = 20;
        try {
            const center = window.cadMap && window.cadMap.getCenter && window.cadMap.getCenter();
            if (center) {
                const p0 = window.latLngToScreenPixel(center.lat(), center.lng());
                const p1 = window.latLngToScreenPixel(center.lat() + 1 / 111320, center.lng());
                pxPerMeter = Math.hypot(p1.x - p0.x, p1.y - p0.y);
            }
        } catch (e) {}

        if (pxPerMeter < 6) {
            dotsGroup.innerHTML = '';
            return;
        }

        const cfgHash = buildConfigHash(cfg);
        const visibleScreenPts = [];

        for (let idx = 0; idx < allPolys.length; idx++) {
            const poly = allPolys[idx];
            if (!poly || isExcludedGroup(poly, cfg)) continue;

            const fp = getPolyCoordsFingerprint(poly) + '#' + cfgHash;
            let cached = _plantingDotsCache.get(poly);
            if (!cached || cached.fp !== fp) {
                const computed = computeLatLngPlantPointsForPoly(poly, cfg);
                cached = { fp: fp, latLngs: computed.latLngs };
                _plantingDotsCache.set(poly, cached);
            }

            const pts = cached.latLngs;
            for (let j = 0; j < pts.length; j++) {
                const sp = window.latLngToScreenPixel(pts[j].lat, pts[j].lng);
                if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
                if (sp.x < -12 || sp.x > w + 12 || sp.y < -12 || sp.y > h + 12) continue;
                visibleScreenPts.push(sp);
            }
        }

        if (!visibleScreenPts.length) {
            dotsGroup.innerHTML = '';
            return;
        }

        const MAX_DOTS = 3500;
        const step = visibleScreenPts.length > MAX_DOTS ? Math.ceil(visibleScreenPts.length / MAX_DOTS) : 1;
        const r = Math.max(1.8, Math.min(4.5, (cfg.plantSpacingCm / 100) * pxPerMeter * 0.14));
        const rStr = (Math.round(r * 10) / 10).toString();
        const d2Str = (Math.round(r * 2 * 10) / 10).toString();

        const parts = [];
        for (let i = 0; i < visibleScreenPts.length; i += step) {
            const x = Math.round(visibleScreenPts[i].x * 10) / 10;
            const y = Math.round(visibleScreenPts[i].y * 10) / 10;
            parts.push(`M${x},${y}m-${rStr},0a${rStr},${rStr} 0 1,0 ${d2Str},0a${rStr},${rStr} 0 1,0 -${d2Str},0`);
        }

        let pathEl = dotsGroup.querySelector('path');
        if (!pathEl) {
            pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            dotsGroup.appendChild(pathEl);
        }
        pathEl.setAttribute('d', parts.join(''));
        pathEl.setAttribute('fill', cfg.mulchEnabled ? '#A5D6A7' : '#2E7D32');
        pathEl.setAttribute('fill-opacity', '0.92');
        pathEl.setAttribute('stroke', cfg.mulchEnabled ? '#1B5E20' : '#FFFFFF');
        pathEl.setAttribute('stroke-width', cfg.mulchEnabled ? '1.1' : '0.9');
    };

    // =========================================================================
    // パターンA: 実寸比「栽植配置図（平面図＋断面図）」Canvas描画 & PNG保存
    // =========================================================================

    function drawDimLine(ctx, x1, y1, x2, y2, label, opts) {
        const o = opts || {};
        const color = o.color || '#37474f';
        const fontSize = o.fontSize || 11;
        const textBg = o.textBg || 'rgba(255,255,255,0.92)';
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = o.lineWidth || 1.2;

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // 両端矢印
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const aLen = o.arrowLen || 6;
        const drawArrow = (px, py, dir) => {
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + Math.cos(dir + 0.42) * aLen, py + Math.sin(dir + 0.42) * aLen);
            ctx.moveTo(px, py);
            ctx.lineTo(px + Math.cos(dir - 0.42) * aLen, py + Math.sin(dir - 0.42) * aLen);
            ctx.stroke();
        };
        if (Math.hypot(x2 - x1, y2 - y1) >= aLen * 2.2) {
            drawArrow(x1, y1, ang);
            drawArrow(x2, y2, ang + Math.PI);
        }

        if (label) {
            ctx.font = `bold ${fontSize}px "Hiragino Sans", "Yu Gothic UI", "Meiryo", sans-serif`;
            const mx = (x1 + x2) * 0.5 + (o.labelDx || 0);
            const my = (y1 + y2) * 0.5 + (o.labelDy || 0);
            const tw = ctx.measureText(label).width;
            const padX = 4;
            const boxH = fontSize + 4;
            ctx.fillStyle = textBg;
            ctx.fillRect(mx - tw * 0.5 - padX, my - boxH * 0.5, tw + padX * 2, boxH);
            ctx.fillStyle = color;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, mx, my);
        }
        ctx.restore();
    }

    function drawTopViewDiagram(ctx, box, cfg, isExport) {
        const { x, y, w, h } = box;
        const pitch = cfg.ridgePitchCm;
        const bedTop = cfg.bedTopWidthCm;
        const furrow = Math.max(10, pitch - bedTop);
        const rows = cfg.rows;
        const rowSpacing = cfg.rowSpacingCm;
        const plantSpacing = cfg.plantSpacingCm;
        const endMargin = cfg.endMarginCm;

        // タイトル
        ctx.save();
        ctx.fillStyle = '#1e293b';
        ctx.font = `bold ${isExport ? 17 : 13}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('① 平面図（上から見た配置）', x, y);

        const mulchMeta = MULCH_COLOR_META[cfg.mulchColor] || MULCH_COLOR_META.black;
        const patternLabel = cfg.pattern === 'staggered' ? '千鳥植え' : '並列植え';
        ctx.fillStyle = '#475569';
        ctx.font = `${isExport ? 13 : 11}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
        ctx.textAlign = 'right';
        ctx.fillText(`${rows}条${patternLabel} / 株間 ${plantSpacing}cm / ${cfg.mulchEnabled ? mulchMeta.label + 'マルチ' : 'マルチなし'}`, x + w, y + 2);
        ctx.restore();

        // 2畝＋中央通路の横幅（cm）を実寸スケールで収める
        const totalWidthCm = bedTop * 2 + furrow;
        const sampleLengthCm = Math.max(180, Math.min(360, endMargin * 2 + plantSpacing * 4.2));

        const padTop = isExport ? 68 : 54;
        const padBottom = isExport ? 62 : 48;
        const padLeft = isExport ? 74 : 58;
        const padRight = isExport ? 58 : 44;

        const availW = Math.max(80, w - padLeft - padRight);
        const availH = Math.max(80, h - padTop - padBottom);
        const pxPerCm = Math.min(availW / totalWidthCm, availH / sampleLengthCm);

        const drawW = totalWidthCm * pxPerCm;
        const drawH = sampleLengthCm * pxPerCm;
        const ox = x + padLeft + (availW - drawW) * 0.5;
        const oy = y + padTop + (availH - drawH) * 0.5;

        const bedPxW = bedTop * pxPerCm;
        const furrowPxW = furrow * pxPerCm;
        const ridge1X = ox;
        const ridge2X = ox + bedPxW + furrowPxW;

        ctx.save();
        // 背景（通路＝土）
        ctx.fillStyle = '#efe6dc';
        ctx.fillRect(ox - 10, oy, drawW + 20, drawH);

        // 通路ラベル
        ctx.fillStyle = '#8d6e63';
        ctx.font = `bold ${isExport ? 12 : 10}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('通路', ridge1X + bedPxW + furrowPxW * 0.5, oy + drawH * 0.5);

        // 2本の畝を描画
        [ridge1X, ridge2X].forEach((rx) => {
            // 畝本体（マルチ有無）
            ctx.fillStyle = cfg.mulchEnabled ? mulchMeta.fill : '#a1887f';
            ctx.fillRect(rx, oy, bedPxW, drawH);
            ctx.strokeStyle = cfg.mulchEnabled ? mulchMeta.stroke : '#6d4c41';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(rx, oy, bedPxW, drawH);

            // 畝肩（中心線ガイド）
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = cfg.mulchEnabled ? 'rgba(255,255,255,0.25)' : 'rgba(62,39,35,0.3)';
            ctx.beginPath();
            ctx.moveTo(rx + bedPxW * 0.5, oy);
            ctx.lineTo(rx + bedPxW * 0.5, oy + drawH);
            ctx.stroke();
            ctx.restore();

            // 植穴＆葉張り
            const cx = rx + bedPxW * 0.5;
            const canopyR = (cfg.canopyDiameterCm * 0.5) * pxPerCm;
            const holeR = Math.max(3, Math.min(7, 3.5 * pxPerCm));

            for (let r = 0; r < rows; r++) {
                const vOffsetCm = rows === 1 ? 0 : (r - (rows - 1) * 0.5) * rowSpacing;
                const dotX = cx + vOffsetCm * pxPerCm;
                const staggerCm = (cfg.pattern === 'staggered' && (r % 2 === 1)) ? plantSpacing * 0.5 : 0;
                const uStartCm = endMargin + staggerCm;

                for (let uCm = uStartCm; uCm <= sampleLengthCm - endMargin + 0.1; uCm += plantSpacing) {
                    const dotY = oy + uCm * pxPerCm;
                    // 葉張り目安円
                    ctx.beginPath();
                    ctx.arc(dotX, dotY, canopyR, 0, Math.PI * 2);
                    ctx.fillStyle = 'rgba(102, 187, 106, 0.28)';
                    ctx.fill();
                    ctx.strokeStyle = 'rgba(56, 142, 60, 0.55)';
                    ctx.lineWidth = 1;
                    ctx.stroke();

                    // 植穴（マルチ穴＋苗中心）
                    if (cfg.mulchEnabled) {
                        ctx.beginPath();
                        ctx.arc(dotX, dotY, holeR + 1.5, 0, Math.PI * 2);
                        ctx.fillStyle = '#8d6e63';
                        ctx.fill();
                    }
                    ctx.beginPath();
                    ctx.arc(dotX, dotY, Math.max(2.5, holeR * 0.72), 0, Math.PI * 2);
                    ctx.fillStyle = '#43a047';
                    ctx.fill();
                    ctx.strokeStyle = '#ffffff';
                    ctx.lineWidth = 1.1;
                    ctx.stroke();
                }
            }
        });

        // --- 寸法線 ---
        const fSz = isExport ? 12 : 10;
        // 畝間（中心〜中心）上側
        const c1X = ridge1X + bedPxW * 0.5;
        const c2X = ridge2X + bedPxW * 0.5;
        drawDimLine(ctx, c1X, oy - 30, c2X, oy - 30, `畝間 ${pitch}cm`, { color: '#1565c0', fontSize: fSz });
        ctx.strokeStyle = 'rgba(21,101,192,0.4)';
        ctx.beginPath();
        ctx.moveTo(c1X, oy); ctx.lineTo(c1X, oy - 34);
        ctx.moveTo(c2X, oy); ctx.lineTo(c2X, oy - 34);
        ctx.stroke();

        // 畝天面幅（下側左）
        drawDimLine(ctx, ridge1X, oy + drawH + 18, ridge1X + bedPxW, oy + drawH + 18, `天面 ${bedTop}cm`, { color: '#2e7d32', fontSize: fSz });
        // 通路幅（下側中央）
        drawDimLine(ctx, ridge1X + bedPxW, oy + drawH + 18, ridge2X, oy + drawH + 18, `通路 ${furrow}cm`, { color: '#e65100', fontSize: fSz });

        // 条間（2条以上なら畝2の下側または上側に表示）
        if (rows >= 2) {
            const firstRowX = ridge2X + bedPxW * 0.5 - ((rows - 1) * 0.5) * rowSpacing * pxPerCm;
            const secondRowX = firstRowX + rowSpacing * pxPerCm;
            drawDimLine(ctx, firstRowX, oy + drawH + 18, secondRowX, oy + drawH + 18, `条間 ${rowSpacing}cm`, { color: '#6a1b9a', fontSize: fSz });
        }

        // 株間（左外側に縦寸法線）
        const firstPlantY = oy + endMargin * pxPerCm;
        const secondPlantY = firstPlantY + plantSpacing * pxPerCm;
        if (secondPlantY <= oy + drawH - 4) {
            const dimX = ridge1X - 24;
            drawDimLine(ctx, dimX, firstPlantY, dimX, secondPlantY, `株間 ${plantSpacing}cm`, {
                color: '#c62828',
                fontSize: fSz,
                labelDx: -4
            });
        }
        // 端余白
        if (endMargin > 0) {
            const emX = ridge1X - 10;
            ctx.strokeStyle = '#64748b';
            ctx.beginPath();
            ctx.moveTo(emX, oy); ctx.lineTo(emX, firstPlantY);
            ctx.stroke();
        }
        ctx.restore();
    }

    function drawCrossSectionDiagram(ctx, box, cfg, isExport) {
        const { x, y, w, h } = box;
        const pitch = cfg.ridgePitchCm;
        const bedTop = cfg.bedTopWidthCm;
        const ridgeH = cfg.ridgeHeightCm;
        const furrow = Math.max(10, pitch - bedTop);
        const slopeW = Math.min(furrow * 0.38, Math.max(8, ridgeH * 0.7));
        const bedBase = bedTop + slopeW * 2;
        const furrowFloor = Math.max(4, pitch - bedBase);
        const totalWidthCm = bedTop * 2 + furrow + slopeW * 2;
        const totalHeightCm = ridgeH + 38; // 苗高さ含む

        ctx.save();
        ctx.fillStyle = '#1e293b';
        ctx.font = `bold ${isExport ? 17 : 13}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('② 断面図（横から見たイメージ）', x, y);

        const padTop = isExport ? 44 : 34;
        const padBottom = isExport ? 52 : 42;
        const padSide = isExport ? 56 : 44;
        const availW = Math.max(80, w - padSide * 2);
        const availH = Math.max(60, h - padTop - padBottom);

        const pxPerCm = Math.min(availW / totalWidthCm, availH / totalHeightCm);
        const drawW = totalWidthCm * pxPerCm;
        const ox = x + padSide + (availW - drawW) * 0.5;
        const groundY = y + padTop + availH - 8;
        const topY = groundY - ridgeH * pxPerCm;

        const r1Center = ox + (slopeW + bedTop * 0.5) * pxPerCm;
        const r2Center = r1Center + pitch * pxPerCm;

        // 地面ライン
        ctx.fillStyle = '#d7ccc8';
        ctx.fillRect(ox - 12, groundY, drawW + 24, 10);

        const mulchMeta = MULCH_COLOR_META[cfg.mulchColor] || MULCH_COLOR_META.black;

        [r1Center, r2Center].forEach((cx) => {
            const topHalf = (bedTop * 0.5) * pxPerCm;
            const baseHalf = (bedBase * 0.5) * pxPerCm;

            // 台形（土）
            ctx.beginPath();
            ctx.moveTo(cx - baseHalf, groundY);
            ctx.lineTo(cx - topHalf, topY);
            ctx.lineTo(cx + topHalf, topY);
            ctx.lineTo(cx + baseHalf, groundY);
            ctx.closePath();
            ctx.fillStyle = '#8d6e63';
            ctx.fill();
            ctx.strokeStyle = '#5d4037';
            ctx.lineWidth = 1.4;
            ctx.stroke();

            // マルチ被覆線
            if (cfg.mulchEnabled) {
                ctx.beginPath();
                ctx.moveTo(cx - baseHalf + 2, groundY - 1);
                ctx.lineTo(cx - topHalf, topY);
                ctx.lineTo(cx + topHalf, topY);
                ctx.lineTo(cx + baseHalf - 2, groundY - 1);
                ctx.strokeStyle = mulchMeta.fill;
                ctx.lineWidth = 4;
                ctx.stroke();
            }

            // 苗シルエット
            const rows = cfg.rows;
            const leafR = Math.max(5, Math.min(18, (cfg.canopyDiameterCm * 0.42) * pxPerCm));
            for (let r = 0; r < rows; r++) {
                const vOffsetCm = rows === 1 ? 0 : (r - (rows - 1) * 0.5) * cfg.rowSpacingCm;
                const sx = cx + vOffsetCm * pxPerCm;
                // 茎
                ctx.strokeStyle = '#33691e';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(sx, topY);
                ctx.lineTo(sx, topY - leafR * 0.65);
                ctx.stroke();
                // 葉
                ctx.beginPath();
                ctx.ellipse(sx, topY - leafR * 0.85, leafR, leafR * 0.52, 0, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(76, 175, 80, 0.88)';
                ctx.fill();
                ctx.strokeStyle = '#2e7d32';
                ctx.lineWidth = 1;
                ctx.stroke();
            }
        });

        const fSz = isExport ? 12 : 10;
        // 畝高さ
        const hDimX = r1Center - (bedBase * 0.5) * pxPerCm - 18;
        drawDimLine(ctx, hDimX, topY, hDimX, groundY, `高さ ${ridgeH}cm`, { color: '#4e342e', fontSize: fSz });
        // 畝間
        drawDimLine(ctx, r1Center, groundY + 24, r2Center, groundY + 24, `畝間 ${pitch}cm`, { color: '#1565c0', fontSize: fSz });
        // 通路底/肩幅
        const r1RightTop = r1Center + (bedTop * 0.5) * pxPerCm;
        const r2LeftTop = r2Center - (bedTop * 0.5) * pxPerCm;
        drawDimLine(ctx, r1RightTop, topY - 14, r2LeftTop, topY - 14, `通路目安 ${Math.round(furrow)}cm`, { color: '#e65100', fontSize: fSz });
        if (cfg.mulchEnabled) {
            ctx.fillStyle = '#475569';
            ctx.font = `${isExport ? 12 : 10}px sans-serif`;
            ctx.textAlign = 'right';
            ctx.fillText(`使用マルチ幅目安: ${cfg.mulchWidthCm}cm (${mulchMeta.label})`, ox + drawW, y + 4);
        }
        ctx.restore();
    }

    window.cadDrawPlantingDiagram = function cadDrawPlantingDiagram(canvas, rawCfg, stats, opts) {
        if (!canvas) return;
        const o = opts || {};
        const cfg = window.cadNormalizePlantingConfig(rawCfg);
        const st = stats || window.cadComputeAllRidgesPlantingStats(cfg);
        const isExport = !!o.forExport;

        const dpr = isExport ? 1 : Math.min(window.devicePixelRatio || 1, 2);
        const logicalW = isExport ? 1400 : Math.max(320, canvas.clientWidth || 560);
        const logicalH = isExport ? 1060 : (logicalW < 480 ? 520 : 540);

        canvas.width = Math.round(logicalW * dpr);
        canvas.height = Math.round(logicalH * dpr);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.save();
        ctx.scale(dpr, dpr);

        // 白背景
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, logicalW, logicalH);

        const rowSpanCm = cfg.rows >= 2 ? (cfg.rows - 1) * cfg.rowSpacingCm : 0;
        const overflowBed = cfg.rows >= 2 && rowSpanCm > cfg.bedTopWidthCm;

        if (isExport) {
            // 配布用ヘッダー
            ctx.fillStyle = '#1b5e20';
            ctx.fillRect(0, 0, logicalW, 84);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 26px "Hiragino Sans", "Yu Gothic UI", sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            const fieldName = (document.getElementById('cadTargetName')?.textContent || '').trim() || '圃場';
            const cropLabel = [cfg.crop, cfg.variety].filter(Boolean).join(' / ') || '作物未指定';
            ctx.fillText(`🌱 栽植・定植指示シート  |  ${fieldName}`, 28, 30);
            ctx.font = '16px "Hiragino Sans", "Yu Gothic UI", sans-serif';
            ctx.fillStyle = '#c8e6c9';
            const today = new Date().toISOString().slice(0, 10);
            ctx.fillText(`作物・品種: ${cropLabel}   /   出力日: ${today}`, 28, 62);

            // 平面図（上段）
            ctx.strokeStyle = '#e2e8f0';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(24, 102, logicalW - 48, 490);
            drawTopViewDiagram(ctx, { x: 42, y: 116, w: logicalW - 84, h: 462 }, cfg, true);

            // 断面図（下段左）
            ctx.strokeRect(24, 610, 740, 424);
            drawCrossSectionDiagram(ctx, { x: 42, y: 624, w: 704, h: 396 }, cfg, true);

            // 試算サマリー＆メモ（下段右）
            const sx = 782;
            const sy = 610;
            const sw = logicalW - 24 - sx;
            const sh = 424;
            ctx.fillStyle = '#f8fafc';
            ctx.fillRect(sx, sy, sw, sh);
            ctx.strokeRect(sx, sy, sw, sh);

            ctx.fillStyle = '#0f172a';
            ctx.font = 'bold 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
            ctx.fillText('③ 株数・資材試算サマリー', sx + 20, sy + 20);

            const rowsData = [
                ['対象畝数 / 総延長', `${st.ridgeCount} 本 / ${st.totalLengthM} m`],
                ['合計植付株数', `${st.totalPlants.toLocaleString()} 株`],
                [`予備込必要苗 (+${cfg.spareRatePct}%)`, `${st.totalPlantsWithSpare.toLocaleString()} 株`],
                [`育苗トレイ (${cfg.trayHoles}穴)`, `${st.traysNeeded.toLocaleString()} 枚`],
                ['マルチ必要長', cfg.mulchEnabled ? `${st.mulchLengthM} m (${st.mulchRollsNeeded}巻)` : 'マルチなし'],
                ['10aあたり栽植密度', `${st.plantsPer10a.toLocaleString()} 株/10a`]
            ];
            let ry = sy + 64;
            rowsData.forEach(([k, v]) => {
                ctx.fillStyle = '#475569';
                ctx.font = '14px sans-serif';
                ctx.textAlign = 'left';
                ctx.fillText(k, sx + 20, ry);
                ctx.fillStyle = '#0f172a';
                ctx.font = 'bold 16px sans-serif';
                ctx.textAlign = 'right';
                ctx.fillText(v, sx + sw - 20, ry);
                ctx.strokeStyle = '#e2e8f0';
                ctx.beginPath();
                ctx.moveTo(sx + 20, ry + 26);
                ctx.lineTo(sx + sw - 20, ry + 26);
                ctx.stroke();
                ry += 42;
            });

            if (cfg.memo) {
                ctx.fillStyle = '#334155';
                ctx.font = 'bold 13px sans-serif';
                ctx.textAlign = 'left';
                ctx.fillText('📝 定植メモ:', sx + 20, ry + 10);
                ctx.font = '13px sans-serif';
                const memoLines = cfg.memo.slice(0, 120).match(/.{1,30}/g) || [];
                memoLines.slice(0, 3).forEach((line, li) => {
                    ctx.fillText(line, sx + 20, ry + 32 + li * 20);
                });
            }
        } else {
            const topH = Math.round(logicalH * 0.56);
            drawTopViewDiagram(ctx, { x: 14, y: 12, w: logicalW - 28, h: topH - 16 }, cfg, false);

            ctx.strokeStyle = '#e2e8f0';
            ctx.beginPath();
            ctx.moveTo(14, topH);
            ctx.lineTo(logicalW - 14, topH);
            ctx.stroke();

            drawCrossSectionDiagram(ctx, { x: 14, y: topH + 10, w: logicalW - 28, h: logicalH - topH - 18 }, cfg, false);
        }

        if (overflowBed) {
            ctx.fillStyle = 'rgba(198, 40, 40, 0.92)';
            const bw = Math.min(logicalW - 32, 340);
            const bx = (logicalW - bw) * 0.5;
            const by = isExport ? 108 : 34;
            ctx.fillRect(bx, by, bw, 24);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 11px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`⚠️ 条幅(${rowSpanCm}cm)が畝天面幅(${cfg.bedTopWidthCm}cm)を超えています`, bx + bw * 0.5, by + 12);
        }

        ctx.restore();
    };

    window.cadDownloadPlantingPng = function cadDownloadPlantingPng() {
        const cfg = _plantingModalDraft
            ? window.cadNormalizePlantingConfig(_plantingModalDraft)
            : window.cadGetPlantingConfig({ createIfMissing: true });
        const stats = window.cadComputeAllRidgesPlantingStats(cfg);
        const exportCanvas = document.createElement('canvas');
        window.cadDrawPlantingDiagram(exportCanvas, cfg, stats, { forExport: true });

        const rawField = (document.getElementById('cadTargetName')?.textContent || '圃場').replace(/[\\/:*?"<>|\s]+/g, '_');
        const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const fileName = `栽植イメージ_${rawField}_${dateTag}.png`;

        const triggerDownload = (url) => {
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            a.remove();
        };

        if (exportCanvas.toBlob) {
            exportCanvas.toBlob((blob) => {
                if (!blob) {
                    triggerDownload(exportCanvas.toDataURL('image/png'));
                    return;
                }
                const url = URL.createObjectURL(blob);
                triggerDownload(url);
                setTimeout(() => URL.revokeObjectURL(url), 4000);
            }, 'image/png');
        } else {
            triggerDownload(exportCanvas.toDataURL('image/png'));
        }
    };

    // =========================================================================
    // 保存タブ（#cadMode5）サマリーバッジ
    // =========================================================================

    window.cadRenderPlantingSaveTabBadge = function cadRenderPlantingSaveTabBadge() {
        const mode5 = document.getElementById('cadMode5');
        if (!mode5) return;
        let box = document.getElementById('cadPlantingSaveTabBox');
        if (!box) {
            box = document.createElement('div');
            box.id = 'cadPlantingSaveTabBox';
            mode5.insertBefore(box, mode5.firstChild);
        }

        const cfg = window.cadGetPlantingConfig({ createIfMissing: false });
        if (!cfg) {
            const hasPlan = !!window.cadLinkedCultivationPlan;
            box.innerHTML = `
                <div style="background:#1e293b; border:1px solid #334155; border-radius:8px; padding:10px; margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                    <div style="font-size:12px; color:#cbd5e1; line-height:1.4;">
                        🌱 <strong>栽植間隔イメージ</strong>：まだ未設定です${hasPlan ? '（栽培計画あり）' : ''}
                    </div>
                    <button type="button" onclick="openCadPlantingModal()" style="background:#2e7d32; color:#fff; border:none; padding:7px 12px; border-radius:6px; font-weight:bold; font-size:12px; cursor:pointer;">🌱 栽植設定・試算を開く</button>
                </div>`;
            return;
        }

        const stats = window.cadComputeAllRidgesPlantingStats(cfg);
        const patternLabel = cfg.pattern === 'staggered' ? '千鳥' : '並列';
        const cropBit = [cfg.crop, cfg.variety].filter(Boolean).join(' / ');
        box.innerHTML = `
            <div style="background:#132a1c; border:1px solid #2e7d32; border-radius:8px; padding:10px; margin-bottom:10px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
                    <div style="font-size:12px; font-weight:bold; color:#a5d6a7;">
                        🌱 栽植設定済み（図面と一緒にDB保存されます）${cropBit ? '・' + escapeHtml(cropBit) : ''}
                    </div>
                    <button type="button" onclick="openCadPlantingModal()" style="background:#2e7d32; color:#fff; border:none; padding:5px 10px; border-radius:5px; font-weight:bold; font-size:11px; cursor:pointer;">編集・試算</button>
                </div>
                <div style="font-size:11px; color:#e2e8f0; line-height:1.5;">
                    ${cfg.rows}条${patternLabel} / 株間 ${cfg.plantSpacingCm}cm / 畝間 ${cfg.ridgePitchCm}cm ・
                    <strong>${stats.totalPlants.toLocaleString()}株</strong>（予備込 ${stats.totalPlantsWithSpare.toLocaleString()}株 / トレイ ${stats.traysNeeded}枚${cfg.mulchEnabled ? ` / マルチ ${stats.mulchLengthM}m` : ''}）
                </div>
            </div>`;
    };

    // =========================================================================
    // モーダルUI（openCadPlantingModal / closeCadPlantingModal）
    // =========================================================================

    function ensureCadPlantingModal_() {
        let modal = document.getElementById('cadPlantingModal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'cadPlantingModal';
        modal.style.display = 'none';
        modal.innerHTML = `
            <div class="cadp-header">
                <div class="cadp-title-wrap">
                    <span class="cadp-title">🌱 栽植間隔イメージ・資材試算</span>
                    <span id="cadpFieldLabel" class="cadp-field-label"></span>
                </div>
                <div class="cadp-header-actions">
                    <button type="button" id="cadpOpen3DBtn" class="cadp-btn cadp-btn-blue">🧊 3Dで見る</button>
                    <button type="button" id="cadpDownloadPngBtn" class="cadp-btn cadp-btn-teal">📥 PNG保存</button>
                    <button type="button" id="cadpCloseBtn" class="cadp-btn cadp-btn-red">閉じる</button>
                </div>
            </div>
            <div class="cadp-body">
                <div class="cadp-preview-col">
                    <div class="cadp-canvas-card">
                        <canvas id="cadpDiagramCanvas"></canvas>
                    </div>
                    <div id="cadpWarnBanner" class="cadp-warn-banner" style="display:none;"></div>
                    <div id="cadpStatsGrid" class="cadp-stats-grid"></div>
                    <details class="cadp-details">
                        <summary>📋 畝ごとの株数内訳を見る</summary>
                        <div id="cadpPerRidgeTableWrap" class="cadp-table-wrap"></div>
                    </details>
                </div>
                <div class="cadp-form-col">
                    <div class="cadp-quick-bar">
                        <button type="button" id="cadpLoadPlanBtn" class="cadp-btn cadp-btn-amber">📋 栽培計画から読込</button>
                        <div id="cadpPresetChips" class="cadp-preset-chips"></div>
                    </div>

                    <div class="cadp-section">
                        <div class="cadp-section-title">作物・品種</div>
                        <div class="cadp-row-2">
                            <label class="cadp-field"><span>作物名</span><input type="text" id="cadpCrop" placeholder="例: レタス"></label>
                            <label class="cadp-field"><span>品種名</span><input type="text" id="cadpVariety" placeholder="例: シスコ"></label>
                        </div>
                    </div>

                    <div class="cadp-section">
                        <div class="cadp-section-title">畝の寸法</div>
                        <div class="cadp-row-3">
                            <label class="cadp-field"><span>畝間 (cm)</span><input type="number" id="cadpRidgePitch" min="40" max="400" step="1"></label>
                            <label class="cadp-field"><span>畝天面幅 (cm)</span><input type="number" id="cadpBedTop" min="20" max="380" step="1"></label>
                            <label class="cadp-field"><span>畝高さ (cm)</span><input type="number" id="cadpRidgeHeight" min="5" max="50" step="1"></label>
                        </div>
                    </div>

                    <div class="cadp-section">
                        <div class="cadp-section-title">栽植パターン</div>
                        <div class="cadp-field" style="margin-bottom:8px;">
                            <span>条数</span>
                            <div id="cadpRowsBtns" class="cadp-chip-row"></div>
                        </div>
                        <div class="cadp-field" style="margin-bottom:8px;">
                            <span>植え方</span>
                            <div class="cadp-chip-row">
                                <button type="button" class="cadp-chip" data-cadp-pattern="staggered">千鳥植え</button>
                                <button type="button" class="cadp-chip" data-cadp-pattern="parallel">並列植え</button>
                            </div>
                        </div>
                        <div class="cadp-row-2">
                            <label class="cadp-field" id="cadpRowSpacingWrap"><span>条間 (cm)</span><input type="number" id="cadpRowSpacing" min="8" max="250" step="1"></label>
                            <label class="cadp-field"><span>株間 (cm)</span><input type="number" id="cadpPlantSpacing" min="5" max="200" step="1"></label>
                        </div>
                        <div class="cadp-row-2" style="margin-top:8px;">
                            <label class="cadp-field"><span>端の植付余白 (cm)</span><input type="number" id="cadpEndMargin" min="0" max="200" step="1"></label>
                            <label class="cadp-field"><span>生育時葉張り (cm)</span><input type="number" id="cadpCanopy" min="5" max="150" step="1"></label>
                        </div>
                    </div>

                    <div class="cadp-section">
                        <div class="cadp-section-title">マルチ・育苗試算</div>
                        <label class="cadp-check" style="margin-bottom:8px;">
                            <input type="checkbox" id="cadpMulchEnabled"> <span>マルチを使用する</span>
                        </label>
                        <div id="cadpMulchFields">
                            <div class="cadp-field" style="margin-bottom:8px;">
                                <span>マルチ色</span>
                                <div id="cadpMulchColorBtns" class="cadp-chip-row"></div>
                            </div>
                            <div class="cadp-row-2" style="margin-bottom:8px;">
                                <label class="cadp-field"><span>マルチ幅 (cm)</span><input type="number" id="cadpMulchWidth" min="50" max="300" step="5"></label>
                                <label class="cadp-field"><span>1巻長さ (m)</span><input type="number" id="cadpMulchRollLen" min="20" max="500" step="10"></label>
                            </div>
                        </div>
                        <div class="cadp-row-2">
                            <label class="cadp-field">
                                <span>育苗トレイ穴数</span>
                                <div class="cadp-chip-row" id="cadpTrayBtns" style="margin-bottom:4px;"></div>
                                <input type="number" id="cadpTrayHoles" min="1" max="512" step="1">
                            </label>
                            <label class="cadp-field"><span>予備苗率 (%)</span><input type="number" id="cadpSparePct" min="0" max="50" step="1"></label>
                        </div>
                        <label class="cadp-check" style="margin-top:8px;">
                            <input type="checkbox" id="cadpExcludeNonPlanting"> <span>「空け」「端」グループの畝は試算・配置から除外する</span>
                        </label>
                    </div>

                    <div class="cadp-section">
                        <div class="cadp-section-title">マップ・3D表示と定植メモ</div>
                        <div class="cadp-row-2" style="margin-bottom:8px;">
                            <label class="cadp-check"><input type="checkbox" id="cadpShowIn2D"> <span>2D CAD上に植穴を表示</span></label>
                            <label class="cadp-check"><input type="checkbox" id="cadpShowIn3D"> <span>3Dプレビューに苗・マルチ表示</span></label>
                        </div>
                        <label class="cadp-field">
                            <span>定植メモ（PNGシートにも印刷されます）</span>
                            <textarea id="cadpMemo" rows="2" placeholder="例: 生育優先のため黒マルチ＋灌水チューブ2本"></textarea>
                        </label>
                    </div>
                </div>
            </div>
            <div class="cadp-footer">
                <button type="button" id="cadpApplyBtn" class="cadp-btn cadp-btn-green cadp-btn-lg">✅ CADに適用（図面保存時にDBへ保存）</button>
                <button type="button" id="cadpApply3DBtn" class="cadp-btn cadp-btn-blue cadp-btn-lg">🧊 適用して3Dプレビューを見る</button>
            </div>
        `;
        document.body.appendChild(modal);

        // 条数ボタン
        const rowsWrap = modal.querySelector('#cadpRowsBtns');
        [1, 2, 3, 4, 5, 6].forEach(n => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'cadp-chip';
            b.dataset.cadpRows = String(n);
            b.textContent = `${n}条`;
            b.onclick = () => {
                _plantingModalDraft.rows = n;
                if (n >= 2 && _plantingModalDraft.rowSpacingCm * (n - 1) > _plantingModalDraft.bedTopWidthCm) {
                    _plantingModalDraft.rowSpacingCm = Math.max(12, Math.floor((_plantingModalDraft.bedTopWidthCm * 0.75) / (n - 1)));
                }
                syncFormFromDraft();
                renderModalPreviewAndStats();
            };
            rowsWrap.appendChild(b);
        });

        // 植え方ボタン
        modal.querySelectorAll('[data-cadp-pattern]').forEach(btn => {
            btn.onclick = () => {
                _plantingModalDraft.pattern = btn.dataset.cadpPattern;
                syncFormFromDraft();
                renderModalPreviewAndStats();
            };
        });

        // マルチ色ボタン
        const mulchBtnsWrap = modal.querySelector('#cadpMulchColorBtns');
        Object.keys(MULCH_COLOR_META).forEach(key => {
            const meta = MULCH_COLOR_META[key];
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'cadp-chip';
            b.dataset.cadpMulchColor = key;
            b.innerHTML = `<span class="cadp-swatch" style="background:${meta.fill};"></span>${meta.label}`;
            b.onclick = () => {
                _plantingModalDraft.mulchColor = key;
                syncFormFromDraft();
                renderModalPreviewAndStats();
            };
            mulchBtnsWrap.appendChild(b);
        });

        // トレイ穴数クイックボタン
        const trayWrap = modal.querySelector('#cadpTrayBtns');
        [72, 128, 200, 288].forEach(h => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'cadp-chip cadp-chip-sm';
            b.dataset.cadpTray = String(h);
            b.textContent = `${h}穴`;
            b.onclick = () => {
                _plantingModalDraft.trayHoles = h;
                syncFormFromDraft();
                renderModalPreviewAndStats();
            };
            trayWrap.appendChild(b);
        });

        // 定番プリセット
        const presetWrap = modal.querySelector('#cadpPresetChips');
        PLANTING_PRESETS.forEach(pr => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'cadp-chip cadp-chip-preset';
            b.textContent = pr.label;
            b.onclick = () => {
                _plantingModalDraft = window.cadNormalizePlantingConfig(Object.assign({}, _plantingModalDraft, pr.cfg));
                syncFormFromDraft();
                renderModalPreviewAndStats();
            };
            presetWrap.appendChild(b);
        });

        // 入力イベント
        const bindInput = (id, key, isBool, isFloat) => {
            const el = modal.querySelector('#' + id);
            if (!el) return;
            const ev = (el.type === 'checkbox') ? 'change' : 'input';
            el.addEventListener(ev, () => {
                if (!_plantingModalDraft) return;
                if (isBool) {
                    _plantingModalDraft[key] = !!el.checked;
                } else if (isFloat) {
                    const num = parseFloat(el.value);
                    if (Number.isFinite(num)) _plantingModalDraft[key] = num;
                } else {
                    _plantingModalDraft[key] = el.value;
                }
                if (id === 'cadpMulchEnabled') {
                    modal.querySelector('#cadpMulchFields').style.display = el.checked ? 'block' : 'none';
                }
                renderModalPreviewAndStats();
            });
        };

        bindInput('cadpCrop', 'crop', false, false);
        bindInput('cadpVariety', 'variety', false, false);
        bindInput('cadpRidgePitch', 'ridgePitchCm', false, true);
        bindInput('cadpBedTop', 'bedTopWidthCm', false, true);
        bindInput('cadpRidgeHeight', 'ridgeHeightCm', false, true);
        bindInput('cadpRowSpacing', 'rowSpacingCm', false, true);
        bindInput('cadpPlantSpacing', 'plantSpacingCm', false, true);
        bindInput('cadpEndMargin', 'endMarginCm', false, true);
        bindInput('cadpCanopy', 'canopyDiameterCm', false, true);
        bindInput('cadpMulchEnabled', 'mulchEnabled', true, false);
        bindInput('cadpMulchWidth', 'mulchWidthCm', false, true);
        bindInput('cadpMulchRollLen', 'mulchRollLengthM', false, true);
        bindInput('cadpTrayHoles', 'trayHoles', false, true);
        bindInput('cadpSparePct', 'spareRatePct', false, true);
        bindInput('cadpExcludeNonPlanting', 'excludeNonPlantingGroups', true, false);
        bindInput('cadpShowIn2D', 'showIn2D', true, false);
        bindInput('cadpShowIn3D', 'showIn3D', true, false);
        bindInput('cadpMemo', 'memo', false, false);

        modal.querySelector('#cadpLoadPlanBtn').onclick = () => {
            if (!window.cadLinkedCultivationPlan) return;
            const synced = window.cadSyncPlantingFromPlan(window.cadLinkedCultivationPlan, { force: true, silent: true });
            _plantingModalDraft = window.cadNormalizePlantingConfig(synced);
            syncFormFromDraft();
            renderModalPreviewAndStats();
        };

        modal.querySelector('#cadpDownloadPngBtn').onclick = () => window.cadDownloadPlantingPng();
        modal.querySelector('#cadpCloseBtn').onclick = () => window.closeCadPlantingModal();

        const applyDraftToCad = () => {
            const normalized = window.cadNormalizePlantingConfig(_plantingModalDraft);
            window.cadSetPlantingConfig(normalized, { recordHistory: true });
            return normalized;
        };

        modal.querySelector('#cadpApplyBtn').onclick = () => {
            applyDraftToCad();
            window.closeCadPlantingModal();
        };

        const open3DHandler = () => {
            applyDraftToCad();
            window.closeCadPlantingModal();
            if (typeof window.openCad3DPreview === 'function') {
                window.openCad3DPreview();
            }
        };
        modal.querySelector('#cadpApply3DBtn').onclick = open3DHandler;
        modal.querySelector('#cadpOpen3DBtn').onclick = open3DHandler;

        window.addEventListener('resize', () => {
            const m = document.getElementById('cadPlantingModal');
            if (m && m.style.display !== 'none') {
                renderModalPreviewAndStats();
            }
        });

        return modal;
    }

    function syncFormFromDraft() {
        const modal = document.getElementById('cadPlantingModal');
        if (!modal || !_plantingModalDraft) return;
        const d = window.cadNormalizePlantingConfig(_plantingModalDraft);
        _plantingModalDraft = d;

        const setVal = (id, v) => {
            const el = modal.querySelector('#' + id);
            if (el) el.value = v;
        };
        setVal('cadpCrop', d.crop);
        setVal('cadpVariety', d.variety);
        setVal('cadpRidgePitch', d.ridgePitchCm);
        setVal('cadpBedTop', d.bedTopWidthCm);
        setVal('cadpRidgeHeight', d.ridgeHeightCm);
        setVal('cadpRowSpacing', d.rowSpacingCm);
        setVal('cadpPlantSpacing', d.plantSpacingCm);
        setVal('cadpEndMargin', d.endMarginCm);
        setVal('cadpCanopy', d.canopyDiameterCm);
        setVal('cadpMulchWidth', d.mulchWidthCm);
        setVal('cadpMulchRollLen', d.mulchRollLengthM);
        setVal('cadpTrayHoles', d.trayHoles);
        setVal('cadpSparePct', d.spareRatePct);
        setVal('cadpMemo', d.memo);

        modal.querySelector('#cadpMulchEnabled').checked = !!d.mulchEnabled;
        modal.querySelector('#cadpMulchFields').style.display = d.mulchEnabled ? 'block' : 'none';
        modal.querySelector('#cadpExcludeNonPlanting').checked = !!d.excludeNonPlantingGroups;
        modal.querySelector('#cadpShowIn2D').checked = !!d.showIn2D;
        modal.querySelector('#cadpShowIn3D').checked = !!d.showIn3D;

        const rowSpWrap = modal.querySelector('#cadpRowSpacingWrap');
        if (rowSpWrap) rowSpWrap.style.opacity = d.rows >= 2 ? '1' : '0.45';
        const rowSpInput = modal.querySelector('#cadpRowSpacing');
        if (rowSpInput) rowSpInput.disabled = d.rows < 2;

        modal.querySelectorAll('[data-cadp-rows]').forEach(b => {
            b.classList.toggle('is-active', Number(b.dataset.cadpRows) === d.rows);
        });
        modal.querySelectorAll('[data-cadp-pattern]').forEach(b => {
            b.classList.toggle('is-active', b.dataset.cadpPattern === d.pattern);
        });
        modal.querySelectorAll('[data-cadp-mulch-color]').forEach(b => {
            b.classList.toggle('is-active', b.dataset.cadpMulchColor === d.mulchColor);
        });
        modal.querySelectorAll('[data-cadp-tray]').forEach(b => {
            b.classList.toggle('is-active', Number(b.dataset.cadpTray) === d.trayHoles);
        });

        const loadPlanBtn = modal.querySelector('#cadpLoadPlanBtn');
        if (loadPlanBtn) {
            const hasPlan = !!window.cadLinkedCultivationPlan;
            loadPlanBtn.disabled = !hasPlan;
            loadPlanBtn.style.opacity = hasPlan ? '1' : '0.45';
            loadPlanBtn.title = hasPlan ? '紐づいた栽培計画の値を読み込みます' : '栽培計画がまだ見つかりません';
        }
    }

    function renderModalPreviewAndStats() {
        const modal = document.getElementById('cadPlantingModal');
        if (!modal || !_plantingModalDraft) return;
        const cfg = window.cadNormalizePlantingConfig(_plantingModalDraft);
        const stats = window.cadComputeAllRidgesPlantingStats(cfg);
        _plantingModalLastStats = stats;

        const canvas = modal.querySelector('#cadpDiagramCanvas');
        window.cadDrawPlantingDiagram(canvas, cfg, stats, { forExport: false });

        // 警告表示
        const warnEl = modal.querySelector('#cadpWarnBanner');
        const warnings = [];
        const totalRidgeRaw = (window.cadUnePolygons || []).length + (window.cadCustomShapes || []).length;
        if (totalRidgeRaw === 0) {
            warnings.push('CADに畝がまだ生成されていません。先に「① 生成」で畝を作ると正確な株数・資材が自動計算されます（寸法図プレビューは確認できます）。');
        }
        if (cfg.rows >= 2 && (cfg.rows - 1) * cfg.rowSpacingCm > cfg.bedTopWidthCm) {
            warnings.push(`条幅（${(cfg.rows - 1) * cfg.rowSpacingCm}cm）が畝天面幅（${cfg.bedTopWidthCm}cm）を超えています。`);
        }
        if (warnings.length) {
            warnEl.style.display = 'block';
            warnEl.innerHTML = warnings.map(w => `<div>⚠️ ${escapeHtml(w)}</div>`).join('');
        } else {
            warnEl.style.display = 'none';
            warnEl.innerHTML = '';
        }

        // KPI試算カード
        const gridEl = modal.querySelector('#cadpStatsGrid');
        gridEl.innerHTML = `
            <div class="cadp-kpi"><div class="cadp-kpi-label">対象畝数 / 総延長</div><div class="cadp-kpi-val">${stats.ridgeCount}本 / ${stats.totalLengthM}m</div>${stats.excludedRidgeCount ? `<div class="cadp-kpi-sub">除外 ${stats.excludedRidgeCount}本</div>` : ''}</div>
            <div class="cadp-kpi cadp-kpi-accent"><div class="cadp-kpi-label">合計植付株数</div><div class="cadp-kpi-val">${stats.totalPlants.toLocaleString()} 株</div><div class="cadp-kpi-sub">10a換算 ${stats.plantsPer10a.toLocaleString()}株</div></div>
            <div class="cadp-kpi"><div class="cadp-kpi-label">予備込 必要苗 (+${cfg.spareRatePct}%)</div><div class="cadp-kpi-val">${stats.totalPlantsWithSpare.toLocaleString()} 株</div></div>
            <div class="cadp-kpi"><div class="cadp-kpi-label">育苗トレイ (${cfg.trayHoles}穴)</div><div class="cadp-kpi-val">${stats.traysNeeded.toLocaleString()} 枚</div></div>
            <div class="cadp-kpi"><div class="cadp-kpi-label">マルチ必要量</div><div class="cadp-kpi-val">${cfg.mulchEnabled ? `${stats.mulchLengthM} m` : 'なし'}</div>${cfg.mulchEnabled ? `<div class="cadp-kpi-sub">${cfg.mulchRollLengthM}m巻 × ${stats.mulchRollsNeeded}巻</div>` : ''}</div>
        `;

        // 畝ごとの内訳テーブル
        const tableWrap = modal.querySelector('#cadpPerRidgeTableWrap');
        if (!stats.perRidge.length) {
            tableWrap.innerHTML = '<div style="padding:8px; color:#94a3b8; font-size:12px;">畝データがありません</div>';
        } else {
            const rowsHtml = stats.perRidge.map(r => `
                <tr class="${r.excluded ? 'is-excluded' : ''}">
                    <td>${escapeHtml(r.label)}</td>
                    <td>${r.lengthM}m</td>
                    <td>${r.excluded ? '除外' : r.plants.toLocaleString() + '株'}</td>
                </tr>`).join('');
            tableWrap.innerHTML = `
                <table class="cadp-table">
                    <thead><tr><th>畝</th><th>長さ</th><th>株数</th></tr></thead>
                    <tbody>${rowsHtml}</tbody>
                </table>`;
        }
    }

    window.openCadPlantingModal = function openCadPlantingModal(opts) {
        const o = opts || {};
        if (!window.cadTargetId && !(window.cadUnePolygons && window.cadUnePolygons.length) && !(window.cadCustomShapes && window.cadCustomShapes.length)) {
            alert('先に農業CADで圃場を開いてください。');
            return;
        }
        const modal = ensureCadPlantingModal_();
        const existing = window.cadGetPlantingConfig({ createIfMissing: true });
        _plantingModalDraft = window.cadNormalizePlantingConfig(existing);

        // CADの基準畝幅が手動変更されていれば優先同期（未設定作成時）
        if (!window.cadPlantingConfig) {
            const cw = getCadWidthFallbackCm();
            if (cw > 0) _plantingModalDraft.ridgePitchCm = cw;
        }

        const fieldLabel = document.getElementById('cadpFieldLabel');
        if (fieldLabel) {
            const txt = (document.getElementById('cadTargetName')?.textContent || '').trim();
            fieldLabel.textContent = txt ? `（${txt}）` : '';
        }

        modal.style.display = 'flex';
        syncFormFromDraft();
        requestAnimationFrame(() => renderModalPreviewAndStats());

        if (o.from3D) {
            const btn3d = modal.querySelector('#cadpApply3DBtn');
            if (btn3d) btn3d.focus();
        }
    };

    window.closeCadPlantingModal = function closeCadPlantingModal() {
        const modal = document.getElementById('cadPlantingModal');
        if (modal) modal.style.display = 'none';
    };

    window.onCad3DPlantingToggle = function onCad3DPlantingToggle(checked) {
        const cfg = window.cadGetPlantingConfig({ createIfMissing: true });
        cfg.showIn3D = !!checked;
        window.cadSetPlantingConfig(cfg, { silent: false, recordHistory: false });
    };
})();
