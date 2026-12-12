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
    window.CAD_PLANTING_RIDGE_KEYS = [
        'crop', 'variety', 'rows', 'rowSpacingCm', 'plantSpacingCm',
        'endMarginCm', 'pattern', 'canopyDiameterCm',
        'mulchEnabled', 'mulchColor', 'trayHoles', 'skip'
    ];

    let _plantingDotsCache = new WeakMap();
    let _plantingModalDraft = null;
    let _plantingModalLastStats = null;
    let _plantingScope = 'all'; // 'all' | 'selected'
    let _plantingSelectedPolys = new Set();
    let _plantingSelectedDraft = null;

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

    function clampRowSpacingToBed(rows, rowSpacingCm, bedTopWidthCm) {
        if (rows < 2) return rowSpacingCm;
        const maxSpan = Math.max(8, bedTopWidthCm - 10);
        if ((rows - 1) * rowSpacingCm > maxSpan) {
            return Math.max(8, Math.floor(maxSpan / (rows - 1)));
        }
        return rowSpacingCm;
    }

    function calcMedian(arr) {
        if (!Array.isArray(arr) || !arr.length) return null;
        const sorted = arr.slice().sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
    }

    /**
     * CAD図面上の実ポリゴンから畝間・畝幅・長さを実測する
     */
    window.cadMeasureRidgeGeometry = function cadMeasureRidgeGeometry() {
        const une = Array.isArray(window.cadUnePolygons) ? window.cadUnePolygons : [];
        const custom = Array.isArray(window.cadCustomShapes) ? window.cadCustomShapes : [];
        const all = [...une, ...custom].filter(Boolean);
        const cadWidthSettingCm = getCadWidthFallbackCm();
        const perPolyWidthCm = new Map();

        if (!all.length) {
            return {
                ridgeCount: 0,
                measuredRidgeCount: 0,
                pitchCm: null,
                widthCm: null,
                avgLengthM: 0,
                totalLengthM: 0,
                cadWidthSettingCm: cadWidthSettingCm,
                perPolyWidthCm: perPolyWidthCm
            };
        }

        // 全畝共通のローカル座標原点を取得
        let originLat = null;
        let originLng = null;
        const polyRings = [];
        all.forEach((poly) => {
            const rings = extractLatLngRingsFromPoly(poly);
            polyRings.push({ poly: poly, rings: rings });
            if (originLat === null && rings.length && rings[0].length) {
                originLat = rings[0][0].lat;
                originLng = rings[0][0].lng;
            }
        });

        if (originLat === null || originLng === null) {
            return {
                ridgeCount: all.length,
                measuredRidgeCount: 0,
                pitchCm: null,
                widthCm: null,
                avgLengthM: 0,
                totalLengthM: 0,
                cadWidthSettingCm: cadWidthSettingCm,
                perPolyWidthCm: perPolyWidthCm
            };
        }

        const mPerDegLat = 111320;
        const mPerDegLng = 111320 * Math.cos((originLat * Math.PI) / 180);
        const fallbackRad = getFallbackAngleRadFromCad();

        const widthsM = [];
        let totalLengthM = 0;
        let validCount = 0;
        const nonMakura = [];

        polyRings.forEach(({ poly, rings }) => {
            if (!rings.length || rings[0].length < 3) return;
            const localOuter = rings[0].map((pt) => ({
                x: (pt.lng - originLng) * mPerDegLng,
                y: (pt.lat - originLat) * mPerDegLat
            }));
            const m = window.cadExtractPolyLocalMetrics(localOuter, fallbackRad);
            let cx = 0;
            let cy = 0;
            localOuter.forEach((p) => { cx += p.x; cy += p.y; });
            cx /= localOuter.length;
            cy /= localOuter.length;

            validCount++;
            totalLengthM += m.lengthM;
            if (m.widthM > 0.1 && m.widthM < 10) {
                widthsM.push(m.widthM);
                perPolyWidthCm.set(poly, Math.round(m.widthM * 1000) / 10);
            }
            if (String(poly.uneGroup || '') !== '枕') {
                nonMakura.push({ ux: m.ux, uy: m.uy, cx: cx, cy: cy });
            }
        });

        let pitchM = null;
        if (nonMakura.length >= 2) {
            const refUx = nonMakura[0].ux;
            const refUy = nonMakura[0].uy;
            const vx = -refUy;
            const vy = refUx;
            const projs = nonMakura.map((it) => it.cx * vx + it.cy * vy).sort((a, b) => a - b);
            const diffs = [];
            for (let i = 1; i < projs.length; i++) {
                const d = projs[i] - projs[i - 1];
                if (d > 0.25 && d < 6.0) diffs.push(d);
            }
            pitchM = calcMedian(diffs);
        }

        const widthMedM = calcMedian(widthsM);
        const round1 = (v) => Math.round(v * 10) / 10;
        return {
            ridgeCount: all.length,
            measuredRidgeCount: nonMakura.length,
            pitchCm: pitchM != null ? round1(pitchM * 100) : null,
            widthCm: widthMedM != null ? round1(widthMedM * 100) : null,
            avgLengthM: validCount > 0 ? round1(totalLengthM / validCount) : 0,
            totalLengthM: round1(totalLengthM),
            cadWidthSettingCm: cadWidthSettingCm,
            perPolyWidthCm: perPolyWidthCm
        };
    };

    function buildInitialConfigFromContext() {
        const seed = {};
        const geo = window.cadMeasureRidgeGeometry();
        const cadWidth = getCadWidthFallbackCm();
        const plan = window.cadLinkedCultivationPlan;

        if (geo.pitchCm && geo.pitchCm > 0) {
            seed.ridgePitchCm = geo.pitchCm;
        } else if (plan && Number(plan.rSpace) > 0) {
            seed.ridgePitchCm = Number(plan.rSpace);
        } else if (cadWidth > 0) {
            seed.ridgePitchCm = cadWidth;
        }

        const cadBedTop = (typeof window.getCadBedTopWidthCm === 'function' && window.getCadBedTopWidthCm() > 0)
            ? Number(window.getCadBedTopWidthCm())
            : null;
        if (geo.widthCm && geo.widthCm > 0) {
            const maxTop = Math.max(20, (seed.ridgePitchCm || 150) - 10);
            seed.bedTopWidthCm = Math.min(maxTop, Math.max(20, geo.widthCm));
        } else if (cadBedTop && cadBedTop > 0) {
            const maxTop = Math.max(20, (seed.ridgePitchCm || 150) - 10);
            seed.bedTopWidthCm = Math.min(maxTop, Math.max(20, cadBedTop));
        }

        if (plan && typeof plan === 'object') {
            if (Number(plan.pSpace) > 0) seed.plantSpacingCm = Number(plan.pSpace);
            if (parseInt(plan.rows, 10) > 0) seed.rows = parseInt(plan.rows, 10);
            if (parseInt(plan.holes, 10) > 0) seed.trayHoles = parseInt(plan.holes, 10);
            if (plan.crop) seed.crop = String(plan.crop).trim();
            if (plan.variety) seed.variety = String(plan.variety).trim();
        }
        if (!seed.crop && Array.isArray(window.cadDrawingCrops) && window.cadDrawingCrops.length) {
            seed.crop = String(window.cadDrawingCrops[0] || '').trim();
        }
        const normalized = window.cadNormalizePlantingConfig(seed);
        if (normalized.rows >= 2) {
            const estRow = Math.max(15, Math.round((normalized.bedTopWidthCm * 0.55) / (normalized.rows - 1) / 5) * 5);
            normalized.rowSpacingCm = clampRowSpacingToBed(normalized.rows, estRow, normalized.bedTopWidthCm);
        }
        return normalized;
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
        const geo = window.cadMeasureRidgeGeometry();
        const base = window.cadPlantingConfig
            ? Object.assign({}, window.cadPlantingConfig)
            : buildInitialConfigFromContext();

        if (geo.pitchCm && geo.pitchCm > 0) {
            base.ridgePitchCm = geo.pitchCm;
        } else if (Number(planParams.rSpace) > 0) {
            base.ridgePitchCm = Number(planParams.rSpace);
        }
        if (geo.widthCm && geo.widthCm > 0) {
            base.bedTopWidthCm = Math.min(Math.max(20, base.ridgePitchCm - 10), Math.max(20, geo.widthCm));
        } else if (typeof window.getCadBedTopWidthCm === 'function' && window.getCadBedTopWidthCm() > 0) {
            const maxTop = Math.max(20, base.ridgePitchCm - 10);
            base.bedTopWidthCm = Math.min(maxTop, Math.max(20, Number(window.getCadBedTopWidthCm())));
        }

        if (Number(planParams.pSpace) > 0) base.plantSpacingCm = Number(planParams.pSpace);
        if (parseInt(planParams.rows, 10) > 0) {
            base.rows = parseInt(planParams.rows, 10);
            const hasCadBedTop = typeof window.getCadBedTopWidthCm === 'function' && window.getCadBedTopWidthCm() > 0;
            if (!geo.widthCm && !hasCadBedTop) {
                const estBedTop = Math.min(base.ridgePitchCm - 10, Math.max(20, Math.round((base.ridgePitchCm * 0.6) / 5) * 5));
                base.bedTopWidthCm = o.force ? estBedTop : (base.bedTopWidthCm || estBedTop);
            }
            if (base.rows >= 2) {
                const rawRowSp = Math.max(15, Math.round((base.bedTopWidthCm * 0.55) / Math.max(1, base.rows - 1) / 5) * 5);
                base.rowSpacingCm = clampRowSpacingToBed(base.rows, rawRowSp, base.bedTopWidthCm);
            }
        }
        if (parseInt(planParams.holes, 10) > 0) base.trayHoles = parseInt(planParams.holes, 10);
        if (planParams.crop) base.crop = String(planParams.crop).trim();
        if (planParams.variety) base.variety = String(planParams.variety).trim();

        const normalized = window.cadNormalizePlantingConfig(base);
        if (o.force) {
            return window.cadSetPlantingConfig(normalized, { silent: !!o.silent, recordHistory: !!o.recordHistory });
        }
        if (typeof window.cadRenderPlantingSaveTabBadge === 'function') {
            try { window.cadRenderPlantingSaveTabBadge(); } catch (e) {}
        }
        return normalized;
    };

    // =========================================================================
    // 畝ごとの個別設定（poly.plantingOverride）
    // =========================================================================

    window.cadGetRidgePlantingOverride = function cadGetRidgePlantingOverride(poly) {
        if (!poly || !poly.plantingOverride || typeof poly.plantingOverride !== 'object') return null;
        return poly.plantingOverride;
    };

    window.cadSetRidgePlantingOverride = function cadSetRidgePlantingOverride(poly, partialOrNull, opts) {
        if (!poly) return null;
        if (!partialOrNull || typeof partialOrNull !== 'object') {
            delete poly.plantingOverride;
            window.cadInvalidatePlantingCache();
            return null;
        }
        const o = opts || {};
        const globalCfg = window.cadNormalizePlantingConfig(o.globalCfg || window.cadGetPlantingConfig({ createIfMissing: true }));
        const candidateInput = Object.assign({}, globalCfg);
        window.CAD_PLANTING_RIDGE_KEYS.forEach((k) => {
            if (Object.prototype.hasOwnProperty.call(partialOrNull, k) && partialOrNull[k] !== undefined) {
                candidateInput[k] = partialOrNull[k];
            }
        });
        const normCandidate = window.cadNormalizePlantingConfig(candidateInput);
        const out = {};
        window.CAD_PLANTING_RIDGE_KEYS.forEach((k) => {
            if (k === 'skip') {
                if (partialOrNull.skip) out.skip = true;
                return;
            }
            if (normCandidate[k] !== globalCfg[k]) {
                out[k] = normCandidate[k];
            }
        });

        if (Object.keys(out).length === 0) {
            delete poly.plantingOverride;
            window.cadInvalidatePlantingCache();
            return null;
        }
        poly.plantingOverride = out;
        window.cadInvalidatePlantingCache();
        return out;
    };

    window.cadGetEffectivePlantingConfigForPoly = function cadGetEffectivePlantingConfigForPoly(poly, globalCfg) {
        const base = window.cadNormalizePlantingConfig(globalCfg || window.cadGetPlantingConfig({ createIfMissing: true }));
        const ov = window.cadGetRidgePlantingOverride(poly);
        if (!ov) {
            base._skip = false;
            return base;
        }
        const merged = window.cadNormalizePlantingConfig(Object.assign({}, base, ov));
        merged._skip = !!ov.skip;
        return merged;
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

    function isRidgeExcluded(poly, effCfg) {
        if (!poly) return true;
        const ov = window.cadGetRidgePlantingOverride(poly);
        if ((effCfg && effCfg._skip) || (ov && ov.skip)) return true;
        if (effCfg && effCfg.excludeNonPlantingGroups) {
            const g = String(poly.uneGroup || '');
            if (g === '空け' || g === '端') return true;
        }
        return false;
    }

    function formatEffSummary(effCfg, skip, overridden) {
        if (skip) return '植えない';
        if (!overridden) return '共通';
        const pat = effCfg.pattern === 'staggered' ? '千鳥' : '並列';
        const cropPrefix = effCfg.crop ? `${effCfg.crop} ` : '';
        return `個別：${cropPrefix}${effCfg.rows}条${pat} ${effCfg.plantSpacingCm}cm`;
    }

    window.cadComputeAllRidgesPlantingStats = function cadComputeAllRidgesPlantingStats(rawCfg) {
        const cfg = window.cadNormalizePlantingConfig(rawCfg || window.cadGetPlantingConfig({ createIfMissing: true }));
        const une = Array.isArray(window.cadUnePolygons) ? window.cadUnePolygons : [];
        const custom = Array.isArray(window.cadCustomShapes) ? window.cadCustomShapes : [];
        const all = [...une, ...custom];

        let ridgeCount = 0;
        let excludedRidgeCount = 0;
        let overriddenRidgeCount = 0;
        let rowOverflowRidges = 0;
        let totalLengthM = 0;
        let mulchLengthRaw = 0;
        let totalPlants = 0;
        const perRidge = [];
        const byCropMap = new Map();

        all.forEach((poly, idx) => {
            if (!poly) return;
            const ov = window.cadGetRidgePlantingOverride(poly);
            const overridden = !!(ov && Object.keys(ov).length > 0);
            if (overridden) overriddenRidgeCount++;

            const effCfg = window.cadGetEffectivePlantingConfigForPoly(poly, cfg);
            const skip = !!effCfg._skip;
            const excluded = isRidgeExcluded(poly, effCfg);
            const res = computeLatLngPlantPointsForPoly(poly, effCfg);
            const label = getRidgeDisplayLabel(poly, idx + 1);
            const group = String(poly.uneGroup || '');
            const lenRounded = Math.round(res.lengthM * 10) / 10;
            const widthCm = Math.round(res.widthM * 1000) / 10;
            const summary = formatEffSummary(effCfg, skip, overridden);

            if (excluded) {
                excludedRidgeCount++;
                perRidge.push({
                    poly: poly,
                    label: label,
                    group: group,
                    lengthM: lenRounded,
                    widthCm: widthCm,
                    plants: 0,
                    excluded: true,
                    skip: skip,
                    overridden: overridden,
                    summary: skip ? '植えない' : '除外（' + (group || '対象外') + '）',
                    crop: effCfg.crop,
                    rowOverflow: false
                });
                return;
            }

            const rowOverflow = effCfg.rows >= 2 && ((effCfg.rows - 1) * (effCfg.rowSpacingCm / 100) > (res.widthM - 0.02));
            if (rowOverflow) rowOverflowRidges++;

            ridgeCount++;
            totalLengthM += res.lengthM;
            totalPlants += res.totalCount;
            if (effCfg.mulchEnabled) {
                mulchLengthRaw += res.lengthM + 1.0;
            }

            const cropKey = `${effCfg.crop}\t${effCfg.variety}\t${effCfg.trayHoles}`;
            let grp = byCropMap.get(cropKey);
            if (!grp) {
                grp = {
                    crop: effCfg.crop || '作物未指定',
                    variety: effCfg.variety || '',
                    trayHoles: effCfg.trayHoles,
                    ridges: 0,
                    lengthM: 0,
                    plants: 0
                };
                byCropMap.set(cropKey, grp);
            }
            grp.ridges++;
            grp.lengthM += res.lengthM;
            grp.plants += res.totalCount;

            perRidge.push({
                poly: poly,
                label: label,
                group: group,
                lengthM: lenRounded,
                widthCm: widthCm,
                plants: res.totalCount,
                excluded: false,
                skip: false,
                overridden: overridden,
                summary: summary,
                crop: effCfg.crop,
                rowOverflow: rowOverflow
            });
        });

        let totalPlantsWithSpare = 0;
        let traysNeeded = 0;
        const byCrop = [];
        byCropMap.forEach((grp) => {
            const pWithSpare = Math.ceil(grp.plants * (1 + cfg.spareRatePct / 100));
            const trays = grp.trayHoles > 0 ? Math.ceil(pWithSpare / grp.trayHoles) : 0;
            totalPlantsWithSpare += pWithSpare;
            traysNeeded += trays;
            byCrop.push({
                crop: grp.crop,
                variety: grp.variety,
                ridges: grp.ridges,
                lengthM: Math.round(grp.lengthM * 10) / 10,
                plants: grp.plants,
                plantsWithSpare: pWithSpare,
                trayHoles: grp.trayHoles,
                trays: trays
            });
        });

        const totalLengthRounded = Math.round(totalLengthM * 10) / 10;
        const mulchLengthM = mulchLengthRaw > 0
            ? Math.round(mulchLengthRaw * 10) / 10
            : 0;
        const mulchRollsNeeded = (cfg.mulchRollLengthM > 0 && mulchLengthM > 0)
            ? Math.ceil(mulchLengthM / cfg.mulchRollLengthM)
            : 0;
        const plantsPer10a = (cfg.ridgePitchCm > 0 && cfg.plantSpacingCm > 0)
            ? Math.round((1000 / ((cfg.ridgePitchCm / 100) * (cfg.plantSpacingCm / 100))) * cfg.rows)
            : 0;

        return {
            ridgeCount: ridgeCount,
            excludedRidgeCount: excludedRidgeCount,
            overriddenRidgeCount: overriddenRidgeCount,
            rowOverflowRidges: rowOverflowRidges,
            totalLengthM: totalLengthRounded,
            totalPlants: totalPlants,
            totalPlantsWithSpare: totalPlantsWithSpare,
            traysNeeded: traysNeeded,
            mulchLengthM: mulchLengthM,
            mulchRollsNeeded: mulchRollsNeeded,
            plantsPer10a: plantsPer10a,
            byCrop: byCrop,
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
                overriddenRidgeCount: stats.overriddenRidgeCount,
                rowOverflowRidges: stats.rowOverflowRidges,
                totalLengthM: stats.totalLengthM,
                totalPlants: stats.totalPlants,
                totalPlantsWithSpare: stats.totalPlantsWithSpare,
                traysNeeded: stats.traysNeeded,
                mulchLengthM: stats.mulchLengthM,
                mulchRollsNeeded: stats.mulchRollsNeeded,
                plantsPer10a: stats.plantsPer10a,
                byCrop: stats.byCrop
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

        const visibleScreenPts = [];

        for (let idx = 0; idx < allPolys.length; idx++) {
            const poly = allPolys[idx];
            if (!poly) continue;
            const ov = window.cadGetRidgePlantingOverride(poly);
            const effCfg = window.cadGetEffectivePlantingConfigForPoly(poly, cfg);
            if (isRidgeExcluded(poly, effCfg)) continue;

            const fp = getPolyCoordsFingerprint(poly) + '#' + buildConfigHash(effCfg) + '#' + (ov ? JSON.stringify(ov) : '');
            let cached = _plantingDotsCache.get(poly);
            if (!cached || cached.fp !== fp) {
                const computed = computeLatLngPlantPointsForPoly(poly, effCfg);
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

    function drawTopViewDiagram(ctx, box, cfg, isExport, titleSuffix, highlightOpts) {
        const { x, y, w, h } = box;
        const pitch = cfg.ridgePitchCm;
        const bedTop = cfg.bedTopWidthCm;
        const furrow = Math.max(10, pitch - bedTop);
        const rows = cfg.rows;
        const rowSpacing = cfg.rowSpacingCm;
        const plantSpacing = cfg.plantSpacingCm;
        const endMargin = cfg.endMarginCm;
        const hl = highlightOpts || {};
        const highlightOn = !!hl.enabled;

        // タイトル
        ctx.save();
        ctx.fillStyle = '#1e293b';
        ctx.font = `bold ${isExport ? 17 : 13}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const titleText = titleSuffix ? `① 平面図（${titleSuffix}）` : '① 平面図（上から見た配置）';
        ctx.fillText(titleText, x, y);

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
        [ridge1X, ridge2X].forEach((rx, ridgeIdx) => {
            // 畝本体（マルチ有無）
            ctx.fillStyle = cfg.mulchEnabled ? mulchMeta.fill : '#a1887f';
            ctx.fillRect(rx, oy, bedPxW, drawH);
            ctx.strokeStyle = cfg.mulchEnabled ? mulchMeta.stroke : '#6d4c41';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(rx, oy, bedPxW, drawH);

            // 選択中ハイライト（平面図サンプル畝）
            if (highlightOn) {
                ctx.save();
                ctx.strokeStyle = '#FFEB3B';
                ctx.lineWidth = 3.5;
                ctx.shadowColor = 'rgba(255, 235, 59, 0.85)';
                ctx.shadowBlur = 10;
                ctx.strokeRect(rx - 2, oy - 2, bedPxW + 4, drawH + 4);
                ctx.restore();
                if (ridgeIdx === 0 && hl.label) {
                    ctx.save();
                    ctx.fillStyle = '#FFEB3B';
                    ctx.strokeStyle = '#f57f17';
                    ctx.lineWidth = 1;
                    ctx.font = `bold ${isExport ? 13 : 11}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'bottom';
                    const tag = String(hl.label);
                    const tw = ctx.measureText(tag).width;
                    const bx = rx + bedPxW * 0.5;
                    const by = oy - 6;
                    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
                    ctx.fillRect(bx - tw * 0.5 - 6, by - 16, tw + 12, 18);
                    ctx.strokeStyle = '#FFEB3B';
                    ctx.strokeRect(bx - tw * 0.5 - 6, by - 16, tw + 12, 18);
                    ctx.fillStyle = '#FFEB3B';
                    ctx.fillText(tag, bx, by - 2);
                    ctx.restore();
                }
            }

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

    function pointInPolyLocal_(pts, x, y) {
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const xi = pts[i].x;
            const yi = pts[i].y;
            const xj = pts[j].x;
            const yj = pts[j].y;
            const intersect = ((yi > y) !== (yj > y)) &&
                (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    }

    function buildRidgeOverviewItems_(stats) {
        const rows = (stats && Array.isArray(stats.perRidge)) ? stats.perRidge : [];
        let originLat = null;
        let originLng = null;
        rows.forEach((r) => {
            if (originLat != null) return;
            const rings = extractLatLngRingsFromPoly(r.poly);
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
            const rings = extractLatLngRingsFromPoly(r.poly);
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
            items.push({
                idx: idx,
                poly: r.poly,
                label: r.label,
                excluded: !!r.excluded,
                selected: !!(r.poly && _plantingSelectedPolys.has(r.poly)),
                local: local,
                cx: cx,
                cy: cy,
                fill: fill || '#8BC34A'
            });
        });
        return items;
    }

    window.cadDrawPlantingRidgeOverview = function cadDrawPlantingRidgeOverview(canvas, stats) {
        if (!canvas) return;
        const items = buildRidgeOverviewItems_(stats);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const logicalW = Math.max(280, canvas.clientWidth || 560);
        const logicalH = items.length ? Math.max(160, Math.min(280, Math.round(logicalW * 0.42))) : 72;

        canvas.width = Math.round(logicalW * dpr);
        canvas.height = Math.round(logicalH * dpr);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.save();
        ctx.scale(dpr, dpr);

        ctx.fillStyle = '#efe6dc';
        ctx.fillRect(0, 0, logicalW, logicalH);

        if (!items.length) {
            ctx.fillStyle = '#64748b';
            ctx.font = '12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('畝がまだないため配置図を表示できません', logicalW * 0.5, logicalH * 0.5);
            ctx.restore();
            canvas._cadpHitItems = [];
            return;
        }

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        items.forEach((it) => {
            it.local.forEach((p) => {
                if (p.x < minX) minX = p.x;
                if (p.y < minY) minY = p.y;
                if (p.x > maxX) maxX = p.x;
                if (p.y > maxY) maxY = p.y;
            });
        });
        const pad = 18;
        const spanX = Math.max(0.5, maxX - minX);
        const spanY = Math.max(0.5, maxY - minY);
        const scale = Math.min((logicalW - pad * 2) / spanX, (logicalH - pad * 2) / spanY);
        const padX = (logicalW - spanX * scale) * 0.5;
        const padY = (logicalH - spanY * scale) * 0.5;
        // 画面上は北を上に（Y反転）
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
            ctx.globalAlpha = asSelected ? 0.92 : (it.excluded ? 0.45 : 0.72);
            ctx.fill();
            ctx.globalAlpha = 1;
            if (asSelected) {
                ctx.strokeStyle = '#FFEB3B';
                ctx.lineWidth = 3.2;
                ctx.shadowColor = 'rgba(255, 235, 59, 0.9)';
                ctx.shadowBlur = 8;
            } else {
                ctx.strokeStyle = it.excluded ? '#94a3b8' : '#558B2F';
                ctx.lineWidth = 1.4;
                ctx.shadowBlur = 0;
            }
            ctx.stroke();
            ctx.shadowBlur = 0;

            const c = toScreen({ x: it.cx, y: it.cy });
            ctx.font = `bold ${asSelected ? 12 : 10}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(0,0,0,0.55)';
            ctx.strokeText(String(it.label), c.x, c.y);
            ctx.fillStyle = asSelected ? '#FFEB3B' : '#ffffff';
            ctx.fillText(String(it.label), c.x, c.y);

            hitItems.push({
                poly: it.poly,
                idx: it.idx,
                screenPts: screenPts
            });
        };

        // 非選択を先に、選択を前面に
        items.filter((it) => !it.selected).forEach((it) => drawOne(it, false));
        items.filter((it) => it.selected).forEach((it) => drawOne(it, true));

        const selCount = items.filter((it) => it.selected).length;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.fillRect(8, 8, 118, 22);
        ctx.fillStyle = selCount > 0 ? '#FFEB3B' : '#e2e8f0';
        ctx.font = 'bold 11px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(selCount > 0 ? `選択中 ${selCount} 本` : '未選択', 16, 19);

        ctx.restore();
        canvas._cadpHitItems = hitItems;
        canvas._cadpLogical = { w: logicalW, h: logicalH };
    };

    function bindRidgeOverviewCanvasOnce_(canvas) {
        if (!canvas || canvas._cadpBound) return;
        canvas._cadpBound = true;
        canvas.addEventListener('click', (ev) => {
            const items = canvas._cadpHitItems || [];
            if (!items.length) return;
            const rect = canvas.getBoundingClientRect();
            const logical = canvas._cadpLogical || { w: rect.width, h: rect.height };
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
            if (_plantingSelectedPolys.has(hit.poly)) _plantingSelectedPolys.delete(hit.poly);
            else _plantingSelectedPolys.add(hit.poly);
            if (_plantingScope === 'selected') {
                refreshSelectedDraftFromFirstPoly();
                syncFormFromDraft();
            }
            renderModalPreviewAndStats();
        });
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
            drawTopViewDiagram(ctx, { x: 42, y: 116, w: logicalW - 84, h: 462 }, cfg, true, o.titleSuffix, o.highlight);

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

            const hasMultiCrop = Array.isArray(st.byCrop) && st.byCrop.length >= 2;
            const rowsData = [
                ['対象畝数 / 総延長', `${st.ridgeCount} 本 / ${st.totalLengthM} m`],
                ['合計植付株数', `${st.totalPlants.toLocaleString()} 株`],
                [`予備込必要苗 (+${cfg.spareRatePct}%)`, `${st.totalPlantsWithSpare.toLocaleString()} 株`],
                [`育苗トレイ合計`, `${st.traysNeeded.toLocaleString()} 枚`],
                ['マルチ必要長', st.mulchLengthM > 0 ? `${st.mulchLengthM} m (${st.mulchRollsNeeded}巻)` : 'マルチなし'],
                ['共通設定の10a密度', `${st.plantsPer10a.toLocaleString()} 株/10a`]
            ];
            let ry = sy + 56;
            const rowStep = hasMultiCrop ? 30 : 40;
            rowsData.forEach(([k, v]) => {
                ctx.fillStyle = '#475569';
                ctx.font = `${hasMultiCrop ? 13 : 14}px sans-serif`;
                ctx.textAlign = 'left';
                ctx.fillText(k, sx + 20, ry);
                ctx.fillStyle = '#0f172a';
                ctx.font = `bold ${hasMultiCrop ? 14 : 16}px sans-serif`;
                ctx.textAlign = 'right';
                ctx.fillText(v, sx + sw - 20, ry);
                ctx.strokeStyle = '#e2e8f0';
                ctx.beginPath();
                ctx.moveTo(sx + 20, ry + rowStep - 12);
                ctx.lineTo(sx + sw - 20, ry + rowStep - 12);
                ctx.stroke();
                ry += rowStep;
            });

            if (hasMultiCrop) {
                ctx.fillStyle = '#1e3a8a';
                ctx.font = 'bold 12px sans-serif';
                ctx.textAlign = 'left';
                ctx.fillText('作物別内訳:', sx + 20, ry + 6);
                ry += 22;
                st.byCrop.slice(0, 4).forEach((c) => {
                    const name = [c.crop, c.variety].filter(Boolean).join('/');
                    ctx.fillStyle = '#334155';
                    ctx.font = '12px sans-serif';
                    ctx.textAlign = 'left';
                    ctx.fillText(`${name.slice(0, 14)} (${c.ridges}本)`, sx + 20, ry);
                    ctx.textAlign = 'right';
                    ctx.fillText(`${c.plants.toLocaleString()}株 / ${c.trays}枚(${c.trayHoles}穴)`, sx + sw - 20, ry);
                    ry += 20;
                });
            }

            if (cfg.memo && ry < sy + sh - 36) {
                ctx.fillStyle = '#334155';
                ctx.font = 'bold 12px sans-serif';
                ctx.textAlign = 'left';
                ctx.fillText('📝 定植メモ:', sx + 20, ry + 8);
                ctx.font = '12px sans-serif';
                const memoLines = cfg.memo.slice(0, 90).match(/.{1,30}/g) || [];
                memoLines.slice(0, 2).forEach((line, li) => {
                    if (ry + 28 + li * 18 < sy + sh - 8) {
                        ctx.fillText(line, sx + 20, ry + 28 + li * 18);
                    }
                });
            }
        } else {
            const topH = Math.round(logicalH * 0.56);
            drawTopViewDiagram(ctx, { x: 14, y: 12, w: logicalW - 28, h: topH - 16 }, cfg, false, o.titleSuffix, o.highlight);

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
        const overrideBit = stats.overriddenRidgeCount > 0 ? ` / 個別設定 ${stats.overriddenRidgeCount}本` : '';
        box.innerHTML = `
            <div style="background:#132a1c; border:1px solid #2e7d32; border-radius:8px; padding:10px; margin-bottom:10px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
                    <div style="font-size:12px; font-weight:bold; color:#a5d6a7;">
                        🌱 栽植設定済み（図面と一緒にDB保存されます）${cropBit ? '・' + escapeHtml(cropBit) : ''}
                    </div>
                    <button type="button" onclick="openCadPlantingModal()" style="background:#2e7d32; color:#fff; border:none; padding:5px 10px; border-radius:5px; font-weight:bold; font-size:11px; cursor:pointer;">編集・試算</button>
                </div>
                <div style="font-size:11px; color:#e2e8f0; line-height:1.5;">
                    ${cfg.rows}条${patternLabel} / 株間 ${cfg.plantSpacingCm}cm / 畝間 ${cfg.ridgePitchCm}cm${overrideBit} ・
                    <strong>${stats.totalPlants.toLocaleString()}株</strong>（予備込 ${stats.totalPlantsWithSpare.toLocaleString()}株 / トレイ ${stats.traysNeeded}枚${stats.mulchLengthM > 0 ? ` / マルチ ${stats.mulchLengthM}m` : ''}）
                </div>
            </div>`;
    };

    // =========================================================================
    // モーダルUI（openCadPlantingModal / closeCadPlantingModal）
    // =========================================================================

    function getActiveEditDraft() {
        if (_plantingScope === 'selected') {
            return _plantingSelectedDraft;
        }
        return _plantingModalDraft;
    }

    function getFirstSelectedPoly(stats) {
        if (!_plantingSelectedPolys.size) return null;
        if (stats && Array.isArray(stats.perRidge)) {
            const hit = stats.perRidge.find((r) => r.poly && _plantingSelectedPolys.has(r.poly));
            if (hit) return hit;
        }
        const first = _plantingSelectedPolys.values().next().value;
        return first ? { poly: first, label: getRidgeDisplayLabel(first, 1) } : null;
    }

    function refreshSelectedDraftFromFirstPoly() {
        const baseGlobal = window.cadNormalizePlantingConfig(_plantingModalDraft || window.cadGetPlantingConfig({ createIfMissing: true }));
        const allPolys = [...(window.cadUnePolygons || []), ...(window.cadCustomShapes || [])];
        const firstPoly = allPolys.find((p) => p && _plantingSelectedPolys.has(p));
        if (!firstPoly) {
            _plantingSelectedDraft = null;
            return;
        }
        const eff = window.cadGetEffectivePlantingConfigForPoly(firstPoly, baseGlobal);
        _plantingSelectedDraft = Object.assign({}, eff);
        _plantingSelectedDraft.skip = !!eff._skip;
    }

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
                    <div class="cadp-ridge-map-card" id="cadpRidgeMapCard">
                        <div class="cadp-ridge-map-head">
                            <span class="cadp-ridge-map-title">🗺 畝配置図（選択中をハイライト）</span>
                            <span class="cadp-ridge-map-hint" id="cadpRidgeMapHint">タップで選択切替</span>
                        </div>
                        <canvas id="cadpRidgeMapCanvas"></canvas>
                    </div>
                    <div id="cadpWarnBanner" class="cadp-warn-banner" style="display:none;"></div>
                    <div id="cadpStatsGrid" class="cadp-stats-grid"></div>
                    <div id="cadpCropBreakdown" class="cadp-crop-breakdown" style="display:none;"></div>
                    <details class="cadp-details" open>
                        <summary>📋 畝リスト・株数内訳（チェックで個別設定対象を選択）</summary>
                        <div class="cadp-list-actions">
                            <button type="button" id="cadpSelectAllBtn" class="cadp-chip cadp-chip-sm">全選択</button>
                            <button type="button" id="cadpSelectNoneBtn" class="cadp-chip cadp-chip-sm">選択解除</button>
                            <button type="button" id="cadpSelectCadBtn" class="cadp-chip cadp-chip-sm">🎯 CADで選択中の畝を選ぶ</button>
                        </div>
                        <div id="cadpPerRidgeTableWrap" class="cadp-table-wrap"></div>
                    </details>
                </div>
                <div class="cadp-form-col">
                    <div class="cadp-scope-toggle">
                        <button type="button" class="cadp-scope-btn is-active" data-cadp-scope="all">🌐 全畝（共通設定）</button>
                        <button type="button" class="cadp-scope-btn" data-cadp-scope="selected">🎯 選んだ畝だけ（個別設定）</button>
                    </div>

                    <div id="cadpScopeSelectedNotice" class="cadp-warn-banner" style="display:none; margin-top:0; margin-bottom:10px;"></div>

                    <div id="cadpFormBodyWrap">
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
                            <label id="cadpRidgeSkipWrap" class="cadp-check" style="display:none; margin-top:8px; color:#fca5a5;">
                                <input type="checkbox" id="cadpRidgeSkip"> <span>植えない（この畝は試算・表示から除外）</span>
                            </label>
                        </div>

                        <div id="cadpMeasureBox" class="cadp-measure-box"></div>

                        <div class="cadp-section">
                            <div class="cadp-section-title">畝の寸法 <span id="cadpDimCommonNote" class="cadp-common-note" style="display:none;">（全畝共通）</span></div>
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
                                    <label class="cadp-field"><span>マルチ幅 (cm) <span class="cadp-common-note cadp-sel-note" style="display:none;">(共通)</span></span><input type="number" id="cadpMulchWidth" min="50" max="300" step="5"></label>
                                    <label class="cadp-field"><span>1巻長さ (m) <span class="cadp-common-note cadp-sel-note" style="display:none;">(共通)</span></span><input type="number" id="cadpMulchRollLen" min="20" max="500" step="10"></label>
                                </div>
                            </div>
                            <div class="cadp-row-2">
                                <label class="cadp-field">
                                    <span>育苗トレイ穴数</span>
                                    <div class="cadp-chip-row" id="cadpTrayBtns" style="margin-bottom:4px;"></div>
                                    <input type="number" id="cadpTrayHoles" min="1" max="512" step="1">
                                </label>
                                <label class="cadp-field"><span>予備苗率 (%) <span class="cadp-common-note cadp-sel-note" style="display:none;">(共通)</span></span><input type="number" id="cadpSparePct" min="0" max="50" step="1"></label>
                            </div>
                            <label class="cadp-check" style="margin-top:8px;">
                                <input type="checkbox" id="cadpExcludeNonPlanting"> <span>「空け」「端」グループの畝は試算・配置から除外する <span class="cadp-common-note cadp-sel-note" style="display:none;">(共通)</span></span>
                            </label>
                        </div>

                        <div class="cadp-section">
                            <div class="cadp-section-title">マップ・3D表示と定植メモ <span class="cadp-common-note cadp-sel-note" style="display:none;">（全畝共通）</span></div>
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
            </div>
            <div class="cadp-footer">
                <div id="cadpFooterNote" style="width:100%; font-size:11px; color:#cbd5e1; display:none;"></div>
                <button type="button" id="cadpResetSelectedBtn" class="cadp-btn cadp-btn-amber cadp-btn-lg" style="display:none;">↩ 選んだ畝を共通設定に戻す</button>
                <button type="button" id="cadpApplyBtn" class="cadp-btn cadp-btn-green cadp-btn-lg">✅ 共通設定をCADに適用（図面保存時にDBへ保存）</button>
                <button type="button" id="cadpApply3DBtn" class="cadp-btn cadp-btn-blue cadp-btn-lg">🧊 適用して3Dプレビューを見る</button>
            </div>
        `;
        document.body.appendChild(modal);

        // スコープ切替
        modal.querySelectorAll('[data-cadp-scope]').forEach((btn) => {
            btn.onclick = () => {
                const nextScope = btn.dataset.cadpScope === 'selected' ? 'selected' : 'all';
                if (nextScope === _plantingScope) return;
                _plantingScope = nextScope;
                if (_plantingScope === 'selected') {
                    refreshSelectedDraftFromFirstPoly();
                }
                syncFormFromDraft();
                renderModalPreviewAndStats();
            };
        });

        // 畝リスト選択操作
        modal.querySelector('#cadpSelectAllBtn').onclick = () => {
            const all = [...(window.cadUnePolygons || []), ...(window.cadCustomShapes || [])].filter(Boolean);
            _plantingSelectedPolys = new Set(all);
            if (_plantingScope === 'selected') refreshSelectedDraftFromFirstPoly();
            syncFormFromDraft();
            renderModalPreviewAndStats();
        };
        modal.querySelector('#cadpSelectNoneBtn').onclick = () => {
            _plantingSelectedPolys.clear();
            if (_plantingScope === 'selected') _plantingSelectedDraft = null;
            syncFormFromDraft();
            renderModalPreviewAndStats();
        };
        modal.querySelector('#cadpSelectCadBtn').onclick = () => {
            const ids = Array.isArray(window.cadSelectedRidgeIds) ? window.cadSelectedRidgeIds : [];
            const idSet = new Set(ids.map((x) => String(x)));
            const all = [...(window.cadUnePolygons || []), ...(window.cadCustomShapes || [])].filter(Boolean);
            _plantingSelectedPolys = new Set(all.filter((p) => p.uneIndex && idSet.has(String(p.uneIndex))));
            if (_plantingSelectedPolys.size > 0) _plantingScope = 'selected';
            refreshSelectedDraftFromFirstPoly();
            syncFormFromDraft();
            renderModalPreviewAndStats();
        };

        // 条数ボタン
        const rowsWrap = modal.querySelector('#cadpRowsBtns');
        [1, 2, 3, 4, 5, 6].forEach(n => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'cadp-chip';
            b.dataset.cadpRows = String(n);
            b.textContent = `${n}条`;
            b.onclick = () => {
                const d = getActiveEditDraft();
                if (!d) return;
                d.rows = n;
                if (n >= 2 && d.rowSpacingCm * (n - 1) > d.bedTopWidthCm) {
                    d.rowSpacingCm = Math.max(12, Math.floor((d.bedTopWidthCm * 0.75) / (n - 1)));
                }
                syncFormFromDraft();
                renderModalPreviewAndStats();
            };
            rowsWrap.appendChild(b);
        });

        // 植え方ボタン
        modal.querySelectorAll('[data-cadp-pattern]').forEach(btn => {
            btn.onclick = () => {
                const d = getActiveEditDraft();
                if (!d) return;
                d.pattern = btn.dataset.cadpPattern;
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
                const d = getActiveEditDraft();
                if (!d) return;
                d.mulchColor = key;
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
                const d = getActiveEditDraft();
                if (!d) return;
                d.trayHoles = h;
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
                if (_plantingScope === 'selected') {
                    if (!_plantingSelectedDraft) return;
                    const patch = {};
                    window.CAD_PLANTING_RIDGE_KEYS.forEach((k) => {
                        if (Object.prototype.hasOwnProperty.call(pr.cfg, k)) patch[k] = pr.cfg[k];
                    });
                    _plantingSelectedDraft = Object.assign({}, _plantingSelectedDraft, patch);
                } else {
                    _plantingModalDraft = window.cadNormalizePlantingConfig(Object.assign({}, _plantingModalDraft, pr.cfg));
                }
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
                const d = getActiveEditDraft();
                if (!d) return;
                if (isBool) {
                    d[key] = !!el.checked;
                } else if (isFloat) {
                    const num = parseFloat(el.value);
                    if (Number.isFinite(num)) d[key] = num;
                } else {
                    d[key] = el.value;
                }
                if (id === 'cadpMulchEnabled') {
                    modal.querySelector('#cadpMulchFields').style.display = el.checked ? 'block' : 'none';
                }
                renderModalPreviewAndStats();
            });
        };

        bindInput('cadpCrop', 'crop', false, false);
        bindInput('cadpVariety', 'variety', false, false);
        bindInput('cadpRidgeSkip', 'skip', true, false);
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
            const synced = window.cadSyncPlantingFromPlan(window.cadLinkedCultivationPlan, { force: false, silent: true });
            const plan = window.cadLinkedCultivationPlan;
            if (_plantingScope === 'selected') {
                if (!_plantingSelectedDraft) return;
                if (plan.crop) _plantingSelectedDraft.crop = String(plan.crop).trim();
                if (plan.variety) _plantingSelectedDraft.variety = String(plan.variety).trim();
                if (Number(plan.pSpace) > 0) _plantingSelectedDraft.plantSpacingCm = Number(plan.pSpace);
                if (parseInt(plan.rows, 10) > 0) {
                    _plantingSelectedDraft.rows = parseInt(plan.rows, 10);
                    _plantingSelectedDraft.rowSpacingCm = clampRowSpacingToBed(_plantingSelectedDraft.rows, _plantingSelectedDraft.rowSpacingCm, _plantingSelectedDraft.bedTopWidthCm);
                }
                if (parseInt(plan.holes, 10) > 0) _plantingSelectedDraft.trayHoles = parseInt(plan.holes, 10);
            } else {
                const geo = window.cadMeasureRidgeGeometry();
                const next = Object.assign({}, _plantingModalDraft);
                if (geo.pitchCm && geo.pitchCm > 0) next.ridgePitchCm = geo.pitchCm;
                if (geo.widthCm && geo.widthCm > 0) next.bedTopWidthCm = Math.min(Math.max(20, next.ridgePitchCm - 10), Math.max(20, geo.widthCm));
                if (plan.crop) next.crop = String(plan.crop).trim();
                if (plan.variety) next.variety = String(plan.variety).trim();
                if (Number(plan.pSpace) > 0) next.plantSpacingCm = Number(plan.pSpace);
                if (parseInt(plan.rows, 10) > 0) {
                    next.rows = parseInt(plan.rows, 10);
                    const estRow = Math.max(15, Math.round((next.bedTopWidthCm * 0.55) / Math.max(1, next.rows - 1) / 5) * 5);
                    next.rowSpacingCm = clampRowSpacingToBed(next.rows, estRow, next.bedTopWidthCm);
                }
                if (parseInt(plan.holes, 10) > 0) next.trayHoles = parseInt(plan.holes, 10);
                _plantingModalDraft = window.cadNormalizePlantingConfig(next || synced);
            }
            syncFormFromDraft();
            renderModalPreviewAndStats();
        };

        modal.querySelector('#cadpDownloadPngBtn').onclick = () => window.cadDownloadPlantingPng();
        modal.querySelector('#cadpCloseBtn').onclick = () => window.closeCadPlantingModal();

        const applyCommonDraftToCad = () => {
            const normalized = window.cadNormalizePlantingConfig(_plantingModalDraft);
            window.cadSetPlantingConfig(normalized, { recordHistory: true });
            return normalized;
        };

        const applySelectedDraftToCad = () => {
            if (!_plantingSelectedPolys.size || !_plantingSelectedDraft) return false;
            const globalNorm = window.cadNormalizePlantingConfig(_plantingModalDraft);
            if (!window.cadPlantingConfig) {
                window.cadSetPlantingConfig(globalNorm, { silent: true, recordHistory: false });
            }
            const patch = {};
            window.CAD_PLANTING_RIDGE_KEYS.forEach((k) => {
                patch[k] = _plantingSelectedDraft[k];
            });
            _plantingSelectedPolys.forEach((poly) => {
                window.cadSetRidgePlantingOverride(poly, patch, { globalCfg: globalNorm });
            });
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
            if (typeof window.saveCadStateToHistory === 'function') {
                try { window.saveCadStateToHistory(); } catch (e) {}
            }
            return true;
        };

        modal.querySelector('#cadpApplyBtn').onclick = () => {
            if (_plantingScope === 'selected') {
                if (!applySelectedDraftToCad()) return;
                refreshSelectedDraftFromFirstPoly();
                syncFormFromDraft();
                renderModalPreviewAndStats();
            } else {
                applyCommonDraftToCad();
                window.closeCadPlantingModal();
            }
        };

        modal.querySelector('#cadpResetSelectedBtn').onclick = () => {
            if (!_plantingSelectedPolys.size) return;
            _plantingSelectedPolys.forEach((poly) => {
                window.cadSetRidgePlantingOverride(poly, null);
            });
            refreshSelectedDraftFromFirstPoly();
            if (typeof window.updateCadSvgOverlay === 'function') {
                try { window.updateCadSvgOverlay({ light: false }); } catch (e) {}
            }
            if (typeof window.cadRenderPlantingSaveTabBadge === 'function') {
                try { window.cadRenderPlantingSaveTabBadge(); } catch (e) {}
            }
            if (typeof window.saveCadStateToHistory === 'function') {
                try { window.saveCadStateToHistory(); } catch (e) {}
            }
            syncFormFromDraft();
            renderModalPreviewAndStats();
        };

        const open3DHandler = () => {
            if (_plantingScope === 'selected' && _plantingSelectedPolys.size > 0 && _plantingSelectedDraft) {
                applySelectedDraftToCad();
            } else {
                applyCommonDraftToCad();
            }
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
        _plantingModalDraft = window.cadNormalizePlantingConfig(_plantingModalDraft);

        const isSelectedMode = _plantingScope === 'selected';
        modal.querySelectorAll('[data-cadp-scope]').forEach((b) => {
            b.classList.toggle('is-active', b.dataset.cadpScope === _plantingScope);
        });

        const selectedCount = _plantingSelectedPolys.size;
        const noticeEl = modal.querySelector('#cadpScopeSelectedNotice');
        const formWrap = modal.querySelector('#cadpFormBodyWrap');
        const skipWrap = modal.querySelector('#cadpRidgeSkipWrap');
        const resetBtn = modal.querySelector('#cadpResetSelectedBtn');
        const applyBtn = modal.querySelector('#cadpApplyBtn');
        const dimCommonNote = modal.querySelector('#cadpDimCommonNote');
        const selNotes = modal.querySelectorAll('.cadp-sel-note');

        if (isSelectedMode) {
            if (selectedCount === 0) {
                noticeEl.style.display = 'block';
                noticeEl.innerHTML = '🎯 下の畝リストで、個別に設定したい畝にチェックを入れてください（または「CADで選択中の畝を選ぶ」）。';
                formWrap.classList.add('cadp-disabled');
            } else {
                noticeEl.style.display = 'block';
                noticeEl.innerHTML = `🎯 <strong>${selectedCount}本</strong>の畝を個別に設定中（作物・条数・株間・マルチ・除外などを変更できます）`;
                formWrap.classList.remove('cadp-disabled');
            }
            skipWrap.style.display = 'flex';
            resetBtn.style.display = selectedCount > 0 ? 'inline-block' : 'none';
            applyBtn.textContent = `✅ 選んだ ${selectedCount}本に個別設定を適用`;
            applyBtn.disabled = selectedCount === 0;
            applyBtn.style.opacity = selectedCount === 0 ? '0.5' : '1';
            if (dimCommonNote) dimCommonNote.style.display = 'inline';
            selNotes.forEach((el) => { el.style.display = 'inline'; });
        } else {
            noticeEl.style.display = 'none';
            formWrap.classList.remove('cadp-disabled');
            skipWrap.style.display = 'none';
            resetBtn.style.display = 'none';
            applyBtn.textContent = '✅ 共通設定をCADに適用（図面保存時にDBへ保存）';
            applyBtn.disabled = false;
            applyBtn.style.opacity = '1';
            if (dimCommonNote) dimCommonNote.style.display = 'none';
            selNotes.forEach((el) => { el.style.display = 'none'; });
        }

        const rawDraft = isSelectedMode
            ? (_plantingSelectedDraft || _plantingModalDraft)
            : _plantingModalDraft;
        const d = window.cadNormalizePlantingConfig(rawDraft);
        if (isSelectedMode && _plantingSelectedDraft) {
            d.skip = !!_plantingSelectedDraft.skip;
            _plantingSelectedDraft = d;
        } else if (!isSelectedMode) {
            _plantingModalDraft = d;
        }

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
        const skipEl = modal.querySelector('#cadpRidgeSkip');
        if (skipEl) skipEl.checked = !!d.skip;

        // 個別設定モードでは共通専用フィールドをdisabled化
        ['cadpRidgePitch', 'cadpBedTop', 'cadpRidgeHeight', 'cadpMulchWidth', 'cadpMulchRollLen', 'cadpSparePct', 'cadpExcludeNonPlanting', 'cadpShowIn2D', 'cadpShowIn3D', 'cadpMemo'].forEach((id) => {
            const el = modal.querySelector('#' + id);
            if (el) el.disabled = isSelectedMode;
        });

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
        const globalCfg = window.cadNormalizePlantingConfig(_plantingModalDraft);
        const stats = window.cadComputeAllRidgesPlantingStats(globalCfg);
        _plantingModalLastStats = stats;

        const geo = window.cadMeasureRidgeGeometry();

        // 実測パネル描画
        const measureBox = modal.querySelector('#cadpMeasureBox');
        if (measureBox) {
            if (geo.ridgeCount > 0 && (geo.pitchCm || geo.widthCm)) {
                const pitchTxt = geo.pitchCm ? `${geo.pitchCm}cm` : '—';
                const widthTxt = geo.widthCm ? `${geo.widthCm}cm` : '—';
                const aisleTxt = (geo.pitchCm && geo.widthCm) ? ` / 通路 <strong>${Math.max(0, Math.round((geo.pitchCm - geo.widthCm) * 10) / 10)}cm</strong>` : '';
                const settingTxt = geo.cadWidthSettingCm ? `（畝間設定 ${geo.cadWidthSettingCm}cm）` : '';
                measureBox.innerHTML = `
                    <div>📐 <strong>CAD図面の実測</strong>：畝 ${geo.ridgeCount}本（枕除く ${geo.measuredRidgeCount}本） / 畝間 <strong>${pitchTxt}</strong> / 天面幅 <strong>${widthTxt}</strong>${aisleTxt} / 平均長 ${geo.avgLengthM}m ${escapeHtml(settingTxt)}</div>
                    <button type="button" id="cadpApplyMeasureBtn" class="cadp-chip" style="align-self:flex-start; background:#1d4ed8; border-color:#60a5fa; color:#fff;">📐 実測値を畝間・畝天面幅に反映</button>
                `;
                const mBtn = measureBox.querySelector('#cadpApplyMeasureBtn');
                if (mBtn) {
                    mBtn.onclick = () => {
                        if (geo.pitchCm && geo.pitchCm > 0) _plantingModalDraft.ridgePitchCm = geo.pitchCm;
                        if (geo.widthCm && geo.widthCm > 0) {
                            _plantingModalDraft.bedTopWidthCm = Math.min(Math.max(20, _plantingModalDraft.ridgePitchCm - 10), Math.max(20, geo.widthCm));
                        }
                        if (_plantingModalDraft.rows >= 2) {
                            _plantingModalDraft.rowSpacingCm = clampRowSpacingToBed(_plantingModalDraft.rows, _plantingModalDraft.rowSpacingCm, _plantingModalDraft.bedTopWidthCm);
                        }
                        if (_plantingScope === 'selected' && _plantingSelectedDraft) {
                            _plantingSelectedDraft.ridgePitchCm = _plantingModalDraft.ridgePitchCm;
                            _plantingSelectedDraft.bedTopWidthCm = _plantingModalDraft.bedTopWidthCm;
                        }
                        syncFormFromDraft();
                        renderModalPreviewAndStats();
                    };
                }
            } else {
                measureBox.innerHTML = '<div>📐 畝を生成すると実測値が出ます</div>';
            }
        }

        // プレビュー図（選択モードで選択ありなら先頭畝の有効設定で描画）
        const firstSel = getFirstSelectedPoly(stats);
        const useSelectedPreview = _plantingScope === 'selected' && _plantingSelectedDraft && firstSel;
        const previewCfg = useSelectedPreview
            ? window.cadNormalizePlantingConfig(_plantingSelectedDraft)
            : globalCfg;
        const titleSuffix = useSelectedPreview ? `畝 ${firstSel.label} の設定` : '';
        const selCount = _plantingSelectedPolys.size;
        const highlight = selCount > 0
            ? {
                enabled: true,
                label: firstSel
                    ? (selCount === 1 ? `選択: ${firstSel.label}` : `選択: ${firstSel.label} 他${selCount - 1}`)
                    : `選択 ${selCount}本`
            }
            : { enabled: false };

        const canvas = modal.querySelector('#cadpDiagramCanvas');
        window.cadDrawPlantingDiagram(canvas, previewCfg, stats, {
            forExport: false,
            titleSuffix: titleSuffix,
            highlight: highlight
        });

        // 実畝CAD配置図（選択ハイライト）
        let mapCard = modal.querySelector('#cadpRidgeMapCard');
        if (!mapCard) {
            const diagramCard = modal.querySelector('.cadp-canvas-card');
            if (diagramCard && diagramCard.parentNode) {
                mapCard = document.createElement('div');
                mapCard.className = 'cadp-ridge-map-card';
                mapCard.id = 'cadpRidgeMapCard';
                mapCard.innerHTML = `
                    <div class="cadp-ridge-map-head">
                        <span class="cadp-ridge-map-title">🗺 畝配置図（選択中をハイライト）</span>
                        <span class="cadp-ridge-map-hint" id="cadpRidgeMapHint">タップで選択切替</span>
                    </div>
                    <canvas id="cadpRidgeMapCanvas"></canvas>`;
                diagramCard.insertAdjacentElement('afterend', mapCard);
            }
        }
        const mapCanvas = modal.querySelector('#cadpRidgeMapCanvas');
        const mapHint = modal.querySelector('#cadpRidgeMapHint');
        if (mapCard && mapCanvas) {
            const hasRidges = Array.isArray(stats.perRidge) && stats.perRidge.length > 0;
            mapCard.style.display = hasRidges ? 'block' : 'none';
            if (hasRidges) {
                bindRidgeOverviewCanvasOnce_(mapCanvas);
                window.cadDrawPlantingRidgeOverview(mapCanvas, stats);
                if (mapHint) {
                    mapHint.textContent = selCount > 0
                        ? `選択中 ${selCount} 本（タップで切替）`
                        : 'タップで選択切替';
                }
            }
        }

        // 警告表示
        const warnEl = modal.querySelector('#cadpWarnBanner');
        const warnings = [];
        const totalRidgeRaw = (window.cadUnePolygons || []).length + (window.cadCustomShapes || []).length;
        if (totalRidgeRaw === 0) {
            warnings.push('CADに畝がまだ生成されていません。先に「① 生成」で畝を作ると正確な株数・資材が自動計算されます（寸法図プレビューは確認できます）。');
        }
        if (geo.pitchCm && Math.abs(globalCfg.ridgePitchCm - geo.pitchCm) >= 5) {
            warnings.push(`設定の畝間 ${globalCfg.ridgePitchCm}cm と図面の実測 ${geo.pitchCm}cm が違います（📐ボタンで反映できます）。`);
        }
        const plan = window.cadLinkedCultivationPlan;
        if (plan && Number(plan.rSpace) > 0 && geo.pitchCm && Math.abs(Number(plan.rSpace) - geo.pitchCm) >= 5) {
            warnings.push(`栽培計画の畝間 ${plan.rSpace}cm と図面の実測 ${geo.pitchCm}cm が違います。`);
        }
        if (previewCfg.rows >= 2 && (previewCfg.rows - 1) * previewCfg.rowSpacingCm > previewCfg.bedTopWidthCm) {
            warnings.push(`条幅（${(previewCfg.rows - 1) * previewCfg.rowSpacingCm}cm）が畝天面幅（${previewCfg.bedTopWidthCm}cm）を超えています。`);
        }
        if (stats.rowOverflowRidges > 0) {
            warnings.push(`${stats.rowOverflowRidges}本の畝で条が畝幅からはみ出し、一部の株が数えられていません（条間か条数を見直してください）。`);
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
            <div class="cadp-kpi cadp-kpi-accent"><div class="cadp-kpi-label">合計植付株数</div><div class="cadp-kpi-val">${stats.totalPlants.toLocaleString()} 株</div><div class="cadp-kpi-sub">共通設定の10a密度 ${stats.plantsPer10a.toLocaleString()}株</div></div>
            <div class="cadp-kpi"><div class="cadp-kpi-label">予備込 必要苗 (+${globalCfg.spareRatePct}%)</div><div class="cadp-kpi-val">${stats.totalPlantsWithSpare.toLocaleString()} 株</div></div>
            <div class="cadp-kpi"><div class="cadp-kpi-label">育苗トレイ合計</div><div class="cadp-kpi-val">${stats.traysNeeded.toLocaleString()} 枚</div><div class="cadp-kpi-sub">${stats.byCrop.length >= 2 ? '作物別合算' : `${globalCfg.trayHoles}穴`}</div></div>
            <div class="cadp-kpi"><div class="cadp-kpi-label">マルチ必要量</div><div class="cadp-kpi-val">${stats.mulchLengthM > 0 ? `${stats.mulchLengthM} m` : 'なし'}</div>${stats.mulchLengthM > 0 ? `<div class="cadp-kpi-sub">${globalCfg.mulchRollLengthM}m巻 × ${stats.mulchRollsNeeded}巻</div>` : ''}</div>
        `;

        // 作物別内訳（2件以上のとき表示）
        const cropBox = modal.querySelector('#cadpCropBreakdown');
        if (cropBox) {
            if (stats.byCrop.length >= 2) {
                cropBox.style.display = 'block';
                const cRows = stats.byCrop.map((c) => `
                    <tr>
                        <td>${escapeHtml([c.crop, c.variety].filter(Boolean).join(' / '))}</td>
                        <td>${c.ridges}本</td>
                        <td>${c.plants.toLocaleString()}株</td>
                        <td>${c.plantsWithSpare.toLocaleString()}株</td>
                        <td>${c.trays}枚 (${c.trayHoles}穴)</td>
                    </tr>`).join('');
                cropBox.innerHTML = `
                    <div class="cadp-crop-breakdown-title">🌾 作物別の試算内訳</div>
                    <table class="cadp-table">
                        <thead><tr><th>作物/品種</th><th>畝数</th><th>株数</th><th>予備込</th><th>トレイ</th></tr></thead>
                        <tbody>${cRows}</tbody>
                    </table>`;
            } else {
                cropBox.style.display = 'none';
                cropBox.innerHTML = '';
            }
        }

        // フッター注記（全畝モード時）
        const footerNote = modal.querySelector('#cadpFooterNote');
        if (footerNote) {
            if (_plantingScope === 'all' && stats.overriddenRidgeCount > 0) {
                footerNote.style.display = 'block';
                footerNote.textContent = `※ 個別設定の畝 ${stats.overriddenRidgeCount}本は、共通設定を適用しても個別の値が優先されます。`;
            } else {
                footerNote.style.display = 'none';
            }
        }

        // 畝リスト（チェックボックス付き）
        const tableWrap = modal.querySelector('#cadpPerRidgeTableWrap');
        if (!stats.perRidge.length) {
            tableWrap.innerHTML = '<div style="padding:8px; color:#94a3b8; font-size:12px;">畝データがありません</div>';
        } else {
            const rowsHtml = stats.perRidge.map((r, idx) => {
                const checked = r.poly && _plantingSelectedPolys.has(r.poly) ? 'checked' : '';
                const selCls = checked ? 'is-selected' : '';
                const exCls = r.excluded ? 'is-excluded' : '';
                const badge = r.overridden ? '<span class="cadp-badge-override">個別</span>' : '';
                const warnIcon = r.rowOverflow ? ' <span title="条が畝幅からはみ出しています">⚠️</span>' : '';
                return `
                    <tr class="${selCls} ${exCls}" data-cadp-row-idx="${idx}">
                        <td style="width:28px; text-align:center;"><input type="checkbox" class="cadp-ridge-chk" data-cadp-chk-idx="${idx}" ${checked}></td>
                        <td>${escapeHtml(r.label)}${warnIcon}</td>
                        <td>${r.lengthM}m</td>
                        <td>${r.widthCm}cm</td>
                        <td>${badge}${escapeHtml(r.summary)}</td>
                        <td>${r.excluded ? (r.skip ? '植えない' : '除外') : r.plants.toLocaleString() + '株'}</td>
                    </tr>`;
            }).join('');
            tableWrap.innerHTML = `
                <table class="cadp-table">
                    <thead><tr><th></th><th>畝</th><th>長さ</th><th>幅</th><th>設定</th><th>株数</th></tr></thead>
                    <tbody>${rowsHtml}</tbody>
                </table>`;

            tableWrap.querySelectorAll('.cadp-ridge-chk').forEach((chk) => {
                chk.addEventListener('change', () => {
                    const idx = parseInt(chk.dataset.cadpChkIdx, 10);
                    const rec = stats.perRidge[idx];
                    if (!rec || !rec.poly) return;
                    if (chk.checked) _plantingSelectedPolys.add(rec.poly);
                    else _plantingSelectedPolys.delete(rec.poly);
                    if (_plantingScope === 'selected') {
                        refreshSelectedDraftFromFirstPoly();
                        syncFormFromDraft();
                    }
                    renderModalPreviewAndStats();
                });
            });
            tableWrap.querySelectorAll('tr[data-cadp-row-idx]').forEach((tr) => {
                tr.style.cursor = 'pointer';
                tr.addEventListener('click', (e) => {
                    if (e.target && e.target.closest && e.target.closest('input')) return;
                    const chk = tr.querySelector('.cadp-ridge-chk');
                    if (!chk) return;
                    chk.checked = !chk.checked;
                    chk.dispatchEvent(new Event('change'));
                });
            });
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

        // CADで選択中の畝があれば個別モードで初期選択
        _plantingSelectedPolys.clear();
        const cadSelIds = Array.isArray(window.cadSelectedRidgeIds) ? window.cadSelectedRidgeIds : [];
        if (cadSelIds.length > 0) {
            const idSet = new Set(cadSelIds.map((x) => String(x)));
            const all = [...(window.cadUnePolygons || []), ...(window.cadCustomShapes || [])].filter(Boolean);
            all.forEach((p) => {
                if (p.uneIndex && idSet.has(String(p.uneIndex))) _plantingSelectedPolys.add(p);
            });
        }
        if (_plantingSelectedPolys.size > 0) {
            _plantingScope = 'selected';
            refreshSelectedDraftFromFirstPoly();
        } else {
            _plantingScope = 'all';
            _plantingSelectedDraft = null;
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
