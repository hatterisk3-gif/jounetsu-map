/**
 * 農業CAD 簡易3Dプレビュー（確認用）
 * 既存の畝ポリゴンを押し出して立体表示。編集は2Dのまま。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const DEFAULT_RIDGE_HEIGHT_M = 0.2;
const DEFAULT_HEIGHT_SCALE = 5;

let renderer = null;
let labelRenderer = null;
let scene = null;
let camera = null;
let controls = null;
let animId = 0;
let ridgeGroup = null;
let groundMesh = null;
let resizeObserver = null;

function latLngToLocal(lat, lng, originLat, originLng) {
    const mPerDegLat = 111320;
    const mPerDegLng = 111320 * Math.cos((originLat * Math.PI) / 180);
    const east = (lng - originLng) * mPerDegLng;
    const north = (lat - originLat) * mPerDegLat;
    // 2DのCAD画面と同じ向き。画面右が +X、画面上が +Z
    const theta = ((window.cadCurrentRotation || 0) * Math.PI) / 180;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const south = -north;
    const screenX = east * cosT - south * sinT;
    const screenYdown = east * sinT + south * cosT;
    // 押し出し後の rotateX で Z が反転するので、画面下をいったん +Z にしておく
    return { x: screenX, z: screenYdown };
}

function ringFromCoords(coords, originLat, originLng) {
    const pts = [];
    coords.forEach((c) => {
        const lat = typeof c.lat === 'function' ? c.lat() : Number(c.lat);
        const lng = typeof c.lng === 'function' ? c.lng() : Number(c.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        pts.push(latLngToLocal(lat, lng, originLat, originLng));
    });
    if (pts.length >= 2) {
        const a = pts[0];
        const b = pts[pts.length - 1];
        if (Math.hypot(a.x - b.x, a.z - b.z) < 1e-6) pts.pop();
    }
    return pts;
}

function centroidLatLng(coordLists) {
    let sumLat = 0;
    let sumLng = 0;
    let n = 0;
    coordLists.forEach((coords) => {
        (coords || []).forEach((c) => {
            const lat = typeof c.lat === 'function' ? c.lat() : Number(c.lat);
            const lng = typeof c.lng === 'function' ? c.lng() : Number(c.lng);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
            sumLat += lat;
            sumLng += lng;
            n++;
        });
    });
    if (!n) return { lat: 0, lng: 0 };
    return { lat: sumLat / n, lng: sumLng / n };
}

function collectFieldCoords() {
    const poly = window.cadTargetPolygon;
    if (!poly || !poly.getPath) return [];
    return poly.getPath().getArray().map((pt) => ({ lat: pt.lat(), lng: pt.lng() }));
}

function collectRidgeData() {
    const list = [];
    const une = window.cadUnePolygons || [];
    const custom = window.cadCustomShapes || [];
    const all = [...une, ...custom];
    all.forEach((p, i) => {
        if (!p || !p.getPath) return;
        const path = p.getPath().getArray();
        if (!path || path.length < 3) return;
        const coords = path.map((pt) => ({ lat: pt.lat(), lng: pt.lng() }));
        const baseIdx = p._displayLabel || p.customLabel || String(i + 1);
        const title = typeof window.getCadUneLabelTitle === 'function'
            ? window.getCadUneLabelTitle(p, baseIdx)
            : (p.uneGroup && p.uneGroup !== 'default'
                ? String(baseIdx) + ' (' + p.uneGroup + ')'
                : String(baseIdx));
        const lengthM = typeof window.estimateCadUneLengthMeters === 'function'
            ? window.estimateCadUneLengthMeters(p)
            : 0;
        const lengthStr = typeof window.formatCadUneLengthMeters === 'function'
            ? window.formatCadUneLengthMeters(lengthM)
            : (lengthM > 0 ? Math.round(lengthM) + 'm' : '');
        const color = typeof window.cadGetGroupColor === 'function'
            ? window.cadGetGroupColor(p.uneGroup)
            : '#8BC34A';
        list.push({
            coords,
            title,
            lengthStr,
            color,
            uneGroup: p.uneGroup || '',
            override: p.plantingOverride ? JSON.parse(JSON.stringify(p.plantingOverride)) : null
        });
    });
    return list;
}

function makeShapeGeometry(pts2d, height) {
    if (!pts2d || pts2d.length < 3) return null;
    // 巻き方向を揃える（外積で面積符号）
    let area = 0;
    for (let i = 0; i < pts2d.length; i++) {
        const a = pts2d[i];
        const b = pts2d[(i + 1) % pts2d.length];
        area += a.x * b.z - b.x * a.z;
    }
    const ordered = area > 0 ? pts2d.slice().reverse() : pts2d;

    const shape = new THREE.Shape();
    shape.moveTo(ordered[0].x, ordered[0].z);
    for (let i = 1; i < ordered.length; i++) {
        shape.lineTo(ordered[i].x, ordered[i].z);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.02, height),
        bevelEnabled: true,
        bevelThickness: Math.min(0.04, height * 0.15),
        bevelSize: Math.min(0.03, height * 0.12),
        bevelSegments: 1
    });
    // ShapeはXY、押し出しは+Z → 地面をXZにしてYを高さに
    geo.rotateX(-Math.PI / 2);
    return geo;
}

function hexToThreeColor(hex) {
    try {
        return new THREE.Color(hex || '#8BC34A');
    } catch (e) {
        return new THREE.Color('#8BC34A');
    }
}

function getHost() {
    return document.getElementById('cad3dCanvasHost');
}

function disposeObject3D(obj) {
    if (!obj) return;
    obj.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
            if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
            else child.material.dispose();
        }
        if (child.isCSS2DObject && child.element && child.element.parentNode) {
            child.element.parentNode.removeChild(child.element);
        }
    });
}

function clearSceneContent() {
    if (ridgeGroup) {
        scene.remove(ridgeGroup);
        disposeObject3D(ridgeGroup);
        ridgeGroup = null;
    }
    if (groundMesh) {
        scene.remove(groundMesh);
        disposeObject3D(groundMesh);
        groundMesh = null;
    }
}

function buildSceneContent() {
    clearSceneContent();

    const fieldCoords = collectFieldCoords();
    const ridges = collectRidgeData();
    if (!fieldCoords.length && !ridges.length) return { ok: false, reason: 'empty' };

    const origin = centroidLatLng([fieldCoords, ...ridges.map((r) => r.coords)]);
    const heightM = parseFloat(document.getElementById('cad3dRidgeHeight')?.value) || DEFAULT_RIDGE_HEIGHT_M;
    const heightScale = parseFloat(document.getElementById('cad3dHeightScale')?.value) || DEFAULT_HEIGHT_SCALE;
    const visualH = heightM * heightScale;

    const plantingCfg = typeof window.cadGetPlantingConfig === 'function'
        ? window.cadGetPlantingConfig({ createIfMissing: false })
        : null;
    const showPlantingToggle = document.getElementById('cad3dShowPlanting');
    const showPlanting = !!(
        plantingCfg &&
        plantingCfg.enabled &&
        typeof window.cadComputeRidgePlantPointsLocal === 'function' &&
        (showPlantingToggle ? showPlantingToggle.checked : plantingCfg.showIn3D)
    );
    const mulchMap = window.CAD_PLANTING_MULCH_COLORS || {
        black: { threeHex: 0x263238, threeRoughness: 0.58 },
        silver: { threeHex: 0xb0bec5, threeRoughness: 0.35 },
        white: { threeHex: 0xeceff1, threeRoughness: 0.55 },
        green: { threeHex: 0x2e7d32, threeRoughness: 0.62 },
        clear: { threeHex: 0x9e9d24, threeRoughness: 0.4 }
    };
    const allPlantCoords3D = [];
    let totalCalculatedPlants = 0;
    let overridden3DCount = 0;
    let maxLeafR = 0;

    ridgeGroup = new THREE.Group();

    // 圃場（地面）
    const fieldPts = ringFromCoords(fieldCoords, origin.lat, origin.lng);
    if (fieldPts.length >= 3) {
        const shape = new THREE.Shape();
        shape.moveTo(fieldPts[0].x, fieldPts[0].z);
        for (let i = 1; i < fieldPts.length; i++) shape.lineTo(fieldPts[i].x, fieldPts[i].z);
        shape.closePath();
        const gGeo = new THREE.ShapeGeometry(shape);
        gGeo.rotateX(-Math.PI / 2);
        groundMesh = new THREE.Mesh(
            gGeo,
            new THREE.MeshStandardMaterial({
                color: 0x6d4c41,
                roughness: 0.95,
                metalness: 0.05,
                side: THREE.DoubleSide
            })
        );
        groundMesh.position.y = -0.01;
        groundMesh.receiveShadow = true;
        scene.add(groundMesh);

        const edge = new THREE.LineSegments(
            new THREE.EdgesGeometry(gGeo),
            new THREE.LineBasicMaterial({ color: 0xa1887f })
        );
        edge.position.y = 0.001;
        ridgeGroup.add(edge);
    }

    // 畝
    ridges.forEach((r, ridgeIndex) => {
        const pts = ringFromCoords(r.coords, origin.lat, origin.lng);
        const geo = makeShapeGeometry(pts, visualH);
        if (!geo) return;

        const hasOverride = !!(r.override && Object.keys(r.override).length > 0);
        if (hasOverride) overridden3DCount++;

        const effCfg = (showPlanting && typeof window.cadGetEffectivePlantingConfigForPoly === 'function')
            ? window.cadGetEffectivePlantingConfigForPoly({ uneGroup: r.uneGroup, plantingOverride: r.override }, plantingCfg)
            : plantingCfg;

        const isExcludedGroup = !!(
            effCfg && (
                effCfg._skip ||
                (effCfg.excludeNonPlantingGroups && (r.uneGroup === '空け' || r.uneGroup === '端'))
            )
        );
        const useMulch = !!(showPlanting && effCfg && effCfg.mulchEnabled && !isExcludedGroup);
        const mulchStyle = useMulch ? (mulchMap[effCfg.mulchColor] || mulchMap.black) : null;
        const mat = new THREE.MeshStandardMaterial({
            color: mulchStyle ? new THREE.Color(mulchStyle.threeHex) : hexToThreeColor(r.color),
            roughness: mulchStyle ? mulchStyle.threeRoughness : 0.75,
            metalness: useMulch && effCfg.mulchColor === 'silver' ? 0.25 : 0.05
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        ridgeGroup.add(mesh);

        if (showPlanting && effCfg && !isExcludedGroup) {
            const pts2d = pts.map((p) => ({ x: p.x, y: p.z }));
            const res = window.cadComputeRidgePlantPointsLocal(pts2d, effCfg);
            totalCalculatedPlants += res.totalCount;
            const effLeafR = Math.max(0.04, Math.min(0.28, (effCfg.canopyDiameterCm / 200) * 0.45));
            if (effLeafR > maxLeafR) maxLeafR = effLeafR;
            res.points.forEach((pt) => {
                // ExtrudeGeometry + rotateX(-PI/2) により、ShapeのY(=p.z)は3D空間の -Z になる
                allPlantCoords3D.push({
                    x: pt.x,
                    z: -pt.y,
                    leafR: effLeafR,
                    mulch: !!effCfg.mulchEnabled
                });
            });
        }

        // ラベル（番号＋長さ）
        let cx = 0;
        let cz = 0;
        pts.forEach((p) => { cx += p.x; cz += p.z; });
        cx /= pts.length;
        cz /= pts.length;

        // 畝の長手方向ベクトル（最も離れた2頂点間）を計算してラベル位置を分散
        let maxD2 = 0;
        let pFarthestA = pts[0];
        let pFarthestB = pts[0];
        for (let i = 0; i < pts.length; i++) {
            for (let j = i + 1; j < pts.length; j++) {
                const d2 = (pts[i].x - pts[j].x) ** 2 + (pts[i].z - pts[j].z) ** 2;
                if (d2 > maxD2) {
                    maxD2 = d2;
                    pFarthestA = pts[i];
                    pFarthestB = pts[j];
                }
            }
        }

        const dirX = (pFarthestB.x - pFarthestA.x) * 0.5;
        const dirZ = (pFarthestB.z - pFarthestA.z) * 0.5;
        const staggerPattern = [-0.32, 0.32, 0];
        const shift = maxD2 > 1 ? staggerPattern[ridgeIndex % staggerPattern.length] : 0;

        const lx = cx + dirX * shift;
        const lz = cz + dirZ * shift;

        const div = document.createElement('div');
        div.className = 'cad3d-label';
        div.innerHTML = r.lengthStr
            ? `<div class="cad3d-label-num">${r.title}</div><div class="cad3d-label-len">${r.lengthStr}</div>`
            : `<div class="cad3d-label-num">${r.title}</div>`;
        const label = new CSS2DObject(div);
        label.position.set(lx, visualH + 0.35, -lz);
        ridgeGroup.add(label);
    });

    // 栽植：植穴・苗（InstancedMesh で高速配置）
    let sampledPlantPreview = false;
    if (showPlanting && allPlantCoords3D.length > 0) {
        const MAX_3D_PLANTS = 12000;
        let displayPts = allPlantCoords3D;
        if (allPlantCoords3D.length > MAX_3D_PLANTS) {
            sampledPlantPreview = true;
            const step = Math.ceil(allPlantCoords3D.length / MAX_3D_PLANTS);
            displayPts = [];
            for (let i = 0; i < allPlantCoords3D.length; i += step) {
                displayPts.push(allPlantCoords3D[i]);
            }
        }

        const bevelT = Math.min(0.04, visualH * 0.15);
        const topY = Math.max(0.02, visualH) + bevelT;
        const baseLeafR = maxLeafR > 0 ? maxLeafR : Math.max(0.04, Math.min(0.28, (plantingCfg.canopyDiameterCm / 200) * 0.45));
        const baseHoleR = Math.max(0.03, Math.min(0.09, baseLeafR * 0.55));
        const dummy = new THREE.Object3D();

        const mulchPts = displayPts.filter((pt) => pt.mulch);
        if (mulchPts.length > 0) {
            const holeGeo = new THREE.CylinderGeometry(baseHoleR, baseHoleR, 0.012, 8);
            const holeMat = new THREE.MeshStandardMaterial({ color: 0x5d4037, roughness: 0.95, metalness: 0.0 });
            const holeInst = new THREE.InstancedMesh(holeGeo, holeMat, mulchPts.length);
            mulchPts.forEach((pt, idx) => {
                const s = baseLeafR > 0 ? (pt.leafR / baseLeafR) : 1;
                dummy.position.set(pt.x, topY + 0.004, pt.z);
                dummy.rotation.set(0, 0, 0);
                dummy.scale.set(s, 1, s);
                dummy.updateMatrix();
                holeInst.setMatrixAt(idx, dummy.matrix);
            });
            holeInst.instanceMatrix.needsUpdate = true;
            ridgeGroup.add(holeInst);
        }

        const outerGeo = new THREE.DodecahedronGeometry(baseLeafR, 0);
        const outerMat = new THREE.MeshStandardMaterial({ color: 0x43a047, roughness: 0.78, metalness: 0.02 });
        const outerInst = new THREE.InstancedMesh(outerGeo, outerMat, displayPts.length);
        outerInst.castShadow = true;

        const coreGeo = new THREE.DodecahedronGeometry(baseLeafR * 0.52, 0);
        const coreMat = new THREE.MeshStandardMaterial({ color: 0x8bc34a, roughness: 0.72, metalness: 0.02 });
        const coreInst = new THREE.InstancedMesh(coreGeo, coreMat, displayPts.length);

        displayPts.forEach((pt, idx) => {
            const rotY = ((idx * 137.5) % 360) * (Math.PI / 180);
            const s = baseLeafR > 0 ? (pt.leafR / baseLeafR) : 1;
            dummy.position.set(pt.x, topY + pt.leafR * 0.34, pt.z);
            dummy.rotation.set(0, rotY, 0);
            dummy.scale.set(s, 0.42 * s, s);
            dummy.updateMatrix();
            outerInst.setMatrixAt(idx, dummy.matrix);

            dummy.position.set(pt.x, topY + pt.leafR * 0.56, pt.z);
            dummy.rotation.set(0, rotY + 0.6, 0);
            dummy.scale.set(s, 0.62 * s, s);
            dummy.updateMatrix();
            coreInst.setMatrixAt(idx, dummy.matrix);
        });
        outerInst.instanceMatrix.needsUpdate = true;
        coreInst.instanceMatrix.needsUpdate = true;
        ridgeGroup.add(outerInst);
        ridgeGroup.add(coreInst);
    }

    scene.add(ridgeGroup);

    // カメラ framing
    const box = new THREE.Box3().setFromObject(ridgeGroup);
    if (groundMesh) box.expandByObject(groundMesh);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(size.x, size.z, 1);
    const dist = maxDim * 1.35;
    // 2D画面の下側を手前にする。北側から見ると枕が反対側に回り、左右も反転して見える
    camera.position.set(center.x + dist * 0.2, Math.max(visualH * 2, dist * 0.55), center.z - dist * 0.9);
    controls.target.copy(center);
    controls.update();

    const hint = document.getElementById('cad3dHint');
    if (hint) {
        if (!ridges.length) {
            hint.textContent = '畝がありません。2Dで生成してから開いてください';
        } else if (showPlanting && totalCalculatedPlants > 0) {
            const overrideNote = overridden3DCount > 0 ? `（個別設定 ${overridden3DCount}本）` : '';
            const sampleNote = sampledPlantPreview ? ' ※一部間引き表示' : '';
            hint.textContent = `畝 ${ridges.length}本 / 合計 ${totalCalculatedPlants.toLocaleString()}株${overrideNote}${sampleNote}`;
        } else {
            hint.textContent = `畝 ${ridges.length} 本（高さは見やすく×${heightScale}表示）`;
        }
    }
    return { ok: true, ridgeCount: ridges.length };
}

function animate() {
    animId = requestAnimationFrame(animate);
    if (controls) controls.update();
    if (renderer && scene && camera) renderer.render(scene, camera);
    if (labelRenderer && scene && camera) labelRenderer.render(scene, camera);
}

function onResize() {
    const host = getHost();
    if (!host || !camera || !renderer) return;
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (labelRenderer) labelRenderer.setSize(w, h);
}

function teardown() {
    if (animId) cancelAnimationFrame(animId);
    animId = 0;
    if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
    }
    window.removeEventListener('resize', onResize);
    clearSceneContent();
    if (scene) {
        while (scene.children.length) {
            const child = scene.children[0];
            scene.remove(child);
            disposeObject3D(child);
        }
    }
    if (controls) {
        controls.dispose();
        controls = null;
    }
    if (renderer) {
        renderer.dispose();
        if (renderer.domElement && renderer.domElement.parentNode) {
            renderer.domElement.parentNode.removeChild(renderer.domElement);
        }
        renderer = null;
    }
    if (labelRenderer) {
        if (labelRenderer.domElement && labelRenderer.domElement.parentNode) {
            labelRenderer.domElement.parentNode.removeChild(labelRenderer.domElement);
        }
        labelRenderer = null;
    }
    scene = null;
    camera = null;
}

// CAD終了時に3Dも閉じる（cad.js 読込後にフック）
function ensureCloseHook() {
    if (window._cad3dCloseHooked) return;
    window._cad3dCloseHooked = true;
    const orig = window.closeCADMode;
    if (typeof orig === 'function') {
        window.closeCADMode = function () {
            if (typeof window.closeCad3DPreview === 'function') window.closeCad3DPreview();
            return orig.apply(this, arguments);
        };
    }
}

window.openCad3DPreview = function openCad3DPreview() {
    ensureCloseHook();
    const uneCount = (window.cadUnePolygons || []).length + (window.cadCustomShapes || []).length;
    if (!window.cadTargetPolygon && uneCount === 0) {
        alert('表示する圃場・畝がありません。');
        return;
    }
    if (uneCount === 0) {
        if (!confirm('畝がまだありません。圃場だけ表示しますか？')) return;
    }

    const overlay = document.getElementById('cad3dOverlay');
    if (!overlay) {
        alert('3DプレビューUIが見つかりません。');
        return;
    }

    const plantingCfg = typeof window.cadGetPlantingConfig === 'function'
        ? window.cadGetPlantingConfig({ createIfMissing: false })
        : null;
    const toggleEl = document.getElementById('cad3dShowPlanting');
    if (toggleEl) {
        toggleEl.checked = plantingCfg ? !!plantingCfg.showIn3D : false;
        toggleEl.disabled = !plantingCfg;
    }
    if (plantingCfg && plantingCfg.ridgeHeightCm) {
        const hSlider = document.getElementById('cad3dRidgeHeight');
        const hValEl = document.getElementById('cad3dRidgeHeightVal');
        const clampedM = Math.min(0.5, Math.max(0.05, plantingCfg.ridgeHeightCm / 100));
        if (hSlider) hSlider.value = String(Math.round(clampedM * 100) / 100);
        if (hValEl) hValEl.textContent = String(Math.round(clampedM * 100));
    }

    overlay.style.display = 'flex';

    const host = getHost();
    if (!host) return;

    teardown();

    const w = host.clientWidth || window.innerWidth;
    const h = host.clientHeight || window.innerHeight;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xb3e5fc);
    scene.fog = new THREE.Fog(0xb3e5fc, 80, 400);

    camera = new THREE.PerspectiveCamera(50, w / h, 0.1, 2000);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = true;
    host.appendChild(renderer.domElement);

    labelRenderer = new CSS2DRenderer();
    labelRenderer.setSize(w, h);
    labelRenderer.domElement.style.position = 'absolute';
    labelRenderer.domElement.style.inset = '0';
    labelRenderer.domElement.style.pointerEvents = 'none';
    host.appendChild(labelRenderer.domElement);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 2;
    controls.maxDistance = 500;
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

    const hemi = new THREE.HemisphereLight(0xffffff, 0x8d6e63, 0.85);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff3e0, 0.9);
    sun.position.set(40, 60, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);
    scene.add(new THREE.AmbientLight(0xffffff, 0.25));

    // 地面グリッド（遠景の目安）
    const grid = new THREE.GridHelper(200, 40, 0x90a4ae, 0xcfd8dc);
    grid.position.y = -0.02;
    scene.add(grid);

    const result = buildSceneContent();
    if (!result.ok) {
        alert('3D表示用の形状を作れませんでした。');
        window.closeCad3DPreview();
        return;
    }

    window.addEventListener('resize', onResize);
    resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    if (resizeObserver) resizeObserver.observe(host);

    animate();
};

window.closeCad3DPreview = function closeCad3DPreview() {
    const overlay = document.getElementById('cad3dOverlay');
    if (overlay) overlay.style.display = 'none';
    teardown();
};

window.refreshCad3DPreview = function refreshCad3DPreview() {
    if (!scene || !document.getElementById('cad3dOverlay') || document.getElementById('cad3dOverlay').style.display === 'none') {
        return;
    }
    buildSceneContent();
};

window.resetCad3DCamera = function resetCad3DCamera() {
    if (!scene) return;
    buildSceneContent();
};
