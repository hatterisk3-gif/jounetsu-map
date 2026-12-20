/**
 * 自動作業予定生成 UI（schedule.html）
 * - シフト・有給・定休・作業内容/期限から1時間単位の作業予定表を自動作成
 * - スタッフごとの勤務時間（例: 08:00〜17:00 昼休憩 12:00〜13:00、09:00〜15:00 等）設定
 * - 7日間の人数不足・稼働超過アラート（カレンダー予測バー）＋時間帯別不足アラート
 * - 各1時間コマの詳細メモ記載・手動ロック・延長・印刷（全体表 / 個人別）
 */
(function () {
  'use strict';

  var WD_LABELS = ['日', '月', '火', '水', '木', '金', '土'];

  var state = {
    date: '',
    data: null,
    planDraft: null,
    dirty: false,
    editingSlot: null, // { uid, h }
    editingStaffUid: '',
    preserveLocked: true,
    showTaskPanel: false
  };

  function eng() {
    return window.PassionMapWorkAssignEngine || null;
  }

  function shiftEng() {
    return window.PassionMapShiftEngine || null;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function cloneJson(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function localTodayYmd() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function addDays(ymd, delta) {
    var e = eng();
    if (e && typeof e.addDaysYmd === 'function') return e.addDaysYmd(ymd, delta);
    var p = String(ymd || '').split('-').map(Number);
    if (p.length < 3 || !p[0]) return localTodayYmd();
    var dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + (parseInt(delta, 10) || 0)));
    return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }

  function weekdayJa(ymd) {
    var e = eng();
    var w = e && typeof e.weekdayOfYmd === 'function' ? e.weekdayOfYmd(ymd) : -1;
    return w >= 0 ? (WD_LABELS[w] || '') : '';
  }

  function mdWLabel(ymd) {
    var p = String(ymd || '').split('-');
    if (p.length < 3) return ymd || '';
    return Number(p[1]) + '/' + Number(p[2]) + '(' + weekdayJa(ymd) + ')';
  }

  function myId() {
    return localStorage.getItem('passionMapUserId') || '';
  }

  function isAdmin() {
    var role = localStorage.getItem('passionMapUserRole') || '';
    return role.indexOf('管理') >= 0 || role === 'admin' || role === 'Admin' || role === 'owner';
  }

  function buildCtx(data) {
    data = data || state.data || {};
    return {
      config: data.config || {},
      shiftPlansByYm: data.shiftPlansByYm || {},
      leaves: data.leaves || []
    };
  }

  function ensureDraftScaffold() {
    if (state.planDraft && state.planDraft.slots) return state.planDraft;
    var data = state.data || {};
    var e = eng();
    var ctx = buildCtx(data);
    var staff = Array.isArray(data.staff) ? data.staff : [];
    var staffHours = {};
    var slots = {};
    staff.forEach(function (m) {
      if (!m || !m.userId) return;
      var av = e ? e.resolveStaffAvailability(state.date, m, ctx) : { available: true };
      if (!av.available) return;
      var hrs = e ? e.resolveStaffHours(m, data.config || {}, null) : { start: '08:00', end: '17:00', noBreak: false, slots: [8,9,10,11,13,14,15,16] };
      staffHours[m.userId] = { start: hrs.start, end: hrs.end, noBreak: hrs.noBreak, slots: hrs.slots.slice() };
      slots[m.userId] = {};
    });
    state.planDraft = {
      date: state.date,
      status: 'draft',
      staffHours: staffHours,
      slots: slots,
      unassigned: [],
      taskOverrides: {}
    };
    return state.planDraft;
  }

  window.openWorkAssignPlanner = async function (opts) {
    opts = opts || {};
    state.date = opts.date || localTodayYmd();
    state.data = null;
    state.planDraft = null;
    state.dirty = false;
    state.editingSlot = null;
    state.editingStaffUid = '';

    var modal = document.getElementById('workAssignModal');
    var body = document.getElementById('workAssignBody');
    if (!modal || !body) {
      alert('作業割振の表示領域が見つかりません');
      return;
    }
    modal.style.display = 'flex';
    await loadWorkAssignData(true);
  };

  window.closeWorkAssignPlanner = function () {
    if (state.dirty) {
      if (!confirm('未保存の作業予定があります。閉じてもよろしいですか？')) return;
    }
    var modal = document.getElementById('workAssignModal');
    if (modal) modal.style.display = 'none';
  };

  async function loadWorkAssignData(showProgress) {
    var body = document.getElementById('workAssignBody');
    if (!body) return;
    var loading = showProgress && window.AppLoading
      ? AppLoading.inline(body, {
          label: '作業予定・シフトを読み込み中...',
          detail: state.date + ' のシフトと未完了作業を取得しています',
          delay: 0
        })
      : null;

    try {
      if (typeof callGAS !== 'function') throw new Error('通信モジュールが未読込です');
      var res = await callGAS('getWorkAssignData', {
        requesterId: myId(),
        date: state.date,
        rangeDays: 7
      });
      if (loading) loading.done();
      if (!res || res.success === false) {
        body.innerHTML = '<div style="color:#c62828;padding:16px;">' + esc((res && res.message) || '取得に失敗しました') + '</div>';
        return;
      }
      state.data = res;
      state.planDraft = res.plan ? cloneJson(res.plan) : null;
      state.dirty = false;
      state.editingSlot = null;
      state.editingStaffUid = '';
      renderWorkAssignBody();
    } catch (e) {
      if (loading) loading.done();
      body.innerHTML = '<div style="color:#c62828;padding:16px;">エラー: ' + esc(e.message || e) + '</div>';
    }
  }

  function renderWorkAssignBody() {
    var body = document.getElementById('workAssignBody');
    if (!body) return;
    var data = state.data || {};
    var e = eng();
    var adminFlag = !!(data.isAdmin || isAdmin());
    var ctx = buildCtx(data);
    var staff = Array.isArray(data.staff) ? data.staff : [];
    var tasks = Array.isArray(data.tasks) ? data.tasks : [];
    var config = data.config || {};
    var plan = state.planDraft;

    // ステータスバッジ
    var statusBadge = '<span class="shift-status-badge shift-status-empty">未作成</span>';
    if (plan) {
      if (plan.status === 'published' && !state.dirty) {
        statusBadge = '<span class="shift-status-badge shift-status-published">公開済</span>';
      } else if (state.dirty) {
        statusBadge = '<span class="shift-status-badge shift-status-draft">編集中（未保存）</span>';
      } else {
        statusBadge = '<span class="shift-status-badge shift-status-draft">下書き保存済</span>';
      }
    }

    // 1. 日付ナビ
    var navHtml = `
      <div class="wa-nav-bar">
        <div class="wa-nav-left">
          <button type="button" class="att-nav-btn" onclick="waShiftDate(-1)">◀ 前日</button>
          <button type="button" class="att-btn att-btn-ghost" onclick="waGoToday()">今日</button>
          <input type="date" value="${esc(state.date)}" onchange="waPickDate(this.value)" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px;font-weight:bold;">
          <span style="font-weight:bold;color:#4a148c;font-size:14px;">（${esc(weekdayJa(state.date))}）</span>
          <button type="button" class="att-nav-btn" onclick="waShiftDate(1)">翌日 ▶</button>
        </div>
        <div>${statusBadge}</div>
      </div>
    `;

    // 2. ツールバー
    var toolbarHtml = adminFlag
      ? `<div class="shift-toolbar">
          <div class="shift-toolbar-group">
            <button type="button" class="att-btn shift-btn-primary" onclick="waGenerateNow()">⚡ 自動割振</button>
            <label style="font-size:12px;display:flex;align-items:center;gap:4px;cursor:pointer;">
              <input type="checkbox" ${state.preserveLocked ? 'checked' : ''} onchange="waTogglePreserveLocked(this.checked)">
              手動編集を保持
            </label>
            <button type="button" class="att-btn att-btn-ghost" onclick="waOpenShiftRules()">⚙️ 勤務時間設定</button>
          </div>
          <div class="shift-toolbar-group">
            <button type="button" class="att-btn att-btn-ghost" onclick="waSaveDraft(false)" ${!plan ? 'disabled' : ''}>💾 下書き保存</button>
            <button type="button" class="att-btn shift-btn-publish" onclick="waSaveDraft(true)" ${!plan ? 'disabled' : ''}>✅ 確定・公開</button>
            <button type="button" class="att-btn att-btn-ghost" onclick="waPrintAll()">🖨️ 印刷（全体）</button>
            <button type="button" class="att-btn att-btn-ghost" onclick="waPrintPersonal()">🖨️ 個人別印刷</button>
          </div>
        </div>`
      : `<div class="shift-toolbar">
          <div class="shift-toolbar-group">${statusBadge}</div>
          <div class="shift-toolbar-group">
            <button type="button" class="att-btn att-btn-ghost" onclick="waPrintAll()" ${!plan ? 'disabled' : ''}>🖨️ 印刷（全体）</button>
            <button type="button" class="att-btn att-btn-ghost" onclick="waPrintPersonal()" ${!plan ? 'disabled' : ''}>🖨️ 個人別印刷</button>
          </div>
        </div>`;

    // 3. 7日間予報ストリップ
    var forecast = e ? e.forecastRange({ fromYmd: state.date, days: 7, staff: staff, tasks: tasks, config: config, ctx: ctx }) : [];
    var forecastHtml = '<div class="wa-forecast-strip">' + forecast.map(function (fc) {
      var icon = fc.status === 'short' ? '🚨' : (fc.status === 'warn' ? '⚠️' : '✅');
      var cls = 'wa-fc-card wa-fc-' + fc.status + (fc.date === state.date ? ' active' : '');
      var tip = fc.reasons && fc.reasons.length ? fc.reasons.join(' / ') : '余裕あり';
      return `<button type="button" class="${cls}" title="${esc(tip)}" onclick="waPickDate('${fc.date}')">
        <div class="wa-fc-date">${esc(mdWLabel(fc.date))} ${icon}</div>
        <div class="wa-fc-meta">出勤 ${fc.availableCount}人 / 能力 ${fc.capacityHours}h</div>
        <div class="wa-fc-meta">期限作業 ${fc.demandHours}h${fc.reasons.length ? ' · ' + esc(fc.reasons[0]) : ''}</div>
      </button>`;
    }).join('') + '</div>';

    // 現在の出荷締切（最新ヘルパー優先、なければ getWorkAssignData レスポンス）
    var sdList = (window.PassionMapShippingDeadlines && typeof window.PassionMapShippingDeadlines.getAll === 'function' && window.PassionMapShippingDeadlines.getAll().length)
      ? window.PassionMapShippingDeadlines.getAll()
      : (Array.isArray(data.shippingDeadlines) ? data.shippingDeadlines : []);

    // 当日解析
    var analysis = e ? e.analyzeDayPlan({
      dateYmd: state.date,
      staff: staff,
      plan: plan || {},
      tasks: tasks,
      config: config,
      ctx: ctx,
      shippingDeadlines: sdList
    }) : { hours: [], alerts: [], capacityHours: 0, demandHours: 0, onDutyCount: 0, minStaff: 0, shippingDeadlines: [], overrunCells: {} };
    var dayDeadlines = Array.isArray(analysis.shippingDeadlines) ? analysis.shippingDeadlines : [];
    var overrunCells = analysis.overrunCells || {};

    // 出荷締切ストリップ
    var dlStripHtml = dayDeadlines.length
      ? '<div class="wa-dl-strip">' +
          '<span class="wa-dl-strip-title">🚚 本日の出荷締切</span>' +
          dayDeadlines.map(function (dl) {
            var stCls = dl.overrunCount > 0 ? ' is-over' : (dl.assignedCount > 0 ? ' is-ok' : ' is-warn');
            var stTxt = dl.overrunCount > 0 ? ('⚠️ 超過' + dl.overrunCount + '件') : (dl.assignedCount > 0 ? ('✅ ' + dl.assignedSummary) : '⚠️ 未割当');
            return '<div class="wa-dl-card' + stCls + '" style="border-left-color:' + esc(dl.color) + ';">' +
              '<span class="wa-dl-time" style="color:' + esc(dl.color) + ';">' + esc(dl.deadlineTime) + '</span>' +
              '<span class="wa-dl-label">' + esc(dl.shortLabel) + '</span>' +
              (dl.prepMinutes > 0 ? '<span class="wa-dl-prep">準備' + esc(dl.prepStartTime) + '〜</span>' : '') +
              '<span class="wa-dl-status">' + esc(stTxt) + '</span>' +
            '</div>';
          }).join('') +
          '<button type="button" class="att-btn att-btn-sm att-btn-ghost" onclick="window.PassionMapShippingDeadlines && window.PassionMapShippingDeadlines.openSettings()">⚙️ 締切設定</button>' +
        '</div>'
      : '';

    // 4. アラートパネル
    var alerts = analysis.alerts || [];
    var alertsHtml = alerts.length
      ? `<div class="shift-warnings"><strong>⚠️ 人数・作業アラート（${alerts.length}件）</strong><ul>${alerts.map(function (a) {
          var prefix = a.level === 'danger' ? '🚨 ' : '⚠️ ';
          return `<li>${prefix}${esc(a.text)}</li>`;
        }).join('')}</ul></div>`
      : `<div class="shift-ok-bar">✅ 出勤 ${analysis.onDutyCount}人（稼働能力 ${analysis.capacityHours}人時 / 候補作業 ${analysis.demandHours}人時）— 人数不足・期限超過アラートはありません</div>`;

    // 出勤メンバー・休みメンバー分類
    var onDuty = [];
    var offDuty = [];
    staff.forEach(function (m) {
      var av = e ? e.resolveStaffAvailability(state.date, m, ctx) : { available: true, reason: '出勤' };
      if (av.available) {
        var dayOv = plan && plan.staffHours && plan.staffHours[m.userId];
        var hrs = e ? e.resolveStaffHours(m, config, dayOv) : { start: '08:00', end: '17:00', noBreak: false, slots: [8,9,10,11,13,14,15,16] };
        onDuty.push({ member: m, av: av, hrs: hrs });
      } else {
        offDuty.push({ member: m, av: av });
      }
    });

    // 非管理者かつ未公開時
    if (!adminFlag && !plan) {
      body.innerHTML = navHtml + toolbarHtml + forecastHtml + alertsHtml +
        '<div class="att-warn">この日の作業予定はまだ公開されていません。管理者が公開するとここに表示されます。</div>' +
        '<div class="att-actions"><button type="button" class="att-btn att-btn-close" onclick="closeWorkAssignPlanner()">閉じる</button></div>';
      return;
    }

    // 5. 時間帯カレンダー（縦＝メンバー、横＝1時間単位）
    var curUserId = myId();
    var slotsObj = (plan && plan.slots) || {};
    var hoursList = analysis.hours || [];
    var brStartH = Math.floor(((e && e.hmToMin(config.defaultBreakStart || '12:00')) || 720) / 60);
    var brEndH = Math.ceil(((e && e.hmToMin(config.defaultBreakEnd || '13:00')) || 780) / 60);

    var staffHoursEditorHtml = (adminFlag && state.editingStaffUid) ? renderStaffHoursEditor(onDuty, config) : '';

    var hourHeadersHtml = hoursList.map(function (hr) {
      var h = hr.h;
      var hStart = h * 60;
      var hEnd = (h + 1) * 60;
      var brCls = hr.isBreakWindow ? ' wa-hour-break' : '';
      var dlEndingHere = dayDeadlines.filter(function (dl) {
        return (dl.deadlineMins === hEnd) || (dl.deadlineMins > hStart && dl.deadlineMins < hEnd);
      });
      var inPrep = dayDeadlines.some(function (dl) {
        return dl.prepMinutes > 0 && hStart < dl.deadlineMins && hEnd > dl.prepStartMins;
      });
      var dlCls = (dlEndingHere.length ? ' wa-hour-dl-end' : '') + (inPrep ? ' wa-hour-dl-prep' : '');
      var dlBadges = dlEndingHere.map(function (dl) {
        return '<div class="wa-hour-dl-badge" style="background:' + esc(dl.color) + ';" title="' + esc(dl.displayLabel + ' ' + dl.deadlineTime + '締切') + '">🚩 ' + esc(dl.deadlineTime) + '締切</div>';
      }).join('');
      return `<th class="wa-hour-th${brCls}${dlCls}"><div>${pad2(h)}:00</div><div class="wa-hour-sub">〜${pad2(h + 1)}:00</div>${dlBadges}</th>`;
    }).join('');

    var memberRowsHtml = onDuty.map(function (od) {
      var m = od.member;
      var uid = m.userId;
      var hrs = od.hrs;
      var isMe = uid === curUserId;
      var hrsText = hrs.start + '〜' + hrs.end + (hrs.noBreak ? '(休なし)' : '');
      var clickAttr = adminFlag ? ` onclick="waOpenStaffHoursEditor('${esc(uid)}')" style="cursor:pointer;" title="クリックしてこの日の勤務時間を変更"` : '';
      var startH = Math.floor(((e && e.hmToMin(hrs.start)) || 480) / 60);
      var endH = Math.ceil(((e && e.hmToMin(hrs.end)) || 1020) / 60);

      var tds = hoursList.map(function (hr) {
        var h = hr.h;
        var hk = pad2(h);
        var inSlots = hrs.slots.indexOf(h) >= 0;

        if (!inSlots) {
          if (!hrs.noBreak && h >= startH && h < endH && h >= brStartH && h < brEndH) {
            return '<td class="wa-cell-break">🍱 昼休憩</td>';
          }
          return '<td class="wa-cell-off">—</td>';
        }

        var cell = slotsObj[uid] && slotsObj[uid][hk];
        var isSel = state.editingSlot && state.editingSlot.uid === uid && state.editingSlot.h === h;
        var selCls = isSel ? ' selected' : '';
        if (!cell) {
          if (adminFlag) {
            return `<td><button type="button" class="wa-cell-empty${selCls}" onclick="waSelectSlot('${esc(uid)}', ${h})">＋ 空き</button></td>`;
          }
          return '<td class="wa-cell-empty-ro">空き</td>';
        }

        var lockIcon = cell.locked ? ' 🔒' : '';
        var cellOverList = overrunCells[uid + ':' + hk] || [];
        var overCls = cellOverList.length ? ' wa-slot-dl-over' : '';
        var overTag = cellOverList.length
          ? `<div class="wa-slot-dl-tag">⚠️ 締切超過(${esc(cellOverList[0].deadlineTime)})</div>`
          : '';
        var detailPreview = cell.detail ? `<div class="wa-slot-detail">${esc(cell.detail)}</div>` : '';
        var fieldLine = [cell.field, cell.crop].filter(Boolean).join(' / ');
        var cardHtml = `
          <div class="wa-slot-title">${esc(cell.title || '作業')}${lockIcon}</div>
          ${fieldLine ? `<div class="wa-slot-sub">${esc(fieldLine)}</div>` : ''}
          ${overTag}
          ${detailPreview}
        `;
        if (adminFlag) {
          return `<td><button type="button" class="wa-slot${cell.locked ? ' locked' : ''}${selCls}${overCls}" onclick="waSelectSlot('${esc(uid)}', ${h})">${cardHtml}</button></td>`;
        }
        return `<td><div class="wa-slot readonly${cell.locked ? ' locked' : ''}${overCls}">${cardHtml}</div></td>`;
      }).join('');

      return `<tr class="${isMe ? 'wa-me-row' : ''}">
        <th class="wa-staff-col"${clickAttr}>
          <div class="wa-th-name">${esc(m.userName)}${isMe ? ' (自分)' : ''}</div>
          <div class="wa-th-meta">${esc(m.dept || '未設定')}</div>
          <div class="wa-th-hours">${esc(hrsText)}${adminFlag ? ' ✎' : ''}</div>
        </th>
        ${tds}
      </tr>`;
    }).join('');

    var countFooterHtml = hoursList.map(function (hr) {
      var countText = hr.isBreakWindow ? '休憩' : (hr.available + (hr.minStaff > 0 ? '/' + hr.minStaff : '人'));
      var countCls = hr.isShort ? ' wa-short' : '';
      return `<td class="wa-count-cell${countCls}">${esc(countText)}</td>`;
    }).join('');

    var gridHtml = `
      <div class="wa-grid-wrap">
        <table class="wa-grid">
          <thead>
            <tr>
              <th class="wa-staff-col">メンバー</th>
              ${hourHeadersHtml}
            </tr>
          </thead>
          <tbody>
            ${memberRowsHtml || '<tr><td colspan="' + (hoursList.length + 1) + '" style="padding:16px;color:#64748b;">出勤メンバーがいません</td></tr>'}
          </tbody>
          <tfoot>
            <tr>
              <th class="wa-staff-col">出勤人数</th>
              ${countFooterHtml}
            </tr>
          </tfoot>
        </table>
      </div>
    `;

    var slotEditorHtml = (adminFlag && state.editingSlot) ? renderSlotEditor(tasks, config, dayDeadlines, overrunCells) : '';

    var offChipsHtml = offDuty.length
      ? `<div class="wa-off-list"><span style="font-weight:bold;color:#475569;font-size:12px;">休み・対象外（${offDuty.length}人）：</span>` +
        offDuty.map(function (o) {
          return `<span class="wa-off-chip">${esc(o.member.userName)}（${esc(o.av.reason || '休み')}）</span>`;
        }).join('') + '</div>'
      : '';

    // 対象作業一覧パネル（折りたたみ）
    var candidates = e ? e.selectCandidateTasks(tasks, state.date, config, (plan && plan.taskOverrides) || {}, 7) : [];
    var taskPanelHtml = renderCandidateTasksPanel(candidates, tasks, plan, adminFlag);

    body.innerHTML = navHtml + toolbarHtml + forecastHtml + dlStripHtml + alertsHtml +
      staffHoursEditorHtml + gridHtml + slotEditorHtml + offChipsHtml + taskPanelHtml +
      '<div class="att-actions"><button type="button" class="att-btn att-btn-close" onclick="closeWorkAssignPlanner()">閉じる</button></div>';
  }

  function renderStaffHoursEditor(onDuty, config) {
    var uid = state.editingStaffUid;
    var hit = onDuty.filter(function (o) { return o.member.userId === uid; })[0];
    if (!hit) return '';
    var hrs = hit.hrs;
    return `
      <div class="wa-editor">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <strong>🕒 ${esc(hit.member.userName)} の勤務時間（${esc(state.date)}）</strong>
          <button type="button" class="att-btn att-btn-sm att-btn-ghost" onclick="waCloseStaffHoursEditor()">閉じる</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;font-size:12px;">
          <label>開始 <input type="time" id="waStaffStart" step="3600" value="${esc(hrs.start)}"></label>
          <label>終了 <input type="time" id="waStaffEnd" step="3600" value="${esc(hrs.end)}"></label>
          <label style="display:flex;align-items:center;gap:4px;">
            <input type="checkbox" id="waStaffNoBreak" ${hrs.noBreak ? 'checked' : ''}> 昼休憩（${esc(config.defaultBreakStart || '12:00')}〜${esc(config.defaultBreakEnd || '13:00')}）なし
          </label>
          <button type="button" class="att-btn att-btn-sm shift-btn-primary" onclick="waApplyStaffHours('${esc(uid)}')">適用</button>
          <button type="button" class="att-btn att-btn-sm att-btn-ghost" onclick="waResetStaffHours('${esc(uid)}')">標準に戻す</button>
        </div>
        <div class="att-hint" style="margin-top:6px;margin-bottom:0;">時間変更後に自動再配分したい場合は「⚡ 自動割振」を押してください。</div>
      </div>
    `;
  }

  function renderSlotEditor(tasks, config, dayDeadlines, overrunCells) {
    var sel = state.editingSlot;
    if (!sel) return '';
    dayDeadlines = Array.isArray(dayDeadlines) ? dayDeadlines : [];
    overrunCells = overrunCells || {};
    var data = state.data || {};
    var staffObj = (data.staff || []).filter(function (s) { return s.userId === sel.uid; })[0];
    var staffName = (staffObj && staffObj.userName) || sel.uid;
    var hk = pad2(sel.h);
    var plan = state.planDraft || {};
    var cell = (plan.slots && plan.slots[sel.uid] && plan.slots[sel.uid][hk]) || null;
    var overList = overrunCells[sel.uid + ':' + hk] || [];
    var overWarnHtml = overList.length
      ? '<div class="wa-slot-dl-warn-box">⚠️ この時間枠（' + pad2(sel.h) + ':00〜' + pad2(sel.h + 1) + ':00）は「' + esc(overList[0].displayLabel) + '」の出荷締切(' + esc(overList[0].deadlineTime) + ')を超過しています。</div>'
      : '';
    var dlPresetsHtml = dayDeadlines.length
      ? '<div class="wa-dl-preset-row"><span style="font-size:11px;font-weight:bold;color:#475569;">🚚 締切から入力:</span>' +
          dayDeadlines.map(function (dl, i) {
            var isLate = (sel.h + 1) * 60 > dl.deadlineMins;
            return '<button type="button" class="wa-dl-preset-btn' + (isLate ? ' is-late' : '') + '" style="border-left:3px solid ' + esc(dl.color) + ';" onclick="waApplyDeadlinePreset(' + i + ')">' +
              esc(dl.deadlineTime + ' ' + dl.shortLabel + (isLate ? ' (超過)' : '')) +
            '</button>';
          }).join('') +
        '</div>'
      : '';

    var e = eng();
    var cands = e ? e.selectCandidateTasks(tasks, state.date, config, plan.taskOverrides || {}, 14) : [];
    var optionsHtml = '<option value="">（自由入力 / そのまま編集）</option>' + cands.map(function (c) {
      var selected = cell && cell.taskId === c.taskId ? ' selected' : '';
      var label = '[' + c.priorityLabel + '] ' + c.workName + (c.fieldName ? ' / ' + c.fieldName : '') + (c.dueYmd ? ' (期限 ' + c.dueYmd.slice(5) + ')' : '');
      return `<option value="${esc(c.taskId)}"${selected}>${esc(label)}</option>`;
    }).join('');

    return `
      <div id="waSlotEditor" class="wa-editor">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong>✏️ ${esc(staffName)} — ${pad2(sel.h)}:00〜${pad2(sel.h + 1)}:00 の作業内容</strong>
          <button type="button" class="att-btn att-btn-sm att-btn-ghost" onclick="waCloseSlotEditor()">閉じる</button>
        </div>
        ${overWarnHtml}
        ${dlPresetsHtml}
        <div class="wa-editor-grid">
          <label class="wa-editor-field">予定作業から選ぶ
            <select id="waSlotTaskSelect" onchange="waOnPickTaskPreset(this.value)">${optionsHtml}</select>
          </label>
          <label class="wa-editor-field">作業名（タイトル）
            <input type="text" id="waSlotTitle" value="${esc(cell ? cell.title : '')}" placeholder="例: 収穫・荷造り・定植など">
          </label>
          <label class="wa-editor-field">圃場 / 品目
            <input type="text" id="waSlotField" value="${esc(cell ? [cell.field, cell.crop].filter(Boolean).join(' / ') : '')}" placeholder="例: A-1圃場 / ブロッコリー">
          </label>
        </div>
        <label class="wa-editor-field" style="margin-top:8px;">詳細内容（この1時間に行う具体的な指示・目標量・注意点など）
          <textarea id="waSlotDetail" rows="3" placeholder="例: 東側の列から収穫、コンテナ8杯目安、傷み選別しながら">${esc(cell ? (cell.detail || '') : '')}</textarea>
        </label>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px;">
          <label style="font-size:12px;display:flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" id="waSlotLocked" ${(!cell || cell.locked !== false) ? 'checked' : ''}> 🔒 再自動割振時に固定する
          </label>
          <button type="button" class="att-btn att-btn-sm shift-btn-publish" onclick="waSaveSlot()">保存</button>
          <button type="button" class="att-btn att-btn-sm shift-btn-primary" onclick="waExtendSlotDown()">⬇ 下の時間にも延長</button>
          <button type="button" class="att-btn att-btn-sm att-btn-danger" onclick="waClearSlot()">空きにする</button>
        </div>
      </div>
    `;
  }

  function renderCandidateTasksPanel(candidates, allTasks, plan, adminFlag) {
    var toggleLabel = (state.showTaskPanel ? '▼ ' : '▶ ') + '📋 対象作業・優先順（' + candidates.length + '件）';
    if (!state.showTaskPanel) {
      return `<div style="margin-bottom:10px;"><button type="button" class="att-btn att-btn-sm att-btn-ghost" onclick="waToggleTaskPanel()">${esc(toggleLabel)}</button></div>`;
    }

    var assignedCounts = {};
    var slotsObj = (plan && plan.slots) || {};
    Object.keys(slotsObj).forEach(function (uid) {
      var row = slotsObj[uid] || {};
      Object.keys(row).forEach(function (hk) {
        var c = row[hk];
        if (c && c.taskId) assignedCounts[c.taskId] = (assignedCounts[c.taskId] || 0) + 1;
      });
    });

    var ovMap = (plan && plan.taskOverrides) || {};
    var e = eng();
    var allRelevant = (allTasks || []).filter(function (t) {
      if (!t || !t.workName) return false;
      var planned = String(t.plannedYmd || '');
      var due = String(t.dueYmd || '');
      var lookEnd = e ? e.addDaysYmd(state.date, 7) : state.date;
      return (planned && planned <= state.date) || (due && due <= lookEnd) || (!planned && !due);
    });

    var rows = allRelevant.map(function (t) {
      var tid = String(t.id || '');
      var ov = ovMap[tid] || {};
      var cand = candidates.filter(function (c) { return c.taskId === tid; })[0];
      var mins = ov.minutes || t.estimatedMinutes || ((state.data && state.data.config && state.data.config.defaultTaskMinutes) || 120);
      var ppl = ov.people || t.requiredStaff || 1;
      var needH = Math.max(1, Math.ceil(mins / 60));
      var gotH = assignedCounts[tid] || 0;
      var prioLabel = ov.skip ? '除外' : (cand ? cand.priorityLabel : '対象');
      var prioCls = ov.skip ? 'wa-prio-skip' : (cand && cand.priority <= 1 ? 'wa-prio-urgent' : 'wa-prio-norm');

      if (!adminFlag) {
        return `<tr>
          <td><span class="wa-prio-badge ${prioCls}">${esc(prioLabel)}</span></td>
          <td><strong>${esc(t.workName)}</strong><div class="att-user-id">${esc([t.fieldName, t.cropName].filter(Boolean).join(' / '))}</div></td>
          <td>${esc(t.plannedYmd || '-')}</td>
          <td>${esc(t.dueYmd || '-')}</td>
          <td>${mins}分</td>
          <td>${ppl}人</td>
          <td>${gotH}h / ${needH}h</td>
        </tr>`;
      }

      return `<tr>
        <td><span class="wa-prio-badge ${prioCls}">${esc(prioLabel)}</span></td>
        <td><strong>${esc(t.workName)}</strong><div class="att-user-id">${esc([t.fieldName, t.cropName].filter(Boolean).join(' / '))}</div></td>
        <td>${esc(t.plannedYmd || '-')}</td>
        <td>${esc(t.dueYmd || '-')}</td>
        <td><input type="number" min="15" step="15" value="${mins}" style="width:68px;padding:4px;" onchange="waUpdateTaskOverride('${esc(tid)}','minutes',this.value)"></td>
        <td><input type="number" min="1" max="50" value="${ppl}" style="width:52px;padding:4px;" onchange="waUpdateTaskOverride('${esc(tid)}','people',this.value)"></td>
        <td>${gotH}h / ${needH}h</td>
        <td style="text-align:center;"><input type="checkbox" ${ov.skip ? 'checked' : ''} onchange="waUpdateTaskOverride('${esc(tid)}','skip',this.checked)"></td>
      </tr>`;
    }).join('');

    return `
      <div style="margin-bottom:10px;">
        <button type="button" class="att-btn att-btn-sm att-btn-ghost" onclick="waToggleTaskPanel()" style="margin-bottom:6px;">${esc(toggleLabel)}</button>
        <div class="att-staff-table-wrap">
          <table class="att-staff-table">
            <thead>
              <tr>
                <th>優先</th><th>作業 / 圃場</th><th>予定日</th><th>期限日</th><th>所要(分)</th><th>人数</th><th>割当/必要</th>${adminFlag ? '<th>除外</th>' : ''}
              </tr>
            </thead>
            <tbody>${rows || '<tr><td colspan="8" style="text-align:center;color:#64748b;">候補となる作業がありません</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // グローバル操作ハンドラ
  // =========================================================================
  window.waShiftDate = function (delta) {
    if (state.dirty && !confirm('未保存の変更があります。破棄して日付を切り替えますか？')) return;
    state.date = addDays(state.date, delta);
    loadWorkAssignData(true);
  };

  window.waGoToday = function () {
    if (state.dirty && !confirm('未保存の変更があります。破棄して今日へ移動しますか？')) return;
    state.date = localTodayYmd();
    loadWorkAssignData(true);
  };

  window.waPickDate = function (ymd) {
    if (!ymd || ymd === state.date) return;
    if (state.dirty && !confirm('未保存の変更があります。破棄して日付を切り替えますか？')) return;
    state.date = ymd;
    loadWorkAssignData(true);
  };

  window.waTogglePreserveLocked = function (checked) {
    state.preserveLocked = !!checked;
  };

  window.waToggleTaskPanel = function () {
    state.showTaskPanel = !state.showTaskPanel;
    renderWorkAssignBody();
  };

  window.waOpenShiftRules = function () {
    if (typeof window.openAttendanceCalendar === 'function') {
      closeWorkAssignPlanner();
      window.openAttendanceCalendar({ view: 'shift_rules' });
    }
  };

  window.waGenerateNow = function () {
    var e = eng();
    var data = state.data || {};
    if (!e) {
      alert('作業割振エンジンが読み込まれていません');
      return;
    }
    var prevStatus = state.planDraft && state.planDraft.status;
    var generated = e.generateDayAssignment({
      dateYmd: state.date,
      staff: data.staff || [],
      tasks: data.tasks || [],
      config: data.config || {},
      ctx: buildCtx(data),
      existingPlan: state.planDraft || {},
      options: { preserveLocked: state.preserveLocked }
    });
    if (prevStatus === 'published') generated.status = 'draft';
    state.planDraft = generated;
    state.dirty = true;
    state.editingSlot = null;
    renderWorkAssignBody();
  };

  window.waOpenStaffHoursEditor = function (uid) {
    state.editingStaffUid = state.editingStaffUid === uid ? '' : uid;
    renderWorkAssignBody();
  };

  window.waCloseStaffHoursEditor = function () {
    state.editingStaffUid = '';
    renderWorkAssignBody();
  };

  window.waApplyStaffHours = function (uid) {
    var sEl = document.getElementById('waStaffStart');
    var eEl = document.getElementById('waStaffEnd');
    var nbEl = document.getElementById('waStaffNoBreak');
    var start = sEl ? sEl.value : '08:00';
    var end = eEl ? eEl.value : '17:00';
    var noBreak = nbEl ? !!nbEl.checked : false;
    var plan = ensureDraftScaffold();
    if (!plan.staffHours) plan.staffHours = {};
    var data = state.data || {};
    var member = (data.staff || []).filter(function (m) { return m.userId === uid; })[0] || { userId: uid };
    var e = eng();
    var resolved = e ? e.resolveStaffHours(member, data.config || {}, { start: start, end: end, noBreak: noBreak }) : { start: start, end: end, noBreak: noBreak, slots: [] };
    plan.staffHours[uid] = {
      start: resolved.start,
      end: resolved.end,
      noBreak: resolved.noBreak,
      slots: resolved.slots
    };
    state.editingStaffUid = '';
    state.dirty = true;
    renderWorkAssignBody();
  };

  window.waResetStaffHours = function (uid) {
    var plan = ensureDraftScaffold();
    if (plan.staffHours) delete plan.staffHours[uid];
    state.editingStaffUid = '';
    state.dirty = true;
    renderWorkAssignBody();
  };

  window.waSelectSlot = function (uid, h) {
    state.editingSlot = { uid: uid, h: h };
    renderWorkAssignBody();
    var ed = document.getElementById('waSlotEditor');
    if (ed) ed.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  window.waCloseSlotEditor = function () {
    state.editingSlot = null;
    renderWorkAssignBody();
  };

  window.waApplyDeadlinePreset = function (idx) {
    var data = state.data || {};
    var e = eng();
    var sdList = (window.PassionMapShippingDeadlines && typeof window.PassionMapShippingDeadlines.getAll === 'function' && window.PassionMapShippingDeadlines.getAll().length)
      ? window.PassionMapShippingDeadlines.getAll()
      : (Array.isArray(data.shippingDeadlines) ? data.shippingDeadlines : []);
    var analysis = e ? e.analyzeDayPlan({
      dateYmd: state.date,
      staff: data.staff || [],
      plan: state.planDraft || {},
      tasks: data.tasks || [],
      config: data.config || {},
      ctx: buildCtx(data),
      shippingDeadlines: sdList
    }) : { shippingDeadlines: [] };
    var dl = (analysis.shippingDeadlines || [])[idx];
    if (!dl) return;
    var titleEl = document.getElementById('waSlotTitle');
    var fieldEl = document.getElementById('waSlotField');
    var detailEl = document.getElementById('waSlotDetail');
    if (titleEl) titleEl.value = '出荷準備（' + (dl.cropName || dl.destination || '出荷') + '）';
    if (fieldEl) fieldEl.value = [dl.destination, dl.cropName].filter(Boolean).join(' / ');
    if (detailEl) detailEl.value = [dl.deadlineTime + '締切', dl.note].filter(Boolean).join(' ／ ');
  };

  window.addEventListener('passionmap:shipping-deadlines-updated', function () {
    var modal = document.getElementById('workAssignModal');
    if (modal && modal.style.display === 'flex' && state.data) {
      if (window.PassionMapShippingDeadlines && typeof window.PassionMapShippingDeadlines.getAll === 'function') {
        state.data.shippingDeadlines = window.PassionMapShippingDeadlines.getAll();
      }
      renderWorkAssignBody();
    }
  });

  window.waOnPickTaskPreset = function (taskId) {
    if (!taskId) return;
    var tasks = (state.data && state.data.tasks) || [];
    var t = tasks.filter(function (x) { return String(x.id) === String(taskId); })[0];
    if (!t) return;
    var titleEl = document.getElementById('waSlotTitle');
    var fieldEl = document.getElementById('waSlotField');
    var detailEl = document.getElementById('waSlotDetail');
    if (titleEl) titleEl.value = t.workName || '';
    if (fieldEl) fieldEl.value = [t.fieldName, t.cropName].filter(Boolean).join(' / ');
    if (detailEl && !detailEl.value && t.notes) detailEl.value = t.notes;
  };

  function readSlotEditorValues() {
    var taskSel = document.getElementById('waSlotTaskSelect');
    var titleEl = document.getElementById('waSlotTitle');
    var fieldEl = document.getElementById('waSlotField');
    var detailEl = document.getElementById('waSlotDetail');
    var lockedEl = document.getElementById('waSlotLocked');
    var parts = String((fieldEl && fieldEl.value) || '').split('/').map(function (s) { return s.trim(); });
    return {
      taskId: taskSel ? String(taskSel.value || '') : '',
      title: String((titleEl && titleEl.value) || '').trim() || '作業',
      field: parts[0] || '',
      crop: parts.slice(1).join(' / '),
      detail: String((detailEl && detailEl.value) || '').trim(),
      locked: lockedEl ? !!lockedEl.checked : true,
      source: 'manual'
    };
  }

  window.waSaveSlot = function () {
    var sel = state.editingSlot;
    if (!sel) return;
    var plan = ensureDraftScaffold();
    if (!plan.slots[sel.uid]) plan.slots[sel.uid] = {};
    plan.slots[sel.uid][pad2(sel.h)] = readSlotEditorValues();
    state.dirty = true;
    renderWorkAssignBody();
  };

  window.waExtendSlotDown = function () {
    var sel = state.editingSlot;
    if (!sel) return;
    var plan = ensureDraftScaffold();
    if (!plan.slots[sel.uid]) plan.slots[sel.uid] = {};
    var val = readSlotEditorValues();
    plan.slots[sel.uid][pad2(sel.h)] = cloneJson(val);

    var data = state.data || {};
    var member = (data.staff || []).filter(function (m) { return m.userId === sel.uid; })[0] || { userId: sel.uid };
    var e = eng();
    var hrs = e ? e.resolveStaffHours(member, data.config || {}, plan.staffHours && plan.staffHours[sel.uid]) : { slots: [] };
    var idx = hrs.slots.indexOf(sel.h);
    if (idx >= 0 && idx + 1 < hrs.slots.length) {
      var nextH = hrs.slots[idx + 1];
      plan.slots[sel.uid][pad2(nextH)] = cloneJson(val);
      state.editingSlot = { uid: sel.uid, h: nextH };
    }
    state.dirty = true;
    renderWorkAssignBody();
  };

  window.waClearSlot = function () {
    var sel = state.editingSlot;
    if (!sel || !state.planDraft || !state.planDraft.slots || !state.planDraft.slots[sel.uid]) return;
    delete state.planDraft.slots[sel.uid][pad2(sel.h)];
    state.dirty = true;
    state.editingSlot = null;
    renderWorkAssignBody();
  };

  window.waUpdateTaskOverride = function (taskId, field, val) {
    var plan = ensureDraftScaffold();
    if (!plan.taskOverrides) plan.taskOverrides = {};
    if (!plan.taskOverrides[taskId]) plan.taskOverrides[taskId] = {};
    if (field === 'skip') {
      plan.taskOverrides[taskId].skip = !!val;
    } else {
      var n = parseInt(val, 10);
      if (!isNaN(n) && n > 0) plan.taskOverrides[taskId][field] = n;
    }
    state.dirty = true;
    renderWorkAssignBody();
  };

  window.waSaveDraft = async function (publish) {
    if (!state.planDraft) return;
    if (publish && !confirm(state.date + ' の作業予定を確定して公開しますか？')) return;
    try {
      var res = await callGAS('saveWorkAssignPlan', {
        requesterId: myId(),
        date: state.date,
        plan: state.planDraft,
        publish: !!publish
      });
      if (!res || res.success === false) {
        alert((res && res.message) || '保存に失敗しました');
        return;
      }
      state.planDraft = res.plan || state.planDraft;
      state.dirty = false;
      renderWorkAssignBody();
      alert(res.message || '保存しました');
    } catch (e) {
      alert('エラー: ' + (e.message || e));
    }
  };

  function printHtmlDoc(docHtml) {
    var iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    var cleaned = false;
    var fallbackTimer = null;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      setTimeout(function () {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }

    fallbackTimer = setTimeout(cleanup, 60000);

    try {
      var win = iframe.contentWindow;
      var doc = win.document;
      doc.open();
      doc.write(docHtml);
      doc.close();
      win.onafterprint = cleanup;
      setTimeout(function () {
        try {
          win.focus();
          win.print();
        } catch (err) {
          cleanup();
          var pop = window.open('', '_blank', 'width=1180,height=780');
          if (pop) {
            pop.document.open();
            pop.document.write(docHtml);
            pop.document.close();
            setTimeout(function () {
              try {
                pop.focus();
                pop.print();
              } catch (e2) {}
            }, 200);
          } else {
            alert('印刷ウィンドウを開けませんでした（ポップアップブロックを確認してください）');
          }
        }
      }, 150);
    } catch (err) {
      cleanup();
      alert('印刷の準備に失敗しました');
    }
  }

  window.waPrintAll = function () {
    var plan = state.planDraft || { slots: {}, staffHours: {} };
    var data = state.data || {};
    var e = eng();
    if (!e) return;
    var ctx = buildCtx(data);
    var staff = Array.isArray(data.staff) ? data.staff : [];
    var config = data.config || {};
    var analysis = e.analyzeDayPlan({ dateYmd: state.date, staff: staff, plan: plan, tasks: data.tasks || [], config: config, ctx: ctx });

    var onDuty = [];
    staff.forEach(function (m) {
      var av = e.resolveStaffAvailability(state.date, m, ctx);
      if (av.available) {
        onDuty.push({ member: m, hrs: e.resolveStaffHours(m, config, plan.staffHours && plan.staffHours[m.userId]) });
      }
    });
    if (!onDuty.length) { alert('出勤予定のメンバーがいません'); return; }

    var hoursList = analysis.hours || [];
    var brS = Math.floor((e.hmToMin(config.defaultBreakStart || '12:00') || 720) / 60);
    var brE = Math.ceil((e.hmToMin(config.defaultBreakEnd || '13:00') || 780) / 60);

    var thHours = hoursList.map(function (hr) {
      return '<th>' + pad2(hr.h) + ':00<br><small>〜' + pad2(hr.h + 1) + ':00</small></th>';
    }).join('');

    var rowsHtml = onDuty.map(function (od) {
      var uid = od.member.userId;
      var sH = Math.floor((e.hmToMin(od.hrs.start) || 480) / 60);
      var eH = Math.ceil((e.hmToMin(od.hrs.end) || 1020) / 60);
      var tds = hoursList.map(function (hr) {
        var h = hr.h;
        var hk = pad2(h);
        if (od.hrs.slots.indexOf(h) < 0) {
          if (!od.hrs.noBreak && h >= sH && h < eH && h >= brS && h < brE) return '<td style="background:#f5f5f5;color:#777;text-align:center;">休憩</td>';
          return '<td style="background:#eee;color:#aaa;text-align:center;">—</td>';
        }
        var c = plan.slots && plan.slots[uid] && plan.slots[uid][hk];
        if (!c) return '<td style="color:#999;text-align:center;">空き</td>';
        var sub = [c.field, c.crop].filter(Boolean).join(' / ');
        return '<td style="text-align:left;vertical-align:top;"><div><b>' + esc(c.title) + '</b></div>' +
          (sub ? '<div style="font-size:9px;color:#555;">' + esc(sub) + '</div>' : '') +
          (c.detail ? '<div style="font-size:9px;white-space:pre-wrap;margin-top:2px;">' + esc(c.detail) + '</div>' : '') + '</td>';
      }).join('');
      return '<tr><th style="text-align:left;vertical-align:top;">' + esc(od.member.userName) + '<br><small style="font-weight:normal;color:#555;">' + esc(od.hrs.start + '〜' + od.hrs.end) + '</small></th>' + tds + '</tr>';
    }).join('');

    var footerCounts = hoursList.map(function (hr) {
      var cnt = hr.isBreakWindow ? '休憩' : (hr.available + (hr.minStaff > 0 ? '/' + hr.minStaff : ''));
      return '<td style="text-align:center;font-weight:bold;' + (hr.isShort ? 'background:#ffebee;color:#c62828;' : '') + '">' + esc(cnt) + '</td>';
    }).join('');

    var alertsList = (analysis.alerts || []).map(function (a) { return '<li>' + esc(a.text) + '</li>'; }).join('');
    var html = '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>' + esc(state.date) + ' 作業予定表</title>' +
      '<style>body{font-family:"Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo",sans-serif;padding:14px;}h2{margin:0 0 8px;}table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:10px;}th,td{border:1px solid #888;padding:4px;word-break:break-word;}th{background:#f3e5f5;}th.mcol{width:110px;}@media print{@page{size:landscape;margin:8mm;}}</style>' +
      '</head><body><h2>' + esc(state.date) + '（' + esc(weekdayJa(state.date)) + '）作業予定表</h2>' +
      '<table><thead><tr><th class="mcol">メンバー</th>' + thHours + '</tr></thead><tbody>' + rowsHtml + '</tbody><tfoot><tr><th class="mcol">出勤人数</th>' + footerCounts + '</tr></tfoot></table>' +
      (alertsList ? '<div style="margin-top:10px;font-size:12px;"><b>アラート・未割当</b><ul>' + alertsList + '</ul></div>' : '') +
      '</body></html>';
    printHtmlDoc(html);
  };

  window.waPrintPersonal = function () {
    var plan = state.planDraft || { slots: {}, staffHours: {} };
    var data = state.data || {};
    var e = eng();
    if (!e) return;
    var ctx = buildCtx(data);
    var staff = Array.isArray(data.staff) ? data.staff : [];
    var config = data.config || {};

    var pages = [];
    staff.forEach(function (m) {
      var av = e.resolveStaffAvailability(state.date, m, ctx);
      if (!av.available) return;
      var hrs = e.resolveStaffHours(m, config, plan.staffHours && plan.staffHours[m.userId]);
      var row = (plan.slots && plan.slots[m.userId]) || {};
      var trs = hrs.slots.map(function (h) {
        var c = row[pad2(h)];
        var sub = c ? [c.field, c.crop].filter(Boolean).join(' / ') : '';
        return '<tr><th style="width:110px;">' + pad2(h) + ':00〜' + pad2(h + 1) + ':00</th><td>' +
          (c ? '<b>' + esc(c.title) + '</b>' + (sub ? '（' + esc(sub) + '）' : '') + (c.detail ? '<div style="white-space:pre-wrap;margin-top:3px;">' + esc(c.detail) + '</div>' : '') : '<span style="color:#888;">空き</span>') +
          '</td></tr>';
      }).join('');
      pages.push('<div class="p-page"><h2>' + esc(state.date) + '（' + esc(weekdayJa(state.date)) + '）作業予定 — ' + esc(m.userName) + '</h2>' +
        '<p>勤務時間: ' + esc(hrs.start + '〜' + hrs.end) + (hrs.noBreak ? '（昼休憩なし）' : '（昼休憩 ' + esc(hrs.breakStart + '〜' + hrs.breakEnd) + '）') + '</p>' +
        '<table>' + trs + '</table></div>');
    });

    if (!pages.length) { alert('出勤予定のメンバーがいません'); return; }
    var html = '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>' + esc(state.date) + ' 個人別作業予定</title>' +
      '<style>body{font-family:"Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo",sans-serif;padding:16px;}h2{margin:0 0 6px;}table{border-collapse:collapse;width:100%;font-size:13px;}th,td{border:1px solid #666;padding:8px;text-align:left;vertical-align:top;}th{background:#f3e5f5;}.p-page{page-break-after:always;}.p-page:last-child{page-break-after:auto;}</style>' +
      '</head><body>' + pages.join('') + '</body></html>';
    printHtmlDoc(html);
  };
})();
