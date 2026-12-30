/**
 * 情熱MAP 共通起動画面演出（Android APK・PWA・Web 初回起動時・約1.1秒・タップでスキップ可）＆
 * アプリ内通知音エンジン (window.PassionMapChime)
 *
 * - 通知音 (play / playNotification)：選択可能な複数プリセット。既定は柔らかい3音
 * - 起動画面は同一セッション内で1回だけ表示し、再表示しない
 */
(function (global) {
  'use strict';

  var SPLASH_STYLE_ID = 'pmBootSplashStyle';
  var SPLASH_EL_ID = 'pmBootSplash';
  var SPLASH_SESSION_KEY = 'pmBootSplashShown';
  var WEB_BOOT_ENABLED_KEY = 'pmWebBootSplashEnabled';
  var SOUND_PRESET_KEY = 'pmSoundPreset';
  var DEFAULT_SOUND_PRESET = 'soft';
  var SOUND_PRESET_LIST = [
    { key: 'soft', label: 'やわらかい' },
    { key: 'wood', label: '木の音' },
    { key: 'bell', label: 'やさしいベル' },
    { key: 'drop', label: 'ぽん' },
    { key: 'clear', label: 'はっきり' }
  ];

  var FADE_START_MS = 750;
  var FADE_DURATION_MS = 320;
  var POINTER_RELEASE_MS = 750;
  var REMOVE_MS = 1100;
  var SAFETY_REMOVE_MS = 1600;

  var REDUCED_FADE_START_MS = 400;
  var REDUCED_REMOVE_MS = 750;

  var scriptEl = (typeof document !== 'undefined') ? document.currentScript : null;
  var splashIcon = (scriptEl && scriptEl.getAttribute('data-splash-icon')) || 'splash_icon.png';
  var splashSubtitle = (scriptEl && scriptEl.getAttribute('data-splash-subtitle')) || '';
  var assetVersion = '';
  try {
    var scriptSrc = (scriptEl && scriptEl.getAttribute('src')) || '';
    var vMatch = scriptSrc.match(/[?&]v=([^&#]+)/);
    if (vMatch && vMatch[1]) assetVersion = decodeURIComponent(vMatch[1]);
  } catch (e) {}

  // ---------- 共通オーディオエンジン ----------
  var _audioCtx = null;
  var _audioUnlockBound = false;
  var _audioGestureArmed = false;
  var _lastChimeAt = 0;

  function ensureAudioContext() {
    try {
      var Ctx = global.AudioContext || global.webkitAudioContext;
      if (!Ctx) return null;
      if (!_audioCtx) _audioCtx = new Ctx();
      return _audioCtx;
    } catch (e) {
      return null;
    }
  }

  function primeAudioContext(ctx) {
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        var res = ctx.resume();
        if (res && typeof res.catch === 'function') res.catch(function () {});
      }
    } catch (e) {}
    // iOS Safari / WebView 向けの無音バッファアンロック
    try {
      if (typeof ctx.createBuffer === 'function' && typeof ctx.createBufferSource === 'function') {
        var silentBuf = ctx.createBuffer(1, 1, 22050);
        var src = ctx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(ctx.destination);
        src.start(0);
      }
    } catch (e) {}
  }

  function unlockAudioContextOnce() {
    if (_audioUnlockBound) return;
    _audioUnlockBound = true;

    var unlockEvents = ['pointerdown', 'touchstart', 'click', 'keydown'];

    function disarmGestures() {
      if (!_audioGestureArmed) return;
      _audioGestureArmed = false;
      unlockEvents.forEach(function (ev) {
        global.removeEventListener(ev, onGesture, true);
      });
    }

    function onGesture() {
      var ctx = ensureAudioContext();
      if (!ctx) return;
      if (ctx.state !== 'running') {
        primeAudioContext(ctx);
      }
      if (ctx.state === 'running') {
        disarmGestures();
      }
    }

    function armGestures() {
      if (_audioGestureArmed) return;
      _audioGestureArmed = true;
      unlockEvents.forEach(function (ev) {
        global.addEventListener(ev, onGesture, { capture: true, passive: true });
      });
    }

    armGestures();

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible' && _audioCtx && _audioCtx.state !== 'running') {
          armGestures();
        }
      });
    }
  }

  function normalizeSoundPreset(raw) {
    var key = String(raw == null ? '' : raw).trim();
    for (var i = 0; i < SOUND_PRESET_LIST.length; i++) {
      if (SOUND_PRESET_LIST[i].key === key) return key;
    }
    return DEFAULT_SOUND_PRESET;
  }

  function getSoundPreset() {
    try {
      return normalizeSoundPreset(localStorage.getItem(SOUND_PRESET_KEY));
    } catch (e) {
      return DEFAULT_SOUND_PRESET;
    }
  }

  function setSoundPreset(preset) {
    var key = normalizeSoundPreset(preset);
    try { localStorage.setItem(SOUND_PRESET_KEY, key); } catch (e) {}
    return key;
  }

  function listSoundPresets() {
    return SOUND_PRESET_LIST.map(function (item) {
      return { key: item.key, label: item.label };
    });
  }

  function scheduleTone(ctx, dest, startTime, freq, duration, velocity, opts) {
    opts = opts || {};
    var attack = opts.attack != null ? opts.attack : 0.028;
    var peak = Math.max(0.0002, (opts.peak != null ? opts.peak : 0.38) * velocity);
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(freq, startTime);
    if (opts.freqEnd && opts.freqEnd > 0) {
      osc.frequency.exponentialRampToValueAtTime(opts.freqEnd, startTime + duration);
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peak, startTime + Math.max(0.008, attack));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.04);

    var overtone = opts.overtone != null ? opts.overtone : 0;
    var overtoneRatio = opts.overtoneRatio || 2;
    var ovFreq = freq * overtoneRatio;
    if (overtone > 0 && ovFreq < 8000) {
      var ovOsc = ctx.createOscillator();
      var ovGain = ctx.createGain();
      ovOsc.type = 'sine';
      ovOsc.frequency.setValueAtTime(ovFreq, startTime);
      ovGain.gain.setValueAtTime(0.0001, startTime);
      ovGain.gain.exponentialRampToValueAtTime(Math.max(0.0002, overtone * velocity), startTime + Math.max(0.006, attack * 0.7));
      ovGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.7);
      ovOsc.connect(ovGain);
      ovGain.connect(dest);
      ovOsc.start(startTime);
      ovOsc.stop(startTime + duration * 0.7 + 0.03);
    }
  }

  function connectToneBus(ctx, masterLevel, lowpassHz) {
    var masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(masterLevel, ctx.currentTime);
    masterGain.connect(ctx.destination);

    var inputNode = ctx.createGain();
    inputNode.gain.setValueAtTime(1.0, ctx.currentTime);
    try {
      var lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(lowpassHz, ctx.currentTime);
      lowpass.Q.setValueAtTime(0.7, ctx.currentTime);
      inputNode.connect(lowpass);
      lowpass.connect(masterGain);
    } catch (e) {
      inputNode.connect(masterGain);
    }
    return inputNode;
  }

  function scheduleSoftChime(ctx) {
    var dest = connectToneBus(ctx, 0.62, 3800);
    var base = ctx.currentTime + 0.02;
    var tone = { type: 'sine', attack: 0.034, peak: 0.40, overtone: 0.05 };
    scheduleTone(ctx, dest, base + 0.00, 523.25, 0.36, 0.74, tone);
    scheduleTone(ctx, dest, base + 0.16, 659.25, 0.40, 0.82, tone);
    scheduleTone(ctx, dest, base + 0.34, 783.99, 0.56, 0.88, tone);
  }

  function scheduleWoodChime(ctx) {
    var dest = connectToneBus(ctx, 0.58, 3200);
    var base = ctx.currentTime + 0.015;
    var tone = { type: 'triangle', attack: 0.01, peak: 0.34, overtone: 0.10 };
    scheduleTone(ctx, dest, base + 0.00, 349.23, 0.24, 0.78, tone);
    scheduleTone(ctx, dest, base + 0.13, 440.00, 0.24, 0.84, tone);
    scheduleTone(ctx, dest, base + 0.26, 523.25, 0.32, 0.90, tone);
  }

  function scheduleBellChime(ctx) {
    var dest = connectToneBus(ctx, 0.54, 3600);
    var base = ctx.currentTime + 0.02;
    var tone = { type: 'sine', attack: 0.022, peak: 0.36, overtone: 0.045, overtoneRatio: 2.76 };
    scheduleTone(ctx, dest, base + 0.00, 440.00, 0.92, 0.80, tone);
    scheduleTone(ctx, dest, base + 0.30, 659.25, 1.02, 0.86, tone);
  }

  function scheduleDropChime(ctx) {
    var dest = connectToneBus(ctx, 0.60, 3000);
    var base = ctx.currentTime + 0.015;
    scheduleTone(ctx, dest, base, 523.25, 0.36, 0.92, {
      type: 'sine',
      attack: 0.012,
      peak: 0.42,
      overtone: 0.04,
      freqEnd: 392.00
    });
  }

  function scheduleClearChime(ctx) {
    var dest = connectToneBus(ctx, 0.74, 6200);
    var base = ctx.currentTime + 0.015;
    var tone = { type: 'triangle', attack: 0.012, peak: 0.42, overtone: 0.14 };
    scheduleTone(ctx, dest, base + 0.00, 587.33, 0.20, 0.82, tone);
    scheduleTone(ctx, dest, base + 0.14, 880.00, 0.24, 0.90, tone);
    scheduleTone(ctx, dest, base + 0.46, 587.33, 0.20, 0.84, tone);
    scheduleTone(ctx, dest, base + 0.60, 880.00, 0.38, 0.96, tone);
  }

  function scheduleNotificationChime(ctx, preset) {
    try {
      var key = normalizeSoundPreset(preset || getSoundPreset());
      if (key === 'wood') scheduleWoodChime(ctx);
      else if (key === 'bell') scheduleBellChime(ctx);
      else if (key === 'drop') scheduleDropChime(ctx);
      else if (key === 'clear') scheduleClearChime(ctx);
      else scheduleSoftChime(ctx);
    } catch (e) {}
  }


  function playChimeInternal(scheduleFn, opts) {
    opts = opts || {};
    try {
      var nowMs = Date.now();
      if (!opts.force && nowMs - _lastChimeAt < 180) return false;
      _lastChimeAt = nowMs;

      var ctx = ensureAudioContext();
      if (!ctx) {
        if (typeof opts.onBlocked === 'function') {
          try { opts.onBlocked(); } catch (eBlk) {}
        }
        return false;
      }
      if (ctx.state === 'running') {
        scheduleFn(ctx);
        if (typeof opts.onPlayed === 'function') opts.onPlayed();
        return true;
      }

      Promise.resolve(ctx.resume())
        .then(function () {
          if (ctx.state === 'running') {
            scheduleFn(ctx);
            if (typeof opts.onPlayed === 'function') opts.onPlayed();
          } else if (typeof opts.onBlocked === 'function') {
            try { opts.onBlocked(); } catch (eBlk) {}
          }
        })
        .catch(function () {
          if (typeof opts.onBlocked === 'function') {
            try { opts.onBlocked(); } catch (eBlk) {}
          }
        });
      return false;
    } catch (e) {
      return false;
    }
  }

  function playNotification(opts) {
    opts = opts || {};
    var preset = normalizeSoundPreset(opts.preset || getSoundPreset());
    return playChimeInternal(function (ctx) {
      scheduleNotificationChime(ctx, preset);
    }, opts);
  }


  // ---------- 起動画面オーバーレイ ----------
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isAndroidApkApp() {
    try {
      if (global.PassionMapAndroidAuth || global.PassionMapAndroidDownload ||
          global.PassionMapAndroidLocation || global.PassionMapAndroidGallery) {
        return true;
      }
      if (global.Capacitor && typeof global.Capacitor.isNativePlatform === 'function' && global.Capacitor.isNativePlatform()) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  function isPwaStandalone() {
    try {
      if (global.matchMedia && global.matchMedia('(display-mode: standalone)').matches) {
        return true;
      }
      if (global.navigator && global.navigator.standalone === true) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  function isWebBootEnabled() {
    try {
      return localStorage.getItem(WEB_BOOT_ENABLED_KEY) !== '0';
    } catch (e) {
      return true;
    }
  }

  function setWebBootEnabled(enabled) {
    var flag = enabled !== false;
    try {
      localStorage.setItem(WEB_BOOT_ENABLED_KEY, flag ? '1' : '0');
    } catch (e) {}
    return flag;
  }

  function shouldSkipSplashForRedirectQuery() {
    try {
      var params = new URLSearchParams(global.location.search || '');
      if (params.get('shared_photo_batch') || params.get('code')) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  function shouldShowBootSplash() {
    try {
      var params = new URLSearchParams(global.location.search || '');
      var flag = params.get('splash');
      if (flag === '0') return false;
      if (flag === '1') return true;
    } catch (e) {}

    // 共有受信や OAuth リダイレクト復帰時は起動画面で妨げない
    if (shouldSkipSplashForRedirectQuery()) return false;

    // 同一タスク（セッション）内で1回表示済みなら再表示しない
    try {
      if (sessionStorage.getItem(SPLASH_SESSION_KEY) === '1') return false;
    } catch (e) {}

    // Android APK は常に表示
    if (isAndroidApkApp()) return true;

    // PWA / 通常 Web ブラウザは設定が ON（デフォルト ON）なら表示
    return isWebBootEnabled();
  }

  function injectSplashStyle() {
    if (typeof document === 'undefined') return;
    if (document.getElementById(SPLASH_STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = SPLASH_STYLE_ID;
    var easeIn = 'cubic-bezier(0.2,0.8,0.2,1)';
    var easeOut = 'cubic-bezier(0.4,0,1,1)';
    var sel = '#' + SPLASH_EL_ID;
    style.textContent =
      'html.pm-splash-active::before{' +
      '  content:"";position:fixed;inset:0;z-index:39999;background:#070c09;pointer-events:auto;' +
      '}' +
      sel + '{' +
      '  position:fixed;inset:0;z-index:40000;' +
      '  background:' +
      '    radial-gradient(ellipse 70% 50% at 50% 44%, rgba(56,142,60,0.20) 0%, rgba(56,142,60,0) 70%),' +
      '    linear-gradient(180deg, #0b1410 0%, #030504 100%);' +
      '  display:flex;align-items:center;justify-content:center;' +
      '  padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);' +
      '  box-sizing:border-box;overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none;' +
      '  -webkit-tap-highlight-color:transparent;cursor:pointer;' +
      '  opacity:1;transition:opacity ' + FADE_DURATION_MS + 'ms ' + easeOut + ';' +
      '}' +
      sel + ' .pm-boot-vignette{' +
      '  position:absolute;inset:0;pointer-events:none;' +
      '  background:radial-gradient(ellipse at 50% 46%, rgba(0,0,0,0) 52%, rgba(0,0,0,0.55) 100%);' +
      '}' +
      sel + ' .pm-boot-stage{' +
      '  position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      '  transform:translateY(-3vh) scale(1);' +
      '  transition:transform ' + FADE_DURATION_MS + 'ms ' + easeOut + ';' +
      '}' +
      sel + ' .pm-boot-icon-wrap{' +
      '  position:relative;width:min(30vw,120px);height:min(30vw,120px);border-radius:22%;' +
      '  overflow:hidden;background:#0a0f0c;' +
      '  box-shadow:0 0 0 1px rgba(255,255,255,0.08), 0 12px 32px rgba(0,0,0,0.55), 0 0 36px rgba(76,175,80,0.16);' +
      '  opacity:0;transform:scale(0.92);' +
      '  animation:pmBootIconIn 420ms ' + easeIn + ' 40ms forwards;' +
      '  will-change:transform,opacity;' +
      '}' +
      sel + ' .pm-boot-icon{' +
      '  width:100%;height:100%;object-fit:cover;display:block;' +
      '}' +
      sel + ' .pm-boot-shine{' +
      '  position:absolute;top:-10%;left:0;width:55%;height:120%;pointer-events:none;' +
      '  background:linear-gradient(100deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.32) 50%, rgba(255,255,255,0) 100%);' +
      '  transform:translateX(-180%) skewX(-16deg);' +
      '  animation:pmBootShine 400ms ' + easeIn + ' 380ms forwards;' +
      '}' +
      sel + ' .pm-boot-title{' +
      '  position:relative;margin-top:20px;' +
      '  font-family:"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP",system-ui,sans-serif;' +
      '  font-size:22px;font-weight:700;letter-spacing:0.08em;line-height:1.2;color:#eef5ec;' +
      '  text-shadow:0 1px 10px rgba(0,0,0,0.35);' +
      '  opacity:0;transform:translateY(8px);' +
      '  animation:pmBootTextIn 350ms ' + easeIn + ' 120ms forwards;' +
      '}' +
      sel + ' .pm-boot-sub{' +
      '  position:relative;margin-top:6px;' +
      '  font-family:"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP",system-ui,sans-serif;' +
      '  font-size:11px;font-weight:600;letter-spacing:0.24em;color:rgba(190,214,190,0.62);' +
      '  opacity:0;transform:translateY(8px);' +
      '  animation:pmBootTextIn 350ms ' + easeIn + ' 170ms forwards;' +
      '}' +
      sel + ' .pm-boot-progress{' +
      '  position:relative;margin-top:18px;width:48px;height:2px;border-radius:2px;' +
      '  background:rgba(255,255,255,0.10);overflow:hidden;' +
      '}' +
      sel + ' .pm-boot-progress-bar{' +
      '  width:100%;height:100%;border-radius:inherit;' +
      '  background:linear-gradient(90deg, #66bb6a 0%, #c5e1a5 100%);' +
      '  transform:scaleX(0);transform-origin:left center;' +
      '  animation:pmBootProgress 700ms ' + easeIn + ' 60ms forwards;' +
      '}' +
      sel + '.is-fading{' +
      '  opacity:0;' +
      '}' +
      sel + '.is-fading .pm-boot-stage{' +
      '  transform:translateY(-3vh) scale(1.06);' +
      '}' +
      '@keyframes pmBootIconIn{' +
      '  0%{opacity:0;transform:scale(0.92);}' +
      '  100%{opacity:1;transform:scale(1);}' +
      '}' +
      '@keyframes pmBootShine{' +
      '  0%{transform:translateX(-180%) skewX(-16deg);}' +
      '  100%{transform:translateX(280%) skewX(-16deg);}' +
      '}' +
      '@keyframes pmBootTextIn{' +
      '  0%{opacity:0;transform:translateY(8px);}' +
      '  100%{opacity:1;transform:translateY(0);}' +
      '}' +
      '@keyframes pmBootProgress{' +
      '  0%{transform:scaleX(0);}' +
      '  100%{transform:scaleX(1);}' +
      '}' +
      '@media (prefers-reduced-motion: reduce){' +
      '  ' + sel + ' .pm-boot-icon-wrap,' + sel + ' .pm-boot-title,' + sel + ' .pm-boot-sub{' +
      '    animation:none;opacity:1;transform:none;' +
      '  }' +
      '  ' + sel + ' .pm-boot-shine{display:none;}' +
      '  ' + sel + ' .pm-boot-progress-bar{animation:none;transform:scaleX(1);}' +
      '  ' + sel + '.is-fading .pm-boot-stage{transform:translateY(-3vh);}' +
      '}';

    var target = document.head || document.documentElement;
    if (target) target.appendChild(style);
  }

  var _activeTimers = [];

  function clearSplashTimers() {
    while (_activeTimers.length) {
      clearTimeout(_activeTimers.pop());
    }
  }

  function prefersReducedMotion() {
    try {
      return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  function onSplashKeydown() {
    dismissSplash();
  }

  function removeSplashElement() {
    clearSplashTimers();
    try { document.removeEventListener('keydown', onSplashKeydown, true); } catch (e) {}
    try { document.documentElement.classList.remove('pm-splash-active'); } catch (e) {}
    var existing = document.getElementById(SPLASH_EL_ID);
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
  }

  function mountSplashOverlay(opts) {
    opts = opts || {};
    if (typeof document === 'undefined' || !document.body) return;

    injectSplashStyle();
    removeSplashElement();
    try { document.documentElement.classList.add('pm-splash-active'); } catch (e) {}
    try { sessionStorage.setItem(SPLASH_SESSION_KEY, '1'); } catch (e) {}

    var iconSrc = opts.icon || splashIcon;
    var subText = (opts.subtitle != null) ? String(opts.subtitle) : splashSubtitle;

    var el = document.createElement('div');
    el.id = SPLASH_EL_ID;
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML =
      '<div class="pm-boot-vignette"></div>' +
      '<div class="pm-boot-stage">' +
      '  <div class="pm-boot-icon-wrap">' +
      '    <img class="pm-boot-icon" src="' + escapeHtml(iconSrc) + '" alt="情熱MAP" decoding="async" fetchpriority="high">' +
      '    <div class="pm-boot-shine"></div>' +
      '  </div>' +
      '  <div class="pm-boot-title">情熱MAP</div>' +
      (subText ? '  <div class="pm-boot-sub">' + escapeHtml(subText) + '</div>' : '') +
      '  <div class="pm-boot-progress"><div class="pm-boot-progress-bar"></div></div>' +
      '</div>';

    // スキップ時のタップが下の画面へ伝わらないよう、削除まで overlay で受け止める
    el.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      dismissSplash();
    });
    el.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
    });
    document.addEventListener('keydown', onSplashKeydown, true);

    document.body.appendChild(el);

    var reduced = prefersReducedMotion();
    var fadeStartMs = reduced ? REDUCED_FADE_START_MS : FADE_START_MS;
    var pointerReleaseMs = reduced ? REDUCED_FADE_START_MS : POINTER_RELEASE_MS;
    var removeMs = reduced ? REDUCED_REMOVE_MS : REMOVE_MS;

    _activeTimers.push(setTimeout(function () {
      startSplashFade(el);
    }, fadeStartMs));

    _activeTimers.push(setTimeout(function () {
      if (el.parentNode) el.style.pointerEvents = 'none';
    }, pointerReleaseMs));

    _activeTimers.push(setTimeout(function () {
      removeSplashElement();
    }, removeMs));

    _activeTimers.push(setTimeout(function () {
      removeSplashElement();
    }, SAFETY_REMOVE_MS));
  }

  function startSplashFade(el) {
    try { document.documentElement.classList.remove('pm-splash-active'); } catch (e) {}
    if (el && el.parentNode) el.classList.add('is-fading');
  }

  function dismissSplash() {
    var el = document.getElementById(SPLASH_EL_ID);
    if (!el) return;
    if (el.getAttribute('data-dismissing') === '1') return;
    el.setAttribute('data-dismissing', '1');
    clearSplashTimers();
    try { document.removeEventListener('keydown', onSplashKeydown, true); } catch (e) {}
    startSplashFade(el);
    _activeTimers.push(setTimeout(function () {
      removeSplashElement();
    }, FADE_DURATION_MS + 30));
  }

  function initBootSplash() {
    unlockAudioContextOnce();
    if (global.__pmSkipBootSplash) return;

    if (!shouldShowBootSplash()) return;

    injectSplashStyle();
    try { document.documentElement.classList.add('pm-splash-active'); } catch (e) {}

    if (document.body) {
      mountSplashOverlay();
      return;
    }

    var mounted = false;
    var observer = null;

    function tryMount() {
      if (mounted || !document.body) return;
      mounted = true;
      if (observer) {
        try { observer.disconnect(); } catch (e) {}
        observer = null;
      }
      mountSplashOverlay();
    }

    if (typeof MutationObserver === 'function' && document.documentElement) {
      observer = new MutationObserver(function () {
        if (document.body) tryMount();
      });
      observer.observe(document.documentElement, { childList: true });
    }

    document.addEventListener('DOMContentLoaded', tryMount, { once: true });
    // 万一 body 監視が動かない場合の安全解除
    setTimeout(function () {
      if (!mounted) {
        try { document.documentElement.classList.remove('pm-splash-active'); } catch (e) {}
      }
    }, SAFETY_REMOVE_MS);
  }

  global.PassionMapChime = {
    play: playNotification,
    playNotification: playNotification,
    unlock: unlockAudioContextOnce,
    ensureContext: ensureAudioContext,
    getPreset: getSoundPreset,
    setPreset: setSoundPreset,
    listPresets: listSoundPresets,
    normalizePreset: normalizeSoundPreset,
    isAndroidApkApp: isAndroidApkApp,
    isPwaStandalone: isPwaStandalone,
    isWebBootEnabled: isWebBootEnabled,
    setWebBootEnabled: setWebBootEnabled,
    replayBootSplash: function (opts) {
      var merged = {};
      if (opts && typeof opts === 'object') {
        Object.keys(opts).forEach(function (k) { merged[k] = opts[k]; });
      }
      merged.isPreview = true;
      mountSplashOverlay(merged);
    }
  };

  if (typeof document !== 'undefined') {
    initBootSplash();
  }
})(typeof window !== 'undefined' ? window : this);
