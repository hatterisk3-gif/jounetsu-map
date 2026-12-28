/**
 * 情熱MAP 共通 API クライアント
 * 全画面から同じ callGAS を使い、タイムアウト・リトライ・テナントID付与を統一する。
 */
(function (global) {
  var GAS_URL = 'https://script.google.com/macros/s/AKfycbzqga3_gw7fKTFdOieVZbudC36yP7_xKWiYPu4XyPIg8ahwe2y7JcB93sGyUTrHGQWV/exec';

  var ACTIONS_WITHOUT_SHEET = {
    login: true,
    signup: true,
    getSignupOptions: true,
    googleAuth: true,
    setGoogleClientId: true,
    lineAuth: true,
    setLineChannelConfig: true,
    createAppHandoff: true,
    exchangeAppHandoff: true
  };

  var HEAVY_TIMEOUT_MS = {
    // 作業マスタは軽量ACK前提。コールドスタート込みで余裕を持たせる
    manageMaster: 90000,
    saveRecord: 120000,
    saveRecordBatch: 120000,
    updateRecordItem: 120000,
    updateWorkRecordById: 120000,
    getInitData: 240000,
    getScheduleData: 180000,
    savePolygon: 120000,
    savePolygonBatch: 120000,
    updatePolygon: 90000,
    deletePolygon: 90000,
    getWorkRecordAnalysis: 45000,
    saveCultivationPlans: 90000,
    saveCroptypeDBBatch: 90000,
    getCultivationMaster: 60000,
    getCultivationPlans: 75000,
    saveProdMgmtCategories: 60000,
    resetAllManureStatus: 60000,
    // Apps Script のコールドスタートで 20〜40 秒かかることがある
    login: 60000,
    googleAuth: 60000,
    lineAuth: 60000,
    getOsakaMarketDaily: 90000,
    importOsakaMarketDaily: 90000,
    getTokyoMarketDaily: 90000,
    importTokyoMarketDaily: 90000,
    getRegionalMarketDaily: 90000,
    importRegionalMarketDaily: 90000,
    getMarketYearOverview: 90000,
    searchPesticideCatalog: 90000,
    getPesticideApplicationTable: 60000,
    decideCropIcon: 60000,
    evaluateCropDecision: 60000,
    searchFertilizerCatalog: 90000,
    importPesticideCatalogChunk: 120000,
    importFertilizerCatalogChunk: 120000
  };

  var NO_RETRY_ACTIONS = {
    saveRecord: true,
    saveRecordBatch: true,
    updateRecordItem: true,
    updateWorkRecordById: true,
    manageMaster: true,
    saveCultivationPlans: true,
    saveCroptypeDBBatch: true,
    getCultivationPlans: true,
    resetAllManureStatus: true,
    createAppHandoff: true,
    exchangeAppHandoff: true,
    saveProdMgmtCategories: true
  };

  // 二重保存は避けたいが、CORS/回線切断・コールドスタートの Failed to fetch は再送する
  var NETWORK_SOFT_RETRY_ACTIONS = {
    manageMaster: true,
    getInitData: true,
    getScheduleData: true,
    login: true,
    savePolygon: true,
    savePolygonBatch: true,
    updatePolygon: true,
    deletePolygon: true,
    deletePolygonBatch: true,
    saveViewpoint: true,
    deleteViewpoint: true,
    getOsakaMarketDaily: true,
    importOsakaMarketDaily: true,
    getTokyoMarketDaily: true,
    importTokyoMarketDaily: true,
    getRegionalMarketDaily: true,
    importRegionalMarketDaily: true,
    getMarketYearOverview: true
  };
  var WRITE_PRIORITY_ACTIONS = {
    savePolygon: true,
    savePolygonBatch: true,
    updatePolygon: true,
    deletePolygon: true,
    deletePolygonBatch: true,
    saveViewpoint: true,
    deleteViewpoint: true
  };

  var controllers = {};
  var cancelGen = {};
  var writePreferCount_ = 0;
  var laneQuietUntil_ = 0;
  // script.google.com へ同時に何本も張ると Failed to fetch になる（ブラウザの接続上限）。
  // 常に1本だけ。保存・削除は進行中の読取を切ってからこの列に入る。
  var laneTail_ = Promise.resolve();

  function isNoRetryMessage(msg) {
    return msg.indexOf('既に登録') >= 0 || msg.indexOf('ログインセッション') >= 0;
  }

  function isNetworkFetchError(err) {
    if (!err) return false;
    if (err.name === 'AbortError') return false;
    var msg = String(err.message || '');
    return msg === 'Failed to fetch'
      || msg.indexOf('NetworkError') >= 0
      || msg.indexOf('Load failed') >= 0
      || msg.indexOf('network') >= 0
      || msg.indexOf('一時的な通信エラー') >= 0
      || (err.name === 'TypeError' && msg.indexOf('fetch') >= 0);
  }

  /** 回線切断は再送。Abort（タイムアウト）もコールドスタート想定で再送 */
  function isSoftRetryableError(err, action) {
    if (!err) return false;
    if (isNetworkFetchError(err)) return true;
    var msg = String(err.message || '');
    if (msg.indexOf('一時的な通信エラー') >= 0) return true;
    if (msg.indexOf('不正な応答') >= 0) return true;
    if (err.name === 'AbortError') return true;
    return false;
  }

  function retryWaitMs_(err, attemptIndex) {
    var n = Math.max(0, Number(attemptIndex) || 0);
    if (err && err.name === 'AbortError') return Math.min(20000, 4000 + n * 3000);
    if (isNetworkFetchError(err)) return Math.min(25000, 3500 + n * 4000);
    return Math.min(12000, 1500 + n * 1500);
  }

  function enqueueGasLane_(fn) {
    var run = laneTail_.then(fn, fn);
    laneTail_ = run.then(function () {}, function () {});
    return run;
  }

  function wasCancelled_(action, cancelAtStart) {
    return (cancelGen[action] || 0) > cancelAtStart;
  }

  async function interruptibleWait_(ms, action, cancelAtStart) {
    var left = ms;
    while (left > 0) {
      if (wasCancelled_(action, cancelAtStart)) return false;
      var slice = Math.min(200, left);
      await new Promise(function (r) { setTimeout(r, slice); });
      left -= slice;
    }
    return !wasCancelled_(action, cancelAtStart);
  }

  /** 再送で「既に登録」になった＝先の書込みは成功している */
  function isIdempotentSuccessMessage(msg, action, params) {
    if (action !== 'manageMaster') return false;
    var m = String(msg || '');
    var act = String((params && params.manageAction) || '');
    if (act === 'add' && m.indexOf('既に登録') >= 0) return true;
    if (act === 'delete' && (m.indexOf('ありません') >= 0 || m.indexOf('見つかりません') >= 0)) return true;
    return false;
  }

  function readSpreadsheetId() {
    try {
      return String(localStorage.getItem('spreadsheetId') || '').trim();
    } catch (e) {
      return '';
    }
  }

  function abortCallGAS(action) {
    cancelGen[action] = (cancelGen[action] || 0) + 1;
    var c = controllers[action];
    if (c) {
      try { c.abort(); } catch (e) {}
      delete controllers[action];
      // 切った直後の POST は Failed to fetch になりやすい
      laneQuietUntil_ = Date.now() + 900;
    }
  }

  function preferGasWrites_(on) {
    writePreferCount_ += on ? 1 : -1;
    if (writePreferCount_ < 0) writePreferCount_ = 0;
    if (writePreferCount_ > 0) {
      try { abortCallGAS('getInitData'); } catch (e) {}
      try { abortCallGAS('getScheduleData'); } catch (e) {}
    }
  }

  function readMustYield_(action) {
    return writePreferCount_ > 0 && (action === 'getInitData' || action === 'getScheduleData');
  }

  // 段階移行用アクションルーター（未登録のアクションはすべて従来の callGASInner_ へ進む）
  var actionHandlers_ = {};

  function registerActionHandler(action, handlerFn) {
    var key = String(action || '').trim();
    if (!key || typeof handlerFn !== 'function') return false;
    actionHandlers_[key] = handlerFn;
    return true;
  }

  function unregisterActionHandler(action) {
    var key = String(action || '').trim();
    if (!key) return false;
    delete actionHandlers_[key];
    return true;
  }

  function hasActionHandler(action) {
    return typeof actionHandlers_[String(action || '').trim()] === 'function';
  }

  async function callGAS(action, params, retries, callOptions) {
    callOptions = callOptions || {};
    var handler = !callOptions.forceGAS ? actionHandlers_[String(action || '').trim()] : null;
    if (typeof handler === 'function') {
      return await handler(params || {}, callOptions);
    }
    var preferWrite = !!(WRITE_PRIORITY_ACTIONS[action] || callOptions.jumpQueue);
    if (preferWrite) preferGasWrites_(true);
    var run = enqueueGasLane_(function () {
      return callGASInner_(action, params, retries, callOptions);
    });
    if (preferWrite) {
      run = run.then(function (v) { preferGasWrites_(false); return v; }, function (e) { preferGasWrites_(false); throw e; });
    }
    return run;
  }

  async function callGASInner_(action, params, retries, callOptions) {
    params = params || {};
    retries = (retries == null) ? 2 : retries;
    callOptions = callOptions || {};
    params.action = action;

    if (!ACTIONS_WITHOUT_SHEET[action]) {
      var spreadsheetId = readSpreadsheetId();
      if (!spreadsheetId || spreadsheetId === 'undefined' || spreadsheetId === 'null') {
        throw new Error('ログインセッションが無効です。一度ログアウトし、ログインし直してください。');
      }
      params.spreadsheetId = spreadsheetId;
    }

    var baseTimeoutMs = callOptions.timeoutMs || HEAVY_TIMEOUT_MS[action] || 30000;
    var maxRetries = NO_RETRY_ACTIONS[action] ? 0 : retries;
    // 起動系・マスタ系: Failed to fetch / タイムアウトを再送（コールドスタート＋応答切れ対策）
    var softNetRetries = 0;
    if (NETWORK_SOFT_RETRY_ACTIONS[action]) {
      if (action === 'getInitData' || action === 'getScheduleData') softNetRetries = 5;
      else if (action === 'manageMaster') softNetRetries = 2;
      else if (action === 'login') softNetRetries = 1; // 認証は早く諦めてデータ取得へ回す
      else if (WRITE_PRIORITY_ACTIONS[action]) softNetRetries = 2;
      else softNetRetries = 3;
    }
    if (callOptions.softNetRetries != null) softNetRetries = Number(callOptions.softNetRetries) || 0;
    var maxAttempts = Math.max(maxRetries, softNetRetries) + 1;
    var lastError = null;
    var cancelAtStart = cancelGen[action] || 0;
    if (readMustYield_(action)) {
      var yieldErr = new Error('cancelled');
      yieldErr.name = 'AbortError';
      yieldErr.cancelled = true;
      throw yieldErr;
    }
    var netRetryUsed = 0;
    var timeoutStepMs = (callOptions.timeoutStepMs != null) ? Number(callOptions.timeoutStepMs) : 45000;
    if (!(timeoutStepMs >= 0)) timeoutStepMs = 45000;
    // 読取や前の通信を切った直後は、接続が空くまで待ってから送る
    var quietLeft = laneQuietUntil_ - Date.now();
    if (quietLeft > 0) {
      var stillQuiet = await interruptibleWait_(quietLeft, action, cancelAtStart);
      if (!stillQuiet) {
        var early = new Error('cancelled');
        early.name = 'AbortError';
        early.cancelled = true;
        throw early;
      }
    }

    for (var i = 0; i < maxAttempts; i++) {
      if (readMustYield_(action) || wasCancelled_(action, cancelAtStart)) {
        lastError = new Error('cancelled');
        lastError.name = 'AbortError';
        lastError.cancelled = true;
        break;
      }
      // タイムアウト時は次の試行で待ち時間を伸ばす（コールドスタート対策）
      var timeoutMs = baseTimeoutMs + (i * timeoutStepMs);
      var controller = new AbortController();
      // 同一 action の並行呼び出しが互いの Abort を踏まないよう、要求ごとに独立管理
      var reqKey = action + '#' + Date.now() + '_' + i + '_' + Math.floor(Math.random() * 1000);
      controllers[reqKey] = controller;
      controllers[action] = controller;
      var timeoutId = setTimeout(function () { controller.abort(); }, timeoutMs);
      try {
        var reqUrl = GAS_URL + (GAS_URL.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now() + '_' + i;
        var bodyStr = JSON.stringify(params);
        var fetchOpts = {
          method: 'POST',
          redirect: 'follow',
          cache: 'no-store',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: bodyStr,
          signal: controller.signal
        };
        if (callOptions && callOptions.keepalive !== false && bodyStr.length < 60000) {
          fetchOpts.keepalive = true;
        }
        var res = await fetch(reqUrl, fetchOpts);
        clearTimeout(timeoutId);
        // GASが落ちていると HTML/リダイレクトになり CORS なし → Failed to fetch。HTTPステータスも見る
        if (!res.ok && res.status >= 500) {
          throw new Error('Googleサーバーの一時的な通信エラーが発生しました。（リトライ中...）');
        }
        var text = await res.text();
        var json;
        try {
          json = JSON.parse(text);
        } catch (e) {
          if (text.indexOf('<!DOCTYPE') >= 0 || text.indexOf('<html') >= 0) {
            throw new Error('Googleサーバーの一時的な通信エラーが発生しました。（リトライ中...）');
          }
          throw new Error('サーバーから不正な応答がありました: ' + text.substring(0, 50));
        }
        if (!json || json.status !== 'success') {
          var failMsg = (json && json.message) || 'エラーが発生しました';
          // 書込み成功後の再送／応答切れで「既に登録／無い」になった場合は成功扱い
          //（i===0 でも add の「既に登録」は二重送信や先成功の可能性が高いので回復）
          if (isIdempotentSuccessMessage(failMsg, action, params) && (i > 0 || String(params.manageAction || '') === 'add')) {
            return {
              ok: true,
              masterType: params.masterType || 'work',
              manageAction: String(params.manageAction || ''),
              originalName: (params.value && params.value.originalName) || '',
              name: (params.value && (params.value.name || (params.value.newData && params.value.newData.name)
                || params.value.id)) || '',
              recoveredFromRetry: true
            };
          }
          throw new Error(failMsg);
        }
        var data = json.data;
        if ((action === 'getInitData' || action === 'getScheduleData') && data && Array.isArray(data.polygons)) {
          if (data.polygons.length) reconcileDeletedPolygonIds_(data.polygons);
          data.polygons = filterDeletedPolygons_(data.polygons);
        }
        return data;
      } catch (err) {
        clearTimeout(timeoutId);
        if (wasCancelled_(action, cancelAtStart) || (err && err.name === 'AbortError' && wasCancelled_(action, cancelAtStart))) {
          lastError = new Error('cancelled');
          lastError.name = 'AbortError';
          lastError.cancelled = true;
          break;
        }
        lastError = err;
        var msg = String((err && err.message) || '');
        if (isNoRetryMessage(msg)) {
          if (isIdempotentSuccessMessage(msg, action, params) && (i > 0 || String(params.manageAction || '') === 'add')) {
            return {
              ok: true,
              masterType: params.masterType || 'work',
              manageAction: String(params.manageAction || ''),
              originalName: (params.value && params.value.originalName) || '',
              name: (params.value && (params.value.name || (params.value.newData && params.value.newData.name)
                || params.value.id)) || '',
              recoveredFromRetry: true
            };
          }
          break;
        }
        var isSoft = isSoftRetryableError(err, action);
        var canRetry = i < maxRetries;
        if (!canRetry && isSoft && netRetryUsed < softNetRetries) {
          canRetry = true;
          netRetryUsed += 1;
        }
        // 通常リトライ枠を使い切っても、ネットワーク再送枠が残っていれば続行
        if (!canRetry && i + 1 >= maxAttempts) break;
        if (canRetry && i + 1 < maxAttempts) {
          var waitMs = retryWaitMs_(err, i);
          if (WRITE_PRIORITY_ACTIONS[action]) waitMs = Math.min(waitMs, 1200 + i * 800);
          var keepGoing = await interruptibleWait_(waitMs, action, cancelAtStart);
          if (!keepGoing) {
            lastError = new Error('cancelled');
            lastError.name = 'AbortError';
            lastError.cancelled = true;
            break;
          }
          continue;
        }
        break;
      } finally {
        delete controllers[reqKey];
        if (controllers[action] === controller) delete controllers[action];
      }
    }

    lastError = lastError || new Error('通信エラー');
    if (lastError.cancelled || String(lastError.message || '') === 'cancelled') {
      var cancelledErr = new Error('cancelled');
      cancelledErr.name = 'AbortError';
      cancelledErr.cancelled = true;
      throw cancelledErr;
    }
    lastError.message = String(lastError.message || '').replace('（リトライ中...）', '');
    if (lastError.name === 'AbortError') {
      throw new Error('通信がタイムアウトしました。電波の良い場所で再度お試しください。');
    }
    if (isNetworkFetchError(lastError) || String(lastError.message || '').indexOf('一時的な通信エラー') >= 0) {
      throw new Error('サーバーとの通信に失敗しました。しばらくしてから再度お試しください。');
    }
    throw lastError;
  }

  var DELETED_POLYGON_IDS_KEY = 'pMapDeletedPolygonIds';

  function readDeletedPolygonIds_() {
    try {
      var list = JSON.parse(localStorage.getItem(DELETED_POLYGON_IDS_KEY) || '[]');
      if (!Array.isArray(list)) return [];
      var seen = {};
      var out = [];
      list.forEach(function (id) {
        var s = String(id == null ? '' : id).trim();
        if (!s || seen[s]) return;
        seen[s] = 1;
        out.push(s);
      });
      return out.slice(-400);
    } catch (e) {
      return [];
    }
  }

  function writeDeletedPolygonIds_(ids) {
    try {
      if (ids && ids.length) localStorage.setItem(DELETED_POLYGON_IDS_KEY, JSON.stringify(ids));
      else localStorage.removeItem(DELETED_POLYGON_IDS_KEY);
    } catch (e) {}
  }

  function filterDeletedPolygons_(polygons) {
    if (!Array.isArray(polygons)) return polygons;
    var deleted = readDeletedPolygonIds_();
    if (!deleted.length) return polygons;
    var set = {};
    deleted.forEach(function (id) { set[id] = 1; });
    return polygons.filter(function (p) {
      return !(p && set[String(p.id == null ? '' : p.id).trim()]);
    });
  }

  function reconcileDeletedPolygonIds_(polygons) {
    if (!Array.isArray(polygons)) return;
    var present = {};
    polygons.forEach(function (p) {
      if (p && p.id != null) present[String(p.id).trim()] = 1;
    });
    var deleted = readDeletedPolygonIds_();
    var gone = deleted.filter(function (id) { return !present[id]; });
    if (gone.length) {
      var drop = {};
      gone.forEach(function (id) { drop[id] = 1; });
      writeDeletedPolygonIds_(deleted.filter(function (id) { return !drop[id]; }));
    }
  }

  function stripDeletedPolygonsFromCaches_() {
    ['passionMapInitData', 'passionMapScheduleData', 'pMapAdminInitData'].forEach(function (key) {
      try {
        var raw = localStorage.getItem(key);
        if (!raw) return;
        var data = JSON.parse(raw);
        if (!data || !Array.isArray(data.polygons)) return;
        var filtered = filterDeletedPolygons_(data.polygons);
        if (filtered.length === data.polygons.length) return;
        data.polygons = filtered;
        localStorage.setItem(key, JSON.stringify(data));
      } catch (e) {}
    });
  }

  function rememberDeletedPolygonIds_(ids) {
    var set = {};
    readDeletedPolygonIds_().forEach(function (id) { set[id] = 1; });
    (ids || []).forEach(function (id) {
      var s = String(id == null ? '' : id).trim();
      if (s) set[s] = 1;
    });
    writeDeletedPolygonIds_(Object.keys(set).slice(-400));
    stripDeletedPolygonsFromCaches_();
  }

  var DEFAULT_GOOGLE_CLIENT_ID = '897816769504-n26f6sodn6bvoupptvn0jnqb3b3513li.apps.googleusercontent.com';
  var gsiLoadPromise_ = null;
  function ensureGoogleGsiScript_() {
    if (typeof window !== 'undefined' && window.google && window.google.accounts && window.google.accounts.oauth2) {
      return Promise.resolve();
    }
    if (gsiLoadPromise_) return gsiLoadPromise_;
    gsiLoadPromise_ = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = function () { resolve(); };
      s.onerror = function () {
        gsiLoadPromise_ = null;
        reject(new Error('Google認証ライブラリの読み込みに失敗しました'));
      };
      document.head.appendChild(s);
    });
    return gsiLoadPromise_;
  }

  async function resolveGoogleClientId_(allowPromptSetup) {
    var cid = String(global.PASSION_MAP_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID || '').trim();
    if (!cid) {
      try { cid = String(localStorage.getItem('passionMapGoogleClientId') || '').trim(); } catch (e) {}
    }
    if (cid) return cid;
    try {
      var res = await callGAS('getSignupOptions', {});
      if (res && res.googleClientId) {
        cid = String(res.googleClientId).trim();
        if (cid) {
          try { localStorage.setItem('passionMapGoogleClientId', cid); } catch (e) {}
          return cid;
        }
      }
    } catch (e) {}

    if (!allowPromptSetup) return '';
    var input = window.prompt(
      '【初回設定】Google OAuth クライアントID（xxxx.apps.googleusercontent.com）を入力してください。\n※Google Cloud Console で発行したウェブ用クライアントIDを貼り付けるとサーバーに保存されます:',
      ''
    );
    var trimmed = String(input || '').trim();
    if (!trimmed) return '';
    if (trimmed.indexOf('.apps.googleusercontent.com') < 0) {
      throw new Error('クライアントIDは「.apps.googleusercontent.com」で終わる文字列を入力してください');
    }
    var saved = await callGAS('setGoogleClientId', { orgId: 'default', clientId: trimmed });
    if (!saved || !saved.success) {
      throw new Error((saved && saved.message) || 'クライアントIDの保存に失敗しました');
    }
    try { localStorage.setItem('passionMapGoogleClientId', trimmed); } catch (e) {}
    return trimmed;
  }

  function resolveNativeReturnScheme_() {
    if (global.JMGuideNative) return 'jounetsumapguide';
    if (global.JGuideNative) return 'jounetsujguide';
    if (global.PassionMapAndroidGallery || global.PassionMapAndroidLocation) return 'jounetsumap';
    var guidePath = /jmguide|jguide|pguide/i.test(String((global.location && global.location.pathname) || ''));
    return guidePath ? 'jounetsumapguide' : 'jounetsumap';
  }

  async function requestScopedAccessToken_(opts) {
    opts = opts || {};
    var clientId = await resolveGoogleClientId_(true);
    if (!clientId) {
      throw new Error('Google OAuth クライアントIDが未設定です');
    }
    var scope = String(opts.scope || 'openid email profile').trim();
    var promptMode = (typeof opts.prompt === 'string') ? opts.prompt : '';
    var hintEmail = (promptMode !== 'select_account' && opts.hint) ? String(opts.hint).trim() : '';

    if (global.PassionMapAndroidAuth && typeof global.PassionMapAndroidAuth.openGoogleAuth === 'function') {
      return new Promise(function (resolve, reject) {
        var settled = false;
        var resumeTimer = null;
        var state = String(Date.now()) + '_' + Math.random().toString(36).slice(2, 10);

        function cleanup() {
          if (resumeTimer) {
            clearTimeout(resumeTimer);
            resumeTimer = null;
          }
          try { delete global.__pmNativeGoogleAuthCallback; } catch (e1) { global.__pmNativeGoogleAuthCallback = null; }
          try { delete global.__pmNativeGoogleAuthResume; } catch (e2) { global.__pmNativeGoogleAuthResume = null; }
        }

        global.__pmNativeGoogleAuthCallback = function (fragmentStr) {
          if (settled) return;
          var sp = new URLSearchParams(String(fragmentStr || ''));
          var retState = sp.get('state') || '';
          if (retState && retState !== state) return;
          settled = true;
          cleanup();
          var accessToken = sp.get('access_token') || '';
          if (accessToken) {
            resolve({
              accessToken: accessToken,
              expiresIn: Number(sp.get('expires_in')) || 3500
            });
          } else {
            reject(new Error(sp.get('error') || 'Google認証がキャンセルされました'));
          }
        };

        global.__pmNativeGoogleAuthResume = function () {
          if (settled || resumeTimer) return;
          resumeTimer = setTimeout(function () {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error('Googleログインがキャンセルされました'));
          }, 1500);
        };

        var returnScheme = resolveNativeReturnScheme_();
        var authUrl = 'https://jounetsu-map.pages.dev/app-google-auth.html'
          + '?client_id=' + encodeURIComponent(clientId)
          + '&scope=' + encodeURIComponent(scope)
          + '&prompt=' + encodeURIComponent(promptMode)
          + '&hint=' + encodeURIComponent(hintEmail)
          + '&state=' + encodeURIComponent(state)
          + '&return_scheme=' + encodeURIComponent(returnScheme);

        try {
          global.PassionMapAndroidAuth.openGoogleAuth(authUrl);
        } catch (e) {
          if (!settled) {
            settled = true;
            cleanup();
            reject(e);
          }
        }
      });
    }

    await ensureGoogleGsiScript_();
    return new Promise(function (resolve, reject) {
      try {
        var clientConfig = {
          client_id: clientId,
          scope: scope,
          callback: function (resp) {
            if (!resp || resp.error) {
              reject(new Error((resp && (resp.error_description || resp.error)) || 'Google認証がキャンセルされました'));
              return;
            }
            if (!resp.access_token) {
              reject(new Error('Googleアクセストークンを取得できませんでした'));
              return;
            }
            resolve({
              accessToken: resp.access_token,
              expiresIn: Number(resp.expires_in) || 3500
            });
          },
          error_callback: function (err) {
            if (err && err.type === 'popup_failed_to_open') {
              var blockErr = new Error('ポップアップがブロックされました。下のボタンからもう一度お試しください。');
              blockErr.popupBlocked = true;
              reject(blockErr);
              return;
            }
            if (err && err.type === 'popup_closed') {
              reject(new Error('Googleログイン画面が閉じられました'));
              return;
            }
            reject(new Error((err && err.message) || 'Google認証ポップアップを開けませんでした'));
          }
        };
        if (hintEmail) {
          clientConfig.hint = hintEmail;
        }
        var tokenClient = window.google.accounts.oauth2.initTokenClient(clientConfig);
        tokenClient.requestAccessToken({ prompt: promptMode });
      } catch (e) {
        reject(e);
      }
    });
  }

  async function requestAuthorizationCode_(opts) {
    opts = opts || {};
    var clientId = await resolveGoogleClientId_(true);
    if (!clientId) {
      throw new Error('Google OAuth クライアントIDが未設定です');
    }
    await ensureGoogleGsiScript_();
    if (!window.google || !window.google.accounts || !window.google.accounts.oauth2 || typeof window.google.accounts.oauth2.initCodeClient !== 'function') {
      throw new Error('Google認可コード取得機能が読み込まれていません');
    }
    var scope = String(opts.scope || 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly openid email').trim();
    var selectAccount = !!opts.selectAccount;
    var promptMode = (typeof opts.prompt === 'string')
      ? opts.prompt
      : (selectAccount ? 'select_account consent' : 'consent');
    var hintEmail = (!selectAccount && opts.hint) ? String(opts.hint).trim() : '';
    return new Promise(function (resolve, reject) {
      try {
        var clientConfig = {
          client_id: clientId,
          scope: scope,
          ux_mode: 'popup',
          redirect_uri: 'postmessage',
          select_account: selectAccount,
          prompt: promptMode,
          callback: function (resp) {
            if (!resp || resp.error) {
              reject(new Error((resp && (resp.error_description || resp.error)) || 'Google認証がキャンセルされました'));
              return;
            }
            if (!resp.code) {
              reject(new Error('Google認可コードを取得できませんでした'));
              return;
            }
            resolve({
              code: resp.code,
              scope: resp.scope || scope
            });
          },
          error_callback: function (err) {
            if (err && err.type === 'popup_failed_to_open') {
              var blockErr = new Error('ポップアップがブロックされました。下のボタンからもう一度お試しください。');
              blockErr.popupBlocked = true;
              reject(blockErr);
              return;
            }
            if (err && err.type === 'popup_closed') {
              reject(new Error('Googleログイン画面が閉じられました'));
              return;
            }
            reject(new Error((err && err.message) || 'Google認証ポップアップを開けませんでした'));
          }
        };
        if (hintEmail) {
          clientConfig.hint = hintEmail;
        }
        var codeClient = window.google.accounts.oauth2.initCodeClient(clientConfig);
        codeClient.requestCode();
      } catch (e) {
        reject(e);
      }
    });
  }

  async function requestGoogleAccessToken_() {
    var result = await requestScopedAccessToken_({
      scope: 'openid email profile',
      prompt: 'select_account'
    });
    return result.accessToken;
  }

  global.PassionMapGoogleAuth = {
    ensureGsiScript: ensureGoogleGsiScript_,
    getClientId: resolveGoogleClientId_,
    requestAccessToken: requestGoogleAccessToken_,
    requestScopedAccessToken: requestScopedAccessToken_,
    requestAuthorizationCode: requestAuthorizationCode_
  };

  var DEFAULT_LINE_CHANNEL_ID = '2012460474';
  async function resolveLineChannelId_(allowPromptSetup) {
    var cid = String(global.PASSION_MAP_LINE_CHANNEL_ID || DEFAULT_LINE_CHANNEL_ID || '').trim();
    if (!cid) {
      try { cid = String(localStorage.getItem('passionMapLineChannelId') || '').trim(); } catch (e) {}
    }
    if (cid) return cid;
    try {
      var res = await callGAS('getSignupOptions', {});
      if (res && res.lineChannelId) {
        cid = String(res.lineChannelId).trim();
        if (cid) {
          try { localStorage.setItem('passionMapLineChannelId', cid); } catch (e) {}
          return cid;
        }
      }
    } catch (e) {}

    if (!allowPromptSetup) return '';
    var inputId = window.prompt(
      '【初回設定 1/2】LINEログイン チャネルID（数字）を入力してください。\n※LINE Developers コンソールで作成した「LINEログイン」チャネルのチャネルIDを入力:',
      ''
    );
    var trimmedId = String(inputId || '').trim();
    if (!trimmedId) return '';
    if (!/^\d{6,20}$/.test(trimmedId)) {
      throw new Error('LINEチャネルIDは数字のみで入力してください');
    }
    var inputSecret = window.prompt(
      '【初回設定 2/2】LINEログイン チャネルシークレット（英数字）を入力してください:',
      ''
    );
    var trimmedSecret = String(inputSecret || '').trim();
    if (!trimmedSecret) return '';
    var saved = await callGAS('setLineChannelConfig', {
      orgId: 'default',
      channelId: trimmedId,
      channelSecret: trimmedSecret
    });
    if (!saved || !saved.success) {
      throw new Error((saved && saved.message) || 'LINEチャネル設定の保存に失敗しました');
    }
    try { localStorage.setItem('passionMapLineChannelId', trimmedId); } catch (e) {}
    return trimmedId;
  }

  function getCleanRedirectUri_() {
    return window.location.origin + window.location.pathname;
  }

  async function startLineRedirect_(opts) {
    var o = opts || {};
    var channelId = await resolveLineChannelId_(true);
    if (!channelId) {
      throw new Error('LINEログイン チャネルIDが未設定です');
    }
    if (o.useNativeBridge === true && global.PassionMapAndroidAuth && typeof global.PassionMapAndroidAuth.openGoogleAuth === 'function') {
      return new Promise(function (resolve, reject) {
        var settled = false;
        var resumeTimer = null;
        var returnScheme = resolveNativeReturnScheme_();
        var nativeRedirectUri = 'https://jounetsu-map.pages.dev/';
        var nativeState = 'pm_line_app_' + returnScheme + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);

        function cleanup() {
          if (resumeTimer) {
            clearTimeout(resumeTimer);
            resumeTimer = null;
          }
          try { delete global.__pmNativeGoogleAuthCallback; } catch (e1) { global.__pmNativeGoogleAuthCallback = null; }
          try { delete global.__pmNativeGoogleAuthResume; } catch (e2) { global.__pmNativeGoogleAuthResume = null; }
        }

        global.__pmNativeGoogleAuthCallback = function (fragmentStr) {
          if (settled) return;
          var sp = new URLSearchParams(String(fragmentStr || ''));
          var retState = sp.get('state') || '';
          if (retState && retState !== nativeState) return;
          settled = true;
          cleanup();
          var code = sp.get('code') || '';
          if (code) {
            resolve({
              code: code,
              redirectUri: sp.get('redirect_uri') || nativeRedirectUri,
              fromMode: o.fromMode || 'login',
              location: o.location || '',
              userName: o.userName || '',
              linkUserId: o.linkUserId || '',
              linkPassword: o.linkPassword || '',
              orgId: o.orgId || '',
              inviteCode: o.inviteCode || '',
              signupMode: o.signupMode || '',
              orgName: o.orgName || '',
              orgSlug: o.orgSlug || ''
            });
          } else {
            reject(new Error(sp.get('error') || 'LINE認証がキャンセルされました'));
          }
        };

        global.__pmNativeGoogleAuthResume = function () {
          if (settled || resumeTimer) return;
          resumeTimer = setTimeout(function () {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error('LINEログインがキャンセルされました'));
          }, 1200);
        };

        var nativeAuthUrl = 'https://jounetsu-map.pages.dev/app-google-auth.html'
          + '?mode=line'
          + '&client_id=' + encodeURIComponent(channelId)
          + '&redirect_uri=' + encodeURIComponent(nativeRedirectUri)
          + '&state=' + encodeURIComponent(nativeState)
          + '&return_scheme=' + encodeURIComponent(returnScheme);

        try {
          global.PassionMapAndroidAuth.openGoogleAuth(nativeAuthUrl);
        } catch (e) {
          if (!settled) {
            settled = true;
            cleanup();
            reject(e);
          }
        }
      });
    }
    var isJmguideReturn = o.returnTo === 'jmguide';
    var isInviteReturn = o.returnTo === 'invite';
    var redirectUri = (isJmguideReturn || isInviteReturn) ? (window.location.origin + '/') : getCleanRedirectUri_();
    var statePrefix = isJmguideReturn ? 'pm_line_jg_' : (isInviteReturn ? 'pm_line_inv_' : 'pm_line_');
    var state = statePrefix + Math.random().toString(36).slice(2) + '_' + Date.now().toString(36);
    try {
      sessionStorage.setItem('passionMapLineAuthPending', JSON.stringify({
        state: state,
        redirectUri: redirectUri,
        returnTo: o.returnTo || '',
        fromMode: o.fromMode || 'login',
        location: o.location || '',
        userName: o.userName || '',
        linkUserId: o.linkUserId || '',
        linkPassword: o.linkPassword || '',
        orgId: o.orgId || '',
        inviteCode: o.inviteCode || '',
        signupMode: o.signupMode || '',
        orgName: o.orgName || '',
        orgSlug: o.orgSlug || ''
      }));
    } catch (e) {}
    var authUrl =
      'https://access.line.me/oauth2/v2.1/authorize' +
      '?response_type=code' +
      '&client_id=' + encodeURIComponent(channelId) +
      '&redirect_uri=' + encodeURIComponent(redirectUri) +
      '&state=' + encodeURIComponent(state) +
      '&scope=profile%20openid';
    window.location.href = authUrl;
  }

  function consumeLineRedirectCallback_() {
    if (typeof window === 'undefined' || !window.location || !window.location.search) return null;
    var params = new URLSearchParams(window.location.search);
    var code = params.get('code');
    var state = params.get('state');
    var err = params.get('error');
    var errDesc = params.get('error_description');
    if (!code && !err) return null;
    if (state && state.indexOf('pm_line_') !== 0) return null;

    var pending = null;
    try {
      var raw = sessionStorage.getItem('passionMapLineAuthPending');
      if (raw) pending = JSON.parse(raw);
      sessionStorage.removeItem('passionMapLineAuthPending');
    } catch (e) {}

    try {
      params.delete('code');
      params.delete('state');
      params.delete('error');
      params.delete('error_description');
      params.delete('friendship_status_changed');
      var qs = params.toString();
      var cleanUrl = window.location.pathname + (qs ? '?' + qs : '') + (window.location.hash || '');
      window.history.replaceState({}, document.title, cleanUrl);
    } catch (e) {}

    if (err) {
      return { error: errDesc || err || 'LINE認証がキャンセルされました', pending: pending };
    }
    if (pending && pending.state && state && pending.state !== state) {
      return { error: 'LINE認証のstate検証に失敗しました。もう一度お試しください。', pending: pending };
    }
    var fallbackRedirectUri = (state && (state.indexOf('pm_line_jg_') === 0 || state.indexOf('pm_line_inv_') === 0))
      ? (window.location.origin + '/')
      : getCleanRedirectUri_();
    return {
      code: code,
      redirectUri: (pending && pending.redirectUri) || fallbackRedirectUri,
      fromMode: (pending && pending.fromMode) || 'login',
      location: (pending && pending.location) || '',
      userName: (pending && pending.userName) || '',
      linkUserId: (pending && pending.linkUserId) || '',
      linkPassword: (pending && pending.linkPassword) || '',
      orgId: (pending && pending.orgId) || '',
      inviteCode: (pending && pending.inviteCode) || '',
      signupMode: (pending && pending.signupMode) || '',
      orgName: (pending && pending.orgName) || '',
      orgSlug: (pending && pending.orgSlug) || ''
    };
  }

  function getUrlSearchParam_(key) {
    try {
      if (typeof window === 'undefined' || !window.location || !window.location.search) return '';
      var sp = new URLSearchParams(window.location.search);
      return String(sp.get(key) || '').trim();
    } catch (e) {
      return '';
    }
  }

  function getUrlOrgSlug_() {
    return getUrlSearchParam_('org').toLowerCase();
  }

  function getUrlInviteCode_() {
    return getUrlSearchParam_('invite').toUpperCase();
  }

  function getCurrentOrgSlug_() {
    var fromUrl = getUrlOrgSlug_();
    if (fromUrl) return fromUrl;
    try {
      if (typeof localStorage !== 'undefined') {
        var s = String(localStorage.getItem('passionMapOrgId') || localStorage.getItem('pMapAdminOrgId') || '').trim();
        if (s) return s;
      }
    } catch (e) {}
    return 'default';
  }

  function getCurrentOrgName_() {
    try {
      if (typeof localStorage !== 'undefined') {
        return String(localStorage.getItem('passionMapOrgName') || '').trim();
      }
    } catch (e) {}
    return '';
  }

  function setCurrentOrg_(slug, uuid, name, isAdmin) {
    var cleanSlug = String(slug || '').trim();
    var cleanUuid = String(uuid || '').trim();
    var cleanName = String(name || '').trim();
    try {
      if (typeof localStorage !== 'undefined') {
        if (cleanSlug) {
          localStorage.setItem('passionMapOrgId', cleanSlug);
          if (isAdmin) {
            localStorage.setItem('pMapAdminOrgId', cleanSlug);
          }
        }
        if (cleanUuid) {
          localStorage.setItem('passionMapOrgUuid', cleanUuid);
        }
        if (cleanName) {
          localStorage.setItem('passionMapOrgName', cleanName);
        }
      }
    } catch (e) {}
  }

  function getHomeOrg_() {
    try {
      if (typeof localStorage !== 'undefined') {
        return {
          id: String(localStorage.getItem('passionMapHomeOrgId') || '').trim(),
          slug: String(localStorage.getItem('passionMapHomeOrgSlug') || '').trim(),
          name: String(localStorage.getItem('passionMapHomeOrgName') || '').trim()
        };
      }
    } catch (e) {}
    return { id: '', slug: '', name: '' };
  }

  function setHomeOrg_(slug, uuid, name) {
    var cleanSlug = String(slug || '').trim();
    var cleanUuid = String(uuid || '').trim();
    var cleanName = String(name || '').trim();
    try {
      if (typeof localStorage !== 'undefined') {
        if (cleanUuid) localStorage.setItem('passionMapHomeOrgId', cleanUuid);
        if (cleanSlug) localStorage.setItem('passionMapHomeOrgSlug', cleanSlug);
        if (cleanName) localStorage.setItem('passionMapHomeOrgName', cleanName);
      }
    } catch (e) {}
  }

  function isCrossOrg_() {
    try {
      if (typeof localStorage === 'undefined') return false;
      var homeId = String(localStorage.getItem('passionMapHomeOrgId') || '').trim();
      var curId = String(localStorage.getItem('passionMapOrgUuid') || '').trim();
      if (homeId && curId) return homeId !== curId;
      var homeSlug = String(localStorage.getItem('passionMapHomeOrgSlug') || '').trim();
      var curSlug = String(localStorage.getItem('passionMapOrgId') || '').trim();
      if (homeSlug && curSlug) return homeSlug !== curSlug;
    } catch (e) {}
    return false;
  }

  function clearTenantCaches_() {
    var keys = [
      'passionMapInitData',
      'pMapAdminInitData',
      'passionMapScheduleData',
      'passionMapMachineAllData',
      'passionMapViewpointsCache',
      'passionMapClockIn',
      'passionMapClockInToday',
      'passionMapGpsUntil',
      'passionMapVoidedClockOut',
      'passionMapFuelChecks',
      'passionMapWorkDurationEst',
      'jmap_temp_work_record',
      'adminMachineTypeGroupMap',
      'pMapAdminLastLat',
      'pMapAdminLastLng',
      'pMapAdminLastZoom',
      'lastLat',
      'lastLng',
      'lastZoom'
    ];
    try {
      if (typeof localStorage !== 'undefined') {
        keys.forEach(function (k) {
          try { localStorage.removeItem(k); } catch (e1) {}
        });
        var toRemove = [];
        for (var i = 0; i < localStorage.length; i++) {
          var key = localStorage.key(i);
          if (key && key.indexOf('passionMapDayPlanCache:') === 0) {
            toRemove.push(key);
          }
        }
        toRemove.forEach(function (k) {
          try { localStorage.removeItem(k); } catch (e2) {}
        });
      }
    } catch (e) {}
  }

  function clearCurrentOrg_() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('passionMapOrgId');
        localStorage.removeItem('passionMapOrgUuid');
        localStorage.removeItem('passionMapOrgName');
        localStorage.removeItem('pMapAdminOrgId');
        localStorage.removeItem('passionMapHomeOrgId');
        localStorage.removeItem('passionMapHomeOrgSlug');
        localStorage.removeItem('passionMapHomeOrgName');
      }
    } catch (e) {}
  }

  var LOGIN_HISTORY_KEY_ = 'passionMapLoginHistory';
  var LOGIN_HISTORY_LABELS_ = {
    google: 'Google',
    line: 'LINE',
    password: 'スタッフID / メール'
  };
  var LOGIN_HISTORY_METHODS_ = {
    google: true,
    line: true,
    password: true
  };

  function readLoginHistory_() {
    try {
      if (typeof localStorage === 'undefined') return null;
      var raw = localStorage.getItem(LOGIN_HISTORY_KEY_);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      var lastMethod = String(parsed.lastMethod || '').trim();
      if (!LOGIN_HISTORY_METHODS_[lastMethod]) return null;
      var counts = parsed.counts && typeof parsed.counts === 'object' ? parsed.counts : {};
      var normCounts = {
        google: Math.max(0, Number(counts.google) || 0),
        line: Math.max(0, Number(counts.line) || 0),
        password: Math.max(0, Number(counts.password) || 0)
      };
      if (normCounts[lastMethod] < 1) normCounts[lastMethod] = 1;
      return {
        v: 1,
        lastMethod: lastMethod,
        lastAt: Math.max(0, Number(parsed.lastAt) || 0),
        counts: normCounts
      };
    } catch (e) {
      return null;
    }
  }

  function recordLoginHistory_(method) {
    var m = String(method || '').trim();
    if (!LOGIN_HISTORY_METHODS_[m]) return null;
    var cur = readLoginHistory_() || {
      v: 1,
      lastMethod: '',
      lastAt: 0,
      counts: { google: 0, line: 0, password: 0 }
    };
    var now = Date.now();
    if (cur.lastMethod === m && cur.lastAt > 0 && (now - cur.lastAt) < 3000) {
      return cur;
    }
    var next = {
      v: 1,
      lastMethod: m,
      lastAt: now,
      counts: {
        google: (cur.counts.google || 0) + (m === 'google' ? 1 : 0),
        line: (cur.counts.line || 0) + (m === 'line' ? 1 : 0),
        password: (cur.counts.password || 0) + (m === 'password' ? 1 : 0)
      }
    };
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LOGIN_HISTORY_KEY_, JSON.stringify(next));
      }
    } catch (e) {}
    return next;
  }

  function clearLoginHistory_() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(LOGIN_HISTORY_KEY_);
      }
    } catch (e) {}
  }

  function getLoginRecommendation_() {
    var data = readLoginHistory_();
    if (!data) return null;
    var method = data.lastMethod;
    var label = LOGIN_HISTORY_LABELS_[method] || method;
    var count = Number(data.counts[method] || 1);
    var isFrequent = count >= 2;
    return {
      method: method,
      label: label,
      count: count,
      totalCount: (data.counts.google || 0) + (data.counts.line || 0) + (data.counts.password || 0),
      lastAt: data.lastAt || 0,
      isFrequent: isFrequent,
      badgeText: isFrequent ? 'よく利用' : '前回ログイン',
      bannerText: isFrequent
        ? ('よく「' + label + '」でログインしています')
        : ('前回は「' + label + '」でログインしています')
    };
  }

  function ensureLoginHistoryStyle_() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById('pmLoginHistoryHintStyle')) return;
    var style = document.createElement('style');
    style.id = 'pmLoginHistoryHintStyle';
    style.textContent = [
      '.pm-lh-banner{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 11px;border-radius:11px;font-size:12px;line-height:1.45;text-align:left;margin:0 0 12px;box-sizing:border-box;}',
      '.pm-lh-banner.pm-lh-theme-dark{background:rgba(61,220,132,0.12);border:1px solid rgba(61,220,132,0.36);color:#d7f9e6;}',
      '.pm-lh-banner.pm-lh-theme-dark .pm-lh-method{color:#6df2a7;font-weight:800;}',
      '.pm-lh-banner.pm-lh-theme-dark .pm-lh-portal-link{color:#8be4b4;}',
      '.pm-lh-banner.pm-lh-theme-dark .pm-lh-clear{color:rgba(215,249,230,0.68);}',
      '.pm-lh-banner.pm-lh-theme-dark .pm-lh-clear:hover{color:#fff;background:rgba(255,255,255,0.12);}',
      '.pm-lh-banner.pm-lh-theme-light{background:#e8f5e9;border:1px solid #81c784;color:#1b5e20;}',
      '.pm-lh-banner.pm-lh-theme-light .pm-lh-method{color:#1b5e20;font-weight:800;}',
      '.pm-lh-banner.pm-lh-theme-light .pm-lh-portal-link{color:#1565c0;}',
      '.pm-lh-banner.pm-lh-theme-light .pm-lh-clear{color:rgba(27,94,32,0.62);}',
      '.pm-lh-banner.pm-lh-theme-light .pm-lh-clear:hover{color:#1b5e20;background:rgba(27,94,32,0.1);}',
      '.pm-lh-banner.pm-lh-theme-jmguide{background:var(--accent-soft,rgba(61,220,132,0.14));border:1px solid var(--accent-line,rgba(61,220,132,0.36));color:var(--text,#f1f6f3);}',
      '.pm-lh-banner.pm-lh-theme-jmguide .pm-lh-method{color:var(--accent,#3ddc84);font-weight:800;}',
      '.pm-lh-banner.pm-lh-theme-jmguide .pm-lh-portal-link{color:var(--accent,#3ddc84);}',
      '.pm-lh-banner.pm-lh-theme-jmguide .pm-lh-clear{color:var(--muted,#8ea095);}',
      '.pm-lh-banner.pm-lh-theme-jmguide .pm-lh-clear:hover{color:var(--text,#f1f6f3);background:var(--wash,rgba(255,255,255,0.08));}',
      '.pm-lh-banner-body{flex:1;min-width:0;word-break:break-word;}',
      '.pm-lh-portal-link{display:inline-block;margin-top:3px;font-weight:700;text-decoration:underline;font-size:11.5px;}',
      '.pm-lh-clear{flex-shrink:0;width:24px;height:24px;border:none;border-radius:50%;background:transparent;font-size:15px;line-height:1;padding:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:background 0.15s,color 0.15s;}',
      '.pm-lh-target{position:relative !important;overflow:visible !important;}',
      '.pm-lh-target-spaced{margin-top:6px !important;}',
      '.pm-lh-target.pm-lh-theme-dark{box-shadow:0 0 0 2px rgba(61,220,132,0.72),0 4px 14px rgba(61,220,132,0.18) !important;}',
      '.pm-lh-target.pm-lh-theme-light{box-shadow:0 0 0 2px #43a047,0 2px 8px rgba(67,160,71,0.22) !important;}',
      '.pm-lh-target.pm-lh-theme-jmguide{box-shadow:0 0 0 2px var(--accent,#3ddc84),0 0 0 5px var(--accent-glow,rgba(61,220,132,0.16)) !important;}',
      '.pm-lh-badge{position:absolute;top:-9px;right:10px;pointer-events:none;z-index:2;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:800;line-height:1.3;white-space:nowrap;letter-spacing:0.01em;}',
      '.pm-lh-badge.pm-lh-theme-dark{background:#3ddc84;color:#082012;box-shadow:0 2px 6px rgba(0,0,0,0.35);}',
      '.pm-lh-badge.pm-lh-theme-light{background:#2e7d32;color:#ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.22);}',
      '.pm-lh-badge.pm-lh-theme-jmguide{background:var(--accent,#3ddc84);color:var(--on-accent,#082012);box-shadow:0 2px 6px rgba(0,0,0,0.28);}',
      '.pm-lh-guest-pill{margin:0 auto 12px;padding:6px 12px;border-radius:999px;font-size:11.5px;font-weight:700;display:inline-flex;align-items:center;gap:5px;max-width:100%;box-sizing:border-box;line-height:1.35;}',
      '.pm-lh-guest-pill.pm-lh-theme-dark{background:rgba(61,220,132,0.12);border:1px solid rgba(61,220,132,0.36);color:#d7f9e6;}',
      '.pm-lh-guest-pill.pm-lh-theme-light{background:#e8f5e9;border:1px solid #81c784;color:#1b5e20;}',
      '.pm-lh-guest-pill.pm-lh-theme-jmguide{background:var(--accent-soft,rgba(61,220,132,0.14));border:1px solid var(--accent-line,rgba(61,220,132,0.36));color:var(--text,#f1f6f3);}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function resolveLhEl_(ref) {
    if (!ref || typeof document === 'undefined') return null;
    if (typeof ref === 'string') return document.querySelector(ref);
    if (ref.nodeType === 1) return ref;
    return null;
  }

  function escLhHtml_(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function applyLoginHistoryToUi_(opts) {
    if (typeof document === 'undefined') return;
    opts = opts || {};
    ensureLoginHistoryStyle_();
    var theme = (opts.theme === 'light' || opts.theme === 'jmguide') ? opts.theme : 'dark';
    var themeCls = 'pm-lh-theme-' + theme;
    var container = resolveLhEl_(opts.container);
    var guestContainer = resolveLhEl_(opts.guestContainer);
    var buttonsMap = (opts.buttons && typeof opts.buttons === 'object') ? opts.buttons : {};
    var allMethodKeys = ['google', 'line', 'password'];

    // Reset all candidate buttons idempotently
    allMethodKeys.forEach(function (k) {
      var btn = resolveLhEl_(buttonsMap[k]);
      if (!btn) return;
      btn.classList.remove('pm-lh-target', 'pm-lh-target-spaced', 'pm-lh-theme-dark', 'pm-lh-theme-light', 'pm-lh-theme-jmguide');
      var oldBadges = btn.querySelectorAll('[data-pm-lh-badge="1"]');
      for (var i = 0; i < oldBadges.length; i++) {
        if (oldBadges[i].parentNode) oldBadges[i].parentNode.removeChild(oldBadges[i]);
      }
    });

    if (container) {
      container.innerHTML = '';
      container.hidden = true;
      container.style.display = 'none';
    }
    if (guestContainer) {
      guestContainer.innerHTML = '';
      guestContainer.hidden = true;
      guestContainer.style.display = 'none';
    }

    var rec = getLoginRecommendation_();
    if (!rec) return;

    var targetBtn = resolveLhEl_(buttonsMap[rec.method]);

    if (container) {
      var prefixText = rec.isFrequent ? 'よく' : '前回は';
      var methodStrong = '<span class="pm-lh-method">「' + escLhHtml_(rec.label) + '」</span>';
      var portalLinkHtml = '';
      if (!targetBtn && opts.oauthPortalUrl && (rec.method === 'google' || rec.method === 'line')) {
        portalLinkHtml = '<br><a class="pm-lh-portal-link" href="' + escLhHtml_(opts.oauthPortalUrl) + '">総合案内所からログイン →</a>';
      }
      var banner = document.createElement('div');
      banner.className = 'pm-lh-banner ' + themeCls;
      banner.innerHTML =
        '<div class="pm-lh-banner-body">💡 ' + prefixText + methodStrong + 'でログインしています' + portalLinkHtml + '</div>' +
        '<button type="button" class="pm-lh-clear" aria-label="この端末のログイン履歴を消す" title="履歴を消す">×</button>';
      var clearBtn = banner.querySelector('.pm-lh-clear');
      if (clearBtn) {
        clearBtn.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          clearLoginHistory_();
          applyLoginHistoryToUi_(opts);
        });
      }
      container.appendChild(banner);
      container.hidden = false;
      container.style.display = '';
    }

    if (guestContainer) {
      var pill = document.createElement('div');
      pill.className = 'pm-lh-guest-pill ' + themeCls;
      pill.textContent = '💡 ' + rec.bannerText;
      guestContainer.appendChild(pill);
      guestContainer.hidden = false;
      guestContainer.style.display = '';
    }

    if (targetBtn) {
      targetBtn.classList.add('pm-lh-target', themeCls);
      if (rec.method === 'line' || rec.method === 'password') {
        targetBtn.classList.add('pm-lh-target-spaced');
      }
      var badge = document.createElement('span');
      badge.className = 'pm-lh-badge ' + themeCls;
      badge.setAttribute('data-pm-lh-badge', '1');
      badge.textContent = rec.badgeText;
      targetBtn.appendChild(badge);
    }
  }

  global.PassionMapLoginHistory = {
    KEY: LOGIN_HISTORY_KEY_,
    read: readLoginHistory_,
    record: recordLoginHistory_,
    clear: clearLoginHistory_,
    getRecommendation: getLoginRecommendation_,
    applyToLoginUi: applyLoginHistoryToUi_
  };

  /**
   * ログアウト時に GPS の延長を解除し、APK のバックグラウンド記録も止める。
   * tracking.js を読まないページ（ポータル・地図）からのログアウトでも効くよう、
   * 全ログアウト処理が通る clearSession() のイベントで受ける。
   * セッション切れ（ユーザー名は残る）では止めない。
   */
  function stopGpsOnLogout_(ev) {
    if (ev && ev.detail) return;
    try {
      if (!global.__pmLoggingOut && localStorage.getItem('passionMapUserName')) return;
      localStorage.removeItem('passionMapGpsUntil');
      localStorage.removeItem('passionMapVoidedClockOut');
    } catch (e) {}
    try {
      var bridge = global.PassionMapAndroidLocation;
      if (!bridge || typeof bridge.stopTracking !== 'function') return;
      var st = JSON.parse(bridge.getStatus() || '{}');
      if (st.running) bridge.stopTracking(true);
    } catch (e2) {
      console.warn('ログアウト時のGPS停止に失敗:', e2);
    }
  }
  if (typeof global.addEventListener === 'function') {
    global.addEventListener('passionmap:session-changed', stopGpsOnLogout_);
  }

  global.PassionMapOrg = {
    getUrlOrgSlug: getUrlOrgSlug_,
    getUrlInviteCode: getUrlInviteCode_,
    getCurrentOrgSlug: getCurrentOrgSlug_,
    getCurrentOrgName: getCurrentOrgName_,
    setCurrentOrg: setCurrentOrg_,
    getHomeOrg: getHomeOrg_,
    setHomeOrg: setHomeOrg_,
    isCrossOrg: isCrossOrg_,
    clearTenantCaches: clearTenantCaches_,
    clearCurrentOrg: clearCurrentOrg_
  };

  global.PassionMapLineAuth = {
    getChannelId: resolveLineChannelId_,
    startRedirect: startLineRedirect_,
    consumeCallback: consumeLineRedirectCallback_
  };

  global.GAS_URL = GAS_URL;
  global.callGAS = callGAS;
  global.abortCallGAS = abortCallGAS;
  global.preferGasWrites_ = preferGasWrites_;
  global.rememberDeletedPolygonIds_ = rememberDeletedPolygonIds_;
  global.filterDeletedPolygons_ = filterDeletedPolygons_;
  global.PassionMapApiRouter = {
    register: registerActionHandler,
    unregister: unregisterActionHandler,
    has: hasActionHandler,
    list: function () { return Object.keys(actionHandlers_); }
  };
})(typeof window !== 'undefined' ? window : this);

