(function (global) {
  if (typeof window === 'undefined' || typeof document === 'undefined' || global.PGuideApkUpdater) return;

  var currentState_ = null;
  var checkPromise_ = null;

  function installedInfo_() {
    var dl = global.PassionMapAndroidDownload;
    var inApp = !!(dl || global.PassionMapAndroidAuth);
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

  function isNewer_(installed, latest) {
    if (!installed || !installed.inAndroidApp || !latest) return false;
    var latestCode = Number(latest.versionCode) || 0;
    if (installed.versionCode > 0 && latestCode > 0) return latestCode > installed.versionCode;
    return !!(latest.versionName && installed.versionName && String(latest.versionName) !== String(installed.versionName));
  }

  function startDownload(latest) {
    var dl = global.PassionMapAndroidDownload;
    var rel = (latest && latest.apkUrl) || 'downloads/jounetsu-pguide.apk';
    var abs = rel;
    try { abs = new URL(rel, location.href).href; } catch (e) {}
    if (dl && typeof dl.downloadApk === 'function') {
      dl.downloadApk(abs, (latest && latest.fileName) || 'jounetsu-pguide.apk');
      return 'native';
    }
    location.href = abs;
    return 'browser';
  }

  function renderBanner_(state) {
    if (!state || !state.hasUpdate) return;
    if (document.getElementById('pgApkUpdateBanner')) return;
    var latest = state.latest || {};
    var banner = document.createElement('div');
    banner.id = 'pgApkUpdateBanner';
    banner.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:2147483640;width:calc(100% - 20px);max-width:460px;background:rgba(16,32,22,0.96);color:#fff;border:1px solid rgba(61,220,132,0.75);border-radius:12px;padding:12px 14px;font-family:sans-serif;box-sizing:border-box;';
    banner.innerHTML = '<div style="font-weight:bold;margin-bottom:4px;">情熱ガイドの最新版 (v' + String(latest.versionName || '') + ') があります</div>' +
      '<div style="font-size:12px;margin-bottom:8px;">' + String(latest.notes || '更新できます') + '</div>';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '今すぐ更新';
    btn.style.cssText = 'padding:7px 14px;border-radius:8px;border:none;background:#1f8f52;color:#fff;font-weight:bold;';
    btn.onclick = function () { startDownload(latest); };
    banner.appendChild(btn);
    document.body.appendChild(banner);
  }

  function checkForUpdate() {
    if (checkPromise_) return checkPromise_;
    var manifestUrl = 'downloads/pguide-apk-version.json?t=' + Date.now();
    try { manifestUrl = new URL(manifestUrl, location.href).href; } catch (e) {}
    checkPromise_ = fetch(manifestUrl, { cache: 'no-store' })
      .then(function (resp) { return resp && resp.ok ? resp.json() : null; })
      .then(function (latest) {
        if (!latest) return null;
        var installed = installedInfo_();
        var state = { installed: installed, latest: latest, hasUpdate: isNewer_(installed, latest) };
        currentState_ = state;
        try { global.dispatchEvent(new CustomEvent('pg:apk-update-checked', { detail: state })); } catch (e2) {}
        if (state.hasUpdate) renderBanner_(state);
        var portalBadge = document.getElementById('pguideApkUpdateBadge');
        if (portalBadge && latest.versionName) {
          portalBadge.style.display = 'inline-block';
          portalBadge.textContent = '最新版 v' + latest.versionName + ' を公開中';
        }
        return state;
      })
      .catch(function () { return null; })
      .then(function (res) { checkPromise_ = null; return res; });
    return checkPromise_;
  }

  global.PGuideApkUpdater = {
    checkForUpdate: checkForUpdate,
    startDownload: startDownload,
    getState: function () { return currentState_; }
  };

  function autoStart_() {
    var path = String((location.pathname || '')).toLowerCase();
    var onPortal = !!document.getElementById('pguideApkInstallBox');
    var onGuide = path.indexOf('pguide') >= 0;
    if (!onPortal && !onGuide) return;
    setTimeout(checkForUpdate, 700);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoStart_);
  else autoStart_();
})(window);
