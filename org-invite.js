(function (global) {
  'use strict';

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizeRawRole(rawRole, uiRole) {
    var low = String(rawRole || '').trim().toLowerCase();
    if (low === 'developer' || low === 'owner' || low === 'admin' || low === 'worker') {
      return low;
    }
    var r = String(uiRole || rawRole || '').trim();
    if (r === '開発者') return 'developer';
    if (r === '経営者') return 'owner';
    if (r === '管理者' || r.indexOf('管理') >= 0) return 'admin';
    return 'worker';
  }

  var ALL_ROLE_OPTIONS = [
    { raw: 'worker', label: '作業者', rank: 0 },
    { raw: 'admin', label: '管理者', rank: 1 },
    { raw: 'owner', label: '経営者', rank: 2 },
    { raw: 'developer', label: '開発者', rank: 3 }
  ];

  function getRoleRank(rawRole, uiRole) {
    var r = normalizeRawRole(rawRole, uiRole);
    if (r === 'developer') return 3;
    if (r === 'owner') return 2;
    if (r === 'admin') return 1;
    return 0;
  }

  function getCallerRoleRank() {
    var raw = '';
    var ui = '';
    try {
      raw = localStorage.getItem('passionMapUserRawRole') || '';
      ui = localStorage.getItem('passionMapUserRole') || '';
    } catch (e) {}
    return getRoleRank(raw, ui);
  }

  function getAssignableRoleOptions(maxRank) {
    var limit = (typeof maxRank === 'number' && isFinite(maxRank)) ? maxRank : getCallerRoleRank();
    return ALL_ROLE_OPTIONS.filter(function (opt) { return opt.rank <= limit; });
  }

  function buildRoleSelectOptionsHtml(maxRank, selectedValue) {
    var opts = getAssignableRoleOptions(maxRank);
    var sel = String(selectedValue || 'worker');
    if (!opts.some(function (o) { return o.raw === sel; })) sel = opts.length ? opts[0].raw : 'worker';
    return opts.map(function (o) {
      return '<option value="' + escHtml(o.raw) + '"' + (o.raw === sel ? ' selected' : '') + '>権限: ' + escHtml(o.label) + '</option>';
    }).join('');
  }

  function isAdminEligible() {
    return getCallerRoleRank() >= 1;
  }

  function getCurrentOrgSlugOrUuid() {
    try {
      var uuid = String(localStorage.getItem('passionMapOrgUuid') || '').trim();
      if (uuid) return uuid;
    } catch (e) {}
    if (global.PassionMapOrg && typeof global.PassionMapOrg.getCurrentOrgSlug === 'function') {
      return String(global.PassionMapOrg.getCurrentOrgSlug() || '').trim() || 'default';
    }
    try {
      return String(localStorage.getItem('passionMapOrgId') || localStorage.getItem('pMapAdminOrgId') || 'default').trim() || 'default';
    } catch (e2) {
      return 'default';
    }
  }

  function getCurrentOrgName() {
    try {
      return String(localStorage.getItem('passionMapOrgName') || '').trim();
    } catch (e) {
      return '';
    }
  }

  function buildInviteUrl(code) {
    var cleanCode = String(code || '').trim().toUpperCase();
    var u = new URL('invite.html', global.location.href);
    u.search = '';
    u.hash = '';
    if (cleanCode) u.searchParams.set('code', cleanCode);
    return u.toString();
  }

  function buildShareText(opts) {
    var o = opts || {};
    var orgName = String(o.orgName || getCurrentOrgName() || '情熱MAP').trim();
    var code = String(o.code || '').trim().toUpperCase();
    var roleLabel = String(o.roleLabel || '').trim();
    var url = String(o.url || buildInviteUrl(code)).trim();
    var lines = [
      '【情熱MAP 招待リンク】',
      '「' + orgName + '」への招待です。',
      '下の専用ページから登録できます（組織コードの入力は不要です）。'
    ];
    if (roleLabel) lines.push('権限: ' + roleLabel);
    if (code) lines.push('招待コード: ' + code);
    lines.push(url);
    return lines.join('\n');
  }

  async function copyText(text) {
    var str = String(text == null ? '' : text);
    if (global.navigator && global.navigator.clipboard && typeof global.navigator.clipboard.writeText === 'function') {
      try {
        await global.navigator.clipboard.writeText(str);
        return true;
      } catch (e) {}
    }
    try {
      var ta = document.createElement('textarea');
      ta.value = str;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e2) {
      return false;
    }
  }

  async function shareInvite(opts) {
    var o = opts || {};
    var code = String(o.code || '').trim().toUpperCase();
    var orgName = String(o.orgName || getCurrentOrgName() || '情熱MAP').trim();
    var roleLabel = String(o.roleLabel || '').trim();
    var url = buildInviteUrl(code);
    var text = buildShareText({ orgName: orgName, code: code, roleLabel: roleLabel, url: url });
    if (global.navigator && typeof global.navigator.share === 'function') {
      try {
        await global.navigator.share({
          title: '情熱MAP 招待（' + orgName + '）',
          text: text,
          url: url
        });
        return { shared: true, copied: false, url: url, text: text };
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return { shared: false, cancelled: true, url: url, text: text };
        }
      }
    }
    var copied = await copyText(text);
    return { shared: false, copied: copied, url: url, text: text };
  }

  function openLineShare(opts) {
    var o = opts || {};
    var code = String(o.code || '').trim().toUpperCase();
    var orgName = String(o.orgName || getCurrentOrgName() || '情熱MAP').trim();
    var roleLabel = String(o.roleLabel || '').trim();
    var url = buildInviteUrl(code);
    var text = buildShareText({ orgName: orgName, code: code, roleLabel: roleLabel, url: url });
    var lineUrl = 'https://line.me/R/share?text=' + encodeURIComponent(text);
    global.open(lineUrl, '_blank', 'noopener,noreferrer');
    return { url: url, text: text, lineUrl: lineUrl };
  }

  function getAuthCreds() {
    var adminUserId = '';
    var adminPassword = '';
    try {
      adminUserId = localStorage.getItem('passionMapUserId') || localStorage.getItem('pMapAdminId') || '';
      adminPassword = localStorage.getItem('passionMapUserPw') || localStorage.getItem('pMapAdminPw') || '';
    } catch (e) {}
    return {
      orgId: getCurrentOrgSlugOrUuid(),
      adminUserId: adminUserId,
      adminPassword: adminPassword
    };
  }

  function ensureInviteStyles() {
    if (document.getElementById('pmOrgInviteStyle')) return;
    var st = document.createElement('style');
    st.id = 'pmOrgInviteStyle';
    st.textContent =
      '.pm-inv-panel{font-size:13px;line-height:1.45;color:#263238;}' +
      '.pm-inv-panel.is-dark{color:#e6f2e8;}' +
      '.pm-inv-card{background:#fafafa;border:1px solid #e0e0e0;border-radius:10px;padding:10px;margin-bottom:10px;}' +
      '.pm-inv-panel.is-dark .pm-inv-card{background:#18241d;border-color:#2e4537;}' +
      '.pm-inv-note{font-size:11px;color:#607d8b;margin:0 0 8px;}' +
      '.pm-inv-panel.is-dark .pm-inv-note{color:#9eb5a6;}' +
      '.pm-inv-grid2{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;}' +
      '.pm-inv-grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-bottom:8px;}' +
      '.pm-inv-input,.pm-inv-select{width:100%;box-sizing:border-box;padding:7px 8px;border:1px solid #cfd8dc;border-radius:6px;font-size:12px;background:#fff;color:#222;}' +
      '.pm-inv-panel.is-dark .pm-inv-input,.pm-inv-panel.is-dark .pm-inv-select{background:#0f1712;border-color:#35503f;color:#eef6f0;}' +
      '.pm-inv-btn{border:none;border-radius:6px;padding:8px 10px;font-size:12px;font-weight:bold;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;}' +
      '.pm-inv-btn:disabled{opacity:0.55;cursor:not-allowed;}' +
      '.pm-inv-btn-create{width:100%;background:#2e7d32;color:#fff;padding:10px;font-size:13px;}' +
      '.pm-inv-btn-share{background:#1565c0;color:#fff;}' +
      '.pm-inv-btn-line{background:#06c755;color:#fff;}' +
      '.pm-inv-btn-copy{background:#0288d1;color:#fff;}' +
      '.pm-inv-btn-revoke{background:#e53935;color:#fff;}' +
      '.pm-inv-created{background:#e8f5e9;border:1px solid #66bb6a;border-radius:10px;padding:10px;margin-bottom:10px;}' +
      '.pm-inv-panel.is-dark .pm-inv-created{background:#16301f;border-color:#4caf50;}' +
      '.pm-inv-created-url{font-size:11px;word-break:break-all;background:rgba(255,255,255,0.75);padding:5px 7px;border-radius:5px;border:1px solid #c8e6c9;margin:6px 0;color:#1b5e20;}' +
      '.pm-inv-panel.is-dark .pm-inv-created-url{background:#0f1712;border-color:#2f5437;color:#b7f0bd;}' +
      '.pm-inv-actions{display:flex;gap:5px;flex-wrap:wrap;}' +
      '.pm-inv-msg{font-size:12px;font-weight:bold;margin-top:6px;min-height:0;word-break:break-word;}' +
      '.pm-inv-msg.is-ok{color:#2e7d32;}' +
      '.pm-inv-panel.is-dark .pm-inv-msg.is-ok{color:#81e68b;}' +
      '.pm-inv-msg.is-err{color:#c62828;}' +
      '.pm-inv-panel.is-dark .pm-inv-msg.is-err{color:#ff9c99;}' +
      '.pm-inv-list{max-height:240px;overflow-y:auto;}' +
      '.pm-inv-item{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:8px 4px;border-bottom:1px solid #eceff1;font-size:12px;flex-wrap:wrap;}' +
      '.pm-inv-panel.is-dark .pm-inv-item{border-bottom-color:#2a3d31;}' +
      '.pm-inv-item:last-child{border-bottom:none;}' +
      '.pm-inv-code{font-family:monospace;font-weight:bold;font-size:13px;background:#fff;padding:1px 6px;border:1px solid #cfd8dc;border-radius:4px;color:#222;}' +
      '.pm-inv-panel.is-dark .pm-inv-code{background:#0f1712;border-color:#3d5c48;color:#fff;}' +
      '.pm-inv-badge{display:inline-block;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:bold;}' +
      '.pm-inv-badge.is-on{background:#e8f5e9;color:#2e7d32;}' +
      '.pm-inv-badge.is-off{background:#ffebee;color:#c62828;}' +
      '.pm-inv-meta{font-size:11px;color:#607d8b;margin-top:3px;}' +
      '.pm-inv-panel.is-dark .pm-inv-meta{color:#9eb5a6;}';
    document.head.appendChild(st);
  }

  function mountMyPageInvitePanel(containerEl, opts) {
    if (!containerEl) return;
    ensureInviteStyles();
    var o = opts || {};
    var isDark = o.theme === 'dark';
    var onToast = typeof o.onToast === 'function' ? o.onToast : null;
    var effectiveRank = getCallerRoleRank();
    var orgName = getCurrentOrgName();
    var orgKey = getCurrentOrgSlugOrUuid();

    containerEl.setAttribute('data-pm-inv-org', orgKey);
    containerEl.innerHTML =
      '<div class="pm-inv-panel' + (isDark ? ' is-dark' : '') + '">' +
        '<div class="pm-inv-card">' +
          '<p class="pm-inv-note">共有リンクを開けば、組織コードの入力なしで専用ページからアカウント登録できます。</p>' +
          '<div class="pm-inv-grid2">' +
            '<select class="pm-inv-select" data-inv-role-sel>' +
              buildRoleSelectOptionsHtml(effectiveRank, 'worker') +
            '</select>' +
            '<select class="pm-inv-select" data-inv-loc-sel>' +
              '<option value="">初期拠点: 指定なし</option>' +
            '</select>' +
          '</div>' +
          '<div class="pm-inv-grid3">' +
            '<input type="text" class="pm-inv-input" data-inv-label placeholder="メモ(任意)" maxlength="60">' +
            '<input type="number" class="pm-inv-input" data-inv-max min="1" placeholder="上限人数">' +
            '<input type="number" class="pm-inv-input" data-inv-days min="1" max="365" value="30" placeholder="有効日数">' +
          '</div>' +
          '<button type="button" class="pm-inv-btn pm-inv-btn-create" data-inv-create-btn>🎫 招待コードを発行する</button>' +
          '<div class="pm-inv-msg" data-inv-msg></div>' +
        '</div>' +
        '<div class="pm-inv-created" data-inv-created-box style="display:none;"></div>' +
        '<div class="pm-inv-card">' +
          '<div style="font-size:12px;font-weight:bold;margin-bottom:6px;">発行済みの招待コード</div>' +
          '<div class="pm-inv-list" data-inv-list><div style="text-align:center;opacity:0.7;padding:8px;">読み込み中...</div></div>' +
        '</div>' +
      '</div>';

    var roleSel = containerEl.querySelector('[data-inv-role-sel]');
    var locSel = containerEl.querySelector('[data-inv-loc-sel]');
    var labelInp = containerEl.querySelector('[data-inv-label]');
    var maxInp = containerEl.querySelector('[data-inv-max]');
    var daysInp = containerEl.querySelector('[data-inv-days]');
    var createBtn = containerEl.querySelector('[data-inv-create-btn]');
    var msgEl = containerEl.querySelector('[data-inv-msg]');
    var createdBox = containerEl.querySelector('[data-inv-created-box]');
    var listEl = containerEl.querySelector('[data-inv-list]');

    function setMsg(text, ok) {
      if (msgEl) {
        msgEl.textContent = text || '';
        msgEl.className = 'pm-inv-msg' + (text ? (ok ? ' is-ok' : ' is-err') : '');
      }
      if (onToast && text) onToast(text, !ok);
    }

    function showCreatedCard(inv) {
      if (!createdBox || !inv || !inv.code) return;
      var url = buildInviteUrl(inv.code);
      var roleLabel = inv.roleLabel || inv.role || '作業者';
      createdBox.style.display = 'block';
      createdBox.innerHTML =
        '<div style="font-weight:bold;font-size:12px;">✅ 招待コードを発行しました: <span class="pm-inv-code">' + escHtml(inv.code) + '</span></div>' +
        '<div class="pm-inv-created-url">' + escHtml(url) + '</div>' +
        '<div class="pm-inv-actions">' +
          '<button type="button" class="pm-inv-btn pm-inv-btn-share" data-inv-act="share" data-inv-code="' + escHtml(inv.code) + '" data-inv-role="' + escHtml(roleLabel) + '">📤 共有して送る</button>' +
          '<button type="button" class="pm-inv-btn pm-inv-btn-line" data-inv-act="line" data-inv-code="' + escHtml(inv.code) + '" data-inv-role="' + escHtml(roleLabel) + '">💬 LINEで送る</button>' +
          '<button type="button" class="pm-inv-btn pm-inv-btn-copy" data-inv-act="copy" data-inv-code="' + escHtml(inv.code) + '" data-inv-role="' + escHtml(roleLabel) + '">📋 コピー</button>' +
        '</div>';
    }

    async function loadList() {
      if (!listEl) return;
      try {
        var creds = getAuthCreds();
        var res = await global.callGAS('listOrgInvites', creds);
        if (!res || res.success === false) {
          listEl.innerHTML = '<div style="text-align:center;color:#e53935;font-size:12px;padding:8px;">' + escHtml((res && res.message) || '一覧を取得できませんでした') + '</div>';
          return;
        }
        if (res.org && res.org.name) {
          orgName = String(res.org.name).trim();
        }
        if (typeof res.callerRoleRank === 'number' && isFinite(res.callerRoleRank)) {
          effectiveRank = res.callerRoleRank;
          if (roleSel) {
            roleSel.innerHTML = buildRoleSelectOptionsHtml(effectiveRank, roleSel.value);
          }
        }
        if (locSel && Array.isArray(res.locations)) {
          locSel.innerHTML = '<option value="">初期拠点: 指定なし</option>' + res.locations.map(function (l) {
            return '<option value="' + escHtml(l) + '">' + escHtml(l) + '</option>';
          }).join('');
        }
        var invites = (Array.isArray(res.invites) ? res.invites : []).filter(function (inv) {
          return getRoleRank(inv.rawRole || inv.role, inv.role) <= effectiveRank;
        });
        if (!invites.length) {
          listEl.innerHTML = '<div style="text-align:center;opacity:0.7;font-size:12px;padding:8px;">発行済みの招待コードはまだありません</div>';
          return;
        }
        listEl.innerHTML = invites.map(function (inv) {
          var expired = inv.expiresAt && new Date(inv.expiresAt).getTime() <= Date.now();
          var maxed = inv.maxUses != null && inv.usedCount >= inv.maxUses;
          var active = inv.isActive && !expired && !maxed;
          var statusText = !inv.isActive ? '無効' : (expired ? '期限切れ' : (maxed ? '上限到達' : '有効'));
          var expStr = inv.expiresAt ? new Date(inv.expiresAt).toLocaleDateString('ja-JP') : '無期限';
          var usageStr = inv.maxUses != null ? (inv.usedCount + '/' + inv.maxUses + '回') : (inv.usedCount + '回');
          var roleLabel = inv.roleLabel || inv.role || '作業者';
          return '<div class="pm-inv-item">' +
            '<div style="flex:1;min-width:140px;">' +
              '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">' +
                '<span class="pm-inv-code">' + escHtml(inv.code) + '</span>' +
                '<span class="pm-inv-badge ' + (active ? 'is-on' : 'is-off') + '">' + statusText + '</span>' +
                '<span style="font-size:11px;opacity:0.85;">[' + escHtml(roleLabel) + ']</span>' +
              '</div>' +
              '<div class="pm-inv-meta">' +
                (inv.label ? escHtml(inv.label) + ' ・ ' : '') +
                (inv.defaultLocation ? '拠点:' + escHtml(inv.defaultLocation) + ' ・ ' : '') +
                '使用:' + usageStr + ' ・ 期限:' + expStr +
              '</div>' +
            '</div>' +
            '<div class="pm-inv-actions">' +
              (active ? '<button type="button" class="pm-inv-btn pm-inv-btn-share" data-inv-act="share" data-inv-code="' + escHtml(inv.code) + '" data-inv-role="' + escHtml(roleLabel) + '">📤 送る</button>' : '') +
              (active ? '<button type="button" class="pm-inv-btn pm-inv-btn-line" data-inv-act="line" data-inv-code="' + escHtml(inv.code) + '" data-inv-role="' + escHtml(roleLabel) + '">💬 LINE</button>' : '') +
              (active ? '<button type="button" class="pm-inv-btn pm-inv-btn-copy" data-inv-act="copy" data-inv-code="' + escHtml(inv.code) + '" data-inv-role="' + escHtml(roleLabel) + '">コピー</button>' : '') +
              (inv.isActive ? '<button type="button" class="pm-inv-btn pm-inv-btn-revoke" data-inv-act="revoke" data-inv-id="' + escHtml(inv.id) + '" data-inv-code="' + escHtml(inv.code) + '">無効化</button>' : '') +
            '</div>' +
          '</div>';
        }).join('');
      } catch (err) {
        listEl.innerHTML = '<div style="text-align:center;color:#e53935;font-size:12px;padding:8px;">' + escHtml((err && err.message) || String(err)) + '</div>';
      }
    }

    containerEl.onclick = async function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest('[data-inv-act]') : null;
      if (!target) return;
      var act = target.getAttribute('data-inv-act');
      var code = target.getAttribute('data-inv-code') || '';
      var roleLabel = target.getAttribute('data-inv-role') || '';
      if (act === 'share') {
        var sRes = await shareInvite({ orgName: orgName, code: code, roleLabel: roleLabel });
        if (sRes.shared) setMsg('招待リンクを共有しました', true);
        else if (!sRes.cancelled && sRes.copied) setMsg('招待リンクをコピーしました（貼り付けて送信できます）', true);
      } else if (act === 'line') {
        openLineShare({ orgName: orgName, code: code, roleLabel: roleLabel });
        setMsg('LINEの共有画面を開きました', true);
      } else if (act === 'copy') {
        var url = buildInviteUrl(code);
        var ok = await copyText(url);
        setMsg(ok ? ('招待URLをコピーしました: ' + url) : url, true);
      } else if (act === 'revoke') {
        var invId = target.getAttribute('data-inv-id') || '';
        if (!invId || !global.confirm('招待コード「' + code + '」を無効化しますか？')) return;
        try {
          var creds = getAuthCreds();
          var rRes = await global.callGAS('revokeOrgInvite', Object.assign({}, creds, { inviteId: invId }));
          if (!rRes || rRes.success === false) {
            setMsg((rRes && rRes.message) || '無効化に失敗しました', false);
            return;
          }
          setMsg('招待コード「' + code + '」を無効化しました', true);
          await loadList();
        } catch (err) {
          setMsg((err && err.message) || String(err), false);
        }
      }
    };

    if (createBtn) {
      createBtn.addEventListener('click', async function () {
        var maxRaw = String(maxInp ? maxInp.value : '').trim();
        var daysRaw = String(daysInp ? daysInp.value : '').trim();
        createBtn.disabled = true;
        createBtn.textContent = '発行中...';
        if (msgEl) { msgEl.textContent = ''; msgEl.className = 'pm-inv-msg'; }
        try {
          var creds = getAuthCreds();
          var res = await global.callGAS('createOrgInvite', Object.assign({}, creds, {
            rawRole: roleSel ? roleSel.value : 'worker',
            defaultLocation: locSel ? locSel.value : '',
            label: String(labelInp ? labelInp.value : '').trim(),
            maxUses: maxRaw ? Number(maxRaw) : null,
            expiresInDays: daysRaw ? Number(daysRaw) : null
          }));
          if (!res || res.success === false) {
            setMsg((res && res.message) || '発行に失敗しました', false);
            return;
          }
          if (labelInp) labelInp.value = '';
          if (res.invite) {
            showCreatedCard(res.invite);
            var url = buildInviteUrl(res.invite.code);
            var copied = await copyText(url);
            setMsg(copied ? ('招待コード「' + res.invite.code + '」を発行し、リンクをコピーしました') : ('招待コード「' + res.invite.code + '」を発行しました'), true);
          }
          await loadList();
        } catch (err) {
          setMsg((err && err.message) || String(err), false);
        } finally {
          createBtn.disabled = false;
          createBtn.textContent = '🎫 招待コードを発行する';
        }
      });
    }

    loadList();
  }

  global.PassionMapInvite = {
    normalizeRawRole: normalizeRawRole,
    getRoleRank: getRoleRank,
    getCallerRoleRank: getCallerRoleRank,
    getAssignableRoleOptions: getAssignableRoleOptions,
    buildRoleSelectOptionsHtml: buildRoleSelectOptionsHtml,
    isAdminEligible: isAdminEligible,
    buildInviteUrl: buildInviteUrl,
    buildShareText: buildShareText,
    copyText: copyText,
    shareInvite: shareInvite,
    openLineShare: openLineShare,
    mountMyPageInvitePanel: mountMyPageInvitePanel
  };
})(window);
