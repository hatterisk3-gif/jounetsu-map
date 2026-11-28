/**
 * 自動シフト生成エンジン（shift-generator.js）
 * - スタッフごとの毎週定休 / 農園全体の定休 / 毎週の出荷休み曜日
 * - 年末年始など特別休業期間（毎年繰り返し・年跨ぎ 12/30〜01/03 対応、全員休み or 当番輪番）
 * - 最低出勤人数・最大連勤日数・月間目標休日数の自動調整
 * - 手動編集ロック・既存有給/休み保持
 */
(function (root) {
  'use strict';

  var WD_LABELS = ['日', '月', '火', '水', '木', '金', '土'];

  var SHIFT_CODES = {
    work: { code: 'work', shortLabel: '出', label: '出勤', isWorking: true },
    duty: { code: 'duty', shortLabel: '当', label: '当番', isWorking: true },
    weekly_off: { code: 'weekly_off', shortLabel: '定', label: '定休', isWorking: false },
    farm_off: { code: 'farm_off', shortLabel: '農休', label: '農園定休', isWorking: false },
    shipping_off: { code: 'shipping_off', shortLabel: '出休', label: '出荷休み', isWorking: false },
    public_off: { code: 'public_off', shortLabel: '公休', label: '公休', isWorking: false },
    paid_leave: { code: 'paid_leave', shortLabel: '有給', label: '有給', isWorking: false },
    other_leave: { code: 'other_leave', shortLabel: '他', label: 'その他', isWorking: false }
  };

  var DEFAULT_SHIFT_CONFIG = {
    farmWeeklyOffDays: [],
    shippingOffWeekdays: [],
    shippingOffWeekdayMode: 'duty_only',
    shippingOffWeekdayMinStaff: 1,
    minWorkingStaffNormal: 2,
    targetMonthlyOffDays: 8,
    maxConsecutiveWorkDays: 5,
    allowWeeklyOffOverrideWhenShort: false,
    defaultWorkStart: '08:00',
    defaultWorkEnd: '17:00',
    defaultBreakStart: '12:00',
    defaultBreakEnd: '13:00',
    defaultTaskMinutes: 120,
    specialHolidays: [],
    staffRules: {}
  };

  function normHm(v) {
    var m = String(v == null ? '' : v).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    var h = parseInt(m[1], 10);
    var mi = parseInt(m[2], 10);
    if (isNaN(h) || isNaN(mi) || h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return pad2(h) + ':' + pad2(mi);
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function daysInMonth(year, month) {
    var y = parseInt(year, 10) || 2026;
    var m = parseInt(month, 10) || 1;
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }

  function formatYmd(year, month, day) {
    return String(year) + '-' + pad2(month) + '-' + pad2(day);
  }

  function parseYmd(ymd) {
    var m = String(ymd || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) return null;
    var y = parseInt(m[1], 10);
    var mo = parseInt(m[2], 10);
    var d = parseInt(m[3], 10);
    if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return { year: y, month: mo, day: d, ymd: y + '-' + pad2(mo) + '-' + pad2(d) };
  }

  function weekdayOfYmd(ymd) {
    var p = parseYmd(ymd);
    if (!p) return -1;
    return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  }

  function normalizeWeekdayList(raw) {
    var arr = Array.isArray(raw) ? raw : String(raw || '').split(/[,、\s]+/);
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var n = parseInt(arr[i], 10);
      if (!isNaN(n) && n >= 0 && n <= 6 && out.indexOf(n) < 0) out.push(n);
    }
    out.sort(function (a, b) { return a - b; });
    return out;
  }

  function clampInt(val, fallback, minVal, maxVal) {
    var n = parseInt(val, 10);
    if (isNaN(n)) n = fallback;
    if (minVal != null && n < minVal) n = minVal;
    if (maxVal != null && n > maxVal) n = maxVal;
    return n;
  }

  function normalizeHolidayItem(item, idx) {
    if (!item || typeof item !== 'object') return null;
    var s = parseYmd(item.startDate);
    var e = parseYmd(item.endDate || item.startDate);
    if (!s || !e) return null;
    var repeatYearly = !!item.repeatYearly;
    var startDate = s.ymd;
    var endDate = e.ymd;
    if (!repeatYearly && startDate > endDate) {
      var tmp = startDate;
      startDate = endDate;
      endDate = tmp;
    }
    var mode = item.mode === 'duty_only' ? 'duty_only' : 'all_off';
    return {
      id: String(item.id || ('hol_' + (idx != null ? idx : Date.now()))),
      name: String(item.name || '出荷休み').trim() || '出荷休み',
      startDate: startDate,
      endDate: endDate,
      repeatYearly: repeatYearly,
      mode: mode,
      minStaff: mode === 'duty_only' ? clampInt(item.minStaff, 1, 1, 99) : 0,
      memo: String(item.memo || '').trim()
    };
  }

  function normalizeShiftConfig(raw) {
    var src = (raw && typeof raw === 'object') ? raw : {};
    var weekdayMode = (src.shippingOffWeekdayMode === 'all_off' || src.shippingOffWeekdayMode === 'normal')
      ? src.shippingOffWeekdayMode
      : 'duty_only';

    var rawHolidays = Array.isArray(src.specialHolidays) ? src.specialHolidays : [];
    var specialHolidays = [];
    for (var i = 0; i < rawHolidays.length; i++) {
      var h = normalizeHolidayItem(rawHolidays[i], i);
      if (h) specialHolidays.push(h);
    }

    var staffRules = {};
    if (src.staffRules && typeof src.staffRules === 'object') {
      Object.keys(src.staffRules).forEach(function (uid) {
        var r = src.staffRules[uid];
        if (!r || typeof r !== 'object') return;
        var offVal = (r.monthlyOffTarget === '' || r.monthlyOffTarget == null)
          ? null
          : clampInt(r.monthlyOffTarget, 0, 0, 31);
        var consecVal = (r.maxConsecutiveDays === '' || r.maxConsecutiveDays == null)
          ? null
          : clampInt(r.maxConsecutiveDays, 0, 0, 31);
        staffRules[String(uid)] = {
          includeInShift: r.includeInShift !== false,
          monthlyOffTarget: offVal,
          canDutyOnHoliday: r.canDutyOnHoliday !== false,
          maxConsecutiveDays: consecVal,
          workStart: normHm(r.workStart),
          workEnd: normHm(r.workEnd),
          noBreak: !!r.noBreak
        };
      });
    }

    return {
      farmWeeklyOffDays: normalizeWeekdayList(src.farmWeeklyOffDays),
      shippingOffWeekdays: normalizeWeekdayList(src.shippingOffWeekdays),
      shippingOffWeekdayMode: weekdayMode,
      shippingOffWeekdayMinStaff: clampInt(src.shippingOffWeekdayMinStaff, 1, 0, 99),
      minWorkingStaffNormal: clampInt(src.minWorkingStaffNormal, 2, 0, 99),
      targetMonthlyOffDays: clampInt(src.targetMonthlyOffDays, 8, 0, 31),
      maxConsecutiveWorkDays: clampInt(src.maxConsecutiveWorkDays, 5, 0, 31),
      allowWeeklyOffOverrideWhenShort: !!src.allowWeeklyOffOverrideWhenShort,
      defaultWorkStart: normHm(src.defaultWorkStart) || '08:00',
      defaultWorkEnd: normHm(src.defaultWorkEnd) || '17:00',
      defaultBreakStart: normHm(src.defaultBreakStart) || '12:00',
      defaultBreakEnd: normHm(src.defaultBreakEnd) || '13:00',
      defaultTaskMinutes: clampInt(src.defaultTaskMinutes, 120, 15, 720),
      specialHolidays: specialHolidays,
      staffRules: staffRules
    };
  }

  function matchesHolidayPeriod(ymd, holiday) {
    var p = parseYmd(ymd);
    if (!p || !holiday) return false;
    var s = parseYmd(holiday.startDate);
    var e = parseYmd(holiday.endDate || holiday.startDate);
    if (!s || !e) return false;

    if (holiday.repeatYearly) {
      var curMd = p.ymd.slice(5);
      var startMd = s.ymd.slice(5);
      var endMd = e.ymd.slice(5);
      if (startMd <= endMd) {
        return curMd >= startMd && curMd <= endMd;
      }
      return curMd >= startMd || curMd <= endMd;
    }
    return p.ymd >= s.ymd && p.ymd <= e.ymd;
  }

  function getDayRule(dateYmd, rawConfig) {
    var config = normalizeShiftConfig(rawConfig);
    var wd = weekdayOfYmd(dateYmd);

    var matched = [];
    for (var i = 0; i < config.specialHolidays.length; i++) {
      if (matchesHolidayPeriod(dateYmd, config.specialHolidays[i])) {
        matched.push(config.specialHolidays[i]);
      }
    }
    if (matched.length) {
      var names = [];
      var hasAllOff = false;
      var maxDuty = 0;
      for (var j = 0; j < matched.length; j++) {
        if (names.indexOf(matched[j].name) < 0) names.push(matched[j].name);
        if (matched[j].mode === 'all_off') hasAllOff = true;
        else if (matched[j].minStaff > maxDuty) maxDuty = matched[j].minStaff;
      }
      var label = names.join('・');
      if (hasAllOff) {
        return {
          type: 'special_all_off',
          label: label,
          minStaff: 0,
          isShippingOffDay: true,
          isFarmOffDay: false,
          isDutyDay: false
        };
      }
      return {
        type: 'special_duty',
        label: label,
        minStaff: maxDuty > 0 ? maxDuty : 1,
        isShippingOffDay: true,
        isFarmOffDay: false,
        isDutyDay: true
      };
    }

    if (wd >= 0 && config.farmWeeklyOffDays.indexOf(wd) >= 0) {
      return {
        type: 'farm_off',
        label: '農園定休（' + WD_LABELS[wd] + '）',
        minStaff: 0,
        isShippingOffDay: false,
        isFarmOffDay: true,
        isDutyDay: false
      };
    }

    if (wd >= 0 && config.shippingOffWeekdays.indexOf(wd) >= 0) {
      if (config.shippingOffWeekdayMode === 'all_off') {
        return {
          type: 'shipping_off_all',
          label: '出荷休み（' + WD_LABELS[wd] + '）',
          minStaff: 0,
          isShippingOffDay: true,
          isFarmOffDay: false,
          isDutyDay: false
        };
      }
      if (config.shippingOffWeekdayMode === 'duty_only') {
        return {
          type: 'shipping_off_duty',
          label: '出荷休み（' + WD_LABELS[wd] + '）',
          minStaff: Math.max(1, config.shippingOffWeekdayMinStaff || 1),
          isShippingOffDay: true,
          isFarmOffDay: false,
          isDutyDay: true
        };
      }
      return {
        type: 'normal',
        label: '出荷休(' + WD_LABELS[wd] + ')',
        minStaff: config.minWorkingStaffNormal,
        isShippingOffDay: true,
        isFarmOffDay: false,
        isDutyDay: false
      };
    }

    return {
      type: 'normal',
      label: '',
      minStaff: config.minWorkingStaffNormal,
      isShippingOffDay: false,
      isFarmOffDay: false,
      isDutyDay: false
    };
  }

  function isWorkingCode(code) {
    return code === 'work' || code === 'duty';
  }

  function isTargetOffCode(code) {
    return code === 'weekly_off' ||
      code === 'farm_off' ||
      code === 'shipping_off' ||
      code === 'public_off' ||
      code === 'other_leave';
  }

  function mapLeaveTypeToCode(leaveType) {
    if (leaveType === '有給') return 'paid_leave';
    if (leaveType === '出荷休み') return 'shipping_off';
    if (leaveType === '公休') return 'public_off';
    return 'other_leave';
  }

  function getStaffRuleForMember(config, userId) {
    var r = (config.staffRules && config.staffRules[String(userId)]) || {};
    return {
      includeInShift: r.includeInShift !== false,
      monthlyOffTarget: (r.monthlyOffTarget === '' || r.monthlyOffTarget == null)
        ? config.targetMonthlyOffDays
        : Number(r.monthlyOffTarget),
      canDutyOnHoliday: r.canDutyOnHoliday !== false,
      maxConsecutiveDays: (r.maxConsecutiveDays === '' || r.maxConsecutiveDays == null)
        ? config.maxConsecutiveWorkDays
        : Number(r.maxConsecutiveDays)
    };
  }

  function countWorkingOnDate(assignments, staffList, dateYmd) {
    var n = 0;
    for (var i = 0; i < staffList.length; i++) {
      var uid = staffList[i].userId;
      var cell = assignments[uid] && assignments[uid][dateYmd];
      if (cell && isWorkingCode(cell.code)) n++;
    }
    return n;
  }

  function countStaffWorkDays(assignments, uid, dateList) {
    var n = 0;
    var row = assignments[uid] || {};
    for (var i = 0; i < dateList.length; i++) {
      var cell = row[dateList[i]];
      if (cell && isWorkingCode(cell.code)) n++;
    }
    return n;
  }

  function countStaffOffDays(assignments, uid, dateList) {
    var n = 0;
    var row = assignments[uid] || {};
    for (var i = 0; i < dateList.length; i++) {
      var cell = row[dateList[i]];
      if (cell && isTargetOffCode(cell.code)) n++;
    }
    return n;
  }

  function computeContiguousRunAt(row, dateList, idx) {
    var left = 0;
    for (var l = idx - 1; l >= 0; l--) {
      if (row[dateList[l]] && isWorkingCode(row[dateList[l]].code)) left++;
      else break;
    }
    var right = 0;
    for (var r = idx + 1; r < dateList.length; r++) {
      if (row[dateList[r]] && isWorkingCode(row[dateList[r]].code)) right++;
      else break;
    }
    return { left: left, right: right, total: left + 1 + right };
  }

  function summarizeShiftPlan(opts) {
    opts = opts || {};
    var year = parseInt(opts.year, 10) || new Date().getFullYear();
    var month = parseInt(opts.month, 10) || (new Date().getMonth() + 1);
    var config = normalizeShiftConfig(opts.config);
    var staffRaw = Array.isArray(opts.staff) ? opts.staff : [];
    var assignments = (opts.assignments && typeof opts.assignments === 'object') ? opts.assignments : {};
    var prevPlanMeta = (opts.prevPlanMeta && typeof opts.prevPlanMeta === 'object') ? opts.prevPlanMeta : {};
    var prevStreaks = prevPlanMeta.trailingWorkStreaks || {};

    var totalDays = daysInMonth(year, month);
    var dateList = [];
    var dayRules = {};
    for (var d = 1; d <= totalDays; d++) {
      var ymd = formatYmd(year, month, d);
      dateList.push(ymd);
      dayRules[ymd] = getDayRule(ymd, config);
    }

    var activeStaff = staffRaw.filter(function (s) {
      if (!s || !s.userId) return false;
      var rule = getStaffRuleForMember(config, s.userId);
      return rule.includeInShift !== false || !!assignments[s.userId];
    });

    var dayStats = {};
    var warnings = [];

    for (var i = 0; i < dateList.length; i++) {
      var dt = dateList[i];
      var dr = dayRules[dt];
      var workCnt = 0;
      var dutyCnt = 0;
      var offCnt = 0;
      for (var si = 0; si < activeStaff.length; si++) {
        var cell = assignments[activeStaff[si].userId] && assignments[activeStaff[si].userId][dt];
        var code = cell ? cell.code : 'work';
        if (code === 'duty') {
          workCnt++;
          dutyCnt++;
        } else if (code === 'work') {
          workCnt++;
        } else {
          offCnt++;
        }
      }
      var isShort = workCnt < dr.minStaff;
      dayStats[dt] = {
        date: dt,
        dayRule: dr,
        workingCount: workCnt,
        dutyCount: dutyCnt,
        offCount: offCnt,
        minRequired: dr.minStaff,
        isShort: isShort
      };
      if (isShort) {
        var mdLabel = Number(dt.slice(5, 7)) + '/' + Number(dt.slice(8, 10));
        if (dr.isDutyDay) {
          warnings.push(mdLabel + '（' + dr.label + '）の当番・出勤が ' + workCnt + '人です（最低 ' + dr.minStaff + '人必要）');
        } else {
          warnings.push(mdLabel + ' の出勤予定が ' + workCnt + '人です（最低 ' + dr.minStaff + '人必要）');
        }
      }
    }

    var staffStats = {};
    var monthDutyCounts = {};
    var trailingWorkStreaks = {};

    for (var k = 0; k < activeStaff.length; k++) {
      var member = activeStaff[k];
      var uid = member.userId;
      var sRule = getStaffRuleForMember(config, uid);
      var row = assignments[uid] || {};

      var workDays = 0;
      var dutyDays = 0;
      var offDays = 0;
      var paidLeaveDays = 0;
      var streak = parseInt(prevStreaks[uid], 10) || 0;
      var maxStreak = 0;
      var consecViolations = 0;

      for (var di = 0; di < dateList.length; di++) {
        var c = row[dateList[di]];
        var cd = c ? c.code : '';
        if (cd === 'duty') {
          workDays++;
          dutyDays++;
          streak++;
        } else if (cd === 'work') {
          workDays++;
          streak++;
        } else {
          if (cd === 'paid_leave') paidLeaveDays++;
          else if (cd) offDays++;
          streak = 0;
        }
        if (streak > maxStreak) maxStreak = streak;
        if (sRule.maxConsecutiveDays > 0 && streak > sRule.maxConsecutiveDays && isWorkingCode(cd)) {
          consecViolations++;
        }
      }

      monthDutyCounts[uid] = dutyDays;
      trailingWorkStreaks[uid] = streak;
      staffStats[uid] = {
        userId: uid,
        userName: member.userName || uid,
        workDays: workDays,
        dutyDays: dutyDays,
        offDays: offDays,
        paidLeaveDays: paidLeaveDays,
        maxStreak: maxStreak,
        trailingStreak: streak,
        targetOffDays: sRule.monthlyOffTarget
      };

      if (sRule.monthlyOffTarget > 0 && offDays < sRule.monthlyOffTarget) {
        warnings.push((member.userName || uid) + ' の休日が ' + offDays + '日です（目標 ' + sRule.monthlyOffTarget + '日・最低人数優先のため）');
      }
      if (consecViolations > 0) {
        warnings.push((member.userName || uid) + ' に ' + sRule.maxConsecutiveDays + '連勤超えがあります（最大 ' + maxStreak + '連勤）');
      }
    }

    return {
      dayStats: dayStats,
      staffStats: staffStats,
      dutyCounts: monthDutyCounts,
      trailingWorkStreaks: trailingWorkStreaks,
      warnings: warnings
    };
  }

  function generateMonthlyShift(opts) {
    opts = opts || {};
    var year = parseInt(opts.year, 10) || new Date().getFullYear();
    var month = parseInt(opts.month, 10) || (new Date().getMonth() + 1);
    var config = normalizeShiftConfig(opts.config);
    var staffAll = Array.isArray(opts.staff) ? opts.staff : [];
    var existingPlan = (opts.existingPlan && typeof opts.existingPlan === 'object') ? opts.existingPlan : null;
    var existingAssign = (existingPlan && existingPlan.assignments) || {};
    var monthLeaves = Array.isArray(opts.monthLeaves) ? opts.monthLeaves : [];
    var prevPlanMeta = (opts.prevPlanMeta && typeof opts.prevPlanMeta === 'object') ? opts.prevPlanMeta : {};
    var options = opts.options || {};
    var preserveManual = options.preserveManual !== false;

    var totalDays = daysInMonth(year, month);
    var dateList = [];
    var dayRules = {};
    for (var d = 1; d <= totalDays; d++) {
      var ymd = formatYmd(year, month, d);
      dateList.push(ymd);
      dayRules[ymd] = getDayRule(ymd, config);
    }

    var staffList = staffAll.filter(function (s) {
      if (!s || !s.userId) return false;
      var r = getStaffRuleForMember(config, s.userId);
      return r.includeInShift !== false;
    });

    // 既存手動休暇マップ [userId][date] => leaveObj
    var leaveMap = {};
    for (var li = 0; li < monthLeaves.length; li++) {
      var lv = monthLeaves[li];
      if (!lv || !lv.date) continue;
      if (lv.source === 'shift_auto') continue;
      var uidKey = String(lv.userId || '').trim();
      if (!uidKey && lv.userName) {
        var matched = staffList.filter(function (s) { return s.userName === lv.userName; })[0];
        if (matched) uidKey = matched.userId;
      }
      if (!uidKey) continue;
      if (!leaveMap[uidKey]) leaveMap[uidKey] = {};
      leaveMap[uidKey][lv.date] = lv;
    }

    var assignments = {};

    // Phase 1: 固定セル（手動ロック、既存有給/休み、特別休業、農園定休、毎週定休）
    for (var si = 0; si < staffList.length; si++) {
      var member = staffList[si];
      var uid = member.userId;
      var weeklyOff = normalizeWeekdayList(member.weeklyOffDays);
      var prevUserRow = existingAssign[uid] || {};
      assignments[uid] = {};

      for (var di = 0; di < dateList.length; di++) {
        var dt = dateList[di];
        var dr = dayRules[dt];
        var wd = weekdayOfYmd(dt);

        var prevCell = prevUserRow[dt];
        if (preserveManual && prevCell && (prevCell.locked || prevCell.source === 'manual')) {
          assignments[uid][dt] = {
            code: prevCell.code || 'work',
            note: String(prevCell.note || ''),
            locked: true,
            source: 'manual'
          };
          continue;
        }

        var existLeave = leaveMap[uid] && leaveMap[uid][dt];
        if (existLeave) {
          assignments[uid][dt] = {
            code: mapLeaveTypeToCode(existLeave.leaveType),
            note: String(existLeave.note || existLeave.leaveType || ''),
            locked: true,
            source: 'existing_leave'
          };
          continue;
        }

        if (dr.type === 'special_all_off' || dr.type === 'shipping_off_all') {
          assignments[uid][dt] = {
            code: 'shipping_off',
            note: dr.label,
            locked: false,
            source: 'auto'
          };
          continue;
        }

        if (dr.type === 'farm_off') {
          assignments[uid][dt] = {
            code: 'farm_off',
            note: dr.label,
            locked: false,
            source: 'auto'
          };
          continue;
        }

        if (dr.type === 'special_duty' || dr.type === 'shipping_off_duty') {
          assignments[uid][dt] = {
            code: 'shipping_off',
            note: dr.label,
            locked: false,
            source: 'auto'
          };
          continue;
        }

        if (weeklyOff.indexOf(wd) >= 0) {
          assignments[uid][dt] = {
            code: 'weekly_off',
            note: '毎週定休',
            locked: false,
            source: 'auto'
          };
          continue;
        }

        assignments[uid][dt] = {
          code: 'work',
          note: dr.isShippingOffDay ? dr.label : '',
          locked: false,
          source: 'auto'
        };
      }
    }

    // Phase 2: 特別休業・出荷休み当番日の公平輪番配置
    var cumulativeDuty = {};
    var prevDuty = prevPlanMeta.dutyCounts || {};
    for (var sIdx = 0; sIdx < staffList.length; sIdx++) {
      var u0 = staffList[sIdx].userId;
      cumulativeDuty[u0] = parseInt(prevDuty[u0], 10) || 0;
    }

    for (var d2 = 0; d2 < dateList.length; d2++) {
      var dt2 = dateList[d2];
      var dr2 = dayRules[dt2];
      if (!dr2.isDutyDay || dr2.minStaff <= 0) continue;

      var alreadyOn = countWorkingOnDate(assignments, staffList, dt2);
      // 既に手動で出勤・当番に入っている分も累積に計上
      for (var sc = 0; sc < staffList.length; sc++) {
        var cAlready = assignments[staffList[sc].userId][dt2];
        if (cAlready && cAlready.code === 'duty') {
          cumulativeDuty[staffList[sc].userId] = (cumulativeDuty[staffList[sc].userId] || 0) + 1;
        }
      }

      var needed = Math.max(0, dr2.minStaff - alreadyOn);
      if (needed <= 0) continue;

      var prevDt2 = d2 > 0 ? dateList[d2 - 1] : '';
      var wd2 = weekdayOfYmd(dt2);
      var candidates = [];
      for (var ci = 0; ci < staffList.length; ci++) {
        var mem = staffList[ci];
        var mUid = mem.userId;
        var mRule = getStaffRuleForMember(config, mUid);
        var cell2 = assignments[mUid][dt2];
        if (!cell2 || cell2.locked || cell2.code !== 'shipping_off') continue;
        if (!mRule.canDutyOnHoliday) continue;

        var hadDutyPrev = !!(prevDt2 && assignments[mUid][prevDt2] && assignments[mUid][prevDt2].code === 'duty');
        var isOwnWeeklyOff = normalizeWeekdayList(mem.weeklyOffDays).indexOf(wd2) >= 0;
        candidates.push({
          uid: mUid,
          hadDutyPrev: hadDutyPrev ? 1 : 0,
          isOwnWeeklyOff: isOwnWeeklyOff ? 1 : 0,
          dutyCount: cumulativeDuty[mUid] || 0,
          workDays: countStaffWorkDays(assignments, mUid, dateList),
          tie: (d2 + ci) % Math.max(1, staffList.length)
        });
      }

      candidates.sort(function (a, b) {
        if (a.hadDutyPrev !== b.hadDutyPrev) return a.hadDutyPrev - b.hadDutyPrev;
        if (a.isOwnWeeklyOff !== b.isOwnWeeklyOff) return a.isOwnWeeklyOff - b.isOwnWeeklyOff;
        if (a.dutyCount !== b.dutyCount) return a.dutyCount - b.dutyCount;
        if (a.workDays !== b.workDays) return a.workDays - b.workDays;
        return a.tie - b.tie;
      });

      for (var pick = 0; pick < Math.min(needed, candidates.length); pick++) {
        var chosenUid = candidates[pick].uid;
        assignments[chosenUid][dt2] = {
          code: 'duty',
          note: '当番（' + dr2.label + '）',
          locked: false,
          source: 'auto'
        };
        cumulativeDuty[chosenUid] = (cumulativeDuty[chosenUid] || 0) + 1;
      }
    }

    // Phase 3: 通常日の最低人数不足時に定休振替（オプション有効時のみ）
    if (config.allowWeeklyOffOverrideWhenShort && config.minWorkingStaffNormal > 0) {
      for (var d3 = 0; d3 < dateList.length; d3++) {
        var dt3 = dateList[d3];
        var dr3 = dayRules[dt3];
        if (dr3.type !== 'normal') continue;
        var curWork = countWorkingOnDate(assignments, staffList, dt3);
        if (curWork >= dr3.minStaff) continue;

        var need3 = dr3.minStaff - curWork;
        var offCands = [];
        for (var s3 = 0; s3 < staffList.length; s3++) {
          var u3 = staffList[s3].userId;
          var cell3 = assignments[u3][dt3];
          if (!cell3 || cell3.locked || cell3.code !== 'weekly_off') continue;
          offCands.push({
            uid: u3,
            workDays: countStaffWorkDays(assignments, u3, dateList),
            idx: s3
          });
        }
        offCands.sort(function (a, b) {
          if (a.workDays !== b.workDays) return a.workDays - b.workDays;
          return a.idx - b.idx;
        });
        for (var p3 = 0; p3 < Math.min(need3, offCands.length); p3++) {
          assignments[offCands[p3].uid][dt3] = {
            code: 'work',
            note: '人数不足により振替出勤',
            locked: false,
            source: 'auto'
          };
        }
      }
    }

    // Phase 4: 最大連勤日数制限の適用
    var prevStreaks = prevPlanMeta.trailingWorkStreaks || {};
    for (var s4 = 0; s4 < staffList.length; s4++) {
      var u4 = staffList[s4].userId;
      var rule4 = getStaffRuleForMember(config, u4);
      var maxConsec = rule4.maxConsecutiveDays;
      if (!maxConsec || maxConsec <= 0) continue;

      var row4 = assignments[u4];
      var safety = 0;
      while (safety++ < totalDays) {
        var streak = parseInt(prevStreaks[u4], 10) || 0;
        var violationIdx = -1;
        for (var d4 = 0; d4 < dateList.length; d4++) {
          var c4 = row4[dateList[d4]];
          if (c4 && isWorkingCode(c4.code)) {
            streak++;
            if (streak > maxConsec) {
              violationIdx = d4;
              break;
            }
          } else {
            streak = 0;
          }
        }
        if (violationIdx < 0) break;

        var winStart = Math.max(0, violationIdx - maxConsec + 1);
        var bestBreakIdx = -1;
        var bestSurplus = -1;
        for (var wi = violationIdx; wi >= winStart; wi--) {
          var wDt = dateList[wi];
          var wDr = dayRules[wDt];
          var wCell = row4[wDt];
          if (!wCell || wCell.locked || wCell.code !== 'work' || wDr.type !== 'normal') continue;
          var surplus = countWorkingOnDate(assignments, staffList, wDt) - wDr.minStaff;
          if (surplus >= 1 && surplus > bestSurplus) {
            bestSurplus = surplus;
            bestBreakIdx = wi;
          }
        }
        if (bestBreakIdx < 0) break;

        row4[dateList[bestBreakIdx]] = {
          code: 'public_off',
          note: '連勤調整公休',
          locked: false,
          source: 'auto'
        };
      }
    }

    // Phase 5: 月間目標休日数に向けた公休の均等配分
    var exhaustedUsers = {};
    var guard = 0;
    var maxLoop = Math.max(1, staffList.length * totalDays);

    while (guard++ < maxLoop) {
      var targetMember = null;
      var maxDeficit = 0;
      var maxWorkForTie = -1;

      for (var s5 = 0; s5 < staffList.length; s5++) {
        var m5 = staffList[s5];
        var u5 = m5.userId;
        if (exhaustedUsers[u5]) continue;
        var r5 = getStaffRuleForMember(config, u5);
        if (!r5.monthlyOffTarget || r5.monthlyOffTarget <= 0) continue;

        var offCnt5 = countStaffOffDays(assignments, u5, dateList);
        var deficit = r5.monthlyOffTarget - offCnt5;
        if (deficit <= 0) continue;

        var workCnt5 = countStaffWorkDays(assignments, u5, dateList);
        if (deficit > maxDeficit || (deficit === maxDeficit && workCnt5 > maxWorkForTie)) {
          maxDeficit = deficit;
          maxWorkForTie = workCnt5;
          targetMember = m5;
        }
      }

      if (!targetMember) break;
      var tUid = targetMember.userId;
      var tRow = assignments[tUid];

      var bestIdx = -1;
      var bestScore = -1e9;

      for (var d5 = 0; d5 < dateList.length; d5++) {
        var dt5 = dateList[d5];
        var dr5 = dayRules[dt5];
        var cell5 = tRow[dt5];
        if (!cell5 || cell5.locked || cell5.code !== 'work' || dr5.type !== 'normal') continue;

        var curWorking = countWorkingOnDate(assignments, staffList, dt5);
        var surplus5 = curWorking - dr5.minStaff;
        if (surplus5 < 1) continue;

        var run = computeContiguousRunAt(tRow, dateList, d5);
        var balanceScore = Math.min(run.left, run.right);
        var prevOff = (d5 > 0 && tRow[dateList[d5 - 1]] && !isWorkingCode(tRow[dateList[d5 - 1]].code)) ? 1 : 0;
        var nextOff = (d5 + 1 < dateList.length && tRow[dateList[d5 + 1]] && !isWorkingCode(tRow[dateList[d5 + 1]].code)) ? 1 : 0;
        var consecOffPenalty = (prevOff && nextOff) ? 45 : ((prevOff || nextOff) ? 10 : 0);

        var score = (surplus5 * 100) + (run.total * 12) + (balanceScore * 4) - consecOffPenalty;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = d5;
        }
      }

      if (bestIdx < 0) {
        exhaustedUsers[tUid] = true;
        continue;
      }

      tRow[dateList[bestIdx]] = {
        code: 'public_off',
        note: 'シフト公休',
        locked: false,
        source: 'auto'
      };
    }

    var summary = summarizeShiftPlan({
      year: year,
      month: month,
      staff: staffList,
      config: config,
      assignments: assignments,
      prevPlanMeta: prevPlanMeta
    });

    return {
      year: year,
      month: month,
      status: 'draft',
      generatedAt: new Date().toISOString(),
      assignments: assignments,
      dutyCounts: summary.dutyCounts,
      trailingWorkStreaks: summary.trailingWorkStreaks,
      summary: summary,
      warnings: summary.warnings
    };
  }

  var api = {
    WD_LABELS: WD_LABELS,
    SHIFT_CODES: SHIFT_CODES,
    DEFAULT_SHIFT_CONFIG: DEFAULT_SHIFT_CONFIG,
    daysInMonth: daysInMonth,
    formatYmd: formatYmd,
    parseYmd: parseYmd,
    normHm: normHm,
    weekdayOfYmd: weekdayOfYmd,
    normalizeWeekdayList: normalizeWeekdayList,
    normalizeShiftConfig: normalizeShiftConfig,
    matchesHolidayPeriod: matchesHolidayPeriod,
    getDayRule: getDayRule,
    isWorkingCode: isWorkingCode,
    summarizeShiftPlan: summarizeShiftPlan,
    generateMonthlyShift: generateMonthlyShift
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PassionMapShiftEngine = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
