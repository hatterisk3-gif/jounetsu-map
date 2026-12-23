/* ==========================================================================
   畝プラン 3D — スマホ用シンプル UI コントローラー
   React の #root 配下ノードを移動・削除せず、#mobile-ui-root 内に専用 UI を描画する
   ========================================================================== */
(function () {
  'use strict';

  var MOBILE_BP = 900;
  var rootEl = document.getElementById('root');
  var mountEl = document.getElementById('mobile-ui-root');
  if (!rootEl || !mountEl) return;

  var isMobile = function () {
    return window.innerWidth <= MOBILE_BP;
  };

  var body = document.body;
  var docStyle = document.documentElement.style;
  var dismissedPlantKey = '';
  var lastObservedPlantKey = '';
  var syncRafId = 0;

  // カメラ視点の循環定義（.viewport-controls-left .hud-btn の index 0, 1, 2 に対応）
  var CAMERA_VIEWS = [
    { index: 0, label: '🎥 斜め' },
    { index: 1, label: '🎥 真上' },
    { index: 2, label: '🎥 側面' }
  ];
  var cameraViewIdx = 0;

  // --------------------------------------------------------------------------
  // 1. モバイル専用 UI 要素を #mobile-ui-root に生成（最小限・直感的構成）
  // --------------------------------------------------------------------------
  mountEl.innerHTML = [
    '<div id="mSheetBackdrop" class="m-sheet-backdrop" aria-hidden="true"></div>',
    '<div id="mSheetTopBar" class="m-sheet-topbar" aria-label="シート操作バー">',
    '  <span class="m-sheet-handle" aria-hidden="true"></span>',
    '  <span id="mSheetTitle" class="m-sheet-title">植える</span>',
    '  <button type="button" id="mSheetCloseBtn" class="m-sheet-close-btn">✕ 閉じる</button>',
    '</div>',
    '<button type="button" id="mCameraCycleBtn" class="m-camera-cycle-btn" aria-label="視点を切り替え">🎥 斜め</button>',
    '<button type="button" id="mLayersToggleBtn" class="m-layers-toggle-btn" aria-expanded="false">👁 表示</button>',
    '<button type="button" id="mModeExitBtn" class="m-mode-exit-btn">✓ 完了</button>',
    '<div id="mSelectedPlantBar" class="m-selected-plant-bar" aria-label="選択中の株">',
    '  <span id="mSpbDot" class="m-spb-dot"></span>',
    '  <div class="m-spb-info">',
    '    <span id="mSpbName" class="m-spb-name"></span>',
    '    <span id="mSpbSub" class="m-spb-sub"></span>',
    '  </div>',
    '  <button type="button" id="mSpbDetailBtn" class="m-spb-btn">詳細</button>',
    '  <button type="button" id="mSpbTransplantBtn" class="m-spb-btn primary">移植</button>',
    '  <button type="button" id="mSpbCloseBtn" class="m-spb-close" aria-label="バーを閉じる">×</button>',
    '</div>',
    '<nav id="mBottomNav" class="m-bottom-nav" aria-label="モバイルメニュー">',
    '  <button type="button" class="m-nav-btn" data-m-tab="tools">',
    '    <span class="m-nav-icon">🌱</span>',
    '    <span class="m-nav-label">植える</span>',
    '    <span id="mToolDot" class="m-nav-dot"></span>',
    '  </button>',
    '  <button type="button" class="m-nav-btn" data-m-tab="schedule">',
    '    <span class="m-nav-icon">📅</span>',
    '    <span class="m-nav-label">計画</span>',
    '  </button>',
    '  <button type="button" class="m-nav-btn" data-m-tab="diagnosis">',
    '    <span class="m-nav-icon">✨</span>',
    '    <span class="m-nav-label">診断</span>',
    '    <span id="mDiagBadge" class="m-nav-badge"></span>',
    '  </button>',
    '</nav>'
  ].join('');

  var backdropEl = document.getElementById('mSheetBackdrop');
  var sheetTopBarEl = document.getElementById('mSheetTopBar');
  var sheetTitleEl = document.getElementById('mSheetTitle');
  var sheetCloseBtn = document.getElementById('mSheetCloseBtn');
  var cameraCycleBtn = document.getElementById('mCameraCycleBtn');
  var layersToggleBtn = document.getElementById('mLayersToggleBtn');
  var modeExitBtn = document.getElementById('mModeExitBtn');
  var selectedPlantBar = document.getElementById('mSelectedPlantBar');
  var spbDot = document.getElementById('mSpbDot');
  var spbName = document.getElementById('mSpbName');
  var spbSub = document.getElementById('mSpbSub');
  var spbDetailBtn = document.getElementById('mSpbDetailBtn');
  var spbTransplantBtn = document.getElementById('mSpbTransplantBtn');
  var spbCloseBtn = document.getElementById('mSpbCloseBtn');
  var bottomNav = document.getElementById('mBottomNav');
  var toolDot = document.getElementById('mToolDot');
  var diagBadge = document.getElementById('mDiagBadge');
  var navButtons = Array.prototype.slice.call(bottomNav.querySelectorAll('.m-nav-btn'));

  // --------------------------------------------------------------------------
  // 2. シート / レイヤー / ツール制御
  // --------------------------------------------------------------------------
  function getOpenSheet() {
    if (body.classList.contains('m-sheet-left')) return 'left';
    if (body.classList.contains('m-sheet-right')) return 'right';
    return '';
  }

  function closeSheets() {
    body.classList.remove('m-sheet-left', 'm-sheet-right');
    scheduleSync();
  }

  function closeLayers() {
    body.classList.remove('m-layers-open');
    layersToggleBtn.setAttribute('aria-expanded', 'false');
  }

  function openLeftSheet() {
    closeLayers();
    body.classList.remove('m-sheet-right');
    body.classList.add('m-sheet-left');
    sheetTitleEl.textContent = '植える・設定';
    updateLayoutVars();
    scheduleSync();
  }

  function getRightTabButtons() {
    return rootEl.querySelectorAll('.right-panel .panel-tabs .tab-btn');
  }

  function getActiveRightTabIndex() {
    var btns = getRightTabButtons();
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].classList.contains('active')) return i;
    }
    return 0;
  }

  function openRightSheet(tabIndex) {
    closeLayers();
    var btns = getRightTabButtons();
    if (btns[tabIndex]) {
      btns[tabIndex].click();
    }
    var titles = ['選択・詳細', '計画', '診断'];
    sheetTitleEl.textContent = titles[tabIndex] || '計画';
    body.classList.remove('m-sheet-left');
    body.classList.add('m-sheet-right');
    updateLayoutVars();
    scheduleSync();
  }

  function selectToolModeByIndex(idx) {
    var toolBtns = rootEl.querySelectorAll('.left-panel .tool-btn');
    if (toolBtns[idx]) {
      toolBtns[idx].click();
    }
  }

  // --------------------------------------------------------------------------
  // 3. 寸法の CSS 変数同期（--m-nav-total-h は CSS 側で定義し自己参照ロックを防止）
  // --------------------------------------------------------------------------
  var observedEls = new Set();
  var ro = typeof ResizeObserver === 'function' ? new ResizeObserver(function () {
    updateLayoutVars();
  }) : null;

  function observeIfPresent(el) {
    if (!ro || !el || observedEls.has(el)) return;
    observedEls.add(el);
    ro.observe(el);
  }

  function updateLayoutVars() {
    if (!isMobile()) return;
    var headerEl = rootEl.querySelector('.top-header');
    var timelineEl = rootEl.querySelector('.timeline-bar');
    observeIfPresent(headerEl);
    observeIfPresent(timelineEl);
    observeIfPresent(bottomNav);

    var headerH = headerEl ? Math.round(headerEl.getBoundingClientRect().height) : 46;
    var timelineH = timelineEl ? Math.round(timelineEl.getBoundingClientRect().height) : 72;
    var navH = bottomNav ? Math.round(bottomNav.getBoundingClientRect().height) : 54;

    docStyle.setProperty('--m-header-h', headerH + 'px');
    docStyle.setProperty('--m-timeline-h', timelineH + 'px');

    var activeSheet = getOpenSheet() === 'right'
      ? rootEl.querySelector('aside.right-panel')
      : rootEl.querySelector('aside.left-panel');
    if (activeSheet) {
      var sheetH = activeSheet.offsetHeight || Math.round(window.innerHeight * 0.74);
      var topPx = Math.max(0, window.innerHeight - navH - sheetH);
      docStyle.setProperty('--m-sheet-top', topPx + 'px');
    }
  }

  // --------------------------------------------------------------------------
  // 4. React DOM の状態からモバイル UI を同期
  // --------------------------------------------------------------------------
  var SHORT_TOOL_LABELS = ['選択', '1株', '区間', '移植'];

  function shortenToolLabels() {
    var toolBtns = rootEl.querySelectorAll('.left-panel .tool-btn span');
    for (var i = 0; i < toolBtns.length && i < SHORT_TOOL_LABELS.length; i++) {
      var target = SHORT_TOOL_LABELS[i];
      if (toolBtns[i].textContent !== target) {
        toolBtns[i].textContent = target;
      }
    }
  }

  function syncFromDom() {
    syncRafId = 0;
    if (!isMobile()) return;

    updateLayoutVars();
    shortenToolLabels();

    // (a) 診断アラートバッジ
    var diagTabBtn = getRightTabButtons()[2];
    var srcBadge = diagTabBtn ? diagTabBtn.querySelector('.tab-badge') : null;
    var badgeText = srcBadge ? (srcBadge.textContent || '').trim() : '';
    if (badgeText) {
      diagBadge.textContent = badgeText;
      diagBadge.classList.add('is-visible');
    } else {
      diagBadge.textContent = '';
      diagBadge.classList.remove('is-visible');
    }

    // (b) 現在のツールモード
    var toolBtns = rootEl.querySelectorAll('.left-panel .tool-btn');
    var activeToolIdx = 0;
    for (var i = 0; i < toolBtns.length; i++) {
      if (toolBtns[i].classList.contains('active')) {
        activeToolIdx = i;
        break;
      }
    }
    var isSelectMode = activeToolIdx === 0;
    toolDot.classList.toggle('is-visible', !isSelectMode);

    // (c) モードバナーと「✓ 完了」ボタン
    var modeBanner = rootEl.querySelector('.viewport-shell .mode-banner');
    var hasCancelBtn = !!(modeBanner && modeBanner.querySelector('.banner-cancel-btn'));
    modeExitBtn.classList.toggle('is-visible', !!modeBanner && !hasCancelBtn);

    // (d) 表示ボタンはシンプルに固定
    if (layersToggleBtn.textContent !== '👁 表示') {
      layersToggleBtn.textContent = '👁 表示';
    }

    // (d2) JMGuide 起動時は戻るボタン文言を合わせる
    try {
      if (new URLSearchParams(window.location.search).get('from') === 'jmguide') {
        var backBtn = rootEl.querySelector('.top-header .back-schedule-btn');
        if (backBtn && backBtn.textContent !== '← JMGuideへ戻る') {
          backBtn.textContent = '← JMGuideへ戻る';
        }
      }
    } catch (eBack) {}

    // (e) ボトムナビのアクティブ表示
    var openSheet = getOpenSheet();
    var rightIdx = getActiveRightTabIndex();
    if (openSheet === 'right') {
      var titles = ['選択・詳細', '計画', '診断'];
      sheetTitleEl.textContent = titles[rightIdx] || '計画';
    }
    navButtons.forEach(function (btn) {
      var tab = btn.getAttribute('data-m-tab');
      var active = false;
      if (openSheet === 'left' && tab === 'tools') active = true;
      if (openSheet === 'right') {
        if (tab === 'schedule' && (rightIdx === 0 || rightIdx === 1)) active = true;
        if (tab === 'diagnosis' && rightIdx === 2) active = true;
      }
      btn.classList.toggle('is-active', active);
    });

    // (f) 選択中の株フローティングバー
    var inspectorCard = rootEl.querySelector('.right-panel .inspector-card');
    if (inspectorCard) {
      var nameEl = inspectorCard.querySelector('.inspector-header h3');
      var swatchEl = inspectorCard.querySelector('.crop-swatch');
      var statusEl = inspectorCard.querySelector('.status-pill');
      var metricBoxes = inspectorCard.querySelectorAll('.metric-box strong');
      var pName = nameEl ? (nameEl.textContent || '').trim() : '';
      var pStatus = statusEl ? (statusEl.textContent || '').trim() : '';
      var pHeight = metricBoxes[0] ? (metricBoxes[0].textContent || '').trim() : '';
      var pPos = metricBoxes[3] ? (metricBoxes[3].textContent || '').trim() : '';
      var pKey = pName + '|' + pPos;

      if (pKey !== lastObservedPlantKey) {
        lastObservedPlantKey = pKey;
        dismissedPlantKey = '';
      }

      spbDot.style.backgroundColor = swatchEl ? swatchEl.style.backgroundColor : '#237a43';
      spbName.textContent = pName || '選択中の株';
      spbSub.textContent = [pStatus, pHeight].filter(Boolean).join(' · ');

      var shouldShowBar = isSelectMode && !openSheet && dismissedPlantKey !== pKey;
      selectedPlantBar.classList.toggle('is-visible', shouldShowBar);
    } else {
      lastObservedPlantKey = '';
      dismissedPlantKey = '';
      selectedPlantBar.classList.remove('is-visible');
    }
  }

  function scheduleSync() {
    if (syncRafId) return;
    syncRafId = window.requestAnimationFrame(syncFromDom);
  }

  var mo = new MutationObserver(scheduleSync);
  mo.observe(rootEl, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
    characterData: true
  });

  // --------------------------------------------------------------------------
  // 5. モバイル専用 UI のイベント
  // --------------------------------------------------------------------------
  navButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var tab = btn.getAttribute('data-m-tab');
      var openSheet = getOpenSheet();
      if (tab === 'tools') {
        if (openSheet === 'left') closeSheets();
        else openLeftSheet();
        return;
      }
      if (tab === 'schedule') {
        if (openSheet === 'right' && getActiveRightTabIndex() === 1) {
          closeSheets();
        } else {
          openRightSheet(1);
        }
        return;
      }
      if (tab === 'diagnosis') {
        if (openSheet === 'right' && getActiveRightTabIndex() === 2) {
          closeSheets();
        } else {
          openRightSheet(2);
        }
      }
    });
  });

  backdropEl.addEventListener('click', function () {
    closeSheets();
  });

  sheetCloseBtn.addEventListener('click', function () {
    closeSheets();
  });

  // シート上部バーの下方向スワイプで閉じる
  var dragStartY = 0;
  var dragging = false;
  sheetTopBarEl.addEventListener('touchstart', function (ev) {
    if (!ev.touches || ev.touches.length !== 1) return;
    dragStartY = ev.touches[0].clientY;
    dragging = true;
  }, { passive: true });
  sheetTopBarEl.addEventListener('touchend', function (ev) {
    if (!dragging) return;
    dragging = false;
    var t = ev.changedTouches && ev.changedTouches[0];
    if (t && t.clientY - dragStartY > 65) {
      closeSheets();
    }
  }, { passive: true });
  sheetTopBarEl.addEventListener('touchcancel', function () {
    dragging = false;
  }, { passive: true });

  // 1 ボタン視点循環切替（斜め → 真上 → 側面）
  cameraCycleBtn.addEventListener('click', function () {
    cameraViewIdx = (cameraViewIdx + 1) % CAMERA_VIEWS.length;
    var view = CAMERA_VIEWS[cameraViewIdx];
    var camBtns = rootEl.querySelectorAll('.viewport-controls-left .hud-btn');
    if (camBtns[view.index]) {
      camBtns[view.index].click();
    }
    cameraCycleBtn.textContent = view.label;
  });

  layersToggleBtn.addEventListener('click', function (ev) {
    ev.stopPropagation();
    var opening = !body.classList.contains('m-layers-open');
    body.classList.toggle('m-layers-open', opening);
    layersToggleBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
  });

  document.addEventListener('click', function (ev) {
    if (!body.classList.contains('m-layers-open')) return;
    var target = ev.target;
    if (layersToggleBtn.contains(target)) return;
    var popover = rootEl.querySelector('.viewport-controls-right');
    if (popover && popover.contains(target)) return;
    closeLayers();
  });

  modeExitBtn.addEventListener('click', function () {
    selectToolModeByIndex(0);
    scheduleSync();
  });

  spbDetailBtn.addEventListener('click', function () {
    openRightSheet(0);
  });

  spbTransplantBtn.addEventListener('click', function () {
    var transplantBtn = rootEl.querySelector('.right-panel .inspector-card .action-btn.primary.full');
    if (transplantBtn) {
      transplantBtn.click();
    }
    closeSheets();
    scheduleSync();
  });

  spbCloseBtn.addEventListener('click', function () {
    dismissedPlantKey = lastObservedPlantKey;
    selectedPlantBar.classList.remove('is-visible');
  });

  // --------------------------------------------------------------------------
  // 6. スマート自動クローズ（#root へのイベント委譲、モバイル幅のみ）
  // --------------------------------------------------------------------------
  rootEl.addEventListener('click', function (ev) {
    if (!isMobile()) return;
    var target = ev.target;
    if (!target || typeof target.closest !== 'function') return;

    if (target.closest('.top-header .approve-header-btn')) {
      closeSheets();
      closeLayers();
      return;
    }

    if (target.closest('.left-panel .crop-card')) {
      window.setTimeout(function () {
        if (isMobile() && getOpenSheet() === 'left') closeSheets();
      }, 120);
      return;
    }

    var toolBtn = target.closest('.left-panel .tool-btn');
    if (toolBtn) {
      var label = (toolBtn.textContent || '').trim();
      if (label.indexOf('選択') !== -1 || label.indexOf('移植') !== -1) {
        window.setTimeout(function () {
          if (isMobile() && getOpenSheet() === 'left') closeSheets();
        }, 80);
      }
      return;
    }

    if (target.closest('.right-panel .inspector-card .action-btn.primary.full') ||
        target.closest('.right-panel .schedule-row') ||
        target.closest('.right-panel .task-mini-btn') ||
        target.closest('.right-panel .diag-card') ||
        target.closest('.right-panel .day-link') ||
        target.closest('.right-panel .action-btn.approve-primary')) {
      window.setTimeout(function () {
        if (isMobile() && getOpenSheet() === 'right') closeSheets();
      }, 80);
    }
  });

  rootEl.addEventListener('change', function (ev) {
    if (!isMobile()) return;
    var target = ev.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('.left-panel .preset-row select')) {
      closeSheets();
    }
  });

  // --------------------------------------------------------------------------
  // 7. リサイズ対応（PC 幅に戻したらシート・ポップオーバー状態を解除）
  // --------------------------------------------------------------------------
  var ORIGINAL_TOOL_LABELS = ['選択・確認', '1株配置', 'ここからそこまで', 'ここからそこへ移植'];

  function restoreToolLabels() {
    var toolBtns = rootEl.querySelectorAll('.left-panel .tool-btn span');
    for (var i = 0; i < toolBtns.length && i < ORIGINAL_TOOL_LABELS.length; i++) {
      var target = ORIGINAL_TOOL_LABELS[i];
      if (toolBtns[i].textContent !== target) {
        toolBtns[i].textContent = target;
      }
    }
  }

  window.addEventListener('resize', function () {
    if (!isMobile()) {
      body.classList.remove('m-sheet-left', 'm-sheet-right', 'm-layers-open');
      layersToggleBtn.setAttribute('aria-expanded', 'false');
      restoreToolLabels();
    } else {
      updateLayoutVars();
      scheduleSync();
    }
  });

  // 初期同期
  updateLayoutVars();
  scheduleSync();
  window.setTimeout(function () {
    updateLayoutVars();
    scheduleSync();
  }, 250);
})();
