/**
 * 情熱MAP 通知・気象アラート UI (notifications.js)
 *   - ① アプリ内通知（バナー + 🔔お知らせ連携）
 *   - ② メール通知・③ Web Push 通知の設定モーダル
 *   - 送信先・チェック時刻・判定条件・判定地点のカスタマイズ
 */
(function (global) {
  'use strict';

  const RAIN_CACHE_TTL_MS = 15 * 60 * 1000;
  const HV_CACHE_TTL_MS = 15 * 60 * 1000;
  const MARKET_SURGE_CACHE_TTL_MS = 30 * 60 * 1000;
  const TIME_SLOTS = [
    '06:00', '07:00', '08:00', '09:00', '10:00', '11:00',
    '12:00', '13:00', '14:00', '15:00', '16:00', '17:00',
    '18:00', '19:00', '20:00', '21:00', '22:00'
  ];
  const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'];
  const OFFSET_PRESETS = [0, 5, 10, 15, 30, 45, 60, 90, 120];
  const DEADLINE_OFFSET_PRESETS = [0, 15, 30, 45, 60, 90, 120, 180];
  const DEADLINE_PREP_PRESETS = [0, 30, 45, 60, 90, 120, 180];
  const DEADLINE_COLOR_PRESETS = ['#e65100', '#d32f2f', '#1565c0', '#2e7d32', '#6a1b9a', '#00838f', '#ad1457', '#f57f17'];
  const SD_SHIPPING_KW_RE = /出荷|荷造|袋詰|梱包|ラベル|積込|納品|配送|集荷|選別|調整|パッキング/;
  const SD_HARVEST_KW_RE = /収穫/;
  const REMINDER_CATEGORIES = [
    { key: 'shipping', label: '出荷前', icon: '🚚' },
    { key: 'work', label: '作業', icon: '🚜' },
    { key: 'meeting', label: '朝礼・連絡', icon: '📢' },
    { key: 'other', label: 'その他', icon: '⏰' }
  ];
  const MAJOR_MARKET_CROPS = [
    'キャベツ', 'はくさい', 'だいこん', 'ブロッコリー', 'レタス', 'ほうれん草',
    'こまつな', 'にんじん', 'ねぎ', 'たまねぎ', 'じゃがいも', 'トマト',
    'きゅうり', 'なす', 'ピーマン', 'かぼちゃ', 'スイートコーン', 'えだまめ'
  ];
  const MARKET_REGION_OPTIONS = [
    { key: 'auto', label: '自動（農園の既定市場）' },
    { key: 'tokyo', label: '東京・大田' },
    { key: 'tokyo_toyosu', label: '東京・豊洲' },
    { key: 'osaka', label: '大阪・本場' },
    { key: 'osaka_tobu', label: '大阪・東部' },
    { key: 'hokkaido', label: '北海道・札幌' },
    { key: 'miyagi', label: '宮城・仙台' },
    { key: 'kanagawa', label: '神奈川・横浜' },
    { key: 'ishikawa', label: '石川・金沢' },
    { key: 'aichi', label: '愛知・名古屋' },
    { key: 'kyoto', label: '京都' },
    { key: 'hyogo', label: '兵庫・神戸' },
    { key: 'hiroshima', label: '広島' },
    { key: 'kagawa', label: '香川・高松' },
    { key: 'fukuoka', label: '福岡' },
    { key: 'fukuoka_kitakyushu', label: '北九州' },
    { key: 'okinawa', label: '沖縄' }
  ];
  const VALID_TAB_KEYS = [
    'personal_reminders',
    'personal_prefs',
    'org_reminders',
    'shipping_deadlines',
    'broadcast',
    'growth_alert',
    'photo_anomaly_alert',
    'daily_morning_brief',
    'daily_evening_summary',
    'attendance_missing',
    'clock_out_missing',
    'rain_tomorrow',
    'house_ventilation',
    'market_price_surge',
    'find_hub_sudden_move',
    'device_status'
  ];
  const NOTIFY_NAV_GROUPS = [
    {
      key: 'personal',
      label: '自分の通知',
      items: [
        { key: 'personal_reminders', label: '個人リマインダー' },
        { key: 'personal_prefs', label: '通知音・受け取り方' }
      ]
    },
    {
      key: 'reminders',
      label: 'リマインダー',
      items: [
        { key: 'org_reminders', label: '一斉リマインダー' },
        { key: 'shipping_deadlines', label: '出荷締切' },
        { key: 'broadcast', label: '今すぐ一斉送信' }
      ]
    },
    {
      key: 'ops',
      label: '現場の自動通知',
      items: [
        { key: 'growth_alert', label: '生育チェック' },
        { key: 'photo_anomaly_alert', label: 'AI写真異常' },
        { key: 'daily_morning_brief', label: '朝の予定連絡' },
        { key: 'daily_evening_summary', label: '夕方のまとめ' },
        { key: 'attendance_missing', label: '未出勤' },
        { key: 'clock_out_missing', label: '未退勤' }
      ]
    },
    {
      key: 'weather',
      label: '天候と設備',
      items: [
        { key: 'rain_tomorrow', label: '雨予報' },
        { key: 'house_ventilation', label: 'ハウス換気' },
        { key: 'market_price_surge', label: '相場高騰' },
        { key: 'find_hub_sudden_move', label: 'Find急移動', findOnly: true }
      ]
    },
    {
      key: 'system',
      label: '端末と履歴',
      items: [
        { key: 'device_status', label: '端末と履歴' }
      ]
    }
  ];
  const PHOTO_ANOMALY_ISSUE_OPTIONS = [
    { key: 'pest_disease', label: '病害虫・病斑', icon: '🐛' },
    { key: 'growth_env', label: '生育不良・圃場トラブル', icon: '🌿' },
    { key: 'quality_pack', label: '品質不良・梱包不備', icon: '📦' },
    { key: 'equipment_safety', label: '農機・設備・安全異常', icon: '🔧' }
  ];
  const PHOTO_ANOMALY_CATEGORY_OPTIONS = [
    { key: 'field_photos', label: '圃場・作業' },
    { key: 'sign_photos', label: '看板' },
    { key: 'machine_photos', label: '農機' },
    { key: 'vehicle_photos', label: '車両' },
    { key: 'tool_photos', label: '道具' },
    { key: 'material_photos', label: '資材' },
    { key: 'manual_photos', label: 'マニュアル' },
    { key: 'other', label: '受信箱・その他' }
  ];
  const GROWTH_CHECK_OPTIONS = [
    { key: 'harvestReady', label: '収穫可能', icon: '🧺' },
    { key: 'mowing', label: '草刈り必要', icon: '🌿' },
    { key: 'bug', label: '虫発生', icon: '🐛' },
    { key: 'disease', label: '病気発生', icon: '🦠' },
    { key: 'discoloration', label: '変色・変形発生', icon: '⚠️' }
  ];
  const DAILY_MORNING_TIME_PRESETS = ['05:30', '06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00'];
  const DAILY_EVENING_TIME_PRESETS = ['15:00', '15:30', '16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '20:00'];
  const ATTENDANCE_MISSING_TIME_PRESETS = ['07:00', '07:30', '08:00', '08:15', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00'];
  const CLOCK_OUT_MISSING_TIME_PRESETS = ['16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '21:00'];

  function getDefaultRuleKey() {
    try {
      const p = String((window.location && window.location.pathname) || '').toLowerCase();
      if (p.indexOf('worker') >= 0) return 'personal_reminders';
    } catch (e) {}
    return 'org_reminders';
  }

  const DEFAULT_SOUND_PRESET = 'soft';
  const SOUND_PRESETS = [
    { key: 'soft', label: 'やわらかい' },
    { key: 'wood', label: '木の音' },
    { key: 'bell', label: 'やさしいベル' },
    { key: 'drop', label: 'ぽん' },
    { key: 'clear', label: 'はっきり' }
  ];

  function normalizeSoundPreset(raw) {
    if (global.PassionMapChime && typeof global.PassionMapChime.normalizePreset === 'function') {
      return global.PassionMapChime.normalizePreset(raw);
    }
    const key = String(raw == null ? '' : raw).trim();
    return SOUND_PRESETS.some(function (item) { return item.key === key; }) ? key : DEFAULT_SOUND_PRESET;
  }

  function listSoundPresets() {
    if (global.PassionMapChime && typeof global.PassionMapChime.listPresets === 'function') {
      const list = global.PassionMapChime.listPresets();
      if (Array.isArray(list) && list.length) return list;
    }
    return SOUND_PRESETS.slice();
  }

  function buildDefaultPersonalSettings() {
    return {
      soundEnabled: true,
      soundPreset: DEFAULT_SOUND_PRESET,
      browserNotifEnabled: true,
      muteOrgReminders: false,
      reminders: []
    };
  }

  function buildDefaultBroadcastDraft() {
    return {
      title: '',
      body: '',
      category: 'shipping',
      channels: { inApp: true, email: false, webPush: true },
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
  }

  function reminderCategoryMeta(cat) {
    const hit = REMINDER_CATEGORIES.find(function (c) { return c.key === cat; });
    return hit || REMINDER_CATEGORIES[3];
  }

  function newReminderId() {
    return 'rem_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function normalizeHHMMClient(raw, fallback) {
    const m = String(raw == null ? '' : raw).trim().match(/^(\d{1,2}):(\d{1,2})$/);
    if (!m) return fallback || '11:00';
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (!isFinite(h) || h < 0 || h > 23 || !isFinite(min) || min < 0 || min > 59) return fallback || '11:00';
    return pad2(Math.floor(h)) + ':' + pad2(Math.floor(min));
  }

  function computeFireTimesPreview(targetTime, offsets) {
    const norm = normalizeHHMMClient(targetTime, '11:00');
    const parts = norm.split(':');
    const baseMin = Number(parts[0]) * 60 + Number(parts[1]);
    const list = (Array.isArray(offsets) ? offsets : [30]).slice().sort(function (a, b) { return b - a; });
    return list.map(function (off) {
      const n = Math.max(0, Math.min(180, Math.round(Number(off) || 0)));
      const raw = baseMin - n;
      const wrapped = ((raw % 1440) + 1440) % 1440;
      const hhmm = pad2(Math.floor(wrapped / 60)) + ':' + pad2(wrapped % 60);
      return (raw < 0 ? '前日 ' : '') + hhmm + (n === 0 ? '（ちょうど）' : '（' + n + '分前）');
    });
  }

  function ensureDraftReminders(settings) {
    if (!settings || typeof settings !== 'object') return;
    if (!Array.isArray(settings.reminders)) settings.reminders = [];
  }

  function ensurePersonalDraft(ps) {
    if (!ps || typeof ps !== 'object') return buildDefaultPersonalSettings();
    if (typeof ps.soundEnabled !== 'boolean') ps.soundEnabled = true;
    ps.soundPreset = normalizeSoundPreset(ps.soundPreset);
    if (typeof ps.browserNotifEnabled !== 'boolean') ps.browserNotifEnabled = true;
    if (typeof ps.muteOrgReminders !== 'boolean') ps.muteOrgReminders = false;
    if (!Array.isArray(ps.reminders)) ps.reminders = [];
    return ps;
  }

  function buildReminderPreset(presetKey, includeRecipients) {
    let base;
    if (presetKey === 'shipping') {
      base = {
        id: newReminderId(),
        title: '出荷準備',
        message: '出荷の荷造り・積込・ラベル確認をお願いします。',
        category: 'shipping',
        enabled: true,
        targetTime: '11:00',
        offsetsMinutes: [30, 15],
        daysOfWeek: [1, 2, 3, 4, 5, 6],
        channels: { inApp: true, email: false, webPush: true },
        sound: true
      };
    } else if (presetKey === 'morning') {
      base = {
        id: newReminderId(),
        title: '朝礼・作業開始',
        message: '本日の作業分担と安全確認を行います。',
        category: 'meeting',
        enabled: true,
        targetTime: '08:00',
        offsetsMinutes: [10],
        daysOfWeek: [1, 2, 3, 4, 5, 6],
        channels: { inApp: true, email: false, webPush: true },
        sound: true
      };
    } else if (presetKey === 'watering') {
      base = {
        id: newReminderId(),
        title: '灌水・ハウス見回り',
        message: 'ハウスの温度・換気状態と灌水状況を確認してください。',
        category: 'work',
        enabled: true,
        targetTime: '15:00',
        offsetsMinutes: [15],
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        channels: { inApp: true, email: false, webPush: true },
        sound: true
      };
    } else {
      base = {
        id: newReminderId(),
        title: 'リマインダー',
        message: '',
        category: 'other',
        enabled: true,
        targetTime: '10:00',
        offsetsMinutes: [15],
        daysOfWeek: [1, 2, 3, 4, 5, 6],
        channels: { inApp: true, email: false, webPush: true },
        sound: true
      };
    }
    if (includeRecipients) {
      base.recipients = { mode: 'all', memberIds: [], extraEmails: [] };
    }
    return base;
  }

  function syncSoundEnabledPref(enabled) {
    try {
      localStorage.setItem('pmSoundEnabled', enabled === false ? '0' : '1');
    } catch (e) {}
  }

  function syncSoundPresetPref(preset) {
    const key = normalizeSoundPreset(preset);
    try {
      localStorage.setItem('pmSoundPreset', key);
    } catch (e) {}
    if (global.PassionMapChime && typeof global.PassionMapChime.setPreset === 'function') {
      global.PassionMapChime.setPreset(key);
    }
    return key;
  }

  function applyPersonalSoundPrefs(ps) {
    const normalized = ensurePersonalDraft(ps);
    syncSoundEnabledPref(normalized.soundEnabled);
    syncSoundPresetPref(normalized.soundPreset);
    return normalized;
  }

  function currentSoundPreset() {
    if (state.config && state.config.personalSettings) {
      return normalizeSoundPreset(ensurePersonalDraft(state.config.personalSettings).soundPreset);
    }
    try {
      const stored = localStorage.getItem('pmSoundPreset');
      if (stored) return normalizeSoundPreset(stored);
    } catch (e) {}
    if (state.personalDraft && state.personalDraft.soundPreset) {
      return normalizeSoundPreset(state.personalDraft.soundPreset);
    }
    return DEFAULT_SOUND_PRESET;
  }

  let _audioCtx = null;
  let _audioUnlockBound = false;
  let _audioGestureArmed = false;
  let _lastChimeAt = 0;

  function ensureAudioContext() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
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
        const res = ctx.resume();
        if (res && typeof res.catch === 'function') res.catch(function () {});
      }
    } catch (e) {}
    // iOS Safari / WebView 向けの無音バッファアンロック
    try {
      if (typeof ctx.createBuffer === 'function' && typeof ctx.createBufferSource === 'function') {
        const silentBuf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(ctx.destination);
        src.start(0);
      }
    } catch (e) {}
  }

  function unlockAudioContextOnce() {
    if (global.PassionMapChime && typeof global.PassionMapChime.unlock === 'function') {
      global.PassionMapChime.unlock();
      return;
    }
    if (_audioUnlockBound) return;
    _audioUnlockBound = true;

    const unlockEvents = ['pointerdown', 'touchstart', 'click', 'keydown'];

    function disarmGestures() {
      if (!_audioGestureArmed) return;
      _audioGestureArmed = false;
      unlockEvents.forEach(function (ev) {
        window.removeEventListener(ev, onGesture, true);
      });
    }

    function onGesture() {
      const ctx = ensureAudioContext();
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
        window.addEventListener(ev, onGesture, { capture: true, passive: true });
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

  function scheduleFallbackTone(ctx, dest, startTime, freq, duration, velocity, type) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, startTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(0.36 * velocity, startTime + 0.028);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.04);
  }

  function scheduleFieldChime(ctx, preset) {
    try {
      const key = normalizeSoundPreset(preset || currentSoundPreset());
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(key === 'clear' ? 0.72 : 0.58, ctx.currentTime);
      masterGain.connect(ctx.destination);
      const base = ctx.currentTime + 0.02;
      if (key === 'wood') {
        scheduleFallbackTone(ctx, masterGain, base + 0.00, 349.23, 0.24, 0.78, 'triangle');
        scheduleFallbackTone(ctx, masterGain, base + 0.13, 440.00, 0.24, 0.84, 'triangle');
        scheduleFallbackTone(ctx, masterGain, base + 0.26, 523.25, 0.32, 0.90, 'triangle');
      } else if (key === 'bell') {
        scheduleFallbackTone(ctx, masterGain, base + 0.00, 440.00, 0.92, 0.80, 'sine');
        scheduleFallbackTone(ctx, masterGain, base + 0.30, 659.25, 1.02, 0.86, 'sine');
      } else if (key === 'drop') {
        scheduleFallbackTone(ctx, masterGain, base, 523.25, 0.36, 0.92, 'sine');
      } else if (key === 'clear') {
        scheduleFallbackTone(ctx, masterGain, base + 0.00, 587.33, 0.20, 0.82, 'triangle');
        scheduleFallbackTone(ctx, masterGain, base + 0.14, 880.00, 0.24, 0.90, 'triangle');
        scheduleFallbackTone(ctx, masterGain, base + 0.46, 587.33, 0.20, 0.84, 'triangle');
        scheduleFallbackTone(ctx, masterGain, base + 0.60, 880.00, 0.38, 0.96, 'triangle');
      } else {
        scheduleFallbackTone(ctx, masterGain, base + 0.00, 523.25, 0.36, 0.74, 'sine');
        scheduleFallbackTone(ctx, masterGain, base + 0.16, 659.25, 0.40, 0.82, 'sine');
        scheduleFallbackTone(ctx, masterGain, base + 0.34, 783.99, 0.56, 0.88, 'sine');
      }
    } catch (e) {}
  }

  function playNotificationChime(kind, opts) {
    opts = opts || {};
    const preset = normalizeSoundPreset(opts.preset || currentSoundPreset());
    // 共通音源 PassionMapChime（boot-splash.js）の通知音を優先利用
    if (global.PassionMapChime && typeof global.PassionMapChime.playNotification === 'function') {
      global.PassionMapChime.playNotification({ kind: kind, preset: preset, force: Boolean(opts.force) });
      return;
    }
    void kind;
    try {
      const nowMs = Date.now();
      if (!opts.force && nowMs - _lastChimeAt < 180) return;
      _lastChimeAt = nowMs;

      const ctx = ensureAudioContext();
      if (!ctx) return;
      if (ctx.state === 'running') {
        scheduleFieldChime(ctx, preset);
      } else {
        Promise.resolve(ctx.resume())
          .then(function () {
            if (ctx.state === 'running') {
              scheduleFieldChime(ctx, preset);
            }
          })
          .catch(function () {});
      }
    } catch (e) {}
  }

  const state = {
    config: null,
    draft: null,
    personalDraft: buildDefaultPersonalSettings(),
    broadcastDraft: buildDefaultBroadcastDraft(),
    activeRuleKey: getDefaultRuleKey(),
    expandedReminderIds: { personal: {}, org: {} },
    expandedDeadlineIds: {},
    expandedFolds: { location: false, test: false },
    memberSearch: '',
    hvShowAllFields: false,
    hvFieldSearch: '',
    hvFieldsCacheByOrg: {},
    customCropInput: '',
    loading: false,
    findInUse: null,
    saving: false,
    savingPersonal: false,
    busyAction: '',
    statusBox: null,
    localPushSubscribed: false,
    localPushEndpoint: '',
    androidPushStatus: null,
    initTriggered: false,
    deepLinkHandled: false,
    hvPollTimer: null,
    activeHouseVentInfo: null,
    activeHouseVentMinimized: false,
    deferredHouseVent: null,
    tutorialListenerBound: false,
    reminderTickTimer: null,
    deliveryPollTimer: null,
    shippingDeadlines: [],
    shippingDeadlinesDraft: [],
    sdCropCandidates: [],
    sdDestCandidates: [],
    sdFilterQuery: '',
    sdLoaded: false,
    sdLoadingPromise: null,
    savingDeadlines: false
  };

  function buildDefaultRainRule() {
    return {
      key: 'rain_tomorrow',
      name: '明日の雨予報アラート',
      description: '明日の予想降水量が基準値以上の場合に通知します',
      enabled: true,
      condition: { minRainMm: 5, minProbPct: 0, dayOffset: 1 },
      schedule: { times: ['18:00'], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
      channels: { inApp: true, email: true, webPush: true },
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
  }

  function buildDefaultHouseVentRule() {
    return {
      key: 'house_ventilation',
      name: 'ハウス換気（外気温）アラート',
      description: '外気温が設定温度を超過・下回ったとき、または近づいたときにハウスの開閉を通知します',
      enabled: false,
      condition: {
        openTempC: 22,
        closeTempC: 15,
        sustainMinutes: 30,
        forecastEnabled: true,
        forecastLeadMinutes: 60,
        forecastMarginC: 2.0,
        cooldownMinutes: 120,
        houseFieldIds: []
      },
      schedule: {
        activeStartHour: 6,
        activeEndHour: 20,
        checkIntervalMinutes: 15,
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6]
      },
      channels: { inApp: true, email: true, webPush: true },
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
  }

  function buildDefaultMarketSurgeRule() {
    return {
      key: 'market_price_surge',
      name: '相場値上がり予測アラート',
      description: '天候（主産地リスク）と市場データ（価格推移・入荷量・季節指数）から、直近で値上がりしそうな作物を通知します',
      enabled: false,
      condition: {
        crops: ['キャベツ', 'トマト', 'きゅうり', 'レタス', 'ブロッコリー'],
        marketRegion: 'auto',
        minRisePct: 10,
        requireWeatherFactor: false,
        cooldownHours: 24
      },
      schedule: { times: ['10:00'], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
      channels: { inApp: true, email: true, webPush: true },
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
  }

  function buildDefaultFindHubMoveRule() {
    return {
      key: 'find_hub_sudden_move',
      name: 'Find急移動アラート',
      description: 'Findタグが静止位置から5分以内に100m以上動いたときに通知します',
      enabled: true,
      condition: {
        minDistanceM: 100,
        windowMinutes: 5,
        stationaryMaxM: 25,
        cooldownMinutes: 15
      },
      schedule: { times: [], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
      channels: { inApp: true, email: false, webPush: true },
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
  }

  function buildDefaultGrowthAlertRule() {
    return {
      key: 'growth_alert',
      name: '生育記録チェック通知',
      description: '生育記録で「収穫可能・草刈り必要・虫発生・病気発生・変色・変形発生」にチェックが入ったとき、アプリ内とスマホへ即時通知します',
      enabled: true,
      condition: {
        triggerKeys: ['harvestReady', 'mowing', 'bug', 'disease', 'discoloration'],
        notifyOnEdit: false
      },
      schedule: { times: [], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
      channels: { inApp: true, email: false, webPush: true },
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
  }

  function buildDefaultDailyMorningRule() {
    return {
      key: 'daily_morning_brief',
      name: '朝の作業予定連絡',
      description: '毎朝、今日やる作業予定・期限超過・進行中の継続作業をまとめてアプリ内とスマホへ連絡します',
      enabled: true,
      condition: {
        includeOverdue: true,
        includeMidWork: true,
        includeOutsource: true,
        skipIfEmpty: false
      },
      schedule: { times: ['07:00'], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
      channels: { inApp: true, email: false, webPush: true },
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
  }

  function buildDefaultDailyEveningRule() {
    return {
      key: 'daily_evening_summary',
      name: '夕方の作業まとめ・進捗報告',
      description: '毎夕方、今日の作業実績・進行中の状況・生育チェック・明日の予定をまとめて報告します',
      enabled: true,
      condition: {
        includeGrowthAlerts: true,
        includeInProgress: true,
        includeTomorrowPreview: true,
        skipIfEmpty: false
      },
      schedule: { times: ['17:00'], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
      channels: { inApp: true, email: false, webPush: true },
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
  }

  function buildDefaultAttendanceMissingRule() {
    return {
      key: 'attendance_missing',
      name: '出勤日の未出勤アラート',
      description: '今日が出勤日なのに出勤打刻されていないスタッフがいるとき、本人と管理者へ通知します',
      enabled: true,
      condition: {
        notifySelf: true,
        notifyManagers: true,
        respectShiftExclude: true,
        excludeMemberIds: []
      },
      schedule: { times: ['08:30'], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
      channels: { inApp: true, email: false, webPush: true },
      recipients: { mode: 'admins', memberIds: [], extraEmails: [] }
    };
  }

  function buildDefaultClockOutMissingRule() {
    return {
      key: 'clock_out_missing',
      name: '退勤時刻の未退勤アラート',
      description: '出勤打刻済みで退勤時刻になっても退勤されていないスタッフがいるとき、本人と管理者へ通知します',
      enabled: true,
      condition: {
        useShiftWorkEnd: true,
        graceMinutes: 0,
        notifySelf: true,
        notifyManagers: true,
        respectShiftExclude: true,
        excludeMemberIds: []
      },
      schedule: { times: [], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
      channels: { inApp: true, email: false, webPush: true },
      recipients: { mode: 'admins', memberIds: [], extraEmails: [] }
    };
  }

  function buildDefaultPhotoAnomalyRule() {
    return {
      key: 'photo_anomaly_alert',
      name: 'AI写真異常検知アラート',
      description: '情熱MAPへ登録された写真をGemini Decisionで自動解析し、病害虫・生育不良・梱包不備・破損など問題がありそうな写真だけ通知します',
      enabled: true,
      condition: {
        triggerKeys: ['pest_disease', 'growth_env', 'quality_pack', 'equipment_safety'],
        categories: ['field_photos', 'sign_photos', 'machine_photos', 'vehicle_photos', 'tool_photos', 'material_photos', 'manual_photos', 'other'],
        minProbability: 0.70,
        minSeverity: 3
      },
      schedule: { times: [], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
      channels: { inApp: true, email: false, webPush: true },
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
  }

  function ensureDraftRules(settings) {
    if (!settings || typeof settings !== 'object') return;
    if (!Array.isArray(settings.rules)) settings.rules = [];
    if (!settings.rules.some(function (r) { return r && r.key === 'rain_tomorrow'; })) {
      settings.rules.unshift(buildDefaultRainRule());
    }
    if (!settings.rules.some(function (r) { return r && r.key === 'house_ventilation'; })) {
      settings.rules.push(buildDefaultHouseVentRule());
    } else {
      const hvExist = settings.rules.find(function (r) { return r && r.key === 'house_ventilation'; });
      if (hvExist && hvExist.condition && !Array.isArray(hvExist.condition.houseFieldIds)) {
        hvExist.condition.houseFieldIds = [];
      }
    }
    if (!settings.rules.some(function (r) { return r && r.key === 'market_price_surge'; })) {
      settings.rules.push(buildDefaultMarketSurgeRule());
    }
    if (!settings.rules.some(function (r) { return r && r.key === 'find_hub_sudden_move'; })) {
      settings.rules.push(buildDefaultFindHubMoveRule());
    }
    if (!settings.rules.some(function (r) { return r && r.key === 'growth_alert'; })) {
      settings.rules.push(buildDefaultGrowthAlertRule());
    }
    if (!settings.rules.some(function (r) { return r && r.key === 'photo_anomaly_alert'; })) {
      settings.rules.push(buildDefaultPhotoAnomalyRule());
    }
    if (!settings.rules.some(function (r) { return r && r.key === 'daily_morning_brief'; })) {
      settings.rules.push(buildDefaultDailyMorningRule());
    }
    if (!settings.rules.some(function (r) { return r && r.key === 'daily_evening_summary'; })) {
      settings.rules.push(buildDefaultDailyEveningRule());
    }
    if (!settings.rules.some(function (r) { return r && r.key === 'attendance_missing'; })) {
      settings.rules.push(buildDefaultAttendanceMissingRule());
    }
    if (!settings.rules.some(function (r) { return r && r.key === 'clock_out_missing'; })) {
      settings.rules.push(buildDefaultClockOutMissingRule());
    }
  }

  function getRuleByKey(settings, key) {
    const rules = (settings && Array.isArray(settings.rules)) ? settings.rules : [];
    const hit = rules.find(function (r) { return r && r.key === key; });
    if (hit) return hit;
    if (key === 'house_ventilation') return buildDefaultHouseVentRule();
    if (key === 'market_price_surge') return buildDefaultMarketSurgeRule();
    if (key === 'find_hub_sudden_move') return buildDefaultFindHubMoveRule();
    if (key === 'growth_alert') return buildDefaultGrowthAlertRule();
    if (key === 'photo_anomaly_alert') return buildDefaultPhotoAnomalyRule();
    if (key === 'daily_morning_brief') return buildDefaultDailyMorningRule();
    if (key === 'daily_evening_summary') return buildDefaultDailyEveningRule();
    if (key === 'attendance_missing') return buildDefaultAttendanceMissingRule();
    if (key === 'clock_out_missing') return buildDefaultClockOutMissingRule();
    return buildDefaultRainRule();
  }

  function getActiveDraftRule() {
    if (!state.draft) return buildDefaultRainRule();
    ensureDraftRules(state.draft);
    return getRuleByKey(state.draft, state.activeRuleKey);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function cloneJson(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function getJstYmd(offsetDays) {
    const d = new Date(Date.now() + 9 * 3600 * 1000 + (Number(offsetDays) || 0) * 86400000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function formatShortDateJa(ymd) {
    const parts = String(ymd || '').split('-');
    if (parts.length !== 3) return String(ymd || '');
    const m = Number(parts[1]);
    const d = Number(parts[2]);
    const dt = new Date(Date.UTC(Number(parts[0]), m - 1, d, 12, 0, 0));
    return m + '/' + d + ' (' + (WEEKDAY_LABELS[dt.getUTCDay()] || '') + ')';
  }

  function isEmail(s) {
    return /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/.test(String(s || '').trim());
  }

  function isAdminRoleStr(role) {
    const r = String(role || '').toLowerCase();
    return r === 'developer' || r === 'owner' || r === 'admin' || r === '管理者';
  }

  function getRoleBadgeLabel(role) {
    const r = String(role || '').toLowerCase();
    if (r === 'developer') return '開発者';
    if (r === 'owner') return 'オーナー';
    if (r === 'admin') return '管理者';
    return '作業者';
  }

  function currentUserName() {
    try {
      return (typeof currentUser !== 'undefined' && currentUser) ||
        localStorage.getItem('passionMapUserName') ||
        '';
    } catch (e) {
      return '';
    }
  }

  function hasActiveSession() {
    try {
      if (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.getSession === 'function') {
        const s = global.PassionMapSupabaseBridge.getSession();
        if (s && (s.access_token || s.accessToken || s.refresh_token)) return true;
      }
      return Boolean(localStorage.getItem('passionMapUserId') && localStorage.getItem('passionMapUserPw'));
    } catch (e) {
      return false;
    }
  }

  function isIosNonStandalone() {
    try {
      const ua = navigator.userAgent || '';
      const isIos = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (!isIos) return false;
      const standalone = window.navigator.standalone === true ||
        (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
      return !standalone;
    } catch (e) {
      return false;
    }
  }

  function detectDeviceLabel() {
    try {
      const ua = navigator.userAgent || '';
      if (/iphone/i.test(ua)) return 'iPhone PWA';
      if (/ipad/i.test(ua)) return 'iPad';
      if (/android/i.test(ua)) return 'Android 端末';
      if (/windows/i.test(ua)) return 'Windows PC';
      if (/macintosh|mac os x/i.test(ua)) return 'Mac';
      return 'ブラウザ';
    } catch (e) {
      return 'ブラウザ';
    }
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  async function callBridgeAction(action, params) {
    if (typeof global.callGAS === 'function') {
      return await global.callGAS(action, params || {}, 1, { timeoutMs: 30000 });
    }
    throw new Error('APIクライアントが準備できていません');
  }

  function readFindInUseFromHub_() {
    try {
      if (global.PassionMapFindHub && typeof global.PassionMapFindHub.isReady === 'function' && global.PassionMapFindHub.isReady()) {
        return !!global.PassionMapFindHub.isInUse();
      }
    } catch (e) {}
    return null;
  }

  function isFindNotifyVisible_() {
    if (state.findInUse === false) return false;
    const fromHub = readFindInUseFromHub_();
    if (fromHub === false) return false;
    return true;
  }

  async function refreshFindNotifyAvailability_() {
    const fromHub = readFindInUseFromHub_();
    if (fromHub !== null) {
      state.findInUse = fromHub;
      return state.findInUse;
    }
    try {
      const bundle = await callBridgeAction('findHub_getBundle', { includeAssets: false });
      if (bundle && typeof bundle.findInUse === 'boolean') {
        state.findInUse = bundle.findInUse;
      } else {
        const trackers = bundle && Array.isArray(bundle.trackers) ? bundle.trackers : [];
        state.findInUse = trackers.some(function (t) { return t && t.archived !== true; });
      }
    } catch (e) {
      if (state.findInUse == null) state.findInUse = true;
    }
    return state.findInUse;
  }

  async function getActiveSwRegistration() {
    if (!('serviceWorker' in navigator)) return null;
    try {
      const direct = await navigator.serviceWorker.getRegistration();
      if (direct) return direct;
    } catch (e) {}
    try {
      return await Promise.race([
        navigator.serviceWorker.ready,
        new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 3500); })
      ]);
    } catch (e) {
      return null;
    }
  }

  const _androidPushCallbacks = Object.create(null);
  let _androidPushCbSeq = 0;

  global.__pmAndroidPushCallback = function (callbackId, payload) {
    const fn = _androidPushCallbacks[callbackId];
    if (!fn) return;
    delete _androidPushCallbacks[callbackId];
    try {
      fn(typeof payload === 'string' ? JSON.parse(payload) : (payload || {}));
    } catch (e) {
      fn({ ok: false, error: 'parse_error', message: String(e && e.message ? e.message : e) });
    }
  };

  function getAndroidPushBridge() {
    try {
      const b = global.PassionMapAndroidPush;
      if (b && typeof b.isSupported === 'function' && b.isSupported()) return b;
    } catch (e) {}
    return null;
  }

  function isInOlderAndroidApk() {
    if (getAndroidPushBridge()) return false;
    try {
      return Boolean(
        global.PassionMapAndroidDownload ||
        global.PassionMapAndroidAuth ||
        global.JMGuideNative ||
        global.JGuideNative
      );
    } catch (e) {
      return false;
    }
  }

  function readAndroidPushStatus() {
    const bridge = getAndroidPushBridge();
    if (!bridge || typeof bridge.getStatus !== 'function') return null;
    try {
      const raw = bridge.getStatus();
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function invokeAndroidPushAsync(methodName, timeoutMs) {
    const bridge = getAndroidPushBridge();
    if (!bridge || typeof bridge[methodName] !== 'function') {
      return Promise.resolve({ ok: false, error: 'bridge_unavailable', message: 'Android Push機能が利用できません' });
    }
    const cbId = 'pmPush_' + Date.now().toString(36) + '_' + (++_androidPushCbSeq);
    const ms = Math.max(2000, Number(timeoutMs) || 15000);
    return new Promise(function (resolve) {
      const timer = setTimeout(function () {
        if (_androidPushCallbacks[cbId]) {
          delete _androidPushCallbacks[cbId];
          resolve({ ok: false, error: 'timeout', message: '端末からの応答がタイムアウトしました' });
        }
      }, ms);
      _androidPushCallbacks[cbId] = function (res) {
        clearTimeout(timer);
        resolve(res && typeof res === 'object' ? res : { ok: false, error: 'invalid_response' });
      };
      try {
        bridge[methodName](cbId);
      } catch (err) {
        clearTimeout(timer);
        delete _androidPushCallbacks[cbId];
        resolve({ ok: false, error: 'invoke_error', message: String(err && err.message ? err.message : err) });
      }
    });
  }

  function detectAndroidPushLabel(status) {
    const s = status || {};
    const appName = s.appId === 'com.jounetsumap.guide' ? 'JMGuide Android' : '情熱MAP Android';
    const model = String(s.deviceModel || '').trim();
    return model ? (appName + ' (' + model + ')') : appName;
  }

  async function syncLocalPushState(cfgOverride) {
    state.localPushSubscribed = false;
    state.localPushEndpoint = '';
    const bridge = getAndroidPushBridge();
    if (bridge) {
      const status = readAndroidPushStatus();
      state.androidPushStatus = status;
      if (!status || !status.configured || status.permission !== 'granted') return;
      let token = String(status.token || '').trim();
      if (!token) {
        const res = await invokeAndroidPushAsync('getToken', 8000);
        if (res && res.ok && res.token) {
          token = String(res.token).trim();
          status.token = token;
        }
      }
      if (!token) return;
      const endpoint = 'fcm:' + token;
      state.localPushEndpoint = endpoint;
      const cfg = cfgOverride || state.config;
      if (cfg && Array.isArray(cfg.myPushSubscriptions)) {
        state.localPushSubscribed = cfg.myPushSubscriptions.some(function (s) {
          return s && String(s.endpoint || '') === endpoint;
        });
      } else {
        try {
          state.localPushSubscribed = localStorage.getItem('pmAndroidPushEnabled') === '1';
        } catch (e) {}
      }
      return;
    }

    state.androidPushStatus = null;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    try {
      const reg = await getActiveSwRegistration();
      if (!reg || !reg.pushManager) return;
      const sub = await reg.pushManager.getSubscription();
      if (sub && sub.endpoint) {
        state.localPushSubscribed = true;
        state.localPushEndpoint = String(sub.endpoint);
      }
    } catch (e) {}
  }

  function computePolygonsCentroidFromMemory() {
    try {
      if (typeof loadedPolygons === 'undefined' || !loadedPolygons || typeof loadedPolygons !== 'object') return null;
      let sumLat = 0, sumLng = 0, count = 0;
      Object.keys(loadedPolygons).forEach(function (pid) {
        const p = loadedPolygons[pid];
        if (!p || p.isMarker || !Array.isArray(p.coords) || !p.coords.length) return;
        let fLat = 0, fLng = 0, fCnt = 0;
        p.coords.forEach(function (pt) {
          if (!pt) return;
          const lat = Array.isArray(pt) ? Number(pt[0]) : Number(pt.lat);
          const lng = Array.isArray(pt) ? Number(pt[1]) : Number(pt.lng);
          if (isFinite(lat) && isFinite(lng)) {
            fLat += lat;
            fLng += lng;
            fCnt++;
          }
        });
        if (fCnt > 0) {
          sumLat += fLat / fCnt;
          sumLng += fLng / fCnt;
          count++;
        }
      });
      if (!count) return null;
      return {
        lat: Math.round((sumLat / count) * 10000) / 10000,
        lng: Math.round((sumLng / count) * 10000) / 10000,
        label: '登録圃場の中心（' + count + '筆）'
      };
    } catch (e) {
      return null;
    }
  }

  function resolveLocationClientSide(cfg, settings) {
    const loc = (settings && settings.location) || {};
    if (loc.mode === 'custom' && loc.lat != null && loc.lng != null) {
      return { lat: Number(loc.lat), lng: Number(loc.lng), label: loc.label || ('指定地点 (' + loc.lat + ', ' + loc.lng + ')') };
    }
    const fields = (cfg && Array.isArray(cfg.fields)) ? cfg.fields : [];
    if (loc.mode === 'field' && loc.fieldId) {
      const hit = fields.find(function (f) { return f.id === loc.fieldId || f.legacyId === loc.fieldId; });
      if (hit) return { lat: hit.lat, lng: hit.lng, label: hit.name };
    }
    if (cfg && cfg.resolvedLocation && isFinite(Number(cfg.resolvedLocation.lat)) && isFinite(Number(cfg.resolvedLocation.lng))) {
      return cfg.resolvedLocation;
    }
    const mem = computePolygonsCentroidFromMemory();
    if (mem) return mem;
    if (typeof map !== 'undefined' && map && typeof map.getCenter === 'function') {
      const c = map.getCenter();
      if (c) {
        return {
          lat: Math.round(c.lat() * 10000) / 10000,
          lng: Math.round(c.lng() * 10000) / 10000,
          label: '現在の地図中心'
        };
      }
    }
    return null;
  }

  function isHouseFieldCandidate(f) {
    if (!f || typeof f !== 'object') return false;
    if (typeof f.isHouse === 'boolean') return f.isHouse;
    const st = String(f.status || '').trim();
    if (st.indexOf('未使用') >= 0) return false;
    const cond = String(f.fieldCondition || f.field_condition || '').trim();
    const nm = String(f.name || '').trim();
    if (/ハウス|施設|温室|雨よけ|トンネル/.test(cond)) return true;
    if (/施設|ハウス|温室/.test(st)) return true;
    if (
      cond.indexOf('露地') < 0 &&
      /ハウス|温室|ビニ[ーｰ]ル/.test(nm) &&
      !/ハウス(?:の)?(?:向かい|向い|前|後|裏|横|脇|隣|上|下|東|西|南|北|外|周辺)/.test(nm)
    ) {
      return true;
    }
    return false;
  }

  async function ensureEnrichedFields(cfg) {
    if (!cfg || !Array.isArray(cfg.fields)) return cfg;
    const alreadyEnriched = cfg.fields.some(function (f) { return f && typeof f.isHouse === 'boolean'; });
    if (alreadyEnriched) return cfg;
    const orgId = (cfg.org && cfg.org.id) ? String(cfg.org.id) : 'default';
    const cached = state.hvFieldsCacheByOrg && state.hvFieldsCacheByOrg[orgId];
    let enrichedList = (cached && (Date.now() - cached.at < 180000) && Array.isArray(cached.fields))
      ? cached.fields
      : null;
    if (!enrichedList) {
      try {
        const res = await callBridgeAction('notifications_getHouseFields', {});
        if (res && Array.isArray(res.fields)) {
          enrichedList = res.fields;
          if (!state.hvFieldsCacheByOrg) state.hvFieldsCacheByOrg = {};
          state.hvFieldsCacheByOrg[orgId] = { at: Date.now(), fields: enrichedList };
        }
      } catch (e) {
        console.warn('ensureEnrichedFields:', e);
      }
    }
    if (Array.isArray(enrichedList) && enrichedList.length) {
      const byId = Object.create(null);
      enrichedList.forEach(function (ef) {
        if (!ef) return;
        if (ef.id) byId[String(ef.id)] = ef;
        if (ef.legacyId) byId[String(ef.legacyId)] = ef;
      });
      cfg.fields = cfg.fields.map(function (f) {
        const hit = byId[String(f.id)] || (f.legacyId ? byId[String(f.legacyId)] : null);
        if (!hit) return f;
        return Object.assign({}, f, {
          fieldCondition: hit.fieldCondition || '',
          status: hit.status || '',
          isHouse: Boolean(hit.isHouse),
          plantedCrops: Array.isArray(hit.plantedCrops) ? hit.plantedCrops : [],
          currentCrop: hit.currentCrop || ''
        });
      });
      enrichedList.forEach(function (ef) {
        const exists = cfg.fields.some(function (f) { return f.id === ef.id; });
        if (!exists) cfg.fields.push(ef);
      });
    }
    return cfg;
  }

  function resolveTargetHouseFields(cfg, rule) {
    const fields = (cfg && Array.isArray(cfg.fields)) ? cfg.fields : [];
    const ids = (rule && rule.condition && Array.isArray(rule.condition.houseFieldIds))
      ? rule.condition.houseFieldIds
      : [];
    if (ids.length > 0) {
      const out = [];
      const seen = Object.create(null);
      ids.forEach(function (rawId) {
        const hit = fields.find(function (f) {
          return f && (String(f.id) === String(rawId) || (f.legacyId && String(f.legacyId) === String(rawId)));
        });
        if (hit && !seen[hit.id]) {
          seen[hit.id] = true;
          out.push(hit);
        }
      });
      return out;
    }
    return fields.filter(isHouseFieldCandidate);
  }

  function resolveHouseVentLocationClientSide(cfg, settings, targetHouses) {
    const loc = (settings && settings.location) || {};
    if (loc.mode === 'auto_fields' && Array.isArray(targetHouses) && targetHouses.length > 0) {
      let sumLat = 0;
      let sumLng = 0;
      let cnt = 0;
      targetHouses.forEach(function (h) {
        const la = Number(h && h.lat);
        const ln = Number(h && h.lng);
        if (isFinite(la) && isFinite(ln)) {
          sumLat += la;
          sumLng += ln;
          cnt++;
        }
      });
      if (cnt > 0) {
        return {
          lat: Math.round((sumLat / cnt) * 10000) / 10000,
          lng: Math.round((sumLng / cnt) * 10000) / 10000,
          label: targetHouses.length === 1 ? targetHouses[0].name : ('対象ハウス（' + targetHouses.length + '棟）')
        };
      }
    }
    return resolveLocationClientSide(cfg, settings);
  }

  function formatHouseVentLabel(h) {
    const crops = (h && Array.isArray(h.plantedCrops)) ? h.plantedCrops.filter(Boolean) : [];
    const name = (h && h.name) ? String(h.name) : '';
    return crops.length ? (name + '（' + crops.slice(0, 2).join('・') + '）') : name;
  }

  function formatHouseVentTitlePrefix(houses) {
    if (!Array.isArray(houses) || !houses.length) return '';
    if (houses.length === 1) return formatHouseVentLabel(houses[0]) + '｜';
    if (houses.length === 2) return houses[0].name + '・' + houses[1].name + '｜';
    return houses[0].name + '・' + houses[1].name + ' ほか' + (houses.length - 2) + '棟｜';
  }

  function serializeHouseSummaries(houses) {
    if (!Array.isArray(houses)) return [];
    return houses.map(function (h) {
      return {
        id: String(h.id || ''),
        legacyId: String(h.legacyId || ''),
        name: String(h.name || ''),
        locationName: String(h.locationName || ''),
        plantedCrops: Array.isArray(h.plantedCrops) ? h.plantedCrops.slice(0, 4) : [],
        currentCrop: String(h.currentCrop || '')
      };
    });
  }

  function canFocusHouseFieldOnMap() {
    return typeof global.focusJmguideFieldOnMap_ === 'function' ||
      typeof global.focusAndOpenByName === 'function';
  }

  function focusHouseFieldOnMap(fieldId, fieldName) {
    if (typeof global.focusJmguideFieldOnMap_ === 'function') {
      return global.focusJmguideFieldOnMap_(fieldId, fieldName);
    }
    if (fieldName && typeof global.focusAndOpenByName === 'function') {
      global.focusAndOpenByName(fieldName);
      return true;
    }
    return false;
  }

  function rainPeriodLabel(hour) {
    const h = Number(hour);
    if (h === 0 || (h >= 1 && h <= 3)) return '夜中';
    if (h >= 4 && h <= 5) return '明け方';
    if (h >= 6 && h <= 9) return '朝';
    if (h >= 10 && h <= 11) return '午前';
    if (h === 12) return '昼';
    if (h >= 13 && h <= 15) return '午後';
    if (h >= 16 && h <= 18) return '夕方';
    if (h >= 19 && h <= 23) return '夜';
    if (h === 24) return '夜';
    return '';
  }

  function rainHour12(hour) {
    const h = Number(hour);
    if (h === 0) return 0;
    if (h === 12 || h === 24) return 12;
    return h > 12 ? h - 12 : h;
  }

  function formatRainClock(hour, omitPeriod) {
    const period = rainPeriodLabel(hour);
    const n = rainHour12(hour);
    return (omitPeriod ? '' : period) + n + '時';
  }

  function collectRainyHours(hTimes, hPrecip, targetDate, minMm) {
    const hours = [];
    for (let i = 0; i < hTimes.length; i++) {
      const t = String(hTimes[i] || '');
      if (t.indexOf(targetDate + 'T') !== 0) continue;
      const h = Number(t.slice(11, 13));
      const p = Number(hPrecip[i] || 0);
      if (isFinite(h) && p >= minMm) hours.push(h);
    }
    return hours;
  }

  function groupRainWindows(hours) {
    const windows = [];
    if (!hours.length) return windows;
    let start = hours[0];
    let prev = hours[0];
    for (let i = 1; i < hours.length; i++) {
      if (hours[i] === prev + 1) {
        prev = hours[i];
      } else {
        windows.push({ start: start, end: prev });
        start = hours[i];
        prev = hours[i];
      }
    }
    windows.push({ start: start, end: prev });
    return windows;
  }

  function formatRainWindowPhrase(win, shortForm) {
    const startH = win.start;
    const endExclusive = win.end + 1;
    if (win.start === win.end) {
      return formatRainClock(startH, false) + 'ごろ';
    }
    const startText = formatRainClock(startH, false);
    const samePeriod = rainPeriodLabel(startH) === rainPeriodLabel(endExclusive);
    const endText = formatRainClock(endExclusive, samePeriod);
    if (shortForm) return startText + '〜' + endText + 'ごろ';
    return startText + 'ごろから' + endText + 'ごろまで';
  }

  function formatRainWindowText(windows) {
    if (!windows.length) return '';
    if (windows.length === 1) {
      const spanHours = windows[0].end - windows[0].start + 1;
      if (spanHours >= 16) return 'ほぼ一日中';
      return formatRainWindowPhrase(windows[0], false);
    }
    return windows.map(function (w) { return formatRainWindowPhrase(w, true); }).join('、');
  }

  function isSingleHourRainWindow(rainWindowText) {
    const text = String(rainWindowText || '');
    return !!text && text !== 'ほぼ一日中' && text.indexOf('から') < 0 && text.indexOf('〜') < 0 && text.indexOf('、') < 0;
  }

  function formatRainWhenDetail(rainWindowText, peakHour, peakMmPerH, includeMm) {
    const windowText = String(rainWindowText || '');
    if (!windowText) return '';
    let text = windowText;
    const peak = String(peakHour || '');
    if (peak && !isSingleHourRainWindow(windowText)) {
      text += '。ピークは' + peak + 'ごろ';
      if (includeMm && peakMmPerH) text += '（' + peakMmPerH + 'mm/h）';
    } else if (includeMm && peakMmPerH && isSingleHourRainWindow(windowText)) {
      text += '（' + peakMmPerH + 'mm/h）';
    }
    return text;
  }

  async function fetchOpenMeteoForecastClient(lat, lng, dayOffset) {
    const daysNeeded = Math.max(3, (Number(dayOffset) || 1) + 1);
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) +
      '&longitude=' + encodeURIComponent(lng) +
      '&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max' +
      '&hourly=precipitation,precipitation_probability&forecast_days=' + daysNeeded + '&timezone=Asia%2FTokyo';

    const res = await fetch(url);
    if (!res.ok) throw new Error('Open-Meteo HTTP ' + res.status);
    const data = await res.json();
    const daily = (data && data.daily) || {};
    const hourly = (data && data.hourly) || {};
    const targetDate = getJstYmd(dayOffset);
    const times = Array.isArray(daily.time) ? daily.time : [];
    let idx = times.indexOf(targetDate);
    if (idx < 0 && times.length > dayOffset) idx = dayOffset;
    if (idx < 0) throw new Error('対象日の予報データを取得できませんでした');

    const rainMm = Math.round((Number((daily.precipitation_sum || [])[idx] || 0)) * 10) / 10;
    const probMax = Math.round(Number((daily.precipitation_probability_max || [])[idx] || 0));
    const tMax = Number((daily.temperature_2m_max || [])[idx]);
    const tMin = Number((daily.temperature_2m_min || [])[idx]);

    const hTimes = Array.isArray(hourly.time) ? hourly.time : [];
    const hPrecip = Array.isArray(hourly.precipitation) ? hourly.precipitation : [];
    let peakHour = '';
    let peakMmPerH = 0;
    for (let i = 0; i < hTimes.length; i++) {
      const t = String(hTimes[i] || '');
      if (t.indexOf(targetDate + 'T') !== 0) continue;
      const h = Number(t.slice(11, 13));
      const p = Number(hPrecip[i] || 0);
      if (p > peakMmPerH) {
        peakMmPerH = Math.round(p * 10) / 10;
        peakHour = formatRainClock(h, false);
      }
    }
    let rainyHours = collectRainyHours(hTimes, hPrecip, targetDate, 0.5);
    if (!rainyHours.length && rainMm > 0) {
      rainyHours = collectRainyHours(hTimes, hPrecip, targetDate, 0.01);
    }
    const rainWindowText = formatRainWindowText(groupRainWindows(rainyHours));

    return {
      targetDate: targetDate,
      dateLabel: formatShortDateJa(targetDate),
      rainMm: rainMm,
      probMax: probMax,
      tMax: isFinite(tMax) ? Math.round(tMax * 10) / 10 : null,
      tMin: isFinite(tMin) ? Math.round(tMin * 10) / 10 : null,
      peakHour: peakHour,
      peakMmPerH: peakMmPerH,
      rainWindowText: rainWindowText
    };
  }

  function getJstNowInfo(nowMs) {
    const d = new Date((nowMs || Date.now()) + 9 * 3600 * 1000);
    return {
      ymd: d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      dayOfWeek: d.getUTCDay()
    };
  }

  function isWithinActiveHours(hour, startHour, endHour) {
    if (startHour <= endHour) return hour >= startHour && hour <= endHour;
    return hour >= startHour || hour <= endHour;
  }

  function round1(n) {
    return Math.round((Number(n) || 0) * 10) / 10;
  }

  function parseJstIsoMs(timeStr) {
    const s = String(timeStr || '').trim();
    if (!s) return NaN;
    const hasTz = /(?:Z|[+-]\d{2}:\d{2})$/.test(s);
    return Date.parse(hasTz ? s : (s + '+09:00'));
  }

  function buildInterpolated15MinSamplesFromHourly(hTimes, hTemps) {
    const hourlyPoints = [];
    for (let i = 0; i < hTimes.length; i++) {
      const tStr = String(hTimes[i] || '');
      const ms = parseJstIsoMs(tStr);
      const val = Number(hTemps[i]);
      if (!isFinite(ms) || !isFinite(val)) continue;
      hourlyPoints.push({ timeMs: ms, timeStr: tStr, tempC: round1(val) });
    }
    if (!hourlyPoints.length) return [];
    const out = [];
    for (let i = 0; i < hourlyPoints.length; i++) {
      const cur = hourlyPoints[i];
      out.push(cur);
      const next = hourlyPoints[i + 1];
      if (!next || next.timeMs - cur.timeMs !== 3600000) continue;
      for (let q = 1; q <= 3; q++) {
        const ms = cur.timeMs + q * 15 * 60000;
        const d = new Date(ms + 9 * 3600 * 1000);
        const tStr = d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) +
          'T' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
        out.push({
          timeMs: ms,
          timeStr: tStr,
          tempC: round1(cur.tempC + ((next.tempC - cur.tempC) * q) / 4)
        });
      }
    }
    return out;
  }

  async function fetchHouseVentilationClient(lat, lng) {
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) +
      '&longitude=' + encodeURIComponent(lng) +
      '&current=temperature_2m&minutely_15=temperature_2m&hourly=temperature_2m' +
      '&past_minutely_15=16&forecast_days=2&timezone=Asia%2FTokyo';

    const res = await fetch(url);
    if (!res.ok) throw new Error('Open-Meteo HTTP ' + res.status);
    const data = await res.json();
    const curObj = (data && data.current) || {};
    const m15 = (data && data.minutely_15) || {};
    const hourly = (data && data.hourly) || {};

    const mTimes = Array.isArray(m15.time) ? m15.time : [];
    const mTemps = Array.isArray(m15.temperature_2m) ? m15.temperature_2m : [];
    let samples = [];
    for (let i = 0; i < mTimes.length; i++) {
      const tStr = String(mTimes[i] || '');
      const ms = parseJstIsoMs(tStr);
      const val = Number(mTemps[i]);
      if (!isFinite(ms) || !isFinite(val)) continue;
      samples.push({ timeMs: ms, timeStr: tStr, tempC: round1(val) });
    }
    if (samples.length < 4) {
      const hTimes = Array.isArray(hourly.time) ? hourly.time : [];
      const hTemps = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
      samples = buildInterpolated15MinSamplesFromHourly(hTimes, hTemps);
    }
    samples.sort(function (a, b) { return a.timeMs - b.timeMs; });

    let currentTempC = isFinite(Number(curObj.temperature_2m)) ? round1(curObj.temperature_2m) : NaN;
    if (!isFinite(currentTempC) && samples.length) {
      const nowMs = Date.now();
      const past = samples.filter(function (s) { return s.timeMs <= nowMs; });
      currentTempC = past.length ? past[past.length - 1].tempC : samples[0].tempC;
    }
    if (!isFinite(currentTempC)) throw new Error('現在の外気温データを取得できませんでした');
    return { currentTempC: currentTempC, samples: samples };
  }

  function calcSustainedMinutesClient(pastSamples, nowMs, predicate) {
    let earliestMs = null;
    for (let i = pastSamples.length - 1; i >= 0; i--) {
      const s = pastSamples[i];
      if (!predicate(s.tempC)) break;
      earliestMs = s.timeMs;
    }
    if (earliestMs == null) return 0;
    return Math.max(0, Math.round((nowMs - earliestMs) / 60000));
  }

  function evaluateHouseVentilationClient(data, cond, nowMs) {
    nowMs = nowMs || Date.now();
    const targetDate = getJstNowInfo(nowMs).ymd;
    const currentTempC = data.currentTempC;
    const pastSamples = data.samples.filter(function (s) { return s.timeMs <= nowMs; });
    const sustainMs = Math.max(0, Number(cond.sustainMinutes || 0)) * 60000;
    const windowSamples = pastSamples.filter(function (s) { return s.timeMs >= nowMs - sustainMs; });

    const leadMin = Math.max(0, Number(cond.forecastLeadMinutes || 0));
    const futureSamples = data.samples.filter(function (s) { return s.timeMs > nowMs && s.timeMs <= nowMs + leadMin * 60000; });
    let forecastMaxC = null;
    let forecastMinC = null;
    futureSamples.forEach(function (s) {
      if (forecastMaxC == null || s.tempC > forecastMaxC) forecastMaxC = s.tempC;
      if (forecastMinC == null || s.tempC < forecastMinC) forecastMinC = s.tempC;
    });

    const openTemp = Number(cond.openTempC);
    const closeTemp = Number(cond.closeTempC);
    const sustainMin = Number(cond.sustainMinutes || 0);
    const marginC = Number(cond.forecastMarginC || 0);

    const isOpen = function (t) { return t >= openTemp; };
    const isClose = function (t) { return t <= closeTemp; };

    if (isOpen(currentTempC)) {
      const sustainedMinutes = calcSustainedMinutesClient(pastSamples, nowMs, isOpen);
      const ok = sustainMin <= 0 || (windowSamples.length > 0 && windowSamples.every(function (s) { return isOpen(s.tempC); }));
      if (ok) {
        return {
          alertKind: 'open',
          matched: true,
          targetDate: targetDate,
          currentTempC: currentTempC,
          sustainedMinutes: sustainedMinutes,
          forecastTempC: null,
          forecastTimeLabel: '',
          forecastMaxC: forecastMaxC,
          forecastMinC: forecastMinC,
          reasonText: sustainMin > 0
            ? ('外気温 ' + currentTempC + '℃（開ける基準 ' + openTemp + '℃以上を ' + sustainedMinutes + '分継続）')
            : ('外気温 ' + currentTempC + '℃（開ける基準 ' + openTemp + '℃以上に到達）')
        };
      }
    }

    if (isClose(currentTempC)) {
      const sustainedMinutes = calcSustainedMinutesClient(pastSamples, nowMs, isClose);
      const ok = sustainMin <= 0 || (windowSamples.length > 0 && windowSamples.every(function (s) { return isClose(s.tempC); }));
      if (ok) {
        return {
          alertKind: 'close',
          matched: true,
          targetDate: targetDate,
          currentTempC: currentTempC,
          sustainedMinutes: sustainedMinutes,
          forecastTempC: null,
          forecastTimeLabel: '',
          forecastMaxC: forecastMaxC,
          forecastMinC: forecastMinC,
          reasonText: sustainMin > 0
            ? ('外気温 ' + currentTempC + '℃（閉める基準 ' + closeTemp + '℃以下を ' + sustainedMinutes + '分継続）')
            : ('外気温 ' + currentTempC + '℃（閉める基準 ' + closeTemp + '℃以下に到達）')
        };
      }
    }

    if (cond.forecastEnabled && leadMin > 0 && futureSamples.length) {
      if (currentTempC < openTemp) {
        const preOpenHit = futureSamples.find(function (s) {
          return s.tempC >= openTemp - marginC && (s.tempC > currentTempC || s.tempC >= openTemp);
        });
        if (preOpenHit) {
          const timeLabel = preOpenHit.timeStr.slice(11, 16) || '';
          return {
            alertKind: 'pre_open',
            matched: true,
            targetDate: targetDate,
            currentTempC: currentTempC,
            sustainedMinutes: 0,
            forecastTempC: preOpenHit.tempC,
            forecastTimeLabel: timeLabel,
            forecastMaxC: forecastMaxC,
            forecastMinC: forecastMinC,
            reasonText: timeLabel + '頃に ' + preOpenHit.tempC + '℃ 予想（現在 ' + currentTempC + '℃ ／ 開ける基準 ' + openTemp + '℃ に接近）'
          };
        }
      }
      if (currentTempC > closeTemp) {
        const preCloseHit = futureSamples.find(function (s) {
          return s.tempC <= closeTemp + marginC && (s.tempC < currentTempC || s.tempC <= closeTemp);
        });
        if (preCloseHit) {
          const timeLabel = preCloseHit.timeStr.slice(11, 16) || '';
          return {
            alertKind: 'pre_close',
            matched: true,
            targetDate: targetDate,
            currentTempC: currentTempC,
            sustainedMinutes: 0,
            forecastTempC: preCloseHit.tempC,
            forecastTimeLabel: timeLabel,
            forecastMaxC: forecastMaxC,
            forecastMinC: forecastMinC,
            reasonText: timeLabel + '頃に ' + preCloseHit.tempC + '℃ 予想（現在 ' + currentTempC + '℃ ／ 閉める基準 ' + closeTemp + '℃ に接近）'
          };
        }
      }
    }

    let waitReason = '現在 ' + currentTempC + '℃（開ける ' + openTemp + '℃以上 / 閉める ' + closeTemp + '℃以下の範囲外）';
    if (isOpen(currentTempC) && sustainMin > 0) {
      waitReason = '現在 ' + currentTempC + '℃（開ける基準到達中: ' + calcSustainedMinutesClient(pastSamples, nowMs, isOpen) + '分 / 必要継続 ' + sustainMin + '分）';
    } else if (isClose(currentTempC) && sustainMin > 0) {
      waitReason = '現在 ' + currentTempC + '℃（閉める基準到達中: ' + calcSustainedMinutesClient(pastSamples, nowMs, isClose) + '分 / 必要継続 ' + sustainMin + '分）';
    }

    return {
      alertKind: 'none',
      matched: false,
      targetDate: targetDate,
      currentTempC: currentTempC,
      sustainedMinutes: 0,
      forecastTempC: null,
      forecastTimeLabel: '',
      forecastMaxC: forecastMaxC,
      forecastMinC: forecastMinC,
      reasonText: waitReason
    };
  }

  function isCurrentUserInRuleRecipients(cfg, rule) {
    if (!rule || !rule.recipients) return true;
    const mode = rule.recipients.mode || 'all';
    if (mode === 'all') return true;
    if (mode === 'admins') return Boolean(cfg && cfg.isAdmin);
    if (mode === 'selected') {
      const curId = cfg && cfg.currentMember && cfg.currentMember.id;
      if (!curId) return false;
      return Array.isArray(rule.recipients.memberIds) && rule.recipients.memberIds.indexOf(curId) >= 0;
    }
    return true;
  }

  function ensureBannerStack() {
    if (!document.body) return null;
    let stack = document.getElementById('pmWeatherBannerStack');
    if (stack) return stack;
    stack = document.createElement('div');
    stack.id = 'pmWeatherBannerStack';
    stack.className = 'pm-weather-banner-stack';
    const host = document.getElementById('pgBannerHost');
    (host || document.body).appendChild(stack);
    return stack;
  }

  function cleanupBannerStackIfEmpty() {
    const stack = document.getElementById('pmWeatherBannerStack');
    if (stack && stack.children.length === 0) stack.remove();
  }

  function removeWeatherAlertBanner() {
    const existing = document.getElementById('pmWeatherAlertBanner');
    if (existing) existing.remove();
    cleanupBannerStackIfEmpty();
  }

  function removeHouseVentBanner(opts) {
    const force = Boolean(opts && opts.force);
    // 未確認の中央モーダルまたは一時退避ピルが表示中は、自動ポーリング等では消さない
    if (!force && state.activeHouseVentInfo) return;
    const modal = document.getElementById('pmHouseVentModal');
    if (modal) modal.remove();
    const minBar = document.getElementById('pmHouseVentMinimized');
    if (minBar) minBar.remove();
    const existing = document.getElementById('pmHouseVentBanner');
    if (existing) existing.remove();
    if (force) {
      state.activeHouseVentInfo = null;
      state.activeHouseVentMinimized = false;
      state.deferredHouseVent = null;
    }
    cleanupBannerStackIfEmpty();
  }

  function isTutorialActive() {
    if (global.PassionMapTutorial && typeof global.PassionMapTutorial.isActive === 'function' && global.PassionMapTutorial.isActive()) {
      return true;
    }
    return Boolean(document.getElementById('pmTutorialRoot'));
  }

  function isHouseVentInfoDismissed(info) {
    if (!info) return false;
    const isTest = Boolean(info.isTest || String(info.title || '').indexOf('【テスト】') === 0);
    if (isTest) return false;
    try {
      if (info.dismissKey && localStorage.getItem('pmHouseVentDismissed:' + info.dismissKey)) {
        return true;
      }
      if (Array.isArray(info.extraDismissKeys)) {
        for (let i = 0; i < info.extraDismissKeys.length; i++) {
          const k = info.extraDismissKeys[i];
          if (k && localStorage.getItem('pmHouseVentDismissed:' + k)) {
            return true;
          }
        }
      }
    } catch (e) {}
    return false;
  }

  function flushDeferredHouseVent() {
    if (isTutorialActive()) return;
    const deferred = state.deferredHouseVent;
    if (!deferred || !deferred.info) return;
    state.deferredHouseVent = null;
    if (isHouseVentInfoDismissed(deferred.info)) return;
    showHouseVentBanner(deferred.info, deferred.opts || {});
  }

  function handleTutorialStateChange(ev) {
    const active = Boolean(ev && ev.detail && ev.detail.active);
    if (active) {
      const modal = document.getElementById('pmHouseVentModal');
      if (modal) {
        if (state.activeHouseVentInfo && !state.activeHouseVentMinimized) {
          state.deferredHouseVent = {
            info: state.activeHouseVentInfo,
            opts: { skipChime: true, forceExpand: true }
          };
          state.activeHouseVentInfo = null;
        }
        modal.remove();
      }
    } else if (state.deferredHouseVent) {
      setTimeout(flushDeferredHouseVent, 250);
    }
  }

  function confirmHouseVentAlert(info) {
    try {
      if (info && info.dismissKey) {
        localStorage.setItem('pmHouseVentDismissed:' + info.dismissKey, '1');
      }
      if (info && Array.isArray(info.extraDismissKeys)) {
        info.extraDismissKeys.forEach(function (k) {
          if (k) localStorage.setItem('pmHouseVentDismissed:' + k, '1');
        });
      }
    } catch (e) {}
    removeHouseVentBanner({ force: true });
  }

  function getHouseVentKindMeta(kind) {
    if (kind === 'open') {
      return {
        icon: '🪟',
        badge: 'ハウスを開ける',
        heading: 'ハウスを開けてください',
        kindCls: 'is-vent-open'
      };
    }
    if (kind === 'close') {
      return {
        icon: '🪟',
        badge: 'ハウスを閉める',
        heading: 'ハウスを閉めてください',
        kindCls: 'is-vent-close'
      };
    }
    if (kind === 'pre_open') {
      return {
        icon: '🌤️',
        badge: '開ける事前予報',
        heading: 'まもなく開ける温度になります',
        kindCls: 'is-vent-pre-open'
      };
    }
    if (kind === 'pre_close') {
      return {
        icon: '🌆',
        badge: '閉める事前予報',
        heading: 'まもなく閉める温度になります',
        kindCls: 'is-vent-pre-close'
      };
    }
    return {
      icon: '🌡️',
      badge: 'ハウス換気アラート',
      heading: 'ハウスの換気を確認してください',
      kindCls: 'is-vent-open'
    };
  }

  function minimizeHouseVentModal(info) {
    if (!info) return;
    const modal = document.getElementById('pmHouseVentModal');
    if (modal) modal.remove();
    const oldBanner = document.getElementById('pmHouseVentBanner');
    if (oldBanner) oldBanner.remove();
    const oldMin = document.getElementById('pmHouseVentMinimized');
    if (oldMin) oldMin.remove();

    state.activeHouseVentInfo = info;
    state.activeHouseVentMinimized = true;

    const stack = ensureBannerStack();
    if (!stack) return;

    const meta = getHouseVentKindMeta(info.alertKind || 'open');
    const cleanTitle = String(info.title || '').replace(/^【テスト】\s*/, '').replace(/^(?:🪟|🌤️|🌆|🌡️)\s*/, '');

    const bar = document.createElement('div');
    bar.id = 'pmHouseVentMinimized';
    bar.className = 'pm-weather-banner is-hv-minimized ' + meta.kindCls;
    bar.setAttribute('role', 'status');

    bar.innerHTML =
      '<div class="pm-weather-banner-row">' +
      '  <div class="pm-weather-banner-icon">' + meta.icon + '</div>' +
      '  <div class="pm-weather-banner-body">' +
      '    <div class="pm-weather-banner-title">' +
      '      <span class="pm-hv-min-tag">未確認</span>' +
      '      <span>' + esc(cleanTitle || meta.badge) + '</span>' +
      '    </div>' +
      '    <div class="pm-weather-banner-actions">' +
      '      <button type="button" class="pm-weather-banner-btn" data-pm-hv-expand>🪟 通知を開く</button>' +
      '      <button type="button" class="pm-weather-banner-btn is-primary" data-pm-hv-min-confirm>✅ 確認しました</button>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    bar.querySelector('[data-pm-hv-expand]').addEventListener('click', function () {
      showHouseVentBanner(info, { skipChime: true, forceExpand: true });
    });
    bar.querySelector('[data-pm-hv-min-confirm]').addEventListener('click', function () {
      confirmHouseVentAlert(info);
    });

    stack.appendChild(bar);
  }

  function removeMarketSurgeBanner() {
    const existing = document.getElementById('pmMarketSurgeBanner');
    if (existing) existing.remove();
    cleanupBannerStackIfEmpty();
  }

  function showWeatherAlertBanner(info) {
    removeWeatherAlertBanner();
    const stack = ensureBannerStack();
    if (!stack) return;

    const banner = document.createElement('div');
    banner.id = 'pmWeatherAlertBanner';
    banner.className = 'pm-weather-banner';
    banner.setAttribute('role', 'status');

    const detailParts = [
      '合計 ' + info.rainMm + 'mm',
      '降水確率 ' + info.probMax + '%'
    ];
    if (info.rainWindowText) {
      detailParts.push('降りそうな時間: ' + formatRainWhenDetail(info.rainWindowText, info.peakHour, info.peakMmPerH, true));
    }
    if (info.locationLabel) detailParts.push('地点: ' + info.locationLabel);

    banner.innerHTML =
      '<div class="pm-weather-banner-row">' +
      '  <div class="pm-weather-banner-icon">☔</div>' +
      '  <div class="pm-weather-banner-body">' +
      '    <div class="pm-weather-banner-title">' + esc(info.title) + '</div>' +
      '    <div class="pm-weather-banner-detail">' + esc(detailParts.join(' ／ ')) + '</div>' +
      '    <div class="pm-weather-banner-actions">' +
      '      <button type="button" class="pm-weather-banner-btn is-primary" data-pm-banner-weather>☁️ 天気を見る</button>' +
      '      <button type="button" class="pm-weather-banner-btn" data-pm-banner-settings>⚙️ 通知設定</button>' +
      '    </div>' +
      '  </div>' +
      '  <button type="button" class="pm-weather-banner-close" aria-label="閉じる" title="今日は閉じる">×</button>' +
      '</div>';

    banner.querySelector('[data-pm-banner-weather]').addEventListener('click', function () {
      if (typeof global.openWeatherModal === 'function') {
        global.openWeatherModal();
      } else if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
        global._activityNoticeCategoryFilter = 'weather';
        global.openWorkerActivityNoticeModal_();
      }
    });
    banner.querySelector('[data-pm-banner-settings]').addEventListener('click', function () {
      openNotificationSettingsModal('rain_tomorrow');
    });
    banner.querySelector('.pm-weather-banner-close').addEventListener('click', function () {
      try {
        localStorage.setItem('pmRainAlertDismissed:' + info.targetDate, '1');
      } catch (e) {}
      removeWeatherAlertBanner();
    });

    stack.appendChild(banner);
  }

  function showHouseVentBanner(info, opts) {
    opts = opts || {};
    if (!info || !document.body) return;

    const isTest = Boolean(info.isTest || String(info.title || '').indexOf('【テスト】') === 0);
    // すでに同じ未確認通知を表示中（または一時退避中）なら再描画・チャイム再再生しない
    if (!opts.forceExpand && !isTest && state.activeHouseVentInfo && info.dismissKey && state.activeHouseVentInfo.dismissKey === info.dismissKey) {
      return;
    }

    if (isTutorialActive()) {
      if (!isHouseVentInfoDismissed(info)) {
        state.deferredHouseVent = { info: info, opts: Object.assign({}, opts) };
      }
      const existingModal = document.getElementById('pmHouseVentModal');
      if (existingModal) existingModal.remove();
      return;
    }

    const oldModal = document.getElementById('pmHouseVentModal');
    if (oldModal) oldModal.remove();
    const oldMin = document.getElementById('pmHouseVentMinimized');
    if (oldMin) oldMin.remove();
    const oldBanner = document.getElementById('pmHouseVentBanner');
    if (oldBanner) oldBanner.remove();
    cleanupBannerStackIfEmpty();

    state.activeHouseVentInfo = info;
    state.activeHouseVentMinimized = false;

    const kind = info.alertKind || 'open';
    const meta = getHouseVentKindMeta(kind);

    const backdrop = document.createElement('div');
    backdrop.id = 'pmHouseVentModal';
    backdrop.className = 'pm-hv-modal-backdrop';

    const detailParts = [];
    if (info.currentTempC != null && isFinite(Number(info.currentTempC))) {
      detailParts.push('現在 ' + info.currentTempC + '℃');
    }
    if (info.openTempC != null && info.closeTempC != null) {
      detailParts.push('開 ' + info.openTempC + '℃以上 / 閉 ' + info.closeTempC + '℃以下');
    }
    if (info.forecastMaxC != null && info.forecastMinC != null) {
      detailParts.push('予想範囲 ' + info.forecastMinC + '〜' + info.forecastMaxC + '℃');
    }
    if (info.locationLabel) detailParts.push('地点: ' + info.locationLabel);

    const cleanTitle = String(info.title || '').replace(/^【テスト】\s*/, '').replace(/^(?:🪟|🌤️|🌆|🌡️)\s*/, '');
    const housesList = Array.isArray(info.houses) ? info.houses : [];
    const canFocus = canFocusHouseFieldOnMap();
    let housesHtml = '';
    if (housesList.length > 0) {
      const visibleHouses = housesList.slice(0, 6);
      housesHtml = '<div class="pm-hv-houses">' +
        visibleHouses.map(function (h) {
          const crops = Array.isArray(h.plantedCrops) ? h.plantedCrops.filter(Boolean) : [];
          const cropTxt = crops.length ? crops.slice(0, 2).join('・') : '未定植';
          const tagOpen = canFocus
            ? '<button type="button" class="pm-hv-house-chip" data-pm-hv-focus-id="' + esc(h.legacyId || h.id || '') + '" data-pm-hv-focus-name="' + esc(h.name || '') + '" title="地図でこのハウスを表示">'
            : '<span class="pm-hv-house-chip">';
          const tagClose = canFocus ? '</button>' : '</span>';
          return tagOpen +
            '<span class="pm-hv-house-name">🏠 ' + esc(h.name || '名称未設定') + '</span>' +
            '<span class="pm-hv-house-crop' + (crops.length ? '' : ' is-empty') + '">' + (crops.length ? '🌱 ' : '') + esc(cropTxt) + '</span>' +
            tagClose;
        }).join('') +
        (housesList.length > 6 ? '<span class="pm-hv-house-more">ほか' + (housesList.length - 6) + '棟</span>' : '') +
        '</div>';
    }

    const noteBodyHtml = (info.body && detailParts.length === 0)
      ? ('    <div class="pm-hv-modal-note-body">' + esc(info.body) + '</div>')
      : '';

    backdrop.innerHTML =
      '<div class="pm-hv-modal ' + meta.kindCls + '" role="alertdialog" aria-modal="true" aria-labelledby="pmHvModalHeading">' +
      '  <div class="pm-hv-modal-hero">' +
      '    <div class="pm-hv-modal-icon">' + meta.icon + '</div>' +
      '    <div class="pm-hv-modal-badges">' +
      '      <span class="pm-hv-modal-badge">' + esc(meta.badge) + '</span>' +
      (isTest ? '      <span class="pm-hv-modal-test-tag">テスト</span>' : '') +
      '    </div>' +
      '    <h2 id="pmHvModalHeading" class="pm-hv-modal-heading">' + esc(meta.heading) + '</h2>' +
      '  </div>' +
      '  <div class="pm-hv-modal-body">' +
      '    <div class="pm-hv-modal-title">' + esc(cleanTitle || info.title || meta.badge) + '</div>' +
      housesHtml +
      (detailParts.length ? '    <div class="pm-hv-modal-meta">' + esc(detailParts.join(' ／ ')) + '</div>' : '') +
      (info.reasonText ? '    <div class="pm-hv-modal-note-body">' + esc(info.reasonText) + '</div>' : noteBodyHtml) +
      '    <div class="pm-hv-modal-hint">※ 対応・確認後に下の「確認しました」ボタンを押してください。</div>' +
      '  </div>' +
      '  <div class="pm-hv-modal-footer">' +
      '    <button type="button" class="pm-hv-modal-confirm-btn" data-pm-hv-confirm>✅ 確認しました</button>' +
      '    <div class="pm-hv-modal-subactions">' +
      '      <button type="button" class="pm-hv-modal-subbtn" data-pm-hv-weather>☁️ 天気を見る</button>' +
      '      <button type="button" class="pm-hv-modal-subbtn" data-pm-hv-settings>🌡️ 換気設定</button>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    const dialogEl = backdrop.querySelector('.pm-hv-modal');
    // 背景クリックでは閉じず、軽く揺らして確認ボタンの押下を促す
    backdrop.addEventListener('click', function (ev) {
      if (ev.target === backdrop && dialogEl) {
        dialogEl.classList.remove('is-nudge');
        void dialogEl.offsetWidth;
        dialogEl.classList.add('is-nudge');
        setTimeout(function () {
          dialogEl.classList.remove('is-nudge');
        }, 320);
      }
    });

    if (canFocus) {
      backdrop.querySelectorAll('[data-pm-hv-focus-name]').forEach(function (chip) {
        chip.addEventListener('click', function () {
          const fid = chip.getAttribute('data-pm-hv-focus-id');
          const fname = chip.getAttribute('data-pm-hv-focus-name');
          minimizeHouseVentModal(info);
          focusHouseFieldOnMap(fid, fname);
        });
      });
    }

    backdrop.querySelector('[data-pm-hv-confirm]').addEventListener('click', function () {
      confirmHouseVentAlert(info);
    });
    backdrop.querySelector('[data-pm-hv-settings]').addEventListener('click', function () {
      minimizeHouseVentModal(info);
      openNotificationSettingsModal('house_ventilation');
    });
    backdrop.querySelector('[data-pm-hv-weather]').addEventListener('click', function () {
      minimizeHouseVentModal(info);
      if (typeof global.openWeatherModal === 'function') {
        global.openWeatherModal();
      } else if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
        global._activityNoticeCategoryFilter = 'weather';
        global.openWorkerActivityNoticeModal_();
      }
    });

    document.body.appendChild(backdrop);

    if (!opts.skipChime) {
      const ps = applyPersonalSoundPrefs(state.config && state.config.personalSettings);
      if (ps.soundEnabled !== false) {
        const chimeKey = (!isTest && info.dismissKey) ? ('pmHouseVentChimed:' + info.dismissKey) : '';
        let alreadyChimed = false;
        if (chimeKey) {
          try { alreadyChimed = Boolean(sessionStorage.getItem(chimeKey)); } catch (e) {}
        }
        if (!alreadyChimed) {
          if (chimeKey) {
            try { sessionStorage.setItem(chimeKey, '1'); } catch (e) {}
          }
          playNotificationChime('alert');
        }
      }
    }
  }

  function pushWeatherNoticeToActivityFeed(info) {
    if (typeof global.pushWeatherAlertActivityNotice_ !== 'function') return;
    global.pushWeatherAlertActivityNotice_({
      id: info.id || ('weather_rain_tomorrow_' + info.targetDate),
      workDate: info.targetDate,
      title: info.title,
      rainMm: info.rainMm,
      probMax: info.probMax,
      peakHour: info.peakHour,
      peakMmPerH: info.peakMmPerH,
      locationLabel: info.locationLabel,
      preview: info.preview
    });
  }

  function pushMarketSurgeNoticeToActivityFeed(info) {
    if (typeof global.pushMarketSurgeActivityNotice_ === 'function') {
      global.pushMarketSurgeActivityNotice_(info);
      return;
    }
    if (typeof global.pushWeatherAlertActivityNotice_ === 'function') {
      global.pushWeatherAlertActivityNotice_({
        id: info.id || ('market_surge_' + (info.targetDate || getJstYmd(0))),
        savedAt: info.savedAt,
        workDate: info.targetDate,
        icon: '📈',
        title: info.title,
        locationLabel: info.marketLabel || '',
        preview: info.preview
      });
    }
  }

  function removeFindMoveBanner() {
    const el = document.getElementById('pmFindMoveBanner');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function showFindMoveBanner(info) {
    removeFindMoveBanner();
    const stack = ensureBannerStack();
    if (!stack) return;

    const banner = document.createElement('div');
    banner.id = 'pmFindMoveBanner';
    banner.className = 'pm-weather-banner is-find-move';
    banner.setAttribute('role', 'status');

    banner.innerHTML =
      '<div class="pm-weather-banner-row">' +
      '  <div class="pm-weather-banner-icon">📡</div>' +
      '  <div class="pm-weather-banner-body">' +
      '    <div class="pm-weather-banner-title">' + esc(info.title || 'Find急移動アラート') + '</div>' +
      (info.preview ? '    <div class="pm-weather-banner-detail">' + esc(info.preview) + '</div>' : '') +
      '    <div class="pm-weather-banner-actions">' +
      '      <button type="button" class="pm-weather-banner-btn is-primary" data-pm-fh-settings>⚙️ 通知設定</button>' +
      '    </div>' +
      '  </div>' +
      '  <button type="button" class="pm-weather-banner-close" aria-label="閉じる" title="閉じる">×</button>' +
      '</div>';

    banner.querySelector('[data-pm-fh-settings]').addEventListener('click', function () {
      openNotificationSettingsModal('find_hub_sudden_move');
    });
    banner.querySelector('.pm-weather-banner-close').addEventListener('click', function () {
      try {
        if (info.dismissKey) localStorage.setItem('pmFindMoveDismissed:' + info.dismissKey, '1');
      } catch (e) {}
      removeFindMoveBanner();
    });

    stack.appendChild(banner);
  }

  function pushFindMoveNoticeToActivityFeed(info) {
    if (typeof global.pushWeatherAlertActivityNotice_ === 'function') {
      global.pushWeatherAlertActivityNotice_({
        id: info.id,
        savedAt: info.savedAt,
        workDate: info.targetDate,
        icon: '📡',
        title: info.title,
        locationLabel: info.trackerName || '',
        preview: info.preview
      });
    }
  }

  function showMarketSurgeBanner(info) {
    removeMarketSurgeBanner();
    const stack = ensureBannerStack();
    if (!stack) return;

    const banner = document.createElement('div');
    banner.id = 'pmMarketSurgeBanner';
    banner.className = 'pm-weather-banner is-market-surge';
    banner.setAttribute('role', 'status');

    const detailParts = [];
    if (info.detailLine) detailParts.push(info.detailLine);
    else if (info.preview) detailParts.push(info.preview);
    if (info.marketLabel) detailParts.push('市場: ' + info.marketLabel);

    banner.innerHTML =
      '<div class="pm-weather-banner-row">' +
      '  <div class="pm-weather-banner-icon">📈</div>' +
      '  <div class="pm-weather-banner-body">' +
      '    <div class="pm-weather-banner-title">' + esc(info.title || '相場値上がり予測アラート') + '</div>' +
      (detailParts.length ? '    <div class="pm-weather-banner-detail">' + esc(detailParts.join(' ／ ')) + '</div>' : '') +
      '    <div class="pm-weather-banner-actions">' +
      '      <button type="button" class="pm-weather-banner-btn is-primary" data-pm-ms-open-market>📊 市況を見る</button>' +
      '      <button type="button" class="pm-weather-banner-btn" data-pm-ms-settings>⚙️ 通知設定</button>' +
      '    </div>' +
      '  </div>' +
      '  <button type="button" class="pm-weather-banner-close" aria-label="閉じる" title="今日は閉じる">×</button>' +
      '</div>';

    banner.querySelector('[data-pm-ms-open-market]').addEventListener('click', function () {
      if (global.MarketInfo && typeof global.MarketInfo.open === 'function') {
        global.MarketInfo.open(info.marketRegion || undefined);
      } else {
        openNotificationSettingsModal('market_price_surge');
      }
    });
    banner.querySelector('[data-pm-ms-settings]').addEventListener('click', function () {
      openNotificationSettingsModal('market_price_surge');
    });
    banner.querySelector('.pm-weather-banner-close').addEventListener('click', function () {
      try {
        if (info.dismissKey) localStorage.setItem('pmMarketSurgeDismissed:' + info.dismissKey, '1');
      } catch (e) {}
      removeMarketSurgeBanner();
    });

    stack.appendChild(banner);
  }

  function pushReminderNoticeToActivityFeed(info) {
    if (typeof global.pushReminderActivityNotice_ === 'function') {
      global.pushReminderActivityNotice_(info);
      return;
    }
    if (typeof global.pushWeatherAlertActivityNotice_ === 'function') {
      global.pushWeatherAlertActivityNotice_({
        id: info.id,
        savedAt: info.savedAt,
        workDate: info.workDate,
        title: info.title,
        preview: info.preview,
        locationLabel: ''
      });
    }
  }

  function showReminderBanner(info) {
    const stack = ensureBannerStack();
    if (!stack) return;
    const bannerId = 'pmRemBanner_' + String(info.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '');
    const existing = document.getElementById(bannerId);
    if (existing) existing.remove();

    const cat = info.category || 'other';
    const isBroadcast = info.kind === 'broadcast';
    const meta = reminderCategoryMeta(cat);
    const icon = isBroadcast ? '📣' : meta.icon;
    const variantCls = isBroadcast ? 'is-broadcast'
      : (cat === 'shipping' ? 'is-reminder-shipping' : 'is-reminder-general');

    const banner = document.createElement('div');
    banner.id = bannerId;
    banner.className = 'pm-weather-banner ' + variantCls;
    banner.setAttribute('role', 'alert');

    const detailParts = [];
    if (info.message) detailParts.push(info.message);
    if (info.targetTime) detailParts.push('基準時刻 ' + info.targetTime);
    if (info.sourceLabel) detailParts.push(info.sourceLabel);

    banner.innerHTML =
      '<div class="pm-weather-banner-row">' +
      '  <div class="pm-weather-banner-icon">' + icon + '</div>' +
      '  <div class="pm-weather-banner-body">' +
      '    <div class="pm-weather-banner-title">' + esc(info.title || 'リマインダー') + '</div>' +
      (detailParts.length ? '    <div class="pm-weather-banner-detail">' + esc(detailParts.join(' ／ ')) + '</div>' : '') +
      '    <div class="pm-weather-banner-actions">' +
      '      <button type="button" class="pm-weather-banner-btn is-primary" data-pm-rem-settings>⚙️ 通知設定</button>' +
      '      <button type="button" class="pm-weather-banner-btn" data-pm-rem-dismiss>OK</button>' +
      '    </div>' +
      '  </div>' +
      '  <button type="button" class="pm-weather-banner-close" aria-label="閉じる">×</button>' +
      '</div>';

    const dismiss = function () {
      banner.remove();
      cleanupBannerStackIfEmpty();
    };
    banner.querySelector('[data-pm-rem-settings]').addEventListener('click', function () {
      openNotificationSettingsModal(info.isPersonal ? 'personal_reminders' : 'org_reminders');
      dismiss();
    });
    banner.querySelector('[data-pm-rem-dismiss]').addEventListener('click', dismiss);
    banner.querySelector('.pm-weather-banner-close').addEventListener('click', dismiss);
    stack.appendChild(banner);
  }

  function showGrowthAlertBanner(info) {
    const stack = ensureBannerStack();
    if (!stack) return;
    const bannerId = 'pmGrowthBanner_' + String(info.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '');
    const existing = document.getElementById(bannerId);
    if (existing) existing.remove();

    const banner = document.createElement('div');
    banner.id = bannerId;
    banner.className = 'pm-weather-banner is-growth-alert' + (info.hasUrgent ? ' is-urgent' : '');
    banner.setAttribute('role', 'alert');

    const icon = info.hasUrgent ? '⚠️' : '🌱';
    const detailParts = [];
    if (Array.isArray(info.checkLabels) && info.checkLabels.length) {
      detailParts.push(info.checkLabels.join('・'));
    }
    if (info.authorName) detailParts.push('記録: ' + info.authorName);
    if (info.notes) detailParts.push(String(info.notes).slice(0, 60));

    banner.innerHTML =
      '<div class="pm-weather-banner-row">' +
      '  <div class="pm-weather-banner-icon">' + icon + '</div>' +
      '  <div class="pm-weather-banner-body">' +
      '    <div class="pm-weather-banner-title">' + esc(info.title || '生育チェック通知') + '</div>' +
      (detailParts.length ? '    <div class="pm-weather-banner-detail">' + esc(detailParts.join(' ／ ')) + '</div>' : '') +
      '    <div class="pm-weather-banner-actions">' +
      '      <button type="button" class="pm-weather-banner-btn is-primary" data-pm-ga-open>📍 畑を見る</button>' +
      '      <button type="button" class="pm-weather-banner-btn" data-pm-ga-dismiss>OK</button>' +
      '    </div>' +
      '  </div>' +
      '  <button type="button" class="pm-weather-banner-close" aria-label="閉じる">×</button>' +
      '</div>';

    const dismiss = function () {
      banner.remove();
      cleanupBannerStackIfEmpty();
    };
    banner.querySelector('[data-pm-ga-open]').addEventListener('click', function () {
      if (info.polyId && typeof global.openActivityNoticeTarget_ === 'function') {
        global.openActivityNoticeTarget_('growth_alert', info.polyId, '');
      } else if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
        global._activityNoticeCategoryFilter = 'growth';
        global.openWorkerActivityNoticeModal_();
      } else {
        window.location.href = '/worker.html?openNotice=growth' + (info.polyId ? ('&polyId=' + encodeURIComponent(info.polyId)) : '');
      }
      dismiss();
    });
    banner.querySelector('[data-pm-ga-dismiss]').addEventListener('click', dismiss);
    banner.querySelector('.pm-weather-banner-close').addEventListener('click', dismiss);
    stack.appendChild(banner);
  }

  function openPhotoAnomalyLightbox(url) {
    if (!url) return;
    const prev = document.getElementById('pmPaLightbox');
    if (prev) prev.remove();
    const wrap = document.createElement('div');
    wrap.id = 'pmPaLightbox';
    wrap.className = 'pm-pa-lightbox';
    wrap.innerHTML =
      '<button type="button" class="pm-pa-lb-close" aria-label="閉じる">×</button>' +
      '<img src="' + esc(url) + '" alt="異常検知写真">';
    wrap.addEventListener('click', function () { wrap.remove(); });
    document.body.appendChild(wrap);
  }

  function showPhotoAnomalyBanner(info) {
    const stack = ensureBannerStack();
    if (!stack) return;
    const bannerId = 'pmPaBanner_' + String(info.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '');
    const existing = document.getElementById(bannerId);
    if (existing) existing.remove();

    const sev = Number(info.severityScore);
    const isUrgent = isFinite(sev) && sev >= 4.0;
    const banner = document.createElement('div');
    banner.id = bannerId;
    banner.className = 'pm-weather-banner is-photo-anomaly' + (isUrgent ? ' is-urgent' : '');
    banner.setAttribute('role', 'alert');

    const issueSummary = Array.isArray(info.matchedIssues) && info.matchedIssues.length
      ? info.matchedIssues.map(function (m) { return (m.icon || '⚠️') + ' ' + (m.label || '') + ' (' + Math.round((Number(m.probability) || 0) * 100) + '%)'; }).join('・')
      : String(info.primaryIssue || '');
    const detailParts = [];
    if (issueSummary) detailParts.push(issueSummary);
    if (isFinite(sev)) detailParts.push('異常度 ' + sev.toFixed(1) + '/5');
    if (info.uploaderName) detailParts.push('投稿: ' + info.uploaderName);

    const thumbHtml = info.photoUrl
      ? '<img src="' + esc(info.photoUrl) + '" alt="" class="pm-pa-thumb" data-pm-pa-zoom>'
      : '<div class="pm-weather-banner-icon">' + (isUrgent ? '🚨' : '⚠️') + '</div>';

    banner.innerHTML =
      '<div class="pm-weather-banner-row">' +
      thumbHtml +
      '  <div class="pm-weather-banner-body">' +
      '    <div class="pm-weather-banner-title">' + esc(info.title || '⚠️ AI写真異常検知') + '</div>' +
      (detailParts.length ? '    <div class="pm-weather-banner-detail">' + esc(detailParts.join(' ／ ')) + '</div>' : '') +
      '    <div class="pm-weather-banner-actions">' +
      (info.photoUrl ? '      <button type="button" class="pm-weather-banner-btn is-primary" data-pm-pa-open>🖼 写真を確認</button>' : '') +
      '      <button type="button" class="pm-weather-banner-btn" data-pm-pa-settings>⚙️ 設定</button>' +
      '      <button type="button" class="pm-weather-banner-btn" data-pm-pa-dismiss>OK</button>' +
      '    </div>' +
      '  </div>' +
      '  <button type="button" class="pm-weather-banner-close" aria-label="閉じる">×</button>' +
      '</div>';

    const dismiss = function () {
      banner.remove();
      cleanupBannerStackIfEmpty();
    };
    const zoomImg = banner.querySelector('[data-pm-pa-zoom]');
    if (zoomImg) zoomImg.addEventListener('click', function () { openPhotoAnomalyLightbox(info.photoUrl); });
    const openBtn = banner.querySelector('[data-pm-pa-open]');
    if (openBtn) openBtn.addEventListener('click', function () { openPhotoAnomalyLightbox(info.photoUrl); });
    banner.querySelector('[data-pm-pa-settings]').addEventListener('click', function () {
      openNotificationSettingsModal('photo_anomaly_alert');
      dismiss();
    });
    banner.querySelector('[data-pm-pa-dismiss]').addEventListener('click', dismiss);
    banner.querySelector('.pm-weather-banner-close').addEventListener('click', dismiss);
    stack.appendChild(banner);
  }

  function showDailyReportBanner(info) {
    const stack = ensureBannerStack();
    if (!stack) return;
    const isMorning = info.reportKind === 'morning';
    const bannerId = 'pmDailyBanner_' + String(info.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '');
    const existing = document.getElementById(bannerId);
    if (existing) existing.remove();

    const banner = document.createElement('div');
    banner.id = bannerId;
    banner.className = 'pm-weather-banner ' + (isMorning ? 'is-daily-morning' : 'is-daily-evening');
    banner.setAttribute('role', 'status');

    const summaryLine = String(info.body || info.preview || '').split('\n').filter(Boolean).slice(0, 2).join(' ／ ');

    banner.innerHTML =
      '<div class="pm-weather-banner-row">' +
      '  <div class="pm-weather-banner-icon">' + (isMorning ? '🌅' : '🌇') + '</div>' +
      '  <div class="pm-weather-banner-body">' +
      '    <div class="pm-weather-banner-title">' + esc(info.title || (isMorning ? '朝の作業予定連絡' : '夕方の作業まとめ')) + '</div>' +
      (summaryLine ? '    <div class="pm-weather-banner-detail">' + esc(summaryLine.slice(0, 120)) + '</div>' : '') +
      '    <div class="pm-weather-banner-actions">' +
      '      <button type="button" class="pm-weather-banner-btn is-primary" data-pm-dr-open>📋 内容を見る</button>' +
      (isMorning ? '      <button type="button" class="pm-weather-banner-btn" data-pm-dr-sched>📅 予定を開く</button>' : '') +
      '      <button type="button" class="pm-weather-banner-btn" data-pm-dr-dismiss>OK</button>' +
      '    </div>' +
      '  </div>' +
      '  <button type="button" class="pm-weather-banner-close" aria-label="閉じる">×</button>' +
      '</div>';

    const dismiss = function () {
      banner.remove();
      cleanupBannerStackIfEmpty();
    };
    banner.querySelector('[data-pm-dr-open]').addEventListener('click', function () {
      if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
        global._activityNoticeCategoryFilter = 'daily_report';
        global.openWorkerActivityNoticeModal_();
      } else {
        window.location.href = '/worker.html?openNotice=daily_report';
      }
      dismiss();
    });
    const schedBtn = banner.querySelector('[data-pm-dr-sched]');
    if (schedBtn) {
      schedBtn.addEventListener('click', function () {
        window.location.href = '/schedule.html';
      });
    }
    banner.querySelector('[data-pm-dr-dismiss]').addEventListener('click', dismiss);
    banner.querySelector('.pm-weather-banner-close').addEventListener('click', dismiss);
    stack.appendChild(banner);
  }

  async function showBrowserNotificationDeduped(opts) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const title = String(opts.title || '情熱MAP 通知');
    const body = String(opts.body || '');
    const tag = String(opts.tag || ('pm-rem-' + Date.now()));
    const url = String(opts.url || '/worker.html?openNotice=reminder');
    try {
      const reg = await getActiveSwRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body: body,
          icon: '/icon.png',
          badge: '/icon.png',
          tag: tag,
          renotify: Boolean(opts.renotify),
          data: { url: url }
        });
        return;
      }
    } catch (e) {}
    try {
      new Notification(title, { body: body, icon: '/icon.png', tag: tag });
    } catch (e2) {}
  }

  function isReminderRuleKey(ruleKey) {
    const k = String(ruleKey || '');
    return k === 'broadcast' || k.indexOf('reminder:') === 0 || k.indexOf('personal_reminder:') === 0 || k.indexOf('shipping_deadline:') === 0;
  }

  // ========================================================================
  // 出荷締め切り時間管理 共通ヘルパー（window.PassionMapShippingDeadlines）
  // ========================================================================
  function sdNormalizeTextKey(s) {
    return String(s == null ? '' : s)
      .trim()
      .toLowerCase()
      .replace(/[\u30a1-\u30f6]/g, function (ch) {
        return String.fromCharCode(ch.charCodeAt(0) - 0x60);
      })
      .replace(/[ー－\-_\s　]/g, '');
  }

  function sdTimeToMins(hhmm) {
    const norm = normalizeHHMMClient(hhmm, '14:00');
    const p = norm.split(':');
    return Number(p[0]) * 60 + Number(p[1]);
  }

  function sdMinsToTime(mins) {
    const wrapped = ((Math.round(Number(mins) || 0) % 1440) + 1440) % 1440;
    return pad2(Math.floor(wrapped / 60)) + ':' + pad2(wrapped % 60);
  }

  function sdWeekdayOfYmd(ymd) {
    const m = String(ymd || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return getJstNowInfo().dayOfWeek;
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  }

  function sdNewId() {
    return 'sd_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function sdNormalizeItem(raw, idx) {
    if (!raw || typeof raw !== 'object') return null;
    const chan = (raw.channels && typeof raw.channels === 'object') ? raw.channels : {};
    const rcpt = (raw.recipients && typeof raw.recipients === 'object') ? raw.recipients : {};
    const rawOffsets = Array.isArray(raw.offsetsMinutes) ? raw.offsetsMinutes : [60, 30, 15];
    const offMap = {};
    const offsets = [];
    rawOffsets.forEach(function (x) {
      const n = Math.round(Number(x));
      if (!isFinite(n) || n < 0 || n > 240 || offMap[n]) return;
      offMap[n] = true;
      offsets.push(n);
    });
    offsets.sort(function (a, b) { return b - a; });
    if (offsets.length > 6) offsets.length = 6;
    if (!offsets.length) offsets.push(30);

    const rawDows = Array.isArray(raw.daysOfWeek) ? raw.daysOfWeek : [1, 2, 3, 4, 5, 6];
    const dowMap = {};
    const dows = [];
    rawDows.forEach(function (x) {
      const n = Math.round(Number(x));
      if (!isFinite(n) || n < 0 || n > 6 || dowMap[n]) return;
      dowMap[n] = true;
      dows.push(n);
    });
    dows.sort(function (a, b) { return a - b; });
    if (!dows.length) dows.push(0, 1, 2, 3, 4, 5, 6);

    const prepRaw = Number(raw.prepMinutes);
    const prepMinutes = isFinite(prepRaw) ? Math.max(0, Math.min(360, Math.round(prepRaw))) : 60;
    const colorRaw = String(raw.color || '').trim().toLowerCase();
    const color = /^#[0-9a-f]{6}$/.test(colorRaw) ? colorRaw : DEADLINE_COLOR_PRESETS[(idx || 0) % DEADLINE_COLOR_PRESETS.length];
    const idRaw = String(raw.id == null ? '' : raw.id).trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);

    return {
      id: idRaw || sdNewId(),
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
      cropName: String(raw.cropName || '').trim().slice(0, 60),
      destination: String(raw.destination || '').trim().slice(0, 80),
      deadlineTime: normalizeHHMMClient(raw.deadlineTime, '14:00'),
      prepMinutes: prepMinutes,
      daysOfWeek: dows,
      color: color,
      note: String(raw.note || '').replace(/\r\n/g, '\n').trim().slice(0, 200),
      notifyEnabled: typeof raw.notifyEnabled === 'boolean' ? raw.notifyEnabled : true,
      offsetsMinutes: offsets,
      channels: {
        inApp: typeof chan.inApp === 'boolean' ? chan.inApp : true,
        email: typeof chan.email === 'boolean' ? chan.email : false,
        webPush: typeof chan.webPush === 'boolean' ? chan.webPush : true
      },
      sound: typeof raw.sound === 'boolean' ? raw.sound : true,
      recipients: {
        mode: (rcpt.mode === 'admins' || rcpt.mode === 'selected') ? rcpt.mode : 'all',
        memberIds: Array.isArray(rcpt.memberIds) ? rcpt.memberIds.map(String).filter(Boolean).slice(0, 200) : [],
        extraEmails: Array.isArray(rcpt.extraEmails) ? rcpt.extraEmails.map(String).filter(Boolean).slice(0, 50) : []
      }
    };
  }

  function sdNormalizeList(raw) {
    const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) ? raw.items : []);
    const seen = {};
    const out = [];
    for (let i = 0; i < arr.length && out.length < 60; i++) {
      const norm = sdNormalizeItem(arr[i], i);
      if (!norm || seen[norm.id]) continue;
      seen[norm.id] = true;
      out.push(norm);
    }
    return out;
  }

  function sdEnrich(item) {
    const deadlineMins = sdTimeToMins(item.deadlineTime);
    const prepMinutes = Number(item.prepMinutes) || 0;
    const prepStartMins = Math.max(0, deadlineMins - prepMinutes);
    const cropLabel = item.cropName || '全作物';
    const destLabel = item.destination || '全出荷先';
    const displayLabel = (item.cropName || item.destination)
      ? (cropLabel + ' → ' + destLabel)
      : '出荷締切';
    const shortLabel = item.cropName && item.destination
      ? (item.cropName + '→' + item.destination)
      : (item.cropName || item.destination || '出荷締切');
    return Object.assign({}, item, {
      deadlineMins: deadlineMins,
      prepStartMins: prepStartMins,
      prepStartTime: sdMinsToTime(prepStartMins),
      cropLabel: cropLabel,
      destLabel: destLabel,
      displayLabel: displayLabel,
      shortLabel: shortLabel
    });
  }

  function sdGetForDate(dateYmd, sourceList) {
    const list = Array.isArray(sourceList) ? sdNormalizeList(sourceList) : state.shippingDeadlines;
    const wd = sdWeekdayOfYmd(dateYmd || getJstYmd(0));
    return list
      .filter(function (it) {
        return it && it.enabled && Array.isArray(it.daysOfWeek) && it.daysOfWeek.indexOf(wd) >= 0;
      })
      .map(sdEnrich)
      .sort(function (a, b) {
        if (a.deadlineMins !== b.deadlineMins) return a.deadlineMins - b.deadlineMins;
        return a.shortLabel.localeCompare(b.shortLabel, 'ja');
      });
  }

  function sdMatchTask(taskOrObj, dateYmd, sourceList) {
    const list = sdGetForDate(dateYmd, sourceList);
    if (!list.length) return [];
    let workName = '';
    let cropName = '';
    let fieldName = '';
    let notes = '';
    let destination = '';
    if (typeof taskOrObj === 'string') {
      workName = taskOrObj;
    } else if (taskOrObj && typeof taskOrObj === 'object') {
      workName = String(taskOrObj.workName || taskOrObj.title || '');
      cropName = String(taskOrObj.cropName || taskOrObj.crop || '');
      fieldName = String(taskOrObj.fieldName || taskOrObj.field || '');
      notes = String(taskOrObj.notes || taskOrObj.detail || taskOrObj.note || '');
      destination = String(taskOrObj.destination || '');
    }
    const rawAll = [workName, cropName, fieldName, notes, destination].join(' ');
    if (!rawAll.trim()) return [];
    const normAll = sdNormalizeTextKey(rawAll);
    const normCrop = sdNormalizeTextKey(cropName);
    const normDest = sdNormalizeTextKey(destination);
    const isShippingKw = SD_SHIPPING_KW_RE.test(rawAll);
    const isHarvestKw = SD_HARVEST_KW_RE.test(rawAll);

    return list.filter(function (item) {
      const itemCropKey = sdNormalizeTextKey(item.cropName);
      const itemDestKey = sdNormalizeTextKey(item.destination);
      const destMatched = Boolean(itemDestKey && (normDest.indexOf(itemDestKey) >= 0 || normAll.indexOf(itemDestKey) >= 0));
      if (itemCropKey) {
        const cropMatched = (normCrop && (normCrop.indexOf(itemCropKey) >= 0 || itemCropKey.indexOf(normCrop) >= 0)) ||
          normAll.indexOf(itemCropKey) >= 0;
        if (!cropMatched) return false;
        return isShippingKw || isHarvestKw || destMatched;
      }
      if (itemDestKey && destMatched) return true;
      return isShippingKw;
    });
  }

  function sdFormatCountdown(deadlineMins, nowMins) {
    const diff = Math.round(Number(deadlineMins) - Number(nowMins));
    if (diff < 0) return '締切済';
    if (diff === 0) return '今が締切';
    if (diff < 60) return 'あと' + diff + '分';
    const h = Math.floor(diff / 60);
    const m = diff % 60;
    return 'あと' + h + '時間' + (m > 0 ? (m + '分') : '');
  }

  function sdBuildPreset(presetKey) {
    const idx = (state.shippingDeadlinesDraft || []).length;
    const base = {
      id: sdNewId(),
      enabled: true,
      cropName: '',
      destination: '',
      deadlineTime: '14:00',
      prepMinutes: 60,
      daysOfWeek: [1, 2, 3, 4, 5, 6],
      color: DEADLINE_COLOR_PRESETS[idx % DEADLINE_COLOR_PRESETS.length],
      note: '',
      notifyEnabled: true,
      offsetsMinutes: [60, 30, 15],
      channels: { inApp: true, email: false, webPush: true },
      sound: true,
      recipients: { mode: 'all', memberIds: [], extraEmails: [] }
    };
    if (presetKey === 'morning') {
      base.deadlineTime = '11:00';
      base.prepMinutes = 60;
      base.note = '午前便の出荷締切';
      base.color = '#1565c0';
    } else if (presetKey === 'noon') {
      base.deadlineTime = '14:00';
      base.prepMinutes = 60;
      base.note = '当日出しラベル発行14時まで';
      base.color = '#e65100';
    } else if (presetKey === 'evening') {
      base.deadlineTime = '17:00';
      base.prepMinutes = 90;
      base.note = '夕方便・翌日販売分の締切';
      base.color = '#6a1b9a';
    }
    return base;
  }

  async function sdGetCacheKey() {
    let orgId = 'default';
    try {
      if (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.getCurrentOrgId === 'function') {
        orgId = await global.PassionMapSupabaseBridge.getCurrentOrgId().catch(function () { return 'default'; });
      }
    } catch (e) {}
    return 'pmShippingDeadlinesCache:' + orgId;
  }

  async function ensureShippingDeadlinesLoaded(force) {
    if (!hasActiveSession()) return state.shippingDeadlines;
    if (!force && state.sdLoaded) return state.shippingDeadlines;
    if (!force && state.sdLoadingPromise) return state.sdLoadingPromise;

    const p = (async function () {
      const cacheKey = await sdGetCacheKey();
      if (!force) {
        try {
          const cachedRaw = sessionStorage.getItem(cacheKey);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            if (cached && cached.at && (Date.now() - cached.at < 10 * 60 * 1000) && Array.isArray(cached.items)) {
              state.shippingDeadlines = sdNormalizeList(cached.items);
              state.sdCropCandidates = Array.isArray(cached.cropCandidates) ? cached.cropCandidates : [];
              state.sdDestCandidates = Array.isArray(cached.destinationCandidates) ? cached.destinationCandidates : [];
              state.sdLoaded = true;
              return state.shippingDeadlines;
            }
          }
        } catch (e) {}
      }
      try {
        const res = await callBridgeAction('shipDeadline_getConfig', {});
        const items = sdNormalizeList(res && res.items);
        state.shippingDeadlines = items;
        state.sdCropCandidates = Array.isArray(res && res.cropCandidates) ? res.cropCandidates : [];
        state.sdDestCandidates = Array.isArray(res && res.destinationCandidates) ? res.destinationCandidates : [];
        state.sdLoaded = true;
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify({
            at: Date.now(),
            items: items,
            cropCandidates: state.sdCropCandidates,
            destinationCandidates: state.sdDestCandidates
          }));
        } catch (e) {}
        try {
          global.dispatchEvent(new CustomEvent('passionmap:shipping-deadlines-updated', { detail: { items: items } }));
        } catch (e) {}
        return items;
      } catch (err) {
        console.warn('ensureShippingDeadlinesLoaded:', err);
        return state.shippingDeadlines;
      } finally {
        state.sdLoadingPromise = null;
      }
    })();
    state.sdLoadingPromise = p;
    return p;
  }

  function findShippingDeadlineDraft(id) {
    return (state.shippingDeadlinesDraft || []).find(function (x) { return x && x.id === id; }) || null;
  }

  function syncRecentInAppDeliveries(cfg, notifyLive) {
    const list = (cfg && Array.isArray(cfg.deliveries)) ? cfg.deliveries : [];
    const curId = cfg && cfg.currentMember && cfg.currentMember.id;
    const ps = applyPersonalSoundPrefs(cfg && cfg.personalSettings);
    const cutoff = Date.now() - 72 * 3600 * 1000;
    const liveCutoff = Date.now() - 15 * 60 * 1000;
    list.forEach(function (d) {
      if (!d || d.channel !== 'in_app' || d.status !== 'sent') return;
      const createdMs = Date.parse(d.created_at || '');
      if (!isFinite(createdMs) || createdMs < cutoff) return;
      if (d.recipient_target && String(d.recipient_target).indexOf('member:') === 0) {
        if (!curId || d.recipient_target !== ('member:' + curId)) return;
      }
      const p = (d.payload && typeof d.payload === 'object') ? d.payload : {};
      if (Array.isArray(p.memberIds) && curId && p.memberIds.indexOf(curId) < 0) return;

      const rk = String(d.rule_key || '');
      if (rk === 'find_hub_sudden_move') {
        const preview = String(d.body || '').replace(/\n+/g, ' ／ ');
        const info = {
          id: 'srv_fh_' + String(d.id),
          savedAt: createdMs,
          targetDate: String(d.target_date || '').slice(0, 10),
          dismissKey: String(d.id),
          title: String(d.title || '📡 Find急移動アラート'),
          trackerName: p.trackerName || p.assetName || '',
          preview: preview
        };
        pushFindMoveNoticeToActivityFeed(info);
        if (notifyLive && createdMs >= liveCutoff) {
          const shownKey = 'pmNotifShown:' + String(d.id);
          let alreadyShown = false;
          try { alreadyShown = Boolean(localStorage.getItem(shownKey)); } catch (e) {}
          if (!alreadyShown) {
            try { localStorage.setItem(shownKey, '1'); } catch (e) {}
            try {
              if (!localStorage.getItem('pmFindMoveDismissed:' + info.dismissKey)) {
                showFindMoveBanner(info);
              }
            } catch (e) {
              showFindMoveBanner(info);
            }
            if (ps.soundEnabled !== false) playNotificationChime('work');
          }
        }
        return;
      }

      if (rk === 'growth_alert') {
        const gaInfo = {
          id: 'srv_ga_' + String(d.id),
          savedAt: createdMs,
          workDate: String(d.target_date || '').slice(0, 10),
          polyId: String(p.polyId || ''),
          polyName: String(p.polyName || ''),
          recordId: String(p.recordId || ''),
          crop: String(p.crop || ''),
          variety: String(p.variety || ''),
          checkLabels: Array.isArray(p.checkLabels) ? p.checkLabels : [],
          hasUrgent: Boolean(p.hasUrgent),
          title: String(d.title || '🌱 生育チェック通知'),
          notes: String(p.notes || ''),
          preview: String(d.body || '').replace(/\n+/g, ' ／ '),
          userName: String(p.authorName || '生育通知'),
          authorName: String(p.authorName || ''),
          isEdit: Boolean(p.isEdit)
        };
        if (typeof global.pushGrowthAlertServerNotice_ === 'function') {
          global.pushGrowthAlertServerNotice_(gaInfo);
        }
        if (notifyLive && createdMs >= liveCutoff) {
          const shownKey = 'pmNotifShown:' + String(d.id);
          let alreadyShown = false;
          try { alreadyShown = Boolean(localStorage.getItem(shownKey)); } catch (e) {}
          if (!alreadyShown) {
            try { localStorage.setItem(shownKey, '1'); } catch (e) {}
            showGrowthAlertBanner(gaInfo);
            if (ps.soundEnabled !== false) {
              playNotificationChime('alert');
            }
            if (ps.browserNotifEnabled !== false) {
              showBrowserNotificationDeduped({
                title: gaInfo.title,
                body: gaInfo.checkLabels.join('・') || gaInfo.preview,
                tag: 'growth-' + String(gaInfo.polyId || d.id),
                renotify: true,
                url: '/worker.html?openNotice=growth' + (gaInfo.polyId ? ('&polyId=' + encodeURIComponent(gaInfo.polyId)) : '')
              });
            }
          }
        }
        return;
      }

      if (rk === 'photo_anomaly_alert') {
        const paInfo = {
          id: 'srv_pa_' + String(d.id),
          savedAt: createdMs,
          targetDate: String(d.target_date || '').slice(0, 10),
          title: String(d.title || '⚠️ AI写真異常検知'),
          body: String(d.body || ''),
          photoUrl: String(p.photoUrl || ''),
          categoryLabel: String(p.categoryLabel || ''),
          fieldName: String(p.fieldName || ''),
          uploaderName: String(p.uploaderName || ''),
          primaryIssue: String(p.primaryIssue || ''),
          matchedIssues: Array.isArray(p.matchedIssues) ? p.matchedIssues : [],
          severityScore: p.severityScore != null ? Number(p.severityScore) : null,
          overallConfidence: p.overallConfidence != null ? Number(p.overallConfidence) : null
        };
        if (notifyLive && createdMs >= liveCutoff) {
          const shownKey = 'pmNotifShown:' + String(d.id);
          let alreadyShown = false;
          try { alreadyShown = Boolean(localStorage.getItem(shownKey)); } catch (e) {}
          if (!alreadyShown) {
            try { localStorage.setItem(shownKey, '1'); } catch (e) {}
            showPhotoAnomalyBanner(paInfo);
            if (ps.soundEnabled !== false) {
              playNotificationChime('alert');
            }
            if (ps.browserNotifEnabled !== false) {
              showBrowserNotificationDeduped({
                title: paInfo.title,
                body: paInfo.body.split('\n').slice(0, 2).join(' ／ '),
                tag: 'photo-anomaly-' + String(p.assetId || d.id),
                renotify: true,
                url: '/worker.html?openNotice=photo_anomaly'
              });
            }
          }
        }
        return;
      }

      if (rk === 'clock_out_missing') {
        const coInfo = {
          id: 'srv_co_' + String(d.id),
          savedAt: createdMs,
          workDate: String(d.target_date || '').slice(0, 10),
          reportKind: 'evening',
          title: String(d.title || '🏠 未退勤アラート'),
          body: String(d.body || ''),
          preview: String(d.body || '').replace(/\n+/g, ' ／ ')
        };
        if (typeof global.pushDailyReportActivityNotice_ === 'function') {
          global.pushDailyReportActivityNotice_(coInfo);
        }
        if (notifyLive && createdMs >= liveCutoff) {
          const shownKey = 'pmNotifShown:' + String(d.id);
          let alreadyShown = false;
          try { alreadyShown = Boolean(localStorage.getItem(shownKey)); } catch (e) {}
          if (!alreadyShown) {
            try { localStorage.setItem(shownKey, '1'); } catch (e) {}
            showDailyReportBanner(coInfo);
            if (ps.soundEnabled !== false) {
              playNotificationChime('alert');
            }
            if (ps.browserNotifEnabled !== false) {
              showBrowserNotificationDeduped({
                title: coInfo.title,
                body: String(coInfo.body || '').split('\n').filter(Boolean).slice(0, 2).join(' / '),
                tag: 'clock-out-missing-' + coInfo.workDate,
                renotify: true,
                url: '/worker.html?openNotice=clock_out_missing'
              });
            }
          }
        }
        return;
      }

      if (rk === 'attendance_missing') {
        const amInfo = {
          id: 'srv_am_' + String(d.id),
          savedAt: createdMs,
          workDate: String(d.target_date || '').slice(0, 10),
          reportKind: 'morning',
          title: String(d.title || '⏰ 未出勤アラート'),
          body: String(d.body || ''),
          preview: String(d.body || '').replace(/\n+/g, ' ／ ')
        };
        if (typeof global.pushDailyReportActivityNotice_ === 'function') {
          global.pushDailyReportActivityNotice_(amInfo);
        }
        if (notifyLive && createdMs >= liveCutoff) {
          const shownKey = 'pmNotifShown:' + String(d.id);
          let alreadyShown = false;
          try { alreadyShown = Boolean(localStorage.getItem(shownKey)); } catch (e) {}
          if (!alreadyShown) {
            try { localStorage.setItem(shownKey, '1'); } catch (e) {}
            showDailyReportBanner(amInfo);
            if (ps.soundEnabled !== false) {
              playNotificationChime('alert');
            }
            if (ps.browserNotifEnabled !== false) {
              showBrowserNotificationDeduped({
                title: amInfo.title,
                body: String(amInfo.body || '').split('\n').filter(Boolean).slice(0, 2).join(' / '),
                tag: 'attendance-missing-' + amInfo.workDate,
                renotify: true,
                url: '/worker.html?openNotice=attendance_missing'
              });
            }
          }
        }
        return;
      }

      if (rk === 'daily_morning_brief' || rk === 'daily_evening_summary') {
        const reportKind = rk === 'daily_morning_brief' ? 'morning' : 'evening';
        const drInfo = {
          id: 'srv_dr_' + String(d.id),
          savedAt: createdMs,
          workDate: String(d.target_date || '').slice(0, 10),
          reportKind: reportKind,
          title: String(d.title || (reportKind === 'morning' ? '🌅 朝の作業予定連絡' : '🌇 夕方の作業まとめ')),
          body: String(d.body || ''),
          preview: String(d.body || '').replace(/\n+/g, ' ／ ')
        };
        if (typeof global.pushDailyReportActivityNotice_ === 'function') {
          global.pushDailyReportActivityNotice_(drInfo);
        }
        if (notifyLive && createdMs >= liveCutoff) {
          const shownKey = 'pmNotifShown:' + String(d.id);
          let alreadyShown = false;
          try { alreadyShown = Boolean(localStorage.getItem(shownKey)); } catch (e) {}
          if (!alreadyShown) {
            try { localStorage.setItem(shownKey, '1'); } catch (e) {}
            showDailyReportBanner(drInfo);
            if (ps.soundEnabled !== false) {
              playNotificationChime(reportKind === 'morning' ? 'meeting' : 'work');
            }
            if (ps.browserNotifEnabled !== false) {
              showBrowserNotificationDeduped({
                title: drInfo.title,
                body: String(drInfo.body || '').split('\n').filter(Boolean).slice(0, 2).join(' / '),
                tag: 'daily-' + reportKind + '-' + drInfo.workDate,
                renotify: true,
                url: reportKind === 'morning' ? '/schedule.html' : '/worker.html?openNotice=daily_report'
              });
            }
          }
        }
        return;
      }

      if (rk === 'market_price_surge') {
        const msNames = Array.isArray(p.matchedCropNames) ? p.matchedCropNames : [];
        const dismissKey = String(d.target_date || '').slice(0, 10) + ':' + msNames.slice().sort().join(',');
        const preview = String(d.body || '').replace(/\n+/g, ' ／ ');
        const info = {
          id: 'srv_ms_' + String(d.id),
          savedAt: createdMs,
          targetDate: String(d.target_date || '').slice(0, 10),
          dismissKey: dismissKey,
          title: String(d.title || '📈 相場値上がり予測アラート'),
          marketRegion: p.marketRegion || '',
          marketLabel: p.marketLabel || '',
          matchedCropNames: msNames,
          matchedCrops: Array.isArray(p.matchedCrops) ? p.matchedCrops : [],
          preview: preview
        };
        pushMarketSurgeNoticeToActivityFeed(info);
        if (notifyLive && createdMs >= liveCutoff) {
          const shownKey = 'pmNotifShown:' + String(d.id);
          let alreadyShown = false;
          try { alreadyShown = Boolean(localStorage.getItem(shownKey)); } catch (e) {}
          if (!alreadyShown) {
            try { localStorage.setItem(shownKey, '1'); } catch (e) {}
            try {
              if (!localStorage.getItem('pmMarketSurgeDismissed:' + dismissKey)) {
                showMarketSurgeBanner(info);
              }
            } catch (e) {
              showMarketSurgeBanner(info);
            }
          }
        }
        return;
      }

      if (isReminderRuleKey(rk)) {
        const isBroadcast = rk === 'broadcast';
        const isPersonal = rk.indexOf('personal_reminder:') === 0;
        if (!isBroadcast && !isPersonal && ps.muteOrgReminders) return;
        const preview = String(d.body || '').replace(/\n+/g, ' ／ ');
        pushReminderNoticeToActivityFeed({
          id: 'srv_rem_' + String(d.id),
          savedAt: createdMs,
          workDate: String(d.target_date || '').slice(0, 10),
          title: String(d.title || (isBroadcast ? '📣 一斉お知らせ' : '⏰ リマインダー')),
          preview: preview,
          category: p.category || 'other',
          kind: isBroadcast ? 'broadcast' : (isPersonal ? 'personal_reminder' : 'org_reminder'),
          targetTime: p.targetTime || '',
          userName: isBroadcast ? (p.senderName || '一斉通知') : (isPersonal ? '個人リマインダー' : '一斉リマインダー')
        });

        if (notifyLive && createdMs >= liveCutoff) {
          const shownKey = 'pmNotifShown:' + String(d.id);
          let alreadyShown = false;
          try { alreadyShown = Boolean(localStorage.getItem(shownKey)); } catch (e) {}
          if (!alreadyShown) {
            try { localStorage.setItem(shownKey, '1'); } catch (e) {}
            const info = {
              id: 'live_' + String(d.id),
              kind: isBroadcast ? 'broadcast' : (isPersonal ? 'personal_reminder' : 'org_reminder'),
              category: p.category || 'other',
              isPersonal: isPersonal,
              title: String(d.title || '通知'),
              message: String(d.body || '').split('\n')[0] || '',
              targetTime: p.targetTime || '',
              sourceLabel: isBroadcast ? ('送信者: ' + (p.senderName || '管理者')) : (isPersonal ? '個人リマインダー' : '一斉リマインダー')
            };
            showReminderBanner(info);
            if (ps.soundEnabled !== false && p.sound !== false) {
              playNotificationChime(isBroadcast ? 'broadcast' : (p.category || 'work'));
            }
            if (isBroadcast && ps.browserNotifEnabled !== false) {
              showBrowserNotificationDeduped({
                title: info.title,
                body: info.message,
                tag: 'broadcast-' + String(d.slot_key || d.id),
                renotify: true,
                url: '/worker.html?openNotice=reminder'
              });
            }
          }
        }
        return;
      }

      if (rk === 'house_ventilation') {
        const hvTitle = String(d.title || '🪟 ハウス換気アラート');
        const hvBody = String(d.body || '');
        const hvTargetDate = String(d.target_date || '').slice(0, 10) || getJstYmd(0);
        if (typeof global.pushWeatherAlertActivityNotice_ === 'function') {
          global.pushWeatherAlertActivityNotice_({
            id: 'srv_inapp_' + String(d.id),
            savedAt: createdMs,
            workDate: hvTargetDate,
            title: hvTitle,
            locationLabel: p.locationLabel || '',
            preview: hvBody.replace(/\n+/g, ' ／ ')
          });
        }
        if (notifyLive && createdMs >= liveCutoff) {
          const isTest = Boolean(p.isTest || hvTitle.indexOf('【テスト】') === 0);
          let alertKind = String(p.alertKind || '').trim();
          if (!alertKind) {
            if (hvTitle.indexOf('閉める事前予報') >= 0) alertKind = 'pre_close';
            else if (hvTitle.indexOf('開ける事前予報') >= 0) alertKind = 'pre_open';
            else if (hvTitle.indexOf('ハウスを閉める') >= 0 || hvTitle.indexOf('閉める') >= 0) alertKind = 'close';
            else alertKind = 'open';
          }
          const dismissKey = (isTest ? 'srv_test_' : 'srv_') + String(d.id);
          const extraDismissKeys = [];
          let clientDismissed = false;
          if (!isTest) {
            const hvRule = getRuleByKey(cfg && cfg.settings, 'house_ventilation');
            const cooldownMin = Math.max(30, Number((hvRule && hvRule.condition && hvRule.condition.cooldownMinutes) || 120));
            const clientDismissKey = hvTargetDate + ':' + alertKind + ':' + Math.floor(Date.now() / (cooldownMin * 60000));
            extraDismissKeys.push(clientDismissKey);
            try { clientDismissed = Boolean(localStorage.getItem('pmHouseVentDismissed:' + clientDismissKey)); } catch (e) {}
          }
          let alreadyDismissed = false;
          try { alreadyDismissed = Boolean(localStorage.getItem('pmHouseVentDismissed:' + dismissKey)); } catch (e) {}
          if (!alreadyDismissed && !clientDismissed) {
            showHouseVentBanner({
              id: 'srv_hv_' + String(d.id),
              targetDate: hvTargetDate,
              alertKind: alertKind,
              dismissKey: dismissKey,
              extraDismissKeys: extraDismissKeys,
              isTest: isTest,
              title: hvTitle,
              body: hvBody,
              currentTempC: p.currentTempC,
              openTempC: p.openTempC,
              closeTempC: p.closeTempC,
              forecastMinC: p.forecastMinC,
              forecastMaxC: p.forecastMaxC,
              locationLabel: p.locationLabel || '',
              houses: Array.isArray(p.houses) ? p.houses : []
            });
          }
        }
        return;
      }

      if (typeof global.pushWeatherAlertActivityNotice_ === 'function') {
        global.pushWeatherAlertActivityNotice_({
          id: 'srv_inapp_' + String(d.id),
          savedAt: createdMs,
          workDate: String(d.target_date || '').slice(0, 10),
          title: String(d.title || '☔ 雨予報アラート'),
          rainMm: p.rainMm,
          probMax: p.probMax,
          peakHour: p.peakHour || '',
          peakMmPerH: p.peakMmPerH || 0,
          locationLabel: p.locationLabel || '',
          preview: String(d.body || '').replace(/\n+/g, ' ／ ')
        });
      }
    });
  }

  function handleOpenNoticeDeepLinkOnce() {
    if (state.deepLinkHandled) return;
    try {
      const sp = new URLSearchParams(window.location.search || '');
      const openNotice = sp.get('openNotice');
      const polyIdParam = sp.get('polyId') || '';
      if (!openNotice) return;
      state.deepLinkHandled = true;
      sp.delete('openNotice');
      if (openNotice === 'growth') sp.delete('polyId');
      const nextSearch = sp.toString();
      const nextUrl = window.location.pathname + (nextSearch ? ('?' + nextSearch) : '') + (window.location.hash || '');
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', nextUrl);
      }
      setTimeout(function () {
        if (isJmGuidePage()) {
          if (openNotice === 'settings') {
            openNotificationSettingsModal();
          } else if (typeof global.openJmGuideNotificationsSheet_ === 'function') {
            global.openJmGuideNotificationsSheet_();
          } else {
            openNotificationSettingsModal();
          }
          return;
        }
        if (openNotice === 'settings') {
          openNotificationSettingsModal();
        } else if (openNotice === 'growth') {
          if (polyIdParam && typeof global.openActivityNoticeTarget_ === 'function') {
            global.openActivityNoticeTarget_('growth_alert', polyIdParam, '');
          } else if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
            global._activityNoticeCategoryFilter = 'growth';
            global.openWorkerActivityNoticeModal_();
          }
        } else if (openNotice === 'clock_out_missing') {
          if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
            global.openWorkerActivityNoticeModal_();
          } else {
            openNotificationSettingsModal('clock_out_missing');
          }
        } else if (openNotice === 'attendance_missing') {
          if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
            global.openWorkerActivityNoticeModal_();
          } else {
            openNotificationSettingsModal('attendance_missing');
          }
        } else if (openNotice === 'daily_report') {
          if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
            global._activityNoticeCategoryFilter = 'daily_report';
            global.openWorkerActivityNoticeModal_();
          } else {
            openNotificationSettingsModal('daily_evening_summary');
          }
        } else if (openNotice === 'market') {
          if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
            global._activityNoticeCategoryFilter = 'market';
            global.openWorkerActivityNoticeModal_();
          } else {
            openNotificationSettingsModal('market_price_surge');
          }
        } else if (openNotice === 'find') {
          if (typeof global.toggleScheduleFindHubLayer === 'function') {
            global.toggleScheduleFindHubLayer(true);
          } else if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
            global.openWorkerActivityNoticeModal_();
          }
        } else if (openNotice === 'reminder') {
          if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
            global._activityNoticeCategoryFilter = 'reminder';
            global.openWorkerActivityNoticeModal_();
          } else {
            openNotificationSettingsModal('personal_reminders');
          }
        } else if (typeof global.openWorkerActivityNoticeModal_ === 'function') {
          global._activityNoticeCategoryFilter = 'weather';
          global.openWorkerActivityNoticeModal_();
        } else if (typeof global.openWeatherModal === 'function') {
          global.openWeatherModal();
        }
      }, 450);
    } catch (e) {}
  }

  function isJmGuidePage() {
    try {
      if (global.location && /jmguide/i.test(String(global.location.pathname || ''))) return true;
      if (typeof document !== 'undefined' && document.getElementById && document.getElementById('pgMain')) return true;
    } catch (e) {}
    return false;
  }

  async function checkRainAlertInApp(opts) {
    opts = opts || {};
    if (!hasActiveSession()) return null;
    const hideBannerOnJmGuide = isJmGuidePage();
    try {
      const orgId = (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.getCurrentOrgId === 'function')
        ? await global.PassionMapSupabaseBridge.getCurrentOrgId().catch(function () { return 'default'; })
        : 'default';
      const cacheKey = 'pmRainAlertCache:' + orgId;
      let cfg = opts.config || null;

      if (!opts.force && !cfg) {
        try {
          const cachedRaw = sessionStorage.getItem(cacheKey);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            if (cached && cached.at && (Date.now() - cached.at < RAIN_CACHE_TTL_MS)) {
              if (hideBannerOnJmGuide) {
                removeWeatherAlertBanner();
              } else if (cached.bannerInfo && !localStorage.getItem('pmRainAlertDismissed:' + cached.bannerInfo.targetDate)) {
                showWeatherAlertBanner(cached.bannerInfo);
              }
              if (cached.bannerInfo) pushWeatherNoticeToActivityFeed(cached.bannerInfo);
              handleOpenNoticeDeepLinkOnce();
              return cached;
            }
          }
        } catch (e) {}
      }

      if (!cfg) {
        cfg = await callBridgeAction('notifications_getConfig', {});
        state.config = cfg;
      }

      syncRecentInAppDeliveries(cfg, true);
      const settings = cfg && cfg.settings;
      const rule = getRuleByKey(settings, 'rain_tomorrow');
      if (!rule || !rule.enabled || !(rule.channels && rule.channels.inApp) || !isCurrentUserInRuleRecipients(cfg, rule)) {
        removeWeatherAlertBanner();
        if (!opts.skipHouseVent) checkHouseVentAlertInApp({ force: opts.force, config: cfg });
        handleOpenNoticeDeepLinkOnce();
        return null;
      }

      const loc = resolveLocationClientSide(cfg, settings);
      if (!loc) {
        if (!opts.skipHouseVent) checkHouseVentAlertInApp({ force: opts.force, config: cfg });
        handleOpenNoticeDeepLinkOnce();
        return null;
      }

      const forecast = await fetchOpenMeteoForecastClient(loc.lat, loc.lng, rule.condition.dayOffset);
      const matched = forecast.rainMm >= Number(rule.condition.minRainMm || 0) &&
        forecast.probMax >= Number(rule.condition.minProbPct || 0);

      let bannerInfo = null;
      if (matched) {
        const dayWord = rule.condition.dayOffset === 1 ? '明日' : (rule.condition.dayOffset === 0 ? '今日' : (rule.condition.dayOffset + '日後'));
        bannerInfo = {
          id: 'weather_rain_tomorrow_' + forecast.targetDate,
          targetDate: forecast.targetDate,
          title: dayWord + '(' + forecast.dateLabel + ') 雨予報：' + forecast.rainMm + 'mm（基準 ' + rule.condition.minRainMm + 'mm以上）',
          rainMm: forecast.rainMm,
          probMax: forecast.probMax,
          peakHour: forecast.peakHour,
          peakMmPerH: forecast.peakMmPerH,
          rainWindowText: forecast.rainWindowText,
          locationLabel: loc.label,
          preview: '合計 ' + forecast.rainMm + 'mm ／ 降水確率 ' + forecast.probMax + '%' +
            (forecast.rainWindowText ? (' ／ 降りそうな時間: ' + formatRainWhenDetail(forecast.rainWindowText, forecast.peakHour, forecast.peakMmPerH, false)) : '') +
            ' ／ ' + loc.label
        };

        if (hideBannerOnJmGuide) {
          removeWeatherAlertBanner();
        } else {
          try {
            if (!localStorage.getItem('pmRainAlertDismissed:' + forecast.targetDate)) {
              showWeatherAlertBanner(bannerInfo);
            } else {
              removeWeatherAlertBanner();
            }
          } catch (e) {
            showWeatherAlertBanner(bannerInfo);
          }
        }
        pushWeatherNoticeToActivityFeed(bannerInfo);
      } else {
        removeWeatherAlertBanner();
      }

      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), matched: matched, bannerInfo: bannerInfo }));
      } catch (e) {}

      if (!opts.skipHouseVent) {
        checkHouseVentAlertInApp({ force: opts.force, config: cfg });
      }
      handleOpenNoticeDeepLinkOnce();
      return { matched: matched, forecast: forecast, bannerInfo: bannerInfo };
    } catch (err) {
      console.warn('checkRainAlertInApp:', err);
      handleOpenNoticeDeepLinkOnce();
      return null;
    }
  }

  function buildHouseVentBannerTitle(rule, ev, targetHouses) {
    const c = rule.condition;
    const prefix = formatHouseVentTitlePrefix(targetHouses);
    if (ev.alertKind === 'open') {
      const sTxt = c.sustainMinutes > 0 ? ('・' + ev.sustainedMinutes + '分継続') : '';
      return '🪟【ハウスを開ける】' + prefix + '外気温 ' + ev.currentTempC + '℃（基準 ' + c.openTempC + '℃以上' + sTxt + '）';
    }
    if (ev.alertKind === 'close') {
      const sTxt = c.sustainMinutes > 0 ? ('・' + ev.sustainedMinutes + '分継続') : '';
      return '🪟【ハウスを閉める】' + prefix + '外気温 ' + ev.currentTempC + '℃（基準 ' + c.closeTempC + '℃以下' + sTxt + '）';
    }
    if (ev.alertKind === 'pre_open') {
      return '🌤️【開ける事前予報】' + prefix + ev.forecastTimeLabel + '頃に ' + ev.forecastTempC + '℃ 予想（現在 ' + ev.currentTempC + '℃ / 基準 ' + c.openTempC + '℃）';
    }
    if (ev.alertKind === 'pre_close') {
      return '🌆【閉める事前予報】' + prefix + ev.forecastTimeLabel + '頃に ' + ev.forecastTempC + '℃ 予想（現在 ' + ev.currentTempC + '℃ / 基準 ' + c.closeTempC + '℃）';
    }
    return '🌡️ 外気温 ' + ev.currentTempC + '℃';
  }

  async function checkHouseVentAlertInApp(opts) {
    opts = opts || {};
    if (!hasActiveSession()) return null;
    try {
      const orgId = (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.getCurrentOrgId === 'function')
        ? await global.PassionMapSupabaseBridge.getCurrentOrgId().catch(function () { return 'default'; })
        : 'default';
      const cacheKey = 'pmHouseVentCache:' + orgId;
      let cfg = opts.config || null;

      if (!opts.force && !cfg) {
        try {
          const cachedRaw = sessionStorage.getItem(cacheKey);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            if (cached && cached.v === 2 && cached.at && (Date.now() - cached.at < HV_CACHE_TTL_MS)) {
              if (cached.bannerInfo && !localStorage.getItem('pmHouseVentDismissed:' + cached.bannerInfo.dismissKey)) {
                showHouseVentBanner(cached.bannerInfo);
              }
              if (cached.bannerInfo) pushWeatherNoticeToActivityFeed(cached.bannerInfo);
              return cached;
            }
          }
        } catch (e) {}
      }

      if (!cfg) {
        cfg = await callBridgeAction('notifications_getConfig', {});
        state.config = cfg;
      }
      await ensureEnrichedFields(cfg);

      const settings = cfg && cfg.settings;
      const rule = getRuleByKey(settings, 'house_ventilation');
      if (!rule || !rule.enabled || !(rule.channels && rule.channels.inApp) || !isCurrentUserInRuleRecipients(cfg, rule)) {
        removeHouseVentBanner();
        return null;
      }

      const jstNow = getJstNowInfo();
      const dows = Array.isArray(rule.schedule.daysOfWeek) ? rule.schedule.daysOfWeek : [];
      if (dows.indexOf(jstNow.dayOfWeek) < 0 ||
        !isWithinActiveHours(jstNow.hour, Number(rule.schedule.activeStartHour || 0), Number(rule.schedule.activeEndHour != null ? rule.schedule.activeEndHour : 23))) {
        removeHouseVentBanner();
        return null;
      }

      const targetHouses = resolveTargetHouseFields(cfg, rule);
      const loc = resolveHouseVentLocationClientSide(cfg, settings, targetHouses);
      if (!loc) return null;

      const hvData = await fetchHouseVentilationClient(loc.lat, loc.lng);
      const ev = evaluateHouseVentilationClient(hvData, rule.condition);

      let bannerInfo = null;
      if (ev.matched) {
        const cooldownMin = Math.max(30, Number(rule.condition.cooldownMinutes || 120));
        const dismissBucket = Math.floor(Date.now() / (cooldownMin * 60000));
        const dismissKey = ev.targetDate + ':' + ev.alertKind + ':' + dismissBucket;
        const houseSummaries = serializeHouseSummaries(targetHouses);
        const title = buildHouseVentBannerTitle(rule, ev, houseSummaries);
        const previewHouses = houseSummaries.length
          ? (houseSummaries.slice(0, 3).map(formatHouseVentLabel).join('、') + (houseSummaries.length > 3 ? (' ほか' + (houseSummaries.length - 3) + '棟') : '') + ' ／ ')
          : '';
        bannerInfo = {
          id: 'weather_house_vent_' + ev.targetDate + '_' + ev.alertKind + '_' + dismissBucket,
          targetDate: ev.targetDate,
          alertKind: ev.alertKind,
          dismissKey: dismissKey,
          title: title,
          currentTempC: ev.currentTempC,
          openTempC: rule.condition.openTempC,
          closeTempC: rule.condition.closeTempC,
          forecastMaxC: ev.forecastMaxC,
          forecastMinC: ev.forecastMinC,
          locationLabel: loc.label,
          houses: houseSummaries,
          reasonText: ev.reasonText,
          preview: previewHouses + ev.reasonText + ' ／ ' + loc.label
        };

        try {
          if (!localStorage.getItem('pmHouseVentDismissed:' + dismissKey)) {
            showHouseVentBanner(bannerInfo);
          } else {
            removeHouseVentBanner();
          }
        } catch (e) {
          showHouseVentBanner(bannerInfo);
        }
        pushWeatherNoticeToActivityFeed(bannerInfo);
      } else {
        removeHouseVentBanner();
      }

      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ v: 2, at: Date.now(), matched: ev.matched, bannerInfo: bannerInfo }));
      } catch (e) {}

      return { matched: ev.matched, evaluation: ev, bannerInfo: bannerInfo };
    } catch (err) {
      console.warn('checkHouseVentAlertInApp:', err);
      return null;
    }
  }

  function resolveMarketRegionClient(cfg, rawRegion) {
    const r = String(rawRegion || 'auto').trim().toLowerCase();
    if (r && r !== 'auto') {
      const hit = MARKET_REGION_OPTIONS.find(function (o) { return o.key === r; });
      if (hit) return { region: r, label: hit.label };
    }
    if (cfg && cfg.orgDefaultMarket && cfg.orgDefaultMarket.region) {
      return {
        region: cfg.orgDefaultMarket.region,
        label: cfg.orgDefaultMarket.label || cfg.orgDefaultMarket.marketName || cfg.orgDefaultMarket.region
      };
    }
    return { region: 'tokyo', label: '東京・大田' };
  }

  function resolveMarketTrendBoostClient(trend) {
    const t = String(trend || '').trim();
    if (t === '▲') return 4;
    if (t === '△') return 2;
    if (t === '▽') return -1.5;
    if (t === '▼') return -3;
    return 0;
  }

  async function evaluateMarketSurgeClientFallback(cfg, rule) {
    const cond = (rule && rule.condition) || {};
    const crops = Array.isArray(cond.crops) ? cond.crops.filter(Boolean) : [];
    const minRisePct = Number(cond.minRisePct != null ? cond.minRisePct : 10);
    const reqWeather = Boolean(cond.requireWeatherFactor);
    const mkt = resolveMarketRegionClient(cfg, cond.marketRegion);
    const targetDate = getJstYmd(0);

    if (!crops.length) {
      return {
        targetDate: targetDate,
        market: mkt,
        latestMarketDate: '',
        minRisePct: minRisePct,
        requireWeatherFactor: reqWeather,
        crops: [],
        matchedCrops: [],
        matched: false,
        reasonText: '監視対象の作物が設定されていません'
      };
    }

    const ctx = await callBridgeAction('getMarketForecastContext', { region: mkt.region }).catch(function () { return null; });
    const itemStats = (ctx && ctx.itemStats) || {};
    const latestMarketDate = (ctx && ctx.latestDate) || '';
    const amf = global.AgriMarketForecast;
    const originImpacts = {};
    const prefSet = [];
    const cropPreps = crops.map(function (cropName) {
      const hit = (amf && typeof amf.findMarketItemStat === 'function')
        ? amf.findMarketItemStat(cropName, itemStats)
        : (itemStats[cropName] ? { matchedName: cropName, stat: itemStats[cropName] } : null);
      const stat = hit ? hit.stat : null;
      const model = (amf && amf.MODELS && amf.resolveCropKey) ? amf.MODELS[amf.resolveCropKey(cropName)] : null;
      let origins = [];
      if (amf && typeof amf.resolveOriginsForCrop === 'function') {
        origins = amf.resolveOriginsForCrop(model, stat, targetDate);
      } else if (stat && Array.isArray(stat.topOrigins)) {
        origins = stat.topOrigins.slice(0, 2);
      }
      origins.slice(0, 1).forEach(function (p) {
        if (p && prefSet.indexOf(p) < 0) prefSet.push(p);
      });
      return { cropName: cropName, matchedName: hit ? hit.matchedName : '', stat: stat, model: model, origins: origins };
    });

    if (amf && typeof amf.fetchOriginWeatherImpact === 'function') {
      await Promise.all(prefSet.slice(0, 6).map(async function (pref) {
        try {
          originImpacts[pref] = await amf.fetchOriginWeatherImpact(pref);
        } catch (e) {}
      }));
    }

    const evaluations = cropPreps.map(function (cp) {
      const st = cp.stat;
      const momPct = st && isFinite(Number(st.momentumPct)) ? Number(st.momentumPct) : 0;
      const marketComp = round1(Math.max(-12, Math.min(18, momPct * 0.55)));
      const latestTrend = (st && st.latest && st.latest.trend) || '';
      const trendComp = resolveMarketTrendBoostClient(latestTrend);
      const originPref = cp.origins && cp.origins[0];
      const oImpact = originPref ? originImpacts[originPref] : null;
      const weatherComp = oImpact && isFinite(Number(oImpact.impactPct)) ? round1(Number(oImpact.impactPct)) : 0;

      let seasonalComp = 0;
      if (cp.model && Array.isArray(cp.model.monthlyPriceIdx)) {
        const mNow = Number(targetDate.slice(5, 7)) || 1;
        const mNext = mNow === 12 ? 1 : mNow + 1;
        const idxNow = cp.model.monthlyPriceIdx[mNow - 1] || 1;
        const idxNext = cp.model.monthlyPriceIdx[mNext - 1] || 1;
        if (idxNow > 0) seasonalComp = round1(Math.max(-5, Math.min(10, ((idxNext - idxNow) / idxNow) * 50)));
      }

      const expectedRisePct = round1(Math.max(-25, Math.min(45, marketComp + trendComp + seasonalComp + weatherComp)));
      const anchor = (st && st.latest && st.latest.midPerKg > 0)
        ? Math.round(st.latest.midPerKg)
        : ((cp.model && cp.model.basePricePerKg) || 300);
      const predicted = Math.max(10, Math.round(anchor * (1 + expectedRisePct / 100)));
      const matched = expectedRisePct >= minRisePct && (!reqWeather || weatherComp > 0);
      const reasons = [];
      if (oImpact && oImpact.summary && weatherComp > 0) reasons.push(oImpact.summary);
      if (Math.abs(momPct) >= 3) reasons.push('直近価格推移 ' + (momPct >= 0 ? '+' : '') + momPct + '%');
      if (latestTrend === '▲' || latestTrend === '△') reasons.push('市況気配「' + (latestTrend === '▲' ? '大幅高' : '高') + '」');
      if (seasonalComp >= 3) reasons.push('季節的に上昇局面');
      if (!reasons.length) reasons.push(st ? '相場・天候とも平年並み' : '市場実績なし（季節基準）');

      return {
        cropName: cp.cropName,
        matchedMarketItem: cp.matchedName,
        hasActualData: Boolean(st),
        anchorPerKg: anchor,
        predictedMidPerKg: predicted,
        expectedRisePct: expectedRisePct,
        weatherComponentPct: weatherComp,
        marketComponentPct: marketComp,
        originsUsed: cp.origins,
        reasons: reasons.slice(0, 3),
        matched: matched,
        signalLevel: matched ? (expectedRisePct >= minRisePct + 8 ? 'high' : 'medium') : 'low'
      };
    });

    evaluations.sort(function (a, b) {
      if (a.matched !== b.matched) return a.matched ? -1 : 1;
      return b.expectedRisePct - a.expectedRisePct;
    });
    const matchedCrops = evaluations.filter(function (c) { return c.matched; });
    const reasonText = matchedCrops.length
      ? (matchedCrops.length + '品目が基準(+' + minRisePct + '%以上)に到達: ' + matchedCrops.slice(0, 3).map(function (c) { return c.cropName + '(+' + c.expectedRisePct + '%)'; }).join('・'))
      : (evaluations[0] ? ('基準(+' + minRisePct + '%以上)到達品目なし（最高: ' + evaluations[0].cropName + ' ' + (evaluations[0].expectedRisePct >= 0 ? '+' : '') + evaluations[0].expectedRisePct + '%）') : '判定対象データなし');

    return {
      targetDate: targetDate,
      market: mkt,
      latestMarketDate: latestMarketDate,
      minRisePct: minRisePct,
      requireWeatherFactor: reqWeather,
      crops: evaluations,
      matchedCrops: matchedCrops,
      matched: matchedCrops.length > 0,
      reasonText: reasonText
    };
  }

  function renderMarketSurgeResultHtml(ev, marketLabel) {
    if (!ev || !Array.isArray(ev.crops)) return '';
    const headTxt = ev.matched
      ? ('📈 <strong>値上がり予測の基準に到達！</strong>（' + ev.matchedCrops.length + '品目 / 基準 +' + esc(ev.minRisePct) + '%以上）')
      : ('📊 <strong>現在は基準（+' + esc(ev.minRisePct) + '%以上）未満です</strong>');
    const metaTxt = '参照市場: ' + esc(marketLabel || (ev.market && ev.market.label) || '') +
      (ev.latestMarketDate ? (' ／ 最新相場日: ' + esc(ev.latestMarketDate)) : '');
    if (!ev.crops.length) {
      return headTxt + '<br>' + metaTxt + '<br>通知対象の作物を1品目以上選択してください。';
    }
    const rowsHtml = ev.crops.map(function (c) {
      const riseStr = (Number(c.expectedRisePct) >= 0 ? '+' : '') + esc(c.expectedRisePct) + '%';
      const badgeCls = c.matched ? (c.signalLevel === 'high' ? 'pm-ms-badge-high' : 'pm-ms-badge-up') : 'pm-ms-badge-flat';
      const badgeTxt = c.matched ? (c.signalLevel === 'high' ? '🔥 強上昇' : '📈 上昇') : '様子見';
      const reasonStr = (Array.isArray(c.reasons) && c.reasons.length) ? c.reasons.join(' / ') : '';
      return (
        '<tr>' +
        '  <td><strong>' + esc(c.cropName) + '</strong></td>' +
        '  <td style="text-align:right; white-space:nowrap;">' + esc(c.anchorPerKg) + ' → <strong>' + esc(c.predictedMidPerKg) + '円</strong></td>' +
        '  <td style="text-align:right; white-space:nowrap; font-weight:800; color:' + (c.expectedRisePct >= ev.minRisePct ? '#c62828' : '#475569') + ';">' + riseStr + '</td>' +
        '  <td style="text-align:center; white-space:nowrap;"><span class="' + badgeCls + '">' + badgeTxt + '</span></td>' +
        '  <td style="font-size:11px; color:#475569;">' + esc(reasonStr) + '</td>' +
        '</tr>'
      );
    }).join('');
    return (
      headTxt + '<div class="pm-notify-note" style="margin:3px 0 6px;">' + metaTxt + '</div>' +
      '<div class="pm-ms-table-wrap">' +
      '  <table class="pm-ms-result-table">' +
      '    <thead><tr><th>作物</th><th style="text-align:right;">現在→予想/kg</th><th style="text-align:right;">上昇率</th><th style="text-align:center;">判定</th><th>主な要因（市場・天候）</th></tr></thead>' +
      '    <tbody>' + rowsHtml + '</tbody>' +
      '  </table>' +
      '</div>'
    );
  }

  async function checkMarketSurgeAlertInApp(opts) {
    opts = opts || {};
    if (!hasActiveSession()) return null;
    try {
      const orgId = (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.getCurrentOrgId === 'function')
        ? await global.PassionMapSupabaseBridge.getCurrentOrgId().catch(function () { return 'default'; })
        : 'default';
      const cacheKey = 'pmMarketSurgeCache:' + orgId;
      let cfg = opts.config || null;

      if (!opts.force && !cfg) {
        try {
          const cachedRaw = sessionStorage.getItem(cacheKey);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            if (cached && cached.at && (Date.now() - cached.at < MARKET_SURGE_CACHE_TTL_MS)) {
              if (cached.bannerInfo && !localStorage.getItem('pmMarketSurgeDismissed:' + cached.bannerInfo.dismissKey)) {
                showMarketSurgeBanner(cached.bannerInfo);
              }
              if (cached.bannerInfo) pushMarketSurgeNoticeToActivityFeed(cached.bannerInfo);
              return cached;
            }
          }
        } catch (e) {}
      }

      if (!cfg) {
        cfg = await callBridgeAction('notifications_getConfig', {});
        state.config = cfg;
      }

      const settings = cfg && cfg.settings;
      const rule = getRuleByKey(settings, 'market_price_surge');
      if (!rule || !rule.enabled || !(rule.channels && rule.channels.inApp) || !isCurrentUserInRuleRecipients(cfg, rule)) {
        removeMarketSurgeBanner();
        return null;
      }

      let ev = null;
      if (cfg && cfg.edgeDeployed) {
        const res = await callBridgeAction('notifications_checkNow', {
          dispatch: false,
          ruleKey: 'market_price_surge',
          settings: settings
        }).catch(function () { return null; });
        if (res && res.evaluation) ev = res.evaluation;
      }
      if (!ev) {
        ev = await evaluateMarketSurgeClientFallback(cfg, rule);
      }

      let bannerInfo = null;
      if (ev && ev.matched && Array.isArray(ev.matchedCrops) && ev.matchedCrops.length) {
        const topList = ev.matchedCrops.slice(0, 5);
        const headNames = topList.slice(0, 2).map(function (c) { return c.cropName + '+' + c.expectedRisePct + '%'; }).join('・');
        const extraTxt = ev.matchedCrops.length > 2 ? (' 他' + (ev.matchedCrops.length - 2) + '品目') : '';
        const cropNames = ev.matchedCrops.map(function (c) { return c.cropName; });
        const dismissKey = ev.targetDate + ':' + cropNames.slice().sort().join(',');
        const marketLabel = (ev.market && ev.market.label) || '';
        const detailLine = topList.slice(0, 3).map(function (c) {
          return c.cropName + ' ' + c.anchorPerKg + '→' + c.predictedMidPerKg + '円/kg';
        }).join('・');
        bannerInfo = {
          id: 'market_surge_' + ev.targetDate,
          targetDate: ev.targetDate,
          dismissKey: dismissKey,
          title: '【値上がり予測】' + headNames + extraTxt,
          marketRegion: (ev.market && ev.market.region) || '',
          marketLabel: marketLabel,
          matchedCropNames: cropNames,
          matchedCrops: topList,
          detailLine: detailLine,
          preview: topList.map(function (c) {
            return c.cropName + ' ' + c.anchorPerKg + '→' + c.predictedMidPerKg + '円/kg (+' + c.expectedRisePct + '%)';
          }).join(' ／ ') + (marketLabel ? (' ／ ' + marketLabel) : '')
        };

        try {
          if (!localStorage.getItem('pmMarketSurgeDismissed:' + dismissKey)) {
            showMarketSurgeBanner(bannerInfo);
          } else {
            removeMarketSurgeBanner();
          }
        } catch (e) {
          showMarketSurgeBanner(bannerInfo);
        }
        pushMarketSurgeNoticeToActivityFeed(bannerInfo);
      } else {
        removeMarketSurgeBanner();
      }

      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), matched: Boolean(ev && ev.matched), bannerInfo: bannerInfo }));
      } catch (e) {}

      return { matched: Boolean(ev && ev.matched), evaluation: ev, bannerInfo: bannerInfo };
    } catch (err) {
      console.warn('checkMarketSurgeAlertInApp:', err);
      return null;
    }
  }

  async function checkWeatherAlertsInApp(opts) {
    opts = opts || {};
    if (!hasActiveSession()) return null;
    try {
      let cfg = opts.config || null;
      if (!cfg) {
        cfg = await callBridgeAction('notifications_getConfig', {});
        state.config = cfg;
      }
      const results = await Promise.all([
        checkRainAlertInApp(Object.assign({}, opts, { config: cfg, skipHouseVent: true })),
        checkHouseVentAlertInApp(Object.assign({}, opts, { config: cfg })),
        checkMarketSurgeAlertInApp(Object.assign({}, opts, { config: cfg }))
      ]);
      return { rain: results[0], houseVentilation: results[1], marketPriceSurge: results[2] };
    } catch (err) {
      console.warn('checkWeatherAlertsInApp:', err);
      return null;
    }
  }

  // ========================================================================
  // 通知設定モーダル UI
  // ========================================================================
  function ensureModalRoot() {
    let el = document.getElementById('pmNotifyModal');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'pmNotifyModal';
    el.className = 'pm-notify-backdrop';
    el.style.display = 'none';
    el.addEventListener('click', function (ev) {
      if (ev.target === el) closeNotificationSettingsModal();
    });
    document.body.appendChild(el);
    return el;
  }

  function closeNotificationSettingsModal() {
    const el = document.getElementById('pmNotifyModal');
    if (el) el.style.display = 'none';
  }

  function ensureExpandedMaps() {
    if (!state.expandedReminderIds || typeof state.expandedReminderIds !== 'object') {
      state.expandedReminderIds = { personal: {}, org: {} };
    }
    if (!state.expandedReminderIds.personal) state.expandedReminderIds.personal = {};
    if (!state.expandedReminderIds.org) state.expandedReminderIds.org = {};
    if (!state.expandedDeadlineIds || typeof state.expandedDeadlineIds !== 'object') state.expandedDeadlineIds = {};
    if (!state.expandedFolds || typeof state.expandedFolds !== 'object') {
      state.expandedFolds = { location: false, test: false };
    }
  }

  function isReminderExpanded(scope, id) {
    ensureExpandedMaps();
    return Boolean(state.expandedReminderIds[scope] && state.expandedReminderIds[scope][id]);
  }

  function setReminderExpanded(scope, id, on) {
    ensureExpandedMaps();
    if (on) state.expandedReminderIds[scope][id] = true;
    else delete state.expandedReminderIds[scope][id];
  }

  function isDeadlineExpanded(id) {
    ensureExpandedMaps();
    return Boolean(state.expandedDeadlineIds[id]);
  }

  function setDeadlineExpanded(id, on) {
    ensureExpandedMaps();
    if (on) state.expandedDeadlineIds[id] = true;
    else delete state.expandedDeadlineIds[id];
  }

  function formatDaysSummary(days) {
    const list = Array.isArray(days) ? days.slice() : [];
    if (list.length === 7) return '毎日';
    if (!list.length) return '曜日未設定';
    return list.sort(function (a, b) { return a - b; }).map(function (d) {
      return WEEKDAY_LABELS[d] || '';
    }).filter(Boolean).join('・');
  }

  function getNotifyNavGroups(showFindTab) {
    return NOTIFY_NAV_GROUPS.map(function (g) {
      return {
        key: g.key,
        label: g.label,
        items: g.items.filter(function (it) { return !it.findOnly || showFindTab; })
      };
    }).filter(function (g) { return g.items.length; });
  }

  function getNavCategoryForKey(ruleKey, showFindTab) {
    const groups = getNotifyNavGroups(showFindTab);
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].items.some(function (it) { return it.key === ruleKey; })) return groups[i].key;
    }
    return groups[0] ? groups[0].key : 'personal';
  }

  function getNavItemBadge(itemKey, ctx) {
    const draft = ctx.draft || {};
    const ps = ctx.ps || { reminders: [] };
    if (itemKey === 'personal_reminders') {
      const n = (ps.reminders || []).filter(function (r) { return r && r.enabled; }).length;
      return { text: n + '件', on: n > 0 };
    }
    if (itemKey === 'org_reminders') {
      const n = (draft.reminders || []).filter(function (r) { return r && r.enabled; }).length;
      return { text: n + '件', on: n > 0 };
    }
    if (itemKey === 'shipping_deadlines') {
      const n = (ctx.deadlines || []).filter(function (r) { return r && r.enabled; }).length;
      return { text: n + '件', on: n > 0 };
    }
    if (itemKey === 'personal_prefs') {
      return { text: ps.soundEnabled === false ? '音OFF' : '音ON', on: ps.soundEnabled !== false };
    }
    if (itemKey === 'device_status') {
      return { text: ctx.pushOn ? 'ON' : 'OFF', on: Boolean(ctx.pushOn) };
    }
    if (itemKey === 'broadcast') return null;
    const rule = getRuleByKey(draft, itemKey);
    if (!rule) return null;
    return { text: rule.enabled ? 'ON' : 'OFF', on: Boolean(rule.enabled) };
  }

  function renderNotifyNavHtml(activeKey, showFindTab, ctx) {
    const groups = getNotifyNavGroups(showFindTab);
    const activeCat = getNavCategoryForKey(activeKey, showFindTab);
    const catChips = groups.map(function (g) {
      return '<button type="button" class="pm-notify-cat' + (g.key === activeCat ? ' is-active' : '') + '" data-pm-nav-cat="' + g.key + '">' + esc(g.label) + '</button>';
    }).join('');
    const sideHtml = groups.map(function (g) {
      const items = g.items.map(function (it) {
        const badge = getNavItemBadge(it.key, ctx);
        return (
          '<button type="button" class="pm-notify-nav-item' + (it.key === activeKey ? ' is-active' : '') + '" data-pm-rule-tab="' + it.key + '">' +
          '  <span>' + esc(it.label) + '</span>' +
          (badge ? '<span class="pm-notify-tab-dot ' + (badge.on ? 'is-on' : 'is-off') + '">' + esc(badge.text) + '</span>' : '') +
          '</button>'
        );
      }).join('');
      return (
        '<div class="pm-notify-nav-group' + (g.key === activeCat ? ' is-current' : '') + '">' +
        '  <div class="pm-notify-nav-group-label">' + esc(g.label) + '</div>' +
        items +
        '</div>'
      );
    }).join('');
    const currentGroup = groups.filter(function (g) { return g.key === activeCat; })[0] || groups[0];
    const mobileItems = (currentGroup && currentGroup.items || []).map(function (it) {
      const badge = getNavItemBadge(it.key, ctx);
      return (
        '<button type="button" class="pm-notify-nav-item' + (it.key === activeKey ? ' is-active' : '') + '" data-pm-rule-tab="' + it.key + '">' +
        '  <span>' + esc(it.label) + '</span>' +
        (badge ? '<span class="pm-notify-tab-dot ' + (badge.on ? 'is-on' : 'is-off') + '">' + esc(badge.text) + '</span>' : '') +
        '</button>'
      );
    }).join('');
    return (
      '<nav class="pm-notify-nav" aria-label="通知設定の分類">' +
      '  <div class="pm-notify-cats">' + catChips + '</div>' +
      '  <div class="pm-notify-nav-side">' + sideHtml + '</div>' +
      '  <div class="pm-notify-nav-mobile-items">' + mobileItems + '</div>' +
      '</nav>'
    );
  }

  function getDevicePushSummary() {
    const androidBridge = getAndroidPushBridge();
    if (androidBridge) {
      return {
        on: Boolean(state.localPushSubscribed),
        text: state.localPushSubscribed ? 'この端末の通知: ON' : 'この端末の通知: OFF'
      };
    }
    if (isInOlderAndroidApk()) {
      return { on: false, text: 'この端末の通知: アプリ更新が必要' };
    }
    const pushSupported = ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
    if (!pushSupported) return { on: false, text: 'この端末の通知: 非対応' };
    if (isIosNonStandalone()) return { on: false, text: 'この端末の通知: ホーム画面追加が必要' };
    return {
      on: Boolean(state.localPushSubscribed),
      text: state.localPushSubscribed ? 'この端末の通知: ON' : 'この端末の通知: OFF'
    };
  }

  function renderFoldSection(foldKey, title, innerHtml) {
    ensureExpandedMaps();
    const open = Boolean(state.expandedFolds[foldKey]);
    return (
      '<details class="pm-notify-fold" data-pm-fold="' + foldKey + '"' + (open ? ' open' : '') + '>' +
      '  <summary class="pm-notify-fold-summary">' + title + '</summary>' +
      '  <div class="pm-notify-fold-body">' + innerHtml + '</div>' +
      '</details>'
    );
  }

  function orgReadonlyNote(isAdmin) {
    if (isAdmin) return '';
    return '<div class="pm-notify-readonly-note">この設定は管理者が変更できます。内容の確認はできます。</div>';
  }

  function renderReminderEditorCard(rem, opts) {
    const scope = opts.scope;
    const isOrg = scope === 'org';
    const disabledAttr = opts.disabled ? ' disabled' : '';
    const members = opts.members || [];
    const meta = reminderCategoryMeta(rem.category);
    const fireTimes = computeFireTimesPreview(rem.targetTime, rem.offsetsMinutes);
    const catOptions = REMINDER_CATEGORIES.map(function (c) {
      return '<option value="' + c.key + '"' + (rem.category === c.key ? ' selected' : '') + '>' + c.icon + ' ' + esc(c.label) + '</option>';
    }).join('');

    const offsetChips = OFFSET_PRESETS.map(function (minVal) {
      const active = (rem.offsetsMinutes || []).indexOf(minVal) >= 0;
      const lbl = minVal === 0 ? 'ちょうど' : (minVal + '分前');
      return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-rem-offset="' + minVal + '" data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '"' + disabledAttr + '>' + esc(lbl) + '</button>';
    }).join('');

    const dowChips = WEEKDAY_LABELS.map(function (lbl, idx) {
      const active = (rem.daysOfWeek || []).indexOf(idx) >= 0;
      return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-rem-dow="' + idx + '" data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '"' + disabledAttr + '>' + lbl + '</button>';
    }).join('');

    let recipientsHtml = '';
    if (isOrg) {
      const rcpt = rem.recipients || { mode: 'all', memberIds: [], extraEmails: [] };
      const q = String(state.memberSearch || '').trim().toLowerCase();
      const filteredMembers = members.filter(function (m) {
        if (!q) return true;
        return (String(m.displayName || '') + ' ' + String(m.department || '') + ' ' + String(m.email || '')).toLowerCase().indexOf(q) >= 0;
      });
      recipientsHtml =
        '<div style="margin-top:10px;">' +
        '  <div class="pm-notify-label">送信先（だれに送るか）</div>' +
        '  <div class="pm-notify-chips">' +
        '    <button type="button" class="pm-notify-chip' + (rcpt.mode === 'all' ? ' is-active' : '') + '" data-pm-rem-rcpt-mode="all" data-pm-rem-scope="org" data-pm-rem-id="' + esc(rem.id) + '"' + disabledAttr + '>👥 全員</button>' +
        '    <button type="button" class="pm-notify-chip' + (rcpt.mode === 'admins' ? ' is-active' : '') + '" data-pm-rem-rcpt-mode="admins" data-pm-rem-scope="org" data-pm-rem-id="' + esc(rem.id) + '"' + disabledAttr + '>🛡️ 管理者のみ</button>' +
        '    <button type="button" class="pm-notify-chip' + (rcpt.mode === 'selected' ? ' is-active' : '') + '" data-pm-rem-rcpt-mode="selected" data-pm-rem-scope="org" data-pm-rem-id="' + esc(rem.id) + '"' + disabledAttr + '>✅ メンバー選択 (' + (rcpt.memberIds || []).length + '人)</button>' +
        '  </div>' +
        (rcpt.mode === 'selected'
          ? (
            '<div style="margin-top:6px;">' +
            '  <input type="text" class="pm-notify-input" data-pm-member-search value="' + esc(state.memberSearch) + '" placeholder="🔍 名前・部署で絞り込み..." style="margin-bottom:6px; font-size:13px;">' +
            '  <div class="pm-notify-member-list">' +
            (filteredMembers.length
              ? filteredMembers.map(function (m) {
                const checked = (rcpt.memberIds || []).indexOf(m.id) >= 0;
                return (
                  '<label class="pm-notify-member-row">' +
                  '  <span style="display:flex; align-items:center; gap:8px; min-width:0;">' +
                  '    <input type="checkbox" data-pm-rem-member-id="' + esc(m.id) + '" data-pm-rem-scope="org" data-pm-rem-id="' + esc(rem.id) + '"' + (checked ? ' checked' : '') + disabledAttr + '>' +
                  '    <span style="font-weight:700;">' + esc(m.displayName) + '</span>' +
                  '    <span class="pm-notify-mini-tag">' + esc(getRoleBadgeLabel(m.role)) + '</span>' +
                  '  </span>' +
                  '  <span class="pm-notify-member-meta">' +
                  (Number(m.pushDeviceCount || 0) > 0 ? '<span class="pm-notify-mini-tag is-ok">📱 Push ' + m.pushDeviceCount + '台</span>' : '<span class="pm-notify-mini-tag">Push未登録</span>') +
                  '  </span>' +
                  '</label>'
                );
              }).join('')
              : '<div class="pm-notify-note" style="padding:10px; text-align:center;">該当なし</div>') +
            '  </div>' +
            '</div>'
          )
          : '') +
        '  <div style="margin-top:8px;">' +
        '    <label class="pm-notify-label">追加メールアドレス（任意・カンマ/改行区切り）</label>' +
        '    <textarea class="pm-notify-textarea" rows="1" data-pm-rem-field="extraEmails" data-pm-rem-scope="org" data-pm-rem-id="' + esc(rem.id) + '" placeholder="example@farm.jp"' + disabledAttr + '>' + esc((rcpt.extraEmails || []).join(', ')) + '</textarea>' +
        '  </div>' +
        '</div>';
    }

    const ch = rem.channels || { inApp: true, email: false, webPush: true };
    const expanded = isReminderExpanded(scope, rem.id);
    const firePreview = fireTimes.length ? fireTimes.slice(0, 3).join(' / ') : '通知時刻なし';
    return (
      '<div class="pm-notify-rem-card' + (rem.enabled ? '' : ' is-disabled') + (expanded ? ' is-open' : '') + '" data-pm-rem-card data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '">' +
      '  <div class="pm-notify-rem-head">' +
      '    <label class="pm-notify-switch">' +
      '      <input type="checkbox" data-pm-rem-field="enabled" data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '"' + (rem.enabled ? ' checked' : '') + disabledAttr + '>' +
      '    </label>' +
      '    <button type="button" class="pm-notify-rem-summary" data-pm-rem-toggle data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '">' +
      '      <span class="pm-notify-rem-summary-title">' + meta.icon + ' ' + esc(rem.title || 'リマインダー') + '</span>' +
      '      <span class="pm-notify-rem-summary-meta">' + esc(normalizeHHMMClient(rem.targetTime, '11:00')) + ' ／ ' + esc(formatDaysSummary(rem.daysOfWeek)) + ' ／ ' + esc(firePreview) + '</span>' +
      '    </button>' +
      '    <div class="pm-notify-rem-actions">' +
      '      <button type="button" class="pm-notify-btn is-sm" data-pm-rem-test data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '">試し鳴らし</button>' +
      (!opts.disabled ? '      <button type="button" class="pm-notify-btn is-danger is-sm" data-pm-rem-del data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '">削除</button>' : '') +
      '    </div>' +
      '  </div>' +
      '  <div class="pm-notify-rem-editor"' + (expanded ? '' : ' hidden') + '>' +
      '  <div class="pm-notify-field-grid" style="margin-bottom:8px;">' +
      '    <div>' +
      '      <label class="pm-notify-label">タイトル</label>' +
      '      <input type="text" class="pm-notify-input" data-pm-rem-field="title" data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '" maxlength="60" value="' + esc(rem.title) + '" placeholder="例: 出荷準備"' + disabledAttr + '>' +
      '    </div>' +
      '    <div>' +
      '      <label class="pm-notify-label">種別</label>' +
      '      <select class="pm-notify-select" data-pm-rem-field="category" data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '"' + disabledAttr + '>' + catOptions + '</select>' +
      '    </div>' +
      '    <div>' +
      '      <label class="pm-notify-label">基準時刻（例: 出荷時刻）</label>' +
      '      <input type="time" class="pm-notify-input" data-pm-rem-field="targetTime" data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '" value="' + esc(normalizeHHMMClient(rem.targetTime, '11:00')) + '"' + disabledAttr + '>' +
      '    </div>' +
      '  </div>' +
      '  <div style="margin-bottom:8px;">' +
      '    <div class="pm-notify-label">何分前に通知するか（複数選択可）</div>' +
      '    <div class="pm-notify-chips">' + offsetChips + '</div>' +
      '    <div class="pm-notify-fire-preview">⏰ 通知予定: ' + fireTimes.map(function (t) { return '<span class="pm-notify-fire-pill">' + esc(t) + '</span>'; }).join(' ') + '</div>' +
      '  </div>' +
      '  <div style="margin-bottom:8px;">' +
      '    <div class="pm-notify-label">曜日</div>' +
      '    <div class="pm-notify-chips">' + dowChips + '</div>' +
      '  </div>' +
      '  <div style="margin-bottom:8px;">' +
      '    <div class="pm-notify-label">通知方法 ＆ 音</div>' +
      '    <div class="pm-notify-chips">' +
      '      <label class="pm-notify-chip' + (ch.inApp ? ' is-active' : '') + '"><input type="checkbox" style="display:none;" data-pm-rem-field="chInApp" data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '"' + (ch.inApp ? ' checked' : '') + disabledAttr + '> 🔔 アプリ内</label>' +
      '      <label class="pm-notify-chip' + (ch.email ? ' is-active' : '') + '"><input type="checkbox" style="display:none;" data-pm-rem-field="chEmail" data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '"' + (ch.email ? ' checked' : '') + disabledAttr + '> 📧 メール</label>' +
      '      <label class="pm-notify-chip' + (ch.webPush ? ' is-active' : '') + '"><input type="checkbox" style="display:none;" data-pm-rem-field="chPush" data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '"' + (ch.webPush ? ' checked' : '') + disabledAttr + '> 📱 Push</label>' +
      '      <label class="pm-notify-chip' + (rem.sound !== false ? ' is-active' : '') + '"><input type="checkbox" style="display:none;" data-pm-rem-field="sound" data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '"' + (rem.sound !== false ? ' checked' : '') + disabledAttr + '> 🔊 音</label>' +
      '    </div>' +
      '  </div>' +
      '  <div>' +
      '    <label class="pm-notify-label">メッセージ（任意）</label>' +
      '    <textarea class="pm-notify-textarea" rows="2" data-pm-rem-field="message" data-pm-rem-scope="' + scope + '" data-pm-rem-id="' + esc(rem.id) + '" maxlength="240" placeholder="例: 軽トラ積込・ラベル確認をお願いします"' + disabledAttr + '>' + esc(rem.message || '') + '</textarea>' +
      '  </div>' +
      recipientsHtml +
      '  </div>' +
      '</div>'
    );
  }

  function renderModal() {
    const root = ensureModalRoot();
    const cfg = state.config;
    const draft = state.draft;
    if (state.loading || !cfg || !draft) {
      root.innerHTML =
        '<div class="pm-notify-dialog">' +
        '  <div class="pm-notify-header">' +
        '    <div><h3 class="pm-notify-title">🔔 通知設定</h3><div class="pm-notify-subtitle">読み込み中...</div></div>' +
        '    <button type="button" class="pm-notify-close" onclick="PassionMapNotifications.closeSettings()">閉じる ×</button>' +
        '  </div>' +
        '  <div class="pm-notify-body"><div class="pm-notify-card" style="text-align:center; padding:32px;">設定を読み込んでいます...</div></div>' +
        '</div>';
      return;
    }

    const isAdmin = Boolean(cfg.isAdmin);
    ensureDraftRules(draft);
    ensureDraftReminders(draft);
    const ps = ensurePersonalDraft(state.personalDraft);
    const bc = state.broadcastDraft || (state.broadcastDraft = buildDefaultBroadcastDraft());
    const tab = state.activeRuleKey;
    const isPersonalTab = tab === 'personal_reminders';
    const isPersonalPrefsTab = tab === 'personal_prefs';
    const isDeviceTab = tab === 'device_status';
    const isOrgRemTab = tab === 'org_reminders';
    const isSdTab = tab === 'shipping_deadlines';
    const isBroadcastTab = tab === 'broadcast';
    const isHvTab = tab === 'house_ventilation';
    const isRainTab = tab === 'rain_tomorrow';
    const isMsTab = tab === 'market_price_surge';
    const showFindTab = isFindNotifyVisible_();
    const isFindTab = showFindTab && tab === 'find_hub_sudden_move';
    const isGaTab = tab === 'growth_alert';
    const isPaTab = tab === 'photo_anomaly_alert';
    const isDmTab = tab === 'daily_morning_brief';
    const isDeTab = tab === 'daily_evening_summary';
    const isAttMissingTab = tab === 'attendance_missing';
    const isClockOutTab = tab === 'clock_out_missing';
    const isDailyTab = isDmTab || isDeTab || isAttMissingTab || isClockOutTab;
    const isWeatherTab = isHvTab || isRainTab || isMsTab || isFindTab || isGaTab || isPaTab || isDailyTab;

    const rainRule = getRuleByKey(draft, 'rain_tomorrow');
    const hvRule = getRuleByKey(draft, 'house_ventilation');
    const msRule = getRuleByKey(draft, 'market_price_surge');
    const fhRule = getRuleByKey(draft, 'find_hub_sudden_move');
    const gaRule = getRuleByKey(draft, 'growth_alert');
    const paRule = getRuleByKey(draft, 'photo_anomaly_alert');
    const dmRule = getRuleByKey(draft, 'daily_morning_brief');
    const deRule = getRuleByKey(draft, 'daily_evening_summary');
    const amRule = getRuleByKey(draft, 'attendance_missing');
    const coRule = getRuleByKey(draft, 'clock_out_missing');
    const rule = isHvTab ? hvRule
      : (isMsTab ? msRule
        : (isFindTab ? fhRule
          : (isGaTab ? gaRule
            : (isPaTab ? paRule
              : (isDmTab ? dmRule
                : (isDeTab ? deRule
                  : (isAttMissingTab ? amRule
                    : (isClockOutTab ? coRule : rainRule))))))));

    const ch = cfg.channelsStatus || {};
    const fields = Array.isArray(cfg.fields) ? cfg.fields : [];
    const members = Array.isArray(cfg.members) ? cfg.members : [];
    const deliveries = Array.isArray(cfg.deliveries) ? cfg.deliveries : [];
    const androidBridge = getAndroidPushBridge();
    const androidStatus = androidBridge ? (state.androidPushStatus || readAndroidPushStatus() || {}) : null;
    const olderApk = isInOlderAndroidApk();
    const pushSupported = ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
    const notifPerm = ('Notification' in window) ? Notification.permission : 'unsupported';
    const iosNeedHome = isIosNonStandalone();
    const resolvedLoc = resolveLocationClientSide(cfg, draft);
    const disabledAttr = isAdmin ? '' : ' disabled';

    const statusBadgesHtml =
      '<div class="pm-notify-badges">' +
      '  <span class="pm-notify-badge is-ok">アプリ内通知：有効</span>' +
      (ch.emailConfigured
        ? '  <span class="pm-notify-badge is-ok">メール送信：準備OK (' + esc(ch.emailProvider || 'SMTP') + ')</span>'
        : '  <span class="pm-notify-badge is-warn">メール送信：Secrets未設定</span>') +
      (androidBridge
        ? (ch.fcmConfigured
          ? '  <span class="pm-notify-badge is-ok">アプリPush (FCM)：準備OK</span>'
          : '  <span class="pm-notify-badge is-warn">アプリPush (FCM)：Firebase未設定</span>')
        : (ch.pushConfigured
          ? '  <span class="pm-notify-badge is-ok">Web Push：サーバー準備OK' + (ch.fcmConfigured ? ' ＋ Android FCM対応' : '') + '</span>'
          : (ch.fcmConfigured
            ? '  <span class="pm-notify-badge is-ok">Android Push (FCM)：準備OK（Web Push鍵未設定）</span>'
            : '  <span class="pm-notify-badge is-warn">Web Push：VAPID鍵未設定</span>'))) +
      (!cfg.edgeDeployed
        ? '  <span class="pm-notify-badge is-warn">サーバー配信が未設定（アプリ内通知のみ）</span>'
        : '') +
      '</div>';

    // この端末のPushカード
    let pushCardBody = '';
    if (androidBridge) {
      const aPerm = String(androidStatus.permission || 'prompt');
      const appTitle = androidStatus.appId === 'com.jounetsumap.guide' ? 'JMGuide Android' : '情熱MAP Android';
      if (!androidStatus.configured) {
        pushCardBody =
          '<div class="pm-notify-note">この APK には Firebase 設定（<code>google-services.json</code>）が組み込まれていません。Firebase 設定後にビルドした APK をインストールすると端末通知を有効化できます。</div>';
      } else if (!ch.fcmConfigured) {
        pushCardBody =
          '<div class="pm-notify-note">サーバー側の Firebase 設定（<code>FCM_SERVICE_ACCOUNT_JSON</code>）を設定すると、この Android アプリの端末通知を有効化できます。</div>';
      } else {
        const permLabel = aPerm === 'granted' ? '許可済み' : (aPerm === 'denied' ? '端末設定でブロック中' : '未許可');
        pushCardBody =
          '<div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;">' +
          '  <div>' +
          '    <div style="font-size:13px; font-weight:700;">' + (state.localPushSubscribed ? '✅ この Android アプリは端末プッシュ通知 ON です' : '🔕 この Android アプリは端末プッシュ通知 OFF です') + '</div>' +
          '    <div class="pm-notify-note">アプリ: ' + esc(appTitle) + ' ／ 端末権限: ' + esc(permLabel) + ' ／ あなたの登録端末数: ' + ((cfg.myPushSubscriptions || []).length) + '台</div>' +
          '  </div>' +
          '  <div style="display:flex; flex-wrap:wrap; gap:8px;">' +
          (state.localPushSubscribed
            ? '<button type="button" class="pm-notify-btn is-danger" data-pm-act="push-off"' + (state.busyAction ? ' disabled' : '') + '>🔕 この端末をOFFにする</button>'
            : (aPerm === 'denied'
              ? '<button type="button" class="pm-notify-btn is-primary" data-pm-act="push-open-settings"' + (state.busyAction ? ' disabled' : '') + '>⚙️ 端末の通知設定を開く</button>'
              : '<button type="button" class="pm-notify-btn is-primary" data-pm-act="push-on"' + (state.busyAction ? ' disabled' : '') + '>🔔 この端末でPushを受け取る</button>')) +
          '  </div>' +
          '</div>';
        if (aPerm === 'denied') {
          pushCardBody += '<div class="pm-notify-note" style="color:#c62828; margin-top:6px;">※ 端末の設定で通知がOFFになっています。「端末の通知設定を開く」から通知をONにしたあと、再度お試しください。</div>';
        }
      }
    } else if (olderApk) {
      pushCardBody =
        '<div class="pm-notify-note">📱 この Android アプリを最新版へアップデートすると、端末へのプッシュ通知（FCM）を有効化できます。</div>';
    } else if (!pushSupported) {
      pushCardBody = '<div class="pm-notify-note">このブラウザは Web Push 通知に対応していません。</div>';
    } else if (iosNeedHome) {
      pushCardBody =
        '<div class="pm-notify-result-box is-rain" style="margin-top:0;">' +
        '📱 <strong>iPhone / iPad でプッシュ通知を受け取るには</strong><br>' +
        'Safari 下部の「共有（□↑）」ボタンから <strong>「ホーム画面に追加」</strong> を行い、ホーム画面のアイコンから開いた状態で通知をONにしてください。' +
        '</div>';
    } else if (!ch.pushConfigured) {
      pushCardBody =
        '<div class="pm-notify-note">サーバー側の VAPID 鍵（<code>VAPID_PUBLIC_KEY</code> / <code>VAPID_PRIVATE_KEY</code>）と <code>notifications-dispatch</code> を設定すると、この端末のプッシュ通知を有効化できます。</div>';
    } else {
      const permLabel = notifPerm === 'granted' ? '許可済み' : (notifPerm === 'denied' ? 'ブラウザでブロック中' : '未許可');
      pushCardBody =
        '<div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;">' +
        '  <div>' +
        '    <div style="font-size:13px; font-weight:700;">' + (state.localPushSubscribed ? '✅ この端末はプッシュ通知 ON です' : '🔕 この端末はプッシュ通知 OFF です') + '</div>' +
        '    <div class="pm-notify-note">ブラウザ権限: ' + esc(permLabel) + ' ／ あなたの登録端末数: ' + ((cfg.myPushSubscriptions || []).length) + '台</div>' +
        '  </div>' +
        '  <div style="display:flex; gap:8px;">' +
        (state.localPushSubscribed
          ? '<button type="button" class="pm-notify-btn is-danger" data-pm-act="push-off"' + (state.busyAction ? ' disabled' : '') + '>🔕 この端末をOFFにする</button>'
          : '<button type="button" class="pm-notify-btn is-primary" data-pm-act="push-on"' + (state.busyAction || notifPerm === 'denied' ? ' disabled' : '') + '>🔔 この端末でPushを受け取る</button>') +
        '  </div>' +
        '</div>';
      if (notifPerm === 'denied') {
        pushCardBody += '<div class="pm-notify-note" style="color:#c62828; margin-top:6px;">※ ブラウザのサイト設定で通知が「ブロック」になっています。アドレスバー左側の設定アイコンから通知を「許可」に変更してください。</div>';
      }
    }

    const pushSummary = getDevicePushSummary();
    const navHtml = renderNotifyNavHtml(tab, showFindTab, {
      draft: draft,
      ps: ps,
      deadlines: state.shippingDeadlinesDraft || [],
      pushOn: pushSummary.on
    });

    let statusBoxHtml = '';
    if (state.statusBox) {
      const boxCls = state.statusBox.kind === 'rain' ? 'is-rain'
        : (state.statusBox.kind === 'warm' ? 'is-warm'
          : (state.statusBox.kind === 'cool' ? 'is-cool'
            : (state.statusBox.kind === 'clear' ? 'is-clear'
              : (state.statusBox.kind === 'error' ? 'is-error' : ''))));
      statusBoxHtml = '<div class="pm-notify-result-box ' + boxCls + '">' + state.statusBox.html + '</div>';
    }

    let mainTabHtml = '';
    if (isPersonalTab) {
      const presetBar =
        '<div class="pm-notify-preset-bar">' +
        '  <button type="button" class="pm-notify-btn is-sm is-primary" data-pm-add-preset="shipping" data-pm-rem-scope="personal">出荷前を追加</button>' +
        '  <button type="button" class="pm-notify-btn is-sm" data-pm-add-preset="morning" data-pm-rem-scope="personal">朝礼・開始前</button>' +
        '  <button type="button" class="pm-notify-btn is-sm" data-pm-add-preset="watering" data-pm-rem-scope="personal">灌水・見回り</button>' +
        '  <button type="button" class="pm-notify-btn is-sm" data-pm-add-preset="custom" data-pm-rem-scope="personal">カスタム追加</button>' +
        '</div>';
      const cardsHtml = ps.reminders.length
        ? ps.reminders.map(function (r) { return renderReminderEditorCard(r, { scope: 'personal', disabled: false, members: [] }); }).join('')
        : '<div class="pm-notify-subbox pm-notify-note pm-notify-empty">個人リマインダーはまだありません。上の追加ボタンから登録できます。</div>';

      mainTabHtml =
        '<div class="pm-notify-card">' +
        '  <div class="pm-notify-card-head"><div><div class="pm-notify-card-title">個人リマインダー</div><div class="pm-notify-note">自分用の通知時刻です。行を押すと詳細を編集できます。</div></div></div>' +
        '  <div class="pm-notify-label">リマインダーを追加</div>' +
        presetBar +
        '  <div class="pm-notify-rem-list">' + cardsHtml + '</div>' +
        statusBoxHtml +
        '</div>';
    } else if (isPersonalPrefsTab) {
      const soundPreset = normalizeSoundPreset(ps.soundPreset);
      const soundPresetChips = listSoundPresets().map(function (item) {
        const active = item.key === soundPreset;
        return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-sound-preset="' + esc(item.key) + '">' + esc(item.label) + '</button>';
      }).join('');
      mainTabHtml =
        '<div class="pm-notify-card">' +
        '  <div class="pm-notify-card-head"><div><div class="pm-notify-card-title">通知音・受け取り方</div><div class="pm-notify-note">このアカウントでの鳴らし方と、組織リマインダーの受け取りを設定します。</div></div></div>' +
        '  <div class="pm-notify-subbox pm-notify-prefs">' +
        '    <div class="pm-notify-pref-row">' +
        '      <label class="pm-notify-switch"><input type="checkbox" id="pmPersonalSound"' + (ps.soundEnabled ? ' checked' : '') + '> 通知音を鳴らす</label>' +
        '      <button type="button" class="pm-notify-btn is-sm" data-pm-act="test-sound">音を試す</button>' +
        '    </div>' +
        '    <div>' +
        '      <div class="pm-notify-label">音の種類</div>' +
        '      <div class="pm-notify-chips">' + soundPresetChips + '</div>' +
        '      <div class="pm-notify-note" style="margin-top:6px;">種類を押すとその音を試せます。保存すると、画面を開いているときのアプリ内通知に使われます。アプリを閉じて届く端末通知は、端末の標準音のままです。</div>' +
        '    </div>' +
        '    <label class="pm-notify-switch"><input type="checkbox" id="pmPersonalBrowserNotif"' + (ps.browserNotifEnabled ? ' checked' : '') + '> 画面を開いている間も端末の通知を出す</label>' +
        '    <label class="pm-notify-switch"><input type="checkbox" id="pmPersonalMuteOrg"' + (ps.muteOrgReminders ? ' checked' : '') + '> 組織の一斉リマインダーを受け取らない</label>' +
        '    <div class="pm-notify-note">緊急の「今すぐ一斉送信」は、ミュートしていても届きます。</div>' +
        '  </div>' +
        statusBoxHtml +
        '</div>';
    } else if (isDeviceTab) {
      let bootSplashBoxHtml = '';
      if (global.PassionMapChime && typeof global.PassionMapChime.isWebBootEnabled === 'function') {
        const webBootEnabled = Boolean(global.PassionMapChime.isWebBootEnabled());
        bootSplashBoxHtml =
          '<div class="pm-notify-card">' +
          '  <div class="pm-notify-card-head"><div class="pm-notify-card-title">起動画面</div></div>' +
          '  <label class="pm-notify-switch" style="margin-bottom:8px;"><input type="checkbox" id="pmWebBootEnabled" data-pm-web-boot-toggle' + (webBootEnabled ? ' checked' : '') + '> Web / PWA でも起動画面を表示する（初回のみ）</label>' +
          '  <button type="button" class="pm-notify-btn is-sm" data-pm-act="preview-boot-splash">起動画面をプレビュー</button>' +
          '  <div class="pm-notify-note" style="margin-top:6px;">Androidアプリでは毎回、Web / PWA では上の設定が ON のとき初回だけ表示します。設定はこの端末に保存されます。</div>' +
          '</div>';
      }
      mainTabHtml =
        '<div class="pm-notify-card">' +
        '  <div class="pm-notify-card-head"><div><div class="pm-notify-card-title">この端末の通知</div><div class="pm-notify-note">プッシュ通知の受け取りと、配信経路の準備状況です。</div></div></div>' +
        statusBadgesHtml +
        '<div class="pm-notify-device-detail">' + pushCardBody + '</div>' +
        statusBoxHtml +
        '</div>' +
        bootSplashBoxHtml;
    } else if (isOrgRemTab) {
      const presetBar = isAdmin
        ? (
          '<div class="pm-notify-preset-bar">' +
          '  <button type="button" class="pm-notify-btn is-sm is-primary" data-pm-add-preset="shipping" data-pm-rem-scope="org">🚚 出荷前を追加</button>' +
          '  <button type="button" class="pm-notify-btn is-sm" data-pm-add-preset="morning" data-pm-rem-scope="org">🌅 朝礼・開始前</button>' +
          '  <button type="button" class="pm-notify-btn is-sm" data-pm-add-preset="watering" data-pm-rem-scope="org">💧 灌水・見回り</button>' +
          '  <button type="button" class="pm-notify-btn is-sm" data-pm-add-preset="custom" data-pm-rem-scope="org">＋ カスタム追加</button>' +
          '</div>'
        )
        : '';
      const cardsHtml = draft.reminders.length
        ? draft.reminders.map(function (r) { return renderReminderEditorCard(r, { scope: 'org', disabled: !isAdmin, members: members }); }).join('')
        : '<div class="pm-notify-subbox pm-notify-note" style="text-align:center; padding:16px;">一斉リマインダーはまだ登録されていません。' + (isAdmin ? '<br>上の「🚚 出荷前を追加」から全員・選択メンバー向けの通知を作成できます。' : '') + '</div>';

      mainTabHtml =
        '<div class="pm-notify-card">' +
        '  <div class="pm-notify-card-head"><div><div class="pm-notify-card-title">一斉リマインダー</div><div class="pm-notify-note">' + (isAdmin ? '出荷前・朝礼などの定期通知を、全員または選択メンバーへ送ります。行を押すと詳細を編集できます。' : '管理者によって設定された一斉リマインダーの一覧です。') + '</div></div></div>' +
        orgReadonlyNote(isAdmin) +
        presetBar +
        '  <div class="pm-notify-rem-list">' + cardsHtml + '</div>' +
        statusBoxHtml +
        '</div>';
    } else if (isSdTab) {
      mainTabHtml = renderShippingDeadlinesTab(members, statusBoxHtml);
    } else if (isBroadcastTab) {
      if (!isAdmin) {
        mainTabHtml =
          '<div class="pm-notify-card">' +
          '  <div class="pm-notify-card-head"><div class="pm-notify-card-title">今すぐ一斉送信</div></div>' +
          orgReadonlyNote(false) +
          '  <div class="pm-notify-note">一斉通知の送信は管理者のみ実行できます。</div>' +
          '</div>';
      } else {
        const bRcpt = bc.recipients || { mode: 'all', memberIds: [], extraEmails: [] };
        const q = String(state.memberSearch || '').trim().toLowerCase();
        const filteredMembers = members.filter(function (m) {
          if (!q) return true;
          return (String(m.displayName || '') + ' ' + String(m.department || '') + ' ' + String(m.email || '')).toLowerCase().indexOf(q) >= 0;
        });
        const bCatOptions = REMINDER_CATEGORIES.map(function (c) {
          return '<option value="' + c.key + '"' + (bc.category === c.key ? ' selected' : '') + '>' + c.icon + ' ' + esc(c.label) + '</option>';
        }).join('');
        mainTabHtml =
          '<div class="pm-notify-card">' +
          '  <div class="pm-notify-card-head"><div><div class="pm-notify-card-title">今すぐ一斉送信</div><div class="pm-notify-note">出荷時間の変更や緊急連絡などを、全員または選択メンバーへすぐに送ります。</div></div></div>' +
          '  <div class="pm-notify-preset-bar">' +
          '    <button type="button" class="pm-notify-btn is-sm" data-pm-bc-tpl="shipping">🚚 出荷時間の変更</button>' +
          '    <button type="button" class="pm-notify-btn is-sm" data-pm-bc-tpl="weather">⚠️ 悪天候による作業変更</button>' +
          '    <button type="button" class="pm-notify-btn is-sm" data-pm-bc-tpl="general">📢 全体連絡</button>' +
          '  </div>' +
          '  <div class="pm-notify-field-grid" style="margin-bottom:10px;">' +
          '    <div style="grid-column: span 2;">' +
          '      <label class="pm-notify-label" for="pmBcTitle">タイトル（必須）</label>' +
          '      <input type="text" id="pmBcTitle" class="pm-notify-input" maxlength="80" value="' + esc(bc.title) + '" placeholder="例: 本日の出荷時刻が10:30に変更になりました">' +
          '    </div>' +
          '    <div>' +
          '      <label class="pm-notify-label" for="pmBcCategory">種別</label>' +
          '      <select id="pmBcCategory" class="pm-notify-select">' + bCatOptions + '</select>' +
          '    </div>' +
          '  </div>' +
          '  <div style="margin-bottom:10px;">' +
          '    <label class="pm-notify-label" for="pmBcBody">本文</label>' +
          '    <textarea id="pmBcBody" class="pm-notify-textarea" rows="3" maxlength="600" placeholder="連絡内容を入力してください...">' + esc(bc.body) + '</textarea>' +
          '  </div>' +
          '  <div style="margin-bottom:10px;">' +
          '    <div class="pm-notify-label">通知方法</div>' +
          '    <div class="pm-notify-chips">' +
          '      <label class="pm-notify-chip' + (bc.channels.inApp ? ' is-active' : '') + '"><input type="checkbox" id="pmBcChInApp" style="display:none;"' + (bc.channels.inApp ? ' checked' : '') + '> アプリ内</label>' +
          '      <label class="pm-notify-chip' + (bc.channels.email ? ' is-active' : '') + '"><input type="checkbox" id="pmBcChEmail" style="display:none;"' + (bc.channels.email ? ' checked' : '') + '> メール</label>' +
          '      <label class="pm-notify-chip' + (bc.channels.webPush ? ' is-active' : '') + '"><input type="checkbox" id="pmBcChPush" style="display:none;"' + (bc.channels.webPush ? ' checked' : '') + '> Push</label>' +
          '    </div>' +
          '  </div>' +
          '  <div style="margin-bottom:12px;">' +
          '    <div class="pm-notify-label">送信先</div>' +
          '    <div class="pm-notify-chips">' +
          '      <button type="button" class="pm-notify-chip' + (bRcpt.mode === 'all' ? ' is-active' : '') + '" data-pm-bc-rcpt-mode="all">👥 全員</button>' +
          '      <button type="button" class="pm-notify-chip' + (bRcpt.mode === 'admins' ? ' is-active' : '') + '" data-pm-bc-rcpt-mode="admins">🛡️ 管理者のみ</button>' +
          '      <button type="button" class="pm-notify-chip' + (bRcpt.mode === 'selected' ? ' is-active' : '') + '" data-pm-bc-rcpt-mode="selected">✅ メンバー選択 (' + (bRcpt.memberIds || []).length + '人)</button>' +
          '    </div>' +
          (bRcpt.mode === 'selected'
            ? (
              '<div style="margin-top:6px;">' +
              '  <input type="text" class="pm-notify-input" data-pm-member-search value="' + esc(state.memberSearch) + '" placeholder="🔍 名前・部署で絞り込み..." style="margin-bottom:6px; font-size:13px;">' +
              '  <div class="pm-notify-member-list">' +
              (filteredMembers.length
                ? filteredMembers.map(function (m) {
                  const checked = (bRcpt.memberIds || []).indexOf(m.id) >= 0;
                  return (
                    '<label class="pm-notify-member-row">' +
                    '  <span style="display:flex; align-items:center; gap:8px; min-width:0;">' +
                    '    <input type="checkbox" data-pm-bc-member-id="' + esc(m.id) + '"' + (checked ? ' checked' : '') + '>' +
                    '    <span style="font-weight:700;">' + esc(m.displayName) + '</span>' +
                    '    <span class="pm-notify-mini-tag">' + esc(getRoleBadgeLabel(m.role)) + '</span>' +
                    '  </span>' +
                    '  <span class="pm-notify-member-meta">' +
                    (isEmail(m.email) ? '<span class="pm-notify-mini-tag is-ok">📧</span>' : '') +
                    (Number(m.pushDeviceCount || 0) > 0 ? '<span class="pm-notify-mini-tag is-ok">📱 ' + m.pushDeviceCount + '台</span>' : '') +
                    '  </span>' +
                    '</label>'
                  );
                }).join('')
                : '<div class="pm-notify-note" style="padding:10px; text-align:center;">該当なし</div>') +
              '  </div>' +
              '</div>'
            )
            : '') +
          '    <div style="margin-top:8px;">' +
          '      <label class="pm-notify-label" for="pmBcExtraEmails">追加メールアドレス（任意・カンマ/改行区切り）</label>' +
          '      <textarea id="pmBcExtraEmails" class="pm-notify-textarea" rows="1" placeholder="example@farm.jp">' + esc((bRcpt.extraEmails || []).join(', ')) + '</textarea>' +
          '    </div>' +
          '  </div>' +
          '  <button type="button" class="pm-notify-btn is-primary" style="width:100%;" data-pm-act="send-broadcast"' + (state.busyAction ? ' disabled' : '') + '>' + (state.busyAction === 'send-broadcast' ? '送信中...' : '🚀 今すぐ一斉送信する') + '</button>' +
          statusBoxHtml +
          '</div>';
      }
    } else if (isWeatherTab) {
      // 気象ルールタブ（rain_tomorrow / house_ventilation）
      const query = String(state.memberSearch || '').trim().toLowerCase();
      const filteredMembers = members.filter(function (m) {
        if (!query) return true;
        return (String(m.displayName || '') + ' ' + String(m.department || '') + ' ' + String(m.location || '') + ' ' + String(m.email || '')).toLowerCase().indexOf(query) >= 0;
      });

      const memberChecklistHtml = rule.recipients.mode === 'selected'
        ? (
          '<div style="margin-top:8px;">' +
          '  <input type="text" class="pm-notify-input" data-pm-member-search value="' + esc(state.memberSearch) + '" placeholder="🔍 名前・部署・メールで絞り込み..." style="margin-bottom:6px; font-size:13px;">' +
          '  <div class="pm-notify-member-list">' +
          (filteredMembers.length
            ? filteredMembers.map(function (m) {
              const checked = rule.recipients.memberIds.indexOf(m.id) >= 0;
              const hasEmail = isEmail(m.email);
              const pushCnt = Number(m.pushDeviceCount || 0);
              return (
                '<label class="pm-notify-member-row">' +
                '  <span style="display:flex; align-items:center; gap:8px; min-width:0;">' +
                '    <input type="checkbox" data-pm-member-id="' + esc(m.id) + '"' + (checked ? ' checked' : '') + disabledAttr + '>' +
                '    <span style="font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">' + esc(m.displayName) + '</span>' +
                '    <span class="pm-notify-mini-tag">' + esc(getRoleBadgeLabel(m.role)) + '</span>' +
                '  </span>' +
                '  <span class="pm-notify-member-meta">' +
                (hasEmail ? '<span class="pm-notify-mini-tag is-ok">📧 メール有</span>' : '<span class="pm-notify-mini-tag is-miss">メール未登録</span>') +
                (pushCnt > 0 ? '<span class="pm-notify-mini-tag is-ok">📱 Push ' + pushCnt + '台</span>' : '<span class="pm-notify-mini-tag">Push未登録</span>') +
                '  </span>' +
                '</label>'
              );
            }).join('')
            : '<div class="pm-notify-note" style="padding:10px; text-align:center;">該当するメンバーがいません</div>') +
          '  </div>' +
          '</div>'
        )
        : '';

      const timeChipsHtml = !isHvTab
        ? TIME_SLOTS.map(function (slot) {
          const active = (rule.schedule.times || []).indexOf(slot) >= 0;
          return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-time="' + slot + '"' + disabledAttr + '>' + slot + '</button>';
        }).join('')
        : '';

      const dowChipsHtml = WEEKDAY_LABELS.map(function (lbl, idx) {
        const active = (rule.schedule.daysOfWeek || []).indexOf(idx) >= 0;
        return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-dow="' + idx + '"' + disabledAttr + '>' + lbl + '</button>';
      }).join('');

      function buildIntOptions(list, currentVal, unitSuffix, zeroLabel) {
        return list.map(function (v) {
          const lbl = (v === 0 && zeroLabel) ? zeroLabel : (v + unitSuffix);
          return '<option value="' + v + '"' + (Number(currentVal) === v ? ' selected' : '') + '>' + esc(lbl) + '</option>';
        }).join('');
      }

      function buildHourOptions(currentHour) {
        let html = '';
        for (let h = 0; h < 24; h++) {
          html += '<option value="' + h + '"' + (Number(currentHour) === h ? ' selected' : '') + '>' + pad2(h) + ':00</option>';
        }
        return html;
      }

      const hvCond = hvRule.condition || {};
      const hvSched = hvRule.schedule || {};
      let ruleConditionHtml = '';
      if (isPaTab) {
        const paCond = paRule.condition || {};
        const trigI = Array.isArray(paCond.triggerKeys) ? paCond.triggerKeys : [];
        const trigC = Array.isArray(paCond.categories) ? paCond.categories : [];
        const issueChips = PHOTO_ANOMALY_ISSUE_OPTIONS.map(function (opt) {
          const active = trigI.indexOf(opt.key) >= 0;
          return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-pa-issue="' + esc(opt.key) + '"' + disabledAttr + '>' + opt.icon + ' ' + esc(opt.label) + '</button>';
        }).join('');
        const catChips = PHOTO_ANOMALY_CATEGORY_OPTIONS.map(function (opt) {
          const active = trigC.indexOf(opt.key) >= 0;
          return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-pa-cat="' + esc(opt.key) + '"' + disabledAttr + '>' + esc(opt.label) + '</button>';
        }).join('');
        const minProb = Number(paCond.minProbability) || 0.70;
        const minSev = Number(paCond.minSeverity) || 3;
        ruleConditionHtml =
          '<div class="pm-notify-subbox" style="margin-bottom:12px;">' +
          '  <div class="pm-notify-label" style="margin-bottom:6px;">🚨 検知・通知する異常の種類（問題がない写真は通知しません）</div>' +
          '  <div class="pm-notify-chips" style="margin-bottom:10px;">' + issueChips + '</div>' +
          '  <div class="pm-notify-field-grid" style="margin-bottom:10px;">' +
          '    <div>' +
          '      <label class="pm-notify-label" for="pmPaMinProb">判定感度（信頼確率しきい値）</label>' +
          '      <select id="pmPaMinProb" class="pm-notify-select"' + disabledAttr + '>' +
          '        <option value="0.6"' + (Math.abs(minProb - 0.6) < 0.05 ? ' selected' : '') + '>高感度（60%以上）</option>' +
          '        <option value="0.7"' + (Math.abs(minProb - 0.7) < 0.05 ? ' selected' : '') + '>標準（70%以上・推奨）</option>' +
          '        <option value="0.85"' + (minProb >= 0.8 ? ' selected' : '') + '>確実重視（85%以上）</option>' +
          '      </select>' +
          '    </div>' +
          '    <div>' +
          '      <label class="pm-notify-label" for="pmPaMinSeverity">通知する異常度レベル</label>' +
          '      <select id="pmPaMinSeverity" class="pm-notify-select"' + disabledAttr + '>' +
          '        <option value="3"' + (minSev <= 3 ? ' selected' : '') + '>3: 要確認 以上（推奨）</option>' +
          '        <option value="4"' + (minSev === 4 ? ' selected' : '') + '>4: 注意・要対応 以上</option>' +
          '        <option value="5"' + (minSev >= 5 ? ' selected' : '') + '>5: 緊急のみ</option>' +
          '      </select>' +
          '    </div>' +
          '  </div>' +
          '  <div class="pm-notify-label" style="margin-bottom:6px;">📷 自動解析する写真カテゴリ（JMGuideの「AI自動判定」単独写真は二重通知を防ぐため対象外）</div>' +
          '  <div class="pm-notify-chips">' + catChips + '</div>' +
          '  <div class="pm-notify-note" style="margin-top:6px;">※ 情熱MAP（R2）へ写真アップロード完了後にバックグラウンドで <strong>gemini-decision-2</strong>（障害時は decision-1 へ自動切替）が自動解析します。アップロード速度への影響はありません。</div>' +
          '</div>';
      } else if (isGaTab) {
        const gaCond = gaRule.condition || {};
        const trig = Array.isArray(gaCond.triggerKeys) ? gaCond.triggerKeys : [];
        const gaChips = GROWTH_CHECK_OPTIONS.map(function (opt) {
          const active = trig.indexOf(opt.key) >= 0;
          return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-ga-check="' + esc(opt.key) + '"' + disabledAttr + '>' + opt.icon + ' ' + esc(opt.label) + '</button>';
        }).join('');
        ruleConditionHtml =
          '<div class="pm-notify-subbox" style="margin-bottom:12px;">' +
          '  <div class="pm-notify-label" style="margin-bottom:6px;">🔔 通知するチェック項目（畑名・作物名・登録があれば品種名を自動添付）</div>' +
          '  <div class="pm-notify-chips" style="margin-bottom:10px;">' + gaChips + '</div>' +
          '  <label class="pm-notify-switch">' +
          '    <input type="checkbox" id="pmGaNotifyOnEdit"' + (gaCond.notifyOnEdit ? ' checked' : '') + disabledAttr + '> 既存記録を編集したときもチェックが付いていれば毎回再通知する（OFF時は新しくチェックした項目のみ通知）' +
          '  </label>' +
          '</div>';
      } else if (isDmTab) {
        const dmCond = dmRule.condition || {};
        ruleConditionHtml =
          '<div class="pm-notify-subbox" style="margin-bottom:12px; display:flex; flex-direction:column; gap:8px;">' +
          '  <div class="pm-notify-label" style="margin:0;">📋 朝の作業予定連絡に含める内容</div>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmDmIncludeOverdue"' + (dmCond.includeOverdue !== false ? ' checked' : '') + disabledAttr + '> 期限超過の未完了予定を含める</label>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmDmIncludeMidWork"' + (dmCond.includeMidWork !== false ? ' checked' : '') + disabledAttr + '> 進行中（途中）の継続作業を含める</label>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmDmIncludeOutsource"' + (dmCond.includeOutsource !== false ? ' checked' : '') + disabledAttr + '> 依頼・期限間近の作業を含める</label>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmDmSkipEmpty"' + (dmCond.skipIfEmpty ? ' checked' : '') + disabledAttr + '> 対象の作業予定が0件の日は通知をスキップする</label>' +
          '</div>';
      } else if (isClockOutTab) {
        const coCond = coRule.condition || {};
        const coExIds = Array.isArray(coCond.excludeMemberIds) ? coCond.excludeMemberIds : [];
        const coMembers = members.filter(function (m) { return String(m.role || '').toLowerCase() !== 'developer'; });
        const coExcludeChips = coMembers.length
          ? coMembers.map(function (m) {
            const active = coExIds.indexOf(m.id) >= 0;
            return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-co-exclude-id="' + esc(m.id) + '"' + disabledAttr + '>' +
              (active ? '🚫 ' : '') + esc(m.displayName || m.id) + '</button>';
          }).join('')
          : '<div class="pm-notify-note">メンバー情報を読み込み中...</div>';
        const graceVal = isFinite(Number(coCond.graceMinutes)) ? Number(coCond.graceMinutes) : 0;
        const graceOpts = [
          { v: 0, l: '0分（退勤時刻ちょうど）' },
          { v: 10, l: '10分後' },
          { v: 15, l: '15分後' },
          { v: 30, l: '30分後' },
          { v: 60, l: '60分後' }
        ].map(function (o) {
          return '<option value="' + o.v + '"' + (graceVal === o.v ? ' selected' : '') + '>' + o.l + '</option>';
        }).join('');
        ruleConditionHtml =
          '<div class="pm-notify-subbox" style="margin-bottom:12px; display:flex; flex-direction:column; gap:8px;">' +
          '  <div class="pm-notify-label" style="margin:0;">🏠 未退勤アラートの判定・通知対象設定</div>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmCoUseShiftWorkEnd"' + (coCond.useShiftWorkEnd !== false ? ' checked' : '') + disabledAttr + '> シフト設定の退勤時刻（既定 17:00・スタッフ別の退勤時刻も自動反映）で判定する</label>' +
          '  <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '    <label class="pm-notify-label" for="pmCoGraceMinutes" style="margin:0;">退勤時刻からの猶予</label>' +
          '    <select id="pmCoGraceMinutes" class="pm-notify-select" style="width:auto; min-width:190px;"' + disabledAttr + '>' + graceOpts + '</select>' +
          '  </div>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmCoNotifySelf"' + (coCond.notifySelf !== false ? ' checked' : '') + disabledAttr + '> 未退勤のスタッフ本人へリマインド通知を送る</label>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmCoNotifyManagers"' + (coCond.notifyManagers !== false ? ' checked' : '') + disabledAttr + '> 管理者・下の送信先メンバーへ未退勤者一覧をまとめて通知する</label>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmCoRespectShiftExclude"' + (coCond.respectShiftExclude !== false ? ' checked' : '') + disabledAttr + '> シフト設定で対象外になっているスタッフを除外する</label>' +
          '  <div style="margin-top:4px;">' +
          '    <div class="pm-notify-label" style="margin-bottom:4px;">監視から除外するスタッフ（任意・タップで切替）</div>' +
          '    <div class="pm-notify-chips">' + coExcludeChips + '</div>' +
          '  </div>' +
          '  <div class="pm-notify-note" style="margin-top:2px;">※ 「退勤時刻で判定」がONのときは、各スタッフの退勤予定時刻＋猶予分を過ぎても出勤中のままなら自動で通知します。下の「追加チェック時刻」を選ぶと、その時刻にも未退勤者を再通知できます。</div>' +
          '</div>';
      } else if (isAttMissingTab) {
        const amCond = amRule.condition || {};
        const amExIds = Array.isArray(amCond.excludeMemberIds) ? amCond.excludeMemberIds : [];
        const amMembers = members.filter(function (m) { return String(m.role || '').toLowerCase() !== 'developer'; });
        const amExcludeChips = amMembers.length
          ? amMembers.map(function (m) {
            const active = amExIds.indexOf(m.id) >= 0;
            return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-am-exclude-id="' + esc(m.id) + '"' + disabledAttr + '>' +
              (active ? '🚫 ' : '') + esc(m.displayName || m.id) + '</button>';
          }).join('')
          : '<div class="pm-notify-note">メンバー情報を読み込み中...</div>';
        ruleConditionHtml =
          '<div class="pm-notify-subbox" style="margin-bottom:12px; display:flex; flex-direction:column; gap:8px;">' +
          '  <div class="pm-notify-label" style="margin:0;">⏰ 未出勤アラートの通知対象・判定設定</div>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmAmNotifySelf"' + (amCond.notifySelf !== false ? ' checked' : '') + disabledAttr + '> 未出勤のスタッフ本人へリマインド通知を送る</label>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmAmNotifyManagers"' + (amCond.notifyManagers !== false ? ' checked' : '') + disabledAttr + '> 管理者・下の送信先メンバーへ未出勤者一覧をまとめて通知する</label>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmAmRespectShiftExclude"' + (amCond.respectShiftExclude !== false ? ' checked' : '') + disabledAttr + '> シフト設定で対象外になっているスタッフを除外する</label>' +
          '  <div style="margin-top:4px;">' +
          '    <div class="pm-notify-label" style="margin-bottom:4px;">監視から除外するスタッフ（任意・タップで切替）</div>' +
          '    <div class="pm-notify-chips">' + amExcludeChips + '</div>' +
          '  </div>' +
          '  <div class="pm-notify-note" style="margin-top:2px;">※ 確定シフトがある月はシフトの出勤/当番を参照し、未確定の月は出勤カレンダー（農園定休・特別休業・個人定休・休暇・休出例外）から自動判定します。</div>' +
          '</div>';
      } else if (isDeTab) {
        const deCond = deRule.condition || {};
        ruleConditionHtml =
          '<div class="pm-notify-subbox" style="margin-bottom:12px; display:flex; flex-direction:column; gap:8px;">' +
          '  <div class="pm-notify-label" style="margin:0;">📋 夕方の作業まとめに含める内容</div>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmDeIncludeGrowth"' + (deCond.includeGrowthAlerts !== false ? ' checked' : '') + disabledAttr + '> 本日の生育チェック報告を含める</label>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmDeIncludeInProgress"' + (deCond.includeInProgress !== false ? ' checked' : '') + disabledAttr + '> 現在進行中（途中）の作業状況を含める</label>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmDeIncludeTomorrow"' + (deCond.includeTomorrowPreview !== false ? ' checked' : '') + disabledAttr + '> 明日の予定プレビューを含める</label>' +
          '  <label class="pm-notify-switch"><input type="checkbox" id="pmDeSkipEmpty"' + (deCond.skipIfEmpty ? ' checked' : '') + disabledAttr + '> 実績・進行中・生育チェックがすべて0件の日はスキップする</label>' +
          '</div>';
      } else if (isHvTab) {
        const allFieldsList = Array.isArray(cfg.fields) ? cfg.fields : [];
        const selectedHouseIds = Array.isArray(hvCond.houseFieldIds) ? hvCond.houseFieldIds : [];
        const autoHouseFields = allFieldsList.filter(isHouseFieldCandidate);
        const isAutoMode = selectedHouseIds.length === 0;
        const fq = String(state.hvFieldSearch || '').trim().toLowerCase();
        const candidateFields = state.hvShowAllFields
          ? allFieldsList.filter(function (f) {
            if (!fq) return true;
            const hay = (String(f.name || '') + ' ' + String(f.locationName || '') + ' ' + (Array.isArray(f.plantedCrops) ? f.plantedCrops.join(' ') : '')).toLowerCase();
            return hay.indexOf(fq) >= 0;
          })
          : (function () {
            const seenF = Object.create(null);
            const list = [];
            autoHouseFields.forEach(function (f) { seenF[f.id] = true; list.push(f); });
            selectedHouseIds.forEach(function (sid) {
              const hit = allFieldsList.find(function (f) { return f.id === sid || (f.legacyId && f.legacyId === sid); });
              if (hit && !seenF[hit.id]) { seenF[hit.id] = true; list.push(hit); }
            });
            return list;
          })();
        const houseChipsHtml = candidateFields.length
          ? candidateFields.map(function (f) {
            const fid = String(f.id || '');
            const isSelected = selectedHouseIds.indexOf(fid) >= 0 || (f.legacyId && selectedHouseIds.indexOf(String(f.legacyId)) >= 0);
            const active = isAutoMode ? isHouseFieldCandidate(f) : isSelected;
            const crops = Array.isArray(f.plantedCrops) ? f.plantedCrops.filter(Boolean) : [];
            const cropTxt = crops.length ? ('🌱 ' + crops.slice(0, 2).join('・')) : '未定植';
            return '<button type="button" class="pm-notify-chip pm-hv-select-chip' + (active ? ' is-active' : '') + '" data-pm-hv-field-id="' + esc(fid) + '"' + disabledAttr + '>' +
              '🏠 ' + esc(f.name || '名称未設定') +
              ' <span class="pm-hv-select-crop">' + esc(cropTxt) + '</span>' +
              '</button>';
          }).join('')
          : '<div class="pm-notify-note">条件が「ハウス／施設」の圃場がまだ自動検出されていません。「全圃場から選ぶ」で地図の圃場を手動指定できます。</div>';
        const modeLabel = isAutoMode
          ? ('自動検出中（' + autoHouseFields.length + '棟）')
          : ('手動指定中（' + selectedHouseIds.length + '棟）');

        ruleConditionHtml =
          '<div class="pm-notify-subbox" style="margin-bottom:12px;">' +
          '  <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px; margin-bottom:6px;">' +
          '    <div class="pm-notify-label" style="margin:0;">🏠 対象ハウス（地図の圃場・作物と紐付け） <span class="pm-notify-mini-tag is-ok">' + esc(modeLabel) + '</span></div>' +
          (isAdmin
            ? (
              '<div style="display:flex; flex-wrap:wrap; gap:5px;">' +
              (!isAutoMode ? '  <button type="button" class="pm-notify-btn is-sm" data-pm-hv-house-bulk="auto">🔄 自動検出に戻す</button>' : '') +
              '  <button type="button" class="pm-notify-btn is-sm" data-pm-hv-house-bulk="toggle-all">' + (state.hvShowAllFields ? '▲ ハウス候補のみ表示' : '🗺️ 全圃場から選ぶ') + '</button>' +
              '</div>'
            )
            : '') +
          '  </div>' +
          (state.hvShowAllFields
            ? '<input type="text" class="pm-notify-input" data-pm-hv-field-search value="' + esc(state.hvFieldSearch || '') + '" placeholder="🔍 圃場名・エリア・作物で絞り込み..." style="margin-bottom:6px; font-size:13px;">'
            : '') +
          '  <div class="pm-notify-chips pm-hv-select-chips">' + houseChipsHtml + '</div>' +
          '  <div class="pm-notify-note" style="margin-top:6px;">※ 未指定時は「条件＝ハウス／施設」または名称にハウスを含む圃場（露地や「ハウス向かい」等を除く）を自動紐付けし、直近の定植・播種・栽培計画から作物を表示します。</div>' +
          '</div>' +
          '<div class="pm-notify-field-grid" style="margin-bottom:12px;">' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmHvOpenTemp">🪟 開ける温度（℃以上）</label>' +
          '    <input type="number" id="pmHvOpenTemp" class="pm-notify-input" min="-20" max="50" step="0.5" value="' + esc(hvCond.openTempC) + '"' + disabledAttr + '>' +
          '  </div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmHvCloseTemp">🪟 閉める温度（℃以下）</label>' +
          '    <input type="number" id="pmHvCloseTemp" class="pm-notify-input" min="-20" max="50" step="0.5" value="' + esc(hvCond.closeTempC) + '"' + disabledAttr + '>' +
          '  </div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmHvSustainMin">⏱️ 設定間隔（超過/下回りの継続時間）</label>' +
          '    <select id="pmHvSustainMin" class="pm-notify-select"' + disabledAttr + '>' +
          buildIntOptions([0, 15, 30, 45, 60, 90, 120], hvCond.sustainMinutes, '分以上', '即時（0分）') +
          '    </select>' +
          '  </div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmHvCooldownMin">🔁 再通知クールダウン</label>' +
          '    <select id="pmHvCooldownMin" class="pm-notify-select"' + disabledAttr + '>' +
          buildIntOptions([30, 60, 120, 180, 240, 360], hvCond.cooldownMinutes, '分') +
          '    </select>' +
          '  </div>' +
          '</div>' +
          '<div class="pm-notify-subbox" style="margin-bottom:12px;">' +
          '  <label class="pm-notify-switch" style="margin-bottom:8px;">' +
          '    <input type="checkbox" id="pmHvForecastEnabled"' + (hvCond.forecastEnabled ? ' checked' : '') + disabledAttr + '> 🌤️ 予報アラート（設定温度に近づいてきたら事前通知する）' +
          '  </label>' +
          '  <div class="pm-notify-field-grid">' +
          '    <div>' +
          '      <label class="pm-notify-label" for="pmHvForecastLeadMin">🔭 予報間隔（何分先まで確認）</label>' +
          '      <select id="pmHvForecastLeadMin" class="pm-notify-select"' + (disabledAttr || (!hvCond.forecastEnabled ? ' disabled' : '')) + '>' +
          buildIntOptions([15, 30, 60, 90, 120, 180], hvCond.forecastLeadMinutes, '分先まで') +
          '      </select>' +
          '    </div>' +
          '    <div>' +
          '      <label class="pm-notify-label" for="pmHvForecastMarginC">📏 接近幅（基準の何℃手前で通知）</label>' +
          '      <input type="number" id="pmHvForecastMarginC" class="pm-notify-input" min="0" max="10" step="0.5" value="' + esc(hvCond.forecastMarginC) + '"' + (disabledAttr || (!hvCond.forecastEnabled ? ' disabled' : '')) + '>' +
          '    </div>' +
          '  </div>' +
          '  <div class="pm-notify-note" style="margin-top:6px;">例: 開ける温度22℃・接近幅2℃・予報間隔60分の場合、今後60分以内に20℃以上へ近づく予報が出た時点で事前通知します。</div>' +
          '</div>';
      } else if (isMsTab) {
        const msCond = msRule.condition || {};
        const selectedCrops = Array.isArray(msCond.crops) ? msCond.crops : [];
        const farmCrops = Array.isArray(cfg.farmCrops) ? cfg.farmCrops : [];
        const customCrops = selectedCrops.filter(function (c) { return MAJOR_MARKET_CROPS.indexOf(c) < 0; });
        const allChipCrops = MAJOR_MARKET_CROPS.concat(customCrops);
        const defMktLbl = (cfg.orgDefaultMarket && cfg.orgDefaultMarket.label) ? cfg.orgDefaultMarket.label : '東京・大田';
        const regionOptsHtml = MARKET_REGION_OPTIONS.map(function (o) {
          const lbl = o.key === 'auto' ? ('自動（農園の既定: ' + defMktLbl + '）') : o.label;
          return '<option value="' + esc(o.key) + '"' + (String(msCond.marketRegion || 'auto') === o.key ? ' selected' : '') + '>' + esc(lbl) + '</option>';
        }).join('');
        const riseQuickChips = [5, 10, 15, 20].map(function (pct) {
          return '<button type="button" class="pm-notify-chip' + (Number(msCond.minRisePct) === pct ? ' is-active' : '') + '" data-pm-ms-rise="' + pct + '"' + disabledAttr + '>+' + pct + '%</button>';
        }).join('');
        const cropChipsHtml = allChipCrops.map(function (crop) {
          const active = selectedCrops.indexOf(crop) >= 0;
          const isCustom = MAJOR_MARKET_CROPS.indexOf(crop) < 0;
          return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-ms-crop="' + esc(crop) + '"' + disabledAttr + '>' + (isCustom ? '🏷️ ' : '') + esc(crop) + '</button>';
        }).join('');
        ruleConditionHtml =
          '<div class="pm-notify-subbox" style="margin-bottom:12px;">' +
          '  <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px; margin-bottom:8px;">' +
          '    <div class="pm-notify-label" style="margin:0;">🥬 通知する作物（選択中: <strong>' + selectedCrops.length + '</strong> / 最大30品目）</div>' +
          (isAdmin
            ? (
              '<div style="display:flex; flex-wrap:wrap; gap:5px;">' +
              '  <button type="button" class="pm-notify-btn is-sm" data-pm-ms-bulk="farm"' + (farmCrops.length ? '' : ' disabled title="作型・栽培計画に作物が登録されていません"') + '>🌱 自農園の作物から選択' + (farmCrops.length ? (' (' + farmCrops.length + ')') : '') + '</button>' +
              '  <button type="button" class="pm-notify-btn is-sm" data-pm-ms-bulk="all">✅ 主要18品目を全選択</button>' +
              '  <button type="button" class="pm-notify-btn is-sm" data-pm-ms-bulk="clear">🗑️ すべて解除</button>' +
              '</div>'
            )
            : '') +
          '  </div>' +
          '  <div class="pm-notify-chips pm-ms-crop-chips">' + cropChipsHtml + '</div>' +
          (isAdmin
            ? (
              '<div class="pm-ms-custom-row">' +
              '  <input type="text" id="pmMsCustomCrop" class="pm-notify-input" maxlength="40" value="' + esc(state.customCropInput || '') + '" placeholder="その他の作物を入力（例: みずな、しゅんぎく）">' +
              '  <button type="button" class="pm-notify-btn is-sm is-primary" data-pm-ms-add-crop>＋ 追加</button>' +
              '</div>'
            )
            : '') +
          '  <div class="pm-notify-note" style="margin-top:5px;">※ タップでON/OFFを切り替えられます。市場実績・季節指数・主産地気象を合わせて判定します。</div>' +
          '</div>' +
          '<div class="pm-notify-field-grid" style="margin-bottom:10px;">' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmMsMarketRegion">🏬 参照市場</label>' +
          '    <select id="pmMsMarketRegion" class="pm-notify-select"' + disabledAttr + '>' + regionOptsHtml + '</select>' +
          '  </div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmMsMinRisePct">📈 値上がり予想の通知基準（%以上）</label>' +
          '    <input type="number" id="pmMsMinRisePct" class="pm-notify-input" min="3" max="50" step="1" value="' + esc(msCond.minRisePct) + '"' + disabledAttr + '>' +
          '    <div class="pm-notify-chips" style="margin-top:5px;">' + riseQuickChips + '</div>' +
          '  </div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmMsCooldownHours">🔁 同じ作物の再通知クールダウン</label>' +
          '    <select id="pmMsCooldownHours" class="pm-notify-select"' + disabledAttr + '>' +
          buildIntOptions([0, 12, 24, 48, 72], msCond.cooldownHours, '時間', 'なし（毎回通知）') +
          '    </select>' +
          '  </div>' +
          '</div>' +
          '<div class="pm-notify-subbox" style="margin-bottom:12px;">' +
          '  <label class="pm-notify-switch">' +
          '    <input type="checkbox" id="pmMsRequireWeather"' + (msCond.requireWeatherFactor ? ' checked' : '') + disabledAttr + '> 🌦️ 主産地の天候要因（大雨・低温・高温乾燥・強風等）がある場合のみ通知する' +
          '  </label>' +
          '  <div class="pm-notify-note" style="margin-top:4px;">市場価格データ（直近7日推移・入荷量・市況気配・季節指数）と、主産地の過去14日・今後7日気象リスクを組み合わせて直近1〜2週間の値上がりを予測します。</div>' +
          '</div>';
      } else if (isFindTab) {
        ruleConditionHtml =
          '<div class="pm-notify-note" style="margin-bottom:12px;">' +
          '判定条件は固定です。<br>' +
          '・直前が静止（前回移動 25m 未満）<br>' +
          '・位置時刻の差が <strong>5分以内</strong><br>' +
          '・移動距離が <strong>100m以上</strong><br>' +
          'Home Assistant などの自動同期で位置が届いたときに判定し、組織のメンバーへ通知します。手動・GPS・地図タップでの位置更新では通知しません。' +
          '</div>';
      } else {
        ruleConditionHtml =
          '<div class="pm-notify-field-grid" style="margin-bottom:12px;">' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmRuleMinRain">予想降水量の基準（mm以上）</label>' +
          '    <input type="number" id="pmRuleMinRain" class="pm-notify-input" min="0" max="500" step="0.5" value="' + esc(rainRule.condition.minRainMm) + '"' + disabledAttr + '>' +
          '  </div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmRuleMinProb">最大降水確率の基準（%以上）</label>' +
          '    <input type="number" id="pmRuleMinProb" class="pm-notify-input" min="0" max="100" step="5" value="' + esc(rainRule.condition.minProbPct) + '"' + disabledAttr + '>' +
          '  </div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmRuleDayOffset">対象日</label>' +
          '    <select id="pmRuleDayOffset" class="pm-notify-select"' + disabledAttr + '>' +
          '      <option value="1"' + (Number(rainRule.condition.dayOffset) === 1 ? ' selected' : '') + '>明日</option>' +
          '      <option value="0"' + (Number(rainRule.condition.dayOffset) === 0 ? ' selected' : '') + '>今日</option>' +
          '      <option value="2"' + (Number(rainRule.condition.dayOffset) === 2 ? ' selected' : '') + '>明後日</option>' +
          '    </select>' +
          '  </div>' +
          '</div>';
      }

      const dailyPresetTimes = isClockOutTab
        ? CLOCK_OUT_MISSING_TIME_PRESETS
        : (isAttMissingTab
          ? ATTENDANCE_MISSING_TIME_PRESETS
          : (isDmTab ? DAILY_MORNING_TIME_PRESETS : DAILY_EVENING_TIME_PRESETS));
      const dailySelectedTimes = Array.isArray(rule.schedule && rule.schedule.times) ? rule.schedule.times : [];
      const dailyCustomTimes = dailySelectedTimes.filter(function (t) { return dailyPresetTimes.indexOf(t) < 0; });
      const dailyAllTimes = dailyPresetTimes.concat(dailyCustomTimes).sort();
      const dailyTimeChipsHtml = isDailyTab ? dailyAllTimes.map(function (t) {
        const active = dailySelectedTimes.indexOf(t) >= 0;
        return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-daily-time="' + esc(t) + '"' + disabledAttr + '>' + esc(t) + '</button>';
      }).join('') : '';

      const ruleScheduleHtml = (isFindTab || isGaTab || isPaTab)
        ? '<div class="pm-notify-note" style="margin-bottom:12px;">' + (isPaTab ? 'この通知は時刻指定ではなく、情熱MAPへ写真がアップロードされたタイミングで自動解析し、異常を検出したときのみ即時配信します。' : (isGaTab ? 'この通知は時刻指定ではなく、生育記録で対象チェックを入れて保存したときに即時配信します。' : 'この通知は時刻指定ではなく、Findタグの位置受信時に配信します。')) + '</div>'
        : (isDailyTab
          ? (
            '<div style="margin-bottom:12px;">' +
            '  <div class="pm-notify-label">' + (isClockOutTab ? ((coRule.condition && coRule.condition.useShiftWorkEnd !== false) ? '追加チェック時刻（任意・再通知したい時刻があれば選択）' : 'チェック・通知時刻') : (isAttMissingTab ? 'チェック・通知時刻' : '配信時刻')) + '（日本時間・複数選択可）</div>' +
            '  <div class="pm-notify-chips">' + dailyTimeChipsHtml + '</div>' +
            (isAdmin ? (
              '<div class="pm-ms-custom-row" style="margin-top:6px;">' +
              '  <input type="time" id="pmDailyCustomTime" class="pm-notify-input" value="' + (isClockOutTab ? '18:00' : (isAttMissingTab ? '08:30' : (isDmTab ? '07:00' : '17:00'))) + '">' +
              '  <button type="button" class="pm-notify-btn is-sm" data-pm-daily-add-time>＋ 時刻を追加</button>' +
              '</div>'
            ) : '') +
            '  <div class="pm-notify-note" style="margin-top:4px;">' + (isClockOutTab ? '※ シフト退勤時刻自動判定がONの場合、追加時刻が空でも各スタッフの退勤時刻に自動配信します。バックグラウンド配信は5分間隔で確認します。' : ('※ 初期設定は' + (isAttMissingTab ? ' <strong>08:30</strong>' : (isDmTab ? ' <strong>07:00</strong>' : ' <strong>17:00</strong>')) + 'です。バックグラウンド配信は5分間隔で確認して届けます。')) + '</div>' +
            '</div>'
          )
          : (isHvTab
        ? (
          '<div class="pm-notify-field-grid" style="margin-bottom:12px;">' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmHvStartHour">監視開始時刻（日本時間）</label>' +
          '    <select id="pmHvStartHour" class="pm-notify-select"' + disabledAttr + '>' + buildHourOptions(hvSched.activeStartHour) + '</select>' +
          '  </div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmHvEndHour">監視終了時刻（日本時間）</label>' +
          '    <select id="pmHvEndHour" class="pm-notify-select"' + disabledAttr + '>' + buildHourOptions(hvSched.activeEndHour) + '</select>' +
          '  </div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmHvCheckInterval">チェック間隔</label>' +
          '    <select id="pmHvCheckInterval" class="pm-notify-select"' + disabledAttr + '>' +
          buildIntOptions([15, 30, 60], hvSched.checkIntervalMinutes, '分ごと') +
          '    </select>' +
          '  </div>' +
          '</div>'
        )
        : (
          '<div style="margin-bottom:12px;">' +
          '  <div class="pm-notify-label">チェック時刻（日本時間・複数選択可）</div>' +
          '  <div class="pm-notify-chips">' + timeChipsHtml + '</div>' +
          '</div>'
        )));

      const fieldOptionsHtml = fields.map(function (f) {
        const selected = draft.location.fieldId === f.id || draft.location.fieldId === f.legacyId;
        return '<option value="' + esc(f.id) + '"' + (selected ? ' selected' : '') + '>' + esc(f.name) + (f.locationName ? '（' + esc(f.locationName) + '）' : '') + '</option>';
      }).join('');

      const ruleIcon = isHvTab ? '🌡️' : (isMsTab ? '📈' : (isFindTab ? '📡' : (isGaTab ? '🌱' : (isPaTab ? '🚨' : (isDmTab ? '🌅' : (isDeTab ? '🌇' : (isAttMissingTab ? '⏰' : (isClockOutTab ? '🏠' : '☔'))))))));
      const locationCardHtml = (isGaTab || isPaTab || isDailyTab)
        ? (
          '<div class="pm-notify-card">' +
          '  <div class="pm-notify-card-head"><div class="pm-notify-card-title">📧 メール差出人名</div></div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmSenderName">メール差出人名（メール送信をONにした場合）</label>' +
          '    <input type="text" id="pmSenderName" class="pm-notify-input" value="' + esc(draft.emailSenderName || '情熱MAP 通知') + '"' + disabledAttr + '>' +
          '  </div>' +
          '</div>'
        )
        : (isFindTab
        ? (
          '<div class="pm-notify-card">' +
          '  <div class="pm-notify-card-head"><div class="pm-notify-card-title">📡 判定タイミング</div></div>' +
          '  <div class="pm-notify-note">Find の自動同期（通常5分おき）で位置を受け取ったときに判定します。位置時刻が5分より長く空いた移動は、この条件では通知されません。</div>' +
          '</div>'
        )
        : (isMsTab
        ? (
          '<div class="pm-notify-card">' +
          '  <div class="pm-notify-card-head"><div class="pm-notify-card-title">📧 メール差出人・主産地判定について</div></div>' +
          '  <div class="pm-notify-note" style="margin-bottom:10px;">主産地は市場データの入荷元都道府県（上位産地）と季節モデルから自動判定します。市場データは毎日 09:05 JST に自動更新されるため、チェック時刻は <strong>10:00</strong> がおすすめです。</div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmSenderName">メール差出人名</label>' +
          '    <input type="text" id="pmSenderName" class="pm-notify-input" value="' + esc(draft.emailSenderName || '情熱MAP 通知') + '"' + disabledAttr + '>' +
          '  </div>' +
          '</div>'
        )
        : (
          '<div class="pm-notify-card">' +
          '  <div class="pm-notify-card-head"><div class="pm-notify-card-title">📍 判定地点・メール差出人</div></div>' +
          '  <div class="pm-notify-chips" style="margin-bottom:10px;">' +
          '    <button type="button" class="pm-notify-chip' + (draft.location.mode === 'auto_fields' ? ' is-active' : '') + '" data-pm-loc-mode="auto_fields"' + disabledAttr + '>🗺️ 登録圃場の中心（自動）</button>' +
          '    <button type="button" class="pm-notify-chip' + (draft.location.mode === 'field' ? ' is-active' : '') + '" data-pm-loc-mode="field"' + disabledAttr + '>🌱 特定の圃場</button>' +
          '    <button type="button" class="pm-notify-chip' + (draft.location.mode === 'custom' ? ' is-active' : '') + '" data-pm-loc-mode="custom"' + disabledAttr + '>📌 緯度・経度を指定</button>' +
          '  </div>' +
          (draft.location.mode === 'field'
            ? (
              '<div style="margin-bottom:10px;">' +
              '  <label class="pm-notify-label" for="pmLocFieldId">基準にする圃場</label>' +
              '  <select id="pmLocFieldId" class="pm-notify-select"' + disabledAttr + '><option value="">-- 圃場を選択 --</option>' + fieldOptionsHtml + '</select>' +
              '</div>'
            )
            : '') +
          (draft.location.mode === 'custom'
            ? (
              '<div class="pm-notify-field-grid" style="margin-bottom:8px;">' +
              '  <div><label class="pm-notify-label" for="pmLocLabel">地点名</label><input type="text" id="pmLocLabel" class="pm-notify-input" value="' + esc(draft.location.label) + '" placeholder="例: 本社ハウス"' + disabledAttr + '></div>' +
              '  <div><label class="pm-notify-label" for="pmLocLat">緯度 (lat)</label><input type="number" id="pmLocLat" class="pm-notify-input" step="0.0001" value="' + esc(draft.location.lat != null ? draft.location.lat : '') + '" placeholder="35.6812"' + disabledAttr + '></div>' +
              '  <div><label class="pm-notify-label" for="pmLocLng">経度 (lng)</label><input type="number" id="pmLocLng" class="pm-notify-input" step="0.0001" value="' + esc(draft.location.lng != null ? draft.location.lng : '') + '" placeholder="139.7671"' + disabledAttr + '></div>' +
              '</div>' +
              (isAdmin ? '<button type="button" class="pm-notify-btn" data-pm-act="use-map-center" style="margin-bottom:10px;">📍 現在の地図中心を取得</button>' : '')
            )
            : '') +
          '  <div class="pm-notify-note" style="margin-bottom:10px;">現在の判定地点: <strong>' + esc(resolvedLoc ? (resolvedLoc.label + ' (' + resolvedLoc.lat + ', ' + resolvedLoc.lng + ')') : '未設定（圃場を登録するか緯度経度を指定してください）') + '</strong></div>' +
          '  <div>' +
          '    <label class="pm-notify-label" for="pmSenderName">メール差出人名</label>' +
          '    <input type="text" id="pmSenderName" class="pm-notify-input" value="' + esc(draft.emailSenderName || '情熱MAP 通知') + '"' + disabledAttr + '>' +
          '  </div>' +
          '</div>'
        )));

      const checkNowLabel = isFindTab
        ? '🔍 判定タイミングを確認'
        : (isClockOutTab
          ? '🔍 今の未退勤状況を確認（送信なし）'
          : (isAttMissingTab
            ? '🔍 今の未出勤状況を確認（送信なし）'
            : (isDailyTab
              ? '🔍 今の報告内容をプレビュー（送信なし）'
              : (isMsTab ? '🔍 今の相場・天候を判定（送信なし）' : '🔍 今の予報を確認（送信なし）'))));
      const dispatchNowLabel = isClockOutTab
        ? '🚀 未退勤者がいれば今すぐ配信'
        : (isAttMissingTab
          ? '🚀 未出勤者がいれば今すぐ配信'
          : (isDailyTab
            ? '🚀 今の内容で今すぐ配信'
            : (isMsTab ? '🚀 値上がり対象があれば今すぐ配信' : '🚀 条件一致なら今すぐ配信')));

      mainTabHtml =
        '<div class="pm-notify-card">' +
        '  <div class="pm-notify-card-head">' +
        '    <div>' +
        '      <div class="pm-notify-card-title">' + esc(rule.name) + '</div>' +
        '      <div class="pm-notify-note">' + esc(rule.description) + '</div>' +
        '    </div>' +
        '    <label class="pm-notify-switch">' +
        '      <input type="checkbox" id="pmRuleEnabled"' + (rule.enabled ? ' checked' : '') + disabledAttr + '> 有効' +
        '    </label>' +
        '  </div>' +
        orgReadonlyNote(isAdmin) +
        ruleConditionHtml +
        '  <div style="margin-bottom:12px;">' +
        '    <div class="pm-notify-label">通知方法</div>' +
        '    <div class="pm-notify-chips">' +
        '      <label class="pm-notify-chip' + (rule.channels.inApp ? ' is-active' : '') + '">' +
        '        <input type="checkbox" id="pmChInApp"' + (rule.channels.inApp ? ' checked' : '') + disabledAttr + ' style="display:none;"> アプリ内' +
        '      </label>' +
        '      <label class="pm-notify-chip' + (rule.channels.email ? ' is-active' : '') + '">' +
        '        <input type="checkbox" id="pmChEmail"' + (rule.channels.email ? ' checked' : '') + disabledAttr + ' style="display:none;"> メール' +
        '      </label>' +
        '      <label class="pm-notify-chip' + (rule.channels.webPush ? ' is-active' : '') + '">' +
        '        <input type="checkbox" id="pmChPush"' + (rule.channels.webPush ? ' checked' : '') + disabledAttr + ' style="display:none;"> Push' +
        '      </label>' +
        '    </div>' +
        '  </div>' +
        ruleScheduleHtml +
        (isFindTab || isGaTab || isPaTab ? '' : (
        '  <div style="margin-bottom:12px;">' +
        '    <div class="pm-notify-label">チェック曜日</div>' +
        '    <div class="pm-notify-chips">' + dowChipsHtml + '</div>' +
        '  </div>')) +
        '  <div>' +
        '    <div class="pm-notify-label">送信先' + (isClockOutTab ? '（未退勤一覧の通知先）' : (isAttMissingTab ? '（未出勤一覧の通知先）' : '（だれに送るか）')) + '</div>' +
        '    <div class="pm-notify-chips">' +
        '      <button type="button" class="pm-notify-chip' + (rule.recipients.mode === 'all' ? ' is-active' : '') + '" data-pm-rcpt-mode="all"' + disabledAttr + '>👥 全員</button>' +
        '      <button type="button" class="pm-notify-chip' + (rule.recipients.mode === 'admins' ? ' is-active' : '') + '" data-pm-rcpt-mode="admins"' + disabledAttr + '>🛡️ 管理者のみ</button>' +
        '      <button type="button" class="pm-notify-chip' + (rule.recipients.mode === 'selected' ? ' is-active' : '') + '" data-pm-rcpt-mode="selected"' + disabledAttr + '>✅ メンバーを選ぶ (' + rule.recipients.memberIds.length + '人)</button>' +
        '    </div>' +
        memberChecklistHtml +
        '    <div style="margin-top:8px;">' +
        '      <label class="pm-notify-label" for="pmExtraEmails">追加メールアドレス（任意・カンマまたは改行区切り）</label>' +
        '      <textarea id="pmExtraEmails" class="pm-notify-textarea" rows="2" placeholder="example@farm.jp, partner@example.com"' + disabledAttr + '>' + esc((rule.recipients.extraEmails || []).join(', ')) + '</textarea>' +
        '    </div>' +
        '  </div>' +
        '</div>' +
        renderFoldSection('location', '判定地点・メール差出人', locationCardHtml) +
        renderFoldSection(
          'test',
          '動作確認・テスト送信',
          '<div class="pm-notify-fold-actions">' +
          (isFindTab || isGaTab || isPaTab ? '' : '<button type="button" class="pm-notify-btn" data-pm-act="check-now"' + (state.busyAction ? ' disabled' : '') + '>' + checkNowLabel + '</button>') +
          '<button type="button" class="pm-notify-btn" data-pm-act="send-test"' + (state.busyAction ? ' disabled' : '') + '>自分宛てにテスト通知</button>' +
          (isAdmin && !isFindTab && !isGaTab && !isPaTab ? '<button type="button" class="pm-notify-btn is-primary" data-pm-act="dispatch-now"' + (state.busyAction ? ' disabled' : '') + '>' + dispatchNowLabel + '</button>' : '') +
          '</div>'
        ) +
        statusBoxHtml;
    }

    const historyHtml = deliveries.length
      ? deliveries.slice(0, 10).map(function (d) {
        const dt = d.created_at ? new Date(d.created_at) : null;
        const whenStr = dt && !isNaN(dt.getTime())
          ? (dt.getMonth() + 1) + '/' + dt.getDate() + ' ' + pad2(dt.getHours()) + ':' + pad2(dt.getMinutes())
          : '';
        const chLabel = d.channel === 'email' ? '📧 メール'
          : (d.channel === 'web_push' ? '📱 Web Push' : '🔔 アプリ内');
        const stBadge = d.status === 'sent'
          ? '<span class="pm-notify-mini-tag is-ok">送信済</span>'
          : '<span class="pm-notify-mini-tag is-miss">失敗</span>';
        return (
          '<div class="pm-notify-history-item">' +
          '  <div style="display:flex; justify-content:space-between; gap:6px; align-items:center;">' +
          '    <span><strong>' + esc(chLabel) + '</strong> ' + stBadge + ' <span style="color:#64748b;">' + esc(d.recipient_target || '') + '</span></span>' +
          '    <span style="font-size:11px; color:#64748b;">' + esc(whenStr) + '</span>' +
          '  </div>' +
          '  <div style="font-weight:700; margin-top:3px;">' + esc(d.title || '') + '</div>' +
          (d.error_message ? '<div style="color:#c62828; font-size:11px; margin-top:2px;">' + esc(d.error_message) + '</div>' : '') +
          '</div>'
        );
      }).join('')
      : '<div class="pm-notify-note">まだ配信履歴はありません。</div>';

    if (isDeviceTab) {
      mainTabHtml +=
        '<div class="pm-notify-card">' +
        '  <div class="pm-notify-card-head"><div class="pm-notify-card-title">最近の配信履歴</div></div>' +
        '  <div class="pm-notify-history-list">' + historyHtml + '</div>' +
        '</div>';
    }

    let footerSaveBtn = '';
    if (isPersonalTab || isPersonalPrefsTab) {
      footerSaveBtn = '<button type="button" class="pm-notify-btn is-success" data-pm-act="save-personal"' + (state.savingPersonal || state.busyAction ? ' disabled' : '') + '>' + (state.savingPersonal ? '保存中...' : '個人設定を保存') + '</button>';
    } else if (isSdTab) {
      footerSaveBtn = '<button type="button" class="pm-notify-btn is-success" data-pm-act="save-deadlines"' + (state.savingDeadlines || state.busyAction ? ' disabled' : '') + '>' + (state.savingDeadlines ? '保存中...' : '出荷締切を保存') + '</button>';
    } else if (isAdmin && (isOrgRemTab || isWeatherTab)) {
      footerSaveBtn = '<button type="button" class="pm-notify-btn is-success" data-pm-act="save"' + (state.saving || state.busyAction ? ' disabled' : '') + '>' + (state.saving ? '保存中...' : '組織設定を保存') + '</button>';
    }

    const footerNote = (isPersonalTab || isPersonalPrefsTab)
      ? '画面を開いている間はすぐに届き、閉じている間は約5分おきに届きます'
      : '閉じている間の自動配信は約5分おきです';

    root.innerHTML =
      '<div class="pm-notify-dialog" onclick="event.stopPropagation()">' +
      '  <div class="pm-notify-header">' +
      '    <div>' +
      '      <h3 class="pm-notify-title">通知・リマインダー設定</h3>' +
      '      <div class="pm-notify-subtitle">自分の通知、リマインダー、現場と天候の自動通知を分けて設定できます</div>' +
      '    </div>' +
      '    <button type="button" class="pm-notify-close" onclick="PassionMapNotifications.closeSettings()">閉じる</button>' +
      '  </div>' +

      '  <div class="pm-notify-body">' +
      '    <button type="button" class="pm-notify-device-strip' + (pushSummary.on ? ' is-on' : '') + '" data-pm-rule-tab="device_status">' +
      '      <span>' + esc(pushSummary.text) + '</span>' +
      '      <span class="pm-notify-device-strip-link">詳細</span>' +
      '    </button>' +
      '    <div class="pm-notify-layout">' +
      navHtml +
      '      <div class="pm-notify-main">' + mainTabHtml + '</div>' +
      '    </div>' +
      '  </div>' +

      '  <div class="pm-notify-footer">' +
      '    <span class="pm-notify-note">' + footerNote + '</span>' +
      '    <div style="display:flex; gap:8px;">' +
      '      <button type="button" class="pm-notify-btn" onclick="PassionMapNotifications.closeSettings()">閉じる</button>' +
      footerSaveBtn +
      '    </div>' +
      '  </div>' +
      '</div>';

    bindModalEvents(root);
  }

  function renderShippingDeadlinesTab(members, statusBoxHtml) {
    const draftList = Array.isArray(state.shippingDeadlinesDraft) ? state.shippingDeadlinesDraft : [];
    const jstNow = getJstNowInfo();
    const nowMins = jstNow.hour * 60 + jstNow.minute;
    const todayItems = sdGetForDate(jstNow.ymd, draftList);
    const cropCands = Array.isArray(state.sdCropCandidates) ? state.sdCropCandidates : [];
    const destCands = Array.isArray(state.sdDestCandidates) ? state.sdDestCandidates : [];
    const q = sdNormalizeTextKey(state.sdFilterQuery);

    const todaySummaryHtml = todayItems.length
      ? '<div class="pm-sd-summary-grid">' + todayItems.map(function (it) {
        const passed = nowMins > it.deadlineMins;
        const inPrep = !passed && it.prepMinutes > 0 && nowMins >= it.prepStartMins;
        const cdTxt = sdFormatCountdown(it.deadlineMins, nowMins);
        return (
          '<div class="pm-sd-summary-chip' + (passed ? ' is-passed' : (inPrep ? ' is-prep' : '')) + '" style="border-left-color:' + esc(it.color) + ';">' +
          '  <div class="pm-sd-summary-top">' +
          '    <span class="pm-sd-summary-time" style="color:' + esc(it.color) + ';">' + esc(it.deadlineTime) + '</span>' +
          '    <span class="pm-sd-summary-cd">' + esc(cdTxt) + '</span>' +
          '  </div>' +
          '  <div class="pm-sd-summary-label">' + esc(it.shortLabel) + '</div>' +
          (it.prepMinutes > 0 ? '<div class="pm-sd-summary-prep">準備 ' + esc(it.prepStartTime) + '〜</div>' : '') +
          '</div>'
        );
      }).join('') + '</div>'
      : '<div class="pm-notify-note">本日（' + WEEKDAY_LABELS[jstNow.dayOfWeek] + '曜）に該当する出荷締切はありません。</div>';

    const cropDatalist = '<datalist id="pmSdCropDatalist">' + cropCands.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>';
    const destDatalist = '<datalist id="pmSdDestDatalist">' + destCands.map(function (d) { return '<option value="' + esc(d) + '">'; }).join('') + '</datalist>';

    const filtered = draftList.filter(function (it) {
      if (!q) return true;
      return sdNormalizeTextKey([it.cropName, it.destination, it.deadlineTime, it.note].join(' ')).indexOf(q) >= 0;
    });

    const cardsHtml = filtered.length
      ? filtered.map(function (it) {
        const enriched = sdEnrich(it);
        const ch = it.channels || { inApp: true, email: false, webPush: true };
        const rcpt = it.recipients || { mode: 'all', memberIds: [], extraEmails: [] };
        const fireTimes = computeFireTimesPreview(it.deadlineTime, it.offsetsMinutes);
        const dowChips = WEEKDAY_LABELS.map(function (lbl, idx) {
          const active = (it.daysOfWeek || []).indexOf(idx) >= 0;
          return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-sd-dow="' + idx + '" data-pm-sd-id="' + esc(it.id) + '">' + lbl + '</button>';
        }).join('');
        const prepChips = DEADLINE_PREP_PRESETS.map(function (m) {
          const active = Number(it.prepMinutes) === m;
          return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-sd-prep="' + m + '" data-pm-sd-id="' + esc(it.id) + '">' + (m === 0 ? 'なし' : (m + '分')) + '</button>';
        }).join('');
        const offsetChips = DEADLINE_OFFSET_PRESETS.map(function (m) {
          const active = (it.offsetsMinutes || []).indexOf(m) >= 0;
          return '<button type="button" class="pm-notify-chip' + (active ? ' is-active' : '') + '" data-pm-sd-offset="' + m + '" data-pm-sd-id="' + esc(it.id) + '">' + (m === 0 ? 'ちょうど' : (m + '分前')) + '</button>';
        }).join('');
        const colorSwatches = DEADLINE_COLOR_PRESETS.map(function (hex) {
          const active = String(it.color || '').toLowerCase() === hex;
          return '<button type="button" class="pm-sd-swatch' + (active ? ' is-active' : '') + '" style="background:' + hex + ';" data-pm-sd-color="' + hex + '" data-pm-sd-id="' + esc(it.id) + '" title="' + hex + '"></button>';
        }).join('');
        const quickCrops = cropCands.slice(0, 8).map(function (c) {
          return '<button type="button" class="pm-sd-cand-chip' + (it.cropName === c ? ' is-active' : '') + '" data-pm-sd-pick-crop="' + esc(c) + '" data-pm-sd-id="' + esc(it.id) + '">' + esc(c) + '</button>';
        }).join('');
        const quickDests = destCands.slice(0, 8).map(function (d) {
          return '<button type="button" class="pm-sd-cand-chip' + (it.destination === d ? ' is-active' : '') + '" data-pm-sd-pick-dest="' + esc(d) + '" data-pm-sd-id="' + esc(it.id) + '">' + esc(d) + '</button>';
        }).join('');
        const mq = String(state.memberSearch || '').trim().toLowerCase();
        const filteredMembers = members.filter(function (m) {
          if (!mq) return true;
          return (String(m.displayName || '') + ' ' + String(m.department || '') + ' ' + String(m.email || '')).toLowerCase().indexOf(mq) >= 0;
        });

        const expanded = isDeadlineExpanded(it.id);
        const firePreview = fireTimes.length ? fireTimes.slice(0, 3).join(' / ') : '通知なし';
        return (
          '<div class="pm-notify-rem-card pm-sd-card' + (it.enabled ? '' : ' is-disabled') + (expanded ? ' is-open' : '') + '" data-pm-sd-card data-pm-sd-id="' + esc(it.id) + '" style="border-left:4px solid ' + esc(it.color) + ';">' +
          '  <div class="pm-notify-rem-head">' +
          '    <label class="pm-notify-switch">' +
          '      <input type="checkbox" data-pm-sd-field="enabled" data-pm-sd-id="' + esc(it.id) + '"' + (it.enabled ? ' checked' : '') + '>' +
          '    </label>' +
          '    <button type="button" class="pm-notify-rem-summary" data-pm-sd-toggle data-pm-sd-id="' + esc(it.id) + '">' +
          '      <span class="pm-notify-rem-summary-title"><span class="pm-sd-dot" style="background:' + esc(it.color) + ';"></span> ' + esc(it.deadlineTime) + ' ｜ ' + esc(enriched.displayLabel) + '</span>' +
          '      <span class="pm-notify-rem-summary-meta">' + esc(formatDaysSummary(it.daysOfWeek)) + (it.notifyEnabled ? (' ／ ' + esc(firePreview)) : ' ／ 通知OFF') + '</span>' +
          '    </button>' +
          '    <div class="pm-notify-rem-actions">' +
          '      <button type="button" class="pm-notify-btn is-sm" data-pm-sd-test data-pm-sd-id="' + esc(it.id) + '">試し通知</button>' +
          '      <button type="button" class="pm-notify-btn is-sm" data-pm-sd-dup data-pm-sd-id="' + esc(it.id) + '">複製</button>' +
          '      <button type="button" class="pm-notify-btn is-danger is-sm" data-pm-sd-del data-pm-sd-id="' + esc(it.id) + '">削除</button>' +
          '    </div>' +
          '  </div>' +
          '  <div class="pm-notify-rem-editor"' + (expanded ? '' : ' hidden') + '>' +
          '  <div class="pm-sd-field-grid">' +
          '    <div>' +
          '      <label class="pm-notify-label">作物名（空欄＝全作物）</label>' +
          '      <input type="text" list="pmSdCropDatalist" class="pm-notify-input" data-pm-sd-field="cropName" data-pm-sd-id="' + esc(it.id) + '" maxlength="60" value="' + esc(it.cropName) + '" placeholder="例: ブロッコリー（空欄=全作物）">' +
          (quickCrops ? '<div class="pm-sd-cand-row">' + quickCrops + '</div>' : '') +
          '    </div>' +
          '    <div>' +
          '      <label class="pm-notify-label">出荷先（空欄＝全出荷先）</label>' +
          '      <input type="text" list="pmSdDestDatalist" class="pm-notify-input" data-pm-sd-field="destination" data-pm-sd-id="' + esc(it.id) + '" maxlength="80" value="' + esc(it.destination) + '" placeholder="例: すきとく市（空欄=全出荷先）">' +
          (quickDests ? '<div class="pm-sd-cand-row">' + quickDests + '</div>' : '') +
          '    </div>' +
          '    <div>' +
          '      <label class="pm-notify-label">締切時刻</label>' +
          '      <input type="time" class="pm-notify-input" data-pm-sd-field="deadlineTime" data-pm-sd-id="' + esc(it.id) + '" value="' + esc(it.deadlineTime) + '">' +
          '    </div>' +
          '  </div>' +
          '  <div style="margin-top:8px;">' +
          '    <div class="pm-notify-label">準備・荷造り目安（予定組み込み時の逆算枠）' + (it.prepMinutes > 0 ? (' <span class="pm-sd-prep-preview">→ 準備目安 ' + esc(enriched.prepStartTime) + '〜' + esc(it.deadlineTime) + '</span>') : '') + '</div>' +
          '    <div class="pm-notify-chips">' + prepChips + '</div>' +
          '  </div>' +
          '  <div style="margin-top:8px;">' +
          '    <div class="pm-notify-label" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">' +
          '      <span>対象曜日</span>' +
          '      <span style="display:flex; gap:4px;">' +
          '        <button type="button" class="pm-sd-cand-chip" data-pm-sd-dow-preset="all" data-pm-sd-id="' + esc(it.id) + '">毎日</button>' +
          '        <button type="button" class="pm-sd-cand-chip" data-pm-sd-dow-preset="mon_sat" data-pm-sd-id="' + esc(it.id) + '">月〜土</button>' +
          '        <button type="button" class="pm-sd-cand-chip" data-pm-sd-dow-preset="weekday" data-pm-sd-id="' + esc(it.id) + '">平日</button>' +
          '      </span>' +
          '    </div>' +
          '    <div class="pm-notify-chips">' + dowChips + '</div>' +
          '  </div>' +
          '  <div class="pm-sd-color-note-row">' +
          '    <div>' +
          '      <div class="pm-notify-label">予定表のライン色</div>' +
          '      <div class="pm-sd-swatch-row">' + colorSwatches + '</div>' +
          '    </div>' +
          '    <div style="flex:1; min-width:180px;">' +
          '      <label class="pm-notify-label">メモ・注意点（集荷場所・ラベル締切など）</label>' +
          '      <input type="text" class="pm-notify-input" data-pm-sd-field="note" data-pm-sd-id="' + esc(it.id) + '" maxlength="200" value="' + esc(it.note) + '" placeholder="例: 当日出しラベル発行14時まで">' +
          '    </div>' +
          '  </div>' +
          '  <div class="pm-notify-subbox" style="margin-top:10px;">' +
          '    <label class="pm-notify-switch" style="margin-bottom:6px;">' +
          '      <input type="checkbox" data-pm-sd-field="notifyEnabled" data-pm-sd-id="' + esc(it.id) + '"' + (it.notifyEnabled ? ' checked' : '') + '>' +
          '      <span>🔔 締切前に通知する</span>' +
          '    </label>' +
          (it.notifyEnabled
            ? (
              '    <div class="pm-notify-label">何分前に通知するか（複数選択可・最大6個）</div>' +
              '    <div class="pm-notify-chips">' + offsetChips + '</div>' +
              '    <div class="pm-notify-fire-preview">⏰ 通知予定: ' + fireTimes.map(function (t) { return '<span class="pm-notify-fire-pill">' + esc(t) + '</span>'; }).join(' ') + '</div>' +
              '    <div class="pm-notify-label" style="margin-top:8px;">通知方法 ＆ 音</div>' +
              '    <div class="pm-notify-chips">' +
              '      <label class="pm-notify-chip' + (ch.inApp ? ' is-active' : '') + '"><input type="checkbox" style="display:none;" data-pm-sd-field="chInApp" data-pm-sd-id="' + esc(it.id) + '"' + (ch.inApp ? ' checked' : '') + '> 🔔 アプリ内</label>' +
              '      <label class="pm-notify-chip' + (ch.email ? ' is-active' : '') + '"><input type="checkbox" style="display:none;" data-pm-sd-field="chEmail" data-pm-sd-id="' + esc(it.id) + '"' + (ch.email ? ' checked' : '') + '> 📧 メール</label>' +
              '      <label class="pm-notify-chip' + (ch.webPush ? ' is-active' : '') + '"><input type="checkbox" style="display:none;" data-pm-sd-field="chPush" data-pm-sd-id="' + esc(it.id) + '"' + (ch.webPush ? ' checked' : '') + '> Push</label>' +
              '      <label class="pm-notify-chip' + (it.sound !== false ? ' is-active' : '') + '"><input type="checkbox" style="display:none;" data-pm-sd-field="sound" data-pm-sd-id="' + esc(it.id) + '"' + (it.sound !== false ? ' checked' : '') + '> 🔊 音</label>' +
              '    </div>' +
              '    <div class="pm-notify-label" style="margin-top:8px;">送信先</div>' +
              '    <div class="pm-notify-chips">' +
              '      <button type="button" class="pm-notify-chip' + (rcpt.mode === 'all' ? ' is-active' : '') + '" data-pm-sd-rcpt-mode="all" data-pm-sd-id="' + esc(it.id) + '">👥 全員</button>' +
              '      <button type="button" class="pm-notify-chip' + (rcpt.mode === 'admins' ? ' is-active' : '') + '" data-pm-sd-rcpt-mode="admins" data-pm-sd-id="' + esc(it.id) + '">🛡️ 管理者のみ</button>' +
              '      <button type="button" class="pm-notify-chip' + (rcpt.mode === 'selected' ? ' is-active' : '') + '" data-pm-sd-rcpt-mode="selected" data-pm-sd-id="' + esc(it.id) + '">✅ メンバー選択 (' + (rcpt.memberIds || []).length + '人)</button>' +
              '    </div>' +
              (rcpt.mode === 'selected'
                ? (
                  '<div style="margin-top:6px;">' +
                  '  <input type="text" class="pm-notify-input" data-pm-member-search value="' + esc(state.memberSearch) + '" placeholder="🔍 名前・部署で絞り込み..." style="margin-bottom:6px; font-size:13px;">' +
                  '  <div class="pm-notify-member-list">' +
                  (filteredMembers.length
                    ? filteredMembers.map(function (m) {
                      const checked = (rcpt.memberIds || []).indexOf(m.id) >= 0;
                      return (
                        '<label class="pm-notify-member-row">' +
                        '  <span style="display:flex; align-items:center; gap:8px; min-width:0;">' +
                        '    <input type="checkbox" data-pm-sd-member-id="' + esc(m.id) + '" data-pm-sd-id="' + esc(it.id) + '"' + (checked ? ' checked' : '') + '>' +
                        '    <span style="font-weight:700;">' + esc(m.displayName) + '</span>' +
                        '    <span class="pm-notify-mini-tag">' + esc(getRoleBadgeLabel(m.role)) + '</span>' +
                        '  </span>' +
                        '  <span class="pm-notify-member-meta">' +
                        (Number(m.pushDeviceCount || 0) > 0 ? '<span class="pm-notify-mini-tag is-ok">📱 Push ' + m.pushDeviceCount + '台</span>' : '<span class="pm-notify-mini-tag">Push未登録</span>') +
                        '  </span>' +
                        '</label>'
                      );
                    }).join('')
                    : '<div class="pm-notify-note" style="padding:10px; text-align:center;">該当なし</div>') +
                  '  </div>' +
                  '</div>'
                )
                : '') +
              '    <div style="margin-top:6px;">' +
              '      <label class="pm-notify-label">追加メールアドレス（任意・カンマ/改行区切り）</label>' +
              '      <textarea class="pm-notify-textarea" rows="1" data-pm-sd-field="extraEmails" data-pm-sd-id="' + esc(it.id) + '" placeholder="example@farm.jp">' + esc((rcpt.extraEmails || []).join(', ')) + '</textarea>' +
              '    </div>'
            )
            : '<div class="pm-notify-note">※ 通知はOFFですが、予定表・作業割振の締切ラインには引き続き表示されます。</div>') +
          '  </div>' +
          '  </div>' +
          '</div>'
        );
      }).join('')
      : '<div class="pm-notify-subbox pm-notify-note" style="text-align:center; padding:18px;">' +
        (q ? '検索条件に一致する出荷締切はありません。' : '出荷締切はまだ登録されていません。<br>上の「＋ 新規締切を追加」や便プリセットから登録すると、通知と予定表ラインに自動反映されます。') +
        '</div>';

    return (
      '<div class="pm-notify-card">' +
      '  <div class="pm-notify-card-head"><div><div class="pm-notify-card-title">出荷締切</div><div class="pm-notify-note">締切は通知と予定表の両方に反映されます。行を押すと詳細を編集できます。</div></div></div>' +
      '  <div class="pm-notify-subbox" style="margin-bottom:12px;">' +
      '    <div class="pm-notify-label" style="margin-bottom:6px;">📅 本日（' + esc(formatShortDateJa(jstNow.ymd)) + '）の出荷締切</div>' +
      todaySummaryHtml +
      '  </div>' +
      '  <div class="pm-notify-preset-bar">' +
      '    <button type="button" class="pm-notify-btn is-sm is-primary" data-pm-sd-add="custom">＋ 新規締切を追加</button>' +
      '    <button type="button" class="pm-notify-btn is-sm" data-pm-sd-add="morning">🌅 午前便 11:00</button>' +
      '    <button type="button" class="pm-notify-btn is-sm" data-pm-sd-add="noon">🌤️ 昼便 14:00</button>' +
      '    <button type="button" class="pm-notify-btn is-sm" data-pm-sd-add="evening">🌆 夕方便 17:00</button>' +
      '  </div>' +
      (draftList.length > 2
        ? '<div style="margin-bottom:10px;"><input type="search" class="pm-notify-input" data-pm-sd-filter value="' + esc(state.sdFilterQuery) + '" placeholder="🔍 作物名・出荷先・時刻・メモで絞り込み..."></div>'
        : '') +
      cropDatalist + destDatalist +
      '  <div class="pm-notify-rem-list">' + cardsHtml + '</div>' +
      statusBoxHtml +
      '</div>'
    );
  }

  function findReminderByScopeAndId(scope, remId) {
    const list = scope === 'personal'
      ? (state.personalDraft && state.personalDraft.reminders)
      : (state.draft && state.draft.reminders);
    if (!Array.isArray(list)) return null;
    return list.find(function (r) { return r && r.id === remId; }) || null;
  }

  function syncFoldStateFromDom(root) {
    if (!root) return;
    ensureExpandedMaps();
    root.querySelectorAll('details[data-pm-fold]').forEach(function (el) {
      const key = el.getAttribute('data-pm-fold');
      if (key) state.expandedFolds[key] = Boolean(el.open);
    });
  }

  function syncDraftFromDom(root) {
    if (!state.draft || !root) return;
    syncFoldStateFromDom(root);
    const tab = state.activeRuleKey;

    if (tab === 'personal_prefs') {
      const ps = ensurePersonalDraft(state.personalDraft);
      const elSnd = root.querySelector('#pmPersonalSound');
      if (elSnd) ps.soundEnabled = elSnd.checked;
      const elBn = root.querySelector('#pmPersonalBrowserNotif');
      if (elBn) ps.browserNotifEnabled = elBn.checked;
      const elMute = root.querySelector('#pmPersonalMuteOrg');
      if (elMute) ps.muteOrgReminders = elMute.checked;
      const activePresetBtn = root.querySelector('[data-pm-sound-preset].is-active');
      if (activePresetBtn) ps.soundPreset = normalizeSoundPreset(activePresetBtn.getAttribute('data-pm-sound-preset'));
      else ps.soundPreset = normalizeSoundPreset(ps.soundPreset);
      return;
    }

    if (tab === 'device_status') {
      return;
    }

    if (tab === 'personal_reminders') {
      syncReminderCardsFromDom(root, 'personal');
      return;
    }

    if (tab === 'org_reminders') {
      syncReminderCardsFromDom(root, 'org');
      return;
    }

    if (tab === 'shipping_deadlines') {
      syncShippingDeadlineCardsFromDom(root);
      return;
    }

    if (tab === 'broadcast') {
      const bc = state.broadcastDraft || (state.broadcastDraft = buildDefaultBroadcastDraft());
      const elT = root.querySelector('#pmBcTitle');
      if (elT) bc.title = String(elT.value || '');
      const elB = root.querySelector('#pmBcBody');
      if (elB) bc.body = String(elB.value || '');
      const elC = root.querySelector('#pmBcCategory');
      if (elC) bc.category = String(elC.value || 'shipping');
      const elIn = root.querySelector('#pmBcChInApp');
      if (elIn) bc.channels.inApp = elIn.checked;
      const elEm = root.querySelector('#pmBcChEmail');
      if (elEm) bc.channels.email = elEm.checked;
      const elPu = root.querySelector('#pmBcChPush');
      if (elPu) bc.channels.webPush = elPu.checked;
      const elEx = root.querySelector('#pmBcExtraEmails');
      if (elEx) {
        bc.recipients.extraEmails = String(elEx.value || '')
          .split(/[\s,、;\n]+/)
          .map(function (s) { return s.trim(); })
          .filter(isEmail);
      }
      return;
    }

    const rule = getActiveDraftRule();
    const elEnabled = root.querySelector('#pmRuleEnabled');
    if (elEnabled) rule.enabled = elEnabled.checked;

    if (tab === 'house_ventilation') {
      const elOpen = root.querySelector('#pmHvOpenTemp');
      if (elOpen && elOpen.value !== '' && isFinite(Number(elOpen.value))) {
        rule.condition.openTempC = Math.max(-20, Math.min(50, round1(Number(elOpen.value))));
      }
      const elClose = root.querySelector('#pmHvCloseTemp');
      if (elClose && elClose.value !== '' && isFinite(Number(elClose.value))) {
        rule.condition.closeTempC = Math.max(-20, Math.min(50, round1(Number(elClose.value))));
      }
      const elSustain = root.querySelector('#pmHvSustainMin');
      if (elSustain && isFinite(Number(elSustain.value))) {
        rule.condition.sustainMinutes = Math.max(0, Math.min(180, Math.round(Number(elSustain.value))));
      }
      const elCooldown = root.querySelector('#pmHvCooldownMin');
      if (elCooldown && isFinite(Number(elCooldown.value))) {
        rule.condition.cooldownMinutes = Math.max(30, Math.min(720, Math.round(Number(elCooldown.value))));
      }
      const elFcEn = root.querySelector('#pmHvForecastEnabled');
      if (elFcEn) rule.condition.forecastEnabled = elFcEn.checked;
      const elFcLead = root.querySelector('#pmHvForecastLeadMin');
      if (elFcLead && isFinite(Number(elFcLead.value))) {
        rule.condition.forecastLeadMinutes = Math.max(15, Math.min(180, Math.round(Number(elFcLead.value))));
      }
      const elFcMargin = root.querySelector('#pmHvForecastMarginC');
      if (elFcMargin && elFcMargin.value !== '' && isFinite(Number(elFcMargin.value))) {
        rule.condition.forecastMarginC = Math.max(0, Math.min(10, round1(Number(elFcMargin.value))));
      }
      const elStartH = root.querySelector('#pmHvStartHour');
      if (elStartH && isFinite(Number(elStartH.value))) {
        rule.schedule.activeStartHour = Math.max(0, Math.min(23, Math.round(Number(elStartH.value))));
      }
      const elEndH = root.querySelector('#pmHvEndHour');
      if (elEndH && isFinite(Number(elEndH.value))) {
        rule.schedule.activeEndHour = Math.max(0, Math.min(23, Math.round(Number(elEndH.value))));
      }
      const elIntv = root.querySelector('#pmHvCheckInterval');
      if (elIntv && isFinite(Number(elIntv.value))) {
        const iv = Number(elIntv.value);
        rule.schedule.checkIntervalMinutes = (iv === 30 || iv === 60) ? iv : 15;
      }
    } else if (tab === 'market_price_surge') {
      const elReg = root.querySelector('#pmMsMarketRegion');
      if (elReg) rule.condition.marketRegion = String(elReg.value || 'auto');
      const elRise = root.querySelector('#pmMsMinRisePct');
      if (elRise && elRise.value !== '' && isFinite(Number(elRise.value))) {
        rule.condition.minRisePct = Math.max(3, Math.min(50, Math.round(Number(elRise.value))));
      }
      const elCd = root.querySelector('#pmMsCooldownHours');
      if (elCd && isFinite(Number(elCd.value))) {
        rule.condition.cooldownHours = Number(elCd.value);
      }
      const elReqW = root.querySelector('#pmMsRequireWeather');
      if (elReqW) rule.condition.requireWeatherFactor = elReqW.checked;
      const elCustom = root.querySelector('#pmMsCustomCrop');
      if (elCustom) state.customCropInput = String(elCustom.value || '');
    } else if (tab === 'find_hub_sudden_move') {
      // 判定条件は固定
    } else if (tab === 'photo_anomaly_alert') {
      const elProb = root.querySelector('#pmPaMinProb');
      if (elProb && isFinite(Number(elProb.value))) {
        rule.condition.minProbability = Math.max(0.5, Math.min(0.95, Number(elProb.value)));
      }
      const elSev = root.querySelector('#pmPaMinSeverity');
      if (elSev && isFinite(Number(elSev.value))) {
        rule.condition.minSeverity = Math.max(2, Math.min(5, Math.round(Number(elSev.value))));
      }
    } else if (tab === 'growth_alert') {
      const elEdit = root.querySelector('#pmGaNotifyOnEdit');
      if (elEdit) rule.condition.notifyOnEdit = elEdit.checked;
    } else if (tab === 'daily_morning_brief') {
      const elO = root.querySelector('#pmDmIncludeOverdue');
      if (elO) rule.condition.includeOverdue = elO.checked;
      const elM = root.querySelector('#pmDmIncludeMidWork');
      if (elM) rule.condition.includeMidWork = elM.checked;
      const elOut = root.querySelector('#pmDmIncludeOutsource');
      if (elOut) rule.condition.includeOutsource = elOut.checked;
      const elSkip = root.querySelector('#pmDmSkipEmpty');
      if (elSkip) rule.condition.skipIfEmpty = elSkip.checked;
    } else if (tab === 'clock_out_missing') {
      const elU = root.querySelector('#pmCoUseShiftWorkEnd');
      if (elU) rule.condition.useShiftWorkEnd = elU.checked;
      const elG = root.querySelector('#pmCoGraceMinutes');
      if (elG && isFinite(Number(elG.value))) rule.condition.graceMinutes = Math.max(0, Math.min(180, Math.round(Number(elG.value))));
      const elS = root.querySelector('#pmCoNotifySelf');
      if (elS) rule.condition.notifySelf = elS.checked;
      const elM = root.querySelector('#pmCoNotifyManagers');
      if (elM) rule.condition.notifyManagers = elM.checked;
      const elR = root.querySelector('#pmCoRespectShiftExclude');
      if (elR) rule.condition.respectShiftExclude = elR.checked;
    } else if (tab === 'attendance_missing') {
      const elS = root.querySelector('#pmAmNotifySelf');
      if (elS) rule.condition.notifySelf = elS.checked;
      const elM = root.querySelector('#pmAmNotifyManagers');
      if (elM) rule.condition.notifyManagers = elM.checked;
      const elR = root.querySelector('#pmAmRespectShiftExclude');
      if (elR) rule.condition.respectShiftExclude = elR.checked;
    } else if (tab === 'daily_evening_summary') {
      const elG = root.querySelector('#pmDeIncludeGrowth');
      if (elG) rule.condition.includeGrowthAlerts = elG.checked;
      const elP = root.querySelector('#pmDeIncludeInProgress');
      if (elP) rule.condition.includeInProgress = elP.checked;
      const elT = root.querySelector('#pmDeIncludeTomorrow');
      if (elT) rule.condition.includeTomorrowPreview = elT.checked;
      const elSkip = root.querySelector('#pmDeSkipEmpty');
      if (elSkip) rule.condition.skipIfEmpty = elSkip.checked;
    } else {
      const elRain = root.querySelector('#pmRuleMinRain');
      if (elRain && isFinite(Number(elRain.value))) rule.condition.minRainMm = Math.max(0, Math.min(500, Number(elRain.value)));
      const elProb = root.querySelector('#pmRuleMinProb');
      if (elProb && isFinite(Number(elProb.value))) rule.condition.minProbPct = Math.max(0, Math.min(100, Math.round(Number(elProb.value))));
      const elDay = root.querySelector('#pmRuleDayOffset');
      if (elDay && isFinite(Number(elDay.value))) rule.condition.dayOffset = Number(elDay.value);
    }

    const elInApp = root.querySelector('#pmChInApp');
    if (elInApp) rule.channels.inApp = elInApp.checked;
    const elEmail = root.querySelector('#pmChEmail');
    if (elEmail) rule.channels.email = elEmail.checked;
    const elPush = root.querySelector('#pmChPush');
    if (elPush) rule.channels.webPush = elPush.checked;

    const elExtra = root.querySelector('#pmExtraEmails');
    if (elExtra) {
      rule.recipients.extraEmails = String(elExtra.value || '')
        .split(/[\s,、;\n]+/)
        .map(function (s) { return s.trim(); })
        .filter(isEmail);
    }

    const elFieldId = root.querySelector('#pmLocFieldId');
    if (elFieldId) state.draft.location.fieldId = String(elFieldId.value || '');
    const elLabel = root.querySelector('#pmLocLabel');
    if (elLabel) state.draft.location.label = String(elLabel.value || '').trim();
    const elLat = root.querySelector('#pmLocLat');
    if (elLat) state.draft.location.lat = elLat.value === '' ? null : Number(elLat.value);
    const elLng = root.querySelector('#pmLocLng');
    if (elLng) state.draft.location.lng = elLng.value === '' ? null : Number(elLng.value);
    const elSender = root.querySelector('#pmSenderName');
    if (elSender) state.draft.emailSenderName = String(elSender.value || '').trim() || '情熱MAP 通知';
  }

  function syncShippingDeadlineCardsFromDom(root) {
    const elFilter = root.querySelector('[data-pm-sd-filter]');
    if (elFilter) state.sdFilterQuery = String(elFilter.value || '');
    root.querySelectorAll('[data-pm-sd-card]').forEach(function (card) {
      const sdId = card.getAttribute('data-pm-sd-id');
      const it = findShippingDeadlineDraft(sdId);
      if (!it) return;
      if (!it.channels) it.channels = { inApp: true, email: false, webPush: true };
      if (!it.recipients) it.recipients = { mode: 'all', memberIds: [], extraEmails: [] };
      const elEn = card.querySelector('[data-pm-sd-field="enabled"]');
      if (elEn) it.enabled = elEn.checked;
      const elCrop = card.querySelector('[data-pm-sd-field="cropName"]');
      if (elCrop) it.cropName = String(elCrop.value || '').trim().slice(0, 60);
      const elDest = card.querySelector('[data-pm-sd-field="destination"]');
      if (elDest) it.destination = String(elDest.value || '').trim().slice(0, 80);
      const elTime = card.querySelector('[data-pm-sd-field="deadlineTime"]');
      if (elTime && elTime.value) it.deadlineTime = normalizeHHMMClient(elTime.value, it.deadlineTime);
      const elNote = card.querySelector('[data-pm-sd-field="note"]');
      if (elNote) it.note = String(elNote.value || '').trim().slice(0, 200);
      const elNotify = card.querySelector('[data-pm-sd-field="notifyEnabled"]');
      if (elNotify) it.notifyEnabled = elNotify.checked;
      const elIn = card.querySelector('[data-pm-sd-field="chInApp"]');
      if (elIn) it.channels.inApp = elIn.checked;
      const elEm = card.querySelector('[data-pm-sd-field="chEmail"]');
      if (elEm) it.channels.email = elEm.checked;
      const elPu = card.querySelector('[data-pm-sd-field="chPush"]');
      if (elPu) it.channels.webPush = elPu.checked;
      const elSnd = card.querySelector('[data-pm-sd-field="sound"]');
      if (elSnd) it.sound = elSnd.checked;
      const elEx = card.querySelector('[data-pm-sd-field="extraEmails"]');
      if (elEx) {
        it.recipients.extraEmails = String(elEx.value || '')
          .split(/[\s,、;\n]+/)
          .map(function (s) { return s.trim(); })
          .filter(isEmail);
      }
    });
  }

  function syncReminderCardsFromDom(root, scope) {
    root.querySelectorAll('[data-pm-rem-card][data-pm-rem-scope="' + scope + '"]').forEach(function (card) {
      const remId = card.getAttribute('data-pm-rem-id');
      const rem = findReminderByScopeAndId(scope, remId);
      if (!rem) return;
      if (!rem.channels) rem.channels = { inApp: true, email: false, webPush: true };
      const elEn = card.querySelector('[data-pm-rem-field="enabled"]');
      if (elEn) rem.enabled = elEn.checked;
      const elTitle = card.querySelector('[data-pm-rem-field="title"]');
      if (elTitle) rem.title = String(elTitle.value || '').trim();
      const elCat = card.querySelector('[data-pm-rem-field="category"]');
      if (elCat) rem.category = String(elCat.value || 'shipping');
      const elTime = card.querySelector('[data-pm-rem-field="targetTime"]');
      if (elTime && elTime.value) rem.targetTime = normalizeHHMMClient(elTime.value, rem.targetTime);
      const elMsg = card.querySelector('[data-pm-rem-field="message"]');
      if (elMsg) rem.message = String(elMsg.value || '');
      const elIn = card.querySelector('[data-pm-rem-field="chInApp"]');
      if (elIn) rem.channels.inApp = elIn.checked;
      const elEm = card.querySelector('[data-pm-rem-field="chEmail"]');
      if (elEm) rem.channels.email = elEm.checked;
      const elPu = card.querySelector('[data-pm-rem-field="chPush"]');
      if (elPu) rem.channels.webPush = elPu.checked;
      const elSnd = card.querySelector('[data-pm-rem-field="sound"]');
      if (elSnd) rem.sound = elSnd.checked;
      if (scope === 'org') {
        const elEx = card.querySelector('[data-pm-rem-field="extraEmails"]');
        if (elEx) {
          if (!rem.recipients) rem.recipients = { mode: 'all', memberIds: [], extraEmails: [] };
          rem.recipients.extraEmails = String(elEx.value || '')
            .split(/[\s,、;\n]+/)
            .map(function (s) { return s.trim(); })
            .filter(isEmail);
        }
      }
    });
  }

  function bindModalEvents(root) {
    const isAdmin = Boolean(state.config && state.config.isAdmin);

    root.querySelectorAll('[data-pm-rule-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const nextKey = btn.getAttribute('data-pm-rule-tab');
        if (!nextKey || nextKey === state.activeRuleKey) return;
        syncDraftFromDom(root);
        state.activeRuleKey = nextKey;
        state.statusBox = null;
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-nav-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const catKey = btn.getAttribute('data-pm-nav-cat');
        const groups = getNotifyNavGroups(isFindNotifyVisible_());
        const group = groups.filter(function (g) { return g.key === catKey; })[0];
        if (!group || !group.items.length) return;
        const nextKey = group.items[0].key;
        if (nextKey === state.activeRuleKey) return;
        syncDraftFromDom(root);
        state.activeRuleKey = nextKey;
        state.statusBox = null;
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-rem-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const scope = btn.getAttribute('data-pm-rem-scope');
        const remId = btn.getAttribute('data-pm-rem-id');
        syncDraftFromDom(root);
        setReminderExpanded(scope, remId, !isReminderExpanded(scope, remId));
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const sdId = btn.getAttribute('data-pm-sd-id');
        syncDraftFromDom(root);
        setDeadlineExpanded(sdId, !isDeadlineExpanded(sdId));
        renderModal();
      });
    });

    root.querySelectorAll('details[data-pm-fold]').forEach(function (el) {
      el.addEventListener('toggle', function () {
        const key = el.getAttribute('data-pm-fold');
        if (!key) return;
        ensureExpandedMaps();
        state.expandedFolds[key] = Boolean(el.open);
      });
    });

    root.querySelectorAll('input[data-pm-web-boot-toggle]').forEach(function (chk) {
      chk.addEventListener('change', function () {
        syncDraftFromDom(root);
        if (global.PassionMapChime && typeof global.PassionMapChime.setWebBootEnabled === 'function') {
          global.PassionMapChime.setWebBootEnabled(chk.checked);
        }
      });
    });

    const fcChk = root.querySelector('#pmHvForecastEnabled');
    if (fcChk) {
      fcChk.addEventListener('change', function () {
        syncDraftFromDom(root);
        renderModal();
      });
    }

    const enChk = root.querySelector('#pmRuleEnabled');
    if (enChk) {
      enChk.addEventListener('change', function () {
        syncDraftFromDom(root);
        renderModal();
      });
    }

    root.querySelectorAll('#pmChInApp, #pmChEmail, #pmChPush').forEach(function (chk) {
      chk.addEventListener('change', function () {
        syncDraftFromDom(root);
        renderModal();
      });
    });

    const searchInput = root.querySelector('[data-pm-member-search]');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        syncDraftFromDom(root);
        state.memberSearch = searchInput.value;
        renderModal();
        const again = root.querySelector('[data-pm-member-search]');
        if (again) {
          again.focus();
          again.setSelectionRange(again.value.length, again.value.length);
        }
      });
    }

    root.querySelectorAll('[data-pm-member-id]').forEach(function (chk) {
      chk.addEventListener('change', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const activeRule = getActiveDraftRule();
        const mid = chk.getAttribute('data-pm-member-id');
        const list = activeRule.recipients.memberIds;
        if (chk.checked && list.indexOf(mid) < 0) list.push(mid);
        if (!chk.checked) activeRule.recipients.memberIds = list.filter(function (x) { return x !== mid; });
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-time]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const activeRule = getActiveDraftRule();
        const slot = btn.getAttribute('data-pm-time');
        const times = activeRule.schedule.times;
        if (times.indexOf(slot) >= 0) {
          if (times.length <= 1) return;
          activeRule.schedule.times = times.filter(function (x) { return x !== slot; });
        } else {
          times.push(slot);
          times.sort();
        }
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-dow]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const activeRule = getActiveDraftRule();
        const dow = Number(btn.getAttribute('data-pm-dow'));
        const dows = activeRule.schedule.daysOfWeek;
        if (dows.indexOf(dow) >= 0) {
          if (dows.length <= 1) return;
          activeRule.schedule.daysOfWeek = dows.filter(function (x) { return x !== dow; });
        } else {
          dows.push(dow);
          dows.sort(function (a, b) { return a - b; });
        }
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-rcpt-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        getActiveDraftRule().recipients.mode = btn.getAttribute('data-pm-rcpt-mode');
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-loc-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        state.draft.location.mode = btn.getAttribute('data-pm-loc-mode');
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-act]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        syncDraftFromDom(root);
        handleModalAction(btn.getAttribute('data-pm-act'));
      });
    });

    root.querySelectorAll('[data-pm-sound-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        syncDraftFromDom(root);
        const ps = ensurePersonalDraft(state.personalDraft);
        ps.soundPreset = normalizeSoundPreset(btn.getAttribute('data-pm-sound-preset'));
        playNotificationChime('shipping', { preset: ps.soundPreset, force: true });
        renderModal();
      });
    });

    // AI写真異常検知：対象異常種別チップ・対象カテゴリチップ
    root.querySelectorAll('[data-pm-pa-issue]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const pa = getRuleByKey(state.draft, 'photo_anomaly_alert');
        const k = btn.getAttribute('data-pm-pa-issue');
        const list = Array.isArray(pa.condition.triggerKeys) ? pa.condition.triggerKeys.slice() : [];
        const idx = list.indexOf(k);
        if (idx >= 0) {
          if (list.length <= 1) return;
          list.splice(idx, 1);
        } else {
          list.push(k);
        }
        pa.condition.triggerKeys = list;
        renderModal();
      });
    });
    root.querySelectorAll('[data-pm-pa-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const pa = getRuleByKey(state.draft, 'photo_anomaly_alert');
        const k = btn.getAttribute('data-pm-pa-cat');
        const list = Array.isArray(pa.condition.categories) ? pa.condition.categories.slice() : [];
        const idx = list.indexOf(k);
        if (idx >= 0) {
          if (list.length <= 1) return;
          list.splice(idx, 1);
        } else {
          list.push(k);
        }
        pa.condition.categories = list;
        renderModal();
      });
    });

    // 生育チェック通知：対象チェック項目チップ
    root.querySelectorAll('[data-pm-ga-check]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const ga = getRuleByKey(state.draft, 'growth_alert');
        const k = btn.getAttribute('data-pm-ga-check');
        const list = Array.isArray(ga.condition.triggerKeys) ? ga.condition.triggerKeys.slice() : [];
        const idx = list.indexOf(k);
        if (idx >= 0) {
          if (list.length <= 1) return;
          list.splice(idx, 1);
        } else {
          list.push(k);
        }
        ga.condition.triggerKeys = list;
        renderModal();
      });
    });

    // 朝・夕方レポート：配信時刻チップ・自由時刻追加
    root.querySelectorAll('[data-pm-daily-time]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const activeRule = getActiveDraftRule();
        const t = btn.getAttribute('data-pm-daily-time');
        const times = Array.isArray(activeRule.schedule.times) ? activeRule.schedule.times.slice() : [];
        const idx = times.indexOf(t);
        const allowEmpty = activeRule.key === 'clock_out_missing' && activeRule.condition && activeRule.condition.useShiftWorkEnd !== false;
        if (idx >= 0) {
          if (times.length <= 1 && !allowEmpty) return;
          times.splice(idx, 1);
        } else {
          if (times.length >= 6) return;
          times.push(t);
          times.sort();
        }
        activeRule.schedule.times = times;
        renderModal();
      });
    });

    const coUseShiftEl = root.querySelector('#pmCoUseShiftWorkEnd');
    if (coUseShiftEl) {
      coUseShiftEl.addEventListener('change', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        renderModal();
      });
    }

    root.querySelectorAll('[data-pm-co-exclude-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const co = getRuleByKey(state.draft, 'clock_out_missing');
        if (!co.condition) co.condition = {};
        const mid = String(btn.getAttribute('data-pm-co-exclude-id') || '').trim();
        if (!mid) return;
        const list = Array.isArray(co.condition.excludeMemberIds) ? co.condition.excludeMemberIds.slice() : [];
        const idx = list.indexOf(mid);
        if (idx >= 0) list.splice(idx, 1);
        else list.push(mid);
        co.condition.excludeMemberIds = list;
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-am-exclude-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const am = getRuleByKey(state.draft, 'attendance_missing');
        if (!am.condition) am.condition = {};
        const mid = String(btn.getAttribute('data-pm-am-exclude-id') || '').trim();
        if (!mid) return;
        const list = Array.isArray(am.condition.excludeMemberIds) ? am.condition.excludeMemberIds.slice() : [];
        const idx = list.indexOf(mid);
        if (idx >= 0) list.splice(idx, 1);
        else list.push(mid);
        am.condition.excludeMemberIds = list;
        renderModal();
      });
    });

    const addDailyTimeBtn = root.querySelector('[data-pm-daily-add-time]');
    if (addDailyTimeBtn) {
      addDailyTimeBtn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const inp = root.querySelector('#pmDailyCustomTime');
        const norm = normalizeHHMMClient(inp ? inp.value : '', '');
        if (!norm) return;
        const activeRule = getActiveDraftRule();
        const times = Array.isArray(activeRule.schedule.times) ? activeRule.schedule.times.slice() : [];
        if (times.indexOf(norm) < 0 && times.length < 6) {
          times.push(norm);
          times.sort();
          activeRule.schedule.times = times;
        }
        renderModal();
      });
    }

    // ハウス換気アラート：対象ハウス圃場チップ・一括切替・検索
    const hvFieldSearchInput = root.querySelector('[data-pm-hv-field-search]');
    if (hvFieldSearchInput) {
      hvFieldSearchInput.addEventListener('input', function () {
        syncDraftFromDom(root);
        state.hvFieldSearch = hvFieldSearchInput.value;
        renderModal();
        const again = root.querySelector('[data-pm-hv-field-search]');
        if (again) {
          again.focus();
          again.setSelectionRange(again.value.length, again.value.length);
        }
      });
    }

    root.querySelectorAll('[data-pm-hv-field-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const hv = getRuleByKey(state.draft, 'house_ventilation');
        if (!hv.condition) hv.condition = {};
        const fid = String(btn.getAttribute('data-pm-hv-field-id') || '').trim();
        if (!fid) return;
        let list = Array.isArray(hv.condition.houseFieldIds) ? hv.condition.houseFieldIds.slice() : [];
        if (list.length === 0) {
          const allFields = (state.config && Array.isArray(state.config.fields)) ? state.config.fields : [];
          list = allFields.filter(isHouseFieldCandidate).map(function (f) { return String(f.id); });
        }
        const idx = list.indexOf(fid);
        if (idx >= 0) list.splice(idx, 1);
        else if (list.length < 40) list.push(fid);
        hv.condition.houseFieldIds = list;
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-hv-house-bulk]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const mode = btn.getAttribute('data-pm-hv-house-bulk');
        if (mode === 'auto') {
          const hv = getRuleByKey(state.draft, 'house_ventilation');
          if (!hv.condition) hv.condition = {};
          hv.condition.houseFieldIds = [];
        } else if (mode === 'toggle-all') {
          state.hvShowAllFields = !state.hvShowAllFields;
          if (!state.hvShowAllFields) state.hvFieldSearch = '';
        }
        renderModal();
      });
    });

    // 相場高騰アラート：作物チップ・一括選択・カスタム追加・上昇率クイック選択
    root.querySelectorAll('[data-pm-ms-crop]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const ms = getRuleByKey(state.draft, 'market_price_surge');
        const crop = btn.getAttribute('data-pm-ms-crop');
        const list = Array.isArray(ms.condition.crops) ? ms.condition.crops.slice() : [];
        const idx = list.indexOf(crop);
        if (idx >= 0) {
          list.splice(idx, 1);
        } else {
          if (list.length >= 30) {
            state.statusBox = { kind: 'error', html: '❌ 通知対象作物は最大30品目まで登録できます。' };
            renderModal();
            return;
          }
          list.push(crop);
        }
        ms.condition.crops = list;
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-ms-bulk]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const ms = getRuleByKey(state.draft, 'market_price_surge');
        const mode = btn.getAttribute('data-pm-ms-bulk');
        if (mode === 'all') {
          ms.condition.crops = MAJOR_MARKET_CROPS.slice();
        } else if (mode === 'clear') {
          ms.condition.crops = [];
        } else if (mode === 'farm') {
          const fc = (state.config && Array.isArray(state.config.farmCrops)) ? state.config.farmCrops : [];
          if (fc.length) ms.condition.crops = fc.slice(0, 30);
        }
        renderModal();
      });
    });

    function addCustomMarketCropFromInput() {
      if (!isAdmin) return;
      syncDraftFromDom(root);
      const val = String(state.customCropInput || '').trim().slice(0, 40);
      if (!val) return;
      const ms = getRuleByKey(state.draft, 'market_price_surge');
      const list = Array.isArray(ms.condition.crops) ? ms.condition.crops.slice() : [];
      if (list.indexOf(val) >= 0) {
        state.customCropInput = '';
        renderModal();
        return;
      }
      if (list.length >= 30) {
        state.statusBox = { kind: 'error', html: '❌ 通知対象作物は最大30品目まで登録できます。' };
        renderModal();
        return;
      }
      list.push(val);
      ms.condition.crops = list;
      state.customCropInput = '';
      renderModal();
    }

    const addCropBtn = root.querySelector('[data-pm-ms-add-crop]');
    if (addCropBtn) {
      addCropBtn.addEventListener('click', addCustomMarketCropFromInput);
    }
    const customCropEl = root.querySelector('#pmMsCustomCrop');
    if (customCropEl) {
      customCropEl.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          addCustomMarketCropFromInput();
        }
      });
    }

    root.querySelectorAll('[data-pm-ms-rise]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        syncDraftFromDom(root);
        const ms = getRuleByKey(state.draft, 'market_price_surge');
        ms.condition.minRisePct = Number(btn.getAttribute('data-pm-ms-rise')) || 10;
        renderModal();
      });
    });

    // リマインダー追加プリセット
    root.querySelectorAll('[data-pm-add-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const presetKey = btn.getAttribute('data-pm-add-preset');
        const scope = btn.getAttribute('data-pm-rem-scope');
        if (scope === 'org' && !isAdmin) return;
        syncDraftFromDom(root);
        const targetList = scope === 'personal'
          ? ensurePersonalDraft(state.personalDraft).reminders
          : (ensureDraftReminders(state.draft), state.draft.reminders);
        const limit = scope === 'personal' ? 20 : 30;
        if (targetList.length >= limit) {
          state.statusBox = { kind: 'error', html: '❌ 登録上限（' + limit + '件）に達しています。' };
          renderModal();
          return;
        }
        const added = buildReminderPreset(presetKey, scope === 'org');
        targetList.unshift(added);
        setReminderExpanded(scope === 'org' ? 'org' : 'personal', added.id, true);
        state.statusBox = null;
        renderModal();
      });
    });

    // リマインダー削除
    root.querySelectorAll('[data-pm-rem-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const scope = btn.getAttribute('data-pm-rem-scope');
        const remId = btn.getAttribute('data-pm-rem-id');
        if (scope === 'org' && !isAdmin) return;
        syncDraftFromDom(root);
        if (scope === 'personal') {
          state.personalDraft.reminders = state.personalDraft.reminders.filter(function (r) { return r.id !== remId; });
        } else {
          state.draft.reminders = state.draft.reminders.filter(function (r) { return r.id !== remId; });
        }
        renderModal();
      });
    });

    // リマインダー試し鳴らし
    root.querySelectorAll('[data-pm-rem-test]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const scope = btn.getAttribute('data-pm-rem-scope');
        const remId = btn.getAttribute('data-pm-rem-id');
        syncDraftFromDom(root);
        const rem = findReminderByScopeAndId(scope, remId);
        if (!rem) return;
        const firstOff = (Array.isArray(rem.offsetsMinutes) && rem.offsetsMinutes.length) ? rem.offsetsMinutes[0] : 30;
        const timingTxt = firstOff === 0 ? '時間になりました' : (firstOff + '分前');
        showReminderBanner({
          id: 'test_' + rem.id,
          kind: scope === 'personal' ? 'personal_reminder' : 'org_reminder',
          category: rem.category,
          isPersonal: scope === 'personal',
          title: '【テスト】' + (rem.title || 'リマインダー') + '（' + timingTxt + '・' + rem.targetTime + '）',
          message: rem.message || (rem.targetTime + ' の予定リマインダーテストです。'),
          targetTime: rem.targetTime,
          sourceLabel: scope === 'personal' ? '個人リマインダー' : '一斉リマインダー'
        });
        if (rem.sound !== false) playNotificationChime(rem.category);
      });
    });

    // リマインダー時刻・種別・トグル変更時にプレビュー再描画
    root.querySelectorAll('[data-pm-rem-field="enabled"], [data-pm-rem-field="category"], [data-pm-rem-field="targetTime"], [data-pm-rem-field="chInApp"], [data-pm-rem-field="chEmail"], [data-pm-rem-field="chPush"], [data-pm-rem-field="sound"]').forEach(function (el) {
      el.addEventListener('change', function () {
        syncDraftFromDom(root);
        renderModal();
      });
    });

    // リマインダー「何分前」チップ
    root.querySelectorAll('[data-pm-rem-offset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const scope = btn.getAttribute('data-pm-rem-scope');
        const remId = btn.getAttribute('data-pm-rem-id');
        if (scope === 'org' && !isAdmin) return;
        syncDraftFromDom(root);
        const rem = findReminderByScopeAndId(scope, remId);
        if (!rem) return;
        const val = Number(btn.getAttribute('data-pm-rem-offset'));
        const cur = Array.isArray(rem.offsetsMinutes) ? rem.offsetsMinutes.slice() : [];
        if (cur.indexOf(val) >= 0) {
          if (cur.length <= 1) return;
          rem.offsetsMinutes = cur.filter(function (x) { return x !== val; });
        } else {
          if (cur.length >= 6) return;
          cur.push(val);
          cur.sort(function (a, b) { return b - a; });
          rem.offsetsMinutes = cur;
        }
        renderModal();
      });
    });

    // リマインダー曜日チップ
    root.querySelectorAll('[data-pm-rem-dow]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const scope = btn.getAttribute('data-pm-rem-scope');
        const remId = btn.getAttribute('data-pm-rem-id');
        if (scope === 'org' && !isAdmin) return;
        syncDraftFromDom(root);
        const rem = findReminderByScopeAndId(scope, remId);
        if (!rem) return;
        const dow = Number(btn.getAttribute('data-pm-rem-dow'));
        const cur = Array.isArray(rem.daysOfWeek) ? rem.daysOfWeek.slice() : [];
        if (cur.indexOf(dow) >= 0) {
          if (cur.length <= 1) return;
          rem.daysOfWeek = cur.filter(function (x) { return x !== dow; });
        } else {
          cur.push(dow);
          cur.sort(function (a, b) { return a - b; });
          rem.daysOfWeek = cur;
        }
        renderModal();
      });
    });

    // 組織リマインダー送信先
    root.querySelectorAll('[data-pm-rem-rcpt-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!isAdmin) return;
        const remId = btn.getAttribute('data-pm-rem-id');
        syncDraftFromDom(root);
        const rem = findReminderByScopeAndId('org', remId);
        if (!rem) return;
        if (!rem.recipients) rem.recipients = { mode: 'all', memberIds: [], extraEmails: [] };
        rem.recipients.mode = btn.getAttribute('data-pm-rem-rcpt-mode');
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-rem-member-id]').forEach(function (chk) {
      chk.addEventListener('change', function () {
        if (!isAdmin) return;
        const remId = chk.getAttribute('data-pm-rem-id');
        const mid = chk.getAttribute('data-pm-rem-member-id');
        syncDraftFromDom(root);
        const rem = findReminderByScopeAndId('org', remId);
        if (!rem) return;
        if (!rem.recipients) rem.recipients = { mode: 'selected', memberIds: [], extraEmails: [] };
        const list = rem.recipients.memberIds;
        if (chk.checked && list.indexOf(mid) < 0) list.push(mid);
        if (!chk.checked) rem.recipients.memberIds = list.filter(function (x) { return x !== mid; });
        renderModal();
      });
    });

    // 出荷締切タブのイベント
    const sdFilterEl = root.querySelector('[data-pm-sd-filter]');
    if (sdFilterEl) {
      sdFilterEl.addEventListener('input', function () {
        syncDraftFromDom(root);
        state.sdFilterQuery = sdFilterEl.value;
        renderModal();
        const again = root.querySelector('[data-pm-sd-filter]');
        if (again) {
          again.focus();
          again.setSelectionRange(again.value.length, again.value.length);
        }
      });
    }

    root.querySelectorAll('[data-pm-sd-add]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        syncDraftFromDom(root);
        if (!Array.isArray(state.shippingDeadlinesDraft)) state.shippingDeadlinesDraft = [];
        if (state.shippingDeadlinesDraft.length >= 60) {
          state.statusBox = { kind: 'error', html: '❌ 登録上限（60件）に達しています。' };
          renderModal();
          return;
        }
        const addedSd = sdBuildPreset(btn.getAttribute('data-pm-sd-add'));
        state.shippingDeadlinesDraft.unshift(addedSd);
        setDeadlineExpanded(addedSd.id, true);
        state.statusBox = null;
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-pm-sd-id');
        syncDraftFromDom(root);
        state.shippingDeadlinesDraft = (state.shippingDeadlinesDraft || []).filter(function (x) { return x.id !== id; });
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-dup]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-pm-sd-id');
        syncDraftFromDom(root);
        const orig = findShippingDeadlineDraft(id);
        if (!orig || state.shippingDeadlinesDraft.length >= 60) return;
        const copy = cloneJson(orig);
        copy.id = sdNewId();
        const idx = state.shippingDeadlinesDraft.findIndex(function (x) { return x.id === id; });
        state.shippingDeadlinesDraft.splice(idx + 1, 0, copy);
        setDeadlineExpanded(copy.id, true);
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-test]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-pm-sd-id');
        syncDraftFromDom(root);
        const it = findShippingDeadlineDraft(id);
        if (!it) return;
        const en = sdEnrich(it);
        const firstOff = (Array.isArray(it.offsetsMinutes) && it.offsetsMinutes.length) ? it.offsetsMinutes[0] : 30;
        const timingTxt = firstOff === 0 ? '締切時刻' : ('あと' + firstOff + '分');
        showReminderBanner({
          id: 'test_sd_' + it.id,
          kind: 'org_reminder',
          category: 'shipping',
          isPersonal: false,
          title: '【テスト】🚚 出荷締切 ' + timingTxt + '｜' + en.displayLabel + '（' + it.deadlineTime + '）',
          message: (it.prepMinutes > 0 ? ('準備目安 ' + en.prepStartTime + '〜' + it.deadlineTime + ' ') : '') + (it.note || ''),
          targetTime: it.deadlineTime,
          sourceLabel: '出荷締切通知'
        });
        if (it.sound !== false) playNotificationChime('shipping');
      });
    });

    root.querySelectorAll('[data-pm-sd-field="enabled"], [data-pm-sd-field="deadlineTime"], [data-pm-sd-field="notifyEnabled"], [data-pm-sd-field="chInApp"], [data-pm-sd-field="chEmail"], [data-pm-sd-field="chPush"], [data-pm-sd-field="sound"]').forEach(function (el) {
      el.addEventListener('change', function () {
        syncDraftFromDom(root);
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-prep]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-pm-sd-id');
        syncDraftFromDom(root);
        const it = findShippingDeadlineDraft(id);
        if (!it) return;
        it.prepMinutes = Number(btn.getAttribute('data-pm-sd-prep')) || 0;
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-color]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-pm-sd-id');
        syncDraftFromDom(root);
        const it = findShippingDeadlineDraft(id);
        if (!it) return;
        it.color = btn.getAttribute('data-pm-sd-color') || '#e65100';
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-pick-crop]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-pm-sd-id');
        const val = btn.getAttribute('data-pm-sd-pick-crop') || '';
        syncDraftFromDom(root);
        const it = findShippingDeadlineDraft(id);
        if (!it) return;
        it.cropName = (it.cropName === val) ? '' : val;
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-pick-dest]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-pm-sd-id');
        const val = btn.getAttribute('data-pm-sd-pick-dest') || '';
        syncDraftFromDom(root);
        const it = findShippingDeadlineDraft(id);
        if (!it) return;
        it.destination = (it.destination === val) ? '' : val;
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-dow]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-pm-sd-id');
        syncDraftFromDom(root);
        const it = findShippingDeadlineDraft(id);
        if (!it) return;
        const dow = Number(btn.getAttribute('data-pm-sd-dow'));
        const cur = Array.isArray(it.daysOfWeek) ? it.daysOfWeek.slice() : [];
        if (cur.indexOf(dow) >= 0) {
          if (cur.length <= 1) return;
          it.daysOfWeek = cur.filter(function (x) { return x !== dow; });
        } else {
          cur.push(dow);
          cur.sort(function (a, b) { return a - b; });
          it.daysOfWeek = cur;
        }
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-dow-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-pm-sd-id');
        const preset = btn.getAttribute('data-pm-sd-dow-preset');
        syncDraftFromDom(root);
        const it = findShippingDeadlineDraft(id);
        if (!it) return;
        if (preset === 'all') it.daysOfWeek = [0, 1, 2, 3, 4, 5, 6];
        else if (preset === 'mon_sat') it.daysOfWeek = [1, 2, 3, 4, 5, 6];
        else if (preset === 'weekday') it.daysOfWeek = [1, 2, 3, 4, 5];
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-offset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-pm-sd-id');
        syncDraftFromDom(root);
        const it = findShippingDeadlineDraft(id);
        if (!it) return;
        const val = Number(btn.getAttribute('data-pm-sd-offset'));
        const cur = Array.isArray(it.offsetsMinutes) ? it.offsetsMinutes.slice() : [];
        if (cur.indexOf(val) >= 0) {
          if (cur.length <= 1) return;
          it.offsetsMinutes = cur.filter(function (x) { return x !== val; });
        } else {
          if (cur.length >= 6) return;
          cur.push(val);
          cur.sort(function (a, b) { return b - a; });
          it.offsetsMinutes = cur;
        }
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-rcpt-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-pm-sd-id');
        syncDraftFromDom(root);
        const it = findShippingDeadlineDraft(id);
        if (!it) return;
        if (!it.recipients) it.recipients = { mode: 'all', memberIds: [], extraEmails: [] };
        it.recipients.mode = btn.getAttribute('data-pm-sd-rcpt-mode');
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-sd-member-id]').forEach(function (chk) {
      chk.addEventListener('change', function () {
        const id = chk.getAttribute('data-pm-sd-id');
        const mid = chk.getAttribute('data-pm-sd-member-id');
        syncDraftFromDom(root);
        const it = findShippingDeadlineDraft(id);
        if (!it) return;
        if (!it.recipients) it.recipients = { mode: 'selected', memberIds: [], extraEmails: [] };
        const list = it.recipients.memberIds;
        if (chk.checked && list.indexOf(mid) < 0) list.push(mid);
        if (!chk.checked) it.recipients.memberIds = list.filter(function (x) { return x !== mid; });
        renderModal();
      });
    });

    // 即時一斉送信タブ
    root.querySelectorAll('[data-pm-bc-tpl]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const tpl = btn.getAttribute('data-pm-bc-tpl');
        syncDraftFromDom(root);
        const bc = state.broadcastDraft;
        if (tpl === 'shipping') {
          bc.category = 'shipping';
          bc.title = '出荷時間の変更連絡';
          bc.body = '本日の出荷時刻が変更になりました。準備状況を確認してください。';
        } else if (tpl === 'weather') {
          bc.category = 'work';
          bc.title = '悪天候による作業変更';
          bc.body = '天候悪化のため、作業予定を変更します。指示を確認してください。';
        } else {
          bc.category = 'meeting';
          bc.title = '全体連絡';
          bc.body = '';
        }
        renderModal();
      });
    });

    root.querySelectorAll('#pmBcChInApp, #pmBcChEmail, #pmBcChPush').forEach(function (chk) {
      chk.addEventListener('change', function () {
        syncDraftFromDom(root);
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-bc-rcpt-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        syncDraftFromDom(root);
        state.broadcastDraft.recipients.mode = btn.getAttribute('data-pm-bc-rcpt-mode');
        renderModal();
      });
    });

    root.querySelectorAll('[data-pm-bc-member-id]').forEach(function (chk) {
      chk.addEventListener('change', function () {
        const mid = chk.getAttribute('data-pm-bc-member-id');
        syncDraftFromDom(root);
        const list = state.broadcastDraft.recipients.memberIds;
        if (chk.checked && list.indexOf(mid) < 0) list.push(mid);
        if (!chk.checked) state.broadcastDraft.recipients.memberIds = list.filter(function (x) { return x !== mid; });
        renderModal();
      });
    });
  }

  async function handleModalAction(act) {
    if (act === 'test-sound') {
      const preset = state.personalDraft ? normalizeSoundPreset(state.personalDraft.soundPreset) : currentSoundPreset();
      playNotificationChime('shipping', { preset: preset, force: true });
      return;
    }

    if (act === 'preview-boot-splash') {
      if (global.PassionMapChime && typeof global.PassionMapChime.replayBootSplash === 'function') {
        global.PassionMapChime.replayBootSplash();
      }
      renderModal();
      return;
    }

    if (act === 'save-deadlines') {
      state.savingDeadlines = true;
      state.statusBox = null;
      renderModal();
      try {
        const items = sdNormalizeList(state.shippingDeadlinesDraft);
        const res = await callBridgeAction('shipDeadline_saveConfig', {
          items: items,
          userName: currentUserName()
        });
        const saved = sdNormalizeList((res && res.items) || items);
        state.shippingDeadlines = cloneJson(saved);
        state.shippingDeadlinesDraft = cloneJson(saved);
        state.sdLoaded = true;
        try {
          const cacheKey = await sdGetCacheKey();
          sessionStorage.setItem(cacheKey, JSON.stringify({
            at: Date.now(),
            items: saved,
            cropCandidates: state.sdCropCandidates,
            destinationCandidates: state.sdDestCandidates
          }));
        } catch (e) {}
        try {
          global.dispatchEvent(new CustomEvent('passionmap:shipping-deadlines-updated', { detail: { items: saved } }));
        } catch (e) {}
        state.statusBox = {
          kind: 'clear',
          html: '✅ 出荷締切設定を保存しました！（全' + saved.length + '件 / 有効' + saved.filter(function (x) { return x.enabled; }).length + '件）'
        };
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ 保存に失敗しました: ' + esc(err.message || err) };
      } finally {
        state.savingDeadlines = false;
        renderModal();
      }
      return;
    }

    if (act === 'save-personal') {
      state.savingPersonal = true;
      state.statusBox = null;
      renderModal();
      try {
        const ps = ensurePersonalDraft(state.personalDraft);
        const savedRes = await callBridgeAction('notifications_savePersonalConfig', {
          personalSettings: ps,
          memberId: state.config && state.config.currentMember && state.config.currentMember.id,
          userName: currentUserName()
        });
        const savedPs = ensurePersonalDraft((savedRes && savedRes.personalSettings) || ps);
        if (!savedRes || !savedRes.personalSettings || savedRes.personalSettings.soundPreset == null) {
          savedPs.soundPreset = ps.soundPreset;
        }
        state.personalDraft = cloneJson(savedPs);
        if (state.config) state.config.personalSettings = cloneJson(state.personalDraft);
        applyPersonalSoundPrefs(state.personalDraft);
        state.statusBox = { kind: 'clear', html: '✅ 個人通知設定を保存しました！' };
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ 個人設定の保存に失敗しました: ' + esc(err.message || err) };
      } finally {
        state.savingPersonal = false;
        renderModal();
      }
      return;
    }

    if (act === 'send-broadcast') {
      const bc = state.broadcastDraft || buildDefaultBroadcastDraft();
      const title = String(bc.title || '').trim();
      if (!title) {
        state.statusBox = { kind: 'error', html: '❌ 通知タイトルを入力してください。' };
        renderModal();
        return;
      }
      if (bc.recipients.mode === 'selected' && !bc.recipients.memberIds.length && !bc.recipients.extraEmails.length) {
        state.statusBox = { kind: 'error', html: '❌ 送信先メンバーまたは追加メールアドレスを1件以上指定してください。' };
        renderModal();
        return;
      }
      if (!confirm('「' + title + '」を今すぐ一斉送信しますか？')) return;
      state.busyAction = 'send-broadcast';
      state.statusBox = { kind: '', html: '一斉送信しています...' };
      renderModal();
      try {
        const r = await callBridgeAction('notifications_sendBroadcast', {
          title: title,
          body: String(bc.body || '').trim(),
          category: bc.category || 'shipping',
          channels: bc.channels,
          recipients: bc.recipients,
          userName: currentUserName()
        });
        state.config = await callBridgeAction('notifications_getConfig', {});
        syncRecentInAppDeliveries(state.config, true);
        state.broadcastDraft.title = '';
        state.broadcastDraft.body = '';
        state.statusBox = {
          kind: 'clear',
          html: '<strong>📣 一斉送信しました</strong>（対象 ' + esc(r.targetCount || 0) + '人）<br>' +
            '① アプリ内: ' + esc(r.inAppSent || 0) + '件 ／ ② メール: 成功 ' + esc(r.emailSent || 0) + '件（失敗 ' + esc(r.emailFailed || 0) + '件） ／ ③ Web Push: 成功 ' + esc(r.pushSent || 0) + '件（失敗 ' + esc(r.pushFailed || 0) + '件）'
        };
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ 一斉送信に失敗しました: ' + esc(err.message || err) + (String(err && err.message || '').indexOf('Edge') >= 0 ? '（※ Edge Function notifications-dispatch のデプロイが必要です）' : '') };
      } finally {
        state.busyAction = '';
        renderModal();
      }
      return;
    }

    if (act === 'use-map-center') {
      if (typeof map !== 'undefined' && map && typeof map.getCenter === 'function') {
        const c = map.getCenter();
        state.draft.location.lat = Math.round(c.lat() * 10000) / 10000;
        state.draft.location.lng = Math.round(c.lng() * 10000) / 10000;
        if (!state.draft.location.label) state.draft.location.label = '地図の中心地点';
        renderModal();
      } else {
        state.statusBox = { kind: 'error', html: '地図が初期化されていません。手動で緯度・経度を入力してください。' };
        renderModal();
      }
      return;
    }

    if (act === 'push-open-settings') {
      const bridge = getAndroidPushBridge();
      if (bridge && typeof bridge.openSystemNotificationSettings === 'function') {
        bridge.openSystemNotificationSettings();
      }
      return;
    }

    if (act === 'push-on') {
      state.busyAction = 'push-on';
      state.statusBox = { kind: '', html: 'プッシュ通知を登録しています...' };
      renderModal();
      try {
        const bridge = getAndroidPushBridge();
        if (bridge) {
          const res = await invokeAndroidPushAsync('requestPermissionAndGetToken', 30000);
          if (!res || !res.ok || !res.token) {
            throw new Error((res && res.message) || 'Android通知の許可またはトークン取得に失敗しました');
          }
          const st = readAndroidPushStatus() || {};
          const appId = String(res.appId || st.appId || (typeof bridge.getAppId === 'function' ? bridge.getAppId() : '') || 'com.jounetsumap.worker');
          await callBridgeAction('notifications_registerPush', {
            platform: 'android_fcm',
            fcmToken: String(res.token).trim(),
            appId: appId,
            deviceLabel: detectAndroidPushLabel({ appId: appId, deviceModel: st.deviceModel }),
            userAgent: navigator.userAgent || ''
          });
          try { localStorage.setItem('pmAndroidPushEnabled', '1'); } catch (e) {}
          state.config = await callBridgeAction('notifications_getConfig', {});
          await syncLocalPushState(state.config);
          state.statusBox = { kind: 'clear', html: '✅ この Android アプリで端末プッシュ通知を有効化しました！' };
        } else {
          const vapidKey = state.config && state.config.channelsStatus && state.config.channelsStatus.vapidPublicKey;
          if (!vapidKey) throw new Error('サーバーの VAPID 公開鍵が設定されていません');
          const perm = await Notification.requestPermission();
          if (perm !== 'granted') throw new Error('通知の許可が得られませんでした（状態: ' + perm + '）');
          const reg = await getActiveSwRegistration();
          if (!reg || !reg.pushManager) throw new Error('Service Worker が起動していません。画面を再読み込みしてお試しください');
          let sub = await reg.pushManager.getSubscription();
          if (!sub) {
            sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(vapidKey)
            });
          }
          await callBridgeAction('notifications_registerPush', {
            subscription: sub.toJSON(),
            deviceLabel: detectDeviceLabel(),
            userAgent: navigator.userAgent || ''
          });
          state.config = await callBridgeAction('notifications_getConfig', {});
          await syncLocalPushState(state.config);
          state.statusBox = { kind: 'clear', html: '✅ この端末で Web Push 通知を有効化しました！' };
        }
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ Push登録に失敗しました: ' + esc(err.message || err) };
      } finally {
        state.busyAction = '';
        renderModal();
      }
      return;
    }

    if (act === 'push-off') {
      state.busyAction = 'push-off';
      renderModal();
      try {
        const bridge = getAndroidPushBridge();
        if (bridge) {
          const st = readAndroidPushStatus() || {};
          const token = String(st.token || '').trim();
          const endpoint = state.localPushEndpoint || (token ? ('fcm:' + token) : '');
          await callBridgeAction('notifications_unregisterPush', { fcmToken: token, endpoint: endpoint });
          try { localStorage.removeItem('pmAndroidPushEnabled'); } catch (e) {}
          state.config = await callBridgeAction('notifications_getConfig', {});
          await syncLocalPushState(state.config);
          state.statusBox = { kind: '', html: '🔕 この Android アプリの端末プッシュ通知を解除しました。' };
        } else {
          const reg = await getActiveSwRegistration();
          const sub = reg && reg.pushManager ? await reg.pushManager.getSubscription() : null;
          const endpoint = sub ? sub.endpoint : state.localPushEndpoint;
          if (sub) await sub.unsubscribe().catch(function () {});
          await callBridgeAction('notifications_unregisterPush', { endpoint: endpoint });
          state.config = await callBridgeAction('notifications_getConfig', {});
          await syncLocalPushState(state.config);
          state.statusBox = { kind: '', html: '🔕 この端末の Web Push 通知を解除しました。' };
        }
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ Push解除に失敗しました: ' + esc(err.message || err) };
      } finally {
        state.busyAction = '';
        renderModal();
      }
      return;
    }

    if (act === 'check-now') {
      const ruleKey = state.activeRuleKey;
      const activeRule = getActiveDraftRule();
      state.busyAction = 'check-now';
      state.statusBox = {
        kind: '',
        html: ruleKey === 'house_ventilation'
          ? '外気温・予報を確認中...'
          : (ruleKey === 'market_price_surge'
            ? '市場データと主産地気象を分析中...'
            : (ruleKey === 'clock_out_missing'
              ? '本日の出勤・退勤打刻を確認中...'
              : (ruleKey === 'attendance_missing'
                ? '本日の出勤予定・打刻を確認中...'
                : ((ruleKey === 'daily_morning_brief' || ruleKey === 'daily_evening_summary')
                  ? '予定・作業実績を集計中...'
                  : '天気予報を確認中...'))))
      };
      renderModal();
      try {
        let res;
        if (state.config && state.config.edgeDeployed) {
          res = await callBridgeAction('notifications_checkNow', { dispatch: false, ruleKey: ruleKey, settings: state.draft });
        } else if (ruleKey === 'market_price_surge') {
          const ev = await evaluateMarketSurgeClientFallback(state.config, activeRule);
          res = { market: ev.market, evaluation: ev, matched: ev.matched };
        } else {
          const loc = resolveLocationClientSide(state.config, state.draft);
          if (!loc) throw new Error('判定地点（圃場または緯度・経度）が設定されていません');
          if (ruleKey === 'house_ventilation') {
            await ensureEnrichedFields(state.config);
            const targetHouses = resolveTargetHouseFields(state.config, activeRule);
            const hvLoc = resolveHouseVentLocationClientSide(state.config, state.draft, targetHouses) || loc;
            const hvData = await fetchHouseVentilationClient(hvLoc.lat, hvLoc.lng);
            const ev = evaluateHouseVentilationClient(hvData, activeRule.condition);
            res = { location: hvLoc, houses: serializeHouseSummaries(targetHouses), evaluation: ev, matched: ev.matched };
          } else {
            const f = await fetchOpenMeteoForecastClient(loc.lat, loc.lng, activeRule.condition.dayOffset);
            res = {
              location: loc,
              forecast: f,
              matched: f.rainMm >= activeRule.condition.minRainMm && f.probMax >= activeRule.condition.minProbPct
            };
          }
        }

        if (ruleKey === 'clock_out_missing') {
          const ev = res.evaluation || {};
          const list = Array.isArray(ev.openMembers) ? ev.openMembers : [];
          const namesHtml = list.length
            ? ('<br>未退勤: ' + list.map(function (m) {
              return esc(m.displayName) + '（出勤 ' + esc(m.clockInTime || '--:--') + ' / 予定 ' + esc(m.workEnd || '--:--') + (m.isPastWorkEnd ? '・経過済' : '') + '）';
            }).join('、'))
            : '';
          state.statusBox = {
            kind: res.matched ? 'warm' : 'clear',
            html:
              '<strong>' + (res.matched ? '🏠 未退勤のスタッフがいます' : '✅ 全員退勤済みです') + '</strong><br>' +
              '対象日: ' + esc(ev.dateLabel || '') + ' ／ 出勤済 <strong>' + esc(ev.clockedInCount || 0) + '</strong>名 ／ 退勤済 <strong>' + esc(ev.clockedOutCount || 0) + '</strong>名 ／ 未退勤 <strong>' + esc(list.length) + '</strong>名（既定退勤時刻 ' + esc(ev.defaultWorkEnd || '17:00') + '）' +
              namesHtml
          };
        } else if (ruleKey === 'attendance_missing') {
          const ev = res.evaluation || {};
          const list = Array.isArray(ev.missingMembers) ? ev.missingMembers : [];
          const namesHtml = list.length
            ? ('<br>未出勤: ' + list.map(function (m) {
              return esc(m.displayName) + '（' + esc(m.shiftLabel || '出勤予定') + (m.department ? ('・' + esc(m.department)) : '') + '）';
            }).join('、'))
            : '';
          state.statusBox = {
            kind: res.matched ? 'warm' : 'clear',
            html:
              '<strong>' + (res.matched ? '⏰ 未出勤のスタッフがいます' : '✅ 問題ありません') + '</strong><br>' +
              '対象日: ' + esc(ev.dateLabel || '') + ' ／ 出勤予定 <strong>' + esc(ev.scheduledCount || 0) + '</strong>名 ／ 出勤済 <strong>' + esc(ev.clockedInCount || 0) + '</strong>名 ／ 未出勤 <strong>' + esc(list.length) + '</strong>名' +
              (ev.usedPublishedShift ? '（確定シフト参照）' : '（出勤カレンダー参照）') +
              namesHtml
          };
        } else if (ruleKey === 'daily_morning_brief' || ruleKey === 'daily_evening_summary') {
          const ev = res.evaluation || {};
          const content = ev.content || {};
          state.statusBox = {
            kind: res.matched ? (ruleKey === 'daily_morning_brief' ? 'clear' : 'warm') : 'clear',
            html:
              '<strong>' + esc(content.title || 'レポートプレビュー') + '</strong><br>' +
              '<div style="white-space:pre-line; font-size:12px; margin-top:6px; line-height:1.45;">' + esc(content.inAppBody || ev.reasonText || '') + '</div>'
          };
        } else if (ruleKey === 'market_price_surge') {
          const ev = res.evaluation;
          state.statusBox = {
            kind: res.matched ? 'warm' : 'clear',
            html: renderMarketSurgeResultHtml(ev, (res.market && res.market.label) || '')
          };
        } else if (ruleKey === 'house_ventilation') {
          const ev = res.evaluation;
          const c = activeRule.condition;
          const kindBadge = ev.alertKind === 'open' ? '🪟 開ける基準に到達！'
            : (ev.alertKind === 'close' ? '🪟 閉める基準に到達！'
              : (ev.alertKind === 'pre_open' ? '🌤️ 開ける事前予報に一致！'
                : (ev.alertKind === 'pre_close' ? '🌆 閉める事前予報に一致！'
                  : '🌡️ 現在は基準外（待機中）')));
          const boxKind = (ev.alertKind === 'open' || ev.alertKind === 'pre_open') ? 'warm'
            : ((ev.alertKind === 'close' || ev.alertKind === 'pre_close') ? 'cool' : 'clear');
          const rangeText = (ev.forecastMaxC != null && ev.forecastMinC != null)
            ? ('<br>今後' + esc(c.forecastLeadMinutes) + '分の予想範囲: <strong>' + esc(ev.forecastMinC) + '℃ 〜 ' + esc(ev.forecastMaxC) + '℃</strong>')
            : '';
          const housesRes = Array.isArray(res.houses) ? res.houses : serializeHouseSummaries(resolveTargetHouseFields(state.config, activeRule));
          const housesLine = housesRes.length
            ? ('<br>対象ハウス: ' + housesRes.slice(0, 5).map(function (h) { return esc(formatHouseVentLabel(h)); }).join('、') + (housesRes.length > 5 ? (' ほか' + (housesRes.length - 5) + '棟') : ''))
            : '<br>対象ハウス: <em>（未検出：「ハウス／施設」条件の圃場を登録するか手動選択してください）</em>';
          state.statusBox = {
            kind: boxKind,
            html:
              '<strong>' + kindBadge + '</strong><br>' +
              '地点: ' + esc(res.location.label) + ' ／ 現在外気温: <strong>' + esc(ev.currentTempC) + '℃</strong>' +
              housesLine + '<br>' +
              '設定: 開ける ' + esc(c.openTempC) + '℃以上 / 閉める ' + esc(c.closeTempC) + '℃以下（継続 ' + esc(c.sustainMinutes) + '分）<br>' +
              esc(ev.reasonText) + rangeText
          };
        } else {
          const f = res.forecast;
          state.statusBox = {
            kind: res.matched ? 'rain' : 'clear',
            html:
              '<strong>' + (res.matched ? '☔ 通知基準に到達しています！' : '🌤️ 通知基準未満です') + '</strong><br>' +
              '対象日: ' + esc(f.dateLabel) + ' ／ 地点: ' + esc(res.location.label) + '<br>' +
              '予想降水量: <strong>' + esc(f.rainMm) + 'mm</strong>（基準: ' + esc(activeRule.condition.minRainMm) + 'mm以上） ／ 最大降水確率: <strong>' + esc(f.probMax) + '%</strong>' +
              (f.rainWindowText ? ('<br>降りそうな時間: ' + esc(formatRainWhenDetail(f.rainWindowText, f.peakHour, f.peakMmPerH, true))) : '')
          };
        }
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ 予報確認エラー: ' + esc(err.message || err) };
      } finally {
        state.busyAction = '';
        renderModal();
      }
      return;
    }

    if (act === 'send-test') {
      const ruleKey = state.activeRuleKey;
      state.busyAction = 'send-test';
      state.statusBox = { kind: '', html: 'あなた宛てにテスト通知を送信しています...' };
      renderModal();
      try {
        if (state.config && state.config.edgeDeployed) {
          const r = await callBridgeAction('notifications_sendTest', { channel: 'all', ruleKey: ruleKey });
          const lines = ['<strong>📤 テスト送信結果</strong>（' + esc(r.forecastSummary || '') + '）'];
          if (r.inApp) lines.push('・① アプリ内通知: ' + (r.inApp.ok ? '✅ 記録済' : '❌ 失敗'));
          if (r.email) lines.push('・② メール: ' + (r.email.ok ? ('✅ 送信済 (' + esc(r.email.to) + ')') : ('⚠️ ' + esc(r.email.message || '未送信'))));
          if (r.webPush) lines.push('・③ スマホPush: ' + (r.webPush.ok ? ('✅ 送信済 (' + r.webPush.sentCount + '台)') : ('⚠️ ' + esc(r.webPush.message || (r.webPush.errors || []).join(', ') || '未送信'))));
          state.statusBox = { kind: 'clear', html: lines.join('<br>') };
          state.config = await callBridgeAction('notifications_getConfig', {});
          syncRecentInAppDeliveries(state.config, true);
        } else {
          const testDate = getJstNowInfo().ymd;
          if (ruleKey === 'daily_morning_brief' || ruleKey === 'daily_evening_summary') {
          const ev = res.evaluation || {};
          const content = ev.content || {};
          state.statusBox = {
            kind: res.matched ? (ruleKey === 'daily_morning_brief' ? 'clear' : 'warm') : 'clear',
            html:
              '<strong>' + esc(content.title || 'レポートプレビュー') + '</strong><br>' +
              '<div style="white-space:pre-line; font-size:12px; margin-top:6px; line-height:1.45;">' + esc(content.inAppBody || ev.reasonText || '') + '</div>'
          };
        } else if (ruleKey === 'market_price_surge') {
            showMarketSurgeBanner({
              targetDate: testDate,
              dismissKey: '',
              title: '【テスト】📈 値上がり予測：キャベツ+14.5%・トマト+11.2%',
              detailLine: 'キャベツ 150→172円/kg・トマト 380→423円/kg',
              marketLabel: 'テスト表示'
            });
          } else if (ruleKey === 'photo_anomaly_alert') {
            showPhotoAnomalyBanner({
              targetDate: testDate,
              title: '【テスト】⚠️【AI写真異常検知】サンプル圃場：病害虫・病斑',
              matchedIssues: [{ key: 'pest_disease', label: '病害虫・病斑', icon: '🐛', probability: 0.88 }],
              severityScore: 3.8,
              uploaderName: currentUserName() || 'テストユーザー'
            });
          } else if (ruleKey === 'growth_alert') {
            showGrowthAlertBanner({
              targetDate: testDate,
              title: '【テスト】⚠️【生育アラート】サンプル圃場：トマト（桃太郎）',
              checkLabels: ['🧺 収穫可能', '🐛 虫発生'],
              hasUrgent: true,
              authorName: currentUserName() || 'テストユーザー',
              notes: '生育チェック通知のテスト表示です'
            });
          } else if (ruleKey === 'clock_out_missing') {
            showDailyReportBanner({
              reportKind: 'evening',
              title: '【テスト】🏠【退勤確認】まだ退勤打刻がありません',
              body: '退勤予定時刻を過ぎていますが出勤中のままになっています。退勤忘れの場合はアプリから退勤を押してください。'
            });
          } else if (ruleKey === 'attendance_missing') {
            showDailyReportBanner({
              reportKind: 'morning',
              title: '【テスト】⏰【未出勤確認】まだ出勤打刻がありません',
              body: '本日が出勤日ですが出勤打刻が確認できていません。出勤忘れの場合はアプリから出勤を押してください。'
            });
          } else if (ruleKey === 'daily_morning_brief') {
            showDailyReportBanner({
              reportKind: 'morning',
              title: '【テスト】🌅 朝の作業予定連絡',
              body: '本日の作業予定 3件 ／ 継続作業 1件'
            });
          } else if (ruleKey === 'daily_evening_summary') {
            showDailyReportBanner({
              reportKind: 'evening',
              title: '【テスト】🌇 夕方の作業まとめ',
              body: '本日の作業 5件（6時間30分） ／ 生育チェック 1件'
            });
          } else if (ruleKey === 'find_hub_sudden_move') {
            showFindMoveBanner({
              targetDate: testDate,
              dismissKey: '',
              title: '【テスト】📡 Find急移動: 軽トラ1号',
              preview: '軽トラ1号 が静止位置から約4分で 180m 移動しました'
            });
          } else if (ruleKey === 'house_ventilation') {
            await ensureEnrichedFields(state.config);
            const hvRule = getRuleByKey(state.draft, 'house_ventilation');
            const testHouses = serializeHouseSummaries(resolveTargetHouseFields(state.config, hvRule));
            const testPrefix = formatHouseVentTitlePrefix(testHouses);
            showHouseVentBanner({
              targetDate: testDate,
              alertKind: 'open',
              dismissKey: '',
              isTest: true,
              title: '【テスト】🪟 ハウスを開ける｜' + testPrefix + '外気温 23.5℃',
              currentTempC: 23.5,
              openTempC: hvRule.condition.openTempC,
              closeTempC: hvRule.condition.closeTempC,
              forecastMinC: 21.0,
              forecastMaxC: 24.5,
              houses: testHouses,
              locationLabel: testHouses.length === 1 ? testHouses[0].name : 'テスト表示'
            });
          } else {
            showWeatherAlertBanner({
              targetDate: getJstYmd(1),
              title: '【テスト】明日の雨予報アラート表示テスト',
              rainMm: 12.5,
              probMax: 80,
              rainWindowText: '午後1時ごろから夜7時ごろまで',
              peakHour: '午後3時',
              peakMmPerH: 4.0,
              locationLabel: 'テスト表示'
            });
          }
          state.statusBox = {
            kind: 'clear',
            html: '✅ ① アプリ内テスト通知を表示しました。（※ メール・Web Push のテスト送信には Edge Function <code>notifications-dispatch</code> のデプロイが必要です）'
          };
        }
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ テスト送信失敗: ' + esc(err.message || err) };
      } finally {
        state.busyAction = '';
        renderModal();
      }
      return;
    }

    if (act === 'dispatch-now') {
      const ruleKey = state.activeRuleKey;
      if (!confirm('現在選択中のルールの判定条件を満たしている場合、設定された送信先（全員/選択メンバー）へ今すぐ通知を配信します。実行しますか？')) return;
      state.busyAction = 'dispatch-now';
      state.statusBox = { kind: '', html: '判定と配信を実行中...' };
      renderModal();
      try {
        const res = await callBridgeAction('notifications_checkNow', { dispatch: true, ruleKey: ruleKey, settings: state.draft });
        state.config = await callBridgeAction('notifications_getConfig', {});
        if (!res.dispatched) {
          if ((ruleKey === 'daily_morning_brief' || ruleKey === 'daily_evening_summary' || ruleKey === 'attendance_missing' || ruleKey === 'clock_out_missing') && res.evaluation) {
            state.statusBox = {
              kind: 'clear',
              html: '📋 ' + esc(res.evaluation.reasonText) + ' のため、配信はスキップされました。'
            };
          } else if (ruleKey === 'market_price_surge' && res.evaluation) {
            state.statusBox = {
              kind: 'clear',
              html: '📊 ' + esc(res.evaluation.reasonText) + ' のため、配信はスキップされました。'
            };
          } else if (ruleKey === 'house_ventilation' && res.evaluation) {
            state.statusBox = {
              kind: 'clear',
              html: '🌡️ ' + esc(res.evaluation.reasonText) + ' のため、配信はスキップされました。'
            };
          } else {
            state.statusBox = {
              kind: 'clear',
              html: '🌤️ 予想降水量 <strong>' + esc(res.forecast.rainMm) + 'mm</strong>（確率 ' + esc(res.forecast.probMax) + '%）のため、基準未満で配信はスキップされました。'
            };
          }
        } else {
          const headSummary = ((ruleKey === 'daily_morning_brief' || ruleKey === 'daily_evening_summary' || ruleKey === 'attendance_missing' || ruleKey === 'clock_out_missing') && res.evaluation)
            ? esc(res.evaluation.reasonText)
            : ((ruleKey === 'market_price_surge' && res.evaluation)
              ? esc(res.evaluation.reasonText)
              : ((ruleKey === 'house_ventilation' && res.evaluation)
                ? esc(res.evaluation.reasonText)
                : (esc(res.forecast.dateLabel) + ' / ' + esc(res.forecast.rainMm) + 'mm')));
          state.statusBox = {
            kind: (ruleKey === 'house_ventilation' || ruleKey === 'market_price_surge') ? 'warm' : 'rain',
            html:
              '<strong>🚀 配信を実行しました</strong>（' + headSummary + '）<br>' +
              '① アプリ内: ' + esc(res.inAppSent) + '件 ／ ② メール: 成功 ' + esc(res.emailSent) + '件（失敗 ' + esc(res.emailFailed) + '件） ／ ③ Web Push: 成功 ' + esc(res.pushSent) + '件（失敗 ' + esc(res.pushFailed) + '件）'
          };
          syncRecentInAppDeliveries(state.config, true);
        }
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ 配信エラー: ' + esc(err.message || err) };
      } finally {
        state.busyAction = '';
        renderModal();
      }
      return;
    }

    if (act === 'save') {
      ensureDraftRules(state.draft);
      if (state.draft.location.mode === 'custom') {
        const lat = Number(state.draft.location.lat);
        const lng = Number(state.draft.location.lng);
        if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          state.statusBox = { kind: 'error', html: '❌ 緯度（-90〜90）・経度（-180〜180）を正しく入力してください。' };
          renderModal();
          return;
        }
      }

      const hvRule = getRuleByKey(state.draft, 'house_ventilation');
      if (Number(hvRule.condition.openTempC) <= Number(hvRule.condition.closeTempC)) {
        state.activeRuleKey = 'house_ventilation';
        state.statusBox = { kind: 'error', html: '❌ ハウス換気設定：「開ける温度」は「閉める温度」より高い温度を指定してください。' };
        renderModal();
        return;
      }

      const msRule = getRuleByKey(state.draft, 'market_price_surge');
      if (msRule.enabled && (!Array.isArray(msRule.condition.crops) || msRule.condition.crops.length === 0)) {
        state.activeRuleKey = 'market_price_surge';
        state.statusBox = { kind: 'error', html: '❌ 相場値上がり予測アラートを有効にするには、通知する作物を1品目以上選択してください。' };
        renderModal();
        return;
      }

      for (let i = 0; i < state.draft.rules.length; i++) {
        const r = state.draft.rules[i];
        if (r && r.recipients && r.recipients.mode === 'selected' &&
          (!Array.isArray(r.recipients.memberIds) || r.recipients.memberIds.length === 0) &&
          (!Array.isArray(r.recipients.extraEmails) || r.recipients.extraEmails.length === 0)) {
          state.activeRuleKey = r.key || state.activeRuleKey;
          state.statusBox = { kind: 'error', html: '❌ 「' + esc(r.name || r.key) + '」の送信先メンバーまたは追加メールアドレスを1件以上指定してください。' };
          renderModal();
          return;
        }
      }

      state.saving = true;
      renderModal();
      try {
        await callBridgeAction('notifications_saveConfig', {
          settings: state.draft,
          userName: currentUserName()
        });
        state.config = await callBridgeAction('notifications_getConfig', {});
        state.draft = cloneJson(state.config.settings);
        ensureDraftRules(state.draft);
        state.statusBox = { kind: 'clear', html: '✅ 通知設定を保存しました！' };
        await checkWeatherAlertsInApp({ force: true, config: state.config });
      } catch (err) {
        state.statusBox = { kind: 'error', html: '❌ 保存に失敗しました: ' + esc(err.message || err) };
      } finally {
        state.saving = false;
        renderModal();
      }
    }
  }

  async function openNotificationSettingsModal(initialRuleKey) {
    if (initialRuleKey && VALID_TAB_KEYS.indexOf(initialRuleKey) >= 0) {
      state.activeRuleKey = initialRuleKey;
    } else if (VALID_TAB_KEYS.indexOf(state.activeRuleKey) < 0) {
      state.activeRuleKey = getDefaultRuleKey();
    }
    const root = ensureModalRoot();
    root.style.display = 'flex';
    state.loading = true;
    state.statusBox = null;
    renderModal();
    try {
      const [cfg] = await Promise.all([
        callBridgeAction('notifications_getConfig', {}),
        ensureShippingDeadlinesLoaded(true),
        refreshFindNotifyAvailability_()
      ]);
      if (state.activeRuleKey === 'find_hub_sudden_move' && !isFindNotifyVisible_()) {
        state.activeRuleKey = getDefaultRuleKey();
      }
      state.config = cfg;
      await ensureEnrichedFields(cfg);
      await syncLocalPushState(cfg);
      state.draft = cloneJson(cfg.settings);
      ensureDraftRules(state.draft);
      ensureDraftReminders(state.draft);
      state.personalDraft = cloneJson(applyPersonalSoundPrefs(cfg.personalSettings));
      state.shippingDeadlinesDraft = cloneJson(state.shippingDeadlines || []);
    } catch (err) {
      state.config = { isAdmin: false, fields: [], members: [], deliveries: [], channelsStatus: {} };
      state.draft = {
        location: { mode: 'auto_fields', fieldId: '', label: '', lat: null, lng: null },
        emailSenderName: '情熱MAP 通知',
        rules: [
          buildDefaultRainRule(),
          buildDefaultHouseVentRule(),
          buildDefaultMarketSurgeRule(),
          buildDefaultFindHubMoveRule(),
          buildDefaultGrowthAlertRule(),
          buildDefaultDailyMorningRule(),
          buildDefaultDailyEveningRule(),
          buildDefaultAttendanceMissingRule(),
          buildDefaultClockOutMissingRule()
        ],
        reminders: []
      };
      state.personalDraft = buildDefaultPersonalSettings();
      state.statusBox = { kind: 'error', html: '❌ 設定の読み込みに失敗しました: ' + esc(err.message || err) };
    } finally {
      state.loading = false;
      renderModal();
    }
  }

  function isUserInOrgReminderRecipients(cfg, rem) {
    if (!rem || !rem.recipients) return true;
    const mode = rem.recipients.mode || 'all';
    if (mode === 'all') return true;
    if (mode === 'admins') return Boolean(cfg && cfg.isAdmin);
    if (mode === 'selected') {
      const curId = cfg && cfg.currentMember && cfg.currentMember.id;
      if (!curId) return false;
      return Array.isArray(rem.recipients.memberIds) && rem.recipients.memberIds.indexOf(curId) >= 0;
    }
    return true;
  }

  function evaluateLocalRemindersTick() {
    const cfg = state.config;
    if (!hasActiveSession()) return;
    const ps = applyPersonalSoundPrefs(cfg && cfg.personalSettings);
    const orgReminders = (cfg && cfg.settings && Array.isArray(cfg.settings.reminders)) ? cfg.settings.reminders : [];
    const personalReminders = Array.isArray(ps.reminders) ? ps.reminders : [];
    const shippingDeadlines = Array.isArray(state.shippingDeadlines) ? state.shippingDeadlines : [];
    if (!orgReminders.length && !personalReminders.length && !shippingDeadlines.length) return;

    const jst = getJstNowInfo();
    const nowTotalMin = jst.hour * 60 + jst.minute;
    const currentDow = jst.dayOfWeek;
    const nextDow = (currentDow + 1) % 7;
    const prevDow = (currentDow + 6) % 7;
    const todayYmd = jst.ymd;
    const yesterdayYmd = getJstYmd(-1);

    function checkAndFire(rem, scope) {
      if (!rem || !rem.enabled) return;
      if (scope === 'org') {
        if (ps.muteOrgReminders) return;
        if (!isUserInOrgReminderRecipients(cfg, rem)) return;
      }
      const normT = normalizeHHMMClient(rem.targetTime, '11:00');
      const parts = normT.split(':');
      const targetTotalMin = Number(parts[0]) * 60 + Number(parts[1]);
      const dows = Array.isArray(rem.daysOfWeek) ? rem.daysOfWeek : [];
      const offsets = Array.isArray(rem.offsetsMinutes) ? rem.offsetsMinutes : [];

      offsets.forEach(function (rawOff) {
        const off = Math.round(Number(rawOff));
        if (!isFinite(off) || off < 0 || off > 180) return;
        const fireRaw = targetTotalMin - off;
        let hitYmd = null;
        let fireTotalMin = 0;

        if (fireRaw >= 0) {
          fireTotalMin = fireRaw;
          if (dows.indexOf(currentDow) >= 0) {
            const diff = nowTotalMin - fireTotalMin;
            if (diff >= 0 && diff < 2) hitYmd = todayYmd;
          }
          if (!hitYmd && nowTotalMin < 2 && dows.indexOf(prevDow) >= 0) {
            const diffPrev = nowTotalMin + 1440 - fireTotalMin;
            if (diffPrev >= 0 && diffPrev < 2) hitYmd = yesterdayYmd;
          }
        } else {
          fireTotalMin = 1440 + fireRaw;
          if (dows.indexOf(nextDow) >= 0) {
            const diff = nowTotalMin - fireTotalMin;
            if (diff >= 0 && diff < 2) hitYmd = todayYmd;
          }
          if (!hitYmd && nowTotalMin < 2 && dows.indexOf(currentDow) >= 0) {
            const diffPrev = nowTotalMin + 1440 - fireTotalMin;
            if (diffPrev >= 0 && diffPrev < 2) hitYmd = yesterdayYmd;
          }
        }
        if (!hitYmd) return;

        const fireHHMM = pad2(Math.floor(fireTotalMin / 60)) + ':' + pad2(fireTotalMin % 60);
        const dedupKey = 'pmRemFired:' + scope + ':' + rem.id + ':' + hitYmd + ':' + fireHHMM;
        try {
          if (localStorage.getItem(dedupKey)) return;
          localStorage.setItem(dedupKey, '1');
        } catch (e) {}

        const meta = reminderCategoryMeta(rem.category);
        const timingTxt = off === 0 ? '時間になりました' : (off + '分前');
        const title = meta.icon + ' ' + (rem.title || 'リマインダー') + '（' + timingTxt + '・' + normT + '）';
        const message = rem.message || (normT + ' の予定' + (off === 0 ? '時刻です' : ('まであと ' + off + '分です')));

        showReminderBanner({
          id: scope + '_' + rem.id + '_' + fireHHMM.replace(':', ''),
          kind: scope === 'personal' ? 'personal_reminder' : 'org_reminder',
          category: rem.category,
          isPersonal: scope === 'personal',
          title: title,
          message: message,
          targetTime: normT,
          sourceLabel: scope === 'personal' ? '個人リマインダー' : '一斉リマインダー'
        });

        pushReminderNoticeToActivityFeed({
          id: 'local_rem_' + scope + '_' + rem.id + '_' + hitYmd + '_' + fireHHMM.replace(':', ''),
          savedAt: Date.now(),
          workDate: hitYmd,
          title: title,
          preview: message + ' ／ 基準時刻 ' + normT,
          category: rem.category,
          kind: scope === 'personal' ? 'personal_reminder' : 'org_reminder',
          targetTime: normT,
          userName: scope === 'personal' ? '個人リマインダー' : '一斉リマインダー'
        });

        if (ps.soundEnabled !== false && rem.sound !== false) {
          playNotificationChime(rem.category);
        }
        if (ps.browserNotifEnabled !== false) {
          showBrowserNotificationDeduped({
            title: title,
            body: message,
            tag: 'rem-' + rem.id + '-' + hitYmd + '-' + fireHHMM.replace(':', ''),
            renotify: false,
            url: '/worker.html?openNotice=reminder'
          });
        }
      });
    }

    personalReminders.forEach(function (r) { checkAndFire(r, 'personal'); });
    orgReminders.forEach(function (r) { checkAndFire(r, 'org'); });

    // 出荷締切（作物・出荷先別）ローカル通知
    shippingDeadlines.forEach(function (sd) {
      if (!sd || !sd.enabled || !sd.notifyEnabled) return;
      if (!isUserInOrgReminderRecipients(cfg, sd)) return;
      const en = sdEnrich(sd);
      const targetTotalMin = en.deadlineMins;
      const dows = Array.isArray(sd.daysOfWeek) ? sd.daysOfWeek : [];
      const offsets = Array.isArray(sd.offsetsMinutes) ? sd.offsetsMinutes : [];

      offsets.forEach(function (rawOff) {
        const off = Math.round(Number(rawOff));
        if (!isFinite(off) || off < 0 || off > 240) return;
        const fireRaw = targetTotalMin - off;
        let hitYmd = null;
        let fireTotalMin = 0;

        if (fireRaw >= 0) {
          fireTotalMin = fireRaw;
          if (dows.indexOf(currentDow) >= 0) {
            const diff = nowTotalMin - fireTotalMin;
            if (diff >= 0 && diff < 2) hitYmd = todayYmd;
          }
          if (!hitYmd && nowTotalMin < 2 && dows.indexOf(prevDow) >= 0) {
            const diffPrev = nowTotalMin + 1440 - fireTotalMin;
            if (diffPrev >= 0 && diffPrev < 2) hitYmd = yesterdayYmd;
          }
        } else {
          fireTotalMin = 1440 + fireRaw;
          if (dows.indexOf(nextDow) >= 0) {
            const diff = nowTotalMin - fireTotalMin;
            if (diff >= 0 && diff < 2) hitYmd = todayYmd;
          }
          if (!hitYmd && nowTotalMin < 2 && dows.indexOf(currentDow) >= 0) {
            const diffPrev = nowTotalMin + 1440 - fireTotalMin;
            if (diffPrev >= 0 && diffPrev < 2) hitYmd = yesterdayYmd;
          }
        }
        if (!hitYmd) return;

        const fireHHMM = pad2(Math.floor(fireTotalMin / 60)) + ':' + pad2(fireTotalMin % 60);
        const dedupKey = 'pmSdFired:' + sd.id + ':' + hitYmd + ':' + fireHHMM;
        try {
          if (localStorage.getItem(dedupKey)) return;
          localStorage.setItem(dedupKey, '1');
        } catch (e) {}

        const timingTxt = off === 0 ? '締切時刻' : ('あと' + off + '分');
        const title = '🚚【出荷締切 ' + timingTxt + '】' + en.displayLabel + '（' + sd.deadlineTime + '締切）';
        const message = (sd.prepMinutes > 0 ? ('準備目安 ' + en.prepStartTime + '〜' + sd.deadlineTime + (sd.note ? ' ／ ' : '')) : '') + (sd.note || (sd.deadlineTime + ' の出荷締切時刻です'));

        showReminderBanner({
          id: 'sd_' + sd.id + '_' + fireHHMM.replace(':', ''),
          kind: 'org_reminder',
          category: 'shipping',
          isPersonal: false,
          title: title,
          message: message,
          targetTime: sd.deadlineTime,
          sourceLabel: '出荷締切通知'
        });

        pushReminderNoticeToActivityFeed({
          id: 'local_sd_' + sd.id + '_' + hitYmd + '_' + fireHHMM.replace(':', ''),
          savedAt: Date.now(),
          workDate: hitYmd,
          title: title,
          preview: message + ' ／ 締切 ' + sd.deadlineTime,
          category: 'shipping',
          kind: 'org_reminder',
          targetTime: sd.deadlineTime,
          userName: '出荷締切通知'
        });

        if (ps.soundEnabled !== false && sd.sound !== false) {
          playNotificationChime('shipping');
        }
        if (ps.browserNotifEnabled !== false) {
          showBrowserNotificationDeduped({
            title: title,
            body: message,
            tag: 'sd-' + sd.id + '-' + hitYmd + '-' + fireHHMM.replace(':', ''),
            renotify: false,
            url: '/schedule.html'
          });
        }
      });
    });
  }

  function startReminderTickTimer() {
    if (state.reminderTickTimer) return;
    state.reminderTickTimer = setInterval(function () {
      if (!hasActiveSession()) return;
      evaluateLocalRemindersTick();
    }, 20 * 1000);
  }

  function startDeliveryPollTimer() {
    if (state.deliveryPollTimer) return;
    state.deliveryPollTimer = setInterval(async function () {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!hasActiveSession()) return;
      try {
        const list = await callBridgeAction('notifications_getDeliveries', {});
        if (Array.isArray(list)) {
          const base = state.config || {};
          syncRecentInAppDeliveries(Object.assign({}, base, { deliveries: list }), true);
        }
      } catch (e) {}
    }, 60 * 1000);
  }

  function startHouseVentPollTimer() {
    if (state.hvPollTimer) return;
    state.hvPollTimer = setInterval(function () {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!hasActiveSession()) return;
      checkHouseVentAlertInApp({ force: true });
    }, 15 * 60 * 1000);
  }

  function onInitData() {
    if (state.initTriggered) return;
    state.initTriggered = true;
    unlockAudioContextOnce();
    startHouseVentPollTimer();
    startReminderTickTimer();
    startDeliveryPollTimer();
    setTimeout(function () {
      Promise.all([
        checkWeatherAlertsInApp(),
        ensureShippingDeadlinesLoaded(false)
      ]).then(function () {
        evaluateLocalRemindersTick();
      });
    }, 600);
  }

  function init() {
    if (!state.tutorialListenerBound) {
      document.addEventListener('passionmap:tutorial-state', handleTutorialStateChange);
      state.tutorialListenerBound = true;
    }
    global.addEventListener('passionmap:bridge-ready', function () {
      if (hasActiveSession() && !state.initTriggered) {
        onInitData();
      }
    });
    if (hasActiveSession()) {
      setTimeout(function () {
        if (!state.initTriggered) onInitData();
      }, 2500);
    }
  }

  global.PassionMapShippingDeadlines = {
    normalizeItem: sdNormalizeItem,
    normalizeList: sdNormalizeList,
    ensureLoaded: ensureShippingDeadlinesLoaded,
    getAll: function () { return state.shippingDeadlines.slice(); },
    getForDate: sdGetForDate,
    matchTask: sdMatchTask,
    formatCountdown: sdFormatCountdown,
    timeToMins: sdTimeToMins,
    minsToTime: sdMinsToTime,
    enrich: sdEnrich,
    openSettings: function () { return openNotificationSettingsModal('shipping_deadlines'); }
  };

  global.__pmAndroidPushTokenRefresh = async function (newToken) {
    const token = String(newToken || '').trim();
    if (!token || !hasActiveSession()) return;
    let enabled = false;
    try { enabled = localStorage.getItem('pmAndroidPushEnabled') === '1'; } catch (e) {}
    if (!enabled) return;
    const bridge = getAndroidPushBridge();
    if (!bridge) return;
    const st = readAndroidPushStatus() || {};
    const appId = String(st.appId || (typeof bridge.getAppId === 'function' ? bridge.getAppId() : '') || 'com.jounetsumap.worker');
    try {
      await callBridgeAction('notifications_registerPush', {
        platform: 'android_fcm',
        fcmToken: token,
        appId: appId,
        deviceLabel: detectAndroidPushLabel({ appId: appId, deviceModel: st.deviceModel }),
        userAgent: navigator.userAgent || ''
      });
    } catch (e) {}
  };

  global.__pmHandleNativePushTap = function (url, ruleKey) {
    void ruleKey;
    const raw = String(url || '').trim();
    if (isJmGuidePage()) {
      if (raw.indexOf('openNotice=settings') >= 0) {
        openNotificationSettingsModal();
      } else if (typeof global.openJmGuideNotificationsSheet_ === 'function') {
        global.openJmGuideNotificationsSheet_();
      } else {
        openNotificationSettingsModal();
      }
      return;
    }
    if (raw) {
      try {
        const target = new URL(raw, window.location.origin);
        if (target.origin === window.location.origin) {
          window.location.href = target.href;
          return;
        }
      } catch (e) {}
    }
    openNotificationSettingsModal();
  };

  global.PassionMapNotifications = {
    onInitData: onInitData,
    openSettings: openNotificationSettingsModal,
    closeSettings: closeNotificationSettingsModal,
    checkRainAlertInApp: checkRainAlertInApp,
    checkHouseVentAlertInApp: checkHouseVentAlertInApp,
    checkMarketSurgeAlertInApp: checkMarketSurgeAlertInApp,
    checkWeatherAlertsInApp: checkWeatherAlertsInApp,
    syncPushState: syncLocalPushState,
    playNotificationSound: playNotificationChime
  };
  global.openNotificationSettingsModal = openNotificationSettingsModal;
  global.checkRainAlertInApp = checkRainAlertInApp;
  global.checkWeatherAlertsInApp = checkWeatherAlertsInApp;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
