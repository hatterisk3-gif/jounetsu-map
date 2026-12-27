(function (global) {
  'use strict';

  var DEFAULT_WELCOME_MESSAGE = 'ようこそ！これからよろしくお願いします🌱 こちらからアカウント登録をお願いします。';
  var INVITE_EXPIRES_DAYS = 1;
  var INVITE_MAX_USES = 1;
  var WELCOME_MAX_LENGTH = 60;
  var LINE_ICON_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="flex-shrink:0;"><path d="M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63h2.386c.346 0 .627.285.627.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63.346 0 .628.285.628.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.348 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.282.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314"/></svg>';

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

  function buildRoleSelectOptionsHtml(maxRank, selectedValue, opts) {
    var withPrefix = !(opts && opts.withPrefix === false);
    var optsList = getAssignableRoleOptions(maxRank);
    var sel = String(selectedValue || 'worker');
    if (!optsList.some(function (o) { return o.raw === sel; })) sel = optsList.length ? optsList[0].raw : 'worker';
    return optsList.map(function (o) {
      var label = withPrefix ? ('役割: ' + o.label) : o.label;
      return '<option value="' + escHtml(o.raw) + '"' + (o.raw === sel ? ' selected' : '') + '>' + escHtml(label) + '</option>';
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

  function pad2(n) {
    return n < 10 ? ('0' + n) : String(n);
  }

  function formatExpiryInfo(expiresAt) {
    if (!expiresAt) {
      return { shortText: '無期限', remainingText: '' };
    }
    var expDate = new Date(expiresAt);
    if (isNaN(expDate.getTime())) {
      return { shortText: '', remainingText: '' };
    }
    var shortText = (expDate.getMonth() + 1) + '/' + expDate.getDate() + ' ' +
      pad2(expDate.getHours()) + ':' + pad2(expDate.getMinutes()) + 'まで';
    var diffMs = expDate.getTime() - Date.now();
    var remainingText = '';
    if (diffMs > 0) {
      if (diffMs >= 3600000) {
        var hours = Math.min(24, Math.ceil(diffMs / 3600000));
        remainingText = '残り' + hours + '時間';
      } else if (diffMs >= 60000) {
        remainingText = '残り' + Math.ceil(diffMs / 60000) + '分';
      } else {
        remainingText = 'まもなく期限切れ';
      }
    }
    return { shortText: shortText, remainingText: remainingText };
  }

  function getInviteStatus(inv) {
    if (!inv || !inv.isActive) {
      return { active: false, key: 'revoked', label: '無効化済み', badgeClass: 'is-revoked' };
    }
    if (inv.expiresAt && new Date(inv.expiresAt).getTime() <= Date.now()) {
      return { active: false, key: 'expired', label: '期限切れ', badgeClass: 'is-expired' };
    }
    if (inv.maxUses != null && inv.usedCount >= inv.maxUses) {
      if (inv.maxUses === 1) {
        return { active: false, key: 'used', label: '登録済み', badgeClass: 'is-used' };
      }
      return { active: false, key: 'maxed', label: '上限到達', badgeClass: 'is-expired' };
    }
    return { active: true, key: 'active', label: '未登録・有効', badgeClass: 'is-on' };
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
    var defaultLocation = String(o.defaultLocation || '').trim();
    var welcomeMessage = String(o.welcomeMessage != null ? o.welcomeMessage : '').trim();
    var url = String(o.url || buildInviteUrl(code)).trim();
    var lines = [
      '【情熱MAP 招待】',
      '「' + orgName + '」への招待です。'
    ];
    if (welcomeMessage) lines.push(welcomeMessage);
    lines.push('');
    if (roleLabel) lines.push('役割: ' + roleLabel);
    if (defaultLocation) lines.push('初期拠点: ' + defaultLocation);
    if (o.expiresAt) {
      var exp = formatExpiryInfo(o.expiresAt);
      if (exp.shortText) {
        lines.push('有効期限: ' + exp.shortText + '（1名専用）');
      } else {
        lines.push('有効期限: 発行から24時間（1名専用）');
      }
    } else {
      lines.push('有効期限: 発行から24時間（1名専用）');
    }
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
    var text = buildShareText({
      orgName: orgName,
      code: code,
      roleLabel: roleLabel,
      url: url,
      welcomeMessage: o.welcomeMessage,
      defaultLocation: o.defaultLocation,
      expiresAt: o.expiresAt
    });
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
    var text = buildShareText({
      orgName: orgName,
      code: code,
      roleLabel: roleLabel,
      url: url,
      welcomeMessage: o.welcomeMessage,
      defaultLocation: o.defaultLocation,
      expiresAt: o.expiresAt
    });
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
      '@keyframes pmInvFadeIn{from{opacity:0;transform:translateY(6px);}to{opacity:1;transform:translateY(0);}}' +
      '.pm-inv-panel{font-size:13px;line-height:1.45;color:#263238;}' +
      '.pm-inv-panel.is-dark{color:#e6f2e8;}' +
      '.pm-inv-card{background:#fff;border:1px solid #dfe5e0;border-radius:12px;padding:12px;margin-bottom:10px;box-shadow:0 1px 3px rgba(0,0,0,0.04);}' +
      '.pm-inv-panel.is-dark .pm-inv-card{background:#18241d;border-color:#2e4537;box-shadow:none;}' +
      '.pm-inv-specs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;}' +
      '.pm-inv-spec-pill{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;background:#eef6ee;color:#2e7d32;border:1px solid #c8e6c9;}' +
      '.pm-inv-panel.is-dark .pm-inv-spec-pill{background:#1b3324;color:#a5e6ac;border-color:#355c40;}' +
      '.pm-inv-note{font-size:11.5px;color:#546e7a;margin:0 0 10px;line-height:1.5;}' +
      '.pm-inv-panel.is-dark .pm-inv-note{color:#9eb5a6;}' +
      '.pm-inv-grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;}' +
      '.pm-inv-field{display:flex;flex-direction:column;gap:4px;min-width:0;}' +
      '.pm-inv-label{font-size:11.5px;font-weight:700;color:#37474f;display:inline-flex;align-items:center;gap:4px;}' +
      '.pm-inv-panel.is-dark .pm-inv-label{color:#cbe0d1;}' +
      '.pm-inv-opt{font-size:10px;font-weight:500;color:#78909c;background:#eceff1;padding:1px 5px;border-radius:4px;}' +
      '.pm-inv-panel.is-dark .pm-inv-opt{color:#9eb5a6;background:#223429;}' +
      '.pm-inv-label-row{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;}' +
      '.pm-inv-msg-tools{display:inline-flex;align-items:center;gap:8px;}' +
      '.pm-inv-link-btn{background:none;border:none;padding:0;margin:0;font-size:11px;font-weight:700;color:#1565c0;cursor:pointer;text-decoration:underline;}' +
      '.pm-inv-link-btn.is-clear{color:#78909c;}' +
      '.pm-inv-panel.is-dark .pm-inv-link-btn{color:#80bfff;}' +
      '.pm-inv-panel.is-dark .pm-inv-link-btn.is-clear{color:#9eb5a6;}' +
      '.pm-inv-counter{font-size:11px;color:#78909c;font-variant-numeric:tabular-nums;}' +
      '.pm-inv-panel.is-dark .pm-inv-counter{color:#9eb5a6;}' +
      '.pm-inv-select,.pm-inv-textarea{width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid #cfd8dc;border-radius:8px;font-size:14px;background:#fff;color:#222;font-family:inherit;outline:none;transition:border-color 0.15s,box-shadow 0.15s;}' +
      '.pm-inv-select{min-height:40px;}' +
      '.pm-inv-textarea{resize:vertical;min-height:58px;line-height:1.5;}' +
      '.pm-inv-select:focus,.pm-inv-textarea:focus{border-color:#43a047;box-shadow:0 0 0 2px rgba(67,160,71,0.18);}' +
      '.pm-inv-panel.is-dark .pm-inv-select,.pm-inv-panel.is-dark .pm-inv-textarea{background:#0f1712;border-color:#35503f;color:#eef6f0;}' +
      '.pm-inv-panel.is-dark .pm-inv-select:focus,.pm-inv-panel.is-dark .pm-inv-textarea:focus{border-color:#66bb6a;box-shadow:0 0 0 2px rgba(102,187,106,0.22);}' +
      '.pm-inv-welcome-wrap{margin-bottom:12px;}' +
      '.pm-inv-btn{border:none;border-radius:8px;padding:8px 10px;font-size:12px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;transition:opacity 0.15s,background-color 0.15s;font-family:inherit;}' +
      '.pm-inv-btn:active{opacity:0.85;}' +
      '.pm-inv-btn:disabled{opacity:0.55;cursor:not-allowed;}' +
      '.pm-inv-btn-create{width:100%;min-height:44px;background:#2e7d32;color:#fff;padding:11px 14px;font-size:14px;border-radius:10px;box-shadow:0 2px 6px rgba(46,125,50,0.25);}' +
      '.pm-inv-btn-line{background:#06c755;color:#fff;}' +
      '.pm-inv-btn-line-lg{width:100%;min-height:44px;background:#06c755;color:#fff;padding:11px 14px;font-size:14px;border-radius:10px;margin-bottom:7px;box-shadow:0 2px 6px rgba(6,199,85,0.28);}' +
      '.pm-inv-btn-share{background:#1565c0;color:#fff;}' +
      '.pm-inv-btn-copy{background:#0288d1;color:#fff;}' +
      '.pm-inv-btn-soft{background:#eceff1;color:#263238;border:1px solid #cfd8dc;padding:8px 6px;font-size:11.5px;min-height:36px;}' +
      '.pm-inv-panel.is-dark .pm-inv-btn-soft{background:#223429;color:#e6f2e8;border-color:#35503f;}' +
      '.pm-inv-btn-revoke-ghost{background:transparent;color:#c62828;border:1px solid #ef9a9a;padding:6px 8px;font-size:11px;}' +
      '.pm-inv-panel.is-dark .pm-inv-btn-revoke-ghost{color:#ff9c99;border-color:#6b3536;}' +
      '.pm-inv-created{background:#eef8ef;border:1.5px solid #4caf50;border-radius:12px;padding:12px;margin-bottom:10px;animation:pmInvFadeIn 0.22s ease-out;}' +
      '.pm-inv-panel.is-dark .pm-inv-created{background:#142d1d;border-color:#57b85e;}' +
      '.pm-inv-created-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;}' +
      '.pm-inv-created-title{font-size:12.5px;font-weight:800;color:#1b5e20;}' +
      '.pm-inv-panel.is-dark .pm-inv-created-title{color:#9ae6a0;}' +
      '.pm-inv-code-lg{display:inline-block;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-weight:800;font-size:18px;letter-spacing:0.08em;background:#fff;padding:4px 10px;border:1.5px solid #81c784;border-radius:8px;color:#1b5e20;}' +
      '.pm-inv-panel.is-dark .pm-inv-code-lg{background:#0f1712;border-color:#4caf50;color:#fff;}' +
      '.pm-inv-created-pills{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0 8px;}' +
      '.pm-inv-mini-pill{font-size:11px;font-weight:700;padding:2px 7px;border-radius:999px;background:rgba(46,125,50,0.12);color:#1b5e20;}' +
      '.pm-inv-panel.is-dark .pm-inv-mini-pill{background:rgba(129,230,139,0.15);color:#c8f5cc;}' +
      '.pm-inv-welcome-preview{font-size:12px;line-height:1.5;color:#2e4431;background:rgba(255,255,255,0.75);border-left:3px solid #66bb6a;padding:6px 9px;border-radius:0 6px 6px 0;margin-bottom:8px;white-space:pre-wrap;word-break:break-word;}' +
      '.pm-inv-panel.is-dark .pm-inv-welcome-preview{background:#0f1712;color:#d7f3da;border-left-color:#66bb6a;}' +
      '.pm-inv-created-url{font-size:11px;word-break:break-all;background:rgba(255,255,255,0.8);padding:6px 8px;border-radius:6px;border:1px solid #c8e6c9;margin:0 0 10px;color:#1b5e20;}' +
      '.pm-inv-panel.is-dark .pm-inv-created-url{background:#0f1712;border-color:#2f5437;color:#b7f0bd;}' +
      '.pm-inv-actions-grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;}' +
      '.pm-inv-next-tip{font-size:11px;color:#4e6e52;margin-top:8px;text-align:center;}' +
      '.pm-inv-panel.is-dark .pm-inv-next-tip{color:#9eb5a6;}' +
      '.pm-inv-actions{display:flex;gap:5px;flex-wrap:wrap;align-items:center;}' +
      '.pm-inv-msg{font-size:12px;font-weight:700;margin-top:8px;min-height:0;word-break:break-word;line-height:1.45;}' +
      '.pm-inv-msg.is-ok{color:#2e7d32;}' +
      '.pm-inv-panel.is-dark .pm-inv-msg.is-ok{color:#81e68b;}' +
      '.pm-inv-msg.is-err{color:#c62828;}' +
      '.pm-inv-panel.is-dark .pm-inv-msg.is-err{color:#ff9c99;}' +
      '.pm-inv-list-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:12.5px;font-weight:800;}' +
      '.pm-inv-list{max-height:280px;overflow-y:auto;}' +
      '.pm-inv-item{display:flex;flex-direction:column;gap:6px;padding:9px 8px;border:1px solid #eceff1;border-radius:9px;margin-bottom:7px;background:#fafbfa;font-size:12px;}' +
      '.pm-inv-panel.is-dark .pm-inv-item{border-color:#2a3d31;background:#131d17;}' +
      '.pm-inv-item:last-child{margin-bottom:0;}' +
      '.pm-inv-item.is-inactive{opacity:0.78;}' +
      '.pm-inv-item-top{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;}' +
      '.pm-inv-code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-weight:800;font-size:13px;letter-spacing:0.04em;background:#fff;padding:2px 7px;border:1px solid #cfd8dc;border-radius:5px;color:#222;}' +
      '.pm-inv-panel.is-dark .pm-inv-code{background:#0f1712;border-color:#3d5c48;color:#fff;}' +
      '.pm-inv-badge{display:inline-block;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:800;}' +
      '.pm-inv-badge.is-on{background:#e8f5e9;color:#2e7d32;}' +
      '.pm-inv-badge.is-used{background:#e3f2fd;color:#1565c0;}' +
      '.pm-inv-badge.is-expired{background:#eceff1;color:#546e7a;}' +
      '.pm-inv-badge.is-revoked{background:#ffebee;color:#c62828;}' +
      '.pm-inv-panel.is-dark .pm-inv-badge.is-on{background:#1d3c27;color:#9ae6a0;}' +
      '.pm-inv-panel.is-dark .pm-inv-badge.is-used{background:#17314a;color:#90caf9;}' +
      '.pm-inv-panel.is-dark .pm-inv-badge.is-expired{background:#263238;color:#b0bec5;}' +
      '.pm-inv-panel.is-dark .pm-inv-badge.is-revoked{background:#3d1d1f;color:#ffab91;}' +
      '.pm-inv-meta{font-size:11px;color:#546e7a;line-height:1.45;}' +
      '.pm-inv-panel.is-dark .pm-inv-meta{color:#9eb5a6;}' +
      '.pm-inv-item-welcome{font-size:11.5px;color:#37474f;background:rgba(0,0,0,0.03);padding:4px 7px;border-radius:5px;white-space:pre-wrap;word-break:break-word;}' +
      '.pm-inv-panel.is-dark .pm-inv-item-welcome{color:#cbe0d1;background:rgba(255,255,255,0.04);}' +
      '.pm-inv-history{margin-top:8px;border-top:1px dashed #cfd8dc;padding-top:8px;}' +
      '.pm-inv-panel.is-dark .pm-inv-history{border-top-color:#2e4537;}' +
      '.pm-inv-history summary{cursor:pointer;font-size:11.5px;font-weight:700;color:#546e7a;padding:4px 2px;user-select:none;list-style:none;}' +
      '.pm-inv-panel.is-dark .pm-inv-history summary{color:#9eb5a6;}' +
      '.pm-inv-history[open] summary{margin-bottom:6px;}' +
      '.pm-inv-empty{text-align:center;color:#78909c;font-size:12px;padding:10px 6px;}' +
      '.pm-inv-panel.is-dark .pm-inv-empty{color:#9eb5a6;}' +
      '@media (max-width:360px){.pm-inv-grid2{grid-template-columns:1fr;}.pm-inv-actions-grid3{grid-template-columns:1fr 1fr;}}';
    document.head.appendChild(st);
  }

  function mountMyPageInvitePanel(containerEl, opts) {
    if (!containerEl) return;
    ensureInviteStyles();
    var o = opts || {};
    var isDark = o.theme === 'dark';
    var onToast = typeof o.onToast === 'function' ? o.onToast : null;
    var onOrgLoaded = typeof o.onOrgLoaded === 'function' ? o.onOrgLoaded : null;
    var effectiveRank = getCallerRoleRank();
    var orgName = getCurrentOrgName();
    var orgKey = getCurrentOrgSlugOrUuid();
    var inviteByCode = Object.create(null);
    var currentCreatedCode = '';

    containerEl.setAttribute('data-pm-inv-org', orgKey);
    containerEl.innerHTML =
      '<div class="pm-inv-panel' + (isDark ? ' is-dark' : '') + '">' +
        '<div class="pm-inv-card">' +
          '<div class="pm-inv-specs">' +
            '<span class="pm-inv-spec-pill">👤 1名専用</span>' +
            '<span class="pm-inv-spec-pill">⏱ 有効期限 24時間</span>' +
            '<span class="pm-inv-spec-pill">🔗 組織コード不要</span>' +
          '</div>' +
          '<p class="pm-inv-note">1人ずつ招待コードを発行し、LINEなどで個別に送ってください。</p>' +
          '<div class="pm-inv-grid2">' +
            '<div class="pm-inv-field">' +
              '<label class="pm-inv-label">役割</label>' +
              '<select class="pm-inv-select" data-inv-role-sel>' +
                buildRoleSelectOptionsHtml(effectiveRank, 'worker', { withPrefix: false }) +
              '</select>' +
            '</div>' +
            '<div class="pm-inv-field">' +
              '<label class="pm-inv-label">初期拠点</label>' +
              '<select class="pm-inv-select" data-inv-loc-sel>' +
                '<option value="">指定なし</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div class="pm-inv-field pm-inv-welcome-wrap">' +
            '<div class="pm-inv-label-row">' +
              '<label class="pm-inv-label">ウェルカムメッセージ <span class="pm-inv-opt">任意</span></label>' +
              '<div class="pm-inv-msg-tools">' +
                '<button type="button" class="pm-inv-link-btn is-clear" data-inv-clear-welcome>消去</button>' +
                '<button type="button" class="pm-inv-link-btn" data-inv-reset-welcome style="display:none;">初期文に戻す</button>' +
                '<span class="pm-inv-counter" data-inv-welcome-count>0/' + WELCOME_MAX_LENGTH + '</span>' +
              '</div>' +
            '</div>' +
            '<textarea class="pm-inv-textarea" data-inv-welcome rows="2" maxlength="' + WELCOME_MAX_LENGTH + '" placeholder="空欄のまま発行することもできます（' + WELCOME_MAX_LENGTH + '文字まで）"></textarea>' +
          '</div>' +
          '<button type="button" class="pm-inv-btn pm-inv-btn-create" data-inv-create-btn>🎫 招待コードを発行する</button>' +
          '<div class="pm-inv-msg" data-inv-msg aria-live="polite"></div>' +
        '</div>' +
        '<div class="pm-inv-created" data-inv-created-box style="display:none;"></div>' +
        '<div class="pm-inv-card">' +
          '<div class="pm-inv-list-head">' +
            '<span>発行済みの招待コード</span>' +
            '<span class="pm-inv-counter" data-inv-active-count></span>' +
          '</div>' +
          '<div class="pm-inv-list" data-inv-list><div class="pm-inv-empty">読み込み中...</div></div>' +
        '</div>' +
      '</div>';

    var roleSel = containerEl.querySelector('[data-inv-role-sel]');
    var locSel = containerEl.querySelector('[data-inv-loc-sel]');
    var welcomeEl = containerEl.querySelector('[data-inv-welcome]');
    var clearWelcomeBtn = containerEl.querySelector('[data-inv-clear-welcome]');
    var resetWelcomeBtn = containerEl.querySelector('[data-inv-reset-welcome]');
    var welcomeCountEl = containerEl.querySelector('[data-inv-welcome-count]');
    var createBtn = containerEl.querySelector('[data-inv-create-btn]');
    var msgEl = containerEl.querySelector('[data-inv-msg]');
    var createdBox = containerEl.querySelector('[data-inv-created-box]');
    var activeCountEl = containerEl.querySelector('[data-inv-active-count]');
    var listEl = containerEl.querySelector('[data-inv-list]');

    function syncWelcomeControls() {
      if (!welcomeEl) return;
      var val = welcomeEl.value || '';
      if (welcomeCountEl) welcomeCountEl.textContent = val.length + '/' + WELCOME_MAX_LENGTH;
      if (clearWelcomeBtn) clearWelcomeBtn.style.display = val.length > 0 ? 'inline' : 'none';
      if (resetWelcomeBtn) resetWelcomeBtn.style.display = val !== DEFAULT_WELCOME_MESSAGE ? 'inline' : 'none';
    }

    if (welcomeEl) {
      welcomeEl.value = DEFAULT_WELCOME_MESSAGE;
      welcomeEl.addEventListener('input', syncWelcomeControls);
      syncWelcomeControls();
    }
    if (clearWelcomeBtn) {
      clearWelcomeBtn.addEventListener('click', function () {
        if (!welcomeEl) return;
        welcomeEl.value = '';
        syncWelcomeControls();
        welcomeEl.focus();
      });
    }
    if (resetWelcomeBtn) {
      resetWelcomeBtn.addEventListener('click', function () {
        if (!welcomeEl) return;
        welcomeEl.value = DEFAULT_WELCOME_MESSAGE;
        syncWelcomeControls();
      });
    }

    function setMsg(text, ok) {
      if (msgEl) {
        msgEl.textContent = text || '';
        msgEl.className = 'pm-inv-msg' + (text ? (ok ? ' is-ok' : ' is-err') : '');
      }
      if (onToast && text) onToast(text, !ok);
    }

    function flashBtnCopied(btnEl, labelText) {
      if (!btnEl) return;
      if (!btnEl.getAttribute('data-orig-label')) {
        btnEl.setAttribute('data-orig-label', btnEl.innerHTML);
      }
      btnEl.textContent = labelText || '✓ コピー済';
      clearTimeout(btnEl._pmCopyTimer);
      btnEl._pmCopyTimer = setTimeout(function () {
        var orig = btnEl.getAttribute('data-orig-label');
        if (orig) btnEl.innerHTML = orig;
      }, 1800);
    }

    function lookupInviteOpts(code) {
      var upper = String(code || '').trim().toUpperCase();
      var inv = inviteByCode[upper] || null;
      return {
        orgName: getCurrentOrgName() || orgName,
        code: upper,
        roleLabel: inv ? (inv.roleLabel || inv.role || '作業者') : '作業者',
        welcomeMessage: inv ? (inv.label || '') : '',
        defaultLocation: inv ? (inv.defaultLocation || '') : '',
        expiresAt: inv ? (inv.expiresAt || '') : ''
      };
    }

    function showCreatedCard(inv) {
      if (!createdBox || !inv || !inv.code) return;
      var code = String(inv.code).trim().toUpperCase();
      inviteByCode[code] = inv;
      currentCreatedCode = code;
      var url = buildInviteUrl(code);
      var roleLabel = inv.roleLabel || inv.role || '作業者';
      var welcomeMsg = String(inv.label || '').trim();
      var exp = formatExpiryInfo(inv.expiresAt);
      var expBadge = exp.shortText ? (exp.shortText + (exp.remainingText ? '（' + exp.remainingText + '）' : '')) : '24時間有効';

      createdBox.style.display = 'block';
      createdBox.innerHTML =
        '<div class="pm-inv-created-head">' +
          '<span class="pm-inv-created-title">✅ 招待コードを発行しました</span>' +
          '<span class="pm-inv-badge is-on">1名専用</span>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<span class="pm-inv-code-lg">' + escHtml(code) + '</span>' +
          '<div class="pm-inv-created-pills" style="margin:0;">' +
            '<span class="pm-inv-mini-pill">役割: ' + escHtml(roleLabel) + '</span>' +
            (inv.defaultLocation ? '<span class="pm-inv-mini-pill">拠点: ' + escHtml(inv.defaultLocation) + '</span>' : '') +
            '<span class="pm-inv-mini-pill">⏱ ' + escHtml(expBadge) + '</span>' +
          '</div>' +
        '</div>' +
        (welcomeMsg ? '<div class="pm-inv-welcome-preview" style="margin-top:8px;">💬 ' + escHtml(welcomeMsg) + '</div>' : '') +
        '<div class="pm-inv-created-url" style="margin-top:8px;">' + escHtml(url) + '</div>' +
        '<button type="button" class="pm-inv-btn pm-inv-btn-line-lg" data-inv-act="line" data-inv-code="' + escHtml(code) + '">' + LINE_ICON_SVG + '<span>LINEで送る（ウェルカム文つき）</span></button>' +
        '<div class="pm-inv-actions-grid3">' +
          '<button type="button" class="pm-inv-btn pm-inv-btn-soft" data-inv-act="copy-text" data-inv-code="' + escHtml(code) + '">📝 招待文コピー</button>' +
          '<button type="button" class="pm-inv-btn pm-inv-btn-soft" data-inv-act="copy-url" data-inv-code="' + escHtml(code) + '">📋 URLコピー</button>' +
          '<button type="button" class="pm-inv-btn pm-inv-btn-soft" data-inv-act="share" data-inv-code="' + escHtml(code) + '">📤 その他共有</button>' +
        '</div>' +
        '<div class="pm-inv-next-tip">別のスタッフを招待する場合は、もう一度「招待コードを発行する」を押してください。</div>';

      try {
        createdBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (e) {}
    }

    function renderInviteItemHtml(inv, isHistory) {
      var code = String(inv.code || '').trim().toUpperCase();
      var st = getInviteStatus(inv);
      var roleLabel = inv.roleLabel || inv.role || '作業者';
      var exp = formatExpiryInfo(inv.expiresAt);
      var welcomeMsg = String(inv.label || '').trim();
      var metaParts = [];
      if (inv.defaultLocation) metaParts.push('拠点: ' + inv.defaultLocation);
      if (st.active) {
        if (exp.shortText) metaParts.push('期限: ' + exp.shortText + (exp.remainingText ? '（' + exp.remainingText + '）' : ''));
      } else if (exp.shortText) {
        metaParts.push('期限: ' + exp.shortText);
      }
      if (inv.maxUses === 1) {
        metaParts.push(inv.usedCount >= 1 ? '1名登録済' : '1名専用');
      } else if (inv.maxUses != null) {
        metaParts.push('使用: ' + inv.usedCount + '/' + inv.maxUses + '回');
      } else {
        metaParts.push('使用: ' + inv.usedCount + '回');
      }

      return '<div class="pm-inv-item' + (isHistory ? ' is-inactive' : '') + '">' +
        '<div class="pm-inv-item-top">' +
          '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">' +
            '<span class="pm-inv-code">' + escHtml(code) + '</span>' +
            '<span class="pm-inv-badge ' + st.badgeClass + '">' + escHtml(st.label) + '</span>' +
            '<span style="font-size:11px;font-weight:700;opacity:0.85;">' + escHtml(roleLabel) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="pm-inv-meta">' + escHtml(metaParts.join(' ・ ')) + '</div>' +
        (welcomeMsg ? '<div class="pm-inv-item-welcome">💬 ' + escHtml(welcomeMsg) + '</div>' : '') +
        (st.active || inv.isActive
          ? '<div class="pm-inv-actions">' +
              (st.active ? '<button type="button" class="pm-inv-btn pm-inv-btn-line" data-inv-act="line" data-inv-code="' + escHtml(code) + '">' + LINE_ICON_SVG + '<span>LINEで送る</span></button>' : '') +
              (st.active ? '<button type="button" class="pm-inv-btn pm-inv-btn-soft" style="min-height:auto;padding:6px 8px;" data-inv-act="copy-text" data-inv-code="' + escHtml(code) + '">文コピー</button>' : '') +
              (st.active ? '<button type="button" class="pm-inv-btn pm-inv-btn-soft" style="min-height:auto;padding:6px 8px;" data-inv-act="share" data-inv-code="' + escHtml(code) + '">共有</button>' : '') +
              (inv.isActive ? '<button type="button" class="pm-inv-btn pm-inv-btn-revoke-ghost" style="margin-left:auto;" data-inv-act="revoke" data-inv-id="' + escHtml(inv.id) + '" data-inv-code="' + escHtml(code) + '">無効化</button>' : '') +
            '</div>'
          : '') +
      '</div>';
    }

    async function loadList() {
      if (!listEl) return;
      try {
        var creds = getAuthCreds();
        var res = await global.callGAS('listOrgInvites', creds);
        if (!res || res.success === false) {
          listEl.innerHTML = '<div class="pm-inv-empty" style="color:#e53935;">' + escHtml((res && res.message) || '一覧を取得できませんでした') + '</div>';
          return;
        }
        if (res.org && res.org.name) {
          orgName = String(res.org.name).trim();
        }
        if (res.org && onOrgLoaded) {
          try { onOrgLoaded(res.org); } catch (eOrg) {}
        }
        if (typeof res.callerRoleRank === 'number' && isFinite(res.callerRoleRank)) {
          effectiveRank = res.callerRoleRank;
          if (roleSel) {
            roleSel.innerHTML = buildRoleSelectOptionsHtml(effectiveRank, roleSel.value, { withPrefix: false });
          }
        }
        if (locSel && Array.isArray(res.locations)) {
          var prevLoc = locSel.value || '';
          locSel.innerHTML = '<option value="">指定なし</option>' + res.locations.map(function (l) {
            return '<option value="' + escHtml(l) + '">' + escHtml(l) + '</option>';
          }).join('');
          if (prevLoc && res.locations.indexOf(prevLoc) >= 0) {
            locSel.value = prevLoc;
          }
        }
        var invites = (Array.isArray(res.invites) ? res.invites : []).filter(function (inv) {
          return getRoleRank(inv.rawRole || inv.role, inv.role) <= effectiveRank;
        });

        inviteByCode = Object.create(null);
        var activeInvites = [];
        var historyInvites = [];
        invites.forEach(function (inv) {
          var upper = String(inv.code || '').trim().toUpperCase();
          if (upper) inviteByCode[upper] = inv;
          if (getInviteStatus(inv).active) activeInvites.push(inv);
          else historyInvites.push(inv);
        });

        if (activeCountEl) {
          activeCountEl.textContent = '有効 ' + activeInvites.length + '件';
        }

        if (!invites.length) {
          listEl.innerHTML = '<div class="pm-inv-empty">発行済みの招待コードはまだありません</div>';
          return;
        }

        var html = '';
        if (activeInvites.length) {
          html += activeInvites.map(function (inv) { return renderInviteItemHtml(inv, false); }).join('');
        } else {
          html += '<div class="pm-inv-empty">現在有効な招待コードはありません</div>';
        }
        if (historyInvites.length) {
          html +=
            '<details class="pm-inv-history">' +
              '<summary>過去の履歴（' + historyInvites.length + '件） ▾</summary>' +
              historyInvites.map(function (inv) { return renderInviteItemHtml(inv, true); }).join('') +
            '</details>';
        }
        listEl.innerHTML = html;
      } catch (err) {
        listEl.innerHTML = '<div class="pm-inv-empty" style="color:#e53935;">' + escHtml((err && err.message) || String(err)) + '</div>';
      }
    }

    containerEl.onclick = async function (ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest('[data-inv-act]') : null;
      if (!target) return;
      var act = target.getAttribute('data-inv-act');
      var code = target.getAttribute('data-inv-code') || '';
      var shareOpts = lookupInviteOpts(code);

      if (act === 'line') {
        openLineShare(shareOpts);
        setMsg('LINEの共有画面を開きました', true);
      } else if (act === 'share') {
        var sRes = await shareInvite(shareOpts);
        if (sRes.shared) setMsg('招待文を共有しました', true);
        else if (!sRes.cancelled && sRes.copied) setMsg('招待文をコピーしました（貼り付けて送信できます）', true);
      } else if (act === 'copy-url') {
        var url = buildInviteUrl(code);
        var okUrl = await copyText(url);
        flashBtnCopied(target, '✓ コピー済');
        setMsg(okUrl ? '招待URLをコピーしました' : url, true);
      } else if (act === 'copy-text') {
        var text = buildShareText(shareOpts);
        var okText = await copyText(text);
        flashBtnCopied(target, '✓ コピー済');
        setMsg(okText ? '招待文をコピーしました（LINEなどに貼り付けできます）' : text, true);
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
          if (createdBox && currentCreatedCode && currentCreatedCode === String(code).trim().toUpperCase()) {
            createdBox.style.display = 'none';
            currentCreatedCode = '';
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
        var welcomeText = String(welcomeEl ? welcomeEl.value : '').trim().slice(0, WELCOME_MAX_LENGTH);
        createBtn.disabled = true;
        createBtn.textContent = '発行中...';
        if (msgEl) { msgEl.textContent = ''; msgEl.className = 'pm-inv-msg'; }
        try {
          var creds = getAuthCreds();
          var res = await global.callGAS('createOrgInvite', Object.assign({}, creds, {
            rawRole: roleSel ? roleSel.value : 'worker',
            defaultLocation: locSel ? locSel.value : '',
            label: welcomeText,
            maxUses: INVITE_MAX_USES,
            expiresInDays: INVITE_EXPIRES_DAYS
          }));
          if (!res || res.success === false) {
            setMsg((res && res.message) || '発行に失敗しました', false);
            return;
          }
          if (res.invite) {
            showCreatedCard(res.invite);
            setMsg('招待コードを発行しました。下の「LINEで送る」から共有してください。', true);
          } else {
            setMsg('招待コードを発行しました。', true);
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
    DEFAULT_WELCOME_MESSAGE: DEFAULT_WELCOME_MESSAGE,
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
