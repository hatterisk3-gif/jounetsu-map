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
    var path = String((location.pathname || '')).toLowerCase();
    return (path.indexOf('jmguide') >= 0 || path.indexOf('jguide') >= 0 || path.indexOf('pguide') >= 0) && installedInfo_().inAndroidApp;
  }

  function isMapApp_() {
    return installedInfo_().inAndroidApp && !isJMGuideApp_();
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
    if (!installed || !installed.inAndroidApp || !latest) return false;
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

  function startDownload(latest) {
    var src = latest || (currentState_ && currentState_.latest) || {};
    var abs = absApkUrl_(src);
    var fileName = src.fileName || 'jounetsu-jmguide.apk';
    var dl = global.PassionMapAndroidDownload;

    if (isMapApp_()) {
      if (dl && typeof dl.openExternalUrl === 'function') {
        dl.openExternalUrl(abs);
        return 'external';
      }
      try { global.open(abs, '_blank'); } catch (e) { location.href = abs; }
      return 'browser';
    }

    if (isJMGuideApp_() && dl && typeof dl.downloadApk === 'function') {
      dl.downloadApk(abs, fileName);
      return 'native';
    }

    location.href = abs;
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
      '#jgApkUpdateBanner .jg-ub-notes{font-size:12px;line-height:1.5;color:#b8c7be;margin-bottom:10px;}' +
      '#jgApkUpdateBanner .jg-ub-actions{display:flex;gap:8px;}' +
      '#jgApkUpdateBanner .jg-ub-btn{flex:1;border:0;border-radius:10px;padding:10px 12px;background:#1fa85c;color:#fff;font-size:13px;font-weight:800;cursor:pointer;}' +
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

    var actions = document.createElement('div');
    actions.className = 'jg-ub-actions';

    var updateBtn = document.createElement('button');
    updateBtn.type = 'button';
    updateBtn.className = 'jg-ub-btn';
    updateBtn.textContent = '今すぐ更新';
    updateBtn.onclick = function () {
      startDownload(latest);
      dismissBanner_(ver);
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
      html += '<p class="jg-guide-lead">Android端末では専用アプリ（APK v' + esc_(ver) + '）としてインストールすると、通知やGoogleログイン連携も含めて快適に利用できます。</p>';
      html += '<ol class="jg-guide-steps">';
      html += '<li><span class="jg-step-num">1</span><div><b>APK をダウンロード</b><small>下のボタンをタップすると <code>jounetsu-jmguide-v' + esc_(ver) + '.apk</code> のダウンロードが始まります。</small></div></li>';
      html += '<li><span class="jg-step-num">2</span><div><b>完了通知をタップ</b><small>通知バー（または「ファイル / ダウンロード」フォルダ）の APK ファイルを開きます。</small></div></li>';
      html += '<li><span class="jg-step-num">3</span><div><b>許可してインストール（初回のみ）</b><small>確認画面が出たら「設定」→「この提供元のアプリを許可」をオンにし、戻って「インストール」を押してください。</small></div></li>';
      html += '</ol>';
      if (pf.isMapApp) {
        html += '<div class="jg-guide-tip">情熱MAPアプリ内で開いているため、外部ブラウザが起動してダウンロードを開始します。</div>';
      }
      html += '<button type="button" class="jg-guide-btn is-primary" data-jg-guide-action="download-apk">APK をダウンロード (v' + esc_(ver) + ')</button>';
      html += '<button type="button" class="jg-guide-btn is-sub" data-jg-guide-action="open-web">インストールせず Web版を開く</button>';
      html += '</div>';
    } else if (tab === 'ios') {
      html += '<div class="jg-guide-panel">';
      if (pf.isLineInApp) {
        html += '<div class="jg-guide-warn">LINE内ブラウザではホーム画面に追加できません。画面右下のメニューから <b>「Safariで開く」</b> を選んでください。</div>';
      }
      html += '<p class="jg-guide-lead">iPhone / iPad では <b>Safari</b> の「ホーム画面に追加」で、アプリのように全画面起動できます。</p>';
      html += '<ol class="jg-guide-steps">';
      html += '<li><span class="jg-step-num">1</span><div><b>Safari で JMGuide を開く</b><small>下のボタンから JMGuide ページを Safari で表示します。</small></div></li>';
      html += '<li><span class="jg-step-num">2</span><div><b>共有ボタン（□↑）をタップ</b><small>画面下部（iPadは右上）にある四角と上矢印のアイコンを押します。</small></div></li>';
      html += '<li><span class="jg-step-num">3</span><div><b>「ホーム画面に追加」を選択</b><small>メニューを少し下へスクロールして「ホーム画面に追加」→ 右上の「追加」を押すと完了です。</small></div></li>';
      html += '</ol>';
      html += '<button type="button" class="jg-guide-btn is-primary" data-jg-guide-action="open-web">JMGuide を開く</button>';
      html += '<button type="button" class="jg-guide-btn is-sub" data-jg-guide-action="copy-url">URL をコピーして Safari に貼る</button>';
      html += '<div class="jg-guide-url">' + esc_(url) + '</div>';
      html += '</div>';
    } else {
      html += '<div class="jg-guide-panel">';
      html += '<p class="jg-guide-lead">Android Chrome や PC ブラウザからも、APK 不要でホーム画面／デスクトップへアプリとして追加（PWA）できます。</p>';
      if (canPwa) {
        html += '<button type="button" class="jg-guide-btn is-primary" data-jg-guide-action="prompt-pwa" style="margin-bottom:12px;">ワンタップでホーム画面に追加</button>';
      }
      html += '<ol class="jg-guide-steps">';
      html += '<li><span class="jg-step-num">1</span><div><b>JMGuide をブラウザで開く</b><small>Chrome / Edge などモダンブラウザでアクセスします。</small></div></li>';
      html += '<li><span class="jg-step-num">2</span><div><b>メニュー（︙）を開く</b><small>右上のメニューから「アプリをインストール」または「ホーム画面に追加」を選びます。</small></div></li>';
      html += '<li><span class="jg-step-num">3</span><div><b>アイコンからすぐ起動</b><small>ホーム画面に JMGuide アイコンが作成され、次回からワンタップで開けます。</small></div></li>';
      html += '</ol>';
      if (!canPwa) {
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
      var msg = mode === 'native'
        ? 'ダウンロード後にインストール画面が開きます'
        : (mode === 'external'
          ? '外部ブラウザで APK のダウンロードを開きました'
          : 'ダウンロード後に通知をタップしてインストールしてください');
      var note = document.getElementById('jmguideApkInstallNote');
      if (note) note.textContent = msg;
      notify_(msg);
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

  function syncPortalCard_() {
    var box = document.getElementById('jmguideApkInstallBox');
    if (!box) return;
    var pf = getPlatform();
    var latest = (currentState_ && currentState_.latest) || {};
    var ver = String(latest.versionName || '1.1').trim() || '1.1';
    var pill = document.getElementById('jmguidePlatformPill');
    var badge = document.getElementById('jmguideApkUpdateBadge');
    var primaryBtn = document.getElementById('btnJmguideApkDownload');
    var primaryLbl = document.getElementById('btnJmguideApkDownloadLabel');
    var note = document.getElementById('jmguideApkInstallNote');
    var pwaBtn = document.getElementById('btnJmguidePwaInstall');

    if (badge && latest.versionName) {
      badge.style.display = 'inline-flex';
      badge.textContent = 'v' + ver;
    }

    if (primaryBtn && latest.apkUrl) {
      primaryBtn.setAttribute('href', latest.apkUrl);
      if (latest.fileName) primaryBtn.setAttribute('download', latest.fileName);
    }

    if (pf.isIos) {
      if (pill) pill.textContent = 'iPhone / iPad';
      if (primaryBtn) {
        primaryBtn.setAttribute('href', 'jmguide.html');
        primaryBtn.removeAttribute('download');
        primaryBtn.setAttribute('data-jg-primary-mode', 'open-web');
      }
      if (primaryLbl) primaryLbl.textContent = 'JMGuide を開く（iPhone対応）';
      if (note) {
        note.textContent = pf.isLineInApp
          ? 'LINE内ブラウザでは追加できません。右下メニューから Safari で開いてホーム画面に追加してください。'
          : 'Safari の共有ボタン（□↑）→「ホーム画面に追加」でアプリのように使えます。';
      }
      if (pwaBtn) pwaBtn.hidden = true;
    } else if (pf.isMapApp) {
      if (pill) pill.textContent = 'Androidアプリ連携';
      if (primaryBtn) {
        primaryBtn.setAttribute('href', latest.apkUrl || APK_PATH);
        primaryBtn.setAttribute('download', latest.fileName || 'jounetsu-jmguide.apk');
        primaryBtn.setAttribute('data-jg-primary-mode', 'download-apk');
      }
      if (primaryLbl) primaryLbl.textContent = 'JMGuide APK をダウンロード (v' + ver + ')';
      if (note) note.textContent = '外部ブラウザが起動してダウンロードを開始します。このまま下の「Web版」でも使えます。';
      if (pwaBtn) pwaBtn.hidden = true;
    } else if (pf.isAndroid) {
      if (pill) pill.textContent = 'Android推奨';
      if (primaryBtn) {
        primaryBtn.setAttribute('href', latest.apkUrl || APK_PATH);
        primaryBtn.setAttribute('download', latest.fileName || 'jounetsu-jmguide.apk');
        primaryBtn.setAttribute('data-jg-primary-mode', 'download-apk');
      }
      if (primaryLbl) primaryLbl.textContent = 'JMGuide アプリ (APK) をインストール (v' + ver + ')';
      if (note) note.textContent = 'ダウンロード完了後に通知をタップしてインストール（初回のみ提供元不明のアプリを許可）';
      if (pwaBtn) pwaBtn.hidden = !canPromptPwa();
    } else {
      if (pill) pill.textContent = 'PC / ブラウザ';
      if (primaryBtn) {
        primaryBtn.setAttribute('href', 'jmguide.html');
        primaryBtn.removeAttribute('download');
        primaryBtn.setAttribute('data-jg-primary-mode', 'open-web');
      }
      if (primaryLbl) primaryLbl.textContent = 'ブラウザで JMGuide を開く';
      if (note) note.textContent = 'Android端末へ入れる場合は「導入手順」から APK をダウンロードするか、URLを共有してください。';
      if (pwaBtn) pwaBtn.hidden = !canPromptPwa();
    }
  }

  function bindPortalButton_() {
    if (portalBound_) return;
    var box = document.getElementById('jmguideApkInstallBox');
    if (!box) return;
    portalBound_ = true;

    var link = document.getElementById('btnJmguideApkDownload');
    if (link) {
      link.addEventListener('click', function (e) {
        var modeAttr = link.getAttribute('data-jg-primary-mode');
        if (modeAttr === 'open-web') return;
        e.preventDefault();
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

    var shareBtn = document.getElementById('btnJmguideShareLink');
    if (shareBtn) {
      shareBtn.addEventListener('click', function () {
        handleGuideAction_('copy-url');
      });
    }

    bindInstallModal_();
  }

  function checkForUpdate() {
    if (checkPromise_) return checkPromise_;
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
        if (state.hasUpdate && isJMGuideApp_()) renderBanner_(state);
        syncPortalCard_();
        return state;
      })
      .catch(function () { return null; })
      .then(function (res) { checkPromise_ = null; return res; });
    return checkPromise_;
  }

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

  global.JMGuideApkUpdater = {
    checkForUpdate: checkForUpdate,
    startDownload: startDownload,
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
