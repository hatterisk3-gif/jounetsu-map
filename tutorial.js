(function (global) {
  'use strict';

  var STORAGE_PREFIX = 'passionMapTutorialSeen_v1_';

  var TUTORIAL_DEFS = {
    worker: {
      theme: 'light',
      appName: '作業員用MAP',
      steps: [
        {
          icon: '🌿',
          title: '作業員用MAPへようこそ',
          body: '圃場の確認、作業記録、生育写真の撮影、在庫・機械のチェックを地図上からかんたんに行えます。',
          hint: 'いつでもマイページの「📖 チュートリアルをもう一度見る」から再表示できます。'
        },
        {
          selector: '#searchInput',
          icon: '🔍',
          title: '圃場・看板・住所を検索',
          body: '圃場名や看板名を入力すると候補が出て、タップするだけで地図がその場所に移動します。',
          hint: '隣の検索欄では住所やGoogleマップ短縮URLからも探せます。'
        },
        {
          selector: '#mapActionBar',
          icon: '🧭',
          title: '地図アクションバー',
          body: '視野切替、現在地移動、距離・面積の計測、作業記録の追加、出退勤切替にここからすぐアクセスできます。',
          hint: 'よく使う現場操作をまとめたボタン群です。'
        },
        {
          selector: '#workerTopBar',
          icon: '☁️',
          title: '天気・雨雲・メニュー',
          body: '天気予報や雨雲レーダー、服装アドバイス、在庫管理、現場マニュアル、予定表をここから開けます。',
          hint: '「☰ メニュー」を押すと詳細機能が表示されます。'
        },
        {
          selector: '#map',
          icon: '📍',
          title: '圃場・看板・拠点をタップ',
          body: '地図上の圃場を押すとナビ開始、生育記録、写真追加、作業履歴、問題報告などが開きます。拠点ピンではGoogleマップもすぐ開けます。',
          hint: '拡大すると圃場ラベルや小看板も見やすくなります。'
        },
        {
          selector: '.worker-account-btn',
          icon: '👤',
          title: 'マイページ & チュートリアル再表示',
          body: '出退勤・作業記録マネージャー、お知らせ、更新情報、招待コード送信（管理者）、そしてこのチュートリアルの再表示はマイページから行えます。',
          hint: '準備OKです！「完了して始める」を押してください。'
        }
      ]
    },
    schedule: {
      theme: 'light',
      appName: '予定MAP（マネジメント）',
      steps: [
        {
          icon: '📅',
          title: '予定MAPへようこそ',
          body: '栽培計画、作業スケジュール、圃場ごとの進捗、市況・原価・在庫をひとまとめに管理できます。',
          hint: 'いつでもマイページの「📖 チュートリアルをもう一度見る」から再表示できます。'
        },
        {
          selector: '#scheduleLegendUI',
          fallbackSelector: '#map',
          icon: '🗺️',
          title: '地図と凡例で進捗をチェック',
          body: '圃場の色で作業状態やアラートが一目で分かります。圃場をタップすると作業予定・畝CAD・栽培計画・問題報告にアクセスできます。',
          hint: '拠点ピンをタップするとGoogleマップを直接開けます。'
        },
        {
          selector: '#btnWeather',
          fallbackSelector: '#btnScheduleDevMenu',
          icon: '🛠️',
          title: '天気・運用ツール',
          body: '上部バーから台風・天気・雨雲レーダー・通知設定にアクセスできます。',
          hint: '役割に応じてFindや各種バッジも表示されます。'
        },
        {
          selector: '.schedule-side-fabs',
          icon: '💧',
          title: 'サイドツール（検索・地図表示）',
          body: '道案内印刷、推定土壌水分率オーバーレイ、肥料・農薬の検索、現在地移動、視野切替がここに並んでいます。',
          hint: '圃場計画や防除検討のときに便利です。'
        },
        {
          selector: '.mobile-bottom-bar',
          icon: '📋',
          title: '下部ナビゲーション',
          body: '作業一覧・出荷会計・在庫・写真マニュアル・市況・栽培歴・播種育苗・機械履歴など主要機能へ素早く移動できます。',
          hint: '「栽培計画」「機械履歴」「市況情報」から各パネルが開きます。'
        },
        {
          selector: '#accountMenuBtn',
          icon: '👤',
          title: 'マイページ & チュートリアル再表示',
          body: 'マイページからID/パスワード変更、出勤カレンダー、招待コード送信（管理者）、画面切り替え、このチュートリアルの再表示ができます。',
          hint: '準備OKです！「完了して始める」を押してください。'
        }
      ]
    },
    admin: {
      theme: 'light',
      appName: '管理者用MAP',
      steps: [
        {
          icon: '⚙️',
          title: '管理者用MAPへようこそ',
          body: '圃場・看板・拠点の登録と編集、畝CAD、登記情報、各種マスタやスタッフ招待の管理を行う画面です。',
          hint: 'いつでもマイページの「📖 チュートリアルをもう一度見る」から再表示できます。'
        },
        {
          selector: '#btnAdminRegPlus',
          icon: '➕',
          title: '新規登録（＋ボタン）',
          body: 'ここから新しい圃場、看板、拠点ピン、地点ピンを地図上に登録できます。',
          hint: '描画モードや合体モードで正確に圃場を囲めます。'
        },
        {
          selector: '#map',
          icon: '🚜',
          title: '圃場・看板・拠点の編集と畝CAD',
          body: '圃場を押すと情報変更、範囲変更、分割・統合・複製、登記情報、畝CADの起動ができます。拠点ピンではGoogleマップを開けます。',
          hint: '大看板と小看板のグループ整理も行えます。'
        },
        {
          selector: '#btnAdminMaster',
          icon: '📚',
          title: 'マスタ設定',
          body: '作物・品種・作業・部署・拠点・資材などの共通マスタをここから整備します。',
          hint: '運用開始前に拠点と作物を揃えておくと入力がスムーズです。'
        },
        {
          selector: '#btnToggleViewpoint',
          icon: '🔭',
          title: '視野切替と現在地',
          body: '登録した視野地点をワンタップで切り替えたり、現在地へ移動したりできます。',
          hint: 'エリアが広い農園でも素早く移動できます。'
        },
        {
          selector: 'button[onclick*="toggleAccountMenu"]',
          icon: '👤',
          title: 'マイページ & 招待・再表示',
          body: 'マイページから農園名の変更、スタッフ招待コードの発行・送信、ユーザー役割管理、そしてこのチュートリアルの再表示ができます。',
          hint: '準備OKです！「完了して始める」を押してください。'
        }
      ]
    },
    jmguide: {
      theme: 'dark',
      appName: 'JMGuide',
      steps: [
        {
          icon: '🌱',
          title: 'JMGuideへようこそ',
          body: '現場の作業記録、マップ確認、農機・道具、在庫管理をスマホで快適に使える現場アプリです。',
          hint: 'いつでもマイページの「📖 チュートリアルをもう一度見る」から再表示できます。'
        },
        {
          selector: '.pg-bottom',
          icon: '🧭',
          title: '下部5つのタブで切り替え',
          body: '「ログ」「マップ」「ホーム」「ガレージ」「ストック」の5画面をワンタップで切り替えられます。',
          hint: 'まずは「ホーム」で今日の予定や状況を確認しましょう。'
        },
        {
          selector: 'button[data-tab="log"]',
          icon: '📝',
          title: 'ログ（作業記録・履歴）',
          body: '作業内容や使用した農薬・肥料・資材を記録し、過去の作業ログを一覧で振り返れます。',
          hint: '在庫品名と一致させると自動減算にも対応します。'
        },
        {
          selector: 'button[data-tab="map"]',
          icon: '🗺️',
          title: 'マップ & 畝CAD',
          body: '圃場・看板・拠点ピンを地図で確認し、タップして情報表示や畝CAD・栽培状況チェックが行えます。',
          hint: '雨雲レーダーや視野切替とも連携しています。'
        },
        {
          selector: 'button[data-tab="garage"]',
          icon: '🚜',
          title: 'ガレージ & ストック',
          body: '「ガレージ」で車両・農機・道具の状態や整備履歴を、「ストック」で農薬・肥料・資材の在庫を確認・更新できます。',
          hint: '現場での点検・入出庫をその場で完了できます。'
        },
        {
          selector: '#pgMeBtn',
          icon: '👤',
          title: 'マイページ & チュートリアル再表示',
          body: 'マイページではスキン変更、招待コード送信（管理者）、カンパニー横断切替（開発者）、チュートリアルの再表示ができます。',
          hint: '準備OKです！「完了して始める」を押してください。'
        }
      ]
    }
  };

  var activeState = null;

  function detectPageKey() {
    var path = String((global.location && global.location.pathname) || '').toLowerCase();
    var file = path.split('/').pop() || '';
    if (file === 'worker.html' || file === 'worker') return 'worker';
    if (file === 'schedule.html' || file === 'schedule') return 'schedule';
    if (file === 'admin.html' || file === 'admin') return 'admin';
    if (file === 'jmguide.html' || file === 'jmguide') return 'jmguide';
    return '';
  }

  function storageKey(pageKey) {
    return STORAGE_PREFIX + String(pageKey || '').trim();
  }

  function isSeen(pageKey) {
    var k = String(pageKey || detectPageKey()).trim();
    if (!k) return true;
    try {
      return localStorage.getItem(storageKey(k)) === '1';
    } catch (e) {
      return false;
    }
  }

  function markSeen(pageKey) {
    var k = String(pageKey || detectPageKey()).trim();
    if (!k) return;
    try {
      localStorage.setItem(storageKey(k), '1');
    } catch (e) {}
  }

  function reset(pageKey) {
    var k = String(pageKey || detectPageKey()).trim();
    if (!k) return;
    try {
      localStorage.removeItem(storageKey(k));
    } catch (e) {}
  }

  function ensureStyles() {
    if (document.getElementById('pmTutorialStyle')) return;
    var st = document.createElement('style');
    st.id = 'pmTutorialStyle';
    st.textContent =
      '#pmTutorialRoot{position:fixed;inset:0;z-index:220000;pointer-events:auto;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Hiragino Kaku Gothic ProN","Segoe UI",Roboto,sans-serif;}' +
      '#pmTutorialBackdrop{position:fixed;inset:0;background:rgba(0,0,0,0.62);transition:opacity 0.18s ease;}' +
      '#pmTutorialSpotlight{position:fixed;border-radius:12px;border:2px solid #4caf50;box-shadow:0 0 0 9999px rgba(0,0,0,0.62),0 0 0 4px rgba(76,175,80,0.35);pointer-events:none;transition:top 0.22s ease,left 0.22s ease,width 0.22s ease,height 0.22s ease,opacity 0.18s ease;}' +
      '#pmTutorialCard{position:fixed;width:min(340px,calc(100vw - 24px));max-height:calc(100vh - 32px);overflow-y:auto;box-sizing:border-box;background:#ffffff;color:#1f2933;border-radius:16px;padding:16px 16px 14px;box-shadow:0 16px 40px rgba(0,0,0,0.38);border:1px solid #d9e2ec;transition:top 0.22s ease,left 0.22s ease,transform 0.22s ease;}' +
      '#pmTutorialRoot.is-dark #pmTutorialCard{background:#152019;color:#eef6f0;border-color:#2e4a38;box-shadow:0 16px 44px rgba(0,0,0,0.65);}' +
      '#pmTutorialRoot.is-dark #pmTutorialSpotlight{border-color:#3ddc84;box-shadow:0 0 0 9999px rgba(0,0,0,0.68),0 0 0 4px rgba(61,220,132,0.38);}' +
      '.pm-tut-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;}' +
      '.pm-tut-step-badge{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:800;background:#e8f5e9;color:#1b5e20;}' +
      '#pmTutorialRoot.is-dark .pm-tut-step-badge{background:rgba(61,220,132,0.18);color:#6ef0a4;}' +
      '.pm-tut-close{background:none;border:none;color:#627d98;font-size:20px;line-height:1;padding:0 4px;cursor:pointer;}' +
      '#pmTutorialRoot.is-dark .pm-tut-close{color:#9eb5a6;}' +
      '.pm-tut-title{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:800;margin:0 0 8px;line-height:1.35;}' +
      '.pm-tut-icon{font-size:22px;line-height:1;flex-shrink:0;}' +
      '.pm-tut-body{font-size:13.5px;line-height:1.6;margin:0 0 8px;color:#334e68;}' +
      '#pmTutorialRoot.is-dark .pm-tut-body{color:#d3e4d8;}' +
      '.pm-tut-hint{font-size:11.5px;line-height:1.5;margin:0 0 12px;padding:7px 9px;border-radius:8px;background:#f4f8f5;color:#2e5b36;border:1px solid #d5e6d8;}' +
      '#pmTutorialRoot.is-dark .pm-tut-hint{background:rgba(61,220,132,0.09);color:#b7e8c6;border-color:rgba(61,220,132,0.28);}' +
      '.pm-tut-dots{display:flex;align-items:center;justify-content:center;gap:6px;margin-bottom:12px;}' +
      '.pm-tut-dot{width:7px;height:7px;border-radius:999px;background:#cbd5e1;transition:width 0.2s,background 0.2s;}' +
      '.pm-tut-dot.is-on{width:20px;background:#2e7d32;}' +
      '#pmTutorialRoot.is-dark .pm-tut-dot{background:#344e3d;}' +
      '#pmTutorialRoot.is-dark .pm-tut-dot.is-on{background:#3ddc84;}' +
      '.pm-tut-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;}' +
      '.pm-tut-actions-right{display:flex;align-items:center;gap:6px;}' +
      '.pm-tut-btn{border:none;border-radius:9px;padding:9px 13px;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;}' +
      '.pm-tut-btn-skip{background:transparent;color:#64748b;padding:9px 6px;}' +
      '#pmTutorialRoot.is-dark .pm-tut-btn-skip{color:#9eb5a6;}' +
      '.pm-tut-btn-prev{background:#eef2f6;color:#334155;}' +
      '#pmTutorialRoot.is-dark .pm-tut-btn-prev{background:#223328;color:#dbece0;}' +
      '.pm-tut-btn-next{background:#2e7d32;color:#fff;}' +
      '#pmTutorialRoot.is-dark .pm-tut-btn-next{background:#3ddc84;color:#0a1f12;}';
    document.head.appendChild(st);
  }

  function isElementVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var cs = global.getComputedStyle ? global.getComputedStyle(el) : null;
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0)) {
      return false;
    }
    var r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4 &&
      r.bottom > 0 && r.right > 0 &&
      r.top < (global.innerHeight || document.documentElement.clientHeight) &&
      r.left < (global.innerWidth || document.documentElement.clientWidth);
  }

  function findTargetEl(step) {
    if (!step) return null;
    var candidates = [];
    if (step.selector) candidates.push(step.selector);
    if (step.fallbackSelector) candidates.push(step.fallbackSelector);
    for (var i = 0; i < candidates.length; i++) {
      var list = document.querySelectorAll(candidates[i]);
      for (var j = 0; j < list.length; j++) {
        if (isElementVisible(list[j])) return list[j];
      }
    }
    return null;
  }

  function positionCardAndSpotlight(step) {
    if (!activeState) return;
    var root = activeState.root;
    var backdrop = activeState.backdrop;
    var spotlight = activeState.spotlight;
    var card = activeState.card;
    var target = findTargetEl(step);
    var vw = global.innerWidth || document.documentElement.clientWidth;
    var vh = global.innerHeight || document.documentElement.clientHeight;
    var pad = 6;
    var margin = 12;

    if (!target) {
      backdrop.style.display = 'block';
      spotlight.style.opacity = '0';
      spotlight.style.width = '0px';
      spotlight.style.height = '0px';
      card.style.left = '50%';
      card.style.top = '50%';
      card.style.transform = 'translate(-50%, -50%)';
      return;
    }

    var r = target.getBoundingClientRect();
    var left = Math.max(4, r.left - pad);
    var top = Math.max(4, r.top - pad);
    var width = Math.min(vw - left - 4, r.width + pad * 2);
    var height = Math.min(vh - top - 4, r.height + pad * 2);

    backdrop.style.display = 'none';
    spotlight.style.opacity = '1';
    spotlight.style.left = Math.round(left) + 'px';
    spotlight.style.top = Math.round(top) + 'px';
    spotlight.style.width = Math.max(12, Math.round(width)) + 'px';
    spotlight.style.height = Math.max(12, Math.round(height)) + 'px';

    // Measure card size
    card.style.transform = 'none';
    var cardW = Math.min(340, vw - margin * 2);
    card.style.width = cardW + 'px';
    var cardH = card.offsetHeight || 220;

    // Decide whether to place below, above, or centered
    var spaceBelow = vh - (top + height) - margin;
    var spaceAbove = top - margin;
    var cardTop;
    if (width > vw * 0.8 && height > vh * 0.55) {
      cardTop = Math.max(margin, Math.round((vh - cardH) / 2));
    } else if (spaceBelow >= cardH + 10) {
      cardTop = Math.round(top + height + 10);
    } else if (spaceAbove >= cardH + 10) {
      cardTop = Math.round(top - cardH - 10);
    } else {
      cardTop = Math.max(margin, Math.min(vh - cardH - margin, Math.round((vh - cardH) / 2)));
    }
    var targetCenterX = left + width / 2;
    var cardLeft = Math.max(margin, Math.min(vw - cardW - margin, Math.round(targetCenterX - cardW / 2)));

    card.style.left = cardLeft + 'px';
    card.style.top = cardTop + 'px';

    // Keep root referenced for lint clarity
    if (root && !root.parentNode) document.body.appendChild(root);
  }

  function renderCurrentStep() {
    if (!activeState) return;
    var def = activeState.def;
    var idx = activeState.index;
    var total = def.steps.length;
    var step = def.steps[idx];

    activeState.badgeEl.textContent = def.appName + '  ' + (idx + 1) + ' / ' + total;
    activeState.iconEl.textContent = step.icon || '✨';
    activeState.titleTextEl.textContent = step.title || '';
    activeState.bodyEl.textContent = step.body || '';
    if (step.hint) {
      activeState.hintEl.style.display = 'block';
      activeState.hintEl.textContent = step.hint;
    } else {
      activeState.hintEl.style.display = 'none';
      activeState.hintEl.textContent = '';
    }

    activeState.dotsEl.innerHTML = def.steps.map(function (_, i) {
      return '<span class="pm-tut-dot' + (i === idx ? ' is-on' : '') + '"></span>';
    }).join('');

    activeState.prevBtn.style.visibility = idx > 0 ? 'visible' : 'hidden';
    activeState.nextBtn.textContent = (idx === total - 1) ? '完了して始める' : '次へ';

    positionCardAndSpotlight(step);
  }

  function emitTutorialState(active, pageKey) {
    try {
      document.dispatchEvent(new CustomEvent('passionmap:tutorial-state', {
        detail: { active: !!active, pageKey: String(pageKey || '') }
      }));
    } catch (e) {}
  }

  function isActive() {
    return Boolean(activeState);
  }

  function close(opts) {
    if (!activeState) return;
    var o = opts || {};
    if (o.markDone !== false) {
      markSeen(activeState.pageKey);
    }
    var st = activeState;
    activeState = null;
    if (st.onResize) global.removeEventListener('resize', st.onResize);
    if (st.onScroll) global.removeEventListener('scroll', st.onScroll, true);
    if (st.onKeyDown) document.removeEventListener('keydown', st.onKeyDown);
    if (st.root && st.root.parentNode) {
      st.root.parentNode.removeChild(st.root);
    }
    if (!o.silent) {
      emitTutorialState(false, st.pageKey);
    }
  }

  function start(pageKey, opts) {
    var key = String(pageKey || detectPageKey()).trim();
    var def = TUTORIAL_DEFS[key];
    if (!def || !Array.isArray(def.steps) || !def.steps.length) return false;
    var o = opts || {};
    if (!o.force && isSeen(key)) return false;

    close({ markDone: false, silent: true });
    ensureStyles();

    var root = document.createElement('div');
    root.id = 'pmTutorialRoot';
    if (def.theme === 'dark') root.className = 'is-dark';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', def.appName + ' チュートリアル');

    root.innerHTML =
      '<div id="pmTutorialBackdrop"></div>' +
      '<div id="pmTutorialSpotlight"></div>' +
      '<div id="pmTutorialCard">' +
        '<div class="pm-tut-head">' +
          '<span class="pm-tut-step-badge"></span>' +
          '<button type="button" class="pm-tut-close" aria-label="閉じる">×</button>' +
        '</div>' +
        '<h3 class="pm-tut-title"><span class="pm-tut-icon"></span><span class="pm-tut-title-text"></span></h3>' +
        '<p class="pm-tut-body"></p>' +
        '<p class="pm-tut-hint"></p>' +
        '<div class="pm-tut-dots"></div>' +
        '<div class="pm-tut-actions">' +
          '<button type="button" class="pm-tut-btn pm-tut-btn-skip">スキップ</button>' +
          '<div class="pm-tut-actions-right">' +
            '<button type="button" class="pm-tut-btn pm-tut-btn-prev">戻る</button>' +
            '<button type="button" class="pm-tut-btn pm-tut-btn-next">次へ</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(root);

    var onResize = function () {
      if (activeState) positionCardAndSpotlight(activeState.def.steps[activeState.index]);
    };
    var onScroll = function () {
      if (activeState) positionCardAndSpotlight(activeState.def.steps[activeState.index]);
    };
    var onKeyDown = function (ev) {
      if (!activeState) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        close({ markDone: true });
      } else if (ev.key === 'ArrowRight') {
        if (activeState.index < activeState.def.steps.length - 1) {
          activeState.index += 1;
          renderCurrentStep();
        } else {
          close({ markDone: true });
        }
      } else if (ev.key === 'ArrowLeft') {
        if (activeState.index > 0) {
          activeState.index -= 1;
          renderCurrentStep();
        }
      }
    };

    activeState = {
      pageKey: key,
      def: def,
      index: 0,
      root: root,
      backdrop: root.querySelector('#pmTutorialBackdrop'),
      spotlight: root.querySelector('#pmTutorialSpotlight'),
      card: root.querySelector('#pmTutorialCard'),
      badgeEl: root.querySelector('.pm-tut-step-badge'),
      iconEl: root.querySelector('.pm-tut-icon'),
      titleTextEl: root.querySelector('.pm-tut-title-text'),
      bodyEl: root.querySelector('.pm-tut-body'),
      hintEl: root.querySelector('.pm-tut-hint'),
      dotsEl: root.querySelector('.pm-tut-dots'),
      prevBtn: root.querySelector('.pm-tut-btn-prev'),
      nextBtn: root.querySelector('.pm-tut-btn-next'),
      onResize: onResize,
      onScroll: onScroll,
      onKeyDown: onKeyDown
    };

    root.querySelector('.pm-tut-close').addEventListener('click', function () {
      close({ markDone: true });
    });
    root.querySelector('.pm-tut-btn-skip').addEventListener('click', function () {
      close({ markDone: true });
    });
    activeState.prevBtn.addEventListener('click', function () {
      if (!activeState || activeState.index <= 0) return;
      activeState.index -= 1;
      renderCurrentStep();
    });
    activeState.nextBtn.addEventListener('click', function () {
      if (!activeState) return;
      if (activeState.index < activeState.def.steps.length - 1) {
        activeState.index += 1;
        renderCurrentStep();
      } else {
        close({ markDone: true });
      }
    });

    global.addEventListener('resize', onResize);
    global.addEventListener('scroll', onScroll, true);
    document.addEventListener('keydown', onKeyDown);

    renderCurrentStep();
    emitTutorialState(true, key);
    return true;
  }

  function isBlockingVisible(el) {
    if (!el) return false;
    var cs = global.getComputedStyle ? global.getComputedStyle(el) : null;
    if (!cs) return false;
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) {
      return false;
    }
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function isUserLoggedIn() {
    try {
      var uid = String(localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '').trim();
      if (uid) return true;
    } catch (e) {}
    try {
      if (global.PassionMapSupabaseBridge && typeof global.PassionMapSupabaseBridge.hasSession === 'function') {
        return !!global.PassionMapSupabaseBridge.hasSession();
      }
    } catch (e2) {}
    return false;
  }

  function isAppReadyForAutoStart() {
    if (!isUserLoggedIn()) return false;
    var loginScreen = document.getElementById('loginScreen');
    if (loginScreen && isBlockingVisible(loginScreen)) return false;

    var pgLogin = document.getElementById('pgLogin');
    if (pgLogin && isBlockingVisible(pgLogin)) return false;

    var pgBoot = document.getElementById('pgBoot');
    if (pgBoot && isBlockingVisible(pgBoot)) return false;

    var mapLoading = document.getElementById('mapDataLoadingOverlay');
    if (mapLoading && mapLoading.classList.contains('is-visible')) return false;

    var bootSplash = document.getElementById('pmBootSplash');
    if (bootSplash && isBlockingVisible(bootSplash)) return false;

    var termsModal = document.getElementById('pmTermsModal');
    if (termsModal && isBlockingVisible(termsModal)) return false;

    var modal = document.getElementById('modal');
    if (modal && isBlockingVisible(modal)) return false;

    var pgSheet = document.getElementById('pgSheet');
    if (pgSheet && pgSheet.classList.contains('is-open')) return false;

    var hvModal = document.getElementById('pmHouseVentModal');
    if (hvModal && isBlockingVisible(hvModal)) return false;

    var notifyModal = document.querySelector('.pm-notify-backdrop');
    if (notifyModal && isBlockingVisible(notifyModal)) return false;

    return true;
  }

  function scheduleAutoStart() {
    if (global.self !== global.top) return;
    var key = detectPageKey();
    if (!key || !TUTORIAL_DEFS[key] || isSeen(key)) return;

    var startTime = Date.now();
    var maxWaitMs = 60000;
    var timer = null;

    function tick() {
      if (isSeen(key) || activeState) return;
      if (Date.now() - startTime > maxWaitMs) return;
      if (isAppReadyForAutoStart()) {
        timer = setTimeout(function () {
          if (!isSeen(key) && !activeState && isAppReadyForAutoStart()) {
            start(key, { force: false });
          } else if (!isSeen(key) && !activeState) {
            timer = setTimeout(tick, 500);
          }
        }, 450);
        return;
      }
      timer = setTimeout(tick, 500);
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        timer = setTimeout(tick, 500);
      });
    } else {
      timer = setTimeout(tick, 500);
    }

    void timer;
  }

  global.PassionMapTutorial = {
    start: start,
    close: close,
    isActive: isActive,
    isSeen: isSeen,
    reset: reset,
    detectPageKey: detectPageKey
  };

  scheduleAutoStart();
})(window);
