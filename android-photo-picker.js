(function () {
  'use strict';

  if (!window.PassionMapAndroidGallery) return;
  if (window.__pmAndroidPhotoPickerInitialized) return;
  window.__pmAndroidPhotoPickerInitialized = true;

  var cbSeq = 0;
  var pendingCallbacks = {};
  var bypassNativePicker = false;
  var cameraCaptureBusy = false;
  var consumingPendingCapture = false;

  window.__pmAndroidGalleryCallback = function (callbackId, payload) {
    var fn = pendingCallbacks[callbackId];
    if (!fn) return;
    delete pendingCallbacks[callbackId];
    fn(payload);
  };

  function callGallery(method) {
    var args = Array.prototype.slice.call(arguments, 1);
    return new Promise(function (resolve, reject) {
      var bridge = window.PassionMapAndroidGallery;
      if (!bridge || typeof bridge[method] !== 'function') {
        reject(new Error('Androidギャラリー機能が利用できません'));
        return;
      }
      var id = 'cb_' + (++cbSeq) + '_' + Date.now();
      pendingCallbacks[id] = function (res) {
        resolve(res);
      };
      try {
        bridge[method].apply(bridge, [id].concat(args));
      } catch (err) {
        delete pendingCallbacks[id];
        reject(err);
      }
    });
  }

  function showToastMsg(msg, kind) {
    if (typeof window.showRecordSyncToast === 'function') {
      window.showRecordSyncToast(msg, kind || 'ok');
    } else if (typeof window.showToast === 'function') {
      window.showToast(msg);
    }
  }

  function showAlertMsg(msg) {
    if (typeof window.customAlert === 'function') {
      window.customAlert(msg);
    } else {
      window.alert(msg);
    }
  }

  function formatShortDate(ms) {
    var n = Number(ms);
    if (!n || !isFinite(n)) return '';
    var d = new Date(n);
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  function base64ToUint8Array(b64) {
    var bin = window.atob(b64);
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  async function appendNativePhotoMeta_(fMeta) {
    if (!fMeta || !fMeta.dataBase64) return false;
    var bytes = base64ToUint8Array(fMeta.dataBase64);
    var file = new File([bytes], fMeta.name || ('photo_' + Date.now() + '.jpg'), {
      type: fMeta.mimeType || 'image/jpeg',
      lastModified: Number(fMeta.lastModified) || Date.now()
    });

    var vis = null;
    try {
      if (typeof computeVisualFpFromBlob_ === 'function') {
        vis = await computeVisualFpFromBlob_(file);
      }
    } catch (eVis) { }

    var fp = {
      sha256: String(fMeta.sha256 || '').trim(),
      dhash: (vis && vis.dhash) || '',
      ahash: (vis && vis.ahash) || '',
      rgb4: (vis && vis.rgb4) || '',
      aspect: (vis && vis.aspect) || 0,
      gphotoId: '',
      size: Number(file.size) || 0
    };
    if (!fp.sha256 && !fp.dhash && !fp.ahash) fp = null;

    if (typeof appendFieldPhotoPendingItem_ === 'function') {
      appendFieldPhotoPendingItem_(file, fp);
      return true;
    }
    return false;
  }

  async function launchAndroidNativeCamera_(origInput) {
    if (cameraCaptureBusy) return;
    cameraCaptureBusy = true;
    try {
      if (typeof window.savePhotoGrowthDraftNow_ === 'function') {
        try { window.savePhotoGrowthDraftNow_({ syncBlobs: true, allowPendingOpen: true }); } catch (eD) { }
      }
      var res = await callGallery('capturePhoto');
      if (res && res.ok && res.file) {
        var added = await appendNativePhotoMeta_(res.file);
        if (added) {
          if (typeof window.renderFieldPhotoPreviews === 'function') {
            window.renderFieldPhotoPreviews();
          }
          if (typeof window.savePhotoGrowthDraftNow_ === 'function') {
            try { window.savePhotoGrowthDraftNow_({ syncBlobs: true }); } catch (eDraft2) { }
          }
          showToastMsg('📷 撮影した写真を追加しました', 'ok');
        }
      } else if (res && res.fallback) {
        triggerStandardPicker(origInput);
      } else if (res && !res.canceled && res.error) {
        showAlertMsg(String(res.error));
      }
    } catch (err) {
      triggerStandardPicker(origInput);
    } finally {
      cameraCaptureBusy = false;
    }
  }

  window.consumeAndroidPendingCapturedPhoto_ = async function () {
    if (consumingPendingCapture || cameraCaptureBusy) return;
    if (!window.PassionMapAndroidGallery || typeof window.PassionMapAndroidGallery.consumePendingCapturedPhoto !== 'function') return;
    if (!document.getElementById('field_photos_preview_box')) return;
    consumingPendingCapture = true;
    try {
      var res = await callGallery('consumePendingCapturedPhoto');
      if (res && res.ok && res.hasPhoto && res.file && document.getElementById('field_photos_preview_box')) {
        var added = await appendNativePhotoMeta_(res.file);
        if (added) {
          if (typeof window.renderFieldPhotoPreviews === 'function') {
            window.renderFieldPhotoPreviews();
          }
          if (typeof window.savePhotoGrowthDraftNow_ === 'function') {
            try { window.savePhotoGrowthDraftNow_({ syncBlobs: true }); } catch (eDraft3) { }
          }
          showToastMsg('📷 撮影した写真を復元して追加しました', 'ok');
        }
      }
    } catch (err) {
    } finally {
      consumingPendingCapture = false;
    }
  };

  function resolveCurrentPolyId() {
    var formEl = document.querySelector('[data-pg-screen="field_photo_form"]');
    var attr = formEl ? formEl.getAttribute('data-pg-poly-id') : '';
    if (attr) return String(attr).trim();
    try {
      if (typeof activePolyId !== 'undefined' && activePolyId) return String(activePolyId).trim();
    } catch (e) { }
    return '';
  }

  async function collectExcludeSha256List(polyId) {
    var shaSet = {};
    function addFp(fp) {
      if (!fp || !fp.sha256) return;
      var h = String(fp.sha256).trim().toLowerCase();
      if (h) shaSet[h] = true;
    }

    if (polyId && polyId !== '__global__') {
      var serverMap = {};
      if (typeof window.ensureFieldPhotoFingerprints_ === 'function') {
        try {
          serverMap = await window.ensureFieldPhotoFingerprints_([polyId]) || {};
        } catch (e) {
          serverMap = {};
        }
      }
      var sBucket = serverMap && serverMap[polyId];
      if (sBucket && Array.isArray(sBucket.fingerprints)) {
        var editRecId = window.fieldPhotoEditingRecordId ? String(window.fieldPhotoEditingRecordId) : '';
        var keptSet = Array.isArray(window.fieldPhotoKeptUrls) ? new Set(window.fieldPhotoKeptUrls.filter(Boolean).map(String)) : null;
        sBucket.fingerprints.forEach(function (fp) {
          if (!fp) return;
          if (editRecId && fp.recordId && String(fp.recordId) === editRecId) {
            if (!keptSet) return;
            if (fp.url && !keptSet.has(String(fp.url))) return;
          }
          addFp(fp);
        });
      }

      try {
        if (typeof collectLocalPolygonPhotoFingerprints_ === 'function') {
          var localB = collectLocalPolygonPhotoFingerprints_(polyId, {
            editingRecordId: window.fieldPhotoEditingRecordId || null,
            keptUrls: Array.isArray(window.fieldPhotoKeptUrls) ? window.fieldPhotoKeptUrls : []
          });
          if (localB && Array.isArray(localB.fingerprints)) {
            localB.fingerprints.forEach(addFp);
          }
        }
      } catch (e2) { }
    }

    if (Array.isArray(window.fieldPhotoPendingFiles)) {
      window.fieldPhotoPendingFiles.forEach(function (it) {
        if (!it) return;
        addFp(it.originalFingerprint);
        addFp(it.fingerprint);
      });
    }

    return Object.keys(shaSet);
  }

  function triggerStandardPicker(origInput) {
    if (!origInput) return;
    bypassNativePicker = true;
    try {
      origInput.click();
    } finally {
      setTimeout(function () {
        bypassNativePicker = false;
      }, 300);
    }
  }

  async function openAndroidPhotoPicker(origInput) {
    if (document.getElementById('pmAndroidPhotoPickerModal')) return;

    var permRes = null;
    try {
      permRes = await callGallery('requestPermission');
    } catch (e) {
      triggerStandardPicker(origInput);
      return;
    }

    if (!permRes || !permRes.granted) {
      showAlertMsg('写真へのアクセス許可が必要です。標準フォルダを開きます。');
      triggerStandardPicker(origInput);
      return;
    }

    var polyId = resolveCurrentPolyId();
    var state = {
      items: [],
      selectedIds: [],
      includeSent: false,
      hiddenSentCount: 0,
      nextCursor: 0,
      hasMore: false,
      loading: true,
      importing: false,
      excludeList: [],
      errorMsg: ''
    };

    var modal = document.createElement('div');
    modal.id = 'pmAndroidPhotoPickerModal';
    modal.setAttribute('data-no-swipe-back', '1');
    modal.style.cssText = 'position:fixed; inset:0; z-index:1600000; background:#fff; display:flex; flex-direction:column; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;';

    modal.innerHTML = [
      '<div style="padding:max(12px, env(safe-area-inset-top)) 14px 10px; background:#2E7D32; color:#fff; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-shrink:0;">',
      '  <div style="font-size:16px; font-weight:bold;">🖼️ 写真を選択</div>',
      '  <button type="button" id="pmAppPickerCloseBtn" style="background:rgba(255,255,255,0.2); color:#fff; border:1px solid rgba(255,255,255,0.4); border-radius:50%; width:32px; height:32px; font-size:16px; font-weight:bold; cursor:pointer; display:flex; align-items:center; justify-content:center; padding:0;">✕</button>',
      '</div>',
      '<div style="padding:8px 12px; background:#F1F8E9; border-bottom:1px solid #C8E6C9; display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap; flex-shrink:0;">',
      '  <div id="pmAppPickerStatus" style="font-size:12px; color:#2E7D32; font-weight:bold; flex:1; min-width:140px;">読み込み中...</div>',
      '  <div style="display:flex; gap:6px; align-items:center;">',
      '    <button type="button" id="pmAppPickerToggleSentBtn" style="background:#fff; color:#2E7D32; border:1px solid #81C784; border-radius:14px; padding:5px 10px; font-size:11.5px; font-weight:bold; cursor:pointer; white-space:nowrap;">送信済みも表示</button>',
      '    <button type="button" id="pmAppPickerFallbackBtn" style="background:#546E7A; color:#fff; border:none; border-radius:14px; padding:5px 10px; font-size:11.5px; font-weight:bold; cursor:pointer; white-space:nowrap;">標準フォルダ</button>',
      '  </div>',
      '</div>',
      '<div id="pmAppPickerBody" style="flex:1; overflow-y:auto; padding:8px; background:#fafafa; -webkit-overflow-scrolling:touch;"></div>',
      '<div style="padding:10px 14px max(12px, env(safe-area-inset-bottom)); background:#fff; border-top:1px solid #e0e0e0; flex-shrink:0;">',
      '  <button type="button" id="pmAppPickerConfirmBtn" disabled style="width:100%; padding:13px; border-radius:10px; border:none; background:#A5D6A7; color:#fff; font-size:15px; font-weight:bold; cursor:default;">選択した 0枚 を追加</button>',
      '</div>'
    ].join('');

    document.body.appendChild(modal);

    var statusEl = document.getElementById('pmAppPickerStatus');
    var toggleBtn = document.getElementById('pmAppPickerToggleSentBtn');
    var fallbackBtn = document.getElementById('pmAppPickerFallbackBtn');
    var closeBtn = document.getElementById('pmAppPickerCloseBtn');
    var bodyEl = document.getElementById('pmAppPickerBody');
    var confirmBtn = document.getElementById('pmAppPickerConfirmBtn');

    function closeModal() {
      if (modal && modal.parentNode) modal.parentNode.removeChild(modal);
    }

    function updateFooter() {
      var cnt = state.selectedIds.length;
      if (state.importing) {
        confirmBtn.disabled = true;
        confirmBtn.style.background = '#81C784';
        confirmBtn.style.cursor = 'wait';
        confirmBtn.textContent = '読み込み中...';
        return;
      }
      confirmBtn.disabled = cnt === 0;
      confirmBtn.style.background = cnt > 0 ? '#2E7D32' : '#B0BEC5';
      confirmBtn.style.cursor = cnt > 0 ? 'pointer' : 'default';
      confirmBtn.textContent = '選択した ' + cnt + '枚 を追加';
    }

    function updateHeaderBar() {
      if (state.loading && state.items.length === 0) {
        statusEl.textContent = '未送信の写真を検索中...';
      } else if (state.includeSent) {
        statusEl.textContent = '送信済みも表示中（' + state.items.length + '枚）';
      } else {
        statusEl.textContent = 'この圃場に送信済み ' + state.hiddenSentCount + '枚 を非表示中';
      }
      toggleBtn.textContent = state.includeSent ? '未送信のみ' : '送信済みも表示';
      toggleBtn.style.background = state.includeSent ? '#2E7D32' : '#fff';
      toggleBtn.style.color = state.includeSent ? '#fff' : '#2E7D32';
    }

    function renderGrid() {
      updateHeaderBar();
      updateFooter();

      if (state.errorMsg) {
        bodyEl.innerHTML = '<div style="padding:28px 16px; text-align:center; color:#C62828; font-size:13.5px; line-height:1.6;">' + state.errorMsg + '</div>';
        return;
      }
      if (state.loading && state.items.length === 0) {
        bodyEl.innerHTML = '<div style="padding:40px 16px; text-align:center; color:#666; font-size:13.5px;">写真を読み込んでいます...</div>';
        return;
      }
      if (state.items.length === 0) {
        var emptyText = state.hiddenSentCount > 0
          ? '表示範囲の写真（' + state.hiddenSentCount + '枚）はすべてこの圃場に送信済みです。'
          : '端末に写真が見つかりませんでした。';
        bodyEl.innerHTML = '<div style="padding:36px 16px; text-align:center; color:#666; font-size:13.5px; line-height:1.6;">' + emptyText + '</div>'
          + (state.hasMore ? '<div style="text-align:center; padding-bottom:16px;"><button type="button" id="pmAppPickerLoadMoreBtn" style="background:#fff; color:#2E7D32; border:1px solid #81C784; border-radius:20px; padding:9px 18px; font-size:13px; font-weight:bold; cursor:pointer;">もっと読み込む</button></div>' : '');
        var lmEmpty = document.getElementById('pmAppPickerLoadMoreBtn');
        if (lmEmpty) lmEmpty.onclick = function () { loadPage(false); };
        return;
      }

      var grid = document.createElement('div');
      grid.style.cssText = 'display:grid; grid-template-columns:repeat(3, 1fr); gap:6px;';

      state.items.forEach(function (item) {
        var selIdx = state.selectedIds.indexOf(item.id);
        var isSel = selIdx >= 0;

        var cell = document.createElement('div');
        cell.style.cssText = 'position:relative; aspect-ratio:1/1; border-radius:8px; overflow:hidden; background:#e0e0e0; cursor:pointer; box-sizing:border-box; border:' + (isSel ? '3px solid #2E7D32' : '1px solid #ddd') + ';';

        var img = document.createElement('img');
        img.src = item.thumb;
        img.alt = item.name || '';
        img.style.cssText = 'width:100%; height:100%; object-fit:cover; display:block;';
        cell.appendChild(img);

        if (state.includeSent && item.isSent) {
          var sentBadge = document.createElement('div');
          sentBadge.textContent = '送信済';
          sentBadge.style.cssText = 'position:absolute; top:4px; left:4px; background:rgba(0,0,0,0.68); color:#fff; font-size:10px; font-weight:bold; padding:2px 6px; border-radius:8px;';
          cell.appendChild(sentBadge);
        }

        var dateStr = formatShortDate(item.dateMs);
        if (dateStr) {
          var dateBadge = document.createElement('div');
          dateBadge.textContent = dateStr;
          dateBadge.style.cssText = 'position:absolute; bottom:4px; left:4px; background:rgba(0,0,0,0.58); color:#fff; font-size:10px; padding:1px 5px; border-radius:6px;';
          cell.appendChild(dateBadge);
        }

        var numBadge = document.createElement('div');
        if (isSel) {
          numBadge.textContent = String(selIdx + 1);
          numBadge.style.cssText = 'position:absolute; top:5px; right:5px; width:24px; height:24px; border-radius:50%; background:#2E7D32; color:#fff; border:2px solid #fff; font-size:12px; font-weight:bold; display:flex; align-items:center; justify-content:center; box-shadow:0 1px 4px rgba(0,0,0,0.35);';
        } else {
          numBadge.style.cssText = 'position:absolute; top:5px; right:5px; width:22px; height:22px; border-radius:50%; background:rgba(0,0,0,0.28); border:2px solid rgba(255,255,255,0.85);';
        }
        cell.appendChild(numBadge);

        cell.onclick = function () {
          if (state.importing) return;
          var idx = state.selectedIds.indexOf(item.id);
          if (idx >= 0) {
            state.selectedIds.splice(idx, 1);
          } else {
            state.selectedIds.push(item.id);
          }
          renderGrid();
        };
        grid.appendChild(cell);
      });

      bodyEl.innerHTML = '';
      bodyEl.appendChild(grid);

      if (state.hasMore) {
        var moreWrap = document.createElement('div');
        moreWrap.style.cssText = 'text-align:center; padding:14px 0 8px;';
        var moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.disabled = state.loading;
        moreBtn.textContent = state.loading ? '読み込み中...' : 'もっと読み込む';
        moreBtn.style.cssText = 'background:#fff; color:#2E7D32; border:1px solid #81C784; border-radius:20px; padding:9px 20px; font-size:13px; font-weight:bold; cursor:pointer;';
        moreBtn.onclick = function () { loadPage(false); };
        moreWrap.appendChild(moreBtn);
        bodyEl.appendChild(moreWrap);
      }
    }

    async function loadPage(reset) {
      if (reset) {
        state.items = [];
        state.nextCursor = 0;
        state.hiddenSentCount = 0;
        state.hasMore = false;
        state.errorMsg = '';
      }
      state.loading = true;
      renderGrid();

      try {
        var res = await callGallery(
          'listPhotos',
          48,
          state.nextCursor,
          JSON.stringify(state.excludeList),
          !!state.includeSent
        );
        if (!document.getElementById('pmAndroidPhotoPickerModal')) return;
        state.loading = false;
        if (!res || !res.ok) {
          state.errorMsg = (res && res.error) ? String(res.error) : '写真一覧の取得に失敗しました';
          renderGrid();
          return;
        }
        var newItems = Array.isArray(res.items) ? res.items : [];
        state.items = state.items.concat(newItems);
        state.hiddenSentCount += Number(res.hiddenSentCount) || 0;
        state.nextCursor = Number(res.nextCursor) || 0;
        state.hasMore = !!res.hasMore;
        renderGrid();
      } catch (err) {
        if (!document.getElementById('pmAndroidPhotoPickerModal')) return;
        state.loading = false;
        state.errorMsg = (err && err.message) ? err.message : '写真一覧の取得に失敗しました';
        renderGrid();
      }
    }

    closeBtn.onclick = function () {
      if (!state.importing) closeModal();
    };

    fallbackBtn.onclick = function () {
      if (state.importing) return;
      closeModal();
      triggerStandardPicker(origInput);
    };

    toggleBtn.onclick = function () {
      if (state.loading || state.importing) return;
      state.includeSent = !state.includeSent;
      loadPage(true);
    };

    confirmBtn.onclick = async function () {
      if (state.importing || state.selectedIds.length === 0) return;
      state.importing = true;
      updateFooter();

      try {
        var res = await callGallery('readPhotos', JSON.stringify(state.selectedIds));
        if (!res || !res.ok || !Array.isArray(res.files) || res.files.length === 0) {
          state.importing = false;
          updateFooter();
          showAlertMsg((res && res.error) ? String(res.error) : '写真の読み込みに失敗しました');
          return;
        }

        var addedCount = 0;
        for (var i = 0; i < res.files.length; i++) {
          if (await appendNativePhotoMeta_(res.files[i])) {
            addedCount++;
          }
        }

        if (typeof window.renderFieldPhotoPreviews === 'function') {
          window.renderFieldPhotoPreviews();
        }
        try {
          if (typeof schedulePhotoGrowthDraftSave_ === 'function') {
            schedulePhotoGrowthDraftSave_({ syncBlobs: true });
          }
        } catch (eDraft) { }

        closeModal();
        if (addedCount > 0) {
          showToastMsg('📷 ' + addedCount + '枚を追加しました', 'ok');
        }
      } catch (err) {
        state.importing = false;
        updateFooter();
        showAlertMsg((err && err.message) ? err.message : '写真の読み込みに失敗しました');
      }
    };

    renderGrid();
    state.excludeList = await collectExcludeSha256List(polyId);
    if (!document.getElementById('pmAndroidPhotoPickerModal')) return;
    loadPage(true);
  }

  document.addEventListener('click', function (e) {
    if (bypassNativePicker) return;
    if (!document.getElementById('field_photos_preview_box')) return;

    var target = e.target;
    if (!target || typeof target.closest !== 'function') return;

    var inp = null;
    if (target.tagName === 'INPUT' && target.type === 'file') {
      inp = target;
    } else {
      var lbl = target.closest('label');
      if (lbl) {
        inp = lbl.querySelector('input[type="file"]');
      }
    }
    if (!inp) return;
    if (inp.hasAttribute('capture') && inp.id === 'field_photo_native_camera_input'
        && window.PassionMapAndroidGallery && typeof window.PassionMapAndroidGallery.capturePhoto === 'function') {
      e.preventDefault();
      e.stopPropagation();
      launchAndroidNativeCamera_(inp);
      return;
    }
    if (!inp.multiple || inp.hasAttribute('capture')) return;
    var onchangeAttr = String(inp.getAttribute('onchange') || '');
    if (onchangeAttr.indexOf('handleFieldPhotoInput') < 0) return;

    e.preventDefault();
    e.stopPropagation();
    openAndroidPhotoPicker(inp);
  }, true);

  if (document.getElementById('field_photos_preview_box')) {
    window.consumeAndroidPendingCapturedPhoto_();
  }
})();
