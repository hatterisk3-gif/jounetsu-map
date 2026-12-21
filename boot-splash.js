/**
 * 情熱MAP 共通起動画面演出（Android APK・PWA・Web 初回起動時・暗闇からアイコン登場・約3.05秒）＆
 * 屋外・作業現場向けカスタムチャイムエンジン (window.PassionMapChime)
 *
 * - 通知音 (play / playNotification)：元の約1.05秒・5音上昇チャイム
 * - 起動音 (playBoot)：選択中の音源プリセット（WAV 6種 / 現行チャイム / 無音）を再生
 * - 起動画面は同一セッション内で1回だけ表示・再生し、再表示しない
 * - ブラウザの自動再生制限でブロックされた場合は、下部ヒント表示＋初回タップ連動の2段階で再生
 */
(function (global) {
  'use strict';

  var SPLASH_STYLE_ID = 'pmBootSplashStyle';
  var SPLASH_EL_ID = 'pmBootSplash';
  var SPLASH_SESSION_KEY = 'pmBootSplashShown';
  var SOUND_ENABLED_KEY = 'pmSoundEnabled';
  var BOOT_SOUND_PRESET_KEY = 'pmBootSoundPreset';
  var WEB_BOOT_ENABLED_KEY = 'pmWebBootSplashEnabled';
  var DEFAULT_BOOT_PRESET_ID = 'classic_chime';

  var BOOT_SOUND_PRESETS = [
    {
      id: 'morning_piano',
      label: '🎹 朝のグランドピアノ',
      desc: '温かみのあるピアノ和音アルペジオ（約3秒）',
      type: 'file',
      src: 'sounds/boot/morning_piano.wav',
      recommended: true
    },
    {
      id: 'warm_marimba',
      label: '🪵 陽だまりのマリンバ',
      desc: '自然になじむ木琴のやさしい上昇フレーズ（約3秒）',
      type: 'file',
      src: 'sounds/boot/warm_marimba.wav',
      recommended: true
    },
    {
      id: 'sunrise_pad',
      label: '🌅 夜明けのシネマティック',
      desc: '暗闇から光が広がる演出と合う広がりのある和音（約3秒）',
      type: 'file',
      src: 'sounds/boot/sunrise_pad.wav'
    },
    {
      id: 'acoustic_harp',
      label: '🎸 アコースティック・ハープ',
      desc: '澄んだ弦の爪弾きアルペジオ（約3秒）',
      type: 'file',
      src: 'sounds/boot/acoustic_harp.wav'
    },
    {
      id: 'crystal_bell',
      label: '✨ クリスタル・グロッケン',
      desc: '耳に痛くない透明感のあるやさしい鉄琴（約3秒）',
      type: 'file',
      src: 'sounds/boot/crystal_bell.wav'
    },
    {
      id: 'calm_earth',
      label: '🌿 静かな朝の和音（短め）',
      desc: '毎日聞いても疲れにくい控えめなエレピ和音（約2.4秒）',
      type: 'file',
      src: 'sounds/boot/calm_earth.wav'
    },
    {
      id: 'classic_chime',
      label: '📢 現行チャイム（屋外向け）',
      desc: '従来の高音5音上昇チャイム（屋外での気づきやすさ重視）',
      type: 'synth'
    },
    {
      id: 'silent',
      label: '🔇 起動音なし（無音）',
      desc: '通知音はそのまま、起動時の音だけを鳴らさない',
      type: 'silent'
    }
  ];

  var FADE_START_MS = 2050;
  var TOTAL_DURATION_MS = 3050;
  var POINTER_RELEASE_MS = 2200;
  var REMOVE_MS = 3080;
  var SAFETY_REMOVE_MS = 3500;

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
  var _activeMasterGain = null;
  var _audioElCache = {};
  var _activeBootAudio = null;
  var _activeBootOnEnded = null;
  var _activeBootAudioHandlers = null;
  var _activeSynthEndTimer = null;
  var _pendingGestureBootDisarm = null;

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

  function scheduleChimeNote(ctx, dest, startTime, freq, duration, velocity) {
    // 1. コア音（triangle：スマホ小型スピーカーでも太く抜ける基音）
    var coreOsc = ctx.createOscillator();
    var coreGain = ctx.createGain();
    coreOsc.type = 'triangle';
    coreOsc.frequency.setValueAtTime(freq, startTime);
    coreGain.gain.setValueAtTime(0.0001, startTime);
    coreGain.gain.exponentialRampToValueAtTime(0.58 * velocity, startTime + 0.006);
    coreGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    coreOsc.connect(coreGain);
    coreGain.connect(dest);
    coreOsc.start(startTime);
    coreOsc.stop(startTime + duration + 0.03);

    // 2. ブリリアンス倍音（2倍音：屋外ノイズの中で輪郭を出す）
    var overtoneFreq = freq * 2;
    if (overtoneFreq < 9000) {
      var ovOsc = ctx.createOscillator();
      var ovGain = ctx.createGain();
      ovOsc.type = 'sine';
      ovOsc.frequency.setValueAtTime(overtoneFreq, startTime);
      ovGain.gain.setValueAtTime(0.0001, startTime);
      ovGain.gain.exponentialRampToValueAtTime(0.28 * velocity, startTime + 0.004);
      ovGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.78);
      ovOsc.connect(ovGain);
      ovGain.connect(dest);
      ovOsc.start(startTime);
      ovOsc.stop(startTime + duration * 0.78 + 0.02);
    }

    // 3. ベル打音アタック（非整数倍音：出だしの気づきやすさを強化）
    var attackFreq = freq * 2.756;
    if (attackFreq < 9000) {
      var atkOsc = ctx.createOscillator();
      var atkGain = ctx.createGain();
      atkOsc.type = 'sine';
      atkOsc.frequency.setValueAtTime(attackFreq, startTime);
      atkGain.gain.setValueAtTime(0.0001, startTime);
      atkGain.gain.exponentialRampToValueAtTime(0.11 * velocity, startTime + 0.003);
      atkGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.055);
      atkOsc.connect(atkGain);
      atkGain.connect(dest);
      atkOsc.start(startTime);
      atkOsc.stop(startTime + 0.065);
    }
  }

  function scheduleSustainFinaleNote(ctx, dest, startTime, freq, fadeStartTime, endTime, velocity) {
    // 1. メインコア（triangle）
    var coreOsc = ctx.createOscillator();
    var coreGain = ctx.createGain();
    coreOsc.type = 'triangle';
    coreOsc.frequency.setValueAtTime(freq, startTime);
    coreGain.gain.setValueAtTime(0.0001, startTime);
    coreGain.gain.exponentialRampToValueAtTime(0.58 * velocity, startTime + 0.006);
    coreGain.gain.exponentialRampToValueAtTime(0.36 * velocity, fadeStartTime);
    coreGain.gain.exponentialRampToValueAtTime(0.0001, endTime);
    coreOsc.connect(coreGain);
    coreGain.connect(dest);
    coreOsc.start(startTime);
    coreOsc.stop(endTime + 0.04);

    // 2. ユニゾンシマー 2本（±1.8Hz デチューンで単調なビープを防ぎ鐘の広がりを出す）
    [freq + 1.8, freq - 1.8].forEach(function (shFreq) {
      var shOsc = ctx.createOscillator();
      var shGain = ctx.createGain();
      shOsc.type = 'sine';
      shOsc.frequency.setValueAtTime(shFreq, startTime);
      shGain.gain.setValueAtTime(0.0001, startTime);
      shGain.gain.exponentialRampToValueAtTime(0.13 * velocity, startTime + 0.012);
      shGain.gain.exponentialRampToValueAtTime(0.085 * velocity, fadeStartTime);
      shGain.gain.exponentialRampToValueAtTime(0.0001, endTime);
      shOsc.connect(shGain);
      shGain.connect(dest);
      shOsc.start(startTime);
      shOsc.stop(endTime + 0.04);
    });

    // 3. 支えの完全5度下ハーモニー（E6 = 1318.51Hz）
    var harmOsc = ctx.createOscillator();
    var harmGain = ctx.createGain();
    harmOsc.type = 'sine';
    harmOsc.frequency.setValueAtTime(1318.51, startTime);
    harmGain.gain.setValueAtTime(0.0001, startTime);
    harmGain.gain.exponentialRampToValueAtTime(0.14 * velocity, startTime + 0.015);
    harmGain.gain.exponentialRampToValueAtTime(0.08 * velocity, fadeStartTime);
    harmGain.gain.exponentialRampToValueAtTime(0.0001, endTime);
    harmOsc.connect(harmGain);
    harmGain.connect(dest);
    harmOsc.start(startTime);
    harmOsc.stop(endTime + 0.04);

    // 4. ブリリアンス2倍音（3520Hz）
    var overtoneFreq = freq * 2;
    if (overtoneFreq < 9000) {
      var ovOsc = ctx.createOscillator();
      var ovGain = ctx.createGain();
      ovOsc.type = 'sine';
      ovOsc.frequency.setValueAtTime(overtoneFreq, startTime);
      ovGain.gain.setValueAtTime(0.0001, startTime);
      ovGain.gain.exponentialRampToValueAtTime(0.26 * velocity, startTime + 0.005);
      ovGain.gain.exponentialRampToValueAtTime(0.08 * velocity, fadeStartTime);
      ovGain.gain.exponentialRampToValueAtTime(0.0001, endTime);
      ovOsc.connect(ovGain);
      ovGain.connect(dest);
      ovOsc.start(startTime);
      ovOsc.stop(endTime + 0.04);
    }

    // 5. ベル打音アタック（4850.56Hz）
    var attackFreq = freq * 2.756;
    if (attackFreq < 9000) {
      var atkOsc = ctx.createOscillator();
      var atkGain = ctx.createGain();
      atkOsc.type = 'sine';
      atkOsc.frequency.setValueAtTime(attackFreq, startTime);
      atkGain.gain.setValueAtTime(0.0001, startTime);
      atkGain.gain.exponentialRampToValueAtTime(0.11 * velocity, startTime + 0.003);
      atkGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.055);
      atkOsc.connect(atkGain);
      atkGain.connect(dest);
      atkOsc.start(startTime);
      atkOsc.stop(startTime + 0.065);
    }
  }

  function scheduleNotificationChime(ctx) {
    try {
      var masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.85, ctx.currentTime);
      masterGain.connect(ctx.destination);

      var inputNode = ctx.createGain();
      inputNode.gain.setValueAtTime(1.0, ctx.currentTime);

      try {
        var highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.setValueAtTime(380, ctx.currentTime);
        highpass.Q.setValueAtTime(0.7, ctx.currentTime);

        var presence = ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.setValueAtTime(2200, ctx.currentTime);
        presence.Q.setValueAtTime(1.1, ctx.currentTime);
        presence.gain.setValueAtTime(4.5, ctx.currentTime);

        var compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-14, ctx.currentTime);
        compressor.knee.setValueAtTime(10, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, ctx.currentTime);
        compressor.release.setValueAtTime(0.12, ctx.currentTime);

        inputNode.connect(highpass);
        highpass.connect(presence);
        presence.connect(compressor);
        compressor.connect(masterGain);
      } catch (e) {
        inputNode.connect(masterGain);
      }

      // 屋外・作業現場向け：高輝度・2フレーズ上昇チャイム（約1.05秒）
      var base = ctx.currentTime + 0.015;
      var pattern = [
        { offset: 0.000, freq: 880.00,  dur: 0.16, vel: 0.78 }, // A5
        { offset: 0.105, freq: 1318.51, dur: 0.17, vel: 0.85 }, // E6
        { offset: 0.210, freq: 1760.00, dur: 0.28, vel: 0.95 }, // A6
        { offset: 0.480, freq: 1318.51, dur: 0.16, vel: 0.85 }, // E6
        { offset: 0.585, freq: 1760.00, dur: 0.44, vel: 1.00 }  // A6
      ];
      pattern.forEach(function (note) {
        scheduleChimeNote(ctx, inputNode, base + note.offset, note.freq, note.dur, note.vel);
      });
    } catch (e) {}
  }

  function scheduleBootChime(ctx) {
    try {
      // 多重再生時に前の音が重なって濁らないよう40msでフェード停止
      if (_activeMasterGain) {
        try {
          var prevNow = ctx.currentTime;
          var prevVal = Number(_activeMasterGain.gain.value);
          if (!isFinite(prevVal) || prevVal < 0.0001) prevVal = 0.0001;
          _activeMasterGain.gain.cancelScheduledValues(prevNow);
          _activeMasterGain.gain.setValueAtTime(prevVal, prevNow);
          _activeMasterGain.gain.linearRampToValueAtTime(0.0001, prevNow + 0.04);
          _activeMasterGain.gain.setValueAtTime(0.0, prevNow + 0.045);
        } catch (ePrev) {}
        _activeMasterGain = null;
      }

      var base = ctx.currentTime + 0.015;
      var fadeStart = base + (FADE_START_MS / 1000);
      var endTime = base + (TOTAL_DURATION_MS / 1000);

      var masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.85, ctx.currentTime);
      masterGain.gain.setValueAtTime(0.85, fadeStart);
      masterGain.gain.exponentialRampToValueAtTime(0.24, fadeStart + 0.50);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, endTime);
      masterGain.gain.setValueAtTime(0.0, endTime + 0.02);
      masterGain.connect(ctx.destination);
      _activeMasterGain = masterGain;

      var inputNode = ctx.createGain();
      inputNode.gain.setValueAtTime(1.0, ctx.currentTime);

      try {
        var highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.setValueAtTime(380, ctx.currentTime);
        highpass.Q.setValueAtTime(0.7, ctx.currentTime);

        var presence = ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.setValueAtTime(2200, ctx.currentTime);
        presence.Q.setValueAtTime(1.1, ctx.currentTime);
        presence.gain.setValueAtTime(4.5, ctx.currentTime);

        var compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-14, ctx.currentTime);
        compressor.knee.setValueAtTime(10, ctx.currentTime);
        compressor.ratio.setValueAtTime(6, ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, ctx.currentTime);
        compressor.release.setValueAtTime(0.12, ctx.currentTime);

        inputNode.connect(highpass);
        highpass.connect(presence);
        presence.connect(compressor);
        compressor.connect(masterGain);
      } catch (e) {
        inputNode.connect(masterGain);
      }

      // 屋外・作業現場向け：2フレーズ上昇チャイム＋ロング余韻（約3.05秒・最後1秒フェードアウト）
      var leadNotes = [
        { offset: 0.000, freq: 880.00,  dur: 0.16, vel: 0.78 }, // A5
        { offset: 0.105, freq: 1318.51, dur: 0.17, vel: 0.85 }, // E6
        { offset: 0.210, freq: 1760.00, dur: 0.28, vel: 0.95 }, // A6
        { offset: 0.480, freq: 1318.51, dur: 0.16, vel: 0.85 }  // E6
      ];
      leadNotes.forEach(function (note) {
        scheduleChimeNote(ctx, inputNode, base + note.offset, note.freq, note.dur, note.vel);
      });

      // 5音目（ロング余韻フィナーレ：A6 + シマー + E6ハーモニー）
      scheduleSustainFinaleNote(ctx, inputNode, base + 0.585, 1760.00, fadeStart, endTime, 1.00);
    } catch (e) {}
  }

  function isSoundMutedForBoot() {
    try {
      return localStorage.getItem(SOUND_ENABLED_KEY) === '0';
    } catch (e) {
      return false;
    }
  }

  function findBootPreset(id) {
    var target = String(id || '').trim();
    for (var i = 0; i < BOOT_SOUND_PRESETS.length; i++) {
      if (BOOT_SOUND_PRESETS[i].id === target) return BOOT_SOUND_PRESETS[i];
    }
    for (var j = 0; j < BOOT_SOUND_PRESETS.length; j++) {
      if (BOOT_SOUND_PRESETS[j].id === DEFAULT_BOOT_PRESET_ID) return BOOT_SOUND_PRESETS[j];
    }
    return BOOT_SOUND_PRESETS[0];
  }

  function getBootPresetId() {
    try {
      var saved = localStorage.getItem(BOOT_SOUND_PRESET_KEY);
      if (saved) return findBootPreset(saved).id;
    } catch (e) {}
    return DEFAULT_BOOT_PRESET_ID;
  }

  function setBootPresetId(id) {
    var preset = findBootPreset(id);
    try {
      localStorage.setItem(BOOT_SOUND_PRESET_KEY, preset.id);
    } catch (e) {}
    return preset.id;
  }

  function getBootPresets() {
    return BOOT_SOUND_PRESETS.map(function (p) {
      return {
        id: p.id,
        label: p.label,
        desc: p.desc,
        type: p.type,
        src: p.src || '',
        recommended: Boolean(p.recommended)
      };
    });
  }

  function resolvePresetAudioUrl(preset) {
    if (!preset || !preset.src) return '';
    if (!assetVersion) return preset.src;
    var sep = preset.src.indexOf('?') >= 0 ? '&' : '?';
    return preset.src + sep + 'v=' + encodeURIComponent(assetVersion);
  }

  function preloadBootPreset(id) {
    var preset = findBootPreset(id);
    if (!preset || preset.type !== 'file' || !preset.src) return null;
    if (typeof global.Audio !== 'function') return null;
    try {
      if (!_audioElCache[preset.id]) {
        var el = new global.Audio(resolvePresetAudioUrl(preset));
        el.preload = 'auto';
        if (typeof el.load === 'function') el.load();
        _audioElCache[preset.id] = el;
      }
      return _audioElCache[preset.id];
    } catch (e) {
      return null;
    }
  }

  function fadeOutActiveSynthGain() {
    if (!_activeMasterGain) return;
    var gainNode = _activeMasterGain;
    _activeMasterGain = null;
    try {
      var ctx = ensureAudioContext();
      if (ctx) {
        var prevNow = ctx.currentTime;
        var prevVal = Number(gainNode.gain.value);
        if (!isFinite(prevVal) || prevVal < 0.0001) prevVal = 0.0001;
        gainNode.gain.cancelScheduledValues(prevNow);
        gainNode.gain.setValueAtTime(prevVal, prevNow);
        gainNode.gain.linearRampToValueAtTime(0.0001, prevNow + 0.04);
        gainNode.gain.setValueAtTime(0.0, prevNow + 0.045);
      }
    } catch (e) {}
  }

  function stopBootSound(opts) {
    opts = opts || {};
    if (!opts.keepPendingGesture) {
      disarmPendingGestureBoot();
    }
    if (_activeSynthEndTimer) {
      clearTimeout(_activeSynthEndTimer);
      _activeSynthEndTimer = null;
    }
    if (_activeBootAudio) {
      var el = _activeBootAudio;
      var handlers = _activeBootAudioHandlers;
      _activeBootAudio = null;
      _activeBootAudioHandlers = null;
      try {
        if (handlers) {
          el.removeEventListener('ended', handlers.ended);
          el.removeEventListener('error', handlers.error);
        }
      } catch (eEv) {}
      try {
        el.pause();
        el.currentTime = 0;
      } catch (eStop) {}
    }
    fadeOutActiveSynthGain();
    if (typeof _activeBootOnEnded === 'function') {
      var cb = _activeBootOnEnded;
      _activeBootOnEnded = null;
      try { cb(); } catch (eCb) {}
    }
  }

  function playBootSynth(opts) {
    opts = opts || {};
    var done = false;
    function finishOnce() {
      if (done) return;
      done = true;
      if (_activeSynthEndTimer) {
        clearTimeout(_activeSynthEndTimer);
        _activeSynthEndTimer = null;
      }
      if (_activeBootOnEnded === finishOnce) _activeBootOnEnded = null;
      if (typeof opts.onEnded === 'function') {
        try { opts.onEnded(); } catch (eCb) {}
      }
    }
    _activeBootOnEnded = finishOnce;
    var ok = playChimeInternal(scheduleBootChime, {
      fromBoot: false,
      force: opts.force,
      onPlayed: function () {
        if (_activeSynthEndTimer) clearTimeout(_activeSynthEndTimer);
        _activeSynthEndTimer = setTimeout(finishOnce, TOTAL_DURATION_MS + 60);
        if (typeof opts.onPlayed === 'function') opts.onPlayed();
      },
      onBlocked: function () {
        if (typeof opts.onBlocked === 'function') {
          try { opts.onBlocked(); } catch (eBlk) {}
        }
      }
    });
    if (!ok && !_activeSynthEndTimer) {
      // ctx.resume() の非同期待ちでまだ再生開始していない場合もあるためここでは即 finish しない
      _activeSynthEndTimer = setTimeout(finishOnce, TOTAL_DURATION_MS + 400);
    }
    return ok;
  }

  function playBootFile(preset, opts) {
    opts = opts || {};
    stopBootSound({ keepPendingGesture: Boolean(opts.keepPendingGesture) });

    var el = preloadBootPreset(preset.id);
    if (!el && typeof global.Audio === 'function') {
      try {
        el = new global.Audio(resolvePresetAudioUrl(preset));
        el.preload = 'auto';
        _audioElCache[preset.id] = el;
      } catch (eNew) {
        el = null;
      }
    }
    if (!el) {
      return playBootSynth(opts);
    }

    var settled = false;
    var fallbackStarted = false;
    function notifyEndedOnce() {
      if (settled) return;
      settled = true;
      if (_activeBootAudio === el) {
        _activeBootAudio = null;
        _activeBootAudioHandlers = null;
      }
      if (_activeBootOnEnded === notifyEndedOnce) _activeBootOnEnded = null;
      try {
        el.removeEventListener('ended', onEnded);
        el.removeEventListener('error', onError);
      } catch (eEv) {}
      if (typeof opts.onEnded === 'function') {
        try { opts.onEnded(); } catch (eCb) {}
      }
    }

    function fallbackToSynth() {
      if (fallbackStarted || settled) return;
      fallbackStarted = true;
      try {
        el.removeEventListener('ended', onEnded);
        el.removeEventListener('error', onError);
      } catch (eEv) {}
      if (_activeBootAudio === el) {
        _activeBootAudio = null;
        _activeBootAudioHandlers = null;
      }
      if (_activeBootOnEnded === notifyEndedOnce) _activeBootOnEnded = null;
      playBootSynth(opts);
    }

    function onEnded() {
      notifyEndedOnce();
    }
    function onError() {
      fallbackToSynth();
    }

    try {
      el.currentTime = 0;
    } catch (eSeek) {}
    try {
      el.volume = 0.92;
    } catch (eVol) {}

    _activeBootAudio = el;
    _activeBootOnEnded = notifyEndedOnce;
    _activeBootAudioHandlers = { ended: onEnded, error: onError };
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', onError);

    try {
      var playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(function () {
            if (!settled && typeof opts.onPlayed === 'function') opts.onPlayed();
          })
          .catch(function (err) {
            var errName = err && err.name ? String(err.name) : '';
            if (errName === 'NotAllowedError' || errName === 'AbortError') {
              // 自動再生ブロック／ユーザー停止時はシンセへフォールバックせず静かに解除
              if (_activeBootAudio === el) notifyEndedOnce();
              if (errName === 'NotAllowedError' && typeof opts.onBlocked === 'function') {
                try { opts.onBlocked(); } catch (eBlk) {}
              }
              return;
            }
            fallbackToSynth();
          });
        return true;
      }
      if (typeof opts.onPlayed === 'function') opts.onPlayed();
      return true;
    } catch (ePlay) {
      var name = ePlay && ePlay.name ? String(ePlay.name) : '';
      if (name === 'NotAllowedError' || name === 'AbortError') {
        notifyEndedOnce();
        if (name === 'NotAllowedError' && typeof opts.onBlocked === 'function') {
          try { opts.onBlocked(); } catch (eBlk) {}
        }
        return false;
      }
      fallbackToSynth();
      return false;
    }
  }

  function playChimeInternal(scheduleFn, opts) {
    opts = opts || {};
    if (opts.fromBoot && !opts.ignoreMute && isSoundMutedForBoot()) return false;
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
    return playChimeInternal(scheduleNotificationChime, opts);
  }

  function disarmPendingGestureBoot() {
    if (typeof _pendingGestureBootDisarm === 'function') {
      var disarm = _pendingGestureBootDisarm;
      _pendingGestureBootDisarm = null;
      try { disarm(); } catch (e) {}
    }
  }

  function armPendingGestureBoot(presetId, ignoreMute, onPlayed) {
    disarmPendingGestureBoot();
    var events = ['pointerdown', 'touchstart', 'click', 'keydown'];
    var fired = false;

    function cleanup() {
      events.forEach(function (ev) {
        try { global.removeEventListener(ev, onFirstGesture, true); } catch (e) {}
      });
    }

    function onFirstGesture() {
      if (fired) return;
      fired = true;
      disarmPendingGestureBoot();
      var ctx = ensureAudioContext();
      if (ctx && ctx.state !== 'running') {
        primeAudioContext(ctx);
      }
      playBoot({
        fromBoot: true,
        presetId: presetId,
        ignoreMute: Boolean(ignoreMute),
        force: true,
        onPlayed: onPlayed
      });
    }

    _pendingGestureBootDisarm = cleanup;
    events.forEach(function (ev) {
      try {
        global.addEventListener(ev, onFirstGesture, { capture: true, passive: true });
      } catch (e) {
        global.addEventListener(ev, onFirstGesture, true);
      }
    });
  }

  function playBoot(opts) {
    opts = opts || {};
    if (opts.fromBoot && !opts.ignoreMute && isSoundMutedForBoot()) return false;
    var preset = findBootPreset(opts.presetId || getBootPresetId());
    if (preset.type === 'silent') {
      stopBootSound();
      if (typeof opts.onEnded === 'function') {
        try { opts.onEnded(); } catch (eCb) {}
      }
      return false;
    }
    if (preset.type === 'file') {
      return playBootFile(preset, opts);
    }
    stopBootSound({ keepPendingGesture: Boolean(opts.keepPendingGesture) });
    return playBootSynth(opts);
  }

  function previewBootPreset(id, opts) {
    opts = opts || {};
    disarmPendingGestureBoot();
    var merged = {
      presetId: id,
      force: true,
      ignoreMute: true,
      fromBoot: false,
      onPlayed: opts.onPlayed,
      onEnded: opts.onEnded
    };
    return playBoot(merged);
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
    style.textContent =
      'html.pm-splash-active::before{' +
      '  content:"";position:fixed;inset:0;z-index:39999;background:#040608;pointer-events:auto;' +
      '}' +
      '#' + SPLASH_EL_ID + '{' +
      '  position:fixed;inset:0;z-index:40000;background:#040608;' +
      '  display:flex;align-items:center;justify-content:center;' +
      '  overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none;' +
      '  opacity:1;transition:opacity 1000ms cubic-bezier(0.22,0.61,0.36,1);' +
      '}' +
      '#' + SPLASH_EL_ID + ' .pm-boot-backdrop{' +
      '  position:absolute;inset:0;' +
      '  background:radial-gradient(circle at 50% 48%, rgba(27,94,32,0.22) 0%, rgba(4,6,8,0) 58%);' +
      '  opacity:0;animation:pmBootBackdropIn 1.4s ease-out 0.12s forwards;' +
      '}' +
      '#' + SPLASH_EL_ID + ' .pm-boot-stage{' +
      '  position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      '  transform:scale(1);transition:transform 1000ms cubic-bezier(0.22,0.61,0.36,1);' +
      '}' +
      '#' + SPLASH_EL_ID + ' .pm-boot-glow{' +
      '  position:absolute;width:min(76vw,340px);height:min(76vw,340px);border-radius:50%;' +
      '  background:radial-gradient(circle, rgba(76,175,80,0.42) 0%, rgba(27,94,32,0.18) 46%, rgba(4,6,8,0) 74%);' +
      '  opacity:0;transform:scale(0.55);pointer-events:none;' +
      '  animation:pmBootGlowIn 1.6s cubic-bezier(0.22,0.61,0.36,1) 0.22s forwards;' +
      '}' +
      '#' + SPLASH_EL_ID + ' .pm-boot-ring{' +
      '  position:absolute;width:min(40vw,160px);height:min(40vw,160px);border-radius:50%;' +
      '  border:1.5px solid rgba(129,199,132,0.62);opacity:0;transform:scale(0.76);' +
      '  pointer-events:none;' +
      '  animation:pmBootRingExpand 1.35s cubic-bezier(0.16,1,0.3,1) 0.62s forwards;' +
      '}' +
      '#' + SPLASH_EL_ID + ' .pm-boot-icon-wrap{' +
      '  position:relative;width:min(34vw,136px);height:min(34vw,136px);border-radius:28px;' +
      '  overflow:hidden;background:#0a0f0c;' +
      '  box-shadow:0 0 42px rgba(76,175,80,0.42), 0 18px 42px rgba(0,0,0,0.88);' +
      '  opacity:0;transform:scale(0.72) translateY(14px);filter:brightness(0.06) blur(10px);' +
      '  animation:pmBootIconEmerge 1.35s cubic-bezier(0.22,0.61,0.36,1) 0.25s forwards;' +
      '  will-change:transform,opacity,filter;' +
      '}' +
      '#' + SPLASH_EL_ID + ' .pm-boot-icon{' +
      '  width:100%;height:100%;object-fit:cover;display:block;' +
      '}' +
      '#' + SPLASH_EL_ID + ' .pm-boot-title{' +
      '  position:relative;margin-top:22px;font-family:sans-serif;font-size:24px;font-weight:800;' +
      '  letter-spacing:0.14em;color:#f1f8e9;text-shadow:0 2px 18px rgba(76,175,80,0.45);' +
      '  opacity:0;transform:translateY(10px);' +
      '  animation:pmBootTextIn 0.75s ease-out 0.85s forwards;' +
      '}' +
      '#' + SPLASH_EL_ID + ' .pm-boot-sub{' +
      '  position:relative;margin-top:6px;font-family:sans-serif;font-size:12px;font-weight:600;' +
      '  letter-spacing:0.22em;color:rgba(200,230,201,0.78);' +
      '  opacity:0;transform:translateY(10px);' +
      '  animation:pmBootTextIn 0.75s ease-out 0.96s forwards;' +
      '}' +
      '#' + SPLASH_EL_ID + ' .pm-boot-tap-hint{' +
      '  position:absolute;bottom:max(34px, calc(env(safe-area-inset-bottom, 0px) + 24px));left:50%;' +
      '  transform:translateX(-50%);background:rgba(20,32,24,0.82);' +
      '  border:1px solid rgba(129,199,132,0.45);color:#c8e6c9;' +
      '  font-family:sans-serif;font-size:12px;font-weight:600;letter-spacing:0.04em;' +
      '  padding:7px 14px;border-radius:999px;white-space:nowrap;pointer-events:none;' +
      '  opacity:0;transition:opacity 0.25s ease;' +
      '}' +
      '#' + SPLASH_EL_ID + ' .pm-boot-tap-hint.is-visible{' +
      '  opacity:1;' +
      '}' +
      '#' + SPLASH_EL_ID + '.is-fading{' +
      '  opacity:0;' +
      '}' +
      '#' + SPLASH_EL_ID + '.is-fading .pm-boot-stage{' +
      '  transform:scale(1.04);' +
      '}' +
      '@keyframes pmBootBackdropIn{' +
      '  0%{opacity:0;}100%{opacity:1;}' +
      '}' +
      '@keyframes pmBootGlowIn{' +
      '  0%{opacity:0;transform:scale(0.55);}' +
      '  60%{opacity:1;transform:scale(1.12);}' +
      '  100%{opacity:0.85;transform:scale(1.0);}' +
      '}' +
      '@keyframes pmBootRingExpand{' +
      '  0%{opacity:0;transform:scale(0.76);}' +
      '  28%{opacity:0.55;}' +
      '  100%{opacity:0;transform:scale(1.52);}' +
      '}' +
      '@keyframes pmBootIconEmerge{' +
      '  0%{opacity:0;transform:scale(0.72) translateY(14px);filter:brightness(0.06) blur(10px);}' +
      '  58%{opacity:0.94;transform:scale(1.03) translateY(-2px);filter:brightness(1.12) blur(0px);}' +
      '  100%{opacity:1;transform:scale(1) translateY(0);filter:brightness(1) blur(0px);}' +
      '}' +
      '@keyframes pmBootTextIn{' +
      '  0%{opacity:0;transform:translateY(10px);}' +
      '  100%{opacity:1;transform:translateY(0);}' +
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

  function removeSplashElement() {
    clearSplashTimers();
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
      '<div class="pm-boot-backdrop"></div>' +
      '<div class="pm-boot-stage">' +
      '  <div class="pm-boot-glow"></div>' +
      '  <div class="pm-boot-ring"></div>' +
      '  <div class="pm-boot-icon-wrap">' +
      '    <img class="pm-boot-icon" src="' + escapeHtml(iconSrc) + '" alt="情熱MAP" decoding="async" fetchpriority="high">' +
      '  </div>' +
      '  <div class="pm-boot-title">情熱MAP</div>' +
      (subText ? '  <div class="pm-boot-sub">' + escapeHtml(subText) + '</div>' : '') +
      '</div>' +
      '<div class="pm-boot-tap-hint">🔊 タップで起動音を再生</div>';

    document.body.appendChild(el);
    var tapHintEl = el.querySelector ? el.querySelector('.pm-boot-tap-hint') : null;

    var targetPreset = findBootPreset(opts.presetId || getBootPresetId());
    if (targetPreset.type === 'file') {
      preloadBootPreset(targetPreset.id);
    }

    var played = false;
    var isPreview = Boolean(opts.isPreview);
    var ignoreMute = Boolean(opts.ignoreMute);

    function markPlayed() {
      played = true;
      disarmPendingGestureBoot();
      if (tapHintEl) tapHintEl.classList.remove('is-visible');
    }

    function handleBlocked() {
      if (played) return;
      if (targetPreset.type === 'silent') return;
      if (!ignoreMute && isSoundMutedForBoot()) return;
      if (tapHintEl && el.parentNode) {
        tapHintEl.classList.add('is-visible');
      }
      if (!isPreview) {
        armPendingGestureBoot(targetPreset.id, ignoreMute, markPlayed);
      }
    }

    function onSplashTap() {
      if (played) return;
      var ctx = ensureAudioContext();
      if (ctx && ctx.state !== 'running') {
        primeAudioContext(ctx);
      }
      playBoot({
        fromBoot: true,
        presetId: targetPreset.id,
        ignoreMute: ignoreMute,
        force: true,
        keepPendingGesture: true,
        onPlayed: markPlayed
      });
    }
    el.addEventListener('pointerdown', onSplashTap, { once: true, passive: true });
    el.addEventListener('touchstart', onSplashTap, { once: true, passive: true });

    // 起動音連動（自動再生許可時は50ms後に即再生、ブロック時はヒント＋初回タップ待機）
    _activeTimers.push(setTimeout(function () {
      if (played) return;
      playBoot({
        fromBoot: true,
        presetId: targetPreset.id,
        ignoreMute: ignoreMute,
        onPlayed: markPlayed,
        onBlocked: handleBlocked
      });
    }, 50));

    // 2.05s：最後の1秒フェードアウト開始（音と完全同期）
    _activeTimers.push(setTimeout(function () {
      try { document.documentElement.classList.remove('pm-splash-active'); } catch (e) {}
      if (el.parentNode) el.classList.add('is-fading');
    }, FADE_START_MS));

    // 2.20s：見え始めた下画面を操作可能にする
    _activeTimers.push(setTimeout(function () {
      if (el.parentNode) el.style.pointerEvents = 'none';
    }, POINTER_RELEASE_MS));

    // 3.08s：DOM 削除
    _activeTimers.push(setTimeout(function () {
      removeSplashElement();
    }, REMOVE_MS));

    // 3.50s：保険の強制削除
    _activeTimers.push(setTimeout(function () {
      removeSplashElement();
    }, SAFETY_REMOVE_MS));
  }

  function initBootSplash() {
    unlockAudioContextOnce();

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
    playBoot: playBoot,
    stopBoot: stopBootSound,
    previewBootPreset: previewBootPreset,
    getBootPresets: getBootPresets,
    getBootPresetId: getBootPresetId,
    setBootPresetId: setBootPresetId,
    unlock: unlockAudioContextOnce,
    ensureContext: ensureAudioContext,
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
