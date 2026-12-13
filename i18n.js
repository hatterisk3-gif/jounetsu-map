/**
 * 情熱MAP 共通多言語エンジン (i18n.js)
 * - 対応言語: ja / en / vi / id / zh / ne / my / tl
 * - 静的辞書 (locales/<lang>.json) + パターン翻訳 + 既存 gemini-proxy バッチAI翻訳キャッシュ
 * - 端末保存 (localStorage + ブラウザ言語自動判定) + ログイン後 Supabase user_preferences 同期
 */
(function (global) {
  'use strict';

  if (global.PassionMapI18n && global.PassionMapI18n.__initialized) {
    return;
  }

  var STORAGE_LANG_KEY = 'passionMapLang';
  var STORAGE_LANG_EXPLICIT_KEY = 'passionMapLangExplicit';
  var STORAGE_LANG_UPDATED_AT_KEY = 'passionMapLangUpdatedAt';
  var STORAGE_AI_ENABLED_KEY = 'passionMapAiTranslateEnabled';
  var CACHE_PREFIX = 'passionMapI18nCache_';
  var CACHE_MAX_ENTRIES = 2000;
  var AI_BATCH_LIMIT = 40;
  var AI_DEBOUNCE_MS = 250;
  var AI_CIRCUIT_BREAKER_MS = 60000;

  var SUPPORTED_LANGS = [
    { code: 'ja', native: '日本語', sub: 'Japanese', flag: '🇯🇵', short: 'JA' },
    { code: 'en', native: 'English', sub: '英語', flag: '🇺🇸', short: 'EN' },
    { code: 'vi', native: 'Tiếng Việt', sub: 'ベトナム語', flag: '🇻🇳', short: 'VI' },
    { code: 'id', native: 'Bahasa Indonesia', sub: 'インドネシア語', flag: '🇮🇩', short: 'ID' },
    { code: 'zh', native: '中文 (简体)', sub: '中国語', flag: '🇨🇳', short: 'ZH' },
    { code: 'ne', native: 'नेपाली', sub: 'ネパール語', flag: '🇳🇵', short: 'NE' },
    { code: 'my', native: 'မြန်မာဘာသာ', sub: 'ミャンマー語', flag: '🇲🇲', short: 'MY' },
    { code: 'tl', native: 'Tagalog (Filipino)', sub: 'フィリピン語', flag: '🇵🇭', short: 'TL' }
  ];

  var LANG_MAP = {};
  SUPPORTED_LANGS.forEach(function (item) {
    LANG_MAP[item.code] = item;
  });

  var JP_REGEX = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;
  var SKIP_TAGS = {
    SCRIPT: true,
    STYLE: true,
    NOSCRIPT: true,
    TEMPLATE: true,
    CODE: true,
    PRE: true,
    TEXTAREA: true,
    SVG: true,
    CANVAS: true
  };
  var TARGET_ATTRS = ['placeholder', 'title', 'aria-label'];
  var BUTTON_INPUT_TYPES = { button: true, submit: true, reset: true };

  var MODAL_UI_TEXT = {
    ja: {
      title: '言語設定 / Language',
      displayLang: '表示言語',
      aiToggle: 'AI自動翻訳',
      aiDesc: 'お知らせ・メモ・マニュアル等の未翻訳テキストをAIで自動翻訳',
      cacheLabel: '翻訳キャッシュ',
      clearCache: 'キャッシュ削除',
      syncedAccount: 'アカウントと同期済み',
      savedDevice: '端末に保存済み（ログイン後にアカウント同期）',
      close: '閉じる',
      itemsUnit: '件'
    },
    en: {
      title: 'Language Settings',
      displayLang: 'Display Language',
      aiToggle: 'AI Auto-Translation',
      aiDesc: 'Auto-translate announcements, memos, and manuals with AI',
      cacheLabel: 'Translation Cache',
      clearCache: 'Clear Cache',
      syncedAccount: 'Synced with your account',
      savedDevice: 'Saved on device (syncs on login)',
      close: 'Close',
      itemsUnit: 'items'
    },
    vi: {
      title: 'Cài đặt Ngôn ngữ / Language',
      displayLang: 'Ngôn ngữ hiển thị',
      aiToggle: 'Dịch tự động AI',
      aiDesc: 'Tự động dịch thông báo, ghi chú, hướng dẫn bằng AI',
      cacheLabel: 'Bộ nhớ đệm dịch',
      clearCache: 'Xóa cache',
      syncedAccount: 'Đã đồng bộ với tài khoản',
      savedDevice: 'Đã lưu trên thiết bị (đồng bộ khi đăng nhập)',
      close: 'Đóng',
      itemsUnit: 'mục'
    },
    id: {
      title: 'Pengaturan Bahasa / Language',
      displayLang: 'Bahasa Tampilan',
      aiToggle: 'Terjemahan Otomatis AI',
      aiDesc: 'Terjemahkan pengumuman, memo, dan manual secara otomatis dengan AI',
      cacheLabel: 'Cache Terjemahan',
      clearCache: 'Hapus Cache',
      syncedAccount: 'Tersinkronisasi dengan akun',
      savedDevice: 'Tersimpan di perangkat (sinkron saat login)',
      close: 'Tutup',
      itemsUnit: 'item'
    },
    zh: {
      title: '语言设置 / Language',
      displayLang: '显示语言',
      aiToggle: 'AI 自动翻译',
      aiDesc: '使用 AI 自动翻译公告、备忘录、手册等未翻译文本',
      cacheLabel: '翻译缓存',
      clearCache: '清除缓存',
      syncedAccount: '已与账号同步',
      savedDevice: '已保存在设备（登录后自动同步）',
      close: '关闭',
      itemsUnit: '条'
    },
    ne: {
      title: 'भाषा सेटिङ / Language',
      displayLang: 'प्रदर्शन भाषा',
      aiToggle: 'AI स्वचालित अनुवाद',
      aiDesc: 'सूचना, मेमो र पुस्तिकाहरू AI द्वारा स्वचालित अनुवाद गर्नुहोस्',
      cacheLabel: 'अनुवाद क्यास',
      clearCache: 'क्यास हटाउनुहोस्',
      syncedAccount: 'खातासँग सिंक गरिएको',
      savedDevice: 'उपकरणमा सुरक्षित (लगइनपछि सिंक हुनेछ)',
      close: 'बन्द गर्नुहोस्',
      itemsUnit: 'वटा'
    },
    my: {
      title: 'ဘာသာစကား ဆက်တင် / Language',
      displayLang: 'ပြသမည့် ဘာသာစကား',
      aiToggle: 'AI အလိုအလျောက် ဘာသာပြန်',
      aiDesc: 'ကြေညာချက်၊ မှတ်စုနှင့် လမ်းညွှန်များကို AI ဖြင့် ဘာသာပြန်မည်',
      cacheLabel: 'ဘာသာပြန် မှတ်ဉာဏ်',
      clearCache: 'Cache ရှင်းရန်',
      syncedAccount: 'အကောင့်နှင့် ချိတ်ဆက်ပြီး',
      savedDevice: 'စက်တွင် သိမ်းထားသည် (လော့ဂ်အင်ဝင်ပြီး ချိတ်ဆက်မည်)',
      close: 'ပိတ်ရန်',
      itemsUnit: 'ခု'
    },
    tl: {
      title: 'Mga Setting ng Wika / Language',
      displayLang: 'Wika sa Screen',
      aiToggle: 'Awtomatikong Pagsasalin ng AI',
      aiDesc: 'Awtomatikong isalin ang mga anunsyo, memo, at manwal gamit ang AI',
      cacheLabel: 'Cache ng Pagsasalin',
      clearCache: 'Burahin ang Cache',
      syncedAccount: 'Naka-sync sa iyong account',
      savedDevice: 'Naka-save sa device (mag-si-sync sa login)',
      close: 'Isara',
      itemsUnit: 'item'
    }
  };

  var WEEKDAY_MAPS = {
    en: { '月': 'Mon', '火': 'Tue', '水': 'Wed', '木': 'Thu', '金': 'Fri', '土': 'Sat', '日': 'Sun' },
    vi: { '月': 'T2', '火': 'T3', '水': 'T4', '木': 'T5', '金': 'T6', '土': 'T7', '日': 'CN' },
    id: { '月': 'Sen', '火': 'Sel', '水': 'Rab', '木': 'Kam', '金': 'Jum', '土': 'Sab', '日': 'Min' },
    zh: { '月': '周一', '火': '周二', '水': '周三', '木': '周四', '金': '周五', '土': '周六', '日': '周日' },
    ne: { '月': 'सोम', '火': 'मंगल', '水': 'बुध', '木': 'बिही', '金': 'शुक्र', '土': 'शनि', '日': 'आइत' },
    my: { '月': 'တနင်္လာ', '火': 'အင်္ဂါ', '水': 'ဗုဒ္ဓဟူး', '木': 'ကြာသပတေး', '金': 'သောကြာ', '土': 'စနေ', '日': 'တနင်္ဂနွေ' },
    tl: { '月': 'Lun', '火': 'Mar', '水': 'Miy', '木': 'Huw', '金': 'Biy', '土': 'Sab', '日': 'Lin' }
  };

  var UNIT_LABELS = {
    en: { items: 'items', allPrefix: 'All ', hr: 'h', min: 'm', sec: 's', day: 'd', people: 'ppl', unit: 'units', spot: 'spots', times: 'x', sheet: 'pcs', row: 'beds' },
    vi: { items: 'mục', allPrefix: 'Tổng ', hr: ' giờ', min: ' phút', sec: ' giây', day: ' ngày', people: ' người', unit: ' chiếc', spot: ' điểm', times: ' lần', sheet: ' tờ', row: ' luống' },
    id: { items: 'item', allPrefix: 'Total ', hr: ' jam', min: ' mnt', sec: ' dtk', day: ' hari', people: ' org', unit: ' unit', spot: ' titik', times: 'x', sheet: ' lbr', row: ' bedeng' },
    zh: { items: '项', allPrefix: '共', hr: '小时', min: '分钟', sec: '秒', day: '天', people: '人', unit: '台', spot: '处', times: '次', sheet: '张', row: '条' },
    ne: { items: 'वटा', allPrefix: 'कुल ', hr: ' घण्टा', min: ' मिनेट', sec: ' सेकेन्ड', day: ' दिन', people: ' जना', unit: ' वटा', spot: ' स्थान', times: ' पटक', sheet: ' पाना', row: ' ड्याम' },
    my: { items: 'ခု', allPrefix: 'စုစုပေါင်း ', hr: ' နာရီ', min: ' မိနစ်', sec: ' စက္ကန့်', day: ' ရက်', people: ' ဦး', unit: ' စီး', spot: ' နေရာ', times: ' ကြိမ်', sheet: ' ရွက်', row: ' ဘောင်' },
    tl: { items: 'item', allPrefix: 'Lahat ', hr: ' oras', min: ' min', sec: ' seg', day: ' araw', people: ' tao', unit: ' yunit', spot: ' lugar', times: ' beses', sheet: ' piraso', row: ' pila' }
  };

  function safeStorageGet(key) {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
      }
    } catch (e) {}
  }

  function safeStorageRemove(key) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch (e) {}
  }

  function normalizeLangCode(raw) {
    if (!raw) return '';
    var code = String(raw).trim().toLowerCase().replace(/_/g, '-');
    if (!code) return '';
    if (LANG_MAP[code]) return code;
    var base = code.split('-')[0];
    if (base === 'fil') return 'tl';
    if (base === 'in') return 'id';
    if (LANG_MAP[base]) return base;
    return '';
  }

  function detectAssetVersion() {
    try {
      if (typeof document === 'undefined') return '';
      var cur = document.currentScript;
      var src = cur && cur.getAttribute ? cur.getAttribute('src') : '';
      if (!src) {
        var scripts = document.querySelectorAll ? document.querySelectorAll('script[src]') : [];
        for (var i = 0; i < scripts.length; i++) {
          var s = scripts[i].getAttribute('src') || '';
          if (s.indexOf('i18n.js') >= 0) {
            src = s;
            break;
          }
        }
      }
      var m = String(src || '').match(/[?&]v=([^&#]+)/);
      return m ? m[1] : '';
    } catch (e) {
      return '';
    }
  }

  function resolveInitialState() {
    var urlLang = '';
    try {
      var search = global.location && typeof global.location.search === 'string'
        ? global.location.search
        : '';
      if (search && typeof URLSearchParams !== 'undefined') {
        var sp = new URLSearchParams(search);
        urlLang = normalizeLangCode(sp.get('lang'));
      }
    } catch (e) {}

    if (urlLang) {
      safeStorageSet(STORAGE_LANG_KEY, urlLang);
      safeStorageSet(STORAGE_LANG_EXPLICIT_KEY, '1');
      safeStorageSet(STORAGE_LANG_UPDATED_AT_KEY, new Date().toISOString());
      return { lang: urlLang, urlOverride: urlLang };
    }

    var saved = normalizeLangCode(safeStorageGet(STORAGE_LANG_KEY));
    if (saved) {
      return { lang: saved, urlOverride: '' };
    }

    try {
      if (typeof navigator !== 'undefined') {
        var list = [];
        if (Array.isArray(navigator.languages)) {
          list = list.concat(navigator.languages);
        }
        if (navigator.language) {
          list.push(navigator.language);
        }
        for (var i = 0; i < list.length; i++) {
          var matched = normalizeLangCode(list[i]);
          if (matched) {
            return { lang: matched, urlOverride: '' };
          }
        }
      }
    } catch (e2) {}

    return { lang: 'ja', urlOverride: '' };
  }

  var initialState_ = resolveInitialState();
  var currentLang_ = initialState_.lang;
  var urlLangOverride_ = initialState_.urlOverride;
  var aiTranslateEnabled_ = safeStorageGet(STORAGE_AI_ENABLED_KEY) !== '0';
  var assetVersion_ = detectAssetVersion();

  var dicts_ = { ja: {} };
  var dictPromises_ = {};
  var aiCacheByLang_ = {};
  var pendingAiTexts_ = {};
  var aiFlushTimer_ = null;
  var aiInFlightCount_ = 0;
  var aiCircuitUntil_ = 0;
  var syncInFlight_ = false;
  var accountSynced_ = false;

  var origTextMap_ = typeof WeakMap === 'function' ? new WeakMap() : null;
  var lastWrittenTextMap_ = typeof WeakMap === 'function' ? new WeakMap() : null;
  var origAttrMap_ = typeof WeakMap === 'function' ? new WeakMap() : null;
  var lastWrittenAttrMap_ = typeof WeakMap === 'function' ? new WeakMap() : null;
  var origTitle_ = null;
  var lastWrittenTitle_ = null;

  var observer_ = null;
  var pendingRoots_ = [];
  var rafScheduled_ = false;
  var isApplying_ = false;
  var modalOpen_ = false;

  function applyDocumentLangAttr(lang) {
    try {
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.lang = lang || 'ja';
      }
    } catch (e) {}
  }

  applyDocumentLangAttr(currentLang_);

  function loadAiCacheMap(lang) {
    if (aiCacheByLang_[lang]) return aiCacheByLang_[lang];
    var map = new Map();
    try {
      var raw = safeStorageGet(CACHE_PREFIX + lang);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (var i = 0; i < parsed.length; i++) {
            var pair = parsed[i];
            if (Array.isArray(pair) && pair.length >= 2 && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
              map.set(pair[0], pair[1]);
            }
          }
        } else if (parsed && typeof parsed === 'object') {
          Object.keys(parsed).forEach(function (k) {
            if (typeof parsed[k] === 'string') {
              map.set(k, parsed[k]);
            }
          });
        }
      }
    } catch (e) {}
    aiCacheByLang_[lang] = map;
    return map;
  }

  function saveAiCacheMap(lang) {
    var map = aiCacheByLang_[lang];
    if (!map) return;
    while (map.size > CACHE_MAX_ENTRIES) {
      var oldestKey = map.keys().next().value;
      map.delete(oldestKey);
    }
    try {
      var entries = [];
      map.forEach(function (val, key) {
        entries.push([key, val]);
      });
      safeStorageSet(CACHE_PREFIX + lang, JSON.stringify(entries));
    } catch (e) {
      // QuotaExceeded 等でもアプリ動作を止めない
      while (map.size > Math.floor(CACHE_MAX_ENTRIES / 2)) {
        var k = map.keys().next().value;
        map.delete(k);
      }
      try {
        var slim = [];
        map.forEach(function (v, k2) { slim.push([k2, v]); });
        safeStorageSet(CACHE_PREFIX + lang, JSON.stringify(slim));
      } catch (e2) {}
    }
  }

  function getAiCacheEntry(lang, key) {
    var map = loadAiCacheMap(lang);
    if (!map.has(key)) return '';
    var val = map.get(key);
    // LRU 更新
    map.delete(key);
    map.set(key, val);
    return val;
  }

  function setAiCacheEntry(lang, key, val) {
    if (!lang || lang === 'ja' || !key || !val) return;
    var map = loadAiCacheMap(lang);
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    while (map.size > CACHE_MAX_ENTRIES) {
      var oldest = map.keys().next().value;
      map.delete(oldest);
    }
  }

  function getCacheCount(lang) {
    if (!lang || lang === 'ja') return 0;
    return loadAiCacheMap(lang).size;
  }

  function normalizeWs(str) {
    return String(str == null ? '' : str).replace(/\s+/g, ' ').trim();
  }

  function splitAffixes(norm) {
    // 先頭の絵文字・記号・中黒・箇条書き等と、末尾の (v1.23) / v1.23 / 矢印 / 省略記号 / コロンを分離
    var prefixRe = /^((?:[\u2600-\u27BF\u2B00-\u2BFF\uFE00-\uFE0F\u200D]|[\uD83C-\uDBFF][\uDC00-\uDFFF]|[・＋+×✓↩←→▶▼▲■□●○◆◇★☆※\s])+)/;
    var suffixRe = /(\s*(?:\(?v\d+(?:\.\d+)+\)?|[▼▲…]+|\.{3}|[：:]|\s*→))$/i;

    var prefix = '';
    var body = norm;
    var pm = prefixRe.exec(body);
    if (pm && pm[1] && pm[1].length < body.length) {
      prefix = pm[1];
      body = body.slice(prefix.length);
    }

    var suffix = '';
    var sm = suffixRe.exec(body);
    if (sm && sm[1] && sm[1].length < body.length) {
      suffix = sm[1];
      body = body.slice(0, body.length - suffix.length).trim();
    }

    return { prefix: prefix, core: body, suffix: suffix };
  }

  function translateDynamicPatterns(core, lang) {
    var u = UNIT_LABELS[lang];
    var wMap = WEEKDAY_MAPS[lang];
    if (!u || !wMap) return '';

    // 曜日付き・単体曜日 (月)〜(日)
    var replaced = core;
    var didChange = false;

    // YYYY年M月D日
    replaced = replaced.replace(/(\d{4})年(\d{1,2})月(\d{1,2})日/g, function (_, y, m, d) {
      didChange = true;
      if (lang === 'zh') return y + '年' + m + '月' + d + '日';
      return y + '/' + ('0' + m).slice(-2) + '/' + ('0' + d).slice(-2);
    });
    // M月D日
    replaced = replaced.replace(/(\d{1,2})月(\d{1,2})日/g, function (_, m, d) {
      didChange = true;
      if (lang === 'zh') return m + '月' + d + '日';
      return m + '/' + d;
    });
    // YYYY年M月
    replaced = replaced.replace(/(\d{4})年(\d{1,2})月/g, function (_, y, m) {
      didChange = true;
      if (lang === 'zh') return y + '年' + m + '月';
      return y + '/' + ('0' + m).slice(-2);
    });
    // (月)〜(日)
    replaced = replaced.replace(/[（(]([月火水木金土日])[）)]/g, function (_, wd) {
      didChange = true;
      return '(' + (wMap[wd] || wd) + ')';
    });

    // 全N件 / N件 / N時間M分 / N時間 / N分 / N秒 / N日 / N名 / N人 / N台 / N箇所 / N回 / N枚 / N本
    replaced = replaced.replace(/(^|\s)全\s*(\d[\d,]*)\s*件(?=\s|$|[）)」、。])/g, function (_, sp, n) {
      didChange = true;
      return sp + u.allPrefix + n + (lang === 'zh' ? u.items : ' ' + u.items);
    });
    replaced = replaced.replace(/(\d[\d,]*)\s*件/g, function (_, n) {
      didChange = true;
      return n + (lang === 'zh' ? u.items : ' ' + u.items);
    });
    replaced = replaced.replace(/(\d+)\s*時間\s*(\d+)\s*分/g, function (_, h, m) {
      didChange = true;
      return h + u.hr + (lang === 'zh' ? '' : ' ') + m + u.min;
    });
    replaced = replaced.replace(/(\d+)\s*時間/g, function (_, h) {
      didChange = true;
      return h + u.hr;
    });
    replaced = replaced.replace(/(\d+)\s*分/g, function (_, m) {
      didChange = true;
      return m + u.min;
    });
    replaced = replaced.replace(/(\d+)\s*秒/g, function (_, s) {
      didChange = true;
      return s + u.sec;
    });
    replaced = replaced.replace(/(\d+)\s*日/g, function (_, d) {
      didChange = true;
      return d + u.day;
    });
    replaced = replaced.replace(/(\d+)\s*[名人]/g, function (match, p) {
      didChange = true;
      return p + (lang === 'zh' ? u.people : ' ' + u.people);
    });
    replaced = replaced.replace(/(\d+)\s*台/g, function (_, n) {
      didChange = true;
      return n + u.unit;
    });
    replaced = replaced.replace(/(\d+)\s*箇所/g, function (_, n) {
      didChange = true;
      return n + u.spot;
    });
    replaced = replaced.replace(/(\d+)\s*回/g, function (_, n) {
      didChange = true;
      return n + u.times;
    });
    replaced = replaced.replace(/(\d+)\s*枚/g, function (_, n) {
      didChange = true;
      return n + u.sheet;
    });
    replaced = replaced.replace(/(\d+)\s*本/g, function (_, n) {
      didChange = true;
      return n + u.row;
    });

    if (didChange && !JP_REGEX.test(replaced)) {
      return replaced;
    }
    if (didChange && lang === 'zh') {
      return replaced;
    }
    return '';
  }

  function preserveOuterWhitespace(raw, translated) {
    var lead = (raw.match(/^\s*/) || [''])[0];
    var trail = (raw.match(/\s*$/) || [''])[0];
    return lead + translated + trail;
  }

  function resolveFromDictAndPatterns(rawText, lang) {
    if (!lang || lang === 'ja') return rawText;
    var norm = normalizeWs(rawText);
    if (!norm || !JP_REGEX.test(norm)) return '';

    var dict = dicts_[lang];
    if (dict) {
      // Stage 1: 完全一致
      if (Object.prototype.hasOwnProperty.call(dict, norm) && dict[norm]) {
        return preserveOuterWhitespace(rawText, dict[norm]);
      }

      // Stage 2: 絵文字/記号プレフィックス & バージョン/末尾記号サフィックス分離
      var parts = splitAffixes(norm);
      if (parts.core) {
        if (parts.suffix && Object.prototype.hasOwnProperty.call(dict, parts.core + parts.suffix) && dict[parts.core + parts.suffix]) {
          return preserveOuterWhitespace(rawText, parts.prefix + dict[parts.core + parts.suffix]);
        }
        if (Object.prototype.hasOwnProperty.call(dict, parts.core) && dict[parts.core]) {
          var translatedCore = dict[parts.core];
          var suffixToAdd = parts.suffix;
          if (suffixToAdd && translatedCore.slice(-suffixToAdd.length) === suffixToAdd) {
            suffixToAdd = '';
          }
          return preserveOuterWhitespace(rawText, parts.prefix + translatedCore + suffixToAdd);
        }
      }
    }

    // Stage 2b: 動的パターン（日付・曜日・件数・時間）
    var parts2 = splitAffixes(norm);
    var dynWhole = translateDynamicPatterns(norm, lang);
    if (dynWhole) {
      return preserveOuterWhitespace(rawText, dynWhole);
    }
    if (parts2.core && parts2.core !== norm) {
      var dynCore = translateDynamicPatterns(parts2.core, lang);
      if (dynCore) {
        return preserveOuterWhitespace(rawText, parts2.prefix + dynCore + parts2.suffix);
      }
    }

    // Stage 3: ローカルキャッシュ
    var cached = getAiCacheEntry(lang, norm);
    if (cached) {
      return preserveOuterWhitespace(rawText, cached);
    }
    if (parts2.core && parts2.core !== norm) {
      var cachedCore = getAiCacheEntry(lang, parts2.core);
      if (cachedCore) {
        return preserveOuterWhitespace(rawText, parts2.prefix + cachedCore + parts2.suffix);
      }
    }

    return '';
  }

  function translateSync(rawText) {
    if (currentLang_ === 'ja' || !rawText) return rawText;
    var resolved = resolveFromDictAndPatterns(String(rawText), currentLang_);
    return resolved || String(rawText);
  }

  function canUseAiTranslation() {
    if (currentLang_ === 'ja' || !aiTranslateEnabled_) return false;
    if (Date.now() < aiCircuitUntil_) return false;
    var bridge = global.PassionMapSupabaseBridge;
    if (!bridge || typeof bridge.translateTexts !== 'function') return false;
    if (typeof bridge.getAccessToken === 'function' && !bridge.getAccessToken()) return false;
    return true;
  }

  function updateSpinnerState() {
    try {
      if (typeof document === 'undefined') return;
      var els = document.querySelectorAll('[data-pm-i18n-trigger="1"]');
      for (var i = 0; i < els.length; i++) {
        if (aiInFlightCount_ > 0) {
          els[i].classList.add('pm-i18n-translating');
        } else {
          els[i].classList.remove('pm-i18n-translating');
        }
      }
    } catch (e) {}
  }

  function queueAiTranslation(normText) {
    if (!canUseAiTranslation()) return;
    if (!normText || normText.length > 1200 || !JP_REGEX.test(normText)) return;
    if (getAiCacheEntry(currentLang_, normText)) return;
    pendingAiTexts_[normText] = true;
    if (aiFlushTimer_) return;
    aiFlushTimer_ = setTimeout(flushAiQueue, AI_DEBOUNCE_MS);
  }

  async function flushAiQueue() {
    aiFlushTimer_ = null;
    if (!canUseAiTranslation()) {
      pendingAiTexts_ = {};
      return;
    }

    var targetLang = currentLang_;
    var keys = Object.keys(pendingAiTexts_);
    pendingAiTexts_ = {};
    if (!keys.length) return;

    var bridge = global.PassionMapSupabaseBridge;
    for (var offset = 0; offset < keys.length; offset += AI_BATCH_LIMIT) {
      var chunk = keys.slice(offset, offset + AI_BATCH_LIMIT);
      if (!chunk.length) break;
      aiInFlightCount_ += 1;
      updateSpinnerState();
      try {
        var res = await bridge.translateTexts({
          targetLang: targetLang,
          texts: chunk
        });
        var map = res && res.translations && typeof res.translations === 'object'
          ? res.translations
          : {};
        var added = 0;
        Object.keys(map).forEach(function (src) {
          var tr = typeof map[src] === 'string' ? map[src].trim() : '';
          if (src && tr) {
            setAiCacheEntry(targetLang, src, tr);
            added += 1;
          }
        });
        if (added > 0) {
          saveAiCacheMap(targetLang);
          if (currentLang_ === targetLang) {
            scheduleApply(typeof document !== 'undefined' ? document.body : null);
          }
          if (modalOpen_) {
            refreshModalContent();
          }
        }
      } catch (err) {
        aiCircuitUntil_ = Date.now() + AI_CIRCUIT_BREAKER_MS;
        break;
      } finally {
        aiInFlightCount_ = Math.max(0, aiInFlightCount_ - 1);
        updateSpinnerState();
      }
    }
  }

  function isExcludedElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS[el.tagName]) return true;
    if (el.id === 'pmI18nModal' || el.id === 'pmI18nFab') return true;
    if (el.getAttribute) {
      if (el.getAttribute('data-no-i18n') != null) return true;
      if (el.getAttribute('translate') === 'no') return true;
      var ce = el.getAttribute('contenteditable');
      if (ce === '' || ce === 'true') return true;
    }
    if (el.classList) {
      if (
        el.classList.contains('notranslate') ||
        el.classList.contains('leaflet-tile-pane') ||
        el.classList.contains('leaflet-overlay-pane')
      ) {
        return true;
      }
    }
    return false;
  }

  function hasExcludedAncestor(node) {
    var cur = node && node.nodeType === 1 ? node : (node ? node.parentNode : null);
    while (cur && cur.nodeType === 1) {
      if (isExcludedElement(cur)) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  function ensureOptionValuePreserved(textNode, origText) {
    try {
      var parent = textNode.parentNode;
      if (parent && parent.nodeType === 1 && parent.tagName === 'OPTION') {
        if (!parent.hasAttribute('value')) {
          parent.setAttribute('value', normalizeWs(origText));
        }
      }
    } catch (e) {}
  }

  function processTextNode(node) {
    if (!node || node.nodeType !== 3) return;
    if (hasExcludedAncestor(node)) return;

    var curVal = node.nodeValue || '';
    var trackedOrig = origTextMap_ ? origTextMap_.get(node) : undefined;
    var trackedWritten = lastWrittenTextMap_ ? lastWrittenTextMap_.get(node) : undefined;

    if (currentLang_ === 'ja') {
      if (trackedOrig !== undefined && curVal === trackedWritten && curVal !== trackedOrig) {
        node.nodeValue = trackedOrig;
      }
      if (lastWrittenTextMap_) lastWrittenTextMap_.delete(node);
      return;
    }

    var origText;
    if (trackedOrig === undefined) {
      if (!JP_REGEX.test(curVal)) return;
      origText = curVal;
      if (origTextMap_) origTextMap_.set(node, origText);
    } else if (curVal !== trackedWritten && JP_REGEX.test(curVal)) {
      // アプリ JS が内容を更新した場合
      origText = curVal;
      if (origTextMap_) origTextMap_.set(node, origText);
    } else {
      origText = trackedOrig;
    }

    if (!origText || !JP_REGEX.test(origText)) return;

    var norm = normalizeWs(origText);
    if (!norm) return;

    var translated = resolveFromDictAndPatterns(origText, currentLang_);
    if (translated) {
      ensureOptionValuePreserved(node, origText);
      if (node.nodeValue !== translated) {
        node.nodeValue = translated;
      }
      if (lastWrittenTextMap_) lastWrittenTextMap_.set(node, translated);
    } else {
      if (curVal !== origText && curVal === trackedWritten) {
        node.nodeValue = origText;
      }
      if (lastWrittenTextMap_) lastWrittenTextMap_.set(node, node.nodeValue);
      queueAiTranslation(norm);
    }
  }

  function getAttrStore(map, el) {
    if (!map) return null;
    var store = map.get(el);
    if (!store) {
      store = {};
      map.set(el, store);
    }
    return store;
  }

  function processElementAttributes(el) {
    if (!el || el.nodeType !== 1) return;
    if (hasExcludedAncestor(el)) return;

    var attrs = TARGET_ATTRS.slice();
    if (el.tagName === 'INPUT') {
      var tp = String((el.getAttribute && el.getAttribute('type')) || 'text').toLowerCase();
      if (BUTTON_INPUT_TYPES[tp]) {
        attrs.push('value');
      }
    }

    var origStore = getAttrStore(origAttrMap_, el);
    var writtenStore = getAttrStore(lastWrittenAttrMap_, el);

    for (var i = 0; i < attrs.length; i++) {
      var attr = attrs[i];
      if (!el.hasAttribute || !el.hasAttribute(attr)) continue;
      var curVal = el.getAttribute(attr) || '';
      var trackedOrig = origStore ? origStore[attr] : undefined;
      var trackedWritten = writtenStore ? writtenStore[attr] : undefined;

      if (currentLang_ === 'ja') {
        if (trackedOrig !== undefined && curVal === trackedWritten && curVal !== trackedOrig) {
          el.setAttribute(attr, trackedOrig);
        }
        if (writtenStore) delete writtenStore[attr];
        continue;
      }

      var origVal;
      if (trackedOrig === undefined) {
        if (!JP_REGEX.test(curVal)) continue;
        origVal = curVal;
        if (origStore) origStore[attr] = origVal;
      } else if (curVal !== trackedWritten && JP_REGEX.test(curVal)) {
        origVal = curVal;
        if (origStore) origStore[attr] = origVal;
      } else {
        origVal = trackedOrig;
      }

      if (!origVal || !JP_REGEX.test(origVal)) continue;
      var norm = normalizeWs(origVal);
      if (!norm) continue;

      var translated = resolveFromDictAndPatterns(origVal, currentLang_);
      if (translated) {
        if (curVal !== translated) {
          el.setAttribute(attr, translated);
        }
        if (writtenStore) writtenStore[attr] = translated;
      } else {
        if (curVal !== origVal && curVal === trackedWritten) {
          el.setAttribute(attr, origVal);
        }
        if (writtenStore) writtenStore[attr] = el.getAttribute(attr);
        queueAiTranslation(norm);
      }
    }
  }

  function processDocumentTitle() {
    try {
      if (typeof document === 'undefined') return;
      var curTitle = document.title || '';
      if (currentLang_ === 'ja') {
        if (origTitle_ != null && curTitle === lastWrittenTitle_ && curTitle !== origTitle_) {
          document.title = origTitle_;
        }
        lastWrittenTitle_ = null;
        return;
      }
      if (origTitle_ == null || (curTitle !== lastWrittenTitle_ && JP_REGEX.test(curTitle))) {
        if (JP_REGEX.test(curTitle)) {
          origTitle_ = curTitle;
        }
      }
      if (!origTitle_ || !JP_REGEX.test(origTitle_)) return;
      var translated = resolveFromDictAndPatterns(origTitle_, currentLang_);
      if (translated) {
        if (document.title !== translated) {
          document.title = translated;
        }
        lastWrittenTitle_ = translated;
      } else {
        queueAiTranslation(normalizeWs(origTitle_));
      }
    } catch (e) {}
  }

  function walkAndApply(root) {
    if (!root) return;
    if (root.nodeType === 3) {
      processTextNode(root);
      return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 11 && root.nodeType !== 9) return;
    if (root.nodeType === 1) {
      if (isExcludedElement(root)) return;
      processElementAttributes(root);
    }

    var children = root.childNodes;
    if (!children || !children.length) return;
    for (var i = 0; i < children.length; i++) {
      var ch = children[i];
      if (ch.nodeType === 3) {
        processTextNode(ch);
      } else if (ch.nodeType === 1) {
        walkAndApply(ch);
      }
    }
  }

  function applyTranslationsToRoots(roots) {
    if (typeof document === 'undefined') return;
    isApplying_ = true;
    try {
      processDocumentTitle();
      if (!roots || !roots.length) {
        if (document.body) walkAndApply(document.body);
      } else {
        for (var i = 0; i < roots.length; i++) {
          if (roots[i]) walkAndApply(roots[i]);
        }
      }
    } finally {
      isApplying_ = false;
    }
  }

  function scheduleApply(root) {
    if (root) {
      if (pendingRoots_.indexOf(root) < 0) {
        pendingRoots_.push(root);
      }
    } else if (typeof document !== 'undefined' && document.body) {
      pendingRoots_ = [document.body];
    }
    if (rafScheduled_) return;
    rafScheduled_ = true;
    var runner = function () {
      rafScheduled_ = false;
      var batch = pendingRoots_.slice();
      pendingRoots_ = [];
      applyTranslationsToRoots(batch);
    };
    if (typeof global.requestAnimationFrame === 'function') {
      global.requestAnimationFrame(runner);
    } else {
      setTimeout(runner, 16);
    }
  }

  function syncObserverState() {
    if (typeof document === 'undefined' || typeof MutationObserver !== 'function') return;
    if (currentLang_ === 'ja') {
      if (observer_) {
        observer_.disconnect();
      }
      return;
    }
    if (!document.body) return;
    if (!observer_) {
      observer_ = new MutationObserver(function (mutations) {
        if (isApplying_ || currentLang_ === 'ja') return;
        for (var i = 0; i < mutations.length; i++) {
          var m = mutations[i];
          if (m.type === 'characterData') {
            scheduleApply(m.target);
          } else if (m.type === 'attributes') {
            scheduleApply(m.target);
          } else if (m.type === 'childList' && m.addedNodes) {
            for (var j = 0; j < m.addedNodes.length; j++) {
              scheduleApply(m.addedNodes[j]);
            }
          }
        }
      });
    }
    observer_.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: TARGET_ATTRS
    });
  }

  function loadLocaleDict(lang) {
    if (!lang || lang === 'ja') return Promise.resolve({});
    if (dicts_[lang]) return Promise.resolve(dicts_[lang]);
    if (dictPromises_[lang]) return dictPromises_[lang];

    if (typeof fetch !== 'function') {
      dicts_[lang] = {};
      return Promise.resolve(dicts_[lang]);
    }

    var url = 'locales/' + encodeURIComponent(lang) + '.json' +
      (assetVersion_ ? ('?v=' + encodeURIComponent(assetVersion_)) : '');

    dictPromises_[lang] = fetch(url, { cache: 'default' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (json) {
        dicts_[lang] = (json && typeof json === 'object') ? json : {};
        return dicts_[lang];
      })
      .catch(function () {
        dicts_[lang] = dicts_[lang] || {};
        return dicts_[lang];
      });

    return dictPromises_[lang];
  }

  function installDialogWrappers() {
    try {
      if (typeof global.alert === 'function' && !global.alert.__pmI18nWrapped) {
        var origAlert = global.alert;
        var wrappedAlert = function (msg) {
          var out = msg;
          if (currentLang_ !== 'ja' && typeof msg === 'string') {
            out = translateSync(msg);
          }
          return origAlert.call(global, out);
        };
        wrappedAlert.__pmI18nWrapped = true;
        global.alert = wrappedAlert;
      }
      if (typeof global.confirm === 'function' && !global.confirm.__pmI18nWrapped) {
        var origConfirm = global.confirm;
        var wrappedConfirm = function (msg) {
          var out = msg;
          if (currentLang_ !== 'ja' && typeof msg === 'string') {
            out = translateSync(msg);
          }
          return origConfirm.call(global, out);
        };
        wrappedConfirm.__pmI18nWrapped = true;
        global.confirm = wrappedConfirm;
      }
    } catch (e) {}
  }

  function injectStyles() {
    try {
      if (typeof document === 'undefined' || !document.head) return;
      if (document.getElementById('pmI18nStyle')) return;
      var style = document.createElement('style');
      style.id = 'pmI18nStyle';
      style.textContent = [
        '.pm-i18n-top-btn {',
        '  display: inline-flex; align-items: center; gap: 4px;',
        '  padding: 6px 10px; border-radius: 999px;',
        '  border: 1px solid rgba(255,255,255,0.22);',
        '  background: rgba(255,255,255,0.1); color: #fff;',
        '  font-size: 12px; font-weight: 700; cursor: pointer;',
        '  line-height: 1.2; white-space: nowrap;',
        '}',
        '.pm-i18n-top-btn:hover { background: rgba(255,255,255,0.18); }',
        '.pm-i18n-login-wrap {',
        '  display: flex; justify-content: flex-end; margin-bottom: 6px;',
        '}',
        '.pm-i18n-login-btn {',
        '  display: inline-flex; align-items: center; gap: 5px;',
        '  padding: 4px 10px; border-radius: 999px;',
        '  border: 1px solid #d0d7de; background: #f8fafc; color: #1e293b;',
        '  font-size: 12px; font-weight: 700; cursor: pointer;',
        '}',
        '.pm-i18n-fab {',
        '  position: fixed; left: 10px; bottom: 10px; z-index: 2147482000;',
        '  display: inline-flex; align-items: center; gap: 5px;',
        '  height: 28px; padding: 0 10px; border-radius: 999px;',
        '  border: 1px solid rgba(255,255,255,0.25);',
        '  background: rgba(15, 23, 42, 0.86); color: #f8fafc;',
        '  backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);',
        '  box-shadow: 0 2px 8px rgba(0,0,0,0.3);',
        '  font-family: sans-serif; font-size: 12px; font-weight: 700;',
        '  cursor: pointer; user-select: none;',
        '}',
        '.pm-i18n-fab.pm-has-backend-badge { bottom: 44px; }',
        '.pm-i18n-translating::after {',
        '  content: ""; display: inline-block; width: 10px; height: 10px;',
        '  border: 2px solid currentColor; border-top-color: transparent;',
        '  border-radius: 50%; margin-left: 4px;',
        '  animation: pmI18nSpin 0.8s linear infinite;',
        '}',
        '@keyframes pmI18nSpin { to { transform: rotate(360deg); } }',
        '.pm-i18n-modal {',
        '  position: fixed; inset: 0; z-index: 2147483500;',
        '  background: rgba(0, 0, 0, 0.62); display: none;',
        '  align-items: center; justify-content: center; padding: 16px;',
        '  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;',
        '}',
        '.pm-i18n-modal.is-open { display: flex; }',
        '.pm-i18n-card {',
        '  width: 100%; max-width: 440px; max-height: 90vh; overflow-y: auto;',
        '  background: #1e293b; color: #f8fafc; border: 1px solid #334155;',
        '  border-radius: 14px; padding: 18px; box-shadow: 0 12px 36px rgba(0,0,0,0.5);',
        '}',
        '.pm-i18n-head {',
        '  display: flex; align-items: center; justify-content: space-between;',
        '  margin-bottom: 12px;',
        '}',
        '.pm-i18n-head h3 { margin: 0; font-size: 16px; font-weight: 800; }',
        '.pm-i18n-close {',
        '  background: rgba(255,255,255,0.1); border: none; color: #e2e8f0;',
        '  width: 30px; height: 30px; border-radius: 8px; font-size: 18px;',
        '  cursor: pointer; line-height: 1;',
        '}',
        '.pm-i18n-sec-label {',
        '  font-size: 11px; font-weight: 700; color: #94a3b8; margin: 10px 0 8px;',
        '}',
        '.pm-i18n-grid {',
        '  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;',
        '}',
        '.pm-i18n-lang-btn {',
        '  display: flex; align-items: center; gap: 9px; text-align: left;',
        '  padding: 10px 11px; border-radius: 10px;',
        '  border: 1px solid #334155; background: #0f172a; color: #f1f5f9;',
        '  cursor: pointer; transition: border-color 0.15s, background 0.15s;',
        '}',
        '.pm-i18n-lang-btn:hover { border-color: #64748b; }',
        '.pm-i18n-lang-btn.is-active {',
        '  border-color: #22c55e; background: rgba(34, 197, 94, 0.16);',
        '}',
        '.pm-i18n-flag { font-size: 20px; line-height: 1; flex-shrink: 0; }',
        '.pm-i18n-lang-names { min-width: 0; }',
        '.pm-i18n-lang-native { font-size: 13px; font-weight: 700; line-height: 1.25; }',
        '.pm-i18n-lang-sub { font-size: 11px; color: #94a3b8; margin-top: 2px; }',
        '.pm-i18n-box {',
        '  margin-top: 14px; padding: 12px; border-radius: 10px;',
        '  background: #0f172a; border: 1px solid #334155;',
        '}',
        '.pm-i18n-toggle-row {',
        '  display: flex; align-items: center; justify-content: space-between; gap: 10px;',
        '}',
        '.pm-i18n-toggle-title { font-size: 13px; font-weight: 700; }',
        '.pm-i18n-toggle-desc { font-size: 11px; color: #94a3b8; margin-top: 4px; line-height: 1.4; }',
        '.pm-i18n-switch { width: 42px; height: 24px; accent-color: #22c55e; cursor: pointer; flex-shrink: 0; }',
        '.pm-i18n-foot {',
        '  margin-top: 10px; padding-top: 10px; border-top: 1px solid #1e293b;',
        '  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;',
        '  font-size: 11px; color: #94a3b8;',
        '}',
        '.pm-i18n-clear-btn {',
        '  padding: 5px 10px; border-radius: 6px; border: 1px solid #475569;',
        '  background: #1e293b; color: #e2e8f0; font-size: 11px; font-weight: 700; cursor: pointer;',
        '}',
        '.pm-i18n-sync-status { margin-top: 10px; font-size: 11px; color: #86efac; text-align: center; }',
        '@media print { #pmI18nFab, #pmI18nModal, .pm-i18n-top-btn { display: none !important; } }'
      ].join('\n');
      document.head.appendChild(style);
    } catch (e) {}
  }

  function updateTriggerLabels() {
    try {
      if (typeof document === 'undefined') return;
      var info = LANG_MAP[currentLang_] || LANG_MAP.ja;
      var triggers = document.querySelectorAll('[data-pm-i18n-trigger="1"]');
      for (var i = 0; i < triggers.length; i++) {
        var el = triggers[i];
        var mode = el.getAttribute('data-pm-i18n-mode');
        if (mode === 'menu') {
          el.textContent = '🌐 ' + (currentLang_ === 'ja' ? '言語 / Language' : (info.native + ' (' + info.short + ')'));
        } else {
          el.textContent = '🌐 ' + info.short;
        }
      }
      var fab = document.getElementById('pmI18nFab');
      if (fab) {
        if (document.getElementById('passionMapBackendBadge')) {
          fab.classList.add('pm-has-backend-badge');
        } else {
          fab.classList.remove('pm-has-backend-badge');
        }
      }
    } catch (e) {}
  }

  function refreshModalContent() {
    try {
      if (typeof document === 'undefined') return;
      var modal = document.getElementById('pmI18nModal');
      if (!modal) return;

      var t = MODAL_UI_TEXT[currentLang_] || MODAL_UI_TEXT.ja;
      var titleEl = modal.querySelector('#pmI18nModalTitle');
      if (titleEl) titleEl.textContent = '🌐 ' + t.title;

      var secEl = modal.querySelector('#pmI18nSecLabel');
      if (secEl) secEl.textContent = t.displayLang;

      var aiTitleEl = modal.querySelector('#pmI18nAiTitle');
      if (aiTitleEl) aiTitleEl.textContent = t.aiToggle;

      var aiDescEl = modal.querySelector('#pmI18nAiDesc');
      if (aiDescEl) aiDescEl.textContent = t.aiDesc;

      var aiChk = modal.querySelector('#pmI18nAiCheckbox');
      if (aiChk) aiChk.checked = aiTranslateEnabled_;

      var cacheInfoEl = modal.querySelector('#pmI18nCacheCount');
      if (cacheInfoEl) {
        cacheInfoEl.textContent = t.cacheLabel + ': ' + getCacheCount(currentLang_) + ' ' + t.itemsUnit;
      }

      var clearBtn = modal.querySelector('#pmI18nClearBtn');
      if (clearBtn) clearBtn.textContent = t.clearCache;

      var syncEl = modal.querySelector('#pmI18nSyncStatus');
      if (syncEl) {
        var bridge = global.PassionMapSupabaseBridge;
        var loggedIn = !!(bridge && typeof bridge.getAccessToken === 'function' && bridge.getAccessToken());
        syncEl.textContent = (loggedIn && accountSynced_) ? ('☁️ ' + t.syncedAccount) : ('💾 ' + t.savedDevice);
      }

      var langBtns = modal.querySelectorAll('.pm-i18n-lang-btn');
      for (var i = 0; i < langBtns.length; i++) {
        var code = langBtns[i].getAttribute('data-lang');
        if (code === currentLang_) {
          langBtns[i].classList.add('is-active');
        } else {
          langBtns[i].classList.remove('is-active');
        }
      }
    } catch (e) {}
  }

  function ensureModalElement() {
    if (typeof document === 'undefined' || !document.body) return null;
    var existing = document.getElementById('pmI18nModal');
    if (existing) return existing;

    var modal = document.createElement('div');
    modal.id = 'pmI18nModal';
    modal.className = 'pm-i18n-modal';
    modal.setAttribute('data-no-i18n', '1');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'pmI18nModalTitle');
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) closeModal();
    });

    var gridHtml = SUPPORTED_LANGS.map(function (item) {
      return (
        '<button type="button" class="pm-i18n-lang-btn" data-lang="' + item.code + '">' +
        '<span class="pm-i18n-flag" aria-hidden="true">' + item.flag + '</span>' +
        '<span class="pm-i18n-lang-names">' +
        '<div class="pm-i18n-lang-native">' + item.native + '</div>' +
        '<div class="pm-i18n-lang-sub">' + item.sub + '</div>' +
        '</span>' +
        '</button>'
      );
    }).join('');

    modal.innerHTML =
      '<div class="pm-i18n-card" data-no-i18n="1">' +
      '<div class="pm-i18n-head">' +
      '<h3 id="pmI18nModalTitle">🌐 Language Settings</h3>' +
      '<button type="button" class="pm-i18n-close" id="pmI18nCloseBtn" aria-label="Close">×</button>' +
      '</div>' +
      '<div class="pm-i18n-sec-label" id="pmI18nSecLabel">Display Language</div>' +
      '<div class="pm-i18n-grid">' + gridHtml + '</div>' +
      '<div class="pm-i18n-box">' +
      '<div class="pm-i18n-toggle-row">' +
      '<div>' +
      '<div class="pm-i18n-toggle-title" id="pmI18nAiTitle">AI Auto-Translation</div>' +
      '<div class="pm-i18n-toggle-desc" id="pmI18nAiDesc"></div>' +
      '</div>' +
      '<input type="checkbox" class="pm-i18n-switch" id="pmI18nAiCheckbox">' +
      '</div>' +
      '<div class="pm-i18n-foot">' +
      '<span id="pmI18nCacheCount"></span>' +
      '<button type="button" class="pm-i18n-clear-btn" id="pmI18nClearBtn"></button>' +
      '</div>' +
      '</div>' +
      '<div class="pm-i18n-sync-status" id="pmI18nSyncStatus"></div>' +
      '</div>';

    document.body.appendChild(modal);

    var closeBtn = modal.querySelector('#pmI18nCloseBtn');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);

    var langBtns = modal.querySelectorAll('.pm-i18n-lang-btn');
    for (var i = 0; i < langBtns.length; i++) {
      langBtns[i].addEventListener('click', function () {
        var code = this.getAttribute('data-lang');
        setLang(code, { userInitiated: true });
        closeModal();
      });
    }

    var aiChk = modal.querySelector('#pmI18nAiCheckbox');
    if (aiChk) {
      aiChk.addEventListener('change', function () {
        setAiTranslateEnabled(!!this.checked, { userInitiated: true });
      });
    }

    var clearBtn = modal.querySelector('#pmI18nClearBtn');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        clearCache();
        refreshModalContent();
      });
    }

    refreshModalContent();
    return modal;
  }

  function openModal() {
    var modal = ensureModalElement();
    if (!modal) return;
    modalOpen_ = true;
    refreshModalContent();
    modal.classList.add('is-open');
  }

  function closeModal() {
    var modal = typeof document !== 'undefined' ? document.getElementById('pmI18nModal') : null;
    modalOpen_ = false;
    if (modal) modal.classList.remove('is-open');
  }

  function mountSwitcherUI() {
    try {
      if (typeof document === 'undefined' || !document.body) return;
      injectStyles();

      var hasHeaderOrMenu = false;

      // 1. index.html .top-right-actions
      var topActions = document.querySelector('.top-right-actions');
      if (topActions) {
        hasHeaderOrMenu = true;
        if (!topActions.querySelector('[data-pm-i18n-trigger="1"]')) {
          var topBtn = document.createElement('button');
          topBtn.type = 'button';
          topBtn.className = 'pm-i18n-top-btn';
          topBtn.setAttribute('data-pm-i18n-trigger', '1');
          topBtn.setAttribute('data-no-i18n', '1');
          topBtn.setAttribute('aria-label', 'Language Settings');
          topBtn.addEventListener('click', openModal);
          topActions.insertBefore(topBtn, topActions.firstChild);
        }
      }

      // 2. #accountMenuDropdown (worker.html, admin.html, schedule.html, etc.)
      var accountMenu = document.getElementById('accountMenuDropdown');
      if (accountMenu) {
        hasHeaderOrMenu = true;
        if (!accountMenu.querySelector('[data-pm-i18n-trigger="1"]')) {
          var menuBtn = document.createElement('button');
          menuBtn.type = 'button';
          menuBtn.setAttribute('data-pm-i18n-trigger', '1');
          menuBtn.setAttribute('data-pm-i18n-mode', 'menu');
          menuBtn.setAttribute('data-no-i18n', '1');
          menuBtn.style.cssText = 'display:block;width:100%;text-align:left;padding:10px 12px;border:none;background:#fff;color:#1e293b;font-size:13px;font-weight:bold;cursor:pointer;border-top:1px solid #f0f0f0;';
          menuBtn.addEventListener('click', function () {
            try {
              if (typeof global.closeAccountMenu === 'function') global.closeAccountMenu();
            } catch (e) {}
            openModal();
          });

          // ログアウトボタンの直前に挿入
          var buttons = accountMenu.querySelectorAll('button');
          var logoutBtn = null;
          for (var i = 0; i < buttons.length; i++) {
            var oc = String(buttons[i].getAttribute('onclick') || '');
            if (oc.indexOf('executeLogout') >= 0 || oc.indexOf('logout') >= 0) {
              logoutBtn = buttons[i];
              break;
            }
          }
          if (logoutBtn) {
            accountMenu.insertBefore(menuBtn, logoutBtn);
          } else {
            accountMenu.appendChild(menuBtn);
          }
        }
      }

      // 3. #loginScreen .login-box (未ログイン作業者向け)
      var loginBox = document.querySelector('#loginScreen .login-box');
      if (loginBox && !loginBox.querySelector('[data-pm-i18n-trigger="1"]')) {
        var wrap = document.createElement('div');
        wrap.className = 'pm-i18n-login-wrap';
        wrap.setAttribute('data-no-i18n', '1');
        var loginBtn = document.createElement('button');
        loginBtn.type = 'button';
        loginBtn.className = 'pm-i18n-login-btn';
        loginBtn.setAttribute('data-pm-i18n-trigger', '1');
        loginBtn.setAttribute('data-no-i18n', '1');
        loginBtn.addEventListener('click', openModal);
        wrap.appendChild(loginBtn);
        loginBox.insertBefore(wrap, loginBox.firstChild);
      }

      // 4. 上記どちらもない画面には左下フローティングピルを表示
      if (!hasHeaderOrMenu && !document.getElementById('pmI18nFab')) {
        var fab = document.createElement('button');
        fab.type = 'button';
        fab.id = 'pmI18nFab';
        fab.className = 'pm-i18n-fab';
        fab.setAttribute('data-pm-i18n-trigger', '1');
        fab.setAttribute('data-no-i18n', '1');
        fab.setAttribute('aria-label', 'Language Settings');
        fab.addEventListener('click', openModal);
        document.body.appendChild(fab);
      }

      updateTriggerLabels();
    } catch (e) {}
  }

  async function savePreferenceToServer(lang, aiEnabled) {
    try {
      var bridge = global.PassionMapSupabaseBridge;
      if (!bridge || typeof bridge.saveUserLanguagePreference !== 'function') return;
      if (typeof bridge.getAccessToken === 'function' && !bridge.getAccessToken()) return;
      var res = await bridge.saveUserLanguagePreference({
        lang: lang,
        aiTranslateEnabled: aiEnabled
      });
      if (res && res.saved) {
        accountSynced_ = true;
        if (res.updatedAt) {
          safeStorageSet(STORAGE_LANG_UPDATED_AT_KEY, String(res.updatedAt));
        }
        if (modalOpen_) refreshModalContent();
      }
    } catch (e) {}
  }

  async function syncPreferenceFromServer() {
    if (syncInFlight_) return;
    var bridge = global.PassionMapSupabaseBridge;
    if (!bridge || typeof bridge.getUserLanguagePreference !== 'function') return;
    if (typeof bridge.getAccessToken === 'function' && !bridge.getAccessToken()) {
      accountSynced_ = false;
      return;
    }

    syncInFlight_ = true;
    try {
      var pref = await bridge.getUserLanguagePreference();
      if (!pref || !pref.loggedIn || pref.unavailable) return;

      if (urlLangOverride_) {
        await savePreferenceToServer(urlLangOverride_, aiTranslateEnabled_);
        urlLangOverride_ = '';
        return;
      }

      var serverLang = normalizeLangCode(pref.lang);
      var localExplicit = safeStorageGet(STORAGE_LANG_EXPLICIT_KEY) === '1';
      var localUpdatedRaw = safeStorageGet(STORAGE_LANG_UPDATED_AT_KEY) || '';
      var localUpdatedMs = localUpdatedRaw ? Date.parse(localUpdatedRaw) : 0;
      var serverUpdatedMs = pref.updatedAt ? Date.parse(pref.updatedAt) : 0;

      if (serverLang) {
        var serverIsNewer = !localExplicit || !localUpdatedMs || (serverUpdatedMs && serverUpdatedMs >= localUpdatedMs);
        if (serverIsNewer) {
          accountSynced_ = true;
          if (typeof pref.aiTranslateEnabled === 'boolean' && pref.aiTranslateEnabled !== aiTranslateEnabled_) {
            aiTranslateEnabled_ = pref.aiTranslateEnabled;
            safeStorageSet(STORAGE_AI_ENABLED_KEY, aiTranslateEnabled_ ? '1' : '0');
          }
          if (serverLang !== currentLang_) {
            await setLang(serverLang, { fromServer: true, serverUpdatedAt: pref.updatedAt });
          } else {
            if (pref.updatedAt) safeStorageSet(STORAGE_LANG_UPDATED_AT_KEY, String(pref.updatedAt));
            if (modalOpen_) refreshModalContent();
          }
        } else {
          await savePreferenceToServer(currentLang_, aiTranslateEnabled_);
        }
      } else if (localExplicit || currentLang_ !== 'ja') {
        await savePreferenceToServer(currentLang_, aiTranslateEnabled_);
      }
    } catch (e) {
    } finally {
      syncInFlight_ = false;
    }
  }

  async function setLang(lang, opts) {
    opts = opts || {};
    var next = normalizeLangCode(lang) || 'ja';
    var changed = next !== currentLang_;
    currentLang_ = next;
    applyDocumentLangAttr(next);

    safeStorageSet(STORAGE_LANG_KEY, next);
    if (opts.userInitiated) {
      safeStorageSet(STORAGE_LANG_EXPLICIT_KEY, '1');
      safeStorageSet(STORAGE_LANG_UPDATED_AT_KEY, new Date().toISOString());
      urlLangOverride_ = '';
    } else if (opts.fromServer) {
      safeStorageSet(STORAGE_LANG_EXPLICIT_KEY, '1');
      if (opts.serverUpdatedAt) {
        safeStorageSet(STORAGE_LANG_UPDATED_AT_KEY, String(opts.serverUpdatedAt));
      }
    }

    pendingAiTexts_ = {};
    if (aiFlushTimer_) {
      clearTimeout(aiFlushTimer_);
      aiFlushTimer_ = null;
    }

    if (next !== 'ja') {
      await loadLocaleDict(next);
    }

    syncObserverState();
    applyTranslationsToRoots(null);
    updateTriggerLabels();
    if (modalOpen_) refreshModalContent();

    if (opts.userInitiated) {
      savePreferenceToServer(next, aiTranslateEnabled_);
    }

    try {
      if (changed && typeof global.dispatchEvent === 'function' && typeof global.CustomEvent === 'function') {
        global.dispatchEvent(new global.CustomEvent('passionmap:lang-changed', { detail: { lang: next } }));
      }
    } catch (e) {}

    return next;
  }

  function setAiTranslateEnabled(enabled, opts) {
    opts = opts || {};
    aiTranslateEnabled_ = !!enabled;
    safeStorageSet(STORAGE_AI_ENABLED_KEY, aiTranslateEnabled_ ? '1' : '0');
    if (aiTranslateEnabled_ && currentLang_ !== 'ja') {
      applyTranslationsToRoots(null);
    }
    if (opts.userInitiated) {
      safeStorageSet(STORAGE_LANG_UPDATED_AT_KEY, new Date().toISOString());
      savePreferenceToServer(currentLang_, aiTranslateEnabled_);
    }
    if (modalOpen_) refreshModalContent();
    return aiTranslateEnabled_;
  }

  function clearCache(lang) {
    var targets = lang ? [lang] : SUPPORTED_LANGS.map(function (x) { return x.code; });
    targets.forEach(function (code) {
      if (code === 'ja') return;
      delete aiCacheByLang_[code];
      safeStorageRemove(CACHE_PREFIX + code);
    });
    if (currentLang_ !== 'ja') {
      applyTranslationsToRoots(null);
    }
  }

  function bootstrap() {
    installDialogWrappers();
    mountSwitcherUI();

    if (currentLang_ !== 'ja') {
      loadLocaleDict(currentLang_).then(function () {
        syncObserverState();
        applyTranslationsToRoots(null);
        updateTriggerLabels();
      });
    } else {
      syncObserverState();
    }

    if (typeof global.addEventListener === 'function') {
      global.addEventListener('passionmap:bridge-ready', function () {
        syncPreferenceFromServer();
      });
      global.addEventListener('passionmap:session-changed', function () {
        syncPreferenceFromServer();
      });
    }
    syncPreferenceFromServer();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootstrap);
    } else {
      bootstrap();
    }
  }

  global.PassionMapI18n = {
    __initialized: true,
    getLang: function () { return currentLang_; },
    setLang: setLang,
    getSupportedLangs: function () { return SUPPORTED_LANGS.slice(); },
    t: translateSync,
    translateSync: translateSync,
    openModal: openModal,
    closeModal: closeModal,
    setAiTranslateEnabled: setAiTranslateEnabled,
    isAiTranslateEnabled: function () { return aiTranslateEnabled_; },
    clearCache: clearCache,
    refresh: function () {
      mountSwitcherUI();
      applyTranslationsToRoots(null);
    },
    syncFromServer: syncPreferenceFromServer,
    // テスト・デバッグ用内部フック
    _setDictForTest: function (lang, dict) {
      dicts_[lang] = dict || {};
    },
    _applyNowForTest: function (root) {
      applyTranslationsToRoots(root ? [root] : null);
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
