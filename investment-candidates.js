/**
 * 投資候補（予定画面の下メニュー）
 *   名前・額・カテゴリ・解決できる課題を登録して一覧にする。
 *   データは supabase-bridge.js の list/save/deleteInvestmentCandidate、
 *   org_settings.investment_candidates に組織単位で保存する。
 */
(function (global) {
  'use strict';

  const ALL = '__all__';
  const PRESETS = ['機械', '施設', '土地', 'システム', '人材', '資材', 'その他'];
  const PALETTE = ['#1565C0', '#2E7D32', '#EF6C00', '#6A1B9A', '#00838F', '#C62828', '#455A64', '#F9A825'];

  const state = {
    items: [],
    loaded: false,
    loading: false,
    open: false,
    query: '',
    filter: ALL,
    sort: 'new',
    error: '',
    formOpen: false,
    saving: false,
    editingId: ''
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  function toHalfWidth(s) {
    return String(s == null ? '' : s).replace(/[０-９Ａ-Ｚａ-ｚ．，]/g, (c) => {
      if (c === '，') return ',';
      if (c === '．') return '.';
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    });
  }

  function normalizeQuery(s) {
    return toHalfWidth(s).toLowerCase()
      .replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
      .replace(/\s+/g, '')
      .trim();
  }

  function parseAmount(v) {
    if (v == null || String(v).trim() === '') return { ok: true, value: null };
    let s = toHalfWidth(v).replace(/[円,\s\u3000]/g, '');
    let mul = 1;
    if (/億$/.test(s)) {
      mul = 100000000;
      s = s.slice(0, -1);
    } else if (/万$/.test(s)) {
      mul = 10000;
      s = s.slice(0, -1);
    }
    if (!s || !/^\d+(\.\d+)?$/.test(s)) {
      return { ok: false, error: '額は数字で入力してください（例: 1200000 または 120万）' };
    }
    const n = Math.round(Number(s) * mul);
    if (!Number.isFinite(n)) return { ok: false, error: '額は数字で入力してください（例: 1200000 または 120万）' };
    if (n < 0) return { ok: false, error: '額にマイナスは入力できません' };
    if (n > 10000000000000) return { ok: false, error: '額が大きすぎます' };
    return { ok: true, value: n };
  }

  function fmtYen(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '未定';
    return '¥' + Math.round(n).toLocaleString('ja-JP');
  }

  function fmtMan(n) {
    if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) < 10000) return '';
    if (Math.abs(n) >= 100000000) {
      const oku = Math.round((n / 100000000) * 10) / 10;
      return `${oku}億円`;
    }
    const man = Math.round((n / 10000) * 10) / 10;
    return `${man}万円`;
  }

  function colorOf(category) {
    const s = String(category || '');
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  function friendlyError(e, fallback) {
    const msg = String((e && e.message) || '').trim();
    if (!msg) return fallback;
    if (/permission denied|JWT|PGRST|invalid claim|組織IDを解決|ログインセッション/i.test(msg)) {
      return 'ログインしてから開いてください';
    }
    return msg;
  }

  function call(action, params) {
    if (typeof global.callGAS !== 'function') {
      return Promise.reject(new Error('通信の準備ができていません。ページを再読み込みしてください'));
    }
    return global.callGAS(action, params || {});
  }

  function userName() {
    try {
      if (typeof currentUser !== 'undefined' && currentUser) return String(currentUser);
    } catch (e) { /* 未初期化 */ }
    try {
      return localStorage.getItem('passionMapUserName') || localStorage.getItem('passionMapUserId') || '';
    } catch (e2) {
      return '';
    }
  }

  function categoriesInUse() {
    const set = new Set();
    state.items.forEach((it) => set.add(it.category || '未分類'));
    return Array.from(set).sort((a, b) => {
      if (a === '未分類') return 1;
      if (b === '未分類') return -1;
      return a.localeCompare(b, 'ja');
    });
  }

  function formCategories() {
    const extras = categoriesInUse().filter((c) => PRESETS.indexOf(c) < 0);
    return PRESETS.concat(extras);
  }

  function ensureFilter() {
    if (state.filter === ALL) return;
    if (!state.items.some((it) => (it.category || '未分類') === state.filter)) state.filter = ALL;
  }

  function filtered() {
    const q = normalizeQuery(state.query);
    let list = state.items.filter((it) => {
      if (state.filter !== ALL && (it.category || '未分類') !== state.filter) return false;
      if (!q) return true;
      const blob = normalizeQuery(`${it.name || ''} ${it.category || ''} ${it.problem || ''}`);
      return blob.indexOf(q) >= 0;
    });
    list = list.slice();
    if (state.sort === 'amount') {
      list.sort((a, b) => {
        const aa = typeof a.amount === 'number' ? a.amount : -1;
        const bb = typeof b.amount === 'number' ? b.amount : -1;
        if (bb !== aa) return bb - aa;
        return String(a.name).localeCompare(String(b.name), 'ja');
      });
    } else if (state.sort === 'name') {
      list.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ja'));
    } else {
      list.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''))
        || String(a.name).localeCompare(String(b.name), 'ja'));
    }
    return list;
  }

  function ensureRoot() {
    let root = document.getElementById('ivcRoot');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'ivcRoot';
    root.className = 'ivc-root';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '投資候補');
    root.innerHTML = `
      <header class="ivc-header">
        <div class="ivc-title">💡 投資候補<small>名前・額・カテゴリ・解決できる課題</small></div>
        <button type="button" class="ivc-icon-btn" data-act="reload" aria-label="再読み込み" title="再読み込み">🔄</button>
        <button type="button" class="ivc-icon-btn" data-act="close" aria-label="閉じる" title="閉じる">✕</button>
      </header>
      <div class="ivc-scroll">
        <div class="ivc-toolbar">
          <div class="ivc-summary" data-summary></div>
          <div class="ivc-search-row">
            <input type="search" class="ivc-search" placeholder="名前・課題・カテゴリで探す" enterkeyhint="search" autocomplete="off">
            <select class="ivc-sort" aria-label="並び替え">
              <option value="new">新しい順</option>
              <option value="amount">額が大きい順</option>
              <option value="name">名前順</option>
            </select>
          </div>
          <div class="ivc-chips" data-chips></div>
          <div class="ivc-error" data-error hidden></div>
        </div>
        <div class="ivc-list" data-list></div>
      </div>
      <button type="button" class="ivc-fab" data-act="new">＋ 候補を登録</button>
      <div class="ivc-sheet-backdrop" data-sheet hidden></div>`;
    document.body.appendChild(root);
    root.addEventListener('click', onRootClick);
    root.querySelector('.ivc-search').addEventListener('input', (e) => {
      state.query = e.target.value;
      renderAll();
    });
    root.querySelector('.ivc-sort').addEventListener('change', (e) => {
      state.sort = e.target.value;
      renderAll();
    });
    return root;
  }

  function onRootClick(e) {
    const root = ensureRoot();
    if (e.target === root.querySelector('[data-sheet]')) {
      if (!state.saving) closeForm();
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el || !root.contains(el)) return;
    const act = el.getAttribute('data-act');
    const holder = el.closest('[data-id]');
    const id = holder ? holder.getAttribute('data-id') : '';
    if (act === 'close') close();
    else if (act === 'reload') load().catch(() => {});
    else if (act === 'new') openForm(null);
    else if (act === 'filter') {
      state.filter = el.getAttribute('data-filter') || ALL;
      renderAll();
    } else if (act === 'edit') {
      const item = state.items.find((it) => it.id === id);
      if (item) openForm(item);
    } else if (act === 'delete') {
      removeItem(id);
    } else if (act === 'form-cancel') {
      if (!state.saving) closeForm();
    } else if (act === 'form-save') {
      saveForm();
    } else if (act === 'pick-cat') {
      const input = root.querySelector('#ivcCategory');
      if (input) {
        input.value = el.getAttribute('data-cat') || '';
        syncCatPicks();
        input.focus();
      }
    }
  }

  function renderAll() {
    ensureFilter();
    renderSummary();
    renderChips();
    renderError();
    renderList();
  }

  function renderSummary() {
    const box = ensureRoot().querySelector('[data-summary]');
    const view = filtered();
    const withAmount = view.filter((it) => typeof it.amount === 'number');
    const sum = withAmount.reduce((acc, it) => acc + it.amount, 0);
    const undecided = view.length - withAmount.length;
    const scoped = state.filter !== ALL || normalizeQuery(state.query);
    const countText = scoped ? `表示 ${view.length}件 / 全${state.items.length}件` : `${view.length}件`;
    const man = withAmount.length ? fmtMan(sum) : '';
    const groups = {};
    view.forEach((it) => {
      const key = it.category || '未分類';
      if (!groups[key]) groups[key] = { sum: 0, has: false };
      if (typeof it.amount === 'number') {
        groups[key].sum += it.amount;
        groups[key].has = true;
      }
    });
    const breaks = Object.keys(groups).sort((a, b) => (groups[b].sum - groups[a].sum) || a.localeCompare(b, 'ja'));
    box.innerHTML = `
      <div class="ivc-summary-main">
        <span class="ivc-summary-count">${esc(countText)}</span>
        ${withAmount.length ? `<span class="ivc-summary-sum">合計 ${esc(fmtYen(sum))}${man ? `（${esc(man)}）` : ''}</span>` : '<span class="ivc-summary-note">額の入った候補はありません</span>'}
        ${undecided ? `<span class="ivc-summary-note">額未定 ${undecided}件</span>` : ''}
      </div>
      ${breaks.length > 1 ? `<div class="ivc-breakdown">${breaks.map((key) => {
        const g = groups[key];
        return `<span class="ivc-break">${esc(key)} ${g.has ? esc(fmtYen(g.sum)) : '未定'}</span>`;
      }).join('')}</div>` : ''}`;
  }

  function renderChips() {
    const box = ensureRoot().querySelector('[data-chips]');
    const counts = {};
    state.items.forEach((it) => {
      const key = it.category || '未分類';
      counts[key] = (counts[key] || 0) + 1;
    });
    const chip = (key, label, n) => `<button type="button" class="ivc-chip${state.filter === key ? ' is-active' : ''}" data-act="filter" data-filter="${esc(key)}">${esc(label)} <span>${n}</span></button>`;
    box.innerHTML = chip(ALL, 'すべて', state.items.length) + categoriesInUse().map((c) => chip(c, c, counts[c] || 0)).join('');
  }

  function renderError() {
    const el = ensureRoot().querySelector('[data-error]');
    const show = !!(state.error && state.items.length);
    el.hidden = !show;
    el.textContent = show ? state.error : '';
  }

  function renderList() {
    const box = ensureRoot().querySelector('[data-list]');
    if (state.loading && !state.items.length) {
      box.innerHTML = '<div class="ivc-empty"><p>読み込み中...</p></div>';
      return;
    }
    if (state.error && !state.items.length) {
      box.innerHTML = `<div class="ivc-empty"><p>${esc(friendlyError({ message: state.error }, '投資候補を読み込めませんでした'))}</p><button type="button" data-act="reload">再読み込み</button></div>`;
      return;
    }
    const view = filtered();
    if (!view.length) {
      box.innerHTML = state.items.length
        ? '<div class="ivc-empty"><p>条件に合う候補はありません。</p></div>'
        : '<div class="ivc-empty"><p>投資候補はまだありません。</p><p>名前・額・カテゴリと、それで解決できる課題を残しておけます。</p></div>';
      return;
    }
    box.innerHTML = view.map((it) => {
      const color = colorOf(it.category || '未分類');
      const man = fmtMan(it.amount);
      const problem = String(it.problem || '').trim();
      const meta = [it.updatedAt ? `更新 ${it.updatedAt}` : '', it.updatedBy || ''].filter(Boolean).join(' · ');
      return `
        <article class="ivc-card" data-id="${esc(it.id)}">
          <button type="button" class="ivc-card-main" data-act="edit" style="--ivc-cat:${color}">
            <div class="ivc-card-top">
              <span class="ivc-cat">${esc(it.category || '未分類')}</span>
              <span class="ivc-amount">${esc(fmtYen(it.amount))}${man ? `<small>${esc(man)}</small>` : ''}</span>
            </div>
            <div class="ivc-name">${esc(it.name)}</div>
            <div class="ivc-problem-label">解決できる課題</div>
            <div class="ivc-problem${problem ? '' : ' is-empty'}">${problem ? esc(problem) : '未記入'}</div>
            ${meta ? `<div class="ivc-meta">${esc(meta)}</div>` : ''}
          </button>
          <button type="button" class="ivc-del" data-act="delete">削除</button>
        </article>`;
    }).join('');
  }

  function previewText(raw) {
    const parsed = parseAmount(raw);
    if (!String(raw || '').trim()) return { cls: '', text: '空欄なら額は未定になります。120万 や 1,200,000 と書けます。' };
    if (!parsed.ok) return { cls: 'is-bad', text: parsed.error };
    const man = fmtMan(parsed.value);
    return { cls: 'is-ok', text: `${fmtYen(parsed.value)}${man ? `（${man}）` : ''} で保存します` };
  }

  function syncAmountPreview() {
    const input = document.getElementById('ivcAmount');
    const preview = document.getElementById('ivcAmountPreview');
    if (!input || !preview) return;
    const shown = previewText(input.value);
    preview.className = `ivc-help ${shown.cls}`.trim();
    preview.textContent = shown.text;
  }

  function syncCatPicks() {
    const input = document.getElementById('ivcCategory');
    const sheet = ensureRoot().querySelector('[data-sheet]');
    if (!input || !sheet) return;
    const v = input.value.trim();
    sheet.querySelectorAll('[data-act="pick-cat"]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-cat') === v);
    });
  }

  function openForm(item) {
    state.editingId = item ? item.id : '';
    const sheet = ensureRoot().querySelector('[data-sheet]');
    const category = item ? (item.category || '') : (state.filter !== ALL ? state.filter : '');
    const amount = item && typeof item.amount === 'number' ? String(item.amount) : '';
    state.formOpen = true;
    state.saving = false;
    sheet.hidden = false;
    sheet.innerHTML = `
      <div class="ivc-sheet" role="dialog" aria-modal="true" aria-labelledby="ivcFormTitle">
        <div class="ivc-sheet-head">
          <div class="ivc-sheet-title" id="ivcFormTitle">${item ? '候補を編集' : '候補を登録'}</div>
          <button type="button" class="ivc-icon-btn is-dark" data-act="form-cancel" aria-label="閉じる">✕</button>
        </div>
        <form class="ivc-sheet-body" id="ivcForm">
          <label class="ivc-label" for="ivcName">名前</label>
          <input class="ivc-input" id="ivcName" name="name" maxlength="80" autocomplete="off" required placeholder="例: 乗用管理機" value="${esc(item ? item.name : '')}">
          <label class="ivc-label" for="ivcAmount">額（円）</label>
          <input class="ivc-input" id="ivcAmount" name="amount" inputmode="decimal" autocomplete="off" maxlength="24" placeholder="例: 120万" value="${esc(amount)}">
          <div class="ivc-help" id="ivcAmountPreview"></div>
          <label class="ivc-label" for="ivcCategory">カテゴリ</label>
          <input class="ivc-input" id="ivcCategory" name="category" maxlength="30" autocomplete="off" placeholder="例: 機械" value="${esc(category)}">
          <div class="ivc-picks">${formCategories().map((c) => `<button type="button" class="ivc-pick${c === category ? ' is-active' : ''}" data-act="pick-cat" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
          <label class="ivc-label" for="ivcProblem">解決できる課題</label>
          <textarea class="ivc-textarea" id="ivcProblem" name="problem" maxlength="500" placeholder="例: 収穫期の人手不足を減らせる">${esc(item ? item.problem : '')}</textarea>
          <div class="ivc-form-error" id="ivcFormError" hidden></div>
        </form>
        <div class="ivc-sheet-foot">
          <button type="button" class="ivc-btn is-ghost" data-act="form-cancel">キャンセル</button>
          <button type="button" class="ivc-btn is-primary" data-act="form-save">保存</button>
        </div>
      </div>`;
    const form = sheet.querySelector('#ivcForm');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      saveForm();
    });
    sheet.querySelector('#ivcAmount').addEventListener('input', syncAmountPreview);
    sheet.querySelector('#ivcCategory').addEventListener('input', syncCatPicks);
    syncAmountPreview();
    setTimeout(() => {
      const name = document.getElementById('ivcName');
      if (name) name.focus();
    }, 40);
  }

  function closeForm() {
    state.formOpen = false;
    state.saving = false;
    state.editingId = '';
    const sheet = document.getElementById('ivcRoot') && document.getElementById('ivcRoot').querySelector('[data-sheet]');
    if (!sheet) return;
    sheet.hidden = true;
    sheet.innerHTML = '';
  }

  function showFormError(message) {
    const el = document.getElementById('ivcFormError');
    if (!el) return;
    el.hidden = !message;
    el.textContent = message || '';
  }

  async function saveForm() {
    if (state.saving) return;
    const name = String((document.getElementById('ivcName') || {}).value || '').trim();
    const amountRaw = String((document.getElementById('ivcAmount') || {}).value || '');
    const category = String((document.getElementById('ivcCategory') || {}).value || '').trim();
    const problem = String((document.getElementById('ivcProblem') || {}).value || '').trim();
    const currentId = state.editingId || '';
    if (!name) {
      showFormError('名前を入力してください');
      const input = document.getElementById('ivcName');
      if (input) input.focus();
      return;
    }
    const parsed = parseAmount(amountRaw);
    if (!parsed.ok) {
      showFormError(parsed.error);
      const input = document.getElementById('ivcAmount');
      if (input) input.focus();
      return;
    }
    const btn = ensureRoot().querySelector('[data-act="form-save"]');
    state.saving = true;
    showFormError('');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '保存中...';
    }
    try {
      const res = await call('saveInvestmentCandidate', {
        userName: userName(),
        item: {
          id: currentId,
          name: name,
          amount: parsed.value,
          category: category,
          problem: problem
        }
      });
      state.items = Array.isArray(res && res.items) ? res.items : state.items;
      state.error = '';
      state.loaded = true;
      closeForm();
      renderAll();
    } catch (e) {
      state.saving = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = '保存';
      }
      showFormError(friendlyError(e, '保存できませんでした'));
    }
  }

  async function removeItem(id) {
    const item = state.items.find((it) => it.id === id);
    if (!item) return;
    if (!global.confirm(`「${item.name}」を候補から外しますか？`)) return;
    try {
      const res = await call('deleteInvestmentCandidate', { id: id, userName: userName() });
      state.items = Array.isArray(res && res.items) ? res.items : state.items.filter((it) => it.id !== id);
      state.error = '';
      renderAll();
    } catch (e) {
      state.error = friendlyError(e, '削除できませんでした');
      renderError();
    }
  }

  async function load() {
    state.loading = true;
    state.error = '';
    renderAll();
    try {
      const res = await call('listInvestmentCandidates', {});
      state.items = Array.isArray(res && res.items) ? res.items : [];
      state.loaded = true;
      state.error = '';
    } catch (e) {
      state.error = friendlyError(e, '投資候補を読み込めませんでした');
    } finally {
      state.loading = false;
      renderAll();
    }
  }

  function open() {
    const root = ensureRoot();
    root.classList.add('is-open');
    document.documentElement.classList.add('ivc-lock');
    state.open = true;
    renderAll();
    load().catch(() => {});
  }

  function close() {
    if (state.formOpen) closeForm();
    const root = document.getElementById('ivcRoot');
    if (root) root.classList.remove('is-open');
    document.documentElement.classList.remove('ivc-lock');
    state.open = false;
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !state.open) return;
    if (state.saving) return;
    if (state.formOpen) closeForm();
    else close();
  });

  global.openInvestmentCandidates = open;
  global.closeInvestmentCandidates = close;
})(window);
