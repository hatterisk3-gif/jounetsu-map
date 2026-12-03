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
    setLineChannelConfig: true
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
    searchPesticideCatalog: 90000,
    getPesticideApplicationTable: 60000,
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
    importTokyoMarketDaily: true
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
      var res = await callGAS('getSignupOptions', { orgId: 'default' });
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

  async function requestScopedAccessToken_(opts) {
    opts = opts || {};
    var clientId = await resolveGoogleClientId_(true);
    if (!clientId) {
      throw new Error('Google OAuth クライアントIDが未設定です');
    }
    await ensureGoogleGsiScript_();
    var scope = String(opts.scope || 'openid email profile').trim();
    var promptMode = (typeof opts.prompt === 'string') ? opts.prompt : '';
    return new Promise(function (resolve, reject) {
      try {
        var tokenClient = window.google.accounts.oauth2.initTokenClient({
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
            if (err && err.type === 'popup_closed') {
              reject(new Error('Googleログイン画面が閉じられました'));
              return;
            }
            reject(new Error((err && err.message) || 'Google認証ポップアップを開けませんでした'));
          }
        });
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
      var res = await callGAS('getSignupOptions', { orgId: 'default' });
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
    var redirectUri = getCleanRedirectUri_();
    var state = 'pm_line_' + Math.random().toString(36).slice(2) + '_' + Date.now().toString(36);
    try {
      sessionStorage.setItem('passionMapLineAuthPending', JSON.stringify({
        state: state,
        redirectUri: redirectUri,
        fromMode: o.fromMode || 'login',
        location: o.location || '',
        userName: o.userName || '',
        linkUserId: o.linkUserId || '',
        linkPassword: o.linkPassword || ''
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
    return {
      code: code,
      redirectUri: (pending && pending.redirectUri) || getCleanRedirectUri_(),
      fromMode: (pending && pending.fromMode) || 'login',
      location: (pending && pending.location) || '',
      userName: (pending && pending.userName) || '',
      linkUserId: (pending && pending.linkUserId) || '',
      linkPassword: (pending && pending.linkPassword) || ''
    };
  }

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
  var GPHOTOS_SVG_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" style="flex-shrink:0;">' +
    '<path fill="#F4B400" d="M12 12H5.5a4.5 4.5 0 0 1 4.5-4.5c1.1 0 2 .9 2 2V12z"/>' +
    '<path fill="#DB4437" d="M12 12V5.5A4.5 4.5 0 0 1 16.5 10c0 1.1-.9 2-2 2H12z"/>' +
    '<path fill="#4285F4" d="M12 12h6.5a4.5 4.5 0 0 1-4.5 4.5c-1.1 0-2-.9-2-2V12z"/>' +
    '<path fill="#0F9D58" d="M12 12v6.5A4.5 4.5 0 0 1 7.5 14c0-1.1.9-2 2-2H12z"/>' +
    '</svg>';
  var gphotosTokenCache_ = { token: '', expMs: 0 };
  var activeGPhotosRun_ = null;

  function clearGPhotosTokenCache_() {
    gphotosTokenCache_.token = '';
    gphotosTokenCache_.expMs = 0;
  }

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
      throw err;
    }
    return json || {};
  }

  function parsePollIntervalMs_(pollingConfig) {
    var raw = pollingConfig && pollingConfig.pollInterval ? String(pollingConfig.pollInterval) : '';
    var m = raw.match(/([\d.]+)/);
    var sec = m ? parseFloat(m[1]) : 3;
    if (!isFinite(sec) || sec <= 0) sec = 3;
    return Math.min(10000, Math.max(2000, Math.round(sec * 1000)));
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
          '<div id="pmGPhotosStatus" style="font-size:14px; font-weight:bold; color:#202124; line-height:1.5; margin-bottom:8px;">準備中...</div>' +
          '<div id="pmGPhotosSub" style="font-size:12px; color:#5f6368; line-height:1.5; margin-bottom:14px;"></div>' +
          '<a id="pmGPhotosOpenLink" href="#" target="_blank" rel="noopener noreferrer" style="display:none; width:100%; box-sizing:border-box; padding:12px 14px; background:#1a73e8; color:#fff; border-radius:9px; text-decoration:none; font-weight:bold; font-size:14px; margin-bottom:10px; box-shadow:0 2px 6px rgba(26,115,232,0.3);">Googleフォトを開く</a>' +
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

  async function obtainGPhotosToken_(forceSelectAccount) {
    if (!forceSelectAccount && gphotosTokenCache_.token && Date.now() < gphotosTokenCache_.expMs) {
      return gphotosTokenCache_.token;
    }
    if (!window.PassionMapGoogleAuth || typeof window.PassionMapGoogleAuth.requestScopedAccessToken !== 'function') {
      throw new Error('Google認証機能が読み込まれていません');
    }
    var tokenResp = await window.PassionMapGoogleAuth.requestScopedAccessToken({
      scope: GPHOTOS_SCOPE,
      prompt: forceSelectAccount ? 'select_account' : ''
    });
    gphotosTokenCache_.token = tokenResp.accessToken;
    gphotosTokenCache_.expMs = Date.now() + Math.max(60, (tokenResp.expiresIn || 3500) - 90) * 1000;
    return tokenResp.accessToken;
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

  var GPHOTOS_PENDING_KEY_ = 'pmGPhotosPending';
  var gphotosResumeLock_ = false;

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

  function preferGPhotosInSameWindow_(opts) {
    if (isIosDevice_() && isStandaloneDisplay_()) return false;
    if (isStandaloneDisplay_()) return true;
    if (/Android/i.test(navigator.userAgent || '')) return true;
    var inp = opts && opts.targetInput;
    var modal = document.getElementById('machineItemEditorModal');
    return !!(inp && modal && typeof modal.contains === 'function' && modal.contains(inp));
  }

  function gphotosDb_() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error('IndexedDBが使えません'));
        return;
      }
      var req = indexedDB.open('passionMapGPhotos', 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDBを開けません')); };
    });
  }

  function gphotosIdbPut_(key, value) {
    return gphotosDb_().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(value, key);
        tx.oncomplete = function () { try { db.close(); } catch (e) { } resolve(); };
        tx.onerror = function () { try { db.close(); } catch (e2) { } reject(tx.error); };
      });
    });
  }

  function gphotosIdbGet_(key) {
    return gphotosDb_().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('kv', 'readonly');
        var req = tx.objectStore('kv').get(key);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
        tx.oncomplete = function () { try { db.close(); } catch (e) { } };
      });
    }).catch(function () { return null; });
  }

  function gphotosIdbDel_(key) {
    return gphotosDb_().then(function (db) {
      return new Promise(function (resolve) {
        var tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').delete(key);
        tx.oncomplete = function () { try { db.close(); } catch (e) { } resolve(); };
        tx.onerror = function () { try { db.close(); } catch (e2) { } resolve(); };
      });
    }).catch(function () { });
  }

  function clearGPhotosPending_() {
    try { sessionStorage.removeItem(GPHOTOS_PENDING_KEY_); } catch (e) { }
    gphotosIdbDel_('draft');
  }

  function readGPhotosPending_() {
    try {
      var raw = sessionStorage.getItem(GPHOTOS_PENDING_KEY_);
      if (!raw) return null;
      var pending = JSON.parse(raw);
      if (!pending || !pending.sessionId || !pending.token) return null;
      if (pending.startedAt && Date.now() - pending.startedAt > 15 * 60 * 1000) {
        clearGPhotosPending_();
        return null;
      }
      return pending;
    } catch (e) {
      return null;
    }
  }

  function writeGPhotosPending_(pending) {
    sessionStorage.setItem(GPHOTOS_PENDING_KEY_, JSON.stringify(pending));
  }

  function samePageHref_(a, b) {
    try {
      var ua = new URL(a, location.href);
      var ub = new URL(b, location.href);
      return ua.origin === ub.origin && ua.pathname === ub.pathname && ua.search === ub.search;
    } catch (e) {
      return String(a || '').split('#')[0] === String(b || '').split('#')[0];
    }
  }

  function sleepMs_(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function assignGPhotosInApp_(url) {
    window.__pmSuppressExitGuard = true;
    setTimeout(function () { window.__pmSuppressExitGuard = false; }, 4000);
    location.assign(url);
  }

  function wireSameWindowOpenLink_(linkEl, pickerUri, pending) {
    if (!linkEl) return;
    linkEl.href = pickerUri;
    linkEl.target = '_self';
    linkEl.style.display = 'block';
    linkEl.textContent = 'Googleフォトを開く';
    linkEl.onclick = async function (ev) {
      ev.preventDefault();
      if (pending) {
        pending.startedAt = Date.now();
        pending.draftRestored = false;
        try { writeGPhotosPending_(pending); } catch (e) { }
        if (pending.slot === 'mie' && typeof window.exportMachineItemEditorGPhotosDraft_ === 'function') {
          try {
            var draft = window.exportMachineItemEditorGPhotosDraft_();
            if (draft) await gphotosIdbPut_('draft', draft);
          } catch (e2) { }
        }
      }
      assignGPhotosInApp_(pickerUri);
    };
  }

  async function restoreGPhotosDraftOnce_(pending) {
    if (!pending || pending.slot !== 'mie' || pending.draftRestored) return;
    if (typeof window.restoreMachineItemEditorGPhotosDraft_ !== 'function') return;
    var editor = document.getElementById('machineItemEditorModal');
    var stillOpen = editor && editor.style.display && editor.style.display !== 'none';
    if (!stillOpen) {
      try {
        var draft = await gphotosIdbGet_('draft');
        if (draft) window.restoreMachineItemEditorGPhotosDraft_(draft);
      } catch (e) { }
    }
    pending.draftRestored = true;
    try { writeGPhotosPending_(pending); } catch (e2) { }
  }

  async function saveGPhotosHandoff_(run, pickerUri, opts) {
    var inp = opts && opts.targetInput;
    var modal = document.getElementById('machineItemEditorModal');
    var slot = 'other';
    if (inp && modal && typeof modal.contains === 'function' && modal.contains(inp)) {
      slot = 'mie';
    } else if (inp) {
      slot = inp.getAttribute('data-pm-photo-slot') || ('pmphoto_' + Date.now().toString(36));
      inp.setAttribute('data-pm-photo-slot', slot);
    }
    var pending = {
      sessionId: run.sessionId,
      token: run.googleToken,
      tokenExpMs: gphotosTokenCache_.expMs || (Date.now() + 20 * 60 * 1000),
      multiple: !!(opts && opts.multiple),
      pickerUri: String(pickerUri || '').replace(/\/autoclose\/?$/, ''),
      href: location.href,
      slot: slot,
      startedAt: Date.now(),
      draftRestored: false
    };
    writeGPhotosPending_(pending);
    if (slot === 'mie' && typeof window.exportMachineItemEditorGPhotosDraft_ === 'function') {
      try {
        var draft = window.exportMachineItemEditorGPhotosDraft_();
        if (draft) await gphotosIdbPut_('draft', draft);
      } catch (e) { }
    }
    return pending;
  }

  async function downloadGPhotosFiles_(token, sessionId, multiple) {
    var listRes = await callGooglePhotosProxy_({
      op: 'list_items',
      googleAccessToken: token,
      sessionId: sessionId
    }, false);
    var allItems = Array.isArray(listRes.mediaItems) ? listRes.mediaItems : [];
    var photoItems = allItems.filter(function (it) {
      if (!it || !it.mediaFile || !it.mediaFile.baseUrl) return false;
      var t = String(it.type || '').toUpperCase();
      var mt = String(it.mediaFile.mimeType || '').toLowerCase();
      return t === 'PHOTO' || mt.indexOf('image/') === 0;
    });
    if (!multiple && photoItems.length > 1) photoItems = photoItems.slice(0, 1);
    var files = [];
    for (var i = 0; i < photoItems.length; i++) {
      var blob = await callGooglePhotosProxy_({
        op: 'download',
        googleAccessToken: token,
        baseUrl: photoItems[i].mediaFile.baseUrl
      }, true);
      files.push(buildSafePhotoFile_(blob, photoItems[i], i));
    }
    return files;
  }

  async function deliverGPhotosFiles_(pending, files) {
    if (!files || !files.length) {
      notifyPaste_('写真が見つかりませんでした（動画は非対応です）。写真を選んでお試しください。', true);
      closeGooglePhotosModal_();
      return;
    }
    if (pending.slot === 'mie' && typeof window.addMachineItemEditorPhotoFiles_ === 'function') {
      var editor = document.getElementById('machineItemEditorModal');
      var editorOpen = editor && editor.style.display && editor.style.display !== 'none';
      if (!editorOpen && typeof window.restoreMachineItemEditorGPhotosDraft_ === 'function') {
        try {
          var draft = await gphotosIdbGet_('draft');
          if (draft) window.restoreMachineItemEditorGPhotosDraft_(draft);
        } catch (e) { }
      }
      if (document.getElementById('machineItemEditorModal')) {
        await window.addMachineItemEditorPhotoFiles_(files);
        notifyPaste_('Googleフォトから' + files.length + '枚の写真を取り込みました', false);
        closeGooglePhotosModal_();
        return;
      }
    }
    var inp = null;
    var safeSlot = String(pending.slot || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (safeSlot && safeSlot !== 'mie' && safeSlot !== 'other') {
      inp = document.querySelector('[data-pm-photo-slot="' + safeSlot + '"]');
    }
    if (!inp) inp = findTargetImageInput_(null);
    if (inp && applyImageFilesToInput_(inp, files, 'Googleフォトから' + files.length + '枚の写真を取り込みました')) {
      closeGooglePhotosModal_();
      return;
    }
    var modal = ensureGooglePhotosModal_();
    var statusEl = document.getElementById('pmGPhotosStatus');
    var subEl = document.getElementById('pmGPhotosSub');
    var openLinkEl = document.getElementById('pmGPhotosOpenLink');
    if (statusEl) statusEl.textContent = 'Googleフォトから' + files.length + '枚取り込めます';
    if (subEl) subEl.textContent = '写真を入れる画面を開いてから「この画面に入れる」を押してください。';
    if (openLinkEl) {
      openLinkEl.style.display = 'block';
      openLinkEl.href = '#';
      openLinkEl.target = '_self';
      openLinkEl.textContent = 'この画面に入れる';
      openLinkEl.onclick = function (ev) {
        ev.preventDefault();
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
    modal.style.display = 'flex';
  }

  function bindGPhotosResumeCancel_(token, sessionId) {
    var cancel = function () {
      clearGPhotosPending_();
      if (token && sessionId) {
        callGooglePhotosProxy_({ op: 'delete_session', googleAccessToken: token, sessionId: sessionId }, false).catch(function () { });
      }
      closeGooglePhotosModal_();
    };
    var cancelBtn = document.getElementById('pmGPhotosCancelBtn');
    var closeXBtn = document.getElementById('pmGPhotosCloseX');
    var switchBtn = document.getElementById('pmGPhotosSwitchBtn');
    if (cancelBtn) cancelBtn.onclick = cancel;
    if (closeXBtn) closeXBtn.onclick = cancel;
    if (switchBtn) {
      switchBtn.onclick = function () {
        clearGPhotosTokenCache_();
        cancel();
        notifyPaste_('もう一度「Googleフォト」を押し、アカウントを選び直してください。', false);
      };
    }
  }

  async function resumeGPhotosPending_() {
    if (gphotosResumeLock_) return;
    var pending = readGPhotosPending_();
    if (!pending) return;
    if (activeGPhotosRun_ && !activeGPhotosRun_.handedOff) return;
    if (pending.href && !samePageHref_(pending.href, location.href)) return;
    gphotosResumeLock_ = true;
    var modal = ensureGooglePhotosModal_();
    var statusEl = document.getElementById('pmGPhotosStatus');
    var subEl = document.getElementById('pmGPhotosSub');
    modal.style.display = 'flex';
    if (statusEl) statusEl.textContent = 'Googleフォトの選択結果を確認しています...';
    if (subEl) subEl.textContent = '';
    var token = pending.token;
    if (pending.tokenExpMs) {
      gphotosTokenCache_.token = token;
      gphotosTokenCache_.expMs = pending.tokenExpMs;
    }
    try {
      await restoreGPhotosDraftOnce_(pending);
      var st = null;
      var deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        try {
          st = await callGooglePhotosProxy_({
            op: 'get_session',
            googleAccessToken: token,
            sessionId: pending.sessionId
          }, false);
        } catch (pollErr) {
          if (pollErr && pollErr.googleStatus === 401) {
            clearGPhotosTokenCache_();
            token = await obtainGPhotosToken_(false);
            pending.token = token;
            pending.tokenExpMs = gphotosTokenCache_.expMs;
            writeGPhotosPending_(pending);
            continue;
          }
          throw pollErr;
        }
        if (st && st.mediaItemsSet) break;
        await sleepMs_(2000);
      }
      if (!st || !st.mediaItemsSet) {
        if (statusEl) statusEl.textContent = '写真の選択がまだ完了していません';
        if (subEl) subEl.textContent = 'Googleフォトで写真を選び、右上の「完了」を押してから戻ってください。';
        wireSameWindowOpenLink_(document.getElementById('pmGPhotosOpenLink'), pending.pickerUri, pending);
        bindGPhotosResumeCancel_(token, pending.sessionId);
        return;
      }
      if (statusEl) statusEl.textContent = '選択した写真を取り込んでいます...';
      var files = await downloadGPhotosFiles_(token, pending.sessionId, pending.multiple);
      clearGPhotosPending_();
      callGooglePhotosProxy_({ op: 'delete_session', googleAccessToken: token, sessionId: pending.sessionId }, false).catch(function () { });
      await deliverGPhotosFiles_(pending, files);
    } catch (err) {
      clearGPhotosPending_();
      if (statusEl) statusEl.textContent = '写真を取り込めませんでした';
      if (subEl) subEl.textContent = formatGPhotosErrorMessage_(err);
      bindGPhotosResumeCancel_('', '');
    } finally {
      gphotosResumeLock_ = false;
    }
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
    var switchBtn = document.getElementById('pmGPhotosSwitchBtn');
    var cancelBtn = document.getElementById('pmGPhotosCancelBtn');
    var closeXBtn = document.getElementById('pmGPhotosCloseX');

    var run = {
      aborted: false,
      sessionId: '',
      googleToken: '',
      popup: null,
      timerId: null,
      cleanupListeners: null,
      abort: function (closeUi) {
        if (this.aborted) return;
        this.aborted = true;
        if (this.timerId) {
          clearTimeout(this.timerId);
          this.timerId = null;
        }
        if (typeof this.cleanupListeners === 'function') {
          try { this.cleanupListeners(); } catch (e) { }
          this.cleanupListeners = null;
        }
        if (this.popup && !this.popup.closed) {
          try { this.popup.close(); } catch (e2) { }
        }
        if (this.sessionId && this.googleToken && !this.keepSession) {
          var sid = this.sessionId;
          var tok = this.googleToken;
          callGooglePhotosProxy_({ op: 'delete_session', googleAccessToken: tok, sessionId: sid }, false).catch(function () { });
          this.sessionId = '';
        }
        if (closeUi !== false) closeGooglePhotosModal_();
      }
    };
    activeGPhotosRun_ = run;

    function setUi(statusText, subText, openHref) {
      if (statusEl) statusEl.textContent = statusText || '';
      if (subEl) subEl.textContent = subText || '';
      if (openLinkEl) {
        openLinkEl.onclick = null;
        openLinkEl.target = '_blank';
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

    var cancelRejectFn = null;
    var onCancelClick = function () {
      clearGPhotosPending_();
      run.keepSession = false;
      run.abort(true);
      if (cancelRejectFn) cancelRejectFn(new Error('__CANCELLED__'));
    };
    var onSwitchClick = function () {
      clearGPhotosTokenCache_();
      clearGPhotosPending_();
      run.keepSession = false;
      run.abort(true);
      if (cancelRejectFn) cancelRejectFn(new Error('__SWITCH_ACCOUNT__'));
    };
    if (cancelBtn) cancelBtn.onclick = onCancelClick;
    if (closeXBtn) closeXBtn.onclick = onCancelClick;
    if (switchBtn) switchBtn.onclick = onSwitchClick;

    modal.style.display = 'flex';
    setUi('Googleアカウントを確認中...', '初回のみGoogleの許可画面が開きます。', '');

    try {
      run.googleToken = await obtainGPhotosToken_(!!opts.forceAccountSelect);
      if (run.aborted) return [];

      setUi('Googleフォトの選択画面を準備中...', '', '');
      var sessionRes;
      try {
        sessionRes = await callGooglePhotosProxy_({
          op: 'create_session',
          googleAccessToken: run.googleToken,
          maxItemCount: maxItems
        }, false);
      } catch (sessErr) {
        if (sessErr && sessErr.googleStatus === 401 && !run.aborted) {
          clearGPhotosTokenCache_();
          run.googleToken = await obtainGPhotosToken_(false);
          if (run.aborted) return [];
          sessionRes = await callGooglePhotosProxy_({
            op: 'create_session',
            googleAccessToken: run.googleToken,
            maxItemCount: maxItems
          }, false);
        } else {
          throw sessErr;
        }
      }
      if (run.aborted) return [];

      var sessionId = String(sessionRes.id || '').trim();
      var pickerUri = String(sessionRes.pickerUri || '').trim();
      if (!sessionId || !pickerUri) {
        throw new Error('Googleフォトの選択URLを取得できませんでした');
      }
      run.sessionId = sessionId;

      if (preferGPhotosInSameWindow_(opts)) {
        var inAppUri = pickerUri.replace(/\/autoclose\/?$/, '').replace(/\/+$/, '');
        setUi(
          'Googleフォトをこのアプリの画面で開きます',
          '写真を選んで右上の「完了」を押したあと、戻る操作で情熱MAPに戻ってください。戻ると自動で取り込まれます。',
          ''
        );
        run.handedOff = true;
        var pendingInApp = await saveGPhotosHandoff_(run, inAppUri, opts);
        wireSameWindowOpenLink_(openLinkEl, pendingInApp.pickerUri, pendingInApp);
        var hid = false;
        var markHid = function () { hid = true; };
        window.addEventListener('pagehide', markHid);
        assignGPhotosInApp_(pendingInApp.pickerUri);
        await sleepMs_(1200);
        window.removeEventListener('pagehide', markHid);
        if (hid || document.visibilityState === 'hidden') {
          run.keepSession = true;
          run.abort(false);
        } else {
          clearGPhotosPending_();
          setUi(
            '画面が切り替わらなかった場合は、下のボタンで開いてください',
            '写真を選んで「完了」を押したあと、戻る操作で情熱MAPに戻ると取り込まれます。',
            ''
          );
          wireSameWindowOpenLink_(openLinkEl, pendingInApp.pickerUri, pendingInApp);
        }
        return [];
      }

      var openUrl = pickerUri.replace(/\/+$/, '') + '/autoclose';
      var iosHome = isIosDevice_() && isStandaloneDisplay_();
      setUi(
        'Googleフォトで写真を選び、右上の「完了」を押してください',
        iosHome
          ? 'iPhoneのホーム画面アプリでは、Googleの仕様で選択画面をアプリの中に埋め込めません。Safariが開きます。選び終わって情熱MAPに戻ると取り込まれます。'
          : '別画面が開かない場合は下の「Googleフォトを開く」を押してください。完了後に戻ると自動で取り込まれます。',
        openUrl
      );
      try {
        run.popup = window.open(openUrl, '_blank');
      } catch (e) {
        run.popup = null;
      }

      var pollMs = parsePollIntervalMs_(sessionRes.pollingConfig);
      var completed = await new Promise(function (resolve, reject) {
        cancelRejectFn = reject;
        var deadline = Date.now() + 5 * 60 * 1000;
        var checking = false;

        async function checkOnce() {
          if (run.aborted || checking) return;
          if (Date.now() > deadline) {
            reject(new Error('選択の待機時間が終了しました。もう一度お試しください。'));
            return;
          }
          checking = true;
          try {
            var st = await callGooglePhotosProxy_({
              op: 'get_session',
              googleAccessToken: run.googleToken,
              sessionId: sessionId
            }, false);
            if (run.aborted) return;
            if (st && st.mediaItemsSet) {
              resolve(true);
              return;
            }
            if (st && st.pollingConfig) {
              pollMs = parsePollIntervalMs_(st.pollingConfig);
            }
          } catch (pollErr) {
            if (pollErr && pollErr.googleStatus === 401 && !run.aborted) {
              try {
                clearGPhotosTokenCache_();
                run.googleToken = await obtainGPhotosToken_(false);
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

        document.addEventListener('visibilitychange', triggerImmediateCheck);
        window.addEventListener('focus', triggerImmediateCheck);
        run.cleanupListeners = function () {
          document.removeEventListener('visibilitychange', triggerImmediateCheck);
          window.removeEventListener('focus', triggerImmediateCheck);
        };

        run.timerId = setTimeout(checkOnce, pollMs);
      });

      if (!completed || run.aborted) return [];
      if (typeof run.cleanupListeners === 'function') {
        run.cleanupListeners();
        run.cleanupListeners = null;
      }
      if (run.popup && !run.popup.closed) {
        try { run.popup.close(); } catch (e) { }
      }

      setUi('選択した写真を確認中...', '', '');
      var listRes = await callGooglePhotosProxy_({
        op: 'list_items',
        googleAccessToken: run.googleToken,
        sessionId: sessionId
      }, false);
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
        var blob = await callGooglePhotosProxy_({
          op: 'download',
          googleAccessToken: run.googleToken,
          baseUrl: photoItems[i].mediaFile.baseUrl
        }, true);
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
    var inp = findTargetImageInput_(targetInp) || targetInp;
    if (!inp) return;
    var files = await pickImagesFromGooglePhotos_({ multiple: !!inp.multiple, targetInput: inp });
    if (files && files.length) {
      applyImageFilesToInput_(inp, files, 'Googleフォトから' + files.length + '枚の写真を取り込みました');
    }
  }

  window.PassionMapGooglePhotos = {
    pickImages: pickImagesFromGooglePhotos_,
    openForInput: openGooglePhotosForInput_,
    clearCachedToken: clearGPhotosTokenCache_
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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver_);
    document.addEventListener('DOMContentLoaded', resumeGPhotosPending_);
  } else {
    startObserver_();
    setTimeout(resumeGPhotosPending_, 0);
  }
  window.addEventListener('pageshow', function () {
    resumeGPhotosPending_();
  });
})();
