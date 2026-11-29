/**
 * 出勤カレンダー・自動シフト管理（schedule.html）
 * - 個人カレンダー: 出勤日 / 出勤予定 / 当番 / 毎週定休 / 出荷休み / 有給 / 公休
 * - 全員シフト表: 月別自動シフト生成・手動調整・ロック・下書き保存・確定＆出勤暦反映・印刷
 * - シフトルール: 毎週の農園定休 / 出荷休み曜日 / 年末年始等特別休業期間 / 最低人数・連勤・スタッフ別設定
 * - 管理者: 月上限・年公休上限・入社日・有給付与上書き
 */
(function () {
  'use strict';

  const WD_LABELS = ['日', '月', '火', '水', '木', '金', '土'];

  const state = {
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
    targetUserId: '',
    targetUserName: '',
    data: null,
    staffList: null,
    view: 'calendar', // calendar | shift | shift_rules | admin
    editDate: '',
    weeklyDraft: null,
    shiftData: null,
    shiftConfigDraft: null,
    shiftWeeklyOffDraft: null,
    shiftPlanDraft: null,
    shiftDirty: false,
    shiftRulesDirty: false,
    shiftDeptFilter: '',
    shiftEditingCell: null,
    shiftPreserveManual: true
  };

  function shiftEngine() {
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

  function isAdmin() {
    const role = localStorage.getItem('passionMapUserRole') || '';
    return role.indexOf('管理') >= 0 || role === 'admin' || role === 'Admin' || role === 'owner';
  }

  function myId() {
    return localStorage.getItem('passionMapUserId') || '';
  }

  function myName() {
    return localStorage.getItem('passionMapUserName') || '';
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function ymd(y, m, d) {
    return y + '-' + pad2(m) + '-' + pad2(d);
  }

  function weekdayOf(dateYmd) {
    const p = String(dateYmd || '').split('-').map(Number);
    if (p.length < 3 || !p[0]) return -1;
    return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  }

  function syncModalWidth() {
    const dlg = document.getElementById('attendanceCalendarDialog');
    if (!dlg) return;
    if (state.view === 'shift' || state.view === 'shift_rules') {
      dlg.classList.add('att-modal-wide');
    } else {
      dlg.classList.remove('att-modal-wide');
    }
  }

  function weeklyDays(data) {
    if (state.weeklyDraft) return state.weeklyDraft.slice();
    return ((data && data.weeklyOffDays) || []).slice();
  }

  function workExceptions(data) {
    return ((data && data.workExceptions) || []).slice();
  }

  function isWeeklyOffDate(data, dateYmd) {
    const wd = weekdayOf(dateYmd);
    if (wd < 0) return false;
    if (weeklyDays(data).indexOf(wd) < 0) return false;
    return workExceptions(data).indexOf(dateYmd) < 0;
  }

  function countPlannedWorkDays(data) {
    const leaveMap = {};
    (data.leaveDays || []).forEach(function (r) { leaveMap[r.date] = true; });
    const daysInMonth = new Date(Date.UTC(state.year, state.month, 0)).getUTCDate();
    let n = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const date = ymd(state.year, state.month, d);
      if (leaveMap[date]) continue;
      if (!isWeeklyOffDate(data, date)) n++;
    }
    return n;
  }

  window.openAttendanceCalendar = async function (opts) {
    opts = opts || {};
    state.year = opts.year || new Date().getFullYear();
    state.month = opts.month || (new Date().getMonth() + 1);
    state.targetUserId = opts.targetUserId || myId();
    state.targetUserName = opts.targetUserName || myName();
    state.view = opts.view || 'calendar';
    state.data = null;
    state.editDate = '';
    state.weeklyDraft = null;
    state.shiftData = null;
    state.shiftPlanDraft = null;
    state.shiftConfigDraft = null;
    state.shiftWeeklyOffDraft = null;
    state.shiftDirty = false;
    state.shiftRulesDirty = false;
    state.shiftEditingCell = null;

    const modal = document.getElementById('attendanceCalendarModal');
    const body = document.getElementById('attendanceCalendarBody');
    if (!modal || !body) {
      alert('出勤カレンダーの表示領域が見つかりません');
      return;
    }
    modal.style.display = 'flex';
    syncModalWidth();
    await refreshCurrentView(true);
  };

  window.closeAttendanceCalendar = function () {
    const modal = document.getElementById('attendanceCalendarModal');
    if (modal) modal.style.display = 'none';
  };

  function renderTopTabs(adminFlag) {
    const tabs = [
      { id: 'calendar', label: '🗓️ 個人カレンダー' },
      { id: 'shift', label: '📅 全員シフト表' }
    ];
    if (adminFlag) {
      tabs.push({ id: 'shift_rules', label: '⚙️ シフトルール' });
      tabs.push({ id: 'admin', label: '👤 勤怠・有給設定' });
    }
    return '<div class="att-tabs">' + tabs.map(function (t) {
      const active = state.view === t.id ? ' active' : '';
      return `<button type="button" class="att-tab${active}" onclick="attSwitchView('${t.id}')">${esc(t.label)}</button>`;
    }).join('') + '</div>';
  }

  window.attSwitchView = async function (nextView) {
    if (nextView === state.view) return;
    if ((state.view === 'shift' && state.shiftDirty) || (state.view === 'shift_rules' && state.shiftRulesDirty)) {
      if (!confirm('未保存の変更があります。破棄して画面を切り替えますか？')) return;
    }
    state.view = nextView;
    state.shiftEditingCell = null;
    syncModalWidth();
    if (nextView === 'shift' || nextView === 'shift_rules') {
      await loadShiftMonthData(true);
    } else if (nextView === 'admin') {
      await attShowAdminView();
    } else {
      await refreshAttendanceCalendar(true);
    }
  };

  async function refreshCurrentView(showProgress) {
    syncModalWidth();
    if (state.view === 'shift' || state.view === 'shift_rules') {
      await loadShiftMonthData(showProgress);
    } else if (state.view === 'admin') {
      await attShowAdminView();
    } else {
      await refreshAttendanceCalendar(showProgress);
    }
  }

  async function refreshAttendanceCalendar(showProgress) {
    const body = document.getElementById('attendanceCalendarBody');
    if (!body) return;
    syncModalWidth();
    const keepEdit = state.editDate;
    const loading = showProgress && window.AppLoading
      ? AppLoading.inline(body, {
          label: '出勤カレンダーを読み込み中...',
          detail: `${state.year}年${state.month}月の記録を取得しています`,
          delay: 0
        })
      : null;
    try {
      if (typeof callGAS !== 'function') throw new Error('通信モジュールが未読込です');
      const data = await callGAS('getAttendanceCalendar', {
        requesterId: myId(),
        targetUserId: state.targetUserId,
        targetUserName: state.targetUserName,
        year: state.year,
        month: state.month
      });
      if (!data || data.success === false) {
        if (loading) loading.done();
        body.innerHTML = renderTopTabs(isAdmin()) + `<div style="color:#c62828;padding:16px;">${esc((data && data.message) || '取得に失敗しました')}</div>`;
        return;
      }
      state.data = data;
      state.weeklyDraft = null;
      if (data.user) {
        state.targetUserId = data.user.userId || state.targetUserId;
        state.targetUserName = data.user.userName || state.targetUserName;
      }
      if (loading) loading.done();
      body.innerHTML = state.view === 'admin' ? renderAdminView(data) : renderCalendarView(data);
      if (keepEdit && state.view === 'calendar') {
        state.editDate = keepEdit;
        const host = document.getElementById('attDayEditor');
        if (host) host.innerHTML = renderDayEditor(keepEdit);
      }
      if (state.view === 'calendar' && (data.isAdmin || isAdmin()) && (!state.staffList || !Array.isArray(state.staffList.staff))) {
        callGAS('getAttendanceStaffList', { requesterId: myId() }).then(function (listRes) {
          if (listRes && listRes.success !== false && Array.isArray(listRes.staff) && listRes.staff.length) {
            state.staffList = listRes;
            if (state.view === 'calendar' && state.data === data) {
              body.innerHTML = renderCalendarView(data);
              if (state.editDate) {
                const h = document.getElementById('attDayEditor');
                if (h) h.innerHTML = renderDayEditor(state.editDate);
              }
            }
          }
        }).catch(function () {});
      }
    } catch (e) {
      if (loading) loading.done();
      body.innerHTML = renderTopTabs(isAdmin()) + `<div style="color:#c62828;padding:16px;">エラー: ${esc(e.message || e)}</div>`;
    }
  }

  function renderSummary(data) {
    const paid = data.paidLeave || {};
    const tenure = paid.tenure || {};
    const limit = data.monthLeaveLimit || 0;
    const usedMonth = data.monthLeaveCount || 0;
    const limitLabel = limit > 0 ? `${usedMonth} / ${limit}日` : `${usedMonth}日（上限なし）`;
    const unpaidLimit = data.unpaidYearlyLimit || 0;
    const unpaidYear = data.unpaidYearCount || 0;
    const unpaidLabel = unpaidLimit > 0 ? `${unpaidYear} / ${unpaidLimit}日` : `${unpaidYear}日（上限なし）`;
    const planned = countPlannedWorkDays(data);

    return `
      <div class="att-summary">
        <div class="att-summary-item">
          <div class="att-summary-label">勤続</div>
          <div class="att-summary-value">${esc(tenure.label || '入社日未登録')}</div>
        </div>
        <div class="att-summary-item">
          <div class="att-summary-label">有給残</div>
          <div class="att-summary-value">${paid.remaining != null ? paid.remaining : '-'}日
            <span class="att-summary-sub">（付与${paid.granted != null ? paid.granted : '-'} / 消化${paid.used != null ? paid.used : '-'}）</span>
          </div>
        </div>
        <div class="att-summary-item">
          <div class="att-summary-label">今月の出勤予定</div>
          <div class="att-summary-value">${planned}日</div>
        </div>
        <div class="att-summary-item">
          <div class="att-summary-label">今月の個別休み</div>
          <div class="att-summary-value">${esc(limitLabel)}</div>
        </div>
        <div class="att-summary-item">
          <div class="att-summary-label">今年の公休等</div>
          <div class="att-summary-value">${esc(unpaidLabel)}</div>
        </div>
      </div>
      ${!paid.hireDateYmd ? '<div class="att-warn">入社日が未登録です。管理者に登録を依頼すると有給日数が自動算出されます。</div>' : ''}
    `;
  }

  function renderWeeklyOffBar(data) {
    const days = weeklyDays(data);
    const chips = WD_LABELS.map(function (lab, i) {
      const on = days.indexOf(i) >= 0;
      return `<button type="button" class="att-wd-chip${on ? ' on' : ''}" onclick="attToggleWeeklyOff(${i})">${lab}</button>`;
    }).join('');
    const text = days.length
      ? '毎週 ' + days.map(function (i) { return WD_LABELS[i] + '曜'; }).join('・') + ' が定休（それ以外が出勤予定）'
      : '定休日未設定。曜日を選んで保存すると、それ以外の日が出勤予定になります';
    const dirty = !!state.weeklyDraft;
    return `
      <div class="att-weekly">
        <div class="att-weekly-label">毎週の定休日</div>
        <div class="att-wd-row">${chips}</div>
        <div class="att-weekly-text">${esc(text)}</div>
        <button type="button" class="att-btn att-btn-admin" onclick="attSaveWeeklyOff()">${dirty ? '定休日を保存（未保存あり）' : '定休日を保存'}</button>
        <div class="att-hint">同じ曜日の休みはここで設定します（月の休み上限には含まれません）。個別の休み・有給は日付をタップしてください。</div>
      </div>
    `;
  }

  function renderCalendarView(data) {
    const adminFlag = !!(data.isAdmin || isAdmin());
    const leaveMap = {};
    (data.leaveDays || []).forEach(function (r) { leaveMap[r.date] = r; });
    const attMap = data.attendanceDays || {};
    const shiftDays = data.shiftUserDays || {};
    const first = new Date(Date.UTC(state.year, state.month - 1, 1));
    const startWeekday = first.getUTCDay();
    const daysInMonth = new Date(Date.UTC(state.year, state.month, 0)).getUTCDate();
    const todayYmd = ymd(new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate());

    let cells = '';
    for (let i = 0; i < startWeekday; i++) cells += '<div class="att-cell att-empty"></div>';
    for (let d = 1; d <= daysInMonth; d++) {
      const date = ymd(state.year, state.month, d);
      const leave = leaveMap[date];
      const att = attMap[date];
      const shiftCell = shiftDays[date];
      const weeklyOff = isWeeklyOffDate(data, date);
      let cls = 'att-cell';
      let badge = '';
      if (leave) {
        if (leave.leaveType === '有給') cls += ' att-leave-paid';
        else if (leave.leaveType === '出荷休み') cls += ' att-leave-shipping';
        else cls += ' att-leave-other';
        badge = `<span class="att-badge">${esc(leave.leaveType)}</span>`;
      } else if (att) {
        cls += ' att-work';
        badge = `<span class="att-badge">出勤 ${esc(att.clockInTime || '')}</span>`;
      } else if (shiftCell && shiftCell.code === 'duty') {
        cls += ' att-duty';
        badge = '<span class="att-badge">当番</span>';
      } else if (weeklyOff) {
        cls += ' att-weekly-off';
        badge = '<span class="att-badge">定休</span>';
      } else {
        cls += ' att-planned';
        badge = '<span class="att-badge">出勤予定</span>';
      }
      if (date === todayYmd) cls += ' att-today';
      if (date === state.editDate) cls += ' att-selected';
      cells += `<button type="button" class="${cls}" onclick="attOnDayClick('${date}')">
        <div class="att-daynum">${d}</div>${badge}
      </button>`;
    }

    const staffListArr = (state.staffList && Array.isArray(state.staffList.staff)) ? state.staffList.staff : [];
    const staffSelect = adminFlag
      ? (staffListArr.length
          ? `<select class="att-staff-select" aria-label="スタッフ切替" onchange="attOnStaffSelectChange(this.value)" style="padding:5px 8px;border:1px solid #90caf9;border-radius:6px;font-size:13px;font-weight:bold;background:#e3f2fd;color:#1565c0;cursor:pointer;">${staffListArr.map(function (s) {
              const uid = String(s.userId || '');
              const sel = uid === String(state.targetUserId || '') ? ' selected' : '';
              return `<option value="${esc(uid)}"${sel}>${esc(s.userName || uid)} (${esc(uid)})</option>`;
            }).join('')}</select>`
          : `<button type="button" class="att-btn att-btn-ghost" onclick="attPickStaff()">スタッフ切替</button>`)
      : '';

    return `
      ${renderTopTabs(adminFlag)}
      <div class="att-toolbar">
        <button type="button" class="att-nav-btn" onclick="attShiftMonth(-1)">◀</button>
        <div class="att-month-label">${state.year}年${state.month}月</div>
        <button type="button" class="att-nav-btn" onclick="attShiftMonth(1)">▶</button>
      </div>
      <div class="att-user-line">
        <strong>${esc(state.targetUserName || (data.user && data.user.userName) || '')}</strong>
        <span class="att-user-id">${esc(state.targetUserId)}</span>
        ${staffSelect}
      </div>
      ${renderSummary(data)}
      ${renderWeeklyOffBar(data)}
      <div class="att-legend">
        <span><i class="att-dot att-work"></i>出勤</span>
        <span><i class="att-dot att-planned"></i>出勤予定</span>
        <span><i class="att-dot att-duty"></i>当番</span>
        <span><i class="att-dot att-weekly-off"></i>定休</span>
        <span><i class="att-dot att-leave-shipping"></i>出荷休み</span>
        <span><i class="att-dot att-leave-paid"></i>有給</span>
        <span><i class="att-dot att-leave-other"></i>個別休み</span>
      </div>
      <div class="att-weekdays">
        <span>日</span><span>月</span><span>火</span><span>水</span><span>木</span><span>金</span><span>土</span>
      </div>
      <div class="att-grid">${cells}</div>
      <div id="attDayEditor">${state.editDate ? renderDayEditor(state.editDate) : '<div class="att-hint">日付をタップして、出勤日・個別休み・有給を設定できます。</div>'}</div>
      <div class="att-actions">
        <button type="button" class="att-btn att-btn-close" onclick="closeAttendanceCalendar()">閉じる</button>
      </div>
    `;
  }

  function selectedLeaveType() {
    const el = document.querySelector('#attDayEditor input[name="attLeaveType"]:checked');
    return el ? el.value : '公休';
  }

  function renderDayEditor(date) {
    const data = state.data || {};
    const leave = (data.leaveDays || []).filter(function (r) { return r.date === date; })[0];
    const att = (data.attendanceDays || {})[date];
    const shiftCell = (data.shiftUserDays || {})[date];
    const wd = weekdayOf(date);
    const weeklyOff = isWeeklyOffDate(data, date);
    const isException = workExceptions(data).indexOf(date) >= 0;
    const title = date + '（' + (WD_LABELS[wd] || '') + '）';
    let status = '出勤予定';
    if (leave) status = leave.leaveType + (leave.note ? ' / ' + leave.note : '');
    else if (att) status = '出勤済み ' + (att.clockInTime || '');
    else if (shiftCell && shiftCell.code === 'duty') status = '当番' + (shiftCell.note ? ' / ' + shiftCell.note : '');
    else if (weeklyOff) status = '定休';
    else if (isException) status = '定休 → 出勤日';

    const currentType = leave ? leave.leaveType : '公休';
    const typeRow = `
      <div class="att-type-row">
        <label><input type="radio" name="attLeaveType" value="有給"${currentType === '有給' ? ' checked' : ''} onchange="attOnLeaveTypeChange()"> 有給</label>
        <label><input type="radio" name="attLeaveType" value="公休"${currentType === '公休' ? ' checked' : ''} onchange="attOnLeaveTypeChange()"> 公休</label>
        <label><input type="radio" name="attLeaveType" value="出荷休み"${currentType === '出荷休み' ? ' checked' : ''} onchange="attOnLeaveTypeChange()"> 出荷休み</label>
        <label><input type="radio" name="attLeaveType" value="その他"${currentType === 'その他' ? ' checked' : ''} onchange="attOnLeaveTypeChange()"> その他</label>
      </div>
      <label class="att-reason-label">理由 <span id="attReasonReq" class="${currentType === '有給' ? 'att-reason-must' : 'att-reason-opt'}">${currentType === '有給' ? '（必須）' : '（有給のときは必須）'}</span>
        <textarea id="attLeaveNote" rows="2" placeholder="${currentType === '有給' ? '有給の理由を入力してください（必須）' : 'メモ（任意）'}">${leave ? esc(leave.note || '') : ''}</textarea>
      </label>
    `;

    let extraBtns = '';
    if (weeklyOff) {
      extraBtns += `<button type="button" class="att-btn att-btn-admin" onclick="attMarkWorkDay('${date}', true)">この日は出勤する</button>`;
    } else if (isException) {
      extraBtns += `<button type="button" class="att-btn att-btn-ghost" onclick="attMarkWorkDay('${date}', false)">定休に戻す</button>`;
    }
    if (leave) {
      extraBtns += `<button type="button" class="att-btn att-btn-danger" onclick="attClearLeave('${date}')">休みを解除</button>`;
    }

    return `
      <div class="att-editor">
        <div class="att-editor-title">${esc(title)}</div>
        <div class="att-editor-status">現在: ${esc(status)}</div>
        ${att ? '<div class="att-hint">この日は出勤記録があります。休みにするとカレンダー上は休み表示になります。</div>' : ''}
        ${typeRow}
        <div class="att-editor-actions">
          <button type="button" class="att-btn att-btn-admin" onclick="attSubmitLeave('${date}')">${leave ? '休み内容を変更' : 'この日を休みにする'}</button>
          ${extraBtns}
          <button type="button" class="att-btn att-btn-ghost" onclick="attCloseDayEditor()">閉じる</button>
        </div>
      </div>
    `;
  }

  function renderAdminView(data) {
    const settings = (state.staffList && state.staffList.settings) || (data && data.settings) || {};
    const staff = (state.staffList && state.staffList.staff) || [];
    let rows = staff.map(function (s) {
      return `<tr>
        <td>${esc(s.userName)}<div class="att-user-id">${esc(s.userId)}</div></td>
        <td><input type="date" id="hire_${esc(s.userId)}" value="${esc(s.hireDateYmd || '')}" style="width:100%;box-sizing:border-box;padding:6px;"></td>
        <td><input type="number" id="ov_${esc(s.userId)}" min="0" placeholder="自動" value="${s.paidLeaveOverride != null ? s.paidLeaveOverride : ''}" style="width:72px;padding:6px;"></td>
        <td>${esc(s.tenureLabel || '-')}</td>
        <td>${s.remaining != null ? s.remaining : '-'} / ${s.granted != null ? s.granted : '-'}</td>
        <td>
          <button type="button" class="att-btn att-btn-sm" onclick="attSaveHireDate('${esc(s.userId)}')">保存</button>
          <button type="button" class="att-btn att-btn-sm att-btn-ghost" onclick="attOpenStaffCalendar('${esc(s.userId)}','${esc(s.userName)}')">カレンダー</button>
        </td>
      </tr>`;
    }).join('');

    if (!rows) rows = '<tr><td colspan="6" style="text-align:center;color:#888;">スタッフがいません</td></tr>';

    return `
      ${renderTopTabs(true)}
      <div class="att-admin-head">
        <h4 style="margin:4px 0 8px;">勤怠・有給設定</h4>
      </div>
      <div class="att-admin-settings">
        <label>月の休み上限（日）
          <input type="number" id="attMonthlyLimit" min="0" value="${settings.monthlyLeaveLimit != null ? settings.monthlyLeaveLimit : 8}">
        </label>
        <label>年間の公休・その他上限（0=無制限）
          <input type="number" id="attUnpaidYearly" min="0" value="${settings.unpaidYearlyLimit != null ? settings.unpaidYearlyLimit : 0}">
        </label>
        <button type="button" class="att-btn att-btn-admin" onclick="attSaveSettings()">上限を保存</button>
      </div>
      <p class="att-hint">有給は入社日から労基法の付与表で自動算出されます。上書き欄に数値を入れると付与日数を固定できます。毎週の定休日・出荷休みは休み上限に含まれません。</p>
      <div class="att-staff-table-wrap">
        <table class="att-staff-table">
          <thead>
            <tr><th>スタッフ</th><th>入社日</th><th>有給上書き</th><th>勤続</th><th>残/付与</th><th></th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div class="att-actions">
        <button type="button" class="att-btn att-btn-close" onclick="closeAttendanceCalendar()">閉じる</button>
      </div>
    `;
  }

  // =========================================================================
  // 自動シフト・全員シフト表・シフトルール
  // =========================================================================
  async function loadShiftMonthData(showProgress) {
    const body = document.getElementById('attendanceCalendarBody');
    if (!body) return;
    syncModalWidth();
    const loading = showProgress && window.AppLoading
      ? AppLoading.inline(body, {
          label: 'シフト情報を読み込み中...',
          detail: `${state.year}年${state.month}月のシフト・ルールを取得しています`,
          delay: 0
        })
      : null;

    try {
      const res = await callGAS('getShiftMonthData', {
        requesterId: myId(),
        year: state.year,
        month: state.month
      });
      if (loading) loading.done();
      if (!res || res.success === false) {
        body.innerHTML = renderTopTabs(isAdmin()) + `<div style="color:#c62828;padding:16px;">${esc((res && res.message) || 'シフト情報の取得に失敗しました')}</div>`;
        return;
      }

      const eng = shiftEngine();
      const normCfg = eng ? eng.normalizeShiftConfig(res.config) : (res.config || {});
      state.shiftData = res;
      state.shiftConfigDraft = cloneJson(normCfg);
      state.shiftWeeklyOffDraft = {};
      (res.staff || []).forEach(function (s) {
        state.shiftWeeklyOffDraft[s.userId] = Array.isArray(s.weeklyOffDays) ? s.weeklyOffDays.slice() : [];
      });
      state.shiftPlanDraft = res.plan ? cloneJson(res.plan) : null;
      state.shiftDirty = false;
      state.shiftRulesDirty = false;
      state.shiftEditingCell = null;

      renderShiftOrRulesBody();
    } catch (e) {
      if (loading) loading.done();
      body.innerHTML = renderTopTabs(isAdmin()) + `<div style="color:#c62828;padding:16px;">エラー: ${esc(e.message || e)}</div>`;
    }
  }

  function renderShiftOrRulesBody() {
    const body = document.getElementById('attendanceCalendarBody');
    if (!body) return;
    if (state.view === 'shift_rules') {
      body.innerHTML = renderShiftRulesView();
    } else {
      body.innerHTML = renderShiftView();
    }
  }

  function buildSeedPlanFromRulesIfNeeded() {
    const eng = shiftEngine();
    const data = state.shiftData || {};
    const cfg = state.shiftConfigDraft || (data.config || {});
    if (state.shiftPlanDraft && state.shiftPlanDraft.assignments) return state.shiftPlanDraft;
    if (!eng) return null;
    return eng.generateMonthlyShift({
      year: state.year,
      month: state.month,
      staff: buildEffectiveStaffList(),
      config: cfg,
      existingPlan: null,
      monthLeaves: data.monthLeaves || [],
      prevPlanMeta: data.prevPlanMeta || {},
      options: { preserveManual: true }
    });
  }

  function buildEffectiveStaffList() {
    const data = state.shiftData || {};
    const draftOff = state.shiftWeeklyOffDraft || {};
    return (data.staff || []).map(function (s) {
      return Object.assign({}, s, {
        weeklyOffDays: Array.isArray(draftOff[s.userId]) ? draftOff[s.userId].slice() : (s.weeklyOffDays || [])
      });
    });
  }

  function computeShiftSummary(plan) {
    const eng = shiftEngine();
    if (!eng || !plan || !plan.assignments) return null;
    const data = state.shiftData || {};
    return eng.summarizeShiftPlan({
      year: state.year,
      month: state.month,
      staff: buildEffectiveStaffList(),
      config: state.shiftConfigDraft || data.config || {},
      assignments: plan.assignments,
      prevPlanMeta: data.prevPlanMeta || {}
    });
  }

  function renderShiftView() {
    const data = state.shiftData || {};
    const adminFlag = !!(data.isAdmin || isAdmin());
    const eng = shiftEngine();
    const config = state.shiftConfigDraft || (eng ? eng.normalizeShiftConfig(data.config) : {});
    const staffAll = buildEffectiveStaffList();
    const plan = state.shiftPlanDraft;

    const depts = [];
    staffAll.forEach(function (s) {
      const d = String(s.dept || '').trim() || '未設定';
      if (depts.indexOf(d) < 0) depts.push(d);
    });
    const visibleStaff = staffAll.filter(function (s) {
      const r = (config.staffRules && config.staffRules[s.userId]) || {};
      if (r.includeInShift === false && !(plan && plan.assignments && plan.assignments[s.userId])) return false;
      if (state.shiftDeptFilter) {
        const d = String(s.dept || '').trim() || '未設定';
        if (d !== state.shiftDeptFilter) return false;
      }
      return true;
    });

    let statusBadge = '<span class="shift-status-badge shift-status-empty">未生成</span>';
    if (plan) {
      if (plan.status === 'published' && !state.shiftDirty) {
        statusBadge = '<span class="shift-status-badge shift-status-published">確定済（出勤暦反映済）</span>';
      } else if (state.shiftDirty) {
        statusBadge = '<span class="shift-status-badge shift-status-draft">編集中（未保存）</span>';
      } else {
        statusBadge = '<span class="shift-status-badge shift-status-draft">下書き保存済</span>';
      }
    }

    const deptSelect = depts.length > 1
      ? `<select onchange="shiftSetDeptFilter(this.value)" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;">
          <option value="">全部署</option>
          ${depts.map(function (d) {
            return `<option value="${esc(d)}"${state.shiftDeptFilter === d ? ' selected' : ''}>${esc(d)}</option>`;
          }).join('')}
        </select>`
      : '';

    const adminToolbar = adminFlag
      ? `<div class="shift-toolbar">
          <div class="shift-toolbar-group">
            <button type="button" class="att-btn shift-btn-primary" onclick="shiftGenerateNow()">⚡ 自動シフト生成</button>
            <label style="font-size:12px;display:flex;align-items:center;gap:4px;cursor:pointer;">
              <input type="checkbox" ${state.shiftPreserveManual ? 'checked' : ''} onchange="shiftTogglePreserveManual(this.checked)">
              手動調整・有給を保持
            </label>
            <button type="button" class="att-btn att-btn-ghost" onclick="attSwitchView('shift_rules')">⚙️ ルール設定</button>
            <button type="button" class="att-btn att-btn-ghost" onclick="closeAttendanceCalendar(); if(typeof openWorkAssignPlanner==='function') openWorkAssignPlanner();" style="color:#6A1B9A;border-color:#CE93D8;">🧑‍🌾 日別作業割振</button>
          </div>
          <div class="shift-toolbar-group">
            ${deptSelect}
            <button type="button" class="att-btn att-btn-ghost" onclick="shiftSaveDraft()" ${!plan ? 'disabled' : ''}>💾 下書き保存</button>
            <button type="button" class="att-btn shift-btn-publish" onclick="shiftPublishNow()" ${!plan ? 'disabled' : ''}>✅ 確定＆出勤暦へ反映</button>
            <button type="button" class="att-btn att-btn-ghost" onclick="shiftPrintView()" ${!plan ? 'disabled' : ''}>🖨️ 印刷</button>
          </div>
        </div>`
      : `<div class="shift-toolbar">
          <div class="shift-toolbar-group">${statusBadge}</div>
          <div class="shift-toolbar-group">
            ${deptSelect}
            <button type="button" class="att-btn att-btn-ghost" onclick="shiftPrintView()" ${!plan ? 'disabled' : ''}>🖨️ 印刷</button>
          </div>
        </div>`;

    if (!plan) {
      const msg = adminFlag
        ? 'この月のシフトはまだ作成されていません。「⚡ 自動シフト生成」を押すと、毎週の定休・出荷休み・年末年始ルールを元に自動で作成します。'
        : 'この月のシフトはまだ公開されていません。管理者がシフトを確定するとここに表示されます。';
      return `
        ${renderTopTabs(adminFlag)}
        <div class="att-toolbar">
          <button type="button" class="att-nav-btn" onclick="attShiftMonth(-1)">◀</button>
          <div class="att-month-label">${state.year}年${state.month}月</div>
          <button type="button" class="att-nav-btn" onclick="attShiftMonth(1)">▶</button>
          ${statusBadge}
        </div>
        ${adminToolbar}
        <div class="att-warn">${esc(msg)}</div>
        <div class="att-actions">
          <button type="button" class="att-btn att-btn-close" onclick="closeAttendanceCalendar()">閉じる</button>
        </div>
      `;
    }

    const summary = computeShiftSummary(plan);
    const totalDays = eng ? eng.daysInMonth(state.year, state.month) : 31;
    const warnings = (summary && summary.warnings) || [];
    const warningHtml = warnings.length
      ? `<div class="shift-warnings"><strong>⚠️ シフト確認ポイント（${warnings.length}件）</strong><ul>${warnings.map(function (w) { return `<li>${esc(w)}</li>`; }).join('')}</ul></div>`
      : '<div class="shift-ok-bar">✅ 最低出勤人数・当番・連勤・休日目標の条件を満たしています</div>';

    let headCols = '';
    const dayInfos = [];
    for (let d = 1; d <= totalDays; d++) {
      const dateYmd = ymd(state.year, state.month, d);
      const wd = weekdayOf(dateYmd);
      const dr = eng ? eng.getDayRule(dateYmd, config) : { type: 'normal', label: '', minStaff: 0 };
      dayInfos.push({ day: d, dateYmd: dateYmd, wd: wd, dr: dr });
      let thCls = '';
      if (dr.type === 'special_all_off' || dr.type === 'special_duty' || dr.type === 'shipping_off_all' || dr.type === 'shipping_off_duty') {
        thCls = 'shift-th-holiday';
      } else if (dr.type === 'farm_off') {
        thCls = 'shift-th-farmoff';
      } else if (wd === 0) {
        thCls = 'shift-th-sun';
      } else if (wd === 6) {
        thCls = 'shift-th-sat';
      }
      const shortHol = dr.label ? `<span class="shift-hol-tag" title="${esc(dr.label)}">${esc(dr.label)}</span>` : '';
      headCols += `<th class="${thCls}" title="${esc(dateYmd + ' ' + (dr.label || ''))}"><div>${d}</div><div>(${WD_LABELS[wd]})</div>${shortHol}</th>`;
    }

    const curUserId = myId();
    const codesMeta = (eng && eng.SHIFT_CODES) || {};
    const bodyRows = visibleStaff.map(function (s) {
      const uid = s.userId;
      const rowAssign = (plan.assignments && plan.assignments[uid]) || {};
      const stStat = (summary && summary.staffStats && summary.staffStats[uid]) || { workDays: 0, offDays: 0, dutyDays: 0 };
      const isMe = uid === curUserId;
      const cellsHtml = dayInfos.map(function (di) {
        const cell = rowAssign[di.dateYmd] || { code: 'work', note: '', locked: false };
        const meta = codesMeta[cell.code] || { shortLabel: '出', label: '出勤' };
        const isSel = state.shiftEditingCell && state.shiftEditingCell.userId === uid && state.shiftEditingCell.date === di.dateYmd;
        const lockHtml = cell.locked ? '<span style="font-size:8px;">🔒</span>' : '';
        const title = `${s.userName} / ${di.dateYmd}(${WD_LABELS[di.wd]}): ${meta.label}${cell.note ? ' - ' + cell.note : ''}`;
        if (adminFlag) {
          return `<td><button type="button" class="shift-cell-btn shift-code-${esc(cell.code)}${isSel ? ' selected' : ''}" title="${esc(title)}" onclick="shiftSelectCell('${esc(uid)}','${di.dateYmd}')">${esc(meta.shortLabel)}${lockHtml}</button></td>`;
        }
        return `<td><span class="shift-cell-btn readonly shift-code-${esc(cell.code)}" title="${esc(title)}">${esc(meta.shortLabel)}</span></td>`;
      }).join('');

      return `<tr class="${isMe ? 'shift-row-me' : ''}">
        <td class="shift-col-staff">
          <div class="shift-staff-name">${esc(s.userName)}${isMe ? ' (自分)' : ''}</div>
          <div class="shift-staff-meta">${esc(s.dept || '未設定')} ・ 出${stStat.workDays}/休${stStat.offDays}${stStat.dutyDays ? '/当' + stStat.dutyDays : ''}</div>
        </td>
        ${cellsHtml}
      </tr>`;
    }).join('');

    const footerCells = dayInfos.map(function (di) {
      const ds = (summary && summary.dayStats && summary.dayStats[di.dateYmd]) || { workingCount: 0, minRequired: 0, isShort: false };
      return `<td class="${ds.isShort ? 'shift-count-short' : ''}" title="出勤 ${ds.workingCount}人 / 必要 ${ds.minRequired}人">${ds.workingCount}</td>`;
    }).join('');

    const editorHtml = (adminFlag && state.shiftEditingCell) ? renderShiftCellEditor() : '';

    return `
      ${renderTopTabs(adminFlag)}
      <div class="att-toolbar">
        <button type="button" class="att-nav-btn" onclick="attShiftMonth(-1)">◀</button>
        <div class="att-month-label">${state.year}年${state.month}月</div>
        <button type="button" class="att-nav-btn" onclick="attShiftMonth(1)">▶</button>
        ${statusBadge}
      </div>
      ${adminToolbar}
      ${warningHtml}
      <div class="shift-table-wrap">
        <table class="shift-table">
          <thead>
            <tr>
              <th class="shift-col-staff">スタッフ（出/休）</th>
              ${headCols}
            </tr>
          </thead>
          <tbody>
            ${bodyRows || '<tr><td colspan="' + (totalDays + 1) + '" style="padding:16px;color:#64748b;">表示対象のスタッフがいません</td></tr>'}
          </tbody>
          <tfoot>
            <tr>
              <td class="shift-col-staff">日別 出勤人数</td>
              ${footerCells}
            </tr>
          </tfoot>
        </table>
      </div>
      ${editorHtml}
      <div class="att-legend" style="margin-top:4px;">
        <span><b>出</b>=出勤</span>
        <span><b>当</b>=休日当番</span>
        <span><b>定</b>=毎週定休</span>
        <span><b>公休</b>=シフト公休</span>
        <span><b>出休</b>=出荷休み</span>
        <span><b>農休</b>=農園定休</span>
        <span><b>有給</b>=有給</span>
        <span><b>🔒</b>=手動ロック</span>
      </div>
      <div class="att-actions">
        <button type="button" class="att-btn att-btn-close" onclick="closeAttendanceCalendar()">閉じる</button>
      </div>
    `;
  }

  function renderShiftCellEditor() {
    const sel = state.shiftEditingCell;
    const plan = state.shiftPlanDraft;
    if (!sel || !plan || !plan.assignments) return '';
    const cell = (plan.assignments[sel.userId] && plan.assignments[sel.userId][sel.date]) || { code: 'work', note: '', locked: false };
    const wd = weekdayOf(sel.date);
    const choices = [
      { code: 'work', label: '出勤' },
      { code: 'duty', label: '当番' },
      { code: 'public_off', label: '公休' },
      { code: 'weekly_off', label: '定休' },
      { code: 'shipping_off', label: '出荷休み' },
      { code: 'farm_off', label: '農園定休' }
    ];
    return `
      <div id="shiftCellEditor" class="shift-cell-editor">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <strong>✏️ ${esc(sel.userName)} — ${esc(sel.date)}（${WD_LABELS[wd] || ''}）</strong>
          <button type="button" class="att-btn att-btn-sm att-btn-ghost" onclick="shiftCloseCellEditor()">閉じる</button>
        </div>
        <div class="shift-cell-editor-codes">
          ${choices.map(function (c) {
            const active = cell.code === c.code ? ' outline:2px solid #1565c0;' : '';
            return `<button type="button" class="att-btn att-btn-sm shift-code-${c.code}" style="${active}" onclick="shiftSetCellCode('${c.code}')">${esc(c.label)}</button>`;
          }).join('')}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <input type="text" id="shiftCellNoteInput" value="${esc(cell.note || '')}" placeholder="メモ（例: 年末年始当番）" style="flex:1;min-width:180px;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;" onchange="shiftUpdateCellNote(this.value)">
          <label style="font-size:12px;display:flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" ${cell.locked ? 'checked' : ''} onchange="shiftToggleCellLock(this.checked)">
            🔒 再生成時に固定する
          </label>
        </div>
      </div>
    `;
  }

  function renderShiftRulesView() {
    const data = state.shiftData || {};
    const eng = shiftEngine();
    const cfg = state.shiftConfigDraft || (eng ? eng.normalizeShiftConfig(data.config) : {});
    const staff = data.staff || [];
    const staffOffDraft = state.shiftWeeklyOffDraft || {};

    const farmChips = WD_LABELS.map(function (lab, i) {
      const on = (cfg.farmWeeklyOffDays || []).indexOf(i) >= 0;
      return `<button type="button" class="att-wd-chip${on ? ' on' : ''}" onclick="shiftToggleRuleWeekday('farm', ${i})">${lab}</button>`;
    }).join('');

    const shipChips = WD_LABELS.map(function (lab, i) {
      const on = (cfg.shippingOffWeekdays || []).indexOf(i) >= 0;
      return `<button type="button" class="att-wd-chip${on ? ' on' : ''}" onclick="shiftToggleRuleWeekday('shipping', ${i})">${lab}</button>`;
    }).join('');

    const holidaysHtml = (cfg.specialHolidays || []).length
      ? cfg.specialHolidays.map(function (h, idx) {
          return `
            <div class="shift-holiday-item">
              <input type="text" value="${esc(h.name)}" placeholder="名称（例: 年末年始出荷休み）" onchange="shiftUpdateHoliday(${idx}, 'name', this.value)">
              <input type="date" value="${esc(h.startDate)}" onchange="shiftUpdateHoliday(${idx}, 'startDate', this.value)">
              <input type="date" value="${esc(h.endDate)}" onchange="shiftUpdateHoliday(${idx}, 'endDate', this.value)">
              <label style="font-size:11px;display:flex;align-items:center;gap:3px;white-space:nowrap;">
                <input type="checkbox" ${h.repeatYearly ? 'checked' : ''} onchange="shiftUpdateHoliday(${idx}, 'repeatYearly', this.checked)"> 毎年
              </label>
              <select onchange="shiftUpdateHoliday(${idx}, 'mode', this.value)">
                <option value="all_off"${h.mode === 'all_off' ? ' selected' : ''}>全員休み</option>
                <option value="duty_only"${h.mode === 'duty_only' ? ' selected' : ''}>当番のみ出勤</option>
              </select>
              <input type="number" min="1" max="99" value="${h.minStaff || 1}" ${h.mode !== 'duty_only' ? 'disabled' : ''} title="当番の最低人数" onchange="shiftUpdateHoliday(${idx}, 'minStaff', this.value)">
              <button type="button" class="att-btn att-btn-sm att-btn-danger" onclick="shiftRemoveHoliday(${idx})">削除</button>
            </div>
          `;
        }).join('')
      : '<div class="att-hint" style="margin-top:8px;">まだ特別休業期間が登録されていません。「🎍 年末年始を追加」などで登録できます。</div>';

    const staffRows = staff.map(function (s) {
      const uid = s.userId;
      const r = (cfg.staffRules && cfg.staffRules[uid]) || { includeInShift: true, monthlyOffTarget: null, canDutyOnHoliday: true, workStart: null, workEnd: null, noBreak: false };
      const wdList = Array.isArray(staffOffDraft[uid]) ? staffOffDraft[uid] : (s.weeklyOffDays || []);
      const wdBtns = WD_LABELS.map(function (lab, wi) {
        const on = wdList.indexOf(wi) >= 0;
        return `<button type="button" class="shift-wd-mini${on ? ' on' : ''}" onclick="shiftToggleStaffWeekday('${esc(uid)}', ${wi})">${lab}</button>`;
      }).join(' ');
      return `
        <tr>
          <td><strong>${esc(s.userName)}</strong><div class="att-user-id">${esc(s.dept || '未設定')} (${esc(uid)})</div></td>
          <td style="text-align:center;"><input type="checkbox" ${r.includeInShift !== false ? 'checked' : ''} onchange="shiftUpdateStaffRule('${esc(uid)}', 'includeInShift', this.checked)"></td>
          <td><div style="display:flex;gap:3px;">${wdBtns}</div></td>
          <td>
            <div style="display:flex;gap:4px;align-items:center;">
              <input type="time" step="3600" value="${esc(r.workStart || '')}" title="空欄で標準(${esc(cfg.defaultWorkStart || '08:00')})" style="padding:4px;border:1px solid #cbd5e1;border-radius:5px;font-size:12px;" onchange="shiftUpdateStaffRule('${esc(uid)}', 'workStart', this.value)">
              <span>〜</span>
              <input type="time" step="3600" value="${esc(r.workEnd || '')}" title="空欄で標準(${esc(cfg.defaultWorkEnd || '17:00')})" style="padding:4px;border:1px solid #cbd5e1;border-radius:5px;font-size:12px;" onchange="shiftUpdateStaffRule('${esc(uid)}', 'workEnd', this.value)">
            </div>
          </td>
          <td style="text-align:center;"><input type="checkbox" ${r.noBreak ? 'checked' : ''} onchange="shiftUpdateStaffRule('${esc(uid)}', 'noBreak', this.checked)"></td>
          <td><input type="number" min="0" max="31" placeholder="共通(${cfg.targetMonthlyOffDays})" value="${r.monthlyOffTarget != null ? r.monthlyOffTarget : ''}" style="width:82px;padding:5px;border:1px solid #cbd5e1;border-radius:5px;" onchange="shiftUpdateStaffRule('${esc(uid)}', 'monthlyOffTarget', this.value)"></td>
          <td style="text-align:center;"><input type="checkbox" ${r.canDutyOnHoliday !== false ? 'checked' : ''} onchange="shiftUpdateStaffRule('${esc(uid)}', 'canDutyOnHoliday', this.checked)"></td>
        </tr>
      `;
    }).join('');

    return `
      ${renderTopTabs(true)}
      <div class="shift-rules-card">
        <div class="shift-rules-title">1. 毎週の全体休み・出荷休み曜日</div>
        <div style="margin-bottom:10px;">
          <div style="font-size:12px;font-weight:bold;color:#334155;margin-bottom:4px;">農園全体の定休日（全員休みになる曜日）</div>
          <div class="att-wd-row">${farmChips}</div>
        </div>
        <div>
          <div style="font-size:12px;font-weight:bold;color:#334155;margin-bottom:4px;">毎週の出荷休み曜日（市場休場など）</div>
          <div class="att-wd-row">${shipChips}</div>
          <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;font-size:12px;margin-top:6px;">
            <label><input type="radio" name="shipWdMode" value="all_off"${cfg.shippingOffWeekdayMode === 'all_off' ? ' checked' : ''} onchange="shiftUpdateRuleField('shippingOffWeekdayMode', 'all_off')"> 全員休み</label>
            <label><input type="radio" name="shipWdMode" value="duty_only"${cfg.shippingOffWeekdayMode === 'duty_only' ? ' checked' : ''} onchange="shiftUpdateRuleField('shippingOffWeekdayMode', 'duty_only')"> 当番のみ出勤（最低人数指定）</label>
            <label><input type="radio" name="shipWdMode" value="normal"${cfg.shippingOffWeekdayMode === 'normal' ? ' checked' : ''} onchange="shiftUpdateRuleField('shippingOffWeekdayMode', 'normal')"> 通常出勤（目印のみ）</label>
            <label style="display:flex;align-items:center;gap:4px;">当番人数
              <input type="number" min="1" max="99" value="${cfg.shippingOffWeekdayMinStaff || 1}" ${cfg.shippingOffWeekdayMode !== 'duty_only' ? 'disabled' : ''} style="width:64px;padding:4px 6px;border:1px solid #cbd5e1;border-radius:5px;" onchange="shiftUpdateRuleField('shippingOffWeekdayMinStaff', this.value)">人
            </label>
          </div>
        </div>
      </div>

      <div class="shift-rules-card">
        <div class="shift-rules-title">2. 出荷休み・特別休業期間（年末年始・お盆など）</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          <button type="button" class="att-btn att-btn-sm" onclick="shiftAddPresetHoliday('newyear')">🎍 年末年始を追加 (12/30〜1/3・毎年)</button>
          <button type="button" class="att-btn att-btn-sm" onclick="shiftAddPresetHoliday('obon')">🏮 お盆を追加 (8/13〜8/16・毎年)</button>
          <button type="button" class="att-btn att-btn-sm att-btn-ghost" onclick="shiftAddPresetHoliday('custom')">＋ 期間を追加</button>
        </div>
        <div class="att-hint" style="margin-top:6px;">「毎年」にチェックすると、翌年以降も同じ月日（12/30〜1/3 の年跨ぎ含む）に自動適用されます。</div>
        <div class="shift-holiday-list">${holidaysHtml}</div>
      </div>

      <div class="shift-rules-card">
        <div class="shift-rules-title">3. 人数・連勤・月間休日・標準勤務時間</div>
        <div class="shift-rules-grid">
          <label class="shift-rules-field">通常日の最低出勤人数（人）
            <input type="number" min="0" max="99" value="${cfg.minWorkingStaffNormal}" onchange="shiftUpdateRuleField('minWorkingStaffNormal', this.value)">
          </label>
          <label class="shift-rules-field">月間の目標休日数（0=自動公休なし）
            <input type="number" min="0" max="31" value="${cfg.targetMonthlyOffDays}" onchange="shiftUpdateRuleField('targetMonthlyOffDays', this.value)">
          </label>
          <label class="shift-rules-field">最大連勤日数（0=制限なし）
            <input type="number" min="0" max="31" value="${cfg.maxConsecutiveWorkDays}" onchange="shiftUpdateRuleField('maxConsecutiveWorkDays', this.value)">
          </label>
          <label class="shift-rules-field">標準 勤務開始
            <input type="time" step="3600" value="${esc(cfg.defaultWorkStart || '08:00')}" onchange="shiftUpdateRuleField('defaultWorkStart', this.value)">
          </label>
          <label class="shift-rules-field">標準 勤務終了
            <input type="time" step="3600" value="${esc(cfg.defaultWorkEnd || '17:00')}" onchange="shiftUpdateRuleField('defaultWorkEnd', this.value)">
          </label>
          <label class="shift-rules-field">昼休憩 開始
            <input type="time" step="3600" value="${esc(cfg.defaultBreakStart || '12:00')}" onchange="shiftUpdateRuleField('defaultBreakStart', this.value)">
          </label>
          <label class="shift-rules-field">昼休憩 終了
            <input type="time" step="3600" value="${esc(cfg.defaultBreakEnd || '13:00')}" onchange="shiftUpdateRuleField('defaultBreakEnd', this.value)">
          </label>
          <label class="shift-rules-field">作業の標準所要時間（分）
            <input type="number" min="15" max="720" step="15" value="${cfg.defaultTaskMinutes || 120}" onchange="shiftUpdateRuleField('defaultTaskMinutes', this.value)">
          </label>
        </div>
        <label style="display:flex;align-items:center;gap:6px;font-size:12px;margin-top:10px;cursor:pointer;">
          <input type="checkbox" ${cfg.allowWeeklyOffOverrideWhenShort ? 'checked' : ''} onchange="shiftUpdateRuleField('allowWeeklyOffOverrideWhenShort', this.checked)">
          通常日の最低人数に満たない場合、毎週定休スタッフを振替出勤候補にする
        </label>
      </div>

      <div class="shift-rules-card">
        <div class="shift-rules-title">4. スタッフ別の毎週定休・勤務時間・シフト設定</div>
        <div class="att-staff-table-wrap">
          <table class="att-staff-table">
            <thead>
              <tr>
                <th>スタッフ</th>
                <th>対象</th>
                <th>毎週の定休曜日</th>
                <th>個別勤務時間（空欄=標準）</th>
                <th>昼休憩なし</th>
                <th>目標休日数</th>
                <th>休日当番可</th>
              </tr>
            </thead>
            <tbody>${staffRows}</tbody>
          </table>
        </div>
      </div>

      <div class="att-actions">
        <button type="button" class="att-btn shift-btn-primary" onclick="shiftSaveRules(false)">💾 ルールを保存</button>
        <button type="button" class="att-btn shift-btn-publish" onclick="shiftSaveRules(true)">💾 保存してシフト表へ</button>
        <button type="button" class="att-btn att-btn-close" onclick="closeAttendanceCalendar()">閉じる</button>
      </div>
    `;
  }

  window.shiftSetDeptFilter = function (dept) {
    state.shiftDeptFilter = dept || '';
    renderShiftOrRulesBody();
  };

  window.shiftTogglePreserveManual = function (checked) {
    state.shiftPreserveManual = !!checked;
  };

  window.shiftGenerateNow = function () {
    const eng = shiftEngine();
    if (!eng) {
      alert('シフト生成モジュールが読み込まれていません');
      return;
    }
    const data = state.shiftData || {};
    const cfg = state.shiftConfigDraft || data.config || {};
    const prevStatus = state.shiftPlanDraft && state.shiftPlanDraft.status;
    const generated = eng.generateMonthlyShift({
      year: state.year,
      month: state.month,
      staff: buildEffectiveStaffList(),
      config: cfg,
      existingPlan: state.shiftPlanDraft,
      monthLeaves: data.monthLeaves || [],
      prevPlanMeta: data.prevPlanMeta || {},
      options: { preserveManual: state.shiftPreserveManual }
    });
    if (prevStatus === 'published') generated.status = 'draft';
    state.shiftPlanDraft = generated;
    state.shiftDirty = true;
    state.shiftEditingCell = null;
    renderShiftOrRulesBody();
  };

  window.shiftSelectCell = function (userId, dateYmd) {
    const data = state.shiftData || {};
    const staff = (data.staff || []).filter(function (s) { return s.userId === userId; })[0];
    state.shiftEditingCell = {
      userId: userId,
      userName: (staff && staff.userName) || userId,
      date: dateYmd
    };
    renderShiftOrRulesBody();
    const ed = document.getElementById('shiftCellEditor');
    if (ed) ed.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  window.shiftCloseCellEditor = function () {
    state.shiftEditingCell = null;
    renderShiftOrRulesBody();
  };

  window.shiftSetCellCode = function (code) {
    const sel = state.shiftEditingCell;
    const plan = buildSeedPlanFromRulesIfNeeded();
    if (!sel || !plan) return;
    if (!plan.assignments[sel.userId]) plan.assignments[sel.userId] = {};
    const prev = plan.assignments[sel.userId][sel.date] || {};
    plan.assignments[sel.userId][sel.date] = {
      code: code,
      note: prev.note || '',
      locked: true,
      source: 'manual'
    };
    state.shiftPlanDraft = plan;
    state.shiftDirty = true;
    renderShiftOrRulesBody();
  };

  window.shiftUpdateCellNote = function (val) {
    const sel = state.shiftEditingCell;
    const plan = state.shiftPlanDraft;
    if (!sel || !plan || !plan.assignments || !plan.assignments[sel.userId]) return;
    const cell = plan.assignments[sel.userId][sel.date];
    if (!cell) return;
    cell.note = String(val || '').trim();
    cell.locked = true;
    cell.source = 'manual';
    state.shiftDirty = true;
  };

  window.shiftToggleCellLock = function (checked) {
    const sel = state.shiftEditingCell;
    const plan = state.shiftPlanDraft;
    if (!sel || !plan || !plan.assignments || !plan.assignments[sel.userId]) return;
    const cell = plan.assignments[sel.userId][sel.date];
    if (!cell) return;
    cell.locked = !!checked;
    if (checked) cell.source = 'manual';
    else if (cell.source === 'manual') cell.source = 'auto';
    state.shiftDirty = true;
    renderShiftOrRulesBody();
  };

  window.shiftSaveDraft = async function () {
    if (!state.shiftPlanDraft) return;
    try {
      const summary = computeShiftSummary(state.shiftPlanDraft);
      const payloadPlan = Object.assign({}, state.shiftPlanDraft, {
        dutyCounts: (summary && summary.dutyCounts) || state.shiftPlanDraft.dutyCounts || {},
        trailingWorkStreaks: (summary && summary.trailingWorkStreaks) || state.shiftPlanDraft.trailingWorkStreaks || {}
      });
      const res = await callGAS('saveShiftPlan', {
        requesterId: myId(),
        year: state.year,
        month: state.month,
        plan: payloadPlan
      });
      if (!res || res.success === false) {
        alert((res && res.message) || '下書き保存に失敗しました');
        return;
      }
      state.shiftPlanDraft = res.plan || payloadPlan;
      state.shiftDirty = false;
      renderShiftOrRulesBody();
      alert(res.message || 'シフト下書きを保存しました');
    } catch (e) {
      alert('エラー: ' + (e.message || e));
    }
  };

  window.shiftPublishNow = async function () {
    if (!state.shiftPlanDraft) return;
    if (!confirm(`${state.year}年${state.month}月のシフトを確定し、各スタッフの出勤カレンダーへ反映しますか？\n（既存の有給休暇は維持されます）`)) {
      return;
    }
    try {
      const summary = computeShiftSummary(state.shiftPlanDraft);
      const payloadPlan = Object.assign({}, state.shiftPlanDraft, {
        dutyCounts: (summary && summary.dutyCounts) || state.shiftPlanDraft.dutyCounts || {},
        trailingWorkStreaks: (summary && summary.trailingWorkStreaks) || state.shiftPlanDraft.trailingWorkStreaks || {}
      });
      const res = await callGAS('publishShiftPlan', {
        requesterId: myId(),
        year: state.year,
        month: state.month,
        plan: payloadPlan,
        syncToCalendar: true
      });
      if (!res || res.success === false) {
        alert((res && res.message) || 'シフト確定に失敗しました');
        return;
      }
      state.shiftPlanDraft = res.plan || payloadPlan;
      state.shiftDirty = false;
      await loadShiftMonthData(false);
      alert(res.message || 'シフトを確定し、出勤暦へ反映しました');
    } catch (e) {
      alert('エラー: ' + (e.message || e));
    }
  };

  function printHtmlDoc(docHtml) {
    const iframe = document.createElement('iframe');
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

    let cleaned = false;
    let fallbackTimer = null;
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
      const win = iframe.contentWindow;
      const doc = win.document;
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
          const pop = window.open('', '_blank', 'width=1100,height=760');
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

  window.shiftPrintView = function () {
    const plan = state.shiftPlanDraft;
    const eng = shiftEngine();
    if (!plan || !eng) return;
    const data = state.shiftData || {};
    const config = state.shiftConfigDraft || data.config || {};
    const staffAll = buildEffectiveStaffList().filter(function (s) {
      if (state.shiftDeptFilter) {
        const d = String(s.dept || '').trim() || '未設定';
        if (d !== state.shiftDeptFilter) return false;
      }
      return !!(plan.assignments && plan.assignments[s.userId]);
    });
    const summary = computeShiftSummary(plan);
    const totalDays = eng.daysInMonth(state.year, state.month);
    const codesMeta = eng.SHIFT_CODES || {};

    let thDays = '';
    for (let d = 1; d <= totalDays; d++) {
      const dt = ymd(state.year, state.month, d);
      const wd = weekdayOf(dt);
      thDays += `<th>${d}<br>${WD_LABELS[wd]}</th>`;
    }
    const rows = staffAll.map(function (s) {
      const st = (summary && summary.staffStats && summary.staffStats[s.userId]) || { workDays: 0, offDays: 0 };
      const r = (plan.assignments && plan.assignments[s.userId]) || {};
      let tds = '';
      for (let d = 1; d <= totalDays; d++) {
        const dt = ymd(state.year, state.month, d);
        const c = r[dt] || { code: 'work' };
        const m = codesMeta[c.code] || { shortLabel: '出' };
        tds += `<td>${esc(m.shortLabel)}</td>`;
      }
      return `<tr><td style="text-align:left;white-space:nowrap;">${esc(s.userName)}</td>${tds}<td>${st.workDays}</td><td>${st.offDays}</td></tr>`;
    }).join('');

    const html = `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>${state.year}年${state.month}月 シフト表</title>
      <style>
        body{font-family:"Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo",sans-serif;padding:16px;}
        h2{margin:0 0 10px;}
        table{border-collapse:collapse;width:100%;font-size:11px;}
        th,td{border:1px solid #888;padding:3px 4px;text-align:center;}
        th{background:#f1f5f9;}
        @media print{@page{size:landscape;margin:8mm;}}
      </style></head><body>
      <h2>${state.year}年${state.month}月 シフト表${state.shiftDeptFilter ? '（' + esc(state.shiftDeptFilter) + '）' : ''}</h2>
      <table><thead><tr><th>スタッフ</th>${thDays}<th>出勤</th><th>休み</th></tr></thead><tbody>${rows}</tbody></table>
      </body></html>`;
    printHtmlDoc(html);
  };

  window.shiftToggleRuleWeekday = function (kind, dayIdx) {
    const cfg = state.shiftConfigDraft;
    if (!cfg) return;
    const key = kind === 'farm' ? 'farmWeeklyOffDays' : 'shippingOffWeekdays';
    const arr = (cfg[key] || []).slice();
    const pos = arr.indexOf(dayIdx);
    if (pos >= 0) arr.splice(pos, 1);
    else arr.push(dayIdx);
    arr.sort(function (a, b) { return a - b; });
    cfg[key] = arr;
    state.shiftRulesDirty = true;
    renderShiftOrRulesBody();
  };

  window.shiftUpdateRuleField = function (field, val) {
    const cfg = state.shiftConfigDraft;
    if (!cfg) return;
    if (field === 'allowWeeklyOffOverrideWhenShort') {
      cfg[field] = !!val;
    } else if (field === 'shippingOffWeekdayMode') {
      cfg[field] = val;
    } else if (/Start$|End$/.test(field)) {
      cfg[field] = String(val || '').trim();
    } else {
      const n = parseInt(val, 10);
      cfg[field] = isNaN(n) ? 0 : Math.max(0, n);
    }
    state.shiftRulesDirty = true;
    renderShiftOrRulesBody();
  };

  window.shiftAddPresetHoliday = function (preset) {
    const cfg = state.shiftConfigDraft;
    if (!cfg) return;
    if (!Array.isArray(cfg.specialHolidays)) cfg.specialHolidays = [];
    const y = state.year || new Date().getFullYear();
    const mPad = pad2(state.month || 1);
    let item;
    if (preset === 'newyear') {
      item = {
        id: 'hol_' + Date.now(),
        name: '年末年始 出荷休み',
        startDate: y + '-12-30',
        endDate: (y + 1) + '-01-03',
        repeatYearly: true,
        mode: 'duty_only',
        minStaff: 1,
        memo: '年末年始'
      };
    } else if (preset === 'obon') {
      item = {
        id: 'hol_' + Date.now(),
        name: 'お盆 出荷休み',
        startDate: y + '-08-13',
        endDate: y + '-08-16',
        repeatYearly: true,
        mode: 'duty_only',
        minStaff: 1,
        memo: 'お盆'
      };
    } else {
      item = {
        id: 'hol_' + Date.now(),
        name: '臨時出荷休み',
        startDate: y + '-' + mPad + '-01',
        endDate: y + '-' + mPad + '-01',
        repeatYearly: false,
        mode: 'all_off',
        minStaff: 1,
        memo: ''
      };
    }
    cfg.specialHolidays.push(item);
    state.shiftRulesDirty = true;
    renderShiftOrRulesBody();
  };

  window.shiftUpdateHoliday = function (idx, field, val) {
    const cfg = state.shiftConfigDraft;
    if (!cfg || !cfg.specialHolidays || !cfg.specialHolidays[idx]) return;
    const h = cfg.specialHolidays[idx];
    if (field === 'repeatYearly') h.repeatYearly = !!val;
    else if (field === 'minStaff') h.minStaff = Math.max(1, parseInt(val, 10) || 1);
    else if (field === 'mode') {
      h.mode = val === 'duty_only' ? 'duty_only' : 'all_off';
      if (h.mode === 'duty_only' && (!h.minStaff || h.minStaff < 1)) h.minStaff = 1;
    } else {
      h[field] = String(val || '').trim();
    }
    state.shiftRulesDirty = true;
    if (field === 'mode') renderShiftOrRulesBody();
  };

  window.shiftRemoveHoliday = function (idx) {
    const cfg = state.shiftConfigDraft;
    if (!cfg || !cfg.specialHolidays) return;
    cfg.specialHolidays.splice(idx, 1);
    state.shiftRulesDirty = true;
    renderShiftOrRulesBody();
  };

  window.shiftToggleStaffWeekday = function (userId, dayIdx) {
    if (!state.shiftWeeklyOffDraft) state.shiftWeeklyOffDraft = {};
    const arr = (state.shiftWeeklyOffDraft[userId] || []).slice();
    const pos = arr.indexOf(dayIdx);
    if (pos >= 0) arr.splice(pos, 1);
    else arr.push(dayIdx);
    arr.sort(function (a, b) { return a - b; });
    state.shiftWeeklyOffDraft[userId] = arr;
    state.shiftRulesDirty = true;
    renderShiftOrRulesBody();
  };

  window.shiftUpdateStaffRule = function (userId, field, val) {
    const cfg = state.shiftConfigDraft;
    if (!cfg) return;
    if (!cfg.staffRules) cfg.staffRules = {};
    if (!cfg.staffRules[userId]) {
      cfg.staffRules[userId] = { includeInShift: true, monthlyOffTarget: null, canDutyOnHoliday: true, workStart: null, workEnd: null, noBreak: false };
    }
    const r = cfg.staffRules[userId];
    if (field === 'includeInShift' || field === 'canDutyOnHoliday' || field === 'noBreak') {
      r[field] = !!val;
    } else if (field === 'workStart' || field === 'workEnd') {
      const s = String(val || '').trim();
      r[field] = s || null;
    } else if (field === 'monthlyOffTarget') {
      const s = String(val || '').trim();
      r.monthlyOffTarget = s === '' ? null : Math.max(0, parseInt(s, 10) || 0);
    }
    state.shiftRulesDirty = true;
  };

  window.shiftSaveRules = async function (goToShiftTab) {
    const eng = shiftEngine();
    const normCfg = eng ? eng.normalizeShiftConfig(state.shiftConfigDraft) : state.shiftConfigDraft;
    try {
      const res = await callGAS('saveShiftConfig', {
        requesterId: myId(),
        config: normCfg,
        staffWeeklyOffUpdates: state.shiftWeeklyOffDraft || {}
      });
      if (!res || res.success === false) {
        alert((res && res.message) || 'ルールの保存に失敗しました');
        return;
      }
      state.shiftRulesDirty = false;
      if (goToShiftTab) {
        state.view = 'shift';
      }
      await loadShiftMonthData(true);
      if (!goToShiftTab) {
        alert(res.message || 'シフトルールを保存しました');
      }
    } catch (e) {
      alert('エラー: ' + (e.message || e));
    }
  };

  // =========================================================================
  // 既存の個人カレンダー操作・管理者操作
  // =========================================================================
  window.attShiftMonth = function (delta) {
    if (state.view === 'shift' && state.shiftDirty) {
      if (!confirm('未保存のシフト編集があります。破棄して月を切り替えますか？')) return;
    }
    let y = state.year;
    let m = state.month + delta;
    if (m < 1) { m = 12; y--; }
    if (m > 12) { m = 1; y++; }
    state.year = y;
    state.month = m;
    state.editDate = '';
    state.weeklyDraft = null;
    state.shiftPlanDraft = null;
    state.shiftDirty = false;
    state.shiftEditingCell = null;
    refreshCurrentView(true);
  };

  window.attShowCalendarView = function () {
    state.view = 'calendar';
    syncModalWidth();
    refreshAttendanceCalendar(true);
  };

  window.attShowAdminView = async function () {
    state.view = 'admin';
    syncModalWidth();
    const body = document.getElementById('attendanceCalendarBody');
    const loading = body && window.AppLoading
      ? AppLoading.inline(body, {
          label: '管理者データを読み込み中...',
          detail: 'スタッフ設定を取得しています',
          delay: 0
        })
      : null;
    try {
      state.staffList = await callGAS('getAttendanceStaffList', { requesterId: myId() });
      if (!state.staffList || state.staffList.success === false) {
        alert((state.staffList && state.staffList.message) || '管理者データの取得に失敗しました');
        state.view = 'calendar';
      }
    } catch (e) {
      alert('エラー: ' + (e.message || e));
      state.view = 'calendar';
    }
    if (loading) loading.done();
    if (state.view === 'admin' && body) {
      body.innerHTML = renderAdminView(state.data || {});
    } else {
      refreshAttendanceCalendar();
    }
  };

  window.attOpenStaffCalendar = function (userId, userName) {
    state.targetUserId = userId;
    state.targetUserName = userName;
    state.view = 'calendar';
    state.editDate = '';
    state.weeklyDraft = null;
    syncModalWidth();
    refreshAttendanceCalendar(true);
  };

  window.attOnStaffSelectChange = function (userId) {
    const uid = String(userId || '').trim();
    if (!uid) return;
    const staff = (state.staffList && state.staffList.staff) || [];
    const hit = staff.find(function (s) { return String(s.userId || '') === uid; });
    state.targetUserId = uid;
    state.targetUserName = (hit && hit.userName) || uid;
    state.editDate = '';
    state.weeklyDraft = null;
    refreshAttendanceCalendar();
  };

  window.attPickStaff = async function () {
    try {
      if (!state.staffList || !state.staffList.staff) {
        state.staffList = await callGAS('getAttendanceStaffList', { requesterId: myId() });
      }
      const staff = (state.staffList && state.staffList.staff) || [];
      if (!staff.length) { alert('スタッフ一覧がありません'); return; }
      const names = staff.map(function (s, i) { return (i + 1) + '. ' + s.userName + ' (' + s.userId + ')'; }).join('\n');
      const ans = prompt('表示するスタッフ番号を入力:\n' + names, '1');
      if (!ans) return;
      const idx = parseInt(ans, 10) - 1;
      if (isNaN(idx) || idx < 0 || idx >= staff.length) { alert('番号が不正です'); return; }
      state.targetUserId = staff[idx].userId;
      state.targetUserName = staff[idx].userName;
      state.editDate = '';
      state.weeklyDraft = null;
      refreshAttendanceCalendar();
    } catch (e) {
      alert('エラー: ' + (e.message || e));
    }
  };

  window.attToggleWeeklyOff = function (dayIndex) {
    const data = state.data;
    if (!data) return;
    const days = weeklyDays(data);
    const idx = days.indexOf(dayIndex);
    if (idx >= 0) days.splice(idx, 1);
    else days.push(dayIndex);
    days.sort(function (a, b) { return a - b; });
    state.weeklyDraft = days;
    const body = document.getElementById('attendanceCalendarBody');
    if (body) body.innerHTML = renderCalendarView(data);
  };

  window.attSaveWeeklyOff = async function () {
    const data = state.data;
    if (!data) return;
    const days = weeklyDays(data);
    try {
      const res = await callGAS('saveWeeklyOffDays', {
        requesterId: myId(),
        targetUserId: state.targetUserId,
        targetUserName: state.targetUserName,
        weeklyOffDays: days
      });
      if (!res || res.success === false) {
        alert((res && res.message) || '定休日の保存に失敗しました');
        return;
      }
      state.weeklyDraft = null;
      await refreshAttendanceCalendar();
    } catch (e) {
      alert('エラー: ' + (e.message || e));
    }
  };

  window.attOnDayClick = function (date) {
    state.editDate = date;
    const body = document.getElementById('attendanceCalendarBody');
    if (state.data && body) {
      body.innerHTML = renderCalendarView(state.data);
      const editor = document.getElementById('attDayEditor');
      if (editor) editor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  window.attCloseDayEditor = function () {
    state.editDate = '';
    const body = document.getElementById('attendanceCalendarBody');
    if (state.data && body) body.innerHTML = renderCalendarView(state.data);
  };

  window.attOnLeaveTypeChange = function () {
    const req = document.getElementById('attReasonReq');
    const note = document.getElementById('attLeaveNote');
    const type = selectedLeaveType();
    if (req) {
      req.textContent = type === '有給' ? '（必須）' : '（任意）';
      req.className = type === '有給' ? 'att-reason-must' : 'att-reason-opt';
    }
    if (note) {
      note.placeholder = type === '有給' ? '有給の理由を入力してください（必須）' : 'メモ（任意）';
    }
  };

  window.attSubmitLeave = async function (date) {
    const type = selectedLeaveType();
    const noteEl = document.getElementById('attLeaveNote');
    const note = ((noteEl && noteEl.value) || '').trim();
    if (type === '有給' && !note) {
      alert('有給を設定するには理由を入力してください');
      if (noteEl) noteEl.focus();
      return;
    }
    await attSaveLeave(date, type, note, false);
  };

  window.attClearLeave = async function (date) {
    if (!confirm(date + ' の休みを解除しますか？')) return;
    try {
      const res = await callGAS('clearLeaveDay', {
        requesterId: myId(),
        targetUserId: state.targetUserId,
        targetUserName: state.targetUserName,
        date: date
      });
      if (!res || res.success === false) alert((res && res.message) || '解除に失敗しました');
      else {
        state.editDate = date;
        await refreshAttendanceCalendar();
      }
    } catch (e) {
      alert('エラー: ' + (e.message || e));
    }
  };

  window.attMarkWorkDay = async function (date, isWork) {
    try {
      const res = await callGAS('setWorkDayException', {
        requesterId: myId(),
        targetUserId: state.targetUserId,
        targetUserName: state.targetUserName,
        date: date,
        isWork: !!isWork
      });
      if (!res || res.success === false) {
        alert((res && res.message) || '更新に失敗しました');
        return;
      }
      state.editDate = date;
      await refreshAttendanceCalendar();
    } catch (e) {
      alert('エラー: ' + (e.message || e));
    }
  };

  async function attSaveLeave(date, leaveType, note, force) {
    try {
      const res = await callGAS('setLeaveDay', {
        requesterId: myId(),
        targetUserId: state.targetUserId,
        targetUserName: state.targetUserName,
        date: date,
        leaveType: leaveType,
        note: note,
        force: !!force
      });
      if (!res || res.success === false) {
        if (res && res.code === 'PAID_LEAVE_REASON_REQUIRED') {
          alert(res.message || '有給を設定するには理由を入力してください');
          return;
        }
        if (res && (res.code === 'MONTHLY_LIMIT' || res.code === 'YEARLY_UNPAID_LIMIT' || res.code === 'PAID_LEAVE_SHORT') && isAdmin()) {
          if (confirm((res.message || '') + '\n\n管理者として強制登録しますか？')) {
            return attSaveLeave(date, leaveType, note, true);
          }
        } else {
          alert((res && res.message) || '設定に失敗しました');
        }
        return;
      }
      state.editDate = date;
      await refreshAttendanceCalendar();
    } catch (e) {
      alert('エラー: ' + (e.message || e));
    }
  }

  window.attSaveSettings = async function () {
    const monthly = document.getElementById('attMonthlyLimit');
    const unpaid = document.getElementById('attUnpaidYearly');
    try {
      const res = await callGAS('saveAttendanceSettings', {
        requesterId: myId(),
        monthlyLeaveLimit: monthly ? monthly.value : 8,
        unpaidYearlyLimit: unpaid ? unpaid.value : 0
      });
      if (!res || res.success === false) alert((res && res.message) || '保存失敗');
      else {
        alert(res.message || '保存しました');
        state.staffList = await callGAS('getAttendanceStaffList', { requesterId: myId() });
        const body = document.getElementById('attendanceCalendarBody');
        if (state.view === 'admin' && body) body.innerHTML = renderAdminView(state.data || {});
      }
    } catch (e) {
      alert('エラー: ' + (e.message || e));
    }
  };

  window.attSaveHireDate = async function (userId) {
    const hireEl = document.getElementById('hire_' + userId);
    const ovEl = document.getElementById('ov_' + userId);
    try {
      const res = await callGAS('updateStaffHireDate', {
        requesterId: myId(),
        targetUserId: userId,
        hireDate: hireEl ? hireEl.value : '',
        paidLeaveOverride: ovEl ? ovEl.value : ''
      });
      if (!res || res.success === false) alert((res && res.message) || '保存失敗');
      else {
        alert(res.message || '保存しました');
        state.staffList = await callGAS('getAttendanceStaffList', { requesterId: myId() });
        const body = document.getElementById('attendanceCalendarBody');
        if (state.view === 'admin' && body) body.innerHTML = renderAdminView(state.data || {});
      }
    } catch (e) {
      alert('エラー: ' + (e.message || e));
    }
  };

  window.attGetDayStatus = function (dateYmd, data) {
    const src = data || state.data || {};
    const leave = (src.leaveDays || src.allLeaveDays || []).filter(function (r) { return r.date === dateYmd; })[0];
    if (leave) return { kind: 'leave', leaveType: leave.leaveType, note: leave.note || '' };
    const shiftCell = (src.shiftUserDays || {})[dateYmd];
    if (shiftCell && shiftCell.code === 'duty') return { kind: 'duty', note: shiftCell.note || '' };
    if (isWeeklyOffDate(src, dateYmd)) return { kind: 'weeklyOff' };
    const att = (src.attendanceDays || {})[dateYmd];
    if (att) return { kind: 'work', clockInTime: att.clockInTime || '' };
    return { kind: 'planned' };
  };
})();