// ==========================================
// 📋 全画面共通: 画像ファイル入力へのクリップボード貼り付け対応
// ==========================================
(function initGlobalImageClipboardPaste_() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__passionMapImagePasteBound) return;
  window.__passionMapImagePasteBound = true;

  function isImageFileInput_(el) {
    if (!el || el.tagName !== 'INPUT' || el.type !== 'file' || el.disabled) return false;
    var acc = String(el.getAttribute('accept') || '').toLowerCase();
    return acc.indexOf('image') >= 0;
  }

  function isElementDisplayed_(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var cur = el;
    while (cur && cur.nodeType === 1) {
      var st = window.getComputedStyle(cur);
      if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
      cur = cur.parentElement;
    }
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function getVisibleAnchor_(inp) {
    if (isElementDisplayed_(inp)) return inp;
    var lbl = inp.closest ? inp.closest('label') : null;
    if (lbl && isElementDisplayed_(lbl)) return lbl;
    return null;
  }

  function getTopZIndex_(el) {
    var maxZ = 0;
    var cur = el;
    while (cur && cur.nodeType === 1) {
      var st = window.getComputedStyle(cur);
      var z = parseInt(st.zIndex, 10);
      if (!isNaN(z) && z > maxZ) maxZ = z;
      cur = cur.parentElement;
    }
    return maxZ;
  }

  function notifyPaste_(msg, isWarn) {
    if (typeof window.showToast === 'function') {
      try { window.showToast(msg); return; } catch (e) { }
    }
    if (isWarn && typeof window.customAlert === 'function') {
      try { window.customAlert(msg); return; } catch (e2) { }
    }
    if (isWarn) {
      try { alert(msg); } catch (e3) { }
    }
  }

  function applyImageFilesToInput_(inp, imageFiles, customMsg) {
    if (!inp || !imageFiles || !imageFiles.length) return false;
    if (typeof DataTransfer === 'undefined') return false;
    var dt = new DataTransfer();
    var limit = inp.multiple ? imageFiles.length : 1;
    for (var i = 0; i < limit; i++) {
      dt.items.add(imageFiles[i]);
    }
    try {
      inp.files = dt.files;
    } catch (e) {
      return false;
    }
    var msg = customMsg || '📋 クリップボードから画像を貼り付けました';
    try {
      inp.setAttribute('data-pm-last-source-msg', msg);
    } catch (eAttr) { }
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    if (inp.getAttribute('data-pm-dedup-async') !== '1') {
      notifyPaste_(msg, false);
    }
    return true;
  }

  // ==========================================
  // 🌈 全画面共通: Googleフォトから選択 (Photos Picker API)
  // ==========================================
  var GPHOTOS_SCOPE = 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly';
  var GPHOTOS_LINK_SCOPE = GPHOTOS_SCOPE + ' openid email';
  var GPHOTOS_CLIENT_TOKEN_KEY_ = 'pmGPhotosClientToken_v1';
  var GPHOTOS_SVG_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" style="flex-shrink:0;">' +
    '<path fill="#F4B400" d="M12 12H5.5a4.5 4.5 0 0 1 4.5-4.5c1.1 0 2 .9 2 2V12z"/>' +
    '<path fill="#DB4437" d="M12 12V5.5A4.5 4.5 0 0 1 16.5 10c0 1.1-.9 2-2 2H12z"/>' +
    '<path fill="#4285F4" d="M12 12h6.5a4.5 4.5 0 0 1-4.5 4.5c-1.1 0-2-.9-2-2V12z"/>' +
    '<path fill="#0F9D58" d="M12 12v6.5A4.5 4.5 0 0 1 7.5 14c0-1.1.9-2 2-2H12z"/>' +
    '</svg>';
  var gphotosTokenCache_ = { userSub: '', token: '', expMs: 0 };
  var gphotosStatusCache_ = null;
  var activeGPhotosRun_ = null;

  function getSupabaseEdgeConfig_() {
    var cfg = window.PASSION_MAP_BACKEND_CONFIG;
    if ((!cfg || !cfg.supabaseUrl) && window.PassionMapSupabaseBridge && typeof window.PassionMapSupabaseBridge.getConfig === 'function') {
      cfg = window.PassionMapSupabaseBridge.getConfig();
    }
    var supabaseUrl = String((cfg && cfg.supabaseUrl) || '').replace(/\/+$/, '');
    var anonKey = String((cfg && cfg.supabaseAnonKey) || '').trim();
    var accessToken = '';
    if (window.PassionMapSupabaseBridge && typeof window.PassionMapSupabaseBridge.getAccessToken === 'function') {
      accessToken = String(window.PassionMapSupabaseBridge.getAccessToken() || '').trim();
    }
    if (!accessToken) {
      try {
        var rawSess = localStorage.getItem('passionMapSupabaseSession');
        if (rawSess) {
          var parsedSess = JSON.parse(rawSess);
          accessToken = String((parsedSess && parsedSess.access_token) || '').trim();
        }
      } catch (e) { }
    }
    return { supabaseUrl: supabaseUrl, anonKey: anonKey, accessToken: accessToken };
  }

  function getCurrentSupabaseUserSub_() {
    try {
      var tok = getSupabaseEdgeConfig_().accessToken;
      if (!tok) return '';
      var parts = tok.split('.');
      if (parts.length < 2) return '';
      var b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var payload = JSON.parse(atob(b64));
      return String((payload && payload.sub) || '');
    } catch (e) {
      return '';
    }
  }

  function readValidClientToken_(userSub) {
    var sub = String(userSub || '');
    if (gphotosTokenCache_.token && Date.now() < gphotosTokenCache_.expMs && (!sub || !gphotosTokenCache_.userSub || gphotosTokenCache_.userSub === sub)) {
      return gphotosTokenCache_.token;
    }
    try {
      var raw = localStorage.getItem(GPHOTOS_CLIENT_TOKEN_KEY_);
      if (!raw) return '';
      var entry = JSON.parse(raw);
      if (!entry || !entry.token || !entry.expMs) return '';
      if (Date.now() >= Number(entry.expMs) - 60000) {
        localStorage.removeItem(GPHOTOS_CLIENT_TOKEN_KEY_);
        return '';
      }
      if (sub && entry.userSub && entry.userSub !== sub) {
        return '';
      }
      gphotosTokenCache_.userSub = String(entry.userSub || sub);
      gphotosTokenCache_.token = String(entry.token);
      gphotosTokenCache_.expMs = Number(entry.expMs);
      return gphotosTokenCache_.token;
    } catch (e) {
      return '';
    }
  }

  function writeClientToken_(userSub, token, expMs) {
    gphotosTokenCache_.userSub = String(userSub || '');
    gphotosTokenCache_.token = String(token || '');
    gphotosTokenCache_.expMs = Number(expMs) || 0;
    try {
      localStorage.setItem(GPHOTOS_CLIENT_TOKEN_KEY_, JSON.stringify({
        userSub: gphotosTokenCache_.userSub,
        token: gphotosTokenCache_.token,
        expMs: gphotosTokenCache_.expMs
      }));
    } catch (e) { }
  }

  function clearGPhotosTokenCache_() {
    gphotosTokenCache_.userSub = '';
    gphotosTokenCache_.token = '';
    gphotosTokenCache_.expMs = 0;
    try { localStorage.removeItem(GPHOTOS_CLIENT_TOKEN_KEY_); } catch (e) { }
  }

  async function callGooglePhotosProxy_(bodyObj, expectBlob, _retried) {
    var cfg = getSupabaseEdgeConfig_();
    if (!cfg.supabaseUrl || !cfg.anonKey) {
      throw new Error('Supabase の接続設定が見つかりません。画面を再読み込みしてください。');
    }
    if (!cfg.accessToken && !_retried && window.PassionMapSupabaseBridge && typeof window.PassionMapSupabaseBridge.refreshSession === 'function') {
      await window.PassionMapSupabaseBridge.refreshSession().catch(function () { return null; });
      cfg = getSupabaseEdgeConfig_();
    }
    if (!cfg.accessToken) {
      throw new Error('ログインセッションが見つかりません。ログインしてからお試しください。');
    }

    var res = await fetch(cfg.supabaseUrl + '/functions/v1/google-photos-proxy', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.anonKey,
        Authorization: 'Bearer ' + cfg.accessToken
      },
      body: JSON.stringify(bodyObj || {})
    });

    if (res.status === 401 && !_retried && window.PassionMapSupabaseBridge && typeof window.PassionMapSupabaseBridge.refreshSession === 'function') {
      var refreshed = await window.PassionMapSupabaseBridge.refreshSession().catch(function () { return null; });
      if (refreshed) {
        return await callGooglePhotosProxy_(bodyObj, expectBlob, true);
      }
    }

    if (expectBlob && res.ok) {
      return await res.blob();
    }

    var json = await res.json().catch(function () { return null; });
    if (!res.ok) {
      var err = new Error((json && (json.error || json.message)) || ('Googleフォト通信エラー (' + res.status + ')'));
      err.httpStatus = res.status;
      err.googleStatus = json && json.googleStatus ? Number(json.googleStatus) : 0;
      err.needsAuth = !!(json && json.needsAuth);
      err.reason = (json && json.reason) ? String(json.reason) : '';
      err.code = (json && json.code) ? String(json.code) : '';
      err.needsConsent = !!(json && json.needsConsent);
      if (json && typeof json.serverOAuthEnabled === 'boolean') {
        err.serverOAuthEnabled = json.serverOAuthEnabled;
      }
      throw err;
    }
    return json || {};
  }

  async function fetchGPhotosStatus_(force) {
    var userSub = getCurrentSupabaseUserSub_();
    if (!force && gphotosStatusCache_ && gphotosStatusCache_.userSub === userSub && (Date.now() - gphotosStatusCache_.fetchedAt) < 5 * 60 * 1000) {
      return gphotosStatusCache_;
    }
    var res = await callGooglePhotosProxy_({ op: 'status' }, false);
    gphotosStatusCache_ = {
      userSub: userSub,
      fetchedAt: Date.now(),
      serverOAuthEnabled: !!res.serverOAuthEnabled,
      linked: !!res.linked,
      googleEmail: String(res.googleEmail || '').trim(),
      memberEmail: String(res.memberEmail || '').trim(),
      migrationRequired: !!res.migrationRequired
    };
    return gphotosStatusCache_;
  }

  function parsePollIntervalMs_(pollingConfig) {
    var raw = pollingConfig && pollingConfig.pollInterval ? String(pollingConfig.pollInterval) : '';
    var m = raw.match(/([\d.]+)/);
    var sec = m ? parseFloat(m[1]) : 2;
    if (!isFinite(sec) || sec <= 0) sec = 2;
    return Math.min(5000, Math.max(1500, Math.round(sec * 1000)));
  }

  function isStandaloneDisplay_() {
    try {
      if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
      if (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches) return true;
    } catch (e) { }
    return !!(window.navigator && window.navigator.standalone);
  }

  function isIosDevice_() {
    var ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return true;
    return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  }

  function buildAutoClosePickerUrl_(pickerUri) {
    var raw = String(pickerUri || '').trim();
    if (!raw) return '';
    try {
      var u = new URL(raw);
      var path = u.pathname.replace(/\/autoclose\/?$/i, '').replace(/\/+$/, '');
      u.pathname = path + '/autoclose';
      return u.toString();
    } catch (e) {
      return raw.replace(/\/autoclose\/?$/i, '').replace(/\/+$/, '') + '/autoclose';
    }
  }

  function openGPhotosBlankPopup_() {
    try {
      var w = window.open('', 'pmGPhotosPicker');
      if (w) {
        try {
          w.document.open();
          w.document.write(
            '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
            '<title>Googleフォトを開いています...</title>' +
            '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:sans-serif;background:#f8f9fa;color:#202124;text-align:center;padding:24px;box-sizing:border-box;}</style>' +
            '</head><body><div><div style="font-size:16px;font-weight:bold;margin-bottom:8px;">Googleフォトを開いています...</div><div style="font-size:13px;color:#5f6368;">そのままお待ちください。</div></div></body></html>'
          );
          w.document.close();
        } catch (eDoc) { }
      }
      return w || null;
    } catch (e) {
      return null;
    }
  }

  function ensureGooglePhotosModal_() {
    var modal = document.getElementById('passionMapGPhotosModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'passionMapGPhotosModal';
    modal.style.cssText = 'display:none; position:fixed; inset:0; z-index:999999; background:rgba(0,0,0,0.62); align-items:center; justify-content:center; padding:16px; box-sizing:border-box;';
    modal.innerHTML =
      '<div style="background:#fff; width:100%; max-width:380px; border-radius:14px; overflow:hidden; box-shadow:0 12px 36px rgba(0,0,0,0.32); font-family:sans-serif;">' +
        '<div style="display:flex; align-items:center; justify-content:space-between; padding:13px 16px; border-bottom:1px solid #eceff1; background:#fafafa;">' +
          '<div style="display:flex; align-items:center; gap:8px; font-weight:bold; font-size:15px; color:#202124;">' + GPHOTOS_SVG_ICON + '<span>Googleフォトから選択</span></div>' +
          '<button type="button" id="pmGPhotosCloseX" aria-label="閉じる" style="border:none; background:transparent; font-size:20px; line-height:1; color:#5f6368; cursor:pointer; padding:2px 6px;">×</button>' +
        '</div>' +
        '<div style="padding:18px 16px 16px; text-align:center;">' +
          '<div id="pmGPhotosAccountBar" style="display:none; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px; margin-bottom:12px; background:#f8f9fa; border:1px solid #e8eaed; border-radius:8px; font-size:11px; color:#5f6368; text-align:left;">' +
            '<span id="pmGPhotosAccountText" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"></span>' +
            '<button type="button" id="pmGPhotosUnlinkBtn" style="flex-shrink:0; border:1px solid #dadce0; background:#fff; color:#5f6368; border-radius:6px; padding:3px 7px; font-size:11px; cursor:pointer;">連携解除</button>' +
          '</div>' +
          '<div id="pmGPhotosStatus" style="font-size:14px; font-weight:bold; color:#202124; line-height:1.5; margin-bottom:8px;">準備中...</div>' +
          '<div id="pmGPhotosSub" style="font-size:12px; color:#5f6368; line-height:1.5; margin-bottom:14px;"></div>' +
          '<a id="pmGPhotosOpenLink" href="#" target="_blank" style="display:none; width:100%; box-sizing:border-box; padding:12px 14px; background:#1a73e8; color:#fff; border-radius:9px; text-decoration:none; font-weight:bold; font-size:14px; margin-bottom:10px; box-shadow:0 2px 6px rgba(26,115,232,0.3);">Googleフォトを開く</a>' +
          '<button type="button" id="pmGPhotosActionBtn" style="display:none; width:100%; box-sizing:border-box; padding:11px 14px; background:#1a73e8; color:#fff; border:none; border-radius:9px; font-weight:bold; font-size:13px; margin-bottom:10px; cursor:pointer;"></button>' +
          '<div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap; margin-top:4px;">' +
            '<button type="button" id="pmGPhotosSwitchBtn" style="flex:1; min-width:130px; padding:9px 10px; border:1px solid #dadce0; background:#fff; color:#3c4043; border-radius:8px; font-size:12px; font-weight:bold; cursor:pointer;">別のアカウント</button>' +
            '<button type="button" id="pmGPhotosCancelBtn" style="flex:1; min-width:100px; padding:9px 10px; border:none; background:#f1f3f4; color:#3c4043; border-radius:8px; font-size:12px; font-weight:bold; cursor:pointer;">キャンセル</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    return modal;
  }

  function closeGooglePhotosModal_() {
    var modal = document.getElementById('passionMapGPhotosModal');
    if (modal) modal.style.display = 'none';
  }

  function formatGPhotosErrorMessage_(err) {
    var msg = String((err && err.message) || err || 'エラーが発生しました');
    if (err && err.googleStatus === 403) {
      return 'Google Photos Picker APIの権限がありません。Google Cloud ConsoleでAPI有効化・スコープ追加・テストユーザー登録をご確認ください。';
    }
    return msg;
  }

  function waitForActionButtonClick_(actionBtn, run, labelText, styleCss) {
    return new Promise(function (resolve, reject) {
      if (!actionBtn) {
        reject(new Error('操作ボタンが見つかりません'));
        return;
      }
      var settled = false;
      var prevAbort = run.onAbortCallback;
      run.onAbortCallback = function (err) {
        if (!settled) {
          settled = true;
          actionBtn.onclick = null;
          actionBtn.style.display = 'none';
          reject(err || new Error('__CANCELLED__'));
        }
        if (typeof prevAbort === 'function') prevAbort(err);
      };
      actionBtn.style.cssText = styleCss || 'display:block; width:100%; box-sizing:border-box; padding:12px 14px; background:#1a73e8; color:#fff; border:none; border-radius:9px; font-weight:bold; font-size:14px; margin-bottom:10px; cursor:pointer; box-shadow:0 2px 6px rgba(26,115,232,0.3);';
      actionBtn.textContent = labelText;
      actionBtn.style.display = 'block';
      actionBtn.onclick = function (ev) {
        ev.preventDefault();
        if (settled) return;
        settled = true;
        actionBtn.onclick = null;
        actionBtn.style.display = 'none';
        run.onAbortCallback = prevAbort || null;
        resolve();
      };
    });
  }

  async function obtainGPhotosToken_(forceSelectAccount, hintEmail, run, setUiFn, actionBtn) {
    var userSub = getCurrentSupabaseUserSub_();
    if (!forceSelectAccount) {
      var cached = readValidClientToken_(userSub);
      if (cached) return cached;
    }
    if (!window.PassionMapGoogleAuth || typeof window.PassionMapGoogleAuth.requestScopedAccessToken !== 'function') {
      throw new Error('Google認証機能が読み込まれていません');
    }
    var tokenResp;
    try {
      tokenResp = await window.PassionMapGoogleAuth.requestScopedAccessToken({
        scope: GPHOTOS_SCOPE,
        prompt: forceSelectAccount ? 'select_account' : '',
        hint: forceSelectAccount ? '' : (hintEmail || '')
      });
    } catch (err) {
      if (err && err.popupBlocked && actionBtn && run && !run.aborted) {
        if (setUiFn) {
          setUiFn('Googleアカウントの確認が必要です', '下のボタンを押してGoogleフォトの許可を完了してください。', '');
        }
        await waitForActionButtonClick_(actionBtn, run, 'Googleアカウントで続行');
        if (run.aborted) throw new Error('__CANCELLED__');
        tokenResp = await window.PassionMapGoogleAuth.requestScopedAccessToken({
          scope: GPHOTOS_SCOPE,
          prompt: forceSelectAccount ? 'select_account' : '',
          hint: forceSelectAccount ? '' : (hintEmail || '')
        });
      } else {
        throw err;
      }
    }
    var expMs = Date.now() + Math.max(60, (tokenResp.expiresIn || 3500) - 90) * 1000;
    writeClientToken_(userSub, tokenResp.accessToken, expMs);
    return tokenResp.accessToken;
  }

  async function ensureServerLinked_(status, forceSelect, run, setUiFn, actionBtn) {
    if (!window.PassionMapGoogleAuth || typeof window.PassionMapGoogleAuth.requestAuthorizationCode !== 'function') {
      throw new Error('Googleアカウント連携機能が読み込まれていません');
    }
    var hintEmail = forceSelect ? '' : String((status && (status.googleEmail || status.memberEmail)) || '').trim();
    var reqOpts = {
      scope: GPHOTOS_LINK_SCOPE,
      selectAccount: !!forceSelect,
      prompt: forceSelect ? 'select_account consent' : 'consent',
      hint: hintEmail
    };
    if (setUiFn) {
      setUiFn(
        forceSelect ? 'Googleアカウントを選び直してください' : '初回のみGoogleアカウントを連携します',
        '情熱MAPのアカウントに紐づけると、次回からログインなしで開けます。',
        ''
      );
    }
    var codeResp;
    try {
      codeResp = await window.PassionMapGoogleAuth.requestAuthorizationCode(reqOpts);
    } catch (err) {
      if (err && err.popupBlocked && actionBtn && run && !run.aborted) {
        if (setUiFn) {
          setUiFn('Googleアカウント連携を開きます', '下のボタンを押してGoogleフォトの許可を完了してください（初回のみ）。', '');
        }
        await waitForActionButtonClick_(actionBtn, run, 'Googleアカウントを連携する');
        if (run.aborted) throw new Error('__CANCELLED__');
        codeResp = await window.PassionMapGoogleAuth.requestAuthorizationCode(reqOpts);
      } else {
        throw err;
      }
    }
    if (run && run.aborted) throw new Error('__CANCELLED__');
    if (setUiFn) {
      setUiFn('Googleアカウントを連携中...', '情熱MAPアカウントに紐づけています。', '');
    }
    var linkRes = await callGooglePhotosProxy_({
      op: 'link_code',
      code: codeResp.code
    }, false);
    var userSub = getCurrentSupabaseUserSub_();
    gphotosStatusCache_ = {
      userSub: userSub,
      fetchedAt: Date.now(),
      serverOAuthEnabled: true,
      linked: !!linkRes.linked,
      googleEmail: String(linkRes.googleEmail || '').trim(),
      memberEmail: String((status && status.memberEmail) || '').trim(),
      migrationRequired: false
    };
    return gphotosStatusCache_;
  }

  function buildSafePhotoFile_(blob, mediaItem, index) {
    var mf = (mediaItem && mediaItem.mediaFile) || {};
    var mime = String(blob.type || mf.mimeType || 'image/jpeg').split(';')[0].trim().toLowerCase();
    if (mime.indexOf('image/') !== 0) mime = 'image/jpeg';
    var extMap = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'jpg' };
    var ext = extMap[mime] || 'jpg';
    var rawName = String(mf.filename || '').trim().replace(/[\\/:*?"<>|]/g, '_');
    if (!rawName) {
      rawName = 'gphoto_' + Date.now() + '_' + (index + 1) + '.' + ext;
    } else if (!/\.[a-z0-9]{2,5}$/i.test(rawName)) {
      rawName += '.' + ext;
    } else if (mime === 'image/jpeg' && /\.(heic|heif)$/i.test(rawName)) {
      rawName = rawName.replace(/\.(heic|heif)$/i, '.jpg');
    }
    var f = new File([blob], rawName, { type: mime });
    if (mediaItem && mediaItem.id) {
      var gpId = String(mediaItem.id);
      try { f._pmGPhotoId = gpId; } catch (eProp) { }
      try {
        var nowMs = Date.now();
        var cache = Array.isArray(window._pmGPhotoMetaCache) ? window._pmGPhotoMetaCache : [];
        cache = cache.filter(function (entry) { return entry && (nowMs - entry.ts) < 5 * 60 * 1000; });
        cache.push({ key: f.name + '|' + f.size, gphotoId: gpId, ts: nowMs });
        if (cache.length > 60) cache = cache.slice(-60);
        window._pmGPhotoMetaCache = cache;
      } catch (eCache) { }
    }
    return f;
  }

  async function pickImagesFromGooglePhotos_(opts) {
    opts = opts || {};
    var maxItems = opts.multiple ? 20 : 1;
    if (activeGPhotosRun_) {
      activeGPhotosRun_.abort(false);
    }

    var modal = ensureGooglePhotosModal_();
    var statusEl = document.getElementById('pmGPhotosStatus');
    var subEl = document.getElementById('pmGPhotosSub');
    var openLinkEl = document.getElementById('pmGPhotosOpenLink');
    var actionBtn = document.getElementById('pmGPhotosActionBtn');
    var accountBar = document.getElementById('pmGPhotosAccountBar');
    var accountTextEl = document.getElementById('pmGPhotosAccountText');
    var unlinkBtn = document.getElementById('pmGPhotosUnlinkBtn');
    var switchBtn = document.getElementById('pmGPhotosSwitchBtn');
    var cancelBtn = document.getElementById('pmGPhotosCancelBtn');
    var closeXBtn = document.getElementById('pmGPhotosCloseX');

    var run = {
      aborted: false,
      sessionId: '',
      googleToken: '',
      useServerAuth: false,
      popup: null,
      timerId: null,
      popupWatchId: null,
      cleanupListeners: null,
      onAbortCallback: null,
      abort: function (closeUi, abortErr) {
        if (this.aborted) return;
        this.aborted = true;
        if (this.timerId) {
          clearTimeout(this.timerId);
          this.timerId = null;
        }
        if (this.popupWatchId) {
          clearInterval(this.popupWatchId);
          this.popupWatchId = null;
        }
        if (typeof this.cleanupListeners === 'function') {
          try { this.cleanupListeners(); } catch (e) { }
          this.cleanupListeners = null;
        }
        if (this.popup && !this.popup.closed) {
          try { this.popup.close(); } catch (e2) { }
        }
        if (typeof this.onAbortCallback === 'function') {
          var cb = this.onAbortCallback;
          this.onAbortCallback = null;
          try { cb(abortErr || new Error('__CANCELLED__')); } catch (e3) { }
        }
        if (this.sessionId && (this.useServerAuth || this.googleToken) && !this.keepSession) {
          var sid = this.sessionId;
          var delPayload = { op: 'delete_session', sessionId: sid };
          if (!this.useServerAuth && this.googleToken) {
            delPayload.googleAccessToken = this.googleToken;
          }
          callGooglePhotosProxy_(delPayload, false).catch(function () { });
          this.sessionId = '';
        }
        if (closeUi !== false) closeGooglePhotosModal_();
      }
    };
    activeGPhotosRun_ = run;

    function setUi(statusText, subText, openHref) {
      if (statusEl) statusEl.textContent = statusText || '';
      if (subEl) subEl.textContent = subText || '';
      if (actionBtn) {
        actionBtn.style.display = 'none';
        actionBtn.onclick = null;
      }
      if (openLinkEl) {
        openLinkEl.onclick = null;
        openLinkEl.target = '_blank';
        openLinkEl.removeAttribute('rel');
        openLinkEl.textContent = 'Googleフォトを開く';
        if (openHref) {
          openLinkEl.href = openHref;
          openLinkEl.style.display = 'block';
        } else {
          openLinkEl.style.display = 'none';
          openLinkEl.href = '#';
        }
      }
    }

    function updateAccountBar(emailText, canUnlink) {
      if (!accountBar || !accountTextEl || !unlinkBtn) return;
      if (canUnlink) {
        accountTextEl.textContent = emailText ? ('連携中: ' + emailText) : 'Googleアカウント連携済み';
        accountBar.style.display = 'flex';
        unlinkBtn.disabled = false;
        unlinkBtn.onclick = async function (ev) {
          ev.preventDefault();
          unlinkBtn.disabled = true;
          try {
            await callGooglePhotosProxy_({ op: 'unlink' }, false);
          } catch (e) { }
          gphotosStatusCache_ = null;
          clearGPhotosTokenCache_();
          run.keepSession = false;
          var errCancel = new Error('__CANCELLED__');
          run.abort(true, errCancel);
          if (cancelRejectFn) cancelRejectFn(errCancel);
          notifyPaste_('Googleフォトのアカウント連携を解除しました', false);
        };
      } else {
        accountBar.style.display = 'none';
        unlinkBtn.onclick = null;
      }
    }

    // ユーザータップ同期内でポップアップを事前確保（認証不要と見込まれる場合）
    var curSub = getCurrentSupabaseUserSub_();
    var cachedStatus = (gphotosStatusCache_ && gphotosStatusCache_.userSub === curSub && (Date.now() - gphotosStatusCache_.fetchedAt) < 5 * 60 * 1000)
      ? gphotosStatusCache_
      : null;
    var hasValidClientToken = !!readValidClientToken_(curSub);
    var canSkipAuth = !opts.forceAccountSelect && (
      (cachedStatus && cachedStatus.serverOAuthEnabled && cachedStatus.linked) ||
      (cachedStatus && !cachedStatus.serverOAuthEnabled && hasValidClientToken) ||
      (!cachedStatus && hasValidClientToken)
    );
    var prePopup = null;
    if (canSkipAuth && !(isIosDevice_() && isStandaloneDisplay_())) {
      prePopup = openGPhotosBlankPopup_();
      if (prePopup) run.popup = prePopup;
    }

    var cancelRejectFn = null;
    var onCancelClick = function () {
      run.keepSession = false;
      var errCancel = new Error('__CANCELLED__');
      run.abort(true, errCancel);
      if (cancelRejectFn) cancelRejectFn(errCancel);
    };
    var onSwitchClick = function () {
      clearGPhotosTokenCache_();
      run.keepSession = false;
      var errSwitch = new Error('__SWITCH_ACCOUNT__');
      run.abort(true, errSwitch);
      if (cancelRejectFn) cancelRejectFn(errSwitch);
    };
    if (cancelBtn) cancelBtn.onclick = onCancelClick;
    if (closeXBtn) closeXBtn.onclick = onCancelClick;
    if (switchBtn) switchBtn.onclick = onSwitchClick;

    updateAccountBar('', false);
    modal.style.display = 'flex';
    setUi('Googleアカウントを確認中...', '初回のみGoogleの許可画面が開きます。', '');

    try {
      var status = cachedStatus || await fetchGPhotosStatus_(false);
      if (run.aborted) return [];

      var sessionRes;
      if (status && status.serverOAuthEnabled) {
        run.useServerAuth = true;
        if (!status.linked || opts.forceAccountSelect) {
          if (prePopup && !prePopup.closed) {
            try { prePopup.close(); } catch (eClose) { }
            prePopup = null;
            run.popup = null;
          }
          status = await ensureServerLinked_(status, !!opts.forceAccountSelect, run, setUi, actionBtn);
          if (run.aborted) return [];
        }
        updateAccountBar(status.googleEmail, !!status.linked);
        setUi('Googleフォトの選択画面を準備中...', '', '');
        try {
          sessionRes = await callGooglePhotosProxy_({
            op: 'create_session',
            maxItemCount: maxItems
          }, false);
        } catch (sessErr) {
          if (sessErr && sessErr.needsAuth && !run.aborted) {
            if (prePopup && !prePopup.closed) {
              try { prePopup.close(); } catch (eClose2) { }
              prePopup = null;
              run.popup = null;
            }
            if (gphotosStatusCache_) gphotosStatusCache_.linked = false;
            status.linked = false;
            updateAccountBar('', false);
            status = await ensureServerLinked_(status, false, run, setUi, actionBtn);
            if (run.aborted) return [];
            updateAccountBar(status.googleEmail, !!status.linked);
            setUi('Googleフォトの選択画面を準備中...', '', '');
            sessionRes = await callGooglePhotosProxy_({
              op: 'create_session',
              maxItemCount: maxItems
            }, false);
          } else {
            throw sessErr;
          }
        }
      } else {
        run.useServerAuth = false;
        var hintEmail = (status && (status.googleEmail || status.memberEmail)) || '';
        if (opts.forceAccountSelect && prePopup && !prePopup.closed) {
          try { prePopup.close(); } catch (eClose3) { }
          prePopup = null;
          run.popup = null;
        }
        if (!readValidClientToken_(curSub) && prePopup && !prePopup.closed) {
          try { prePopup.close(); } catch (eClose4) { }
          prePopup = null;
          run.popup = null;
        }
        run.googleToken = await obtainGPhotosToken_(!!opts.forceAccountSelect, hintEmail, run, setUi, actionBtn);
        if (run.aborted) return [];

        setUi('Googleフォトの選択画面を準備中...', '', '');
        try {
          sessionRes = await callGooglePhotosProxy_({
            op: 'create_session',
            googleAccessToken: run.googleToken,
            maxItemCount: maxItems
          }, false);
        } catch (sessErr2) {
          if (sessErr2 && (sessErr2.googleStatus === 401 || sessErr2.needsAuth) && !run.aborted) {
            clearGPhotosTokenCache_();
            if (prePopup && !prePopup.closed) {
              try { prePopup.close(); } catch (eClose5) { }
              prePopup = null;
              run.popup = null;
            }
            run.googleToken = await obtainGPhotosToken_(false, hintEmail, run, setUi, actionBtn);
            if (run.aborted) return [];
            sessionRes = await callGooglePhotosProxy_({
              op: 'create_session',
              googleAccessToken: run.googleToken,
              maxItemCount: maxItems
            }, false);
          } else {
            throw sessErr2;
          }
        }
      }
      if (run.aborted) return [];

      var sessionId = String(sessionRes.id || '').trim();
      var pickerUri = String(sessionRes.pickerUri || '').trim();
      if (!sessionId || !pickerUri) {
        throw new Error('Googleフォトの選択URLを取得できませんでした');
      }
      run.sessionId = sessionId;
      if (run.useServerAuth && sessionRes.googleEmail) {
        updateAccountBar(sessionRes.googleEmail, true);
      }

      var openUrl = buildAutoClosePickerUrl_(pickerUri);
      var iosHome = isIosDevice_() && isStandaloneDisplay_();
      setUi(
        'Googleフォトで写真を選び、右上の「完了」を押してください',
        iosHome
          ? 'iPhoneのホーム画面アプリでは別画面で開きます。選び終わって「完了」を押したあと、この画面に戻ると自動で取り込まれます。'
          : '完了を押すと自動で戻ります。自動で開かない場合は下の「Googleフォトを開く」を押してください。',
        openUrl
      );

      if (prePopup && !prePopup.closed) {
        try {
          prePopup.location.replace(openUrl);
          prePopup.focus();
          run.popup = prePopup;
        } catch (eNav) {
          run.popup = null;
        }
      }
      if (!run.popup || run.popup.closed) {
        try {
          run.popup = window.open(openUrl, 'pmGPhotosPicker');
        } catch (eOpen) {
          run.popup = null;
        }
      }

      if (openLinkEl) {
        openLinkEl.onclick = function (ev) {
          ev.preventDefault();
          var w = null;
          try { w = window.open(openUrl, 'pmGPhotosPicker'); } catch (e1) { w = null; }
          if (w) {
            run.popup = w;
            try { w.focus(); } catch (e2) { }
          } else {
            window.open(openUrl, '_blank');
          }
        };
      }

      var pollMs = parsePollIntervalMs_(sessionRes.pollingConfig);
      var completed = await new Promise(function (resolve, reject) {
        cancelRejectFn = reject;
        var deadline = Date.now() + 5 * 60 * 1000;
        var checking = false;
        var popupWasOpen = !!(run.popup && !run.popup.closed);

        async function checkOnce() {
          if (run.aborted || checking) return;
          if (Date.now() > deadline) {
            reject(new Error('選択の待機時間が終了しました。もう一度お試しください。'));
            return;
          }
          checking = true;
          try {
            var pollPayload = {
              op: 'get_session',
              sessionId: sessionId
            };
            if (!run.useServerAuth) {
              pollPayload.googleAccessToken = run.googleToken;
            }
            var st = await callGooglePhotosProxy_(pollPayload, false);
            if (run.aborted) return;
            if (st && st.mediaItemsSet) {
              resolve(true);
              return;
            }
            if (st && st.pollingConfig) {
              pollMs = parsePollIntervalMs_(st.pollingConfig);
            }
          } catch (pollErr) {
            if (pollErr && (pollErr.googleStatus === 401 || pollErr.needsAuth) && !run.aborted) {
              try {
                if (run.useServerAuth) {
                  if (gphotosStatusCache_) gphotosStatusCache_.linked = false;
                  status = await ensureServerLinked_(status, false, run, setUi, actionBtn);
                } else {
                  clearGPhotosTokenCache_();
                  run.googleToken = await obtainGPhotosToken_(false, (status && (status.googleEmail || status.memberEmail)) || '', run, setUi, actionBtn);
                }
              } catch (reAuthErr) {
                reject(reAuthErr);
                return;
              }
            }
          } finally {
            checking = false;
          }
          if (!run.aborted) {
            run.timerId = setTimeout(checkOnce, pollMs);
          }
        }

        function triggerImmediateCheck() {
          if (run.aborted) return;
          if (document.visibilityState === 'hidden') return;
          if (run.timerId) {
            clearTimeout(run.timerId);
            run.timerId = null;
          }
          checkOnce();
        }

        if (actionBtn) {
          actionBtn.style.cssText = 'display:block; width:100%; box-sizing:border-box; padding:10px 14px; background:#eef3fd; color:#1a73e8; border:1px solid #c6dafc; border-radius:9px; font-weight:bold; font-size:13px; margin-bottom:10px; cursor:pointer;';
          actionBtn.textContent = '選択完了を確認';
          actionBtn.style.display = 'block';
          actionBtn.onclick = function (ev) {
            ev.preventDefault();
            triggerImmediateCheck();
          };
        }

        run.popupWatchId = setInterval(function () {
          if (run.aborted) return;
          if (run.popup && !run.popup.closed) {
            popupWasOpen = true;
            return;
          }
          if (popupWasOpen && run.popup && run.popup.closed) {
            popupWasOpen = false;
            triggerImmediateCheck();
            setTimeout(function () {
              if (!run.aborted) triggerImmediateCheck();
            }, 800);
          }
        }, 700);

        document.addEventListener('visibilitychange', triggerImmediateCheck);
        window.addEventListener('focus', triggerImmediateCheck);
        window.addEventListener('pageshow', triggerImmediateCheck);
        run.cleanupListeners = function () {
          document.removeEventListener('visibilitychange', triggerImmediateCheck);
          window.removeEventListener('focus', triggerImmediateCheck);
          window.removeEventListener('pageshow', triggerImmediateCheck);
        };

        run.timerId = setTimeout(checkOnce, pollMs);
      });

      if (!completed || run.aborted) return [];
      if (run.popupWatchId) {
        clearInterval(run.popupWatchId);
        run.popupWatchId = null;
      }
      if (typeof run.cleanupListeners === 'function') {
        run.cleanupListeners();
        run.cleanupListeners = null;
      }
      if (run.popup && !run.popup.closed) {
        try { run.popup.close(); } catch (eCloseDone) { }
      }
      try { window.focus(); } catch (eFocus) { }

      setUi('選択した写真を確認中...', '', '');
      var listPayload = {
        op: 'list_items',
        sessionId: sessionId
      };
      if (!run.useServerAuth) {
        listPayload.googleAccessToken = run.googleToken;
      }
      var listRes = await callGooglePhotosProxy_(listPayload, false);
      if (run.aborted) return [];

      var allItems = Array.isArray(listRes.mediaItems) ? listRes.mediaItems : [];
      var photoItems = allItems.filter(function (it) {
        if (!it || !it.mediaFile || !it.mediaFile.baseUrl) return false;
        var t = String(it.type || '').toUpperCase();
        var mt = String(it.mediaFile.mimeType || '').toLowerCase();
        return t === 'PHOTO' || (!t && mt.indexOf('image/') === 0) || mt.indexOf('image/') === 0;
      });

      if (!photoItems.length) {
        run.abort(true);
        notifyPaste_('写真が見つかりませんでした（動画は非対応です）。写真を選んでお試しください。', true);
        return [];
      }

      if (!opts.multiple && photoItems.length > 1) {
        photoItems = photoItems.slice(0, 1);
      }

      var files = [];
      for (var i = 0; i < photoItems.length; i++) {
        if (run.aborted) return [];
        setUi('写真を取り込み中... (' + (i + 1) + ' / ' + photoItems.length + ')', '', '');
        var dlPayload = {
          op: 'download',
          baseUrl: photoItems[i].mediaFile.baseUrl
        };
        if (!run.useServerAuth) {
          dlPayload.googleAccessToken = run.googleToken;
        }
        var blob = await callGooglePhotosProxy_(dlPayload, true);
        if (run.aborted) return [];
        files.push(buildSafePhotoFile_(blob, photoItems[i], i));
      }

      run.abort(true);
      return files;
    } catch (err) {
      if (err && err.message === '__SWITCH_ACCOUNT__') {
        return await pickImagesFromGooglePhotos_(Object.assign({}, opts, { forceAccountSelect: true }));
      }
      run.abort(true);
      if (err && err.message === '__CANCELLED__') {
        return [];
      }
      notifyPaste_(formatGPhotosErrorMessage_(err), true);
      return [];
    } finally {
      if (activeGPhotosRun_ === run) {
        activeGPhotosRun_ = null;
      }
    }
  }

  async function openGooglePhotosForInput_(targetInp) {
    var rawTarget = targetInp || findTargetImageInput_(null);
    if (!rawTarget) return;
    var targetId = rawTarget.id ? String(rawTarget.id) : '';
    var mieModalAtStart = document.getElementById('machineItemEditorModal');
    var isMachineEditor = !!(mieModalAtStart && typeof mieModalAtStart.contains === 'function' && mieModalAtStart.contains(rawTarget));

    var files = await pickImagesFromGooglePhotos_({ multiple: !!rawTarget.multiple, targetInput: rawTarget });
    if (!files || !files.length) return;

    if (isMachineEditor && typeof window.addMachineItemEditorPhotoFiles_ === 'function') {
      var mieModalNow = document.getElementById('machineItemEditorModal');
      if (mieModalNow && mieModalNow.style.display && mieModalNow.style.display !== 'none') {
        await window.addMachineItemEditorPhotoFiles_(files);
        notifyPaste_('Googleフォトから' + files.length + '枚の写真を取り込みました', false);
        return;
      }
    }

    var liveInp = (rawTarget && rawTarget.isConnected)
      ? rawTarget
      : ((targetId ? document.getElementById(targetId) : null) || findTargetImageInput_(null));

    if (liveInp && applyImageFilesToInput_(liveInp, files, 'Googleフォトから' + files.length + '枚の写真を取り込みました')) {
      return;
    }

    var modal = ensureGooglePhotosModal_();
    var statusEl = document.getElementById('pmGPhotosStatus');
    var subEl = document.getElementById('pmGPhotosSub');
    var openLinkEl = document.getElementById('pmGPhotosOpenLink');
    var actionBtn = document.getElementById('pmGPhotosActionBtn');
    var accountBar = document.getElementById('pmGPhotosAccountBar');
    var cancelBtn = document.getElementById('pmGPhotosCancelBtn');
    var closeXBtn = document.getElementById('pmGPhotosCloseX');
    if (accountBar) accountBar.style.display = 'none';
    if (actionBtn) {
      actionBtn.style.display = 'none';
      actionBtn.onclick = null;
    }
    if (statusEl) statusEl.textContent = 'Googleフォトから' + files.length + '枚取り込めます';
    if (subEl) subEl.textContent = '写真を入れる画面を開いてから「この画面に入れる」を押してください。';
    if (openLinkEl) {
      openLinkEl.style.display = 'block';
      openLinkEl.href = '#';
      openLinkEl.target = '_self';
      openLinkEl.removeAttribute('rel');
      openLinkEl.textContent = 'この画面に入れる';
      openLinkEl.onclick = async function (ev) {
        ev.preventDefault();
        var mieNow = document.getElementById('machineItemEditorModal');
        if (mieNow && mieNow.style.display && mieNow.style.display !== 'none' && typeof window.addMachineItemEditorPhotoFiles_ === 'function') {
          await window.addMachineItemEditorPhotoFiles_(files);
          notifyPaste_('Googleフォトから' + files.length + '枚の写真を取り込みました', false);
          closeGooglePhotosModal_();
          return;
        }
        var target = findTargetImageInput_(null);
        if (!target) {
          notifyPaste_('写真を入れる欄が見つかりません。写真の選択を開いてから押してください。', true);
          return;
        }
        if (applyImageFilesToInput_(target, files, 'Googleフォトから' + files.length + '枚の写真を取り込みました')) {
          closeGooglePhotosModal_();
        }
      };
    }
    var closeFallback = function () { closeGooglePhotosModal_(); };
    if (cancelBtn) cancelBtn.onclick = closeFallback;
    if (closeXBtn) closeXBtn.onclick = closeFallback;
    modal.style.display = 'flex';
  }

  window.PassionMapGooglePhotos = {
    pickImages: pickImagesFromGooglePhotos_,
    openForInput: openGooglePhotosForInput_,
    clearCachedToken: clearGPhotosTokenCache_,
    getStatus: function (force) { return fetchGPhotosStatus_(!!force); },
    unlink: async function () {
      var res = await callGooglePhotosProxy_({ op: 'unlink' }, false);
      gphotosStatusCache_ = null;
      clearGPhotosTokenCache_();
      return res;
    }
  };

  function createGooglePhotosBtn_(targetInp, isRowStyle) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-google-photos-btn', '1');
    btn.title = 'Googleフォトから写真を選ぶ';
    if (isRowStyle) {
      btn.innerHTML = GPHOTOS_SVG_ICON + '<span>Googleフォト</span>';
      btn.style.cssText = 'flex:1; min-width:110px; background:#fff; color:#1f1f1f; border:1.5px solid #dadce0; border-radius:8px; padding:8px 6px; font-weight:bold; font-size:12px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:5px; white-space:nowrap; box-sizing:border-box;';
    } else {
      btn.innerHTML = GPHOTOS_SVG_ICON + '<span>Googleフォトから選択</span>';
      btn.style.cssText = 'margin:2px 0 6px 6px; padding:4px 10px; background:#fff; color:#1f1f1f; border:1px solid #dadce0; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:4px; vertical-align:middle;';
    }
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      openGooglePhotosForInput_(targetInp);
    });
    return btn;
  }

  function extractImagesFromClipboardData_(cd) {
    var out = [];
    if (!cd) return out;
    if (cd.items && cd.items.length) {
      for (var i = 0; i < cd.items.length; i++) {
        var it = cd.items[i];
        if (it && it.kind === 'file' && String(it.type || '').indexOf('image/') === 0) {
          var f = it.getAsFile();
          if (f) {
            if (!f.name || f.name === 'image.png') {
              var ext = (String(f.type || '').split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '') || 'png';
              try {
                f = new File([f], 'paste_' + Date.now() + '_' + i + '.' + ext, { type: f.type || 'image/png' });
              } catch (e) { }
            }
            out.push(f);
          }
        }
      }
    }
    if (!out.length && cd.files && cd.files.length) {
      for (var j = 0; j < cd.files.length; j++) {
        if (String(cd.files[j].type || '').indexOf('image/') === 0) out.push(cd.files[j]);
      }
    }
    return out;
  }

  function findTargetImageInput_(preferInput) {
    if (preferInput && isImageFileInput_(preferInput) && getVisibleAnchor_(preferInput)) {
      return preferInput;
    }
    var all = Array.prototype.slice.call(document.querySelectorAll('input[type="file"]'))
      .filter(isImageFileInput_);
    var candidates = [];
    all.forEach(function (inp) {
      var anchor = getVisibleAnchor_(inp);
      if (!anchor) return;
      var z = getTopZIndex_(anchor);
      var capPenalty = inp.hasAttribute('capture') ? 1 : 0;
      candidates.push({ inp: inp, z: z, capPenalty: capPenalty });
    });
    if (!candidates.length) return null;
    candidates.sort(function (a, b) {
      if (b.z !== a.z) return b.z - a.z;
      return a.capPenalty - b.capPenalty;
    });
    return candidates[0].inp;
  }

  async function pasteFromClipboardButton_(targetInp) {
    var inp = findTargetImageInput_(targetInp);
    if (!inp) return;
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      notifyPaste_('このブラウザではボタンからの貼り付け非対応です。Ctrl+V（貼り付け）をお試しください。', true);
      return;
    }
    try {
      var items = await navigator.clipboard.read();
      var files = [];
      for (var i = 0; i < items.length; i++) {
        var item = items[i];
        var types = item.types || [];
        for (var j = 0; j < types.length; j++) {
          if (String(types[j]).indexOf('image/') === 0) {
            var blob = await item.getType(types[j]);
            var ext = (String(types[j]).split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '') || 'png';
            var file = new File([blob], 'paste_' + Date.now() + '_' + i + '.' + ext, { type: types[j] });
            files.push(file);
            break;
          }
        }
      }
      if (!files.length) {
        notifyPaste_('クリップボードに画像がありません。画像をコピーしてからお試しください。', true);
        return;
      }
      applyImageFilesToInput_(inp, files);
    } catch (err) {
      notifyPaste_('クリップボードの読み取りが許可されませんでした。Ctrl+V（貼り付け）をお試しください。', true);
    }
  }

  document.addEventListener('paste', function (e) {
    var images = extractImagesFromClipboardData_(e.clipboardData);
    if (!images.length) return;
    var target = findTargetImageInput_(null);
    if (!target) return;
    e.preventDefault();
    applyImageFilesToInput_(target, images);
  }, true);

  function attachPasteButtons_(root) {
    var scope = (root && root.querySelectorAll) ? root : document;
    var inputs = scope.querySelectorAll('input[type="file"]');
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i];
      if (!isImageFileInput_(inp)) continue;
      if (inp.getAttribute('data-image-paste-bound') === '1') continue;
      inp.setAttribute('data-image-paste-bound', '1');

      var lbl = inp.closest ? inp.closest('label') : null;
      var inpStyle = window.getComputedStyle(inp);
      var isVisuallyHidden = inpStyle.display === 'none' || inpStyle.opacity === '0' || (parseFloat(inpStyle.width) <= 2 && parseFloat(inpStyle.height) <= 2);
      var inHiddenLabel = !!(lbl && isVisuallyHidden);
      if (inHiddenLabel && lbl.parentElement) {
        var row = lbl.parentElement;
        if (row.getAttribute('data-image-paste-row') === '1') continue;
        // 同じ行に「カメラ」「フォルダ」など複数ある場合、非captureのinputを優先して代表にする
        var rowInputs = Array.prototype.slice.call(row.querySelectorAll('input[type="file"]')).filter(isImageFileInput_);
        var primaryInp = rowInputs.find(function (x) { return !x.hasAttribute('capture'); }) || inp;
        row.setAttribute('data-image-paste-row', '1');
        rowInputs.forEach(function (x) { x.setAttribute('data-image-paste-bound', '1'); });
        if (!row.style.flexWrap) row.style.flexWrap = 'wrap';
        if (!row.querySelector('[data-f="paste"]') && !row.querySelector('[data-image-paste-btn="1"]')) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('data-image-paste-btn', '1');
          btn.textContent = '📋 貼り付け';
          btn.title = 'クリップボードの画像を貼り付け (Ctrl+V対応)';
          btn.style.cssText = 'flex:1; min-width:100px; background:#7E57C2; color:#fff; border:none; border-radius:8px; padding:9px 6px; font-weight:bold; font-size:12px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:4px; white-space:nowrap;';
          btn.addEventListener('click', (function (targetRef) {
            return function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              pasteFromClipboardButton_(targetRef);
            };
          })(primaryInp));
          row.appendChild(btn);
        }
        if (!row.querySelector('[data-google-photos-btn="1"]')) {
          row.appendChild(createGooglePhotosBtn_(primaryInp, true));
        }
      } else {
        var anchorEl = inp;
        if (!(inp.nextElementSibling && inp.nextElementSibling.getAttribute && inp.nextElementSibling.getAttribute('data-image-paste-btn') === '1')) {
          var wrapBtn = document.createElement('button');
          wrapBtn.type = 'button';
          wrapBtn.setAttribute('data-image-paste-btn', '1');
          wrapBtn.textContent = '📋 画像を貼り付け (Ctrl+V可)';
          wrapBtn.style.cssText = 'margin:2px 0 6px; padding:4px 10px; background:#EDE7F6; color:#4A148C; border:1px solid #B39DDB; border-radius:6px; font-size:11px; font-weight:bold; cursor:pointer; display:inline-block;';
          wrapBtn.addEventListener('click', (function (targetRef) {
            return function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              pasteFromClipboardButton_(targetRef);
            };
          })(inp));
          if (inp.parentNode) {
            inp.parentNode.insertBefore(wrapBtn, inp.nextSibling);
            anchorEl = wrapBtn;
          }
        } else {
          anchorEl = inp.nextElementSibling;
        }
        if (!(anchorEl.nextElementSibling && anchorEl.nextElementSibling.getAttribute && anchorEl.nextElementSibling.getAttribute('data-google-photos-btn') === '1')) {
          if (anchorEl.parentNode) {
            anchorEl.parentNode.insertBefore(createGooglePhotosBtn_(inp, false), anchorEl.nextSibling);
          }
        }
      }
    }
  }

  function startObserver_() {
    attachPasteButtons_(document);
    if (typeof MutationObserver === 'undefined' || !document.body) return;
    var scheduled = false;
    var obs = new MutationObserver(function () {
      if (scheduled) return;
      scheduled = true;
      setTimeout(function () {
        scheduled = false;
        attachPasteButtons_(document);
      }, 60);
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  function prefetchGPhotosStatus_() {
    try { sessionStorage.removeItem('pmGPhotosPending'); } catch (e) { }
    setTimeout(function () {
      if (!getSupabaseEdgeConfig_().accessToken) return;
      fetchGPhotosStatus_(false).catch(function () { });
      if (window.PassionMapGoogleAuth && typeof window.PassionMapGoogleAuth.ensureGsiScript === 'function') {
        window.PassionMapGoogleAuth.ensureGsiScript().catch(function () { });
      }
    }, 800);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver_);
    document.addEventListener('DOMContentLoaded', prefetchGPhotosStatus_);
  } else {
    startObserver_();
    prefetchGPhotosStatus_();
  }

  if (window.PassionMapAndroidGallery && typeof document !== 'undefined' && !window.__pmAndroidPhotoPickerLoaded) {
    window.__pmAndroidPhotoPickerLoaded = true;
    var pickerScript = document.createElement('script');
    pickerScript.src = 'android-photo-picker.js?v=1788600000713';
    pickerScript.defer = true;
    (document.head || document.documentElement).appendChild(pickerScript);
  }
})();

