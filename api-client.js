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
    parseStatutoryLedgerDecision: 60000,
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
    saveProdMgmtCategories: true,
    saveStatutoryLedgerEntry: true,
    deleteStatutoryLedgerEntry: true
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
    requestScopedAccessToken: requestScopedAccessToken_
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
      } else {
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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver_);
  } else {
    startObserver_();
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
