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
  let navConfirmOpen = false;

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

  const EXCLUDE_LAYER_ID = /^(loginScreen|mapDataLoadingOverlay|mainControlPanel|map|pmSwipeBackIndicator|pmSwipeBackToast)$/i;
  const COMMIT_LABEL = /保存|上書き|登録|記録|送信|更新|確定|作成|追加|完了|開始|削除|決定|適用|実行/;

  function layerKind(el) {
    if (!el || el.nodeType !== 1) return '';
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'SVG' || tag === 'CANVAS' || tag === 'IMG' || tag === 'VIDEO' || tag === 'IFRAME') return '';
    const id = String(el.id || '');
    if (!id) {
      // id が無い全面スクリーンだけ対象にする
    } else if (EXCLUDE_LAYER_ID.test(id) || /loading/i.test(id)) {
      return '';
    }
    if (typeof el.closest === 'function' && el.closest('.gm-style')) return '';
    const role = String(el.getAttribute('role') || '').toLowerCase();
    const className = typeof el.className === 'string' ? el.className : '';
    if (role === 'dialog' || role === 'alertdialog') return 'dialog';
    if (/(^|\s)modal-overlay(\s|$)/.test(className)) return 'dialog';
    if (/(^|\s)overlay(\s|$)/.test(className) && /(show|is-open|open)/.test(className)) return 'dialog';
    if (/modal|overlay|lightbox|dialog/i.test(id)) return 'dialog';
    if (el.classList && el.classList.contains('screen')) return 'screen';
    if (/panel|banner|selectui/i.test(id)) return 'sheet';
    return '';
  }

  function isLayerVisible(el, kind) {
    if (!el || el.hidden) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const opacity = parseFloat(style.opacity || '1');
    if (!isNaN(opacity) && opacity < 0.05) return false;
    if (style.pointerEvents === 'none') return false;
    if (style.position !== 'fixed' && style.position !== 'absolute') return false;
    const rect = el.getBoundingClientRect();
    const vw = Number(window.innerWidth || 1);
    const vh = Number(window.innerHeight || 1);
    const width = Math.min(rect.right, vw) - Math.max(rect.left, 0);
    const height = Math.min(rect.bottom, vh) - Math.max(rect.top, 0);
    if (kind === 'dialog' || kind === 'screen') return width >= 120 && height >= 80;
    return width >= 140 && height >= 48;
  }

  function layerZ(el) {
    const value = parseInt(window.getComputedStyle(el).zIndex, 10);
    return isNaN(value) ? 0 : value;
  }

  function controlLabel(node) {
    const aria = String(node.getAttribute('aria-label') || node.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
    let text = '';
    const children = node.childNodes || [];
    for (let i = 0; i < children.length; i++) {
      if (children[i].nodeType === 3) text += children[i].nodeValue || '';
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (!text) text = String(node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
    return { text: text, aria: aria };
  }

  function isControlVisible(node) {
    if (!node || !node.isConnected) return false;
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return false;
    const opacity = parseFloat(style.opacity || '1');
    if (!isNaN(opacity) && opacity < 0.05) return false;
    const rect = node.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return false;
    if (rect.bottom < 0 || rect.right < 0) return false;
    if (rect.top > window.innerHeight || rect.left > window.innerWidth) return false;
    return true;
  }

  function closesThisLayer(onclick, layer) {
    const id = layer && layer.id ? String(layer.id) : '';
    if (!onclick || !id) return false;
    return onclick.indexOf(id) !== -1;
  }

  function scoreCloseControl(node, layer) {
    if (!node || node === layer) return 0;
    const tag = String(node.tagName || '').toUpperCase();
    const role = String(node.getAttribute('role') || '').toLowerCase();
    const onclick = String(node.getAttribute('onclick') || '');
    if (tag !== 'BUTTON' && tag !== 'A' && tag !== 'SPAN' && role !== 'button' && !onclick) return 0;
    if (node.disabled) return 0;
    if (!isControlVisible(node)) return 0;
    if (tag === 'SPAN') {
      const host = typeof node.closest === 'function' ? node.closest('button, a, [role="button"]') : null;
      if (!onclick && !host) return 0;
    }
    if (tag === 'A') {
      const href = String(node.getAttribute('href') || '');
      if (href && href.charAt(0) !== '#' && href.indexOf('javascript:') !== 0) return 0;
    }
    if (/history\s*\.\s*back\s*\(|location\s*\.\s*(href|assign|replace)\s*=/.test(onclick)) return 0;
    if (/month|week|gantt|calendar|shiftGantt|日付/.test(onclick)) return 0;

    const label = controlLabel(node);
    const text = label.text;
    const aria = label.aria;
    if (!text && !aria) return 0;
    if (text.length > 24) return 0;
    if (COMMIT_LABEL.test(text) || COMMIT_LABEL.test(aria)) return 0;

    let score = 0;
    const stepBack = text === '戻る' || text === '戻す' || /^.{1,12}へ戻る$/.test(text) || aria === '戻る';
    if (/^[×✕✖]$/.test(text)) {
      const inRow = typeof node.closest === 'function' && node.closest('li, tr');
      const closes = /close|hide|display\s*=\s*['\"]none|classList\.remove/.test(onclick) || aria === '閉じる';
      if (inRow && !closes) score = 0;
      else score = 12;
    } else if (text === '閉じる' || aria === '閉じる') score = 10;
    else if (text === 'キャンセル' || text === '中止' || text === 'いいえ' || text === 'やめる') score = 9;
    else if (stepBack && !closesThisLayer(onclick, layer)) score = 13;
    else if (text === '戻る' || text === '戻す') score = 8;
    else if (text.length <= 20 && /閉じる|キャンセル|戻る/.test(text)) score = 7;
    else if (/^(OK|Ok)$/.test(text) && /alert/i.test(String(layer.id || ''))) score = 5;
    if (!score) return 0;
    const controlId = String(node.id || '');
    if (/back|close|cancel/i.test(controlId)) score += 1;
    return score;
  }

  function findCloseControl(layer) {
    const nodes = layer.querySelectorAll('button, a, span, [role="button"], [onclick]');
    let best = null;
    let bestScore = 0;
    let bestTop = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const score = scoreCloseControl(node, layer);
      if (!score) continue;
      const top = node.getBoundingClientRect().top;
      if (score > bestScore || (score === bestScore && top < bestTop)) {
        best = node;
        bestScore = score;
        bestTop = top;
      }
    }
    return best;
  }

  function collectLayers() {
    const nodes = document.querySelectorAll('[id], [role="dialog"], [role="alertdialog"], .modal-overlay, .overlay.show, .overlay.is-open, .screen.active');
    const list = [];
    const seen = [];
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (seen.indexOf(el) !== -1) continue;
      seen.push(el);
      const kind = layerKind(el);
      if (!kind) continue;
      if (!isLayerVisible(el, kind)) continue;
      list.push({ el: el, kind: kind, z: layerZ(el) });
    }
    return list;
  }

  function pickTopLayer(list) {
    const closable = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (item.kind === 'dialog') {
        closable.push(item);
        continue;
      }
      if (findCloseControl(item.el) || item.el.classList.contains('open') || item.el.classList.contains('show') || item.el.classList.contains('is-open')) {
        closable.push(item);
      }
    }
    const leaves = closable.filter(function (item) {
      return !closable.some(function (other) {
        return other.el !== item.el && item.el.contains(other.el);
      });
    });
    leaves.sort(function (a, b) {
      return b.z - a.z;
    });
    return leaves.length ? leaves[0] : null;
  }

  function callNamedCloser(el) {
    const id = el && el.id ? String(el.id) : '';
    if (!id) return false;
    const cap = id.charAt(0).toUpperCase() + id.slice(1);
    const names = ['close' + cap, 'hide' + cap];
    if (id === 'cadOverlay') names.unshift('closeCADMode');
    if (id === 'waterCadOverlay') names.unshift('closeWaterCadSimple');
    if (id === 'fieldMemoOverlay') names.unshift('closeFieldMemo');
    if (id === 'personalSchedulePanel') names.unshift('closePersonalSchedule');
    const explicit = el.getAttribute('data-swipe-back-close');
    if (explicit) names.unshift(explicit);
    for (let i = 0; i < names.length; i++) {
      const fn = window[names[i]];
      if (typeof fn === 'function') {
        fn();
        return true;
      }
    }
    return false;
  }

  function hideDialog(el) {
    if (!el) return false;
    if (el.classList.contains('screen')) return false;
    el.classList.remove('open');
    el.classList.remove('show');
    el.classList.remove('is-open');
    el.style.display = 'none';
    el.setAttribute('aria-hidden', 'true');
    return true;
  }

  function closeTopLayer() {
    const top = pickTopLayer(collectLayers());
    if (!top) return false;
    const control = findCloseControl(top.el);
    if (control) {
      control.click();
      return true;
    }
    if (callNamedCloser(top.el)) return true;
    if (top.kind === 'dialog') return hideDialog(top.el);
    if (top.el.classList.contains('open') || top.el.classList.contains('show') || top.el.classList.contains('is-open')) {
      top.el.classList.remove('open');
      top.el.classList.remove('show');
      top.el.classList.remove('is-open');
      top.el.setAttribute('aria-hidden', 'true');
      return true;
    }
    return false;
  }

  function confirmHtmlNavigation(msg, onConfirm) {
    if (navConfirmOpen) return;
    navConfirmOpen = true;
    const stale = document.getElementById('pmSwipeBackConfirmModal');
    if (stale) stale.remove();

    const modal = document.createElement('div');
    modal.id = 'pmSwipeBackConfirmModal';
    modal.setAttribute('data-no-swipe-back', '1');
    modal.style.cssText = 'position:fixed; inset:0; z-index:2147483647; background:rgba(0,0,0,0.6); display:flex; align-items:center; justify-content:center; padding:16px; box-sizing:border-box; font-family:sans-serif;';

    const card = document.createElement('div');
    card.style.cssText = 'background:#fff; max-width:300px; width:100%; border-radius:12px; padding:20px 18px; text-align:center; box-shadow:0 8px 24px rgba(0,0,0,0.3); box-sizing:border-box;';

    const msgEl = document.createElement('div');
    msgEl.style.cssText = 'white-space:pre-line; font-size:15px; font-weight:bold; line-height:1.5; margin-bottom:16px; color:#333;';
    msgEl.textContent = msg;
    card.appendChild(msgEl);

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex; gap:10px;';

    const closeModal = function () {
      navConfirmOpen = false;
      modal.remove();
    };

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'キャンセル';
    cancelBtn.style.cssText = 'flex:1; padding:11px 8px; border-radius:8px; border:1px solid #ddd; background:#f5f5f5; color:#333; font-size:14px; font-weight:bold; cursor:pointer;';
    cancelBtn.onclick = function () {
      closeModal();
      lastBackAt = 0;
    };

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.textContent = '移動する';
    okBtn.style.cssText = 'flex:1; padding:11px 8px; border-radius:8px; border:none; background:#1565C0; color:#fff; font-size:14px; font-weight:bold; cursor:pointer;';
    okBtn.onclick = function () {
      closeModal();
      if (typeof onConfirm === 'function') onConfirm();
    };

    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(okBtn);
    card.appendChild(btnRow);
    modal.appendChild(card);
    modal.addEventListener('click', function (e) {
      if (e.target === modal) {
        closeModal();
        lastBackAt = 0;
      }
    });
    document.body.appendChild(modal);
  }

  function goBack() {
    if (!enabled) return false;
    const now = Date.now();
    if (now - lastBackAt < BACK_COOLDOWN_MS) return false;
    lastBackAt = now;

    // 開いているモーダル・パネル・サブ画面を1枚だけ閉じる。ページ全体は動かさない。
    window._pmSwipeBackTriggering = true;
    let closedTop = false;
    try {
      closedTop = closeTopLayer();
    } finally {
      window._pmSwipeBackTriggering = false;
    }
    if (closedTop) return true;

    if (!(window.history && Number(window.history.length) > 1 && typeof window.history.back === 'function')) {
      showFirstScreenToast();
      return false;
    }

    const hasUnsaved = (typeof window.shouldConfirmAppExit === 'function' && window.shouldConfirmAppExit());
    const msg = hasUnsaved
      ? '編集中の内容が保存されていない可能性があります。\n画面を移動しますか？'
      : '画面を移動しますか？';

    confirmHtmlNavigation(msg, function () {
      const prevSup = window.__pmSuppressExitGuard;
      window.__pmSuppressExitGuard = true;
      setTimeout(function () { window.__pmSuppressExitGuard = prevSup; }, 1500);
      window.history.back();
    });
    return true;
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
        if (e.cancelable) e.preventDefault();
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
      if (e.cancelable) e.preventDefault();
      goBack();
    }
  }

  function onTouchCancel() {
    state = null;
    hideIndicator();
  }

  function installOverscrollLock() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById('pmSwipeBackStyle')) return;
    const style = document.createElement('style');
    style.id = 'pmSwipeBackStyle';
    style.textContent = 'html, body { overscroll-behavior-x: none; }';
    document.head.appendChild(style);
  }

  function onBackControlClick(e) {
    if (!enabled || window.__pmBypassBackConfirm || navConfirmOpen) return;
    const target = normalizeElement(e && e.target);
    const el = target && typeof target.closest === 'function' ? target.closest('a, button, [role="button"]') : null;
    if (!el || el.disabled || (typeof el.closest === 'function' && el.closest('#pmSwipeBackConfirmModal'))) return;

    const label = controlLabel(el);
    if (!/戻る/.test(label.text) && !/戻る/.test(label.aria)) return;

    let switchesHtml = false;
    if (el.tagName === 'A') {
      const rawHref = String(el.getAttribute('href') || '').trim();
      if (rawHref && rawHref.charAt(0) !== '#' && rawHref.toLowerCase().indexOf('javascript:') !== 0) {
        try {
          const url = new URL(el.href, window.location.href);
          if (url.pathname !== window.location.pathname || url.origin !== window.location.origin) {
            switchesHtml = true;
          }
        } catch (err) { }
      }
    }
    const onclickAttr = String(el.getAttribute('onclick') || '');
    if (!switchesHtml && /history\s*\.\s*back\s*\(|location\s*\.\s*(href|assign|replace)\s*[\(=]/.test(onclickAttr)) {
      switchesHtml = true;
    }
    if (!switchesHtml) return;

    e.preventDefault();
    e.stopPropagation();

    const hasUnsaved = (typeof window.shouldConfirmAppExit === 'function' && window.shouldConfirmAppExit());
    const msg = hasUnsaved
      ? '編集中の内容が保存されていない可能性があります。\n画面を移動しますか？'
      : '画面を移動しますか？';

    confirmHtmlNavigation(msg, function () {
      const prevSup = window.__pmSuppressExitGuard;
      window.__pmSuppressExitGuard = true;
      setTimeout(function () { window.__pmSuppressExitGuard = prevSup; }, 1500);
      if (el.tagName === 'A' && el.href) {
        window.location.href = el.href;
      } else {
        window.__pmBypassBackConfirm = true;
        try { el.click(); } finally { window.__pmBypassBackConfirm = false; }
      }
    });
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    installOverscrollLock();
    document.addEventListener('click', onBackControlClick, true);
    document.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    document.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
    document.addEventListener('touchend', onTouchEnd, { passive: false, capture: true });
    document.addEventListener('touchcancel', onTouchCancel, { passive: true, capture: true });
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', installOverscrollLock);
    }
  }

  window.PassionMapSwipeBack = {
    goBack: goBack,
    closeTopLayer: closeTopLayer,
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
