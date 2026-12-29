/**
 * 出退勤UI（全ページ共通）
 * - 出勤/退勤（日付＋時間）
 * - 退勤時: 昼休憩・作業中休憩（作業記録の休憩合計）、勤務時間と作業記録の整合チェック
 * - 作業中休憩は退勤画面では入力せず、「休憩」作業記録として登録する
 * - 日付を跨いだ退勤忘れの確認・登録誘導
 */
(function () {
  const TOLERANCE_MIN = 1;
  const BREAK_PREF_KEY = 'passionMapBreakDefaults';
  const PENDING_KEY = 'passionMapPendingClockOut';
  const PREFILL_KEY = 'passionMapPrefillWorkTime';
  const LUNCH_KEY = 'passionMapLunchBreak';
  const LAST_CLOCKOUT_KEY = 'passionMapLastClockOut';
  const CLOCKIN_HIST_KEY = 'passionMapClockInTimeHistory';
  const GPS_UNTIL_KEY = 'passionMapGpsUntil';
  const VOIDED_CLOCKOUT_KEY = 'passionMapVoidedClockOut';
  const GPS_UNTIL_MAX_MS = 12 * 60 * 60 * 1000; // これより先の退勤時刻は日付の入力ミスとみなす
  const GPS_UNTIL_CHECK_MS = 60 * 1000;
  const NATIVE_QUEUE_BATCH = 200;

  function ensureClockModal() {
    let modal = document.getElementById('modal');
    let modalBody = document.getElementById('modalBody');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal';
      modal.style.cssText = 'display:none;position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(0,0,0,0.6);z-index:5000;justify-content:center;align-items:center;';
      document.body.appendChild(modal);
    }
    // 作業記録後ダイアログが #modal の innerHTML を差し替えると #modalBody が消える。
    // 残ったカード＋退勤画面が flex で横並びになり「右半分」に見えるのを防ぐ。
    if (!modalBody || modalBody.parentNode !== modal) {
      while (modal.firstChild) modal.removeChild(modal.firstChild);
      modalBody = document.createElement('div');
      modalBody.id = 'modalBody';
      modalBody.className = 'modal-content';
      modal.appendChild(modalBody);
    } else if (modal.children.length > 1) {
      Array.from(modal.children).forEach((ch) => {
        if (ch !== modalBody) ch.remove();
      });
    }
    try { modal.onclick = null; } catch (e) {}
    modal.style.justifyContent = 'center';
    modal.style.alignItems = 'center';
    modalBody.style.cssText = 'background:#fff;padding:20px;border-radius:8px;width:90%;max-width:440px;max-height:90vh;overflow:auto;box-sizing:border-box;';
    return { modal: modal, modalBody: modalBody };
  }

  window.ensureClockModal = ensureClockModal;

  function showClockModal(html) {
    const els = ensureClockModal();
    els.modalBody.innerHTML = html;
    els.modal.style.display = 'flex';
  }
  window.showClockModal = showClockModal;

  function hideClockModal() {
    const modal = document.getElementById('modal');
    if (modal) modal.style.display = 'none';
  }
  window.hideClockModal = hideClockModal;

  /** 全ページ共通の時刻選択モーダル（各画面に独自実装がある場合はそちらを優先） */
  function installCommonTimePicker() {
    if (typeof window.openAppTimePicker === 'function') return;
    let targetId = null;

    function ensureTimePickerModal() {
      let modal = document.getElementById('timePickerModal');
      if (modal) return modal;

      modal = document.createElement('div');
      modal.id = 'timePickerModal';
      modal.style.cssText = 'display:none;position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:12000;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;';
      modal.innerHTML = `
        <div style="background:#fff;width:min(92vw,360px);border-radius:10px;padding:18px;box-shadow:0 8px 28px rgba(0,0,0,.3);" onclick="event.stopPropagation()">
          <h3 id="timePickerTitle" style="margin:0 0 14px;color:#2e7d32;font-size:17px;">時間を設定</h3>
          <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:18px;">
            <select id="timePickerHour" aria-label="時" style="width:100px;padding:12px 8px;font-size:20px;border:1px solid #aaa;border-radius:6px;background:#fff;"></select>
            <b style="font-size:22px;">:</b>
            <select id="timePickerMinute" aria-label="分" style="width:100px;padding:12px 8px;font-size:20px;border:1px solid #aaa;border-radius:6px;background:#fff;"></select>
          </div>
          <div style="display:flex;gap:10px;">
            <button type="button" onclick="closeAppTimePicker()" style="flex:1;padding:11px;border:1px solid #bbb;border-radius:6px;background:#fff;color:#555;font-weight:bold;cursor:pointer;">キャンセル</button>
            <button type="button" onclick="applyAppTimePicker()" style="flex:1;padding:11px;border:0;border-radius:6px;background:#2e7d32;color:#fff;font-weight:bold;cursor:pointer;">設定</button>
          </div>
        </div>`;
      modal.addEventListener('click', () => window.closeAppTimePicker());
      document.body.appendChild(modal);
      return modal;
    }

    window.openAppTimePicker = function (inputId, title) {
      const input = document.getElementById(inputId);
      if (!input) return;
      targetId = inputId;
      const modal = ensureTimePickerModal();
      const hourSel = document.getElementById('timePickerHour');
      const minSel = document.getElementById('timePickerMinute');
      const titleEl = document.getElementById('timePickerTitle');
      if (!hourSel || !minSel) return;

      if (!hourSel.options.length) {
        for (let hour = 0; hour < 24; hour++) {
          const value = String(hour).padStart(2, '0');
          hourSel.add(new Option(value, value));
        }
        for (let minute = 0; minute < 60; minute++) {
          const value = String(minute).padStart(2, '0');
          minSel.add(new Option(value, value));
        }
      }

      const now = new Date();
      const fallback = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const current = /^\d{1,2}:\d{2}$/.test(String(input.value || '')) ? input.value : fallback;
      const parts = current.split(':');
      hourSel.value = String(parseInt(parts[0], 10)).padStart(2, '0');
      minSel.value = String(parseInt(parts[1], 10)).padStart(2, '0');
      if (titleEl) titleEl.textContent = title || '時間を設定';
      modal.style.display = 'flex';
    };

    window.closeAppTimePicker = function () {
      const modal = document.getElementById('timePickerModal');
      if (modal) modal.style.display = 'none';
      targetId = null;
    };

    window.applyAppTimePicker = function () {
      const input = targetId ? document.getElementById(targetId) : null;
      const hourSel = document.getElementById('timePickerHour');
      const minSel = document.getElementById('timePickerMinute');
      if (input && hourSel && minSel) {
        input.value = `${hourSel.value}:${minSel.value}`;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      window.closeAppTimePicker();
    };
  }

  installCommonTimePicker();

  window.getPassionMapUserName = function () {
    return localStorage.getItem('passionMapUserName')
      || localStorage.getItem('pMapAdminName')
      || '';
  };

  window.refreshAccountNameButtons = function () {
    const name = window.getPassionMapUserName() || 'マイページ';
    document.querySelectorAll('[data-account-name]').forEach(function (el) {
      el.textContent = name;
    });
    document.querySelectorAll('[data-account-name-btn]').forEach(function (el) {
      if (!el.querySelector('[data-account-name]')) {
        el.textContent = '👤 ' + (window.getPassionMapUserName() || 'アカウント');
      }
    });
    const path = String(location.pathname || '') + ' ' + String(location.href || '');
    const onWorker = /worker(?:2)?\.html/i.test(path);
    const onAdmin = /admin(?:2)?\.html/i.test(path);
    const onSchedule = /schedule\.html/i.test(path);
    const isAdmin = (typeof window.isWorkerAdmin === 'function')
      ? window.isWorkerAdmin()
      : ((localStorage.getItem('passionMapUserRole') || '作業員') === '管理者');
    const adminBtn = document.getElementById('accountMenuAdminBtn');
    if (adminBtn) adminBtn.style.display = (isAdmin && !onAdmin) ? 'block' : 'none';
    const scheduleBtn = document.getElementById('accountMenuScheduleBtn');
    if (scheduleBtn) scheduleBtn.style.display = (isAdmin && !onSchedule) ? 'block' : 'none';
    const workerBtn = document.getElementById('accountMenuWorkerBtn');
    if (workerBtn) workerBtn.style.display = onWorker ? 'none' : 'block';
  };

  /** 共有URL用：座標などを短く暗号化したトークンにする（URLに平文 lat/lng を出さない） */
  window.PASSION_MAP_SHARE_XOR_KEY_ = 'passionMapShare2026';

  window.encodePassionMapSharePayload_ = function (obj) {
    try {
      const json = JSON.stringify(obj || {});
      const key = window.PASSION_MAP_SHARE_XOR_KEY_;
      let xored = '';
      for (let i = 0; i < json.length; i++) {
        xored += String.fromCharCode(json.charCodeAt(i) ^ key.charCodeAt(i % key.length));
      }
      const b64 = btoa(unescape(encodeURIComponent(xored)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
      return b64;
    } catch (e) {
      return '';
    }
  };

  window.decodePassionMapSharePayload_ = function (token) {
    try {
      let b64 = String(token || '').trim().replace(/-/g, '+').replace(/_/g, '/');
      if (!b64) return null;
      while (b64.length % 4) b64 += '=';
      const xored = decodeURIComponent(escape(atob(b64)));
      const key = window.PASSION_MAP_SHARE_XOR_KEY_;
      let json = '';
      for (let i = 0; i < xored.length; i++) {
        json += String.fromCharCode(xored.charCodeAt(i) ^ key.charCodeAt(i % key.length));
      }
      const obj = JSON.parse(json);
      return (obj && typeof obj === 'object') ? obj : null;
    } catch (e) {
      return null;
    }
  };

  window.buildPassionMapShareUrl_ = function (payload, page) {
    try {
      const token = window.encodePassionMapSharePayload_(payload);
      if (!token) return '';
      const u = new URL(page || 'worker.html', window.location.href);
      u.search = '';
      u.searchParams.set('p', token);
      return u.toString();
    } catch (e) {
      return '';
    }
  };

  window.saveSharedMapView_ = function (mapOrOpts) {
    try {
      let lat = null;
      let lng = null;
      let zoom = null;
      if (mapOrOpts && typeof mapOrOpts.getCenter === 'function') {
        const c = mapOrOpts.getCenter();
        if (c) {
          lat = c.lat();
          lng = c.lng();
        }
        if (typeof mapOrOpts.getZoom === 'function') zoom = mapOrOpts.getZoom();
      } else if (mapOrOpts && mapOrOpts.lat != null && mapOrOpts.lng != null) {
        lat = mapOrOpts.lat;
        lng = mapOrOpts.lng;
        zoom = mapOrOpts.zoom;
      } else if (typeof map !== 'undefined' && map && typeof map.getCenter === 'function') {
        const c = map.getCenter();
        if (c) {
          lat = c.lat();
          lng = c.lng();
        }
        if (typeof map.getZoom === 'function') zoom = map.getZoom();
      }
      const nLat = parseFloat(lat);
      const nLng = parseFloat(lng);
      if (isNaN(nLat) || isNaN(nLng)) return false;
      localStorage.setItem('lastLat', String(nLat));
      localStorage.setItem('lastLng', String(nLng));
      // 管理画面側のキーも同期（画面切替で位置が戻らないように）
      localStorage.setItem('pMapAdminLastLat', String(nLat));
      localStorage.setItem('pMapAdminLastLng', String(nLng));
      if (zoom != null && !isNaN(parseFloat(zoom))) {
        const z = String(parseInt(zoom, 10));
        localStorage.setItem('lastZoom', z);
        localStorage.setItem('pMapAdminLastZoom', z);
      }
      return true;
    } catch (e) {
      return false;
    }
  };

  window.readSharedMapView_ = function (defaults) {
    defaults = defaults || { lat: 33.91, lng: 134.66, zoom: 15 };
    const keySets = [
      ['lastLat', 'lastLng', 'lastZoom'],
      ['pMapAdminLastLat', 'pMapAdminLastLng', 'pMapAdminLastZoom']
    ];
    for (let i = 0; i < keySets.length; i++) {
      const keys = keySets[i];
      const lat = parseFloat(localStorage.getItem(keys[0]));
      const lng = parseFloat(localStorage.getItem(keys[1]));
      const zoom = parseInt(localStorage.getItem(keys[2]), 10);
      if (!isNaN(lat) && !isNaN(lng)) {
        return {
          lat: lat,
          lng: lng,
          zoom: !isNaN(zoom) ? zoom : defaults.zoom
        };
      }
    }
    return {
      lat: defaults.lat,
      lng: defaults.lng,
      zoom: defaults.zoom
    };
  };

  window.navigateWithSharedMapView_ = function (url) {
    if (typeof window.saveSharedMapView_ === 'function') {
      try { window.saveSharedMapView_(); } catch (e) {}
    }
    if (typeof window.markSkipInitialMapGpsOnce_ === 'function') {
      try { window.markSkipInitialMapGpsOnce_(); } catch (e) {}
    }
    window.location.href = url;
  };

  window.openAdminFromWorker = function () {
    const isAdmin = (typeof window.isWorkerAdmin === 'function')
      ? window.isWorkerAdmin()
      : ((localStorage.getItem('passionMapUserRole') || '作業員') === '管理者');
    if (!isAdmin) {
      if (typeof customAlert === 'function') customAlert('管理者の役割が必要です。');
      else alert('管理者の役割が必要です。');
      return;
    }
    if (/admin(?:2)?\.html/i.test(location.pathname || '') || /admin(?:2)?\.html/i.test(location.href || '')) {
      if (typeof window.closeAccountMenu === 'function') window.closeAccountMenu();
      return;
    }
    window.navigateWithSharedMapView_('admin.html');
  };

  window.openScheduleFromWorker = function () {
    const isAdmin = (typeof window.isWorkerAdmin === 'function')
      ? window.isWorkerAdmin()
      : ((localStorage.getItem('passionMapUserRole') || '作業員') === '管理者');
    if (!isAdmin) {
      if (typeof customAlert === 'function') customAlert('管理者の役割が必要です。');
      else alert('管理者の役割が必要です。');
      return;
    }
    if (/schedule\.html/i.test(location.pathname || '') || /schedule\.html/i.test(location.href || '')) {
      if (typeof window.closeAccountMenu === 'function') window.closeAccountMenu();
      return;
    }
    window.navigateWithSharedMapView_('schedule.html');
  };

  window.openWorkerFromAccount = function () {
    if (/worker(?:2)?\.html/i.test(location.pathname || '') || /worker(?:2)?\.html/i.test(location.href || '')) {
      if (typeof window.closeAccountMenu === 'function') window.closeAccountMenu();
      return;
    }
    window.navigateWithSharedMapView_('worker.html');
  };

  window.positionAccountMenuDropdown_ = function (menu, anchorEl) {
    if (!menu) return;
    const btn = anchorEl
      || document.getElementById('accountMenuBtn')
      || document.querySelector('[data-account-name-btn]')
      || document.querySelector('[onclick*="toggleAccountMenu"]');
    menu.style.position = 'fixed';
    menu.style.zIndex = '200000';
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
    if (!btn || typeof btn.getBoundingClientRect !== 'function') {
      menu.style.top = '56px';
      menu.style.left = '8px';
      return;
    }
    const rect = btn.getBoundingClientRect();
    menu.style.top = Math.round(rect.bottom + 6) + 'px';
    menu.style.left = '0px';
    const mw = Math.max(menu.offsetWidth || 160, 160);
    // 左寄りボタンは左端基準、右寄りボタンは右端基準で開き、画面外にはみ出さないようクランプ
    const preferLeft = rect.left < (window.innerWidth * 0.45);
    let left = preferLeft ? Math.round(rect.left) : Math.round(rect.right - mw);
    const maxLeft = Math.max(8, window.innerWidth - mw - 8);
    if (left < 8) left = 8;
    if (left > maxLeft) left = maxLeft;
    menu.style.left = left + 'px';
  };

  window.toggleAccountMenu = function (ev) {
    if (ev) {
      ev.preventDefault();
      ev.stopPropagation();
    }
    const menu = document.getElementById('accountMenuDropdown');
    if (!menu) return;
    if (typeof window.refreshAccountNameButtons === 'function') {
      window.refreshAccountNameButtons();
    }
    const open = menu.style.display === 'none' || menu.style.display === '';
    if (!open) {
      window.closeAccountMenu();
      return;
    }
    if (typeof window.closeWorkerMoreMenu_ === 'function') window.closeWorkerMoreMenu_();
    menu.style.display = 'block';
    if (menu.parentElement !== document.body) document.body.appendChild(menu);
    // 横スクロールバー内だと absolute が切れるため fixed ではみ出して表示
    const anchor = (ev && (ev.currentTarget || ev.target)) || null;
    window.positionAccountMenuDropdown_(menu, anchor);
  };

  window.closeAccountMenu = function () {
    const menu = document.getElementById('accountMenuDropdown');
    if (!menu) return;
    menu.style.display = 'none';
    menu.style.position = '';
    menu.style.top = '';
    menu.style.left = '';
    menu.style.right = '';
    menu.style.bottom = '';
  };

  document.addEventListener('click', function () {
    window.closeAccountMenu();
    if (typeof window.closeWorkerMoreMenu_ === 'function') window.closeWorkerMoreMenu_();
  });

  document.addEventListener('DOMContentLoaded', function () {
    window.refreshAccountNameButtons();
  });
  // 遅延読み込みページ向けにも一度走らせる
  setTimeout(function () { window.refreshAccountNameButtons(); }, 300);

  function alertMsg(msg) {
    if (typeof customAlert === 'function') customAlert(msg);
    else if (window.customAlert) window.customAlert(msg);
    else alert(msg);
  }

  function confirmMsg(msg) {
    if (typeof customConfirm === 'function') return customConfirm(msg);
    if (typeof window.customConfirm === 'function') return window.customConfirm(msg);
    return Promise.resolve(window.confirm(msg));
  }

  function toYmd(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    if (isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function todayYmd() {
    return toYmd(new Date());
  }

  function localeDateToYmd(localeStr) {
    if (!localeStr) return '';
    const normalized = normalizeDateKey(localeStr);
    if (normalized) return normalized;
    try {
      const d = new Date(localeStr);
      if (!isNaN(d.getTime())) return toYmd(d);
    } catch (e) {}
    return '';
  }

  /** 出勤中かつ出勤日が今日より前 → 退勤忘れ（端末ローカル判定） */
  function getForgotClockOutInfo() {
    try {
      const active = JSON.parse(localStorage.getItem('passionMapClockIn') || 'null');
      if (!active || !active.active) return null;

      const todayState = JSON.parse(localStorage.getItem('passionMapClockInToday') || 'null');
      const todayLocale = new Date().toLocaleDateString();
      const todayIso = todayYmd();

      let clockInDateYmd =
        (active.dateYmd && normalizeDateKey(active.dateYmd)) ||
        (todayState && todayState.dateYmd && normalizeDateKey(todayState.dateYmd)) ||
        '';

      const storedLocale = (todayState && todayState.date) || active.dateLocale || '';
      if (!clockInDateYmd && storedLocale) {
        if (storedLocale === todayLocale) return null;
        clockInDateYmd = localeDateToYmd(storedLocale);
      }

      if (!clockInDateYmd) return null;
      if (clockInDateYmd >= todayIso) return null;

      return {
        clockInTime: active.time || (todayState && todayState.time) || getClockInTimeStr(),
        clockInDateYmd: clockInDateYmd,
        clockInDateLocale: storedLocale || clockInDateYmd
      };
    } catch (e) {
      return null;
    }
  }

  function getCurrentUserName() {
    try {
      if (typeof currentUser !== 'undefined' && currentUser) return String(currentUser);
    } catch (e) {}
    return localStorage.getItem('passionMapUserName') || '';
  }

  function clearStaleLocalClockInState(serverClockOutMs) {
    const wasClockedIn = isLocallyClockedIn();
    const gpsUntil = getActiveGpsUntil_();
    try {
      localStorage.removeItem('passionMapClockIn');
      localStorage.removeItem('passionMapClockInToday');
      clearLunchBreak();
    } catch (e) {}
    try { window._trackingListOpenClockIn = null; } catch (e2) {}
    clearPending();
    applyGpsAfterClockOut_(wasClockedIn ? serverClockOutMs : (gpsUntil && (serverClockOutMs || gpsUntil)));
    if (window.clockInMarker) {
      try { window.clockInMarker.setMap(null); } catch (e) {}
      window.clockInMarker = null;
    }
    if (typeof window.syncTrackingUI === 'function') window.syncTrackingUI();
  }

  function isLocallyClockedIn() {
    try {
      const active = JSON.parse(localStorage.getItem('passionMapClockIn') || 'null');
      if (active && active.active !== false && (active.time || active.dateYmd)) return true;
    } catch (e) {}
    return !!(
      (window.passionWatchId !== null && window.passionWatchId !== undefined) ||
      localStorage.getItem('passionMapClockIn')
    );
  }

  // ---- 未来の時刻で退勤したとき、その時刻まで GPS を続ける ----
  let _gpsUntilTimer = null;
  let _webGeoDenied = false; // 位置情報が拒否されていると記録できないので、延長もしない

  try {
    navigator.permissions.query({ name: 'geolocation' }).then((perm) => {
      const update = () => { _webGeoDenied = perm.state === 'denied'; };
      update();
      perm.onchange = update;
    }).catch(() => {});
  } catch (e) {}

  function normGpsUser_(name) {
    return String(name || '').replace(/\s+/g, '');
  }

  function readGpsUntil_() {
    try {
      const rec = JSON.parse(localStorage.getItem(GPS_UNTIL_KEY) || 'null');
      const until = Number(rec && rec.until);
      return until > 0 ? { until: until, userName: rec.userName } : null;
    } catch (e) {
      return null;
    }
  }

  /** 有効な延長の終了時刻（なければ 0）。出勤中は勤務が優先で、延長は無効 */
  function getActiveGpsUntil_(nowMs) {
    const rec = readGpsUntil_();
    if (!rec) return 0;
    const now = nowMs || Date.now();
    if (now >= rec.until || rec.until - now > GPS_UNTIL_MAX_MS) return 0;
    const user = normGpsUser_(getCurrentUserName());
    if (!user || user !== normGpsUser_(rec.userName)) return 0;
    if (localStorage.getItem('passionMapClockIn')) return 0;
    return canExtendGps_() ? rec.until : 0;
  }

  function isGpsTrackingAllowed_(nowMs) {
    return isLocallyClockedIn() || getActiveGpsUntil_(nowMs) > 0;
  }

  function hasNativeStopAt_() {
    return hasNativeBgTrackingBridge_() &&
      typeof window.PassionMapAndroidLocation.setStopAt === 'function';
  }

  /** v1.11 以前の APK は時刻指定で止められず記録が続くおそれがあるため、延長しない */
  function canExtendGps_() {
    if (!hasNativeBgTrackingBridge_()) return !!navigator.geolocation && !_webGeoDenied;
    const st = getNativeBgStatus_();
    return hasNativeStopAt_() && !(st && st.hasFineLocation === false);
  }

  /** 記録中の APK の停止時刻を画面側の状態に合わせる。失敗時は false */
  function syncNativeStopAt_() {
    if (!hasNativeStopAt_()) return true;
    const st = getNativeBgStatus_();
    if (!st || !st.running) return true;
    const want = getActiveGpsUntil_();
    if (!want && !isLocallyClockedIn()) return true;
    if ((Number(st.stopAt) || 0) === want) return true;
    try {
      window.PassionMapAndroidLocation.setStopAt(want);
      return true;
    } catch (e) {
      console.warn('GPS停止時刻の設定に失敗:', e);
      return false;
    }
  }

  function stopGpsTracking_() {
    clearWatchers();
    try {
      if (isNativeBgTrackingRunning_()) stopNativeBgTracking_();
    } catch (e) {}
  }

  function clearGpsUntil_() {
    if (_gpsUntilTimer) clearTimeout(_gpsUntilTimer);
    _gpsUntilTimer = null;
    try { localStorage.removeItem(GPS_UNTIL_KEY); } catch (e) {}
  }

  /**
   * 延長の期限を確認し、終わっていれば片付けて GPS を止める。
   * 毎回 localStorage から判定し直すので、古いタイマーが次の勤務の GPS を止めることはない。
   */
  function checkGpsUntil_() {
    if (_gpsUntilTimer) clearTimeout(_gpsUntilTimer);
    _gpsUntilTimer = null;
    const until = getActiveGpsUntil_();
    if (until) {
      // 端末のスリープなどで長いタイマーは遅れるため、短い間隔で確認し直す
      _gpsUntilTimer = setTimeout(checkGpsUntil_, Math.min(until - Date.now(), GPS_UNTIL_CHECK_MS));
      return;
    }
    if (localStorage.getItem(GPS_UNTIL_KEY) === null) return;
    clearGpsUntil_();
    if (!isGpsTrackingAllowed_()) stopGpsTracking_();
  }

  /**
   * 退勤後の GPS を決める（端末の出勤状態を消したあとに呼ぶ）。
   * 退勤時刻が 12 時間以内の未来ならその時刻まで続け、それ以外はすぐ止める。
   * @returns {number} 延長の終了時刻。止めた場合は 0
   */
  function applyGpsAfterClockOut_(clockOutMs) {
    const until = Number(clockOutMs) || 0;
    const now = Date.now();
    const user = getCurrentUserName();
    clearGpsUntil_();
    try { localStorage.removeItem(VOIDED_CLOCKOUT_KEY); } catch (e) {}
    if (user && until > now && until - now <= GPS_UNTIL_MAX_MS) {
      clearLegacyWatchers_();
      try {
        localStorage.setItem(GPS_UNTIL_KEY, JSON.stringify({ until: until, userName: user }));
      } catch (e) {}
      if (getActiveGpsUntil_() === until && syncNativeStopAt_()) {
        checkGpsUntil_();
        startMovementTracking_();
        return until;
      }
      clearGpsUntil_();
    }
    clearWatchers();
    try { stopNativeBgTracking_(); } catch (e) {}
    return 0;
  }

  function formatGpsUntil_(until) {
    const d = new Date(until);
    const hm = padHm_(d.getHours(), d.getMinutes());
    return toYmd(d) === todayYmd() ? hm : ((d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm);
  }

  window.applyGpsAfterClockOut_ = applyGpsAfterClockOut_;
  window.formatGpsUntil_ = formatGpsUntil_;

  function clockOutMsFrom_(dateYmd, timeHm) {
    const ymd = normalizeDateKey(dateYmd);
    const hm = normalizeTimeHm(timeHm);
    if (!ymd || !hm) return 0;
    return parseClockDateTime(ymd, hm).getTime() || 0;
  }

  /**
   * 再出勤・退勤取消で延長を解除する（出勤状態を保存する前に呼ぶ）。
   * サーバーは打刻を時刻順に並べるため、取り消した未来の退勤がその後も「退勤済み」と返る。
   * その応答で新しい勤務を閉じないよう、無効にした退勤時刻を覚えておく。
   */
  function voidFutureClockOut_() {
    const snap = loadLastClockOutSnapshot() || window._cancelableClockOutFromServer;
    const outMs = getActiveGpsUntil_() || (snap ? clockOutMsFrom_(snap.clockOutDate, snap.clockOutTime) : 0);
    clearGpsUntil_();
    try {
      if (outMs > Date.now()) {
        localStorage.setItem(VOIDED_CLOCKOUT_KEY, JSON.stringify({ outMs: outMs, userName: getCurrentUserName() }));
      }
    } catch (e) {}
  }

  /** 「退勤済み」という応答が、取り消した退勤だけによるものか */
  async function isVoidedClockOutResponse_(serverClockOutMs) {
    if (!localStorage.getItem('passionMapClockIn')) return false;
    let rec = null;
    try { rec = JSON.parse(localStorage.getItem(VOIDED_CLOCKOUT_KEY) || 'null'); } catch (e) {}
    const user = getCurrentUserName();
    if (!rec || normGpsUser_(rec.userName) !== normGpsUser_(user)) return false;
    const outMs = Number(rec.outMs);
    if (serverClockOutMs) return serverClockOutMs === outMs;
    // 退勤日が今日でないと、応答に退勤時刻が入らない。最後の打刻が取り消した退勤のままかを確かめる
    try {
      const res = await callGAS('getTrackingData', { userName: user, attendanceOnly: true });
      const last = ((res && res.trackingData) || []).slice(-1)[0];
      return !!last && String(last.type).indexOf('退勤') === 0 && Date.parse(last.time) === outMs;
    } catch (e) {
      return true; // 確かめられないうちは勤務を閉じない（次の確認で決まる）
    }
  }

  window.addEventListener('storage', function (ev) {
    if (!ev || (ev.key !== GPS_UNTIL_KEY && ev.key !== null)) return;
    checkGpsUntil_();
    if (isGpsTrackingAllowed_()) startMovementTracking_();
    else stopGpsTracking_();
  });

  function getActiveClockInDateYmd() {
    try {
      const active = JSON.parse(localStorage.getItem('passionMapClockIn') || 'null');
      if (active) {
        const y =
          active.dateYmd ||
          localeDateToYmd(active.date || active.dateLocale) ||
          '';
        if (y) return y;
      }
    } catch (e) {}
    try {
      const today = JSON.parse(localStorage.getItem('passionMapClockInToday') || 'null');
      if (today && today.dateYmd) return today.dateYmd;
    } catch (e) {}
    return todayYmd();
  }

  function lunchStorageKey() {
    const user = String(localStorage.getItem('passionMapUserName') || '').replace(/\s+/g, '');
    return user ? (LUNCH_KEY + ':' + user) : LUNCH_KEY;
  }

  function loadLunchBreak(dateYmd) {
    try {
      const keys = [lunchStorageKey()];
      if (keys[0] !== LUNCH_KEY) keys.push(LUNCH_KEY);
      let data = null;
      for (let i = 0; i < keys.length; i++) {
        const raw = localStorage.getItem(keys[i]);
        if (!raw) continue;
        try { data = JSON.parse(raw); } catch (e) { data = null; }
        if (data) break;
      }
      if (!data && typeof window.getCachedLunchHint === 'function') {
        data = window.getCachedLunchHint(dateYmd || getActiveClockInDateYmd());
      }
      if (!data) return null;
      const y = dateYmd || getActiveClockInDateYmd();
      if (data.dateYmd && data.dateYmd !== y) return null;
      return Object.assign({}, data, {
        start: normalizeTimeHm(data.start),
        end: normalizeTimeHm(data.end)
      });
    } catch (e) {
      return null;
    }
  }

  function saveLunchBreak(data) {
    try {
      const payload = data ? Object.assign({}, data) : data;
      if (payload) {
        if (payload.start != null) payload.start = normalizeTimeHm(payload.start);
        if (payload.end != null) payload.end = normalizeTimeHm(payload.end);
      }
      localStorage.setItem(lunchStorageKey(), JSON.stringify(payload));
      if (lunchStorageKey() !== LUNCH_KEY) {
        try { localStorage.removeItem(LUNCH_KEY); } catch (e2) {}
      }
      if (payload && typeof window.saveCachedLunchHint === 'function') {
        window.saveCachedLunchHint({
          dateYmd: payload.dateYmd || getActiveClockInDateYmd(),
          registered: payload.registered !== false,
          enabled: !!payload.enabled,
          start: payload.start || '',
          end: payload.end || ''
        });
      }
    } catch (e) {}
  }

  function clearLunchBreak() {
    try {
      localStorage.removeItem(lunchStorageKey());
      localStorage.removeItem(LUNCH_KEY);
    } catch (e) {}
    try {
      const cache = (typeof window.loadCachedWorkTimeHints === 'function')
        ? window.loadCachedWorkTimeHints()
        : null;
      if (cache && cache.lunch) {
        delete cache.lunch;
        cache.updatedAt = Date.now();
        localStorage.setItem(window.getWorkTimeHintsCacheKey(), JSON.stringify(cache));
      }
    } catch (e2) {}
  }

  function saveLastClockOutSnapshot(pending) {
    if (!pending) return;
    try {
      const snap = {
        savedDateYmd: todayYmd(),
        workDateYmd: pending.workDateYmd || pending.clockInDateYmd || todayYmd(),
        clockInTime: pending.clockInTime || '',
        clockInDateYmd: pending.clockInDateYmd || pending.workDateYmd || todayYmd(),
        clockOutDate: pending.clockOutDate || todayYmd(),
        clockOutTime: pending.clockOutTime || '',
        lunchEnabled: !!pending.lunchEnabled,
        lunchStart: normalizeTimeHm(pending.lunchStart) || '',
        lunchEnd: normalizeTimeHm(pending.lunchEnd) || '',
        lunchRegistered: true,
        midBreakMins: pending.midBreakMins || 0,
        savedAt: Date.now()
      };
      localStorage.setItem(LAST_CLOCKOUT_KEY, JSON.stringify(snap));
    } catch (e) {}
  }

  function loadLastClockOutSnapshot() {
    try {
      const raw = localStorage.getItem(LAST_CLOCKOUT_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function clearLastClockOutSnapshot() {
    try {
      localStorage.removeItem(LAST_CLOCKOUT_KEY);
    } catch (e) {}
  }

  /** 同日中なら退勤取り消し可能なスナップショットを返す */
  function getCancelableClockOutLocal() {
    const snap = loadLastClockOutSnapshot();
    if (!snap) return null;
    const today = todayYmd();
    const outDate = normalizeDateKey(snap.clockOutDate) || snap.savedDateYmd;
    if (snap.savedDateYmd !== today) return null;
    if (outDate !== today) return null;
    if (!snap.clockInTime) return null;
    return snap;
  }

  function openCancelClockOutModal(snap) {
    if (!snap) return;
    const inT = snap.clockInTime || '--:--';
    const outT = snap.clockOutTime || '--:--';
    let html = `<h3 style="margin-top:0; color:#e65100;">↩️ 退勤の取り消し</h3>`;
    html += `<div style="background:#fff3e0; border:1px solid #ffe0b2; border-radius:8px; padding:12px; margin-bottom:12px; font-size:13px; line-height:1.6; color:#e65100;">`;
    html += `<b>本日はすでに退勤済みです</b><br>間違えて退勤した場合は、取り消して出勤中に戻せます。`;
    html += `</div>`;
    html += `<div style="font-size:14px; color:#333; margin-bottom:14px; line-height:1.7;">`;
    html += `出勤 <b>${inT}</b> 〜 退勤 <b>${outT}</b>`;
    html += `</div>`;
    html += `<div style="display:flex; flex-direction:column; gap:10px;">`;
    html += `  <button onclick="confirmCancelTodaysClockOut()" style="background:#FF9800; color:white; width:100%; padding:14px; border-radius:4px; border:none; font-weight:bold; cursor:pointer; font-size:15px;">退勤を取り消す（出勤中に戻す）</button>`;
    html += `  <button onclick="openFreshClockInFromCancelModal()" style="background:#fff; color:#2e7d32; width:100%; padding:12px; border-radius:4px; border:1px solid #4CAF50; font-weight:bold; cursor:pointer;">新しく出勤する</button>`;
    html += `  <button onclick="document.getElementById('modal').style.display='none'" style="background:#eee; color:#333; width:100%; padding:10px; border-radius:4px; border:none; font-weight:bold; cursor:pointer;">閉じる</button>`;
    html += `</div>`;
    showClockModal(html);
  }
  window.openCancelClockOutModal = openCancelClockOutModal;

  window.openFreshClockInFromCancelModal = function () {
    openClockInModal();
  };

  function padHm_(h, m) {
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }

  function roundHm5_(hm) {
    const p = String(hm || '').split(':');
    let h = parseInt(p[0], 10);
    let m = parseInt(p[1], 10);
    if (isNaN(h) || isNaN(m)) return '';
    m = Math.round(m / 5) * 5;
    if (m >= 60) {
      m = 0;
      h = (h + 1) % 24;
    }
    if (h < 0) h = 0;
    if (h > 23) h = 23;
    return padHm_(h, m);
  }

  function rememberClockInTime(hm) {
    const rounded = roundHm5_(hm);
    if (!rounded) return;
    try {
      const list = JSON.parse(localStorage.getItem(CLOCKIN_HIST_KEY) || '[]');
      const next = Array.isArray(list) ? list : [];
      next.push({ t: rounded, at: Date.now() });
      localStorage.setItem(CLOCKIN_HIST_KEY, JSON.stringify(next.slice(-120)));
    } catch (e) {}
  }

  function mostFrequentClockInTimeLocal() {
    let list = [];
    try {
      list = JSON.parse(localStorage.getItem(CLOCKIN_HIST_KEY) || '[]');
    } catch (e) {
      list = [];
    }
    if (!Array.isArray(list) || !list.length) return '';
    const counts = {};
    list.forEach(function (row) {
      const t = roundHm5_(row && (row.t || row));
      if (!t) return;
      counts[t] = (counts[t] || 0) + 1;
    });
    let best = '';
    let bestN = 0;
    Object.keys(counts).forEach(function (t) {
      if (counts[t] > bestN || (counts[t] === bestN && t < best)) {
        best = t;
        bestN = counts[t];
      }
    });
    return best;
  }

  function clockInPresetBtnStyle_() {
    return 'background:#fff;color:#2e7d32;border:1px solid #81c784;border-radius:8px;padding:10px 8px;font-weight:bold;font-size:12px;line-height:1.35;cursor:pointer;';
  }

  function buildClockInPresetButtonsHtml() {
    const freq = window._frequentClockInTime || mostFrequentClockInTimeLocal();
    const freqLabel = freq ? ('よく登録する時間に合わせる<br><span style="font-size:11px;font-weight:normal;color:#555;">（' + freq + '）</span>') : 'よく登録する時間に合わせる';
    let html = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 14px;">';
    html += '<button type="button" onclick="setClockInPreset(\'now\')" style="' + clockInPresetBtnStyle_() + '">今の時間に合わせる</button>';
    html += '<button type="button" onclick="setClockInPreset(\'08:00\')" style="' + clockInPresetBtnStyle_() + '">8時に合わせる</button>';
    html += '<button type="button" onclick="setClockInPreset(\'13:00\')" style="' + clockInPresetBtnStyle_() + '">13時に合わせる</button>';
    html += '<button type="button" id="clockInPresetFreqBtn" onclick="setClockInPreset(\'frequent\')" style="' + clockInPresetBtnStyle_() + '">' + freqLabel + '</button>';
    html += '</div>';
    return html;
  }

  function refreshFrequentClockInButtonLabel_(time) {
    const btn = document.getElementById('clockInPresetFreqBtn');
    if (!btn) return;
    if (time) {
      btn.innerHTML = 'よく登録する時間に合わせる<br><span style="font-size:11px;font-weight:normal;color:#555;">（' + time + '）</span>';
    } else {
      btn.textContent = 'よく登録する時間に合わせる';
    }
  }

  function loadFrequentClockInTime_() {
    const local = mostFrequentClockInTimeLocal();
    if (local) window._frequentClockInTime = local;
    const user = getCurrentUserName();
    if (!user || typeof callGAS !== 'function') {
      refreshFrequentClockInButtonLabel_(window._frequentClockInTime || '');
      return;
    }
    callGAS('getFrequentClockInTimes', { userName: user }).then(function (res) {
      const t = res && res.mostFrequent ? String(res.mostFrequent) : '';
      if (t) window._frequentClockInTime = t;
      else if (!window._frequentClockInTime) window._frequentClockInTime = local;
      refreshFrequentClockInButtonLabel_(window._frequentClockInTime || '');
    }).catch(function () {
      refreshFrequentClockInButtonLabel_(window._frequentClockInTime || local || '');
    });
  }

  window.setClockInPreset = function (kind) {
    const input = document.getElementById('clockInTime');
    if (!input) return;
    let hm = '';
    if (kind === 'now') {
      const now = new Date();
      hm = padHm_(now.getHours(), now.getMinutes());
    } else if (kind === 'frequent') {
      hm = window._frequentClockInTime || mostFrequentClockInTimeLocal();
      if (!hm) {
        alertMsg('まだよく登録する出勤時間がありません。今の時間・8時・13時から選ぶか、時間を直接指定してください。');
        return;
      }
    } else {
      hm = String(kind || '');
    }
    if (!/^\d{2}:\d{2}$/.test(hm)) return;
    input.value = hm;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.style.background = '#e8f5e9';
    setTimeout(function () {
      if (input) input.style.background = '#fff';
    }, 400);
  };

  window.adjustClockInTime = function (targetInputId, deltaMinutes) {
    const input = document.getElementById(targetInputId);
    if (!input) return;
    const val = String(input.value || '').trim();
    let mins = timeToMins(val);
    if (mins == null) {
      const now = new Date();
      mins = now.getHours() * 60 + now.getMinutes();
    }
    let newMins = mins + parseInt(deltaMinutes, 10);
    newMins = ((newMins % 1440) + 1440) % 1440;
    const newTime = minsToHm(newMins);
    input.value = newTime;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.style.background = '#e8f5e9';
    setTimeout(function () {
      if (input) input.style.background = '#fff';
    }, 400);
  };

  function buildClockInAdjustmentButtonsHtml(targetInputId) {
    const target = String(targetInputId || 'clockInTime').replace(/'/g, "\\'");
    const btnPos = 'background:#f1f8e9;color:#2e7d32;border:1px solid #a5d6a7;border-radius:6px;padding:8px 4px;font-weight:bold;font-size:12px;cursor:pointer;text-align:center;';
    const btnNeg = 'background:#fff3e0;color:#e65100;border:1px solid #ffcc80;border-radius:6px;padding:8px 4px;font-weight:bold;font-size:12px;cursor:pointer;text-align:center;';
    let html = '<div style="display:grid;grid-template-columns:repeat(3, 1fr);gap:6px;margin:0 0 10px;">';
    html += '<button type="button" onclick="adjustClockInTime(\'' + target + '\', 60)" style="' + btnPos + '">+1時間</button>';
    html += '<button type="button" onclick="adjustClockInTime(\'' + target + '\', 30)" style="' + btnPos + '">+30分</button>';
    html += '<button type="button" onclick="adjustClockInTime(\'' + target + '\', 15)" style="' + btnPos + '">+15分</button>';
    html += '<button type="button" onclick="adjustClockInTime(\'' + target + '\', -60)" style="' + btnNeg + '">-1時間</button>';
    html += '<button type="button" onclick="adjustClockInTime(\'' + target + '\', -30)" style="' + btnNeg + '">-30分</button>';
    html += '<button type="button" onclick="adjustClockInTime(\'' + target + '\', -15)" style="' + btnNeg + '">-15分</button>';
    html += '</div>';
    return html;
  }

  /** 出勤モーダルを即表示（サーバー待ちなし） */
  function openClockInModal() {
    if (!navigator.geolocation) {
      alertMsg('お使いの端末ではGPSがサポートされていません。');
      return;
    }
    const dt = defaultDateTime();
    let html = `<h3 style="margin-top:0; color:#4CAF50;">🏃‍♂️ 出勤処理</h3>`;
    html += `<label class="form-label" style="display:block; margin-bottom:5px;">出勤日</label>`;
    html += `<input type="date" id="clockInDate" class="form-input" style="width:100%; box-sizing:border-box; padding:10px; font-size:16px; margin-bottom:10px;" value="${dt.date}">`;
    html += `<label class="form-label" style="display:block; margin-bottom:5px;">出勤時間</label>`;
    html += `<input type="text" id="clockInTime" class="form-input app-time-input" readonly inputmode="none" style="width:100%; box-sizing:border-box; padding:10px; font-size:16px; margin-bottom:10px; background:#fff; cursor:pointer;" value="${dt.time}" onclick="if(window.openAppTimePicker) openAppTimePicker('clockInTime', '出勤時間')">`;
    html += buildClockInAdjustmentButtonsHtml('clockInTime');
    html += buildClockInPresetButtonsHtml();
    html += `<div style="display:flex; gap:10px;">`;
    html += `  <button id="confirmClockInBtn" onclick="confirmClockIn()" style="background:#4CAF50; color:white; flex:1; padding:12px; border-radius:4px; border:none; font-weight:bold; cursor:pointer;">出勤する</button>`;
    html += `  <button onclick="document.getElementById('modal').style.display='none'" style="background:#ccc; color:#333; flex:1; padding:12px; border-radius:4px; border:none; font-weight:bold; cursor:pointer;">キャンセル</button>`;
    html += `</div>`;
    showClockModal(html);
    loadFrequentClockInTime_();
  }
  window.openClockInModal = openClockInModal;

  window.confirmCancelTodaysClockOut = function () {
    const snap = getCancelableClockOutLocal() || window._cancelableClockOutFromServer;
    if (!snap) {
      alertMsg('取り消せる本日の退勤がありません。');
      hideClockModal();
      return;
    }
    const today = todayYmd();
    const outDate = normalizeDateKey(snap.clockOutDate || snap.clockOutDateYmd) || snap.savedDateYmd;
    if (outDate && outDate !== today) {
      alertMsg('退勤の取り消しは、退勤した当日のみ可能です。');
      return;
    }

    const dateYmd = normalizeDateKey(snap.clockInDateYmd) || today;
    const timeStr = snap.clockInTime || '08:00';
    const dateLocale = new Date().toLocaleDateString();

    const clockInState = {
      lat: '',
      lng: '',
      time: timeStr,
      active: true,
      dateYmd: dateYmd,
      dateLocale: dateLocale
    };
    const clockInTodayState = {
      lat: '',
      lng: '',
      time: timeStr,
      date: dateLocale,
      dateYmd: dateYmd
    };
    try {
      const prev = JSON.parse(localStorage.getItem('passionMapClockInToday') || 'null');
      if (prev) {
        if (prev.lat != null) {
          clockInState.lat = prev.lat;
          clockInTodayState.lat = prev.lat;
        }
        if (prev.lng != null) {
          clockInState.lng = prev.lng;
          clockInTodayState.lng = prev.lng;
        }
      }
    } catch (e) {}

    voidFutureClockOut_();
    localStorage.setItem('passionMapClockIn', JSON.stringify(clockInState));
    localStorage.setItem('passionMapClockInToday', JSON.stringify(clockInTodayState));

    // 昼休憩状態も退勤前に戻す
    if (snap.lunchRegistered || snap.lunchEnabled != null || snap.lunchStart || snap.lunchEnd) {
      saveLunchBreak({
        registered: snap.lunchRegistered !== false,
        enabled: !!snap.lunchEnabled,
        dateYmd: dateYmd,
        start: snap.lunchEnabled ? (snap.lunchStart || '') : '',
        end: snap.lunchEnabled ? (snap.lunchEnd || '') : ''
      });
    }

    clearLastClockOutSnapshot();
    window._cancelableClockOutFromServer = null;
    window._clockOutUndoUntil = Date.now() + 90000;
    clearPending();

    hideClockModal();
    if (typeof window.syncTrackingUI === 'function') window.syncTrackingUI();
    else refreshTrackingModeUI();
    try { startNativeBgTracking_({ promptPermission: true }); } catch (eBg) {}

    const user = getCurrentUserName();
    if (user && typeof callGAS === 'function') {
      callGAS('saveTrackingData', {
        userName: user,
        lat: 0,
        lng: 0,
        type: '退勤取消',
        time: Date.now()
      })
        .then(() => {
          window._clockOutUndoUntil = Date.now() + 15000;
        })
        .catch((e) => console.warn('退勤取消の送信エラー', e));
    }

    alertMsg('退勤を取り消しました。出勤中に戻ります。');
  };

  /**
   * 出退勤ボタンのモード
   * clockIn: 未出勤 / lunch: 出勤中で昼休憩未登録 / clockOut: 昼休憩登録済（orなし確定）／退勤忘れ
   */
  function getTrackingMode() {
    if (!isLocallyClockedIn()) return 'clockIn';
    // 過去日の未退勤（退勤忘れ）は昼休憩を挟まず退勤ボタンにする
    // （マイページ「出勤中」とボタン表示を一致させる）
    try {
      if (typeof getForgotClockOutInfo === 'function' && getForgotClockOutInfo()) {
        return 'clockOut';
      }
    } catch (e) {}
    const lunch = loadLunchBreak(getActiveClockInDateYmd());
    if (!lunch || lunch.registered !== true) return 'lunch';
    return 'clockOut';
  }

  function isSimpleClockButton_() {
    const btn = document.getElementById('btnTracking');
    return !!(btn && btn.getAttribute('data-simple-clock') === '1');
  }

  let _simpleClockToastTimer = null;
  function showSimpleClockToast_(message, isClockedIn) {
    try {
      let el = document.getElementById('simpleClockStatusToast');
      if (!el) {
        el = document.createElement('div');
        el.id = 'simpleClockStatusToast';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        document.body.appendChild(el);
      }
      const bg = isClockedIn ? 'rgba(46, 125, 50, 0.94)' : 'rgba(55, 71, 79, 0.94)';
      el.style.cssText =
        'position:fixed;left:50%;bottom:max(22px, calc(env(safe-area-inset-bottom, 0px) + 22px));' +
        'transform:translateX(-50%) translateY(0);z-index:12500;pointer-events:none;' +
        'background:' + bg + ';color:#fff;padding:10px 16px;border-radius:22px;' +
        'font-size:13px;font-weight:bold;text-align:center;box-shadow:0 4px 16px rgba(0,0,0,0.3);' +
        'opacity:1;transition:opacity 0.25s ease, transform 0.25s ease;' +
        'box-sizing:border-box;width:max-content;max-width:calc(100vw - 24px);';
      el.textContent = String(message || '');
      if (_simpleClockToastTimer) {
        clearTimeout(_simpleClockToastTimer);
        _simpleClockToastTimer = null;
      }
      _simpleClockToastTimer = setTimeout(() => {
        if (!el) return;
        el.style.opacity = '0';
        el.style.transform = 'translateX(-50%) translateY(8px)';
      }, 2600);
    } catch (e) {}
  }

  function refreshTrackingModeUI() {
    const btn = document.getElementById('btnTracking');
    if (btn) {
      if (btn.getAttribute('data-simple-clock') === '1') {
        const active = isLocallyClockedIn();
        const isJmguideClock = btn.getAttribute('data-clock-ui') === 'jmguide' || btn.classList.contains('pg-clock-fab');
        btn.classList.remove('clock-out-nudge');
        if (isJmguideClock) {
          btn.style.backgroundColor = '';
          btn.style.color = '';
          btn.classList.toggle('is-clocked-in', active);
          btn.title = active
            ? '出勤中（押すと退勤中に切替・GPS移動記録ON）'
            : '退勤中（押すと出勤中に切替・GPS移動記録ON）';
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
          btn.innerHTML = '<span class="pg-clock-dot" aria-hidden="true"></span><span class="clock-btn-label">' + (active ? '出勤中' : '退勤中') + '</span>';
        } else if (active) {
          btn.classList.add('is-clocked-in');
          btn.style.backgroundColor = '#4CAF50';
          btn.style.color = '#ffffff';
          btn.title = '出勤中（押すと退勤中に切替・GPS移動記録ON）';
          btn.setAttribute('aria-pressed', 'true');
          btn.innerHTML = '<span class="clock-btn-icon">' + (typeof window.pmIconHtml === 'function' ? window.pmIconHtml('clock', 'clock') : '🏃‍♂️') + '</span><span class="clock-btn-label">出勤中</span>';
        } else {
          btn.classList.remove('is-clocked-in');
          btn.style.backgroundColor = '#ffffff';
          btn.style.color = '#546E7A';
          btn.title = '退勤中（押すと出勤中に切替・GPS移動記録ON）';
          btn.setAttribute('aria-pressed', 'false');
          btn.innerHTML = '<span class="clock-btn-icon">' + (typeof window.pmIconHtml === 'function' ? window.pmIconHtml('clock', 'clock') : '🏃‍♂️') + '</span><span class="clock-btn-label">退勤中</span>';
        }
      } else {
        const mode = getTrackingMode();
        if (mode === 'clockIn') {
          btn.style.backgroundColor = 'white';
          btn.style.color = '#4CAF50';
          btn.title = '出勤';
          btn.innerHTML = '🏃‍♂️';
        } else if (mode === 'lunch') {
          btn.style.backgroundColor = '#FF9800';
          btn.style.color = 'white';
          btn.title = '昼休憩登録';
          btn.innerHTML = '🍱<br><span style="font-size:10px; line-height:1;">昼休憩</span>';
        } else {
          btn.style.backgroundColor = '#4CAF50';
          btn.style.color = 'white';
          const forgot =
            typeof getForgotClockOutInfo === 'function' ? getForgotClockOutInfo() : null;
          btn.title = forgot ? '退勤処理（未完了の出勤あり）' : '退勤処理';
          btn.innerHTML = '🏃‍♂️<br><span style="font-size:10px; line-height:1;">退勤</span>';
        }
        try {
          const near = typeof window.isNearClockOutTime_ === 'function' && window.isNearClockOutTime_();
          if (near && mode !== 'clockIn') {
            btn.classList.add('clock-out-nudge');
            btn.title = '退勤時間が近づいています';
            btn.style.backgroundColor = '#E53935';
            btn.style.color = 'white';
            btn.innerHTML = '🏃‍♂️<br><span style="font-size:10px; line-height:1;">退勤</span>';
          } else {
            btn.classList.remove('clock-out-nudge');
          }
        } catch (e) {}
      }
    }
    if (typeof window.refreshClockOutNudgeUI_ === 'function') {
      try { window.refreshClockOutNudgeUI_(); } catch (e) {}
    }
    try {
      checkGpsUntil_();
      if (isGpsTrackingAllowed_()) {
        startMovementTracking_();
      } else {
        stopMovementTracking_();
        if (window.isNativeBgTrackingRunning_()) {
          stopNativeBgTracking_();
        }
      }
    } catch (eTrack) {}
  }
  window.getTrackingMode = getTrackingMode;
  window.loadLunchBreak = loadLunchBreak;
  window.saveLunchBreak = saveLunchBreak;
  window.refreshTrackingModeUI = refreshTrackingModeUI;
  window.getActiveClockInDateYmd = getActiveClockInDateYmd;
  window.getForgotClockOutInfo = getForgotClockOutInfo;

  /**
   * サーバーの出勤中状態をこの端末の localStorage / ボタン表示へ反映する。
   * （端末を変えても出退勤ボタンが連動するようにする）
   * ※退勤忘れ（前日以前の未退勤）でも復元する。しないとボタンが「出勤」のままになり退勤できない。
   */
  function applyOpenClockInFromServer(res) {
    if (!res || !res.open) return false;
    try {
      let lat = 0;
      let lng = 0;
      try {
        const existing = JSON.parse(localStorage.getItem('passionMapClockIn') || 'null');
        if (existing) {
          if (existing.lat != null) lat = existing.lat;
          if (existing.lng != null) lng = existing.lng;
        }
      } catch (e) {}

      const dateYmd = res.clockInDateYmd || todayYmd();
      // 直前に端末で出勤時間を直した場合は、サーバー反映待ち中に古い値で上書きしない
      let time = res.clockInTime || getClockInTimeStr() || '';
      try {
        if (window._clockInTimeLocalUntil && Date.now() < window._clockInTimeLocalUntil) {
          const localT = getClockInTimeStr();
          if (localT) time = localT;
        }
      } catch (e) {}
      const clockInState = {
        lat: lat,
        lng: lng,
        time: time,
        active: true,
        dateYmd: dateYmd,
        // 退勤忘れ判定は dateYmd を正とする。今日のロケール日付を入れると誤判定の元になる
        dateLocale: dateYmd,
        syncedFromServer: true,
        forgot: !!res.forgot
      };
      localStorage.setItem('passionMapClockIn', JSON.stringify(clockInState));
      localStorage.setItem(
        'passionMapClockInToday',
        JSON.stringify({
          time: time,
          dateYmd: dateYmd,
          date: dateYmd
        })
      );

      // 昼休憩もサーバー記録を正として同期（他端末で登録済みなら退勤ボタンへ）
      if (res.lunchRegistered === true) {
        saveLunchBreak({
          registered: true,
          enabled: !!res.lunchEnabled,
          dateYmd: dateYmd,
          start: res.lunchStart || '',
          end: res.lunchEnd || ''
        });
      }

      if (typeof window.syncTrackingUI === 'function') window.syncTrackingUI();
      else refreshTrackingModeUI();
      return true;
    } catch (e) {
      console.warn('出勤状態の端末同期に失敗:', e);
      return false;
    }
  }
  window.applyOpenClockInFromServer = applyOpenClockInFromServer;

  /**
   * サーバーの出退勤記録を正として退勤忘れを判定し、ボタン状態も端末間で揃える。
   * - 他端末で退勤済み → この端末の古い出勤状態を消す
   * - 他端末で出勤中 → この端末にも出勤中として反映する
   */
  async function resolveForgotClockOutInfo() {
    const localInfo = getForgotClockOutInfo();
    const user = getCurrentUserName();
    if (!user || typeof callGAS !== 'function') return localInfo;

    try {
      const res = await callGAS('getOpenClockInStatus', { userName: user });
      if (!res) return localInfo;

      // サーバー上は出勤が閉じている（退勤済み／取消済み／未出勤）
      if (!res.open) {
        // 直前に退勤取り消しした場合は、反映待ち中にローカル出勤を消さない
        if (window._clockOutUndoUntil && Date.now() < window._clockOutUndoUntil) {
          return null;
        }
        const serverClockOutMs = res.cancelableClockOut
          ? clockOutMsFrom_(res.clockOutDateYmd, res.clockOutTime)
          : 0;
        if (await isVoidedClockOutResponse_(serverClockOutMs)) {
          return getForgotClockOutInfo();
        }
        // マイページの打刻一覧で直近に「出勤中」と出ている場合は消さない
        // （getOpenClockInStatus と一覧の一時的な不一致で退勤できなくなるのを防ぐ）
        const listGuard = window._trackingListOpenClockIn;
        if (listGuard && listGuard.open && listGuard.until && Date.now() < listGuard.until) {
          applyOpenClockInFromServer({
            open: true,
            forgot: !!listGuard.forgot || (listGuard.dateYmd && listGuard.dateYmd < todayYmd()),
            clockInTime: listGuard.inTime || '',
            clockInDateYmd: listGuard.dateYmd || todayYmd(),
            lunchRegistered: false
          });
          return getForgotClockOutInfo();
        }
        // 本日の退勤取り消し候補を端末に保持（別端末退勤にも対応）
        if (res.cancelableClockOut) {
          window._cancelableClockOutFromServer = {
            savedDateYmd: res.todayYmd || todayYmd(),
            workDateYmd: res.clockInDateYmd || todayYmd(),
            clockInTime: res.clockInTime || '',
            clockInDateYmd: res.clockInDateYmd || todayYmd(),
            clockOutDate: res.clockOutDateYmd || res.todayYmd || todayYmd(),
            clockOutTime: res.clockOutTime || '',
            lunchEnabled: !!res.lunchEnabled,
            lunchStart: res.lunchStart || '',
            lunchEnd: res.lunchEnd || '',
            lunchRegistered: !!res.lunchRegistered,
            fromServer: true
          };
          // ローカルにスナップショットが無ければ補完
          if (!getCancelableClockOutLocal()) {
            try {
              localStorage.setItem(LAST_CLOCKOUT_KEY, JSON.stringify(window._cancelableClockOutFromServer));
            } catch (e) {}
          }
        } else {
          window._cancelableClockOutFromServer = null;
        }
        if (localInfo || localStorage.getItem('passionMapClockIn') || loadPending()) {
          clearStaleLocalClockInState(serverClockOutMs);
        } else {
          // 延長中に別の端末で退勤時刻が直されたら、その時刻に合わせる
          const gpsUntil = getActiveGpsUntil_();
          if (gpsUntil && serverClockOutMs && serverClockOutMs !== gpsUntil) {
            applyGpsAfterClockOut_(serverClockOutMs);
          }
          if (typeof window.refreshTrackingModeUI === 'function') refreshTrackingModeUI();
        }
        return null;
      }

      // サーバー上は出勤中だが、日付は今日 → 前日忘れではない（端末間で出勤状態を同期）
      if (res.open && !res.forgot) {
        applyOpenClockInFromServer(res);
        return null;
      }

      // サーバー上で前日以前の出勤が開いている → 退勤忘れ
      // ローカルにも出勤中として復元し、ボタンを「昼休憩／退勤」にする
      if (res.open && res.forgot) {
        applyOpenClockInFromServer(res);
        return {
          clockInTime: res.clockInTime || (localInfo && localInfo.clockInTime) || getClockInTimeStr(),
          clockInDateYmd: res.clockInDateYmd,
          clockInDateLocale: res.clockInDateYmd,
          fromServer: true
        };
      }
    } catch (e) {
      console.warn('出退勤状態のサーバー確認に失敗:', e);
    }
    return localInfo;
  }
  window.resolveForgotClockOutInfo = resolveForgotClockOutInfo;

  function parseClockDateTime(dateInput, timeInput) {
    const [y, mo, d] = dateInput.split('-').map(Number);
    const [hh, mm] = timeInput.split(':').map(Number);
    return new Date(y, mo - 1, d, hh, mm, 0, 0);
  }

  function defaultDateTime() {
    const now = new Date();
    return {
      date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
      time: now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0')
    };
  }

  // Sheetsの時刻セル由来Date（1899-12-30）や Date#toString() を HH:mm に揃える
  function normalizeTimeHm(t) {
    if (t == null || t === '') return '';
    if (t instanceof Date && !isNaN(t.getTime())) {
      return String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
    }
    if (typeof t === 'number' && isFinite(t)) {
      // Excel/Sheets の時刻シリアル（日の小数）または分
      if (t >= 0 && t < 1.5) {
        return minsToHm(Math.round((t % 1) * 24 * 60));
      }
      if (t >= 0 && t < 24 * 60) {
        return minsToHm(Math.round(t));
      }
    }
    const s = String(t).trim();
    if (!s) return '';
    let m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (m) {
      return String(parseInt(m[1], 10)).padStart(2, '0') + ':' + m[2];
    }
    // "Sat Dec 30 1899 12:00:00 GMT+0900 (Japan Standard Time)" など
    m = s.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\b/);
    if (m) {
      return String(parseInt(m[1], 10)).padStart(2, '0') + ':' + m[2];
    }
    try {
      const d = new Date(s);
      if (!isNaN(d.getTime())) {
        return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      }
    } catch (e) {}
    return '';
  }

  function timeToMins(hhmm) {
    const norm = normalizeTimeHm(hhmm);
    if (!norm || !norm.includes(':')) return null;
    const [h, m] = norm.split(':').map(Number);
    if (isNaN(h) || isNaN(m)) return null;
    return h * 60 + m;
  }

  function minsToHm(mins) {
    let m = ((mins % (24 * 60)) + 24 * 60) % (24 * 60);
    const hh = Math.floor(m / 60);
    const mm = m % 60;
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }

  function formatDuration(mins) {
    const n = Math.max(0, Math.round(mins));
    const h = Math.floor(n / 60);
    const m = n % 60;
    if (h <= 0) return m + '分';
    if (m <= 0) return h + '時間';
    return h + '時間' + m + '分';
  }

  function ymdFromDateInput(dateInput) {
    return dateInput; // YYYY-MM-DD
  }

  function normalizeDateKey(val) {
    if (!val) return '';
    if (val instanceof Date && !isNaN(val.getTime())) {
      return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`;
    }
    const s = String(val).trim();
    const m = s.match(/(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})/);
    if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
    const m2 = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m2) return m2[0];
    try {
      const d = new Date(s);
      if (!isNaN(d.getTime())) return normalizeDateKey(d);
    } catch (e) {}
    return '';
  }

  function loadBreakDefaults() {
    try {
      const raw = localStorage.getItem(BREAK_PREF_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        return {
          lunchEnabled: d.lunchEnabled !== false,
          lunchStart: normalizeTimeHm(d.lunchStart) || '12:00',
          lunchEnd: normalizeTimeHm(d.lunchEnd) || '13:00',
          midBreakMins: Number(d.midBreakMins) || 0
        };
      }
    } catch (e) {}
    return { lunchEnabled: true, lunchStart: '12:00', lunchEnd: '13:00', midBreakMins: 0 };
  }

  function saveBreakDefaults(d) {
    try {
      const payload = d ? Object.assign({}, d) : d;
      if (payload) {
        if (payload.lunchStart != null) payload.lunchStart = normalizeTimeHm(payload.lunchStart) || payload.lunchStart;
        if (payload.lunchEnd != null) payload.lunchEnd = normalizeTimeHm(payload.lunchEnd) || payload.lunchEnd;
      }
      localStorage.setItem(BREAK_PREF_KEY, JSON.stringify(payload));
    } catch (e) {}
  }

  function getClockInTimeStr() {
    try {
      const active = JSON.parse(localStorage.getItem('passionMapClockIn') || 'null');
      if (active && active.time) return active.time;
    } catch (e) {}
    try {
      const today = JSON.parse(localStorage.getItem('passionMapClockInToday') || 'null');
      if (today && today.time) return today.time;
    } catch (e) {}
    return '08:00';
  }

  /** 端末の出勤時刻を更新（マーカー表示用キャッシュ含む） */
  function setLocalClockInTime(timeStr, dateYmd) {
    const pad = String(timeStr || '').trim();
    const ymd = normalizeDateKey(dateYmd) || getActiveClockInDateYmd() || todayYmd();
    try {
      const active = JSON.parse(localStorage.getItem('passionMapClockIn') || 'null') || {};
      active.time = pad;
      active.active = true;
      if (ymd) {
        active.dateYmd = ymd;
        if (!active.dateLocale) active.dateLocale = new Date().toLocaleDateString();
      }
      localStorage.setItem('passionMapClockIn', JSON.stringify(active));
    } catch (e) {
      localStorage.setItem(
        'passionMapClockIn',
        JSON.stringify({ time: pad, active: true, dateYmd: ymd, dateLocale: new Date().toLocaleDateString() })
      );
    }
    try {
      const today = JSON.parse(localStorage.getItem('passionMapClockInToday') || 'null') || {};
      today.time = pad;
      if (ymd) today.dateYmd = ymd;
      if (!today.date) today.date = new Date().toLocaleDateString();
      localStorage.setItem('passionMapClockInToday', JSON.stringify(today));
    } catch (e) {
      localStorage.setItem(
        'passionMapClockInToday',
        JSON.stringify({ time: pad, dateYmd: ymd, date: new Date().toLocaleDateString() })
      );
    }

    // 退勤途中の一時データも揃える
    try {
      const pending = loadPending();
      if (pending) {
        pending.clockInTime = pad;
        if (ymd) pending.clockInDateYmd = ymd;
        persistPending(pending);
      }
    } catch (e) {}

    // 地図上の出勤マーカー表示を更新
    try {
      if (typeof window.plotClockInMarker === 'function') {
        const st = JSON.parse(localStorage.getItem('passionMapClockInToday') || 'null');
        if (st && st.lat != null && st.lng != null) window.plotClockInMarker(st, false);
      }
    } catch (e) {}

    // 作業記録モーダルが開いている場合、開始時刻に即時連動
    try {
      if (typeof window.syncWorkStartTimeWithClockIn === 'function') {
        window.syncWorkStartTimeWithClockIn(pad);
      }
    } catch (e) {}
  }
  window.setLocalClockInTime = setLocalClockInTime;
  window.getClockInTimeStr = getClockInTimeStr;

  function buildClockInEditHtml(clockInTime, workDateYmd) {
    const t = String(clockInTime || '08:00').replace(/"/g, '&quot;');
    const d = String(workDateYmd || '').replace(/"/g, '&quot;');
    const user =
      (typeof currentUser !== 'undefined' && currentUser) ||
      localStorage.getItem('passionMapUserName') ||
      '';
    const firstStart = getFirstWorkStartTime(user, workDateYmd) || '';
    const firstLabel = firstStart
      ? `⏱️ 最初の作業開始（${firstStart}）に合わせる`
      : '⏱️ 最初の作業記録の開始時間に合わせる';
    let html = `<div style="background:#e8f5e9; border:1px solid #a5d6a7; border-radius:8px; padding:10px; margin-bottom:12px;">`;
    html += `<div style="font-size:12px; font-weight:bold; color:#2e7d32; margin-bottom:6px;">出勤時間（変更可）</div>`;
    html += `<input type="hidden" id="editClockInDateYmd" value="${d}">`;
    html += `<div style="display:flex; gap:8px; align-items:center; margin-bottom:8px;">`;
    html += `<input type="text" id="editClockInTime" class="form-input app-time-input" readonly inputmode="none" style="flex:1; margin:0; padding:10px; font-size:16px; background:#fff; cursor:pointer;" value="${t}" onclick="if(window.openAppTimePicker) openAppTimePicker('editClockInTime', '出勤時間')">`;
    html += `<button type="button" onclick="applyClockInTimeChange()" style="flex-shrink:0; background:#2E7D32; color:#fff; border:none; border-radius:6px; padding:10px 12px; font-weight:bold; font-size:13px; cursor:pointer;">変更</button>`;
    html += `</div>`;
    html += buildClockInAdjustmentButtonsHtml('editClockInTime');
    html += `<button type="button" id="setClockInToFirstWorkBtn" onclick="setClockInToFirstWorkStart()" style="width:100%; background:#E8F5E9; color:#1B5E20; border:1px solid #2E7D32; padding:10px; border-radius:6px; font-weight:bold; font-size:13px; cursor:pointer; margin:0 0 8px; line-height:1.35;">${firstLabel.replace(/</g, '&lt;')}</button>`;
    html += `<div style="font-size:11px; color:#555; margin-top:2px;">勤務日: <b>${d || '—'}</b>　※出勤時間の中で、最初の作業開始に揃えられます</div>`;
    html += `</div>`;
    return html;
  }

  /**
   * 退勤／昼休憩モーダル：勤務日の最初の作業開始時間を出勤時間欄へ反映して保存
   */
  window.setClockInToFirstWorkStart = function () {
    const timeEl = document.getElementById('editClockInTime');
    if (!timeEl) return;

    const workDateYmd =
      (document.getElementById('editClockInDateYmd') && document.getElementById('editClockInDateYmd').value) ||
      getClockOutWorkDateYmd() ||
      getActiveClockInDateYmd() ||
      todayYmd();

    const user =
      (typeof currentUser !== 'undefined' && currentUser) ||
      localStorage.getItem('passionMapUserName') ||
      '';

    let startTime = getFirstWorkStartTime(user, workDateYmd);

    if (!startTime) {
      alertMsg(`${workDateYmd} の作業記録に開始時間がありません。`);
      return;
    }

    timeEl.value = startTime;
    timeEl.style.background = '#c8e6c9';
    setTimeout(function () {
      if (timeEl) timeEl.style.background = '#fff';
    }, 450);

    const ok = window.applyClockInTimeChange({ silent: true, force: true });
    if (ok) {
      const btn = document.getElementById('setClockInToFirstWorkBtn');
      if (btn) btn.textContent = `⏱️ 最初の作業開始（${startTime}）に合わせる`;
      if (typeof window.showRecordSyncToast === 'function') {
        window.showRecordSyncToast(`出勤時間を ${startTime}（最初の作業開始）に合わせました`, 'ok');
      } else {
        alertMsg(`出勤時間を ${startTime} に合わせました`);
      }
    }
  };

  /**
   * 昼休憩／退勤モーダルから出勤時間を更新する
   * @param {{ silent?: boolean, force?: boolean }} options
   * @returns {boolean}
   */
  window.applyClockInTimeChange = function (options) {
    options = options || {};
    const timeEl = document.getElementById('editClockInTime');
    const dateEl = document.getElementById('editClockInDateYmd');
    const newTimeRaw = timeEl ? String(timeEl.value || '').trim() : '';
    const mins = timeToMins(newTimeRaw);
    if (mins == null) {
      if (!options.silent) alertMsg('出勤時間を正しく入力してください');
      return false;
    }
    const hh = String(Math.floor(mins / 60)).padStart(2, '0');
    const mm = String(mins % 60).padStart(2, '0');
    const newTime = hh + ':' + mm;
    if (timeEl) timeEl.value = newTime;

    const dateYmd =
      (dateEl && normalizeDateKey(dateEl.value)) ||
      getActiveClockInDateYmd() ||
      todayYmd();
    const oldTime = getClockInTimeStr();
    if (!options.force && oldTime === newTime) {
      if (!options.silent) alertMsg('出勤時間は変更されていません');
      return true;
    }

    setLocalClockInTime(newTime, dateYmd);
    window._clockInTimeLocalUntil = Date.now() + 90000;

    const user = getCurrentUserName();
    if (user && typeof callGAS === 'function') {
      const clockAt = parseClockDateTime(dateYmd, newTime);
      callGAS('updateOpenClockInTime', {
        userName: user,
        clockInTime: newTime,
        clockInDateYmd: dateYmd,
        time: clockAt.getTime()
      }).then(() => {
        window._clockInTimeLocalUntil = Date.now() + 15000;
      }).catch((e) => console.warn('出勤時間のサーバー更新エラー', e));
    }

    if (!options.silent) {
      alertMsg(`出勤時間を ${newTime} に変更しました`);
    }
    return true;
  };

  /** モーダル内の出勤時間欄が現在値と違う場合は先に反映 */
  function syncClockInTimeFromModalIfChanged() {
    const timeEl = document.getElementById('editClockInTime');
    if (!timeEl) return true;
    const newTime = String(timeEl.value || '').trim();
    if (!newTime || timeToMins(newTime) == null) return true;
    if (newTime === getClockInTimeStr()) return true;
    return window.applyClockInTimeChange({ silent: true, force: true });
  }

  // 📍 移動軌跡トラッキング（APKネイティブ優先・適応型: 移動2分 / 滞在10分）
  let _movementWatchId = null;
  let _lastMovementTime = 0;
  let _lastMovementLat = null;
  let _lastMovementLng = null;
  let _stationaryStreak = 0;
  let _movementMode = 'moving';
  const MOVEMENT_MOVING_INTERVAL_MS = 2 * 60 * 1000; // 移動中: 2分
  const MOVEMENT_STAY_INTERVAL_MS = 10 * 60 * 1000;  // 滞在中: 10分
  const MOVEMENT_MIN_DISTANCE_M = 35;                // 移動判定しきい値: 35m
  const MOVEMENT_STAY_STREAK_SLOW = 2;               // 2回連続35m未満で10分間隔へ
  const BG_TOKEN_REFRESH_MARGIN_MS = 2 * 60 * 60 * 1000; // 残り2時間未満で更新

  let _nativeBgPermCallbacks = {};
  let _nativeBgPermSeq = 0;
  let _nativeBgStartPromise = null;
  let _nativeBgSyncPromise = null;
  let _nativeBgLastTokenTryAt = 0;

  function hasNativeBgTrackingBridge_() {
    try {
      return !!(
        window.PassionMapAndroidLocation &&
        typeof window.PassionMapAndroidLocation.startTracking === 'function' &&
        typeof window.PassionMapAndroidLocation.getStatus === 'function'
      );
    } catch (e) {
      return false;
    }
  }
  window.hasNativeBgTrackingBridge_ = hasNativeBgTrackingBridge_;

  function getNativeBgStatus_() {
    if (!hasNativeBgTrackingBridge_()) return null;
    try {
      const raw = window.PassionMapAndroidLocation.getStatus();
      const obj = raw ? JSON.parse(raw) : null;
      return (obj && typeof obj === 'object') ? obj : null;
    } catch (e) {
      return null;
    }
  }
  window.getNativeBgStatus_ = getNativeBgStatus_;

  /** APK が今のログイン中の人として記録しているか（記録者が不明なら同じとみなす） */
  function isNativeRecorderCurrentUser_(st) {
    const recorder = normGpsUser_(st && st.userName);
    return !recorder || recorder === normGpsUser_(getCurrentUserName());
  }

  function isNativeBgTrackingRunning_() {
    const st = getNativeBgStatus_();
    return !!(st && st.running);
  }
  window.isNativeBgTrackingRunning_ = isNativeBgTrackingRunning_;

  window.__pmAndroidLocationCallback = function (callbackId, payload) {
    const fn = _nativeBgPermCallbacks[callbackId];
    if (!fn) return;
    delete _nativeBgPermCallbacks[callbackId];
    try { fn(payload || {}); } catch (e) {}
  };

  function requestNativeBgPermissions_() {
    if (!hasNativeBgTrackingBridge_()) return Promise.resolve({ hasFineLocation: false });
    return new Promise((resolve) => {
      const cbId = 'loc_' + (++_nativeBgPermSeq) + '_' + Date.now();
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        delete _nativeBgPermCallbacks[cbId];
        resolve(getNativeBgStatus_() || { hasFineLocation: false });
      }, 30000);
      _nativeBgPermCallbacks[cbId] = (res) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(res || getNativeBgStatus_() || { hasFineLocation: false });
      };
      try {
        window.PassionMapAndroidLocation.requestPermissions(cbId);
      } catch (e) {
        if (!done) {
          done = true;
          clearTimeout(timer);
          delete _nativeBgPermCallbacks[cbId];
          resolve({ hasFineLocation: false });
        }
      }
    });
  }

  function clearWebMovementWatchersOnly_() {
    stopMovementTracking_();
    try {
      if (window.passionWatchId !== null && window.passionWatchId !== undefined) {
        navigator.geolocation.clearWatch(window.passionWatchId);
        window.passionWatchId = null;
      }
    } catch (e) {}
    try {
      if (typeof trackingWatchId !== 'undefined' && trackingWatchId !== null) {
        navigator.geolocation.clearWatch(trackingWatchId);
        trackingWatchId = null;
      }
    } catch (e) {}
  }

  // ---- 前の利用者の未送信の位置 ----
  // v1.12 より前の APK の位置には記録者名がなく、次の人の記録を始めると、その人の移動として送られてしまう。
  // 始める前に記録者名を付けて端末へ移す（ログアウトの localStorage.clear() で消えないよう IndexedDB に置く）。
  function withHeldPoints_(mode, fn) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('passionMapGpsHeldPoints', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('points', { keyPath: 'id' });
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('points', mode);
        const req = fn(tx.objectStore('points'));
        tx.oncomplete = () => { db.close(); resolve(req && req.result); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }

  function peekNativeQueue_() {
    const raw = window.PassionMapAndroidLocation.drainQueueJson(NATIVE_QUEUE_BATCH);
    const points = raw ? JSON.parse(raw) : [];
    return Array.isArray(points) ? points : [];
  }

  /** @returns {Promise<boolean>} 記録者名の項目がない位置が APK のキューに残っていなければ true */
  async function holdUnnamedPoints_(recorder) {
    if (_nativeBgSyncPromise) await _nativeBgSyncPromise;
    const held = new Set();
    try {
      for (;;) {
        const unnamed = peekNativeQueue_().filter((p) => p && p.id && !('userName' in p));
        if (unnamed.length === 0) return true;
        if (unnamed.some((p) => held.has(p.id))) return false; // キューから消せていない
        await withHeldPoints_('readwrite', (store) => {
          unnamed.forEach((p) => store.put(Object.assign({}, p, { userName: recorder })));
        });
        window.PassionMapAndroidLocation.ackQueueIds(JSON.stringify(unnamed.map((p) => p.id)));
        unnamed.forEach((p) => held.add(p.id));
      }
    } catch (e) {
      console.warn('前の利用者の位置情報を退避できませんでした:', e);
      return false;
    }
  }

  /** 記録者ごとに本人の移動として保存し、保存できた位置の ID を返す。失敗した人は failedUsers に加える */
  async function sendPointsByUser_(points, failedUsers) {
    const sentIds = [];
    for (const user of new Set(points.map((p) => p.userName))) {
      const own = points.filter((p) => p.userName === user);
      try {
        const res = await callGAS('saveTrackingDataBatch', { userName: user, points: own });
        if (!res || res.ok === false) throw new Error((res && res.error) || 'save_failed');
        own.forEach((p) => sentIds.push(p.id));
      } catch (e) {
        failedUsers.add(user);
        console.warn('未送信の位置情報を保存できませんでした:', e);
      }
    }
    return sentIds;
  }

  async function sendHeldPoints_() {
    const held = (await withHeldPoints_('readonly', (store) => store.getAll())) || [];
    const failedUsers = new Set();
    for (let i = 0; i < held.length; i += NATIVE_QUEUE_BATCH) {
      const batch = held.slice(i, i + NATIVE_QUEUE_BATCH).filter((p) => !failedUsers.has(p.userName));
      const sentIds = await sendPointsByUser_(batch, failedUsers);
      await withHeldPoints_('readwrite', (store) => { sentIds.forEach((id) => store.delete(id)); });
    }
  }

  function syncNativeBgTrackingQueue_() {
    if (!hasNativeBgTrackingBridge_()) return Promise.resolve(0);
    if (_nativeBgSyncPromise) return _nativeBgSyncPromise;
    if (typeof callGAS !== 'function') return Promise.resolve(0);
    _nativeBgSyncPromise = (async () => {
      const done = new Set();
      const failedUsers = new Set();
      try {
        for (;;) {
          // 記録者名の項目がない旧 APK の位置は、最後に記録を始めた人のもの。名前が空なら持ち主が不明なので送らない
          const recorder = (getNativeBgStatus_() || {}).userName || '';
          const points = peekNativeQueue_()
            .filter((p) => p && p.id && !done.has(p.id))
            .map((p) => ('userName' in p ? p : Object.assign({}, p, { userName: recorder })))
            .filter((p) => p.userName && !failedUsers.has(p.userName));
          if (points.length === 0) break;
          const sentIds = await sendPointsByUser_(points, failedUsers);
          if (sentIds.length === 0) continue;
          sentIds.forEach((id) => done.add(id));
          window.PassionMapAndroidLocation.ackQueueIds(JSON.stringify(sentIds));
        }
        await sendHeldPoints_();
      } catch (e) {
        console.warn('ネイティブ位置情報キュー同期エラー:', e);
      }
      return done.size;
    })().finally(() => {
      _nativeBgSyncPromise = null;
    });
    return _nativeBgSyncPromise;
  }
  window.syncNativeBgTrackingQueue_ = syncNativeBgTrackingQueue_;

  async function refreshNativeBgTokenIfNeeded_(force) {
    if (!hasNativeBgTrackingBridge_()) return;
    const st = getNativeBgStatus_();
    if (!st || !st.running || !isNativeRecorderCurrentUser_(st)) return;
    const now = Date.now();
    const exp = Number(st.tokenExpiresAt) || 0;
    const neededUntil = Math.max(now, getActiveGpsUntil_(now));
    if (!force && exp > neededUntil + BG_TOKEN_REFRESH_MARGIN_MS) return;
    if (!force && now - _nativeBgLastTokenTryAt < 60000) return;
    _nativeBgLastTokenTryAt = now;
    if (typeof callGAS !== 'function') return;
    try {
      const user = getCurrentUserName() || st.userName || '';
      const tokRes = await callGAS('issueBgTrackingToken', { userName: user });
      if (tokRes && tokRes.ok && tokRes.token && typeof window.PassionMapAndroidLocation.updateToken === 'function') {
        window.PassionMapAndroidLocation.updateToken(String(tokRes.token), Number(tokRes.expiresAt) || 0);
      }
    } catch (e) {
      console.warn('BG位置情報トークン更新エラー:', e);
    }
  }

  function startNativeBgTracking_(opts) {
    opts = opts || {};
    if (!hasNativeBgTrackingBridge_()) return Promise.resolve(false);
    if (_nativeBgStartPromise) return _nativeBgStartPromise;

    _nativeBgStartPromise = (async () => {
      let st = getNativeBgStatus_();
      if (!st || !st.hasFineLocation) {
        if (!opts.promptPermission) return false;
        const permRes = await requestNativeBgPermissions_();
        st = (permRes && typeof permRes === 'object') ? permRes : getNativeBgStatus_();
        if (!st || !st.hasFineLocation) return false;
      }

      if (st.running && !opts.forceRestart && isNativeRecorderCurrentUser_(getNativeBgStatus_())) {
        clearWebMovementWatchersOnly_();
        syncNativeStopAt_();
        await refreshNativeBgTokenIfNeeded_(false);
        return true;
      }

      const cfg = window.PASSION_MAP_BACKEND_CONFIG || {};
      const user = getCurrentUserName();
      let trackingToken = '';
      let tokenExpiresAt = 0;
      let orgId = '';

      if (typeof callGAS === 'function' && user) {
        _nativeBgLastTokenTryAt = Date.now();
        try {
          const tokRes = await callGAS('issueBgTrackingToken', { userName: user });
          if (tokRes && tokRes.ok && tokRes.token) {
            trackingToken = String(tokRes.token);
            tokenExpiresAt = Number(tokRes.expiresAt) || 0;
            orgId = String(tokRes.orgId || '');
          }
        } catch (e) {
          console.warn('BG位置情報トークン発行スキップ（キュー同期で動作）:', e);
        }
      }

      const prev = getNativeBgStatus_();
      const recorderChanged = !isNativeRecorderCurrentUser_(prev);
      // 退避できない間は開始しない（画面の定期確認で再試行される）
      if (recorderChanged && !(await holdUnnamedPoints_(prev.userName))) return false;

      // 待っている間に退勤・期限切れ・ログアウトしていたら開始しない
      if (!isGpsTrackingAllowed_()) return false;
      const startConfig = {
        supabaseUrl: String(cfg.supabaseUrl || ''),
        anonKey: String(cfg.supabaseAnonKey || ''),
        orgId: orgId,
        userName: String(user || ''),
        trackingToken: trackingToken,
        tokenExpiresAt: tokenExpiresAt
      };
      const stopAt = getActiveGpsUntil_();
      if (stopAt) startConfig.stopAt = stopAt;
      const started = window.PassionMapAndroidLocation.startTracking(JSON.stringify(startConfig));
      if (started) {
        clearWebMovementWatchersOnly_();
        if (recorderChanged) syncNativeBgTrackingQueue_();
        return true;
      }
      return false;
    })().catch((e) => {
      console.warn('startNativeBgTracking_ 失敗:', e);
      return false;
    }).finally(() => {
      _nativeBgStartPromise = null;
    });
    return _nativeBgStartPromise;
  }
  window.startNativeBgTracking_ = startNativeBgTracking_;

  function stopNativeBgTracking_() {
    if (!hasNativeBgTrackingBridge_()) return;
    try { syncNativeBgTrackingQueue_(); } catch (e) {}
    try {
      window.PassionMapAndroidLocation.stopTracking(true);
    } catch (e) {
      console.warn('stopNativeBgTracking_ 失敗:', e);
    }
  }
  window.stopNativeBgTracking_ = stopNativeBgTracking_;

  function calcDistanceM_(lat1, lng1, lat2, lng2) {
    const R = 6378137;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function startMovementTracking_() {
    if (!isGpsTrackingAllowed_()) return;
    const user = getCurrentUserName();
    if (!user) return;
    if (hasNativeBgTrackingBridge_()) {
      clearWebMovementWatchersOnly_();
      const st = getNativeBgStatus_();
      if (st && st.running && isNativeRecorderCurrentUser_(st)) {
        syncNativeStopAt_();
        refreshNativeBgTokenIfNeeded_(false);
      } else {
        startNativeBgTracking_({ promptPermission: false });
      }
      return;
    }
    if (_movementWatchId !== null) return;
    if (!navigator.geolocation) return;

    try {
      _movementWatchId = navigator.geolocation.watchPosition(
        function (pos) {
          _webGeoDenied = false;
          const now = Date.now();
          if (!isGpsTrackingAllowed_(now)) {
            checkGpsUntil_();
            stopMovementTracking_();
            return;
          }
          if (hasNativeBgTrackingBridge_() && isNativeBgTrackingRunning_()) {
            stopMovementTracking_();
            return;
          }
          const minInterval = (_movementMode === 'stay' && _stationaryStreak >= MOVEMENT_STAY_STREAK_SLOW)
            ? MOVEMENT_STAY_INTERVAL_MS
            : MOVEMENT_MOVING_INTERVAL_MS;
          if (_lastMovementTime > 0 && (now - _lastMovementTime) < minInterval) return;

          const coords = pos.coords;
          const lat = coords.latitude;
          const lng = coords.longitude;
          const accuracy = coords.accuracy;

          if (accuracy && accuracy > 120) return;
          if (!lat || !lng || lat < 20.0 || lat > 46.0 || lng < 122.0 || lng > 154.0) return;

          if (_lastMovementLat !== null && _lastMovementLng !== null) {
            const dist = calcDistanceM_(_lastMovementLat, _lastMovementLng, lat, lng);
            if (dist < MOVEMENT_MIN_DISTANCE_M) {
              _stationaryStreak += 1;
              _movementMode = 'stay';
            } else {
              _stationaryStreak = 0;
              _movementMode = 'moving';
            }
          } else {
            _stationaryStreak = 0;
            _movementMode = 'moving';
          }

          _lastMovementTime = now;
          _lastMovementLat = lat;
          _lastMovementLng = lng;

          const u = getCurrentUserName();
          if (u && typeof callGAS === "function") {
            callGAS("saveTrackingData", {
              userName: u,
              lat: lat,
              lng: lng,
              type: "移動",
              time: now,
              mode: _movementMode,
              accuracy: (accuracy != null && !isNaN(Number(accuracy))) ? Math.round(Number(accuracy) * 10) / 10 : undefined,
              source: "web_adaptive"
            }).catch(function (e) {
              console.warn("移動トラッキング送信エラー:", e);
            });
          }
        },
        function (err) {
          console.warn("移動トラッキング位置測位エラー:", err);
          if (err && err.code === 1) {
            _webGeoDenied = true;
            checkGpsUntil_();
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 20000,
          maximumAge: 10000
        }
      );
    } catch (e) {
      console.warn("startMovementTracking_ 失敗:", e);
    }
  }
  window.startMovementTracking_ = startMovementTracking_;

  function stopMovementTracking_() {
    if (_movementWatchId !== null) {
      try {
        navigator.geolocation.clearWatch(_movementWatchId);
      } catch (e) {}
      _movementWatchId = null;
    }
    _lastMovementTime = 0;
    _lastMovementLat = null;
    _lastMovementLng = null;
    _stationaryStreak = 0;
    _movementMode = 'moving';
  }
  window.stopMovementTracking_ = stopMovementTracking_;

  /**
   * 軌跡データから地図表示用の時刻ピン配列（5分おきの移動ピン＋滞在ピン）を集約生成する
   */
  window.buildTrackingTimePins_ = function (points, opts) {
    opts = opts || {};
    const pinIntervalMs = Number(opts.pinIntervalMs) || (5 * 60 * 1000);
    const stayDistanceM = Number(opts.stayDistanceM) || 35;
    const stayMinMs = Number(opts.stayMinMs) || (3 * 60 * 1000);

    const list = (Array.isArray(points) ? points : []).filter((p) => {
      if (!p) return false;
      const lat = Number(p.lat);
      const lng = Number(p.lng);
      const ms = Number(p.ms);
      return Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(ms) &&
        lat >= 20 && lat <= 46 && lng >= 122 && lng <= 154;
    }).sort((a, b) => Number(a.ms) - Number(b.ms));

    if (!list.length) return [];

    const fmtHm = (ms) => {
      const d = new Date(ms);
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    };

    // 連続して stayDistanceM 未満（または mode === 'stay'）の点をクラスタリング
    const clusters = [];
    for (let i = 0; i < list.length; i++) {
      const pt = list[i];
      const lat = Number(pt.lat);
      const lng = Number(pt.lng);
      const ms = Number(pt.ms);
      const acc = (pt.accuracy != null && !isNaN(Number(pt.accuracy))) ? Number(pt.accuracy) : null;
      const prev = clusters.length ? clusters[clusters.length - 1] : null;
      if (prev) {
        const dist = calcDistanceM_(prev.anchorLat, prev.anchorLng, lat, lng);
        if (dist < stayDistanceM || (pt.mode === 'stay' && dist < stayDistanceM * 1.6)) {
          prev.endMs = ms;
          prev.count += 1;
          prev.sumLat += lat;
          prev.sumLng += lng;
          if (acc !== null && (prev.bestAcc === null || acc < prev.bestAcc)) {
            prev.bestAcc = acc;
          }
          continue;
        }
      }
      clusters.push({
        anchorLat: lat,
        anchorLng: lng,
        sumLat: lat,
        sumLng: lng,
        count: 1,
        startMs: ms,
        endMs: ms,
        bestAcc: acc,
        userName: pt.userName || '',
        isStayMode: pt.mode === 'stay'
      });
    }

    const pins = [];
    let lastPinMs = -Infinity;
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i];
      const durationMs = Math.max(0, c.endMs - c.startMs);
      const isStay = c.count >= 2 && (durationMs >= stayMinMs || c.isStayMode);
      const isFirst = (i === 0);
      const isLast = (i === clusters.length - 1);
      const prevCluster = i > 0 ? clusters[i - 1] : null;
      const nextCluster = i < clusters.length - 1 ? clusters[i + 1] : null;
      const nearStay = !!(
        (prevCluster && prevCluster.count >= 2 && (prevCluster.endMs - prevCluster.startMs >= stayMinMs || prevCluster.isStayMode)) ||
        (nextCluster && nextCluster.count >= 2 && (nextCluster.endMs - nextCluster.startMs >= stayMinMs || nextCluster.isStayMode))
      );

      if (!isFirst && !isLast && !isStay && !nearStay && (c.startMs - lastPinMs) < pinIntervalMs) {
        continue;
      }

      const startHm = fmtHm(c.startMs);
      const endHm = fmtHm(c.endMs);
      const stayMinutes = isStay ? Math.max(1, Math.round(durationMs / 60000)) : 0;
      pins.push({
        lat: c.sumLat / c.count,
        lng: c.sumLng / c.count,
        startMs: c.startMs,
        endMs: c.endMs,
        isStay: isStay,
        stayMinutes: stayMinutes,
        startHm: startHm,
        endHm: endHm,
        shortLabel: startHm,
        accuracy: c.bestAcc != null ? Math.round(c.bestAcc) : null,
        userName: c.userName || '',
        isFirst: isFirst,
        isLast: isLast,
        count: c.count
      });
      lastPinMs = c.endMs;
    }

    return pins;
  };

  document.addEventListener('visibilitychange', function () {
    checkGpsUntil_();
    if (document.visibilityState !== 'visible') return;
    if (!hasNativeBgTrackingBridge_()) return;
    try { syncNativeBgTrackingQueue_(); } catch (e) {}
    if (isGpsTrackingAllowed_()) {
      syncNativeStopAt_();
      try { refreshNativeBgTokenIfNeeded_(false); } catch (e2) {}
    } else if (isNativeBgTrackingRunning_()) {
      try { stopNativeBgTracking_(); } catch (e3) {}
    }
  });

  function clearWatchers() {
    stopMovementTracking_();
    clearLegacyWatchers_();
  }

  function clearLegacyWatchers_() {
    if (window.passionWatchId !== null && window.passionWatchId !== undefined) {
      navigator.geolocation.clearWatch(window.passionWatchId);
      window.passionWatchId = null;
    }
    if (typeof trackingWatchId !== 'undefined' && trackingWatchId !== null) {
      try {
        navigator.geolocation.clearWatch(trackingWatchId);
        trackingWatchId = null;
      } catch (e) {}
    }
  }

  /** GPS取得（キャッシュ優先→通常→高精度） */
  function getPositionRobust() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject({ code: 0, message: 'geolocation unsupported' });
        return;
      }
      const tryOnce = (options, onFail) => {
        navigator.geolocation.getCurrentPosition(resolve, onFail, options);
      };
      // 1) 直近キャッシュを短時間で返す（体感を速く）
      tryOnce({ enableHighAccuracy: false, timeout: 2500, maximumAge: 300000 }, () => {
        // 2) 通常精度
        tryOnce({ enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 }, () => {
          // 3) 高精度（最後の手段）
          tryOnce({ enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }, (err) => {
            reject(err || { code: 3, message: 'timeout' });
          });
        });
      });
    });
  }

  /** 地図などで取得済みの現在地があれば即利用 */
  function getQuickLatLng_() {
    try {
      if (typeof latestUserPos !== 'undefined' && latestUserPos && latestUserPos.lat != null && latestUserPos.lng != null) {
        return { lat: Number(latestUserPos.lat), lng: Number(latestUserPos.lng) };
      }
    } catch (e) {}
    try {
      if (window.latestUserPos && window.latestUserPos.lat != null && window.latestUserPos.lng != null) {
        return { lat: Number(window.latestUserPos.lat), lng: Number(window.latestUserPos.lng) };
      }
    } catch (e) {}
    return null;
  }

  function gpsFailHint(err) {
    if (!err) return '';
    if (err.code === 1) return '（位置情報の許可がオフです。ブラウザ／端末の設定を確認してください）';
    if (err.code === 2) return '（位置情報を取得できませんでした）';
    if (err.code === 3) return '（位置情報の取得がタイムアウトしました）';
    return '';
  }

  function getLoadedPolygons_() {
    try {
      if (window.loadedPolygons) return window.loadedPolygons;
    } catch (e) {}
    try {
      if (typeof loadedPolygons !== 'undefined' && loadedPolygons) return loadedPolygons;
    } catch (e2) {}
    return null;
  }

  /** 作業記録シートから取得した指定日の区間（予定確認画面など地図未読込時の補完） */
  const sheetWorkIntervalCache_ = {};

  function sheetWorkCacheKey_(user, workDateYmd) {
    return String(user || '').replace(/\s+/g, '') + '|' + normalizeDateKey(workDateYmd);
  }

  function intervalsFromAnalysisRecords_(records, user, workDateYmd) {
    const targetKey = normalizeDateKey(workDateYmd);
    const normUser = String(user || '').replace(/\s+/g, '');
    const out = [];
    (records || []).forEach((r) => {
      if (!r) return;
      const key = normalizeDateKey(r.workDate);
      if (!key || key !== targetKey) return;
      const phAuthor = String(r.author || '').replace(/\s+/g, '');
      const isAuthorMatch =
        !normUser ||
        !phAuthor ||
        phAuthor === normUser ||
        normUser.includes(phAuthor) ||
        phAuthor.includes(normUser);
      if (!isAuthorMatch) return;
      const s = timeToMins(r.startTime);
      let e = timeToMins(r.endTime);
      if (s == null) return;
      if (e == null) e = s;
      if (e <= s && r.endTime) e += 24 * 60;
      const workName = String(r.workName || '作業').trim() || '作業';
      const recId = String(r.recordId || '').trim();
      out.push({
        start: s,
        end: e,
        name: workName,
        polyName: r.fieldName || '',
        polyId: '',
        multiFieldNames: String(r.fieldName || '').trim(),
        totalTime: r.totalTime || '',
        breakMins: 0,
        recId: recId,
        isLocal: !recId,
        fingerprint: [
          key,
          String(r.startTime || ''),
          String(r.endTime || ''),
          workName,
          '0',
          phAuthor || normUser
        ].join('|'),
        workDateYmd: key
      });
    });
    return out;
  }

  async function ensureSheetWorkIntervals_(user, workDateYmd, force) {
    const u = String(user || getCurrentUserName() || '').trim();
    const ymd = normalizeDateKey(workDateYmd);
    if (!u || !ymd || typeof callGAS !== 'function') return [];
    const ck = sheetWorkCacheKey_(u, ymd);
    if (!force && sheetWorkIntervalCache_[ck]) return sheetWorkIntervalCache_[ck];
    try {
      const res = await callGAS('getWorkRecordAnalysis', {
        fromYmd: ymd,
        toYmd: ymd,
        author: u,
        includeRecords: true
      });
      const intervals = intervalsFromAnalysisRecords_((res && res.records) || [], u, ymd);
      sheetWorkIntervalCache_[ck] = intervals;
      return intervals;
    } catch (e) {
      console.warn('作業記録シート取得に失敗:', e);
      return sheetWorkIntervalCache_[ck] || [];
    }
  }

  function mergeIntervals(intervals) {
    if (!intervals.length) return [];
    const sorted = intervals.slice().sort((a, b) => a.start - b.start);
    const out = [{ start: sorted[0].start, end: sorted[0].end }];
    for (let i = 1; i < sorted.length; i++) {
      const cur = sorted[i];
      const last = out[out.length - 1];
      if (cur.start <= last.end) last.end = Math.max(last.end, cur.end);
      else out.push({ start: cur.start, end: cur.end });
    }
    return out;
  }

  function clipInterval(iv, spanStart, spanEnd) {
    const start = Math.max(iv.start, spanStart);
    const end = Math.min(iv.end, spanEnd);
    if (end <= start) return null;
    return { start: start, end: end };
  }

  function subtractRange(intervals, cutStart, cutEnd) {
    if (cutStart == null || cutEnd == null || cutEnd <= cutStart) return intervals;
    const out = [];
    intervals.forEach((iv) => {
      if (iv.end <= cutStart || iv.start >= cutEnd) {
        out.push(iv);
        return;
      }
      if (iv.start < cutStart) out.push({ start: iv.start, end: cutStart });
      if (iv.end > cutEnd) out.push({ start: cutEnd, end: iv.end });
    });
    return out.filter((iv) => iv.end > iv.start);
  }

  function findGaps(spanStart, spanEnd, covered, lunchStart, lunchEnd) {
    let windows = [{ start: spanStart, end: spanEnd }];
    windows = subtractRange(windows, lunchStart, lunchEnd);
    const merged = mergeIntervals(covered.map((c) => ({ start: c.start, end: c.end })));
    let gaps = [];
    windows.forEach((win) => {
      let cursor = win.start;
      merged.forEach((cov) => {
        const a = Math.max(cov.start, win.start);
        const b = Math.min(cov.end, win.end);
        if (b <= a) return;
        if (a > cursor) gaps.push({ start: cursor, end: a });
        cursor = Math.max(cursor, b);
      });
      if (cursor < win.end) gaps.push({ start: cursor, end: win.end });
    });
    return gaps.filter((g) => g.end - g.start >= TOLERANCE_MIN);
  }

  function collectUserWorkIntervals(user, workDateYmd) {
    const intervals = [];
    const resolvedUser = String(user || getCurrentUserName() || '').trim();
    const polys = getLoadedPolygons_();
    const normUser = resolvedUser.replace(/\s+/g, '');
    const targetKey = normalizeDateKey(workDateYmd);
    if (!targetKey) return intervals;

    const candidates = [];
    if (polys && resolvedUser) {

    for (const id in polys) {
      const p = polys[id];
      if (!p || !p.photos) continue;
      p.photos.forEach((ph) => {
        if (!ph) return;
        if (ph.type !== 'work' && !(ph.data && ph.data.workName)) return;
        const phAuthor = String(ph.author || '').replace(/\s+/g, '');
        const isAuthorMatch =
          !normUser ||
          !phAuthor ||
          phAuthor === normUser ||
          normUser.includes(phAuthor) ||
          phAuthor.includes(normUser) ||
          normUser === 'システム';
        if (!isAuthorMatch) return;

        const data = ph.data || {};
        // 作業日は data.workDate を優先（未設定のレガシーのみ ph.date）
        // ※同期日が翌日になると、退勤忘れ時に勤務日とずれて不足扱いになるのを防ぐ
        const workDateRaw = String(data.workDate || '').trim();
        const key = normalizeDateKey(workDateRaw) || (!workDateRaw ? normalizeDateKey(ph.date) : '');
        if (!key || key !== targetKey) return;
        const s = timeToMins(data.startTime);
        let e = timeToMins(data.endTime);
        if (s == null) return;
        if (e == null) e = s; // endTime が空の場合も開始時間と同刻として収集に含める
        if (e <= s && data.endTime) e += 24 * 60;
        const recId = String(ph.id || data.recordId || '').trim();
        const isLocal = !recId || recId.indexOf('local_') === 0;
        const breakMins = Math.max(0, parseInt(data.breakMins, 10) || 0);
        const workName = String(data.workName || '作業').trim() || '作業';
        // 複数圃場コピー／楽観同期の二重登録をまとめるための指紋（圃場は含めない）
        const fingerprint = [
          key,
          String(data.startTime || ''),
          String(data.endTime || ''),
          workName,
          String(breakMins),
          phAuthor || normUser
        ].join('|');
        candidates.push({
          start: s,
          end: e,
          name: workName,
          polyName: p.name || id,
          polyId: String(id),
          multiFieldNames: (data.multiFieldNames || '').trim(),
          totalTime: data.totalTime || '',
          breakMins: breakMins,
          recId: recId,
          isLocal: isLocal,
          fingerprint: fingerprint,
          workDateYmd: key
        });
      });
    }
    }

    const cachedSheet = resolvedUser ? sheetWorkIntervalCache_[sheetWorkCacheKey_(resolvedUser, targetKey)] : null;
    if (cachedSheet && cachedSheet.length) {
      cachedSheet.forEach((c) => candidates.push(c));
    }
    if (!resolvedUser && !candidates.length) return intervals;

    // 1) 同一レコードID（複数圃場に同一ID）で統合
    // 2) IDが違っても同一指紋（時間・作業名・休憩が同じ）なら統合
    const byId = new Map();
    const byFp = new Map();
    const mergePolyNames_ = (into, from) => {
      const names = new Set();
      String(into.multiFieldNames || '')
        .split(/[,、]/)
        .map((x) => String(x || '').trim())
        .filter(Boolean)
        .forEach((n) => names.add(n));
      if (into.polyName) names.add(into.polyName);
      if (from.polyName) names.add(from.polyName);
      String(from.multiFieldNames || '')
        .split(/[,、]/)
        .map((x) => String(x || '').trim())
        .filter(Boolean)
        .forEach((n) => names.add(n));
      into.multiFieldNames = Array.from(names).join(', ');
    };

    candidates.forEach((c) => {
      if (c.recId && !c.isLocal) {
        if (byId.has(c.recId)) {
          mergePolyNames_(byId.get(c.recId), c);
          return;
        }
        byId.set(c.recId, c);
      }
    });
    // local_ はサーバー版が無いときだけ採用
    candidates.forEach((c) => {
      if (c.recId && c.isLocal) {
        if (byId.has(c.recId)) {
          mergePolyNames_(byId.get(c.recId), c);
          return;
        }
        // 同じ指紋のサーバー版があればスキップ
        const hasServerFp = candidates.some(
          (o) => !o.isLocal && o.fingerprint === c.fingerprint
        );
        if (hasServerFp) return;
        if (!byId.has(c.recId)) byId.set(c.recId, c);
      }
    });

    const idList = Array.from(byId.values());
    // ID無し／残件も指紋で統合
    const allForFp = idList.concat(
      candidates.filter((c) => !c.recId)
    );
    allForFp.forEach((c) => {
      const existing = byFp.get(c.fingerprint);
      if (!existing) {
        byFp.set(c.fingerprint, Object.assign({}, c));
        return;
      }
      if (existing.isLocal && !c.isLocal) {
        const upgraded = Object.assign({}, c);
        mergePolyNames_(upgraded, existing);
        byFp.set(c.fingerprint, upgraded);
      } else {
        mergePolyNames_(existing, c);
      }
    });

    return Array.from(byFp.values()).sort((a, b) => a.start - b.start || a.end - b.end);
  }

  /** 指定日の作業記録のうち、最も早い開始時刻（HH:MM）。休憩記録は除外。なければ空文字 */
  function getFirstWorkStartTime(user, workDateYmd) {
    const intervals = collectUserWorkIntervals(user, workDateYmd);
    if (!intervals.length) return '';
    let minStart = Infinity;
    intervals.forEach((iv) => {
      const name = String((iv && iv.name) || '');
      if (name.includes('休憩')) return;
      if (iv.start < minStart) minStart = iv.start;
    });
    if (!isFinite(minStart) || minStart < 0) return '';
    return minsToHm(minStart);
  }
  window.getFirstWorkStartTime = getFirstWorkStartTime;

  /** 指定日の作業記録のうち、最も遅い終了時刻（HH:MM）。なければ空文字 */
  function getLastWorkEndTime(user, workDateYmd) {
    const intervals = collectUserWorkIntervals(user, workDateYmd);
    if (!intervals.length) return '';
    let maxEnd = -1;
    intervals.forEach((iv) => {
      if (iv.end > maxEnd) maxEnd = iv.end;
    });
    if (maxEnd < 0) return '';
    return minsToHm(maxEnd);
  }

  /**
   * その日の作業記録の「間時間」（連続作業のあいだの空き）から昼休憩候補を返す。
   * 優先: 昼帯(11:00〜14:30)に重なる空き → なければ最大の空き
   * 午後の作業がまだ無い場合: 午前最後の終了 〜 現在時刻（または 13:00）
   * @returns {{ start: string, end: string, mins: number, reason: string } | null}
   */
  function suggestLunchFromWorkGaps(user, workDateYmd) {
    const raw = collectUserWorkIntervals(user, workDateYmd);
    if (!raw.length) return null;

    const merged = mergeIntervals(raw.map((iv) => ({ start: iv.start, end: iv.end })));
    if (!merged.length) return null;

    const MID_LO = 11 * 60;      // 11:00
    const MID_HI = 14 * 60 + 30; // 14:30
    const MIN_GAP = 10;          // 10分未満は無視

    const gaps = [];
    for (let i = 0; i < merged.length - 1; i++) {
      const a = merged[i];
      const b = merged[i + 1];
      if (b.start - a.end < MIN_GAP) continue;
      gaps.push({ start: a.end, end: b.start, mins: b.start - a.end });
    }

    const overlapsMidday = (g) => g.end > MID_LO && g.start < MID_HI;

    let best = null;
    const middayGaps = gaps.filter(overlapsMidday);
    const pool = middayGaps.length ? middayGaps : gaps;
    pool.forEach((g) => {
      if (!best || g.mins > best.mins) best = g;
    });

    // 午前作業だけで午後がまだ無い → 最後の終了〜いま（昼帯なら）を候補に
    if (!best) {
      const last = merged[merged.length - 1];
      const nowM = timeToMins(defaultDateTime().time);
      if (last && last.end < MID_HI && nowM != null && nowM - last.end >= MIN_GAP) {
        // 終了が昼前〜昼過ぎ、かつ今がその後
        if (last.end <= MID_HI && nowM >= Math.min(MID_LO, last.end + MIN_GAP)) {
          const endCand = Math.min(Math.max(nowM, last.end + MIN_GAP), 24 * 60 - 1);
          if (endCand - last.end >= MIN_GAP) {
            best = {
              start: last.end,
              end: endCand,
              mins: endCand - last.end,
              openEnded: true
            };
          }
        }
      }
    }

    if (!best) return null;
    return {
      start: minsToHm(best.start),
      end: minsToHm(best.end),
      mins: best.mins,
      reason: best.openEnded
        ? '午前の作業終了〜現在時刻'
        : `作業のあいだ（${formatDuration(best.mins)}）`
    };
  }
  window.suggestLunchFromWorkGaps = suggestLunchFromWorkGaps;

  /** 昼休憩の開始・終了を、その日の作業記録の間時間に合わせる */
  window.setLunchFromWorkGaps = function (opts) {
    opts = opts || {};
    const silent = !!opts.silent;
    const startEl = document.getElementById('clockLunchStart');
    const endEl = document.getElementById('clockLunchEnd');
    if (!startEl || !endEl) return false;

    const workDateYmd = getClockOutWorkDateYmd();
    const user =
      (typeof currentUser !== 'undefined' && currentUser) ||
      localStorage.getItem('passionMapUserName') ||
      getCurrentUserName() ||
      '';

    const sug = suggestLunchFromWorkGaps(user, workDateYmd);
    if (!sug) {
      if (!silent) {
        alertMsg('その日の作業記録に、昼休憩に使えそうな「間時間」がありません。\n午前と午後の作業が分かれて記録されていると自動セットできます。');
      }
      return false;
    }

    ensureLunchFieldsEnabled();
    startEl.value = sug.start;
    endEl.value = sug.end;
    const hint = document.getElementById('lunchGapHint');
    if (hint) {
      hint.textContent = `✅ 間時間からセット: ${sug.start}〜${sug.end}（${sug.reason}）`;
      hint.style.color = '#2E7D32';
    }
    // 成功時のダイアログは出さない（欄への反映とヒント表示のみ）
    return true;
  };

  /** 指定日の作業記録に入力された休憩時間（分）の合計（「作業名：休憩」の時間も合算） */
  function sumWorkRecordBreakMins(user, workDateYmd) {
    const intervals = collectUserWorkIntervals(user, workDateYmd);
    return intervals.reduce((sum, iv) => {
      const isRestWork = String(iv.name || '').includes('休憩');
      const restWorkMins = isRestWork ? Math.max(0, iv.end - iv.start) : 0;
      return sum + Math.max(0, parseInt(iv.breakMins, 10) || 0) + restWorkMins;
    }, 0);
  }
  window.sumWorkRecordBreakMins = sumWorkRecordBreakMins;

  /** 退勤モーダル上の合計休憩表示を更新 */
  window.refreshClockOutBreakSummary = function () {
    const el = document.getElementById('clockMidBreakSummary');
    const hidden = document.getElementById('clockMidBreak');
    if (!el && !hidden) return;

    const dateEl = document.getElementById('clockOutDate');
    const workDateYmd =
      getClockOutWorkDateYmd() ||
      (dateEl && dateEl.value) ||
      getActiveClockInDateYmd() ||
      todayYmd();
    const user =
      (typeof currentUser !== 'undefined' && currentUser) ||
      localStorage.getItem('passionMapUserName') ||
      '';
    const recordBreak = sumWorkRecordBreakMins(user, workDateYmd);
    const extraEl = document.getElementById('clockExtraMidBreak');
    const extraBreak = extraEl ? Math.max(0, parseInt(extraEl.value, 10) || 0) : 0;
    const total = recordBreak + extraBreak;
    if (hidden) hidden.value = String(total);
    if (el) {
      if (total > 0) {
        let detail = `<b style="color:#e65100; font-size:16px;">${formatDuration(total)}</b>`;
        if (extraBreak > 0) {
          detail += `<div style="font-size:11px; color:#5D4037; margin-top:4px;">作業記録の休憩: ${formatDuration(recordBreak)} ＋ 追加休憩: ${formatDuration(extraBreak)}</div>`;
        } else {
          detail += `<div style="font-size:11px; color:#888; margin-top:4px;">作業記録に入力された休憩の合計です</div>`;
        }
        el.innerHTML = detail;
      } else {
        el.innerHTML = `<b style="color:#888; font-size:16px;">0分</b><div style="font-size:11px; color:#888; margin-top:4px;">作業記録の「休憩」欄に入力するとここに合計されます</div>`;
      }
    }
  };

  /** 作業中休憩: 最後の作業記録の終了時間〜退勤時間のギャップを休憩として計算 */
  window.calcMidBreakFromLastWork = function () {
    const dateEl = document.getElementById('clockOutDate');
    const timeEl = document.getElementById('clockOutTime');
    const workDateYmd = getClockOutWorkDateYmd() || (dateEl && dateEl.value) || getActiveClockInDateYmd() || todayYmd();
    const user = (typeof currentUser !== 'undefined' && currentUser) || localStorage.getItem('passionMapUserName') || '';

    let lastEnd = getLastWorkEndTime(user, workDateYmd);
    if (!lastEnd && typeof window.getLatestEndTimeForDate === 'function') {
      lastEnd = window.getLatestEndTimeForDate(workDateYmd) || '';
    }
    if (!lastEnd) {
      alertMsg('最後の作業記録の終了時間が見つかりません。作業記録を先に登録してください。');
      return;
    }

    const clockOutTime = (timeEl && timeEl.value) || '';
    if (!clockOutTime) {
      alertMsg('退勤時間が設定されていません。');
      return;
    }

    const endMins = timeToMins(lastEnd);
    const outMins = timeToMins(clockOutTime);
    if (endMins == null || outMins == null) {
      alertMsg('時間の解析に失敗しました。');
      return;
    }

    const gapMins = Math.max(0, outMins - endMins);
    if (gapMins <= 0) {
      alertMsg('退勤時間が最後の作業記録の終了時間以前のため、休憩時間は 0分 です。');
      return;
    }

    const extraEl = document.getElementById('clockExtraMidBreak');
    if (extraEl) extraEl.value = String(gapMins);
    updateMidBreakCalcResult(lastEnd, clockOutTime, gapMins, '退勤時間');
    if (typeof window.refreshClockOutBreakSummary === 'function') window.refreshClockOutBreakSummary();
  };

  /** 作業中休憩: 最後の作業記録の終了時間〜今の時間のギャップを休憩として計算 */
  window.calcMidBreakFromNow = function () {
    const dateEl = document.getElementById('clockOutDate');
    const workDateYmd = getClockOutWorkDateYmd() || (dateEl && dateEl.value) || getActiveClockInDateYmd() || todayYmd();
    const user = (typeof currentUser !== 'undefined' && currentUser) || localStorage.getItem('passionMapUserName') || '';

    let lastEnd = getLastWorkEndTime(user, workDateYmd);
    if (!lastEnd && typeof window.getLatestEndTimeForDate === 'function') {
      lastEnd = window.getLatestEndTimeForDate(workDateYmd) || '';
    }
    if (!lastEnd) {
      alertMsg('最後の作業記録の終了時間が見つかりません。作業記録を先に登録してください。');
      return;
    }

    const now = new Date();
    const nowHm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const endMins = timeToMins(lastEnd);
    const nowMins = timeToMins(nowHm);
    if (endMins == null || nowMins == null) {
      alertMsg('時間の解析に失敗しました。');
      return;
    }

    const gapMins = Math.max(0, nowMins - endMins);
    if (gapMins <= 0) {
      alertMsg('現在時刻が最後の作業記録の終了時間以前のため、休憩時間は 0分 です。');
      return;
    }

    const extraEl = document.getElementById('clockExtraMidBreak');
    if (extraEl) extraEl.value = String(gapMins);
    updateMidBreakCalcResult(lastEnd, nowHm, gapMins, '現在時刻');
    if (typeof window.refreshClockOutBreakSummary === 'function') window.refreshClockOutBreakSummary();
  };

  /** 作業中休憩計算結果の表示 */
  function updateMidBreakCalcResult(fromTime, toTime, mins, label) {
    const el = document.getElementById('midBreakCalcResult');
    if (!el) return;
    el.style.display = 'block';
    el.innerHTML = `
      <div style="font-size:13px; font-weight:bold; color:#F57F17; margin-bottom:4px;">☕ 追加休憩: ${formatDuration(mins)}</div>
      <div style="font-size:12px; color:#5D4037;">最後の作業終了 <b>${fromTime}</b> 〜 ${label} <b>${toTime}</b></div>
      <button type="button" onclick="clearExtraMidBreak()" style="margin-top:6px; background:#fff; color:#d32f2f; border:1px solid #ffcdd2; border-radius:4px; padding:4px 10px; font-size:11px; font-weight:bold; cursor:pointer;">✕ 追加休憩をクリア</button>
    `;
  }

  /** 追加休憩をクリア */
  window.clearExtraMidBreak = function () {
    const extraEl = document.getElementById('clockExtraMidBreak');
    if (extraEl) extraEl.value = '0';
    const resultEl = document.getElementById('midBreakCalcResult');
    if (resultEl) { resultEl.style.display = 'none'; resultEl.innerHTML = ''; }
    if (typeof window.refreshClockOutBreakSummary === 'function') window.refreshClockOutBreakSummary();
  };

  /** 退勤モーダル：退勤日の最後の作業終了時間を退勤時間欄へ反映 */
  window.setClockOutToLastWorkEnd = function () {
    const dateEl = document.getElementById('clockOutDate');
    const timeEl = document.getElementById('clockOutTime');
    if (!timeEl) return;

    const workDateYmd =
      getClockOutWorkDateYmd() ||
      (dateEl && dateEl.value) ||
      todayYmd();

    const user =
      (typeof currentUser !== 'undefined' && currentUser) ||
      localStorage.getItem('passionMapUserName') ||
      '';

    let endTime = getLastWorkEndTime(user, workDateYmd);
    if (!endTime && typeof window.getLatestEndTimeForDate === 'function') {
      endTime = window.getLatestEndTimeForDate(workDateYmd) || '';
    }

    if (!endTime) {
      alertMsg(`${workDateYmd} の作業記録に終了時間がありません。`);
      return;
    }
    timeEl.value = endTime;
    // 成功時はダイアログを出さず、欄に反映するだけ
  };

  /** 昼休憩チェックをONにして入力欄を有効化 */
  function ensureLunchFieldsEnabled() {
    const en = document.getElementById('clockLunchEnabled');
    if (!en) return;
    if (en.type === 'checkbox') {
      if (!en.checked) {
        en.checked = true;
        if (typeof window._toggleClockLunchFields === 'function') window._toggleClockLunchFields();
      }
    } else {
      en.value = '1';
    }
  }

  function getClockOutWorkDateYmd() {
    // 退勤日（翌朝など）と勤務日（出勤日）は別。作業記録の集計は常に勤務日を使う
    try {
      const forgot = typeof getForgotClockOutInfo === 'function' ? getForgotClockOutInfo() : null;
      if (forgot && forgot.clockInDateYmd) return normalizeDateKey(forgot.clockInDateYmd);
    } catch (e) {}
    try {
      const pending = typeof loadPending === 'function' ? loadPending() : null;
      if (pending && (pending.workDateYmd || pending.clockInDateYmd)) {
        return normalizeDateKey(pending.workDateYmd || pending.clockInDateYmd);
      }
    } catch (e) {}
    const active = getActiveClockInDateYmd();
    if (active) return normalizeDateKey(active);
    const dateEl = document.getElementById('clockOutDate');
    if (dateEl && dateEl.value) return normalizeDateKey(dateEl.value);
    return todayYmd();
  }

  /** 昼休憩の終了時刻を現在時刻に合わせる */
  window.setLunchEndToNow = function () {
    const endEl = document.getElementById('clockLunchEnd');
    if (!endEl) return;
    ensureLunchFieldsEnabled();
    endEl.value = defaultDateTime().time;
    const startEl = document.getElementById('clockLunchStart');
    if (startEl && startEl.value) {
      const s = timeToMins(startEl.value);
      const e = timeToMins(endEl.value);
      if (s != null && e != null && e <= s) {
        // 開始が終了以降なら、開始を最後の作業終了（なければ終了-60分）に自動調整
        const workDateYmd = getClockOutWorkDateYmd();
        const user =
          (typeof currentUser !== 'undefined' && currentUser) ||
          localStorage.getItem('passionMapUserName') ||
          '';
        let lastEnd = getLastWorkEndTime(user, workDateYmd);
        if (!lastEnd && typeof window.getLatestEndTimeForDate === 'function') {
          lastEnd = window.getLatestEndTimeForDate(workDateYmd) || '';
        }
        if (lastEnd && timeToMins(lastEnd) != null && timeToMins(lastEnd) < e) {
          startEl.value = lastEnd;
        } else {
          const adj = Math.max(0, e - 60);
          startEl.value = minsToHm(adj);
        }
      }
    }
  };

  /** 昼休憩の開始時刻を、退勤日の最後の作業記録の終了時刻に合わせる */
  window.setLunchStartToLastWorkEnd = function () {
    const startEl = document.getElementById('clockLunchStart');
    if (!startEl) return;
    const workDateYmd = getClockOutWorkDateYmd();
    const user =
      (typeof currentUser !== 'undefined' && currentUser) ||
      localStorage.getItem('passionMapUserName') ||
      '';

    let endTime = getLastWorkEndTime(user, workDateYmd);
    if (!endTime && typeof window.getLatestEndTimeForDate === 'function') {
      endTime = window.getLatestEndTimeForDate(workDateYmd) || '';
    }
    if (!endTime) {
      alertMsg(`${workDateYmd} の作業記録に終了時間がありません。`);
      return;
    }
    ensureLunchFieldsEnabled();
    startEl.value = endTime;
    const endEl = document.getElementById('clockLunchEnd');
    if (endEl) {
      const s = timeToMins(startEl.value);
      let e = endEl.value ? timeToMins(endEl.value) : null;
      // 終了が空、または開始以降なら「いま」に自動セット（ダイアログは出さない）
      if (e == null || (s != null && e <= s)) {
        endEl.value = defaultDateTime().time;
        e = timeToMins(endEl.value);
        // それでも開始以降なら終了を空にして手入力待ち
        if (s != null && e != null && e <= s) {
          endEl.value = '';
        }
      }
    }
  };

  /** 前の作業終了〜いま をまとめてセット */
  window.setLunchFromLastWorkToNow = function () {
    ensureLunchFieldsEnabled();
    const workDateYmd = getClockOutWorkDateYmd();
    const user =
      (typeof currentUser !== 'undefined' && currentUser) ||
      localStorage.getItem('passionMapUserName') ||
      '';
    let endTime = getLastWorkEndTime(user, workDateYmd);
    if (!endTime && typeof window.getLatestEndTimeForDate === 'function') {
      endTime = window.getLatestEndTimeForDate(workDateYmd) || '';
    }
    if (!endTime) {
      alertMsg(`${workDateYmd} の作業記録に終了時間がありません。`);
      return;
    }
    const startEl = document.getElementById('clockLunchStart');
    const endEl = document.getElementById('clockLunchEnd');
    const nowHm = defaultDateTime().time;
    if (startEl) startEl.value = endTime;
    if (endEl) {
      const s = timeToMins(endTime);
      const e = timeToMins(nowHm);
      // 開始が現在以降なら終了は空（ダイアログは出さない）
      endEl.value = (s != null && e != null && e <= s) ? '' : nowHm;
    }
    const hint = document.getElementById('lunchGapHint');
    if (hint) {
      hint.style.color = '#2E7D32';
      const endShown = endEl ? endEl.value : nowHm;
      hint.textContent = endShown
        ? `✅ 前の作業終了〜いま: ${endTime}〜${endShown}`
        : `✅ 開始を前の作業終了（${endTime}）にセット（終了は手入力）`;
    }
  };

  function analyzeClockOut(pending) {
    const inM = timeToMins(pending.clockInTime);
    let outM = timeToMins(pending.clockOutTime);
    if (inM == null || outM == null) return null;
    if (outM <= inM) outM += 24 * 60;

    const span = outM - inM;
    let lunchStart = null;
    let lunchEnd = null;
    let lunchMins = 0;
    if (pending.lunchEnabled) {
      lunchStart = timeToMins(pending.lunchStart);
      lunchEnd = timeToMins(pending.lunchEnd);
      if (lunchStart != null && lunchEnd != null) {
        if (lunchEnd <= lunchStart) lunchEnd += 24 * 60;
        // 出勤〜退勤の範囲内にクリップ
        const clipped = clipInterval({ start: lunchStart, end: lunchEnd }, inM, outM);
        if (clipped) {
          lunchStart = clipped.start;
          lunchEnd = clipped.end;
          lunchMins = lunchEnd - lunchStart;
        } else {
          lunchStart = null;
          lunchEnd = null;
          lunchMins = 0;
        }
      }
    }
    const midBreakFromRecords = sumWorkRecordBreakMins(pending.user, pending.workDateYmd);
    // 作業記録の休憩合計を正とする（退勤画面では入力不可）
    const midBreak = Math.max(
      0,
      midBreakFromRecords > 0
        ? midBreakFromRecords
        : (parseInt(pending.midBreakMins, 10) || 0)
    );
    // pending も揃えておく
    pending.midBreakMins = midBreak;
    const required = Math.max(0, span - lunchMins - midBreak);

    const raw = collectUserWorkIntervals(pending.user, pending.workDateYmd);
    // re-map properly
    const clippedList = [];
    raw.forEach((iv) => {
      const c = clipInterval(iv, inM, outM);
      if (c) clippedList.push(Object.assign({}, iv, c));
    });
    const merged = mergeIntervals(clippedList.map((iv) => ({ start: iv.start, end: iv.end })));
    const rawRecorded = merged.reduce((sum, iv) => sum + (iv.end - iv.start), 0);
    // 開始〜終了に含まれる休憩は実作業から除く
    const recorded = Math.max(0, rawRecorded - midBreak);
    const gaps = findGaps(inM, outM, merged, lunchStart, lunchEnd);
    // 作業中休憩分はギャップから許容
    let gapTotal = gaps.reduce((s, g) => s + (g.end - g.start), 0);
    const slack = midBreak;
    const diff = required - recorded;

    return {
      span: span,
      lunchMins: lunchMins,
      midBreak: midBreak,
      required: required,
      recorded: recorded,
      rawRecorded: rawRecorded,
      diff: diff,
      gaps: gaps,
      gapTotal: gapTotal,
      slack: slack,
      records: clippedList,
      matched: Math.abs(diff) <= TOLERANCE_MIN,
      lunchStart: lunchStart,
      lunchEnd: lunchEnd,
      clockInMins: inM,
      clockOutMins: outM
    };
  }

  function persistPending(pending) {
    if (pending) {
      if (pending.lunchStart) pending.lunchStart = normalizeTimeHm(pending.lunchStart);
      if (pending.lunchEnd) pending.lunchEnd = normalizeTimeHm(pending.lunchEnd);
    }
    window._pendingClockOut = pending;
    try {
      // localStorage: タブを閉じても「退勤確定」の続きができるようにする
      localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
      sessionStorage.removeItem(PENDING_KEY);
    } catch (e) {}
  }

  function loadPending() {
    let pending = window._pendingClockOut;
    if (!pending) {
      try {
        const raw = localStorage.getItem(PENDING_KEY) || sessionStorage.getItem(PENDING_KEY);
        if (raw) pending = JSON.parse(raw);
      } catch (e) {}
    }
    if (!pending) return null;
    if (!pending.user) pending.user = getCurrentUserName();
    if (pending.lunchStart) pending.lunchStart = normalizeTimeHm(pending.lunchStart);
    if (pending.lunchEnd) pending.lunchEnd = normalizeTimeHm(pending.lunchEnd);
    window._pendingClockOut = pending;
    return pending;
  }

  function clearPending() {
    window._pendingClockOut = null;
    try {
      localStorage.removeItem(PENDING_KEY);
      sessionStorage.removeItem(PENDING_KEY);
      sessionStorage.removeItem(PREFILL_KEY);
    } catch (e) {}
  }

  function renderReconcileUI_() {
    const pending = loadPending();
    if (!pending) {
      alertMsg('退勤情報がありません。もう一度退勤処理を行ってください。');
      return;
    }
    const a = analyzeClockOut(pending);
    if (!a) {
      alertMsg('出勤・退勤時刻を確認してください。');
      return;
    }

    let html = `<h3 style="margin-top:0; color:#4CAF50;">⏱️ 勤務時間の確認</h3>`;
    html += `<div style="background:#f4f6f8; padding:12px; border-radius:8px; font-size:13px; line-height:1.7; margin-bottom:12px;">`;
    html += `<div>出勤 <b>${pending.clockInTime}</b> 〜 退勤 <b>${pending.clockOutTime}</b>（在席 ${formatDuration(a.span)}）</div>`;
    if (pending.lunchEnabled && a.lunchMins > 0) {
      html += `<div>昼休憩 <b>${pending.lunchStart}〜${pending.lunchEnd}</b>（${formatDuration(a.lunchMins)}）</div>`;
    } else {
      html += `<div>昼休憩 <b>なし</b></div>`;
    }
    html += `<div>作業中休憩 <b>${formatDuration(a.midBreak)}</b>（作業記録の合計）</div>`;
    html += `<div style="margin-top:6px; border-top:1px solid #ddd; padding-top:6px;">必要作業時間 <b style="color:#1565c0;">${formatDuration(a.required)}</b></div>`;
    html += `<div>記録済み実作業時間 <b style="color:${a.matched ? '#2e7d32' : '#c62828'};">${formatDuration(a.recorded)}</b></div>`;
    if (!a.matched) {
      if (a.diff > 0) html += `<div style="color:#c62828; font-weight:bold;">不足 ${formatDuration(a.diff)}</div>`;
      else html += `<div style="color:#e65100; font-weight:bold;">超過 ${formatDuration(-a.diff)}</div>`;
    } else {
      html += `<div style="color:#2e7d32; font-weight:bold;">✓ 勤務時間と作業記録が一致しています</div>`;
    }
    html += `</div>`;

    if (a.records.length) {
      const dayLabel = pending.workDateYmd || pending.clockInDateYmd || '';
      html += `<div style="font-size:12px; color:#555; margin-bottom:6px;">${dayLabel ? dayLabel + ' の作業記録' : '作業記録'}（${a.records.length}件）</div>`;
      html += `<div style="max-height:120px; overflow-y:auto; margin-bottom:12px; border:1px solid #eee; border-radius:6px;">`;
      a.records.forEach((r) => {
        html += `<div style="padding:8px 10px; border-bottom:1px solid #f0f0f0; font-size:12px;">`;
        html += `<b>${minsToHm(r.start)}〜${minsToHm(r.end)}</b> ${r.name}`;
        if (r.breakMins > 0) html += ` <span style="color:#e65100;">（休憩${r.breakMins}分）</span>`;
        if (r.multiFieldNames && r.multiFieldNames.includes(',')) {
          html += ` <span style="color:#1565c0;">（${r.multiFieldNames}）</span>`;
        }
        html += `</div>`;
      });
      html += `</div>`;
    } else {
      const dayLabel = pending.workDateYmd || pending.clockInDateYmd || 'この日';
      html += `<div style="background:#fff3e0; color:#e65100; padding:10px; border-radius:6px; font-size:13px; margin-bottom:12px;">${dayLabel} の作業記録がまだありません。不足時間を記録してください。</div>`;
    }

    if (!a.matched && a.diff > 0) {
      // 不足分を空き時間帯ごとに提案（昼休憩をまたがないよう分割）
      const fillPlans = [];
      let remaining = a.diff;
      const orderedGaps = a.gaps.slice().sort((x, y) => x.start - y.start);
      orderedGaps.forEach((g) => {
        if (remaining <= 0) return;
        const take = Math.min(g.end - g.start, remaining);
        if (take < TOLERANCE_MIN) return;
        fillPlans.push({ start: g.start, end: g.start + take });
        remaining -= take;
      });
      if (!fillPlans.length) {
        const fillEnd = a.clockOutMins;
        const fillStart = fillEnd - a.diff;
        fillPlans.push({ start: fillStart, end: fillEnd });
      }
      if (fillPlans.length > 1) {
        html += `<div style="font-size:12px; color:#e65100; margin-bottom:8px;">不足 ${formatDuration(a.diff)} は ${fillPlans.length} つの空き時間帯に分かれています。それぞれ記録してください。</div>`;
      }
      fillPlans.forEach((plan) => {
        const fs = minsToHm(plan.start);
        const fe = minsToHm(plan.end);
        const dur = formatDuration(plan.end - plan.start);
        html += `<button onclick="openGapWorkRecord('${fs}','${fe}')" style="background:#FF9800; color:white; width:100%; padding:12px; border-radius:4px; border:none; font-weight:bold; cursor:pointer; margin-bottom:8px;">📝 不足時間（${fs}〜${fe} / ${dur}）を作業記録する</button>`;
      });
    }

    html += `<div style="display:flex; flex-direction:column; gap:8px; margin-top:8px;">`;
    if (a.matched) {
      html += `<button onclick="finalizeClockOut()" style="background:#4CAF50; color:white; width:100%; padding:14px; border-radius:4px; border:none; font-weight:bold; cursor:pointer; font-size:15px;">退勤を確定する</button>`;
    } else {
      html += `<button disabled style="background:#a5d6a7; color:white; width:100%; padding:14px; border-radius:4px; border:none; font-weight:bold; opacity:0.7;">退勤を確定する（時間一致後に有効）</button>`;
      html += `<button onclick="showReconcileUI({forceSheet:true})" style="background:#fff; color:#1565c0; width:100%; padding:10px; border-radius:4px; border:1px solid #1565c0; font-weight:bold; cursor:pointer;">🔄 再集計する</button>`;
    }
    html += `<button onclick="backToClockOutSettings()" style="background:#fff; color:#1565c0; width:100%; padding:10px; border-radius:4px; border:1px solid #1565c0; font-weight:bold; cursor:pointer; font-size:13px;">◀ 戻る（退勤時刻を修正）</button>`;
    html += `<button onclick="cancelPendingClockOut()" style="background:#eee; color:#333; width:100%; padding:10px; border-radius:4px; border:none; font-weight:bold; cursor:pointer;">退勤をやめる（出勤継続）</button>`;
    html += `</div>`;
    html += `<p style="font-size:11px; color:#888; margin:10px 0 0;">出勤〜退勤から昼休憩・作業中休憩を除いた時間が、作業記録の実作業時間（開始〜終了 − 作業内休憩）の合計と一致する必要があります。作業中の休憩は「☕ 休憩登録」から休憩記録として登録・修正してください。</p>`;

    showClockModal(html);
  }

  function showReconcileUI(opts) {
    opts = opts || {};
    const pending = loadPending();
    if (!pending) {
      alertMsg('退勤情報がありません。もう一度退勤処理を行ってください。');
      return;
    }
    const user = pending.user || getCurrentUserName();
    pending.user = user;
    const ymd = pending.workDateYmd || pending.clockInDateYmd;
    const local = collectUserWorkIntervals(user, ymd);
    const needFetch = !!opts.forceSheet || !local.length;
    if (needFetch && typeof callGAS === 'function') {
      showClockModal(
        '<h3 style="margin-top:0; color:#4CAF50;">⏱️ 勤務時間の確認</h3>' +
        '<div style="text-align:center; padding:18px 8px; color:#555; font-size:14px;">作業記録を読み込んでいます...</div>'
      );
      ensureSheetWorkIntervals_(user, ymd, !!opts.forceSheet).then(() => {
        pending.midBreakMins = sumWorkRecordBreakMins(user, ymd);
        persistPending(pending);
        renderReconcileUI_();
      });
      return;
    }
    renderReconcileUI_();
  }

  window.showReconcileUI = showReconcileUI;

  window.backToClockOutSettings = function () {
    const pending = loadPending();
    if (pending) {
      openClockOutModal({
        defaultTime: pending.clockOutTime,
        forceDateYmd: pending.clockOutDate,
        restorePending: true
      });
    } else {
      openClockOutModal();
    }
  };

  window.cancelPendingClockOut = function () {
    clearPending();
    hideClockModal();
  };

  window.openGapWorkRecord = function (startHm, endHm) {
    const pending = loadPending();
    if (!pending) return;
    persistPending(pending);
    try {
      sessionStorage.setItem(
        PREFILL_KEY,
        JSON.stringify({
          start: startHm,
          end: endHm,
          workDate: pending.workDateYmd
        })
      );
    } catch (e) {}
    hideClockModal();

    const openForm = () => {
      if (typeof window.findCurrentFieldAndOpenForm === 'function') {
        window.findCurrentFieldAndOpenForm('work');
      } else if (typeof window.directOpenForm === 'function') {
        window.directOpenForm(null, 'work');
      } else {
        alertMsg('作業記録画面で不足時間を記録したあと、再度退勤ボタンから確認してください。');
        return;
      }
      setTimeout(() => {
        if (typeof window.applyPrefillWorkTime === 'function') window.applyPrefillWorkTime();
      }, 120);
      setTimeout(() => {
        if (typeof window.applyPrefillWorkTime === 'function') window.applyPrefillWorkTime();
      }, 400);
    };
    openForm();
  };

  window.getGapPrefillData = function () {
    try {
      const raw = sessionStorage.getItem(PREFILL_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  };

  window.applyPrefillWorkTime = function () {
    try {
      const d = window.getGapPrefillData();
      if (!d) return false;
      const startEl = document.getElementById('rec_start_time');
      const endEl = document.getElementById('rec_end_time');
      if (!startEl || !endEl) return false;
      if (d.workDate) {
        const dateEl = document.getElementById('rec_work_date');
        if (dateEl) dateEl.value = d.workDate;
      }
      if (d.start) {
        startEl.value = d.start;
        startEl.removeAttribute('data-autofill');
        startEl.setAttribute('data-start-source', 'gapPrefill');
      }
      if (d.end) endEl.value = d.end;
      const sync = document.getElementById('sync_clockin');
      if (sync) sync.checked = false;
      sessionStorage.removeItem(PREFILL_KEY);
      if (typeof window.calcTotalTime === 'function') window.calcTotalTime();
      if (typeof window.refreshFieldTargetUI === 'function') window.refreshFieldTargetUI();
      return true;
    } catch (e) {
      return false;
    }
  };

  window.resumeClockOutAfterWorkSave = function () {
    const pending = loadPending();
    if (!pending) return;
    setTimeout(() => showReconcileUI(), 300);
  };

  window.finalizeClockOut = function () {
    const pending = loadPending();
    if (!pending) {
      alertMsg('退勤情報がありません。');
      return;
    }
    const a = analyzeClockOut(pending);
    if (!a || !a.matched) {
      alertMsg('勤務時間と作業記録がまだ一致していません。');
      showReconcileUI();
      return;
    }

    const clockAt = parseClockDateTime(pending.clockOutDate, pending.clockOutTime);
    const user = pending.user || '';
    const dateYmd = String(pending.clockOutDate || '').trim();
    const timeHm = normalizeTimeHm(pending.clockOutTime) || String(pending.clockOutTime || '').trim();
    const breakNote =
      (pending.lunchEnabled ? `昼${pending.lunchStart}-${pending.lunchEnd}` : '昼なし') +
      `,休${pending.midBreakMins || 0}分`;
    const typeLabel = '退勤(' + breakNote + ')';

    let gpsUntil = 0;
    const applyLocalClockOutDone_ = () => {
      // 同日の退勤取り消し用にスナップショットを残す
      saveLastClockOutSnapshot(pending);
      if (typeof window.rememberUsualClockOutTime_ === 'function') {
        try { window.rememberUsualClockOutTime_(pending.clockOutTime); } catch (e) {}
      }
      try { localStorage.removeItem('passionMapClockOutNudgeSnoozeUntil'); } catch (e) {}

      hideClockModal();
      localStorage.removeItem('passionMapClockIn');
      localStorage.removeItem('passionMapClockInToday');
      gpsUntil = applyGpsAfterClockOut_(clockAt.getTime());
      clearLunchBreak();
      try { window._trackingListOpenClockIn = null; } catch (e) {}
      if (window.clockInMarker) {
        window.clockInMarker.setMap(null);
        window.clockInMarker = null;
      }
      if (typeof window.syncTrackingUI === 'function') window.syncTrackingUI();
      else refreshTrackingModeUI();

      clearPending();
      window._forgotClockOutPromptedOnce = false;
    };

    const alertClockOutDone_ = () => {
      let msg = '退勤を記録しました。';
      if (gpsUntil) {
        msg += '\nGPSは ' + formatGpsUntil_(gpsUntil) + ' までONです。時刻になると自動でOFFになります。';
        if (!hasNativeBgTrackingBridge_()) msg += '（ブラウザでは、この画面を開いている間だけ記録します）';
      }
      alertMsg(msg + '\n※同じ日のうちなら、もう一度ボタンを押して退勤を取り消せます。');
    };

    const afterClockOutSaved = () => {
      // 過去日の退勤忘れを直したあと、別日の未退勤が残っていれば続けて案内する
      setTimeout(() => {
        resolveForgotClockOutInfo()
          .then((info) => {
            if (info) promptForgotClockOut({ openEvenIfCancel: true, forcePrompt: true });
          })
          .catch(() => {});
      }, 800);
    };

    const payloadBase = {
      userName: user,
      type: typeLabel,
      time: clockAt && !isNaN(clockAt.getTime()) ? clockAt.getTime() : Date.now(),
      dateYmd: dateYmd,
      timeHm: timeHm,
      clockOutDateYmd: dateYmd,
      clockOutTime: timeHm,
      midBreakMins: Number(pending.midBreakMins) || 0,
      lunchEnabled: !!pending.lunchEnabled,
      lunchStart: pending.lunchEnabled ? (normalizeTimeHm(pending.lunchStart) || pending.lunchStart || '') : '',
      lunchEnd: pending.lunchEnabled ? (normalizeTimeHm(pending.lunchEnd) || pending.lunchEnd || '') : ''
    };

    if (!user || typeof callGAS !== 'function') {
      applyLocalClockOutDone_();
      alertClockOutDone_();
      afterClockOutSaved();
      return;
    }

    const sendClockOut_ = (lat, lng) => callGAS('saveTrackingData', Object.assign({}, payloadBase, {
      lat: lat,
      lng: lng
    }));
    const nextDayTruckSnap = pending.nextDayTruck || null;

    getPositionRobust()
      .then((p) => sendClockOut_(p.coords.latitude, p.coords.longitude))
      .catch(() => sendClockOut_(0, 0))
      .then(() => {
        if (window.VehicleDispatch && nextDayTruckSnap) {
          if (nextDayTruckSnap.enabled && nextDayTruckSnap.vehicleId && nextDayTruckSnap.dateYmd) {
            window.VehicleDispatch.saveReservation({
              id: nextDayTruckSnap.existingReservationId || '',
              dateYmd: nextDayTruckSnap.dateYmd,
              vehicleId: nextDayTruckSnap.vehicleId,
              vehicleName: nextDayTruckSnap.vehicleName || '',
              vehicleType: nextDayTruckSnap.vehicleType || '軽トラ',
              plateNumber: nextDayTruckSnap.plateNumber || '',
              userName: user,
              note: nextDayTruckSnap.note || '',
              source: 'clock_out'
            }).catch((e) => console.warn('翌日の軽トラ予約保存エラー', e));
          } else if (!nextDayTruckSnap.enabled && nextDayTruckSnap.wasReserved && nextDayTruckSnap.existingReservationId) {
            window.VehicleDispatch.deleteReservation({
              id: nextDayTruckSnap.existingReservationId,
              userName: user
            }).catch((e) => console.warn('翌日の軽トラ予約削除エラー', e));
          }
        }
        applyLocalClockOutDone_();
        alertClockOutDone_();
        afterClockOutSaved();
      })
      .catch((e) => {
        console.warn('退勤送信エラー', e);
        alertMsg('退勤の保存に失敗しました。通信状況を確認して、もう一度「退勤する」を押してください。');
      });
  };

  /** 退勤する → まず整合確認（すぐ退勤確定しない） */
  window.confirmClockOut = async function () {
    syncClockInTimeFromModalIfChanged();
    const dateInput = document.getElementById('clockOutDate') ? document.getElementById('clockOutDate').value : '';
    const timeInput = document.getElementById('clockOutTime') ? document.getElementById('clockOutTime').value : '';
    if (!dateInput || !timeInput) {
      alertMsg('日付と時間を入力してください');
      return;
    }

    const lunchEl = document.getElementById('clockLunchEnabled');
    const lunchEnabled = lunchEl
      ? (lunchEl.type === 'checkbox' ? !!lunchEl.checked : !!String(lunchEl.value || '').trim())
      : false;
    const lunchStart = normalizeTimeHm(
      document.getElementById('clockLunchStart') ? document.getElementById('clockLunchStart').value : '12:00'
    ) || '12:00';
    const lunchEnd = normalizeTimeHm(
      document.getElementById('clockLunchEnd') ? document.getElementById('clockLunchEnd').value : '13:00'
    ) || '13:00';

    if (lunchEnabled) {
      const ls = timeToMins(lunchStart);
      const le = timeToMins(lunchEnd);
      if (ls == null || le == null || le === ls) {
        alertMsg('昼休憩の開始・終了時刻を正しく入力してください');
        return;
      }
    } else {
      // 次の画面（時間確認）へ進む前に、昼なしを確認
      // ※すでに「昼休憩なし」で登録済み（hidden）の場合は再確認しない
      const needsLunchOffConfirm = !lunchEl || lunchEl.type === 'checkbox';
      if (needsLunchOffConfirm) {
        const ok = await confirmMsg('昼休憩が登録されていませんが大丈夫ですか？');
        if (!ok) return;
      }
    }

    // 退勤時に昼休憩が確定していなければ登録扱いにする
    try {
      const workDateYmdForLunch =
        (getForgotClockOutInfo() && getForgotClockOutInfo().clockInDateYmd) ||
        ymdFromDateInput(dateInput) ||
        getActiveClockInDateYmd();
      saveLunchBreak({
        registered: true,
        enabled: lunchEnabled,
        dateYmd: workDateYmdForLunch,
        start: lunchEnabled ? (lunchStart || '') : '',
        end: lunchEnabled ? (lunchEnd || '') : ''
      });
    } catch (e) {}

    const user = getCurrentUserName();
    const forgotInfo = getForgotClockOutInfo();
    const workDateYmd =
      (forgotInfo && forgotInfo.clockInDateYmd) ||
      ymdFromDateInput(dateInput);
    // 休憩は作業記録の合計のみ（退勤画面では入力しない）
    const midBreakMins = sumWorkRecordBreakMins(user, workDateYmd);

    saveBreakDefaults({
      lunchEnabled: lunchEnabled,
      lunchStart: lunchStart || '12:00',
      lunchEnd: lunchEnd || '13:00',
      midBreakMins: midBreakMins
    });

    const nextDayTruck = readClockOutNextDayTruckFromDom_();
    if (nextDayTruck && nextDayTruck.enabled && !nextDayTruck.vehicleId) {
      alertMsg('翌日使用する軽トラを選んでください');
      return;
    }

    const pending = {
      user: user,
      clockInTime: getClockInTimeStr(),
      clockInDateYmd: workDateYmd,
      clockOutDate: dateInput,
      clockOutTime: timeInput,
      workDateYmd: workDateYmd,
      lunchEnabled: lunchEnabled,
      lunchStart: lunchStart || '12:00',
      lunchEnd: lunchEnd || '13:00',
      midBreakMins: midBreakMins,
      nextDayTruck: nextDayTruck
    };

    const inM = timeToMins(pending.clockInTime);
    const outM = timeToMins(pending.clockOutTime);
    if (inM == null || outM == null) {
      alertMsg('出勤時刻または退勤時刻が不正です');
      return;
    }
    if (outM === inM) {
      alertMsg('出勤時刻と退勤時刻が同じです');
      return;
    }

    persistPending(pending);
    showReconcileUI({ forceSheet: !collectUserWorkIntervals(user, workDateYmd).length });
  };

  window.getUserTodayWorkRecordsCount = function (userName) {
    const user = userName || (typeof currentUser !== 'undefined' ? currentUser : '') || localStorage.getItem('passionMapUserName') || '';
    const normUser = String(user || '').replace(/\s+/g, '');
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const todayStr = `${y}-${m}-${d}`;

    function normDate(str) {
      if (!str) return '';
      if (typeof window.normalizeDateStr === 'function') return window.normalizeDateStr(str);
      const bits = String(str).split(/[\/\-.]/);
      if (bits.length === 3) {
        return `${bits[0]}-${bits[1].padStart(2, '0')}-${bits[2].padStart(2, '0')}`;
      }
      return String(str);
    }

    let count = 0;
    const seenIds = new Set();
    const polys = (typeof loadedPolygons !== 'undefined' && loadedPolygons) ? loadedPolygons : (window.loadedPolygons || {});

    for (const pid in polys) {
      const p = polys[pid];
      if (p && p.photos && Array.isArray(p.photos)) {
        p.photos.forEach((ph) => {
          if (!ph) return;
          const recId = ph.id || (ph.data && ph.data.recordId);
          if (recId && seenIds.has(recId)) return;
          if (recId) seenIds.add(recId);

          const isWorkRecord = ph.type === 'work' || (ph.data && ph.data.workName);
          if (isWorkRecord && ph.data) {
            const phAuthor = String(ph.author || '').replace(/\s+/g, '');
            const isAuthorMatch =
              !normUser ||
              !phAuthor ||
              phAuthor === normUser ||
              normUser.includes(phAuthor) ||
              phAuthor.includes(normUser) ||
              normUser === 'システム';

            if (isAuthorMatch) {
              const phWorkDate = normDate(ph.data.workDate);
              const phDate = normDate(ph.date);
              if (phWorkDate === todayStr || phDate === todayStr) {
                count++;
              }
            }
          }
        });
      }
    }
    return count;
  };

  window.cancelClockIn = async function () {
    const user = (typeof currentUser !== 'undefined' && currentUser) || localStorage.getItem('passionMapUserName') || '';
    const workRecordCount = window.getUserTodayWorkRecordsCount(user);
    const targetYmd = getActiveClockInDateYmd() || toYmd(new Date());
    const recordNotice = workRecordCount > 0
      ? `当日の作業記録（${workRecordCount}件）も削除されます。`
      : '当日の作業記録も削除されます。';
    const confirmed = await confirmMsg(
      `間違えて登録した出勤を取り消すと、${recordNotice}\nこの操作は元に戻せません。\n取り消しますか？`
    );
    if (!confirmed) return;

    const cancelButtons = Array.from(document.querySelectorAll('button[onclick="cancelClockIn()"]'));
    cancelButtons.forEach((button) => {
      button.disabled = true;
      button.dataset.originalText = button.textContent;
      button.textContent = '作業記録を削除・取消中…';
      button.style.opacity = '0.65';
    });

    let result;
    try {
      result = await callGAS('cancelClockInAndDeleteTodayWorkRecords', {
        userName: user,
        dateYmd: targetYmd,
        time: Date.now()
      });
      if (!result || result.success !== true) {
        throw new Error((result && result.message) || '取消処理に失敗しました');
      }
    } catch (e) {
      cancelButtons.forEach((button) => {
        button.disabled = false;
        button.textContent = button.dataset.originalText || '間違えて出勤したので取り消す';
        button.style.opacity = '1';
      });
      alertMsg(`出勤取消処理を完了できませんでした。\n通信状況を確認して、出退勤画面を開き直してください。\n${e.message || e}`);
      return;
    }

    // サーバーで削除済みの当日作業記録を、表示中データからも除去する。
    const deletedIds = new Set((result.deletedRecordIds || []).map((id) => String(id)));
    const normUser = String(user || '').replace(/\s+/g, '');
    const normalizeDate = (value) => {
      if (typeof window.normalizeDateStr === 'function') return window.normalizeDateStr(value);
      return String(value || '').replace(/\//g, '-').slice(0, 10);
    };
    const polygons = (typeof loadedPolygons !== 'undefined' && loadedPolygons)
      ? loadedPolygons
      : (window.loadedPolygons || {});
    Object.keys(polygons).forEach((polyId) => {
      const polygon = polygons[polyId];
      if (!polygon || !Array.isArray(polygon.photos)) return;
      polygon.photos = polygon.photos.filter((item) => {
        if (!item) return true;
        const recordId = String(item.id || item.url || '');
        if (recordId && deletedIds.has(recordId)) return false;
        const isWork = item.type === 'work' || item.type === '作業' || !!(item.data && item.data.workName);
        const itemUser = String(item.author || '').replace(/\s+/g, '');
        const itemYmd = normalizeDate((item.data && item.data.workDate) || item.date);
        return !(isWork && itemUser === normUser && itemYmd === targetYmd);
      });
    });
    localStorage.removeItem('passionMapInitData');
    if (typeof window.getWorkTimeHintsCacheKey === 'function') {
      localStorage.removeItem(window.getWorkTimeHintsCacheKey());
    }

    hideClockModal();
    clearPending();
    localStorage.removeItem('passionMapClockIn');
    localStorage.removeItem('passionMapClockInToday');
    applyGpsAfterClockOut_(0);
    clearLunchBreak();
    window._forgotClockOutPromptedOnce = false;
    if (window.clockInMarker) {
      window.clockInMarker.setMap(null);
      window.clockInMarker = null;
    }
    if (typeof window.syncTrackingUI === 'function') window.syncTrackingUI();
    else refreshTrackingModeUI();
    alertMsg(`出勤を取り消しました。\n当日の作業記録を${result.deletedCount || 0}件削除しました。`);
  };

  window.confirmClockIn = function () {
    const dateInput = document.getElementById('clockInDate') ? document.getElementById('clockInDate').value : '';
    const timeInput = document.getElementById('clockInTime') ? document.getElementById('clockInTime').value : '';
    if (!dateInput || !timeInput) {
      alertMsg('日付と時間を入力してください');
      return;
    }
    const confBtn = document.getElementById('confirmClockInBtn');
    if (confBtn) {
      confBtn.disabled = true;
      confBtn.textContent = '出勤中…';
    }
    hideClockModal();
    if (!navigator.geolocation) return;
    rememberClockInTime(timeInput);

    const clockAt = parseClockDateTime(dateInput, timeInput);
    const timeStr = timeInput;
    const dateStr = clockAt.toLocaleDateString();
    const dateYmd = normalizeDateKey(dateInput) || toYmd(clockAt);

    clearLunchBreak();
    voidFutureClockOut_();
    clearLastClockOutSnapshot();
    window._cancelableClockOutFromServer = null;
    const clockInState = { lat: '', lng: '', time: timeStr, active: true, dateYmd: dateYmd, dateLocale: dateStr };
    const clockInTodayState = { lat: '', lng: '', time: timeStr, date: dateStr, dateYmd: dateYmd };
    localStorage.setItem('passionMapClockIn', JSON.stringify(clockInState));
    localStorage.setItem('passionMapClockInToday', JSON.stringify(clockInTodayState));
    if (typeof window.syncTrackingUI === 'function') window.syncTrackingUI();
    if (typeof window.refreshTrackingModeUI === 'function') refreshTrackingModeUI();
    try { startNativeBgTracking_({ promptPermission: true }); } catch (eBg) {}
    try { startMovementTracking_(); } catch (eTrack) {}

    const user = getCurrentUserName();
    let gasSent = false;
    const sendGas_ = (lat, lng) => {
      if (gasSent || !user || typeof callGAS !== 'function') return;
      gasSent = true;
      callGAS('saveTrackingData', {
        userName: user,
        lat: lat,
        lng: lng,
        type: '出勤',
        time: clockAt.getTime(),
        dateYmd: dateYmd,
        timeHm: timeStr,
        clockInDateYmd: dateYmd,
        clockInTime: timeStr
      }).catch((e) => console.warn(e));
    };
    const applyCoords_ = (lat, lng) => {
      clockInState.lat = lat;
      clockInState.lng = lng;
      clockInTodayState.lat = lat;
      clockInTodayState.lng = lng;
      localStorage.setItem('passionMapClockIn', JSON.stringify(clockInState));
      localStorage.setItem('passionMapClockInToday', JSON.stringify(clockInTodayState));
      if (typeof window.syncTrackingUI === 'function') window.syncTrackingUI();
    };

    // 地図の現在地があれば即送信（体感を速く）
    const quick = getQuickLatLng_();
    if (quick) {
      applyCoords_(quick.lat, quick.lng);
      sendGas_(quick.lat, quick.lng);
    }

    getPositionRobust()
      .then((p) => {
        const lat = p.coords.latitude;
        const lng = p.coords.longitude;
        applyCoords_(lat, lng);
        sendGas_(lat, lng);
      })
      .catch((err) => {
        console.warn('GPSエラー', err);
        if (!gasSent) {
          alertMsg('GPSの取得に失敗しましたが、出勤時間は記録しました。' + gpsFailHint(err));
          sendGas_('', '');
        }
      });

    // 👕 出勤完了後に本日の予想気温に応じた服装表示を表示！
    setTimeout(() => {
      if (typeof window.showClothingAdviceModal === 'function') {
        window.showClothingAdviceModal();
      }
    }, 300);
  };

  function toggleLunchFields() {
    const en = document.getElementById('clockLunchEnabled');
    const box = document.getElementById('clockLunchFields');
    if (en && box) box.style.opacity = en.checked ? '1' : '0.45';
  }
  window._toggleClockLunchFields = toggleLunchFields;

  function buildLunchShortcutsHtml() {
    let h = `<div style="margin-top:10px; border-top:1px dashed #ffe082; padding-top:8px;">`;
    h += `<div style="font-size:11px; color:#e65100; font-weight:bold; margin-bottom:6px;">⚡ ワンタップで自動入力</div>`;
    h += `<button type="button" onclick="setLunchFromLastWorkToNow()" style="width:100%; background:#FF9800; color:#fff; border:none; padding:9px 8px; border-radius:6px; font-weight:bold; font-size:12px; cursor:pointer; box-shadow:0 1px 3px rgba(255,152,0,0.3); margin-bottom:6px;">✨ 前作業終了 〜 いまの時間にセット</button>`;
    h += `<div style="display:grid; grid-template-columns: 1fr 1fr; gap:6px;">`;
    h += `<button type="button" onclick="setLunchFromWorkGaps()" style="background:#E3F2FD; color:#1565C0; border:1px solid #90CAF9; padding:7px 4px; border-radius:6px; font-weight:bold; font-size:11px; cursor:pointer;">📋 作業間の空き時間</button>`;
    h += `<button type="button" onclick="setLunchStartToLastWorkEnd()" style="background:#E8F5E9; color:#2E7D32; border:1px solid #A5D6A7; padding:7px 4px; border-radius:6px; font-weight:bold; font-size:11px; cursor:pointer;">▶️ 開始=前作業終了</button>`;
    h += `</div>`;
    h += `</div>`;
    return h;
  }

  /** 昼休憩登録モーダル（出勤後・退勤前） */
  function openLunchBreakModal() {
    const pref = loadBreakDefaults();
    const clockInTime = getClockInTimeStr();
    const workDate = getActiveClockInDateYmd();
    const existing = loadLunchBreak(workDate);
    const user =
      (typeof currentUser !== 'undefined' && currentUser) ||
      localStorage.getItem('passionMapUserName') ||
      getCurrentUserName() ||
      '';
    const gapSug = suggestLunchFromWorkGaps(user, workDate);

    // 既存登録がなければ、作業の間時間 → 初期値 → 12:00-13:00
    let startVal = (existing && existing.enabled && existing.start) || '';
    let endVal = (existing && existing.enabled && existing.end) || '';
    let autoHint = '';
    if (!startVal || !endVal) {
      if (gapSug) {
        startVal = gapSug.start;
        endVal = gapSug.end;
        autoHint = `作業記録の間時間から仮セット: ${gapSug.start}〜${gapSug.end}（${gapSug.reason}）`;
      } else {
        startVal = startVal || pref.lunchStart || '12:00';
        endVal = endVal || pref.lunchEnd || '13:00';
      }
    }
    startVal = normalizeTimeHm(startVal) || '12:00';
    endVal = normalizeTimeHm(endVal) || '13:00';

    let html = `<h3 style="margin-top:0; color:#E65100;">🍱 昼休憩登録</h3>`;
    html += `<div style="background:#e8f5e9; border:1px solid #a5d6a7; border-radius:8px; padding:10px 12px; margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">`;
    html += `  <div style="font-size:12px; color:#2e7d32; font-weight:bold;">出勤時間: <b>${clockInTime || '08:00'}</b> <span style="font-size:11px; font-weight:normal; color:#666;">(${workDate || ''})</span></div>`;
    html += `  <button type="button" onclick="if(window.openClockInModal) window.openClockInModal();" style="background:#2E7D32; color:#fff; border:none; border-radius:6px; padding:6px 12px; font-size:12px; font-weight:bold; cursor:pointer;">🔄 出勤処理に戻る</button>`;
    html += `</div>`;
    html += `<div style="background:#fff8e1; border:1px solid #ffe082; border-radius:10px; padding:12px; margin-bottom:12px; box-shadow:0 2px 6px rgba(0,0,0,0.04);">`;
    html += `<div style="font-weight:bold; color:#e65100; font-size:13px; margin-bottom:4px; display:flex; align-items:center; justify-content:space-between;">`;
    html += `<span>🍱 昼休憩の時間設定</span>`;
    html += `<span style="font-size:10px; color:#888; font-weight:normal;">※終了が次作業の開始になります</span>`;
    html += `</div>`;
    html += `<div id="clockLunchFields" style="display:flex; gap:8px; align-items:center; margin-top:8px;">`;
    html += `<input type="hidden" id="clockLunchEnabled" value="1">`;
    html += `<input type="text" id="clockLunchStart" class="form-input app-time-input" readonly inputmode="none" style="flex:1; margin:0; padding:10px 8px; text-align:center; font-weight:bold; font-size:16px; border:1px solid #ffb74d; border-radius:6px; background:#fff;" value="${startVal}" onclick="if(window.openAppTimePicker) openAppTimePicker('clockLunchStart', '昼休憩 開始')">`;
    html += `<span style="color:#e65100; font-weight:bold; font-size:16px;">〜</span>`;
    html += `<input type="text" id="clockLunchEnd" class="form-input app-time-input" readonly inputmode="none" style="flex:1; margin:0; padding:10px 8px; text-align:center; font-weight:bold; font-size:16px; border:1px solid #ffb74d; border-radius:6px; background:#fff;" value="${endVal}" onclick="if(window.openAppTimePicker) openAppTimePicker('clockLunchEnd', '昼休憩 終了')">`;
    html += `</div>`;
    html += `<div id="lunchGapHint" style="font-size:11px; color:${autoHint ? '#2E7D32' : '#795548'}; margin-top:8px; line-height:1.4; text-align:center; font-weight:bold;">${autoHint || '※枠をタップして時間を直接変更できます'}</div>`;
    html += buildLunchShortcutsHtml();
    html += `</div>`;
    html += `<div style="display:flex; flex-direction:column; gap:8px;">`;
    html += `  <button onclick="confirmLunchBreak()" style="background:#FF9800; color:white; width:100%; padding:12px; border-radius:6px; border:none; font-weight:bold; font-size:14px; cursor:pointer; box-shadow:0 2px 4px rgba(255,152,0,0.3);">昼休憩を登録する</button>`;
    html += `  <button onclick="skipLunchBreak()" style="background:#fff; color:#555; width:100%; padding:10px; border-radius:6px; border:1px solid #bbb; font-weight:bold; font-size:13px; cursor:pointer;">昼休憩なし（退勤へ進む）</button>`;
    html += `  <div style="display:flex; gap:8px; margin-top:4px;">`;
    html += `    <button onclick="cancelClockIn()" style="background:#FFEEEF; color:#C62828; border:1px solid #FFCDD2; flex:1; padding:8px; border-radius:6px; font-weight:bold; font-size:11px; cursor:pointer;">間違えて出勤したので取り消す</button>`;
    html += `    <button onclick="document.getElementById('modal').style.display='none'" style="background:#eee; color:#333; width:80px; padding:8px; border-radius:6px; border:none; font-weight:bold; font-size:12px; cursor:pointer;">閉じる</button>`;
    html += `  </div>`;
    html += `</div>`;
    showClockModal(html);
  }
  window.openLunchBreakModal = openLunchBreakModal;

  function finishLunchRegistration(lunchData) {
    saveLunchBreak(lunchData);
    const pref = loadBreakDefaults();
    saveBreakDefaults({
      lunchEnabled: !!lunchData.enabled,
      lunchStart: lunchData.start || pref.lunchStart || '12:00',
      lunchEnd: lunchData.end || pref.lunchEnd || '13:00',
      midBreakMins: pref.midBreakMins || 0
    });

    const pending = loadPending();
    if (pending) {
      pending.lunchEnabled = !!lunchData.enabled;
      pending.lunchStart = lunchData.enabled ? (lunchData.start || '12:00') : '';
      pending.lunchEnd = lunchData.enabled ? (lunchData.end || '13:00') : '';
      persistPending(pending);
    }

    if (typeof window.syncTrackingUI === 'function') window.syncTrackingUI();
    else refreshTrackingModeUI();

    const user = getCurrentUserName();
    // 昼休憩は出退勤シートの「昼休憩開始/終了」行、昼なしは「昼休憩なし」行へ
    if (user && typeof callGAS === 'function') {
      callGAS('saveLunchBreakRecord', {
        userName: user,
        workDate: lunchData.dateYmd || getActiveClockInDateYmd(),
        startTime: lunchData.enabled ? (lunchData.start || '') : '',
        endTime: lunchData.enabled ? (lunchData.end || '') : '',
        noLunch: !lunchData.enabled
      }).catch((e) => console.warn('昼休憩記録送信エラー', e));
    }
    if (window._isModifyingLunchFromClockOut) {
      window._isModifyingLunchFromClockOut = false;
      setTimeout(() => {
        openClockOutModal();
      }, 50);
    } else {
      hideClockModal();
    }
  }

  window.confirmLunchBreak = function () {
    syncClockInTimeFromModalIfChanged();
    const start = document.getElementById('clockLunchStart') ? document.getElementById('clockLunchStart').value : '';
    const end = document.getElementById('clockLunchEnd') ? document.getElementById('clockLunchEnd').value : '';
    const ls = timeToMins(start);
    const le = timeToMins(end);
    if (ls == null || le == null || le === ls) {
      alertMsg('昼休憩の開始・終了時刻を正しく入力してください');
      return;
    }
    finishLunchRegistration({
      registered: true,
      enabled: true,
      dateYmd: getActiveClockInDateYmd(),
      start: start,
      end: end
    });
    alertMsg(`昼休憩を登録しました（${start}〜${end}）。\n次の作業開始時間は ${end} になります。`);
  };

  window.registerLunchBreakDirect_ = function (start, end, dateYmd) {
    const ls = timeToMins(start);
    const le = timeToMins(end);
    if (ls == null || le == null || le === ls) {
      throw new Error('昼休憩の開始・終了時刻を正しく入力してください');
    }
    finishLunchRegistration({
      registered: true,
      enabled: true,
      dateYmd: dateYmd || getActiveClockInDateYmd(),
      start: start,
      end: end
    });
    return { start: start, end: end };
  };

  window.skipLunchBreak = function () {
    syncClockInTimeFromModalIfChanged();
    finishLunchRegistration({
      registered: true,
      enabled: false,
      dateYmd: getActiveClockInDateYmd(),
      start: '',
      end: ''
    });
    alertMsg('昼休憩なしで登録しました。退勤処理へ進めます。');
  };

  function getClockOutTruckOptions_(vd) {
    if (!vd) return [];
    const trucks = vd.listVehicles({ keiTruckOnly: true });
    return trucks.length ? trucks : vd.listVehicles({ sortKeiTruckFirst: true });
  }

  function renderClockOutTruckOptionsHtml_(vd, selectedId) {
    const list = getClockOutTruckOptions_(vd);
    const normSel = vd.normalizeVehicleId(selectedId);
    const esc = vd.escHtml;
    let html = '<option value="">軽トラを選択...</option>';
    list.forEach((v) => {
      const vid = vd.normalizeVehicleId(v.id);
      const label = vd.formatVehicleLabel(v);
      const vType = String(v.vehicleType || v.type || '軽トラ').trim();
      const plate = String(v.plateNumber || v.vehicleNumber || '').trim();
      html += `<option value="${esc(vid)}" data-name="${esc(label)}" data-vehicle-type="${esc(vType)}" data-plate="${esc(plate)}" ${vid === normSel ? 'selected' : ''}>${esc(label)}</option>`;
    });
    return html;
  }

  function refreshClockOutNextDayTruckConflict_() {
    const box = document.getElementById('clockOutNextDayTruckConflict');
    const vd = window.VehicleDispatch;
    if (!box || !vd) return;
    const cb = document.getElementById('clockOutNextDayTruckEnabled');
    const sel = document.getElementById('clockOutNextDayTruckVehicle');
    const dateEl = document.getElementById('clockOutNextDayTruckDate');
    if (!cb || !cb.checked || !sel || !sel.value || !dateEl || !dateEl.value) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }
    const vid = vd.normalizeVehicleId(sel.value);
    const dateYmd = vd.normYmd(dateEl.value);
    const me = vd.normUserKey(getCurrentUserName());
    const others = vd.getReservationsForDate(dateYmd).filter((r) => {
      return vd.normalizeVehicleId(r.vehicleId) === vid && vd.normUserKey(r.userName) !== me;
    });
    if (!others.length) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }
    const esc = vd.escHtml;
    box.innerHTML = `⚠️ ${esc(vd.formatMdJa(dateYmd))} に他の人の利用希望があります: ` +
      others.map((r) => `${esc(r.userName || '他スタッフ')}${r.note ? '（' + esc(r.note) + '）' : ''}`).join('、');
    box.style.display = 'block';
  }

  window.toggleClockOutNextDayTruckFields_ = function () {
    const cb = document.getElementById('clockOutNextDayTruckEnabled');
    const fields = document.getElementById('clockOutNextDayTruckFields');
    window._clockOutNextDayTruckTouched = true;
    if (cb && fields) {
      fields.style.display = cb.checked ? 'block' : 'none';
    }
    refreshClockOutNextDayTruckConflict_();
  };

  window.onClockOutNextDayTruckInputChange_ = function () {
    window._clockOutNextDayTruckTouched = true;
    refreshClockOutNextDayTruckConflict_();
  };

  function readClockOutNextDayTruckFromDom_() {
    const vd = window.VehicleDispatch;
    const cb = document.getElementById('clockOutNextDayTruckEnabled');
    if (!vd || !cb) return null;
    const sel = document.getElementById('clockOutNextDayTruckVehicle');
    const dateEl = document.getElementById('clockOutNextDayTruckDate');
    const noteEl = document.getElementById('clockOutNextDayTruckNote');
    const opt = sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
    const vehicleId = vd.normalizeVehicleId(sel ? sel.value : '');
    return {
      enabled: !!cb.checked,
      vehicleId: vehicleId,
      vehicleName: opt ? String(opt.getAttribute('data-name') || opt.textContent || vehicleId).trim() : vehicleId,
      vehicleType: opt ? String(opt.getAttribute('data-vehicle-type') || '軽トラ').trim() : '軽トラ',
      plateNumber: opt ? String(opt.getAttribute('data-plate') || '').trim() : '',
      dateYmd: vd.normYmd(dateEl ? dateEl.value : '') || vd.tomorrowYmd(),
      note: String(noteEl ? noteEl.value : '').trim(),
      existingReservationId: String(cb.getAttribute('data-existing-id') || '').trim(),
      wasReserved: cb.getAttribute('data-was-reserved') === '1'
    };
  }

  function buildClockOutNextDayTruckHtml_(user, workDateYmd, pending) {
    const vd = window.VehicleDispatch;
    if (!vd) return '';
    const esc = vd.escHtml;
    const baseYmd = vd.normYmd(workDateYmd) || vd.todayYmd();
    const defaultNextYmd = vd.addDaysYmd(baseYmd, 1);
    const pTruck = (pending && pending.nextDayTruck) || null;
    const myRes = vd.findMyReservationForDate(user, (pTruck && pTruck.dateYmd) || defaultNextYmd);
    const todayUsed = vd.collectTodayUsedVehiclesForUser(user, baseYmd);
    const todayTruck = todayUsed.find((v) => vd.isKeiTruck(v)) || todayUsed[0] || null;
    const allOpts = getClockOutTruckOptions_(vd);

    const enabled = pTruck ? !!pTruck.enabled : !!myRes;
    const targetDate = (pTruck && pTruck.dateYmd) || (myRes && myRes.dateYmd) || defaultNextYmd;
    const targetVehId = (pTruck && pTruck.vehicleId) ||
      (myRes && myRes.vehicleId) ||
      (todayTruck && todayTruck.id) ||
      (allOpts[0] && allOpts[0].id) ||
      '';
    const targetNote = (pTruck && pTruck.note != null) ? pTruck.note : ((myRes && myRes.note) || '');
    const existingId = (pTruck && pTruck.existingReservationId) || (myRes && myRes.id) || '';
    const wasReserved = pTruck ? !!pTruck.wasReserved : !!myRes;
    const todayHint = todayTruck
      ? `<div style="font-size:11px; color:#00695C; margin-bottom:6px;">💡 本日の作業記録で使用した車両: <b>${esc(vd.formatVehicleLabel(todayTruck))}</b></div>`
      : '';

    return `
      <div id="clockOutNextDayTruckBox" style="background:#FFF8E1; border:1px solid #FFCC80; border-radius:8px; padding:12px; margin-bottom:12px;">
        <label style="display:flex; align-items:center; gap:8px; font-weight:bold; color:#E65100; cursor:pointer; font-size:14px;">
          <input type="checkbox" id="clockOutNextDayTruckEnabled" data-existing-id="${esc(existingId)}" data-was-reserved="${wasReserved ? '1' : '0'}" ${enabled ? 'checked' : ''} onchange="toggleClockOutNextDayTruckFields_()" style="width:18px; height:18px; flex-shrink:0;">
          <span>🛻 次の日も軽トラを使う（任意）</span>
        </label>
        <div style="font-size:11px; color:#6D4C41; margin:4px 0 0 26px; line-height:1.4;">チェックすると、翌日の予定を立てる画面に利用希望が表示されます。</div>
        <div id="clockOutNextDayTruckFields" style="display:${enabled ? 'block' : 'none'}; margin-top:10px; padding-top:8px; border-top:1px dashed #FFB74D;">
          ${todayHint}
          <label style="display:block; font-size:11px; color:#5D4037; font-weight:bold; margin-bottom:4px;">使用する軽トラ</label>
          <select id="clockOutNextDayTruckVehicle" class="form-input" onchange="onClockOutNextDayTruckInputChange_()" style="width:100%; box-sizing:border-box; padding:9px 10px; margin:0 0 8px; font-size:14px; border:1px solid #FFB74D; border-radius:6px; background:#fff;">
            ${renderClockOutTruckOptionsHtml_(vd, targetVehId)}
          </select>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <div style="flex:0 0 150px;">
              <label style="display:block; font-size:11px; color:#5D4037; font-weight:bold; margin-bottom:3px;">使用予定日</label>
              <input type="date" id="clockOutNextDayTruckDate" class="form-input" value="${esc(targetDate)}" onchange="onClockOutNextDayTruckInputChange_()" style="width:100%; box-sizing:border-box; padding:8px; margin:0; font-size:14px; font-weight:bold; border:1px solid #FFB74D; border-radius:6px; background:#fff;">
            </div>
            <div style="flex:1; min-width:150px;">
              <label style="display:block; font-size:11px; color:#5D4037; font-weight:bold; margin-bottom:3px;">用途メモ（任意）</label>
              <input type="text" id="clockOutNextDayTruckNote" class="form-input" value="${esc(targetNote)}" placeholder="例: 朝イチ収穫・資材運搬" oninput="onClockOutNextDayTruckInputChange_()" style="width:100%; box-sizing:border-box; padding:8px; margin:0; font-size:14px; border:1px solid #FFB74D; border-radius:6px; background:#fff;">
            </div>
          </div>
          <div id="clockOutNextDayTruckConflict" style="display:none; margin-top:8px; font-size:11px; color:#C62828; background:#FFEBEE; border:1px solid #EF9A9A; border-radius:6px; padding:6px 8px; line-height:1.4;"></div>
        </div>
      </div>
    `;
  }

  function hydrateClockOutNextDayTruck_(user, workDateYmd, pending) {
    const vd = window.VehicleDispatch;
    if (!vd) return;
    window._clockOutNextDayTruckTouched = false;
    refreshClockOutNextDayTruckConflict_();
    const pTruck = (pending && pending.nextDayTruck) || null;
    const baseYmd = vd.normYmd(workDateYmd) || vd.todayYmd();
    const defaultNextYmd = vd.addDaysYmd(baseYmd, 1);

    Promise.all([
      vd.ensureVehiclesLoaded().catch(() => []),
      vd.loadReservations().catch(() => [])
    ]).then(() => {
      const sel = document.getElementById('clockOutNextDayTruckVehicle');
      const cb = document.getElementById('clockOutNextDayTruckEnabled');
      const dateEl = document.getElementById('clockOutNextDayTruckDate');
      const noteEl = document.getElementById('clockOutNextDayTruckNote');
      const fields = document.getElementById('clockOutNextDayTruckFields');
      if (!sel || !cb) return;
      const myRes = vd.findMyReservationForDate(user, (dateEl && dateEl.value) || defaultNextYmd);
      const todayUsed = vd.collectTodayUsedVehiclesForUser(user, baseYmd);
      const todayTruck = todayUsed.find((v) => vd.isKeiTruck(v)) || todayUsed[0] || null;
      const allOpts = getClockOutTruckOptions_(vd);

      let chosenId = sel.value;
      if (!window._clockOutNextDayTruckTouched && !pTruck) {
        if (myRes) {
          cb.checked = true;
          cb.setAttribute('data-existing-id', String(myRes.id || ''));
          cb.setAttribute('data-was-reserved', '1');
          if (fields) fields.style.display = 'block';
          if (noteEl && !noteEl.value && myRes.note) noteEl.value = myRes.note;
          chosenId = myRes.vehicleId || chosenId;
        } else if (!chosenId) {
          chosenId = (todayTruck && todayTruck.id) || (allOpts[0] && allOpts[0].id) || '';
        }
      }
      sel.innerHTML = renderClockOutTruckOptionsHtml_(vd, chosenId);
      refreshClockOutNextDayTruckConflict_();
    });
  }

  /** 退勤モーダルを開く（通常／退勤忘れ共通） */
  function openClockOutModal(options) {
    options = options || {};
    const forgotInfo = options.forgotInfo || getForgotClockOutInfo();
    const isForgot = !!forgotInfo;
    const dt = defaultDateTime();
    const pref = loadBreakDefaults();
    const pending = loadPending();
    const clockInTime = (forgotInfo && forgotInfo.clockInTime) || (pending && pending.clockInTime) || getClockInTimeStr();
    const outDate = options.forceDateYmd || (pending && pending.clockOutDate) || (isForgot ? forgotInfo.clockInDateYmd : dt.date);
    const workDateForLunch = isForgot ? forgotInfo.clockInDateYmd : (pending && pending.clockInDateYmd) || getActiveClockInDateYmd();
    const lunchReg = loadLunchBreak(workDateForLunch);
    const lunchLocked = !isForgot && lunchReg && lunchReg.registered === true;

    const user =
      (typeof currentUser !== 'undefined' && currentUser) ||
      localStorage.getItem('passionMapUserName') ||
      '';
    const workDateForRecords = normalizeDateKey(workDateForLunch || outDate) || outDate;
    const lastWorkEnd = getLastWorkEndTime(user, workDateForRecords) || (typeof window.getLatestEndTimeForDate === 'function' ? (window.getLatestEndTimeForDate(workDateForRecords) || '') : '');

    let outTime = options.defaultTime || '';
    if (!outTime && pending && pending.clockOutTime) {
      outTime = pending.clockOutTime;
    }
    // 🌟 実際の作業記録の最遅終了時間(lastWorkEnd)が存在し、それが古い outTime より遅い場合は自動最新化！
    if (lastWorkEnd) {
      const isLater = (typeof window.isTimeHmLater === 'function')
        ? window.isTimeHmLater(lastWorkEnd, outTime)
        : (lastWorkEnd > outTime);
      if (!outTime || isLater) {
        outTime = lastWorkEnd;
      }
    }
    if (!outTime) {
      if (isForgot) {
        outTime = clockInTime;
      } else {
        outTime = dt.time;
      }
    }

    let html = `<h3 style="margin-top:0; color:#4CAF50;">🏃‍♂️ 退勤処理</h3>`;
    if (isForgot) {
      html += `<div style="background:#fff3e0; color:#e65100; padding:10px 12px; border-radius:8px; font-size:13px; line-height:1.5; margin-bottom:12px; border:1px solid #ffe0b2;">`;
      html += `<b>前日の退勤が未登録です</b><br>出勤日（${forgotInfo.clockInDateYmd}）の退勤時刻を登録してください。`;
      html += `</div>`;
    }
    html += buildClockInEditHtml(clockInTime, workDateForLunch || outDate);
    html += `<label class="form-label" style="display:block; margin-bottom:5px;">退勤日</label>`;
    html += `<input type="date" id="clockOutDate" class="form-input" style="width:100%; box-sizing:border-box; padding:10px; font-size:16px; margin-bottom:10px;" value="${outDate}" onchange="if(window.refreshClockOutBreakSummary) refreshClockOutBreakSummary()">`;
    html += `<label class="form-label" style="display:block; margin-bottom:5px;">退勤時間</label>`;
    html += `<input type="text" id="clockOutTime" class="form-input app-time-input" readonly inputmode="none" style="width:100%; box-sizing:border-box; padding:10px; font-size:16px; margin-bottom:8px;" value="${outTime}" onclick="if(window.openAppTimePicker) openAppTimePicker('clockOutTime', '退勤時間')">`;
    html += `<button type="button" onclick="setClockOutToLastWorkEnd()" style="width:100%; background:#E3F2FD; color:#1565C0; border:1px solid #1565C0; padding:10px; border-radius:6px; font-weight:bold; font-size:13px; cursor:pointer; margin-bottom:12px;">⏱️ 最後の作業記録の終了時間に合わせる</button>`;

    html += `<div style="background:#f9fbe7; border:1px solid #e6ee9c; border-radius:8px; padding:12px; margin-bottom:12px;">`;
    if (lunchLocked) {
      const lOn = (lunchReg && lunchReg.registered) ? !!lunchReg.enabled : ((pending && pending.lunchEnabled != null) ? !!pending.lunchEnabled : true);
      const lS = normalizeTimeHm(
        (lunchReg && lunchReg.registered) ? (lunchReg.start || '12:00') : ((pending && pending.lunchStart) || pref.lunchStart || '12:00')
      ) || '12:00';
      const lE = normalizeTimeHm(
        (lunchReg && lunchReg.registered) ? (lunchReg.end || '13:00') : ((pending && pending.lunchEnd) || pref.lunchEnd || '13:00')
      ) || '13:00';
      if (lOn) {
        html += `<div style="font-weight:bold; color:#558b2f; margin-bottom:6px;">🍱 昼休憩（登録済）</div>`;
        html += `<div style="font-size:14px; margin-bottom:8px;"><b>${lS} 〜 ${lE}</b></div>`;
        html += `<input type="hidden" id="clockLunchEnabled" value="1">`;
        html += `<input type="hidden" id="clockLunchStart" value="${String(lS).replace(/"/g, '&quot;')}">`;
        html += `<input type="hidden" id="clockLunchEnd" value="${String(lE).replace(/"/g, '&quot;')}">`;
      } else {
        html += `<div style="font-weight:bold; color:#888; margin-bottom:6px;">🍱 昼休憩：なし（登録済）</div>`;
        html += `<input type="hidden" id="clockLunchEnabled" value="">`;
        html += `<input type="hidden" id="clockLunchStart" value="">`;
        html += `<input type="hidden" id="clockLunchEnd" value="">`;
      }
      html += `<button type="button" onclick="window._isModifyingLunchFromClockOut=true; openLunchBreakModal();" style="width:100%; background:#fff; color:#E65100; border:1px solid #FF9800; padding:8px; border-radius:6px; font-weight:bold; font-size:12px; cursor:pointer; margin-bottom:8px;">昼休憩を変更する</button>`;
    } else {
      const gapSugClock = suggestLunchFromWorkGaps(user, workDateForLunch || outDate);
      // 作業間に昼の空きが無い（ぶっ通し）→ 昼休憩チェックは初期OFF
      const straightThrough = !gapSugClock;
      const lunchOn = (lunchReg && lunchReg.registered)
        ? !!lunchReg.enabled
        : ((pending && pending.lunchEnabled != null)
          ? !!pending.lunchEnabled
          : (straightThrough ? false : !!pref.lunchEnabled));
      let ls = (lunchReg && lunchReg.registered && lunchReg.start)
        ? lunchReg.start
        : ((pending && pending.lunchStart) || (lunchReg && lunchReg.start) || '');
      let le = (lunchReg && lunchReg.registered && lunchReg.end)
        ? lunchReg.end
        : ((pending && pending.lunchEnd) || (lunchReg && lunchReg.end) || '');
      if (!ls || !le) {
        if (gapSugClock) {
          ls = ls || gapSugClock.start;
          le = le || gapSugClock.end;
        } else {
          ls = ls || pref.lunchStart || '12:00';
          le = le || pref.lunchEnd || '13:00';
        }
      }
      ls = normalizeTimeHm(ls) || '12:00';
      le = normalizeTimeHm(le) || '13:00';
      html += `<label style="display:flex; align-items:center; gap:8px; font-weight:bold; color:#558b2f; margin-bottom:8px; cursor:pointer;">`;
      html += `<input type="checkbox" id="clockLunchEnabled" ${lunchOn ? 'checked' : ''} onchange="_toggleClockLunchFields()"> 昼休憩を入れる`;
      html += `</label>`;
      if (straightThrough && !lunchOn) {
        html += `<div style="font-size:11px; color:#e65100; margin:-2px 0 8px; line-height:1.4;">※作業記録が昼をまたいで連続しているため、昼休憩はオフにしています。必要ならチェックを入れてください。</div>`;
      }
      html += `<div id="clockLunchFields" style="display:flex; gap:8px; align-items:center; opacity:${lunchOn ? '1' : '0.45'}; margin-top:6px;">`;
      html += `<input type="text" id="clockLunchStart" class="form-input app-time-input" readonly inputmode="none" style="flex:1; margin:0; padding:10px 8px; text-align:center; font-weight:bold; font-size:16px; border:1px solid #c5e1a5; border-radius:6px; background:#fff;" value="${ls}" onclick="if(window.openAppTimePicker) openAppTimePicker('clockLunchStart', '昼休憩 開始')">`;
      html += `<span style="color:#558b2f; font-weight:bold; font-size:16px;">〜</span>`;
      html += `<input type="text" id="clockLunchEnd" class="form-input app-time-input" readonly inputmode="none" style="flex:1; margin:0; padding:10px 8px; text-align:center; font-weight:bold; font-size:16px; border:1px solid #c5e1a5; border-radius:6px; background:#fff;" value="${le}" onclick="if(window.openAppTimePicker) openAppTimePicker('clockLunchEnd', '昼休憩 終了')">`;
      html += `</div>`;
      html += `<div id="lunchGapHint" style="font-size:11px; color:${gapSugClock ? '#2E7D32' : '#795548'}; margin-top:6px; text-align:center; font-weight:bold;">${gapSugClock ? `間時間候補: ${gapSugClock.start}〜${gapSugClock.end}` : '※枠をタップして時間を直接変更できます'}</div>`;
      html += buildLunchShortcutsHtml();
    }
    const breakTotal = sumWorkRecordBreakMins(
      (typeof currentUser !== 'undefined' && currentUser) || localStorage.getItem('passionMapUserName') || '',
      workDateForLunch || outDate
    );
    html += `<input type="hidden" id="clockMidBreak" value="${breakTotal}">`;
    html += `<input type="hidden" id="clockExtraMidBreak" value="0">`;
    if (breakTotal > 0) {
      html += `<div style="margin-top:10px; font-size:12px; color:#666; background:#fff; border:1px solid #e0e0e0; border-radius:6px; padding:8px 10px;">作業中休憩（作業記録の合計）: <b style="color:#e65100;">${formatDuration(breakTotal)}</b><div style="font-size:11px; color:#888; margin-top:4px;">休憩は「☕ 休憩登録」から何度でも追加できます</div></div>`;
    } else {
      html += `<div style="margin-top:10px; font-size:11px; color:#888;">作業中の休憩は退勤ではなく「☕ 休憩登録」から何度でも登録してください</div>`;
    }
    html += `</div>`;
    html += buildClockOutNextDayTruckHtml_(user, workDateForLunch || outDate, pending);

    html += `<div style="display:flex; flex-direction:column; gap:8px; margin-top:8px;">`;
    html += `  <div style="display:flex; gap:8px;">`;
    html += `    <button onclick="confirmClockOut()" style="background:#4CAF50; color:white; flex:1; padding:12px; border-radius:6px; border:none; font-weight:bold; font-size:14px; cursor:pointer; box-shadow:0 2px 4px rgba(76,175,80,0.3);">次へ（時間確認）</button>`;
    if (!isForgot) {
      html += `    <button onclick="document.getElementById('modal').style.display='none'" style="background:#ccc; color:#333; width:90px; padding:12px; border-radius:6px; border:none; font-weight:bold; font-size:12px; cursor:pointer;">キャンセル</button>`;
    } else {
      html += `    <button onclick="document.getElementById('modal').style.display='none'" style="background:#ccc; color:#333; width:90px; padding:12px; border-radius:6px; border:none; font-weight:bold; font-size:12px; cursor:pointer;">後で</button>`;
    }
    html += `  </div>`;
    html += `  <button onclick="cancelClockIn()" style="background:#FFEEEF; color:#C62828; border:1px solid #FFCDD2; width:100%; padding:8px; border-radius:6px; font-weight:bold; font-size:11px; cursor:pointer;">間違えて出勤したので取り消す</button>`;
    html += `</div>`;
    showClockModal(html);
    const clockEls = ensureClockModal();
    clockEls.modal.style.justifyContent = 'stretch';
    clockEls.modal.style.alignItems = 'stretch';
    clockEls.modalBody.style.width = '100%';
    clockEls.modalBody.style.maxWidth = 'none';
    clockEls.modalBody.style.height = '100%';
    clockEls.modalBody.style.maxHeight = '100vh';
    clockEls.modalBody.style.borderRadius = '0';
    hydrateClockOutNextDayTruck_(user, workDateForLunch || outDate, pending);
    // 作業中休憩の入力UIは撤去済み（作業記録の合計のみ参照）

    // 退勤忘れ時: 地図データ未読込だと最終終了時間が取れないため、シート／読み込み後に再セット
    if (isForgot && !options.defaultTime) {
      const user = getCurrentUserName();
      const workDateYmd = forgotInfo.clockInDateYmd;
      const initialOutTime = outTime;
      let tries = 0;
      const applyLatest = () => {
        const input = document.getElementById('clockOutTime');
        if (!input) return false;
        if (input.value !== initialOutTime) return true;
        const latest = getLastWorkEndTime(user, workDateYmd);
        if (latest) {
          input.value = latest;
          if (typeof window.refreshClockOutBreakSummary === 'function') {
            window.refreshClockOutBreakSummary();
          }
          return true;
        }
        return false;
      };
      ensureSheetWorkIntervals_(user, workDateYmd, false).then(() => {
        applyLatest();
      });
      const refreshOutTime = () => {
        tries += 1;
        if (applyLatest()) return;
        if (tries < 8) setTimeout(refreshOutTime, 800);
      };
      setTimeout(refreshOutTime, 800);
    }
  }
  window.openClockOutModal = openClockOutModal;
  window.normalizeTimeHm = normalizeTimeHm;

  async function promptForgotClockOut(options) {
    options = options || {};
    const info = await resolveForgotClockOutInfo();
    if (!info) return false;
    if (window._forgotClockOutPromptOpen) return true;

    // 途中の整合確認が残っていればそちらを優先
    const pending = loadPending();
    if (pending && !options.forcePrompt) {
      showReconcileUI();
      return true;
    }

    // 同じセッションで既に確認済みなら、そのまま退勤UIを開く
    if (window._forgotClockOutPromptedOnce && !options.forcePrompt) {
      openClockOutModal({ forgotInfo: info });
      return true;
    }

    window._forgotClockOutPromptOpen = true;
    try {
      const msg =
        '前日の退勤がまだ確定されていません。\n出勤日（' +
        info.clockInDateYmd +
        '）の退勤を続けてください。\n※「勤務時間の確認」で「退勤を確定する」まで完了する必要があります。';
      const ok = await confirmMsg(msg);
      if (ok) {
        window._forgotClockOutPromptedOnce = true;
        openClockOutModal({ forgotInfo: info });
        return true;
      }
      return false;
    } finally {
      window._forgotClockOutPromptOpen = false;
    }
  }
  window.promptForgotClockOut = promptForgotClockOut;

  function scheduleForgotClockOutCheck() {
    if (window._forgotClockOutCheckScheduled) return;
    window._forgotClockOutCheckScheduled = true;

    const run = async (opts) => {
      opts = opts || {};
      if (!document.getElementById('btnTracking')) return;
      if (isSimpleClockButton_() && window._simpleClockManualAt && (Date.now() - window._simpleClockManualAt) < 15000) {
        return;
      }
      // ログイン画面表示中は待たない（トラッキングボタンがあるページ向け）
      const login = document.getElementById('loginScreen');
      const pgLogin = document.getElementById('pgLogin');
      const pgLoginOpen = !!(
        pgLogin && (
          pgLogin.classList.contains('is-open') ||
          document.documentElement.classList.contains('jg-no-session')
        )
      );
      if ((login && login.style.display !== 'none' && login.offsetParent !== null) || pgLoginOpen) {
        if (!opts.skipRetry) setTimeout(() => run(opts), 1500);
        return;
      }
      if (window._clockInStateSyncRunning) return;
      window._clockInStateSyncRunning = true;
      try {
        const info = await resolveForgotClockOutInfo();
        if (info && opts.promptForgot !== false && !isSimpleClockButton_()) {
          promptForgotClockOut({ openEvenIfCancel: true });
        }
      } finally {
        window._clockInStateSyncRunning = false;
      }
    };

    // UI・ログイン復元のあとで表示＆端末間同期
    setTimeout(() => run({ promptForgot: true }), 1200);

    // 他端末で出退勤したあと、この端末に戻ったときにボタンを合わせる
    if (!window._clockInStateSyncListenersBound) {
      window._clockInStateSyncListenersBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          run({ promptForgot: false, skipRetry: true });
        }
      });
      window.addEventListener('focus', () => {
        run({ promptForgot: false, skipRetry: true });
      });
      window.addEventListener('storage', (ev) => {
        if (ev && (ev.key === 'passionMapClockIn' || ev.key === 'passionMapClockInToday')) {
          if (isSimpleClockButton_() && typeof refreshTrackingModeUI === 'function') {
            refreshTrackingModeUI();
          }
        }
      });
      // 両端末を開いたままのとき用の軽いポーリング
      setInterval(() => {
        if (document.visibilityState === 'visible') {
          run({ promptForgot: false, skipRetry: true });
        }
      }, 45000);
    }
  }

  function ensureSimpleClockModal_() {
    let modal = document.getElementById('simpleClockTimeModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'simpleClockTimeModal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.style.cssText =
      'display:none;position:fixed;inset:0;z-index:11500;' +
      'background:rgba(15,23,42,0.58);justify-content:center;align-items:center;' +
      'padding:14px;box-sizing:border-box;color-scheme:light;';
    modal.innerHTML =
      '<div id="simpleClockTimeCard" style="background:#fff;color:#1e293b;width:min(96vw,400px);max-height:92dvh;overflow-y:auto;border-radius:14px;padding:16px;box-shadow:0 12px 32px rgba(0,0,0,0.32);box-sizing:border-box;color-scheme:light;" onclick="event.stopPropagation()"></div>';
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) window.closeSimpleClockModal_();
    });
    document.body.appendChild(modal);
    return modal;
  }

  window.closeSimpleClockModal_ = function () {
    const modal = document.getElementById('simpleClockTimeModal');
    if (modal) modal.style.display = 'none';
  };

  function flashSimpleClockTimeInput_() {
    const input = document.getElementById('simpleClockTime');
    if (!input) return;
    input.style.background = '#e8f5e9';
    setTimeout(function () {
      const cur = document.getElementById('simpleClockTime');
      if (cur) cur.style.background = '#fff';
    }, 320);
  }

  window.updateSimpleClockDiffHint_ = function () {
    const hintEl = document.getElementById('simpleClockDiffHint');
    const dateEl = document.getElementById('simpleClockDate');
    const timeEl = document.getElementById('simpleClockTime');
    if (!hintEl || !dateEl || !timeEl) return;
    const dStr = String(dateEl.value || '').trim();
    const tStr = String(timeEl.value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr) || !/^\d{2}:\d{2}$/.test(tStr)) {
      hintEl.textContent = '日付と時間を設定してください';
      hintEl.style.color = '#64748b';
      return;
    }
    const target = parseClockDateTime(dStr, tStr);
    const now = new Date();
    const targetMin = Math.floor(target.getTime() / 60000);
    const nowMin = Math.floor(now.getTime() / 60000);
    const diff = targetMin - nowMin;
    if (diff === 0) {
      hintEl.textContent = '現在時刻（いま）';
      hintEl.style.color = '#2e7d32';
      return;
    }
    const abs = Math.abs(diff);
    const days = Math.floor(abs / 1440);
    const hours = Math.floor((abs % 1440) / 60);
    const mins = abs % 60;
    const parts = [];
    if (days > 0) parts.push(days + '日');
    if (hours > 0) parts.push(hours + '時間');
    if (mins > 0 || parts.length === 0) parts.push(mins + '分');
    hintEl.textContent = '現在より ' + parts.join('') + (diff < 0 ? '前' : '後');
    hintEl.style.color = diff < 0 ? '#e65100' : '#1565c0';
  };

  window.adjustSimpleClockTime_ = function (deltaMinutes) {
    const dateEl = document.getElementById('simpleClockDate');
    const timeEl = document.getElementById('simpleClockTime');
    if (!dateEl || !timeEl) return;
    const now = new Date();
    let dStr = String(dateEl.value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) dStr = toYmd(now);
    let mins = timeToMins(String(timeEl.value || '').trim());
    if (mins == null) mins = now.getHours() * 60 + now.getMinutes();

    const [yy, mo, dd] = dStr.split('-').map(Number);
    const base = new Date(yy, mo - 1, dd, 0, 0, 0, 0);
    base.setMinutes(mins + parseInt(deltaMinutes, 10));

    dateEl.value = toYmd(base);
    timeEl.value = padHm_(base.getHours(), base.getMinutes());
    flashSimpleClockTimeInput_();
    window.updateSimpleClockDiffHint_();
  };

  window.snapSimpleClockTime_ = function (stepMinutes) {
    const dateEl = document.getElementById('simpleClockDate');
    const timeEl = document.getElementById('simpleClockTime');
    if (!dateEl || !timeEl) return;
    const step = parseInt(stepMinutes, 10) || 5;
    const now = new Date();
    let dStr = String(dateEl.value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) dStr = toYmd(now);
    let mins = timeToMins(String(timeEl.value || '').trim());
    if (mins == null) mins = now.getHours() * 60 + now.getMinutes();

    const snapped = Math.round(mins / step) * step;
    const [yy, mo, dd] = dStr.split('-').map(Number);
    const base = new Date(yy, mo - 1, dd, 0, 0, 0, 0);
    base.setMinutes(snapped);

    dateEl.value = toYmd(base);
    timeEl.value = padHm_(base.getHours(), base.getMinutes());
    flashSimpleClockTimeInput_();
    window.updateSimpleClockDiffHint_();
  };

  window.setSimpleClockTimeValue_ = function (hmOrNow) {
    const dateEl = document.getElementById('simpleClockDate');
    const timeEl = document.getElementById('simpleClockTime');
    if (!dateEl || !timeEl) return;
    if (hmOrNow === 'now') {
      const now = new Date();
      dateEl.value = toYmd(now);
      timeEl.value = padHm_(now.getHours(), now.getMinutes());
    } else if (/^\d{2}:\d{2}$/.test(String(hmOrNow || ''))) {
      timeEl.value = String(hmOrNow);
    } else {
      return;
    }
    flashSimpleClockTimeInput_();
    window.updateSimpleClockDiffHint_();
  };

  window.setSimpleClockDateValue_ = function (ymd) {
    const dateEl = document.getElementById('simpleClockDate');
    if (!dateEl || !/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ''))) return;
    dateEl.value = String(ymd);
    window.updateSimpleClockDiffHint_();
  };

  function openSimpleClockModal_(action) {
    const isIn = action !== 'out';
    const now = new Date();
    const todayStr = toYmd(now);
    const nowHm = padHm_(now.getHours(), now.getMinutes());
    const modal = ensureSimpleClockModal_();
    const card = document.getElementById('simpleClockTimeCard');
    if (!card) return;

    const accent = isIn ? '#2E7D32' : '#E65100';
    const title = isIn ? '🟢 出勤時刻を設定' : '🏠 退勤時刻を設定';
    const pickerTitle = isIn ? '出勤時刻' : '退勤時刻';
    const submitLabel = isIn ? '🟢 この時間で出勤する' : '⚪ この時間で退勤する';

    let refBarHtml = '';
    if (!isIn) {
      const inYmd = (typeof getActiveClockInDateYmd === 'function' ? getActiveClockInDateYmd() : '') || '';
      const inTime = (typeof getClockInTimeStr === 'function' ? getClockInTimeStr() : '') || '';
      if (inYmd || inTime) {
        const mdLabel = /^\d{4}-\d{2}-\d{2}$/.test(inYmd)
          ? (parseInt(inYmd.slice(5, 7), 10) + '/' + parseInt(inYmd.slice(8, 10), 10))
          : '';
        const matchBtn = (inYmd && /^\d{4}-\d{2}-\d{2}$/.test(inYmd) && inYmd < todayStr)
          ? '<button type="button" onclick="setSimpleClockDateValue_(\'' + inYmd + '\')" style="background:#fff;color:#e65100;border:1px solid #ffb74d;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:bold;cursor:pointer;white-space:nowrap;">出勤日(' + mdLabel + ')に合わせる</button>'
          : '';
        refBarHtml =
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;background:#e8f5e9;border:1px solid #a5d6a7;border-radius:8px;padding:8px 10px;margin-bottom:10px;">' +
            '<span style="font-size:12px;font-weight:bold;color:#1b5e20;">出勤中: ' +
              (inYmd ? inYmd + ' ' : '') + (inTime || '--:--') + '〜' +
            '</span>' +
            matchBtn +
          '</div>';
      }
    }

    const posBtn = 'background:#f1f8e9;color:#2e7d32;border:1px solid #a5d6a7;border-radius:8px;padding:8px 2px;font-weight:bold;font-size:11.5px;cursor:pointer;text-align:center;line-height:1.2;white-space:nowrap;';
    const negBtn = 'background:#fff3e0;color:#e65100;border:1px solid #ffcc80;border-radius:8px;padding:8px 2px;font-weight:bold;font-size:11.5px;cursor:pointer;text-align:center;line-height:1.2;white-space:nowrap;';
    const snapBtn = 'background:#f8fafc;color:#334155;border:1px solid #cbd5e1;border-radius:8px;padding:8px 6px;font-weight:bold;font-size:12px;cursor:pointer;text-align:center;';
    const presetBtn = 'background:#fff;color:' + accent + ';border:1px solid ' + (isIn ? '#81c784' : '#ffb74d') + ';border-radius:8px;padding:8px 4px;font-weight:bold;font-size:12px;cursor:pointer;text-align:center;';

    const presets = isIn
      ? ['07:00', '08:00', '08:30', '13:00']
      : ['12:00', '17:00', '17:30', '18:00'];

    const freqHm = isIn ? (window._frequentClockInTime || mostFrequentClockInTimeLocal() || '') : '';
    const freqRowHtml = (isIn && freqHm && /^\d{2}:\d{2}$/.test(freqHm))
      ? '<button type="button" onclick="setSimpleClockTimeValue_(\'' + freqHm + '\')" style="width:100%;margin-top:6px;background:#f1f8e9;color:#1b5e20;border:1px solid #a5d6a7;border-radius:8px;padding:8px;font-weight:bold;font-size:12px;cursor:pointer;">⭐ よく使う出勤時間（' + freqHm + '）に合わせる</button>'
      : '';

    card.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">' +
        '<h3 style="margin:0;color:' + accent + ';font-size:17px;font-weight:800;">' + title + '</h3>' +
        '<button type="button" onclick="closeSimpleClockModal_()" aria-label="閉じる" style="width:32px;height:32px;border:none;border-radius:50%;background:#f1f5f9;color:#475569;font-size:20px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;">×</button>' +
      '</div>' +
      refBarHtml +
      '<div style="margin-bottom:10px;">' +
        '<label for="simpleClockDate" style="display:block;font-size:11.5px;font-weight:bold;color:#64748b;margin-bottom:4px;">📅 日付</label>' +
        '<input type="date" id="simpleClockDate" value="' + todayStr + '" onchange="updateSimpleClockDiffHint_()" style="width:100%;box-sizing:border-box;padding:9px 10px;font-size:15px;font-weight:bold;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#1e293b;color-scheme:light;">' +
      '</div>' +
      '<div style="margin-bottom:10px;">' +
        '<label for="simpleClockTime" style="display:block;font-size:11.5px;font-weight:bold;color:#64748b;margin-bottom:4px;">🕒 時刻</label>' +
        '<div style="display:flex;gap:8px;align-items:stretch;">' +
          '<input type="text" id="simpleClockTime" class="app-time-input" readonly inputmode="none" value="' + nowHm + '" ' +
            'onclick="if(window.openAppTimePicker) openAppTimePicker(\'simpleClockTime\', \'' + pickerTitle + '\')" ' +
            'onchange="updateSimpleClockDiffHint_()" ' +
            'style="flex:1;min-width:0;box-sizing:border-box;padding:10px 8px;font-size:28px;font-weight:800;letter-spacing:0.04em;text-align:center;border:2px solid ' + accent + ';border-radius:10px;background:#fff;color:#0f172a;cursor:pointer;transition:background 0.2s ease;">' +
          '<button type="button" onclick="setSimpleClockTimeValue_(\'now\')" style="flex-shrink:0;min-width:68px;padding:0 10px;border:1px solid #94a3b8;border-radius:10px;background:#f8fafc;color:#1e293b;font-weight:800;font-size:13px;cursor:pointer;">⏱ 今</button>' +
        '</div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:5px;flex-wrap:wrap;">' +
          '<span id="simpleClockDiffHint" style="font-size:12px;font-weight:bold;color:#2e7d32;">現在時刻（いま）</span>' +
          '<span style="font-size:10.5px;color:#64748b;">※時刻タップで時・分を直接選べます</span>' +
        '</div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(5, minmax(0, 1fr));gap:5px;margin-bottom:8px;">' +
        '<button type="button" onclick="adjustSimpleClockTime_(60)" style="' + posBtn + '">+1時間</button>' +
        '<button type="button" onclick="adjustSimpleClockTime_(30)" style="' + posBtn + '">+30分</button>' +
        '<button type="button" onclick="adjustSimpleClockTime_(15)" style="' + posBtn + '">+15分</button>' +
        '<button type="button" onclick="adjustSimpleClockTime_(5)" style="' + posBtn + '">+5分</button>' +
        '<button type="button" onclick="adjustSimpleClockTime_(1)" style="' + posBtn + '">+1分</button>' +
        '<button type="button" onclick="adjustSimpleClockTime_(-60)" style="' + negBtn + '">-1時間</button>' +
        '<button type="button" onclick="adjustSimpleClockTime_(-30)" style="' + negBtn + '">-30分</button>' +
        '<button type="button" onclick="adjustSimpleClockTime_(-15)" style="' + negBtn + '">-15分</button>' +
        '<button type="button" onclick="adjustSimpleClockTime_(-5)" style="' + negBtn + '">-5分</button>' +
        '<button type="button" onclick="adjustSimpleClockTime_(-1)" style="' + negBtn + '">-1分</button>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">' +
        '<button type="button" onclick="snapSimpleClockTime_(5)" style="' + snapBtn + '">🎯 5分丸め</button>' +
        '<button type="button" onclick="snapSimpleClockTime_(15)" style="' + snapBtn + '">🎯 15分丸め</button>' +
      '</div>' +
      '<div style="margin-bottom:12px;">' +
        '<div style="display:grid;grid-template-columns:repeat(4, minmax(0, 1fr));gap:6px;">' +
          presets.map(function (hm) {
            return '<button type="button" onclick="setSimpleClockTimeValue_(\'' + hm + '\')" style="' + presetBtn + '">' + hm + '</button>';
          }).join('') +
        '</div>' +
        freqRowHtml +
      '</div>' +
      '<div style="display:flex;flex-direction:column;gap:8px;">' +
        '<button type="button" onclick="submitSimpleClockAction_(\'' + (isIn ? 'in' : 'out') + '\')" style="width:100%;padding:13px;border:none;border-radius:10px;background:' + accent + ';color:#fff;font-size:15px;font-weight:800;cursor:pointer;box-shadow:0 3px 10px rgba(0,0,0,0.16);">' + submitLabel + '</button>' +
        '<button type="button" onclick="closeSimpleClockModal_()" style="width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#475569;font-size:13.5px;font-weight:bold;cursor:pointer;">キャンセル</button>' +
      '</div>';

    modal.style.display = 'flex';
    window.updateSimpleClockDiffHint_();
    if (isIn) {
      try { loadFrequentClockInTime_(); } catch (e) {}
    }
  }

  window.submitSimpleClockAction_ = function (action) {
    if (window._simpleClockToggleBusy) return;
    const dateEl = document.getElementById('simpleClockDate');
    const timeEl = document.getElementById('simpleClockTime');
    const dateYmd = String((dateEl && dateEl.value) || '').trim();
    const timeStr = String((timeEl && timeEl.value) || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd) || !/^\d{2}:\d{2}$/.test(timeStr)) {
      alertMsg('日付と時間を正しく入力してください');
      return;
    }

    window._simpleClockToggleBusy = true;
    setTimeout(() => { window._simpleClockToggleBusy = false; }, 400);
    window._simpleClockManualAt = Date.now();

    const clockAt = parseClockDateTime(dateYmd, timeStr);
    const dateStr = clockAt.toLocaleDateString();
    const user = getCurrentUserName();
    window.closeSimpleClockModal_();

    if (action !== 'out') {
      // 退勤中 → 出勤中へ切替
      rememberClockInTime(timeStr);
      clearLunchBreak();
      voidFutureClockOut_();
      clearLastClockOutSnapshot();
      clearPending();
      window._cancelableClockOutFromServer = null;

      const clockInState = { lat: '', lng: '', time: timeStr, active: true, dateYmd: dateYmd, dateLocale: dateStr };
      const clockInTodayState = { lat: '', lng: '', time: timeStr, date: dateStr, dateYmd: dateYmd };
      try {
        localStorage.setItem('passionMapClockIn', JSON.stringify(clockInState));
        localStorage.setItem('passionMapClockInToday', JSON.stringify(clockInTodayState));
      } catch (e) {}

      if (typeof window.syncTrackingUI === 'function') window.syncTrackingUI();
      else refreshTrackingModeUI();

      try { startNativeBgTracking_({ promptPermission: true }); } catch (eBg) {}
      try { startMovementTracking_(); } catch (eTrack) {}

      showSimpleClockToast_('🟢 ' + timeStr + ' で出勤中にしました（GPS移動記録ON）', true);

      if (user && typeof callGAS === 'function') {
        let sent = false;
        let initMoveSent = false;
        const sendClockIn_ = (lat, lng, accuracy) => {
          const numLat = Number(lat);
          const numLng = Number(lng);
          const validGeo = Number.isFinite(numLat) && Number.isFinite(numLng) &&
            numLat >= 20 && numLat <= 46 && numLng >= 122 && numLng <= 154;
          if (!sent) {
            sent = true;
            if (validGeo) {
              clockInState.lat = numLat;
              clockInState.lng = numLng;
              clockInTodayState.lat = numLat;
              clockInTodayState.lng = numLng;
              try {
                localStorage.setItem('passionMapClockIn', JSON.stringify(clockInState));
                localStorage.setItem('passionMapClockInToday', JSON.stringify(clockInTodayState));
              } catch (e) {}
              if (typeof window.plotClockInMarker === 'function') {
                try { window.plotClockInMarker(clockInState, false); } catch (e) {}
              }
            }
            callGAS('saveTrackingData', {
              userName: user,
              lat: validGeo ? numLat : 0,
              lng: validGeo ? numLng : 0,
              type: '出勤',
              time: clockAt.getTime(),
              dateYmd: dateYmd,
              timeHm: timeStr,
              clockInDateYmd: dateYmd,
              clockInTime: timeStr
            }).catch((e) => console.warn('シンプル出勤送信エラー:', e));
          }
          if (validGeo && !initMoveSent) {
            initMoveSent = true;
            const moveAt = Date.now();
            _lastMovementTime = moveAt;
            _lastMovementLat = numLat;
            _lastMovementLng = numLng;
            const movePayload = {
              userName: user,
              lat: numLat,
              lng: numLng,
              type: '移動',
              time: moveAt,
              mode: 'moving',
              source: 'clock_in_init'
            };
            if (accuracy != null && !isNaN(Number(accuracy))) {
              movePayload.accuracy = Math.round(Number(accuracy) * 10) / 10;
            }
            callGAS('saveTrackingData', movePayload).catch((e) => console.warn('初回移動記録エラー:', e));
          }
        };

        const quick = getQuickLatLng_();
        if (quick) {
          sendClockIn_(quick.lat, quick.lng, null);
        }
        getPositionRobust()
          .then((p) => sendClockIn_(p.coords.latitude, p.coords.longitude, p.coords.accuracy))
          .catch(() => { if (!sent) sendClockIn_(0, 0, null); });
      }
    } else {
      // 出勤中 → 退勤中へ切替
      try {
        localStorage.removeItem('passionMapClockIn');
        localStorage.removeItem('passionMapClockInToday');
      } catch (e) {}
      const gpsUntil = applyGpsAfterClockOut_(clockAt.getTime());
      clearLunchBreak();
      clearPending();
      window._trackingListOpenClockIn = null;
      window._forgotClockOutPromptedOnce = false;
      if (window.clockInMarker) {
        try { window.clockInMarker.setMap(null); } catch (e) {}
        window.clockInMarker = null;
      }

      if (typeof window.syncTrackingUI === 'function') window.syncTrackingUI();
      else refreshTrackingModeUI();

      showSimpleClockToast_(
        gpsUntil
          ? '⚪ ' + timeStr + ' で退勤にしました（GPSは' + formatGpsUntil_(gpsUntil) + 'までON）'
          : '⚪ ' + timeStr + ' で退勤中にしました（GPS移動記録OFF）',
        false
      );

      if (user && typeof callGAS === 'function') {
        let sent = false;
        const sendClockOut_ = (lat, lng) => {
          if (sent) return;
          sent = true;
          const numLat = Number(lat);
          const numLng = Number(lng);
          const validGeo = Number.isFinite(numLat) && Number.isFinite(numLng) &&
            numLat >= 20 && numLat <= 46 && numLng >= 122 && numLng <= 154;
          callGAS('saveTrackingData', {
            userName: user,
            lat: validGeo ? numLat : 0,
            lng: validGeo ? numLng : 0,
            type: '退勤',
            time: clockAt.getTime(),
            dateYmd: dateYmd,
            timeHm: timeStr,
            clockOutDateYmd: dateYmd,
            clockOutTime: timeStr
          }).catch((e) => console.warn('シンプル退勤送信エラー:', e));
        };
        const quick = getQuickLatLng_();
        if (quick) {
          sendClockOut_(quick.lat, quick.lng);
        } else {
          getPositionRobust()
            .then((p) => sendClockOut_(p.coords.latitude, p.coords.longitude))
            .catch(() => sendClockOut_(0, 0));
        }
      }
    }
  };

  window.toggleTracking = async function () {
    if (isSimpleClockButton_()) {
      openSimpleClockModal_(isLocallyClockedIn() ? 'out' : 'in');
      return;
    }

    // ★体感速度優先: 端末の状態で即UIを開き、サーバー確認は裏で行う
    // （以前は毎回 GAS を待ってからモーダル表示していたため遅かった）

    // マイページで出勤中と出ているのに端末キャッシュが空のとき、先に復元する
    try {
      const guard = window._trackingListOpenClockIn;
      if (guard && guard.open && guard.until && Date.now() < guard.until && !isLocallyClockedIn()) {
        applyOpenClockInFromServer({
          open: true,
          forgot: !!guard.forgot || (guard.dateYmd && guard.dateYmd < todayYmd()),
          clockInTime: guard.inTime || '',
          clockInDateYmd: guard.dateYmd || todayYmd(),
          lunchRegistered: false
        });
        refreshTrackingModeUI();
      }
    } catch (e) {}

    const localForgot = getForgotClockOutInfo();
    if (localForgot) {
      const pending = loadPending();
      if (pending) {
        showReconcileUI();
        return;
      }
      promptForgotClockOut({ openEvenIfCancel: true });
      return;
    }

    if (!isLocallyClockedIn()) {
      const cancelable = getCancelableClockOutLocal() || window._cancelableClockOutFromServer;
      if (cancelable) {
        openCancelClockOutModal(cancelable);
        resolveForgotClockOutInfo().catch(() => {});
        return;
      }

      // 出勤モーダルを即表示（裏で未退勤が見つかれば退勤へ差し替え）
      openClockInModal();

      // 裏でサーバー確認。他端末の退勤取消候補／出勤中同期／退勤忘れがあれば差し替え
      resolveForgotClockOutInfo()
        .then((forgotInfo) => {
          // 未退勤（退勤忘れ）は出勤モーダルを閉じていても必ず退勤へ誘導
          if (forgotInfo) {
            promptForgotClockOut({ openEvenIfCancel: true, forcePrompt: true });
            return;
          }

          const stillOnClockIn = !!document.getElementById('clockInDate');
          if (!stillOnClockIn) return;

          // 他端末で出勤中として同期された場合
          if (isLocallyClockedIn()) {
            hideClockModal();
            const pending2 = loadPending();
            if (pending2) {
              showReconcileUI();
              return;
            }
            const mode2 = getTrackingMode();
            if (mode2 === 'lunch') openLunchBreakModal();
            else openClockOutModal();
            return;
          }
          const c = window._cancelableClockOutFromServer || getCancelableClockOutLocal();
          if (c) {
            openCancelClockOutModal(c);
          }
        })
        .catch((e) => console.warn('出勤前のサーバー確認に失敗:', e));
      return;
    }

    const pending = loadPending();
    if (pending) {
      showReconcileUI();
      return;
    }

    const mode = getTrackingMode();
    if (mode === 'lunch') {
      openLunchBreakModal();
    } else {
      openClockOutModal();
    }

    // 出勤中表示のまま、裏で退勤忘れ／他端末状態を確認
    resolveForgotClockOutInfo()
      .then((forgotInfo) => {
        if (forgotInfo) {
          promptForgotClockOut({ openEvenIfCancel: true });
        }
      })
      .catch(() => {});
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleForgotClockOutCheck);
  } else {
    scheduleForgotClockOutCheck();
  }

  // 圏外のまま停止時刻を迎えた APK の未送信分は、次にアプリを開いたときに送る（記録中は APK 自身が送る）
  if (getCurrentUserName() && !isNativeBgTrackingRunning_()) syncNativeBgTrackingQueue_();
  window.addEventListener('online', () => { if (getCurrentUserName()) syncNativeBgTrackingQueue_(); });
})();

