const SHARE_INBOX_DB_NAME = 'passionMapShareInboxDB';
const SHARE_INBOX_DB_VERSION = 1;
const SHARE_INBOX_STORE_NAME = 'pendingShares';
const SHARE_INBOX_TTL_MS = 48 * 60 * 60 * 1000;

self.addEventListener('install', function (e) {
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(clients.claim());
});

function openShareInboxDb_() {
  return new Promise(function (resolve, reject) {
    const req = indexedDB.open(SHARE_INBOX_DB_NAME, SHARE_INBOX_DB_VERSION);
    req.onupgradeneeded = function () {
      const db = req.result;
      if (!db.objectStoreNames.contains(SHARE_INBOX_STORE_NAME)) {
        db.createObjectStore(SHARE_INBOX_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error || new Error('IndexedDB open failed')); };
  });
}

async function saveShareBatch_(record) {
  const db = await openShareInboxDb_();
  return new Promise(function (resolve, reject) {
    const tx = db.transaction(SHARE_INBOX_STORE_NAME, 'readwrite');
    const store = tx.objectStore(SHARE_INBOX_STORE_NAME);
    const cutoff = Date.now() - SHARE_INBOX_TTL_MS;
    const cursorReq = store.openCursor();
    cursorReq.onsuccess = function (ev) {
      const cursor = ev.target.result;
      if (cursor) {
        if (cursor.value && Number(cursor.value.receivedAt || 0) < cutoff) {
          cursor.delete();
        }
        cursor.continue();
      }
    };
    store.put(record);
    tx.oncomplete = function () {
      try { db.close(); } catch (e) {}
      resolve();
    };
    tx.onerror = function () {
      try { db.close(); } catch (e) {}
      reject(tx.error || new Error('IndexedDB write failed'));
    };
  });
}

function isBlobLike_(val) {
  return val && typeof val === 'object' && typeof val.size === 'number' && typeof val.slice === 'function';
}

function isImageShareFile_(val) {
  if (!isBlobLike_(val) || !(val.size > 0)) return false;
  const type = String(val.type || '').toLowerCase();
  if (type.indexOf('image/') === 0) return true;
  // type 欠落時は拡張子で判定（text/plain は写真扱いしない）
  if (!type) {
    const name = String(val.name || '').toLowerCase();
    return /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(name);
  }
  return false;
}

function collectSharedFiles_(formData) {
  const files = [];
  const seen = new Set();
  if (!formData) return files;

  const namedPhotos = formData.getAll('photos') || [];
  for (let i = 0; i < namedPhotos.length; i++) {
    const item = namedPhotos[i];
    if (isImageShareFile_(item) && !seen.has(item)) {
      seen.add(item);
      files.push(item);
    }
  }
  for (const [, value] of formData.entries()) {
    if (isImageShareFile_(value) && !seen.has(value)) {
      seen.add(value);
      files.push(value);
    }
  }
  return files;
}

async function extractTextPlainExtras_(formData) {
  const extras = [];
  if (!formData) return extras;
  for (const [, value] of formData.entries()) {
    if (!isBlobLike_(value) || !(value.size > 0)) continue;
    const type = String(value.type || '').toLowerCase();
    const name = String(value.name || '').toLowerCase();
    const isText = type === 'text/plain' || type === 'text/*' || (!type && /\.txt$/i.test(name));
    if (!isText) continue;
    try {
      const body = String(await value.text()).trim();
      if (body) extras.push(body);
    } catch (e) { }
  }
  return extras;
}

// LINEの場所共有・地図URL・座標だけを「住所」扱いする（通常メッセージは含めない）
function looksLikeMapLocationShare_(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  if (/[?&](?:p|s)=[A-Za-z0-9\-_]+/.test(s)) return true;
  if (/[?&](?:lat|lng)=(-?\d+\.?\d*)/i.test(s)) return true;
  if (/豚糞/.test(s) && /(-?\d+\.\d+)/.test(s)) return true;
  if (/https?:\/\/\S*(?:maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.|google\.[^\s\/]+\/maps|maps\.apple\.com|map\.yahoo\.co\.jp)/i.test(s)) return true;
  if (/(?:^|\s)(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(s)) return true;
  if (/@(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/.test(s)) return true;
  if (/\d+°\d+'[\d.]+"[NS]/i.test(s)) return true;
  const m = s.match(/(?:^|[^\d\-])(-?\d{1,2}\.\d{3,})\s*[,，]\s*(-?\d{1,3}\.\d{3,})(?:[^\d]|$)/);
  if (m) {
    const lat = parseFloat(m[1]);
    const lng = parseFloat(m[2]);
    if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) return true;
  }
  return false;
}

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (!req) return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  if (url.origin !== self.location.origin) return;

  // /worker.html と /schedule.html は拡張子なしURLへ 308 され、共有で付いたクエリが消える。
  // 画面のURLはクエリ付きのままにして、中身だけ拡張子なしのページを返す。
  if (req.method === 'GET' && req.mode === 'navigate') {
    if (url.pathname === '/worker.html') {
      event.respondWith(fetch(url.origin + '/worker' + url.search, { credentials: 'same-origin', redirect: 'follow' }));
      return;
    }
    if (url.pathname === '/schedule.html') {
      event.respondWith(fetch(url.origin + '/schedule' + url.search, { credentials: 'same-origin', redirect: 'follow' }));
      return;
    }
  }

  if (req.method !== 'POST') return;
  const isPortal = url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/index';
  const isWorker = url.pathname === '/worker' || url.pathname === '/worker.html';
  const isSchedule = url.pathname === '/schedule' || url.pathname === '/schedule.html';
  if (!isPortal && !isWorker && !isSchedule) return;

  // 総合案内所で受け取った共有も、保存と仕分けは作業画面の受信処理へ渡す。
  // /worker.html は旧アプリ範囲にも新しい範囲にも入る。
  const targetPath = isSchedule ? '/schedule' : '/worker.html';
  const shareSource = isPortal ? 'share_portal' : (isWorker ? 'share_worker' : 'share_schedule');

  event.respondWith((async function () {
    try {
      const formData = await req.formData();
      const title = String(formData.get('title') || '').trim();
      let text = String(formData.get('text') || '').trim();
      const urlStr = String(formData.get('url') || '').trim();
      const files = collectSharedFiles_(formData);
      // LINEなどがメッセージを text/plain ファイルで送る場合を本文に吸収
      const textFileBodies = await extractTextPlainExtras_(formData);
      if (textFileBodies.length) {
        const merged = textFileBodies.join('\n').trim();
        if (merged && text.indexOf(merged) < 0) text = [text, merged].filter(Boolean).join('\n').trim();
      }
      const sharedNote = [title, text, urlStr].filter(Boolean).join('\n').trim();
      const isLocationShare = !files.length && !!sharedNote && looksLikeMapLocationShare_(sharedNote);

      // 住所・地図URLだけは地図ディープリンクへ。写真・通常メッセージは受信バッチへ。
      if (isLocationShare) {
        const params = new URLSearchParams();
        if (title) params.set('title', title);
        if (text) params.set('text', text);
        if (urlStr) params.set('url', urlStr);
        params.set('share_kind', 'location');
        return Response.redirect(targetPath + '?' + params.toString(), 303);
      }

      if (files.length > 0 || sharedNote) {
        const batchId = 'sb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
        await saveShareBatch_({
          id: batchId,
          source: shareSource,
          title: title,
          text: text,
          url: urlStr,
          receivedAt: Date.now(),
          files: files.map(function (f, idx) {
            return {
              name: (f && f.name) ? f.name : ('shared_' + (idx + 1) + '.jpg'),
              type: (f && f.type) ? f.type : 'image/jpeg',
              lastModified: (f && f.lastModified) ? f.lastModified : Date.now(),
              blob: f
            };
          })
        });
        return Response.redirect(targetPath + '?shared_photo_batch=' + encodeURIComponent(batchId), 303);
      }

      return Response.redirect(targetPath, 303);
    } catch (err) {
      return Response.redirect(targetPath, 303);
    }
  })());
});

self.addEventListener('push', function (event) {
  let payload = {
    title: '情熱MAP お知らせ',
    body: '新しい通知があります',
    icon: '/icon.png',
    badge: '/icon.png',
    tag: 'passionmap-notice',
    url: '/worker.html?openNotice=weather',
    data: {}
  };
  if (event && event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = Object.assign(payload, parsed);
      }
    } catch (e) {
      try {
        const text = event.data.text();
        if (text) payload.body = String(text);
      } catch (e2) {}
    }
  }
  const options = {
    body: String(payload.body || ''),
    icon: String(payload.icon || '/icon.png'),
    badge: String(payload.badge || '/icon.png'),
    tag: String(payload.tag || 'passionmap-notice'),
    renotify: typeof payload.renotify === 'boolean' ? payload.renotify : true,
    data: Object.assign({ url: String(payload.url || '/worker.html?openNotice=weather') }, payload.data || {})
  };
  event.waitUntil(
    self.registration.showNotification(String(payload.title || '情熱MAP お知らせ'), options)
  );
});

self.addEventListener('notificationclick', function (event) {
  if (event.notification) event.notification.close();
  const rawUrl = (event.notification && event.notification.data && event.notification.data.url)
    ? String(event.notification.data.url)
    : '/worker.html?openNotice=weather';

  event.waitUntil((async function () {
    let targetUrl;
    try {
      targetUrl = new URL(rawUrl, self.location.origin).href;
    } catch (e) {
      targetUrl = self.location.origin + '/worker.html?openNotice=weather';
    }
    const windowClients = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (let i = 0; i < windowClients.length; i++) {
      const client = windowClients[i];
      if (!client || !client.url) continue;
      try {
        const cUrl = new URL(client.url);
        if (cUrl.origin === self.location.origin) {
          if (typeof client.focus === 'function') await client.focus();
          if (typeof client.navigate === 'function' && cUrl.href !== targetUrl) {
            await client.navigate(targetUrl).catch(function () {});
          }
          return;
        }
      } catch (e) {}
    }
    if (clients.openWindow) {
      return clients.openWindow(targetUrl);
    }
  })());
});
