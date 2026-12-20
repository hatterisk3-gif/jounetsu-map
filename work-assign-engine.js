/**
 * 自動作業予定生成エンジン（work-assign-engine.js）
 * - シフト・有給・定休・特別休業から当日の出勤メンバーと1時間単位の稼働枠を解決
 * - 標準 08:00〜17:00（12:00〜13:00 休憩）、スタッフ個別時間（09:00〜15:00 等）対応
 * - 作業内容・予定日・期限から優先順位付けして1時間コマに自動割振
 * - 時間帯別人数不足アラート、期限超過リスク検知、7日間予測
 */
(function (root) {
  'use strict';

  function getShiftEng() {
    if (root && root.PassionMapShiftEngine) return root.PassionMapShiftEngine;
    if (typeof require === 'function') {
      try {
        return require('./shift-generator.js');
      } catch (e) {}
    }
    return null;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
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

  function addDaysYmd(ymd, n) {
    var p = parseYmd(ymd);
    if (!p) return '';
    var dt = new Date(Date.UTC(p.year, p.month - 1, p.day + (parseInt(n, 10) || 0)));
    return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }

  function weekdayOfYmd(ymd) {
    var p = parseYmd(ymd);
    if (!p) return -1;
    return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  }

  function hmToMin(hm) {
    var m = String(hm == null ? '' : hm).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    var h = parseInt(m[1], 10);
    var mi = parseInt(m[2], 10);
    if (isNaN(h) || isNaN(mi) || h < 0 || h > 24 || mi < 0 || mi > 59) return null;
    if (h === 24 && mi > 0) return null;
    return h * 60 + mi;
  }

  function normHm(v) {
    var min = hmToMin(v);
    if (min == null) return null;
    return pad2(Math.floor(min / 60)) + ':' + pad2(min % 60);
  }

  function normalizeConfig(raw) {
    var eng = getShiftEng();
    if (eng && typeof eng.normalizeShiftConfig === 'function') {
      return eng.normalizeShiftConfig(raw);
    }
    var src = (raw && typeof raw === 'object') ? raw : {};
    return Object.assign({
      minWorkingStaffNormal: 2,
      defaultWorkStart: '08:00',
      defaultWorkEnd: '17:00',
      defaultBreakStart: '12:00',
      defaultBreakEnd: '13:00',
      defaultTaskMinutes: 120,
      staffRules: {}
    }, src);
  }

  function resolveStaffHours(member, rawConfig, dayOverride) {
    var cfg = normalizeConfig(rawConfig);
    var uid = member && member.userId ? String(member.userId) : '';
    var sRule = (uid && cfg.staffRules && cfg.staffRules[uid]) || {};
    var ov = (dayOverride && typeof dayOverride === 'object') ? dayOverride : {};

    var start = normHm(ov.start || ov.workStart) || normHm(sRule.workStart) || normHm(cfg.defaultWorkStart) || '08:00';
    var end = normHm(ov.end || ov.workEnd) || normHm(sRule.workEnd) || normHm(cfg.defaultWorkEnd) || '17:00';
    var noBreak = (ov.noBreak !== undefined) ? !!ov.noBreak : !!sRule.noBreak;

    var startMin = hmToMin(start);
    var endMin = hmToMin(end);
    if (startMin == null) startMin = 8 * 60;
    if (endMin == null || endMin <= startMin) endMin = Math.max(startMin + 60, 17 * 60);

    var brStartMin = hmToMin(cfg.defaultBreakStart || '12:00');
    var brEndMin = hmToMin(cfg.defaultBreakEnd || '13:00');
    if (brStartMin == null) brStartMin = 12 * 60;
    if (brEndMin == null) brEndMin = 13 * 60;

    var slots = [];
    for (var h = 0; h < 24; h++) {
      var hStart = h * 60;
      var hEnd = (h + 1) * 60;
      if (hStart < startMin || hEnd > endMin) continue;
      if (!noBreak && brEndMin > brStartMin) {
        if (hStart < brEndMin && hEnd > brStartMin) continue;
      }
      slots.push(h);
    }

    return {
      start: pad2(Math.floor(startMin / 60)) + ':' + pad2(startMin % 60),
      end: pad2(Math.floor(endMin / 60)) + ':' + pad2(endMin % 60),
      noBreak: noBreak,
      breakStart: cfg.defaultBreakStart || '12:00',
      breakEnd: cfg.defaultBreakEnd || '13:00',
      slots: slots
    };
  }

  function resolveStaffAvailability(dateYmd, member, ctx) {
    ctx = ctx || {};
    var cfg = normalizeConfig(ctx.config);
    var eng = getShiftEng();
    var uid = String((member && member.userId) || '').trim();
    var uname = String((member && member.userName) || '').trim();

    var sRule = (uid && cfg.staffRules && cfg.staffRules[uid]) || {};
    if (sRule.includeInShift === false) {
      return { available: false, code: 'excluded', reason: 'シフト対象外', fromShift: false };
    }

    // (a) 個別休暇チェック（shift_auto 由来でない明示的休暇・またはシフト反映済休暇）
    var leaves = Array.isArray(ctx.leaves) ? ctx.leaves : [];
    for (var li = 0; li < leaves.length; li++) {
      var lv = leaves[li];
      if (!lv || lv.date !== dateYmd) continue;
      var matchUser = (lv.userId && uid && String(lv.userId) === uid) ||
        (!lv.userId && lv.userName && uname && String(lv.userName) === uname) ||
        (lv.userName && uname && String(lv.userName) === uname);
      if (!matchUser) continue;
      if (lv.source === 'shift_auto') continue;
      return {
        available: false,
        code: lv.leaveType || 'leave',
        reason: lv.leaveType || '休み',
        fromShift: false
      };
    }

    // (b) 月間シフト表（shiftPlansByYm）がある場合はそちらを優先
    var ym = String(dateYmd || '').slice(0, 7);
    var shiftPlansByYm = ctx.shiftPlansByYm || {};
    var plan = shiftPlansByYm[ym];
    var cell = plan && plan.assignments && plan.assignments[uid] && plan.assignments[uid][dateYmd];
    if (cell && cell.code) {
      var codes = (eng && eng.SHIFT_CODES) || {};
      var meta = codes[cell.code] || {};
      var isWork = eng ? eng.isWorkingCode(cell.code) : (cell.code === 'work' || cell.code === 'duty');
      return {
        available: isWork,
        code: cell.code,
        reason: meta.label || cell.note || (isWork ? '出勤' : '休み'),
        fromShift: true
      };
    }

    // (c) シフト表未作成時：ルールと個人週定休から判定
    var dayRule = eng && typeof eng.getDayRule === 'function'
      ? eng.getDayRule(dateYmd, cfg)
      : { type: 'normal', label: '', minStaff: cfg.minWorkingStaffNormal };

    if (dayRule.type === 'farm_off' || dayRule.type === 'special_all_off' || dayRule.type === 'shipping_off_all') {
      return {
        available: false,
        code: dayRule.type === 'farm_off' ? 'farm_off' : 'shipping_off',
        reason: dayRule.label || '全体休み',
        fromShift: false
      };
    }
    if (dayRule.type === 'special_duty' || dayRule.type === 'shipping_off_duty') {
      return {
        available: false,
        code: 'shipping_off',
        reason: '出荷休み（シフト未作成）',
        fromShift: false
      };
    }

    var wd = weekdayOfYmd(dateYmd);
    var weeklyOff = Array.isArray(member && member.weeklyOffDays) ? member.weeklyOffDays : [];
    var exceptions = Array.isArray(member && member.workExceptions) ? member.workExceptions : [];
    if (wd >= 0 && weeklyOff.indexOf(wd) >= 0 && exceptions.indexOf(dateYmd) < 0) {
      return {
        available: false,
        code: 'weekly_off',
        reason: '毎週定休',
        fromShift: false
      };
    }

    return {
      available: true,
      code: 'work',
      reason: '出勤予定',
      fromShift: false
    };
  }

  function selectCandidateTasks(tasks, dateYmd, rawConfig, taskOverrides, lookaheadDays) {
    var cfg = normalizeConfig(rawConfig);
    var ovMap = (taskOverrides && typeof taskOverrides === 'object') ? taskOverrides : {};
    var lookahead = (lookaheadDays == null) ? 7 : Math.max(0, parseInt(lookaheadDays, 10) || 0);
    var lookaheadEnd = addDaysYmd(dateYmd, lookahead);
    var soonEnd = addDaysYmd(dateYmd, 3);
    var list = Array.isArray(tasks) ? tasks : [];
    var out = [];

    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (!t || !t.workName) continue;
      var tid = String(t.id || t.scheduleKey || ('t_' + i));
      var ov = ovMap[tid] || {};
      if (ov.skip) continue;

      var planned = String(t.plannedYmd || '').trim();
      var due = String(t.dueYmd || '').trim();

      var eligible = false;
      if (planned && planned <= dateYmd) eligible = true;
      else if (due && due <= lookaheadEnd) eligible = true;
      else if (!planned && !due) eligible = true;
      if (!eligible) continue;

      var priority = 4;
      var priorityLabel = '先行可';
      if (due && due < dateYmd) {
        priority = 0;
        priorityLabel = '期限切れ';
      } else if (due && due === dateYmd) {
        priority = 1;
        priorityLabel = '今日期限';
      } else if (planned && planned <= dateYmd) {
        priority = 2;
        priorityLabel = '予定日到来';
      } else if (due && due <= soonEnd) {
        priority = 3;
        priorityLabel = '期限間近';
      }

      var minutes = parseInt(ov.minutes, 10) || parseInt(t.estimatedMinutes, 10) || cfg.defaultTaskMinutes || 120;
      if (minutes < 15) minutes = 15;
      var people = parseInt(ov.people, 10) || parseInt(t.requiredStaff, 10) || 1;
      if (people < 1) people = 1;
      var personHours = Math.max(1, Math.ceil(minutes / 60));

      out.push({
        taskId: tid,
        workName: String(t.workName || ''),
        fieldName: String(t.fieldName || ''),
        cropName: String(t.cropName || ''),
        dept: String(t.dept || ''),
        plannedYmd: planned,
        dueYmd: due,
        minutes: minutes,
        people: people,
        personHours: personHours,
        priority: priority,
        priorityLabel: priorityLabel,
        notes: String(t.notes || ''),
        assignedUsers: Array.isArray(t.assignedUsers) ? t.assignedUsers.slice() : []
      });
    }

    out.sort(function (a, b) {
      if (a.priority !== b.priority) return a.priority - b.priority;
      var aDue = a.dueYmd || '9999-12-31';
      var bDue = b.dueYmd || '9999-12-31';
      if (aDue !== bDue) return aDue < bDue ? -1 : 1;
      var aPlan = a.plannedYmd || '9999-12-31';
      var bPlan = b.plannedYmd || '9999-12-31';
      if (aPlan !== bPlan) return aPlan < bPlan ? -1 : 1;
      return a.workName.localeCompare(b.workName);
    });

    return out;
  }

  function hasAssignedUser(task, member) {
    var list = task && Array.isArray(task.assignedUsers) ? task.assignedUsers : [];
    if (!list.length) return false;
    var uid = String(member.userId || '').trim();
    var uname = String(member.userName || '').trim();
    for (var i = 0; i < list.length; i++) {
      var v = String(list[i] || '').trim();
      if (v && (v === uid || v === uname)) return true;
    }
    return false;
  }

  function generateDayAssignment(opts) {
    opts = opts || {};
    var dateYmd = String(opts.dateYmd || '').trim();
    var staffAll = Array.isArray(opts.staff) ? opts.staff : [];
    var tasks = Array.isArray(opts.tasks) ? opts.tasks : [];
    var cfg = normalizeConfig(opts.config);
    var ctx = Object.assign({ config: cfg }, opts.ctx || {});
    var existingPlan = (opts.existingPlan && typeof opts.existingPlan === 'object') ? opts.existingPlan : {};
    var options = opts.options || {};
    var preserveLocked = options.preserveLocked !== false;

    var existingHours = existingPlan.staffHours || {};
    var existingSlots = existingPlan.slots || {};
    var taskOverrides = existingPlan.taskOverrides || {};

    var onDutyStaff = [];
    var staffHours = {};
    var slots = {};

    for (var si = 0; si < staffAll.length; si++) {
      var mem = staffAll[si];
      if (!mem || !mem.userId) continue;
      var av = resolveStaffAvailability(dateYmd, mem, ctx);
      if (!av.available) continue;
      var hrs = resolveStaffHours(mem, cfg, existingHours[mem.userId]);
      onDutyStaff.push(Object.assign({}, mem, { availability: av, hoursInfo: hrs }));
      staffHours[mem.userId] = {
        start: hrs.start,
        end: hrs.end,
        noBreak: hrs.noBreak,
        slots: hrs.slots.slice()
      };
      slots[mem.userId] = {};
    }

    // 手動ロック済みコマを先にコピーし、消費済み人時を集計
    var lockedTaskHours = {};
    if (preserveLocked) {
      for (var li = 0; li < onDutyStaff.length; li++) {
        var uidL = onDutyStaff[li].userId;
        var allowedSet = {};
        staffHours[uidL].slots.forEach(function (h) { allowedSet[pad2(h)] = true; });
        var oldRow = existingSlots[uidL] || {};
        Object.keys(oldRow).forEach(function (hk) {
          var hkPad = pad2(parseInt(hk, 10));
          if (!allowedSet[hkPad]) return;
          var cell = oldRow[hk];
          if (!cell || !(cell.locked || cell.source === 'manual')) return;
          slots[uidL][hkPad] = {
            taskId: cell.taskId || '',
            title: String(cell.title || ''),
            field: String(cell.field || ''),
            crop: String(cell.crop || ''),
            detail: String(cell.detail || ''),
            locked: true,
            source: 'manual'
          };
          if (cell.taskId) {
            lockedTaskHours[cell.taskId] = (lockedTaskHours[cell.taskId] || 0) + 1;
          }
        });
      }
    }

    var candidates = selectCandidateTasks(tasks, dateYmd, cfg, taskOverrides, 7);
    var unassigned = [];

    function getFreeHoursForMember(uid) {
      var allowed = staffHours[uid].slots || [];
      var row = slots[uid] || {};
      var free = [];
      for (var i = 0; i < allowed.length; i++) {
        var hk = pad2(allowed[i]);
        if (!row[hk]) free.push(allowed[i]);
      }
      return free;
    }

    for (var ti = 0; ti < candidates.length; ti++) {
      var task = candidates[ti];
      var remaining = Math.max(0, task.personHours - (lockedTaskHours[task.taskId] || 0));
      if (remaining <= 0) continue;

      var staffCands = [];
      for (var sIdx = 0; sIdx < onDutyStaff.length; sIdx++) {
        var sm = onDutyStaff[sIdx];
        var freeList = getFreeHoursForMember(sm.userId);
        if (!freeList.length) continue;
        var isAssigned = hasAssignedUser(task, sm) ? 1 : 0;
        var sameDept = (task.dept && sm.dept && String(task.dept) === String(sm.dept)) ? 1 : 0;
        staffCands.push({
          member: sm,
          free: freeList,
          isAssigned: isAssigned,
          sameDept: sameDept,
          idx: sIdx
        });
      }

      staffCands.sort(function (a, b) {
        if (a.isAssigned !== b.isAssigned) return b.isAssigned - a.isAssigned;
        if (a.sameDept !== b.sameDept) return b.sameDept - a.sameDept;
        if (a.free.length !== b.free.length) return b.free.length - a.free.length;
        return a.idx - b.idx;
      });

      var chosen = staffCands.slice(0, Math.max(1, task.people));
      if (chosen.length) {
        var perPerson = Math.ceil(remaining / chosen.length);
        for (var ci = 0; ci < chosen.length && remaining > 0; ci++) {
          var ch = chosen[ci];
          var take = Math.min(perPerson, remaining, ch.free.length);
          for (var fi = 0; fi < take; fi++) {
            var hNum = ch.free[fi];
            slots[ch.member.userId][pad2(hNum)] = {
              taskId: task.taskId,
              title: task.workName,
              field: task.fieldName,
              crop: task.cropName,
              detail: task.notes || '',
              locked: false,
              source: 'auto'
            };
            remaining--;
          }
        }
      }

      // chosen内で取り切れず、他の人員に空きがあれば追加配分
      if (remaining > 0) {
        for (var rIdx = 0; rIdx < staffCands.length && remaining > 0; rIdx++) {
          var extraFree = getFreeHoursForMember(staffCands[rIdx].member.userId);
          for (var ei = 0; ei < extraFree.length && remaining > 0; ei++) {
            slots[staffCands[rIdx].member.userId][pad2(extraFree[ei])] = {
              taskId: task.taskId,
              title: task.workName,
              field: task.fieldName,
              crop: task.cropName,
              detail: task.notes || '',
              locked: false,
              source: 'auto'
            };
            remaining--;
          }
        }
      }

      if (remaining > 0) {
        unassigned.push({
          taskId: task.taskId,
          title: task.workName,
          field: task.fieldName,
          priority: task.priority,
          priorityLabel: task.priorityLabel,
          remainingHours: remaining,
          reason: '担当可能な空き時間が不足'
        });
      }
    }

    return {
      date: dateYmd,
      status: 'draft',
      generatedAt: new Date().toISOString(),
      staffHours: staffHours,
      slots: slots,
      unassigned: unassigned,
      taskOverrides: Object.assign({}, taskOverrides)
    };
  }

  function normalizeTextKey(s) {
    return String(s == null ? '' : s)
      .trim()
      .toLowerCase()
      .replace(/[\u30a1-\u30f6]/g, function (ch) {
        return String.fromCharCode(ch.charCodeAt(0) - 0x60);
      })
      .replace(/[ー－\-_\s　]/g, '');
  }

  var SD_SHIPPING_KW_RE = /出荷|荷造|袋詰|梱包|ラベル|積込|納品|配送|集荷|選別|調整|パッキング/;
  var SD_HARVEST_KW_RE = /収穫/;

  function resolveDayDeadlines(dateYmd, rawDeadlines) {
    var list = Array.isArray(rawDeadlines) ? rawDeadlines : [];
    var wd = weekdayOfYmd(dateYmd);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (!d || d.enabled === false) continue;
      var dows = Array.isArray(d.daysOfWeek) ? d.daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
      if (wd >= 0 && dows.indexOf(wd) < 0) continue;
      var dm = hmToMin(d.deadlineTime || '14:00');
      if (dm == null) dm = 14 * 60;
      var prep = Math.max(0, Math.min(360, parseInt(d.prepMinutes, 10) || 0));
      var prepStart = Math.max(0, dm - prep);
      var cropName = String(d.cropName || '').trim();
      var destination = String(d.destination || '').trim();
      out.push({
        id: String(d.id || ('sd_' + i)),
        cropName: cropName,
        destination: destination,
        deadlineTime: pad2(Math.floor(dm / 60)) + ':' + pad2(dm % 60),
        deadlineMins: dm,
        prepMinutes: prep,
        prepStartMins: prepStart,
        prepStartTime: pad2(Math.floor(prepStart / 60)) + ':' + pad2(prepStart % 60),
        color: String(d.color || '#e65100'),
        note: String(d.note || ''),
        displayLabel: (cropName || destination) ? ((cropName || '全作物') + ' → ' + (destination || '全出荷先')) : '出荷締切',
        shortLabel: (cropName && destination) ? (cropName + '→' + destination) : (cropName || destination || '出荷締切')
      });
    }
    out.sort(function (a, b) { return a.deadlineMins - b.deadlineMins; });
    return out;
  }

  function cellMatchesDeadline(cell, dl) {
    if (!cell || !dl) return false;
    var rawAll = [cell.title, cell.crop, cell.field, cell.detail].join(' ');
    if (!rawAll.trim()) return false;
    var normAll = normalizeTextKey(rawAll);
    var normCrop = normalizeTextKey(cell.crop || '');
    var itemCropKey = normalizeTextKey(dl.cropName);
    var itemDestKey = normalizeTextKey(dl.destination);
    var isShipKw = SD_SHIPPING_KW_RE.test(rawAll);
    var isHarvestKw = SD_HARVEST_KW_RE.test(rawAll);
    var destMatch = Boolean(itemDestKey && normAll.indexOf(itemDestKey) >= 0);
    if (itemCropKey) {
      var cropMatch = (normCrop && (normCrop.indexOf(itemCropKey) >= 0 || itemCropKey.indexOf(normCrop) >= 0)) ||
        normAll.indexOf(itemCropKey) >= 0;
      if (!cropMatch) return false;
      return isShipKw || isHarvestKw || destMatch;
    }
    if (itemDestKey && destMatch) return true;
    return isShipKw;
  }

  function analyzeDayPlan(opts) {
    opts = opts || {};
    var dateYmd = String(opts.dateYmd || '').trim();
    var staffAll = Array.isArray(opts.staff) ? opts.staff : [];
    var plan = (opts.plan && typeof opts.plan === 'object') ? opts.plan : {};
    var tasks = Array.isArray(opts.tasks) ? opts.tasks : [];
    var cfg = normalizeConfig(opts.config);
    var ctx = Object.assign({ config: cfg }, opts.ctx || {});
    var eng = getShiftEng();

    var dayRule = (eng && typeof eng.getDayRule === 'function')
      ? eng.getDayRule(dateYmd, cfg)
      : { type: 'normal', label: '', minStaff: cfg.minWorkingStaffNormal };
    var minStaff = dayRule.minStaff || 0;

    var onDuty = [];
    var staffHoursMap = {};
    var capacityHours = 0;
    var minStartH = 24;
    var maxEndH = 0;

    for (var si = 0; si < staffAll.length; si++) {
      var mem = staffAll[si];
      if (!mem || !mem.userId) continue;
      var av = resolveStaffAvailability(dateYmd, mem, ctx);
      if (!av.available) continue;
      var hrs = resolveStaffHours(mem, cfg, (plan.staffHours && plan.staffHours[mem.userId]));
      onDuty.push(mem);
      staffHoursMap[mem.userId] = hrs;
      capacityHours += hrs.slots.length;
      var sH = Math.floor((hmToMin(hrs.start) || 480) / 60);
      var eMin = hmToMin(hrs.end) || 1020;
      var eH = Math.ceil(eMin / 60);
      if (sH < minStartH) minStartH = sH;
      if (eH > maxEndH) maxEndH = eH;
    }

    if (!onDuty.length || minStartH >= maxEndH) {
      minStartH = Math.floor((hmToMin(cfg.defaultWorkStart) || 480) / 60);
      maxEndH = Math.ceil((hmToMin(cfg.defaultWorkEnd) || 1020) / 60);
      if (minStartH >= maxEndH) { minStartH = 8; maxEndH = 17; }
    }

    var slotsObj = plan.slots || {};
    var hours = [];
    var alerts = [];
    var brStartH = Math.floor((hmToMin(cfg.defaultBreakStart || '12:00') || 720) / 60);
    var brEndH = Math.ceil((hmToMin(cfg.defaultBreakEnd || '13:00') || 780) / 60);

    for (var h = minStartH; h < maxEndH; h++) {
      var available = 0;
      var assigned = 0;
      var hk = pad2(h);
      for (var i = 0; i < onDuty.length; i++) {
        var uid = onDuty[i].userId;
        var hrsInfo = staffHoursMap[uid];
        if (hrsInfo.slots.indexOf(h) >= 0) {
          available++;
          if (slotsObj[uid] && slotsObj[uid][hk]) assigned++;
        }
      }
      var isBreakWindow = (h >= brStartH && h < brEndH && available === 0);
      var isShort = !isBreakWindow && minStaff > 0 && available < minStaff;
      hours.push({
        h: h,
        available: available,
        assigned: assigned,
        minStaff: isBreakWindow ? 0 : minStaff,
        isBreakWindow: isBreakWindow,
        isShort: isShort
      });
      if (isShort) {
        alerts.push({
          level: 'danger',
          text: pad2(h) + ':00台 出勤 ' + available + '人 / 必要 ' + minStaff + '人'
        });
      }
    }

    var candidates = selectCandidateTasks(tasks, dateYmd, cfg, plan.taskOverrides || {}, 7);
    var demandHours = 0;
    var urgentDemandHours = 0;
    for (var ti = 0; ti < candidates.length; ti++) {
      demandHours += candidates[ti].personHours;
      if (candidates[ti].priority <= 1) urgentDemandHours += candidates[ti].personHours;
    }

    if (urgentDemandHours > capacityHours) {
      alerts.push({
        level: 'danger',
        text: '期限切れ・今日期限の作業が ' + urgentDemandHours + '人時あり、稼働能力（' + capacityHours + '人時）を超えています'
      });
    } else if (capacityHours > 0 && demandHours > capacityHours * 0.9) {
      alerts.push({
        level: 'warn',
        text: '稼働負荷が高い状態です（必要 ' + demandHours + '人時 / 稼働能力 ' + capacityHours + '人時）'
      });
    }

    var unassigned = Array.isArray(plan.unassigned) ? plan.unassigned : [];
    for (var ui = 0; ui < unassigned.length; ui++) {
      var u = unassigned[ui];
      if (!u || !u.remainingHours) continue;
      if (u.priority <= 1) {
        alerts.push({
          level: 'danger',
          text: '「' + u.title + '」（' + (u.priorityLabel || '緊急') + '）が残り ' + u.remainingHours + '時間 割り当てられません'
        });
      } else if (u.priority <= 3) {
        alerts.push({
          level: 'warn',
          text: '「' + u.title + '」（' + (u.priorityLabel || '予定') + '）が残り ' + u.remainingHours + '時間 未割当です'
        });
      }
    }

    var dayDeadlines = resolveDayDeadlines(dateYmd, opts.shippingDeadlines);
    var overrunCells = {};
    var deadlineSummaries = [];
    for (var dli = 0; dli < dayDeadlines.length; dli++) {
      var dl = dayDeadlines[dli];
      var beforeCount = 0;
      var overCount = 0;
      var assignedStaff = [];
      for (var oi = 0; oi < onDuty.length; oi++) {
        var oMem = onDuty[oi];
        var oUid = oMem.userId;
        var rowSlots = slotsObj[oUid] || {};
        var slotKeys = Object.keys(rowSlots);
        for (var ski = 0; ski < slotKeys.length; ski++) {
          var hkStr = slotKeys[ski];
          var hNum = parseInt(hkStr, 10);
          var cell = rowSlots[hkStr];
          if (!cell || !cellMatchesDeadline(cell, dl)) continue;
          var cellStart = hNum * 60;
          var cellEnd = (hNum + 1) * 60;
          if (cellEnd > dl.deadlineMins) {
            overCount++;
            var cellKey = oUid + ':' + pad2(hNum);
            if (!overrunCells[cellKey]) overrunCells[cellKey] = [];
            overrunCells[cellKey].push(dl);
            alerts.push({
              level: 'danger',
              text: '🚚 締切超過: ' + (oMem.userName || oUid) + ' ' + pad2(hNum) + ':00〜' + pad2(hNum + 1) + ':00「' + (cell.title || '作業') + '」は「' + dl.shortLabel + '」締切(' + dl.deadlineTime + ')を超過しています'
            });
          } else {
            beforeCount++;
            if (assignedStaff.indexOf(oMem.userName || oUid) < 0) {
              assignedStaff.push(oMem.userName || oUid);
            }
          }
          if (cellStart < dl.deadlineMins && cellEnd <= dl.deadlineMins) {
            // 締切前に割り当て済み
          }
        }
      }
      if (beforeCount === 0) {
        alerts.push({
          level: 'warn',
          text: '🚚 未割当: 本日 ' + dl.deadlineTime + ' 締切「' + dl.displayLabel + '」の準備・出荷枠が締切前にまだありません'
        });
      }
      deadlineSummaries.push(Object.assign({}, dl, {
        assignedCount: beforeCount,
        overrunCount: overCount,
        assignedSummary: assignedStaff.length ? (assignedStaff.slice(0, 2).join('・') + (assignedStaff.length > 2 ? ' 他' : '') + ' (' + beforeCount + 'h)') : '未割当'
      }));
    }

    return {
      hours: hours,
      alerts: alerts,
      onDutyCount: onDuty.length,
      minStaff: minStaff,
      capacityHours: capacityHours,
      demandHours: demandHours,
      dayRule: dayRule,
      shippingDeadlines: deadlineSummaries,
      overrunCells: overrunCells
    };
  }

  function forecastRange(opts) {
    opts = opts || {};
    var fromYmd = String(opts.fromYmd || '').trim();
    var days = Math.max(1, parseInt(opts.days, 10) || 7);
    var staffAll = Array.isArray(opts.staff) ? opts.staff : [];
    var tasks = Array.isArray(opts.tasks) ? opts.tasks : [];
    var cfg = normalizeConfig(opts.config);
    var ctx = Object.assign({ config: cfg }, opts.ctx || {});
    var eng = getShiftEng();

    var out = [];
    for (var d = 0; d < days; d++) {
      var dt = addDaysYmd(fromYmd, d);
      if (!dt) continue;
      var dayRule = (eng && typeof eng.getDayRule === 'function')
        ? eng.getDayRule(dt, cfg)
        : { type: 'normal', label: '', minStaff: cfg.minWorkingStaffNormal };
      var minStaff = dayRule.minStaff || 0;

      var availableCount = 0;
      var capacityHours = 0;
      for (var si = 0; si < staffAll.length; si++) {
        var mem = staffAll[si];
        if (!mem || !mem.userId) continue;
        var av = resolveStaffAvailability(dt, mem, ctx);
        if (!av.available) continue;
        availableCount++;
        capacityHours += resolveStaffHours(mem, cfg, null).slots.length;
      }

      var demandHours = 0;
      for (var ti = 0; ti < tasks.length; ti++) {
        var t = tasks[ti];
        if (!t || !t.workName) continue;
        var due = String(t.dueYmd || '').trim();
        var isMatch = (due === dt) || (d === 0 && due && due < dt);
        if (!isMatch) continue;
        var mins = parseInt(t.estimatedMinutes, 10) || cfg.defaultTaskMinutes || 120;
        demandHours += Math.max(1, Math.ceil(mins / 60));
      }

      var reasons = [];
      var status = 'ok';
      if (minStaff > 0 && availableCount < minStaff) {
        status = 'short';
        reasons.push('出勤 ' + availableCount + '人 < 必要 ' + minStaff + '人');
      }
      if (demandHours > capacityHours) {
        status = 'short';
        reasons.push('必要 ' + demandHours + 'h > 能力 ' + capacityHours + 'h');
      } else if (status === 'ok' && capacityHours > 0 && demandHours > capacityHours * 0.8) {
        status = 'warn';
        reasons.push('稼働率80%超');
      }

      out.push({
        date: dt,
        weekday: weekdayOfYmd(dt),
        availableCount: availableCount,
        minStaff: minStaff,
        capacityHours: capacityHours,
        demandHours: demandHours,
        dayRule: dayRule,
        status: status,
        reasons: reasons
      });
    }
    return out;
  }

  var api = {
    addDaysYmd: addDaysYmd,
    weekdayOfYmd: weekdayOfYmd,
    hmToMin: hmToMin,
    normHm: normHm,
    resolveStaffHours: resolveStaffHours,
    resolveStaffAvailability: resolveStaffAvailability,
    selectCandidateTasks: selectCandidateTasks,
    generateDayAssignment: generateDayAssignment,
    analyzeDayPlan: analyzeDayPlan,
    forecastRange: forecastRange
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PassionMapWorkAssignEngine = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