// ==========================================
// 👕 出勤時 服装アドバイス ＆ 気温設定機能
// ==========================================
(function() {
  const CLOTHING_RULES_KEY = 'passionMap_clothingRules';

  window.getDefaultClothingRules = function() {
    return [
      { id: 'r1', name: '猛暑 (35℃以上)', minMaxTemp: 35, maxMaxTemp: 99, icon: '🥵👕🧢', advice: '【猛暑警戒】通気性の良い半袖・空調服、帽子を着用し、水分・塩分補給と日陰での休憩を徹底してください！' },
      { id: 'r2', name: '真夏日 (30℃〜34℃)', minMaxTemp: 30, maxMaxTemp: 34.9, icon: '☀️👕🧢', advice: '【真夏日】半袖・帽子を着用し、こまめな水分補給と熱中症対策をして作業を行いましょう。' },
      { id: 'r3', name: '夏日・暖かい (22℃〜29℃)', minMaxTemp: 22, maxMaxTemp: 29.9, icon: '👕', advice: '【暖かい気候】半袖や薄手の作業着で快適に作業できます。' },
      { id: 'r4', name: '涼しい・肌寒い (15℃〜21℃)', minMaxTemp: 15, maxMaxTemp: 21.9, icon: '👔🧥', advice: '【肌寒い気候】長袖の作業着や、薄手の上着（ウィンドブレーカー）を羽織りましょう。' },
      { id: 'r5', name: '寒い・防寒 (14℃以下)', minMaxTemp: -99, maxMaxTemp: 14.9, icon: '🧥🧣🧤', advice: '【防寒必須】気温が低く寒いです。厚手の防寒着、長袖インナー、防寒手袋を着用して温かくしてください。' }
    ];
  };

  window.loadClothingRules = function() {
    try {
      const local = localStorage.getItem(CLOTHING_RULES_KEY);
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return window.getDefaultClothingRules();
  };

  window.saveClothingRulesConfig = function(rules) {
    try {
      localStorage.setItem(CLOTHING_RULES_KEY, JSON.stringify(rules));
      if (typeof callGAS === 'function') {
        callGAS('saveClothingRules', { rules: rules }).catch(() => {});
      }
    } catch (e) {}
  };

  // 出勤時：服装アドバイスモーダル表示
  window.showClothingAdviceModal = async function(forceMax, forceMin) {
    let maxTemp = forceMax;
    let minTemp = forceMin;

    // キャッシュまたは最新の天気ステートから本日の予想気温を取得
    if (maxTemp === undefined && window.weatherSunshineState && window.weatherSunshineState.data) {
      const data = window.weatherSunshineState.data;
      const todayStr = window.weatherSunshineState.todayStr;
      if (data.daily && data.daily.time) {
        let idx = data.daily.time.indexOf(todayStr);
        if (idx === -1) idx = 0;
        maxTemp = data.daily.temperature_2m_max[idx];
        minTemp = data.daily.temperature_2m_min[idx];
      }
    }

    // まだ天気データが無い場合はデフォルト値を設定
    if (maxTemp === undefined) maxTemp = 25;
    if (minTemp === undefined) minTemp = 18;

    const rules = window.loadClothingRules();
    // 最高気温に適合するルールを探索
    let matchedRule = rules.find(r => maxTemp >= r.minMaxTemp && maxTemp <= r.maxMaxTemp);
    if (!matchedRule) matchedRule = rules[0] || window.getDefaultClothingRules()[0];

    // 最低気温による補足アドバイス
    let minAdvice = '';
    if (minTemp <= 10) {
      minAdvice = '<div style="margin-top:6px; font-size:12px; color:#1565c0; background:#e3f2fd; padding:6px 10px; border-radius:6px;">❄️ 最低気温が10℃以下と冷え込みます。防寒着・防寒手袋を忘れずに！</div>';
    } else if (minTemp >= 25) {
      minAdvice = '<div style="margin-top:6px; font-size:12px; color:#c62828; background:#ffebee; padding:6px 10px; border-radius:6px;">🌙 最低気温も25℃以上の熱帯夜・夜間も暑い一日です。夜間作業の熱中症にもご注意ください。</div>';
    }
    const extraGearAdvice = (window.PassionMapWeatherGear && typeof window.PassionMapWeatherGear.buildClockInExtraAdviceHtml === 'function')
      ? window.PassionMapWeatherGear.buildClockInExtraAdviceHtml()
      : '';

    // 本人の担当作業予定の取得
    const curUser = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : (localStorage.getItem('passionMapUser') || '');
    let todayTasksHtml = '<div style="text-align:center; padding:8px; font-size:12px; color:#888;">予定を読み込んでいます...</div>';

    const modalHtml = `
      <div id="clothingAdviceModal" style="position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.75); z-index:10005; display:flex; align-items:center; justify-content:center;">
        <div style="background:white; width:92%; max-width:480px; max-height:88vh; border-radius:12px; overflow:hidden; box-shadow:0 10px 25px rgba(0,0,0,0.3); display:flex; flex-direction:column; animation:popIn 0.3s ease;">
          <div style="background:linear-gradient(135deg, #2e7d32, #4caf50); color:white; padding:14px; text-align:center; flex-shrink:0;">
            <div style="font-size:13px; opacity:0.9;">🏃‍♂️ 出勤完了！本日のガイド</div>
            <div style="font-size:18px; font-weight:bold; margin-top:3px;">${matchedRule.icon} ${matchedRule.name}</div>
          </div>
          <div style="padding:14px; color:#333; overflow-y:auto; flex:1;">
            <div style="background:#f5f7fa; border:1px solid #e0e0e0; border-radius:8px; padding:8px; margin-bottom:10px; text-align:center;">
              <div style="font-size:11px; color:#666;">本日の予想気温</div>
              <div style="font-size:15px; font-weight:bold;">
                最高 <span style="color:#d32f2f;">${maxTemp}℃</span> / 最低 <span style="color:#1976d2;">${minTemp}℃</span>
              </div>
            </div>
            <div style="font-size:12px; line-height:1.5; background:#e8f5e9; border:1px solid #c8e6c9; border-radius:8px; padding:10px; color:#1b5e20; font-weight:bold; margin-bottom:12px;">
              👕 ${matchedRule.advice}
            </div>
            ${minAdvice}
            ${extraGearAdvice}

            <!-- 📋 本日の担当作業予定セクション -->
            <div style="margin-top:12px; border-top:1px dashed #ccc; padding-top:10px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                <div style="font-size:13px; font-weight:bold; color:#2e7d32;">📋 本日のあなたの担当作業予定</div>
                <span id="taskCountBadge" style="background:#4caf50; color:white; font-size:10px; padding:2px 6px; border-radius:10px; font-weight:bold;">0件</span>
              </div>
              <div id="todayAssignedTasksContainer" style="background:#fafafa; border:1px solid #eee; border-radius:8px; padding:8px; max-height:180px; overflow-y:auto;">
                ${todayTasksHtml}
              </div>
            </div>
          </div>

          <div style="padding:10px 14px; background:#fafafa; border-top:1px solid #eee; display:flex; gap:8px; flex-shrink:0;">
            <button type="button" onclick="document.getElementById('clothingAdviceModal').remove()" style="flex:2; background:#2e7d32; color:white; border:none; padding:12px; border-radius:6px; font-weight:bold; font-size:13px; cursor:pointer;">了解（作業開始）</button>
            <button type="button" onclick="document.getElementById('clothingAdviceModal').remove(); window.openClothingSettingsModal();" style="flex:1; background:#f5f5f5; color:#555; border:1px solid #ccc; padding:12px; border-radius:6px; font-weight:bold; font-size:11px; cursor:pointer;">⚙️ 服装設定</button>
          </div>
        </div>
      </div>
    `;

    // 既存があれば削除して追加
    const existing = document.getElementById('clothingAdviceModal');
    if (existing) existing.remove();
    document.body.insertAdjacentHTML('beforeend', modalHtml);

    // 非同期で担当予定を取得して描画
    if (curUser && typeof callGAS === 'function') {
      try {
        const res = await callGAS('getUserTodayAssignedSchedules', { userName: curUser });
        const container = document.getElementById('todayAssignedTasksContainer');
        const badge = document.getElementById('taskCountBadge');
        if (container && res && res.success) {
          const tasks = res.schedules || [];
          if (badge) badge.innerText = `${tasks.length}件`;
          if (tasks.length === 0) {
            container.innerHTML = '<div style="text-align:center; padding:10px; font-size:12px; color:#888;">本日、あなたに割り当てられた作業予定はありません。</div>';
          } else {
            let listHtml = '';
            tasks.forEach(t => {
              const wName = t.workName || '作業';
              const fName = t.fieldName || '全圃場';
              const cName = t.cropName ? `(${t.cropName})` : '';
              const person = t.person || curUser;
              listHtml += `
                <div style="background:white; border:1px solid #e0e0e0; border-left:4px solid #4caf50; border-radius:6px; padding:8px 10px; margin-bottom:6px;">
                  <div style="display:flex; justify-content:space-between; align-items:center;">
                    <div style="font-weight:bold; font-size:13px; color:#1b5e20;">🌱 ${wName} ${cName}</div>
                    <div style="font-size:11px; color:#777; background:#e8f5e9; padding:2px 6px; border-radius:4px;">📍 ${fName}</div>
                  </div>
                  <div style="font-size:11px; color:#666; margin-top:4px; display:flex; justify-content:space-between;">
                    <span>担当: <b>${person}</b></span>
                    <span>予定: ${t.schedDateStr || '今日'}</span>
                  </div>
                </div>
              `;
            });
            container.innerHTML = listHtml;
          }
        }
      } catch (e) {
        const container = document.getElementById('todayAssignedTasksContainer');
        if (container) container.innerHTML = '<div style="text-align:center; padding:10px; font-size:12px; color:#888;">予定の読み込みに失敗しました</div>';
      }
    }
  };

  // 服装ルール設定モーダルの表示
  window.openClothingSettingsModal = function() {
    const rules = window.loadClothingRules();
    
    let h = `
      <div id="clothingSettingsModal" style="position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.8); z-index:10006; display:flex; align-items:center; justify-content:center;">
        <div style="background:white; width:92%; max-width:540px; max-height:85vh; border-radius:12px; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 10px 25px rgba(0,0,0,0.4);">
          <div style="background:#2e7d32; color:white; padding:12px 16px; display:flex; justify-content:space-between; align-items:center; font-weight:bold;">
            <span style="font-size:16px;">⚙️ 出勤時 服装表示の設定</span>
            <span style="cursor:pointer; font-size:24px; line-height:1;" onclick="document.getElementById('clothingSettingsModal').remove()">×</span>
          </div>
          <div style="overflow-y:auto; flex:1; padding:15px; background:#f8f9fa;">
            <div style="font-size:12px; color:#666; margin-bottom:12px;">最高気温の条件範囲に応じて、どんな表示・アイコン・メッセージを出すかを自由に設定できます。</div>
            <div id="clothingRulesContainer">`;

    rules.forEach((r, idx) => {
      h += `
        <div class="clothing-rule-card" style="background:white; border:1px solid #ddd; border-radius:8px; padding:12px; margin-bottom:10px; box-shadow:0 1px 3px rgba(0,0,0,0.05);">
          <div style="display:flex; gap:8px; align-items:center; margin-bottom:8px;">
            <input type="text" class="rule-name" value="${r.name}" placeholder="区分名 (例: 猛暑)" style="flex:2; padding:6px; border:1px solid #ccc; border-radius:4px; font-weight:bold; font-size:13px;">
            <input type="text" class="rule-icon" value="${r.icon}" placeholder="アイコン (例: 👕)" style="width:60px; text-align:center; padding:6px; border:1px solid #ccc; border-radius:4px; font-size:14px;">
            <button type="button" onclick="this.closest('.clothing-rule-card').remove()" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:6px 10px; font-size:11px; font-weight:bold; cursor:pointer;">削除 ×</button>
          </div>
          <div style="display:flex; gap:6px; align-items:center; margin-bottom:8px; font-size:12px; color:#555;">
            <span>最高気温:</span>
            <input type="number" class="rule-min" value="${r.minMaxTemp}" style="width:55px; padding:4px; border:1px solid #ccc; border-radius:4px; text-align:center;">
            <span>℃ 〜</span>
            <input type="number" class="rule-max" value="${r.maxMaxTemp}" style="width:55px; padding:4px; border:1px solid #ccc; border-radius:4px; text-align:center;">
            <span>℃</span>
          </div>
          <div>
            <textarea class="rule-advice" rows="2" style="width:100%; padding:6px; border:1px solid #ccc; border-radius:4px; font-size:12px; box-sizing:border-box;" placeholder="服装アドバイスメッセージ">${r.advice}</textarea>
          </div>
        </div>`;
    });

    h += `
            </div>
            <button type="button" onclick="addNewClothingRuleRow()" style="width:100%; background:#e8f5e9; color:#2e7d32; border:1px dashed #4caf50; padding:10px; border-radius:6px; font-weight:bold; font-size:12px; cursor:pointer; margin-bottom:10px;">➕ 新しい気温条件を追加</button>
          </div>
          <div style="padding:12px 16px; background:white; border-top:1px solid #ddd; display:flex; gap:8px;">
            <button type="button" onclick="saveClothingSettingsFromUI()" style="flex:2; background:#2e7d32; color:white; border:none; padding:10px; border-radius:6px; font-weight:bold; font-size:13px; cursor:pointer;">✔ 設定を保存する</button>
            <button type="button" onclick="resetClothingRulesToDefault()" style="flex:1; background:#f5f5f5; color:#666; border:1px solid #ccc; padding:10px; border-radius:6px; font-size:11px; cursor:pointer;">↩️ 初期設定に戻す</button>
          </div>
        </div>
      </div>`;

    const existing = document.getElementById('clothingSettingsModal');
    if (existing) existing.remove();
    document.body.insertAdjacentHTML('beforeend', h);
  };

  // 新規ルール行追加
  window.addNewClothingRuleRow = function() {
    const container = document.getElementById('clothingRulesContainer');
    if (!container) return;
    const html = `
      <div class="clothing-rule-card" style="background:white; border:1px solid #ddd; border-radius:8px; padding:12px; margin-bottom:10px; box-shadow:0 1px 3px rgba(0,0,0,0.05);">
        <div style="display:flex; gap:8px; align-items:center; margin-bottom:8px;">
          <input type="text" class="rule-name" placeholder="区分名 (例: 快適)" style="flex:2; padding:6px; border:1px solid #ccc; border-radius:4px; font-weight:bold; font-size:13px;">
          <input type="text" class="rule-icon" value="👕" placeholder="アイコン" style="width:60px; text-align:center; padding:6px; border:1px solid #ccc; border-radius:4px; font-size:14px;">
          <button type="button" onclick="this.closest('.clothing-rule-card').remove()" style="background:#ffebee; color:#c62828; border:1px solid #ef9a9a; border-radius:4px; padding:6px 10px; font-size:11px; font-weight:bold; cursor:pointer;">削除 ×</button>
        </div>
        <div style="display:flex; gap:6px; align-items:center; margin-bottom:8px; font-size:12px; color:#555;">
          <span>最高気温:</span>
          <input type="number" class="rule-min" value="20" style="width:55px; padding:4px; border:1px solid #ccc; border-radius:4px; text-align:center;">
          <span>℃ 〜</span>
          <input type="number" class="rule-max" value="25" style="width:55px; padding:4px; border:1px solid #ccc; border-radius:4px; text-align:center;">
          <span>℃</span>
        </div>
        <div>
          <textarea class="rule-advice" rows="2" style="width:100%; padding:6px; border:1px solid #ccc; border-radius:4px; font-size:12px; box-sizing:border-box;" placeholder="服装アドバイスメッセージ">薄手の作業着で快適に作業できます。</textarea>
        </div>
      </div>`;
    container.insertAdjacentHTML('beforeend', html);
  };

  // UIから設定保存
  window.saveClothingSettingsFromUI = function() {
    const cards = document.querySelectorAll('.clothing-rule-card');
    let rules = [];
    cards.forEach((card, idx) => {
      const name = card.querySelector('.rule-name').value.trim() || `ルール ${idx+1}`;
      const icon = card.querySelector('.rule-icon').value.trim() || '👕';
      const min = parseFloat(card.querySelector('.rule-min').value) || -99;
      const max = parseFloat(card.querySelector('.rule-max').value) || 99;
      const advice = card.querySelector('.rule-advice').value.trim() || '作業に適した服装を着用してください。';
      rules.push({ id: 'r_' + (idx + 1), name, icon, minMaxTemp: min, maxMaxTemp: max, advice });
    });

    // 最高気温の降順にソート
    rules.sort((a, b) => b.minMaxTemp - a.minMaxTemp);

    window.saveClothingRulesConfig(rules);

    if (typeof customAlert === 'function') customAlert('服装表示の設定を保存しました');
    else alert('服装表示の設定を保存しました');

    const modal = document.getElementById('clothingSettingsModal');
    if (modal) modal.remove();
  };

  // 初期設定に戻す
  window.resetClothingRulesToDefault = async function() {
    const ok = (typeof customConfirm === 'function')
      ? await customConfirm('服装表示の設定を初期値に戻しますか？')
      : confirm('服装表示の設定を初期値に戻しますか？');
    if (!ok) return;

    const defaults = window.getDefaultClothingRules();
    window.saveClothingRulesConfig(defaults);

    const modal = document.getElementById('clothingSettingsModal');
    if (modal) modal.remove();
    window.openClothingSettingsModal();
  };

  // 管理者用：作業予定への担当メンバー割当モーダル
  window.openAssignScheduleModal = function(rowIndex, scheduleKey, currentAssignee) {
    const assignedVal = currentAssignee || '';
    const html = `
      <div id="assignScheduleModal" style="position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.8); z-index:10008; display:flex; align-items:center; justify-content:center;">
        <div style="background:white; width:90%; max-width:420px; border-radius:12px; padding:16px; box-shadow:0 10px 25px rgba(0,0,0,0.4);">
          <h3 style="margin-top:0; color:#2e7d32; font-size:16px;">👤 作業担当メンバーの割り当て</h3>
          <div style="font-size:12px; color:#666; margin-bottom:10px;">管理者役割：この作業予定を担当するメンバーを指定・割り当てられます。</div>
          <input type="text" id="assignedUsersInput" value="${assignedVal}" placeholder="例: 山田太郎, 佐藤花子" style="width:100%; padding:8px; box-sizing:border-box; border:1px solid #ccc; border-radius:4px; font-size:14px; margin-bottom:12px;">
          <div style="display:flex; gap:10px;">
            <button type="button" onclick="submitScheduleAssignment(${rowIndex || 0}, '${scheduleKey || ''}')" style="flex:2; background:#2e7d32; color:white; border:none; padding:10px; border-radius:6px; font-weight:bold; font-size:13px; cursor:pointer;">割り当てを更新</button>
            <button type="button" onclick="document.getElementById('assignScheduleModal').remove()" style="flex:1; background:#ccc; color:#333; border:none; padding:10px; border-radius:6px; font-weight:bold; font-size:12px; cursor:pointer;">キャンセル</button>
          </div>
        </div>
      </div>
    `;
    const existing = document.getElementById('assignScheduleModal');
    if (existing) existing.remove();
    document.body.insertAdjacentHTML('beforeend', html);
  };

  window.submitScheduleAssignment = async function(rowIndex, scheduleKey) {
    const val = document.getElementById('assignedUsersInput') ? document.getElementById('assignedUsersInput').value.trim() : '';
    if (typeof callGAS === 'function') {
      try {
        const res = await callGAS('assignScheduleMember', { rowIndex: rowIndex, assignedUsers: val, scheduleKey: scheduleKey });
        if (res && res.success) {
          if (typeof customAlert === 'function') customAlert('作業担当メンバーを割り当てました！');
          else alert('作業担当メンバーを割り当てました！');
        }
      } catch (e) {}
    }
    const modal = document.getElementById('assignScheduleModal');
    if (modal) modal.remove();
  };

  // ==========================================
  // 更新情報（デプロイ時コミットメッセージ）
  // ==========================================
  const RELEASE_NOTES_SEEN_KEY = 'passionMapReleaseNotesSeenId';

  function getReleaseNotesList_() {
    const list = Array.isArray(window.PASSION_MAP_RELEASES) ? window.PASSION_MAP_RELEASES : [];
    return list.filter(function (x) { return x && x.id; }).slice(0, 20);
  }

  function getLatestReleaseNoteId_() {
    const list = getReleaseNotesList_();
    return list.length ? String(list[0].id) : '';
  }

  function getReleaseNotesSeenId_() {
    try {
      return String(localStorage.getItem(RELEASE_NOTES_SEEN_KEY) || '');
    } catch (e) {
      return '';
    }
  }

  function markReleaseNotesSeen_() {
    const latest = getLatestReleaseNoteId_();
    if (!latest) return;
    try { localStorage.setItem(RELEASE_NOTES_SEEN_KEY, latest); } catch (e) {}
    refreshReleaseNotesBadge_();
  }

  function isReleaseNoteEntryUnread_(entry, index, seenId) {
    if (!entry || !entry.id) return false;
    const s = String(seenId != null ? seenId : getReleaseNotesSeenId_()).trim();
    if (!s) return index === 0;
    const entryNum = Number(entry.id);
    const seenNum = Number(s);
    if (!isNaN(entryNum) && !isNaN(seenNum)) return entryNum > seenNum;
    return index === 0 && String(entry.id) !== s;
  }

  function getUnreadReleaseNotesCount_(seenId) {
    const list = getReleaseNotesList_();
    if (!list.length) return 0;
    const s = seenId != null ? seenId : getReleaseNotesSeenId_();
    let count = 0;
    list.forEach(function (entry, idx) {
      if (isReleaseNoteEntryUnread_(entry, idx, s)) count++;
    });
    return count;
  }

  function hasUnreadReleaseNotes_() {
    return getUnreadReleaseNotesCount_() > 0;
  }

  function formatReleaseNoteMessage_(msg) {
    return String(msg || '').replace(/^Manual:\s*/i, '').trim();
  }

  function formatReleaseNoteDate_(dateStr) {
    const s = String(dateStr || '').trim();
    const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return s;
    return m[1] + '/' + Number(m[2]) + '/' + Number(m[3]);
  }

  function escapeReleaseHtml_(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
  }

  const RELEASE_NOTE_CATEGORY_STYLES_ = {
    '畝CAD・図面': { icon: '📐', bg: '#EDE7F6', color: '#4527A0', border: '#B39DDB' },
    '栽培計画': { icon: '🌱', bg: '#E8F5E9', color: '#1B5E20', border: '#A5D6A7' },
    'マップ・圃場': { icon: '🗺️', bg: '#E0F2F1', color: '#004D40', border: '#80CBC4' },
    '看板・ピン': { icon: '📍', bg: '#E3F2FD', color: '#0D47A1', border: '#90CAF9' },
    '作業画面': { icon: '📝', bg: '#FFF3E0', color: '#E65100', border: '#FFCC80' },
    'スケジュール': { icon: '📅', bg: '#FFF8E1', color: '#E65100', border: '#FFE082' },
    '出退勤・休憩': { icon: '⏰', bg: '#FBE9E7', color: '#BF360C', border: '#FFAB91' },
    '農薬・資材': { icon: '🧪', bg: '#FCE4EC', color: '#880E4F', border: '#F48FB1' },
    '市況・原価': { icon: '📈', bg: '#E8EAF6', color: '#1A237E', border: '#9FA8DA' },
    '機械・車両': { icon: '🚜', bg: '#EFEBE9', color: '#3E2723', border: '#BCAAA4' },
    '天気・環境': { icon: '⛅', bg: '#E1F5FE', color: '#01579B', border: '#81D4FA' },
    'お知らせ・システム': { icon: '🔔', bg: '#ECEFF1', color: '#37474F', border: '#B0BEC5' }
  };

  const RELEASE_NOTE_INFER_RULES_ = [
    { tag: '畝CAD・図面', re: /CAD|図面|枕畝|畝番号|畝件数|3D|スナップ/i },
    { tag: '栽培計画', re: /栽培計画|播種|定植|育苗|作型/i },
    { tag: 'スケジュール', re: /スケジュール|予定|カレンダー|日次/i },
    { tag: '出退勤・休憩', re: /出退勤|出勤|退勤|休憩|昼休憩|休暇/i },
    { tag: '農薬・資材', re: /農薬|資材|肥料|希釈|病害虫|散布/i },
    { tag: '市況・原価', re: /市況|原価|相場|コスト/i },
    { tag: '機械・車両', re: /機械|農機|車両|給油|整備|アワメーター/i },
    { tag: '看板・ピン', re: /看板/i },
    { tag: 'マップ・圃場', re: /圃場|メジャー|計測|地図|マップ|衛星|NDVI|写真一覧/i },
    { tag: '作業画面', re: /作業|一括入力|記録|収穫|ロット/i },
    { tag: '天気・環境', re: /天気|気象|雨雲|レーダー|風向/i },
    { tag: 'お知らせ・システム', re: /お知らせ|更新情報|ボタン|UI|ログイン|通知/i }
  ];

  function getReleaseNoteTags_(entry) {
    if (entry && Array.isArray(entry.tags) && entry.tags.length > 0) {
      return entry.tags.map(function (t) { return String(t || '').trim(); }).filter(Boolean);
    }
    const msg = formatReleaseNoteMessage_(entry && entry.message);
    const matched = [];
    RELEASE_NOTE_INFER_RULES_.forEach(function (rule) {
      if (rule.re.test(msg) && matched.indexOf(rule.tag) === -1) {
        matched.push(rule.tag);
      }
    });
    return matched.length ? matched.slice(0, 4) : ['お知らせ・システム'];
  }

  function renderReleaseNoteTagBadgesHtml_(entry) {
    const tags = getReleaseNoteTags_(entry);
    return tags.map(function (tag) {
      const st = RELEASE_NOTE_CATEGORY_STYLES_[tag] || { icon: '🏷️', bg: '#ECEFF1', color: '#37474F', border: '#CFD8DC' };
      return (
        '<span style="display:inline-flex; align-items:center; gap:3px; font-size:11px; font-weight:bold; ' +
        'padding:2px 8px; border-radius:999px; background:' + st.bg + '; color:' + st.color + '; border:1px solid ' + st.border + '; line-height:1.35;">' +
          '<span>' + st.icon + '</span>' +
          '<span>' + escapeReleaseHtml_(tag) + '</span>' +
        '</span>'
      );
    }).join('');
  }

  function ensureReleaseNotesModalShell_() {
    let modal = document.getElementById('passionMapReleaseNotesModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'passionMapReleaseNotesModal';
    modal.style.cssText = 'display:none;position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(0,0,0,0.55);z-index:5200;justify-content:center;align-items:center;padding:16px;box-sizing:border-box;';
    modal.style.cssText = 'display:none;position:fixed;top:0;right:0;bottom:0;left:0;width:100%;height:100%;height:100dvh;background:rgba(0,0,0,0.55);z-index:45000;justify-content:center;align-items:center;padding:max(12px, env(safe-area-inset-top, 0px)) 12px max(12px, env(safe-area-inset-bottom, 0px));box-sizing:border-box;overflow:hidden;';
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) window.closeReleaseNotesModal_();
    });
    document.body.appendChild(modal);
    return modal;
  }

  window.refreshReleaseNotesBadge_ = function () {
    const unreadCount = getUnreadReleaseNotesCount_();
    const unread = unreadCount > 0;
    const badges = document.querySelectorAll('[data-release-notes-badge]');
    badges.forEach(function (badge) {
      if (unread) {
        badge.style.display = 'inline-block';
        badge.textContent = String(unreadCount);
      } else {
        badge.style.display = 'none';
        badge.textContent = '';
      }
    });
    return unread;
  };

  window.openReleaseNotesModal_ = function () {
    const prevSeenId = getReleaseNotesSeenId_();
    markReleaseNotesSeen_();
    const list = getReleaseNotesList_();
    const rows = list.length
      ? list.map(function (entry, idx) {
          const dateLabel = formatReleaseNoteDate_(entry.date);
          const msg = formatReleaseNoteMessage_(entry.message);
          const isUnread = isReleaseNoteEntryUnread_(entry, idx, prevSeenId);
          const tagBadgesHtml = renderReleaseNoteTagBadgesHtml_(entry);
          const newBadgeHtml = isUnread
            ? '<span style="display:inline-flex; align-items:center; background:linear-gradient(135deg,#FF5252,#D32F2F); color:#fff; font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px; letter-spacing:0.5px; box-shadow:0 1px 3px rgba(211,47,47,0.35);">NEW</span>'
            : '';
          const cardStyle = isUnread
            ? 'border:1.5px solid #FF8A65; border-radius:10px; padding:12px; margin-bottom:10px; background:#FFFDF9; box-shadow:0 2px 8px rgba(229,57,53,0.08);'
            : 'border:1px solid #B2DFDB; border-radius:10px; padding:12px; margin-bottom:10px; background:#F1FAF9;';
          return (
            '<div style="' + cardStyle + '">' +
              '<div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px; margin-bottom:6px;">' +
                '<div style="display:flex; align-items:center; gap:6px;">' +
                  '<span style="font-size:11px; color:#00897B; font-weight:bold;">' +
                    escapeReleaseHtml_(dateLabel || '日付不明') +
                  '</span>' +
                  newBadgeHtml +
                '</div>' +
                '<div style="display:flex; align-items:center; flex-wrap:wrap; gap:4px;">' +
                  tagBadgesHtml +
                '</div>' +
              '</div>' +
              '<div style="font-size:13px; font-weight:bold; color:#004D40; line-height:1.5;">' +
                escapeReleaseHtml_(msg || '（内容なし）') +
              '</div>' +
            '</div>'
          );
        }).join('')
      : '<div style="padding:20px 12px; text-align:center; color:#888; font-size:13px;">まだ更新情報はありません。</div>';

    const bodyHtml =
      '<div style="background:#fff; width:100%; max-width:460px; max-height:90vh; overflow-y:auto; border-radius:12px; padding:18px; box-shadow:0 8px 24px rgba(0,0,0,0.28); box-sizing:border-box; margin:auto;" onclick="event.stopPropagation()">' +
        '<div style="font-size:17px; font-weight:bold; color:#00695C; margin-bottom:12px;">📣 更新情報</div>' +

        '<div style="margin-bottom:12px;">' + rows + '</div>' +
        '<button type="button" onclick="closeReleaseNotesModal_()" style="width:100%; background:#eee; color:#333; border:none; border-radius:8px; padding:11px; font-weight:bold; cursor:pointer;">閉じる</button>' +
      '<div style="background:#fff; width:100%; max-width:460px; max-height:100%; border-radius:14px; box-shadow:0 8px 28px rgba(0,0,0,0.3); box-sizing:border-box; display:flex; flex-direction:column; overflow:hidden;" onclick="event.stopPropagation()">' +
        '<div style="flex-shrink:0; display:flex; align-items:center; justify-content:space-between; gap:10px; padding:14px 16px; border-bottom:1px solid #e0e0e0; background:#fff;">' +
          '<div style="font-size:17px; font-weight:bold; color:#00695C;">📣 更新情報</div>' +
          '<button type="button" onclick="closeReleaseNotesModal_()" aria-label="閉じる" title="閉じる" style="flex-shrink:0; width:36px; height:36px; border:none; border-radius:50%; background:#f0f0f0; color:#555; font-size:24px; line-height:1; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; box-shadow:0 1px 4px rgba(0,0,0,0.12);">×</button>' +
        '</div>' +
        '<div id="passionMapReleaseNotesScroll" style="flex:1 1 auto; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; overscroll-behavior:contain; padding:14px 16px 16px; box-sizing:border-box;">' +
          rows +
        '</div>' +
        '<div style="flex-shrink:0; padding:10px 16px max(12px, env(safe-area-inset-bottom, 0px)); border-top:1px solid #e0e0e0; background:#fff;">' +
          '<button type="button" onclick="closeReleaseNotesModal_()" style="width:100%; background:#eee; color:#333; border:none; border-radius:8px; padding:12px; font-size:14px; font-weight:bold; cursor:pointer;">閉じる</button>' +
        '</div>' +
      '</div>';

    const appModal = document.getElementById('modal');
    if (appModal && typeof window.fillAppModalHtml_ === 'function') {
      window.fillAppModalHtml_(bodyHtml);
      appModal.style.display = 'flex';
      window._bulkWorkMemoActive = true;
      if (typeof window.setBulkWorkMemoModalClass_ === 'function') {
        window.setBulkWorkMemoModalClass_('open');
      }
      try { appModal.onclick = function (ev) { if (ev.target === appModal) window.closeReleaseNotesModal_(); }; } catch (e) {}
      return;
    }

    const shell = ensureReleaseNotesModalShell_();
    shell.innerHTML = bodyHtml;
    shell.style.display = 'flex';
    const scrollEl = document.getElementById('passionMapReleaseNotesScroll');
    if (scrollEl) scrollEl.scrollTop = 0;
  };

  window.closeReleaseNotesModal_ = function () {
    const shell = document.getElementById('passionMapReleaseNotesModal');
    if (shell) shell.style.display = 'none';
    if (shell && shell.style.display !== 'none') {
      shell.style.display = 'none';
      return;
    }
    try {
      if (typeof window.closeBulkWorkMemoModal_ === 'function') {
        const modal = document.getElementById('modal');
        if (modal && modal.style.display !== 'none') {
          window.closeBulkWorkMemoModal_();
          return;
        }
      }
    } catch (e) {}
    try {
      const modal = document.getElementById('modal');
      if (modal) modal.style.display = 'none';
    } catch (e2) {}
  };

  function bootReleaseNotesUi_() {
    try { window.refreshReleaseNotesBadge_(); } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootReleaseNotesUi_);
  } else {
    setTimeout(bootReleaseNotesUi_, 0);
  }

  try {
    if (typeof window.hydrateLunchAndRestFromCache_ === 'function') {
      window.hydrateLunchAndRestFromCache_();
    } else if (typeof refreshTrackingModeUI === 'function') {
      refreshTrackingModeUI();
    }
  } catch (e) {}
})();

