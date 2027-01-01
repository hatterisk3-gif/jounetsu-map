/**
 * 法定帳簿（schedule.html 下部バー組み込み）
 * - 収入（販売金額・雑収入）と経費14科目の登録・編集・削除
 * - 月ごと・年間の収入／経費合計と経費科目内訳集計
 * - Gemini Decision 2（gemini-decision-2）による簡単入力（振り分け前に確認モーダルを表示）
 * - A4縦・横の印刷出力対応
 */
(function (global) {
  'use strict';

  var MODAL_ID = 'statutoryLedgerModal';
  var CONFIRM_MODAL_ID = 'slDecisionConfirmModal';
  var PRINT_MODAL_ID = 'slPrintOptionModal';
  var PRINT_ROOT_ID = 'statutoryLedgerPrintRoot';
  var PRINT_STYLE_ID = 'slDynamicPageStyle';

  var CATEGORIES = [
    { key: 'sales', label: '販売金額', shortLabel: '販売金額', entryType: 'income', keywords: ['売上', '販売', '出荷', '精算', '市場', '直売', '産直', '直販', '入金', '売掛', 'すきとく', 'JA売上', 'ja売上', '買上', '売れた', '納品'] },
    { key: 'misc_income', label: '雑収入', shortLabel: '雑収入', entryType: 'income', keywords: ['雑収入', '補助金', '助成金', '給付金', '交付金', '共済金', '保険金', '受託', '還付', '配当', '利子', '奨励金', '廃材売却', '賃貸収入'] },
    { key: 'rent', label: '小作・賃借料', shortLabel: '小作賃借', entryType: 'expense', keywords: ['小作', '賃借', '地代', '家賃', 'リース', 'レンタル', '借地', '借りた', '農地賃料', '倉庫代', '駐車場'] },
    { key: 'seeds', label: '種苗費', shortLabel: '種苗費', entryType: 'expense', keywords: ['種苗', '種子', '苗', '接ぎ木', '種いも', '球根', 'プラグ', '育苗', 'タネ', '種'] },
    { key: 'fertilizer', label: '肥料費', shortLabel: '肥料費', entryType: 'expense', keywords: ['肥料', '堆肥', '牛糞', '鶏糞', '豚糞', '石灰', '苦土', '液肥', '追肥', '元肥', '化成', '有機', 'ミネラル', '米ぬか', 'ぼかし'] },
    { key: 'tools', label: '農具費', shortLabel: '農具費', entryType: 'expense', keywords: ['農具', '工具', 'クワ', '鍬', 'スコップ', '剪定', 'はさみ', 'ハサミ', '鎌', 'カマ', '一輪車', 'コンテナ', 'じょうろ', '刈払', '替刃', '噴霧器'] },
    { key: 'pesticide', label: '農薬費', shortLabel: '農薬費', entryType: 'expense', keywords: ['農薬', '殺虫', '殺菌', '除草', '展着', '防除', '消毒', 'ラウンドアップ', 'スミチオン', 'フェロモン', '土壌消毒'] },
    { key: 'packing_freight', label: '荷造運賃手数料', shortLabel: '荷造運賃', entryType: 'expense', keywords: ['段ボール', 'ダンボール', '出荷袋', '梱包', '荷造', '運賃', '送料', '宅配', 'ヤマト', '佐川', 'ゆうパック', '手数料', '選果料', '箱代', 'パック', 'トレイ', 'ラベル', 'テープ', '市場手数料'] },
    { key: 'materials', label: '諸材料費', shortLabel: '諸材料費', entryType: 'expense', keywords: ['マルチ', 'ビニール', '不織布', '防虫ネット', '寒冷紗', '支柱', 'パッカー', 'ひも', '紐', 'トンネル', '育苗トレイ', '培土', 'ポット', 'シート', '資材', 'チューブ', '灌水', 'かん水', '防草'] },
    { key: 'repair', label: '修繕費', shortLabel: '修繕費', entryType: 'expense', keywords: ['修繕', '修理', '整備', '点検', '車検', 'オイル交換', 'タイヤ', '部品', '溶接', 'パンク', 'メンテナンス', 'ハウス補修', 'ポンプ修理'] },
    { key: 'workwear', label: '作業用衣料費', shortLabel: '作業衣料', entryType: 'expense', keywords: ['作業服', 'つなぎ', '長靴', '地下足袋', '安全靴', '手袋', '軍手', 'ゴム手', 'カッパ', '合羽', 'レイン', '帽子', '防除服', 'マスク', 'ゴーグル', 'エプロン', '衣料', 'ワークマン'] },
    { key: 'misc_expense', label: '雑費', shortLabel: '雑費', entryType: 'expense', keywords: ['雑費', '事務', '文具', 'コピー', '切手', '新聞', '書籍', '通信', '携帯', '電話', 'ネット代', '会議', '振込', '保険', '会費', '清掃', '洗剤'] },
    { key: 'utilities', label: '動力光熱費', shortLabel: '動力光熱', entryType: 'expense', keywords: ['ガソリン', '軽油', '灯油', '重油', '燃料', '電気', '電力', '水道', 'ガス', 'プロパン', 'LPガス', 'ENEOS', 'エネオス', '出光', '光熱', '暖房', '給油'] },
    { key: 'land_improvement', label: '土地改良費', shortLabel: '土地改良', entryType: 'expense', keywords: ['土地改良', '客土', '整地', '暗渠', '排水', '用水路', '賦課金', '水利', '石垣', '法面', '開墾', '畦畔'] },
    { key: 'labor', label: '雇人費', shortLabel: '雇人費', entryType: 'expense', keywords: ['雇人', '人件費', '給料', '給与', '賃金', '日当', '時給', 'パート', 'アルバイト', 'バイト', '臨時', '賞与', 'ボーナス', '労災', '通勤手当', 'まかない'] },
    { key: 'depreciation', label: '減価償却費', shortLabel: '減価償却', entryType: 'expense', keywords: ['減価償却', '償却', '固定資産'] }
  ];

  var CAT_MAP = {};
  var INCOME_CATS = [];
  var EXPENSE_CATS = [];
  CATEGORIES.forEach(function (c) {
    CAT_MAP[c.key] = c;
    if (c.entryType === 'income') INCOME_CATS.push(c);
    else EXPENSE_CATS.push(c);
  });

  var AI_SAMPLES = [
    '1/5 JA 化成肥料 12,800円',
    '昨日 ナス出荷売上 45,000円',
    '1月10日 エネオス 軽油給油 8,500円',
    '2/3 産直市 段ボール箱 3,200円',
    '3/1 補助金入金 10万円'
  ];

  function jstNow() {
    var d = new Date(Date.now() + 9 * 3600000);
    var y = d.getUTCFullYear();
    var m = d.getUTCMonth() + 1;
    var day = d.getUTCDate();
    var z = function (n) { return n < 10 ? '0' + n : String(n); };
    return { y: y, m: m, ymd: y + '-' + z(m) + '-' + z(day) };
  }

  var state = {
    year: jstNow().y,
    month: jstNow().m, // 0 = 年間, 1..12 = 該当月
    tab: 'entries', // 'entries' | 'monthly'
    entries: [],
    orgName: '',
    storageMode: 'table',
    loading: false,
    saving: false,
    parsing: false,
    filterType: 'all',
    filterCategory: 'all',
    filterKeyword: '',
    editingId: '',
    editingCreatedAt: '',
    formType: 'expense',
    formInputMethod: 'manual',
    formAiConfidence: null,
    pendingConfirm: null,
    printMode: 'month_ledger',
    initialized: false
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function yen(n) {
    var v = Math.round(Number(n) || 0);
    return v.toLocaleString('ja-JP') + '円';
  }

  function yenBare(n) {
    var v = Math.round(Number(n) || 0);
    return v.toLocaleString('ja-JP');
  }

  function toHalfWidth(str) {
    return String(str == null ? '' : str)
      .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[／]/g, '/')
      .replace(/[－—–]/g, '-')
      .replace(/[，、]/g, ',')
      .replace(/[．]/g, '.')
      .replace(/[￥]/g, '¥')
      .replace(/\u3000/g, ' ');
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function makeValidYmd(y, m, d) {
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return '';
    if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return '';
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || (dt.getUTCMonth() + 1) !== m || dt.getUTCDate() !== d) return '';
    return y + '-' + pad2(m) + '-' + pad2(d);
  }

  function shiftYmd(baseYmd, deltaDays) {
    var m = String(baseYmd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return baseYmd;
    var dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
    return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }

  function parseAmountInput(raw) {
    var s = toHalfWidth(raw).replace(/[,，\s円¥￥]/g, '');
    if (!s) return NaN;
    var n = Math.round(Number(s));
    return Number.isFinite(n) ? n : NaN;
  }

  function formatDisplayDate(ymd) {
    var m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return String(ymd || '');
    return Number(m[2]) + '/' + Number(m[3]);
  }

  function currentUserName() {
    try {
      if (typeof currentUser !== 'undefined' && currentUser) return String(currentUser);
    } catch (e) {}
    try {
      return localStorage.getItem('passionMapUserName') || localStorage.getItem('pMapAdminName') || '';
    } catch (e) {
      return '';
    }
  }

  function showToast(msg, isErr) {
    var old = document.getElementById('slToast');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var el = document.createElement('div');
    el.id = 'slToast';
    el.className = 'sl-toast' + (isErr ? ' is-err' : '');
    el.textContent = String(msg || '');
    document.body.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, isErr ? 4200 : 2800);
  }

  function callApi(action, params) {
    if (typeof global.callGAS !== 'function') {
      return Promise.reject(new Error('通信機能が準備できていません。ページを再読み込みしてください'));
    }
    return global.callGAS(action, params || {});
  }

  function renderIcon(name, cls) {
    if (global.PassionMapIcons && typeof global.PassionMapIcons.svg === 'function') {
      return '<span class="pm-ni ' + (cls || 'pm-ni--menu pm-ni--lead') + '" data-ni="' + esc(name) + '" aria-hidden="true">' + global.PassionMapIcons.svg(name) + '</span>';
    }
    return '<span class="pm-ni ' + (cls || 'pm-ni--menu pm-ni--lead') + '" data-ni="' + esc(name) + '" aria-hidden="true"></span>';
  }

  function hydrateIcons(root) {
    if (global.PassionMapIcons && typeof global.PassionMapIcons.hydrate === 'function') {
      try { global.PassionMapIcons.hydrate(root); } catch (e) {}
    }
  }

  // ---- ローカル決定論フォールバック（gemini-proxy 未デプロイ時）----
  function parseLocalFallback(rawText, defaultDate, defaultYear) {
    var normalized = toHalfWidth(rawText).replace(/\s+/g, ' ').trim();
    var work = normalized;
    var entryDate = /^\d{4}-\d{2}-\d{2}$/.test(defaultDate) ? defaultDate : jstNow().ymd;
    var baseYear = Number.isInteger(defaultYear) ? defaultYear : Number(entryDate.slice(0, 4));
    var dateDetected = false;

    function consumeDate(re, fn) {
      var m = work.match(re);
      if (!m) return false;
      var ymd = fn(m);
      if (!ymd) return false;
      entryDate = ymd;
      dateDetected = true;
      work = work.replace(m[0], ' ');
      return true;
    }

    if (!consumeDate(/(?:令和|R)\s*(元|\d{1,2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*日?/i, function (m) {
      return makeValidYmd(2018 + (m[1] === '元' ? 1 : Number(m[1])), Number(m[2]), Number(m[3]));
    })) {
      if (!consumeDate(/(20\d{2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*日?/, function (m) {
        return makeValidYmd(Number(m[1]), Number(m[2]), Number(m[3]));
      })) {
        if (!consumeDate(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/, function (m) {
          return makeValidYmd(baseYear, Number(m[1]), Number(m[2]));
        })) {
          if (!consumeDate(/(\d{1,2})\s*\/\s*(\d{1,2})(?!\d)/, function (m) {
            return makeValidYmd(baseYear, Number(m[1]), Number(m[2]));
          })) {
            if (!consumeDate(/(?:一昨日|おととい)/, function () { return shiftYmd(entryDate, -2); })) {
              if (!consumeDate(/(?:昨日|きのう)/, function () { return shiftYmd(entryDate, -1); })) {
                if (!consumeDate(/(?:今日|本日|きょう)/, function () { return entryDate; })) {
                  consumeDate(/(?:明日|あした)/, function () { return shiftYmd(entryDate, 1); });
                }
              }
            }
          }
        }
      }
    }

    var amount = 0;
    var amountDetected = false;
    var toNum = function (s) { return Number(String(s || '').replace(/,/g, '')); };
    function consumeAmount(re, fn) {
      var m = work.match(re);
      if (!m) return false;
      var val = Math.round(fn(m));
      if (!Number.isFinite(val) || val < 0) return false;
      amount = val;
      amountDetected = true;
      work = work.replace(m[0], ' ');
      return true;
    }

    if (!consumeAmount(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*万\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*千?\s*円?/, function (m) {
      var man = toNum(m[1]) * 10000;
      var hasSen = /千/.test(m[0]);
      var rest = toNum(m[2]);
      return man + (hasSen ? rest * 1000 : (rest < 100 ? rest * 1000 : rest));
    })) {
      if (!consumeAmount(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*万\s*円?/, function (m) { return toNum(m[1]) * 10000; })) {
        if (!consumeAmount(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*千\s*円?/, function (m) { return toNum(m[1]) * 1000; })) {
          if (!consumeAmount(/[¥\\]\s*(\d+(?:,\d{3})*)\s*円?/, function (m) { return toNum(m[1]); })) {
            if (!consumeAmount(/(\d+(?:,\d{3})*)\s*円/, function (m) { return toNum(m[1]); })) {
              var all = [];
              var mm;
              var reNum = /(\d{1,3}(?:,\d{3})+|\d{2,})/g;
              while ((mm = reNum.exec(work)) !== null) all.push(mm);
              if (all.length) {
                var last = all[all.length - 1];
                var v = toNum(last[1]);
                if (Number.isFinite(v) && v >= 10) {
                  amount = Math.round(v);
                  amountDetected = true;
                  work = work.slice(0, last.index) + ' ' + work.slice(last.index + last[0].length);
                }
              }
            }
          }
        }
      }
    }

    var summary = work
      .replace(/\s+/g, ' ')
      .replace(/^[\s,、。・:：/／\-]+|[\s,、。・:：/／\-]+$/g, '')
      .replace(/(?:を購入した|を買った|を支払った|を払った|を入金|の売上|が売れた|の請求|を振り込んだ|で支出|で収入)$/g, '')
      .trim() || rawText.trim();

    var lower = normalized.toLowerCase();
    var scores = CATEGORIES.map(function (c) {
      var s = 0;
      c.keywords.forEach(function (kw) {
        if (lower.indexOf(kw.toLowerCase()) >= 0) s += kw.length >= 4 ? 5 : (kw.length >= 3 ? 3 : 2);
      });
      return { cat: c, score: s };
    }).sort(function (a, b) { return b.score - a.score; });

    var top = scores[0] && scores[0].score > 0 ? scores[0].cat : CAT_MAP.misc_expense;
    var topChoices = scores.filter(function (x) { return x.score > 0; }).slice(0, 3).map(function (x) {
      return { key: x.cat.key, label: x.cat.label, entryType: x.cat.entryType, probability: 0 };
    });
    if (!topChoices.length) {
      topChoices = [{ key: top.key, label: top.label, entryType: top.entryType, probability: 0 }];
    }

    return {
      entryDate: entryDate,
      dateDetected: dateDetected,
      summary: summary.slice(0, 200),
      amount: amount,
      amountDetected: amountDetected,
      entryType: top.entryType,
      categoryKey: top.key,
      categoryLabel: top.label,
      confidence: null,
      entryTypeConfidence: null,
      topChoices: topChoices,
      model: 'local-fallback',
      isLocalFallback: true,
      rawText: rawText
    };
  }

  // ---- 集計計算 ----
  function computeMonthlyStats(entries) {
    var months = [];
    for (var m = 1; m <= 12; m++) {
      var expByCat = {};
      EXPENSE_CATS.forEach(function (c) { expByCat[c.key] = 0; });
      months.push({
        month: m,
        sales: 0,
        miscIncome: 0,
        incomeTotal: 0,
        expenseByCat: expByCat,
        expenseTotal: 0,
        balance: 0,
        count: 0
      });
    }
    var totalExpByCat = {};
    EXPENSE_CATS.forEach(function (c) { totalExpByCat[c.key] = 0; });
    var total = {
      sales: 0,
      miscIncome: 0,
      incomeTotal: 0,
      expenseByCat: totalExpByCat,
      expenseTotal: 0,
      balance: 0,
      count: 0
    };

    (entries || []).forEach(function (e) {
      var mm = Number(String(e.entryDate || '').slice(5, 7));
      if (!Number.isInteger(mm) || mm < 1 || mm > 12) return;
      var amt = Math.round(Number(e.amount) || 0);
      var bucket = months[mm - 1];
      bucket.count++;
      total.count++;
      if (e.entryType === 'income') {
        if (e.categoryKey === 'sales') {
          bucket.sales += amt;
          total.sales += amt;
        } else {
          bucket.miscIncome += amt;
          total.miscIncome += amt;
        }
        bucket.incomeTotal += amt;
        total.incomeTotal += amt;
      } else {
        var ck = CAT_MAP[e.categoryKey] ? e.categoryKey : 'misc_expense';
        bucket.expenseByCat[ck] = (bucket.expenseByCat[ck] || 0) + amt;
        total.expenseByCat[ck] = (total.expenseByCat[ck] || 0) + amt;
        bucket.expenseTotal += amt;
        total.expenseTotal += amt;
      }
    });

    months.forEach(function (b) { b.balance = b.incomeTotal - b.expenseTotal; });
    total.balance = total.incomeTotal - total.expenseTotal;
    return { months: months, total: total };
  }

  function getFilteredEntries() {
    var kw = String(state.filterKeyword || '').trim().toLowerCase();
    return (state.entries || []).filter(function (e) {
      if (state.month >= 1 && state.month <= 12) {
        var mm = Number(String(e.entryDate || '').slice(5, 7));
        if (mm !== state.month) return false;
      }
      if (state.filterType !== 'all' && e.entryType !== state.filterType) return false;
      if (state.filterCategory !== 'all' && e.categoryKey !== state.filterCategory) return false;
      if (kw) {
        var hay = ((e.summary || '') + ' ' + (e.categoryLabel || '') + ' ' + (e.note || '') + ' ' + (e.entryDate || '')).toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  function defaultEntryDate() {
    var today = jstNow();
    if (state.year === today.y && (state.month === 0 || state.month === today.m)) {
      return today.ymd;
    }
    var targetM = state.month >= 1 && state.month <= 12 ? state.month : today.m;
    return state.year + '-' + pad2(targetM) + '-01';
  }

  // ---- DOM 構築 ----
  function ensureDom() {
    if (state.initialized) return;
    state.initialized = true;

    var modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.innerHTML = [
      '<div class="sl-dialog" role="dialog" aria-modal="true" aria-labelledby="slModalTitle">',
      '  <div class="sl-header">',
      '    <div class="sl-header-title" id="slModalTitle">',
      '      ' + renderIcon('book-open', 'pm-ni--menu'),
      '      <span>法定帳簿</span>',
      '      <small>収入・経費の記帳・月別集計・印刷</small>',
      '    </div>',
      '    <div class="sl-header-actions">',
      '      <button type="button" class="sl-hdr-btn" id="slBtnPrint">' + renderIcon('printer', 'pm-ni--chip') + '<span>印刷</span></button>',
      '      <button type="button" class="sl-close-btn" id="slBtnClose" aria-label="閉じる">×</button>',
      '    </div>',
      '  </div>',
      '  <div class="sl-toolbar">',
      '    <div class="sl-tabs">',
      '      <button type="button" class="sl-tab is-active" data-sl-tab="entries">記帳・明細</button>',
      '      <button type="button" class="sl-tab" data-sl-tab="monthly">月別集計</button>',
      '    </div>',
      '    <div class="sl-year-nav">',
      '      <button type="button" class="sl-year-btn" id="slYearPrev">◀</button>',
      '      <span class="sl-year-label" id="slYearLabel">' + state.year + '年</span>',
      '      <button type="button" class="sl-year-btn" id="slYearNext">▶</button>',
      '    </div>',
      '  </div>',
      '  <div class="sl-body" id="slBody">',
      '    <div id="slStorageBanner" class="sl-storage-banner" style="display:none;"></div>',
      '    <div id="slMonthPills" class="sl-month-pills"></div>',
      '    <div id="slKpiGrid" class="sl-kpi-grid"></div>',
      '    <div id="slViewEntries">',
      '      <div class="sl-card sl-ai-card">',
      '        <div class="sl-card-title">',
      '          <span class="sl-card-title-left">' + renderIcon('sparkles', 'pm-ni--chip') + '<span>かんたん入力（自動振り分け）</span><span class="sl-ai-badge">Gemini Decision 2</span></span>',
      '        </div>',
      '        <div class="sl-ai-row">',
      '          <textarea id="slAiText" class="sl-ai-input" rows="2" placeholder="例: 1/5 JA 化成肥料 12,800円 ／ 昨日 ナス出荷売上 45,000円（Ctrl+Enterで判定）"></textarea>',
      '          <button type="button" id="slAiParseBtn" class="sl-ai-btn">' + renderIcon('sparkles', 'pm-ni--chip') + '<span>AIで振り分け確認</span></button>',
      '        </div>',
      '        <div class="sl-ai-samples" id="slAiSamples"></div>',
      '      </div>',
      '      <div class="sl-card sl-form-card" id="slFormCard" style="margin-top:12px;">',
      '        <div class="sl-card-title">',
      '          <span class="sl-card-title-left" id="slFormTitle">' + renderIcon('plus', 'pm-ni--chip') + '<span>新規記帳</span></span>',
      '          <span id="slFormAiHint" style="font-size:11px;color:#4338ca;font-weight:700;display:none;"></span>',
      '        </div>',
      '        <form id="slEntryForm" novalidate>',
      '          <div class="sl-form-grid">',
      '            <div class="sl-field">',
      '              <label for="slDate">日付</label>',
      '              <input type="date" id="slDate" class="sl-input" required>',
      '            </div>',
      '            <div class="sl-field">',
      '              <label>区分</label>',
      '              <div class="sl-type-toggle" id="slTypeToggle">',
      '                <button type="button" class="is-income" data-type="income">収入</button>',
      '                <button type="button" class="is-expense is-active" data-type="expense">経費</button>',
      '              </div>',
      '            </div>',
      '            <div class="sl-field">',
      '              <label for="slCategory">勘定科目</label>',
      '              <select id="slCategory" class="sl-select"></select>',
      '            </div>',
      '            <div class="sl-field sl-field-summary">',
      '              <label for="slSummary">摘要（内容・取引先）</label>',
      '              <input type="text" id="slSummary" class="sl-input" maxlength="200" placeholder="例: JA 化成肥料代、ナス売上など" required>',
      '            </div>',
      '            <div class="sl-field">',
      '              <label for="slAmount">金額（円）</label>',
      '              <input type="text" id="slAmount" class="sl-input" inputmode="numeric" placeholder="例: 12800" required>',
      '            </div>',
      '          </div>',
      '          <div class="sl-form-row2">',
      '            <div class="sl-field" style="flex:1;min-width:180px;">',
      '              <label for="slNote">備考（任意）</label>',
      '              <input type="text" id="slNote" class="sl-input" maxlength="500" placeholder="領収書番号・支払方法などのメモ">',
      '            </div>',
      '            <div class="sl-form-actions">',
      '              <button type="button" class="sl-btn" id="slBtnCancelEdit" style="display:none;">編集キャンセル</button>',
      '              <button type="submit" class="sl-btn sl-btn-primary" id="slBtnSubmit">' + renderIcon('check', 'pm-ni--chip') + '<span>帳簿に登録</span></button>',
      '            </div>',
      '          </div>',
      '        </form>',
      '      </div>',
      '      <div class="sl-card" style="margin-top:12px;">',
      '        <div class="sl-card-title">',
      '          <span class="sl-card-title-left" id="slListTitle">明細一覧</span>',
      '          <span id="slListCount" style="font-size:12px;color:#64748b;font-weight:700;"></span>',
      '        </div>',
      '        <div class="sl-filter-bar">',
      '          <select id="slFilterType" class="sl-select">',
      '            <option value="all">すべて（収入・経費）</option>',
      '            <option value="income">収入のみ</option>',
      '            <option value="expense">経費のみ</option>',
      '          </select>',
      '          <select id="slFilterCategory" class="sl-select"></select>',
      '          <input type="search" id="slFilterKeyword" class="sl-input" placeholder="摘要・備考を検索" style="min-width:160px;flex:1;max-width:260px;">',
      '        </div>',
      '        <div class="sl-table-wrap" id="slEntriesTableWrap"></div>',
      '        <div id="slMonthCatSummary"></div>',
      '      </div>',
      '    </div>',
      '    <div id="slViewMonthly" style="display:none;">',
      '      <div class="sl-card">',
      '        <div class="sl-card-title">',
      '          <span class="sl-card-title-left">月別 収入・経費合計表</span>',
      '          <span style="font-size:11px;color:#64748b;">行をクリックするとその月の明細へ移動します</span>',
      '        </div>',
      '        <div class="sl-table-wrap" id="slMonthlySummaryWrap"></div>',
      '      </div>',
      '      <div class="sl-card" style="margin-top:12px;">',
      '        <div class="sl-card-title">',
      '          <span class="sl-card-title-left">月別 経費14科目 内訳表</span>',
      '          <span style="font-size:11px;color:#64748b;">横にスクロールして全14科目を確認できます</span>',
      '        </div>',
      '        <div class="sl-table-wrap" id="slExpenseMatrixWrap"></div>',
      '      </div>',
      '    </div>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(modal);

    // 確認モーダル（Gemini Decision 振り分け前確認）
    var confirmModal = document.createElement('div');
    confirmModal.id = CONFIRM_MODAL_ID;
    confirmModal.className = 'sl-submodal-backdrop';
    confirmModal.innerHTML = [
      '<div class="sl-submodal" role="dialog" aria-modal="true" aria-labelledby="slConfirmTitle">',
      '  <div class="sl-submodal-head">',
      '    <span id="slConfirmTitle">AI振り分け結果の確認</span>',
      '    <button type="button" class="sl-close-btn" id="slConfirmClose" aria-label="閉じる">×</button>',
      '  </div>',
      '  <div class="sl-submodal-body">',
      '    <div class="sl-confirm-origin" id="slConfirmOrigin"></div>',
      '    <div class="sl-confirm-meta" id="slConfirmMeta"></div>',
      '    <div class="sl-confirm-warn" id="slConfirmWarn" style="display:none;"></div>',
      '    <div>',
      '      <div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:4px;">AI候補（クリックで切替）</div>',
      '      <div class="sl-confirm-candidates" id="slConfirmCandidates"></div>',
      '    </div>',
      '    <div class="sl-confirm-grid">',
      '      <div class="sl-field">',
      '        <label for="slConfirmDate">日付</label>',
      '        <input type="date" id="slConfirmDate" class="sl-input">',
      '      </div>',
      '      <div class="sl-field">',
      '        <label for="slConfirmAmount">金額（円）</label>',
      '        <input type="text" id="slConfirmAmount" class="sl-input" inputmode="numeric">',
      '      </div>',
      '      <div class="sl-field">',
      '        <label>区分</label>',
      '        <div class="sl-type-toggle" id="slConfirmTypeToggle">',
      '          <button type="button" class="is-income" data-type="income">収入</button>',
      '          <button type="button" class="is-expense is-active" data-type="expense">経費</button>',
      '        </div>',
      '      </div>',
      '      <div class="sl-field">',
      '        <label for="slConfirmCategory">勘定科目</label>',
      '        <select id="slConfirmCategory" class="sl-select"></select>',
      '      </div>',
      '      <div class="sl-field sl-span2">',
      '        <label for="slConfirmSummary">摘要</label>',
      '        <input type="text" id="slConfirmSummary" class="sl-input" maxlength="200">',
      '      </div>',
      '      <div class="sl-field sl-span2">',
      '        <label for="slConfirmNote">備考（任意）</label>',
      '        <input type="text" id="slConfirmNote" class="sl-input" maxlength="500">',
      '      </div>',
      '    </div>',
      '  </div>',
      '  <div class="sl-submodal-foot">',
      '    <button type="button" class="sl-btn" id="slConfirmCancel">キャンセル</button>',
      '    <button type="button" class="sl-btn sl-btn-indigo" id="slConfirmApply">入力欄に振り分け反映</button>',
      '    <button type="button" class="sl-btn sl-btn-primary" id="slConfirmSave">このまま帳簿に登録</button>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(confirmModal);

    // 印刷オプションモーダル
    var printModal = document.createElement('div');
    printModal.id = PRINT_MODAL_ID;
    printModal.className = 'sl-submodal-backdrop';
    printModal.innerHTML = [
      '<div class="sl-submodal" role="dialog" aria-modal="true" aria-labelledby="slPrintModalTitle">',
      '  <div class="sl-submodal-head is-print">',
      '    <span id="slPrintModalTitle">法定帳簿 印刷出力</span>',
      '    <button type="button" class="sl-close-btn" id="slPrintClose" aria-label="閉じる">×</button>',
      '  </div>',
      '  <div class="sl-submodal-body">',
      '    <div class="sl-print-opt-list" id="slPrintOptList"></div>',
      '    <div style="font-size:11.5px;color:#64748b;line-height:1.5;">',
      '      ※ 印刷ダイアログで「PDFに保存」を選ぶと、電子保存・税理士提出用PDFとして出力できます。',
      '    </div>',
      '  </div>',
      '  <div class="sl-submodal-foot">',
      '    <button type="button" class="sl-btn" id="slPrintCancel">キャンセル</button>',
      '    <button type="button" class="sl-btn sl-btn-primary" id="slPrintExec">' + renderIcon('printer', 'pm-ni--chip') + '<span>印刷プレビューを開く</span></button>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(printModal);

    // 印刷用DOMルート
    var printRoot = document.getElementById(PRINT_ROOT_ID);
    if (!printRoot) {
      printRoot = document.createElement('div');
      printRoot.id = PRINT_ROOT_ID;
      document.body.appendChild(printRoot);
    }

    // サンプルチップ生成
    var samplesEl = document.getElementById('slAiSamples');
    samplesEl.innerHTML = '<span>例:</span>' + AI_SAMPLES.map(function (s) {
      return '<button type="button" class="sl-ai-sample-chip" data-sample="' + esc(s) + '">' + esc(s) + '</button>';
    }).join('');

    // フィルタ科目ドロップダウン初期化
    populateFilterCategories();
    setFormType('expense', 'fertilizer');
    document.getElementById('slDate').value = defaultEntryDate();

    bindEvents();
    hydrateIcons(modal);
    hydrateIcons(confirmModal);
    hydrateIcons(printModal);
  }

  function populateCategorySelect(sel, entryType, selectedKey) {
    if (!sel) return;
    var list = entryType === 'income' ? INCOME_CATS : EXPENSE_CATS;
    sel.innerHTML = list.map(function (c) {
      return '<option value="' + esc(c.key) + '">' + esc(c.label) + '</option>';
    }).join('');
    if (selectedKey && list.some(function (c) { return c.key === selectedKey; })) {
      sel.value = selectedKey;
    } else if (list.length) {
      sel.value = list[0].key;
    }
  }

  function populateFilterCategories() {
    var sel = document.getElementById('slFilterCategory');
    if (!sel) return;
    var prev = state.filterCategory;
    var html = '<option value="all">すべての科目</option>';
    html += '<optgroup label="収入">' + INCOME_CATS.map(function (c) {
      return '<option value="' + esc(c.key) + '">' + esc(c.label) + '</option>';
    }).join('') + '</optgroup>';
    html += '<optgroup label="経費">' + EXPENSE_CATS.map(function (c) {
      return '<option value="' + esc(c.key) + '">' + esc(c.label) + '</option>';
    }).join('') + '</optgroup>';
    sel.innerHTML = html;
    sel.value = (prev === 'all' || CAT_MAP[prev]) ? prev : 'all';
  }

  function setFormType(type, preferredCatKey) {
    state.formType = type === 'income' ? 'income' : 'expense';
    var btns = document.querySelectorAll('#slTypeToggle button');
    btns.forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-type') === state.formType);
    });
    populateCategorySelect(document.getElementById('slCategory'), state.formType, preferredCatKey);
  }

  function setConfirmType(type, preferredCatKey) {
    var t = type === 'income' ? 'income' : 'expense';
    var btns = document.querySelectorAll('#slConfirmTypeToggle button');
    btns.forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-type') === t);
    });
    populateCategorySelect(document.getElementById('slConfirmCategory'), t, preferredCatKey);
    highlightSelectedCandidateChip();
  }

  function getConfirmType() {
    var active = document.querySelector('#slConfirmTypeToggle button.is-active');
    return (active && active.getAttribute('data-type') === 'income') ? 'income' : 'expense';
  }

  function highlightSelectedCandidateChip() {
    var curKey = (document.getElementById('slConfirmCategory') || {}).value || '';
    document.querySelectorAll('#slConfirmCandidates .sl-cand-chip').forEach(function (el) {
      el.classList.toggle('is-selected', el.getAttribute('data-cat-key') === curKey);
    });
  }

  function resetForm(keepDate) {
    state.editingId = '';
    state.editingCreatedAt = '';
    state.formInputMethod = 'manual';
    state.formAiConfidence = null;
    document.getElementById('slFormCard').classList.remove('is-editing');
    document.getElementById('slFormTitle').innerHTML = renderIcon('plus', 'pm-ni--chip') + '<span>新規記帳</span>';
    document.getElementById('slBtnSubmit').innerHTML = renderIcon('check', 'pm-ni--chip') + '<span>帳簿に登録</span>';
    document.getElementById('slBtnCancelEdit').style.display = 'none';
    var hint = document.getElementById('slFormAiHint');
    hint.style.display = 'none';
    hint.textContent = '';
    if (!keepDate) {
      document.getElementById('slDate').value = defaultEntryDate();
    }
    document.getElementById('slSummary').value = '';
    document.getElementById('slAmount').value = '';
    document.getElementById('slNote').value = '';
    hydrateIcons(document.getElementById('slFormCard'));
  }

  function pulseAppliedFields() {
    ['slDate', 'slCategory', 'slSummary', 'slAmount'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.classList.remove('sl-field-applied');
      void el.offsetWidth;
      el.classList.add('sl-field-applied');
      setTimeout(function () { el.classList.remove('sl-field-applied'); }, 2400);
    });
  }

  // ---- イベントバインド ----
  function bindEvents() {
    document.getElementById('slBtnClose').addEventListener('click', closeStatutoryLedgerModal);
    document.getElementById(MODAL_ID).addEventListener('click', function (ev) {
      if (ev.target === this) closeStatutoryLedgerModal();
    });

    document.querySelectorAll('[data-sl-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.tab = btn.getAttribute('data-sl-tab');
        renderAll();
      });
    });

    document.getElementById('slYearPrev').addEventListener('click', function () {
      state.year -= 1;
      loadEntries();
    });
    document.getElementById('slYearNext').addEventListener('click', function () {
      state.year += 1;
      loadEntries();
    });

    document.getElementById('slAiSamples').addEventListener('click', function (ev) {
      var chip = ev.target.closest('[data-sample]');
      if (!chip) return;
      var input = document.getElementById('slAiText');
      input.value = chip.getAttribute('data-sample') || '';
      input.focus();
    });

    document.getElementById('slAiParseBtn').addEventListener('click', runAiQuickParse);
    document.getElementById('slAiText').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
        runAiQuickParse();
      }
    });

    document.querySelectorAll('#slTypeToggle button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setFormType(btn.getAttribute('data-type'));
      });
    });

    document.getElementById('slBtnCancelEdit').addEventListener('click', function () {
      resetForm(false);
    });

    document.getElementById('slEntryForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      handleFormSubmit();
    });

    document.getElementById('slFilterType').addEventListener('change', function () {
      state.filterType = this.value;
      renderEntriesTable();
    });
    document.getElementById('slFilterCategory').addEventListener('change', function () {
      state.filterCategory = this.value;
      renderEntriesTable();
    });
    document.getElementById('slFilterKeyword').addEventListener('input', function () {
      state.filterKeyword = this.value;
      renderEntriesTable();
    });

    // 確認モーダル
    document.getElementById('slConfirmClose').addEventListener('click', closeConfirmModal);
    document.getElementById('slConfirmCancel').addEventListener('click', closeConfirmModal);
    document.getElementById(CONFIRM_MODAL_ID).addEventListener('click', function (ev) {
      if (ev.target === this) closeConfirmModal();
    });
    document.querySelectorAll('#slConfirmTypeToggle button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setConfirmType(btn.getAttribute('data-type'));
      });
    });
    document.getElementById('slConfirmCategory').addEventListener('change', highlightSelectedCandidateChip);
    document.getElementById('slConfirmCandidates').addEventListener('click', function (ev) {
      var chip = ev.target.closest('[data-cat-key]');
      if (!chip) return;
      var key = chip.getAttribute('data-cat-key');
      var def = CAT_MAP[key];
      if (!def) return;
      setConfirmType(def.entryType, def.key);
    });
    document.getElementById('slConfirmApply').addEventListener('click', applyConfirmToForm);
    document.getElementById('slConfirmSave').addEventListener('click', saveConfirmDirectly);

    // 印刷モーダル
    document.getElementById('slBtnPrint').addEventListener('click', openPrintModal);
    document.getElementById('slPrintClose').addEventListener('click', closePrintModal);
    document.getElementById('slPrintCancel').addEventListener('click', closePrintModal);
    document.getElementById(PRINT_MODAL_ID).addEventListener('click', function (ev) {
      if (ev.target === this) closePrintModal();
    });
    document.getElementById('slPrintExec').addEventListener('click', executePrint);

    global.addEventListener('afterprint', cleanupPrint);
  }

  // ---- データ読み込み ----
  function loadEntries() {
    state.loading = true;
    document.getElementById('slYearLabel').textContent = state.year + '年';
    var wrap = document.getElementById('slEntriesTableWrap');
    if (wrap && !state.entries.length) {
      wrap.innerHTML = '<div class="sl-empty">読み込み中...</div>';
    }
    return callApi('listStatutoryLedgerEntries', { year: state.year })
      .then(function (res) {
        state.entries = Array.isArray(res && res.items) ? res.items : [];
        state.orgName = String((res && res.orgName) || '').trim();
        state.storageMode = String((res && res.storageMode) || 'table');
        state.loading = false;
        renderAll();
      })
      .catch(function (err) {
        state.loading = false;
        showToast('帳簿データの読込に失敗しました: ' + (err && err.message ? err.message : err), true);
        renderAll();
      });
  }

  // ---- 描画 ----
  function renderAll() {
    document.getElementById('slYearLabel').textContent = state.year + '年';
    document.querySelectorAll('[data-sl-tab]').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-sl-tab') === state.tab);
    });
    document.getElementById('slViewEntries').style.display = state.tab === 'entries' ? '' : 'none';
    document.getElementById('slViewMonthly').style.display = state.tab === 'monthly' ? '' : 'none';

    var banner = document.getElementById('slStorageBanner');
    if (state.storageMode === 'org_settings_fallback') {
      banner.style.display = '';
      banner.innerHTML = '現在は互換ストレージモード（<code>org_settings</code>）で動作中です。本番DBへ <code>supabase/migrations/0021_statutory_ledger.sql</code> を適用すると専用テーブルへ保存されます。';
    } else {
      banner.style.display = 'none';
    }

    var stats = computeMonthlyStats(state.entries);
    renderMonthPills(stats);
    renderKpis(stats);
    renderEntriesTable();
    renderMonthlyTables(stats);
  }

  function renderMonthPills(stats) {
    var el = document.getElementById('slMonthPills');
    var html = '<button type="button" class="sl-month-pill' + (state.month === 0 ? ' is-active' : '') + '" data-month="0">年間 <span class="sl-pill-cnt">' + stats.total.count + '</span></button>';
    for (var m = 1; m <= 12; m++) {
      var cnt = stats.months[m - 1].count;
      html += '<button type="button" class="sl-month-pill' + (state.month === m ? ' is-active' : '') + '" data-month="' + m + '">' + m + '月 <span class="sl-pill-cnt">' + cnt + '</span></button>';
    }
    el.innerHTML = html;
    el.querySelectorAll('[data-month]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.month = Number(btn.getAttribute('data-month'));
        if (!state.editingId) {
          document.getElementById('slDate').value = defaultEntryDate();
        }
        renderAll();
      });
    });
  }

  function renderKpis(stats) {
    var scope = (state.month >= 1 && state.month <= 12) ? stats.months[state.month - 1] : stats.total;
    var periodLabel = state.month === 0 ? (state.year + '年 合計') : (state.year + '年' + state.month + '月');
    var balClass = scope.balance > 0 ? 'is-pos' : (scope.balance < 0 ? 'is-neg' : '');
    var balStr = (scope.balance > 0 ? '+' : '') + yen(scope.balance);

    document.getElementById('slKpiGrid').innerHTML = [
      '<div class="sl-kpi-card is-income">',
      '  <div class="sl-kpi-label">収入合計（' + esc(periodLabel) + '）</div>',
      '  <div class="sl-kpi-value">' + esc(yen(scope.incomeTotal)) + '</div>',
      '  <div class="sl-kpi-sub"><span>販売金額 ' + esc(yen(scope.sales)) + '</span><span>雑収入 ' + esc(yen(scope.miscIncome)) + '</span></div>',
      '</div>',
      '<div class="sl-kpi-card is-expense">',
      '  <div class="sl-kpi-label">経費合計（' + esc(periodLabel) + '）</div>',
      '  <div class="sl-kpi-value">' + esc(yen(scope.expenseTotal)) + '</div>',
      '  <div class="sl-kpi-sub"><span>登録件数 ' + scope.count + '件</span></div>',
      '</div>',
      '<div class="sl-kpi-card is-balance">',
      '  <div class="sl-kpi-label">差引金額（収入 − 経費）</div>',
      '  <div class="sl-kpi-value ' + balClass + '">' + esc(balStr) + '</div>',
      '  <div class="sl-kpi-sub"><span>' + (scope.balance >= 0 ? '黒字' : '赤字') + '</span></div>',
      '</div>'
    ].join('');
  }

  function renderEntriesTable() {
    var filtered = getFilteredEntries();
    var titleEl = document.getElementById('slListTitle');
    var cntEl = document.getElementById('slListCount');
    titleEl.textContent = state.month === 0 ? (state.year + '年 明細一覧') : (state.year + '年' + state.month + '月 明細一覧');
    cntEl.textContent = filtered.length + '件';

    var wrap = document.getElementById('slEntriesTableWrap');
    var catSumEl = document.getElementById('slMonthCatSummary');

    if (state.loading && !filtered.length) {
      wrap.innerHTML = '<div class="sl-empty">読み込み中...</div>';
      catSumEl.innerHTML = '';
      return;
    }

    if (!filtered.length) {
      wrap.innerHTML = '<div class="sl-empty">該当する記帳データはありません。上の「かんたん入力」または「新規記帳」から登録できます。</div>';
      catSumEl.innerHTML = '';
      return;
    }

    var rowsHtml = [];
    var incSum = 0;
    var expSum = 0;
    var curMonth = '';
    var mInc = 0;
    var mExp = 0;
    var catTotals = {};

    function flushMonthSubtotal(ymLabel) {
      if (state.month !== 0 || !ymLabel) return;
      rowsHtml.push(
        '<tr class="sl-subtotal-row">' +
          '<td colspan="3">' + esc(Number(ymLabel.slice(5, 7)) + '月 合計') + '</td>' +
          '<td class="sl-num">' + esc(yen(mInc)) + '</td>' +
          '<td class="sl-num">' + esc(yen(mExp)) + '</td>' +
          '<td></td>' +
        '</tr>'
      );
      mInc = 0;
      mExp = 0;
    }

    filtered.forEach(function (e) {
      var ym = String(e.entryDate || '').slice(0, 7);
      if (state.month === 0 && curMonth && curMonth !== ym) {
        flushMonthSubtotal(curMonth);
      }
      curMonth = ym;
      var amt = Math.round(Number(e.amount) || 0);
      var isInc = e.entryType === 'income';
      if (isInc) {
        incSum += amt;
        mInc += amt;
      } else {
        expSum += amt;
        mExp += amt;
      }
      catTotals[e.categoryKey] = (catTotals[e.categoryKey] || 0) + amt;

      var catLabel = e.categoryLabel || (CAT_MAP[e.categoryKey] ? CAT_MAP[e.categoryKey].label : e.categoryKey);
      rowsHtml.push(
        '<tr>' +
          '<td style="white-space:nowrap;">' + esc(formatDisplayDate(e.entryDate)) + '</td>' +
          '<td><div>' + esc(e.summary) + (e.inputMethod === 'ai_decision' ? '<span class="sl-ai-tag" title="Gemini Decisionで振り分け">AI</span>' : '') + '</div>' + (e.note ? '<div class="sl-row-note">' + esc(e.note) + '</div>' : '') + '</td>' +
          '<td><span class="sl-cat-badge ' + (isInc ? 'is-income' : 'is-expense') + '">' + esc(catLabel) + '</span></td>' +
          '<td class="sl-num sl-income-val">' + (isInc ? esc(yenBare(amt)) : '') + '</td>' +
          '<td class="sl-num sl-expense-val">' + (!isInc ? esc(yenBare(amt)) : '') + '</td>' +
          '<td style="white-space:nowrap;text-align:right;">' +
            '<button type="button" class="sl-btn sl-btn-sm" data-sl-edit="' + esc(e.id) + '" title="編集">編集</button> ' +
            '<button type="button" class="sl-btn sl-btn-sm sl-btn-danger" data-sl-del="' + esc(e.id) + '" title="削除">削除</button>' +
          '</td>' +
        '</tr>'
      );
    });

    if (state.month === 0 && curMonth) {
      flushMonthSubtotal(curMonth);
    }

    rowsHtml.push(
      '<tr class="sl-total-row">' +
        '<td colspan="3">' + esc(state.month === 0 ? '表示分 総合計' : (state.month + '月 合計')) + '（差引 ' + esc(yen(incSum - expSum)) + '）</td>' +
        '<td class="sl-num">' + esc(yen(incSum)) + '</td>' +
        '<td class="sl-num">' + esc(yen(expSum)) + '</td>' +
        '<td></td>' +
      '</tr>'
    );

    wrap.innerHTML = [
      '<table class="sl-table">',
      '  <thead><tr>',
      '    <th>日付</th>',
      '    <th>摘要</th>',
      '    <th>勘定科目</th>',
      '    <th class="sl-num">収入（円）</th>',
      '    <th class="sl-num">経費（円）</th>',
      '    <th style="text-align:right;">操作</th>',
      '  </tr></thead>',
      '  <tbody>' + rowsHtml.join('') + '</tbody>',
      '</table>'
    ].join('');

    wrap.querySelectorAll('[data-sl-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () { startEdit(btn.getAttribute('data-sl-edit')); });
    });
    wrap.querySelectorAll('[data-sl-del]').forEach(function (btn) {
      btn.addEventListener('click', function () { confirmDelete(btn.getAttribute('data-sl-del')); });
    });

    // 科目別内訳チップ
    var sumChips = CATEGORIES.filter(function (c) { return (catTotals[c.key] || 0) > 0; }).map(function (c) {
      return '<div class="sl-cat-summary-item ' + (c.entryType === 'income' ? 'is-income' : '') + '"><span>' + esc(c.label) + '</span><strong>' + esc(yen(catTotals[c.key])) + '</strong></div>';
    });
    catSumEl.innerHTML = sumChips.length
      ? '<div style="font-size:11.5px;font-weight:800;color:#475569;margin-top:12px;">表示分の科目別合計</div><div class="sl-cat-summary-grid">' + sumChips.join('') + '</div>'
      : '';
  }

  function renderMonthlyTables(stats) {
    // 1. 月別収支合計表
    var rows = stats.months.map(function (b) {
      var balCls = b.balance > 0 ? 'sl-income-val' : (b.balance < 0 ? 'sl-expense-val' : '');
      return '<tr class="sl-clickable-row" data-jump-month="' + b.month + '">' +
        '<td><strong>' + b.month + '月</strong></td>' +
        '<td class="sl-num' + (b.sales ? ' sl-income-val' : ' sl-zero') + '">' + (b.sales ? esc(yenBare(b.sales)) : '0') + '</td>' +
        '<td class="sl-num' + (b.miscIncome ? ' sl-income-val' : ' sl-zero') + '">' + (b.miscIncome ? esc(yenBare(b.miscIncome)) : '0') + '</td>' +
        '<td class="sl-num"><strong>' + esc(yenBare(b.incomeTotal)) + '</strong></td>' +
        '<td class="sl-num' + (b.expenseTotal ? ' sl-expense-val' : ' sl-zero') + '"><strong>' + esc(yenBare(b.expenseTotal)) + '</strong></td>' +
        '<td class="sl-num ' + balCls + '">' + esc((b.balance > 0 ? '+' : '') + yenBare(b.balance)) + '</td>' +
        '<td class="sl-num">' + b.count + '</td>' +
      '</tr>';
    });
    var t = stats.total;
    rows.push(
      '<tr class="sl-total-row">' +
        '<td>年間合計</td>' +
        '<td class="sl-num">' + esc(yenBare(t.sales)) + '</td>' +
        '<td class="sl-num">' + esc(yenBare(t.miscIncome)) + '</td>' +
        '<td class="sl-num">' + esc(yenBare(t.incomeTotal)) + '</td>' +
        '<td class="sl-num">' + esc(yenBare(t.expenseTotal)) + '</td>' +
        '<td class="sl-num">' + esc((t.balance > 0 ? '+' : '') + yenBare(t.balance)) + '</td>' +
        '<td class="sl-num">' + t.count + '</td>' +
      '</tr>'
    );

    var sumWrap = document.getElementById('slMonthlySummaryWrap');
    sumWrap.innerHTML = [
      '<table class="sl-table">',
      '  <thead><tr>',
      '    <th>月</th>',
      '    <th class="sl-num">販売金額</th>',
      '    <th class="sl-num">雑収入</th>',
      '    <th class="sl-num">収入合計</th>',
      '    <th class="sl-num">経費合計</th>',
      '    <th class="sl-num">差引金額</th>',
      '    <th class="sl-num">件数</th>',
      '  </tr></thead>',
      '  <tbody>' + rows.join('') + '</tbody>',
      '</table>'
    ].join('');
    sumWrap.querySelectorAll('[data-jump-month]').forEach(function (tr) {
      tr.addEventListener('click', function () {
        state.month = Number(tr.getAttribute('data-jump-month'));
        state.tab = 'entries';
        if (!state.editingId) document.getElementById('slDate').value = defaultEntryDate();
        renderAll();
      });
    });

    // 2. 月別 経費14科目マトリクス
    var mHead = '<th class="sl-sticky-col">月</th>' + EXPENSE_CATS.map(function (c) {
      return '<th class="sl-num" title="' + esc(c.label) + '">' + esc(c.shortLabel) + '</th>';
    }).join('') + '<th class="sl-num">経費合計</th>';

    var mRows = stats.months.map(function (b) {
      return '<tr>' +
        '<td class="sl-sticky-col">' + b.month + '月</td>' +
        EXPENSE_CATS.map(function (c) {
          var v = b.expenseByCat[c.key] || 0;
          return '<td class="sl-num' + (v ? '' : ' sl-zero') + '">' + (v ? esc(yenBare(v)) : '0') + '</td>';
        }).join('') +
        '<td class="sl-num"><strong>' + esc(yenBare(b.expenseTotal)) + '</strong></td>' +
      '</tr>';
    });
    mRows.push(
      '<tr class="sl-total-row">' +
        '<td class="sl-sticky-col">年間計</td>' +
        EXPENSE_CATS.map(function (c) {
          return '<td class="sl-num">' + esc(yenBare(t.expenseByCat[c.key] || 0)) + '</td>';
        }).join('') +
        '<td class="sl-num">' + esc(yenBare(t.expenseTotal)) + '</td>' +
      '</tr>'
    );

    document.getElementById('slExpenseMatrixWrap').innerHTML = [
      '<table class="sl-table sl-matrix-table">',
      '  <thead><tr>' + mHead + '</tr></thead>',
      '  <tbody>' + mRows.join('') + '</tbody>',
      '</table>'
    ].join('');
  }

  // ---- 手動記帳・編集・削除 ----
  function startEdit(id) {
    var entry = state.entries.find(function (e) { return e.id === id; });
    if (!entry) return;
    state.editingId = entry.id;
    state.editingCreatedAt = entry.createdAt || '';
    state.formInputMethod = entry.inputMethod || 'manual';
    state.formAiConfidence = entry.aiConfidence;

    document.getElementById('slFormCard').classList.add('is-editing');
    document.getElementById('slFormTitle').innerHTML = renderIcon('edit', 'pm-ni--chip') + '<span>記帳を編集中</span>';
    document.getElementById('slBtnSubmit').innerHTML = renderIcon('check', 'pm-ni--chip') + '<span>変更を保存</span>';
    document.getElementById('slBtnCancelEdit').style.display = '';
    document.getElementById('slDate').value = entry.entryDate;
    setFormType(entry.entryType, entry.categoryKey);
    document.getElementById('slSummary').value = entry.summary || '';
    document.getElementById('slAmount').value = String(entry.amount || 0);
    document.getElementById('slNote').value = entry.note || '';
    hydrateIcons(document.getElementById('slFormCard'));
    document.getElementById('slFormCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function confirmDelete(id) {
    var entry = state.entries.find(function (e) { return e.id === id; });
    if (!entry) return;
    var ok = global.confirm(entry.entryDate + '「' + entry.summary + '」(' + yen(entry.amount) + ') を削除しますか？');
    if (!ok) return;
    callApi('deleteStatutoryLedgerEntry', { id: id })
      .then(function () {
        if (state.editingId === id) resetForm(false);
        showToast('削除しました');
        return loadEntries();
      })
      .catch(function (err) {
        showToast('削除に失敗しました: ' + (err && err.message ? err.message : err), true);
      });
  }

  function handleFormSubmit() {
    if (state.saving) return;
    var entryDate = String(document.getElementById('slDate').value || '').trim();
    var categoryKey = String(document.getElementById('slCategory').value || '').trim();
    var summary = String(document.getElementById('slSummary').value || '').trim();
    var amount = parseAmountInput(document.getElementById('slAmount').value);
    var note = String(document.getElementById('slNote').value || '').trim();

    if (!entryDate) { showToast('日付を入力してください', true); return; }
    if (!summary) { showToast('摘要を入力してください', true); return; }
    if (!Number.isFinite(amount) || amount < 0) { showToast('金額は0以上の数値で入力してください', true); return; }

    var catDef = CAT_MAP[categoryKey];
    if (!catDef) { showToast('勘定科目を選択してください', true); return; }

    state.saving = true;
    var btn = document.getElementById('slBtnSubmit');
    btn.disabled = true;

    callApi('saveStatutoryLedgerEntry', {
      id: state.editingId || undefined,
      createdAt: state.editingCreatedAt || undefined,
      entryDate: entryDate,
      summary: summary,
      entryType: catDef.entryType,
      categoryKey: catDef.key,
      amount: amount,
      note: note,
      inputMethod: state.formInputMethod,
      aiConfidence: state.formAiConfidence,
      createdBy: currentUserName()
    })
      .then(function () {
        state.saving = false;
        btn.disabled = false;
        var savedYear = Number(entryDate.slice(0, 4));
        var wasEdit = !!state.editingId;
        resetForm(true);
        showToast(wasEdit ? '記帳内容を更新しました' : '帳簿に登録しました');
        if (savedYear && savedYear !== state.year) {
          state.year = savedYear;
        }
        return loadEntries();
      })
      .catch(function (err) {
        state.saving = false;
        btn.disabled = false;
        showToast('保存に失敗しました: ' + (err && err.message ? err.message : err), true);
      });
  }

  // ---- Gemini Decision 簡単入力 ----
  function runAiQuickParse() {
    if (state.parsing) return;
    var inputEl = document.getElementById('slAiText');
    var rawText = String(inputEl.value || '').trim();
    if (!rawText) {
      showToast('日付・摘要・金額を入力してください', true);
      inputEl.focus();
      return;
    }

    state.parsing = true;
    var btn = document.getElementById('slAiParseBtn');
    var origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span>判定中...</span>';

    var defDate = defaultEntryDate();
    callApi('parseStatutoryLedgerDecision', {
      text: rawText,
      defaultDate: defDate,
      defaultYear: state.year
    })
      .then(function (res) {
        state.parsing = false;
        btn.disabled = false;
        btn.innerHTML = origHtml;
        hydrateIcons(btn);
        openConfirmModal(Object.assign({}, res, { rawText: rawText, isLocalFallback: false }));
      })
      .catch(function (err) {
        state.parsing = false;
        btn.disabled = false;
        btn.innerHTML = origHtml;
        hydrateIcons(btn);
        var msg = String((err && err.message) || err || '');
        if (/未対応のaction|404|Failed to send|FunctionsHttpError|GEMINI_API_KEY/i.test(msg)) {
          var fb = parseLocalFallback(rawText, defDate, state.year);
          fb.fallbackMessage = 'Gemini Decision 2 プロキシ（gemini-proxy）が未反映または利用できないため、ローカル自動判別で下書きを作成しました。内容を確認・調整してください。';
          openConfirmModal(fb);
        } else {
          showToast('AI振り分けに失敗しました: ' + msg, true);
        }
      });
  }

  function openConfirmModal(result) {
    state.pendingConfirm = result;
    document.getElementById('slConfirmOrigin').textContent = '入力内容: 「' + (result.rawText || '') + '」';

    var metaParts = [];
    if (result.isLocalFallback) {
      metaParts.push('<span class="sl-ai-badge" style="background:#fef3c7;color:#92400e;border-color:#fcd34d;">ローカル判別</span>');
    } else {
      var modelLabel = result.model || 'gemini-decision-2';
      metaParts.push('<span class="sl-ai-badge">' + esc(modelLabel) + '</span>');
      if (result.confidence != null && isFinite(Number(result.confidence))) {
        metaParts.push('<span style="color:#4338ca;font-weight:700;">信頼度 ' + Math.round(Number(result.confidence) * 100) + '%</span>');
      }
    }
    document.getElementById('slConfirmMeta').innerHTML = metaParts.join('');

    var warns = [];
    if (result.fallbackMessage) warns.push(result.fallbackMessage);
    if (!result.dateDetected) warns.push('日付の明示がなかったため、基準日（' + result.entryDate + '）を仮設定しました。');
    if (!result.amountDetected || !(Number(result.amount) > 0)) warns.push('金額を自動検出できませんでした。金額欄を入力してください。');
    if (!result.isLocalFallback && result.confidence != null && Number(result.confidence) < 0.6) {
      warns.push('科目の確信度がやや低めです。下の候補やプルダウンでご確認ください。');
    }
    var warnEl = document.getElementById('slConfirmWarn');
    if (warns.length) {
      warnEl.style.display = '';
      warnEl.innerHTML = warns.map(function (w) { return '・' + esc(w); }).join('<br>');
    } else {
      warnEl.style.display = 'none';
    }

    var cands = Array.isArray(result.topChoices) ? result.topChoices : [];
    var candEl = document.getElementById('slConfirmCandidates');
    if (cands.length) {
      candEl.innerHTML = cands.map(function (c) {
        var probTxt = (c.probability != null && c.probability > 0) ? (' ' + Math.round(c.probability * 100) + '%') : '';
        return '<button type="button" class="sl-cand-chip" data-cat-key="' + esc(c.key) + '">' + esc(c.label + probTxt) + '</button>';
      }).join('');
    } else {
      candEl.innerHTML = '';
    }

    document.getElementById('slConfirmDate').value = result.entryDate || defaultEntryDate();
    document.getElementById('slConfirmAmount').value = (result.amount != null && Number(result.amount) > 0) ? String(result.amount) : '';
    document.getElementById('slConfirmSummary').value = result.summary || '';
    document.getElementById('slConfirmNote').value = '';
    setConfirmType(result.entryType || 'expense', result.categoryKey || 'misc_expense');

    document.getElementById(CONFIRM_MODAL_ID).classList.add('is-open');
  }

  function closeConfirmModal() {
    document.getElementById(CONFIRM_MODAL_ID).classList.remove('is-open');
  }

  function readConfirmValues() {
    var entryDate = String(document.getElementById('slConfirmDate').value || '').trim();
    var summary = String(document.getElementById('slConfirmSummary').value || '').trim();
    var categoryKey = String(document.getElementById('slConfirmCategory').value || '').trim();
    var catDef = CAT_MAP[categoryKey] || CAT_MAP.misc_expense;
    var amountRaw = document.getElementById('slConfirmAmount').value;
    var amount = parseAmountInput(amountRaw);
    var note = String(document.getElementById('slConfirmNote').value || '').trim();
    return {
      entryDate: entryDate,
      summary: summary,
      entryType: catDef.entryType,
      categoryKey: catDef.key,
      categoryLabel: catDef.label,
      amount: amount,
      amountRaw: amountRaw,
      note: note,
      aiConfidence: (state.pendingConfirm && !state.pendingConfirm.isLocalFallback && state.pendingConfirm.confidence != null)
        ? Number(state.pendingConfirm.confidence)
        : null
    };
  }

  function applyConfirmToForm() {
    var v = readConfirmValues();
    resetForm(true);
    state.formInputMethod = (state.pendingConfirm && !state.pendingConfirm.isLocalFallback) ? 'ai_decision' : 'manual';
    state.formAiConfidence = v.aiConfidence;

    document.getElementById('slDate').value = v.entryDate || defaultEntryDate();
    setFormType(v.entryType, v.categoryKey);
    document.getElementById('slSummary').value = v.summary || '';
    document.getElementById('slAmount').value = Number.isFinite(v.amount) && v.amount >= 0 ? String(v.amount) : '';
    document.getElementById('slNote').value = v.note || '';

    var hint = document.getElementById('slFormAiHint');
    hint.style.display = '';
    hint.textContent = '✨ 振り分け反映済み（内容を確認して「帳簿に登録」を押してください）';

    closeConfirmModal();
    state.tab = 'entries';
    renderAll();
    document.getElementById('slFormCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
    pulseAppliedFields();
    showToast('入力欄に振り分けました。確認後に登録してください');
  }

  function saveConfirmDirectly() {
    var v = readConfirmValues();
    if (!v.entryDate) { showToast('日付を入力してください', true); return; }
    if (!v.summary) { showToast('摘要を入力してください', true); return; }
    if (!Number.isFinite(v.amount) || v.amount < 0) { showToast('金額は0以上の数値で入力してください', true); return; }

    var btn = document.getElementById('slConfirmSave');
    btn.disabled = true;

    callApi('saveStatutoryLedgerEntry', {
      entryDate: v.entryDate,
      summary: v.summary,
      entryType: v.entryType,
      categoryKey: v.categoryKey,
      amount: v.amount,
      note: v.note,
      inputMethod: (state.pendingConfirm && !state.pendingConfirm.isLocalFallback) ? 'ai_decision' : 'manual',
      aiConfidence: v.aiConfidence,
      createdBy: currentUserName()
    })
      .then(function () {
        btn.disabled = false;
        closeConfirmModal();
        document.getElementById('slAiText').value = '';
        var savedYear = Number(v.entryDate.slice(0, 4));
        if (savedYear && savedYear !== state.year) state.year = savedYear;
        showToast('帳簿に登録しました');
        return loadEntries();
      })
      .catch(function (err) {
        btn.disabled = false;
        showToast('保存に失敗しました: ' + (err && err.message ? err.message : err), true);
      });
  }

  // ---- 印刷出力 ----
  function openPrintModal() {
    var targetMonth = state.month >= 1 && state.month <= 12 ? state.month : jstNow().m;
    var options = [
      { id: 'month_ledger', title: state.year + '年' + targetMonth + '月 法定帳簿（A4縦）', desc: '選択月の明細一覧・収入／経費合計・全科目内訳' },
      { id: 'year_ledger', title: state.year + '年 年間法定帳簿・全明細（A4縦）', desc: '1月〜12月の全明細を月別小計付きで出力' },
      { id: 'monthly_matrix', title: state.year + '年 月別収支・経費14科目集計表（A4横）', desc: '月ごとの収入（販売金額・雑収入）・経費合計と14科目内訳表' },
      { id: 'full_set', title: state.year + '年 年間フルセット（A4横）', desc: '月別収支・経費14科目集計表＋全月明細をまとめて出力' }
    ];
    document.getElementById('slPrintOptList').innerHTML = options.map(function (o) {
      return '<label class="sl-print-opt">' +
        '<input type="radio" name="slPrintMode" value="' + esc(o.id) + '"' + (state.printMode === o.id ? ' checked' : '') + '>' +
        '<div><div class="sl-print-opt-title">' + esc(o.title) + '</div><div class="sl-print-opt-desc">' + esc(o.desc) + '</div></div>' +
      '</label>';
    }).join('');
    document.getElementById(PRINT_MODAL_ID).classList.add('is-open');
  }

  function closePrintModal() {
    document.getElementById(PRINT_MODAL_ID).classList.remove('is-open');
  }

  function setPageOrientation(landscape) {
    var old = document.getElementById(PRINT_STYLE_ID);
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var st = document.createElement('style');
    st.id = PRINT_STYLE_ID;
    st.textContent = '@page { size: A4 ' + (landscape ? 'landscape' : 'portrait') + '; margin: 10mm; }';
    document.head.appendChild(st);
  }

  function buildPrintHeader(title, subtitle) {
    var today = jstNow().ymd;
    return '<div class="sl-print-header">' +
      '<div><h1>' + esc(title) + '</h1><div style="font-size:9pt;margin-top:2px;">' + esc(subtitle) + '</div></div>' +
      '<div class="sl-print-header-meta">' +
        (state.orgName ? ('<div><strong>' + esc(state.orgName) + '</strong></div>') : '') +
        '<div>出力日: ' + esc(today) + '</div>' +
      '</div>' +
    '</div>';
  }

  function buildPrintDetailTable(entries, withMonthlySubtotals) {
    if (!entries.length) {
      return '<div style="padding:12px;border:0.7px solid #444;text-align:center;font-size:9pt;">該当する記帳データはありません。</div>';
    }
    var rows = [];
    var incSum = 0;
    var expSum = 0;
    var curYm = '';
    var mInc = 0;
    var mExp = 0;
    var flush = function (ym) {
      if (!withMonthlySubtotals || !ym) return;
      rows.push('<tr class="subtotal"><td colspan="3">' + esc(Number(ym.slice(5, 7)) + '月 小計') + '</td><td class="num">' + esc(yenBare(mInc)) + '</td><td class="num">' + esc(yenBare(mExp)) + '</td><td></td></tr>');
      mInc = 0;
      mExp = 0;
    };
    entries.forEach(function (e) {
      var ym = String(e.entryDate || '').slice(0, 7);
      if (withMonthlySubtotals && curYm && curYm !== ym) flush(curYm);
      curYm = ym;
      var amt = Math.round(Number(e.amount) || 0);
      var isInc = e.entryType === 'income';
      if (isInc) { incSum += amt; mInc += amt; } else { expSum += amt; mExp += amt; }
      rows.push(
        '<tr>' +
          '<td class="center">' + esc(e.entryDate) + '</td>' +
          '<td>' + esc(e.summary) + '</td>' +
          '<td class="center">' + esc(e.categoryLabel || (CAT_MAP[e.categoryKey] ? CAT_MAP[e.categoryKey].label : '')) + '</td>' +
          '<td class="num">' + (isInc ? esc(yenBare(amt)) : '') + '</td>' +
          '<td class="num">' + (!isInc ? esc(yenBare(amt)) : '') + '</td>' +
          '<td>' + esc(e.note || '') + '</td>' +
        '</tr>'
      );
    });
    if (withMonthlySubtotals && curYm) flush(curYm);
    rows.push('<tr class="total"><td colspan="3">合計（差引 ' + esc(yen(incSum - expSum)) + '）</td><td class="num">' + esc(yenBare(incSum)) + '</td><td class="num">' + esc(yenBare(expSum)) + '</td><td></td></tr>');

    return '<table class="sl-print-table">' +
      '<thead><tr><th style="width:74px;">日付</th><th>摘要</th><th style="width:105px;">勘定科目</th><th style="width:82px;">収入（円）</th><th style="width:82px;">経費（円）</th><th style="width:110px;">備考</th></tr></thead>' +
      '<tbody>' + rows.join('') + '</tbody>' +
    '</table>';
  }

  function buildPrintSummaryTables(stats) {
    var sRows = stats.months.map(function (b) {
      return '<tr>' +
        '<td class="center"><strong>' + b.month + '月</strong></td>' +
        '<td class="num">' + esc(yenBare(b.sales)) + '</td>' +
        '<td class="num">' + esc(yenBare(b.miscIncome)) + '</td>' +
        '<td class="num"><strong>' + esc(yenBare(b.incomeTotal)) + '</strong></td>' +
        '<td class="num"><strong>' + esc(yenBare(b.expenseTotal)) + '</strong></td>' +
        '<td class="num">' + esc((b.balance > 0 ? '+' : '') + yenBare(b.balance)) + '</td>' +
      '</tr>';
    });
    var t = stats.total;
    sRows.push('<tr class="total"><td class="center">年間合計</td><td class="num">' + esc(yenBare(t.sales)) + '</td><td class="num">' + esc(yenBare(t.miscIncome)) + '</td><td class="num">' + esc(yenBare(t.incomeTotal)) + '</td><td class="num">' + esc(yenBare(t.expenseTotal)) + '</td><td class="num">' + esc((t.balance > 0 ? '+' : '') + yenBare(t.balance)) + '</td></tr>');

    var mHead = '<tr><th>月</th>' + EXPENSE_CATS.map(function (c) {
      return '<th>' + esc(c.shortLabel) + '</th>';
    }).join('') + '<th>経費計</th></tr>';
    var mRows = stats.months.map(function (b) {
      return '<tr><td class="center"><strong>' + b.month + '月</strong></td>' + EXPENSE_CATS.map(function (c) {
        return '<td class="num">' + esc(yenBare(b.expenseByCat[c.key] || 0)) + '</td>';
      }).join('') + '<td class="num"><strong>' + esc(yenBare(b.expenseTotal)) + '</strong></td></tr>';
    });
    mRows.push('<tr class="total"><td class="center">合計</td>' + EXPENSE_CATS.map(function (c) {
      return '<td class="num">' + esc(yenBare(t.expenseByCat[c.key] || 0)) + '</td>';
    }).join('') + '<td class="num">' + esc(yenBare(t.expenseTotal)) + '</td></tr>');

    return '<div class="sl-print-section-title">月別 収入・経費合計表</div>' +
      '<table class="sl-print-table"><thead><tr><th>月</th><th>販売金額</th><th>雑収入</th><th>収入合計</th><th>経費合計</th><th>差引金額</th></tr></thead><tbody>' + sRows.join('') + '</tbody></table>' +
      '<div class="sl-print-section-title">月別 経費14科目 内訳表</div>' +
      '<table class="sl-print-table is-compact"><thead>' + mHead + '</thead><tbody>' + mRows.join('') + '</tbody></table>';
  }

  function buildPrintKpis(scope) {
    return '<div class="sl-print-kpi-row">' +
      '<div class="sl-print-kpi">販売金額<strong>' + esc(yen(scope.sales)) + '</strong></div>' +
      '<div class="sl-print-kpi">雑収入<strong>' + esc(yen(scope.miscIncome)) + '</strong></div>' +
      '<div class="sl-print-kpi">収入合計<strong>' + esc(yen(scope.incomeTotal)) + '</strong></div>' +
      '<div class="sl-print-kpi">経費合計<strong>' + esc(yen(scope.expenseTotal)) + '</strong></div>' +
      '<div class="sl-print-kpi">差引金額<strong>' + esc((scope.balance > 0 ? '+' : '') + yen(scope.balance)) + '</strong></div>' +
    '</div>';
  }

  function buildPrintCatGrid(scope) {
    var cells = INCOME_CATS.map(function (c) {
      var v = c.key === 'sales' ? scope.sales : scope.miscIncome;
      return '<div class="sl-print-cat-cell"><span>' + esc(c.label) + '</span><strong>' + esc(yenBare(v)) + '</strong></div>';
    }).concat(EXPENSE_CATS.map(function (c) {
      return '<div class="sl-print-cat-cell"><span>' + esc(c.label) + '</span><strong>' + esc(yenBare(scope.expenseByCat[c.key] || 0)) + '</strong></div>';
    }));
    return '<div class="sl-print-section-title">勘定科目別合計（円）</div><div class="sl-print-cat-grid">' + cells.join('') + '</div>';
  }

  function executePrint() {
    var picked = document.querySelector('input[name="slPrintMode"]:checked');
    var mode = picked ? picked.value : 'month_ledger';
    state.printMode = mode;
    closePrintModal();

    var stats = computeMonthlyStats(state.entries);
    var targetMonth = state.month >= 1 && state.month <= 12 ? state.month : jstNow().m;
    var landscape = (mode === 'monthly_matrix' || mode === 'full_set');
    setPageOrientation(landscape);

    var html = '';
    if (mode === 'month_ledger') {
      var mEntries = state.entries.filter(function (e) {
        return Number(String(e.entryDate || '').slice(5, 7)) === targetMonth;
      });
      var mScope = stats.months[targetMonth - 1];
      html = '<div class="sl-print-page">' +
        buildPrintHeader('法定帳簿（収支明細表）', state.year + '年 ' + targetMonth + '月分') +
        buildPrintKpis(mScope) +
        buildPrintDetailTable(mEntries, false) +
        buildPrintCatGrid(mScope) +
      '</div>';
    } else if (mode === 'year_ledger') {
      html = '<div class="sl-print-page">' +
        buildPrintHeader('法定帳簿（年間収支明細）', state.year + '年 1月〜12月分') +
        buildPrintKpis(stats.total) +
        buildPrintDetailTable(state.entries, true) +
        buildPrintCatGrid(stats.total) +
      '</div>';
    } else if (mode === 'monthly_matrix') {
      html = '<div class="sl-print-page">' +
        buildPrintHeader('法定帳簿 月別収支・経費科目集計表', state.year + '年 1月〜12月分（単位：円）') +
        buildPrintKpis(stats.total) +
        buildPrintSummaryTables(stats) +
      '</div>';
    } else {
      html = '<div class="sl-print-page">' +
        buildPrintHeader('法定帳簿 年間集計表・明細', state.year + '年 1月〜12月分（単位：円）') +
        buildPrintKpis(stats.total) +
        buildPrintSummaryTables(stats) +
        '<div class="sl-print-page-break"></div>' +
        buildPrintHeader('法定帳簿（年間収支明細）', state.year + '年 1月〜12月分') +
        buildPrintDetailTable(state.entries, true) +
      '</div>';
    }

    var root = document.getElementById(PRINT_ROOT_ID);
    root.innerHTML = html;
    document.documentElement.classList.add('sl-printing');

    setTimeout(function () {
      try { global.print(); } catch (e) { cleanupPrint(); }
    }, 80);
  }

  function cleanupPrint() {
    document.documentElement.classList.remove('sl-printing');
    var root = document.getElementById(PRINT_ROOT_ID);
    if (root) root.innerHTML = '';
    var st = document.getElementById(PRINT_STYLE_ID);
    if (st && st.parentNode) st.parentNode.removeChild(st);
  }

  // ---- 公開API ----
  function openStatutoryLedgerModal() {
    ensureDom();
    document.getElementById(MODAL_ID).classList.add('is-open');
    loadEntries();
  }

  function closeStatutoryLedgerModal() {
    closeConfirmModal();
    closePrintModal();
    var modal = document.getElementById(MODAL_ID);
    if (modal) modal.classList.remove('is-open');
  }

  global.openStatutoryLedgerModal = openStatutoryLedgerModal;
  global.closeStatutoryLedgerModal = closeStatutoryLedgerModal;
  global.StatutoryLedger = {
    open: openStatutoryLedgerModal,
    close: closeStatutoryLedgerModal,
    categories: CATEGORIES,
    parseLocalFallback: parseLocalFallback
  };
})(typeof window !== 'undefined' ? window : this);
