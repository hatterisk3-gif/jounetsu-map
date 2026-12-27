/**
 * 情熱MAP 経営ダッシュボード（経営者専用）
 * - 売上・経費・人件費の実績集計と四柱推命バランス診断の統合
 */
(function (global) {
  'use strict';

  var M = global.PassionMapMeishiki;
  var PORTAL_ORG_ID = 'default';
  var PASSCODE_SESSION_KEY = 'passionMapMgmtPasscodeUnlockedHash';

  var state = {
    year: String(new Date().getFullYear()),
    month: String(new Date().getMonth() + 1).padStart(2, '0'),
    activeTab: 'summary',
    bundle: null,
    computed: null,
    recruitResult: null,
    recruitInput: { id: '', name: '', birthDate: '', note: '', companyDate: '' },
    loading: false
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function yen(n) {
    var v = Number(n);
    if (!isFinite(v)) return '0円';
    return Math.round(v).toLocaleString('ja-JP') + '円';
  }

  function pctStr(n) {
    var v = Number(n);
    if (!isFinite(v)) return '0.0%';
    return v.toFixed(1) + '%';
  }

  function callApi(action, params) {
    if (typeof global.callGAS !== 'function') {
      return Promise.reject(new Error('通信クライアントが読み込まれていません'));
    }
    var orgId = '';
    try {
      orgId = (global.PassionMapOrg && typeof global.PassionMapOrg.getCurrentOrgSlug === 'function')
        ? global.PassionMapOrg.getCurrentOrgSlug()
        : (localStorage.getItem('passionMapOrgId') || localStorage.getItem('pMapAdminOrgId') || PORTAL_ORG_ID);
    } catch (e) { orgId = PORTAL_ORG_ID; }
    var uid = '';
    var uname = '';
    try {
      uid = localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '';
      uname = localStorage.getItem('passionMapUserName') || localStorage.getItem('pMapAdminName') || '';
    } catch (e) {}
    var payload = Object.assign({ orgId: orgId, userId: uid, userName: uname }, params || {});
    return global.callGAS(action, payload);
  }

  function toast(msg, isErr) {
    var old = document.getElementById('mgmtToast');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var el = document.createElement('div');
    el.id = 'mgmtToast';
    el.className = 'mgmt-toast' + (isErr ? ' is-err' : '');
    el.textContent = String(msg || '');
    document.body.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, isErr ? 4200 : 2800);
  }

  async function sha256Hex(str) {
    var text = String(str || '');
    if (global.crypto && global.crypto.subtle && typeof TextEncoder !== 'undefined') {
      var data = new TextEncoder().encode(text);
      var buf = await global.crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf)).map(function (b) {
        return b.toString(16).padStart(2, '0');
      }).join('');
    }
    // フォールバック（非HTTPS環境向け簡易ハッシュ）
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'fnv1a_' + (h >>> 0).toString(16);
  }

  function showGate(gateId) {
    ['mgmtStatusGate', 'mgmtLoginGate', 'mgmtPasscodeGate', 'mgmtDeniedGate', 'mgmtAppShell'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.style.display = (id === gateId) ? (id === 'mgmtAppShell' ? 'block' : 'flex') : 'none';
    });
  }

  function showStatusGate(mode, message) {
    var badge = document.getElementById('mgmtStatusBadge');
    var title = document.getElementById('mgmtStatusTitle');
    var msg = document.getElementById('mgmtStatusMessage');
    var actions = document.getElementById('mgmtStatusActions');
    if (mode === 'error') {
      if (badge) {
        badge.textContent = 'LOAD ERROR';
        badge.style.background = '#fee2e2';
        badge.style.color = '#991b1b';
      }
      if (title) title.textContent = '経営ダッシュボードを開けませんでした';
      if (msg) msg.textContent = message || 'データの読み込みに失敗しました。通信状況やログイン状態をご確認ください。';
      if (actions) actions.style.display = 'flex';
    } else {
      if (badge) {
        badge.textContent = 'LOADING';
        badge.style.background = '';
        badge.style.color = '';
      }
      if (title) title.textContent = '経営ダッシュボードを読み込み中...';
      if (msg) msg.textContent = 'データを取得しています。しばらくお待ちください。';
      if (actions) actions.style.display = 'none';
    }
    showGate('mgmtStatusGate');
  }

  function isLoggedIn() {
    try {
      return !!(localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '').trim();
    } catch (e) {
      return false;
    }
  }

  function saveLoginLocal(userId, password, name, role, spreadsheetId, location, extraOrg) {
    try {
      var ex = extraOrg || {};
      var resolvedSlug = String(ex.orgSlug || (global.PassionMapOrg && global.PassionMapOrg.getCurrentOrgSlug ? global.PassionMapOrg.getCurrentOrgSlug() : '') || PORTAL_ORG_ID).trim() || PORTAL_ORG_ID;
      localStorage.setItem('passionMapUserId', userId || '');
      localStorage.setItem('passionMapUserPw', password || '');
      localStorage.setItem('passionMapUserName', name || '');
      localStorage.setItem('passionMapUserRole', role || '作業員');
      if (ex.rawRole) localStorage.setItem('passionMapUserRawRole', ex.rawRole);
      if (spreadsheetId) localStorage.setItem('spreadsheetId', spreadsheetId);
      if (global.PassionMapOrg && typeof global.PassionMapOrg.setCurrentOrg === 'function') {
        global.PassionMapOrg.setCurrentOrg(resolvedSlug, ex.orgId || '', ex.orgName || '', role === '管理者');
      } else {
        localStorage.setItem('passionMapOrgId', resolvedSlug);
      }
      if (location != null) localStorage.setItem('passionMapUserLocation', location || '');
      if (role === '管理者') {
        localStorage.setItem('pMapAdminOrgId', resolvedSlug);
        localStorage.setItem('pMapAdminId', userId || '');
        localStorage.setItem('pMapAdminPw', password || '');
        localStorage.setItem('pMapAdminName', name || '');
      }
    } catch (e) {}
  }

  function initSelectors() {
    var ySel = document.getElementById('mgmtYearSelect');
    var mSel = document.getElementById('mgmtMonthSelect');
    var nowY = new Date().getFullYear();
    if (ySel && !ySel.options.length) {
      var yHtml = '';
      for (var y = nowY + 1; y >= nowY - 4; y--) {
        yHtml += '<option value="' + y + '">' + y + '年</option>';
      }
      yHtml += '<option value="ALL">全期間</option>';
      ySel.innerHTML = yHtml;
      ySel.value = state.year;
    }
    if (mSel && !mSel.options.length) {
      var mHtml = '<option value="ALL">年間合計</option>';
      for (var m = 1; m <= 12; m++) {
        var mm = String(m).padStart(2, '0');
        mHtml += '<option value="' + mm + '">' + m + '月</option>';
      }
      mSel.innerHTML = mHtml;
      mSel.value = state.month;
    }
  }

  function memberKey(m) {
    return String(m.id || m.loginId || m.name || '').trim();
  }

  function lookupMemberBirth(config, m) {
    var map = (config && config.memberBirthDates) || {};
    var keys = [m.id, m.loginId, m.name].filter(Boolean);
    for (var i = 0; i < keys.length; i++) {
      if (map[keys[i]]) return map[keys[i]];
    }
    return { birthDate: '', roleNote: '' };
  }

  function computeFinancialAndOrg(bundle) {
    var sales = bundle.sales || [];
    var expenses = bundle.expenses || [];
    var targetYear = state.year === 'ALL' ? '' : state.year;
    var targetMonth = state.month === 'ALL' ? '' : state.month;

    var filterYm = (targetYear && targetMonth) ? (targetYear + '-' + targetMonth) : '';

    var scopedSales = sales.filter(function (s) {
      if (filterYm) return String(s.saleDate || '').indexOf(filterYm) === 0;
      if (targetYear) return String(s.saleDate || '').indexOf(targetYear + '-') === 0;
      return true;
    });
    var scopedExpenses = expenses.filter(function (e) {
      if (filterYm) return String(e.expenseDate || '').indexOf(filterYm) === 0;
      if (targetYear) return String(e.expenseDate || '').indexOf(targetYear + '-') === 0;
      return true;
    });

    var totalSales = 0;
    var itemTotals = {};
    scopedSales.forEach(function (s) {
      var amt = Number(s.totalAmount) || 0;
      totalSales += amt;
      var itemName = s.itemName || s.cropName || 'その他出荷';
      itemTotals[itemName] = (itemTotals[itemName] || 0) + amt;
    });

    var totalExpense = 0;
    var laborExpense = 0;
    var generalExpense = 0;
    var outsourceExpense = 0;
    var catTotals = {};
    scopedExpenses.forEach(function (e) {
      var amt = Number(e.amount) || 0;
      totalExpense += amt;
      if (e.expenseKind === 'labor' || e.category === '人件費') {
        laborExpense += amt;
      } else {
        generalExpense += amt;
      }
      if (String(e.category || '').indexOf('外注') >= 0) {
        outsourceExpense += amt;
      }
      var cat = e.category || (e.expenseKind === 'labor' ? '人件費' : 'その他');
      catTotals[cat] = (catTotals[cat] || 0) + amt;
    });

    var profit = totalSales - totalExpense;
    var profitMargin = totalSales > 0 ? (profit / totalSales) * 100 : 0;
    var laborRatio = totalSales > 0 ? (laborExpense / totalSales) * 100 : 0;
    var outsourceRatio = totalSales > 0 ? (outsourceExpense / totalSales) * 100 : 0;

    // 月別12ヶ月推移（対象年ベース、ALLなら今年）
    var chartYear = targetYear || String(new Date().getFullYear());
    var monthlySeries = [];
    for (var mo = 1; mo <= 12; mo++) {
      var ym = chartYear + '-' + String(mo).padStart(2, '0');
      var mSales = 0;
      var mExp = 0;
      var mLabor = 0;
      sales.forEach(function (s) {
        if (String(s.saleDate || '').indexOf(ym) === 0) mSales += Number(s.totalAmount) || 0;
      });
      expenses.forEach(function (e) {
        if (String(e.expenseDate || '').indexOf(ym) === 0) {
          var a = Number(e.amount) || 0;
          mExp += a;
          if (e.expenseKind === 'labor' || e.category === '人件費') mLabor += a;
        }
      });
      monthlySeries.push({
        ym: ym,
        month: mo,
        sales: mSales,
        expense: mExp,
        labor: mLabor,
        profit: mSales - mExp
      });
    }

    // 命式算出
    var cfg = bundle.config || {};
    var companyMeishiki = cfg.companyFoundedDate ? M.calcPillars(cfg.companyFoundedDate) : null;

    var ceoBirth = cfg.ceoBirthDate || '';
    if (!ceoBirth && cfg.ceoMemberId) {
      var ceoM = (bundle.members || []).find(function (m) {
        return m.id === cfg.ceoMemberId || m.loginId === cfg.ceoMemberId;
      });
      if (ceoM) ceoBirth = lookupMemberBirth(cfg, ceoM).birthDate;
    }
    var ceoMeishiki = ceoBirth ? M.calcPillars(ceoBirth) : null;

    var enrichedMembers = (bundle.members || []).map(function (m) {
      var info = lookupMemberBirth(cfg, m);
      var meishiki = info.birthDate ? M.calcPillars(info.birthDate) : null;
      var aptitude = meishiki ? M.analyzeWorkAptitude(meishiki) : null;
      return {
        id: m.id,
        loginId: m.loginId,
        name: m.name,
        department: m.department,
        location: m.location,
        role: m.role,
        hireDate: m.hireDate,
        birthDate: info.birthDate,
        roleNote: info.roleNote,
        meishiki: meishiki,
        aptitude: aptitude
      };
    });

    var memberMeishikis = enrichedMembers.map(function (m) { return m.meishiki; }).filter(Boolean);
    var financialSummary = {
      totalSales: totalSales,
      totalExpense: totalExpense,
      generalExpense: generalExpense,
      laborExpense: laborExpense,
      outsourceExpense: outsourceExpense,
      profit: profit,
      profitMargin: profitMargin,
      laborRatio: laborRatio,
      outsourceRatio: outsourceRatio
    };

    var orgBalance = M.analyzeOrgBalance(companyMeishiki, memberMeishikis, financialSummary);
    var cycleTimeline = M.analyzeCycleTimeline(
      companyMeishiki,
      ceoMeishiki,
      parseInt(chartYear, 10),
      targetMonth ? parseInt(targetMonth, 10) : (new Date().getMonth() + 1)
    );

    var topItems = Object.keys(itemTotals).map(function (k) {
      return { name: k, amount: itemTotals[k] };
    }).sort(function (a, b) { return b.amount - a.amount; }).slice(0, 6);

    var expenseCats = Object.keys(catTotals).map(function (k) {
      return { name: k, amount: catTotals[k] };
    }).sort(function (a, b) { return b.amount - a.amount; });

    return {
      scopeLabel: filterYm ? (chartYear + '年' + Number(targetMonth) + '月') : (targetYear ? (targetYear + '年 年間') : '全期間'),
      chartYear: chartYear,
      financial: financialSummary,
      monthlySeries: monthlySeries,
      topItems: topItems,
      expenseCats: expenseCats,
      companyMeishiki: companyMeishiki,
      ceoMeishiki: ceoMeishiki,
      members: enrichedMembers,
      orgBalance: orgBalance,
      cycleTimeline: cycleTimeline
    };
  }

  function renderPillarRow(meishiki) {
    if (!meishiki) return '<div class="mgmt-muted">生年月日未登録</div>';
    return (
      '<div class="pillar-row">' +
        '<div class="pillar-chip"><small>年柱</small><strong>' + esc(meishiki.year.kanshi) + '</strong><small>' + esc(meishiki.tenGods.year) + '</small></div>' +
        '<div class="pillar-chip"><small>月柱</small><strong>' + esc(meishiki.month.kanshi) + '</strong><small>' + esc(meishiki.tenGods.center) + '</small></div>' +
        '<div class="pillar-chip"><small>日柱</small><strong>' + esc(meishiki.day.kanshi) + '</strong><small>' + esc(meishiki.dayMaster.char) + '(' + esc(meishiki.dayMaster.element) + ')</small></div>' +
      '</div>'
    );
  }

  function renderRadarSvg(percentages) {
    var els = M.ELEMENTS;
    var cx = 140, cy = 135, maxR = 92;
    var angles = [-90, -18, 54, 126, 198].map(function (deg) { return deg * Math.PI / 180; });
    var maxVal = 45;
    els.forEach(function (el) {
      if ((percentages[el] || 0) > maxVal) maxVal = percentages[el];
    });

    var gridHtml = '';
    [0.25, 0.5, 0.75, 1.0].forEach(function (ratio) {
      var pts = angles.map(function (a) {
        var r = maxR * ratio;
        return (cx + r * Math.cos(a)).toFixed(1) + ',' + (cy + r * Math.sin(a)).toFixed(1);
      }).join(' ');
      gridHtml += '<polygon points="' + pts + '" fill="none" stroke="#e2e8f0" stroke-width="1" />';
    });

    var axisHtml = '';
    var labelHtml = '';
    var dataPts = [];
    var dotHtml = '';

    els.forEach(function (el, idx) {
      var a = angles[idx];
      var xEnd = cx + maxR * Math.cos(a);
      var yEnd = cy + maxR * Math.sin(a);
      axisHtml += '<line x1="' + cx + '" y1="' + cy + '" x2="' + xEnd.toFixed(1) + '" y2="' + yEnd.toFixed(1) + '" stroke="#cbd5e1" stroke-width="1" />';

      var val = Number(percentages[el] || 0);
      var rData = maxR * Math.min(1, val / maxVal);
      var dx = cx + rData * Math.cos(a);
      var dy = cy + rData * Math.sin(a);
      dataPts.push(dx.toFixed(1) + ',' + dy.toFixed(1));
      dotHtml += '<circle cx="' + dx.toFixed(1) + '" cy="' + dy.toFixed(1) + '" r="4.5" fill="' + M.ELEMENT_COLORS[el] + '" stroke="#fff" stroke-width="1.5" />';

      var lx = cx + (maxR + 22) * Math.cos(a);
      var ly = cy + (maxR + 20) * Math.sin(a) + 4;
      labelHtml += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle" font-size="12" font-weight="800" fill="' + M.ELEMENT_COLORS[el] + '">' + el + ' ' + val + '%</text>';
    });

    return (
      '<svg viewBox="0 0 280 270" width="280" height="270" aria-label="五行バランスチャート">' +
        gridHtml + axisHtml +
        '<polygon points="' + dataPts.join(' ') + '" fill="rgba(217, 119, 6, 0.22)" stroke="#d97706" stroke-width="2.5" />' +
        dotHtml + labelHtml +
      '</svg>'
    );
  }

  function renderMonthlyFinancialSvg(series, focusMonth) {
    var w = 680, h = 230, padL = 56, padR = 20, padT = 20, padB = 34;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var maxV = 10000;
    series.forEach(function (d) {
      if (d.sales > maxV) maxV = d.sales;
      if (d.expense > maxV) maxV = d.expense;
    });
    maxV = Math.ceil(maxV * 1.15);

    var yFor = function (val) {
      return padT + plotH - (Math.max(0, val) / maxV) * plotH;
    };

    var grid = '';
    for (var i = 0; i <= 4; i++) {
      var gv = (maxV / 4) * i;
      var gy = yFor(gv);
      grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="#e2e8f0" stroke-width="1" />';
      grid += '<text x="' + (padL - 6) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#64748b">' + Math.round(gv / 10000) + '万</text>';
    }

    var groupW = plotW / 12;
    var barW = Math.max(8, groupW * 0.3);
    var bars = '';
    var profitPts = [];

    series.forEach(function (d, idx) {
      var gx = padL + idx * groupW;
      var cx = gx + groupW / 2;
      var isCur = String(d.month).padStart(2, '0') === focusMonth;
      if (isCur) {
        bars += '<rect x="' + (gx + 2).toFixed(1) + '" y="' + padT + '" width="' + (groupW - 4).toFixed(1) + '" height="' + plotH + '" fill="rgba(217,119,6,0.08)" rx="4" />';
      }
      var sY = yFor(d.sales);
      var eY = yFor(d.expense);
      bars += '<rect x="' + (cx - barW - 1).toFixed(1) + '" y="' + sY.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + Math.max(0, padT + plotH - sY).toFixed(1) + '" fill="#0f172a" rx="2" />';
      bars += '<rect x="' + (cx + 1).toFixed(1) + '" y="' + eY.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + Math.max(0, padT + plotH - eY).toFixed(1) + '" fill="#94a3b8" rx="2" />';
      bars += '<text x="' + cx.toFixed(1) + '" y="' + (h - 12) + '" text-anchor="middle" font-size="11" font-weight="' + (isCur ? '800' : '600') + '" fill="' + (isCur ? '#b45309' : '#475569') + '">' + d.month + '月</text>';

      var pY = yFor(Math.max(0, d.profit));
      profitPts.push(cx.toFixed(1) + ',' + pY.toFixed(1));
    });

    var lineHtml = '<polyline points="' + profitPts.join(' ') + '" fill="none" stroke="#16a34a" stroke-width="2.5" />';

    return (
      '<div class="svg-wrap"><svg viewBox="0 0 ' + w + ' ' + h + '" aria-label="月次売上経費推移">' +
        grid + bars + lineHtml +
      '</svg></div>' +
      '<div style="display:flex; gap:14px; font-size:12px; margin-top:6px; color:#475569;">' +
        '<span>■ <strong style="color:#0f172a;">売上</strong></span>' +
        '<span>■ <strong style="color:#64748b;">経費（人件費含む）</strong></span>' +
        '<span>━ <strong style="color:#16a34a;">粗利（黒字ライン）</strong></span>' +
      '</div>'
    );
  }

  function renderSetupNotice(c, cfg) {
    var missing = [];
    if (!cfg.companyFoundedDate) missing.push('会社設立年月日');
    if (c.orgBalance.memberCountWithBirth === 0) missing.push('スタッフの生年月日');
    if (!missing.length && !state.bundle.needsOwnerSetup) return '';

    var msg = '';
    if (state.bundle.needsOwnerSetup) {
      msg += '<div><strong>初期設定のご案内：</strong> メンバー表に「owner」役割のメンバーが未設定のため、管理者アカウントで表示しています。「経営者設定」タブで閲覧許可IDやパスコードを設定するとセキュリティが強化されます。</div>';
    }
    if (missing.length) {
      msg += '<div><strong>未入力項目：</strong> ' + missing.join('・') + ' を登録すると組織全体の命式バランス診断がより精密になります。</div>';
    }
    return (
      '<div class="mgmt-alert mgmt-alert-warn">' +
        '<div style="flex:1; min-width:240px;">' + msg + '</div>' +
        '<button type="button" class="mgmt-btn mgmt-btn-gold mgmt-btn-sm" data-goto-tab="settings">経営者設定を開く →</button>' +
      '</div>'
    );
  }

  function renderSummaryTab(c) {
    var fin = c.financial;
    var curCycle = c.cycleTimeline.currentMonthItem;
    var profitCls = fin.profit >= 0 ? 'is-pos' : 'is-neg';
    var orgBal = c.orgBalance;

    var catHtml = c.expenseCats.length ? c.expenseCats.map(function (cat) {
      var share = fin.totalExpense > 0 ? (cat.amount / fin.totalExpense) * 100 : 0;
      return (
        '<div class="bar-row">' +
          '<div class="bar-head"><span>' + esc(cat.name) + '</span><span>' + yen(cat.amount) + ' (' + share.toFixed(0) + '%)</span></div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + Math.min(100, share).toFixed(1) + '%; background:#475569;"></div></div>' +
        '</div>'
      );
    }).join('') : '<div class="mgmt-muted">この期間の経費記録はありません（スケジュール画面の「出荷会計」と連動します）。</div>';

    var itemHtml = c.topItems.length ? c.topItems.map(function (it) {
      var share = fin.totalSales > 0 ? (it.amount / fin.totalSales) * 100 : 0;
      return (
        '<div class="bar-row">' +
          '<div class="bar-head"><span>' + esc(it.name) + '</span><span>' + yen(it.amount) + ' (' + share.toFixed(0) + '%)</span></div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + Math.min(100, share).toFixed(1) + '%; background:#0f172a;"></div></div>' +
        '</div>'
      );
    }).join('') : '<div class="mgmt-muted">この期間の売上記録はありません（スケジュール画面の「出荷会計」と連動します）。</div>';

    return (
      renderSetupNotice(c, state.bundle.config) +
      '<div class="mgmt-banner">' +
        '<div style="flex:1; min-width:260px;">' +
          '<span class="mgmt-banner-tag">' + esc(curCycle.ym) + '｜' + esc(curCycle.mode) + '（' + esc(curCycle.kanshi) + ' / ' + esc(curCycle.tenGod) + '）</span>' +
          '<h2>' + esc(curCycle.theme) + '</h2>' +
          '<p>' + esc(curCycle.actions) + '</p>' +
        '</div>' +
        '<div style="text-align:right;">' +
          '<div style="font-size:12px; color:#cbd5e1;">組織の強み領域</div>' +
          '<div style="font-size:16px; font-weight:800; color:#fbbf24;">' + esc(orgBal.focusDomains[0].element) + '：' + esc(orgBal.focusDomains[0].domain) + '</div>' +
          '<div style="font-size:12px; color:#cbd5e1; margin-top:4px;">手放す/補完候補：' + esc(orgBal.outsourceDomains[0].element) + '（' + esc(orgBal.outsourceDomains[0].domain) + '）</div>' +
        '</div>' +
      '</div>' +

      '<div class="mgmt-kpi-grid">' +
        '<div class="mgmt-kpi"><div class="mgmt-kpi-label">売上合計（' + esc(c.scopeLabel) + '）</div><div class="mgmt-kpi-value">' + yen(fin.totalSales) + '</div><div class="mgmt-kpi-sub">出荷会計連動</div></div>' +
        '<div class="mgmt-kpi"><div class="mgmt-kpi-label">経費合計</div><div class="mgmt-kpi-value">' + yen(fin.totalExpense) + '</div><div class="mgmt-kpi-sub">一般 ' + yen(fin.generalExpense) + ' / 人件費 ' + yen(fin.laborExpense) + '</div></div>' +
        '<div class="mgmt-kpi"><div class="mgmt-kpi-label">営業収支（利益）</div><div class="mgmt-kpi-value ' + profitCls + '">' + yen(fin.profit) + '</div><div class="mgmt-kpi-sub">売上 − 経費</div></div>' +
        '<div class="mgmt-kpi"><div class="mgmt-kpi-label">利益率</div><div class="mgmt-kpi-value ' + profitCls + '">' + pctStr(fin.profitMargin) + '</div><div class="mgmt-kpi-sub">ロス排除の指標</div></div>' +
        '<div class="mgmt-kpi"><div class="mgmt-kpi-label">人件費率</div><div class="mgmt-kpi-value">' + pctStr(fin.laborRatio) + '</div><div class="mgmt-kpi-sub">登録生年月日 ' + orgBal.memberCountWithBirth + '/' + c.members.length + '名</div></div>' +
      '</div>' +

      '<div class="mgmt-grid-2">' +
        '<div class="mgmt-card">' +
          '<h3 class="mgmt-card-title">📈 ' + esc(c.chartYear) + '年 月別 売上・経費・収支推移</h3>' +
          renderMonthlyFinancialSvg(c.monthlySeries, state.month) +
        '</div>' +
        '<div class="mgmt-card">' +
          '<h3 class="mgmt-card-title">☯️ 会社＋全メンバー 五行エネルギーバランス</h3>' +
          '<div style="display:flex; flex-wrap:wrap; align-items:center; gap:16px;">' +
            '<div style="flex:0 0 auto;">' + renderRadarSvg(orgBal.orgElements) + '</div>' +
            '<div style="flex:1; min-width:200px;">' +
              '<div style="margin-bottom:8px;"><strong>会社の命式：</strong>' + (c.companyMeishiki ? esc(c.companyMeishiki.year.kanshi + ' / ' + c.companyMeishiki.month.kanshi + ' / ' + c.companyMeishiki.day.kanshi) : '未設定') + '</div>' +
              '<div class="callout-box callout-ok"><strong>一点集中（自前）：</strong><br>' + esc(orgBal.focusDomains[0].domain) + '（' + orgBal.focusDomains[0].pct + '%）</div>' +
              '<div class="callout-box callout-gold"><strong>外注・仕組み補完：</strong><br>' + esc(orgBal.outsourceDomains[0].domain) + '（' + orgBal.outsourceDomains[0].pct + '%）</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="mgmt-grid-2">' +
        '<div class="mgmt-card"><h3 class="mgmt-card-title">🥬 売上上位品目</h3>' + itemHtml + '</div>' +
        '<div class="mgmt-card"><h3 class="mgmt-card-title">🧾 経費・人件費の内訳</h3>' + catHtml + '</div>' +
      '</div>'
    );
  }

  function renderRolesTab(c) {
    var counts = { attack: 0, defense: 0, system: 0, unset: 0 };
    c.members.forEach(function (m) {
      if (!m.aptitude) counts.unset++;
      else counts[m.aptitude.primaryRoleKey]++;
    });

    var cards = c.members.map(function (m) {
      if (!m.meishiki || !m.aptitude) {
        return (
          '<div class="mgmt-card" style="margin-bottom:0;">' +
            '<div class="mgmt-card-title"><span>' + esc(m.name) + '</span><span class="mgmt-muted">' + esc(m.department || m.location || '') + '</span></div>' +
            '<div class="mgmt-muted" style="margin-bottom:10px;">生年月日が未登録のため適性を算出できません。</div>' +
            '<button type="button" class="mgmt-btn mgmt-btn-outline mgmt-btn-sm" data-goto-tab="settings">生年月日を登録する</button>' +
          '</div>'
        );
      }
      var a = m.aptitude;
      var badgeCls = a.primaryRoleKey === 'attack' ? 'role-attack' : (a.primaryRoleKey === 'defense' ? 'role-defense' : 'role-system');
      return (
        '<div class="mgmt-card" style="margin-bottom:0;">' +
          '<div class="mgmt-card-title">' +
            '<span>' + esc(m.name) + ' <small class="mgmt-muted">(' + esc(m.department || m.location || '部署未設定') + ')</small></span>' +
            '<span class="role-pill ' + badgeCls + '">' + esc(a.primaryRole) + '</span>' +
          '</div>' +
          renderPillarRow(m.meishiki) +
          '<div style="margin:10px 0;">' +
            '<div class="bar-row"><div class="bar-head"><span>攻めの作業・推進</span><span>' + a.attack + '</span></div><div class="bar-track"><div class="bar-fill" style="width:' + a.attack + '%; background:#dc2626;"></div></div></div>' +
            '<div class="bar-row"><div class="bar-head"><span>守りの管理・品質</span><span>' + a.defense + '</span></div><div class="bar-track"><div class="bar-fill" style="width:' + a.defense + '%; background:#2563eb;"></div></div></div>' +
            '<div class="bar-row"><div class="bar-head"><span>仕組み化・改善</span><span>' + a.system + '</span></div><div class="bar-track"><div class="bar-fill" style="width:' + a.system + '%; background:#16a34a;"></div></div></div>' +
          '</div>' +
          '<div style="font-size:12px; line-height:1.55;">' +
            '<div><strong>強み：</strong>' + esc(a.strengths[0]) + '</div>' +
            '<div style="color:#b45309; margin-top:4px;"><strong>手戻りリスク：</strong>' + esc(a.watchOuts[0]) + '</div>' +
            (m.roleNote ? '<div style="margin-top:4px; color:#334155;"><strong>現場メモ：</strong>' + esc(m.roleNote) + '</div>' : '') +
          '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="mgmt-alert mgmt-alert-info">' +
        '<div><strong>①「適材適所」で生産性を高めミス・手戻りを減らす：</strong> 各メンバーの命式（日干＋中心星＋五行）から「攻めの作業」「守りの管理」「仕組み化」の適正を可視化しています。</div>' +
      '</div>' +
      '<div class="mgmt-kpi-grid" style="grid-template-columns:repeat(4,minmax(0,1fr));">' +
        '<div class="mgmt-kpi"><div class="mgmt-kpi-label">攻めの作業・推進</div><div class="mgmt-kpi-value" style="color:#dc2626;">' + counts.attack + '名</div></div>' +
        '<div class="mgmt-kpi"><div class="mgmt-kpi-label">守りの管理・品質</div><div class="mgmt-kpi-value" style="color:#2563eb;">' + counts.defense + '名</div></div>' +
        '<div class="mgmt-kpi"><div class="mgmt-kpi-label">仕組み化・改善</div><div class="mgmt-kpi-value" style="color:#16a34a;">' + counts.system + '名</div></div>' +
        '<div class="mgmt-kpi"><div class="mgmt-kpi-label">生年月日未設定</div><div class="mgmt-kpi-value">' + counts.unset + '名</div></div>' +
      '</div>' +
      '<div class="mgmt-grid-3">' + cards + '</div>'
    );
  }

  function renderFrictionTab(c) {
    var active = c.members.filter(function (m) { return !!m.meishiki; });
    var matrixHtml = '';
    if (active.length < 2) {
      matrixHtml = '<div class="mgmt-muted">相性マトリクスを表示するには2名以上の生年月日登録が必要です。</div>';
    } else {
      matrixHtml = '<div class="mgmt-table-wrap"><table class="mgmt-table matrix-table"><thead><tr><th>名前</th>';
      active.forEach(function (m) { matrixHtml += '<th>' + esc(m.name) + '</th>'; });
      matrixHtml += '</tr></thead><tbody>';
      active.forEach(function (rowM, i) {
        matrixHtml += '<tr><th>' + esc(rowM.name) + '</th>';
        active.forEach(function (colM, j) {
          if (i === j) {
            matrixHtml += '<td><button type="button" class="matrix-cell-btn matrix-self" disabled>—</button></td>';
          } else {
            var p = M.analyzePairCompatibility(rowM.meishiki, colM.meishiki);
            var cls = p.score >= 80 ? 'matrix-high' : (p.score >= 62 ? 'matrix-mid' : 'matrix-low');
            matrixHtml += '<td><button type="button" class="matrix-cell-btn ' + cls + '" data-pair-a="' + esc(rowM.id) + '" data-pair-b="' + esc(colM.id) + '">' + p.grade + ' ' + p.score + '</button></td>';
          }
        });
        matrixHtml += '</tr>';
      });
      matrixHtml += '</tbody></table></div>';
    }

    var guideCards = active.map(function (m) {
      var a = m.aptitude;
      return (
        '<div class="mgmt-card" style="margin-bottom:0;">' +
          '<div class="mgmt-card-title"><span>' + esc(m.name) + '</span><span class="el-badge el-' + esc(m.meishiki.dayMaster.element) + '">' + esc(m.meishiki.dayMaster.char) + ' / ' + esc(a.centerTenGod) + '</span></div>' +
          '<div class="callout-box callout-ok"><strong>✅ 響く指示の出し方：</strong><br>' + esc(a.instructionStyle) + '</div>' +
          '<div class="callout-box callout-ng"><strong>⚠️ NGな接し方（離職・摩擦要因）：</strong><br>' + esc(a.ngApproach) + '</div>' +
          '<div style="font-size:12px; color:#475569; margin-top:8px;"><strong>やる気スイッチ：</strong>' + esc(a.motivationSwitch) + '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="mgmt-alert mgmt-alert-info">' +
        '<div><strong>②「摩擦コスト」を下げて離職を防ぐ：</strong> セルをクリックすると2名の相性詳細とおすすめの班分け・指導法を表示します。◎(80+) 自然連携 / ○(62-79) 役割分担 / △(〜61) 配置配慮。</div>' +
      '</div>' +
      '<div class="mgmt-card"><h3 class="mgmt-card-title">🤝 メンバー間エネルギー相性マトリクス</h3>' + matrixHtml + '</div>' +
      '<div class="mgmt-card"><h3 class="mgmt-card-title">🗣️ メンバー別「響く指示の出し方」と「NG声かけ」</h3>' +
        (guideCards ? '<div class="mgmt-grid-2">' + guideCards + '</div>' : '<div class="mgmt-muted">生年月日が登録されたメンバーがいません。</div>') +
      '</div>'
    );
  }

  function renderCycleTab(c) {
    var ct = c.cycleTimeline;
    var fin = c.financial;
    var notice = !ct.hasBaseMeishiki
      ? '<div class="mgmt-alert mgmt-alert-warn"><div>会社設立年月日・代表者生年月日が未設定のため、標準バランスで表示しています。「経営者設定」から登録すると貴社固有のサイクルに切り替わります。</div></div>'
      : '';

    var marginNote = fin.profitMargin < 10
      ? '※ 現在の実績利益率が ' + pctStr(fin.profitMargin) + ' と低めのため、攻め期でも「借入を伴う大型投資」より「粗利の高い商品・顧客への集中投資」を優先してください。'
      : '※ 現在の実績利益率は ' + pctStr(fin.profitMargin) + ' です。攻め期はテスト済み施策の拡大、守り期はシステム化・教育投資に充てる好循環を作れます。';

    var yearlyRows = ct.yearlyForecasts.map(function (y) {
      var pillCls = y.mode.indexOf('攻め') >= 0 ? 'role-attack' : (y.mode.indexOf('守り') >= 0 ? 'role-defense' : 'role-system');
      return (
        '<tr style="' + (y.isCurrent ? 'background:#fffbeb;' : '') + '">' +
          '<td><strong>' + y.year + '年</strong>' + (y.isCurrent ? ' <span class="mgmt-gate-badge" style="margin:0;">今年</span>' : '') + '</td>' +
          '<td>' + esc(y.kanshi) + ' (' + esc(y.tenGod) + ')</td>' +
          '<td><span class="role-pill ' + pillCls + '">' + esc(y.mode) + '</span></td>' +
          '<td>攻め ' + y.attackScore + ' / 守り ' + y.defenseScore + '</td>' +
          '<td><strong>' + esc(y.theme) + '</strong><br><span class="mgmt-muted">' + esc(y.actions) + '</span></td>' +
        '</tr>'
      );
    }).join('');

    var monthlyRows = ct.monthlyForecasts.map(function (m) {
      var pillCls = m.mode.indexOf('攻め') >= 0 ? 'role-attack' : (m.mode.indexOf('守り') >= 0 ? 'role-defense' : 'role-system');
      var mFin = c.monthlySeries[m.month - 1] || { sales: 0, profit: 0 };
      return (
        '<tr style="' + (m.isCurrent ? 'background:#fffbeb;' : '') + '">' +
          '<td><strong>' + m.month + '月</strong></td>' +
          '<td>' + esc(m.kanshi) + ' (' + esc(m.tenGod) + ')</td>' +
          '<td><span class="role-pill ' + pillCls + '">' + esc(m.mode) + '</span></td>' +
          '<td>攻め ' + m.attackScore + ' / 守り ' + m.defenseScore + '</td>' +
          '<td>' + yen(mFin.sales) + ' / ' + yen(mFin.profit) + '</td>' +
          '<td>' + esc(m.actions) + '</td>' +
        '</tr>'
      );
    }).join('');

    return (
      notice +
      '<div class="mgmt-alert mgmt-alert-info">' +
        '<div><strong>③「攻め」と「守り」の投資タイミングを見極める：</strong> 勢いがある時期は設備投資・販路拡大・新商品投入に踏み切り、停滞しやすい時期はマニュアル整備・システム化・コスト削減・人材育成に振り向けて投資ミスを防ぎます。<br>' + esc(marginNote) + '</div>' +
      '</div>' +
      '<div class="mgmt-card">' +
        '<h3 class="mgmt-card-title">📅 5年サイクル（会社・代表者ベース）</h3>' +
        '<div class="mgmt-table-wrap"><table class="mgmt-table"><thead><tr><th>年</th><th>年運・通変星</th><th>モード判定</th><th>攻め/守り指数</th><th>経営アクション指針</th></tr></thead><tbody>' + yearlyRows + '</tbody></table></div>' +
      '</div>' +
      '<div class="mgmt-card">' +
        '<h3 class="mgmt-card-title">🗓️ ' + ct.baseYear + '年 月次サイクル × 実績対比</h3>' +
        '<div class="mgmt-table-wrap"><table class="mgmt-table"><thead><tr><th>月</th><th>月運・通変星</th><th>モード</th><th>攻め/守り</th><th>実績 売上 / 収支</th><th>推奨フォーカス</th></tr></thead><tbody>' + monthlyRows + '</tbody></table></div>' +
      '</div>'
    );
  }

  function renderFocusTab(c) {
    var ob = c.orgBalance;
    var selfCards = ob.focusDomains.map(function (d, idx) {
      return (
        '<div class="callout-box callout-ok">' +
          '<div style="font-weight:800; font-size:14px;">' + (idx === 0 ? '★ 最優先集中' : '● 次点強み') + '｜' + esc(d.element) + '（' + d.pct + '%）：' + esc(d.domain) + '</div>' +
          '<div style="margin-top:4px;">' + esc(d.selfMsg) + '</div>' +
          '<div style="margin-top:4px;"><strong>実行指針：</strong>' + esc(d.actionSelf) + '</div>' +
        '</div>'
      );
    }).join('');

    var outCards = ob.outsourceDomains.map(function (d, idx) {
      return (
        '<div class="callout-box callout-gold">' +
          '<div style="font-weight:800; font-size:14px;">' + (idx === 0 ? '▲ 最優先で手放す/補う' : '△ 補完検討') + '｜' + esc(d.element) + '（' + d.pct + '%）：' + esc(d.domain) + '</div>' +
          '<div style="margin-top:4px;">' + esc(d.outsourceMsg) + '</div>' +
          '<div style="margin-top:4px;"><strong>外注・採用・自動化指針：</strong>' + esc(d.actionDelegate) + '</div>' +
        '</div>'
      );
    }).join('');

    var finInsightsHtml = ob.financialInsights.length
      ? ob.financialInsights.map(function (txt) { return '<li style="margin-bottom:6px;">' + esc(txt) + '</li>'; }).join('')
      : '<li>売上・経費データが登録されると、利益率・人件費率・外注費率と命式構造を掛け合わせた判定が表示されます。</li>';

    var allDomainRows = ob.rankedDomains.map(function (d) {
      var isSelf = d.element === ob.focusDomains[0].element || d.element === ob.focusDomains[1].element;
      var tag = isSelf ? '<span class="role-pill role-system">自前で一点集中</span>' : '<span class="role-pill role-attack">手放す・補完候補</span>';
      return (
        '<tr>' +
          '<td><span class="el-badge el-' + esc(d.element) + '">' + esc(d.element) + '</span> ' + esc(d.domain) + '</td>' +
          '<td><strong>' + d.pct + '%</strong></td>' +
          '<td>' + tag + '</td>' +
          '<td>' + esc(isSelf ? d.actionSelf : d.actionDelegate) + '</td>' +
        '</tr>'
      );
    }).join('');

    return (
      '<div class="mgmt-alert mgmt-alert-info">' +
        '<div><strong>④「自前でやる領域」と「手放す領域」の線引き：</strong> 得意領域にエネルギーを一点集中し、構造的に苦手な領域は「得意な人を採用する・外注する・システムで自動化する」ことで、少ないリソースで最大の利益率を引き出します。</div>' +
      '</div>' +
      '<div class="mgmt-grid-2">' +
        '<div class="mgmt-card"><h3 class="mgmt-card-title">🔥 自前で一点集中すべき領域（強み）</h3>' + selfCards + '</div>' +
        '<div class="mgmt-card"><h3 class="mgmt-card-title">🤝 手放す・外注・採用・自動化する領域（弱点）</h3>' + outCards + '</div>' +
      '</div>' +
      '<div class="mgmt-card">' +
        '<h3 class="mgmt-card-title">💹 実績数字（利益率・人件費率・外注費率）からのクロス判定</h3>' +
        '<ul style="margin:0; padding-left:20px; font-size:13px; line-height:1.6;">' + finInsightsHtml + '</ul>' +
      '</div>' +
      '<div class="mgmt-card">' +
        '<h3 class="mgmt-card-title">📊 組織5領域のバランス一覧</h3>' +
        '<div class="mgmt-table-wrap"><table class="mgmt-table"><thead><tr><th>五行・領域</th><th>組織占有率</th><th>区分</th><th>具体的リソース配分</th></tr></thead><tbody>' + allDomainRows + '</tbody></table></div>' +
      '</div>'
    );
  }

  function renderRecruitResultHtml(diag, candMeishiki, compMeishiki) {
    if (!diag || !candMeishiki) return '';
    var em = diag.energyMatch;
    var og = diag.onboardingGuide;
    var qHtml = diag.interviewQuestions.map(function (q) {
      return (
        '<div class="question-card">' +
          '<div class="question-title">' + esc(q.title) + '</div>' +
          '<div class="question-quote">' + esc(q.question) + '</div>' +
          '<div class="question-meta">' +
            '<div><strong>狙い：</strong>' + esc(q.intent) + '</div>' +
            '<div style="color:#15803d; margin-top:4px;"><strong>◎ 良い兆候：</strong>' + esc(q.goodSign) + '</div>' +
            '<div style="color:#b91c1c; margin-top:2px;"><strong>△ 注意サイン：</strong>' + esc(q.cautionSign) + '</div>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    var mentorHtml = og.recommendedMentors.length ? og.recommendedMentors.map(function (mt) {
      return '<li><strong>' + esc(mt.name) + '</strong>（相性 ' + mt.grade + ' ' + mt.score + '点｜' + esc(mt.reason) + '）</li>';
    }).join('') : '<li class="mgmt-muted">既存メンバーの生年月日が未登録です</li>';

    return (
      '<div class="mgmt-card" style="border-top:4px solid #d97706;">' +
        '<h3 class="mgmt-card-title">1. 会社とのエネルギーの噛み合い方 <span class="mgmt-gate-badge" style="margin:0;">相性スコア ' + em.score + '点｜' + esc(em.matchType) + '</span></h3>' +
        '<div class="mgmt-grid-2" style="margin-bottom:8px;">' +
          '<div><div style="font-size:12px; font-weight:700; color:#64748b;">候補者の命式</div>' + renderPillarRow(candMeishiki) + '</div>' +
          '<div><div style="font-size:12px; font-weight:700; color:#64748b;">会社の命式</div>' + renderPillarRow(compMeishiki) + '</div>' +
        '</div>' +
        '<p style="font-size:14px; font-weight:700; color:#0f172a; margin:8px 0;">' + esc(em.summary) + '</p>' +
        '<div class="callout-box callout-ok"><strong>配置最適役割：' + esc(em.bestRole) + '</strong><br>' + esc(em.companyGapFilled) + '</div>' +
        '<div class="callout-box callout-gold"><strong>注意すべき摩擦ポイント：</strong><br>' + esc(em.frictionPoints) + '</div>' +
      '</div>' +

      '<div class="mgmt-card">' +
        '<h3 class="mgmt-card-title">2. 面接で聞くべき3つの質問</h3>' +
        qHtml +
      '</div>' +

      '<div class="mgmt-card">' +
        '<h3 class="mgmt-card-title">3. 入社後に活かすための接し方</h3>' +
        '<div class="callout-box callout-gold"><strong>入社後90日の立ち上げ方針：</strong><br>' + esc(og.first90Days) + '</div>' +
        '<div class="callout-box callout-ok"><strong>響く指示・声かけ：</strong><br>' + esc(og.effectiveInstruction) + '</div>' +
        '<div class="callout-box callout-ng"><strong>避けるべきNG対応：</strong><br>' + esc(og.ngApproach) + '</div>' +
        '<div style="margin-top:12px; font-size:13px;"><strong>やる気スイッチ：</strong>' + esc(og.motivationSwitch) + '</div>' +
        '<div style="margin-top:12px; font-size:13px;"><strong>相性の良いメンター・教育担当候補：</strong><ul style="margin:6px 0 0; padding-left:20px;">' + mentorHtml + '</ul></div>' +
      '</div>'
    );
  }

  function renderRecruitTab(c) {
    var cfg = state.bundle.config || {};
    var companyDate = state.recruitInput.companyDate || cfg.companyFoundedDate || '';
    var cands = state.bundle.candidates || [];

    var historyHtml = cands.length ? cands.map(function (cd) {
      return (
        '<tr>' +
          '<td><strong>' + esc(cd.name) + '</strong></td>' +
          '<td>' + esc(cd.birthDate) + '</td>' +
          '<td>' + esc(cd.note || '—') + '</td>' +
          '<td style="white-space:nowrap;">' +
            '<button type="button" class="mgmt-btn mgmt-btn-outline mgmt-btn-sm" data-load-cand="' + esc(cd.id) + '">再表示</button> ' +
            '<button type="button" class="mgmt-btn mgmt-btn-danger mgmt-btn-sm" data-del-cand="' + esc(cd.id) + '">削除</button>' +
          '</td>' +
        '</tr>'
      );
    }).join('') : '<tr><td colspan="4" class="mgmt-muted">保存された診断履歴はまだありません。</td></tr>';

    var resultHtml = '';
    if (state.recruitResult) {
      resultHtml = renderRecruitResultHtml(
        state.recruitResult.diag,
        state.recruitResult.candMeishiki,
        state.recruitResult.compMeishiki
      );
    }

    return (
      '<div class="mgmt-card">' +
        '<h3 class="mgmt-card-title">🔍 採用・面接 命式相性診断</h3>' +
        '<p class="mgmt-muted" style="margin-top:0;">会社の命式と個人の命式に照らし合わせて「会社とのエネルギーの噛み合い方」「面接で聞くべき3つの質問」「入社後に活かすための接し方」を診断します。</p>' +
        '<div class="mgmt-grid-3">' +
          '<div class="mgmt-field"><label for="recCandName">候補者名</label><input id="recCandName" class="mgmt-input" type="text" placeholder="例：山田 太郎" value="' + esc(state.recruitInput.name) + '"></div>' +
          '<div class="mgmt-field"><label for="recCandBirth">個人の生年月日</label><input id="recCandBirth" class="mgmt-input" type="date" value="' + esc(state.recruitInput.birthDate) + '"></div>' +
          '<div class="mgmt-field"><label for="recCompBirth">会社の設立年月日（空欄可）</label><input id="recCompBirth" class="mgmt-input" type="date" value="' + esc(companyDate) + '"></div>' +
        '</div>' +
        '<div class="mgmt-field"><label for="recCandNote">応募職種・メモ（任意）</label><input id="recCandNote" class="mgmt-input" type="text" placeholder="例：現場リーダー候補 / 農場作業" value="' + esc(state.recruitInput.note) + '"></div>' +
        '<div style="display:flex; gap:10px; flex-wrap:wrap;">' +
          '<button type="button" id="btnRunRecruitDiag" class="mgmt-btn mgmt-btn-primary">✨ 診断を実行する</button>' +
          '<button type="button" id="btnSaveRecruitCand" class="mgmt-btn mgmt-btn-gold">💾 診断結果を保存</button>' +
        '</div>' +
      '</div>' +
      resultHtml +
      '<div class="mgmt-card">' +
        '<h3 class="mgmt-card-title">📁 過去の採用候補 診断履歴</h3>' +
        '<div class="mgmt-table-wrap"><table class="mgmt-table"><thead><tr><th>候補者名</th><th>生年月日</th><th>メモ</th><th>操作</th></tr></thead><tbody>' + historyHtml + '</tbody></table></div>' +
      '</div>'
    );
  }

  function renderSettingsTab(c) {
    var cfg = state.bundle.config || {};
    var memberOpts = '<option value="">（未選択）</option>' + c.members.map(function (m) {
      var sel = cfg.ceoMemberId === m.id || cfg.ceoMemberId === m.loginId ? ' selected' : '';
      return '<option value="' + esc(m.id) + '"' + sel + '>' + esc(m.name) + ' (' + esc(m.loginId) + ')</option>';
    }).join('');

    var fiscalOpts = '';
    for (var mo = 1; mo <= 12; mo++) {
      fiscalOpts += '<option value="' + mo + '"' + (Number(cfg.fiscalStartMonth) === mo ? ' selected' : '') + '>' + mo + '月始まり</option>';
    }

    var memberRows = c.members.map(function (m) {
      var key = memberKey(m);
      return (
        '<tr>' +
          '<td><strong>' + esc(m.name) + '</strong><br><small class="mgmt-muted">' + esc(m.loginId) + ' / ' + esc(m.role) + '</small></td>' +
          '<td>' + esc(m.department || m.location || '—') + '</td>' +
          '<td><input type="date" class="mgmt-input js-mb-date" data-member-key="' + esc(key) + '" value="' + esc(m.birthDate) + '"></td>' +
          '<td><input type="text" class="mgmt-input js-mb-note" data-member-key="' + esc(key) + '" placeholder="役割メモ（任意）" value="' + esc(m.roleNote) + '"></td>' +
        '</tr>'
      );
    }).join('');

    return (
      '<div class="mgmt-card">' +
        '<h3 class="mgmt-card-title">🏢 会社・代表者・閲覧セキュリティ設定</h3>' +
        '<div class="mgmt-grid-2">' +
          '<div class="mgmt-field"><label for="cfgCompanyName">会社名・屋号</label><input id="cfgCompanyName" class="mgmt-input" type="text" value="' + esc(cfg.companyName) + '" placeholder="例：株式会社 情熱ファーム"></div>' +
          '<div class="mgmt-field"><label for="cfgFoundedDate">会社設立年月日（会社の命式基準）</label><input id="cfgFoundedDate" class="mgmt-input" type="date" value="' + esc(cfg.companyFoundedDate) + '"></div>' +
          '<div class="mgmt-field"><label for="cfgCeoMember">代表者アカウント</label><select id="cfgCeoMember" class="mgmt-select">' + memberOpts + '</select></div>' +
          '<div class="mgmt-field"><label for="cfgCeoBirth">代表者の生年月日</label><input id="cfgCeoBirth" class="mgmt-input" type="date" value="' + esc(cfg.ceoBirthDate) + '"></div>' +
          '<div class="mgmt-field"><label for="cfgFiscalMonth">決算期首月</label><select id="cfgFiscalMonth" class="mgmt-select">' + fiscalOpts + '</select></div>' +
          '<div class="mgmt-field"><label for="cfgAllowedOwners">閲覧を許可するID（カンマ区切り・空欄ならownerのみ／未設定時は管理者）</label><input id="cfgAllowedOwners" class="mgmt-input" type="text" value="' + esc((cfg.allowedOwnerIds || []).join(', ')) + '" placeholder="例：ceo, owner01"></div>' +
        '</div>' +
        '<div class="mgmt-grid-2">' +
          '<div class="mgmt-field"><label for="cfgNewPasscode">経営者パスコード設定（変更する場合のみ入力）</label><input id="cfgNewPasscode" class="mgmt-input" type="password" placeholder="' + (cfg.passcodeHash ? '設定済み（変更時のみ入力）' : '未設定（任意で設定可能）') + '"></div>' +
          '<div class="mgmt-field" style="display:flex; align-items:flex-end; gap:10px;">' +
            (cfg.passcodeHash ? '<button type="button" id="btnClearPasscode" class="mgmt-btn mgmt-btn-danger">パスコードを解除</button>' : '<span class="mgmt-muted">現在パスコードロックは無効です</span>') +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="mgmt-card">' +
        '<h3 class="mgmt-card-title">👥 全メンバー生年月日・役割メモ一括登録</h3>' +
        '<div class="mgmt-table-wrap"><table class="mgmt-table"><thead><tr><th>メンバー</th><th>部署・拠点</th><th>生年月日</th><th>現場役割メモ</th></tr></thead><tbody>' + memberRows + '</tbody></table></div>' +
        '<div style="margin-top:16px; display:flex; justify-content:flex-end;">' +
          '<button type="button" id="btnSaveMgmtConfig" class="mgmt-btn mgmt-btn-primary">💾 経営者設定と生年月日を保存する</button>' +
        '</div>' +
      '</div>'
    );
  }

  function renderMain() {
    var main = document.getElementById('mgmtMainContent');
    if (!main || !state.computed) return;
    var c = state.computed;
    var cfg = state.bundle.config || {};
    var titleEl = document.getElementById('mgmtHeaderCompany');
    if (titleEl) {
      titleEl.textContent = (cfg.companyName ? cfg.companyName + '｜' : '') + '経営ダッシュボード（テスト中）';
    }

    var html = '';
    if (state.activeTab === 'summary') html = renderSummaryTab(c);
    else if (state.activeTab === 'roles') html = renderRolesTab(c);
    else if (state.activeTab === 'friction') html = renderFrictionTab(c);
    else if (state.activeTab === 'cycle') html = renderCycleTab(c);
    else if (state.activeTab === 'focus') html = renderFocusTab(c);
    else if (state.activeTab === 'recruit') html = renderRecruitTab(c);
    else if (state.activeTab === 'settings') html = renderSettingsTab(c);

    main.innerHTML = html;
    bindDynamicEvents();
  }

  function openPairModal(idA, idB) {
    if (!state.computed) return;
    var mA = state.computed.members.find(function (m) { return m.id === idA; });
    var mB = state.computed.members.find(function (m) { return m.id === idB; });
    if (!mA || !mB || !mA.meishiki || !mB.meishiki) return;

    var p = M.analyzePairCompatibility(mA.meishiki, mB.meishiki);
    var relList = p.relations.length ? p.relations.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') : '<li>標準的なエネルギー配置</li>';
    var body = document.getElementById('mgmtPairModalBody');
    var modal = document.getElementById('mgmtPairModal');
    if (!body || !modal) return;

    body.innerHTML =
      '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">' +
        '<h3 style="margin:0; font-size:17px;">🤝 ' + esc(mA.name) + ' × ' + esc(mB.name) + '</h3>' +
        '<button type="button" id="btnClosePairModal" class="mgmt-btn mgmt-btn-outline mgmt-btn-sm">閉じる ×</button>' +
      '</div>' +
      '<div style="font-size:22px; font-weight:800; color:#0f172a; margin-bottom:8px;">' + p.grade + ' ' + p.score + '点 <small style="font-size:13px; color:#64748b;">(' + esc(p.label) + ')</small></div>' +
      '<p style="font-size:13px; line-height:1.6;">' + esc(p.summary) + '</p>' +
      '<div style="font-size:13px; margin-bottom:10px;"><strong>干支・五行の根拠：</strong><ul style="margin:4px 0 0; padding-left:20px;">' + relList + '</ul></div>' +
      '<div class="callout-box callout-ng"><strong>摩擦リスク：</strong><br>' + esc(p.frictionRisk) + '</div>' +
      '<div class="callout-box callout-ok"><strong>現場での配置・声かけ対策：</strong><br>' + esc(p.teamAdvice) + '</div>';

    modal.classList.add('is-open');
    var closeBtn = document.getElementById('btnClosePairModal');
    if (closeBtn) closeBtn.onclick = function () { modal.classList.remove('is-open'); };
  }

  function runRecruitDiagnosis() {
    var name = String((document.getElementById('recCandName') || {}).value || '').trim();
    var birthDate = String((document.getElementById('recCandBirth') || {}).value || '').trim();
    var companyDate = String((document.getElementById('recCompBirth') || {}).value || '').trim();
    var note = String((document.getElementById('recCandNote') || {}).value || '').trim();
    state.recruitInput = Object.assign({}, state.recruitInput, {
      name: name, birthDate: birthDate, companyDate: companyDate, note: note
    });
    if (!name || !birthDate) {
      toast('候補者名と生年月日を入力してください', true);
      return null;
    }
    var candMeishiki = M.calcPillars(birthDate);
    if (!candMeishiki) {
      toast('生年月日の形式が正しくありません', true);
      return null;
    }
    var compMeishiki = companyDate ? M.calcPillars(companyDate) : (state.computed && state.computed.companyMeishiki);
    var diag = M.diagnoseCandidate(compMeishiki, candMeishiki, state.computed ? state.computed.members : []);
    state.recruitResult = { diag: diag, candMeishiki: candMeishiki, compMeishiki: compMeishiki };
    renderMain();
    return state.recruitResult;
  }

  async function saveRecruitCandidate() {
    var res = runRecruitDiagnosis();
    if (!res) return;
    try {
      var saved = await callApi('mgmt_saveCandidate', {
        candidate: {
          id: state.recruitInput.id || undefined,
          name: state.recruitInput.name,
          birthDate: state.recruitInput.birthDate,
          note: state.recruitInput.note
        }
      });
      if (saved && saved.candidates) {
        state.bundle.candidates = saved.candidates;
        state.recruitInput.id = saved.candidate ? saved.candidate.id : '';
      }
      toast('採用候補の診断を保存しました');
      renderMain();
    } catch (e) {
      toast(e.message || '保存に失敗しました', true);
    }
  }

  async function saveMgmtConfig(clearPasscode) {
    try {
      var companyName = String((document.getElementById('cfgCompanyName') || {}).value || '').trim();
      var companyFoundedDate = String((document.getElementById('cfgFoundedDate') || {}).value || '').trim();
      var ceoMemberId = String((document.getElementById('cfgCeoMember') || {}).value || '').trim();
      var ceoBirthDate = String((document.getElementById('cfgCeoBirth') || {}).value || '').trim();
      var fiscalStartMonth = parseInt((document.getElementById('cfgFiscalMonth') || {}).value || '1', 10) || 1;
      var allowedRaw = String((document.getElementById('cfgAllowedOwners') || {}).value || '');
      var allowedOwnerIds = allowedRaw.split(/[,、\s]+/).map(function (s) { return s.trim(); }).filter(Boolean);
      var newPass = String((document.getElementById('cfgNewPasscode') || {}).value || '').trim();

      var mbDates = {};
      document.querySelectorAll('.js-mb-date').forEach(function (inp) {
        var key = inp.getAttribute('data-member-key');
        if (!key) return;
        mbDates[key] = mbDates[key] || { birthDate: '', roleNote: '' };
        mbDates[key].birthDate = String(inp.value || '').trim();
      });
      document.querySelectorAll('.js-mb-note').forEach(function (inp) {
        var key = inp.getAttribute('data-member-key');
        if (!key) return;
        mbDates[key] = mbDates[key] || { birthDate: '', roleNote: '' };
        mbDates[key].roleNote = String(inp.value || '').trim();
      });

      var payload = {
        clearPasscode: !!clearPasscode,
        config: {
          companyName: companyName,
          companyFoundedDate: companyFoundedDate,
          ceoMemberId: ceoMemberId,
          ceoBirthDate: ceoBirthDate,
          fiscalStartMonth: fiscalStartMonth,
          allowedOwnerIds: allowedOwnerIds,
          memberBirthDates: mbDates
        }
      };

      if (!clearPasscode && newPass) {
        payload.config.passcodeHash = await sha256Hex(newPass);
        try { sessionStorage.setItem(PASSCODE_SESSION_KEY, payload.config.passcodeHash); } catch (e) {}
      }
      if (clearPasscode) {
        try { sessionStorage.removeItem(PASSCODE_SESSION_KEY); } catch (e) {}
      }

      var res = await callApi('mgmt_saveConfig', payload);
      if (res && res.config) {
        state.bundle.config = res.config;
        state.computed = computeFinancialAndOrg(state.bundle);
      }
      toast('経営者設定を保存しました');
      renderMain();
    } catch (e) {
      toast(e.message || '設定の保存に失敗しました', true);
    }
  }

  function bindDynamicEvents() {
    document.querySelectorAll('[data-goto-tab]').forEach(function (btn) {
      btn.onclick = function () {
        switchTab(btn.getAttribute('data-goto-tab'));
      };
    });

    document.querySelectorAll('[data-pair-a]').forEach(function (btn) {
      btn.onclick = function () {
        openPairModal(btn.getAttribute('data-pair-a'), btn.getAttribute('data-pair-b'));
      };
    });

    var runBtn = document.getElementById('btnRunRecruitDiag');
    if (runBtn) runBtn.onclick = runRecruitDiagnosis;

    var saveCandBtn = document.getElementById('btnSaveRecruitCand');
    if (saveCandBtn) saveCandBtn.onclick = saveRecruitCandidate;

    document.querySelectorAll('[data-load-cand]').forEach(function (btn) {
      btn.onclick = function () {
        var cid = btn.getAttribute('data-load-cand');
        var item = (state.bundle.candidates || []).find(function (x) { return x.id === cid; });
        if (!item) return;
        state.recruitInput = {
          id: item.id,
          name: item.name,
          birthDate: item.birthDate,
          note: item.note || '',
          companyDate: (state.bundle.config && state.bundle.config.companyFoundedDate) || ''
        };
        var candM = M.calcPillars(item.birthDate);
        var compM = state.computed.companyMeishiki;
        state.recruitResult = {
          diag: M.diagnoseCandidate(compM, candM, state.computed.members),
          candMeishiki: candM,
          compMeishiki: compM
        };
        renderMain();
      };
    });

    document.querySelectorAll('[data-del-cand]').forEach(function (btn) {
      btn.onclick = async function () {
        var cid = btn.getAttribute('data-del-cand');
        try {
          var res = await callApi('mgmt_deleteCandidate', { id: cid });
          if (res && res.candidates) state.bundle.candidates = res.candidates;
          toast('診断履歴を削除しました');
          renderMain();
        } catch (e) {
          toast(e.message || '削除に失敗しました', true);
        }
      };
    });

    var saveCfgBtn = document.getElementById('btnSaveMgmtConfig');
    if (saveCfgBtn) saveCfgBtn.onclick = function () { saveMgmtConfig(false); };

    var clearPassBtn = document.getElementById('btnClearPasscode');
    if (clearPassBtn) clearPassBtn.onclick = function () { saveMgmtConfig(true); };
  }

  function switchTab(tabKey) {
    state.activeTab = tabKey || 'summary';
    document.querySelectorAll('.mgmt-tab-btn').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-tab') === state.activeTab);
    });
    renderMain();
  }

  async function loadDashboard() {
    if (!isLoggedIn()) {
      showGate('mgmtLoginGate');
      return;
    }
    var isDev = false;
    try {
      if (typeof global.isDeveloperUser_ === 'function') {
        isDev = !!global.isDeveloperUser_();
      } else {
        var rawRole = String(localStorage.getItem('passionMapUserRawRole') || '').trim().toLowerCase();
        var uiRole = String(localStorage.getItem('passionMapUserRole') || '').trim();
        isDev = (rawRole === 'developer' || rawRole === '開発者' || uiRole === '開発者');
      }
    } catch (eDev) {}
    if (!isDev) {
      var devReasonEl = document.getElementById('mgmtDeniedReason');
      var devUserEl = document.getElementById('mgmtDeniedUser');
      if (devReasonEl) devReasonEl.textContent = 'この画面（テスト中）は開発者アカウントのみ閲覧できます。';
      if (devUserEl) {
        var uid = String(localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '');
        var uname = String(localStorage.getItem('passionMapUserName') || '');
        var urole = String(localStorage.getItem('passionMapUserRawRole') || localStorage.getItem('passionMapUserRole') || '');
        devUserEl.textContent = (uname || uid) ? ('現在のログイン: ' + (uname || uid) + ' (' + uid + ' / ' + urole + ')') : '';
      }
      showGate('mgmtDeniedGate');
      return;
    }
    if (!state.bundle) {
      showStatusGate('loading');
    }
    initSelectors();
    try {
      var res = await callApi('mgmt_getDashboardBundle', { year: state.year });
      if (!res || res.allowed === false) {
        var reasonEl = document.getElementById('mgmtDeniedReason');
        var userEl = document.getElementById('mgmtDeniedUser');
        if (reasonEl) reasonEl.textContent = (res && res.reason) || '経営者アカウントのみ閲覧できます。';
        if (userEl) {
          userEl.textContent = res && res.currentUser
            ? ('現在のログイン: ' + res.currentUser.name + ' (' + res.currentUser.loginId + ' / ' + res.currentUser.role + ')')
            : '';
        }
        showGate('mgmtDeniedGate');
        return;
      }

      state.bundle = res;
      var passHash = (res.config && res.config.passcodeHash) || '';
      if (passHash) {
        var unlockedHash = '';
        try { unlockedHash = sessionStorage.getItem(PASSCODE_SESSION_KEY) || ''; } catch (e) {}
        if (unlockedHash !== passHash) {
          showGate('mgmtPasscodeGate');
          return;
        }
      }

      state.computed = computeFinancialAndOrg(res);
      showGate('mgmtAppShell');
      renderMain();
    } catch (e) {
      var errMsg = (e && e.message) || 'データの読み込みに失敗しました';
      toast(errMsg, true);
      if (!state.bundle) {
        showStatusGate('error', errMsg);
      }
    }
  }

  async function handleLoginSubmit() {
    var uid = String((document.getElementById('mgmtLoginId') || {}).value || '').trim();
    var pw = String((document.getElementById('mgmtLoginPw') || {}).value || '');
    var errEl = document.getElementById('mgmtLoginError');
    var btn = document.getElementById('btnMgmtLogin');
    if (errEl) errEl.style.display = 'none';
    if (!uid || !pw) {
      if (errEl) { errEl.textContent = 'スタッフIDとパスワードを入力してください'; errEl.style.display = 'block'; }
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '確認中...'; }
    try {
      var data = await callApi('login', { orgId: (uid.indexOf('@') >= 0 && !localStorage.getItem('passionMapOrgId')) ? '' : undefined, userId: uid, password: pw });
      if (!data || data.success === false) {
        if (errEl) { errEl.textContent = (data && data.message) || 'ログインに失敗しました'; errEl.style.display = 'block'; }
        return;
      }
      saveLoginLocal(data.userId || uid, pw, data.name || uid, data.role || '作業員', data.spreadsheetId || '', data.location || '', {
        orgSlug: data.orgSlug || '',
        orgId: data.orgId || '',
        orgName: data.orgName || '',
        rawRole: data.rawRole || ''
      });
      await loadDashboard();
    } catch (e) {
      if (errEl) { errEl.textContent = e.message || String(e); errEl.style.display = 'block'; }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'ログインして開く'; }
    }
  }

  async function handlePasscodeUnlock() {
    var inp = document.getElementById('mgmtPasscodeInput');
    var errEl = document.getElementById('mgmtPasscodeError');
    if (errEl) errEl.style.display = 'none';
    var raw = String((inp && inp.value) || '').trim();
    if (!raw) {
      if (errEl) { errEl.textContent = 'パスコードを入力してください'; errEl.style.display = 'block'; }
      return;
    }
    var hex = await sha256Hex(raw);
    var expected = (state.bundle && state.bundle.config && state.bundle.config.passcodeHash) || '';
    if (hex !== expected) {
      if (errEl) { errEl.textContent = 'パスコードが一致しません'; errEl.style.display = 'block'; }
      return;
    }
    try { sessionStorage.setItem(PASSCODE_SESSION_KEY, hex); } catch (e) {}
    state.computed = computeFinancialAndOrg(state.bundle);
    showGate('mgmtAppShell');
    renderMain();
  }

  function bindStaticEvents() {
    var loginBtn = document.getElementById('btnMgmtLogin');
    if (loginBtn) loginBtn.onclick = handleLoginSubmit;

    var passBtn = document.getElementById('btnMgmtPasscodeUnlock');
    if (passBtn) passBtn.onclick = handlePasscodeUnlock;

    var switchBtn = document.getElementById('btnMgmtSwitchAccount');
    if (switchBtn) {
      switchBtn.onclick = function () {
        showGate('mgmtLoginGate');
      };
    }

    var retryBtn = document.getElementById('btnMgmtRetry');
    if (retryBtn) retryBtn.onclick = loadDashboard;

    var errSwitchBtn = document.getElementById('btnMgmtErrorSwitch');
    if (errSwitchBtn) {
      errSwitchBtn.onclick = function () {
        showGate('mgmtLoginGate');
      };
    }

    var reloadBtn = document.getElementById('btnMgmtReload');
    if (reloadBtn) reloadBtn.onclick = loadDashboard;

    var ySel = document.getElementById('mgmtYearSelect');
    if (ySel) {
      ySel.onchange = function () {
        state.year = ySel.value;
        loadDashboard();
      };
    }

    var mSel = document.getElementById('mgmtMonthSelect');
    if (mSel) {
      mSel.onchange = function () {
        state.month = mSel.value;
        if (state.bundle) {
          state.computed = computeFinancialAndOrg(state.bundle);
          renderMain();
        }
      };
    }

    document.querySelectorAll('.mgmt-tab-btn').forEach(function (b) {
      b.onclick = function () { switchTab(b.getAttribute('data-tab')); };
    });

    var pairModal = document.getElementById('mgmtPairModal');
    if (pairModal) {
      pairModal.onclick = function (e) {
        if (e.target === pairModal) pairModal.classList.remove('is-open');
      };
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindStaticEvents();
    loadDashboard();
  });
})(window);