(function (global) {
  if (typeof window === 'undefined' || typeof document === 'undefined' || global.PassionMapApkUpdater) {
    return;
  }

  var ALLOWED_ORIGIN_PREFIX = 'https://jounetsu-map.pages.dev/';
  var currentState_ = null;
  var checkPromise_ = null;

  function isJMGuideApp_() {
    if (global.JMGuideNative || global.JGuideNative) return true;
    var path = String((window.location && window.location.pathname) || '').toLowerCase();
    var onGuidePath = path.indexOf('jmguide') >= 0 || path.indexOf('jguide') >= 0 || path.indexOf('pguide') >= 0;
    if (!onGuidePath) return false;
    var hasMapOnlyBridge = !!(global.PassionMapAndroidGallery || global.PassionMapAndroidLocation);
    return !hasMapOnlyBridge;
  }

  function getInstalledApkInfo_() {
    if (isJMGuideApp_()) {
      return {
        inAndroidApp: false,
        isJMGuideApp: true,
        versionCode: 0,
        versionName: '',
        isLegacyBridge: false
      };
    }
    var dlBridge = global.PassionMapAndroidDownload;
    var inAndroidApp = !!(dlBridge || global.PassionMapAndroidGallery || global.PassionMapAndroidAuth);
    var versionCode = 0;
    var versionName = '';
    if (dlBridge && typeof dlBridge.getAppVersionCode === 'function') {
      try {
        versionCode = Number(dlBridge.getAppVersionCode()) || 0;
      } catch (e) {}
    }
    if (dlBridge && typeof dlBridge.getAppVersionName === 'function') {
      try {
        versionName = String(dlBridge.getAppVersionName() || '').trim();
      } catch (e) {}
    }
    var isLegacyBridge = inAndroidApp && !(dlBridge && typeof dlBridge.downloadApk === 'function');
    return {
      inAndroidApp: inAndroidApp,
      isJMGuideApp: false,
      versionCode: versionCode,
      versionName: versionName,
      isLegacyBridge: isLegacyBridge
    };
  }

  function compareVersionNames_(a, b) {
    var pa = String(a || '').trim().split('.').map(function (s) {
      var n = parseInt(s, 10);
      return isNaN(n) ? 0 : n;
    });
    var pb = String(b || '').trim().split('.').map(function (s) {
      var n = parseInt(s, 10);
      return isNaN(n) ? 0 : n;
    });
    var len = Math.max(pa.length, pb.length);
    for (var i = 0; i < len; i++) {
      var va = i < pa.length ? pa[i] : 0;
      var vb = i < pb.length ? pb[i] : 0;
      if (va > vb) return 1;
      if (va < vb) return -1;
    }
    return 0;
  }

  function isNewerApk_(installed, latest) {
    if (!installed || !installed.inAndroidApp || !latest) return false;
    var latestCode = Number(latest.versionCode) || 0;
    var latestName = String(latest.versionName || '').trim();
    if (installed.versionCode > 0 && latestCode > 0) {
      return latestCode > installed.versionCode;
    }
    if (installed.versionName && latestName) {
      return compareVersionNames_(latestName, installed.versionName) > 0;
    }
    if (installed.isLegacyBridge) {
      return (latestCode >= 4) || (compareVersionNames_(latestName, '1.2') > 0);
    }
    return false;
  }

  function getDismissKey_(latest) {
    return 'pm_apk_update_dismissed_' + String((latest && (latest.versionCode || latest.versionName)) || 'latest');
  }

  function isDismissed_(latest) {
    try {
      return sessionStorage.getItem(getDismissKey_(latest)) === '1';
    } catch (e) {
      return false;
    }
  }

  function setDismissed_(latest) {
    try {
      sessionStorage.setItem(getDismissKey_(latest), '1');
    } catch (e) {}
  }

  function startDownload(latestInfo) {
    var dlBridge = global.PassionMapAndroidDownload;
    var relUrl = (latestInfo && latestInfo.apkUrl) ? String(latestInfo.apkUrl) : 'downloads/jounetsu-map.apk';
    var absUrl = relUrl;
    try {
      absUrl = new URL(relUrl, window.location.href).href;
    } catch (e) {}
    var verTag = (latestInfo && latestInfo.versionName) ? String(latestInfo.versionName).trim() : 'latest';
    var fileName = (latestInfo && latestInfo.fileName) ? String(latestInfo.fileName) : ('jounetsu-map-v' + verTag + '.apk');

    if (isJMGuideApp_()) {
      if (dlBridge && typeof dlBridge.openExternalUrl === 'function') {
        dlBridge.openExternalUrl(absUrl);
        return 'external';
      }
      if (global.PassionMapAndroidAuth && typeof global.PassionMapAndroidAuth.openGoogleAuth === 'function' && absUrl.indexOf(ALLOWED_ORIGIN_PREFIX) === 0) {
        global.PassionMapAndroidAuth.openGoogleAuth(absUrl);
        return 'browser';
      }
      return 'link';
    }
    if (dlBridge && typeof dlBridge.downloadApk === 'function') {
      dlBridge.downloadApk(absUrl, fileName);
      return 'native';
    }
    if (global.PassionMapAndroidAuth && typeof global.PassionMapAndroidAuth.openGoogleAuth === 'function' && absUrl.indexOf(ALLOWED_ORIGIN_PREFIX) === 0) {
      global.PassionMapAndroidAuth.openGoogleAuth(absUrl);
      return 'browser';
    }
    return 'link';
  }

  function renderUpdateBanner_(state) {
    if (!state || !state.installed || !state.installed.inAndroidApp || !state.hasUpdate) return;
    if (document.getElementById('androidApkInstallBox')) return;
    if (!document.body || isDismissed_(state.latest)) return;

    var existing = document.getElementById('pmApkUpdateBanner');
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }

    var latest = state.latest || {};
    var installed = state.installed || {};
    var latestVer = String(latest.versionName || '').trim() || '最新';

    var banner = document.createElement('div');
    banner.id = 'pmApkUpdateBanner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    banner.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:2147483640;width:calc(100% - 20px);max-width:460px;background:rgba(20,38,24,0.96);color:#fff;border:1px solid rgba(129,199,132,0.75);border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,0.45);padding:12px 14px;font-family:sans-serif;box-sizing:border-box;';

    var title = document.createElement('div');
    title.style.cssText = 'font-size:14px;font-weight:bold;line-height:1.35;margin-bottom:4px;';
    title.textContent = '🆕 情熱MAP アプリの最新版 (v' + latestVer + ') があります';
    banner.appendChild(title);

    var subtitle = document.createElement('div');
    subtitle.style.cssText = 'font-size:12px;color:#e0f2f1;line-height:1.4;margin-bottom:4px;';
    subtitle.textContent = installed.versionName
      ? ('現在 v' + installed.versionName + ' → 最新 v' + latestVer)
      : ('現在のアプリは旧バージョンです → 最新 v' + latestVer);
    banner.appendChild(subtitle);

    var notesText = String(latest.notes || '').trim();
    if (notesText) {
      var notes = document.createElement('div');
      notes.style.cssText = 'font-size:11px;color:#cfd8dc;line-height:1.4;margin-bottom:8px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;';
      notes.textContent = notesText;
      banner.appendChild(notes);
    }

    var statusEl = document.createElement('div');
    statusEl.style.cssText = 'display:none;font-size:11px;color:#a5d6a7;line-height:1.4;margin-bottom:8px;';
    banner.appendChild(statusEl);

    var actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;align-items:center;margin-top:6px;';

    var laterBtn = document.createElement('button');
    laterBtn.type = 'button';
    laterBtn.textContent = 'あとで';
    laterBtn.style.cssText = 'padding:7px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.35);background:transparent;color:#e0e0e0;font-size:12px;cursor:pointer;';
    laterBtn.addEventListener('click', function () {
      setDismissed_(latest);
      if (banner.parentNode) banner.parentNode.removeChild(banner);
    });

    var updateBtn = document.createElement('button');
    updateBtn.type = 'button';
    updateBtn.textContent = '今すぐ更新';
    updateBtn.style.cssText = 'padding:7px 14px;border-radius:8px;border:none;background:#2E7D32;color:#fff;font-size:12px;font-weight:bold;cursor:pointer;';
    updateBtn.addEventListener('click', function () {
      updateBtn.disabled = true;
      updateBtn.style.opacity = '0.7';
      var mode = startDownload(latest);
      if (mode === 'native') {
        statusEl.textContent = '⬇️ ダウンロードを開始しました（完了後にインストール画面または通知から更新してください）';
        statusEl.style.display = 'block';
      } else if (mode === 'external' || mode === 'browser') {
        statusEl.textContent = '⬇️ ブラウザでダウンロードを開きました';
        statusEl.style.display = 'block';
      } else {
        try {
          window.location.href = new URL(latest.apkUrl || 'downloads/jounetsu-map.apk', window.location.href).href;
        } catch (e) {}
      }
      setTimeout(function () {
        updateBtn.disabled = false;
        updateBtn.style.opacity = '1';
      }, 5000);
    });

    actions.appendChild(laterBtn);
    actions.appendChild(updateBtn);
    banner.appendChild(actions);
    document.body.appendChild(banner);
  }

  function checkForUpdate() {
    if (checkPromise_) return checkPromise_;
    var manifestUrl = 'downloads/apk-version.json?t=' + Date.now();
    try {
      manifestUrl = new URL(manifestUrl, window.location.href).href;
    } catch (e) {}

    checkPromise_ = fetch(manifestUrl, { cache: 'no-store' })
      .then(function (resp) {
        if (!resp || !resp.ok) return null;
        return resp.json();
      })
      .then(function (latest) {
        if (!latest || typeof latest !== 'object') return null;
        var installed = getInstalledApkInfo_();
        var state = {
          installed: installed,
          latest: latest,
          hasUpdate: isNewerApk_(installed, latest)
        };
        currentState_ = state;
        try {
          window.dispatchEvent(new CustomEvent('pm:apk-update-checked', { detail: state }));
        } catch (e) {}
        if (state.hasUpdate) {
          renderUpdateBanner_(state);
        }
        return state;
      })
      .catch(function () {
        return null;
      })
      .then(function (res) {
        checkPromise_ = null;
        return res;
      });
    return checkPromise_;
  }

  global.PassionMapApkUpdater = {
    checkForUpdate: checkForUpdate,
    startDownload: startDownload,
    getInstalledInfo: getInstalledApkInfo_,
    getState: function () { return currentState_; }
  };

  function autoStart_() {
    var installed = getInstalledApkInfo_();
    var hasInstallBox = !!document.getElementById('androidApkInstallBox');
    if (isJMGuideApp_() && !hasInstallBox) return;
    if (!installed.inAndroidApp && !hasInstallBox) return;
    setTimeout(function () {
      checkForUpdate();
    }, 600);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoStart_);
  } else {
    autoStart_();
  }
})(window);
