(function () {
  'use strict';

  const ACTIVE_EDIT_SELECTORS = [
    '#cultivationPlanModal',
    '#varietyRegistrationModal',
    '#croptypeRegistrationModal',
    '#cpCroptypePickModal',
    '#cpPresetSaveModal',
    '#fieldCultivationModeBanner',
    '#fieldMemoOverlay',
    '#adminFieldModal',
    '#waterCadOverlay',
    '#cadOverlay',
    '#cad3dOverlay',
    '#cadEditPolyModal',
    '#masterModal',
    '#feedbackModal',
    '#prodCategoryEditModal',
    '#transplantSettingModal',
    '#sprayRouteModal',
    '#photoEditorModal',
    '[data-exit-guard="true"]'
  ];

  const DIALOG_SELECTORS = [
    '[id$="Modal"]',
    '[id$="Overlay"]',
    '#modal',
    '[role="dialog"]'
  ].join(',');

  const COMMIT_WORDS = /保存|上書き|登録|記録|送信|更新|確定|作成|追加|完了|開始/;

  function isVisible(element) {
    if (!element || !element.isConnected) return false;
    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    return element.getClientRects().length > 0;
  }

  function containsEditableWork(element) {
    const editable = element.querySelector(
      'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), [contenteditable="true"]'
    );
    if (!editable) return false;

    const actions = Array.from(element.querySelectorAll('button, input[type="button"], input[type="submit"], [role="button"]'));
    return actions.some(action => COMMIT_WORDS.test(
      String(action.textContent || action.value || action.getAttribute('aria-label') || '').trim()
    ));
  }

  function shouldConfirmAppExit() {
    if (window.appExitGuardActive === true) return true;

    if (ACTIVE_EDIT_SELECTORS.some(selector => {
      const element = document.querySelector(selector);
      return isVisible(element);
    })) {
      return true;
    }

    return Array.from(document.querySelectorAll(DIALOG_SELECTORS))
      .some(element => isVisible(element) && containsEditableWork(element));
  }

  window.shouldConfirmAppExit = shouldConfirmAppExit;
  window.setAppExitGuardActive = function (active) {
    window.appExitGuardActive = !!active;
  };

  window.addEventListener('beforeunload', function (event) {
    if (window.__pmSuppressExitGuard) return;
    if (!shouldConfirmAppExit()) return;
    event.preventDefault();
    event.returnValue = '';
  });

  function performLogout() {
    window.__pmLoggingOut = true;
    window.__pmSuppressExitGuard = true;
    try {
      if (window._workerCacheLoginRetryTimer) {
        clearTimeout(window._workerCacheLoginRetryTimer);
        window._workerCacheLoginRetryTimer = null;
      }
      if (window._adminCacheLoginRetryTimer) {
        clearTimeout(window._adminCacheLoginRetryTimer);
        window._adminCacheLoginRetryTimer = null;
      }
      if (window._scheduleCacheLoginRetryTimer) {
        clearTimeout(window._scheduleCacheLoginRetryTimer);
        window._scheduleCacheLoginRetryTimer = null;
      }
    } catch (e) {}
    try {
      if (typeof window.clearPhotoGrowthDraft_ === 'function') window.clearPhotoGrowthDraft_();
    } catch (e) {}
    try {
      if (window.PassionMapSupabaseBridge && typeof window.PassionMapSupabaseBridge.clearSession === 'function') {
        window.PassionMapSupabaseBridge.clearSession();
      }
    } catch (e) {}
    let savedLoginHistory = null;
    try {
      savedLoginHistory = localStorage.getItem('passionMapLoginHistory');
      if (!savedLoginHistory && localStorage.getItem('passionMapUserPw')) {
        savedLoginHistory = JSON.stringify({
          v: 1,
          lastMethod: 'password',
          lastAt: Date.now(),
          counts: { google: 0, line: 0, password: 1 }
        });
      }
    } catch (e) {}
    try { localStorage.clear(); } catch (e) {}
    try {
      if (savedLoginHistory) localStorage.setItem('passionMapLoginHistory', savedLoginHistory);
    } catch (e) {}
    try { sessionStorage.clear(); } catch (e) {}
    ['loginId', 'loginPw', 'loginUserId', 'loginPassword'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const loginScreen = document.getElementById('loginScreen');
    if (loginScreen) {
      loginScreen.style.display = 'flex';
      try { document.documentElement.classList.remove('worker-has-session'); } catch (e) {}
    }
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('logout', String(Date.now()));
      url.hash = '';
      window.location.replace(url.pathname + url.search);
    } catch (e) {
      window.location.reload();
    }
  }

  window.passionMapPerformLogout = performLogout;
})();

window.forceUpdateApp = function () {
  if (confirm('最新のシステムデータに更新（再読込）しますか？\n※Cloudflareの更新を即座に反映します。')) {
    if ('caches' in window) {
      caches.keys().then(function (names) {
        names.forEach(function (name) { caches.delete(name); });
      });
    }
    window.location.href = window.location.pathname + '?v=' + new Date().getTime();
  }
};
