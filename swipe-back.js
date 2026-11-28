(function () {
  'use strict';

  if (window.__passionMapSwipeBackInstalled) return;
  window.__passionMapSwipeBackInstalled = true;

  const EDGE_PX = 40;
  const EDGE_MIN_DX = 70;
  const EDGE_FLICK_DX = 52;
  const EDGE_FLICK_VEL = 0.45;
  const EDGE_RATIO = 1.6;

  const MID_MIN_DX = 88;
  const MID_FLICK_DX = 64;
  const MID_FLICK_VEL = 0.5;
  const MID_RATIO = 1.8;

  const CANCEL_VERTICAL_DY = 14;
  const CANCEL_VERTICAL_RATIO = 0.9;
  const BACK_COOLDOWN_MS = 600;

  const ALWAYS_IGNORE_SELECTOR = [
    'input',
    'textarea',
    'select',
    '[contenteditable="true"]',
    'canvas',
    '[data-no-swipe-back]',
    '#cadOverlay',
    '#cad3dOverlay',
    '#waterCadOverlay',
    '#photoEditorModal',
    '.cad-stage'
  ].join(', ');

  const MID_IGNORE_SELECTOR = '#map, .gm-style, svg';

  let enabled = true;
  let lastBackAt = 0;
  let toastTimer = null;
  let state = null;

  function normalizeElement(target) {
    let el = target || null;
    if (el && el.nodeType !== 1) el = el.parentElement || null;
    return el;
  }

  function matchesClosest(el, selector) {
    if (!el) return false;
    if (typeof el.closest === 'function') {
      try {
        return !!el.closest(selector);
      } catch (e) {
        return false;
      }
    }
    const tokens = selector.split(',').map(function (s) { return s.trim().toLowerCase(); });
    let cur = el;
    while (cur) {
      const tag = String(cur.tagName || '').toLowerCase();
      const id = cur.id ? '#' + String(cur.id).toLowerCase() : '';
      if (tokens.includes(tag) || (id && tokens.includes(id))) return true;
      cur = cur.parentElement || null;
    }
    return false;
  }

  function hasHorizontalScrollAncestor(el) {
    let cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const sw = Number(cur.scrollWidth || 0);
      const cw = Number(cur.clientWidth || 0);
      if (sw > cw + 4 && typeof window.getComputedStyle === 'function') {
        try {
          const ox = window.getComputedStyle(cur).overflowX;
          if (ox === 'auto' || ox === 'scroll') return true;
        } catch (e) { }
      }
      cur = cur.parentElement || null;
    }
    return false;
  }

  function hasActiveTextSelection() {
    try {
      if (typeof window.getSelection !== 'function') return false;
      const sel = window.getSelection();
      return !!(sel && !sel.isCollapsed && String(sel.toString() || '').length > 0);
    } catch (e) {
      return false;
    }
  }

  function ensureIndicator() {
    if (typeof document === 'undefined' || !document.body) return null;
    let el = document.getElementById('pmSwipeBackIndicator');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'pmSwipeBackIndicator';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = [
      'position:fixed',
      'top:50%',
      'z-index:2147483000',
      'pointer-events:none',
      'display:none',
      'align-items:center',
      'gap:4px',
      'padding:8px 14px',
      'border-radius:999px',
      'background:rgba(24,28,36,0.88)',
      'color:#ffffff',
      'font-size:13px',
      'font-weight:bold',
      'font-family:sans-serif',
      'box-shadow:0 4px 16px rgba(0,0,0,0.32)',
      'border:1px solid rgba(255,255,255,0.22)',
      'transition:background 0.12s ease, opacity 0.12s ease',
      'white-space:nowrap'
    ].join(';');
    el.textContent = '‹ 戻る';
    document.body.appendChild(el);
    return el;
  }

  function updateIndicator(side, touchY, absDx, ready) {
    const el = ensureIndicator();
    if (!el) return;
    const vh = Number(window.innerHeight || 667);
    const clampedY = Math.max(56, Math.min(vh - 56, Math.round(touchY)));
    const progress = Math.min(1, Math.max(0, (absDx - 18) / 60));
    el.style.display = 'flex';
    el.style.top = clampedY + 'px';
    el.style.opacity = String((0.35 + progress * 0.65).toFixed(2));
    el.style.background = ready ? '#1976D2' : 'rgba(24,28,36,0.88)';
    if (side === 'left') {
      el.style.left = Math.round(-20 + progress * 32) + 'px';
      el.style.right = 'auto';
      el.style.transform = 'translateY(-50%)';
    } else {
      el.style.right = Math.round(-20 + progress * 32) + 'px';
      el.style.left = 'auto';
      el.style.transform = 'translateY(-50%)';
    }
  }

  function hideIndicator() {
    if (typeof document === 'undefined') return;
    const el = document.getElementById('pmSwipeBackIndicator');
    if (el) el.style.display = 'none';
  }

  function showFirstScreenToast() {
    if (typeof document === 'undefined' || !document.body) return;
    let el = document.getElementById('pmSwipeBackToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pmSwipeBackToast';
      el.style.cssText = [
        'position:fixed',
        'left:50%',
        'bottom:max(28px, env(safe-area-inset-bottom, 0px))',
        'transform:translateX(-50%)',
        'z-index:2147483000',
        'pointer-events:none',
        'padding:8px 16px',
        'border-radius:999px',
        'background:rgba(24,28,36,0.9)',
        'color:#fff',
        'font-size:13px',
        'font-weight:bold',
        'font-family:sans-serif',
        'box-shadow:0 4px 14px rgba(0,0,0,0.3)'
      ].join(';');
      document.body.appendChild(el);
    }
    el.textContent = 'これが最初の画面です';
    el.style.display = 'block';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (el) el.style.display = 'none';
    }, 1600);
  }

  function goBack() {
    if (!enabled) return false;
    const now = Date.now();
    if (now - lastBackAt < BACK_COOLDOWN_MS) return false;
    lastBackAt = now;

    if (typeof window.shouldConfirmAppExit === 'function' && window.shouldConfirmAppExit()) {
      const msg = '編集中の内容が保存されていない可能性があります。前の画面に戻りますか？';
      const ok = (typeof window.confirm === 'function') ? window.confirm(msg) : true;
      if (!ok) {
        lastBackAt = 0;
        return false;
      }
    }

    if (window.history && Number(window.history.length) > 1 && typeof window.history.back === 'function') {
      window.history.back();
      return true;
    }

    try {
      const ref = typeof document !== 'undefined' ? String(document.referrer || '').trim() : '';
      if (ref && window.location) {
        const refUrl = new URL(ref, window.location.href);
        if (refUrl.origin === window.location.origin && refUrl.href !== window.location.href) {
          window.location.href = refUrl.href;
          return true;
        }
      }
    } catch (e) { }

    try {
      const path = String((window.location && window.location.pathname) || '/');
      if (path !== '/' && !/\/index\.html$/i.test(path)) {
        window.location.href = 'index.html';
        return true;
      }
    } catch (e) { }

    showFirstScreenToast();
    return false;
  }

  function onTouchStart(e) {
    state = null;
    if (!enabled || !e || !e.touches || e.touches.length !== 1) return;

    const touch = e.touches[0];
    const startEl = normalizeElement(e.target);
    if (matchesClosest(startEl, ALWAYS_IGNORE_SELECTOR)) return;

    const vw = Number(window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 375);
    const startX = Number(touch.clientX);
    const startY = Number(touch.clientY);

    let zone = 'mid';
    if (startX <= EDGE_PX) zone = 'left';
    else if (startX >= vw - EDGE_PX) zone = 'right';

    if (zone === 'mid') {
      if (matchesClosest(startEl, MID_IGNORE_SELECTOR)) return;
      if (hasHorizontalScrollAncestor(startEl)) return;
      if (hasActiveTextSelection()) return;
    }

    state = {
      zone: zone,
      startX: startX,
      startY: startY,
      lastX: startX,
      lastY: startY,
      startTime: Date.now()
    };
  }

  function evaluateSwipe(st, dx, dy, elapsed) {
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);
    const velocity = absDx / Math.max(1, elapsed);

    if (st.zone === 'left') {
      if (dx <= 0) return { validDir: false, triggered: false, side: 'left' };
      const triggered = (absDx >= EDGE_MIN_DX && absDx > absDy * EDGE_RATIO)
        || (absDx >= EDGE_FLICK_DX && velocity >= EDGE_FLICK_VEL && absDx > absDy * 1.3);
      return { validDir: true, triggered: triggered, side: 'left' };
    }

    if (st.zone === 'right') {
      if (dx >= 0) return { validDir: false, triggered: false, side: 'right' };
      const triggered = (absDx >= EDGE_MIN_DX && absDx > absDy * EDGE_RATIO)
        || (absDx >= EDGE_FLICK_DX && velocity >= EDGE_FLICK_VEL && absDx > absDy * 1.3);
      return { validDir: true, triggered: triggered, side: 'right' };
    }

    // Mid-screen leftward swipe only
    if (dx >= 0) return { validDir: false, triggered: false, side: 'right' };
    const triggered = (absDx >= MID_MIN_DX && absDx > absDy * MID_RATIO)
      || (absDx >= MID_FLICK_DX && velocity >= MID_FLICK_VEL && absDx > absDy * 1.4);
    return { validDir: true, triggered: triggered, side: 'right' };
  }

  function onTouchMove(e) {
    if (!state || !e || !e.touches) return;
    if (e.touches.length !== 1) {
      state = null;
      hideIndicator();
      return;
    }
    const touch = e.touches[0];
    const x = Number(touch.clientX);
    const y = Number(touch.clientY);
    state.lastX = x;
    state.lastY = y;

    const dx = x - state.startX;
    const dy = y - state.startY;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (absDy > CANCEL_VERTICAL_DY && absDy >= absDx * CANCEL_VERTICAL_RATIO) {
      state = null;
      hideIndicator();
      return;
    }

    if (absDx >= 18 && absDx > absDy * 1.1) {
      const check = evaluateSwipe(state, dx, dy, Date.now() - state.startTime);
      if (check.validDir) {
        updateIndicator(check.side, y, absDx, check.triggered);
      } else {
        hideIndicator();
      }
    }
  }

  function onTouchEnd(e) {
    hideIndicator();
    if (!state) return;
    const st = state;
    state = null;

    const touch = (e && e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : null;
    const endX = touch ? Number(touch.clientX) : st.lastX;
    const endY = touch ? Number(touch.clientY) : st.lastY;
    const dx = endX - st.startX;
    const dy = endY - st.startY;
    const check = evaluateSwipe(st, dx, dy, Date.now() - st.startTime);
    if (check.validDir && check.triggered) {
      goBack();
    }
  }

  function onTouchCancel() {
    state = null;
    hideIndicator();
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('touchcancel', onTouchCancel, { passive: true });
  }

  window.PassionMapSwipeBack = {
    goBack: goBack,
    setEnabled: function (v) {
      enabled = !!v;
      if (!enabled) {
        state = null;
        hideIndicator();
      }
    },
    isEnabled: function () {
      return enabled;
    }
  };
})();
