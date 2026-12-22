(function (global) {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined' || global.JMGuideApkUpdater) return;

  var APK_PATH = 'downloads/jounetsu-jmguide.apk';
  var JMGUIDE_CANONICAL_URL = 'https://jounetsu-map.pages.dev/jmguide';
  var DISMISS_BANNER_KEY = 'jgDismissedUpdateVersion';

  var currentState_ = null;
  var checkPromise_ = null;
  var deferredPrompt_ = null;
  var portalBound_ = false;
  var modalBound_ = false;
  var currentGuideTab_ = '';
  var nativeDownloadState_ = 'idle';
  var nativeFallbackTimer_ = null;
  var nativeResetTimer_ = null;
  var nativeDismissTimer_ = null;
  var activeDownloadTarget_ = null;

  function esc_(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function installedInfo_() {
    var dl = global.PassionMapAndroidDownload;
    var inApp = !!(dl || global.PassionMapAndroidAuth || global.PassionMapAndroidGallery);
    var versionCode = 0;
    var versionName = '';
    if (dl && typeof dl.getAppVersionCode === 'function') {
      try { versionCode = Number(dl.getAppVersionCode()) || 0; } catch (e) {}
    }
    if (dl && typeof dl.getAppVersionName === 'function') {
      try { versionName = String(dl.getAppVersionName() || '').trim(); } catch (e2) {}
    }
    return { inAndroidApp: inApp, versionCode: versionCode, versionName: versionName };
  }

  function isJMGuideApp_() {
    if (!installedInfo_().inAndroidApp) return false;
    if (global.JMGuideNative || global.JGuideNative) return true;
    if (global.PassionMapAndroidGallery || global.PassionMapAndroidLocation) return false;
    var path = String((location.pathname || '')).toLowerCase();
    return path.indexOf('jmguide') >= 0 || path.indexOf('jguide') >= 0 || path.indexOf('pguide') >= 0;
  }

  function isMapApp_() {
    return installedInfo_().inAndroidApp && !isJMGuideApp_();
  }

  function isOnGuidePage_() {
    var path = String((location.pathname || '')).toLowerCase();
    return path.indexOf('jmguide') >= 0 || path.indexOf('jguide') >= 0 || path.indexOf('pguide') >= 0;
  }

  function isStandalonePwa_() {
    try {
      if (global.matchMedia && global.matchMedia('(display-mode: standalone)').matches) return true;
    } catch (e) {}
    return global.navigator.standalone === true;
  }

  function getPlatform() {
    var ua = String((navigator && navigator.userAgent) || '');
    var platform = String((navigator && navigator.platform) || '');
    var touchPoints = (navigator && navigator.maxTouchPoints) || 0;
    var inst = installedInfo_();
    var isIos = /iPhone|iPad|iPod/i.test(ua) || (platform === 'MacIntel' && touchPoints > 1);
    var isAndroid = /Android/i.test(ua);
    var isLineInApp = /Line\//i.test(ua);
    var isIosSafari = isIos && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|Line\//i.test(ua);
    var isJMGuideApp = isJMGuideApp_();
    var isMapApp = isMapApp_();
    var isStandalonePwa = !inst.inAndroidApp && isStandalonePwa_();

    var os = isAndroid ? 'android' : (isIos ? 'ios' : 'desktop');
    var mode = 'browser';
    if (isJMGuideApp) mode = 'jmguide-apk';
    else if (isMapApp) mode = 'map-apk';
    else if (isStandalonePwa) mode = 'pwa';

    return {
      inAndroidApp: inst.inAndroidApp,
      isJMGuideApp: isJMGuideApp,
      isMapApp: isMapApp,
      isStandalonePwa: isStandalonePwa,
      isAndroid: isAndroid,
      isIos: isIos,
      isIosSafari: isIosSafari,
      isLineInApp: isLineInApp,
      os: os,
      mode: mode,
      versionCode: inst.versionCode,
      versionName: inst.versionName
    };
  }

  function isNewer_(installed, latest) {
    if (!installed || !isJMGuideApp_() || !latest) return false;
    var latestCode = Number(latest.versionCode) || 0;
    if (installed.versionCode > 0 && latestCode > 0) return latestCode > installed.versionCode;
    return !!(latest.versionName && installed.versionName && String(latest.versionName) !== String(installed.versionName));
  }

  function absApkUrl_(latest) {
    var rel = (latest && latest.apkUrl) || APK_PATH;
    try { return new URL(rel, location.href).href; } catch (e) { return rel; }
  }

  function absJmguideUrl_() {
    try {
      if (location.hostname === 'jounetsu-map.pages.dev') return JMGUIDE_CANONICAL_URL;
      return new URL('jmguide.html', location.href).href;
    } catch (e) {
      return JMGUIDE_CANONICAL_URL;
    }
  }

  function canPromptPwa() {
    return !!deferredPrompt_;
  }

  function promptPwaInstall() {
    if (!deferredPrompt_) return Promise.resolve('unavailable');
    var prompt = deferredPrompt_;
    deferredPrompt_ = null;
    try {
      var res = prompt.prompt();
      return Promise.resolve(res)
        .then(function () { return prompt.userChoice; })
        .then(function (choice) {
          var outcome = (choice && choice.outcome === 'accepted') ? 'accepted' : 'dismissed';
          try { global.dispatchEvent(new CustomEvent('jg:pwa-install-result', { detail: { outcome: outcome } })); } catch (e) {}
          syncPortalCard_();
          return outcome;
        })
        .catch(function () {
          syncPortalCard_();
          return 'dismissed';
        });
    } catch (e) {
      syncPortalCard_();
      return Promise.resolve('unavailable');
    }
  }

  function copyOrShareLink(customUrl) {
    var url = customUrl || absJmguideUrl_();
    var title = 'JMGuide - 情熱MAP 現場ガイド';
    var text = '作業ログ・圃場マップ・農機点検・在庫を片手で管理できる現場向けアプリです。';
    var native = global.JMGuideNative || global.JGuideNative;
    if (native && typeof native.shareLink === 'function') {
      try {
        native.shareLink(title, text, url);
        return Promise.resolve({ method: 'share', ok: true, url: url });
      } catch (e) {}
    }
    if (navigator && typeof navigator.share === 'function') {
      return navigator.share({
        title: title,
        text: text,
        url: url
      }).then(function () {
        return { method: 'share', ok: true, url: url };
      }).catch(function (err) {
        if (err && err.name === 'AbortError') return { method: 'share', ok: false, aborted: true, url: url };
        return copyText_(url);
      });
    }
    return copyText_(url);
  }

  function copyText_(text) {
    if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(function () {
        return { method: 'copy', ok: true, url: text };
      }).catch(function () {
        return fallbackCopy_(text);
      });
    }
    return Promise.resolve(fallbackCopy_(text));
  }

  function fallbackCopy_(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return { method: 'copy', ok: !!ok, url: text };
    } catch (e) {
      return { method: 'copy', ok: false, url: text };
    }
  }

  function notify_(msg, isError) {
    if (typeof global.showAppShareToast_ === 'function') {
      global.showAppShareToast_(msg, !!isError);
      return;
    }
    var toast = document.getElementById('pgToast');
    if (toast) {
      toast.textContent = msg;
      toast.classList.add('is-on');
      clearTimeout(notify_._t);
      notify_._t = setTimeout(function () { toast.classList.remove('is-on'); }, 3200);
    }
  }

  function clearNativeTimers_() {
    if (nativeFallbackTimer_) { clearTimeout(nativeFallbackTimer_); nativeFallbackTimer_ = null; }
    if (nativeResetTimer_) { clearTimeout(nativeResetTimer_); nativeResetTimer_ = null; }
    if (nativeDismissTimer_) { clearTimeout(nativeDismissTimer_); nativeDismissTimer_ = null; }
  }

  function openExternalFallback_(abs) {
    var dl = global.PassionMapAndroidDownload;
    if (dl && typeof dl.openExternalUrl === 'function') {
      dl.openExternalUrl(abs);
      return true;
    }
    if (global.PassionMapAndroidAuth && typeof global.PassionMapAndroidAuth.openGoogleAuth === 'function' && abs.indexOf('https://jounetsu-map.pages.dev/') === 0) {
      global.PassionMapAndroidAuth.openGoogleAuth(abs);
      return true;
    }
    return false;
  }

  function triggerBrowserDownload_(abs, fileName) {
    try {
      var a = document.createElement('a');
      a.href = abs;
      if (fileName) a.setAttribute('download', fileName);
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (e) {
      location.href = abs;
    }
  }

  function updateDownloadUi_(state, msg, isError) {
    var banner = document.getElementById('jgApkUpdateBanner');
    if (banner) {
      var statusEl = document.getElementById('jgApkBannerStatus');
      var updateBtn = banner.querySelector('.jg-ub-btn');
      if (statusEl) {
        statusEl.textContent = msg || '';
        statusEl.style.display = msg ? 'block' : 'none';
        statusEl.style.color = isError ? '#ffb4ab' : '#9bf2be';
      }
      if (updateBtn) {
        if (state === 'pending') {
          updateBtn.disabled = true;
          updateBtn.textContent = 'ダウンロード準備中…';
        } else if (state === 'downloading') {
          updateBtn.disabled = true;
          updateBtn.textContent = 'ダウンロード中…';
        } else if (state === 'completed') {
          updateBtn.disabled = true;
          updateBtn.textContent = 'インストール画面を表示中…';
        } else {
          updateBtn.disabled = false;
          updateBtn.textContent = '今すぐ更新';
        }
      }
    }
    var note = document.getElementById('jmguideApkInstallNote');
    var primaryBtn = document.getElementById('btnJmguideApkDownload');
    var primaryLbl = document.getElementById('btnJmguideApkDownloadLabel');
    if (note && msg) {
      note.hidden = false;
      note.textContent = msg;
    }
    if (primaryBtn && primaryLbl && isJMGuideApp_() && currentState_ && currentState_.hasUpdate) {
      var ver = String((currentState_.latest && currentState_.latest.versionName) || '').trim();
      if (state === 'pending') {
        primaryBtn.setAttribute('aria-busy', 'true');
        primaryLbl.textContent = 'ダウンロード準備中…';
      } else if (state === 'downloading') {
        primaryBtn.setAttribute('aria-busy', 'true');
        primaryLbl.textContent = 'ダウンロード中…';
      } else if (state === 'completed') {
        primaryBtn.removeAttribute('aria-busy');
        primaryLbl.textContent = 'インストール画面を開いています…';
      } else {
        primaryBtn.removeAttribute('aria-busy');
        primaryLbl.textContent = ver ? ('JMGuide を更新 (v' + ver + ')') : 'JMGuide を更新';
      }
    }
  }

  function startDownload(latest) {
    var src = latest || (currentState_ && currentState_.latest) || {};
    var abs = absApkUrl_(src);
    var fileName = src.fileName || 'jounetsu-jmguide.apk';
    var dl = global.PassionMapAndroidDownload;
    activeDownloadTarget_ = { abs: abs, fileName: fileName };

    if (isMapApp_()) {
      if (openExternalFallback_(abs)) {
        return 'external';
      }
      triggerBrowserDownload_(abs, fileName);
      return 'browser';
    }

    if (isJMGuideApp_()) {
      if (dl && typeof dl.downloadApk === 'function') {
        clearNativeTimers_();
        nativeDownloadState_ = 'pending';
        dl.downloadApk(abs, fileName);
        nativeFallbackTimer_ = setTimeout(function () {
          nativeFallbackTimer_ = null;
          if (nativeDownloadState_ !== 'pending') return;
          nativeDownloadState_ = 'idle';
          var opened = openExternalFallback_(abs);
          if (!opened) triggerBrowserDownload_(abs, fileName);
          var fallbackMsg = 'ブラウザでダウンロードを開きました';
          updateDownloadUi_('idle', fallbackMsg, false);
          notify_(fallbackMsg, false);
          try {
            global.dispatchEvent(new CustomEvent('jg:native-download-state', { detail: { state: 'fallback' } }));
          } catch (e) {}
        }, 1800);
        return 'native';
      }
      if (openExternalFallback_(abs)) {
        return 'external';
      }
      triggerBrowserDownload_(abs, fileName);
      return 'browser';
    }

    triggerBrowserDownload_(abs, fileName);
    return 'browser';
  }

  function isBannerDismissed_(ver) {
    if (!ver) return false;
    try { return sessionStorage.getItem(DISMISS_BANNER_KEY) === String(ver); } catch (e) { return false; }
  }

  function dismissBanner_(ver) {
    if (ver) {
      try { sessionStorage.setItem(DISMISS_BANNER_KEY, String(ver)); } catch (e) {}
    }
    var el = document.getElementById('jgApkUpdateBanner');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function ensureBannerStyle_() {
    if (document.getElementById('jgApkBannerStyle')) return;
    var style = document.createElement('style');
    style.id = 'jgApkBannerStyle';
    style.textContent =
      '#jgApkUpdateBanner{position:fixed;top:calc(10px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:2147483640;width:calc(100% - 24px);max-width:460px;background:rgba(14,24,18,0.96);color:#f1f6f3;border:1px solid rgba(61,220,132,0.55);border-radius:16px;padding:13px 14px;font-family:"Hiragino Sans","Yu Gothic UI","Segoe UI",sans-serif;box-sizing:border-box;box-shadow:0 12px 32px rgba(0,0,0,0.48);backdrop-filter:blur(12px);}' +
      '#jgApkUpdateBanner .jg-ub-head{display:flex;align-items:center;gap:8px;margin-bottom:5px;}' +
      '#jgApkUpdateBanner .jg-ub-pill{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;background:rgba(61,220,132,0.16);border:1px solid rgba(61,220,132,0.4);color:#3ddc84;font-size:11px;font-weight:700;white-space:nowrap;}' +
      '#jgApkUpdateBanner .jg-ub-title{flex:1;min-width:0;font-size:14px;font-weight:800;}' +
      '#jgApkUpdateBanner .jg-ub-close{border:0;background:rgba(255,255,255,0.08);color:#c3d0c8;width:28px;height:28px;border-radius:50%;font-size:16px;line-height:1;cursor:pointer;flex-shrink:0;}' +
      '#jgApkUpdateBanner .jg-ub-notes{font-size:12px;line-height:1.5;color:#b8c7be;margin-bottom:8px;}' +
      '#jgApkUpdateBanner .jg-ub-status{display:none;font-size:11px;line-height:1.45;color:#9bf2be;margin-bottom:8px;}' +
      '#jgApkUpdateBanner .jg-ub-actions{display:flex;gap:8px;}' +
      '#jgApkUpdateBanner .jg-ub-btn{flex:1;border:0;border-radius:10px;padding:10px 12px;background:#1fa85c;color:#fff;font-size:13px;font-weight:800;cursor:pointer;}' +
      '#jgApkUpdateBanner .jg-ub-btn:disabled{opacity:0.72;cursor:default;}' +
      '#jgApkUpdateBanner .jg-ub-later{border:1px solid rgba(154,196,170,0.28);border-radius:10px;padding:10px 12px;background:transparent;color:#c3d0c8;font-size:13px;font-weight:700;cursor:pointer;}';
    document.head.appendChild(style);
  }

  function renderBanner_(state) {
    if (!state || !state.hasUpdate) return;
    var latest = state.latest || {};
    var ver = String(latest.versionName || '').trim();
    if (isBannerDismissed_(ver)) return;
    if (document.getElementById('jgApkUpdateBanner')) return;
    ensureBannerStyle_();

    var installedVer = (state.installed && state.installed.versionName) ? String(state.installed.versionName) : '';
    var pillText = (installedVer && ver) ? ('v' + installedVer + ' → v' + ver) : (ver ? ('v' + ver) : '更新あり');

    var banner = document.createElement('div');
    banner.id = 'jgApkUpdateBanner';
    banner.setAttribute('role', 'alert');

    var head = document.createElement('div');
    head.className = 'jg-ub-head';

    var pill = document.createElement('span');
    pill.className = 'jg-ub-pill';
    pill.textContent = pillText;

    var title = document.createElement('div');
    title.className = 'jg-ub-title';
    title.textContent = 'JMGuide の最新版があります';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'jg-ub-close';
    closeBtn.setAttribute('aria-label', '閉じる');
    closeBtn.textContent = '×';
    closeBtn.onclick = function () { dismissBanner_(ver); };

    head.appendChild(pill);
    head.appendChild(title);
    head.appendChild(closeBtn);

    var notes = document.createElement('div');
    notes.className = 'jg-ub-notes';
    notes.textContent = String(latest.notes || '最新の改善と不具合修正が含まれています。');

    var statusEl = document.createElement('div');
    statusEl.id = 'jgApkBannerStatus';
    statusEl.className = 'jg-ub-status';

    var actions = document.createElement('div');
    actions.className = 'jg-ub-actions';

    var updateBtn = document.createElement('button');
    updateBtn.type = 'button';
    updateBtn.className = 'jg-ub-btn';
    updateBtn.textContent = '今すぐ更新';
    updateBtn.onclick = function () {
      var mode = startDownload(latest);
      if (mode === 'native') {
        updateDownloadUi_('pending', 'ダウンロードを開始しています…', false);
      } else if (mode === 'external') {
        updateDownloadUi_('idle', 'ブラウザでダウンロードを開きました', false);
      } else {
        updateDownloadUi_('idle', 'ダウンロード後、通知をタップしてインストールしてください', false);
      }
    };

    var laterBtn = document.createElement('button');
    laterBtn.type = 'button';
    laterBtn.className = 'jg-ub-later';
    laterBtn.textContent = 'あとで';
    laterBtn.onclick = function () { dismissBanner_(ver); };

    actions.appendChild(updateBtn);
    actions.appendChild(laterBtn);

    banner.appendChild(head);
    banner.appendChild(notes);
    banner.appendChild(statusEl);
    banner.appendChild(actions);
    document.body.appendChild(banner);
  }

  function defaultGuideTab_() {
    var pf = getPlatform();
    if (pf.isIos) return 'ios';
    if (pf.isAndroid) return 'android';
    return 'pwa';
  }

  function buildInstallGuideHtml(activeTab) {
    var pf = getPlatform();
    var latest = (currentState_ && currentState_.latest) || {};
    var ver = String(latest.versionName || '1.1');
    var tab = activeTab || defaultGuideTab_();
    if (tab !== 'android' && tab !== 'ios' && tab !== 'pwa') tab = defaultGuideTab_();
    var url = absJmguideUrl_();
    var canPwa = canPromptPwa();

    var html = '<div class="jg-guide-wrap" data-jg-guide-root="1">';
    html += '<div class="jg-guide-tabs" role="tablist">';
    html += '<button type="button" role="tab" aria-selected="' + (tab === 'android' ? 'true' : 'false') + '" class="jg-guide-tab' + (tab === 'android' ? ' is-on' : '') + '" data-jg-guide-tab="android">Android (APK)</button>';
    html += '<button type="button" role="tab" aria-selected="' + (tab === 'ios' ? 'true' : 'false') + '" class="jg-guide-tab' + (tab === 'ios' ? ' is-on' : '') + '" data-jg-guide-tab="ios">iPhone・iPad</button>';
    html += '<button type="button" role="tab" aria-selected="' + (tab === 'pwa' ? 'true' : 'false') + '" class="jg-guide-tab' + (tab === 'pwa' ? ' is-on' : '') + '" data-jg-guide-tab="pwa">ブラウザ追加</button>';
    html += '</div>';

    if (tab === 'android') {
      html += '<div class="jg-guide-panel">';
      html += '<p class="jg-guide-lead">Android端末では専用アプリ（v' + esc_(ver) + '）としてインストールすると、通知やGoogleログイン連携も含めて快適に利用できます。</p>';
      if (pf.isMapApp) {
        html += '<div class="jg-guide-tip">情熱MAPアプリ内のため、ブラウザが起動してダウンロードを開始します。</div>';
      }
      html += '<button type="button" class="jg-guide-btn is-primary" data-jg-guide-action="download-apk" style="margin-bottom:12px;">APK をダウンロード (v' + esc_(ver) + ')</button>';
      html += '<ol class="jg-guide-steps">';
      html += '<li><span class="jg-step-num">1</span><div><b>完了通知をタップ</b><small>通知バー（または「ダウンロード」フォルダ）のファイルを開きます。</small></div></li>';
      html += '<li><span class="jg-step-num">2</span><div><b>許可してインストール（初回のみ）</b><small>「設定」→「この提供元のアプリを許可」をオンにしてから「インストール」を押します。</small></div></li>';
      html += '</ol>';
      if (!isOnGuidePage_()) {
        html += '<button type="button" class="jg-guide-btn is-sub" data-jg-guide-action="open-web">インストールせず Web版を開く</button>';
      }
      html += '</div>';
    } else if (tab === 'ios') {
      html += '<div class="jg-guide-panel">';
      if (pf.isLineInApp) {
        html += '<div class="jg-guide-warn">LINE内ブラウザではホーム画面に追加できません。右下のメニューから <b>「Safariで開く」</b> を選んでください。</div>';
      }
      html += '<p class="jg-guide-lead">iPhone / iPad では <b>Safari</b> の「ホーム画面に追加」で、アプリのように全画面起動できます。</p>';
      html += '<ol class="jg-guide-steps">';
      html += '<li><span class="jg-step-num">1</span><div><b>Safari で開く</b><small>JMGuide ページを Safari で表示します。</small></div></li>';
      html += '<li><span class="jg-step-num">2</span><div><b>共有ボタン（□↑）をタップ</b><small>画面下部（iPadは右上）の四角と上矢印のアイコンを押します。</small></div></li>';
      html += '<li><span class="jg-step-num">3</span><div><b>「ホーム画面に追加」を選択</b><small>メニューから「ホーム画面に追加」→「追加」を押すと完了です。</small></div></li>';
      html += '</ol>';
      if (!isOnGuidePage_()) {
        html += '<button type="button" class="jg-guide-btn is-primary" data-jg-guide-action="open-web">JMGuide を開く</button>';
      }
      html += '<button type="button" class="jg-guide-btn is-sub" data-jg-guide-action="copy-url">URL をコピーして Safari に貼る</button>';
      html += '<div class="jg-guide-url">' + esc_(url) + '</div>';
      html += '</div>';
    } else {
      html += '<div class="jg-guide-panel">';
      html += '<p class="jg-guide-lead">Chrome や PC ブラウザからも、APK 不要でホーム画面／デスクトップへ追加できます。</p>';
      if (canPwa) {
        html += '<button type="button" class="jg-guide-btn is-primary" data-jg-guide-action="prompt-pwa" style="margin-bottom:12px;">ワンタップでホーム画面に追加</button>';
      }
      html += '<ol class="jg-guide-steps">';
      html += '<li><span class="jg-step-num">1</span><div><b>メニュー（︙）を開く</b><small>ブラウザ右上のメニューを開きます。</small></div></li>';
      html += '<li><span class="jg-step-num">2</span><div><b>「アプリをインストール」を選択</b><small>または「ホーム画面に追加」を選ぶとアイコンが作成されます。</small></div></li>';
      html += '</ol>';
      if (!canPwa && !isOnGuidePage_()) {
        html += '<button type="button" class="jg-guide-btn is-primary" data-jg-guide-action="open-web">JMGuide を開く</button>';
      }
      html += '<button type="button" class="jg-guide-btn is-sub" data-jg-guide-action="copy-url">スマホ用に URL をコピー / 共有</button>';
      html += '<div class="jg-guide-url">' + esc_(url) + '</div>';
      html += '</div>';
    }

    html += '</div>';
    return html;
  }

  function handleGuideAction_(action) {
    var latest = (currentState_ && currentState_.latest) || { apkUrl: APK_PATH, fileName: 'jounetsu-jmguide.apk' };
    if (action === 'download-apk') {
      var mode = startDownload(latest);
      if (mode === 'native') {
        updateDownloadUi_('pending', 'ダウンロードを開始しています…', false);
      } else if (mode === 'external') {
        var extMsg = 'ブラウザでダウンロードを開きました';
        var noteExt = document.getElementById('jmguideApkInstallNote');
        if (noteExt) { noteExt.hidden = false; noteExt.textContent = extMsg; }
        notify_(extMsg);
      } else {
        var brMsg = 'ダウンロード後、通知をタップしてインストールしてください';
        var noteBr = document.getElementById('jmguideApkInstallNote');
        if (noteBr) { noteBr.hidden = false; noteBr.textContent = brMsg; }
        notify_(brMsg);
      }
      return;
    }
    if (action === 'prompt-pwa') {
      promptPwaInstall().then(function (outcome) {
        if (outcome === 'accepted') {
          notify_('JMGuide をホーム画面に追加しました');
          closeInstallModal();
        } else if (outcome === 'unavailable') {
          notify_('ブラウザのメニューから「ホーム画面に追加」を選んでください');
        }
      });
      return;
    }
    if (action === 'open-web') {
      location.href = 'jmguide.html';
      return;
    }
    if (action === 'copy-url') {
      copyOrShareLink(absJmguideUrl_()).then(function (res) {
        if (res && res.aborted) return;
        if (res && res.ok) {
          notify_(res.method === 'share' ? 'JMGuide のリンクを共有しました' : 'JMGuide の URL をコピーしました');
        } else {
          notify_('URL をコピーできませんでした', true);
        }
      });
    }
  }

  function bindGuideContainer_(root, rerender) {
    if (!root || root.getAttribute('data-jg-guide-bound') === '1') return;
    root.setAttribute('data-jg-guide-bound', '1');
    root.addEventListener('click', function (ev) {
      var tabBtn = ev.target.closest('[data-jg-guide-tab]');
      if (tabBtn) {
        var nextTab = tabBtn.getAttribute('data-jg-guide-tab');
        currentGuideTab_ = nextTab;
        if (typeof rerender === 'function') rerender(nextTab);
        return;
      }
      var actBtn = ev.target.closest('[data-jg-guide-action]');
      if (actBtn) {
        handleGuideAction_(actBtn.getAttribute('data-jg-guide-action'));
      }
    });
  }

  function renderInstallModalContent_(tab) {
    var body = document.getElementById('jmguideInstallModalBody');
    if (!body) return;
    currentGuideTab_ = tab || defaultGuideTab_();
    body.innerHTML = buildInstallGuideHtml(currentGuideTab_);
    var root = body.querySelector('[data-jg-guide-root]');
    bindGuideContainer_(root, renderInstallModalContent_);
  }

  function openInstallModal(tab) {
    var modal = document.getElementById('jmguideInstallModal');
    if (!modal) return false;
    renderInstallModalContent_(tab || defaultGuideTab_());
    modal.classList.add('is-open');
    bindInstallModal_();
    return true;
  }

  function closeInstallModal() {
    var modal = document.getElementById('jmguideInstallModal');
    if (modal) modal.classList.remove('is-open');
  }

  function bindInstallModal_() {
    if (modalBound_) return;
    var modal = document.getElementById('jmguideInstallModal');
    if (!modal) return;
    modalBound_ = true;
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) closeInstallModal();
    });
    var closeBtn = document.getElementById('jmguideInstallModalClose');
    if (closeBtn) closeBtn.addEventListener('click', closeInstallModal);
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && modal.classList.contains('is-open')) {
        closeInstallModal();
      }
    });
  }

  function isPortalLoggedIn_() {
    try {
      var uid = String(localStorage.getItem('passionMapUserId') || '').trim();
      if (!uid) return false;
      if (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.getSession === 'function') {
        var bs = global.PassionMapSupabaseBridge.getSession();
        if (bs && bs.access_token) return true;
      }
      var raw = localStorage.getItem('passionMapSupabaseSession');
      if (!raw) return false;
      var parsed = JSON.parse(raw);
      return !!(parsed && parsed.access_token);
    } catch (e) {
      return false;
    }
  }

  function openAppWithSso() {
    if (!isPortalLoggedIn_()) {
      return Promise.reject(new Error('先に総合案内所へログインしてください'));
    }
    if (typeof global.callGAS !== 'function') {
      return Promise.reject(new Error('認証モジュールが読み込まれていません'));
    }
    var orgSlug = '';
    try {
      if (global.PassionMapOrg && typeof global.PassionMapOrg.getCurrentOrgSlug === 'function') {
        orgSlug = String(global.PassionMapOrg.getCurrentOrgSlug() || '').trim();
      }
      if (!orgSlug) orgSlug = String(localStorage.getItem('passionMapOrgId') || '').trim();
    } catch (e) {}
    return global.callGAS('createAppHandoff', { orgId: orgSlug }).then(function (res) {
      if (!res || !res.success || !res.code) {
        throw new Error((res && res.message) || 'ログイン引き継ぎコードを発行できませんでした');
      }
      var handoffRel = 'app-google-auth.html?mode=handoff&code='
        + encodeURIComponent(String(res.code))
        + '&return_scheme=jounetsumapguide';
      var handoffUrl = handoffRel;
      try { handoffUrl = new URL(handoffRel, location.href).href; } catch (e) {}
      if (isMapApp_()) {
        if (!openExternalFallback_(handoffUrl)) {
          location.href = handoffUrl;
        }
        return { mode: 'external', url: handoffUrl };
      }
      location.href = handoffUrl;
      return { mode: 'browser', url: handoffUrl };
    });
  }

  function handleSsoLaunch_(btnEl, labelEl) {
    if (!btnEl || btnEl.getAttribute('data-sso-busy') === '1') return;
    var prevText = labelEl ? labelEl.textContent : '';
    btnEl.setAttribute('data-sso-busy', '1');
    if (typeof btnEl.disabled === 'boolean') btnEl.disabled = true;
    if (labelEl) labelEl.textContent = '引き継ぎ準備中…';
    openAppWithSso().then(function (r) {
      notify_(r && r.mode === 'external'
        ? 'ブラウザ経由でJMGuideアプリを起動します'
        : 'JMGuideアプリを起動します');
    }).catch(function (err) {
      notify_((err && err.message) || 'ログイン引き継ぎに失敗しました', true);
    }).then(function () {
      setTimeout(function () {
        btnEl.removeAttribute('data-sso-busy');
        if (typeof btnEl.disabled === 'boolean') btnEl.disabled = false;
        if (labelEl && prevText) labelEl.textContent = prevText;
      }, 1500);
    });
  }

  function syncPortalCard_() {
    var box = document.getElementById('jmguideApkInstallBox');
    if (!box) return;
    var pf = getPlatform();
    var latest = (currentState_ && currentState_.latest) || {};
    var hasUpdate = !!(currentState_ && currentState_.hasUpdate);
    var portalLoggedIn = isPortalLoggedIn_();
    var ver = String(latest.versionName || '1.1').trim() || '1.1';
    var badge = document.getElementById('jmguideApkUpdateBadge');
    var primaryBtn = document.getElementById('btnJmguideApkDownload');
    var primaryLbl = document.getElementById('btnJmguideApkDownloadLabel');
    var note = document.getElementById('jmguideApkInstallNote');
    var ssoBtn = document.getElementById('btnJmguideSsoOpen');
    var pwaBtn = document.getElementById('btnJmguidePwaInstall');
    var subApkBtn = document.getElementById('btnJmguideSubApk');
    var webBtn = document.getElementById('btnJmguideOpenWeb');
    var guideBtn = document.getElementById('btnJmguideInstallGuide');
    var checkBtn = document.getElementById('btnJmguideCheckUpdate');
    var shareBtn = document.getElementById('btnJmguideShareLink');

    if (badge) {
      badge.classList.remove('is-ok', 'is-update');
    }
    if (ssoBtn) ssoBtn.hidden = true;
    if (subApkBtn) subApkBtn.hidden = true;

    if (pf.isJMGuideApp && hasUpdate) {
      box.classList.add('is-update');
      if (badge) {
        badge.style.display = 'inline-flex';
        badge.classList.add('is-update');
        badge.textContent = pf.versionName
          ? ('🆕 v' + pf.versionName + ' → v' + ver)
          : ('🆕 v' + ver);
      }
      if (primaryBtn) {
        primaryBtn.setAttribute('href', latest.apkUrl || APK_PATH);
        primaryBtn.setAttribute('download', latest.fileName || 'jounetsu-jmguide.apk');
        primaryBtn.setAttribute('data-jg-primary-mode', 'download-apk');
      }
      if (primaryLbl) primaryLbl.textContent = 'JMGuide を更新 (v' + ver + ')';
      if (note) {
        note.hidden = false;
        note.textContent = latest.notes || '完了後にインストール画面が開きます';
      }
      if (pwaBtn) pwaBtn.hidden = true;
      if (webBtn) { webBtn.hidden = false; webBtn.textContent = '🚀 開く'; }
      if (guideBtn) guideBtn.hidden = true;
      if (checkBtn) checkBtn.hidden = true;
      if (shareBtn) shareBtn.hidden = false;
    } else if (pf.isJMGuideApp) {
      box.classList.remove('is-update');
      if (badge) {
        badge.style.display = 'inline-flex';
        badge.classList.add('is-ok');
        badge.textContent = '✅ 最新版 v' + (pf.versionName || ver);
      }
      if (primaryBtn) {
        primaryBtn.setAttribute('href', 'jmguide.html');
        primaryBtn.removeAttribute('download');
        primaryBtn.setAttribute('data-jg-primary-mode', 'open-web');
      }
      if (primaryLbl) primaryLbl.textContent = 'JMGuide を開く';
      if (note) { note.hidden = true; note.textContent = ''; }
      if (pwaBtn) pwaBtn.hidden = true;
      if (webBtn) webBtn.hidden = true;
      if (guideBtn) guideBtn.hidden = true;
      if (checkBtn) checkBtn.hidden = false;
      if (shareBtn) shareBtn.hidden = false;
    } else if (pf.isMapApp && portalLoggedIn) {
      box.classList.remove('is-update');
      if (badge) {
        badge.style.display = 'inline-flex';
        badge.textContent = 'v' + ver;
      }
      if (primaryBtn) {
        primaryBtn.setAttribute('href', '#');
        primaryBtn.removeAttribute('download');
        primaryBtn.setAttribute('data-jg-primary-mode', 'sso-open');
      }
      if (primaryLbl) primaryLbl.textContent = '🚀 JMGuide アプリを開く（ログイン引き継ぎ）';
      if (note) {
        note.hidden = false;
        note.textContent = '情熱MAPのログイン状態のままJMGuideアプリを起動します';
      }
      if (pwaBtn) pwaBtn.hidden = true;
      if (subApkBtn) subApkBtn.hidden = false;
      if (webBtn) { webBtn.hidden = false; webBtn.textContent = '🌐 Web版'; }
      if (guideBtn) { guideBtn.hidden = false; guideBtn.textContent = '📖 手順'; }
      if (checkBtn) checkBtn.hidden = true;
      if (shareBtn) shareBtn.hidden = true;
    } else if (pf.isMapApp) {
      box.classList.remove('is-update');
      if (badge) {
        badge.style.display = 'inline-flex';
        badge.textContent = 'v' + ver;
      }
      if (primaryBtn) {
        primaryBtn.setAttribute('href', latest.apkUrl || APK_PATH);
        primaryBtn.setAttribute('download', latest.fileName || 'jounetsu-jmguide.apk');
        primaryBtn.setAttribute('data-jg-primary-mode', 'download-apk');
      }
      if (primaryLbl) primaryLbl.textContent = 'JMGuide をインストール (v' + ver + ')';
      if (note) {
        note.hidden = false;
        note.textContent = 'ブラウザが開いてAPKをダウンロードします';
      }
      if (pwaBtn) pwaBtn.hidden = true;
      if (webBtn) { webBtn.hidden = false; webBtn.textContent = '🚀 Web版'; }
      if (guideBtn) { guideBtn.hidden = false; guideBtn.textContent = '📖 導入手順'; }
      if (checkBtn) checkBtn.hidden = true;
      if (shareBtn) shareBtn.hidden = false;
    } else if (pf.isAndroid) {
      box.classList.remove('is-update');
      if (badge) {
        badge.style.display = 'inline-flex';
        badge.textContent = 'v' + ver;
      }
      if (primaryBtn) {
        primaryBtn.setAttribute('href', latest.apkUrl || APK_PATH);
        primaryBtn.setAttribute('download', latest.fileName || 'jounetsu-jmguide.apk');
        primaryBtn.setAttribute('data-jg-primary-mode', 'download-apk');
      }
      if (primaryLbl) primaryLbl.textContent = 'JMGuide をインストール (v' + ver + ')';
      if (note) {
        note.hidden = false;
        note.textContent = 'ダウンロード後、通知をタップしてインストール';
      }
      if (ssoBtn) ssoBtn.hidden = !portalLoggedIn;
      if (pwaBtn) pwaBtn.hidden = !canPromptPwa();
      if (webBtn) { webBtn.hidden = false; webBtn.textContent = '🚀 Web版'; }
      if (guideBtn) { guideBtn.hidden = false; guideBtn.textContent = '📖 導入手順'; }
      if (checkBtn) checkBtn.hidden = true;
      if (shareBtn) shareBtn.hidden = false;
    } else if (pf.isIos) {
      box.classList.remove('is-update');
      if (badge) badge.style.display = 'none';
      if (primaryBtn) {
        primaryBtn.setAttribute('href', 'jmguide.html');
        primaryBtn.removeAttribute('download');
        primaryBtn.setAttribute('data-jg-primary-mode', 'open-web');
      }
      if (primaryLbl) primaryLbl.textContent = 'JMGuide を開く';
      if (note) {
        note.hidden = false;
        note.textContent = pf.isLineInApp
          ? '右下メニューから「Safariで開く」→ ホーム画面に追加'
          : 'Safariの共有（□↑）→「ホーム画面に追加」でアプリ化';
      }
      if (pwaBtn) pwaBtn.hidden = true;
      if (webBtn) webBtn.hidden = true;
      if (guideBtn) { guideBtn.hidden = false; guideBtn.textContent = '📖 導入手順'; }
      if (checkBtn) checkBtn.hidden = true;
      if (shareBtn) shareBtn.hidden = false;
    } else {
      box.classList.remove('is-update');
      if (badge) badge.style.display = 'none';
      if (primaryBtn) {
        primaryBtn.setAttribute('href', 'jmguide.html');
        primaryBtn.removeAttribute('download');
        primaryBtn.setAttribute('data-jg-primary-mode', 'open-web');
      }
      if (primaryLbl) primaryLbl.textContent = 'JMGuide を開く';
      if (note) { note.hidden = true; note.textContent = ''; }
      if (pwaBtn) pwaBtn.hidden = !canPromptPwa();
      if (webBtn) webBtn.hidden = true;
      if (guideBtn) { guideBtn.hidden = false; guideBtn.textContent = '📖 導入手順'; }
      if (checkBtn) checkBtn.hidden = true;
      if (shareBtn) shareBtn.hidden = false;
    }
  }

  function bindPortalButton_() {
    if (portalBound_) return;
    var box = document.getElementById('jmguideApkInstallBox');
    if (!box) return;
    portalBound_ = true;

    var link = document.getElementById('btnJmguideApkDownload');
    var linkLbl = document.getElementById('btnJmguideApkDownloadLabel');
    if (link) {
      link.addEventListener('click', function (e) {
        var modeAttr = link.getAttribute('data-jg-primary-mode');
        if (modeAttr === 'open-web') return;
        e.preventDefault();
        if (modeAttr === 'sso-open') {
          handleSsoLaunch_(link, linkLbl);
          return;
        }
        handleGuideAction_('download-apk');
      });
    }

    var ssoBtn = document.getElementById('btnJmguideSsoOpen');
    if (ssoBtn) {
      ssoBtn.addEventListener('click', function () {
        handleSsoLaunch_(ssoBtn, ssoBtn);
      });
    }

    var subApkBtn = document.getElementById('btnJmguideSubApk');
    if (subApkBtn) {
      subApkBtn.addEventListener('click', function () {
        handleGuideAction_('download-apk');
      });
    }

    var pwaBtn = document.getElementById('btnJmguidePwaInstall');
    if (pwaBtn) {
      pwaBtn.addEventListener('click', function () {
        handleGuideAction_('prompt-pwa');
      });
    }

    var guideBtn = document.getElementById('btnJmguideInstallGuide');
    if (guideBtn) {
      guideBtn.addEventListener('click', function () {
        openInstallModal();
      });
    }

    var checkBtn = document.getElementById('btnJmguideCheckUpdate');
    if (checkBtn) {
      checkBtn.addEventListener('click', function () {
        checkBtn.disabled = true;
        notify_('最新バージョンを確認中…');
        checkForUpdate({ forceBanner: true }).then(function (st) {
          checkBtn.disabled = false;
          if (!st) {
            notify_('確認できませんでした', true);
          } else if (st.hasUpdate) {
            notify_('最新版 v' + (st.latest.versionName || '') + ' が見つかりました');
          } else {
            notify_('最新版 (v' + (st.installed.versionName || st.latest.versionName || '') + ') を利用中です');
          }
        });
      });
    }

    var shareBtn = document.getElementById('btnJmguideShareLink');
    if (shareBtn) {
      shareBtn.addEventListener('click', function () {
        handleGuideAction_('copy-url');
      });
    }

    bindInstallModal_();
  }

  function checkForUpdate(opts) {
    if (checkPromise_) return checkPromise_;
    var forceBanner = !!(opts && opts.forceBanner);
    var manifestUrl = 'downloads/jmguide-apk-version.json?t=' + Date.now();
    try { manifestUrl = new URL(manifestUrl, location.href).href; } catch (e) {}
    checkPromise_ = fetch(manifestUrl, { cache: 'no-store' })
      .then(function (resp) { return resp && resp.ok ? resp.json() : null; })
      .then(function (latest) {
        if (!latest) return null;
        var installed = installedInfo_();
        var state = { installed: installed, latest: latest, hasUpdate: isNewer_(installed, latest) };
        currentState_ = state;
        try { global.dispatchEvent(new CustomEvent('jg:apk-update-checked', { detail: state })); } catch (e2) {}
        if (forceBanner && state.latest && state.latest.versionName) {
          try { sessionStorage.removeItem(DISMISS_BANNER_KEY); } catch (e3) {}
        }
        if (state.hasUpdate && isJMGuideApp_() && !document.getElementById('jmguideApkInstallBox')) {
          renderBanner_(state);
        }
        syncPortalCard_();
        return state;
      })
      .catch(function () { return null; })
      .then(function (res) { checkPromise_ = null; return res; });
    return checkPromise_;
  }

  global.addEventListener('jg:native-download-state', function (ev) {
    var st = (ev && ev.detail && ev.detail.state) || '';
    if (st === 'fallback') return;
    if (st === 'downloading') {
      if (nativeFallbackTimer_) { clearTimeout(nativeFallbackTimer_); nativeFallbackTimer_ = null; }
      nativeDownloadState_ = 'downloading';
      updateDownloadUi_('downloading', 'ダウンロード中…（完了後にインストール画面が開きます）', false);
    } else if (st === 'completed') {
      clearNativeTimers_();
      nativeDownloadState_ = 'completed';
      updateDownloadUi_('completed', 'インストール画面を開いています…', false);
      var ver = (currentState_ && currentState_.latest && currentState_.latest.versionName) || '';
      nativeDismissTimer_ = setTimeout(function () {
        nativeDismissTimer_ = null;
        dismissBanner_(ver);
      }, 1800);
      nativeResetTimer_ = setTimeout(function () {
        nativeResetTimer_ = null;
        nativeDownloadState_ = 'idle';
        syncPortalCard_();
      }, 4000);
    } else if (st === 'failed') {
      clearNativeTimers_();
      nativeDownloadState_ = 'failed';
      updateDownloadUi_('idle', 'ダウンロードに失敗しました。もう一度お試しください', true);
      notify_('ダウンロードに失敗しました。もう一度お試しください', true);
    }
  });

  global.addEventListener('beforeinstallprompt', function (ev) {
    ev.preventDefault();
    deferredPrompt_ = ev;
    syncPortalCard_();
    try { global.dispatchEvent(new CustomEvent('jg:pwa-install-available')); } catch (e) {}
  });

  global.addEventListener('appinstalled', function () {
    deferredPrompt_ = null;
    syncPortalCard_();
    try { global.dispatchEvent(new CustomEvent('jg:pwa-installed')); } catch (e) {}
  });

  global.addEventListener('pm:portal-auth-changed', syncPortalCard_);
  global.addEventListener('storage', syncPortalCard_);

  global.JMGuideApkUpdater = {
    checkForUpdate: checkForUpdate,
    startDownload: startDownload,
    openAppWithSso: openAppWithSso,
    getState: function () { return currentState_; },
    getPlatform: getPlatform,
    canPromptPwa: canPromptPwa,
    promptPwaInstall: promptPwaInstall,
    copyOrShareLink: copyOrShareLink,
    buildInstallGuideHtml: buildInstallGuideHtml,
    bindGuideContainer: bindGuideContainer_,
    openInstallModal: openInstallModal,
    closeInstallModal: closeInstallModal,
    defaultGuideTab: defaultGuideTab_
  };

  function autoStart_() {
    var path = String((location.pathname || '')).toLowerCase();
    var onPortal = !!document.getElementById('jmguideApkInstallBox');
    var onGuide = path.indexOf('jmguide') >= 0 || path.indexOf('jguide') >= 0 || path.indexOf('pguide') >= 0;
    if (!onPortal && !onGuide) return;
    bindPortalButton_();
    syncPortalCard_();
    setTimeout(checkForUpdate, 500);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoStart_);
  else autoStart_();
})(window);
