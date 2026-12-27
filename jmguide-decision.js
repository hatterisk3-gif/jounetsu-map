(function (global) {
  'use strict';

  var host = null;
  var SHEET_MODE = 'decision';
  var PAGE_SIZE = 20;
  var GRADES = ['秀', '優', '良', '規格外'];
  var MAX_SIDE_PX = 1600;
  var JPEG_QUALITY = 0.85;

  var decState = {
    tab: 'judge',
    photo: null,
    fieldId: '',
    memo: '',
    resolution: 'high',
    evaluating: false,
    uploading: false,
    saving: false,
    saveError: '',
    pendingSaveRecord: null,
    currentRecord: null,
    history: [],
    historyLoaded: false,
    historyLoading: false,
    historyError: '',
    historyHasMore: false,
    historyOffset: 0,
    storageMode: '',
    filterQuery: '',
    filterGrade: '',
    filterPeriod: 'all',
    detailItem: null,
    deletingId: '',
    lightboxUrl: ''
  };

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    if (host && host.esc) return host.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg, isErr) {
    if (host && host.toast) host.toast(msg, isErr);
  }

  function haptic(kind) {
    if (host && host.nativeHaptic) host.nativeHaptic(kind);
  }

  function call(action, params) {
    return host.call(action, params || {});
  }

  function pct(val) {
    var n = Number(val);
    if (!isFinite(n)) return '-';
    return Math.round(Math.max(0, Math.min(1, n)) * 100) + '%';
  }

  function pctNum(val) {
    var n = Number(val);
    if (!isFinite(n)) return 0;
    return Math.round(Math.max(0, Math.min(1, n)) * 100);
  }

  function confClass(val) {
    var n = Number(val);
    if (!isFinite(n)) return '';
    if (n >= 0.8) return 'is-high';
    if (n >= 0.6) return 'is-mid';
    return 'is-low';
  }

  function gradeClass(g) {
    if (g === '秀') return 'is-shu';
    if (g === '優') return 'is-yu';
    if (g === '良') return 'is-ryo';
    if (g === '規格外') return 'is-out';
    return '';
  }

  function formatDateTime(isoOrStr) {
    var s = String(isoOrStr || '').trim();
    if (!s) return '-';
    var d = new Date(s);
    if (isNaN(d.getTime())) return s.replace('T', ' ').slice(0, 16);
    var z = function (n) { return n < 10 ? '0' + n : String(n); };
    return d.getFullYear() + '/' + z(d.getMonth() + 1) + '/' + z(d.getDate()) + ' ' +
      z(d.getHours()) + ':' + z(d.getMinutes());
  }

  function addDaysYmd(ymd, deltaDays) {
    var m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    var dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays);
    var z = function (n) { return n < 10 ? '0' + n : String(n); };
    return dt.getFullYear() + '-' + z(dt.getMonth() + 1) + '-' + z(dt.getDate());
  }

  function todayYmd() {
    if (host && host.todayYmd) return host.todayYmd();
    var d = new Date();
    var z = function (n) { return n < 10 ? '0' + n : String(n); };
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
  }

  function collectCropCandidates() {
    var seen = {};
    var out = [];
    function push(raw) {
      var s = String(raw || '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
      if (!s || s === 'その他・判別不能' || seen[s] || out.length >= 40) return;
      seen[s] = true;
      out.push(s);
    }
    var st = (host && host.state) || {};
    var pdlCrops = (st.init && st.init.pdl && st.init.pdl.crops) || [];
    pdlCrops.forEach(function (c) {
      push(typeof c === 'string' ? c : (c && c.name));
    });
    (st.cultivation || []).forEach(function (r) {
      var d = (r && r.data) || r || {};
      push(d.cropName || d.crop);
    });
    if (host && typeof host.workRecords === 'function') {
      (host.workRecords() || []).slice(0, 80).forEach(function (r) {
        push(r && r.crop);
      });
    }
    return out;
  }

  function fieldList() {
    if (!host || typeof host.fields !== 'function') return [];
    return host.fields() || [];
  }

  function fieldNameById(fid) {
    if (!fid) return '';
    var f = fieldList().find(function (x) { return String(x.id) === String(fid); });
    return f ? String(f.name || '') : '';
  }

  function dataUrlToBlob(dataUrl) {
    var parts = String(dataUrl || '').split(',');
    var mimeMatch = (parts[0] || '').match(/:(.*?);/);
    var mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    var bin = atob(parts[1] || '');
    var len = bin.length;
    var u8 = new Uint8Array(len);
    for (var i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }

  function resizeImageFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('写真の読み込みに失敗しました')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('画像データを解析できませんでした')); };
        img.onload = function () {
          var srcW = img.naturalWidth || img.width || 1;
          var srcH = img.naturalHeight || img.height || 1;
          var scale = Math.min(1, MAX_SIDE_PX / Math.max(srcW, srcH));
          var w = Math.max(1, Math.round(srcW * scale));
          var h = Math.max(1, Math.round(srcH * scale));
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          var dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
          var base64Data = dataUrl.split(',')[1] || '';
          var filename = (file.name || 'crop.jpg').replace(/\.[^.]+$/, '') + '.jpg';
          if (canvas.toBlob) {
            canvas.toBlob(function (blob) {
              resolve({
                blob: blob || dataUrlToBlob(dataUrl),
                dataUrl: dataUrl,
                base64Data: base64Data,
                mimeType: 'image/jpeg',
                width: w,
                height: h,
                filename: filename
              });
            }, 'image/jpeg', JPEG_QUALITY);
          } else {
            resolve({
              blob: dataUrlToBlob(dataUrl),
              dataUrl: dataUrl,
              base64Data: base64Data,
              mimeType: 'image/jpeg',
              width: w,
              height: h,
              filename: filename
            });
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function renderProbBars(entries, opts) {
    opts = opts || {};
    if (!entries || !entries.length) return '';
    var html = '<div class="pg-dec-probs">';
    entries.forEach(function (item) {
      var label = String(item.label || '');
      var prob = Number(item.prob) || 0;
      var width = Math.max(0, Math.min(100, Math.round(prob * 100)));
      var isTop = !!item.isTop;
      html += '<div class="pg-dec-prob-row' + (isTop ? ' is-top' : '') + '">';
      html += '<span class="pg-dec-prob-lbl">' + esc(label) + '</span>';
      html += '<span class="pg-dec-prob-track"><i style="width:' + width + '%"></i></span>';
      html += '<span class="pg-dec-prob-val">' + width + '%</span>';
      html += '</div>';
    });
    html += '</div>';
    return html;
  }

  function renderNoulRow(title, ans, yesLabel, noLabel, opts) {
    opts = opts || {};
    if (!ans || typeof ans !== 'object') return '';
    var pYes = Number(ans.noul);
    var isYes = typeof ans.yes === 'boolean' ? ans.yes : (pYes >= 0.5);
    var conf = Number(ans.confidence);
    var statusLabel = isYes ? yesLabel : noLabel;
    var goodWhenYes = !!opts.goodWhenYes;
    var statusCls = (isYes === goodWhenYes) ? 'is-ok' : 'is-alert';
    var yesWidth = pctNum(pYes);
    var noteHtml = opts.note ? '<span class="pg-dec-noul-note">' + esc(opts.note) + '</span>' : '';

    var html = '<div class="pg-dec-noul-row">';
    html += '<div class="pg-dec-noul-top">';
    html += '<div class="pg-dec-noul-title">' + esc(title) + noteHtml + '</div>';
    html += '<span class="pg-dec-badge ' + statusCls + '">' + esc(statusLabel) + '</span>';
    html += '</div>';
    html += '<div class="pg-dec-noul-meter">';
    html += '<span class="pg-dec-noul-meta">はい確率 ' + yesWidth + '%</span>';
    html += '<span class="pg-dec-prob-track is-noul ' + statusCls + '"><i style="width:' + yesWidth + '%"></i></span>';
    html += '<span class="pg-dec-conf ' + confClass(conf) + '">信頼度 ' + pct(conf) + '</span>';
    html += '</div>';
    html += '</div>';
    return html;
  }

  function renderScoreBars(probs1to5, bestLevel) {
    var html = '<div class="pg-dec-score-bars">';
    for (var lv = 1; lv <= 5; lv++) {
      var p = Number((probs1to5 && probs1to5[String(lv)]) || 0);
      var h = Math.max(4, Math.min(100, Math.round(p * 100)));
      var on = Number(bestLevel) === lv;
      html += '<div class="pg-dec-sbar-col' + (on ? ' is-top' : '') + '">';
      html += '<span class="pg-dec-sbar-pct">' + Math.round(p * 100) + '%</span>';
      html += '<span class="pg-dec-sbar-track"><i style="height:' + h + '%"></i></span>';
      html += '<span class="pg-dec-sbar-lv">' + lv + '</span>';
      html += '</div>';
    }
    html += '</div>';
    return html;
  }

  function scoreShortLabel(lv) {
    var map = { 1: '非常に悪い', 2: 'やや悪い', 3: '普通', 4: '良好', 5: '非常に良好' };
    return map[Number(lv)] || '';
  }

  function renderResultCard(rec, opts) {
    opts = opts || {};
    var ans = (rec && rec.answers) || {};
    var crop = ans.crop_type || {};
    var grade = ans.grade || {};
    var score = ans.growth_score || {};
    var pest = ans.has_pest_or_disease || {};
    var harvest = ans.is_harvest_ready || {};
    var pack = ans.is_packaging_ok || {};
    var packaged = ans.is_packaged || null;

    var photoSrc = rec.photoUrl || rec.previewUrl || '';
    var overallConf = rec.overallConfidence != null ? rec.overallConfidence : null;
    var cropName = rec.cropName || crop.choice || '-';
    var gradeName = rec.grade || grade.choice || '-';
    var score1to5 = score.score1to5 != null ? Number(score.score1to5) : (rec.growthScore != null ? Number(rec.growthScore) : null);
    var bestLv = score.bestLevel1to5 || (score1to5 != null ? Math.max(1, Math.min(5, Math.round(score1to5))) : 3);
    var scoreLegend = (score.legend1to5 && score.legend1to5[String(bestLv)]) || scoreShortLabel(bestLv);

    var cropTop = Array.isArray(crop.topChoices) && crop.topChoices.length
      ? crop.topChoices.slice(0, 3).map(function (c) {
        return { label: c.option, prob: c.probability, isTop: c.option === cropName };
      })
      : [];
    var gradeEntries = GRADES.map(function (g) {
      var p = (grade.probabilities && grade.probabilities[g] != null) ? grade.probabilities[g] : 0;
      return { label: g, prob: p, isTop: g === gradeName };
    });

    var packNote = (packaged && packaged.yes === false) ? '※未梱包の写真' : '';

    var html = '<div class="pg-dec-result">';
    // Header
    html += '<div class="pg-dec-res-head">';
    if (photoSrc) {
      html += '<button type="button" class="pg-dec-res-thumb" data-dec-zoom="' + esc(photoSrc) + '" aria-label="写真を拡大">';
      html += '<img src="' + esc(photoSrc) + '" alt="判定写真"></button>';
    }
    html += '<div class="pg-dec-res-meta">';
    html += '<div class="pg-dec-res-date">' + esc(formatDateTime(rec.judgedAt || rec.judgedDate)) + '</div>';
    if (rec.fieldName) html += '<div class="pg-dec-res-sub">圃場: ' + esc(rec.fieldName) + '</div>';
    if (rec.judgedBy) html += '<div class="pg-dec-res-sub">担当: ' + esc(rec.judgedBy) + '</div>';
    html += '<div class="pg-dec-res-pills">';
    var modelLabel = rec.model || 'gemini-decision-2';
    if (rec.fallbackFrom && rec.model === 'gemini-decision-1') {
      modelLabel = 'gemini-decision-1（2から自動切替）';
    }
    html += '<span class="pg-pill is-blue"' +
      (rec.fallbackReason ? (' title="' + esc(rec.fallbackReason) + '"') : '') +
      '>' + esc(modelLabel) + '</span>';
    if (overallConf != null) {
      html += '<span class="pg-dec-conf ' + confClass(overallConf) + '">総合信頼度 ' + pct(overallConf) + '</span>';
    }
    html += '</div></div></div>';

    if (rec.memo) {
      html += '<div class="pg-dec-memo-box">' + esc(rec.memo) + '</div>';
    }

    // Choice section (Crop & Grade)
    html += '<div class="pg-dec-sec">';
    html += '<div class="pg-dec-sec-title">分類判定（choice）</div>';
    html += '<div class="pg-dec-choice-grid">';

    html += '<div class="pg-dec-box">';
    html += '<div class="pg-dec-box-head"><span>作物</span><span class="pg-dec-conf ' + confClass(crop.confidence) + '">信頼度 ' + pct(crop.confidence) + '</span></div>';
    html += '<div class="pg-dec-crop-val">' + esc(cropName) + '</div>';
    html += renderProbBars(cropTop);
    html += '</div>';

    html += '<div class="pg-dec-box">';
    html += '<div class="pg-dec-box-head"><span>等級</span><span class="pg-dec-conf ' + confClass(grade.confidence) + '">信頼度 ' + pct(grade.confidence) + '</span></div>';
    html += '<div class="pg-dec-grade-wrap"><span class="pg-dec-grade ' + gradeClass(gradeName) + '">' + esc(gradeName) + '</span></div>';
    html += renderProbBars(gradeEntries);
    html += '</div>';

    html += '</div></div>';

    // Score section
    html += '<div class="pg-dec-sec">';
    html += '<div class="pg-dec-sec-title">採点評価（score）</div>';
    html += '<div class="pg-dec-box">';
    html += '<div class="pg-dec-box-head"><span>色づき・生育状態（1〜5）</span><span class="pg-dec-conf ' + confClass(score.confidence) + '">信頼度 ' + pct(score.confidence) + '</span></div>';
    html += '<div class="pg-dec-score-head">';
    html += '<div class="pg-dec-score-num">' + (score1to5 != null ? score1to5.toFixed(2) : '-') + '<small>/ 5.00</small></div>';
    html += '<div class="pg-dec-score-lbl"><b>段階 ' + esc(bestLv) + '</b><small>' + esc(scoreLegend) + '</small></div>';
    html += '</div>';
    html += '<div class="pg-dec-seg-meter" aria-label="5段階評価">';
    for (var s = 1; s <= 5; s++) {
      var fill = score1to5 != null ? Math.max(0, Math.min(1, score1to5 - (s - 1))) : 0;
      html += '<span class="pg-dec-seg"><i style="width:' + Math.round(fill * 100) + '%"></i></span>';
    }
    html += '</div>';
    if (score.topLevelProbability != null) {
      var scoreNote = rec.model === 'gemini-decision-1'
        ? '（信頼度は最有力段階の確率）'
        : '（信頼度はスコア周辺への集中度）';
      html += '<div class="pg-dec-muted-line">最有力段階確率: ' + pct(score.topLevelProbability) + scoreNote + '</div>';
    }
    html += renderScoreBars(score.probabilities1to5, bestLv);
    html += '</div></div>';

    // Noul section (Yes/No)
    html += '<div class="pg-dec-sec">';
    html += '<div class="pg-dec-sec-title">Yes / No 判定（noul）</div>';
    html += '<div class="pg-dec-noul-list">';
    html += renderNoulRow('虫食いや病斑があるか', pest, 'あり', 'なし', { goodWhenYes: false });
    html += renderNoulRow('収穫適期に達しているか', harvest, '適期', '未達・不適', { goodWhenYes: true });
    html += renderNoulRow('梱包に不備はないか', pack, '問題なし', '不備あり', { goodWhenYes: true, note: packNote });
    html += '</div></div>';

    if (opts.showSaveStatus) {
      if (decState.uploading || decState.saving) {
        html += '<div class="pg-dec-status-line">' + (decState.uploading ? '写真を保存中...' : '判定履歴を保存中...') + '</div>';
      } else if (decState.saveError) {
        html += '<div class="pg-dec-status-line is-err">履歴保存に失敗: ' + esc(decState.saveError) +
          ' <button type="button" class="pg-btn sm" id="pgDecRetrySaveBtn">履歴に再保存</button></div>';
      } else if (decState.savedRecord) {
        html += '<div class="pg-dec-status-line is-ok">✓ 履歴に保存しました' +
          (decState.savedRecord.storageMode === 'org_settings_fallback' ? '（一時領域）' : '') + '</div>';
      }
    }

    html += '</div>';
    return html;
  }

  function renderTabsHtml() {
    var html = '<div class="pg-dec-tabs" role="tablist">';
    html += '<button type="button" class="pg-dec-tab' + (decState.tab === 'judge' ? ' is-on' : '') + '" data-dec-tab="judge">📷 判定する</button>';
    html += '<button type="button" class="pg-dec-tab' + (decState.tab === 'history' ? ' is-on' : '') + '" data-dec-tab="history">📋 履歴</button>';
    html += '</div>';
    return html;
  }

  function renderJudgeView() {
    var flds = fieldList();
    var html = '';

    // Photo capture / selection
    html += '<div class="pg-dec-drop">';
    if (decState.photo) {
      html += '<div class="pg-dec-preview-wrap">';
      html += '<img src="' + esc(decState.photo.dataUrl) + '" alt="選択中の写真" class="pg-dec-preview-img" data-dec-zoom="' + esc(decState.photo.dataUrl) + '">';
      html += '<button type="button" class="pg-dec-preview-clear" id="pgDecClearPhotoBtn" aria-label="写真を取り消す">×</button>';
      html += '</div>';
    } else {
      html += '<div class="pg-dec-drop-empty">';
      html += '<div class="pg-dec-drop-ico">📷</div>';
      html += '<div><b>写真を撮影または選択</b><small>病害虫・収穫適期・梱包・等級・生育を自動判定</small></div>';
      html += '</div>';
    }
    html += '<div class="pg-dec-pick-row">';
    html += '<label class="pg-btn secondary">📸 カメラで撮影<input id="jgDecCam" type="file" accept="image/*" capture="environment" hidden></label>';
    html += '<label class="pg-btn ghost">🖼 写真を選択<input id="jgDecFile" type="file" accept="image/*" hidden></label>';
    html += '</div>';
    html += '</div>';

    // Optional metadata
    html += '<div class="pg-dec-form-row">';
    html += '<div><label class="pg-label" for="pgDecField">圃場（任意）</label>';
    html += '<select class="pg-select" id="pgDecField"><option value="">指定なし</option>';
    flds.forEach(function (f) {
      var sel = String(f.id) === String(decState.fieldId) ? ' selected' : '';
      html += '<option value="' + esc(f.id) + '"' + sel + '>' + esc(f.name) + '</option>';
    });
    html += '</select></div>';
    html += '<div><label class="pg-label" for="pgDecMemo">メモ（任意）</label>';
    html += '<input class="pg-input" id="pgDecMemo" type="text" maxlength="200" value="' + esc(decState.memo) + '" placeholder="例: 出荷前チェック"></div>';
    html += '</div>';

    // Judge CTA
    var canRun = !!decState.photo && !decState.evaluating;
    html += '<button type="button" class="pg-btn pg-dec-run-btn" id="pgDecRunBtn"' + (canRun ? '' : ' disabled') + '>';
    html += decState.evaluating ? '✨ 判定中...' : '✨ AIで自動判定する';
    html += '</button>';

    if (decState.evaluating) {
      html += '<div class="pg-dec-loading"><span class="pg-dec-spinner"></span>Gemini Decision 2 で6項目を同時判定しています...</div>';
    }

    if (decState.currentRecord) {
      html += renderResultCard(decState.currentRecord, { showSaveStatus: true });
    }

    return html;
  }

  function renderHistoryDetailView(item) {
    var html = '<div class="pg-dec-detail-bar">';
    html += '<button type="button" class="pg-chip" id="pgDecBackHistBtn">← 履歴一覧へ</button>';
    html += '<button type="button" class="pg-btn sm danger" id="pgDecDeleteBtn" data-id="' + esc(item.id) + '"' +
      (decState.deletingId === item.id ? ' disabled' : '') + '>' +
      (decState.deletingId === item.id ? '削除中...' : '🗑 この履歴を削除') + '</button>';
    html += '</div>';
    html += renderResultCard(item, { showSaveStatus: false });
    return html;
  }

  function renderHistoryCardHtml(it) {
    var ans = it.answers || {};
    var pest = ans.has_pest_or_disease || {};
    var harvest = ans.is_harvest_ready || {};
    var pack = ans.is_packaging_ok || {};
    var hasPest = typeof it.hasPestOrDisease === 'boolean' ? it.hasPestOrDisease : pest.yes;
    var isHarvest = typeof it.isHarvestReady === 'boolean' ? it.isHarvestReady : harvest.yes;
    var isPackOk = typeof it.isPackagingOk === 'boolean' ? it.isPackagingOk : pack.yes;
    var scoreVal = it.growthScore != null ? Number(it.growthScore) : null;

    var html = '<button type="button" class="pg-dec-hcard" data-dec-id="' + esc(it.id) + '">';
    if (it.photoUrl) {
      html += '<img src="' + esc(it.photoUrl) + '" alt="" class="pg-dec-hthumb" loading="lazy">';
    } else {
      html += '<span class="pg-dec-hthumb is-empty">📷</span>';
    }
    html += '<div class="pg-dec-hbody">';
    html += '<div class="pg-dec-htop">';
    html += '<span class="pg-dec-hdate">' + esc(formatDateTime(it.judgedAt || it.judgedDate)) + '</span>';
    if (it.grade) html += '<span class="pg-dec-grade is-sm ' + gradeClass(it.grade) + '">' + esc(it.grade) + '</span>';
    html += '</div>';
    html += '<div class="pg-dec-htitle">' + esc(it.cropName || '作物未判別') +
      (scoreVal != null ? (' <small>★ ' + scoreVal.toFixed(1) + '/5</small>') : '') + '</div>';
    html += '<div class="pg-dec-hdots">';
    if (typeof hasPest === 'boolean') {
      html += '<span class="pg-dec-dot ' + (hasPest ? 'is-alert' : 'is-ok') + '">病害虫:' + (hasPest ? 'あり' : 'なし') + '</span>';
    }
    if (typeof isHarvest === 'boolean') {
      html += '<span class="pg-dec-dot ' + (isHarvest ? 'is-ok' : 'is-warn') + '">適期:' + (isHarvest ? '◎' : '×') + '</span>';
    }
    if (typeof isPackOk === 'boolean') {
      html += '<span class="pg-dec-dot ' + (isPackOk ? 'is-ok' : 'is-warn') + '">梱包:' + (isPackOk ? 'OK' : '注意') + '</span>';
    }
    if (it.overallConfidence != null) {
      html += '<span class="pg-dec-conf is-xs ' + confClass(it.overallConfidence) + '">' + pct(it.overallConfidence) + '</span>';
    }
    html += '</div>';
    if (it.fieldName || it.memo) {
      html += '<div class="pg-dec-hsub">' + esc([it.fieldName, it.memo].filter(Boolean).join(' / ')) + '</div>';
    }
    html += '</div></button>';
    return html;
  }

  function filteredHistoryItems() {
    var q = decState.filterQuery.trim().toLowerCase();
    var today = todayYmd();
    var fromYmd = '';
    if (decState.filterPeriod === 'today') fromYmd = today;
    else if (decState.filterPeriod === '7d') fromYmd = addDaysYmd(today, -6);
    else if (decState.filterPeriod === '30d') fromYmd = addDaysYmd(today, -29);

    return decState.history.filter(function (it) {
      if (decState.filterGrade && String(it.grade || '') !== decState.filterGrade) return false;
      if (fromYmd && String(it.judgedDate || '') < fromYmd) return false;
      if (q) {
        var hay = [it.cropName, it.fieldName, it.memo, it.grade, it.judgedBy].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function renderHistoryListInnerHtml() {
    if (decState.historyLoading && !decState.history.length) {
      return '<div class="pg-dec-loading"><span class="pg-dec-spinner"></span>履歴を読み込み中...</div>';
    }
    if (decState.historyError && !decState.history.length) {
      return '<div class="pg-empty">' + esc(decState.historyError) +
        '<div style="margin-top:8px;"><button type="button" class="pg-btn sm" id="pgDecReloadHistBtn">再読み込み</button></div></div>';
    }
    var list = filteredHistoryItems();
    var html = '';
    if (decState.storageMode === 'org_settings_fallback') {
      html += '<div class="pg-dec-notice">※ 専用テーブル未適用のため一時領域（org_settings）に保存しています。</div>';
    }
    if (!list.length) {
      html += '<div class="pg-empty">該当する判定履歴がありません</div>';
    } else {
      html += '<div class="pg-dec-hlist">';
      list.forEach(function (it) { html += renderHistoryCardHtml(it); });
      html += '</div>';
    }
    if (decState.historyHasMore) {
      html += '<button type="button" class="pg-btn ghost" id="pgDecLoadMoreBtn" style="margin-top:10px;"' +
        (decState.historyLoading ? ' disabled' : '') + '>' +
        (decState.historyLoading ? '読み込み中...' : 'さらに読み込む') + '</button>';
    }
    return html;
  }

  function renderHistoryView() {
    if (decState.detailItem) {
      return renderHistoryDetailView(decState.detailItem);
    }
    var html = '';
    html += '<div class="pg-search">';
    html += '<input type="search" id="pgDecHistSearch" value="' + esc(decState.filterQuery) + '" placeholder="作物・圃場・メモで検索">';
    html += '</div>';

    html += '<div class="pg-chiprow">';
    ['', '秀', '優', '良', '規格外'].forEach(function (g) {
      var label = g || 'すべて';
      html += '<button type="button" class="pg-chip is-mini' + (decState.filterGrade === g ? ' is-on' : '') + '" data-dec-grade="' + esc(g) + '">' + esc(label) + '</button>';
    });
    html += '</div>';

    html += '<div class="pg-chiprow">';
    [
      { id: 'all', label: '全期間' },
      { id: 'today', label: '今日' },
      { id: '7d', label: '7日' },
      { id: '30d', label: '30日' }
    ].forEach(function (p) {
      html += '<button type="button" class="pg-chip is-mini' + (decState.filterPeriod === p.id ? ' is-on' : '') + '" data-dec-period="' + p.id + '">' + p.label + '</button>';
    });
    html += '<button type="button" class="pg-chip is-mini" id="pgDecReloadHistBtn">更新</button>';
    html += '</div>';

    html += '<div id="pgDecHistListWrap">' + renderHistoryListInnerHtml() + '</div>';
    return html;
  }

  function render() {
    if (!host) return;
    var html = '<div class="pg-dec-root">';
    html += renderTabsHtml();
    html += decState.tab === 'history' ? renderHistoryView() : renderJudgeView();
    html += '</div>';
    if (host.isSheetOpen && host.isSheetOpen() && host.sheetMode && host.sheetMode() === SHEET_MODE) {
      var body = $('pgSheetBody');
      if (body) {
        var keepScroll = body.scrollTop;
        body.innerHTML = html;
        body.scrollTop = keepScroll;
        return;
      }
    }
    host.openSheet('AI 自動判定', html, SHEET_MODE);
  }

  async function loadHistory(reset) {
    if (decState.historyLoading) return;
    if (reset) {
      decState.historyOffset = 0;
      decState.historyHasMore = false;
      decState.historyError = '';
    }
    decState.historyLoading = true;
    render();
    try {
      var params = {
        limit: PAGE_SIZE,
        offset: reset ? 0 : decState.historyOffset
      };
      if (decState.filterGrade) params.grade = decState.filterGrade;
      var today = todayYmd();
      if (decState.filterPeriod === 'today') params.dateFrom = today;
      else if (decState.filterPeriod === '7d') params.dateFrom = addDaysYmd(today, -6);
      else if (decState.filterPeriod === '30d') params.dateFrom = addDaysYmd(today, -29);

      var res = await call('listCropDecisionHistory', params);
      var items = (res && Array.isArray(res.items)) ? res.items : [];
      if (res && res.storageMode) decState.storageMode = res.storageMode;
      if (reset) {
        decState.history = items;
      } else {
        var seen = {};
        decState.history.forEach(function (x) { seen[x.id] = true; });
        items.forEach(function (x) {
          if (!seen[x.id]) decState.history.push(x);
        });
      }
      decState.historyOffset = (reset ? 0 : decState.historyOffset) + items.length;
      decState.historyHasMore = !!(res && res.hasMore);
      decState.historyLoaded = true;
      decState.historyError = '';
    } catch (err) {
      decState.historyError = (err && err.message) || '履歴を取得できませんでした';
    } finally {
      decState.historyLoading = false;
      render();
    }
  }

  async function saveRecordToBackend(rec) {
    decState.saving = true;
    decState.saveError = '';
    render();
    try {
      var res = await call('saveCropDecisionHistory', rec);
      var saved = (res && res.item) ? res.item : rec;
      if (res && res.storageMode) decState.storageMode = res.storageMode;
      decState.savedRecord = saved;
      decState.pendingSaveRecord = null;
      if (decState.currentRecord) {
        decState.currentRecord = Object.assign({}, decState.currentRecord, saved);
      }
      decState.history = [saved].concat(decState.history.filter(function (x) { return x.id !== saved.id; }));
      decState.historyLoaded = true;
      toast('判定結果を履歴に保存しました');
    } catch (err) {
      decState.saveError = (err && err.message) || '保存エラー';
      decState.pendingSaveRecord = rec;
      toast('履歴保存に失敗しました: ' + decState.saveError, true);
    } finally {
      decState.saving = false;
      render();
    }
  }

  async function runEvaluation() {
    if (!decState.photo || decState.evaluating) return;
    decState.evaluating = true;
    decState.uploading = false;
    decState.saving = false;
    decState.saveError = '';
    decState.savedRecord = null;
    decState.pendingSaveRecord = null;
    decState.currentRecord = null;
    haptic('tap');
    render();

    var photo = decState.photo;
    var fId = decState.fieldId;
    var fName = fieldNameById(fId);
    var memo = decState.memo.trim();
    var userName = (host && host.state && host.state.userName) || '';

    var result;
    try {
      result = await call('evaluateCropDecision', {
        base64Data: photo.base64Data,
        mimeType: photo.mimeType,
        resolution: decState.resolution || 'high',
        cropCandidates: collectCropCandidates(),
        fieldName: fName,
        memo: memo
      });
    } catch (err) {
      decState.evaluating = false;
      render();
      toast('自動判定に失敗しました: ' + ((err && err.message) || err), true);
      return;
    }

    var ans = (result && result.answers) || {};
    var rec = {
      judgedAt: (result && result.judgedAt) || new Date().toISOString(),
      judgedDate: (result && result.judgedDate) || todayYmd(),
      photoUrl: '',
      photoR2Key: '',
      photoAssetId: '',
      previewUrl: photo.dataUrl,
      fieldId: fId,
      fieldName: fName,
      cropName: (ans.crop_type && ans.crop_type.choice) || '',
      grade: (ans.grade && ans.grade.choice) || '',
      growthScore: (ans.growth_score && ans.growth_score.score1to5 != null) ? Number(ans.growth_score.score1to5) : null,
      hasPestOrDisease: (ans.has_pest_or_disease && typeof ans.has_pest_or_disease.yes === 'boolean') ? ans.has_pest_or_disease.yes : null,
      isHarvestReady: (ans.is_harvest_ready && typeof ans.is_harvest_ready.yes === 'boolean') ? ans.is_harvest_ready.yes : null,
      isPackagingOk: (ans.is_packaging_ok && typeof ans.is_packaging_ok.yes === 'boolean') ? ans.is_packaging_ok.yes : null,
      overallConfidence: (result && result.overallConfidence != null) ? Number(result.overallConfidence) : null,
      model: (result && result.model) || 'gemini-decision-2',
      fallbackFrom: (result && result.fallbackFrom) || '',
      fallbackReason: (result && result.fallbackReason) || '',
      memo: memo,
      judgedBy: userName,
      answers: ans,
      usage: (result && result.usage) || {}
    };

    decState.evaluating = false;
    decState.currentRecord = rec;
    haptic('confirm');
    if (rec.fallbackFrom && rec.model === 'gemini-decision-1') {
      toast('Decision 2が利用できなかったため、Decision 1で判定しました');
    }
    render();

    // Upload photo to R2 then save history
    if (global.PassionMapMedia && typeof global.PassionMapMedia.uploadToR2 === 'function') {
      decState.uploading = true;
      render();
      try {
        var up = await global.PassionMapMedia.uploadToR2(photo.blob, {
          category: 'field_photos',
          linkedTable: 'crop_decision_history',
          maxSide: 1400,
          quality: 0.82
        });
        if (up) {
          rec.photoUrl = up.publicUrl || '';
          rec.photoR2Key = up.r2Key || '';
          rec.photoAssetId = up.assetId || '';
          if (decState.currentRecord) {
            decState.currentRecord.photoUrl = rec.photoUrl;
            decState.currentRecord.photoR2Key = rec.photoR2Key;
            decState.currentRecord.photoAssetId = rec.photoAssetId;
          }
        }
      } catch (upErr) {
        toast('写真保存に失敗したため、判定結果のみ履歴保存します', true);
      } finally {
        decState.uploading = false;
      }
    }

    await saveRecordToBackend(rec);
  }

  async function deleteHistoryItem(id) {
    var item = decState.history.find(function (x) { return String(x.id) === String(id); }) || decState.detailItem;
    if (!item || decState.deletingId) return;
    if (typeof global.confirm === 'function' && !global.confirm('この判定履歴と写真を削除しますか？')) {
      return;
    }
    decState.deletingId = item.id;
    render();
    try {
      await call('deleteCropDecisionHistory', {
        id: item.id,
        photoR2Key: item.photoR2Key || '',
        photoAssetId: item.photoAssetId || ''
      });
      decState.history = decState.history.filter(function (x) { return String(x.id) !== String(item.id); });
      decState.detailItem = null;
      if (decState.savedRecord && String(decState.savedRecord.id) === String(item.id)) {
        decState.savedRecord = null;
      }
      toast('判定履歴を削除しました');
    } catch (err) {
      toast('削除に失敗しました: ' + ((err && err.message) || err), true);
    } finally {
      decState.deletingId = '';
      render();
    }
  }

  function openLightbox(url) {
    if (!url) return;
    closeLightbox();
    decState.lightboxUrl = url;
    var overlay = document.createElement('div');
    overlay.id = 'pgDecLightbox';
    overlay.className = 'pg-dec-lightbox';
    overlay.innerHTML =
      '<button type="button" class="pg-dec-lb-close" id="pgDecLbClose" aria-label="閉じる">×</button>' +
      '<img src="' + esc(url) + '" alt="拡大写真">';
    overlay.onclick = function () { closeLightbox(); };
    document.body.appendChild(overlay);
  }

  function closeLightbox() {
    decState.lightboxUrl = '';
    var el = $('pgDecLightbox');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function attach(h) {
    host = h;
  }

  function open(initialTab) {
    if (!host) return;
    decState.tab = initialTab === 'history' ? 'history' : 'judge';
    decState.detailItem = null;
    render();
    if (decState.tab === 'history') {
      loadHistory(true);
    }
  }

  function handleClick(ev) {
    if (!host || !host.sheetMode || host.sheetMode() !== SHEET_MODE) return false;
    var el = ev.target;

    var tabBtn = el.closest('[data-dec-tab]');
    if (tabBtn) {
      var nextTab = tabBtn.getAttribute('data-dec-tab');
      decState.tab = nextTab;
      decState.detailItem = null;
      render();
      if (nextTab === 'history' && !decState.historyLoaded) {
        loadHistory(true);
      }
      return true;
    }

    var zoomEl = el.closest('[data-dec-zoom]');
    if (zoomEl) {
      openLightbox(zoomEl.getAttribute('data-dec-zoom'));
      return true;
    }

    if (el.closest('#pgDecClearPhotoBtn')) {
      decState.photo = null;
      decState.currentRecord = null;
      decState.savedRecord = null;
      decState.saveError = '';
      decState.pendingSaveRecord = null;
      render();
      return true;
    }

    if (el.closest('#pgDecRunBtn')) {
      runEvaluation();
      return true;
    }

    if (el.closest('#pgDecRetrySaveBtn')) {
      if (decState.pendingSaveRecord && !decState.saving) {
        saveRecordToBackend(decState.pendingSaveRecord);
      }
      return true;
    }

    if (el.closest('#pgDecBackHistBtn')) {
      decState.detailItem = null;
      render();
      return true;
    }

    if (el.closest('#pgDecDeleteBtn')) {
      var did = el.closest('#pgDecDeleteBtn').getAttribute('data-id');
      deleteHistoryItem(did);
      return true;
    }

    if (el.closest('#pgDecReloadHistBtn')) {
      loadHistory(true);
      return true;
    }

    if (el.closest('#pgDecLoadMoreBtn')) {
      loadHistory(false);
      return true;
    }

    var gradeBtn = el.closest('[data-dec-grade]');
    if (gradeBtn) {
      decState.filterGrade = gradeBtn.getAttribute('data-dec-grade') || '';
      loadHistory(true);
      return true;
    }

    var periodBtn = el.closest('[data-dec-period]');
    if (periodBtn) {
      decState.filterPeriod = periodBtn.getAttribute('data-dec-period') || 'all';
      loadHistory(true);
      return true;
    }

    var cardBtn = el.closest('[data-dec-id]');
    if (cardBtn) {
      var targetId = cardBtn.getAttribute('data-dec-id');
      var found = decState.history.find(function (x) { return String(x.id) === String(targetId); });
      if (found) {
        decState.detailItem = found;
        render();
        var body = $('pgSheetBody');
        if (body) body.scrollTop = 0;
      }
      return true;
    }

    return false;
  }

  function handleChange(ev) {
    if (!host || !host.sheetMode || host.sheetMode() !== SHEET_MODE) return false;
    var t = ev.target;
    if (!t) return false;
    if (t.id === 'jgDecCam' || t.id === 'jgDecFile') {
      var file = t.files && t.files[0];
      if (!file) return true;
      resizeImageFile(file).then(function (resized) {
        decState.photo = resized;
        decState.currentRecord = null;
        decState.savedRecord = null;
        decState.saveError = '';
        decState.pendingSaveRecord = null;
        render();
      }).catch(function (err) {
        toast((err && err.message) || '写真の読み込みに失敗しました', true);
      });
      return true;
    }
    if (t.id === 'pgDecField') {
      decState.fieldId = t.value || '';
      return true;
    }
    return false;
  }

  function handleInput(ev) {
    if (!host || !host.sheetMode || host.sheetMode() !== SHEET_MODE) return false;
    var t = ev.target;
    if (!t) return false;
    if (t.id === 'pgDecMemo') {
      decState.memo = t.value || '';
      return true;
    }
    if (t.id === 'pgDecHistSearch') {
      decState.filterQuery = t.value || '';
      var wrap = $('pgDecHistListWrap');
      if (wrap) wrap.innerHTML = renderHistoryListInnerHtml();
      return true;
    }
    return false;
  }

  function handleBack() {
    if (decState.lightboxUrl) {
      closeLightbox();
      return true;
    }
    if (host && host.sheetMode && host.sheetMode() === SHEET_MODE && decState.tab === 'history' && decState.detailItem) {
      decState.detailItem = null;
      render();
      return true;
    }
    return false;
  }

  function clearState() {
    closeLightbox();
    decState.detailItem = null;
  }

  global.JMGuideDecision = {
    attach: attach,
    open: open,
    handleClick: handleClick,
    handleChange: handleChange,
    handleInput: handleInput,
    handleBack: handleBack,
    clearState: clearState
  };
})(window);
